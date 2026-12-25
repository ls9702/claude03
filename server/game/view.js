// Per-session state views. THE single place where room state is masked
// before leaving the server (session tokens, seed, and later secret info).
import { cloneState } from './clone.js';
import { worldOf } from './world.js';

function playerIdOf(room, sessionId) {
  return room.players.find((p) => p.sessionId === sessionId)?.id ?? null;
}

function publicPlayers(room, sessionId) {
  return room.players.map((p) => ({
    id: p.id,
    name: p.name,
    connected: !!p.connected,
    lastSeen: p.lastSeen,
    ready: !!p.ready,
    role: p.role === 'spectator' ? 'spectator' : 'player',
    isMe: sessionId != null && p.sessionId === sessionId,
  }));
}

/** AI character art (Stage 5.5-D) is public: everyone's cut-ins show it. Only the contract fields go out. */
function publicArt(art) {
  if (!art || typeof art !== 'object') return undefined;
  const out = { key: art.key, status: art.status, progress: art.progress ?? 0 };
  if (art.reason) out.reason = art.reason;
  if (art.files) out.files = cloneState(art.files);
  return out;
}

function publicCharacters(room, sessionId) {
  return room.characters.map((c) => {
    const { ownerSessionId, art, ...rest } = cloneState(c);
    const ownerId = ownerSessionId === 'cpu' ? 'cpu' : playerIdOf(room, ownerSessionId);
    const ownerName =
      ownerSessionId === 'cpu' ? 'CPU' : room.players.find((p) => p.sessionId === ownerSessionId)?.name ?? '?';
    const pub = { ...rest, ownerId, ownerName, isMe: sessionId != null && ownerSessionId === sessionId };
    if (art) pub.art = publicArt(art);
    return pub;
  });
}

function ownedIds(room, sessionId) {
  return new Set(sessionId == null ? [] : room.characters.filter((c) => c.ownerSessionId === sessionId).map((c) => c.id));
}

/**
 * Pending prompt: everyone sees who answered; only my characters' answers are visible. The same goes for a 한판 승부's
 * reaction times (`values`) and cheers (`cheers`; `cheered` lists who already cheered).
 */
function publicTurn(room, mine) {
  if (!room.turn) return null;
  const turn = cloneState(room.turn);
  const p = turn.pending;
  if (p) {
    p.answered = Object.keys(p.answers);
    const own = (map) => Object.fromEntries(Object.entries(map).filter(([id]) => mine.has(id)));
    p.answers = own(p.answers);
    if (p.values) p.values = own(p.values);
    if (p.cheers) {
      p.cheered = Object.keys(p.cheers);
      p.cheers = own(p.cheers);
    }
  }
  return turn;
}

/**
 * 특별상 plan (awards.js): the fixed awards, the announced ones once they were announced, and only the NUMBER of secret
 * ones (`order` = the undrawn list stays on the server). null in rooms without a plan (lobby, old saves).
 */
function publicAwardPlan(plan) {
  if (!plan) return null;
  const announced = plan.announcedAt == null ? [] : cloneState(plan.announced ?? []);
  return { fixed: cloneState(plan.fixed ?? []), announced, secretCount: plan.secretCount ?? Math.min(2, (plan.order ?? []).length) };
}

/** Side bets: other characters' unresolved bets show only that a bet exists. */
function publicBets(room, mine) {
  const out = {};
  for (const [turnNo, slot] of Object.entries(room.bets ?? {})) {
    out[turnNo] = {};
    for (const [charId, bet] of Object.entries(slot)) {
      out[turnNo][charId] = bet.resolved || mine.has(charId) ? { ...bet } : { hidden: true, target: bet.target, resolved: false };
    }
  }
  return out;
}

