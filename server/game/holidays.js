// Stage 7 — era openings: 전국 로또 (every era after the mode's first) and 명절 대잔치 (holidays.json eras).
// The first character entering an era queues it (`room.eraQueue`); the turn loop runs the queue once no prompt is
// open: the lotto draw (instant) first, then the holiday prompt (one simultaneous prompt for every unfinished
// character). Pure helpers over a tx; all randomness from tx.rng (seeded).
//
// room.erasOpened [eraId] · room.eraQueue [eraId] · room.holidayCount · room.holidays {eraId: seol|chuseok}
// room.lotto {draws: [{eraId, numbers, entries, at}]} (last balance.lotto.keepDraws)
import { STAT_KEYS, addLog, addStat, addStats, changeMoney, charById, emit, round5, statName, statText, won } from './effects.js';
import { cardDef, cardWord, drawCardId, drawableCards, emitLost, ensureCards, gainCard } from './cards.js';
import { openPrompt, registerPrompts } from './prompts.js';
import { effectsFor } from './news.js';
import { giveTreasure, treasureDef } from './treasures.js';

export const HOLIDAY_KINDS = ['seol', 'chuseok'];
export const STAKES = ['pass', 'small', 'big'];

/** First character entering an era → queue its opening (lotto + holiday). */
export function queueEraOpening(tx, eraId) {
  const room = tx.room;
  room.erasOpened ??= [];
  if (room.erasOpened.includes(eraId)) return false;
  room.erasOpened.push(eraId);
  room.eraQueue ??= [];
  room.eraQueue.push(eraId);
  return true;
}

/** Run queued era openings. @returns true when a (holiday) prompt opened */
export function runEraOpenings(tx) {
  const room = tx.room;
  while (room.eraQueue?.length) {
    const eraId = room.eraQueue.shift();
    lottoDraw(tx, eraId);
    if (openHoliday(tx, eraId)) return true;
  }
  return false;
}

// ---------- 전국 로또 ----------

