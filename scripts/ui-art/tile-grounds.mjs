// What a board tile is painted on (pure svg strings, no picture): `ground-<id>` = the family colour with its UI pattern (rays, flames,
// picture frame), `over-<id>` = the plate frame with its lettering that lies over the picture (STOP plates, 출발, 골인). The committed files
// public/assets/tiles/{ground,over}-*.svg are made from these (`node scripts/build-ui-assets.mjs --grounds`); ui/tileArt.js puts the
// user's icon between the two, on the 3D atlas and in html alike.
import fs from 'node:fs';
import path from 'node:path';
import { letters } from './lettering.mjs';

const N = 512;
const f = (n) => Number(n.toFixed(1));
const svg = (body) => `<svg xmlns="http://www.w3.org/2000/svg" width="${N}" height="${N}" viewBox="0 0 ${N} ${N}">${body}</svg>`;
const radial = (id, stops, { cx = 0.5, cy = 0.5, r = 0.72 } = {}) => `<radialGradient id="${id}" cx="${cx}" cy="${cy}" r="${r}">${stops.map(([o, c, a]) => `<stop offset="${o}" stop-color="${c}"${a === undefined ? '' : ` stop-opacity="${a}"`}/>`).join('')}</radialGradient>`;
const linear = (id, stops) => `<linearGradient id="${id}" x2="0" y2="1">${stops.map(([o, c]) => `<stop offset="${o}" stop-color="${c}"/>`).join('')}</linearGradient>`;
const full = (fill) => `<rect width="${N}" height="${N}" fill="${fill}"/>`;

/** Sun rays from (cx, cy) over the whole square. */
function rays(n, fill, { cx = 256, cy = 256, r = 400, share = 0.5, rot = 0 } = {}) {
  let d = '';
  for (let i = 0; i < n; i++) {
    const a = ((i + rot) / n) * Math.PI * 2;
    const w = (Math.PI / n) * share * 2;
    d += `M${cx} ${cy}L${f(cx + Math.cos(a) * r)} ${f(cy + Math.sin(a) * r)}L${f(cx + Math.cos(a + w) * r)} ${f(cy + Math.sin(a + w) * r)}Z`;
  }
  return `<path d="${d}" fill="${fill}"/>`;
}
const spark = (x, y, r) => `M${x} ${y - r}Q${f(x + r * 0.16)} ${f(y - r * 0.16)} ${x + r} ${y}Q${f(x + r * 0.16)} ${f(y + r * 0.16)} ${x} ${y + r}Q${f(x - r * 0.16)} ${f(y + r * 0.16)} ${x - r} ${y}Q${f(x - r * 0.16)} ${f(y - r * 0.16)} ${x} ${y - r}Z`;
/** One flame tongue standing on (x, y). */
const tongue = (x, y, w, h, lean = 0) =>
  `M${f(x - w / 2)} ${y}C${f(x - w * 0.72)} ${f(y - h * 0.42)} ${f(x - w * 0.12 + lean * 0.4)} ${f(y - h * 0.5)} ${f(x + lean)} ${f(y - h)}C${f(x + w * 0.12 + lean * 0.5)} ${f(y - h * 0.62)} ${f(x + w * 0.74)} ${f(y - h * 0.44)} ${f(x + w / 2)} ${y}Z`;
