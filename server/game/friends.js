// 친구 사건 (content additions, point 9): star events that involve other characters. events.json entries carry a `kind`;
// EVENT_KINDS (hooks.js) maps it to {can, run} and spaces.js `runEvent` calls them. Kinds:
//   thanks  고마운 친구 — prompt `friendPick`: both get bank money, the friend 매력 +1
//   praise  칭찬 릴레이 — prompt `friendAll` (notSelf): the most named character wins 매력 +2 + money (tie → the poorer one)
//   visit   병문안 — prompt `friendPick` of the injured friends: the friend heals at once, bank money for the visitor
//   ladder  사다리 타기 — no prompt: one random loser treats everybody (small, never into debt)
//   trip    다 같이 여행 — prompt `friendAll` (같이 간다 / 쉴래): ≥ 2 travellers pay and gain 매력 + 운
//   santa   비밀 산타 — no prompt: everybody draws one other character, who gets bank money
//   groupGift 생일 파티 (the prompt itself lives in spaces.js) — here only its rule: counts as an everybody event
// "Friends" = the other unfinished characters. The everybody events (GROUP_KINDS) happen at most GROUP_EVENT_MAX times
// per game (`room.groupEvents`). Numbers and texts come from the event entry (both worlds). One result event
// `friendEvent {charId, eventId, kind, title, text, targetId|null, results [{charId, amount, stats, role}], votes|null}`
// comes before its moneyChanged / statChanged (reason `friendEvent`); votes are counts only — who named whom stays secret.
import { addLog, addStats, changeMoney, charById, emit, netWorth, statText, won } from './effects.js';
import { syncInjuryCard } from './cards.js';
import { bankGain } from './flow.js';
import { ENSURE_HOOKS, EVENT_KINDS, addHook } from './hooks.js';
import { fillLine } from './presentation.js';
import { openPrompt, registerPrompts } from './prompts.js';

/** Everybody events of one game: 칭찬 릴레이 / 다 같이 여행 / 생일 파티 together. */
export const GROUP_EVENT_MAX = 2;
export const GROUP_KINDS = ['praise', 'trip', 'groupGift'];
export const FRIEND_KINDS = ['thanks', 'praise', 'visit', 'ladder', 'trip', 'santa'];
const KIDS_ERAS = ['baby', 'elem', 'middle', 'high'];
const REASON = 'friendEvent';

/** The other unfinished characters, in turn order. */
export const friendsOf = (room, c) => (room.turn?.order ?? room.characters.map((x) => x.id)).map((id) => charById(room, id)).filter((x) => x && x.id !== c.id && !x.finished);
const isInjured = (x) => (x.job?.injured ?? 0) > 0;
const injuredFriends = (room, c) => friendsOf(room, c).filter(isInjured);
const poorestFirst = (a, b) => netWorth(a) - netWorth(b) || (a.seq ?? 0) - (b.seq ?? 0);
const poorest = (list) => [...list].sort(poorestFirst)[0] ?? null;

/** Everybody events still allowed in this game? */
export const groupEventsLeft = (room) => (room.groupEvents ?? 0) < GROUP_EVENT_MAX;
const countGroupEvent = (room) => (room.groupEvents = (room.groupEvents ?? 0) + 1);

/** The events.json entry of a prompt / result (the room's world); a removed one falls back to its kind. */
function eventOf(tx, { eventId, kind }) {
  const list = tx.data.events?.events ?? [];
  return list.find((e) => e.id === eventId) ?? list.find((e) => e.kind === kind) ?? { id: eventId, kind, title: '친구 사건', text: '{name}' };
}

const fill = (text, vars) => fillLine(text ?? '', vars);
const label = (ev) => `${ev.icon ? `${ev.icon} ` : ''}${ev.title ?? ''}`.trim();
/** Bank money of a kind for an era: the kids eras have their own (smaller) amount when given. */
const amountOf = (ev, eraId) => (KIDS_ERAS.includes(eraId) ? ev.kidsAmount ?? ev.amount : ev.amount) ?? 0;
const statList = (map) => Object.entries(map ?? {}).map(([stat, delta]) => ({ stat, delta }));

