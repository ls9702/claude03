// Content additions D — 월급날 남은 칸 보너스 (flow.js), 같은 칸에서 만나면 한판 (duel.js: conditions, the three games, false starts,
// timeout, cheers, masking, CPUs, a restored save, HTTP) and 빠른 인생 (config preset + multipliers).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gameData } from '../server/data/index.js';
import { dataForWorld } from '../server/game/world.js';
import { applyAction, startGame } from '../server/game/engine.js';
import { duelLimit, duelOpponents, duelWinner, nextDuelGame, openDuel } from '../server/game/duel.js';
import { bankGain, overBonusPer, paceCfg, paceOf, payOverBonus } from '../server/game/flow.js';
import { createTx } from '../server/game/effects.js';
import { createRng } from '../server/game/rng.js';
import { effectsFor } from '../server/game/news.js';
import { expNeeded, jobDef } from '../server/game/jobs.js';
import { startMilitary } from '../server/game/growth.js';
import { defaultRoomConfig, pacesMeta, validateRoomConfig } from '../server/game/config.js';
import { optionsFor } from '../server/game/prompts.js';
import { cpuDecide } from '../server/game/cpu.js';
import { addCharacter, addCpuCharacter, joinRoom } from '../server/game/lobby.js';
import { adminSummary, viewFor } from '../server/game/view.js';
import { GameRunner } from '../server/store/gameRunner.js';
import { startServer } from '../server/index.js';
import { playCpuGame } from '../scripts/cpu-game.js';
import { httpCall, makeRoom, plainEra, tempDir, toEra } from './helpers.js';

const data = gameData();
const DUEL = data.balance.duel;
const YOUNG = 4; // era index in lifetime mode

function started({ chars = [['A', 'A1'], ['B', 'B1'], ['C', 'C1']], seed = 7, config = {}, cpus = 0, world = null } = {}) {
  let room = makeRoom({ seed });
  room.config = { ...room.config, ...config, allowCpu: cpus > 0, ...(world ? { world } : {}) };
  for (const p of new Set(chars.map((x) => x[0]))) room = joinRoom(room, p, `플레이어${p}`, 0).room;
  for (const [owner, name] of chars) room = addCharacter(room, owner, { name }, 0).room;
  for (let i = 0; i < cpus; i++) room = addCpuCharacter(room, { personality: 'normal' }, 0).room;
  const r = startGame(room, { now: 0 });
  assert.equal(r.ok, true, r.error);
  return r.room;
}
const cur = (room) => room.turn.order[room.turn.currentIndex];
const ch = (room, id) => room.characters.find((c) => c.id === id);
const expect = (fn, status, re) => assert.throws(fn, (e) => e.status === status && (!re || re.test(e.message)), `expected ${status}${re ? ` ${re}` : ''}`);
const rngOf = ({ ints = [], nexts = [] } = {}) => ({ next: () => (nexts.length ? nexts.shift() : 0.99), int: (a) => (ints.length ? ints.shift() : a), pick: (l) => l[0], weighted: (l) => l[0], get state() { return 77; } });
const act = (room, action, rng = {}, now = 1000) => applyAction(room, action, { rng: rngOf(rng), now });

/** 청년 with plain 돈 tiles, every adult decision done; `a` = the current character, everybody 3 tiles ahead of it. */
function meeting(opts = {}) {
  const room = structuredClone(started(opts));
  toEra(room, YOUNG, { round: 5 });
  plainEra(room, YOUNG);
  room.turn.round = 20;
  for (const c of room.characters) Object.assign(c, { careerDone: true, money: 500, military: { status: 'done', turnsLeft: 0 }, job: { id: 'chef', rank: 1, exp: 0, injured: 0 } });
  const a = cur(room);
  for (const c of room.characters) if (c.id !== a) c.position = { eraIndex: YOUNG, route: 'main', index: 3 };
  return { room, a: ch(room, a), others: room.characters.filter((c) => c.id !== a) };
}
/** Open a duel of `game` between the first two characters of a meeting (no spin). */
function duelRoom(game, opts = {}) {
  const { room, a, others } = meeting(opts);
  const tx = createTx(room, { rng: rngOf(opts.rng), now: 1000, data: dataForWorld(opts.world ?? 'real') });
  room.turn.spun = true;
  room.turn.duelChecked = true;
  const p = openDuel(tx, a, others[0], game);
  return { room, a, b: others[0], c: others[1], p };
}
const choose = (room, id, optionId, extra = {}, now = 9000, rng = {}) => act(room, { type: 'choose', characterId: id, promptId: room.turn.pending.promptId, optionId, ...extra }, rng, now);

