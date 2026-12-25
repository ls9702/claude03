// 3D model kit: the packed CC0 models (public/assets/models/kit), scene/kit.js and the procedural scene/landmarks.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SEASONS, VARIANTS, kitGeometry, kitIds, kitInfo, kitLow, kitReady, kitTris, loadKit, mergeKit, resetKit } from '../public/js/scene/kit.js';
import { landmarkIds, landmarkInfo } from '../public/js/scene/landmarks.js';
import { mergeColored } from '../public/js/scene/geo.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIR = path.join(ROOT, 'public/assets/models/kit');
const load = (name) => readFile(path.join(DIR, name));
const index = JSON.parse(readFileSync(path.join(DIR, 'kit.json'), 'utf8'));
/** Every test starts from a freshly loaded kit and leaves nothing behind (files of a shard share the module). */
const withKit = async (t) => {
  resetKit();
  t.after(resetKit);
  assert.equal(await loadKit({ load }), true);
};
const near = (a, b, eps, msg) => assert.ok(Math.abs(a - b) <= eps, `${msg}: ${a} ≈ ${b}`);
const count = (g) => g.attributes.position.count / 3;
/** Positions / normals / colours finite, unit normals, colours 0..1, no degenerate bounds. */
function checkGeometry(id, g, info) {
  const { position, normal, color } = g.attributes;
  assert.equal(g.index, null, `${id}: non-indexed`);
  assert.equal(count(g), info.tris, `${id}: tris`);
  assert.ok(normal.count === position.count && color.count === position.count, `${id}: attribute lengths`);
  let bad = 0;
  const lo = [1e9, 1e9, 1e9];
  const hi = [-1e9, -1e9, -1e9];
  for (let i = 0; i < position.array.length; i += 3) {
    const l = Math.hypot(normal.array[i], normal.array[i + 1], normal.array[i + 2]);
    if (!(Math.abs(l - 1) < 0.01)) bad++;
    for (let k = 0; k < 3; k++) {
      const p = position.array[i + k];
      const c = color.array[i + k];
      if (!Number.isFinite(p) || !(c >= 0 && c <= 1)) bad++;
      if (p < lo[k]) lo[k] = p;
      if (p > hi[k]) hi[k] = p;
    }
  }
  assert.equal(bad, 0, `${id}: finite positions, unit normals, colours in 0..1`);
  for (let k = 0; k < 3; k++) near(hi[k] - lo[k], info.size[k], 0.01, `${id}: size ${k}`);
}

test('pack files: small, valid index, every model inside the binary', () => {
  const bin = statSync(path.join(DIR, 'kit.bin')).size;
  assert.ok(bin + statSync(path.join(DIR, 'kit.json')).size < 1.2 * 1024 * 1024, 'raw total ≤ 1.2 MB');
  assert.equal(index.version, 1);
  const ids = Object.keys(index.models);
  assert.ok(ids.length >= 110, `${ids.length} models`);
  for (const id of ids) {
    const e = index.models[id];
    assert.match(id, /^[a-z0-9]+(-[a-z0-9]+)*$/);
    assert.ok(e.o >= 0 && e.o < bin && e.v > 2 && e.t > 0 && e.t <= 1000, `${id}: header`);
    assert.ok(e.size.every((x) => x > 0) && e.pal.length % 6 === 0 && /^[0-9a-f]+$/.test(e.pal), `${id}: size / palette`);
    assert.ok(e.cat && e.src, `${id}: category / source`);
    if (e.variants) assert.ok(VARIANTS[e.variants], `${id}: variant set ${e.variants}`);
    assert.equal(landmarkInfo(id), null, `${id} is not also a landmark`);
  }
});

