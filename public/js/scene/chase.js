// Chase camera + road-ahead math of the board (pure: no three.js / DOM → unit-tested in node).
//
// Follow view: the camera hangs behind and above the acting piece and looks along the road ahead (road runs up the screen), turns
// softly through the corners, and the lens is shifted so the piece stands in the part of the canvas the HUD and the giant
// roulette leave free. Yaw = driving direction (0 = +z), camera azimuth = yaw + π (it stands behind).
import { clamp } from './math.js';

/** Polar angle (from straight above), distance and how far ahead (tiles) the camera looks. */
export const CHASE = {
  landscape: { polar: 0.8, radius: 17.5, ahead: 3.4 },
  portrait: { polar: 0.74, radius: 21.5, ahead: 3.4 },
  /** Yaw spring: 1 / s and the largest turning speed (rad / s). */
  rate: 3.4,
  maxTurn: 2.6,
};
export const isTall = (w, h) => w < h * 0.9;
/** Follow framing for a canvas: {polar, radius, ahead}. Spectators see a little more. */
export function chaseOrbit(w, h, { mine = true } = {}) {
  const o = isTall(w, h) ? CHASE.portrait : CHASE.landscape;
  // short landscape phones: come closer, the pieces would be tiny
  const short = !isTall(w, h) && h < 480 ? 0.86 : 1;
  return { ...o, radius: o.radius * short * (mine ? 1 : 1.06) };
}

/** Shortest signed turn from a to b. */
export function turnTo(a, b) {
  let d = (b - a) % (2 * Math.PI);
  if (d > Math.PI) d -= 2 * Math.PI;
  if (d < -Math.PI) d += 2 * Math.PI;
  return d;
}
/** One step of an angle towards its goal: exponential, never faster than maxTurn. */
export function dampAngle(a, b, dt, { rate = CHASE.rate, maxTurn = CHASE.maxTurn } = {}) {
  const step = turnTo(a, b) * (1 - Math.exp(-dt * rate));
  return a + clamp(step, -maxTurn * dt, maxTurn * dt);
}

/** How many of `others` stand between a camera looking along `yaw` and the piece `at` (within ~2 tiles). */
export function behind(at, others, yaw, { near = 0.8, far = 4.4, half = 1.25 } = {}) {
  return others.filter((o) => {
    const [dx, dz] = [o.x - at.x, o.z - at.z];
    const back = -(dx * Math.sin(yaw) + dz * Math.cos(yaw));
    return back > near && back < far && Math.abs(dx * Math.cos(yaw) - dz * Math.sin(yaw)) < half;
  }).length;
}
/** The view stands a little beside the road (≈ 24°): the tiles ahead run up next to the acting piece's balloon pin, not behind it. */
export const LEAN = 0.42;
/** Side the road ahead leans to on the screen: +1 right (the next bend turns left, or there is none), −1 left (it turns right).
 *  `cells` = layout tiles from the piece on ({dir, out, corner}). */
export function leanSide(cells) {
  for (const c of cells ?? []) {
    if (!c?.corner) continue;
    const right = c.out[1] * c.dir[0] - c.out[0] * c.dir[1];
    if (Math.abs(right) > 0.5) return right > 0 ? -1 : 1;
  }
  return 1;
}
/**
 * View yaw of the chase camera: at least LEAN off the driving direction `heading`, as much as the look ahead round a bend (`look`) asks
 * for. `flip` = from the other side of the road (`leanFlip`).
 */
export function leanYaw(heading, look, { side = 1, flip = false } = {}) {
  const d = turnTo(heading, look);
  const s = Math.abs(d) > 0.12 ? Math.sign(d) : side;
  return flip ? heading - s * LEAN : heading + s * Math.max(LEAN, Math.abs(d));
}
/** True when fewer pieces (`others`, {x, z}) stand between the camera and the piece `at` from the other side of the road. */
export const leanFlip = (at, others, heading, look, side = 1) => behind(at, others, leanYaw(heading, look, { side, flip: true })) < behind(at, others, leanYaw(heading, look, { side }));

/** Share of box `a` that box `b` covers ({x, y, w, h}). */
export function overlapShare(a, b) {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? (w * h) / Math.max(1e-6, a.w * a.h) : 0;
}

/** Tile types a move always stops at. */
export const HALTS = new Set(['salary', 'stop', 'goal', 'island']);

/**
 * The next tiles of the road from a tile (ids, nearest first), as a roll would walk them: along a lane to the merge, round the
 * loop, into the chosen lane at the fork (`route`; unknown → the road ends at the fork), to the goal of the final race.
 * @param {object} era  room.board.eras[i]
 * @param {string} tileId  where the piece stands
 * @param {number} n  how many
 * @param {{route?: string|null, halt?: boolean}} o  halt: stop behind the first tile every move halts at
 */
