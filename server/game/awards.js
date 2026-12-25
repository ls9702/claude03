// Stage 9 — special awards (awards.json, bonus money) and ending titles (titles.json, no money). Pure; computed
// once when the game is over (result.js), after the treasure appraisal.
//
// 올해의 특별상: every new game draws its awards (`awards.json` `plan`) — START hook → `room.awardPlan {fixed, announced,
// order, secretCount, announcedAt}` (the game RNG shuffles the mode's pool). The `announced` ones are told to everybody at
// `announceEra` (`awardsAnnounced`), the secret ones come from `order` at the end: the first ones somebody won. view.js
// sends neither the undrawn order nor the announced ids before the announcement. A room without a plan (old saves, unit
// tests) gets the `legacy` list with its old values (`legacyBonus`, `legacyTie`, `legacyMin`).
//
// Award: {id, name, icon, desc, metric, route?, min, bonus, tie: all|split|place|qualify}. The metric registry
// below turns a character into a number (`key` = a life record counter, `stat` = a stat); the best value ≥ min wins (qualify: everyone ≥ min). Ties: all = every
// tied character gets the full bonus, split = the bonus is shared (floor), place = the earliest goal arrival
// (then creation order) wins alone.
// Title: {id, name, icon, desc, priority, when?, fallback?}; `when` = {fact, min?, max?, eq?} | {all: [...]} |
// {any: [...]} | {not: cond} over `titleFacts`. Each character gets up to `perCharacter` titles by priority, the
// fallback title when none applies.
import { STAT_KEYS, addLog, emit, netWorth } from './effects.js';
import { treasureValue } from './treasures.js';
import { houseValue } from './houses.js';
import { itemsValue } from './cards.js';
import { ADULT_ERAS, ensureRecord, hasFullRecord } from './highlights.js';
import { ENSURE_HOOKS, ERA_HOOKS, START_HOOKS, addHook } from './hooks.js';

const ROUTE_ERAS = ['young', 'middle_age'];

export const awardDefs = (data) => data.awards?.awards ?? [];
export const titleDefs = (data) => data.titles?.titles ?? [];

function jobDefOf(data, id) {
  if (!id) return null;
  if (id === data?.jobs?.partTime?.id) return data.jobs.partTime;
  return data?.jobs?.jobs?.find((j) => j.id === id) ?? null;
}

/** Career score: best job held (hidden jobs +100), rank × 10, +5 at its top rank; 알바 = 0. */
export function careerScore(data, c) {
  const held = [...(c.jobHistory ?? [])];
  if (c.job && !held.some((h) => h.id === c.job.id)) held.push({ id: c.job.id, rank: c.job.rank });
  let best = 0;
  for (const h of held) {
    const def = jobDefOf(data, h.id);
    if (!def || h.id === data?.jobs?.partTime?.id) continue;
    const rank = Math.max(h.rank ?? 1, c.job?.id === h.id ? c.job.rank : 0);
    const s = (def.hidden ? 100 : 0) + rank * 10 + (rank >= (def.ranks?.length ?? 1) ? 5 : 0);
    best = Math.max(best, s);
  }
  return best;
}

/** Did the character complete `route` in both route eras (young and middle_age)? */
export function routeMedal(c, route) {
  const done = (era) => (c.routeHistory ?? []).some((h) => h.era === era && h.route === route && h.completed);
  return ROUTE_ERAS.every(done);
}

/** Jobs held after the first one (알바 never counts): 1 = changed jobs once. */
export const jobMoves = (data, c) => Math.max(0, (c.jobHistory ?? []).filter((h) => h.id !== data?.jobs?.partTime?.id).length - 1);

/** Experienced areas (0..3): love (love route or married), career (career route or a promotion), money (money route, a house or a treasure). */
export function routesExperienced(c) {
  const took = (r) => (c.routeHistory ?? []).some((h) => h.route === r);
  const love = took('love') || !!c.spouse;
  const career = took('career') || (c.job?.rank ?? 1) >= 2 || (c.jobHistory ?? []).some((h) => (h.rank ?? 1) >= 2);
  const money = took('money') || !!c.house || (c.treasures?.length ?? 0) > 0;
  return (love ? 1 : 0) + (career ? 1 : 0) + (money ? 1 : 0);
}

