// Board HUD: pure view models (ui/hudModel.js), the 2D wheel (ui/hudWheel.js) and the 2D board helpers (ui/hudBoard2d.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { HUD_HOLD_MS, MY_TURN_MAX_MS, PROMPT_LIVE_WAIT_MS, cashLine, coverInsets, eraSteps, fanLayout, haltAhead, haltLine, hudCommands, hudHoldLeft, hudKeys, hudLayout, hudStep, moveSelection, promptWaitMs, shortMoney, standings, turnReady } from '../public/js/ui/hudModel.js';
import { wheelAngle, wheelSvg } from '../public/js/ui/hudWheel.js';
import { gridRow, pinSlots } from '../public/js/ui/hudBoard2d.js';
import { ROULETTE_COLORS } from '../public/js/shared/theme.js';

const tile = (type, i) => ({ id: `e:main:${i}`, type });
const loopEra = { id: 'middle', name: '중학생', loop: true, turns: 3, lap: 6, tiles: ['start', 'money', 'event', 'salary', 'loss', 'pass'].map(tile) };

test('hudLayout: wide / port / land and the zoom keeps the HUD the same share of the screen', () => {
  assert.deepEqual(hudLayout(1280, 720), { mode: 'wide', zoom: 1 });
  assert.deepEqual(hudLayout(1920, 1080), { mode: 'wide', zoom: 1.5 });
  assert.equal(hudLayout(1920, 1080, { tv: true }).zoom, 1.77); // a TV is read from the sofa
  assert.deepEqual(hudLayout(390, 844), { mode: 'port', zoom: 1 });
  assert.equal(hudLayout(360, 640).mode, 'port');
  assert.ok(hudLayout(320, 568).zoom >= 0.82);
  assert.equal(hudLayout(844, 390).mode, 'land');
  assert.equal(hudLayout(820, 1180).mode, 'port'); // upright tablet
  assert.equal(hudLayout(1024, 768).mode, 'wide');
  for (const [w, h] of [[0, 0], [NaN, 5]]) assert.ok(hudLayout(w, h).zoom > 0);
});

test('haltAhead / haltLine: the next forced stop on the path, across the wrap, through a route, null after the goal', () => {
  const room = { eraIndex: 0, board: { eras: [loopEra] } };
  const at = (index, route = 'main') => ({ position: { eraIndex: 0, route, index } });
  assert.deepEqual(haltLine(room, at(1)), { label: '월급날까지', steps: 2, type: 'salary' });
  assert.equal(haltAhead(room, at(2)).steps, 1);
  assert.equal(haltAhead(room, at(3)).steps, 6); // standing on it: a whole lap to the next one
  assert.equal(haltAhead(room, at(5)).steps, 4); // wraps past the start
  const fork = { ...loopEra, fork: 1, rejoin: 4, tiles: ['start', 'stop', 'x', 'x', 'merge', 'salary'].map(tile), routes: { love: { tiles: [{ type: 'heart' }, { type: 'money' }] } } };
  const r2 = { eraIndex: 0, board: { eras: [fork] } };
  assert.deepEqual(haltLine(r2, at(0)), { label: '갈림길까지', steps: 1, type: 'stop' });
  assert.equal(haltLine(r2, at(0, 'love')).steps, 3); // last love tile → rejoin → payday
  const race = { eraIndex: 0, board: { eras: [{ id: 'senior', loop: false, final: true, tiles: ['start', 'money', 'goal'].map(tile) }] } };
  assert.equal(haltLine(race, at(0)).label, '골인까지');
  assert.equal(haltLine(race, at(2)), null);
  assert.equal(haltLine(race, { ...at(0), finished: true }), null);
  assert.equal(haltLine({}, {}), null);
});

test('standings: visible worth (cash − debt + house + item resale), ties share a rank', () => {
  const meta = { items: { items: [{ id: 'car', price: 100, resale: 0.5 }] } };
  const m = standings([{ id: 'a', money: 100, debt: 50 }, { id: 'b', money: 0, debt: 0, items: ['car'] }, { id: 'c', money: 10, debt: 0, house: { id: 'villa', value: 300 } }], meta);
  assert.equal(m.get('c').rank, 1);
  assert.deepEqual([m.get('a').rank, m.get('b').rank], [2, 2]);
});

