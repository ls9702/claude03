// Board HUD — pure view-model helpers (no DOM, node-tested in test/client-hud.test.js). game2d.js draws what these return.
//
//   hudLayout(w, h, {tv})                 → {mode: 'wide' | 'port' | 'land', zoom}   which HUD arrangement, how big
//   haltAhead(room, character)            → {steps, type, tile} | null               the next forced stop on the path
//   haltLine(room, character)             → {label, steps} | null                    「월급날까지 2칸」 / 「갈림길까지」 / 「골인까지」
//   standings(characters, meta)           → Map(id → {rank, total})                  visible worth (cash − debt + house + items)
//   shortMoney(n) · cashLine(character)   → '12.3억' · {text, debt, bad}
//   hudCommands({…})                      → [{id, icon, label, n?, primary?}]        my-turn command pills
//   hudKeys({…})                          → [{id, icon, label, key, n?}]             bottom-right key hints
//   moveSelection(ids, current, dir)      → id                                       keyboard ↑↓ (wraps)
//   fanLayout(n, width, {max, min})       → {cardW, step, cards: [{x, deg, y}]}      the hand as a fan
//   eraSteps(room)                        → [{id, name, state, badge}]               life progress strip
//   promptWaitMs({base, behind, leftMs})  → ms                                       how long my prompt lets the board finish
//   hudStep(view, event)                  → room                                     what plate / list / counters show after a board step
//   hudHoldLeft({heldMs})                 → ms                                       … and how long it waits for a silent board
//   turnReady({sinceMs, …})               → bool                                     may my commands appear?
//   coverInsets(rects, w, h, mode)        → {top, bottom, left, right, avoid[]}      HUD boxes for board3d.setViewInsets
import { currentEraIndex, eraClock, isLoopBoard } from '../shared/loop.js';
import { houseOf } from '../shared/family.js';
import { itemsOf } from '../shared/cards.js';
import { INSTANT_TURNS } from '../shared/pacing.js';
import { won } from '../format.js';

/** Design sizes of the three arrangements (CSS px at zoom 1). */
export const HUD_BASE = Object.freeze({ wide: { w: 1280, h: 720 }, port: { w: 390, h: 760 }, land: { w: 800, h: 360 } });
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/**
 * HUD arrangement for a viewport. `port` = upright phone / tablet (plate on top, commands as a bottom row), `land` = a short
 * screen (phone held sideways), `wide` = desktop / TV. `zoom` scales the whole HUD so it keeps the same share of the screen.
 */
export function hudLayout(w, h, { tv = false } = {}) {
  const W = Math.max(1, Number(w) || 0);
  const H = Math.max(1, Number(h) || 0);
  if (W < 700 ? W < H : W < H * 0.9) return { mode: 'port', zoom: round2(clamp(Math.min(W / HUD_BASE.port.w, H / 640), 0.86, 1.6)) };
  if (H <= 520) return { mode: 'land', zoom: round2(clamp(Math.min(W / HUD_BASE.land.w, H / HUD_BASE.land.h), 0.84, 1.25)) };
  const z = Math.min(W / HUD_BASE.wide.w, H / HUD_BASE.wide.h);
  return { mode: 'wide', zoom: round2(clamp(tv ? z * 1.18 : z, 0.74, 2.6)) };
}
const round2 = (v) => Math.round(v * 100) / 100;

const HALTS = new Set(['salary', 'stop', 'goal', 'island']);
const HALT_LABEL = { salary: '월급날까지', stop: '갈림길까지', goal: '골인까지', island: '한방역전섬까지' };

/** The next forced stop on a character's way: steps to it (1 = the very next tile), its type and tile. */
export function haltAhead(room, character, types = HALTS) {
  const pos = character?.position ?? {};
  const eras = room?.board?.eras;
  const era = Array.isArray(eras) ? eras[Number.isInteger(pos.eraIndex) ? pos.eraIndex : currentEraIndex(room)] : null;
  const tiles = Array.isArray(era?.tiles) ? era.tiles : null;
  if (!tiles?.length || character?.finished) return null;
  const linear = era.loop === false || !!era.final;
  const idx = Number.isInteger(pos.index) ? pos.index : -1;
  const route = pos.route && pos.route !== 'main' ? era.routes?.[pos.route]?.tiles : null;
  let steps = 0;
  let from = idx + 1;
  if (route) {
    for (let j = Math.max(0, idx + 1); j < route.length; j++) {
      steps++;
      if (types.has(route[j]?.type)) return { steps, type: route[j].type, tile: route[j] };
    }
    const fork = Number.isInteger(era.fork) ? era.fork : tiles.findIndex((t) => t?.type === 'stop');
    from = Number.isInteger(era.rejoin) ? era.rejoin : fork + 1;
  }
  const n = tiles.length;
  for (let k = 0; k < n; k++) {
    const i = from + k;
    if (linear && i >= n) return null;
    steps++;
    const t = tiles[((i % n) + n) % n];
    if (types.has(t?.type)) return { steps, type: t.type, tile: t };
  }
  return null;
}

