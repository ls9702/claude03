// The board world: road courses (scene/track.js), the driving path (scene/layout.js), town plans (scene/town.js) and their geometry
// (scene/trackMesh.js, scene/eraWorld.js) — no WebGL.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeLoopBoard } from './client-loopFixture.js';
import { TILE_STEP, COURSES, loopCourse, branchCourse, finalCourse, shareTiles } from '../public/js/scene/track.js';
import { DETOUR_TILES, LAYOUT_DEFAULTS, STOP_TILES, TILE_TOP, layoutBoard, roadPath } from '../public/js/scene/layout.js';
import { PAD_MODELS, PLATE_SIZE, SIGHT, TOWNS, liteItem, onWater, planTown, standSize, sightLimits } from '../public/js/scene/town.js';
import { STOP_PLATE, trackGeometry } from '../public/js/scene/trackMesh.js';
import { TOWN_TRIS, fitBudget, flatsGeometry } from '../public/js/scene/eraWorld.js';
import { SEASONS, kitInfo, kitLow, kitTris, loadKit, mergeKit, resetKit } from '../public/js/scene/kit.js';
import { ERA_SKY, isLamp, isPane, nightLights } from '../public/js/scene/eraWorld.js';

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '../public/assets/models/kit');
const withKit = async (t) => {
  t.after(resetKit);
  assert.equal(await loadKit({ load: (n) => readFile(path.join(DIR, n)) }), true);
};
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const board = makeLoopBoard({ seed: 3 });
const WORLDS = ['real', 'chiikawa'];
const plan = (i, world, opts = {}) => {
  const layout = layoutBoard(board, { eraIndex: i });
  return { layout, plan: planTown(layout, { eraId: board.eras[i].id, world, info: kitInfo, seasons: SEASONS, ...opts }) };
};
const sizeOf = (it) => {
  const s = kitInfo(it.id).size;
  const k = typeof it.scale === 'number' ? [it.scale, it.scale, it.scale] : it.scale ?? [1, 1, 1];
  const quarter = Math.abs(Math.sin(it.yaw ?? 0)) > 0.5;
  return { w: (quarter ? s[2] * k[2] : s[0] * k[0]), d: (quarter ? s[0] * k[0] : s[2] * k[2]), h: s[1] * k[1] + (it.y ?? 0) };
};

test('courses: right-angled lattice paths with the wanted number of steps for every tile count', () => {
  const legs = (p, tag) => {
    for (let i = 1; i < p.length; i++) assert.ok((p[i][0] === p[i - 1][0]) !== (p[i][1] === p[i - 1][1]), `${tag}: leg ${i} is axis-parallel`);
  };
  const flat = (c) => Object.values(c).flatMap((v) => (Array.isArray(v?.[0]) ? [v] : []));
  for (const id of ['baby', 'elem', 'middle', 'high', 'default'])
    for (let n = 18; n <= 100; n++) {
      const c = loopCourse(id, n);
      for (const p of Array.isArray(c[0]) ? [c] : flat(c)) legs(p, `${id} ${n}`);
    }
  for (const id of ['young', 'middle_age'])
    for (const [lanes, main] of [[8, 10], [12, 15], [19, 24], [29, 36], [36, 45], [45, 55]]) for (const p of flat(branchCourse(id, lanes, main))) legs(p, `${id} ${lanes}/${main}`);
  for (let n = 20; n <= 80; n += 5) {
    const c = finalCourse('senior', n);
    for (const p of Array.isArray(c[0]) ? [c] : flat(c)) legs(p, `senior ${n}`);
  }
  assert.ok(Object.values(COURSES).every((c) => c.label));
  // tiles are shared out over the straight legs by length, none lost
  const shares = shareTiles([5, 3, 8], 16);
  assert.equal(shares.reduce((a, b) => a + b, 0), 16);
  assert.ok(shares[2] > shares[1]);
});

test('roadPath: a smooth driving line through the tiles, headings along the road, stops at the tiles', () => {
  const L = layoutBoard(board, { eraIndex: 1 });
  const ids = L.era.tileIds.slice(0, 9);
  const p = roadPath(L, ids);
  assert.equal(p.stops.length, ids.length);
  ids.forEach((id, i) => {
    const q = p.at(p.stops[i]);
    assert.ok(dist(q, L.tiles[id]) < 0.05, id);
    assert.ok(Math.cos(q.yaw - L.tiles[id].heading) > 0.99, `${id}: drives in the tile's direction`);
  });
  assert.ok(p.length > 7 * TILE_STEP && p.length < 10 * TILE_STEP);
  // no jumps, no sharp turns between samples, never off the strip
  for (let i = 1; i < p.points.length; i++) {
    const [a, b] = [p.points[i - 1], p.points[i]];
    assert.ok(dist(a, b) < 0.5);
    assert.ok(Math.cos(b.yaw - a.yaw) > 0.8, `turn at ${i}`);
    assert.ok(Object.values(L.tiles).some((t) => Math.abs(b.x - t.x) < t.w / 2 + 0.2 && Math.abs(b.z - t.z) < t.d / 2 + 0.2), `sample ${i} on the road`);
  }
  // across the start of the loop, and a single tile
  const wrap = roadPath(L, [L.era.tileIds.at(-1), L.era.tileIds[0]]);
  assert.ok(wrap.length < 1.4 * TILE_STEP);
  assert.equal(roadPath(L, [ids[0]]).length, 0);
  assert.deepEqual(roadPath(L, []).points, []);
});

