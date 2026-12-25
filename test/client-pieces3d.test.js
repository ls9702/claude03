// The playing pieces and the camera of the 3D board: the giant roulette's limits and slow-down, the chase camera's road maths, seats and
// places of the toy cars, the balloon pins, the cut-out standees' atlas, the MC booth's place. Pure parts only (no WebGL, no DOM).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { layoutBoard } from '../public/js/scene/layout.js';
import { makeLoopBoard } from './client-loopFixture.js';
import { spinProgress } from '../public/js/scene/roulette3d.js';
import { wheelFaces, wheelSegment } from '../public/js/shared/roulette.js';
import { rouletteRegion } from '../public/js/scene/math.js';
import { LEAN, behind, chaseOrbit, dampAngle, driveEase, driveTime, flyOver, focusPoint, isTall, leanFlip, leanSide, leanYaw, lensOffset, lookYaw, overlapShare, reachable, roadAhead, turnTo } from '../public/js/scene/chase.js';
import { colorHex, createPiece, passengersOf, pieceSlots, PIECE_SCALE, SEAT } from '../public/js/scene/vehicle.js';
import { pinPixels } from '../public/js/scene/pins.js';
import { atlasGrid, cellPlan, FOOT, hasArt, MOODS, STANDEE_CELL } from '../public/js/scene/standees.js';
import { boothMapSpot, boothSpot } from '../public/js/scene/mascots.js';
import { AMOUNT, countAt, spreadFloats } from '../public/js/scene/emotion.js';
import { planSteps } from '../public/js/scene/animator.js';
import { coinCount } from '../public/js/scene/particles.js';
import { tileTop, waveAt } from '../public/js/scene/tileGlow.js';
import { STOP_PLATE } from '../public/js/scene/trackMesh.js';
import { roadPath, TILE_TOP } from '../public/js/scene/layout.js';
import { setAssetIndex } from '../public/js/assets.js';

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} ≈ ${b}`);
const over = (a, b) => Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 0 && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 0;

test('roulette: cards print their numbers on the wheel and it stops on one that shows the roll; the spin slows down to single clicks and ends exactly on the number', () => {
  assert.deepEqual(wheelFaces(null), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.deepEqual(wheelFaces({ min: 6, max: 10 }), [6, 6, 7, 7, 8, 8, 9, 9, 10, 10]);
  assert.deepEqual(wheelFaces({ min: 1, max: 5, exact: null }), [1, 1, 2, 2, 3, 3, 4, 4, 5, 5]);
  assert.deepEqual(wheelFaces({ min: 4, max: 4, exact: 4 }), Array(10).fill(4));
  for (const limit of [null, { min: 6, max: 10 }, { min: 1, max: 5 }, { exact: 7 }, { min: 3, max: 9 }])
    for (const v of new Set(wheelFaces(limit)))
      for (const pick of [0, 0.4, 0.999, 1]) assert.equal(wheelFaces(limit)[wheelSegment(v, limit, pick) - 1], v);
  assert.deepEqual([wheelSegment(8, { min: 6, max: 10 }, 0), wheelSegment(8, { min: 6, max: 10 }, 0.9)], [5, 6]);
  assert.equal(wheelSegment(3, { min: 6, max: 10 }), 3); // never expected: its own place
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
  // the aiming sheet of the skill mode: on an upright phone the whole wheel stands above it; beside it on other screens
  for (const [w, h, sheet] of [[390, 844, 250], [360, 640, 240], [320, 568, 230]]) {
    const r = rouletteRegion('idle', w, h, { sheet });
    assert.ok(r.y + r.size <= h - sheet && r.y > 0 && r.size >= 110, `${w}×${h} ${JSON.stringify(r)}`);
    assert.ok(Math.abs(r.x + r.size / 2 - w / 2) <= 1, 'centred');
  }
  assert.deepEqual(rouletteRegion('idle', 1280, 720, { sheet: 250 }), rouletteRegion('idle', 1280, 720));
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

test('pins: readable far away, never huge close up, the current one bigger', () => {
  assert.ok(pinPixels(5) >= 46 && pinPixels(5000) <= 70);
  assert.ok(pinPixels(5, { current: true }) > pinPixels(5) && pinPixels(5000, { current: true }) <= 104);
  assert.ok(pinPixels(5, { canvasH: 1080 }) > pinPixels(5, { canvasH: 720 }));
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

test('the chase camera stands a little beside the road: the tiles ahead are clear of the pin, no piece stands in front', () => {
  const at = { x: 0, z: 0 };
  // straight on along +z: off the road by LEAN, the road leans to the right of the screen (no bend, or one to the left)
  const cell = (dir, out) => ({ dir, out, corner: dir[0] !== out[0] || dir[1] !== out[1] });
  const ahead = cell([0, 1], [0, 1]);
  assert.equal(leanSide([]), 1);
  assert.equal(leanSide([ahead, cell([0, 1], [1, 0])]), 1, 'driving along +z, +x is on the left');
  assert.equal(leanSide([ahead, cell([0, 1], [-1, 0])]), -1);
  assert.equal(leanYaw(0, 0), LEAN);
  assert.equal(leanYaw(0, 0.05, { side: -1 }), -LEAN);
  assert.equal(leanYaw(1, 1.9), 1.9, 'round a bend the look ahead is enough');
  assert.ok(LEAN > 0.35 && LEAN < 0.55, '20–30°');
  // the second tile ahead lies beside the pin on the screen (a pin is about 1.4 tiles wide there)
  assert.ok(Math.sin(LEAN) * 2 * 1.95 > 1.4);
  // somebody right behind the piece: look from the other side of the road
  assert.equal(behind(at, [{ x: 0, z: 3 }, { x: 3, z: -2 }], 0), 0, 'ahead or well beside: nothing in the way');
  assert.equal(behind(at, [{ x: 0, z: -2 }], 0), 1);
  const on = (yaw) => ({ x: -Math.sin(yaw) * 2.2, z: -Math.cos(yaw) * 2.2 });
  assert.equal(leanFlip(at, [on(LEAN)], 0, 0), true);
  assert.equal(leanFlip(at, [on(-LEAN)], 0, 0), false);
  assert.equal(leanYaw(0, 0, { side: 1, flip: true }), -LEAN);
  assert.equal(overlapShare({ x: 0, y: 0, w: 10, h: 10 }, { x: 5, y: 0, w: 10, h: 10 }), 0.5);
  assert.equal(overlapShare({ x: 0, y: 0, w: 10, h: 10 }, { x: 10, y: 0, w: 10, h: 10 }), 0);
});

test('the pay-off of a turn: a beat before the turn changes, the amount counts up to the exact value', () => {
  const kinds = (list) => planSteps(list).map((s) => s.kind);
  const landing = [{ type: 'landed', charId: 'c1' }, { type: 'moneyChanged', charId: 'c1', delta: 80 }, { type: 'turnStarted', charId: 'c2' }];
  assert.deepEqual(kinds(landing), ['landed', 'moneyChanged', 'beat', 'turnStarted']);
  assert.deepEqual(kinds([{ type: 'turnStarted', charId: 'c2' }]), ['turnStarted'], 'nothing happened: no pause');
  assert.equal(countAt(0, 80, 0), 0);
  assert.equal(countAt(0, 80, AMOUNT.count), 80);
  assert.equal(countAt(-10, -45, 9), -45);
  let last = 0;
  for (let t = 0; t <= AMOUNT.count; t += 0.05) {
    const v = countAt(0, 80, t);
    assert.ok(Number.isInteger(v) && v >= last && v <= 80);
    last = v;
  }
  assert.ok(AMOUNT.px * 0.9 >= 44, 'never smaller than 44 px');
});

test('amounts of several characters on one tile: apart from each other, inside the canvas, the acting one stays in place', () => {
  const box = (x, y, w, h) => ({ x, y, w, h });
  const clear = (a, b) => Math.abs(a.x - b.x) >= (a.w + b.w) / 2 - 0.01 || Math.abs(a.y - b.y) >= (a.h + b.h) / 2 - 0.01;
  for (const [W, top] of [[390, 160], [1280, 40]]) {
    const boxes = [box(W / 2, 300, 330, 66), box(W / 2 + 8, 304, 170, 34), box(W / 2 - 6, 296, 170, 34), box(20, 300, 170, 34), box(W / 2, 260, 60, 30)];
    const at = spreadFloats(boxes, { width: W, top }).map((p, i) => ({ ...boxes[i], ...p }));
    assert.deepEqual([at[0].x, at[0].y], [W / 2, 300], 'the first one does not move');
    for (let i = 0; i < at.length; i++) {
      assert.ok(at[i].x - at[i].w / 2 >= 0 && at[i].x + at[i].w / 2 <= W, 'inside the canvas');
      for (let j = 0; j < i; j++) assert.ok(clear(at[i], at[j]), `${W}: ${i} / ${j}`);
    }
  }
  const [a, b] = spreadFloats([box(100, 170, 80, 40), box(100, 170, 80, 40)], { width: 390, top: 150 });
  assert.ok(a.y - 20 >= 150 && (b.y - a.y >= 40 || Math.abs(b.x - a.x) >= 80), 'no room above → beside or under the first one');
  const [c] = spreadFloats([box(400, 60, 200, 60)], { width: 844, top: 0, blocks: [box(180, 40, 340, 64)] });
  assert.ok(c.y - 30 >= 72 || c.x - 100 >= 350, 'beside or under the plate, never behind it');
  // between the badges and the bubble there is no room for the full size, below the piece the waiting card may come up: it gets smaller
  const [d] = spreadFloats([box(195, 300, 240, 60)], { width: 390, top: 190, bottom: 420, blocks: [box(195, 270, 390, 60), box(195, 380, 390, 60)] });
  assert.ok(d.s < 1 && d.y - (60 * d.s) / 2 >= 190 && d.y + (60 * d.s) / 2 <= 420, JSON.stringify(d));
  // a place once taken is kept while nothing is in its way, also when a better one gets free
  const was = { x: 250, y: 220, s: 1 };
  assert.deepEqual(spreadFloats([{ ...box(195, 300, 100, 40), was }], { width: 390, top: 150 }), [was]);
  assert.notDeepEqual(spreadFloats([{ ...box(195, 300, 100, 40), was }], { width: 390, top: 150, blocks: [box(250, 230, 60, 60)] }), [was]);
});

test('the MC booth on the whole map: free ground near the acting piece, off the tiles and out from under the HUD', () => {
  const board = makeLoopBoard({ seed: 5 });
  for (const eraIndex of [0, 1, 3, 4]) {
    const L = layoutBoard(board, { eraIndex });
    const tile = L.tiles[L.era.tileIds[3]];
    const yaw = Math.PI + 0.3;
    const at = boothMapSpot(L, { tile, yaw, scale: 0.8, busy: new Set([tile.id]), tall: 2 });
    assert.ok(at, `era ${eraIndex}: a place`);
    for (const t of Object.values(L.tiles)) assert.ok(Math.hypot(t.x - at.x, t.z - at.z) > L.spacing * 0.9, `era ${eraIndex}: not on ${t.id}`);
    // the HUD covers everything left of the piece
    const right = boothMapSpot(L, { tile, yaw, scale: 0.8, seen: (x) => x > tile.x + 1 });
    if (right) assert.ok(right.x > tile.x + 1);
    assert.equal(boothMapSpot(L, { tile, yaw, seen: () => false }), null, 'no room: it stays away');
  }
});
