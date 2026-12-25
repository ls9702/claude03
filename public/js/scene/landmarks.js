// Procedural vertex-coloured models: Korean and 🐹-world landmarks, trees, playground, the peg-car player piece…
// Everything here works without any asset file. Same shape as the pack models of kit.js (which re-exports both):
// a "raw model" {pos (soup), nor, ci (palette index per corner), pal [{rgb, slot?, shade}]} is painted by `paintModel`.
// Units: a road tile ≈ 2 × 1.9; origin = footprint centre on y = 0; front = +z. Budget ≤ 700 triangles each.
import * as THREE from 'three';

// ---------------------------------------------------------------- colours
/** Shared town palette (sRGB), the same values as scripts/build-models.mjs. */
export const TOWN = {
  white: '#fdfaf2', cream: '#fff0d2', sand: '#ecd2a2', tan: '#dfb077', brown: '#a9683c', bark: '#8c5a36', soil: '#b5743f', stone: '#cfc9bd', rock: '#b4b0ad', slate: '#8d93a8',
  steel: '#c3cbd8', dark: '#5d6273', black: '#3b3f4d', glass: '#86d3f7', deepGlass: '#5fb3ea', red: '#ee4538', orange: '#ff8a2a', yellow: '#ffc935', gold: '#ffc02e', lime: '#a6e04a',
  leaf: '#72d043', deepLeaf: '#37b45c', teal: '#2cbcae', sky: '#58b9f2', blue: '#3a83ee', navy: '#3d56a6', purple: '#9a6be6', pink: '#ff8fbd', snow: '#f3f9ff',
};
const T = TOWN;
const rgbOf = (hex) => {
  const h = hex.length === 4 ? hex.replace(/[0-9a-f]/gi, '$&$&') : hex;
  return [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
};
const TO_LINEAR = Float32Array.from({ length: 256 }, (_, i) => (i / 255 <= 0.04045 ? i / 255 / 12.92 : ((i / 255 + 0.055) / 1.055) ** 2.4));
const clamp255 = (x) => (x < 0 ? 0 : x > 255 ? 255 : Math.round(x));
const SNOW = rgbOf(T.snow);
/** Slots a single-colour tint goes to, first one the model has. */
export const MAIN_SLOTS = ['body', 'roof', 'awning', 'leaf', 'wall', 'accent', 'gold', 'rock', 'soil'];

/** Smooth corner normals across edges flatter than `deg`; soup in, soup out. */
export function creaseNormals(pos, deg = 35) {
  const n = pos.length / 9;
  const cos = Math.cos((deg * Math.PI) / 180);
  const face = new Float32Array(n * 3); // area-weighted
  const unit = new Float32Array(n * 3);
  const at = new Map();
  const ids = new Int32Array(n * 3);
  const list = [];
  for (let t = 0; t < n; t++) {
    const o = t * 9;
    const [ux, uy, uz] = [pos[o + 3] - pos[o], pos[o + 4] - pos[o + 1], pos[o + 5] - pos[o + 2]];
    const [vx, vy, vz] = [pos[o + 6] - pos[o], pos[o + 7] - pos[o + 1], pos[o + 8] - pos[o + 2]];
    const c = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const l = Math.hypot(...c) || 1;
    for (let k = 0; k < 3; k++) {
      face[t * 3 + k] = c[k];
      unit[t * 3 + k] = c[k] / l;
      const key = `${Math.round(pos[o + k * 3] * 2e3)},${Math.round(pos[o + k * 3 + 1] * 2e3)},${Math.round(pos[o + k * 3 + 2] * 2e3)}`;
      let id = at.get(key);
      if (id === undefined) at.set(key, (id = list.push([]) - 1));
      ids[t * 3 + k] = id;
      list[id].push(t);
    }
  }
  const nor = new Float32Array(pos.length);
  for (let t = 0; t < n; t++)
    for (let k = 0; k < 3; k++) {
      let [x, y, z] = [0, 0, 0];
      for (const j of list[ids[t * 3 + k]]) {
        if (unit[t * 3] * unit[j * 3] + unit[t * 3 + 1] * unit[j * 3 + 1] + unit[t * 3 + 2] * unit[j * 3 + 2] <= cos) continue;
        x += face[j * 3];
        y += face[j * 3 + 1];
        z += face[j * 3 + 2];
      }
      const l = Math.hypot(x, y, z);
      const o = t * 9 + k * 3;
      nor[o] = l ? x / l : unit[t * 3];
      nor[o + 1] = l ? y / l : unit[t * 3 + 1];
      nor[o + 2] = l ? z / l : unit[t * 3 + 2];
    }
  return nor;
}

/** Tint argument → {slot | '#hex': '#hex' | ['#bottom', '#top']}. A plain colour (or pair) goes to the model's main slot. */
export function tintMap(model, tint, palette) {
  const one = typeof tint === 'string' || Array.isArray(tint);
  const main = one ? MAIN_SLOTS.find((s) => model.pal.some((p) => p.slot === s)) : null;
  return { ...(one ? (main ? { [main]: tint } : {}) : tint), ...palette };
}

/** Linear colours per corner of a raw model. `snow` 0..1 whitens faces that look up. */
export function paintModel(model, { tint, palette, snow = 0 } = {}) {
  const map = tint || palette ? tintMap(model, tint, palette) : null;
  const n = model.ci.length;
  const out = new Float32Array(n * 3);
  const flat = new Uint8Array(model.pal.length * 3);
  const ramps = new Map();
  model.pal.forEach((p, i) => {
    const to = map && (map[p.slot] ?? map[p.hex]);
    let rgb = p.rgb;
    if (Array.isArray(to)) {
      if (!ramps.has(p.slot)) ramps.set(p.slot, { lo: Infinity, hi: -Infinity, a: rgbOf(to[0]), b: rgbOf(to[1]) });
      model.pal[i].ramp = ramps.get(p.slot);
    } else if (to) rgb = rgbOf(to).map((x) => x * p.shade);
    for (let k = 0; k < 3; k++) flat[i * 3 + k] = clamp255(rgb[k]);
  });
  if (ramps.size)
    for (let i = 0; i < n; i++) {
      const r = model.pal[model.ci[i]].ramp;
      if (!r) continue;
      const y = model.pos[i * 3 + 1];
      if (y < r.lo) r.lo = y;
      if (y > r.hi) r.hi = y;
    }
  for (let i = 0; i < n; i++) {
    const c = model.ci[i];
    const p = model.pal[c];
    let [r, g, b] = [flat[c * 3], flat[c * 3 + 1], flat[c * 3 + 2]];
    if (p.ramp) {
      const k = (model.pos[i * 3 + 1] - p.ramp.lo) / (p.ramp.hi - p.ramp.lo || 1);
      [r, g, b] = p.ramp.a.map((x, j) => (x + (p.ramp.b[j] - x) * k) * p.shade);
    }
    if (snow) {
      const o = Math.floor(i / 3) * 9; // whole triangles turn white → crisp toy snow
      const up = (model.nor[o + 1] + model.nor[o + 4] + model.nor[o + 7]) / 3;
      const k = up > 0.45 && p.slot !== 'glass' && p.slot !== 'wheel' ? snow : 0;
      [r, g, b] = [r + (SNOW[0] - r) * k, g + (SNOW[1] - g) * k, b + (SNOW[2] - b) * k];
    }
    out[i * 3] = TO_LINEAR[clamp255(r)];
    out[i * 3 + 1] = TO_LINEAR[clamp255(g)];
    out[i * 3 + 2] = TO_LINEAR[clamp255(b)];
  }
  if (ramps.size) for (const p of model.pal) delete p.ramp;
  return out;
}

/** Raw model → non-indexed BufferGeometry {position, normal, color}: merges with everything made by geo.js. */
export function modelGeometry(model, opts) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(model.pos.slice(), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(model.nor.slice(), 3));
  g.setAttribute('color', new THREE.BufferAttribute(paintModel(model, opts), 3));
  return g;
}

// ---------------------------------------------------------------- builder
const D = Math.PI / 180;
const IDENT = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0]; // 3 × 4, row major
const times = (a, b) => {
  const o = new Array(12);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) o[r * 4 + c] = a[r * 4] * b[c] + a[r * 4 + 1] * b[4 + c] + a[r * 4 + 2] * b[8 + c] + (c === 3 ? a[r * 4 + 3] : 0);
  return o;
};
/** Yaw · pitch · roll, degrees. */
const place = ({ x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, s = 1 }) => {
  const [sx, sy, sz] = typeof s === 'number' ? [s, s, s] : s;
  const [cx, nx, cy, ny, cz, nz] = [Math.cos(rx * D), Math.sin(rx * D), Math.cos(ry * D), Math.sin(ry * D), Math.cos(rz * D), Math.sin(rz * D)];
  return [
    (cy * cz + ny * nx * nz) * sx, (-cy * nz + ny * nx * cz) * sy, ny * cx * sz, x,
    cx * nz * sx, cx * cz * sy, -nx * sz, y,
    (-ny * cz + cy * nx * nz) * sx, (ny * nz + cy * nx * cz) * sy, cy * cx * sz, z,
  ];
};

/** Colour spec: '#rrggbb' | 'slot:#rrggbb' | either with '@shade'. Faces are counter-clockwise seen from outside. */
class Builder {
  constructor() {
    this.pos = [];
    this.ci = [];
    this.pal = [];
    this.keys = new Map();
    this.m = IDENT;
  }
  color(spec) {
    if (!this.keys.has(spec)) {
      const [, slot, hex, shade] = /^(?:([a-z]+):)?(#[0-9a-f]{3,6})(?:@([\d.]+))?$/i.exec(spec);
      const k = Number(shade ?? 1);
      this.keys.set(spec, this.pal.push({ slot, hex, shade: k, rgb: rgbOf(hex).map((x) => clamp255(x * k)) }) - 1);
    }
    return this.keys.get(spec);
  }
  at(t, fn) {
    const m = this.m;
    this.m = times(m, place(t));
    fn(this);
    this.m = m;
    return this;
  }
  tri(a, b, c, col) {
    const [u, v] = [b, c].map((p) => p.map((x, k) => x - a[k]));
    if (Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) < 1e-9) return; // no area
    const i = this.color(col);
    const m = this.m;
    for (const [x, y, z] of [a, b, c]) this.pos.push(m[0] * x + m[1] * y + m[2] * z + m[3], m[4] * x + m[5] * y + m[6] * z + m[7], m[8] * x + m[9] * y + m[10] * z + m[11]);
    this.ci.push(i, i, i);
  }
  quad(a, b, c, d, col) {
    this.tri(a, b, c, col);
    this.tri(a, c, d, col);
  }
  /** Box standing on y (base) centred on x/z. `top` colour, `taper` [x, z] scale of the top, `bottom` adds the underside. */
  box(w, h, d, col, { x = 0, y = 0, z = 0, top = col, taper = [1, 1], bottom = false, back = true, shift = [0, 0] } = {}) {
    const p = (sx, sy, sz) => [x + (sx * w * (sy ? taper[0] : 1)) / 2 + (sy ? shift[0] : 0), y + (sy ? h : 0), z + (sz * d * (sy ? taper[1] : 1)) / 2 + (sy ? shift[1] : 0)];
    this.quad(p(-1, 0, 1), p(1, 0, 1), p(1, 1, 1), p(-1, 1, 1), col);
    if (back) this.quad(p(1, 0, -1), p(-1, 0, -1), p(-1, 1, -1), p(1, 1, -1), col);
    this.quad(p(1, 0, 1), p(1, 0, -1), p(1, 1, -1), p(1, 1, 1), col);
    this.quad(p(-1, 0, -1), p(-1, 0, 1), p(-1, 1, 1), p(-1, 1, -1), col);
    if (top) this.quad(p(-1, 1, 1), p(1, 1, 1), p(1, 1, -1), p(-1, 1, -1), top);
    if (bottom) this.quad(p(-1, 0, -1), p(1, 0, -1), p(1, 0, 1), p(-1, 0, 1), bottom === true ? col : bottom);
    return this;
  }
  /** Rings [[radius, y, colour?]…] revolved with n sides; `mod(i, ring)` scales the radius, sx / sz squash. Radius 0 closes. */
  lathe(n, rings, col, { x = 0, y = 0, z = 0, sx = 1, sz = 1, turn = 0, mod = null, cap = false } = {}) {
    const p = (i, k) => {
      const a = ((i % n) / n) * Math.PI * 2 + turn * D;
      const r = rings[k][0] * (mod ? mod(i % n, k) : 1);
      return [x + Math.sin(a) * r * sx, y + rings[k][1], z + Math.cos(a) * r * sz];
    };
    for (let k = 0; k + 1 < rings.length; k++) {
      const c = rings[k][2] ?? col;
      for (let i = 0; i < n; i++) {
        if (rings[k][0] === 0) this.tri(p(i, k), p(i + 1, k + 1), p(i, k + 1), c);
        else if (rings[k + 1][0] === 0) this.tri(p(i, k), p(i + 1, k), p(i, k + 1), c);
        else this.quad(p(i, k), p(i + 1, k), p(i + 1, k + 1), p(i, k + 1), c);
      }
    }
    if (cap) {
      const k = rings.length - 1;
      for (let i = 1; i + 1 < n; i++) this.tri(p(0, k), p(i, k), p(i + 1, k), cap === true ? (rings[k][2] ?? col) : cap);
    }
    return this;
  }
  cyl(r, h, n, col, o = {}) {
    return this.lathe(n, [[r, 0], [o.r1 ?? r, h]], col, { cap: true, ...o });
  }
  /** Low-poly ball: m rings of n sides; `half` = dome. */
  ball(r, n, m, col, { sy = 1, half = false, ...o } = {}) {
    const rings = [];
    for (let k = 0; k <= m; k++) {
      const a = half ? (k / m) * (Math.PI / 2) : -Math.PI / 2 + (k / m) * Math.PI;
      rings.push([k === m || (!half && k === 0) ? 0 : Math.cos(a) * r, Math.sin(a) * r * sy]);
    }
    return this.lathe(n, rings, col, o);
  }
  /** n-sided tube along a polyline; `r` number or per-point array. Closed ends. */
  tube(pts, r, n, col, { up = [0, 1, 0], caps = true, loop = false, turn = 0 } = {}) {
    const N = pts.length;
    const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
    const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const norm = (a) => {
      const l = Math.hypot(...a) || 1;
      return a.map((v) => v / l);
    };
    const rings = pts.map((p, i) => {
      const t = norm(sub(pts[loop ? (i + 1) % N : Math.min(N - 1, i + 1)], pts[loop ? (i + N - 1) % N : Math.max(0, i - 1)]));
      let side = cross(t, up);
      if (Math.hypot(...side) < 1e-3) side = cross(t, [0, 0, 1]);
      side = norm(side);
      const v = cross(side, t);
      const rad = Array.isArray(r) ? r[i] : r;
      return Array.from({ length: n }, (_, k) => {
        const a = (k / n) * Math.PI * 2 + turn * D;
        return p.map((c, j) => c + (side[j] * Math.cos(a) - v[j] * Math.sin(a)) * rad);
      });
    });
    for (let i = 0; i + (loop ? 0 : 1) < N; i++) for (let k = 0; k < n; k++) this.quad(rings[i][k], rings[i][(k + 1) % n], rings[(i + 1) % N][(k + 1) % n], rings[(i + 1) % N][k], col);
    if (caps && !loop) for (let k = 1; k + 1 < n; k++) {
      this.tri(rings[0][0], rings[0][k + 1], rings[0][k], col);
      this.tri(rings[N - 1][0], rings[N - 1][k], rings[N - 1][k + 1], col);
    }
    return this;
  }
  /** Extruded outline [[x, y]…] (counter-clockwise from the front), z from −d/2 to d/2. */
  extrude(pts, d, col, { side = col, back = false, x = 0, y = 0, z = 0, open = [] } = {}) {
    const P = (p, s) => [x + p[0], y + p[1], z + (s * d) / 2];
    for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(pts.map((p) => new THREE.Vector2(p[0], p[1])), [])) {
      this.tri(P(pts[a], 1), P(pts[b], 1), P(pts[c], 1), col);
      if (back) this.tri(P(pts[a], -1), P(pts[c], -1), P(pts[b], -1), back === true ? col : back);
    }
    pts.forEach((p, i) => {
      if (open.includes(i)) return;
      const q = pts[(i + 1) % pts.length];
      this.quad(P(p, -1), P(q, -1), P(q, 1), P(p, 1), side);
    });
    return this;
  }
  /** Two-sided triangle (leaves, flags). */
  leaf(a, b, c, col) {
    this.tri(a, b, c, col);
    this.tri(a, c, b, col);
  }
  /** Flat panel facing +z (windows, doors, stripes). */
  panel(w, h, col, { x = 0, y = 0, z = 0 } = {}) {
    this.quad([x - w / 2, y, z], [x + w / 2, y, z], [x + w / 2, y + h, z], [x - w / 2, y + h, z], col);
    return this;
  }
  /** Rows of panels on a wall plane z, centred on x; `skip(col, row)`. */
  windows(cols, rows, { w, h, dx, dy, y, z, col, frame = null, skip = null, x = 0 }) {
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      if (skip?.(c, r)) continue;
      const o = { x: x + (c - (cols - 1) / 2) * dx, y: y + r * dy };
      if (frame) this.panel(w + 0.12, h + 0.12, frame, { x: o.x, y: o.y - 0.06, z });
      this.panel(w, h, col, { ...o, z: z + (frame ? 0.02 : 0) });
    }
    return this;
  }
  /** Gable roof, ridge along x, eaves over ±z; `gable` closes the ends in a wall colour. */
  gable(w, h, d, col, { x = 0, y = 0, z = 0, t = 0.1, over = 0.15, gable = null, edge = `${col.split('@')[0]}@0.82` } = {}) {
    const W = w / 2 + over;
    const Z = d / 2 + over;
    const k = h / (d / 2);
    const e = -over * k;
    for (const s of [1, -1]) {
      const q = (px, py, pz) => [x + px * s, y + py, z + pz * s];
      this.quad(q(-W, e + t, Z), q(W, e + t, Z), q(W, h + t, 0), q(-W, h + t, 0), col);
      this.quad(q(-W, e, Z), q(W, e, Z), q(W, e + t, Z), q(-W, e + t, Z), edge);
      this.quad(q(W, e, Z), q(W, h, 0), q(W, h + t, 0), q(W, e + t, Z), edge);
      this.quad(q(-W, h, 0), q(-W, e, Z), q(-W, e + t, Z), q(-W, h + t, 0), edge);
    }
    if (gable) {
      this.tri([x + w / 2, y, z + d / 2], [x + w / 2, y, z - d / 2], [x + w / 2, y + h, z], gable);
      this.tri([x - w / 2, y, z - d / 2], [x - w / 2, y, z + d / 2], [x - w / 2, y + h, z], gable);
    }
    return this;
  }
  /**
   * Korean tiled roof: concave slopes, eaves that rise at the corners, striped tile columns, white-lined ridge.
   * w × d = eave size, h = height, ridge = ridge length; eave colour under the tiles (단청 green for temples).
   */
  giwa(w, d, h, { y = 0, ridge = w * 0.62, lift = 0.28, nx = 8, nz = 4, nv = 3, col = `roof:${'#5b6b8c'}`, eave = T.white, t = 0.09, cap = '#f4efe2', hips = true } = {}) {
    const dark = `${col.split('@')[0]}@0.84`;
    const point = (u, v, side) => {
      const c = Math.abs(u) ** 3 * lift * v * v;
      const py = y + h * (1 - v) ** 1.45 + c;
      const out = 1 + 0.05 * Math.abs(u) ** 3 * v; // corners also reach out
      return side ? [(ridge / 2 + (w / 2 - ridge / 2) * v) * side * out, py, -u * side * (d / 2) * v * out] : [(ridge / 2 + (w / 2 - ridge / 2) * v) * u * out, py, (d / 2) * v * out];
    };
    for (const [n, side] of [[nx, 0], [nx, 2], [nz, 1], [nz, -1]]) {
      const p = (i, k) => {
        const u = -1 + (2 * i) / n;
        if (side !== 2) return point(u, k / nv, side);
        const q = point(u, k / nv, 0);
        return [-q[0], q[1], -q[2]];
      };
      for (let i = 0; i < n; i++) {
        const c = i % 2 ? dark : col;
        for (let k = 0; k < nv; k++) {
          if (k === 0 && Math.abs(side) === 1) this.tri(p(i, 1), p(i + 1, 1), p(i, 0), c);
          else this.quad(p(i, k + 1), p(i + 1, k + 1), p(i + 1, k), p(i, k), c);
        }
        const [a, b] = [p(i, nv), p(i + 1, nv)];
        this.quad([a[0] * 0.985, a[1] - t, a[2] * 0.985], [b[0] * 0.985, b[1] - t, b[2] * 0.985], b, a, eave);
      }
    }
    const r = ridge / 2;
    this.tube([[-r - 0.12, y + h + 0.16, 0], [-r * 0.5, y + h + 0.05, 0], [r * 0.5, y + h + 0.05, 0], [r + 0.12, y + h + 0.16, 0]], 0.1, 4, cap, { turn: 45 });
    if (hips)
      for (const sx of [1, -1]) for (const sz of [1, -1]) {
        const pts = [0.12, 0.55, 1].map((v) => {
          const q = point(1, v, 0);
          return [q[0] * sx, q[1] + 0.04, q[2] * sz];
        });
        this.tube(pts, 0.075, 4, cap, { turn: 45, caps: false });
      }
    return this;
  }
}

