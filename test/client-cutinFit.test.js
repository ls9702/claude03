// Cut-in fit math (public/js/ui/cutinFit.js): window + dialogue box stay on the screen at every size, decisions over the picture.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FIT, bodyCap, boxWidth, castSize, chipHideOrder, chipRowCap, chipRows, eventSqueeze, fitInto, isPortrait, optionLayout, placeFigures, portraitZoom, sideMargin, uiScale, windowSize, zonePlan } from '../public/js/ui/cutinFit.js';
import { motionReach, spreadLabels, turnedBox } from '../public/js/ui/cutinZones.js';

const SCREENS = [[320, 568], [375, 667], [390, 844], [768, 1024], [844, 390], [1024, 600], [1280, 720], [1366, 768], [1920, 1080], [3840, 2160]];
/** The stage as cutin2d.js measures it: paddings, gap, and a box whose text wraps with its width. */
function stage([vw, vh]) {
  const u = uiScale({ vw, vh });
  const portrait = isPortrait({ vw, vh });
  const availH = vh - (portrait ? 58 : 34 * u) - (portrait ? 8 : 26 * u);
  const availW = vw - (portrait ? 16 : 32 * u);
  return { vw, vh, u, portrait, availW, availH, gap: Math.round((portrait ? 24 : 34) * u) };
}

test('uiScale: 1 at 1280×720, grows with the screen, phones keep a readable minimum', () => {
  assert.equal(uiScale({ vw: 1280, vh: 720 }), 1);
  assert.equal(uiScale({ vw: 1920, vh: 1080 }), 1.5);
  assert.equal(uiScale({ vw: 1920, vh: 720 }), 1); // the short side decides
  assert.equal(uiScale({ vw: 640, vh: 320 }), 0.52);
  assert.equal(uiScale({ vw: 320, vh: 568 }), 0.54);
  assert.ok(uiScale({ vw: 768, vh: 1024 }) < 1.2); // tablets held upright: the height counts, too
  assert.equal(portraitZoom({ vw: 390, vh: 844 }), 0.975);
  assert.ok(portraitZoom({ vw: 768, vh: 1024 }) < 1.25); // room for the characters above the options
  assert.equal(portraitZoom({ vw: 320, vh: 568 }), 0.86);
  assert.equal(isPortrait({ vw: 390, vh: 844 }), true);
  assert.equal(isPortrait({ vw: 844, vh: 390 }), false);
});

test('windowSize: window + gap + box never leave the screen; what does not fit is reported as `over`', () => {
  for (const screen of SCREENS) {
    const s = stage(screen);
    for (const boxH of [70, 110, 180, 320]) {
      for (const prompt of [false, true]) {
        const w = windowSize({ ...s, boxH: boxH * Math.max(0.8, s.u), prompt, optH: prompt ? 420 * s.u : 0, headH: prompt ? 60 * s.u : 0 });
        const label = `${screen} box ${boxH} prompt ${prompt} → ${JSON.stringify(w)}`;
        assert.ok(w.w <= s.availW + 1 && w.w > 0, label);
        assert.ok(w.h + s.gap + boxH * Math.max(0.8, s.u) - w.over <= s.availH + 1.5, label);
        assert.ok(w.h >= Math.min(prompt ? FIT.minPromptPx : FIT.minWinPx, s.availH * 0.5) - 1, label);
        if (boxH <= 110) assert.ok(w.over <= 1, label); // (rounding)
      }
    }
  }
});

test('windowSize: the reference frame at 1280×720; decisions and the 명절 board get more height', () => {
  const s = stage([1280, 720]);
  const story = windowSize({ ...s, boxH: 150 });
  assert.deepEqual([story.w, story.h, story.over], [FIT.winW, FIT.winH, 0]);
  const decide = windowSize({ ...s, boxH: 100, prompt: true, optH: 460, headH: 60 });
  assert.ok(decide.h > story.h && decide.h <= FIT.promptH, JSON.stringify(decide));
  assert.ok(decide.w / decide.h <= FIT.maxAspect);
  const p = stage([390, 844]);
  const plain = windowSize({ ...p, boxH: 100 });
  assert.equal(windowSize({ ...p, boxH: 100, contentH: 540 }).h, 540);
  assert.ok(plain.h < 540 && plain.w === Math.round(p.availW));
});

