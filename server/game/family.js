// Stage 8 — friends & family (partners.json), CH-1 theme 「친구·동거」: 고교 첫 친구, heart tiles (새 친구 / 같이 놀기 /
// 「같이 살자!」 제안 / 가족 나들이), 🎉 집들이 파티 (집들이 선물), 단짝 생활비, 🐣 반려동물 입양, 펫 성장 (🎂 입양 파티 →
// 🎒 펫 훈련 학교 → 🏆 펫 경연대회 → ⭐ 펫 스타 데뷔) and 펫 광고 수입. Event types / field names keep the Stage 8 names
// (met, dated, proposed, married, spouse, children, childBorn, childGrew, allowance) for code stability. Pure helpers over
// a tx; every random draw comes from tx.rng (seeded). Nobody has a gender: partners are NPC friends (npcs.json), children
// are pets (pets.json).
//
// character.love = {candidates: [partnerSpec], partner: partnerSpec|null, affection (친밀도), dates}
//   partnerSpec = {id, name, trait, stars, species, avatar: {npc: species, props}}  (candidates = the open prompt's, else [])
// character.spouse (단짝) = partnerSpec + {salary, marriedTurn} | null
// character.children (반려동물) = [{id, name, species, trait, talent: genius|normal, stage: baby|kid|teen|adult, bornTurn,
//   avatar: {pet: species}, growth (0..4 steps done), turns (parent spins since the last step)}] (max partners.children.max)
// room.nextPartnerSeq / room.nextChildSeq (ids `pt<n>` / `ch<n>`), room.schoolMeetDone
import { getNpcs, getPets } from '../data/index.js';
import { STAT_KEYS, addLog, addStats, changeMoney, charById, emit, josa, round5, statText, won } from './effects.js';
import { effectsFor } from './news.js';
import { bankGain, paceValue } from './flow.js';
import { unit } from './board.js';
import { openPrompt, registerPrompts } from './prompts.js';
import { sanitizeNpcLook, sanitizePetLook } from './avatar.js';
import { affectionBonus, dropHeldCards, popularEffect } from './cards.js';
import { freePetSlots, giveMovingVoucher } from './houses.js'; // 반려동물 자리 / 이사 지원권 (call-time use only: import cycle)

export const TRAITS = ['int', 'str', 'charm', 'luck'];
export const CHILD_STAGES = ['baby', 'kid', 'teen', 'adult'];
/** Growth steps in order; the stage a child has after each step. */
export const GROWTH_STEPS = [
  { kind: 'dol', stage: 'kid' },
  { kind: 'school', stage: 'teen' },
  { kind: 'exam', stage: 'teen' },
  { kind: 'job', stage: 'adult' },
];
/** childGrew kinds that get a full cut-in (school = a cost chip). */
export const CUTIN_GROWTH = ['dol', 'exam', 'job'];

const cfgOf = (data) => data.partners ?? {};
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
/** 💖 왕하트 (heart tile grade 2) settings. */
const kingOf = (data) => cfgOf(data).heartKing ?? {};
const KING = '💖 왕하트! ';
const scaleOf = (data, era) => cfgOf(data).costs?.scale?.[era] ?? 1;

/** A fresh family record (Stage 8 character fields). */
export function initFamily() {
  return { love: { candidates: [], partner: null, affection: 0, dates: 0 }, spouse: null, children: [], house: null, houseSwaps: 0, movingVoucher: null };
}

/** Fill Stage 8 fields on characters of games saved before Stage 8. */
export function ensureFamily(c) {
  c.love ??= { candidates: [], partner: null, affection: 0, dates: 0 };
  c.love.candidates ??= [];
  c.love.partner ??= null;
  c.love.affection ??= 0;
  c.love.dates ??= 0;
  c.spouse ??= null;
  c.children ??= [];
  c.house ??= null;
  c.houseSwaps ??= 0;
  return c;
}

/** Fill Stage 8 room fields (an older save that already reached 고등학생 never gets a late 고교 첫 친구). */
export function ensureRoomFamily(room) {
  room.nextPartnerSeq ??= 0;
  room.nextChildSeq ??= 0;
  room.schoolMeetDone ??= (room.erasOpened ?? []).includes('high') || room.characters.some((c) => ['young', 'middle_age', 'senior'].includes(c.era));
  room.housingMarket ??= null;
  return room;
}

/** The character's best stats (ties → several). */
export function topStats(c) {
  const s = c?.stats ?? {};
  const best = Math.max(...STAT_KEYS.map((k) => s[k] ?? 0));
  return STAT_KEYS.filter((k) => (s[k] ?? 0) === best);
}

/** 찰떡궁합: the partner's trait is one of the character's best stats. */
export const traitMatch = (c, trait) => !!trait && topStats(c).includes(trait);

export const traitName = (data, t) => cfgOf(data).traits?.[t]?.name ?? t;
export const traitIcon = (data, t) => cfgOf(data).traits?.[t]?.icon ?? '💗';
export const starsText = (n) => '★'.repeat(Math.max(1, n ?? 1));

/**
 * An affection (친밀도) gain: + 단짝운◎'s `affectionBonus` while the card is held, capped at `affection.max`. `set` = a new
 * relationship's starting affection (meet + match) — the bonus applies to it too. @returns the new affection
 */
export function gainAffection(tx, c, gain, { set = false } = {}) {
  const aff = cfgOf(tx.data).affection ?? {};
  const bonus = gain > 0 ? affectionBonus(tx.data, c) : 0;
  c.love.affection = Math.max(0, Math.min(aff.max ?? 100, (set ? 0 : c.love.affection ?? 0) + gain + bonus));
  return c.love.affection;
}

/**
 * 인기 폭발◎ (blue card) on new candidates: one of them always 찰떡궁합 (the character's best stat as its trait) and
 * each non-school candidate gets ★+1 with `starChance` (≤ the top grade). No card → the list is returned as is; a 왕하트
 * (`king`) guarantees the 찰떡궁합 without the card.
 */