test('town: deterministic, nothing on the track, both worlds and every era with their own look', async (t) => {
  await withKit(t);
  const seen = new Set();
  for (const world of WORLDS)
    board.eras.forEach((era, i) => {
      const tag = `${era.id} ${world}`;
      const { layout: L, plan: P } = plan(i, world);
      assert.deepEqual(plan(i, world).plan.items, P.items, `${tag}: deterministic`);
      assert.ok(P.items.length > 300, `${tag}: ${P.items.length} items`);
      for (const it of P.items) assert.ok(kitInfo(it.id), `${tag}: unknown model ${it.id}`);
      // buildings, trees and landmarks stand beside the strip (the pads may touch the kerb)
      const tiles = Object.values(L.tiles);
      for (const it of P.items) {
        if (it.far) continue;
        for (const q of tiles) assert.ok(Math.abs(it.x - q.x) > q.w / 2 - 0.02 || Math.abs(it.z - q.z) > q.d / 2 - 0.02, `${tag}: ${it.id} stands on ${q.id}`);
      }
      // … and nothing but the pads' own landmarks touches the bigger raised STOP plates
      const plate = (LAYOUT_DEFAULTS.tileWidth * STOP_PLATE.size) / 2;
      for (const q of tiles.filter((x) => x.big))
        for (const it of P.items) {
          if (it.far || it.tile) continue;
          const { hw, hd } = standSize(it, kitInfo);
          assert.ok(Math.abs(it.x - q.x) >= plate + hw || Math.abs(it.z - q.z) >= plate + hd, `${tag}: ${it.id} on the plate of ${q.id}`);
        }
      // streets run on free lattice cells: they meet the strip, they never replace a tile
      for (const s of P.streets) assert.ok(!L.grid.used.has(`${s.i},${s.k}`), `${tag}: street on the track`);
      assert.ok(P.streets.some((s) => s.zebra), `${tag}: zebra crossings at the track`);
      assert.ok(P.signs.length >= 1 && P.signs.every((s) => s.text === 'STOP' || /[가-힣郎]/.test(s.text)), `${tag}: Korean shop signs`);
      // a standing STOP sign at the paydays / forks / islands (where there is room), looking at the pieces that come
      const halts = tiles.filter((q) => ['salary', 'stop', 'island'].includes(q.type));
      const stops = P.items.filter((it) => it.id === 'sign-stop');
      assert.ok(stops.length >= Math.ceil(halts.length * 0.6), `${tag}: ${stops.length} STOP signs for ${halts.length} halts`);
      assert.equal(P.signs.filter((s) => s.text === 'STOP').length, stops.length);
      for (const it of stops) {
        const q = L.tiles[it.tile];
        assert.ok(Math.sin(it.yaw) * q.dir[0] + Math.cos(it.yaw) * q.dir[1] < -0.9, `${tag}: STOP sign faces the road`);
      }
      // nobody models creatures, and the landmarks of one kind keep their distance
      const spots = [...new Set(P.items.filter((it) => /^(temple|pagoda)$/.test(it.id) && it.tile).map((it) => it.tile))].map((id) => L.tiles[id]);
      for (const a of spots) for (const b of spots) if (a !== b) assert.ok(Math.max(Math.abs(a.x - b.x), Math.abs(a.z - b.z)) >= L.spacing * 6, `${tag}: pagodas side by side`);
      seen.add(JSON.stringify([...new Set(P.items.map((it) => it.id))].sort()));
    });
  assert.equal(seen.size, WORLDS.length * board.eras.length, 'every era × world has its own set of models');
});

test('town: worlds never mix (no 🐹 landmark in the city, no city landmark in the 🐹 countryside)', async (t) => {
  await withKit(t);
  board.eras.forEach((era, i) => {
    for (const world of WORLDS)
      for (const it of plan(i, world).plan.items) {
        const w = kitInfo(it.id).world;
        assert.ok(!w || w === 'both' || w === 'shared' || w === world, `${era.id} ${world}: ${it.id} belongs to ${w}`);
      }
  });
});

