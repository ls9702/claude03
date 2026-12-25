// Regression tests of the review of the content additions: houses (a house to pay for, money back, neighbours, texts),
// wishes without the offering, the returned 리모델링 이용권, lines without raw placeholders, award counters, kids awards,
// the ladder of the little ones, tile names in texts, particles after symbols.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gameData, getWorldOverlays } from '../server/data/index.js';
import { applyAction, startGame } from '../server/game/engine.js';
import { computeAwards, plannedDef } from '../server/game/awards.js';
import { payOverBonus } from '../server/game/flow.js';
import { createTx } from '../server/game/effects.js';
import { josa, particle } from '../server/game/korean.js';
import { EVENT_KINDS } from '../server/game/hooks.js';
import { trackRecords } from '../server/game/highlights.js';
import { buyHouse, houseListings, runHouseEvent } from '../server/game/houses.js';
import { addCharacter, joinRoom } from '../server/game/lobby.js';
import { effectsFor } from '../server/game/news.js';
import { enterPassTile } from '../server/game/passTile.js';
import { decorateEvents, pickLine, pickMcLines } from '../server/game/presentation.js';
import { openPrompt, resolvePrompt } from '../server/game/prompts.js';
import { createRng } from '../server/game/rng.js';
import { resolveTile } from '../server/game/spaces.js';
import { dataForWorld, roomData } from '../server/game/world.js';
import { makeRoom, toEra } from './helpers.js';

const real = gameData();
const cw = dataForWorld('chiikawa');
const houseOf = (id) => real.houses.houses.find((h) => h.id === id);

function started({ world = 'real', mode = 'lifetime', n = 4, era = 'young', seed = 5 } = {}) {
  let room = makeRoom({ seed });
  room.config = { ...room.config, world, mode };
  for (const s of ['A', 'B']) room = joinRoom(room, s, `${s}님`, 0).room;
  for (let i = 0; i < n; i++) room = addCharacter(room, i % 2 ? 'B' : 'A', { name: ['민수', '철수', '지영', '영희'][i], avatar: {} }, 0).room;
  const r = startGame(room, { now: 0 });
  assert.equal(r.ok, true, r.error);
  room = structuredClone(r.room);
  toEra(room, room.board.eras.findIndex((e) => e.id === era));
  for (const c of room.characters) Object.assign(c, { money: 500, debt: 0, cards: [], items: [], careerDone: true, schoolMet: true, club: c.club ?? 'x', military: { status: 'done', turnsLeft: 0 }, job: { id: world === 'real' ? 'teacher' : 'cafe', rank: 1, exp: 0, injured: 0 } });
  room.turn.pending = null;
  return room;
}
function box(opts = {}, { nexts = [], ints = [] } = {}) {
  const room = started(opts);
  const rng = opts.stream ? createRng(opts.stream) : { next: () => (nexts.length ? nexts.shift() : 0.99), int: (a) => (ints.length ? ints.shift() : a), pick: (l) => l[0], weighted: (l) => l[0], get state() { return 7; } };
  const tx = createTx(room, { rng, now: 0, data: roomData(room) });
  return { room, tx, c: room.characters[0], cs: room.characters };
}
const of = (list, type) => list.filter((e) => e.type === type);
const answer = (b, id) => {
  const p = b.room.turn.pending;
  p.answers[b.c.id] = id;
  const from = b.tx.events.length;
  resolvePrompt(b.tx);
  return b.tx.events.slice(from);
};

test('houses: the 제주 별장 of a lucky roll never takes the place of the only house the character can pay', () => {
  let lucky = 0;
  for (let seed = 1; seed <= 400; seed++) {
    const b = box({ stream: seed });
    b.c.money = 310; // only the 원룸
    b.c.stats.luck = 10;
    const list = houseListings(b.tx, b.c, { route: 'money' });
    if (list.some((l) => l.lucky)) lucky++;
    assert.ok(list.some((l) => l.price <= 310), `seed ${seed}: ${list.map((l) => l.houseId)}`);
  }
  assert.ok(lucky > 10, `${lucky} lucky rolls`);
});

