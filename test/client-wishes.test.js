// 아슬아슬 · 왕하트 · 찬스 광장 · 소원 메뉴 · 보물 소원 · 보물 · 보물섬 · 별 칸: view models, cut-in rules and markup (pure parts).
import test from 'node:test';
import assert from 'node:assert/strict';
import { gameData } from '../server/data/index.js';
import { roomData } from '../server/game/world.js';
import * as play from '../public/js/shared/wishPlay.js';
import * as cut from '../public/js/ui/wishCutins.js';
import { kingRibbonHtml, prizeHtml, wishOptionsHtml, wishedHtml } from '../public/js/ui/wishArt.js';
import { fallbackText, planCutins, tagLabel } from '../public/js/ui/cutinMap.js';
import { classifyGroup, isBannerGroup, isBigGroup, isOwnGroup, mergeGroups } from '../public/js/ui/cutinPolicy.js';
import { chancePlan, phasePlan, signFor } from '../public/js/ui/cutinShow.js';
import { optionLayout } from '../public/js/ui/cutinFit.js';

const data = roomData({ config: { world: 'chiikawa' } });
const meta = { board: data.board, treasures: data.treasures, balance: data.balance };
const chars = [
  { id: 'c1', name: '우사기', isMe: true, avatar: { character: 'usagi', props: {} } },
  { id: 'c2', name: '<b>모모</b>', avatar: { character: 'momonga', props: {} } },
];
const room = { characters: chars, log: [{ text: '🥇 우사기, 유아 찬스 광장 1등 도착! +5만원' }] };
const treasure = { uid: 'tr1', treasureId: 'gold_pig', name: '황금 돼지', icon: '🐷', min: 20, max: 1200, fakeChance: 0.1, tier: 2 };

test('tile tags name the tile and its grade, never 「칸 칸」', () => {
  const tileTypes = data.board.tileTypes;
  const tag = (tileType, grade) => tagLabel({ type: 'landed', tileType, grade, tone: 'good' }, { tones: {}, tileTypes });
  assert.match(tag('star', 1), /별 칸$/);
  assert.match(tag('star', 2), /큰 별 칸$/);
  assert.match(tag('star', 3), /왕별 칸$/);
  assert.match(tag('unlucky', null), /운없음$/);
  for (const [t, def] of Object.entries(tileTypes)) for (const g of [null, 1, 2, 3]) assert.doesNotMatch(tag(t, g), /칸 칸/, `${t} ${def.name}`);
});

test('찬스 광장: up to four cards, the free way on last, the stamps', () => {
  const p = {
    kind: 'passTile', promptId: 'x1', charId: 'c1', forCharacterIds: ['c1'],
    options: [
      { id: 'wish', label: '소원 빌기', icon: '🌠', price: 5, kinds: ['money', 'all'], desc: '나를 위한 소원 · 모두를 위한 소원' },
      { id: 'buy', label: '하나 사기', icon: '🛍️', price: 60, offers: [{ kind: 'card', id: 'study', price: 60, basePrice: 60 }], desc: '진열: 열공' },
      { id: 'houseView', label: '집 보기', icon: '🏠', listed: 2, desc: '매물 2개' },
      { id: 'jobChange', label: '이직', icon: '💼', disabled: true, desc: '지금은 옮길 곳이 없어요' },
      { id: 'pass', label: '그냥 지나가기', icon: '🚶', buff: { icon: '🛡️', name: '액땜' }, desc: '🛡️ 액땜 버프' },
    ],
    context: { exact: true, first: true, buff: { icon: '🛡️', name: '액땜' }, offers: [] },
  };
  const v = play.passTileView(p, { room });
  assert.equal(v.cards.length, 4);
  assert.equal(v.pass.id, 'pass');
  assert.equal(v.exact, true);
  assert.equal(v.first, '5만원');
  const html = wishOptionsHtml(p, chars[0], { meta, room });
  assert.equal(html.match(/data-choose=/g).length, 5);
  assert.match(html, /딱 멈춤!/);
  assert.match(html, /1등 도착/);
  assert.match(html, /data-choose="jobChange"[^>]* disabled/);
  assert.ok(html.lastIndexOf('data-choose="pass"') > html.lastIndexOf('data-choose="jobChange"'));
});

