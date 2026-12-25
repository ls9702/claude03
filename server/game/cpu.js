// Stage 9-C — CPU players (pure). `cpuDecide(room, charId, data) → action | null` picks the next engine action of a
// CPU-owned character (`ownerSessionId === 'cpu'`) from the room state alone: trade answers, prompt answers and
// the spin (+ at most one card before it). Deterministic: the only randomness is a sub-RNG hashed from the room
// (seed, rngState, turn, prompt, character) — the game RNG is never consumed. The side-effect layer
// (store/gameRunner.js) schedules these actions with a delay; scripts/cpu-game.js plays whole games with it.
//
// Three levels (`opts.level`, else the room's CPU 난이도 `config.cpuLevel`, else 'easy'): 'hard' = the strong heuristic below (docs/PLAN.md "CPU"): route by stats / cash (charm →
// love, int → career, cash → money), jobs that fit the stats (salary × rank-up odds), habits toward the best reachable
// job, 수능 study vs guess by the odds, promotion exam when the chance is good, shop / house only with money to spare,
// sabotage against the richest rival, trade offers accepted when what the CPU gets is worth at least what it gives —
// used by the expert human proxy (scripts/cpu-game.js) and the strategy duels of scripts/simulate.js. 'easy' (the default
// real CPUs in rooms) plays by personality preference tables (see "the real CPUs" below) and is much weaker; 'normal' mixes
// the two per decision (`balance.cpu.levels.normal`) — about a casual person's strength.
// CPUs never bet, never offer trades and never give gifts. Each CPU has a personality (cautious / normal / bold),
// chosen when it is added (lobby `addCpuCharacter {personality}`) or seeded; `opts.personality` overrides it.
import { roomData } from './world.js';
import { gradeInfo, HALT_TYPES, nextPosition, tileAt, unit } from './board.js';
import { STAT_KEYS, statCap } from './effects.js';
import { examChances } from './growth.js';
import { PART_TIME_ID, clubDef, huntCount, inJobEra, jobDef, jobRequirements, meritNeeded, missingJobCards, rankUpChance, regularJobs, salaryAmount, weedLevel } from './jobs.js';
import { spouseSalary } from './family.js';
import { nextPlace } from './finish.js';
import { effectsFor } from './news.js';
import { optionsFor } from './prompts.js';
import { cardBlockReason, cardColor, cardDef, discardIndex, handLimit, itemDef, rushDistance } from './cards.js';
import { computeRanking } from './result.js';
import { houseAvailable, houseDefs, priceMult, remodelBlockReason, remodelWorks, tradeInValue } from './houses.js';
import { createRng } from './rng.js';
import { isSkillRoom, skillDistribution } from './roulette.js';
import { CPU_LEVELS, cpuLevelOf } from './config.js';
import { hammerEv, itemAuctionBase, seniorShopWorth, seniorUseWorth, tilesAhead, treasureGuess } from './senior.js'; // 노년 역전
import { tierPool, treasureEstimate } from './treasures.js';
import { wishOptions } from './wishes.js';

export const CPU_OWNER = 'cpu';
export const PERSONALITIES = ['cautious', 'normal', 'bold'];

/** Personality knobs: thresholds / reserves / margins (money in 만원). */
export const PERSONALITY = {
  // aimSpeed / lossAversion: 룰렛 실력 모드 target choice (worth per tile moved, weight of a loss landing)
  cautious: { promotion: 0.6, retake: 0.6, propose: 0.6, reserve: 300, shopMult: 0.85, sabotage: 1.15, tradeMargin: 1.15, stake: 'low', routeBias: { career: 1 }, aimSpeed: 1, lossAversion: 1.5 },
  normal: { promotion: 0.5, retake: 0.5, propose: 0.45, reserve: 300, shopMult: 1, sabotage: 0.95, tradeMargin: 1, stake: 'mid', routeBias: {}, aimSpeed: 2, lossAversion: 1.2 },
  bold: { promotion: 0.4, retake: 0.4, propose: 0.3, reserve: 150, shopMult: 1.2, sabotage: 0.8, tradeMargin: 0.9, stake: 'high', routeBias: { money: 1 }, aimSpeed: 4, lossAversion: 0.8 },
};

export const isCpu = (c) => c?.ownerSessionId === CPU_OWNER;

// ---------- deterministic hashing ----------

