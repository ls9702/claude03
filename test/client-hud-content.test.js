// HUD, sheets, lobby and result for the 원작 비교 additions: pure parts (reasons, payday slip, award plan, status facts, pace, 리모델링 이용권,
// award order of the show, where small texts may stand).
import test from 'node:test';
import assert from 'node:assert/strict';
import { MONEY_REASONS, STAT_REASONS, moneyFloat, moneyReason, statFloat } from '../public/js/shared/reasons.js';
import { paydaySlips } from '../public/js/shared/paydaySlip.js';
import { announcedAwards, awardPlanView, plannedAward } from '../public/js/shared/awardPlan.js';
import { CONTENT_STEPS, contentFeedback, contentPops } from '../public/js/shared/contentNotes.js';
import { awardPageHtml, homePawsHtml, statusFactsHtml, treasureRowsHtml } from '../public/js/ui/statusFacts.js';
import { houseOf, petHome, voucherInfo } from '../public/js/shared/family.js';
import { lengthEstimate, paceBadge, paceOf, pacePlan } from '../public/js/shared/pace.js';
import { cardEffectText, cardInfo, cardPlayability, ticketRefusal } from '../public/js/shared/cards.js';
import { appraisalRows, awardCards, awardGroups, awardLine, awardShowOrder, winnersText } from '../public/js/shared/result.js';
import { floatStarts, freeSpot, stampSpot, stripSpot } from '../public/js/ui/hudSpace.js';
import { waitListHtml } from '../public/js/ui/waitList.js';
import { modeSummary } from '../public/js/ui/lobbyText.js';
import { worldMeta } from '../public/js/shared/world.js';
import { STAT_INFO } from '../public/js/shared/growth.js';
import { ANIMATED_EVENTS } from '../public/js/scene/animator.js';
import { getWorldOverlays, loadData } from '../server/data/index.js';

const real = { jobs: loadData('jobs'), cards: loadData('cards'), items: loadData('items'), treasures: loadData('treasures'), awards: loadData('awards'), titles: loadData('titles'), houses: loadData('houses'), partners: loadData('partners'), pets: loadData('pets'), npcs: loadData('npcs'), roster: loadData('roster'), props: loadData('props'), eras: loadData('eras'), board: loadData('board'), balance: loadData('balance'), paces: { quick: loadData('balance').paces?.quick ?? loadData('eras').paces?.quick }, worldOverlays: getWorldOverlays() };
const META = { real, chiikawa: worldMeta(real, 'chiikawa') };
const won = (n) => `${n}만원`;

test('reasons: every new money / stat reason has an icon and a short Korean label, unknown ones stay readable', () => {
  for (const id of ['overBonus', 'passFirst', 'houseEvent', 'remodel', 'treasureWish', 'friendEvent', 'duel', 'cheer']) {
    const r = MONEY_REASONS[id];
    assert.ok(r?.icon && /[가-힣]/.test(r.label) && r.label.length <= 9 && r.show, id);
  }
  for (const id of ['souvenir', 'houseEvent', 'friendEvent', 'duel']) assert.ok(STAT_REASONS[id]?.icon && STAT_REASONS[id].label, id);
  assert.equal(moneyFloat({ reason: 'overBonus', delta: 18 }, { won }), '🎁 남은 칸 보너스 +18만원');
  assert.equal(moneyFloat({ reason: 'overBonus', delta: 18 }, { won, short: true }), '🎁 +18만원');
  assert.equal(moneyFloat({ reason: 'salary', delta: 40 }, { won }), '+40만원'); // the payday says it
  assert.equal(moneyFloat({ reason: 'whatever', delta: -5 }, { won }), '-5만원');
  assert.match(statFloat({ stat: 'charm', delta: 1, reason: 'souvenir' }, STAT_INFO.charm), /기념품 .*매력 \+1/);
  assert.doesNotMatch(statFloat({ stat: 'charm', delta: 1, reason: 'souvenir' }, STAT_INFO.charm, { short: true }), /기념품/);
  assert.notEqual(moneyReason('salary', { meta: META.chiikawa }).label, moneyReason('salary', { meta: META.real }).label);
});

