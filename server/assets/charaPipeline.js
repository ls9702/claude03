// Chiikawa art pipeline (CH-2) — image steps for the hand-delivered character / prop / MC art (no Gemini API here).
//
//   keyBackdrop(raw)                    flat magenta → alpha: backdrop sampled from the corners (never exactly #FF00FF,
//                                       G 26–65 measured), flood-filled from the border so outlined interiors (a purple bow
//                                       tie, pink blush) stay opaque; enclosed backdrop holes are cleared by distance only
//   figureStats(raw)                    bbox, feet line, feet-band centre
//   familyFrom(stats, w, h)             ONE placement per reference family (normalised by the image height, so 896×1200 and
//                                       848×1264 takes map the same way): head-top → y 420 … feet → y 1303, centred on x 512
//   transformFor(family, w, h, stats)   that transform for one image (+ a translation correction when its own feet / centre
//                                       deviate by more than 2 % / 3 % of the image height — logged by the importer)
//   placeOnCanvas(raw, t, {res})        → the 1024×1536 logical canvas stored at `res` (0.75 → 768×1152)
//   extractArms(base, body)             base − noarms diff → both arms in one layer + pivots (shoulder joints) + hand tips
//   extractOverlay(edit, base, {box})   edit − base diff inside a box (registered ±4 px, opened, dilated, holes filled):
//                                       the edit's own pixels, so they cover the old eyes / mouth; + changed-pixel stats
//   cleanRim(raw)                      magenta cast on edges without an outline → the colour further inside
//   ownFamily(raw)                     placement of a character by its OWN drawing (head top between the ears → y 420, feet → y 1303)
//   measureAnchors(raw)                 head top / eye line / mouth / chin / hands / back → prop anchors in logical
//                                       coordinates (the head inside a mane, sleepy eyes instead of the blush hatches)
//   normalizeSheet(raw, {grid, targetHeight})  2×2 sheet → frames keyed, uniformly scaled (median frame height = the
//                                       character's base height), feet bottom-aligned on y 1303, centred — every cell is the
//                                       whole logical canvas, so a frame drops in for the base figure
//   normalizeProp(buffer, {slot})       white → alpha, trim, ≤ 384 px, anchor (attach point) + scale per slot
import sharp from 'sharp';
import { alphaBBox, estimateShift, removeSmallComponents, sampleBackground, toRaw, trim, whiteToAlpha } from './postprocess.js';

/** The shared character canvas (public/js/shared/roster.js CANVAS + roster anchors of the reference character). */
export const CANVAS = Object.freeze({ w: 1024, h: 1536, cx: 512, feetY: 1303, headTop: 420 });
/** Stored resolution of character images relative to the logical canvas (768×1152 ≈ the source figure's own size). */
export const CHARA_RES = 0.75;
/** Stored resolution of sprite-sheet cells (shown only for a second → smaller). */
export const SHEET_RES = 0.5;

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const r1 = (v) => Math.round(v * 10) / 10;
const r4 = (v) => Math.round(v * 10000) / 10000;
/** [r, g, b] → '#rrggbb' */
export const hex = (c) => `#${c.map((v) => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, '0')).join('')}`;

function hueSat(r, g, b) {
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  const d = mx - mn;
  if (!d) return [0, 0];
  let h;
  if (mx === r) h = ((g - b) / d) % 6;
  else if (mx === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [(h * 60 + 360) % 360, d / mx];
}

export const rawOf = async (buffer) => toRaw(buffer);
export const rawToSharp = ({ data, w, h }) => sharp(Buffer.from(data.buffer, data.byteOffset, data.byteLength), { raw: { width: w, height: h, channels: 4 } });
export const rawToPng = (raw) => rawToSharp(raw).png().toBuffer();
export const emptyRaw = (w, h) => ({ data: Buffer.alloc(w * h * 4), w, h });

// ---------- keying ----------

/**
 * Magenta backdrop → alpha (returns a new raw). Backdrop = median of the four corners.
 * @param {{data, w, h}} src
 * @param {{hard?, soft?, hueKill?, hueSoft?, minSat?, minArea?, bg?}} opts
 */
export function keyBackdrop(src, { hard = 26, soft = 66, hueKill = 12, hueSoft = 20, minSat = 0.45, minArea = 30, bg = null } = {}) {
  const { w, h } = src;
  const data = Buffer.from(src.data);
  const b = bg ?? sampleBackground(data, w, h);
  const [bh, bs] = hueSat(b.r, b.g, b.b);
  const useHue = bs > 0.35;
  const n = w * h;
  const dist = new Float32Array(n);
  const hueA = new Float32Array(n).fill(1);
  for (let p = 0; p < n; p++) {
    const i = p * 4;
    const r = data[i];
    const g = data[i + 1];
    const bl = data[i + 2];
    dist[p] = Math.sqrt((r - b.r) ** 2 + (g - b.g) ** 2 + (bl - b.b) ** 2);
    if (useHue) {
      const [hh, ss] = hueSat(r, g, bl);
      if (ss > minSat) {
        const hd = Math.min(Math.abs(hh - bh), 360 - Math.abs(hh - bh));
        hueA[p] = hd < hueKill ? 0 : hd < hueSoft ? (hd - hueKill) / (hueSoft - hueKill) : 1;
      }
    }
  }
  const bgLike = (p) => dist[p] < soft || hueA[p] < 1;
  const region = new Uint8Array(n);
  const stack = new Int32Array(n);
  let sp = 0;
  const push = (p) => {
    if (!region[p] && bgLike(p)) {
      region[p] = 1;
      stack[sp++] = p;
    }
  };
  for (let x = 0; x < w; x++) {
    push(x);
    push((h - 1) * w + x);
  }
  for (let y = 0; y < h; y++) {
    push(y * w);
    push(y * w + w - 1);
  }
  while (sp) {
    const p = stack[--sp];
    const x = p % w;
    if (x > 0) push(p - 1);
    if (x < w - 1) push(p + 1);
    if (p >= w) push(p - w);
    if (p < n - w) push(p + w);
  }
  for (let p = 0; p < n; p++) {
    const i = p * 4;
    let a;
    const d = dist[p];
    if (region[p]) {
      a = Math.min(d <= hard ? 0 : d >= soft ? 1 : (d - hard) / (soft - hard), hueA[p]);
      if (useHue && hueA[p] < 1 && d > hard) {
        // the soft edge of a dark pen line is dark backdrop colour: how dark it is tells how much line covers it
        const ink = 1 - Math.min(1, Math.min(data[i] / Math.max(1, b.r), data[i + 2] / Math.max(1, b.b)));
        if (ink > a && ink > 0.12) {
          a = Math.min(ink, data[i + 3] / 255);
          for (const [c, back] of [[0, b.r], [1, b.g], [2, b.b]]) data[i + c] = clamp(Math.round((data[i + c] - (1 - ink) * back) / ink), 0, 255);
          data[i + 3] = Math.round(a * 255);
          continue;
        }
      }
    } else a = d <= hard ? 0 : 1; // enclosed backdrop holes (between an arm and the body) vs. the character
    a = Math.min(a, data[i + 3] / 255);
    if (a > 0 && a < 1) {
      const g = data[i + 1];
      data[i] = Math.round(data[i] * a + g * (1 - a));
      data[i + 2] = Math.round(data[i + 2] * a + g * (1 - a));
    }
    data[i + 3] = Math.round(a * 255);
  }
  removeSmallComponents(data, w, h, minArea);
  return { data, w, h, bg: b };
}

// ---------- measurement ----------

/** Figure bbox, feet line (bbox bottom + 1) and the centre of the feet band (bottom 10 % of the figure). */
export function figureStats(raw, thr = 128) {
  const { data, w, h } = raw;
  const bbox = alphaBBox(data, w, h, thr);
  if (!bbox) return null;
  const band = Math.max(3, Math.round(bbox.height * 0.1));
  // middle of the feet: the median of the row middles (a tail that hangs into the band touches only a few rows)
  const mids = [];
  for (let y = bbox.bottom - band; y <= bbox.bottom; y++) {
    let minX = w;
    let maxX = -1;
    for (let x = bbox.left; x <= bbox.right; x++) {
      if (data[(y * w + x) * 4 + 3] > thr) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
      }
    }
    if (maxX >= 0) mids.push((minX + maxX + 1) / 2);
  }
  mids.sort((p, q) => p - q);
  return { bbox, top: bbox.top, feetY: bbox.bottom + 1, cx: mids[mids.length >> 1], height: bbox.height, width: bbox.width };
}

