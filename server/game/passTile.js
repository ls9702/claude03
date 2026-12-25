// 찬스 광장 (tile type `pass`, loop maps): triggers when a character passes it with steps left (the move pauses and
// resumes after the decision) or lands on it. One single prompt `passTile` with at most five options:
//   wish      소원 빌기 {price (the cheapest wish), kinds} — opens `wishPick` (wishes.js): 나를 위한 소원 (offering, `wishChance` →
//             운 +1 + money, `c.wishes` += 1 → 산신령), 모두를 위한 소원 (every other unfinished character gets a small gift, own
//             운 +1 guaranteed; never counts toward `wishes`), up to three 보물 소원 (treasures.js), 다음에 빌기 (= the buff)
//   buy       구입 — chains into the shop prompt (the listing drawn here: 1 card + 2 items) for the same character;
//             disabled when nothing on display is affordable
//   houseView 집 보러 가기 (청년 / 중년) — chains into the house prompt (houses.js `openHouse`)
//   jobChange 이직 — one eligible alternate job (like the job tile's 전직, `option.jobId`); kids eras / students /
//             soldiers / the jobless / no candidate → disabled with the reason
//   pass      그냥 지나가기 (default) — grants the buff rolled when the prompt opened (`option.buff`, balance
//             `chanceBuffs`: 월급 두 배 / 행운 주머니 / 액땜 / 성장 버프) → `character.chanceBuff` until the next 찬스 광장
// 딱 멈춤 (landing exactly on it, `context.exact`): every choice also grants that buff. 1등 도착: the first character to reach
// a 찬스 광장 of a loop era gets a small prize (`room.passFirst[eraId]`, event `passFirst`, `context.first`).
// Reaching a 찬스 광장 first clears the character's current buff (`chanceBuff {action: 'expired'}`), then the prompt
// always opens (passing is a real choice). Option fields for the CPU / UI: wish {price, kinds}, buy {price (cheapest),
// offers}, houseView {listed}, jobChange {jobId, salary, requires}, pass {buff}.
import { addLog, addStats, changeMoney, charById, emit, josa, round5, statName, won } from './effects.js';
import { openPrompt, registerPrompts } from './prompts.js';
import { cardDef, itemDef, shopOffers, shopPrice } from './cards.js';
import { PART_TIME_ID, hire, inJobEra, jobDef, offerCandidates } from './jobs.js';
import * as houses from './houses.js';
import { bankGain } from './flow.js';
import { noOffering, openWishPick, registerWishSource, wishOptions } from './wishes.js';

export const PASS_OPTIONS = ['wish', 'buy', 'houseView', 'jobChange', 'pass'];
/** Eras whose 찬스 광장 also shows houses. */
const HOUSE_VIEW_ERAS = ['young', 'middle_age'];
/** 「그냥 지나가기」 buffs (balance.chanceBuffs ids). */
export const CHANCE_BUFFS = ['salaryX2', 'moneyX15', 'lossShield', 'statUp'];

const cfgOf = (data) => data.balance.passTile ?? {};
/** World texts (`balance.passTile.texts`: wish / money / all labels, the wish menu's title). */
const textsOf = (data) => cfgOf(data).texts ?? {};
/** An option's `{label, icon}` from a text that starts with its icon. */
const labelled = (label) => ({ label, icon: label.split(' ')[0] });
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const pct = (p) => Math.round(p * 100);
const scaleOf = (data, era) => cfgOf(data).scale?.[era] ?? data.balance.submaps?.scale?.[era] ?? 1;

/** 찬스 광장 wish chance: base + luck × 운, clamped. */
export function passWishChance(c, data) {
  const w = cfgOf(data).wish ?? {};
  return clamp((w.base ?? 0.3) + (w.luck ?? 0.03) * (c.stats?.luck ?? 0), w.min ?? 0.1, w.max ?? 0.7);
}

