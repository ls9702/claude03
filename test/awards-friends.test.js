// Content additions, area C: 올해의 특별상 (awards drawn per game: plan, announcement, secret ones, replacement of awards
// nobody won, the legacy list of older games, record counters) and 친구 사건 (star events with friends: every kind, the
// cap of everybody events, votes, self-votes, two-character games, CPU answers).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gameData } from '../server/data/index.js';
import { applyAction, endGame, startGame } from '../server/game/engine.js';
import { addCharacter, joinRoom } from '../server/game/lobby.js';
import { awardPool, computeAwards, fixedAwards, legacyAwards, planRules } from '../server/game/awards.js';
import { createTx, netWorth } from '../server/game/effects.js';
import { cpuAnswer } from '../server/game/cpu.js';
import { FRIEND_KINDS, GROUP_EVENT_MAX, GROUP_KINDS, friendsOf } from '../server/game/friends.js';
import { hasFullRecord, trackRecords } from '../server/game/highlights.js';
import { ERA_HOOKS, EVENT_KINDS, runHooks } from '../server/game/hooks.js';
import { decorateEvents } from '../server/game/presentation.js';
import { optionsFor } from '../server/game/prompts.js';
import { createRng } from '../server/game/rng.js';
import { viewFor } from '../server/game/view.js';
import { dataForWorld, roomData } from '../server/game/world.js';
import { toEra, makeRoom } from './helpers.js';

const real = gameData();
const cw = dataForWorld('chiikawa', real);

function started({ n = 4, mode = 'lifetime', world = 'real', seed = 7, now = 0 } = {}) {
  let room = makeRoom({ seed });
  room.config = { ...room.config, mode, world, startingMoney: 500 };
  for (const p of ['A', 'B']) room = joinRoom(room, p, `플레이어${p}`, 0).room;
  for (let i = 0; i < n; i++) room = addCharacter(room, i % 2 ? 'B' : 'A', { name: ['단비', '찬', '보라', '준', '한별'][i] }, 0).room;
  const r = startGame(room, { now, rng: createRng(seed) });
  assert.ok(r.room, r.error);
  return r;
}
const ch = (room, id) => room.characters.find((c) => c.id === id);
const only = (events, type) => events.filter((e) => e.type === type);
const err = (fn, status, re) => assert.throws(fn, (e) => e.status === status && re.test(e.message));
const eventOf = (data, kind) => data.events.events.find((e) => e.kind === kind);
/** A friend event at the current character of a room in `era` (young = 4), like an event tile draws it. */
function meet(kind, { era = 4, room = null, patch = null, seed = 5, ...opts } = {}) {
  const r = room ?? structuredClone(started(opts).room);
  if (!room) toEra(r, era);
  patch?.(r);
  const data = roomData(r);
  const c = ch(r, r.turn.order[r.turn.currentIndex]);
  const tx = createTx(r, { rng: createRng(seed), now: 1, data });
  const ev = eventOf(data, kind);
  const can = EVENT_KINDS[kind].can(tx, c, ev);
  const before = Object.fromEntries(r.characters.map((x) => [x.id, structuredClone(x)]));
  const opened = can ? EVENT_KINDS[kind].run(tx, c, ev) : null;
  if (opened) Object.assign(r.turn, { spun: true, duelChecked: true });
  return { room: r, tx, c, ev, can, opened, before, data, events: tx.events };
}
/** Answer an open prompt for everybody it waits for; `pick(charId, prompt)` → option id. */
function answer(room, pick) {
  let out = { room, events: [] };
  const p = room.turn.pending;
  for (const id of p.forCharacterIds) out = applyAction(out.room, { type: 'choose', characterId: id, promptId: p.promptId, optionId: pick(id, p) }, { now: 2, rng: createRng(9) });
  return out;
}

// ---------- 올해의 특별상 ----------

