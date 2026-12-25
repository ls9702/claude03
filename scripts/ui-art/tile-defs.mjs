// What every tile looks like. All drawings live in a 512 × 512 box; keep stickers inside 34…478 (outline + shadow need the rest).
import { face } from './faces.mjs';
import { letters } from './lettering.mjs';
import * as o from './objects.mjs';

/** Soft patch that repaints a part of a 3D picture (hides the "$", windows …) in the object's own colours. */
const patch = (cx, cy, rx, ry, c0, c1) => {
  const g = o.grad([[0, c0], [0.72, c1 ?? c0], [1, c1 ?? c0, 0]], { r: 0.5, cx: 0.5, cy: 0.5 });
  return `${g.def}<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="${g.url}"/>`;
};
const rectPatch = (x, y, w, h, r, stops) => {
  const g = o.grad(stops);
  return `${g.def}<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${g.url}"/>`;
};

// ---- stickers: transparent kawaii objects -------------------------------------------------------------------------------------------------

export const STICKERS = {
  // money tiles
  money: { draw: (c) => c.emoji('💰', { size: 452, y: 252 }) + patch(256, 322, 104, 118, '#f6a53c', '#f19a3a') + face('joy', { cx: 256, cy: 304, s: 66 }) },
  loss: { draw: (c) => c.emoji('💧', { size: 460, y: 250 }) + face('cry', { cx: 256, cy: 300, s: 62, blush: '#a07bff' }) },
  event: { draw: (c) => c.emoji('⭐', { size: 456, y: 262 }) + face('wink', { cx: 256, cy: 250, s: 66, blush: '#ff7a3d' }) },
  heart: { draw: (c) => c.emoji('🩷', { size: 452, y: 262 }) + face('love', { cx: 256, cy: 214, s: 74, blush: '#ff9bc4' }) },
  // work, home, cards …
  job: { draw: (c) => c.emoji('💼', { size: 440, y: 248 }) + rectPatch(212, 258, 92, 66, 8, ['#76505c', '#6d4854']) + face('proud', { cx: 256, cy: 306, s: 66, blush: '#ff9a9a' }) },
  'job-chiikawa': { draw: (c) => o.sasumata(394, 474, 0, 290) + c.emoji('🪖', { size: 380, x: 212, y: 272 }) + face('proud', { cx: 196, cy: 220, s: 48, blush: '#ff9f94' }) },
  habit: { draw: (c) => c.emoji('🎒', { size: 446, y: 256 }) + face('happy', { cx: 256, cy: 318, s: 60, blush: '#ffa3bd' }) },
  card: { draw: () => o.cards() + `<g transform="rotate(9 300 270)">${face('cheeky', { cx: 300, cy: 262, s: 48, blush: '#ffb08a' })}</g>` },
  shop: { draw: (c) => c.emoji('🛍️', { size: 440, y: 256 }) + face('happy', { cx: 196, cy: 306, s: 52, blush: '#ff8fc0' }) },
  treasure: { draw: (c) => c.emoji('💎', { size: 448, y: 250 }) + face('sparkle', { cx: 256, cy: 226, s: 64, blush: '#ff8fd0' }) + o.star4(420, 92, 34, '#fff7b0') + o.star4(96, 104, 24, '#fff7b0') },
  'treasure-chiikawa': { draw: () => o.chest() + face('sparkle', { cx: 256, cy: 338, s: 60, blush: '#ff9a6a' }) },
  house: { draw: () => o.house() + face('happy', { cx: 256, cy: 296, s: 62 }) },
  'house-chiikawa': { draw: (c) => c.emoji('🍄', { size: 456, y: 252 }) + face('smile', { cx: 256, cy: 346, s: 50 }) },
  contest: { draw: (c) => c.emoji('🏆', { size: 452, y: 248 }) + face('proud', { cx: 256, cy: 128, s: 52, blush: '#ff8d3a' }) },
  auction: { draw: (c) => c.emoji('🏺', { size: 420, x: 224, y: 254 }) + patch(224, 262, 92, 62, '#b47c48', '#ab7240') + face('sparkle', { cx: 224, cy: 244, s: 46, blush: '#ff9f7a' }) + c.emoji('🔨', { size: 250, x: 376, y: 356, rot: -8, flip: true }) },
  // STOP family (also usable without their frame)
  salary: { draw: () => o.note(322, 170, 18, 1.02) + o.note(206, 166, -16, 1.02) + o.coin(256, 312, 142, false) + face('joy', { cx: 256, cy: 292, s: 62, blush: '#ff7a3d' }) + o.star4(92, 330, 26, '#fff') },
  stop: { draw: () => o.signpost() },
  start: { draw: (c) => c.emoji('🚩', { size: 456, x: 276, y: 256 }) + face('happy', { cx: 262, cy: 192, s: 40, blush: '#ffb0a0' }) },
  goal: { draw: (c) => o.goalArch() + c.emoji('⭐', { size: 208, y: 336 }) + face('joy', { cx: 256, cy: 332, s: 31, blush: '#ff7a3d' }) },
  island: { draw: (c) => c.emoji('🏝️', { size: 440, y: 246 }) + `<g transform="translate(346 330)">${o.wheel(112, { ring: 0.4 })}</g>` + face('sparkle', { cx: 196, cy: 366, s: 30, blush: '#ff6a5a' }) },
  merge: { draw: () => o.mergeArrows() + face('omega', { cx: 256, cy: 188, s: 38, blush: '#ff9fc0' }) },
  // detours
  pass: { draw: (c) => c.emoji('🎪', { size: 452, y: 250 }) + face('happy', { cx: 256, cy: 238, s: 56 }) },
  hometown: { draw: (c) => o.persimmonTree(118, 330, 1.05) + c.emoji('🛖', { size: 380, x: 286, y: 272 }) + rectPatch(180, 304, 212, 138, 8, ['#f7e3bd', '#ecc992']) + `<rect x="180" y="300" width="16" height="146" fill="#7a4d2b"/><rect x="376" y="300" width="16" height="146" fill="#7a4d2b"/><path d="M176 306 H396" stroke="#7a4d2b" stroke-width="12"/>` + face('calm', { cx: 286, cy: 362, s: 46, blush: '#ff8f7a' }) + o.jar(108, 420, 0.62) },
  temple: { draw: () => o.temple() + face('calm', { cx: 256, cy: 346, s: 50 }) },
  jeju: { draw: (c) => o.harubang() + face('calm', { cx: 256, cy: 236, s: 60, blush: '#ff9fa8' }) + c.emoji('🍊', { size: 150, x: 108, y: 410 }) + c.emoji('🍊', { size: 120, x: 402, y: 424 }) },
  reversal: { draw: (c) => c.emoji('🎰', { size: 452, y: 252 }) + face('sparkle', { cx: 236, cy: 118, s: 42 }) },
  hunt: { draw: (c) => o.sasumata(392, 474, 0, 300) + o.at(222, 300, 0.92, `<g transform="translate(-256 -280)">${o.chimera()}${o.chimeraFace()}</g>`) },
  weed: { draw: (c) => c.emoji('🌱', { size: 452, y: 250 }) + face('shock', { cx: 256, cy: 416, s: 46, blush: '#ff9f8a' }) },
  // not tiles, but the same kind of moment (tile intro card, notices)
  club: { draw: (c) => c.emoji('⚽', { size: 440, y: 256 }) + face('happy', { cx: 256, cy: 250, s: 66 }) },
  exam: { draw: (c) => c.emoji('📝', { size: 450, y: 256 }) + face('proud', { cx: 230, cy: 240, s: 54 }) },
  news: { draw: (c) => c.emoji('📰', { size: 450, y: 256 }) + face('shock', { cx: 250, cy: 290, s: 58 }) },
  holiday: { draw: (c) => c.emoji('🧧', { size: 446, y: 256 }) + face('joy', { cx: 256, cy: 362, s: 50, blush: '#ffb0a0' }) },
  lotto: { draw: (c) => c.emoji('🎟️', { size: 450, y: 256 }) + face('sparkle', { cx: 256, cy: 240, s: 56, blush: '#ffb0d0' }) },
  gift: { draw: (c) => c.emoji('🎁', { size: 448, y: 256 }) + face('happy', { cx: 256, cy: 340, s: 58 }) },
  graduate: { draw: (c) => c.emoji('⭐', { size: 400, y: 296 }) + face('proud', { cx: 256, cy: 296, s: 58, blush: '#ff7a3d' }) + c.emoji('🎓', { size: 260, x: 262, y: 128, rot: -6 }) },
};

