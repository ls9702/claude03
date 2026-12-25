// Content additions, houses: names / texts per world, 매물 the character can pay, 찬스 광장 「집 보러 가기」, 월급날 집 사건,
// 리모델링 (house prompt row + 리모델링 이용권), the 중년 집값 발표, 반려동물 자리 → 이사 지원권, two pets at once.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gameData } from '../server/data/index.js';
import { applyAction, startGame } from '../server/game/engine.js';
import { createTx } from '../server/game/effects.js';
import { cardBlockReason, cardDef } from '../server/game/cards.js';
import { cpuAnswer, cpuCardAction } from '../server/game/cpu.js';
import { bearChild, tryBirth } from '../server/game/family.js';
import { ENSURE_HOOKS, ERA_HOOKS, LAND_HOOKS } from '../server/game/hooks.js';
import {
  announceMidMarket,
  buyHouse,
  doRemodel,
  drawHousingMarket,
  freePetSlots,
  houseListings,
  houseTexts,
  openHouse,
  paydayHouseEvent,
  petSlots,
  remodelWorks,
  resolveHouseTile,
  runHouseEvent,
} from '../server/game/houses.js';
import { addCharacter, joinRoom } from '../server/game/lobby.js';
import { recordHighlights, trackRecords } from '../server/game/highlights.js';
import { decorateEvents } from '../server/game/presentation.js';
import { resolvePrompt } from '../server/game/prompts.js';
import { createRng } from '../server/game/rng.js';
import { viewFor } from '../server/game/view.js';
import { dataForWorld } from '../server/game/world.js';
import { plainEra, makeRoom, toEra } from './helpers.js';

const real = gameData();
const cw = dataForWorld('chiikawa');
const H = real.houses;
const def = (id, data = real) => data.houses.houses.find((h) => h.id === id);
const r5 = (v) => Math.max(5, Math.round(v / 5) * 5);

/** A started 4-character game; `next` values are served first, then the seeded stream. */
function sandbox({ era = 'young', world = 'real', money = 5000, seed = 7, nexts = null, ints = [], news = {} } = {}) {
  let room = makeRoom({ seed });
  room.config = { ...room.config, world };
  room = joinRoom(room, 'A', '에이', 0).room;
  room = joinRoom(room, 'B', '비', 0).room;
  for (const [o, n] of [['A', 'A1'], ['B', 'B1'], ['A', 'A2'], ['B', 'B2']]) room = addCharacter(room, o, { name: n }, 0).room;
  const s = startGame(room, { now: 0 });
  assert.equal(s.ok, true, s.error);
  room = structuredClone(s.room);
  room.news = news;
  room.erasOpened = room.board.eras.map((e) => e.id);
  const idx = room.board.eras.findIndex((e) => e.id === era);
  toEra(room, idx);
  for (const c of room.characters) Object.assign(c, { money, debt: 0, careerDone: true, schoolMet: true, military: { status: 'done', turnsLeft: 0 }, job: { id: world === 'real' ? 'teacher' : 'cafe', rank: 1, exp: 0, injured: 0 }, cards: [], items: [] });
  const base = createRng(seed);
  const q = nexts ? [...nexts] : null;
  const qi = [...ints];
  const rng = q || qi.length ? { ...createRng(seed), next: () => (q?.length ? q.shift() : 0.99), int: (lo, hi) => (qi.length ? qi.shift() : lo + Math.floor(0.5 * (hi - lo + 1))), pick: (a) => a[0], weighted: (a) => a[0], get state() { return 77; } } : base;
  const data = world === 'real' ? real : cw;
  return { room, tx: createTx(room, { rng, now: 0, data }), c: room.characters[0], others: room.characters.slice(1), data };
}
const own = (c, id, extra = {}) => (c.house = { id, price: def(id).price, value: def(id).value, boughtTurn: 1, remodels: 0, ...extra });
const answer = (tx, c, optionId) => {
  tx.room.turn.pending.answers[c.id] = optionId;
  resolvePrompt(tx);
};
const types = (tx) => tx.events.map((e) => e.type).filter((t) => t !== 'log');
const money = (tx, reason) => tx.events.filter((e) => e.type === 'moneyChanged' && e.reason === reason);

