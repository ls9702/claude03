// Pure math helpers shared by the 3D board (no three.js, no DOM → unit-testable in node).

export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (t) => {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
};
export const easeOutCubic = (t) => 1 - (1 - clamp(t, 0, 1)) ** 3;
export const easeInOutCubic = (t) => {
  const x = clamp(t, 0, 1);
  return x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2;
};
export const easeOutBack = (t) => {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  const x = clamp(t, 0, 1);
  return 1 + c3 * (x - 1) ** 3 + c1 * (x - 1) ** 2;
};

/** Uniform Catmull-Rom through 2D points [{x,z}] → dense polyline (endpoints included). */
export function catmullRom(points, samplesPerSegment = 12) {
  if (points.length < 2) return points.map((p) => ({ x: p.x, z: p.z }));
  const P = (i) => points[clamp(i, 0, points.length - 1)];
  const out = [];
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = P(i - 1);
    const p1 = P(i);
    const p2 = P(i + 1);
    const p3 = P(i + 2);
    for (let s = 0; s < samplesPerSegment; s++) {
      const t = s / samplesPerSegment;
      const t2 = t * t;
      const t3 = t2 * t;
      const f = (a, b, c, d) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push({ x: f(p0.x, p1.x, p2.x, p3.x), z: f(p0.z, p1.z, p2.z, p3.z) });
    }
  }
  const last = points.at(-1);
  out.push({ x: last.x, z: last.z });
  return out;
}

/** Cumulative arc lengths of a polyline. */
export function arcLengths(poly) {
  const acc = [0];
  for (let i = 1; i < poly.length; i++) acc.push(acc[i - 1] + Math.hypot(poly[i].x - poly[i - 1].x, poly[i].z - poly[i - 1].z));
  return acc;
}

/**
 * Point + unit tangent at arc length s along a polyline (clamped to the ends).
 * @returns {{x,z,tx,tz}}
 */
export function pointAt(poly, s, acc = arcLengths(poly)) {
  const total = acc.at(-1);
  const d = clamp(s, 0, total);
  let lo = 0;
  let hi = acc.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (acc[mid] <= d) lo = mid;
    else hi = mid;
  }
  const a = poly[lo];
  const b = poly[hi];
  const seg = acc[hi] - acc[lo] || 1;
  const t = (d - acc[lo]) / seg;
  const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
  return { x: lerp(a.x, b.x, t), z: lerp(a.z, b.z, t), tx: (b.x - a.x) / len, tz: (b.z - a.z) / len };
}

/** n points evenly spaced by arc length (first and last included). */
export function resample(poly, n) {
  const acc = arcLengths(poly);
  const total = acc.at(-1);
  if (n <= 1) return [pointAt(poly, 0, acc)];
  return Array.from({ length: n }, (_, i) => pointAt(poly, (total * i) / (n - 1), acc));
}

/** Yaw (rotation.y) that points an object's +z along the tangent (tx, tz). */
export const yawOf = (tx, tz) => Math.atan2(tx, tz);

/** Small deterministic PRNG (mulberry32) for prop placement. */
export function prng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- roulette ----------
export const ROULETTE_SEGMENTS = 10;
const TAU = Math.PI * 2;
const SEG = TAU / ROULETTE_SEGMENTS;

/** Wheel angle (radians, CCW) at which value v (1..10) sits under the top pointer, in [0, 2π). */
export function rouletteRestAngle(value) {
  const v = clamp(Math.round(value), 1, ROULETTE_SEGMENTS);
  return (((v - 0.5) * SEG) % TAU + TAU) % TAU;
}

/** Value under the pointer for a wheel angle (inverse of rouletteRestAngle). */
export function rouletteValueAt(angle) {
  const a = ((angle % TAU) + TAU) % TAU;
  return (Math.floor(a / SEG) % ROULETTE_SEGMENTS) + 1;
}

/**
 * Final angle for a spin that starts at `current`, turns at least `turns` full rotations and stops
 * with `value` under the pointer. `jitter` ∈ [-1, 1] offsets inside the segment (kept off the edges).
 */
export function rouletteTargetAngle(current, value, turns = 4, jitter = 0) {
  const rest = rouletteRestAngle(value) + clamp(jitter, -1, 1) * SEG * 0.35;
  const base = current + turns * TAU;
  const k = Math.ceil((base - rest) / TAU);
  return rest + k * TAU;
}

/** Parabolic hop: height at t∈[0,1] for a jump of peak height h. */
export const hopHeight = (t, h) => 4 * h * t * (1 - t);

// ---------- CH-1 pawn squash & stretch (procedural; volume-preserving: sxz = 1 / √sy, pivot at the feet) ----------
const vol = (sy) => ({ sy, sxz: 1 / Math.sqrt(sy) });
/** Share of a hop spent squashing before take-off / after touching down (the pawn only travels in between). */
export const HOP_SQUASH = 0.16;