test('money lines: short 억 form, debt beside the cash, only debt when broke', () => {
  assert.equal(shortMoney(740), '740');
  assert.equal(shortMoney(5210), '5,210');
  assert.equal(shortMoney(123456), '12.3억');
  assert.equal(shortMoney(-20000), '-2억');
  assert.deepEqual(cashLine({ money: 300, debt: 0 }), { text: '300만원', debt: '', bad: false });
  assert.deepEqual(cashLine({ money: 300, debt: 80 }), { text: '300만원', debt: '빚 80', bad: false });
  assert.deepEqual(cashLine({ money: 0, debt: 80 }), { text: '빚 80만원', debt: '', bad: true });
  assert.equal(cashLine({ money: 45000, debt: 80 }).debt, ''); // no room and no matter
  assert.equal(cashLine({ money: 45000 }, { short: true }).text, '4.5억');
});

test('commands only on my turn; everything stays reachable for the others through the key hints', () => {
  assert.deepEqual(hudCommands({ canSpin: true, cards: 3 }).map((c) => c.id), ['spin', 'cards', 'status', 'map', 'menu']);
  assert.deepEqual(hudCommands({ canSpin: false }), []);
  assert.equal(hudCommands({ canSpin: true, map: false }).some((c) => c.id === 'map'), false);
  assert.equal(hudCommands({ canSpin: true, view: 'overview' }).find((c) => c.id === 'map').label, '돌아가기');
  assert.deepEqual(hudKeys({ canSpin: true, cards: 3 }).map((k) => k.id), ['stamp', 'log']);
  assert.deepEqual(hudKeys({ canSpin: true, cards: 3, port: true }), [], 'an upright phone: behind 「기타」');
  assert.deepEqual(hudKeys({ cards: 3, port: true }).map((k) => k.id), ['cards', 'stamp', 'map', 'log', 'menu']);
  assert.deepEqual(hudKeys({ cards: 3 }).map((k) => k.id), ['cards', 'stamp', 'map', 'log', 'menu']);
  assert.deepEqual(hudKeys({ spectator: true, cards: 3 }).map((k) => k.id), ['stamp', 'map', 'log', 'menu']);
  const ids = ['spin', 'cards', 'menu'];
  assert.equal(moveSelection(ids, 'spin', 1), 'cards');
  assert.equal(moveSelection(ids, 'spin', -1), 'menu');
  assert.equal(moveSelection(ids, 'gone', 1), 'spin');
  assert.equal(moveSelection([], 'spin', 1), null);
});

test('fanLayout: the hand always fits its width, tilts symmetrically and never hides a card', () => {
  for (const w of [288, 344, 620, 780]) {
    for (let n = 1; n <= 8; n++) {
      const f = fanLayout(n, w);
      assert.ok(f.total <= w + 0.5, `${n} cards in ${w}: ${f.total}`);
      assert.equal(f.cards.length, n);
      if (n > 1) assert.ok(f.step >= f.cardW * 0.4, `${n}/${w} step ${f.step} of ${f.cardW}`);
      assert.ok(Math.abs(f.cards[0].deg + f.cards[n - 1].deg) < 0.02);
      assert.ok(Math.abs(f.cards[0].deg) <= 15);
    }
  }
  assert.deepEqual(fanLayout(0, 300).cards, []);
});

test('eraSteps: past ✓, the current era with its round, later ones plain', () => {
  const room = { eraIndex: 1, turn: { eraRound: 2, eraTurns: 3 }, board: { eras: [{ ...loopEra, id: 'elem', name: '초등학생' }, loopEra, { id: 'senior', name: '노년', loop: false, final: true, tiles: [] }] } };
  assert.deepEqual(eraSteps(room).map((e) => [e.state, e.badge]), [['past', '✓'], ['now', '2/3'], ['next', '']]);
});