test('boxWidth: narrower than the window (reference proportions), full width on upright phones, never cramped', () => {
  assert.equal(boxWidth({ winW: 1048, availW: 1248, u: 1 }), 901);
  assert.equal(boxWidth({ winW: 600, availW: 1248, u: 1 }), 900); // much text → a small window: the box keeps its width
  assert.equal(boxWidth({ winW: 300, availW: 700, u: 0.52 }), 520);
  assert.equal(boxWidth({ winW: 300, availW: 700, u: 0.52, wide: true }), 680); // two columns: text | dogs
  assert.equal(boxWidth({ winW: 374, availW: 374, u: 0.65, portrait: true }), 374);
});

test('bodyCap: the last resort keeps a usable scrolling body', () => {
  assert.equal(bodyCap({ bodyH: 500, over: 0 }), null);
  assert.equal(bodyCap({ bodyH: 500, over: 120 }), 379);
  assert.equal(bodyCap({ bodyH: 150, over: 400 }), FIT.minBodyPx);
});

test('optionLayout: pills and card rows beside the character, partners at both edges, phones along the bottom', () => {
  assert.equal(optionLayout('habit'), 'side');
  assert.equal(optionLayout('jobTile'), 'side');
  assert.equal(optionLayout('jobTile', { cards: true }), 'cards');
  for (const k of ['propose', 'date', 'hunt']) assert.equal(optionLayout(k), 'duo');
  for (const k of ['shop', 'house', 'island', 'auction', 'meet', 'jobOffer', 'reversal']) {
    assert.equal(optionLayout(k), 'cards', k);
  }
  for (const k of ['habit', 'propose', 'shop']) assert.equal(optionLayout(k, { portrait: true }), 'over');
  assert.equal(optionLayout('habit', { zones: { choice: 'cards' } }), 'cards'); // a panel asks
  assert.equal(optionLayout('habit', { portrait: true, zones: { choice: 'cards' } }), 'over');
});

test('sideMargin: the plate and the round buttons stand beside the window', () => {
  assert.equal(sideMargin({ u: 1, prompt: true }), 96); // room for the plate that sticks out
  assert.equal(sideMargin({ u: 0.8, toolsW: 60, prompt: true }), 86); // 1024×768: the buttons (never under 40 px) decide
  assert.equal(sideMargin({ u: 0.52, toolsW: 44 }), 64); // events on the smallest phones held sideways
});

test('windowSize: a decision on a phone held sideways takes the whole width', () => {
  const s = stage([844, 390]);
  assert.ok(windowSize({ ...s, boxH: 60, prompt: true, optH: 260 }).w > FIT.winW * s.u * 1.12);
});

const ROUND = { l: 330, r: 330, t: 930 };
const HAT = { l: 340, r: 470, t: 1120 }; // tall hat + balloon
/** Zones of a plan that carry information; `ears` = the choice may touch nothing. */
const boxes = (z) => Object.entries(z).filter(([, r]) => r && r.w > 0 && r.h > 0);
const hit = (a, b) => a.x < b.x + b.w - 1 && b.x < a.x + a.w - 1 && a.y < b.y + b.h - 1 && b.y < a.y + a.h - 1;
/** Pictures as cutin2d.js makes them on the screens above. */
const pictures = () =>
  SCREENS.flatMap((screen) => {
    const s = stage(screen);
    return [90, 170].flatMap((boxH) => [false, true].map((prompt) => ({ s, screen, prompt, win: windowSize({ ...s, boxH: boxH * Math.max(0.8, s.u), prompt, optH: prompt ? 230 * s.u : 0, headH: prompt ? 60 * s.u : 0 }) })));
  });