// ---------- 월급날 남은 칸 ----------

test('payday bonus: every step lost to the stop pays per era; an exact stop and a rush pay nothing; the income multipliers apply', () => {
  const per = data.balance.paydayOver.per;
  for (const e of data.eras.eras) assert.ok(overBonusPer(data, e.id) >= 1, e.id);
  assert.ok(per.baby < per.young && per.young < per.middle_age);
  const { room, a } = meeting({ chars: [['A', 'A1'], ['B', 'B1']] });
  for (const c of room.characters) if (c.id !== a.id) c.position.index = 0;
  room.board.eras[YOUNG].tiles[4] = { id: 'young:main:4', type: 'salary', label: '월급날' };
  const spin = (value, r = room) => act(r, { type: 'spin', characterId: a.id }, { ints: [value] });
  let r = spin(10);
  const over = r.events.find((e) => e.type === 'paydayOver');
  assert.deepEqual([over.charId, over.left, over.per, over.amount, over.cutin, over.line], [a.id, 6, per.young, 6 * per.young, false, null]);
  assert.equal(r.events.find((e) => e.type === 'moneyChanged' && e.reason === 'overBonus').delta, 6 * per.young);
  assert.ok(r.events.some((e) => e.type === 'log' && e.text === `🎁 ${a.name}: 남은 6칸 보너스 +${6 * per.young}만원`));
  assert.ok(!spin(4).events.some((e) => e.type === 'paydayOver'), 'an exact stop has no steps left');
  const rush = structuredClone(room);
  ch(rush, a.id).spinMods = [{ kind: 'rush', card: 'payday_rush' }];
  assert.ok(!spin(10, rush).events.some((e) => e.type === 'paydayOver'), '월급날 직행 stops exactly there');
  // CPU handicap / 빠른 인생 and the minimum of 1만원
  const cpu = started({ chars: [['A', 'A1']], cpus: 1 });
  const bot = cpu.characters.find((c) => c.ownerSessionId === 'cpu');
  const tx = createTx(cpu, { rng: rngOf(), now: 0, data });
  bot.era = 'young';
  assert.equal(payOverBonus(tx, bot, 5), Math.round(5 * per.young * data.balance.cpu.handicap.incomeMult));
  bot.era = 'baby';
  assert.equal(payOverBonus(tx, bot, 1), 1);
  assert.equal(payOverBonus(tx, bot, 0), 0);
});

// ---------- 한판 승부: when ----------

test('duel: meeting another owner on the same 청년 / 중년 tile opens one duel per turn after the tile itself', () => {
  const { room, a, others } = meeting();
  const r = act(room, { type: 'spin', characterId: a.id }, { ints: [3] });
  const p = r.room.turn.pending;
  assert.equal(p.kind, 'duel');
  assert.deepEqual(p.forCharacterIds, [a.id, others[0].id]);
  assert.equal(p.deadlineAt, 1000 + DUEL.timeoutMs);
  assert.deepEqual(r.room.duels, { count: 1, lastRound: 20 });
  assert.deepEqual([ch(r.room, a.id).lastDuelRound, ch(r.room, others[0].id).lastDuelRound, ch(r.room, others[1].id).lastDuelRound], [20, 20, null]);
  const types = r.events.map((e) => e.type);
  assert.ok(types.indexOf('landed') < types.indexOf('duelStarted') && types.indexOf('duelStarted') < types.indexOf('prompt'));
  const start = r.events.find((e) => e.type === 'duelStarted');
  assert.deepEqual([start.charId, start.targetId, start.tileId, start.game, start.cutin], [a.id, others[0].id, 'young:main:3', nextDuelGame(room), false]);
  assert.notEqual(r.events.find((e) => e.type === 'landed').lineTag, 'duel', 'the landing keeps its own tile line');
  assert.match(r.events.find((e) => e.type === 'prompt').line, /./);
  // resolved → the turn goes on, no second duel with the third character on the same tile
  let next = choose(r.room, a.id, 'random').room;
  next = choose(next, others[0].id, 'random').room;
  assert.equal(next.turn.pending, null);
  assert.notEqual(cur(next), a.id);
  assert.equal(next.duels.count, 1);
});