test('waiting rules: a prompt lets the wheel and walk finish, never a hopeless board, never into the deadline', () => {
  assert.equal(promptWaitMs({}), PROMPT_LIVE_WAIT_MS);
  assert.equal(promptWaitMs({ behind: 1 }), PROMPT_LIVE_WAIT_MS); // the turn before the question is still watched
  assert.equal(promptWaitMs({ behind: 9 }), 1200);
  assert.equal(promptWaitMs({ leftMs: 20000 }), 5000); // 15 s stay to decide
  assert.equal(promptWaitMs({ leftMs: 8000 }), 1200);
});

test('turnReady: 「룰렛」 only over a quiet board, counted from the moment it was asked for', () => {
  assert.equal(turnReady({ sinceMs: 0 }), false);
  assert.equal(turnReady({ sinceMs: 699, stateMs: 9999 }), false);
  assert.equal(turnReady({ sinceMs: 800, stateMs: 9999 }), true);
  assert.equal(turnReady({ sinceMs: 800, stateMs: 100 }), false); // the state's events are still on their way
  assert.equal(turnReady({ sinceMs: 9000, stateMs: 9000, board: true }), false); // the turn before mine is the show
  assert.equal(turnReady({ sinceMs: 9000, stateMs: 9000, cutin: true }), false);
  assert.equal(turnReady({ sinceMs: MY_TURN_MAX_MS, board: true, cutin: true }), true); // way out of a stuck screen
});

test('hudHoldLeft: the HUD follows the board; only a board without any step for 12 s gives way', () => {
  assert.equal(hudHoldLeft({ heldMs: 0 }), HUD_HOLD_MS);
  assert.equal(hudHoldLeft({ heldMs: 5000 }), HUD_HOLD_MS - 5000);
  assert.equal(hudHoldLeft({ heldMs: 280000 }), 0);
  assert.ok(HUD_HOLD_MS > 7000); // longer than any single step (a ten-tile drive, an era tour)
});

test('hudStep: money, place and turn change with the board step that shows them', () => {
  const tiles = Array.from({ length: 20 }, (_, i) => ({ type: i === 12 ? 'salary' : 'money' }));
  const room = {
    eraIndex: 0,
    board: { eras: [{ id: 'elem', loop: true, tiles }, { id: 'middle', loop: true, tiles }] },
    turn: { order: ['a', 'b'], currentIndex: 0, turnNo: 7, eraRound: 2, eraTurns: 3 },
    characters: [
      { id: 'a', money: 630, debt: 0, stats: { int: 2 }, cards: [{ uid: 'k1', id: 'taxi' }], position: { eraIndex: 0, route: 'main', index: 0 } },
      { id: 'b', money: 200, debt: 0, stats: { int: 2 }, cards: [], position: { eraIndex: 0, route: 'main', index: 0 } },
    ],
  };
  const start = structuredClone(room);
  const moved = hudStep(room, { type: 'moved', charId: 'a', path: ['elem:main:1', 'elem:main:5'] });
  assert.equal(haltLine(room, room.characters[0]).steps, 12);
  assert.equal(haltLine(moved, moved.characters[0]).steps, 7);
  const paid = hudStep(moved, { type: 'moneyChanged', charId: 'a', delta: -10, money: 620, debt: 0 });
  assert.deepEqual(paid.characters.map((c) => c.money), [620, 200]);
  assert.equal(paid.turn.currentIndex, 0); // still the driver's plate
  const next = hudStep(paid, { type: 'turnStarted', charId: 'b', turnNo: 8, eraRound: 2, eraTurns: 3 });
  assert.deepEqual([next.turn.currentIndex, next.turn.turnNo, next.turn.eraTurns], [1, 8, 3]);
  assert.equal(hudStep(next, { type: 'statChanged', charId: 'b', stat: 'int', delta: 1, value: 3 }).characters[1].stats.int, 3);
  assert.equal(hudStep(next, { type: 'cardUsed', charId: 'a', uid: 'k1' }).characters[0].cards.length, 0);
  assert.deepEqual(hudStep(next, { type: 'cardGained', charId: 'b', uid: 'k2', cardId: 'study' }).characters[1].cards, [{ uid: 'k2', id: 'study' }]);
  const era = hudStep(next, { type: 'eraTransition', toEraId: 'middle', eraIndex: 1, turns: 3 });
  assert.deepEqual([era.eraIndex, era.turn.eraRound, era.characters[0].position.index], [1, 1, 0]);
  assert.equal(hudStep(next, { type: 'landed', charId: 'a' }), next); // nothing to show
  assert.equal(hudStep(next, { type: 'moneyChanged', charId: 'zz', money: 1 }), next);
  assert.deepEqual(room, start); // pure
});