test('every id: finite geometry on the ground, within its triangle budget', async (t) => {
  await withKit(t);
  const ids = kitIds();
  assert.equal(new Set(ids).size, ids.length);
  const max = { tree: 180, bush: 170, flower: 400, rock: 140, house: 760, tower: 900, office: 900, shop: 1000, vehicle: 500, animal: 280, street: 180, food: 200, stall: 620, piece: 700 };
  for (const id of ids) {
    const info = kitInfo(id);
    const g = kitGeometry(id);
    checkGeometry(id, g, info);
    g.dispose();
    assert.ok(info.tris <= (max[info.category] ?? 900), `${id}: ${info.tris} tris (${info.category})`);
    if (landmarkInfo(id)) assert.ok(info.tris <= 700, `${id}: landmark ≤ 700 tris`);
    if (!['piece-car-wheel', 'cloud'].includes(id)) near(info.box.min[1], 0, 0.2, `${id}: stands on y = 0`);
    if (info.low) assert.ok(kitInfo(info.low).tris < info.tris, `${id}: low version is lighter`);
  }
  assert.equal(kitLow('fountain'), 'fountain');
});

test('coverage: the categories, worlds and tags the town needs', async (t) => {
  await withKit(t);
  for (const [category, n] of Object.entries({ tower: 10, office: 5, shop: 8, house: 15, apartment: 4, tree: 8, bush: 5, flower: 5, rock: 5, fence: 3, street: 10, vehicle: 10, train: 8, boat: 6, playground: 4, farm: 10, animal: 5, stall: 6, winter: 4, prize: 10, food: 5, landmark: 10, piece: 3 })) {
    assert.ok(kitIds({ category }).length >= n, `${category}: ${kitIds({ category }).length}`);
  }
  for (const id of ['hanok', 'temple', 'pagoda', 'bell-pavilion', 'school', 'school-field', 'flagpole', 'apartment', 'tower-n', 'stall-bunsik', 'store', 'dolharubang', 'yuchae', 'gate-goal', 'rail-tunnel', 'ferris-wheel', 'harbour-crane', 'lighthouse', 'ramen-shop', 'armor-workshop', 'sento', 'kuji-stall', 'weed-field', 'mushroom-house', 'chimera-cave', 'piece-car']) assert.ok(kitInfo(id), id);
  const cw = kitIds({ world: 'chiikawa' });
  assert.ok(cw.includes('ramen-shop') && cw.includes('tree-round') && !cw.includes('hanok'));
  assert.ok(kitIds({ world: 'real', strict: true }).every((id) => kitInfo(id).world === 'real'));
  assert.ok(!kitIds({ world: 'real' }).includes('sento'));
  assert.ok(kitIds({ tag: 'farm' }).includes('cow'));
  // sign plates: position, size and direction for a label the caller draws
  for (const id of ['school', 'store', 'apartment', 'ramen-shop', 'armor-workshop', 'sento', 'kuji-stall', 'stall-bunsik', 'gate-goal', 'temple', 'hospital', 'campus', 'weed-field']) {
    const s = kitInfo(id).sign;
    assert.ok(s && [...s.pos, ...s.size, s.yaw].every(Number.isFinite) && s.size.every((x) => x > 0.1), `${id}: sign`);
  }
  // toy car: four wheels on the ground, seats inside the body
  const car = kitInfo('piece-car');
  assert.equal(car.wheels.length, 4);
  for (const [, y] of car.wheels) near(y, car.radius, 0.01, 'wheel centre = radius');
  for (const s of [car.seats.driver, car.seats.driverLeft, car.seats.partner, ...car.seats.pets]) assert.ok(Math.abs(s[0]) < car.size[0] / 2 && Math.abs(s[2]) < car.size[2] / 2);
});

