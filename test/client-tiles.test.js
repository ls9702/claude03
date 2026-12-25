// Board tiles like the original game: names, looks and landings of the families (shared/tiles.js), and the overlap rule of the board: balloon
// pins, route signs, emoji bubbles and the MC booth never cover each other or a tile (scene/pinPack.js, labelSpots.js, emotion.js, mascots.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { landChip, landShow, tileFamily, tileInfo, tileKey, tileLegend, tileLook } from '../public/js/shared/tiles.js';
import { worldData } from '../public/js/shared/world.js';
import { packPins, pinBoxes } from '../public/js/scene/pinPack.js';
import { boxHitsPoly, placeSigns } from '../public/js/scene/labelSpots.js';
import { popSpot } from '../public/js/scene/emotion.js';
import { boothSpot } from '../public/js/scene/mascots.js';
import { layoutBoard } from '../public/js/scene/layout.js';
import { landSound, SFX } from '../public/js/audioBank.js';
import { landChipHtml } from '../public/js/ui/tileArt.js';
import { gameData, getWorldOverlays } from '../server/data/index.js';
import { makeLoopBoard } from './client-loopFixture.js';

const DATA = gameData();
const METAS = [DATA, worldData(DATA, 'chiikawa', getWorldOverlays())];

test('tileKey / tileLook: type and grade of tiles, landings and keys; tiles of old boards borrow a family', () => {
  assert.equal(tileKey({ type: 'star', grade: 2 }), 'star:2');
  assert.equal(tileKey({ tileType: 'heart', grade: 2, type: 'landed' }), 'heart:2');
  assert.equal(tileKey('star'), 'star:1');
  assert.equal(tileKey({ type: 'star', grade: 9 }), 'star:3');
  assert.equal(tileKey({ type: 'heart' }), 'heart:1', 'an old heart tile has no grade');
  assert.equal(tileKey({ type: 'shop' }), 'shop');
  assert.deepEqual(['money', 'loss', 'event'].map((t) => tileLook(t)), ['star:2', 'unlucky', 'thrill']);
  assert.deepEqual(['salary', 'stop', 'island', 'shop', 'merge', 'start', 'goal', 'unlucky'].map((t) => tileFamily(t)), ['stop', 'stop', 'stop', 'place', 'merge', 'start', 'goal', 'unlucky']);
});

test('tileInfo: names from the room\'s world, one line about every tile type', () => {
  for (const meta of METAS) {
    assert.deepEqual(['star:1', 'star:2', 'star:3', 'heart:1', 'heart:2', 'thrill', 'unlucky'].map((k) => tileInfo(k, meta).name), ['별 칸', '큰 별 칸', '왕별 칸', '하트', '왕하트', '아슬아슬', '운없음']);
    for (const type of Object.keys(meta.board.tileTypes)) {
      const i = tileInfo(type, meta);
      assert.ok(i.name && i.name !== '칸' && i.what && i.icon, type);
      assert.ok(!/undefined|\d만원/.test(i.name + i.what), type);
    }
  }
  assert.equal(tileInfo({ type: 'star', grade: 3 }).name, '왕별 칸', 'without a server too');
});

test('tileLegend: every look of a map once, the families first', () => {
  const era = { tiles: [{ type: 'start' }, { type: 'shop' }, { type: 'unlucky' }, { type: 'star', grade: 2 }, { type: 'star', grade: 1 }, { type: 'star', grade: 2 }], routes: { love: { tiles: [{ type: 'heart', grade: 2 }] } } };
  assert.deepEqual(tileLegend(era, METAS[0]).map((x) => x.look), ['star:1', 'star:2', 'heart:2', 'unlucky']);
  assert.deepEqual(tileLegend(era, METAS[0], { places: true }).map((x) => x.look).at(-1), 'shop');
  assert.deepEqual(tileLegend(null), []);
});