test('duel conditions: era, tile, position, owner, cooldown, one per round, the cap, CPU against CPU', () => {
  const { room, a, others } = meeting();
  a.position = { ...others[0].position };
  const ids = (r = room, c = a, d = data) => duelOpponents(r, d, c).map((x) => x.id);
  assert.deepEqual(ids(), others.map((x) => x.id));
  const but = (fn, want = []) => {
    const r = structuredClone(room);
    fn(r, ch(r, a.id), ch(r, others[0].id), ch(r, others[1].id));
    assert.deepEqual(ids(r, ch(r, a.id)), want, fn.toString());
  };
  const [b, c] = others.map((x) => x.id);
  but((r, x) => (x.era = 'high'));
  for (const type of ['start', 'stop', 'merge', 'salary']) but((r) => (r.board.eras[YOUNG].tiles[3].type = type));
  but((r, x, y) => (y.position.index = 4), [c]);
  but((r, x, y) => (y.position.route = 'love'), [c]);
  but((r, x, y) => (y.finished = true), [c]);
  but((r, x, y) => (y.ownerSessionId = x.ownerSessionId), [c]);
  but((r, x, y) => (y.lastDuelRound = 20 - DUEL.everyRounds + 1), [c]);
  but((r, x, y) => (y.lastDuelRound = 20 - DUEL.everyRounds), [b, c]);
  but((r, x) => (x.lastDuelRound = 19));
  but((r) => (r.duels.lastRound = 20));
  but((r) => (r.duels.count = DUEL.maxPerGame));
  assert.equal(duelLimit(room, data), DUEL.maxPerGame);
  // CPUs: each is its own owner, but they only play each other in rooms without people
  but((r, x, y) => (x.ownerSessionId = y.ownerSessionId = 'cpu'), [c]);
  but((r) => r.characters.forEach((x) => (x.ownerSessionId = 'cpu')), [b, c]);
  // the three games take turns from a seeded start
  assert.equal(new Set([0, 1, 2].map((n) => nextDuelGame({ seed: 5, duels: { count: n } }))).size, 3);
});

// ---------- 한판 승부: the games ----------

test('duel games: 가위바위보, 눈치 룰렛 (1–2 apart the bigger number, 3–4 apart the smaller) and 먼저 탭하기 decide the winner', () => {
  const w = (game, x, y) => duelWinner(game, ...[x, y].map((v) => (game === 'tap' ? { ms: v } : { pick: v })));
  assert.deepEqual([w('rps', 'rock', 'scissors'), w('rps', 'rock', 'paper'), w('rps', 'paper', 'paper')], ['a', 'b', null]);
  assert.deepEqual([w('sum', 'n:4', 'n:3'), w('sum', 'n:3', 'n:5'), w('sum', 'n:5', 'n:2'), w('sum', 'n:1', 'n:4'), w('sum', 'n:2', 'n:2')], ['a', 'b', 'b', 'a', null]);
  // no best number: each of the five beats two others and loses to two (the old rule: 5 lost once, 4 never against 5)
  const five = [1, 2, 3, 4, 5];
  for (const x of five) assert.deepEqual(['a', 'b'].map((s) => five.filter((y) => w('sum', `n:${x}`, `n:${y}`) === s).length), [2, 2], `n:${x}`);
  assert.deepEqual([w('tap', 200, 300), w('tap', null, 900), w('tap', 250, 250), w('tap', null, null)], ['a', 'b', null, null]);
});

