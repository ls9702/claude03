// The shape of the road: right-angled winding courses on a square lattice (one step = one tile). Pure (node-testable).
//
//   courseFor('young', {lanes: 36, main: 44})  → lattice paths {main: [[x, z], …], love, career, money} whose lengths fit the counts
//   sliceCourse(path, {count, …})              → the cells (tiles) along a path + the tile-less rainbow road when a course is longer than its tiles
//
// A template lists the corner points of a course; `fitTemplate` stretches its rows / columns (integers) until every path has the wanted
// number of steps, parallel legs keep ≥ 2 steps of distance (town between them) and corners stay whole tiles. x grows to the right, z towards
// the default camera; the near side is walked to the right (counter-clockwise on screen).

/** World length of one lattice step = the regular tile length = the tile width. */
export const TILE_STEP = 1.95;
/** STOP tiles take this many steps along a straight leg (their plate is as big in both directions). */
export const STOP_WEIGHT = 1.32;
/** Tile length bounds (steps) before a course gets a piece of rainbow road instead. */
const MAX_LEN = 1.22;

const uniq = (a) => [...new Set(a)].sort((x, y) => x - y);

function compile(t) {
  if (t.compiled) return t.compiled;
  const all = Object.values(t.paths).flat();
  const X = uniq(all.map((p) => p[0]));
  const Z = uniq(all.map((p) => p[1]));
  const nx = X.length - 1;
  const size = nx + Z.length - 1;
  const paths = {};
  const coef = {};
  const legs = [];
  for (const [key, pts] of Object.entries(t.paths)) {
    const q = pts.map(([x, z]) => [X.indexOf(x), Z.indexOf(z)]);
    paths[key] = q;
    const c = new Array(size).fill(0);
    for (let i = 1; i < q.length; i++) {
      const [a, b] = q[i - 1];
      const [p, r] = q[i];
      const vertical = a === p;
      const lo = vertical ? Math.min(b, r) : Math.min(a, p);
      const hi = vertical ? Math.max(b, r) : Math.max(a, p);
      for (let j = lo; j < hi; j++) c[(vertical ? nx : 0) + j]++;
      legs.push({ from: `${a},${b}`, to: `${p},${r}`, vertical, lo, hi, at: vertical ? a : b });
    }
    coef[key] = c;
  }
  const min = new Map();
  const need = (from, to, off, gap) => {
    const k = `${off + from}:${off + to}`;
    min.set(k, Math.max(min.get(k) ?? 0, gap));
  };
  const joined = (p, q) => legs.some((l) => l.vertical !== p.vertical && [p.from, p.to].some((e) => l.from === e || l.to === e) && [q.from, q.to].some((e) => l.from === e || l.to === e));
  for (const l of legs) need(l.lo, l.hi, l.vertical ? nx : 0, 1);
  for (let i = 0; i < legs.length; i++)
    for (let j = i + 1; j < legs.length; j++) {
      const p = legs[i];
      const q = legs[j];
      if (p.vertical !== q.vertical || p.at === q.at || p.hi < q.lo || q.hi < p.lo) continue;
      const touching = p.hi === q.lo || q.hi === p.lo;
      need(Math.min(p.at, q.at), Math.max(p.at, q.at), p.vertical ? 0 : nx, touching && joined(p, q) ? 1 : 2);
    }
  t.compiled = {
    X,
    Z,
    nx,
    paths,
    coef,
    ideal: [...X.slice(1).map((v, i) => v - X[i]), ...Z.slice(1).map((v, i) => v - Z[i])],
    min: [...min].map(([k, gap]) => [...k.split(':').map(Number), gap]),
  };
  return t.compiled;
}

/**
 * Row / column widths (integers ≥ 1) of a template for the wanted path lengths `{pathKey: steps}` → {widths, lengths}. The `soft` path may
 * become longer (rainbow road fills it).
 */