/** FNV-1a over the stringified parts → uint32. */
export function cpuHash(...parts) {
  let h = 0x811c9dc5;
  for (const ch of parts.map(String).join('|')) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** A character's CPU personality: the stored one, else seeded from the room seed + character id. */
export function cpuPersonality(c, room = null) {
  if (PERSONALITIES.includes(c?.cpuPersonality)) return c.cpuPersonality;
  return PERSONALITIES[cpuHash(room?.seed ?? 0, c?.id ?? '') % PERSONALITIES.length];
}

/** The personality a decision uses: an explicit override (`opts.personality`, e.g. the expert human proxy), else the CPU's. */
const personaOf = (c, ctx) => (PERSONALITIES.includes(ctx?.personality) ? ctx.personality : cpuPersonality(c, ctx?.room ?? ctx));
const knobs = (c, ctx) => PERSONALITY[personaOf(c, ctx)];

/** Sub-RNG for small tie-breaks: identical for identical states, independent of the game RNG. */
function subRng(room, c, salt = '') {
  const t = room.turn ?? {};
  return createRng(cpuHash(room.seed ?? 0, room.rngState ?? 0, t.turnNo ?? 0, room.promptSeq ?? 0, c.id, salt));
}

// ---------- evaluation helpers ----------

const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
/** Read-only context for engine helpers that take a tx (they only read `room` and `data`). */
const view = (room, data, opts = {}) => ({ room, data, now: 0, events: [], logs: [], level: cpuLevelFor(room, opts), personality: opts.personality ?? null });

/** The decision level: an explicit `opts.level` (easy / normal / hard — scripts, tests, the expert proxy), else the room's CPU 난이도. */
export const cpuLevelFor = (room, opts = {}) => (CPU_LEVELS.includes(opts?.level) ? opts.level : cpuLevelOf(room));
const statOf = (c, k) => c.stats?.[k] ?? 0;

/**
 * Worth of a job for a character (만원 per salary tile, roughly): current rank salary + the odds of reaching the
 * next two ranks with its rank-up stat, minus injury risk. Hidden jobs included (their ranks pay more).
 */
export function jobScore(ctx, c, def, { rank = 1, stats = c.stats } = {}) {
  if (!def?.ranks?.length) return 0;
  const sal = def.ranks.map((r) => r.salary);
  const i = clamp(rank - 1, 0, sal.length - 1);
  const now = sal[i];
  const next = sal[i + 1] ?? now;
  const next2 = sal[i + 2] ?? next;
  const cfg = ctx.data.balance.jobs ?? {};
  const ru = def.rankUp;
  const p = ru
    ? clamp(
        ru.base + ru.perStat * (stats?.[ru.stat] ?? 0) + (cfg.luckBonus ?? 0) * (stats?.luck ?? 0) + (cfg.educationBonus?.[c.education] ?? 0),
        cfg.minChance ?? 0.05,
        cfg.maxChance ?? 0.9,
      )
    : 0;
  const v = now + p * (next - now) + p * p * 0.7 * (next2 - next);
  return v * (1 - 1.5 * (def.injuryRisk ?? 0));
}

/** Stat points still missing for a job's requirements (news applied) + 1 per missing degree level. */
export function jobDeficit(ctx, c, def) {
  const req = jobRequirements(def, effectsFor(ctx, c));
  let d = 0;
  for (const [k, v] of Object.entries(req)) d += Math.max(0, v - statOf(c, k));
  const edu = def.requires?.education;
  const rank = { none: 0, college: 1, elite: 2 };
  const enrolled = rank[c.school?.tier] ?? 0; // graduates later with that degree
  if (edu && Math.max(rank[c.education] ?? 0, enrolled) < (rank[edu] ?? 0)) d += c.careerDone ? 99 : statOf(c, 'int') >= 6 ? 1 : 3;
  d += 2 * missingJobCards(c, def).length; // a requirement card (blue) still to find ≈ 2 stat points
  // 세계 설정 (치이카와 모드): 풀뽑기 검정 levels / 토벌 wins still missing
  if (def.requires?.weed != null) d += 1.5 * Math.max(0, def.requires.weed - weedLevel(c));
  if (def.requires?.hunts != null) d += Math.max(0, def.requires.hunts - huntCount(c));
  return d;
}

/** The regular job a character should aim for: best score, discounted by how far its requirements are. */
export function targetJob(ctx, c) {
  let best = null;
  for (const def of regularJobs(ctx.data)) {
    const d = jobDeficit(ctx, c, def);
    if (d >= 99) continue;
    const req = jobRequirements(def, effectsFor(ctx, c));
    const stats = { ...c.stats };
    for (const [k, v] of Object.entries(req)) stats[k] = Math.max(stats[k] ?? 0, v);
    const s = jobScore(ctx, c, def, { stats }) / (1 + 0.35 * d);
    if (!best || s > best.score) best = { def, score: s, deficit: d };
  }
  return best?.def ?? null;
}

/** The stat that matters most to a character now (current job's rank-up stat, else its target job). */
function keyStat(ctx, c) {
  const cur = c.job && c.job.id !== PART_TIME_ID ? jobDef(ctx.data, c.job.id) : null;
  if (cur?.rankUp?.stat) return cur.rankUp.stat;
  return targetJob(ctx, c)?.rankUp?.stat ?? 'int';
}

/** Is +1 of `stat` useful to this character (job rank-up stat, a missing requirement, 수능 지력)? */
function statUseful(ctx, c, stat) {
  if (statOf(c, stat) >= statCap(ctx.data)) return false;
  if (keyStat(ctx, c) === stat) return true;
  const t = targetJob(ctx, c);
  if (t && !c.job) {
    const req = jobRequirements(t, effectsFor(ctx, c));
    if ((req[stat] ?? 0) > statOf(c, stat)) return true;
  }
  return stat === 'int' && !c.careerDone && c.examResult == null;
}

/** Final-ranking totals by character id (whatever `computeRanking` counts: cash − debt + items + later assets). */
function totals(room, data) {
  try {
    return new Map(computeRanking(room, { data }).map((r) => [r.charId, r.total]));
  } catch {
    return new Map(room.characters.map((c) => [c.id, (c.money ?? 0) - (c.debt ?? 0)]));
  }
}

/**
 * Value (만원) of a card to a character — shop price, adjusted for cards it cannot use / negative-EV lotto; blue cards
 * by what they do for this character (`room` given: requirement cards for its target job, 건강기원 부적 for risky jobs,
 * 월급 부적 by salary, 결혼운◎ / 인기 폭발◎ while single, 공적 카드 for jobs that need them).
 */
export function cardValue(data, c, cardId, room = null) {
  const def = cardDef(data, cardId);
  if (!def) return 0;
  if (def.kind === 'status') return 0;
  if (def.jobOnly) return c.job?.id === def.jobOnly ? def.price * 1.5 : def.price * 0.1;
  if (def.id === 'lotto') return def.price * 0.45; // EV 8.93 < 20
  if (cardColor(def) === 'blue' && room) return blueWorth(view(room, data), c, def);
  return def.price ?? 0;
}


/** Worth (만원) of holding a blue card (see cardValue). */
function blueWorth(ctx, c, def) {
  const e = def.effect ?? {};
  const regular = c.job && c.job.id !== PART_TIME_ID;
  if (e.requirement) {
    // needed at hiring time (or for a job change): worth a lot while the character's best job asks for it
    const needers = regularJobs(ctx.data).filter((j) => (j.requires?.cards ?? []).includes(def.id));
    const t = targetJob(ctx, { ...c, cards: [...(c.cards ?? []), { id: def.id }] });
    const wants = t && needers.some((j) => j.id === t.id);
    if (wants && !regular) return 130;
    return wants ? 50 : 20;
  }
  if (e.noInjury) {
    const risk = jobDef(ctx.data, c.job?.id)?.injuryRisk ?? targetJob(ctx, c)?.injuryRisk ?? 0;
    return risk > 0 ? 60 + risk * 400 : 15;
  }
  if (e.salaryBonus) return inJobEra(ctx.data, c) || c.job ? Math.max(30, salaryAmount(ctx, c) * e.salaryBonus * 8) : 35;
  if (e.affectionBonus || e.dateGain || e.match) return c.spouse ? 0 : 55;
  if (e.merit) return meritNeeded(jobDef(ctx.data, c.job?.id)) ? 90 : 20;
  return def.price ?? 0;
}

// ---------- prompt answers ----------

const enabled = (p) => p.options.filter((o) => !o.disabled);

/** `id` when `charId` may choose it (`optionsFor`), else the default (if allowed), else the first allowed one. */
function safeOption(p, id, charId) {
  const ok = optionsFor(p, charId);
  if (id && ok.some((o) => o.id === id)) return id;
  if (ok.some((o) => o.id === p.defaultOptionId)) return p.defaultOptionId;
  return ok[0]?.id ?? p.defaultOptionId;
}

const byMax = (list, f) => list.reduce((best, x) => (best == null || f(x) > f(best) ? x : best), null);

const ROUTES = ['love', 'career', 'money'];

/**
 * 갈림길: charm / a partner / a family → love (소개팅, dates → 프러포즈 → 맞벌이, births → 용돈), a well-paid job / int →
 * career (salary + job tiles), cash / luck → money (money tiles × 1.8, houses, treasures) — plus the personality bias
 * (cautious career, bold money). Cash counts RELATIVE to the room's average (rich rooms are not all money rooms).
 */
function answerRoute(ctx, c, p) {
  const k = knobs(c, ctx);
  const regular = c.job && c.job.id !== PART_TIME_ID;
  const P = ctx.data.partners ?? {};
  const proposeAt = P.affection?.proposeAt ?? 60;
  const maxKids = P.children?.max ?? 4;
  const others = ctx.room.characters.filter((x) => !x.finished || x.id === c.id);
  const avgCash = others.reduce((a, x) => a + Math.max(0, x.money ?? 0), 0) / Math.max(1, others.length);
  const relCash = Math.max(0, c.money ?? 0) / Math.max(50, avgCash);
  const charm = statOf(c, 'charm');
  const partner = !c.spouse && c.love?.partner;
  let family = 0;
  if (c.spouse) family = (c.children?.length ?? 0) < maxKids ? 1.5 : 0.5; // births (용돈 later) / outings
  else if (partner) family = 1.5 + Math.min(1, (c.love?.affection ?? 0) / proposeAt); // dates → 프러포즈 → 맞벌이
  else family = 1.5 + (charm >= 6 ? 1 : 0); // 소개팅: a partner right away
  const scores = {
    love: charm * 0.4 + family,
    career: 1.5 + (regular ? Math.min(3, salaryAmount(ctx, c) / 150) : 0) + statOf(c, 'int') * 0.2,
    money: Math.min(3, relCash * 1.5) + statOf(c, 'luck') * 0.2 + (c.house ? 0 : 1),
  };
  for (const [r, b] of Object.entries(k.routeBias)) scores[r] += b;
  const opts = enabled(p).filter((o) => ROUTES.includes(o.id));
  return byMax(opts, (o) => scores[o.id])?.id;
}

function answerHabit(ctx, c, p) {
  const opts = enabled(p);
  const withStat = opts.filter((o) => o.stat);
  if (!withStat.length) return null;
  const t = targetJob(ctx, c);
  const cap = statCap(ctx.data);
  let want = null;
  if (t) {
    const req = jobRequirements(t, effectsFor(ctx, c));
    const gaps = Object.entries(req).map(([k, v]) => [k, v - statOf(c, k)]).filter(([, g]) => g > 0);
    if (gaps.length) want = gaps.sort((a, b) => b[1] - a[1])[0][0];
    else if (t.requires?.education && statOf(c, 'int') < 7) want = 'int';
    else if (t.rankUp?.stat && statOf(c, t.rankUp.stat) < cap) want = t.rankUp.stat;
  }
  if (!want || statOf(c, want) >= cap) want = [...STAT_KEYS].sort((a, b) => statOf(c, a) - statOf(c, b))[0];
  return (withStat.find((o) => o.stat === want) ?? withStat[0]).id;
}

function answerExam(ctx, c, p) {
  const eff = effectsFor(ctx, c);
  const retake = !!p.context?.retake;
  const score = (choice) => {
    const ch = examChances(c, choice, ctx.data, { examBonus: eff.examBonus, retake });
    return ch.college + ch.elite * 0.5;
  };
  return score('guess') > score('study') ? 'guess' : 'study';
}

function answerCareer(ctx, c, p) {
  const ids = enabled(p).map((o) => o.id);
  if (ids.includes('college')) return 'college';
  if (ids.includes('retake')) {
    const eff = effectsFor(ctx, c);
    const best = Math.max(...['study', 'guess'].map((ch) => examChances(c, ch, ctx.data, { examBonus: eff.examBonus, retake: true }).college));
    if (best >= knobs(c, ctx).retake) return 'retake';
  }
  return 'job';
}

function answerMilitary(ctx, c, p) {
  const ids = enabled(p).map((o) => o.id);
  const strJob = keyStat(ctx, c) === 'str';
  if (ids.includes('later')) return strJob ? 'now' : 'later'; // 전역 체력 +2 before the job offer helps str jobs
  if (ids.includes('volunteer')) return strJob || personaOf(c, ctx) === 'bold' ? 'volunteer' : 'skip';
  return null;
}

function answerJobOffer(ctx, c, p) {
  const opts = enabled(p).filter((o) => jobDef(ctx.data, o.jobId ?? o.id));
  return byMax(opts, (o) => jobScore(ctx, c, jobDef(ctx.data, o.jobId ?? o.id)))?.id;
}

function answerJobTile(ctx, c, p) {
  const k = knobs(c, ctx);
  const ids = new Set(enabled(p).map((o) => o.id));
  const cur = jobDef(ctx.data, c.job?.id);
  const change = enabled(p).find((o) => o.id === 'change' && o.jobId);
  if (change && cur) {
    const nd = jobDef(ctx.data, change.jobId);
    const curScore = c.job.id === PART_TIME_ID ? 0 : jobScore(ctx, c, cur, { rank: c.job.rank });
    if (nd && jobScore(ctx, c, nd) > curScore * 1.15) return 'change';
  }
  if (ids.has('promotion') && !(c.job?.injured > 0)) {
    const chance = rankUpChance(ctx, c, { exam: true });
    if (chance >= k.promotion) return 'promotion';
  }
  if (ids.has('bonus')) {
    const b = ctx.data.balance.jobs.maxRankBonus ?? { chance: 0.5, luck: 0, salaryShare: 1 };
    const share = ctx.data.balance.jobs.overtime?.salaryShare ?? 0.6;
    const ev = clamp(b.chance + b.luck * statOf(c, 'luck'), 0, 0.95) * (b.salaryShare ?? 1);
    if (ev >= share || personaOf(c, ctx) === 'bold') return 'bonus';
  }
  if (ids.has('overtime')) return 'overtime';
  return null;
}

/** Expected worth of a shop offer to the character (compared with its price). */
function shopWorth(ctx, c, o, leaderGap) {
  if (o.itemId) {
    const def = itemDef(ctx.data, o.itemId);
    if (!def) return 0;
    let v = def.price * (def.resale ?? 0);
    for (const st of Object.keys(def.stats ?? {})) v += statUseful(ctx, c, st) ? 90 : 15;
    const e = def.effect ?? {};
    if (e.salaryBonus && (!e.jobs || e.jobs.includes(c.job?.id))) v += e.salaryBonus * salaryAmount(ctx, c) * 5;
    if (e.huntBonus || e.huntArmor) v += huntsAhead(ctx) * (e.huntArmor ? 25 : 20); // 세계 설정: 사스마타 / 갑옷
    v += seniorShopWorth(ctx.data, ctx.room, c, o.itemId); // 노년 역전: the item's 노년 활용 + a 골동품 경매 gain
    return v;
  }
  const def = cardDef(ctx.data, o.cardId);
  if (!def) return 0;
  if (cardColor(def) === 'blue') return blueWorth(ctx, c, def);
  switch (def.id) {
    case 'bonus':
      return c.job ? salaryAmount(ctx, c) : 20;
    case 'study':
      return statUseful(ctx, c, 'int') ? 80 : 20;
    case 'insider':
      return statUseful(ctx, c, 'charm') ? 80 : 20;
    case 'lawyer':
      return leaderGap >= 0 ? 70 : 20;
    case 'pledge':
      return c.job?.id === def.jobOnly ? 150 : 0;
    case 'insurance':
    case 'amulet':
      return 40;
    case 'exact_roll':
      return 70;
    case 'payday_rush':
      return inJobEra(ctx.data, c) ? paydayWorth(ctx, c) * 0.8 : 30;
    case 'big_roll':
    case 'small_roll':
      return 30;
    case 'remodel_ticket': // the best work at half the cost (needs a house)
      return remodelBlockReason(ctx.data, c, { ticket: true }) ? 10 : Math.max(0, ...remodelWorks(ctx.data, c, { ticket: true }).map((w) => num(w.ev)));
    case 'tax_audit':
    case 'cut_line':
    case 'noise':
    case 'complaint':
    case 'gossip':
      return leaderGap < 0 ? 45 : 15;
    default:
      return 10; // lotto (EV < price), coupon, energy, taxi
  }
}

function answerShop(ctx, c, p) {
  const k = knobs(c, ctx);
  const tot = totals(ctx.room, ctx.data);
  const mine = tot.get(c.id) ?? 0;
  const rival = Math.max(...ctx.room.characters.filter((x) => x.id !== c.id).map((x) => tot.get(x.id) ?? 0), -Infinity);
  const leaderGap = mine - rival;
  const cash = c.money ?? 0;
  const buys = enabled(p)
    .filter((o) => typeof o.price === 'number' && (o.cardId || o.itemId))
    .filter((o) => cash - o.price >= k.reserve)
    .map((o) => ({ o, gain: shopWorth(ctx, c, o, leaderGap) * k.shopMult - o.price }))
    .filter((x) => x.gain > 0);
  const best = byMax(buys, (x) => x.gain);
  return best ? best.o.id : enabled(p).find((o) => o.id === 'leave')?.id ?? null;
}

function answerHoliday(ctx, c, p) {
  const opts = enabled(p);
  const stake = (id) => opts.find((o) => o.id === id)?.stake ?? Infinity;
  const cash = c.money ?? 0;
  const style = knobs(c, ctx).stake;
  const has = (id) => opts.some((o) => o.id === id);
  if (style === 'high') {
    if (has('big') && cash >= 8 * stake('big')) return 'big';
    if (has('small') && cash >= 4 * stake('small')) return 'small';
  } else if (style === 'mid') {
    if (has('big') && cash >= 20 * stake('big')) return 'big';
    if (has('small') && cash >= 8 * stake('small')) return 'small';
  } else if (has('small') && cash >= 15 * stake('small')) return 'small';
  return has('pass') ? 'pass' : null;
}

// Stage 8 kinds (romance / family / real estate): read the machine-readable option fields when present
// (feature-detected, so older / newer option shapes fall back to the prompt default).
const hasField = (o, f) => o[f] !== undefined && o[f] !== null;
const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);
const priceOf = (o) => num(o.cost ?? o.price);