test('duel result: the bank pays the winner, the loser gets a consolation and luck, nobody pays; a draw splits the prize', () => {
  const d = duelRoom('rps');
  const [prize, consolation] = [DUEL.prize.young, DUEL.consolation];
  assert.deepEqual([d.p.context.game, d.p.context.a, d.p.context.b, d.p.context.prize, d.p.context.consolation], ['rps', d.a.id, d.b.id, prize, consolation]);
  let r = choose(d.room, d.b.id, 'paper');
  assert.ok(!('optionId' in r.events.find((e) => e.type === 'chose')), 'the pick stays secret');
  r = choose(r.room, d.a.id, 'rock');
  const e = r.events.find((x) => x.type === 'duelResult');
  assert.deepEqual([e.charId, e.targetId, e.winnerId, e.draw, e.prize, e.consolation, e.sum], [d.b.id, d.a.id, d.b.id, false, prize, consolation, null]);
  assert.deepEqual(e.picks, { [d.a.id]: { pick: 'rock', ms: null, missed: false }, [d.b.id]: { pick: 'paper', ms: null, missed: false } });
  assert.deepEqual([e.cutin, e.lineTag, e.scene, e.tone], [true, 'duel_win', 'stage', 'result']);
  assert.ok(!r.events.some((x) => x.type === 'promptResolved'), 'duelResult is the anchor');
  assert.deepEqual([ch(r.room, d.a.id).money, ch(r.room, d.b.id).money], [500 + consolation, 500 + prize]);
  assert.equal(ch(r.room, d.a.id).stats.luck, d.a.stats.luck + DUEL.loserStats.luck);
  assert.deepEqual(r.events.filter((x) => x.type === 'moneyChanged').map((x) => x.reason), ['duel', 'duel']);
  assert.ok(r.room.highlights[d.b.id].some((h) => h.type === 'duelResult'));
  assert.equal(ch(r.room, d.b.id).record.duelWins, 1);
  // draw
  const s = duelRoom('sum');
  r = choose(choose(s.room, s.a.id, 'n:3').room, s.b.id, 'n:3');
  const draw = r.events.find((x) => x.type === 'duelResult');
  assert.deepEqual([draw.draw, draw.winnerId, draw.charId, draw.prize, draw.consolation, draw.sum, draw.lineTag], [true, null, s.a.id, prize / 2, prize / 2, 6, 'duel_draw']);
  assert.deepEqual([ch(r.room, s.a.id).money, ch(r.room, s.b.id).money], [500 + prize / 2, 500 + prize / 2]);
});

test('duel timeout: a missing 가위바위보 / 눈치 answer is drawn, a missing tap is a miss', () => {
  const d = duelRoom('sum');
  let r = choose(d.room, d.a.id, 'n:2');
  expect(() => act(r.room, { type: 'timeout', actor: { system: true } }, {}, 5000), 409, /시간이 남았어요/);
  r = act(r.room, { type: 'timeout', actor: { system: true } }, { ints: [5] }, 1000 + DUEL.timeoutMs);
  const e = r.events.find((x) => x.type === 'duelResult');
  assert.deepEqual([e.picks[d.b.id].pick, e.sum, e.gap, e.winnerId], ['n:5', 7, 3, d.a.id], '2 : 5 = three apart, the smaller wins');
  const t = duelRoom('tap');
  r = act(t.room, { type: 'timeout', actor: { system: true } }, {}, 1000 + DUEL.timeoutMs);
  const miss = r.events.find((x) => x.type === 'duelResult');
  assert.deepEqual([miss.draw, miss.picks[t.a.id]], [true, { pick: null, ms: null, missed: true }]);
});

test('먼저 탭하기: the reaction time decides; out of range or earlier than the server clock allows = a false start', () => {
  const d = duelRoom('tap', { rng: { ints: [2000] } });
  assert.equal(d.p.context.signalAfterMs, 2000);
  assert.equal(d.p.defaultOptionId, 'miss');
  const play = (value, { now = 9000, actor } = {}) => {
    const r = choose(d.room, d.a.id, 'tap', { value, ...(actor ? { actor } : {}) }, now);
    return [r.room.turn.pending.answers[d.a.id], r.room.turn.pending.values[d.a.id] ?? null];
  };
  assert.deepEqual(play(320), ['tap', 320]);
  assert.deepEqual(play('320'), ['tap', 320]);
  for (const bad of [79, 5001, 320.5, -5, 'x', undefined, null, {}]) assert.deepEqual(play(bad), ['miss', null], String(bad));
  const actor = { sessionId: d.a.ownerSessionId };
  assert.deepEqual(play(300, { actor, now: 1000 + 2300 - 50 }), ['tap', 300]);
  assert.deepEqual(play(300, { actor, now: 1000 + 2300 - 51 }), ['miss', null], 'too early for the signal');
  assert.deepEqual(play(300, { actor: { system: true, cpu: true }, now: 1001 }), ['tap', 300], 'CPUs have no phone clock');
  let r = choose(d.room, d.a.id, 'tap', { value: 410 });
  r = choose(r.room, d.b.id, 'tap', { value: 300 });
  const e = r.events.find((x) => x.type === 'duelResult');
  assert.deepEqual([e.winnerId, e.picks[d.a.id].ms, e.picks[d.b.id].ms], [d.b.id, 410, 300]);
});

