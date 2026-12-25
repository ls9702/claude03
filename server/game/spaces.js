// Space (tile) resolution + the routeChoice / groupGift prompts. Called by the engine inside a tx.
// Stage 6 tiles: habit (kids eras → habit prompt), salary (job pay), job (job-tile decision); Stage 8: heart
// (family.js), house (houses.js).
// 원작식 tile families: ⭐ star (grade 1 노랑 / 2 주황 / 3 빨강) and 💀 unlucky tiles carry an amount or draw an event of
// their class from events.json (`cls`; conditions on job / education / route; money and stat effects), 😰 thrill tiles
// draw a two-ending event decided by a stat (`thrillResult`, never a prompt). The `money` / `loss` / `event` tiles of
// boards built before the families play as they always did.
import { ROUTE_KEYS, gradeInfo, unit } from './board.js';
import { addLog, addStats, changeMoney, charById, emit, hasBuff, josa, round5, statText, won } from './effects.js';
import { EVENT_KINDS } from './hooks.js';
import { fillLine } from './presentation.js';
import { resolveHabitTile } from './growth.js';
import { PART_TIME_ID, payday, resolveJobTile } from './jobs.js';
import { effectsFor } from './news.js';
import { PROMPTS, openPrompt, promptComplete, registerPrompts, resolvePrompt } from './prompts.js';
import { applyLoss, cardDef, gainCard, guardStats, resolveCardTile, resolveShopTile, syncInjuryCard, tryAmulet } from './cards.js';
import { loveRouteChosen, resolveHeartTile } from './family.js';
import { resolveHouseTile } from './houses.js';
import { SUBMAPS, resolveSubmapTile } from './submaps.js';
import { resolveTreasureTile } from './treasures.js';
import { resolvePassTile } from './passTile.js';
import { resolveHuntTile, resolveWeedTile } from './hunt.js'; // 세계 설정: 토벌 / 풀뽑기 검정 (치이카와 모드 pools)
import { resolveSeniorTile, seniorLoss, seniorPayday } from './senior.js'; // 노년 역전: 한방역전섬 / 노년 대회 / 골동품 경매 + item uses

export { PROMPTS, openPrompt, promptComplete, resolvePrompt };

const TONE_BY_ROUTE = { love: 'love', career: 'career', money: 'money' };

/** 생일 파티 답례 for each giver (`balance.groupGift.thanks` {stat, gain, chance}), or null when off. */
export function giftThanks(data) {
  const t = data.balance?.groupGift?.thanks;
  return t && t.stat && t.gain > 0 && t.chance > 0 ? { stat: t.stat, gain: t.gain, chance: Math.min(1, t.chance) } : null;
}

/** Guests of a 생일 파티 (groupGift): every other character still on the board (골인한 캐릭터 never wait / gift). */
export const giftGuests = (room, c) => room.turn.order.filter((id) => id !== c.id && !charById(room, id)?.finished);

// ---------- prompts (single- and multi-character decisions) ----------

