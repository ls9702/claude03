// Content additions B: 보물 소원 (찬스 광장 / 산사), 사인 기념품, 보물섬 탐험, the public treasure estimates — treasures.js,
// wishes.js, passTile.js, submaps.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyAction, startGame } from '../server/game/engine.js';
import { addCharacter, joinRoom } from '../server/game/lobby.js';
import { addLog, createTx } from '../server/game/effects.js';
import { openPrompt, optionsFor, resolvePrompt } from '../server/game/prompts.js';
import { decorateEvents } from '../server/game/presentation.js';
import { applyResult } from '../server/game/result.js';
import { viewFor } from '../server/game/view.js';
import { gameData } from '../server/data/index.js';
import { dataForWorld } from '../server/game/world.js';
import { createRng } from '../server/game/rng.js';
import { cpuAnswer } from '../server/game/cpu.js';
import { tryRankUp } from '../server/game/jobs.js';
import {
  SOUVENIR_ID, findTreasure, giveTreasure, isTripEra, resolveTreasureTile, resolveTreasureWish, revealTreasures, settleSouvenirs,
  souvenirHolders, souvenirValue, tierPool, treasureEstimate, treasureInfo, treasureWishChance, treasureWishOptions, treasureWorth, tripChance, wishableTreasures,
} from '../server/game/treasures.js';
import { PASS_OPTIONS, enterPassTile, passTileSpec } from '../server/game/passTile.js';
import { wishOptions } from '../server/game/wishes.js';
import { SUBMAPS } from '../server/game/submaps.js';
import { makeRoom } from './helpers.js';

const real = gameData();
const cw = dataForWorld('chiikawa');
const T = real.treasures;
const plain = (o) => JSON.parse(JSON.stringify(o));

/** Characters: a1, a2 (player A), b1 (player B), c1 (player C); everyone 청년 with a job unless patched. */
function started({ world = 'real', seed = 5, mode = 'lifetime' } = {}) {
  let room = makeRoom({ seed });
  room.config = { ...room.config, world, mode };
  for (const s of ['A', 'B', 'C']) room = joinRoom(room, s, `${s}님`, 0).room;
  for (const [s, n] of [['A', '민수'], ['A', '지영'], ['B', '철수'], ['C', '영희']]) room = addCharacter(room, s, { name: n, avatar: {} }, 0).room;
  const r = startGame(room, { now: 0 });
  assert.equal(r.ok, true, r.error);
  return r.room;
}
const base = { real: started(), chiikawa: started({ world: 'chiikawa' }) };

function rng({ nexts = [], ints = [] } = {}) {
  return { next: () => (nexts.length ? nexts.shift() : 0.999), int: (a) => (ints.length ? ints.shift() : a), pick: (l) => l[0], weighted: (l) => l[0], get state() { return 7; } };
}

function box({ era = 'young', world = 'real', nexts = [], ints = [] } = {}) {
  const room = structuredClone(base[world]);
  const data = world === 'real' ? real : cw;
  const jobId = world === 'real' ? 'teacher' : 'cafe';
  for (const c of room.characters) {
    Object.assign(c, { era, money: 500, debt: 0, stats: { int: 3, str: 3, charm: 3, luck: 4 }, careerDone: true, treasures: [], cards: [], items: [] });
    c.job = { id: jobId, rank: 1, exp: 0, injured: 0 };
  }
  room.turn.pending = null;
  room.eraIndex = room.board.eras.findIndex((e) => e.id === era);
  for (const c of room.characters) c.position = { eraIndex: room.eraIndex, route: 'main', index: 0 };
  const tx = createTx(room, { rng: rng({ nexts, ints }), now: 0, data });
  const [a1, a2, b1, c1] = room.characters;
  return { room, tx, data, a1, a2, b1, c1 };
}

/** Put a treasure with a known hidden value on a character. */
function hold(sb, c, id, { value = 100, fake = false, ...t } = {}) {
  const uid = `tr${++sb.room.nextTreasureSeq}`;
  c.treasures.push({ uid, id, ...t });
  sb.room.treasureValues[uid] = value;
  sb.room.treasureRaw[uid] = value;
  if (fake) sb.room.treasureFakes[uid] = true;
  return uid;
}