test('names per world: 🐹 homes with the same ids, prices, values and pet places; the screen texts change too', () => {
  assert.deepEqual(cw.houses.houses.map((h) => h.name), ['동굴 방', '숲속 오두막', '모두의 기숙사', '버섯 지붕 집', '별 전망 저택', '바닷가 오두막']);
  for (const h of H.houses) {
    const w = def(h.id, cw);
    assert.deepEqual([w.price, w.value, w.capacity, w.petSlots, w.eras], [h.price, h.value, h.capacity, h.petSlots, h.eras], h.id);
    assert.ok(w.name !== h.name && w.icon !== h.icon && w.desc !== h.desc, h.id);
    // every payday event: the same numbers, its own words in both worlds
    const [a, b] = [H.payday.events[h.id], cw.houses.payday.events[h.id]];
    assert.deepEqual(b.map(({ text, ...e }) => e), a.map(({ text, ...e }) => e), h.id);
    for (let i = 0; i < a.length; i++) assert.ok(a[i].text && b[i].text && a[i].text !== b[i].text, `${h.id}:${a[i].id}`);
  }
  assert.deepEqual(cw.houses.remodel.works.map((w) => w.id), H.remodel.works.map((w) => w.id));
  assert.equal(houseTexts(real).subscription, '청약 당첨');
  assert.equal(houseTexts(cw).subscription, '잡지 추첨 당첨');
  for (const k of Object.keys(H.texts)) assert.ok(houseTexts(cw)[k], k);
  const s = sandbox({ world: 'chiikawa' });
  assert.equal(resolveHouseTile(s.tx, s.c, { type: 'house', route: null }), true);
  const p = s.room.turn.pending;
  assert.equal(p.title, cw.houses.texts.title);
  assert.match(p.text, /집들을 구경하러/);
  assert.ok(p.options.slice(0, -1).every((o) => o.label.includes(def(o.houseId, cw).name)));
  const kid = sandbox({ world: 'chiikawa', era: 'middle' });
  assert.equal(resolveHouseTile(kid.tx, kid.c, { type: 'house' }), false);
  assert.ok(kid.tx.logs.some((l) => l.text.includes('예쁜 집 구경만 했다')));
});

test('listings: at least one house the character can pay when one is for sale (seeded); the dearest pick gives way', () => {
  let swapped = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const cash = [310, 720, 1250, 100][seed % 4];
    const s = sandbox({ seed, money: cash });
    const list = houseListings(s.tx, s.c, {});
    assert.equal(list.length, H.listings);
    assert.equal(new Set(list.map((l) => l.houseId)).size, H.listings);
    const ok = list.filter((l) => l.price <= cash);
    if (cash >= 300) assert.ok(ok.length >= 1, `seed ${seed} cash ${cash}: ${list.map((l) => l.houseId)}`);
    else assert.equal(ok.length, 0);
    if (cash >= 300 && ok.length === 1) swapped++;
  }
  assert.ok(swapped > 0);
  // the trade-in counts: 300 만원 cash + the villa's trade-in pays for an oneroom at least
  const t = sandbox({ money: 0, nexts: [] });
  own(t.c, 'hanok');
  assert.ok(houseListings(t.tx, t.c, {}).some((l) => l.price <= Math.round(1890 * 0.7)));
});

