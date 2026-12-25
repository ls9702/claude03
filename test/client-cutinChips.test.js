// Chips and signs of a cut-in: one chip per character and reason, no fact told twice, signs that can break into two lines.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { litEmoji, mergeMoney, tradeInWord } from '../public/js/ui/cutinChips.js';
import { halves, signHtml } from '../public/js/ui/cutinArt.js';
import { signFor } from '../public/js/ui/cutinShow.js';
import { createSpecs } from '../public/js/ui/cutinSpecs.js';
import { planCutins } from '../public/js/ui/cutinMap.js';
import { isBannerGroup } from '../public/js/ui/cutinPolicy.js';

const chars = [{ id: 'c1', name: '우사기', isMe: true }, { id: 'c2', name: '하치와레' }, { id: 'c3', name: '모몽가' }];
const meta = { balance: {}, houses: { houses: [{ id: 'villa', name: '모두의 기숙사', icon: '🏘️' }, { id: 'oneroom', name: '동굴 방', icon: '🕳️' }], texts: { tradeIn: '판 값' } } };
const specs = createSpecs({ getMeta: () => meta, artFor: () => null, pres: () => ({}), isReduced: () => true });
const chipsOf = (events) => specs.specFromGroup(planCutins(events)[0], { characters: chars }).chips.map((c) => c.text);

test('mergeMoney: one move per character, reason and sign; the main character first', () => {
  const moves = [
    { charId: 'c2', delta: -60, reason: 'pledge' }, { charId: 'c1', delta: 60, reason: 'pledge' },
    { charId: 'c3', delta: -60, reason: 'pledge' }, { charId: 'c1', delta: 60, reason: 'pledge' },
  ];
  assert.deepEqual(mergeMoney(moves, 'c1').map((m) => [m.charId, m.delta]), [['c1', 120], ['c2', -60], ['c3', -60]]);
  const plain = [{ charId: 'c2', delta: 5, reason: 'gift' }, { charId: 'c1', delta: -5, reason: 'gift' }];
  assert.deepEqual(mergeMoney(plain, 'c1'), plain); // nothing to merge: the engine's order
  assert.equal(mergeMoney([{ charId: 'c1', delta: 5, reason: 'bet' }, { charId: 'c1', delta: -5, reason: 'bet' }], 'c1').length, 2); // a gain and a loss stay apart
  assert.equal(moves[1].delta, 60, 'input untouched');
});

test('공약 카드: the collector has one total, every payer one chip', () => {
  const chips = chipsOf([
    { type: 'cardUsed', charId: 'c1', cardId: 'pledge', uid: 'k1', cardKind: 'instant', cutin: true },
    ...['c2', 'c3'].flatMap((id) => [{ type: 'moneyChanged', charId: id, delta: -60, reason: 'pledge' }, { type: 'moneyChanged', charId: 'c1', delta: 60, reason: 'pledge' }]),
  ]);
  assert.equal(chips.filter((t) => t.includes('+')).length, 1);
  assert.match(chips.find((t) => t.includes('+')), /\+120만원/);
  assert.equal(chips.filter((t) => t.includes('-60만원')).length, 2);
});

test('no fact twice: prizes and places', () => {
  assert.deepEqual(chipsOf([{ type: 'finished', charId: 'c1', place: 2, prize: 50, cutin: true }]), ['🏁 골인 상금 +50만원']); // the sign shows 2등
  const early = [
    { type: 'islandResult', charId: 'c1', tier: 'retire', result: 'retire', place: 1, prize: 30, cutin: true },
    { type: 'moneyChanged', charId: 'c1', delta: 30, reason: 'goalPrize' },
  ];
  assert.deepEqual(chipsOf(early).filter((t) => t.includes('30만원') || t.includes('은퇴')).length, 1);
  assert.deepEqual(signFor(early[0], { meta }), { text: '조기 은퇴', kind: 'goal', sub: '1등' });
});

test('the sold house: 보상판매 or the word of the world', () => {
  assert.equal(tradeInWord({}), '보상판매');
  assert.equal(tradeInWord(meta), '판 값');
  const chips = chipsOf([
    { type: 'houseBought', charId: 'c1', houseId: 'villa', price: 1200, value: 1260, tradeIn: 215, fromHouseId: 'oneroom', swap: true, cutin: true },
    { type: 'houseSold', charId: 'c1', houseId: 'oneroom', value: 315, amount: 215 },
    { type: 'moneyChanged', charId: 'c1', delta: -985, reason: 'house' },
  ]);
  assert.ok(chips.includes('🔁 동굴 방 판 값 +215만원'), chips.join(' | '));
  assert.equal(chips.filter((t) => t.includes('215만원')).length, 1);
});

test('turns that were passed over afterwards are no line of this cut-in', () => {
  const [g] = planCutins([
    { type: 'huntResult', charId: 'c1', monsterId: 'chimera', success: false, amount: -35, cutin: true },
    { type: 'log', charId: 'c1', text: '요괴에게 혼쭐이 났다' },
    { type: 'log', charId: 'c2', text: '📖 하치와레는 재수 중… 이번 턴은 쉬어요' },
  ]);
  assert.deepEqual(g.texts, ['요괴에게 혼쭐이 났다']);
});

