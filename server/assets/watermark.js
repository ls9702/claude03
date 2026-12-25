// Gemini-app watermark removal (manual imports, scripts/import-assets.js).
//
// The Gemini app stamps a faint white 4-point sparkle ✦ near the bottom-right corner as an alpha overlay of white:
//   observed = original × (1 − a) + 255 × a        (a ≤ ~0.31 at the sparkle's core)
// `watermark-alpha.png` (64×64, value = a × 255) is the sparkle's alpha measured on flat-magenta originals at 1024×1024
// (16 images averaged, G channel). Placement rule, verified at 1024×1024, 1024×687 and 1024×572 (±1 px):
//   scale s = √(w·h) / 1024 · centre = (w − 120.5·s, h − 120.5·s) · template centre (31.5, 31.5) → image pixel
//   (x, y) sees a((x − cx)/s + 31.5, (y − cy)/s + 31.5) (area-averaged over the pixel footprint).
// `removeWatermark` searches around the predicted spot (integer offsets, then sub-pixel offsets × scale), scores a
// candidate with a matched filter on luminance gradients (see scoreCandidate / findWatermark), reverses the blend
// (orig = (obs − 255a)/(1 − a), clamped; a ≥ 0.9 is inpainted from neighbours), then replaces the faint ring left on
// the outline by the local median (`cleanEdgeBand`, line art kept), and is a no-op when no candidate clearly
// matches (images without a watermark are returned untouched).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

export const WATERMARK_TEMPLATE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'watermark-alpha.png');
/** Placement at 1024×1024: distance from the right / bottom edge to the sparkle centre; template centre. */
export const WATERMARK_RULE = Object.freeze({ ref: 1024, margin: 120.5, center: 31.5, radius: 36 });
/**
 * Large pictures (since 2026-12): the mark keeps its size and its distance from the corner whatever the picture's size — the
 * known one (48 px) or a bigger, stronger one (96 px, alpha ≈ 0.5, its own template measured on three plain corners).
 */
export const WATERMARK_RULE_FIXED = Object.freeze({ ...WATERMARK_RULE, scale: 1 });
export const WATERMARK_RULE_BIG = Object.freeze({ margin: 112.5, center: 63.5, radius: 52, scale: 1 });
const TEMPLATE_BIG = path.join(path.dirname(fileURLToPath(import.meta.url)), 'watermark-alpha-2x.png');

let template = null;

/** The alpha template {size, a: Float32Array} (a in 0..1), loaded once. */
export async function loadWatermarkTemplate(file = WATERMARK_TEMPLATE) {
  if (template && file === WATERMARK_TEMPLATE) return template;
  const { data, info } = await sharp(readFileSync(file)).raw().toBuffer({ resolveWithObject: true });
  const a = new Float32Array(info.width * info.height);
  for (let i = 0; i < a.length; i++) a[i] = data[i * info.channels] / 255;
  const t = { size: info.width, a };
  if (file === WATERMARK_TEMPLATE) template = t;
  return t;
}

/** Predicted scale and centre of the sparkle in a w×h image. */
export function predictWatermark(w, h, rule = WATERMARK_RULE) {
  const s = rule.scale ?? Math.sqrt(w * h) / rule.ref;
  return { s, cx: w - rule.margin * s, cy: h - rule.margin * s };
}

/**
 * Alpha raster of a sparkle at scale `s`, centre (cx, cy), over the box [bx, bx + bw) × [by, by + bh); a downscaled
 * sparkle averages 3×3 samples over the extra pixel footprint (anti-aliased, not point-sampled).
 */