test('찬스 광장 「집 보러 가기」: 청년 / 중년 only, context.from, false when nothing is for sale', () => {
  const s = sandbox();
  assert.equal(openHouse(s.tx, s.c, { from: 'pass' }), true);
  assert.equal(s.room.turn.pending.context.from, 'pass');
  for (const era of ['high', 'senior']) {
    const x = sandbox({ era });
    assert.equal(openHouse(x.tx, x.c, { from: 'pass' }), false, era);
    assert.equal(x.room.turn.pending, null);
  }
  const sold = structuredClone(real);
  sold.houses.houses = sold.houses.houses.filter((h) => h.id === 'villa');
  const e = sandbox();
  e.tx.data = sold;
  own(e.others[0], 'villa');
  assert.equal(openHouse(e.tx, e.c, { from: 'pass' }), false);
  assert.equal(resolveHouseTile(e.tx, e.c, {}), false);
});

test('payday house events: every event of every house in both worlds; a chip with final amounts, never a cut-in', () => {
  for (const world of ['real', 'chiikawa']) {
    for (const [houseId, list] of Object.entries(H.payday.events)) {
      const good = list.filter((e) => (e.money ?? 1) > 0).reduce((a, e) => a + e.w, 0);
      assert.equal(good, 2 * list.filter((e) => e.money < 0).reduce((a, e) => a + e.w, 0), `${houseId}: good : bad = 2 : 1`);
      for (const e of list) {
        const s = sandbox({ world, money: 1000 });
        own(s.c, houseId);
        if (e.neighbours) own(s.others[1], houseId);
        const before = s.c.stats?.[Object.keys(e.stats ?? {})[0]] ?? 0;
        const row = s.data.houses.payday.events[houseId].find((x) => x.id === e.id);
        const ev = runHouseEvent(s.tx, s.c, row);
        assert.equal(ev.type, 'houseEvent');
        assert.equal(ev.text, row.text);
        assert.equal(ev.amount, e.money ?? 0, `${houseId}:${e.id}`);
        assert.equal(ev.good, !(e.money < 0));
        assert.equal(s.c.money, 1000 + (e.money ?? 0));
        assert.equal(money(s.tx, 'houseEvent').filter((m) => m.charId === s.c.id).reduce((a, m) => a + m.delta, 0), e.money ?? 0);
        if (e.stats) assert.deepEqual([ev.stats.length, s.c.stats[Object.keys(e.stats)[0]]], [1, before + 1]);
        if (e.others) assert.deepEqual(ev.others.map((o) => [o.charId, o.amount]), s.others.map((o) => [o.id, e.others]));
        if (e.neighbours) assert.deepEqual([ev.others, s.others[1].money], [[{ charId: s.others[1].id, amount: 20 }], 1020]);
        assert.equal(ev.treasure, !!e.treasure);
        if (e.treasure) {
          const found = s.tx.events.find((x) => x.type === 'treasureFound');
          assert.equal(found.source, 'house');
          assert.ok(H.payday.treasures.includes(found.treasureId) || s.data.treasures.treasures.find((t) => t.id === found.treasureId)?.tier === 1);
          assert.ok(!JSON.stringify(s.tx.events).includes('"fake"'));
        }
        assert.ok(s.tx.logs.some((l) => l.text.includes(def(houseId, s.data).name) && l.text.includes(row.text)));
        decorateEvents(s.tx.events, { room: s.room, data: s.data, seed: 1 });
        assert.equal(s.tx.events[0].cutin, false);
        assert.equal(s.tx.events[0].scene, 'house');
      }
    }
  }
});