export function roadAhead(era, tileId, n, { route = null, halt = false } = {}) {
  const main = era?.tiles ?? [];
  if (!main.length) return [];
  const lanes = era.routes ?? {};
  const rejoin = Number.isInteger(era.rejoin) ? era.rejoin : null;
  const fork = Number.isInteger(era.fork) ? era.fork : null;
  let lane = null;
  let i = main.findIndex((t) => t.id === tileId);
  if (i < 0)
    for (const [key, r] of Object.entries(lanes)) {
      const k = r.tiles.findIndex((t) => t.id === tileId);
      if (k >= 0) [lane, i] = [key, k];
    }
  if (i < 0) return [];
  const out = [];
  while (out.length < n) {
    let t;
    if (lane) {
      t = lanes[lane].tiles[++i];
      if (!t) {
        lane = null;
        i = rejoin ?? 0;
        t = main[i];
      }
    } else if (fork != null && i === fork && Object.keys(lanes).length) {
      if (!lanes[route]?.tiles.length) break;
      lane = route;
      i = 0;
      t = lanes[route].tiles[0];
    } else {
      i++;
      if (i >= main.length) {
        if (era.loop === false) break;
        i = 0;
      }
      t = main[i];
    }
    if (!t || t.id === tileId) break;
    out.push(t.id);
    if (halt && HALTS.has(t.type)) break;
  }
  return out;
}

/**
 * Which of the next tiles the coming roll can reach: [{id, steps}] for steps 1..10 inside the limit of roulette cards
 * ({min, max} | {exact} | {rush}), cut at the first forced stop (everything beyond collapses onto it).
 */
export function reachable(era, tileId, { route = null, limit = null } = {}) {
  const lo = limit?.exact ?? limit?.min ?? 1;
  const hi = limit?.exact ?? limit?.max ?? 10;
  const ids = roadAhead(era, tileId, limit?.rush ? 40 : hi, { route, halt: true });
  if (!ids.length) return [];
  if (limit?.rush) return [{ id: ids.at(-1), steps: ids.length }];
  const from = Math.min(lo, ids.length); // a bigger roll still stops at the last one
  return ids.map((id, k) => ({ id, steps: k + 1 })).filter((r) => r.steps >= from);
}

/** Yaw towards a point some way ahead on a path ({at(s), length}); straight on when the path ends right there. */
export function lookYaw(path, s, ahead, fallback = 0) {
  if (!path?.length) return fallback;
  const p = path.at(s);
  const q = path.at(Math.min(path.length, s + ahead));
  const [dx, dz] = [q.x - p.x, q.z - p.z];
  if (Math.hypot(dx, dz) < 0.4) return p.yaw ?? fallback;
  return Math.atan2(dx, dz);
}

/**
 * Where the followed piece should stand on the canvas (fractions, 0 = left / top): in the middle of what is left over by the
 * covered edges and the roulette box, a bit below its centre because the road runs up. `box` = the big roulette (px) while it shows.
 */
export function focusPoint(w, h, { top = 0, bottom = 0, left = 0, right = 0, box = null } = {}) {
  let [x0, x1, y0, y1] = [left * w, w * (1 - right), top * h, h * (1 - bottom)];
  let low = 0.6;
  if (box) {
    if (isTall(w, h)) {
      // the higher free band: over the waiting wheel, or under the big spinning one
      const over = box.y - y0;
      const under = y1 - (box.y + box.size * 0.94);
      if (over >= under) y1 = Math.max(y0 + h * 0.2, box.y + box.size * 0.12);
      else y0 = Math.min(Math.max(y0, box.y + box.size * 0.94), y1 - h * 0.2);
      low = over >= under ? 0.74 : 0.56;
    } else x1 = Math.max(x0 + w * 0.3, Math.min(x1, box.x + box.size * 0.04)); // wheel right, piece left
  }
  const y = y0 + (y1 - y0) * low;
  return { x: clamp((x0 + x1) / 2 / w, 0.18, 0.82), y: clamp(y / h, 0.3, 0.82) };
}

/** Lens shift (px of `camera.setViewOffset`) that brings the looked-at point (canvas centre) to `f`. */
export const lensOffset = (f, w, h) => ({ x: (0.5 - f.x) * w, y: (0.5 - f.y) * h });

/** Speed profile of a drive of `n` tiles: seconds and s(k) ∈ 0..1 (soft start, soft stop). */
export function driveTime(n, fast = false) {
  return (fast ? 0.2 : 0.25) * n + 0.32;
}
export function driveEase(k, n) {
  // trapezoid speed: ramps of about one tile at both ends
  const r = Math.min(0.5, 0.9 / (n + 0.9));
  const v = 1 / (1 - r);
  if (k <= 0) return 0;
  if (k >= 1) return 1;
  if (k < r) return (v * k * k) / (2 * r);
  if (k > 1 - r) return 1 - (v * (1 - k) * (1 - k)) / (2 * r);
  return v * (k - r / 2);
}

/** Era fly-over: from low over the far end of the course up to the whole-map view. k 0..1 → blend values for the camera rig. */
export function flyOver(k) {
  const e = k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2;
  return { swing: (1 - e) * 0.95, polar: (1 - e) * 0.2, radius: 0.46 + 0.54 * e, near: 1 - e };
}
