// Backgrounds as svg strings (pure, no DOM): the cut-in tone pattern with OUR emblem (roulette half-wheel + paw print + 「인생게임」), the
// blue star background of menus, halftone dots, the title sky. The committed files public/assets/ui/{pattern,stars,sky}.svg are made
// from these functions (`node scripts/build-ui-assets.mjs --patterns`); css uses the files (.gx-pattern, .gx-star-bg, .gx-sky).
import { LETTERING } from '../../assets/ui/lettering.js';

const f = (n) => Number(n.toFixed(1));
const svg = (w, h, body, extra = '') => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"${extra}>${body}</svg>`;
/** svg string → `url("data:…")` value for css / canvas. */
export const svgUrl = (s) => `url("data:image/svg+xml,${encodeURIComponent(s).replace(/'/g, '%27').replace(/\(/g, '%28').replace(/\)/g, '%29')}")`;
export const svgDataUri = (s) => `data:image/svg+xml,${encodeURIComponent(s)}`;

/** Paw print centred on 0,0, about 2r wide. */
export function pawPath(r = 10) {
  const e = (x, y, a, b) => `M${f((x - a) * r)} ${f(y * r)}a${f(a * r)} ${f(b * r)} 0 1 0 ${f(a * 2 * r)} 0a${f(a * r)} ${f(b * r)} 0 1 0 ${f(-a * 2 * r)} 0Z`;
  return `${e(-0.72, -0.12, 0.2, 0.27)}${e(-0.27, -0.55, 0.21, 0.29)}${e(0.27, -0.55, 0.21, 0.29)}${e(0.72, -0.12, 0.2, 0.27)}M0 ${f(-0.12 * r)}C${f(0.4 * r)} ${f(-0.12 * r)} ${f(0.66 * r)} ${f(0.34 * r)} ${f(0.52 * r)} ${f(0.62 * r)}C${f(0.38 * r)} ${f(0.88 * r)} ${f(0.14 * r)} ${f(0.7 * r)} 0 ${f(0.7 * r)}C${f(-0.14 * r)} ${f(0.7 * r)} ${f(-0.38 * r)} ${f(0.88 * r)} ${f(-0.52 * r)} ${f(0.62 * r)}C${f(-0.66 * r)} ${f(0.34 * r)} ${f(-0.4 * r)} ${f(-0.12 * r)} 0 ${f(-0.12 * r)}Z`;
}

/** 4-point soft star. */
export const sparkPath = (x, y, r, k = 0.16) => `M${f(x)} ${f(y - r)}Q${f(x + r * k)} ${f(y - r * k)} ${f(x + r)} ${f(y)}Q${f(x + r * k)} ${f(y + r * k)} ${f(x)} ${f(y + r)}Q${f(x - r * k)} ${f(y + r * k)} ${f(x - r)} ${f(y)}Q${f(x - r * k)} ${f(y - r * k)} ${f(x)} ${f(y - r)}Z`;
/** Round 5-point star (use with a thick round stroke of the same colour). */
export function starPath(x, y, r, rot = 0, inner = 0.52) {
  return `${Array.from({ length: 10 }, (_, i) => {
    const a = ((i * 36 - 90 + rot) * Math.PI) / 180;
    const q = i % 2 ? r * inner : r;
    return `${i ? 'L' : 'M'}${f(x + Math.cos(a) * q)} ${f(y + Math.sin(a) * q)}`;
  }).join('')}Z`;
}

/** One-colour emblem: half wheel with ten segments, paw in the hub, 「인생게임」 below. Centre of the wheel at (0,0), radius r. */
export function emblemPaths(r = 60) {
  const p = (a, q) => `${f(Math.cos(a) * r * q)} ${f(Math.sin(a) * r * q)}`;
  let d = '';
  for (let i = 0; i < 7; i++) {
    const a0 = Math.PI + (Math.PI * i) / 7 + 0.028;
    const a1 = Math.PI + (Math.PI * (i + 1)) / 7 - 0.028;
    d += `M${p(a0, 1)}A${r} ${r} 0 0 1 ${p(a1, 1)}L${p(a1, 0.63)}A${f(r * 0.63)} ${f(r * 0.63)} 0 0 0 ${p(a0, 0.63)}Z`;
  }
  const o = LETTERING['인생게임'];
  const k = (r * 1.96) / o.w;
  const text = o.glyphs.map(([x, , g]) => `<path transform="translate(${f(x * k - (o.w * k) / 2)} ${f(r * 0.56)}) scale(${k.toFixed(4)})" d="${g}" stroke-width="34" stroke-linejoin="round"/>`).join('');
  return `<path d="${d}"/><path transform="translate(0 ${f(-r * 0.22)})" d="${pawPath(r * 0.36)}"/>${text}`;
}