function popularize(tx, c, people, { school = false, king = false } = {}) {
  const card = popularEffect(tx.data, c);
  const eff = king ? { ...card, match: true } : card;
  if (!eff || !people.length) return people;
  const top = Math.max(...Object.keys(cfgOf(tx.data).stars ?? { 4: 1 }).map(Number));
  if (!school && eff.starChance) for (const p of people) if (p.stars < top && tx.rng.next() < eff.starChance) p.stars += 1;
  if (eff.match && !people.some((p) => traitMatch(c, p.trait))) {
    const p = people[0];
    p.trait = topStats(c)[0];
    // keep the look in step with the new trait (a trait prop is swapped, never added — no RNG draw)
    if (Object.keys(p.avatar?.props ?? {}).length) p.avatar = sanitizeNpcLook({ npc: p.species, props: npcsOf(tx.data).traitProps?.[p.trait] ?? {} }, tx.data);
  }
  return people;
}

/** 단짝 생활비 per payday (the spouse's ★ salary × the job era multiplier). */
export function spouseSalary(tx, c) {
  if (!c?.spouse) return 0;
  const base = cfgOf(tx.data).stars?.[c.spouse.stars]?.salary ?? c.spouse.salary ?? 0;
  return round5(base * (tx.data.balance.jobs?.salaryEraMult?.[c.era] ?? 1) * effectsFor(tx, c).salaryMult);
}

// ---------- people (단짝 후보 = NPC friends / 반려동물 = pets) ----------

function usedNames(room) {
  const out = new Set();
  for (const c of room.characters) {
    out.add(c.name);
    for (const p of c.love?.candidates ?? []) out.add(p.name);
    if (c.love?.partner) out.add(c.love.partner.name);
    if (c.spouse) out.add(c.spouse.name);
    for (const k of c.children ?? []) out.add(k.name);
  }
  return out;
}

const npcsOf = (data) => data.npcs ?? getNpcs();
const petsOf = (data) => data.pets ?? getPets();

/** A free name from a pool (`npcs.json` / `pets.json` `names`), else any of them. */
function pickName(tx, pool, taken) {
  const list = pool?.length ? pool : ['콩이'];
  const free = list.filter((n) => !taken.has(n));
  const name = tx.rng.pick(free.length ? free : list);
  taken.add(name);
  return name;
}

/** Species name (npcs.json / pets.json) for texts. */
export const npcSpeciesName = (data, id) => npcsOf(data).species?.find((s) => s.id === id)?.name ?? '';
export const petSpeciesName = (data, id) => petsOf(data).species?.find((s) => s.id === id)?.name ?? '';

/** A seeded NPC friend look `{npc, props}`: the trait's prop (npcs.json `traitProps`) with `traitPropChance`. */
export function npcLook(tx, species, trait) {
  const cfg = npcsOf(tx.data);
  const props = trait && tx.rng.next() < (cfg.traitPropChance ?? 0.5) ? cfg.traitProps?.[trait] ?? {} : {};
  return sanitizeNpcLook({ npc: species, props }, tx.data);
}

function weightedStars(tx, min = 1) {
  const stars = cfgOf(tx.data).stars ?? { 1: { weight: 1 } };
  const list = Object.entries(stars).map(([id, s]) => ({ id, weight: s.weight ?? 1 }));
  const ok = list.filter((s) => Number(s.id) >= min);
  return Number(tx.rng.weighted(ok.length ? ok : list).id);
}

/** A new 단짝 후보 for `c`: an NPC friend (seeded species, gender-free name, weighted trait / stars; `stars` fixes the grade, `minStars` = a lower bound). */
export function makePartner(tx, c, { stars = null, minStars = 1, taken = usedNames(tx.room) } = {}) {
  const room = tx.room;
  const cfg = cfgOf(tx.data);
  const species = tx.rng.pick(npcsOf(tx.data).species).id;
  const trait = tx.rng.weighted(TRAITS.map((id) => ({ id, weight: cfg.traits?.[id]?.weight ?? 1 }))).id;
  const grade = stars ?? weightedStars(tx, minStars);
  room.nextPartnerSeq = (room.nextPartnerSeq ?? 0) + 1;
  return {
    id: `pt${room.nextPartnerSeq}`,
    name: pickName(tx, npcsOf(tx.data).names, taken),
    trait,
    stars: grade,
    species,
    avatar: npcLook(tx, species, trait),
  };
}

/** Public copy of a partner / spouse / child (no internal counters). */
export const personSpec = (p) => (p ? structuredClone(p) : null);

// ---------- 고교 첫 친구 (legacy 전원 만남 + the loop-map recap) ----------

/**
 * The first character entering `high`: every unfinished character without a partner / spouse gets one ★1 partner
 * (affection = meet, +matchBonus on 찰떡궁합). Emits ONE `schoolMeet {pairs: [{charId, partner}]}` (no prompt).
 */
export function schoolMeet(tx, eraId) {
  const room = tx.room;
  if (room.schoolMeetDone || eraId !== 'high') return null;
  room.schoolMeetDone = true;
  const aff = cfgOf(tx.data).affection ?? {};
  const taken = usedNames(room);
  const pairs = [];
  for (const id of room.turn.order) {
    const c = charById(room, id);
    if (!c || c.finished) continue;
    ensureFamily(c);
    if (c.love.partner || c.spouse) continue;
    const partner = makePartner(tx, c, { stars: 1, taken });
    c.love.partner = partner;
    gainAffection(tx, c, (aff.meet ?? 25) + (traitMatch(c, partner.trait) ? aff.matchBonus ?? 0 : 0), { set: true });
    pairs.push({ charId: c.id, partner: personSpec(partner) });
  }
  if (!pairs.length) return null;
  const ev = emit(tx, 'schoolMeet', { eraId, pairs, tone: 'love', emotion: 'love' });
  const names = pairs.map((p) => `${charById(room, p.charId).name}♥${p.partner.name}`).join(' · ');
  addLog(tx, `🏫 고교 첫 친구! 모두에게 단짝 후보가 생겼다 (${names})`, { tone: 'love' });
  return ev;
}

/**
 * Loop maps: 고교 첫 만남 is a choice — each character's first high-school turn opens a `meet` prompt with two ★1
 * classmates (`schoolMeetDue` / `openSchoolMeet`). Once every character had theirs (or when high school ends), ONE
 * `schoolMeet {eraId, pairs, summary: true}` recap event lists the couples (`room.schoolMeetPairs`).
 */
