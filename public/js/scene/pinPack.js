// Where the balloon pins hang (pure, test/client-tiles.test.js): their heads and name pills never cover each other, the acting piece's car
// or the HUD boxes, and they step aside for the other pieces' figures and the tiles the coming roll can reach. A head that has to move away
// floats higher or to the side like a balloon; its string stays tied to its piece (strings are drawn behind all the heads).
import { clamp } from './math.js';

/** Overlap of two boxes {x0, x1, y0, y1} as [dx, dy] (both > 0 = they touch). */
const over = (a, b) => [Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0), Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0)];

/** Boxes of a pin at head centre (x, y): the head and its name pill above it. */
export function pinBoxes(p, x, y) {
  const r = p.r;
  const list = [{ x0: x - r, x1: x + r, y0: y - r, y1: y + r }];
  if (p.name) list.push({ x0: x + (p.nameDx ?? 0) - p.name.w / 2, x1: x + (p.nameDx ?? 0) + p.name.w / 2, y0: y - r - p.name.h, y1: y - r });
  return list;
}

/** Shortest way from point (px, py) to the line a → b. */
function toLine(px, py, a, b) {
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  const k = clamp(((px - a.x) * dx + (py - a.y) * dy) / Math.max(1e-6, dx * dx + dy * dy), 0, 1);
  return Math.hypot(px - a.x - dx * k, py - a.y - dy * k);
}

/** Places to try around the usual one, in head radii, nearest first: up and to both sides, never down. */
const TRY = [];
for (let d = 0.3; d <= 9; d += 0.3) for (let a = 0; a <= 90; a += 15) for (const side of a ? [1, -1] : [0]) TRY.push({ x: Math.sin((a * Math.PI) / 180) * d * side, y: -Math.cos((a * Math.PI) / 180) * d, d });
/** … only the acting pin may sink a little (its car stays free) when a strip takes the place of its name and no room is left above. */
const SINK = [0.15, 0.3, 0.45, 0.6].map((d) => ({ x: 0, y: d, d }));
TRY.push(...SINK);
TRY.sort((p, q) => p.d - q.d || Math.abs(q.x) - Math.abs(p.x));
/** A pin stays where it hangs until another place is this much better (nobody hops about). */
const KEEP = 0.72;

/**
 * The acting piece first, then its neighbours one by one: each takes the free place nearest to its usual one.
 * @param {{id?, x: number, y: number, r: number, up: number, name?: {w, h}|null, lead?: boolean, moving?: boolean, was?: {x, y}|null}[]} pins
 *   x / y = the piece (px, y down), r = head radius, up = usual height of the head over it, lead = the acting piece, was = its last offset
 *   from the usual place (kept until another place is clearly better)
 * @param {{width?: number, height?: number, top?: number, solid?: {x0, x1, y0, y1, lead?}[], soft?: {id?, x0, x1, y0, y1, cost: number}[]}} o
 *   solid = boxes no head may cover (HUD panels; `only` = just the acting pin minds it; lead = the acting piece's own car); soft = what better stays in sight (figures: `id` = whose;
 *   tiles ahead), cost = how many head radii a pin moves away for it when it would hide all of it
 * @returns {{x: number, y: number}[]} head centres (`nameDx` of a pin = how far its name moved sideways to stay on the canvas)
 */