/**
 * Emit the result, then the money / stat follow-ups and one log line. `rows` = [{c, amount, stats?: {…}, role}];
 * `bank: false` rows move money between characters (no income multipliers). The rows' stats are filled with what was
 * really gained (caps, 성장 버프).
 */
function finish(tx, c, ev, { text, targetId = null, rows, votes = null }) {
  const results = rows.map((r) => ({ charId: r.c.id, amount: r.amount ?? 0, stats: [], role: r.role }));
  const res = emit(tx, 'friendEvent', { charId: c.id, eventId: ev.id, kind: ev.kind, title: ev.title ?? '', text, targetId, results, votes, ...(ev.tone ? { tone: ev.tone } : {}), ...(ev.emotion ? { emotion: ev.emotion } : {}) });
  rows.forEach((r, i) => {
    if (r.amount) changeMoney(tx, r.c, r.amount, REASON, { eventId: ev.id, emotion: r.amount > 0 ? 'joy' : 'sweat', tone: r.amount > 0 ? 'good' : 'neutral' });
    if (r.stats) results[i].stats = addStats(tx, r.c, r.stats, REASON);
  });
  const parts = results
    .map((r) => {
      const bits = [r.amount ? `${r.amount > 0 ? '+' : '-'}${won(Math.abs(r.amount))}` : '', r.stats.length ? statText(tx.data, r.stats) : ''].filter(Boolean);
      return bits.length ? `${charById(tx.room, r.charId)?.name} ${bits.join(', ')}` : '';
    })
    .filter(Boolean);
  addLog(tx, `${label(ev)}: ${text}${parts.length ? ` (${parts.join(' · ')})` : ''}`, { tone: 'good', charId: c.id, emotion: 'joy', eventId: ev.id });
  return res;
}

// ---------- results ----------

function resolveThanks(tx, c, ev, friend) {
  const base = amountOf(ev, c.era);
  finish(tx, c, ev, {
    text: fill(ev.done, { name: c.name, target: friend.name }),
    targetId: friend.id,
    rows: [
      { c, amount: bankGain(tx, c, base), role: 'giver' },
      { c: friend, amount: bankGain(tx, friend, base), stats: ev.stats, role: 'receiver' },
    ],
  });
}

function resolveVisit(tx, c, ev, friend) {
  finish(tx, c, ev, {
    text: fill(ev.done, { name: c.name, target: friend.name }),
    targetId: friend.id,
    rows: [
      { c, amount: bankGain(tx, c, amountOf(ev, c.era)), role: 'giver' },
      { c: friend, amount: 0, role: 'receiver' },
    ],
  });
  if (isInjured(friend)) {
    friend.job.injured = 0; // the friend is well again: the 🤕 card leaves the hand
    syncInjuryCard(tx, friend);
  }
}

/** 칭찬 릴레이: every answer names one other character; 「아무나」 / no answer / oneself = a seeded other one. */
function resolvePraise(tx, c, ev, p) {
  const voters = p.forCharacterIds.map((id) => charById(tx.room, id)).filter(Boolean);
  const votes = {};
  for (const v of voters) {
    const others = voters.filter((x) => x.id !== v.id);
    if (!others.length) continue;
    const named = others.find((x) => p.answers[v.id] === `friend:${x.id}`) ?? tx.rng.pick(others);
    votes[named.id] = (votes[named.id] ?? 0) + 1;
  }
  const best = Math.max(0, ...Object.values(votes));
  const winner = poorest(voters.filter((x) => votes[x.id] === best && best > 0)) ?? c;
  finish(tx, c, ev, {
    text: fill(ev.done, { name: c.name, target: winner.name }),
    targetId: winner.id !== c.id ? winner.id : null,
    rows: [{ c: winner, amount: bankGain(tx, winner, amountOf(ev, c.era)), stats: ev.stats, role: 'winner' }],
    votes,
  });
}