/** 「월급날까지 2칸」 under the turn counter (the nearest forced stop; the island only halts passers-by for its prompt). */
export function haltLine(room, character) {
  const h = haltAhead(room, character);
  return h ? { label: HALT_LABEL[h.type] ?? '멈춤까지', steps: h.steps, type: h.type } : null;
}

/** Visible worth ranking while the game runs (treasure values stay hidden): cash − debt + house + item resale. */
export function standings(characters, meta) {
  const rows = (characters ?? []).map((c) => {
    const house = Number(houseOf(c, meta)?.value) || 0;
    const items = itemsOf(c, meta).reduce((s, i) => s + Math.floor((Number(i.info?.price) || 0) * (Number(i.info?.resale) || 0)), 0);
    return { id: c.id, total: (Number(c.money) || 0) - (Number(c.debt) || 0) + house + items };
  });
  const out = new Map();
  for (const r of rows) out.set(r.id, { total: r.total, rank: 1 + rows.filter((x) => x.total > r.total).length });
  return out;
}

/** Money in a tiny space (pins of upright phones): 740 · 5,210 · 1.2억 · 12.3억 (만원 units left out). */
export function shortMoney(n) {
  const v = Math.round(Number(n) || 0);
  const a = Math.abs(v);
  if (a < 10000) return v.toLocaleString('en-US');
  const eok = v / 10000;
  return `${(Math.abs(eok) < 100 ? Math.trunc(eok * 10) / 10 : Math.trunc(eok)).toLocaleString('en-US')}억`;
}

/** What a character has in hand: cash first, `debt` beside it (the plate and the list show the same number). */
export function cashLine(c, { short = false } = {}) {
  const money = Number(c?.money) || 0;
  const debt = Number(c?.debt) || 0;
  const f = short ? shortMoney : won;
  if (debt > 0 && money <= 0) return { text: `빚 ${debt >= 10000 ? shortMoney(debt) : f(debt)}`, debt: '', bad: true };
  return { text: f(money), debt: debt > 0 && money < 10000 ? `빚 ${shortMoney(debt)}` : '', bad: false };
}

/** The pills of my turn, top to bottom. `map` is missing where the board has no free camera (TV preset). */
export function hudCommands({ canSpin = false, skill = false, cards = 0, view = 'follow', map = true } = {}) {
  if (!canSpin) return [];
  return [
    { id: 'spin', icon: skill ? '🎯' : '🎡', label: '룰렛', primary: true },
    { id: 'cards', icon: '🃏', label: '카드', n: cards },
    { id: 'status', icon: '📋', label: '스테이터스' },
    ...(map ? [{ id: 'map', icon: '🗺️', label: view === 'overview' ? '돌아가기' : '지도' }] : []),
    { id: 'menu', icon: '⚙️', label: '기타' },
  ];
}

/** Key hints bottom-right. On my turn cards / map / menu live in the command pills; everyone else keeps them here. An upright phone (`port`)
 *  has no free corner beside the pills: stamps and the log wait behind 「기타」 then. */
export function hudKeys({ canSpin = false, spectator = false, cards = null, view = 'follow', map = true, port = false } = {}) {
  if (port && canSpin) return [];
  return [
    ...(!canSpin && !spectator && cards != null ? [{ id: 'cards', icon: '🃏', label: '카드', key: 'C', n: cards }] : []),
    { id: 'stamp', icon: '😆', label: '스탬프', key: 'R' },
    ...(map && !canSpin ? [{ id: 'map', icon: '🗺️', label: view === 'overview' ? '돌아가기' : '지도', key: 'M' }] : []),
    { id: 'log', icon: '📜', label: '기록', key: 'L' },
    ...(!canSpin ? [{ id: 'menu', icon: '⚙️', label: '기타', key: 'X' }] : []),
  ];
}

export function moveSelection(ids, current, dir) {
  if (!ids?.length) return null;
  const i = ids.indexOf(current);
  if (i < 0) return ids[dir > 0 ? 0 : ids.length - 1];
  return ids[(i + (dir > 0 ? 1 : -1) + ids.length) % ids.length];
}