registerPrompts({
  routeChoice: {
    build(tx, c) {
      const routes = tx.data.board.routes;
      return {
        forCharacterIds: [c.id],
        title: '인생 갈림길',
        text: `${josa(c.name, '은/는')} 어느 길로 갈까요? 루트 끝의 합류 지점에서 다시 만나요. (한 바퀴마다 다시 골라요)`,
        options: ROUTE_KEYS.map((k) => ({ id: k, label: routes[k].name, icon: routes[k].icon })),
        defaultOptionId: 'career',
      };
    },
    resolve(tx, p) {
      const c = charById(tx.room, p.charId);
      const key = p.answers[c.id];
      const era = tx.room.board.eras[c.position.eraIndex];
      const r = tx.data.board.routes[key];
      c.route = key;
      c.routeHistory.push({ era: era.id, route: key, completed: false });
      emit(tx, 'routeChosen', { charId: c.id, era: era.id, route: key, tone: r.tone, emotion: 'joy' });
      addLog(tx, `${r.icon} ${josa(c.name, '은/는')} ${era.name} 시대에 「${r.name}」 루트를 선택!`, { tone: r.tone, charId: c.id });
      if (key === 'love') loveRouteChosen(tx, c); // Stage 8: 소개팅 when single, affection + when dating
    },
  },

  groupGift: {
    resultCutin: true,
    build(tx, c, { event }) {
      const others = giftGuests(tx.room, c);
      const thanks = giftThanks(tx.data);
      const thanksText = thanks ? ` · 답례로 ${statText(tx.data, [{ stat: thanks.stat, delta: thanks.gain }])} (${Math.round(thanks.chance * 100)}%)` : '';
      return {
        forCharacterIds: others,
        title: '🎂 생일 파티',
        text: `${event.text.replaceAll('{name}', c.name)} (선물 ${won(event.gift)})`,
        options: [
          // option fields for the CPU / UI: price = the gift, thanks = the giver's return {stat, gain, chance}
          { id: 'gift', label: `선물 주기 (${won(event.gift)})`, icon: '🎁', desc: `${won(event.gift)} 선물${thanksText}`, price: event.gift, ...(thanks ? { thanks } : {}) },
          { id: 'skip', label: '모른 척하기', icon: '🙈' },
        ],
        defaultOptionId: 'skip',
        simultaneous: true, // answered by other players → always has a deadline
        context: { gift: event.gift },
      };
    },
    resolve(tx, p) {
      const target = charById(tx.room, p.charId);
      let count = 0;
      for (const id of p.forCharacterIds) {
        if (p.answers[id] !== 'gift') continue;
        const giver = charById(tx.room, id);
        const amount = Math.min(p.context.gift, giver.money);
        if (amount <= 0) continue;
        changeMoney(tx, giver, -amount, 'gift', { to: target.id, emotion: 'love', tone: 'love' });
        changeMoney(tx, target, amount, 'gift', { from: giver.id, emotion: 'love', tone: 'love' });
        addLog(tx, `🎁 ${josa(giver.name, '이/가')} ${target.name}에게 ${won(amount)} 선물!`, { tone: 'love', charId: giver.id });
        count++;
        // 답례 (E2E-4: gifting was a pure cost, so strong play always skipped): a small chance of a stat point
        const thanks = giftThanks(tx.data);
        if (thanks && tx.rng.next() < thanks.chance) {
          const changes = addStats(tx, giver, { [thanks.stat]: thanks.gain }, 'thanks');
          if (changes.length) addLog(tx, `💝 ${target.name}의 답례 인사! ${giver.name} ${statText(tx.data, changes)}`, { tone: 'good', charId: giver.id, emotion: 'joy' });
        }
      }
      if (!count) addLog(tx, `🥲 아무도 ${target.name}에게 선물을 주지 않았다…`, { tone: 'bad', charId: target.id, emotion: 'cry' });
    },
  },
});

// ---------- event tiles (events.json) ----------

const asList = (v) => (v == null ? null : Array.isArray(v) ? v : [v]);

/** Does an events.json entry's `conditions` hold for a character? */
export function eventConditionsMet(ev, c) {
  const cond = ev.conditions;
  if (!cond) return true;
  const jobs = asList(cond.job);
  if (jobs) {
    const id = c.job?.id ?? null;
    const ok = jobs.some((j) => (j === 'any' ? id && id !== PART_TIME_ID : j === 'none' ? !id : j === 'parttime' ? id === PART_TIME_ID : id === j));
    if (!ok) return false;
  }
  const edu = asList(cond.education);
  if (edu && !edu.includes(c.education ?? 'none')) return false;
  const routes = asList(cond.route);
  if (routes && !routes.includes(c.route)) return false;
  if (cond.injured != null && (c.job?.injured > 0) !== !!cond.injured) return false; // 병원 치료 (heal) events
  const lacks = asList(cond.lacksCard); // card-reward events only for characters without that card
  if (lacks && lacks.some((id) => c.cards?.some((k) => k.id === id))) return false;
  return true;
}