// ---------------------------------------------------------------- definitions
const DEFS = new Map();
/** def(id, category, build(b), {tags, world, eras, crease, variants, sign, low, …}) */
const def = (id, category, build, info = {}) => DEFS.set(id, { id, category, build, info });
const sign = (x, y, z, w, h, yaw = 0, extra = {}) => ({ pos: [x, y, z], size: [w, h], yaw, ...extra });

// ---- trees and bushes (season colours through the `leaf` slot; a [bottom, top] pair gives the autumn / blossom gradient)
/** Conifer: skirts of 8 petals. */
const pine = (b, tiers, r, h, n = 8) => {
  b.lathe(5, [[0.15, 0], [0.11, 0.55]], `bark:${T.bark}`);
  for (let t = 0; t < tiers; t++) {
    const k = t / (tiers - 1 || 1);
    const R = r * (1 - 0.6 * k);
    const y0 = 0.42 + (h - 0.42) * (t / (tiers + 0.55));
    const y1 = t === tiers - 1 ? h : y0 + (h - 0.42) / (tiers - 0.55);
    const top = t === tiers - 1 ? 0 : R * 0.2;
    const turn = t * (180 / n);
    const P = (i, rad, y) => {
      const a = ((i / n) * 360 + turn) * D;
      return [Math.sin(a) * rad, y, Math.cos(a) * rad];
    };
    for (let i = 0; i < n; i++) {
      const c = `leaf:${T.deepLeaf}@${[0.94, 1.06, 1.2, 1.3][t] ?? 1}`;
      const tip = P(i, R, y0);
      const [va, vb] = [P(i - 0.5, R * 0.8, y0 + 0.13), P(i + 0.5, R * 0.8, y0 + 0.13)];
      const apex = P(i, top, y1);
      b.tri(va, tip, apex, `leaf:${T.deepLeaf}@${([0.94, 1.06, 1.2, 1.3][t] ?? 1) * 0.93}`);
      b.tri(tip, vb, apex, c);
      if (top) b.tri(vb, P(i + 1, top, y1), apex, c);
    }
  }
};
def('tree-pine', 'tree', (b) => pine(b, 3, 0.82, 2.6), { low: 'tree-pine-low', tags: ['conifer'], crease: 20 });
def('tree-pine-tall', 'tree', (b) => pine(b, 4, 0.8, 3.4), { low: 'tree-pine-low', tags: ['conifer'], crease: 20 });
def('tree-pine-low', 'tree', (b) => {
  b.lathe(3, [[0.16, 0], [0.12, 0.5]], `bark:${T.bark}`);
  b.lathe(6, [[0.8, 0.45], [0.2, 1.5]], `leaf:${T.deepLeaf}@0.94`);
  b.lathe(6, [[0.56, 1.2], [0, 2.6]], `leaf:${T.deepLeaf}@1.1`, { turn: 30 });
}, { tags: ['conifer', 'low'], crease: 20 });
/** Round tree of stacked scalloped puffs with a star-like cap. */
const puff = (b, r, rows, n = 10) => {
  b.lathe(5, [[0.17, 0], [0.12, 0.75]], `bark:${T.bark}`);
  const scallop = (i) => (i % 2 ? 1 : 0.86);
  rows.forEach(([k, y, h], j) => b.lathe(n, [[r * k * 0.62, y], [r * k, y + h * 0.36], [r * k * 0.9, y + h * 0.7], [r * k * 0.45, y + h]], `leaf:${T.leaf}@${[0.95, 1.05, 1.15][j]}`, { mod: scallop, turn: j * 18, cap: j === rows.length - 1 }));
  const [k, y, h] = rows[rows.length - 1];
  b.lathe(n, [[r * k * 0.52, y + h - 0.02], [0, y + h + 0.16]], `leaf:${T.leaf}@1.22`, { mod: (i) => (i % 2 ? 1.15 : 0.5) });
};
def('tree-round', 'tree', (b) => puff(b, 0.86, [[1, 0.6, 0.85], [0.78, 1.3, 0.72]]), { low: 'tree-round-low', tags: ['round'], crease: 50 });
def('tree-big', 'tree', (b) => puff(b, 1.15, [[1, 0.75, 0.95], [0.86, 1.5, 0.85], [0.56, 2.2, 0.65]], 8), { low: 'tree-round-low', tags: ['round'], crease: 50 });
def('tree-round-low', 'tree', (b) => {
  b.lathe(3, [[0.17, 0], [0.13, 0.75]], `bark:${T.bark}`);
  b.lathe(6, [[0.45, 0.62], [0.86, 1.1], [0.62, 1.8], [0, 2.15]], `leaf:${T.leaf}`);
}, { tags: ['round', 'low'], crease: 70 });
def('tree-fluffy', 'tree', (b) => {
  b.lathe(5, [[0.16, 0], [0.12, 0.8]], `bark:${T.bark}`);
  b.ball(0.62, 7, 4, `leaf:${T.leaf}@0.94`, { x: -0.36, y: 1.15, z: 0.12 });
  b.ball(0.56, 7, 4, `leaf:${T.leaf}@1.02`, { x: 0.42, y: 1.2, z: -0.05, turn: 20 });
  b.ball(0.66, 7, 4, `leaf:${T.leaf}@1.12`, { x: 0.02, y: 1.7, z: -0.04, turn: 10 });
}, { low: 'tree-round-low', tags: ['round'], crease: 60 });
def('tree-poplar', 'tree', (b) => {
  b.lathe(5, [[0.13, 0], [0.1, 0.5]], `bark:${T.bark}`);
  b.lathe(8, [[0.2, 0.36], [0.5, 0.9], [0.46, 1.7], [0.26, 2.6], [0, 3.1]], `leaf:${T.leaf}`, { mod: (i, k) => 1 + ((i + k) % 2 ? 0.07 : -0.07) });
}, { low: 'tree-pine-low', tags: ['tall'], crease: 45 });
def('tree-bare', 'tree', (b) => {
  const c = `bark:${T.bark}`;
  b.tube([[0, 0, 0], [0.03, 0.8, 0], [-0.05, 1.5, 0.03], [0.04, 2.15, 0]], [0.15, 0.11, 0.08, 0.03], 5, c);
  for (const [a, y, l] of [[30, 0.8, 0.75], [150, 1.0, 0.8], [265, 1.2, 0.7], [80, 1.45, 0.5], [215, 1.6, 0.45]]) b.tube([[0, y, 0], [Math.sin(a * D) * l * 0.5, y + l * 0.35, Math.cos(a * D) * l * 0.5], [Math.sin(a * D) * l, y + l * 0.95, Math.cos(a * D) * l]], [0.07, 0.05, 0.02], 3, c, { caps: false });
}, { tags: ['winter'], crease: 50 });
def('tree-apple', 'tree', (b) => {
  puff(b, 0.8, [[1, 0.6, 0.85], [0.74, 1.28, 0.7]], 8);
  for (const [a, y, r] of [[10, 0.95, 0.76], [80, 1.12, 0.74], [150, 0.9, 0.75], [225, 1.1, 0.73], [300, 0.92, 0.76], [45, 1.62, 0.55], [255, 1.6, 0.56]]) b.lathe(4, [[0, -0.1], [0.1, 0], [0, 0.1]], `accent:${T.red}`, { x: Math.sin(a * D) * r, y, z: Math.cos(a * D) * r });
}, { low: 'tree-round-low', tags: ['round', 'farm'], crease: 50 });
def('bamboo', 'tree', (b) => {
  for (const [x, z, h, l] of [[0, 0, 2.8, 5], [0.3, 0.18, 2.3, -6], [-0.28, 0.12, 2.5, 7], [0.08, -0.3, 2.1, -4], [-0.2, -0.24, 1.8, 3]]) b.at({ x, z, rz: l }, () => {
    b.lathe(4, [[0.055, 0], [0.045, h]], 'bark:#8fbf4a');
    for (const [y, a] of [[h * 0.55, 20], [h * 0.72, 150], [h * 0.88, 270], [h, 60]]) b.at({ y, ry: a }, () => b.leaf([-0.12, 0, 0.02], [0.12, 0, 0.02], [0, -0.12, 0.56], `leaf:${T.leaf}`));
  });
}, { tags: ['hanok'], crease: 20 });
def('bush', 'bush', (b) => {
  b.lathe(8, [[0.4, 0], [0.5, 0.18], [0.4, 0.42], [0, 0.56]], `leaf:${T.leaf}`, { mod: (i) => (i % 2 ? 1 : 0.88) });
  b.lathe(6, [[0.26, 0], [0.31, 0.12], [0, 0.34]], `leaf:${T.leaf}@0.9`, { x: 0.46, z: 0.16 });
}, { low: 'bush-low', tags: ['round'], crease: 60 });
def('bush-low', 'bush', (b) => b.lathe(5, [[0.48, 0], [0.4, 0.34], [0, 0.54]], `leaf:${T.leaf}`), { tags: ['low'], crease: 70 });
def('bush-flower', 'bush', (b) => {
  b.lathe(8, [[0.42, 0], [0.52, 0.2], [0.4, 0.44], [0, 0.58]], `leaf:${T.leaf}`, { mod: (i) => (i % 2 ? 1 : 0.88) });
  for (const [a, y, r] of [[0, 0.3, 0.48], [50, 0.46, 0.36], [100, 0.24, 0.5], [160, 0.42, 0.4], [215, 0.28, 0.48], [270, 0.46, 0.34], [320, 0.22, 0.5], [20, 0.56, 0.12]]) b.lathe(4, [[0.11, 0], [0, 0.1]], `body:${T.pink}`, { x: Math.sin(a * D) * r, y, z: Math.cos(a * D) * r });
}, { low: 'bush-low', tags: ['flower'], variants: 'flower', crease: 60 });
def('hedge', 'bush', (b) => {
  b.box(2, 0.42, 0.48, `leaf:${T.leaf}@0.95`, { top: null });
  b.box(2, 0.13, 0.48, `leaf:${T.leaf}@1.04`, { y: 0.42, taper: [0.94, 0.72], top: `leaf:${T.leaf}@1.12` });
}, { tags: ['park'], crease: 10 });
def('hedge-round', 'bush', (b) => {
  for (const x of [-0.66, 0, 0.66]) b.lathe(6, [[0.34, 0], [0.4, 0.22], [0, 0.6]], `leaf:${T.leaf}@${x ? 0.95 : 1.06}`, { x, mod: (i) => (i % 2 ? 1 : 0.92) });
}, { tags: ['park'], crease: 60 });
def('topiary', 'bush', (b) => {
  b.box(0.5, 0.3, 0.5, T.cream, { taper: [1.15, 1.15], top: T.soil });
  b.lathe(4, [[0.05, 0.3], [0.05, 0.55]], T.bark);
  b.ball(0.36, 8, 5, `leaf:${T.leaf}`, { y: 0.84 });
}, { tags: ['park', 'city'], crease: 60 });
def('grass-tuft', 'flower', (b) => {
  for (const a of [0, 72, 144, 216, 288]) b.at({ ry: a }, () => b.leaf([-0.06, 0, 0.04], [0.06, 0, 0.04], [0.01, 0.28, 0.16], `leaf:${T.leaf}@${a % 144 ? 0.9 : 1.1}`));
}, { tags: ['grass'], crease: 5, twoSided: true });
/** Little flower: leaves + a petal star. */
const bloom = (b, x, z, h, col, r = 0.12) => {
  b.lathe(3, [[0.02, 0], [0.02, h]], `leaf:${T.leaf}@0.85`, { x, z });
  b.lathe(5, [[r, h + 0.05], [r * 0.3, h]], col, { x, z });
  b.lathe(5, [[r, h + 0.05], [0, h + 0.09]], col, { x, z });
};
def('flowerbed', 'flower', (b) => {
  b.box(1.9, 0.12, 0.8, T.cream, { top: T.soil });
  const cols = [T.red, T.yellow, T.pink, T.white, T.purple, T.orange];
  for (let i = 0; i < 12; i++) b.at({ x: -0.78 + (i % 6) * 0.31, y: 0.12, z: i < 6 ? -0.18 : 0.18 }, () => {
    b.lathe(5, [[0.13, 0], [0, 0.16]], `leaf:${T.leaf}`);
    b.lathe(5, [[0.12, 0.15], [0.05, 0.27]], cols[(i * 5 + (i > 5 ? 2 : 0)) % 6], { cap: T.yellow });
  });
}, { tags: ['park'], crease: 10 });
def('sunflower', 'flower', (b) => {
  b.lathe(4, [[0.045, 0], [0.035, 1.1]], `leaf:${T.leaf}@0.85`);
  for (const a of [60, 240]) b.at({ y: 0.45, ry: a }, () => b.leaf([-0.12, 0.02, 0.05], [0.12, 0.02, 0.05], [0, 0.16, 0.42], `leaf:${T.leaf}`));
  b.at({ y: 1.12, z: 0.03, rx: 65 }, () => {
    b.lathe(12, [[0.34, 0], [0.18, 0.05]], `body:${T.yellow}`, { mod: (i, k) => (k ? 1 : i % 2 ? 1 : 0.72) });
    b.lathe(8, [[0.19, 0.04], [0, 0.1]], T.brown);
  });
}, { tags: ['farm'], crease: 25 });
def('yuchae', 'flower', (b) => {
  // 유채꽃 field tile 2 × 2
  b.box(2, 0.05, 2, '#8fc648', { back: true });
  for (let r = 0; r < 5; r++) for (let c = 0; c < 6; c++) {
    const [x, z] = [-0.82 + c * 0.33 + (r % 2) * 0.1, -0.8 + r * 0.4];
    const h = 0.26 + ((r * 7 + c * 5) % 4) * 0.035;
    b.lathe(4, [[0.05, 0.04], [0.13, h]], `leaf:${T.leaf}`, { x, z, turn: r * 20 });
    b.lathe(5, [[0.16, h - 0.04], [0, h + 0.17]], `body:${(r + c) % 3 ? '#ffd52e' : '#ffe35c'}`, { x, z });
  }
}, { tags: ['field', 'jeju'], variants: 'flower', crease: 40 });
def('rice', 'farm', (b) => {
  // paddy tile 2.4 × 2.4 with dykes; tint {leaf: '#f2c440'} = golden autumn rice
  b.box(2.4, 0.14, 2.4, '#a7c957', { top: '#a7c957' });
  b.panel(0, 0, T.sky);
  b.quad([-1.08, 0.15, 1.08], [1.08, 0.15, 1.08], [1.08, 0.15, -1.08], [-1.08, 0.15, -1.08], 'water:#8edcf5');
  for (let r = 0; r < 5; r++) for (let c = 0; c < 6; c++) b.lathe(4, [[0.05, 0.14], [0.15, 0.5], [0, 0.4]], `leaf:#8ad13c@${(r + c) % 2 ? 1 : 0.92}`, { x: -0.86 + c * 0.345, z: -0.8 + r * 0.4, turn: 45 });
}, { tags: ['field'], crease: 30 });
def('cloud', 'sky', (b) => {
  for (const [x, y, z, r] of [[-0.9, 0.42, 0, 0.55], [0, 0.62, 0.1, 0.82], [0.95, 0.42, 0, 0.6], [0.35, 0.35, 0.45, 0.5]]) b.ball(r, 8, 4, 'body:#ffffff', { x, y, z, sy: 0.72 });
}, { tags: ['far'], crease: 80 });