/** A hand of `n` cards as a fan inside `width`: card width, horizontal step (cards overlap when needed), tilt and drop per card. */
export function fanLayout(n, width, { max = 150, min = 74, tilt = 4.2 } = {}) {
  const N = Math.max(0, Math.floor(Number(n) || 0));
  const W = Math.max(0, Number(width) || 0);
  if (!N) return { cardW: max, step: 0, total: 0, cards: [] };
  // cards touch at 92 % of their width at most; a card never shows less than 58 % of itself
  const fit = W / (1 + (N - 1) * 0.92);
  const cardW = Math.floor(clamp(fit, Math.min(min, W), max));
  const step = N > 1 ? Math.min(cardW * 0.92, (W - cardW) / (N - 1)) : 0;
  const mid = (N - 1) / 2;
  const deg = N > 1 ? Math.min(tilt, 15 / mid) : 0;
  return {
    cardW,
    step: round2(step),
    total: round2(cardW + step * (N - 1)),
    cards: Array.from({ length: N }, (_, i) => ({ x: round2(i * step), deg: round2((i - mid) * deg), y: round2(Math.abs(i - mid) ** 2 * cardW * 0.013) })),
  };
}

/** The life as stepping stones: past eras ✓, the current one with its round, later ones. */
export function eraSteps(room) {
  const eras = room?.board?.eras ?? [];
  const now = currentEraIndex(room);
  const clock = eraClock(room);
  const loop = isLoopBoard(room?.board);
  return eras.map((e, i) => ({
    id: e.id,
    name: e.name,
    index: i,
    state: !loop ? 'next' : i < now ? 'past' : i === now ? 'now' : 'next',
    badge: !loop ? '' : i < now ? '✓' : i === now ? (clock.round != null ? `${Math.min(clock.round, clock.turns)}/${clock.turns}` : clock.race ? '🏁' : '') : '',
  }));
}

/**
 * The HUD follows the board, not the game state: `view` (the room as it looked before this batch) after one event the board has just
 * played — money, stats, the hand, the place on the road, the era, whose turn it is. At the end of a batch the real room replaces it.
 * @returns the same object when nothing changed
 */
export function hudStep(view, e) {
  if (!view?.turn || !e || typeof e.type !== 'string') return view;
  const eraAt = (id) => (view.board?.eras ?? []).findIndex((x) => x?.id === id);
  const patch = (fn) => {
    const i = (view.characters ?? []).findIndex((c) => c.id === e.charId);
    if (i < 0) return view;
    const next = fn(view.characters[i]);
    if (!next) return view;
    return { ...view, characters: view.characters.map((c, k) => (k === i ? { ...c, ...next } : c)) };
  };
  switch (e.type) {
    case 'moneyChanged':
      return Number.isFinite(e.money) ? patch(() => ({ money: e.money, debt: Number(e.debt) || 0 })) : view;
    case 'statChanged':
      return e.stat && Number.isFinite(e.value) ? patch((c) => ({ stats: { ...c.stats, [e.stat]: e.value } })) : view;
    case 'cardGained':
      return patch((c) => (Array.isArray(c.cards) && !c.cards.some((k) => k.uid === e.uid) ? { cards: [...c.cards, { uid: e.uid, id: e.cardId }] } : null));
    case 'cardUsed':
    case 'cardLost':
      return patch((c) => (c.cards?.some((k) => k.uid === e.uid) ? { cards: c.cards.filter((k) => k.uid !== e.uid) } : null));
    case 'moved': {
      const [era, route, index] = String((e.path ?? []).at(-1) ?? '').split(':');
      const i = eraAt(era);
      return i < 0 || !Number.isInteger(Number(index)) || index === undefined ? view : patch(() => ({ position: { eraIndex: i, route, index: Number(index) } }));
    }
    case 'finished':
      return patch(() => ({ finished: true, place: e.place ?? null, ...(e.retired ? { retired: e.retired } : {}) }));
    case 'eraTransition': {
      const i = eraAt(e.toEraId) >= 0 ? eraAt(e.toEraId) : Number.isInteger(e.eraIndex) ? e.eraIndex : null;
      if (i == null) return view;
      const turn = { ...view.turn, eraRound: e.final ? null : 1, eraTurns: e.final ? null : e.turns ?? null };
      delete turn.raceRound;
      delete turn.raceRounds;
      return { ...view, eraIndex: i, turn, characters: (view.characters ?? []).map((c) => (c.finished ? c : { ...c, era: e.toEraId ?? c.era, position: { eraIndex: i, route: 'main', index: 0 } })) };
    }
    case 'turnStarted': {
      const at = (view.turn.order ?? []).indexOf(e.charId);
      const turn = { ...view.turn, ...(at >= 0 ? { currentIndex: at } : {}) };
      for (const k of ['turnNo', 'round', 'eraRound', 'eraTurns', 'raceRound', 'raceRounds']) if (e[k] !== undefined) turn[k] = e[k];
      return { ...view, turn };
    }
    default:
      return view;
  }
}

