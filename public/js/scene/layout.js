// Where every tile of the shown era lies (pure: no three.js / DOM → unit-tested in node).
//
// The board shows ONLY the current shared era (`room.eraIndex`). `layoutBoard(board, {eraIndex})` puts its tiles on a right-angled
// course (track.js: one lattice step = one tile, whole corner tiles, another silhouette per era): the tiles touch each other like a
// strip of road. Loops walk counter-clockwise on screen (the near side to the right), tile 0 (출발) is on the near side.
//
// Branch eras (young / middle_age): the main course holds `fork` (routeChoice stop) and `rejoin` = fork + 1; between them run three
// lanes with the same number of tiles — 단짝 outside, 일 in the middle, 보물 inside — which leave the fork in three directions and meet
// again at the merge. The final era (senior: `loop: false, final: true`) is an open winding road from the start to the goal gate.
//
// Coordinates: ground plane x / z (y is up), the default camera looks from +z ("near" = +z). `heading` = driving direction in radians,
// 0 = +z, atan2(dx, dz). The town is planned on the same lattice (`layout.grid`, see town.js).
import { arcLengths, pointAt, yawOf } from './math.js';
import { ROUTE_COLORS as THEME_ROUTES } from '../shared/theme.js';
import { TILE_STEP, STOP_WEIGHT, branchCourse, courseLabel, finalCourse, loopCourse, sliceCourse } from './track.js';

export const ROUTE_ORDER = ['love', 'career', 'money'];
/** Which side of the middle lane a lane starts on (+ = outside, − = inside the loop). */
export const ROUTE_SIDE = { love: 1, career: 0, money: -1 };
export const ROUTE_COLORS = THEME_ROUTES;
/** Tile length along the road, tile width, the white kerb around it (world units). */
export const LAYOUT_DEFAULTS = { spacing: TILE_STEP, tileWidth: TILE_STEP, kerb: 0.17 };
/** Height of the drawn tile faces: pieces stand on it. */
export const TILE_TOP = 0.32;
/** Tiles drawn as a raised bigger plate with the red frame. */
export const STOP_TILES = new Set(['start', 'salary', 'stop', 'island', 'goal']);
/** Tiles with a side pad and a small landmark. */
export const DETOUR_TILES = new Set(['pass', 'hometown', 'temple', 'jeju', 'reversal', 'hunt', 'weed']);

/** Sign emoji + ground colour (2D / fallback) per era id. The town itself: town.js. */
export const ERA_THEMES = {
  baby: { ground: '#a5e36b', sign: '🍼' },
  elem: { ground: '#93dc55', sign: '🎒' },
  middle: { ground: '#86d84f', sign: '📚' },
  high: { ground: '#b9d458', sign: '📝' },
  young: { ground: '#8fd957', sign: '🌱' },
  middle_age: { ground: '#c3cf5b', sign: '💼' },
  senior: { ground: '#e9f1f6', sign: '🍵' },
  default: { ground: '#93dc55', sign: '⭐' },
};
export const themeFor = (eraId) => ERA_THEMES[eraId] ?? ERA_THEMES.default;

/** Number of main-ring slots + route slots of one lap. */
export function lapSlots(era) {
  const R = era?.routes ? era.routes[Object.keys(era.routes)[0]]?.tiles.length ?? 0 : 0;
  return (era?.tiles?.length ?? 0) + R;
}

/** fork / rejoin main indices of a route era (server fields, else the stop / merge tiles, else 0 / 1). */
export function forkOf(era) {
  if (!era?.routes) return null;
  const tiles = era.tiles ?? [];
  let fork = Number.isInteger(era.fork) ? era.fork : tiles.findIndex((t) => t.type === 'stop' && (t.promptId ?? 'routeChoice') === 'routeChoice');
  if (fork < 0) fork = 0;
  const rejoin = Number.isInteger(era.rejoin) ? era.rejoin : (fork + 1) % Math.max(1, tiles.length);
  return { fork, rejoin, R: era.routes[Object.keys(era.routes)[0]]?.tiles.length ?? 0 };
}