/** Answer the open prompt and resolve it → the new events. */
function answer(sb, optionId, r = null) {
  const p = sb.room.turn.pending;
  p.answers[p.charId] = optionId;
  if (r) sb.tx.rng = rng(r);
  const at = sb.tx.events.length;
  resolvePrompt(sb.tx);
  return sb.tx.events.slice(at);
}
const of = (events, type) => events.filter((e) => e.type === type);

// ---------- data ----------

test('data: tiers, 보물섬 steps, souvenirs of every job, wish numbers and texts in both worlds', () => {
  for (const [name, data] of [['real', real], ['chiikawa', cw]]) {
    const found = data.treasures.treasures.filter((t) => t.weight > 0);
    for (const t of data.treasures.treasures) assert.ok([1, 2, 3].includes(t.tier), `${name} ${t.id}: tier`);
    for (const era of data.treasures.expedition.eras) for (const tier of [1, 2, 3]) assert.ok(tierPool(data, era, tier).length >= 2, `${name} ${era} tier ${tier}`);
    const mean = (tier) => {
      const l = found.filter((t) => t.tier === tier);
      return l.reduce((s, t) => s + ((t.min + t.max) / 2) * (1 - t.fakeChance), 0) / l.length;
    };
    assert.ok(mean(1) < mean(2) && mean(2) < mean(3), `${name}: deeper = more precious (${[1, 2, 3].map(mean).map(Math.round)})`);
    assert.equal(data.treasures.expedition.steps.length, 3);
    for (const s of data.treasures.expedition.steps) assert.ok(s.name && s.icon);
    const souvenir = data.treasures.treasures.find((t) => t.id === SOUVENIR_ID);
    assert.deepEqual([souvenir.fakeChance, souvenir.weight], [0, 0]);
    for (const j of data.jobs.jobs) assert.ok(j.souvenir?.name && j.souvenir.icon, `${name} ${j.id}: souvenir`);
    assert.equal(new Set(data.jobs.jobs.map((j) => j.souvenir.name)).size, data.jobs.jobs.length, `${name}: distinct souvenirs`);
    const texts = data.balance.passTile.texts;
    for (const k of ['title', 'wish', 'money', 'all']) assert.ok(texts[k], `${name}: ${k}`);
  }
  assert.notEqual(real.treasures.expedition.steps[0].name, cw.treasures.expedition.steps[0].name);
  assert.notEqual(real.balance.passTile.texts.title, cw.balance.passTile.texts.title);
  for (const tag of ['wish_pick', 'treasure_wish_ok', 'treasure_wish_fail', 'treasure_wish_blocked', 'expedition', 'expedition_found', 'expedition_lost', 'expedition_saved', 'expedition_home']) {
    for (const d of [real, cw]) assert.ok(d.lines.tags[tag]?.length >= 6, tag);
  }
});

// ---------- 보물 소원 ----------