/** metric → (ctx, c) → number. ctx = {room, data}. */
export const AWARD_METRICS = {
  children: (ctx, c) => c.children?.length ?? 0,
  geniusChildren: (ctx, c) => (c.children ?? []).filter((k) => k.talent === 'genius').length,
  careerScore: (ctx, c) => careerScore(ctx.data, c),
  treasureValue: (ctx, c) => treasureValue(ctx.room, c),
  houseValue: (ctx, c) => houseValue(c),
  // `route` = that one (legacy medals); without it any route finished in both route eras (한길 인생 메달)
  routeMedal: (ctx, c, def) => ((def.route ? [def.route] : ['love', 'career', 'money']).some((r) => routeMedal(c, r)) ? 1 : 0),
  allRoutes: (ctx, c) => routesExperienced(c),
  luckWinnings: (ctx, c) => c.record?.luckWin ?? 0,
  // 세계 설정 (치이카와 모드 awards): 토벌 wins, 풀뽑기 검정 level (1 = 5급 … 5 = 1급)
  hunts: (ctx, c) => c.hunts ?? 0,
  weedLevel: (ctx, c) => c.weed?.level ?? 0,
  // 올해의 특별상: life record counters (highlights.js `initRecord`), final stats, job changes
  record: (ctx, c, def) => c.record?.[def.key] ?? 0,
  stat: (ctx, c, def) => c.stats?.[def.stat] ?? 0,
  jobMoves: (ctx, c) => jobMoves(ctx.data, c),
};

// ---------- 올해의 특별상: the plan of a game ----------

const modeOf = (room) => room?.config?.mode ?? 'lifetime';

/** The plan rules of a mode: `awards.json` `plan` with the mode's own overrides (kids: no fixed awards, half bonuses). */
export function planRules(data, mode = 'lifetime') {
  const { kids, announceEra, _comment, ...base } = data?.awards?.plan ?? {};
  const own = data?.awards?.plan?.[mode];
  const over = own && typeof own === 'object' && !Array.isArray(own) ? own : {};
  return { drawn: 0, announce: 0, bonusMult: 1, ...base, ...over, announceEra: announceEra?.[mode] ?? 'start' };
}

const inMode = (def, mode) => (def.modes ?? []).includes(mode);

/** The fixed award ids of a mode (given every game). */
export function fixedAwards(data, mode = 'lifetime') {
  return planRules(data, mode).fixed ?? awardDefs(data).filter((d) => d.fixed && inMode(d, mode)).map((d) => d.id);
}

/** The award ids a mode draws from. */
export function awardPool(data, mode = 'lifetime') {
  return awardDefs(data).filter((d) => !d.fixed && inMode(d, mode)).map((d) => d.id);
}

/** An award as this game gives it: the mode's bonus (5만원 steps) and own fields (`kids: {min, desc}` in a short childhood). */
export function plannedDef(data, id, mode) {
  const base = awardDefs(data).find((d) => d.id === id);
  if (!base) return null;
  const own = base[mode];
  const def = own && typeof own === 'object' ? { ...base, ...own } : base;
  const mult = planRules(data, mode).bonusMult ?? 1;
  return mult === 1 ? def : { ...def, bonus: Math.max(5, Math.round(((def.bonus ?? 0) * mult) / 5) * 5) };
}

/** Draw this game's awards → `room.awardPlan` (START hook; null when the data has no plan). */
export function planAwards(tx) {
  const rules = planRules(tx.data, modeOf(tx.room));
  const order = awardPool(tx.data, modeOf(tx.room));
  if (!(rules.drawn > 0) || !order.length) return null;
  for (let i = order.length - 1; i > 0; i--) {
    const j = tx.rng.int(0, i);
    [order[i], order[j]] = [order[j], order[i]];
  }
  const announced = order.splice(0, Math.min(rules.announce, rules.drawn));
  tx.room.awardPlan = { fixed: fixedAwards(tx.data, modeOf(tx.room)), announced, order, secretCount: Math.min(order.length, Math.max(0, rules.drawn - announced.length)), announcedAt: null };
  return tx.room.awardPlan;
}

