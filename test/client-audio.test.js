// Sound: bank ↔ files ↔ tones.json, event coverage, pure sound designs, and the player over a fake AudioContext.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SFX_NAMES, createAudio, uiSoundFor, uiTarget } from '../public/js/audio.js';
import {
  ERAS, LOOP_PAD, MUSIC, SCENES, SFX, SILENT_EVENTS, TRACKS, UI_SOUNDS, eventKey, hopRate, isOwnLoop, landSound, moneyPlan, pegTimes, pegVoice, pickFile, sceneMusic, soundForEvent, trackPlan,
} from '../public/js/audioBank.js';
import { loadData } from '../server/data/index.js';
import { EVENT_TYPES } from '../server/game/presentation.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIR = path.join(ROOT, 'public', 'assets', 'audio');
const FILES = fs.readdirSync(DIR).filter((f) => /\.mp3$/.test(f));
const map = loadData('tones').sfx;
const SYNTH_ONLY = ['bark', 'babble'];

/** Seconds of a CBR/VBR MPEG-1 layer III file (frame count × 1152 / 44100), without the encoder delay frame. */
function mp3Seconds(file) {
  const b = fs.readFileSync(file);
  const RATES = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
  let i = b.toString('latin1', 0, 3) === 'ID3' ? 10 + ((b[6] << 21) | (b[7] << 14) | (b[8] << 7) | b[9]) : 0;
  let frames = 0;
  while (i + 4 <= b.length && b[i] === 0xff && (b[i + 1] & 0xe0) === 0xe0) {
    const size = Math.floor((144000 * RATES[b[i + 2] >> 4]) / 44100) + ((b[i + 2] >> 1) & 1);
    if (size < 24) break;
    frames++;
    i += size;
  }
  return ((frames - 1) * 1152) / 44100;
}

/** A track of another length = the user put their own music there (docs/sound-prompts.md): not checked. */
const isUserTrack = (f) => {
  const m = MUSIC[/^bgm_(.+)\.mp3$/.exec(f)?.[1]];
  return !!m && Math.abs(mp3Seconds(path.join(DIR, f)) - m.sec - 2 * LOOP_PAD) > 1;
};

test('every sound of the bank has its file, every file is used, and the whole set stays small', () => {
  const need = new Set(Object.keys(MUSIC).map((m) => `bgm_${m}.mp3`));
  for (const [n, d] of Object.entries(SFX)) if (!SYNTH_ONLY.includes(n)) for (const f of d.files ?? [n]) need.add(`sfx_${f}.mp3`);
  const ours = FILES.filter((f) => need.has(f) && !isUserTrack(f));
  assert.deepEqual([...need].filter((f) => !FILES.includes(f)), []);
  assert.deepEqual(FILES.filter((f) => !need.has(f) && !/^sfx_(bark|babble)/.test(f)), []);
  for (const f of ours) assert.match(f, /^(bgm|sfx)_[a-z0-9_-]+\.mp3$/, 'listed by GET /api/audio');
  assert.ok(ours.reduce((n, f) => n + fs.statSync(path.join(DIR, f)).size, 0) <= 5 * 1024 * 1024);
});

test('bank entries: levels, buses, a synthesized fallback; old names stay valid', () => {
  const VOICES = ['tick', 'coin', 'thud', 'fanfare', 'heart', 'whoosh', 'pop', 'tears', 'babble', 'bark'];
  for (const n of VOICES) assert.ok(SFX_NAMES.includes(n), n);
  for (const [n, d] of Object.entries(SFX)) {
    assert.ok(d.gain > 0 && d.gain <= 1, n);
    assert.ok(VOICES.includes(d.syn), `${n}: fallback ${d.syn}`);
    assert.ok([undefined, 'ui', 'jingle'].includes(d.bus), n);
    if (d.bus === 'jingle') assert.ok(d.prio > 0, n);
  }
  for (const n of Object.values(UI_SOUNDS)) assert.ok(SFX[n], n);
});

test('loops: wrapped files have the exact length the player expects', () => {
  for (const [name, { sec }] of Object.entries(MUSIC)) {
    assert.ok(isOwnLoop(name, sec + 2 * LOOP_PAD));
    if (isUserTrack(`bgm_${name}.mp3`)) continue;
    const d = mp3Seconds(path.join(DIR, `bgm_${name}.mp3`));
    assert.ok(Math.abs(d - (sec + 2 * LOOP_PAD)) < 0.07, `${name}: ${d} vs ${sec}`);
  }
  assert.equal(isOwnLoop('title', 94), false, 'a user track of another length is looped whole');
});

