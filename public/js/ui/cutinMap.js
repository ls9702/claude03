// Pure cut-in mapping helpers (no DOM) — shared by cutin2d.js, avatar2d.js, audio.js and node tests.
//
//   planCutins(events)            → cut-in groups (anchor event + its money/log follow-ups)
//   poseFor(event, info)          → keypose id (idle|wave|jump|cheer|cry|shock)
//   expressionFor(emotion)        → { layer: joy|cry|shock|angry|null, overlay: heart|sweat|tears|null }
//   layerPlan(avail, want)        → which generated image of a layer set to show (job/era costumes, Stage 6)
//   resolveCharacterArt(char, want) → AI art (Stage 5.5-D) > paper-doll layers (Stage 5.5-C) for a character

import { isSeniorPass } from '../shared/seniorPlay.js';
import { FRIEND_ANCHORS, friendTag, friendText, isFriendLone, isFriendQuiet, marketWord } from './friendCutins.js';
import { WISH_ANCHORS, foldWishes, isWishLone, isWishQuiet, landedPlace, wishTag, wishText } from './wishCutins.js';

export const TONES = ['love', 'career', 'treasure', 'good', 'bad', 'holiday', 'result', 'neutral'];
export const POSES = ['idle', 'wave', 'jump', 'cheer', 'cry', 'shock'];
export const EMOTION_GLYPH = { joy: '😆', cry: '😭', angry: '😡', sweat: '😅', love: '😍', shock: '😱' };
export const BIG_WIN = 100; // 만원: jump sprite threshold

/**
 * Emotion → `layer` (expression image of a generated / AI layer set: joy cry shock angry), `part` (paper-doll
 * expression layer, partStack EXPRESSIONS: joy cry shock angry love sweat shy) + procedural overlay.
 */
export function expressionFor(emotion) {
  switch (emotion) {
    case 'joy':
      return { layer: 'joy', part: 'joy', overlay: null };
    case 'cry':
      return { layer: 'cry', part: 'cry', overlay: 'tears' };
    case 'shock':
      return { layer: 'shock', part: 'shock', overlay: null };
    case 'angry':
      return { layer: 'angry', part: 'angry', overlay: null };
    case 'love':
      return { layer: null, part: 'love', overlay: 'heart' };
    case 'sweat':
      return { layer: null, part: 'sweat', overlay: 'sweat' };
    case 'shy':
      return { layer: null, part: 'shy', overlay: null };
    default:
      return { layer: null, part: null, overlay: null };
  }
}

/**
 * Keypose for a character in a cut-in.
 * @param {object} event  anchor event (type, tone, emotion, tileType, place…)
 * @param {{delta?: number}} info  net money change of that character in the group
 */
export function poseFor(event, { delta = 0 } = {}) {
  const t = event?.type;
  const emotion = event?.emotion;
  if (t === 'spun' || t === 'moved' || t === 'turnStarted') return 'wave';
  if (t === 'finished' || t === 'gameOver' || event?.lineTag === 'goal' || event?.lineTag === 'goal_first') return 'cheer';
  if (emotion === 'shock') return 'shock';
  if (emotion === 'cry') return 'cry';
  if (delta > 0 && (event?.tone === 'good' || event?.tone === 'treasure' || emotion === 'joy')) return 'jump';
  // an explicit emotion (joy/sweat/angry/love) shows as expression + overlay on the idle stance
  if (event?.tone === 'bad' && (!emotion || emotion === 'neutral')) return 'cry';
  if (t === 'eraChanged' || t === 'eraTransition') return 'wave';
  if (t === 'routeChosen') return 'cheer';
  return 'idle';
}

/** Big wins get the jump sprite animation. */
export const isBigWin = (event, delta = 0) => delta >= BIG_WIN || (event?.type === 'finished' && event.place === 1);

/**
 * Pick the generated image for a character.
 * Priority: outfit (job/era costume, neutral only) > pose (face baked in) > expression layer > base.
 * @param {{base?, poses?: Record<string,string>, expressions?: Record<string,string>, outfits?: Record<string,string>}} avail
 *   urls of accepted layers for the character base
 * @param {{pose?, emotion?, outfit?}} want
 * @returns {{url: string|null, source: 'outfit'|'pose'|'expression'|'base'|null, pose: string, overlay: string|null}}
 */
export function layerPlan(avail = {}, { pose = 'idle', emotion = null, outfit = null } = {}) {
  const expr = expressionFor(emotion);
  if (outfit && avail.outfits?.[outfit]) return { url: avail.outfits[outfit], source: 'outfit', pose: 'idle', overlay: expr.overlay };
  if (pose && pose !== 'idle' && avail.poses?.[pose]) {
    // pose images carry their own face; the cry pose already has tears
    return { url: avail.poses[pose], source: 'pose', pose, overlay: pose === 'cry' ? null : expr.overlay };
  }
  if (expr.layer && avail.expressions?.[expr.layer]) return { url: avail.expressions[expr.layer], source: 'expression', pose: 'idle', overlay: expr.overlay };
  const idle = avail.poses?.idle ?? avail.base ?? null;
  return { url: idle, source: idle ? 'base' : null, pose: 'idle', overlay: expr.overlay };
}

// ---------- cut-in groups ----------

/** Stage 6 cut-in anchors (always anchors, even from a server that doesn't flag them `cutin`). */
export const STAGE6_ANCHORS = new Set(['jobChanged', 'rankUp', 'hiddenJobUnlocked', 'injured', 'newsFlash', 'militaryStart', 'educationChanged']);

/** Stage 7 cut-in anchors (always anchors): 방어, 쇼핑, 명절, 로또. `cardUsed` is one only for sabotage / 공약. */
export const STAGE7_ANCHORS = new Set(['cardBlocked', 'itemBought', 'holidayStarted', 'holidayResult', 'lottoDraw']);
/** Cards whose use is a cut-in (besides sabotage cards, recognised by their `targetId`). */
export const ANCHOR_CARDS = new Set(['pledge']);
/** Stage 7 events that become their own (banner) group when no anchor covers them. */
export const STAGE7_LONE = new Set(['cardGained', 'cardLost', 'gift', 'tradeResolved', 'cardUsed', 'chanceBuff']);

/** `cardUsed` that is a cut-in anchor: sabotage (has a target) or 공약, or flagged by the server. */
export const isCardAnchor = (e) => e?.type === 'cardUsed' && !e.auto && (e.cardKind === 'sabotage' || !!e.targetId || ANCHOR_CARDS.has(e.cardId));

