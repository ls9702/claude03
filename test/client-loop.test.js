// Loop maps (원작식 순환 맵) — client: 3D loop layout per era (public/js/scene/layout.js) and the pure helpers of
// public/js/shared/loop.js (era clock, 2D racetrack model, halt notes, pass tile options, admin estimate).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeLoopBoard, makeLoopRoom, DEFAULT_TURNS } from './client-loopFixture.js';
import { layoutBoard, eraSweepPoints, insideRing, lapSlots, STOP_TILES } from '../public/js/scene/layout.js';
import {
  lapSize, loopConfig, currentEraIndex, eraClock, eraClockText, lastTurnHint, forkOf, lapOrder, racetrack, haltNote, passOptionExtras, playEstimate,
  tileIdForPosition, isLoopBoard, LOOP_DEFAULTS, buffText, clubLabel,
} from '../public/js/shared/loop.js';
import { planCutins, tagLabel, fallbackText } from '../public/js/ui/cutinMap.js';
import { classifyGroup, isPaydayGroup, isBannerGroup, involvesMe, mergeGroups } from '../public/js/ui/cutinPolicy.js';

const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const board = makeLoopBoard({ seed: 3 });
const allTiles = (era) => [...era.tiles, ...Object.values(era.routes ?? {}).flatMap((r) => r.tiles)];

test('fixture: map sizes follow the contract (15 turns ≈ 81 tiles, lap min 18)', () => {
  const laps = Object.fromEntries(board.eras.map((e) => [e.id, lapSlots(e)]));
  assert.deepEqual(laps, { baby: 18, elem: 18, middle: 18, high: 18, young: 81, middle_age: 81, senior: 40 });
  for (const [id, t] of Object.entries(DEFAULT_TURNS)) assert.equal(lapSize(t), laps[id]);
  assert.equal(lapSize(5), 27);
  assert.equal(lapSize(100), 100);
  assert.equal(lapSize(1, { lapPerTurn: 5, lapMin: 10, lapMax: 50 }), 10);
  assert.deepEqual(loopConfig({ board: { loop: { lapPerTurn: 6 } } }), { ...LOOP_DEFAULTS, lapPerTurn: 6 });
  assert.equal(isLoopBoard(board), true);
  assert.equal(isLoopBoard({ eras: [{ tiles: [] }] }), false);
});

// tiles as rectangles on the ground (w along x, d along z)
const rect = (t, g = 0.03) => [t.x - t.w / 2 + g, t.z - t.d / 2 + g, t.x + t.w / 2 - g, t.z + t.d / 2 - g];
const overlap = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
/** Two neighbours of the strip share an edge (no gap), unless a piece of rainbow road (`via`) joins them. */
const touching = (L, p, q) => !!L.via[`${p.id}>${q.id}`] || overlap(rect(p, -0.06), rect(q, -0.06));