test('signs: long texts are two halves that can stand one under the other', () => {
  assert.deepEqual(halves('토벌 성공!'), ['토벌', '성공!']);
  assert.deepEqual(halves('내 집 마련!'), ['내 집', '마련!']);
  assert.deepEqual(halves('숨은 직업 해금!'), ['숨은 직업', '해금!']);
  for (const t of ['승진!', '꽝…', 'GOAL!', '다음에…']) assert.deepEqual(halves(t), [t]);
  const html = signHtml({ text: '토벌 성공!', kind: 'gold' });
  assert.match(html, /--n1:6;--n2:3/);
  assert.match(html, /data-words="2"/);
  assert.equal((html.match(/gx-lettering/g) ?? []).length, 2);
  assert.doesNotMatch(signHtml({ text: '승진!', kind: 'gold' }), /data-words/);
});

test('litEmoji: nearly black emoji get a light rim, everything else stays as it is', () => {
  assert.equal(litEmoji('🐾 자리가 없어서'), '<i class="dk">🐾</i> 자리가 없어서');
  assert.equal(litEmoji('🕳️ 동굴 방'), '<i class="dk">🕳️</i> 동굴 방');
  assert.equal(litEmoji('💰 +30만원 &lt;b&gt;'), '💰 +30만원 &lt;b&gt;');
});

test('카드 칸: the picked-up card is a picture with its effect: no chip, no 「(효과)」 in the line on top of it', () => {
  const m = { ...meta, cards: { cards: [{ id: 'insurance', name: '갑옷씨 보증서', icon: '🛡️', color: 'red', kind: 'passive', desc: '손실 절반 (자동)' }] } };
  const sp = createSpecs({ getMeta: () => m, artFor: () => '/c.webp', pres: () => ({}), isReduced: () => true });
  const [g] = planCutins([
    { type: 'landed', charId: 'c1', tileId: 't', tileType: 'card', cutin: true, line: '손패가 든든해졌어' },
    { type: 'cardGained', charId: 'c1', cardId: 'insurance', uid: 'k1', source: 'tile' },
    { type: 'log', charId: 'c1', text: '🃏 우사기: 「🛡️ 갑옷씨 보증서」 카드를 주웠다! (손실 절반 (자동))' },
  ]);
  const spec = sp.specFromGroup(g, { characters: chars });
  assert.deepEqual(spec.text, ['🃏 우사기: 「🛡️ 갑옷씨 보증서」 카드를 주웠다!']);
  assert.equal(spec.badge.title, '갑옷씨 보증서');
  assert.equal(spec.badge.sub, '손실 절반 (자동)');
  assert.deepEqual(spec.chips, []);
});

test('the same words never stand in the bubble and in the box', () => {
  const [g] = planCutins([{ type: 'landed', charId: 'c1', tileId: 't', tileType: 'stop', cutin: true, line: '여기서 뭔가 일어날 것 같아' }]);
  const spec = specs.specFromGroup(g, { characters: chars });
  assert.ok(!(spec.line && spec.text.includes(spec.line)));
});

test('펫 훈련 학교: a chip of its owner\'s cut-in, a banner of its own after somebody else\'s', () => {
  const born = { type: 'childBorn', charId: 'c1', child: { id: 'ch9', name: '꼬꼬' }, cutin: true };
  const school = (charId) => [
    { type: 'childGrew', charId, childId: 'ch1', kind: 'school', stage: 'teen', amount: -120 },
    { type: 'moneyChanged', charId, delta: -120, reason: 'school' },
    { type: 'log', charId, text: '🎒 찰떡, 펫 훈련 학교 입학!' },
  ];
  const own = planCutins([born, ...school('c1')]);
  assert.equal(own.length, 1);
  assert.equal(own[0].family[0].kind, 'school');
  const other = planCutins([born, ...school('c2')]);
  assert.deepEqual(other.map((g) => [g.anchor.type, g.charId, g.texts.length]), [['childBorn', 'c1', 0], ['childGrew', 'c2', 1]]);
  assert.ok(isBannerGroup(other[1]) && !isBannerGroup(other[0]));
  // era entries: the next character's 광고 수입 / stat bonus stays out of this window, the gifts of the party stay in
  const dol = { type: 'childGrew', charId: 'c1', childId: 'ch1', kind: 'dol', stage: 'kid', cutin: true };
  const [g] = planCutins([dol, { type: 'moneyChanged', charId: 'c2', delta: -5, reason: 'dolGift' }, { type: 'moneyChanged', charId: 'c1', delta: 5, reason: 'dolGift' },
    { type: 'allowance', charId: 'c2', childId: 'ch7', amount: 10 }, { type: 'moneyChanged', charId: 'c2', delta: 10, reason: 'allowance' }, { type: 'log', charId: 'c2', text: '💌 찰떡의 펫 광고 수입 +10만원' }]);
  assert.deepEqual([g.money.length, g.family.length, g.texts.length], [2, 0, 0]);
});