test('scenes and tracks: every era, both worlds, known files', () => {
  assert.deepEqual(ERAS, loadData('eras').eras.map((e) => e.id));
  for (const t of [...ERAS, ...Object.values(SCENES).map((s) => s.bgm)].filter((x) => x && x !== 'era')) {
    for (const w of [null, 'real', 'chiikawa']) {
      const p = trackPlan(t, w);
      assert.ok(p && p.passes.length, t);
      for (const x of p.passes) assert.ok(MUSIC[x.file] && ['full', 'soft', 'thin'].includes(x.fx), `${t}: ${x.file}~${x.fx}`);
    }
  }
  assert.notDeepEqual(trackPlan('young', 'chiikawa').passes[0], trackPlan('young', 'real').passes[0]);
  assert.equal(trackPlan('nope'), null);
  assert.equal(sceneMusic('board', 'high').track, 'high');
  assert.equal(sceneMusic(['lobby', 'cutin'], 'high').track, 'title', 'an overlay keeps the track under it');
  assert.ok(sceneMusic(['board', 'cutin'], 'high').lp < 5000);
  assert.equal(sceneMusic(['board', 'holiday', 'prompt'], 'high').track, 'holiday');
  assert.equal(sceneMusic([], null).track, null);
  assert.ok(TRACKS.minigame);
});

test('every engine event has a sound or is silent on purpose', () => {
  const tileTypes = Object.keys(loadData('board').tileTypes);
  const extra = { moneyChanged: { delta: 5 }, statChanged: { delta: 1 }, betResolved: { results: [{ won: true }] } };
  for (const type of EVENT_TYPES) {
    const name = soundForEvent({ type, ...extra[type] }, map);
    if (SILENT_EVENTS.includes(type)) assert.equal(name, null, type);
    else assert.ok(SFX[name], `${type} → ${name}`);
  }
  for (const v of Object.values(map)) assert.ok(SFX[v], v);
  for (const t of tileTypes) assert.ok(SFX[landSound(t)], t);
  assert.equal(soundForEvent({ type: 'landed', tileType: 'salary' }, map), 'land_payday');
  assert.equal(soundForEvent({ type: 'landed', tileType: 'event', tone: 'bad' }, map), 'land_bad');
  assert.equal(soundForEvent(null, map), null);
});

test('outcomes pick their own jingle', () => {
  const s = (type, e) => soundForEvent({ type, ...e }, map);
  assert.equal(s('promptResolved', { kind: 'exam', result: 'elite' }), 'pass');
  assert.equal(s('promptResolved', { kind: 'exam', result: 'fail' }), 'fail');
  assert.equal(s('promptResolved', { kind: 'club' }), 'pop');
  assert.equal(s('finished', { place: 1 }), 'goal');
  assert.equal(s('finished', { retired: 'bust' }), 'bust');
  assert.equal(s('jobChanged', { reason: 'hire' }), 'hired');
  assert.equal(s('jobChanged', { reason: 'hidden' }), 'hidden');
  assert.equal(s('rankUp'), 'rankup');
  assert.equal(s('cardUsed', { targetId: 'c2', cardKind: 'sabotage' }), 'sabotage');
  assert.equal(s('cardUsed', { cardKind: 'instant' }), 'card_play');
  assert.equal(s('cardLost', { reason: 'used' }), null);
  assert.equal(s('proposed', { success: true }), 'heart');
  assert.equal(s('proposed', { success: false }), 'tears');
  assert.equal(s('married'), 'wedding');
  assert.equal(s('childBorn'), 'adopt');
  assert.equal(s('islandResult', { result: 'jackpot' }), 'jackpot');
  assert.equal(s('islandResult', { result: 'bust' }), 'bust');
  assert.equal(s('submapResult', { result: 'wishOk' }), 'bell');
  assert.equal(s('submapResult', { result: 'horseLose' }), 'lose');
  assert.equal(s('huntResult', { success: false }), 'clash');
  assert.equal(s('weedResult', { action: 'exam', success: true }), 'pass');
  assert.equal(s('contestResult', { place: 1 }), 'rankup');
  assert.equal(s('houseValueChanged', { mult: 0.8 }), 'lose');
  assert.equal(s('moneyChanged', { delta: 0 }), null);
  assert.ok(Object.keys(map).includes(eventKey({ type: 'auctionResult', mult: 3 })));
});

