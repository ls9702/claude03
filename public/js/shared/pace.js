// Game speed (room config `pace`: normal | quick = ⚡ 빠른 인생) — pure, node-tested (test/client-hud-content.test.js).
//   paceOf(room) / paceBadge(room, meta)    the badge of the lobby and the admin list: 「⚡ 빠른 인생」, null at normal speed
//   pacePlan(pace, meta) → {turnsOf(eraId), finalLength}   the defaults the create form fills in
//   lengthEstimate({turns, raceTiles, characters}) → {turns, raceTurns, all, long, minutes(n)}   how long a game takes, at any speed
import { LONG_GAME_TURNS, SEC_PER_TURN } from './loop.js';

/** Average roulette move (1–10); the last ones still take a few bonus spins after the first goal (+30 %). */
const TILES_PER_TURN = 5.5;
const RACE_TAIL = 1.3;

export const paceOf = (room) => (room?.config?.pace ?? room?.pace) === 'quick' ? 'quick' : 'normal';

export const paceInfo = (id, meta) => {
  const p = meta?.paces?.[id];
  return id === 'quick' ? { id, name: p?.name ?? '빠른 인생', icon: p?.icon ?? '⚡', desc: p?.desc ?? '' } : { id: 'normal', name: '보통 속도', icon: '🚶', desc: '' };
};

export function paceBadge(room, meta) {
  if (paceOf(room) !== 'quick') return null;
  const p = paceInfo('quick', meta);
  return `${p.icon} ${p.name}`;
}

/** Defaults of a speed: the preset's turns / length, else the eras' own defaults. */
export function pacePlan(pace, meta, { finalLength = 40 } = {}) {
  const preset = pace === 'quick' ? meta?.paces?.quick : null;
  const own = new Map((meta?.eras?.eras ?? []).map((e) => [e.id, e.defaultTurns]));
  return { turnsOf: (id) => preset?.eraTurns?.[id] ?? own.get(id) ?? 1, finalLength: preset?.finalLength ?? finalLength };
}

/** @param {{turns: number, raceTiles?: number|null}} plan  Σ era turns + the tiles of the final race (null = the mode has none) */
export function lengthEstimate({ turns = 0, raceTiles = null, secPerTurn = SEC_PER_TURN } = {}) {
  const raceTurns = raceTiles ? Math.round((raceTiles / TILES_PER_TURN) * RACE_TAIL) : 0;
  const all = turns + raceTurns;
  return { turns, raceTurns, all, long: all >= LONG_GAME_TURNS, minutes: (n) => Math.max(1, Math.round((all * Math.max(1, n) * secPerTurn) / 60)) };
}
