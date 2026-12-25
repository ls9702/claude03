// Stage 8-B pure client helpers (Chiikawa theme since CH-1: 단짝 후보 / 단짝 = NPC friends, children = 반려동물): partner /
// pet view models, cut-in cast building, house art per id, prompt option formatting (meet / date / propose / house),
// planCutins + classifyGroup for the Stage 8 events, panel helpers, the §4 wording.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CHILD_STAGES,
  DEFAULT_HOUSES,
  HOUSE_IDS,
  affectionInfo,
  chancePct,
  childInfo,
  childLook,
  childScale,
  dateOptions,
  familyCast,
  familyIcons,
  familyOf,
  familySummary,
  familyTagBadge,
  houseInfo,
  houseOf,
  houseOptions,
  houseOwners,
  marketInfo,
  meetOptions,
  npcCharacter,
  npcLook,
  partnerInfo,
  proposeOptions,
  schoolMeetPairs,
  starsText,
  traitInfo,
  weddingGifts,
} from '../public/js/shared/family.js';
import { houseArtHtml, houseOptionsHtml, houseSvg, marketChartSvg } from '../public/js/ui/houseArt.js';
import { dateOptionsHtml, familyDetailHtml, familyOptionsHtml, meetOptionsHtml, proposeOptionsHtml } from '../public/js/ui/familyArt.js';
import { planCutins, tagLabel, fallbackText } from '../public/js/ui/cutinMap.js';
import { classifyGroup, isBigGroup, mergeGroups } from '../public/js/ui/cutinPolicy.js';
import { placeFigures } from '../public/js/ui/cutinFit.js';
import { cpuBadgeHtml, isCpu, ownerHtml } from '../public/js/format.js';
import { loadData } from '../server/data/index.js';

const AV = (character = 'chiikawa', props = {}) => ({ character, props });
const LEGACY = { body: 'girl', build: 'normal', skin: 'light', face: 'round', eyes: 'round', mouth: 'smile', cheek: 'none', hair: 'bob', hairColor: 'black', outfit: 'tshirt', outfitColor: 'blue', accessory: 'none' };
const partner = (id, extra = {}) => ({ id, name: `친구${id}`, trait: 'charm', stars: 3, species: 'panda', avatar: { npc: 'panda', props: {} }, ...extra });
const kid = (id, stage = 'baby', extra = {}) => ({ id, name: `펫${id}`, trait: 'int', talent: 'normal', stage, bornTurn: 3, species: 'turtle', avatar: { pet: 'turtle' }, ...extra });
const META = {
  partners: { traits: { int: { name: '지력형', icon: '🧠' }, str: { name: '체력형', icon: '💪' }, charm: { name: '매력형', icon: '✨' }, luck: { name: '운형', icon: '🍀' } }, affection: { proposeAt: 50, max: 100 } },
  houses: {
    houses: [
      { id: 'oneroom', name: '원룸 전세', icon: '🏢', price: 300, value: 300, capacity: 1 },
      { id: 'apartment', name: '아파트', icon: '🏙️', price: 1200, value: 1200, capacity: null },
      { id: 'jeju_villa', name: '제주 별장', icon: '🏝️', price: 1500, value: 2500, capacity: 1, lucky: true },
    ],
  },
};
const chars = [
  { id: 'c1', name: '민수', isMe: true, avatar: AV('usagi'), love: { partner: partner('pt1'), affection: 30, dates: 1, candidates: [] }, spouse: null, children: [], house: null },
  { id: 'c2', name: '지영', avatar: AV('hachiware'), spouse: { ...partner('pt2', { species: 'fox', avatar: { npc: 'fox', props: {} } }), salary: 100, marriedTurn: 4 }, children: [kid('ch1', 'kid', { talent: 'genius' }), kid('ch2', 'baby', { species: 'goldfish', avatar: { pet: 'goldfish' } })], house: { id: 'apartment', price: 1200, value: 1500, boughtTurn: 9 }, houseSwaps: 1 },
  { id: 'c3', name: '뚱이', avatar: AV('rakko') },
];

