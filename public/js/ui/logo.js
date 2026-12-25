// Our own logo 「인생게임」 (svg strings, no DOM): four bouncing glossy letters (red → yellow) with white + dark outlines over a rainbow
// roulette wheel, a ribbon 「호야·봄이의 인생 방송국」 and a paw print. Also the small emblem. Lettering = outlines (assets/ui/lettering.js),
// so it looks the same everywhere. Files: /assets/ui/logo.svg, /assets/ui/emblem.svg.
import { LETTERING } from '../../assets/ui/lettering.js';
import { ROULETTE_COLORS } from '../shared/theme.js';
import { pawPath, sparkPath } from './patterns.js';

let uid = 0;
const f = (n) => Number(n.toFixed(1));

/** Roulette wheel (front view) around 0,0: white rim, ten colours, ticks, knob or nothing in the hub. */
export function wheelSvg(r, { hub = 'knob', rim = '#ffffff', edge = '#4a1420' } = {}) {
  const pt = (a, q) => `${f(Math.cos(a) * r * q)} ${f(Math.sin(a) * r * q)}`;
  const seg = ROULETTE_COLORS.map((c, i) => {
    const a0 = ((i - 0.5) / 10) * Math.PI * 2 - Math.PI / 2;
    const a1 = a0 + Math.PI / 5;
    return `<path d="M${pt(a0, 0.92)}A${f(r * 0.92)} ${f(r * 0.92)} 0 0 1 ${pt(a1, 0.92)}L${pt(a1, 0.52)}A${f(r * 0.52)} ${f(r * 0.52)} 0 0 0 ${pt(a0, 0.52)}Z" fill="${c}"/>`;
  }).join('');
  const seams = ROULETTE_COLORS.map((_, i) => {
    const a = ((i + 0.5) / 10) * Math.PI * 2 - Math.PI / 2;
    return `M${pt(a, 0.52)}L${pt(a, 0.92)}`;
  }).join('');
  const posts = ROULETTE_COLORS.map((_, i) => {
    const a = ((i + 0.5) / 10) * Math.PI * 2 - Math.PI / 2;
    return `<circle cx="${f(Math.cos(a) * r * 0.965)}" cy="${f(Math.sin(a) * r * 0.965)}" r="${f(r * 0.026)}" fill="#ffd21f" stroke="${edge}" stroke-width="${f(r * 0.01)}"/>`;
  }).join('');
  const ticks = ROULETTE_COLORS.map((_, i) => {
    const a = ((i + 0.5) / 10) * Math.PI * 2 - Math.PI / 2;
    return `M${pt(a, 0.3)}L${pt(a, 0.45)}`;
  }).join('');
  const knob = hub === 'knob' ? `<circle r="${f(r * 0.21)}" fill="#e9e6f4" stroke="#b7b1cf" stroke-width="${f(r * 0.025)}"/><circle cx="${f(-r * 0.05)}" cy="${f(-r * 0.06)}" r="${f(r * 0.09)}" fill="#fff"/>` : hub === 'paw' ? `<path d="${pawPath(r * 0.3)}" transform="translate(0 ${f(-r * 0.02)})" fill="#e8202a"/>` : '';
  return `<circle r="${f(r * 1.035)}" fill="${edge}"/><circle r="${r}" fill="${rim}"/>${seg}<path d="${seams}" stroke="#fff" stroke-width="${f(r * 0.02)}"/><circle r="${f(r * 0.52)}" fill="#fff" stroke="#ece8f6" stroke-width="${f(r * 0.02)}"/>${hub === 'knob' ? `<path d="${ticks}" stroke="#4a3f5c" stroke-width="${f(r * 0.045)}" stroke-linecap="round"/>` : ''}${knob}${posts}<path d="M${f(-r * 0.8)} ${f(-r * 0.36)}A${f(r * 0.88)} ${f(r * 0.88)} 0 0 1 ${f(-r * 0.1)} ${f(-r * 0.87)}" fill="none" stroke="#fff" stroke-width="${f(r * 0.05)}" stroke-linecap="round" opacity=".55"/>`;
}

/** viewBox of the whole logo. */
export const LOGO_VIEW = Object.freeze({ w: 1000, h: 640 });

/** Four letters: [dx, dy, rotation, scale] — a hop from left to right. */
const HOP = [
  [6, 10, -7, 1.0],
  [2, -22, 4, 1.06],
  [-2, 14, -4, 1.0],
  [-6, -14, 6, 1.06],
];

/**
 * The logo as an <svg> string. `ribbon` false → no subtitle, `wheel` false → lettering only (small sizes), `title` = accessible name.
 * Letters are `<g class="lg-l" style="--i:n">` (css hop animation with `.logo.play`), the wheel is `.lg-wheel` (spins).
 */
