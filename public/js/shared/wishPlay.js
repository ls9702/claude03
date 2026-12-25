// 찬스 광장 소원 · 보물섬 · 아슬아슬 · 칸 이름: pure view models of the server's prompts / events (no DOM; test/client-wishes.test.js).
// Chances arrive as 0..1 and amounts in 만원, both final: nothing is computed here, only named and put in order. Names of the places,
// wishes and treasures come from the room's world meta or ride on the event (`name`, `icon`).
//
//   gradeInfo(type, grade, meta)      ⭐ 별 칸 / 🌟 큰 별 칸 / 🌠 왕별 칸 / 💗 하트 / 💖 왕하트 …
//   treasureView(x, meta)             a treasure of an event / a bag / a hand / a wish option + its 감정가 range
//   appraisalText(v)                  「감정가 20~120만원 · 가짜일 확률 10%」
//   passTileView(p) · wishPickView(p) · expeditionView(p)        prompts
//   thrillView(e) · treasureWishView(e) · expeditionStepView(e)  events
import { STAT_INFO } from './growth.js';
import { treasureInfo } from './submaps.js';

const num = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
/** 0..1 → whole percent (1..99 for anything that is neither impossible nor certain), null when absent. */
export function percent(p) {
  const v = num(p);
  if (v == null) return null;
  if (v <= 0) return 0;
  if (v >= 1) return 100;
  return Math.min(99, Math.max(1, Math.round(v * 100)));
}
/** Label without a leading copy of its icon. */
const bare = (label, icon) => {
  const s = String(label ?? '');
  return icon && s.startsWith(icon) ? s.slice(icon.length).trim() || s : s;
};

// ---------- tiles ----------

/** Look of a landed tile: its grade wins over the type (`board.tileTypes.<type>.grades[<grade>]`). */
export function gradeInfo(type, grade = null, meta = null) {
  const t = meta?.board?.tileTypes?.[type] ?? null;
  const g = grade != null ? t?.grades?.[grade] ?? null : null;
  if (!t && !g) return null;
  return { type, grade: grade ?? null, name: g?.name ?? t?.name ?? '', icon: g?.icon ?? t?.icon ?? '', color: g?.color ?? t?.color ?? null };
}
/** Tiles whose name stands alone on a tag: 「왕하트」「운없음」「아슬아슬」, not 「운없음 칸」. */
const OWN_NAME = new Set(['heart', 'thrill', 'unlucky', 'pass', 'reversal', 'island']);
/** Tag of the tile a landing happened on: 「🌠 왕별 칸」「💀 운없음」「💰 용돈 칸」. */
export function tileTag(type, grade = null, meta = null, { icon = true } = {}) {
  const g = gradeInfo(type, grade, meta);
  if (!g?.name) return '';
  const name = OWN_NAME.has(type) || /칸$/.test(g.name) ? g.name : `${g.name} 칸`;
  return icon && g.icon ? `${g.icon} ${name}` : name;
}
/** 왕별 칸: the big festive one. */
export const isKingStar = (e) => e?.type === 'landed' && e.tileType === 'star' && Number(e.grade) >= 3;
/** A 수호 부적 stopped the bad event of this group (landing on 운없음, 아슬아슬). */
export const wasSaved = (g) => (g?.cards ?? []).some((c) => c.type === 'cardUsed' && c.cancelled === 'badEvent' && c.charId === g.charId);

// ---------- treasures ----------

/**
 * One treasure wherever it comes from: a `treasureFound` / `treasureWish` / `auctionResult` event, a 보물섬 bag entry, `character.treasures[]`,
 * a wish option. Its own name / icon / range win (friend souvenirs have no definition), the world's definition fills the rest.
 */
export function treasureView(x, meta = null) {
  const id = x?.treasureId ?? x?.id ?? null;
  const def = treasureInfo(id, meta);
  const raw = (Array.isArray(meta?.treasures?.treasures) ? meta.treasures.treasures : []).find((t) => t?.id === id) ?? null;
  return {
    id,
    uid: x?.uid ?? null,
    name: x?.name || def.name,
    icon: x?.icon || def.icon,
    min: num(x?.min) ?? def.min,
    max: num(x?.max) ?? def.max,
    fake: percent(x?.fakeChance ?? raw?.fakeChance),
    tier: num(x?.tier) ?? num(raw?.tier),
    about: x?.about ?? null,
    souvenir: id === 'souvenir' || !!x?.about,
  };
}
/** 「감정가 20~120만원 · 가짜일 확률 10%」 (`short`: 「20~120만원 · 가짜 10%」); '' without a range. */
export function appraisalText(v, { short = false } = {}) {
  if (v?.min == null || v?.max == null) return '';
  const n = (x) => Number(x).toLocaleString('ko-KR');
  const range = v.min === v.max ? `${n(v.max)}만원` : `${n(v.min)}~${n(v.max)}만원`;
  const fake = v.fake > 0 ? (short ? ` · 가짜 ${v.fake}%` : ` · 가짜일 확률 ${v.fake}%`) : '';
  return `${short ? '' : '감정가 '}${range}${fake}`;
}
const nameById = (characters, id) => (characters ?? []).find((c) => c?.id === id) ?? null;