test('보물 소원: only other owners’ unmoved treasures, never about me, best estimates first, once per era', () => {
  const sb = box();
  const { room, data, a1, a2, b1, c1 } = sb;
  hold(sb, a2, 'gold_crown'); // my own other character
  hold(sb, b1, 'gold_crown', { moved: true });
  hold(sb, b1, SOUVENIR_ID, { about: a1.id, name: '민수의 손편지', icon: '✏️' });
  const crown = hold(sb, c1, 'gold_crown');
  const coin = hold(sb, b1, 'old_coin');
  const stamp = hold(sb, b1, 'stamp');
  const about = hold(sb, c1, SOUVENIR_ID, { about: b1.id, jobId: 'teacher', name: '철수의 손편지', icon: '✏️' });
  assert.deepEqual(wishableTreasures(room, data, a1, 'pass').map((x) => x.t.uid).slice(0, 1), [crown]);
  assert.equal(wishableTreasures(room, data, a1, 'pass').length, T.wish.list);
  const all = new Set([crown, coin, stamp, about]);
  assert.ok(wishableTreasures(room, data, a1, 'pass').every((x) => all.has(x.t.uid)));
  const opts = wishOptions(room, data, a1, 'pass');
  assert.deepEqual(opts.map((o) => o.id).slice(0, 2), ['money', 'all']);
  const o = opts.find((x) => x.uid === crown);
  const def = T.treasures.find((t) => t.id === 'gold_crown');
  assert.deepEqual([o.id, o.holderId, o.min, o.max, o.fakeChance, o.cost, o.price], [`treasure:${crown}`, c1.id, def.min, def.max, def.fakeChance, T.wish.cost.pass.young, T.wish.cost.pass.young]);
  assert.equal(o.chance, treasureWishChance(data, a1));
  // the temple also in 노년, 찬스 광장 never there; a finished friend is out; the same era again → nothing
  for (const c of room.characters) c.era = 'senior';
  assert.equal(wishableTreasures(room, data, a1, 'pass').length, 0);
  assert.ok(wishableTreasures(room, data, a1, 'temple').length > 0);
  c1.finished = true;
  assert.ok(!wishableTreasures(room, data, a1, 'temple').some((x) => x.holder.id === c1.id));
  a1.treasureWishEra = 'senior';
  assert.equal(wishableTreasures(room, data, a1, 'temple').length, 0);
  // every CPU is its own owner
  a1.ownerSessionId = a2.ownerSessionId = 'cpu';
  a1.treasureWishEra = null;
  assert.ok(wishableTreasures(room, data, a1, 'temple').some((x) => x.holder.id === a2.id));
  // no money → shown, disabled
  a1.money = 10;
  assert.ok(treasureWishOptions(room, data, a1, 'temple').every((x) => x.disabled && x.desc.includes('부족')));
  // chance: base + luck, capped
  a1.stats.luck = 10;
  assert.equal(treasureWishChance(data, a1), T.wish.max);
});

test('보물 소원: granted → moves with its uid (moved), the friend gets the consolation; failed → only the offering; 카드 방어 keeps it', () => {
  const ok = box({ nexts: [0] });
  const uid = hold(ok, ok.b1, 'celadon', { value: 120 });
  const opt = treasureWishOptions(ok.room, real, ok.a1, 'pass')[0];
  assert.equal(resolveTreasureWish(ok.tx, ok.a1, opt, 'pass'), 'ok');
  assert.deepEqual(ok.a1.treasures, [{ uid, id: 'celadon', moved: true }]);
  assert.deepEqual(ok.b1.treasures, []);
  assert.deepEqual([ok.a1.money, ok.b1.money], [500 - opt.cost, 500 + T.wish.compensation]);
  assert.equal(ok.a1.treasureWishEra, 'young');
  assert.equal(ok.room.treasureValues[uid], 120);
  const [ev] = of(ok.tx.events, 'treasureWish');
  assert.deepEqual([ev.charId, ev.targetId, ev.uid, ev.result, ev.compensation, ev.name], [ok.a1.id, ok.b1.id, uid, 'ok', T.wish.compensation, '고려청자']);
  assert.equal(resolveTreasureWish(ok.tx, ok.a1, opt, 'pass'), null, 'gone / the era is used up');

  const bad = box({ nexts: [0.99] });
  const u2 = hold(bad, bad.b1, 'celadon');
  assert.equal(resolveTreasureWish(bad.tx, bad.a1, { uid: u2 }, 'pass'), 'fail');
  assert.deepEqual([bad.a1.money, bad.b1.money, bad.b1.treasures.length, bad.a1.treasureWishEra], [500 - opt.cost, 500, 1, 'young']);

  for (const world of ['real', 'chiikawa']) {
    const sb = box({ world, nexts: [0] });
    const u3 = hold(sb, sb.b1, 'celadon');
    sb.b1.cards = [{ uid: 'k1', id: 'lawyer' }];
    assert.equal(resolveTreasureWish(sb.tx, sb.a1, { uid: u3 }, 'pass'), 'blocked');
    assert.deepEqual([sb.b1.treasures.length, sb.b1.cards.length, sb.b1.money], [1, 0, 500], 'the card is used up, nothing else');
    const log = sb.tx.logs.map((l) => l.text ?? l).join('\n');
    assert.ok(!/\{\w+\}/.test(log), log);
    assert.ok(log.includes(world === 'real' ? '변호사' : '사스마타'), log);
  }
});