/** `n` distinct numbers 1..pool (seeded partial Fisher–Yates), sorted. */
export function lottoNumbers(rng, pool, n) {
  const a = Array.from({ length: pool }, (_, i) => i + 1);
  for (let i = 0; i < n; i++) {
    const j = rng.int(i, pool - 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a.slice(0, n).sort((x, y) => x - y);
}

const choose = (n, k) => {
  if (k < 0 || k > n) return 0;
  let r = 1;
  for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i;
  return r;
};

/** Take one `lotto` card (로또 복권 / 🎟️ 쿠지 응모권) out of a hand for a draw. @returns the card object */
function takeTicket(c) {
  const i = c.cards.findIndex((k) => k.id === 'lotto');
  return c.cards.splice(i, 1)[0];
}

/** Exact expected prize (만원) of one lotto ticket under `balance.lotto` (hypergeometric). */
export function lottoExpectedValue(cfg) {
  const { pool, pick } = cfg;
  const total = choose(pool, pick);
  let ev = 0;
  for (let k = 1; k <= pick; k++) ev += ((choose(pick, k) * choose(pool - pick, pick - k)) / total) * (cfg.prizes?.[k] ?? 0);
  return ev;
}

/**
 * Lotto draw of an era: every character holding a `lotto` card uses one (3 seeded numbers), then 3 numbers are
 * drawn. Emits `lottoDraw {eraId, numbers, entries: [{charId, numbers, matches, prize}]}` + prize moneyChanged.
 * @returns the draw or null (nobody held a ticket)
 */
export function lottoDraw(tx, eraId) {
  if ((tx.data.balance.lottoMode ?? 'numbers') === 'kuji') return kujiDraw(tx, eraId); // 세계 설정: 치이카와 모드
  const room = tx.room;
  const holders = room.characters.filter((c) => ensureCards(c).cards.some((k) => k.id === 'lotto'));
  if (!holders.length) return null;
  const cfg = tx.data.balance.lotto ?? { pool: 20, pick: 3, prizes: { 3: 1000, 2: 100, 1: 10 } };
  const used = [];
  const entries = holders.map((c) => {
    used.push([c, takeTicket(c)]);
    return { charId: c.id, numbers: lottoNumbers(tx.rng, cfg.pool, cfg.pick) };
  });
  const numbers = lottoNumbers(tx.rng, cfg.pool, cfg.pick);
  for (const e of entries) {
    e.matches = e.numbers.filter((x) => numbers.includes(x)).length;
    e.prize = cfg.prizes?.[e.matches] ?? 0;
  }
  const winners = entries.filter((e) => e.prize > 0);
  emit(tx, 'lottoDraw', { eraId, numbers, entries: entries.map((e) => ({ ...e, numbers: [...e.numbers] })), tone: winners.length ? 'treasure' : 'neutral', emotion: winners.length ? 'joy' : 'sweat' });
  for (const [c, card] of used) emitLost(tx, c, card, 'used');
  addLog(tx, `🎱 전국 로또 추첨! 당첨 번호 ${numbers.join(' · ')} (참가 ${entries.length}명)`, { tone: 'treasure' });
  for (const e of entries) {
    const c = charById(room, e.charId);
    if (e.prize > 0) {
      changeMoney(tx, c, e.prize, 'lotto', { tone: 'treasure', emotion: 'joy' });
      addLog(tx, `🎉 ${c.name}: ${e.matches}개 맞춤! 당첨금 ${won(e.prize)}`, { tone: 'good', charId: c.id, emotion: 'joy' });
    } else addLog(tx, `😅 ${c.name}: 꽝… (${e.numbers.join(' · ')})`, { tone: 'info', charId: c.id, emotion: 'sweat' });
  }
  room.lotto ??= { draws: [] };
  room.lotto.draws.push({ eraId, numbers, entries, at: tx.now });
  const keep = cfg.keepDraws ?? 10;
  if (room.lotto.draws.length > keep) room.lotto.draws.splice(0, room.lotto.draws.length - keep);
  return { eraId, numbers, entries };
}

// ---------- 쿠지 뽑기 (세계 설정: 치이카와 모드, balance.lottoMode 'kuji') ----------

/**
 * The kuji box of `balance.kuji.prizes` with the news luck applied: the chances of `luckRanks` (default 1–3) × `luck`,
 * the 꽝 rank (the one without any prize) shrinks so the chances still add up to 1. @returns [{…prize, chance}]
 */
export function kujiPrizes(cfg, luck = 1) {
  const prizes = (cfg?.prizes ?? []).map((p) => ({ ...p }));
  if (!prizes.length) return prizes;
  const lucky = new Set(cfg.luckRanks ?? [1, 2, 3]);
  if (luck !== 1) for (const p of prizes) if (lucky.has(p.rank)) p.chance *= luck;
  const blank = prizes.find((p) => !kujiHasPrize(p)) ?? prizes.at(-1);
  const others = prizes.filter((p) => p !== blank).reduce((a, p) => a + p.chance, 0);
  blank.chance = Math.max(0, 1 - others);
  return prizes;
}

const kujiHasPrize = (p) => !!(p.money || p.card || p.treasure || Object.keys(p.stats ?? {}).length);
/** Did a drawn kuji prize (`{name, money?, cardId?, treasureId?, stats?}`) bring anything? */
export const kujiWon = (pz) => !!(pz?.money || pz?.cardId || pz?.treasureId || Object.keys(pz?.stats ?? {}).length);

/** Mean shop price of the cards a kuji prize may hand out (job-only cards aside), weighted like the draw. */
function meanCardPrice(data) {
  const pool = drawableCards(data, null);
  const w = pool.reduce((a, k) => a + (k.weight ?? 1), 0);
  return w ? pool.reduce((a, k) => a + (k.weight ?? 1) * (k.price ?? 0), 0) / w : 0;
}

/**
 * Exact expected value (만원) of one kuji ticket: money + a card at `cardShare` (0.5) of its mean price + the mean
 * appraisal of a treasure prize (fake chance included). Must stay below the 응모권 card price (test).
 */
export function kujiExpectedValue(data, { luck = 1, cardShare = 0.5 } = {}) {
  const cfg = data.balance.kuji ?? {};
  let ev = 0;
  for (const p of kujiPrizes(cfg, luck)) {
    let v = p.money ?? 0;
    if (p.card) v += meanCardPrice(data) * cardShare;
    if (p.treasure) {
      const t = treasureDef(data, p.treasure);
      if (t) v += (1 - (t.fakeChance ?? 0)) * ((t.min + t.max) / 2) + (t.fakeChance ?? 0) * (((data.treasures?.fake?.min ?? 0) + (data.treasures?.fake?.max ?? 5)) / 2);
    }
    ev += p.chance * v;
  }
  return ev;
}

/**
 * 쿠지 뽑기 of an era (where the lotto draw was): every holder of a `lotto` card (🎟️ 쿠지 응모권) uses one and draws a
 * ticket from the box (seeded). Emits `lottoDraw {eraId, kuji: true, entries: [{charId, rank, prize: {name, money?,
 * cardId?, treasureId?, stats?}}]}` BEFORE its follow-ups: moneyChanged `kuji` (CPU income handicap applies), cardGained
 * {source: 'kuji'}, treasureFound {source: 'kuji'}, statChanged (reason kuji). `room.lotto.draws` keeps {eraId, kuji: true,
 * entries, at}. @returns the draw or null (nobody held a ticket)
 */
export function kujiDraw(tx, eraId) {
  const room = tx.room;
  const holders = room.characters.filter((c) => ensureCards(c).cards.some((k) => k.id === 'lotto'));
  if (!holders.length) return null;
  const cfg = tx.data.balance.kuji ?? { prizes: [] };
  const used = [];
  const entries = holders.map((c) => {
    used.push([c, takeTicket(c)]);
    const eff = effectsFor(tx, c);
    const box = kujiPrizes(cfg, eff.kujiLuck ?? 1);
    let r = tx.rng.next();
    let p = box.at(-1);
    for (const x of box) {
      r -= x.chance;
      if (r < 0) {
        p = x;
        break;
      }
    }
    const prize = { name: p.name };
    if (p.money) prize.money = round5(p.money * (eff.incomeMult ?? 1));
    if (p.card) {
      const id = drawCardId(tx, c);
      if (id) prize.cardId = id;
    }
    if (p.treasure && treasureDef(tx.data, p.treasure)) prize.treasureId = p.treasure;
    if (p.stats && Object.keys(p.stats).length) prize.stats = { ...p.stats };
    return { charId: c.id, rank: p.rank, prize };
  });
  const top = entries.reduce((a, e) => (a == null || e.rank < a.rank ? e : a), null);
  const won1 = entries.some((e) => kujiWon(e.prize));
  emit(tx, 'lottoDraw', { eraId, kuji: true, entries: entries.map((e) => ({ ...e, prize: { ...e.prize } })), tone: won1 ? 'treasure' : 'neutral', emotion: top?.rank === 1 ? 'shock' : won1 ? 'joy' : 'sweat' });
  for (const [c, card] of used) emitLost(tx, c, card, 'used');
  addLog(tx, `🎟️ 쿠지 뽑기! 응모권을 가진 ${entries.length}명이 한 장씩 뽑아요`, { tone: 'treasure' });
  for (const e of entries) {
    const c = charById(room, e.charId);
    const pz = e.prize;
    if (pz.money) changeMoney(tx, c, pz.money, 'kuji', { tone: 'treasure', emotion: 'joy' });
    const changes = pz.stats ? addStats(tx, c, pz.stats, 'kuji') : [];
    if (pz.cardId) gainCard(tx, c, pz.cardId, 'kuji', { log: false });
    const card = pz.cardId ? cardDef(tx.data, pz.cardId) : null;
    const extras = [pz.money ? `+${won(pz.money)}` : '', card ? `「${card.icon} ${card.name}」${cardWord(card)}` : '', changes.length ? statText(tx.data, changes) : ''].filter(Boolean);
    const lucky = kujiWon(pz);
    addLog(tx, `${lucky ? '🎉' : '🧻'} ${c.name}: ${pz.name}${lucky ? '!' : '…'}${extras.length ? ` (${extras.join(', ')})` : ''}`, { tone: lucky ? 'good' : 'info', charId: c.id, emotion: lucky ? 'joy' : 'sweat' });
    if (pz.treasureId) giveTreasure(tx, c, treasureDef(tx.data, pz.treasureId), 'kuji');
  }
  room.lotto ??= { draws: [] };
  room.lotto.draws.push({ eraId, kuji: true, entries, at: tx.now });
  const keep = cfg.keepDraws ?? tx.data.balance.lotto?.keepDraws ?? 10;
  if (room.lotto.draws.length > keep) room.lotto.draws.splice(0, room.lotto.draws.length - keep);
  return { eraId, kuji: true, entries };
}

// ---------- 명절 대잔치 ----------

const holidayCfg = (data) => data.holidays ?? {};

/** Does an era get a holiday (data eras, room config, not the mode's first era)? */
export function holidayEra(tx, eraId) {
  if (tx.room.config?.holidays === false) return false;
  if (tx.room.board?.eras?.[0]?.id === eraId) return false;
  return (holidayCfg(tx.data).eras ?? []).includes(eraId);
}

/** Stake amounts (만원) of a holiday era. */
export function holidayStakes(data, eraId) {
  const cfg = holidayCfg(data);
  const scale = cfg.stakeScale?.[eraId] ?? 1;
  return { small: round5((cfg.stakes?.small ?? 20) * scale), big: round5((cfg.stakes?.big ?? 60) * scale) };
}

/** Open the holiday prompt of an era (once). @returns true when opened */
export function openHoliday(tx, eraId) {
  const room = tx.room;
  if (!holidayEra(tx, eraId)) return false;
  room.holidays ??= {};
  if (Object.hasOwn(room.holidays, eraId)) return false;
  const players = room.turn.order.map((id) => charById(room, id)).filter((c) => c && !c.finished);
  if (!players.length) return false;
  const cfg = holidayCfg(tx.data);
  const kinds = cfg.kinds ?? HOLIDAY_KINDS;
  const kind = kinds[(room.holidayCount ?? 0) % kinds.length];
  room.holidayCount = (room.holidayCount ?? 0) + 1;
  room.holidays[eraId] = kind;
  const name = cfg.names?.[kind] ?? kind;
  emit(tx, 'holidayStarted', { eraId, kind, name, tone: 'holiday', emotion: 'joy' });
  addLog(tx, `${cfg.icons?.[kind] ?? '🎉'} ${name} 대잔치! ${giftRoulette(kind)}·잔소리 룰렛에 고스톱 한 판`, { tone: 'holiday' });
  const current = charById(room, room.turn.order[room.turn.currentIndex]) ?? players[0];
  openPrompt(tx, 'holiday', current, { eraId, kind, players: players.map((c) => c.id) });
  return true;
}

/** 세뱃돈 belongs to 설날; at 추석 the grown-ups simply give 용돈. */
const giftWord = (kind) => (kind === 'chuseok' ? '명절 용돈' : '세뱃돈');
const giftRoulette = (kind) => (kind === 'chuseok' ? '용돈 룰렛' : '세배 룰렛');

registerPrompts({
  /** 명절 대잔치: everyone picks a 고스톱 stake (pass / small / big); 세배·잔소리 roulettes are automatic. */
  holiday: {
    build(tx, c, { eraId, kind, players }) {
      const cfg = holidayCfg(tx.data);
      const st = holidayStakes(tx.data, eraId);
      const name = cfg.names?.[kind] ?? kind;
      return {
        forCharacterIds: players,
        title: `${cfg.icons?.[kind] ?? '🎉'} ${name} 대잔치`,
        text: `온 가족이 모였다! ${giftRoulette(kind)}과 잔소리 룰렛을 돌리고, 고스톱 한 판 칠까요? (가장 높은 끗수가 판돈을 가져가요)`,
        options: [
          { id: 'pass', label: '🙅 구경만 하기', icon: '🙅', desc: `고스톱은 안 쳐요 (${giftWord(kind)}·잔소리만)`, stake: 0 },
          { id: 'small', label: `🎴 소소하게 (${won(st.small)})`, icon: '🎴', desc: `판돈 ${won(st.small)} · 화투 한 장 끗수 승부`, stake: st.small },
          { id: 'big', label: `🔥 크게 (${won(st.big)})`, icon: '🔥', desc: `판돈 ${won(st.big)} · 이기면 크게, 지면 아프게`, stake: st.big },
        ],
        defaultOptionId: 'pass',
        simultaneous: true,
        context: { eraId, kind, stakes: st },
      };
    },
    resolve(tx, p) {
      const room = tx.room;
      const cfg = holidayCfg(tx.data);
      const { eraId, kind, stakes } = p.context;
      const chars = p.forCharacterIds.map((id) => charById(room, id)).filter(Boolean);
      const results = chars.map((c) => ({ charId: c.id, sebae: 0, nagging: null, stake: 0, card: null, won: 0 }));
      const byId = new Map(results.map((r) => [r.charId, r]));
      const ev = emit(tx, 'holidayResult', { eraId, kind, name: cfg.names?.[kind] ?? kind, results, pot: 0, winners: [], tone: 'holiday', emotion: 'joy' });
      // ① 세배 룰렛: kids eras receive, adult eras give (never into debt)
      for (const c of chars) {
        const [lo, hi] = cfg.sebae?.[c.era] ?? [0, 0];
        let amt = tx.rng.int(lo, hi);
        amt = Math.abs(amt) < 5 ? 0 : Math.sign(amt) * round5(Math.abs(amt));
        if (amt < 0) amt = -Math.min(-amt, Math.max(0, c.money));
        byId.get(c.id).sebae = amt;
        if (amt) changeMoney(tx, c, amt, 'sebae', { tone: amt > 0 ? 'holiday' : 'bad', emotion: amt > 0 ? 'joy' : 'sweat' });
      }
      // ② 잔소리 룰렛: one random stat ±1
      const chance = cfg.nagging?.chance ?? 0.5;
      for (const c of chars) {
        const stat = STAT_KEYS[tx.rng.int(0, STAT_KEYS.length - 1)];
        const delta = tx.rng.next() < chance ? 1 : -1;
        const lines = cfg.nagging?.lines?.[stat] ?? [];
        const line = lines.length ? lines[tx.rng.int(0, lines.length - 1)] : '';
        const d = addStat(tx, c, stat, delta, 'nagging');
        byId.get(c.id).nagging = { stat, delta: d, line };
      }
      // ③ 고스톱: stakers draw a hwatu card; the best card wins min(own stake, winner's stake) from each loser
      const hw = cfg.hwatu ?? { min: 1, max: 10 };
      const stakers = [];
      for (const c of chars) {
        const pick = p.answers[c.id];
        const want = pick === 'big' ? stakes.big : pick === 'small' ? stakes.small : 0;
        const stake = Math.min(want, Math.max(0, c.money));
        if (stake > 0) stakers.push({ c, stake });
      }
      if (stakers.length >= 2) {
        for (const s of stakers) {
          s.card = tx.rng.int(hw.min, hw.max);
          Object.assign(byId.get(s.c.id), { stake: s.stake, card: s.card });
        }
        const best = Math.max(...stakers.map((s) => s.card));
        const winners = stakers.filter((s) => s.card === best);
        const cap = Math.max(...winners.map((s) => s.stake));
        let pot = 0;
        for (const s of stakers) {
          if (s.card === best) continue;
          const pay = Math.min(s.stake, cap);
          pot += pay;
          byId.get(s.c.id).won = -pay;
          changeMoney(tx, s.c, -pay, 'gostop', { tone: 'bad', emotion: 'cry' });
        }
        const share = Math.floor(pot / winners.length);
        winners.forEach((s, i) => {
          const got = share + (i === 0 ? pot - share * winners.length : 0);
          byId.get(s.c.id).won = got;
          if (got) changeMoney(tx, s.c, got, 'gostop', { tone: 'holiday', emotion: 'joy' });
        });
        ev.pot = pot;
        ev.winners = winners.map((s) => s.c.id);
        const names = winners.map((s) => s.c.name).join('·');
        addLog(tx, `🎴 고스톱 한 판! ${names} ${best}끗으로 승리${pot ? `, 판돈 ${won(pot)} 획득` : ''}`, { tone: 'holiday', charId: winners[0].c.id, emotion: 'joy' });
      } else if (stakers.length === 1) {
        byId.get(stakers[0].c.id).stake = 0;
        addLog(tx, `🎴 ${stakers[0].c.name}: 고스톱 칠 상대가 없어서 화투만 만지작…`, { charId: stakers[0].c.id, emotion: 'sweat' });
      }
      const name = cfg.names?.[kind] ?? kind;
      const summary = results.map((r) => {
        const c = charById(room, r.charId);
        const parts = [];
        if (r.sebae) parts.push(`${giftWord(kind)} ${r.sebae > 0 ? '+' : ''}${won(r.sebae)}`);
        if (r.nagging?.delta) parts.push(`${statName(tx.data, r.nagging.stat)} ${r.nagging.delta > 0 ? '+1' : '−1'}`);
        return `${c.name}${parts.length ? ` (${parts.join(', ')})` : ''}`;
      });
      addLog(tx, `${cfg.icons?.[kind] ?? '🎉'} ${name} 정산: ${summary.join(' · ')}`, { tone: 'holiday' });
      return null;
    },
  },
});

