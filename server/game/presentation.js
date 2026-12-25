// Event presentation (Stage 5): pure post-pass that gives every engine event the fields the client needs
// for cut-ins / sound — `tone` (frame theme), `emotion`, `scene` (cut-in background id), `line` (speech
// bubble text from lines.json) and `cutin` (full-screen cut-in vs. stay on the board).
//
// Lines are picked with a sub-RNG seeded from the engine RNG state + event index, so every client shows the
// same text without consuming the gameplay RNG stream (existing seeds keep their outcomes).
import { fixParticle } from './korean.js';
import { getAwards, getBoardData, getCards, getEvents, getHouses, getItems, getJobs, getLines, getMc, getNews, getTones, getTreasures } from '../data/index.js';
import { createRng } from './rng.js';
import { MC_FREQUENCIES } from './config.js';

export const TONES = ['love', 'career', 'treasure', 'good', 'bad', 'holiday', 'result', 'neutral'];
export const SCENES = [
  'school', 'mountain-trail', 'wedding-hall', 'office', 'hospital', 'nursery',
  // Stage 7 (bg assets may still be todo → the client draws tones.json `sceneFallbacks`)
  'stage', 'stadium', 'gym', 'army', 'campus', 'kitchen', 'police', 'lab', 'space', 'shop', 'holiday',
  // Stage 8 (bg todo → tones.json sceneFallbacks: park → mountain-trail, house → office)
  'park', 'house',
  // Stage 9 submaps (bg todo → sceneFallbacks: hometown / temple / jeju → mountain-trail, casino → office)
  'hometown', 'temple', 'jeju', 'casino',
  // 세계 설정 (치이카와 모드: 토벌 / 풀뽑기 검정 / 쿠지 + the Chiikawa job scenes; bg todo → tones.json sceneFallbacks)
  'weed-field', 'hunt-forest', 'ramen-shop', 'workshop', 'sento', 'bookstore', 'cafe', 'kuji',
  // 노년 역전 (bg todo → sceneFallbacks: island → jeju, farm → hometown, auction → shop)
  'island', 'farm', 'auction',
  'none',
];
export const EMOTIONS = ['joy', 'cry', 'angry', 'sweat', 'love', 'shock', 'neutral'];

/** Every event type the engine emits (tests assert each one gets a full presentation). */
export const EVENT_TYPES = [
  'gameStarted', 'turnStarted', 'spun', 'moved', 'landed', 'moneyChanged', 'eraChanged', 'routeChosen', 'finished',
  'bonusSpin', 'betPlaced', 'betResolved', 'prompt', 'chose', 'promptResolved', 'gameOver', 'log',
  // loop maps — the shared era transition + 찬스 광장 buffs (the goal race is back only in the final era)
  'eraTransition', 'chanceBuff',
  // Stage 6 — stats, careers, jobs
  'statChanged', 'jobChanged', 'rankUp', 'salary', 'injured', 'hiddenJobUnlocked', 'newsFlash', 'militaryStart',
  'militaryEnd', 'educationChanged',
  // Stage 7 — cards, items, interaction
  'cardGained', 'cardUsed', 'cardBlocked', 'itemBought', 'tradeOffered', 'tradeResolved', 'gift', 'holidayStarted',
  'holidayResult', 'lottoDraw',
  // blue / red cards — a card leaving the hand (결혼 / 부상 회복 / 버림 / 공적 소모)
  'cardLost',
  // Stage 8 — romance, family, real estate
  'met', 'dated', 'proposed', 'married', 'schoolMeet', 'childBorn', 'childGrew', 'allowance', 'houseBought', 'houseSold',
  'houseValueChanged',
  // Stage 9 — submaps, treasures, result show
  'submapEntered', 'submapResult', 'treasureFound', 'mvpVoted', 'mvpDecided',
  // 세계 설정 — 토벌 / 풀뽑기 검정 (치이카와 모드 tiles)
  'huntResult', 'weedResult',
  // 노년 역전 — 한방역전섬 / 노년 대회 / 골동품 경매 results + item 노년 활용 chips
  'islandResult', 'contestResult', 'auctionResult', 'seniorItem',
  // content additions — anchors: 아슬아슬 / 리모델링 / 보물 소원 / 보물섬 / 특별상 예고 / 친구 사건 / 한판 승부 …
  'thrillResult', 'remodelResult', 'treasureWish', 'expeditionStep', 'awardsAnnounced', 'friendEvent', 'duelResult',
  // … and chips / follow-ups (never a cut-in): 집 사건 / 이사 지원권 / 남은 칸 보너스 / 찬스 광장 1등 / 한판 시작
  'houseEvent', 'movingVoucher', 'paydayOver', 'passFirst', 'duelStarted',
];

/** Types that always get a full cut-in (landed only for `tones.cutinTiles`). statChanged / salary / militaryEnd are chips. */
export const CUTIN_TYPES = new Set([
  'eraTransition', 'routeChosen', 'finished', 'gameOver', 'prompt', 'promptResolved',
  'jobChanged', 'rankUp', 'hiddenJobUnlocked', 'injured', 'newsFlash', 'militaryStart', 'educationChanged',
  // Stage 7 (cardUsed only for sabotage / 공약 — see isCutinCardUse)
  'cardBlocked', 'itemBought', 'holidayStarted', 'holidayResult', 'lottoDraw',
  // Stage 8 (childGrew only for 돌잔치 / 수능 / 취업 — see isCutinChildGrew; dated / allowance / houseSold are chips)
  'met', 'proposed', 'married', 'schoolMeet', 'childBorn', 'houseBought', 'houseValueChanged',
  // Stage 9 (submapEntered = a follow-up of the landing, mvpVoted = a toast)
  'submapResult', 'treasureFound', 'mvpDecided',
  // 세계 설정 (weedResult work = a minor anchor like a habit: the client shows others' as banners)
  'huntResult', 'weedResult',
  // 노년 역전 (seniorItem = a chip / banner)
  'islandResult', 'contestResult', 'auctionResult',
  // content additions
  'thrillResult', 'remodelResult', 'treasureWish', 'expeditionStep', 'awardsAnnounced', 'friendEvent', 'duelResult',
]);

/** Stage 8: child growth steps with a full cut-in (입학 = a cost chip). */
export const isCutinChildGrew = (ev) => ev?.type === 'childGrew' && ['dol', 'exam', 'job'].includes(ev.kind);

/** Stage 7: a card use that gets a full cut-in (sabotage / 공약); passive triggers and self cards are chips. */
export const isCutinCardUse = (ev) => ev?.type === 'cardUsed' && !ev.auto && (ev.cardKind === 'sabotage' || ev.cardId === 'pledge');

/** Events whose follow-ups (money, stats, logs) belong to them; the scan for followers stops at the next one. */
const BOUNDARY = new Set([
  'turnStarted', 'spun', 'moved', 'landed', 'eraTransition', 'eraChanged', 'routeChosen', 'finished', 'bonusSpin', 'prompt', 'chose',
  'promptResolved', 'gameOver', 'betPlaced',
  'jobChanged', 'rankUp', 'hiddenJobUnlocked', 'injured', 'newsFlash', 'militaryStart', 'militaryEnd', 'educationChanged',
  'cardBlocked', 'itemBought', 'tradeOffered', 'tradeResolved', 'gift', 'holidayStarted', 'holidayResult', 'lottoDraw',
  'met', 'proposed', 'married', 'schoolMeet', 'childBorn', 'houseBought', 'houseValueChanged',
  'submapResult', 'treasureFound', 'mvpVoted', 'mvpDecided',
  'huntResult', 'weedResult',
  'islandResult', 'contestResult', 'auctionResult',
  'thrillResult', 'remodelResult', 'treasureWish', 'expeditionStep', 'awardsAnnounced', 'friendEvent', 'duelResult',
  'duelStarted', // the duel prompt after it belongs to the meeting, not to the tile the character landed on
]);
/**
 * Boundary test (Stage 7: an anchored card use is a boundary, a passive trigger / self card is a follow-up;
 * Stage 8: a cut-in child growth step is one, 입학 / dated / allowance / houseSold are follow-ups; a `quiet` treasureFound
 * belongs to the 보물섬 trip that brought it home).
 */
export const isBoundary = (ev) => (BOUNDARY.has(ev.type) && !(ev.type === 'treasureFound' && ev.quiet)) || isCutinCardUse(ev) || isCutinChildGrew(ev);
/** Stage 8 anchors that take over a heart / house landing (the landing itself then stays on the board). */
const STAGE8_TAKEOVER = new Set(['met', 'proposed', 'married', 'childBorn', 'houseBought', 'treasureFound', 'thrillResult', 'treasureWish', 'expeditionStep', 'friendEvent', 'remodelResult']);

