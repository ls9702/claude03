// Offline instruments for our own jingles and tunes (scripts/build-audio.mjs). Notes are MIDI numbers or names ('C5', 'F#4').
import { SR, add, biquad, gain, mono, rand, samples, shape, silence } from './dsp.mjs';

const NAMES = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
export function midi(n) {
  if (typeof n === 'number') return n;
  const m = /^([A-G])([#b]?)(-?\d)$/.exec(n);
  if (!m) throw new Error(`note ${n}`);
  return NAMES[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + (Number(m[3]) + 1) * 12;
}
export const hz = (n) => 440 * 2 ** ((midi(n) - 69) / 12);

const buf = (sec) => new Float32Array(samples(sec));
/** Exponential decay per second for a −60 dB time. */
const dec = (t60) => Math.exp(-6.908 / (t60 * SR));

/** Sum of decaying sine partials [[ratio, amp, t60], …] + a tiny mallet click. */
function bars(f, partials, { dur = 1.5, vel = 1, click = 0.12, seed = 1, attack = 0.0012 } = {}) {
  const o = buf(dur);
  for (const [ratio, amp, t60] of partials) {
    const w = (2 * Math.PI * f * ratio) / SR;
    if (f * ratio > 16000) continue;
    const d = dec(t60);
    let g = amp * vel;
    for (let i = 0; i < o.length; i++, g *= d) o[i] += Math.sin(w * i) * g;
  }
  const r = rand(seed);
  const at = samples(attack);
  for (let i = 0; i < 260 && i < o.length; i++) o[i] += (r() * 2 - 1) * click * vel * Math.exp(-i / 45);
  for (let i = 0; i < at; i++) o[i] *= i / at;
  return tail(o, 0.03);
}
function tail(o, sec) {
  const n = Math.min(samples(sec), o.length);
  for (let i = 0; i < n; i++) o[o.length - 1 - i] *= i / n;
  return o;
}

export const INST = {
  /** Music box / celesta: 1 : 4 : 10 tines, long sweet decay. */
  box: (f, d, v = 1) => mono(bars(f, [[1, 0.6, 2.2], [2, 0.05, 1.2], [4, 0.16, 0.5], [10, 0.03, 0.12]], { dur: Math.max(d, 1.4), vel: v, click: 0.05 })),
  glock: (f, d, v = 1) => mono(bars(f, [[1, 0.6, 1.5], [2.756, 0.26, 0.7], [5.404, 0.12, 0.3], [8.933, 0.05, 0.12]], { dur: Math.max(d, 1.1), vel: v, click: 0.06 })),
  marimba: (f, d, v = 1) => mono(bars(f, [[1, 0.9, 0.55], [3.93, 0.2, 0.16], [9.2, 0.06, 0.05]], { dur: Math.max(d, 0.45), vel: v, click: 0.1 })),
  xylo: (f, d, v = 1) => mono(bars(f, [[1, 0.7, 0.32], [3, 0.32, 0.16], [6.1, 0.14, 0.07]], { dur: Math.max(d, 0.32), vel: v, click: 0.22 })),
  /** Broadcast studio chime (the 「딩동댕」 bars): bright attack, singing middle. */
  chime: (f, d, v = 1) => mono(bars(f, [[1, 0.55, 2.4], [2, 0.18, 1.6], [3, 0.12, 0.9], [4.2, 0.12, 0.6], [5.4, 0.08, 0.35], [6.8, 0.05, 0.2]], { dur: Math.max(d, 1.6), vel: v, click: 0.1 })),
  /** Deep temple / church bell. */
  bell: (f, d, v = 1) => mono(bars(f, [[0.5, 0.25, 5], [1, 0.4, 3.6], [1.19, 0.28, 2.6], [1.5, 0.16, 2], [2, 0.3, 1.7], [2.67, 0.12, 0.9], [3.01, 0.1, 0.7], [4.17, 0.07, 0.35]], { dur: Math.max(d, 2.5), vel: v * 0.8, click: 0.1 })),
  /** Upright bass-ish pluck. */
  bass: (f, d, v = 1) => biquad(mono(pluckRaw(f, Math.max(d, 0.35), { bright: 0.25, t60: 1.1, vel: v * 1.2, pick: 0.32 })), 'lp', 900),
  pizz: (f, d, v = 1) => mono(pluckRaw(f, Math.max(0.35, Math.min(d, 0.6)), { bright: 0.42, t60: 0.42, vel: v, pick: 0.27, body: 1 })),
  uke: (f, d, v = 1) => mono(pluckRaw(f, Math.max(0.5, d), { bright: 0.55, t60: 1.1, vel: v, pick: 0.2, body: 1 })),
  harp: (f, d, v = 1) => mono(pluckRaw(f, Math.max(0.9, d), { bright: 0.42, t60: 2.4, vel: v, pick: 0.4 })),
  /** 가야금: bright silk string, small bend into the note, deepening 농현 vibrato. */
  gayageum: (f, d, v = 1, o = {}) => mono(bend(pluckRaw(f, Math.max(1.2, d + 0.5) + 0.2, { bright: 0.66, t60: 2.6, vel: v, pick: 0.13, body: 1 }), (t) => (o.scoop ?? 0.35) * -Math.exp(-t / 0.045) + (o.vib ?? 0.22) * Math.min(1, Math.max(0, (t - 0.22) / 0.4)) * Math.sin(2 * Math.PI * 5.2 * t))),
  /** 대금-like breathy bamboo flute. */
  flute: (f, d, v = 1, o = {}) => mono(flute(f, d, v, o)),
  brass: (f, d, v = 1, o = {}) => mono(brass(f, d, v, o)),
  strings: (f, d, v = 1, o = {}) => strings(f, d, v, o),
  /** Soft round lead (whistle). */
  whistle: (f, d, v = 1) => mono(flute(f, d, v, { breath: 0.03, scoop: 0.7, vib: 0.25, harm: 0.06 })),
};

/** Karplus-Strong string with an all-pass for exact tuning, a pick-position comb and a light wooden body. */
function pluckRaw(f, dur, { bright = 0.5, t60 = 1.5, vel = 1, pick = 0.2, body = 0, seed = 7 } = {}) {
  const n = samples(dur);
  const o = new Float32Array(n);
  const S = 0.5 - 0.42 * bright; // loop low-pass blend = its phase delay in samples
  const period = SR / f - S;
  let N = Math.floor(period - 0.1);
  let frac = period - N;
  const c = (1 - frac) / (1 + frac);
  const r = rand(seed + Math.round(f));
  const ex = new Float32Array(N);
  let lp = 0;
  for (let i = 0; i < N; i++) {
    lp += (r() * 2 - 1 - lp) * (0.18 + 0.75 * bright);
    ex[i] = lp;
  }
  const pk = Math.max(1, Math.round(N * pick));
  const line = new Float32Array(N);
  let mean = 0;
  for (let i = 0; i < N; i++) mean += line[i] = ex[i] - 0.9 * ex[(i - pk + N) % N];
  mean /= N;
  for (let i = 0; i < N; i++) line[i] -= mean;
  const g = 10 ** (-3 / (f * t60));
  let prev = 0;
  let ax = 0;
  let ay = 0;
  for (let i = 0, p = 0; i < n; i++, p = p + 1 === N ? 0 : p + 1) {
    const x = line[p];
    o[i] = x;
    const y = g * ((1 - S) * x + S * prev);
    prev = x;
    ay = c * (y - ay) + ax;
    ax = y;
    line[p] = ay;
  }
  let pmax = 0;
  for (let i = 0; i < Math.min(n, 4000); i++) pmax = Math.max(pmax, Math.abs(o[i]));
  const k = (0.7 * vel) / (pmax || 1);
  for (let i = 0; i < n; i++) o[i] *= k;
  let out = o;
  if (body) out = biquad(biquad(mono(o), 'peak', 230, 1.2, 4), 'peak', 480, 1.4, 2.5).l;
  return tail(out, 0.05);
}

/** Read a mono buffer with a time-varying pitch offset in semitones. */
function bend(a, st) {
  const out = new Float32Array(a.length);
  let p = 0;
  let n = 0;
  for (; p < a.length - 2 && n < out.length; n++) {
    const i = Math.floor(p);
    out[n] = a[i] + (a[i + 1] - a[i]) * (p - i);
    p += 2 ** (st(n / SR) / 12);
  }
  return tail(out.slice(0, n), 0.05);
}

function flute(f, d, v, { breath = 0.16, scoop = 0.6, vib = 0.38, harm = 0.32, glide = null } = {}) {
  const rel = 0.12;
  const o = buf(d + rel);
  const r = rand(Math.round(f * 3));
  let ph = 0;
  let n1 = 0;
  let n2 = 0;
  for (let i = 0; i < o.length; i++) {
    const t = i / SR;
    const e = Math.min(1, t / 0.07) * (t > d ? Math.max(0, 1 - (t - d) / rel) : 1);
    const vibDepth = vib * Math.min(1, Math.max(0, (t - 0.18) / 0.35));
    const st = -scoop * Math.exp(-t / 0.04) + vibDepth * Math.sin(2 * Math.PI * 5.1 * t) + (glide ? glide(t) : 0);
    const fr = f * 2 ** (st / 12);
    ph += (2 * Math.PI * fr) / SR;
    // breath noise = noise through a resonator around the pitch
    const x = r() * 2 - 1;
    const w = 2 * Math.sin((Math.PI * Math.min(fr * 2, 9000)) / SR);
    n1 += w * (x - n1 * 0.6 - n2);
    n2 += w * n1;
    const amp = e * e * v * (1 + 0.1 * Math.sin(2 * Math.PI * 5.1 * t) * Math.min(1, t));
    o[i] = amp * (0.42 * Math.sin(ph) + harm * 0.42 * Math.sin(2 * ph) + harm * 0.2 * Math.sin(3 * ph) + harm * 0.06 * Math.sin(4 * ph) + breath * 0.16 * n1);
  }
  return o;
}

/** Additive brass: brighter while louder, two slightly detuned players. */
function brass(f, d, v, { stab = false, bend: bd = 0, soft = 0, fall = 0 } = {}) {
  const rel = stab ? 0.07 : 0.12;
  const o = buf(d + rel);
  const H = Math.min(26, Math.floor(11000 / f));
  for (const [det, pg] of [[-0.05, 0.55], [0.06, 0.5]]) {
    let ph = det * 40;
    for (let i = 0; i < o.length; i++) {
      const t = i / SR;
      const at = Math.min(1, t / 0.028);
      const e = at * (stab ? Math.exp(-t / (d * 0.9)) : 0.82 + 0.18 * Math.exp(-t / 0.12)) * (t > d ? Math.max(0, 1 - (t - d) / rel) : 1);
      const vb = 0.12 * Math.min(1, Math.max(0, (t - 0.25) / 0.3)) * Math.sin(2 * Math.PI * 5.4 * t);
      const st = det - (0.5 + bd) * Math.exp(-t / 0.022) + vb - (fall ? fall * Math.max(0, t / d) ** 2 : 0);
      ph += (2 * Math.PI * f * 2 ** (st / 12)) / SR;
      const B = (1.6 + (soft ? 1.6 : 4.6) * v * e) * (0.7 + 0.5 * Math.exp(-t / 0.08));
      // Σ exp(−k/B)·sin(k·ph) by recursion, weighted 1/√k on the first ones
      let s = 0;
      let a = 1;
      const q = Math.exp(-1 / B);
      for (let k = 1; k <= H; k++, a *= q) {
        if (a < 0.004) break;
        s += (a / Math.sqrt(k)) * Math.sin(k * ph);
      }
      o[i] += s * e * v * pg * 0.34;
    }
  }
  return o;
}

/** Three detuned band-limited saws → low-pass, slow bow. Stereo. */
function strings(f, d, v, { attack = 0.18, release = 0.35, lp = 2200 } = {}) {
  const out = silence(d + release);
  for (const [det, pan] of [[-0.09, -0.6], [0, 0], [0.1, 0.6]]) {
    const o = buf(d + release);
    let p = Math.abs(det) * 5;
    for (let i = 0; i < o.length; i++) {
      const t = i / SR;
      const inc = (f * 2 ** ((det + 0.06 * Math.sin(2 * Math.PI * (4.6 + det) * t)) / 12)) / SR;
      p += inc;
      if (p >= 1) p -= 1;
      let s = 2 * p - 1;
      if (p < inc) s -= (p / inc) * 2 - (p / inc) ** 2 - 1;
      else if (p > 1 - inc) {
        const u = (p - 1) / inc;
        s -= u * u + 2 * u + 1;
      }
      const e = Math.min(1, t / attack) * (t > d ? Math.max(0, 1 - (t - d) / release) : 1);
      o[i] = s * e * v * 0.16;
    }
    add(out, mono(o), 0, 1, pan);
  }
  return biquad(out, 'lp', lp, 0.6);
}

// ---------- percussion ----------
function noiseBuf(sec, seed) {
  const r = rand(seed);
  const o = buf(sec);
  for (let i = 0; i < o.length; i++) o[i] = r() * 2 - 1;
  return mono(o);
}
const expo = (s, tau, attack = 0.001) => mono(s.l.map((x, i) => x * Math.min(1, i / (attack * SR)) * Math.exp(-i / (tau * SR))));
export const noise = noiseBuf;
export function sweep(f0, f1, sec, { tau = sec / 3, curve = 1, wave = (p) => Math.sin(p), attack = 0.002 } = {}) {
  const o = buf(sec);
  let ph = 0;
  for (let i = 0; i < o.length; i++) {
    const u = (i / o.length) ** curve;
    ph += (2 * Math.PI * f0 * (f1 / f0) ** u) / SR;
    o[i] = wave(ph) * Math.min(1, i / (attack * SR)) * Math.exp(-i / (tau * SR));
  }
  return mono(tail(o, 0.01));
}

export const PERC = {
  kick: (v = 1) => gain(sweep(150, 46, 0.32, { tau: 0.09, curve: 0.35 }), 0.95 * v),
  tom: (v = 1, f = 130) => gain(mixm([sweep(f * 1.5, f, 0.4, { tau: 0.11, curve: 0.4 }), 0.8], [expo(biquad(noiseBuf(0.1, 5), 'bp', 900, 0.8), 0.015), 0.35]), v),
  snare: (v = 1, seed = 11) => mixm([expo(biquad(biquad(noiseBuf(0.26, seed), 'hp', 900), 'peak', 3800, 0.8, 5), 0.05), 0.42 * v], [sweep(260, 185, 0.14, { tau: 0.03 }), 0.5 * v]),
  clap: (v = 1, seed = 21) => {
    const out = silence(0.3);
    const n = biquad(noiseBuf(0.3, seed), 'bp', 1500, 1.1);
    for (const [at, g, tau] of [[0, 0.7, 0.006], [0.011, 0.7, 0.006], [0.023, 1, 0.045]]) add(out, expo(n, tau), at, g * v);
    return out;
  },
  hat: (v = 1, seed = 31) => gain(expo(biquad(noiseBuf(0.08, seed), 'hp', 7500), 0.018), 0.35 * v),
  shaker: (v = 1, seed = 41) => gain(expo(biquad(noiseBuf(0.1, seed), 'bp', 6200, 0.9), 0.03, 0.018), 0.4 * v),
  crash: (v = 1, sec = 2) => {
    const metal = buf(sec);
    for (const [k, f] of [317, 421, 566, 743, 1012, 1377, 1813, 2531, 3301].entries()) for (let i = 0; i < metal.length; i++) metal[i] += Math.sign(Math.sin((2 * Math.PI * f * i) / SR + k)) * 0.1;
    const m = biquad(mono(metal), 'hp', 4200);
    const n = biquad(noiseBuf(sec, 51), 'hp', 3600);
    const s = mixm([m, 0.35], [n, 0.55]);
    return gain(shape(s, [[0, 0], [0.002, 1], [0.12, 0.5], [0.5, 0.2], [sec * 0.7, 0.05], [sec, 0]]), v);
  },
  timpani: (v = 1, f = 98) => mono(bars(f, [[1, 0.8, 1.6], [1.5, 0.4, 1.1], [1.99, 0.25, 0.8], [2.44, 0.15, 0.5]], { dur: 1.6, vel: v, click: 0.35, attack: 0.002 })),
  wood: (v = 1, f = 900) => mono(bars(f, [[1, 0.8, 0.09], [2.6, 0.3, 0.05]], { dur: 0.14, vel: v, click: 0.25 })),
  // ---- 사물 (own synthesis): 장구 덩 / 덕 / 쿵, 북, 꽹과리, 징
  kung: (v = 1) => gain(mixm([sweep(165, 92, 0.42, { tau: 0.12, curve: 0.3 }), 0.95], [expo(biquad(noiseBuf(0.08, 61), 'lp', 700), 0.012), 0.5]), v),
  deok: (v = 1) => gain(mixm([sweep(620, 420, 0.14, { tau: 0.028, curve: 0.5 }), 0.55], [expo(biquad(noiseBuf(0.1, 62), 'bp', 2600, 0.8), 0.014), 0.7]), v),
  buk: (v = 1) => gain(mixm([sweep(120, 70, 0.5, { tau: 0.13, curve: 0.3 }), 1], [expo(biquad(noiseBuf(0.08, 63), 'lp', 450), 0.02), 0.6]), v),
  kkwaeng: (v = 1, open = true) => {
    const f = 640;
    const t = open ? 0.55 : 0.12;
    return mono(bars(f, [[1, 0.3, t], [1.52, 0.34, t], [2.13, 0.4, t * 0.8], [2.93, 0.36, t * 0.7], [3.77, 0.3, t * 0.55], [5.1, 0.25, t * 0.4], [6.9, 0.18, t * 0.3], [9.3, 0.1, t * 0.2]], { dur: open ? 0.6 : 0.16, vel: v * 0.6, click: 0.5 }));
  },
  jing: (v = 1) => {
    const o = bars(148, [[1, 0.5, 5], [1.004, 0.3, 4.6], [2.02, 0.4, 3], [2.99, 0.28, 2.2], [4.3, 0.2, 1.3], [5.9, 0.12, 0.8]], { dur: 3.4, vel: v, click: 0.12, attack: 0.012 });
    return mono(bend(o, (t) => -0.9 * Math.exp(-t / 0.5)));
  },
};
export function mixm(...layers) {
  const n = Math.max(...layers.map(([s]) => s.l.length));
  const o = new Float32Array(n);
  for (const [s, g = 1] of layers) for (let i = 0; i < s.l.length; i++) o[i] += s.l[i] * g;
  return mono(o);
}

// ---------- score ----------
/**
 * 'C5:1 r:.5 [C4,E4,G4]:2 G5:1!1.2' → notes with beats ('!v' = velocity, '~g' = length factor, e.g. ~0.5 staccato).
 * Returns [{notes, at, dur, vel}] in seconds.
 */
export function parse(str, bpm, { swing = 0 } = {}) {
  const b = 60 / bpm;
  let t = 0;
  const out = [];
  for (const tok of str.replace(/\|/g, ' ').trim().split(/\s+/)) {
    const m = /^(r|\[[^\]]+\]|[A-G][#b]?-?\d):([\d.]+)(?:!([\d.]+))?(?:~([\d.]+))?$/.exec(tok);
    if (!m) throw new Error(`score token "${tok}"`);
    const len = Number(m[2]);
    const off = swing && Math.abs((t % 1) - 0.5) < 1e-6 ? swing : 0;
    if (m[1] !== 'r') out.push({ notes: m[1].startsWith('[') ? m[1].slice(1, -1).split(',') : [m[1]], at: (t + off) * b, dur: len * b * Number(m[4] ?? 1), vel: Number(m[3] ?? 1) });
    t += len;
  }
  out.total = t * b;
  return out;
}

/** Render one part. inst = INST key or fn(hz, dur, vel). `roll` spreads chords (s). `human` = timing jitter (s). */
export function part(inst, str, bpm, { g = 1, pan = 0, vel = 1, at = 0, roll = 0, legato = 1, human = 0, opts, transpose = 0, swing = 0 } = {}) {
  const fn = typeof inst === 'function' ? inst : INST[inst];
  const r = rand(97);
  const out = silence(0);
  for (const n of typeof str === 'string' ? parse(str, bpm, { swing }) : str) {
    n.notes.forEach((x, i) => {
      const s = fn(hz(midi(x) + transpose), n.dur * legato, n.vel * vel, opts);
      add(out, s, Math.max(0, at + n.at + i * roll + (r() - 0.5) * human), g, pan);
    });
  }
  return out;
}

/** Drum grid: {kick: 'x..x..x.', …} — x = hit, o = soft, X = accent, . = rest; step = beats per character. */
export function drums(grid, bpm, { step = 0.5, g = 1, repeat = 1, human = 0.004, pans = {} } = {}) {
  const out = silence(0);
  const r = rand(131);
  for (const [name, row] of Object.entries(grid)) {
    const hits = row.replace(/[\s|]/g, '');
    for (let k = 0; k < repeat; k++) {
      [...hits].forEach((ch, i) => {
        if (ch === '.') return;
        const v = { X: 1.15, x: 0.85, o: 0.45 }[ch] ?? 0.7;
        const [inst, arg] = name.split(':');
        const s = arg === undefined ? PERC[inst](v) : PERC[inst](v, arg === 'closed' ? false : Number(arg));
        add(out, s, Math.max(0, (k * hits.length + i) * step * (60 / bpm) + (r() - 0.5) * human), g, pans[inst] ?? 0);
      });
    }
  }
  return out;
}