/** Flames along the lower edge: a dim row behind, a bright one with a hot core in front. */
function flames() {
  const back = [[20, 150, 210, 16], [118, 120, 168, -12], [214, 110, 150, 10], [306, 110, 146, -8], [402, 124, 172, 12], [494, 150, 214, -16]];
  const front = [[0, 120, 150, 10], [70, 96, 112, -8], [150, 92, 96, 8], [232, 88, 84, -6], [306, 88, 86, 6], [386, 94, 100, -8], [458, 98, 116, 8], [516, 116, 150, -10]];
  const row = (list, k, fill, y = N) => `<path fill="${fill}" d="${list.map(([x, w, h, l]) => tongue(x, y, w * k, h * k, l * k)).join('')}"/>`;
  return row(back, 1, '#6d3f94') + row(front, 1, '#a24fd6') + row(front, 0.58, '#ff8ad8');
}
/** Zigzag star behind a shaky picture. */
function jagged(n, r0, r1, fill) {
  let d = '';
  for (let i = 0; i < n * 2; i++) {
    const a = (i / (n * 2)) * Math.PI * 2;
    const r = i % 2 ? r0 : r1;
    d += `${i ? 'L' : 'M'}${f(256 + Math.cos(a) * r)} ${f(256 + Math.sin(a) * r)}`;
  }
  return `<path d="${d}Z" fill="${fill}"/>`;
}

/** The families: one colour each, seen from far away. */
export const GROUNDS = {
  // 별: yellow plain, orange with a soft glow, red with golden rays
  'star-1': () => radial('g', [[0, '#fff3a6'], [0.62, '#ffdf3f'], [1, '#ffd21c']]) + full('url(#g)'),
  'star-2': () => radial('g', [[0, '#ffc469'], [0.6, '#ff9d2e'], [1, '#ff8a12']]) + full('url(#g)'),
  'star-3': () => radial('g', [[0, '#ff6a3c'], [1, '#e81f22']]) + radial('h', [[0, '#fff2a0', 0.95], [0.5, '#ffc93f', 0.55], [1, '#ff9d2e', 0]], { r: 0.5 }) + full('url(#g)') + rays(12, '#ff8b32') + full('url(#h)'),
  // 하트: soft pink, hot pink with rays
  'heart-1': () => radial('g', [[0, '#ffd3e4'], [0.6, '#ffa4c8'], [1, '#ff94be']]) + full('url(#g)'),
  'heart-2': () => radial('g', [[0, '#ff69ab'], [1, '#f4287d']]) + radial('h', [[0, '#ffd9ea', 0.9], [0.55, '#ff9cc8', 0.4], [1, '#ff9cc8', 0]], { r: 0.5 }) + full('url(#g)') + rays(12, '#ff6aae') + full('url(#h)'),
  // 아슬아슬: lilac with a nervous zigzag
  thrill: () => radial('g', [[0, '#d9c2f8'], [1, '#bd96ec']]) + full('url(#g)') + jagged(15, 196, 246, '#e6d6fd'),
  // 운없음: dark purple, small flames
  unlucky: () => radial('g', [[0, '#7a4f9e'], [0.55, '#553070'], [1, '#432457']], { cy: 0.42 }) + full('url(#g)') + flames(),
  // every special place: a turquoise picture card with a white inner frame
  place: () => radial('g', [[0, '#b9fbf4'], [0.55, '#4fe0de'], [1, '#17bccb']], { r: 0.62 }) + full('#0fa9bd') + '<rect x="24" y="24" width="464" height="464" rx="56" fill="#fff"/><rect x="42" y="42" width="428" height="428" rx="42" fill="url(#g)"/>',
  // plates (the frame is in `over-…`)
  stop: () => full('#dff4ff') + rays(16, '#ffffff', { cy: 236 }),
  start: () => full('#8fe3ff') + rays(16, '#c8f3ff', { cy: 236 }),
  goal: () => full('#ffe36a') + rays(16, '#fff6c2', { cy: 236 }),
  // the way back together: the rainbow road
  merge: () => ['#ff6b6b', '#ffa53c', '#ffe14d', '#6fdc6f', '#4cc3ff', '#a487ff'].map((c, i) => `<rect x="${f((i * N) / 6)}" width="${f(N / 6 + 0.6)}" height="${N}" fill="${c}"/>`).join('') + `<path d="${[150, 300, 450].map((y) => `M256 ${y - 116}L396 ${y - 10}V${y + 38}L256 ${y - 66}L116 ${y + 38}V${y - 10}Z`).join('')}" fill="#fff" opacity=".92"/>`,
};