test('wheel, steps, coins', () => {
  const pegs = pegTimes({ ms: 2400, turns: 4.5, pegs: 10 });
  assert.equal(pegs.length, 45);
  assert.ok(pegs.at(-1).t < 2.4);
  for (let i = 2; i < pegs.length; i++) assert.ok(pegs[i].t - pegs[i - 1].t >= pegs[i - 1].t - pegs[i - 2].t - 0.004, 'slows down');
  assert.ok(pegs[0].speed > 0.9 && pegs.at(-1).speed < 0.2);
  assert.ok(pegVoice(1).gain < pegVoice(0.1).gain && pegVoice(1).rate > pegVoice(0.1).rate);
  assert.equal(pegVoice(0).name, 'peg_last');
  for (let i = 1; i < 10; i++) assert.ok(hopRate(i) > hopRate(i - 1));
  assert.ok(hopRate(99) < 3 && hopRate(-1) === hopRate(0));
  assert.deepEqual(moneyPlan(0), []);
  assert.equal(moneyPlan(5).length, 1);
  assert.ok(moneyPlan(50).length > moneyPlan(10).length);
  assert.ok(moneyPlan(500).some((p) => p.name === 'coins') && moneyPlan(500).length <= 14);
  assert.equal(moneyPlan(-50)[0].name, 'money_down');
});

test("the user's file of the same name wins", () => {
  assert.equal(pickFile(['sfx_coin.mp3', 'sfx_coin.ogg', 'sfx_coins.mp3'], 'sfx', 'coin'), 'sfx_coin.ogg');
  assert.equal(pickFile(['sfx_coins.mp3'], 'sfx', 'coin'), null);
  assert.equal(pickFile(null, 'bgm', 'x'), null);
});

// ---------- the player over a fake AudioContext ----------
function fakeAudio({ files = FILES, seconds = () => 1, bytes = 1000 } = {}) {
  const log = { started: [], fetched: [], osc: 0 };
  class Param {
    constructor(v = 0) { this.value = v; }
    setValueAtTime(v) { this.value = v; }
    linearRampToValueAtTime(v) { this.value = v; }
    exponentialRampToValueAtTime(v) { this.value = v; }
    setTargetAtTime(v) { this.value = v; }
    cancelScheduledValues() {}
  }
  const node = (o = {}) => ({ connect(n) { return n; }, disconnect() {}, ...o });
  class Ctx {
    constructor() { Object.assign(this, { state: 'suspended', sampleRate: 8000, currentTime: 0, destination: node() }); log.ctx = this; }
    resume() { this.state = 'running'; return Promise.resolve(); }
    suspend() { this.state = 'suspended'; return Promise.resolve(); }
    createGain() { return node({ gain: new Param(1) }); }
    createBiquadFilter() { return node({ frequency: new Param(), Q: new Param() }); }
    createDynamicsCompressor() { return node({ threshold: new Param(), knee: new Param(), ratio: new Param(), attack: new Param(), release: new Param() }); }
    createOscillator() { return node({ frequency: new Param(), detune: new Param(), start() { log.osc++; }, stop() {} }); }
    createBuffer(c, len, sr) { return { duration: len / sr, sampleRate: sr, getChannelData: () => new Float32Array(len) }; }
    createBufferSource() {
      return node({ playbackRate: new Param(1), start(at, offset) { log.started.push({ url: this.buffer.url, rate: this.playbackRate.value, at, offset, loop: !!this.loop }); }, stop() {} });
    }
    decodeAudioData(b) { return Promise.resolve({ url: b.url, duration: seconds(b.url), sampleRate: 100, getChannelData: () => new Float32Array(100).fill(0.5) }); }
  }
  let t = 1000;
  const fetchImpl = async (u) => {
    if (u === '/api/audio') return { ok: true, json: async () => ({ files }) };
    log.fetched.push(u);
    return { ok: true, headers: { get: () => String(bytes) }, arrayBuffer: async () => ({ url: u }) };
  };
  const audio = createAudio({ fetchImpl, AudioContextImpl: Ctx, now: () => t });
  return {
    audio,
    log,
    advance(ms) {
      t += ms;
      log.ctx.currentTime += ms / 1000;
    },
    async flush() {
      for (let i = 0; i < 3; i++) await new Promise((r) => setTimeout(r, 8)); // timers + promise chains, no real loading
      await audio.preload('core');
      await audio.preload('board');
      await new Promise((r) => setTimeout(r, 8));
    },
  };
}
const loopSec = (u) => { const m = MUSIC[/bgm_([a-z_]+)\./.exec(u)?.[1]]; return m ? m.sec + 2 * LOOP_PAD : 1; };
const names = (log) => log.started.map((s) => s.url?.replace(/^.*\/|\.mp3$/g, ''));