/** 특별상 예고: tell everybody about the announced awards (once). Emits `awardsAnnounced {awards, secretCount}`. */
export function announceAwards(tx) {
  const plan = tx.room.awardPlan;
  if (!plan || plan.announcedAt != null) return false;
  plan.announcedAt = tx.room.turn?.turnNo ?? 0;
  const awards = plan.announced
    .map((id) => plannedDef(tx.data, id, modeOf(tx.room)))
    .filter(Boolean)
    .map((d) => ({ id: d.id, name: d.name, icon: d.icon ?? '', desc: d.desc ?? '', hint: d.hint ?? d.desc ?? '', bonus: d.bonus ?? 0 }));
  if (!awards.length) return false;
  emit(tx, 'awardsAnnounced', { awards, secretCount: plan.secretCount });
  const secret = plan.secretCount ? `! 나머지 ${plan.secretCount}개는 결과 발표에서 공개!` : '!';
  addLog(tx, `🎖️ 올해의 특별상 예고: ${awards.map((a) => `${a.icon} ${a.name}`).join(' · ')}${secret}`, { tone: 'result' });
  return true;
}

addHook(ENSURE_HOOKS, 'records', 10, (room) => {
  for (const c of room.characters ?? []) if (!hasFullRecord(c)) ensureRecord(c); // counters added after the save was written
});
addHook(START_HOOKS, 'awards', 90, (tx) => {
  if (planAwards(tx) && planRules(tx.data, modeOf(tx.room)).announceEra === 'start') announceAwards(tx);
});
addHook(ERA_HOOKS, 'awards', 90, (tx, eraId) => {
  if (tx.room.awardPlan && planRules(tx.data, modeOf(tx.room)).announceEra === eraId) announceAwards(tx);
});

// ---------- the awards of a finished game ----------

/** Tie-break: earlier goal arrival (the final race), then more assets (net worth + house + items), then creation order. */
const assets = (data, c) => netWorth(c) + houseValue(c) + itemsValue(data, c);

/** One award's result row (null when nobody reached its `min`). */
function awardRow(ctx, def, kind = null) {
  const { room, data } = ctx;
  const metric = AWARD_METRICS[def?.metric];
  if (!metric) return null;
  const byPlace = (a, b) => (a.place ?? 99) - (b.place ?? 99) || assets(data, b) - assets(data, a) || (a.seq ?? 0) - (b.seq ?? 0);
  const rows = room.characters.map((c) => ({ c, v: metric(ctx, c, def) })).filter((r) => r.v >= (def.min ?? 1) && r.v > 0);
  if (!rows.length) return null;
  const value = Math.max(...rows.map((r) => r.v));
  let winners;
  let bonus = def.bonus ?? 0;
  if (def.tie === 'qualify') winners = rows.map((r) => r.c).sort(byPlace);
  else {
    const top = rows.filter((r) => r.v === value).map((r) => r.c).sort(byPlace);
    winners = def.tie === 'place' ? top.slice(0, 1) : top;
    if (def.tie === 'split' && winners.length > 1) bonus = Math.floor(bonus / winners.length);
  }
  return { id: def.id, name: def.name, icon: def.icon ?? '', desc: def.desc ?? '', charIds: winners.map((c) => c.id), bonus, value, ...(kind ? { kind } : {}) };
}

/** The old award list (rooms without a plan): `awards.json` `legacy` ids with their old bonus / tie / min; no list = every award. */
export function legacyAwards(data) {
  const ids = data?.awards?.legacy;
  if (!Array.isArray(ids)) return awardDefs(data);
  return ids
    .map((id) => awardDefs(data).find((d) => d.id === id))
    .filter(Boolean)
    .map((d) => ({ ...d, bonus: d.legacyBonus ?? d.bonus, tie: d.legacyTie ?? d.tie, min: d.legacyMin ?? d.min }));
}

