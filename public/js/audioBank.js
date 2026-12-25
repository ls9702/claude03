// Sound bank (pure data + pure helpers; no DOM, node-tested in test/client-audio.test.js). audio.js plays it, scripts/build-audio.mjs
// renders the files (public/assets/audio/sfx_<file>.mp3, bgm_<file>.mp3 — sources and licences: public/assets/CREDITS.md).

/**
 * Every effect: name → {
 *   files?  file stems (default [name]); several = one is picked at random
 *   gain    playback level (files are peak-matched, so this is the mix)
 *   bus     'sfx' (default) | 'ui' | 'jingle' (a musical sting: one at a time by `prio`, ducks the music)
 *   gap     min ms between two starts of the same name (default 60), max = voices at once (default 3)
 *   jitter  random pitch in semitones, prio (jingles), duck = ms the music stays down (jingles: their own length)
 *   syn     synthesized voice of audio.js used when the file is missing, set = preload group }
 */
export const SFX = {
  // interface
  ui_hover: { gain: 0.16, bus: 'ui', gap: 45, syn: 'tick', set: 'core' },
  ui_select: { gain: 0.42, bus: 'ui', gap: 40, syn: 'pop', set: 'core' },
  ui_confirm: { gain: 0.5, bus: 'ui', gap: 80, syn: 'pop', set: 'core' },
  ui_cancel: { gain: 0.42, bus: 'ui', gap: 80, syn: 'pop', set: 'core' },
  ui_open: { gain: 0.38, bus: 'ui', gap: 80, syn: 'pop', set: 'core' },
  ui_close: { gain: 0.38, bus: 'ui', gap: 80, syn: 'pop', set: 'core' },
  ui_toggle: { gain: 0.38, bus: 'ui', gap: 40, syn: 'tick', set: 'core' },
  ui_error: { gain: 0.42, bus: 'ui', gap: 200, syn: 'thud', set: 'core' },
  next: { gain: 0.32, bus: 'ui', gap: 60, jitter: 0.6, syn: 'tick', set: 'core' },
  pop: { gain: 0.42, jitter: 1, syn: 'pop', set: 'core' },
  // roulette
  tick: { files: ['peg_1', 'peg_2', 'peg_3'], gain: 0.42, gap: 16, max: 6, jitter: 0.5, syn: 'tick', set: 'core' },
  peg_last: { gain: 0.7, gap: 60, syn: 'tick', set: 'core' },
  roulette_pull: { gain: 0.5, gap: 250, max: 1, syn: 'tick', set: 'core' },
  roulette_go: { gain: 0.6, gap: 250, max: 1, syn: 'whoosh', set: 'core' },
  ding: { gain: 0.6, gap: 200, syn: 'coin', set: 'core' },
  // the piece
  hop: { gain: 0.5, gap: 30, max: 4, syn: 'pop', set: 'core' },
  engine: { gain: 0.4, gap: 400, max: 1, syn: 'whoosh', set: 'core' },
  horn: { gain: 0.35, gap: 300, syn: 'babble' },
  // landing (see landSound)
  land: { gain: 0.6, gap: 120, syn: 'pop', set: 'core' },
  land_good: { gain: 0.6, gap: 120, syn: 'coin', set: 'core' },
  land_great: { gain: 0.65, gap: 120, syn: 'fanfare', set: 'board' },
  land_bad: { gain: 0.7, gap: 120, syn: 'thud', set: 'core' },
  land_love: { gain: 0.65, gap: 120, syn: 'heart', set: 'board' },
  land_stop: { gain: 0.65, gap: 120, syn: 'thud', set: 'board' },
  land_payday: { gain: 0.65, gap: 120, syn: 'coin', set: 'core' },
  land_detour: { gain: 0.6, gap: 120, syn: 'whoosh', set: 'board' },
  land_card: { gain: 0.6, gap: 120, syn: 'pop', set: 'board' },
  // money and stats
  coin: { gain: 0.42, gap: 35, max: 14, jitter: 0.4, syn: 'coin', set: 'core' },
  coins: { gain: 0.55, gap: 150, syn: 'coin', set: 'core' },
  register: { gain: 0.6, gap: 200, syn: 'coin', set: 'board' },
  money_down: { gain: 0.55, gap: 150, syn: 'thud', set: 'core' },
  thud: { gain: 0.75, syn: 'thud', set: 'core' },
  stat_up: { gain: 0.5, gap: 90, syn: 'pop', set: 'board' },
  stat_down: { gain: 0.5, gap: 90, syn: 'thud', set: 'board' },
  // cards, shop, objects
  card: { gain: 0.55, jitter: 0.6, syn: 'pop', set: 'board' },
  card_flip: { gain: 0.5, jitter: 0.8, gap: 40, max: 4, syn: 'pop', set: 'board' },
  card_play: { gain: 0.6, syn: 'whoosh', set: 'board' },
  shuffle: { gain: 0.5, syn: 'whoosh' },
  sabotage: { gain: 0.65, gap: 300, syn: 'thud' },
  shield: { gain: 0.6, gap: 200, syn: 'fanfare' },
  trade: { gain: 0.5, gap: 200, syn: 'coin' },
  camera: { gain: 0.6, gap: 200, syn: 'tick' },
  stamp: { gain: 0.5, gap: 60, max: 5, jitter: 2.5, syn: 'pop', set: 'board' },
  gavel: { gain: 0.7, gap: 200, syn: 'thud' },
  bell: { gain: 0.6, gap: 400, syn: 'heart' },
  clash: { gain: 0.7, gap: 100, syn: 'thud' },
  poof: { gain: 0.45, gap: 100, syn: 'whoosh' },
  weed: { gain: 0.5, gap: 100, jitter: 1, syn: 'pop' },
  gallop: { gain: 0.55, gap: 400, max: 1, syn: 'tick' },
  tumble: { gain: 0.45, gap: 300, max: 1, syn: 'tick' },
  treasure: { gain: 0.6, gap: 300, syn: 'fanfare' },
  house: { gain: 0.6, gap: 300, syn: 'coin' },
  // feelings, transitions, show
  heart: { gain: 0.6, gap: 150, syn: 'heart', set: 'board' },
  tears: { gain: 0.42, gap: 400, syn: 'tears' },
  boing: { gain: 0.45, gap: 100, jitter: 1, syn: 'pop' },
  whoosh: { gain: 0.45, gap: 90, jitter: 1, syn: 'whoosh', set: 'core' },
  wipe: { gain: 0.45, gap: 200, syn: 'whoosh', set: 'core' },
  slam: { gain: 0.7, gap: 150, syn: 'thud', set: 'board' },
  sparkle: { gain: 0.4, gap: 120, jitter: 1, syn: 'heart', set: 'board' },
  confetti: { gain: 0.55, gap: 150, max: 3, jitter: 1.5, syn: 'pop', set: 'board' },
  count: { gain: 0.5, gap: 80, syn: 'tick' },
  count_go: { gain: 0.55, gap: 200, syn: 'coin' },
  myturn: { gain: 0.6, gap: 600, max: 1, syn: 'coin', set: 'core' },
  lastturn: { gain: 0.5, gap: 1500, max: 1, syn: 'coin' },
  applause: { gain: 0.5, gap: 900, max: 2, syn: 'whoosh' },
  drumroll: { gain: 0.6, gap: 300, max: 1, duck: 0, syn: 'thud' },
  // MCs + characters: always synthesized (a drop-in sfx_bark_hoya / sfx_bark_bomi / sfx_babble still wins)
  bark: { gain: 0.9, max: 4, syn: 'bark' },
  babble: { gain: 0.9, max: 2, syn: 'babble' },
  // musical stings
  fanfare: { gain: 0.62, bus: 'jingle', prio: 1, syn: 'fanfare', set: 'board' },
  news: { gain: 0.55, bus: 'jingle', prio: 2, syn: 'whoosh' },
  march: { gain: 0.6, bus: 'jingle', prio: 3, syn: 'thud' },
  hired: { gain: 0.66, bus: 'jingle', prio: 4, syn: 'fanfare', set: 'board' },
  rankup: { gain: 0.68, bus: 'jingle', prio: 5, syn: 'fanfare' },
  pass: { gain: 0.66, bus: 'jingle', prio: 4, syn: 'fanfare' },
  fail: { gain: 0.66, bus: 'jingle', prio: 4, syn: 'thud' },
  lose: { gain: 0.55, bus: 'jingle', prio: 3, syn: 'tears' },
  bust: { gain: 0.66, bus: 'jingle', prio: 6, syn: 'tears' },
  era: { gain: 0.66, bus: 'jingle', prio: 6, syn: 'fanfare', set: 'board' },
  holiday: { gain: 0.66, bus: 'jingle', prio: 5, syn: 'fanfare' },
  adopt: { gain: 0.62, bus: 'jingle', prio: 5, syn: 'heart' },
  hidden: { gain: 0.66, bus: 'jingle', prio: 6, syn: 'fanfare' },
  jackpot: { gain: 0.66, bus: 'jingle', prio: 6, syn: 'fanfare' },
  wedding: { gain: 0.68, bus: 'jingle', prio: 7, syn: 'fanfare' },
  goal: { gain: 0.7, bus: 'jingle', prio: 8, syn: 'fanfare' },
  reveal: { gain: 0.62, bus: 'jingle', prio: 9, syn: 'thud' },
  victory: { gain: 0.72, bus: 'jingle', prio: 10, syn: 'fanfare' },
};
/** All effect names (tones.json `sfx` values must be one of these). */
export const SFX_NAMES = Object.keys(SFX);

