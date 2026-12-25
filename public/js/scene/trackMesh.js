// Geometry of the road strip (three.js): tiles that touch each other, thin dark joints, white kerbs, raised slab sides, the bigger red STOP
// plates, driving arrows and the rainbow road. Everything is axis-aligned (layout.js), so a tile is a rectangle with at most one rounded corner.
//
//   const { slab, faces } = trackGeometry(layout, { uvOf: (tile) => [u0, v0, u1, v1] });
//   slab  = vertex colours (kerb, joints, sides, arrows, rainbow) → the shared vertex-colour material
//   faces = position / normal / uv on the tile atlas (ui/tileArt.js); the picture's "up" is the driving direction
import * as THREE from 'three';
import { LAYOUT_DEFAULTS, TILE_TOP } from './layout.js';

/** STOP plates: size in tiles, extra height over the strip. */
export const STOP_PLATE = { size: 1.3, lift: 0.09 };
/** Side of a plate: red STOP plates, the blue start, the golden goal. */
export const PLATE_SIDE = { start: '#1450b8', goal: '#d07a00', default: '#c4141f' };
const RAINBOW = ['#ff6b6b', '#ffa53c', '#ffe14d', '#6fdc6f', '#4cc3ff', '#a487ff'];

const UP = [0, 1, 0];
/** Growing list of flat-shaded triangles with vertex colours. */
export class Soup {
  constructor() {
    this.pos = [];
    this.nor = [];
    this.col = [];
    this.known = new Map(); // '#hex' → linear [r, g, b]
  }
  color(hex) {
    let k = this.known.get(hex);
    if (!k) {
      const c = new THREE.Color(hex);
      this.known.set(hex, (k = [c.r, c.g, c.b]));
    }
    return k;
  }
  tri(a, b, c, hex, n = null) {
    let [nx, ny, nz] = n ?? UP;
    if (!n) {
      const [ux, uy, uz, vx, vy, vz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2], c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      nx = uy * vz - uz * vy;
      ny = uz * vx - ux * vz;
      nz = ux * vy - uy * vx;
      const l = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
      nx /= l;
      ny /= l;
      nz /= l;
    }
    const k = this.color(hex);
    this.pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    this.nor.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
    this.col.push(k[0], k[1], k[2], k[0], k[1], k[2], k[0], k[1], k[2]);
  }
  quad(a, b, c, d, hex, n = null) {
    this.tri(a, b, c, hex, n);
    this.tri(a, c, d, hex, n);
  }
  /** Horizontal polygon [[x, z], …] (any winding) facing up. */
  flat(pts, y, hex) {
    let area = 0;
    for (let i = 0; i < pts.length; i++) {
      const [p, q] = [pts[i], pts[(i + 1) % pts.length]];
      area += p[0] * q[1] - q[0] * p[1];
    }
    const o = area > 0 ? [...pts].reverse() : pts;
    for (let i = 1; i < o.length - 1; i++) this.tri([o[0][0], y, o[0][1]], [o[i][0], y, o[i][1]], [o[i + 1][0], y, o[i + 1][1]], hex, UP);
  }
  rect(x, z, w, d, y, hex) {
    this.flat([[x - w / 2, z - d / 2], [x + w / 2, z - d / 2], [x + w / 2, z + d / 2], [x - w / 2, z + d / 2]], y, hex);
  }
  /** Vertical band around a horizontal polygon, facing outwards. */
  wall(pts, y0, y1, hex, skip = null) {
    let area = 0;
    for (let i = 0; i < pts.length; i++) {
      const [p, q] = [pts[i], pts[(i + 1) % pts.length]];
      area += p[0] * q[1] - q[0] * p[1];
    }
    const o = area > 0 ? [...pts].reverse() : pts;
    for (let i = 0; i < o.length; i++) {
      const [p, q] = [o[i], o[(i + 1) % o.length]];
      if (Math.hypot(p[0] - q[0], p[1] - q[1]) < 1e-5 || skip?.(p, q)) continue;
      this.quad([p[0], y0, p[1]], [q[0], y0, q[1]], [q[0], y1, q[1]], [p[0], y1, p[1]], hex);
    }
  }
  /** Axis-aligned box standing on y0. */
  box(x, z, w, d, y0, y1, hex, side = hex) {
    const pts = [[x - w / 2, z - d / 2], [x + w / 2, z - d / 2], [x + w / 2, z + d / 2], [x - w / 2, z + d / 2]];
    this.flat(pts, y1, hex);
    this.wall(pts, y0, y1, side);
  }
  get triangles() {
    return this.pos.length / 9;
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.computeBoundingSphere();
    return g;
  }
}