test('landings: light, particles and sound follow family and grade; the name chip only where no cut-in says it', () => {
  const land = (tileType, grade) => landShow({ type: 'landed', tileType, grade });
  assert.ok(land('star', 1).n < land('star', 2).n && land('star', 2).n < land('star', 3).n);
  assert.ok(land('star', 1).power < land('star', 3).power && land('star', 3).confetti);
  assert.equal(land('unlucky').mood, 'cry');
  assert.equal(land('heart', 2).burst, 'heart');
  assert.equal(new Set(['star:1', 'star:2', 'star:3', 'heart:1', 'heart:2', 'thrill', 'unlucky', 'shop'].map((k) => landShow(k).tone)).size, 8, 'a colour of its own');
  for (const k of ['star:1', 'star:2', 'star:3', 'heart:1', 'heart:2', 'thrill', 'unlucky', 'salary', 'island', 'goal', 'treasure']) {
    assert.ok(SFX[landShow(k).sfx], k);
    assert.equal(landSound(k), landShow(k).sfx, `${k}: the sound of the landing`);
  }
  assert.ok(landChip({ tileType: 'star', grade: 1 }) && landChip({ tileType: 'shop' }));
  assert.ok(!landChip({ tileType: 'star', grade: 3, cutin: true }) && !landChip({ tileType: 'start' }) && !landChip({ tileType: 'salary' }));
  assert.ok(landChip({ tileType: 'salary' }, { stops: true }));
  const html = landChipHtml({ tileType: 'star', grade: 2 }, { meta: { board: { tileTypes: { star: { grades: { 2: { name: '<큰 별>' } } } } } } });
  assert.ok(html.includes('&lt;큰 별&gt;') && !html.includes('<큰 별>'));
});

test('packPins: heads and names never cover each other, the acting car or the HUD; the acting pin moves least', () => {
  const touch = (a, b) => Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > 1.5 && Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) > 1.5;
  const pin = (x, y, lead) => ({ x, y, r: lead ? 34 : 24, up: lead ? 78 : 56, name: lead ? { w: 110, h: 26 } : null, lead });
  for (const [n, spread] of [[4, 0], [4, 14], [8, 6], [8, 40]]) {
    const pins = Array.from({ length: n }, (_, i) => pin(400 + i * spread, 400 + (i % 3) * 5, i === 1));
    const hud = { x0: 200, x1: 330, y0: 200, y1: 420 };
    const at = packPins(pins, { width: 900, height: 600, top: 60, solid: [hud] });
    const boxes = pins.map((p, i) => pinBoxes(p, at[i].x, at[i].y));
    for (let i = 0; i < n; i++) {
      for (const a of boxes[i]) {
        assert.ok(a.x0 >= 0 && a.x1 <= 900 && a.y0 >= 59, 'on the canvas');
        assert.ok(!touch(a, hud), `${n}/${spread}: ${i} under the HUD`);
        for (let j = 0; j < i; j++) for (const b of boxes[j]) assert.ok((a === boxes[i][0] && b === boxes[j][0]) || !touch(a, b), `${n}/${spread}: ${i} on ${j}`);
      }
      assert.ok(at[i].y <= pins[i].y - pins[i].up + pins[i].r * 0.35 + 0.01, 'a head never hangs clearly lower than usual');
      for (let j = 0; j < i; j++) assert.ok(Math.hypot(at[i].x - at[j].x, at[i].y - at[j].y) > pins[i].r + pins[j].r - 3, `${n}/${spread}: heads ${i} and ${j}`);
    }
  }
  assert.deepEqual(packPins([pin(100, 300, true), pin(500, 300)], { width: 900, height: 600 }), [{ x: 100, y: 222 }, { x: 500, y: 244 }], 'room enough: nobody moves');
  // the same crowd a frame later: nobody hops about
  const crowd = Array.from({ length: 5 }, (_, i) => pin(300 + i * 6, 300, i === 0));
  const one = packPins(crowd, { width: 900, height: 600 });
  const two = packPins(crowd.map((p) => ({ ...p, x: p.x + 1, was: p.off })), { width: 900, height: 600 });
  one.forEach((q, i) => assert.ok(Math.hypot(two[i].x - q.x, two[i].y - q.y) < 12, `pin ${i} stays`));
  // the string of the acting pin crosses nobody's face
  const [lead, other] = packPins([pin(300, 300, true), pin(300, 300)], { width: 900, height: 600, top: 60 });
  assert.equal(lead.x, 300);
  assert.ok(Math.abs(other.x - 300) > 24);
});