/** Repeating tone-on-tone tile (transparent: put it over the flat tone colour). Half-drop repeat, 360 × 300. */
export function patternSvg({ w = 360, h = 300, light = 0.17, dark = 0.055 } = {}) {
  const diamond = (x, y, a, b) => `<path d="M${x} ${y - b}L${x + a} ${y}L${x} ${y + b}L${x - a} ${y}Z"/>`;
  const at = (x, y, rot = -12) => `<g transform="translate(${x} ${y}) rotate(${rot})">${emblemPaths(54)}</g>`;
  const cells = [[w / 4, h / 4], [(w * 3) / 4, (h * 3) / 4]];
  const gaps = [[(w * 3) / 4, h / 4], [w / 4, (h * 3) / 4]];
  return svg(
    w,
    h,
    `<g fill="#000" opacity="${dark}">${gaps.map(([x, y]) => diamond(x, y, w / 4 + 1, h / 4 + 1)).join('')}</g>` +
      `<g fill="#fff" opacity="${light}">${cells.map(([x, y]) => at(x, y + 8)).join('')}${gaps.map(([x, y]) => `<path d="${sparkPath(x, y, 15)}"/>`).join('')}</g>`,
  );
}

/** Menu background: big soft stars + halftone corners on blue (opaque). 720 × 720, repeats. */
export function starsSvg({ size = 720, base = '#2f5fe0', star = '#4d7cf2', deep = '#2852cc' } = {}) {
  const S = size;
  const list = [[0.2, 0.18, 74, -14], [0.68, 0.3, 104, 12], [0.3, 0.62, 118, 8], [0.84, 0.78, 78, -18], [0.52, 0.9, 40, 20], [0.5, 0.06, 34, 10], [0.05, 0.44, 40, -8], [0.94, 0.52, 30, 6]];
  const stars = list
    .flatMap(([x, y, r, rot]) => [-1, 0, 1].flatMap((i) => [-1, 0, 1].map((j) => [x * S + i * S, y * S + j * S, r, rot])))
    .filter(([x, y, r]) => x > -r * 1.4 && x < S + r * 1.4 && y > -r * 1.4 && y < S + r * 1.4)
    .map(([x, y, r, rot]) => `<path d="${starPath(x, y, r, rot, 0.56)}" stroke-width="${f(r * 0.5)}"/>`)
    .join('');
  let dots = '';
  const step = S / 24;
  for (let i = 0; i < 24; i++) {
    for (let j = 0; j < 24; j++) {
      const k = (Math.cos((i / 24) * Math.PI * 2) + Math.cos((j / 24) * Math.PI * 2) + 2) / 4; // big dots around the tile corners
      const r = step * 0.46 * Math.max(0, k - 0.42) * 1.7;
      if (r > 0.8) dots += `<circle cx="${f((i + (j % 2 ? 0.5 : 0)) * step)}" cy="${f(j * step)}" r="${f(r)}"/>`;
    }
  }
  return svg(S, S, `<rect width="${S}" height="${S}" fill="${base}"/><g fill="${deep}" opacity=".55">${dots}</g><g fill="${star}" stroke="${star}" stroke-linejoin="round" opacity=".62">${stars}</g>`);
}

/** Small halftone tile (dots of one colour on transparent), for css `background`. */
export const halftoneSvg = ({ step = 14, r = 3.4, color = '#000', opacity = 0.1 } = {}) => svg(step * 2, step * 2, `<g fill="${color}" opacity="${opacity}"><circle cx="${step / 2}" cy="${step / 2}" r="${r}"/><circle cx="${step * 1.5}" cy="${step * 1.5}" r="${r}"/></g>`);

/** Puffy cloud, about 200 × 100 around (0,0): white body with a pale blue belly. */
export function cloudShape(x, y, k = 1, { body = '#ffffff', belly = '#d5efff', opacity = 1 } = {}) {
  return `<g transform="translate(${f(x)} ${f(y)}) scale(${k})" opacity="${opacity}"><path d="M-78 40A32 32 0 0 1 -84 -20A40 40 0 0 1 -26 -44A48 48 0 0 1 56 -34A34 34 0 0 1 92 26A24 24 0 0 1 78 40Z" fill="${belly}"/><path d="M-80 28A28 28 0 0 1 -82 -20A40 40 0 0 1 -26 -44A48 48 0 0 1 56 -34A34 34 0 0 1 94 18Q70 34 40 22Q14 40 -16 22Q-46 40 -80 28Z" fill="${body}"/></g>`;
}
/** Stand-alone floating cloud (decor of the title). */
export const cloudSvg = (opts = {}) => svg(220, 120, cloudShape(108, 62, 1, opts));

