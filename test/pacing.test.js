// Shared pacing: how long the screens need for an engine batch (the server's CPU delay) and how fast the board plays its steps.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CASH_DWELL_MS, CPU_TEMPO, INSTANT_TURNS, QUICK_TURNS, STEP_MS, boardTempo, showMs, stepMs } from '../public/js/shared/pacing.js';
import { createAnimator } from '../public/js/scene/animator.js';
import { driveTime } from '../public/js/scene/chase.js';

const path = (n) => Array.from({ length: n }, (_, i) => `elem:main:${i + 1}`);
const turn = (n, extra = []) => [
  { type: 'spun', charId: 'a', value: n },
  { type: 'moved', charId: 'a', path: path(n) },
  { type: 'landed', charId: 'a', tileType: 'money' },
  ...extra,
  { type: 'turnStarted', charId: 'b', turnNo: 5 },
];

test('showMs: a whole turn needs 5–7.5 s, a CPU turn two thirds of it', () => {
  const pay = [{ type: 'moneyChanged', charId: 'a', delta: 30, money: 130 }];
  const mine = showMs(turn(6, pay));
  assert.ok(mine >= 5500 && mine <= 7500, `${mine}`);
  const cpu = showMs(turn(6, pay), { isCpu: (id) => id === 'a' });
  assert.ok(cpu < mine && cpu >= 3800, `${cpu}`);
  assert.equal(showMs(turn(6, pay)) - showMs(turn(6)), STEP_MS.moneyChanged + CASH_DWELL_MS); // the plate counts up
  assert.equal(showMs([]), 0);
  assert.equal(showMs(null), 0);
  assert.equal(showMs([{ type: 'chose' }, { type: 'log' }]), 0);
});

test('showMs: the drive is never shorter than the board’s own drive; cut-ins count once, a CPU’s question not at all', () => {
  for (let n = 1; n <= 10; n++) assert.ok(stepMs({ type: 'moved', path: path(n) }) >= driveTime(n) * 1000 - 1);
  const e = [{ type: 'landed', charId: 'a', cutin: true }, { type: 'jobChanged', charId: 'a', cutin: true }];
  assert.equal(showMs(e) - showMs(e, { cutin: false }), STEP_MS.cutinPerson);
  assert.equal(showMs(e, { isCpu: () => true }) - showMs(e, { isCpu: () => true, cutin: false }), STEP_MS.cutinCpu);
  assert.equal(showMs([{ type: 'prompt', charId: 'a', cutin: true }], { isCpu: () => true }), 0);
  assert.ok(showMs([{ type: 'eraTransition', mcStudio: true }]) >= 6000); // the new map and the MCs
});

test('boardTempo: my own turns always live, others shortened when the board falls behind, instant only when hopeless', () => {
  assert.equal(boardTempo({ mine: true, behind: 50, fast: true }), 1);
  assert.equal(boardTempo({}), 1);
  assert.equal(boardTempo({ cpu: true, behind: 1 }), CPU_TEMPO);
  assert.ok(boardTempo({ behind: QUICK_TURNS }) >= 2);
  assert.ok(boardTempo({ behind: QUICK_TURNS + 1 }) > boardTempo({ behind: QUICK_TURNS }));
  assert.equal(boardTempo({ behind: INSTANT_TURNS }), Infinity);
  assert.ok(boardTempo({ behind: 1, fast: true }) > CPU_TEMPO);
});

test('animator tempo: a step’s waits shrink with its speed, Infinity plays it at once', async () => {
  const waits = [];
  const seen = [];
  const speeds = { a: 1, b: 2, c: Infinity };
  const anim = createAnimator({
    clock: { setTimeout: (fn, ms) => (ms < 12000 && waits.push(ms), ms < 12000 ? queueMicrotask(fn) : 0), clearTimeout: () => {} },
    tempo: (step) => speeds[step.event.charId],
    handlers: {
      moved: async (e, ctx) => {
        seen.push([e.charId, ctx.instant, ctx.speed]);
        await ctx.sleep(400);
      },
    },
  });
  await anim.push(['a', 'b', 'c'].map((charId) => ({ type: 'moved', charId, path: [] })));
  assert.deepEqual(seen, [['a', false, 1], ['b', false, 2], ['c', true, 1]]);
  assert.deepEqual(waits, [400, 200, 0]);
});