test('payday house events: the LAND hook (salary tile, a house, 청년 on), chance, neighbours alone → the first event, insurance, pace', () => {
  const hook = LAND_HOOKS.find((h) => h.id === 'house-event');
  assert.equal(hook.order, 20);
  const salary = { tile: { type: 'salary' }, left: 0 };
  const no = sandbox({ nexts: [0, 0] });
  assert.equal(hook.run(no.tx, no.c, salary), undefined); // no house
  own(no.c, 'villa');
  hook.run(no.tx, no.c, { tile: { type: 'job' }, left: 0 });
  assert.deepEqual(types(no.tx), []);
  const yes = sandbox({ nexts: [0.49] });
  own(yes.c, 'villa');
  hook.run(yes.tx, yes.c, salary);
  assert.deepEqual(types(yes.tx).slice(0, 2), ['houseEvent', 'moneyChanged']);
  const miss = sandbox({ nexts: [0.5] });
  own(miss.c, 'villa');
  assert.equal(paydayHouseEvent(miss.tx, miss.c, salary), null);
  const kid = sandbox({ era: 'high', nexts: [0] });
  own(kid.c, 'villa');
  assert.equal(paydayHouseEvent(kid.tx, kid.c, salary), null);
  // an apartment without neighbours: the market event becomes the first one
  const alone = sandbox({ nexts: [0] });
  own(alone.c, 'apartment');
  alone.tx.rng.weighted = (a) => a.find((x) => x.id === 'market') ?? a[0];
  assert.equal(paydayHouseEvent(alone.tx, alone.c, salary).eventId, 'sofa');
  // a loss: 실손 보험 halves it, the event shows what was really paid
  const ins = sandbox({ money: 1000 });
  own(ins.c, 'hanok');
  ins.c.cards = [{ uid: 'k1', id: 'insurance' }];
  const ev = runHouseEvent(ins.tx, ins.c, H.payday.events.hanok.find((e) => e.id === 'tiles'));
  assert.deepEqual([ev.amount, ins.c.money, ins.c.cards.length], [-20, 980, 0]);
});

test('리모델링 maths: base = min(value, 1500), costs / outcomes / ev, at most two works, a new house starts over', () => {
  const s = sandbox();
  own(s.c, 'penthouse');
  const works = remodelWorks(real, s.c);
  assert.deepEqual(works.map((w) => w.price), [60, 120, 180]); // 4 / 8 / 12 % of 1500, not of 3150
  assert.deepEqual(works.map((w) => w.outcomes.map((o) => o.amount)), [[120], [300, 0], [675, 0, -225]]);
  assert.deepEqual(works.map((w) => w.ev), [60, 90, 78.8]);
  for (const w of works) assert.ok(Math.abs(w.outcomes.reduce((a, o) => a + o.chance, 0) - 1) < 1e-9);
  assert.deepEqual(remodelWorks(real, s.c, { ticket: true }).map((w) => [w.price, w.basePrice]), [[30, 60], [60, 120], [90, 180]]);
  own(s.c, 'oneroom');
  assert.deepEqual(remodelWorks(real, s.c).map((w) => w.price), [15, 25, 40]);
  // the roll picks the outcome: up / same / down
  for (const [roll, outcome, delta] of [[0.1, 'up', 675], [0.6, 'same', 0], [0.95, 'down', -225]]) {
    const x = sandbox({ nexts: [roll] });
    own(x.c, 'hanok');
    const w = remodelWorks(real, x.c).find((k) => k.id === 'pool');
    doRemodel(x.tx, x.c, w);
    const ev = x.tx.events.find((e) => e.type === 'remodelResult');
    assert.deepEqual([ev.outcome, ev.delta, ev.before, ev.after, ev.cost, ev.remodels, ev.ticket], [outcome, delta, 1890, 1890 + delta, 180, 1, false]);
    assert.deepEqual([x.c.house.value, x.c.house.remodels, x.c.money], [1890 + delta, 1, 5000 - 180]);
    assert.deepEqual(money(x.tx, 'remodel').map((m) => m.delta), [-180]);
    decorateEvents(x.tx.events, { room: x.room, data: real, seed: 3 });
    assert.deepEqual([ev.lineTag, ev.cutin, ev.scene, ev.mcKey ?? 'remodel'], [`remodel_${outcome}`, true, 'house', 'remodel']);
  }
});

