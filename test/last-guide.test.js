// The last picture sheets (scripts/gen-last-guide.js): the request matches the manifest and the game data, and delivered sheets are cut right.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { loadManifest } from '../server/assets/manifest.js';
import { slicePanels } from '../server/assets/sheetSlice.js';
import { dataForWorld } from '../server/game/world.js';
import { importAssets } from '../scripts/import-assets.js';
import { ICON_SHEETS, LAST_SHEETS, SCENE_SHEETS, buildJson, buildMarkdown, lastPrompt } from '../scripts/gen-last-guide.js';
import { YOKAI_SHEET, buildYokaiMarkdown, yokaiFile, yokaiPrompt } from '../scripts/gen-board-guide.js';
import { tempManifest } from './assetFixtures.js';
import { tempDir } from './helpers.js';

const slug = (s) => s.replace(/_/g, '-');

test('last pictures: full grids, known manifest ids, every 🐹 card / item / job / treasure is asked for; tracked files match', async () => {
  const m = await loadManifest();
  const by = new Map(m.items.map((i) => [i.id, i]));
  const ids = LAST_SHEETS.flatMap((s) => s.cells.map((c) => c.id));
  assert.equal(new Set(ids).size, ids.length);
  for (const s of LAST_SHEETS) {
    assert.equal(s.cells.length, s.grid[0] * s.grid[1], s.name);
    for (const c of s.cells) {
      assert.ok(by.has(c.id), `${c.id} in the manifest`);
      assert.equal(by.get(c.id).kind === 'bg', s.name.startsWith('scenes'), c.id);
      assert.doesNotMatch(c.look, /[가-힣]/, c.id);
      assert.ok(lastPrompt(s).includes(c.look), c.id);
    }
    assert.match(lastPrompt(s), /#FF00FF/);
    assert.doesNotMatch(lastPrompt(s), /undefined|kimono/i);
  }
  const d = dataForWorld('chiikawa');
  const want = [
    ...d.cards.cards.map((c) => [`card-${slug(c.id)}`, c.id]),
    ...d.items.items.map((c) => [`item-${slug(c.id)}`, c.id]),
    ...d.treasures.treasures.filter((t) => t.id !== 'souvenir').map((c) => [`treasure-${slug(c.id)}`, c.id]),
    ...d.jobs.jobs.map((c) => [`icon-job-${slug(c.id)}`, c.id]),
  ];
  for (const [id] of want) assert.ok(ids.includes(`${id}-chiikawa`) || ids.includes(id), `${id} asked for`);
  const doc = (f) => readFile(new URL(`../docs/asset-requests/${f}`, import.meta.url), 'utf8');
  assert.equal(await doc('last-pictures.md'), buildMarkdown());
  assert.deepEqual(JSON.parse(await doc('last-pictures.json')), buildJson());
});

const MAGENTA = { r: 250, g: 6, b: 246, alpha: 1 };

test('last pictures: backgrounds are cut between the magenta bars, wherever the bars really are', async (t) => {
  const W = 1360;
  const H = 768;
  const xs = [14, 470, 924]; // the bars are not on the exact thirds
  const ys = [12, 262, 516];
  const tint = (i) => ({ r: 20 + i * 20, g: 120, b: 60 });
  const parts = ys.flatMap((top, r) => xs.map((left, c) => ({ input: { create: { width: c === 2 ? 422 : 440, height: 238, channels: 3, background: tint(r * 3 + c) } }, left, top })));
  const png = await sharp({ create: { width: W, height: H, channels: 4, background: MAGENTA } }).composite(parts).png().toBuffer();
  const { data } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const panels = slicePanels({ data, w: W, h: H }, [3, 3]);
  assert.equal(panels.length, 9);
  panels.forEach((p, i) => {
    const left = xs[i % 3];
    const top = ys[Math.floor(i / 3)];
    assert.ok(p.x >= left && p.x <= left + 12 && p.y >= top && p.y <= top + 12, `panel ${i} starts inside its picture`);
    for (const [x, y] of [[p.x, p.y], [p.x + p.w - 1, p.y + p.h - 1]]) assert.equal(data[(y * W + x) * 4], tint(i).r, `panel ${i} has no pink corner`);
  });

  const { dir, cleanup } = await tempDir();
  t.after(cleanup);
  const inbox = path.join(dir, 'inbox');
  const outputDir = path.join(dir, 'out');
  await mkdir(inbox);
  await writeFile(path.join(inbox, 'scenes-2.png'), png);
  const manifestPath = await tempManifest(path.join(dir, 'm'), SCENE_SHEETS[1].cells.map((c) => c.id));
  const res = await importAssets({ dir: inbox, manifestPath, outputDir, dataDir: path.join(dir, 'data'), log: () => {} });
  assert.deepEqual(res.results.map((r) => [r.ok, r.derived.length]), [[true, 9]]);
  const out = await sharp(path.join(outputDir, 'bg/nursery.webp')).metadata();
  assert.deepEqual([out.width, out.height], [1280, 720]);
});

test('last pictures: an icon sheet fills all 42 items as WebP pictures', async (t) => {
  const cell = 60;
  const s = ICON_SHEETS[1];
  const parts = s.cells.map((c, i) => ({ input: { create: { width: 30, height: 34, channels: 3, background: { r: 10 + i * 5, g: 160, b: 40 } } }, left: (i % 6) * cell + 15, top: Math.floor(i / 6) * cell + 13 }));
  const { dir, cleanup } = await tempDir();
  t.after(cleanup);
  const inbox = path.join(dir, 'inbox');
  const outputDir = path.join(dir, 'out');
  await mkdir(inbox);
  await sharp({ create: { width: 6 * cell, height: 7 * cell, channels: 4, background: MAGENTA } }).composite(parts).png().toFile(path.join(inbox, 'icons-2.png'));
  const manifestPath = await tempManifest(path.join(dir, 'm'), s.cells.map((c) => c.id));
  const res = await importAssets({ dir: inbox, manifestPath, outputDir, dataDir: path.join(dir, 'data'), log: () => {} });
  assert.deepEqual(res.results.map((r) => [r.ok, r.error, r.derived?.length]), [[true, undefined, 42]]);
  const m = await loadManifest(manifestPath);
  assert.ok(m.items.every((i) => i.status === 'accepted' && i.output.endsWith('.webp')));
  const mid = await sharp(path.join(outputDir, 'icons/jobs/weeder.webp')).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  assert.deepEqual([mid.info.width, mid.info.height, mid.data[3]], [256, 256, 0]); // centred in a clear square
});

test('yokai: one picture per creature (yokai-<slug>.png) fills its own item; the same prompt for all nine', async (t) => {
  assert.doesNotMatch(yokaiPrompt(), /goblin|elephant|siren/i);
  const files = YOKAI_SHEET.cells.map(yokaiFile);
  assert.deepEqual(files.slice(0, 4), ['yokai-goblin', 'yokai-bug', 'yokai-elephant', 'yokai-big-bird']);
  for (const f of files) assert.ok(buildYokaiMarkdown().includes(`${f}.png`), f);
  const { dir, cleanup } = await tempDir();
  t.after(cleanup);
  const inbox = path.join(dir, 'inbox');
  const outputDir = path.join(dir, 'out');
  await mkdir(inbox);
  const art = { input: { create: { width: 300, height: 380, channels: 3, background: { r: 90, g: 190, b: 90 } } }, left: 150, top: 110 };
  await sharp({ create: { width: 600, height: 600, channels: 4, background: MAGENTA } }).composite([art]).png().toFile(path.join(inbox, 'yokai-winged-chimera.png'));
  const manifestPath = await tempManifest(path.join(dir, 'm'), ['monster-winged-chimera', 'monster-goblin']);
  const res = await importAssets({ dir: inbox, manifestPath, outputDir, dataDir: path.join(dir, 'data'), log: () => {} });
  assert.deepEqual(res.results.map((r) => [r.ok, r.error, r.derived?.map((d) => d.id)]), [[true, undefined, ['monster-winged-chimera']]]);
  const m = await loadManifest(manifestPath);
  assert.deepEqual(m.items.map((i) => [i.id, i.status]).sort(), [['monster-goblin', 'todo'], ['monster-winged-chimera', 'accepted']]);
});