test('player: nothing before a gesture, lazy files, de-dupe, mute, jingle priority', async (t) => {
  const { audio, log, advance, flush } = fakeAudio({ seconds: loopSec });
  t.after(() => audio.stopAll());
  assert.equal(audio.play('coin'), false);
  assert.equal(log.ctx, undefined);
  audio.unlock();
  await flush();
  assert.equal(audio.state.unlocked, true);
  assert.ok(log.fetched.length > 10 && log.fetched.length < FILES.length, 'only the preload groups');
  assert.ok(!log.fetched.some((u) => u.includes('bgm_') || u.includes('victory')));
  assert.equal(audio.play('coin'), true);
  assert.equal(audio.play('coin'), false, 'burst');
  advance(100);
  assert.equal(audio.play('coin', { rate: 1.5 }), true);
  assert.equal(audio.play('unknown'), false);
  assert.equal(audio.play(null), false);
  log.started.length = 0;
  assert.equal(audio.play('hired'), true);
  advance(200);
  assert.equal(audio.play('fanfare'), false, 'a smaller sting never talks over a bigger one');
  assert.equal(audio.play('hired'), false, 'board + cut-in announce the same thing once');
  assert.deepEqual(names(log), ['sfx_hired']);
  audio.preload('goal');
  await flush();
  assert.equal(audio.play('goal'), true, 'a bigger one takes over');
  audio.setMuted(true);
  assert.equal(audio.play('pop'), false);
  audio.setMuted(false);
  const before = log.osc;
  assert.equal(audio.play('bark', { mc: 'hoya' }), true);
  assert.ok(log.osc > before, 'the MCs bark through the synthesizer');
});

test('player: playEvent, money, hop, tick over the scheduled wheel', async (t) => {
  const { audio, log, advance, flush } = fakeAudio({ seconds: loopSec });
  t.after(() => audio.stopAll());
  audio.setSfxMap(map);
  audio.unlock();
  await flush();
  audio.playEvent({ type: 'moneyChanged', delta: 40 });
  assert.equal(names(log).filter((n) => n === 'sfx_coin').length, moneyPlan(40).filter((p) => p.name === 'coin').length);
  advance(1000);
  log.started.length = 0;
  audio.playEvent({ type: 'spun', value: 7 });
  assert.ok(names(log).filter((n) => n.startsWith('sfx_peg')).length > 15);
  assert.equal(names(log).at(-1), 'sfx_ding');
  advance(1000);
  assert.equal(audio.tick(0.8), true, 'the wheel itself takes over');
  log.started.length = 0;
  audio.rouletteTicks(2000);
  assert.equal(log.started.length, 0, 'no second click track over a live wheel');
  advance(1000);
  audio.hop(0, { total: 3 });
  advance(200);
  audio.hop(1, { total: 3 });
  assert.ok(log.started[1].rate > log.started[0].rate);
  assert.equal(audio.soundFor({ type: 'rankUp' }), 'rankup');
  assert.equal(audio.playEvent({ type: 'log' }), false);
});

test('music: scenes, eras, overlays, toggles, own loops vs user tracks', async (t) => {
  const { audio, log, advance, flush } = fakeAudio({ seconds: loopSec });
  t.after(() => audio.stopAll());
  audio.setScene('title');
  audio.unlock();
  await flush();
  assert.equal(audio.state.track, 'title');
  assert.ok(log.started.some((s) => s.url.endsWith('bgm_title.mp3') && !s.loop && Math.abs(s.offset - LOOP_PAD) < 0.05));
  audio.setEra('baby', { world: 'chiikawa' });
  await flush();
  assert.deepEqual([audio.state.scene, audio.state.track], ['board', 'baby'], 'setEra leaves the title');
  advance(5000);
  audio.setHurry(true);
  await flush();
  const last = log.started.at(-1);
  assert.ok(last.url.endsWith('bgm_baby.mp3') && last.rate > 1.05 && last.offset > 5, 'hurry: the same tune goes on, faster');
  audio.setHurry(false);
  audio.setScene('nope');
  assert.equal(audio.state.scene, 'board', 'unknown scene names are ignored');
  const leave = audio.enterScene('cutin');
  await flush();
  assert.deepEqual([audio.state.scene, audio.state.track], ['cutin', 'baby']);
  leave();
  leave();
  assert.equal(audio.state.scene, 'board');
  audio.setScene('result');
  audio.setEra('senior');
  await flush();
  assert.equal(audio.state.track, 'result', 'an era change does not interrupt the show');
  audio.setBgm(false);
  assert.equal(audio.state.bgmPlaying, false);
  audio.setBgm(true);
  await flush();
  assert.equal(audio.state.bgmPlaying, true);
  audio.setScene('none');
  assert.equal(audio.state.bgmPlaying, false);
});

