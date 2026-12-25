// Look kit (js/shared/theme.js, playerColors.js, js/ui/{tileArt,emojiArt,patterns,logo}.js, css/theme.css, assets/{fonts,emoji,tiles,ui}).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { COLORS, FONT_DISPLAY, FONT_IMPACT, FONT_UI, ROULETTE_COLORS, TONES, fontsReady, mixHex, toneId, toneOf } from '../public/js/shared/theme.js';
import { PLAYER_COLORS, playerColor, playerColorVars } from '../public/js/shared/playerColors.js';
import { PLACE_COLOR, TILE_FAMILY, TILE_TYPES, createTileAtlas, tileFace, tileHtml, tileIntroHtml, tileTitle, userTileIcon } from '../public/js/ui/tileArt.js';
import { tileFamily } from '../public/js/shared/tiles.js';
import { groundFiles } from '../scripts/ui-art/tile-grounds.mjs';
import { emojiImg, emojiKey, emojiUrl, emojify, loadEmojiIndex } from '../public/js/ui/emojiArt.js';
import { EMOJI_KEYS } from '../public/assets/emoji/index.js';
import { confettiHtml, patternSvg, skySvg, starsSvg, svgUrl } from '../public/js/ui/patterns.js';
import { emblemSvg, logoHtml, logoSvg } from '../public/js/ui/logo.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const inPublic = (url) => fs.existsSync(path.join(ROOT, 'public', url));
const css = read('public/css/theme.css');
const none = () => null;

test('theme.css mirrors theme.js: base colours, tones, player colours, font stacks', () => {
  for (const [name, value] of [['dark', COLORS.dark], ['panel', COLORS.panel], ['ink', COLORS.ink], ['sel', COLORS.sel], ['menu-blue', COLORS.menuBlue], ['red', COLORS.red], ['num', COLORS.num]]) assert.ok(css.includes(`--g-${name}: ${value};`), name);
  for (const [id, t] of Object.entries(TONES)) {
    assert.ok(css.includes(`--t-${id}: ${t.main};`), id);
    assert.match(css, new RegExp(`\\[data-tone='${id}'\\][^{]*\\{ --gx-tone: ${t.main}; --gx-tone-dark: ${t.dark}; --gx-tone-light: ${t.light}; --gx-tone-box: ${t.box}; \\}`), id);
  }
  PLAYER_COLORS.forEach((c, i) => assert.ok(css.includes(`--p-${i + 1}: ${c.main};`), c.name));
  for (const [name, stack] of [['ui', FONT_UI], ['display', FONT_DISPLAY], ['impact', FONT_IMPACT]]) assert.ok(css.includes(`--font-${name}: ${stack};`), name);
});

test('tones: every tone of the game data resolves, unknown → neutral; box colours are dark enough for white text', () => {
  const tones = JSON.parse(read('server/data/tones.json'));
  for (const id of [...Object.keys(tones.tones), ...Object.values(tones.tileTones)]) assert.ok(TONES[toneId(id)], id);
  assert.equal(toneId('money'), 'treasure');
  assert.equal(toneId('info'), 'neutral');
  assert.equal(toneOf('no-such-tone'), TONES.neutral);
  assert.equal(mixHex('#000000', '#ffffff', 0.5), '#808080');
  const lum = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
  for (const [id, t] of Object.entries(TONES)) assert.ok(1.05 / (lum(t.box) + 0.05) > 7, `${id}: white on ${t.box}`);
  assert.equal(new Set(ROULETTE_COLORS).size, 10);
});