test('coverInsets: strips on phones, columns on wide screens, corner boxes to avoid', () => {
  const port = coverInsets([{ kind: 'top', x: 8, y: 8, w: 374, h: 152 }, { kind: 'left', x: 8, y: 770, w: 374, h: 68 }, { kind: 'box', x: 8, y: 660, w: 46, h: 98 }], 390, 844, 'port');
  assert.equal(port.top, 0.2);
  assert.equal(port.bottom, 0.1);
  assert.equal(port.left + port.right, 0);
  assert.equal(port.avoid.length, 1);
  const wide = coverInsets([{ kind: 'top', x: 18, y: 16, w: 470, h: 130 }, { kind: 'left', x: 20, y: 400, w: 240, h: 300 }, { kind: 'right', x: 920, y: 0, w: 360, h: 720 }, null, { kind: 'box', x: 0, y: 0, w: 0, h: 9 }], 1280, 720, 'wide');
  assert.deepEqual([wide.top, wide.bottom, wide.left, wide.right], [0, 0, 0.2, 0.3]);
  assert.equal(wide.avoid.length, 3);
  const tray = coverInsets([{ kind: 'bottom', x: 0, y: 420, w: 1280, h: 300 }, { kind: 'bottom', x: 18, y: 500, w: 330, h: 100 }], 1280, 720, 'wide');
  assert.deepEqual([tray.bottom, tray.avoid.length], [0.4, 2], 'the open card tray lifts the piece, the waiting card only takes its corner');
});

test('2D wheel: ten coloured numbers, the result stops under the pointer at the bottom, cards print their numbers', () => {
  const svg = wheelSvg();
  for (const c of ROULETTE_COLORS) assert.ok(svg.includes(c), c);
  assert.equal((svg.match(/<text /g) ?? []).length, 10);
  assert.doesNotMatch(svg, /\sid=/);
  const read = (l) => [...wheelSvg(l).matchAll(/>(\d+)<\/text>/g)].map((m) => Number(m[1]));
  assert.equal(wheelSvg({ rush: true }).match(/>월급날</g).length, 10); // 월급날 직행: every result leads there
  assert.deepEqual(read(null), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.deepEqual(read({ min: 6, max: 10 }), [6, 6, 7, 7, 8, 8, 9, 9, 10, 10]);
  assert.equal((svg.match(/text-decoration="underline"/g) ?? []).length, 2); // 6 and 9
  for (let v = 1; v <= 10; v++) {
    const a = wheelAngle(v, 1000, 4);
    assert.ok(a >= 1000 + 1440 && a < 1000 + 1440 + 360);
    assert.equal(((v - 1) * 36 + a) % 360, 180); // number v sits at (v − 1) × 36° on the resting wheel
  }
});

test('2D board: rows leave an inner strip; the heads on one tile never cover each other', () => {
  assert.deepEqual([1, 2].map((r) => gridRow(r, 2)), [1, 3]);
  assert.deepEqual([1, 2, 3, 4].map((r) => gridRow(r, 4)), [1, 2, 3, 5]);
  assert.deepEqual(pinSlots(1).at, [[0, 0]]);
  for (let n = 2; n <= 8; n++) {
    const { size, at } = pinSlots(n);
    assert.equal(at.length, n);
    for (let i = 0; i < n; i++) {
      assert.ok(at[0][1] <= at[i][1], 'the acting one stands in the top row: its name covers nobody');
      assert.ok(Math.max(...at[i].map(Math.abs)) + size / 2 <= 0.5, `${n} heads stay on their tile`);
      for (let j = 0; j < i; j++) assert.ok(Math.hypot(at[i][0] - at[j][0], at[i][1] - at[j][1]) >= size, `${n}: ${i} / ${j}`);
    }
  }
});