test('zonePlan: no zone lies on another one or leaves the picture — every screen, 0–4 figures, hats, panels, dogs, chips', () => {
  let n = 0;
  for (const { s, screen, prompt, win } of pictures()) {
    const casts = [[], [ROUND], [HAT], [ROUND, HAT], [ROUND, HAT, { ...ROUND, k: 0.5 }], [ROUND, ROUND, HAT, ROUND]];
    for (const figs of casts) {
      const base = { w: win.w, h: win.h, u: s.u, portrait: s.portrait, figs, footH: figs.length > 1 ? 24 : 0 };
      const variants = prompt
        ? ['side', 'cards', 'duo', 'over'].map((layout) => ({ ...base, mine: true, layout: s.portrait ? 'over' : layout, headH: 62 * s.u, optH: 230 * s.u }))
        : [0, 34].flatMap((chipsH) => [0, 200 * s.u].flatMap((sayH) => [false, true].flatMap((panel) => [0, s.portrait ? 0 : 120 * s.u].map((mcH) => ({ ...base, tagH: 40 * s.u, chipsH, sayH, panel, mcH: panel || figs.length > 3 ? 0 : mcH })))));
      for (const v of variants) {
        const z = zonePlan(v);
        const list = boxes(z);
        const label = `${screen} ${JSON.stringify({ ...v, figs: figs.length })} → ${JSON.stringify(z)}`;
        for (const [k, r] of list) assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.w <= win.w + 1 && r.y + r.h <= win.h + 1, `${k} leaves the picture: ${label}`);
        for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) assert.ok(!hit(list[i][1], list[j][1]), `${list[i][0]} × ${list[j][0]}: ${label}`);
        if (prompt) assert.ok(z.opt.w > win.w * 0.4 && z.opt.y >= v.headH, label);
        if (z.fig && z.fig.h > 20) {
          const { s: k, at } = placeFigures({ zone: z.fig, figs: figs.slice(0, z.foe && figs.length > 1 ? -1 : undefined) });
          assert.ok(k > 0, label);
          at.forEach((p, i) => {
            assert.ok(p.x - figs[i].l * p.s >= z.fig.x - 1 && p.x + figs[i].r * p.s <= z.fig.x + z.fig.w + 1, `figure ${i} outside its zone: ${label}`);
            if (i) assert.ok(at[i - 1].x + figs[i - 1].r * at[i - 1].s <= p.x - figs[i].l * p.s, `figures ${i - 1} / ${i}: ${label}`);
          });
        }
        n += 1;
      }
    }
  }
  assert.ok(n > 500, String(n));
});

test('zonePlan: the characters stay large — one 40 % of an event, a decision with three options keeps them visible on every phone', () => {
  const wide = zonePlan({ w: 1048, h: 470, figs: [ROUND], tagH: 44, sayH: 260, chipsH: 40 });
  assert.ok(wide.fig.h > 380 && wide.fig.w >= 300 && wide.say.x >= wide.fig.x + wide.fig.w, JSON.stringify(wide));
  for (const [w, h, optH] of [[374, 420, 200], [304, 350, 180]]) {
    const z = zonePlan({ w, h, u: 0.6, portrait: true, mine: true, layout: 'over', figs: [ROUND], headH: 46, optH });
    assert.ok(z.fig.h >= 100 && z.fig.y >= 46 && z.fig.y + z.fig.h <= z.opt.y, JSON.stringify(z));
  }
  // no room at all: the options take everything
  assert.equal(zonePlan({ w: 304, h: 300, u: 0.54, portrait: true, mine: true, layout: 'over', figs: [ROUND], headH: 46, optH: 250 }).fig, null);
  // somebody else decides: the figure stands below the player's plate, too
  assert.ok(zonePlan({ w: 1048, h: 470, figs: [ROUND], headH: 74, tagH: 44, sayH: 80 }).fig.y >= 74);
  // upright: one character alone (no words in the picture) stands on the floor and leaves room above its hat
  const lone = zonePlan({ w: 374, h: 500, u: 0.6, portrait: true, figs: [ROUND], tagH: 34 }).fig;
  assert.ok(lone.h <= 374 * 0.87 && lone.y > 34 && lone.y + lone.h > 480);
});