/** audio.ui(kind) → effect. */
export const UI_SOUNDS = {
  hover: 'ui_hover',
  select: 'ui_select',
  confirm: 'ui_confirm',
  cancel: 'ui_cancel',
  open: 'ui_open',
  close: 'ui_close',
  toggle: 'ui_toggle',
  error: 'ui_error',
  next: 'next',
};

// ---------- music ----------

/** Seconds of wrapped audio before and after every loop file (see scripts/build-audio.mjs). */
export const LOOP_PAD = 0.12;
/** Our loop files: bgm_<name>.mp3 → exact loop length. A file of any other length = the user's own track (looped whole). */
export const MUSIC = {
  title: { sec: 12 },
  title_b: { sec: 12 },
  baby: { sec: (48 * 60) / 92 },
  elem: { sec: 10.67 },
  middle: { sec: 10.75 },
  high: { sec: 30.75 },
  young: { sec: 14.781429 },
  young_b: { sec: 14.75 },
  middle_age: { sec: 24.21 },
  senior: { sec: (48 * 60) / 92 },
  holiday: { sec: (32 * 60) / 118 },
  studio: { sec: 31.84 },
  minigame: { sec: 8.04 },
  minigame_b: { sec: 12 },
  result: { sec: 16.03 },
  ending: { sec: 38.4 },
};