/**
 * Normalised placement of a reference family from its base image: `unit` = logical units per source image height,
 * `cx` = feet centre offset from the image centre (in image heights), `feet` = feet line (fraction of the height).
 */
export function familyFrom(stats, w, h, canvas = CANVAS) {
  return { unit: r4(((canvas.feetY - canvas.headTop) * h) / stats.height), cx: r4((stats.cx - w / 2) / h), feet: r4(stats.feetY / h) };
}

/** Highest y a figure may reach: the renderer's full-figure view (chara.js FULL_VIEW) starts at y 150. */
const VIEW_TOP = 164;
const MAX_ZOOM = 1.2;
/** Which of the band's column tops is the head top: a low one — the gap between two long ears can be narrower than the band. */
const HEAD_TOP_Q = 0.85;
/** First opaque row of a figure on its centre line (a band around the feet centre) = the head top between the ears. */
export function headTopRow(raw, stats = figureStats(raw)) {
  if (!stats) return null;
  const { data, w } = raw;
  const { bbox } = stats;
  const band = Math.max(2, Math.round(bbox.width * 0.04));
  const tops = [];
  for (let x = Math.max(0, Math.round(stats.cx - band)); x <= Math.min(w - 1, Math.round(stats.cx + band)); x++) {
    for (let y = bbox.top; y <= bbox.bottom; y++) {
      if (data[(y * w + x) * 4 + 3] > 128) {
        tops.push(y);
        break;
      }
    }
  }
  tops.sort((a, b) => a - b);
  return tops.length ? tops[Math.floor((tops.length - 1) * HEAD_TOP_Q)] : bbox.top;
}

/**
 * Placement of a base by its own drawing (characters drawn from their own reference picture have their own proportions):
 * head top between the ears → CANVAS.headTop, feet → CANVAS.feetY, feet centre → CANVAS.cx; smaller only when long ears or
 * a big tail would leave the canvas. Same shape as `familyFrom`.
 */
export function ownFamily(raw, canvas = CANVAS, { margin = 16, top: highest = VIEW_TOP } = {}) {
  const st = figureStats(raw);
  if (!st) return null;
  const cx = midline(raw, st);
  const top = headTopRow(raw, { ...st, cx });
  let k = (canvas.feetY - canvas.headTop) / Math.max(1, st.feetY - top);
  k = Math.min(k, (canvas.feetY - highest) / Math.max(1, st.feetY - st.bbox.top));
  // a big tail: stored small enough for the canvas, drawn larger again by the renderer (`zoom`) so that the body matches the
  // others — the tail may stick out by ≈ 100 units
  const want = k;
  k = Math.min(k, (canvas.w / 2 - margin) / Math.max(1, cx - st.bbox.left, st.bbox.right - cx));
  const zoom = Math.round(Math.min(MAX_ZOOM, want / k) * 100) / 100;
  return { unit: r4(k * raw.h), cx: r4((cx - raw.w / 2) / raw.h), feet: r4(st.feetY / raw.h), fx: r4((st.cx - raw.w / 2) / raw.h), ...(zoom > 1.01 ? { zoom } : {}) };
}

/**
 * Clean the rim of a keyed figure (on a copy): edge pixels that still carry a magenta cast (anti-aliasing against the backdrop,
 * visible on parts without an outline) take the colour of the nearest solid pixel further inside. Alpha stays.
 */
export function cleanRim(raw, { depth = 4, cast = 6 } = {}) {
  const { w, h } = raw;
  const n = w * h;
  const data = Buffer.from(raw.data);
  let deep = new Uint8Array(n);
  for (let p = 0; p < n; p++) deep[p] = data[p * 4 + 3] >= 250 ? 1 : 0;
  deep = morph(deep, w, h, depth, false);
  const magenta = (d, i) => Math.min(d[i], d[i + 2]) - d[i + 1];
  const R = depth * 2 + 1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = y * w + x;
      if (deep[p] || raw.data[p * 4 + 3] === 0) continue;
      let best = -1;
      let bd = Infinity;
      for (let dy = -R; dy <= R; dy++) {
        for (let dx = -R; dx <= R; dx++) {
          const d = dx * dx + dy * dy;
          if (d >= bd || x + dx < 0 || y + dy < 0 || x + dx >= w || y + dy >= h || !deep[p + dy * w + dx]) continue;
          bd = d;
          best = p + dy * w + dx;
        }
      }
      if (best < 0 || magenta(raw.data, p * 4) <= Math.max(0, magenta(raw.data, best * 4)) + cast) continue;
      const luma = (i) => raw.data[i] * 0.3 + raw.data[i + 1] * 0.59 + raw.data[i + 2] * 0.11;
      if (luma(best * 4) - luma(p * 4) > 70) {
        // a pen line thinner than `depth` (a sweat drop): the inside is not its colour → only take the cast away
        const extra = magenta(raw.data, p * 4);
        data[p * 4] = Math.max(raw.data[p * 4 + 1], raw.data[p * 4] - extra);
        data[p * 4 + 2] = Math.max(raw.data[p * 4 + 1], raw.data[p * 4 + 2] - extra);
        continue;
      }
      for (let c = 0; c < 3; c++) data[p * 4 + c] = raw.data[best * 4 + c];
    }
  }
  return { data, w, h };
}

/** Middle of the face = halfway between the eyes (a big tail or a turned foot moves the feet centre); else the feet centre. */
export function midline(raw, stats = figureStats(raw)) {
  if (!stats) return null;
  const { bbox, cx } = stats;
  const line = sampleLine(raw);
  if (!line) return cx;
  const { list } = faceInk(raw, line, { y0: bbox.top, y1: Math.round(bbox.top + bbox.height * 0.75) });
  const pair = findEyes(list, { cx: null, headW: bbox.width, figH: bbox.height });
  return pair ? (pair.a.cx + pair.b.cx) / 2 : cx;
}

/**
 * The family transform for one image (w × h): logical = C + (src − a) · k. With `stats` (the image's own figure),
 * the anchor is moved onto the image's own feet / centre when they deviate by more than tolY / tolX image heights.
 * @returns {{k, ax, ay, dev: {x, y}, corrected: {x: boolean, y: boolean}}}
 */
export function transformFor(family, w, h, stats = null, { tolX = 0.03, tolY = 0.02 } = {}) {
  const k = family.unit / h;
  let ax = w / 2 + family.cx * h;
  let ay = family.feet * h;
  const dev = { x: 0, y: 0 };
  const corrected = { x: false, y: false };
  if (stats) {
    const fx = w / 2 + (family.fx ?? family.cx) * h; // where this family's feet stand (a face can sit beside them)
    dev.x = r4((stats.cx - fx) / h);
    dev.y = r4((stats.feetY - ay) / h);
    if (Math.abs(dev.x) > tolX) {
      ax += stats.cx - fx;
      corrected.x = true;
    }
    if (Math.abs(dev.y) > tolY) {
      ay = stats.feetY;
      corrected.y = true;
    }
  }
  return { k, ax, ay, dev, corrected };
}

/** The family actually applied by a transform (stored on a base so its edits reuse it). */
export const familyOfTransform = (t, w, h) => ({ unit: r4(t.k * h), cx: r4((t.ax - w / 2) / h), feet: r4(t.ay / h) });

/** Blit `src` (raw) at integer (left, top) into a new W×H raw, clipping overflow. */
export function blit(src, W, H, left, top) {
  const out = Buffer.alloc(W * H * 4);
  const sx = Math.max(0, -left);
  const sy = Math.max(0, -top);
  const dx = Math.max(0, left);
  const dy = Math.max(0, top);
  const vw = Math.min(src.w - sx, W - dx);
  const vh = Math.min(src.h - sy, H - dy);
  for (let y = 0; y < vh; y++) {
    const s0 = ((sy + y) * src.w + sx) * 4;
    src.data.copy ? src.data.copy(out, ((dy + y) * W + dx) * 4, s0, s0 + vw * 4) : out.set(src.data.subarray(s0, s0 + vw * 4), ((dy + y) * W + dx) * 4);
  }
  return { data: out, w: W, h: H };
}

/** Resize a raw image (sharp, premultiplied alpha). */
export async function resizeRaw(raw, w, h) {
  const { data, info } = await rawToSharp(raw).resize(Math.max(1, w), Math.max(1, h), { kernel: 'lanczos3', fit: 'fill' }).raw().toBuffer({ resolveWithObject: true });
  return { data, w: info.width, h: info.height };
}

