// Cut-in fit math (pure: no DOM; node-tested in test/client-cutinFit.test.js).
//
// Layout (console party game): an illustration window on top, the dialogue box below it (narrower than the window), both always inside the
// screen beside / above the reaction bar at every size (320×568 … 1920×1080, phone landscape, TV). Sizes are written for a 1280×720 screen
// and multiplied by `uiScale` (css: calc(var(--u) * n)). The box keeps the height its text needs, the window takes the rest; decision
// buttons lie over the window (`optionLayout`). When even the smallest window leaves too little room the box body scrolls (`bodyCap`), and
// options that do not fit the window scroll inside it.
// cutin2d.js measures the DOM and applies the plan: css variables --u, --ci-z, --ci-winw, --ci-winh, --ci-boxw, --ci-body-max, and the
// zones below as px rectangles (cutinZones.js).
//
// ZONES of the picture window — nothing that carries information lies on something else (`zonePlan`, one place for all sizes):
//
//   decision, wide      | plate ……… | tag |     decision, upright | plate                  |
//                       | figures | choice |                       | figures (a strip)      |
//                       |  1 or 2 | list / cards |                 | choice (whole width)   |
//   event, wide         |  figures | tag        |  event, upright  | tag                    |
//                       |  1…3    | sign        |                  | sign + badge           |
//                       |  side   | badge       |                  | figures | panel        |
//                       |  by side| bubble / panel |               | chips                  |
//                       |         | MCs         |                  (bubble + MCs: in the dialogue box)
//                       | chips (whole width)   |
//
//   figure zone  every figure is measured with its hat, its hand prop and the reach of its motion (jump, raised arms): one common scale so
//                that all of them stand side by side on the floor, whole heads below the plate / tag, no face covered. Fewer figures or less
//                space → smaller figures, on tiny screens none.
//   choice zone  the options (`.ci-options`), centred; higher than the zone → they scroll inside it.
//   say zone     sign, badge / glyph, speech bubble; scaled down until it fits.
//   panel zone   set pieces (`.ci-panels` children: chest, house card, trophy, 요괴 …): their joint bounding box is centred and scaled into it.
//   chips        a strip along the window's bottom under the feet; name tags of partners / pets stand under their feet.
//
// A panel / prompt asks with `spec.zones = { figure: 'one' | 'two' | 'small' | 'none', choice: 'list' | 'cards' | 'duo' | 'wide' | 'none' }`
// (both optional; a prompt kind can have a row in PROMPT_ZONES instead). Without it: `optionLayout` by kind + the number of figures.
//   figure  one = one large, two = two side by side, small = at most a fifth of the width (cards need the room), none
//   choice  list = a column of pills, cards = a row of cards, duo = between two figures at the edges, wide = the whole width (no figures on
//           wide screens), none

export const FIT = Object.freeze({
  winW: 1048, // design width of the window (× u)
  winH: 470, // … tallest event window (landscape, × u)
  promptH: 600, // … tallest decision window
  boxW: 900,
  gap: 26, // window ↔ box
  maxAspect: 2.75, // a wide but short window stays a picture, not a stripe
  portraitH: 1.16, // portrait event window: height / width
  minWinPx: 120, // the window never gets lower than this
  minPromptPx: 190, // … with options on it
  minBodyPx: 60, // `bodyCap`: the scrolling body keeps at least this height
  castMin: 128, // portrait decisions: room for the characters above the options …
  castMax: 0.5, // … half the window's width where the screen has it
  castStrip: 62, // … on the smallest screens; lower than that no figure is drawn
});

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** Tall screens (phones, tablets held upright) stack everything at full width. */
export const isPortrait = ({ vw, vh }) => vh > vw * 1.05;

/** One design pixel (1280×720) on this screen. */
export function uiScale({ vw, vh }) {
  const u = isPortrait({ vw, vh }) ? clamp(Math.min(vw / 600, vh / 900), 0.54, 1.3) : clamp(Math.min(vw / 1280, vh / 720), 0.52, 3);
  return Math.round(u * 1000) / 1000;
}