export function watermarkAlpha(t, { s, cx, cy }, bx, by, bw, bh, rule = WATERMARK_RULE) {
  const out = new Float32Array(bw * bh);
  // the template pixels are already area-integrated at scale 1 → only the extra footprint of a downscaled pixel
  // (1/s − 1 template px) is averaged; upscaled sparkles are sampled bilinearly
  const spread = Math.max(0, 1 / s - 1);
  const k = spread > 0.05 ? 3 : 1;
  // every sample lies within ±spread/3 of (u0, v0) and a sample outside [0, S − 1] is 0: pixels whose footprint misses
  // the template keep their 0 without sampling (same result, ~2–3× faster: the search box is wider than the sparkle)
  const half = k > 1 ? spread / 2 : 0;
  const hi = t.size - 1 + half;
  const offs = Array.from({ length: k }, (_, i) => (k > 1 ? ((i + 0.5) / k - 0.5) * spread : 0)); // footprint sample offsets
  const S = t.size;
  const A = t.a;
  for (let y = 0; y < bh; y++) {
    const v0 = (by + y - cy) / s + rule.center;
    if (v0 < -half || v0 > hi) continue;
    for (let x = 0; x < bw; x++) {
      const u0 = (bx + x - cx) / s + rule.center;
      if (u0 < -half || u0 > hi) continue;
      let sum = 0;
      for (let j = 0; j < k; j++) {
        // bilinear template samples at (u0 + offs[i], v); a sample outside the template is 0 (skipped)
        const v = v0 + offs[j];
        if (v < 0 || v > S - 1) continue;
        const y0 = Math.floor(v);
        const r0 = y0 * S;
        const r1 = Math.min(S - 1, y0 + 1) * S;
        const fy = v - y0;
        for (let i = 0; i < k; i++) {
          const u = u0 + offs[i];
          if (u < 0 || u > S - 1) continue;
          const x0 = Math.floor(u);
          const x1 = Math.min(S - 1, x0 + 1);
          const fx = u - x0;
          sum += (A[r0 + x0] * (1 - fx) + A[r0 + x1] * fx) * (1 - fy) + (A[r1 + x0] * (1 - fx) + A[r1 + x1] * fx) * fy;
        }
      }
      out[y * bw + x] = sum / (k * k);
    }
  }
  return out;
}

const lum = (d, i) => d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114;

/**
 * Score a candidate with a matched filter on luminance gradients: the white overlay adds ∇a·(255 − v) to the
 * observed gradient (v = local background). `k` = least-squares gain of that predicted edge pattern in the observed
 * gradients (≈ 1 at the right spot, ≈ 0 without a watermark); pixels whose observed gradient is far above what the
 * overlay could add (line art crossing the sparkle) are skipped, and `minQuadrant` = the lowest k of the four arms.
 * @returns {gain: k, minQuadrant, snr, matched, energy}
 */
/** Luminance of the search box (shared by every candidate of one search). */
function boxLuma(data, w, ch, bx, by, bw, bh) {
  const obs = new Float32Array(bw * bh);
  for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) obs[y * bw + x] = lum(data, ((by + y) * w + bx + x) * ch);
  return obs;
}

function scoreCandidate(obs, alpha, bx, by, bw, bh, cx, cy) {
  const pred = [];
  for (let y = 0; y < bh - 1; y++) {
    for (let x = 0; x < bw - 1; x++) {
      const p = y * bw + x;
      if (!(alpha[p] > 0.004 || alpha[p + 1] > 0.004 || alpha[p + bw] > 0.004)) continue;
      // un-blended background estimate for the edge height
      const a = Math.min(0.9, alpha[p]);
      const v = Math.max(0, Math.min(255, (obs[p] - 255 * a) / (1 - a)));
      const px = (alpha[p + 1] - alpha[p]) * (255 - v);
      const py = (alpha[p + bw] - alpha[p]) * (255 - v);
      pred.push(p, px, py);
    }
  }
  // pixels on line art / texture (observed gradient far above what the overlay could add) carry no evidence
  const qm = [0, 0, 0, 0];
  const qe = [0, 0, 0, 0];
  for (let i = 0; i < pred.length; i += 3) {
    const p = pred[i];
    const ox = obs[p + 1] - obs[p];
    const oy = obs[p + bw] - obs[p];
    const lim = Math.max(10, 2 * Math.hypot(pred[i + 1], pred[i + 2]));
    if (Math.hypot(ox, oy) > lim) continue;
    const x = bx + (p % bw);
    const y = by + Math.floor(p / bw);
    const q = (x >= cx ? 1 : 0) + (y >= cy ? 2 : 0);
    qm[q] += ox * pred[i + 1] + oy * pred[i + 2];
    qe[q] += pred[i + 1] ** 2 + pred[i + 2] ** 2;
  }
  const matched = qm.reduce((a, b) => a + b, 0);
  const energy = qe.reduce((a, b) => a + b, 0);
  const ks = qe.map((e, q) => (e > energy * 0.01 ? qm[q] / e : null)).filter((k) => k != null);
  return {
    gain: energy > 1e-6 ? matched / energy : 0,
    minQuadrant: ks.length ? Math.min(...ks) : 0,
    snr: energy > 1e-6 ? matched / Math.sqrt(energy) : 0, // matched-filter response (scale-fair ranking)
    matched,
    energy,
  };
}