/**
 * Stage 8 cut-in anchors (always anchors): 새 친구, 같이 놀기, 「같이 살자!」, 집들이 파티, 고교 첫 친구, 반려동물 입양, 집 구매, 부동산 시세;
 * `childGrew` only for 입양 파티 / 펫 경연대회 / 펫 스타 데뷔 (펫 훈련 학교 = a chip). `dated` is an anchor too (minor: a banner for others).
 */
export const STAGE8_ANCHORS = new Set(['met', 'dated', 'proposed', 'married', 'schoolMeet', 'childBorn', 'houseBought', 'houseValueChanged']);
/** childGrew kinds that open a cut-in. */
export const CHILD_GROW_ANCHORS = new Set(['dol', 'exam', 'job']);
/** 펫 훈련 학교: a chip of its owner's own cut-in, a small banner of its own after somebody else's (never a line in the wrong window). */
export const isPetSchool = (e) => e?.type === 'childGrew' && e.kind === 'school';
/**
 * Era entries come one character after the other: somebody else's 펫 훈련 학교, 광고 수입, stat bonus … is no part of this character's 입양 /
 * 입양 파티 / 경연대회 window (it still floats over the board).
 */
const isStray = (a, e) =>
  !!a.charId && !!e.charId && e.charId !== a.charId && (isPetSchool(e) || (['childGrew', 'childBorn'].includes(a.type) && ['allowance', 'statChanged', 'salary', 'chanceBuff'].includes(e.type)));
export const isFamilyAnchor = (e) => STAGE8_ANCHORS.has(e?.type) || (e?.type === 'childGrew' && CHILD_GROW_ANCHORS.has(e.kind));
/**
 * Stage 9 cut-in anchors (always anchors): 서브맵 결과 (경마 / 로또 / 소원 / 수련 / 여행…), 보물 발견. `submapEntered` is never an
 * anchor (the submap prompt cut-in follows it) but a boundary + a board pop.
 */
export const STAGE9_ANCHORS = new Set(['submapResult', 'treasureFound']);
/**
 * 세계 설정 (🐹 치이카와 모드) anchors (always anchors + boundaries): 토벌 결과, 풀뽑기 결과 (검정 / 일하기). Running away from a 토벌
 * (`promptResolved {kind: 'hunt', result: 'run'}`, cutin false) is a lone banner group.
 */
export const WORLD_ANCHORS = new Set(['huntResult', 'weedResult']);
export const isHuntRunEvent = (e) => e?.type === 'promptResolved' && e.kind === 'hunt' && String(e.result ?? '') === 'run';
/**
 * 노년 역전 anchors (always anchors + boundaries): 한방역전섬 (대박 / 쪽박 / 적중 / 꽝 / 조기 은퇴), 노년 대회, 골동품 경매.
 * `seniorItem` (an item's 노년 활용) is a follow-up chip, alone a banner; 「욕심 버리기」 / 구경 (`isSeniorPass`) are lone banners.
 */
export const SENIOR_ANCHORS = new Set(['islandResult', 'contestResult', 'auctionResult']);
const NEVER_ANCHOR = new Set(['prompt', 'submapEntered', 'mvpDecided']);
/** Loop maps: the shared era transition is always an anchor (the batch's per-character eraChanged fold into it). */
export const TRANSITION = 'eraTransition';
const isAnchor = (e) =>
  !!e && !NEVER_ANCHOR.has(e.type) && (e.cutin || e.type === TRANSITION || STAGE6_ANCHORS.has(e.type) || STAGE7_ANCHORS.has(e.type) || STAGE9_ANCHORS.has(e.type) || WORLD_ANCHORS.has(e.type) || SENIOR_ANCHORS.has(e.type) || WISH_ANCHORS.has(e.type) || FRIEND_ANCHORS.has(e.type) || isCardAnchor(e) || isFamilyAnchor(e)) && !(e.type === 'childGrew' && !CHILD_GROW_ANCHORS.has(e.kind)) && !isHuntRunEvent(e) && !isWishQuiet(e) && !isFriendQuiet(e);

/** Follow-ups stop at these (they start their own step / group). */
const BOUNDARY = new Set([
  'turnStarted', 'spun', 'moved', 'landed', 'eraChanged', 'eraTransition', 'routeChosen', 'finished', 'bonusSpin', 'prompt', 'chose',
  'promptResolved', 'gameOver', 'betPlaced', ...STAGE6_ANCHORS, ...STAGE7_ANCHORS, 'tradeOffered', 'tradeResolved',
  ...STAGE8_ANCHORS, ...STAGE9_ANCHORS, 'submapEntered', ...WORLD_ANCHORS, ...SENIOR_ANCHORS, ...WISH_ANCHORS, ...FRIEND_ANCHORS, 'passFirst', 'duelStarted',
]);
/** Stage 8: childGrew dol / exam / job are boundaries (their own cut-in); 입학 is a chip of the anchor before it. */
const isBoundary = (e) => (BOUNDARY.has(e?.type) && !isWishQuiet(e)) || (e?.type === 'childGrew' && CHILD_GROW_ANCHORS.has(e.kind));

const newsOf = (e) => ({ eraId: e.eraId, newsId: e.newsId, title: e.title, text: e.text, tone: e.tone });

/** 「…는 재수 중… 이번 턴은 쉬어요」: the NEXT characters' turns, already passed over when this one ended → the log only, no line of this cut-in. */
const SKIPPED_TURN = /이번 턴은 쉬어요$/;

/**
 * Group an engine batch into cut-ins. Every event with `cutin: true` except `prompt` (prompts are driven
 * by `room.turn.pending`, so a reload can rebuild them) becomes an anchor; its follow-up money/log events
 * (until the next boundary) give the dialogue text and effect chips.
 * Stage 6: statChanged / salary / militaryEnd follow-ups → `stats[]` / `salary[]` / `discharged[]` chips; a militaryEnd
 * with no anchor before it becomes its own group (→ banner). The batch's newsFlash is folded into the era's studio
 * group (`news`, its MC lines appended to `studio`); without a studio group it stays a news cut-in (`news` set when it
 * carries its own studio lines).
 * @returns {{anchor: object, charId: string|null, texts: string[], money: {charId, delta, reason}[], delta: number, involved: string[],
 *   mc: object[]|null, studio: object[]|null, mcEvents: object[], stats: object[], salary: object[], discharged: string[], news?: object}[]}
 */