/** Lettering with outlines, the glyphs written once (`letters` repeats them per outline). */
function lettering(id, text, { strokes, fill = '#fff', ...opts }) {
  const one = letters(text, { ...opts, fill: 'X', strokes: [] }).replaceAll(' fill="X"', '').replace('<g ', `<g id="${id}" `);
  const k = Number(/scale\(([\d.]+)\)/.exec(one)[1]);
  return `<defs>${one}</defs>${strokes.map(([w, c]) => `<use href="#${id}" fill="${c}" stroke="${c}" stroke-width="${f((w * 2) / k)}" stroke-linejoin="round"/>`).join('')}<use href="#${id}" fill="${fill}"/>`;
}

const FRAMES = { red: ['#ff5a4a', '#e8202a', '#b8101f', '#8a0d1d'], blue: ['#5aa2ff', '#1f74e8', '#1450b8', '#123a86'], gold: ['#ffdf5c', '#ffb414', '#e88a00', '#8a4300'] };
/** Thick shiny frame (even-odd: the middle stays open) + the name at the lower edge, over the picture. */
function plate(name, { frame = 'red', stop = true, size = 138, font = 'jua' } = {}) {
  const [a, b, c, dark] = FRAMES[frame];
  return (
    linear('f', [[0, a], [0.5, b], [1, c]]) +
    '<path fill="#fff" fill-rule="evenodd" d="M58 30H454A28 28 0 0 1 482 58V454A28 28 0 0 1 454 482H58A28 28 0 0 1 30 454V58A28 28 0 0 1 58 30ZM76 54A22 22 0 0 0 54 76V436A22 22 0 0 0 76 458H436A22 22 0 0 0 458 436V76A22 22 0 0 0 436 54Z"/>' +
    '<path fill="url(#f)" fill-rule="evenodd" d="M0 0H512V512H0ZM66 44A22 22 0 0 0 44 66V446A22 22 0 0 0 66 468H446A22 22 0 0 0 468 446V66A22 22 0 0 0 446 44Z"/>' +
    '<path d="M58 10H454A48 48 0 0 1 502 58V84A48 48 0 0 0 454 36H58A48 48 0 0 0 10 84V58A48 48 0 0 1 58 10Z" fill="#fff" opacity=".38"/>' +
    (stop ? lettering('s', 'STOP!', { cx: 156, cy: 90, size: 88, rotate: -9, fill: '#fff100', strokes: [[13, '#fff'], [8, '#d3101f']], tilt: 2.5 }) : '') +
    lettering('n', name, { cx: 256, cy: 414, size, font, maxWidth: 398, fill: '#fff', strokes: [[21, '#fff'], [17, dark]] })
  );
}
export const OVERS = {
  salary: () => plate('월급날'),
  stop: () => plate('갈림길'),
  island: () => plate('한방역전섬', { size: 116 }),
  start: () => plate('출발', { frame: 'blue', stop: false, size: 150 }),
  goal: () => plate('GOAL!', { frame: 'gold', stop: false, size: 140, font: 'bagel' }),
};

/** {file name: svg string} of everything. */
export function groundFiles() {
  const out = {};
  for (const [id, draw] of Object.entries(GROUNDS)) out[`ground-${id}.svg`] = svg(draw());
  for (const [id, draw] of Object.entries(OVERS)) out[`over-${id}.svg`] = svg(draw());
  return out;
}

export function buildGrounds({ out, log = console.log }) {
  fs.mkdirSync(out, { recursive: true });
  const files = groundFiles();
  for (const [name, s] of Object.entries(files)) fs.writeFileSync(path.join(out, name), s);
  log(`tile grounds: ${Object.keys(files).length} files, ${(Object.values(files).join('').length / 1024).toFixed(0)} KB`);
}