// ---- the player's piece: a classic open peg car
const CAR = { w: 1.12, l: 1.92, r: 0.24, wx: 0.49, wz: [0.58, -0.58] };
const wheel = (b, both = true) => {
  // axle along x, centred on the origin, hub facing +x and −x
  b.at({ rz: -90 }, () => {
    b.lathe(10, [...(both ? [[0.16, -0.1]] : []), [CAR.r, -0.07], [CAR.r, 0.07], [0.16, 0.1]], `wheel:${T.black}`); // (merged car: no inner side)
    b.lathe(10, [[0.16, 0.1], [0, 0.13]], `hub:${T.white}`);
  });
  if (both) b.at({ rz: 90 }, () => b.lathe(10, [[0.16, 0.1], [0, 0.13]], `hub:${T.white}`));
};
const carBody = (b) => {
  const body = `body:${T.red}`;
  const inside = `seat:${T.cream}`;
  // cross sections: z, half width at the belt, belt y, rim y, half width of the opening, floor y (closed parts: floor = crown)
  const S = [
    [-0.94, 0.4, 0.33, 0.42, 0.3, 0.44], [-0.88, 0.5, 0.36, 0.55, 0.38, 0.58], [-0.76, 0.54, 0.38, 0.62, 0.4, 0.645], [-0.72, 0.545, 0.38, 0.63, 0.41, 0.3],
    [-0.1, 0.56, 0.38, 0.6, 0.43, 0.24], [0.36, 0.55, 0.38, 0.6, 0.42, 0.24], [0.42, 0.545, 0.38, 0.6, 0.41, 0.66], [0.74, 0.52, 0.36, 0.54, 0.36, 0.6], [0.9, 0.46, 0.33, 0.46, 0.3, 0.5], [0.96, 0.36, 0.3, 0.38, 0.24, 0.41],
  ];
  const ring = ([z, hw, belt, rim, iw, floor]) => {
    const half = [[hw * 0.9, 0.16], [hw, belt], [hw * 0.95, rim - 0.05], [(hw + iw) / 2, rim], [iw, rim - 0.01], [iw * 0.94, floor], [0, floor > 0.4 ? floor + 0.03 : floor]];
    return [...half.map(([x, y]) => [-x, y, z]), ...half.slice(0, -1).reverse().map(([x, y]) => [x, y, z])];
  };
  const R = S.map(ring);
  const n = R[0].length;
  for (let i = 0; i + 1 < R.length; i++)
    for (let k = 0; k + 1 < n; k++) {
      const open = S[i][5] < 0.4 || S[i + 1][5] < 0.4;
      const inner = open && k >= 4 && k <= n - 6;
      const low = k === 0 || k === n - 2;
      b.quad(R[i][k], R[i + 1][k], R[i + 1][k + 1], R[i][k + 1], inner ? inside : low ? `${body}@0.86` : body);
    }
  const cap = (r, flip) => {
    for (let k = 1; k + 1 < n; k++) flip ? b.tri(r[0], r[k], r[k + 1], body) : b.tri(r[0], r[k + 1], r[k], body);
  };
  cap(R[0], true);
  cap(R[R.length - 1], false);
  // bench seat, dashboard, steering wheel
  b.box(0.8, 0.2, 0.2, `seat:${T.white}`, { y: 0.27, z: -0.24, taper: [0.96, 0.7] });
  b.box(0.8, 0.12, 0.14, T.dark, { y: 0.5, z: 0.36, back: true });
  b.at({ x: -0.2, y: 0.62, z: 0.24, rx: -58 }, () => b.lathe(10, [[0.13, -0.015], [0.13, 0.015], [0.09, 0.02]], T.black));
  // windscreen: frame + glass, leaning back
  b.at({ y: 0.62, z: 0.44, rx: -24 }, () => {
    b.extrude([[-0.46, 0], [0.46, 0], [0.4, 0.27], [-0.4, 0.27]], 0.035, `trim:${T.white}`, { back: true });
    b.panel(0.74, 0.17, `glass:${'#c4ecfd'}`, { y: 0.05, z: 0.02 });
    b.at({ ry: 180 }, () => b.panel(0.74, 0.17, 'glass:#c4ecfd', { y: 0.05, z: 0.02 }));
  });
  // bumpers, grille, lights, plate
  for (const s of [1, -1]) b.tube([[-0.54, 0.22, 0.78 * s], [-0.44, 0.22, 0.95 * s], [0.44, 0.22, 0.95 * s], [0.54, 0.22, 0.78 * s]], 0.062, 6, `trim:${T.white}`, { turn: 30 });
  b.panel(0.36, 0.09, T.dark, { y: 0.29, z: 0.966 });
  for (const s of [1, -1]) {
    b.at({ x: 0.3 * s, y: 0.395, z: 0.88, rx: 76 }, () => b.lathe(8, [[0.105, 0], [0.1, 0.1]], `trim:${T.white}`, { cap: '#ffe98a' }));
    b.at({ x: 0.33 * s, y: 0.36, z: -0.93, ry: 180 }, () => b.box(0.15, 0.1, 0.05, '#ff5348', { back: false }));
  }
  b.at({ y: 0.285, z: -0.947, ry: 180 }, () => b.panel(0.3, 0.13, `sign:${T.white}`));
  // cheerful side stripe
  for (const s of [1, -1]) b.at({ x: 0.563 * s, y: 0.35, z: 0, ry: 90 * s }, () => b.panel(0.86, 0.05, `trim:${T.white}`));
};
const CAR_INFO = {
  tags: ['piece'], crease: 38, radius: CAR.r,
  /** where riders stand: [x, y (seat height), z]; characters face +z. */
  seats: { driver: [0, 0.3, 0.06], driverLeft: [-0.24, 0.3, 0.06], partner: [0.25, 0.3, 0.02], pets: [[-0.27, 0.32, -0.5], [0.27, 0.32, -0.5], [0, 0.32, -0.54], [0, 0.66, -0.84]] },
  wheels: [[CAR.wx, CAR.r, CAR.wz[0]], [-CAR.wx, CAR.r, CAR.wz[0]], [CAR.wx, CAR.r, CAR.wz[1]], [-CAR.wx, CAR.r, CAR.wz[1]]],
  sign: sign(0, 0.35, -0.95, 0.3, 0.13, 180),
};
def('piece-car-body', 'piece', carBody, CAR_INFO);
def('piece-car-wheel', 'piece', (b) => wheel(b), { tags: ['piece'], crease: 30, origin: 'centre', radius: CAR.r });
def('piece-car', 'piece', (b) => {
  carBody(b);
  for (const [x, y, z] of CAR_INFO.wheels) b.at({ x, y, z, ry: x > 0 ? 0 : 180 }, () => wheel(b, false));
}, CAR_INFO);
/** Peg riders (classic Game of Life pegs) for tiny / low-quality seats. */
def('piece-peg', 'piece', (b) => {
  b.lathe(8, [[0.14, 0], [0.1, 0.28]], `body:${T.sky}`);
  b.ball(0.13, 8, 5, `skin:${T.white}`, { y: 0.35 });
}, { tags: ['piece'], crease: 60 });

// ---- Korean landmarks
const TILE = '#5d6f94'; // giwa blue-grey
const RED_WOOD = '#c4473a';
const DANCHEONG = '#2fa58c';
const TIMBER = '#96603c';
/** Timber hall on a stone base: posts, wall bays with paper doors (한지문). */
const hall = (b, { w, d, h, base = 0.22, posts = 4, wood = TIMBER, wall = `wall:${T.white}`, door = '#fff3d6', bays = null }) => {
  b.box(w + 0.5, base, d + 0.5, T.stone, { taper: [0.97, 0.96], top: '#ded8cc' });
  b.box(w - 0.06, h, d - 0.06, wall, { y: base, top: null });
  b.box(w + 0.04, 0.12, d + 0.04, wood, { y: base + h - 0.12, top: null });
  b.box(w + 0.02, 0.1, d + 0.02, wood, { y: base, top: null });
  const n = posts - 1;
  for (let i = 0; i <= n; i++) for (const s of [1, -1]) b.box(0.13, h, 0.13, wood, { x: -w / 2 + (w * i) / n, y: base, z: (s * d) / 2, top: null });
  for (let i = 0; i < n; i++) {
    const kind = bays?.[i] ?? 'door';
    const x = -w / 2 + (w * (i + 0.5)) / n;
    const bw = w / n - 0.22;
    if (kind === 'wall') continue;
    const y0 = base + (kind === 'window' ? h * 0.42 : 0.12);
    const hh = h - 0.14 - (y0 - base);
    b.panel(bw, hh, wood, { x, y: y0, z: d / 2 + 0.005 });
    for (const s of [-1, 1]) for (let r = 0; r < 2; r++) b.panel(bw / 2 - 0.07, hh / 2 - 0.06, door, { x: x + (s * bw) / 4, y: y0 + 0.04 + (r * hh) / 2, z: d / 2 + 0.02 });
  }
};
def('hanok', 'house', (b) => {
  hall(b, { w: 3.1, d: 1.9, h: 1.15, posts: 5, bays: ['window', 'door', 'door', 'window'] });
  b.box(1.5, 0.12, 0.4, TIMBER, { y: 0.24, z: 1.15, top: '#b87a4c' }); // 툇마루
  b.giwa(4.3, 3.1, 1.0, { y: 1.42, col: `roof:${TILE}` });
}, { world: 'real', tags: ['hanok', 'korean'], eras: ['senior'], variants: 'hanok' });
def('hanok-small', 'house', (b) => {
  hall(b, { w: 2.1, d: 1.5, h: 1.05, posts: 4, bays: ['window', 'door', 'window'] });
  b.giwa(3.1, 2.5, 0.85, { y: 1.3, col: `roof:${TILE}`, nx: 6 });
}, { world: 'real', tags: ['hanok', 'korean'], eras: ['senior'], variants: 'hanok' });
def('hanok-gate', 'house', (b) => {
  // 솟을대문: a gate you can look through
  for (const s of [1, -1]) {
    b.box(0.5, 1.5, 0.5, `wall:${T.white}`, { x: 0.95 * s, top: null });
    b.box(0.56, 0.4, 0.56, T.stone, { x: 0.95 * s });
    b.at({ x: 0.68 * s, z: -0.1, ry: 62 * s }, () => b.box(0.66, 1.35, 0.06, TIMBER, { x: -0.33 * s }));
  }
  b.box(2.5, 0.22, 0.6, TIMBER, { y: 1.42, bottom: true });
  b.panel(0.7, 0.2, `sign:${T.black}`, { y: 1.43, z: 0.32 });
  b.giwa(3.1, 1.5, 0.55, { y: 1.72, col: `roof:${TILE}`, nx: 6, nv: 2 });
}, { world: 'real', tags: ['hanok', 'korean', 'gate'], eras: ['senior'], variants: 'hanok', sign: sign(0, 1.53, 0.32, 0.7, 0.2) });
def('wall-giwa', 'fence', (b) => {
  // 기와 담장 2 long; put end to end along x
  b.box(2, 0.42, 0.26, T.stone, { top: null });
  b.box(2, 0.34, 0.22, `wall:${T.cream}`, { y: 0.42, top: null });
  b.gable(2, 0.2, 0.3, `roof:${TILE}`, { y: 0.78, t: 0.05, over: 0.0 });
  b.box(2, 0.07, 0.1, '#f4efe2', { y: 0.98 });
}, { world: 'real', tags: ['hanok', 'korean'], eras: ['senior'], variants: 'hanok' });
def('jangdokdae', 'farm', (b) => {
  // 장독대: soy-sauce jars on a stone step
  b.box(1.5, 0.16, 0.95, T.stone);
  for (const [x, z, r] of [[-0.48, 0.12, 0.24], [0.02, 0.18, 0.2], [0.46, 0.14, 0.25], [-0.22, -0.24, 0.26], [0.28, -0.24, 0.22]]) b.lathe(8, [[r * 0.6, 0], [r, r * 0.9], [r * 0.75, r * 1.7], [r * 0.86, r * 1.8], [0, r * 2.05]], 'body:#8a4f35', { x, y: 0.16, z });
}, { world: 'real', tags: ['hanok', 'korean'], eras: ['senior'], crease: 45 });
def('temple', 'landmark', (b) => {
  // 산사 대웅전: double roof, red columns, green 단청
  b.box(4.4, 0.24, 3.4, T.stone, { top: '#ded8cc' });
  b.box(1.1, 0.12, 0.45, '#ded8cc', { z: 1.9 });
  b.at({ y: 0.2 }, () => hall(b, { w: 3.3, d: 2.1, h: 1.25, base: 0.2, posts: 4, wood: RED_WOOD, wall: '#f7e3b4', door: '#7fc7a8' }));
  b.box(3.5, 0.16, 2.3, DANCHEONG, { y: 1.62, top: null });
  b.giwa(4.7, 3.5, 0.5, { y: 1.82, ridge: 3.1, col: `roof:${TILE}`, eave: DANCHEONG, nv: 2, hips: false, lift: 0.3 });
  b.box(2.5, 0.42, 1.35, RED_WOOD, { y: 2.12, top: null });
  b.box(2.6, 0.12, 1.45, DANCHEONG, { y: 2.46, top: null });
  b.giwa(3.8, 2.7, 0.85, { y: 2.6, col: `roof:${TILE}`, eave: DANCHEONG, lift: 0.34 });
  b.panel(0.8, 0.26, `sign:${T.black}`, { y: 2.18, z: 0.69 });
}, { tags: ['korean', 'temple', 'mountain'], eras: ['senior', 'middle', 'high'], sign: sign(0, 2.31, 0.69, 0.8, 0.26) });
def('pagoda', 'landmark', (b) => {
  const st = `rock:${T.stone}`;
  b.box(1.5, 0.22, 1.5, st);
  b.box(1.1, 0.34, 1.1, st, { y: 0.22 });
  let y = 0.56;
  for (let i = 0; i < 5; i++) {
    const w = 1.0 - i * 0.14;
    const h = i ? 0.24 : 0.46;
    b.box(w * 0.72, h, w * 0.72, st, { y, top: null });
    b.box(w * 0.86, 0.07, w * 0.86, st, { y: y + h, taper: [1.36, 1.36], top: null, bottom: true });
    b.box(w * 1.17, 0.11, w * 1.17, `rock:${T.stone}@1.06`, { y: y + h + 0.07, taper: [0.62, 0.62] });
    y += h + 0.18;
  }
  b.lathe(6, [[0.05, 0], [0.09, 0.08], [0.05, 0.16], [0.08, 0.24], [0, 0.42]], '#e0b84a', { y });
}, { tags: ['korean', 'temple'], eras: ['senior', 'middle'] });
def('bell-pavilion', 'landmark', (b) => {
  b.box(2.3, 0.3, 2.3, T.stone, { taper: [0.95, 0.95], top: '#ded8cc' });
  for (const x of [-0.8, 0.8]) for (const z of [-0.8, 0.8]) b.lathe(6, [[0.1, 0], [0.09, 1.35]], RED_WOOD, { x, y: 0.3, z });
  b.box(1.9, 0.16, 1.9, DANCHEONG, { y: 1.6, bottom: true });
  b.giwa(2.9, 2.9, 0.95, { y: 1.82, ridge: 0.5, col: `roof:${TILE}`, eave: DANCHEONG, nx: 6, nz: 6 });
  b.lathe(10, [[0.36, 0], [0.34, 0.4], [0.24, 0.72], [0, 0.8]], 'body:#5b8f7a', { y: 0.72 });
  b.lathe(10, [[0.375, 0], [0.37, 0.08]], '#e0b84a', { y: 0.78 });
  b.at({ y: 1.0, z: 0.85, rx: 90 }, () => b.cyl(0.07, 0.7, 6, TIMBER, { y: -0.5 }));
}, { tags: ['korean', 'temple'], eras: ['senior'], crease: 40 });
def('gate-goal', 'gate', (b) => {
  // 일주문: the finish gate; the road (≤ 3 wide) runs through along z
  const red = `body:${RED_WOOD}`;
  for (const s of [1, -1]) {
    b.cyl(0.36, 0.34, 8, T.stone, { x: 2 * s, r1: 0.29 });
    b.cyl(0.22, 2.75, 8, red, { x: 2 * s, y: 0.34, cap: false });
    b.extrude(s > 0 ? [[0, 0], [0, 0.62], [-0.7, 0.62]] : [[0, 0], [0.7, 0.62], [0, 0.62]], 0.16, DANCHEONG, { x: 1.8 * s, y: 2.12, back: true });
  }
  b.box(4.8, 0.26, 0.36, red, { y: 2.74, bottom: true });
  b.box(5.1, 0.36, 0.44, DANCHEONG, { y: 3.0, bottom: true, top: null });
  for (let i = 0; i < 9; i++) b.box(0.17, 0.22, 0.6, i % 2 ? T.yellow : '#ef6d54', { x: -2.24 + i * 0.56, y: 3.12, top: null });
  b.box(1.9, 0.62, 0.12, T.gold, { y: 2.18, z: 0.3, bottom: true });
  b.panel(1.74, 0.46, `sign:${T.navy}`, { y: 2.26, z: 0.37 });
  b.giwa(6.4, 2.2, 0.95, { y: 3.44, ridge: 4.5, col: `roof:${TILE}`, eave: DANCHEONG, lift: 0.42 });
}, { tags: ['korean', 'goal'], sign: sign(0, 2.49, 0.37, 1.74, 0.46), opening: [3.5, 2.1] });
def('dolharubang', 'landmark', (b) => {
  // 돌하르방: hat, big eyes, flat nose, hands on the belly
  const st = 'rock:#7f8089';
  const hi = 'rock:#7f8089@1.18';
  b.box(0.95, 0.16, 0.85, 'rock:#7f8089@0.85');
  b.lathe(8, [[0.38, 0.16], [0.42, 0.6], [0.36, 1.0], [0.27, 1.1]], st, { sz: 0.82 });
  b.lathe(8, [[0.26, 1.06], [0.37, 1.24], [0.36, 1.55], [0.3, 1.72]], st, { sz: 0.9 });
  b.lathe(8, [[0.41, 1.64], [0.4, 1.72], [0.3, 1.78], [0.25, 1.96], [0, 2.04]], hi, { sz: 0.92 });
  for (const s of [1, -1]) {
    b.ball(0.1, 6, 4, hi, { x: 0.15 * s, y: 1.46, z: 0.3 });
    b.at({ x: 0.36 * s, y: s > 0 ? 0.86 : 0.66, z: 0.1, ry: -8 * s, rz: 62 * s }, () => b.box(0.16, 0.16, 0.5, hi, { z: 0.12 }));
    b.box(0.3, 0.13, 0.14, hi, { x: 0.12 * s, y: s > 0 ? 0.8 : 0.58, z: 0.34, bottom: true });
  }
  b.box(0.14, 0.24, 0.14, hi, { y: 1.26, z: 0.34, taper: [0.6, 0.6] });
  b.box(0.26, 0.05, 0.06, 'rock:#7f8089@0.7', { y: 1.18, z: 0.31 });
}, { tags: ['korean', 'jeju'], eras: ['middle', 'senior'], crease: 45 });
/** Wall of window bands: `rows` floors on the front and back. */
const floors = (b, { w, d, y, n, fh, cols, glass = `glass:${T.glass}`, ww = 0.34, wh = 0.42, frame = T.white, back = true, x = 0 }) => {
  const o = { w: ww, h: wh, dx: w / cols, dy: fh, y: y + (fh - wh) / 2, z: d / 2 + 0.015, col: glass, frame, x };
  b.windows(cols, n, o);
  if (back) b.at({ ry: 180 }, () => b.windows(cols, n, { ...o, x: -x, frame: null }));
};
def('school', 'landmark', (b) => {
  const wall = `wall:${'#fff1d6'}`;
  b.box(5.6, 2.9, 1.6, wall, { top: '#d9d2c4' });
  b.box(5.8, 0.14, 1.8, `trim:${'#e9785a'}`, { y: 2.86, top: null });
  b.box(5.8, 0.1, 1.8, `trim:${'#e9785a'}`, { y: 2.96, taper: [0.97, 0.9], top: '#e5ded0' });
  for (let r = 1; r < 4; r++) b.box(5.66, 0.09, 1.66, `trim:${'#e9785a'}`, { y: r * 0.72, top: null, back: false });
  for (const s of [-1, 1]) {
    for (let r = 0; r < 4; r++) for (let c = 0; c < 3; c++) b.panel(0.52, 0.36, `glass:${T.glass}`, { x: s * (0.98 + c * 0.72), y: 0.2 + r * 0.72, z: 0.815 });
    b.at({ ry: 180 }, () => { for (let r = 0; r < 4; r++) b.panel(2.1, 0.34, `glass:${T.glass}`, { x: s * 1.7, y: 0.22 + r * 0.72, z: 0.81 }); });
  }
  // entrance tower with the clock
  b.box(1.5, 3.7, 0.5, `accent:${'#e9785a'}`, { z: 0.8, back: false, top: '#d9d2c4' });
  b.box(1.5, 0.8, 1.2, `accent:${'#e9785a'}`, { y: 2.9, z: 0.0, top: '#d9d2c4' });
  b.gable(1.6, 0.45, 1.8, `roof:${T.blue}`, { y: 3.7, z: 0.15, over: 0.12, gable: T.white });
  b.at({ y: 3.18, z: 1.06, rx: 90 }, () => b.cyl(0.36, 0.05, 14, T.white, { cap: T.white }));
  b.panel(0.05, 0.24, T.black, { y: 3.18, z: 1.13 });
  b.at({ y: 3.18, z: 1.13, rz: -70 }, () => b.panel(0.05, 0.18, T.black));
  b.box(1.9, 0.12, 0.6, T.white, { y: 0.86, z: 1.3, bottom: true });
  for (const s of [-1, 1]) b.box(0.12, 0.86, 0.12, T.white, { x: 0.8 * s, z: 1.52, top: null });
  b.panel(0.8, 0.74, `glass:${T.deepGlass}`, { z: 1.06 });
  b.panel(0.04, 0.74, T.white, { z: 1.07 });
  b.panel(1.2, 0.3, `sign:${T.white}`, { y: 1.05, z: 1.06 });
  b.panel(1.1, 0.42, `glass:${T.glass}`, { y: 1.6, z: 1.06 });
  b.panel(1.1, 0.42, `glass:${T.glass}`, { y: 2.3, z: 1.06 });
}, { world: 'real', tags: ['school', 'korean'], eras: ['elem', 'middle', 'high'], variants: 'school', sign: sign(0, 1.2, 1.06, 1.2, 0.3) });
def('flagpole', 'street', (b) => {
  b.cyl(0.24, 0.14, 8, T.stone);
  b.lathe(5, [[0.045, 0.1], [0.03, 3.3]], T.white);
  b.ball(0.07, 6, 4, T.gold, { y: 3.36 });
  // 태극기 on both sides
  b.at({ y: 2.62, x: 0.46 }, () => {
    b.extrude([[-0.43, 0], [0.43, 0], [0.43, 0.58], [-0.43, 0.58]], 0.02, T.white, { back: true });
    const half = (k) => Array.from({ length: 7 }, (_, i) => [Math.cos((k + i / 6) * Math.PI) * 0.14, Math.sin((k + i / 6) * Math.PI) * 0.14]);
    for (const ry of [0, 180]) b.at({ y: 0.29, ry }, () => b.at({ z: 0.014, rz: -30 }, () => {
      for (const [k, c] of [[0, '#d8383f'], [1, '#2f5fb8']]) {
        const pts = half(k);
        for (let i = 0; i < 6; i++) b.tri([0, 0, 0], [...pts[i], 0], [...pts[i + 1], 0], c);
      }
      for (const a of [2, 62, 182, 242]) b.at({ rz: a }, () => b.panel(0.05, 0.13, T.black, { x: 0.27, y: -0.065 }));
    }));
  });
}, { world: 'real', tags: ['school', 'korean'], crease: 30 });
def('school-field', 'ground', (b) => {
  // running track 6 × 4 with a goal at each end
  const oval = (rx, rz, y, col) => {
    const p = (i) => {
      const a = (i / 24) * Math.PI * 2;
      return [Math.sign(Math.sin(a)) * Math.abs(Math.sin(a)) ** 0.7 * rx, y, Math.sign(Math.cos(a)) * Math.abs(Math.cos(a)) ** 0.7 * rz];
    };
    for (let i = 0; i < 24; i++) b.tri([0, y, 0], p(i), p(i + 1), col);
  };
  oval(3, 2, 0.02, '#e88a5f');
  oval(2.62, 1.62, 0.035, T.white);
  oval(2.56, 1.56, 0.05, `leaf:${T.lime}`);
  b.quad([-0.03, 0.06, 1.5], [0.03, 0.06, 1.5], [0.03, 0.06, -1.5], [-0.03, 0.06, -1.5], T.white);
  for (const s of [1, -1]) b.at({ x: 2.1 * s, ry: -90 * s }, () => {
    b.tube([[-0.5, 0, 0], [-0.5, 0.62, 0], [0.5, 0.62, 0], [0.5, 0, 0]], 0.04, 4, T.white, { caps: false });
    for (const q of [1, -1]) b.tube([[0.5 * q, 0.62, 0], [0.5 * q, 0, -0.4]], 0.025, 3, T.white, { caps: false });
  });
}, { tags: ['school'], eras: ['elem', 'middle', 'high'] });
def('apartment', 'apartment', (b) => {
  // 한국 아파트 동: balcony bands, coloured gable end with room for the 101동 number
  const wall = `wall:${T.white}`;
  const accent = `accent:${T.sky}`;
  const n = 11;
  const fh = 0.62;
  const H = n * fh + 0.5;
  b.box(3.9, H, 1.5, wall, { top: '#ddd8cd' });
  for (const s of [-1, 1]) {
    b.box(0.16, H + 0.12, 1.66, accent, { x: 1.95 * s, top: accent });
    b.box(1.0, 0.5, 0.9, wall, { x: 0.95 * s, y: H, top: accent });
  }
  b.box(0.5, H + 0.3, 1.74, wall, { top: '#ddd8cd' });
  for (let r = 0; r < n; r++) {
    const y = 0.45 + r * fh;
    for (const s of [-1, 1]) {
      b.box(1.46, 0.2, 0.2, r % 4 === 3 ? accent : `${wall}@0.93`, { x: 1.07 * s, y, z: 0.82, back: false });
      b.panel(1.36, 0.34, `glass:${T.glass}@${r % 2 ? 1 : 0.94}`, { x: 1.07 * s, y: y + 0.2, z: 0.77 });
    }
    b.panel(0.24, 0.26, `glass:${T.deepGlass}`, { y: y + 0.22, z: 0.885 });
  }
  b.at({ ry: 180 }, () => { for (let r = 0; r < n; r++) for (const s of [-1, 1]) b.panel(1.2, 0.26, `glass:${T.glass}`, { x: 1.05 * s, y: 0.65 + r * fh, z: 0.765 }); });
  b.box(0.9, 0.1, 0.5, accent, { y: 0.5, z: 1.05, bottom: true });
  b.panel(0.42, 0.44, `glass:${T.deepGlass}`, { z: 0.885 });
  for (const s of [-1, 1]) b.at({ x: 2.04 * s, y: H - 1.9, ry: 90 * s }, () => b.panel(1.2, 1.5, `sign:${T.white}`));
}, { world: 'real', tags: ['korean', 'city'], eras: ['young', 'middle_age', 'baby', 'elem', 'middle', 'high'], variants: 'apartment', sign: sign(2.04, 6.17, 0, 1.2, 1.5, 90, { also: [sign(-2.04, 6.17, 0, 1.2, 1.5, -90)] }) });
def('apartment-tower', 'apartment', (b) => {
  // tall slab tower for the skyline (cheap)
  const n = 15;
  const fh = 0.56;
  const H = n * fh + 0.4;
  b.box(2, H, 1.9, `wall:${T.white}`, { top: '#ddd8cd' });
  b.box(1.1, 0.6, 1.1, `accent:${T.orange}`, { y: H });
  for (let k = 0; k < 4; k++) b.at({ ry: k * 90 }, () => {
    const z = k % 2 ? 1.015 : 0.965;
    b.box(0.3, H + 0.2, 0.1, `accent:${T.orange}`, { x: 0, z: z + 0.02, back: false });
    if (k !== 2) for (let r = 0; r < n; r += 1) for (const s of [-1, 1]) b.panel(0.6, 0.3, `glass:${T.glass}`, { x: 0.55 * s, y: 0.4 + r * fh, z: z });
  });
}, { world: 'real', tags: ['korean', 'city', 'far'], eras: ['young', 'middle_age'], variants: 'apartment', sign: sign(0, 7.9, 1.09, 0.3, 1.2) });
def('tower-n', 'landmark', (b) => {
  // 남산 위의 타워: wooded hill, white shaft, observation deck, red-white mast
  b.lathe(12, [[2.6, 0], [2.3, 0.5], [1.5, 1.15], [0.7, 1.5], [0, 1.55]], `leaf:${T.leaf}`, { mod: (i, k) => 1 + ((i * 7 + k * 3) % 5) * 0.03 - 0.06 });
  for (let i = 0; i < 9; i++) {
    const a = i * 40 + 12;
    const r = 1.55 + (i % 3) * 0.3;
    b.lathe(5, [[0.34, 0], [0, 0.85]], `leaf:${T.deepLeaf}@${i % 2 ? 1 : 1.12}`, { x: Math.sin(a * D) * r, y: 1.02 - (i % 3) * 0.3, z: Math.cos(a * D) * r });
  }
  b.cyl(0.62, 0.36, 10, T.stone, { y: 1.45 });
  b.lathe(10, [[0.27, 1.8], [0.2, 4.6]], `body:${T.white}`);
  b.lathe(12, [[0.22, 4.4], [0.62, 4.75], [0.7, 4.85]], `body:${T.white}`);
  b.lathe(12, [[0.7, 4.85], [0.7, 5.12]], `glass:${T.deepGlass}`);
  b.lathe(12, [[0.74, 5.12], [0.74, 5.22], [0.56, 5.3], [0.56, 5.55], [0.3, 5.7]], `body:${T.white}`, { cap: true });
  for (let k = 0; k < 5; k++) b.lathe(6, [[0.13 - k * 0.02, 5.7 + k * 0.42], [0.11 - k * 0.02, 6.12 + k * 0.42]], k % 2 ? T.white : T.red);
  b.lathe(6, [[0.03, 7.8], [0, 8.2]], T.red);
}, { world: 'real', tags: ['korean', 'city'], eras: ['young'], crease: 40, sign: null });
def('stall-bunsik', 'stall', (b) => {
  // 분식 포장마차: orange tent, counter, steaming pots, stools
  const tent = `awning:${'#ff7a1f'}`;
  b.box(2.2, 0.72, 0.6, tent, { z: 0.28, top: T.steel });
  b.panel(2.0, 0.34, `sign:${T.white}`, { y: 0.2, z: 0.59 });
  for (const x of [-1.05, 1.05]) for (const z of [-0.72, 0.72]) b.box(0.07, 1.62, 0.07, T.steel, { x, z, top: null });
  b.gable(2.2, 0.42, 1.55, tent, { y: 1.6, over: 0.14, t: 0.05, gable: `${tent}@0.9` });
  for (let i = 0; i < 7; i++) b.at({ x: -0.98 + i * 0.327, y: 1.34, z: 0.93 }, () => b.extrude([[-0.163, 0.1], [0, 0], [0.163, 0.1], [0.163, 0.26], [-0.163, 0.26]], 0.03, i % 2 ? T.white : tent));
  b.quad([1.06, 0.72, -0.74], [-1.06, 0.72, -0.74], [-1.06, 1.6, -0.74], [1.06, 1.6, -0.74], `${tent}@0.88`);
  b.quad([-1.06, 0, -0.72], [1.06, 0, -0.72], [1.06, 1.6, -0.72], [-1.06, 1.6, -0.72], '#ffd9ae');
  for (const [x, col, r] of [[-0.66, '#f04a2c', 0.24], [0, '#f5c26b', 0.22], [0.64, '#f04a2c', 0.22]]) b.at({ x, y: 0.72, z: 0.28 }, () => b.lathe(8, [[r * 0.85, 0], [r, 0.12]], T.dark, { cap: col }));
  b.at({ x: 0, y: 0.9, z: 0.28 }, () => b.ball(0.09, 6, 4, '#fbe2ae'));
  for (const x of [-0.8, 0, 0.8]) b.cyl(0.15, 0.36, 7, `accent:${T.red}`, { x, z: 1.0, r1: 0.17 });
}, { world: 'real', tags: ['korean', 'food', 'market'], variants: 'awning', sign: sign(0, 0.37, 0.59, 2, 0.34) });
def('store', 'shop', (b) => {
  // 편의점: glass front, striped fascia with a sign, drinks fridge glow, bench table outside
  b.box(3.3, 1.75, 2.3, `wall:${T.white}`, { top: '#ddd8cd' });
  for (const [h, y, c] of [[0.17, 1.24, `accent:${T.leaf}`], [0.17, 1.41, `awning:${T.blue}`], [0.17, 1.58, `accent:${T.leaf}`]]) b.box(3.44, h, 2.5, c, { y, top: '#ddd8cd', bottom: y < 1.3 });
  b.box(1.9, 0.44, 0.12, T.white, { y: 1.5, z: 1.28 });
  b.panel(1.8, 0.34, `sign:${T.white}`, { y: 1.55, z: 1.345 });
  b.panel(3.1, 1.12, '#5d6273', { y: 0.06, z: 1.155 });
  for (const x of [-1.15, -0.4]) b.panel(0.7, 1.0, `glass:${'#d6f3ff'}`, { x, y: 0.12, z: 1.165 });
  b.panel(0.86, 1.04, `glass:${'#eafaff'}`, { x: 0.42, y: 0.08, z: 1.165 });
  b.panel(0.5, 1.0, `glass:${'#d6f3ff'}`, { x: 1.2, y: 0.12, z: 1.165 });
  b.panel(0.04, 1.04, T.white, { x: 0.42, y: 0.08, z: 1.175 });
  for (const [x, y, c] of [[-1.3, 0.2, T.red], [-1.1, 0.2, T.yellow], [-0.9, 0.2, T.orange], [-0.55, 0.2, T.sky], [-0.35, 0.2, T.leaf], [-1.25, 0.52, T.pink], [-1.0, 0.52, T.teal], [-0.5, 0.52, T.orange], [-0.3, 0.52, T.purple], [1.12, 0.2, T.red], [1.3, 0.52, T.yellow]]) b.panel(0.16, 0.22, c, { x, y, z: 1.18 });
  for (const s of [1, -1]) b.at({ x: 1.655 * s, ry: 90 * s }, () => b.panel(1.3, 0.55, `glass:${T.glass}`, { y: 0.45 }));
  b.box(0.7, 0.36, 0.5, T.steel, { x: 0.9, y: 1.75, z: -0.4 });
  b.at({ x: -1.15, z: 1.62 }, () => {
    b.lathe(8, [[0.34, 0.44], [0.34, 0.5]], T.white, { cap: true });
    b.lathe(4, [[0.05, 0], [0.05, 1.3]], T.steel);
    b.lathe(8, [[0.62, 1.12], [0, 1.42]], `awning:${T.blue}`);
  });
}, { world: 'real', tags: ['korean', 'city'], eras: ['young', 'high', 'middle'], variants: 'store', sign: sign(0, 1.72, 1.345, 1.8, 0.34) });