export function fitTemplate(t, targets, soft = null) {
  const C = compile(t);
  const keys = Object.keys(targets);
  const lengthOf = (k, v) => C.coef[k].reduce((s, c, i) => s + c * v[i], 0);
  const scale = keys.reduce((s, k) => s + targets[k] / lengthOf(k, C.ideal), 0) / keys.length;
  const ideal = C.ideal.map((v) => v * scale);
  const v = ideal.map((x) => Math.max(1, Math.round(x)));
  const cost = () => {
    let c = 0;
    for (let i = 0; i < v.length; i++) c += v[i] < 1 ? 1e5 : (v[i] - ideal[i]) ** 2 / ideal[i];
    for (const [a, b, gap] of C.min) {
      let s = 0;
      for (let i = a; i < b; i++) s += v[i];
      if (s < gap) c += 2e4 * (gap - s);
    }
    for (const k of keys) {
      const e = Math.abs(lengthOf(k, v) - targets[k]);
      const over = Math.max(0, e - targets[k] * 0.06);
      c += e * 1.5 + (k === soft && lengthOf(k, v) > targets[k] ? 12 * over : 60 * over ** 2);
    }
    return c;
  };
  let best = cost();
  for (let step = 0; step < 80; step++) {
    let move = null;
    const attempt = (m) => {
      const c = cost();
      if (c < best - 1e-9) {
        best = c;
        move = m;
      }
    };
    for (let i = 0; i < v.length; i++)
      for (const a of [-1, 1]) {
        v[i] += a;
        attempt([[i, a]]);
        for (let j = i + 1; j < v.length; j++)
          for (const b of [-1, 1]) {
            v[j] += b;
            attempt([[i, a], [j, b]]);
            v[j] -= b;
          }
        v[i] -= a;
      }
    if (!move) break;
    for (const [i, a] of move) v[i] += a;
  }
  return { widths: v, lengths: Object.fromEntries(keys.map((k) => [k, lengthOf(k, v)])) };
}

/** Lattice corner points of every path of a template with fitted widths. */
function placeTemplate(t, widths) {
  const C = compile(t);
  const xs = [0];
  const zs = [0];
  for (let i = 0; i < C.nx; i++) xs.push(xs[i] + widths[i]);
  for (let i = C.nx; i < widths.length; i++) zs.push(zs.at(-1) + widths[i]);
  return Object.fromEntries(Object.entries(C.paths).map(([k, pts]) => [k, pts.map(([x, z]) => [xs[x], zs[z]])]));
}

const loop = (...pts) => ({ paths: { main: [...pts, pts[0]] } });
/**
 * Courses per era. Loops: `small` for short laps (kids eras: 18 tiles), `big` with S-bends. Branch eras have the three lanes between the fork
 * (first point of every lane) and the merge (last point), `main` = merge → … → fork. `final` courses run from the start to the goal gate.
 */
export const COURSES = {
  baby: {
    label: '구름 놀이터',
    small: loop([0, 0], [6, 0], [6, -2], [4, -2], [4, -3], [2, -3], [2, -2], [0, -2]),
    big: loop([0, 0], [4, 0], [4, 3], [10, 3], [10, 0], [14, 0], [14, -5], [10, -5], [10, -8], [4, -8], [4, -5], [0, -5]),
  },
  elem: {
    label: '학교 한 바퀴',
    small: loop([0, 0], [5, 0], [5, -2], [2, -2], [2, -4], [0, -4]),
    big: loop([0, 0], [5, 0], [5, -3], [11, -3], [11, 0], [16, 0], [16, -10], [11, -10], [11, -7], [5, -7], [5, -10], [0, -10]),
  },
  middle: {
    label: '바닷가 S자 길',
    small: loop([0, 0], [4, 0], [4, -2], [5, -2], [5, -4], [2, -4], [2, -2], [0, -2]),
    big: loop([0, 0], [14, 0], [14, -10], [5, -10], [5, -7], [11, -7], [11, -3], [3, -3], [3, -8], [0, -8]),
  },
  high: {
    label: '단풍 언덕길',
    small: loop([0, 0], [5, 0], [5, -2], [4, -2], [4, -3], [3, -3], [3, -4], [0, -4]),
    big: loop([0, 0], [7, 0], [7, -3], [11, -3], [11, 0], [18, 0], [18, -4], [15, -4], [15, -7], [12, -7], [12, -10], [5, -10], [5, -7], [0, -7]),
  },
  young: {
    label: '큰 도시 순환로',
    big: {
      paths: {
        love: [[0, 0], [2, 0], [2, -9], [-2, -9], [-2, -14], [-17, -14], [-17, -12]],
        career: [[0, 0], [0, -3], [-5, -3], [-5, -10], [-9, -10], [-9, -6], [-13, -6], [-13, -12], [-17, -12]],
        money: [[0, 0], [-8, 0], [-8, -3], [-13, -3], [-13, 1], [-17, 1], [-17, -12]],
        main: [[-17, -12], [-20, -12], [-20, 4], [-11, 4], [-11, 3], [0, 3], [0, 0]],
      },
    },
  },
  middle_age: {
    label: '항구 마을 고갯길',
    big: {
      paths: {
        love: [[0, 0], [2, 0], [2, -4], [-17, -4], [-17, 6], [-15, 6]],
        career: [[0, 0], [0, -2], [-5, -2], [-5, 4], [-9, 4], [-9, -2], [-15, -2], [-15, 6]],
        money: [[0, 0], [-3, 0], [-3, 11], [-7, 11], [-7, 7], [-11, 7], [-11, 10], [-13, 10], [-13, 6], [-15, 6]],
        main: [[-15, 6], [-15, 8], [-19, 8], [-19, 13], [0, 13], [0, 0]],
      },
    },
  },
  senior: {
    label: '눈 덮인 마을길',
    small: { paths: { main: [[0, 0], [4, 0], [4, -4], [9, -4], [9, 0], [13, 0]] } },
    mid: { paths: { main: [[0, 0], [5, 0], [5, -5], [11, -5], [11, 1], [17, 1], [17, -5], [22, -5]] } },
    big: { paths: { main: [[0, 0], [6, 0], [6, -7], [12, -7], [12, 2], [18, 2], [18, -7], [24, -7], [24, 2], [30, 2], [30, -5], [36, -5]] } },
  },
};
/** Branch courses for short laps (shared by both branch eras). */
const LANES_SMALL = {
  paths: {
    love: [[0, 0], [0, -2], [-8, -2], [-8, 0]],
    career: [[0, 0], [-8, 0]],
    money: [[0, 0], [0, 2], [-8, 2], [-8, 0]],
    main: [[-8, 0], [-10, 0], [-10, 4], [2, 4], [2, 0], [0, 0]],
  },
};
const LANES_MID = {
  paths: {
    love: [[0, 0], [2, 0], [2, -6], [-6, -6], [-6, -4]],
    career: [[0, 0], [0, -4], [-2, -4], [-2, -2], [-4, -2], [-4, -4], [-6, -4]],
    money: [[0, 0], [-2, 0], [-2, 2], [-4, 2], [-4, 0], [-6, 0], [-6, -4]],
    main: [[-6, -4], [-8, -4], [-8, 4], [0, 4], [0, 0]],
  },
};
/** Fallback for unknown era ids. */
const ANY = COURSES.elem;
export const courseLabel = (eraId) => (COURSES[eraId] ?? ANY).label;

