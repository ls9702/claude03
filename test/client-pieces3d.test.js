// The playing pieces and the camera of the 3D board: the giant roulette's limits and slow-down, the chase camera's road maths, seats and
// places of the toy cars, the balloon pins, the cut-out standees' atlas, the MC booth's place. Pure parts only (no WebGL, no DOM).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { layoutBoard } from '../public/js/scene/layout.js';
import { makeLoopBoard } from './client-loopFixture.js';
import { limitAllows, spinProgress } from '../public/js/scene/roulette3d.js';
import { rouletteRegion } from '../public/js/scene/math.js';
import { chaseOrbit, dampAngle, driveEase, driveTime, flyOver, focusPoint, isTall, lensOffset, lookYaw, reachable, roadAhead, turnTo } from '../public/js/scene/chase.js';
import { colorHex, createPiece, passengersOf, pieceSlots, PIECE_SCALE, SEAT } from '../public/js/scene/vehicle.js';
import { MAX_TILT, pinPixels, pinTilt, spreadPins } from '../public/js/scene/pins.js';
import { atlasGrid, cellPlan, FOOT, hasArt, MOODS, STANDEE_CELL } from '../public/js/scene/standees.js';
import { boothSpot } from '../public/js/scene/mascots.js';
import { coinCount } from '../public/js/scene/particles.js';
import { tileTop, waveAt } from '../public/js/scene/tileGlow.js';
import { STOP_PLATE } from '../public/js/scene/trackMesh.js';
import { roadPath, TILE_TOP } from '../public/js/scene/layout.js';
import { setAssetIndex } from '../public/js/assets.js';

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} ≈ ${b}`);
const over = (a, b) => Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 0 && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 0;

test('roulette: cards grey the numbers out of range; the spin slows down to single clicks and ends exactly on the number', () => {
  assert.ok([1, 5, 10].every((v) => limitAllows(null, v)));
  assert.deepEqual([1, 5, 6, 10].map((v) => limitAllows({ min: 6, max: 10 }, v)), [false, false, true, true]);
  assert.deepEqual([2, 3, 4].map((v) => limitAllows({ exact: 3 }, v)), [false, true, false]);
  assert.equal(spinProgress(0), 0);
  near(spinProgress(1), 1);
  let last = 0;
  for (let k = 0.01; k <= 1; k += 0.01) {
    const p = spinProgress(k);
    assert.ok(p >= last, `monotonic at ${k}`);
    last = p;
  }
  const speed = (k) => (spinProgress(k + 0.01) - spinProgress(k)) / 0.01;
  assert.ok(speed(0.1) > 4 * speed(0.8), 'most of the way is done early');
  assert.ok(speed(0.95) < 0.12, 'the last posts pass one by one');
});

test('rouletteRegion: one box for the wheel — inside the canvas, right side / upper right, smaller while it waits', () => {
  for (const [w, h] of [[1280, 720], [1920, 1080], [844, 390], [390, 844], [320, 568], [768, 1024]]) {
    const [active, idle, mini] = ['active', 'idle', 'mini'].map((m) => rouletteRegion(m, w, h));
    for (const r of [active, idle, mini]) assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.size <= w && r.y + r.size <= h, `${w}×${h} ${JSON.stringify(r)}`);
    assert.ok(active.size > idle.size && idle.size > mini.size);
    if (w > h) assert.ok(active.x + active.size / 2 > w * 0.6, 'right side');
    else assert.ok(active.y + active.size / 2 < h * 0.5, 'upper half in portrait');
  }
  const [a, b] = [rouletteRegion('mini', 1280, 720), rouletteRegion('mini', 1280, 720, { beside: 220 })];
  assert.equal(a.x - b.x, 220, 'the small dial steps aside for a long list of players');
});

test('chase camera: angles turn the short way, never faster than allowed; the road ahead follows laps, lanes and stops', () => {
  near(turnTo(3, -3), Math.PI * 2 - 6);
  near(turnTo(0.2, 0.5), 0.3);
  assert.ok(Math.abs(dampAngle(0, 3, 0.016, { maxTurn: 2 })) <= 0.032 + 1e-9);
  const board = makeLoopBoard({ seed: 5 });
  const era = board.eras[4]; // young: lap with three lanes
  const start = era.tiles[0].id;
  assert.deepEqual(roadAhead(era, start, 3), era.tiles.slice(1, 4).map((t) => t.id));
  const fork = era.tiles[era.fork].id;
  assert.deepEqual(roadAhead(era, fork, 4), [], 'at the fork without a route: unknown');
  const lane = Object.keys(era.routes)[1];
  const tiles = era.routes[lane].tiles;
  assert.deepEqual(roadAhead(era, fork, 2, { route: lane }), tiles.slice(0, 2).map((t) => t.id));
  assert.equal(roadAhead(era, tiles.at(-1).id, 1)[0], era.tiles[era.rejoin].id, 'the lane leads back to the ring');
  assert.equal(roadAhead(era, era.tiles.at(-1).id, 1)[0], start, 'wraps');
  // next reachable tiles: up to ten, ending at a stop
  const r = reachable(era, start);
  assert.ok(r.length >= 1 && r.length <= 10);
  assert.deepEqual(r.map((x) => x.steps), r.map((_, i) => i + 1));
  const types = new Map([...era.tiles, ...Object.values(era.routes).flatMap((x) => x.tiles)].map((t) => [t.id, t.type]));
  assert.ok(r.slice(0, -1).every((x) => !['salary', 'stop', 'goal', 'island'].includes(types.get(x.id))), 'a stop is always the last one');
  assert.deepEqual(reachable(era, start, { limit: { exact: 1 } }).map((x) => x.steps), [1]);
  const rush = reachable(era, start, { limit: { rush: 'salary' } });
  assert.equal(rush.length, 1);
  assert.ok(['salary', 'stop', 'goal', 'island'].includes(types.get(rush[0].id)));
});

test('chase camera: the acting piece stays in the free part of the screen, left of the wheel / above or under it in portrait', () => {
  const plain = focusPoint(1280, 720);
  near(plain.x, 0.5);
  const box = rouletteRegion('active', 1280, 720);
  const f = focusPoint(1280, 720, { box });
  assert.ok(f.x * 1280 < box.x, 'left of the wheel');
  assert.ok(focusPoint(1280, 720, { left: 0.25, box }).x > f.x, 'and right of the menu');
  assert.ok(isTall(390, 844) && !isTall(844, 390));
  const big = rouletteRegion('active', 390, 844);
  assert.ok(focusPoint(390, 844, { top: 0.2, bottom: 0.1, box: big }).y * 844 > big.y + big.size * 0.9, 'under the spinning wheel');
  const wait = rouletteRegion('idle', 390, 844);
  assert.ok(focusPoint(390, 844, { top: 0.2, bottom: 0.1, box: wait }).y * 844 < wait.y + wait.size * 0.2, 'over the waiting one');
  assert.deepEqual(lensOffset({ x: 0.5, y: 0.5 }, 100, 100), { x: 0, y: 0 });
  assert.ok(chaseOrbit(844, 390).radius < chaseOrbit(1280, 720).radius, 'closer on a small landscape phone');
  // look direction along the road, the ride's speed curve and the fly-over
  const layout = layoutBoard(makeLoopBoard({ seed: 5 }), { eraIndex: 4 });
  const ids = makeLoopBoard({ seed: 5 }).eras[4].tiles.slice(0, 8).map((t) => t.id);
  const yaw = lookYaw(roadPath(layout, ids), 0, 3);
  const [a, b] = [layout.tiles[ids[0]], layout.tiles[ids[1]]];
  assert.ok(Math.cos(yaw - Math.atan2(b.x - a.x, b.z - a.z)) > 0.6, 'towards the next tiles');
  assert.equal(lookYaw([], 0, 3, 1.25), 1.25, 'no road: the fallback');
  assert.ok(driveTime(10) > driveTime(3) && driveTime(10, true) < driveTime(10));
  for (const n of [1, 3, 10]) {
    assert.equal(driveEase(0, n), 0);
    assert.equal(driveEase(1, n), 1);
    near(driveEase(0.5, n), 0.5);
    for (let k = 0; k < 1; k += 0.05) assert.ok(driveEase(k + 0.05, n) >= driveEase(k, n) - 1e-9);
  }
  assert.ok(flyOver(0).near === 1 && Math.abs(flyOver(1).radius - 1) < 1e-9 && Math.abs(flyOver(1).swing) < 1e-9);
});

test('cars: player colour, partner and pets in the back, n cars on one tile stand apart and inside it', () => {
  assert.equal(colorHex({ main: '#123456' }), '#123456');
  assert.match(colorHex(null), /^#[0-9a-f]{6}$/i);
  const char = { avatar: { character: 'usagi', props: {} }, spouse: { id: 'pt1', species: 'penguin', avatar: { npc: 'penguin', props: {} } }, children: Array.from({ length: 5 }, (_, i) => ({ id: `ch${i}`, species: 'hamster', stage: 'kid', avatar: { pet: 'hamster' } })) };
  const back = passengersOf(char);
  assert.equal(back.length, 1 + SEAT.pets.length);
  assert.deepEqual(back[0].seat, SEAT.partner);
  assert.ok(back.slice(1).every((r) => r.look.pet));
  assert.deepEqual(passengersOf({ avatar: char.avatar }), []);
  for (let n = 1; n <= 8; n++) {
    const s = pieceSlots(n);
    assert.equal(s.length, n);
    const [w, l] = [1.12, 1.92].map((v) => v * PIECE_SCALE * s[0].scale);
    for (const o of s) assert.ok(Math.abs(o.side) + w / 2 <= 1.31 && Math.abs(o.along) + l / 2 <= 1.45, `${n}: ${JSON.stringify(o)}`);
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) assert.ok(Math.abs(s[i].side - s[j].side) >= w - 0.02 || Math.abs(s[i].along - s[j].along) >= l * 0.8, `${n}: ${i} / ${j} overlap`);
  }
});

test('standees: the delivered art when there is some, else the primitive pawn; new art needs no code change', () => {
  const rasterItem = { url: '/x.webp', kind: 'chara', meta: { character: 'usagi', part: 'base', bbox: { x: 200, y: 300, w: 600, h: 1003 } } };
  const material = {};
  const piece = (character) => createPiece({ id: 'c1', char: { avatar: { character, props: {} } }, meta: null, color: '#ff0000', material });
  try {
    setAssetIndex({});
    assert.equal(hasArt({ character: 'usagi', props: {} }), false);
    const a = piece('usagi');
    assert.equal(a.art, false);
    assert.equal(a.driver.children.length, 1, 'fallback pawn in the seat');
    assert.deepEqual(a.cast(), []);
    setAssetIndex({ 'ch-usagi-base': rasterItem });
    assert.equal(hasArt({ character: 'usagi', props: {} }), true);
    assert.equal(a.update({ avatar: { character: 'usagi', props: {} } }), true, 'the same piece switches over');
    assert.equal(a.driver.children.length, 0);
    assert.deepEqual(a.cast().map((f) => f.key), ['c1:driver']);
    assert.ok(a.triangles < 1000, `car only: ${a.triangles}`);
    assert.equal(piece('rakko').art, false);
  } finally {
    setAssetIndex({});
  }
});

test('standees: equal looks share cells, big figures have every mood, atlas cells never overlap', () => {
  const look = { character: 'usagi', props: {} };
  const plan = cellPlan([{ key: 'a', look }, { key: 'b', look: structuredClone(look) }, { key: 'p', look: { pet: 'hamster' }, small: true }, { key: 'mc:hoya', mc: 'hoya' }]);
  assert.equal(plan.size, Object.keys(MOODS).length * 2 + 1);
  const g = atlasGrid(30, 40);
  const rects = [...Array.from({ length: 30 }, (_, i) => g.rect(false, i)), ...Array.from({ length: 40 }, (_, i) => g.rect(true, i))].map(([x, y, w, h]) => ({ x, y, w, h }));
  assert.ok(g.w <= 2048 && g.h <= 2048, 'one ordinary texture');
  rects.forEach((r, i) => {
    assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.w <= g.w && r.y + r.h <= g.h);
    for (let j = i + 1; j < rects.length; j++) assert.ok(!over(r, rects[j]), `${i} / ${j}`);
  });
  const small = atlasGrid(3, 0);
  assert.deepEqual([small.w, small.h], [STANDEE_CELL.w * 3, STANDEE_CELL.h]);
  assert.ok(FOOT > 0.9 && FOOT < 1);
});

test('pins: readable far away, never huge close up, the current one bigger; crowded ones lean apart on their strings', () => {
  assert.ok(pinPixels(5) >= 46 && pinPixels(5000) <= 70);
  assert.ok(pinPixels(5, { current: true }) > pinPixels(5) && pinPixels(5000, { current: true }) <= 104);
  assert.ok(pinPixels(5, { canvasH: 1080 }) > pinPixels(5, { canvasH: 720 }));
  const xs = [100, 100, 104, 400];
  const out = spreadPins(xs, [50, 50, 50, 50], [10, 10, 10, 10]);
  assert.ok(Math.abs(out[1] - out[0]) >= 50 * 0.74 - 1);
  assert.equal(out[3], 400);
  near(out.slice(0, 3).reduce((s, v) => s + v, 0), 304, 1e-6);
  assert.deepEqual(spreadPins([100, 100], [50, 50], [0, 300]), [100, 100], 'different rows do not push each other');
  assert.equal(pinTilt(0, 50), 0);
  assert.ok(pinTilt(30, 50) > 0 && pinTilt(900, 50) === MAX_TILT);
});

test('road glow and coins: stop plates are higher, the wave runs forward, bigger sums throw more coins', () => {
  near(tileTop({ big: true }) - tileTop({}), STOP_PLATE.lift);
  assert.equal(tileTop({}), TILE_TOP);
  for (let t = 0; t < 3; t += 0.1) assert.ok(waveAt(t, 3) >= 0.6 && waveAt(t, 3) <= 1);
  assert.ok(coinCount(0) < coinCount(50) && coinCount(50) < coinCount(400));
  assert.equal(coinCount(1e9), 46);
});

test('MC booth: beside the road, never over the acting piece or the tiles right ahead when another place is free', () => {
  const layout = layoutBoard(makeLoopBoard({ seed: 5 }), { eraIndex: 4 });
  const era = makeLoopBoard({ seed: 5 }).eras[4];
  for (const id of era.tiles.slice(0, 30).map((t) => t.id)) {
    const tile = layout.tiles[id];
    const ahead = roadAhead(era, id, 6);
    const yaw = tile.heading ?? tile.yaw ?? 0;
    const at = boothSpot(layout, { tile, yaw, ahead });
    assert.ok(Number.isFinite(at.x) && Number.isFinite(at.z));
    assert.ok(Math.hypot(at.x - tile.x, at.z - tile.z) > 2, `${id}: not on the piece`);
    assert.ok(Math.hypot(at.x - tile.x, at.z - tile.z) < 10, `${id}: still in view`);
  }
  const tile = layout.tiles[era.tiles[5].id];
  const free = boothSpot(layout, { tile, yaw: 0 });
  const blocked = boothSpot(layout, { tile, yaw: 0, items: [{ x: free.x, z: free.z, r: 1.4, h: 4 }] });
  assert.ok(Math.hypot(free.x - blocked.x, free.z - blocked.z) > 0.5, 'a building there → somewhere else');
});
