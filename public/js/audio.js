// Sound: sampled effects + looping music (Web Audio), with a small synthesizer behind every name.
//
//   import { audio } from './audio.js';
//   audio.install();                     // unlock the AudioContext on the first pointer/touch/key (autoplay policy)
//   audio.bindUi(document);              // every button gets click + hover sounds (data-sfx="confirm" | "coin" | "off")
//   audio.setScene('title' | 'lobby' | 'board' | 'studio' | 'minigame' | 'holiday' | 'result' | 'ending' | 'none')
//   const leave = audio.enterScene('cutin'); … leave();   // temporary mix (muffled, quieter music)
//   audio.setEra('elem', { world: 'chiikawa' });          // which era plays in the 'board' scene
//   audio.play('hired', { gain, rate, pan, delay });      // names: SFX_NAMES (audioBank.js)
//   audio.ui('select' | 'confirm' | 'cancel' | 'open' | 'close' | 'toggle' | 'error' | 'next' | 'hover');
//   audio.tick(speed) · rouletteTicks(ms) · hop(i, {total}) · land(tileType) · money(delta) · drumroll(ms, {hit}) · count(n)
//   audio.playEvent(engineEvent);        // tones.json `sfx` map → effect (setSfxMap(meta.presentation.sfx))
//   audio.toggleMuted(); audio.setBgm(false); audio.setVolume(0.6); audio.onChange(cb); audio.state
//
// Files: public/assets/audio/{sfx,bgm}_<name>.mp3 (made by scripts/build-audio.mjs; the user's own files of the same name replace
// them). The list comes from GET /api/audio once (no 404 probes); a file is fetched when it is first needed, a missing or broken
// one falls back to the synthesizer. Nothing is created before a user gesture.
import {
  ERAS, LOOP_PAD, MUSIC, SCENES, SFX, SFX_NAMES, UI_SOUNDS, hopRate, isOwnLoop, landSound, moneyPlan, pegTimes, pegVoice, pickFile, sceneMusic, soundForEvent, trackPlan,
} from './audioBank.js';

export { SFX_NAMES };

const KEYS = { muted: 'jinsei.muted', bgm: 'jinsei.bgm', volume: 'jinsei.volume' };
/** Mixer levels: files are −2 dBFS (effects) / −16 LUFS (music). */
const LEVELS = { sfx: 0.8, ui: 0.7, jingle: 0.85, bgm: 0.46, pad: 0.28, duck: 0.28 };
const FADE_SEC = 0.9; // cross-fade between tracks
const LOOP_FADE = 0.025; // overlap of two passes of a loop (identical audio, so any length works)
const LOOP_OFFSET = LOOP_PAD - 0.02; // passes start this far into the file
const MAX_VOICES = 26;
const MAX_MUSIC_BUFFERS = 4; // decoded music is ~10 MB per 30 s
const BIG_FILE = 1_300_000; // bytes: a longer (user) track streams through an <audio> element
const LATE_MS = 450; // an effect that had to be downloaded first is dropped when it would come later than this
const LATE_JINGLE_MS = 1500;
const HURRY = 1.06;
const ERA_CHORDS = {
  // root MIDI notes of a 4-chord loop per era (fallback pad)
  baby: [60, 65, 67, 65],
  elem: [67, 72, 74, 72],
  middle: [62, 67, 69, 67],
  high: [57, 53, 60, 55],
  young: [65, 70, 72, 70],
  middle_age: [58, 63, 65, 63],
  senior: [63, 68, 70, 68],
};
const midi = (n) => 440 * 2 ** ((n - 69) / 12);

function storageGet(k) {
  try {
    return globalThis.localStorage?.getItem(k) ?? null;
  } catch {
    return null;
  }
}
function storageSet(k, v) {
  try {
    globalThis.localStorage?.setItem(k, String(v));
  } catch {
    /* ignore */
  }
}

// ---------- which click sound a control makes ----------
const CONTROL = 'button, a[href], summary, select, [role="button"], [role="tab"], [role="radio"], [role="option"], [role="switch"], input[type="checkbox"], input[type="radio"], input[type="range"], [data-sfx]';
/** The control under an event target (null = nothing clickable). */
export function uiTarget(node) {
  return node?.closest?.(CONTROL) ?? null;
}
/**
 * Click sound of a control: `data-sfx` on it (or on an ancestor) wins — a UI kind, an effect name or "off" — else guessed from
 * role / class / label. Returns an effect name or null.
 */