const bisect = (a, b) => {
  const x = a[0] + b[0];
  const z = a[1] + b[1];
  const l = Math.hypot(x, z);
  return l > 1e-6 ? [x / l, z / l] : b;
};

/**
 * Lay out ONE era of a board in world space.
 * @param {{eras: object[]}} board  room.board
 * @param {{eraIndex?: number}} opts  the shown era (clamped)
 * @returns {{
 *   loop: boolean, closed: boolean, eraIndex, spacing, ring: {x, z}[] (dense driving line of the main course + the middle lane; closed:
 *   first point repeated), perimeter, origin (arc position of tile 0), startId, start: {x, z, yaw}, goalId?,
 *   tiles: {[id]: {id, x, z, yaw, heading, w, d, dir, out, corner, big, type, eraIndex, route, index, s?}} (w / d = world size in x / z),
 *   links: {x, z, w, d, dir, out, corner}[] (rainbow road without tiles), via: {'<from>><to>': {x, z}[]},
 *   grid: {step, x0, z0, nx, nz, used: Set<'i,k'>} (the lattice: node i,k lies at x0 + i·step, z0 + k·step),
 *   era: {id, index, name, shape, lap, fork, rejoin, tileIds, center, bounds, routes?: {[route]: {tileIds, ribbon, label, start, end}}},
 *   eras: [era], bounds }}
 */