/**
 * Find the sparkle in raw RGB(A) pixels: the candidate with the best matched-filter response, accepted when its gain
 * k is in [minGain, maxGain] and every arm fits (minQuadrant). Measured: Gemini-app images k 1.0–1.15 (min arm
 * 0.62–1.13), clean backgrounds k ≤ 0.25 (min arm ≤ 0.02), synthetic line art k ≤ 0.57 (min arm ≤ 0.1).
 * @returns {s, cx, cy, gain, minQuadrant} or null
 */
export function findWatermark(data, w, h, ch, t, { minGain = 0.65, maxGain = 2.5, minQuadrant = 0.25, search = 6, rule = WATERMARK_RULE } = {}) {
  const p = predictWatermark(w, h, rule);
  if (p.s < 0.2) return null;
  const R = Math.ceil(rule.radius * p.s * 1.12) + search + 2;
  const bx = Math.max(0, Math.round(p.cx) - R);
  const by = Math.max(0, Math.round(p.cy) - R);
  const bw = Math.min(w, Math.round(p.cx) + R) - bx;
  const bh = Math.min(h, Math.round(p.cy) + R) - by;
  if (bw < 8 || bh < 8) return null;
  const obs = boxLuma(data, w, ch, bx, by, bw, bh);
  const tryAt = (s, cx, cy) => ({ s, cx, cy, ...scoreCandidate(obs, watermarkAlpha(t, { s, cx, cy }, bx, by, bw, bh, rule), bx, by, bw, bh, cx, cy) });
  // rank by how well the whole shape fits (overall gain + worst arm, each capped): robust to line art crossing one arm
  const rank = (c) => Math.min(c.gain, 1.3) + Math.min(c.minQuadrant, 1.3);
  const better = (c, b) => !b || rank(c) > rank(b);
  let best = null;
  for (let dy = -search; dy <= search; dy++) {
    for (let dx = -search; dx <= search; dx++) {
      const c = tryAt(p.s, p.cx + dx, p.cy + dy);
      if (better(c, best)) best = c;
    }
  }
  // refine: sub-pixel offsets × ±6 % scale around the best integer offset
  const base = best;
  for (const ks of [0.94, 0.97, 1, 1.03, 1.06]) {
    for (let dy = -0.75; dy <= 0.75; dy += 0.25) {
      for (let dx = -0.75; dx <= 0.75; dx += 0.25) {
        if (ks === 1 && !dx && !dy) continue;
        const c = tryAt(p.s * ks, base.cx + dx, base.cy + dy);
        if (better(c, best)) best = c;
      }
    }
  }
  if (!(best.gain >= minGain && best.gain <= maxGain && best.minQuadrant >= minQuadrant)) return null;
  return { s: best.s, cx: best.cx, cy: best.cy, gain: best.gain, minQuadrant: best.minQuadrant, box: { x: bx, y: by, w: bw, h: bh } };
}

/**
 * Remove the Gemini-app sparkle from an image buffer (any format sharp reads). Returns a PNG buffer (unchanged
 * pixels when no watermark was found) and what was done.
 * @returns {Promise<{buffer: Buffer, found: null | {s, cx, cy, gain}}>}
 */
