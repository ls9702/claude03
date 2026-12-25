// Where the route signs stand on the picture (pure, test/client-tiles.test.js): on free ground beside their lane — never on a tile, a pin, a
// HUD box or each other. Everything in canvas px, y down.

/** Does the box {x, y, w, h} touch the convex polygon [{x, y}…]? (separating axes) */
export function boxHitsPoly(b, poly) {
  const xs = poly.map((p) => p.x);
  const ys = poly.map((p) => p.y);
  if (Math.min(...xs) >= b.x + b.w || Math.max(...xs) <= b.x || Math.min(...ys) >= b.y + b.h || Math.max(...ys) <= b.y) return false;
  const corners = [[b.x, b.y], [b.x + b.w, b.y], [b.x + b.w, b.y + b.h], [b.x, b.y + b.h]];
  for (let i = 0; i < poly.length; i++) {
    const [p, q] = [poly[i], poly[(i + 1) % poly.length]];
    const [nx, ny] = [q.y - p.y, p.x - q.x];
    const A = poly.map((o) => o.x * nx + o.y * ny);
    const B = corners.map(([x, y]) => x * nx + y * ny);
    if (Math.min(...A) >= Math.max(...B) || Math.max(...A) <= Math.min(...B)) return false;
  }
  return true;
}

const boxesTouch = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/**
 * @param {{id, w, h, lane: {x, y}[], spots: {x, y, ref}[]}[]} signs  lane = centres of the lane's tiles, spots = places to try (sign centre)
 * @param {{polys: {x, y}[][], boxes?: {x, y, w, h}[], width: number, height: number, gap?: number, sizes?: number[]}} o  polys = the tiles;
 *   sizes = how big the sign may be, the biggest one that finds a free place wins
 * @returns {Record<string, {ref, hits: number, size: number, near: number}>}  hits = things the best place still covers (0 = free), near = px
 *   between the sign and its lane
 */
export function placeSigns(signs, { polys, boxes = [], width, height, gap = 3, sizes = [1, 0.8] }) {
  const taken = [...boxes];
  const ground = polys.map((poly) => {
    const [xs, ys] = [poly.map((p) => p.x), poly.map((p) => p.y)];
    return { poly, x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
  });
  const tryPlace = (s, size) => {
    let best = null;
    const [w, h] = [s.w * size, s.h * size];
    for (const p of s.spots) {
      const b = { x: p.x - w / 2 - gap, y: p.y - h / 2 - gap, w: w + gap * 2, h: h + gap * 2 };
      if (b.x < 0 || b.y < 0 || b.x + b.w > width || b.y + b.h > height) continue;
      // near its lane, best at the middle of it
      let near = Infinity;
      for (const t of s.lane) near = Math.min(near, Math.hypot(Math.max(0, Math.abs(t.x - p.x) - w / 2), Math.max(0, Math.abs(t.y - p.y) - h / 2)));
      const mid = s.lane[Math.floor(s.lane.length / 2)] ?? p;
      const far = near * 2 + Math.hypot(mid.x - p.x, mid.y - p.y) * 0.35;
      if (best && best.cost <= far) continue;
      const hits = taken.reduce((n, t) => n + (boxesTouch(b, t) ? 3 : 0), 0) + ground.reduce((n, t) => n + (t.x0 < b.x + b.w && t.x1 > b.x && t.y0 < b.y + b.h && t.y1 > b.y && boxHitsPoly(b, t.poly) ? 1 : 0), 0);
      const cost = far + hits * 400;
      if (!best || cost < best.cost) best = { ref: p.ref, hits, cost, near, size, b };
    }
    return best;
  };
  const out = {};
  for (const s of signs) {
    let best = null;
    for (const size of sizes) {
      const q = tryPlace(s, size);
      if (q && (!best || q.hits < best.hits)) best = q;
      if (best && !best.hits) break;
    }
    if (!best) continue;
    out[s.id] = { ref: best.ref, hits: best.hits, size: best.size, near: best.near };
    if (!best.hits) taken.push(best.b);
  }
  return out;
}
