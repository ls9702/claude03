// Hook registry (content additions): feature modules register here at import time so the engine / spaces / result can
// call them without import cycles. No imports. engine.js imports every feature module for the side effect.
export const ENSURE_HOOKS = []; // run(room, data)                       every applyAction after the clone (old saves) + end of startGame's init
export const START_HOOKS = [];  // run(tx)                               startGame, after drawStartNews
export const ERA_HOOKS = [];    // run(tx, eraId, chars)                 end of eraTransition, before recordSeniorStart
export const LAND_HOOKS = [];   // run(tx, c, { tile, left })            walk, right after resolveTile (left = unused roulette steps, 0 unless halted by a payday)
export const TURN_HOOKS = [];   // run(tx, c) → true = did something      continueTurn, after the tile's prompts, before lifeStep
export const RESULT_HOOKS = []; // run(room, data)                       applyResult, first line after roomData
export const EVENT_KINDS = {};  // kind → { can(tx, c, ev), run(tx, c, ev) → true = a prompt opened } (events.json `kind`)

/** Register (or replace) the hook `id` of a list; hooks run in ascending `order`. */
export function addHook(list, id, order, run) {
  const i = list.findIndex((h) => h.id === id);
  if (i >= 0) list.splice(i, 1);
  list.push({ id, order, run });
  list.sort((a, b) => a.order - b.order);
}

/** Run every hook in order until one returns true. @returns true when one did */
export function runHooks(list, ...args) {
  for (const h of [...list]) if (h.run(...args) === true) return true;
  return false;
}