/**
 * Compute the special awards of a finished game: with a plan the fixed ones, the announced ones and the secret ones (the
 * first of `order` somebody won; an announced award nobody won is made up for by one more secret one), else the legacy list.
 * @returns {{id, name, icon, desc, charIds, bonus, value, kind?: 'fixed'|'announced'|'secret'}[]} (only awards someone won; `bonus` = per winner)
 */
export function computeAwards(room, data) {
  const ctx = { room, data };
  const plan = room.awardPlan;
  if (!plan) return legacyAwards(data).map((def) => awardRow(ctx, def)).filter(Boolean);
  const row = (id, kind) => awardRow(ctx, plannedDef(data, id, modeOf(room)), kind);
  const fixed = (plan.fixed ?? []).map((id) => row(id, 'fixed')).filter(Boolean);
  // a game ended by the host before the announcement: those awards are news to everybody
  const announced = (plan.announced ?? []).map((id) => row(id, plan.announcedAt == null ? 'secret' : 'announced')).filter(Boolean);
  const want = (plan.secretCount ?? 0) + (plan.announced ?? []).length - announced.length;
  const secret = [];
  for (const id of plan.order ?? []) {
    if (secret.length >= want) break;
    const r = row(id, 'secret');
    if (r) secret.push(r);
  }
  return [...fixed, ...announced, ...secret];
}

/** {charId: Σ award bonus} */
export function awardBonusByChar(awards) {
  const out = {};
  for (const a of awards) for (const id of a.charIds) out[id] = (out[id] ?? 0) + a.bonus;
  return out;
}

// ---------- 노년 역전: comebacks ----------

/**
 * The winner's comeback: 1st place now, but in the bottom half of the visible standing when the final race started
 * (`room.seniorStart`, senior.js; ≥ 3 characters). @returns {charId, from, n} | null
 */
export function comebackOf(room, ranking = []) {
  const start = room?.seniorStart;
  const n = start?.n ?? 0;
  if (!start?.ranks || n < 3) return null;
  const winner = ranking.find((r) => r.rank === 1);
  const from = winner ? start.ranks[winner.charId] : null;
  return from != null && from > Math.ceil(n / 2) ? { charId: winner.charId, from, n } : null;
}

// ---------- titles ----------

/**
 * Facts about one character at game end (titles.json conditions). `ranking` = the final ranking rows.
 */
