// 아슬아슬 needle + the set pieces of 보물 / 보물 소원 / 보물섬 / 왕별 in the cut-in window (DOM; markup ui/wishArt.js, rules ui/wishCutins.js,
// css/wishes.css). Called by cutin2d.js (suspense) and cutinPanels.js (set pieces).
import { hydratePortraits } from './chara.js';
import { prizeHtml, thrillSceneHtml, tripHtml, wishedHtml } from './wishArt.js';
import { THRILL } from './wishCutins.js';

/**
 * 아슬아슬: the needle trembles over the chance bar for ~1.2 s and stops in the part of the real outcome (`plan.stop`), then `done()`.
 * @param {HTMLElement} host  @param {object} plan wishCutins.thrillPlan
 * @param {{char?: object|null, later: (fn: () => void, ms: number) => void, alive: () => boolean, audio?: object|null, done: () => void}} o
 */
export function playThrill(host, plan, { char = null, later, alive, audio = null, done }) {
  host.innerHTML = thrillSceneHtml(plan, { char });
  hydratePortraits(host);
  const scene = host.firstElementChild;
  const needle = host.querySelector('.ws-needle');
  const t0 = performance.now();
  audio?.rouletteTicks?.(THRILL.spinMs);
  const put = (x) => {
    needle.style.left = `${Math.max(1.5, Math.min(98.5, x * 100))}%`;
  };
  const step = () => {
    if (!alive()) return;
    const k = Math.min(1, (performance.now() - t0) / THRILL.spinMs);
    // swings that get smaller around the final place, with a shiver on top
    const swing = (1 - k) ** 1.4 * 0.46 * Math.sin(k * 15);
    put(plan.stop + swing + (1 - k) * 0.018 * Math.sin(k * 160));
    if (k < 1) return requestAnimationFrame(step);
    put(plan.stop);
    scene.classList.add('stopped', plan.win ? 'win' : 'miss');
    audio?.play(plan.win ? 'ding' : 'thud');
    later(done, THRILL.holdMs);
  };
  step();
}

const add = (parent, cls, html) => {
  const el = document.createElement('div');
  el.className = cls;
  el.innerHTML = html;
  parent.appendChild(el);
  hydratePortraits(el);
  return el;
};

/** Set pieces of one cut-in: a find, a wished-for treasure between the two, the 보물섬 path and bag, the festive 왕별. */
export function renderWishPanels({ $, overlay, isReduced }, spec) {
  overlay.classList.toggle('king', !!spec.king);
  const html = spec.prize ? prizeHtml(spec.prize) : spec.wished ? wishedHtml(spec.wished) : spec.trip ? tripHtml(spec.trip) : '';
  // upright phones: path + bag are too wide for half a window → they stand in the dialogue box, the sign stays over the character
  const inBox = !!spec.trip && overlay.classList.contains('portrait');
  const panel = html && !inBox ? add($.panels, 'ws-panel', html) : null; // the panel zone of the window (cutinFit.js zonePlan) centres and scales it
  if (spec.trip) {
    panel?.prepend(...$.say.childNodes); // the sign stands over path + bag: one block as wide as the space beside the character
    add($.extra, `ws-in-box${inBox ? ' on' : ''}`, html); // (shown only on an upright screen or without the panel)
  }
  if (spec.festive && !isReduced?.()) {
    const c = add($.rain, 'ws-confetti', Array.from({ length: 30 }, (_, i) => `<i style="--x:${(i * 37) % 100}%;--d:${((i * 53) % 24) / 10}s;--c:${['#ff5a36', '#ffd23f', '#35b8f2', '#f268dc', '#2ee0bd', '#8f82ea'][i % 6]};--r:${(i * 67) % 360}deg"></i>`).join(''));
    c.dataset.fx = '1';
  }
}
/** The line of the speaker goes into the dialogue box: the set piece needs the room beside the character. */
export const lineInBox = (spec) => !!spec.trip;
