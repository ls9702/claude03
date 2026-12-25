// Small texts that appear for a moment (gains beside the plate / the list, toasts) never cover something that carries information: they
// are measured, compared with everything visible and moved to the nearest free place.
//   freeSpot(size, starts, obstacles, {bounds, gap}) → {x, y}   pure, node-tested (test/client-hud-content.test.js)
//   floatStarts(…) → where a gain may stand, best place first (pure)
//   createFloats({root, layout, plateId, rowOf}) → {show(char, text, kind), clear()}
//   stampSpot(size, obstacles, view) → a free place for a stamp (pure)      placeStamp(node) → puts it there, false = none
//   stripSpot({measure, obstacles, view}) → the lowest free strip a text fits into (pure)      placeToast(node) → a toast on such a strip
import { rouletteRegion } from '../scene/math.js';

const hit = (a, b, gap) => a.x < b.x + b.w + gap && a.x + a.w + gap > b.x && a.y < b.y + b.h + gap && a.y + a.h + gap > b.y;

/**
 * @param {{w, h}} size
 * @param {{x, y, dir?: 'down'|'up', max?: number}[]} starts  tried in order; from each the box slides (at most `max` px) past what is in its way
 * @param {{x, y, w, h}[]} obstacles
 * @returns {{x, y, clear: boolean}}  the last start when nothing is free
 */
export function freeSpot(size, starts, obstacles, { bounds = null, gap = 5 } = {}) {
  let fallback = null;
  for (const s of starts) {
    const up = s.dir === 'up';
    const box = { x: s.x, y: s.y, w: size.w, h: size.h };
    if (bounds) box.x = Math.max(bounds.x, Math.min(box.x, bounds.x + bounds.w - box.w));
    fallback = { x: box.x, y: s.y, clear: false };
    for (let i = 0; i < 24; i++) {
      const o = obstacles.find((r) => hit(box, r, gap));
      if (!o) return { x: box.x, y: box.y, clear: true };
      box.y = up ? o.y - gap - box.h : o.y + o.h + gap;
      if (Math.abs(box.y - s.y) > (s.max ?? Infinity) || (bounds && (box.y < bounds.y || box.y + box.h > bounds.y + bounds.h))) break;
    }
  }
  return fallback ?? { x: 0, y: 0, clear: false };
}

/**
 * Starts of a gain. `plate` / `row` = rect of the character's plate or list row, `pins` = the row of pins of an upright phone.
 * wide / land: right below the plate, beside its cards and badges, else under them. Upright phones: under
 * the character's pin.
 */
export function floatStarts({ mode, size, plate = null, below = [], row = null, pins = null, view }) {
  if (mode === 'port') {
    const y = (pins ? pins.y + pins.h : plate ? plate.y + plate.h : 0) + 6;
    return [{ x: (row ? row.x + row.w / 2 : view.w / 2) - size.w / 2, y, max: 90 }]; // under its own pin (badges, news and the step pill make room: css)
  }
  if (!plate) return []; // (the list shows it in the row itself)
  const y = plate.y + plate.h + 5;
  const beside = Math.max(plate.x + plate.w * 0.45, ...below.filter((r) => r.y < y + size.h).map((r) => r.x + r.w + 12));
  return [{ x: beside, y, max: size.h * 1.5 }, { x: plate.x + 12, y }];
}

/** Rects of the visible elements of `selector`s. */
export function visibleRects(selectors, { root = document, skip = null } = {}) {
  const out = [];
  for (const n of root.querySelectorAll(selectors.join(','))) {
    if (n === skip) continue;
    const r = n.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) continue;
    const st = getComputedStyle(n);
    if (st.visibility === 'hidden' || Number(st.opacity) < 0.05) continue;
    out.push({ x: r.left, y: r.top, w: r.width, h: r.height });
  }
  return out;
}