/** Why a character cannot change jobs now (Korean), or null. */
function jobChangeBlock(tx, c) {
  if (!inJobEra(tx.data, c)) return '아직 학생이라 이직은 못 해요';
  if (c.military?.status === 'serving') return '복무 중에는 이직할 수 없어요';
  if (c.school) return '대학생이라 졸업부터 해야 해요';
  if (!c.job) return '지금은 직업이 없어요';
  return null;
}

/** The 「그냥 지나가기」 buff of this visit: a seeded weighted pick of `balance.chanceBuffs` → {id, name, icon, desc}. */
function rollBuff(tx) {
  const list = (tx.data.balance.chanceBuffs ?? []).filter((b) => (b.weight ?? 1) > 0);
  if (!list.length) return null;
  const b = tx.rng.weighted(list);
  return { id: b.id, name: b.name, icon: b.icon, desc: b.desc };
}

/** A 찬스 광장 is reached: the current buff ends (before the new prompt opens). */
export function expireBuff(tx, c) {
  const buff = c.chanceBuff;
  if (!buff) return null;
  c.chanceBuff = null;
  emit(tx, 'chanceBuff', { charId: c.id, buff, action: 'expired', tone: 'neutral', emotion: 'neutral' });
  return buff;
}

/**
 * The prompt spec of a 찬스 광장 for `c` (options + context). Draws the shop listing, the job candidate and the pass
 * buff (seeded), so call it once per visit.
 */
export function passTileSpec(tx, c, tile = null, { exact = false, first = false } = {}) {
  const cash = Math.max(0, c.money ?? 0);
  const options = [];

  // 소원 빌기 → the `wishPick` prompt
  const wishes = wishOptions(tx.room, tx.data, c, 'pass');
  const kinds = [...new Set(wishes.map((o) => (o.uid ? 'treasure' : o.id)))];
  const treasures = wishes.filter((o) => o.uid).length;
  const wish = {
    id: 'wish',
    ...labelled(textsOf(tx.data).wish ?? '🙏 소원 빌기'),
    desc: `나를 위한 소원 · 모두를 위한 소원${treasures ? ` · 친구의 보물 ${treasures}개` : ''} (시주 ${won(Math.min(...wishes.map((o) => o.price)))}부터)`,
    price: Math.min(...wishes.map((o) => o.price)),
    kinds,
  };
  if (wishes.every((o) => o.disabled)) Object.assign(wish, { disabled: true, desc: `${wish.desc} · 시주할 돈이 부족해요` });
  options.push(wish);

  // 구입 (the shop listing is drawn now and handed to the chained shop prompt)
  const offers = shopOffers(tx, c).map((o) => {
    const def = o.kind === 'card' ? cardDef(tx.data, o.id) : itemDef(tx.data, o.id);
    return { ...o, name: def?.name ?? o.id, icon: def?.icon ?? '', basePrice: def?.price ?? 0, price: shopPrice(tx, c, def?.price ?? 0) };
  });
  const affordable = offers.filter((o) => o.price <= cash);
  const listing = offers.map((o) => `${o.icon}${o.name}`).join(' · ');
  const buy = {
    id: 'buy',
    label: '🛍️ 구입',
    icon: '🛍️',
    desc: offers.length ? `진열: ${listing} (${won(Math.min(...offers.map((o) => o.price)))}부터)` : '진열된 물건이 없어요',
    price: affordable.length ? Math.min(...affordable.map((o) => o.price)) : offers.length ? Math.min(...offers.map((o) => o.price)) : 0,
    offers: offers.map(({ kind, id, price, basePrice }) => ({ kind, id, price, basePrice })),
  };
  if (!affordable.length) Object.assign(buy, { disabled: true, desc: offers.length ? `${buy.desc} · 살 수 있는 물건이 없어요 (돈이 부족해요)` : buy.desc });
  options.push(buy);

  // 집 보러 가기 (청년 / 중년): the house listing, drawn when it opens
  if (HOUSE_VIEW_ERAS.includes(c.era) && typeof houses.openHouse === 'function') {
    options.push({ id: 'houseView', label: '🏠 집 보러 가기', icon: '🏠', desc: c.house ? `더 좋은 집이 나왔는지 구경해요 (지금 집은 ${houses.houseTexts(tx.data).tradeInNow})` : '내 집 마련 기회! 나온 집을 구경해요', listed: true });
  }

  // 이직
  const block = jobChangeBlock(tx, c);
  const [cand] = block ? [] : offerCandidates(tx, c, { exclude: [c.job.id], count: 1 });
  if (cand) {
    const nd = jobDef(tx.data, cand);
    const first = nd.ranks[0];
    options.push({
      id: 'jobChange',
      jobId: cand,
      label: `🔄 이직: ${nd.name}`,
      icon: nd.icon,
      desc: `${c.job.id === PART_TIME_ID ? '정규직 도전! ' : ''}${first.name}부터 새 출발 · 첫 월급 ${won(first.salary)}`,
      salary: first.salary,
      requires: structuredClone(nd.requires ?? {}),
    });
  } else options.push({ id: 'jobChange', label: '🔄 이직', icon: '🔄', desc: block ?? '옮길 만한 직업이 없어요', disabled: true });

  // 그냥 지나가기 → the buff rolled now (shown before choosing)
  const buff = rollBuff(tx);
  options.push({
    id: 'pass',
    label: '🚶 그냥 지나가기',
    icon: '🚶',
    desc: buff ? `${buff.icon} ${buff.name}: ${buff.desc} (다음 찬스 광장까지)` : '아무 일도 없이 지나가요',
    ...(buff ? { buff } : {}),
  });
  return {
    forCharacterIds: [c.id],
    title: exact ? '🎪 찬스 광장 · 딱 멈춤!' : '🎪 찬스 광장',
    text: exact && buff ? `${josa(c.name, '이/가')} 찬스 광장에 딱 멈췄다! 무엇을 골라도 ${buff.icon} 「${buff.name}」 버프까지 받아요` : `${josa(c.name, '이/가')} 찬스 광장에 들어섰다! 무엇을 할까?`,
    options,
    defaultOptionId: 'pass',
    context: { tileId: tile?.id ?? null, offers, candidate: cand ?? null, buff, exact, first },
  };
}