// ---- detour pictures: full-bleed cyan squares ---------------------------------------------------------------------------------------------

const cyan = (extra = '', c = ['#0fb8e6', '#35d6f0', '#8bf3f4']) => {
  const g = o.grad(c);
  return `${g.def}<rect width="512" height="512" fill="${g.url}"/>${extra}`;
};
const rays = (cx, cy, c = '#fff', op = 0.24, n = 12) =>
  Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    const b = a + Math.PI / n;
    return `<path d="M${cx} ${cy} L${cx + Math.cos(a) * 760} ${cy + Math.sin(a) * 760} L${cx + Math.cos(b) * 760} ${cy + Math.sin(b) * 760}Z" fill="${c}" opacity="${op}"/>`;
  }).join('');
const ground = (y, c0, c1) => {
  const g = o.grad([c0, c1]);
  return `${g.def}<path d="M0 ${y} Q140 ${y - 44} 270 ${y - 8} T512 ${y - 18} V512 H0Z" fill="${g.url}"/>`;
};
const inner = '<path fill="#fff" fill-rule="evenodd" d="M0 0H512V512H0Z M40 15A25 25 0 0 0 15 40V472A25 25 0 0 0 40 497H472A25 25 0 0 0 497 472V40A25 25 0 0 0 472 15Z"/>';
/** The sticker of another entry, drawn (with its outline) inside a picture. */
const put = async (c, id, x, y, size) => {
  const png = await c.sticker(STICKERS[id].draw(c), STICKERS[id]);
  return `<image href="data:image/png;base64,${png.toString('base64')}" x="${x - size / 2}" y="${y - size / 2}" width="${size}" height="${size}"/>`;
};