export function planCutins(events = []) {
  const groups = [];
  const covered = new Set();
  const build = (i, a) => {
    const follow = [];
    for (let j = i + 1; j < events.length && !isBoundary(events[j]); j++) {
      if (isStray(a, events[j])) break;
      follow.push(events[j]);
      covered.add(j);
    }
    const charId = a.charId ?? (a.type === 'gift' || a.type === 'tradeResolved' ? a.fromId ?? null : null);
    const texts = follow.filter((e) => e.type === 'log' && e.text && !SKIPPED_TURN.test(e.text)).map((e) => e.text);
    const money = follow.filter((e) => e.type === 'moneyChanged' && e.delta).map((e) => ({ charId: e.charId, delta: e.delta, reason: e.reason }));
    const delta = money.filter((m) => m.charId === charId).reduce((s, m) => s + m.delta, 0);
    // Stage 6 follow-ups → effect chips: stat changes ("지력 +1"), pay days ("월급 +320만원"), 전역
    const stats = follow.filter((e) => e.type === 'statChanged' && e.delta).map((e) => ({ charId: e.charId, stat: e.stat, delta: e.delta, value: e.value, reason: e.reason }));
    const salary = follow.filter((e) => e.type === 'salary').map((e) => ({ charId: e.charId, jobId: e.jobId, rank: e.rank, amount: e.amount }));
    const discharged = follow.filter((e) => e.type === 'militaryEnd' && e.charId).map((e) => e.charId);
    // Stage 7 follow-ups → chips: cards gained / used (non-anchor), gifts
    // blue / red cards: cardLost (💞 단짝운 소멸 · 🩹 부상 회복 · 🗑️ 버림 · 🏅 공적 사용) → chips too
    const cards = follow
      .filter((e) => e.type === 'cardGained' || e.type === 'cardLost' || (e.type === 'cardUsed' && !isCardAnchor(e)))
      .map((e) => ({ type: e.type, charId: e.charId, cardId: e.cardId, source: e.source ?? null, reason: e.reason ?? null, ...(e.cancelled ? { cancelled: e.cancelled } : null) }));
    // loop maps (ADDENDUM A1): 찬스 광장 buffs gained / expired → chips
    const buffs = follow.filter((e) => e.type === 'chanceBuff').map((e) => ({ charId: e.charId, buff: e.buff ?? null, action: e.action ?? 'gained' }));
    const gifts = follow.filter((e) => e.type === 'gift').map((e) => ({ fromId: e.fromId, toId: e.toId, money: e.money ?? null, cardId: e.cardId ?? null }));
    // 노년 역전: items' 노년 활용 (🚗 위기 탈출 · ♨️ 건강 보너스 · 🎸 버스킹 · 📖 자서전 인세 …) → chips
    const senior = follow.filter((e) => e.type === 'seniorItem').map((e) => ({ charId: e.charId, itemId: e.itemId, use: e.use, amount: e.amount ?? null, saved: e.saved ?? null, healed: !!e.healed }));
    // Stage 8 follow-ups → chips: 펫 광고 수입 (allowance), 집 보상판매 (houseSold), 펫 훈련 학교 (childGrew school), 단짝 생활비 (salary.spouseAmount)
    const family = follow
      .filter((e) => e.type === 'allowance' || e.type === 'houseSold' || e.type === 'childGrew')
      .map((e) => ({ type: e.type, charId: e.charId, childId: e.childId ?? null, kind: e.kind ?? null, stage: e.stage ?? null, amount: e.amount ?? e.price ?? e.value ?? null, houseId: e.houseId ?? null }));
    const homes = follow.filter(isFriendLone); // 집 사건 · 이사 지원권 → chips
    const involved = [];
    const add = (id) => id && !involved.includes(id) && involved.push(id);
    add(charId);
    // sabotage / block: attacker + target on stage (the target second → right side)
    if (a.type === 'cardUsed' || a.type === 'cardBlocked') add(a.targetId);
    if (a.type === 'gift') add(a.toId);
    if (a.type === 'tradeResolved') add(a.toId);
    for (const m of money) add(m.charId);
    if (a.type === 'gameOver') for (const r of (a.ranking ?? []).slice(0, 3)) add(r.charId);
    if (a.type === 'holidayResult') for (const r of a.results ?? []) add(r.charId);
    if (a.type === 'lottoDraw') for (const r of a.entries ?? a.winners ?? []) add(r.charId);
    if (a.type === 'schoolMeet') for (const pr of a.pairs ?? []) add(pr.charId);
    if (a.type === 'married') for (const gf of a.gifts ?? []) add(gf.fromId);
    // Stage 5.6 MCs: a studio anchor (game start / first entry into an era) opens its own MC cut-in (`studio`);
    // the small MC corner of the event cut-in takes the anchor's lines, else the first follow-up's (e.g. pension).
    const mcFollow = follow.find((e) => e.mc?.length);
    const mc = (!a.mcStudio && a.mc?.length ? a.mc : null) ?? mcFollow?.mc ?? null;
    const mcEvents = [a.mc?.length ? a : null, mcFollow ?? null].filter(Boolean);
    const studio = a.mcStudio && a.mc?.length ? a.mc : null;
    const targetId = a.targetId ?? a.toId ?? null;
    return { anchor: a, charId, targetId, texts, money, delta, involved: involved.slice(0, 3), mc, studio, mcEvents, stats, salary, discharged, cards, gifts, family, buffs, senior, homes, _i: i };
  };
  for (let i = 0; i < events.length; i++) {
    const a = events[i];
    if (!isAnchor(a)) continue;
    groups.push(build(i, a));
  }
  // 전역 / Stage 7 card · gift · trade events without an anchor in front of them → their own (banner) group
  events.forEach((e, i) => {
    if (covered.has(i) || isAnchor(e)) return;
    // a 로또 복권 / 쿠지 응모권 spent in a draw (cardLost used) belongs to its lottoDraw → never a lone banner
    if (e?.type === 'cardLost' && e.reason === 'used') return;
    if (e?.type === 'militaryEnd' || STAGE7_LONE.has(e?.type) || isHuntRunEvent(e) || e?.type === 'seniorItem' || isSeniorPass(e) || isWishLone(e) || isFriendLone(e) || isPetSchool(e)) groups.push(build(i, e));
  });
  groups.sort((x, y) => x._i - y._i);
  foldEraEntries(groups, events);
  foldWishes(groups); // 보물 소원 · 보물섬 · 기념품
  // Stage 6 news: fold into the era studio group of the batch (one MC studio cut-in with the 📰 strip)
  const studioGroup = groups.find((g) => g.studio && g.anchor.type !== 'newsFlash');
  for (const g of [...groups]) {
    if (g.anchor.type !== 'newsFlash') continue;
    if (studioGroup) {
      studioGroup.news ??= newsOf(g.anchor);
      if (g.anchor.mc?.length) {
        studioGroup.studio = [...studioGroup.studio, ...g.anchor.mc];
        studioGroup.mcEvents = [...studioGroup.mcEvents, g.anchor];
      }
      groups.splice(groups.indexOf(g), 1);
    } else {
      g.news = newsOf(g.anchor);
      if (g.anchor.mc?.length && !g.studio) g.studio = g.anchor.mc; // its own studio lines (봄이 reads the headline)
    }
  }
  // Stage 9: a 제주 trip that found a treasure is ONE cut-in (the trip carries the treasure panel: `g.treasure`)
  for (const g of [...groups]) {
    if (g.anchor.type !== 'treasureFound' || g.anchor.source !== 'jeju') continue;
    const trip = groups.find((x) => x._i < g._i && x.anchor.type === 'submapResult' && x.anchor.submap === 'jeju' && x.charId === g.charId);
    if (!trip) continue;
    trip.treasure = g.anchor;
    trip.texts = [...trip.texts, ...g.texts];
    trip.money = [...trip.money, ...g.money];
    trip.mcEvents = [...trip.mcEvents, ...g.mcEvents];
    trip.mc ??= g.mc;
    groups.splice(groups.indexOf(g), 1);
  }
  // 세계 설정: the 쿠지 1등 plush (treasureFound {source: 'kuji'}) is part of the kuji draw's show (no second cut-in)
  for (const g of [...groups]) {
    if (g.anchor.type !== 'treasureFound' || g.anchor.source !== 'kuji') continue;
    const draw = groups.find((x) => x._i < g._i && x.anchor.type === 'lottoDraw' && x.anchor.kuji);
    if (!draw) continue;
    draw.treasure = g.anchor;
    draw.texts = [...draw.texts, ...g.texts];
    draw.mcEvents = [...draw.mcEvents, ...g.mcEvents];
    groups.splice(groups.indexOf(g), 1);
  }
  // an answer without a word of its own whose outcome has a cut-in (같이 놀기: promptResolved date + 비용 → dated): ONE cut-in, the outcome's
  for (const g of [...groups]) {
    if (g.anchor.type !== 'promptResolved' || !['date', 'meet', 'propose', 'house'].includes(g.anchor.kind) || g.texts.length) continue;
    const out = groups.find((x) => x._i > g._i && x.charId === g.charId && STAGE8_ANCHORS.has(x.anchor.type));
    if (!out) continue;
    out.money = [...g.money, ...out.money];
    out.delta += g.delta;
    out.stats = [...g.stats, ...out.stats];
    out.cards = [...g.cards, ...out.cards];
    out.involved = [...new Set([...out.involved, ...g.involved])].slice(0, 3);
    out.mcEvents = [...g.mcEvents, ...out.mcEvents];
    out.mc ??= g.mc;
    groups.splice(groups.indexOf(g), 1);
  }
  for (const g of groups) delete g._i;
  return groups;
}

