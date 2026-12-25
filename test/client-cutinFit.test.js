// Cut-in fit math (public/js/ui/cutinFit.js): window + dialogue box stay on the screen at every size, decisions over the picture.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FIT, bodyCap, boxWidth, castFit, chipHideOrder, chipRowCap, chipRows, isPortrait, optionLayout, promptMargin, uiScale, windowSize } from '../public/js/ui/cutinFit.js';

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
        if (boxH <= 110) assert.equal(w.over, 0, label);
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
  assert.equal(boxWidth({ winW: 600, availW: 1248, u: 1 }), 600);
  assert.equal(boxWidth({ winW: 300, availW: 700, u: 0.52 }), 520);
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
    assert.equal(optionLayout(k, { short: true }), 'over', `${k} on a phone held sideways`);
  }
  for (const k of ['habit', 'propose', 'shop']) assert.equal(optionLayout(k, { portrait: true }), 'over');
});

test('promptMargin / castFit cards: the plate and the round buttons stand beside the window, a card row leaves the character its size', () => {
  assert.equal(promptMargin({ u: 1 }), 96); // room for the plate that sticks out
  assert.equal(promptMargin({ u: 0.8, toolsW: 60 }), 86); // 1024×768: the buttons (never under 40 px) decide
  const c = castFit({ winH: 600, optH: 380, layout: 'cards' });
  assert.ok(c.h > 500 && c.b < 0, JSON.stringify(c)); // not squeezed behind the cards
  // upright phones: the ears stay below the plate
  const p = castFit({ winH: 520, optH: 300, headH: 60, layout: 'over', portrait: true });
  assert.ok(p.b + p.h * 0.94 <= 520 - 60 * 0.9 + 1, JSON.stringify(p));
});

test('windowSize: a decision on a phone held sideways takes the whole width', () => {
  const s = stage([844, 390]);
  assert.ok(windowSize({ ...s, boxH: 60, prompt: true, optH: 260 }).w > FIT.winW * s.u * 1.12);
});

test('castFit: the figures fill the window; over a card row they are lifted so the faces look over it', () => {
  const side = castFit({ winH: 500, layout: 'side' });
  assert.ok(side.h > 500 && side.b < 0);
  for (const portrait of [false, true]) {
    for (const optH of [120, 260, 360]) {
      const c = castFit({ winH: 520, optH, headH: 60, layout: 'over', portrait });
      const faceTop = c.b + c.h * 0.9; // the head is in the upper part of the figure box
      assert.ok(faceTop > Math.min(optH, 520 * 0.5), `${portrait} ${optH} ${JSON.stringify(c)}`);
      assert.ok(c.h >= 150 && c.h <= 520, JSON.stringify(c));
    }
  }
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
