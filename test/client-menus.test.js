// Party-game look, menus (title · 대기실 · picker · 결산 방송): the pure rules behind them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { lobbyGuide, spotRows, teamRows } from '../public/js/ui/lobbyText.js';
import { keyBarHtml, talkHoldMs } from '../public/js/ui/menuKit.js';
import { pickLines } from '../public/js/ui/picker.js';
import { FLOAT_TILES, TOWN_PICTURE } from '../public/js/ui/title.js';
import { TILE_TYPES } from '../public/js/ui/tileArt.js';
import { stageBackHtml } from '../public/js/ui/resultStage.js';
import { setAssetIndex } from '../public/js/assets.js';
import { TALLY_MS, PHOTO_H, awardShowOrder, photoLayout, planResultShow, revealDelays, revealGroups, starTreasure, tallyPhases, tallyShowMs } from '../public/js/shared/result.js';

const player = (id, o = {}) => ({ id, name: id, role: 'player', connected: true, ready: false, ...o });
const char = (id, ownerId, o = {}) => ({ id, name: `캐릭터${id}`, ownerId, ...o });
const lobby = (o = {}) => ({ config: { maxCharacters: 8 }, me: { role: 'player', ready: false }, players: [player('p1', { isMe: true })], characters: [], ...o });

test('lobbyGuide: make a character → 준비 → wait → on air; full room, spectators', () => {
  const first = (r) => lobbyGuide(r)[0].line;
  assert.match(first(lobby()), /주인공을 만들어라멍/);
  const mine = char('c1', 'p1', { isMe: true });
  assert.match(first(lobby({ characters: [mine] })), /「캐릭터c1」.*준비 완료/);
  assert.match(first(lobby({ characters: [mine], me: { ready: true }, players: [player('p1', { ready: true })] })), /2명 이상/);
  const two = [mine, char('c2', 'p2')];
  const wait = lobbyGuide(lobby({ characters: two, me: { ready: true }, players: [player('p1', { ready: true }), player('p2')] }));
  assert.ok(wait.some((l) => l.line.includes('p2')), 'names who is still dressing up');
  assert.match(first(lobby({ characters: two, me: { ready: true }, players: [player('p1', { ready: true }), player('p2', { ready: true })] })), /온에어/);
  assert.match(first(lobby({ characters: Array.from({ length: 8 }, (_, i) => char(`x${i}`, 'p2')) })), /자리가 모두 찼습니다/);
  assert.match(first(lobby({ me: { role: 'spectator' } })), /관전석/);
  for (const r of [lobby(), lobby({ characters: two }), lobby({ me: { role: 'spectator' } })]) {
    for (const l of lobbyGuide(r)) assert.ok(l.speaker === 'bomi' || /멍[!?…]/.test(l.line), `호야 says 멍: ${l.line}`);
  }
});

test('teamRows: players in join order, then the CPUs, then the spectators', () => {
  const rows = teamRows(lobby({ players: [player('p1', { isMe: true }), player('p2', { ready: true }), player('tv', { role: 'spectator' })], characters: [char('c1', 'p1'), char('c2', 'cpu')] }), (id) => ({ main: `#${id}` }));
  assert.deepEqual(rows.map((r) => r.kind), ['player', 'player', 'cpu', 'spectators']);
  assert.deepEqual(rows.map((r) => r.no ?? null), [1, 2, null, null]);
  assert.equal(rows[0].color.main, '#c1');
  assert.equal(rows[1].color, null, 'no character yet → no team colour');
  assert.deepEqual(rows[3].names, [{ name: 'tv', isMe: false }]);
});

test('spotRows: one row while it fits, else the bigger half in front', () => {
  for (const [n, per, back, front] of [[0, 5, 0, 0], [5, 5, 0, 5], [6, 5, 3, 3], [7, 5, 3, 4], [8, 3, 4, 4], [2, 2, 0, 2]]) assert.deepEqual(spotRows(n, per), { back, front }, `${n}/${per}`);
});

test('menu kit: longer lines stay longer (capped); key hints with `act` are buttons and escaped', () => {
  assert.ok(talkHoldMs('짧다') < talkHoldMs('조금 더 긴 대사입니다'));
  assert.equal(talkHoldMs('가'.repeat(500)), 9000);
  const html = keyBarHtml([{ key: 'L', label: '<소식>', act: 'log' }, null, { key: 'Esc', label: '닫기' }]);
  assert.equal(html.match(/<button/g).length, 1);
  assert.ok(html.includes('&lt;소식&gt;') && !html.includes('<소식>'));
});