/** Place a keyed source on the logical canvas (stored at `res`). */
export async function placeOnCanvas(raw, t, { res = CHARA_RES, canvas = CANVAS } = {}) {
  const s = t.k * res;
  const scaled = await resizeRaw(raw, Math.round(raw.w * s), Math.round(raw.h * s));
  const W = Math.round(canvas.w * res);
  const H = Math.round(canvas.h * res);
  return blit(scaled, W, H, Math.round(canvas.cx * res - t.ax * s), Math.round(canvas.feetY * res - t.ay * s));
}

// ---------- binary masks ----------

/** Square (2r+1)² max (dilate) / min (erode) filter, separable. */
export function morph(mask, w, h, r, dilate) {
  if (r <= 0) return mask;
  const tmp = new Uint8Array(w * h);
  const out = new Uint8Array(w * h);
  const want = dilate ? 1 : 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let v = dilate ? 0 : 1;
      for (let k = Math.max(0, x - r); k <= Math.min(w - 1, x + r); k++) {
        if (mask[y * w + k] === want) {
          v = want;
          break;
        }
      }
      tmp[y * w + x] = v;
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let v = dilate ? 0 : 1;
      for (let k = Math.max(0, y - r); k <= Math.min(h - 1, y + r); k++) {
        if (tmp[k * w + x] === want) {
          v = want;
          break;
        }
      }
      out[y * w + x] = v;
    }
  }
  return out;
}

/** Connected components (8-connectivity) of a mask → {labels, comps: [{id, area, sx, sy, minX, maxX, minY, maxY}]}. */
export function components(mask, w, h) {
  const labels = new Int32Array(w * h);
  const comps = [];
  const stack = new Int32Array(w * h);
  for (let start = 0; start < w * h; start++) {
    if (!mask[start] || labels[start]) continue;
    const id = comps.length + 1;
    const c = { id, area: 0, sx: 0, sy: 0, minX: w, maxX: -1, minY: h, maxY: -1 };
    let sp = 0;
    stack[sp++] = start;
    labels[start] = id;
    while (sp) {
      const p = stack[--sp];
      const x = p % w;
      const y = (p - x) / w;
      c.area++;
      c.sx += x;
      c.sy += y;
      if (x < c.minX) c.minX = x;
      if (x > c.maxX) c.maxX = x;
      if (y < c.minY) c.minY = y;
      if (y > c.maxY) c.maxY = y;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= w || (!dx && !dy)) continue;
          const q = yy * w + xx;
          if (mask[q] && !labels[q]) {
            labels[q] = id;
            stack[sp++] = q;
          }
        }
      }
    }
    c.cx = c.sx / c.area;
    c.cy = c.sy / c.area;
    comps.push(c);
  }
  return { labels, comps };
}

/** Fill holes of a mask (background regions not connected to the image border). */
export function fillHoles(mask, w, h) {
  const out = Uint8Array.from(mask);
  const seen = new Uint8Array(w * h);
  const stack = new Int32Array(w * h);
  let sp = 0;
  const push = (p) => {
    if (!seen[p] && !mask[p]) {
      seen[p] = 1;
      stack[sp++] = p;
    }
  };
  for (let x = 0; x < w; x++) {
    push(x);
    push((h - 1) * w + x);
  }
  for (let y = 0; y < h; y++) {
    push(y * w);
    push(y * w + w - 1);
  }
  while (sp) {
    const p = stack[--sp];
    const x = p % w;
    if (x > 0) push(p - 1);
    if (x < w - 1) push(p + 1);
    if (p >= w) push(p - w);
    if (p < w * h - w) push(p + w);
  }
  for (let p = 0; p < w * h; p++) if (!mask[p] && !seen[p]) out[p] = 1;
  return out;
}

const colorDist = (a, i, b, j) => Math.sqrt((a[i] - b[j]) ** 2 + (a[i + 1] - b[j + 1]) ** 2 + (a[i + 2] - b[j + 2]) ** 2);

/** Pixels of `src` on `mask` (everything else transparent). */
function pick(src, mask) {
  const out = Buffer.alloc(src.w * src.h * 4);
  for (let p = 0; p < src.w * src.h; p++) {
    if (!mask[p]) continue;
    const i = p * 4;
    out[i] = src.data[i];
    out[i + 1] = src.data[i + 1];
    out[i + 2] = src.data[i + 2];
    out[i + 3] = src.data[i + 3];
  }
  return { data: out, w: src.w, h: src.h };
}

/** Shift a raw image by (dx, dy) so that out(x, y) = src(x + dx, y + dy). */
export function shiftRaw(src, dx, dy) {
  if (!dx && !dy) return src;
  const { w, h } = src;
  const out = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) {
    const sy = y + dy;
    if (sy < 0 || sy >= h) continue;
    for (let x = 0; x < w; x++) {
      const sx = x + dx;
      if (sx < 0 || sx >= w) continue;
      const i = (y * w + x) * 4;
      const j = (sy * w + sx) * 4;
      out[i] = src.data[j];
      out[i + 1] = src.data[j + 1];
      out[i + 2] = src.data[j + 2];
      out[i + 3] = src.data[j + 3];
    }
  }
  return { data: out, w, h };
}

/** Registration of an edit onto its base (small integer shift), only when it clearly helps. */
export function registerEdit(edit, base, { maxShift = 4, exclude = null } = {}) {
  const s = estimateShift(base.data, edit.data, base.w, base.h, exclude, { maxShift });
  const helps = (s.dx || s.dy) && s.cost < s.baseCost * 0.8;
  return helps ? { dx: s.dx, dy: s.dy, gain: s.baseCost - s.cost } : { dx: 0, dy: 0, gain: 0 };
}

// ---------- arms ----------

/**
 * Both arms = base pixels that differ from the arm-less body (alpha or colour), opened to drop 1-px outline jitter; the
 * largest component on each side of the centre is an arm. Pivot = centre of the arm's contact with the body (shoulder
 * joint), hand = 80 % of the way from the pivot to the farthest arm pixel. Coordinates in the image's own pixels.
 * @returns {{arms: raw, pivots: {armL, armR}, hands: {handL, handR}, areas: number[], found: number}}
 */
export function extractArms(base, body, { thr = 64, cx = base.w / 2 } = {}) {
  const { w, h } = base;
  const n = w * h;
  let mask = new Uint8Array(n);
  for (let p = 0; p < n; p++) {
    const i = p * 4;
    const ab = base.data[i + 3];
    const an = body.data[i + 3];
    if (ab > 128 && (an <= 128 || colorDist(base.data, i, body.data, i) > thr)) mask[p] = 1;
    else if (ab > 40 && an < ab - 90) mask[p] = 1;
  }
  mask = morph(morph(mask, w, h, 1, false), w, h, 1, true);
  const { labels, comps } = components(mask, w, h);
  const minArea = Math.max(40, n * 0.0006);
  const big = comps.filter((c) => c.area >= minArea);
  const left = big.filter((c) => c.cx < cx).sort((a, b) => b.area - a.area)[0] ?? null;
  const right = big.filter((c) => c.cx >= cx).sort((a, b) => b.area - a.area)[0] ?? null;
  const keep = new Set([left?.id, right?.id].filter(Boolean));
  let sel = new Uint8Array(n);
  for (let p = 0; p < n; p++) if (keep.has(labels[p])) sel[p] = 1;
  // anti-aliased rim: grow by one pixel inside the base's own alpha
  const grown = morph(sel, w, h, 1, true);
  for (let p = 0; p < n; p++) if (grown[p] && base.data[p * 4 + 3] > 8 && !(body.data[p * 4 + 3] > 200 && colorDist(base.data, p * 4, body.data, p * 4) < 24)) sel[p] = 1;
  // only what sticks out of the arm-less body: at rest the body's own outline shows as a thin crease at the shoulder,
  // and a raised arm never drags a white patch of the junction over the body outline (measured: notches otherwise)
  for (let p = 0; p < n; p++) if (body.data[p * 4 + 3] > 128) sel[p] = 0;
  const arms = pick(base, sel);
  // shoulder contact: arm pixels next to the body (opaque in the arm-less image)
  let bodyMask = new Uint8Array(n);
  for (let p = 0; p < n; p++) bodyMask[p] = body.data[p * 4 + 3] > 128 ? 1 : 0;
  bodyMask = morph(bodyMask, w, h, 2, true);
  const pivots = {};
  const hands = {};
  for (const [side, c] of [['L', left], ['R', right]]) {
    if (!c) continue;
    let sx = 0;
    let sy = 0;
    let k = 0;
    for (let y = c.minY; y <= c.maxY; y++) {
      for (let x = c.minX; x <= c.maxX; x++) {
        const p = y * w + x;
        if (labels[p] === c.id && bodyMask[p]) {
          sx += x;
          sy += y;
          k++;
        }
      }
    }
    // no contact found → the innermost band of the arm
    if (!k) {
      const inner = side === 'L' ? c.maxX : c.minX;
      for (let y = c.minY; y <= c.maxY; y++) {
        for (let x = Math.max(c.minX, inner - 6); x <= Math.min(c.maxX, inner + 6); x++) {
          if (labels[y * w + x] === c.id) {
            sx += x;
            sy += y;
            k++;
          }
        }
      }
    }
    const pv = [sx / k, sy / k];
    let far = pv;
    let best = -1;
    for (let y = c.minY; y <= c.maxY; y++) {
      for (let x = c.minX; x <= c.maxX; x++) {
        if (labels[y * w + x] !== c.id) continue;
        const d = (x - pv[0]) ** 2 + (y - pv[1]) ** 2;
        if (d > best) {
          best = d;
          far = [x, y];
        }
      }
    }
    pivots[`arm${side}`] = pv.map(r1);
    hands[`hand${side}`] = [r1(pv[0] + (far[0] - pv[0]) * 0.8), r1(pv[1] + (far[1] - pv[1]) * 0.8)];
  }
  return { arms, pivots, hands, areas: [left?.area ?? 0, right?.area ?? 0], found: keep.size };
}