const PROMPT_TONES = {
  routeChoice: 'good', exam: 'career', groupGift: 'holiday', habit: 'good', career: 'career', military: 'neutral',
  jobOffer: 'career', jobTile: 'career', hiddenJobOffer: 'result', shop: 'treasure', holiday: 'holiday',
  meet: 'love', date: 'love', propose: 'love', house: 'treasure',
  hometown: 'good', temple: 'good', jeju: 'love', reversal: 'treasure', passTile: 'good', club: 'good', allIn: 'treasure',
  hunt: 'career', weed: 'good',
  island: 'treasure', islandPick: 'treasure', contest: 'result', auction: 'treasure',
  wishPick: 'good', expedition: 'treasure', remodel: 'treasure', friendPick: 'love', friendAll: 'holiday', duel: 'result',
};
const PROMPT_TAGS = {
  routeChoice: 'route_choice', exam: 'exam', groupGift: 'gift', habit: 'habit', career: 'career', military: 'military',
  jobOffer: 'job_offer', jobTile: 'job', hiddenJobOffer: 'hidden_job', shop: 'shop', holiday: 'holiday',
  meet: 'heart', date: 'date', propose: 'propose', house: 'house',
  hometown: 'hometown', temple: 'temple', jeju: 'jeju', reversal: 'reversal', passTile: 'pass_tile', club: 'club', allIn: 'reversal',
  hunt: 'hunt', weed: 'weed',
  island: 'island', islandPick: 'island_pick', contest: 'contest', auction: 'auction',
  wishPick: 'wish_pick', expedition: 'expedition', remodel: 'remodel', friendPick: 'friend', friendAll: 'friend', duel: 'duel',
};
const PROMPT_EMOTIONS = {
  exam: 'sweat', groupGift: 'love', routeChoice: 'joy', habit: 'joy', career: 'sweat', military: 'sweat', jobOffer: 'joy',
  jobTile: 'neutral', hiddenJobOffer: 'shock', shop: 'joy', holiday: 'joy', meet: 'love', date: 'love', propose: 'love',
  house: 'joy', hometown: 'love', temple: 'neutral', jeju: 'joy', reversal: 'shock', passTile: 'joy', club: 'joy', allIn: 'shock',
  hunt: 'shock', weed: 'joy',
  island: 'shock', islandPick: 'sweat', contest: 'joy', auction: 'joy',
  wishPick: 'joy', expedition: 'shock', remodel: 'joy', friendPick: 'love', friendAll: 'joy', duel: 'shock',
};
/** loop maps: 찬스 광장 results → line tag (buy → the chained shop speaks, passed → quiet). */
const PASS_TAGS = { wishOk: 'pass_wish_ok', wishFail: 'pass_wish_fail', wishAll: 'pass_wish_all', changed: 'pass_job', buy: 'shop', passed: 'pass_tile' };
const PROMPT_SCENES = {
  shop: 'shop', holiday: 'holiday', meet: 'park', date: 'park', propose: 'park', house: 'house',
  hometown: 'hometown', temple: 'temple', jeju: 'jeju', reversal: 'casino', club: 'school', allIn: 'casino',
  hunt: 'hunt-forest', weed: 'weed-field',
  island: 'island', islandPick: 'island', contest: 'stage', auction: 'auction',
  expedition: 'island', remodel: 'house', friendPick: 'park', friendAll: 'park', duel: 'stage', // wishPick: 'temple' only at the temple (see the prompt case)
};
/** 리모델링 outcome → line tag. */
const REMODEL_TAGS = { up: 'remodel_up', same: 'remodel_same', down: 'remodel_down' };
/** 보물섬 (expeditionStep) / 보물 소원 (treasureWish) result → line tag. */
const EXPEDITION_TAGS = { found: 'expedition_found', lost: 'expedition_lost', saved: 'expedition_saved', home: 'expedition_home' };
const WISH_TAGS = { ok: 'treasure_wish_ok', fail: 'treasure_wish_fail', blocked: 'treasure_wish_blocked' };
/** 노년 역전: islandResult result → line tag; contest place → tag. */
const ISLAND_TAGS = { jackpot: 'island_jackpot', win: 'island_win', lose: 'island_lose', bust: 'island_bust', retire: 'retire_early' };
const CONTEST_TAGS = { 1: 'contest_win', 2: 'contest_second' };
/** 노년 대회 theme name (balance.senior.contest.themes of the room's world). */
const contestName = (data, id) => (id ? (data?.balance?.senior?.contest?.themes ?? []).find((t) => t.id === id)?.name ?? '' : '');
/** Stage 9: submap → cut-in scene; submapResult result → line tag. */
export const SUBMAP_SCENES = { hometown: 'hometown', temple: 'temple', jeju: 'jeju', reversal: 'casino' };
const SUBMAP_TAGS = {
  'hometown:rest': 'hometown_rest', 'hometown:visit': 'hometown_visit',
  'temple:train': 'temple_train', 'temple:wishOk': 'temple_wish_ok', 'temple:wishFail': 'temple_wish_fail', 'temple:leave': 'temple_leave',
  'jeju:trip': 'jeju_trip', 'jeju:skip': 'jeju_skip',
  'reversal:jackpot': 'reversal_jackpot', 'reversal:lottoWin': 'reversal_win', 'reversal:horseWin': 'reversal_win',
  'reversal:lottoLose': 'reversal_lose', 'reversal:horseLose': 'reversal_lose', 'reversal:skip': 'reversal_skip',
  // the final race's 인생역전섬
  'reversal:allInWin': 'reversal_allin_win', 'reversal:allInLose': 'reversal_allin_lose', 'reversal:retire': 'retire_early',
};
const treasureOf = (data, id) => (id ? (data?.treasures ?? getTreasures()).treasures?.find((t) => t.id === id) ?? null : null);
/** Name of an event's / row's treasure: its own name (a friend's signed souvenir), else the data's. */
const treasureLabel = (data, ev) => (ev?.treasureId ? ev.name ?? treasureOf(data, ev.treasureId)?.name ?? '' : '');
const awardName = (data, id) => (id ? (data?.awards ?? getAwards()).awards?.find((a) => a.id === id)?.name ?? '' : '');
const GROW_TAGS = { dol: 'dol', school: 'child_school', exam: 'child_exam', job: 'child_job' };
// CH-1: pets — 🎂 입양 파티 (park), 🎒 펫 훈련 학교 (school), 🏆 펫 경연대회 / ⭐ 펫 스타 데뷔 (stage)
const GROW_SCENES = { dol: 'park', school: 'school', exam: 'stage', job: 'stage' };
const JOB_TAGS = { hire: 'hire', change: 'job_change', hidden: 'hidden_job', parttime: 'parttime' };
const JOB_TILE_TAGS = { failed: 'job_fail', blocked: 'injury', overtime: 'overtime', bonus: 'salary', noBonus: 'job_fail', promoted: 'promotion', changed: 'job_change' };
const FRIEND_TAGS = { thanks: 'friend_thanks', praise: 'friend_praise', visit: 'friend_visit', ladder: 'friend_ladder', trip: 'friend_trip', santa: 'friend_santa' }; // 친구 사건
const EXAM_TAGS = { elite: 'exam_elite', college: 'exam_college', fail: 'exam_fail' };
const STAT_LABELS = { int: '지력', str: '체력', charm: '매력', luck: '운' };

/** Job definition (jobs.json or the part-time job) for presentation vars / scenes. */
function jobOf(data, id) {
  const jobs = data?.jobs ?? getJobs();
  if (!id) return null;
  if (id === jobs.partTime?.id) return jobs.partTime;
  return jobs.jobs?.find((j) => j.id === id) ?? null;
}
const cardName = (data, id) => (data?.cards ?? getCards()).cards?.find((k) => k.id === id)?.name ?? '';
const itemName = (data, id) => (data?.items ?? getItems()).items?.find((i) => i.id === id)?.name ?? '';
const holidayName = (data, kind) => data?.holidays?.names?.[kind] ?? { seol: '설날', chuseok: '추석' }[kind] ?? '';
const eventOf = (data, id) => (id ? (data?.events ?? getEvents()).events?.find((e) => e.id === id) ?? null : null);
const newsOf = (data, id) => (id ? (data?.news ?? getNews()).news?.find((n) => n.id === id) ?? null : null);
const houseName = (data, id) => (id ? (data?.houses ?? getHouses()).houses?.find((h) => h.id === id)?.name ?? '' : '');
/** 세계 설정: monster name (hunts.json) of a hunt prompt / result. */
const monsterName = (data, id) => (id ? (data?.hunts?.monsters ?? []).find((m) => m.id === id)?.name ?? '' : '');
/** Where a 요괴 is met: its own `scene` (세이렌 = the beach), else the 토벌 숲. */
const huntScene = (data, id) => (data?.hunts?.monsters ?? []).find((m) => m.id === id)?.scene ?? 'hunt-forest';
/** A drawn kuji prize brought something (money / card / treasure / stats). */
const kujiWon = (pz) => !!(pz?.money || pz?.cardId || pz?.treasureId || Object.keys(pz?.stats ?? {}).length);
/** Best entry of a lottoDraw: kuji = the best rank that won something; numbers = the biggest prize. */
const bestLottoEntry = (ev) =>
  ev?.kuji
    ? [...(ev.entries ?? [])].filter((e) => kujiWon(e.prize)).sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99))[0] ?? null
    : [...(ev?.entries ?? [])].sort((a, b) => (b.prize ?? 0) - (a.prize ?? 0))[0] ?? null;
/** Stage 8: partner / spouse / child names of a character for line vars. */
function familyVars(ev, c) {
  const partner = ev.partner?.name ?? ev.spouse?.name ?? c?.love?.partner?.name ?? c?.spouse?.name ?? '';
  const child = ev.child?.name ?? (ev.childId ? c?.children?.find((k) => k.id === ev.childId)?.name : '') ?? '';
  return { partner, child: child || (ev.childId ? '우리 펫' : '') };
}
const TONE_EMOTION = { good: 'joy', bad: 'cry', love: 'love', result: 'joy', treasure: 'joy', holiday: 'joy', career: 'joy', neutral: 'neutral' };
const BIG_GAIN = 100; // 만원 — money_gain vs big_gain line pool
const GENERIC_TAGS = new Set(['neutral', 'generic_good', 'generic_bad']);
const MONEY_TAGS = new Set(['money_gain', 'money_loss']);
/** moneyChanged reasons that keep their line even when small (their own moment). */
const SPEAKING_REASONS = new Set(['pension', 'gift', 'goalPrize', 'bonusSpin', 'bet', 'exam']);

