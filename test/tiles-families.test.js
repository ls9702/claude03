// 원작식 칸 (tile families): ⭐ 별 1~3 (노랑 / 주황 / 빨강), 💗 하트 / 💖 왕하트, 😰 아슬아슬, 💀 운없음 — the built boards of
// both worlds (types, grades, amounts, family share, 왕하트 per 단짝·반려 lane, trouble spots), event classes and their
// worth bands, star / 운없음 / 아슬아슬 resolution (보험, 액땜, 부적), the five 왕하트 situations, boards from before the
// families, the final race's dodge, presentation + MC, and what the CPU thinks each colour is worth.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gameData } from '../server/data/index.js';
import { dataForWorld } from '../server/game/world.js';
import { MONEY_SHARE, ROUTE_KEYS, buildBoard, gradeInfo, isTrouble, kingCount, routePool, unit } from '../server/game/board.js';
import { cpuAimScores } from '../server/game/cpu.js';
import { createTx } from '../server/game/effects.js';
import { applyAction, startGame } from '../server/game/engine.js';
import { proposeChance } from '../server/game/family.js';
import { addCharacter, joinRoom } from '../server/game/lobby.js';
import { attachMc, decorateEvents } from '../server/game/presentation.js';
import { createRng } from '../server/game/rng.js';
import { EVENT_CLASSES, eventPool, resolveTile, thrillChance } from '../server/game/spaces.js';
import { makeRoom, plainEra, toEra } from './helpers.js';

const real = gameData();
const chiikawa = dataForWorld('chiikawa');
const WORLDS = { real, chiikawa };
const ERAS = ['baby', 'elem', 'middle', 'high', 'young', 'middle_age', 'senior'];
const LOOPS = ERAS.slice(0, 6);
const KIDS = ERAS.slice(0, 4);
const FAMILY = ['star', 'heart', 'thrill', 'unlucky'];
const FIXED = ['start', 'stop', 'merge', 'salary', 'pass', 'goal'];
const CFG = { mode: 'lifetime', eraTurns: { baby: 3, elem: 3, middle: 3, high: 3, young: 15, middle_age: 15, senior: 6 }, finalLength: 40 };

const mid = (m) => (m ? (m.min + m.max) / 2 : 0);
const sum = (o) => Object.values(o ?? {}).reduce((a, b) => a + b, 0);
/** worth = money / U + 0.5 × Σ stats + 0.7 × a card (event money is written in U). */
const worth = (x) => mid(x.money) + 0.5 * sum(x.stats) + 0.7 * (x.card ? 1 : 0);

function started({ config = {}, seed = 7 } = {}) {
  let room = makeRoom({ seed });
  room.config = { ...room.config, ...config };
  room = joinRoom(room, 'A', '에이', 0).room;
  room = joinRoom(room, 'B', '비', 0).room;
  for (const [owner, name] of [['A', 'A1'], ['B', 'B1'], ['A', 'A2']]) room = addCharacter(room, owner, { name }, 0).room;
  const r = startGame(room, { now: 0 });
  assert.equal(r.ok, true, r.error);
  return r.room;
}
const BASE = started();
/** RNG stub: int() / next() take queued values (then min / 0.99); pick / weighted take the first item. */
function fixedRng({ ints = [], nexts = [], pickEvent = null } = {}) {
  const qi = [...ints];
  const qn = [...nexts];
  return { next: () => (qn.length ? qn.shift() : 0.99), int: (a) => (qi.length ? qi.shift() : a), pick: (arr) => arr[0], weighted: (items) => (pickEvent && items.find((x) => x.id === pickEvent)) || items[0], get state() { return 99; } };
}
/** A character settled in `era` (3 of every stat, 1,000만원) + a tx on a copy of the started room. */
function sandbox(era = 'young', { rng = {}, data = real, setup = () => {} } = {}) {
  const room = structuredClone(BASE);
  toEra(room, room.board.eras.findIndex((e) => e.id === era));
  for (const c of room.characters) Object.assign(c, { money: 1000, debt: 0, cards: [], items: [], job: null, spouse: null, children: [], stats: { int: 3, str: 3, charm: 3, luck: 3 }, love: { candidates: [], partner: null, affection: 0, dates: 0 } });
  const c = room.characters[0];
  setup(c, room);
  return { room, c, tx: createTx(room, { rng: fixedRng(rng), now: 0, data }) };
}
const land = (s, tile) => resolveTile(s.tx, s.c, { id: 'young:main:9', label: 'x', icon: '⭐', ...tile });
const events = (s, type) => s.tx.events.filter((e) => e.type === type);
const partnerOf = (over = {}) => ({ id: 'pt90', name: '콩이', trait: 'int', stars: 2, species: 'penguin', avatar: { npc: 'penguin', props: {} }, ...over });
const HEART = { type: 'heart', grade: 2, icon: '💖' };