/**
 * Tracks: `passes` = the order loops are played in, forever: 'file' or 'file~soft' (low-passed, quieter), 'file~thin' (no bass) —
 * short loops get a breakdown now and then instead of repeating bar by bar. `rate` = playback speed (pitch follows).
 * `real` / `chiikawa` override fields per world (도시 / 시골 마을).
 */
export const TRACKS = {
  title: { passes: ['title', 'title', 'title_b', 'title_b', 'title~thin', 'title', 'title_b~soft'], gain: 0.9 },
  baby: { passes: ['baby', 'baby~soft'], gain: 1 },
  elem: { passes: ['elem', 'elem', 'elem~thin', 'elem', 'elem~soft', 'elem'], gain: 0.9, rate: 1.03 },
  middle: { passes: ['middle', 'middle', 'middle~soft', 'middle', 'middle~thin', 'middle'], gain: 0.9 },
  high: { passes: ['high', 'high~soft', 'high', 'high~thin'], gain: 0.95 },
  young: {
    passes: ['young', 'young', 'young_b', 'young~thin', 'young', 'young_b~soft'],
    gain: 0.85,
    chiikawa: { passes: ['young_b', 'young_b', 'young~soft', 'young_b~thin', 'young_b', 'young'] },
  },
  middle_age: { passes: ['middle_age', 'middle_age~soft', 'middle_age', 'middle_age~thin'], gain: 0.9, chiikawa: { rate: 0.97 } },
  senior: { passes: ['senior', 'senior~soft'], gain: 1 },
  studio: { passes: ['studio', 'studio~thin'], gain: 0.85 },
  minigame: { passes: ['minigame_b', 'minigame', 'minigame', 'minigame_b~thin', 'minigame'], gain: 0.9 },
  holiday: { passes: ['holiday'], gain: 0.95 },
  result: { passes: ['result', 'result', 'result~thin', 'result~soft'], gain: 0.85 },
  ending: { passes: ['ending', 'ending~soft'], gain: 1 },
};
export const ERAS = ['baby', 'elem', 'middle', 'high', 'young', 'middle_age', 'senior'];