test('partner / child view models: trait + ★ from meta (contract fallback), affection bar, stage scale', () => {
  assert.deepEqual(traitInfo('int', META), { id: 'int', name: '지력형', icon: '🧠' });
  assert.equal(traitInfo('luck', null).name, '운형'); // contract default
  assert.equal(starsText(2), '★★☆☆');
  assert.equal(starsText(0), '');
  const p = partnerInfo({ ...partner('pt9'), salary: 70 }, META);
  assert.equal(p.traitIcon, '✨');
  assert.equal(p.starsText, '★★★☆');
  assert.equal(p.salary, 70);
  assert.equal(partnerInfo(null), null);
  const aff = affectionInfo({ affection: 30 }, META);
  assert.deepEqual([aff.value, aff.proposeAt, aff.pct, aff.ready], [30, 50, 60, false]);
  assert.equal(affectionInfo({ affection: 70 }, META).ready, true);
  assert.equal(affectionInfo({ affection: 70 }, META).pct, 100);
  assert.deepEqual([p.species, p.speciesName, p.speciesIcon], ['panda', '판다', '🐼']);
  const k = childInfo(kid('x', 'teen', { talent: 'genius' }), META);
  assert.equal(k.genius, true);
  assert.equal(k.stageLabel, '청소년');
  assert.deepEqual([k.species, k.speciesName, k.speciesIcon], ['turtle', '거북이', '🐢']);
  assert.ok(CHILD_STAGES.baby.scale < CHILD_STAGES.kid.scale && CHILD_STAGES.kid.scale < CHILD_STAGES.adult.scale);
  assert.equal(CHILD_STAGES.baby.scale, 0.5);
  // pets.json stage names win; 새끼 / 꼬마 / 청소년 / 어른 by default
  assert.deepEqual(Object.values(CHILD_STAGES).map((x) => x.label), ['새끼', '꼬마', '청소년', '어른']);
  assert.equal(childInfo(kid('y', 'kid'), { pets: { stages: { kid: { name: '아기펫', scale: 0.6 } } } }).stageLabel, '아기펫');
  // slot scale = stage × species size × boost, clamped (a grown-up pet never outgrows its owner's slot)
  assert.ok(childScale('baby', { species: 'turtle' }) < childScale('adult', { species: 'turtle' }));
  assert.ok(childScale('adult', { species: 'puppy' }) <= 1);
  assert.ok(childScale('baby', { species: 'snail' }) >= 0.5);
});

test('pet / NPC looks: the {pet} / {npc} avatar, else the species, else a hashed species for old human avatars', () => {
  assert.deepEqual(childLook(kid('k')), { pet: 'turtle' });
  assert.deepEqual(childLook({ id: 'k', species: 'chick' }), { pet: 'chick' });
  const old = childLook({ id: 'k', name: '아이', avatar: LEGACY });
  assert.ok(old.pet && !old.character, JSON.stringify(old));
  assert.deepEqual(childLook({ id: 'k', name: '아이', avatar: LEGACY }), old); // deterministic
  assert.equal(childLook(null), null);
  assert.deepEqual(npcLook(partner('p')), { npc: 'panda', props: {} });
  assert.deepEqual(npcLook({ id: 'p', species: 'owl' }), { npc: 'owl', props: {} });
  const oldP = npcLook({ id: 'p', name: '연인', body: 'girl', avatar: LEGACY });
  assert.ok(oldP.npc && !oldP.character);
  // a legacy partner never shows a gendered human: the NPC look is used everywhere (partnerInfo, npcCharacter)
  assert.equal(partnerInfo({ id: 'p', name: '연인', avatar: LEGACY }, META).avatar.npc, oldP.npc);
  assert.equal(npcCharacter({ id: 'p', name: '연인', avatar: LEGACY }, { prefix: 'partner' }).avatar.npc, oldP.npc);
  assert.equal(npcCharacter(kid('k'), { prefix: 'child' }).avatar.pet, 'turtle');
});