test('소원 메뉴: money / all, treasure cards with holder, 감정가 and chance; names are escaped', () => {
  const p = {
    kind: 'wishPick', promptId: 'x2', charId: 'c1', forCharacterIds: ['c1'], context: { source: 'pass', offering: 5 },
    options: [
      { id: 'money', label: '나를 위한 소원', icon: '🙏', cost: 5, price: 5, chance: 0.42, money: 30 },
      { id: 'all', label: '모두를 위한 소원', icon: '🌈', cost: 5, price: 5, gift: 5, others: 2 },
      { id: 'treasure:tr1', label: '황금 돼지', ...treasure, holderId: 'c2', holderName: '<b>모모</b>', cost: 40, price: 40, chance: 0.35, desc: 'x' },
      { id: 'back', label: '다음에 빌기', icon: '↩️' },
    ],
  };
  const v = play.wishPickView(p, { meta, room });
  assert.deepEqual(v.rows.map((r) => r.kind), ['money', 'all']);
  assert.equal(v.rows[0].chance, 42);
  assert.equal(v.treasures[0].holder.id, 'c2');
  const html = wishOptionsHtml(p, chars[0], { meta, room });
  assert.match(html, /감정가 20~1,200만원<.*가짜일 확률 10%/);
  assert.match(html, /aria-valuenow="35"/);
  assert.ok(!html.includes('<b>모모</b>의'), 'escaped');
  assert.match(html, /data-choose="back"/);
});

test('보물섬: path, bag, 「더 깊이」 warns what a failure costs', () => {
  const p = (map) => ({
    kind: 'expedition', promptId: 'x3', charId: 'c1', forCharacterIds: ['c1'], context: { step: 1, bag: [treasure], map, stepName: '모래밭' },
    options: [{ id: 'deeper', label: '🕳️ 더 깊이: 동굴', step: 2, chance: 0.65, stepName: '동굴' }, { id: 'home', label: '🏠 돌아가기', desc: '보물 1개를 챙겨요' }],
  });
  const v = play.expeditionView(p(false), { meta });
  assert.deepEqual(v.path.map((s) => s.state), ['here', 'next', 'far']);
  assert.equal(v.deeper.chance, 65);
  assert.match(wishOptionsHtml(p(false), chars[0], { meta }), /실패하면/);
  assert.match(wishOptionsHtml(p(true), chars[0], { meta }), /지도/);
  assert.equal(wishOptionsHtml({ ...p(false), kind: 'habit' }, chars[0], { meta }), null, 'other kinds keep their list');
});

test('planCutins: 보물섬 homecoming keeps its bag in one cut-in, the first step has none', () => {
  const step1 = [{ type: 'landed', charId: 'c1', tileType: 'treasure', cutin: false }, { type: 'expeditionStep', charId: 'c1', step: 1, result: 'found', cutin: false }, { type: 'treasureFound', charId: 'c1', ...treasure, quiet: true, cutin: false }];
  assert.equal(planCutins(step1).length, 0);
  const home = [
    { type: 'expeditionStep', charId: 'c1', step: 2, result: 'home', cutin: true, bag: [treasure, treasure] },
    { type: 'log', text: '집으로!' },
    { type: 'treasureFound', charId: 'c1', ...treasure, quiet: true, cutin: false },
    { type: 'log', text: '황금 돼지' },
  ];
  const g = planCutins(home);
  assert.equal(g.length, 1);
  assert.deepEqual(g[0].texts, ['집으로!']);
  assert.equal(tagLabel({ ...home[0], stepName: '동굴' }, {}), '🏝️ 동굴 · 무사 귀환');
});