test('layout: each era is a closed, contiguous strip of right-angled legs starting on the near side', () => {
  for (let i = 0; i < board.eras.length; i++) {
    const era = board.eras[i];
    if (era.loop === false) continue; // the final race (below)
    const L = layoutBoard(board, { eraIndex: i });
    assert.equal(L.loop, true);
    assert.equal(L.closed, true);
    assert.equal(L.eraIndex, i);
    assert.equal(L.era.id, era.id);
    // only this era's tiles
    assert.equal(Object.keys(L.tiles).length, allTiles(era).length);
    for (const t of allTiles(era)) assert.ok(L.tiles[t.id], `missing ${t.id}`);
    for (const route of era.routes ? ['love', 'career', 'money'] : [null]) {
      const lap = lapOrder(era, route).map((id) => L.tiles[id]);
      assert.equal(lap.length, lapSlots(era));
      let turns = 0;
      for (let k = 0; k < lap.length; k++) {
        const [p, q] = [lap[k], lap[(k + 1) % lap.length]];
        const at = `${era.id}/${route} step ${k}`;
        assert.ok(touching(L, p, q), `${at}: a gap in the strip`);
        const d = dist(p, q);
        assert.ok(L.via[`${p.id}>${q.id}`] || (d > L.spacing * 0.75 && d < L.spacing * 1.3), `${at}: ${d}`);
        // every leg is parallel to an axis; a corner tile turns by 90°
        assert.equal(Math.abs(p.dir[0]) + Math.abs(p.dir[1]), 1, at);
        const turn = p.dir[0] * p.out[0] + p.dir[1] * p.out[1];
        assert.equal(Math.abs(turn), p.corner ? 0 : 1, at);
        if (p.corner) turns++;
      }
      assert.ok(turns >= 6, `${era.id}: more than a plain rectangle (${turns} corners)`);
    }
    // the course starts on the near half (the end towards the default camera)
    const start = L.tiles[L.startId];
    assert.equal(L.startId, era.tiles[0].id);
    assert.ok(start.z > L.era.center.z, `${era.id} start on the near side`);
    if (!era.routes) assert.deepEqual(start.dir, [1, 0], `${era.id} start heads +x`);
    assert.ok(L.era.bounds.minX < L.era.center.x && L.era.center.x < L.era.bounds.maxX);
    // the driving direction: heading 0 = +z
    for (const t of Object.values(L.tiles)) if (!t.corner) assert.ok(Math.abs(Math.sin(t.heading) - t.dir[0]) < 1e-9 && Math.abs(Math.cos(t.heading) - t.dir[1]) < 1e-9, t.id);
  }
});

test('layout: the final race era is an open winding road from the start to the goal', () => {
  const i = board.eras.length - 1;
  const era = board.eras[i];
  const L = layoutBoard(board, { eraIndex: i });
  assert.equal(L.loop, false);
  assert.equal(L.closed, false);
  assert.equal(L.goalId, era.tiles.at(-1).id);
  assert.equal(Object.keys(L.tiles).length, era.tiles.length);
  const pts = era.tiles.map((t) => L.tiles[t.id]);
  for (let k = 1; k < pts.length; k++) assert.ok(touching(L, pts[k - 1], pts[k]), `step ${k}`);
  assert.ok(dist(pts[0], pts.at(-1)) > L.spacing * 10, 'not a loop');
  assert.ok(pts.at(-1).x > pts[0].x, 'left → right');
  assert.ok(pts.filter((t) => t.corner).length >= 4, 'winding');
  const sw = eraSweepPoints(L);
  assert.ok(dist(sw[0], pts[0]) < L.spacing * 2 && dist(sw.at(-1), pts.at(-1)) < L.spacing * 2);
  // the 2D model: a hairpin without the closing cap (the goal ends the bottom row)
  const g = racetrack(era);
  assert.equal(g.linear, true);
  assert.deepEqual(g.caps.map((c) => c.side), ['right']);
  // HUD: 「노년 · 골인 경쟁」, no round counter
  const room = makeLoopRoom({ board, eraIndex: i });
  const c = eraClock(room);
  assert.equal(c.race, true);
  assert.equal(eraClockText(c), '노년 · 골인 경쟁');
  assert.equal(lastTurnHint(c), '');
});

test('layout: a different silhouette per era', () => {
  const sigs = board.eras.map((era, i) => {
    const L = layoutBoard(board, { eraIndex: i });
    assert.ok(L.era.shape, era.id);
    // the set of used lattice cells = the picture seen from above
    return [...L.grid.used].sort().join(' ');
  });
  assert.equal(new Set(sigs).size, board.eras.length);
  assert.equal(new Set(board.eras.map((_, i) => layoutBoard(board, { eraIndex: i }).era.shape)).size, board.eras.length);
});