// ---------- 응원 / 비밀 ----------

test('cheer: outsiders cheer once for a side while the prompt is open; the right side pays 5, it never blocks', () => {
  const d = duelRoom('rps');
  const cheer = (room, id, targetId, extra = {}) => act(room, { type: 'cheer', characterId: id, promptId: room.turn.pending?.promptId ?? 'pr0', targetId, ...extra });
  expect(() => cheer(d.room, d.a.id, d.b.id), 409, /승부 중인/);
  expect(() => cheer(d.room, d.c.id, d.c.id), 400);
  expect(() => cheer(d.room, d.c.id, d.b.id, { promptId: 'pr999' }), 409);
  expect(() => cheer(d.room, d.c.id, d.b.id, { actor: { sessionId: 'A' } }), 403);
  const done = structuredClone(d.room);
  ch(done, d.c.id).finished = true;
  expect(() => cheer(done, d.c.id, d.b.id), 409, /골인/);
  let r = cheer(d.room, d.c.id, d.b.id);
  assert.equal(r.room.turn.pending.kind, 'duel');
  expect(() => cheer(r.room, d.c.id, d.a.id), 409, /이미 응원/);
  r = choose(choose(r.room, d.a.id, 'rock').room, d.b.id, 'paper');
  assert.deepEqual(r.events.find((e) => e.type === 'duelResult').cheers, [{ charId: d.c.id, targetId: d.b.id, right: true, amount: DUEL.cheer }]);
  assert.equal(ch(r.room, d.c.id).money, 500 + DUEL.cheer);
  expect(() => cheer(r.room, d.c.id, d.b.id), 409, /끝났거나/);
  // a wrong side (or a draw) pays nothing
  r = cheer(d.room, d.c.id, d.a.id);
  r = choose(choose(r.room, d.a.id, 'rock').room, d.b.id, 'paper');
  assert.deepEqual([r.events.find((e) => e.type === 'duelResult').cheers[0].right, ch(r.room, d.c.id).money], [false, 500]);
});

test('view: picks, reaction times and cheers of the others stay on the server until the result', () => {
  const d = duelRoom('tap');
  let room = choose(d.room, d.a.id, 'tap', { value: 333 }).room;
  room = act(room, { type: 'cheer', characterId: d.c.id, promptId: room.turn.pending.promptId, targetId: d.a.id }).room;
  const pend = (sid) => viewFor(room, sid).turn.pending;
  const [mine, other, fan] = [d.a, d.b, d.c].map((x) => pend(x.ownerSessionId));
  assert.deepEqual([mine.answers, mine.values, mine.cheers], [{ [d.a.id]: 'tap' }, { [d.a.id]: 333 }, {}]);
  assert.deepEqual([other.answers, other.values, other.cheers, other.answered, other.cheered], [{}, {}, {}, [d.a.id], [d.c.id]]);
  assert.deepEqual(fan.cheers, { [d.c.id]: d.a.id });
  assert.ok(!JSON.stringify(pend(null)).includes('333'));
  // hidden room fields never leave the server; the 특별상 plan shows only the number of secret awards
  const v = viewFor({ ...room, treasureRaw: { tr1: 200 }, awardPlan: { fixed: ['f1'], announced: ['x1', 'x2'], order: ['s1', 's2', 's3'], secretCount: 2, announcedAt: null } }, null);
  assert.ok(!('treasureRaw' in v));
  assert.deepEqual(v.awardPlan, { fixed: ['f1'], announced: [], secretCount: 2 });
  assert.deepEqual(viewFor({ ...room, awardPlan: { fixed: [], announced: ['x1'], order: ['s1'], secretCount: 1, announcedAt: 9 } }, null).awardPlan.announced, ['x1']);
  assert.equal(viewFor(structuredClone({ ...room, awardPlan: undefined }), null).awardPlan, null);
});