// ---------- boards ----------

test('boards (both worlds): every tile has a type of board.json, stars 1–3 / hearts 1–2, amounts sized by the colour, 1–2 왕하트 per 단짝·반려 lane', () => {
  for (const [world, data] of Object.entries(WORLDS)) {
    const types = data.board.tileTypes;
    for (const type of FAMILY) assert.equal(types[type].family, type);
    assert.deepEqual([1, 2, 3].map((g) => gradeInfo(data.board, 'star', g).mult), [0.55, 1.1, 2.2]);
    for (let seed = 1; seed <= 50; seed++) {
      const board = buildBoard(CFG, createRng(seed * 101), data);
      for (const era of board.eras) {
        const money = data.board.eras[era.id].money;
        const tracks = [era.tiles, ...ROUTE_KEYS.map((k) => era.routes?.[k].tiles ?? [])];
        for (const t of tracks.flat()) {
          assert.ok(types[t.type], t.type);
          assert.ok(!['money', 'loss', 'event'].includes(t.type), `${t.id}: old tile type`);
          if (t.type === 'star') {
            assert.ok([1, 2, 3].includes(t.grade), t.id);
            assert.ok(t.label && t.icon, t.id);
            if (t.amount === undefined) continue;
            const m = gradeInfo(data.board, 'star', t.grade).mult;
            assert.ok(t.amount >= money.min * m * 0.85 - 5 && t.amount <= money.max * m * 1.2 + 5, `${world} ${t.id}: ${t.amount} for grade ${t.grade}`);
          } else if (t.type === 'heart') assert.ok([undefined, 1, 2].includes(t.grade), t.id);
          else assert.equal(t.grade, undefined, `${t.id}: ${t.type}`);
          if (t.type === 'thrill') assert.equal(t.amount, undefined);
        }
        for (const k of era.routes ? ROUTE_KEYS : []) {
          const lane = era.routes[k].tiles;
          const kings = lane.map((t, i) => (t.type === 'heart' && t.grade === 2 ? i : -1)).filter((i) => i >= 0);
          assert.equal(kings.length, k === 'love' ? kingCount(lane.length) : 0, `${era.id}/${k}`);
          if (kings.length === 2) assert.ok(kings[1] - kings[0] >= 2, `${era.id}: 왕하트 side by side`);
        }
        if (era.final) {
          const trouble = era.tiles.filter(isTrouble);
          assert.ok(trouble.length >= 2 && trouble.length <= 3 && trouble.every((t) => t.type === 'unlucky' && t.amount > 0), 'trouble spots = 운없음 with an amount');
        }
      }
    }
  }
  assert.deepEqual([kingCount(8), kingCount(30)], [1, 2]);
});

test('boards: 별 + 하트 + 아슬아슬 + 운없음 = 58–72 % of the ordinary tiles of every loop era (200 seeds, both worlds)', () => {
  for (const [world, data] of Object.entries(WORLDS)) {
    const n = {};
    for (let seed = 1; seed <= 200; seed++) {
      const board = buildBoard(CFG, createRng(seed * 7919), data);
      for (const era of board.eras) {
        if (!era.loop) continue;
        const row = (n[era.id] ??= { all: 0, fam: 0 });
        for (const t of [...era.tiles, ...ROUTE_KEYS.flatMap((k) => era.routes?.[k].tiles ?? [])]) {
          if (FIXED.includes(t.type)) continue;
          row.all++;
          if (FAMILY.includes(t.type)) row.fam++;
        }
      }
    }
    assert.deepEqual(Object.keys(n), LOOPS);
    for (const [era, r] of Object.entries(n)) assert.ok(r.fam / r.all >= 0.58 && r.fam / r.all <= 0.72, `${world} ${era}: ${((100 * r.fam) / r.all).toFixed(1)} %`);
  }
});

