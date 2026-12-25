// 같은 칸에서 만나면 한판 (content addition, point 11): in 청년 / 중년 a character whose move ends on a tile where another
// player's character stands plays a short game with it — 가위바위보 (rps), 눈치 룰렛 (sum) or 먼저 탭하기 (tap). Both owners
// answer one simultaneous prompt `duel` with its own 20 s clock; picks stay secret until `duelResult`. The winner gets a
// prize from the bank, the loser a consolation and 운 +1 — nobody ever pays. Everyone outside may cheer for a side
// (`cheer` action), which never blocks the game. Rules: `balance.duel`; caps: once per turn and round, `everyRounds`
// rounds between two duels of a character, `maxPerGame` per game (빠른 인생: `balance.pace.quick.duelMax`).
//
// State: room.duels {count, lastRound}, character.lastDuelRound (null = may duel), turn.duelChecked,
// pending.values {charId: reactionMs} and pending.cheers {charId: targetId} (view.js shows only the viewer's own).
import { addLog, addStats, assertOwner, changeMoney, charById, emit, fail, josa, round5, statText, won } from './effects.js';
import { bankGain, paceCfg, paceValue } from './flow.js';
import { ENSURE_HOOKS, TURN_HOOKS, addHook } from './hooks.js';
import { tileAt } from './board.js';
import { openPrompt, registerPrompts } from './prompts.js';

export const DUEL_GAMES = ['rps', 'sum', 'tap'];
export const RPS = ['rock', 'scissors', 'paper'];
const BEATS = { rock: 'scissors', scissors: 'paper', paper: 'rock' };
const RPS_ICON = { rock: '✊', scissors: '✌️', paper: '✋' };
const RPS_NAME = { rock: '바위', scissors: '가위', paper: '보' };
const SUM_MAX = 5;
/** 눈치 룰렛: up to this difference the bigger number wins, beyond it the smaller one (each of 1–5 beats two and loses to two). */
const SUM_GAP = 2;

const duelCfg = (data) => data?.balance?.duel ?? null;
/** Definition {id, name, icon, rule} of a duel game in the room's world. */
export const duelGame = (data, id) => (duelCfg(data)?.games ?? []).find((g) => g.id === id) ?? { id, name: '한판', icon: '⚔️', rule: '' };

/** Owner of a character for "another player's character": a session, every CPU on its own. */
const ownerOf = (c) => (c.ownerSessionId && c.ownerSessionId !== 'cpu' ? `s:${c.ownerSessionId}` : `c:${c.id}`);
const isCpuChar = (c) => c.ownerSessionId === 'cpu';

/** Room / character fields of saves from before the duels (idempotent). */
export function ensureDuels(room) {
  room.duels ??= { count: 0, lastRound: 0 };
  for (const c of room.characters ?? []) c.lastDuelRound ??= null;
}

/** Most duels of one game (빠른 인생 has its own cap). */
export const duelLimit = (room, data) => paceValue(room, data, 'duelMax', duelCfg(data)?.maxPerGame ?? 0);

/** May this character duel in `round` (cooldown over, still on the board)? */
const rested = (c, round, every) => !c.finished && (c.lastDuelRound == null || c.lastDuelRound <= round - every);

/**
 * Characters `c` can duel now: standing on the same tile (era, route, index), another owner, rested; CPU against CPU
 * only in rooms without people. Empty when duels are off here (era, tile type, caps).
 */
export function duelOpponents(room, data, c) {
  const cfg = duelCfg(data);
  const round = room.turn?.round ?? 0;
  if (!cfg || !(cfg.eras ?? []).includes(c.era) || !rested(c, round, cfg.everyRounds ?? 0)) return [];
  const duels = room.duels ?? { count: 0, lastRound: 0 };
  if (duels.count >= duelLimit(room, data) || duels.lastRound === round) return [];
  const tile = tileAt(room.board, c.position);
  if (!tile || (cfg.skipTiles ?? ['start', 'stop', 'merge', 'salary']).includes(tile.type)) return [];
  const people = room.characters.some((x) => !isCpuChar(x));
  const p = c.position;
  return room.characters.filter(
    (x) =>
      x.id !== c.id &&
      ownerOf(x) !== ownerOf(c) &&
      x.position?.eraIndex === p.eraIndex &&
      (x.position.route ?? 'main') === (p.route ?? 'main') &&
      x.position.index === p.index &&
      rested(x, round, cfg.everyRounds ?? 0) &&
      !(people && isCpuChar(x) && isCpuChar(c)),
  );
}