function affordable(ctx, c, o, reserveShare = 0.5) {
  if (!hasField(o, 'price') && !hasField(o, 'cost')) return true;
  return (c.money ?? 0) - priceOf(o) >= knobs(c, ctx).reserve * reserveShare;
}

/** 새 친구 (meet): the best candidate (★, 단짝 생활비, 찰떡궁합) — a CPU never passes on a friend. */
function answerMeet(ctx, c, p) {
  const people = enabled(p).filter((o) => hasField(o, 'partnerId') || hasField(o, 'stars'));
  if (!people.length) return null;
  const rng = subRng(ctx.room, c, 'meet');
  return byMax(people, (o) => num(o.stars) + num(o.salary) / 100 + (o.match ? 1.5 : 0) + rng.next() * 0.01)?.id;
}

/** 같이 놀기 (date): most 친밀도 for the money (gain − cost), within the reserve; else the cheapest. */
function answerDate(ctx, c, p) {
  const opts = enabled(p);
  const ok = opts.filter((o) => affordable(ctx, c, o));
  const scored = (ok.length ? ok : opts).map((o) => ({ o, s: num(o.gain) + num(o.chance) * 50 - priceOf(o) * 0.3 }));
  return byMax(scored, (x) => x.s)?.o.id ?? null;
}

/** 프러포즈: when the success chance clears the personality threshold, else the safer option (lowest chance). */
function answerPropose(ctx, c, p) {
  const opts = enabled(p);
  const chancy = opts.filter((o) => hasField(o, 'chance'));
  const best = byMax(chancy.filter((o) => num(o.chance) > 0 && affordable(ctx, c, o)), (o) => num(o.chance));
  if (best && num(best.chance) >= knobs(c, ctx).propose) return best.id;
  const safe = opts.filter((o) => o !== best);
  return (byMax(safe, (o) => -num(o.chance)) ?? null)?.id ?? null;
}

/**
 * 부동산: buy / swap to the listing that adds the most to the final total — value − cash cost − the current house
 * (trade-in) + the expected 노년 시세 gain (+15 % of the value difference until the market is drawn) — keeping a
 * cash reserve; 리모델링 of the current house when its best work is worth more; else pass.
 */
function answerHouse(ctx, c, p) {
  const k = knobs(c, ctx);
  const opts = enabled(p);
  const drift = ctx.room.housingMarket ? 0 : 0.15;
  const cur = c.house?.value ?? 0;
  const houses = opts
    .filter((o) => o.id !== 'remodel' && hasField(o, 'houseId') && hasField(o, 'price'))
    .map((o) => {
      const value = num(o.value, num(o.price));
      const cost = hasField(o, 'cost') ? num(o.cost) - num(o.refund) : num(o.price) - num(o.tradeIn); // < 0: money comes back
      return { o, cost, gain: value - cost - cur + drift * (value - cur) };
    })
    .filter((x) => x.gain > 0 && (c.money ?? 0) - x.cost >= k.reserve * 0.5);
  const buy = byMax(houses, (x) => x.gain);
  const work = opts.some((o) => o.id === 'remodel') ? bestRemodel(ctx, c, remodelWorks(ctx.data, c)) : null;
  if (work && work.ev > (buy?.gain ?? 0)) return 'remodel';
  if (buy) return buy.o.id;
  return opts.find((o) => !hasField(o, 'houseId'))?.id ?? null;
}

/**
 * The 리모델링 work worth doing: the best expected gain (`ev`, cost already off) that keeps the cash reserve; a bold CPU
 * goes for the big one (옥상 수영장: the widest spread) when it can pay. null = leave the house alone.
 */
function bestRemodel(ctx, c, works) {
  const spare = (c.money ?? 0) - knobs(c, ctx).reserve;
  const ok = works.filter((w) => w.price <= spare && num(w.ev) > 0);
  const spread = (w) => Math.max(...w.outcomes.map((o) => o.amount)) - Math.min(...w.outcomes.map((o) => o.amount));
  return byMax(ok, personaOf(c, ctx) === 'bold' ? spread : (w) => num(w.ev));
}

function answerRemodel(ctx, c, p) {
  const best = bestRemodel(ctx, c, enabled(p).filter((o) => o.workId));
  return best ? best.id : 'leave';
}

// Stage 9 submaps: skipping a spin costs roughly one landing (never near the goal); bold CPUs gamble more.

/** Rough worth (만원) of one landing for a character — what a skipped spin gives up. */
function spinWorth(ctx, c) {
  try {
    return Math.max(40, expectedLanding(ctx, c, 'plain'));
  } catch {
    return 60;
  }
}

/** 고향: rest (skip a spin, 체력 + a bigger 용돈) only when 체력 helps and the goal is far; else a visit. */
function answerHometown(ctx, c, p) {
  const opts = enabled(p);
  const rest = opts.find((o) => o.id === 'rest');
  const visit = opts.find((o) => o.id === 'visit');
  if (!rest || !visit) return null;
  if (personaOf(c, ctx) === 'bold' || nearEnd(ctx.room, c)) return 'visit';
  const statGain = (o) => Object.entries(o.stats ?? {}).reduce((s, [k, v]) => s + (v > 0 ? (statUseful(ctx, c, k) ? 60 : 15) * v : 0), 0);
  const restScore = num(rest.money) + statGain(rest) - spinWorth(ctx, c) * num(rest.skipTurns, 1);
  const visitScore = num(visit.money) + statGain(visit);
  return restScore > visitScore ? 'rest' : 'visit';
}

/**
 * 사찰: a wish when the CPU is on its way to 산신령 (a wish already granted) or the odds are good for a bold one;
 * else training a useful stat (not near the goal, not bold); else a wish at ≥ 50 % within the reserve; else leave.
 */
function answerTemple(ctx, c, p) {
  const k = knobs(c, ctx);
  const opts = enabled(p);
  const wish = opts.find((o) => o.id === 'wish');
  const wishOk = wish && (c.money ?? 0) - priceOf(wish) >= k.reserve * 0.3;
  const bold = personaOf(c, ctx) === 'bold';
  if (wishOk && num(wish.treasures) > 0 && bestTreasureWish(ctx, c, wishOptions(ctx.room, ctx.data, c, 'temple')) >= 20) return 'wish'; // a 보물 소원 worth the trip
  if (wishOk && ((c.wishes ?? 0) >= 1 || (bold && num(wish.chance) >= 0.4))) return 'wish';
  if (!bold && !nearEnd(ctx.room, c)) {
    const trains = opts.filter((o) => o.id.startsWith('train:') && o.stat && statUseful(ctx, c, o.stat));
    const best = byMax(trains, (o) => (o.stat === keyStat(ctx, c) ? 2 : 1) - statOf(c, o.stat) * 0.01);
    if (best) return best.id;
  }
  if (wishOk && num(wish.chance) >= 0.5) return 'wish';
  return opts.find((o) => o.id === 'leave')?.id ?? null;
}

/** 제주도: a trip within the reserve (bold: always when affordable; others when 매력 / 운 help or cash is ample). */
function answerJeju(ctx, c, p) {
  const k = knobs(c, ctx);
  const trip = enabled(p).find((o) => o.id === 'trip');
  if (!trip) return 'skip';
  const left = (c.money ?? 0) - priceOf(trip);
  if (personaOf(c, ctx) === 'bold' && left >= k.reserve * 0.5) return 'trip';
  const useful = Object.keys(trip.stats ?? {}).some((st) => statUseful(ctx, c, st));
  if (left >= k.reserve * (useful ? 1 : 2)) return 'trip';
  return 'skip';
}

/**
 * 인생역전: cautious CPUs pass; normal ones buy a lotto ticket only when trailing the leader with cash to spare;
 * bold ones bet on horses — 10배 when far behind the leader (a catch-up gamble), else 2배 with ample cash, else
 * the lotto.
 */
function answerReversal(ctx, c, p) {
  const k = knobs(c, ctx);
  const opts = enabled(p);
  const has = (id) => opts.some((o) => o.id === id);
  const persona = personaOf(c, ctx);
  if (persona === 'cautious') return 'skip';
  const tot = totals(ctx.room, ctx.data);
  const mine = tot.get(c.id) ?? 0;
  const leader = Math.max(...ctx.room.characters.map((x) => tot.get(x.id) ?? 0));
  const gap = leader - mine;
  const cash = c.money ?? 0;
  // the final race's 인생역전섬: 조기 은퇴 to lock in a comfortable lead (the trouble spots / gambles are behind);
  // 전 재산 올인 only when far behind with a gap the rest of the race cannot close
  const second = Math.max(-Infinity, ...ctx.room.characters.filter((x) => x.id !== c.id).map((x) => tot.get(x.id) ?? 0));
  if (has('retire') && persona !== 'bold' && mine > 0 && mine >= second * (persona === 'cautious' ? 1.3 : 1.5) + 300) return 'retire';
  const ai = opts.find((o) => o.id === 'allIn');
  if (ai && gap > Math.max(persona === 'bold' ? 600 : 1000, cash * (persona === 'bold' ? 3 : 5)) && stepsToGoal(ctx.room, c) < 25) return 'allIn';
  if (persona === 'bold') {
    const h10 = opts.find((o) => o.id === 'horse:10');
    if (h10 && gap > num(h10.stake) * 4) return 'horse:10';
    if (has('horse:2') && cash >= k.reserve * 2) return 'horse:2';
    if (has('lotto')) return 'lotto';
    return 'skip';
  }
  if (has('lotto') && gap > 0 && cash >= k.reserve) return 'lotto';
  return 'skip';
}

// ---------- loop maps ----------