/** Outline of a cell (w × d, grown by `grow`) with the outer corner of a bend rounded by `r`: [[x, z], …] around the cell centre. */
export function cellOutline(cell, grow = 0, r = 0) {
  const hw = cell.w / 2 + grow;
  const hd = cell.d / 2 + grow;
  const pts = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]];
  if (!cell.corner || r <= 0) return pts;
  // the outer corner of a bend lies ahead of the entry and behind the exit
  const sx = Math.sign(cell.dir[0] - cell.out[0]);
  const sz = Math.sign(cell.dir[1] - cell.out[1]);
  return pts.flatMap((p) => (Math.sign(p[0]) === sx && Math.sign(p[1]) === sz ? arc(p, sx, sz, r) : [p]));
}
function arc([x, z], sx, sz, r, steps = 5) {
  const cx = x - sx * r;
  const cz = z - sz * r;
  const out = [];
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * (Math.PI / 2);
    out.push([cx + sx * Math.cos(a) * r, cz + sz * Math.sin(a) * r]);
  }
  // keep the walking order of the rectangle [-,-] [+,-] [+,+] [-,+]: the arc runs from the x side to the z side or back
  return sx * sz > 0 ? out : out.reverse();
}
/** Rounded square (all four corners). */
function roundSquare(h, r, steps = 3) {
  const out = [];
  for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) out.push(...arc([sx * h, sz * h], sx, sz, r, steps));
  return out;
}

/** Picture coordinates of a point (relative to the tile centre): up = driving direction. */
const uvAt = (cell, [px, pz], [u0, v0, u1, v1], size) => {
  const [dx, dz] = cell.type === 'start' ? cell.out : cell.dir; // the start plate is read by a piece that leaves it
  const [w, d] = size ?? [cell.w, cell.d];
  const across = dx ? d : w;
  const along = dx ? w : d;
  const u = 0.5 + (px * -dz + pz * dx) / across;
  const v = 0.5 + (px * dx + pz * dz) / along;
  return [u0 + (u1 - u0) * u, v0 + (v1 - v0) * v];
};

/**
 * @param {object} layout  layoutBoard result
 * @param {{uvOf: (tile) => [number, number, number, number], routeColors?: object, colors?: {kerb, side, joint}}} o
 * @returns {{slab: THREE.BufferGeometry, faces: THREE.BufferGeometry, triangles: number}}
 */
export function trackGeometry(layout, { uvOf, routeColors = {}, colors = {} } = {}) {
  const { kerb = '#ffffff', side = '#e7ddca', soil = '#b98a5a', joint = '#5b4334' } = colors;
  const K = LAYOUT_DEFAULTS.kerb;
  const s = new Soup();
  const pos = [];
  const nor = [];
  const uv = [];
  const face = (cell, pts, y, rect, size) => {
    const at = pts.map((p) => uvAt(cell, p, rect, size));
    let area = 0;
    for (let i = 0; i < pts.length; i++) {
      const [p, q] = [pts[i], pts[(i + 1) % pts.length]];
      area += p[0] * q[1] - q[0] * p[1];
    }
    const idx = pts.map((_, i) => (area > 0 ? pts.length - 1 - i : i));
    for (let i = 1; i < idx.length - 1; i++)
      for (const j of [idx[0], idx[i], idx[i + 1]]) {
        pos.push(cell.x + pts[j][0], y, cell.z + pts[j][1]);
        nor.push(0, 1, 0);
        uv.push(at[j][0], at[j][1]);
      }
  };
  const move = (pts, c) => pts.map(([x, z]) => [c.x + x, c.z + z]);
  const G = layout.grid;
  const usedAt = (x, z) => !!G?.used.has(`${Math.round((x - G.x0) / G.step)},${Math.round((z - G.z0) / G.step)}`);
  const slabOf = (cell, r) => {
    const o = move(cellOutline(cell, K, r + K), cell);
    s.flat(o, TILE_TOP - 0.03, kerb);
    // sides towards the next / previous tile are inside the strip
    const inner = (p, q) => {
      const [mx, mz] = [(p[0] + q[0]) / 2 - cell.x, (p[1] + q[1]) / 2 - cell.z];
      const n = Math.abs(p[0] - q[0]) < 1e-4 ? [Math.sign(mx), 0] : Math.abs(p[1] - q[1]) < 1e-4 ? [0, Math.sign(mz)] : null;
      return !!n && usedAt(cell.x + mx * Math.abs(n[0]) + n[0] * 0.5, cell.z + mz * Math.abs(n[1]) + n[1] * 0.5);
    };
    s.wall(o, TILE_TOP - 0.13, TILE_TOP - 0.03, kerb, inner);
    s.wall(o, TILE_TOP - 0.22, TILE_TOP - 0.13, side, inner);
    s.wall(o, -0.02, TILE_TOP - 0.22, soil, inner);
  };
  const R = 0.55;
  for (const t of Object.values(layout.tiles)) {
    slabOf(t, R);
    s.flat(move(cellOutline(t, 0, R), t), TILE_TOP - 0.014, joint);
    const rect = uvOf(t);
    if (!t.big) {
      face(t, cellOutline(t, -0.035, R), TILE_TOP, rect);
      continue;
    }
    // STOP, start, goal: a bigger raised plate with its frame over the strip
    const h = (LAYOUT_DEFAULTS.tileWidth * STOP_PLATE.size) / 2;
    const top = TILE_TOP + STOP_PLATE.lift;
    s.flat(move(roundSquare(h + 0.1, 0.42), t), top - 0.012, '#ffffff');
    s.wall(move(roundSquare(h + 0.1, 0.42), t), 0, top - 0.012, PLATE_SIDE[t.type] ?? PLATE_SIDE.default);
    face(t, roundSquare(h, 0.36), top, rect, [h * 2, h * 2]);
  }
  for (const l of layout.links ?? []) {
    slabOf(l, R);
    rainbow(s, l);
  }
  arrows(s, layout, routeColors);
  const faces = new THREE.BufferGeometry();
  faces.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  faces.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  faces.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  faces.computeBoundingSphere();
  return { slab: s.geometry(), faces, triangles: s.triangles + pos.length / 9 };
}

