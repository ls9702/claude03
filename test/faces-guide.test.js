// The request files with several drawings per picture (expressions, props): complete prompts, tracked files up to date.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { SHEETS, buildJson as propsJson, buildMarkdown as propsMarkdown, propsPrompt } from '../scripts/gen-props-guide.js';
import { FRIEND_SHEETS, buildJson as friendsJson, buildMarkdown as friendsMarkdown, friendsPrompt } from '../scripts/gen-friends-guide.js';
import { ALL_SHEETS, BOARD_SHEETS, boardPrompt, buildJson as boardJson, buildMarkdown as boardMarkdown, buildYokaiMarkdown } from '../scripts/gen-board-guide.js';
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

test('props guide: every prop is asked for exactly once, player-chosen ones in the first four pictures; tracked files match', async () => {
  const { props } = JSON.parse(await readFile(new URL('../server/data/props.json', import.meta.url), 'utf8'));
  const asked = SHEETS.flatMap((s) => s.cells.map((c) => c.id));
  assert.deepEqual([...asked].sort(), props.map((p) => p.id).sort());
  const first = new Set(SHEETS.slice(0, 4).flatMap((s) => s.cells.map((c) => c.id)));
  assert.ok(props.filter((p) => p.choice && p.id !== 'knit_cap').every((p) => first.has(p.id))); // 털모자 became a choice after its picture had arrived
  for (const s of SHEETS) {
    assert.equal(s.cells.length, s.grid[0] * s.grid[1]);
    assert.match(propsPrompt(s), new RegExp(`^${s.cells.length}\\. \\S`, 'm'));
    assert.match(propsPrompt(s), /#FF00FF/);
  }
  const doc = (n) => readFile(new URL(`../docs/asset-requests/${n}`, import.meta.url), 'utf8');
  assert.equal(await doc('props-redo.md'), propsMarkdown(props));
  assert.deepEqual(JSON.parse(await doc('props-redo.json')), propsJson());
});

test('friends guide: every friend and pet species is asked for exactly once; tracked files match', async () => {
  const data = async (f) => JSON.parse(await readFile(new URL(`../server/data/${f}.json`, import.meta.url), 'utf8'));
  const [npcs, pets] = [await data('npcs'), await data('pets')];
  const asked = (owner) => FRIEND_SHEETS.filter((s) => s.owner === owner).flatMap((s) => s.cells.map((c) => c.id)).sort();
  assert.deepEqual(asked('npc'), npcs.species.map((s) => s.id).sort());
  assert.deepEqual(asked('pet'), pets.species.map((s) => s.id).sort());
  for (const s of FRIEND_SHEETS) {
    assert.equal(s.cells.length, s.grid[0] * s.grid[1]);
    assert.match(friendsPrompt(s), new RegExp(`^${s.cells.length}\\. \\S`, 'm'));
    assert.match(friendsPrompt(s), /#FF00FF/);
  }
  const doc = (n) => readFile(new URL(`../docs/asset-requests/${n}`, import.meta.url), 'utf8');
  assert.equal(await doc('friends-redo.md'), friendsMarkdown({ npcs, pets }));
  assert.deepEqual(JSON.parse(await doc('friends-redo.json')), friendsJson());
});

test('board guide: the tile symbols and every house of both worlds; tracked files match', async () => {
  const { houses } = JSON.parse(await readFile(new URL('../server/data/houses.json', import.meta.url), 'utf8'));
  const { monsters } = JSON.parse(await readFile(new URL('../server/data/hunts.json', import.meta.url), 'utf8'));
  assert.equal(BOARD_SHEETS.length, 2, 'as few pictures as possible');
  const asked = BOARD_SHEETS.flatMap((s) => s.cells.map((c) => c.id));
  assert.equal(new Set(asked).size, asked.length);
  for (const id of ['heart', 'heart-2', 'star-1', 'star-2', 'star-3', 'thrill', 'unlucky', 'salary', 'stop', 'pass']) assert.ok(asked.includes(id), id);
  const want = [...houses.flatMap((h) => [`chiikawa:${h.id}`, `real:${h.id}`]), ...['small_chimera', 'chimera', 'big_chimera', 'dekatsuyo'].map((id) => `monster:${id}`)];
  const known = new Set(monsters.map((m) => m.id)); // the first four pictures (stand-ins until the nine 요괴 of yokai-1.png are here)
  for (const s of ALL_SHEETS) for (const c of s.cells) if (c.id.startsWith('monster:')) assert.ok(known.has(c.id.slice(8)), c.id);
  assert.deepEqual(asked.filter((id) => id.includes(':')).sort(), want.sort());
  for (const s of ALL_SHEETS) {
    assert.equal(s.cells.length, s.grid[0] * s.grid[1]);
    assert.match(boardPrompt(s), new RegExp(`^${s.cells.length}\\. \\S`, 'm'));
    assert.match(boardPrompt(s), /#FF00FF/);
  }
  const doc = (n) => readFile(new URL(`../docs/asset-requests/${n}`, import.meta.url), 'utf8');
  assert.equal(await doc('board-redo.md'), boardMarkdown());
  assert.equal(await doc('yokai.md'), buildYokaiMarkdown());
  assert.deepEqual(JSON.parse(await doc('board-redo.json')), boardJson());
});