/** What a small text must not cover on the board screen. */
const HUD_PARTS = ['.hud-plate', '.plate-cards > *', '.hud-badges > *', '.hud-clock', '.news-badge:not([hidden])', '.news-pop:not([hidden])', '.g-chars > li', '.hud-steps:not([hidden])', '.ev-banner:not([hidden])', '.b3-banner.show', '.news-flash:not([hidden])', '.trade-inbox:not([hidden]) > *', '.era-strip'];
/** The acting piece and its name on the 2D map. */
const PIECE = ['.pin.cur .pin-b', '.pin.cur .pin-n'];
const STRIP = '.track-scroll:not([hidden]) .track'; // the tiles of the 2D map
const ROW_PORT = ['.hud-badges > *', '.news-badge:not([hidden])', '.hud-steps:not([hidden])', '.mc-corner:not([hidden]) :is(.mc, .mc-bubble)']; // hidden while a gain stands there
const HUD_LOW = ['.hud-cmds:not([hidden]) > *', '.hud-wait:not([hidden])', '.bet-panel:not([hidden])', '.hud-keys > *', '.b3-sub', '.hud-tray:not([hidden])', '.skill-panel', '.mc-corner:not([hidden]) :is(.mc, .mc-bubble)', '.land-chip', '.rp-num', '.roulette-pop:not([hidden]) .rp-res'];

/** `signs` = the route signs of the 3D board (client px). */
export function createFloats({ root, layout, plateId, rowOf, signs = () => [] }) {
  const lane = document.createElement('div');
  lane.className = 'hud-gains';
  root.append(lane);
  return {
    show(char, text, kind) {
      const mode = layout().mode;
      const onPlate = plateId() === char.id;
      const row = onPlate && mode !== 'port' ? null : rowOf(char.id);
      if (!onPlate && !row) return; // the list has slid away
      if (row && mode !== 'port') return rowGain(row, text, kind);
      const f = document.createElement('span');
      f.className = `gc-float ${kind}`;
      f.textContent = text;
      f.style.animation = 'none';
      lane.append(f);
      const box = f.getBoundingClientRect();
      const size = { w: box.width, h: box.height };
      const rect = (sel) => visibleRects([sel], { root })[0] ?? null;
      const starts = floatStarts({ mode, size, view: { w: innerWidth, h: innerHeight }, plate: onPlate ? rect('.hud-plate') : null, below: visibleRects(['.plate-cards > *', '.hud-badges > *'], { root }), row: row ? visibleOne(row) : null, pins: mode === 'port' ? rect('.g-chars') : null });
      const spot = freeSpot(size, starts, [...visibleRects([...HUD_PARTS, ...HUD_LOW, ...PIECE, ...(mode === 'wide' ? [] : [STRIP])].filter((q) => mode !== 'port' || !ROW_PORT.includes(q))), ...signs(), ...[...lane.children].filter((n) => n !== f).map(placed)], { bounds: { x: 4, y: 4, w: innerWidth - 8, h: innerHeight - 8 }, gap: 3 });
      if (!spot.clear && (mode === 'port' || (mode === 'land' && visibleRects([STRIP], { root }).length))) return void f.remove(); // no room (a strip tells it): the pins and the log have the amounts
      f.dataset.box = JSON.stringify({ ...spot, ...size });
      f.style.cssText = `left:${Math.round(spot.x)}px;top:${Math.round(spot.y)}px;--k:${lane.children.length - 1}`;
      f.addEventListener('animationend', () => f.remove());
    },
    clear: () => lane.replaceChildren(),
  };
}

