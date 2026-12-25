// Our own glossy "Fluent-like" objects for the tile pictures (SVG fragments in a 512 × 512 box). Things Fluent Emoji does not have:
// Korean temple hall, 돌하르방, thatched cottage jars, blue / red cards, treasure chest, signpost, goal gate, roulette, chimera …
let uid = 0;
/** Linear (default top → bottom) or radial gradient def + its url(). */
export function grad(stops, { x1 = 0, y1 = 0, x2 = 0, y2 = 1, r = null, cx = 0.35, cy = 0.28 } = {}) {
  const id = `g${++uid}`;
  const st = stops.map((c, i) => (Array.isArray(c) ? `<stop offset="${c[0]}" stop-color="${c[1]}"${c[2] != null ? ` stop-opacity="${c[2]}"` : ''}/>` : `<stop offset="${(i / (stops.length - 1)).toFixed(3)}" stop-color="${c}"/>`)).join('');
  const def = r ? `<radialGradient id="${id}" cx="${cx}" cy="${cy}" r="${r}">${st}</radialGradient>` : `<linearGradient id="${id}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}">${st}</linearGradient>`;
  return { def: `<defs>${def}</defs>`, url: `url(#${id})` };
}
const G = (stops, o, body) => {
  const g = grad(stops, o);
  return g.def + body(g.url);
};
export const at = (x, y, k, body, rot = 0) => `<g transform="translate(${x} ${y}) rotate(${rot}) scale(${k})">${body}</g>`;
const gloss = (d, o = 0.35) => `<path d="${d}" fill="#fff" opacity="${o}"/>`;

/** The ten colours of our roulette, 1 → 10. */
export const RAINBOW = ['#ffd21f', '#ff9415', '#f0322b', '#e5208a', '#8b2fd0', '#3a37b8', '#1f74e8', '#1fb5ee', '#23b35c', '#9bd31e'];

/** Roulette wheel seen from the front, centre 0,0, radius r. */
export function wheel(r, { ring = 0.36, knob = true, rim = '#ffffff', numbers = null } = {}) {
  const seg = RAINBOW.map((c, i) => {
    const a0 = ((i - 0.5) / 10) * Math.PI * 2 - Math.PI / 2;
    const a1 = ((i + 0.5) / 10) * Math.PI * 2 - Math.PI / 2;
    const p = (a, q) => `${(Math.cos(a) * r * q).toFixed(1)} ${(Math.sin(a) * r * q).toFixed(1)}`;
    return `<path d="M${p(a0, 0.94)} A${r * 0.94} ${r * 0.94} 0 0 1 ${p(a1, 0.94)} L${p(a1, 0.94 - ring)} A${r * (0.94 - ring)} ${r * (0.94 - ring)} 0 0 0 ${p(a0, 0.94 - ring)}Z" fill="${c}"/>`;
  }).join('');
  const ticks = RAINBOW.map((_, i) => {
    const a = ((i + 0.5) / 10) * Math.PI * 2 - Math.PI / 2;
    return `<path d="M${(Math.cos(a) * r * 0.27).toFixed(1)} ${(Math.sin(a) * r * 0.27).toFixed(1)} L${(Math.cos(a) * r * 0.48).toFixed(1)} ${(Math.sin(a) * r * 0.48).toFixed(1)}" stroke="#3a2f45" stroke-width="${r * 0.045}" stroke-linecap="round"/>`;
  }).join('');
  const k = knob
    ? G(['#ffffff', '#d9d6e6', '#a9a5c0'], { r: 0.8 }, (u) => `<circle r="${r * 0.2}" fill="${u}" stroke="#8f8aa8" stroke-width="${r * 0.02}"/><circle cx="${-r * 0.06}" cy="${-r * 0.07}" r="${r * 0.05}" fill="#fff"/>`)
    : '';
  return G(['#ffffff', '#e6e3f0'], {}, (u) => `<circle r="${r}" fill="${rim}"/><circle r="${r}" fill="none" stroke="#c9c4da" stroke-width="${r * 0.03}"/><circle r="${r * (0.94 - ring)}" fill="${u}"/>${seg}<circle r="${r * (0.94 - ring)}" fill="none" stroke="#fff" stroke-width="${r * 0.025}"/>${ticks}${k}${numbers ? numbers(r) : ''}`);
}