export function packPins(pins, { width = 1e9, height = 1e9, top = 0, solid = [], soft = [] } = {}) {
  const at = [];
  const placed = [];
  const main = pins.find((p) => p.lead) ?? pins[0];
  const order = pins.map((_, i) => i).sort((a, b) => (pins[b].lead ? 1 : 0) - (pins[a].lead ? 1 : 0) || Math.abs(pins[a].x - main.x) - Math.abs(pins[b].x - main.x) || a - b);
  const nameAt = (p, x) => (p.name ? clamp(x, Math.min(p.name.w / 2 + 6, width / 2), Math.max(width - p.name.w / 2 - 6, width / 2)) - x : 0);
  /** How much a head at (x, y) covers or is covered (px); 0 = a free place. */
  const price = (p, x, y) => {
    const nh = p.name?.h ?? 0;
    let n = Math.max(0, p.r - x) + Math.max(0, x + p.r - width) + Math.max(0, top - (y - p.r - nh)) * 2 + Math.max(0, y + p.r - height);
    const boxes = pinBoxes({ ...p, nameDx: nameAt(p, x) }, x, y);
    for (const b of solid) {
      if (b.lead ? p.lead : b.only && !p.lead) continue;
      for (const a of boxes) {
        const [dx, dy] = over(a, b);
        if (dx > 0.5 && dy > 0.5) n += Math.min(dx, dy) * 2;
      }
    }
    for (const q of placed) {
      n += Math.max(0, p.r + q.r + 2 - Math.hypot(x - q.x, y - q.y));
      // names: with each other and with the heads
      if (p.name || q.name)
        boxes.forEach((a, i) => q.boxes.forEach((b, j) => {
          if (!i && !j) return;
          const [dx, dy] = over(a, b);
          if (dx > 0.5 && dy > 0.5) n += Math.min(dx, dy);
        }));
    }
    return n;
  };
  /** Strings that run behind faces (px): like a bunch of balloons, but beside them is tidier. */
  const behind = (p, x, y) => placed.reduce((n, q) => n + Math.max(0, p.r - toLine(x, y, q.foot, q)) + Math.max(0, q.r - toLine(q.x, q.y, p, { x, y })), 0) * 0.5;
  /** What the pin would hide at (x, y), as a distance (px) it is worth. */
  const hides = (p, x, y) => {
    if (p.moving || !soft.length) return 0;
    const boxes = pinBoxes({ ...p, nameDx: nameAt(p, x) }, x, y);
    let n = 0;
    for (const s of soft) {
      if (s.id != null && s.id === p.id) continue;
      let area = 0;
      for (const a of boxes) {
        const [dx, dy] = over(a, s);
        if (dx > 0 && dy > 0) area += dx * dy;
      }
      if (area > 0) n += s.cost * p.r * Math.min(1, (area * 1.6) / Math.max(1, (s.x1 - s.x0) * (s.y1 - s.y0)));
    }
    return n;
  };
  const usual = (p) => ({ x: clamp(p.x, Math.min(p.r, width / 2), Math.max(width - p.r, width / 2)), y: Math.max(p.y - p.up, top + p.r + (p.name?.h ?? 0)) });
  const worth = (p, base, x, y) => Math.hypot(x - base.x, y - base.y) + hides(p, x, y) + behind(p, x, y);
  const put = (i, x, y) => {
    const p = pins[i];
    p.nameDx = nameAt(p, x);
    at[i] = { x, y };
    placed.push({ i, x, y, r: p.r, name: !!p.name, boxes: pinBoxes(p, x, y), foot: { x: p.x, y: p.y } });
  };
  /** Everybody where they hung a moment ago: what that costs, Infinity when somebody is in the way. */
  const hold = () => {
    let sum = 0;
    for (const i of order) {
      const p = pins[i];
      if (!p.was) return Infinity;
      const base = usual(p);
      const [x, y] = [base.x + p.was.x, base.y + p.was.y];
      if (price(p, x, y)) return Infinity;
      sum += worth(p, base, x, y);
      put(i, x, y);
    }
    return sum;
  };
  const held = hold();
  const stay = held < Infinity ? [...at] : null;
  placed.length = 0;
  let sum = 0;
  for (const i of order) {
    const p = pins[i];
    const base = usual(p);
    let best = { ...base, n: price(p, base.x, base.y) };
    const hidden = best.n ? 0 : hides(p, base.x, base.y);
    if (best.n > 0 || hidden > p.r * 0.2) {
      let free = best.n ? null : { ...best, cost: hidden };
      // where it was is fine a little longer
      if (p.was && Math.hypot(p.was.x, p.was.y) > 1) {
        const [x, y] = [base.x + p.was.x, base.y + p.was.y];
        const cost = worth(p, base, x, y) * KEEP;
        if ((!free || cost < free.cost) && !price(p, x, y)) free = { x, y, n: 0, cost };
      }
      const away = Math.sign(p.x - main.x) || (i % 2 ? 1 : -1);
      for (const t of TRY) {
        if (free && t.d * p.r > free.cost) break;
        if (t.y > 0 && !p.lead) continue;
        const [x, y] = [base.x + t.x * p.r, base.y + t.y * p.r];
        const n = price(p, x, y);
        if (n < best.n) best = { x, y, n };
        if (n) continue;
        const cost = worth(p, base, x, y) + (t.x * away < 0 ? p.r * 0.25 : 0);
        if (!free || cost < free.cost) free = { x, y, n, cost };
      }
      if (free) best = free;
    }
    sum += best.n ? Infinity : worth(p, base, best.x, best.y);
    put(i, best.x, best.y);
  }
  if (stay && sum > held * KEEP) stay.forEach((q, i) => (at[i] = q));
  else untangle(pins, at);
  pins.forEach((p, i) => {
    const base = usual(p);
    p.off = { x: at[i].x - base.x, y: at[i].y - base.y };
    p.nameDx = nameAt(p, at[i].x);
  });
  return at;
}

/** Pins of one size change places while that makes their strings shorter together: no string crosses another one. */
function untangle(pins, at) {
  const len = (i, q) => Math.hypot(q.x - pins[i].x, q.y - pins[i].y);
  const low = (i, q) => q.y > pins[i].y - pins[i].up + pins[i].r * 0.35; // (never down over its own piece)
  const free = pins.map((_, i) => i).filter((i) => !pins[i].lead && !pins[i].name);
  for (let again = free.length > 1, round = 0; again && round < 6; round++) {
    again = false;
    for (const i of free)
      for (const j of free) {
        if (j <= i || Math.abs(pins[i].r - pins[j].r) > Math.max(1.5, pins[i].r * 0.12)) continue;
        if (low(i, at[j]) || low(j, at[i]) || len(i, at[j]) + len(j, at[i]) > len(i, at[i]) + len(j, at[j]) - 0.2) continue;
        [at[i], at[j]] = [at[j], at[i]];
        again = true;
      }
  }
}
