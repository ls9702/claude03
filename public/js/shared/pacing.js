// How fast the shared show plays (pure, used by the server and by both boards; test/pacing.test.js).
//
//   showMs(events, {isCpu})                → ms the screens need for one engine batch (wheel → drive → landing → money → cut-in): the
//                                            server lets a CPU act only after that, so the board can always keep up
//   boardTempo({mine, cpu, behind, fast})  → playback speed of a board step: 1 = live, > 1 = shortened, Infinity = at once
//
// The step lengths mirror the 3D board's handlers (scene/board3d.js) at the 'high' preset.

/** CPU turns are played a little brisker than people's. */
export const CPU_TEMPO = 1.5;
/** A board this many turns behind the game shortens other players' turns (1 = live: a batch ends with the next turn's start) … */
export const QUICK_TURNS = 2;
/** … and from here on it shows only where they ended up. My own turns always play in full. */
export const INSTANT_TURNS = 6;
/** The plate counts to the new amount before it changes to the next player. */
export const CASH_DWELL_MS = 900;

export const STEP_MS = Object.freeze({
  spun: 260 + 2600 + 800, // pull · wheel · number
  tile: 250,
  drive: 320, // + tile × n
  halted: 450,
  landed: 260,
  moneyChanged: 160,
  statChanged: 120,
  salary: 120,
  routeChosen: 1800,
  finished: 1300,
  bonusSpin: 300,
  eraTransition: 3400,
  holidayStarted: 900,
  studio: 3000, // the MCs open a new era / a holiday / the draw
  cutinCpu: 1200, // other players' results: a banner or a short cut-in
  cutinPerson: 2600, // a person reads the own result
  pop: 400,
});
const POPS = new Set([
  'jobChanged', 'rankUp', 'hiddenJobUnlocked', 'injured', 'militaryStart', 'militaryEnd', 'educationChanged', 'cardGained', 'cardUsed', 'cardBlocked', 'itemBought', 'gift', 'holidayResult', 'lottoDraw',
  'met', 'dated', 'proposed', 'married', 'schoolMeet', 'childBorn', 'childGrew', 'allowance', 'houseBought', 'houseValueChanged', 'submapEntered', 'submapResult', 'treasureFound', 'huntResult', 'weedResult',
  'islandResult', 'contestResult', 'auctionResult', 'seniorItem',
]);

/** Length of one board step at normal speed (without a cut-in). */
export function stepMs(e) {
  switch (e?.type) {
    case 'moved': {
      const n = Array.isArray(e.path) ? e.path.length : 0;
      return (n ? STEP_MS.drive + STEP_MS.tile * n : 0) + (e.halted ? STEP_MS.halted : 0);
    }
    case 'moneyChanged':
    case 'statChanged':
      return e.delta ? STEP_MS[e.type] : 0;
    default:
      return STEP_MS[e?.type] ?? (POPS.has(e?.type) ? STEP_MS.pop : 0);
  }
}

/**
 * Time a batch needs on the screens. `isCpu(charId)`: that character's steps play at CPU_TEMPO. Cut-ins: `event.cutin` results count once
 * per batch (a CPU's question is only a banner), so does the MCs' `mcStudio` opening; money before the next turn starts waits for the count.
 */
export function showMs(events, { isCpu = () => false, cutin = true } = {}) {
  let ms = 0;
  let cash = false;
  let shown = 0;
  let studio = 0;
  for (const e of events ?? []) {
    if (!e || typeof e.type !== 'string') continue;
    const cpu = !!e.charId && !!isCpu(e.charId);
    ms += stepMs(e) / (cpu ? CPU_TEMPO : 1);
    if (e.type === 'moneyChanged' && e.delta) cash = true;
    if (e.type === 'turnStarted' && cash) {
      ms += CASH_DWELL_MS;
      cash = false;
    }
    if (!cutin) continue;
    if (e.mcStudio) studio = STEP_MS.studio;
    if (e.cutin && !(cpu && e.type === 'prompt')) shown = Math.max(shown, cpu || !e.charId ? STEP_MS.cutinCpu : STEP_MS.cutinPerson);
  }
  return Math.round(ms + Math.max(shown, studio));
}

/**
 * Playback speed of the board's next step. `mine`: it belongs to my own turn (never shortened); `behind`: turns between the game and
 * the board (0–1 = live); `fast`: 「빨리 감기」.
 */
export function boardTempo({ mine = false, cpu = false, behind = 0, fast = false } = {}) {
  if (mine) return 1;
  const b = Number(behind) || 0;
  if (b >= INSTANT_TURNS) return Infinity;
  if (b >= QUICK_TURNS) return 2 + (b - QUICK_TURNS) * 0.5;
  return fast ? 2 : cpu ? CPU_TEMPO : 1;
}