export function uiSoundFor(el) {
  if (!el) return null;
  const own = el.closest?.('[data-sfx]')?.dataset?.sfx;
  if (own) return own === 'off' ? null : UI_SOUNDS[own] ?? (SFX[own] ? own : null);
  if (el.disabled || el.getAttribute?.('aria-disabled') === 'true') return null;
  const attr = (n) => el.getAttribute?.(n) ?? null;
  if (el.tagName === 'SELECT') return UI_SOUNDS.select;
  const label = `${attr('aria-label') ?? ''} ${el.textContent ?? ''}`.trim().slice(0, 40);
  const cls = `${typeof el.className === 'string' ? el.className : ''} ${el.id ?? ''}`;
  if (/^[✕✖×❌]/u.test(label) || /\bclose\b|-close\b|닫기/.test(`${cls} ${label}`)) return UI_SOUNDS.close;
  if (/취소|나가기|거절|뒤로|그만|건너뛰기/.test(label) || /\bcancel\b|-cancel\b/.test(cls)) return UI_SOUNDS.cancel;
  const type = attr('type');
  if (attr('aria-pressed') !== null || ['tab', 'radio', 'switch', 'option'].includes(attr('role')) || ['checkbox', 'radio', 'range'].includes(type)) return UI_SOUNDS.toggle;
  if (attr('aria-expanded') !== null) return attr('aria-expanded') === 'true' ? UI_SOUNDS.close : UI_SOUNDS.open;
  if (attr('aria-haspopup') !== null) return UI_SOUNDS.open;
  if (type === 'submit' || /\bprimary\b|-primary\b|\bcta\b/.test(cls) || /시작|입장|저장|확인|완료|준비/.test(label)) return UI_SOUNDS.confirm;
  return UI_SOUNDS.select;
}