export function layoutBoard(board, opts = {}) {
  const eras = board?.eras ?? [];
  const eraIndex = Math.max(0, Math.min(eras.length - 1, opts.eraIndex ?? 0));
  const era = eras[eraIndex] ?? { id: 'default', name: '', tiles: [] };
  const linear = era.loop === false;
  const tiles = {};
  const links = [];
  const via = {};
  const used = new Set();
  const step = TILE_STEP;
  const width = LAYOUT_DEFAULTS.tileWidth;
  const main = era.tiles ?? [];
  const M = main.length;
  const weightOf = (t) => (t && STOP_TILES.has(t.type) ? STOP_WEIGHT : 1);
  const put = (t, cell, route) => {
    const mid = bisect(cell.dir, cell.out);
    const along = cell.len * step;
    const horizontal = cell.dir[0] !== 0;
    const straight = !cell.corner;
    tiles[t.id] = {
      id: t.id,
      x: cell.x * step,
      z: cell.z * step,
      yaw: yawOf(mid[0], mid[1]),
      heading: yawOf(mid[0], mid[1]),
      w: straight && horizontal ? along : width,
      d: straight && !horizontal ? along : width,
      dir: cell.dir,
      out: cell.out,
      corner: cell.corner,
      big: STOP_TILES.has(t.type),
      type: t.type,
      eraIndex,
      route,
      index: t.index ?? Number(String(t.id).split(':').pop()),
    };
  };
  const mark = (path) => {
    for (let i = 1; i < path.length; i++) {
      const [a, b] = [path[i - 1], path[i]];
      const n = Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1]));
      for (let k = 0; k <= n; k++) used.add(`${a[0] + ((b[0] - a[0]) * k) / (n || 1)},${a[1] + ((b[1] - a[1]) * k) / (n || 1)}`);
    }
  };

  const slot = forkOf(era);
  let course;
  let fork = null;
  if (slot) {
    fork = slot.fork;
    course = branchCourse(era.id, slot.R + 1, Math.max(1, M - 1));
    // main: merge → … → tile 0 → … → fork
    const F = course.love[0];
    const J = course.love.at(-1);
    const rest = Math.max(0, M - 2);
    const cut = sliceCourse(course.main, { count: rest, weight: (i) => weightOf(main[(slot.rejoin + 1 + i) % M]) });
    cut.cells.forEach((cell, i) => put(main[(slot.rejoin + 1 + i) % M], cell, 'main'));
    const inDir = [Math.sign(F[0] - course.main.at(-2)[0]), Math.sign(F[1] - course.main.at(-2)[1])];
    const outDir = [Math.sign(course.main[1][0] - J[0]), Math.sign(course.main[1][1] - J[1])];
    if (M > 0) put(main[fork], { x: F[0], z: F[1], len: 1, dir: inDir, out: inDir, corner: false }, 'main');
    if (M > 1) put(main[slot.rejoin], { x: J[0], z: J[1], len: 1, dir: outDir, out: outDir, corner: false }, 'main');
    for (const l of cut.links) links.push(l);
    if (cut.links.length && M > 2) via[`${main[slot.rejoin].id}>${main[(slot.rejoin + 1) % M].id}`] = linkPoints(cut.links, step);
    for (const key of Object.keys(era.routes)) {
      const list = era.routes[key].tiles;
      const lane = sliceCourse(course[key] ?? course.career, { count: list.length, maxLen: 1.7, weight: (i) => weightOf(list[i]) });
      lane.cells.forEach((cell, i) => put(list[i], cell, key));
    }
    for (const p of Object.values(course)) mark(p);
  } else if (linear) {
    course = finalCourse(era.id, Math.max(2, M));
    sliceCourse(course.main, { count: M, ends: true, weight: (i) => weightOf(main[i]) }).cells.forEach((cell, i) => put(main[i], cell, 'main'));
    mark(course.main);
  } else {
    course = loopCourse(era.id, Math.max(12, M));
    const cut = sliceCourse(course.main, { count: Math.max(12, M), closed: true, weight: (i) => weightOf(main[i]) });
    // a (test) loop with fewer than 12 tiles leaves the rest of the course as rainbow road
    cut.cells.forEach((cell, i) => (main[i] ? put(main[i], cell, 'main') : links.push(cell)));
    if (M > 0 && M < 12) via[`${main[M - 1].id}>${main[0].id}`] = linkPoints(cut.cells.slice(M), step);
    mark(course.main);
  }

  // centre the course on the origin
  const pts = Object.values(course).flat();
  const b0 = boundsOf(pts.map(([x, z]) => ({ x, z })));
  const x0 = (-(b0.minX + b0.maxX) / 2) * step;
  const z0 = (-(b0.minZ + b0.maxZ) / 2) * step;
  for (const t of Object.values(tiles)) {
    t.x += x0;
    t.z += z0;
  }
  for (const list of Object.values(via)) for (const p of list) {
    p.x += x0;
    p.z += z0;
  }
  const roads = links.map((l) => {
    const horizontal = l.dir[0] !== 0;
    return { x: l.x * step + x0, z: l.z * step + z0, w: !l.corner && horizontal ? l.len * step : width, d: !l.corner && !horizontal ? l.len * step : width, dir: l.dir, out: l.out, corner: l.corner };
  });

  // the driving line: main course + the middle lane, starting at tile 0
  const lap = lapSlots(era);
  const order = main.map((t) => t.id);
  if (slot) order.splice(fork + 1, 0, ...(era.routes.career ?? Object.values(era.routes)[0]).tiles.map((t) => t.id));
  const base = { tiles, via };
  const line = roadPath(base, linear ? order : [...order, order[0]].filter(Boolean));
  const ring = line.points.map((p) => ({ x: p.x, z: p.z }));
  if (!linear && ring.length) ring[ring.length - 1] = { ...ring[0] };
  order.forEach((id, i) => {
    tiles[id].s = line.stops[i];
  });

  const info = {
    index: eraIndex,
    id: era.id,
    name: era.name,
    shape: courseLabel(era.id),
    lap,
    fork,
    rejoin: slot?.rejoin ?? null,
    ...(linear ? { final: true } : {}),
    tileIds: main.map((t) => t.id),
  };
  if (slot) {
    info.routes = {};
    for (const key of Object.keys(era.routes)) {
      const ids = era.routes[key].tiles.map((t) => t.id);
      const lane = roadPath(base, [main[fork]?.id, ...ids, main[slot.rejoin]?.id].filter(Boolean));
      const mid = tiles[ids[Math.floor(ids.length / 2)]] ?? tiles[main[fork]?.id] ?? { x: 0, z: 0 };
      const F = tiles[main[fork]?.id] ?? mid;
      const J = tiles[main[slot.rejoin]?.id] ?? mid;
      info.routes[key] = { tileIds: ids, ribbon: lane.points.map((p) => ({ x: p.x, z: p.z })), label: { x: mid.x, z: mid.z }, start: { x: F.x, z: F.z }, end: { x: J.x, z: J.z } };
    }
  }
  const all = [...Object.values(tiles), ...roads];
  info.bounds = boundsOf(all, 4);
  info.center = { x: (info.bounds.minX + info.bounds.maxX) / 2, z: (info.bounds.minZ + info.bounds.maxZ) / 2 };
  const start = tiles[main[0]?.id] ?? { x: 0, z: 0, yaw: 0 };
  return {
    loop: !linear,
    closed: !linear,
    eraIndex,
    spacing: step,
    ring,
    perimeter: line.length,
    origin: 0,
    tiles,
    links: roads,
    via,
    grid: { step, x0: x0 + b0.minX * step, z0: z0 + b0.minZ * step, nx: b0.maxX - b0.minX, nz: b0.maxZ - b0.minZ, used: new Set([...used].map((k) => k.split(',').map(Number)).map(([i, k]) => `${i - b0.minX},${k - b0.minZ}`)) },
    startId: main[0]?.id ?? null,
    start: { x: start.x, z: start.z, yaw: start.yaw },
    ...(linear ? { goalId: main.at(-1)?.id ?? null } : {}),
    era: info,
    eras: [info],
    bounds: info.bounds,
  };
}

