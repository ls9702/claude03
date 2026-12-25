// Cut-in fit math (pure: no DOM; node-tested in test/client-cutinFit.test.js).
//
// Layout (console party game): an illustration window on top, the dialogue box below it (narrower than the window), both always inside the
// screen beside / above the reaction bar at every size (320×568 … 1920×1080, phone landscape, TV). Sizes are written for a 1280×720 screen
// and multiplied by `uiScale` (css: calc(var(--u) * n)). The box keeps the height its text needs, the window takes the rest; decision
// buttons lie over the window (`optionLayout`). When even the smallest window leaves too little room the box body scrolls (`bodyCap`), and
// options that do not fit the window scroll inside it.
// cutin2d.js measures the DOM and applies the plan as css variables: --u, --ci-z, --ci-winw, --ci-winh, --ci-boxw, --ci-body-max,
// --ci-opt-max, --cast-h, --cast-b.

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
  castMin: 128, // portrait decisions: room for the characters above the options
});

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** Tall screens (phones, tablets held upright) stack everything at full width. */
export const isPortrait = ({ vw, vh }) => vh > vw * 1.05;

/** One design pixel (1280×720) on this screen. */
export function uiScale({ vw, vh }) {
  const u = isPortrait({ vw, vh }) ? clamp(vw / 600, 0.54, 1.3) : clamp(Math.min(vw / 1280, vh / 720), 0.52, 3);
  return Math.round(u * 1000) / 1000;
}

/** Width of the dialogue box for a window of `winW`: a little narrower than the window, never cramped. */
export function boxWidth({ winW, availW, u = 1, portrait = false }) {
  if (portrait) return Math.round(availW);
  return Math.round(Math.min(availW, Math.max(winW * 0.86, Math.min(FIT.boxW * u, winW), 520)));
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
  if (portrait) want = prompt ? Math.max(availW * 0.86, headH + optH + FIT.castMin) : Math.max(availW * FIT.portraitH, contentH);
  else want = prompt ? Math.max(FIT.winH * u, Math.min(FIT.promptH * u, headH + optH + 24 * u)) : FIT.winH * u;
  const h = Math.round(Math.max(min, Math.min(room, want)));
  // a decision on a phone held sideways takes the whole width: its cards cannot shrink any further
  const cap = prompt && u < 0.7 ? Infinity : FIT.winW * u * Math.max(1, Math.min(1.12, h / (FIT.winH * u)));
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
/**
 * Where the options lie on the window and the characters stand:
 *   side  character left, options in the right part (lists of pills, small cards) — the character stays fully visible
 *   duo   two figures at the edges (partner, chimera), options between them
 *   cards character left (a little smaller), a row of cards beside it
 *   over  options along the bottom, characters behind them (every portrait screen; card rows on phones held sideways)
 */
export function optionLayout(kind, { portrait = false, short = false, cards = false } = {}) {
  if (portrait) return 'over';
  if (DUO_KINDS.has(kind)) return 'duo';
  if (CARD_KINDS.has(kind) || cards) return short ? 'over' : 'cards';
  return 'side';
}

/** Free margin (px) at both sides of a decision window: the plate sticks out at the left, the round buttons stand at the right. */
export const promptMargin = ({ u, toolsW = 0 }) => Math.round(Math.max(88 * u + 8, toolsW + 20 * u + 10));

/**
 * Figure height and floor (px) in a decision window. Portrait / card rows: the characters are lifted so that their faces look over the options.
 */
export function castFit({ winH, optH = 0, headH = 0, layout = 'side', portrait = false }) {
  if (layout !== 'over') return { h: Math.round(winH * (layout === 'duo' ? 1 : layout === 'cards' ? 0.86 : 1.08)), b: Math.round(-winH * 0.05) };
  const free = Math.max(0, winH - optH - (portrait ? headH : 0)); // portrait: ears and hats stay below the plate
  // faces are in the upper 60 % of the figure box: the lower part may hide behind the options
  const h = clamp(free * (portrait ? 1.45 : 1.75), Math.min(winH * 0.5, 150), winH * (portrait ? 1 : 0.92));
  const b = clamp(winH - h * 0.94 - (portrait ? headH * 0.92 : 0), -winH * (portrait ? 0.2 : 0.06), optH);
  return { h: Math.round(h), b: Math.round(b) };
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