test('찬스 광장 1등 도착: a banner for others, a stamp on my own decision (no banner)', () => {
  const [g] = planCutins([{ type: 'passFirst', charId: 'c1', eraId: 'baby', amount: 5, cutin: false }, { type: 'moneyChanged', charId: 'c1', delta: 5, reason: 'passFirst' }, { type: 'prompt', charId: 'c1' }]);
  assert.equal(g.anchor.type, 'passFirst');
  assert.equal(g.delta, 5);
  assert.ok(isBannerGroup(g));
  assert.equal(classifyGroup(g, { mine: ['c1'] }), 'skip');
  assert.equal(classifyGroup(g, { mine: ['c2'] }), 'banner');
});

test('보물 소원: the holder sees it like the one who wished; only a wish that came true is big', () => {
  const ev = (result) => ({ type: 'treasureWish', charId: 'c1', targetId: 'c2', ...treasure, result, cost: 40, chance: 0.3, compensation: 50 });
  const [g] = planCutins([ev('ok'), { type: 'moneyChanged', charId: 'c1', delta: -40, reason: 'treasureWish' }, { type: 'moneyChanged', charId: 'c2', delta: 50, reason: 'treasureComp' }]);
  assert.deepEqual(g.involved, ['c1', 'c2']);
  assert.ok(isOwnGroup(g, ['c2']) && isOwnGroup(g, ['c1']) && !isOwnGroup(g, ['c3']));
  assert.ok(isBigGroup(g));
  assert.ok(!isBigGroup(planCutins([ev('fail')])[0]));
  assert.equal(signFor(ev('blocked')).text, '방어 성공!');
  assert.match(fallbackText(ev('ok'), '우사기'), /「황금 돼지」가 우사기에게 왔다/);
  const x = cut.wishExtras(g, { meta, characters: chars });
  assert.equal(x.wished.holder.id, 'c2');
  const html = wishedHtml(x.wished);
  assert.ok(html.includes('r-ok') && !html.includes('<b>모모</b></b>'));
});

test('아슬아슬: the needle stops in the part of the real outcome, the amulet says so', () => {
  for (const chance of [0.05, 0.4, 0.68, 0.95]) for (const seed of [0, 1, 499, 777, 999, 123456]) {
    assert.ok(cut.needleStop(chance, true, seed) < chance);
    assert.ok(cut.needleStop(chance, false, seed) > chance);
  }
  const a = { type: 'thrillResult', charId: 'c1', eventId: 'e', title: '흔들리는 다리', text: '건넜다!', stat: 'str', chance: 0.68, success: true, amount: 100 };
  const plan = chancePlan(a, { seed: 'k' });
  assert.ok(plan.meter && plan.win && plan.percent === 68 && plan.stop < 0.68);
  assert.equal(phasePlan({ autoMs: 5000, own: true, chance: plan }).wheelMs, cut.THRILL.spinMs + cut.THRILL.holdMs);
  assert.equal(phasePlan({ autoMs: 5000, own: true, chance: plan }, { reduced: true }).wheelMs, 0);
  assert.equal(signFor(a).text, '성공!');
  const saved = { ...a, success: false, saved: true };
  assert.equal(signFor(saved).text, '액땜 성공!');
  const chips = [];
  const x = cut.wishExtras({ anchor: saved, cards: [] }, { chips, meta });
  assert.deepEqual(x.text, ['흔들리는 다리', '건넜다!']);
  assert.match(chips[0].text, /부적이 막아 줬다/);
});

test('운없음 saved by the amulet looks like luck', () => {
  const [g] = planCutins([{ type: 'landed', charId: 'c1', tileType: 'unlucky', cutin: true }, { type: 'cardUsed', charId: 'c1', cardId: 'amulet', auto: true, cancelled: 'badEvent' }]);
  assert.equal(signFor(g.anchor, { group: g }).text, '액땜 성공!');
  assert.equal(signFor(g.anchor, { group: { ...g, cards: [] } }).text, '운없음…');
});