test('보물 소원: the CPU appraisal factor and the fake flag follow the treasure to its new owner', () => {
  const sb = box({ nexts: [0.99, 0, 0] });
  const { room, tx, a1, b1 } = sb;
  room.config.allowCpu = true;
  b1.ownerSessionId = 'cpu';
  const def = T.treasures.find((t) => t.id === 'celadon');
  tx.rng = rng({ nexts: [0.99], ints: [def.max] });
  const { uid } = giveTreasure(tx, b1, def);
  const raw = room.treasureRaw[uid];
  assert.equal(raw, def.max);
  assert.ok(room.treasureValues[uid] < raw, 'a CPU appraises lower');
  tx.rng = rng({ nexts: [0] });
  assert.equal(resolveTreasureWish(tx, a1, { uid }, 'pass'), 'ok');
  assert.equal(room.treasureValues[uid], raw, 'a person gets the full appraisal');
  // a fake stays a fake; an old save without a raw value keeps the stored one
  const sb2 = box({ nexts: [0, 0] });
  const f = hold(sb2, sb2.b1, 'fake_painting', { value: 3, fake: true });
  delete sb2.room.treasureRaw[f];
  resolveTreasureWish(sb2.tx, sb2.a1, { uid: f }, 'pass');
  assert.deepEqual([sb2.room.treasureValues[f], sb2.room.treasureFakes[f]], [3, true]);
});

test('no secret leaves the server: events, prompts and views carry the public estimate only', () => {
  const sb = box({ nexts: [0] });
  const { room, tx, a1, b1 } = sb;
  const SECRET = 137; // a value no public number uses
  const uid = hold(sb, b1, 'fake_painting', { value: SECRET, fake: true });
  openPrompt(tx, 'wishPick', a1, { source: 'pass', extra: {} });
  const v = viewFor(room, 'A');
  answer(sb, `treasure:${uid}`, { nexts: [0] });
  for (const o of [tx.events, room.turn.pending, viewFor(room, 'A'), v, tx.logs]) {
    const s = JSON.stringify(o ?? null);
    assert.ok(!s.includes(String(SECRET)), 'the hidden value');
    assert.ok(!/"fake"|treasureFakes|treasureRaw/.test(s), 'the fake flag');
  }
  assert.equal(viewFor(room, 'A').treasureValues, null);
  // finished: values are revealed, the raw values never
  applyResult(room, 1, { data: real });
  assert.equal(viewFor(room, 'A').treasureValues[uid], SECRET);
  assert.ok(!('treasureRaw' in viewFor(room, 'A')));
});

// ---------- 찬스 광장 / 산사 ----------

test('찬스 광장: at most five options, the wish menu behind 소원, 집 보러 가기 from 청년 on; 산사 asks only when a treasure can be wished for', () => {
  const sb = box();
  const { room, tx, a1, b1 } = sb;
  const spec = passTileSpec(tx, a1);
  assert.deepEqual(spec.options.map((o) => o.id), PASS_OPTIONS);
  assert.ok(spec.options.length <= 5);
  const kids = box({ era: 'middle' });
  assert.deepEqual(passTileSpec(kids.tx, kids.a1).options.map((o) => o.id), PASS_OPTIONS.filter((x) => x !== 'houseView'));
  assert.deepEqual(spec.options[0].kinds, ['money', 'all']);
  const uid = hold(sb, b1, 'celadon');
  assert.deepEqual(passTileSpec(tx, a1).options[0].kinds, ['money', 'all', 'treasure']);
  openPrompt(tx, 'temple', a1);
  assert.equal(room.turn.pending.options.find((o) => o.id === 'wish').treasures, 1);
  answer(sb, 'wish');
  const p = room.turn.pending;
  assert.deepEqual([p.kind, p.context.source], ['wishPick', 'temple']);
  assert.deepEqual(p.options.map((o) => o.id), ['money', `treasure:${uid}`, 'back'], 'no 모두를 위한 소원 at the temple');
  const ev = answer(sb, 'money', { nexts: [0] });
  assert.equal(of(ev, 'submapResult')[0].result, 'wishOk');
  assert.equal(a1.wishes, 1);
  // back = leaving the temple; without a treasure the wish resolves at once
  const lone = box();
  openPrompt(lone.tx, 'temple', lone.a1);
  const direct = answer(lone, 'wish', { nexts: [0] });
  assert.equal(of(direct, 'submapResult')[0].result, 'wishOk');
  assert.equal(lone.room.turn.pending, null);
  assert.ok(SUBMAPS.includes('temple'));
});