test('colours: tint, slots, gradients, variants, snow', async (t) => {
  await withKit(t);
  const colors = (id, opts) => [...kitGeometry(id, opts).attributes.color.array];
  const has = (arr, hex) => {
    const lin = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    for (let i = 0; i < arr.length; i += 3) if (lin.every((v, k) => Math.abs(arr[i + k] - v) < 0.012)) return true;
    return false;
  };
  for (const id of ['piece-car', 'car-sedan']) {
    assert.ok(has(colors(id, { tint: '#2fa84f' }), '#2fa84f'), `${id}: string tint = the body slot`);
    assert.ok(!has(colors(id), '#2fa84f'));
    assert.deepEqual(colors(id, { tint: '#2fa84f' }), colors(id, { tint: { body: '#2fa84f' } }));
  }
  assert.notDeepEqual(colors('tree-round', { tint: ['#f0672e', '#ffc23a'] }), colors('tree-round', { tint: '#f0672e' }), 'pair = bottom → top gradient');
  for (const id of ['house-a', 'tower-b', 'shop-brick', 'hanok', 'stall-fruit']) {
    const n = kitInfo(id).variants;
    assert.ok(n > 2, id);
    assert.deepEqual(colors(id, { variant: 0 }), colors(id));
    assert.deepEqual(colors(id, { variant: n }), colors(id), 'variants wrap');
    assert.notDeepEqual(colors(id, { variant: 1 }), colors(id));
  }
  const sum = (a) => a.reduce((x, y) => x + y, 0);
  assert.ok(sum(colors('house-c', { snow: 0.8 })) > sum(colors('house-c')), 'snow whitens');
  for (const [era, s] of Object.entries(SEASONS)) {
    assert.ok(s.trees.length > 1 && s.grass, era);
    for (const tree of s.trees) assert.ok(kitInfo(tree.id) && tree.w > 0, `${era}: ${tree.id}`);
  }
  for (const era of ['baby', 'elem', 'middle', 'high', 'young', 'middle_age', 'senior']) assert.ok(SEASONS[era], era);
});

test('mergeKit: one geometry, transforms, missing ids, mergeColored compatible', async (t) => {
  await withKit(t);
  const items = [{ id: 'tree-round', x: 5, z: -2, scale: 2 }, { id: 'piece-car', x: -4, yaw: Math.PI / 2, tint: '#5236ff' }, { id: 'nope' }, { id: 'house-a', z: 6, scale: [1, 2, 1], variant: 2 }];
  const g = mergeKit(items);
  assert.equal(count(g), kitTris(items));
  assert.equal(g.userData.tris, kitTris(items));
  assert.deepEqual(g.userData.missing, ['nope']);
  // +z (the car's front) points to +x after a quarter turn; the box is the car's, turned
  const car = mergeKit([items[1]]);
  car.computeBoundingBox();
  near(car.boundingBox.max.x - car.boundingBox.min.x, kitInfo('piece-car').size[2], 0.01, 'turned length');
  const sideways = mergeKit([{ id: 'sign-stop', yaw: Math.PI / 2 }]);
  assert.ok(sideways.attributes.position.array.every(Number.isFinite));
  // same attributes as geo.js geometry → merges with it
  const both = mergeColored([g, kitGeometry('bench')]);
  assert.equal(count(both), kitTris(items) + kitInfo('bench').tris);
  // indexed: same triangles, fewer vertices
  const ix = mergeKit(items, { indexed: true });
  assert.equal(ix.index.count / 3, kitTris(items));
  assert.ok(ix.attributes.position.count < g.attributes.position.count * 0.8);
  assert.ok(Math.max(...ix.index.array) < ix.attributes.position.count);
  assert.equal(kitGeometry('bench', { indexed: true }).index.count / 3, kitInfo('bench').tris);
  assert.equal(mergeKit([{ id: 'nope' }]), null);
});

test('missing files: loadKit → false, pack ids null, landmarks still work, a later try succeeds', async (t) => {
  resetKit();
  t.after(resetKit);
  const warn = t.mock.method(console, 'warn', () => {});
  assert.equal(await loadKit({ load: async () => { throw new Error('404'); } }), false);
  assert.equal(warn.mock.callCount(), 1);
  assert.equal(kitReady(), false);
  assert.equal(kitGeometry('house-a'), null);
  assert.equal(kitInfo('house-a'), null);
  assert.deepEqual(kitIds(), landmarkIds());
  assert.ok(kitGeometry('hanok') && kitGeometry('piece-car') && kitGeometry('tree-round'));
  const g = mergeKit([{ id: 'house-a' }, { id: 'tree-pine' }]);
  assert.deepEqual(g.userData.missing, ['house-a']);
  assert.equal(await loadKit({ load: async (n) => (n === 'kit.json' ? Buffer.from('{"version": 99}') : Buffer.alloc(0)) }), false, 'unknown version');
  assert.equal(await loadKit({ load }), true, 'retry works');
  assert.ok(kitGeometry('house-a'));
  let calls = 0;
  assert.equal(await loadKit({ load: async () => { calls++; } }), true, 'cached');
  assert.equal(calls, 0);
});