export const schoolMeetDue = (tx, c) => c.era === 'high' && !c.schoolMet && !c.finished;

export function openSchoolMeet(tx, c) {
  ensureFamily(c);
  c.schoolMet = true;
  if (c.love.partner || c.spouse) {
    schoolMeetSummary(tx);
    return false;
  }
  openPrompt(tx, 'meet', c, { school: true });
  return true;
}

/** The 고교 첫 친구 recap (once): when every character had its meeting, or `force` (high school is over). */
export function schoolMeetSummary(tx, { force = false } = {}) {
  const room = tx.room;
  if (room.schoolMeetDone) return null;
  if (!force && !room.characters.every((x) => x.schoolMet || x.finished)) return null;
  room.schoolMeetDone = true;
  const pairs = (room.schoolMeetPairs ?? []).map((p) => ({ ...p, partner: personSpec(p.partner) }));
  if (!pairs.length) return null;
  const ev = emit(tx, 'schoolMeet', { eraId: 'high', pairs, summary: true, tone: 'love', emotion: 'love' });
  const names = pairs.map((p) => `${charById(room, p.charId)?.name}♥${p.partner.name}`).join(' · ');
  addLog(tx, `🏫 고교 첫 친구 결산! 새 단짝 후보 탄생 (${names})`, { tone: 'love' });
  return ev;
}

// ---------- heart tiles ----------

const inEra = (list, era) => !list || list.includes(era);

/**
 * Heart tile: no partner → 새 친구 prompt; partner → 같이 놀기 prompt, or the 「같이 살자!」 proposal at `proposeAt`
 * (job eras); living together → 반려동물 입양 roll (birth eras, < max pets) else a family outing (money / stats, 친밀도 +).
 * `king` = 💖 왕하트 (tile grade 2): the bigger version of each (partners.json `heartKing`).
 * @returns true when a prompt opened
 */
export function resolveHeartTile(tx, c, { king = false } = {}) {
  ensureFamily(c);
  const cfg = cfgOf(tx.data);
  const aff = cfg.affection ?? {};
  if (c.spouse) {
    if (king) addLog(tx, `${KING}${josa(c.name, '과/와')} ${c.spouse.name}, 오늘은 특별한 날!`, { tone: 'love', charId: c.id, emotion: 'love' });
    // 왕하트 without a free pet place goes straight to the big outing (no 이사 지원권)
    const born = !king ? tryBirth(tx, c) : freePetSlots(tx.data, c) > 0 ? tryBirth(tx, c, { mult: kingOf(tx.data).birth ?? 1.5 }) : null;
    if (!born) familyOuting(tx, c, { king });
    return false;
  }
  if (!c.love.partner) {
    if (!inEra(cfg.meetEras, c.era)) {
      if (king) return friendshipGift(tx, c);
      addLog(tx, `💗 ${c.name}: 아직은 친구들이랑 노는 게 더 좋아!`, { tone: 'love', charId: c.id, emotion: 'joy' });
      return false;
    }
    openPrompt(tx, 'meet', c, { king });
    return true;
  }
  if (c.love.affection >= (aff.proposeAt ?? 50) && inEra(cfg.propose?.eras, c.era)) {
    openPrompt(tx, 'propose', c, { king });
    return true;
  }
  openPrompt(tx, 'date', c, { king });
  return true;
}

/** 왕하트 before the friend eras: 🎁 우정 선물 (a stat point + half a money unit). @returns false (no prompt) */
function friendshipGift(tx, c) {
  const g = kingOf(tx.data).gift ?? { stats: { charm: 1 }, unit: 0.5 };
  const amount = bankGain(tx, c, (g.unit ?? 0) * unit(tx.data, c.era));
  if (amount) changeMoney(tx, c, amount, 'heartGift', { tone: 'love', emotion: 'love' });
  const changes = addStats(tx, c, g.stats, 'heartGift');
  const parts = [amount ? `+${won(amount)}` : '', changes.length ? statText(tx.data, changes) : ''].filter(Boolean).join(', ');
  addLog(tx, `${KING}친구들이 ${c.name}에게 우정 선물을 줬다${parts ? ` (${parts})` : ''}`, { tone: 'love', charId: c.id, emotion: 'love' });
  return false;
}

/**
 * 친구 소개: a single character choosing the 단짝·반려 route meets a new friend at once (no prompt — prompts stay on
 * heart / house tiles). Weighted trait / ★ like a heart-tile meeting. Emits `met {charId, partner, affection, match, blindDate: true}`.
 * @returns the partner or null
 */
export function blindDate(tx, c) {
  ensureFamily(c);
  if (c.love.partner || c.spouse || c.finished) return null;
  const aff = cfgOf(tx.data).affection ?? {};
  const [partner] = popularize(tx, c, [makePartner(tx, c)]);
  const match = traitMatch(c, partner.trait);
  c.love.partner = partner;
  gainAffection(tx, c, (aff.meet ?? 25) + (match ? aff.matchBonus ?? 0 : 0), { set: true });
  c.love.dates = 0;
  emit(tx, 'met', { charId: c.id, partner: personSpec(partner), affection: c.love.affection, match, blindDate: true, tone: 'love', emotion: 'love' });
  addLog(tx, `💘 단짝·반려 루트에 들어선 ${c.name}, 친구 소개로 ${josa(partner.name, '과/와')} 친구가 됐다! (${traitName(tx.data, partner.trait)} ${npcSpeciesName(tx.data, partner.species)} ${starsText(partner.stars)})${match ? ' 찰떡궁합!' : ''}`, { tone: 'love', charId: c.id, emotion: 'love' });
  return partner;
}

/**
 * 단짝·반려 루트 선택: a single character meets a new friend at once (친구 소개), one with a 단짝 후보 gets
 * `affection.loveRoute` (the pair commits to the love route). @returns the partner or null
 */