test('pools: star scales stay within 0.85–1.2 (the colour means the size); eraOverrides take `type` and `type:grade` keys', () => {
  for (const data of Object.values(WORLDS)) {
    for (const route of ROUTE_KEYS) {
      for (const era of ['young', 'middle_age']) {
        for (const t of routePool(data.board, route, era)) {
          assert.ok(!['money', 'loss', 'event'].includes(t.type), `${route}: ${t.type}`);
          if (t.type === 'star') assert.ok((t.scale ?? 1) >= 0.85 && (t.scale ?? 1) <= 1.2, `${route}/${era}: star scale ${t.scale}`);
        }
      }
    }
  }
});

// ---------- events ----------

test('events: every one has a class; star events never cost anything; each stays inside its worth band', () => {
  const BAND = { star1: [0.3, 0.8], star2: [0.8, 1.6], star3: [1.6, 3.2], unlucky: [-2, -0.3] };
  for (const [world, data] of Object.entries(WORLDS)) {
    for (const e of data.events.events) {
      const at = `${world} ${e.id}`;
      assert.ok(EVENT_CLASSES.includes(e.cls), `${at}: class ${e.cls}`);
      if (e.kind || e.weight === 0) continue; // 친구 사건 (friends.js) / 「아무 일도 없음」
      if (e.money) assert.equal(e.unit, true, `${at}: money in U`);
      if (e.cls === 'thrill') {
        assert.ok(['int', 'str', 'charm', 'luck'].includes(e.stat), `${at}: stat`);
        assert.ok(e.good?.text && e.bad?.text && !e.money, `${at}: two endings`);
        const [g, b] = [worth(e.good), worth(e.bad)];
        assert.ok(g >= 0.9 && g <= 2.1, `${at}: good ${g}`);
        assert.ok(b <= -0.25 && b >= -1.3, `${at}: bad ${b}`);
        if ((e.eras ?? ERAS).some((x) => KIDS.includes(x))) {
          assert.ok(mid(e.bad.money) >= -0.61, `${at}: a kid loses little`);
          assert.ok(Object.values(e.bad.stats ?? {}).every((v) => v > 0), `${at}: no lost stat below 청년`);
        }
        continue;
      }
      const w = worth(e);
      const [lo, hi] = BAND[e.cls];
      assert.ok(w >= lo - 1e-9 && w <= hi + 1e-9, `${at} (${e.cls}): worth ${w.toFixed(2)}`);
      if (e.cls.startsWith('star')) assert.ok((e.money?.min ?? 0) >= 0 && Object.values(e.stats ?? {}).every((v) => v > 0), `${at}: a star event takes something away`);
    }
  }
});

test('events: every era × class has ≥ 3 events without conditions (아기 아슬아슬 ≥ 2); the colours stay ≥ 1.5 × apart', () => {
  // jobless, off-route, every card in hand: no conditional event may help
  const bare = { job: null, education: 'none', route: null, stats: {}, cards: [] };
  for (const [world, data] of Object.entries(WORLDS)) {
    for (const era of ERAS) {
      const mean = {};
      for (const cls of EVENT_CLASSES) {
        const free = eventPool(data, era, bare, cls).filter((e) => !e.kind && !e.conditions && e.weight !== 0);
        assert.ok(free.length >= (era === 'baby' && cls === 'thrill' ? 2 : 3), `${world} ${era} ${cls}: ${free.length}`);
        if (!cls.startsWith('star')) continue;
        const events = free.reduce((a, e) => a + (e.weight ?? 1) * worth(e), 0) / free.reduce((a, e) => a + (e.weight ?? 1), 0);
        mean[cls] = MONEY_SHARE * gradeInfo(data.board, 'star', Number(cls[4])).mult + (1 - MONEY_SHARE) * events;
      }
      assert.ok(mean.star2 / mean.star1 >= 1.5, `${world} ${era}: star2 / star1 ${(mean.star2 / mean.star1).toFixed(2)}`);
      assert.ok(mean.star3 / mean.star2 >= 1.5, `${world} ${era}: star3 / star2 ${(mean.star3 / mean.star2).toFixed(2)}`);
    }
  }
});