export const PICTURES = {
  pass: { draw: async (c) => cyan(rays(256, 300)) + o.star4(82, 104, 32) + o.star4(430, 120, 40) + ground(452, '#ffe27a', '#ffb937') + (await put(c, 'pass', 256, 262, 440)) + inner },
  hometown: { draw: async (c) => cyan(o.cloud(110, 100, 0.9) + o.cloud(410, 74, 0.7)) + ground(388, '#ffd76a', '#f0a92f') + ground(440, '#a7dc4f', '#5fb336') + (await put(c, 'hometown', 256, 270, 440)) + inner },
  temple: { draw: async (c) => cyan(o.cloud(96, 90, 0.9) + o.cloud(436, 120, 0.72), ['#25c2e8', '#7be9ee', '#e3fff1']) + ground(430, '#8fd86a', '#3f9f4b') + (await put(c, 'temple', 256, 262, 440)) + inner },
  jeju: { draw: async (c) => cyan(o.cloud(92, 92, 0.86) + `<path d="M250 300 Q360 150 420 168 Q470 176 560 300Z" fill="#4aa86a"/>`) + `<path d="M0 300 H512 V420 H0Z" fill="#1f9be0"/><path d="M0 330 q32 -18 64 0 t64 0 t64 0 t64 0 t64 0 t64 0 t64 0 t64 0" stroke="#fff" stroke-width="9" fill="none" opacity=".8"/>` + ground(424, '#ffe77a', '#ffc93f') + (await put(c, 'jeju', 256, 262, 440)) + inner },
  reversal: { draw: async (c) => cyan(rays(256, 256, '#fff07a', 0.5), ['#ff5fa8', '#ff7f6a', '#ffb93f']) + o.coin(82, 420, 50) + o.coin(438, 430, 42) + o.coin(436, 92, 34) + (await put(c, 'reversal', 256, 258, 430)) + inner },
  hunt: { draw: async (c) => cyan(rays(256, 300, '#fff', 0.16), ['#15a7c9', '#2fc7c6', '#7fe7b8']) + `<path d="M0 330 L46 220 L92 330 L132 200 L186 330 V512 H0Z M512 330 L470 210 L424 330 L380 190 L330 330 V512 H512Z" fill="#17806f"/>` + ground(420, '#5cc26a', '#2f8b4c') + (await put(c, 'hunt', 256, 256, 440)) + inner },
  weed: { draw: async (c) => cyan(o.cloud(100, 96, 0.86) + o.cloud(420, 80, 0.66)) + ground(330, '#b6e85a', '#66bd35') + [40, 110, 420, 476, 360].map((x, i) => `<path d="M${x} ${430 + (i % 3) * 22} q-6 -44 -26 -56 M${x} ${430 + (i % 3) * 22} q2 -56 6 -70 M${x} ${430 + (i % 3) * 22} q8 -40 28 -50" stroke="#3b9a2a" stroke-width="12" fill="none" stroke-linecap="round"/>`).join('') + (await put(c, 'weed', 214, 246, 400)) + o.basket(394, 400, 0.8) + inner },
};