/**
 * 1등 도착: the first character to reach any 찬스 광장 of a loop era (`balance.passTile.first[era]`, income multipliers) →
 * `passFirst {charId, eraId, amount}` + moneyChanged. @returns the amount (0 = someone was here before)
 */
function firstArrival(tx, c) {
  const { room } = tx;
  const era = room.board?.eras?.[c.position?.eraIndex ?? 0];
  room.passFirst ??= {};
  if (!era?.loop || room.passFirst[era.id]) return 0;
  const amount = bankGain(tx, c, cfgOf(tx.data).first?.[era.id] ?? 0);
  if (!amount) return 0;
  room.passFirst[era.id] = c.id;
  emit(tx, 'passFirst', { charId: c.id, eraId: era.id, amount, tone: 'good', emotion: 'joy' });
  changeMoney(tx, c, amount, 'passFirst', { tone: 'good', emotion: 'joy' });
  addLog(tx, `🥇 ${c.name}, ${era.name} 찬스 광장 1등 도착! +${won(amount)}`, { tone: 'good', charId: c.id, emotion: 'joy' });
  return amount;
}

/** Reach a 찬스 광장 (passing with steps left, or `exact` = landing on it): the old buff ends, the prompt opens. */
export function enterPassTile(tx, c, tile, { exact = false } = {}) {
  expireBuff(tx, c);
  const first = firstArrival(tx, c) > 0;
  return openPrompt(tx, 'passTile', c, { spec: passTileSpec(tx, c, tile, { exact, first }) });
}

/** Landing exactly on a 찬스 광장: the same prompt (no resume), the buff comes with every choice. @returns true (a prompt opened) */
export function resolvePassTile(tx, c, tile) {
  enterPassTile(tx, c, tile, { exact: true });
  return true;
}