test('layout: route eras — three equal lanes from the fork to the rejoin, each through its own part of the town', () => {
  for (const i of board.eras.map((e, k) => (e.routes ? k : -1)).filter((k) => k >= 0)) {
    const era = board.eras[i];
    const L = layoutBoard(board, { eraIndex: i });
    const fk = forkOf(era);
    const fork = L.tiles[era.tiles[fk.fork].id];
    const rejoin = L.tiles[era.tiles[fk.rejoin].id];
    const lens = [];
    const mean = {};
    for (const key of ['love', 'career', 'money']) {
      const r = L.era.routes[key];
      assert.equal(r.tileIds.length, era.routes[key].tiles.length);
      lens.push(r.tileIds.length);
      assert.ok(dist(r.start, fork) < 1e-9 && dist(r.end, rejoin) < 1e-9, key);
      const lane = r.tileIds.map((id) => L.tiles[id]);
      assert.ok(touching(L, fork, lane[0]) && touching(L, lane.at(-1), rejoin), `${key} joins the strip`);
      mean[key] = { x: lane.reduce((n, t) => n + t.x, 0) / lane.length, z: lane.reduce((n, t) => n + t.z, 0) / lane.length };
      assert.ok(Number.isFinite(r.label.x) && Number.isFinite(r.label.z));
      assert.ok(lane.some((t) => dist(t, r.label) < L.spacing * 6), `${key}: the name stands at its lane`);
      for (const other of ['love', 'career', 'money'].filter((o) => o !== key))
        for (const id of L.era.routes[other].tileIds) for (const t of lane) assert.ok(!overlap(rect(t), rect(L.tiles[id])), `${key} × ${other}`);
    }
    assert.equal(new Set(lens).size, 1);
    for (const [a, b] of [['love', 'career'], ['career', 'money'], ['love', 'money']]) assert.ok(dist(mean[a], mean[b]) > L.spacing * 2, `${era.id}: ${a} and ${b} run apart`);
    assert.ok(mean.love.z < mean.career.z && mean.career.z < mean.money.z, 'far → near: 단짝, 일, 보물');
  }
});

test('layout: no overlapping tiles, deterministic, finite for small and big eras', () => {
  const boards = [
    board,
    makeLoopBoard({ seed: 9, turns: { young: 3, middle_age: 20, baby: 1, elem: 5, middle: 8, high: 12 } }),
    makeLoopBoard({ seed: 4, turns: { young: 8, middle_age: 12 }, finalLength: 80 }),
    makeLoopBoard({ seed: 5, turns: { young: 5, middle_age: 18 }, finalLength: 20 }),
  ];
  for (const b of boards) {
    for (let i = 0; i < b.eras.length; i++) {
      const L = layoutBoard(b, { eraIndex: i });
      const tiles = Object.values(L.tiles);
      assert.equal(tiles.length, allTiles(b.eras[i]).length);
      for (const t of tiles) assert.ok(Number.isFinite(t.x) && Number.isFinite(t.z) && Number.isFinite(t.yaw));
      for (let a = 0; a < tiles.length; a++) for (let c = a + 1; c < tiles.length; c++) assert.ok(!overlap(rect(tiles[a]), rect(tiles[c])), `${tiles[a].id} vs ${tiles[c].id}`);
      for (const t of tiles) assert.equal(t.big, STOP_TILES.has(t.type), t.id);
      assert.deepEqual(layoutBoard(b, { eraIndex: i }), L);
    }
  }
  // out-of-range era index clamps; an old linear route era (tiles = [stop, merge]) still lays out as a loop
  assert.equal(layoutBoard(board, { eraIndex: 99 }).eraIndex, board.eras.length - 1);
  const old = { eras: [{ id: 'young', name: '청년', tiles: [{ id: 'y:main:0', type: 'stop', promptId: 'routeChoice' }, { id: 'y:main:1', type: 'merge' }], routes: { love: { tiles: [{ id: 'y:love:0', type: 'money' }] }, career: { tiles: [{ id: 'y:career:0', type: 'money' }] }, money: { tiles: [{ id: 'y:money:0', type: 'money' }] } } }] };
  const Lo = layoutBoard(old);
  assert.equal(Object.keys(Lo.tiles).length, 5);
});

test('layout: camera tour goes once around the loop from the start', () => {
  const L = layoutBoard(board, { eraIndex: 4 });
  const pts = eraSweepPoints(L);
  assert.equal(pts.length, 9);
  assert.ok(dist(pts[0], pts.at(-1)) < 1e-6);
  assert.ok(dist(pts[0], L.tiles[L.startId]) < L.spacing * 20);
  const xs = pts.map((p) => p.x);
  assert.ok(Math.max(...xs) - Math.min(...xs) > (L.era.bounds.maxX - L.era.bounds.minX) * 0.6);
  // the driving line is closed; a point far away is outside, the middle of the innermost lane's loop is inside
  assert.ok(dist(L.ring[0], L.ring.at(-1)) < 1e-6);
  assert.equal(insideRing(L.ring, L.era.bounds.maxX + 20, 0), false);
  assert.equal(insideRing([{ x: 0, z: 0 }, { x: 4, z: 0 }, { x: 4, z: 4 }, { x: 0, z: 4 }, { x: 0, z: 0 }], 2, 2), true);
});