test('찬스 광장: 1등 도착 once per era; 딱 멈춤 gives the buff with every choice, passing by only with 그냥 지나가기', () => {
  const sb = box();
  const { room, tx, a1, b1 } = sb;
  enterPassTile(tx, a1, null, { exact: true });
  const [first] = of(tx.events, 'passFirst');
  assert.deepEqual([first.charId, first.eraId, first.amount], [a1.id, 'young', real.balance.passTile.first.young]);
  assert.equal(room.passFirst.young, a1.id);
  assert.equal(a1.money, 500 + first.amount);
  const p = room.turn.pending;
  assert.deepEqual([p.context.exact, p.context.first], [true, true]);
  assert.ok(p.title.includes('딱 멈춤'));
  const buff = p.options.find((o) => o.id === 'pass').buff;
  answer(sb, 'wish');
  assert.equal(room.turn.pending.kind, 'wishPick');
  assert.equal(a1.chanceBuff ?? null, null);
  const ev = answer(sb, 'money', { nexts: [0.99] });
  assert.equal(of(ev, 'promptResolved')[0].result, 'wishFail');
  assert.equal(a1.chanceBuff.id, buff.id, '딱 멈춤: the buff comes along');
  // the second one: no prize, passing by → a wish brings no buff, 다음에 빌기 does
  enterPassTile(tx, b1, null, { exact: false });
  assert.equal(of(tx.events, 'passFirst').length, 1);
  assert.equal(room.turn.pending.context.exact, false);
  answer(sb, 'wish');
  const open = plain(room);
  answer(sb, 'all');
  assert.equal(b1.chanceBuff ?? null, null);
  const back = { ...sb, room: open, tx: createTx(open, { rng: rng(), now: 0, data: real }) };
  answer(back, 'back');
  assert.ok(open.characters[2].chanceBuff, '다음에 빌기 = 그냥 지나가기');
});

test('an open 찬스 광장 prompt of an older save still resolves its 소원 / 모두를 위한 소원 directly', () => {
  for (const [id, result] of [['wish', 'wishOk'], ['wishAll', 'wishAll']]) {
    const sb = box();
    const { room, a1 } = sb;
    room.turn.pending = {
      promptId: 'p1', kind: 'passTile', charId: a1.id, title: '🎪 찬스 광장', text: '', forCharacterIds: [a1.id], defaultOptionId: 'pass', simultaneous: false, answers: {}, deadlineAt: null,
      options: [{ id: 'wish', label: '', cost: 10, price: 10, chance: 0.5, money: 25 }, { id: 'wishAll', label: '', cost: 10, price: 10, gift: 5, others: 3 }, { id: 'pass', label: '' }],
      context: { offering: 10, wishMoney: 25, allOffering: 10, gift: 5, buff: null, offers: [], candidate: null },
    };
    room.turn.phase = 'awaitDecision';
    const ev = answer(sb, id, { nexts: [0] });
    assert.equal(of(ev, 'promptResolved')[0].result, result);
    assert.equal(a1.money, 500 - 10 + (id === 'wish' ? 25 : 0));
    assert.equal(room.turn.pending, null);
  }
});

// ---------- 사인 기념품 ----------