/**
 * Loop maps: ONE shared cut-in per era transition. Every eraChanged group after the batch's eraTransition folds into
 * it (`entrants` = their characters, texts / money / stat / family chips and MC lines merged; the first MC studio wins).
 * The group gets `eraId` / `eraName` (from the entrants' events) for the studio title and the banner.
 */
function foldEraEntries(groups, events = []) {
  const t = groups.find((g) => g.anchor.type === TRANSITION);
  if (!t) return;
  t.entrants = [];
  t.eraId = t.anchor.toEraId ?? t.anchor.eraId ?? null;
  t.eraName = t.anchor.toEraName ?? t.anchor.eraName ?? '';
  // the server's per-character eraChanged (cutin: false) + their follow-ups (pension, statBonus…) → chips of the transition
  const ti = events.indexOf(t.anchor);
  for (let j = ti + 1; ti >= 0 && j < events.length; j++) {
    const e = events[j];
    if (e?.type !== 'eraChanged' || isAnchor(e)) continue;
    if (e.charId && !t.entrants.includes(e.charId)) t.entrants.push(e.charId);
    if (!t.eraName) t.eraName = e.eraName ?? '';
    t.eraId ??= e.eraId ?? e.era ?? null;
    if (e.mc?.length) {
      t.mc ??= e.mc;
      t.mcEvents = [...t.mcEvents, e];
    }
    for (let k = j + 1; k < events.length && !isBoundary(events[k]); k++) {
      const f = events[k];
      if (f.type === 'moneyChanged' && f.delta) t.money.push({ charId: f.charId, delta: f.delta, reason: f.reason });
      else if (f.type === 'statChanged' && f.delta) t.stats.push({ charId: f.charId, stat: f.stat, delta: f.delta, value: f.value, reason: f.reason });
      else if (f.type === 'log' && f.text && !t.texts.includes(f.text) && t.texts.length < 4) t.texts.push(f.text);
    }
  }
  for (const g of [...groups]) {
    if (g === t || g.anchor.type !== 'eraChanged' || g._i < t._i) continue;
    if (g.charId && !t.entrants.includes(g.charId)) t.entrants.push(g.charId);
    if (!t.eraName) t.eraName = g.anchor.eraName ?? '';
    t.eraId ??= g.anchor.era ?? null;
    t.texts = [...t.texts, ...g.texts].filter((x, i, a) => a.indexOf(x) === i);
    t.money = [...t.money, ...g.money];
    t.stats = [...t.stats, ...(g.stats ?? [])];
    t.salary = [...t.salary, ...(g.salary ?? [])];
    t.cards = [...(t.cards ?? []), ...(g.cards ?? [])];
    t.family = [...(t.family ?? []), ...(g.family ?? [])];
    t.mcEvents = [...t.mcEvents, ...(g.mcEvents ?? [])];
    if (!t.studio && g.studio) t.studio = g.studio;
    t.mc ??= g.mc;
    groups.splice(groups.indexOf(g), 1);
  }
  t.involved = [...t.involved, ...t.entrants].filter((id, i, a) => id && a.indexOf(id) === i).slice(0, 3);
}