/** Title sky 1600 × 900 (`preserveAspectRatio` slice): blue → aqua, sun rays, rainbow, clouds, rolling hills with tiny town hints. */
export function skySvg() {
  const W = 1600;
  const H = 900;
  const rays = Array.from({ length: 16 }, (_, i) => {
    const a = ((i + 0.3) / 16) * Math.PI * 2;
    const b = a + Math.PI / 16;
    return `M800 560L${f(800 + Math.cos(a) * 1500)} ${f(560 + Math.sin(a) * 1500)}L${f(800 + Math.cos(b) * 1500)} ${f(560 + Math.sin(b) * 1500)}Z`;
  }).join('');
  const bow = ['#ff5a4d', '#ff9f2e', '#ffe14a', '#4fd06a', '#3fbdf5', '#8b6cf0']
    .map((c, i) => `<path d="M${120 + i * 34} 960A${680 - i * 34} ${680 - i * 34} 0 0 1 ${1480 - i * 34} 960" stroke="${c}"/>`)
    .join('');
  const tree = (x, y, k) => `<g transform="translate(${x} ${y}) scale(${k})"><rect x="-5" y="0" width="10" height="26" rx="4" fill="#9a6233"/><circle cy="-14" r="28" fill="#4db648"/><circle cx="-9" cy="-23" r="12" fill="#8fdc62" opacity=".8"/></g>`;
  const hut = (x, y, k, roof, wall = '#fff6e2') => `<g transform="translate(${x} ${y}) scale(${k})"><rect x="-26" y="-26" width="52" height="40" rx="5" fill="${wall}"/><path d="M-36 -22L0 -56L36 -22Z" fill="${roof}" stroke="${roof}" stroke-width="8" stroke-linejoin="round"/><rect x="-7" y="-8" width="14" height="22" rx="5" fill="#a4683c"/><rect x="11" y="-16" width="10" height="10" rx="2" fill="#7fd4ff"/></g>`;
  return svg(
    W,
    H,
    `<defs><linearGradient id="k" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1f8df0"/><stop offset=".4" stop-color="#43b4f9"/><stop offset=".72" stop-color="#82defe"/><stop offset="1" stop-color="#c6f4ff"/></linearGradient><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#b4ea55"/><stop offset="1" stop-color="#58b936"/></linearGradient><linearGradient id="q" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8fdc62"/><stop offset="1" stop-color="#3fa53c"/></linearGradient></defs>` +
      `<rect width="${W}" height="${H}" fill="url(#k)"/><path d="${rays}" fill="#fff" opacity=".12"/><g fill="none" stroke-width="35" opacity=".78">${bow}</g>` +
      [[160, 190, 1.5], [430, 90, 0.9], [1180, 110, 1.1], [1450, 230, 1.6], [1010, 60, 0.6], [60, 420, 1], [1560, 480, 1.1]].map(([x, y, k]) => cloudShape(x, y, k)).join('') +
      `<path d="M0 760Q200 640 430 720T860 700T1290 706T1600 690V900H0Z" fill="url(#q)"/>${[[120, 706, 0.8], [330, 690, 0.7], [700, 712, 0.8], [1080, 690, 0.9], [1360, 700, 0.8], [1500, 690, 0.7]].map((t) => tree(...t)).join('')}${hut(230, 700, 0.9, '#ff5a4d')}${hut(1210, 706, 0.9, '#3f8cf0')}${hut(1440, 696, 0.8, '#ff9f2e')}${hut(520, 716, 0.8, '#8b6cf0')}` +
      `<path d="M0 830Q260 730 560 800T1120 790T1600 800V900H0Z" fill="url(#g)"/>`,
    ' preserveAspectRatio="xMidYMax slice"',
  );
}

/** Confetti pieces for `.gx-confetti` (theme.css): `n` strips in party colours, positions from a tiny seeded sequence. */
export function confettiHtml(n = 60, { seed = 7, once = false } = {}) {
  const colors = ['#ffd21f', '#ff9415', '#f0322b', '#e5208a', '#8b2fd0', '#1f74e8', '#1fb5ee', '#23b35c', '#ffffff'];
  let s = seed;
  const rnd = () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
  rnd();
  const pieces = Array.from({ length: n }, (_, i) => {
    const w = 8 + rnd() * 8;
    return `<i style="--x:${f(rnd() * 100)}%;--w:${f(w)}px;--h:${f(w * (rnd() < 0.3 ? 1 : 1.6))}px;--c:${colors[i % colors.length]};--d:${f(2.2 + rnd() * 2.2)}s;--dl:${once ? f(rnd() * 0.9) : f(-rnd() * 4)}s;--dx:${f(rnd() * 160 - 80)}px;--dr:${Math.round(rnd() * 1080 - 540)}deg"></i>`;
  });
  return `<div class="gx-confetti${once ? ' once' : ''}" aria-hidden="true">${pieces.join('')}</div>`;
}