/**
 * One hop between tiles at k ∈ [0, 1]: anticipation squash → stretched take-off → neutral apex → slight stretch while
 * falling → landing squash. `y` = jump height (0 at both ends), `move` = horizontal progress (0 → 1 while airborne).
 */
export function hopPose(k, h = 0.75) {
  const q = clamp(k, 0, 1);
  if (q < HOP_SQUASH) return { y: 0, move: 0, ...vol(1 - 0.17 * Math.sin(((q / HOP_SQUASH) * Math.PI) / 2)) };
  if (q > 1 - HOP_SQUASH) return { y: 0, move: 1, ...vol(1 - 0.2 * Math.sin(((q - (1 - HOP_SQUASH)) / HOP_SQUASH) * Math.PI)) };
  const j = (q - HOP_SQUASH) / (1 - 2 * HOP_SQUASH);
  const stretch = j < 0.5 ? 0.16 * Math.cos(j * Math.PI) : 0.08 * Math.sin((j - 0.5) * 2 * Math.PI);
  const sy = lerp(0.83, 1 + stretch, Math.min(1, j / 0.12)); // snap out of the anticipation squash
  return { y: hopHeight(j, h), move: j, ...vol(sy) };
}

/** Settle wobble after the last hop, s ∈ [0, 1] (damped squash ↔ stretch, ends at rest). */
export function landPose(s) {
  const q = clamp(s, 0, 1);
  return { y: 0, ...vol(1 - 0.15 * Math.sin(q * Math.PI * 3) * (1 - q)) };
}

/** Current-turn bounce at time t (s): little hops with a squash at each contact. */
export function bobPose(t, { height = 0.14, speed = 3.2 } = {}) {
  const y = Math.abs(Math.sin(t * speed)) * height;
  const contact = Math.max(0, 1 - y / (height * 0.3));
  return { y, ...vol(1 - 0.1 * contact + 0.05 * (y / height)) };
}

/** Idle breathing at time t (s), desynchronised per pawn by `phase`. */
export function breathePose(t, phase = 0, amp = 0.025) {
  return { y: 0, ...vol(1 + amp * Math.sin(t * 2.2 + phase)) };
}

/**
 * Screen box of the roulette inside a w×h canvas (CSS px, y from the top) = the single source of its place. The square holds
 * the tilted wheel and its pull ball.
 *   active = spinning: the giant wheel over the right side (portrait: across the upper half)
 *   idle   = waiting for my pull: a little smaller, bottom right (portrait: right, above the command row)
 *   mini   = my turn while the whole-map view is open: a small dial in the bottom-right corner
 * `sheet` = height of the aim panel along the bottom of an upright phone (실력 룰렛): the waiting wheel stands on top of it.
 * The waiting ball bounces `WHEEL_DROP` (share of the box) below the box: that strip is kept free of the screen edge and the key hints.
 */
export const WHEEL_DROP = 0.07;
/** Height of plate, clock and pins at the top of an upright phone (css px). */
const PORT_HUD = 146;
export function rouletteRegion(mode, w, h, { beside = 0, sheet = 0 } = {}) {
  const narrow = w < h * 0.9;
  if (narrow && sheet > 0 && mode !== 'active') {
    const size = Math.round(Math.min(w * 0.8, h * 0.4, Math.max(110, h - sheet - 70)));
    return { x: Math.round((w - size) / 2), y: Math.round(h - sheet - size), size };
  }
  if (mode === 'active') {
    // (upright phone: from under the row of pins — the dial starts 9 % below its box — to over the name of the acting pin, ball included)
    const size = Math.round(narrow ? Math.min(w * 0.96, h * 0.5, Math.max(110, (h * 0.6 - PORT_HUD) / 0.91)) : Math.min(h * 0.92, w * 0.5));
    const x = Math.round(narrow ? w - size - Math.max(4, (w - size) * 0.35) : w - size - Math.min(w * 0.015, 24));
    const y = Math.round(narrow ? Math.max(6, h * 0.15, h > 480 ? PORT_HUD - size * 0.09 : 0) : (h - size) * 0.55);
    return { x, y, size };
  }
  if (mode === 'mini') {
    const size = Math.round(narrow ? Math.min(w * 0.34, h * 0.22) : Math.min(h * 0.3, w * 0.2));
    const keys = narrow ? h * 0.13 : h <= 520 ? 58 : h * 0.1; // the row of keys below it
    return { x: Math.round(w - size - 8 - beside), y: Math.round(h - keys - size * (1 + WHEEL_DROP)), size };
  }
  const size = Math.round(narrow ? Math.min(w * 0.68, h * (h < 700 ? 0.3 : 0.36)) : Math.min(h * 0.72, w * 0.42)); // short phones: clear of the pieces
  return { x: Math.round(w - size - (narrow ? 0 : Math.min(w * 0.01, 16))), y: Math.round(narrow ? h * 0.87 - size : h - size * (1 + WHEEL_DROP) - Math.max(3, h * 0.006)), size };
}