test('payday slip: 월급 + 남은 칸 보너스 + 집 사건 of one payday are one strip, a neighbour floats on its own', () => {
  const ev = [
    { type: 'moved', charId: 'c1' },
    { type: 'landed', charId: 'c1', tileType: 'salary' },
    { type: 'salary', charId: 'c1', amount: 40 },
    { type: 'moneyChanged', charId: 'c1', reason: 'salary', delta: 40 },
    { type: 'paydayOver', charId: 'c1', left: 6, amount: 18 },
    { type: 'moneyChanged', charId: 'c1', reason: 'overBonus', delta: 18 },
    { type: 'houseEvent', charId: 'c1', text: '수도관이 터졌다', good: false, amount: -10, stats: [] },
    { type: 'moneyChanged', charId: 'c1', reason: 'houseEvent', delta: -10 },
    { type: 'moneyChanged', charId: 'c2', reason: 'gift', delta: 5 },
    { type: 'turnStarted', charId: 'c2' },
    { type: 'moneyChanged', charId: 'c2', reason: 'salary', delta: 1 },
  ];
  const slips = paydaySlips(ev);
  assert.equal(slips.length, 1);
  const [s] = slips;
  assert.deepEqual(s.rows.map((r) => [r.label, r.amount]), [['월급', 40], ['남은 6칸 →', 18]]);
  assert.equal(s.total, 48);
  assert.equal(s.house.good, false);
  assert.equal(s.covered.size, 6);
  assert.ok(![...s.covered].some((e) => e.charId === 'c2'));
  assert.deepEqual(paydaySlips([{ type: 'moneyChanged', charId: 'c1', reason: 'tile', delta: 3 }]), []);
});

test('award plan: fixed and announced awards with hints, the secret ones only as a number — in both worlds', () => {
  for (const meta of Object.values(META)) {
    const ids = meta.awards.awards.map((a) => a.id);
    const room = { config: { mode: 'lifetime' }, board: { eras: [{ id: 'young', name: '청년' }] }, awardPlan: { fixed: ids.slice(0, 2), announced: [ids[2]], secretCount: 3 } };
    const v = awardPlanView(room, meta);
    assert.deepEqual([v.fixed.length, v.announced.length, v.secret, v.when], [2, 1, 3, null]);
    for (const a of [...v.fixed, ...v.announced]) assert.ok(a.name && a.hint && a.bonus > 0);
    const html = awardPageHtml(v, { won });
    assert.match(html, /비밀 상 3개/);
    assert.ok(html.includes(meta.awards.awards[0].name));
    for (const id of ids.slice(3)) assert.ok(!html.includes(`>${meta.awards.awards.find((a) => a.id === id).name}<`), 'a secret award is never named');
    assert.ok(awardPlanView({ ...room, awardPlan: { ...room.awardPlan, announced: [] } }, meta).when, 'says when the hints come');
  }
  assert.equal(awardPlanView({}, META.real), null);
  assert.equal(plannedAward('no_such', META.real), null);
  assert.deepEqual(announcedAwards({ awards: [{ id: 'a', name: '상', hint: '힌트' }] }).map((a) => a.hint), ['힌트']);
  assert.match(awardPageHtml({ fixed: [{ icon: '🏅', name: '<b>', hint: 'x', bonus: 5 }], announced: [], secret: 0 }), /&lt;b&gt;/);
});