test('awards.json plan: pools per mode, every drawn award has a hint, the bonuses are small and mostly shared', () => {
  for (const [world, data] of [['real', real], ['chiikawa', cw]]) {
    const defs = data.awards.awards;
    const byId = Object.fromEntries(defs.map((d) => [d.id, d]));
    assert.equal(planRules(data, 'lifetime').drawn, 4);
    assert.deepEqual([planRules(data, 'kids').drawn, planRules(data, 'kids').bonusMult, planRules(data, 'kids').announceEra], [5, 0.5, 'middle']);
    assert.deepEqual([planRules(data, 'lifetime').announceEra, planRules(data, 'adult').announceEra], ['young', 'start']);
    assert.deepEqual(fixedAwards(data, 'lifetime'), ['career', 'treasure_king', 'landlord'], world);
    assert.deepEqual(fixedAwards(data, 'kids'), []);
    for (const mode of ['lifetime', 'adult', 'kids']) {
      const pool = awardPool(data, mode);
      assert.ok(pool.length >= planRules(data, mode).drawn + 4, `${world} ${mode}: ${pool.length}`);
      for (const id of pool) assert.ok(byId[id].hint && byId[id].bonus >= 40 && byId[id].bonus <= 120, id);
    }
    for (const id of data.awards.legacy) assert.ok(byId[id], `legacy ${id}`);
    assert.equal(new Set(defs.map((d) => d.name)).size, defs.length);
  }
  assert.ok(awardPool(cw, 'lifetime').includes('hunt_king') && !awardPool(real, 'lifetime').includes('hunt_king'));
});

test('startGame draws the plan (seeded): 2 announced + 2 secret; the view hides both until they are news', () => {
  const { room, events } = started();
  const plan = room.awardPlan;
  assert.deepEqual([plan.announced.length, plan.secretCount, plan.announcedAt], [2, 2, null]);
  assert.deepEqual([...plan.announced, ...plan.order].sort(), awardPool(real, 'lifetime').sort(), 'announced + the shuffled rest = the pool');
  assert.deepEqual(started().room.awardPlan, plan, 'the same seed, the same plan');
  assert.ok([1, 2, 3].some((seed) => started({ seed }).room.awardPlan.announced.join() !== plan.announced.join()));
  assert.equal(only(events, 'awardsAnnounced').length, 0, 'lifetime: 청년');
  const hidden = JSON.stringify(viewFor(room, 'A').awardPlan);
  assert.deepEqual(viewFor(room, 'A').awardPlan, { fixed: plan.fixed, announced: [], secretCount: 2 });
  assert.ok(![...plan.announced, ...plan.order].some((id) => hidden.includes(id)), 'no drawn id leaks');

  // the era transition into 청년 announces (once)
  const tx = createTx(structuredClone(room), { rng: createRng(1), now: 5, data: real });
  runHooks(ERA_HOOKS, tx, 'high', tx.room.characters);
  assert.equal(tx.events.length, 0);
  runHooks(ERA_HOOKS, tx, 'young', tx.room.characters);
  runHooks(ERA_HOOKS, tx, 'young', tx.room.characters);
  const [ev, ...more] = only(tx.events, 'awardsAnnounced');
  assert.equal(more.length, 0);
  assert.deepEqual(ev.awards.map((a) => a.id), plan.announced);
  assert.ok(ev.awards.every((a) => a.name && a.icon && a.hint && a.bonus > 0));
  assert.equal(ev.secretCount, 2);
  assert.ok(!plan.order.some((id) => JSON.stringify(tx.events).includes(`"${id}"`)), 'the secret ids never go out');
  assert.deepEqual(viewFor(tx.room, 'A').awardPlan.announced, plan.announced);
  // an MC studio moment for everybody, with both names
  decorateEvents(tx.events, { room: tx.room, data: real, seed: 3 });
  assert.deepEqual([ev.cutin, ev.lineTag, ev.mcKey, ev.mcStudio, ev.tone], [true, 'award_news', 'awardNews', true, 'result']);
  assert.ok(ev.line && !/\{\w+\}/.test(ev.line));
  const spoken = Array.from({ length: 12 }, (_, seed) => decorateEvents([{ type: 'awardsAnnounced', awards: ev.awards, secretCount: 2 }], { room: structuredClone(tx.room), data: real, seed })[0].mc).flat();
  assert.ok(spoken.some((l) => l.line.includes(ev.awards.map((a) => a.name).join('·'))), 'the names joined with ·');
  assert.ok(spoken.every((l) => !/\{\w+\}/.test(l.line)));
});