/** Fallback dialogue text when a group has no log line. */
export function fallbackText(anchor, name = '') {
  const wish = wishText(anchor, name); // 아슬아슬 · 보물 소원 · 보물섬
  if (wish != null) return wish;
  const friend = friendText(anchor, name); // 친구 사건 · 한판 승부 · 리모델링 · 특별상
  if (friend != null) return friend;
  switch (anchor?.type) {
    case 'eraChanged':
      return `${name} — ${anchor.eraName ?? ''} 시대 시작!`;
    case 'eraTransition':
      return `모두 함께 ${anchor.toEraName ?? anchor.eraName ?? '새'} 시대로!${Number(anchor.turns) > 0 ? ` 이번 시대는 ${Number(anchor.turns)}턴이에요.` : anchor.final ? ' 이제 턴 제한 없이 골인까지 경주!' : ''}`;
    case 'routeChosen':
      return `${name}의 새 루트!`;
    case 'finished':
      return anchor.retired === 'early' ? `${name} 조기 은퇴! 🏖️` : anchor.retired === 'late' ? `⏰ 노년 마감 — ${name} ${anchor.place}등으로 은퇴` : anchor.retired === 'bust' ? `${name}, 빈곤 농장으로… 🌾` : `${name} ${anchor.place}등으로 골인!`;
    case 'gameOver':
      return '게임 종료! 결과 발표';
    case 'rankUp':
      return `${name} 승진!${anchor.rankName ? ` 이제 ${anchor.rankName}!` : ''}`;
    case 'jobChanged':
      return `${name}의 새 직업!`;
    case 'hiddenJobUnlocked':
      return `${name}, 숨은 직업의 문이 열렸다!`;
    case 'injured':
      return `${name} 부상…${anchor.turns ? ` ${anchor.turns}턴 동안 쉬어야 해요.` : ''}`;
    case 'militaryStart':
      return `${name} 입대! 충성!${anchor.turns ? ` (${anchor.turns}턴 복무)` : ''}`;
    case 'militaryEnd':
      return `${name} 전역! 수고했어요.`;
    case 'educationChanged':
      return `${name} 졸업 축하해요! 🎓`;
    case 'newsFlash':
      return anchor.title ?? '뉴스 속보';
    case 'cardUsed':
      return anchor.targetId ? `${name}의 뒤통수 카드 발동!` : `${name} 카드 사용!`;
    case 'cardBlocked':
      return '뒤통수를 막아 냈다!';
    case 'itemBought':
      return `${name} 쇼핑 성공!`;
    case 'holidayStarted':
      return anchor.kind === 'chuseok' ? '추석 대잔치가 열렸어요! 🌕' : anchor.kind === 'seol' ? '설날 대잔치가 열렸어요! 🧧' : '명절 대잔치가 열렸어요!';
    case 'holidayResult':
      return '명절 정산 결과!';
    case 'lottoDraw':
      return anchor.kuji ? '쿠지 뽑기! 상자 속에서 한 장씩!' : '전국 로또 추첨!';
    case 'cardGained':
      return `${name} 카드 획득!`;
    case 'cardLost':
      return anchor.reason === 'healed' ? `${name}의 부상이 나았어요!` : anchor.reason === 'married' ? `${name}의 단짝운 카드가 할 일을 다 했어요` : anchor.reason === 'merit' ? `${name}, 공적 카드로 승진!` : anchor.reason === 'used' ? `${name}, 추첨에 응모했어요` : `${name}의 카드가 사라졌어요`;
    case 'gift':
      return `${name}의 선물!`;
    case 'tradeResolved':
      return anchor.status === 'accepted' ? '거래 성사!' : '거래 불발…';
    case 'chanceBuff':
      return anchor.action === 'expired' ? `${name}의 ${anchor.buff?.name ?? '찬스'} 버프가 끝났어요` : `${name}에게 ${anchor.buff?.icon ?? '🎪'} ${anchor.buff?.name ?? '찬스'} 버프!`;
    // Stage 8
    case 'met':
      return `${name}에게 새 친구가 생겼어요! 💘`;
    case 'dated':
      return `${name}, 단짝 후보와 같이 놀아요 💑`;
    case 'proposed':
      return anchor.success ? `「같이 살자!」 ${name}의 제안 대성공! 🏡` : `「같이 살자!」… ${name}, 아직은 이르대요 💔`;
    case 'married':
      return `${name} 단짝과 함께 살아요! 🎉 집들이 파티!`;
    case 'schoolMeet':
      return '고등학교에서 첫 친구를 만났어요! 🏫💘';
    case 'childBorn':
      return `${name}네 집에 반려동물이 왔어요! 🐣`;
    case 'childGrew':
      return anchor.kind === 'dol' ? '입양 파티 날! 🎂' : anchor.kind === 'exam' ? '펫 경연대회 결과 발표! 🏆' : anchor.kind === 'job' ? '반려동물이 펫 스타로 데뷔했어요! ⭐' : anchor.kind === 'school' ? '펫 훈련 학교 입학! 🎒' : `${name}네 반려동물이 자랐어요!`;
    case 'houseBought':
      return Number(anchor.tradeIn) > 0 ? `${name} 집 갈아타기 성공! 🏠` : `${name} 내 집 마련 성공! 🏠`;
    case 'houseValueChanged': {
      const m = Number(anchor.mult) || 1;
      return marketWord(m) === '그대로' ? '집값이 그대로예요 🏠' : m >= 1 ? `집값이 ${Math.round((m - 1) * 100)}% 올랐어요! 📈` : `집값이 ${Math.round((1 - m) * 100)}% 내렸어요… 📉`;
    }
    // Stage 9
    case 'treasureFound':
      return `${name} 보물 발견! 💎 감정은 게임이 끝나면…`;
    case 'submapResult':
      return submapResultText(anchor, name);
    // 세계 설정 (🐹 치이카와 모드)
    case 'huntResult':
      return anchor.text || (anchor.success ? `${name}, 요괴 토벌 성공! ⚔️` : `${name}, 요괴에게 졌어요… 💥`);
    case 'weedResult':
      return anchor.action === 'exam' ? (anchor.success ? `${name}, 풀뽑기 ${anchor.grade ?? ''} 검정 합격! 📝` : `${name}, 풀뽑기 검정 불합격… 다음엔 꼭!`) : `${name}, 풀을 쏙쏙 뽑았어요! 🌿`;
    // 노년 역전
    case 'islandResult':
      return anchor.result === 'jackpot'
        ? `${name}, 한방역전섬 대박!!! ${anchor.roll} 적중 💥`
        : anchor.result === 'bust'
          ? `${name}, 쪽박… 전 재산을 잃고 빈곤 농장으로 🌾`
          : anchor.result === 'retire'
            ? `${name} 조기 은퇴! 여유로운 노후 🏖️`
            : anchor.win
              ? `${name}, 한 방 적중! 🎯`
              : `${name}, 숫자가 빗나갔어요… 💸`;
    case 'contestResult':
      return anchor.place === 1 ? `${name}, 노년 대회 우승! 🏆` : anchor.place === 2 ? `${name}, 노년 대회 입상! 🥈` : `${name}, 예선 탈락… 다음엔 꼭!`;
    case 'auctionResult':
      return anchor.fake ? `${name}의 보물… 가짜였어요! 💥` : `${name}의 물건이 낙찰됐어요! 🔨 ×${anchor.mult}`;
    case 'seniorItem':
      return `${name}, 젊을 때 사 둔 아이템 덕을 봤어요! 👴`;
    case 'promptResolved':
      if (isHuntRunEvent(anchor)) return `${name}, 요괴에게서 후다닥 도망쳤어요! 🏃`;
      if (anchor.kind === 'island') return `${name}, 욕심을 버리고 한방역전섬을 지나갔어요 🍵`;
      if (anchor.kind === 'contest') return `${name}, 노년 대회를 구경했어요 👀`;
      if (anchor.kind === 'auction') return `${name}, 경매장을 구경만 했어요 🚶`;
      return anchor?.line ?? '';
    default:
      return anchor?.line ?? '';
  }
}