/** Worth (만원) of a 「그냥 지나가기」 buff until the next 찬스 광장 (~27 tiles ≈ one or two paydays). */
function buffWorth(ctx, c, buff) {
  switch (buff?.id) {
    case 'salaryX2':
      return paydayWorth(ctx, c) * 1.1;
    case 'moneyX15':
      return 45;
    case 'lossShield':
      return 40;
    case 'statUp':
      return 30;
    default:
      return 0;
  }
}

/** Worth of a 보물 소원 option: chance × what everybody may guess the treasure is worth − 시주. */
function treasureWishWorth(ctx, o) {
  const holder = ctx.room.characters.find((x) => x.id === o.holderId);
  const t = holder?.treasures?.find((x) => x.uid === o.uid);
  return t ? num(o.chance) * treasureEstimate(ctx.room, ctx.data, t) - priceOf(o) : 0;
}

const bestTreasureWish = (ctx, c, opts) => Math.max(0, ...opts.filter((o) => o.uid && !o.disabled).map((o) => treasureWishWorth(ctx, o)));

/**
 * Worth of every wish of a place [{id, v}] (enabled ones within the reserve): 나를 위한 소원 (chance × (money + 운)) − 시주 (+ a push
 * toward 산신령 once a couple of wishes came true), 모두를 위한 소원 (운 for sure; the gifts help rivals), 보물 소원.
 */
function wishScores(ctx, c, opts) {
  const k = knobs(c, ctx);
  const cash = c.money ?? 0;
  const luckWorth = statUseful(ctx, c, 'luck') ? 60 : 20;
  const spirit = ctx.data.jobs?.jobs?.find((j) => j.id === 'mountain_spirit')?.unlock?.wishes ?? 99;
  const pursuit = (c.wishes ?? 0) >= spirit - 2 && inJobEra(ctx.data, c) ? 60 : 0;
  return opts
    .filter((o) => !o.disabled && o.id !== 'back' && cash - priceOf(o) >= k.reserve * 0.2)
    .map((o) => {
      if (o.uid) return { id: o.id, v: treasureWishWorth(ctx, o) };
      if (o.id === 'all') return { id: o.id, v: luckWorth - priceOf(o) - num(o.gift) * num(o.others) * 0.5 }; // never a wish toward 산신령
      return { id: o.id, v: num(o.chance) * (num(o.money) + luckWorth + pursuit) - priceOf(o) + (personaOf(c, ctx) === 'bold' ? 10 : 0) };
    });
}

/** 소원 메뉴: the best wish when it beats 「다음에 빌기」 (찬스 광장: its buff, unless 딱 멈춤 gives that anyway). */
function answerWishPick(ctx, c, p) {
  const best = byMax(wishScores(ctx, c, enabled(p)), (x) => x.v);
  const back = p.context?.exact ? 0 : buffWorth(ctx, c, p.context?.buff);
  return best && best.v > back ? best.id : 'back';
}

/** 집 보러 가기: what the listing should bring (a rough 60 % chance to see the best affordable house; 리모델링 counts too). */
function houseViewWorth(ctx, c) {
  const k = knobs(c, ctx);
  const mult = priceMult(ctx, c);
  const cur = c.house?.value ?? 0;
  const credit = tradeInValue(ctx.data, c);
  const gains = houseDefs(ctx.data)
    .filter((d) => !d.lucky && (!d.eras || d.eras.includes(c.era)) && d.id !== c.house?.id && houseAvailable(ctx.room, d, c))
    .map((d) => ({ cost: d.price * mult - credit, value: d.value * mult }))
    .filter((x) => (c.money ?? 0) - x.cost >= k.reserve * 0.5)
    .map((x) => x.value - x.cost - cur + 0.15 * (x.value - cur));
  const work = c.house ? bestRemodel(ctx, c, remodelWorks(ctx.data, c)) : null;
  return Math.max(0, 0.6 * Math.max(0, ...gains), num(work?.ev));
}

/**
 * 보물섬: go deeper while the expected bag grows — chance × (bag + the mean estimate of that depth) > bag; an unused 보물
 * 지도 (`saved`) takes the risk away.
 */
function answerExpedition(ctx, c, p) {
  const deeper = enabled(p).find((o) => o.id === 'deeper');
  if (!deeper) return 'home';
  if (deeper.saved) return 'deeper';
  const guess = (b) => treasureEstimate(ctx.room, ctx.data, { id: b.treasureId, about: b.about });
  const bag = (p.context?.bag ?? []).reduce((s, b) => s + guess(b), 0);
  const pool = tierPool(ctx.data, c.era, deeper.tier);
  const weight = pool.reduce((s, t) => s + (t.weight ?? 1), 0) || 1;
  const mean = pool.reduce((s, t) => s + (t.weight ?? 1) * guess({ treasureId: t.id }), 0) / weight;
  return num(deeper.chance) * (bag + mean) > bag ? 'deeper' : 'home';
}

/**
 * 찬스 광장: the option with the best expected worth — 소원 (the best one of the wish menu), 구입 (the best listing's shop
 * worth), 집 보러 가기, 이직 (a clearly better job), 지나가기 (the buff; worth nothing extra after 딱 멈춤, where every choice
 * brings it). Personality: cautious leans on the buff, bold on wishes.
 */
function answerPassTile(ctx, c, p) {
  return byMax(passScores(ctx, c, p), (x) => x.v)?.id ?? null;
}

/** 찬스 광장 option scores [{id, v}] (enabled options the CPU would consider; see answerPassTile). */
export function cpuPassScores(room, charId, data = null, opts = {}) {
  data = roomData(room, data); // the room's world (jobs, items, cards …)
  const p = room.turn?.pending;
  const c = room.characters.find((x) => x.id === charId);
  if (!p || p.kind !== 'passTile' || !c) return [];
  return passScores(view(room, data, opts), c, p);
}

function passScores(ctx, c, p) {
  const k = knobs(c, ctx);
  const persona = personaOf(c, ctx);
  const opts = enabled(p);
  const cash = c.money ?? 0;
  const scores = [];
  for (const o of opts) {
    let v = null;
    if (o.id === 'wish') v = byMax(wishScores(ctx, c, wishOptions(ctx.room, ctx.data, c, 'pass')), (x) => x.v)?.v ?? null;
    else if (o.id === 'houseView') v = houseViewWorth(ctx, c) || null;
    else if (o.id === 'buy') {
      const tot = totals(ctx.room, ctx.data);
      const mine = tot.get(c.id) ?? 0;
      const rival = Math.max(...ctx.room.characters.filter((x) => x.id !== c.id).map((x) => tot.get(x.id) ?? 0), -Infinity);
      const best = byMax(
        (o.offers ?? []).filter((x) => cash - num(x.price) >= k.reserve).map((x) => shopWorth(ctx, c, { ...(x.kind === 'item' ? { itemId: x.id } : { cardId: x.id }), price: x.price }, mine - rival) * k.shopMult - num(x.price)),
        (g) => g,
      );
      if (best != null && best > 0) v = best * 0.9;
    } else if (o.id === 'jobChange' && o.jobId && c.job) {
      const nd = jobDef(ctx.data, o.jobId);
      const cur = jobDef(ctx.data, c.job.id);
      const curScore = c.job.id === PART_TIME_ID ? 0 : jobScore(ctx, c, cur, { rank: c.job.rank });
      const gain = jobScore(ctx, c, nd) - curScore * 1.15;
      if (gain > 0) v = gain * 2;
    } else if (o.id === 'pass') v = p.context?.exact ? 0 : buffWorth(ctx, c, o.buff) * (persona === 'cautious' ? 1.2 : 1);
    if (v != null) scores.push({ id: o.id, v });
  }
  return scores;
}

/** 동아리: the club training the stat the CPU's target job needs most (else its key stat). */
function answerClub(ctx, c, p) {
  const opts = enabled(p);
  const t = targetJob(ctx, c);
  let want = keyStat(ctx, c);
  if (t) {
    const req = jobRequirements(t, effectsFor(ctx, c));
    const gap = Object.entries(req).map(([st, v]) => [st, v - statOf(c, st)]).filter(([, g]) => g > 0).sort((a, b) => b[1] - a[1])[0];
    if (gap) want = gap[0];
  }
  const score = (o) => {
    const def = clubDef(ctx.data, o.id);
    const stats = [...Object.keys(def?.stats ?? o.stats ?? {}), ...(def?.train ?? o.train ?? [])];
    return stats.filter((st) => st === want).length * 2 + (t && (def?.jobs ?? o.jobs ?? []).includes(t.id) ? 1.5 : 0);
  };
  return byMax(opts, score)?.id ?? null;
}

/** 전 재산 올인: any number is as good as another (a plain random roll) — a stable pick from the sub-RNG. */
function answerAllIn(ctx, c, p) {
  const opts = enabled(p);
  return opts.length ? opts[subRng(ctx.room, c, 'allIn').int(0, opts.length - 1)].id : null;
}

// 세계 설정 (치이카와 모드): 토벌 / 풀뽑기 검정

/** Rough number of 토벌 tiles still ahead of a character this game (0 in a world without hunt tiles). */
function huntsAhead(ctx) {
  const pools = Object.values(ctx.data.board?.eras ?? {}).some((e) => (e.pool ?? []).some((t) => t.type === 'hunt'));
  return pools ? 2 : 0;
}

/**
 * 토벌: fight when the expected outcome beats running away — chance × (mean reward + a little for the 토벌 count / 체력
 * chance / the 전설의 토벌자 pursuit) − (1 − chance) × (mean loss + the injury's cost: half a salary twice). Cautious CPUs
 * want a margin, bold ones accept a small expected loss.
 */
function answerHunt(ctx, c, p) {
  const fight = enabled(p).find((o) => o.id === 'fight');
  if (!fight) return 'run';
  const cfg = ctx.data.hunts?.balance ?? {};
  const chance = num(fight.chance);
  const [lo, hi] = Array.isArray(fight.reward) ? fight.reward : [0, 0];
  const scale = cfg.eraScale?.[c.era] ?? 1;
  const loss = (((cfg.failLoss?.min ?? 20) + (cfg.failLoss?.max ?? 50)) / 2) * scale * (fight.armor ? 0.5 : 1);
  const hurt = fight.armor || !c.job ? 0 : (cfg.injuryOnFail ?? 0) * salaryAmount(ctx, c);
  const legend = (ctx.data.jobs?.jobs ?? []).find((j) => j.hidden && j.unlock?.hunts != null);
  const pursuit = legend && !c.hiddenUnlocked?.includes(legend.id) && huntCount(c) >= legend.unlock.hunts - 3 ? 40 : 10;
  const ev = chance * ((lo + hi) / 2 + pursuit) - (1 - chance) * (loss + hurt);
  const persona = personaOf(c, ctx);
  const margin = persona === 'cautious' ? 20 : persona === 'bold' ? -10 : 0;
  return ev > margin ? 'fight' : 'run';
}