test('adult mode announces at the start, kids mode draws five half-price awards and announces at 중학생', () => {
  const adult = started({ mode: 'adult' });
  const ev = only(adult.events, 'awardsAnnounced')[0];
  assert.deepEqual(ev.awards.map((a) => a.id), adult.room.awardPlan.announced);
  assert.notEqual(adult.room.awardPlan.announcedAt, null);
  const kids = started({ mode: 'kids' }).room;
  assert.deepEqual([kids.awardPlan.fixed, kids.awardPlan.announced.length + kids.awardPlan.secretCount], [[], 5]);
  const tx = createTx(kids, { rng: createRng(1), now: 5, data: real });
  runHooks(ERA_HOOKS, tx, 'middle', kids.characters);
  for (const a of tx.events[0].awards) {
    const full = real.awards.awards.find((d) => d.id === a.id).bonus;
    assert.ok(a.bonus % 5 === 0 && Math.abs(a.bonus - full / 2) <= 2.5, `${a.id}: ${a.bonus}`);
  }
});

/** A room whose characters look finished, with a hand-made plan. */
function resultRoom(plan, patches) {
  const room = structuredClone(started({ n: patches.length }).room);
  room.awardPlan = { fixed: [], announced: [], order: [], secretCount: 0, announcedAt: 3, ...plan };
  room.characters.forEach((c, i) => {
    const { record, ...rest } = patches[i];
    Object.assign(c, { children: [], stats: { int: 1, str: 1, charm: 1, luck: 1 }, place: i + 1 }, rest);
    Object.assign(c.record, record);
  });
  return room;
}

test('computeAwards with a plan: fixed + announced + secret; an award nobody won is replaced by the next in the order', () => {
  const room = resultRoom({ fixed: ['career', 'landlord'], announced: ['ten_king', 'job_hopper'], order: ['lucky', 'gift_king', 'charm_king', 'traveller', 'comfort'], secretCount: 2 }, [
    { record: { tens: 3, gifts: 2 }, house: { id: 'villa', price: 1, value: 700 } },
    { record: { tens: 3, trips: 4 }, stats: { int: 1, str: 1, charm: 7, luck: 1 } },
    { record: { tens: 1, trips: 4, unluckyTiles: 5 } },
  ]);
  const [a, b, c] = room.characters;
  const rows = computeAwards(room, real);
  // career / job_hopper / lucky have no winner → one fixed, one announced, 2 + 1 secret ones from the order
  assert.deepEqual(rows.map((r) => [r.id, r.kind]), [['landlord', 'fixed'], ['ten_king', 'announced'], ['gift_king', 'secret'], ['charm_king', 'secret'], ['traveller', 'secret']]);
  const by = Object.fromEntries(rows.map((r) => [r.id, r]));
  const bonus = (id) => real.awards.awards.find((d) => d.id === id).bonus;
  assert.deepEqual([by.ten_king.charIds, by.ten_king.bonus, by.ten_king.value], [[a.id, b.id], Math.floor(bonus('ten_king') / 2), 3], 'a tie shares the money');
  assert.deepEqual([by.traveller.charIds, by.gift_king.charIds, by.charm_king.charIds], [[b.id, c.id], [a.id], [b.id]]);
  assert.equal(by.landlord.bonus, bonus('landlord'));
  // ended by the host before the announcement: those awards are news too
  room.awardPlan.announcedAt = null;
  assert.equal(computeAwards(room, real).find((r) => r.id === 'ten_king').kind, 'secret');
  // the whole order used up → simply fewer awards
  room.awardPlan.order = ['lucky'];
  assert.deepEqual(computeAwards(room, real).map((r) => r.id), ['landlord', 'ten_king']);
});