test('house prompt → 리모델링: the row (price, works left, reasons), the next prompt, leave, two works then no more', () => {
  const s = sandbox({ nexts: [] });
  resolveHouseTile(s.tx, s.c, {});
  assert.ok(!s.room.turn.pending.options.some((o) => o.id === 'remodel'), 'no house, no row');
  own(s.c, 'villa');
  s.room.turn.pending = null;
  resolveHouseTile(s.tx, s.c, {});
  let p = s.room.turn.pending;
  assert.deepEqual(p.options.slice(-2).map((o) => o.id), ['remodel', 'pass']);
  let row = p.options.find((o) => o.id === 'remodel');
  assert.deepEqual([row.price, row.houseId, row.left, row.disabled], [r5(735 * 0.04), 'villa', 2, undefined]);
  s.tx.events.length = 0;
  answer(s.tx, s.c, 'remodel');
  p = s.room.turn.pending;
  assert.equal(p.kind, 'remodel');
  assert.deepEqual(p.context, { houseId: 'villa', ticket: false, base: 735, left: 2 });
  assert.equal(p.defaultOptionId, 'leave');
  assert.deepEqual(p.options.map((o) => o.id), ['remodel:paper', 'remodel:bath', 'remodel:pool', 'leave']);
  for (const o of p.options) assert.ok(o.label && o.desc, o.id);
  decorateEvents(s.tx.events, { room: s.room, data: real, seed: 1 });
  assert.deepEqual(types(s.tx), ['prompt'], 'the next prompt is the outcome: no promptResolved in between');
  // leave: a quiet promptResolved, nothing paid
  s.tx.events.length = 0;
  answer(s.tx, s.c, 'leave');
  assert.deepEqual([s.tx.events[0].type, s.tx.events[0].result, s.c.house.remodels, s.c.money], ['promptResolved', 'leave', 0, 5000]);
  // two works, then the row says so
  for (let i = 0; i < 2; i++) {
    resolveHouseTile(s.tx, s.c, {});
    answer(s.tx, s.c, 'remodel');
    answer(s.tx, s.c, 'remodel:paper');
  }
  assert.equal(s.c.house.remodels, 2);
  resolveHouseTile(s.tx, s.c, {});
  row = s.room.turn.pending.options.find((o) => o.id === 'remodel');
  assert.deepEqual([row.disabled, row.left], [true, 0]);
  assert.match(row.desc, /더 고칠 곳이 없어요/);
  s.room.turn.pending = null;
  // no cash: disabled with the reason; a new house starts with no works done
  Object.assign(s.c, { money: 10 });
  s.c.house.remodels = 0;
  resolveHouseTile(s.tx, s.c, {});
  assert.match(s.room.turn.pending.options.find((o) => o.id === 'remodel').desc, /공사비가 부족해요/);
  s.room.turn.pending = null;
  s.c.house.remodels = 2;
  s.c.money = 9000;
  buyHouse(s.tx, s.c, { houseId: 'hanok', price: 1800, basePrice: 1800, value: 1890 });
  assert.equal(s.c.house.remodels, 0);
});