// ---- railway, harbour, farm, town
def('rail-tunnel', 'train', (b) => {
  // rock hill 7 × 5 with a portal at +z (and −z): rails run through along z
  const rock = `rock:${T.rock}`;
  const grass = `leaf:${T.leaf}`;
  const prof = [[-3.5, 0], [-3.0, 1.3], [-2.0, 2.6], [-0.7, 3.5], [0.7, 3.3], [2.1, 2.7], [3.1, 1.2], [3.5, 0]];
  const Z = [[2.4, 0.86], [1.5, 1.08], [-0.2, 1.2], [-1.7, 1.0], [-2.4, 0.84]];
  const P = Z.map(([z, k], j) => prof.map(([x, y], i) => [x * (0.94 + 0.06 * k) + (((i * 5 + j * 3) % 4) - 1.5) * 0.1, y * k, z + (((i * 3 + j) % 3) - 1) * 0.16 * (j % 4 ? 1 : 0)]));
  for (let j = 0; j + 1 < P.length; j++) for (let i = 0; i + 1 < prof.length; i++) {
    const c = i >= 2 && i <= 4 ? grass : i === 1 || i === 5 ? ((i + j) % 2 ? grass : rock) : `${rock}@${j % 2 ? 0.93 : 1}`;
    b.quad(P[j][i + 1], P[j + 1][i + 1], P[j + 1][i], P[j][i], c);
  }
  // both faces, with the arch cut out
  const arch = [[-1.05, 0], [-1.05, 1.5], [-0.75, 2.1], [0, 2.4], [0.75, 2.1], [1.05, 1.5], [1.05, 0]];
  for (const [ry, ring] of [[0, P[0]], [180, P[4].map(([x, y, z]) => [-x, y, -z]).reverse()]]) b.at({ ry }, () => {
    const o = ring.map((p) => [p[0], p[1]]);
    const outline = [...o.slice().reverse().map(([x, y]) => [x, y])]; // right → left over the top = counter-clockwise
    const poly = [...outline, ...arch.map(([x, y]) => [x, y])];
    const z = 2.4;
    for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(poly.map((p) => new THREE.Vector2(...p)), [])) b.tri([...poly[i], z], [...poly[j], z], [...poly[k], z], `${rock}@0.96`);
    for (let i = 0; i + 1 < arch.length; i++) {
      const [p, q] = [arch[i], arch[i + 1]];
      const out = ([x, y]) => [x * 1.24, y * 1.13];
      b.quad([...p, z + 0.22], [...q, z + 0.22], [...out(q), z + 0.22], [...out(p), z + 0.22], T.cream);
      b.quad([...out(p), z + 0.22], [...out(q), z + 0.22], [...out(q), z - 0.05], [...out(p), z - 0.05], '#e3d4b4');
      b.quad([...q, z + 0.22], [...p, z + 0.22], [...p, z - 2.4], [...q, z - 2.4], T.black);
    }
    b.box(0.34, 0.42, 0.3, T.cream, { y: 2.36, z: z + 0.16 });
  });
}, { tags: ['railway', 'mountain'], crease: 25, opening: [2.1, 2.3] });
def('rail-viaduct', 'train', (b) => {
  // one arch of a railway bridge: 4 long (z), deck top at y = 1.6; put end to end, add `rail` on top
  const c = `wall:${'#d9a07c'}`;
  const arc = Array.from({ length: 9 }, (_, i) => [Math.cos((i / 8) * Math.PI) * -1.45, Math.sin((i / 8) * Math.PI) * 1.05 + 0.1]);
  b.at({ ry: 90 }, () => {
    b.extrude([[-2, 0], [-1.45, 0], ...arc, [1.45, 0], [2, 0], [2, 1.5], [-2, 1.5]], 1.9, c, { side: `${c}@0.82`, back: true, open: [0, 10, 11, 12, 13] });
    b.box(4, 0.12, 2.3, T.cream, { y: 1.48, bottom: true });
    for (const s of [1, -1]) b.box(4, 0.24, 0.12, T.cream, { y: 1.6, z: 1.08 * s });
  });
}, { tags: ['railway', 'water'], crease: 25, deck: 1.6 });
def('rail-crossing', 'train', (b) => {
  // 건널목 barrier, arm towards +x
  b.box(0.3, 0.5, 0.3, T.dark);
  b.lathe(6, [[0.05, 0.5], [0.05, 1.9]], T.white);
  for (const s of [1, -1]) b.at({ y: 1.72, z: 0.06, rz: 45 * s }, () => b.box(0.7, 0.14, 0.03, T.yellow, { y: -0.07 }));
  for (const s of [1, -1]) b.at({ x: 0.17 * s, y: 1.32, z: 0.05, rx: 90 }, () => b.cyl(0.1, 0.06, 8, T.dark, { cap: '#ff5348' }));
  for (let i = 0; i < 6; i++) b.box(0.42, 0.1, 0.07, i % 2 ? T.white : T.red, { x: 0.36 + i * 0.42, y: 0.62, bottom: true });
}, { tags: ['railway'] });
def('ferris-wheel', 'landmark', (b) => {
  const H = 3.35;
  const R = 2.55;
  for (const z of [0.42, -0.42]) {
    for (const s of [1, -1]) b.tube([[1.35 * s, 0, z * 1.7], [0, H, z]], 0.09, 4, T.white, { caps: false });
    const ring = (r, n) => Array.from({ length: n }, (_, i) => [Math.sin((i / n) * 2 * Math.PI) * r, H + Math.cos((i / n) * 2 * Math.PI) * r, z * 0.55]);
    b.tube(ring(R, 16), 0.055, 3, `body:${T.pink}`, { loop: true, up: [0, 0, 1] });
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * 2 * Math.PI;
      b.tube([[0, H, z * 0.55], [Math.sin(a) * R, H + Math.cos(a) * R, z * 0.55]], 0.03, 3, `body:${T.pink}@1.1`, { caps: false, up: [0, 0, 1] });
    }
  }
  b.at({ y: H, z: -0.55, rx: 90 }, () => b.cyl(0.26, 1.1, 10, T.yellow, { r1: 0.26 }));
  const cols = [T.red, T.orange, T.yellow, T.leaf, T.sky, T.blue, T.purple, T.pink];
  cols.forEach((c, i) => {
    const a = (i / 8) * 2 * Math.PI;
    b.at({ x: Math.sin(a) * R, y: H + Math.cos(a) * R - 0.62 }, () => {
      b.box(0.52, 0.28, 0.46, c, { bottom: true, top: null });
      b.box(0.46, 0.2, 0.4, T.glass, { y: 0.28, top: null });
      b.lathe(4, [[0.42, 0.48], [0, 0.66]], c, { turn: 45 });
    });
  });
  b.box(3.4, 0.14, 1.9, T.cream, { top: T.sand });
}, { tags: ['fair', 'far'], eras: ['young', 'middle'], crease: 30 });
def('lighthouse', 'landmark', (b) => {
  b.lathe(9, [[1.3, 0], [1.15, 0.35], [0.8, 0.5]], `rock:${T.rock}`, { mod: (i, k) => 1 + ((i * 5 + k) % 3) * 0.08, cap: true });
  const R = (y) => 0.56 - y * 0.055;
  for (let i = 0; i < 5; i++) b.lathe(10, [[R(i * 0.72), 0.45 + i * 0.72], [R((i + 1) * 0.72), 0.45 + (i + 1) * 0.72]], i % 2 ? `body:${T.red}` : T.white);
  b.lathe(10, [[0.36, 4.05], [0.52, 4.15], [0.52, 4.25]], T.white, { cap: true });
  b.lathe(8, [[0.28, 4.25], [0.28, 4.72]], '#ffe680');
  b.lathe(8, [[0.4, 4.7], [0.38, 4.78], [0, 5.12]], `body:${T.red}`);
  b.at({ y: 0.45, z: 0.54 }, () => b.panel(0.3, 0.55, T.brown));
  b.panel(0.16, 0.24, T.glass, { y: 2.2, z: 0.47 });
}, { tags: ['harbour', 'beach'], eras: ['middle', 'middle_age'], crease: 40 });
def('harbour-crane', 'industrial', (b) => {
  const c = `body:${T.orange}`;
  for (const x of [-0.85, 0.85]) {
    for (const z of [-0.7, 0.7]) b.box(0.2, 2.6, 0.2, c, { x, z, top: null });
    b.box(0.26, 0.18, 1.9, T.dark, { x, top: T.dark });
    b.box(0.16, 0.16, 1.4, c, { x, y: 1.5, bottom: true });
  }
  b.box(2.0, 0.3, 1.7, c, { y: 2.55, bottom: true });
  b.box(0.9, 0.62, 0.8, T.white, { x: 0.3, y: 2.85, z: -0.2 });
  b.panel(0.5, 0.3, T.glass, { x: 0.3, y: 3.0, z: 0.215 });
  b.at({ x: -0.1, y: 3.0, z: 0.2, rx: -34 }, () => {
    for (const x of [-0.16, 0.16]) b.box(0.09, 0.09, 4.2, c, { x, z: 2.0, bottom: true });
    for (let i = 0; i < 6; i++) b.box(0.32, 0.06, 0.06, c, { z: 0.4 + i * 0.68, y: 0.015 });
  });
  b.tube([[-0.1, 5.35, 3.6], [-0.1, 2.3, 3.6]], 0.025, 3, T.dark, { caps: false });
  b.box(0.7, 0.55, 1.1, `accent:${T.sky}`, { x: -0.1, y: 1.75, z: 3.6, bottom: true });
}, { tags: ['harbour'], eras: ['middle_age'], variants: 'car', crease: 20 });
def('barn', 'farm', (b) => {
  const red = `wall:${'#e2483a'}`;
  // gambrel roof, big white-framed doors
  const prof = [[-1.7, 0], [1.7, 0], [1.7, 1.6], [1.05, 2.5], [0, 2.95], [-1.05, 2.5], [-1.7, 1.6]];
  b.extrude(prof, 3.2, red, { back: true, open: [0, 2, 3, 4, 5] });
  const roof = [[1.92, 1.42], [1.16, 2.58], [0, 3.1], [-1.16, 2.58], [-1.92, 1.42]];
  for (let i = 0; i < 4; i++) {
    const [p, q] = [roof[i], roof[i + 1]];
    b.quad([p[0], p[1], 1.8], [p[0], p[1], -1.8], [q[0], q[1], -1.8], [q[0], q[1], 1.8], `roof:${'#7f97b8'}@${i % 3 ? 1.08 : 1}`);
    for (const s of [1, -1]) {
      const [u, v] = s > 0 ? [p, q] : [q, p];
      b.quad([u[0] * 0.97, u[1] - 0.12, 1.8 * s], [u[0], u[1], 1.8 * s], [v[0], v[1], 1.8 * s], [v[0] * 0.97, v[1] - 0.12, 1.8 * s], T.white);
    }
  }
  b.panel(1.5, 1.45, T.white, { z: 1.61 });
  for (const s of [1, -1]) {
    b.panel(0.62, 1.28, `${red}@0.9`, { x: 0.35 * s, y: 0.04, z: 1.625 });
    b.at({ x: 0.35 * s, y: 0.68, z: 1.635, rz: 26 * s }, () => b.panel(0.08, 1.3, T.white, { y: -0.65 }));
  }
  b.panel(0.76, 0.62, T.white, { y: 1.86, z: 1.61 });
  b.panel(0.6, 0.46, T.brown, { y: 1.94, z: 1.625 });
  for (const s of [1, -1]) b.at({ x: 1.71 * s, ry: 90 * s }, () => b.windows(3, 1, { w: 0.42, h: 0.42, dx: 0.95, dy: 1, y: 0.7, z: 0, col: T.glass, frame: T.white }));
}, { tags: ['farm'], variants: 'barn', crease: 15 });
def('silo', 'farm', (b) => {
  b.lathe(10, [[0.62, 0], [0.62, 2.6]], `wall:${'#dfe5ec'}`);
  for (const y of [0.6, 1.3, 2.0]) b.lathe(10, [[0.64, y], [0.64, y + 0.09]], T.slate);
  b.ball(0.66, 10, 4, `roof:${'#7f97b8'}`, { y: 2.6, half: true, sy: 0.85 });
}, { tags: ['farm'], variants: 'barn', crease: 40 });
def('greenhouse', 'farm', (b) => {
  // 비닐하우스
  const n = 7;
  const p = (i) => [Math.cos((i / n) * Math.PI) * 0.85, Math.sin((i / n) * Math.PI) * 0.95];
  for (let i = 0; i < n; i++) b.quad([...p(i), 1.5], [...p(i), -1.5], [...p(i + 1), -1.5], [...p(i + 1), 1.5], `glass:${'#e6f7f6'}@${i % 2 ? 1 : 0.96}`);
  b.extrude(Array.from({ length: n + 1 }, (_, i) => p(i)), 3, `glass:${'#cfeee9'}`, { back: true, open: Array.from({ length: n + 1 }, (_, i) => i) });
  for (const z of [-1.5, -0.5, 0.5, 1.5]) for (let i = 0; i < n; i++) {
    const [a, c] = [p(i), p(i + 1)].map(([x, y]) => [x * 1.02, y * 1.02]);
    b.quad([...a, z + 0.05], [...a, z - 0.05], [...c, z - 0.05], [...c, z + 0.05], T.white);
  }
  b.panel(0.5, 0.72, T.leaf, { z: 1.52 });
}, { world: 'real', tags: ['farm', 'korean'], crease: 40 });
def('kindergarten', 'landmark', (b) => {
  // colourful nursery with a turret
  b.box(3.6, 1.25, 2, `wall:${'#fff3c9'}`, { top: null });
  b.gable(3.6, 0.75, 2, `roof:${T.orange}`, { y: 1.25, over: 0.2, gable: '#fff3c9' });
  b.box(1.1, 1.35, 0.8, `accent:${T.sky}`, { z: 1.1, back: false });
  b.at({ y: 1.33, z: 1.05 }, () => b.gable(1.1, 0.5, 0.9, `roof:${T.red}`, { over: 0.14 }));
  b.extrude([[-0.24, 0], [0.24, 0], [0.24, 0.5], [0.12, 0.68], [-0.12, 0.68], [-0.24, 0.5]], 0.04, T.white, { z: 1.5 });
  b.lathe(8, [[0.55, 0], [0.55, 1.9]], `accent:${T.pink}`, { x: -1.7, z: 0.75 });
  b.lathe(8, [[0.72, 1.86], [0, 2.85]], `roof:${T.blue}`, { x: -1.7, z: 0.75 });
  b.ball(0.09, 6, 4, T.yellow, { x: -1.7, y: 2.9, z: 0.75 });
  for (const [x, c] of [[1.0, T.leaf], [1.5, T.yellow]]) b.at({ x, y: 0.62, z: 1.01 }, () => { b.at({ rx: 90 }, () => b.cyl(0.24, 0.03, 8, c)); b.at({ z: 0.02, rx: 90 }, () => b.cyl(0.17, 0.03, 8, T.glass)); });
  b.panel(0.4, 0.42, T.glass, { x: -0.86, y: 0.5, z: 1.015 });
  b.at({ x: -1.7, y: 1.15, z: 1.27 }, () => b.panel(0.3, 0.4, T.glass));
  b.panel(0.9, 0.24, `sign:${T.white}`, { y: 0.98, z: 1.525 });
  // rainbow over the door
}, { tags: ['baby', 'town'], eras: ['baby', 'elem'], variants: 'nursery', sign: sign(0, 1.1, 1.525, 0.9, 0.24) });
def('hospital', 'landmark', (b) => {
  const w = `wall:${T.white}`;
  b.box(4, 2.7, 1.9, w, { top: '#dfe5ea' });
  b.box(1.5, 3.4, 2.1, w, { top: '#dfe5ea' });
  for (let r = 0; r < 4; r++) {
    for (const s of [-1, 1]) {
      b.box(1.16, 0.34, 0.03, `glass:${T.glass}`, { x: 1.38 * s, y: 0.3 + r * 0.62, z: 0.95, back: false, top: null });
      b.at({ ry: 180 }, () => b.panel(1.16, 0.34, `glass:${T.glass}`, { x: 1.38 * s, y: 0.3 + r * 0.62, z: 0.96 }));
    }
    b.box(4.06, 0.07, 1.96, `accent:${T.teal}`, { y: 0.17 + r * 0.62, top: null });
  }
  b.at({ y: 2.62, z: 1.07 }, () => { b.panel(0.24, 0.72, `cross:${'#2fb46c'}`, { y: -0.36 }); b.panel(0.72, 0.24, `cross:${'#2fb46c'}`, { y: -0.12, z: 0.004 }); });
  b.box(1.9, 0.14, 1.0, `accent:${T.teal}`, { y: 0.86, z: 1.5, bottom: true });
  for (const s of [-1, 1]) b.box(0.12, 0.86, 0.12, T.white, { x: 0.8 * s, z: 1.88, top: null });
  b.panel(1.2, 0.74, `glass:${T.deepGlass}`, { z: 1.06 });
  b.panel(1.3, 0.36, `sign:${T.white}`, { y: 1.42, z: 1.065 });
  b.panel(0.9, 0.3, `glass:${T.glass}`, { y: 1.88, z: 1.06 });
  b.lathe(12, [[0.62, 3.4], [0.62, 3.46]], T.slate, { cap: '#6f7a90', y: 0 });
}, { tags: ['town', 'city'], eras: ['baby', 'middle_age', 'senior'], variants: 'office', sign: sign(0, 1.6, 1.065, 1.3, 0.36) });
def('campus', 'landmark', (b) => {
  // red-brick hall with a clock tower
  const brick = `wall:${'#d9694c'}`;
  const trim = `trim:${T.cream}`;
  b.box(4.6, 1.8, 1.7, brick, { top: null });
  b.box(4.7, 0.1, 1.8, trim, { y: 0.85, top: null });
  b.gable(4.6, 0.7, 1.7, `roof:${T.navy}`, { y: 1.8, over: 0.16, gable: brick });
  for (const s of [1, -1]) b.windows(3, 2, { x: 1.42 * s, w: 0.3, h: 0.46, dx: 0.48, dy: 0.86, y: 0.22, z: 0.86, col: `glass:${T.glass}`, frame: trim });
  b.box(1.15, 4.1, 1.15, brick, { z: 0.5, top: null });
  for (const y of [1.72, 2.7, 4.02]) b.box(1.27, 0.12, 1.27, trim, { y, z: 0.5 });
  b.lathe(4, [[0.98, 4.14], [0, 5.6]], `roof:${T.navy}`, { z: 0.5, turn: 45 });
  b.ball(0.08, 6, 4, T.gold, { y: 5.62, z: 0.5 });
  for (let k = 0; k < 4; k++) b.at({ y: 3.36, z: 0.5, ry: k * 90 }, () => b.at({ z: 0.575, rx: 90 }, () => { b.cyl(0.4, 0.04, 12, trim); }));
  b.panel(0.05, 0.26, T.black, { y: 3.36, z: 1.13 });
  b.at({ y: 3.36, z: 1.13, rz: 110 }, () => b.panel(0.05, 0.2, T.black));
  b.panel(0.7, 0.3, `sign:${T.white}`, { y: 1.2, z: 1.085 });
  b.extrude([[-0.3, 0], [0.3, 0], [0.3, 0.6], [0.16, 0.82], [-0.16, 0.82], [-0.3, 0.6]], 0.03, T.brown, { z: 1.08 });
  for (const s of [1, -1]) b.panel(0.2, 0.5, `glass:${T.glass}`, { x: 0.2 * s, y: 2.0, z: 1.085 });
}, { tags: ['school', 'city'], eras: ['high', 'young'], variants: 'brick', sign: sign(0, 1.35, 1.085, 0.7, 0.3) });
def('chapel', 'landmark', (b) => {
  // wedding chapel: white walls, sky roof, heart window, bell
  const w = `wall:${T.white}`;
  const r = `roof:${T.sky}`;
  b.at({ ry: 90 }, () => { b.box(3, 1.4, 1.8, w, { top: null }); b.gable(3, 1.1, 1.8, r, { y: 1.4, over: 0.15, gable: w }); });
  b.box(0.95, 2.7, 0.8, w, { z: 1.55, top: null });
  b.lathe(4, [[0.82, 2.7], [0, 4.1]], r, { z: 1.55, turn: 45 });
  b.at({ y: 4.05, z: 1.55 }, () => { b.box(0.07, 0.42, 0.07, T.gold); b.box(0.26, 0.07, 0.07, T.gold, { y: 0.24 }); });
  b.panel(0.5, 0.56, T.navy, { y: 1.95, z: 1.955 });
  b.at({ y: 2.08, z: 1.97 }, () => b.lathe(6, [[0.17, 0], [0.13, 0.2], [0, 0.3]], T.gold, { sz: 0.3 }));
  const heart = [[0, -0.22], [0.24, 0.04], [0.22, 0.18], [0.1, 0.22], [0, 0.13], [-0.1, 0.22], [-0.22, 0.18], [-0.24, 0.04]];
  b.at({ y: 1.5, z: 1.96 }, () => b.extrude(heart, 0.03, `accent:${T.pink}`));
  b.extrude([[-0.27, 0], [0.27, 0], [0.27, 0.62], [0.13, 0.86], [-0.13, 0.86], [-0.27, 0.62]], 0.04, T.brown, { z: 1.96 });
  for (const s of [1, -1]) b.at({ x: 0.905 * s, ry: 90 * s }, () => { for (const x of [-1, -0.2, 0.6]) b.extrude([[-0.15, 0.4], [0.15, 0.4], [0.15, 0.9], [0, 1.1], [-0.15, 0.9]], 0.02, `glass:${T.glass}`, { x }); });
  b.box(1.4, 0.1, 0.5, T.stone, { z: 2.1 });
}, { tags: ['wedding', 'town'], eras: ['young'], variants: 'house', crease: 25 });
/** City bus, front +z. */
def('bus', 'vehicle', (b) => {
  const c = `body:${T.blue}`;
  const [w, l] = [0.98, 2.7];
  b.box(w, 0.42, l, c, { y: 0.2, top: null });
  b.box(w, 0.48, l, T.black, { y: 0.62, taper: [0.96, 0.985], top: null });
  b.box(w * 0.97, 0.14, l * 0.985, `${c}@1.08`, { y: 1.1, taper: [0.9, 0.96] });
  b.box(w + 0.02, 0.06, l + 0.02, T.white, { y: 0.56, top: null });
  for (const s of [1, -1]) b.at({ x: (w / 2) * s, ry: 90 * s, rz: 0 }, () => {
    for (let i = 0; i < 5; i++) b.at({ rx: -2.3 }, () => b.panel(0.42, 0.34, `glass:${'#a9e2fb'}`, { x: -1.02 + i * 0.5, y: 0.7, z: 0.035 }));
  });
  b.at({ z: l / 2 }, () => { b.panel(0.82, 0.36, `glass:${'#a9e2fb'}`, { y: 0.68, z: 0.012 }); b.panel(0.6, 0.1, `sign:${'#ffd84a'}`, { y: 1.06, z: 0.0 }); for (const s of [1, -1]) b.panel(0.16, 0.1, '#ffe680', { x: 0.34 * s, y: 0.34, z: 0.01 }); });
  b.at({ z: -l / 2, ry: 180 }, () => { b.panel(0.74, 0.3, `glass:${'#a9e2fb'}`, { y: 0.72, z: 0.012 }); for (const s of [1, -1]) b.panel(0.14, 0.12, '#ff5348', { x: 0.36 * s, y: 0.34, z: 0.01 }); });
  for (const x of [1, -1]) for (const z of [0.82, -0.8]) b.at({ x: (w / 2) * x, y: 0.2, z, ry: x > 0 ? 0 : 180, rz: 0 }, () => b.at({ rz: -90 }, () => b.lathe(10, [[0.2, -0.12], [0.2, 0.02], [0.11, 0.03]], T.black, { cap: T.steel })));
}, { tags: ['car', 'bus'], variants: 'car', crease: 20, sign: sign(0, 1.11, 1.35, 0.6, 0.1) });
def('bus-stop', 'street', (b) => {
  for (const x of [-0.8, 0.8]) b.box(0.07, 1.35, 0.07, T.steel, { x, z: -0.3, top: null });
  b.panel(1.54, 0.85, `glass:${'#cdeffb'}`, { y: 0.4, z: -0.3 });
  b.at({ z: -0.3, ry: 180 }, () => b.panel(1.54, 0.85, 'glass:#cdeffb', { y: 0.4 }));
  b.box(1.9, 0.1, 0.9, `roof:${T.leaf}`, { y: 1.35, bottom: true });
  b.box(1.3, 0.07, 0.3, T.brown, { y: 0.36, z: -0.1, bottom: true });
  for (const x of [-0.5, 0.5]) b.box(0.06, 0.36, 0.2, T.dark, { x, z: -0.1, top: null });
  b.lathe(5, [[0.035, 0], [0.035, 1.7]], T.steel, { x: 1.15, z: 0.15 });
  b.at({ x: 1.15, y: 1.55, z: 0.15 }, () => b.box(0.36, 0.44, 0.05, `body:${T.blue}`, {}));
  b.panel(0.28, 0.28, `sign:${T.white}`, { x: 1.15, y: 1.63, z: 0.18 });
}, { tags: ['street', 'town'], sign: sign(1.15, 1.77, 0.18, 0.28, 0.28) });