test('a room without a plan (older saves) gets the old award list at the old prices; its record counters are filled in', () => {
  const room = resultRoom({}, [{ record: { luckWin: 40 }, children: [{}, {}] }, { children: [{}, {}] }]);
  delete room.awardPlan;
  delete room.groupEvents;
  for (const k of ['tens', 'gifts', 'trips', 'salarySum']) delete room.characters[0].record[k];
  assert.equal(viewFor(room, 'A').awardPlan, null);
  const old = Object.fromEntries(legacyAwards(real).map((d) => [d.id, d]));
  assert.deepEqual([old.dabok.bonus, old.career.bonus, old.landlord.bonus, old.max_level.tie], [100, 150, 80, 'qualify']);
  const rows = computeAwards(room, real);
  assert.deepEqual(rows.map((r) => [r.id, r.bonus, r.charIds.length]), [['dabok', 100, 2], ['lucky', 100, 1]]);
  assert.ok(rows.every((r) => !('kind' in r)));
  // the next action completes the records and keeps the room without a plan
  const next = applyAction(room, { type: 'spin', characterId: room.turn.order[room.turn.currentIndex] }, { now: 5, rng: createRng(4) }).room;
  assert.ok(next.characters.every(hasFullRecord));
  assert.deepEqual([next.awardPlan, next.groupEvents], [undefined, 0]);
});

test('record counters behind the awards: 10s, unlucky tiles, gifts, trips, play dates, cards, salary, ramen, duels, remodels', () => {
  const room = structuredClone(started({ world: 'chiikawa' }).room);
  const [a, b, c, d] = room.characters;
  const base = structuredClone(a.record);
  trackRecords(room, [
    { type: 'spun', charId: a.id, value: 10 },
    { type: 'spun', charId: a.id, value: 9, steps: 10 },
    { type: 'landed', charId: a.id, tileType: 'unlucky' },
    { type: 'landed', charId: a.id, tileType: 'thrill' },
    { type: 'gift', charId: a.id, fromId: a.id, toId: b.id, money: 10, family: false },
    { type: 'moneyChanged', charId: a.id, delta: -10, reason: 'gift', to: b.id, money: 100, debt: 0 }, // the same present
    { type: 'gift', charId: a.id, fromId: a.id, toId: d.id, money: 10, family: false }, // a second one this turn
    { type: 'moneyChanged', charId: a.id, delta: -1, reason: 'gift', to: d.id, money: 99, debt: 0 },
    { type: 'gift', charId: c.id, fromId: c.id, toId: a.id, money: 1, family: true }, // one's own family
    { type: 'moneyChanged', charId: c.id, delta: -1, reason: 'gift', to: a.id, money: 99, debt: 0 },
    { type: 'friendEvent', charId: a.id, eventId: 'friend_thanks', kind: 'thanks', results: [{ charId: a.id, amount: 40, role: 'giver' }, { charId: b.id, amount: 40, role: 'receiver' }] },
    { type: 'dated', charId: a.id },
    { type: 'submapResult', charId: a.id, submap: 'temple', result: 'train' },
    { type: 'submapResult', charId: a.id, submap: 'reversal', result: 'lottoLose' },
    { type: 'cardUsed', charId: a.id, cardId: 'taxi' },
    { type: 'cardUsed', charId: a.id, cardId: 'insurance', auto: true },
    { type: 'moneyChanged', charId: a.id, delta: 70, reason: 'salary', money: 100, debt: 0 },
    { type: 'log', charId: a.id, text: '…', eventId: 'ramen_bowl' },
    { type: 'duelResult', charId: a.id, targetId: b.id, winnerId: b.id, draw: false },
    { type: 'remodelResult', charId: a.id },
  ]);
  const got = Object.fromEntries(['tens', 'unluckyTiles', 'gifts', 'trips', 'plays', 'cardsUsed', 'salarySum', 'ramen', 'duels', 'duelWins', 'remodels'].map((k) => [k, a.record[k] - base[k]]));
  assert.deepEqual(got, { tens: 1, unluckyTiles: 1, gifts: 2, trips: 1, plays: 1, cardsUsed: 1, salarySum: 70, ramen: 1, duels: 1, duelWins: 0, remodels: 1 });
  assert.deepEqual([b.record.duels, b.record.duelWins, b.record.gifts], [1, 1, 0]);
  assert.deepEqual([c.record.tens, c.record.gifts, d.record.duels], [0, 0, 0]);
  trackRecords(room, [{ type: 'log', charId: b.id }, { type: 'moneyChanged', charId: b.id, delta: -10, reason: 'gift', to: a.id, money: 9, debt: 0 }]);
  assert.equal(b.record.gifts, 1, '생일 선물');
});