test('cut-in cast: partner / spouse / child entries from specs (children smaller, 👶 for babies)', () => {
  const g = (anchor) => ({ anchor, charId: anchor.charId, involved: [anchor.charId] });
  const met = familyCast(g({ type: 'met', charId: 'c1', partner: partner('pt5') }), chars);
  assert.equal(met.length, 1);
  assert.equal(met[0].role, 'partner');
  assert.equal(met[0].char.name, '친구pt5');
  assert.deepEqual(met[0].char.avatar, { npc: 'panda', props: {} });
  assert.equal(met[0].char.npc, true);
  // married (단짝 동거): the event's spouse spec, 🎉 집들이 파티
  const wed = familyCast(g({ type: 'married', charId: 'c1', spouse: partner('pt1') }), chars);
  assert.deepEqual(wed.map((m) => [m.role, m.scale, m.glyph]), [['spouse', 1, '🎉']]);
  // 반려동물 입양: the 단짝 (from the character) + the new pet (smaller) with 🐣
  const born = familyCast(g({ type: 'childBorn', charId: 'c2', child: kid('ch3') }), chars);
  assert.deepEqual(born.map((m) => m.role), ['spouse', 'child']);
  assert.equal(born[1].scale, childScale('baby', { species: 'turtle' }));
  assert.ok(born[1].scale < 1);
  assert.equal(born[1].glyph, '🐣');
  assert.deepEqual(born[1].char.avatar, { pet: 'turtle' }); // the body never changes, only the slot scale
  // childGrew: the event's child copy at the new stage (+ genius flag)
  const grew = familyCast(g({ type: 'childGrew', charId: 'c2', childId: 'ch1', kind: 'exam', stage: 'teen', child: kid('ch1', 'teen', { talent: 'genius' }) }), chars);
  assert.equal(grew.length, 1);
  assert.equal(grew[0].stage, 'teen');
  assert.equal(grew[0].genius, true);
  assert.equal(grew[0].glyph, '🏆');
  assert.ok(grew[0].scale > 0.5 && grew[0].scale < 1);
  // failed proposal: partner in a sweat, 🙅
  const fail = familyCast(g({ type: 'proposed', charId: 'c1', success: false, partner: partner('pt1') }), chars);
  assert.equal(fail[0].glyph, '🙅');
  // no spec / no avatar → nothing
  assert.deepEqual(familyCast(g({ type: 'met', charId: 'c3' }), chars), []);
  assert.deepEqual(familyCast(g({ type: 'landed', charId: 'c1' }), chars), []);
  // schoolMeet pairs: gone characters skipped
  const pairs = schoolMeetPairs({ pairs: [{ charId: 'c1', partner: partner('a') }, { charId: 'zz', partner: partner('b') }] }, chars, META);
  assert.equal(pairs.length, 1);
  assert.equal(pairs[0].partner.traitName, '매력형');
  assert.equal(pairs[0].npc.avatar.npc, 'panda');
  // wedding gifts: names, total
  const gifts = weddingGifts({ gifts: [{ fromId: 'c2', amount: 40 }, { fromId: 'c3', amount: 0 }], total: 40 }, chars);
  assert.deepEqual(gifts, { rows: [{ fromId: 'c2', name: '지영', amount: 40 }], total: 40 });
});

test('cast: a household stands side by side, pets smaller, nobody over anybody, all inside its zone', () => {
  const zone = { x: 100, y: 0, w: 700, h: 400 };
  const figs = [{ l: 260, r: 260, t: 900 }, { l: 260, r: 260, t: 900 }, { l: 260, r: 260, t: 900, k: 0.5 }];
  const { at } = placeFigures({ zone, figs });
  const box = at.map((p, i) => [p.x - figs[i].l * p.s, p.x + figs[i].r * p.s]);
  assert.equal(at.length, 3);
  assert.ok(at[2].s < at[0].s);
  assert.ok(box[0][0] >= zone.x - 1 && box[2][1] <= zone.x + zone.w + 1);
  assert.ok(box[0][1] <= box[1][0] && box[1][1] <= box[2][0]);
});