export function loveRouteChosen(tx, c) {
  ensureFamily(c);
  if (c.spouse || c.finished) return null;
  if (!c.love.partner) return blindDate(tx, c);
  const aff = cfgOf(tx.data).affection ?? {};
  if (aff.loveRoute) {
    gainAffection(tx, c, aff.loveRoute);
    addLog(tx, `💕 ${josa(c.name, '과/와')} ${c.love.partner.name}, 단짝·반려 루트에서 우정이 깊어진다 (친밀도 ${c.love.affection})`, { tone: 'love', charId: c.id, emotion: 'love' });
  }
  return c.love.partner;
}

/**
 * Turn epilogue (growth.lifeStep): a pair whose 친밀도 reached `proposeAt` in a propose era gets ONE 「같이 살자!」
 * prompt per era (`love.askedEra`), even without a heart tile. @returns true when a prompt opened
 */
export function proposeStep(tx, c) {
  if (!c || c.finished) return false;
  ensureFamily(c);
  const cfg = cfgOf(tx.data);
  if (!c.love.partner || c.spouse || c.love.askedEra === c.era) return false;
  if ((c.love.affection ?? 0) < (cfg.affection?.proposeAt ?? 50) || !inEra(cfg.propose?.eras, c.era)) return false;
  openPrompt(tx, 'propose', c);
  return true;
}

/** 「같이 살자!」 제안 성공 확률 (`king` = asked on a 왕하트: +heartKing.propose). */
export function proposeChance(c, data, { king = false } = {}) {
  const cfg = cfgOf(data);
  const p = cfg.propose ?? {};
  const aff = cfg.affection ?? {};
  const partner = c.love?.partner;
  let x = (p.base ?? 0.4) + ((c.love?.affection ?? 0) - (aff.proposeAt ?? 50)) * (p.perAffection ?? 0);
  x += (p.charm ?? 0) * (c.stats?.charm ?? 0) + (p.luck ?? 0) * (c.stats?.luck ?? 0);
  if (partner && traitMatch(c, partner.trait)) x += p.match ?? 0;
  x = clamp(x, p.min ?? 0.05, p.max ?? 0.95);
  return king ? Math.max(x, Math.min(kingOf(data).proposeMax ?? 0.95, x + (kingOf(data).propose ?? 0.15))) : x;
}

/** 반려동물 입양 확률 of a character living with a 단짝 (0 outside birth eras / at max pets). */
export function birthChance(c, data) {
  const cfg = cfgOf(data);
  const b = cfg.birth ?? {};
  if (!c?.spouse || !inEra(b.eras, c.era) || (c.children?.length ?? 0) >= (cfg.children?.max ?? 4)) return 0;
  const x = (b.base ?? 0.3) + (c.love?.affection ?? 0) * (b.perAffection ?? 0) - (c.children?.length ?? 0) * (b.perChild ?? 0);
  return clamp(x, 0, b.max ?? 0.85);
}

/** 단짝 동거 (🎉 집들이 파티): spouse + 집들이 선물 from every other character (era-scaled, capped at their cash) − party cost. */
function marry(tx, c) {
  const room = tx.room;
  const cfg = cfgOf(tx.data);
  const scale = scaleOf(tx.data, c.era);
  const partner = c.love.partner;
  const salary = cfg.stars?.[partner.stars]?.salary ?? 0;
  c.spouse = { ...partner, salary, marriedTurn: room.turn?.turnNo ?? 0 };
  c.love.partner = null;
  c.love.candidates = [];
  dropHeldCards(tx, c, 'married'); // 단짝운◎ / 인기 폭발◎ did their job
  const per = round5((cfg.costs?.weddingGift ?? 20) * scale);
  const gifts = [];
  for (const o of room.characters) {
    if (o.id === c.id) continue;
    const amount = Math.min(per, Math.max(0, o.money ?? 0));
    if (amount > 0) gifts.push({ fromId: o.id, amount });
  }
  const total = gifts.reduce((s, g) => s + g.amount, 0);
  const cost = round5((cfg.costs?.wedding ?? 0) * scale);
  emit(tx, 'married', { charId: c.id, spouse: personSpec(c.spouse), gifts, total, cost, tone: 'love', emotion: 'love' });
  addLog(tx, `🎉 ${josa(c.name, '과/와')} ${c.spouse.name}의 집들이 파티! 오늘부터 단짝 동거 시작 · 집들이 선물 ${won(total)}${cost ? ` · 파티 비용 ${won(cost)}` : ''}`, { tone: 'love', charId: c.id, emotion: 'love' });
  for (const g of gifts) {
    const giver = charById(room, g.fromId);
    changeMoney(tx, giver, -g.amount, 'weddingGift', { to: c.id, tone: 'love', emotion: 'love' });
    changeMoney(tx, c, g.amount, 'weddingGift', { from: giver.id, tone: 'love', emotion: 'love' });
  }
  if (cost) changeMoney(tx, c, -Math.min(cost, Math.max(0, c.money)), 'wedding', { tone: 'love', emotion: 'sweat' });
}

/**
 * 입양 roll of a character living with a 단짝 (heart tile, era entry; `mult` = 왕하트 ×1.5, at most 95 %).
 * @returns the pet, an 이사 지원권 (no free place at home) or null
 */
export function tryBirth(tx, c, { mult = 1 } = {}) {
  const p = mult === 1 ? birthChance(c, tx.data) : Math.min(0.95, birthChance(c, tx.data) * mult);
  if (!(p > 0) || !(tx.rng.next() < p)) return null;
  return adopt(tx, c);
}

/** A successful 입양 roll: a pet when a place is free (houses.js `petSlots`), else an 이사 지원권 (one at a time). */
function adopt(tx, c) {
  return freePetSlots(tx.data, c) > 0 ? bearChild(tx, c) : giveMovingVoucher(tx, c);
}