// ---- playground and beach
def('slide', 'playground', (b) => {
  const c = `body:${T.red}`;
  for (const x of [-0.4, 0.4]) for (const z of [-0.95, -0.25]) b.box(0.09, z < -0.5 ? 1.9 : 1.9, 0.09, T.sky, { x, z, top: null });
  b.box(0.9, 0.08, 0.8, T.yellow, { y: 1.1, z: -0.6, bottom: true });
  b.at({ y: 1.88, z: -0.6 }, () => b.lathe(4, [[0.78, 0], [0, 0.55]], `accent:${T.yellow}`, { turn: 45 }));
  for (const x of [-0.42, 0.42]) b.box(0.04, 0.34, 0.7, T.leaf, { x, y: 1.18, z: -0.6 });
  const path = [[1.18, -0.2], [0.92, 0.12], [0.48, 0.6], [0.2, 0.98], [0.16, 1.28]];
  for (let i = 0; i + 1 < path.length; i++) {
    const [[y0, z0], [y1, z1]] = [path[i], path[i + 1]];
    b.quad([-0.3, y1, z1], [0.3, y1, z1], [0.3, y0, z0], [-0.3, y0, z0], `${c}@1.1`);
    for (const s of [1, -1]) {
      const [x0, x1] = [0.3 * s, 0.37 * s];
      const q = (x, dy, y, z) => [x, y + dy, z];
      const f = (a, e, g, h, k) => (s > 0 ? b.quad(a, e, g, h, k) : b.quad(e, a, h, g, k));
      f(q(x1, -0.06, y1, z1), q(x1, -0.06, y0, z0), q(x1, 0.16, y0, z0), q(x1, 0.16, y1, z1), c);
      f(q(x0, 0, y0, z0), q(x0, 0, y1, z1), q(x0, 0.16, y1, z1), q(x0, 0.16, y0, z0), c);
      f(q(x0, 0.16, y1, z1), q(x1, 0.16, y1, z1), q(x1, 0.16, y0, z0), q(x0, 0.16, y0, z0), c);
    }
  }
  for (let i = 0; i < 4; i++) b.box(0.62, 0.06, 0.08, T.yellow, { y: 0.22 + i * 0.25, z: -1.0 - (3 - i) * 0.06 });
  for (const x of [-0.33, 0.33]) b.tube([[x, 0, -1.22], [x, 1.25, -0.95]], 0.035, 4, T.yellow, { caps: false });
}, { tags: ['playground'], eras: ['baby', 'elem'], variants: 'car' });
def('swing', 'playground', (b) => {
  const c = `body:${T.blue}`;
  for (const x of [-1.15, 1.15]) for (const s of [1, -1]) b.tube([[x, 0, 0.62 * s], [x, 1.75, 0]], 0.055, 5, c, { caps: false });
  b.tube([[-1.25, 1.75, 0], [1.25, 1.75, 0]], 0.06, 5, c);
  for (const [x, a, k] of [[-0.55, 16, T.red], [0.5, -10, T.yellow]]) b.at({ x, y: 1.75, rx: a }, () => {
    for (const s of [1, -1]) b.box(0.025, 1.25, 0.025, T.steel, { x: 0.2 * s, y: -1.25, top: null });
    b.box(0.5, 0.06, 0.24, k, { y: -1.3, bottom: true });
  });
}, { tags: ['playground'], eras: ['baby', 'elem'], variants: 'car' });
def('sandbox', 'playground', (b) => {
  b.box(1.8, 0.07, 1.8, '#f3d58b');
  for (const [x, z, w, d, c] of [[0, 0.88, 1.9, 0.14, T.red], [0, -0.88, 1.9, 0.14, T.blue], [0.88, 0, 0.14, 1.62, T.yellow], [-0.88, 0, 0.14, 1.62, T.leaf]]) b.box(w, 0.22, d, c, { x, z });
  b.at({ x: -0.3, y: 0.07, z: -0.25 }, () => {
    for (const [x, z] of [[-0.2, 0], [0.2, 0]]) { b.lathe(6, [[0.16, 0], [0.12, 0.36]], '#e5bd6c', { x, z, cap: true }); b.lathe(6, [[0.15, 0.36], [0, 0.56]], '#d9ab55', { x, z }); }
    b.box(0.34, 0.24, 0.2, '#e5bd6c');
  });
  b.lathe(7, [[0.1, 0], [0.15, 0.24]], T.sky, { x: 0.42, y: 0.07, z: 0.3, cap: '#e5bd6c' });
  b.at({ x: 0.5, y: 0.12, z: -0.35, ry: 40, rx: 70 }, () => { b.box(0.05, 0.34, 0.04, T.orange); b.box(0.16, 0.18, 0.03, T.orange, { y: -0.16 }); });
}, { tags: ['playground'], eras: ['baby', 'elem'] });
def('seesaw', 'playground', (b) => {
  b.lathe(4, [[0.3, 0], [0.1, 0.4]], `accent:${T.yellow}`, { turn: 45, cap: true });
  b.at({ y: 0.42, rz: 13 }, () => {
    b.box(2.3, 0.08, 0.3, `body:${T.leaf}`, { bottom: true });
    for (const s of [1, -1]) { b.box(0.3, 0.05, 0.32, T.red, { x: 0.95 * s, y: 0.08 }); b.box(0.05, 0.28, 0.3, T.dark, { x: 0.68 * s, y: 0.08 }); }
  });
}, { tags: ['playground'], eras: ['baby', 'elem'], variants: 'car' });
def('beach-set', 'beach', (b) => {
  // striped parasol, towel, ball
  b.lathe(5, [[0.04, 0], [0.04, 1.75]], T.white, { x: -0.3 });
  b.at({ x: -0.3, y: 1.35, rz: 8 }, () => { for (let i = 0; i < 10; i++) b.at({ ry: i * 36 }, () => b.tri([-0.31, 0, 0.95], [0.31, 0, 0.95], [0, 0.5, 0], i % 2 ? T.white : `body:${T.red}`)); });
  b.at({ x: 0.5, z: 0.35, ry: 12 }, () => { for (let i = 0; i < 4; i++) b.box(0.62, 0.05, 0.36, i % 2 ? T.white : `accent:${T.sky}`, { z: -0.54 + i * 0.36 }); });
  b.ball(0.19, 8, 5, T.yellow, { x: 0.95, y: 0.19, z: -0.45 });
}, { tags: ['beach'], eras: ['middle'], variants: 'car', crease: 25 });
def('beach-hut', 'beach', (b) => {
  for (const x of [-0.6, 0.6]) for (const z of [-0.5, 0.5]) b.box(0.1, 0.6, 0.1, T.brown, { x, z, top: null });
  b.box(1.6, 0.1, 1.5, T.tan, { y: 0.6, z: 0.1, bottom: true });
  for (let i = 0; i < 6; i++) b.box(0.225, 0.95, 1, i % 2 ? T.white : `body:${T.sky}`, { x: -0.5625 + i * 0.225, y: 0.7, z: -0.1, top: null });
  b.gable(1.35, 0.42, 1, `roof:${T.red}`, { y: 1.65, z: -0.1, over: 0.2, gable: T.white });
  b.panel(0.7, 0.46, T.dark, { y: 1.0, z: 0.41 });
  b.box(0.9, 0.06, 0.22, T.tan, { y: 0.96, z: 0.5, bottom: true });
  b.panel(0.9, 0.2, `sign:${T.white}`, { y: 1.42, z: 0.43 });
  b.at({ x: 0.72, y: 0.7, z: 0.6, rz: 6 }, () => b.extrude([[-0.12, 0.1], [0, 0], [0.12, 0.1], [0.14, 0.7], [0, 1.15], [-0.14, 0.7]], 0.05, T.yellow, { back: true }));
}, { tags: ['beach', 'stall'], eras: ['middle'], variants: 'car', sign: sign(0, 1.52, 0.43, 0.9, 0.2) });