export function titleFacts(room, c, { data, ranking = [] } = {}) {
  const n = room.characters.length;
  const row = ranking.find((r) => r.charId === c.id);
  const rec = c.record ?? {};
  const stats = STAT_KEYS.map((k) => c.stats?.[k] ?? 0);
  const held = new Set((c.jobHistory ?? []).map((h) => h.id));
  if (c.job) held.add(c.job.id);
  const hidden = [...held].some((id) => jobDefOf(data, id)?.hidden);
  // goal order facts only exist with a goal race (kids mode: place = final rank → no 급행열차 / 거북이 titles)
  const goalRace = !!room.board?.eras?.at(-1)?.final || !room.board?.eras?.at(-1)?.loop;
  const place = goalRace ? c.place ?? null : null;
  const lastPlace = place != null && place === n && c.retired !== 'bust';
  return {
    characters: n,
    finalRank: row?.rank ?? null,
    rankPct: row && n > 1 ? (row.rank - 1) / (n - 1) : 0,
    total: row?.total ?? netWorth(c),
    place,
    lastPlace: lastPlace ? 1 : 0,
    retired: c.retired === 'early' ? 1 : 0,
    bust: c.retired === 'bust' ? 1 : 0,
    worstRankPct: rec.worstRankPct ?? 0,
    minNet: rec.minNet ?? netWorth(c),
    maxDebt: rec.maxDebt ?? 0,
    bankruptcies: rec.bankruptcies ?? 0,
    married: c.spouse ? 1 : 0,
    children: c.children?.length ?? 0,
    geniusChildren: (c.children ?? []).filter((k) => k.talent === 'genius').length,
    proposeFails: rec.proposeFails ?? 0,
    partners: rec.partners ?? 0,
    houseValue: houseValue(c),
    houseSwaps: c.houseSwaps ?? 0,
    treasures: c.treasures?.length ?? 0,
    treasureValue: treasureValue(room, c),
    fakes: (c.treasures ?? []).filter((t) => room.treasureFakes?.[t.uid]).length,
    luckWinnings: rec.luckWin ?? 0,
    gambles: rec.gambles ?? 0,
    job: c.job?.id ?? null,
    jobRank: c.job?.rank ?? 0,
    jobChanges: c.jobHistory?.length ?? 0,
    hiddenJob: hidden ? 1 : 0,
    rankUps: rec.rankUps ?? 0,
    overtime: rec.overtime ?? 0,
    sabotage: rec.sabotage ?? 0,
    sabotaged: rec.sabotaged ?? 0,
    ...Object.fromEntries(STAT_KEYS.map((k, i) => [k, stats[i]])),
    statMin: Math.min(...stats),
    statSum: stats.reduce((a, b) => a + b, 0),
    education: c.education ?? 'none',
    hometown: rec.submaps?.hometown ?? 0,
    temple: rec.submaps?.temple ?? 0,
    jeju: rec.submaps?.jeju ?? 0,
    wishes: c.wishes ?? 0,
    adultLife: ADULT_ERAS.includes(c.era) ? 1 : 0,
    // 세계 설정 (치이카와 모드 titles): 토벌 wins / prompts / run-aways, 풀뽑기 검정 level
    hunts: c.hunts ?? 0,
    huntPrompts: rec.huntPrompts ?? 0,
    huntRuns: rec.huntRuns ?? 0,
    huntOnlyRan: (rec.huntPrompts ?? 0) > 0 && (rec.huntRuns ?? 0) === (rec.huntPrompts ?? 0) ? 1 : 0, // 평화주의자
    weedLevel: c.weed?.level ?? 0,
    // 노년 역전: 한방역전섬 대박, 잃은 한 방 (인생역전 + 한방역전섬), 노년 대회 우승, 골동품 경매, 노년 대역전 우승
    islandJackpot: rec.islandJackpot ?? 0,
    gambleLosses: rec.gambleLosses ?? 0,
    contestWins: rec.contestWins ?? 0,
    auctions: rec.auctions ?? 0,
    auctionTotal: rec.auctionTotal ?? 0,
    comeback: comebackOf(room, ranking)?.charId === c.id ? 1 : 0,
    // content additions: 한판 승부 wins, 아슬아슬 칸 (either ending), 리모델링
    duelWins: rec.duelWins ?? 0,
    thrills: (rec.thrillWins ?? 0) + (rec.thrillLosses ?? 0),
    remodels: rec.remodels ?? 0,
  };
}

/** Evaluate a titles.json condition against facts (a missing / null fact fails its test). */
export function conditionMet(cond, facts) {
  if (!cond) return true;
  if (Array.isArray(cond.all)) return cond.all.every((x) => conditionMet(x, facts));
  if (Array.isArray(cond.any)) return cond.any.some((x) => conditionMet(x, facts));
  if (cond.not) return !conditionMet(cond.not, facts);
  const v = facts[cond.fact];
  if (v == null) return false;
  if (cond.eq !== undefined && v !== cond.eq) return false;
  if (cond.min !== undefined && !(v >= cond.min)) return false;
  if (cond.max !== undefined && !(v <= cond.max)) return false;
  return true;
}

/** {charId: [titleId]} — up to `perCharacter` titles per character (priority order), else the fallback. */
export function computeTitles(room, data, { ranking = [] } = {}) {
  const defs = [...titleDefs(data)].sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0));
  const per = data.titles?.perCharacter ?? 2;
  const fallback = defs.find((d) => d.fallback);
  const out = {};
  for (const c of room.characters) {
    const facts = titleFacts(room, c, { data, ranking });
    const got = defs.filter((d) => !d.fallback && d.when && conditionMet(d.when, facts)).slice(0, per).map((d) => d.id);
    out[c.id] = got.length ? got : fallback ? [fallback.id] : [];
  }
  return out;
}