test('a forced end pays the plan: fixed / secret rows with their kind, Σ = the ranking column', () => {
  const room = structuredClone(started().room);
  room.characters[0].house = { id: 'villa', price: 700, value: 735, boughtTurn: 1 };
  room.characters[1].stats.int = 9;
  room.awardPlan.order = ['int_king', ...room.awardPlan.order.filter((x) => x !== 'int_king')];
  room.awardPlan.announced = room.awardPlan.announced.filter((x) => x !== 'int_king');
  const done = endGame(room, { now: 9 }).room;
  const res = done.result;
  assert.deepEqual(res.awards.map((x) => [x.id, x.kind]).slice(0, 2), [['landlord', 'fixed'], ['int_king', 'secret']]);
  for (const r of res.ranking) assert.equal(r.awards, res.awards.filter((x) => x.charIds.includes(r.charId)).reduce((s, x) => s + x.bonus, 0));
});

// ---------- 친구 사건 ----------

test('events: the six friend kinds exist in both worlds with their own texts, never carry harmful amounts', () => {
  for (const kind of FRIEND_KINDS) {
    const [a, b] = [eventOf(real, kind), eventOf(cw, kind)];
    assert.ok(a && b && EVENT_KINDS[kind], kind);
    assert.deepEqual([a.id, a.cls, a.weight], [b.id, 'star2', 0.8]);
    assert.notEqual(a.title, b.title, `${kind}: a 🐹 title`);
    assert.notEqual(a.done, b.done);
    for (const e of [a, b]) for (const t of [e.text, e.done, e.alone, e.broke, e.ask]) assert.ok(!t || !/\{(?!name|target)\w+\}/.test(t), `${kind}: ${t}`);
    assert.ok((a.price ?? 0) <= 30 && (a.max ?? 0) <= 30 && (a.amount ?? 0) <= 60, 'nobody loses a lot because of a friend');
  }
  assert.equal(eventOf(real, 'visit').eras.includes('high'), false);
});