/** A new pet for `c` (species / talent / trait / name seeded), already in its list. */
function newPet(tx, c) {
  const room = tx.room;
  const kc = cfgOf(tx.data).children ?? {};
  const spouse = c.spouse;
  const g = kc.genius ?? {};
  const match = spouse ? traitMatch(c, spouse.trait) : false;
  const geniusP = clamp((g.base ?? 0.15) + (match ? g.match ?? 0 : 0) + (g.luck ?? 0) * (c.stats?.luck ?? 0), 0, 0.95);
  const talent = tx.rng.next() < geniusP ? 'genius' : 'normal';
  const trait = spouse && tx.rng.next() < 0.5 ? spouse.trait : tx.rng.pick(topStats(c));
  const species = tx.rng.pick(petsOf(tx.data).species).id;
  room.nextChildSeq = (room.nextChildSeq ?? 0) + 1;
  const child = {
    id: `ch${room.nextChildSeq}`,
    name: pickName(tx, petsOf(tx.data).names, usedNames(room)),
    species,
    trait,
    talent,
    stage: 'baby',
    bornTurn: room.turn?.turnNo ?? 0,
    avatar: sanitizePetLook({ pet: species }, tx.data),
    growth: 0,
    turns: 0,
  };
  c.children.push(child);
  return child;
}

/**
 * 🐣 반려동물 입양. Emits `childBorn {charId, child, spouse, twin?}` + 입양 비용 / 입양 지원금 (once). With two free places a
 * second pet comes along now and then (houses.json `twins`). @returns the (first) pet or null (at the maximum)
 */
export function bearChild(tx, c) {
  const cfg = cfgOf(tx.data);
  if ((c.children?.length ?? 0) >= (cfg.children?.max ?? 4)) return null;
  const child = newPet(tx, c);
  const twin = freePetSlots(tx.data, c) > 0 && c.children.length < (cfg.children?.max ?? 4) && tx.rng.next() < (tx.data.houses?.twins ?? 0) ? newPet(tx, c) : null;
  emit(tx, 'childBorn', { charId: c.id, child: personSpec(child), ...(twin ? { twin: personSpec(twin) } : {}), spouse: personSpec(c.spouse), tone: 'love', emotion: 'joy' });
  const genius = [child, twin].some((x) => x?.talent === 'genius') ? ' 눈빛이 예사롭지 않다… 천재 펫?!' : '';
  addLog(
    tx,
    twin
      ? `🐣🐣 ${c.name}네 집에 ${petSpeciesName(tx.data, child.species)} ${josa(child.name, '과/와')} ${petSpeciesName(tx.data, twin.species)} ${josa(twin.name, '이/가')} 한꺼번에 입양됐다!${genius}`
      : `🐣 ${c.name}네 집에 ${petSpeciesName(tx.data, child.species)} ${josa(child.name, '이/가')} 입양됐다!${genius}`,
    { tone: 'love', charId: c.id, emotion: 'joy' },
  );
  const cost = round5((cfg.costs?.birth ?? 0) * scaleOf(tx.data, c.era));
  if (cost) changeMoney(tx, c, -Math.min(cost, Math.max(0, c.money)), 'birth', { tone: 'love', emotion: 'sweat' });
  const bonus = effectsFor(tx, c).birthBonus ?? 0;
  if (bonus > 0) {
    changeMoney(tx, c, bonus, 'birthBonus', { tone: 'good', emotion: 'joy' });
    addLog(tx, `🐾 반려동물 입양 지원금 ${won(bonus)} 지급!`, { tone: 'good', charId: c.id, emotion: 'joy' });
  }
  return child;
}

/** 가족 나들이; `king` (왕하트): money and stats × heartKing.outing, never a cost. */
function familyOuting(tx, c, { king = false } = {}) {
  const cfg = cfgOf(tx.data);
  const list = cfg.outings ?? [];
  const aff = cfg.affection ?? {};
  gainAffection(tx, c, aff.familyGain ?? 0);
  if (!list.length) return;
  const o = tx.rng.pick(list);
  const [lo, hi] = o.money ?? [0, 0];
  let delta = round5(tx.rng.int(lo, hi) * scaleOf(tx.data, c.era));
  const mult = king ? kingOf(tx.data).outing ?? 2 : 1;
  if (delta < 0) delta = king ? 0 : -Math.min(-delta, Math.max(0, c.money));
  else delta = round5(delta * mult);
  const text = o.text.replaceAll('{name}', c.name);
  addLog(tx, `${text}${delta ? ` (${delta > 0 ? '+' : ''}${won(delta)})` : ''}`, { tone: 'love', charId: c.id, emotion: 'love' });
  if (delta) changeMoney(tx, c, delta, 'family', { tone: delta > 0 ? 'good' : 'love', emotion: 'love', outing: o.id });
  if (o.stats) addStats(tx, c, king ? Object.fromEntries(Object.entries(o.stats).map(([k, v]) => [k, v > 0 ? v * mult : 0])) : o.stats, 'family');
}

// ---------- pets (children): growth + 펫 광고 수입 (allowance) ----------