/** Event classes = the tile that draws them (events.json `cls`). */
export const EVENT_CLASSES = ['star1', 'star2', 'star3', 'thrill', 'unlucky'];

/** Events that may happen to a character in an era (era filter + conditions), of one class (`cls`) or of any. */
export function eventPool(data, eraId, c, cls = null) {
  const list = data.events?.events ?? [];
  return list.filter((e) => (!cls || e.cls === cls) && (!e.eras || e.eras.includes(eraId)) && eventConditionsMet(e, c));
}

/** A good (never harmful) event — the event tiles of an older final race draw only these. */
const goodEvent = (e) => !e.kind && e.cls !== 'thrill' && e.tone !== 'bad' && !(e.money && e.money.min < 0) && !Object.values(e.stats ?? {}).some((v) => v < 0);
/** Can it happen now: a weight, and its kind's rule (hooks.js EVENT_KINDS: 친구 사건, 생일 파티). */
const playable = (tx, c) => (e) => (e.weight ?? 1) > 0 && (!e.kind || !!EVENT_KINDS[e.kind]?.can(tx, c, e));

/**
 * The money of an event for a character: a roll in `money` × U (`unit: true`, the era's money unit) or the era's
 * eventScale (`scale: true`), then the news and the income / pace multipliers and 💰 행운 주머니 on gains. Signed, 만원.
 */
function eventMoney(tx, c, era, ev, money = ev.money) {
  if (!money) return 0;
  const { min, max } = money;
  const roll = ev.unit ? (min + tx.rng.next() * (max - min)) * unit(tx.data, era.id) : tx.rng.int(min, max) * (ev.scale ? tx.data.balance.eventScale[era.id] ?? 1 : 1);
  const eff = effectsFor(tx, c);
  let v = roll * eff.eventMoneyMult * (eff.eventMult?.[ev.id] ?? 1);
  // the news of 별 칸 수입 / 운없음 칸 지출 count for the events of those tiles too, not only for their money tiles
  if (v > 0) v *= (eff.incomeMult ?? 1) * (eff.paceGain ?? 1) * (hasBuff(c, 'moneyX15') ? 1.5 : 1) * (ev.cls?.startsWith('star') ? eff.newsGain ?? 1 : 1);
  else v *= (eff.paceLoss ?? 1) * (ev.cls === 'unlucky' ? eff.newsLoss ?? 1 : 1);
  return Math.abs(v) < 5 ? Math.round(v) || Math.sign(v) : round5(v);
}

/**
 * Draw and play an event: of class `cls` (a star / unlucky / thrill tile), or of every class (`event` tiles of older
 * boards). The final race draws no 친구 사건 (its event tiles: only good things). An empty pool → a star pays its grade's money,
 * anything else is a quiet day. @returns true when a prompt opened
 */