test('small texts of the new events: floats on the right character, a toast, glyphs for the 3D board', () => {
  const characters = [{ id: 'c1', name: '치이카와', isMe: true }, { id: 'c2', name: '우사기' }];
  const f = (e) => contentFeedback(e, { characters, meta: META.chiikawa, won });
  assert.match(f({ type: 'passFirst', charId: 'c1', amount: 30 }).toast, /치이카와.*1등 도착.*30만원/);
  assert.match(f({ type: 'movingVoucher', charId: 'c2', action: 'gained' }).toast, /이사 지원권/);
  assert.equal(f({ type: 'houseEvent', charId: 'c1', good: false, text: '물이 샌다' }).floats[0].kind, 'minus');
  const duel = f({ type: 'duelResult', charId: 'c1', targetId: 'c2', winnerId: 'c2', loserId: 'c1', game: 'rps', prize: 20 });
  assert.equal(duel.floats.length, 2);
  assert.equal(f({ type: 'moneyChanged', charId: 'c1', delta: 3 }), null);
  for (const t of CONTENT_STEPS) assert.ok(ANIMATED_EVENTS.has?.(t) ?? ANIMATED_EVENTS.includes(t), t);
  assert.equal(contentPops({ type: 'duelResult', charId: 'c1', targetId: 'c2', winnerId: 'c2' })[0].charId, 'c2');
  assert.deepEqual(contentPops({ type: 'log' }), []);
});

