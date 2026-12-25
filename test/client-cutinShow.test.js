// Cut-in show rules (ui/cutinShow.js) and pictures (ui/cutinArt.js): tile intro, marquee signs, the ○ / × roulette (never another result
// than the event's), status card, phases, keyboard selection, era title card, studio set, job cards.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SHOW, WHEEL_SEGMENTS, bigStake, chanceFromText, chancePlan, changeText, eraIntro, highlightSign, introTile, moneyLost, nextOption, phasePlan, signFor, statusChange, wheelSegments } from '../public/js/ui/cutinShow.js';
import { chanceHtml, eraCardHtml, jobCardHtml, jobOptionsHtml, marksHtml, moodHtml, signHtml, studioDeskHtml, studioSetHtml, wheelIndex, wheelStop } from '../public/js/ui/cutinArt.js';
import { SCENE_STAND_INS } from '../public/js/ui/cutinMap.js';
import { TILE_FAMILY } from '../public/js/ui/tileArt.js';
import { gameData } from '../server/data/index.js';

const DATA = gameData();
const META = { jobs: DATA.jobs };

test('introTile: the tile of a landing / decision; nothing for prompts without a tile of their own', () => {
  assert.equal(introTile({ anchor: { type: 'landed', tileType: 'salary' } }), 'salary');
  assert.equal(introTile({ anchor: { type: 'landed', tileType: 'stop' } }), null);
  assert.equal(introTile({ anchor: { type: 'treasureFound' } }), 'treasure');
  assert.equal(introTile({ prompt: { kind: 'propose' } }), 'heart');
  assert.equal(introTile({ prompt: { kind: 'date', context: { king: true } } }), 'heart:2', '왕하트');
  assert.equal(introTile({ anchor: { type: 'landed', tileType: 'star', grade: 3 } }), 'star:3', '왕별');
  assert.equal(introTile({ prompt: { kind: 'islandPick' } }), null, 'the second half of one decision');
  assert.equal(introTile({ prompt: { kind: 'military' } }), null);
  assert.equal(introTile({}), null);
  // every card has tile art
  for (const k of ['shop', 'routeChoice', 'passTile', 'habit', 'club', 'exam', 'jobTile', 'jobOffer', 'house', 'hometown', 'temple', 'jeju', 'reversal', 'hunt', 'weed', 'island', 'contest', 'auction', 'date', 'groupGift', 'holiday', 'career']) assert.ok(TILE_FAMILY[introTile({ prompt: { kind: k } })], k);
});

test('signFor: giant lettering says what the event says', () => {
  const t = (a, o) => signFor(a, { meta: META, ...o })?.text ?? null;
  assert.equal(t({ type: 'rankUp', rankName: '대리' }), '승진!');
  assert.equal(t({ type: 'jobChanged', reason: 'hire', jobId: 'chef' }), '취업!');
  assert.equal(t({ type: 'promptResolved', kind: 'exam', result: 'college' }), '합격!');
  assert.equal(t({ type: 'promptResolved', kind: 'exam', result: 'fail' }), '불합격…');
  assert.equal(t({ type: 'proposed', success: true }), '같이 살자!');
  assert.equal(t({ type: 'proposed', success: false }), '다음에…');
  assert.equal(t({ type: 'childBorn' }), '입양!');
  assert.equal(t({ type: 'islandResult', result: 'jackpot', mult: 8 }), '대박!!');
  assert.equal(t({ type: 'islandResult', result: 'bust' }), '쪽박…');
  assert.equal(t({ type: 'finished', place: 1 }), 'GOAL!');
  assert.equal(t({ type: 'finished', retired: 'bust' }), '쪽박…');
  assert.equal(t({ type: 'eraTransition' }, { eraName: '청년' }), '청년 시대');
  assert.equal(t({ type: 'landed', tileType: 'loss' }), null);
  // bad news never gets the bulb marquee
  for (const a of [{ type: 'huntResult', success: false }, { type: 'injured' }, { type: 'contestResult', place: null }]) assert.equal(signFor(a).kind, 'sad');
  assert.match(signHtml(signFor({ type: 'rankUp', rankName: '대리' })), /gx-sign.*data-t="승진!".*대리/s);
  assert.doesNotMatch(signHtml(signFor({ type: 'injured' })), /gx-sign/);
  assert.deepEqual(['good', 'bad', 'love'].map((x) => highlightSign(x).kind), ['gold', 'sad', 'love']);
  // a highlight slide wears the sign its moment had in the game
  const hl = (ref, tone = 'good', o = {}) => highlightSign(tone, ref, o).text;
  assert.equal(hl({ type: 'married' }, 'love'), '집들이 파티!');
  assert.equal(hl({ type: 'islandResult', result: 'jackpot', mult: 8 }), '대박!!');
  assert.equal(hl({ type: 'comeback', from: 4 }, 'result'), '대역전!');
  assert.equal(hl({ type: 'lottoDraw', kuji: true }), '당첨!');
  assert.equal(hl({ type: 'moneyChanged', bankrupt: true }, 'bad'), '빚더미…');
  assert.equal(highlightSign('neutral', { type: 'moneyChanged' }, { amount: -400 }).kind, 'sad');
  assert.equal(highlightSign('good', { type: 'moneyChanged' }, { amount: 400 }).kind, 'gold');
  assert.equal(signHtml(null), '');
  assert.match(signHtml({ text: '<b>', kind: 'gold' }), /&lt;b&gt;/);
});