// ---------- CPU / saves / HTTP ----------

test('CPUs answer every duel game with an allowed option; the tap time follows the level; nobody touches the game RNG', () => {
  for (const world of ['real', 'chiikawa']) {
    for (const game of ['rps', 'sum', 'tap']) {
      const d = duelRoom(game, { chars: [['A', 'A1'], ['B', 'B1']], cpus: 1, world });
      const wd = dataForWorld(world);
      const before = d.room.rngState;
      for (const level of ['easy', 'normal', 'hard']) {
        const a = cpuDecide(d.room, d.a.id, wd, { level, personality: 'bold' });
        assert.equal(a.type, 'choose');
        assert.ok(optionsFor(d.p, d.a.id).some((o) => o.id === a.optionId));
        if (game === 'tap') {
          const [lo, hi] = DUEL.cpuTapMs[level];
          assert.ok(a.optionId === 'tap' && a.value >= lo && a.value <= hi, `${level} ${a.value}`);
        } else assert.ok(a.optionId !== 'random' && !('value' in a));
      }
      assert.equal(d.room.rngState, before);
    }
  }
  assert.ok(DUEL.cpuTapMs.easy[0] > DUEL.cpuTapMs.hard[0]);
});

test('notSelf prompts: optionsFor hides the own card and the engine refuses it', () => {
  const d = duelRoom('rps');
  const p = d.room.turn.pending;
  p.context.notSelf = true;
  p.options = [d.a, d.b].map((x) => ({ id: `friend:${x.id}`, label: x.name }));
  assert.deepEqual(optionsFor(p, d.a.id).map((o) => o.id), [`friend:${d.b.id}`]);
  expect(() => choose(d.room, d.a.id, `friend:${d.a.id}`), 409, /자기 자신은 고를 수 없어요/);
});

test('a save restored in the middle of a duel goes on; saves without the new fields play on', () => {
  const d = duelRoom('tap');
  let room = JSON.parse(JSON.stringify(choose(d.room, d.a.id, 'tap', { value: 280 }).room));
  // the runner arms the duel's own deadline after a restart
  assert.equal(GameRunner.deadlineOf(room).at, 1000 + DUEL.timeoutMs);
  const r = act(room, { type: 'timeout', actor: { system: true } }, {}, 1000 + DUEL.timeoutMs);
  assert.equal(r.events.find((e) => e.type === 'duelResult').winnerId, d.a.id);
  // an older save: no duels / lastDuelRound / cheers / values
  room = JSON.parse(JSON.stringify(meeting().room));
  delete room.duels;
  for (const c of room.characters) delete c.lastDuelRound;
  const old = act(room, { type: 'spin', characterId: cur(room) }, { ints: [3] });
  assert.equal(old.room.turn.pending.kind, 'duel');
  const v = viewFor({ ...room, turn: { ...room.turn, pending: { ...old.room.turn.pending, values: undefined, cheers: undefined } } }, null);
  assert.deepEqual(v.turn.pending.answered, []);
});

test('texts of both worlds: titles, games, line pools, MC situation, no leftover placeholder', () => {
  for (const world of ['real', 'chiikawa']) {
    const wd = dataForWorld(world);
    const { games, title, intro } = wd.balance.duel;
    assert.deepEqual(games.map((g) => g.id), ['rps', 'sum', 'tap']);
    for (const g of games) assert.ok(g.name && g.icon && g.rule, g.id);
    assert.ok(title && intro);
    assert.match(wd.balance.paydayOver.label, /\{name\}.*\{left\}칸/);
    for (const [tag, min] of [['duel', 6], ['duel_win', 8], ['duel_draw', 6]]) assert.ok(wd.lines.tags[tag].length >= min, tag);
    const d = duelRoom('sum', { world });
    assert.ok(d.p.text.startsWith(intro) && !/[{}]|undefined/.test(d.p.text), d.p.text);
    assert.ok(d.p.options.every((o) => o.label && !/undefined/.test(o.label)));
  }
  assert.notEqual(dataForWorld('chiikawa').balance.duel.intro, DUEL.intro);
  assert.equal(data.mc.situations.duel.weight, 'medium');
});