export function logoSvg({ ribbon = true, wheel = true, cls = 'logo', title = '인생게임' } = {}) {
  const id = `lg${++uid}`;
  const o = LETTERING['인생게임'];
  const size = 280;
  const k = size / 1000;
  const CY = wheel ? 300 : 210;
  const H = ribbon ? LOGO_VIEW.h : wheel ? 560 : 420;
  const letters = o.glyphs.map(([x, w, d], i) => {
    const [dx, dy, rot, sc] = HOP[i % HOP.length];
    const cx = 500 + (x + w / 2 - o.w / 2) * k * 0.99 + dx;
    return { d, i, t: `translate(${f(cx)} ${f(CY + dy)}) rotate(${rot}) scale(${(k * sc).toFixed(4)}) translate(${f(-w / 2)} 360)` };
  });
  const blob = (l, stroke, width, dy = 0) => `<path transform="translate(0 ${dy}) ${l.t}" d="${l.d}" fill="${stroke}" stroke="${stroke}" stroke-width="${f(width / k)}" stroke-linejoin="round"/>`;
  const layer = (stroke, width, dy = 0) => letters.map((l) => `<g class="lg-l" style="--i:${l.i}">${blob(l, stroke, width, dy)}</g>`).join('');
  // letters overlap like stickers: each one brings its own white outline
  const face = letters.map((l) => `<g class="lg-l" style="--i:${l.i}">${blob(l, '#ffffff', 40)}<path transform="${l.t}" d="${l.d}" fill="url(#${id}f)" stroke="url(#${id}f)" stroke-width="${f(11 / k)}" stroke-linejoin="round"/><g clip-path="url(#${id}c${l.i})"><path transform="${l.t} translate(500 -360) scale(1 .82)" d="M-620 -90Q0 90 620 -90V-620H-620Z" fill="#fff" opacity=".26"/></g></g>`).join('');
  const clips = letters.map((l) => `<clipPath id="${id}c${l.i}"><path transform="${l.t}" d="${l.d}"/></clipPath>`).join('');
  const s = LETTERING['호야·봄이의 인생 방송국'];
  const sk = 50 / 1000;
  const sub = s.glyphs.map(([x, , d]) => `<path transform="translate(${f(500 + (x - s.w / 2) * sk)} 579) scale(${sk})" d="${d}"/>`).join('');
  const rw = (s.w * sk) / 2 + 56;
  const L = 500 - rw;
  const R = 500 + rw;
  const band = ribbon
    ? `<g class="lg-ribbon"><path d="M${f(L - 58)} 540L${f(L + 40)} 540V612L${f(L - 58)} 612L${f(L - 30)} 576Z M${f(R + 58)} 540L${f(R - 40)} 540V612L${f(R + 58)} 612L${f(R + 30)} 576Z" fill="#1d3fa8" stroke="#4a1420" stroke-width="10" stroke-linejoin="round"/><rect x="${f(L)}" y="522" width="${f(rw * 2)}" height="78" rx="20" fill="#2f5fe0" stroke="#4a1420" stroke-width="10"/><rect x="${f(L + 9)}" y="531" width="${f(rw * 2 - 18)}" height="26" rx="13" fill="#fff" opacity=".2"/><g fill="#fff">${sub}</g></g>`
    : '';
  const paw = `<g transform="translate(866 ${CY - 178}) rotate(18)"><path d="${pawPath(50)}" fill="#4a1420" stroke="#4a1420" stroke-width="34" stroke-linejoin="round"/><path d="${pawPath(50)}" fill="#fff" stroke="#fff" stroke-width="16" stroke-linejoin="round"/><path d="${pawPath(50)}" fill="#ff5fa8"/></g>`;
  const twinkles = [[112, CY - 150, 34], [182, CY - 206, 17], [930, CY + 92, 24]].map(([x, y, r], i) => `<path class="lg-spark" style="--i:${i}" d="${sparkPath(x, y, r, 0.14)}" fill="#fff36b" stroke="#4a1420" stroke-width="7" stroke-linejoin="round" paint-order="stroke"/>`).join('');
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" class="${cls}" viewBox="0 0 ${LOGO_VIEW.w} ${H}" role="img" aria-label="${title}"><defs><linearGradient id="${id}f" gradientUnits="objectBoundingBox" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffe93b"/><stop offset=".36" stop-color="#ffb515"/><stop offset=".62" stop-color="#ff5a1f"/><stop offset="1" stop-color="#e5122c"/></linearGradient>${clips}</defs>` +
    (wheel ? `<g transform="translate(500 ${CY - 24})"><g class="lg-wheel">${wheelSvg(256)}</g></g>` : '') +
    layer('#4a1420', 66, 12) + layer('#4a1420', 66) + face + paw + twinkles + band +
    '</svg>'
  );
}

/** `<span class="gx-logo">` around the svg; `size` = css width. `play` → letters hop in, the wheel turns slowly. */
export function logoHtml({ size = 'min(560px, 86vw)', play = true, ...opts } = {}) {
  return `<span class="gx-logo${play ? ' play' : ''}" style="width:${typeof size === 'number' ? `${size}px` : size}">${logoSvg(opts)}</span>`;
}

/** Small round emblem: rainbow wheel with a red paw in the hub (favicon, loading, 「결과 집계 중」). */
export function emblemSvg({ cls = 'emblem', title = '' } = {}) {
  return `<svg xmlns="http://www.w3.org/2000/svg" class="${cls}" viewBox="-106 -106 212 212"${title ? ` role="img" aria-label="${title}"` : ' aria-hidden="true"'}>${wheelSvg(100, { hub: 'paw' })}</svg>`;
}