test('packPins: pins leave the other figures and the tiles ahead in sight; strings of a crowd never cross; nobody hops about', () => {
  const lead = { id: 'a', x: 300, y: 300, r: 34, up: 78, name: { w: 110, h: 26 }, lead: true };
  const box = (x, y, w, h, cost, id) => ({ id, cost, x0: x - w / 2, x1: x + w / 2, y0: y - h / 2, y1: y + h / 2 });
  const hidden = (at, r, b) => Math.max(0, Math.min(at.x + r, b.x1) - Math.max(at.x - r, b.x0)) * Math.max(0, Math.min(at.y + r, b.y1) - Math.max(at.y - r, b.y0));
  const face = box(300, 215, 50, 60, 3.4, 'b');
  const [at] = packPins([{ ...lead }], { width: 900, height: 600, soft: [face] });
  assert.equal(hidden(at, 34, face), 0, 'beside or above the figure behind it');
  assert.deepEqual(packPins([{ ...lead }], { width: 900, height: 600, soft: [{ ...face, id: 'a' }] }), [{ x: 300, y: 222 }], 'its own figure does not matter');
  assert.deepEqual(packPins([{ ...lead, moving: true }], { width: 900, height: 600, soft: [face] }), [{ x: 300, y: 222 }], 'while it drives it stays over the car');
  const small = box(300, 160, 20, 14, 0.4);
  assert.deepEqual(packPins([{ ...lead, name: null }], { width: 900, height: 600, soft: [small] }), [{ x: 300, y: 222 }], 'what it does not hide costs nothing');
  // a crowd on one tile
  const crowd = Array.from({ length: 8 }, (_, i) => ({ id: i, x: 400 + (i % 4) * 9, y: 300 + Math.floor(i / 4) * 8, r: i ? 24 : 34, up: i ? 56 : 78, name: i ? null : { w: 100, h: 26 }, lead: !i }));
  const heads = packPins(crowd, { width: 900, height: 600, top: 40 });
  const side = (p, q, r) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  for (let i = 1; i < 8; i++)
    for (let j = 1; j < i; j++) {
      const [a, b, c, d] = [crowd[i], heads[i], crowd[j], heads[j]];
      assert.ok(!(side(a, b, c) * side(a, b, d) < -1 && side(c, d, a) * side(c, d, b) < -1), `strings ${i} and ${j}`);
    }
  const next = packPins(crowd.map((p) => ({ ...p, was: p.off })), { width: 900, height: 600, top: 40 });
  heads.forEach((q, i) => assert.ok(Math.hypot(next[i].x - q.x, next[i].y - q.y) < 1, `pin ${i} stays`));
});