test('리모델링 이용권: refusals, half cost, the prompt opens before the spin and the turn goes on to the roulette', () => {
  const ticket = cardDef(real, 'remodel_ticket');
  assert.deepEqual([ticket.kind, ticket.color, ticket.price, ticket.weight], ['instant', 'red', 60, 1.5]);
  const s = sandbox();
  assert.match(cardBlockReason(s.room, s.c, ticket, real), /리모델링할 집이 없어요/);
  own(s.c, 'villa', { remodels: 2 });
  assert.match(cardBlockReason(s.room, s.c, ticket, real), /더 고칠 곳이 없어요/);
  own(s.c, 'villa');
  s.c.money = 5;
  assert.match(cardBlockReason(s.room, s.c, ticket, real), /공사비가 부족해요/);
  s.c.money = 500;
  assert.equal(cardBlockReason(s.room, s.c, ticket, real), null);
  // through the engine: useCard → remodel prompt → answer → awaitSpin of the same turn → spin
  const cur = s.room.characters.find((c) => c.id === s.room.turn.order[s.room.turn.currentIndex]);
  own(cur, 'hanok');
  Object.assign(cur, { money: 500, cards: [{ uid: 'k77', id: 'remodel_ticket' }] });
  plainEra(s.room, s.room.eraIndex);
  assert.equal(cpuCardAction(s.room, cur.id, real, { level: 'hard' })?.cardUid, 'k77');
  let r = applyAction(s.room, { type: 'useCard', characterId: cur.id, cardUid: 'k77' }, { now: 1 });
  let p = r.room.turn.pending;
  assert.deepEqual([p.kind, p.context.ticket, r.room.turn.phase], ['remodel', true, 'awaitDecision']);
  const paper = p.options[0];
  assert.deepEqual([paper.price, paper.basePrice], [30, 60]);
  assert.match(paper.desc, /60만원 → 30만원/);
  const turnNo = r.room.turn.turnNo;
  r = applyAction(r.room, { type: 'choose', characterId: cur.id, promptId: p.promptId, optionId: 'remodel:paper' }, { now: 2 });
  assert.ok(r.events.some((e) => e.type === 'remodelResult' && e.ticket && e.cost === 30));
  assert.deepEqual([r.room.turn.pending, r.room.turn.phase, r.room.turn.turnNo, r.room.turn.cardUsed], [null, 'awaitSpin', turnNo, true]);
  r = applyAction(r.room, { type: 'spin', characterId: cur.id }, { now: 3 });
  assert.ok(r.events.some((e) => e.type === 'spun'));
});

test('CPU: the hard heuristic remodels within its reserve (bold = the big work) and buys no trouble; the tables always pick a legal option', () => {
  const s = sandbox({ money: 5000, nexts: [] });
  own(s.c, 'hanok');
  s.tx.data = real;
  const ask = (persona, cash, opts = {}) => {
    s.c.money = cash;
    s.room.turn.pending = null;
    resolveHouseTile(s.tx, s.c, {});
    answer(s.tx, s.c, 'remodel');
    return cpuAnswer(s.room, s.c.id, real, { level: 'hard', personality: persona, ...opts });
  };
  assert.equal(ask('normal', 5000), 'remodel:bath');
  assert.equal(ask('bold', 5000), 'remodel:pool');
  assert.equal(ask('normal', 310), 'leave');
  for (const persona of ['cautious', 'normal', 'bold']) for (let i = 0; i < 6; i++) {
    const id = ask(persona, 400 + i * 97, { level: 'easy' });
    assert.ok(s.room.turn.pending.options.some((o) => o.id === id && !o.disabled), id);
  }
  // the house prompt: nothing better to buy → 리모델링 (never "buys" the remodel row)
  s.c.money = 700;
  s.room.turn.pending = null;
  resolveHouseTile(s.tx, s.c, {});
  assert.ok(['remodel', 'pass'].includes(cpuAnswer(s.room, s.c.id, real, { level: 'hard', personality: 'normal' })));
});

test('중년 집값 발표: owned houses only, clamped with the news, once; nobody owns → nothing; the 노년 시세 still comes', () => {
  const hook = ERA_HOOKS.find((h) => h.id === 'mid-market');
  assert.equal(hook.order, 10);
  const none = sandbox({ era: 'middle_age' });
  const state = none.tx.rng.state;
  hook.run(none.tx, 'middle_age', none.room.characters);
  assert.deepEqual([types(none.tx), none.tx.rng.state, none.room.midMarket ?? null], [[], state, null]);
  for (const [draw, news, want] of [[105, null, 1.05], [110, 'housing_boom', 1.2], [90, 'housing_slump', 0.8]]) {
    const s = sandbox({ era: 'middle_age', ints: [draw], news: news ? { middle_age: news } : {} });
    own(s.c, 'villa');
    hook.run(s.tx, 'young', s.room.characters);
    assert.deepEqual(types(s.tx), []);
    hook.run(s.tx, 'middle_age', s.room.characters);
    const ev = s.tx.events[0];
    assert.deepEqual([ev.type, ev.reason, ev.eraId, ev.mult], ['houseValueChanged', 'announce', 'middle_age', want]);
    assert.deepEqual(ev.changes, [{ charId: s.c.id, houseId: 'villa', before: 735, after: r5(735 * want) }]);
    assert.deepEqual(s.room.midMarket, { eraId: 'middle_age', mult: want });
    assert.equal(announceMidMarket(s.tx, 'middle_age'), null);
    // listing prices and the senior draw are untouched
    assert.equal(s.room.housingMarket ?? null, null);
    assert.ok(drawHousingMarket(s.tx, 'senior'));
  }
});