test('player colours: by character order, eight distinct ones', () => {
  const room = { characters: [{ id: 'c1' }, { id: 'c7' }, { id: 'c9' }] };
  assert.equal(playerColor(room, 'c7'), PLAYER_COLORS[1]);
  assert.equal(playerColor(2), playerColor(room, 'c9'));
  assert.equal(playerColor(9), PLAYER_COLORS[1]);
  for (const bad of [playerColor(room, 'nope'), playerColor(null, 'c1'), playerColor(-1)]) assert.equal(bad, PLAYER_COLORS[0]);
  // the closest pair is 주황 / 노랑 (≈ 47): the contract's values
  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  PLAYER_COLORS.forEach((a, i) =>
    PLAYER_COLORS.slice(i + 1).forEach((b) => assert.ok(Math.hypot(...rgb(a.main).map((v, k) => v - rgb(b.main)[k])) > 45, `${a.name} / ${b.name}`)),
  );
  assert.match(playerColorVars(PLAYER_COLORS[0]), /^--pc:#5236ff;--pc-d:#[0-9a-f]{6};--pc-l:#[0-9a-f]{6};--bar:#5236ff$/);
});

test('tile art: every tile type of the board has a look and existing pictures in both worlds', () => {
  const types = JSON.parse(read('server/data/board.json')).tileTypes;
  assert.ok(Object.keys(types).length > 20);
  for (const [type, def] of Object.entries(types)) {
    assert.ok(TILE_TYPES.includes(type), type);
    for (const grade of def.grades ? Object.keys(def.grades) : [undefined])
      for (const world of ['chiikawa', 'real', null]) {
        const f = tileFace({ type, grade }, { world, find: none });
        for (const u of [f.url, f.groundUrl, f.overUrl]) if (u) assert.ok(inPublic(u), u);
        assert.ok(f.groundUrl && (f.url || type === 'merge'), type);
        assert.match(f.color, /^#[0-9a-f]{6}$/);
        assert.ok(TONES[f.family] && f.label && f.look !== 'unknown', type);
      }
  }
  // names and colours of the families are the ones of board.json
  for (const [type, def] of [['star', types.star], ['heart', types.heart]])
    for (const [g, d] of Object.entries(def.grades)) assert.deepEqual([TILE_FAMILY[`${type}:${g}`].label, TILE_FAMILY[`${type}:${g}`].color], [d.name, d.color]);
  for (const type of ['thrill', 'unlucky']) assert.deepEqual([TILE_FAMILY[type].label, TILE_FAMILY[type].color], [types[type].name, types[type].color]);
  // every special place shares one turquoise, nothing else has it
  const places = Object.keys(types).filter((t) => tileFamily(t) === 'place');
  assert.ok(places.length >= 14);
  for (const t of places) assert.deepEqual([TILE_FAMILY[t].color, TILE_FAMILY[t].groundUrl], [PLACE_COLOR, '/assets/tiles/ground-place.svg'], t);
  for (const t of Object.keys(TILE_FAMILY)) if (tileFamily(t) !== 'place') assert.notEqual(TILE_FAMILY[t].color, PLACE_COLOR, t);
  for (const type of ['salary', 'stop', 'island', 'goal', 'start']) assert.ok(TILE_FAMILY[type].kind === 'stop' && TILE_FAMILY[type].overUrl, type);
  for (const type of ['salary', 'stop', 'island']) assert.equal(TILE_FAMILY[type].groundUrl, '/assets/tiles/ground-stop.svg');
  for (const type of ['hometown', 'temple', 'jeju', 'reversal', 'hunt', 'weed', 'pass']) assert.equal(TILE_FAMILY[type].kind, 'detour');
  assert.notEqual(tileFace('job', { world: 'chiikawa', find: none }).url, tileFace('job', { world: 'real', find: none }).url);
  assert.equal(tileFace('no-such-tile', { find: none }).family, 'neutral');
});

test('tile art: the family colours are told apart at a glance; the committed grounds and frames are current', () => {
  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const list = ['star:1', 'star:2', 'star:3', 'heart:1', 'heart:2', 'thrill', 'unlucky', 'pass'].map((k) => TILE_FAMILY[k]);
  list.forEach((a, i) => list.slice(i + 1).forEach((b) => assert.ok(Math.hypot(...rgb(a.color).map((v, k) => v - rgb(b.color)[k])) > 65, `${a.look} / ${b.look}`)));
  const files = groundFiles();
  for (const [name, svg] of Object.entries(files)) {
    assert.equal(read(`public/assets/tiles/${name}`), svg, `${name}: node scripts/build-ui-assets.mjs --grounds`);
    assert.ok(!/NaN|undefined/.test(svg), name);
  }
  const drawn = Object.values(TILE_FAMILY).flatMap((f) => [f.groundUrl, f.overUrl]).filter(Boolean).map((u) => u.split('/').pop());
  assert.deepEqual([...new Set(drawn)].sort(), Object.keys(files).sort());
});

test('tile art: the user\'s pictures (accepted since 2026-10-16) win, by grade; STOP plates put their frame over them', () => {
  const find = (v) => (q) => (q.kind === 'icon' && ['shop', 'salary', 'star:3', 'star:2', 'heart', 'thrill', 'unlucky'].includes(q.tile) ? { url: `/assets/generated/icons/${q.tile}.webp?v=${v}` } : null);
  const [old, now] = [find('20260926043331'), find('20261225042825')];
  assert.equal(userTileIcon('shop', { find: old }), null);
  assert.equal(tileFace('shop', { find: old }).url, '/assets/tiles/shop.webp');
  const pic = (t) => tileFace(t, { find: now }).url.split('/').pop().split('?')[0];
  assert.equal(tileFace('shop', { find: now }).user, true);
  assert.deepEqual(['shop', { type: 'star', grade: 3 }, 'heart', { type: 'heart', grade: 2 }].map(pic), ['shop.webp', 'star:3.webp', 'heart.webp', 'heart.webp']);
  // boards saved before the families
  assert.deepEqual(['money', 'loss', 'event'].map(pic), ['star:2.webp', 'unlucky.webp', 'thrill.webp']);
  const stop = tileFace('salary', { find: now });
  assert.deepEqual([stop.user, stop.overUrl], [true, '/assets/tiles/over-salary.svg'], 'red frame and lettering stay');
});

test('tile html: escaped, tone on the intro card, names', () => {
  const h = tileHtml({ type: 'star', grade: 2 }, { size: 72, title: '"<b>', find: none });
  assert.match(h, /class="gx-tile k-normal f-star" data-tile="star:2"/);
  assert.ok(h.includes('--ts:72px') && h.includes('ground-star-2.svg') && h.includes('title="&quot;&lt;b&gt;"'));
  assert.match(tileHtml('salary', { find: none }), /k-stop f-stop.*gx-over.*over-salary\.svg/);
  assert.match(tileIntroHtml('unlucky', { sub: '<i>', find: none }), /data-tone="bad".*>운없음<.*&lt;i&gt;/s);
  assert.match(tileIntroHtml('star:3', { find: none }), /data-tile="star:3" data-tone="great".*>왕별 칸</s);
  assert.equal(tileTitle('salary'), '월급날');
  assert.equal(tileTitle('heart:2'), '왕하트');
  assert.equal(tileTitle('job'), '직업 칸');
  assert.equal(tileTitle('auction', { world: 'chiikawa' }), '벼룩시장');
  assert.equal(tileTitle('hunt', { meta: { board: { tileTypes: { hunt: { name: '요괴 토벌' } } } } }), '요괴 토벌', 'the room\'s own names win');
});

test('tile atlas: one cell per key, three.js uv (v up)', async () => {
  const calls = [];
  const ctx = new Proxy({}, { get: (o, k) => (k in o ? o[k] : k === 'createRadialGradient' ? () => ({ addColorStop() {} }) : k === 'measureText' ? () => ({ width: 10 }) : (...a) => calls.push([k, ...a])), set: (o, k, v) => ((o[k] = v), true) });
  const canvas = { width: 0, height: 0, getContext: () => ctx };
  const atlas = createTileAtlas({ canvas, cell: 100, pad: 0, cols: 2, find: none, entries: [{ type: 'money', text: '+30' }, { type: 'money', text: '+30' }, { type: 'loss' }, { key: 'x', type: 'job' }, { type: 'star', grade: 3 }] });
  assert.deepEqual(atlas.keys, ['money|+30', 'loss', 'x', 'star:3']);
  assert.deepEqual([canvas.width, canvas.height], [200, 200]);
  assert.deepEqual(atlas.cellOf('money|+30'), [0, 0.5, 0.5, 1]);
  assert.deepEqual(atlas.cellOf('x'), [0, 0, 0.5, 0.5]);
  assert.deepEqual(atlas.rectOf('loss'), [100, 0, 100, 100]);
  await atlas.ready;
  atlas.dispose();
  assert.ok(calls.some(([k, t]) => k === 'fillText' && t === '+30'));
});

const PICTO = /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u;
test('emoji: every icon of the game data has a 3D picture and is in the colour font', () => {
  const icons = new Set();
  const seg = new Intl.Segmenter('ko', { granularity: 'grapheme' });
  const walk = (v, key) => {
    if (typeof v === 'string') {
      if (/icon/i.test(key ?? '')) for (const { segment } of seg.segment(v)) if (PICTO.test(segment)) icons.add(segment);
    } else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, Array.isArray(v) ? key : k);
  };
  for (const dir of ['server/data', 'server/data/worlds']) for (const f of fs.readdirSync(path.join(ROOT, dir))) if (f.endsWith('.json')) walk(JSON.parse(read(`${dir}/${f}`)));
  assert.ok(icons.size > 100, String(icons.size));
  const missing = [...icons].filter((e) => !emojiUrl(e));
  assert.deepEqual(missing, [], 'run scripts/build-ui-assets.mjs --emoji');
  const ranges = [...read('public/assets/fonts/emoji-font.css').matchAll(/unicode-range: ([^;]+);/g)].flatMap((m) => m[1].split(',')).map((r) => r.trim().slice(2).split('-').map((x) => parseInt(x, 16)));
  const inFont = (cp) => ranges.some(([a, b]) => cp >= a && cp <= (b ?? a));
  const textOnly = new Set([...'▶◀♥↔©®™']);
  for (const e of icons) if (!textOnly.has([...e][0])) assert.ok(inFont(e.codePointAt(0)), e);
  for (const ch of ' 0123456789#*가▶★◎▼') assert.ok(!inFont(ch.codePointAt(0)), `${ch} must stay in the text font`);
});

test('emoji pictures: index = files, keys, html, fallbacks', async () => {
  const files = fs.readdirSync(path.join(ROOT, 'public/assets/emoji')).filter((f) => f.endsWith('.webp')).map((f) => f.slice(0, -5));
  assert.deepEqual([...EMOJI_KEYS].sort(), files.sort());
  await loadEmojiIndex();
  assert.equal(emojiKey('❤️'), '2764');
  assert.equal(emojiUrl('💰'), '/assets/emoji/1f4b0.webp');
  assert.equal(emojiUrl('💑'), emojiUrl('💞'), 'couples are not our cast');
  assert.equal(emojiUrl('가'), null);
  assert.equal(emojiUrl(null), null);
  assert.match(emojiImg('💰', { size: 48, cls: 'x', alt: '돈' }), /^<img class="emo x" src="\/assets\/emoji\/1f4b0\.webp" alt="돈"/);
  assert.match(emojiImg('<', { size: 48 }), /^<span class="emo txt"[^>]*>&lt;<\/span>$/);
  assert.match(emojify('💰 <b>'), /1f4b0\.webp" alt="💰".*&lt;b&gt;/);
  for (const hand of ['1f448', '1f449']) assert.ok(EMOJI_KEYS.includes(hand), 'theme.css draws the pointing hand');
});

test('patterns and logo: self-contained svg, ids unique per call, committed files are current', () => {
  for (const s of [patternSvg(), starsSvg(), skySvg(), logoSvg(), emblemSvg()]) {
    assert.match(s, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
    assert.equal((s.match(/<g[ >]/g) ?? []).length, (s.match(/<\/g>/g) ?? []).length);
    assert.ok(!/NaN|undefined/.test(s));
  }
  const ids = (s) => [...s.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
  const [a, b] = [ids(logoSvg()), ids(logoSvg())];
  assert.ok(a.length > 0 && a.every((x) => !b.includes(x)));
  assert.match(logoHtml({ size: 300 }), /class="gx-logo play" style="width:300px"/);
  assert.match(logoSvg(), /aria-label="인생게임"/);
  assert.ok(!svgUrl(patternSvg()).slice(5, -2).match(/[()"']/));
  assert.equal(read('public/assets/ui/pattern.svg'), patternSvg());
  assert.equal(read('public/assets/ui/stars.svg'), starsSvg());
  assert.equal(read('public/assets/ui/sky.svg'), skySvg());
  assert.equal((confettiHtml(12).match(/<i /g) ?? []).length, 12);
  assert.equal(confettiHtml(12), confettiHtml(12));
});

test('LAN only: no network addresses in the look kit; every local url exists; pages link theme.css after base.css', async () => {
  const files = ['public/css/theme.css', 'public/assets/fonts/core-fonts.css', 'public/assets/fonts/emoji-font.css', 'public/js/shared/theme.js', 'public/js/shared/playerColors.js', 'public/js/ui/tileArt.js', 'public/js/ui/emojiArt.js', 'public/js/ui/patterns.js', 'public/js/ui/logo.js', 'public/assets/ui/lettering.js', ...fs.readdirSync(path.join(ROOT, 'public/assets/ui')).filter((f) => f.endsWith('.svg')).map((f) => `public/assets/ui/${f}`)];
  for (const f of files) {
    const text = read(f).replaceAll('http://www.w3.org/2000/svg', '').replaceAll('http://www.w3.org/1999/xlink', '');
    assert.ok(!/(https?:)?\/\/[a-z0-9-]+\.[a-z]/i.test(text), f);
    if (f.endsWith('.css')) for (const [, u] of text.matchAll(/url\(['"]?([^'")]+)['"]?\)/g)) if (!u.startsWith('/vendor/')) assert.ok(inPublic(u), `${f}: ${u}`);
  }
  for (const page of ['index', 'admin', 'admin-assets']) {
    const html = read(`public/${page}.html`);
    assert.ok(html.indexOf('/css/base.css') >= 0 && html.indexOf('/css/base.css') < html.indexOf('/css/theme.css'), page);
  }
  assert.equal(await fontsReady(), false, 'no font api in node → draw anyway');
  const size = (dir) => fs.readdirSync(path.join(ROOT, dir)).reduce((s, f) => s + fs.statSync(path.join(ROOT, dir, f)).size, 0);
  assert.ok(size('public/assets/emoji') < 3 * 1024 * 1024, 'emoji pictures ≤ 3 MB');
  assert.ok(size('public/assets/tiles') < 1024 * 1024, 'tiles ≤ 1 MB');
});