export function createAudio({ fetchImpl = globalThis.fetch?.bind(globalThis), AudioContextImpl = null, now = () => performance.now() } = {}) {
  const st = {
    ctx: null,
    bus: {},
    noise: null,
    muted: storageGet(KEYS.muted) === '1',
    bgmOn: storageGet(KEYS.bgm) !== '0',
    volume: Math.min(1, Math.max(0, Number(storageGet(KEYS.volume) ?? 0.7) || 0)),
    files: null, // Set of file names
    ready: false, // the list has arrived
    sfx: new Map(), // stem → {promise, buf, head}
    music: new Map(), // stem → promise of {buf} | {url} | null, LRU
    sfxMap: {},
    installed: false,
    lastPlay: new Map(),
    lastStart: -1e9, // any effect
    voices: new Map(), // name → Set of live voices
    count: 0,
    jingle: null, // {name, prio, at, end, voice}
    duckUntil: 0,
    roulette: null, // {voices[]}
    liveTick: -1e9,
    era: null,
    world: null,
    scene: null, // base scene
    overlay: null, // setScene('cutin'): a mix over the base scene
    stack: [], // enterScene() …
    pending: null, // key of the music that plays or is being loaded
    hurry: false,
    deck: null, // current music {track, stop(fade), source, pos()}
    resume: new Map(), // track → {i, pos, at}
    musicToken: 0,
  };
  const listeners = new Set();
  const notify = () => listeners.forEach((cb) => cb(api.state));
  const running = () => st.ctx?.state === 'running';

  // ---------- files ----------
  function loadFiles() {
    if (st.files || !fetchImpl) return Promise.resolve(st.files);
    st.files = new Set();
    return fetchImpl('/api/audio')
      .then((r) => (r.ok ? r.json() : { files: [] }))
      .then((j) => {
        st.files = new Set(j.files ?? []);
        st.ready = true;
        startMusic();
        const idle = globalThis.requestIdleCallback ?? ((fn) => setTimeout(fn, 60));
        api.preload('core');
        idle(() => api.preload('board'));
      })
      .catch(() => {
        st.ready = true; // no list: everything is synthesized
        startMusic();
      });
  }
  const url = (file) => `/assets/audio/${file}`;
  const decode = (b) => new Promise((res, rej) => { const p = st.ctx.decodeAudioData(b, res, rej); p?.then?.(res, rej); });

  /** Seconds of near-silence at the start of a file (user recordings often have some). */
  function headOf(buf) {
    const d = buf.getChannelData?.(0);
    if (!d) return 0;
    const max = Math.min(d.length, Math.floor(buf.sampleRate * 0.25));
    for (let i = 0; i < max; i++) if (Math.abs(d[i]) > 0.012) return Math.max(0, i / buf.sampleRate - 0.002);
    return 0;
  }
  /** Loads one effect file; the entry gets `.buf` when decoded (null promise result = unusable). */
  function sfxBuffer(stem) {
    let e = st.sfx.get(stem);
    if (e) return e;
    const file = pickFile(st.files, 'sfx', stem);
    if (!file || !st.ctx) return null;
    e = { buf: null, head: 0, failed: false };
    e.promise = fetchImpl(url(file))
      .then((r) => (r.ok === false ? Promise.reject(new Error('http')) : r.arrayBuffer()))
      .then(decode)
      .then((buf) => {
        e.buf = buf;
        e.head = headOf(buf);
        return e;
      })
      .catch(() => {
        e.failed = true;
        return null;
      });
    st.sfx.set(stem, e);
    return e;
  }
  /** Loads one music file: {buf} | {url} (a big user track: streamed) | null. */
  function musicBuffer(stem) {
    const hit = st.music.get(stem);
    if (hit) {
      st.music.delete(stem);
      st.music.set(stem, hit);
      return hit;
    }
    const file = pickFile(st.files, 'bgm', stem);
    if (!file) return Promise.resolve(null);
    const p = fetchImpl(url(file))
      .then((r) => {
        if (r.ok === false) return null;
        if (Number(r.headers?.get?.('content-length')) > BIG_FILE) {
          r.body?.cancel?.().catch?.(() => {});
          return { url: url(file) };
        }
        return r.arrayBuffer().then(decode).then((buf) => ({ buf }));
      })
      .catch(() => null);
    st.music.set(stem, p);
    if (st.music.size > MAX_MUSIC_BUFFERS) st.music.delete(st.music.keys().next().value);
    return p;
  }

  // ---------- context + mixer ----------
  function ensureCtx() {
    if (st.ctx) return st.ctx;
    const AC = AudioContextImpl || globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AC) return null;
    const ctx = new AC();
    st.ctx = ctx;
    const g = (v, to) => {
      const n = ctx.createGain();
      n.gain.value = v;
      n.connect(to);
      return n;
    };
    let out = ctx.destination;
    if (ctx.createDynamicsCompressor) {
      // safety limiter: a jingle + coins + a landing may add up
      const c = ctx.createDynamicsCompressor();
      const set = (p, v) => p && (p.value = v);
      set(c.threshold, -7);
      set(c.knee, 6);
      set(c.ratio, 12);
      set(c.attack, 0.003);
      set(c.release, 0.16);
      c.connect(ctx.destination);
      out = c;
    }
    const b = st.bus;
    b.master = g(st.muted ? 0 : st.volume, out);
    b.sfx = g(LEVELS.sfx, b.master);
    b.ui = g(LEVELS.ui, b.master);
    b.jingle = g(LEVELS.jingle, b.master);
    // music → scene filter → scene level → duck → master
    b.duck = g(1, b.master);
    b.scene = g(1, b.duck);
    b.lp = ctx.createBiquadFilter();
    b.lp.type = 'lowpass';
    b.lp.frequency.value = 20000;
    b.lp.connect(b.scene);
    b.bgm = g(LEVELS.bgm, b.lp);
    const len = ctx.sampleRate;
    st.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = st.noise.getChannelData(0);
    let seed = 1;
    for (let i = 0; i < len; i++) {
      seed = (seed * 16807) % 2147483647;
      d[i] = (seed / 2147483647) * 2 - 1;
    }
    const doc = globalThis.document;
    doc?.addEventListener?.('visibilitychange', () => {
      if (doc.visibilityState === 'hidden') ctx.suspend?.().catch?.(() => {});
      else ctx.resume?.().catch?.(() => {});
    });
    applyScene(0.01);
    return ctx;
  }

  /** Create/resume the context — call from a user gesture. */
  function unlock() {
    const ctx = ensureCtx();
    if (!ctx) return;
    if (ctx.state !== 'running' && ctx.state !== 'closed') ctx.resume().catch(() => {});
    loadFiles();
    startMusic();
  }
  function ramp(param, v, sec) {
    const t = st.ctx.currentTime;
    param.cancelScheduledValues?.(t);
    param.setTargetAtTime(v, t, Math.max(0.001, sec / 3));
  }

  // ---------- synthesized voices (fallback + MCs) ----------
  function env(g, t, a, peak, dur) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  }
  function tone(type, f0, f1, t, dur, peak = 0.2, dest = st.bus.sfx) {
    const ctx = st.ctx;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1 && f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    env(g, t, 0.008, peak, dur);
    o.connect(g).connect(dest);
    o.start(t);
    o.stop(t + dur + 0.05);
  }
  function noise(t, dur, { type = 'bandpass', f0 = 800, f1 = 800, q = 1, peak = 0.2 } = {}) {
    const ctx = st.ctx;
    const src = ctx.createBufferSource();
    src.buffer = st.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(f0, t);
    f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ctx.createGain();
    env(g, t, dur * 0.3, peak, dur);
    src.connect(f).connect(g).connect(st.bus.sfx);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.05);
  }
  /** Short synthesized dog bark: pitch-dropping voiced tone + formant-ish noise burst. */
  function bark(t, f0, f1, dur, peak) {
    const ctx = st.ctx;
    const o = ctx.createOscillator();
    const o2 = ctx.createOscillator();
    const bp = ctx.createBiquadFilter();
    const g = ctx.createGain();
    o.type = 'sawtooth';
    o2.type = 'square';
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    o2.frequency.setValueAtTime(f0 * 0.5, t);
    o2.frequency.exponentialRampToValueAtTime(f1 * 0.5, t + dur);
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(f0 * 2.2, t);
    bp.frequency.exponentialRampToValueAtTime(f1 * 1.6, t + dur);
    bp.Q.value = 2.2;
    env(g, t, 0.012, peak, dur);
    o.connect(bp);
    o2.connect(bp);
    bp.connect(g).connect(st.bus.sfx);
    o.start(t);
    o2.start(t);
    o.stop(t + dur + 0.05);
    o2.stop(t + dur + 0.05);
    noise(t, dur * 0.6, { f0: f0 * 3, f1: f1 * 2, q: 1.4, peak: peak * 0.5 });
  }
  const VOICES = {
    tick: (t) => tone('square', 1900, 1400, t, 0.025, 0.07),
    coin: (t) => {
      tone('triangle', 1319, 1319, t, 0.07, 0.14);
      tone('triangle', 1760, 1760, t + 0.05, 0.3, 0.14);
    },
    thud: (t) => {
      tone('sine', 150, 48, t, 0.55, 0.55);
      noise(t, 0.25, { type: 'lowpass', f0: 400, f1: 80, peak: 0.25 });
    },
    fanfare: (t) => {
      [523, 659, 784].forEach((f, i) => tone('triangle', f, f, t + i * 0.11, 0.16, 0.18));
      tone('triangle', 1047, 1047, t + 0.33, 0.6, 0.2);
      tone('triangle', 784, 784, t + 0.33, 0.6, 0.1);
    },
    heart: (t) => {
      tone('sine', 90, 60, t, 0.14, 0.4);
      tone('sine', 90, 60, t + 0.2, 0.16, 0.35);
      tone('sine', 1175, 1175, t + 0.05, 0.5, 0.06);
      tone('sine', 1568, 1568, t + 0.2, 0.45, 0.05);
    },
    whoosh: (t) => noise(t, 0.38, { f0: 300, f1: 2800, q: 0.8, peak: 0.22 }),
    pop: (t) => tone('sine', 380, 980, t, 0.08, 0.2),
    tears: (t) => {
      tone('triangle', 740, 520, t, 0.35, 0.1);
      tone('triangle', 622, 415, t + 0.3, 0.5, 0.1);
    },
    bark: (t, { mc = 'hoya' } = {}) => {
      if (mc === 'bomi') bark(t, 420, 240, 0.16, 0.16);
      else {
        bark(t, 760, 430, 0.1, 0.13);
        bark(t + 0.13, 820, 470, 0.09, 0.11);
      }
    },
    babble: (t, { seed = 3, count = 4 } = {}) => {
      for (let i = 0; i < count; i++) {
        const f = 420 + (((seed * (i + 7)) % 9) * 45);
        tone('sine', f, f * 1.08, t + i * 0.075, 0.06, 0.05);
      }
    },
  };

  // ---------- effects ----------
  /** Files of an effect: the user's own sfx_<name> (e.g. sfx_tick) beats our set of variants. */
  const stemsOf = (name, def) => (def.files && pickFile(st.files, 'sfx', name) ? [name] : def.files ?? [name]);
  const NOTHING = { stop() {} };
  /** Starts a decoded effect; returns its voice {stop(fadeSec)}. */
  function startBuffer(name, def, entry, { gain = 1, rate = 1, pan = 0, at = 0, offset = 0, scheduled = false } = {}) {
    const ctx = st.ctx;
    const src = ctx.createBufferSource();
    src.buffer = entry.buf;
    const jitter = def.jitter ? 2 ** (((Math.random() * 2 - 1) * def.jitter) / 12) : 1;
    src.playbackRate.value = rate * jitter;
    const g = ctx.createGain();
    g.gain.value = def.gain * gain;
    src.connect(g);
    let tail = g;
    if (pan && ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, pan));
      g.connect(p);
      tail = p;
    }
    tail.connect(st.bus[def.bus ?? 'sfx']);
    const voice = {
      stop(fade = 0.05) {
        const t = ctx.currentTime;
        g.gain.cancelScheduledValues?.(t);
        g.gain.setTargetAtTime(0, t, fade / 3);
        try {
          src.stop(t + fade * 1.5);
        } catch {
          /* already over */
        }
      },
    };
    const set = scheduled ? new Set() : (st.voices.get(name) ?? new Set()); // a whole wheel of clicks doesn't use up the voices
    if (!scheduled) {
      st.voices.set(name, set.add(voice));
      st.count++;
    }
    src.onended = () => {
      if (set.delete(voice)) st.count--;
      tail.disconnect?.();
    };
    src.start(Math.max(ctx.currentTime, at), entry.head + offset);
    return voice;
  }

  function duck(sec) {
    const t = st.ctx.currentTime;
    const end = t + sec;
    if (end <= st.duckUntil) return;
    st.duckUntil = end;
    const p = st.bus.duck.gain;
    p.cancelScheduledValues?.(t);
    p.setTargetAtTime(LEVELS.duck, t, 0.05);
    p.setTargetAtTime(1, end, 0.28);
  }

  /** May a musical sting start now? Fades out the one it replaces. */
  function takeStage(name, def, force) {
    const t = st.ctx.currentTime;
    const cur = st.jingle && st.jingle.end > t ? st.jingle : null;
    if (cur && !force) {
      const age = t - cur.at;
      if (cur.name === name && age < Math.max(2.5, (cur.end - cur.at) * 0.8)) return false; // the board and the cut-in both announce it
      if (def.prio < cur.prio && age < (cur.end - cur.at) * 0.75) return false;
    }
    cur?.voice?.stop(0.18);
    return true;
  }

  function synth(name, def, opts) {
    const key = VOICES[name] ? name : def?.syn;
    const v = VOICES[key];
    if (!v) return false;
    try {
      v(st.ctx.currentTime + 0.01 + (opts.delay ?? 0), opts);
    } catch {
      return false;
    }
    return true;
  }

  /**
   * Play an effect by name → was it accepted? (false before unlock / when muted / unknown / too soon after the last one).
   * opts: gain, rate (pitch), pan −1..1, delay (s), force (skip the de-dupe), mc / seed / count (bark, babble).
   */
  function play(name, opts = {}) {
    if (!name || st.muted || !running()) return false;
    const def = SFX[name];
    if (!def) return false;
    const ms = now();
    const at = ms + (opts.delay ?? 0) * 1000;
    if (!opts.force && Math.abs(at - (st.lastPlay.get(name) ?? -1e9)) < (def.gap ?? 60)) return false;
    const live = st.voices.get(name)?.size ?? 0;
    if (!opts.force && live >= (def.max ?? 3)) return false;
    if (st.count >= MAX_VOICES && def.bus !== 'jingle') return false;
    if (def.bus === 'jingle' && !takeStage(name, def, opts.force)) return false;
    st.lastPlay.set(name, at);
    st.lastStart = ms;
    const stems = name === 'bark' ? [`bark_${opts.mc ?? 'hoya'}`, 'bark'] : stemsOf(name, def);
    const stem = name === 'bark' ? stems.find((s) => pickFile(st.files, 'sfx', s)) : stems[Math.floor(Math.random() * stems.length)];
    const entry = stem ? sfxBuffer(stem) : null;
    if (!entry || entry.failed) {
      if (def.bus === 'jingle') st.jingle = { name, prio: def.prio, at: st.ctx.currentTime, end: st.ctx.currentTime + 0.9, voice: null };
      return synth(name, def, opts);
    }
    const t0 = st.ctx.currentTime + (opts.delay ?? 0);
    const start = () => {
      const voice = startBuffer(name, def, entry, { ...opts, at: t0 });
      const len = (entry.buf.duration - entry.head) / (opts.rate ?? 1);
      if (def.bus === 'jingle') {
        const t = st.ctx.currentTime;
        st.jingle = { name, prio: def.prio, at: t, end: t + len, voice };
        duck(Math.max(0.4, len - 0.7));
      } else if (def.duck !== undefined) duck(def.duck || len);
    };
    if (entry.buf) start();
    else {
      const mine = def.bus === 'jingle' ? { name, prio: def.prio, at: st.ctx.currentTime, end: st.ctx.currentTime + 1, voice: null } : null;
      if (mine) st.jingle = mine;
      entry.promise.then((e) => {
        const late = now() - at;
        if (st.muted || !running() || (mine && st.jingle !== mine)) return;
        if (!e) synth(name, def, opts);
        else if (late < (def.bus === 'jingle' ? LATE_JINGLE_MS : LATE_MS)) start();
      });
    }
    return true;
  }

  function stopRoulette() {
    st.roulette?.voices.forEach((v) => v.stop(0.01));
    st.roulette = null;
  }
  /** Scheduled wheel: clicks that follow an easeOutCubic wheel over `ms`, then the result ding. Live `tick()` calls take over. */
  function rouletteTicks(ms = 2000, { turns = 4.5, pegs = 10, ding = true } = {}) {
    if (st.muted || !running() || now() - st.liveTick < 700) return;
    stopRoulette();
    const t0 = st.ctx.currentTime + 0.02;
    const voices = [];
    const entries = stemsOf('tick', SFX.tick).map(sfxBuffer).filter((e) => e?.buf);
    let last = -1;
    pegTimes({ ms, turns: ms < 1000 ? turns * 0.55 : turns, pegs }).forEach(({ t, speed }, i) => {
      if (t - last < 0.03) return; // a blur of clicks at full speed
      last = t;
      const v = pegVoice(speed);
      const e = entries[i % (entries.length || 1)];
      if (e) voices.push(startBuffer('tick', SFX.tick, e, { gain: v.gain, rate: v.rate, at: t0 + t, scheduled: true }));
      else VOICES.tick(t0 + t);
    });
    const d = ding ? sfxBuffer('ding') : null;
    if (d?.buf) voices.push(startBuffer('ding', SFX.ding, d, { at: t0 + ms / 1000 + 0.05, scheduled: true }));
    st.roulette = { voices };
  }
  /** One wheel click, called by the wheel itself for every post that passes the pointer. speed 1 = fastest … 0 = stopping. */
  function tick(speed = 0.5) {
    if (st.roulette) stopRoulette();
    st.liveTick = now();
    const v = pegVoice(speed);
    return play(v.name, { gain: v.gain, rate: v.rate });
  }

  /** Runs a [{t, name, gain, rate}] plan. */
  const playPlan = (plan, { pan = 0 } = {}) => plan.reduce((ok, p) => play(p.name, { gain: p.gain, rate: p.rate, delay: p.t, pan }) || ok, false);

  // ---------- music ----------
  function pad(track) {
    const ctx = st.ctx;
    const chords = ERA_CHORDS[track] ?? ERA_CHORDS.elem;
    const out = ctx.createGain();
    out.gain.value = 0;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 900;
    out.connect(lp).connect(st.bus.bgm);
    out.gain.linearRampToValueAtTime(LEVELS.pad, ctx.currentTime + 2);
    const barSec = track === 'senior' ? 4.8 : 3.6;
    let i = 0;
    function chord(t) {
      const root = chords[i % chords.length];
      i++;
      for (const [k, iv] of [0, 4, 7, 12].entries()) {
        const o = ctx.createOscillator();
        o.type = k === 3 ? 'sine' : 'triangle';
        o.frequency.value = midi(root - 12 + iv);
        o.detune.value = (k - 1.5) * 4;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(0.09, t + 0.9);
        g.gain.linearRampToValueAtTime(0.0001, t + barSec + 0.8);
        o.connect(g).connect(out);
        o.start(t);
        o.stop(t + barSec + 1);
      }
      const o = ctx.createOscillator(); // soft music-box note
      o.type = 'sine';
      o.frequency.value = midi(root + [12, 16, 19, 14][i % 4]);
      const g = ctx.createGain();
      env(g, t + barSec * 0.5, 0.01, 0.05, 1.2);
      o.connect(g).connect(out);
      o.start(t + barSec * 0.5);
      o.stop(t + barSec * 0.5 + 1.3);
    }
    let next = ctx.currentTime + 0.1;
    const fill = () => {
      while (next < ctx.currentTime + 1.5) {
        chord(next);
        next += barSec;
      }
    };
    fill();
    const timer = setInterval(fill, 400);
    return {
      track,
      source: 'pad',
      stop(fade = 0.8) {
        clearInterval(timer);
        ramp(out.gain, 0, fade);
        setTimeout(() => out.disconnect(), fade * 1500 + 300);
      },
    };
  }

  /** A big user track: streamed through an <audio> element. */
  function stream(track, href, out) {
    const ctx = st.ctx;
    const el = new Audio(href);
    el.loop = true;
    if (ctx.createMediaElementSource) ctx.createMediaElementSource(el).connect(out);
    el.play().catch(() => {});
    return () => {
      el.pause();
      el.src = '';
    };
  }

  async function playTrack(track, fade) {
    const token = ++st.musicToken;
    const plan = trackPlan(track, st.world);
    const rate = (plan?.rate ?? 1) * (st.hurry ? HURRY : 1);
    const first = plan ? await musicBuffer(track) : null; // bgm_<track>: is it still ours?
    const foreign = first && (first.url || !isOwnLoop(track, first.buf.duration));
    let passes = plan?.passes ?? [];
    if (!foreign) {
      const have = [];
      for (const p of passes) if (pickFile(st.files, 'bgm', p.file)) have.push(p);
      passes = have;
      if (passes.length) await musicBuffer(passes[0].file);
    }
    if (token !== st.musicToken || !st.ctx || st.muted || !st.bgmOn) return;
    const old = st.deck;
    old?.save?.();
    if (!foreign && !passes.length) {
      old?.stop(fade);
      st.deck = pad(track);
      notify();
      return;
    }
    const ctx = st.ctx;
    const out = ctx.createGain();
    out.gain.value = 0;
    out.connect(st.bus.bgm);
    const srcs = new Set();
    let stopEl = null;
    let timer = null;
    let dead = false;
    const deck = { track, source: 'file', stop: null };
    const fadeIn = old ? fade : Math.min(fade, 0.35);
    ramp(out.gain, plan?.gain ?? 1, fadeIn);

    if (foreign) {
      if (first.url) stopEl = stream(track, first.url, out);
      else {
        const src = ctx.createBufferSource();
        src.buffer = first.buf;
        src.loop = true;
        src.playbackRate.value = rate;
        src.connect(out);
        src.start(ctx.currentTime + 0.05);
        srcs.add(src);
      }
    } else {
      const saved = ERAS.includes(track) || old?.track === track ? st.resume.get(track) : null; // a board tune goes on, a show starts over
      let i = saved ? saved.i % passes.length : 0;
      let pos = saved ? saved.pos : 0;
      let nextAt = ctx.currentTime + 0.06;
      let cur = null;
      let loading = false;
      const startPass = (buf, p) => {
        const L = MUSIC[p.file].sec;
        const t = Math.max(nextAt, ctx.currentTime + 0.01);
        const dur = (L - pos) / rate;
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.playbackRate.value = rate;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(1, t + LOOP_FADE);
        g.gain.setValueAtTime(1, t + dur);
        g.gain.linearRampToValueAtTime(0, t + dur + LOOP_FADE);
        if (p.fx === 'full') src.connect(g);
        else {
          const f = ctx.createBiquadFilter();
          f.type = p.fx === 'thin' ? 'highpass' : 'lowpass';
          f.frequency.value = p.fx === 'thin' ? 380 : 950;
          src.connect(f).connect(g);
        }
        g.connect(out);
        src.start(t, LOOP_OFFSET + pos, dur * rate + LOOP_FADE * rate + 0.02);
        srcs.add(src);
        src.onended = () => {
          srcs.delete(src);
          g.disconnect?.();
        };
        cur = { i, t, pos, L };
        nextAt = t + dur;
        pos = 0;
        i = (i + 1) % passes.length;
      };
      const pump = () => {
        if (dead || loading || !passes.length || nextAt > ctx.currentTime + 1.6) return;
        const p = passes[i];
        loading = true;
        musicBuffer(p.file).then((m) => {
          loading = false;
          if (dead) return;
          if (m?.buf && isOwnLoop(p.file, m.buf.duration)) startPass(m.buf, p);
          else {
            passes = passes.filter((x) => x.file !== p.file); // unusable file
            if (passes.length) i %= passes.length;
            else {
              deck.stop(0.1);
              if (st.deck === deck) st.deck = pad(track);
            }
          }
        });
      };
      pump();
      timer = setInterval(pump, 300);
      deck.save = () => {
        if (!cur) return;
        const p = cur.pos + Math.max(0, ctx.currentTime - cur.t) * rate;
        st.resume.set(track, p < cur.L ? { i: cur.i, pos: p } : { i: (cur.i + 1) % passes.length, pos: 0 });
      };
    }
    deck.stop = (f = FADE_SEC) => {
      if (dead) return;
      deck.save?.();
      dead = true;
      clearInterval(timer);
      ramp(out.gain, 0, f);
      const t = ctx.currentTime + f * 1.6;
      for (const s of srcs) {
        try {
          s.stop(t);
        } catch {
          /* already over */
        }
      }
      setTimeout(() => {
        stopEl?.();
        out.disconnect?.();
      }, f * 1700 + 100);
    };
    old?.stop(fade);
    st.deck = deck;
    notify();
  }

  /** Base scene, then the temporary ones. */
  const scenes = () => [st.scene ?? (st.era ? 'board' : null), st.overlay, ...st.stack.map((x) => x.name)].filter(Boolean);
  function applyScene(fade = FADE_SEC) {
    if (!st.ctx) return;
    const m = sceneMusic(scenes(), st.era);
    ramp(st.bus.scene.gain, m.level, fade * 0.6);
    ramp(st.bus.lp.frequency, Math.min(m.lp, st.ctx.sampleRate / 2), fade * 0.6);
  }
  function stopMusic(fade = 0.5) {
    st.musicToken++;
    st.deck?.stop(fade);
    st.deck = null;
    st.pending = null;
  }
  /** Brings the music in line with the scene / era / switches. */
  function startMusic(fade = FADE_SEC) {
    if (!st.ctx || st.ctx.state === 'closed') return;
    applyScene(fade);
    const track = st.muted || !st.bgmOn ? null : sceneMusic(scenes(), st.era).track;
    if (!track) {
      if (st.deck || st.pending) stopMusic(fade * 0.7);
      return;
    }
    if (!st.ready && fetchImpl) return; // loadFiles starts it
    const key = `${track}|${st.world ?? ''}|${st.hurry}`;
    if (st.pending === key) return;
    st.pending = key;
    playTrack(track, fade);
  }

  // ---------- clicks ----------
  const bound = new WeakMap();
  function bindUi(root = globalThis.document, { hover = true } = {}) {
    if (!root?.addEventListener) return () => {};
    if (bound.has(root)) return bound.get(root);
    let over = null;
    const onClick = (ev) => {
      const el = uiTarget(ev.target);
      const name = uiSoundFor(el); // now: the handlers may remove or relabel the button
      if (!name) return;
      const t = now();
      setTimeout(() => {
        if (st.lastStart < t) play(name); // the handler already made a sound of its own → no click on top
      }, 0);
    };
    const onOver = (ev) => {
      if (ev.pointerType && ev.pointerType !== 'mouse') return;
      const el = uiTarget(ev.target);
      if (el === over) return;
      over = el;
      if (el && uiSoundFor(el)) play('ui_hover');
    };
    const onFocus = (ev) => {
      const el = uiTarget(ev.target);
      if (el && el !== over && el.matches?.(':focus-visible') && uiSoundFor(el)) play('ui_hover');
    };
    root.addEventListener('click', onClick, true);
    if (hover) {
      root.addEventListener('pointerover', onOver, { capture: true, passive: true });
      root.addEventListener('focusin', onFocus, true);
    }
    const off = () => {
      root.removeEventListener('click', onClick, true);
      root.removeEventListener('pointerover', onOver, { capture: true });
      root.removeEventListener('focusin', onFocus, true);
      bound.delete(root);
    };
    bound.set(root, off);
    return off;
  }

  const api = {
    install(target = globalThis) {
      if (st.installed || !target?.addEventListener) return;
      st.installed = true;
      const h = () => unlock();
      for (const ev of ['pointerdown', 'touchstart', 'touchend', 'keydown', 'click']) target.addEventListener(ev, h, { capture: true, passive: true });
    },
    unlock,
    play,
    /** Click sound: select | confirm | cancel | open | close | toggle | error | next | hover. */
    ui: (kind = 'select') => play(UI_SOUNDS[kind] ?? UI_SOUNDS.select),
    bindUi,

    // roulette, piece, tiles, money
    tick,
    rouletteTicks,
    stopRoulette,
    /** Step `i` (0-based) of a move: a hop that climbs a major scale; `car: true` adds the engine on the first step. */
    hop(i = 0, { total = null, car = false, pan = 0 } = {}) {
      if (car && i === 0) play('engine', { pan });
      const last = total !== null && i >= total - 1;
      return play('hop', { rate: hopRate(i), gain: last ? 1.15 : car ? 0.7 : 0.9, pan });
    },
    /** Landing on a tile type (board.json id); tone 'bad' = an event with a bad outcome. */
    land: (tileType, { tone: tn = null, pan = 0 } = {}) => play(landSound(tileType, tn), { pan }),
    /** Money up / down (만원): a coin shower that grows with the amount. */
    money(delta, { pan = 0 } = {}) {
      const key = delta > 0 ? 'money+' : 'money-';
      if (now() - (st.lastPlay.get(key) ?? -1e9) < 140) return false; // several people paid in one batch
      if (!delta || st.muted || !running()) return false;
      st.lastPlay.set(key, now());
      return playPlan(moneyPlan(delta), { pan });
    },
    /** Drum roll that swells for `ms` (≤ 3900) and ends in `hit` ('reveal'; null = none) → {stop()}. */
    drumroll(ms = 2000, { hit = 'reveal' } = {}) {
      if (st.muted || !running()) return NOTHING;
      const sec = Math.min(3.9, Math.max(0.3, ms / 1000));
      const e = sfxBuffer('drumroll');
      const t = st.ctx.currentTime + 0.02;
      let voice = null;
      if (e?.buf) {
        voice = startBuffer('drumroll', SFX.drumroll, e, { at: t, offset: 3.9 - sec });
        duck(sec);
      } else for (let k = 0; k < sec; k += 0.08) noise(t + k, 0.07, { f0: 260, f1: 200, peak: 0.05 + (0.15 * k) / sec });
      st.lastStart = now();
      const timer = hit ? setTimeout(() => play(hit, { force: true }), sec * 1000) : null;
      return {
        stop() {
          clearTimeout(timer);
          voice?.stop(0.08);
        },
      };
    },
    /** Countdown: 3, 2, 1 … rising wood blocks, 0 = go. */
    count: (n) => (n > 0 ? play('count', { rate: n <= 3 ? 1.24 - 0.08 * n : 0.94, force: true }) : play('count_go')),

    // engine events
    /** Engine event → effect via the tones.json sfx map. */
    playEvent(e) {
      const name = soundForEvent(e, st.sfxMap);
      if (!name) return false;
      if (name === 'tick') return rouletteTicks(1800);
      if (e.type === 'moneyChanged' && ['coin', 'money_down'].includes(name)) return api.money(e.delta);
      return play(name);
    },
    /** The name playEvent would play (cut-ins: `sfx: audio.soundFor(event)`). */
    soundFor: (e) => soundForEvent(e, st.sfxMap),
    setSfxMap(map) {
      st.sfxMap = map ?? {};
    },

    // music
    /** Base scene (audioBank.js SCENES). */
    setScene(name, { fade = FADE_SEC } = {}) {
      if (!SCENES[name]) return;
      const over = SCENES[name].overlay ? name : null;
      if (over ? st.overlay === name : st.scene === name && !st.overlay) return;
      st.overlay = over;
      if (!over) st.scene = name;
      startMusic(fade);
      notify();
    },
    /** Temporary scene on top of the base one → call the result to leave it (any order, idempotent). */
    enterScene(name, { fade = 0.6 } = {}) {
      if (!SCENES[name]) return () => {};
      const item = { name };
      st.stack.push(item);
      startMusic(fade);
      return () => {
        const i = st.stack.indexOf(item);
        if (i < 0) return;
        st.stack.splice(i, 1);
        startMusic(fade);
      };
    },
    /** The era whose music the 'board' scene plays. From the title / lobby this also moves to the board. */
    setEra(era, { world } = {}) {
      const leave = !!era && ['title', 'lobby', null].includes(st.scene);
      const w = world === undefined ? st.world : world;
      if (era === st.era && w === st.world && !leave) return;
      st.era = era;
      st.world = w;
      if (leave) st.scene = 'board';
      startMusic();
    },
    setWorld(world) {
      if (world === st.world) return;
      st.world = world;
      startMusic();
    },
    /** A little faster on the last turn of an era / race. */
    setHurry(on) {
      if (!!on === st.hurry) return;
      st.hurry = !!on;
      startMusic(0.25);
    },
    /** Fetch + decode ahead: a set ('core' | 'board'), a name, or a list of names. */
    preload(what = 'core') {
      if (!st.ctx || !st.ready) return Promise.resolve();
      const names = Array.isArray(what) ? what : SFX[what] ? [what] : SFX_NAMES.filter((n) => SFX[n].set === what);
      return Promise.all(names.filter((n) => SFX[n]).flatMap((n) => stemsOf(n, SFX[n])).map((s) => sfxBuffer(s)?.promise));
    },

    // switches
    setMuted(v) {
      st.muted = !!v;
      storageSet(KEYS.muted, st.muted ? '1' : '0');
      if (st.muted) {
        stopRoulette();
        startMusic(0.2);
      } else unlock();
      if (st.ctx) ramp(st.bus.master.gain, st.muted ? 0 : st.volume, 0.15);
      notify();
    },
    toggleMuted() {
      api.setMuted(!st.muted);
    },
    setBgm(v) {
      st.bgmOn = !!v;
      storageSet(KEYS.bgm, st.bgmOn ? '1' : '0');
      if (st.bgmOn) unlock();
      else startMusic(0.5);
      notify();
    },
    setVolume(v) {
      st.volume = Math.min(1, Math.max(0, Number(v) || 0));
      storageSet(KEYS.volume, st.volume);
      if (st.ctx && !st.muted) ramp(st.bus.master.gain, st.volume, 0.1);
      notify();
    },
    onChange(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    get state() {
      return {
        muted: st.muted,
        bgm: st.bgmOn,
        volume: st.volume,
        unlocked: running(),
        bgmPlaying: !!st.deck,
        bgmSource: st.deck?.source ?? null,
        track: st.deck?.track ?? null,
        scene: scenes().at(-1) ?? null,
        era: st.era,
        world: st.world,
        hurry: st.hurry,
        voices: st.count,
      };
    },
    stopAll() {
      stopRoulette();
      for (const set of st.voices.values()) set.forEach((v) => v.stop(0.05));
      stopMusic();
    },
  };
  return api;
}

/** App-wide instance. */
export const audio = createAudio();
