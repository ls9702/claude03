// Title screen (contract 3.1): sky + sun rays + rainbow + drifting clouds, floating tile faces, our toy town, the logo over a slowly
// turning roulette (ui/logo.js), 호야 (left) and 봄이 (right) as hosts who follow the pointer, the roster characters waving at the bottom.
//
//   const title = createTitle($('#screen-join'), { getMeta }); title.start() / title.stop()
//
// Layers move with the pointer (`--px` / `--py` −1..1 on the scene, each layer × its own depth) and float by CSS animations; nothing
// runs while the screen is hidden. The town is a picture of our own 3D model kit (`/assets/ui/title-town.webp`, transparent sky;
// made by `scripts/render-title-town.mjs`).
import { renderChara } from './chara.js';
import { renderMc } from './mc.js';
import { moodMc, preloadMc } from './menuKit.js';
import { cloudSvg } from './patterns.js';
import { prefersReducedMotion } from './rig.js';
import { logoHtml } from './logo.js';
import { tileHtml } from './tileArt.js';
import { rosterList } from '../shared/roster.js';

export const TOWN_PICTURE = '/assets/ui/title-town.webp';

/** Floating tiles: [type, x %, y %, size (× the 1280 × 720 stage unit), tilt, depth, seconds]. Clear of the logo and the hosts. */
export const FLOAT_TILES = Object.freeze([
  ['star:3', 19.5, 6, 78, -14, 1.5, 7.2],
  ['heart', 73.5, 11, 74, 12, 1.7, 6.4],
  ['star', 7, 17, 92, 10, 2.4, 8.1],
  ['house', 92.5, 21, 90, -10, 2.2, 7.6],
  ['treasure', 19, 37, 58, 16, 1.2, 6.8],
  ['job', 81, 38, 58, -16, 1.1, 7.9],
  ['card', 61.5, 5, 46, -8, 0.8, 9.2],
  ['loss', 33.5, 3.5, 44, 10, 0.8, 8.6],
]);

const rainbowSvg = () => {
  const bands = ['#ff5a5a', '#ff9d2e', '#ffe14a', '#5fd86b', '#3db4ff', '#8a6bff'];
  return `<svg viewBox="0 0 1000 520" aria-hidden="true">${bands.map((c, i) => `<path d="M${30 + i * 22} 520A${470 - i * 22} ${470 - i * 22} 0 0 1 ${970 - i * 22} 520" fill="none" stroke="${c}" stroke-width="23"/>`).join('')}</svg>`;
};

/**
 * @param {HTMLElement} screen  `#screen-join`
 * @param {{getMeta: () => object|null}} deps
 */