/** Tag chip text for the illustration window ("💕 단짝·반려 · 하트 칸"). */
export function tagLabel(anchor, { tones = {}, tileTypes = {}, routes = {} } = {}) {
  const tone = tones[anchor?.tone] ?? tones.neutral ?? { icon: '', label: '' };
  const wish = wishTag(anchor, { tileTypes });
  const friend = friendTag(anchor);
  if (friend) return friend; // 친구 사건 · 한판 승부 · 리모델링 · 특별상
  if (wish) return wish; // 별 · 하트 · 운없음 칸, 아슬아슬, 보물 소원, 보물섬: their own name
  let place = '';
  if (anchor?.type === 'landed') place = landedPlace(anchor, tileTypes);
  else if (anchor?.type === 'eraChanged') place = `${anchor.eraName ?? ''} 시대`;
  else if (anchor?.type === 'eraTransition') return `🗺️ ${anchor.toEraName ?? anchor.eraName ?? '새'} 시대 개막`;
  else if (anchor?.type === 'routeChosen') place = `${routes[anchor.route]?.name ?? anchor.route} 루트`;
  else if (anchor?.type === 'finished') place = '골인';
  else if ((anchor?.type === 'gameOver' || anchor?.type === 'result') && anchor?.tone !== 'result') place = '결과 발표';
  else if (anchor?.type === 'prompt') return promptTag(anchor, tone);
  else if (isHuntRunEvent(anchor)) return '🏃 토벌 · 도망';
  else if (isSeniorPass(anchor)) return { island: '🍵 한방역전섬 · 지나가기', contest: '👀 노년 대회 · 구경', auction: '🚶 경매 · 구경' }[anchor.kind];
  else if (anchor?.type === 'promptResolved') place = { hunt: '토벌', weed: '풀뽑기 검정소', exam: '수능 결과', groupGift: '생일 파티', habit: '습관', jobTile: '직업 칸', career: '진로', military: '군 복무', shop: '상점', holiday: '명절', meet: '새 친구', date: '같이 놀기', propose: '「같이 살자!」', house: '부동산', hometown: '고향 시골집', temple: '사찰', jeju: '제주도', reversal: '인생역전', passTile: '찬스 광장' }[anchor.kind] ?? '결과';
  else if (STAGE6_TAGS[anchor?.type]) return STAGE6_TAGS[anchor.type](anchor);
  else if (STAGE7_TAGS[anchor?.type]) return STAGE7_TAGS[anchor.type](anchor);
  else if (STAGE8_TAGS[anchor?.type]) return STAGE8_TAGS[anchor.type](anchor);
  else if (STAGE9_TAGS[anchor?.type]) return STAGE9_TAGS[anchor.type](anchor);
  else if (WORLD_TAGS[anchor?.type]) return WORLD_TAGS[anchor.type](anchor);
  else if (SENIOR_TAGS[anchor?.type]) return SENIOR_TAGS[anchor.type](anchor);
  // the tone label repeats the route name for routes ("💕 단짝·반려 · 단짝·반려 루트") → keep just the place
  if (place && tone.label && place.startsWith(tone.label)) return `${tone.icon ?? ''} ${place}`.trim();
  return `${tone.icon ?? ''} ${tone.label ?? ''}${place ? ` · ${place}` : ''}`.trim();
}

/** Stage 6 anchors: own tag (the tone label would repeat / contradict it). */
const STAGE6_TAGS = {
  jobChanged: (a) =>
    a.reason === 'parttime' ? '🧾 알바 시작' : a.reason === 'hidden' ? '🌟 숨은 직업 전직' : a.reason === 'change' || (a.fromJobId && a.fromJobId !== 'parttime') ? '💼 전직' : '💼 취업',
  rankUp: () => '🎉 승진',
  hiddenJobUnlocked: () => '🌟 숨은 직업 해금',
  injured: () => '🤕 부상',
  newsFlash: () => '📰 뉴스 속보',
  militaryStart: () => '🪖 입대',
  militaryEnd: () => '🪖 전역',
  educationChanged: () => '🎓 졸업',
};