const cache = new Map();
const cached = (key, make) => {
  if (!cache.has(key)) {
    if (cache.size > 40) cache.clear();
    cache.set(key, make());
  }
  return cache.get(key);
};

/**
 * Lattice paths of a loop with `count` tiles (closed: the first point is repeated).
 * @returns {{main: number[][]}}
 */
export function loopCourse(eraId, count) {
  const c = COURSES[eraId]?.big?.paths.love || !COURSES[eraId] || eraId === 'senior' ? { ...ANY, ...(COURSES[eraId]?.small && eraId !== 'senior' ? COURSES[eraId] : {}) } : COURSES[eraId];
  const t = count < 34 ? c.small : c.big;
  return cached(`loop:${eraId}:${count}`, () => placeTemplate(t, fitTemplate(t, { main: Math.max(12, count) }).widths));
}
/** Lattice paths of a branch era: every lane has `lanes` steps (R tiles + 1), `main` steps from the merge back to the fork. */
export function branchCourse(eraId, lanes, main) {
  return cached(`lanes:${eraId}:${lanes}:${main}`, () => {
    const big = COURSES[eraId]?.big?.paths.love ? COURSES[eraId].big : COURSES.young.big;
    const t = lanes < 13 ? LANES_SMALL : lanes < 25 ? LANES_MID : big;
    return placeTemplate(t, fitTemplate(t, { love: lanes, career: lanes, money: lanes, main }, 'main').widths);
  });
}
/** Lattice path of the final race with `count` tiles, start → goal. */
export function finalCourse(eraId, count) {
  const c = COURSES.senior;
  const t = count < 29 ? c.small : count < 56 ? c.mid : c.big;
  return cached(`final:${count}`, () => placeTemplate(t, fitTemplate(t, { main: Math.max(6, count - 1) }).widths));
}

const dirOf = (a, b) => [Math.sign(b[0] - a[0]), Math.sign(b[1] - a[1])];
const stepsOf = (a, b) => Math.abs(b[0] - a[0]) + Math.abs(b[1] - a[1]);

/**
 * How many tiles go on each straight span so that their lengths stay close to one step. `spans` = lengths in steps, `count` = tiles.
 * @returns {number[]}
 */
export function shareTiles(spans, count) {
  const n = spans.map((s) => (s < 0.3 ? 0 : Math.max(1, Math.round(s))));
  const cost = (s, k) => (s < 1e-6 ? k * 1e4 : k === 0 ? 40 * s : k * Math.log(s / k) ** 2);
  let sum = n.reduce((a, b) => a + b, 0);
  while (sum !== count) {
    const d = sum < count ? 1 : -1;
    let best = -1;
    let bc = Infinity;
    spans.forEach((s, i) => {
      if (n[i] + d < 0) return;
      const c = cost(s, n[i] + d) - cost(s, n[i]);
      if (c < bc) {
        bc = c;
        best = i;
      }
    });
    if (best < 0) break;
    n[best] += d;
    sum += d;
  }
  return n;
}