/**
 * audio.setScene(name): which track plays and how. `bgm: 'era'` = the track of the current era (audio.setEra).
 * `level` / `lp` = a softer, muffled mix; `overlay` = keeps the track of the scene under it (a cut-in over the board, the lobby …).
 */
export const SCENES = {
  title: { bgm: 'title' },
  lobby: { bgm: 'title', level: 0.8 },
  picker: { bgm: 'title', level: 0.8 },
  board: { bgm: 'era' },
  cutin: { overlay: true, level: 0.55, lp: 1400 },
  prompt: { overlay: true, level: 0.75, lp: 3200 },
  studio: { bgm: 'studio' },
  minigame: { bgm: 'minigame' },
  island: { bgm: 'minigame' },
  casino: { bgm: 'minigame' },
  holiday: { bgm: 'holiday' },
  result: { bgm: 'result' },
  ending: { bgm: 'ending' },
  none: { bgm: null },
};

/** {file, fx}[] of a track for a world. */
export function trackPlan(name, world = null) {
  const base = TRACKS[name];
  if (!base) return null;
  const t = { ...base, ...(world && base[world]) };
  return { gain: t.gain ?? 1, rate: t.rate ?? 1, passes: t.passes.map((p) => ({ file: p.split('~')[0], fx: p.split('~')[1] ?? 'full' })) };
}

/** Music of a stack of scenes (base first): the topmost scene sets the mix, the topmost non-overlay one the track. */
export function sceneMusic(scenes, era) {
  const list = (Array.isArray(scenes) ? scenes : [scenes]).filter(Boolean).map((n) => SCENES[n] ?? SCENES.board);
  const top = list.at(-1) ?? {};
  const base = list.findLast((s) => !s.overlay) ?? (era ? SCENES.board : { bgm: null });
  const track = base.bgm === 'era' ? (ERAS.includes(era) ? era : null) : base.bgm;
  return { track, level: top.level ?? 1, lp: top.lp ?? 20000 };
}

/** Is this decoded length one of our wrapped loops? (else: a user track) */
export function isOwnLoop(file, seconds) {
  const m = MUSIC[file];
  return !!m && Math.abs(seconds - (m.sec + 2 * LOOP_PAD)) < 0.09;
}

/** The file to use for `sfx_<stem>` / `bgm_<stem>`: the user's ogg / wav / m4a beats our mp3 of the same name. */
export function pickFile(files, kind, stem) {
  const list = [...(files ?? [])].filter((f) => f.replace(/\.\w+$/, '') === `${kind}_${stem}`);
  return list.find((f) => !/\.mp3$/i.test(f)) ?? list[0] ?? null;
}

// ---------- small sound designs ----------

/**
 * One wheel click. `speed` 0..1 (1 = just spun, 0 = about to stop): fast = soft and bright, slow = loud and woody.
 */
export function pegVoice(speed) {
  const s = Math.min(1, Math.max(0, Number(speed) || 0));
  return { name: s < 0.06 ? 'peg_last' : 'tick', gain: Number((1.25 - 0.7 * s).toFixed(3)), rate: Number((0.9 + 0.28 * s).toFixed(3)) };
}

