// The 3×3 expression-sheet requests (scripts/gen-faces-guide.js): one complete prompt per roster character, tracked files up to date.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { CELLS, CHARACTERS, buildJson, buildMarkdown, facesPrompt } from '../scripts/gen-faces-guide.js';

test('faces guide: every roster character has a nine-cell prompt; the tracked .md / .json match the generator', async () => {
  const roster = JSON.parse(await readFile(new URL('../server/data/roster.json', import.meta.url), 'utf8')).characters;
  assert.deepEqual(CHARACTERS.map((c) => [c.id, c.name]).sort(), roster.map((c) => [c.id, c.name]).sort());
  assert.equal(CELLS.length, 9);
  for (const c of CHARACTERS) {
    const p = facesPrompt(c);
    for (let i = 1; i <= 9; i++) assert.match(p, new RegExp(`^${i}\\. \\S`, 'm'), `${c.id} ${i}`);
    assert.match(p, /3 columns and 3 rows/);
    assert.match(p, /#FF00FF/);
    for (const f of Object.keys(c.faces)) assert.ok(CELLS.some(([id]) => id === f), `${c.id}: ${f}`);
  }
  const doc = (n) => readFile(new URL(`../docs/asset-requests/${n}`, import.meta.url), 'utf8');
  assert.equal(await doc('characters-faces.md'), buildMarkdown());
  assert.deepEqual(JSON.parse(await doc('characters-faces.json')), buildJson());
});