test('사인 기념품: about a friend with a real job, worth more with every rank, settled at the end; the friend is proud (매력 +1)', () => {
  const sb = box({ era: 'senior', nexts: [0] });
  const { room, tx, data, a1, b1 } = sb;
  a1.job = b1.job = sb.c1.job = null;
  sb.a2.job = { id: 'baseball', rank: 1, exp: 0, injured: 0 };
  const held = findTreasure(tx, a1, 'tile');
  assert.deepEqual(plain(held), { uid: held.uid, id: SOUVENIR_ID, about: sb.a2.id, jobId: 'baseball', name: '지영의 사인볼', icon: '⚾' });
  assert.equal(sb.a2.stats.charm, 4);
  assert.deepEqual(of(tx.events, 'statChanged').map((e) => [e.charId, e.reason]), [[sb.a2.id, 'souvenir']]);
  const [found] = of(tx.events, 'treasureFound');
  assert.deepEqual([found.name, found.about, found.fakeChance], ['지영의 사인볼', sb.a2.id, 0]);
  const at = (job) => {
    sb.a2.job = job;
    return souvenirValue(room, data, held);
  };
  const cfg = T.souvenirs;
  assert.deepEqual([1, 2, 3, 4].map((rank) => at({ id: 'baseball', rank })), cfg.ranks);
  assert.deepEqual([at(null), at({ id: 'parttime', rank: 3 }), at({ id: 'chaebol', rank: 1 })], [cfg.none, cfg.none, cfg.hidden]);
  assert.deepEqual(souvenirHolders(room, sb.a2.id), [a1.id]);
  // the estimate everybody sees = the friend's job now; the 경매 worth and the final settlement too
  sb.a2.job = { id: 'baseball', rank: 3 };
  assert.equal(treasureEstimate(room, data, held), cfg.ranks[2]);
  assert.equal(treasureWorth(room, data, a1, held), cfg.ranks[2]);
  sb.a2.job.rank = 4;
  settleSouvenirs(room, data);
  assert.equal(room.treasureValues[held.uid], cfg.ranks[3]);
  assert.deepEqual(revealTreasures(room, data).map(({ name, icon, about, value, fake, moved }) => ({ name, icon, about, value, fake, moved })), [{ name: '지영의 사인볼', icon: '⚾', about: sb.a2.id, value: cfg.ranks[3], fake: false, moved: false }]);
  assert.equal(treasureInfo(data, held).name, '지영의 사인볼');
  // nobody else with a real job → a plain treasure
  sb.a2.job = { id: 'parttime', rank: 1 };
  tx.rng = rng({ nexts: [0, 0.99] });
  assert.notEqual(findTreasure(tx, a1, 'tile').id, SOUVENIR_ID);
  // kids eras never find one
  sb.a2.job = { id: 'baseball', rank: 1 };
  a1.era = 'high';
  tx.rng = rng({ nexts: [0, 0.99] });
  assert.notEqual(findTreasure(tx, a1, 'tile').id, SOUVENIR_ID);
});

test('승진: the holders of the character’s souvenir ride on rankUp and hear about it in the log', () => {
  const sb = box({ nexts: [0, 0.99, 0.99] });
  const { tx, a1, b1 } = sb;
  hold(sb, b1, SOUVENIR_ID, { about: a1.id, jobId: 'teacher', name: '민수의 손편지', icon: '✏️' });
  a1.stats.int = a1.stats.charm = 10;
  assert.equal(tryRankUp(tx, a1, { exam: true }), 'up');
  const [up] = of(tx.events, 'rankUp');
  assert.deepEqual(up.holders, [b1.id]);
  assert.ok(tx.logs.some((l) => (l.text ?? l).includes('철수가 가진 민수의 사인도')), JSON.stringify(tx.logs));
});

// ---------- 보물섬 ----------