test('보물 card: 감정가 while the value is hidden, a souvenir with its friend', () => {
  const [g] = planCutins([{ type: 'treasureFound', charId: 'c1', source: 'tile', ...treasure }]);
  const chips = [];
  assert.match(prizeHtml(cut.wishExtras(g, { meta, characters: chars, chips }).prize), /황금 돼지/);
  assert.deepEqual(chips.map((c) => c.text), ['감정가 20~1,200만원', '가짜일 확률 10%']);
  const [s] = planCutins([{ type: 'treasureFound', charId: 'c1', source: 'tile', treasureId: 'souvenir', name: '모모의 사인', icon: '✍️', about: 'c2' }, { type: 'statChanged', charId: 'c2', stat: 'charm', delta: 1, reason: 'souvenir' }]);
  assert.equal(signFor(s.anchor).text, '사인 기념품!');
  assert.deepEqual(s.involved, ['c1']);
  const sc = [];
  const sh = prizeHtml(cut.wishExtras(s, { meta, characters: chars, chips: sc }).prize);
  assert.match(sh, /ws-sign.*모모의 사인.*270d/);
  assert.ok(sc.every((c) => !c.text.includes('가짜')) && !sh.includes('<b>모모</b>의'));
});

test('왕하트: the frame and the ribbon only on a 왕하트 decision', () => {
  const p = { kind: 'date', context: { king: true }, options: [] };
  assert.ok(cut.isKingPrompt(p));
  assert.ok(!cut.isKingPrompt({ kind: 'date', context: {} }) && !cut.isKingPrompt({ kind: 'shop', context: { king: true } }));
  assert.match(kingRibbonHtml(p), /무료 · 친밀도 2배/);
});

test('every world has its three 보물섬 places', () => {
  for (const d of [gameData(), data]) assert.equal(play.expeditionSteps({ treasures: d.treasures }).length, 3);
  assert.ok(['cards', 'side'].includes(optionLayout('passTile', { cards: true })));
});

test('event money on a named tile: a purse instead of the general mark; 왕하트 칸 gets its frame', () => {
  const chips = [{ text: '❗ +15만원', kind: 'plus' }, { text: '❗ -35만원', kind: 'minus' }];
  const x = cut.wishExtras({ anchor: { type: 'landed', charId: 'c1', tileType: 'star', grade: 3 } }, { chips, meta, characters: chars });
  assert.deepEqual(chips.map((c) => c.text), ['💰 +15만원', '💸 -35만원']);
  assert.deepEqual(x, { festive: true });
  assert.deepEqual(cut.wishExtras({ anchor: { type: 'landed', charId: 'c1', tileType: 'heart', grade: 2 } }, { meta }), { king: true });
  assert.equal(cut.wishExtras({ anchor: { type: 'landed', charId: 'c1', tileType: 'heart', grade: 1 } }, { meta }), null);
});

test("other players' turns: the strip tells the outcome in one line; a wish never merges with the next event", () => {
  const strip = (e) => cut.wishStrip(e, { meta });
  assert.deepEqual(strip({ type: 'thrillResult', title: '수상한 상자 발견?', text: '귀한 물건이 들어 있었다', success: true }), { tag: '😰 아슬아슬 성공!', line: '귀한 물건이 들어 있었다' });
  assert.equal(strip({ type: 'thrillResult', title: '앗', text: '', success: false }).line, '앗');
  const f = strip({ type: 'treasureFound', treasureId: 'x', name: '가짜 명화', icon: '🖼️', min: 200, max: 400, fakeChance: 0.8 });
  assert.equal(f.chips, false);
  assert.match(f.line, /「가짜 명화」 감정가 200~400만원 · 가짜일 확률 80%/);
  assert.equal(strip({ type: 'landed', tileType: 'star', grade: 3 }), null);
  const batch = planCutins([
    { type: 'treasureWish', charId: 'c2', targetId: null, treasureId: 'x', name: '항아리', result: 'fail', cost: 40 },
    { type: 'childBorn', charId: 'c2', child: { id: 'ch1', name: '만두', species: 'turtle' }, cutin: true },
  ]);
  assert.equal(mergeGroups(batch, { mine: ['c1'] }).length, batch.length);
  assert.equal(batch.length, 2);
});