function runEvent(tx, c, era, cls = null, tile = null) {
  let pool = eventPool(tx.data, era.id, c, cls).filter(playable(tx, c));
  if (era.final) {
    const good = cls ? pool.filter((e) => !e.kind) : pool.filter(goodEvent);
    pool = good.length || cls ? good : pool;
  }
  if (!pool.length) {
    if (cls?.startsWith('star')) starMoney(tx, c, { ...tile, amount: unit(tx.data, era.id) * (gradeInfo(tx.data.board, 'star', tile?.grade).mult ?? 1) });
    else addLog(tx, `🍃 ${c.name}, 평범하고 평화로운 하루를 보냈다`, { tone: 'info', charId: c.id });
    return false;
  }
  const ev = tx.rng.weighted(pool);
  if (ev.kind) return EVENT_KINDS[ev.kind].run(tx, c, ev) === true;
  if (ev.cls === 'thrill') {
    runThrill(tx, c, era, ev);
    return false;
  }
  const icon = cls ? tile?.icon ?? '❗' : '❗';
  let delta = eventMoney(tx, c, era, ev);
  const text = fillLine(ev.text, { name: c.name });
  const star = ev.cls?.startsWith('star');
  const tone = ev.tone && ev.tone !== 'neutral' ? ev.tone : delta > 0 ? 'good' : delta < 0 ? 'bad' : star ? 'good' : 'info';
  const emotion = ev.emotion ?? (delta > 0 ? 'joy' : delta < 0 ? 'cry' : null);
  // Stage 7: 건강 부적 cancels a bad event once (nothing happens, not counted as bad luck)
  if ((delta < 0 || tone === 'bad') && tryAmulet(tx, c, 'badEvent')) {
    addLog(tx, `${icon} ${text} … 였지만 부적이 막아 줬다!`, { tone: 'good', charId: c.id, emotion: 'joy', eventId: ev.id });
    return false;
  }
  if (delta > 0) changeMoney(tx, c, delta, 'event', { emotion, tone: tone === 'bad' ? 'good' : tone, eventId: ev.id });
  else if (delta < 0) delta = -applyLoss(tx, c, -delta, 'event', { emotion, tone: 'bad', eventId: ev.id }).amount; // 실손 보험
  const stats = guardStats(tx.data, c, ev.stats); // 안마의자: no str loss in senior events
  const changes = stats ? addStats(tx, c, stats, 'event', { eventId: ev.id }) : [];
  if (delta < 0 || tone === 'bad') c.badEvents = (c.badEvents ?? 0) + 1;
  addLog(tx, `${icon} ${text}${changeText(tx, delta, changes)}`, { tone, charId: c.id, emotion, eventId: ev.id });
  if (ev.card && cardDef(tx.data, ev.card)) gainCard(tx, c, ev.card, 'event'); // Stage 7: card rewards
  if (ev.heal && c.job?.injured > 0) {
    c.job.injured = 0; // 병원 치료: the injury heals at once (the 🤕 card leaves the hand)
    syncInjuryCard(tx, c);
  }
  return false;
}

/** " (+20만원, 매력 +1)" — what an event did, '' when nothing. */
function changeText(tx, delta, changes) {
  const extras = [delta ? `${delta > 0 ? '+' : ''}${won(delta)}` : '', changes.length ? statText(tx.data, changes) : ''].filter(Boolean);
  return extras.length ? ` (${extras.join(', ')})` : '';
}

/** Success chance of a thrill event: base + perStat × the stat it tests, within 20–85 %. */
export function thrillChance(ev, c) {
  const p = (ev.base ?? 0.4) + (ev.perStat ?? 0.04) * (c.stats?.[ev.stat] ?? 0);
  return Math.round(Math.max(0.2, Math.min(0.85, p)) * 100) / 100;
}

/**
 * 😰 아슬아슬: a setup with a good and a bad ending, decided at once by a stat (no prompt). Emits `thrillResult {charId,
 * eventId, title (setup), text (ending), stat, chance, success, amount (signed, after 보험), stats [{stat, delta}], cardId|null,
 * saved: 'amulet'|null}` before its money / stat / card follow-ups. 건강 부적 cancels a bad ending, 보험 / 액땜 halve it.
 */