/** A gain of a character in the list stands where its name stands for a moment (css: `[data-gain]` hides the name); several of them in turn. */
const waiting = new WeakMap();
function rowGain(row, text, kind) {
  const queue = waiting.get(row) ?? [];
  queue.push({ text, kind });
  waiting.set(row, queue);
  if (queue.length > 1) return;
  const next = () => {
    const name = row.querySelector('.gc-name');
    if (!queue.length || !name || !row.isConnected) {
      queue.length = 0;
      row.removeAttribute('data-gain');
      return;
    }
    const [a, b] = [name.getBoundingClientRect(), row.getBoundingClientRect()];
    const zoom = b.width / (row.offsetWidth || b.width) || 1;
    const f = document.createElement('span');
    f.className = `gc-gain ${queue[0].kind}`;
    f.textContent = queue[0].text;
    f.style.cssText = `left:${(a.left - b.left) / zoom}px;top:${(a.top - b.top) / zoom}px;height:${a.height / zoom}px`;
    row.dataset.gain = '1';
    row.append(f);
    const room = (name.parentElement?.clientWidth ?? 0) - 2;
    if (room > 20 && f.offsetWidth > room) f.style.fontSize = `${Math.max(10, (14 * room) / f.offsetWidth)}px`;
    setTimeout(() => {
      f.remove();
      queue.shift();
      next();
    }, queue.length > 1 ? 700 : 1500);
  };
  next();
}
const visibleOne = (n) => {
  const r = n.getBoundingClientRect();
  return { x: r.left, y: r.top, w: r.width, h: r.height };
};
/** Where a float stands (its own animation moves it while it is measured). */
const placed = (n) => JSON.parse(n.dataset.box ?? '{"x":-99,"y":-99,"w":0,"h":0}');
/**
 * Places for a stamp that floats up over the board (its sender's piece is out of sight): the lowest free ones first, from a random x on.
 * @returns {{x, y}|null}
 */
export function stampSpot(size, obstacles, view, { rnd = Math.random, gap = 6 } = {}) {
  const cols = Math.max(1, Math.floor((view.w - 16) / Math.max(40, size.w / 2)));
  const from = Math.floor(rnd() * cols);
  for (let y = view.h - size.h - 14; y > view.h * 0.25; y -= size.h / 2)
    for (let i = 0; i < cols; i++) {
      const x = 8 + ((from + i) % cols) * ((view.w - 16 - size.w) / Math.max(1, cols - 1));
      if (!obstacles.some((o) => hit({ x, y, ...size }, o, gap))) return { x, y };
    }
  return null;
}
/** `crowd` = the pieces, pins and dogs of the 3D board (client px). */
export function placeStamp(node, { doc = document, crowd = null } = {}) {
  const size = { w: node.offsetWidth, h: node.offsetHeight };
  const obstacles = visibleRects([...HUD_PARTS, ...HUD_LOW, ...PIECE, '.reaction-bar', '.toast', '.floating'], { root: doc, skip: node });
  const mode = doc.querySelector('.game')?.dataset.wheel ?? 'hidden';
  if (mode !== 'hidden' && !doc.querySelector('.game .track-scroll:not([hidden])')) {
    const r = rouletteRegion(mode, innerWidth, innerHeight);
    obstacles.push({ x: r.x, y: r.y, w: r.size, h: r.size * 1.2 });
  }
  // (without them: the acting piece stands in the middle of the free part)
  if (crowd?.length) obstacles.push(...crowd);
  else obstacles.push({ x: innerWidth * 0.36, y: innerHeight * 0.3, w: innerWidth * 0.28, h: innerHeight * 0.4 });
  const at = stampSpot(size, obstacles, { w: innerWidth, h: innerHeight });
  if (!at) return false;
  node.classList.add('still');
  node.style.cssText = `left:${Math.round(at.x)}px;top:${Math.round(at.y)}px;bottom:auto`;
  return true;
}

/**
 * The lowest strip of the screen a text fits into: the bottom edge between the things that stand there, else the next strip above them.
 * `measure(maxWidth) → {w, h}`; pure otherwise.
 * @returns {{x, y, w, h, maxWidth}|null}
 */
export function stripSpot({ measure, obstacles, view, margin = 14, minW = 220, maxW = 600, gap = 8, top = 0 }) {
  let base = view.h - margin;
  for (let i = 0; i < 10 && base > top; i++) {
    let h = measure(maxW).h;
    let inBand = [];
    // twice: a narrower gap may need more lines, more lines may meet more things
    for (let n = 0; n < 2; n++) {
      inBand = obstacles.filter((o) => o.y < base + gap && o.y + o.h > base - h - gap).sort((a, b) => a.x - b.x);
      let best = null;
      let x = margin;
      for (const o of [...inBand, { x: view.w - margin + gap, w: 0 }]) {
        if (o.x - gap - x > (best?.w ?? 0)) best = { x, w: o.x - gap - x };
        x = Math.max(x, o.x + o.w + gap);
      }
      if (!best || best.w < minW) break;
      const maxWidth = Math.floor(Math.min(maxW, best.w));
      const box = measure(maxWidth);
      if (box.h <= h) {
        const mid = (view.w - box.w) / 2; // the middle of the screen when it is free
        return { x: Math.round(mid >= best.x && mid + box.w <= best.x + best.w ? mid : best.x + (best.w - box.w) / 2), y: base - box.h, ...box, maxWidth };
      }
      h = box.h;
    }
    const tops = inBand.map((o) => o.y).filter((y) => y < base);
    if (!tops.length) return null;
    base = Math.max(...tops) - gap;
  }
  return null;
}