/** One growth step of a pet (🎂 입양 파티 → 🎒 펫 훈련 학교 → 🏆 펫 경연대회 → ⭐ 펫 스타 데뷔). Emits `childGrew`. */
function growChild(tx, c, child) {
  const room = tx.room;
  const kc = cfgOf(tx.data).children ?? {};
  const step = GROWTH_STEPS[child.growth ?? 0];
  if (!step) return null;
  child.growth = (child.growth ?? 0) + 1;
  child.turns = 0;
  child.stage = step.stage;
  const scale = scaleOf(tx.data, c.era);
  const base = { charId: c.id, childId: child.id, stage: child.stage, kind: step.kind };
  if (step.kind === 'dol') {
    const per = round5((kc.dolGift ?? 10) * scale);
    const gifts = [];
    for (const o of room.characters) {
      if (o.id === c.id) continue;
      const amount = Math.min(per, Math.max(0, o.money ?? 0));
      if (amount > 0) gifts.push({ fromId: o.id, amount });
    }
    const total = gifts.reduce((s, g) => s + g.amount, 0);
    emit(tx, 'childGrew', { ...base, amount: total, gifts, child: personSpec(child), tone: 'love', emotion: 'joy' });
    addLog(tx, `🎂 ${child.name}의 입양 파티! 장기자랑은… ${tx.rng.pick(['공 굴리기', '빙글빙글 돌기', '하이파이브', '두 발로 서기', '노래 부르기'])}! (파티 선물 ${won(total)})`, { tone: 'love', charId: c.id, emotion: 'joy' });
    for (const g of gifts) {
      const giver = charById(room, g.fromId);
      changeMoney(tx, giver, -g.amount, 'dolGift', { to: c.id, tone: 'love', emotion: 'love' });
      changeMoney(tx, c, g.amount, 'dolGift', { from: giver.id, tone: 'love', emotion: 'joy' });
    }
  } else if (step.kind === 'school') {
    const cost = round5((kc.schoolCost ?? 40) * scale);
    emit(tx, 'childGrew', { ...base, amount: -cost, child: personSpec(child), tone: 'neutral', emotion: 'sweat' });
    addLog(tx, `🎒 ${child.name}, 펫 훈련 학교 입학! 수업료가 만만치 않다 (−${won(cost)})`, { tone: 'info', charId: c.id, emotion: 'sweat' });
    changeMoney(tx, c, -cost, 'school', { tone: 'bad', emotion: 'sweat' });
  } else if (step.kind === 'exam') {
    const eg = kc.examGift ?? {};
    const result = child.talent === 'genius' ? 'elite' : tx.rng.next() < (eg.collegeChance ?? 0.5) ? 'college' : 'fail';
    const amount = result === 'elite' ? round5((eg.genius ?? 100) * scale) : result === 'college' ? round5((eg.college ?? 30) * scale) : 0;
    emit(tx, 'childGrew', { ...base, amount, result, child: personSpec(child), tone: result === 'fail' ? 'neutral' : 'good', emotion: result === 'fail' ? 'sweat' : 'joy' });
    const text = { elite: `🏆 ${child.name}, 펫 경연대회 우승! 상금 ${won(amount)}`, college: `🥈 ${child.name}, 펫 경연대회 입상! 상금 ${won(amount)}`, fail: `🐾 ${child.name}, 펫 경연대회는 탈락… 그래도 세상에서 제일 귀여워!` }[result];
    addLog(tx, text, { tone: result === 'fail' ? 'info' : 'good', charId: c.id, emotion: result === 'fail' ? 'sweat' : 'joy' });
    if (amount) changeMoney(tx, c, amount, 'childExam', { tone: 'good', emotion: 'joy' });
  } else {
    const amount = allowanceAmount(tx, c, child);
    emit(tx, 'childGrew', { ...base, amount, child: personSpec(child), tone: 'good', emotion: 'joy' });
    addLog(tx, `⭐ ${child.name} 펫 스타 데뷔! 이제 월급날마다 펫 광고 수입 ${won(amount)}이 들어온대`, { tone: 'good', charId: c.id, emotion: 'joy' });
  }
  return child;
}

/**
 * A character entered a new era: star pets pay 펫 광고 수입 (`allowance`), every pet grows one step, a pair's 친밀도
 * deepens (`affection.eraGain`), and a character living with a 단짝 rolls for an adoption (birth eras).
 */
export function growChildrenOnEra(tx, c) {
  ensureFamily(c);
  const cfg = cfgOf(tx.data);
  if (cfg.children?.allowanceOnEra !== false) payAllowances(tx, c);
  for (const child of c.children ?? []) growChild(tx, c, child);
  const aff = cfg.affection ?? {};
  if (c.love.partner && !c.spouse && aff.eraGain) gainAffection(tx, c, aff.eraGain);
  if (c.spouse) tryBirth(tx, c);
}

/**
 * Per owner spin: count up; a pet grows after `growTurns` spins without a step. A character living with a 단짝 also
 * rolls `birthChance × birth.perSpin` for an adoption.
 */
export function growChildrenOnSpin(tx, c) {
  ensureFamily(c);
  const cfg = cfgOf(tx.data);
  const every = paceValue(tx.room, tx.data, 'growTurns', cfg.children?.growTurns ?? 2); // 빠른 인생: pets grow twice as fast
  for (const child of c.children ?? []) {
    if ((child.growth ?? 0) >= GROWTH_STEPS.length) continue;
    child.turns = (child.turns ?? 0) + 1;
    if (child.turns >= every) growChild(tx, c, child);
  }
  const per = (cfg.birth?.perSpin ?? 0) * paceValue(tx.room, tx.data, 'birthPerSpinMult', 1);
  if (c.spouse && per > 0) {
    const p = birthChance(c, tx.data) * per;
    if (p > 0 && tx.rng.next() < p) adopt(tx, c);
  }
}

/** 펫 광고 수입 of a star pet per payday: allowance × talent × spouse ★ allowanceMult × job-era multiplier. */
export function allowanceAmount(tx, c, child) {
  const cfg = cfgOf(tx.data);
  const kc = cfg.children ?? {};
  const talent = kc.talentMult?.[child.talent] ?? 1;
  const stars = cfg.stars?.[c.spouse?.stars]?.allowanceMult ?? 1;
  const era = tx.data.balance.jobs?.salaryEraMult?.[c.era] ?? 1;
  return round5((kc.allowance ?? 30) * talent * stars * era);
}

/** Payday: every star pet earns 펫 광고 수입 → `allowance {charId, childId, amount}` + moneyChanged. */
export function payAllowances(tx, c) {
  let total = 0;
  for (const child of c.children ?? []) {
    if ((child.growth ?? 0) < GROWTH_STEPS.length) continue;
    const amount = allowanceAmount(tx, c, child);
    if (!amount) continue;
    emit(tx, 'allowance', { charId: c.id, childId: child.id, amount, tone: 'good', emotion: 'joy' });
    changeMoney(tx, c, amount, 'allowance', { childId: child.id, tone: 'good', emotion: 'joy' });
    addLog(tx, `💌 ${child.name}의 펫 광고 수입 +${won(amount)}`, { tone: 'good', charId: c.id, emotion: 'joy' });
    total += amount;
  }
  return total;
}

// ---------- prompts ----------