test('pickLines: character → 호야 introduces, 봄이 explains; props alternate between the two', () => {
  const c = pickLines({ name: '우사기', traits: ['야하!'] });
  assert.deepEqual(c.map((l) => l.speaker), ['hoya', 'bomi']);
  assert.ok(c[0].line.includes('「우사기」') && c[0].line.includes('「야하!」'));
  assert.deepEqual([0, 1, 2, 3].map((n) => pickLines({ prop: '리본' }, n)[0].speaker), ['hoya', 'bomi', 'hoya', 'bomi']);
  assert.ok(new Set(Array.from({ length: 6 }, (_, n) => pickLines({ prop: '리본' }, n)[0].line)).size === 6);
});

test('title: floating tiles are real tile faces; the town picture ships with the game', () => {
  for (const [key] of FLOAT_TILES) assert.ok(TILE_TYPES.includes(key.split(':')[0]), key); // (「star:3」 = 왕별)
  const size = fs.statSync(new URL(`../public${TOWN_PICTURE}`, import.meta.url)).size;
  assert.ok(size > 50_000 && size < 400_000, `${size} bytes`);
});

test('result stage: the audience is made of accepted pictures only', (t) => {
  t.after(() => setAssetIndex({}));
  setAssetIndex({});
  assert.ok(!stageBackHtml().includes('sb-crowd'));
  setAssetIndex({ 'ch-usagi-base': { url: '/x/usagi.webp', kind: 'chara', meta: {} } });
  assert.ok(stageBackHtml().includes('/x/usagi.webp'));
  assert.ok(!stageBackHtml({ audience: false }).includes('/x/usagi.webp'));
});

test('집계 중: phases add up to the total, empty ones are dropped, 현금 always opens the counters', () => {
  const rows = [
    { charId: 'a', rank: 1, money: 900, debt: 100, house: 500, items: 0, treasures: 30, awards: 100, total: 1430 },
    { charId: 'b', rank: 2, money: 0, debt: 0, house: 0, items: 0, treasures: 0, awards: 0, total: 0 },
  ];
  const ph = tallyPhases(rows);
  assert.deepEqual(ph.map((p) => p.key), ['cash', 'house', 'treasures', 'awards']);
  assert.deepEqual(ph[0].adds, [{ charId: 'a', value: 800 }, { charId: 'b', value: 0 }]);
  for (const r of rows) assert.equal(ph.flatMap((p) => p.adds).filter((a) => a.charId === r.charId).reduce((s, a) => s + a.value, 0), r.total);
  assert.equal(tallyShowMs(rows), 2 * TALLY_MS, '보물 / 특별상 have their own steps');
  const plan = planResultShow({ ranking: rows }, { characters: [] });
  assert.equal(plan.tallyMs, 2 * TALLY_MS);
  assert.ok(plan.totalMs > plan.tallyMs);
});

test('순위 발표: last place first, ties together, the longest breath before the winner', () => {
  const g = revealGroups([{ rank: 1, charId: 'a' }, { rank: 2, charId: 'b' }, { rank: 2, charId: 'c' }, { rank: 4, charId: 'd' }]);
  assert.deepEqual(g.map((x) => [x.rank, x.rows.length]), [[4, 1], [2, 2], [1, 1]]);
  const d = revealDelays(8, 9000);
  assert.equal(d.length, 8);
  assert.ok(Math.abs(d.reduce((a, b) => a + b, 0) - 9000) <= 8);
  assert.ok(d.at(-1) > d.at(-2) && d.at(-2) > d[0]);
  assert.deepEqual(revealDelays(0, 9000), []);
});

test('보물 감정 / 특별상: the card the MC lines are about (same pick as presentation.js resultMc)', () => {
  const t = [{ uid: 'a', value: 5, fake: true }, { uid: 'b', value: 90, fake: false }, { uid: 'c', value: 40, fake: false }];
  assert.equal(starTreasure(t).uid, 'b');
  assert.equal(starTreasure([t[0], { uid: 'd', value: 2, fake: true }]).uid, 'a', 'only fakes → the dearest fake');
  assert.equal(starTreasure([]), null);
  const cards = [{ id: 'x', bonus: 100 }, { id: 'y', bonus: 150 }, { id: 'z', bonus: 50 }, { id: 'w', bonus: 150 }];
  assert.deepEqual(awardShowOrder(cards).map((c) => c.id), ['z', 'x', 'w', 'y'], 'the biggest (first of a tie) closes the step');
  assert.deepEqual(awardShowOrder([]), []);
});

test('단체 사진: the back row stands high enough that the front row never hides its faces', () => {
  for (const n of [5, 6, 7, 8]) {
    const s = photoLayout(n);
    const top = (row) => Math.min(...s.filter((p) => p.row === row).map((p) => p.y - p.h));
    const back = s.find((p) => p.row === 'back');
    assert.ok(top('front') - top('back') >= back.h * 0.45, `n=${n}`); // the face is in the upper 45 % of a figure
    assert.ok(back.labelY > PHOTO_H * 0.1);
  }
});