/**
 * Cut a lattice path into cells. The end points belong to the caller when `open` (fork / merge); a corner point is always one whole
 * cell. When the path is much longer than its tiles, the first part becomes rainbow road (`links`).
 * @param {number[][]} path  corner points; closed paths repeat the first one
 * @param {{count: number, closed?: boolean, ends?: boolean, weight?: (i: number) => number, maxLen?: number}} o
 *   ends: the first and last point are tiles too (final race); closed: tile 0 = the middle of the longest leg on the near side
 *   weight(i): length weight of the i-th tile (STOP tiles are longer); maxLen: average tile length (steps) that starts a rainbow road
 * @returns {{cells: {x, z, len, dir: [dx, dz], out: [dx, dz], corner: boolean}[], links: {x, z, len, dir, out, corner}[]}} positions in steps
 */
export function sliceCourse(path, { count, closed = false, ends = false, weight = () => 1, maxLen = MAX_LEN } = {}) {
  // items in path order: corner cells and straight spans between them
  const items = [];
  const legs = path.length - 1;
  for (let i = 0; i < legs; i++) {
    const [a, b] = [path[i], path[i + 1]];
    const dir = dirOf(a, b);
    const prev = i > 0 ? dirOf(path[i - 1], a) : closed ? dirOf(path[legs - 1], path[legs]) : dir;
    if (i > 0 || closed || ends) items.push({ corner: true, x: a[0], z: a[1], dir: prev, out: dir, len: 1 });
    const len = stepsOf(a, b) - 1;
    if (len > 1e-9) items.push({ corner: false, x: a[0] + dir[0] * 0.5, z: a[1] + dir[1] * 0.5, dir, out: dir, len });
  }
  if (ends) {
    const d = dirOf(path[legs - 1], path[legs]);
    items.push({ corner: true, x: path[legs][0], z: path[legs][1], dir: d, out: d, len: 1 });
  }
  const links = [];
  // too long for its tiles → rainbow road at the beginning (after the merge) until the rest fits
  const total = () => items.reduce((s, it) => s + it.len, 0);
  let extra = closed ? 0 : total() - count * maxLen;
  while (extra > 0.4 && items.length > 1) {
    const it = items[0];
    if (it.len <= extra + 0.3) {
      links.push({ ...it, x: it.corner ? it.x : it.x + (it.dir[0] * it.len) / 2, z: it.corner ? it.z : it.z + (it.dir[1] * it.len) / 2 });
      items.shift();
      extra -= it.len;
    } else if (!it.corner) {
      links.push({ ...it, len: extra, x: it.x + (it.dir[0] * extra) / 2, z: it.z + (it.dir[1] * extra) / 2 });
      items[0] = { ...it, x: it.x + it.dir[0] * extra, z: it.z + it.dir[1] * extra, len: it.len - extra };
      extra = 0;
    } else break;
  }
  const corners = items.filter((it) => it.corner).length;
  const spans = items.filter((it) => !it.corner);
  const share = shareTiles(spans.map((s) => s.len), Math.max(0, count - corners));
  spans.forEach((s, i) => {
    s.n = share[i];
  });
  let first = 0; // index (in path order) of tile 0
  if (closed) {
    let best = -Infinity;
    let at = 0;
    for (const it of items) {
      if (it.corner) {
        at += 1;
        continue;
      }
      const near = it.dir[0] > 0 ? it.z * 3 + it.len : -Infinity;
      if (near > best && it.n > 0) {
        best = near;
        first = at + Math.floor((it.n - 1) / 2);
      }
      at += it.n;
    }
  }
  const cells = [];
  const indexOf = (i) => (closed ? (((i - first) % count) + count) % count : i);
  for (const it of items) {
    if (it.corner) {
      cells.push({ x: it.x, z: it.z, len: 1, dir: it.dir, out: it.out, corner: it.dir[0] !== it.out[0] || it.dir[1] !== it.out[1] });
      continue;
    }
    const w = Array.from({ length: it.n }, (_, k) => weight(indexOf(cells.length + k)));
    const unit = it.len / w.reduce((a, b) => a + b, 0);
    let s = 0;
    for (const k of w) {
      const len = k * unit;
      cells.push({ x: it.x + it.dir[0] * (s + len / 2), z: it.z + it.dir[1] * (s + len / 2), len, dir: it.dir, out: it.dir, corner: false });
      s += len;
    }
  }
  return { cells: closed ? cells.map((_, i) => cells[(i + first) % cells.length]) : cells, links };
}