test('houses: moving to a cheaper house pays the rest of the trade-in out (nothing vanishes)', () => {
  const b = box();
  b.c.house = { id: 'penthouse', price: 3000, value: 3000, boughtTurn: 1, remodels: 0 };
  const tradeIn = Math.round(3000 * real.houses.tradeIn);
  const one = houseOf('oneroom');
  buyHouse(b.tx, b.c, { houseId: 'oneroom', price: one.price, basePrice: one.price, value: one.value });
  const e = of(b.tx.events, 'houseBought')[0];
  assert.deepEqual([e.tradeIn, e.refund], [tradeIn, tradeIn - one.price]);
  assert.equal(b.c.money, 500 + tradeIn - one.price);
  assert.ok(b.tx.logs.some((l) => l.text.includes(`새 집을 사고 +`)));
});

test('houses: a payday event names the amounts really paid; neighbours who reached the goal are not asked', () => {
  const b = box({ n: 4 });
  const [a, x, y, z] = b.cs;
  for (const o of b.cs) o.house = { id: 'apartment', price: 1200, value: 1200, boughtTurn: 1, remodels: 0 };
  z.finished = true;
  const ev = Object.values(real.houses.payday.events).flat().find((e) => e.neighbours);
  const e = runHouseEvent(b.tx, a, ev);
  assert.deepEqual(e.others.map((o) => o.charId), [x.id, y.id]);
  const paid = of(b.tx.events, 'moneyChanged').filter((m) => m.charId !== a.id);
  assert.deepEqual(paid.map((m) => m.delta), e.others.map((o) => o.amount));
  assert.match(b.tx.logs.at(-1).text, new RegExp(`이웃에게 \\+${e.others[0].amount}만원`));
});

test('particles skip symbols after a word: 「단짝운◎」을, not 를', () => {
  assert.equal(josa('단짝운◎', '을/를'), '단짝운◎을');
  assert.equal(particle('인기 폭발◎', '을/를'), '을');
  assert.equal(particle('사과!', '이/가'), '가');
  assert.equal(particle('서울★', '으로/로'), '로');
  assert.equal(particle('◎', '이/가'), particle('', '이/가'));
});

test('a name with $ signs is printed as it is', () => {
  const b = box();
  b.c.name = "$&$'$1";
  assert.ok(payOverBonus(b.tx, b.c, 3) > 0);
  assert.ok(b.tx.logs[0].text.includes(`${b.c.name}: 남은 3칸`), b.tx.logs[0].text);
});

test('no free wish: the offering is checked again when the answer resolves (찬스 광장, 산사, menus of older saves)', () => {
  // the wish menu of both places
  for (const source of ['pass', 'temple']) {
    const b = box({}, { nexts: [0, 0, 0] });
    if (source === 'pass') {
      assert.ok(enterPassTile(b.tx, b.c, null) !== false);
      answer(b, 'wish');
    } else {
      openPrompt(b.tx, 'temple', b.c, {});
      answer(b, 'wish');
    }
    const p = b.room.turn.pending;
    if (source === 'temple' && !p) continue; // 산사 without a wishable treasure wishes directly (below)
    assert.equal(p.kind, 'wishPick');
    b.c.money = 0; // gave everything away meanwhile
    const luck = b.c.stats.luck;
    const ev = answer(b, 'money');
    assert.equal(of(ev, 'promptResolved')[0].result, 'back');
    assert.deepEqual([b.c.money, b.c.wishes ?? 0, b.c.stats.luck], [0, 0, luck], source);
    assert.ok(b.tx.logs.some((l) => l.text.includes('시주할 돈이 모자라서')));
  }
  // 산사, direct
  const t = box({}, { nexts: [0, 0] });
  openPrompt(t.tx, 'temple', t.c, {});
  t.c.money = 0;
  answer(t, 'wish');
  assert.deepEqual([t.c.money, t.c.wishes ?? 0], [0, 0]);
  // an open 찬스 광장 prompt of an older save
  for (const id of ['wish', 'wishAll']) {
    const o = box({}, { nexts: [0, 0] });
    o.c.money = 3;
    o.room.turn.pending = {
      promptId: 'p1', kind: 'passTile', charId: o.c.id, title: '', text: '', forCharacterIds: [o.c.id], defaultOptionId: 'pass', simultaneous: false, answers: {}, deadlineAt: null,
      options: [{ id, label: '' }, { id: 'pass', label: '' }], context: { offering: 10, wishMoney: 25, allOffering: 10, gift: 5, buff: null, offers: [], candidate: null },
    };
    const before = o.cs.map((x) => x.money);
    assert.equal(of(answer(o, id), 'promptResolved')[0].result, 'passed');
    assert.deepEqual(o.cs.map((x) => x.money), before, id);
  }
});