/** Width of the dialogue box: a little narrower than the usual window; a small window (much text) keeps the full box. `wide` = two columns. */
export function boxWidth({ winW, availW, u = 1, portrait = false, wide = false }) {
  if (portrait) return Math.round(availW);
  return Math.round(Math.min(availW, Math.max(winW * 0.86, FIT.boxW * u, wide ? 680 : 520)));
}

/**
 * Size of the illustration window.
 * @param {{availW: number, availH: number, u?: number, boxH: number, gap?: number, portrait?: boolean, prompt?: boolean, optH?: number, headH?: number}} o
 *   `optH` = natural height of the options lying over the window, `headH` = height the plate covers at its top,
 *   `contentH` = height a board inside a portrait event window needs
 * @returns {{w: number, h: number, over: number}} `over` = px the box must lose (0 = everything fits)
 */
export function windowSize({ availW, availH, u = 1, boxH, gap = FIT.gap * u, portrait = false, prompt = false, optH = 0, headH = 0, contentH = 0 }) {
  const room = availH - boxH - gap;
  const min = Math.min(prompt ? FIT.minPromptPx : FIT.minWinPx, availH * 0.5);
  let want;
  if (portrait) want = prompt ? Math.max(availW * 0.86, headH + optH + Math.max(FIT.castMin, availW * FIT.castMax)) : Math.max(availW * FIT.portraitH, contentH);
  else want = prompt ? Math.max(FIT.winH * u, Math.min(FIT.promptH * u, headH + optH + 24 * u)) : FIT.winH * u;
  const h = Math.round(Math.max(min, Math.min(room, want)));
  // a phone held sideways: the whole width (cards cannot shrink any further)
  const cap = u < 0.7 && !portrait ? Infinity : FIT.winW * u * Math.max(1, Math.min(1.12, h / (FIT.winH * u)));
  const w = Math.round(portrait ? availW : Math.min(availW, cap, h * FIT.maxAspect));
  return { w, h, over: Math.max(0, Math.ceil(h - room)) };
}

/** Last resort: height cap of the scrolling box body so the box loses `over` px; null when nothing overflows. */
export function bodyCap({ bodyH, over }) {
  if (!(over > 0.5)) return null;
  return Math.max(FIT.minBodyPx, Math.floor(bodyH - over - 1));
}

// ---------- decisions over the window ----------

const CARD_KINDS = new Set(['shop', 'house', 'jobOffer', 'hiddenJobOffer', 'island', 'auction', 'meet', 'reversal']);
const DUO_KINDS = new Set(['propose', 'hunt', 'date']);
/** Zones a prompt kind always asks for (`spec.zones` of a single prompt wins). */
export const PROMPT_ZONES = Object.freeze({
  friendPick: { figure: 'one', choice: 'cards' },
  friendAll: { figure: 'one', choice: 'cards' },
  remodel: { figure: 'one', choice: 'list' },
});
const LAYOUT_OF = { list: 'side', cards: 'cards', duo: 'duo', wide: 'over', none: 'over' };
/**
 * Where the options lie on the window (`data-layout`):
 *   side  character(s) left, options in the right part (lists of pills, small cards)
 *   duo   two figures at the edges (partner, 요괴), options between them
 *   cards character left (smaller), a row of cards beside it
 *   over  options over the whole width (every portrait screen: below the figures)
 */
export function optionLayout(kind, { portrait = false, cards = false, zones = null } = {}) {
  if (portrait) return 'over';
  const asked = LAYOUT_OF[zones?.choice ?? PROMPT_ZONES[kind]?.choice];
  if (asked) return asked;
  if (DUO_KINDS.has(kind)) return 'duo';
  if (CARD_KINDS.has(kind) || cards) return 'cards';
  return 'side';
}