test('route signs: free ground beside their own lane, never on a tile or each other', () => {
  const sq = (x, y, s = 40) => [{ x, y }, { x: x + s, y }, { x: x + s, y: y + s }, { x, y: y + s }];
  assert.ok(boxHitsPoly({ x: 10, y: 10, w: 40, h: 10 }, sq(30, 0)));
  assert.ok(!boxHitsPoly({ x: 0, y: 0, w: 28, h: 28 }, [{ x: 40, y: 20 }, { x: 60, y: 40 }, { x: 40, y: 60 }, { x: 20, y: 40 }]), 'the corner of a turned tile is empty');
  const polys = Array.from({ length: 10 }, (_, i) => sq(100 + i * 40, 200));
  const lane = polys.map((p) => ({ x: p[0].x + 20, y: 220 }));
  const spots = [220, 180, 260, 120].map((y, i) => ({ x: 300, y, ref: i }));
  const out = placeSigns(['a', 'b'].map((id) => ({ id, w: 90, h: 28, lane, spots })), { polys, width: 800, height: 600 });
  assert.equal(out.a.hits, 0);
  assert.equal(out.b.hits, 0);
  assert.ok(out.a.ref !== 0 && out.b.ref !== 0 && out.a.ref !== out.b.ref);
});

test('emoji bubbles: beside the face, on the other side or above when something is there, and they stay where they are', () => {
  const head = { x: 200, y: 200, r: 30, name: { h: 24 } };
  const b = { w: 50, h: 46 };
  const free = popSpot(head, b, { width: 400, top: 0 });
  assert.equal(free.at, 0);
  assert.ok(free.x > head.x);
  const other = popSpot(head, b, { width: 400, top: 0, blocks: [{ x: 260, y: 200, w: 60, h: 60 }] });
  assert.ok(other.x < head.x);
  assert.equal(popSpot(head, b, { width: 400, top: 0, prev: other.at }).at, other.at);
  const above = popSpot(head, b, { width: 400, top: 0, blocks: [{ x: 260, y: 190, w: 60, h: 160 }, { x: 140, y: 190, w: 60, h: 160 }] });
  assert.ok(above.y + b.h / 2 <= head.y - head.r - head.name.h);
  assert.ok(popSpot({ ...head, x: 385 }, b, { width: 400, top: 0 }).x < 385, 'inside the canvas');
});

test('the MC booth: beside the road, and away from places that cost too much', () => {
  const layout = layoutBoard(makeLoopBoard({ seed: 5 }), { eraIndex: 4 });
  const tile = layout.tiles[layout.era.tileIds[6]];
  const free = boothSpot(layout, { tile, yaw: 0.4 });
  const priced = boothSpot(layout, { tile, yaw: 0.4, price: (x, z) => (Math.hypot(x - free.x, z - free.z) < 1 ? 9 : 0) });
  assert.ok(Math.hypot(priced.x - free.x, priced.z - free.z) >= 1);
  assert.ok(boothSpot(layout, { tile, yaw: 0.4, price: () => 9 }).cost >= 9, 'no good place: the board leaves it out');
  const shop = boothSpot(layout, { tile, yaw: 0.4, items: [{ x: free.x, z: free.z, r: 1.7, h: 2.1 }] });
  assert.ok(Math.hypot(shop.x - free.x, shop.z - free.z) > 1, 'never inside a low shop');
});

test('pins: close up only the acting pin minds the HUD, and only that one may sink a little under a strip', () => {
  const strip = { only: true, x0: 100, x1: 300, y0: 0, y1: 100 };
  const pin = (o) => ({ x: 200, y: 215, r: 30, up: 70, name: { w: 60, h: 20 }, ...o });
  // its name would lie under the strip and there is no room above it
  const [lead] = packPins([pin({ id: 'a', lead: true })], { width: 400, height: 600, top: 60, solid: [strip] });
  assert.ok(lead.y - 30 - 20 >= 99 || Math.abs(lead.x - 200) > 100, 'clear of the strip');
  assert.ok(lead.y <= 215 - 70 + 0.6 * 30 + 0.01, 'never further down than that');
  const [far, other] = packPins([pin({ id: 'a', lead: true, x: 380, y: 500 }), pin({ id: 'b' })], { width: 400, height: 600, top: 60, solid: [strip] });
  assert.ok(far.y > 400);
  assert.deepEqual([other.x, other.y], [200, 145], 'the others hang where they always hang (pins.js puts them away there)');
});
