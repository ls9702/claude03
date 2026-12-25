// Stage 9 — pure placement of the 3D 시상대 pawns (no three / DOM; node-tested).
// Steps: 1 centre (x 0), 2 left (x −2.3), 3 right (x +2.3); tied characters share a step side by side. Everyone else
// stands on the stage floor in two flanks beside the podium (alternating left / right, stepping outwards), clear of the steps.
// `podiumFit` = how far the camera must stand so that every guest, tag and step stays inside the picture all along its swing.

export const STEP_X = { 1: 0, 2: -2.3, 3: 2.3 };
const STEP_W = 2.2;
const FLANK_X = 4.25;
const FLANK_GAP = 1.36;

/**
 * @param {number[]} steps  per character: 1 | 2 | 3 (podium step) or 0 (others), in ranking order
 * @returns {{x: number, z: number, step: number, face: number}[]}
 */
export function podiumSlots(steps = []) {
  const out = new Array(steps.length);
  for (const s of [1, 2, 3]) {
    const idx = steps.map((v, i) => (v === s ? i : -1)).filter((i) => i >= 0);
    const k = idx.length;
    const gap = k > 1 ? Math.min(0.75, (STEP_W - 0.5) / (k - 1)) : 0;
    idx.forEach((i, j) => {
      out[i] = { x: +(STEP_X[s] + (j - (k - 1) / 2) * gap).toFixed(3), z: k > 1 ? (j % 2 ? -0.25 : 0.2) : 0, step: s, face: 0 };
    });
  }
  let n = 0;
  steps.forEach((v, i) => {
    if (out[i]) return;
    const side = n % 2 ? 1 : -1;
    const ring = Math.floor(n / 2);
    out[i] = { x: +(side * (FLANK_X + ring * FLANK_GAP)).toFixed(3), z: +(0.35 + ring * 0.3).toFixed(3), step: 0, face: +(-side * 0.35).toFixed(3) };
    n++;
  });
  return out;
}

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** Camera axes for an orbit angle `a` (around y) and a height angle `el` (radians over the floor). */
export function podiumAxes(a, el) {
  const back = [Math.sin(a) * Math.cos(el), Math.sin(el), Math.cos(a) * Math.cos(el)];
  const right = [Math.cos(a), 0, -Math.sin(a)];
  const up = [-Math.sin(a) * Math.sin(el), Math.cos(el), -Math.cos(a) * Math.sin(el)];
  return { back, right, up };
}

/**
 * Nearest camera (distance `r` from the look-at height `y` on the podium's axis) that keeps every point inside the picture minus
 * `inset` for all orbit angles −swing … +swing.
 * @param {{x: number, y: number, z: number, w?: number}[]} points  `w` = half width across the picture (figures and tags face the camera)
 * @param {{aspect?: number, fov?: number, el?: number, swing?: number, inset?: {top?, bottom?, side?}}} [o]  inset = shares of the picture
 * @returns {{r: number, y: number}}
 */
export function podiumFit(points, { aspect = 16 / 9, fov = 38, el = 0.24, swing = 0.3, inset = {} } = {}) {
  const tV = Math.tan((fov * Math.PI) / 360);
  const tH = tV * Math.max(0.1, aspect);
  const kt = (1 - 2 * (inset.top ?? 0.04)) * tV;
  const kb = (1 - 2 * (inset.bottom ?? 0.04)) * tV;
  const kx = (1 - 2 * (inset.side ?? 0.02)) * tH;
  let best = null;
  const angles = swing ? [-swing, -swing / 2, 0, swing / 2, swing] : [0];
  for (let y = 0.2; y <= 4.001; y += 0.1) {
    let v0 = 1; // for the height
    let r = 1; // … and the width
    for (const a of angles) {
      const ax = podiumAxes(a, el);
      for (const p of points) {
        const v = [p.x, p.y - y, p.z];
        const z = dot(v, ax.back);
        const x = Math.abs(dot(v, ax.right)) + (p.w ?? 0);
        const h = dot(v, ax.up);
        v0 = Math.max(v0, z + (h > 0 ? h / kt : -h / kb));
        r = Math.max(r, z + x / kx);
      }
    }
    // the height decides where to look (centred between the margins), the width only how far away
    if (!best || v0 < best.v - 1e-6) best = { v: v0, r: Math.max(v0, r), y: +y.toFixed(2) };
  }
  return { r: best.r, y: best.y };
}