/** Rainbow road: colour bands along the way, mitred in bends. */
function rainbow(s, l) {
  const n = RAINBOW.length;
  const across = LAYOUT_DEFAULTS.tileWidth / 2;
  const [a, b] = [l.dir, l.out];
  const na = [-a[1], a[0]];
  const nb = [-b[1], b[0]];
  const half = (l.corner ? LAYOUT_DEFAULTS.tileWidth : a[0] ? l.w : l.d) / 2;
  for (let i = 0; i < n; i++) {
    const [o1, o2] = [i, i + 1].map((k) => (k / n - 0.5) * 2 * across);
    const p = (d, h, m, o) => [l.x + d[0] * h + m[0] * o, l.z + d[1] * h + m[1] * o];
    if (!l.corner) s.flat([p(a, -half, na, o1), p(a, half, na, o1), p(a, half, na, o2), p(a, -half, na, o2)], TILE_TOP, RAINBOW[i]);
    else {
      const mitre = (o) => [l.x + na[0] * o + nb[0] * o, l.z + na[1] * o + nb[1] * o];
      s.flat([p(a, -half, na, o1), mitre(o1), mitre(o2), p(a, -half, na, o2)], TILE_TOP, RAINBOW[i]);
      s.flat([mitre(o1), p(b, half, nb, o1), p(b, half, nb, o2), mitre(o2)], TILE_TOP, RAINBOW[i]);
    }
  }
}

/** White arrows on some joints + the lane colour where a lane begins. */
function arrows(s, layout, routeColors) {
  const chevron = (x, z, [dx, dz], size, hex, y) => {
    const [nx, nz] = [-dz, dx];
    const at = (f, r) => [x + dx * f * size + nx * r * size, z + dz * f * size + nz * r * size];
    s.flat([at(0.5, 0), at(-0.1, 0.62), at(-0.42, 0.62), at(0.18, 0)], y, hex);
    s.flat([at(0.5, 0), at(-0.1, -0.62), at(-0.42, -0.62), at(0.18, 0)], y, hex);
  };
  const rows = [layout.era.tileIds, ...Object.values(layout.era.routes ?? {}).map((r) => r.tileIds)];
  const y = TILE_TOP + 0.004;
  for (const ids of rows)
    for (let i = 4; i < ids.length - 1; i += 5) {
      const [a, b] = [layout.tiles[ids[i]], layout.tiles[ids[i + 1]]];
      if (!a || !b || a.big || b.big || a.corner || b.corner || Math.hypot(a.x - b.x, a.z - b.z) > 2.6) continue;
      const [ex, ez] = [a.x + (a.dir[0] * a.w) / 2, a.z + (a.dir[1] * a.d) / 2];
      chevron(ex, ez, a.dir, 0.62, '#5b4334', y);
      chevron(ex, ez, a.dir, 0.46, '#ffffff', y + 0.004);
    }
  for (const [key, r] of Object.entries(layout.era.routes ?? {})) {
    const t = layout.tiles[r.tileIds[0]];
    if (!t || t.big) continue;
    const [ex, ez] = [t.x + (t.out[0] * t.w) / 2, t.z + (t.out[1] * t.d) / 2];
    chevron(ex, ez, t.out, 0.95, '#ffffff', y);
    chevron(ex, ez, t.out, 0.74, routeColors[key] ?? '#35b8f2', y + 0.004);
  }
}