/**
 * 풀뽑기 검정소: take the exam when its expected worth beats a day of work — the value of one more level (work pay +50 %
 * from then on, a 풀뽑기 일꾼 requirement / salary, the road to 1급 명인) × pass chance − fee. Kids eras: the exam is free.
 */
function answerWeed(ctx, c, p) {
  const ops = enabled(p);
  const exam = ops.find((o) => o.id === 'exam');
  const work = ops.find((o) => o.id === 'work');
  if (!exam) return work ? 'work' : null;
  const level = weedLevel(c);
  const t = targetJob(ctx, c);
  const needs = t?.requires?.weed != null && level < t.requires.weed;
  const weeder = (ctx.data.balance.weed?.work?.weederJobs ?? ['weeder', 'weed_sage']).includes(c.job?.id);
  const sage = (ctx.data.jobs?.jobs ?? []).some((j) => j.hidden && j.unlock?.weed != null) && level >= 2 ? 50 : 0;
  const value = 35 + (needs ? 120 : 0) + (weeder ? 60 : 0) + sage;
  const evExam = num(exam.chance) * value - num(exam.fee);
  return evExam > num(work?.amount) ? 'exam' : 'work';
}

/**
 * 생일 파티: gift only when the 답례 stat is useful (job / target job / 수능) and the expected stat worth beats the gift plus
 * half of it (the money goes to a rival); otherwise the default (모른 척하기).
 */
function answerGroupGift(ctx, c, p) {
  const o = enabled(p).find((x) => x.id === 'gift');
  const t = o?.thanks;
  if (!t || !statUseful(ctx, c, t.stat) || (c.money ?? 0) - priceOf(o) < knobs(c, ctx).reserve * 0.2) return null;
  return num(t.chance) * 60 > priceOf(o) * 1.5 ? 'gift' : null;
}

/** 고마운 친구 / 병문안: any friend (CPUs like everybody the same). */
function answerFriendPick(ctx, c, p) {
  const opts = enabled(p);
  return opts.length ? opts[subRng(ctx.room, c, 'friendPick').int(0, opts.length - 1)].id : null;
}

/** Below this cash (만원) no CPU pays for a 다 같이 여행. */
const TRIP_CASH = 100;
const tripTooDear = (c, p, o) => p.kind === 'friendAll' && o.id === 'join' && (c.money ?? 0) < TRIP_CASH;

/** 칭찬 릴레이: 아무나. 다 같이 여행: go when 매력 or 운 is useful and there is cash to spare. */
function answerFriendAll(ctx, c, p) {
  const join = enabled(p).find((o) => o.id === 'join');
  if (!join) return 'random';
  return !tripTooDear(c, p, join) && (statUseful(ctx, c, 'charm') || statUseful(ctx, c, 'luck')) ? 'join' : 'stay';
}

// ---------- 노년 역전 (senior.js): 🏝️ 한방역전섬 / 🏆 노년 대회 / 🔨 골동품 경매 ----------

/** Expected share of `rivals` (totals) a total beats, smoothed over ± `spread` (the race still ahead), 0..1. */
function beatShare(rivals, total, spread) {
  if (!rivals.length) return 1;
  return rivals.reduce((s, x) => s + 1 / (1 + Math.exp(-(total - x) / spread)), 0) / rivals.length;
}

/**
 * 한방역전섬: the option with the best expected standing — every outcome's total against the rivals' visible totals
 * (smoothed by the race still ahead); a bust also loses the race ahead, 조기 은퇴 locks the total + the prize but gives the
 * race ahead up. So a trailing CPU gambles (half stakes first; all-in only when nothing else can close the gap), a leader
 * passes or retires. Cautious CPUs want a margin before betting, bold ones less.
 */
function answerIsland(ctx, c, p) {
  const opts = enabled(p);
  const persona = personaOf(c, ctx);
  const tot = totals(ctx.room, ctx.data);
  const mine = tot.get(c.id) ?? 0;
  const rivals = ctx.room.characters.filter((x) => x.id !== c.id).map((x) => tot.get(x.id) ?? 0);
  const future = tilesAhead(ctx.room, c).length * 12; // ~70 per landing, a landing every ~5.5 tiles
  const spread = 120 + future * 0.6;
  const cash = Math.max(0, c.money ?? 0);
  const betBias = persona === 'cautious' ? -0.04 : persona === 'bold' ? 0.02 : 0;
  const score = (o) => {
    if (o.id === 'pass') return beatShare(rivals, mine, spread);
    if (o.id === 'retire') return beatShare(rivals, mine + num(o.prize) - future, spread * 0.8) - 0.01;
    if (!o.tier) return -1;
    const stake = num(o.stake);
    const win = beatShare(rivals, mine + stake * (num(o.mult) - 1), spread);
    const lose = o.bust ? beatShare(rivals, mine - cash - future, spread) : beatShare(rivals, mine - stake, spread);
    return num(o.chance) * win + (1 - num(o.chance)) * lose + betBias;
  };
  return byMax(opts, score)?.id ?? null;
}

/** 행운의 숫자: any first number is as good as another (a plain random roll) — a stable pick from the sub-RNG. */
function answerIslandPick(ctx, c, p) {
  const opts = enabled(p);
  return opts.length ? opts[subRng(ctx.room, c, 'islandPick').int(0, opts.length - 1)].id : null;
}

/** 노년 대회: the entry tier with the best expected prize (server `ev`) above the personality's margin, else 구경. */
function answerContest(ctx, c, p) {
  const persona = personaOf(c, ctx);
  const k = knobs(c, ctx);
  const cash = c.money ?? 0;
  const margin = persona === 'cautious' ? 10 : persona === 'bold' ? -15 : 0;
  const tiers = enabled(p).filter((o) => o.tier && cash - num(o.fee) >= k.reserve * 0.1);
  const best = byMax(tiers, (o) => num(o.ev) + (persona === 'bold' ? num(o.prize) * 0.05 : 0));
  return best && num(best.ev) > margin ? best.id : enabled(p).some((o) => o.id === 'watch') ? 'watch' : null;
}

/**
 * 골동품 경매: sell what gains the most — an item when its expected hammer price beats its ranking value + the 노년 활용
 * still ahead, a treasure by its expected appraisal (hidden), else the 잡동사니 (free money).
 */
function answerAuction(ctx, c, p) {
  const ev = hammerEv(ctx.data);
  const careful = personaOf(c, ctx) === 'cautious' ? 15 : 0;
  const gain = (o) => {
    if (o.kind === 'item') return num(o.ev) - itemAuctionBase(ctx.data, o.itemId) - seniorUseWorth(ctx.data, ctx.room, c, o.itemId) - careful;
    if (o.kind === 'treasure') return treasureGuess(ctx.data, o.treasureId, { room: ctx.room, t: c.treasures?.find((t) => t.uid === o.uid) }) * (ev - 1) - careful;
    if (o.kind === 'junk') return num(o.ev);
    return 0;
  };
  const best = byMax(enabled(p), gain);
  return best && gain(best) > 0 ? best.id : enabled(p).some((o) => o.id === 'leave') ? 'leave' : null;
}

/** 한판 승부: 가위바위보 / 눈치 룰렛 = any pick (sub-RNG), 먼저 탭하기 = always taps (`duelTapMs` = how fast). */
function answerDuel(ctx, c, p) {
  if (p.context?.game === 'tap') return 'tap';
  const opts = enabled(p).filter((o) => o.id !== 'random');
  return opts.length ? opts[subRng(ctx.room, c, 'duel').int(0, opts.length - 1)].id : null;
}

/** A CPU's reaction time in 먼저 탭하기 (ms): `balance.duel.cpuTapMs[level]`, slower CPUs at easier levels. */
function duelTapMs(ctx, c) {
  const [lo, hi] = ctx.data.balance.duel?.cpuTapMs?.[ctx.level] ?? [400, 700];
  return subRng(ctx.room, c, 'duel:tap').int(lo, hi);
}

/** kind → (ctx, c, pending) → optionId | null (null = the prompt's default). Unknown kinds use the default. */
export const CPU_ANSWERS = {
  routeChoice: answerRoute,
  groupGift: answerGroupGift,
  friendPick: answerFriendPick,
  friendAll: answerFriendAll,
  habit: answerHabit,
  exam: answerExam,
  career: answerCareer,
  military: answerMilitary,
  jobOffer: answerJobOffer,
  jobTile: answerJobTile,
  hiddenJobOffer: (ctx, c, p) => (enabled(p).some((o) => o.id === 'accept') ? 'accept' : null),
  shop: answerShop,
  holiday: answerHoliday,
  meet: answerMeet,
  date: answerDate,
  propose: answerPropose,
  house: answerHouse,
  remodel: answerRemodel,
  // Stage 9 submaps
  hometown: answerHometown,
  temple: answerTemple,
  jeju: answerJeju,
  reversal: answerReversal,
  // loop maps
  passTile: answerPassTile,
  wishPick: answerWishPick,
  expedition: answerExpedition, // 보물섬
  club: answerClub,
  allIn: answerAllIn,
  // 세계 설정 (치이카와 모드)
  hunt: answerHunt,
  weed: answerWeed,
  // 노년 역전
  island: answerIsland,
  islandPick: answerIslandPick,
  contest: answerContest,
  auction: answerAuction,
  // 같은 칸에서 만나면 한판
  duel: answerDuel,
};

/**
 * The option a CPU character picks for the pending prompt (always an enabled option id). Level (`opts.level`, else the
 * room's CPU 난이도): 'hard' = the strong heuristic (CPU_ANSWERS) alone; 'easy' (the default real CPUs) = the
 * personality's preference table (`easyAnswer`, balance.json `cpu`), which may lean on the heuristic's pick through its
 * `best` key; 'normal' = the heuristic with chance `cpu.levels.normal.hardShare`, else the table.
 */
export function cpuAnswer(room, charId, data = null, opts = {}) {
  data = roomData(room, data); // the room's world (jobs, items, cards …)
  const p = room.turn?.pending;
  const c = room.characters.find((x) => x.id === charId);
  if (!p || !c) return null;
  const ctx = view(room, data, opts);
  const hard = () => {
    try {
      return CPU_ANSWERS[p.kind]?.(ctx, c, p) ?? null;
    } catch {
      return null; // a heuristic must never block the game: fall back to the default
    }
  };
  let id = null;
  if (ctx.level === 'hard' || (ctx.level === 'normal' && levelRoll(ctx, c, 'hardShare', `answer:${p.kind}`))) id = hard();
  else {
    try {
      id = easyAnswer(ctx, c, p, () => safeOption(p, hard(), c.id));
    } catch {
      id = null;
    }
    id ??= hard();
  }
  return safeOption(p, id, c.id);
}