test('town: sight lines — nothing hides the acting piece or the tiles ahead of it from the chase camera', async (t) => {
  await withKit(t);
  for (const world of WORLDS)
    for (const i of [0, 3, 4, 6]) {
      const { layout: L, plan: P } = plan(i, world);
      const S = sightLimits(L, P.bounds);
      const tall = P.items.filter((it) => !it.far && !it.tile && /^(house|cottage|shop|flat|office|tower|apartment|hanok|store|warehouse|school|campus|hospital|temple|mushroom-house|ramen|armor)/.test(it.id));
      assert.ok(tall.length > 5, `${board.eras[i].id} ${world}`);
      let bad = 0;
      for (const it of tall) {
        const { w, d, h } = sizeOf(it);
        // (half a unit of tolerance: roofs are lower at their edges than their bounding box)
        if (h > S.limitAt(it.x - w / 2 + 0.5, it.z - d / 2 + 0.5, it.x + w / 2 - 0.5, it.z + d / 2 - 0.5) + 0.6) bad++;
      }
      assert.equal(bad, 0, `${board.eras[i].id} ${world}: ${bad} of ${tall.length} buildings in the way`);
    }
  assert.ok(SIGHT.back > 10 && SIGHT.ahead.length >= 4);
});

test('town: landmarks stand next to their tiles; three clearly different districts; water and the far edge', async (t) => {
  await withKit(t);
  // every detour tile type has a landmark; the fork / payday / island plates get their own pads
  for (const type of DETOUR_TILES) assert.ok(PAD_MODELS[type]?.slim?.length, type);
  const { layout: L, plan: P } = plan(4, 'real');
  const temples = Object.values(L.tiles).filter((q) => q.type === 'temple');
  assert.ok(temples.length > 0);
  const near = temples.filter((q) => P.items.some((it) => it.tile && /pagoda|temple|bell/.test(it.id) && dist(it, q) < 5));
  assert.ok(near.length >= temples.length * 0.5, `${near.length} of ${temples.length} temples with a pagoda beside them`);
  const floors = ['love', 'career', 'money'].map((k) => TOWNS.young.districts[k].floor);
  assert.equal(new Set(floors).size, 3);
  for (const era of ['young', 'middle_age']) for (const lots of ['lots', 'lotsChiikawa']) {
    const sets = ['love', 'career', 'money'].map((k) => (TOWNS[era].districts[k][lots] ?? TOWNS[era].districts[k].lots).slice().sort().join());
    assert.equal(new Set(sets).size, 3, `${era} ${lots}: three different streets`);
  }
  // eras by the water: nothing but boats and islands (rocks, hills) stands on it, the railway ends on the shore
  let wet = 0;
  for (const world of WORLDS)
    board.eras.forEach((era, i) => {
      const p = plan(i, world).plan;
      if (!p.water?.length) return;
      wet++;
      for (const it of p.items) if (onWater(p, it.x, it.z)) assert.match(it.id, /^(boat|ship|buoy|dock|canoe|lighthouse|rock|hill|mountain|harbour)/, `${era.id} ${world}: ${it.id} on the water`);
      assert.ok(p.items.some((it) => /^(boat|ship)/.test(it.id) && onWater(p, it.x, it.z)), `${era.id} ${world}: boats`);
      if (p.rail) for (const u of [p.rail.a, p.rail.b]) assert.ok(!onWater(p, p.rail.horizontal ? u : p.rail.line, p.rail.horizontal ? p.rail.line : u), `${era.id} ${world}: rails in the water`);
    });
  assert.ok(wet >= 4);
  // the horizon is closed all round
  for (const side of [(it) => it.x, (it) => it.z]) {
    const far = P.items.filter((it) => it.far).map(side);
    assert.ok(Math.min(...far) < side({ x: P.bounds.minX, z: P.bounds.minZ }) && Math.max(...far) > side({ x: P.bounds.maxX, z: P.bounds.maxZ }));
  }
});

test('budgets: the town is fitted into the triangles of the quality; low / TV use light builds of the same models', async (t) => {
  await withKit(t);
  assert.ok(TOWN_TRIS.high > TOWN_TRIS.low && TOWN_TRIS.low > TOWN_TRIS.tv);
  for (const world of WORLDS)
    for (const i of [4, 5, 6]) {
      const { layout: L, plan: P } = plan(i, world);
      const full = fitBudget(P.items, TOWN_TRIS.high, L.era.center, { lite: (it) => liteItem(it, kitInfo, kitLow) });
      assert.ok(kitTris(full) <= TOWN_TRIS.high, `${board.eras[i].id} ${world} high`);
      assert.ok(full.length > P.items.length * 0.8, 'swapped for lighter models rather than left out');
      const low = plan(i, world, { density: 0.6, low: true }).plan;
      const lite = low.items.map((it) => liteItem(it, kitInfo, kitLow)).filter(Boolean);
      assert.ok(kitTris(lite) < kitTris(low.items) * 0.75);
      for (const it of lite) assert.ok(kitInfo(it.id), it.id);
      const tv = fitBudget(lite, TOWN_TRIS.tv, L.era.center);
      assert.ok(kitTris(tv) <= TOWN_TRIS.tv);
      // the landmarks beside the tiles are never dropped
      assert.equal(tv.filter((it) => it.tile).length, lite.filter((it) => it.tile).length);
    }
  // a stand-in keeps the footprint and height of the building it replaces
  const a = liteItem({ id: 'house-c', x: 0, z: 0 }, kitInfo, kitLow);
  assert.notEqual(a.id, 'house-c');
  const [big, small] = [sizeOf({ id: 'house-c' }), sizeOf(a)];
  assert.ok(Math.abs(big.w - small.w) < big.w * 0.12 && Math.abs(big.h - small.h) < big.h * 0.12);
});