test('보물섬: 청년 / 중년 finds open a trip; 돌아가기 brings the find home, 더 깊이 finds better ones, step 3 goes home by itself', () => {
  assert.deepEqual(['high', 'young', 'middle_age', 'senior'].map((e) => isTripEra(real, e)), [false, true, true, false]);
  const sb = box();
  const { room, tx, a1 } = sb;
  assert.equal(resolveTreasureTile(tx, a1), 'prompt');
  assert.equal(a1.treasures.length, 0, 'nothing is really found before coming home');
  const p = room.turn.pending;
  assert.deepEqual([p.kind, p.defaultOptionId, p.context.step, p.context.bag.length], ['expedition', 'home', 1, 1]);
  assert.equal(p.context.bag[0].tier, 1);
  assert.deepEqual([p.options[0].id, p.options[0].step, p.options[0].tier, p.options[0].saved, p.options[0].chance], ['deeper', 2, 2, false, tripChance(real, a1, 2)]);
  const saved = plain(room);
  const home = answer(sb, 'home');
  assert.deepEqual(of(home, 'expeditionStep').map((e) => [e.step, e.result]), [[1, 'home']]);
  const [tf] = of(home, 'treasureFound');
  assert.ok(!tf.quiet, 'one treasure speaks for itself');
  assert.equal(a1.treasures.length, 1);
  assert.ok(Number.isInteger(room.treasureValues[a1.treasures[0].uid]));

  const deep = { ...sb, room: saved, tx: createTx(saved, { rng: rng(), now: 0, data: real }) };
  const s2 = answer(deep, 'deeper', { nexts: [0] });
  assert.deepEqual(of(s2, 'expeditionStep').map((e) => [e.step, e.result, e.found.tier, e.bag.length]), [[2, 'found', 2, 2]]);
  assert.equal(saved.turn.pending.context.step, 2);
  assert.equal(cpuAnswer(saved, a1.id, null, { level: 'hard' }) !== null, true);
  const s3 = answer(deep, 'deeper', { nexts: [0] });
  assert.deepEqual(of(s3, 'expeditionStep').map((e) => [e.step, e.result, e.found.tier, e.bag.length]), [[3, 'found', 3, 3]]);
  assert.deepEqual(of(s3, 'treasureFound').map((e) => e.quiet), [true, true, true]);
  assert.equal(saved.turn.pending, null);
  assert.equal(saved.characters[0].treasures.length, 3);
});

test('보물섬: a failure loses the whole bag; an unused 보물 지도 saves it once', () => {
  const sb = box();
  const { room, tx, a1 } = sb;
  resolveTreasureTile(tx, a1);
  const lost = answer(sb, 'deeper', { nexts: [0.99] });
  assert.deepEqual(of(lost, 'expeditionStep').map((e) => [e.result, e.found, e.bag.length]), [['lost', null, 1]]);
  assert.deepEqual([a1.treasures.length, room.turn.pending], [0, null]);

  const map = hold(sb, a1, 'treasure_map');
  resolveTreasureTile(tx, a1);
  assert.deepEqual([room.turn.pending.options[0].saved, room.turn.pending.context.map], [true, true]);
  const kept = answer(sb, 'deeper', { nexts: [0.99] });
  assert.deepEqual(of(kept, 'expeditionStep').map((e) => e.result), ['saved']);
  assert.equal(a1.treasures.length, 2);
  assert.equal(a1.treasures.find((t) => t.uid === map).used, true);
  resolveTreasureTile(tx, a1);
  assert.equal(room.turn.pending.options[0].saved, false, 'once');
});

// ---------- presentation, CPU, whole games ----------

test('presentation: tags, tones and cut-ins of wishes and trips; MC only for a granted wish and the end of a deep trip', () => {
  const room = structuredClone(base.real);
  room.config.mcFrequency = 'many';
  const [c, d] = room.characters;
  const deco = (ev) => {
    const events = [{ type: ev.type, ...ev }];
    const tx = createTx(room, { rng: createRng(3), now: 0, data: real });
    addLog(tx, 'x');
    room.mcState = null; // no cooldown between the samples
    decorateEvents(events, { room, data: { ...real, mc: { ...real.mc, frequency: { many: { medium: 1, minor: 1, cooldown: 0, duoChance: 0.5 } } } }, seed: 4 });
    return events[0];
  };
  const wish = { type: 'treasureWish', charId: c.id, targetId: d.id, uid: 'tr1', treasureId: 'celadon', name: '고려청자', icon: '🏺', source: 'pass', cost: 40, chance: 0.3, compensation: 50 };
  assert.deepEqual(['ok', 'fail', 'blocked'].map((result) => deco({ ...wish, result })).map((e) => [e.lineTag, e.cutin, e.mcKey ?? null]), [
    ['treasure_wish_ok', true, 'treasureWish'], ['treasure_wish_fail', true, null], ['treasure_wish_blocked', true, null],
  ]);
  const item = { treasureId: 'celadon', name: '고려청자', icon: '🏺', tier: 3 };
  const step = (step, result, n = 1) => deco({ type: 'expeditionStep', charId: c.id, source: 'tile', step, stepName: 'x', chance: 1, result, found: result === 'found' ? item : null, bag: Array(n).fill(item) });
  assert.deepEqual([step(1, 'found').cutin, step(1, 'home').cutin, step(2, 'home', 2).cutin], [false, false, true]);
  assert.deepEqual([step(3, 'found', 3), step(2, 'lost'), step(2, 'saved')].map((e) => [e.lineTag, e.mcKey ?? null]), [['expedition_found', 'expedition'], ['expedition_lost', 'expedition'], ['expedition_saved', null]]);
  for (const e of [deco({ ...wish, result: 'ok' }), step(3, 'found', 3)]) assert.ok(e.line && !/\{\w+\}/.test(e.line), e.line);
});