/** FNV-1a 32 of a string (board keys). */
function fnv32(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

const boardKeys = new WeakMap(); // board object -> key (rooms saved before `room.boardKey`)

/** Content key of a board (stable for the same board; `<hash>-<json length>` in base 36). */
export function boardKeyFor(board) {
  if (!board || typeof board !== 'object') return null;
  let key = boardKeys.get(board);
  if (!key) {
    const json = JSON.stringify(board);
    key = `${fnv32(json).toString(36)}-${json.length.toString(36)}`;
    boardKeys.set(board, key);
  }
  return key;
}

/** The room's board key (`room.boardKey`, set by the engine whenever it builds a board), null without a board. */
export function boardKeyOf(room) {
  if (!room?.board) return null;
  return room.boardKey ?? boardKeyFor(room.board);
}

/**
 * Snapshot for one session (null sessionId = spectator/no flags). `boardKey` names the static board; `opts.board:
 * false` leaves the `board` key out (SSE streams that already got that board — see roomStore `stateFrame`).
 */
export function viewFor(room, sessionId = null, opts = {}) {
  const me = sessionId != null ? room.players.find((p) => p.sessionId === sessionId) : null;
  const mine = ownedIds(room, sessionId);
  return {
    id: room.id,
    code: room.code,
    status: room.status,
    version: room.version ?? 0,
    config: cloneState(room.config),
    players: publicPlayers(room, sessionId),
    characters: publicCharacters(room, sessionId),
    turn: publicTurn(room, mine),
    ...(opts.board === false ? {} : { board: room.board ? cloneState(room.board) : null }), // public; static per board
    boardKey: boardKeyOf(room), // changes only when the board is (re)built (game start, loop-map migration)
    eraIndex: room.eraIndex ?? null, // loop maps: the shared era (turn.eraRound / eraTurns = its clock; null in the final race)
    bets: publicBets(room, mine),
    news: cloneState(room.news ?? {}), // Stage 6: {eraId: newsId} (public, news.json in /api/meta)
    // Stage 7: hands / items (on characters), open trade offers, holidays held and lotto draws are public
    trades: cloneState(room.trades ?? []),
    holidays: cloneState(room.holidays ?? {}),
    lotto: cloneState(room.lotto ?? { draws: [] }),
    // Stage 8: love / spouse / children / house are on the characters (public); owners per house + 노년 시세
    houseOwners: cloneState(room.houseOwners ?? {}),
    housingMarket: cloneState(room.housingMarket ?? null),
    // Stage 9: highlights (public; texts never name a hidden value). Treasure appraisal values stay on the
    // server until the game is finished (room.treasureFakes only ever goes out through result.treasures).
    // Content additions: first arrival per era, the 중년 house announcement, the 특별상 plan. The raw appraisal of a treasure
    // (room.treasureRaw) and the undrawn awards never leave the server.
    passFirst: cloneState(room.passFirst ?? {}),
    midMarket: cloneState(room.midMarket ?? null),
    awardPlan: publicAwardPlan(room.awardPlan),
    highlights: cloneState(room.highlights ?? {}),
    treasureValues: room.status === 'finished' ? cloneState(room.treasureValues ?? {}) : null,
    result: room.result ? cloneState(room.result) : null,
    log: room.log.slice(-50),
    createdAt: room.createdAt,
    me: me ? { id: me.id, name: me.name, ready: !!me.ready, role: me.role === 'spectator' ? 'spectator' : 'player' } : null,
  };
}

/** Full view for the admin page (still never includes session tokens). */
export function adminView(room) {
  return { ...viewFor(room, null), seed: room.seed, log: room.log.slice(), startedAt: room.startedAt ?? null };
}

/** Compact row for the admin room list. */
export function adminSummary(room) {
  return {
    id: room.id,
    code: room.code,
    status: room.status,
    mode: room.config.mode,
    pace: room.config.pace === 'quick' ? 'quick' : 'normal', // 게임 속도 (빠른 인생)
    world: worldOf(room), // 세계 설정 (a room without one = an old save = 현실 모드)
    players: room.players.filter((p) => p.role !== 'spectator').length,
    spectators: room.players.filter((p) => p.role === 'spectator').length,
    connected: room.players.filter((p) => p.connected).length,
    characters: room.characters.length,
    maxCharacters: room.config.maxCharacters,
    createdAt: room.createdAt,
  };
}