// ---- STOP tiles: thick red frame + picture + lettering --------------------------------------------------------------------------------------

const frame = (pic, { stop = true, name, size = 104, font = 'jua', frameC = ['#ff5a4a', '#e8202a', '#b8101f'], bg }) => {
  const g = o.grad(frameC, { x2: 0.5 });
  const id = 'clipPic';
  return (
    `${g.def}<rect width="512" height="512" rx="58" fill="${g.url}"/><path d="M58 10 H454 a48 48 0 0 1 48 48 v26 a48 48 0 0 0 -48 -48 H58 a48 48 0 0 0 -48 48 v-26 a48 48 0 0 1 48 -48Z" fill="#fff" opacity=".38"/>` +
    `<rect x="44" y="44" width="424" height="424" rx="22" fill="#fff"/><clipPath id="${id}"><rect x="54" y="54" width="404" height="404" rx="14"/></clipPath><g clip-path="url(#${id})">${bg}${pic}</g>` +
    (stop ? letters('STOP!', { cx: 158, cy: 92, size: 86, rotate: -9, fill: '#fff100', strokes: [[13, '#fff'], [8, '#d3101f']], tilt: 2.5 }) : '') +
    letters(name, { cx: 256, cy: 408, size, font, maxWidth: 384, fill: '#fff', strokes: [[21, '#fff'], [17, '#8a0d1d'], [0.8, '#fff']], shadow: [0, 6, 'rgba(60,0,20,.55)'] })
  );
};

export const STOPS = {
  salary: { draw: (c) => frame(o.at(270, 250, 0.72, `<g transform="translate(-256 -256)">${STICKERS.salary.draw(c)}</g>`), { name: '월급날', size: 138, bg: cyan(rays(262, 250, '#fff', 0.3)) }) },
  stop: { draw: (c) => frame(o.at(290, 232, 0.66, `<g transform="translate(-256 -256)">${STICKERS.stop.draw(c)}</g>`), { name: '갈림길', size: 138, bg: cyan(o.cloud(420, 96, 0.7) + ground(372, '#a9e257', '#5fb336')) }) },
  island: { draw: (c) => frame(o.at(272, 238, 0.7, `<g transform="translate(-256 -256)">${STICKERS.island.draw(c)}</g>`), { name: '한방역전섬', size: 112, bg: cyan(rays(262, 230, '#fff07a', 0.55), ['#ff4f6a', '#ff8a3a', '#ffc93f']) }) },
  start: { draw: (c) => frame(o.at(262, 214, 0.66, `<g transform="translate(-256 -256)">${STICKERS.start.draw(c)}</g>`), { stop: false, name: '출발', size: 146, bg: cyan(rays(262, 230, '#fff', 0.3) + o.cloud(114, 110, 0.8) + o.cloud(410, 150, 0.6)) }) },
  goal: { draw: (c) => frame(o.at(256, 212, 0.74, `<g transform="translate(-256 -256)">${STICKERS.goal.draw(c)}</g>`), { stop: false, name: 'GOAL!', font: 'bagel', size: 140, bg: cyan(rays(256, 250, '#fff', 0.34), ['#2f6df0', '#35b8f2', '#a9f3ff']) }) },
};
