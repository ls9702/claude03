// 친구 사건 · 한판 승부 · 리모델링 · 집 매물 · 쌍둥이 · 올해의 특별상: view models, cut-in rules and markup (pure parts).
import test from 'node:test';
import assert from 'node:assert/strict';
import { roomData } from '../server/game/world.js';
import * as play from '../public/js/shared/friendPlay.js';
import * as cut from '../public/js/ui/friendCutins.js';
import { duelBoardHtml, friendBoardHtml, friendOptionsHtml, remodelBoardHtml, remodelOptionsHtml, twinsBoardHtml } from '../public/js/ui/friendArt.js';
import { awardNewsHtml } from '../public/js/ui/awardArt.js';
import { houseOptionsHtml, marketBoardHtml } from '../public/js/ui/houseArt.js';
import { fallbackText, planCutins, tagLabel } from '../public/js/ui/cutinMap.js';
import { classifyGroup, isBannerGroup, isBigGroup, isOwnGroup } from '../public/js/ui/cutinPolicy.js';

const data = roomData({ config: { world: 'chiikawa' } });
const meta = { balance: data.balance, houses: data.houses, awards: data.awards };
const look = (character) => ({ character, props: {} });
const chars = [
  { id: 'c1', name: '치이카와', isMe: true, ownerId: 'p1', avatar: look('chiikawa') },
  { id: 'c2', name: '<b>모모</b>', ownerId: 'p2', avatar: look('momonga') },
  { id: 'c3', name: '우사기', isMe: true, ownerId: 'p1', avatar: look('usagi') },
  { id: 'c4', name: '로봇', ownerId: 'cpu', avatar: look('rakko') },
];
const theirs = chars.map((c) => ({ ...c, isMe: false }));
const ev = (e) => ({ tone: 'holiday', cutin: true, ...e });
const FRIEND = {
  thanks: ev({ type: 'friendEvent', kind: 'thanks', title: '🥞 팬케이크 나눠 먹기', text: '반씩 나눠 먹었다', charId: 'c2', targetId: 'c1', results: [{ charId: 'c1', amount: 10 }, { charId: 'c2', amount: 10 }] }),
  praise: ev({ type: 'friendEvent', kind: 'praise', title: '👏 칭찬 릴레이', text: '주인공은!', charId: 'c1', targetId: 'c2', votes: { c2: 2, c4: 1 }, results: [{ charId: 'c2', role: 'winner', amount: 30, stats: [{ stat: 'charm', delta: 2 }] }] }),
  ladder: ev({ type: 'friendEvent', kind: 'ladder', title: '🪜 간식 사다리', text: '당첨!', charId: 'c1', results: chars.map((c) => ({ charId: c.id, role: c.id === 'c4' ? 'loser' : 'winner', amount: c.id === 'c4' ? -30 : 10 })) }),
  trip: ev({ type: 'friendEvent', kind: 'trip', title: '📸 다 같이 여행', text: '찰칵', charId: 'c1', results: chars.map((c, i) => ({ charId: c.id, role: i < 2 ? 'traveller' : 'home', amount: i < 2 ? -30 : 0 })) }),
  santa: ev({ type: 'friendEvent', kind: 'santa', title: '🎁 비밀 산타', text: '선물', charId: 'c1', results: chars.map((c) => ({ charId: c.id, amount: 20 })) }),
};
const duelEv = (extra) => ev({ type: 'duelResult', charId: 'c1', targetId: 'c2', game: 'sum', gameName: '눈치 풀뽑기', winnerId: 'c1', draw: false, gap: 3, sum: 5, prize: 60, consolation: 10, picks: { c1: { pick: 'n:1' }, c2: { pick: 'n:4' } }, cheers: [{ charId: 'c3', targetId: 'c1', right: true, amount: 10 }], ...extra });