// ---------- 빠른 인생 ----------

test('빠른 인생 config: the preset fills turns and length, explicit values win, errors and summaries', () => {
  const preset = data.eras.paces.quick;
  assert.equal(defaultRoomConfig().pace, 'normal');
  const quick = validateRoomConfig({ pace: 'quick' }).config;
  for (const [k, v] of Object.entries(preset.eraTurns)) assert.equal(quick.eraTurns[k], v, k);
  assert.deepEqual([quick.pace, quick.finalLength], ['quick', preset.finalLength]);
  const own = validateRoomConfig({ pace: 'quick', eraTurns: { young: 10 }, finalLength: 30 }).config;
  assert.deepEqual([own.eraTurns.young, own.eraTurns.middle_age, own.finalLength], [10, preset.eraTurns.middle_age, 30]);
  for (const mode of ['lifetime', 'adult', 'kids']) assert.ok(validateRoomConfig({ mode, pace: 'quick' }).ok, mode);
  assert.deepEqual(validateRoomConfig({ pace: 'turbo' }).errors, ['속도는 보통(normal) 또는 빠른 인생(quick) 중 하나여야 합니다.']);
  assert.deepEqual([pacesMeta().quick.name, pacesMeta().quick.finalLength], ['빠른 인생', preset.finalLength]);
  assert.deepEqual([paceOf({ config: {} }), paceOf({ config: { pace: 'quick' } }), paceCfg({ config: {} }, data)], ['normal', 'quick', null]);
  assert.equal(adminSummary(makeRoom({ config: { ...makeRoom().config, pace: 'quick' } })).pace, 'quick');
});

test('빠른 인생 multipliers: income × gain, losses × loss, quicker promotions / service, bigger habits; normal rooms unchanged', () => {
  const q = data.balance.pace.quick;
  const mk = (config, cpus = 0) => {
    const room = started({ config, cpus });
    room.news = {};
    return createTx(room, { rng: createRng(5), now: 0, data });
  };
  const normal = mk({});
  const quick = mk({ pace: 'quick' });
  const [n, e] = [normal, quick].map((tx) => effectsFor(tx, tx.room.characters[0]));
  assert.deepEqual([n.salaryMult, n.moneyTileMult, n.lossMult, n.paceGain, n.paceLoss, n.incomeMult], [1, 1, 1, 1, 1, undefined]);
  assert.deepEqual([e.salaryMult, e.moneyTileMult, e.lossMult, e.paceGain, e.paceLoss, e.incomeMult], [q.gain, q.gain, q.loss, q.gain, q.loss, undefined]);
  // the CPU handicap multiplies on top
  const tx = mk({ pace: 'quick' }, 1);
  const bot = tx.room.characters.find((c) => c.ownerSessionId === 'cpu');
  assert.ok(Math.abs(effectsFor(tx, bot).salaryMult - q.gain * data.balance.cpu.handicap.incomeMult) < 1e-9);
  assert.deepEqual([bankGain(normal, normal.room.characters[0], 40), bankGain(quick, quick.room.characters[0], 40), bankGain(tx, bot, 2)], [40, 5 * Math.round((40 * q.gain) / 5), 1]);
  const chef = jobDef(data, 'chef');
  assert.ok(expNeeded(data, chef, quick.room) < expNeeded(data, chef, normal.room) && expNeeded(data, chef) === expNeeded(data, chef, normal.room));
  for (const [t, turns] of [[normal, data.balance.military.turns], [quick, q.militaryTurns]]) {
    startMilitary(t, t.room.characters[0]);
    assert.equal(t.room.characters[0].military.turnsLeft, turns);
  }
  assert.equal(duelLimit(quick.room, data), q.duelMax);
});