test('리모델링 이용권: 「그냥 두기」 or a timeout gives the same card back, once a turn; only a finished work counts as a card played', () => {
  for (const how of ['choose', 'timeout']) {
    const room = started();
    const cur = room.characters.find((c) => c.id === room.turn.order[room.turn.currentIndex]);
    Object.assign(cur, { house: { id: 'villa', price: 700, value: 700, boughtTurn: 1, remodels: 0 }, cards: [{ uid: 'k77', id: 'remodel_ticket' }] });
    Object.assign(room.turn, { phase: 'awaitSpin', spun: false, cardUsed: false });
    const used = cur.record.cardsUsed ?? 0;
    let r = applyAction(room, { type: 'useCard', characterId: cur.id, cardUid: 'k77' }, { now: 1 });
    const p = r.room.turn.pending;
    assert.equal(p.kind, 'remodel');
    r = applyAction(r.room, how === 'choose' ? { type: 'choose', characterId: cur.id, promptId: p.promptId, optionId: 'leave' } : { type: 'timeout', force: true }, { now: 2 });
    const c = r.room.characters.find((x) => x.id === cur.id);
    assert.deepEqual(c.cards, [{ uid: 'k77', id: 'remodel_ticket' }], how);
    assert.equal(of(r.events, 'cardGained')[0].source, 'returned');
    assert.equal(c.record.cardsUsed ?? 0, used, '카드왕 cannot be farmed');
    assert.throws(() => applyAction(r.room, { type: 'useCard', characterId: cur.id, cardUid: 'k77' }, { now: 3 }), (e) => e.status === 409);
  }
  const b = box();
  trackRecords(b.room, [{ type: 'cardUsed', charId: b.c.id, cardId: 'remodel_ticket' }, { type: 'remodelResult', charId: b.c.id, ticket: true }]);
  assert.equal(b.c.record.cardsUsed, 1);
});

