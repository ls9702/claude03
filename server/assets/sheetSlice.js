// Cutting a delivered picture that holds several drawings in a grid (3×3 expressions, 3×3 / 4×2 props) into its cells.
// Works on whole connected shapes, not on straight cuts: a shape that reaches over a cell border stays complete and belongs to the
// cell its centre is in. Pure (raw RGBA {data, w, h} in, raws out).
import { components, emptyRaw, resizeRaw } from './charaPipeline.js';

/** Alpha above this counts as drawn. */
const SOLID = 40;

/** Shrink a delivered sheet so that its longer side is ≤ `max` px (4K sheets need no more for the stored sizes). */
export async function limitSide(raw, max) {
  const k = max / Math.max(raw.w, raw.h);
  return k < 1 ? resizeRaw(raw, Math.round(raw.w * k), Math.round(raw.h * k)) : raw;
}

/**
 * @param {{data, w, h}} keyed  sheet with a transparent background
 * @param {[number, number]} grid  [columns, rows]
 * @param {{minArea?: number}} opts  smallest shape kept (px, default 0.004 % of a cell)
 * @returns {{cells: ({raw, box: {left, top, right, bottom}, origin: [x, y], shapes: number}|null)[], cellW, cellH, joined: number[]}}
 *   cells in reading order: `raw` = that cell's drawing cropped to `box` (sheet px), `origin` = the cell's top-left corner;
 *   null = empty cell; `joined` = indexes whose drawing is so big that two cells probably grew together.
 */
export function sliceGrid(keyed, [cols, rows], { minArea = null } = {}) {
  const { data, w, h } = keyed;
  const cellW = w / cols;
  const cellH = h / rows;
  const min = minArea ?? Math.max(12, cellW * cellH * 0.00004);
  const mask = new Uint8Array(w * h);
  for (let p = 0; p < mask.length; p++) mask[p] = data[p * 4 + 3] > SOLID ? 1 : 0;
  const { labels, comps: list } = components(mask, w, h);
  const cellOf = new Int16Array(list.length + 1).fill(-1);
  const boxes = Array.from({ length: cols * rows }, () => null);
  const shapes = new Array(cols * rows).fill(0);
  list.forEach((c) => {
    if (c.area < min) return;
    const cx = (c.minX + c.maxX) / 2;
    const cy = (c.minY + c.maxY) / 2;
    const n = Math.min(cols - 1, Math.floor(cx / cellW)) + cols * Math.min(rows - 1, Math.floor(cy / cellH));
    cellOf[c.id] = n;
    shapes[n]++;
    const b = boxes[n];
    boxes[n] = b ? { left: Math.min(b.left, c.minX), top: Math.min(b.top, c.minY), right: Math.max(b.right, c.maxX), bottom: Math.max(b.bottom, c.maxY) } : { left: c.minX, top: c.minY, right: c.maxX, bottom: c.maxY };
  });
  const joined = [];
  const cells = boxes.map((b, n) => {
    if (!b) return null;
    if (b.right - b.left > cellW * 1.35 || b.bottom - b.top > cellH * 1.35) joined.push(n);
    // two pixels of margin keep the soft edge around the solid shape
    const box = { left: Math.max(0, b.left - 2), top: Math.max(0, b.top - 2), right: Math.min(w - 1, b.right + 2), bottom: Math.min(h - 1, b.bottom + 2) };
    const raw = emptyRaw(box.right - box.left + 1, box.bottom - box.top + 1);
    for (let y = box.top; y <= box.bottom; y++) {
      for (let x = box.left; x <= box.right; x++) {
        const p = y * w + x;
        if (!data[p * 4 + 3]) continue;
        // soft edge pixels belong to the shape they touch; pixels of another cell's shape stay out
        let mine = labels[p] ? cellOf[labels[p]] === n : false;
        if (!labels[p]) {
          for (let dy = -2; dy <= 2 && !mine; dy++) for (let dx = -2; dx <= 2 && !mine; dx++) {
            const q = (y + dy) * w + x + dx;
            if (x + dx >= 0 && x + dx < w && y + dy >= 0 && y + dy < h && labels[q] && cellOf[labels[q]] === n) mine = true;
          }
        }
        if (mine) data.copy(raw.data, ((y - box.top) * raw.w + x - box.left) * 4, p * 4, p * 4 + 4);
      }
    }
    return { raw, box, origin: [Math.round((n % cols) * cellW), Math.round(Math.floor(n / cols) * cellH)], shapes: shapes[n] };
  });
  return { cells, cellW, cellH, joined };
}

/** Only the biggest connected shape of a drawing (the figure without the heart / sweat drops beside it). */
export function mainShape(raw) {
  const mask = new Uint8Array(raw.w * raw.h);
  for (let p = 0; p < mask.length; p++) mask[p] = raw.data[p * 4 + 3] > SOLID ? 1 : 0;
  const { labels, comps } = components(mask, raw.w, raw.h);
  const big = comps.reduce((a, b) => (b.area > (a?.area ?? 0) ? b : a), null);
  const out = emptyRaw(raw.w, raw.h);
  if (big) for (let p = 0; p < mask.length; p++) if (labels[p] === big.id) raw.data.copy(out.data, p * 4, p * 4, p * 4 + 4);
  return out;
}

/** Clearly part of a magenta bar (soft edges included). */
const isBar = (r, g, b) => Math.min(r, b) - g > 90 && Math.abs(r - b) < 70;

/**
 * Panels (full pictures) between straight magenta bars: every grid line is looked up near its expected place as the band of columns /
 * rows that is mostly magenta; without a bar the even cut is used. Each panel is trimmed by a few pixels so that no pink edge stays.
 * @param {{data, w, h}} raw @param {[number, number]} grid [columns, rows]
 * @returns {{x, y, w, h}[]} in reading order
 */
export function slicePanels(raw, [cols, rows], { trim = 0.004 } = {}) {
  const { data, w, h } = raw;
  const share = (axis, k) => {
    const n = axis === 'x' ? h : w;
    let hit = 0;
    let all = 0;
    for (let i = 0; i < n; i += 3) {
      const p = (axis === 'x' ? i * w + k : k * w + i) * 4;
      all++;
      if (isBar(data[p], data[p + 1], data[p + 2])) hit++;
    }
    return hit / all;
  };
  const cuts = (axis, parts) => {
    const len = axis === 'x' ? w : h;
    const cell = len / parts;
    const pad = Math.max(2, Math.round(len * trim));
    const bars = [];
    for (let i = 0; i <= parts; i++) {
      const mid = Math.round(i * cell);
      const from = Math.max(0, Math.round(mid - cell * 0.18));
      const to = Math.min(len - 1, Math.round(mid + cell * 0.18));
      let a = null;
      let b = null;
      for (let k = from; k <= to; k++) if (share(axis, k) > 0.6) {
        a ??= k;
        b = k;
      }
      bars.push(a === null ? [Math.min(len, Math.max(0, mid)) - 1, Math.min(len, Math.max(0, mid))] : [a - 1, b + 1]);
    }
    return Array.from({ length: parts }, (_, i) => [Math.max(0, bars[i][1] + pad), Math.min(len - 1, bars[i + 1][0] - pad)]);
  };
  const xs = cuts('x', cols);
  const ys = cuts('y', rows);
  return ys.flatMap(([y0, y1]) => xs.map(([x0, x1]) => ({ x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 })));
}