export function createTitle(screen, { getMeta = () => null } = {}) {
  const scene = screen.querySelector('[data-tt="scene"]');
  const reduced = prefersReducedMotion();
  const dogs = {};
  let figures = [];
  let timers = [];
  let running = false;
  let built = false;

  function build() {
    if (built) return;
    built = true;
    screen.querySelector('[data-tt="logo"]').innerHTML = logoHtml({ size: '100%', play: !reduced });
    const clouds = [
      [4, 7, 250, 70, 0.4],
      [70, 1, 300, 84, 0.5],
      [38, 27, 170, 60, 0.3],
      [86, 27, 240, 96, 0.6],
      [-5, 33, 280, 88, 0.7],
    ];
    scene.innerHTML = `
      <div class="tt-sky"></div><div class="tt-rays"></div>
      <div class="tt-l tt-rainbow" style="--d:.35">${rainbowSvg()}</div>
      ${clouds.map(([x, y, w, s, d], i) => `<div class="tt-l tt-cloud" style="--d:${d};left:${x}%;top:${y}%;--w:${w};--s:${s}s;--o:${-i * 17}s">${cloudSvg()}</div>`).join('')}
      <div class="tt-l tt-town" style="--d:.55"><img src="${TOWN_PICTURE}" alt="" width="1920" height="825" decoding="async"></div>
      ${FLOAT_TILES.map(([t, x, y, w, r, d, s], i) => `<div class="tt-l tt-tile" data-t="${t}" style="--d:${d};left:${x}%;top:${y}%;--w:${w};--r:${r}deg;--s:${s}s;--o:${-i * 1.3}s"><i>${tileHtml(t)}</i></div>`).join('')}
      <div class="tt-cast" data-tt="cast"></div>
      <div class="tt-host l" data-tt="host-l"></div><div class="tt-host r" data-tt="host-r"></div>`;
    for (const [id, side, state] of [['hoya', 'l', { expression: 'joy', pose: 'wave' }], ['bomi', 'r', { expression: 'neutral', pose: 'wave' }]]) {
      const dog = renderMc(id, { size: 0, ...state });
      dogs[id] = dog;
      scene.querySelector(`[data-tt="host-${side}"]`).append(dog);
      preloadMc(id, { expression: 'joy', pose: 'idle' });
      preloadMc(id, { expression: 'neutral', pose: 'idle' });
    }
    if (!reduced) {
      screen.addEventListener('pointermove', (ev) => {
        if (ev.pointerType === 'touch') return;
        scene.style.setProperty('--px', ((ev.clientX / innerWidth) * 2 - 1).toFixed(3));
        scene.style.setProperty('--py', ((ev.clientY / innerHeight) * 2 - 1).toFixed(3));
      });
    }
    for (const [id, dog] of Object.entries(dogs)) {
      dog.addEventListener('pointerenter', () => running && moodMc(dog, { expression: 'joy' }));
      dog.addEventListener('pointerleave', () => running && moodMc(dog, { expression: 'neutral', pose: id === 'hoya' ? 'wave' : 'idle' }));
      dog.addEventListener('click', () => dog.talk?.(900));
    }
  }

  /** The roster along the bottom (needs /api/meta for the drawings). */
  function cast() {
    const meta = getMeta();
    const host = scene.querySelector('[data-tt="cast"]');
    if (!host || figures.length || !meta) return;
    const order = ['kurimanju', 'momonga', 'hachiware', 'chiikawa', 'usagi', 'rakko', 'shisa', 'pochette'];
    const list = rosterList(meta).slice().sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
    figures = list.map((r, i) => {
      const el = renderChara({ character: r.id, props: {} }, { size: 150, crop: 'full', meta, title: r.name });
      const slot = document.createElement('span');
      slot.className = 'tt-fig';
      slot.style.setProperty('--i', i);
      slot.append(el);
      slot.addEventListener('pointerenter', () => el.play('jump'));
      host.append(slot);
      return el;
    });
  }

  const every = (ms, fn) => timers.push(setInterval(() => !document.hidden && fn(), ms));

  return {
    dogs,
    start() {
      build();
      cast();
      if (running) return;
      running = true;
      if (reduced) return;
      let k = 0;
      every(1900, () => {
        const el = figures[(k * 3) % (figures.length || 1)];
        k++;
        el?.play(k % 4 === 0 ? 'jump' : 'wave', { times: 2 });
      });
      every(6400, () => {
        const who = Math.random() < 0.5 ? 'hoya' : 'bomi';
        moodMc(dogs[who], { expression: 'joy', pose: 'idle' });
        dogs[who].talk?.(0);
        timers.push(setTimeout(() => running && moodMc(dogs[who], { expression: 'neutral', pose: 'wave' }), 2200));
      });
    },
    stop() {
      running = false;
      for (const t of timers) {
        clearInterval(t);
        clearTimeout(t);
      }
      timers = [];
    },
    /** Hosts react (the join dialog opens, an error, a warm welcome). */
    mood(m) {
      for (const [id, s] of Object.entries(m)) moodMc(dogs[id], s);
    },
    cheer() {
      figures.forEach((f, i) => setTimeout(() => f.play('jump'), i * 60));
    },
  };
}