export const cloud = (x, y, k, c = '#fff', o = 1) => `<path transform="translate(${x} ${y}) scale(${k})" opacity="${o}" d="M-60 20 a24 24 0 0 1 4 -47 a34 34 0 0 1 62 -14 a28 28 0 0 1 46 22 a21 21 0 0 1 2 39Z" fill="${c}"/>`;
export const star4 = (x, y, r, c = '#fff', o = 1) => `<path transform="translate(${x} ${y}) scale(${r})" opacity="${o}" d="M0 -1 Q.14 -.14 1 0 Q.14 .14 0 1 Q-.14 .14 -1 0 Q-.14 -.14 0 -1Z" fill="${c}"/>`;

/** Blue 보유 card behind, red 사용 card in front (our two card colours). Front card centre = (270, 270). */
export function cards() {
  const card = (c, x, y, rot, glyph) =>
    `<g transform="translate(${x} ${y}) rotate(${rot})">${G(c, { x2: 0.6 }, (u) => `<rect x="-104" y="-146" width="208" height="292" rx="34" fill="#fff"/><rect x="-104" y="-146" width="208" height="292" rx="34" fill="none" stroke="#000" stroke-opacity=".14" stroke-width="5"/><rect x="-86" y="-128" width="172" height="256" rx="22" fill="${u}"/>`)}${gloss('M-86 -106 a22 22 0 0 1 22 -22 h128 a22 22 0 0 1 22 22 v34 q-90 60 -172 26Z', 0.22)}${glyph}</g>`;
  return card(['#6fb7ff', '#2f6df0', '#2447c4'], 196, 262, -14, star4(-54, -96, 22, '#fff', 0.9)) + card(['#ff8d7c', '#f0384a', '#c41d5b'], 300, 270, 9, star4(58, -98, 20, '#fff', 0.9) + star4(-60, 102, 14, '#fff', 0.7));
}