// ---------- 찬스 광장 ----------

const PASS_LOOK = {
  wish: { icon: '🙏', kind: 'wish' },
  wishAll: { icon: '🙏', kind: 'wish' },
  buy: { icon: '🛍️', kind: 'buy' },
  houseView: { icon: '🏠', kind: 'house' },
  jobChange: { icon: '💼', kind: 'job' },
  pass: { icon: '🚶', kind: 'pass' },
};
/** 「1등 도착」 prize of this visit: the server's own words in the room log (`+5만원`), null when nobody was first now. */
export function firstPrize(p, room = null) {
  if (!p?.context?.first) return null;
  const log = Array.isArray(room?.log) ? room.log.slice(-14) : [];
  for (let i = log.length - 1; i >= 0; i--) {
    const l = log[i];
    if (l?.charId && l.charId !== p.charId) continue;
    const m = /1등 도착[^+]*\+\s*([\d,]+(?:만원|억원|억 [\d,]+만원))/.exec(String(l?.text ?? ''));
    if (m) return m[1];
  }
  return '';
}
/** The one thing to know on a low screen (the pictures of the goods stand beside it): the price, the first pay, or why not. */
function briefOf(o, kind, price) {
  if (o.disabled) return String(o.desc ?? '');
  if (kind === 'job' || o.salary) return o.salary ? `첫 월급 ${Number(o.salary).toLocaleString('ko-KR')}만원` : '';
  return price > 0 ? `${kind === 'wish' ? '시주 ' : ''}${price.toLocaleString('ko-KR')}만원부터` : '';
}

/**
 * 찬스 광장 prompt → {exact, first, buff, cards [{id, kind, icon, title, desc, brief, price, disabled, offers?, jobId?}], pass}. `first` = the prize text
 * ('' = first, amount unknown), null = not first. The server's sentence is shown as delivered.
 */
export function passTileView(p, { room = null } = {}) {
  const rows = (p?.options ?? []).map((o) => {
    const look = PASS_LOOK[o.id] ?? { icon: '✨', kind: 'other' };
    const icon = o.icon || look.icon;
    const price = num(o.cost ?? o.price);
    return {
      id: o.id,
      kind: look.kind,
      icon,
      title: bare(o.label ?? o.id, icon).replace(/^[🙏🌠🌟🛍️🏠🔄🚶]\s*/u, ''),
      desc: String(o.desc ?? ''),
      brief: briefOf(o, look.kind, price),
      price: price > 0 ? price : null,
      disabled: !!o.disabled,
      offers: Array.isArray(o.offers) ? o.offers.map((x) => ({ ...(p.context?.offers ?? []).find((c) => c.id === x.id && c.kind === x.kind), ...x })) : null,
      jobId: o.jobId ?? null,
      option: o,
    };
  });
  const buff = p?.context?.buff ?? rows.find((r) => r.id === 'pass')?.option.buff ?? null;
  return {
    exact: !!p?.context?.exact,
    first: firstPrize(p, room),
    buff,
    cards: rows.filter((r) => r.kind !== 'pass'),
    pass: rows.find((r) => r.kind === 'pass') ?? null,
  };
}
/** 소원 메뉴 (찬스 광장 · 산사) → {source, rows [{kind: 'money'|'all', …}], treasures [{…treasureView, holder, cost, chance}], back}. */
export function wishPickView(p, { meta = null, room = null } = {}) {
  const rows = [];
  const treasures = [];
  let back = null;
  for (const o of p?.options ?? []) {
    const id = String(o.id ?? '');
    const base = { id: o.id, icon: o.icon || '🌠', title: bare(o.label ?? o.id, o.icon), desc: String(o.desc ?? ''), cost: num(o.cost ?? o.price), chance: percent(o.chance), disabled: !!o.disabled };
    if (id === 'back') back = { ...base, icon: o.icon || '🚶' };
    else if (id.startsWith('treasure:') || o.treasureId) {
      const holder = nameById(room?.characters, o.holderId);
      treasures.push({ ...base, ...treasureView(o, meta), id: o.id, treasureId: o.treasureId ?? null, holderId: o.holderId ?? null, holder, holderName: o.holderName ?? holder?.name ?? '' });
    } else rows.push({ ...base, kind: id === 'all' ? 'all' : id === 'money' ? 'money' : 'other', money: num(o.money), gift: num(o.gift), others: num(o.others) });
  }
  return { source: p?.context?.source ?? 'pass', exact: !!p?.context?.exact, rows, treasures, back };
}