/** Stage 7 anchors / lone groups: own tag. */
const STAGE7_TAGS = {
  cardUsed: (a) => (a.cardId === 'pledge' ? '🗳️ 후원금 카드' : a.targetId ? '💢 뒤통수 카드' : '🃏 카드 사용'),
  cardBlocked: () => '🛡️ 방어 성공',
  itemBought: () => '🛍️ 쇼핑',
  holidayStarted: (a) => (a.kind === 'chuseok' ? '🌕 추석 대잔치' : a.kind === 'seol' ? '🧧 설날 대잔치' : '🎉 명절 대잔치'),
  holidayResult: (a) => (a.kind === 'chuseok' ? '🌕 추석 정산' : a.kind === 'seol' ? '🧧 설날 정산' : '🎴 명절 정산'),
  lottoDraw: (a) => (a?.kuji ? '🎟️ 쿠지 뽑기' : '🎱 전국 로또'),
  cardGained: () => '🃏 카드 획득',
  cardLost: (a) => (a.reason === 'healed' ? '🩹 부상 회복' : a.reason === 'married' ? '💞 카드 소멸' : a.reason === 'merit' ? '🏅 공적 사용' : a.reason === 'used' ? '🎟️ 응모권 사용' : '🗑️ 카드 버림'),
  gift: () => '🎁 선물',
  tradeResolved: (a) => (a.status === 'accepted' ? '🤝 거래 성사' : '🤝 거래 불발'),
  chanceBuff: (a) => `${a.buff?.icon ?? '🎪'} 찬스 버프${a.action === 'expired' ? ' 종료' : ''}`,
};

/** Stage 8 anchors: own tag. */
const STAGE8_TAGS = {
  met: () => '💘 새 친구',
  dated: () => '💑 같이 놀기',
  proposed: (a) => (a.success ? '🏡 「같이 살자!」 성공' : '💔 「같이 살자!」 실패'),
  married: () => '🎉 집들이 파티',
  schoolMeet: () => '🏫 고교 첫 친구',
  childBorn: () => '🐣 반려동물 입양',
  childGrew: (a) => ({ dol: '🎂 입양 파티', school: '🎒 펫 훈련 학교', exam: '🏆 펫 경연대회', job: '⭐ 펫 스타 데뷔' })[a.kind] ?? '🐾 반려동물 성장',
  houseBought: (a) => (Number(a.tradeIn) > 0 ? '🏠 집 갈아타기' : '🏠 내 집 마련'),
  houseValueChanged: (a) => `${(Number(a.mult) || 1) >= 1 ? '📈' : '📉'} 집값 ${marketWord(a.mult)}`,
};

/** Stage 9 anchors: own tag. */
const SUBMAP_TAG = { hometown: '🏡 고향 시골집', temple: '🛕 사찰', jeju: '🌴 제주도', reversal: '🎰 인생역전', casino: '🎰 인생역전' };
const STAGE9_TAGS = {
  submapResult: (a) => {
    const kind = String(a.optionId ?? '').split(':')[0];
    const base = SUBMAP_TAG[a.submap] ?? '🗺️ 서브맵';
    const what = { horse: '경마', lotto: '로또', wish: '소원', train: '수련', rest: '휴식', visit: '효도', trip: '여행', allIn: '전 재산 올인', retire: '조기 은퇴' }[kind];
    return what ? `${base} · ${what}` : base;
  },
  treasureFound: () => '💎 보물 발견',
};

/** 세계 설정 (🐹 치이카와 모드) anchors: own tag. */
const WORLD_TAGS = {
  huntResult: (a) => `⚔️ 토벌 · ${a.success ? '성공' : '실패'}`,
  weedResult: (a) => (a.action === 'exam' ? `🌿 풀뽑기 검정 · ${a.success ? '합격' : '불합격'}` : '🌿 풀뽑기 일하기'),
};

/** 노년 역전 anchors / lone groups: own tag. */
const SENIOR_TAGS = {
  islandResult: (a) => `🏝️ 한방역전섬 · ${{ jackpot: '대박!', win: '적중', lose: '꽝', bust: '쪽박', retire: '조기 은퇴' }[a.result] ?? '결과'}`,
  contestResult: (a) => `🏆 노년 대회 · ${a.place === 1 ? '우승' : a.place === 2 ? '입상' : '탈락'}`,
  auctionResult: (a) => (a.fake ? '🔨 경매 · 가짜!' : `🔨 경매 · 낙찰 ×${a.mult}`),
  seniorItem: () => '👴 노년 활용',
};

/** Dialogue fallback of a submap result (the server's log line wins). */
function submapResultText(a, name) {
  const kind = String(a.optionId ?? '').split(':')[0];
  const amt = Number(a.amount);
  const r = String(a.result ?? '').toLowerCase();
  const ok = ['win', 'won', 'success', 'jackpot', 'bigwin', 'hit', 'granted', 'unlock', 'unlocked', 'allinwin'].includes(r) || (r === '' && amt > 0);
  switch (kind) {
    case 'horse':
      return ok ? `${name}의 말이 1등! 인생역전 대성공 🏆` : `${name}의 말이 뒤처졌다… 💸`;
    case 'lotto':
      return ok ? `${name} 로또 당첨! 🎱` : `${name}의 로또는 꽝… 🎱`;
    case 'wish':
      return ok ? `${name}의 소원이 하늘에 닿았다! ✨` : `${name}의 소원… 다음 기회에 🙏`;
    case 'train':
      return `${name} 사찰에서 수련 완료! 🧘`;
    case 'rest':
      return `${name} 고향에서 푹 쉬었어요 😴`;
    case 'visit':
      return `${name} 부모님께 효도했어요 👵`;
    case 'trip':
      return `${name} 제주도 여행! 🌴`;
    case 'allIn':
      return ok ? `${name} 전 재산 올인 대성공! 🎯💥` : `${name}, 올인 실패… 빈곤 농장으로 🌾`;
    case 'retire':
      return `${name} 조기 은퇴! 여유로운 노후 🏖️`;
    default:
      return `${name}의 ${SUBMAP_TAG[a.submap]?.slice(3) ?? '서브맵'} 결과!`;
  }
}

/** Prompt tag = its title only (the tone label would repeat / contradict it: "💼 일·커리어 · 📝 수능 날"). */
function promptTag(anchor, tone) {
  const title = String(anchor?.title ?? '선택').trim();
  if (anchor?.kind === 'routeChoice' && !/^\p{Extended_Pictographic}/u.test(title)) return `🔀 ${title}`;
  return /^\p{Extended_Pictographic}/u.test(title) ? title : `${tone?.icon ?? '❓'} ${title}`.trim();
}

/** Spectators' cut-ins auto-advance; the owner gets longer; prompts never (deadline handles them). */
export function autoAdvanceMs({ owner = false, prompt = false, reduced = false } = {}) {
  if (prompt) return 0;
  return owner ? 7000 : reduced ? 3000 : 4000;
}