test('pet places: 2 without a house, per house in the data; full → one 이사 지원권 (−20 %, at most 200만원) for the next house', () => {
  const s = sandbox();
  assert.equal(petSlots(real, s.c), 2);
  for (const h of H.houses) {
    own(s.c, h.id);
    assert.equal(petSlots(real, s.c), h.petSlots, h.id);
  }
  assert.equal(def('oneroom').petSlots, 3);
  s.c.house = null;
  s.c.spouse = { id: 'pt1', name: '콩이', trait: 'int', stars: 2, species: 'penguin', avatar: { npc: 'penguin', props: {} }, salary: 40, marriedTurn: 1 };
  s.tx.rng = { ...createRng(3), next: () => 0.13 }; // the roll succeeds, no second pet (twins 0.12)
  tryBirth(s.tx, s.c);
  tryBirth(s.tx, s.c);
  assert.deepEqual([s.c.children.length, freePetSlots(real, s.c)], [2, 0]);
  s.tx.events.length = 0;
  assert.ok(tryBirth(s.tx, s.c), 'the voucher counts as the outcome');
  assert.deepEqual(s.tx.events.filter((e) => e.type !== 'log').map((e) => [e.type, e.action]), [['movingVoucher', 'gained']]);
  assert.deepEqual([s.c.children.length, s.c.movingVoucher], [2, { discount: 0.2, max: 200 }]);
  assert.equal(tryBirth(s.tx, s.c), null, 'one at a time');
  // listings and the prompt take it off; the value stays
  s.tx.rng = createRng(5);
  const list = houseListings(s.tx, s.c, {});
  for (const l of list) assert.deepEqual([l.voucher, l.value], [Math.min(200, r5((l.price + l.voucher) * 0.2)), def(l.houseId).value], l.houseId);
  resolveHouseTile(s.tx, s.c, {});
  const o = s.room.turn.pending.options[0];
  assert.ok(o.voucher > 0 && o.desc.includes('이사 지원권'));
  s.tx.events.length = 0;
  answer(s.tx, s.c, o.id);
  assert.equal(s.c.movingVoucher, null);
  assert.deepEqual(types(s.tx), ['houseBought', 'movingVoucher', 'moneyChanged']);
  assert.deepEqual([s.tx.events.find((e) => e.type === 'movingVoucher').amount, money(s.tx, 'house')[0].delta], [o.voucher, -o.price]);
  assert.ok(freePetSlots(real, s.c) >= 1);
  // a smaller home later keeps everyone
  s.c.children = [1, 2, 3, 4].map((i) => ({ ...s.c.children[0], id: `x${i}` }));
  own(s.c, 'oneroom');
  assert.deepEqual([freePetSlots(real, s.c), s.c.children.length], [0, 4]);
});