// ---------- 보물섬 ----------

const STEPS = [
  { name: '얕은 바다', icon: '🏖️' },
  { name: '난파선', icon: '🚢' },
  { name: '선장실', icon: '🗝️' },
];
/** The three places of the island in this world. */
export function expeditionSteps(meta = null) {
  const s = meta?.treasures?.expedition?.steps;
  return Array.isArray(s) && s.length ? s.map((x, i) => ({ name: x?.name || STEPS[i]?.name || `${i + 1}단계`, icon: x?.icon || STEPS[i]?.icon || '🏝️' })) : STEPS;
}
/** Path with the state of each place: done | here | next | far (`lost` marks the place where the bag was dropped). */
export function expeditionPath(step, meta = null, { lost = false, home = false } = {}) {
  const at = Math.max(1, Math.floor(num(step) ?? 1));
  return expeditionSteps(meta).map((s, i) => {
    const n = i + 1;
    return { ...s, n, state: n < at ? 'done' : n === at ? (lost ? 'lost' : 'here') : n === at + 1 && !lost && !home ? 'next' : 'far' };
  });
}
/** 보물섬 prompt → {step, path, bag, map, deeper {id, title, stepName, icon, chance, warn}, home {id, title, desc}, others}. */
export function expeditionView(p, { meta = null } = {}) {
  const ctx = p?.context ?? {};
  const bag = (ctx.bag ?? []).map((t) => treasureView(t, meta));
  const row = (o, icon) => o && { id: o.id, icon: o.icon || icon, title: bare(o.label ?? o.id, o.icon), desc: String(o.desc ?? ''), chance: percent(o.chance), disabled: !!o.disabled };
  const find = (id) => (p?.options ?? []).find((o) => o.id === id) ?? null;
  const deeper = row(find('deeper'), '⛏️');
  const map = !!(ctx.map || find('deeper')?.saved);
  if (deeper) deeper.warn = map ? '실패해도 지도가 지켜 줘요' : '실패하면 모두 놓쳐요';
  const home = row(find('home'), '🏠');
  return { step: num(ctx.step) ?? 1, stepName: ctx.stepName ?? '', path: expeditionPath(ctx.step ?? 1, meta), bag, map, deeper, home, others: (p?.options ?? []).filter((o) => !['deeper', 'home'].includes(o.id)) };
}
/** `expeditionStep` → {result, step, stepName, path, found, bag, chance}. */
export function expeditionStepView(e, { meta = null } = {}) {
  const result = ['found', 'lost', 'saved', 'home'].includes(e?.result) ? e.result : 'found';
  return {
    result,
    step: num(e?.step) ?? 1,
    stepName: e?.stepName ?? '',
    path: expeditionPath(e?.step ?? 1, meta, { lost: result === 'lost', home: result === 'home' }),
    found: e?.found ? treasureView(e.found, meta) : null,
    bag: (e?.bag ?? []).map((t) => treasureView(t, meta)),
    chance: percent(e?.chance),
  };
}
/** Everything safe after the deepest place: the moment to celebrate. */
export const isExpeditionBig = (e) => e?.type === 'expeditionStep' && ((e.result === 'found' && Number(e.step) >= 3) || e.result === 'lost');

// ---------- 아슬아슬 ----------

/** `thrillResult` → {outcome ok|fail|saved, title, text, stat {id, label, icon, color}, chance, amount, stats, cardId}. */
export function thrillView(e) {
  const s = STAT_INFO[e?.stat] ?? null;
  return {
    outcome: e?.saved ? 'saved' : e?.success ? 'ok' : 'fail',
    title: String(e?.title ?? ''),
    text: String(e?.text ?? ''),
    stat: s ? { id: e.stat, label: s.label, icon: s.icon, color: s.color } : null,
    chance: percent(e?.chance),
    amount: num(e?.amount) ?? 0,
    stats: Array.isArray(e?.stats) ? e.stats.filter((x) => STAT_INFO[x?.stat] && Number(x.delta)) : [],
    cardId: e?.cardId ?? null,
  };
}

// ---------- 보물 소원 ----------

/** `treasureWish` → {result ok|fail|blocked, treasure, cost, chance, compensation}. */
export function treasureWishView(e, { meta = null } = {}) {
  return {
    result: ['ok', 'fail', 'blocked'].includes(e?.result) ? e.result : 'fail',
    treasure: treasureView(e, meta),
    cost: num(e?.cost) ?? 0,
    chance: percent(e?.chance),
    compensation: num(e?.compensation) ?? 0,
  };
}