/** Times (s) of the clicks of a wheel that turns `turns` rounds with `pegs` posts in `ms`; ease 0..1 → 0..1. */
export function pegTimes({ ms = 2300, turns = 4.5, pegs = 10, ease = easeSpin } = {}) {
  const total = turns * pegs;
  const out = [];
  let k = 0.5; // the wheel rests between two posts
  const steps = 1200;
  let prev = 0;
  for (let i = 1; i <= steps; i++) {
    const v = ease(i / steps) * total;
    while (k <= total + 1e-6 && v >= k - 1e-6) {
      const u = v > prev ? (i - 1 + (k - prev) / (v - prev)) / steps : i / steps;
      const t = (Math.min(1, u) * ms) / 1000;
      if (!out.length || t > out.at(-1).t) out.push({ t, speed: 0 });
      k++;
    }
    prev = v;
  }
  const min = out.reduce((m, p, i) => (i ? Math.min(m, p.t - out[i - 1].t) : m), Infinity);
  out.forEach((p, i) => {
    const gap = i ? p.t - out[i - 1].t : min;
    p.speed = Number(Math.min(1, min / gap).toFixed(3));
  });
  return out;
}
/** Default wheel easing = scene/math.js easeOutCubic. */
export const easeSpin = (u) => 1 - (1 - Math.min(1, Math.max(0, u))) ** 3;

/** Tile-by-tile steps climb a major scale and start again an octave higher at most (rate of the C5 sample). */
const SCALE = [0, 2, 4, 5, 7, 9, 11, 12, 14, 16, 17, 19];
export function hopRate(i) {
  const n = Math.max(0, Math.floor(Number(i) || 0));
  return 2 ** ((SCALE[Math.min(n, SCALE.length - 1)] - 3) / 12);
}

/** Coin shower for an amount (만원): [{t, gain, rate, name}]; bigger money = more coins, a register on top from 100, a pile from 300. */
export function moneyPlan(delta) {
  const a = Math.abs(Number(delta) || 0);
  if (!a) return [];
  if (delta < 0) return a < 100 ? [{ t: 0, name: 'money_down', gain: a < 20 ? 0.6 : 0.9, rate: 1.06 }] : [{ t: 0, name: 'money_down', gain: 1, rate: 1 }, { t: 0.24, name: 'thud', gain: a >= 300 ? 1 : 0.7, rate: 1 }];
  const n = Math.min(12, Math.max(1, Math.round(1.6 * Math.log2(a / 6))));
  const out = [];
  for (let i = 0; i < n; i++) out.push({ t: Number((i * (0.085 - 0.0028 * n)).toFixed(3)), name: 'coin', gain: Number((0.95 - 0.03 * i).toFixed(2)), rate: Number((1 + 0.035 * i).toFixed(3)) });
  if (a >= 100) out.push({ t: Number((n * 0.05).toFixed(3)), name: 'register', gain: 0.9, rate: 1 });
  if (a >= 300) out.push({ t: 0.12, name: 'coins', gain: 1, rate: 1 });
  return out;
}

const LANDING = {
  salary: 'land_payday',
  stop: 'land_stop',
  island: 'land_stop',
  goal: 'land_stop',
  start: 'land',
  merge: 'land',
  money: 'land_good',
  star: 'land_good', // 별 · 큰 별
  'star:3': 'land_great', // 왕별
  thrill: 'land_detour', // 아슬아슬: the roulette follows
  unlucky: 'land_bad',
  habit: 'land_good',
  job: 'land_good',
  event: 'land_good',
  shop: 'land_good',
  loss: 'land_bad',
  heart: 'land_love',
  house: 'land_love',
  card: 'land_card',
  pass: 'land_great',
  treasure: 'land_great',
  contest: 'land_great',
  auction: 'land_detour',
  hometown: 'land_detour',
  temple: 'land_detour',
  jeju: 'land_detour',
  reversal: 'land_detour',
  hunt: 'land_detour',
  weed: 'land_detour',
};
/** Landing sound of a tile (type or `tileKey`: 'star:3'); `tone` 'bad' turns a neutral / good tile sour. */
export function landSound(tileType, tone = null) {
  const n = LANDING[tileType] ?? LANDING[String(tileType ?? '').split(':')[0]] ?? 'land';
  return tone === 'bad' && ['land', 'land_good'].includes(n) ? 'land_bad' : n;
}