function runThrill(tx, c, era, ev) {
  const chance = thrillChance(ev, c);
  const success = tx.rng.next() < chance;
  const end = (success ? ev.good : ev.bad) ?? {};
  const setup = fillLine(ev.text, { name: c.name });
  const text = fillLine(end.text ?? '', { name: c.name });
  const emotion = success ? 'joy' : 'shock';
  const res = emit(tx, 'thrillResult', {
    charId: c.id, eventId: ev.id, title: setup, text, stat: ev.stat, chance, success, amount: 0, stats: [], cardId: null, saved: null, tone: success ? 'good' : 'bad', emotion,
  });
  if (!success && tryAmulet(tx, c, 'badEvent')) {
    Object.assign(res, { saved: 'amulet', tone: 'good', emotion: 'sweat' });
    addLog(tx, `😰 ${setup} … 아이고! ${text} … 할 뻔했지만 부적이 막아 줬다!`, { tone: 'good', charId: c.id, emotion: 'joy', eventId: ev.id });
    return;
  }
  let delta = eventMoney(tx, c, era, ev, end.money);
  if (delta > 0) changeMoney(tx, c, delta, 'event', { emotion, tone: 'good', eventId: ev.id });
  else if (delta < 0) delta = -applyLoss(tx, c, -delta, 'event', { emotion: 'cry', tone: 'bad', eventId: ev.id }).amount;
  const changes = addStats(tx, c, guardStats(tx.data, c, end.stats), 'event', { eventId: ev.id });
  if (!success) c.badEvents = (c.badEvents ?? 0) + 1;
  const card = end.card && cardDef(tx.data, end.card) ? end.card : null;
  Object.assign(res, { amount: delta, stats: changes, cardId: card });
  addLog(tx, `😰 ${setup} … ${success ? '성공!' : '아이고!'} ${text}${changeText(tx, delta, changes)}`, { tone: success ? 'good' : 'bad', charId: c.id, emotion, eventId: ev.id });
  if (card) gainCard(tx, c, card, 'event');
}

/** A tile that pays its amount (⭐ star with money, the 💰 money tile of older boards). */
function starMoney(tx, c, tile) {
  const tone = TONE_BY_ROUTE[tile.route] ?? 'good';
  const amount = round5(tile.amount * effectsFor(tx, c).moneyTileMult * (hasBuff(c, 'moneyX15') ? 1.5 : 1)); // 💰 행운 주머니
  changeMoney(tx, c, amount, 'tile', { tileId: tile.id, emotion: 'joy', tone });
  addLog(tx, `${tile.icon ?? '💰'} ${c.name}: ${tile.label}! +${won(amount)}`, { tone, charId: c.id, emotion: 'joy' });
}

/** A tile that takes its amount (💀 운없음 with an amount, the 💸 지출 tile of older boards). */
function troubleMoney(tx, c, tile) {
  // 노년 역전: in the final race 🛡️ guard / 💪 health items (senior.js) cut it before the insurance card
  const due = seniorLoss(tx, c, round5(tile.amount * effectsFor(tx, c).lossMult));
  if (!(due > 0)) return;
  const { amount, debt } = applyLoss(tx, c, due, 'tile', { tileId: tile.id, emotion: 'cry', tone: 'bad' });
  c.badEvents = (c.badEvents ?? 0) + 1;
  addLog(tx, `${tile.icon ?? '💸'} ${c.name}: ${tile.label}… -${won(amount)}${debt > 0 ? ` (빚 ${won(debt)} 발생)` : ''}`, {
    tone: 'bad',
    charId: c.id,
    emotion: debt > 0 ? 'shock' : 'cry',
  });
}

// ---------- tiles ----------

/**
 * Resolve landing on `tile`. May open a prompt (turn.pending).
 * The 인생 갈림길 (routeChoice stop) is opened by the turn epilogue (growth.lifeStep) so life decisions come first.
 * Loop maps: `start` does nothing, `salary` = 월급날 (payday: 용돈 in kids eras, the job salary in adult eras),
 * `pass` = 찬스 광장 (landing exactly on it opens its prompt; passing it is handled by the engine's walk).
 * Final era: `goal` → `onGoal` (goal order, prizes).
 * @returns {'prompt'|null}
 */