export async function removeWatermarkDetailed(buffer, opts = {}) {
  const t = await loadWatermarkTemplate(opts.template);
  const { data, info } = await sharp(buffer).raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h, channels: ch } = info;
  let found = findWatermark(data, w, h, ch, t, opts);
  let use = { t, rule: opts.rule, strength: 1 };
  if (!opts.rule && Math.sqrt(w * h) > WATERMARK_RULE.ref * 1.2) {
    // whichever placement fits best (line art under a wrong one can look like a weak match)
    const fit = (f) => (f ? Math.min(1.3, f.gain) + Math.min(1.3, f.minQuadrant) : 0);
    for (const c of [{ t, rule: WATERMARK_RULE_FIXED, stronger: true }, { t: await loadWatermarkTemplate(TEMPLATE_BIG), rule: WATERMARK_RULE_BIG }]) {
      const f = findWatermark(data, w, h, ch, c.t, { ...opts, rule: c.rule });
      if (fit(f) <= fit(found)) continue;
      found = f;
      use = { ...c, strength: c.stronger ? Math.min(1.5, Math.max(1, f.gain)) : 1 }; // the small mark is a little more opaque than the measured one
    }
  }
  if (!found) return { buffer: await sharp(buffer).png().toBuffer(), found: null };
  const { x: bx, y: by, w: bw, h: bh } = found.box;
  const alpha = watermarkAlpha(use.t, found, bx, by, bw, bh, use.rule);
  const out = Buffer.from(data);
  const hard = [];
  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) {
      const a = alpha[y * bw + x] * use.strength;
      if (!(a > 0.002)) continue;
      const i = ((by + y) * w + bx + x) * ch;
      if (a >= 0.9) {
        hard.push([bx + x, by + y]);
        continue;
      }
      for (let c = 0; c < 3; c++) out[i + c] = Math.max(0, Math.min(255, Math.round((data[i + c] - 255 * a) / (1 - a))));
    }
  }
  // (nearly) opaque sparkle pixels carry no original colour → mean of the recovered 8-neighbours
  for (const [x, y] of hard) {
    const i = (y * w + x) * ch;
    for (let c = 0; c < 3; c++) {
      let sum = 0;
      let n = 0;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const xx = x + dx;
          const yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= w || yy >= h || (!dx && !dy)) continue;
          const u = xx - bx;
          const v = yy - by;
          if (u >= 0 && v >= 0 && u < bw && v < bh && alpha[v * bw + u] >= 0.9) continue;
          sum += out[(yy * w + xx) * ch + c];
          n++;
        }
      }
      if (n) out[i + c] = Math.round(sum / n);
    }
  }
  if (opts.edgeCleanup !== false) cleanEdgeBand(out, w, h, ch, alpha, found.box, found.s, opts);
  const png = await sharp(out, { raw: { width: w, height: h, channels: ch } }).png().toBuffer();
  const { box, ...rest } = found;
  return { buffer: png, found: rest };
}

/**
 * Does a structure pass through band pixel (u, v)? True when, along one of 4 axes, the first non-band pixels on
 * BOTH sides deviate from the reference luma `ref` the same way as the pixel (`d`) — a line crossing the ring
 * continues outside it, a ring artefact does not.
 */
function crossesBand(Y, band, bw, bh, u, v, d, ref, maxStep) {
  if (Math.abs(d) < 3) return false;
  const need = Math.max(3, Math.abs(d) * 0.4);
  // first non-band spot along a ray; a thin line may drift a pixel off the ray → best match in its 3×3
  const side = (dx, dy) => {
    const len = Math.hypot(dx, dy);
    for (let t = 1; t <= maxStep; t++) {
      const uu = Math.round(u + (dx / len) * t);
      const vv = Math.round(v + (dy / len) * t);
      if (uu < 0 || vv < 0 || uu >= bw || vv >= bh) return null;
      if (band[vv * bw + uu]) continue;
      let best = 0;
      for (let j = -1; j <= 1; j++) {
        for (let i = -1; i <= 1; i++) {
          const x = uu + i;
          const y = vv + j;
          if (x < 0 || y < 0 || x >= bw || y >= bh || band[y * bw + x]) continue;
          const e = (Y[y * bw + x] - ref) * Math.sign(d);
          if (e > best) best = e;
        }
      }
      return best * Math.sign(d);
    }
    return null;
  };
  for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [1, -1], [2, 1], [1, 2], [2, -1], [1, -2]]) {
    const a = side(dx, dy);
    const b = side(-dx, -dy);
    if (a == null || b == null) continue;
    if (Math.sign(a) === Math.sign(d) && Math.sign(b) === Math.sign(d) && Math.abs(a) >= need && Math.abs(b) >= need) return true;
  }
  return false;
}