test('house art: 6 distinct SVG houses (+ generic fallback), asset img when accepted, market chart ↑ / ↓, 입양 파티', () => {
  assert.deepEqual(HOUSE_IDS, ['oneroom', 'villa', 'apartment', 'hanok', 'penthouse', 'jeju_villa']);
  const svgs = HOUSE_IDS.map((id) => houseSvg(id));
  for (const s of svgs) {
    assert.match(s, /^<svg class="house-svg h-[a-z_]+" viewBox="0 0 120 100"/);
    assert.doesNotMatch(s, /id="/); // no ids → safe to repeat on one page
  }
  const bodies = svgs.map((s) => s.replace(/^<svg[^>]*>/, ''));
  assert.equal(new Set(bodies).size, 6);
  const generic = houseSvg('castle').replace(/^<svg[^>]*>/, '');
  assert.ok(!bodies.includes(generic));
  assert.match(houseSvg('hanok'), /aria-label="한옥"/);
  assert.match(houseArtHtml('villa', { art: '/assets/generated/houses/villa.png', label: '빌라' }), /<img src="\/assets\/generated\/houses\/villa.png"/);
  assert.match(houseArtHtml('villa'), /data-house="villa"><svg/);
  assert.match(marketChartSvg(1.3), /class="market-svg up"/);
  assert.match(marketChartSvg(1.3), /\+30%/);
  assert.match(marketChartSvg(0.8), /class="market-svg down"/);
  assert.match(marketChartSvg(0.8), /-20%/);
  // server-side data (8-A) uses the same six ids when present
  let houses = null;
  try {
    houses = loadData('houses');
  } catch {
    houses = null;
  }
  if (houses) assert.deepEqual(houses.houses.map((h) => h.id).sort(), [...HOUSE_IDS].sort());
  assert.deepEqual(Object.keys(DEFAULT_HOUSES), HOUSE_IDS);
});

test('house info / ownership / market: capacity null = many owners, derived owners, market text', () => {
  assert.equal(houseInfo('apartment', META).capacity, 0);
  assert.equal(houseInfo('oneroom', META).capacity, 1);
  assert.equal(houseInfo('hanok', null).name, '한옥'); // contract fallback
  assert.equal(houseInfo('castle', META).icon, '🏠');
  const room = { characters: chars };
  assert.deepEqual(houseOwners(room, 'apartment'), ['c2']);
  assert.deepEqual(houseOwners({ ...room, houseOwners: { apartment: ['c2', 'c3'] } }, 'apartment'), ['c2', 'c3']);
  const h = houseOf(chars[1], META);
  assert.deepEqual([h.name, h.value, h.gain, h.swaps], ['아파트', 1500, 300, 1]);
  assert.equal(houseOf(chars[0], META), null);
  assert.deepEqual([marketInfo({ mult: 1.2 }).dir, marketInfo({ mult: 1.2 }).pct], ['up', 20]);
  assert.match(marketInfo({ mult: 0.85 }).text, /📉 시세 ×0\.85 \(-15%\)/);
  assert.equal(marketInfo(null), null);
});

test('같이 놀기 is ONE cut-in: the answer and its cost join the dated group', () => {
  const batch = [
    { type: 'promptResolved', kind: 'date', charId: 'c1', result: 'dated', cutin: true },
    { type: 'moneyChanged', charId: 'c1', delta: -15, reason: 'date' },
    { type: 'dated', charId: 'c1', partner: partner('pt1'), dateId: 'walk', gain: 5, affection: 35 },
    { type: 'log', text: '산책!' },
  ];
  const groups = planCutins(batch);
  assert.deepEqual(groups.map((g) => g.anchor.type), ['dated']);
  assert.deepEqual([groups[0].delta, groups[0].money.length, groups[0].texts], [-15, 1, ['산책!']]);
  assert.equal(planCutins(batch.slice(0, 2)).length, 1, 'without an outcome the answer keeps its own');
});

test('prompt options: meet candidates, date cost / ❤️, propose chance, house listings (trade-in, 청약, sold out)', () => {
  // meet: spec on the option (8-A) / from love.candidates by partnerId; pass
  const meetP = {
    promptId: 'q1',
    kind: 'meet',
    charId: 'c1',
    options: [
      { id: 'meet:pt7', partnerId: 'pt7', trait: 'int', stars: 2, salary: 70, match: true, partner: partner('pt7', { trait: 'int', stars: 2 }) },
      { id: 'meet:pt8', partnerId: 'pt8', trait: 'luck', stars: 1 },
      { id: 'pass', label: '🙅 다음 기회에', icon: '🙅' },
    ],
  };
  const who = { ...chars[0], love: { candidates: [partner('pt8', { trait: 'luck', stars: 1, name: '하윤' })] } };
  const m = meetOptions(meetP, { character: who, meta: META });
  assert.equal(m.candidates.length, 2);
  assert.deepEqual(m.candidates.map((x) => [x.partner.name, x.partner.traitName, x.partner.starsText]), [
    ['친구pt7', '지력형', '★★☆☆'],
    ['하윤', '운형', '★☆☆☆'],
  ]);
  assert.equal(m.pass.id, 'pass');
  const meetHtml = meetOptionsHtml(meetP, who, { meta: META });
  assert.equal((meetHtml.match(/data-choose=/g) ?? []).length, 3);
  assert.match(meetHtml, /data-choose="meet:pt7" data-prompt="q1" data-char="c1"/);
  assert.match(meetHtml, /💞 찰떡궁합/);
  assert.match(meetHtml, /단짝 생활비 70만원/);
  assert.match(meetHtml, /🐼 판다 · 🧠 지력형/);
  assert.match(meetHtml, /💘 친구 하기/);
  assert.match(meetHtml, /class="av-pt ch-pt ch-bust"[^>]*><svg [^>]*data-chara="n:panda"/); // NPC friends drawn by chara.js
  assert.match(meetHtml, />다음 기회에</); // icon not repeated in the label
  // date
  const dateP = {
    promptId: 'q2',
    kind: 'date',
    charId: 'c1',
    options: [
      { id: 'date:walk', label: '🚶 동네 산책', icon: '🚶', cost: 0, gain: 5, desc: '친밀도 +5 · 무료' },
      { id: 'date:concert', label: '🎤 콘서트 관람', icon: '🎤', cost: 40, gain: 35, match: true, desc: '친밀도 +35 (취향 저격!) · 40만원' },
      { id: 'date:x', label: '🎢 놀이공원 나들이', icon: '🎢', cost: 999, gain: 25, disabled: true, desc: '친밀도 +25 · 999만원 · 돈이 부족해요' },
    ],
  };
  const d = dateOptions(dateP);
  assert.deepEqual(d.map((x) => [x.cost, x.gain, x.free, x.match]), [[0, 5, true, false], [40, 35, false, true], [999, 25, false, false]]);
  const dateHtml = dateOptionsHtml(dateP, chars[0]);
  assert.match(dateHtml, /💸 무료/);
  assert.match(dateHtml, /💸 40만원/);
  assert.match(dateHtml, /❤️ \+35/);
  assert.match(dateHtml, /🎯 취향 저격!/);
  assert.match(dateHtml, /돈이 부족해요/);
  assert.match(dateHtml, /data-choose="date:x"[^>]*disabled/);
  assert.doesNotMatch(dateHtml, />🚶 동네 산책</);
  // propose: chance on the propose option only (steady carries chance 0)
  const propP = { promptId: 'q3', kind: 'propose', charId: 'c1', options: [{ id: 'propose', label: '🏡 같이 살자!', icon: '🏡', chance: 0.62, desc: '성공 확률 약 62% · 성공하면 🎉 집들이 파티' }, { id: 'steady', label: '💕 조금 더 친하게 지내기', icon: '💕', chance: 0 }] };
  assert.deepEqual(proposeOptions(propP).map((x) => [x.propose, x.chance]), [[true, 62], [false, null]]);
  assert.equal(chancePct(0.5), 50);
  assert.equal(chancePct(75), 75);
  assert.equal(chancePct(null), null);
  const propHtml = proposeOptionsHtml(propP, chars[0]);
  assert.match(propHtml, /aria-valuenow="62"/);
  assert.match(propHtml, /성공 확률 62%/);
  assert.equal((propHtml.match(/chance-meter/g) ?? []).length, 1);
  assert.match(propHtml, />성공하면 🎉 집들이 파티</);
  // no server label → the theme defaults
  const bare = proposeOptionsHtml({ promptId: 'q', kind: 'propose', options: [{ id: 'propose', chance: 0.5 }, { id: 'steady', chance: 0 }] }, chars[0]);
  assert.match(bare, /「같이 살자!」/);
  assert.match(bare, /조금 더 친해지기/);
  assert.doesNotMatch(bare, /프러포즈|결혼/);
  // dispatcher
  assert.equal(familyOptionsHtml({ kind: 'shop', options: [] }, chars[0]), null);
  assert.ok(familyOptionsHtml(dateP, chars[0]).includes('date-list'));
  // house: trade-in, subscription, lucky value, sold out (capacity 1 owned by someone else), apartment shared
  const room = { characters: [...chars, { id: 'c4', name: '원룸주인', house: { id: 'oneroom', price: 300, value: 300 } }] };
  const houseP = {
    promptId: 'q4',
    kind: 'house',
    charId: 'c1',
    options: [
      { id: 'buy:oneroom', houseId: 'oneroom', price: 300, value: 300, tradeIn: 0, cost: 300, capacity: 1 },
      { id: 'buy:apartment', houseId: 'apartment', price: 840, basePrice: 1200, value: 1200, tradeIn: 210, cost: 630, subscription: true, capacity: null },
      { id: 'buy:jeju_villa', houseId: 'jeju_villa', price: 1500, value: 2500, tradeIn: 0, cost: 1500, lucky: true, capacity: 1, disabled: true, desc: '✨ 골드 매물 · 현금 1,500만원 필요' },
      { id: 'pass', label: '🙅 다음에 살게요', icon: '🙅' },
    ],
  };
  const hl = houseOptions(houseP, { room, meta: META, character: chars[0] });
  assert.equal(hl.listings.length, 3);
  const [one, apt, jeju] = hl.listings;
  assert.equal(one.full, true);
  assert.equal(one.disabled, true);
  assert.deepEqual(one.owners, ['원룸주인']);
  assert.deepEqual([apt.discount, apt.net, apt.tradeIn, apt.full, apt.house.capacity], [360, 630, 210, false, 0]);
  assert.deepEqual(apt.owners, ['지영']);
  assert.equal(jeju.house.lucky, true);
  assert.equal(jeju.disabled, true);
  assert.match(jeju.reason, /1,500만원 필요/);
  const houseHtml = houseOptionsHtml(houseP, chars[0], { meta: META, room, artFor: (k, id) => (id === 'apartment' ? '/a.png' : null) });
  assert.equal((houseHtml.match(/class="ci-opt house-item/g) ?? []).length, 3);
  assert.match(houseHtml, /🎫 청약 당첨/);
  assert.match(houseHtml, /<s>1,200만원<\/s><b>840만원<\/b>/); // the old price struck, the 청약 price next to it
  assert.match(houseHtml, /🔁 지금 집을 팔고 630만원만 내요/);
  assert.match(houseHtml, /이미 팔린 매물이에요/);
  assert.match(houseHtml, /✨ 골드 매물/);
  // only the amount stands in the price pill: the notes below it can wrap, the pill never gets wider than the card
  assert.doesNotMatch(houseHtml, /class="hi-price">(?:(?!<\/span>).)*(지금 집을 팔고|지원권)/s);
  assert.match(houseHtml, /🏠 지영/);
  assert.match(houseHtml, /<img src="\/a.png"/);
  assert.match(houseHtml, /data-choose="pass"/);
});

test('planCutins: Stage 8 anchors, 입학 / 용돈 / 보상판매 chips, schoolMeet involves every pair; tags + fallback texts', () => {
  const events = [
    { type: 'married', charId: 'c1', spouse: partner('pt1'), gifts: [{ fromId: 'c2', amount: 40 }, { fromId: 'c3', amount: 40 }], total: 80, cutin: true },
    { type: 'log', text: '💒 결혼식!' },
    { type: 'moneyChanged', charId: 'c2', delta: -40, reason: 'weddingGift' },
    { type: 'moneyChanged', charId: 'c1', delta: 40, reason: 'weddingGift' },
    { type: 'childGrew', charId: 'c2', childId: 'ch1', kind: 'dol', stage: 'kid', amount: 20, gifts: [] },
    { type: 'childGrew', charId: 'c2', childId: 'ch2', kind: 'school', stage: 'teen', amount: -40 },
    { type: 'moneyChanged', charId: 'c2', delta: -40, reason: 'school' },
    { type: 'houseBought', charId: 'c3', houseId: 'villa', price: 700, tradeIn: 210 },
    { type: 'houseSold', charId: 'c3', houseId: 'oneroom', value: 300, amount: 210 },
    { type: 'allowance', charId: 'c3', childId: 'k9', amount: 30 },
    { type: 'schoolMeet', eraId: 'high', pairs: [{ charId: 'c1', partner: partner('a') }, { charId: 'c3', partner: partner('b') }] },
    { type: 'houseValueChanged', eraId: 'senior', mult: 1.3, changes: [] },
    { type: 'dated', charId: 'c1', gain: 20 },
  ];
  const gs = planCutins(events);
  assert.deepEqual(gs.map((g) => g.anchor.type), ['married', 'childGrew', 'houseBought', 'schoolMeet', 'houseValueChanged', 'dated']);
  assert.equal(gs[0].money.length, 2);
  assert.deepEqual(gs[0].involved, ['c1', 'c2', 'c3']);
  // the dol cut-in carries the 입학 as a chip (school is not an anchor)
  assert.deepEqual(gs[1].family.map((f) => [f.type, f.kind]), [['childGrew', 'school']]);
  assert.deepEqual(gs[2].family.map((f) => f.type), ['houseSold', 'allowance']);
  assert.deepEqual(gs[3].involved, ['c1', 'c3']);
  assert.equal(gs[3].charId, null);
  // tags / fallback text
  const t = (a) => tagLabel(a, {});
  assert.equal(t({ type: 'married' }), '🎉 집들이 파티');
  assert.equal(t({ type: 'proposed', success: true }), '🏡 「같이 살자!」 성공');
  assert.equal(t({ type: 'proposed', success: false }), '💔 「같이 살자!」 실패');
  assert.equal(t({ type: 'met' }), '💘 새 친구');
  assert.equal(t({ type: 'dated' }), '💑 같이 놀기');
  assert.equal(t({ type: 'schoolMeet' }), '🏫 고교 첫 친구');
  assert.equal(t({ type: 'childBorn' }), '🐣 반려동물 입양');
  assert.equal(t({ type: 'childGrew', kind: 'dol' }), '🎂 입양 파티');
  assert.equal(t({ type: 'childGrew', kind: 'school' }), '🎒 펫 훈련 학교');
  assert.equal(t({ type: 'childGrew', kind: 'exam' }), '🏆 펫 경연대회');
  assert.equal(t({ type: 'childGrew', kind: 'job' }), '⭐ 펫 스타 데뷔');
  assert.equal(t({ type: 'houseBought', tradeIn: 100 }), '🏠 집 갈아타기');
  assert.equal(t({ type: 'houseValueChanged', mult: 0.9 }), '📉 집값 하락');
  assert.match(t({ type: 'promptResolved', kind: 'house' }), /부동산$/);
  assert.match(fallbackText({ type: 'houseValueChanged', mult: 1.25 }), /25% 올랐어요/);
  assert.match(fallbackText({ type: 'childBorn' }, '지영'), /지영네 집에 반려동물이 왔어요/);
  assert.match(fallbackText({ type: 'married' }, '지영'), /집들이 파티/);
});

test('classifyGroup: 결혼 / 출산 / 고교 만남 / 시세 are big, a date is minor, my family events are full', () => {
  const g = (anchor, extra = {}) => ({ anchor, charId: anchor.charId ?? null, texts: [], money: [], delta: 0, involved: [anchor.charId].filter(Boolean), mc: null, studio: null, mcEvents: [], ...extra });
  const mine = new Set(['c1']);
  for (const type of ['married', 'childBorn', 'schoolMeet', 'houseValueChanged']) {
    assert.equal(isBigGroup(g({ type, charId: 'c2' })), true, type);
    assert.equal(classifyGroup(g({ type, charId: 'c2' }), { mine, mode: 'compact' }), 'full', type);
  }
  assert.equal(isBigGroup(g({ type: 'dated', charId: 'c2', lineTag: 'marriage_talk' })), false);
  assert.equal(classifyGroup(g({ type: 'dated', charId: 'c2' }), { mine, mode: 'compact' }), 'banner');
  assert.equal(classifyGroup(g({ type: 'dated', charId: 'c1' }), { mine, mode: 'compact' }), 'full');
  assert.equal(classifyGroup(g({ type: 'houseBought', charId: 'c2' }), { mine, mode: 'compact' }), 'banner');
  assert.equal(classifyGroup(g({ type: 'met', charId: 'c2' }), { mine, mode: 'off' }), 'skip');
  // a 고교 첫 만남 with my character in it counts as mine
  assert.equal(classifyGroup(g({ type: 'schoolMeet', pairs: [{ charId: 'c1' }] }), { mine, mode: 'off' }), 'full');
  // my prompt pre-empts: banner
  assert.equal(classifyGroup(g({ type: 'married', charId: 'c2' }), { mine, mode: 'compact', promptForMe: true }), 'banner');
  // merge: proposal + wedding of another character → one cut-in led by the wedding
  const merged = mergeGroups([g({ type: 'proposed', charId: 'c2', success: true }), g({ type: 'married', charId: 'c2' }, { family: [{ type: 'allowance' }] })], { mine });
  assert.equal(merged.length, 1);
  assert.equal(merged[0].anchor.type, 'married');
  assert.equal(merged[0].family.length, 1);
});

test('panel helpers: family icons / summary / 3D tag badge, detail rows (❤️ bar, spouse, kids, house), CPU badge', () => {
  assert.equal(familyIcons(chars[0]), '💕');
  assert.equal(familyIcons(chars[1]), '💞 🐢🌟🐠');
  assert.equal(familyIcons(chars[2]), '');
  assert.equal(familySummary(chars[1], META), '💞 단짝 친구pt2(★3) · 반려동물 2마리 (🌟 1)');
  assert.equal(familySummary(chars[0], META), '💕 단짝 후보 친구pt1', 'never an icon without a text');
  assert.equal(familyTagBadge(chars[1]), '💞🐾2🏠');
  assert.equal(familyTagBadge(chars[2]), '');
  const f = familyOf(chars[0], META);
  assert.equal(f.partner.name, '친구pt1');
  assert.equal(f.affection.pct, 60);
  const d0 = familyDetailHtml(chars[0], { meta: META });
  assert.match(d0, /단짝 후보/);
  assert.match(d0, /aria-label="친밀도"/);
  assert.match(d0, /aria-valuenow="30"/);
  assert.match(d0, /❤️ 친밀도 30\/50/);
  const d1 = familyDetailHtml(chars[1], { meta: META, room: { housingMarket: { eraId: 'senior', mult: 1.25 } } });
  assert.match(d1, />단짝</);
  assert.match(d1, /🏠 단짝 생활비 100만원/);
  assert.match(d1, /🦊 여우/);
  assert.match(d1, />반려동물</);
  assert.match(d1, /🌟 천재 펫/);
  assert.match(d1, /🐢 꼬마/);
  assert.match(d1, /🐠 새끼/);
  assert.match(d1, /집값 1,500만원 \(산 값보다 \+300만원\)/);
  assert.match(d1, /이사 1번/);
  assert.match(d1, /📈 이번 시대에 집값이 25% 올랐어요/);
  assert.ok(!/fh-stars/.test(d1), 'no ★ without a remodel');
  assert.match(familyDetailHtml({ ...chars[1], house: { ...chars[1].house, remodels: 2 } }, { meta: META }), /리모델링 2번[^>]*>★★</);
  assert.equal(familyDetailHtml(chars[2], { meta: META }), '');
  assert.equal(isCpu({ cpu: true }), true);
  assert.equal(isCpu({ ownerId: 'cpu' }), true);
  assert.equal(isCpu({ ownerId: 'p1' }), false);
  assert.match(cpuBadgeHtml({ cpu: true }), /🤖 CPU/);
  assert.equal(ownerHtml({ ownerId: 'cpu', ownerName: 'CPU' }).match(/CPU/g).length, 1); // only the badge, no "CPU 🤖 CPU"
  assert.match(ownerHtml({ ownerId: 'cpu', ownerName: 'CPU' }), /^<span class="cpu-badge"/);
  assert.equal(ownerHtml({ ownerId: 'p1', ownerName: '<철수>' }), '&lt;철수&gt;');
  assert.equal(cpuBadgeHtml({ ownerId: 'p2' }), '');
});