// ---- animals: round mochi bodies like the player characters (front +z)
const critter = (b, { col, r = 0.42, sz = 1.1, belly = null, legs = T.black, ear = null, snout = null, tail = null, cheek = '#ff9db5', legH = 0.14, feet = [[0.5, 0.55], [-0.5, 0.55], [0.5, -0.55], [-0.5, -0.55]] }) => {
  for (const [x, z] of feet) b.lathe(5, [[r * 0.24, 0], [r * 0.24, legH + r * 0.3]], legs, { x: x * r, z: z * r * sz });
  b.at({ y: legH + r * 0.8 }, () => {
    b.ball(r, 10, 6, `body:${col}`, { sy: 0.84, sz });
    const f = (x, y, k = 1) => [x * r, y * r, Math.sqrt(Math.max(0, 1 - x * x - (y / 0.84) ** 2)) * r * sz * k];
    for (const s of [1, -1]) {
      const [ex, ey, ez] = f(0.34 * s, 0.24);
      b.at({ x: ex, y: ey, z: ez, ry: 20 * s, rx: 76 }, () => b.lathe(6, [[r * 0.11, -0.01], [r * 0.09, r * 0.05]], T.black, { cap: true }));
      const [cx, cy, cz] = f(0.56 * s, 0.0);
      b.at({ x: cx, y: cy, z: cz, ry: 36 * s, rx: 88 }, () => b.lathe(5, [[r * 0.13, 0], [0, r * 0.03]], cheek));
      ear?.(s, r);
    }
    if (snout) b.at({ z: r * sz * 0.94, y: r * 0.02, rx: 90 }, () => b.lathe(7, [[r * 0.3, -r * 0.1], [r * 0.27, r * 0.14]], snout, { cap: true, sz: 0.72 }));
    belly?.(r);
    tail?.(r);
  });
};
def('cow', 'animal', (b) => critter(b, {
  col: T.white, r: 0.46, sz: 1.25, legs: T.black, snout: '#ffc2c9',
  ear: (s, r) => { b.at({ x: 0.52 * r * s, y: 0.72 * r, z: 0.62 * r }, () => { b.at({ rz: -72 * s }, () => b.lathe(4, [[0.07, 0], [0.09, 0.09], [0, 0.22]], T.black, { sz: 0.6 })); b.at({ x: -0.12 * s, rz: -12 * s }, () => b.lathe(4, [[0.05, 0], [0, 0.17]], T.sand)); }); },
  belly: (r) => { for (const [ry, rx, k] of [[62, 48, 0.42], [-78, 60, 0.36], [160, 40, 0.4], [-140, 74, 0.3]]) b.at({ ry }, () => b.at({ rx }, () => b.lathe(6, [[r * k, r * 0.8], [0, r * 1.03]], T.black, { sz: 1.15 }))); },
  tail: (r) => b.tube([[0, 0.1, -r * 1.2], [0, -0.05, -r * 1.45], [0, -0.2, -r * 1.42]], [0.03, 0.03, 0.06], 3, T.black),
}), { tags: ['farm'], crease: 60 });
def('pig', 'animal', (b) => critter(b, {
  col: '#ffaeca', r: 0.38, legs: '#f58db1', snout: '#ff86ae',
  ear: (s, r) => b.at({ x: 0.45 * r * s, y: 0.68 * r, z: 0.35 * r, rz: -18 * s, rx: 24 }, () => b.lathe(3, [[0.1, 0], [0, 0.18]], '#ff86ae', { sz: 0.6 })),
  tail: (r) => b.tube([[0, 0.08, -r * 1.05], [0.06, 0.16, -r * 1.2], [-0.02, 0.2, -r * 1.3]], 0.025, 3, '#ff86ae'),
}), { tags: ['farm'], crease: 60 });
def('sheep', 'animal', (b) => {
  for (const [x, z] of [[0.2, 0.24], [-0.2, 0.24], [0.2, -0.24], [-0.2, -0.24]]) b.lathe(4, [[0.06, 0], [0.06, 0.28]], T.dark, { x, z });
  b.at({ y: 0.55 }, () => {
    b.lathe(10, [[0, -0.34], [0.36, -0.26], [0.45, 0], [0.36, 0.26], [0, 0.35]], `body:${T.white}`, { sz: 1.2, mod: (i) => (i % 2 ? 1.06 : 0.9) });
    b.at({ z: 0.52, y: 0.1 }, () => {
      b.ball(0.2, 8, 5, '#ffe3cc');
      for (const s of [1, -1]) { b.at({ x: 0.08 * s, y: 0.03, z: 0.18, rx: 80 }, () => b.cyl(0.028, 0.02, 5, T.black)); b.at({ x: 0.17 * s, y: 0.06, rz: -80 * s }, () => b.lathe(4, [[0.05, 0], [0, 0.17]], '#ffcfae', { sz: 0.6 })); }
      b.lathe(6, [[0.17, 0.1], [0.12, 0.24], [0, 0.28]], `body:${T.white}`, { z: -0.04 });
    });
  });
}, { tags: ['farm'], crease: 60 });
def('chick', 'animal', (b) => critter(b, {
  col: T.yellow, r: 0.22, sz: 1, legs: T.orange, legH: 0.06, feet: [[0.4, 0.1], [-0.4, 0.1]],
  ear: (s, r) => b.at({ x: 0.92 * r * s, y: -0.05 * r, rz: -30 * s }, () => b.ball(r * 0.4, 5, 3, '#ffd95e', { sy: 0.7, sx: 0.45 })),
  belly: (r) => { b.at({ y: r * 0.06, z: r * 0.92, rx: 90 }, () => b.lathe(4, [[r * 0.2, 0], [0, r * 0.32]], T.orange, { sz: 0.6 })); b.lathe(3, [[r * 0.1, r * 0.78], [0, r * 1.15]], '#ffd95e'); },
}), { tags: ['farm'], crease: 60 });
def('dog', 'animal', (b) => critter(b, {
  col: '#e3a562', r: 0.34, sz: 1.08, legs: T.cream, snout: T.cream,
  ear: (s, r) => b.at({ x: 0.5 * r * s, y: 0.66 * r, z: 0.1 * r, rz: -14 * s }, () => b.lathe(4, [[0.1, 0], [0, 0.22]], `body:${'#c98544'}`, { sz: 0.6 })),
  belly: (r) => b.at({ z: r * 1.2, y: r * 0.12 }, () => b.ball(0.035, 5, 3, T.black)),
  tail: (r) => b.tube([[0, 0.05, -r], [0.02, 0.24, -r * 1.22], [0, 0.32, -r * 0.98]], [0.07, 0.07, 0.03], 5, 'body:#c98544'),
}), { tags: ['town', 'farm'], crease: 60 });
def('bunny', 'animal', (b) => critter(b, {
  col: T.white, r: 0.28, sz: 1, legs: T.white, legH: 0.07,
  ear: (s, r) => b.at({ x: 0.32 * r * s, y: 0.72 * r, rz: -9 * s }, () => { b.lathe(5, [[0.05, 0], [0.07, 0.2], [0, 0.4]], `body:${T.white}`, { sz: 0.55 }); b.at({ z: 0.036 }, () => b.tri([-0.032, 0.06, 0], [0.032, 0.06, 0], [0, 0.32, 0], '#ffb3cb')); }),
  belly: (r) => b.at({ z: r * 0.99, y: r * 0.06 }, () => b.ball(0.022, 4, 3, '#ff8fb1')),
  tail: (r) => b.ball(0.08, 5, 3, T.white, { y: -r * 0.3, z: -r }),
}), { tags: ['town', 'forest'], crease: 60 });
def('duck', 'animal', (b) => {
  b.lathe(9, [[0, 0.02], [0.24, 0.06], [0.3, 0.2], [0.2, 0.34], [0, 0.38]], `body:${T.white}`, { sz: 1.35 });
  b.tri([-0.1, 0.24, -0.3], [0, 0.42, -0.5], [0.1, 0.24, -0.3], 'body:#fdfaf2');
  b.tri([0.1, 0.24, -0.3], [0, 0.42, -0.5], [-0.1, 0.24, -0.3], 'body:#fdfaf2');
  b.at({ y: 0.56, z: 0.22 }, () => {
    b.ball(0.18, 8, 5, `body:${T.white}`);
    b.at({ z: 0.15, y: -0.03, rx: 90 }, () => b.lathe(5, [[0.075, 0], [0.05, 0.13]], T.orange, { cap: true, sz: 0.5 }));
    for (const s of [1, -1]) b.at({ x: 0.09 * s, y: 0.05, z: 0.15, ry: 28 * s, rx: 80 }, () => b.cyl(0.025, 0.02, 5, T.black));
  });
}, { tags: ['farm', 'water'], crease: 60 });

// ---- passenger coach (matches the pack engines: rails 0.16 high, 3.2 long, front +z) and a market stall with goods
def('train-coach', 'train', (b) => {
  const c = `body:${T.red}`;
  b.box(1.02, 0.12, 3.1, T.dark, { y: 0.3, bottom: true });
  b.box(1.16, 0.52, 3.2, c, { y: 0.42, top: null });
  b.box(1.16, 0.44, 3.2, `trim:${T.cream}`, { y: 0.94, top: null });
  b.box(1.18, 0.07, 3.22, `trim:${T.cream}`, { y: 0.62, top: null });
  const roof = [[-0.64, 0], [0.64, 0], [0.56, 0.16], [0.3, 0.27], [-0.3, 0.27], [-0.56, 0.16]];
  b.extrude(roof, 3.3, `roof:${T.slate}`, { y: 1.38, back: true, open: [0] });
  for (const s of [1, -1]) {
    b.at({ x: 0.58 * s, ry: 90 * s }, () => { for (let i = 0; i < 6; i++) b.panel(0.36, 0.3, `glass:${'#a9e2fb'}`, { x: -1.2 + i * 0.48, y: 1.0, z: 0.012 }); });
    b.at({ z: 1.6 * s, ry: s > 0 ? 0 : 180 }, () => { b.panel(0.42, 0.8, `${c}@0.8`, { y: 0.44, z: 0.012 }); b.panel(0.3, 0.3, `glass:${'#a9e2fb'}`, { y: 0.9, z: 0.02 }); });
    for (const z of [-1.15, -0.65, 0.65, 1.15]) b.at({ x: 0.42 * s, y: 0.17, z, rz: -90 * s }, () => b.lathe(8, [[0.17, 0], [0.17, 0.1]], T.black, { cap: T.steel }));
  }
}, { variants: 'car', crease: 25 });
def('stall-fruit', 'stall', (b) => {
  // 과일 가게: striped awning over stepped crates
  for (const x of [-1.05, 1.05]) for (const z of [-0.55, 0.55]) b.box(0.07, z < 0 ? 1.85 : 1.55, 0.07, T.white, { x, z, top: null });
  for (let i = 0; i < 7; i++) {
    const [x0, x1] = [-1.2 + (i * 2.4) / 7, -1.2 + ((i + 1) * 2.4) / 7];
    const k = i % 2 ? T.white : `awning:${T.leaf}`;
    b.quad([x0, 1.5, 0.85], [x1, 1.5, 0.85], [x1, 1.92, -0.62], [x0, 1.92, -0.62], k);
    b.quad([x0, 1.34, 0.86], [x1, 1.34, 0.86], [x1, 1.5, 0.85], [x0, 1.5, 0.85], k);
  }
  b.quad([1.2, 1.4, -0.63], [-1.2, 1.4, -0.63], [-1.2, 1.92, -0.63], [1.2, 1.92, -0.63], `awning:${T.leaf}`);
  const fruit = [[T.red, T.orange, T.yellow], ['#7b4fc4', T.lime, '#ff9aa9']];
  for (let r = 0; r < 2; r++) for (let c = 0; c < 3; c++) b.at({ x: -0.7 + c * 0.7, y: 0.36 + r * 0.3, z: 0.5 - r * 0.55, rx: 14 }, () => {
    b.box(0.64, 0.22, 0.5, T.tan, { top: T.brown });
    for (const [x, z] of [[-0.18, 0.11], [0.04, 0.12], [0.22, 0.02], [-0.08, -0.1]]) b.lathe(5, [[0.12, 0], [0.11, 0.1], [0, 0.17]], fruit[r][c], { x, y: 0.2, z });
  });
  b.box(2.14, 0.4, 0.5, T.brown, { z: 0.45, top: null });
  b.box(2.14, 0.66, 0.5, T.brown, { z: -0.1, top: null });
}, { tags: ['market', 'food'], variants: 'awning' });
def('crop-corn', 'farm', (b) => {
  b.lathe(4, [[0.045, 0], [0.03, 1.15]], `leaf:${T.leaf}@0.9`);
  for (const [y, a, l] of [[0.25, 20, 0.42], [0.42, 150, 0.45], [0.58, 270, 0.42], [0.74, 70, 0.36], [0.9, 210, 0.3]]) b.at({ y, ry: a }, () => { b.leaf([-0.05, 0, 0], [0.05, 0, 0], [0, 0.18, l * 0.6], `leaf:${T.leaf}`); b.leaf([-0.04, 0.1, l * 0.34], [0, 0.0, l], [0.04, 0.1, l * 0.34], `leaf:${T.leaf}@1.08`); });
  for (const [y, a] of [[0.5, 60], [0.72, 240]]) b.at({ y, ry: a, x: Math.sin(a * D) * 0.05, z: Math.cos(a * D) * 0.05, rx: 22 }, () => b.lathe(5, [[0.05, 0], [0.07, 0.1], [0, 0.32]], T.yellow));
  b.lathe(4, [[0.03, 1.12], [0.06, 1.22], [0, 1.4]], T.sand);
}, { tags: ['crop'], crease: 30 });
def('food-onigiri', 'food', (b) => {
  const pts = [[-0.3, 0], [0.3, 0], [0.42, 0.1], [0.42, 0.24], [0.12, 0.76], [-0.12, 0.76], [-0.42, 0.24], [-0.42, 0.1]];
  b.extrude(pts, 0.34, T.white, { back: true });
  b.extrude([[-0.17, -0.01], [0.17, -0.01], [0.17, 0.32], [-0.17, 0.32]], 0.37, T.black, { back: true });
}, { tags: ['ramen'], crease: 50 });
def('coin', 'prize', (b) => {
  b.at({ y: 0.32, rx: 90 }, () => {
    b.lathe(14, [[0.24, -0.035], [0.26, -0.06], [0.32, -0.05], [0.32, 0.05], [0.26, 0.06], [0.24, 0.035]], `gold:${T.gold}`);
    for (const s of [1, -1]) b.at({ rz: s > 0 ? 0 : 180 }, () => {
      b.lathe(14, [[0.245, 0.035], [0, 0.035]], `gold:${T.gold}@0.84`);
      b.at({ y: 0.035 }, () => b.lathe(10, [[0.13, 0], [0, 0.03]], `gold:${T.gold}@1.12`, { mod: (i) => (i % 2 ? 0.5 : 1.15) }));
    });
  });
}, { tags: ['gold'], crease: 24 });
def('campfire', 'forest', (b) => {
  for (let i = 0; i < 7; i++) b.at({ ry: (i * 360) / 7 }, () => b.ball(0.11, 5, 3, T.stone, { y: 0.05, z: 0.38 }));
  for (const a of [20, 80, 140]) b.at({ ry: a, y: 0.1, rx: 90 }, () => b.lathe(5, [[0.055, -0.27], [0.055, 0.27]], T.brown, { cap: T.tan }));
  b.lathe(6, [[0.12, 0.12], [0.18, 0.24], [0.07, 0.48], [0, 0.66]], T.orange, { mod: (i, k) => (i % 2 ? 0.82 : 1.1) });
  b.lathe(5, [[0.1, 0.2], [0.13, 0.27], [0, 0.5]], T.yellow, { z: 0.09, x: 0.03 });
}, { tags: ['camp'], crease: 40 });