test('whole games: 빠른 인생 has about 30 rounds, duels stay under the caps, both worlds', () => {
  for (const [pace, world, seed] of [['quick', 'chiikawa', 3], ['quick', 'real', 4]]) {
    const { room } = playCpuGame({ humans: 2, cpus: 2, humanPolicy: 'random', pace, world, seed });
    assert.equal(room.config.pace, pace);
    assert.ok(room.turn.round >= 25 && room.turn.round <= 35, `${room.turn.round} rounds`);
    assert.ok(room.duels.count <= data.balance.pace.quick.duelMax);
    assert.equal(room.characters.reduce((s, c) => s + c.record.duels, 0), room.duels.count * 2);
  }
});

test('HTTP: value and cheer reach the engine; spectators may not cheer; meta carries the pace, duel and bonus rules', async () => {
  const tmp = await tempDir();
  const srv = await startServer({ port: 0, host: '127.0.0.1', dataDir: tmp.dir, debounceMs: 5, adminPassword: 'pw', log: () => {} });
  const call = (m, p, o) => httpCall(srv.url, m, p, o);
  try {
    const cookie = (await call('POST', '/admin/api/login', { body: { password: 'pw' } })).headers.get('set-cookie').split(';')[0];
    assert.equal((await call('POST', '/admin/api/rooms', { cookie, body: { pace: 'fast' } })).status, 400);
    const made = (await call('POST', '/admin/api/rooms', { cookie, body: { pace: 'quick', world: 'real' } })).json.room;
    assert.deepEqual([made.config.pace, made.config.finalLength], ['quick', data.eras.paces.quick.finalLength]);
    assert.equal((await call('GET', '/admin/api/rooms', { cookie })).json.rooms[0].pace, 'quick');
    assert.equal((await call('GET', '/admin/api/meta', { cookie })).json.paces.quick.icon, '⚡');
    const meta = (await call('GET', '/api/meta')).json;
    assert.deepEqual([meta.paces.quick.finalLength, meta.balance.pace.quick.gain, meta.balance.duel.timeoutMs, meta.balance.paydayOver.per.young], [data.eras.paces.quick.finalLength, data.balance.pace.quick.gain, DUEL.timeoutMs, data.balance.paydayOver.per.young]);
    const tokens = {};
    for (const name of ['A', 'B', 'C', 'W']) tokens[name] = (await call('POST', '/api/session')).json.token;
    const d = duelRoom('tap');
    const owner = Object.fromEntries(d.room.characters.map((c) => [c.id, tokens[c.ownerSessionId]]));
    const room = JSON.parse(JSON.stringify(d.room));
    room.id = made.id;
    room.code = made.code;
    for (const p of room.players) p.sessionId = tokens[p.sessionId];
    for (const c of room.characters) c.ownerSessionId = owner[c.id];
    Object.assign(room.turn.pending, { deadlineAt: Date.now() + 60000 });
    room.turn.pending.context.openedAt = Date.now() - 30000;
    srv.store.put(room);
    await call('POST', '/api/rooms/join', { token: tokens.W, body: { code: made.code, name: '관전', spectator: true } });
    const send = (token, body) => call('POST', `/api/rooms/${made.id}/actions`, { token, body: { promptId: room.turn.pending.promptId, ...body } });
    assert.equal((await send(tokens.W, { type: 'cheer', characterId: d.c.id, targetId: d.a.id })).status, 403);
    const ok = await send(owner[d.c.id], { type: 'cheer', characterId: d.c.id, targetId: d.a.id });
    assert.deepEqual([ok.status, ok.json.room.turn.pending.cheers, ok.json.room.turn.pending.cheered], [200, { [d.c.id]: d.a.id }, [d.c.id]]);
    assert.equal((await send(owner[d.c.id], { type: 'cheer', characterId: d.c.id, targetId: d.a.id })).status, 409);
    await send(owner[d.a.id], { type: 'choose', characterId: d.a.id, optionId: 'tap', value: 250 });
    const end = await send(owner[d.b.id], { type: 'choose', characterId: d.b.id, optionId: 'tap', value: 400 });
    const e = end.json.events.find((x) => x.type === 'duelResult');
    assert.deepEqual([e.winnerId, e.picks[d.a.id].ms, e.cheers[0].amount], [d.a.id, 250, DUEL.cheer]);
  } finally {
    await srv.close();
    await tmp.cleanup();
  }
});