/** Open treasure chest with gold; face area = the front plank, centre (256, 352). */
export function chest() {
  return (
    G(['#fff7a8', '#ffd21f', '#ff9d00'], { r: 0.75, cy: 0.6, cx: 0.5 }, (u) => `<ellipse cx="256" cy="232" rx="168" ry="70" fill="${u}"/>`) +
    G(['#a8602c', '#7a3f18'], {}, (u) => `<path d="M86 214 Q92 84 256 84 Q420 84 426 214 L392 236 Q256 190 120 236Z" fill="${u}"/>`) +
    `<path d="M126 206 Q134 116 256 116 Q378 116 386 206 Q256 168 126 206Z" fill="#4b210c"/>` +
    G(['#ffe27a', '#f2a200'], {}, (u) => `<path d="M86 214 Q92 84 256 84 Q420 84 426 214 l-28 14 Q392 112 256 112 Q120 112 114 228Z" fill="${u}"/><path d="M232 85 h48 v32 h-48Z" fill="${u}"/>`) +
    [[150, 226, 34], [212, 206, 40], [290, 200, 42], [356, 222, 36], [252, 236, 36], [320, 242, 32], [186, 246, 30]].map(([x, y, r]) => G(['#fff3a0', '#ffc91c', '#e58a00'], { r: 0.8 }, (u) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${u}" stroke="#d98600" stroke-width="4"/><circle cx="${x}" cy="${y}" r="${r * 0.62}" fill="none" stroke="#fff1a6" stroke-width="5" opacity=".9"/>`)).join('') +
    `<g transform="translate(214 178)"><path d="M-30 0 L0 -26 L30 0 L0 40Z" fill="#46d3ff"/><path d="M-30 0 L0 -26 L30 0Z" fill="#bff3ff"/></g><circle cx="330" cy="176" r="24" fill="#ff4d7d"/><circle cx="322" cy="168" r="8" fill="#fff" opacity=".8"/>` +
    G(['#c27638', '#8f4d1f'], {}, (u) => `<path d="M82 240 h348 l-14 176 a30 30 0 0 1 -30 28 h-260 a30 30 0 0 1 -30 -28Z" fill="${u}"/>`) +
    G(['#ffe98e', '#ffc21f', '#e28a00'], {}, (u) => `<path d="M72 232 h368 a10 10 0 0 1 10 10 v24 a10 10 0 0 1 -10 10 h-368 a10 10 0 0 1 -10 -10 v-24 a10 10 0 0 1 10 -10Z" fill="${u}"/><path d="M82 276 h40 l12 168 h-8 a30 30 0 0 1 -30 -28Z M430 276 h-40 l-12 168 h8 a30 30 0 0 0 30 -28Z" fill="${u}"/><rect x="230" y="222" width="52" height="64" rx="14" fill="${u}" stroke="#c97800" stroke-width="5"/>`) +
    `<circle cx="256" cy="248" r="9" fill="#7a3f18"/><path d="M252 250 h8 l4 22 h-16Z" fill="#7a3f18"/>`
  );
}

/** 산사: a tiled-roof temple hall (팔작지붕 + 단청) in front of a green peak, stone lantern left. Face on the wall centre (256, 356). */
export function temple() {
  return (
    G(['#8ed27a', '#3c9a5b'], {}, (u) => `<path d="M30 420 Q110 150 190 168 Q240 60 306 150 Q392 130 482 420Z" fill="${u}"/>`) +
    `<path d="M190 168 Q240 60 306 150 Q280 190 254 158 Q222 198 190 168Z" fill="#fff" opacity=".9"/>` +
    G(['#cfc6b8', '#988e80'], {}, (u) => `<rect x="84" y="424" width="344" height="34" rx="10" fill="${u}"/>`) +
    G(['#fff4dd', '#f4d9a8'], {}, (u) => `<rect x="116" y="292" width="280" height="136" fill="${u}"/>`) +
    G(['#ef5a44', '#b92c2c'], {}, (u) => `<rect x="104" y="284" width="30" height="146" rx="6" fill="${u}"/><rect x="378" y="284" width="30" height="146" rx="6" fill="${u}"/>`) +
    // dancheong beam: green with coloured dots
    `<rect x="96" y="272" width="320" height="30" rx="6" fill="#1f9d78"/>${[0, 1, 2, 3, 4, 5, 6, 7].map((i) => `<circle cx="${120 + i * 39}" cy="287" r="9" fill="${['#ffd21f', '#ff6f91', '#7ad7ff'][i % 3]}"/><circle cx="${120 + i * 39}" cy="287" r="4" fill="#fff"/>`).join('')}` +
    G(['#6d7a94', '#3d4760', '#2b3247'], {}, (u) => `<path d="M34 268 Q104 244 150 168 L362 168 Q408 244 478 268 Q484 292 458 290 Q256 256 54 290 Q28 292 34 268Z" fill="${u}"/>`) +
    [0, 1, 2, 3, 4, 5, 6].map((i) => `<path d="M${168 + i * 29} 172 Q${148 + i * 36} 226 ${104 + i * 50.7} ${264 - Math.abs(i - 3) * -2}" fill="none" stroke="#8f9cb8" stroke-width="7" stroke-linecap="round" opacity=".75"/>`).join('') +
    G(['#5b6780', '#343d54'], {}, (u) => `<path d="M136 176 Q132 150 156 148 L356 148 Q380 150 376 176Z" fill="${u}"/><circle cx="148" cy="156" r="15" fill="${u}"/><circle cx="364" cy="156" r="15" fill="${u}"/>`) +
    `<circle cx="148" cy="156" r="7" fill="#ffd21f"/><circle cx="364" cy="156" r="7" fill="#ffd21f"/>`
  );
}

/** 돌하르방 (Jeju stone grandfather) on the beach with two tangerines — it already is a face: hat (0..), eyes at (256, 226). */
export function harubang() {
  const basalt = ['#a7adb8', '#767d8c', '#555b6b'];
  return (
    G(basalt, { r: 0.85 }, (u) => `<path d="M128 452 Q120 330 152 300 Q140 250 150 200 L362 200 Q372 250 360 300 Q392 330 384 452Z" fill="${u}"/>`) +
    G(['#8f96a4', '#5f6677'], { r: 0.9 }, (u) => `<path d="M146 176 Q150 66 256 66 Q362 66 366 176Z" fill="${u}"/><rect x="118" y="160" width="276" height="44" rx="22" fill="${u}"/>`) +
    gloss('M172 150 Q184 92 246 86 Q206 104 198 150Z', 0.35) +
    [[176, 330, 7], [332, 420, 8], [206, 432, 6], [344, 300, 5], [300, 118, 7], [226, 126, 5], [166, 400, 5]].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#4b5160" opacity=".55"/>`).join('') +
    // hands on the belly
    `<path d="M150 372 Q196 344 244 372 Q254 386 240 396 Q196 388 152 404Z" fill="#8b92a1" stroke="#565d6d" stroke-width="7" stroke-linejoin="round"/><path d="M362 396 Q316 372 270 398 Q260 412 274 422 Q318 414 360 428Z" fill="#8b92a1" stroke="#565d6d" stroke-width="7" stroke-linejoin="round"/>` +
    // big flat nose
    `<path d="M238 226 Q256 210 274 226 L286 268 Q256 286 226 268Z" fill="#8b92a1" stroke="#565d6d" stroke-width="6" stroke-linejoin="round"/>`
  );
}

/** Three-way signpost: pink 단짝 / teal 일 / gold 보물 arrow boards. */
export function signpost() {
  const board = (y, dir, c, icon) =>
    G(c, {}, (u) => `<path d="${dir > 0 ? `M96 ${y} h250 l58 40 l-58 40 h-250 a14 14 0 0 1 -14 -14 v-52 a14 14 0 0 1 14 -14Z` : `M416 ${y} h-250 l-58 40 l58 40 h250 a14 14 0 0 0 14 -14 v-52 a14 14 0 0 0 -14 -14Z`}" fill="${u}" stroke="#fff" stroke-width="9" stroke-linejoin="round"/>`) + icon;
  return (
    G(['#b9793f', '#7d4a1f'], { x2: 1, y2: 0 }, (u) => `<rect x="238" y="70" width="38" height="390" rx="16" fill="${u}"/>`) +
    `<ellipse cx="257" cy="460" rx="92" ry="20" fill="#5fc43c"/><path d="M190 456 q10 -34 20 0 q8 -44 22 0 q12 -30 18 0Z" fill="#46a62a"/>` +
    board(92, 1, ['#ff9fe0', '#f04fb4'], `<path transform="translate(214 132) scale(26)" d="M0 .95 C-1.3 .1 -1.15 -.95 -.5 -.95 C-.15 -.95 0 -.65 0 -.5 C0 -.65 .15 -.95 .5 -.95 C1.15 -.95 1.3 .1 0 .95Z" fill="#fff"/>`) +
    board(192, -1, ['#6ff0dc', '#12b5a0'], `<g transform="translate(296 232)" fill="#fff"><rect x="-34" y="-16" width="68" height="42" rx="9"/><path d="M-14 -16 v-12 h28 v12" fill="none" stroke="#fff" stroke-width="9"/><rect x="-7" y="-2" width="14" height="13" rx="3" fill="#12b5a0"/></g>`) +
    board(292, 1, ['#ffe066', '#f0a400'], `<circle cx="214" cy="332" r="26" fill="#fff"/><path d="M202 322 l6 22 l6 -18 l6 18 l6 -22 M200 332 h28" fill="none" stroke="#f0a400" stroke-width="5" stroke-linejoin="round" stroke-linecap="round"/>`)
  );
}

/** Two lanes joining into one arrow. */
export function mergeArrows() {
  const a = (d, c) => `<path d="${d}" fill="none" stroke="${c}" stroke-width="66" stroke-linecap="round" stroke-linejoin="round"/>`;
  return (
    a('M120 430 V372 Q120 300 200 276 L256 256', '#ff7fd0') + a('M392 430 V372 Q392 300 312 276 L256 256', '#ffc21f') +
    G(['#7ff2df', '#12b5a0'], {}, (u) => `<path d="M223 440 V214 H168 Q148 214 160 196 L242 82 Q256 64 270 82 L352 196 Q364 214 344 214 H289 V440 Q289 456 256 456 Q223 456 223 440Z" fill="${u}"/>`) +
    gloss('M236 100 Q256 72 262 92 L200 192 H180Z', 0.4)
  );
}

/** Goal arch: rainbow over two pillars with bunting + checkered band. Free middle for a star. */
export function goalArch() {
  const arc = (r, w, c) => `<path d="M${256 - r} 330 A${r} ${r} 0 0 1 ${256 + r} 330" fill="none" stroke="${c}" stroke-width="${w}"/>`;
  return (
    arc(202, 27, '#f0322b') + arc(177, 27, '#ff9415') + arc(152, 27, '#ffd21f') + arc(127, 27, '#23b35c') + arc(102, 27, '#1fb5ee') +
    [54, 458].map((x) => G(['#ffffff', '#cdd3e6'], { x2: 1, y2: 0 }, (u) => `<rect x="${x - 34}" y="318" width="68" height="142" rx="12" fill="${u}"/><rect x="${x - 42}" y="300" width="84" height="30" rx="12" fill="#ffc21f"/><rect x="${x - 42}" y="444" width="84" height="26" rx="12" fill="#ffc21f"/>`)).join('') +
    [0, 1, 2, 3, 4, 5, 6, 7].map((i) => `<rect x="${102 + i * 38.5}" y="${432}" width="38.5" height="20" fill="${i % 2 ? '#2b2b33' : '#fff'}"/><rect x="${102 + i * 38.5}" y="${452}" width="38.5" height="20" fill="${i % 2 ? '#fff' : '#2b2b33'}"/>`).join('')
  );
}

/** Purple chimera head (토벌): horns, one fang grin — the family of ui/worldArt.js monsters. Face area centre (256, 300). */
export function chimera() {
  return (
    G(['#fff0c2', '#e8b04a'], {}, (u) => `<path d="M150 190 Q86 150 104 62 Q168 92 206 166Z" fill="${u}"/><path d="M362 190 Q426 150 408 62 Q344 92 306 166Z" fill="${u}"/>`) +
    G(['#ff8ac4', '#e0439a'], {}, (u) => `<path d="M232 124 Q216 74 256 52 Q252 84 292 78 Q276 100 284 130Z" fill="${u}"/>`) +
    G(['#b78bff', '#7a44d8', '#5a2bb0'], { r: 0.9 }, (u) => `<path d="M256 116 C392 112 442 216 430 318 C420 420 344 452 256 452 C168 452 92 420 82 318 C70 216 120 112 256 116Z" fill="${u}"/>`) +
    gloss('M136 214 Q170 146 250 140 Q178 172 160 236Z', 0.35) +
    [[116, 330, 16], [396, 330, 16], [140, 380, 11], [372, 384, 12]].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#5426a8" opacity=".55"/>`).join('')
  );
}
/** Mean but silly monster face: slanted white eyes + fang grin. */
export function chimeraFace(cx = 256, cy = 290) {
  return `<g transform="translate(${cx} ${cy})"><path d="M-116 -44 L-34 -14 Q-40 44 -82 40 Q-122 30 -116 -44Z" fill="#fff" stroke="#3b1a70" stroke-width="7" stroke-linejoin="round"/><path d="M116 -44 L34 -14 Q40 44 82 40 Q122 30 116 -44Z" fill="#fff" stroke="#3b1a70" stroke-width="7" stroke-linejoin="round"/><circle cx="-66" cy="10" r="15" fill="#3b1a40"/><circle cx="66" cy="10" r="15" fill="#3b1a40"/><circle cx="-71" cy="4" r="5" fill="#fff"/><circle cx="61" cy="4" r="5" fill="#fff"/><path d="M-84 74 Q0 116 84 74 Q74 138 0 140 Q-74 138 -84 74Z" fill="#6d1238" stroke="#3b1a70" stroke-width="7" stroke-linejoin="round"/><path d="M-62 86 L-40 122 L-26 93Z M62 86 L40 122 L26 93Z" fill="#fff"/><ellipse cx="0" cy="130" rx="26" ry="9" fill="#ff7f9f"/></g>`;
}

/** 사스마타 (two-pronged capture pole) from (x, y) up along the rotation. */
export const sasumata = (x, y, rot, len = 360) => `<g transform="translate(${x} ${y}) rotate(${rot})"><rect x="-9" y="${-len}" width="18" height="${len}" rx="9" fill="#a56a32"/><path d="M-52 ${-len - 92} Q-60 ${-len} 0 ${-len} Q60 ${-len} 52 ${-len - 92}" fill="none" stroke="#c8d2e6" stroke-width="22" stroke-linecap="round"/><path d="M-52 ${-len - 92} q-20 -4 -26 -20 M52 ${-len - 92} q20 -4 26 -20" fill="none" stroke="#c8d2e6" stroke-width="16" stroke-linecap="round"/><rect x="-15" y="${-len - 12}" width="30" height="40" rx="8" fill="#e8b04a"/></g>`;

/** Pile of ₩ coins, centre (x, y), radius r. */
export const coin = (x, y, r, mark = true) =>
  G(['#fff6b0', '#ffd021', '#f09a00'], { r: 0.85 }, (u) => `<g transform="translate(${x} ${y})"><circle r="${r}" cy="${r * 0.12}" fill="#c97400"/><circle r="${r}" fill="${u}"/><circle r="${r * 0.76}" fill="none" stroke="#e08a00" stroke-width="${r * 0.08}"/>${mark ? `<path d="M${-r * 0.4} ${-r * 0.3} L${-r * 0.2} ${r * 0.34} L0 ${-r * 0.2} L${r * 0.2} ${r * 0.34} L${r * 0.4} ${-r * 0.3} M${-r * 0.5} ${r * 0.02} H${r * 0.5}" fill="none" stroke="#b86800" stroke-width="${r * 0.13}" stroke-linecap="round" stroke-linejoin="round"/>` : ''}<path d="M${-r * 0.6} ${-r * 0.42} A${r * 0.74} ${r * 0.74} 0 0 1 ${r * 0.1} ${-r * 0.72}" fill="none" stroke="#fff" stroke-width="${r * 0.1}" stroke-linecap="round" opacity=".9"/></g>`);

/** ₩10,000 banknote. */
export const note = (x, y, rot, k = 1) =>
  at(x, y, k, G(['#9be36d', '#3fae4e'], {}, (u) => `<rect x="-130" y="-64" width="260" height="128" rx="14" fill="${u}"/><rect x="-116" y="-50" width="232" height="100" rx="8" fill="none" stroke="#e9ffd9" stroke-width="6"/><circle r="34" fill="#e9ffd9"/><path d="M-18 -13 L-9 15 L0 -9 L9 15 L18 -13 M-22 1 H22" fill="none" stroke="#2f8f42" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/><circle cx="-88" cy="0" r="10" fill="#e9ffd9"/><circle cx="88" cy="0" r="10" fill="#e9ffd9"/>`), rot);

/** 장독 (Korean jar). */
export const jar = (x, y, k) => at(x, y, k, G(['#a9623a', '#6d341c'], { r: 0.95 }, (u) => `<path d="M-46 -40 Q-72 10 -40 62 H40 Q72 10 46 -40Z" fill="${u}"/><path d="M-54 -42 Q0 -84 54 -42 Q56 -30 0 -30 Q-56 -30 -54 -42Z" fill="#8d4c2a"/><circle cy="-66" r="9" fill="#6d341c"/>${gloss('M-34 -14 Q-46 14 -30 40 Q-38 12 -24 -14Z', 0.4)}`));

/** Persimmon tree branch blob. */
export const persimmonTree = (x, y, k) => at(x, y, k, `<path d="M-9 90 L-5 0 L-44 -34 M-4 14 L36 -28 M0 0 L4 -60" stroke="#7a4a26" stroke-width="15" fill="none" stroke-linecap="round"/>${G(['#9bdc5b', '#4ea53a'], { r: 0.8 }, (u) => `<circle cx="-40" cy="-50" r="44" fill="${u}"/><circle cx="34" cy="-52" r="46" fill="${u}"/><circle cx="-2" cy="-92" r="48" fill="${u}"/>`)}${[[-52, -34], [-20, -84], [22, -30], [50, -70], [14, -112], [-60, -72]].map(([a, b]) => `<circle cx="${a}" cy="${b}" r="13" fill="#ff7a1f"/><circle cx="${a - 4}" cy="${b - 4}" r="4" fill="#fff" opacity=".7"/>`).join('')}`);

/** Woven basket with weeds (풀뽑기). */
export const basket = (x, y, k) => at(x, y, k, `<path d="M-60 -10 q-12 -64 -34 -74 M-26 -14 q-4 -80 -24 -104 M14 -14 q2 -90 24 -112 M50 -10 q14 -60 40 -70" stroke="#4fae35" stroke-width="18" fill="none" stroke-linecap="round"/>${G(['#e6b468', '#b3752b'], {}, (u) => `<path d="M-92 -20 H92 L70 78 Q66 92 50 92 H-50 Q-66 92 -70 78Z" fill="${u}"/>`)}<path d="M-84 14 H84 M-77 46 H77 M-52 -20 L-40 92 M0 -20 V92 M52 -20 L40 92" stroke="#93591b" stroke-width="7" fill="none"/><rect x="-100" y="-32" width="200" height="26" rx="13" fill="#f0c680" stroke="#93591b" stroke-width="5"/>`);

/** Cream house with a glossy red roof; face on the wall, centre (256, 318). */
export function house() {
  return (
    G(['#8fe06a', '#3fb24a'], {}, (u) => `<rect x="42" y="432" width="428" height="42" rx="20" fill="${u}"/>`) +
    G(['#f7a35c', '#d2743a'], {}, (u) => `<rect x="118" y="80" width="62" height="140" rx="12" fill="${u}"/><rect x="108" y="66" width="82" height="32" rx="12" fill="#ffd9a8"/>`) +
    G(['#fff6e2', '#ffe0b0', '#f8c98a'], {}, (u) => `<path d="M88 226 H424 V430 a18 18 0 0 1 -18 18 H106 a18 18 0 0 1 -18 -18Z" fill="${u}"/>`) +
    `<circle cx="256" cy="176" r="1" fill="#fff"/>` +
    G(['#ff7a5c', '#ee3440', '#c21d48'], {}, (u) => `<path d="M232 58 Q256 38 280 58 L474 226 Q488 242 474 256 Q456 272 440 258 L256 100 L72 258 Q56 272 38 256 Q24 242 38 226Z" fill="${u}"/><path d="M256 98 L430 248 H82Z" fill="${u}"/>`) +
    gloss('M238 70 Q256 54 274 70 L300 92 Q256 74 236 100 L92 224 Q70 238 62 226Z', 0.38) +
    G(['#d9f6ff', '#5cc2f5'], {}, (u) => `<circle cx="256" cy="194" r="36" fill="#fff"/><circle cx="256" cy="194" r="26" fill="${u}"/><path d="M256 168 V220 M230 194 H282" stroke="#fff" stroke-width="7"/>`) +
    G(['#a4683c', '#74421f'], {}, (u) => `<path d="M222 448 v-44 a34 34 0 0 1 68 0 v44Z" fill="${u}"/><circle cx="276" cy="424" r="5" fill="#ffd21f"/>`)
  );
}