// ---------- landing ----------

test('star / 운없음 tiles: an amount on the tile pays (or costs) at once, else an event of exactly that class', () => {
  const s = sandbox('young');
  land(s, { type: 'star', grade: 2, amount: 50 });
  assert.equal(s.c.money, 1050);
  land(s, { type: 'unlucky', amount: 40, icon: '💀' });
  assert.equal(s.c.money, 1010);
  assert.deepEqual(events(s, 'moneyChanged').map((e) => e.reason), ['tile', 'tile']);
  assert.equal(s.c.badEvents, 1);
  const plain = { ...real, events: { events: real.events.events.filter((e) => !e.kind) } }; // without the 친구 사건 (friends.js)
  const cls = (id) => real.events.events.find((e) => e.id === id)?.cls;
  for (const [tile, want] of [[{ type: 'star', grade: 1 }, 'star1'], [{ type: 'star', grade: 2 }, 'star2'], [{ type: 'star', grade: 3 }, 'star3'], [{ type: 'unlucky' }, 'unlucky']]) {
    for (let seed = 1; seed <= 25; seed++) {
      const x = sandbox('middle_age', { data: plain });
      x.tx.rng = createRng(seed);
      land(x, tile);
      const id = x.tx.events.find((e) => e.eventId)?.eventId;
      assert.equal(cls(id), want, `${id}`);
      const delta = events(x, 'moneyChanged').reduce((a, e) => a + e.delta, 0);
      assert.ok(tile.type === 'star' ? delta >= 0 : delta <= 0, `${id}: ${delta}`);
    }
  }
  // the money of a `unit` event = U of the character's era
  const gain = real.events.events.find((e) => e.cls === 'star3' && !e.kind && !e.conditions && e.money && e.eras?.includes('middle_age'));
  const u = sandbox('middle_age', { rng: { pickEvent: gain.id, nexts: [0] } });
  land(u, { type: 'star', grade: 3 });
  assert.ok(Math.abs(events(u, 'moneyChanged')[0].delta - gain.money.min * unit(real, 'middle_age')) <= 5, gain.id);
  // an empty pool: a star still pays its grade, 운없음 is a quiet day
  const none = { ...real, events: { events: [] } };
  const e = sandbox('young', { data: none });
  land(e, { type: 'star', grade: 3 });
  assert.ok(Math.abs(e.c.money - 1000 - 2.2 * unit(real, 'young')) <= 5);
  const q = sandbox('young', { data: none });
  land(q, { type: 'unlucky' });
  assert.equal(q.c.money, 1000);
  assert.match(q.tx.logs.at(-1).text, /평화로운 하루/);
});

test('아슬아슬: chance = base + perStat × stat (0.2..0.85); both endings → thrillResult before its money / stats, no prompt', () => {
  const ev = real.events.events.find((e) => e.id === 'thrill_market');
  assert.equal(thrillChance(ev, { stats: { int: 5 } }), 0.6);
  assert.equal(thrillChance(ev, { stats: { int: 20 } }), 0.85);
  assert.equal(thrillChance({ ...ev, base: 0 }, { stats: {} }), 0.2);
  const U = unit(real, 'young');
  const win = sandbox('young', { rng: { pickEvent: 'thrill_market', nexts: [0.1, 0] } });
  assert.equal(land(win, { type: 'thrill', icon: '😰' }), null);
  const w = events(win, 'thrillResult')[0];
  assert.deepEqual([w.eventId, w.stat, w.chance, w.success, w.saved, w.tone], ['thrill_market', 'int', 0.52, true, null, 'good']);
  assert.ok(w.title.includes(win.c.name) && w.text && Math.abs(w.amount - ev.good.money.min * U) <= 5);
  assert.equal(win.c.money, 1000 + w.amount);
  assert.ok(win.tx.events.indexOf(w) < win.tx.events.findIndex((e) => e.type === 'moneyChanged'), 'the result comes first');
  assert.match(win.tx.logs.at(-1).text, /^😰 .* … 성공! /);
  const lose = sandbox('young', { rng: { pickEvent: 'thrill_market', nexts: [0.9] } });
  land(lose, { type: 'thrill' });
  const l = events(lose, 'thrillResult')[0];
  assert.deepEqual([l.success, l.tone, lose.c.badEvents], [false, 'bad', 1]);
  assert.ok(l.amount < 0 && lose.c.money === 1000 + l.amount);
  // a card / stat ending is on the event too
  const extra = real.events.events.find((e) => e.cls === 'thrill' && (e.good.stats || e.good.card));
  const x = sandbox(extra.eras[0], { rng: { pickEvent: extra.id, nexts: [0] } });
  land(x, { type: 'thrill' });
  const r = events(x, 'thrillResult')[0];
  assert.equal(r.eventId, extra.id);
  assert.ok(r.stats.length || r.cardId);
});