test('wheelSegments: ten segments in proportion, every possible outcome keeps at least one', () => {
  const count = (g) => wheelSegments(g).reduce((m, id) => ({ ...m, [id]: (m[id] ?? 0) + 1 }), {});
  assert.deepEqual(count([{ id: 'ok', p: 0.64 }, { id: 'no', p: 0 }]), { ok: 6, no: 4 });
  assert.deepEqual(count([{ id: 'ok', p: 0.97 }, { id: 'no', p: 0 }]), { ok: 9, no: 1 });
  assert.deepEqual(count([{ id: 'ok', p: 0.02 }, { id: 'no', p: 0 }]), { ok: 1, no: 9 });
  assert.deepEqual(count([{ id: 'best', p: 0.21 }, { id: 'ok', p: 0.46 }, { id: 'no', p: 0 }]), { best: 2, ok: 5, no: 3 });
  assert.equal(wheelSegments([{ id: 'ok', p: 1 }, { id: 'no', p: 0 }]).length, WHEEL_SEGMENTS);
});

test('chancePlan: the wheel always stops on the result of the event', () => {
  for (const chance of [0.01, 0.05, 0.3, 0.64, 0.9, 0.99, 1]) {
    for (const success of [true, false]) {
      for (let i = 0; i < 12; i++) {
        const events = [
          { type: 'proposed', charId: `c${i}`, chance, success },
          { type: 'huntResult', charId: `c${i}`, chance, success },
          { type: 'weedResult', action: 'exam', charId: `c${i}`, chance, success },
          { type: 'submapResult', submap: 'temple', optionId: 'wish', charId: `c${i}`, chance, result: success ? 'wishOk' : 'wishFail' },
          { type: 'promptResolved', kind: 'passTile', charId: `c${i}`, chance, result: success ? 'wishOk' : 'wishFail' },
        ];
        for (const e of events) {
          const p = chancePlan(e, { seed: i });
          assert.equal(p.win, success, `${e.type} ${chance}`);
          assert.equal(p.segs.length, WHEEL_SEGMENTS);
          assert.equal(p.segs[p.stop], success ? 'ok' : 'no');
          assert.equal(p.rows[p.stop].mark, success ? '○' : '×');
          assert.equal(wheelIndex(wheelStop(p.stop, WHEEL_SEGMENTS), WHEEL_SEGMENTS), p.stop);
          assert.deepEqual(chancePlan(e, { seed: i }), p, 'the same on every screen');
        }
      }
    }
  }
  // 1st / 2nd / nothing of a contest, 수능 with the printed odds of my choice
  for (const [place, id] of [[1, 'best'], [2, 'ok'], [null, 'no']]) {
    const p = chancePlan({ type: 'contestResult', charId: 'c1', chance: 0.3, place });
    assert.equal(p.segs[p.stop], id);
  }
  const exam = chancePlan({ type: 'promptResolved', kind: 'exam', result: 'elite', charId: 'c1' }, { choice: { kind: 'exam', desc: '지력 승부 · 합격 약 67% (명문대 21%)' } });
  assert.equal(exam.segs[exam.stop], 'best');
  assert.match(exam.percent, /67%/);
  // no odds to show → no wheel
  assert.equal(chancePlan({ type: 'rankUp', charId: 'c1' }), null, 'a passive promotion was not my gamble');
  assert.equal(chancePlan({ type: 'weedResult', action: 'work' }), null);
  assert.equal(chancePlan({ type: 'weedResult', action: 'exam', payday: true, chance: 0.5, success: true }), null);
  assert.equal(chanceFromText('성공 확률 약 89%'), 0.89);
  assert.equal(chanceFromText('무료'), null);
  const html = chanceHtml(chancePlan({ type: 'proposed', charId: 'c1', chance: 0.64, success: false }));
  assert.equal((html.match(/class="cw-row/g) ?? []).length, 10);
  assert.match(html, /성공 확률 64%/);
});

test('wheelStop / wheelIndex: the segment under the ball, any number of turns', () => {
  for (const n of [8, 10]) for (let i = 0; i < n; i++) for (const jitter of [-1, 0, 1]) assert.equal(wheelIndex(wheelStop(i, n, { turns: 5, jitter }), n), i);
});

test('chancePlan: 한방역전섬 = the ten numbers themselves, the wheel stops on the rolled one', () => {
  const ev = { type: 'islandResult', charId: 'c1', tier: 'half', stake: 300, mult: 3, covers: [9, 10, 1], roll: 10, win: true, result: 'win' };
  const p = chancePlan(ev);
  assert.deepEqual(p.segs.map((id, i) => (id === 'ok' ? i + 1 : 0)).filter(Boolean), [1, 9, 10]); // every number is a segment
  assert.deepEqual([p.stop, p.outcome, p.win, p.all], [9, 'ok', true, true]);
  assert.match(p.percent, /300만원 걸고 맞히면 ×3/);
  const bust = chancePlan({ ...ev, tier: 'all', covers: [4], roll: 7, win: false, result: 'bust' });
  assert.deepEqual([bust.stop, bust.outcome, bust.segs[6]], [6, 'no', 'no']);
  assert.match(bust.rows[6].label, /쪽박/);
  assert.equal(chancePlan({ type: 'islandResult', result: 'retire', place: 2 }), null); // nothing rolled
});

test('statusChange / changeText: my deltas of the group, a Korean sentence', () => {
  const g = { money: [{ charId: 'c1', delta: 30 }, { charId: 'c2', delta: 99 }, { charId: 'c1', delta: -10 }], stats: [{ charId: 'c1', stat: 'int', delta: 1 }, { charId: 'c1', stat: 'luck', delta: 1 }, { charId: 'c1', stat: 'luck', delta: -1 }] };
  assert.deepEqual(statusChange(g, 'c1'), { money: 20, int: 1 });
  assert.equal(statusChange(g, 'c3'), null);
  assert.equal(statusChange(g, null), null);
  assert.equal(changeText('치이카와', { int: 1 }), '치이카와의 지력이 1 올랐다!');
  assert.equal(changeText('우사기', { money: -40 }), '우사기는 40만원을 썼다…');
  assert.equal(changeText('뚱이', null), '');
  // money that was gambled away is lost, not spent
  const lost = { money: [{ charId: 'c1', delta: -300, reason: 'island' }, { charId: 'c1', delta: -20, reason: 'shop' }] };
  assert.equal(moneyLost(lost, 'c1'), true);
  assert.equal(moneyLost({ money: [{ charId: 'c1', delta: -90, reason: 'house' }] }, 'c1'), false);
  assert.equal(moneyLost(lost, 'c2'), false);
  assert.equal(changeText('우사기', { money: -300 }, { lost: true }), '우사기는 300만원을 잃었다…');
});

test('bigStake: half the cash or more is asked about once more', () => {
  const p = { context: { cash: 1000 } };
  const all = bigStake(p, { id: 'bet:all', stake: 1000, chance: 0.1, bust: true });
  assert.equal(all.text, '정말 전 재산을 걸까요?');
  assert.match(all.sub, /1,000만원.*10%.*빈털터리/);
  assert.equal(bigStake(p, { id: 'bet:half', stake: 500, chance: 0.3 }).text, '정말 500만원을 걸까요?');
  assert.equal(bigStake(p, { id: 'bet:little', stake: 100 }), null);
  assert.equal(bigStake(p, { id: 'pass' }), null);
  assert.equal(bigStake({}, { id: 'horse:2', stake: 60 }, { cash: 100 }).share, 0.6);
  assert.equal(bigStake({}, { id: 'horse:2', stake: 60 }), null); // cash unknown
});

test('phasePlan: intro and roulette only for my own cut-ins; fast-forward, reduced motion and a short deadline skip them', () => {
  const spec = { autoMs: 7000, own: true, intro: 'salary', chance: {}, card: {} };
  const p = phasePlan(spec);
  assert.equal(p.introMs, SHOW.introMs);
  assert.ok(p.introMs >= 700 && p.introMs <= 900);
  assert.equal(p.wheelMs, SHOW.wheelSpinMs + SHOW.wheelHoldMs);
  assert.ok(p.cardAt >= SHOW.cardAtMin && p.cardAt < 7000 - 900);
  for (const env of [{ reduced: true }, { fast: true }]) assert.deepEqual([phasePlan(spec, env).introMs, phasePlan(spec, env).wheelMs], [0, 0]);
  assert.deepEqual([phasePlan({ ...spec, own: false }).introMs, phasePlan({ ...spec, own: false }).wheelMs], [0, 0]);
  // 한방역전섬 turns for everybody who watches
  assert.ok(phasePlan({ ...spec, own: false, chance: { all: true } }).wheelMs > 0);
  assert.equal(phasePlan({ ...spec, own: false, chance: { all: true } }, { fast: true }).wheelMs, 0);
  const prompt = { own: true, prompt: true, intro: 'shop', chance: {}, card: {} };
  assert.equal(phasePlan(prompt).introMs, SHOW.introMs);
  assert.equal(phasePlan(prompt).wheelMs, 0);
  assert.equal(phasePlan(prompt).cardAt, null);
  assert.equal(phasePlan(prompt, { deadlineLeft: 5000 }).introMs, 0, 'no card in front of a decision that is running out');
  assert.equal(phasePlan({ ...spec, autoMs: 2000 }).cardAt, null, 'a card that would only flash stays a tap away');
});

test('nextOption: arrows walk columns and rows, wrap at the ends', () => {
  const list = [0, 1, 2].map((i) => ({ x: 0, y: i * 50, w: 300, h: 40 }));
  assert.equal(nextOption(list, -1, 'ArrowDown'), 0);
  assert.equal(nextOption(list, -1, 'ArrowUp'), 2);
  assert.equal(nextOption(list, 0, 'ArrowDown'), 1);
  assert.equal(nextOption(list, 2, 'ArrowDown'), 0);
  assert.equal(nextOption(list, 0, 'ArrowUp'), 2);
  // three cards in a row + a wide pass button below
  const cards = [{ x: 0, y: 0, w: 90, h: 100 }, { x: 100, y: 0, w: 90, h: 100 }, { x: 200, y: 0, w: 90, h: 100 }, { x: 60, y: 120, w: 170, h: 40 }];
  assert.equal(nextOption(cards, 0, 'ArrowRight'), 1);
  assert.equal(nextOption(cards, 1, 'ArrowDown'), 3);
  assert.equal(nextOption(cards, 3, 'ArrowUp'), 1);
  assert.equal(nextOption([], 0, 'ArrowDown'), -1);
});

test('era title card: lettering, a picture of that time, three things; without a picture the plain wash', () => {
  for (const e of DATA.eras.eras) {
    const c = eraIntro({ eraId: e.id, name: e.name });
    assert.match(c.text, /시대$/);
    assert.equal(c.things.length, 3);
    assert.ok(c.scene && !(c.scene in SCENE_STAND_INS), `${e.id}: a scene that has its own picture`);
    const html = eraCardHtml(c, { bg: '/bg/x.webp' });
    assert.match(html, new RegExp(`data-t="${c.text}"`));
    assert.match(html, /<img class="ce-bg" src="\/bg\/x\.webp"/);
    assert.doesNotMatch(html, /<path/, 'no drawn scenery');
    assert.doesNotMatch(eraCardHtml(c), /ce-bg/);
  }
  assert.equal(eraIntro({ eraId: 'young' }), null);
});

test('studio set: monitor topic (escaped), desk; reaction marks and moods', () => {
  assert.match(studioSetHtml({ icon: '📰', title: '<키메라>', sub: '뉴스 속보' }), /&lt;키메라&gt;.*뉴스 속보/s);
  assert.match(studioSetHtml(), /인생 방송국/);
  assert.match(studioDeskHtml(), /인생 방송국/);
  for (const e of ['joy', 'love', 'cry', 'sweat', 'shock', 'angry', 'shy']) assert.match(marksHtml(e), new RegExp(`ci-marks m-${e}`));
  assert.equal(marksHtml('neutral'), '');
  assert.equal(moodHtml(''), '');
  assert.match(moodHtml('rays'), /rays/);
});

test('job cards: offers with first pay and requirement badges; the RANK UP card names the next rank', () => {
  const who = { id: 'c1', name: '치이카와', stats: { int: 1, str: 9, charm: 1, luck: 1 }, cards: [], education: 'none', avatar: { character: 'chiikawa', props: {} } };
  const p = { promptId: 'q1', kind: 'jobOffer', options: [{ id: 'chef', jobId: 'chef', label: '셰프', desc: '불 앞에서 버텨요 · 첫 월급 25만원', requires: { stats: { str: 3 } } }, { id: 'doctor', jobId: 'doctor', label: '의사', requires: { stats: { int: 7 } }, disabled: true }] };
  const html = jobOptionsHtml(p, who, { jobs: DATA.jobs });
  assert.match(html, /data-choose="chef" data-prompt="q1" data-char="c1"/);
  assert.match(html, /첫 월급/);
  assert.match(html, /불 앞에서 버텨요/);
  assert.match(html, /data-choose="doctor"[^>]*disabled/);
  assert.match(html, /ci-opt-badge miss/);
  assert.equal(jobOptionsHtml({ kind: 'habit', options: [{ id: 'study' }] }, who, { jobs: DATA.jobs }), null);
  const card = jobCardHtml(who, { jobId: 'chef', rank: 1, jobs: DATA.jobs });
  assert.match(card, /다음 랭크/);
  assert.equal(jobCardHtml(null, { jobId: 'chef' }), '');
});