/** 다 같이 여행: everyone who joins (and can pay) goes — with fewer than two nobody goes and nobody pays. */
function resolveTrip(tx, c, ev, p) {
  const price = p.context.cost ?? ev.price ?? 0;
  const all = p.forCharacterIds.map((id) => charById(tx.room, id)).filter(Boolean);
  const going = all.filter((x) => p.answers[x.id] === 'join' && (x.money ?? 0) >= price);
  const go = going.length >= 2;
  finish(tx, c, ev, {
    text: go ? fill(ev.done, { name: c.name }) : fill(ev.alone, { name: c.name }),
    rows: all.map((x) => (go && going.includes(x) ? { c: x, amount: -price, stats: ev.stats, role: 'traveller' } : { c: x, amount: 0, role: 'stay' })),
  });
}

/**
 * 사다리 타기: one random friend of the character on the star tile treats everybody (a star never costs its visitor);
 * ≤ `max` in total (kids eras `kidsMax`), never more than its cash.
 */
function resolveLadder(tx, c, ev) {
  const friends = friendsOf(tx.room, c);
  const loser = tx.rng.pick(friends);
  const others = [c, ...friends].filter((x) => x.id !== loser.id);
  const max = KIDS_ERAS.includes(c.era) ? ev.kidsMax ?? ev.max : ev.max;
  const per = Math.min(amountOf(ev, c.era), Math.floor(Math.min(max ?? Infinity, Math.max(0, loser.money ?? 0)) / others.length));
  finish(tx, c, ev, {
    text: fill(per > 0 ? ev.done : ev.broke, { name: c.name, target: loser.name }),
    targetId: loser.id !== c.id ? loser.id : null,
    rows: [{ c: loser, amount: -per * others.length, role: 'loser' }, ...others.map((x) => ({ c: x, amount: per, role: 'receiver' }))],
  });
}

/** 비밀 산타: a random ring — everybody gives to the next one, the bank pays. */
function resolveSanta(tx, c, ev) {
  const all = [c, ...friendsOf(tx.room, c)];
  for (let i = all.length - 1; i > 0; i--) {
    const j = tx.rng.int(0, i);
    [all[i], all[j]] = [all[j], all[i]];
  }
  const base = amountOf(ev, c.era);
  finish(tx, c, ev, {
    text: fill(ev.done, { name: c.name }),
    rows: all.map((x) => ({ c: x, amount: bankGain(tx, x, base), role: 'receiver' })),
  });
}

// ---------- prompts ----------