test('era clock: shared era, 「청년 7/15턴」, last-turn hint', () => {
  const room = makeLoopRoom({ board, eraIndex: 4, eraRound: 7 });
  assert.equal(currentEraIndex(room), 4);
  const c = eraClock(room);
  assert.deepEqual([c.id, c.round, c.turns, c.left, c.last], ['young', 7, 15, 8, false]);
  assert.equal(eraClockText(c), '청년 7/15턴');
  assert.equal(lastTurnHint(c), '');
  const last = eraClock(makeLoopRoom({ board, eraIndex: 4, eraRound: 15 }));
  assert.equal(last.last, true);
  assert.match(lastTurnHint(last), /이번 시대 마지막 턴/);
  const kids = makeLoopBoard({ eras: ['baby', 'elem', 'middle', 'high'] });
  const fin = eraClock(makeLoopRoom({ board: kids, eraIndex: 3, eraRound: 3 }));
  assert.equal(fin.final, true);
  assert.match(lastTurnHint(fin), /결과 발표/);
  // older views: no eraIndex → the characters' era; no round → 「청년 시대」
  const old = makeLoopRoom({ board, eraIndex: 4 });
  delete old.eraIndex;
  delete old.turn.eraRound;
  assert.equal(currentEraIndex(old), 4);
  assert.equal(eraClockText(eraClock(old)), '청년 시대');
  assert.equal(tileIdForPosition(board, { eraIndex: 4, route: 'love', index: 2 }), 'young:love:2');
  assert.equal(tileIdForPosition(board, { eraIndex: 0, route: 'main', index: -1 }), 'baby:main:0');
});

test('2D racetrack: every tile once, no overlap, lap neighbours adjacent, branch zone in the top row', () => {
  for (const era of [...board.eras, ...makeLoopBoard({ seed: 5, turns: { young: 3, middle_age: 30, baby: 1 } }).eras]) {
    const g = racetrack(era);
    const ids = g.cells.map((c) => c.id);
    assert.equal(new Set(ids).size, ids.length, `${era.id} duplicates`);
    assert.deepEqual([...ids].sort(), allTiles(era).map((t) => t.id).sort(), era.id);
    const used = new Set();
    const mark = (row, col, rs = 1, cs = 1, what = '') => {
      for (let r = row; r < row + rs; r++)
        for (let c = col; c < col + cs; c++) {
          const k = `${r},${c}`;
          assert.ok(!used.has(k), `${era.id}: ${what} overlaps at ${k}`);
          assert.ok(r >= 1 && r <= g.rows && c >= 1 && c <= g.cols, `${era.id}: ${k} outside`);
          used.add(k);
        }
    };
    for (const c of g.cells) mark(c.row, c.col, c.rowSpan ?? 1, 1, c.id);
    for (const l of g.labels) mark(l.row, l.col, 1, 1, `label ${l.route}`);
    for (const c of g.caps) mark(c.row, c.col, c.rowSpan, 1, `cap ${c.side}`);
    if (g.road) mark(g.road.row, g.road.col, 1, g.road.colSpan, 'road');
    // walking neighbours are adjacent on the grid, except the two turns (caps) and the road gap
    for (const route of era.routes ? ['love', 'career', 'money'] : ['career']) {
      const lap = lapOrder(era, route).map((id) => g.cells.find((c) => c.id === id));
      let jumps = 0;
      for (let k = 0; k < lap.length; k++) {
        const a = lap[k];
        const b = lap[(k + 1) % lap.length];
        const rowsA = [a.row, a.row + (a.rowSpan ?? 1) - 1];
        const rowsB = [b.row, b.row + (b.rowSpan ?? 1) - 1];
        const rowOverlap = rowsA[0] <= rowsB[1] && rowsB[0] <= rowsA[1];
        const adjacent = rowOverlap && Math.abs(a.col - b.col) <= 2; // the label column sits between the fork and the lanes
        if (!adjacent) jumps++;
      }
      assert.ok(jumps <= 2, `${era.id}/${route}: ${jumps} jumps`);
    }
    if (era.routes) {
      const fork = g.cells.find((c) => c.fork);
      assert.equal(fork.row, 1);
      assert.equal(fork.rowSpan, 3);
      assert.deepEqual(g.labels.map((l) => l.route), ['love', 'career', 'money']);
      assert.equal(g.rows, 4);
    } else assert.equal(g.rows, 2);
    assert.ok(g.cells.find((c) => c.start));
  }
  // an 81-tile route era fits in ≈ 42 columns (both rows about the same length)
  const g = racetrack(board.eras[4]);
  assert.ok(g.cols <= 44, `${g.cols} columns`);
});