/** Free margin (px) at both sides of the window: the round buttons stand at the right, a decision's plate sticks out at the left. */
export const sideMargin = ({ u, toolsW = 0, prompt = false }) => Math.round(Math.max(prompt ? 88 * u + 8 : 16 * u, toolsW + 20 * u + 10));
/** Zoom of the options over an upright window: full width on phones, tablets keep room for the characters above them. */
export const portraitZoom = ({ vw, vh }) => clamp(Math.min(vw / 400, vw > 500 ? vh / 860 : Infinity), 0.86, 1.5);

// ---------- zones ----------

const R = (x, y, w, h) => ({ x: Math.round(x), y: Math.round(y), w: Math.max(0, Math.round(w)), h: Math.max(0, Math.round(h)) });
/** Largest share of the window's width the figures may take: by layout and number (events: with / without a panel beside them). */
const FIG_SHARE = {
  side: { one: 0.36, two: 0.5, three: 0.54, small: 0.2 },
  cards: { one: 0.21, two: 0.32, three: 0.36, small: 0.17 },
  event: { one: 0.44, two: 0.62, three: 0.7, small: 0.3 },
  panel: { one: 0.32, two: 0.56, three: 0.64, small: 0.26 },
};
const sizeOf = (n, asked) => (asked && asked !== 'none' ? asked : n <= 1 ? 'one' : n === 2 ? 'two' : 'three');

/** What hangs below the feet at most (a scarf's fringe, a cane): the whole row stands that much higher, on one line. */
export const hangOf = (figs) => figs.reduce((a, f) => Math.max(a, (f.b ?? 0) * (f.k ?? 1)), 0);

/**
 * Boxes of the figures → joint size at scale 1: `figs` = [{l, r, t, b?, k?}] in canvas units (l / r = reach left / right of the feet's middle,
 * t = height above the floor, motion included; k = relative scale of a pet).
 */
export function castSize(figs, gap = 60) {
  const w = figs.reduce((a, f) => a + (f.l + f.r) * (f.k ?? 1), 0) + gap * Math.max(0, figs.length - 1);
  const h = figs.reduce((a, f) => Math.max(a, f.t * (f.k ?? 1)), 0) + hangOf(figs);
  return { w, h };
}

/**
 * Stand the figures side by side in a zone: one scale `s` (px per canvas unit) for all, feet on the zone's floor.
 * @returns {{s: number, at: Array<{s: number, x: number}>}} per figure its scale and the x (px) of its canvas middle (its feet)
 */
export function placeFigures({ zone, figs, gap = 60, align = 0.5, max = Infinity }) {
  if (!figs.length || !(zone?.w > 0) || !(zone?.h > 0)) return { s: 0, at: [] };
  const size = castSize(figs, gap);
  const s = Math.min(zone.w / Math.max(1, size.w), zone.h / Math.max(1, size.h), max);
  // spare width: between the figures, too (at most 1.6 × their gap), the rest around them
  const spare = Math.max(0, zone.w - size.w * s);
  const more = figs.length > 1 ? Math.min(spare / (figs.length + 1), gap * s * 1.6) : 0;
  let x = zone.x + (spare - more * (figs.length - 1)) * align;
  const at = figs.map((f) => {
    const k = (f.k ?? 1) * s;
    const cx = x + f.l * k;
    x += (f.l + f.r) * k + gap * s + more;
    return { s: k, x: Math.round(cx * 10) / 10 };
  });
  return { s, at };
}

/**
 * The zones of a window (px, relative to the picture). See the head of this file.
 * @param {{w: number, h: number, u?: number, portrait?: boolean, mine?: boolean, layout?: string, figure?: string|null, figs?: object[],
 *   headH?: number, tagH?: number, chipsH?: number, footH?: number, sayH?: number, optH?: number, panel?: boolean, mcH?: number}} o
 *   headH = px the plate covers at the top, tagH = height of the title tab, chipsH = height of the chip rows, footH = name tags under the
 *   feet, sayH = natural height of sign + badge + bubble (0 = nothing to say), mcH = height the MCs need (0 = none)
 * @returns {{fig: object|null, foe: object|null, opt: object|null, say: object|null, panel: object|null, mc: object|null, chips: object|null}}
 *   `foe` = the right edge of a duo (second figure or the 요괴)
 */