/** The outings of a 같이 놀기 prompt; `king` (왕하트): all free, 친밀도 × heartKing.dateGain. */
function dateOptions(tx, c, { king = false } = {}) {
  const cfg = cfgOf(tx.data);
  const partner = c.love.partner;
  const scale = scaleOf(tx.data, c.era);
  const bonus = cfg.affection?.matchBonus ?? 0;
  // blue cards: 단짝운◎ (+affectionBonus on every gain) and 인기 폭발◎ (+dateGain) — shown in the option's gain
  const cardBonus = affectionBonus(tx.data, c) + (popularEffect(tx.data, c)?.dateGain ?? 0);
  return (cfg.dates ?? []).map((d) => {
    const cost = d.cost && !king ? round5(d.cost * scale) : 0;
    const match = !!d.trait && d.trait === partner.trait;
    const gain = Math.round(((d.gain ?? 0) + (match ? bonus : 0) + cardBonus) * (king ? kingOf(tx.data).dateGain ?? 2 : 1));
    const opt = {
      id: `date:${d.id}`,
      dateId: d.id,
      label: `${d.icon} ${d.name}`,
      icon: d.icon,
      trait: d.trait ?? null,
      cost,
      price: cost,
      gain,
      match,
      ...(king ? { king: true } : {}),
      desc: `친밀도 +${gain}${match ? ` (${partner.name} 취향 저격!)` : ''}${king ? ' · 왕하트! 무료 · 친밀도 2배' : cost ? ` · ${won(cost)}` : ' · 무료'}`,
    };
    if (cost > (c.money ?? 0)) Object.assign(opt, { disabled: true, desc: `${opt.desc} · 돈이 부족해요` });
    return opt;
  });
}