// ---------- the real CPUs (level 'easy'): personality preference tables ----------
//
// The strong heuristic above beats casual human players most of the time (CPU 87–92 % of wins against random
// players). The real CPUs are deliberately weaker and play by personality (balance.json `cpu`, every number tunable):
// for each prompt kind the personality's preference table gives every enabled option a weight — exact option ids,
// prefixes (`"train:"`, `"buy:"`, `"meet:"`, `"date:"`), `"*"` (any option), `"best"` (the strong heuristic's pick),
// `"default"` (the prompt's default) and `"dream"` (an option that leads to the CPU's seeded dream job) — and the CPU
// draws one with its hashed sub-RNG. 🐢 cautious = timid (keeps cash idle: no college loans, no houses, overtime over
// promotion exams, says 「조금 더 친하게」 instead of proposing, rests at home), 🔥 bold = reckless (favourite-horse bets
// and lotto tickets, shopping, house swaps, job hopping, 모두를 위한 소원 that hands money to everyone else — but never
// 전 재산 올인 or a 5배 / 10배 long shot: one lucky jackpot would hand a weak CPU the game), 🙂 normal = a mixture with
// plenty of 「그냥 끌리는 대로」 picks. Every pick is an enabled option of the prompt. Cards: maybe one red card per turn
// (`cardPlay`; sabotage only by the `sabotage` chance, at a random rival), skill rooms: mostly a number it likes
// (`aimRandom`). Decisions alone cannot make the CPUs lose often enough in this luck-heavy game, so against people they
// also carry a money handicap (cpuHandicap.js, `balance.cpu.handicap`).

/** Defaults for `balance.cpu` (used when the data has no `cpu` section or misses a key). */
const CPU_DEFAULTS = { prefs: { '*': { best: 3, '*': 1 } }, personalities: {}, levels: { normal: { hardShare: 0.1, cardHardShare: 0.1, aimRandom: 0.5 } } };

/**
 * CPU 난이도 'normal' (`balance.cpu.levels.normal`): each decision follows the strong heuristic with chance `hardShare`
 * (prompts) / `cardHardShare` (the card before the spin), else the personality table; in skill rooms it aims at a liked
 * (uniformly random) number with chance `aimRandom`, else at the best one ± noise. No money handicap at this level.
 */
function levelKnob(ctx, key) {
  const v = cpuConfig(ctx.data).levels?.[ctx.level]?.[key];
  return Number.isFinite(v) ? v : (CPU_DEFAULTS.levels[ctx.level]?.[key] ?? 0);
}

/** A hashed coin flip of the level knob `key` (sub-RNG: the game RNG is never consumed). */
const levelRoll = (ctx, c, key, salt) => subRng(ctx.room, c, `${ctx.level}:${salt}`).next() < levelKnob(ctx, key);

/** The CPU difficulty config (`balance.cpu`). */
export function cpuConfig(data = null) {
  return (data ?? roomData(null)).balance?.cpu ?? CPU_DEFAULTS;
}

/** A personality's knob (`cpu.personalities.<p>.<key>`), else the shared `cpu.<key>`, else `def`. */
function easyKnob(ctx, c, key, def) {
  const cfg = cpuConfig(ctx.data);
  return cfg.personalities?.[personaOf(c, ctx)]?.[key] ?? cfg[key] ?? def;
}

/** The preference table of a prompt kind: the personality's, else the shared one, else the shared fallback ('*'). */
function prefsFor(ctx, c, kind) {
  const cfg = cpuConfig(ctx.data);
  const own = cfg.personalities?.[personaOf(c, ctx)]?.prefs ?? {};
  const shared = cfg.prefs ?? CPU_DEFAULTS.prefs;
  return own[kind] ?? shared[kind] ?? own['*'] ?? shared['*'] ?? CPU_DEFAULTS.prefs['*'];
}

/** Weight of option `o` under preference table `prefs` (see the block comment above). */
export function prefWeight(prefs, o, { best = null, def = null, dream = null } = {}) {
  let w = 0;
  for (const [key, v] of Object.entries(prefs ?? {})) {
    if (key.startsWith('_') || !(v > 0)) continue;
    if (key === '*') w += v;
    else if (key === 'best') w += o.id === best ? v : 0;
    else if (key === 'default') w += o.id === def ? v : 0;
    else if (key === 'dream') w += dream?.(o) ? v : 0;
    else if (key.endsWith(':')) w += o.id.startsWith(key) ? v : 0;
    else w += o.id === key ? v : 0;
  }
  return w;
}

/** The weighted pick of the personality's preference table (null when every weight is 0). */
function easyAnswer(ctx, c, p, bestFn) {
  const prefs = prefsFor(ctx, c, p.kind);
  const opts = optionsFor(p, c.id).filter((o) => !tripTooDear(c, p, o));
  if (!opts.length) return null;
  const best = (prefs.best ?? 0) > 0 ? bestFn() : null;
  const match = DREAM_MATCH[p.kind];
  const dream = match && (prefs.dream ?? 0) > 0 ? (o) => match(ctx, c, o) : null;
  const ws = opts.map((o) => prefWeight(prefs, o, { best, def: p.defaultOptionId, dream }));
  const total = ws.reduce((a, b) => a + b, 0);
  if (!(total > 0)) return best;
  let r = subRng(ctx.room, c, `easy:${p.kind}`).next() * total;
  for (let i = 0; i < opts.length; i++) {
    r -= ws[i];
    if (r < 0) return opts[i].id;
  }
  return opts[opts.length - 1].id;
}

/**
 * The CPU's dream job: a regular job drawn from its seed (room seed + character id) among `cpu.dreamJobs.<p>` (else
 * every regular job) — what it trains for (습관 / 동아리), takes when offered and switches to. Spreads the CPUs over
 * all jobs (the strong heuristic sent most of them to the best-paid ones).
 */
export function cpuDreamJob(room, c, data = null, opts = {}) {
  data = roomData(room, data); // the room's world (jobs, items, cards …)
  const ctx = view(room, data, opts);
  const list = easyKnob(ctx, c, 'dreamJobs', null);
  const all = regularJobs(data).map((j) => j.id);
  const pool = Array.isArray(list) && list.some((id) => all.includes(id)) ? list.filter((id) => all.includes(id)) : all;
  return pool[cpuHash(room.seed ?? 0, c.id, 'dream') % pool.length];
}

/** Stats (and the requirement card's stat) the dream job still asks for, biggest gap first; else its rank-up stat. */
function dreamStats(ctx, c) {
  const def = jobDef(ctx.data, cpuDreamJob(ctx.room, c, ctx.data, ctx));
  if (!def) return [];
  const req = jobRequirements(def, effectsFor(ctx, c));
  const gaps = Object.entries(req)
    .map(([k, v]) => [k, v - statOf(c, k)])
    .filter(([, g]) => g > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([k]) => k);
  // a requirement card earned at graduation by the best stat (statCards: luck → 절대미각 …)
  const statCards = ctx.data.balance.cardSources?.statCards ?? {};
  for (const id of missingJobCards(c, def)) {
    const st = Object.keys(statCards).find((k) => statCards[k] === id);
    if (st && !gaps.includes(st)) gaps.push(st);
  }
  if (!gaps.length && def.rankUp?.stat) gaps.push(def.rankUp.stat);
  return gaps;
}

/** Does option `o` of a prompt kind lead toward the CPU's dream job? (kind → (ctx, c, o) → bool) */
const DREAM_MATCH = {
  jobOffer: (ctx, c, o) => (o.jobId ?? o.id) === cpuDreamJob(ctx.room, c, ctx.data, ctx),
  jobTile: (ctx, c, o) => o.id === 'change' && o.jobId === cpuDreamJob(ctx.room, c, ctx.data, ctx) && c.job?.id !== o.jobId,
  passTile: (ctx, c, o) => o.id === 'jobChange' && o.jobId === cpuDreamJob(ctx.room, c, ctx.data, ctx) && c.job?.id !== o.jobId,
  habit: (ctx, c, o) => !!o.stat && dreamStats(ctx, c)[0] === o.stat,
  // a dream job that needs a degree → 대학 (or 재수 for a better school)
  career: (ctx, c, o) => (o.id === 'college' || o.id === 'retake') && !!jobDef(ctx.data, cpuDreamJob(ctx.room, c, ctx.data, ctx))?.requires?.education,
  club: (ctx, c, o) => {
    const dream = cpuDreamJob(ctx.room, c, ctx.data, ctx);
    const def = clubDef(ctx.data, o.id);
    if ((def?.jobs ?? o.jobs ?? []).includes(dream)) return true;
    const want = dreamStats(ctx, c)[0];
    return !!want && [...Object.keys(def?.stats ?? {}), ...(def?.train ?? [])].includes(want);
  },
  shop: (ctx, c, o) => {
    const dream = jobDef(ctx.data, cpuDreamJob(ctx.room, c, ctx.data, ctx));
    if (o.cardId) return missingJobCards(c, dream ?? {}).includes(o.cardId);
    return false;
  },
  // 세계 설정: a dream job that asks for a 풀뽑기 검정 level → the exam; a 토벌 dream job → fight
  weed: (ctx, c, o) => o.id === 'exam' && weedLevel(c) < (jobDef(ctx.data, cpuDreamJob(ctx.room, c, ctx.data, ctx))?.requires?.weed ?? 0),
  hunt: (ctx, c, o) => o.id === 'fight' && (ctx.data.hunts?.balance?.hunterJobs ?? ['hunter']).includes(cpuDreamJob(ctx.room, c, ctx.data, ctx)),
};

/** Easy-level card play: maybe one red card (personality `cardPlay` chance), sabotage only by `sabotage` chance. */
function easyCardAction(ctx, c, hand, use) {
  const rng = subRng(ctx.room, c, 'easy:card');
  const reds = hand.filter((x) => cardColor(x.def) === 'red');
  if (!reds.length) return null;
  const full = (c.cards?.length ?? 0) >= handLimit(ctx.data);
  if (!full && !(rng.next() < easyKnob(ctx, c, 'cardPlay', 0.3))) return null;
  const targets = sabotageTargets(ctx.room, c);
  const wantSabotage = rng.next() < easyKnob(ctx, c, 'sabotage', 0.3);
  const pool = reds.filter((x) => (x.def.kind === 'sabotage' ? wantSabotage && targets.length : true));
  if (!pool.length) return null;
  const x = pool[rng.int(0, pool.length - 1)];
  if (x.def.kind === 'sabotage') return use(x, targets[rng.int(0, targets.length - 1)].id);
  if (x.def.effect?.exact) {
    const { min, max } = ctx.data.balance.spin;
    return use(x, null, { value: rng.int(min, max) });
  }
  return use(x);
}

// ---------- trades ----------

/** Accept an offer when what the CPU receives is worth at least what it gives (× personality margin). */
export function cpuTradeAccept(room, trade, data = null, opts = {}) {
  data = roomData(room, data); // the room's world (jobs, items, cards …)
  const to = room.characters.find((x) => x.id === trade.toId);
  if (!to) return false;
  const worth = (side, owner) => (side?.money != null ? side.money : cardValue(data, owner, side?.cardId, room));
  const get = worth(trade.give, to);
  let give = worth(trade.want, to);
  if (trade.want?.money != null && trade.want.money > (to.money ?? 0)) return false;
  if (trade.want?.cardUid && !to.cards?.some((k) => k.uid === trade.want.cardUid)) return false;
  // a card received into a full hand pushes out the oldest one (unless that is the card given away)
  if (trade.give?.cardId && trade.want?.cardUid == null && (to.cards?.length ?? 0) >= handLimit(data)) {
    const out = discardIndex(data, to.cards);
    if (out >= 0) give += cardValue(data, to, to.cards[out].id, room);
  }
  const ctx = view(room, data, opts);
  const margin = ctx.level !== 'easy' ? knobs(to, ctx).tradeMargin : easyKnob(ctx, to, 'tradeMargin', knobs(to, ctx).tradeMargin);
  return get > 0 && get >= give * margin;
}