/** Points along a piece of rainbow road, one per step. */
function linkPoints(cells, step) {
  const pts = [];
  for (const c of cells) {
    if (c.corner) pts.push({ x: c.x * step, z: c.z * step });
    else {
      const n = Math.max(1, Math.round(c.len));
      for (let k = 0; k < n; k++) {
        const o = ((k + 0.5) / n - 0.5) * c.len;
        pts.push({ x: (c.x + c.dir[0] * o) * step, z: (c.z + c.dir[1] * o) * step });
      }
    }
  }
  return pts;
}

/**
 * Smooth driving line over tiles that follow each other (`moved.path`, one step `[from, to]`, a whole lap …): it runs exactly through
 * every tile centre and swings a little wide in the corners.
 * @param {object} layout  a layoutBoard result
 * @param {string[]} ids   tile ids in driving order (unknown ones are skipped)
 * @param {{samples?: number}} [o]  points per tile
 * @returns {{points: {x, z, yaw, s}[], stops: number[] (s at every id), length: number, at: (s) => {x, z, yaw}}}
 */
export function roadPath(layout, ids, { samples = 8 } = {}) {
  const list = (Array.isArray(ids) ? ids : [...arguments].slice(1)).filter((id) => typeof id === 'string' && layout?.tiles?.[id]);
  const nodes = [];
  list.forEach((id, i) => {
    const t = layout.tiles[id];
    if (i > 0) for (const p of layout.via?.[`${list[i - 1]}>${id}`] ?? []) nodes.push({ x: p.x, z: p.z });
    nodes.push({ x: t.x, z: t.z, tile: t });
  });
  const n = nodes.length;
  if (!n) return { points: [], stops: [], length: 0, at: () => ({ x: 0, z: 0, yaw: 0 }) };
  const chord = (i) => {
    const [a, b] = [nodes[i], nodes[i + 1]];
    const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    return [(b.x - a.x) / l, (b.z - a.z) / l, l];
  };
  const loop = n > 3 && nodes[0].tile === nodes[n - 1].tile;
  const head = nodes.map((p, i) => {
    if (n === 1) return [Math.sin(p.tile.heading ?? p.tile.yaw), Math.cos(p.tile.heading ?? p.tile.yaw)];
    if (i > 0 && i < n - 1) return bisect(chord(i - 1), chord(i));
    if (loop) return bisect(chord(n - 2), chord(0));
    return i === 0 ? bisect(p.tile.dir ?? chord(0), chord(0)) : bisect(chord(n - 2), p.tile.out ?? chord(n - 2));
  });
  const points = [{ x: nodes[0].x, z: nodes[0].z, yaw: yawOf(head[0][0], head[0][1]), s: 0 }];
  const stops = nodes[0].tile ? [0] : [];
  let s = 0;
  for (let i = 0; i < n - 1; i++) {
    const [a, b, l] = [nodes[i], nodes[i + 1], chord(i)[2]];
    for (let k = 1; k <= samples; k++) {
      const t = k / samples;
      const t2 = t * t;
      const t3 = t2 * t;
      const [h1, h2, h3, h4] = [2 * t3 - 3 * t2 + 1, t3 - 2 * t2 + t, -2 * t3 + 3 * t2, t3 - t2];
      const x = h1 * a.x + h2 * l * head[i][0] + h3 * b.x + h4 * l * head[i + 1][0];
      const z = h1 * a.z + h2 * l * head[i][1] + h3 * b.z + h4 * l * head[i + 1][1];
      const [d1, d2, d4] = [6 * t2 - 6 * t, 3 * t2 - 4 * t + 1, 3 * t2 - 2 * t];
      const tx = d1 * (a.x - b.x) + d2 * l * head[i][0] + d4 * l * head[i + 1][0];
      const tz = d1 * (a.z - b.z) + d2 * l * head[i][1] + d4 * l * head[i + 1][1];
      const p = points[points.length - 1];
      s += Math.hypot(x - p.x, z - p.z);
      points.push({ x, z, yaw: yawOf(tx, tz), s });
    }
    if (b.tile) stops.push(s);
  }
  const at = (q) => {
    const v = Math.max(0, Math.min(s, q));
    let lo = 0;
    let hi = points.length - 1;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (points[m].s <= v) lo = m;
      else hi = m;
    }
    const [a, b] = [points[lo], points[hi]];
    const u = b.s > a.s ? (v - a.s) / (b.s - a.s) : 0;
    let dy = b.yaw - a.yaw;
    dy -= Math.round(dy / (2 * Math.PI)) * 2 * Math.PI;
    return { x: a.x + (b.x - a.x) * u, z: a.z + (b.z - a.z) * u, yaw: a.yaw + dy * u };
  };
  return { points, stops, length: s, at };
}