test('고마운 친구: pick a friend → both get bank money, the friend 매력 +1; friendEvent first, then the money', () => {
  const m = meet('thanks');
  assert.equal(m.opened, true);
  const p = m.room.turn.pending;
  assert.deepEqual([p.kind, p.simultaneous, p.forCharacterIds], ['friendPick', false, [m.c.id]]);
  assert.deepEqual(p.options.map((o) => o.targetId), friendsOf(m.room, m.c).map((x) => x.id));
  assert.ok(p.options.every((o) => o.id === `friend:${o.targetId}` && o.name && o.desc) && p.text.includes(m.c.name));
  const friend = p.options.at(-1).targetId;
  const { room, events } = answer(m.room, () => `friend:${friend}`);
  const i = events.findIndex((e) => e.type === 'friendEvent');
  const fe = events[i];
  assert.deepEqual([fe.kind, fe.eventId, fe.charId, fe.targetId, fe.votes], ['thanks', 'friend_thanks', m.c.id, friend, null]);
  assert.deepEqual(fe.results, [{ charId: m.c.id, amount: 40, stats: [], role: 'giver' }, { charId: friend, amount: 40, stats: [{ stat: 'charm', delta: 1 }], role: 'receiver' }]);
  assert.deepEqual([fe.cutin, fe.lineTag, fe.tone, fe.scene, fe.mcKey ?? 'friendEvent'], [true, 'friend_thanks', 'love', 'park', 'friendEvent']);
  const next = events.slice(i + 1, i + 5).map((e) => [e.type, e.reason ?? null]);
  assert.deepEqual(next, [['moneyChanged', 'friendEvent'], ['moneyChanged', 'friendEvent'], ['statChanged', 'friendEvent'], ['log', null]]);
  assert.equal(ch(room, friend).money, m.before[friend].money + 40);
  assert.equal(only(events, 'promptResolved').length, 0, 'the friendEvent is the anchor');
  assert.match(only(events, 'log')[0].text, /💝 고마운 친구: .*고맙다는 말.*\+40만원/);
  // the kids eras: smaller presents
  const kid = meet('thanks', { era: 1 });
  assert.equal(answer(kid.room, () => kid.room.turn.pending.defaultOptionId).events.find((e) => e.type === 'friendEvent').results[0].amount, 10);
});

test('칭찬 릴레이: everybody names one other; most votes win (tie → the poorer); a self-vote is refused; votes are counts only', () => {
  const m = meet('praise', { patch: (r) => r.characters.forEach((x, i) => (x.money = 300 + i * 100)) });
  const p = m.room.turn.pending;
  assert.deepEqual([p.kind, p.simultaneous, p.context.notSelf, p.defaultOptionId], ['friendAll', true, true, 'random']);
  const ids = p.forCharacterIds;
  assert.equal(ids.length, 4);
  err(() => applyAction(m.room, { type: 'choose', characterId: ids[0], promptId: p.promptId, optionId: `friend:${ids[0]}` }, { now: 2 }), 409, /자기 자신은 고를 수 없어요/);
  assert.deepEqual(optionsFor(p, ids[0]).map((o) => o.id), [...ids.slice(1).map((x) => `friend:${x}`), 'random']);
  // 2 : 2 → the poorer one
  const poor = [...ids].sort((x, y) => netWorth(ch(m.room, x)) - netWorth(ch(m.room, y)));
  const { room, events } = answer(m.room, (id) => (id === poor[0] || id === poor[2] ? `friend:${poor[1]}` : `friend:${poor[0]}`));
  const fe = events.find((e) => e.type === 'friendEvent');
  assert.deepEqual(fe.votes, { [poor[0]]: 2, [poor[1]]: 2 });
  assert.deepEqual(fe.results, [{ charId: poor[0], amount: 30, stats: [{ stat: 'charm', delta: 2 }], role: 'winner' }]);
  assert.equal(fe.targetId, poor[0] === m.c.id ? null : poor[0]);
  assert.ok(events.filter((e) => e.type === 'chose').every((e) => !('optionId' in e)), 'who named whom stays secret');
  assert.equal(room.groupEvents, 1);
  // 「아무나」 from everybody and a timeout: seeded votes for somebody else, always one winner
  const r2 = meet('praise');
  const out = applyAction(r2.room, { type: 'timeout', actor: { admin: true } }, { now: 9e9 });
  const fe2 = out.events.find((e) => e.type === 'friendEvent');
  assert.equal(Object.values(fe2.votes).reduce((a, b) => a + b, 0), 4);
  assert.equal(fe2.results.length, 1);
});

