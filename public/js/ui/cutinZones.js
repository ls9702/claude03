// The zones of the cut-in window on the page (math and the model: cutinFit.js `zonePlan`). Every figure is measured as it is drawn — hat, ears,
// hand prop, tail — plus the reach of its motion, so that whole characters stand side by side and nothing lies on them.
//
//   measureFigure(av, actions)          → reach of one figure ({l, r, t} canvas units from the middle of its feet) + where its head is
//   standFigures({els, plan, h})        feet on the floor of the figure zone, reaction marks behind the row, name tags under the feet
//   placeRect(el, rect) / fitPanels()   an element into its zone; the set pieces scaled and centred into the panel zone
import { FULL_VIEW, rasterParts } from './chara.js';
import { ACTIONS, samplePose } from './rig.js';
import { fitInto, hangOf, placeFigures } from './cutinFit.js';

/** Middle of the feet on the character canvas (FULL_VIEW is centred on it). */
const FEET = Object.freeze({ x: FULL_VIEW.x + FULL_VIEW.w / 2, y: 1303 });
/** One-shot hops stay inside the figure zone: this much of the rig's full jump. */
export const HOP = 0.5;
const PAD = 8; // the pen's width around a measured box

/** Corners of a box turned by `deg` (clockwise, like SVG) about a pivot → its upright box. */
export function turnedBox(b, deg, [px, py]) {
  const a = (deg * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  const xs = [];
  const ys = [];
  for (const [x, y] of [[b.x, b.y], [b.x + b.w, b.y], [b.x, b.y + b.h], [b.x + b.w, b.y + b.h]]) {
    xs.push(px + (x - px) * c - (y - py) * s);
    ys.push(py + (x - px) * s + (y - py) * c);
  }
  const x0 = Math.min(...xs);
  const y0 = Math.min(...ys);
  return { x: x0, y: y0, w: Math.max(...xs) - x0, h: Math.max(...ys) - y0 };
}

/**
 * Reach of a figure while it plays `actions` (rig.js ids; loops at full strength, hops at `hop`).
 * @param {{body: object, arms?: Array<{side: 'armL'|'armR', box: object, pivot: number[]}>, hand?: {box: object, paw: number[], pivot: number[]}|null}} parts
 *   boxes {x, y, w, h} on the character canvas, the figure standing still
 */
export function motionReach({ body, arms = [], hand = null }, actions = [], { feet = FEET, hop = HOP, n = 14 } = {}) {
  let x0 = body.x;
  let x1 = body.x + body.w;
  let y0 = body.y;
  for (const id of actions) {
    const def = ACTIONS[id];
    if (!def || id === 'idle') continue;
    const intensity = def.loop ? 1 : hop;
    for (let i = 0; i < n; i++) {
      const p = samplePose(id, (def.ms * i) / n, { intensity });
      const boxes = [body, ...arms.map((a) => turnedBox(a.box, p[a.side]?.r ?? 0, a.pivot))];
      if (hand) {
        const at = turnedBox({ x: hand.paw[0], y: hand.paw[1], w: 0, h: 0 }, p.armR?.r ?? 0, hand.pivot); // the item stays almost upright
        boxes.push({ ...hand.box, x: hand.box.x + at.x - hand.paw[0], y: hand.box.y + at.y - hand.paw[1] });
      }
      const root = p.root ?? {};
      const lean = Math.abs(Math.sin(((root.r ?? 0) * Math.PI) / 180)) * 800 + Math.abs(Math.sin(((p.head?.r ?? 0) * Math.PI) / 180)) * 420;
      for (const b of boxes) {
        x0 = Math.min(x0, feet.x + (b.x - feet.x) * (root.sx ?? 1) + (root.x ?? 0) - (b === body ? lean : 0));
        x1 = Math.max(x1, feet.x + (b.x + b.w - feet.x) * (root.sx ?? 1) + (root.x ?? 0) + (b === body ? lean : 0));
        y0 = Math.min(y0, feet.y + (b.y - feet.y) * (root.sy ?? 1) + (root.y ?? 0));
      }
    }
  }
  const b = Math.max(0, body.y + body.h - feet.y - PAD); // a few px of soles stand on the line like everybody's
  return { l: Math.max(60, feet.x - x0 + PAD), r: Math.max(60, x1 - feet.x + PAD), t: Math.max(200, feet.y - y0 + PAD), b };
}

const boxOf = (g) => {
  const b = g.getBBox();
  return { x: b.x, y: b.y, w: b.width, h: b.height };
};
const pivotOf = (g) => [Number(g.dataset.px) || FEET.x, Number(g.dataset.py) || FEET.y];

/**
 * @param {HTMLElement} av  a figure of chara.js `renderCutinFigure`, standing still, on the page
 * @returns {{l: number, r: number, t: number, b: number, head: number}} b = what hangs below the feet, head = height of the plain head above the feet (reaction marks)
 */
export function measureFigure(av, actions = [], { flip = false } = {}) {
  const root = av.querySelector?.('[data-rig="root"]');
  const top = rasterParts(av.look)?.anchors?.head;
  const head = FEET.y - ((Array.isArray(top) ? top[1] : top?.y) || 420);
  let reach = { l: 330, r: 330, t: 940 };
  try {
    const arms = [];
    let hand = null;
    for (const side of ['armL', 'armR']) {
      const g = root.querySelector(`[data-rig="${side}"]`);
      if (!g) continue;
      const prop = g.querySelector('[data-rig="propR"]');
      const own = [...g.children].filter((c) => c !== prop).map(boxOf);
      for (const box of own) {
        // both arms are one picture, clipped at the middle
        if (g.querySelector('.arms')) {
          if (side === 'armL') box.w = Math.max(0, Math.min(box.w, FEET.x - box.x));
          else {
            box.w = Math.max(0, box.x + box.w - Math.max(FEET.x, box.x));
            box.x = Math.max(FEET.x, box.x);
          }
        }
        if (box.w > 0) arms.push({ side, box, pivot: pivotOf(g) });
      }
      if (prop) hand = { box: boxOf(prop), paw: pivotOf(prop), pivot: pivotOf(g) };
    }
    reach = motionReach({ body: boxOf(root), arms, hand }, actions);
  } catch {
    // not drawn (hidden window): the usual round figure
  }
  return flip ? { ...reach, l: reach.r, r: reach.l, head } : { ...reach, head };
}

/** Put an element into a rectangle of the plan; null hides it. */
export function placeRect(el, r) {
  el.style.display = r ? '' : 'none';
  if (!r) return;
  for (const [k, v] of [['left', r.x], ['top', r.y], ['width', r.w], ['height', r.h]]) el.style[k] = `${v}px`;
}

/**
 * Stand the cast in the plan's figure zone (`foe` = the right edge of a duo).
 * @param {{els: Array<{slot: HTMLElement, back?: HTMLElement, tag?: HTMLElement, reach: object, k?: number}>, plan: object, h: number, duo?: boolean, w?: number}} o
 *   h / w = size of the picture
 */
export function standFigures({ els, plan, h, w = Infinity, duo = false }) {
  const show = !!plan.fig && els.length > 0;
  for (const e of els) for (const n of [e.slot, e.back, e.tag]) if (n) n.style.display = show ? '' : 'none';
  if (!show) return;
  const figs = els.map((e) => ({ ...e.reach, k: e.k ?? 1 }));
  let at;
  if (duo && plan.foe && els.length > 1) {
    const last = els.length - 1;
    const a = placeFigures({ zone: plan.fig, figs: figs.slice(0, last) });
    const b = placeFigures({ zone: plan.foe, figs: figs.slice(last) });
    const s = Math.min(a.s, b.s);
    at = [...placeFigures({ zone: plan.fig, figs: figs.slice(0, last), max: s }).at, ...placeFigures({ zone: plan.foe, figs: figs.slice(last), max: s }).at];
  } else at = placeFigures({ zone: plan.fig, figs }).at;
  const floor = plan.fig.y + plan.fig.h;
  const hang = hangOf(figs) * (at[0].s / (figs[0].k ?? 1));
  els.forEach((e, i) => {
    const { s, x } = at[i];
    const bottom = h - floor + hang - (FULL_VIEW.y + FULL_VIEW.h - FEET.y) * s;
    for (const n of [e.slot, e.back]) {
      if (!n) continue;
      n.style.left = `${x}px`;
      n.style.height = `${Math.round(FULL_VIEW.h * s)}px`;
      n.style.bottom = `${Math.round(bottom)}px`;
      n.style.setProperty('--hd', `${Math.round(((FEET.y - e.reach.head - FULL_VIEW.y) / FULL_VIEW.h) * 1000) / 10}%`);
    }
    if (e.tag) {
      const half = Math.max(46, (Math.min(e.reach.l, e.reach.r) + 90) * s);
      e.tag.style.top = `${floor + 3}px`;
      e.tag.style.maxWidth = `${Math.round(half * 2)}px`;
      e.tag.style.left = `${Math.round(Math.min(Math.max(x, half + 4), w - half - 4))}px`;
    }
  });
  const tags = els.map((e) => e.tag).filter(Boolean);
  if (tags.length > 1) spreadLabels(tags.map((t) => ({ x: parseFloat(t.style.left), w: t.offsetWidth })), w).forEach((x, i) => (tags[i].style.left = `${x}px`));
}

/** Middles of labels in a row, moved apart as little as needed: `list` = [{x (middle), w}] from left to right. */
export function spreadLabels(list, width = Infinity, gap = 6) {
  const out = list.map((l) => l.x);
  for (let i = 1; i < list.length; i++) {
    const over = out[i - 1] + list[i - 1].w / 2 + gap - (out[i] - list[i].w / 2);
    if (over > 0) {
      out[i - 1] -= over / 2;
      out[i] += over / 2;
    }
  }
  let left = gap;
  for (let i = 0; i < list.length; i++) {
    out[i] = Math.max(out[i], left + list[i].w / 2);
    left = out[i] + list[i].w / 2 + gap;
  }
  let right = width - gap;
  for (let i = list.length - 1; i >= 0; i--) {
    out[i] = Math.min(out[i], right - list[i].w / 2);
    right = out[i] - list[i].w / 2 - gap;
  }
  return out.map((x) => Math.round(x));
}

/** Decorations that play over the whole picture, never measured. */
const FX = '.ci-clash, .ci-coins, .ci-weedwork, .ci-famfx, .ci-wishfx, .ci-goldfx, [data-fx]';
/**
 * Scale and centre the set pieces into the panel zone: `$.panels` keeps its own 16:9 size (the panels count in cqw of it); the joint box of its
 * children — as they are laid out, without their entry animation — goes into the zone.
 */
export function fitPanels(host, zone, { max = 1.15 } = {}) {
  host.style.display = ''; // measure it even when the last fit had no room for it
  host.classList.remove('mini');
  const kids = [...host.children].filter((c) => !c.matches(FX) && c.offsetWidth > 0);
  if (!zone && kids.length) host.style.display = 'none';
  if (!zone || !kids.length) {
    host.style.transform = '';
    return;
  }
  let box;
  const fit = () => {
    const x = Math.min(...kids.map((c) => c.offsetLeft));
    const y = Math.min(...kids.map((c) => c.offsetTop));
    box = { x, y, w: Math.max(...kids.map((c) => c.offsetLeft + c.offsetWidth)) - x, h: Math.max(...kids.map((c) => c.offsetTop + c.offsetHeight)) - y };
    return fitInto(zone, box, max);
  };
  let f = fit();
  if (f.k < 0.74) {
    host.classList.add('mini'); // too small to read: the cards drop their small lines (family.css)
    f = fit();
  }
  const sink = kids.some((c) => c.dataset.floor) ? Math.round((zone.h - box.h * f.k) / 2) : 0; // `data-floor`: the piece stands on the zone's floor
  host.style.transform = `translate(${f.x}px, ${f.y + sink}px) scale(${f.k})`;
}