/** Binary dilation (square, radius r) of a mask. */
function dilate(mask, w, h, r) {
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!mask[y * w + x]) continue;
      for (let dy = -r; dy <= r; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= h) continue;
        for (let dx = -r; dx <= r; dx++) {
          const xx = x + dx;
          if (xx >= 0 && xx < w) out[yy * w + xx] = 1;
        }
      }
    }
  }
  return out;
}

/**
 * Cleanup after the un-blend. Compression (4:2:0 chroma) and anti-aliasing leave a faint ring along the sparkle
 * outline. Reference = per-pixel median luma / chroma of the nearby pixels outside the edge band (window r + 3,
 * band = dilate − erode of a > 0.08, r ≈ 2 px at source scale):
 * - band pixels take the reference luma when within `edgeTolerance` (12) of it or when they are a lone speck (≤ 48
 *   off, ≤ 2 similar pixels in the window, at most one 8-neighbour deviating the same way), and the reference chroma when
 *   within `chromaTolerance` (24);
 * - inside the sparkle only lone specks ≥ 8 off are replaced.
 * Band pixels on a line that crosses the ring (`crossesBand`: the same deviation continues outside the band on both
 * sides) and strong line art (far off the reference) are kept; texture under the sparkle is kept. Mutates `out` (raw pixels); returns the number of pixels changed.
 */