test('병문안: only with an injured friend; the friend heals at once and loses the injury card, the visitor gets bank money', () => {
  assert.equal(meet('visit').can, false, 'nobody is hurt');
  const hurt = (r) => {
    const x = friendsOf(r, ch(r, r.turn.order[r.turn.currentIndex]))[1];
    x.job = { id: 'soccer', rank: 1, exp: 0, injured: 2 };
    x.cards = [{ uid: 'k90', id: 'injury' }];
  };
  const m = meet('visit', { patch: hurt });
  const p = m.room.turn.pending;
  assert.equal(p.options.length, 1, 'only the injured one');
  const friend = p.options[0].targetId;
  const { room, events } = answer(m.room, () => p.options[0].id);
  const fe = events.find((e) => e.type === 'friendEvent');
  assert.deepEqual([fe.kind, fe.targetId, fe.results[0].amount, fe.scene, fe.lineTag], ['visit', friend, 60, 'hospital', 'friend_visit']);
  assert.equal(ch(room, friend).job.injured, 0);
  assert.ok(!ch(room, friend).cards.some((k) => k.id === 'injury'));
  assert.equal(only(events, 'cardLost')[0]?.reason, 'healed');
});

test('사다리 타기: one loser treats the others, ≤ 30만원, never into debt, money only moves between characters', () => {
  for (let seed = 1; seed <= 24; seed++) {
    const m = meet('ladder', { seed, patch: (r) => r.characters.forEach((x, i) => (x.money = [500, 20, 0, 7][i])) });
    assert.equal(m.opened, false, 'no prompt');
    const fe = only(m.events, 'friendEvent')[0];
    const loser = fe.results.find((r) => r.role === 'loser');
    assert.equal(fe.targetId, loser.charId);
    assert.notEqual(loser.charId, m.c.id, 'a star never costs its visitor');
    assert.equal(fe.results.reduce((s, r) => s + r.amount, 0), 0, 'the bank is not involved');
    assert.ok(-loser.amount <= Math.min(30, m.before[loser.charId].money));
    assert.deepEqual(m.room.characters.map((x) => x.debt), [0, 0, 0, 0]);
    assert.equal(m.room.characters.reduce((s, x) => s + x.money, 0), 527);
    if (!loser.amount) assert.match(fe.text, /지갑이 텅/);
    assert.ok(!/\{\w+\}/.test(fe.text));
  }
  assert.equal(meet('ladder').room.groupEvents ?? 0, 0, 'no everybody event');
});

test('다 같이 여행: at least two pay and gain 매력 + 운; alone nobody goes; without the money 「같이 간다」 counts as staying', () => {
  const m = meet('trip');
  const p = m.room.turn.pending;
  assert.deepEqual([p.options.map((o) => o.id), p.defaultOptionId, p.options[0].price], [['join', 'stay'], 'stay', 30]);
  const [a, b, c] = p.forCharacterIds;
  const { room, events } = answer(m.room, (id) => ([a, b].includes(id) ? 'join' : 'stay'));
  const fe = events.find((e) => e.type === 'friendEvent');
  assert.deepEqual(fe.results.filter((r) => r.role === 'traveller').map((r) => [r.charId, r.amount, r.stats.length]), [[a, -30, 2], [b, -30, 2]]);
  assert.equal(ch(room, a).money, m.before[a].money - 30);
  assert.equal(ch(room, c).money, m.before[c].money);
  assert.equal(fe.lineTag, 'friend_trip');
  const lone = meet('trip');
  const r1 = answer(lone.room, (id) => (id === lone.c.id ? 'join' : 'stay'));
  const f1 = r1.events.find((e) => e.type === 'friendEvent');
  assert.ok(f1.results.every((r) => r.amount === 0 && r.role === 'stay') && f1.lineTag === 'friend');
  assert.equal(ch(r1.room, lone.c.id).money, lone.before[lone.c.id].money);
  const broke = meet('trip', { patch: (r) => r.characters.forEach((x, i) => (x.money = i ? 10 : 200)) });
  assert.ok(answer(broke.room, () => 'join').events.find((e) => e.type === 'friendEvent').results.every((r) => r.role === 'stay'), 'only one can pay → no trip');
});