test('아슬아슬: 실손 보험 halves a bad ending, 건강 부적 cancels it, 액땜 halves; a good ending uses neither', () => {
  const bad = (cards, over = {}) => {
    const s = sandbox('young', { rng: { pickEvent: 'thrill_market', nexts: [0.9] }, setup: (c) => { c.cards = cards.map((id, i) => ({ uid: `x${i}`, id })); Object.assign(c, over); } });
    land(s, { type: 'thrill' });
    return { ...s, ev: events(s, 'thrillResult')[0] };
  };
  const plain = -bad([]).ev.amount;
  const ins = bad(['insurance']);
  assert.ok(-ins.ev.amount >= plain / 2 - 5 && -ins.ev.amount <= plain / 2 + 5, `${ins.ev.amount} of ${plain}`);
  assert.equal(ins.c.cards.length, 0);
  const shield = bad([], { chanceBuff: { id: 'lossShield' } });
  assert.ok(-shield.ev.amount < plain);
  const am = bad(['amulet']);
  assert.deepEqual([am.ev.saved, am.ev.amount, am.c.money, am.c.badEvents ?? 0, am.c.cards.length], ['amulet', 0, 1000, 0, 0]);
  assert.match(am.tx.logs.at(-1).text, /부적이 막아 줬다/);
  const good = sandbox('young', { rng: { pickEvent: 'thrill_market', nexts: [0, 0] }, setup: (c) => (c.cards = [{ uid: 'x', id: 'amulet' }, { uid: 'y', id: 'insurance' }]) });
  land(good, { type: 'thrill' });
  assert.equal(good.c.cards.length, 2);
});