test('fitInto / eventSqueeze: pieces shrink into their zone, a small picture takes room from the box', () => {
  assert.deepEqual(fitInto({ x: 10, y: 20, w: 100, h: 50 }, { x: 0, y: 0, w: 200, h: 50 }), { k: 0.5, x: 10, y: 33 });
  assert.equal(fitInto({ x: 0, y: 0, w: 900, h: 900 }, { x: 0, y: 0, w: 100, h: 100 }).k, 1); // never blown up
  assert.equal(eventSqueeze({ winH: 470, availW: 1100, vh: 720 }), 0);
  assert.equal(eventSqueeze({ winH: 330, availW: 1100, vh: 720 }), 1);
  assert.equal(eventSqueeze({ winH: 120, availW: 304, vh: 568, portrait: true }), 2);
});

test('motionReach: a jump, raised arms and a hand prop widen the reach; a still figure keeps its own box', () => {
  const body = { x: 212, y: 420, w: 600, h: 883 };
  const still = motionReach({ body });
  assert.deepEqual([still.l, still.r, still.t], [308, 308, 891]);
  assert.equal(still.b, 0);
  assert.equal(motionReach({ body: { ...body, h: 943 } }).b, 52); // a scarf's fringe under the feet: the row stands higher
  assert.equal(castSize([{ l: 300, r: 300, t: 900, b: 52 }, { l: 300, r: 300, t: 880 }]).h, 952);
  const jump = motionReach({ body }, ['jump']);
  assert.ok(jump.t > still.t + 40);
  const arms = [{ side: 'armR', box: { x: 790, y: 900, w: 90, h: 160 }, pivot: [790, 910] }];
  const cheer = motionReach({ body, arms }, ['cheer']);
  assert.ok(cheer.r > still.r && cheer.t >= still.t);
  const prop = motionReach({ body, arms, hand: { box: { x: 780, y: 520, w: 220, h: 560 }, paw: [860, 1040], pivot: [790, 910] } }, ['wave']);
  assert.ok(prop.r > cheer.r);
  const t = turnedBox({ x: 0, y: 0, w: 10, h: 20 }, 90, [0, 0]);
  assert.deepEqual([t.x, t.y, t.w, t.h].map(Math.round), [-20, 0, 20, 10]);
});

test('spreadLabels: name tags under the feet never lie on each other', () => {
  assert.deepEqual(spreadLabels([{ x: 100, w: 60 }, { x: 300, w: 60 }], 400), [100, 300]);
  const out = spreadLabels([{ x: 100, w: 80 }, { x: 120, w: 80 }, { x: 140, w: 80 }], 400);
  assert.ok(out[1] - out[0] >= 85 && out[2] - out[1] >= 85, JSON.stringify(out));
  const edge = spreadLabels([{ x: 350, w: 80 }, { x: 380, w: 80 }], 400);
  assert.ok(edge[1] + 40 <= 400 && edge[1] - edge[0] >= 85, JSON.stringify(edge));
});

test('chips: rows, fold order (minor first, the first chip and totals stay), row cap', () => {
  assert.equal(chipRows([10, 10, 11, 40, 41, 70]), 3);
  assert.equal(chipRows([]), 0);
  const chips = [{}, {}, { minor: true }, { minor: true }, { minor: true }, { keep: true }];
  const order = chipHideOrder(chips);
  assert.deepEqual(order.slice(0, 3), [4, 3, 2]); // per-guest chips from the end
  assert.ok(!order.includes(0) && !order.includes(5)); // the first chip and the total stay
  assert.deepEqual(order.slice(3), [1]);
  assert.equal(chipRowCap({ vw: 320, vh: 568 }), 2);
  assert.equal(chipRowCap({ vw: 1280, vh: 720 }), 1); // the picture stays free
});