/** The buff of this visit becomes the character's. @returns {buff: id} | {} */
function grantBuff(tx, c, buff) {
  if (!buff) return {};
  c.chanceBuff = { ...buff, since: tx.room.turn?.turnNo ?? 0 };
  emit(tx, 'chanceBuff', { charId: c.id, buff: { ...buff }, action: 'gained', tone: 'good', emotion: 'joy' });
  addLog(tx, `${buff.icon} ${c.name}: 「${buff.name}」 버프! ${buff.desc} (다음 찬스 광장까지)`, { tone: 'good', charId: c.id, emotion: 'joy' });
  return { buff: buff.id };
}

// ---------- the plain wishes of a 찬스 광장 ----------

/** 나를 위한 소원 / 모두를 위한 소원 as `wishPick` options (no RNG). */
function passWishes(room, data, c) {
  const cfg = cfgOf(data);
  const scale = scaleOf(data, c.era);
  const cash = Math.max(0, c.money ?? 0);
  const luck = statName(data, 'luck');
  const texts = textsOf(data);
  const offering = round5((cfg.wish?.offering ?? 10) * scale);
  // `wish.moneyByEra[era]` overrides the base prize per era (kids eras: a wish beats 「그냥 지나가기」 there, E2E-4 B9)
  const wishMoney = round5((cfg.wish?.moneyByEra?.[c.era] ?? cfg.wish?.money ?? 20) * scale);
  const chance = passWishChance(c, data);
  const money = { id: 'money', ...labelled(texts.money ?? '🙏 나를 위한 소원'), desc: `시주 ${won(offering)} · 이뤄질 확률 약 ${pct(chance)}% → ${luck} +${cfg.wish?.luckGain ?? 1} · ${won(wishMoney)}`, cost: offering, price: offering, chance, money: wishMoney };
  // 모두를 위한 소원: every other unfinished character gets a small gift; 운 +1 guaranteed; never counts as a wish
  const allOffering = round5((cfg.wishAll?.offering ?? 5) * scale);
  const gift = round5((cfg.wishAll?.gift ?? 5) * scale);
  const others = room.characters.filter((x) => x.id !== c.id && !x.finished).length;
  const all = { id: 'all', ...labelled(texts.all ?? '🙏 모두를 위한 소원'), desc: `시주 ${won(allOffering)} · 다른 ${others}명에게 ${won(gift)}씩 선물 · 내 ${luck} +${cfg.wishAll?.luckGain ?? 1} (반드시)`, cost: allOffering, price: allOffering, gift, others };
  for (const o of [money, all]) if (o.price > cash) Object.assign(o, { disabled: true, desc: `${o.desc} · 시주할 돈이 부족해요` });
  return [money, all];
}

function wishForMoney(tx, c, { cost = 0, money = 0 }) {
  const cfg = cfgOf(tx.data);
  const offering = cost; // the callers check the cash (wishes.js / the old prompt below)
  const chance = passWishChance(c, tx.data);
  const ok = tx.rng.next() < chance;
  if (offering) changeMoney(tx, c, -offering, 'passWish', { tone: 'neutral', emotion: 'neutral' });
  if (!ok) {
    addLog(tx, `🙏 ${c.name}, 찬스 광장에서 소원을 빌었지만 이번엔 꽝…`, { tone: 'info', charId: c.id, emotion: 'sweat' });
    return { result: 'wishFail', amount: -offering, chance, wishes: c.wishes ?? 0 };
  }
  c.wishes = (c.wishes ?? 0) + 1;
  changeMoney(tx, c, money, 'passWish', { tone: 'good', emotion: 'joy' });
  const gain = cfg.wish?.luckGain ?? 1;
  addStats(tx, c, { luck: gain }, 'passWish');
  addLog(tx, `🌠 ${c.name}의 소원이 이루어졌다! +${won(money)} · ${statName(tx.data, 'luck')} +${gain} (소원 성취 ${c.wishes}번)`, { tone: 'good', charId: c.id, emotion: 'joy' });
  return { result: 'wishOk', amount: money - offering, chance, wishes: c.wishes, stat: 'luck' };
}