/** The HUD waits for the board step by step; a board without a step for this long is stuck → the HUD shows the state. */
export const HUD_HOLD_MS = 12000;
/** @param {{heldMs?: number}} o ms since the board's last step @returns {number} how much longer to wait (0 = show the state) */
export const hudHoldLeft = ({ heldMs = 0 } = {}) => Math.max(0, HUD_HOLD_MS - Math.max(0, Number(heldMs) || 0));

/** My prompt waits for the wheel and the walk that led to it (they are the show), but not for a board far behind the game. */
export const PROMPT_LIVE_WAIT_MS = 9000;
export function promptWaitMs({ base = 1200, behind = 0, leftMs = null } = {}) {
  if (behind >= INSTANT_TURNS) return base;
  if (leftMs == null) return PROMPT_LIVE_WAIT_MS;
  return Math.round(clamp(leftMs - 15000, base, PROMPT_LIVE_WAIT_MS)); // always ≥ 15 s left to decide
}

/**
 * 「룰렛」 appears once everything before it has been seen: the board stands still, no cut-in is open or due, the events of the last
 * state have had time to arrive. `sinceMs` = since my roulette was asked for (a new turn, or my last answer before it). MY_TURN_MAX_MS
 * is only the way out of a screen that got stuck.
 */
export const MY_TURN_GRACE_MS = 700;
export const MY_TURN_MAX_MS = 20000;
export function turnReady({ sinceMs = 0, stateMs = Infinity, board = false, cutin = false } = {}) {
  if (sinceMs >= MY_TURN_MAX_MS) return true;
  return sinceMs >= MY_TURN_GRACE_MS && stateMs >= 400 && !board && !cutin;
}

/**
 * HUD boxes → the camera's view insets. Upright phones: the plate / pins strip on top and the command rows at the bottom cover the
 * full width → `top` / `bottom` shares of the height (5 % steps: no camera jitter). Wide / short screens: the boxes sit in the
 * corners → `avoid` boxes (css px of the canvas), and a tall column (commands / aim panel = 'left', log drawer = 'right') also takes
 * its share of the width, so the acting piece stands beside it. A 'lid' (the trade offers) pushes it down on every screen.
 * @param {{kind: 'top'|'bottom'|'left'|'right'|'box'|'lid', x, y, w, h}[]} rects
 */
export function coverInsets(rects, w, h, mode = 'wide') {
  const list = (rects ?? []).filter((r) => r && r.w > 0 && r.h > 0 && r.x < w && r.y < h && r.x + r.w > 0 && r.y + r.h > 0);
  const share = (px, whole) => Math.round(clamp(px / Math.max(1, whole), 0, 0.45) * 20) / 20;
  let [top, bottom, left, right] = [0, 0, 0, 0];
  const avoid = [];
  for (const r of list) {
    const strip = mode === 'port' && r.w >= w * 0.55;
    if ((strip && r.kind === 'top') || r.kind === 'lid') top = Math.max(top, r.y + r.h);
    else if (strip && r.kind !== 'box') bottom = Math.max(bottom, h - r.y);
    else if (mode !== 'port' && r.kind === 'left' && r.h >= h * 0.35) left = Math.max(left, r.x + r.w);
    else if (mode !== 'port' && r.kind === 'right' && r.h >= h * 0.35) right = Math.max(right, w - r.x);
    // the open card tray of a wide screen: the acting piece drives up over it
    else if (mode !== 'port' && r.kind === 'bottom' && r.w >= w * 0.45) bottom = Math.max(bottom, h - r.y);
    if (!strip) avoid.push({ x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.w), h: Math.round(r.h) });
  }
  return { top: share(top, h), bottom: share(bottom, h), left: share(left, w), right: share(right, w), avoid, bottomPx: Math.round(bottom), topPx: Math.round(mode === 'port' ? list.reduce((y, r) => (r.kind === 'top' && r.y + r.h < h * 0.45 ? Math.max(y, r.y + r.h) : y), 0) : top) }; // topPx: the exact lower edge of all that stands at the top
}