test('two pets at once: with two free places, one event with `twin`, one adoption cost and one 지원금', () => {
  const s = sandbox({ news: { young: 'birth_bonus' } });
  own(s.c, 'villa');
  s.c.spouse = { id: 'pt1', name: '콩이', trait: 'int', stars: 2, species: 'penguin', avatar: { npc: 'penguin', props: {} }, salary: 40, marriedTurn: 1 };
  s.tx.rng = { ...createRng(3), next: () => 0.11 };
  const child = bearChild(s.tx, s.c);
  const born = s.tx.events.filter((e) => e.type === 'childBorn');
  assert.equal(born.length, 1);
  assert.deepEqual([born[0].child.id, born[0].twin.id], [child.id, s.c.children[1].id]);
  assert.notEqual(born[0].child.name, born[0].twin.name);
  assert.equal(s.c.children.length, 2);
  assert.equal(money(s.tx, 'birth').length, 1);
  assert.deepEqual(money(s.tx, 'birthBonus').map((m) => m.delta), [real.news.news.find((n) => n.id === 'birth_bonus').effects.birthBonus]);
  decorateEvents(s.tx.events, { room: s.room, data: real, seed: 2 });
  assert.equal(born[0].lineTag, 'birth_twins');
  // one free place → never two; 왕하트 multiplies the chance (at most 95 %)
  s.c.children.push({ ...s.c.children[0], id: 'x3' });
  bearChild(s.tx, s.c);
  assert.equal(s.c.children.length, 4);
  assert.equal(s.tx.events.filter((e) => e.type === 'childBorn').at(-1).twin, undefined);
  const k = sandbox();
  k.c.spouse = s.c.spouse;
  k.tx.rng = { ...createRng(3), next: () => 0.94 };
  assert.equal(tryBirth(k.tx, k.c), null);
  assert.ok(tryBirth(k.tx, k.c, { mult: 1.6 }));
});

test('highlights and records: a big 리모델링 win / a failed one / two pets at once, in the words of the world', () => {
  const s = sandbox({ world: 'chiikawa', nexts: [0.1] });
  own(s.c, 'hanok');
  doRemodel(s.tx, s.c, remodelWorks(s.data, s.c).find((w) => w.id === 'pool'));
  const [d, e] = s.others;
  s.tx.events.push({ type: 'remodelResult', charId: d.id, houseId: 'villa', workId: 'pool', outcome: 'down', delta: -110, before: 735, after: 625 });
  s.tx.events.push({ type: 'remodelResult', charId: e.id, houseId: 'villa', workId: 'paper', outcome: 'up', delta: 60, before: 735, after: 795 });
  s.tx.events.push({ type: 'childBorn', charId: d.id, child: { id: 'ch1', name: '모찌', talent: 'genius' }, twin: { id: 'ch2', name: '두부', talent: 'normal' } });
  trackRecords(s.room, s.tx.events);
  recordHighlights(s.room, s.tx.events, { data: s.data });
  const rows = (c) => (s.room.highlights?.[c.id] ?? []).map((h) => [h.type, h.score, h.text]);
  assert.deepEqual(rows(s.c), [['remodelResult', 5 + 675 / 300, '🔨 버섯 지붕 집 리모델링 대성공! 집값 +675만원']]);
  assert.deepEqual(rows(d), [['remodelResult', 4, '🔨 숲속 오두막 리모델링 실패… 집값 −110만원'], ['childBorn', 8, '🐣🐣 모찌와 두부, 두 마리를 한꺼번에 입양!']]);
  assert.deepEqual(rows(e), []);
  assert.equal(s.c.record.remodels, 1);
});

test('old saves: missing fields are filled (idempotent), the view carries them, a restored game goes on', () => {
  const s = sandbox();
  own(s.c, 'villa');
  delete s.c.house.remodels;
  delete s.c.movingVoucher;
  delete s.room.midMarket;
  const hook = ENSURE_HOOKS.find((h) => h.id === 'houses');
  const old = JSON.parse(JSON.stringify(s.room));
  hook.run(old, real);
  assert.deepEqual([old.characters[0].house.remodels, old.characters[0].movingVoucher, old.midMarket], [0, null, null]);
  const again = JSON.stringify(old);
  hook.run(old, real);
  assert.equal(JSON.stringify(old), again);
  assert.equal(viewFor(old, 'A').midMarket, null);
  const cur = s.room.turn.order[s.room.turn.currentIndex];
  const r = applyAction(JSON.parse(JSON.stringify(s.room)), { type: 'spin', characterId: cur }, { now: 9 });
  assert.equal(r.room.characters[0].house.remodels, 0);
  assert.equal(r.room.characters[1].movingVoucher, null);
});