// ---------- cards & spin ----------

/** Worth (만원) of the character's next payday (용돈 in kids eras, else salary + spouse salary; 월급 두 배 buff). */
function paydayWorth(ctx, c) {
  const buff = c.chanceBuff?.id === 'salaryX2' ? 2 : 1;
  if (!inJobEra(ctx.data, c) && !c.job) return ((ctx.data.balance.salary?.pocketMoney?.[c.era] ?? 0) + (c.club ? 25 : 0)) * buff;
  if (c.military?.status === 'serving') return 10;
  return (salaryAmount(ctx, c) + (c.spouse ? spouseSalary(ctx, c) : 0)) * buff;
}

/** Rough worth of a 찬스 광장 visit (a choice: at worst a buff). */
const PASS_WORTH = 35;
/** 노년 역전: the worth of one more landing in the final race (its tiles pay: contests, auctions, money ×1.5). */
const FINAL_LANDING = 8;

/** Rough worth of landing on a tile (for the energy / taxi decision). */
function tileWorth(ctx, c, tile) {
  if (!tile) return 0;
  switch (tile.type) {
    case 'salary':
      return paydayWorth(ctx, c);
    case 'pass':
      return PASS_WORTH;
    case 'money':
      return tile.amount ?? 50;
    case 'loss':
      return -(tile.amount ?? 50);
    case 'star': // 원작식 칸: the amount on the tile, else the grade's share of the era's money unit
      return tile.amount ?? (gradeInfo(ctx.data.board, 'star', tile.grade)?.mult ?? 1) * unit(ctx.data, c.era);
    case 'unlucky':
      return -(tile.amount ?? unit(ctx.data, c.era));
    case 'thrill':
      return 0.25 * unit(ctx.data, c.era);
    case 'job':
      return c.job ? 60 : 10;
    case 'card':
      return 40;
    case 'treasure': // Stage 9: an average appraisal (hidden)
      return 120;
    case 'hometown':
    case 'temple':
      return 30;
    case 'hunt': // 세계 설정: 토벌 (a fight or a free escape)
      return 40;
    case 'weed': // 풀뽑기 work pay or a 검정
      return 20;
    case 'contest': // 노년 역전: 노년 대회 (an entry or a free watch), 골동품 경매 (at least the 잡동사니), 한방역전섬
      return 35;
    case 'auction':
      return 25 + (c.items?.length ?? 0) * 25 + (c.treasures?.length ?? 0) * 15;
    case 'island':
      return 20;
    case 'goal':
      return (ctx.data.balance.goalPrizes?.[nextPlace(ctx.room) - 1] ?? 0) + 60;
    case 'event':
    case 'habit':
      return 20;
    case 'start':
      return 0;
    default:
      return 10;
  }
}

/** Expected tile worth of the next spin (`kind`: plain | plus2 | max2): the engine's walk (landingFor). */
function expectedLanding(ctx, c, kind) {
  const { min, max } = ctx.data.balance.spin;
  const worthOf = (move) => {
    const l = walkFor(ctx, c, move);
    return tileWorth(ctx, c, l.tile) + l.passes * PASS_WORTH;
  };
  const vals = [];
  for (let v = min; v <= max; v++) vals.push(v);
  if (kind === 'max2') {
    let sum = 0;
    for (const a of vals) for (const b of vals) sum += worthOf(Math.max(a, b));
    return sum / (vals.length * vals.length);
  }
  const add = kind === 'plus2' ? 2 : 0;
  return vals.reduce((sum, v) => sum + worthOf(v + add), 0) / vals.length;
}

/**
 * Where a move of `move` tiles (after spin mods) takes `c` — the engine's walk: military halving, the loop wraps,
 * paydays / the fork / the goal end the move, 찬스 광장 tiles passed with steps left pause it (counted in `passes`).
 * @returns {{tile, steps, passes}}
 */
function walkFor(ctx, c, move) {
  const board = ctx.room.board;
  const steps = c.military?.status === 'serving' ? Math.max(1, Math.ceil(move / 2)) : move;
  let pos = c.position;
  let n = 0;
  let passes = 0;
  for (; n < steps; n++) {
    const np = nextPosition(board, pos, c.route);
    if (!np) break;
    pos = np;
    const t = tileAt(board, pos);
    if (HALT_TYPES.includes(t?.type)) {
      n++;
      break;
    }
    if (t?.type === 'pass' && n < steps - 1) passes++;
  }
  return { tile: tileAt(board, pos), steps: n, passes };
}

// ---------- 룰렛 실력 모드: the CPU's target ----------

/** Worth of landing on a tile for the aim (tileWorth + the tiles it leaves out: heart, house, shop, submaps). */
function aimTileWorth(ctx, c, tile) {
  if (!tile) return 0;
  switch (tile.type) {
    case 'heart':
      return (c.spouse ? 15 : 40) * (tile.grade === 2 ? 1.6 : 1); // 왕하트
    case 'house':
      return c.house ? 10 : (c.money ?? 0) >= 300 ? 45 : 5;
    case 'shop':
      return (c.money ?? 0) >= 100 ? 25 : 5;
    case 'jeju':
    case 'reversal':
      return 30;
    case 'merge':
      return 5;
    default:
      return tileWorth(ctx, c, tile);
  }
}

/**
 * Where a roulette `value` takes `c` (the engine's order: spin mods plus / minus, 경차 1 → 2, military halving,
 * stops / the goal halt the walk). A pending taxi / noise second roll is random and ignored here.
 * @returns {{tile, steps}}
 */
function landingFor(ctx, c, value) {
  let move = value;
  for (const m of c.spinMods ?? []) {
    if (m.kind === 'plus') move += m.value ?? 0;
    else if (m.kind === 'minus') move -= m.value ?? 0;
  }
  move = Math.max(1, move);
  if (move === 1 && (c.items ?? []).some((id) => (itemDef(ctx.data, id)?.effect?.carMin ?? 0) > 1)) move = 2;
  return walkFor(ctx, c, move);
}

/**
 * Worth of one tile of progress: loop eras = the share of the next payday / 찬스 광장 a tile brings closer (18–25 tiles
 * per payday, ~27 per 찬스 광장); the final race also brings the goal (prize + bonus spins) closer.
 */
function progressWorth(ctx, c) {
  const era = ctx.room.board?.eras?.[c.position?.eraIndex ?? 0];
  // 노년 역전: the final race has no clock — its paydays halt everyone (collected at any speed) and every spin lands on a
  // paying tile (노년 대회 / 경매 / 돈 칸 ×1.5), so a tile of progress only brings the goal prize closer and costs a share of
  // the landings left (FINAL_LANDING per landing over ~5.5 tiles per spin)
  if (era?.final) return 60 / Math.max(10, stepsToGoal(ctx.room, c)) - FINAL_LANDING / 5.5;
  return paydayWorth(ctx, c) / 21.5 + PASS_WORTH / 27;
}

/**
 * Expected worth of every target 1..10 under the server's jitter: {target: worth}. A landing = its tile worth + the
 * 찬스 광장 passed (losses × the personality's `lossAversion`) + `aimSpeed` × the worth of a tile of progress per tile
 * moved (paydays / 찬스 광장 / the goal come closer; bold CPUs like distance more).
 */
export function cpuAimScores(room, charId, data = null, opts = {}) {
  data = roomData(room, data); // the room's world (jobs, items, cards …)
  const c = room.characters.find((x) => x.id === charId);
  if (!c || !room.board) return {};
  const ctx = view(room, data, opts);
  const k = knobs(c, ctx);
  const { min, max } = data.balance.spin;
  const speed = progressWorth(ctx, c);
  const worth = {};
  for (let v = min; v <= max; v++) {
    const { tile, steps, passes } = landingFor(ctx, c, v);
    const w = aimTileWorth(ctx, c, tile) + passes * PASS_WORTH;
    worth[v] = (w < 0 ? w * (k.lossAversion ?? 1) : w) + (k.aimSpeed ?? 0) * speed * steps;
  }
  const skill = data.balance.roulette?.skill ?? {};
  const scores = {};
  for (let t = min; t <= max; t++) {
    let s = 0;
    // 「빠를수록 위험」: each target's own spread (jitterByTarget)
    for (const [v, p] of Object.entries(skillDistribution(t, { jitter: skill.jitter, jitterByTarget: skill.jitterByTarget, min, max }))) s += p * worth[v];
    scores[t] = s;
  }
  return scores;
}

/**
 * The target a CPU aims at in a skill-mode room: the best expected landing among all numbers (ties → the bigger
 * number), then its
 * personality's aim error (`balance.roulette.cpu.aimNoise[personality]` = chance of ±1) from a hashed sub-RNG —
 * the game RNG is never consumed.
 */
export function cpuSkillTarget(room, charId, data = null, opts = {}) {
  data = roomData(room, data); // the room's world (jobs, items, cards …)
  const c = room.characters.find((x) => x.id === charId);
  const { min, max } = data.balance.spin;
  if (!c) return Math.round((min + max) / 2);
  const ctx = view(room, data, opts);
  if (ctx.level !== 'hard') {
    // the real CPUs aim like people: often at a number they just like (uniform), else the best one ± noise
    // (normal level: `cpu.levels.normal.aimRandom`)
    const rng = subRng(room, c, 'easy:aim');
    const share = ctx.level === 'normal' ? levelKnob(ctx, 'aimRandom') : easyKnob(ctx, c, 'aimRandom', 0.6);
    if (rng.next() < share) return rng.int(min, max);
  }
  const scores = cpuAimScores(room, charId, data, opts);
  let best = max;
  for (let t = max; t >= min; t--) if ((scores[t] ?? -Infinity) > (scores[best] ?? -Infinity) + 1e-9) best = t;
  const noise = data.balance.roulette?.cpu?.aimNoise?.[personaOf(c, ctx)] ?? 0;
  const rng = subRng(room, c, 'aim');
  if (rng.next() < noise) best = clamp(best + (rng.next() < 0.5 ? -1 : 1), min, max);
  return best;
}

/** Tiles left to the goal of the final race (loop eras have no goal → Infinity). */
function stepsToGoal(room, c) {
  const era = room.board?.eras?.[c.position?.eraIndex ?? 0];
  if (!era?.final) return Infinity;
  return Math.max(0, era.tiles.length - 1 - (c.position?.index ?? 0));
}