export function zonePlan(o) {
  const { w: W, h: H, u = 1, portrait = false, mine = false, layout = 'side', figure = null, figs = [], headH = 0, tagH = 0, chipsH = 0, footH = 0, sayH = 0, optH = 0, panel = false, mcH = 0 } = o;
  const p = Math.max(5, 10 * u);
  const n = figure === 'none' ? 0 : figs.length;
  const size = castSize(figs);
  const out = { fig: null, foe: null, opt: null, say: null, panel: null, mc: null, chips: null };
  /** Width the figures want at height h (whole reach, a little air). */
  const want = (h) => (size.h > 0 ? (size.w * h) / size.h + p : 0);

  if (mine) {
    const top = (headH || tagH) + p * 0.6;
    if (portrait) {
      const strip = H - top - optH - footH;
      const show = n > 0 && strip >= FIT.castStrip * 0.9;
      out.opt = R(0, show ? top + strip + footH : top, W, show ? optH : H - top);
      if (show) {
        const half = panel && layout === 'over';
        out.fig = R(p, top, half ? W * 0.5 - p : W - p * 2, strip);
        if (half) out.panel = R(W * 0.5, top, W * 0.5 - p, strip);
      }
      return out;
    }
    const h = H - top - p * 0.8;
    if (layout === 'over' || !n) {
      out.opt = R(p, top, W - p * 2, h);
      return out;
    }
    if (layout === 'duo') {
      const e = Math.min(W * 0.25, Math.max(W * 0.15, n > 1 || panel ? W * (W < 560 ? 0.2 : 0.23) : want(h - footH)));
      out.fig = R(p, top, e, h - footH);
      out.foe = R(W - p - e, top, e, h - footH);
      out.opt = R(p + e + p, top, W - (p + e + p) * 2, h);
      if (n < 2 && !panel) {
        out.foe = null; // nobody at the right edge
        out.opt.w = Math.round(W - out.opt.x - p);
      }
      return out;
    }
    const fw = Math.min(W * FIG_SHARE[layout === 'cards' ? 'cards' : 'side'][sizeOf(n, figure)], want(h - footH));
    out.fig = R(p, top, fw, h - footH);
    out.opt = R(p + fw + p * 0.6, top, W - fw - p * 2.2, h);
    return out;
  }

  // ---- events ----
  const bottom = chipsH ? chipsH + p * 1.4 : p * 0.6;
  if (chipsH) out.chips = R(p, H - chipsH - p * 0.6, W - p * 2, chipsH);
  const side = Math.max(tagH, headH) + p * 0.7; // below the title tab (and the plate of a waiting screen)
  const lid = headH ? headH + p * 0.6 : 0;
  const floor = H - bottom - footH;
  if (portrait) {
    // the figures keep 44 % of the free height, the words at least a third
    const free = floor - side;
    const say = sayH ? Math.min(sayH, n ? Math.max(free * 0.34, Math.min(free * (free < W * 0.75 ? 0.42 : 0.52), free * 0.56 - p)) : free * 0.6) : 0;
    if (say) out.say = R(p, side, W - p * 2, say);
    const y = side + (say ? say + p * 1.3 : 0);
    if (n && panel) {
      const fw = Math.min(W * (n > 1 ? 0.56 : 0.46), want(floor - y));
      out.fig = R(p, y, fw, floor - y);
      out.panel = R(p + fw + p, y, W - fw - p * 3, floor - y);
    } else if (n) {
      const h = n === 1 && !say ? Math.min(floor - y, W * 0.86) : floor - y; // one alone does not fill the whole picture
      out.fig = R(p, floor - h, W - p * 2, h);
    } else if (panel) out.panel = R(p, y, W - p * 2, floor - y);
    return out;
  }
  if (!sayH && !panel && !mcH) {
    const y = n > 2 ? side : Math.max(lid, p * 0.6);
    if (n) out.fig = R(p, y, W - p * 2, floor - y);
    return out;
  }
  if (n >= 4) {
    // four and more: the sign stands over them, the row gets the whole width
    const y0 = Math.max(lid, p * 0.6);
    const say = sayH ? Math.min(sayH, (floor - y0) * 0.34) : 0;
    if (say) out.say = R(W * 0.2, y0, W * 0.6, say);
    const y = say ? y0 + say + p * 0.8 : side;
    out.fig = R(p, y, W - p * 2, floor - y);
    return out;
  }
  const figTop = Math.max(lid, p * 0.6);
  const fw = n ? Math.min(W * FIG_SHARE[panel ? 'panel' : 'event'][sizeOf(n, figure)], Math.max(W * 0.22, want(floor - figTop))) : 0;
  if (n) out.fig = R(p * 1.4, figTop, fw, floor - figTop);
  const x = n ? fw + p * 3 : p;
  const rest = W - x - p;
  const end = H - bottom;
  if (panel && sayH && n <= 1) {
    const sw = rest * 0.46;
    out.say = R(x, side, sw, end - side);
    out.panel = R(x + sw + p, side, rest - sw - p, end - side);
  } else if (panel && sayH) {
    const sh = Math.min(sayH, (end - side) * 0.46);
    out.say = R(x, side, rest, sh);
    out.panel = R(x, side + sh + p, rest, end - side - sh - p);
  } else if (panel) out.panel = R(x, side, rest, end - side);
  else {
    const m = mcH ? Math.min(mcH, (end - side) * 0.5) : 0;
    if (m) out.mc = R(x, H - bottom - m, rest, m);
    if (sayH) out.say = R(x, side, rest, end - side - (m ? m + p * 0.6 : 0));
  }
  return out;
}