// ---------- overlays ----------

/**
 * Overlay of an edit over its base: changed pixels (alpha flip or colour distance > thr) after registration, opened by
 * `open`, specks < minArea dropped, limited to `box`, dilated by `grow`, holes filled → the edit's pixels on that mask.
 * `strong` (with a low `thr`, for soft glows): a changed area only counts when it holds a pixel that differs by more than this.
 * `rim`: changes that stay within this many pixels of the base's silhouette edge are redrawing jitter of the outline → dropped.
 * `strokes`: a pen stroke (dark shape of the edit or the base, at most this many pixels) that is touched is taken over whole.
 * `changed` counts changed pixels inside / outside the box and `erased` ones (drawn in the base, empty in the edit: an overlay
 * cannot take them away) (the importer turns a body-wide change into a full swap).
 * @param {{data, w, h}} edit
 * @param {{data, w, h}} base
 * @param {{box?: {left, top, right, bottom}, thr?, open?, grow?, minArea?, register?, maxShift?}} opts
 */
export function extractOverlay(edit, base, { box = null, thr = 56, strong = 0, open = 1, grow = 4, minArea = 12, register = true, maxShift = 4, strokes = 0, rim = 0 } = {}) {
  const { w, h } = base;
  const n = w * h;
  const shift = register ? registerEdit(edit, base, { maxShift }) : { dx: 0, dy: 0 };
  const e = shiftRaw(edit, shift.dx, shift.dy);
  let changed = new Uint8Array(n);
  const sure = strong > thr ? new Uint8Array(n) : null;
  for (let p = 0; p < n; p++) {
    const i = p * 4;
    const ae = e.data[i + 3] > 128;
    const ab = base.data[i + 3] > 128;
    const d = ae !== ab ? Infinity : ae ? colorDist(e.data, i, base.data, i) : 0;
    if (d > thr) changed[p] = 1;
    if (sure && d > strong) sure[p] = 1;
  }
  if (open) changed = morph(morph(changed, w, h, open, false), w, h, open, true);
  const { labels, comps } = components(changed, w, h);
  const small = new Set(comps.filter((c) => c.area < minArea).map((c) => c.id));
  if (sure) {
    const hits = new Uint32Array(comps.length + 1);
    for (let p = 0; p < n; p++) if (sure[p]) hits[labels[p]]++;
    for (const c of comps) if (hits[c.id] < minArea) small.add(c.id);
  }
  if (rim) {
    const solid = new Uint8Array(n);
    for (let p = 0; p < n; p++) solid[p] = base.data[p * 4 + 3] > 128 ? 1 : 0;
    const inner = morph(solid, w, h, rim, false);
    const outer = morph(solid, w, h, 3, true);
    const onRim = new Uint32Array(comps.length + 1);
    for (let p = 0; p < n; p++) if (changed[p] && outer[p] && !inner[p]) onRim[labels[p]]++;
    for (const c of comps) if (onRim[c.id] > c.area * 0.6) small.add(c.id);
  }
  const inBox = (x, y) => !box || (x >= box.left && x <= box.right && y >= box.top && y <= box.bottom);
  let inside = 0;
  let outside = 0;
  let erased = 0;
  let mask = new Uint8Array(n);
  for (let p = 0; p < n; p++) {
    if (!changed[p] || small.has(labels[p])) continue;
    if (base.data[p * 4 + 3] > 128 && e.data[p * 4 + 3] <= 128) erased++;
    const x = p % w;
    const y = (p - x) / w;
    if (inBox(x, y)) {
      inside++;
      mask[p] = 1;
    } else outside++;
  }
  if (strokes) {
    const near = morph(mask, w, h, 2, true);
    for (const src of [e, base]) {
      const dark = new Uint8Array(n);
      for (let p = 0; p < n; p++) if (src.data[p * 4 + 3] > 128 && src.data[p * 4] + src.data[p * 4 + 1] + src.data[p * 4 + 2] < 420) dark[p] = 1;
      const ink = components(dark, w, h);
      const touched = new Uint8Array(ink.comps.length + 1);
      for (let p = 0; p < n; p++) if (near[p] && ink.labels[p]) touched[ink.labels[p]] = 1;
      for (const c of ink.comps) if (c.area > strokes) touched[c.id] = 0; // the outline of the head
      for (let p = 0; p < n; p++) if (touched[ink.labels[p]]) mask[p] = 1;
    }
  }
  mask = fillHoles(morph(mask, w, h, grow, true), w, h);
  for (let p = 0; p < n; p++) if (mask[p] && e.data[p * 4 + 3] === 0 && base.data[p * 4 + 3] === 0) mask[p] = 0;
  return { overlay: pick(e, mask), shift, changed: { inside, outside, total: inside + outside, erased }, edited: e };
}

// ---------- the same head on another body ----------

/**
 * Lay the head of a redrawn figure over the head of the base (some sheets come back with the same head on a differently
 * proportioned body): the scale and offset `{sx, sy, tx, ty, error}` with base(x, y) ≈ cell((x − tx) / sx, (y − ty) / sy) inside
 * `box` (px of the base, its head from the crown to the chin). `error` = mean difference 0..255 there (one pixel counts at most
 * 90, so another expression doesn't pull the helmet out of place). `from`: settle from a known answer instead of trying every size.
 */
export function alignHead(cell, base, box, { from = null } = {}) {
  const lum = (raw) => {
    const out = new Float32Array(raw.w * raw.h);
    for (let p = 0; p < out.length; p++) {
      const i = p * 4;
      const a = raw.data[i + 3] / 255;
      out[p] = (raw.data[i] * 0.3 + raw.data[i + 1] * 0.59 + raw.data[i + 2] * 0.11) * a + 255 * (1 - a);
    }
    return out;
  };
  const A = lum(base);
  const B = lum(cell);
  const at = (x, y) => {
    if (x < 0 || y < 0 || x >= cell.w - 1 || y >= cell.h - 1) return 255;
    const x0 = x | 0;
    const y0 = y | 0;
    const fx = x - x0;
    const fy = y - y0;
    const p = y0 * cell.w + x0;
    return (B[p] * (1 - fx) + B[p + 1] * fx) * (1 - fy) + (B[p + cell.w] * (1 - fx) + B[p + cell.w + 1] * fx) * fy;
  };
  const cost = (sx, sy, tx, ty, step) => {
    let sum = 0;
    let n = 0;
    for (let y = box.top; y <= box.bottom; y += step) {
      for (let x = box.left; x <= box.right; x += step) {
        sum += Math.min(90, Math.abs(A[y * base.w + x] - at((x - tx) / sx, (y - ty) / sy)));
        n++;
      }
    }
    return sum / n;
  };
  const st = figureStats(cell);
  const mid = (box.left + box.right) / 2;
  const whole = figureStats(base).height / st.height;
  // the crown is the fixed point: try every size, then let all four numbers settle
  const top = headTopRow(cell, st);
  let best = from ? { v: [from.sx, from.sy, from.tx, from.ty], c: 0 } : null;
  for (let s = whole * 0.55; !from && s <= whole * 1.6; s *= 1.012) {
    for (const dy of [-3, 0, 3]) {
      const ty = box.top - top * s + dy;
      const tx = mid - st.cx * s;
      const c = cost(s, s, tx, ty, 3);
      if (!best || c < best.c) best = { v: [s, s, tx, ty], c };
    }
  }
  const height = box.bottom - box.top;
  best.c = cost(...best.v, 2);
  for (let d = 4; d > 0.1; d /= 1.7) {
    for (let again = true, i = 0; again && i < 12; i++) {
      again = false;
      // [scale x (about the middle), scale y (about the crown), x, y], every move ≈ d px at the edge of the head
      for (const [ax, ay, mx, my] of [[1, 1, 0, 0], [1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]]) {
        for (const dir of [d, -d]) {
          const [sx, sy, tx, ty] = best.v;
          const gx = 1 + (ax * dir) / (height / 2);
          const gy = 1 + (ay * dir) / height;
          const v = [sx * gx, sy * gy, mid - (mid - tx) * gx + mx * dir, box.top - (box.top - ty) * gy + my * dir];
          const c = cost(...v, 2);
          if (c < best.c - 1e-4) {
            best = { v, c };
            again = true;
          }
        }
      }
    }
  }
  const [sx, sy, tx, ty] = best.v;
  return { sx, sy, tx, ty, error: cost(sx, sy, tx, ty, 1) };
}