export function boundsOf(pts, margin = 0) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const p of pts) {
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minZ = Math.min(minZ, p.z);
    maxZ = Math.max(maxZ, p.z);
  }
  if (minX === Infinity) return { minX: 0, maxX: 0, minZ: 0, maxZ: 0 };
  return { minX: minX - margin, maxX: maxX + margin, minZ: minZ - margin, maxZ: maxZ + margin };
}

/** Offset of pawn k among n pawns sharing a tile (small ring, first pawn in front). */
export function slotOffset(k, n, radius = n > 4 ? 0.62 : 0.48) {
  if (n <= 1) return { x: 0, z: 0 };
  const a = (k / n) * Math.PI * 2 + Math.PI / 2;
  return { x: Math.cos(a) * radius, z: Math.sin(a) * radius };
}

/** Camera tour of the shown era (era transition): once around the loop from the start tile back to it; the final race: start → goal. */
export function eraSweepPoints(layout, n = 8) {
  if (!layout?.ring?.length) return [];
  const acc = arcLengths(layout.ring);
  const P = acc.at(-1);
  const pts = [];
  for (let k = 0; k <= n; k++) {
    const p = pointAt(layout.ring, (k * P) / n, acc);
    pts.push({ x: p.x, z: p.z });
  }
  return pts;
}

/** Ray-casting point-in-polygon test (closed polyline). */
export function insideRing(ring, x, z) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [a, b] = [ring[i], ring[j]];
    if (a.z > z !== b.z > z && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
}