test('비밀 산타: everybody gets one present from the bank', () => {
  const m = meet('santa');
  const fe = only(m.events, 'friendEvent')[0];
  assert.equal(m.opened, false);
  assert.deepEqual(fe.results.map((r) => r.charId).sort(), m.room.characters.map((x) => x.id).sort());
  assert.ok(fe.results.every((r) => r.amount === 20 && r.role === 'receiver') && fe.targetId === null);
});

test('everybody events happen at most twice a game (생일 파티 counts); finished characters are left out; alone nothing happens', () => {
  const m = meet('praise', { patch: (r) => (r.groupEvents = GROUP_EVENT_MAX) });
  assert.equal(m.can, false);
  for (const kind of GROUP_KINDS) {
    assert.equal(meet(kind, { patch: (r) => (r.groupEvents = GROUP_EVENT_MAX) }).can, false, kind);
    assert.equal(meet(kind).room.groupEvents, 1, kind);
  }
  assert.equal(meet('thanks', { patch: (r) => (r.groupEvents = GROUP_EVENT_MAX) }).can, true, 'small ones are not capped');
  const two = meet('thanks', { patch: (r) => r.characters.slice(2).forEach((x) => (x.finished = true)) });
  assert.equal(two.room.turn.pending.options.length, 1);
  const alone = (r) => r.characters.forEach((x) => (x.finished = x.id !== r.turn.order[r.turn.currentIndex]));
  for (const kind of FRIEND_KINDS) assert.equal(meet(kind, { patch: alone }).can, false, kind);
  const quiet = meet('groupGift', { patch: alone });
  assert.deepEqual([quiet.opened, quiet.room.groupEvents], [false, 0]);
  assert.match(quiet.events[0].text, /혼자 조용히/);
});

test('two-character games: every kind works; the CPU answers with a legal option at every level', () => {
  for (const world of ['real', 'chiikawa']) {
    for (const kind of FRIEND_KINDS) {
      const hurt = (r) => r.characters.forEach((x) => (x.job = { id: Object.keys(roomData(r).props.jobProps)[0], rank: 1, exp: 0, injured: 1 }));
      const m = meet(kind, { n: 2, world, patch: hurt });
      assert.equal(m.can, true, kind);
      if (!m.opened) continue;
      const p = m.room.turn.pending;
      for (const level of ['easy', 'normal', 'hard']) {
        for (const personality of ['cautious', 'normal', 'bold']) {
          for (const id of p.forCharacterIds) {
            const pick = cpuAnswer(m.room, id, m.data, { level, personality });
            assert.ok(optionsFor(p, id).some((o) => o.id === pick), `${kind} ${level} ${personality}: ${pick}`);
          }
        }
      }
      const { events, room } = answer(m.room, (id) => optionsFor(p, id)[0].id);
      const fe = events.find((e) => e.type === 'friendEvent');
      assert.ok(fe && !/\{\w+\}/.test(fe.text) && fe.line && !/\{\w+\}/.test(fe.line), `${world} ${kind}`);
      assert.equal(room.status, 'playing');
    }
  }
});

test('CPUs keep their money: nobody below 100만원 pays for a trip; a friend event never bankrupts anyone', () => {
  const m = meet('trip', { patch: (r) => r.characters.forEach((x) => (x.money = 60)) });
  const p = m.room.turn.pending;
  for (const level of ['easy', 'normal', 'hard']) for (const id of p.forCharacterIds) assert.equal(cpuAnswer(m.room, id, m.data, { level }), 'stay');
});