/**
 * A toast on the board screen: a free strip at the bottom (called again while it is shown — commands and cards come and go). Over an open
 * sheet it takes the top strip and the sheet moves down by its height (`--toast-h`, css/status.css).
 */
/** What a toast keeps clear of while a cut-in is open: beside / below the dialogue box, else above the picture. */
const CUTIN_PARTS = ['.cutin .ci-win', '.cutin .ci-box', '.cutin .ci-who:not([hidden])', '.cutin .ci-plate > *', '.cutin .ci-tools > :not([hidden])', '.cutin .ci-card', '.rshow-skip:not([hidden])', '.trade-inbox:not([hidden])'];
/** … without a free place there: what else stands at the top edge of the picture (between the plate and the title tab, or in the title's row). */
const CUTIN_TOP = ['.cutin .ci-plate > *', '.cutin .ci-tag', '.cutin .ci-tools > button', '.cutin .ci-say > *', '.cutin .ci-options > *', '.rshow-skip:not([hidden])', '.trade-inbox:not([hidden])'];
export function placeToast(node, doc = document) {
  const body = doc.body;
  const sheet = visibleRects(['.g-modal:not([hidden]) > .g-sheet'], { root: doc })[0];
  const free = body.dataset.screen === 'game' && !sheet && !body.classList.contains('duel-open');
  const cutin = body.classList.contains('cutin-open');
  body.classList.toggle('toast-top', !!sheet);
  if (!free) {
    for (const k of ['top', 'bottom', 'left', 'right', 'maxWidth']) node.style[k] = '';
    body.style.setProperty('--toast-h', `${Math.round(node.offsetHeight)}px`);
    return;
  }
  const obstacles = visibleRects(cutin ? CUTIN_PARTS : [...HUD_PARTS, ...HUD_LOW, ...PIECE], { root: doc });
  const now = { x: node.offsetLeft, y: node.offsetTop, w: node.offsetWidth, h: node.offsetHeight };
  if (node.style.bottom && !obstacles.some((o) => hit(now, o, 0))) return; // still free: it stays
  node.style.left = '0';
  node.style.right = 'auto';
  const measure = (maxWidth) => {
    node.style.maxWidth = `${maxWidth}px`;
    return { w: node.offsetWidth, h: node.offsetHeight };
  };
  delete node.dataset.over;
  let spot = stripSpot({ measure, obstacles, view: { w: innerWidth, h: innerHeight }, minW: cutin ? 104 : Math.min(240, innerWidth * 0.55), top: cutin ? 0 : innerHeight * 0.4 });
  const pic = cutin && !(spot?.y > 3) ? visibleRects(['.cutin .ci-win'], { root: doc })[0] : null;
  if (pic) {
    node.dataset.over = '1';
    spot = stripSpot({ measure, obstacles: visibleRects(CUTIN_TOP, { root: doc }), view: { w: innerWidth, h: pic.y + 46 }, margin: 6, minW: 150, gap: 5 });
  }
  if (cutin && !(spot?.y > 0)) spot = null;
  if (spot) node.style.maxWidth = `${spot.maxWidth}px`;
  else node.style.maxWidth = '';
  node.style.top = spot ? 'auto' : '';
  node.style.left = spot ? `${spot.x}px` : '';
  node.style.right = spot ? 'auto' : '';
  node.style.bottom = spot ? `${Math.round(innerHeight - spot.y - spot.h)}px` : ''; // (a font that arrives late makes it grow upwards)
}