test('friend prompts: the own card is off with notSelf, who has answered is marked, names are escaped', () => {
  const p = { promptId: 'q1', kind: 'friendAll', context: { kind: 'praise', notSelf: true }, forCharacterIds: ['c1', 'c2', 'c3'], answered: ['c2'], options: chars.map((c) => ({ id: `to:${c.id}`, targetId: c.id, name: c.name, label: c.name })) };
  const v = play.friendOptions(p, chars[0], chars);
  assert.deepEqual(v.cards.map((c) => [c.self, c.off]), [[true, true], [false, false], [false, false], [false, false]]);
  assert.match(v.cards[0].reason, /나는 고를 수 없어요/);
  assert.deepEqual(v.voters.map((r) => [r.id, r.done]), [['c1', false], ['c2', true], ['c3', false]]);
  const html = friendOptionsHtml(p, chars[0], { characters: chars });
  assert.equal((html.match(/data-choose="to:/g) ?? []).length, 4);
  assert.ok(html.includes('&lt;b&gt;모모&lt;/b&gt;') && !html.includes('<b>모모</b>'));
  assert.match(html, /disabled/);
  // a question for one character has no list of voters; answers without a character stay below
  assert.equal(play.friendVoters({ forCharacterIds: ['c1'] }, chars).length, 0);
  const trip = play.friendOptions({ options: [{ id: 'go', label: '🙋 같이 간다' }, { id: 'rest', label: '🛋️ 쉴래' }] }, chars[0], chars);
  assert.deepEqual([trip.cards.length, trip.extra.length], [0, 2]);
});

test('friend event views: praise shows everybody asked, thanks giver first, the trip splits crew and home', () => {
  const praise = play.friendEventView(FRIEND.praise, chars);
  assert.deepEqual(praise.rows.map((r) => [r.id, r.votes]), [['c1', 0], ['c2', 2], ['c3', 0], ['c4', 1]]);
  assert.equal(praise.winner.id, 'c2');
  assert.deepEqual(play.friendEventView(FRIEND.thanks, chars).rows.map((r) => r.id), ['c2', 'c1']);
  const trip = play.friendEventView(FRIEND.trip, chars);
  assert.deepEqual([trip.crew.map((r) => r.id), trip.home.map((r) => r.id)], [['c1', 'c2'], ['c3', 'c4']]);
  assert.deepEqual(play.splitIcon('🥞 팬케이크'), { icon: '🥞', title: '팬케이크' });
  assert.deepEqual(play.splitIcon('팬케이크 2'), { icon: '', title: '팬케이크 2' });
});

test('ladder: every column ends somewhere else, the mark hangs at the real loser, the same on every screen', () => {
  for (const n of [2, 3, 5, 8]) for (const seed of [1, 2, 77, 'c1:5']) {
    const ids = Array.from({ length: n }, (_, i) => `c${i}`);
    const plan = play.ladderPlan(ids, ids[n - 1], seed);
    assert.deepEqual(plan, play.ladderPlan(ids, ids[n - 1], seed));
    assert.deepEqual([...new Set(Object.values(plan.ends))].sort((a, b) => a - b), ids.map((_, i) => i));
    assert.equal(plan.mark, plan.ends[ids[n - 1]]);
    // never two rungs at one height side by side (the way would be ambiguous)
    for (const r of plan.rungs) assert.ok(!plan.rungs.some((q) => q !== r && q.row === r.row && Math.abs(q.gap - r.gap) <= 1), `${n}/${seed}`);
    for (const path of Object.values(plan.paths)) assert.deepEqual([path[0][1], path.at(-1)[1]], [0, plan.rows]);
  }
});

test('boards: everybody named once, names escaped, own amounts below each figure', () => {
  for (const [kind, e] of Object.entries(FRIEND)) {
    const html = friendBoardHtml(play.friendEventView(e, chars), { colorOf: () => '#123456', seed: 3 });
    assert.match(html, new RegExp(`fb-${kind}`));
    assert.ok(!html.includes('<b>모모</b>'), kind);
    for (const c of kind === 'thanks' ? chars.slice(0, 1) : chars) assert.ok(html.includes(c.name.replace(/</g, '&lt;').replace(/>/g, '&gt;')), `${kind} ${c.name}`);
  }
  assert.match(friendBoardHtml(play.friendEventView({ ...FRIEND.trip, results: chars.map((c) => ({ charId: c.id, role: 'home' })) }, chars)), /nobody/);
  const twins = twinsBoardHtml({ kind: 'twins', cost: -60, rows: [{ id: 'c2', char: chars[1], name: '<i>', role: '', me: false }, { id: 'pet:1', char: { id: 'pet:1', name: '자두', avatar: { pet: 'hedgehog' } }, name: '자두', role: 'baby', genius: true }, { id: 'pet:2', char: { id: 'pet:2', name: '방울', avatar: { pet: 'hamster' } }, name: '방울', role: 'baby' }] });
  assert.ok(twins.includes('&lt;i&gt;') && twins.includes('자두') && twins.includes('방울') && twins.includes('−60만원'));
});

test('duel: only the own answer is known, the clock never passes the deadline, a tap outside the window is a miss', () => {
  const p = { promptId: 'q9', kind: 'duel', title: '⚔️ 한판 승부!', deadlineAt: 20000, answered: ['c2'], answers: { c1: null }, forCharacterIds: ['c2', 'c1'], options: [{ id: 'tap' }, { id: 'miss' }], context: { a: 'c2', b: 'c1', game: 'tap', playMs: 12000, signalAfterMs: 3000, openedAt: 0, prize: 60, consolation: 10 } };
  const v = play.duelView(p, { characters: chars, meta });
  assert.deepEqual([v.me.id, v.left.id, v.right.id, v.sent], ['c1', 'c1', 'c2', false]);
  assert.equal(play.duelView(p, { characters: theirs, meta }).me, null);
  assert.equal(play.duelView({ ...p, kind: 'meet' }, { characters: chars, meta }), null);
  const c = play.duelClock(v, 0);
  assert.equal(c.playMs, 12000);
  assert.ok(c.signalMs >= 3000 && c.signalMs <= c.playMs - 2500);
  const late = play.duelClock(v, 16000);
  assert.equal(late.playMs, 20000 - 16000 - play.DUEL_SEND_MS);
  assert.ok(late.signalMs >= 0 && late.signalMs < late.playMs);
  assert.equal(play.duelClock(v, 25000).playMs, 0);
  assert.equal(play.duelClock({ ...v, signalAfterMs: null }, 0).signalMs, null);
  assert.deepEqual(play.tapAnswer(320.4), { optionId: 'tap', value: 320 });
  for (const ms of [null, 12, 9000, NaN]) assert.deepEqual(play.tapAnswer(ms), { optionId: 'miss' });
  assert.equal(play.ownPick(v, 'tap', 320).text, '0.32초');
  assert.ok(play.ownPick(v, 'miss').missed);
  assert.equal(play.ownPick(v, null), null);
});

test('duel result: both picks, winner, consolation, cheers and draw', () => {
  const v = play.duelResultView(duelEv(), chars, meta);
  assert.equal(v.winner.id, 'c1');
  assert.deepEqual(v.sides.map((s) => [s.id, s.win, s.amount]).sort(), [['c1', true, 60], ['c2', false, 10]]);
  assert.match(v.note, /차이가 3/);
  assert.deepEqual(v.cheers.map((c) => [c.id, c.right, c.amount]), [['c3', true, 10]]);
  const html = duelBoardHtml(v);
  assert.ok(html.includes('승리!') && html.includes('+60만원') && html.includes('위로금') && !html.includes('<b>모모</b>'));
  const draw = play.duelResultView(duelEv({ draw: true, winnerId: null, gap: 0, prize: 30, consolation: 30, picks: { c1: { pick: 'n:2' }, c2: { pick: 'n:2' } } }), chars, meta);
  assert.equal(draw.winner, null);
  assert.equal(draw.note, '');
  assert.match(duelBoardHtml(draw), /무승부/);
  // reaction game: a miss is told in words
  const tap = play.duelResultView(duelEv({ game: 'tap', picks: { c1: { ms: 412 }, c2: { missed: true } } }), chars, meta);
  assert.deepEqual(tap.sides.map((s) => s.pick.text).sort(), ['0.41초', '놓쳤어요']);
});

test('cheers: characters outside the duel, once each, never CPUs or the duellists', () => {
  const p = { kind: 'duel', forCharacterIds: ['c2', 'c1'], context: { a: 'c2', b: 'c1' }, cheered: [], cheers: {} };
  assert.deepEqual(play.cheerView(p, chars).cheerers.map((c) => c.id), ['c3']);
  assert.deepEqual(play.cheerView({ ...p, cheered: ['c3'], cheers: { c3: 'c1' } }, chars).cheerers, []);
  assert.equal(play.cheerView({ ...p, cheered: ['c3'], cheers: { c3: 'c1' } }, chars).cheered[0].targetId, 'c1');
  assert.deepEqual(play.cheerView(p, chars.map((c) => ({ ...c, finished: true }))).cheerers, []);
  assert.equal(play.cheerView({ kind: 'meet' }, chars), null);
});

test('remodel: outcome bars add up, the ticket strikes the old price, curtain words follow the outcome', () => {
  const p = { promptId: 'q2', kind: 'remodel', context: { houseId: 'oneroom', base: 400, left: 2, ticket: true }, options: [{ id: 'remodel:pool', workId: 'pool', name: '옥상 수영장', icon: '🏊', price: 25, basePrice: 50, outcomes: [{ chance: 0.35, amount: 0 }, { chance: 0.45, amount: 185 }, { chance: 0.2, amount: -60 }] }, { id: 'leave', label: '🙅 그냥 두기' }] };
  const v = play.remodelOptions(p);
  assert.deepEqual(v.works[0].segs.map((s) => [s.pct, s.kind]), [[45, 'up'], [35, 'same'], [20, 'down']]);
  assert.equal(v.works[0].basePrice, 50);
  const html = remodelOptionsHtml(p, chars[0]);
  assert.ok(html.includes('<s>50만원</s>') && html.includes('25만원') && html.includes('리모델링 카드 할인') && html.includes('data-choose="leave"'));
  const word = (delta) => play.remodelOutcome({ before: 300, after: 300 + delta, name: '벽지', cost: 30 });
  assert.deepEqual([word(50), word(0), word(-20)].map((o) => o.outcome), ['up', 'same', 'down']);
  assert.match(remodelBoardHtml(word(50), { char: chars[0], houseName: '오두막' }), /짜잔!/);
});

test('house listings: pet places as paws, struck price with voucher and 청약, the 리모델링 row and the way out', () => {
  const h = data.houses.houses[0];
  const p = { promptId: 'q3', kind: 'house', context: {}, options: [
    { id: `buy:${h.id}`, houseId: h.id, price: 270, basePrice: 300, voucher: 30, value: 315, cost: 270, petSlots: 2 },
    { id: 'remodel', houseId: h.id, label: '🔨 리모델링', price: 30 },
    { id: 'pass', label: '🙅 다음에 살게요' },
  ] };
  const html = houseOptionsHtml(p, chars[0], { meta, room: { characters: chars } });
  assert.ok(html.includes('<s>300만원</s>') && html.includes('270만원') && html.includes('이사 지원권'));
  assert.equal((html.match(/data-choose="/g) ?? []).length, 3);
  assert.match(html, /house-fix/);
  assert.equal(cut.friendPromptTag({ kind: 'house', context: { from: 'pass' } }, meta).startsWith('🎪'), true);
  assert.equal(cut.friendPromptTag({ kind: 'house', context: {} }, meta), null);
});

test('market board: a word that fits the size, one line per owner', () => {
  assert.deepEqual([1.25, 1.05, 1, 0.99, 0.8].map(cut.marketWord), ['급등', '상승', '그대로', '하락', '폭락']);
  const html = marketBoardHtml({ mult: 1.1, dir: 'up', title: '🏠 중년 부동산', rows: [{ char: chars[1], house: '오두막', before: 300, value: 330 }] });
  assert.ok(html.includes('300만원') && html.includes('330만원') && html.includes('&lt;b&gt;모모'));
  assert.match(tagLabel({ type: 'houseValueChanged', mult: 1.03 }, {}), /집값 상승/);
  assert.match(fallbackText({ type: 'houseValueChanged', mult: 0.92 }), /8% 내렸어요/);
});

test('special awards news: announced cards with hint and prize, the others stay secret', () => {
  const [a, b] = data.awards.awards ?? data.awards;
  const news = cut.awardNews({ type: 'awardsAnnounced', awards: [a, b], secretCount: 2 });
  assert.equal(news.awards.length, 2);
  const html = awardNewsHtml(news);
  assert.equal((html.match(/an-card secret/g) ?? []).length, 2);
  assert.ok(html.includes(a.name) && html.includes(b.name) && html.includes('비밀 상'));
});

test('groups: anchors, folded house chips, lone banners, a duel start is no cut-in', () => {
  const groups = planCutins([ev({ type: 'duelStarted', charId: 'c2' }), duelEv(), { type: 'moneyChanged', charId: 'c1', delta: 60, reason: 'duel' }]);
  assert.deepEqual(groups.map((g) => g.anchor.type), ['duelResult']);
  const lone = planCutins([{ type: 'houseEvent', charId: 'c2', houseId: 'oneroom', text: '비상금을 찾았다', amount: 30, good: true }]);
  assert.deepEqual([lone.length, isBannerGroup(lone[0])], [1, true]);
  assert.equal(planCutins([ev({ type: 'houseBought', charId: 'c2', houseId: 'oneroom', price: 270 }), { type: 'movingVoucher', charId: 'c2', action: 'used', amount: 30 }]).length, 1);
  assert.equal(tagLabel(FRIEND.thanks, {}), '🥞 팬케이크 나눠 먹기');
  assert.equal(tagLabel(duelEv({ draw: true }), {}), '⚔️ 눈치 풀뽑기 · 무승부');
});

test('policy: the duel and the awards are for everybody, a friend event for its people, 리모델링 for the owner', () => {
  const group = (e) => planCutins([e])[0];
  const how = (e, mine) => classifyGroup(group(e), { mine: new Set(mine), mode: 'compact' });
  assert.ok(isBigGroup(group(duelEv())));
  assert.equal(how(duelEv(), []), 'full');
  assert.equal(how(FRIEND.thanks, ['c1']), 'full');
  assert.ok(isOwnGroup(group(FRIEND.santa), new Set(['c4'])));
  assert.equal(how(FRIEND.thanks, ['c4']), 'banner');
  const fix = ev({ type: 'remodelResult', charId: 'c2', houseId: 'oneroom', name: '벽지', before: 300, after: 340, delta: 40, cost: 30, outcome: 'up' });
  assert.equal(how(fix, ['c2']), 'full');
  assert.equal(how(fix, ['c1']), 'banner');
});

test('extendSpec: a board replaces cast, sign and chips; the banner keeps a face and one line', () => {
  const spec = { cast: [{ char: chars[0] }], chips: [], text: [], sign: { text: 'x' }, badge: { icon: 'x' }, autoMs: 3000 };
  const run = (e, base = spec) => cut.extendSpec({ ...base }, { ...planCutins([e])[0] }, { characters: chars, meta, owner: true });
  for (const [kind, e] of Object.entries(FRIEND)) {
    const s = run(e);
    assert.deepEqual([s.board.id, s.cast.length, s.sign, s.badge], [kind, 0, null, null]);
    assert.ok(s.face, kind);
    assert.ok(s.strip.line && !/undefined|NaN/.test(s.strip.line), kind);
  }
  const duel = run(duelEv());
  assert.deepEqual([duel.board.id, duel.face.id, duel.strip.line], ['duel', 'c1', '치이카와 승리! +60만원']);
  const fix = run(ev({ type: 'remodelResult', charId: 'c2', houseId: 'oneroom', name: '벽지', before: 300, after: 280, delta: -20, cost: 30, outcome: 'down' }));
  assert.equal(fix.strip.line, '집값 −20만원 (공사비 30만원)');
  const baby = (twin) => ev({ type: 'childBorn', charId: 'c2', child: { id: 'ch1', name: '자두', species: 'hedgehog', avatar: { pet: 'hedgehog' } }, ...(twin ? { twin } : {}) });
  assert.equal(run(baby(null)).board, undefined);
  const twins = run(baby({ id: 'ch2', name: '방울', species: 'hamster', avatar: { pet: 'hamster' } }), { ...spec, cast: [{ char: chars[1] }, { char: { id: 'ch1', name: '자두' }, role: 'baby' }, { char: { id: 'ch2', name: '방울' }, role: 'baby' }] });
  assert.deepEqual([twins.board.id, twins.board.view.rows.length], ['twins', 3]);
  assert.equal(run(ev({ type: 'married', charId: 'c2' })).cast.length, 1);
});