test('lines: a placeholder nobody can fill is never shown while the pool has another line', () => {
  const lines = { tags: { t: ['{amount} 벌었다', '신난다', '좋다 {name}'] }, mc: { k: { hoya: ['{amount}이다 멍!', '좋다 멍!'], bomi: ['좋네요.'], duo: [[{ s: 'hoya', t: '{amount} 멍!' }], [{ s: 'hoya', t: '와 멍!' }]] } } };
  const mc = { situations: { k: { lead: 'hoya', vars: ['amount'] } } };
  const history = [];
  for (let seed = 1; seed <= 40; seed++) {
    assert.doesNotMatch(pickLine(lines, 't', seed, { name: '가' }, history), /\{/);
    for (const duo of [true, false]) for (const l of pickMcLines({ lines, mc }, 'k', createRng(seed), { duo, speaker: 'hoya', vars: { amount: '' } })) assert.doesNotMatch(l.line, /\{|^이다|^ /);
  }
  assert.match(pickLine({ tags: { t: ['{amount}'] } }, 't', 1, {}, []), /./, 'nothing else: the pool as it is');
  // the real case: a 쿠지 draw whose best prize is a card
  for (let i = 0; i < 40; i++) {
    const room = started({ world: 'chiikawa' });
    room.rngState = i;
    const evs = [{ type: 'lottoDraw', eraId: 'young', kuji: true, entries: [{ charId: room.characters[0].id, rank: 3, prize: { name: '카드', cardId: 'taxi' } }] }];
    decorateEvents(evs, { room, data: roomData(room), seed: i });
    assert.doesNotMatch(JSON.stringify(evs), /\{(amount|name)\}/);
  }
});

test('award counters: a treasure wish at the temple is a trip, a blocked card was played, 1만원 presents do not count', () => {
  const b = box();
  const [a, x] = b.cs;
  const base = structuredClone(a.record);
  trackRecords(b.room, [
    { type: 'treasureWish', charId: a.id, targetId: x.id, source: 'temple' },
    { type: 'treasureWish', charId: a.id, targetId: x.id, source: 'pass' },
    { type: 'cardBlocked', charId: a.id, targetId: x.id, cardId: 'noise' },
    { type: 'gift', charId: a.id, fromId: a.id, toId: x.id, money: 9, family: false },
  ]);
  assert.deepEqual([a.record.trips - base.trips, a.record.submaps.temple - (base.submaps.temple ?? 0), a.record.cardsUsed - base.cardsUsed, a.record.gifts - base.gifts], [1, 1, 1, 0]);
  trackRecords(b.room, [{ type: 'gift', charId: a.id, fromId: a.id, toId: x.id, cardId: 'taxi', family: false }]);
  assert.equal(a.record.gifts - base.gifts, 1);
});

test('kids mode: awards of a short childhood have their own minimum and text; a lucky or ramen award is never promised', () => {
  for (const data of [real, cw]) {
    const pool = data.awards.awards.filter((d) => d.modes?.includes('kids'));
    assert.ok(!pool.some((d) => ['lucky', 'ramen_king'].includes(d.id)));
    for (const d of pool) {
      const k = plannedDef(data, d.id, 'kids');
      assert.ok(k.min <= d.min && !('modes' in k && k.desc === undefined), d.id);
      const n = k.desc.match(/\((\d+)/)?.[1];
      if (n) assert.equal(Number(n), k.min, `${d.id}: the text names the minimum`);
    }
    assert.deepEqual([plannedDef(data, 'ten_king', 'kids').min, plannedDef(data, 'ten_king', 'lifetime').min], [1, 2]);
  }
  const room = started({ mode: 'kids', era: 'high' });
  room.awardPlan = { fixed: [], announced: ['ten_king'], order: [], secretCount: 0 };
  room.characters[0].record.tens = 1;
  assert.deepEqual(computeAwards(room, real).map((r) => [r.id, r.charIds]), [['ten_king', [room.characters[0].id]]]);
});

test('사다리 타기: in the kids eras a round of snacks costs at most 9만원', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const b = box({ era: 'elem', stream: seed });
    for (const c of b.cs) c.era = 'elem';
    const ev = real.events.events.find((e) => e.kind === 'ladder');
    EVENT_KINDS.ladder.run(b.tx, b.c, ev);
    const loser = of(b.tx.events, 'friendEvent')[0].results.find((r) => r.role === 'loser');
    assert.ok(loser.amount < 0 && loser.amount >= -9, String(loser.amount));
  }
});

test('texts name the tiles of today (별 / 운없음 / 아슬아슬); the news about them also moves the events of those tiles', () => {
  const texts = JSON.stringify([real, getWorldOverlays()], (k, v) => (k.startsWith('_') ? undefined : v));
  assert.doesNotMatch(texts, /지출 칸|돈 칸|이벤트 칸/);
  const b = box();
  b.room.news.young = 'price_surge'; // 운없음 ×1.3
  const cost = (news) => {
    const s = box({}, { nexts: [0.5, 0.99] });
    if (news) s.room.news.young = news;
    else s.room.news = {};
    s.tx.data = { ...s.tx.data, events: { ...s.tx.data.events, events: [{ id: 'z', cls: 'unlucky', text: '앗', unit: true, money: { min: -2, max: -2 }, tone: 'bad' }] } };
    resolveTile(s.tx, s.c, { id: 'young:main:3', type: 'unlucky', route: 'main', icon: '💀' });
    return 500 - s.c.money;
  };
  assert.equal(effectsFor(b.tx, b.c).newsLoss, 1.3);
  assert.ok(cost('price_surge') > cost(null) * 1.2, `${cost('price_surge')} vs ${cost(null)}`);
});
