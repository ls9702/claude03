#!/usr/bin/env node
// Dev-time only: renders public/assets/audio/{sfx,bgm}_<name>.mp3 (needs ffmpeg with libmp3lame; the game never runs this).
//
//   node scripts/build-audio.mjs --src <folder with Kenney's packs> [--only name[,name]] [--out dir] [--report file.json]
//
// --src = the folder that holds the unpacked CC0 packs (searched recursively): "Casino Audio", "Foley Sounds", "Impact Sounds",
// "Interface Sounds", "Music Jingles", "Music Loops", "RPG Audio", "UI Audio" and "Starter-Kit-Racing". What each file is made of:
// scripts/audio/recipes.mjs. Sounds: mono, peak −2 dBFS, no silence at the head. Music: stereo, −16 LUFS, wrapped by LOOP_PAD
// on both sides so that any window of exactly one loop length repeats without a seam (public/js/audioBank.js plays it that way).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LOOP_PAD, MUSIC } from '../public/js/audioBank.js';
import { db, decode, encodeMp3, gain, limit, lufs, normalize, peak, seconds, trim, wrapLoop } from './audio/dsp.mjs';
import { recipes } from './audio/recipes.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (n, d = null) => (process.argv.includes(`--${n}`) ? process.argv[process.argv.indexOf(`--${n}`) + 1] : d);
const src = arg('src');
const out = path.resolve(arg('out', path.join(ROOT, 'public', 'assets', 'audio')));
const only = arg('only') ? new Set(arg('only').split(',')) : null;
if (!src || !fs.existsSync(src)) {
  console.error('사용법: node scripts/build-audio.mjs --src <Kenney 오디오 팩 폴더> [--only 이름] [--report 파일]');
  process.exit(1);
}

// index every sound file by "<pack folder>/<base name>"
const index = new Map();
(function walk(dir, trail) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory() || (e.isSymbolicLink() && fs.statSync(p).isDirectory())) walk(p, [...trail, e.name]);
    else if (/\.(ogg|wav)$/i.test(e.name)) for (const t of trail) index.set(`${t}/${e.name.replace(/\.\w+$/, '')}`, p);
  }
})(src, []);
const cache = new Map();
const raw = (id) => {
  const p = index.get(id);
  if (!p) throw new Error(`원본이 없습니다: ${id}`);
  if (!cache.has(p)) cache.set(p, decode(p));
  return cache.get(p);
};
const k = (id) => normalize(trim(raw(id)), 0.8);
k.raw = raw;

const { SFX, JINGLES, BGM } = recipes(k);
fs.mkdirSync(out, { recursive: true });
const report = [];
const write = (file, snd, opts) => {
  const p = path.join(out, file);
  encodeMp3(snd, p, opts);
  const row = { file, sec: Number(seconds(snd).toFixed(3)), bytes: fs.statSync(p).size, ...opts.info };
  report.push(row);
  console.log(`${file.padEnd(26)} ${row.sec.toFixed(2).padStart(6)} s ${(row.bytes / 1024).toFixed(1).padStart(7)} KB  ${JSON.stringify(opts.info ?? {})}`);
};
const OWN = new Set(['baby', 'senior', 'ending']);
const wanted = (n) => !only || only.has(n);

for (const [name, make] of Object.entries(SFX)) {
  if (!wanted(name)) continue;
  const s = normalize(trim(make(), { head: 0.05, floor: 0.007 }), db(-2));
  write(`sfx_${name}.mp3`, s, { channels: 1, kbps: 80, info: { loud: lufs(s).m } });
}
for (const [name, make] of Object.entries(JINGLES)) {
  if (!wanted(name)) continue;
  // stings get ≈ 4 dB of soft limiting: they must carry over the music
  const s = normalize(limit(normalize(trim(make(), { head: 0.03, floor: 0.005 }), db(2)), db(-2)), db(-2));
  write(`sfx_${name}.mp3`, s, { channels: 2, kbps: 96, info: { loud: lufs(s).m } });
}
for (const [name, make] of Object.entries(BGM)) {
  if (!wanted(name)) continue;
  const [s0, sec] = make();
  const def = MUSIC[name];
  if (!def || Math.abs(def.sec - sec) > 0.0005) throw new Error(`audioBank.js MUSIC.${name}.sec = ${def?.sec}, but the loop is ${sec.toFixed(6)} s`);
  let s = gain(s0, db(-16 - lufs(s0).i));
  for (let i = 0; i < 3 && peak(s) > db(-1.2); i++) {
    s = limit(s, db(-1.5));
    s = gain(s, db(-16 - lufs(s).i));
  }
  // our own tunes have no cymbals to speak of: 80 kbps is plenty
  write(`bgm_${name}.mp3`, wrapLoop(s, LOOP_PAD), { channels: 2, kbps: OWN.has(name) ? 80 : 96, info: { lufs: lufs(s).i, peak: Number((20 * Math.log10(peak(s))).toFixed(1)) } });
}
const total = report.reduce((n, r) => n + r.bytes, 0);
console.log(`\n${report.length}개 파일, ${(total / 1048576).toFixed(2)} MB → ${out}`);
if (arg('report')) fs.writeFileSync(arg('report'), JSON.stringify(report, null, 1));