// ---- 🐹 world
const NOREN = (b, w, h, n, col, z, y) => {
  // shop curtain: n split cloths hanging from a rod
  for (let i = 0; i < n; i++) b.at({ x: -w / 2 + (w * (i + 0.5)) / n, y, z }, () => b.extrude([[-w / n / 2 + 0.015, -h], [w / n / 2 - 0.015, -h + 0.03], [w / n / 2 - 0.015, 0], [-w / n / 2 + 0.015, 0]], 0.03, col));
  b.box(w + 0.16, 0.05, 0.05, T.brown, { y, z });
};
const lantern = (b, x, y, z, col = T.red) => b.lathe(8, [[0.09, 0], [0.17, 0.1], [0.17, 0.26], [0.09, 0.36]], `accent:${col}`, { x, y, z, cap: T.black });
def('ramen-shop', 'shop', (b) => {
  // 라멘 「郎」: yellow sign board, red noren, giant bowl on the roof, counter stools
  const wood = `wall:${'#b8713f'}`;
  b.box(2.9, 1.7, 2, wood, { top: null });
  for (const x of [-1.45, 0, 1.45]) b.box(0.12, 1.7, 0.12, T.bark, { x, z: 1.0, top: null });
  b.gable(3.0, 0.62, 2.1, `roof:${'#4f5d80'}`, { y: 1.7, over: 0.24, gable: wood });
  b.panel(2.6, 1.0, '#5b3b2c', { y: 0.55, z: 1.01 });
  b.panel(2.6, 0.5, '#ffe2a0', { y: 0.78, z: 1.02 });
  b.box(2.7, 0.62, 0.22, '#d99a5e', { z: 1.12, top: '#f0c896' });
  NOREN(b, 2.5, 0.42, 5, `awning:${T.red}`, 1.24, 1.62);
  b.box(2.3, 0.62, 0.12, '#ffcf2e', { y: 1.74, z: 1.36, bottom: true });
  b.panel(2.14, 0.48, `sign:${'#ffdf55'}`, { y: 1.81, z: 1.425 });
  for (const x of [-0.9, -0.3, 0.3, 0.9]) b.cyl(0.13, 0.4, 7, `accent:${T.red}`, { x, z: 1.55, r1: 0.15 });
  b.at({ y: 2.32 }, () => { // the bowl
    b.lathe(10, [[0.34, 0], [0.42, 0.06], [0.72, 0.42], [0.76, 0.5]], T.white);
    b.lathe(10, [[0.735, 0.4], [0.775, 0.5], [0.68, 0.5], [0.6, 0.44]], `awning:${T.red}`, { cap: '#ffcf70' });
    b.at({ x: -0.18, y: 0.45, z: 0.18 }, () => b.ball(0.2, 8, 4, T.white, { half: true, sy: 0.6 }));
    b.lathe(6, [[0.09, 0], [0, 0.03]], T.orange, { x: -0.18, y: 0.57, z: 0.18 });
    b.at({ x: 0.22, y: 0.42, z: -0.05, rz: -12 }, () => b.box(0.32, 0.34, 0.04, '#2f6b3f', { back: true }));
    for (const s of [0, 1]) b.at({ x: 0.1, y: 0.5, z: 0.32, ry: 60 + s * 8, rx: -14 }, () => b.box(0.04, 0.04, 1.3, T.brown, { z: -0.1 }));
  });
  for (const s of [1, -1]) lantern(b, 1.55 * s, 1.08, 1.3);
}, { world: 'chiikawa', tags: ['food', 'ramen'], eras: ['young', 'middle_age', 'high'], variants: 'awning', sign: sign(0, 2.05, 1.425, 2.14, 0.48) });
def('armor-workshop', 'shop', (b) => {
  // 갑옷씨 공방: stone and timber, forge chimney, hammer sign, shield and helmet by the door
  const stone = `wall:${'#d8cdbb'}`;
  b.box(2.8, 1.5, 2.1, stone, { top: null });
  for (const x of [-1.4, -0.5, 0.6, 1.4]) b.box(0.13, 1.5, 0.13, T.brown, { x, z: 1.05, top: null });
  b.box(2.9, 0.13, 0.13, T.brown, { y: 1.4, z: 1.05 });
  b.gable(2.8, 1.0, 2.1, `roof:${'#d65a3c'}`, { y: 1.5, over: 0.24, gable: '#efe3cd' });
  b.extrude([[-0.38, 0], [0.38, 0], [0.38, 0.72], [0.2, 1.0], [-0.2, 1.0], [-0.38, 0.72]], 0.05, T.bark, { x: 0.04, z: 1.07 });
  b.panel(0.5, 0.5, `glass:${'#ffd27a'}`, { x: 1.0, y: 0.6, z: 1.065 });
  b.box(0.62, 0.06, 0.08, T.brown, { x: 1.0, y: 0.54, z: 1.08 });
  b.box(0.62, 2.9, 0.62, '#b9b2aa', { x: -1.0, z: -0.62, taper: [0.8, 0.8] });
  b.box(0.62, 0.14, 0.62, T.slate, { x: -1.0, y: 2.86, z: -0.62, top: '#ff9a3c' });
  // hammer sign on a bracket
  b.at({ y: 2.05, z: 1.4 }, () => {
    b.box(1.5, 0.62, 0.1, T.brown, { y: -0.31, bottom: true });
    b.panel(0.92, 0.46, `sign:${T.cream}`, { x: 0.22, y: -0.23, z: 0.055 });
    b.at({ x: -0.5, y: -0.05, z: 0.12, rz: 28 }, () => { b.box(0.09, 0.62, 0.09, '#d99a5e', { y: -0.36, bottom: true }); b.box(0.42, 0.24, 0.22, `accent:${T.slate}`, { y: 0.16, bottom: true }); });
  });
  // anvil, shield, armour helmet
  b.at({ x: -0.98, z: 1.45 }, () => { b.box(0.3, 0.2, 0.26, T.bark); b.box(0.22, 0.12, 0.18, T.dark, { y: 0.2, top: null }); b.box(0.56, 0.14, 0.24, `accent:${T.slate}`, { y: 0.32 }); });
  b.at({ x: 1.25, z: 1.35, rx: -14 }, () => b.extrude([[0, 0], [0.26, 0.24], [0.26, 0.62], [-0.26, 0.62], [-0.26, 0.24]], 0.07, T.sky, { back: false }));
  b.at({ x: 0.62, z: 1.5 }, () => { b.box(0.34, 0.26, 0.3, T.tan); b.ball(0.2, 8, 3, `accent:${T.slate}`, { y: 0.26, half: true, sy: 1.1 }); b.box(0.05, 0.1, 0.34, T.red, { y: 0.44 }); });
}, { world: 'chiikawa', tags: ['workshop'], eras: ['young', 'middle_age'], variants: 'cottage', sign: sign(0.22, 2.05, 1.455, 0.92, 0.46) });
def('sento', 'landmark', (b) => {
  // 목욕탕: tiled hall, curved entrance gable, blue noren, tall chimney
  b.box(3.6, 1.55, 2.2, `wall:${T.cream}`, { top: null });
  for (const x of [-1.8, -0.9, 0.9, 1.8]) b.box(0.12, 1.55, 0.12, T.brown, { x, z: 1.1, top: null });
  for (const s of [-1, 1]) b.windows(2, 1, { x: 1.35 * s, w: 0.28, h: 0.5, dx: 0.36, dy: 1, y: 0.7, z: 1.115, col: `glass:${T.glass}`, frame: T.brown });
  b.giwa(4.4, 3.1, 1.05, { y: 1.62, ridge: 2.6, col: `roof:${'#4e7fae'}`, nx: 6, hips: false, lift: 0.2 });
  b.box(1.5, 1.25, 0.7, `wall:${T.white}`, { z: 1.4, top: null, back: false });
  const arc = Array.from({ length: 9 }, (_, i) => { const u = -1 + i / 4; return [u * 1.05, 0.52 * Math.cos((u * Math.PI) / 2) ** 1.5]; });
  for (let i = 0; i < 8; i++) {
    const [p, q] = [arc[i], arc[i + 1]];
    b.quad([p[0], 1.36 + p[1], 1.98], [q[0], 1.36 + q[1], 1.98], [q[0], 1.36 + q[1], 0.7], [p[0], 1.36 + p[1], 0.7], `roof:${'#4e7fae'}@${i % 2 ? 0.92 : 1.05}`);
    b.quad([p[0], 1.26 + p[1], 1.98], [q[0], 1.26 + q[1], 1.98], [q[0], 1.36 + q[1], 1.98], [p[0], 1.36 + p[1], 1.98], T.white);
    if (i > 0 && i < 7) b.quad([p[0], 1.2, 1.76], [q[0], 1.2, 1.76], [q[0], 1.3 + q[1], 1.76], [p[0], 1.3 + p[1], 1.76], '#e9c98f');
  }
  b.panel(1.2, 1.1, T.dark, { z: 1.76 });
  NOREN(b, 1.24, 0.5, 4, `awning:${T.blue}`, 1.82, 1.16);
  b.panel(0.62, 0.3, `sign:${T.white}`, { y: 1.36, z: 1.78 });
  b.lathe(10, [[0.34, 0], [0.24, 4.9]], '#e8e2d6', { x: 1.25, z: -1.3 });
  for (const y of [3.7, 4.5]) b.lathe(10, [[0.275 - (y - 3.7) * 0.02, y], [0.268 - (y - 3.7) * 0.02, y + 0.3]], `accent:${T.red}`, { x: 1.25, z: -1.3 });
  b.lathe(10, [[0.27, 4.88], [0.27, 5.0]], T.slate, { x: 1.25, z: -1.3, cap: T.black });
  for (const [x, y, z, r] of [[1.28, 5.25, -1.3, 0.2], [1.42, 5.55, -1.34, 0.27], [1.62, 5.92, -1.38, 0.34]]) b.ball(r, 6, 4, `smoke:#ffffff`, { x, y, z });
}, { world: 'chiikawa', tags: ['bath'], eras: ['senior', 'middle_age', 'elem'], crease: 30, sign: sign(0, 1.51, 1.78, 0.62, 0.3), chimney: [1.25, 5.0, -1.3] });
def('kuji-stall', 'stall', (b) => {
  // 쿠지 가게: striped roof, prize shelves, ticket box, tall banner
  const c = `awning:${T.pink}`;
  b.box(2.3, 0.7, 0.6, `body:${'#ffd34d'}`, { z: 0.42, top: T.cream });
  b.panel(1.9, 0.36, `sign:${T.white}`, { y: 0.18, z: 0.73 });
  b.quad([-1.15, 0, -0.6], [1.15, 0, -0.6], [1.15, 1.75, -0.6], [-1.15, 1.75, -0.6], '#fff2f7');
  b.quad([1.15, 0, -0.62], [-1.15, 0, -0.62], [-1.15, 1.75, -0.62], [1.15, 1.75, -0.62], '#f5a9c6');
  for (const x of [-1.12, 1.12]) for (const z of [-0.58, 0.66]) b.box(0.08, 1.78, 0.08, T.white, { x, z, top: null });
  for (let i = 0; i < 8; i++) {
    const [x0, x1] = [-1.36 + i * 0.34, -1.02 + i * 0.34];
    const k = i % 2 ? T.white : c;
    b.quad([x0, 1.62, 1.12], [x1, 1.62, 1.12], [x1, 2.16, -0.1], [x0, 2.16, -0.1], k);
    b.quad([x1, 1.74, -0.8], [x0, 1.74, -0.8], [x0, 2.16, -0.1], [x1, 2.16, -0.1], k);
    b.at({ x: (x0 + x1) / 2, y: 1.44, z: 1.12 }, () => b.extrude([[-0.17, 0.08], [0, 0], [0.17, 0.08], [0.17, 0.2], [-0.17, 0.2]], 0.02, k));
  }
  const prizes = [T.sky, T.yellow, T.leaf, T.purple, T.orange];
  for (const [y, z, n] of [[0.65, 0.3, 4], [0.92, -0.42, 5]]) {
    if (z < 0) b.box(2.1, 0.05, 0.3, T.tan, { y, z });
    for (let i = 0; i < n; i++) {
      const o = { x: -0.86 + i * (z < 0 ? 0.42 : 0.33), y: y + 0.05, z };
      if (i % 2) b.box(0.24, 0.24, 0.22, prizes[i], o);
      else { b.ball(0.13, 6, 4, prizes[(i + 2) % 5], { ...o, y: o.y + 0.13 }); for (const s of [1, -1]) b.ball(0.05, 4, 3, prizes[(i + 2) % 5], { x: o.x + 0.09 * s, y: o.y + 0.26, z: o.z }); }
    }
  }
  b.at({ x: 0.72, y: 0.7, z: 0.42 }, () => { b.box(0.42, 0.34, 0.34, T.red); b.at({ y: 0.345, rx: 0 }, () => b.lathe(8, [[0.11, 0], [0, 0.002]], T.black)); });
  b.lathe(4, [[0.03, 0], [0.03, 2.3]], T.steel, { x: -1.42, z: 0.95 });
  b.box(0.36, 1.3, 0.03, c, { x: -1.22, y: 0.9, z: 0.95 });
}, { world: 'chiikawa', tags: ['fair', 'market'], eras: ['baby', 'elem', 'middle', 'high', 'young', 'middle_age', 'senior'], variants: 'awning', sign: sign(0, 0.36, 0.73, 1.9, 0.36) });
def('weed-field', 'farm', (b) => {
  // 풀뽑기 밭 2.4 × 2.4: weeds everywhere, some pulled out, basket and stool
  b.box(2.4, 0.07, 2.4, '#b98350', { top: '#c98f5a' });
  for (let r = 0; r < 4; r++) b.box(2.2, 0.06, 0.34, '#b57845', { y: 0.07, z: -0.82 + r * 0.55, taper: [0.98, 0.5] });
  for (let i = 0; i < 17; i++) {
    const [x, z] = [-0.95 + (i % 6) * 0.38 + ((i * 7) % 3) * 0.05, -0.85 + Math.floor(i / 6) * 0.62 + ((i * 5) % 4) * 0.06];
    const h = 0.24 + ((i * 3) % 4) * 0.06;
    b.at({ x, y: 0.09, z, ry: i * 47 }, () => { for (const a of [0, 120, 240]) b.at({ ry: a }, () => b.leaf([-0.07, 0, 0.02], [0.07, 0, 0.02], [0.02, h, 0.19], `leaf:${i % 3 ? T.leaf : T.deepLeaf}`)); });
  }
  b.at({ x: 0.82, y: 0.08, z: 0.82 }, () => { b.lathe(8, [[0.2, 0], [0.27, 0.3]], '#d9a560', { cap: false }); b.lathe(8, [[0.27, 0.3], [0.2, 0.26], [0, 0.26]].slice(0, 2), '#c18c48'); b.lathe(7, [[0.24, 0.24], [0.2, 0.42], [0, 0.5]], T.leaf, { mod: (i) => (i % 2 ? 1 : 0.8) }); });
  for (const x of [-1.2, 1.2]) for (const z of [-1.2, 1.2]) b.box(0.08, 0.42, 0.08, T.tan, { x, z });
  for (const z of [-1.2]) b.box(2.4, 0.06, 0.04, T.tan, { y: 0.28, z, bottom: true });
  b.at({ x: -0.95, z: 1.0 }, () => { b.box(0.06, 0.7, 0.06, T.brown, { y: 0 }); b.box(0.62, 0.36, 0.05, T.tan, { y: 0.5, z: 0.04 }); b.panel(0.52, 0.27, `sign:${T.cream}`, { y: 0.545, z: 0.068 }); });
}, { world: 'chiikawa', tags: ['field', 'weed'], eras: ['middle', 'high', 'young', 'middle_age'], crease: 20, sign: sign(-0.95, 0.68, 1.07, 0.52, 0.27) });
def('mushroom-house', 'house', (b) => {
  b.lathe(10, [[1.05, 0], [0.92, 0.5], [0.82, 1.3]], `wall:${T.cream}`);
  b.lathe(12, [[0.7, 1.22], [1.5, 1.12], [1.62, 1.32], [1.4, 1.8], [0.85, 2.3], [0, 2.5]], `roof:${T.red}`);
  for (const [a, k, r] of [[10, 0.3, 0.24], [75, 0.5, 0.2], [140, 0.25, 0.26], [205, 0.52, 0.2], [265, 0.28, 0.24], [325, 0.55, 0.19], [40, 0.88, 0.22]]) {
    // dots lie on the cap (surface point + normal of the profile)
    const R = 1.5 - k * k * 1.15;
    const y = 1.5 + k * 0.92;
    b.at({ x: Math.sin(a * D) * R, y, z: Math.cos(a * D) * R, ry: a }, () => b.at({ rx: 78 - k * 62 }, () => b.lathe(7, [[r, -0.02], [r * 0.8, 0.05]], T.white, { cap: true })));
  }
  b.extrude([[-0.28, 0], [0.28, 0], [0.28, 0.55], [0.14, 0.78], [-0.14, 0.78], [-0.28, 0.55]], 0.14, T.brown, { z: 1.01 });
  b.lathe(6, [[0.035, 0], [0, 0.04]], T.gold, { x: 0.17, y: 0.38, z: 1.1 });
  for (const a of [58, -58]) b.at({ ry: a, y: 0.78 }, () => { b.at({ z: 0.85, rx: 84 }, () => { b.cyl(0.24, 0.05, 8, T.white); }); b.at({ z: 0.885, rx: 84 }, () => b.cyl(0.17, 0.03, 8, `glass:${T.glass}`)); });
  b.at({ x: 0.62, y: 1.9, z: -0.45 }, () => { b.box(0.28, 0.75, 0.28, '#c9714e'); b.box(0.36, 0.1, 0.36, T.cream, { y: 0.72 }); });
}, { world: 'chiikawa', tags: ['cottage'], eras: ['baby', 'elem', 'senior'], variants: 'cottage', crease: 45 });
def('cottage-round', 'house', (b) => {
  // little round-roofed home of the 🐹 heroes
  b.box(2.3, 1.15, 1.9, `wall:${T.white}`, { top: null });
  const n = 8;
  const p = (i, k = 1) => [Math.cos((i / n) * Math.PI) * 1.36 * k, 1.1 + Math.sin((i / n) * Math.PI) * 1.12 * k];
  for (let i = 0; i < n; i++) {
    b.quad([...p(i), 1.15], [...p(i), -1.15], [...p(i + 1), -1.15], [...p(i + 1), 1.15], `roof:${T.sky}@${i % 2 ? 0.95 : 1.05}`);
    for (const s of [1, -1]) {
      const [u, v] = s > 0 ? [i, i + 1] : [i + 1, i];
      b.quad([...p(u, 0.92), 1.15 * s], [...p(u), 1.15 * s], [...p(v), 1.15 * s], [...p(v, 0.92), 1.15 * s], `roof:${T.sky}@0.8`);
      b.tri([0, 1.1, 0.96 * s], [...p(u, 0.94), 0.96 * s], [...p(v, 0.94), 0.96 * s], `wall:${T.white}`);
    }
  }
  b.extrude([[-0.27, 0], [0.27, 0], [0.27, 0.6], [0.13, 0.82], [-0.13, 0.82], [-0.27, 0.6]], 0.05, T.brown, { x: -0.45, z: 0.97 });
  b.panel(0.56, 0.5, T.brown, { x: 0.55, y: 0.45, z: 0.955 });
  for (const s of [1, -1]) b.panel(0.21, 0.4, `glass:${T.glass}`, { x: 0.55 + 0.125 * s, y: 0.5, z: 0.97 });
  b.at({ y: 1.55, z: 0.965 }, () => { b.at({ rx: 90 }, () => b.cyl(0.24, 0.03, 8, T.brown)); b.at({ z: 0.02, rx: 90 }, () => b.cyl(0.17, 0.03, 8, `glass:${T.glass}`)); });
  b.box(0.66, 0.16, 0.2, T.tan, { x: 0.55, y: 0.27, z: 1.05 });
  for (const [x, c] of [[0.35, T.pink], [0.55, T.yellow], [0.75, T.pink]]) b.lathe(5, [[0.09, 0], [0, 0.14]], c, { x, y: 0.43, z: 1.06 });
  b.at({ x: 0.72, y: 1.7, z: -0.5 }, () => { b.box(0.28, 0.8, 0.28, '#c9714e'); b.box(0.36, 0.1, 0.36, T.cream, { y: 0.78 }); });
}, { world: 'chiikawa', tags: ['cottage'], eras: ['baby', 'elem', 'middle', 'high', 'young', 'middle_age', 'senior'], variants: 'cottage', crease: 40 });
const eyes = (b, y, z, gap = 0.2, r = 0.09) => { for (const s of [1, -1]) b.at({ x: gap * s, y, z, rx: 90 }, () => { b.cyl(r, 0.03, 7, '#ffe75a'); b.at({ y: 0.03 }, () => b.cyl(r * 0.45, 0.02, 5, T.black)); }); };
def('chimera-cave', 'landmark', (b) => {
  // 토벌 숲의 굴: dark mouth, glowing eyes, bones and warning sign
  const c = `rock:${'#9a94a3'}`;
  b.lathe(9, [[2.0, 0], [1.85, 0.8], [1.3, 1.7], [0.55, 2.2], [0, 2.3]], c, { sz: 0.8, mod: (i, k) => 1 + (((i * 5 + k * 7) % 4) - 1.5) * 0.06 });
  b.lathe(6, [[0.7, 1.9], [0.45, 2.2], [0, 2.4]], `leaf:${T.deepLeaf}`, { x: -0.1, z: -0.1 });
  const arch = [[-0.85, 0], [0.85, 0], [0.92, 0.65], [0.6, 1.2], [0, 1.42], [-0.6, 1.2], [-0.92, 0.65]];
  b.extrude(arch.map(([x, y]) => [x * 1.22, y * 1.15]), 0.7, `${c}@0.86`, { z: 1.38 });
  b.panel(0, 0, T.black);
  b.extrude(arch, 0.02, '#33293f', { z: 1.75 });
  for (const x of [-0.55, -0.2, 0.18, 0.52]) b.tri([x - 0.13, 1.18 - Math.abs(x) * 0.42, 1.78], [x, 0.9 - Math.abs(x) * 0.3, 1.8], [x + 0.13, 1.18 - Math.abs(x) * 0.42, 1.78], T.white);
  eyes(b, 0.62, 1.77, 0.26, 0.13);
  for (const [x, z, r] of [[-1.45, 1.3, 0.34], [1.5, 1.2, 0.4], [1.85, 0.7, 0.28]]) b.lathe(6, [[r, 0], [r * 0.9, r * 0.6], [0, r]], `${c}@1.05`, { x, z, turn: x * 50 });
  b.at({ x: -1.15, z: 1.85, ry: 12 }, () => { b.box(0.08, 0.8, 0.08, T.brown); b.box(0.72, 0.42, 0.06, `accent:${T.yellow}`, { y: 0.55, z: 0.05 }); b.panel(0.6, 0.31, `sign:${'#fff3b8'}`, { y: 0.605, z: 0.085 }); });
  b.at({ x: 0.95, y: 0.08, z: 1.95, ry: 35 }, () => { b.box(0.5, 0.08, 0.09, T.white, { bottom: true }); for (const s of [1, -1]) for (const q of [0.05, -0.05]) b.ball(0.07, 5, 3, T.white, { x: 0.26 * s, y: 0.04, z: q }); });
}, { world: 'chiikawa', tags: ['hunt', 'forest'], eras: ['young', 'middle_age'], crease: 25, sign: sign(-1.13, 0.76, 1.94, 0.6, 0.31, 12) });
def('chimera-bush', 'bush', (b) => {
  b.lathe(9, [[0.8, 0], [0.95, 0.35], [0.72, 0.8], [0, 1.02]], `leaf:${T.deepLeaf}`, { mod: (i) => (i % 2 ? 1 : 0.86), sz: 0.85 });
  for (const s of [1, -1]) b.lathe(5, [[0.1, 0.8], [0.06, 1.05], [0, 1.3]], '#8e6bd0', { x: 0.32 * s });
  b.at({ y: 0.52, z: 0.6, rx: -14 }, () => { b.at({ rx: 90 }, () => b.cyl(0.36, 0.09, 8, '#33293f')); eyes(b, 0.02, 0.1, 0.14, 0.09); });
}, { world: 'chiikawa', tags: ['hunt', 'forest'], eras: ['young', 'middle_age', 'middle'], crease: 45 });
def('sasumata-rack', 'street', (b) => {
  // 토벌 weapon stand
  for (const x of [-0.5, 0.5]) b.box(0.08, 0.9, 0.08, T.brown, { x });
  b.box(1.2, 0.08, 0.1, T.brown, { y: 0.68, bottom: true });
  for (const x of [-0.36, 0, 0.36]) b.at({ x, z: 0.08, rx: -8 }, () => {
    b.lathe(4, [[0.03, 0], [0.03, 1.35]], T.tan);
    b.tube([[-0.13, 1.68, 0], [-0.12, 1.45, 0], [0, 1.35, 0], [0.12, 1.45, 0], [0.13, 1.68, 0]], 0.03, 4, `body:${T.sky}`);
  });
}, { world: 'chiikawa', tags: ['hunt'], eras: ['young', 'middle_age'], crease: 40 });


