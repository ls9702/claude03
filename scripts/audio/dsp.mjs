// Small offline DSP toolbox for scripts/build-audio.mjs (dev-time only, never served to the browser).
// A sound = {l, r}: two Float32Arrays at SR. Every function returns a new sound unless it says "in place".
import { spawnSync } from 'node:child_process';

export const SR = 44100;
export const samples = (sec) => Math.max(0, Math.round(sec * SR));
export const silence = (sec) => ({ l: new Float32Array(samples(sec)), r: new Float32Array(samples(sec)) });
export const seconds = (s) => s.l.length / SR;
export const db = (x) => 10 ** (x / 20);
export const mono = (a) => ({ l: a, r: a });

/** Deterministic noise → the same output files on every build. */
export function rand(seed = 1) {
  let s = (seed * 2654435761) >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Decode any file with ffmpeg to stereo float. */
export function decode(file) {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-ac', '2', '-ar', String(SR), '-f', 'f32le', '-'], { maxBuffer: 1 << 28 });
  if (r.status !== 0) throw new Error(`ffmpeg: ${file}: ${r.stderr}`);
  const f = new Float32Array(r.stdout.buffer.slice(r.stdout.byteOffset, r.stdout.byteOffset + (r.stdout.byteLength & ~7)));
  const n = f.length >> 1;
  const out = { l: new Float32Array(n), r: new Float32Array(n) };
  for (let i = 0; i < n; i++) {
    out.l[i] = f[2 * i];
    out.r[i] = f[2 * i + 1];
  }
  return out;
}

/** Mix `src` into `dst` in place (dst grows by returning a longer sound when needed). pan −1..1 (equal power). */
export function add(dst, src, at = 0, gain = 1, pan = 0) {
  const o = samples(at);
  const need = o + src.l.length;
  if (need > dst.l.length) {
    for (const k of ['l', 'r']) {
      const a = new Float32Array(need);
      a.set(dst[k]);
      dst[k] = a;
    }
  }
  const p = ((pan + 1) * Math.PI) / 4;
  const gl = gain * Math.cos(p) * Math.SQRT2;
  const gr = gain * Math.sin(p) * Math.SQRT2;
  for (let i = 0; i < src.l.length; i++) {
    dst.l[o + i] += src.l[i] * gl;
    dst.r[o + i] += src.r[i] * gr;
  }
  return dst;
}

/** layers: [sound, at, gain, pan][] → one sound. */
export function mix(...layers) {
  const out = silence(0);
  for (const [s, at = 0, g = 1, pan = 0] of layers) add(out, s, at, g, pan);
  return out;
}

const map1 = (s, fn) => (s.l === s.r ? mono(fn(s.l)) : { l: fn(s.l), r: fn(s.r) });

/** Pitch + speed change (cubic interpolation). `rate` may be a function of the output time in seconds. */
export function resample(s, rate) {
  return map1(s, (a) => {
    const f = typeof rate === 'function' ? rate : () => rate;
    const out = [];
    for (let p = 0, n = 0; p < a.length - 1; n++) {
      const i = Math.floor(p);
      const t = p - i;
      const y0 = a[i - 1] ?? a[i];
      const y1 = a[i];
      const y2 = a[i + 1] ?? 0;
      const y3 = a[i + 2] ?? 0;
      out.push(y1 + 0.5 * t * (y2 - y0 + t * (2 * y0 - 5 * y1 + 4 * y2 - y3 + t * (3 * (y1 - y2) + y3 - y0))));
      p += f(n / SR);
    }
    return Float32Array.from(out);
  });
}
export const semitones = (s, st) => resample(s, 2 ** (st / 12));

export function gain(s, g) {
  return map1(s, (a) => a.map((v) => v * g));
}

export const cut = (s, from, to = seconds(s)) => map1(s, (a) => a.slice(samples(from), samples(to)));

/** Gain envelope from points [[sec, gain], …] (linear). */
export function shape(s, pts) {
  return map1(s, (a) => {
    const o = new Float32Array(a.length);
    let k = 0;
    for (let i = 0; i < a.length; i++) {
      const t = i / SR;
      while (k < pts.length - 2 && t >= pts[k + 1][0]) k++;
      const [t0, g0] = pts[k];
      const [t1, g1] = pts[Math.min(k + 1, pts.length - 1)];
      const u = t1 > t0 ? Math.min(1, Math.max(0, (t - t0) / (t1 - t0))) : 1;
      o[i] = a[i] * (g0 + (g1 - g0) * u);
    }
    return o;
  });
}

export function fadeOut(s, sec) {
  const d = seconds(s);
  const n = samples(sec);
  return map1(s, (a) => a.map((v, i) => (i > a.length - n ? v * (0.5 - 0.5 * Math.cos((Math.PI * (a.length - i)) / n)) : v)), d);
}

/** RBJ biquad; `freq` may be a function of time (coefficients refreshed every 32 samples). */
export function biquad(s, type, freq, q = 0.707, dbGain = 0) {
  const f = typeof freq === 'function' ? freq : null;
  return map1(s, (a) => {
    const o = new Float32Array(a.length);
    let x1 = 0;
    let x2 = 0;
    let y1 = 0;
    let y2 = 0;
    let c = coef(type, f ? f(0) : freq, q, dbGain);
    for (let i = 0; i < a.length; i++) {
      if (f && (i & 31) === 0) c = coef(type, f(i / SR), q, dbGain);
      const x = a[i];
      const y = c[0] * x + c[1] * x1 + c[2] * x2 - c[3] * y1 - c[4] * y2;
      x2 = x1;
      x1 = x;
      y2 = y1;
      y1 = y;
      o[i] = y;
    }
    return o;
  });
}
function coef(type, f, q, g) {
  const w = (2 * Math.PI * Math.min(SR * 0.47, Math.max(10, f))) / SR;
  const cs = Math.cos(w);
  const al = Math.sin(w) / (2 * q);
  const A = 10 ** (g / 40);
  let b;
  let a;
  if (type === 'lp') [b, a] = [[(1 - cs) / 2, 1 - cs, (1 - cs) / 2], [1 + al, -2 * cs, 1 - al]];
  else if (type === 'hp') [b, a] = [[(1 + cs) / 2, -(1 + cs), (1 + cs) / 2], [1 + al, -2 * cs, 1 - al]];
  else if (type === 'bp') [b, a] = [[al, 0, -al], [1 + al, -2 * cs, 1 - al]];
  else if (type === 'peak') [b, a] = [[1 + al * A, -2 * cs, 1 - al * A], [1 + al / A, -2 * cs, 1 - al / A]];
  else {
    const sq = 2 * Math.sqrt(A) * al;
    const hi = type === 'hishelf' ? -1 : 1;
    b = [A * (A + 1 - hi * (A - 1) * cs + sq), hi * 2 * A * (A - 1 - hi * (A + 1) * cs), A * (A + 1 - hi * (A - 1) * cs - sq)];
    a = [A + 1 + hi * (A - 1) * cs + sq, -hi * 2 * (A - 1 + hi * (A + 1) * cs), A + 1 + hi * (A - 1) * cs - sq];
  }
  return [b[0] / a[0], b[1] / a[0], b[2] / a[0], a[1] / a[0], a[2] / a[0]];
}

/** Freeverb (stereo). Adds `tail` seconds. */
export function reverb(s, { wet = 0.18, size = 0.78, damp = 0.35, tail = 1.2 } = {}) {
  const n = s.l.length + samples(tail);
  const inp = new Float32Array(n);
  for (let i = 0; i < s.l.length; i++) inp[i] = (s.l[i] + s.r[i]) * 0.5;
  const comb = [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617];
  const allp = [556, 441, 341, 225];
  const side = (spread) => {
    const out = new Float32Array(n);
    for (const d0 of comb) {
      const d = d0 + spread;
      const b = new Float32Array(d);
      let st = 0;
      for (let i = 0, p = 0; i < n; i++, p = p + 1 === d ? 0 : p + 1) {
        const y = b[p];
        st = y * (1 - damp) + st * damp;
        b[p] = inp[i] * 0.03 + st * size;
        out[i] += y;
      }
    }
    for (const d0 of allp) {
      const d = d0 + spread;
      const b = new Float32Array(d);
      for (let i = 0, p = 0; i < n; i++, p = p + 1 === d ? 0 : p + 1) {
        const y = b[p];
        b[p] = out[i] + y * 0.5;
        out[i] = y - out[i];
      }
    }
    return out;
  };
  const wl = side(0);
  const wr = side(23);
  const o = { l: new Float32Array(n), r: new Float32Array(n) };
  for (let i = 0; i < n; i++) {
    o.l[i] = (s.l[i] ?? 0) + wl[i] * wet * 4;
    o.r[i] = (s.r[i] ?? 0) + wr[i] * wet * 4;
  }
  return o;
}

export function peak(s) {
  let p = 0;
  for (const a of [s.l, s.r]) for (const v of a) if (Math.abs(v) > p) p = Math.abs(v);
  return p;
}

/** Soft limiter: gain-ride with a 4 ms look-ahead so peaks stay below `ceil` without audible clipping. */
export function limit(s, ceil = 0.79) {
  const n = s.l.length;
  const la = samples(0.004);
  const need = new Float32Array(n).fill(1);
  for (let i = 0; i < n; i++) {
    const p = Math.max(Math.abs(s.l[i]), Math.abs(s.r[i]));
    if (p > ceil) need[i] = ceil / p;
  }
  // running minimum over the look-ahead window, then attack/release smoothing
  const g = new Float32Array(n);
  let cur = 1;
  const rel = 1 - Math.exp(-1 / (0.06 * SR));
  for (let i = 0; i < n; i++) {
    let m = 1;
    if (need[i] < 1 || need[Math.min(n - 1, i + la)] < 1 || cur < 1) for (let k = i; k < Math.min(n, i + la); k++) if (need[k] < m) m = need[k];
    cur = m < cur ? Math.max(m, cur - 1 / la) : cur + (m - cur) * rel;
    g[i] = Math.min(cur, need[i]);
  }
  return { l: s.l.map((v, i) => v * g[i]), r: s.r.map((v, i) => v * g[i]) };
}

export const normalize = (s, target = 0.79) => gain(s, target / (peak(s) || 1));

/** Remove silence before the first audible sample (keeps `keep` ms) and after the last one, with tiny fades. */
export function trim(s, { floor = 0.004, head = floor, keep = 0.0015, out = 0.012 } = {}) {
  const top = peak(s);
  let a = 0;
  let b = s.l.length - 1;
  const loud = (i, f) => Math.abs(s.l[i]) > top * f || Math.abs(s.r[i]) > top * f;
  while (a < b && !loud(a, head)) a++;
  while (b > a && !loud(b, floor)) b--;
  const c = cut(s, Math.max(0, a / SR - keep), (b + 1) / SR + out);
  return fadeOut(shape(c, [[0, a ? 0 : 1], [keep, 1]]), Math.min(out, seconds(c) / 3));
}

/** Fold everything after `len` seconds back onto the start → tails ring over the loop seam. */
export function foldLoop(s, len) {
  const n = samples(len);
  return map1(s, (a) => {
    const o = new Float32Array(n);
    for (let i = 0; i < a.length; i++) o[i % n] += a[i];
    return o;
  });
}

/** [last `pad` s of the loop][loop][first `pad` s]: any window of exactly one loop length inside it repeats cleanly,
 *  whatever delay an mp3 decoder adds. */
export function wrapLoop(s, pad) {
  const n = s.l.length;
  const p = samples(pad);
  return map1(s, (a) => {
    const o = new Float32Array(n + 2 * p);
    for (let i = 0; i < o.length; i++) o[i] = a[(((i - p) % n) + n) % n];
    return o;
  });
}

export function toPcm(s, channels) {
  const n = s.l.length;
  const f = new Float32Array(n * channels);
  for (let i = 0; i < n; i++) {
    if (channels === 1) f[i] = (s.l[i] + s.r[i]) * 0.5;
    else {
      f[2 * i] = s.l[i];
      f[2 * i + 1] = s.r[i];
    }
  }
  return Buffer.from(f.buffer);
}

export function encodeMp3(s, file, { channels = 1, kbps = 80 } = {}) {
  const r = spawnSync(
    'ffmpeg',
    ['-v', 'error', '-y', '-f', 'f32le', '-ar', String(SR), '-ac', String(channels), '-i', '-', '-map_metadata', '-1', '-id3v2_version', '0', '-fflags', '+bitexact', '-flags:a', '+bitexact',
      '-c:a', 'libmp3lame', '-b:a', `${kbps}k`, '-compression_level', '0', ...(channels === 2 ? ['-joint_stereo', '1'] : []), file],
    { input: toPcm(s, channels), maxBuffer: 1 << 26 },
  );
  if (r.status !== 0) throw new Error(`ffmpeg: ${file}: ${r.stderr}`);
}

/** Integrated loudness (LUFS) of a sound, measured by ffmpeg. */
export function lufs(s) {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-f', 'f32le', '-ar', String(SR), '-ac', '2', '-i', '-', '-af', 'ebur128=peak=true', '-f', 'null', '-'], { input: toPcm(s, 2), maxBuffer: 1 << 26 });
  const t = r.stderr.toString();
  const all = [...t.matchAll(/\bI:\s+(-?[\d.]+) LUFS/g)];
  const m = [...t.matchAll(/\bM:\s*(-?[\d.]+)/g)].map((x) => Number(x[1])).filter((x) => x > -100);
  return { i: Number(all.at(-1)?.[1]), m: m.length ? Math.max(...m) : null };
}
