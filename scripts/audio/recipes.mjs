// What scripts/build-audio.mjs renders. SFX/JINGLES: name → () => sound; BGM: name → {make, sec?}.
// `k('Pack/file')` = a Kenney (CC0) sample, trimmed and peak-normalised; everything else is our own synthesis (audio/synth.mjs).
// Melodies are our own, except two traditional songs in the public domain: 아리랑 (bgm_senior) and Auld Lang Syne = 석별의 정 (bgm_ending).
import { add, biquad, cut, fadeOut, foldLoop, gain, mix, mono, resample, reverb, seconds, semitones, shape, silence } from './dsp.mjs';
import { INST, PERC, drums, hz, noise, part, sweep } from './synth.mjs';

/** One note of an instrument. */
const note = (inst, n, dur, vel = 1, o) => INST[inst](hz(n), dur, vel, o);
/** Notes one after another: [[note, at], …]. */
const run = (inst, list, step, { dur = 0.4, vel = 1, up = 0 } = {}) => {
  const out = silence(0);
  list.forEach((n, i) => add(out, note(inst, n, dur, vel * (1 + up * i)), i * step, 1, list.length > 1 ? -0.3 + (0.6 * i) / (list.length - 1) : 0));
  return out;
};
/** Filtered noise sweep with a swell. */
const air = (sec, f0, f1, { q = 0.9, peak = 0.35, seed = 3 } = {}) =>
  shape(biquad(noise(sec, seed), 'bp', (t) => f0 * (f1 / f0) ** (t / sec), q), [[0, 0], [sec * peak, 1], [sec, 0]]);
/** Random tiny glock notes from a chord → glitter. */
const glitter = (notes, sec, { n = 14, seed = 5, vel = 0.35 } = {}) => {
  const out = silence(0);
  let s = seed;
  for (let i = 0; i < n; i++) {
    s = (s * 16807) % 2147483647;
    const u = s / 2147483647;
    add(out, note('glock', notes[Math.floor(u * notes.length)], 0.5, vel * (1 - (0.6 * i) / n)), (sec * i) / n + u * 0.03, 1, u * 1.6 - 0.8);
  }
  return out;
};
const hall = (s, wet = 0.16, tail = 0.9) => reverb(s, { wet, tail });
const slideWhistle = (f0, f1, sec) => mono(resample(note('whistle', 'A4', sec * 2.2), (t) => (f0 / 440) * (f1 / f0) ** Math.min(1, t / sec)).l);

/** Studio audience: many short filtered claps with individual rhythm. */
export function applause(sec, { people = 46, seed = 9, points = null } = {}) {
  const out = silence(sec + 0.1);
  let s = seed;
  const r = () => (s = (s * 48271) % 2147483647) / 2147483647;
  const kinds = [];
  for (let i = 0; i < 16; i++) {
    const n = biquad(noise(0.05, 100 + i), 'bp', 850 + r() * 1700, 1.1 + r());
    kinds.push(shape(n, [[0, 0], [0.0008, 1], [0.006 + r() * 0.006, 0.42], [0.05, 0]]));
  }
  for (let p = 0; p < people; p++) {
    const rate = 3.6 + r() * 2.2;
    const pan = r() * 1.8 - 0.9;
    const g = 0.12 + 0.3 * r() ** 2;
    const snd = kinds[Math.floor(r() * kinds.length)];
    for (let t = r() * 0.5; t < sec; t += (1 / rate) * (0.88 + r() * 0.24)) add(out, snd, t, g * (0.7 + r() * 0.5), pan);
  }
  return reverb(shape(cut(out, 0, sec), points ?? [[0, 0], [0.35, 1], [sec * 0.55, 0.85], [sec, 0]]), { wet: 0.2, tail: 0.4, size: 0.7 });
}

/** Snare roll that grows to its last sample. */
function roll(sec, { from = 0.12 } = {}) {
  const out = silence(0);
  const a = PERC.snare(1, 11);
  const b = PERC.snare(1, 12);
  let t = 0;
  let i = 0;
  while (t < sec - 0.03) {
    const u = t / sec;
    add(out, i % 2 ? a : b, t, (from + (1 - from) * u ** 1.6) * (i % 4 === 0 ? 1 : 0.8), i % 2 ? 0.15 : -0.15);
    t += 0.0405 - 0.006 * u + (i % 3) * 0.0012;
    i++;
  }
  return out;
}