registerPrompts({
  // one character chooses a friend (고마운 친구 / 병문안)
  friendPick: {
    resultCutin: 'auto', // friendEvent is the anchor
    build(tx, c, { event }) {
      const visit = event.kind === 'visit';
      const friends = visit ? injuredFriends(tx.room, c) : friendsOf(tx.room, c);
      const gain = won(amountOf(event, c.era));
      const stats = statText(tx.data, statList(event.stats));
      return {
        forCharacterIds: [c.id],
        title: label(event),
        text: `${fill(event.text, { name: c.name })} — ${event.ask ?? '누구에게 갈까?'}`,
        options: friends.map((x) => ({
          id: `friend:${x.id}`,
          label: x.name,
          icon: event.icon ?? '💗',
          desc: visit ? `부상이 바로 나아요 · 나는 +${gain}` : `둘 다 +${gain}${stats ? ` · ${x.name} ${stats}` : ''}`,
          targetId: x.id,
          name: x.name,
        })),
        defaultOptionId: `friend:${poorest(friends)?.id}`,
        context: { eventId: event.id, kind: event.kind },
      };
    },
    resolve(tx, p) {
      const c = charById(tx.room, p.charId);
      const ev = eventOf(tx, p.context);
      const friend = charById(tx.room, p.options.find((o) => o.id === p.answers[c.id])?.targetId ?? p.options[0]?.targetId);
      if (!friend) return;
      if (p.context.kind === 'visit') resolveVisit(tx, c, ev, friend);
      else resolveThanks(tx, c, ev, friend);
    },
  },

  // everybody answers at once (칭찬 릴레이 / 다 같이 여행)
  friendAll: {
    resultCutin: 'auto',
    build(tx, c, { event }) {
      const all = [c, ...friendsOf(tx.room, c)];
      const stats = statText(tx.data, statList(event.stats));
      const text = `${fill(event.text, { name: c.name })} ${event.ask ?? ''}`.trim();
      const base = { forCharacterIds: all.map((x) => x.id), title: label(event), text, simultaneous: true };
      if (event.kind === 'trip') {
        const price = event.price ?? 0;
        return {
          ...base,
          options: [
            { id: 'join', label: `같이 간다 (${won(price)})`, icon: '🙋', desc: `두 명 이상이면 출발! ${stats}`, price },
            { id: 'stay', label: '이번엔 쉴래', icon: '🛋️', desc: '돈도 안 들고 아무 일도 없어요' },
          ],
          defaultOptionId: 'stay',
          context: { eventId: event.id, kind: event.kind, cost: price },
        };
      }
      return {
        ...base,
        options: [
          ...all.map((x) => ({ id: `friend:${x.id}`, label: x.name, icon: event.icon ?? '👏', targetId: x.id, name: x.name })),
          { id: 'random', label: '아무나', icon: '🎲', desc: '주사위에게 맡겨요' },
        ],
        defaultOptionId: 'random',
        context: { eventId: event.id, kind: event.kind, notSelf: true }, // nobody names itself (engine 409)
      };
    },
    resolve(tx, p) {
      const c = charById(tx.room, p.charId);
      const ev = eventOf(tx, p.context);
      if (p.context.kind === 'trip') resolveTrip(tx, c, ev, p);
      else resolvePraise(tx, c, ev, p);
    },
  },
});

// ---------- event kinds ----------

const hasFriends = (tx, c) => friendsOf(tx.room, c).length > 0;
const prompt = (kind, group = false) => (tx, c, ev) => {
  if (group) countGroupEvent(tx.room);
  openPrompt(tx, kind, c, { event: ev });
  return true;
};
const instant = (resolve) => (tx, c, ev) => {
  resolve(tx, c, ev);
  return false;
};

Object.assign(EVENT_KINDS, {
  thanks: { can: hasFriends, run: prompt('friendPick') },
  praise: { can: (tx, c) => hasFriends(tx, c) && groupEventsLeft(tx.room), run: prompt('friendAll', true) },
  visit: { can: (tx, c) => injuredFriends(tx.room, c).length > 0, run: prompt('friendPick') },
  ladder: { can: hasFriends, run: instant(resolveLadder) },
  trip: { can: (tx, c) => hasFriends(tx, c) && groupEventsLeft(tx.room), run: prompt('friendAll', true) },
  santa: { can: hasFriends, run: instant(resolveSanta) },
  // 생일 파티: with nobody left to invite it still resolves as a quiet birthday (a log line, no prompt)
  groupGift: {
    can: (tx) => groupEventsLeft(tx.room),
    run(tx, c, ev) {
      if (!hasFriends(tx, c)) {
        addLog(tx, `🎂 ${c.name}의 생일! 초대할 사람이 없어 혼자 조용히 케이크를 먹었다`, { tone: 'info', charId: c.id, emotion: 'sweat', eventId: ev.id });
        return false;
      }
      countGroupEvent(tx.room);
      openPrompt(tx, 'groupGift', c, { event: ev });
      return true;
    },
  },
});

addHook(ENSURE_HOOKS, 'people', 10, (room) => {
  room.groupEvents ??= 0;
});
