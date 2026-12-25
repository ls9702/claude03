// 2D roulette (the board without WebGL): the same rainbow wheel as the 3D one, drawn as SVG and spun with a CSS transition.
// Pure markup / angle helpers are node-tested (test/client-hud.test.js); `spinWheel` drives a mounted wheel.
//
//   wheelSvg({min, max} | {exact} | {rush})  → '<svg class="wh2">…'  a roulette card prints its numbers on the segments
//                                    (6 6 7 7 … 10 10); 월급날 직행 (rush) = 월급날 on every one
//   wheelAngle(value, from, turns)  → end rotation (deg, clockwise) that brings segment `value` to the pointer at the bottom
//   spinWheel(host, value, {ms, limit}) → Promise (resolves when the wheel has stopped on a segment that reads `value`)
import { ROULETTE_COLORS } from '../shared/theme.js';
import { wheelFaces, wheelSegment } from '../shared/roulette.js';

const SEG = 36;
const RUSH_COLORS = ['#e8202a', '#ff6a3d']; // (= roulette3d.js)
const pt = (r, deg) => {
  const a = ((deg - 90) * Math.PI) / 180;
  return [Math.round((200 + r * Math.cos(a)) * 10) / 10, Math.round((200 + r * Math.sin(a)) * 10) / 10];
};
const arc = (r0, r1, a0, a1) => {
  const [x0, y0] = pt(r1, a0);
  const [x1, y1] = pt(r1, a1);
  const [x2, y2] = pt(r0, a1);
  const [x3, y3] = pt(r0, a0);
  return `M${x0} ${y0}A${r1} ${r1} 0 0 1 ${x1} ${y1}L${x2} ${y2}A${r0} ${r0} 0 0 0 ${x3} ${y3}Z`;
};

/** Number v sits centred at (v − 1) × 36° clockwise from the top of the resting wheel. */
export function wheelSvg(limit = null) {
  const faces = wheelFaces(limit);
  const rush = !!limit?.rush;
  let ring = '';
  let nums = '';
  let ticks = '';
  let posts = '';
  for (let v = 1; v <= 10; v++) {
    const mid = (v - 1) * SEG;
    const n = faces[v - 1];
    ring += `<path d="${arc(104, 178, mid - SEG / 2, mid + SEG / 2)}" fill="${rush ? RUSH_COLORS[v % 2] : ROULETTE_COLORS[v - 1]}"/>`;
    const [x, y] = pt(141, mid);
    if (rush) nums += `<text x="${x}" y="${y}" transform="rotate(${mid} ${x} ${y})" dy="0.36em" font-size="29" stroke-width="6">월급날</text>`;
    else nums += `<text x="${x}" y="${y}" transform="rotate(${mid} ${x} ${y})" dy="0.36em"${n === 6 || n === 9 ? ' text-decoration="underline"' : ''}>${n}</text>`;
    const e = mid + SEG / 2;
    const [ax, ay] = pt(182, e);
    const [bx, by] = pt(100, e);
    ticks += `<path d="M${ax} ${ay}L${bx} ${by}"/>`;
    const [px, py] = pt(188, e);
    posts += `<circle cx="${px}" cy="${py}" r="5"/>`;
  }
  return `<svg class="wh2" viewBox="0 0 400 400" aria-hidden="true"><circle cx="200" cy="200" r="198" fill="#fff"/><circle cx="200" cy="200" r="198" fill="none" stroke="#d9d4e2" stroke-width="4"/>${ring}<g class="wh2-t" stroke="#33262c" stroke-width="4" stroke-linecap="round">${ticks}</g><g class="wh2-n" font-size="58" text-anchor="middle" fill="#fff" stroke="#33262c" stroke-width="9" paint-order="stroke" stroke-linejoin="round">${nums}</g><g fill="#f4f1f8" stroke="#8d8598" stroke-width="2">${posts}</g><circle cx="200" cy="200" r="96" fill="#fff" stroke="#e3dfea" stroke-width="3"/><path d="M200 138l54 31v62l-54 31-54-31v-62z" fill="#f7f5fb" stroke="#cfc9da" stroke-width="4" stroke-linejoin="round"/><path d="M200 138v62l54-31M200 200l-54-31M200 200v62" fill="none" stroke="#e2ddec" stroke-width="3"/></svg>`;
}

/** Final rotation: at least `turns` full turns past `from`, `value` under the pointer at the bottom (180°). */
export function wheelAngle(value, from = 0, turns = 4) {
  const v = Math.min(10, Math.max(1, Math.round(Number(value) || 1)));
  const rest = (((180 - (v - 1) * SEG) % 360) + 360) % 360;
  const least = from + turns * 360;
  return rest + Math.ceil((least - rest) / 360) * 360;
}

/** Spin the wheel inside `host` (`.wh2`) to `value`. */
export function spinWheel(host, value, { ms = 1500, turns = 4, limit = null } = {}) {
  const svg = host?.querySelector?.('.wh2');
  if (!svg) return Promise.resolve();
  const from = Number(svg.dataset.rot) || 0;
  const to = wheelAngle(wheelSegment(value, limit, Math.random()), from, turns);
  svg.dataset.rot = String(to);
  svg.style.transition = `transform ${ms}ms cubic-bezier(.12,.62,.16,1)`;
  svg.style.transform = `rotate(${to}deg)`;
  return new Promise((r) => setTimeout(r, ms));
}