test('status sheet: 감정가 range, ✍️ souvenir, 소원으로 받음, ★ of a remodeled house, paws and the 이사 지원권', () => {
  for (const meta of Object.values(META)) {
    const def = meta.treasures.treasures.find((t) => t.fakeChance > 0);
    const c = {
      id: 'c1', name: '<i>치이</i>', money: 100, debt: 0, stats: { int: 2, str: 2, charm: 2, luck: 2 },
      treasures: [{ uid: 'tr1', id: def.id }, { uid: 'tr2', id: def.id, moved: true }, { uid: 'tr3', id: 'souvenir', name: '우사기의 사인', icon: '✍️', about: 'c2' }],
      house: { id: 'villa', price: 700, value: 900, boughtTurn: 3, remodels: 2 }, children: [{ id: 'ch1', name: '토토', species: 'turtle', trait: 'int', talent: 'normal', stage: 'kid', avatar: { pet: 'turtle' } }],
      movingVoucher: { discount: 0.2, max: 200 }, cards: [], items: [],
    };
    const room = { characters: [c, { id: 'c2', name: '우사기' }], board: { eras: [] } };
    const rows = treasureRowsHtml(c, { meta, room, won });
    assert.match(rows, /우사기의 사인/);
    assert.match(rows, /소원으로 받음/);
    assert.match(rows, /tr-range/);
    assert.match(treasureRowsHtml({ ...c, treasures: [c.treasures[0]] }, { meta, room: { ...room, result: { treasures: [{ charId: 'c1', uid: 'tr1', value: 0, fake: true }] } }, won }), /가짜!/);
    const home = petHome(c, meta);
    assert.equal(home.pets, 1);
    assert.equal(home.free, home.slots - 1);
    assert.equal((homePawsHtml(home).match(/class="paw on"/g) ?? []).length, 1);
    assert.equal((homePawsHtml(home).match(/class="paw/g) ?? []).length, home.slots);
    assert.equal(houseOf(c, meta).remodels, 2);
    const html = statusFactsHtml(c, { meta, room, rank: { rank: 1, total: 1000 }, won });
    assert.match(html, /다음 집값 20% 할인/);
    assert.match(html, /★/);
    assert.doesNotMatch(html, /<i>치이/);
  }
  assert.deepEqual(voucherInfo({ movingVoucher: { discount: 0.15, max: 100 } }), { pct: 15, max: 100 });
  assert.equal(voucherInfo({}), null);
  assert.equal(treasureRowsHtml({ treasures: [] }), '');
});

test('⚡ 빠른 인생: badge only when quick, the preset fills the form, the estimate follows the turns', () => {
  assert.equal(paceOf({ config: { pace: 'quick' } }), 'quick');
  assert.equal(paceOf({ config: {} }), 'normal');
  assert.equal(paceBadge({ config: {} }, META.real), null);
  assert.equal(paceBadge({ config: { pace: 'quick' } }, { paces: { quick: { name: '빠른 인생', icon: '⚡' } } }), '⚡ 빠른 인생');
  const meta = { eras: { eras: [{ id: 'young', defaultTurns: 15 }] }, paces: { quick: { eraTurns: { young: 8 }, finalLength: 25 } } };
  assert.equal(pacePlan('quick', meta).turnsOf('young'), 8);
  assert.equal(pacePlan('quick', meta).finalLength, 25);
  assert.equal(pacePlan('normal', meta).turnsOf('young'), 15);
  const slow = lengthEstimate({ turns: 42, raceTiles: 40 });
  const quick = lengthEstimate({ turns: 23, raceTiles: 25 });
  assert.ok(quick.minutes(4) < slow.minutes(4) * 0.65);
  assert.ok(slow.long && !quick.long);
  assert.equal(slow.minutes(8), lengthEstimate({ turns: 42, raceTiles: 40 }).minutes(8));
  const room = { config: { mode: 'lifetime', eraTurns: {}, startingMoney: 1000, pace: 'quick' } };
  assert.equal(modeSummary(room, META.real).badge, '⚡ 빠른 인생');
  assert.ok(!modeSummary({ config: { ...room.config, pace: 'normal' } }, META.real).badge);
});

test('리모델링 이용권: red card, plays without a target, the three refusals of the server', () => {
  for (const meta of Object.values(META)) {
    const info = cardInfo('remodel_ticket', meta);
    assert.equal(info.color, 'red');
    assert.match(cardEffectText(info).label ?? cardEffectText(info).title ?? JSON.stringify(cardEffectText(info)), /공사/);
    const c = { id: 'c1', isMe: true, money: 2000, cards: [{ uid: 'k1', id: 'remodel_ticket' }], house: { id: 'villa', value: 700, remodels: 0 } };
    const room = { status: 'playing', characters: [c], turn: { order: ['c1'], currentIndex: 0, phase: 'awaitSpin', pending: null } };
    const play = (over) => cardPlayability({ ...room, characters: [{ ...c, ...over }] }, { ...c, ...over }, c.cards[0], { meta });
    assert.deepEqual([play({}).playable, play({}).needsTarget], [true, false]);
    assert.match(play({ house: null }).reason, /리모델링할 집이 없어요/);
    assert.match(play({ house: { ...c.house, remodels: meta.houses.remodel?.max ?? 2 } }).reason, /더 고칠 곳이 없어요/);
    assert.match(play({ money: 0 }).reason, /공사비가 부족해요/);
  }
  assert.equal(ticketRefusal({ house: { id: 'villa', value: 700 }, money: 900 }), null); // no data: the server decides
});

test('result: known awards first, the 비밀 상 last and never in one group with them; souvenirs keep their own name', () => {
  const card = (id, kind, bonus, n = 1) => ({ id, name: id, icon: '🏅', kind, bonus, winners: Array.from({ length: n }, (_, i) => ({ charId: `c${i}`, name: `이름${i}` })) });
  const order = awardShowOrder([card('s2', 'secret', 60), card('f1', 'fixed', 100), card('a1', 'announced', 50), card('s1', 'secret', 30), card('f2', 'fixed', 40)]);
  assert.deepEqual(order.map((a) => a.id), ['f2', 'f1', 'a1', 's1', 's2']);
  for (const g of awardGroups(order)) assert.equal(new Set(g.map((a) => a.kind === 'secret')).size, 1);
  assert.deepEqual(awardGroups(order).at(-1).map((a) => a.id), ['s2']);
  assert.match(awardLine([card('a', 'secret', 1), card('b', 'secret', 2)], 1).line, /비밀 상/);
  assert.equal(winnersText(card('x', 'fixed', 1, 4), 4), '모두!');
  assert.equal(winnersText(card('x', 'fixed', 1, 3), 8), '이름0 외 2명');
  assert.equal(winnersText({ winners: [{ name: '가나다라마바사아자차카타' }, { name: '나' }, { name: '다' }] }, 8), '가나다라마바사… 외 2명');
  assert.equal(winnersText({ winners: [{ name: '가나다라마바사아자차카타' }, { name: '로봇철수의기나긴이름이다' }] }, 8), '가나다라마바… · 로봇철수의기…');
  const meta = META.chiikawa;
  const id = meta.awards.awards[0].id;
  const result = { ranking: [{ rank: 1, charId: 'c1', name: '치이카와', total: 10 }], awards: [{ id, name: '상', icon: '🏅', charIds: ['c1'], bonus: 10, kind: 'secret' }], treasures: [{ charId: 'c1', uid: 'tr1', treasureId: 'souvenir', name: '우사기의 사인', icon: '✍️', about: 'c2', value: 30, fake: false }] };
  assert.equal(awardCards(result, [], { meta })[0].kind, 'secret');
  const [row] = appraisalRows(result, [], { meta });
  assert.equal(row.info.name, '우사기의 사인');
  assert.ok(row.souvenir);
});

test('small texts find a free place: gains, toasts', () => {
  const size = { w: 60, h: 20 };
  assert.deepEqual(freeSpot(size, [{ x: 0, y: 0 }], [{ x: 0, y: 0, w: 100, h: 30 }]), { x: 0, y: 35, clear: true });
  assert.equal(freeSpot(size, [{ x: 0, y: 0, max: 10 }], [{ x: 0, y: 0, w: 100, h: 30 }]).clear, false);
  const [port] = floatStarts({ mode: 'port', size, row: { x: 100, y: 80, w: 40, h: 50 }, pins: { x: 0, y: 80, w: 390, h: 60 }, view: { w: 390, h: 844 } });
  assert.deepEqual([port.x, port.y], [90, 146]);
  assert.deepEqual(floatStarts({ mode: 'wide', size, row: { x: 0, y: 0, w: 9, h: 9 }, view: { w: 1280, h: 720 } }), []); // the row itself says it
  // the toast: between commands and keys at the bottom, else above what stands there
  const measure = (max) => (max >= 300 ? { w: 300, h: 40 } : { w: max, h: 60 });
  const view = { w: 1280, h: 720 };
  const free = stripSpot({ measure, view, obstacles: [{ x: 14, y: 400, w: 260, h: 300 }, { x: 800, y: 660, w: 460, h: 46 }] });
  assert.ok(free.x > 274 && free.x + free.w < 800 && free.y + free.h === 706);
  const above = stripSpot({ measure, view: { w: 390, h: 844 }, obstacles: [{ x: 8, y: 780, w: 374, h: 50 }] });
  assert.ok(above.y + above.h <= 772);
  assert.equal(stripSpot({ measure, view, obstacles: [{ x: 0, y: 0, w: 1280, h: 720 }] }), null);
});

test('waiting card: a face per character with ✓ for who has answered, VS for a duel, nothing for a single choice', () => {
  const chars = ['c1', 'c2', 'c3'].map((id, i) => ({ id, name: `<${i}>`, avatar: { character: 'chiikawa', props: {} } }));
  const html = waitListHtml({ kind: 'friendAll', forCharacterIds: ['c1', 'c2', 'c3'], answered: ['c2'] }, chars);
  assert.equal((html.match(/class="wl-f/g) ?? []).length, 3);
  assert.equal((html.match(/wl-f done/g) ?? []).length, 1);
  assert.match(html, /1\/3명/);
  assert.doesNotMatch(html, /<1>/);
  assert.match(waitListHtml({ kind: 'duel', forCharacterIds: ['c1', 'c2'], answered: [] }, chars), /VS/);
  assert.equal(waitListHtml({ kind: 'meet', forCharacterIds: ['c1'], answered: [] }, chars), '');
});

test('stampSpot: a floating stamp takes the lowest free place, none = no stamp', () => {
  const view = { w: 390, h: 800 };
  const size = { w: 100, h: 80 };
  const keys = { x: 0, y: 700, w: 390, h: 100 };
  const card = { x: 0, y: 560, w: 250, h: 120 };
  for (const r of [0, 0.3, 0.6, 0.99]) {
    const at = stampSpot(size, [keys, card], view, { rnd: () => r });
    for (const o of [keys, card]) assert.ok(at.x >= o.x + o.w || at.x + size.w <= o.x || at.y + size.h <= o.y || at.y >= o.y + o.h);
    assert.ok(at.x >= 0 && at.x + size.w <= view.w && at.y > 400);
  }
  assert.equal(stampSpot(size, [{ x: 0, y: 0, w: 390, h: 800 }], view), null);
});
