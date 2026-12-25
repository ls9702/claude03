// 인생 갈림길 over the live board: lane ribbons (scene/forkLanes.js), the three route cards, the look before the cards come.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createForkLanes, laneLight, ribbonGeometry } from '../public/js/scene/forkLanes.js';
import { routeOptionsHtml } from '../public/js/ui/cutinArt.js';
import { SHOW, phasePlan } from '../public/js/ui/cutinShow.js';
import { ROUTE_COLORS } from '../public/js/shared/theme.js';
import { loadData } from '../server/data/index.js';

const LINE = [{ x: 0, z: 0 }, { x: 4, z: 0 }, { x: 4, z: 4 }];

test('ribbonGeometry: a strip of the given width along the lane', () => {
  const g = ribbonGeometry(LINE, { width: 2, y: 0.5 });
  assert.equal(g.positions.length, LINE.length * 6);
  assert.equal(g.indices.length, (LINE.length - 1) * 6);
  assert.deepEqual(g.positions.slice(0, 6).map((v) => v + 0), [0, 0.5, 1, 0, 0.5, -1]);
  assert.ok(g.positions.every(Number.isFinite) && Math.max(...g.indices) === LINE.length * 2 - 1);
});

test('laneLight / createForkLanes: the lane under the cursor shines, the others go dark; nothing is left behind', () => {
  for (const t of [0, 0.4, 1.3, 2.9]) {
    assert.ok(laneLight(t, { focused: true, any: true }) > 0.4);
    assert.equal(laneLight(t, { any: true }), 0);
    const idle = laneLight(t, { order: 1 });
    assert.ok(idle > 0 && idle < 0.5);
  }
  const scene = new THREE.Scene();
  const lanes = createForkLanes(scene, { love: { ribbon: LINE }, career: { ribbon: LINE }, money: { ribbon: LINE } }, { colors: ROUTE_COLORS });
  const light = () => scene.children[0].children.map((m) => m.material.opacity);
  lanes.focus('career');
  lanes.update(0.1);
  assert.deepEqual(light().map((o) => o > 0), [false, true, false]);
  lanes.focus('nowhere'); // no card under the cursor: all three glimmer
  lanes.update(0.1);
  assert.ok(light().every((o) => o > 0));
  lanes.dispose();
  assert.equal(scene.children.length, 0);
});

test('routeOptionsHtml: a card per road in its lane colour with the icon of its route', () => {
  const options = ['love', 'career', 'money'].map((id) => ({ id, label: `${id} 길`, desc: `<${id}>` }));
  const html = routeOptionsHtml({ promptId: 'pr1', options }, { id: 'c1' }, { meta: { board: loadData('board') } });
  assert.equal((html.match(/route-card/g) ?? []).length, 3);
  for (const id of ['love', 'career', 'money']) assert.match(html, new RegExp(`data-choose="${id}" data-prompt="pr1" data-char="c1" style="--rc:${ROUTE_COLORS[id]}"`));
  assert.match(html, /&lt;love&gt;/);
});

test('phasePlan: the fork is shown before its cards — not when the decision is running out or with reduced motion', () => {
  const p = { prompt: true, own: true, intro: 'fork' };
  assert.equal(phasePlan(p).introMs, SHOW.forkMs);
  assert.equal(phasePlan(p, { deadlineLeft: 5000 }).introMs, 0);
  assert.equal(phasePlan(p, { reduced: true }).introMs, 0);
});