/** The game of the next duel: the three games take turns from a start seeded by the room. */
export const nextDuelGame = (room) => DUEL_GAMES[(((room.seed ?? 0) >>> 0) + (room.duels?.count ?? 0)) % DUEL_GAMES.length];

/** TURN hook: the current character meets someone on its tile → `duelStarted` + the prompt. @returns true when opened */
function duelStep(tx, c) {
  const { room, data } = tx;
  if (room.turn.duelChecked) return false;
  room.turn.duelChecked = true; // once per turn, also when nobody is here
  const others = duelOpponents(room, data, c);
  if (!others.length) return false;
  openDuel(tx, c, others.length === 1 ? others[0] : tx.rng.pick(others));
  return true;
}

/** Open a duel between `a` (the one who moved) and `b`; `game` for tests. */
export function openDuel(tx, a, b, game = nextDuelGame(tx.room)) {
  const { room, data } = tx;
  ensureDuels(room);
  const round = room.turn.round ?? 0;
  const def = duelGame(data, game);
  room.duels = { count: room.duels.count + 1, lastRound: round };
  a.lastDuelRound = round;
  b.lastDuelRound = round;
  const tileId = tileAt(room.board, a.position)?.id ?? null;
  emit(tx, 'duelStarted', { charId: a.id, targetId: b.id, tileId, game });
  addLog(tx, `⚔️ ${josa(a.name, '과/와')} ${josa(b.name, '이/가')} 같은 칸에서 만났다! ${def.icon} ${def.name} 한판!`, { tone: 'info', charId: a.id, emotion: 'shock' });
  const p = openPrompt(tx, 'duel', a, { b, game, tileId });
  p.values = {}; // tap: reaction ms per character (secret)
  p.cheers = {}; // {charId: targetId} of the characters outside the duel (secret)
  return p;
}

/** The three games' options: a plain list is enough to play (old clients), `random` / `miss` = no answer. */
function duelOptions(game, def) {
  const random = { id: 'random', label: '🎲 아무거나', icon: '🎲', desc: '운에 맡겨요' };
  if (game === 'rps') return [...RPS.map((id) => ({ id, label: `${RPS_ICON[id]} ${RPS_NAME[id]}`, icon: RPS_ICON[id] })), random];
  if (game === 'sum') return [...Array.from({ length: SUM_MAX }, (_, i) => ({ id: `n:${i + 1}`, n: i + 1, label: `${i + 1}${def.unit ?? ''}`, icon: def.icon })), random];
  return [
    { id: 'tap', label: '⚡ 지금이야!', icon: '⚡', desc: '신호가 뜨면 바로 눌러요' },
    { id: 'miss', label: '🙈 놓쳤다', icon: '🙈', desc: '신호를 놓쳤거나 먼저 눌렀어요' },
  ];
}

const pick = (list, rng) => list[rng.int(0, list.length - 1)];

/** What each side played: rps / sum — an unanswered or `random` choice is drawn here; tap — ms, or missed. */
function readPick(tx, p, id) {
  const { game } = p.context;
  const ans = p.answers?.[id];
  if (game === 'tap') {
    const ms = ans === 'tap' && Number.isInteger(p.values?.[id]) ? p.values[id] : null;
    return { pick: ms == null ? null : 'tap', ms, missed: ms == null };
  }
  if (game === 'rps') return { pick: RPS.includes(ans) ? ans : pick(RPS, tx.rng), ms: null, missed: false };
  const n = /^n:([1-5])$/.exec(ans ?? '')?.[1];
  return { pick: `n:${n ?? tx.rng.int(1, SUM_MAX)}`, ms: null, missed: false };
}