test("music: a user's own track loops whole; without any file the generated pad plays", async (t) => {
  const user = fakeAudio({ files: ['bgm_high.mp3', 'bgm_young_b.mp3'], seconds: () => 90 });
  t.after(() => user.audio.stopAll());
  user.audio.setEra('high');
  user.audio.unlock();
  await user.flush();
  assert.deepEqual(user.log.started.map((s) => [s.url, s.loop]), [['/assets/audio/bgm_high.mp3', true]]);
  const none = fakeAudio({ files: [] });
  t.after(() => none.audio.stopAll());
  none.audio.setEra('elem');
  none.audio.unlock();
  await none.flush();
  assert.equal(none.audio.state.bgmSource, 'pad');
  assert.equal(none.log.fetched.length, 0, 'no 404 probes');
  assert.equal(none.audio.play('coin'), true, 'synthesized');
});

test('click sounds: data-sfx wins, else role / class / label', () => {
  const el = ({ sfx, tagName = 'BUTTON', text = '', cls = '', disabled = false, ...attrs }) => ({
    tagName, disabled, className: cls, id: '', textContent: text,
    getAttribute: (n) => attrs[n] ?? null,
    closest: (q) => (q === '[data-sfx]' ? (sfx ? { dataset: { sfx } } : null) : q ? 'self' : null),
  });
  assert.equal(uiSoundFor(el({ sfx: 'off', text: '확인' })), null);
  assert.equal(uiSoundFor(el({ sfx: 'confirm' })), 'ui_confirm');
  assert.equal(uiSoundFor(el({ sfx: 'coin' })), 'coin');
  assert.equal(uiSoundFor(el({ disabled: true })), null);
  assert.equal(uiSoundFor(el({ text: '✕' })), 'ui_close');
  assert.equal(uiSoundFor(el({ text: '🚪 나가기' })), 'ui_cancel');
  assert.equal(uiSoundFor(el({ text: '게임 시작' })), 'ui_confirm');
  assert.equal(uiSoundFor(el({ cls: 'btn primary', text: '좋아' })), 'ui_confirm');
  assert.equal(uiSoundFor(el({ 'aria-pressed': 'false', text: '🎵' })), 'ui_toggle');
  assert.equal(uiSoundFor(el({ 'aria-expanded': 'false', text: '뉴스' })), 'ui_open');
  assert.equal(uiSoundFor(el({ text: '산책' })), 'ui_select');
  assert.equal(uiSoundFor(null), null);
  assert.equal(uiTarget(null), null);
});

test('bindUi: one listener per root, quiet when the handler already made a sound, unbinds', async (t) => {
  const { audio, log, advance, flush } = fakeAudio({ seconds: loopSec });
  t.after(() => audio.stopAll());
  audio.unlock();
  await flush();
  const handlers = new Map();
  const root = { addEventListener: (n, f) => handlers.set(n, f), removeEventListener: (n) => handlers.delete(n) };
  const off = audio.bindUi(root);
  assert.equal(audio.bindUi(root), off);
  const button = { tagName: 'BUTTON', className: '', id: '', textContent: '확인', getAttribute: () => null, closest: (q) => (q === '[data-sfx]' ? null : button) };
  log.started.length = 0;
  handlers.get('click')({ target: button });
  await flush();
  assert.deepEqual(names(log), ['sfx_ui_confirm']);
  advance(500);
  log.started.length = 0;
  handlers.get('click')({ target: button });
  audio.play('coin');
  await flush();
  assert.deepEqual(names(log), ['sfx_coin']);
  advance(500);
  log.started.length = 0;
  handlers.get('pointerover')({ target: button, pointerType: 'touch' });
  handlers.get('pointerover')({ target: button, pointerType: 'mouse' });
  handlers.get('pointerover')({ target: button, pointerType: 'mouse' });
  assert.deepEqual(names(log), ['sfx_ui_hover']);
  off();
  assert.equal(handlers.size, 0);
});