export function cleanEdgeBand(out, w, h, ch, alpha, box, s, { edgeTolerance = 12, chromaTolerance = 24, edgeRadius } = {}) {
  const { x: bx, y: by, w: bw, h: bh } = box;
  const r = edgeRadius ?? Math.max(2, Math.round(2 * s));
  const N = bw * bh;
  const core = new Uint8Array(N);
  const notCore = new Uint8Array(N);
  const any = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    core[i] = alpha[i] > 0.08 ? 1 : 0;
    notCore[i] = core[i] ? 0 : 1;
    any[i] = alpha[i] > 0.02 ? 1 : 0;
  }
  const grownCore = dilate(core, bw, bh, r);
  const notEroded = dilate(notCore, bw, bh, r);
  const area = dilate(any, bw, bh, r);
  const band = new Uint8Array(N); // the edge ring: dilate(core) − erode(core)
  for (let i = 0; i < N; i++) band[i] = grownCore[i] && notEroded[i] ? 1 : 0;
  // luma / chroma planes of the un-blended pixels
  const Y = new Float32Array(N);
  const Cb = new Float32Array(N);
  const Cr = new Float32Array(N);
  for (let v = 0; v < bh; v++) {
    for (let u = 0; u < bw; u++) {
      const j = ((by + v) * w + bx + u) * ch;
      const k = v * bw + u;
      Y[k] = out[j] * 0.299 + out[j + 1] * 0.587 + out[j + 2] * 0.114;
      Cb[k] = out[j + 2] - Y[k];
      Cr[k] = out[j] - Y[k];
    }
  }
  const med = (a) => {
    a.sort((x, y) => x - y);
    return a[a.length >> 1];
  };
  const maxR = Math.max(bw, bh);
  const ys = [];
  const cbs = [];
  const crs = [];
  let changed = 0;
  for (let v = 0; v < bh; v++) {
    for (let u = 0; u < bw; u++) {
      const k = v * bw + u;
      if (!area[k]) continue;
      ys.length = 0;
      cbs.length = 0;
      crs.length = 0;
      const R = r + 3;
      for (let vv = Math.max(0, v - R); vv <= Math.min(bh - 1, v + R); vv++) {
        for (let uu = Math.max(0, u - R); uu <= Math.min(bw - 1, u + R); uu++) {
          const q = vv * bw + uu;
          if (band[q] || q === k) continue;
          ys.push(Y[q]);
          cbs.push(Cb[q]);
          crs.push(Cr[q]);
        }
      }
      const n = ys.length;
      if (n < 6) continue;
      let support = 0;
      for (let q = 0; q < n; q++) if (Math.abs(ys[q] - Y[k]) <= edgeTolerance) support++;
      const my = med(ys);
      const mcb = med(cbs);
      const mcr = med(crs);
      let y = Y[k];
      let cb = Cb[k];
      let cr = Cr[k];
      const dy = Math.abs(y - my);
      const spike = dy <= edgeTolerance * 4 && support <= 2; // a lone value: no other pixel around shares it
      const inBand = band[k] === 1;
      if (inBand && crossesBand(Y, band, bw, bh, u, v, Y[k] - my, my, r + 3)) continue; // a line through the ring
      // a speck of 1–2 pixels: at most one 8-neighbour deviates the same way (a line has neighbours on both sides)
      let lone = spike;
      if (lone) {
        const d = Y[k] - my;
        let alike = 0;
        for (let j = -1; j <= 1; j++) {
          for (let i = -1; i <= 1; i++) {
            const x = u + i;
            const yy = v + j;
            if ((!i && !j) || x < 0 || yy < 0 || x >= bw || yy >= bh) continue;
            if ((Y[yy * bw + x] - my) * Math.sign(d) >= Math.abs(d) * 0.5) alike++;
          }
        }
        lone = alike <= 1;
      }
      if (inBand ? dy <= edgeTolerance || lone : lone && dy >= edgeTolerance * 0.66) y = my;
      if (inBand && Math.abs(cb - mcb) <= chromaTolerance && Math.abs(cr - mcr) <= chromaTolerance) {
        cb = mcb;
        cr = mcr;
      }
      if (y === Y[k] && cb === Cb[k] && cr === Cr[k]) continue;
      const R8 = y + cr;
      const B8 = y + cb;
      const G8 = (y - 0.299 * R8 - 0.114 * B8) / 0.587;
      const j = ((by + v) * w + bx + u) * ch;
      out[j] = Math.max(0, Math.min(255, Math.round(R8)));
      out[j + 1] = Math.max(0, Math.min(255, Math.round(G8)));
      out[j + 2] = Math.max(0, Math.min(255, Math.round(B8)));
      changed++;
    }
  }
  return changed;
}

/** `removeWatermarkDetailed(...).buffer`. */
export async function removeWatermark(buffer, opts = {}) {
  return (await removeWatermarkDetailed(buffer, opts)).buffer;
}

/**
 * Stamp a synthetic sparkle (tests): observed = orig × (1 − a) + 255 × a at the predicted spot (+ offset).
 * @returns {Promise<Buffer>} PNG
 */
export async function addWatermark(buffer, { dx = 0, dy = 0, gain = 1 } = {}) {
  const t = await loadWatermarkTemplate();
  const { data, info } = await sharp(buffer).raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h, channels: ch } = info;
  const p = predictWatermark(w, h);
  const cand = { s: p.s, cx: p.cx + dx, cy: p.cy + dy };
  const alpha = watermarkAlpha(t, cand, 0, 0, w, h);
  const out = Buffer.from(data);
  for (let q = 0; q < w * h; q++) {
    const a = Math.min(1, alpha[q] * gain);
    if (!a) continue;
    for (let c = 0; c < 3; c++) out[q * ch + c] = Math.round(data[q * ch + c] * (1 - a) + 255 * a);
  }
  return sharp(out, { raw: { width: w, height: h, channels: ch } }).png().toBuffer();
}