/** Scale and offset that centre the box `b` (px, own coordinates) in the zone `z`; never larger than `max`. */
export function fitInto(z, b, max = 1) {
  if (!(b?.w > 0) || !(b?.h > 0) || !z) return { k: 1, x: 0, y: 0 };
  const k = Math.min(max, z.w / b.w, z.h / b.h);
  return { k: Math.round(k * 1000) / 1000, x: Math.round(z.x + (z.w - b.w * k) / 2 - b.x * k), y: Math.round(z.y + (z.h - b.h * k) / 2 - b.y * k) };
}

/**
 * An event's window next to much text: what the box gives up so that the picture stays a picture.
 * @returns {0|1|2} 1 = the quote and the pair rows (`.lean`), 2 = the dogs' row, too (`.tight`)
 */
export function eventSqueeze({ winH, availW, vh, portrait = false }) {
  const r = portrait ? winH / availW : winH / (vh * 0.58);
  return r < 0.62 ? 2 : r < 0.86 ? 1 : 0;
}

// ---------- result chips ----------

/** Distinct rows of laid-out chips (`tops` = their offsetTop, ±3 px is one row). */
export function chipRows(tops) {
  const rows = [];
  for (const t of tops) if (!rows.some((r) => Math.abs(r - t) <= 3)) rows.push(t);
  return rows.length;
}

/**
 * Chips beyond the row cap fold into a 「+n」 toggle chip: the order in which to hide them — minor chips (e.g.
 * per-guest 💌 gifts) from the end first, then the others from the end; the first chip and chips flagged `keep`
 * (a total) always stay. `chips` = [{minor?, keep?}] in DOM order → indexes.
 */
export function chipHideOrder(chips) {
  const idx = chips.map((c, i) => i);
  return [
    ...idx.filter((i) => i > 0 && chips[i].minor && !chips[i].keep).reverse(),
    ...idx.filter((i) => i > 0 && !chips[i].minor && !chips[i].keep).reverse(),
  ];
}

/** Row cap for the chips on the window: one row on wide screens (the picture stays free), two on upright phones. */
export const chipRowCap = ({ vh, vw }) => (vh > vw ? 2 : 1);