/**
 * Which pixels belong to the head of `base` (px box from the crown to the chin): everything above the shoulders (marks beside
 * the head included), and between the shoulders and the chin only what the narrowing head covers.
 */
export function headZone(base, box, { margin = 3 } = {}) {
  const { w, h, data } = base;
  const span = (y) => {
    let a = -1;
    let z = -1;
    for (let x = 0; x < w; x++) {
      if (data[(y * w + x) * 4 + 3] <= 128) continue;
      if (a < 0) a = x;
      z = x;
    }
    return a < 0 ? null : [a, z];
  };
  let neck = Math.round(box.top + (box.bottom - box.top) * 0.5);
  while (neck < box.bottom) {
    const s = span(neck);
    if (s && (s[0] < box.left - margin || s[1] > box.right + margin)) break; // the shoulders begin
    neck++;
  }
  // the head at its narrowest row above the shoulders, closing towards the chin
  const at = span(Math.max(box.top, neck - 2)) ?? [box.left, box.right];
  let [l, r] = at;
  for (let y = neck - 1; y > neck - (box.bottom - box.top) * 0.25; y--) {
    const s = span(y);
    if (s && s[1] - s[0] < r - l) [l, r] = s;
  }
  const zone = new Uint8Array(w * h);
  for (let y = 0; y <= box.bottom; y++) {
    const q = y < neck ? 0 : (y - neck) / Math.max(1, box.bottom - neck);
    const half = ((r - l) / 2) * Math.sqrt(1 - Math.min(1, q) ** 2 * 0.8);
    const mid = (l + r) / 2;
    for (let x = 0; x < w; x++) if (y < neck || Math.abs(x - mid) < half - margin) zone[y * w + x] = 1;
  }
  return zone;
}

/**
 * The face of a head as one piece: everything inside its outline (px box from the crown to the chin, `line` = width of the
 * outline). Where the shoulders start, the jaw line is followed down to the chin.
 */
export function headInside(base, box, line) {
  const { w, h, data } = base;
  const zone = headZone(base, box, { margin: 0 });
  const dark = (x, y) => {
    const i = (y * w + x) * 4;
    return data[i + 3] > 128 ? data[i] * 0.3 + data[i + 1] * 0.59 + data[i + 2] * 0.11 : 255;
  };
  const mask = new Uint8Array(w * h);
  const reach = Math.max(2, Math.ceil(line * 0.7));
  let edge = null;
  for (let y = Math.max(0, box.top); y <= box.bottom; y++) {
    let a = -1;
    let z = -1;
    for (let x = box.left - reach; x <= box.right + reach; x++) {
      if (x < 0 || x >= w || data[(y * w + x) * 4 + 3] <= 128) continue;
      if (a < 0) a = x;
      z = x;
    }
    if (a < 0) continue;
    const open = !zone[y * w + Math.max(0, box.left - reach - 1)]; // below the shoulder line the silhouette is the body's
    if (open && edge) {
      const follow = (x0, dir) => {
        let best = x0;
        let low = 255;
        for (let k = -1; k <= reach + 3; k++) {
          const l = dark(x0 + k * dir, y);
          if (l < low - 1) {
            low = l;
            best = x0 + k * dir;
          }
        }
        return low < 130 ? best : x0 + dir;
      };
      a = follow(edge[0], 1);
      z = follow(edge[1], -1);
      if (z - a < line * 4) break;
    }
    edge = [a, z];
    for (let x = a; x <= z; x++) mask[y * w + x] = 1;
  }
  return morph(mask, w, h, Math.max(1, Math.round(line) - 1), false);
}

/** `extractOverlay` for a head laid over another body: the whole inside of the head, the marks beside it, and blush on its edge. */
export function headOverlay(edit, first, inside, opts = {}) {
  const { w, h } = first;
  const marks = extractOverlay(edit, first, { ...opts, register: false });
  const solid = new Uint8Array(w * h);
  for (let p = 0; p < solid.length; p++) solid[p] = first.data[p * 4 + 3] > 8 ? 1 : 0;
  const near = morph(solid, w, h, 2, true);
  const red = new Uint8Array(w * h);
  const isRed = (d, i) => d[i + 3] > 40 && d[i] - d[i + 1] > 36;
  for (let p = 0; p < red.length; p++) if (near[p] && !inside[p] && isRed(edit.data, p * 4) && !isRed(first.data, p * 4)) red[p] = 1;
  const blush = morph(morph(red, w, h, 1, false), w, h, 2, true);
  const mask = new Uint8Array(w * h);
  for (let p = 0; p < mask.length; p++) mask[p] = inside[p] || blush[p] || (!near[p] && marks.overlay.data[p * 4 + 3]) ? 1 : 0;
  return { ...marks, overlay: pick(edit, mask) };
}

// ---------- anchors ----------

/** Proportions of the shared reference face, in eye distances (the delivered figures: 215 units apart on the canvas). */
export const FACE_RATIO = Object.freeze({ half: 1.598, top: 1.21, chin: 0.99, mouth: 0.376 });

/**
 * Outline colour of a figure: the median of the darkest pixel of every short walk from the silhouette inwards (the outline
 * is 7–8 px of flat ink) → [r, g, b].
 */
export function sampleLine(raw) {
  const { data, w } = raw;
  const st = figureStats(raw);
  if (!st) return null;
  const { bbox } = st;
  const cols = [];
  const depth = Math.max(3, Math.round(bbox.height * 0.014));
  for (let y = bbox.top + 2; y <= bbox.bottom - 2; y += Math.max(1, Math.round(bbox.height / 160))) {
    for (const dir of [1, -1]) {
      let x = dir > 0 ? bbox.left : bbox.right;
      while (x >= bbox.left && x <= bbox.right && data[(y * w + x) * 4 + 3] < 250) x += dir;
      let best = null;
      for (let k = 1; k <= depth; k++) {
        const i = (y * w + x + dir * k) * 4;
        if (data[i + 3] < 250) break;
        const l = data[i] * 0.3 + data[i + 1] * 0.59 + data[i + 2] * 0.11;
        if (!best || l < best.l) best = { l, c: [data[i], data[i + 1], data[i + 2]] };
      }
      if (best) cols.push(best.c);
    }
  }
  if (!cols.length) return null;
  return [0, 1, 2].map((k) => cols.map((c) => c[k]).sort((a, b) => a - b)[cols.length >> 1]);
}

/**
 * Thickness of the drawn outline in the image's own pixels: median run of ink inwards from the left / right silhouette edge
 * (rows without an outline there are skipped); null when there is none.
 */
export function outlineWidth(raw, line, { near = 70 } = {}) {
  const { data, w, h } = raw;
  const L = line.startsWith?.('#') ? [1, 3, 5].map((k) => parseInt(line.slice(k, k + 2), 16)) : line;
  const runs = [];
  for (let y = 0; y < h; y += 2) {
    for (const dir of [1, -1]) {
      let x = dir > 0 ? 0 : w - 1;
      while (x >= 0 && x < w && data[(y * w + x) * 4 + 3] < 200) x += dir;
      let n = 0;
      for (; x >= 0 && x < w; x += dir, n++) {
        const i = (y * w + x) * 4;
        if (Math.hypot(data[i] - L[0], data[i + 1] - L[1], data[i + 2] - L[2]) > near) break;
      }
      if (n > 1 && n < Math.max(14, w * 0.05)) runs.push(n);
    }
  }
  if (runs.length < 20) return null;
  runs.sort((a, b) => a - b);
  // slanted edges are cut longer than the pen: the lower quartile is the pen itself (+ the soft edge)
  return runs[runs.length >> 2] + 1;
}