// ---------- engine events ----------

/** Event types without a sound of their own (state bookkeeping, or their follow-ups speak). */
export const SILENT_EVENTS = ['gameStarted', 'turnStarted', 'chose', 'betPlaced', 'log'];

/** tones.json `sfx` key of an engine event (null = silent). */
export function eventKey(e) {
  if (!e?.type || SILENT_EVENTS.includes(e.type)) return null;
  const ok = (v) => (v ? 'Ok' : 'Fail');
  switch (e.type) {
    case 'moneyChanged':
      return e.delta > 0 ? 'moneyGain' : e.delta < 0 ? 'moneyLoss' : null;
    case 'statChanged':
      return e.delta > 0 ? 'statUp' : e.delta < 0 ? 'statDown' : null;
    case 'betResolved':
      return (e.results ?? []).some((r) => r.won) ? 'betWin' : 'betLose';
    case 'finished':
      return e.retired === 'bust' ? 'islandBust' : e.retired ? 'retired' : 'finished';
    case 'promptResolved':
      if (e.kind === 'exam' || e.kind === 'retake') return e.result === 'fail' ? 'examFail' : e.result ? 'examPass' : 'promptResolved';
      return 'promptResolved';
    case 'jobChanged':
      return e.reason === 'hidden' ? 'hiddenJobUnlocked' : e.reason === 'parttime' ? 'parttime' : 'jobChanged';
    case 'cardGained':
      return e.cardId === 'injury' ? 'injured' : 'cardGained';
    case 'cardUsed':
      return e.targetId || e.cardKind === 'sabotage' ? 'sabotage' : 'cardUsed';
    case 'cardLost':
      return e.reason === 'used' ? null : 'cardLost';
    case 'tradeResolved':
      return e.status === 'accepted' ? 'tradeResolved' : 'tradeOffered';
    case 'proposed':
      return e.success === false ? 'proposeFail' : 'proposed';
    case 'childGrew':
      return e.kind === 'job' ? 'jobChanged' : e.kind === 'exam' ? (e.result === 'fail' ? 'examFail' : 'examPass') : 'childGrew';
    case 'houseValueChanged':
      return Number(e.mult) >= 1 ? 'marketUp' : 'marketDown';
    case 'lottoDraw':
      return e.kuji ? 'kuji' : 'lottoDraw';
    case 'submapResult':
      if (['skip', 'leave', 'pass'].includes(e.result)) return 'cardLost';
      if (e.result === 'jackpot' || e.result === 'allInWin') return 'jackpot';
      if (['horseLose', 'lottoLose', 'allInLose'].includes(e.result)) return 'reversalLose';
      if (e.result === 'wishFail') return 'wishFail';
      if (e.result === 'wishOk') return 'wishOk';
      return 'submapResult';
    case 'huntResult':
      return e.success ? 'huntWin' : 'huntLose';
    case 'weedResult':
      return e.action === 'exam' ? (e.success ? 'weedPass' : 'examFail') : 'weedResult';
    case 'islandResult':
      return { jackpot: 'islandJackpot', win: 'islandWin', bust: 'islandBust', lose: 'reversalLose', retire: 'retired' }[e.result] ?? 'islandResult';
    case 'contestResult':
      return e.place === 1 ? 'contestWin' : e.place === 2 ? 'contestResult' : 'contestLose';
    case 'auctionResult':
      return e.fake || Number(e.mult) < 0.8 ? 'auctionBad' : Number(e.mult) >= 2.2 ? 'auctionBig' : 'auctionResult';
    case 'chanceBuff':
      return e.action === 'expired' ? null : 'chanceBuff';
    default:
      return e.type;
  }
}

/** Engine event → effect name via the tones.json `sfx` map ("landed": "land" = by tile type, see landSound). */
export function soundForEvent(e, map = {}) {
  const key = eventKey(e);
  if (!key) return null;
  const name = map[key] ?? map[e.type] ?? null;
  return key === 'landed' && name === 'land' ? landSound(e.grade ? `${e.tileType}:${e.grade}` : e.tileType, e.tone) : name;
}