export function recipes(k) {
  const SFX = {
    // ---------- interface ----------
    ui_hover: () => gain(mix([biquad(PERC.wood(1, 1500), 'lp', 5000), 0, 0.8]), 1),
    ui_select: () => mix([k('Interface Sounds/drop_002'), 0, 0.8], [cut(note('marimba', 'E6', 0.1), 0, 0.12), 0, 0.35]),
    ui_confirm: () => mix([k('Interface Sounds/confirmation_001'), 0, 0.8], [note('glock', 'D6', 0.5), 0.2, 0.32]),
    ui_cancel: () => mix([k('Interface Sounds/minimize_008'), 0, 0.9], [k('Interface Sounds/back_002'), 0, 0.3]),
    ui_open: () => mix([k('Interface Sounds/maximize_009'), 0, 0.75], [air(0.16, 900, 3500), 0, 0.12]),
    ui_close: () => mix([k('Interface Sounds/minimize_009'), 0, 0.75], [air(0.16, 3500, 900), 0, 0.12]),
    ui_toggle: () => k('Interface Sounds/toggle_001'),
    ui_error: () => mix([note('xylo', 'E4', 0.12), 0, 0.8], [note('xylo', 'A#3', 0.12), 0, 0.6], [note('xylo', 'E4', 0.2), 0.11, 0.8], [note('xylo', 'A#3', 0.2), 0.11, 0.6], [k('Interface Sounds/error_004'), 0.11, 0.18]),
    next: () => mix([cut(note('marimba', 'A5', 0.1), 0, 0.16), 0, 0.8], [k('Interface Sounds/drop_003'), 0, 0.35]),
    pop: () => k('Interface Sounds/drop_004'),

    // ---------- roulette ----------
    peg_1: () => mix([k('UI Audio/click3'), 0, 0.85], [cut(semitones(k('Impact Sounds/impactWood_light_003'), 9), 0, 0.05), 0, 0.5]),
    peg_2: () => mix([semitones(k('UI Audio/click3'), 1.2), 0, 0.85], [cut(semitones(k('Impact Sounds/impactWood_light_001'), 10), 0, 0.05), 0, 0.5]),
    peg_3: () => mix([semitones(k('UI Audio/click3'), -1.2), 0, 0.85], [cut(semitones(k('Impact Sounds/impactWood_light_004'), 8), 0, 0.05), 0, 0.5]),
    peg_last: () => mix([semitones(k('UI Audio/click3'), -4), 0, 0.7], [k('Impact Sounds/impactWood_light_001'), 0, 0.8], [cut(note('xylo', 'C6', 0.2), 0, 0.2), 0, 0.25]),
    roulette_pull: () => {
      const c = k('UI Audio/click3');
      const out = mix([shape(air(0.42, 300, 1500, { q: 2.5, peak: 0.85 }), [[0, 1], [0.42, 1]]), 0, 0.25]);
      [0, 0.09, 0.17, 0.24, 0.3, 0.35].forEach((t, i) => add(out, semitones(c, i * 1.6 - 3), t, 0.55 + i * 0.07));
      return out;
    },
    roulette_go: () => mix([k('Foley Sounds/woosh4'), 0.02, 0.6], [air(0.7, 420, 3400, { peak: 0.2 }), 0, 0.55], [sweep(170, 520, 0.3, { tau: 0.09 }), 0, 0.4], [semitones(k('UI Audio/switch3'), -4), 0, 0.5]),
    ding: () => hall(mix([note('chime', 'C6', 1.1), 0, 0.7], [note('glock', 'E6', 1.1), 0.02, 0.35], [note('glock', 'G6', 1.1), 0.04, 0.3], [PERC.wood(1, 1050), 0, 0.3]), 0.1, 0.3),

    // ---------- the piece ----------
    hop: () => mix([cut(note('marimba', 'C5', 0.2), 0, 0.22), 0, 0.75], [semitones(k('Impact Sounds/impactSoft_medium_000'), 7), 0, 0.4]),
    engine: () => {
      const e = biquad(cut(k('Starter-Kit-Racing/engine'), 1, 4.5), 'lp', 3200);
      const s = resample(e, (t) => (t < 0.22 ? 1.1 + t * 4.2 : 2.02 - Math.min(0.55, (t - 0.22) * 1.1)));
      return mix([shape(cut(s, 0, 0.85), [[0, 0], [0.03, 0.8], [0.2, 1], [0.45, 0.6], [0.85, 0]]), 0, 0.9], [sweep(90, 200, 0.2, { tau: 0.08 }), 0, 0.4]);
    },
    horn: () => {
      const b = (d) => mix([note('brass', 'F4', d, 0.8, { bend: -0.4 }), 0, 0.7], [note('brass', 'A4', d, 0.8, { bend: -0.4 }), 0, 0.6]);
      return mix([b(0.09), 0], [b(0.17), 0.16]);
    },

    // ---------- landing on a tile ----------
    land: () => mix([cut(note('marimba', 'G4', 0.3), 0, 0.3), 0, 0.7], [k('Impact Sounds/impactSoft_medium_003'), 0, 0.7], [cut(note('marimba', 'D5', 0.2), 0, 0.2), 0.05, 0.4]),
    land_good: () => hall(mix([run('marimba', ['C5', 'E5', 'G5'], 0.06), 0, 0.7], [note('glock', 'C7', 0.6), 0.19, 0.4], [k('Impact Sounds/impactSoft_medium_003'), 0, 0.5]), 0.08, 0.2),
    land_great: () => hall(mix([run('marimba', ['C5', 'E5', 'G5', 'C6', 'E6'], 0.05, { up: 0.08 }), 0, 0.65], [run('glock', ['C6', 'E6', 'G6', 'C7'], 0.06), 0.18, 0.35], [glitter(['C7', 'E7', 'G7'], 0.5), 0.4, 0.6], [PERC.crash(0.5, 1), 0.24, 0.25], [k('Impact Sounds/impactSoft_heavy_000'), 0, 0.5]), 0.1, 0.3),
    land_bad: () => mix([k('Impact Sounds/impactPunch_heavy_002'), 0, 0.7], [note('pizz', 'C3', 0.3), 0.06, 0.7], [note('pizz', 'F#2', 0.5), 0.2, 0.9], [slideWhistle(900, 300, 0.3), 0.04, 0.16]),
    land_love: () => hall(mix([run('harp', ['F4', 'A4', 'C5', 'E5', 'A5'], 0.055), 0, 0.6], [note('glock', 'C7', 0.6), 0.3, 0.3], [sweep(95, 60, 0.13, { tau: 0.05 }), 0, 0.7], [sweep(95, 60, 0.15, { tau: 0.06 }), 0.2, 0.6]), 0.1, 0.3),
    land_stop: () => hall(mix([shape(cut(k('Starter-Kit-Racing/skid'), 0.6, 0.86), [[0, 0], [0.05, 1], [0.26, 0]]), 0, 0.1], [k('Impact Sounds/impactPlank_medium_002'), 0.12, 0.6], [PERC.timpani(0.8, 98), 0.12, 0.55], [part('brass', '[G4,C5,E5]:.25~.7 r:.25 [G4,C5,E5]:.6', 150, { opts: { stab: true } }), 0.12, 0.5]), 0.12, 0.3),
    land_payday: () => hall(mix([k('RPG Audio/metalLatch'), 0, 0.6], [note('glock', 'G6', 0.9), 0.07, 0.5], [note('glock', 'C7', 0.9), 0.15, 0.55], [k('RPG Audio/handleCoins'), 0.12, 0.4], [part('pizz', '[C4,E4,G4]:.5 [C4,F4,A4]:.5 [G4,C5,E5]:1', 170), 0.05, 0.5]), 0.08, 0.3),
    land_detour: () => hall(mix([run('harp', ['D4', 'F#4', 'A4', 'D5', 'E5', 'F#5', 'A5'], 0.045), 0, 0.5], [note('chime', 'D6', 1.2), 0.32, 0.4], [air(0.6, 500, 3000), 0, 0.2]), 0.16, 0.5),
    land_card: () => mix([k('Casino Audio/card-slide-6'), 0, 0.6], [run('xylo', ['G5', 'C6'], 0.08), 0.06, 0.45], [k('Impact Sounds/impactSoft_medium_003'), 0, 0.4]),

    // ---------- money and stats ----------
    coin: () => mix([k('Casino Audio/chip-lay-2'), 0, 0.28], [cut(note('glock', 'E6', 0.12), 0, 0.12), 0, 0.5], [cut(note('glock', 'A6', 0.4), 0, 0.42), 0.05, 0.6]),
    coins: () => mix([k('RPG Audio/handleCoins'), 0, 0.5], [run('glock', ['E6', 'A6', 'C7', 'E7'], 0.075, { dur: 0.35 }), 0.04, 0.36], [k('Casino Audio/chips-handle-4'), 0.1, 0.35]),
    register: () => hall(mix([k('RPG Audio/metalLatch'), 0, 0.7], [note('glock', 'C7', 0.8), 0.09, 0.6], [note('glock', 'E7', 0.8), 0.1, 0.45], [k('RPG Audio/handleCoins2'), 0.16, 0.5], [k('RPG Audio/doorClose_2'), 0.02, 0.2]), 0.06, 0.2),
    money_down: () => mix([run('xylo', ['G5', 'E5', 'C#5', 'A4'], 0.075), 0, 0.55], [k('Casino Audio/chips-collide-2'), 0.06, 0.3], [k('Casino Audio/chips-handle-3'), 0.2, 0.3], [note('pizz', 'A2', 0.4), 0.3, 0.6]),
    stat_up: () => hall(mix([run('pizz', ['G4', 'C5', 'E5', 'G5'], 0.055), 0, 0.5], [run('glock', ['C6', 'E6', 'G6', 'C7'], 0.055, { dur: 0.4 }), 0.05, 0.4], [air(0.35, 800, 5000), 0, 0.12]), 0.08, 0.2),
    stat_down: () => mix([run('pizz', ['E5', 'C5', 'A4', 'E4'], 0.07), 0, 0.7], [slideWhistle(700, 260, 0.32), 0.03, 0.14]),
    thud: () => mix([k('Impact Sounds/impactPunch_heavy_000'), 0, 0.8], [sweep(170, 48, 0.35, { tau: 0.1, curve: 0.5 }), 0, 0.6]),

    // ---------- cards, shop, objects ----------
    card: () => mix([k('Casino Audio/card-slide-4'), 0, 0.7], [glitter(['G6', 'C7', 'E7'], 0.24, { n: 5 }), 0.07, 0.9]),
    card_flip: () => mix([k('Casino Audio/card-place-2'), 0, 0.8]),
    card_play: () => hall(mix([air(0.24, 700, 3600), 0, 0.3], [k('Casino Audio/card-place-1'), 0.14, 0.8], [part('brass', '[C5,E5,G5]:.5', 150, { opts: { stab: true } }), 0.16, 0.34], [note('glock', 'C7', 0.5), 0.17, 0.3]), 0.1, 0.25),
    shuffle: () => cut(k('Casino Audio/card-fan-1'), 0, 0.7),
    sabotage: () => mix([slideWhistle(1300, 330, 0.42), 0, 0.32], [k('Impact Sounds/impactPunch_heavy_001'), 0.42, 0.8], [boing(), 0.44, 0.5], [note('bass', 'F#2', 0.4), 0.42, 0.7]),
    shield: () => hall(mix([k('Impact Sounds/impactMetal_medium_000'), 0, 0.6], [k('Impact Sounds/impactPlate_light_001'), 0, 0.35], [run('glock', ['G5', 'C6', 'E6'], 0.07), 0.1, 0.45]), 0.12, 0.3),
    trade: () => mix([k('Casino Audio/card-slide-6'), 0, 0.5], [part('pizz', 'C5:.25 E5:.25 G4:.25 C5:.5', 130), 0.04, 0.6], [cut(note('glock', 'C7', 0.4), 0, 0.4), 0.5, 0.3]),
    camera: () => mix([k('UI Audio/switch3'), 0, 0.8], [k('UI Audio/switch5'), 0.085, 0.8], [air(0.5, 5000, 2600, { peak: 0.1 }), 0.1, 0.1]),
    stamp: () => mix([k('Impact Sounds/impactPlank_medium_003'), 0, 0.5], [k('Interface Sounds/drop_004'), 0.02, 0.7]),
    gavel: () => hall(mix([semitones(k('Impact Sounds/impactWood_medium_000'), 4), 0, 0.8], [PERC.wood(0.6, 620), 0, 0.5], [semitones(k('Impact Sounds/impactWood_medium_001'), 4), 0.2, 0.9], [PERC.wood(0.6, 620), 0.2, 0.5]), 0.14, 0.3),
    bell: () => fadeOut(hall(mix([note('bell', 'G4', 2.4), 0, 0.8], [k('Impact Sounds/impactSoft_medium_003'), 0, 0.4]), 0.18, 0.3), 1),
    clash: () => mix([k('Impact Sounds/impactMetal_light_003'), 0, 0.45], [k('Impact Sounds/impactPunch_heavy_000'), 0.01, 0.8], [air(0.12, 900, 3000), 0, 0.4]),
    poof: () => mix([air(0.4, 2400, 380, { peak: 0.08, q: 0.6 }), 0, 0.8], [k('Interface Sounds/drop_004'), 0, 0.35]),
    weed: () => mix([k('RPG Audio/cloth1'), 0, 0.5], [sweep(260, 760, 0.12, { tau: 0.07 }), 0.09, 0.6], [k('Interface Sounds/drop_004'), 0.12, 0.5]),
    gallop: () => {
      const out = silence(0);
      const hoof = [k('Impact Sounds/impactWood_medium_000'), k('Impact Sounds/impactWood_medium_002'), k('Impact Sounds/impactWood_medium_003')];
      for (let b = 0; b < 7; b++) [0, 0.09, 0.17].forEach((t, i) => add(out, semitones(hoof[i], 3 + i), b * 0.285 + t, [0.7, 0.5, 0.85][i] * (0.75 + b * 0.04), i * 0.3 - 0.3));
      return out;
    },
    tumble: () => cut(k('Casino Audio/dice-shake-1'), 0, 1.15),
    treasure: () => hall(mix([cut(k('RPG Audio/creak1'), 0, 0.4), 0, 0.22], [k('RPG Audio/metalLatch'), 0.02, 0.35], [run('harp', ['E4', 'G#4', 'B4', 'E5', 'G#5', 'B5'], 0.05), 0.22, 0.45], [run('glock', ['E6', 'G#6', 'B6', 'E7'], 0.07), 0.36, 0.35], [glitter(['E7', 'B6', 'G#6'], 0.7), 0.6, 0.6]), 0.16, 0.5),
    house: () => hall(mix([note('chime', 'E5', 1), 0, 0.55], [note('chime', 'C5', 1.4), 0.36, 0.6], [k('RPG Audio/doorOpen_1'), 0.55, 0.25], [glitter(['C7', 'E7', 'G6'], 0.4, { n: 7 }), 0.95, 0.6]), 0.1, 0.3),

    // ---------- feelings, transitions, show ----------
    heart: () => hall(mix([sweep(95, 60, 0.14, { tau: 0.05 }), 0, 0.7], [sweep(95, 60, 0.16, { tau: 0.06 }), 0.21, 0.6], [run('box', ['A5', 'C#6', 'E6', 'G#6'], 0.09), 0.05, 0.5]), 0.12, 0.3),
    tears: () => hall(mix([note('flute', 'E5', 0.34, 0.8, { breath: 0.05, vib: 0.7, glide: (t) => -1.2 * (t / 0.34) ** 2 }), 0, 0.7], [note('flute', 'D#5', 0.62, 0.8, { breath: 0.05, vib: 0.9, glide: (t) => -2.4 * (t / 0.62) ** 2 }), 0.38, 0.7]), 0.14, 0.3),
    boing: () => boing(),
    whoosh: () => mix([air(0.42, 380, 3600, { peak: 0.55 }), 0, 0.7], [k('Foley Sounds/woosh2'), 0.12, 0.35]),
    wipe: () => mix([air(0.3, 500, 6000, { peak: 0.6 }), 0, 0.6], [air(0.28, 5200, 700, { peak: 0.25, seed: 8 }), 0.17, 0.5], [k('Foley Sounds/woosh6'), 0.1, 0.45]),
    slam: () => hall(mix([k('Impact Sounds/impactPunch_heavy_001'), 0, 0.8], [PERC.timpani(0.8, 82), 0, 0.5], [PERC.crash(0.8, 1.3), 0, 0.4]), 0.12, 0.3),
    sparkle: () => hall(glitter(['C7', 'D7', 'E7', 'G7', 'A6'], 0.7, { n: 15 }), 0.14, 0.4),
    confetti: () => mix([k('Interface Sounds/drop_004'), 0, 0.5], [shape(noise(0.12, 77), [[0, 1], [0.012, 0.5], [0.12, 0]]), 0, 0.5], [air(0.7, 5200, 3200, { peak: 0.1, q: 0.5 }), 0.03, 0.18], [glitter(['G6', 'C7', 'E7', 'D7'], 0.6, { n: 10 }), 0.08, 0.6]),
    count: () => mix([PERC.wood(1, 980), 0, 0.8], [cut(note('xylo', 'B5', 0.1), 0, 0.12), 0, 0.4]),
    count_go: () => hall(mix([note('chime', 'B5', 0.6), 0, 0.6], [note('glock', 'B6', 0.6), 0, 0.4], [PERC.wood(1, 1300), 0, 0.4]), 0.08, 0.2),
    myturn: () => hall(mix([run('marimba', ['G5', 'C6'], 0.09), 0, 0.7], [note('chime', 'E6', 0.7), 0.18, 0.5], [note('glock', 'G6', 0.6), 0.2, 0.25]), 0.08, 0.2),
    lastturn: () => hall(mix(...[0, 0.24, 0.48].map((t) => [cut(note('chime', 'A5', 0.7), 0, 0.7), t, 0.6]), ...[0, 0.24, 0.48].map((t) => [cut(PERC.kkwaeng(0.5, false), 0, 0.15), t, 0.3])), 0.12, 0.4),
  };

  function boing() {
    const s = sweep(150, 330, 0.5, { tau: 0.16, wave: (p) => Math.sin(p) + 0.4 * Math.sin(2 * p) + 0.2 * Math.sin(3 * p) });
    return mono(s.l.map((v, i) => v * (0.62 + 0.38 * Math.cos((2 * Math.PI * 17 * i) / 44100))));
  }

  const B = (str, bpm, o = {}) => part('brass', str, bpm, o);
  const sad = { fall: 0.5 };
  // Longer musical stings (stereo). They duck the music while they play.
  const JINGLES = {
    fanfare: () => hall(mix(
      [B('G4:.5~.7 G4:.25~.7 G4:.25~.7 C5:1.7', 150), 0, 0.62, -0.15], [B('E4:.5~.7 E4:.25~.7 E4:.25~.7 G4:1.7', 150), 0, 0.5, 0.2], [B('C4:.5~.7 C4:.25~.7 C4:.25~.7 E4:1.7', 150), 0, 0.5, 0],
      [PERC.timpani(0.9, 98), 0, 0.4], [PERC.timpani(1, 130.8), 0.4, 0.55], [PERC.snare(0.6), 0, 0.4], [PERC.snare(0.5, 12), 0.2, 0.35], [PERC.snare(0.5), 0.3, 0.35], [PERC.crash(0.8, 1.3), 0.4, 0.32],
      [run('glock', ['C6', 'E6', 'G6', 'C7'], 0.06), 0.44, 0.35])),
    hired: () => hall(mix(
      [B('A4:.5~.8 C5:.5~.8 B4:.5~.8 D5:.5~.8 E5:.35~.8 G5:1.6', 138), 0, 0.55, -0.15], [B('[F4,A3]:1~.9 [G4,B3]:1~.9 [G4,C4]:1.9', 138), 0, 0.42, 0.2],
      [part('bass', 'F2:1 G2:1 C2:2', 138), 0, 0.8], [part('pizz', 'r:.5 [A4,C5]:.5 r:.5 [B4,D5]:.5 [C5,E5]:1', 138), 0, 0.4],
      [run('glock', ['C6', 'E6', 'G6', 'C7', 'E7'], 0.06), 0.88, 0.32], [PERC.crash(0.7, 1.3), 0.87, 0.26], [drums({ snare: 'x.xxx...', kick: 'x...x...' }, 138, { step: 0.5 }), 0, 0.35])),
    rankup: () => hall(mix(
      [B('[Eb5,Ab4,C5]:1~.85 [F5,Bb4,D5]:1~.85 [G5,C5,E5]:.4~.7 [G5,C5,E5]:2.1', 144), 0, 0.5, -0.1], [part('strings', '[Ab3,C4,Eb4]:1 [Bb3,D4,F4]:1 [C4,E4,G4]:2.6', 144), 0, 0.5],
      [part('bass', 'Ab2:.5 Ab2:.5 Bb2:.5 Bb2:.5 C2:2', 144), 0, 0.9], [run('harp', ['C5', 'D5', 'E5', 'F5', 'G5', 'A5', 'B5', 'C6'], 0.05), 0.6, 0.35], [run('glock', ['C6', 'E6', 'G6', 'C7'], 0.09), 1.0, 0.35],
      [PERC.timpani(0.9, 104), 0, 0.4], [PERC.timpani(0.9, 116.5), 0.417, 0.4], [PERC.timpani(1, 130.8), 0.833, 0.5], [PERC.crash(0.9, 1.6), 1.0, 0.32], [roll(0.8, { from: 0.1 }), 0.05, 0.22])),
    // 「딩동댕~」 of a Korean quiz show: three rising studio chimes (own notes and sound)
    pass: () => hall(mix([part('chime', 'E5:.5 G5:.5 C6:2.4', 116), 0, 0.8], [part('chime', 'C5:.5 E5:.5 [G5,E6]:2.4', 116), 0, 0.3], [glitter(['C7', 'E7', 'G7'], 0.8), 0.56, 0.45], [applause(1.7, { people: 26 }), 0.5, 0.4]), 0.12, 0.4),
    // 「땡!」 one dull chime bar
    fail: () => hall(mix([shape(cut(note('chime', 'D5', 1.2), 0, 1.1), [[0, 1], [0.35, 0.5], [1.1, 0]]), 0, 0.8], [cut(note('xylo', 'C#5', 0.3), 0, 0.3), 0, 0.45], [k('Impact Sounds/impactMetal_medium_001'), 0, 0.25], [note('pizz', 'F2', 0.5), 0.42, 0.5], [note('pizz', 'E2', 0.5), 0.62, 0.6]), 0.08, 0.3),
    lose: () => hall(mix([biquad(B('D4:.6~.9 C#4:.6~.9 C4:.6~.9 B3:2~.95', 132, { opts: sad }), 'bp', (t) => 700 + 520 * Math.sin(2 * Math.PI * (t < 0.82 ? 3.6 : 5) * t), 0.75), 0, 1.4], [part('bass', 'D2:.6 C#2:.6 C2:.6 B1:1.6', 132), 0, 0.6]), 0.1, 0.4),
    // 「같이 살자!」
    wedding: () => hall(mix(
      [run('harp', ['F4', 'A4', 'C5', 'D5', 'F5', 'G5', 'A5', 'C6'], 0.05), 0, 0.4], [part('chime', 'A5:1 C6:1 F6:1 E6:.5 D6:.5 C6:2.6', 124), 0.42, 0.5], [part('strings', '[F4,A4,C5]:2 [Bb3,D4,F4]:1 [C4,E4,G4]:1 [F4,A4,C5]:3', 124), 0.42, 0.6],
      [part('bass', 'F2:2 Bb2:1 C3:1 F2:2', 124), 0.42, 0.7], [part('uke', '[F4,A4,C5]:1 [F4,A4,C5]:1 [F4,Bb4,D5]:1 [E4,G4,C5]:1 [F4,A4,C5]:2', 124, { roll: 0.018 }), 0.42, 0.28],
      [B('[A4,C5]:2.6', 124, { opts: { soft: 1 } }), 2.36, 0.34], [PERC.crash(0.6, 1.6), 2.36, 0.24], [glitter(['F7', 'C7', 'A6', 'F6'], 1.2, { n: 18 }), 2.4, 0.5]), 0.2, 1),
    adopt: () => hall(mix([part('box', 'D5:.5 G5:.5 B5:.5 D6:.5 B5:.5 D6:.5 G6:2', 150), 0, 0.7], [part('pizz', 'G2:1 D3:1 G2:1 [G3,B3,D4]:1', 150), 0, 0.6],
      [sweep(980, 1750, 0.09, { tau: 0.06 }), 1.28, 0.26], [sweep(1100, 2000, 0.1, { tau: 0.06 }), 1.44, 0.28], [glitter(['G6', 'B6', 'D7'], 0.6, { n: 9 }), 1.2, 0.5]), 0.14, 0.6),
    goal: () => hall(mix(
      [roll(0.42, { from: 0.35 }), 0, 0.45], [B('G4:.33~.8 G4:.33~.8 G4:.34~.8 C5:1~.9 G4:.5~.9 C5:.5~.9 E5:.5~.9 G5:2.6', 156), 0.4, 0.56, -0.12], [B('E4:.33~.8 E4:.33~.8 E4:.34~.8 E4:1~.9 E4:.5~.9 G4:.5~.9 C5:.5~.9 E5:2.6', 156), 0.4, 0.46, 0.2],
      [B('C4:.33~.8 C4:.33~.8 C4:.34~.8 C4:1~.9 C4:.5~.9 E4:.5~.9 G4:.5~.9 C5:2.6', 156), 0.4, 0.42, 0], [part('bass', 'C3:1 C2:1 C2:1 G2:.5 C2:2', 156), 0.4, 0.8],
      [PERC.timpani(1, 98), 0.4, 0.45], [PERC.timpani(1, 130.8), 0.785, 0.5], [PERC.timpani(1, 130.8), 1.75, 0.6], [PERC.crash(0.8, 1.3), 0.785, 0.26], [PERC.crash(1, 2), 1.75, 0.34],
      [run('glock', ['C6', 'E6', 'G6', 'C7', 'E7', 'G7'], 0.055), 1.78, 0.32], [applause(2.6, { people: 36 }), 1.5, 0.42]), 0.16, 0.6),
    victory: () => hall(mix(
      [B('E5:.75~.9 D5:.25~.8 C5:.5~.9 G4:.5~.9 A4:.5~.8 B4:.5~.8 C5:.5~.8 D5:.5~.8 E5:.75~.9 F5:.25~.8 E5:.5~.8 D5:.5~.8 G5:3.4', 138), 0, 0.56, -0.12],
      [B('[C4,G4]:2~.95 [C4,F4]:1~.9 [D4,G4]:1~.9 [E4,C5]:1~.9 [D4,B4]:1~.9 [E4,C5]:3.4', 138), 0, 0.4, 0.2], [part('strings', '[C4,E4,G4]:2 [F4,A4,C5]:1 [G4,B4,D5]:1 [C5,E5]:1 [B4,D5,G5]:1 [C5,E5,G5]:3.4', 138), 0, 0.45],
      [part('bass', 'C2:1 G2:1 F2:1 G2:1 C3:1 G2:1 C2:3', 138), 0, 0.85], [drums({ snare: 'x.xxx.xxx.xxxxxx', kick: 'x...x...x...x...' }, 138, { step: 0.375 }), 0, 0.3],
      [PERC.timpani(1, 98), 2.17, 0.45], [PERC.timpani(1, 130.8), 2.61, 0.6], [PERC.crash(0.7, 1.3), 0, 0.24], [PERC.crash(1, 2.2), 2.61, 0.34], [run('glock', ['C6', 'E6', 'G6', 'C7', 'E7', 'G7'], 0.06), 2.65, 0.3], [applause(3, { people: 44 }), 2.3, 0.45]), 0.17, 0.6),
    jackpot: () => hall(mix(
      [part('xylo', 'C5:.25 E5:.25 G5:.25 C6:.25 F5:.25 A5:.25 C6:.25 F6:.25 G5:.25 B5:.25 D6:.25 G6:.25 C6:.25 E6:.25 G6:.25 C7:.6', 172), 0, 0.5], [part('bass', 'C3:1 F2:1 G2:1 C2:1', 172), 0, 0.8],
      ...Array.from({ length: 14 }, (_, i) => [cut(PERC.kkwaeng(0.5, false), 0, 0.1), 0.02 + i * 0.1, 0.16, i % 2 ? 0.4 : -0.4]),
      [k('RPG Audio/handleCoins'), 0.5, 0.35, -0.5], [k('Casino Audio/chips-handle-2'), 0.8, 0.35, 0.5], [k('RPG Audio/handleCoins'), 1.15, 0.45, 0.3], [k('Casino Audio/chips-handle-4'), 1.5, 0.35, -0.3], [k('RPG Audio/handleCoins2'), 1.8, 0.4, 0.4],
      [B('[C5,E5,G5]:3', 172), 1.4, 0.5], [PERC.crash(1, 1.8), 1.4, 0.32], [PERC.timpani(1, 130.8), 1.4, 0.5], [glitter(['C7', 'E7', 'G7', 'C6'], 1.2, { n: 20 }), 1.45, 0.55]), 0.14, 0.6),
    bust: () => hall(mix(
      [B('[C5,Eb5]:.4~.8 [B4,D5]:.4~.8 [Bb4,Db5]:.4~.8 [A4,C5]:.4~.8 [Ab4,B4]:.4~.8 [G3,C4,Eb4]:2', 168), 0, 0.5], [slideWhistle(1500, 240, 0.72), 0.02, 0.2], [k('Impact Sounds/impactPunch_heavy_000'), 0.74, 0.8],
      [PERC.crash(0.7, 1.4), 0.74, 0.24], [PERC.timpani(1, 65.4), 0.74, 0.6], [PERC.jing(0.6), 0.76, 0.3]), 0.15, 0.6),
    hidden: () => hall(mix([run('harp', ['C4', 'D4', 'E4', 'F#4', 'G#4', 'A#4', 'C5', 'D5', 'E5', 'F#5', 'G#5', 'A#5', 'C6'], 0.052), 0, 0.4], [air(0.9, 400, 5000, { peak: 0.9 }), 0, 0.14],
      [part('box', 'E5:.33 A5:.33 C#6:.34 E6:2', 150), 0.72, 0.6], [part('strings', '[A3,C#4,E4,B4]:4', 150), 0.7, 0.6], [B('[A4,C#5,E5]:2.4', 150, { opts: { soft: 1 } }), 1.12, 0.42], [PERC.crash(0.7, 1.6), 1.12, 0.26], [glitter(['A6', 'C#7', 'E7', 'B6'], 1.2, { n: 18 }), 1.15, 0.6]), 0.22, 0.8),
    era: () => hall(mix([run('harp', ['D4', 'E4', 'F#4', 'G4', 'A4', 'B4', 'C#5', 'D5', 'E5', 'F#5', 'A5'], 0.05), 0, 0.45], [air(0.7, 400, 4200, { peak: 0.8 }), 0, 0.22], [B('[F#4,D5]:.5~.8 [G4,E5]:.5~.8 [A4,D5,F#5]:2.6', 136), 0.55, 0.52],
      [part('bass', 'D2:.5 A2:.5 D2:2', 136), 0.55, 0.85], [part('strings', '[D4,A4]:1 [D4,F#4,A4]:2.6', 136), 0.55, 0.45], [PERC.timpani(1, 110), 0.77, 0.35], [PERC.timpani(1, 146.8), 0.99, 0.5], [PERC.crash(0.9, 1.6), 0.99, 0.3], [part('glock', 'A6:.5 F#6:.5 D7:1', 136), 1.2, 0.3]), 0.18, 0.7),
    holiday: () => hall(mix([drums({ 'kkwaeng:1': 'x..x.xx..x.xx.....', kung: 'X.....X.....X.....', deok: '..x.xx..x.xx......', buk: 'x.....x.....X.....' }, 132, { step: 1 / 3 }), 0, 0.6], [PERC.jing(1), 0, 0.5], [PERC.jing(1), 1.818, 0.5],
      [part('gayageum', 'D5:.33 E5:.34 A5:.33 B5:.67 A5:.33 E5:.33 A5:1.6', 132), 0, 0.55]), 0.14, 0.6),
    news: () => hall(mix([part('xylo', 'B5:.25 B5:.25 B5:.5 B5:.25 B5:.25 B5:.5', 150), 0, 0.6], [part('glock', 'B6:.25 B6:.25 B6:.5 B6:.25 B6:.25 B6:.5', 150), 0, 0.18], [B('[E4,B4,E5]:.5~.6 [F#4,B4,F#5]:1', 150), 0.8, 0.5], [PERC.timpani(1, 82.4), 0.8, 0.5], [PERC.snare(0.7), 0.8, 0.3]), 0.12, 0.4),
    march: () => hall(mix([drums({ snare: 'x.xxx.x.x.xxx...', kick: 'x...x...x...x...' }, 126, { step: 0.25 }), 0, 0.7], [part('whistle', 'r:2 G5:.25~.5 G5:.25~.5 C6:.75', 126), 0, 0.6], [B('[C4,G4]:.5~.6 r:.5 [C4,G4]:.5~.6 r:.5 [E4,C5]:1', 126), 0, 0.4]), 0.1, 0.4),
    reveal: () => hall(mix([B('[C4,E4,G4,C5]:.9', 120, { opts: { stab: true } }), 0, 0.5], [k('Music Jingles/jingles-hit_07'), 0, 0.4], [PERC.timpani(1, 98), 0, 0.55], [PERC.crash(1, 1.5), 0, 0.42], [k('Impact Sounds/impactPunch_heavy_000'), 0, 0.5]), 0.18, 0.5),
    drumroll: () => mix([hall(biquad(roll(3.9), 'peak', 250, 0.9, -9), 0.1, 0.01), 0, 0.8], [shape(air(3.9, 200, 900, { peak: 0.98, q: 0.6 }), [[0, 0], [3.9, 1]]), 0, 0.15]),
    applause: () => applause(2.8, { people: 60 }),
  };

  // ---------- our own tunes ----------
  const loop = (layers, sec, wet = 0.16) => foldLoop(hall(mix(...layers), wet, 1.6), sec);
  const own = {
    /** Music-box lullaby in F, 3/4, 16 bars. */
    baby: () => {
      const bpm = 92;
      const mel = 'C5:1 F5:1 A5:1 C6:2 A5:1 Bb5:1 D6:1 Bb5:1 A5:3 A5:1 G5:1 F5:1 Bb5:2 A5:1 G5:1 E5:1 G5:1 C5:3 C5:1 F5:1 A5:1 C6:2 Eb6:1 D6:2 Bb5:1 Db6:2 Bb5:1 A5:1 C6:1 A5:1 G5:2 E5:1 F5:3 r:1 C5:1!.6 E5:1!.6';
      const arp = [['F3', 'C4', 'A4'], ['F3', 'C4', 'A4'], ['Bb2', 'F4', 'D4'], ['F3', 'C4', 'A4'], ['D3', 'A3', 'F4'], ['G3', 'D4', 'Bb4'], ['C3', 'G4', 'Bb4'], ['C3', 'E4', 'Bb4'], ['F3', 'C4', 'A4'], ['A3', 'Eb4', 'C4'], ['Bb2', 'F4', 'D4'], ['Bb2', 'F4', 'Db4'], ['C3', 'A4', 'F4'], ['C3', 'Bb4', 'G4'], ['F3', 'C4', 'A4'], ['F3', 'Bb4', 'C4']];
      const acc = arp.map((c) => c.map((n) => `${n}:1`).join(' ')).join(' ');
      const pad = arp.map((c) => `[${c.slice(1).join(',')}]:3~1.05`).join(' ');
      const sec = (48 * 60) / bpm;
      const tick = drums({ 'wood:1900': 'o.....'.repeat(16), shaker: '..o.o.'.repeat(16) }, bpm, { step: 0.5 });
      return [loop([[part('box', mel, bpm), 0, 0.8, 0.1], [part('box', acc, bpm, { vel: 0.5 }), 0, 0.75, -0.2], [part('strings', pad, bpm, { opts: { attack: 0.5, release: 0.7, lp: 1300 } }), 0, 0.3], [tick, 0, 0.12], [part('pizz', arp.map((c) => `${c[0]}:3`).join(' '), bpm, { vel: 0.7 }), 0, 0.5]], sec, 0.2), sec];
    },
    /** 아리랑 (traditional): 가야금 + 대금 with a soft 세마치장단. 3/4, 16 bars in G. */
    senior: () => {
      const bpm = 92;
      const mel = 'D4:1.5 E4:.5 D4:.5 E4:.5 G4:1.5 A4:.5 G4:.5 A4:.5 B4:1 A4:.5 B4:.5 G4:.5 E4:.5 D4:1.5 E4:.5 D4:.5 E4:.5 G4:1.5 A4:.5 G4:.5 A4:.5 B4:.5 A4:.5 G4:.5 E4:.5 D4:.5 E4:.5 G4:1.5 A4:.5 G4:1 G4:3 '
        + 'D5:2 D5:1 D5:1 B4:1 A4:1 B4:1 A4:.5 B4:.5 G4:.5 E4:.5 D4:1.5 E4:.5 D4:.5 E4:.5 G4:1.5 A4:.5 G4:.5 A4:.5 B4:.5 A4:.5 G4:.5 E4:.5 D4:.5 E4:.5 G4:1.5 A4:.5 G4:1 G4:3';
      const root = ['G2', 'G2', 'E3', 'D3', 'G2', 'E3', 'C3', 'G2', 'G2', 'D3', 'E3', 'D3', 'G2', 'E3', 'C3', 'G2'];
      const fig = { G2: 'D3 G3 B3 G3 D3', E3: 'G3 B3 E3 B3 G3', D3: 'F#3 A3 D3 A3 F#3', C3: 'E3 G3 C4 G3 E3' };
      const acc = root.map((n) => `${n}:.5 ${fig[n].split(' ').map((x) => `${x}:.5!.6`).join(' ')}`).join(' ');
      const pad = root.map((n) => `[${{ G2: 'G2,D3', E3: 'E3,B3', D3: 'D3,A3', C3: 'C3,G3' }[n]}]:3~1.05`).join(' ');
      const half = mel.split(' ');
      let beats = 0;
      const cutAt = half.findIndex((t) => { const b = beats; beats += Number(t.split(':')[1]); return b >= 24; });
      const first = half.slice(0, cutAt).join(' ');
      const second = half.slice(cutAt).join(' ');
      const sec = (48 * 60) / bpm;
      const mid = sec / 2;
      const drum = drums({ kung: 'X.....x..'.repeat(16), deok: '.....o.o.'.repeat(16) }, bpm, { step: 1 / 3, human: 0.012 });
      return [loop([[part('gayageum', mel, bpm, { human: 0.014 }), 0, 1.1, -0.12], [part('gayageum', first, bpm, { transpose: 12, vel: 0.35 }), 0, 0.4, 0.3], [part('flute', second, bpm, { vel: 0.8, legato: 1.02, opts: { breath: 0.2, vib: 0.5 } }), mid, 0.62, 0.25],
        [part('harp', acc, bpm, { vel: 0.7, human: 0.01 }), 0, 0.3, 0.15], [part('strings', pad, bpm, { opts: { attack: 0.7, release: 0.9, lp: 700 } }), 0, 0.2], [drum, 0, 0.26], [PERC.jing(0.5), 0, 0.14]], sec, 0.24), sec];
    },
    /** 명절: 자진모리-style 12/8 with 사물 percussion and a small pentatonic tune (own melody). 8 bars. */
    holiday: () => {
      const bpm = 118; // dotted quarter; score written in eighths of a third beat
      const e = (s) => s.split(' ').map((t) => t.replace(/:(\d)/, (_, n) => `:${(Number(n) / 3).toFixed(4)}`)).join(' ');
      const mel = e('A4:2 B4:1 A4:2 F#4:1 D4:2 E4:1 F#4:3 E4:2 F#4:1 A4:2 B4:1 A4:3 r:3 B4:2 D5:1 B4:2 A4:1 F#4:2 A4:1 F#4:2 E4:1 D4:2 E4:1 F#4:2 E4:1 D4:3 r:3 D5:2 D5:1 B4:2 D5:1 A4:2 B4:1 A4:3 B4:2 A4:1 F#4:2 A4:1 E4:3 F#4:3 A4:2 B4:1 D5:2 B4:1 A4:2 F#4:1 E4:2 F#4:1 D4:2 E4:1 D4:2 B3:1 D4:3 r:3');
      const bass = e(['D2:3 A2:3 D2:3 A2:3', 'A2:3 E2:3 A2:3 A2:3', 'B2:3 F#2:3 D2:3 A2:3', 'D2:3 A2:3 D2:3 D2:3', 'D2:3 D3:3 A2:3 E2:3', 'B2:3 F#2:3 A2:3 A2:3', 'D2:3 D3:3 A2:3 A2:3', 'D2:3 A2:3 D2:3 A2:3'].join(' '));
      const sec = (32 * 60) / bpm;
      const kit = drums({ kung: 'X..x..X..x..'.repeat(8), deok: '..x.xx..x.xx'.repeat(8), 'kkwaeng:closed': 'o.oo.oo.oo.o'.repeat(8), 'kkwaeng:1': `${'X...........'}${'............'}`.repeat(4), buk: 'X.....x.....'.repeat(8) }, bpm, { step: 1 / 3, human: 0.006, pans: { kkwaeng: 0.35, deok: -0.25 } });
      return [loop([[part('gayageum', mel, bpm, { human: 0.006 }), 0, 1.1, -0.1], [part('flute', mel, bpm, { transpose: 12, vel: 0.8, opts: { breath: 0.1, vib: 0.3 } }), 0, 0.6, 0.2], [part('bass', bass, bpm), 0, 0.7], [kit, 0, 0.24], [PERC.jing(1), 0, 0.2], [PERC.jing(1), sec / 2, 0.2]], sec, 0.1), sec];
    },
    /** 석별의 정 / Auld Lang Syne (traditional): music box, ukulele and strings. F, 4/4, 16 bars. */
    ending: () => {
      const bpm = 100;
      const verse = 'F4:1.5 F4:.5 F4:1 A4:1 G4:1.5 F4:.5 G4:1 A4:1 F4:1.5 F4:.5 A4:1 C5:1 D5:3 D5:1 C5:1.5 A4:.5 A4:1 F4:1 G4:1.5 F4:.5 G4:1 A4:1 F4:1.5 D4:.5 D4:1 C4:1 F4:3';
      const chorus = 'D5:1 C5:1.5 A4:.5 A4:1 F4:1 G4:1.5 F4:.5 G4:1 D5:1 C5:1.5 A4:.5 A4:1 C5:1 D5:3 D5:1 C5:1.5 A4:.5 A4:1 F4:1 G4:1.5 F4:.5 G4:1 A4:1 F4:1.5 D4:.5 D4:1 C4:1 F4:3 C4:1';
      const ch = { F: ['F2', 'C4,F4,A4', 'C3'], C: ['C3', 'E4,G4,Bb4', 'G2'], B: ['Bb2', 'D4,F4,Bb4', 'F2'], D: ['D3', 'D4,F4,A4', 'A2'] };
      const bars = 'F C F B F C B/C F F C F B F C B/C F'.split(' ');
      const beatsOf = (b, fn) => (b.includes('/') ? b.split('/').map((c) => fn(ch[c], 2)) : [fn(ch[b], 4)]).join(' ');
      const strum = bars.map((b) => beatsOf(b, ([, c], n) => Array.from({ length: n }, (_, i) => (i % 2 ? `[${c}]:.5 [${c}]:.5!.5` : `r:.5 [${c}]:.5!.7`)).join(' '))).join(' ');
      const bass = bars.map((b) => beatsOf(b, ([r, , f], n) => (n === 4 ? `${r}:2 ${f}:2` : `${r}:2`))).join(' ');
      const pad = bars.map((b) => beatsOf(b, ([, c], n) => `[${c}]:${n}~1.03`)).join(' ');
      const sec = (64 * 60) / bpm;
      const kit = drums({ kick: 'x...o...'.repeat(16), shaker: 'o.x.o.x.'.repeat(16), 'wood:1200': '......o.'.repeat(16) }, bpm, { step: 0.5 });
      return [loop([[part('box', verse, bpm, { transpose: 12 }), 0, 0.75, 0.1], [part('box', chorus, bpm, { transpose: 12 }), (31 * 60) / bpm, 0.7, 0.1], [part('whistle', chorus, bpm, { transpose: 12, legato: 0.98 }), (31 * 60) / bpm, 0.42, -0.15],
        [part('uke', strum, bpm, { roll: 0.012, human: 0.008 }), 0, 0.26, -0.25], [part('bass', bass, bpm), 0, 0.75], [part('strings', pad, bpm, { opts: { attack: 0.35, release: 0.6, lp: 1500 } }), 0, 0.3], [kit, 0, 0.2]], sec, 0.18), sec];
    },
  };

  const loops = (file) => () => {
    const s = k.raw(`Music Loops/${file}`);
    return [s, seconds(s)];
  };
  const BGM = {
    title: loops('Cheerful Annoyance'),
    title_b: loops('Wacky Waiting'),
    baby: own.baby,
    elem: loops('Farm Frolics'),
    middle: loops('Night at the Beach'),
    high: loops('Flowing Rocks'),
    young: loops('Alpha Dance'),
    young_b: loops('Drumming Sticks'),
    middle_age: loops('Swinging Pants'),
    senior: own.senior,
    holiday: own.holiday,
    studio: loops('Mishief Stroll'),
    minigame: loops('Time Driving'),
    minigame_b: loops('Infinite Descent'),
    result: loops('Polka Train'),
    ending: own.ending,
  };
  return { SFX, JINGLES, BGM };
}