/** Mask of the ink pixels (outline, eyes, brows, mouth, hatches): close to the outline colour or darker than it. */
export function inkMask(raw, line, { near = 38, y0 = 0, y1 = raw.h } = {}) {
  const { data, w, h } = raw;
  const out = new Uint8Array(w * h);
  const dark = line[0] * 0.3 + line[1] * 0.59 + line[2] * 0.11 + 4;
  for (let p = y0 * w; p < y1 * w; p++) {
    const i = p * 4;
    if (data[i + 3] < 200) continue;
    const d = Math.sqrt((data[i] - line[0]) ** 2 + (data[i + 1] - line[1]) ** 2 + (data[i + 2] - line[2]) ** 2);
    if (d < near || data[i] * 0.3 + data[i + 1] * 0.59 + data[i + 2] * 0.11 < dark) out[p] = 1;
  }
  return out;
}

/**
 * Free-standing ink drawings of the face (nothing that touches the silhouette outline: caps, masks and manes hang on it):
 * components with their holes filled → [{id, minX.., area (filled), ink, cx, cy (centre of the box), w, h, solid}].
 */
export function faceInk(raw, line, { y0, y1 }) {
  const { data, w, h } = raw;
  const ink = inkMask(raw, line, { y0, y1 });
  const { labels, comps } = components(ink, w, h);
  const touching = new Set();
  for (let y = y0; y < y1; y++) {
    for (let x = 0; x < w; x++) {
      const id = labels[y * w + x];
      if (!id || touching.has(id)) continue;
      for (const [dx, dy] of [[-3, 0], [3, 0], [0, -3], [0, 3]]) {
        const xx = x + dx;
        const yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= w || yy >= h || data[(yy * w + xx) * 4 + 3] < 128) touching.add(id);
      }
    }
  }
  const list = comps
    .filter((c) => !touching.has(c.id) && c.maxY < y1 - 1 && c.area >= 6)
    .map((c) => {
      const bw = c.maxX - c.minX + 1;
      const bh = c.maxY - c.minY + 1;
      // filled area (the highlights of an eye are holes of its disc)
      const sub = new Uint8Array(bw * bh);
      for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) if (labels[(c.minY + y) * w + c.minX + x] === c.id) sub[y * bw + x] = 1;
      const padded = new Uint8Array((bw + 2) * (bh + 2));
      for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) padded[(y + 1) * (bw + 2) + x + 1] = sub[y * bw + x];
      const full = fillHoles(padded, bw + 2, bh + 2);
      let area = 0;
      for (const v of full) area += v;
      return { ...c, ink: c.area, area, w: bw, h: bh, cx: (c.minX + c.maxX + 1) / 2, cy: (c.minY + c.maxY + 1) / 2, solid: area / (bw * bh) };
    });
  return { labels, list };
}

/** The eyes among the free drawings: a mirrored pair, at least as wide as tall (never the blush hatches), the heaviest one. */
function findEyes(list, { cx, headW, figH }) {
  let best = null;
  for (const a of list) {
    if ((cx != null && a.cx >= cx) || a.w / a.h < 0.75) continue;
    for (const b of list) {
      if (b === a || b.cx <= (cx ?? a.cx) || b.w / b.h < 0.75) continue;
      const ratio = Math.min(a.area, b.area) / Math.max(a.area, b.area);
      const gap = b.cx - a.cx;
      if (ratio < 0.6 || Math.abs(a.cy - b.cy) > figH * 0.03 || (cx != null && Math.abs((a.cx + b.cx) / 2 - cx) > headW * 0.06)) continue;
      if (gap < headW * 0.12 || gap > headW * 0.62) continue;
      const score = (a.area + b.area) * Math.min(a.solid, b.solid);
      if (!best || score > best.score) best = { score, a, b };
    }
  }
  return best;
}

/**
 * Prop anchors measured on a placed base figure, in LOGICAL canvas units (÷ res): head = head top on the centre line
 * (between the ears), face = eye line, neck = chin (the notch over the arms), handL / handR = middle of the paws, back =
 * middle of the body; plus `eyes` (centres; sleepy strokes count, blush hatches don't), `eyeKind` disc | narrow, `mouth`
 * (where the ω meets), `headBox` (the drawn head, not a mane or ears around it), `line` (ink colour) and the `bbox`.
 *
 * The silhouette alone misleads when something surrounds the head (a mane): the eyes give the size of the face, and the
 * head outline is the ink line closest to where that face's head ends (FACE_RATIO, ± 16 %).
 */