const numOf = (pk) => Number(String(pk.pick).slice(2));

/** Winner of two picks: 'a' | 'b' | null (draw). */
export function duelWinner(game, a, b) {
  if (game === 'tap') {
    if (a.ms === b.ms) return null; // equal, or both missed
    if (a.ms == null) return 'b';
    if (b.ms == null) return 'a';
    return a.ms < b.ms ? 'a' : 'b';
  }
  if (a.pick === b.pick) return null;
  if (game === 'rps') return BEATS[a.pick] === b.pick ? 'a' : 'b';
  const [x, y] = [numOf(a), numOf(b)];
  return (Math.abs(x - y) <= SUM_GAP ? x > y : x < y) ? 'a' : 'b';
}

const pickText = (game, pk, def) => {
  if (game === 'tap') return pk.missed ? '놓침' : `${(pk.ms / 1000).toFixed(2)}초`;
  return game === 'rps' ? RPS_ICON[pk.pick] : `${numOf(pk)}${def.unit ?? ''}`;
};

registerPrompts({
  duel: {
    resultCutin: 'auto', // duelResult is the anchor
    build(tx, a, { b, game, tileId }) {
      const cfg = duelCfg(tx.data);
      const def = duelGame(tx.data, game);
      const gain = paceCfg(tx.room, tx.data)?.gain ?? 1;
      const signal = game === 'tap' ? { signalAfterMs: tx.rng.int(cfg.tap.signal[0], cfg.tap.signal[1]) } : {};
      return {
        forCharacterIds: [a.id, b.id],
        simultaneous: true,
        timeoutMs: cfg.timeoutMs,
        title: cfg.title,
        text: `${cfg.intro} ${a.name} 대 ${b.name} — ${def.icon} ${def.name}: ${def.rule}`,
        options: duelOptions(game, def),
        defaultOptionId: game === 'tap' ? 'miss' : 'random',
        context: {
          game,
          gameName: def.name,
          a: a.id,
          b: b.id,
          tileId,
          prize: round5((cfg.prize?.[a.era] ?? 0) * gain),
          consolation: round5((cfg.consolation ?? 0) * gain),
          playMs: cfg.playMs,
          openedAt: tx.now,
          ...signal,
        },
      };
    },
    /**
     * A tap carries its reaction time `value` (ms, measured on the phone from the signal): a whole number in range, and
     * the server must have waited at least that long (sessions only) — else it was a false start, i.e. `miss`.
     */
    onAnswer(tx, p, c, action) {
      if (p.context?.game !== 'tap' || action.optionId !== 'tap') return action.optionId;
      const t = duelCfg(tx.data)?.tap ?? {};
      const ms = typeof action.value === 'string' && /^\d{1,5}$/.test(action.value) ? Number(action.value) : action.value;
      if (!Number.isInteger(ms) || ms < (t.min ?? 80) || ms > (t.max ?? 5000)) return 'miss';
      const { openedAt, signalAfterMs = 0 } = p.context;
      if (action.actor?.sessionId && Number.isFinite(openedAt) && tx.now - openedAt + (t.graceMs ?? 50) < signalAfterMs + ms) return 'miss';
      (p.values ??= {})[c.id] = ms;
      return 'tap';
    },
    resolve(tx, p) {
      const { room, data } = tx;
      const cfg = duelCfg(data);
      const { game } = p.context;
      const a = charById(room, p.context.a);
      const b = charById(room, p.context.b);
      const def = duelGame(data, game);
      const picks = { [a.id]: readPick(tx, p, a.id), [b.id]: readPick(tx, p, b.id) };
      const side = duelWinner(game, picks[a.id], picks[b.id]);
      const winner = side === 'a' ? a : side === 'b' ? b : null;
      const loser = winner ? (winner === a ? b : a) : null;
      const base = cfg.prize?.[a.era] ?? 0;
      const amounts = winner
        ? { [winner.id]: bankGain(tx, winner, base), [loser.id]: bankGain(tx, loser, cfg.consolation ?? 0) }
        : { [a.id]: bankGain(tx, a, base / 2), [b.id]: bankGain(tx, b, base / 2) };
      const first = winner ?? a;
      const second = winner ? loser : b;
      const cheers = Object.entries(p.cheers ?? {}).flatMap(([charId, targetId]) => {
        const c = charById(room, charId);
        if (!c || c.finished) return [];
        const right = !!winner && targetId === winner.id;
        return [{ charId, targetId, right, amount: right ? bankGain(tx, c, cfg.cheer ?? 0) : 0 }];
      });
      emit(tx, 'duelResult', {
        charId: first.id,
        targetId: second.id,
        game,
        gameName: def.name,
        draw: !winner,
        winnerId: winner?.id ?? null,
        prize: amounts[first.id],
        consolation: amounts[second.id],
        picks,
        sum: game === 'sum' ? numOf(picks[a.id]) + numOf(picks[b.id]) : null,
        gap: game === 'sum' ? Math.abs(numOf(picks[a.id]) - numOf(picks[b.id])) : null,
        cheers,
      });
      for (const c of [first, second]) if (amounts[c.id]) changeMoney(tx, c, amounts[c.id], 'duel', { emotion: 'joy', tone: 'good' });
      const score = `${first.name} ${pickText(game, picks[first.id], def)} vs ${second.name} ${pickText(game, picks[second.id], def)}`;
      if (winner) {
        const changes = addStats(tx, loser, cfg.loserStats ?? {}, 'duel');
        addLog(tx, `🏆 ${def.name} 한판, ${winner.name} 승리! +${won(amounts[winner.id])} (${score})`, { tone: 'good', charId: winner.id, emotion: 'joy' });
        addLog(tx, `🍀 ${josa(loser.name, '은/는')} 위로금 +${won(amounts[loser.id])}${changes.length ? ` · ${statText(data, changes)}` : ''}`, { tone: 'info', charId: loser.id, emotion: 'sweat' });
      } else addLog(tx, `🤝 ${def.name} 한판은 무승부! 상금을 반씩 나눴다 (${score})`, { tone: 'good', charId: a.id, emotion: 'joy' });
      const right = cheers.filter((x) => x.amount > 0);
      for (const x of right) changeMoney(tx, charById(room, x.charId), x.amount, 'cheer', { emotion: 'joy', tone: 'good' });
      if (right.length) addLog(tx, `📣 응원 적중! ${right.map((x) => `${charById(room, x.charId).name} +${won(x.amount)}`).join(', ')}`, { tone: 'good', charId: right[0].charId, emotion: 'joy' });
    },
  },
});

/** Action `cheer {characterId, promptId, targetId}`: one cheer per character outside the open duel. */
export function cheer(tx, action) {
  const { room } = tx;
  const p = room.turn?.pending;
  if (!p || p.kind !== 'duel' || p.promptId !== action.promptId) fail(409, '이미 끝났거나 없는 승부예요.');
  const c = assertOwner(room, action.actor, action.characterId);
  if (p.forCharacterIds.includes(c.id)) fail(409, '승부 중인 캐릭터는 응원할 수 없어요.');
  if (c.finished) fail(409, '골인한 캐릭터는 응원할 수 없어요.');
  if (isCpuChar(c)) fail(409, 'CPU는 응원하지 않아요.');
  if (!p.forCharacterIds.includes(action.targetId)) fail(400, '응원할 상대를 골라 주세요.');
  if (Object.hasOwn(p.cheers ?? {}, c.id)) fail(409, '이미 응원했어요.');
  (p.cheers ??= {})[c.id] = action.targetId;
}

addHook(ENSURE_HOOKS, 'duel', 10, ensureDuels);
addHook(TURN_HOOKS, 'duel', 10, duelStep);