test('CPU (every level × personality) answers the wish menu and the 보물섬 prompt with an allowed option', () => {
  const sb = box();
  const { room, tx, a1, b1 } = sb;
  hold(sb, b1, SOUVENIR_ID, { about: sb.c1.id, jobId: 'teacher', name: '영희의 손편지', icon: '✏️' });
  sb.c1.job = { id: 'chaebol', rank: 1, exp: 0, injured: 0 };
  a1.stats.luck = 10;
  a1.money = 2000;
  const ask = (open) => {
    room.turn.pending = null;
    open();
    const ids = optionsFor(room.turn.pending, a1.id).map((o) => o.id);
    const out = {};
    for (const level of ['easy', 'normal', 'hard']) for (const personality of ['cautious', 'normal', 'bold']) {
      const id = cpuAnswer(room, a1.id, null, { level, personality });
      assert.ok(ids.includes(id), `${room.turn.pending.kind} ${level} ${personality}: ${id}`);
      out[`${level}:${personality}`] = id;
    }
    return out;
  };
  const wish = ask(() => openPrompt(tx, 'wishPick', a1, { source: 'pass', extra: {} }));
  assert.match(wish['hard:normal'], /^treasure:/, 'a famous friend’s souvenir is worth the wish');
  ask(() => openPrompt(tx, 'expedition', a1, { source: 'tile', step: 1, bag: [treasureInfo(real, { treasureId: 'old_coin' })] }));
  hold(sb, a1, 'treasure_map');
  const safe = ask(() => openPrompt(tx, 'expedition', a1, { source: 'tile', step: 2, bag: [treasureInfo(real, { treasureId: 'gold_toad' })] }));
  assert.equal(safe['hard:cautious'], 'deeper', 'the map takes the risk away');
});

test('random adult games in both worlds: trips and wishes happen, nothing gets stuck, treasures add up', () => {
  const seen = new Set();
  for (const [world, seed] of [['real', 3], ['chiikawa', 8]]) {
    let room = started({ world, seed, mode: 'adult' });
    const r2 = createRng(seed);
    for (let i = 0; i < 2500 && room.status === 'playing'; i++) {
      const p = room.turn.pending;
      let action = { type: 'spin', characterId: room.turn.order[room.turn.currentIndex] };
      if (p) {
        const id = p.forCharacterIds.find((x) => !Object.hasOwn(p.answers, x));
        const opts = optionsFor(p, id);
        const pick = opts.find((o) => o.uid && p.kind === 'wishPick') ?? r2.pick(opts);
        action = { type: 'choose', characterId: id, promptId: p.promptId, optionId: pick.id };
      }
      const r = applyAction(room, action, { now: i * 1000 });
      room = i % 40 ? r.room : plain(r.room);
      room.log = [];
      for (const e of r.events) {
        seen.add(e.type);
        if (e.type === 'treasureFound') assert.ok(e.name && e.icon && Number.isInteger(e.min) && Number.isInteger(e.max));
      }
    }
    assert.equal(room.status, 'finished');
    for (const row of room.result.ranking) assert.equal(row.treasures, room.result.treasures.filter((t) => t.charId === row.charId).reduce((s, t) => s + t.value, 0));
    assert.ok(room.characters.every((c) => (c.treasures ?? []).every((t) => t.uid in room.treasureValues)));
  }
  for (const t of ['expeditionStep', 'treasureFound', 'passFirst']) assert.ok(seen.has(t), t);
});