test('왕하트: 우정 선물 before friends exist · 3 candidates ★2+ · a free 같이 놀기 × 2 · 「같이 살자!」 +15 %p · a bigger day at home', () => {
  const K = real.partners.heartKing;
  // ① no friends yet (중학생): a friendship gift; a plain heart only logs
  const kid = sandbox('middle');
  assert.equal(land(kid, HEART), null);
  assert.equal(kid.c.stats.charm, 4);
  assert.ok(Math.abs(kid.c.money - 1000 - K.gift.unit * unit(real, 'middle')) <= 5);
  assert.match(kid.tx.logs.at(-1).text, /^💖 왕하트!/);
  const plain = sandbox('middle');
  land(plain, { type: 'heart', grade: 1 });
  assert.deepEqual([plain.c.money, plain.c.stats.charm], [1000, 3]);
  // ② single: three candidates, ★ ≥ 2, one 찰떡궁합, a warmer start
  const single = sandbox('young');
  single.tx.rng = createRng(5);
  assert.equal(land(single, HEART), 'prompt');
  const meet = single.room.turn.pending;
  assert.deepEqual([meet.kind, meet.context.king, meet.context.candidates.length], ['meet', true, 3]);
  assert.ok(meet.context.candidates.every((p) => p.stars >= K.minStars));
  const picks = meet.options.filter((o) => o.partnerId);
  assert.ok(picks.length === 3 && picks.some((o) => o.match));
  const r = applyAction(single.room, { type: 'choose', characterId: single.c.id, promptId: meet.promptId, optionId: picks[0].id }, { rng: createRng(1), now: 1 });
  const met = r.events.find((e) => e.type === 'met');
  const start = real.partners.affection.meet + (met.match ? real.partners.affection.matchBonus : 0) + K.affection;
  assert.deepEqual([met.king, met.affection], [true, start]);
  // ③ 단짝 후보: every option free, 친밀도 × 2
  const friend = (affection) => (c) => (c.love = { candidates: [], partner: partnerOf(), affection, dates: 0 });
  const [plainDate, kingDate] = [1, 2].map((grade) => {
    const s = sandbox('young', { setup: (c) => (friend(35)(c), (c.money = 0)) });
    land(s, { type: 'heart', grade });
    return s.room.turn.pending;
  });
  assert.deepEqual([plainDate.kind, kingDate.kind, kingDate.context.king], ['date', 'date', true]);
  for (const o of kingDate.options) {
    const p = plainDate.options.find((x) => x.id === o.id);
    assert.deepEqual([o.cost, !!o.disabled, o.gain, o.king], [0, false, p.gain * 2, true], o.id);
  }
  // ④ close enough: 「같이 살자!」 with a better chance
  const [plainAsk, kingAsk] = [1, 2].map((grade) => {
    const s = sandbox('young', { setup: friend(real.partners.affection.proposeAt) });
    land(s, { type: 'heart', grade });
    return { p: s.room.turn.pending, c: s.c };
  });
  assert.deepEqual([plainAsk.p.kind, kingAsk.p.kind], ['propose', 'propose']);
  const chance = (x) => x.p.options.find((o) => o.id === 'propose').chance;
  assert.ok(Math.abs(chance(kingAsk) - Math.min(K.proposeMax, chance(plainAsk) + K.propose)) < 0.011, `${chance(plainAsk)} → ${chance(kingAsk)}`);
  assert.equal(proposeChance(kingAsk.c, real, { king: true }), chance(kingAsk));
  // ⑤ living together without a free pet place: an outing with double fun and never a bill
  const home = (grade, seed) => {
    const s = sandbox('young', { setup: (c) => Object.assign(c, { spouse: { ...partnerOf(), salary: 30, marriedTurn: 1 }, house: null, children: [] }) });
    s.tx.rng = createRng(seed);
    if (grade === 2) s.c.children = [0, 1, 2, 3].map((i) => ({ id: `ch${i}`, name: `펫${i}`, species: 'goldfish', trait: 'int', talent: 'normal', stage: 'kid', bornTurn: 1, avatar: { pet: 'goldfish' }, growth: 1, turns: 0 }));
    land(s, { type: 'heart', grade });
    return s;
  };
  for (let seed = 1; seed <= 12; seed++) {
    const s = home(2, seed);
    assert.ok(s.c.money >= 1000, 'never a cost');
    assert.ok(s.tx.logs.some((x) => x.text.startsWith('💖 왕하트!')));
    assert.ok(!events(s, 'childBorn').length, 'no free pet place');
  }
});

// ---------- old saves, final race ----------

test('boards from before the tile families still play: money / loss / event tiles; a landing carries the grade of the new ones', () => {
  const room = structuredClone(BASE);
  const era = room.board.eras[0];
  const id = room.turn.order[room.turn.currentIndex];
  const go = (tile, over = {}) => {
    const r = plainEra(structuredClone(room), 0, tile);
    Object.assign(r.characters.find((c) => c.id === id), { money: 500, ...over });
    return applyAction(r, { type: 'spin', characterId: id }, { rng: fixedRng({ ints: [2] }), now: 1 });
  };
  assert.ok(era.loop);
  const money = (r) => r.room.characters.find((c) => c.id === id).money;
  assert.equal(money(go({ type: 'money', amount: 40 })), 540);
  assert.equal(money(go({ type: 'loss', amount: 40 })), 460);
  const ev = go({ type: 'event' });
  assert.ok(ev.events.some((e) => e.type === 'landed' && e.tileType === 'event' && e.grade === null));
  const star = go({ type: 'star', grade: 3, amount: 90 });
  const l = star.events.find((e) => e.type === 'landed');
  assert.deepEqual([l.tileType, l.grade, l.cutin, l.lineTag, money(star)], ['star', 3, true, 'star_king', 590]);
  assert.equal(go({ type: 'star', grade: 1, amount: 10 }).events.find((e) => e.type === 'landed').cutin, false);
});