export function measureAnchors(raw, { res = CHARA_RES, hands = null } = {}) {
  const { data, w } = raw;
  const A = (x, y) => data[(y * w + x) * 4 + 3] > 128;
  const st = figureStats(raw);
  if (!st) return null;
  const { bbox } = st;
  const cx = midline(raw, st);
  // head top on the centre column band
  let headTop = headTopRow(raw, { ...st, cx });
  // width profile (silhouette span) per row
  const span = (y) => {
    let l = -1;
    let r = -1;
    for (let x = bbox.left; x <= bbox.right; x++) {
      if (A(x, y)) {
        if (l < 0) l = x;
        r = x;
      }
    }
    return l < 0 ? null : { l, r, w: r - l + 1 };
  };
  const figH = bbox.bottom - headTop;
  let wide = { y: headTop, w: 0, l: cx, r: cx };
  for (let y = headTop; y <= headTop + figH * 0.55; y++) {
    const s = span(y);
    if (s && s.w > wide.w) wide = { y, ...s };
  }
  // chin: narrowest row below the widest head row before the silhouette widens again (arms / body)
  let neck = { y: Math.round(wide.y + figH * 0.3), w: wide.w };
  let minW = Infinity;
  for (let y = wide.y; y <= bbox.bottom - figH * 0.12; y++) {
    const s = span(y);
    if (!s) continue;
    if (s.w < minW) {
      minW = s.w;
      neck = { y, w: s.w };
    } else if (s.w > minW * 1.18 && minW < wide.w * 0.97) break;
  }
  const line = sampleLine(raw) ?? [122, 104, 104];
  const { list } = faceInk(raw, line, { y0: headTop, y1: Math.round(headTop + figH * 0.62) });
  const pair = findEyes(list, { cx, headW: wide.w, figH });
  const eyes = pair ? [[pair.a.cx, pair.a.cy], [pair.b.cx, pair.b.cy]] : null;
  const eyeKind = pair ? (pair.a.w / pair.a.h > 1.5 ? 'narrow' : 'disc') : null;
  const faceY = eyes ? (eyes[0][1] + eyes[1][1]) / 2 : headTop + (neck.y - headTop) * 0.5;
  let mouth = null;
  if (eyes) {
    const gap = eyes[1][0] - eyes[0][0];
    const mid = (eyes[0][0] + eyes[1][0]) / 2;
    const ink = inkMask(raw, line, { y0: bbox.top, y1: bbox.bottom });
    const near = (v, want, tol) => Math.abs(v - want) <= want * tol;
    // ends of the ink runs along a ray (the outer edge of an outline), the silhouette itself included
    const walk = (x, y, dx, dy, max) => {
      const ends = [];
      let on = false;
      for (let k = 0; k <= max; k++) {
        const xx = Math.round(x + dx * k);
        const yy = Math.round(y + dy * k);
        const solid = xx >= 0 && yy >= 0 && xx < w && yy < raw.h && A(xx, yy);
        const v = solid && ink[yy * w + xx] === 1;
        if (on && !v) ends.push(k);
        on = v;
        if (!solid) break;
      }
      return ends;
    };
    const closest = (ends, want) => ends.filter((k) => near(k, want, 0.16)).sort((a, b) => Math.abs(a - want) - Math.abs(b - want))[0] ?? null;
    // (rows where a mane's own lines run into the head outline read too wide → the upper quartile, not the maximum)
    const rows = [];
    for (let y = Math.round(faceY - gap * 0.1); y <= faceY + gap * 0.5; y++) {
      const l = closest(walk(mid, y, -1, 0, gap * 2.6), gap * FACE_RATIO.half);
      const r = closest(walk(mid, y, 1, 0, gap * 2.6), gap * FACE_RATIO.half);
      if (l && r) rows.push({ l, r, y });
    }
    const half = rows.sort((p, q) => p.l + p.r - q.l - q.r)[Math.floor(rows.length * 0.75)] ?? null;
    if (half) wide = { y: half.y, l: mid - half.l, r: mid + half.r - 1, w: half.l + half.r };
    const up = closest(walk(Math.round(cx), Math.round(faceY), 0, -1, gap * 2), gap * FACE_RATIO.top);
    if (up) headTop = Math.round(faceY - up + 1);
    const chin = faceY + gap * FACE_RATIO.chin;
    if (Math.abs(neck.y - chin) > gap * 0.16 && half) neck = { y: Math.round(chin), w: wide.w };
    // the ω / beak: the biggest free drawing on the centre line under the eyes; the two halves meet near its bottom
    const m = list
      .filter((c) => Math.abs(c.cx - mid) < gap * 0.12 && c.cy > faceY + gap * 0.08 && c.cy < neck.y && c.w > gap * 0.2)
      .sort((a, b) => b.area - a.area)[0];
    mouth = [mid + (cx - mid) * 0.5, faceY + gap * FACE_RATIO.mouth];
    if (m) {
      const x0 = Math.round(m.cx);
      let low = null;
      for (let y = m.minY; y <= m.maxY; y++) if (ink[y * w + x0]) low = y;
        else if (low != null && y - low > 2) break;
      if (low != null) {
        const y = low - gap * 0.023;
        const off = (y - mouth[1]) / gap;
        mouth = [m.cx, off > -0.12 && off < 0.05 ? y : mouth[1]]; // (an open mouth runs further down)
      }
    }
  }
  // hands: the outermost point of the arms (a band under the chin: a mane or a scarf ends above it), then down to the paw —
  // arms that hang along the body have their paw at the bottom, stretched ones near the outermost point itself
  let hl = hands?.handL ?? null;
  let hr = hands?.handR ?? null;
  if (!hl || !hr) {
    const scan = (y0, y1) => {
      let lo = { x: cx, y: neck.y };
      let hi = { x: cx, y: neck.y };
      for (let y = Math.round(y0); y <= y1; y++) {
        const s = span(y);
        if (!s) continue;
        if (s.l < lo.x) lo = { x: s.l, y, y2: y };
        else if (s.l === lo.x) lo.y2 = y;
        if (s.r > hi.x) hi = { x: s.r, y, y2: y };
        else if (s.r === hi.x) hi.y2 = y;
      }
      return { lo, hi };
    };
    const gap = eyes ? eyes[1][0] - eyes[0][0] : null;
    let { lo, hi } = gap ? scan(neck.y + gap * 0.1, neck.y + Math.max(gap * 0.62, (bbox.bottom - neck.y) * 0.4)) : scan(neck.y + (bbox.bottom - neck.y) * 0.08, neck.y + (bbox.bottom - neck.y) * 0.5);
    // a big tail beside the body reaches further out than the arm in front of it → the paw mirrors the other one
    const dl = cx - lo.x;
    const dr = hi.x - cx;
    const mirror = dr > dl * 1.25 ? 'R' : dl > dr * 1.25 ? 'L' : null;
    const unit = gap ?? (hi.x - lo.x) * 0.3;
    const r = unit * 0.135;
    const paw = (from, dir) => {
      const row = Math.round((from.y + (from.y2 ?? from.y)) / 2);
      let low = null;
      for (let dx = 0; dx <= unit * 0.22; dx++) {
        const x = from.x + dir * dx;
        if (!A(x, row)) continue;
        let y = row;
        while (y < bbox.bottom && A(x, y + 1)) y++;
        if (y - row > unit * 0.5 || (low && y - low.y > unit * 0.2)) break; // into the body
        if (!low || y > low.y) low = { x, y, x2: x };
        else if (y === low.y) low.x2 = x;
      }
      if (!low) return [from.x + dir * r, row];
      const inner = Math.max(r, Math.abs((low.x + low.x2) / 2 - from.x));
      return [from.x + dir * inner, Math.max(row, low.y - r)];
    };
    const pl = mirror === 'L' ? null : paw(lo, 1);
    const pr = mirror === 'R' ? null : paw(hi, -1);
    hl ??= pl ?? [2 * cx - pr[0], pr[1]];
    hr ??= pr ?? [2 * cx - pl[0], pl[1]];
  }
  const L = (v) => r1(v / res);
  const P = ([x, y]) => [L(x), L(y)];
  return {
    head: [L(cx), L(headTop)],
    face: [L(cx), L(faceY)],
    neck: [L(cx), L(neck.y)],
    handL: P(hl),
    handR: P(hr),
    back: [L(cx), L((neck.y + bbox.bottom) / 2)],
    eyes: eyes ? eyes.map(P) : null,
    ...(eyeKind ? { eyeKind } : {}),
    ...(mouth ? { mouth: P(mouth) } : {}),
    line: hex(line),
    headBox: { left: L(wide.l), right: L(wide.r + 1), top: L(headTop), bottom: L(neck.y), wideY: L(wide.y) },
    bbox: { x: L(bbox.left), y: L(bbox.top), w: L(bbox.width), h: L(bbox.height) },
  };
}

/**
 * Head width of a figure: the widest run of opaque pixels that contains the figure's centre column, over the top
 * `frac` of the figure (raised arms beside the head are separate runs; the arms of a standing pose sit lower).
 */
export function headWidth(raw, opts = {}) {
  return headSpan(raw, opts)?.width ?? 0;
}

/**
 * The head of a figure: widest run containing the centre column over the top `frac` (see headWidth) → {width, cx (run
 * centre), top (first opaque row of that column band = head top between the ears), row}. Null when empty.
 */
export function headSpan(raw, { frac = 0.5, thr = 128 } = {}) {
  const st = figureStats(raw, thr);
  if (!st) return null;
  const { data, w } = raw;
  const A = (x, y) => data[(y * w + x) * 4 + 3] > thr;
  const c = Math.round(st.bbox.left + st.bbox.width / 2);
  let best = { width: 0, cx: c, row: st.bbox.top };
  for (let y = st.bbox.top; y <= st.bbox.top + st.bbox.height * frac; y++) {
    if (!A(c, y)) continue;
    let l = c;
    let r = c;
    while (l > st.bbox.left && A(l - 1, y)) l--;
    while (r < st.bbox.right && A(r + 1, y)) r++;
    if (r - l + 1 > best.width) best = { width: r - l + 1, cx: (l + r + 1) / 2, row: y };
  }
  let top = st.bbox.top;
  for (let y = st.bbox.top; y <= best.row; y++) {
    if (A(Math.round(best.cx), y)) {
      top = y;
      break;
    }
  }
  return { ...best, top };
}

// ---------- sprite sheets ----------

/**
 * Normalise a keyed grid sheet: cells sliced evenly, every frame scaled by ONE factor (median frame head width →
 * `refHeadWidth` logical units, the base's head; else median frame height → `targetHeight`), feet on y 1303, feet centre
 * on x 512. All cells are the same crop of the logical canvas (`rect`, stored pixels at `res`). Returns the sheet raw +
 * per-frame stats (+ `heads`, the measured head widths in source pixels; with `refHead` {cx, top} (logical, the base's
 * head) `offsets` = each frame's head offset [dx, dy] in logical units).
 */