/** Sound effect for an engine event (tones.json `sfx` map; null = silent). */
export function sfxForEvent(e, sfx = {}) {
  if (!e) return null;
  switch (e.type) {
    case 'moneyChanged':
      return e.delta > 0 ? sfx.moneyGain ?? 'coin' : e.delta < 0 ? sfx.moneyLoss ?? 'thud' : null;
    case 'betResolved':
      return (e.results ?? []).some((r) => r.won) ? sfx.betWin ?? 'coin' : sfx.betLose ?? 'thud';
    case 'log':
    case 'turnStarted':
    case 'chose':
    case 'betPlaced':
    case 'gameStarted':
      return null;
    default:
      return sfx[e.type] ?? null;
  }
}

// ---------- character art source (Stage 5.5-C) ----------

/** Part expression layers of the paper-doll compositor (mirrors shared/partStack.js EXPRESSIONS). */
export const PART_EXPRESSIONS = ['joy', 'cry', 'shock', 'angry', 'love', 'sweat', 'shy'];
/** Expression files of a character's AI art (Stage 5.5-D). */
export const AI_EXPRESSIONS = ['joy', 'cry', 'shock', 'angry'];

/**
 * Which picture shows a character in a cut-in / portrait. Priority: AI art (`character.art.status === 'ready'`)
 * > paper-doll layers (composed in the browser; the caller falls back to the SVG portrait when they're missing).
 * AI art: the pose file for a non-idle pose (its face is baked in), else the expression file when an expression
 * is asked for, else the idle pose / base. Paper-doll layers only have the neutral standing pose: the pose is
 * played as procedural motion (`motion`) and the expression becomes the part expression layer.
 * @param {{avatar?: object, art?: {status?: string, files?: {base?, poses?: object, expressions?: object}}}} character
 * @param {{pose?: string, expression?: string|null, portrait?: boolean}} want  `portrait` → AI base (bust) first
 * @returns {{source: 'ai'|'layers', url: string|null, kind: 'pose'|'expression'|'base'|'layers', pose: string,
 *            expression: string|null, motion: string}}
 */
export function resolveCharacterArt(character, { pose = 'idle', expression = null, portrait = false } = {}) {
  const motion = POSES.includes(pose) ? pose : 'idle';
  const art = character?.art;
  const files = art?.status === 'ready' && art.files && typeof art.files === 'object' ? art.files : null;
  if (files) {
    const str = (v) => (typeof v === 'string' && v ? v : null);
    const base = str(files.base);
    const idle = str(files.poses?.idle);
    if (portrait) {
      const url = base ?? idle;
      if (url) return { source: 'ai', url, kind: base ? 'base' : 'pose', pose: 'idle', expression: null, motion: 'idle' };
    } else {
      const poseUrl = motion !== 'idle' ? str(files.poses?.[motion]) : null;
      if (poseUrl) return { source: 'ai', url: poseUrl, kind: 'pose', pose: motion, expression: null, motion };
      const exprUrl = AI_EXPRESSIONS.includes(expression) ? str(files.expressions?.[expression]) : null;
      if (exprUrl) return { source: 'ai', url: exprUrl, kind: 'expression', pose: 'idle', expression, motion };
      const url = idle ?? base;
      if (url) return { source: 'ai', url, kind: idle ? 'pose' : 'base', pose: 'idle', expression: null, motion };
    }
  }
  const expr = PART_EXPRESSIONS.includes(expression) ? expression : null;
  return { source: 'layers', url: null, kind: 'layers', pose: 'idle', expression: portrait ? null : expr, motion: portrait ? 'idle' : motion };
}

// ---------- scenes (Stage 7: scene fallbacks) ----------
/**
 * Picture of a cut-in scene: the scene's own generated bg (tones.json `scenes[scene].bg`, else `findAsset({kind:'bg', scene})`); while it
 * is not there yet, the stand-in of `SCENE_STAND_INS`, else the `sceneFallbacks` chain (stage→wedding-hall, shop→office, …), up to 4 hops.
 * `url: null` = no picture fits → the window shows the tone pattern (we never draw scenes ourselves; a delivered bg shows up on its own).
 * @param {string} scene
 * @param {{presentation?: object, assetUrl?: (id) => string|null, findBg?: (scene) => string|null}} ctx
 * @returns {{scene: string, url: string|null, via: string[]}} `scene` = whose picture it is
 */
export function resolveSceneBg(scene, { presentation = {}, assetUrl = () => null, findBg = () => null } = {}) {
  if (!scene || scene === 'none') return { scene: scene ?? 'none', url: null, via: [] };
  const scenes = presentation?.scenes ?? {};
  const fb = presentation?.sceneFallbacks && typeof presentation.sceneFallbacks === 'object' ? presentation.sceneFallbacks : DEFAULT_SCENE_FALLBACKS;
  const via = [];
  for (let s = scene; s && !via.includes(s) && via.length < 5; s = s in SCENE_STAND_INS ? SCENE_STAND_INS[s] : fb[s]) {
    via.push(s);
    const bgId = scenes[s]?.bg;
    const url = (bgId && assetUrl(bgId)) || findBg(s) || null;
    if (url) return { scene: s, url, via };
  }
  return { scene, url: null, via };
}
/**
 * Better stand-ins than the generic chain (a horse race in an office, 설날 in a wedding hall …) while a scene has no picture of its own;
 * null = the tone pattern.
 */
export const SCENE_STAND_INS = Object.freeze({ house: 'park', jeju: 'park', farm: 'park', casino: 'stadium', island: 'stage', workshop: null, sento: null, bookstore: null, holiday: null });
/** Contract default of tones.json `sceneFallbacks` (used when the server doesn't send it). */
export const DEFAULT_SCENE_FALLBACKS = Object.freeze({
  stage: 'wedding-hall', stadium: 'mountain-trail', gym: 'mountain-trail', army: 'mountain-trail', space: 'mountain-trail',
  campus: 'school', kitchen: 'office', police: 'office', shop: 'office', lab: 'hospital', holiday: 'wedding-hall',
  // Stage 9 submaps
  hometown: 'mountain-trail', temple: 'mountain-trail', jeju: 'mountain-trail', casino: 'studio',
  // 세계 설정 (치이카와 모드 scenes)
  'weed-field': 'park', 'hunt-forest': 'mountain-trail', 'ramen-shop': 'kitchen', workshop: 'office', sento: 'house', bookstore: 'office', cafe: 'kitchen', kuji: 'shop',
  park: 'mountain-trail', house: 'office',
  // 노년 역전 (한방역전섬 · 빈곤 농장 · 경매장)
  island: 'jeju', farm: 'hometown', auction: 'shop',
});