export function resolveTile(tx, c, tile, { onGoal } = {}) {
  const era = tx.room.board.eras[c.position.eraIndex];
  const routeTone = TONE_BY_ROUTE[tile.route];
  switch (tile.type) {
    case 'star': // ⭐ 노랑 / 주황 / 빨강: an amount on the tile, else a good event of that size
      if (tile.amount > 0) starMoney(tx, c, tile);
      else return runEvent(tx, c, era, `star${tile.grade ?? 1}`, tile) ? 'prompt' : null;
      return null;
    case 'unlucky': // 💀 운없음
      if (tile.amount > 0) troubleMoney(tx, c, tile);
      else runEvent(tx, c, era, 'unlucky', tile);
      return null;
    case 'thrill': // 😰 아슬아슬
      runEvent(tx, c, era, 'thrill', tile);
      return null;
    case 'money': // boards built before the tile families
      starMoney(tx, c, tile);
      return null;
    case 'loss':
      troubleMoney(tx, c, tile);
      return null;
    case 'event':
      return runEvent(tx, c, era) ? 'prompt' : null;
    case 'habit':
      resolveHabitTile(tx, c);
      return 'prompt';
    case 'salary': // loop maps: 월급날 (a forced stop)
      payday(tx, c);
      seniorPayday(tx, c); // 노년 역전: ♨️ 건강 보너스 / 🎸 버스킹 in the final race
      return null;
    case 'pass': // loop maps: 찬스 광장
      return resolvePassTile(tx, c, tile) ? 'prompt' : null;
    case 'start':
      return null;
    case 'job':
      return resolveJobTile(tx, c) ? 'prompt' : null;
    case 'card': // Stage 7
      return resolveCardTile(tx, c);
    case 'shop':
      resolveShopTile(tx, c);
      return 'prompt';
    case 'heart': // Stage 8 (CH-1 wording): 새 친구 / 같이 놀기 / 「같이 살자!」 prompt, or family (반려동물 입양 / 가족 나들이)
      return resolveHeartTile(tx, c, { king: tile.grade === 2 }) ? 'prompt' : null; // 왕하트: a bigger version of each
    case 'house': // Stage 8: 부동산 매물 prompt
      return resolveHouseTile(tx, c, tile) ? 'prompt' : null;
    case 'treasure': // Stage 9: a treasure with a hidden appraisal value
      return resolveTreasureTile(tx, c);
    case 'hometown': // Stage 9: submaps (고향 / 사찰 / 제주도 / 인생역전)
    case 'temple':
    case 'jeju':
    case 'reversal':
      return resolveSubmapTile(tx, c, tile) ? 'prompt' : null;
    case 'island': // 노년 역전: 🏝️ 한방역전섬 (passing it is handled by the engine's walk, like 찬스 광장)
    case 'contest': // 🏆 노년 대회
    case 'auction': // 🔨 골동품 경매
      return resolveSeniorTile(tx, c, tile) ? 'prompt' : null;
    case 'hunt': // 세계 설정 (치이카와 모드): 토벌 — ⚔️ 싸운다 / 🏃 도망친다
      return resolveHuntTile(tx, c) ? 'prompt' : null;
    case 'weed': // 세계 설정 (치이카와 모드): 풀뽑기 검정소 — 🌿 일하기 / 📝 검정 응시
      resolveWeedTile(tx, c);
      return 'prompt';
    case 'stop':
      if (tile.promptId === 'routeChoice') return null; // opened by the turn epilogue after life decisions
      if (PROMPTS[tile.promptId]) {
        openPrompt(tx, tile.promptId, c, { tile });
        return 'prompt';
      }
      addLog(tx, `🛑 ${c.name}: ${tile.label}`, { charId: c.id });
      return null;
    case 'merge':
      addLog(tx, `🔗 ${josa(c.name, '이/가')} 합류 지점에 도착했다.`, { charId: c.id });
      return null;
    case 'goal': // final era: the goal race
      onGoal?.(c);
      return null;
    default: {
      // a tile type listed in board.json `placeholders` (none since Stage 9) only logs its text
      if (SUBMAPS.includes(tile.type)) return null;
      const text = tx.data.board.placeholders?.[tile.type] ?? tile.label;
      addLog(tx, `${tile.icon ?? ''} ${c.name}: ${text}`.trim(), { tone: routeTone ?? 'info', charId: c.id });
      return null;
    }
  }
}