export async function normalizeSheet(keyed, { grid = [2, 2], targetHeight = CANVAS.feetY - CANVAS.headTop, refHeadWidth = null, refHead = null, res = SHEET_RES, canvas = CANVAS, minArea = null } = {}) {
  const [cols, rows] = grid;
  const cw = Math.floor(keyed.w / cols);
  const ch = Math.floor(keyed.h / rows);
  const cells = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const cell = { data: Buffer.alloc(cw * ch * 4), w: cw, h: ch };
      for (let y = 0; y < ch; y++) {
        const s0 = ((r * ch + y) * keyed.w + c * cw) * 4;
        keyed.data.copy(cell.data, y * cw * 4, s0, s0 + cw * 4);
      }
      removeSmallComponents(cell.data, cw, ch, minArea ?? Math.max(30, Math.round(cw * ch * 0.0004)));
      cells.push(cell);
    }
  }
  const stats = cells.map((c) => figureStats(c));
  if (stats.some((s) => !s)) throw new Error('빈 칸이 있어요 (시트의 칸마다 캐릭터가 있어야 해요)');
  // ONE scale for every frame: the head is the rigid part (the body squashes / stretches, the arms move), so the median
  // frame head width → the base's head width; without it the median frame height → the base's height
  const median = (a) => {
    const v = [...a].sort((x, y) => x - y);
    return v.length % 2 ? v[v.length >> 1] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2;
  };
  const cellHeads = cells.map((c) => headWidth(c));
  const k = refHeadWidth && cellHeads.every((x) => x > 0) ? refHeadWidth / median(cellHeads) : targetHeight / median(stats.map((s) => s.height));
  const W = Math.round(canvas.w * res);
  const H = Math.round(canvas.h * res);
  const placed = [];
  const frames = [];
  for (let i = 0; i < cells.length; i++) {
    const st = stats[i];
    const s = k * res;
    const scaled = await resizeRaw(cells[i], Math.round(cw * s), Math.round(ch * s));
    placed.push(blit(scaled, W, H, Math.round(canvas.cx * res - st.cx * s), Math.round(canvas.feetY * res - st.feetY * s)));
    frames.push({ height: r1(st.height * k), feet: r4(st.feetY / ch), cx: r4(st.cx / cw) });
  }
  // where each frame's head is relative to the base's head (props ride along while the sheet plays), logical units
  const heads = refHead
    ? placed.map((p) => {
        const hs = headSpan(p);
        return hs ? [r1((hs.cx - refHead.cx * res) / res), r1((hs.top - refHead.top * res) / res)] : [0, 0];
      })
    : null;
  // every cell = the same crop of the canvas (union of the frames' content) → meta.rect places it
  let x0 = W;
  let y0 = H;
  let x1 = 0;
  let y1 = 0;
  for (const p of placed) {
    const b = alphaBBox(p.data, W, H, 0);
    if (!b) continue;
    x0 = Math.min(x0, b.left);
    y0 = Math.min(y0, b.top);
    x1 = Math.max(x1, b.right + 1);
    y1 = Math.max(y1, b.bottom + 1);
  }
  x0 = Math.max(0, x0 - 2);
  y0 = Math.max(0, y0 - 2);
  x1 = Math.min(W, x1 + 2);
  y1 = Math.min(H, y1 + 2);
  const CW = x1 - x0;
  const CH = y1 - y0;
  const sheet = Buffer.alloc(CW * cols * CH * rows * 4);
  placed.forEach((p, i) => {
    const c = i % cols;
    const r = Math.floor(i / cols);
    for (let y = 0; y < CH; y++) p.data.copy(sheet, ((r * CH + y) * CW * cols + c * CW) * 4, ((y0 + y) * W + x0) * 4, ((y0 + y) * W + x1) * 4);
  });
  return { sheet: { data: sheet, w: CW * cols, h: CH * rows }, frames, scale: r4(k), cell: [CW, CH], rect: [x0, y0, CW, CH], heads: cellHeads, offsets: heads };
}

// ---------- props ----------

/** Attach point inside a prop image (fractions of its trimmed box) per slot: a hat sinks a little into the head. */
export const PROP_ANCHORS = Object.freeze({ head: [0.5, 0.84], face: [0.5, 0.5], neck: [0.5, 0.25], hand: [0.5, 0.62], back: [0.5, 0.45] });
/** Drawn prop width in units of the figure's rig height H (renderer: width × H/450 × meta.scale). */
export const PROP_WIDTH_H = Object.freeze({ head: 0.78, face: 0.66, neck: 0.5, hand: 0.36, back: 0.72 });

/**
 * A prop on white: white → alpha (border flood fill, outlined white interiors stay), trimmed, ≤ maxSide px.
 * @returns {Promise<{buffer: Buffer (PNG), width, height, anchor: [x, y], scale}>}
 */
export async function normalizeProp(buffer, opts = {}) {
  return normalizePropRaw(await rawOf(await whiteToAlpha(await sharp(buffer).png().toBuffer())), opts);
}

/**
 * Cut parts of a prop away that would be hidden when it is worn (the inside of a helmet, the back of a towel band):
 * `cuts` = [{poly: [[x, y]…] in fractions of the picture, luma?: [lo, hi] (only that brightness), close?: true}]. `close` = the
 * new edge gets the outline of the picture (colour and width of its own line) so the shape stays closed. `paint: [r, g, b]`
 * colours the area instead (a mark the owner of the picture does not want).
 */
export function cutProp(raw, cuts, { line = sampleLine(raw), width = null } = {}) {
  const { w, h } = raw;
  const data = Buffer.from(raw.data);
  const lw = width ?? outlineWidth(raw, line) ?? 8;
  for (const { poly, luma = null, close = false, paint = null } of cuts) {
    const pts = poly.map(([x, y]) => [x * w, y * h]);
    const gone = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      const xs = [];
      for (let k = 0; k < pts.length; k++) {
        const [x1, y1] = pts[k];
        const [x2, y2] = pts[(k + 1) % pts.length];
        if (y1 > y + 0.5 !== y2 > y + 0.5) xs.push(x1 + ((y + 0.5 - y1) * (x2 - x1)) / (y2 - y1));
      }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        for (let x = Math.max(0, Math.ceil(xs[k] - 0.5)); x <= Math.min(w - 1, Math.floor(xs[k + 1] - 0.5)); x++) {
          const q = (y * w + x) * 4;
          const l = data[q] * 0.3 + data[q + 1] * 0.59 + data[q + 2] * 0.11;
          if (!luma || (l >= luma[0] && l <= luma[1])) gone[y * w + x] = 1;
        }
      }
    }
    if (paint) {
      for (let p = 0; p < gone.length; p++) if (gone[p] && data[p * 4 + 3] > 0) [data[p * 4], data[p * 4 + 1], data[p * 4 + 2]] = paint;
      continue;
    }
    // the soft edge towards the line goes too (what is left there is the line itself)
    const out = luma ? morph(morph(gone, w, h, 2, true), w, h, 1, false) : gone;
    if (close && line) {
      const ink = morph(out, w, h, Math.max(1, Math.round(lw / 2)), true);
      const ring = morph(ink, w, h, Math.max(1, Math.round(lw / 2)), true);
      for (let p = 0; p < ring.length; p++) {
        if (!ring[p] || out[p] || data[p * 4 + 3] < 128) continue;
        [data[p * 4], data[p * 4 + 1], data[p * 4 + 2]] = line;
      }
    }
    for (let p = 0; p < out.length; p++) if (out[p]) data[p * 4 + 3] = 0;
  }
  return { data, w, h };
}

/** The same for an already transparent drawing (a cell of a prop sheet). */
export async function normalizePropRaw(raw, { slot = 'head', maxSide = 384, cuts = null } = {}) {
  let whole = await trim(await rawToPng(raw));
  if (cuts?.length) whole = await trim(await rawToPng(cutProp(await rawOf(whole), cuts)));
  const png = await sharp(whole).resize(maxSide, maxSide, { fit: 'inside', withoutEnlargement: true }).png().toBuffer();
  const meta = await sharp(png).metadata();
  const [fx, fy] = PROP_ANCHORS[slot] ?? PROP_ANCHORS.head;
  return {
    buffer: png,
    width: meta.width,
    height: meta.height,
    anchor: [r1(meta.width * fx), r1(meta.height * fy)],
    scale: r4(((PROP_WIDTH_H[slot] ?? 0.6) * 450) / meta.width),
  };
}

/** Share of fully transparent pixels. */
export function transparentShare(raw) {
  let k = 0;
  for (let p = 0; p < raw.w * raw.h; p++) if (raw.data[p * 4 + 3] === 0) k++;
  return k / (raw.w * raw.h);
}

/** Expand a logical box (canvas units) to stored pixels at `res`, clamped to the image. */
export function boxAt(box, res, w, h) {
  return {
    left: clamp(Math.floor(box.left * res), 0, w - 1),
    top: clamp(Math.floor(box.top * res), 0, h - 1),
    right: clamp(Math.ceil(box.right * res), 0, w - 1),
    bottom: clamp(Math.ceil(box.bottom * res), 0, h - 1),
  };
}

/**
 * Crop a stored canvas image to its content (alpha > 0) + `pad` px. Returns the cropped raw and `rect` [x, y, w, h] in
 * stored pixels (null when empty). The renderer draws the image at `meta.rect` (logical units) on the canvas.
 */
export function cropToContent(raw, { pad = 2 } = {}) {
  const b = alphaBBox(raw.data, raw.w, raw.h, 0);
  if (!b) return { raw: null, rect: null };
  const x0 = Math.max(0, b.left - pad);
  const y0 = Math.max(0, b.top - pad);
  const x1 = Math.min(raw.w, b.right + 1 + pad);
  const y1 = Math.min(raw.h, b.bottom + 1 + pad);
  const w = x1 - x0;
  const h = y1 - y0;
  const out = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) raw.data.copy(out, y * w * 4, ((y0 + y) * raw.w + x0) * 4, ((y0 + y) * raw.w + x1) * 4);
  return { raw: { data: out, w, h }, rect: [x0, y0, w, h] };
}

/** A stored-pixel rect → logical canvas units. */
export const rectToLogical = (rect, res) => rect.map((v) => r1(v / res));