registerPrompts({
  /** 💘 새 친구 (heart tile, no partner): 2 단짝 후보 (weighted trait / ★, NPC species; 왕하트: 3, ★2+, one 찰떡궁합) or pass. */
  meet: {
    resultCutin: 'auto',
    build(tx, c, { school = false, king = false } = {}) {
      const cfg = cfgOf(tx.data);
      const taken = usedNames(tx.room);
      // 🏫 고교 첫 친구 (loop maps: the first high-school turn): two ★1 classmates
      const stars = school ? 1 : null;
      const k = king ? kingOf(tx.data) : null;
      const people = Array.from({ length: k?.candidates ?? 2 }, () => makePartner(tx, c, { taken, stars, minStars: k?.minStars ?? 1 }));
      const candidates = popularize(tx, c, people, { school, king });
      c.love.candidates = candidates.map(personSpec);
      const bonus = cfg.affection?.matchBonus ?? 0;
      const options = candidates.map((p) => {
        const match = traitMatch(c, p.trait);
        const salary = cfg.stars?.[p.stars]?.salary ?? 0;
        return {
          id: `meet:${p.id}`,
          partnerId: p.id,
          label: `${traitIcon(tx.data, p.trait)} ${p.name} ${starsText(p.stars)}`,
          icon: '💘',
          trait: p.trait,
          stars: p.stars,
          salary,
          match,
          partner: personSpec(p),
          desc: `${traitName(tx.data, p.trait)} ${npcSpeciesName(tx.data, p.species)} · 단짝 생활비 ${won(salary)}${match ? ` · 찰떡궁합! 친밀도 +${bonus}` : ''}`,
        };
      });
      const best = [...options].sort((a, b) => Number(b.match) - Number(a.match) || b.stars - a.stars)[0];
      options.push({ id: 'pass', label: '🙅 다음 기회에', icon: '🙅', desc: '이번 친구들과는 인사만 하고 지나가요' });
      return {
        forCharacterIds: [c.id],
        title: school ? '🏫 고교 첫 친구' : king ? `${KING}새 친구` : '💘 새 친구',
        text: school
          ? `고등학생이 된 ${josa(c.name, '이/가')} 새 친구 둘을 만났다! 누구와 친해져 볼까?`
          : king
            ? `${josa(c.name, '이/가')} 멋진 친구 셋을 한꺼번에 만났다! 친밀도 +${k.affection ?? 10}부터 시작해요. 누구와 단짝이 되어 볼까?`
            : `${josa(c.name, '이/가')} 새 친구 둘을 만났다! 누구와 단짝이 되어 볼까?`,
        options,
        defaultOptionId: best.id,
        context: { candidates: candidates.map(personSpec), ...(school ? { school: true } : {}), ...(king ? { king: true } : {}) },
      };
    },
    resolve(tx, p) {
      const c = charById(tx.room, p.charId);
      const aff = cfgOf(tx.data).affection ?? {};
      const answer = p.answers[c.id];
      const partner = (p.context?.candidates ?? []).find((x) => `meet:${x.id}` === answer);
      c.love.candidates = [];
      const school = !!p.context?.school;
      if (!partner || c.love.partner || c.spouse) {
        addLog(tx, `🙅 ${josa(c.name, '은/는')} 이번 인연은 그냥 보내기로 했다`, { tone: 'info', charId: c.id, emotion: 'neutral' });
        if (school) schoolMeetSummary(tx);
        return { result: 'pass', ...(school ? { school: true } : {}) };
      }
      const match = traitMatch(c, partner.trait);
      const king = !!p.context?.king;
      c.love.partner = personSpec(partner);
      gainAffection(tx, c, (aff.meet ?? 25) + (match ? aff.matchBonus ?? 0 : 0) + (king ? kingOf(tx.data).affection ?? 10 : 0), { set: true });
      c.love.dates = 0;
      emit(tx, 'met', { charId: c.id, partner: personSpec(partner), affection: c.love.affection, match, ...(school ? { school: true } : {}), ...(king ? { king: true } : {}), tone: 'love', emotion: 'love' });
      addLog(tx, `${school ? '🏫 ' : king ? KING : '💘 '}${josa(c.name, '과/와')} ${partner.name}(${traitName(tx.data, partner.trait)} ${npcSpeciesName(tx.data, partner.species)} ${starsText(partner.stars)}) 친구가 됐다!${match ? ' 찰떡궁합!' : ''}`, { tone: 'love', charId: c.id, emotion: 'love' });
      if (school) {
        (tx.room.schoolMeetPairs ??= []).push({ charId: c.id, partner: personSpec(partner) });
        schoolMeetSummary(tx);
      }
      return { result: 'met' };
    },
  },

  /**
   * 💑 같이 놀기 (heart tile, partner): trait-matched outings give more 친밀도; cost × era scale. Reaching `proposeAt`
   * in a propose era opens the 「같이 살자!」 prompt right away (same heart tile).
   */
  date: {
    resultCutin: true,
    build(tx, c, { king = false } = {}) {
      const partner = c.love.partner;
      const options = dateOptions(tx, c, { king });
      const enabled = options.filter((o) => !o.disabled);
      const def = king ? [...enabled].sort((a, b) => b.gain - a.gain)[0] : enabled.find((o) => o.match) ?? [...enabled].sort((a, b) => a.cost - b.cost || b.gain - a.gain)[0] ?? options[0];
      return {
        forCharacterIds: [c.id],
        title: king ? `${KING}같이 놀기` : '💑 같이 놀기',
        text: `${king ? '오늘은 뭐든 공짜, 친밀도도 두 배! ' : ''}${c.name}♥${partner.name} (친밀도 ${c.love.affection}) — 뭐 하고 놀까? ${traitName(tx.data, partner.trait)}인 ${partner.name}의 취향을 맞추면 친밀도가 더 올라요`,
        options,
        defaultOptionId: def.id,
        context: { partnerId: partner.id, ...(king ? { king: true } : {}) },
      };
    },
    resolve(tx, p) {
      const c = charById(tx.room, p.charId);
      const aff = cfgOf(tx.data).affection ?? {};
      const partner = c.love.partner;
      if (!partner) return { result: 'none' };
      const king = !!p.context?.king;
      const options = dateOptions(tx, c, { king });
      const opt = options.find((o) => o.id === p.answers[c.id] && !o.disabled) ?? options[0];
      if (opt.cost > 0) changeMoney(tx, c, -Math.min(opt.cost, Math.max(0, c.money)), 'date', { tone: 'love', emotion: 'love' });
      c.love.affection = Math.min(aff.max ?? 100, (c.love.affection ?? 0) + opt.gain); // opt.gain includes the card bonuses
      c.love.dates = (c.love.dates ?? 0) + 1;
      emit(tx, 'dated', { charId: c.id, partnerId: partner.id, partner: personSpec(partner), dateId: opt.dateId, trait: opt.trait, cost: opt.cost, gain: opt.gain, affection: c.love.affection, match: opt.match, ...(king ? { king: true } : {}), tone: 'love', emotion: 'love' });
      addLog(tx, `${king ? KING : ''}${opt.icon} ${josa(c.name, '과/와')} ${partner.name}의 ${opt.label.replace(/^\S+\s/, '')}! 친밀도 +${opt.gain} (${c.love.affection})${opt.match ? ' 취향 저격!' : ''}`, { tone: 'love', charId: c.id, emotion: 'love' });
      const cfg = cfgOf(tx.data);
      const propose = c.love.affection >= (aff.proposeAt ?? 50) && inEra(cfg.propose?.eras, c.era);
      if (propose) openPrompt(tx, 'propose', c, { king });
      return { result: 'dated', dateId: opt.dateId, partnerId: partner.id, gain: opt.gain, affection: c.love.affection, propose };
    },
  },

  /** 🏡 「같이 살자!」 제안 (heart tile, 친밀도 ≥ proposeAt, job eras): success → 단짝 동거 (집들이 파티), fail → 친밀도 drop. */
  propose: {
    build(tx, c, { king = false } = {}) {
      const partner = c.love.partner;
      const chance = proposeChance(c, tx.data, { king });
      const steady = cfgOf(tx.data).affection?.steadyGain ?? 10;
      c.love.askedEra = c.era; // at most one epilogue proposal per era (heart tiles may still ask again)
      return {
        forCharacterIds: [c.id],
        title: king ? `${KING}「같이 살자!」 제안` : '🏡 「같이 살자!」 제안',
        text: `${josa(partner.name, '과/와')}의 친밀도 ${c.love.affection}! ${josa(c.name, '은/는')} 오늘 「같이 살자!」고 말해 볼까?`,
        options: [
          { id: 'propose', label: '🏡 같이 살자!', icon: '🏡', chance, partnerId: partner.id, ...(king ? { king: true } : {}), desc: `${king ? '왕하트 덕분에 ' : ''}성공 확률 약 ${Math.round(chance * 100)}% · 성공하면 🎉 집들이 파티 (집들이 선물·단짝 생활비)` },
          { id: 'steady', label: '💕 조금 더 친하게 지내기', icon: '💕', chance: 0, partnerId: partner.id, desc: `친밀도 +${steady} (무료) · 다음 하트 칸에서 다시` },
        ],
        defaultOptionId: 'propose',
        context: { partnerId: partner.id, chance, ...(king ? { king: true } : {}) },
      };
    },
    resolve(tx, p) {
      const c = charById(tx.room, p.charId);
      const aff = cfgOf(tx.data).affection ?? {};
      const partner = c.love.partner;
      if (!partner) return null;
      if (p.answers[c.id] === 'steady') {
        const before = c.love.affection ?? 0;
        const gain = gainAffection(tx, c, aff.steadyGain ?? 10) - before;
        c.love.dates = (c.love.dates ?? 0) + 1;
        emit(tx, 'dated', { charId: c.id, partnerId: partner.id, partner: personSpec(partner), dateId: 'steady', trait: null, cost: 0, gain, affection: c.love.affection, match: false, tone: 'love', emotion: 'love' });
        addLog(tx, `💕 ${josa(c.name, '은/는')} ${josa(partner.name, '과/와')} 조금 더 천천히 친해지기로 했다 (친밀도 ${c.love.affection})`, { tone: 'love', charId: c.id, emotion: 'love' });
        return null;
      }
      const chance = proposeChance(c, tx.data, { king: !!p.context?.king });
      const success = tx.rng.next() < chance;
      emit(tx, 'proposed', { charId: c.id, partnerId: partner.id, partner: personSpec(partner), success, chance, tone: success ? 'love' : 'bad', emotion: success ? 'love' : 'cry' });
      if (success) {
        addLog(tx, `🏡 ${c.name}의 「같이 살자!」 제안 대성공! ${partner.name}: "좋아!"`, { tone: 'love', charId: c.id, emotion: 'love' });
        marry(tx, c);
      } else {
        c.love.affection = Math.max(0, c.love.affection - (aff.failDrop ?? 15));
        addLog(tx, `💔 ${c.name}의 「같이 살자!」 제안 실패… ${partner.name}: "아직은 좀…" (친밀도 ${c.love.affection})`, { tone: 'bad', charId: c.id, emotion: 'cry' });
      }
      return null;
    },
  },
});