// ---------------------------------------------------------------- seasons
/**
 * Which trees an era grows and in which colours: `SEASONS[eraId]` = {trees: [{id, tint?, snow?, w (weight)}], bush, flower,
 * grass (ground colour), snow (0..1 for kitGeometry)}. Tints are [bottom, top] gradients of the leaf slot.
 */
export const SEASONS = {
  baby: { trees: [{ id: 'tree-round', tint: ['#ff86b8', '#ffbcd9'], w: 4 }, { id: 'tree-fluffy', tint: ['#ff9cc6', '#ffd0e4'], w: 3 }, { id: 'tree-round', w: 2 }, { id: 'tree-pine', w: 1 }], bush: ['#8ad957', '#a9e86a'], flowers: [T.pink, T.white, T.yellow], grass: '#a5dc5e', snow: 0 },
  elem: { trees: [{ id: 'tree-round', w: 3 }, { id: 'tree-fluffy', tint: ['#6fcf46', '#b4ea62'], w: 2 }, { id: 'tree-apple', w: 1 }, { id: 'tree-pine', w: 2 }], bush: ['#62c648', '#8edc55'], flowers: [T.yellow, T.red, T.white], grass: '#97d653', snow: 0 },
  middle: { trees: [{ id: 'palm', w: 4 }, { id: 'palm-bend', w: 2 }, { id: 'tree-round', tint: ['#35b765', '#6fdc7a'], w: 2 }, { id: 'tree-poplar', w: 1 }], bush: ['#3fbf6a', '#7fe08a'], flowers: [T.orange, T.pink, T.yellow], grass: '#8ed85c', snow: 0 },
  high: { trees: [{ id: 'tree-round', tint: ['#f0672e', '#ffc23a'], w: 3 }, { id: 'tree-pine', tint: ['#e2476b', '#ffa03a'], w: 3 }, { id: 'tree-fluffy', tint: ['#e8503a', '#ff9a3f'], w: 2 }, { id: 'tree-round', tint: ['#f5b81f', '#ffe35c'], w: 2 }], bush: ['#e0793a', '#ffc04a'], flowers: [T.purple, T.pink, T.white], grass: '#b9d255', snow: 0 },
  young: { trees: [{ id: 'tree-round', w: 3 }, { id: 'topiary', w: 1 }, { id: 'tree-poplar', w: 2 }, { id: 'tree-fluffy', w: 2 }], bush: ['#58c246', '#8edc55'], flowers: [T.red, T.yellow, T.sky], grass: '#93d653', snow: 0 },
  middle_age: { trees: [{ id: 'tree-round', tint: ['#f3a81c', '#ffe25a'], w: 4 }, { id: 'tree-poplar', tint: ['#eda41c', '#ffdc52'], w: 2 }, { id: 'tree-pine', w: 1 }, { id: 'tree-fluffy', tint: ['#d9862c', '#ffc64a'], w: 2 }], bush: ['#a9c23c', '#d8dc55'], flowers: [T.orange, T.yellow, T.red], grass: '#b2d556', snow: 0 },
  senior: { trees: [{ id: 'tree-pine', tint: ['#3f9f78', '#f4faff'], snow: 0.5, w: 5 }, { id: 'tree-pine-tall', tint: ['#3f9f78', '#f4faff'], snow: 0.5, w: 2 }, { id: 'tree-bare', snow: 0.9, w: 2 }, { id: 'tree-round', tint: ['#a8cfe0', '#ffffff'], w: 1 }], bush: ['#8fc3b0', '#ffffff'], flowers: [T.white, T.red], grass: '#eef6fb', snow: 0.74 },
};

// ---------------------------------------------------------------- colour variants
/** Colour sets for `kitGeometry(id, {variant: n})`; n = 0 is the model as built, others wrap around. Used by pack models too. */
export const VARIANTS = {
  house: [{}, { roof: T.blue, wall: T.white, trim: T.white }, { roof: T.deepLeaf, wall: T.cream, trim: T.brown }, { roof: T.orange, wall: T.white, trim: T.tan }, { roof: T.navy, wall: '#ffe08a', trim: T.white }, { roof: T.teal, wall: T.white, trim: T.tan }, { roof: '#b9543a', wall: '#ffd9c4', trim: T.white }, { roof: T.purple, wall: '#f3e6ff', trim: T.white }, { roof: T.sky, wall: T.cream, trim: T.white }, { roof: T.pink, wall: T.white, trim: '#ffd0e2' }],
  cottage: [{}, { roof: T.sky, wall: T.cream }, { roof: T.pink, wall: T.white }, { roof: '#5cc46a', wall: T.cream }, { roof: T.yellow, wall: T.white }, { roof: T.purple, wall: '#fbeeff' }, { roof: T.orange, wall: T.cream }],
  tower: [{}, { wall: '#bfe6fb', trim: T.white, glass: T.sky, base: T.navy }, { wall: T.orange, trim: T.cream, glass: '#a8e0fa', base: T.brown }, { wall: '#ffd76a', trim: T.white, glass: T.sky, base: T.slate }, { wall: '#7fd8c9', trim: T.white, glass: '#bdeefb', base: T.teal }, { wall: '#f08a7c', trim: T.cream, glass: '#a8e0fa', base: '#8d4a45' }],
  office: [{}, { wall: T.orange, trim: T.cream, base: T.brown, accent: T.blue }, { wall: '#9fd4f5', trim: T.white, base: T.blue, accent: T.yellow }, { wall: '#ffd76a', trim: T.white, base: T.orange, accent: T.red }, { wall: '#f6b8a4', trim: T.cream, base: '#b5524a', accent: T.teal }, { wall: '#b9e3a4', trim: T.white, base: T.deepLeaf, accent: T.orange }],
  shop: [{}, { wall: '#ffd76a', base: T.cream, awning: T.blue, accent: T.blue, trim: T.white }, { wall: '#9adfd3', base: T.white, awning: T.orange, accent: T.orange, trim: T.white }, { wall: '#ffb3c8', base: T.cream, awning: T.pink, accent: '#e8489a', trim: T.white }, { wall: '#c9b4f4', base: T.white, awning: T.yellow, accent: T.purple, trim: T.white }, { wall: '#ff9d6b', base: T.cream, awning: T.deepLeaf, accent: T.deepLeaf, trim: T.cream }, { wall: '#a5d8f8', base: T.white, awning: T.red, accent: T.red, trim: T.white }],
  skyline: [{}, { wall: '#ffd9a0', glass: T.deepGlass }, { wall: '#a9dcf7', glass: T.blue }, { wall: '#f7a98f', glass: '#8fdcf7' }, { wall: '#b8e6da', glass: T.teal }, { wall: '#d9d3ea', glass: T.navy }],
  apartment: [{}, { accent: T.orange }, { accent: T.leaf }, { accent: T.pink, wall: '#fff3ea' }, { accent: T.navy, wall: T.cream }, { accent: T.yellow }],
  warehouse: [{}, { wall: T.sky, roof: T.white }, { wall: T.orange, roof: T.cream }, { wall: T.cream, roof: T.red }, { wall: '#7fd0c4', roof: T.white }],
  car: [{}, { body: T.sky }, { body: T.yellow }, { body: T.leaf }, { body: T.white }, { body: T.purple }, { body: T.pink }, { body: T.orange }, { body: T.blue }],
  awning: [{}, { awning: T.blue, body: T.blue }, { awning: T.yellow, body: T.yellow }, { awning: T.leaf, body: T.leaf }, { awning: T.pink, body: T.pink }, { awning: T.orange, body: T.orange }, { awning: T.purple, body: T.purple }],
  flower: [{}, { body: T.yellow }, { body: T.pink }, { body: T.purple }, { body: T.white }, { body: T.orange }, { body: T.sky }, { body: T.red }],
  hanok: [{}, { roof: '#6b7280' }, { roof: '#4f7a78', wall: T.cream }, { roof: '#7a5d56', wall: '#f7e8c8' }],
  school: [{}, { wall: T.white, trim: T.sky, accent: '#8fd0f2', roof: T.orange }, { wall: '#ffe7b0', trim: T.deepLeaf, accent: '#8ccf7a', roof: T.red }],
  store: [{}, { accent: '#ff8a2a', awning: T.red }, { accent: T.purple, awning: '#6bbf3a' }, { accent: T.teal, awning: T.yellow }],
  barn: [{}, { wall: T.white, roof: T.red }, { wall: '#b9814f', roof: T.leaf }, { wall: '#5aa2dd', roof: T.white }],
  nursery: [{}, { roof: T.leaf, accent: T.yellow }, { roof: T.sky, accent: T.orange }],
  brick: [{}, { wall: '#e9c08a', roof: T.teal }, { wall: '#c9d3df', roof: T.red }],
};
// ---------------------------------------------------------------- access
const MODELS = new Map();
/** Raw model of a procedural id (built once), null for unknown ids. */
export function landmarkModel(id) {
  if (!DEFS.has(id)) return null;
  if (!MODELS.has(id)) {
    const b = new Builder();
    DEFS.get(id).build(b);
    const pos = Float32Array.from(b.pos);
    MODELS.set(id, { id, pos, nor: creaseNormals(pos, DEFS.get(id).info.crease ?? 35), ci: Uint8Array.from(b.ci), pal: b.pal });
  }
  return MODELS.get(id);
}
/** {id, size [w, h, d], box {min, max}, tris, category, tags, world, eras, slots {name: default hex}, sign, low, …} */
export function modelInfo(model, id, category, info) {
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < model.pos.length; i++) {
    if (model.pos[i] < lo[i % 3]) lo[i % 3] = model.pos[i];
    if (model.pos[i] > hi[i % 3]) hi[i % 3] = model.pos[i];
  }
  const slots = {};
  for (const p of model.pal) if (p.slot && !(p.slot in slots)) slots[p.slot] = p.base ?? p.hex;
  const r = (x) => Math.round(x * 1000) / 1000;
  return { id, category, tags: [], world: null, eras: null, low: null, sign: null, ...info, size: hi.map((x, k) => r(x - lo[k])), box: { min: lo.map(r), max: hi.map(r) }, tris: model.ci.length / 3, slots, variants: info.variants ? VARIANTS[info.variants].length : 1, variantSet: info.variants ?? null };
}
const INFOS = new Map();
export function landmarkInfo(id) {
  if (!DEFS.has(id)) return null;
  if (!INFOS.has(id)) {
    const { build, category, info } = DEFS.get(id);
    INFOS.set(id, Object.freeze({ ...modelInfo(landmarkModel(id), id, category, info), source: 'procedural' }));
  }
  return INFOS.get(id);
}
export const landmarkIds = () => [...DEFS.keys()];
export const landmarkGeometry = (id, opts) => {
  const m = landmarkModel(id);
  return m && modelGeometry(m, opts);
};