test('final race: the 🚗 item drives past a 운없음 tile like past the old 지출 tile', () => {
  const room = structuredClone(BASE);
  const last = room.board.eras.length - 1;
  toEra(room, last);
  plainEra(room, last);
  const id = room.turn.order[room.turn.currentIndex];
  const c = room.characters.find((x) => x.id === id);
  Object.assign(c, { money: 500, items: ['car'], careerDone: true, military: { status: 'done', turnsLeft: 0 }, job: { id: 'chef', rank: 1, exp: 0, injured: 0 }, clubAsked: true, schoolMet: true });
  const tile = room.board.eras[last].tiles[3];
  room.board.eras[last].tiles[3] = { id: tile.id, type: 'unlucky', label: '병원비', icon: '💀', amount: 60 };
  const r = applyAction(room, { type: 'spin', characterId: id }, { rng: fixedRng({ ints: [3] }), now: 1 });
  assert.deepEqual([r.events.find((e) => e.type === 'seniorItem').use, r.room.characters.find((x) => x.id === id).position.index], ['dodge', 4]);
});

// ---------- presentation, CPU ----------

test('presentation + MC: a 아슬아슬 result speaks (win / lose lines, MC thrillWin / thrillLose), a 부적 save stays quiet', () => {
  const room = structuredClone(BASE);
  const c = room.characters[0];
  const run = (over, data = real) => {
    const batch = [{ type: 'landed', charId: c.id, tileType: 'thrill', grade: null, tileId: 'young:main:3' }, { type: 'thrillResult', charId: c.id, eventId: 'thrill_quiz', title: 't', text: 'x', stat: 'int', chance: 0.5, success: true, amount: 40, stats: [], cardId: null, saved: null, ...over }];
    decorateEvents(batch, { room, data, seed: 3 });
    const mc = [];
    for (let seed = 0; seed < 12; seed++) {
      const copy = structuredClone(batch);
      copy.forEach((e) => ['mc', 'mcKey', 'mcWeight'].forEach((k) => delete e[k]));
      attachMc(copy, { room: { ...structuredClone(room), mcState: undefined, config: { ...room.config, mcFrequency: 'many' } }, data, seed });
      mc.push(...copy.map((e) => e.mcKey).filter(Boolean));
    }
    return { ev: batch[1], landed: batch[0], mc: [...new Set(mc)] };
  };
  for (const data of [real, chiikawa]) {
    const win = run({}, data);
    assert.deepEqual([win.landed.cutin, win.ev.cutin, win.ev.lineTag, win.mc], [false, true, 'thrill_win', ['thrillWin']]);
    assert.ok(win.ev.line && !/[{}]/.test(win.ev.line), win.ev.line);
    const lose = run({ success: false, amount: -30 }, data);
    assert.deepEqual([lose.ev.tone, lose.ev.lineTag, lose.mc], ['bad', 'thrill_lose', ['thrillLose']]);
    assert.deepEqual(run({ success: false, amount: 0, saved: 'amulet' }, data).mc, []);
  }
  const tags = real.lines.tags;
  assert.deepEqual(['star_king', 'king_heart', 'thrill_win', 'thrill_lose', 'unlucky'].map((t) => tags[t].length >= 5), Array(5).fill(true));
});

test('CPU: red > orange > yellow star > 아슬아슬 > 운없음, 왕하트 > 하트 (skill-roulette aim scores)', () => {
  const room = structuredClone(BASE);
  const eraIndex = room.board.eras.findIndex((e) => e.id === 'young');
  toEra(room, eraIndex);
  const c = room.characters[0];
  const score = (tile) => cpuAimScores(plainEra(structuredClone(room), eraIndex, tile), c.id, real, { level: 'hard', personality: 'normal' })[2];
  const order = [{ type: 'star', grade: 3 }, { type: 'star', grade: 2 }, { type: 'star', grade: 1 }, { type: 'thrill' }, { type: 'unlucky' }].map(score);
  assert.deepEqual([...order].sort((a, b) => b - a), order);
  assert.ok(new Set(order).size === order.length);
  assert.ok(score({ type: 'star', grade: 1, amount: 200 }) > score({ type: 'star', grade: 3 }), 'the amount on the tile counts');
  assert.ok(score({ type: 'heart', grade: 2 }) > score({ type: 'heart' }));
});