function wishForAll(tx, c, { cost = 0, gift = 0 }) {
  const cfg = cfgOf(tx.data);
  const offering = cost;
  if (offering) changeMoney(tx, c, -offering, 'passWish', { tone: 'neutral', emotion: 'neutral' });
  const others = tx.room.characters.filter((x) => x.id !== c.id && !x.finished);
  for (const o of others) if (gift > 0) changeMoney(tx, o, gift, 'wishGift', { from: c.id, tone: 'love', emotion: 'joy' });
  // not a granted wish: `wishes` (산신령 unlock) counts only wishes that came true (E2E: wishAll spam = 35 % 1st)
  addStats(tx, c, { luck: cfg.wishAll?.luckGain ?? 1 }, 'passWish');
  addLog(tx, `🙏 ${josa(c.name, '이/가')} 모두를 위해 소원을 빌었다! 다들 ${won(gift)}씩 선물 · 운이 트인다`, { tone: 'good', charId: c.id, emotion: 'joy' });
  return { result: 'wishAll', amount: -offering, gift, others: others.length, wishes: c.wishes ?? 0, stat: 'luck' };
}

registerWishSource('pass', {
  title: (data) => textsOf(data).title ?? '🌠 무슨 소원을 빌까?',
  options: passWishes,
  back: { label: '🚶 다음에 빌기', desc: ({ buff } = {}) => (buff ? `${buff.icon} ${buff.name}: ${buff.desc} (다음 찬스 광장까지)` : '아무 일도 없이 지나가요') },
  resolve: {
    money: wishForMoney,
    all: wishForAll,
    back: (tx, c, opt, ctx) => grantBuff(tx, c, ctx.buff), // = 그냥 지나가기
  },
  after: (tx, c, ctx) => ctx.exact && grantBuff(tx, c, ctx.buff), // 딱 멈춤: the buff on top of the wish
});

registerPrompts({
  passTile: {
    resultCutin: true, // promptResolved {result: wish|buy|house|changed|passed} (wishes speak in `wishPick`)
    build(tx, c, { spec } = {}) {
      return spec ?? passTileSpec(tx, c);
    },
    resolve(tx, p) {
      const c = charById(tx.room, p.charId);
      const answer = p.answers[c.id];
      const ctx = p.context ?? {};
      // prompts saved before the wish menu asked for the two plain wishes directly
      const oldPrice = ctx.offering == null ? 0 : answer === 'wish' ? ctx.offering : answer === 'wishAll' ? ctx.allOffering ?? 0 : 0;
      if (oldPrice > Math.max(0, c.money ?? 0)) {
        noOffering(tx, c);
        return { result: 'passed', ...grantBuff(tx, c, ctx.buff) };
      }
      if (ctx.offering != null && answer === 'wish') return wishForMoney(tx, c, { cost: ctx.offering, money: ctx.wishMoney ?? 0 });
      if (ctx.offering != null && answer === 'wishAll') return wishForAll(tx, c, { cost: ctx.allOffering ?? 0, gift: ctx.gift ?? 0 });
      if (answer === 'wish') {
        openWishPick(tx, c, 'pass', { exact: !!ctx.exact, buff: ctx.buff ?? null });
        return { result: 'wish' };
      }
      if (answer === 'jobChange' && ctx.candidate && jobDef(tx.data, ctx.candidate)) {
        hire(tx, c, ctx.candidate, 'change');
        if (ctx.exact) grantBuff(tx, c, ctx.buff);
        return { result: 'changed', jobId: ctx.candidate };
      }
      const also = ctx.exact && ['buy', 'houseView'].includes(answer) ? grantBuff(tx, c, ctx.buff) : null; // the chained prompt comes last
      if (answer === 'buy') {
        openPrompt(tx, 'shop', c, { offers: ctx.offers });
        return { result: 'buy', ...also };
      }
      if (answer === 'houseView' && houses.openHouse?.(tx, c, { from: 'pass' })) return { result: 'house', ...also };
      return { result: 'passed', ...(also ?? grantBuff(tx, c, ctx.buff)) }; // 그냥 지나가기 (or no house was listed)
    },
  },
});