test('halt notes, pass tile options, admin estimate', () => {
  assert.equal(haltNote({ type: 'moved', halted: 'salary' }).text, '💵 월급날! 멈춤');
  assert.match(haltNote({ type: 'moved', halted: 'pass', remaining: 3 }).text, /찬스 광장 \(남은 3칸\)/);
  assert.equal(haltNote({ type: 'moved', halted: 'stop' }).icon, '🔀');
  assert.equal(haltNote({ type: 'moved', resumed: true }).icon, '🚶');
  assert.equal(haltNote({ type: 'moved', wrapped: true }).icon, '🔁');
  assert.equal(haltNote({ type: 'moved', path: ['a'] }), null);
  assert.equal(haltNote({ type: 'landed' }), null);
  const p = { kind: 'passTile', options: [] };
  const wish = passOptionExtras(p, { id: 'wish', cost: 20, chance: 0.55, money: 100 });
  assert.equal(wish.icon, '🙏');
  assert.deepEqual(wish.badges, ['🙏 시주 20만원', '✨ 성공 55%', '💰 성공 시 +100만원', '🍀 운 +1']);
  assert.deepEqual(passOptionExtras(p, { id: 'wish', cost: 20, desc: '시주 20만원 · 확률 55%' }).badges, []); // the server desc says it
  assert.deepEqual(passOptionExtras(p, { id: 'pass', buff: { id: 'salaryX2', name: '월급 두 배', icon: '💵' } }).badges, ['💵 월급 두 배 버프']);
  assert.deepEqual(passOptionExtras(p, { id: 'pass', buff: { name: '성장 버프', icon: '📈' } }).badges, ['📈 성장 버프']);
  assert.deepEqual(passOptionExtras(p, { id: 'pass', desc: '📈 성장 버프: 능력치 +1 더', buff: { name: '성장 버프', icon: '📈' } }).badges, []);
  assert.equal(buffText({ name: '액땜', icon: '🛡️' }), '🛡️ 액땜');
  assert.equal(passOptionExtras(p, { id: 'jobChange', jobId: 'chef' }).icon, '💼');
  assert.equal(passOptionExtras(p, { id: 'pass' }).badges.length, 0);
  assert.deepEqual(passOptionExtras({ kind: 'shop' }, { id: 'x', icon: '⭐' }), { icon: '⭐', badges: [] });
  assert.equal(clubLabel('band', { balance: { clubs: { options: [{ id: 'band', name: '밴드부', icon: '🎸' }] } } }), '🎸 밴드부');
  assert.equal(clubLabel({ name: '운동부', icon: '⚽' }), '⚽ 운동부');
  assert.equal(clubLabel('study'), '📚 공부 동아리');
  const est = playEstimate({ turns: 53, characters: 8 });
  assert.equal(est.minutes, 106);
  assert.equal(est.long, true);
  assert.equal(playEstimate({ turns: 10, characters: 2 }).long, false);
});

// ---------- cut-ins / policy ----------