test('track mesh: one face per tile, STOP plates raised, finite, within the triangle budget', () => {
  board.eras.forEach((era, i) => {
    const L = layoutBoard(board, { eraIndex: i });
    const asked = [];
    const g = trackGeometry(L, { uvOf: (q) => (asked.push(q.id), [0, 0, 1, 1]) });
    assert.equal(new Set(asked).size, Object.keys(L.tiles).length, `${era.id}: a picture for every tile`);
    for (const geo of [g.slab, g.faces]) {
      assert.ok(geo.attributes.position.array.every(Number.isFinite) && geo.attributes.normal.array.every(Number.isFinite));
      geo.computeBoundingBox();
    }
    assert.ok(g.faces.boundingBox.max.y >= TILE_TOP + STOP_PLATE.lift - 0.02 && g.faces.boundingBox.max.y < TILE_TOP + 0.3, `${era.id}: plates above the strip`);
    assert.ok(g.faces.boundingBox.min.y >= TILE_TOP - 0.05);
    const tris = (g.slab.attributes.position.count + g.faces.attributes.position.count) / 3;
    assert.ok(tris < 6500, `${era.id}: ${tris} triangles`);
    g.slab.dispose();
    g.faces.dispose();
  });
  assert.equal(PLATE_SIZE, STOP_PLATE.size);
  assert.ok(STOP_TILES.has('salary') && LAYOUT_DEFAULTS.spacing === TILE_STEP);
});

test('ground flats: streets, floors and pads are one geometry just above the grass, below the tiles', async (t) => {
  await withKit(t);
  for (const i of [0, 4, 6]) {
    const { layout: L, plan: P } = plan(i, 'chiikawa');
    const g = flatsGeometry(P, L);
    g.computeBoundingBox();
    assert.ok(g.boundingBox.min.y >= 0 && g.boundingBox.max.y < TILE_TOP, `${board.eras[i].id}: ${g.boundingBox.min.y}…${g.boundingBox.max.y}`);
    assert.ok(g.attributes.position.array.every(Number.isFinite));
    assert.ok(g.attributes.position.count / 3 < 16000);
    g.dispose();
  }
});

test('the night town of 중년: only panes and lamp heads light up, the glow repaints them and nothing else', async (t) => {
  await withKit(t);
  assert.deepEqual(Object.keys(ERA_SKY).filter((id) => ERA_SKY[id].night), ['middle_age']);
  assert.ok(isPane({ slot: 'glass', hex: '#ff0000' }) && !isPane({ slot: 'wall', hex: '#8bdbff' }) && isPane({ slot: null, hex: '#8bdbff' }));
  assert.ok(isLamp({ slot: null, hex: '#fffcad' }) && !isLamp({ slot: null, hex: '#fff0d2' }));
  assert.deepEqual([nightLights({ id: 'car-taxi', x: 1, z: 1 }), nightLights({ id: 'lamp-street', x: 1, z: 1 }), nightLights({ id: 'tower-a', x: 4, z: 9 })], [0, 2, 2]);
  const homes = Array.from({ length: 40 }, (_, i) => nightLights({ id: 'house-a', x: i * 1.95, z: i * 3.9 }));
  assert.ok(homes.some((v) => v === 0) && homes.filter((v) => v > 0).length > 20, 'most houses are awake, some sleep');
  const item = { id: 'house-a', x: 0, z: 0 };
  const day = mergeKit([item]).attributes.color.array;
  const lit = mergeKit([item], { glow: (p) => (isPane(p) ? [9, 5, 1] : null) }).attributes.color.array;
  let changed = 0;
  for (let i = 0; i < day.length; i += 3) {
    if (lit[i] === 9) changed++;
    else assert.deepEqual([...lit.slice(i, i + 3)], [...day.slice(i, i + 3)]);
  }
  assert.ok(changed > 0 && changed < day.length / 6, `${changed} of ${day.length / 3} corners are window`);
});