/** 32-bit FNV-1a over the stringified parts. */
export function hashSeed(...parts) {
  let h = 0x811c9dc5;
  const s = parts.map((p) => String(p ?? '')).join('|');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/**
 * Fill `{name}` etc.; unknown placeholders are left as-is (lines.json tests forbid them). The particle written right
 * after a placeholder is fixed for the inserted value ("{name}이 왔다" + 뚱이 → "뚱이가 왔다", "{era}는" + 청년 →
 * "청년은", "{name}이다" + 뚱이 → "뚱이다").
 */
export function fillLine(text, vars = {}) {
  const parts = String(text).split(/\{(\w+)\}/g); // [text, key, text, key, …]
  let out = parts[0];
  for (let i = 1; i < parts.length; i += 2) {
    const k = parts[i];
    const v = vars[k] != null && vars[k] !== '' ? String(vars[k]) : null;
    if (v == null) out += `{${k}}${parts[i + 1]}`;
    else out += v + fixParticle(v, parts[i + 1]);
  }
  return out;
}

/** Can every placeholder of a pool line be filled (a 쿠지 card prize has no {amount})? */
const fillable = (text, vars) => (String(text ?? '').match(/\{\w+\}/g) ?? []).every((k) => vars[k.slice(1, -1)] != null && vars[k.slice(1, -1)] !== '');
/** The entries of an MC pool whose placeholders can all be filled (all of them when none can). */
const fillableOf = (list, vars, textsOf) => {
  const ok = list.filter((e) => textsOf(e).every((t) => fillable(t, vars)));
  return ok.length ? ok : list;
};
const entryText = (e) => (typeof e === 'string' ? e : e?.t ?? '');

/** How many recent line picks a room remembers (`room.lineHistory`, engine-only) to avoid repeating a line. */
export const LINE_HISTORY = 20;
/** Share of bland board events (plain money tiles, uneventful landings) that still get a speech bubble. */
export const BLAND_LINE_CHANCE = 0.25;

/**
 * Deterministic line for a tag (null when the tag has no pool). With `history` (an array of recent `tag#index`
 * keys, mutated) a line used within the last LINE_HISTORY picks is skipped for the next unused one of the pool
 * (the least recently used when all were used); the pick is recorded. A line with a placeholder that `vars` cannot
 * fill is never picked while the pool has another one.
 */
export function pickLine(lines, tag, seed, vars = {}, history = null) {
  const pool = lines?.tags?.[tag];
  if (!tag || !Array.isArray(pool) || !pool.length) return null;
  const rng = createRng(hashSeed(seed, tag));
  const start = rng.int(0, pool.length - 1);
  const order = pool.map((_, k) => (start + k) % pool.length);
  const usable = order.filter((j) => fillable(pool[j], vars));
  const candidates = usable.length ? usable : order;
  let idx = candidates[0];
  if (Array.isArray(history)) {
    const key = (j) => `${tag}#${j}`;
    let best = -1;
    let bestAt = Infinity;
    for (const j of candidates) {
      const at = history.lastIndexOf(key(j));
      if (at < 0) {
        best = j;
        break;
      }
      if (at < bestAt) {
        bestAt = at;
        best = j;
      }
    }
    idx = best;
    history.push(key(idx));
    if (history.length > LINE_HISTORY) history.splice(0, history.length - LINE_HISTORY);
  }
  return fillLine(pool[idx], vars);
}

export function normalizeTone(tone, tones = getTones()) {
  const t = tones.toneAliases?.[tone] ?? tone;
  return TONES.includes(t) ? t : null;
}

const explicitTone = (ev, tones) => (ev.tone && ev.tone !== 'info' ? normalizeTone(ev.tone, tones) : null);
const routeTone = (route, tones) => (route ? normalizeTone(route === 'money' ? 'treasure' : route, tones) : null);

function wonText(n) {
  const v = Math.abs(Math.round(n ?? 0));
  if (v >= 10000) {
    const man = v % 10000;
    return `${Math.floor(v / 10000)}억${man ? ` ${man.toLocaleString('ko-KR')}만` : ''}원`;
  }
  return `${v.toLocaleString('ko-KR')}만원`;
}

/** Follow-up events of events[i] (money/log lines…) up to the next boundary event. */
export function followersOf(events, i) {
  const out = [];
  for (let j = i + 1; j < events.length; j++) {
    if (isBoundary(events[j])) return { list: out, next: events[j] };
    out.push(events[j]);
  }
  return { list: out, next: null };
}

/** Outcome summary of a landing / prompt resolution for one character. */
function outcome(list, charId) {
  let delta = 0;
  let debt = false;
  let emotion = null;
  let eventId = null;
  let tone = null;
  let stats = 0;
  for (const e of list) {
    if (e.type === 'moneyChanged' && e.charId === charId) {
      delta += e.delta ?? 0;
      if ((e.debt ?? 0) > 0 && (e.money ?? 0) === 0 && (e.delta ?? 0) < 0) debt = true;
      emotion ??= e.emotion ?? null;
      eventId ??= e.eventId ?? null;
      tone ??= e.tone ?? null;
    } else if (e.type === 'log' && e.charId === charId) {
      emotion ??= e.emotion ?? null;
      eventId ??= e.eventId ?? null;
      if (e.tone && e.tone !== 'info') tone ??= e.tone;
    } else if (e.type === 'statChanged' && e.charId === charId) {
      stats += e.delta ?? 0;
    }
  }
  return { delta, debt, emotion, eventId, tone, stats, gifts: list.filter((e) => e.type === 'moneyChanged' && e.reason === 'gift').length };
}

function moneyTag(delta, debt) {
  if (delta > 0) return delta >= BIG_GAIN ? 'big_gain' : 'money_gain';
  if (delta < 0) return debt ? 'debt' : 'money_loss';
  return 'neutral';
}

/**
 * Presentation of one event (does not mutate). `ctx` = { events, index, room, tones, lines, eraOf(charId) }.
 * @returns {{tone, emotion, scene, tag, cutin, charId, vars}}
 */
export function presentationFor(ev, ctx) {
  const { tones, room } = ctx;
  const chars = room?.characters ?? [];
  const charId = ev.charId ?? ev.fromId ?? ev.results?.[0]?.charId ?? ev.entries?.[0]?.charId ?? null;
  const c = charId ? chars.find((x) => x.id === charId) : null;
  const era = ev.type === 'eraChanged' ? ev.era : ev.type === 'eraTransition' ? ev.toEraId : charId ? ctx.eraOf?.(charId) ?? c?.era ?? null : null;
  const eraName = (id) => room?.board?.eras?.find((e) => e.id === id)?.name ?? ctx.data?.eras?.eras?.find((e) => e.id === id)?.name ?? id ?? '';
  const vars = { name: c?.name ?? '', era: eraName(ev.era ?? era), amount: '', place: ev.place ?? c?.place ?? '', job: '', rank: '', news: '', stat: '', target: '', card: '', item: '', holiday: '', ...familyVars(ev, c), house: houseName(ctx.data, ev.houseId ?? c?.house?.id), treasure: treasureLabel(ctx.data, ev), award: '', monster: monsterName(ctx.data, ev.monsterId), grade: ev.grade ?? '', contest: contestName(ctx.data, ev.themeId) };
  const nameOf = (id) => chars.find((x) => x.id === id)?.name ?? '';
  if (ev.targetId || ev.toId) vars.target = nameOf(ev.targetId ?? ev.toId);
  if (ev.cardId) vars.card = cardName(ctx.data, ev.cardId);
  if (ev.itemId) vars.item = itemName(ctx.data, ev.itemId);
  const jobDef = ev.jobId ? jobOf(ctx.data, ev.jobId) : null;
  if (jobDef) vars.job = jobDef.name;
  let tone = explicitTone(ev, tones);
  if (ev.type === 'newsFlash' && ev.tone) tone = normalizeTone(ev.tone, tones);
  let emotion = ev.emotion && EMOTIONS.includes(ev.emotion) ? ev.emotion : null;
  let tag = null;
  let cutin = CUTIN_TYPES.has(ev.type);
  let scene = null;
  let route = c?.route ?? null;
  // Speech bubbles are for moments: 'always' = never a line (turn start, roulette, walking, logs, small money
  // follow-ups), 'rare' = only BLAND_LINE_CHANCE of plain money / uneventful landings get one
  let bland = null;

  switch (ev.type) {
    case 'gameStarted':
      tag = 'game_start';
      tone ??= 'good';
      break;
    case 'turnStarted':
      tag = 'turn_start';
      bland = 'always';
      break;
    case 'spun': {
      // 룰렛 실력 모드: an exact hit / a miss by ≥ 2 gets its own line (the first roll — a taxi second roll is random)
      const first = Array.isArray(ev.rolls) ? ev.rolls[0] : ev.value;
      const miss = ev.skill && Number.isInteger(ev.target) ? Math.abs(first - ev.target) : null;
      if (miss === 0) {
        tag = 'aim_hit';
        emotion ??= 'joy';
      } else if (miss >= 2) {
        tag = 'aim_miss';
        emotion ??= 'sweat';
      } else {
        tag = 'spin';
        bland = 'always';
      }
      if (miss != null) vars.aim = String(ev.target);
      break;
    }
    case 'moved':
      tag = 'moved';
      bland = 'always';
      break;
    case 'landed': {
      const { list, next } = followersOf(ctx.events, ctx.index);
      const o = outcome(list, charId);
      const promptNext = next?.type === 'prompt' && next.charId === charId ? next : null;
      route = ev.route ?? route;
      const tt = ev.tileType;
      let drawn = false; // a star / 운없음 tile that drew an event
      if (promptNext) {
        tag = PROMPT_TAGS[promptNext.kind] ?? 'stop';
        const pj = promptNext.options?.find((o) => o.jobId)?.jobId; // a job tile opening a (hidden) job offer names {job}
        if (!vars.job && pj) vars.job = jobOf(ctx.data, pj)?.name ?? '';
        tone ??= explicitTone(promptNext, tones) ?? PROMPT_TONES[promptNext.kind] ?? 'neutral';
      } else if (tt === 'star' || tt === 'unlucky') {
        // 원작식 칸: ⭐ 별 1~3 / 💀 운없음 — an amount on the tile, or an event of its class
        const eventDef = o.eventId ? eventOf(ctx.data, o.eventId) : null;
        drawn = !!eventDef;
        const own = tt === 'star' ? (ev.grade === 3 ? 'star_king' : drawn ? 'generic_good' : moneyTag(o.delta, o.debt)) : o.debt || !drawn ? moneyTag(o.delta, o.debt) : 'unlucky';
        tag = eventDef?.lineTag ?? own;
        tone ??= (eventDef?.tone && eventDef.tone !== 'neutral' ? normalizeTone(eventDef.tone, tones) : null) ?? (tt === 'unlucky' ? 'bad' : normalizeTone(o.tone, tones) ?? 'good');
        if (eventDef?.emotion && EMOTIONS.includes(eventDef.emotion)) emotion ??= eventDef.emotion;
        if (eventDef?.scene) scene = eventDef.scene;
      } else if (tt === 'thrill') {
        tag = 'neutral'; // the thrillResult right after it speaks
        tone ??= 'neutral';
        bland = 'always';
      } else if (tt === 'money' || tt === 'loss' || tt === 'event') {
        const eventDef = tt === 'event' ? eventOf(ctx.data, o.eventId) : null;
        const good = o.delta > 0 || (!o.delta && o.stats > 0);
        const bad = o.delta < 0 || (!o.delta && o.stats < 0);
        tag = tt === 'event' ? eventDef?.lineTag ?? (good ? 'generic_good' : bad ? 'generic_bad' : 'neutral') : moneyTag(o.delta, o.debt);
        if (tt === 'money') tone ??= normalizeTone(o.tone, tones) ?? 'good';
        else if (tt === 'loss') tone ??= 'bad';
        else tone ??= (eventDef?.tone && eventDef.tone !== 'neutral' ? normalizeTone(eventDef.tone, tones) : null) ?? (good ? 'good' : bad ? 'bad' : 'neutral');
        if (eventDef?.emotion && EMOTIONS.includes(eventDef.emotion)) emotion ??= eventDef.emotion;
        if (eventDef?.scene) scene = eventDef.scene;
      } else if (tt === 'salary') {
        tag = o.delta > 0 ? 'salary' : 'neutral';
        tone ??= 'career';
        bland = 'rare'; // loop maps: paydays come every few spins — a bubble only now and then
      } else {
        tag = ['heart', 'job', 'card', 'shop', 'treasure', 'house', 'stop', 'merge', 'goal', 'hometown', 'temple', 'jeju', 'reversal', 'island', 'contest', 'auction'].includes(tt) ? tt : 'neutral';
        if (SUBMAP_SCENES[tt]) scene = SUBMAP_SCENES[tt];
        tone ??= (!['goal', 'merge', 'start'].includes(tt) ? routeTone(route, tones) : null) ?? normalizeTone(tones.tileTones?.[tt], tones) ?? 'neutral';
      }
      emotion ??= o.emotion && EMOTIONS.includes(o.emotion) ? o.emotion : null;
      if (o.delta) vars.amount = wonText(o.delta);
      scene ??= (o.eventId && tones.eventScenes?.[o.eventId]) || null;
      if (!promptNext && (GENERIC_TAGS.has(tag) || (MONEY_TAGS.has(tag) && Math.abs(o.delta) < BIG_GAIN))) bland = 'rare';
      // Stage 8: a birth / wedding / purchase right after the landing takes the stage (one cut-in, not two)
      const takeover = next && next.charId === charId && STAGE8_TAKEOVER.has(next.type);
      // a star / 운없음 with an amount stays on the board, except a 빨강 왕별
      const shows = tt === 'star' || tt === 'unlucky' ? drawn || (tt === 'star' && ev.grade === 3) : (tones.cutinTiles ?? []).includes(tt);
      cutin = shows && !promptNext && !takeover;
      if (tt === 'heart' && ev.grade === 2) tag = 'king_heart';
      break;
    }
    case 'moneyChanged': {
      const d = ev.delta ?? 0;
      vars.amount = wonText(d);
      const debt = d < 0 && (ev.debt ?? 0) > 0 && (ev.money ?? 0) === 0;
      tag = { pension: 'pension', gift: 'gift', goalPrize: 'goal', bonusSpin: 'bonus', bet: d > 0 ? 'bet_win' : 'bet_lose' }[ev.reason] ?? moneyTag(d, debt);
      if (ev.reason === 'exam') tag = 'exam_pass';
      // held side-bet stakes moving (betStake / betRefund) and small money follow-ups never speak
      if (ev.reason === 'betStake' || ev.reason === 'betRefund' || (!SPEAKING_REASONS.has(ev.reason) && Math.abs(d) < BIG_GAIN)) bland = 'always';
      tone ??= d > 0 ? 'good' : d < 0 ? 'bad' : 'neutral';
      emotion ??= d > 0 ? 'joy' : d < 0 ? (debt ? 'shock' : 'cry') : null;
      break;
    }
    case 'eraTransition':
      // the whole table moves on together: {name} lines address everyone
      vars.name = '모두';
      tag = ctx.lines?.tags?.[`era_${ev.toEraId}`] ? `era_${ev.toEraId}` : 'era_change';
      tone ??= 'good';
      emotion ??= 'joy';
      route = null;
      break;
    case 'eraChanged': // one per character inside the transition group (a follow-up; the transition speaks)
      tag = ctx.lines?.tags?.[`era_${ev.era}`] ? `era_${ev.era}` : 'era_change';
      tone ??= 'good';
      route = null;
      bland = 'always';
      break;
    case 'finished': // final era: goal order (or 조기 은퇴 / ⏰ 노년 마감 / 올인 파산 = retired)
      tag = ev.retired === 'bust' ? 'retire_bust' : ev.retired === 'early' ? 'retire_early' : ev.retired === 'late' ? 'retire_late' : ev.place === 1 ? 'goal_first' : 'goal';
      tone ??= ev.retired === 'bust' ? 'bad' : 'result';
      emotion ??= ev.retired === 'bust' ? 'cry' : ev.retired === 'late' ? 'sweat' : 'joy';
      if (ev.prize) vars.amount = wonText(ev.prize);
      if (ev.retired) cutin = false; // the 인생역전섬 result (submapResult) is the cut-in; this is its follow-up
      break;
    case 'bonusSpin':
      tag = 'bonus';
      tone ??= 'result';
      if (ev.amount) vars.amount = wonText(ev.amount);
      break;
    case 'chanceBuff': // 찬스 광장 「그냥 지나가기」 buff gained / expired (a chip, never a cut-in)
      tag = 'chance_buff';
      tone ??= 'good';
      emotion ??= ev.action === 'gained' ? 'joy' : 'neutral';
      cutin = false;
      if (ev.action !== 'gained') bland = 'always';
      break;
    case 'routeChosen':
      route = ev.route;
      tag = `route_${ev.route}`;
      tone ??= routeTone(ev.route, tones) ?? 'good';
      scene = tones.routeScenes?.[ev.route] ?? null;
      break;
    case 'betResolved': {
      const won = (ev.results ?? []).some((r) => r.won);
      tag = won ? 'bet_win' : 'bet_lose';
      tone ??= won ? 'good' : 'bad';
      emotion ??= won ? 'joy' : 'sweat';
      break;
    }
    case 'prompt': {
      tag = PROMPT_TAGS[ev.kind] ?? 'prompt_wait';
      // job prompts (hidden job offer / job offer / 이직): the first offered job names {job}
      const jid = ev.options?.find((o) => o.jobId)?.jobId;
      if (!vars.job && jid) vars.job = jobOf(ctx.data, jid)?.name ?? '';
      if (ev.kind === 'holiday') {
        const pk = room?.turn?.pending?.promptId === ev.promptId ? room.turn.pending.context?.kind : null;
        vars.holiday = (pk ? holidayName(ctx.data, pk) : '') || String(ev.title ?? '').replace(/^\S+\s+/, '').replace(/\s*대잔치$/, '');
      }
      if (ev.kind === 'duel') vars.target = nameOf(ev.forCharacterIds?.find((id) => id !== charId));
      tone ??= PROMPT_TONES[ev.kind] ?? 'neutral';
      emotion ??= PROMPT_EMOTIONS[ev.kind] ?? null;
      scene = PROMPT_SCENES[ev.kind] ?? null;
      if (ev.kind === 'hunt' && room?.turn?.pending?.promptId === ev.promptId) scene = huntScene(ctx.data, room.turn.pending.context?.monsterId);
      if (ev.kind === 'wishPick' && room?.turn?.pending?.promptId === ev.promptId && room.turn.pending.context?.source === 'temple') scene = 'temple';
      break;
    }
    case 'promptResolved': {
      const { list } = followersOf(ctx.events, ctx.index);
      if (ev.kind === 'exam') {
        const o = outcome(list, charId);
        const pass = ev.result ? ev.result !== 'fail' : o.delta > 0;
        tag = EXAM_TAGS[ev.result] ?? (pass ? 'exam_pass' : 'exam_fail');
        tone ??= pass ? 'good' : 'bad';
        emotion ??= pass ? 'joy' : 'sweat';
        if (o.delta) vars.amount = wonText(o.delta);
      } else if (ev.kind === 'habit') {
        const o = outcome(list, charId);
        tag = ev.stat && ctx.lines?.tags?.[`habit_${ev.stat}`] ? `habit_${ev.stat}` : 'habit';
        tone ??= 'good';
        emotion ??= 'joy';
        vars.stat = STAT_LABELS[ev.stat] ?? '';
        if (o.delta) vars.amount = wonText(o.delta);
      } else if (ev.kind === 'jobTile') {
        const o = outcome(list, charId);
        tag = JOB_TILE_TAGS[ev.result] ?? 'job';
        tone ??= ['failed', 'blocked', 'noBonus'].includes(ev.result) ? 'bad' : 'career';
        emotion ??= ['failed', 'noBonus'].includes(ev.result) ? 'sweat' : ev.result === 'blocked' ? 'cry' : ev.result === 'overtime' ? 'sweat' : 'joy';
        if (o.delta) vars.amount = wonText(o.delta);
        if (c?.job) vars.job = jobOf(ctx.data, c.job.id)?.name ?? '';
      } else if (ev.kind === 'shop') {
        tag = ev.result === 'card' ? 'shop_buy' : 'shop';
        tone ??= 'treasure';
        emotion ??= ev.result === 'card' ? 'joy' : ev.result === 'noMoney' ? 'sweat' : 'neutral';
        if (ev.cardId) vars.item = cardName(ctx.data, ev.cardId);
        scene = 'shop';
      } else if (ev.kind === 'date') {
        tag = 'date';
        tone ??= 'love';
        emotion ??= 'love';
        scene = 'park';
      } else if (ev.kind === 'meet' || ev.kind === 'propose') {
        tag = 'heart';
        tone ??= 'love';
        emotion ??= 'neutral';
        scene = 'park';
      } else if (ev.kind === 'house') {
        tag = ev.result === 'bought' ? 'house_buy' : 'house';
        tone ??= 'treasure';
        emotion ??= ev.result === 'noMoney' ? 'sweat' : 'neutral';
        scene = 'house';
      } else if (ev.kind === 'remodel') {
        // 🔨 「그냥 두기」 (every finished work anchors on remodelResult)
        tag = 'remodel';
        tone ??= 'neutral';
        emotion ??= 'neutral';
        scene = 'house';
        cutin = false;
        bland = 'always';
      } else if (ev.kind === 'passTile') {
        // loop maps: 찬스 광장 — a wish result gets its own cut-in; 이직 anchors on jobChanged, 구입 on the shop prompt
        const o = outcome(list, charId);
        tag = PASS_TAGS[ev.result] ?? 'pass_tile';
        tone ??= ev.result === 'wishFail' ? 'neutral' : ev.result === 'changed' ? 'career' : 'good';
        emotion ??= ev.result === 'wishOk' ? 'joy' : ev.result === 'wishFail' ? 'sweat' : 'neutral';
        cutin = ['wishOk', 'wishFail', 'wishAll'].includes(ev.result);
        if (!cutin) bland = 'always';
        if (o.delta) vars.amount = wonText(o.delta);
      } else if (ev.kind === 'wishPick') {
        // 소원 메뉴: a plain wish of the 찬스 광장 has its cut-in here; at the temple `submapResult`, for a treasure `treasureWish` speaks
        const o = outcome(list, charId);
        tag = PASS_TAGS[ev.result] ?? 'wish_pick';
        tone ??= ev.result === 'wishFail' ? 'neutral' : 'good';
        emotion ??= ev.result === 'wishOk' ? 'joy' : ev.result === 'wishFail' ? 'sweat' : 'neutral';
        cutin = ev.source !== 'temple' && ['wishOk', 'wishFail', 'wishAll'].includes(ev.result);
        if (ev.source === 'temple') scene = 'temple';
        if (!cutin) bland = 'always';
        if (o.delta) vars.amount = wonText(o.delta);
      } else if (ev.kind === 'hunt') {
        // 세계 설정: running away from a 토벌 (a fight anchors on huntResult instead) — a banner, never a cut-in
        tag = 'hunt_run';
        tone ??= 'neutral';
        emotion ??= 'sweat';
        scene = huntScene(ctx.data, ev.monsterId);
        cutin = false;
      } else if (ev.kind === 'island' || ev.kind === 'contest' || ev.kind === 'auction') {
        // 노년 역전: 한방역전섬 「욕심 버리기」 / 노년 대회 구경 / 경매 구경 — a banner (bets / entries / sales anchor on their result)
        tag = ev.kind === 'island' ? 'island_pass' : 'neutral';
        tone ??= 'neutral';
        emotion ??= 'neutral';
        scene = PROMPT_SCENES[ev.kind];
        cutin = false;
        if (ev.kind !== 'island') bland = 'always';
      } else if (ev.kind === 'weed') {
        tag = 'weed'; // (weedResult anchors every weed outcome; only a refused exam ends here)
        tone ??= 'neutral';
        emotion ??= 'sweat';
        scene = 'weed-field';
        cutin = false;
      } else if (ev.kind === 'club') {
        tag = 'club';
        tone ??= 'good';
        emotion ??= 'joy';
        scene = 'school';
        const def = (ctx.data?.balance?.clubs?.options ?? []).find((o) => o.id === ev.clubId);
        vars.stat = STAT_LABELS[Object.keys(def?.stats ?? {})[0]] ?? '';
      } else if (ev.kind === 'groupGift') {
        const g = outcome(list, charId);
        tag = g.gifts ? 'gift' : 'gift_none';
        tone ??= g.gifts ? 'love' : 'bad';
        emotion ??= g.gifts ? 'love' : 'cry';
        if (g.delta) vars.amount = wonText(g.delta);
      } else {
        tag = 'neutral';
      }
      break;
    }
    case 'chose':
    case 'betPlaced':
      tag = null;
      break;
    // ---------- Stage 6 ----------
    case 'statChanged':
      tag = (ev.delta ?? 0) >= 0 ? 'stat_up' : 'stat_down';
      tone ??= (ev.delta ?? 0) >= 0 ? 'good' : 'bad';
      vars.stat = STAT_LABELS[ev.stat] ?? '';
      break;
    case 'jobChanged':
      tag = JOB_TAGS[ev.reason] ?? 'hire';
      tone ??= normalizeTone(jobDef?.tone ?? 'career', tones) ?? 'career';
      emotion ??= ev.reason === 'parttime' ? 'sweat' : 'joy';
      scene = jobDef?.scene ?? null;
      route = null;
      break;
    case 'rankUp':
      tag = 'promotion';
      tone ??= normalizeTone(jobDef?.tone ?? 'career', tones) ?? 'career';
      emotion ??= 'joy';
      vars.rank = ev.rankName ?? '';
      scene = jobDef?.scene ?? null;
      route = null;
      break;
    case 'salary':
      tag = 'salary';
      tone ??= 'career';
      emotion ??= 'joy';
      if (ev.amount) vars.amount = wonText(ev.amount);
      break;
    case 'injured':
      tag = 'injury';
      tone ??= 'bad';
      emotion ??= 'cry';
      scene = 'hospital';
      break;
    case 'hiddenJobUnlocked':
      tag = 'hidden_job';
      tone ??= 'result';
      emotion ??= 'shock';
      scene = jobDef?.scene ?? null;
      route = null;
      break;
    case 'newsFlash': {
      const n = newsOf(ctx.data, ev.newsId);
      tag = 'news';
      tone ??= normalizeTone(ev.tone ?? n?.tone, tones) ?? 'neutral';
      emotion ??= tone === 'bad' ? 'shock' : 'joy';
      vars.news = ev.title ?? n?.title ?? '';
      break;
    }
    case 'awardsAnnounced': // 올해의 특별상 예고: an MC studio moment for the whole table
      tag = 'award_news';
      tone ??= 'result';
      emotion ??= 'joy';
      scene = 'stage';
      vars.award = (ev.awards ?? []).map((a) => a.name).join('·');
      break;
    case 'friendEvent': // 친구 사건 (friends.js): what everybody gave / got rides on its rows
      tag = FRIEND_TAGS[ev.kind] ?? 'friend';
      if (ev.kind === 'trip' && !(ev.results ?? []).some((r) => r.role === 'traveller')) tag = 'friend'; // nobody went
      tone ??= ['thanks', 'visit'].includes(ev.kind) ? 'love' : ev.kind === 'ladder' ? 'good' : 'holiday';
      emotion ??= ['thanks', 'visit'].includes(ev.kind) ? 'love' : 'joy';
      scene = eventOf(ctx.data, ev.eventId)?.scene ?? 'park';
      route = null;
      break;
    case 'militaryStart':
      tag = 'military';
      tone ??= 'neutral';
      emotion ??= 'sweat';
      route = null;
      break;
    case 'militaryEnd':
      tag = 'military_end';
      tone ??= 'good';
      emotion ??= 'joy';
      break;
    case 'educationChanged':
      tag = 'graduation';
      tone ??= 'good';
      emotion ??= 'joy';
      scene = 'campus';
      break;
    // ---------- Stage 7 ----------
    case 'cardGained':
      tag = 'card';
      tone ??= 'good';
      emotion ??= 'joy';
      if (ev.source === 'status') bland = 'always'; // the 🤕 injury card: the `injured` anchor speaks
      break;
    case 'cardLost': // a chip / banner on the client; the log line is the text
      tag = 'card';
      tone ??= 'neutral';
      emotion ??= 'joy';
      bland = 'always';
      break;
    case 'cardUsed':
      cutin = isCutinCardUse(ev);
      if (ev.cardKind === 'sabotage' && !ev.auto) {
        tag = 'sabotage';
        tone ??= 'bad';
        emotion ??= 'angry';
      } else {
        tag = 'card_use';
        tone ??= 'good';
        emotion ??= 'joy';
      }
      break;
    case 'cardBlocked':
      tag = 'blocked';
      tone ??= 'good';
      emotion ??= 'shock';
      break;
    case 'itemBought':
      tag = 'shop_buy';
      tone ??= 'treasure';
      emotion ??= 'joy';
      scene = 'shop';
      if (ev.price) vars.amount = wonText(ev.price);
      break;
    case 'tradeOffered':
      tag = 'trade';
      tone ??= 'neutral';
      break;
    case 'tradeResolved':
      tag = 'trade';
      tone ??= ev.status === 'accepted' ? 'good' : 'neutral';
      emotion ??= ev.status === 'accepted' ? 'joy' : ev.status === 'rejected' ? 'sweat' : 'neutral';
      break;
    case 'gift':
      tag = 'gift_send';
      tone ??= 'love';
      emotion ??= 'love';
      if (ev.money) vars.amount = wonText(ev.money);
      break;
    case 'holidayStarted':
      tag = 'holiday';
      tone = 'holiday';
      emotion ??= 'joy';
      scene = 'holiday';
      vars.holiday = ev.name ?? holidayName(ctx.data, ev.kind);
      break;
    case 'holidayResult': {
      const win = (ev.results ?? []).filter((r) => r.won > 0).sort((a, b) => b.won - a.won)[0];
      const sebae = (ev.results ?? []).find((r) => r.sebae > 0);
      const who = win ?? sebae ?? ev.results?.[0];
      vars.name = nameOf(who?.charId);
      vars.holiday = ev.name ?? holidayName(ctx.data, ev.kind);
      tag = win ? 'gostop_win' : sebae ? 'holiday_sebae' : 'holiday_nagging';
      if (win) vars.amount = wonText(win.won);
      else if (sebae) vars.amount = wonText(sebae.sebae);
      tone = 'holiday';
      emotion ??= 'joy';
      scene = 'holiday';
      break;
    }
    case 'lottoDraw': {
      // 세계 설정: the 쿠지 payload {kuji: true, entries [{charId, rank, prize: {name, money?, …}}]} or the numbered lotto
      const best = bestLottoEntry(ev) ?? ev.entries?.[0];
      const won = ev.kuji ? kujiWon(best?.prize) : best?.prize > 0;
      const amount = ev.kuji ? best?.prize?.money ?? 0 : best?.prize ?? 0;
      vars.name = nameOf(best?.charId);
      tag = won ? 'lotto_win' : 'lotto_lose';
      if (amount > 0) vars.amount = wonText(amount);
      tone ??= won ? 'treasure' : 'neutral';
      emotion ??= won ? 'joy' : 'sweat';
      scene = ev.kuji ? 'kuji' : 'shop';
      break;
    }
    // ---------- 원작식 칸: 아슬아슬 ----------
    case 'thrillResult': {
      const eventDef = eventOf(ctx.data, ev.eventId);
      tag = ev.saved ? 'generic_good' : ev.success ? 'thrill_win' : 'thrill_lose';
      tone ??= ev.success ? 'good' : 'bad';
      emotion ??= ev.success ? 'joy' : 'shock';
      if (eventDef?.scene) scene = eventDef.scene;
      vars.amount = wonText(ev.amount ?? 0);
      break;
    }
    // ---------- 세계 설정 (치이카와 모드) ----------
    case 'huntResult':
      tag = ev.success ? 'hunt_win' : 'hunt_lose';
      tone = ev.success ? 'good' : 'bad';
      emotion ??= ev.success ? 'joy' : 'cry';
      scene = huntScene(ctx.data, ev.monsterId);
      if (ev.amount) vars.amount = wonText(ev.amount);
      route = null;
      break;
    case 'weedResult':
      tag = ev.action === 'exam' ? (ev.success ? 'weed_pass' : 'weed_fail') : 'weed_work';
      tone = ev.action === 'exam' && !ev.success ? 'neutral' : 'good';
      emotion ??= ev.action === 'exam' && !ev.success ? 'sweat' : 'joy';
      scene = 'weed-field';
      if (ev.amount) vars.amount = wonText(ev.amount);
      route = null;
      break;
    // ---------- 노년 역전 ----------
    case 'islandResult': {
      tag = ISLAND_TAGS[ev.result] ?? 'island_lose';
      tone = ev.result === 'retire' ? 'result' : ev.win ? 'treasure' : 'bad';
      emotion ??= ev.result === 'jackpot' ? 'shock' : ev.win || ev.result === 'retire' ? 'joy' : 'cry';
      scene = ev.result === 'bust' ? 'farm' : 'island';
      if (ev.amount) vars.amount = wonText(Math.abs(ev.amount));
      else if (ev.prize != null) vars.amount = wonText(ev.prize);
      if (ev.place != null) vars.place = ev.place;
      route = null;
      break;
    }
    case 'contestResult':
      tag = CONTEST_TAGS[ev.place] ?? 'contest_lose';
      tone = ev.place === 1 ? 'result' : ev.place ? 'good' : 'neutral';
      emotion ??= ev.place ? 'joy' : 'sweat';
      scene = 'stage';
      if (ev.prize) vars.amount = wonText(ev.prize);
      route = null;
      break;
    case 'auctionResult': {
      tag = ev.fake ? 'auction_fake' : ev.mult >= 2 ? 'auction_big' : ev.mult < 1 ? 'auction_cheap' : 'auction_sold';
      tone = ev.fake || ev.mult < 1 ? 'neutral' : ev.mult >= 2 ? 'treasure' : 'good';
      emotion ??= ev.fake ? 'shock' : ev.mult >= 2 ? 'joy' : ev.mult < 1 ? 'sweat' : 'joy';
      scene = 'auction';
      vars.item = ev.itemId ? itemName(ctx.data, ev.itemId) : ev.treasureId ? treasureLabel(ctx.data, ev) : '잡동사니';
      if (ev.amount) vars.amount = wonText(ev.amount);
      route = null;
      break;
    }
    case 'seniorItem': // an item's 노년 활용 (a chip / banner; the log line is the text)
      tag = 'senior_item';
      tone ??= 'good';
      emotion ??= 'joy';
      cutin = false;
      bland = 'always';
      if (ev.amount) vars.amount = wonText(ev.amount);
      break;
    // ---------- content additions: flow (남은 칸 보너스, 한판 승부) ----------
    case 'paydayOver': // a chip on the payday (the log line is the text)
      tag = 'salary';
      tone ??= 'good';
      emotion ??= 'joy';
      bland = 'always';
      if (ev.amount) vars.amount = wonText(ev.amount);
      break;
    case 'duelStarted': // the duel prompt right after it speaks
      tag = 'duel';
      tone ??= 'result';
      emotion ??= 'shock';
      scene = 'stage';
      bland = 'always';
      break;
    case 'duelResult': // charId = the winner (on a draw the one who moved), targetId = the other
      tag = ev.draw ? 'duel_draw' : 'duel_win';
      tone = ev.draw ? 'good' : 'result';
      emotion ??= 'joy';
      scene = 'stage';
      if (ev.prize) vars.amount = wonText(ev.prize);
      route = null;
      break;
    // ---------- Stage 8 ----------
    case 'met':
      tag = 'meet';
      tone ??= 'love';
      emotion ??= 'love';
      scene = 'park';
      break;
    case 'dated':
      tag = 'date';
      tone ??= 'love';
      emotion ??= 'love';
      scene = 'park';
      if (ev.cost) vars.amount = wonText(ev.cost);
      break;
    case 'proposed':
      tag = ev.success ? 'propose_ok' : 'propose_fail';
      tone = ev.success ? 'love' : 'bad';
      emotion ??= ev.success ? 'love' : 'cry';
      scene = 'park';
      break;
    case 'married': // CH-1: 단짝 동거 → 🎉 집들이 파티 at home
      tag = 'wedding';
      tone ??= 'love';
      emotion ??= 'love';
      scene = 'house';
      if (ev.total) vars.amount = wonText(ev.total);
      break;
    case 'schoolMeet': {
      tag = 'school_meet';
      tone ??= 'love';
      emotion ??= 'love';
      scene = 'school';
      break;
    }
    case 'childBorn': // CH-1: 🐣 반려동물 입양 — the new pet comes home
      tag = ev.twin ? 'birth_twins' : 'birth';
      tone ??= 'love';
      emotion ??= 'joy';
      scene = 'house';
      break;
    case 'childGrew':
      cutin = isCutinChildGrew(ev);
      tag = GROW_TAGS[ev.kind] ?? 'birth';
      if (ev.kind === 'exam') tag = ev.result === 'fail' ? 'child_exam_fail' : 'child_exam';
      tone ??= ev.kind === 'school' ? 'neutral' : ev.kind === 'dol' ? 'love' : 'good';
      emotion ??= ev.kind === 'school' || ev.result === 'fail' ? 'sweat' : 'joy';
      scene = GROW_SCENES[ev.kind] ?? null;
      if (ev.amount) vars.amount = wonText(ev.amount);
      break;
    case 'allowance':
      tag = 'allowance';
      tone ??= 'good';
      emotion ??= 'joy';
      if (ev.amount) vars.amount = wonText(ev.amount);
      break;
    case 'houseBought':
      tag = 'house_buy';
      tone ??= 'treasure';
      emotion ??= 'joy';
      scene = 'house';
      if (ev.price) vars.amount = wonText(ev.price);
      break;
    case 'houseSold':
      tag = 'house_sell';
      tone ??= 'treasure';
      emotion ??= 'neutral';
      scene = 'house';
      if (ev.amount) vars.amount = wonText(ev.amount);
      break;
    case 'houseEvent': // 월급날 집 사건 (a chip: the log line is the text)
      tag = 'house';
      tone ??= ev.good ? 'good' : 'bad';
      emotion ??= ev.good ? 'joy' : 'sweat';
      scene = 'house';
      cutin = false;
      bland = 'always';
      if (ev.amount) vars.amount = wonText(ev.amount);
      break;
    case 'movingVoucher': // 이사 지원권 gained (no free pet place) / used at a house purchase — a chip
      tag = 'house';
      tone ??= 'good';
      emotion ??= 'joy';
      scene = 'house';
      cutin = false;
      bland = 'always';
      if (ev.amount) vars.amount = wonText(ev.amount);
      break;
    case 'remodelResult': // 리모델링 「짜잔!」: up / same / down
      tag = REMODEL_TAGS[ev.outcome] ?? 'remodel_same';
      tone ??= ev.outcome === 'up' ? 'treasure' : ev.outcome === 'down' ? 'bad' : 'neutral';
      emotion ??= ev.outcome === 'up' ? 'joy' : ev.outcome === 'down' ? 'cry' : 'sweat';
      scene = 'house';
      if (ev.delta) vars.amount = wonText(ev.delta);
      break;
    case 'houseValueChanged':
      tag = (ev.mult ?? 1) >= 1 ? 'market_up' : 'market_down';
      tone = (ev.mult ?? 1) >= 1 ? 'treasure' : 'bad';
      emotion ??= (ev.mult ?? 1) >= 1 ? 'joy' : 'shock';
      scene = 'house';
      break;
    // ---------- Stage 9 ----------
    case 'submapEntered':
      tag = ev.submap;
      tone ??= PROMPT_TONES[ev.submap] ?? 'good';
      scene = SUBMAP_SCENES[ev.submap] ?? null;
      route = null;
      break;
    case 'submapResult': {
      tag = SUBMAP_TAGS[`${ev.submap}:${ev.result}`] ?? ev.submap;
      const amt = ev.amount ?? 0;
      if (ev.submap === 'reversal') tone = ev.result === 'retire' ? 'result' : amt > 0 ? 'treasure' : amt < 0 ? 'bad' : 'neutral';
      else tone ??= PROMPT_TONES[ev.submap] ?? 'good';
      emotion ??= amt > 0 ? 'joy' : amt < 0 ? 'sweat' : 'neutral';
      scene = SUBMAP_SCENES[ev.submap] ?? null;
      vars.stat = STAT_LABELS[ev.stat] ?? '';
      if (amt) vars.amount = wonText(amt);
      else if (ev.prize != null) vars.amount = wonText(ev.prize); // 조기 은퇴: the retirement prize
      cutin = !['skip', 'leave'].includes(ev.result); // a pass is a banner, not a cut-in
      route = null;
      break;
    }
    case 'treasureFound':
      tag = 'treasure';
      tone ??= 'treasure';
      emotion ??= 'shock';
      scene = ev.source === 'jeju' ? 'jeju' : 'mountain-trail';
      if (ev.quiet) {
        cutin = false; // unpacked at home: the 보물섬 trip (expeditionStep) is the cut-in
        bland = 'always';
      }
      break;
    // ---------- content additions: 보물섬, 보물 소원, 찬스 광장 1등 ----------
    case 'expeditionStep':
      tag = EXPEDITION_TAGS[ev.result] ?? 'expedition';
      tone ??= ev.result === 'lost' ? 'bad' : 'treasure';
      emotion ??= ev.result === 'lost' ? 'cry' : 'joy';
      scene = 'island';
      vars.treasure = (ev.found ?? ev.bag?.at(-1))?.name ?? '';
      cutin = ev.result === 'found' ? ev.step > 1 : ev.result === 'home' ? (ev.bag?.length ?? 0) > 1 : true; // the first find rides before the prompt; one treasure brought home speaks as `treasureFound`
      if (!cutin) bland = 'always';
      route = null;
      break;
    case 'treasureWish': // charId wished, targetId holds the treasure
      tag = WISH_TAGS[ev.result] ?? 'treasure_wish_fail';
      tone ??= ev.result === 'ok' ? 'treasure' : ev.result === 'blocked' ? 'good' : 'neutral';
      emotion ??= ev.result === 'ok' ? 'joy' : ev.result === 'blocked' ? 'shock' : 'sweat';
      scene = ev.source === 'temple' ? 'temple' : null;
      if (ev.compensation) vars.amount = wonText(ev.compensation);
      break;
    case 'passFirst': // a chip right before the 찬스 광장 prompt (the log line is the text)
      tag = 'pass_tile';
      tone ??= 'good';
      emotion ??= 'joy';
      bland = 'always';
      if (ev.amount) vars.amount = wonText(ev.amount);
      break;
    case 'mvpVoted':
      tag = 'mvp_vote';
      tone ??= 'result';
      cutin = false;
      break;
    case 'mvpDecided':
      tag = 'mvp';
      tone = 'result';
      emotion ??= 'joy';
      scene = 'stage';
      break;
    case 'gameOver': {
      tag = 'game_over';
      tone ??= 'result';
      vars.name = ev.ranking?.[0]?.name ?? '';
      break;
    }
    case 'log':
      bland = 'always'; // the log line is the text; its anchor event speaks
      tone ??= normalizeTone(ev.tone, tones) ?? 'neutral';
      tag = tone === 'good' || tone === 'result' ? 'generic_good' : tone === 'bad' ? 'generic_bad' : 'neutral';
      if (!charId) tag = 'neutral'; // room-wide lines (game over, news) have no {name} to fill
      emotion ??= null;
      break;
    default:
      tag = null;
  }

  tone ??= 'neutral';
  if (!emotion) {
    const anchor = cutin || ['moneyChanged', 'bonusSpin', 'betResolved'].includes(ev.type);
    emotion = anchor ? TONE_EMOTION[tone] ?? 'neutral' : 'neutral';
  }
  scene ??=
    tones.tagScenes?.[tag] ??
    (route ? tones.routeScenes?.[route] : null) ??
    (era ? tones.eraScenes?.[era] : null) ??
    tones.tones?.[tone]?.scene ??
    'none';
  if (!SCENES.includes(scene)) scene = 'none';
  return { tone, emotion, scene, tag, cutin, charId, vars, bland };
}

/**
 * Decorate an engine event batch in place (events are fresh objects owned by the transaction).
 * Also copies the prompt presentation onto `room.turn.pending` so a reloaded client can rebuild the
 * prompt cut-in from state alone.
 * @param {object[]} events
 * @param {{room, data?, seed?}} opts  seed = engine RNG state after the action
 */
export function decorateEvents(events, { room, data = {}, seed = 0 } = {}) {
  const tones = data.tones ?? getTones();
  const lines = data.lines ?? getLines();
  // era of each character at each point of the batch (first eraChanged tells the era before it)
  const eras = new Map();
  for (const c of room?.characters ?? []) eras.set(c.id, c.era ?? null);
  const seen = new Set();
  for (const e of events) {
    if (e.type === 'eraChanged' && !seen.has(e.charId)) {
      seen.add(e.charId);
      eras.set(e.charId, e.from ?? null);
    }
  }
  const turnNo = room?.turn?.turnNo ?? 0;
  // recent line picks of this room (engine-only state, never sent: viewFor lists its fields explicitly)
  const history = room ? (Array.isArray(room.lineHistory) ? room.lineHistory : (room.lineHistory = [])) : null;
  events.forEach((ev, index) => {
    if (ev.type === 'eraChanged') eras.set(ev.charId, ev.era);
    const p = presentationFor(ev, { events, index, room, tones, lines, data, eraOf: (id) => eras.get(id) ?? null });
    ev.tone = p.tone;
    ev.emotion = p.emotion;
    ev.scene = p.scene;
    const eseed = hashSeed(seed, turnNo, index, ev.type);
    const quiet = p.bland === 'always' || (p.bland === 'rare' && createRng(hashSeed(eseed, 'bland')).next() >= BLAND_LINE_CHANCE);
    ev.line = quiet ? null : pickLine(lines, p.tag, eseed, p.vars, history);
    ev.cutin = p.cutin;
    if (p.tag) ev.lineTag = p.tag;
    decorateRows(ev, { lines, room, data, seed: eseed, vars: p.vars, history });
    const pending = room?.turn?.pending;
    if (ev.type === 'prompt' && pending && pending.promptId === ev.promptId) {
      Object.assign(pending, { tone: ev.tone, emotion: ev.emotion, scene: ev.scene, line: ev.line, cutin: true });
    }
  });
  attachMc(events, { room, data, seed, lines });
  return events;
}

/**
 * Stage 7 extras: per-character lines for group results (holidayResult rows, lottoDraw entries) and the
 * victim's reaction (`targetLine`, pool `sabotaged`) on a sabotage card use. Same sub-RNG scheme as `line`.
 */
function decorateRows(ev, { lines, room, data, seed, vars, history = null }) {
  const nameOf = (id) => room?.characters?.find((x) => x.id === id)?.name ?? '';
  if (ev.type === 'cardUsed' && ev.cardKind === 'sabotage' && !ev.auto && ev.targetId) {
    ev.targetLine = pickLine(lines, 'sabotaged', hashSeed(seed, 'target'), { ...vars, name: nameOf(ev.charId), target: nameOf(ev.targetId) }, history);
  }
  if (ev.type === 'holidayResult') {
    for (const r of ev.results ?? []) {
      const tag = r.won > 0 ? 'gostop_win' : r.won < 0 ? 'gostop_lose' : r.sebae > 0 ? 'holiday_sebae' : 'holiday_nagging';
      const amount = r.won > 0 ? wonText(r.won) : r.sebae > 0 ? wonText(r.sebae) : '';
      r.lineTag = tag;
      r.line = pickLine(lines, tag, hashSeed(seed, r.charId), { ...vars, name: nameOf(r.charId), amount }, history);
    }
  }
  // Stage 8: one line per pair of the 고교 전원 만남 / per owner of the 노년 시세
  if (ev.type === 'schoolMeet') {
    for (const pr of ev.pairs ?? []) {
      pr.lineTag = 'meet';
      pr.line = pickLine(lines, 'meet', hashSeed(seed, pr.charId), { ...vars, name: nameOf(pr.charId), partner: pr.partner?.name ?? '' }, history);
    }
  }
  if (ev.type === 'houseValueChanged') {
    for (const ch of ev.changes ?? []) {
      const tag = ch.after >= ch.before ? 'market_up' : 'market_down';
      ch.lineTag = tag;
      ch.line = pickLine(lines, tag, hashSeed(seed, ch.charId), { ...vars, name: nameOf(ch.charId), amount: wonText(ch.after - ch.before), house: houseName(data, ch.houseId) }, history);
    }
  }
  // Stage 9: the result show — one line per appraised treasure (real / fake) and per award; copied onto
  // room.result so a reloaded result screen shows the same lines
  if (ev.type === 'gameOver') {
    (ev.treasures ?? []).forEach((t, i) => {
      const tag = t.fake ? 'appraisal_fake' : 'appraisal_real';
      t.lineTag = tag;
      t.line = pickLine(lines, tag, hashSeed(seed, t.uid), { ...vars, name: nameOf(t.charId), treasure: treasureLabel(data, t), amount: wonText(t.value) }, history);
      const row = room?.result?.treasures?.[i];
      if (row?.uid === t.uid) Object.assign(row, { line: t.line, lineTag: tag });
    });
    (ev.awards ?? []).forEach((a, i) => {
      a.lineTag = 'award';
      a.line = pickLine(lines, 'award', hashSeed(seed, a.id), { ...vars, name: nameOf(a.charIds?.[0]), award: a.name ?? awardName(data, a.id), amount: wonText(a.bonus) }, history);
      const row = room?.result?.awards?.[i];
      if (row?.id === a.id) Object.assign(row, { line: a.line, lineTag: 'award' });
    });
  }
  if (ev.type === 'mvpDecided' && room?.result?.mvp) room.result.mvp.line = ev.line ?? null;
  if (ev.type === 'lottoDraw') {
    for (const e of ev.entries ?? []) {
      const won = ev.kuji ? kujiWon(e.prize) : e.prize > 0;
      const amount = ev.kuji ? e.prize?.money ?? 0 : e.prize ?? 0;
      const tag = won ? 'lotto_win' : 'lotto_lose';
      e.lineTag = tag;
      e.line = pickLine(lines, tag, hashSeed(seed, e.charId), { ...vars, name: nameOf(e.charId), amount: amount > 0 ? wonText(amount) : '' }, history);
    }
  }
  return data;
}

// ---------- MC NPCs (Stage 5.6): 호야 & 봄이 ----------
//
// Qualifying events get `mc: [{speaker: 'hoya'|'bomi', line, expression, pose, part?}]` (1 line, or a 2–3 line
// duo dialogue), `mcWeight` (big|medium|minor) and `mcStudio: true` for the full-screen MC cut-in (game start,
// every era transition). Big events always get the MCs (unless the room's `config.mcFrequency` is
// 'off'); medium/minor ones roll a chance and respect a cooldown (`room.mcState.cool` = candidates to skip after
// any appearance) so the MCs never talk over consecutive minor events. Picked with a separate sub-RNG → the
// gameplay stream is untouched and every client sees the same lines.

export const MC_IDS = ['hoya', 'bomi'];
export { MC_FREQUENCIES };
export const MC_EXPRESSIONS = ['neutral', 'joy', 'surprise', 'sad', 'angry', 'proud', 'sleepy'];
export const MC_POSES = ['idle', 'wave', 'clap', 'mic'];

/** Normalize a line-pool entry (string | {t, e?, p?} | {s, t, e?, p?}) into an MC line. */
export function mcEntry(entry, speaker, situation, vars = {}) {
  const e = typeof entry === 'string' ? { t: entry } : entry ?? {};
  const who = e.s ?? speaker;
  const def = situation?.[who] ?? {};
  return {
    speaker: who,
    line: fillLine(e.t ?? '', vars),
    expression: MC_EXPRESSIONS.includes(e.e) ? e.e : def.expression ?? 'neutral',
    pose: MC_POSES.includes(e.p) ? e.p : def.pose ?? 'idle',
  };
}

/**
 * Deterministic MC lines for a situation.
 * @param {{lines, mc}} data  lines.json + mc.json
 * @param {string} key        situation key (lines.mc.<key>)
 * @param {{next, int}} rng
 * @param {{duo?: boolean, speaker?: string, vars?: object}} opts
 */
export function pickMcLines({ lines, mc }, key, rng, { duo = false, speaker = null, vars = {} } = {}) {
  const pool = lines?.mc?.[key];
  const sit = mc?.situations?.[key];
  if (!pool || !sit) return [];
  if (duo && pool.duo?.length) {
    const duos = fillableOf(pool.duo, vars, (d) => d.map(entryText));
    return duos[rng.int(0, duos.length - 1)].map((d) => mcEntry(d, d.s, sit, vars));
  }
  const who = MC_IDS.includes(speaker) ? speaker : sit.lead === 'any' || !MC_IDS.includes(sit.lead) ? MC_IDS[rng.int(0, 1)] : sit.lead;
  const list = fillableOf(pool[who] ?? [], vars, (e) => [entryText(e)]);
  if (!list.length) return [];
  return [mcEntry(list[rng.int(0, list.length - 1)], who, sit, vars)];
}

export function mcFrequencyOf(room) {
  const f = room?.config?.mcFrequency;
  return MC_FREQUENCIES.includes(f) ? f : 'normal';
}

/** Which MC situation an event is (null = MCs stay quiet). Pure; `state` is read, not written. */
export function mcSituationFor(ev, { events, index, room, mc, state, eraName, placeholders = {}, jobs = getJobs(), cards = getCards(), items = getItems(), treasures = getTreasures(), houses = getHouses(), monsters = [], contests = [] }) {
  const chars = room?.characters ?? [];
  const c = ev.charId ? chars.find((x) => x.id === ev.charId) : null;
  const vars = { name: c?.name ?? '', era: '', amount: '', place: '', job: '', rank: '', news: '', target: '', card: '', item: '', holiday: '', partner: '', child: '', house: '', treasure: '', award: '', monster: '', grade: '', contest: '' };
  const nameOf = (id) => chars.find((x) => x.id === id)?.name ?? '';
  if (ev.jobId) vars.job = (ev.jobId === jobs.partTime?.id ? jobs.partTime : jobs.jobs?.find((j) => j.id === ev.jobId))?.name ?? '';
  const big = mc?.bigAmount ?? BIG_GAIN;
  const money = (delta, debt) => {
    vars.amount = wonText(delta);
    if (debt) return 'bankrupt';
    if (delta >= big) return 'bigWin';
    if (delta <= -big) return 'bigLoss';
    return delta > 0 ? 'smallWin' : delta < 0 ? 'smallLoss' : null;
  };
  let key = null;
  let studio = false;
  let promote = false; // a medium situation promoted to big for this event (데카츠요 토벌, 풀뽑기 1급)
  switch (ev.type) {
    case 'gameStarted':
      key = 'gameStart';
      studio = true;
      break;
    case 'turnStarted':
      if (!state.firstSpin && c) key = 'firstSpin';
      break;
    case 'eraTransition':
      // loop maps: the whole table moves on together → the MC studio of the new era (once per era)
      vars.era = ev.eraName ?? eraName(ev.toEraId);
      if (!state.eras.includes(ev.toEraId) && mc?.eraSituations?.[ev.toEraId]) {
        key = mc.eraSituations[ev.toEraId];
        studio = true;
      } else key = 'eraChange';
      break;
    case 'routeChosen':
      key = 'routeChoice';
      break;
    case 'landed': {
      const { list, next } = followersOf(events, index);
      if (next?.type === 'prompt' && next.charId === ev.charId) break; // the prompt takes the stage
      // Placeholder tiles (board.json `placeholders`: heart/job/treasure… before their stage exists) only
      // log a "coming soon" line → never a marriage / job / treasure celebration.
      const tileKey = Object.hasOwn(placeholders ?? {}, ev.tileType) ? null : mc?.tileSituations?.[ev.tileType];
      const o = outcome(list, ev.charId);
      if (tileKey) {
        key = tileKey;
        if (o.delta) vars.amount = wonText(o.delta);
      } else key = money(o.delta, o.debt);
      break;
    }
    case 'moneyChanged':
      if (ev.reason === 'pension') {
        key = 'pension';
        vars.amount = wonText(ev.delta);
      }
      break;
    case 'promptResolved':
      if (ev.kind === 'club') key = 'club';
      if (ev.kind === 'exam') {
        const o = outcome(followersOf(events, index).list, ev.charId);
        key = (ev.result ? ev.result !== 'fail' : o.delta > 0) ? 'examPass' : 'examFail';
      }
      break;
    // Stage 6: only real outcomes (never the job TILE landing itself)
    case 'jobChanged':
      if (ev.reason === 'hire') key = 'job';
      break;
    case 'rankUp':
      key = 'promotion';
      vars.rank = ev.rankName ?? '';
      break;
    case 'hiddenJobUnlocked':
      key = 'hiddenJob';
      break;
    case 'injured':
      key = 'injury';
      break;
    case 'militaryStart':
      key = 'military';
      break;
    case 'newsFlash':
      key = 'news';
      vars.news = ev.title ?? '';
      studio = true;
      break;
    case 'awardsAnnounced':
      key = 'awardNews';
      vars.award = (ev.awards ?? []).map((a) => a.name).join('·');
      studio = true;
      break;
    case 'friendEvent':
      key = 'friendEvent';
      break;
    case 'finished': {
      // final era goal race (조기 은퇴 / 올인 파산 speak through their reversal result instead)
      if (ev.retired) break;
      vars.place = ev.place ?? '';
      if (ev.prize) vars.amount = wonText(ev.prize);
      key = ev.place === 1 ? 'goalFirst' : ev.place === chars.length ? 'goalLast' : 'goal';
      break;
    }
    case 'betResolved': {
      const w = (ev.results ?? []).find((r) => r.won);
      if (w) {
        key = 'betWin';
        vars.name = chars.find((x) => x.id === w.charId)?.name ?? '';
      }
      break;
    }
    case 'gameOver':
      key = 'resultIntro';
      break;
    // Stage 7
    case 'cardUsed':
      if (ev.cardKind === 'sabotage' && !ev.auto) {
        key = 'sabotage';
        vars.target = nameOf(ev.targetId);
        vars.card = (cards?.cards ?? []).find((k) => k.id === ev.cardId)?.name ?? '';
      }
      break;
    case 'cardBlocked':
      key = 'blocked';
      vars.target = nameOf(ev.targetId);
      vars.card = (cards?.cards ?? []).find((k) => k.id === ev.cardId)?.name ?? '';
      break;
    case 'itemBought':
      key = 'shopping';
      vars.item = (items?.items ?? []).find((i) => i.id === ev.itemId)?.name ?? '';
      break;
    case 'holidayStarted':
      key = 'holiday';
      vars.holiday = ev.name ?? '';
      studio = true;
      break;
    case 'lottoDraw': {
      key = 'lotto';
      const best = bestLottoEntry(ev) ?? ev.entries?.[0];
      vars.name = nameOf(best?.charId);
      studio = true;
      break;
    }
    // 세계 설정 (치이카와 모드): 토벌 outcomes (데카츠요 = big) and a passed 풀뽑기 검정 (1급 = big)
    case 'thrillResult':
      if (ev.saved) break; // 건강 부적 caught it: nothing to cheer or cry about
      key = ev.success ? 'thrillWin' : 'thrillLose';
      vars.amount = wonText(ev.amount ?? 0);
      break;
    case 'huntResult':
      key = ev.success ? 'huntWin' : 'huntLose';
      vars.monster = (monsters ?? []).find((m) => m.id === ev.monsterId)?.name ?? '';
      if (ev.amount) vars.amount = wonText(ev.amount);
      if (ev.success && (monsters ?? []).find((m) => m.id === ev.monsterId)?.power >= 4) promote = true;
      break;
    case 'weedResult':
      if (ev.action === 'exam' && ev.success) {
        key = 'weedPass';
        vars.grade = ev.grade ?? '';
        if ((ev.level ?? 0) >= 5) promote = true;
      }
      break;
    case 'gift':
      key = 'gift';
      vars.name = nameOf(ev.fromId);
      vars.target = nameOf(ev.toId);
      break;
    // Stage 8: only real outcomes (never a heart / house TILE landing itself)
    case 'married':
      key = 'marriage';
      vars.partner = ev.spouse?.name ?? '';
      break;
    case 'proposed':
      if (!ev.success) {
        key = 'proposeFail';
        vars.partner = ev.partner?.name ?? '';
      }
      break;
    case 'childBorn':
      key = 'birth';
      vars.child = ev.child?.name ?? '';
      break;
    case 'schoolMeet':
      key = 'schoolMeet';
      break;
    case 'houseBought':
      key = 'house';
      vars.house = houseName({ houses }, ev.houseId);
      break;
    case 'remodelResult':
      key = 'remodel';
      vars.house = houseName({ houses }, ev.houseId);
      break;
    case 'houseValueChanged':
      key = 'market';
      studio = true;
      break;
    // Stage 9: submap outcomes (never the landing itself), treasures, the MVP
    case 'submapResult': {
      const amt = ev.amount ?? 0;
      if (amt) vars.amount = wonText(amt);
      if (ev.submap === 'temple' && ev.result !== 'leave') key = 'temple';
      else if (ev.submap === 'jeju' && ev.result === 'trip') key = 'jeju';
      else if (ev.submap === 'reversal' && !['skip', 'retire'].includes(ev.result)) key = amt > 0 ? 'reversalWin' : 'reversalLose';
      break;
    }
    case 'treasureFound':
      key = 'treasure';
      if (ev.quiet) key = null; // the 보물섬 trip speaks
      vars.treasure = treasureLabel({ treasures }, ev);
      break;
    case 'expeditionStep': // 보물섬: only the deepest find and a lost bag
      if (ev.result === 'lost' || (ev.result === 'found' && ev.step >= 3)) key = 'expedition';
      break;
    case 'treasureWish':
      if (ev.result === 'ok') {
        key = 'treasureWish';
        vars.target = nameOf(ev.targetId);
        vars.treasure = treasureLabel({ treasures }, ev);
      }
      break;
    // 노년 역전: 한방역전섬 대박 / 쪽박 (big), a smaller win, a 노년 대회 win, a big hammer at the 경매
    case 'islandResult':
      if (ev.amount) vars.amount = wonText(Math.abs(ev.amount));
      key = ev.result === 'jackpot' ? 'islandJackpot' : ev.result === 'bust' ? 'islandBust' : ev.result === 'win' ? 'islandWin' : null;
      break;
    case 'contestResult':
      if (ev.place === 1) {
        key = 'contestWin';
        vars.contest = (contests ?? []).find((t) => t.id === ev.themeId)?.name ?? '';
        if (ev.prize) vars.amount = wonText(ev.prize);
      }
      break;
    case 'auctionResult':
      if (!ev.fake && ev.mult >= 2.2 && ev.amount > 0) {
        key = 'auctionBig';
        vars.item = ev.itemId ? (items?.items ?? []).find((i) => i.id === ev.itemId)?.name ?? '' : ev.treasureId ? treasureLabel({ treasures }, ev) : '잡동사니';
        vars.amount = wonText(ev.amount);
      }
      break;
    // 같은 칸에서 만나면 한판: only a decided duel (a draw stays quiet)
    case 'duelResult':
      if (!ev.draw) {
        key = 'duel';
        vars.target = nameOf(ev.targetId);
      }
      break;
    case 'mvpDecided':
      key = 'mvp';
      studio = true;
      break;
    default:
      break;
  }
  if (!key || !mc?.situations?.[key]) return null;
  return { key, weight: promote ? 'big' : mc.situations[key].weight, studio, vars };
}

/**
 * The result show (gameOver): intro duo → 보물 감정 (appraisal) → 특별상 (awards) → winner duo → last place → penalty →
 * MVP 투표 안내 (mvp; only while the vote is open).
 */
function resultMc(ev, data, rng, { room } = {}) {
  const ranking = ev.ranking ?? [];
  const out = [];
  const add = (part, list) => out.push(...list.map((l) => ({ ...l, part })));
  const nameOf = (id) => room?.characters?.find((c) => c.id === id)?.name ?? ranking.find((r) => r.charId === id)?.name ?? '';
  add('intro', pickMcLines(data, 'resultIntro', rng, { duo: true }));
  // Stage 9: the most valuable treasure (or, without real ones, a fake) gets the appraisal comment
  const treasures = [...(ev.treasures ?? [])].sort((a, b) => b.value - a.value);
  const star = treasures.find((t) => !t.fake) ?? treasures[0];
  if (star) {
    const name = treasureLabel(data, star);
    add('appraisal', pickMcLines(data, 'appraisal', rng, { duo: rng.next() < 0.5, vars: { name: nameOf(star.charId), treasure: name, amount: wonText(star.value) } }));
  }
  const award = [...(ev.awards ?? [])].sort((a, b) => b.bonus - a.bonus)[0];
  if (award) add('awards', pickMcLines(data, 'award', rng, { duo: rng.next() < 0.5, vars: { name: nameOf(award.charIds[0]), award: award.name, amount: wonText(award.bonus) } }));
  const first = ranking[0];
  // 노년 역전: a winner who was in the bottom half when the final race started gets the comeback duo
  const comeback = ev.comeback && ev.comeback.charId === first?.charId && data.lines?.mc?.resultComeback ? ev.comeback : null;
  if (first) add('winner', pickMcLines(data, comeback ? 'resultComeback' : 'resultWinner', rng, { duo: true, vars: { name: first.name, amount: wonText(first.total), place: comeback ? String(comeback.from) : '' } }));
  const last = ranking.length > 1 ? ranking.at(-1) : null;
  if (last) {
    add('last', pickMcLines(data, 'resultLast', rng, { vars: { name: last.name } }));
    add('penalty', pickMcLines(data, 'penalty', rng, { speaker: 'bomi', vars: { name: last.name } }));
  }
  if (ev.mvpClosesAt != null) add('mvp', pickMcLines(data, 'mvpVote', rng, { duo: false }));
  return out;
}

/**
 * Attach MC lines to a decorated batch (in place) and advance `room.mcState`.
 * @param {object[]} events
 * @param {{room, data?, seed?, lines?}} opts
 */
export function attachMc(events, { room, data = {}, seed = 0, lines = data.lines ?? getLines() } = {}) {
  const freqKey = mcFrequencyOf(room);
  if (freqKey === 'off' || !room) return events;
  const mc = data.mc ?? getMc();
  const jobs = data.jobs ?? getJobs();
  const freq = mc.frequency?.[freqKey] ?? mc.frequency?.normal ?? { medium: 0.7, minor: 0.3, cooldown: 2, duoChance: 0.35 };
  const src = { lines, mc, treasures: data.treasures ?? getTreasures() };
  const state = room.mcState ?? { cool: 0, eras: room.board?.eras?.[0] ? [room.board.eras[0].id] : [], firstSpin: false };
  room.mcState = state;
  const turnNo = room.turn?.turnNo ?? 0;
  const eraName = (id) => room.board?.eras?.find((e) => e.id === id)?.name ?? data.eras?.eras?.find((e) => e.id === id)?.name ?? id ?? '';
  const placeholders = (data.board ?? getBoardData()).placeholders ?? {};
  events.forEach((ev, index) => {
    const sit = mcSituationFor(ev, { events, index, room, mc, state, eraName, placeholders, jobs, cards: data.cards ?? getCards(), items: data.items ?? getItems(), treasures: data.treasures ?? getTreasures(), houses: data.houses ?? getHouses(), monsters: data.hunts?.monsters ?? [], contests: data.balance?.senior?.contest?.themes ?? [] });
    if (!sit) return;
    const rng = createRng(hashSeed(seed, turnNo, index, ev.type, 'mc'));
    if (sit.weight !== 'big') {
      if (state.cool > 0) {
        state.cool--;
        return;
      }
      const chance = freq[sit.weight] ?? 0;
      if (!(rng.next() < chance)) return;
    }
    const meta = mc.situations[sit.key];
    let list;
    if (ev.type === 'gameOver') list = resultMc(ev, src, rng, { room });
    else {
      const duo = meta.duo === true || (meta.duo === 'chance' && rng.next() < (freq.duoChance ?? 0));
      list = pickMcLines(src, sit.key, rng, { duo, vars: sit.vars });
    }
    if (!list.length) return;
    ev.mc = list;
    ev.mcWeight = sit.weight;
    ev.mcKey = sit.key;
    if (sit.studio) ev.mcStudio = true;
    state.cool = freq.cooldown ?? 0;
    if (ev.type === 'turnStarted') state.firstSpin = true;
    if (ev.type === 'eraTransition' && !state.eras.includes(ev.toEraId)) state.eras.push(ev.toEraId);
    if (ev.type === 'gameOver' && room.result) room.result.mc = list;
  });
  return events;
}