/** Near the end of the game: ≤ 12 tiles from the goal (final race), or the last round of a mode without one. */
function nearEnd(room, c) {
  const i = c.position?.eraIndex ?? 0;
  const era = room.board?.eras?.[i];
  if (era?.final) return stepsToGoal(room, c) <= 12;
  const last = i + 1 >= (room.board?.eras?.length ?? 0);
  return last && (room.turn?.eraTurns ?? 0) - (room.turn?.eraRound ?? 0) <= 0;
}

/** Other unfinished characters `c` may sabotage now (engine rule: not the same target this or last round). */
export function sabotageTargets(room, c) {
  const round = room.turn?.round ?? 0;
  return room.characters.filter((t) => t.id !== c.id && !t.finished && !((t.lastTargetedBy?.[c.id] ?? -Infinity) >= round - 1));
}

/**
 * The card a CPU plays before its spin (or null): 공약 when it has the job, a sabotage against the richest rival
 * (no lawyer card in hand, not targeted by anyone this / last round) when that rival is ahead, a stat card for a
 * stat that matters, energy / taxi when the expected landing improves or the goal is near. A full hand plays its
 * best card anyway.
 */
export function cpuCardAction(room, charId, data = null, opts = {}) {
  data = roomData(room, data); // the room's world (jobs, items, cards …)
  const t = room.turn;
  const c = room.characters.find((x) => x.id === charId);
  if (!c || !t || t.cardUsed || t.phase !== 'awaitSpin' || t.pending) return null;
  if (t.order?.[t.currentIndex] !== c.id) return null;
  const ctx = view(room, data, opts);
  const hand = (c.cards ?? []).map((k) => ({ k, def: cardDef(data, k.id) })).filter((x) => x.def && !cardBlockReason(room, c, x.def, data));
  if (!hand.length) return null;
  // a (nearly) full hand of red cards plays anyway (blue cards never leave by play)
  const reds = (c.cards ?? []).filter((k) => cardColor(cardDef(data, k.id)) === 'red').length;
  const full = (c.cards?.length ?? 0) >= handLimit(data) - 1 && reds > 0;
  const use = (x, targetId, extra = {}) => ({ type: 'useCard', characterId: c.id, cardUid: x.k.uid, ...(targetId ? { targetId } : {}), ...extra });
  if (ctx.level === 'easy' || (ctx.level === 'normal' && !levelRoll(ctx, c, 'cardHardShare', 'card'))) return easyCardAction(ctx, c, hand, use);
  const find = (id) => hand.find((x) => x.def.id === id);

  const pledge = find('pledge');
  if (pledge) return use(pledge);
  const ticket = find('remodel_ticket');
  if (ticket && bestRemodel(ctx, c, remodelWorks(data, c, { ticket: true }))) return use(ticket);

  const sabotage = hand.filter((x) => x.def.kind === 'sabotage');
  if (sabotage.length) {
    const tot = totals(room, data);
    const round = t.round ?? 0;
    const fresh = (x) => !Object.values(x.lastTargetedBy ?? {}).some((r) => r >= round - 1);
    const targets = sabotageTargets(room, c)
      .filter((x) => !x.cards?.some((k) => k.id === 'lawyer') && fresh(x))
      .sort((a, b) => (tot.get(b.id) ?? 0) - (tot.get(a.id) ?? 0) || (a.seq ?? 0) - (b.seq ?? 0));
    const target = targets[0];
    const mine = tot.get(c.id) ?? 0;
    if (target && ((tot.get(target.id) ?? 0) >= mine * knobs(c, ctx).sabotage || full)) {
      const pick =
        (target.money >= 300 && find('tax_audit')) ||
        (target.job && find('complaint')) ||
        find('cut_line') ||
        find('noise') ||
        (keyStat(ctx, target) === 'charm' && find('gossip')) ||
        (full ? sabotage.find((x) => x.def.id !== 'tax_audit' || target.money >= 50) : null);
      if (pick) return use(pick, target.id);
    }
  }

  for (const x of hand) {
    const st = Object.keys(x.def.effect?.stats ?? {}).find((k) => x.def.effect.stats[k] > 0);
    if (x.def.kind === 'instant' && st && (statUseful(ctx, c, st) || (full && statOf(c, st) < statCap(data)))) return use(x);
  }

  const near = nearEnd(room, c);
  const base = expectedLanding(ctx, c, 'plain');
  for (const [id, kind] of [['taxi', 'max2'], ['energy', 'plus2']]) {
    const x = find(id);
    if (!x) continue;
    if (near || full || expectedLanding(ctx, c, kind) - base >= 25) return use(x);
  }
  // red roulette cards: 딱 그 칸 (the best number), 큰 수 / 작은 수 (the better half), 월급날 직행 (payday now)
  const roll = rollCardChoice(ctx, c, hand, { full, near });
  if (roll) return use(roll.x, null, roll.value != null ? { value: roll.value } : {});
  return null;
}

/**
 * The red roulette card worth playing now (or null): each option's expected landing worth (tile + 찬스 광장 passed +
 * aimSpeed × progress per tile, like the skill-mode aim) against the plain roulette (skill rooms: the CPU's own aim).
 * Thresholds: 딱 그 칸 ≥ 40, 월급날 직행 ≥ 30, 큰 수 / 작은 수 ≥ 20 (any gain when the hand is full / near the end).
 */
function rollCardChoice(ctx, c, hand, { full, near }) {
  const room = ctx.room;
  const data = ctx.data;
  const { min, max } = data.balance.spin;
  const k = knobs(c, ctx);
  const speed = progressWorth(ctx, c);
  const worthOf = (v) => {
    const { tile, steps, passes } = landingFor(ctx, c, v);
    const w = aimTileWorth(ctx, c, tile) + passes * PASS_WORTH;
    return (w < 0 ? w * (k.lossAversion ?? 1) : w) + (k.aimSpeed ?? 0) * speed * steps;
  };
  const values = [];
  for (let v = min; v <= max; v++) values.push(worthOf(v));
  const mean = (lo, hi) => values.slice(lo - min, hi - min + 1).reduce((a, b) => a + b, 0) / (hi - lo + 1);
  const aimScores = isSkillRoom(room) ? cpuAimScores(room, c.id, data, ctx) : null;
  const base = aimScores ? Math.max(...Object.values(aimScores)) : mean(min, max);
  const opts = [];
  for (const x of hand) {
    const e = x.def.effect ?? {};
    if (e.exact) {
      let best = max;
      for (let v = max; v >= min; v--) if (values[v - min] > values[best - min] + 1e-9) best = v;
      opts.push({ x, value: best, gain: values[best - min] - base, need: 40 });
    } else if (Array.isArray(e.range)) {
      opts.push({ x, gain: mean(Math.max(min, e.range[0]), Math.min(max, e.range[1])) - base, need: 20 });
    } else if (e.rush) {
      const n = rushDistance(room, c);
      if (n == null) continue;
      opts.push({ x, gain: paydayWorth(ctx, c) + (k.aimSpeed ?? 0) * speed * n - base, need: 30 });
    }
  }
  const best = byMax(opts, (o) => o.gain - o.need);
  if (!best) return null;
  if (best.gain >= best.need || ((full || near) && best.gain > 0)) return best;
  return null;
}

// ---------- the next action ----------

const unanswered = (p, id) => p.forCharacterIds.includes(id) && !Object.hasOwn(p.answers ?? {}, id);

/**
 * The next action of CPU-policy character `charId` (the caller decides who plays by this policy — the runner
 * only asks for `ownerSessionId === 'cpu'`): answer an offer made to it, answer the pending prompt, or play a
 * card / spin on its turn. Never bets, never offers trades, never gifts.
 * @returns {object|null} an engine action without `actor`
 */
export function cpuDecide(room, charId, data = null, opts = {}) {
  data = roomData(room, data); // the room's world (jobs, items, cards …)
  if (room?.status !== 'playing' || !room.turn) return null;
  const c = room.characters.find((x) => x.id === charId);
  if (!c) return null;
  const o = decideOpts(opts);
  const trade = (room.trades ?? []).find((x) => x.toId === c.id);
  if (trade) return { type: 'respondTrade', characterId: c.id, tradeId: trade.id, accept: cpuTradeAccept(room, trade, data, o) };
  const p = room.turn.pending;
  if (p) {
    if (!unanswered(p, c.id)) return null;
    const optionId = cpuAnswer(room, c.id, data, o);
    // 먼저 탭하기 also sends the reaction time, as a phone does
    const tap = p.kind === 'duel' && optionId === 'tap' ? { value: duelTapMs(view(room, data, o), c) } : {};
    return { type: 'choose', characterId: c.id, promptId: p.promptId, optionId, ...tap };
  }
  if (room.turn.phase !== 'awaitSpin' || room.turn.order?.[room.turn.currentIndex] !== c.id || c.finished) return null;
  return cpuCardAction(room, c.id, data, o) ?? cpuSpinAction(room, c.id, data, o);
}

/** Only the decision options (`level`, `personality`) — callers may pass a bigger object. */
const decideOpts = (opts = {}) => ({ level: opts.level, personality: opts.personality });

/** The spin itself: a plain spin, or in a skill-mode room the aimed one (`target`, `input: 'cpu'`). */
export function cpuSpinAction(room, charId, data = null, opts = {}) {
  data = roomData(room, data); // the room's world (jobs, items, cards …)
  return isSkillRoom(room) ? { type: 'spin', characterId: charId, target: cpuSkillTarget(room, charId, data, opts), input: 'cpu' } : { type: 'spin', characterId: charId };
}

/**
 * What the room waits on from a CPU (for the runner's timer): `{kind: 'trade'|'prompt'|'spin', charId, key}` or
 * null. Offers to a CPU first, then the pending prompt's first unanswered CPU, then a CPU's spin. The key
 * changes whenever the awaited step changes (a card played before the spin → a new key).
 */
export function cpuDue(room, { isCpuChar = isCpu } = {}) {
  if (room?.status !== 'playing' || !room.turn) return null;
  const byId = new Map(room.characters.map((c) => [c.id, c]));
  const trade = (room.trades ?? []).find((t) => isCpuChar(byId.get(t.toId)));
  if (trade) return { kind: 'trade', charId: trade.toId, key: `t:${trade.id}` };
  const t = room.turn;
  const p = t.pending;
  if (p) {
    const id = p.forCharacterIds.find((x) => unanswered(p, x) && isCpuChar(byId.get(x)));
    return id ? { kind: 'prompt', charId: id, key: `p:${p.promptId}:${id}` } : null;
  }
  const cur = byId.get(t.order?.[t.currentIndex]);
  if (t.phase === 'awaitSpin' && isCpuChar(cur) && !cur.finished) return { kind: 'spin', charId: cur.id, key: `s:${t.turnNo}:${t.cardUsed ? 1 : 0}` };
  return null;
}

/** `cpuDue` + `cpuDecide` in one call (headless games): `{charId, kind, action}` | null. */
export function cpuNextAction(room, data = null, opts = {}) {
  data = roomData(room, data); // the room's world (jobs, items, cards …)
  const due = cpuDue(room, opts);
  if (!due) return null;
  const action = cpuDecide(room, due.charId, data, opts);
  return action ? { ...due, action } : null;
}