test('cut-ins: ONE era transition group with every eraChanged of the batch folded in (studio + news)', () => {
  const ev = [
    { type: 'turnStarted', charId: 'c3' },
    { type: 'spun', charId: 'c3', value: 4 },
    { type: 'moved', charId: 'c3', path: ['a'] },
    { type: 'landed', charId: 'c3', tileId: 'a', tileType: 'money', cutin: false },
    { type: 'eraTransition', fromEraId: 'high', toEraId: 'young', eraIndex: 4, turns: 15, lap: 81, mcStudio: true, mc: [{ speaker: 'bomi', line: '청년 시대!' }], cutin: true },
    ...['c1', 'c2', 'c3'].map((id) => ({ type: 'eraChanged', charId: id, era: 'young', eraId: 'young', eraName: '청년', cutin: false })),
    { type: 'moneyChanged', charId: 'c2', delta: 30, reason: 'allowance' },
    { type: 'newsFlash', eraId: 'young', title: '취업 한파', mc: [{ speaker: 'hoya', line: '멍!' }] },
    { type: 'turnStarted', charId: 'c1' },
  ];
  const groups = planCutins(ev);
  const t = groups.filter((g) => g.anchor.type === 'eraTransition');
  assert.equal(t.length, 1);
  assert.equal(groups.filter((g) => g.anchor.type === 'eraChanged').length, 0);
  assert.deepEqual(t[0].entrants, ['c1', 'c2', 'c3']);
  assert.equal(t[0].eraName, '청년');
  assert.equal(t[0].news.title, '취업 한파');
  assert.equal(t[0].studio.length, 2);
  assert.deepEqual(t[0].money, [{ charId: 'c2', delta: 30, reason: 'allowance' }]);
  assert.equal(tagLabel({ type: 'eraTransition', toEraName: '청년' }), '🗺️ 청년 시대 개막');
  assert.match(fallbackText({ type: 'eraTransition', toEraName: '청년', turns: 15 }), /모두 함께 청년 시대로! 이번 시대는 15턴/);
  // big + shared: full for everyone (compact spectators too), never merged into a character's group
  assert.equal(classifyGroup(t[0], { mine: ['c9'], mode: 'compact' }), 'full');
  assert.equal(involvesMe(t[0], ['c9']), true);
  assert.equal(mergeGroups(groups, { mine: [] }).filter((g) => g.anchor.type === 'eraTransition').length, 1);
});

test('policy: 💵 월급날 landings are banners unless big; 찬스 광장 「지나가기」 and buffs are banners', () => {
  const pay = { anchor: { type: 'landed', tileType: 'salary', charId: 'c1' }, charId: 'c1', delta: 120, texts: [], money: [], involved: ['c1'] };
  assert.equal(isPaydayGroup(pay), true);
  assert.equal(classifyGroup(pay, { mine: ['c1'] }), 'banner');
  assert.equal(classifyGroup({ ...pay, delta: 500 }, { mine: ['c1'] }), 'full');
  assert.equal(classifyGroup(pay, { mine: [], mode: 'off' }), 'skip');
  const passed = { anchor: { type: 'promptResolved', kind: 'passTile', result: 'passed', charId: 'c1' }, charId: 'c1' };
  assert.equal(isBannerGroup(passed), true);
  assert.equal(classifyGroup(passed, { mine: ['c1'] }), 'banner');
  const wish = { anchor: { type: 'promptResolved', kind: 'passTile', result: 'wishOk', charId: 'c1', cutin: true }, charId: 'c1' };
  assert.equal(classifyGroup(wish, { mine: ['c1'] }), 'full');
  const buffs = planCutins([{ type: 'chanceBuff', charId: 'c1', buff: { id: 'salaryX2', name: '월급 두 배', icon: '💵' }, action: 'gained' }]);
  assert.equal(buffs.length, 1);
  assert.equal(isBannerGroup(buffs[0]), true);
  // as a follow-up of the pass result → a chip of that group
  const g = planCutins([{ type: 'promptResolved', kind: 'passTile', result: 'passed', charId: 'c1', cutin: true }, { type: 'chanceBuff', charId: 'c1', buff: { name: '액땜', icon: '🛡️' }, action: 'gained' }]);
  assert.equal(g.length, 1);
  assert.equal(g[0].buffs[0].buff.name, '액땜');
});
