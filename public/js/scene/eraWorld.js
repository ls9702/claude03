// Draws the world of one era (three.js): ground, streets, road strip, town, landmarks, shop signs, water, railway, moving vehicles, sky,
// light and its baked (static) shadow map. board3d.js owns the entries (E) and the camera; this module fills E.group step by step
// (idle-sized steps → chunks.js) and animates what moves.
//
//   const W = createEraWorld({ renderer, scene, warmScene, material: vcMat, meta, labels });
//   W.setBoard(board, world);  steps = W.steps(E, { density, … });  W.show(E);  W.update(dt, t, camera);  W.dispose();
//
// Draw calls per era: strip 2 · ground 1 · flats 1 · town chunks ≤ 12 (frustum-culled) · signs 1 · water 1 · vehicles ≤ 6 · sky 2.
import * as THREE from 'three';
import { Soup, trackGeometry } from './trackMesh.js';
import { AGAIN } from './chunks.js';
import { liteItem, planTownSteps } from './town.js';
import { ROUTE_COLORS } from './layout.js';
import { loadKit, kitInfo, kitReady, kitLow, mergeKit, SEASONS } from './kit.js';
import { createTileAtlas } from '../ui/tileArt.js';
import { tileKey } from '../shared/tiles.js';
import { FONT_DISPLAY } from '../shared/theme.js';
import { prng } from './math.js';

/** Sky / light per era: horizon = fog colour (the ground fades into it), zenith, sun colour + strength, sky light. */
export const ERA_SKY = {
  baby: { zenith: '#4fb8f5', horizon: '#dff4ff', sun: '#fff0d8', sunK: 2.35, sky: '#eaf6ff', skyK: 1.55, bounce: '#dbe6b0' },
  elem: { zenith: '#3aa6ee', horizon: '#d6f1ff', sun: '#fff2d6', sunK: 2.4, sky: '#eaf6ff', skyK: 1.5, bounce: '#d5e4ac' },
  middle: { zenith: '#1f97ea', horizon: '#cdf1fb', sun: '#fff1cf', sunK: 2.55, sky: '#e6f7ff', skyK: 1.45, bounce: '#d8e2b4' },
  high: { zenith: '#5aa9e2', horizon: '#ffe9cf', sun: '#ffe2b4', sunK: 2.45, sky: '#fff3e6', skyK: 1.45, bounce: '#e2d3a4' },
  young: { zenith: '#3ba5f0', horizon: '#d9f0ff', sun: '#fff3dc', sunK: 2.4, sky: '#ecf6ff', skyK: 1.5, bounce: '#d6dfc0' },
  // the evening of life: a night town with lit windows (the light itself stays: track, pieces and pins are as bright as by day)
  middle_age: { zenith: '#101a52', horizon: '#33509e', sun: '#f2f1ff', sunK: 2.4, sky: '#eef1ff', skyK: 1.5, bounce: '#d3d3e2', night: { town: '#7484c4', ground: '#5f80a8', water: '#2f63a8', clouds: '#5a6cb4' } },
  senior: { zenith: '#7fbfe8', horizon: '#f0f8ff', sun: '#fff4e4', sunK: 1.95, sky: '#e8f2ff', skyK: 1.45, bounce: '#dfe8f2' },
};
/** Lit things of a night town: window panes and lamp heads, some houses are asleep (`it.lights` 0..2: dark, warm, bright). */
const LIGHTS = [null, [1.25, 0.62, 0.1], [2.1, 1.35, 0.16]];
export const isPane = ({ hex, slot }) => {
  if (slot) return slot === 'glass';
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return b > 0xc8 && g > 0x9c && r < 0xa2; // sky-blue parts of the shop / flat models without a glass slot
};
export const isLamp = ({ hex, slot }) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return !slot && r > 0xe6 && g > 0xd0 && b > 0x5f && b < 0xb8;
};
export const nightLights = (it) => (/^(car|bus|train|boat|ship)/.test(it.id) ? 0 : /^(lamp|sky|tower|office|apart|flat|store)/.test(it.id) ? 2 : [0, 1, 2, 2, 1][Math.abs(Math.round(it.x * 7 + it.z * 13)) % 5]);
const skyOf = (id) => ERA_SKY[id] ?? ERA_SKY.elem;
/** Sun direction (towards the sun): front-left of the usual map view, high → short shadows to the back right. */
export const SUN_DIR = new THREE.Vector3(-0.42, 1, 0.5).normalize();
const CHUNKS = [4, 3]; // spatial pieces of the merged town (x, z)
/** The town planner stops after about this long and goes on in the next idle slice. */
const PLAN_SLICE_MS = 8;
/** Triangle budgets of the merged town per quality (the frame budget minus pieces, wheel and mascots). */
export const TOWN_TRIS = { high: 122_000, low: 46_000, tv: 18_000 };

/** A tile shows only its picture, never an amount (like the original): how much it is comes out when a piece lands on it. */
const tilesOf = (era) => [...(era?.tiles ?? []), ...Object.values(era?.routes ?? {}).flatMap((r) => r.tiles ?? [])];

/** Grass: a light, almost white detail texture (the season colour comes from the ground's vertex colours). */
function grassTexture() {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const x = c.getContext('2d');
  x.fillStyle = '#ffffff';
  x.fillRect(0, 0, S, S);
  const r = prng(77);
  const wrap = (px, py, rad, fn) => {
    for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) if (px + ox > -rad && px + ox < S + rad && py + oy > -rad && py + oy < S + rad) fn(px + ox, py + oy);
  };
  for (let i = 0; i < 34; i++) {
    const [px, py, rad] = [r() * S, r() * S, 30 + r() * 60];
    const dark = r() < 0.5;
    wrap(px, py, rad, (a, b) => {
      const g = x.createRadialGradient(a, b, 0, a, b, rad);
      g.addColorStop(0, dark ? 'rgba(60,120,40,0.13)' : 'rgba(255,255,190,0.35)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      x.fillStyle = g;
      x.fillRect(a - rad, b - rad, rad * 2, rad * 2);
    });
  }
  x.lineCap = 'round';
  for (let i = 0; i < 210; i++) {
    const [px, py] = [r() * S, r() * S];
    const h = 5 + r() * 6;
    x.strokeStyle = r() < 0.6 ? 'rgba(40,110,30,0.22)' : 'rgba(255,255,220,0.65)';
    x.lineWidth = 2.2;
    wrap(px, py, 12, (a, b) => {
      x.beginPath();
      for (const d of [-0.45, 0, 0.45]) {
        x.moveTo(a, b);
        x.lineTo(a + d * h, b - h);
      }
      x.stroke();
    });
  }
  return repeat(c, true);
}
/** Water: white wavelets on transparent-ish light (tinted by the material). */
function waterTexture() {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const x = c.getContext('2d');
  x.fillStyle = '#d6f3fb';
  x.fillRect(0, 0, S, S);
  const r = prng(5);
  x.lineCap = 'round';
  for (let i = 0; i < 26; i++) {
    const [px, py, w] = [r() * S, r() * S, 10 + r() * 20];
    x.strokeStyle = r() < 0.5 ? 'rgba(255,255,255,0.95)' : 'rgba(120,205,235,0.8)';
    x.lineWidth = 3.4;
    for (const ox of [-S, 0, S])
      for (const oy of [-S, 0, S]) {
        x.beginPath();
        x.moveTo(px + ox - w, py + oy);
        x.quadraticCurveTo(px + ox - w / 2, py + oy - 7, px + ox, py + oy);
        x.quadraticCurveTo(px + ox + w / 2, py + oy + 7, px + ox + w, py + oy);
        x.stroke();
      }
  }
  return repeat(c);
}
function repeat(canvas, aniso = false) {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  if (aniso) t.anisotropy = 4;
  return t;
}

/** Shop signs: one canvas with every text of the era (coloured board, white Jua letters). */
function signAtlas(signs) {
  const keys = [...new Set(signs.map((s) => `${s.color}|${s.text}`))];
  const [CW, CH] = [256, 80];
  const cols = Math.max(1, Math.min(4, Math.ceil(Math.sqrt(keys.length / 3))));
  const rows = Math.max(1, Math.ceil(keys.length / cols));
  const c = document.createElement('canvas');
  c.width = cols * CW;
  c.height = rows * CH;
  const x = c.getContext('2d');
  const paint = () =>
    keys.forEach((k, i) => {
      const cut = k.indexOf('|');
      const [color, text] = [k.slice(0, cut), k.slice(cut + 1)];
      const [px, py] = [(i % cols) * CW, Math.floor(i / cols) * CH];
      x.fillStyle = color;
      x.fillRect(px, py, CW, CH);
      x.fillStyle = 'rgba(255,255,255,0.16)';
      x.fillRect(px, py, CW, CH * 0.45);
      x.strokeStyle = '#ffffff';
      x.lineWidth = 7;
      x.strokeRect(px + 7, py + 7, CW - 14, CH - 14);
      let size = 52;
      x.textAlign = 'center';
      x.textBaseline = 'middle';
      do x.font = `400 ${size}px ${FONT_DISPLAY}`;
      while (x.measureText(text).width > CW - 44 && (size -= 4) > 18);
      x.fillStyle = '#ffffff';
      x.fillText(text, px + CW / 2, py + CH / 2 + 3);
    });
  paint();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.anisotropy = 4;
  const fonts = globalThis.document?.fonts;
  fonts?.load?.("400 40px 'Jua'", keys.join('')).then(
    () => {
      paint();
      tex.needsUpdate = true;
    },
    () => {},
  );
  return {
    tex,
    cellOf: (s) => {
      const i = keys.indexOf(`${s.color}|${s.text}`);
      const [cx, cy] = [i % cols, Math.floor(i / cols)];
      return [cx / cols, 1 - (cy + 1) / rows, (cx + 1) / cols, 1 - cy / rows];
    },
  };
}
/** Sign boards: a front with the text, a white back + edge so they read as real boards from behind. */
function signGeometry(signs, cellOf) {
  const pos = [];
  const nor = [];
  const uv = [];
  const quad = (p, n, t) => {
    for (const i of [0, 1, 2, 0, 2, 3]) {
      pos.push(...p[i]);
      nor.push(...n);
      uv.push(...t[i]);
    }
  };
  for (const s of signs) {
    const [u0, v0, u1, v1] = cellOf(s);
    const [c, sn] = [Math.cos(s.yaw), Math.sin(s.yaw)];
    const at = (lx, ly, lz) => [s.x + lx * c + lz * sn, s.y + ly, s.z - lx * sn + lz * c];
    const [w, h] = [s.w / 2, s.h / 2];
    const n = [sn, 0, c];
    quad([at(-w, -h, 0), at(w, -h, 0), at(w, h, 0), at(-w, h, 0)], n, [[u0, v0], [u1, v0], [u1, v1], [u0, v1]]);
    if (!s.back) continue;
    // plain corner of the board colour for the back and the rim
    const e = [u0 + (u1 - u0) * 0.012, v0 + (v1 - v0) * 0.03];
    const p = [e, e, e, e];
    const d = -0.1;
    quad([at(w, -h, d), at(-w, -h, d), at(-w, h, d), at(w, h, d)], [-sn, 0, -c], p);
    quad([at(-w, h, 0), at(w, h, 0), at(w, h, d), at(-w, h, d)], [0, 1, 0], p);
    quad([at(w, -h, 0), at(w, -h, d), at(w, h, d), at(w, h, 0)], [c, 0, -sn], p);
    quad([at(-w, -h, d), at(-w, -h, 0), at(-w, h, 0), at(-w, h, d)], [-c, 0, sn], p);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return g;
}

const ASPHALT = '#59627a';
const PAVEMENT = '#e4ded2';
/** Streets, coloured ground, side pads, railway bed → one vertex-colour mesh. */
export function flatsGeometry(plan, layout) {
  const s = new Soup();
  const step = layout.spacing;
  const mix = new THREE.Color();
  const shade = (hex, k) => `#${mix.set(hex).multiplyScalar(k).getHexString()}`;
  const round = (f, k = f.round > 0.6 ? 5 : 2) => {
    if (!f.round) return null;
    const [hw, hd, r] = [f.w / 2, f.d / 2, Math.min(f.round, f.w / 2, f.d / 2)];
    const out = [];
    for (const [sx, sz, a0] of [[-1, -1, 180], [1, -1, 270], [1, 1, 0], [-1, 1, 90]])
      for (let i = 0; i <= k; i++) {
        const a = ((a0 + (i * 90) / k) * Math.PI) / 180;
        out.push([f.x + sx * (hw - r) + Math.cos(a) * r, f.z + sz * (hd - r) + Math.sin(a) * r]);
      }
    return out;
  };
  for (const f of plan.flats) {
    const color = f.tone === undefined ? f.color : shade(f.color, 0.955 + f.tone * 0.06);
    const o = round(f);
    if (o) s.flat(o, f.y, color);
    else s.rect(f.x, f.z, f.w, f.d, f.y, color);
  }
  // streets: pavement cell, asphalt with rounded pavement corners left at crossings, edge lines, dashes, zebras
  const a = step * 0.36; // half width of the asphalt
  const h = step / 2;
  const [Y0, Y1, Y2] = [0.036, 0.044, 0.052]; // pavement, asphalt, markings
  // straight cells are drawn as one piece per run
  const runs = (dir, along, across) => {
    const list = plan.streets.filter((c) => c.dir === dir && !c.zebra).sort((p, q) => p[across] - q[across] || p[along] - q[along]);
    const out = [];
    for (const c of list) {
      const r = out.at(-1);
      if (r && r.across === c[across] && r.to === c[along] - 1) r.to = c[along];
      else out.push({ across: c[across], from: c[along], to: c[along], c });
    }
    return out;
  };
  for (const r of runs('h', 'i', 'k')) {
    const len = (r.to - r.from + 1) * step;
    const x = r.c.x + ((r.to - r.from) * step) / 2;
    s.rect(x, r.c.z, len, step, Y0, PAVEMENT);
    s.rect(x, r.c.z, len, a * 2, Y1, ASPHALT);
    for (const e of [-1, 1]) s.rect(x, r.c.z + e * (a - 0.07), len, 0.05, Y2, '#eef2fa');
    for (let i = r.from; i <= r.to; i++) s.rect(r.c.x + (i - r.from) * step, r.c.z, step * 0.45, 0.06, Y2, '#ffd94a');
  }
  for (const r of runs('v', 'k', 'i')) {
    const len = (r.to - r.from + 1) * step;
    const z = r.c.z + ((r.to - r.from) * step) / 2;
    s.rect(r.c.x, z, step, len, Y0, PAVEMENT);
    s.rect(r.c.x, z, a * 2, len, Y1, ASPHALT);
    for (const e of [-1, 1]) s.rect(r.c.x + e * (a - 0.07), z, 0.05, len, Y2, '#eef2fa');
    for (let k = r.from; k <= r.to; k++) s.rect(r.c.x, r.c.z + (k - r.from) * step, 0.06, step * 0.45, Y2, '#ffd94a');
  }
  // crossings, street ends at the track with a zebra
  for (const c of plan.streets) {
    const z = c.zebra;
    if (c.dir !== 'x' && !z) continue;
    s.rect(c.x, c.z, step, step, Y0, PAVEMENT);
    const [l, r, u, d] = [c.l || z === 'h', c.r || z === 'h', c.u || z === 'v', c.d || z === 'v'];
    if (l || r) s.rect(c.x + ((r ? h : a) - (l ? h : a)) / 2, c.z, (l ? h : a) + (r ? h : a), a * 2, Y1, ASPHALT);
    if (u || d) s.rect(c.x, c.z + ((d ? h : a) - (u ? h : a)) / 2, a * 2, (u ? h : a) + (d ? h : a), l || r ? Y1 + 0.002 : Y1, ASPHALT);
    if (z) for (let n = -2; n <= 2; n++) s.rect(c.x + (z === 'v' ? n * 0.27 : 0), c.z + (z === 'v' ? 0 : n * 0.27), z === 'v' ? 0.14 : 0.8, z === 'v' ? 0.8 : 0.14, Y2, '#ffffff');
  }
  // side pads: white kerb + coloured floor
  for (const p of plan.pads) {
    const top = p.small ? 0.1 : 0.17;
    const outline = (grow, r) => round({ x: p.x, z: p.z, w: p.w + grow * 2, d: p.d + grow * 2, round: r });
    const o = outline(0.05, 0.32);
    s.flat(o, top - 0.012, '#ffffff');
    s.wall(o, 0, top - 0.012, '#eadfca');
    s.flat(outline(-0.09, 0.26), top, p.floor);
  }
  // railway bed: ballast, sleepers, rails
  const R = plan.rail;
  if (R) {
    const len = R.b - R.a;
    const m = (R.a + R.b) / 2;
    const put = (u, v, lu, lv, y0, y1, c, side) => (R.horizontal ? s.box(u, R.line + v, lu, lv, y0, y1, c, side) : s.box(R.line + v, u, lv, lu, y0, y1, c, side));
    put(m, 0, len, 1.9, 0, 0.07, '#b9b0a2', '#a39a8c');
    for (let u = R.a + 0.3; u < R.b; u += 0.62) put(u, 0, 0.24, 1.35, 0.07, 0.11, '#8a5f3d');
    for (const e of [-0.45, 0.45]) put(m, e, len, 0.09, 0.07, 0.17, '#dfe4ea', '#8d95a3');
  }
  return s.geometry();
}

/** Drop things until the triangles fit: far and costly ones first; landmarks of the tiles and the horizon always stay. */
export function fitBudget(items, budget, centre, { lite = null } = {}) {
  const cost = (it) => kitInfo(it.id)?.tris ?? 0;
  let total = items.reduce((n, it) => n + cost(it), 0);
  if (total <= budget) return items;
  const rank = (it) => {
    if (it.tile) return -1e6;
    const d = Math.hypot(it.x - centre.x, it.z - centre.z);
    const big = /^mountain|^hill|^sky|^rail/.test(it.id) ? -60 : 0;
    const plant = /^tree|^bush|^flower|^grass|^crop|^palm/.test(it.id) ? cost(it) / 6 : cost(it) / 12;
    return d + big + plant + (it.far && !big ? 25 : 0);
  };
  if (lite) {
    // distant things first get the low-detail build of the same model; only then is anything left out
    items = items.slice();
    const away = items.map((it, i) => [Math.hypot(it.x - centre.x, it.z - centre.z) + (it.far ? 20 : 0), i]).filter(([, i]) => !items[i].tile && cost(items[i]) > 60).sort((a, b) => b[0] - a[0]);
    for (const [, i] of away) {
      if (total <= budget) return items;
      const small = lite(items[i]);
      if (!small || small === items[i]) continue;
      total -= cost(items[i]) - cost(small);
      items[i] = { ...small, from: items[i] };
    }
    if (total <= budget) return items;
  }
  const order = items.map((it, i) => [rank(it), i]).sort((a, b) => b[0] - a[0]);
  const drop = new Set();
  for (const [r, i] of order) {
    if (total <= budget || r <= -1e6) break;
    drop.add(i);
    total -= cost(items[i]);
  }
  return items.filter((_, i) => !drop.has(i));
}

export function createEraWorld({ renderer, scene, warmScene, material, quality = 'high', reduced = false, onReady = () => {} }) {
  let mode = quality;
  let board = null;
  let world = 'real';
  let atlas = null; // { art, texture, material, keyOf }
  let shown = null;
  let dead = false;
  const own = new Set(); // shared materials (never disposed with an era)
  const grass = grassTexture();
  const water = waterTexture();
  const groundMat = new THREE.MeshLambertMaterial({ vertexColors: true, map: grass });
  const waterMat = new THREE.MeshLambertMaterial({ map: water, color: '#4fd0f3' });
  // night: the town is drawn with darker copies of the same materials, its windows are painted brighter by as much
  const nightMat = material.clone();
  const nightGround = groundMat.clone();
  const glowMat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
  const nightOf = (E) => skyOf(E.eraId).night ?? null;
  const townMat = (E) => (nightOf(E) ? nightMat : material);
  function townKit(E, items) {
    const night = nightOf(E);
    if (!night) return mergeKit(items);
    const dark = new THREE.Color(night.town);
    const up = (rgb) => rgb && [rgb[0] / dark.r, rgb[1] / dark.g, rgb[2] / dark.b];
    const lit = LIGHTS.map(up);
    return mergeKit(items.map((it) => ({ ...it, lights: nightLights(it) })), { glow: (p, it) => (isLamp(p) ? lit[2] : isPane(p) ? lit[it.lights] : null) });
  }
  /** Pools of light under the lamps (one additive mesh). */
  function buildGlow(E) {
    if (!nightOf(E)) return;
    const pos = [];
    const col = [];
    for (const it of E.lamps ?? []) {
      const reach = it.id === 'lamp-street' ? 0.55 : 0;
      const [x, z, r] = [it.x + Math.sin(it.yaw) * reach, it.z + Math.cos(it.yaw) * reach, 1.8];
      for (let n = 0; n < 16; n++) {
        const at = (k) => [x + Math.cos((k / 16) * Math.PI * 2) * r, 0.19, z + Math.sin((k / 16) * Math.PI * 2) * r];
        pos.push(x, 0.19, z, ...at(n + 1), ...at(n));
        col.push(0.42, 0.2, 0.015, 0, 0, 0, 0, 0, 0);
      }
    }
    if (!pos.length) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    mesh(E, g, glowMat, { receive: false, name: 'glow' }).renderOrder = 1;
  }
  const skyMat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false });
  const cloudMat = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false });
  for (const m of [groundMat, waterMat, skyMat, cloudMat, material, nightMat, nightGround, glowMat]) own.add(m);
  const hemi = new THREE.HemisphereLight('#ffffff', '#d5e4ac', 1.5);
  scene.add(hemi);
  const warmHemi = hemi.clone();
  warmScene.add(warmHemi);
  const kit = loadKit().catch(() => false);

  // sky dome (follows the camera) + a ring of clouds
  const dome = new THREE.SphereGeometry(1, 24, 12);
  dome.setAttribute('color', new THREE.BufferAttribute(new Float32Array(dome.attributes.position.count * 3), 3));
  const sky = new THREE.Mesh(dome, skyMat);
  sky.renderOrder = -10;
  sky.frustumCulled = false;
  scene.add(sky);
  const clouds = new THREE.Mesh(cloudGeometry(), cloudMat);
  clouds.renderOrder = -9;
  clouds.frustumCulled = false;
  scene.add(clouds);
  function cloudGeometry() {
    const s = new Soup();
    const r = prng(21);
    // flat round puffs facing the centre: layered discs, light blue at the bottom
    for (let i = 0; i < 13; i++) {
      const a = (i / 13) * Math.PI * 2 + r() * 0.3;
      const el = 0.07 + r() * 0.2;
      const w = 0.09 + r() * 0.07;
      const c = [Math.cos(a) * Math.cos(el), Math.sin(el), Math.sin(a) * Math.cos(el)];
      const right = [-Math.sin(a), 0, Math.cos(a)];
      const disc = (ox, oy, rad, col, k) => {
        const p = (t) => [0, 1, 2].map((q) => (c[q] + right[q] * (ox + Math.cos(t) * rad) + (q === 1 ? oy + Math.max(-0.35 * rad, Math.sin(t) * rad) : 0)) * k);
        for (let n = 0; n < 12; n++) s.tri(p(0) && [0, 1, 2].map((q) => (c[q] + right[q] * ox + (q === 1 ? oy : 0)) * k), p(((n + 1) / 12) * Math.PI * 2), p((n / 12) * Math.PI * 2), col, [0, 1, 0]);
      };
      for (const [ox, oy, rad] of [[-0.55, 0, 0.42], [0, 0.18, 0.62], [0.58, 0.02, 0.46], [0.98, -0.04, 0.28], [-0.95, -0.05, 0.26]]) disc(ox * w, oy * w - 0.012, rad * w, '#cfe6f6', 1);
      for (const [ox, oy, rad] of [[-0.55, 0, 0.42], [0, 0.18, 0.62], [0.58, 0.02, 0.46], [0.98, -0.04, 0.28], [-0.95, -0.05, 0.26]]) disc(ox * w, oy * w, rad * w, '#ffffff', 0.995);
    }
    return s.geometry();
  }
  function paintSky(e) {
    const z = new THREE.Color(e.zenith);
    const hz = new THREE.Color(e.horizon);
    const p = dome.attributes.position;
    const c = dome.attributes.color;
    const t = new THREE.Color();
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i);
      t.copy(hz).lerp(z, Math.min(1, Math.max(0, y) ** 0.75 * 1.5));
      c.setXYZ(i, t.r, t.g, t.b);
    }
    c.needsUpdate = true;
  }

  /** Tile pictures of the whole board on one atlas. */
  function ensureAtlas() {
    if (atlas?.board === board && atlas.world === world) return atlas;
    dropAtlas();
    const entries = new Map();
    for (const era of board?.eras ?? []) for (const t of tilesOf(era)) entries.set(tileKey(t), { key: tileKey(t), type: t.type, grade: t.grade ?? null, glyph: t.icon ?? '' });
    let texture = null;
    const art = createTileAtlas({ entries: [...entries.values()], world, cell: mode === 'high' ? 256 : 128, pad: 4, onUpdate: () => texture && !dead && (texture.needsUpdate = true) });
    texture = new THREE.CanvasTexture(art.canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.generateMipmaps = true;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    atlas = { board, world, art, texture, material: new THREE.MeshLambertMaterial({ map: texture }) };
    own.add(atlas.material);
    return atlas;
  }
  function dropAtlas() {
    if (!atlas) return;
    atlas.art.dispose?.();
    atlas.texture.dispose();
    atlas.material.dispose();
    own.delete(atlas.material);
    atlas = null;
  }

  const shadows = () => mode === 'high';
  const mesh = (E, geo, mat, { cast = false, receive = true, name = '' } = {}) => {
    const m = new THREE.Mesh(geo, mat);
    m.name = name;
    m.castShadow = cast && shadows();
    m.receiveShadow = receive && shadows();
    m.matrixAutoUpdate = false;
    E.group.add(m);
    return m;
  };

  function buildGround(E) {
    const L = E.layout;
    const b = L.bounds;
    const c = { x: (b.minX + b.maxX) / 2, z: (b.minZ + b.maxZ) / 2 };
    const R = 420;
    const g = new THREE.PlaneGeometry(R * 2, R * 2, 24, 24);
    g.rotateX(-Math.PI / 2);
    g.translate(c.x, -0.004, c.z);
    const uv = g.attributes.uv;
    const p = g.attributes.position;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, p.getX(i) / 7, -p.getZ(i) / 7);
    const col = new Float32Array(p.count * 3);
    const tint = new THREE.Color((SEASONS[E.eraId] ?? SEASONS.elem).grass);
    const r = prng(9);
    for (let i = 0; i < p.count; i++) {
      const k = 0.97 + r() * 0.06;
      col.set([tint.r * k, tint.g * k, tint.b * k], i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    mesh(E, g, nightOf(E) ? nightGround : groundMat, { name: 'ground' });
  }
  function buildTrack(E) {
    const a = ensureAtlas();
    const byId = new Map(tilesOf(board.eras[E.index]).map((t) => [t.id, t]));
    const { slab, faces } = trackGeometry(E.layout, { uvOf: (t) => a.art.cellOf(tileKey(byId.get(t.id) ?? t)), routeColors: ROUTE_COLORS });
    mesh(E, slab, material, { cast: true, name: 'strip' });
    mesh(E, faces, a.material, { name: 'tiles' });
  }
  /** Light of the era with its shadow box fitted to the town. */
  function buildSun(E) {
    const e = skyOf(E.eraId);
    const sun = new THREE.DirectionalLight(e.sun, e.sunK);
    const b = E.plan?.ring ? { minX: E.plan.ring.x0 - 5, maxX: E.plan.ring.x1 + 5, minZ: E.plan.ring.z0 - 5, maxZ: E.plan.ring.z1 + 5 } : { minX: E.layout.bounds.minX - 8, maxX: E.layout.bounds.maxX + 8, minZ: E.layout.bounds.minZ - 8, maxZ: E.layout.bounds.maxZ + 8 };
    const c = new THREE.Vector3((b.minX + b.maxX) / 2, 0, (b.minZ + b.maxZ) / 2);
    const D = 60;
    sun.position.copy(c).addScaledVector(SUN_DIR, D);
    sun.target.position.copy(c);
    if (shadows()) {
      const cam = sun.shadow.camera;
      const view = new THREE.Matrix4().lookAt(sun.position, c, new THREE.Vector3(0, 1, 0)).setPosition(sun.position).invert();
      const v = new THREE.Vector3();
      const box = new THREE.Box3();
      for (const x of [b.minX, b.maxX]) for (const z of [b.minZ, b.maxZ]) for (const y of [0, 7]) box.expandByPoint(v.set(x, y, z).applyMatrix4(view));
      [cam.left, cam.right, cam.bottom, cam.top, cam.near, cam.far] = [box.min.x, box.max.x, box.min.y, box.max.y, Math.max(1, -box.max.z - 4), -box.min.z + 4];
      const size = Math.min(renderer.capabilities.maxTextureSize, Math.max(box.max.x - box.min.x, box.max.y - box.min.y) > 60 ? 4096 : 2048);
      sun.shadow.mapSize.set(size, size);
      sun.shadow.bias = -0.0006;
      sun.shadow.normalBias = 0.035;
      sun.shadow.radius = 2;
      sun.shadow.intensity = 0.82;
      sun.shadow.autoUpdate = false;
      sun.shadow.needsUpdate = true;
      sun.castShadow = true;
    }
    E.sun = sun;
    E.group.add(sun, sun.target);
    sun.target.updateMatrixWorld();
  }

  /** Town steps (the kit must be there): plan → flats → chunks → signs → water → vehicles. */
  function townSteps(E, density) {
    const steps = [];
    const lite = mode !== 'high';
    steps.push({
      name: 'plan',
      fn: () => {
        E.planning ??= planTownSteps(E.layout, { eraId: E.eraId, world, info: kitInfo, seasons: SEASONS, density, seed: 11 + E.index, low: lite });
        const t0 = performance.now();
        for (;;) {
          const r = E.planning.next();
          if (r.done) {
            E.plan = r.value;
            break;
          }
          if (performance.now() - t0 > PLAN_SLICE_MS) return AGAIN;
        }
        E.planning = null;
      },
    });
    steps.push({
      name: 'budget',
      fn: () => {
        let items = E.plan.items;
        if (lite) items = items.map((it) => ({ ...liteItem(it, kitInfo, kitLow), from: it })).filter((it) => it.id);
        if (mode === 'tv') items = items.filter((it) => !/^(hill|mountain|sky)/.test(it.id)); // never in the fixed overhead picture
        items = fitBudget(items, TOWN_TRIS[mode] ?? TOWN_TRIS.high, E.layout.era.center, { lite: lite ? null : (it) => liteItem(it, kitInfo, kitLow) });
        const stands = new Set(items.map((it) => it.from ?? it));
        E.plan.signs = E.plan.signs.filter((q) => !q.of || stands.has(q.of)); // no sign without its shop
        const b = E.plan.bounds;
        const [nx, nz] = CHUNKS;
        E.chunks = Array.from({ length: nx * nz + 1 }, () => []);
        for (const it of items) {
          const i = Math.floor(((it.x - b.minX) / (b.maxX - b.minX)) * nx);
          const k = Math.floor(((it.z - b.minZ) / (b.maxZ - b.minZ)) * nz);
          E.chunks[i < 0 || k < 0 || i >= nx || k >= nz ? nx * nz : k * nx + i].push(it);
        }
        E.townItems = items.length;
        E.lamps = items.filter((it) => !it.far && /^lamp/.test(it.id));
      },
    });
    steps.push({ name: 'flats', fn: () => mesh(E, flatsGeometry(E.plan, E.layout), townMat(E), { name: 'flats' }) });
    for (let c = 0; c <= CHUNKS[0] * CHUNKS[1]; c++)
      steps.push({
        name: `town${c}`,
        fn: () => {
          const g = townKit(E, E.chunks[c]);
          if (g) mesh(E, g, townMat(E), { cast: c < CHUNKS[0] * CHUNKS[1], name: `town${c}` });
          E.chunks[c] = null;
        },
      });
    steps.push({
      name: 'signs',
      fn: () => {
        const signs = E.plan.signs;
        if (!signs.length) return;
        const a = signAtlas(signs);
        mesh(E, signGeometry(signs, a.cellOf), new THREE.MeshLambertMaterial({ map: a.tex, emissive: '#ffffff', emissiveMap: a.tex, emissiveIntensity: nightOf(E) ? 0.6 : 0.25 }), { name: 'signs' });
      },
    });
    steps.push({ name: 'water', fn: () => buildWater(E) });
    steps.push({ name: 'glow', fn: () => buildGlow(E) });
    steps.push({ name: 'vehicles', fn: () => buildMovers(E) });
    return steps;
  }
  function buildWater(E) {
    if (!E.plan.water?.length) return;
    const pos = [];
    const uv = [];
    const s = new Soup();
    for (const w of E.plan.water) {
      const y = 0.014;
      const p = [[w.minX, w.minZ], [w.minX, w.maxZ], [w.maxX, w.maxZ], [w.maxX, w.minZ]];
      for (const i of [0, 1, 2, 0, 2, 3]) {
        pos.push(p[i][0], y, p[i][1]);
        uv.push(p[i][0] / 9, p[i][1] / 9);
      }
      // beach + foam line at the town side
      const cx = (w.minX + w.maxX) / 2;
      const cz = (w.minZ + w.maxZ) / 2;
      const [lx, lz] = [w.maxX - w.minX, w.maxZ - w.minZ];
      const edge = { N: [cx, w.maxZ, lx, 1], S: [cx, w.minZ, lx, -1], E: [w.minX, cz, lz, -1], W: [w.maxX, cz, lz, 1] }[w.side];
      const horizontal = w.side === 'N' || w.side === 'S';
      const strip = (off, d, yy, c) => (horizontal ? s.rect(edge[0], edge[1] + off * edge[3], edge[2], d, yy, c) : s.rect(edge[0] + off * edge[3], edge[1], d, edge[2], yy, c));
      strip(1.4, 3.6, 0.011, E.eraId === 'senior' ? '#ffffff' : '#f8e6b0');
      strip(-0.55, 0.5, 0.019, '#ffffff');
      strip(-1.5, 0.28, 0.019, '#d8f6ff');
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    mesh(E, g, waterMat, { receive: false, name: 'water' });
    mesh(E, s.geometry(), townMat(E), { receive: false, name: 'shore' });
  }

  // --- moving vehicles
  function buildMovers(E) {
    E.movers = [];
    if (mode === 'tv') return;
    for (const m of E.plan.movers) {
      const parts = m.cars ? m.cars.map((id, i) => ({ id, z: -i * 3.45 })) : [{ id: m.id }];
      const g = townKit(E, parts.map((p) => ({ x: 0, z: 0, ...p, variant: m.variant ?? 0, scale: m.scale ?? 1 })));
      if (!g) continue;
      const obj = new THREE.Mesh(g, townMat(E));
      obj.name = 'mover';
      E.group.add(obj);
      const pts = m.open ? m.path : [...m.path, m.path[0]];
      const seg = [];
      let total = 0;
      for (let i = 0; i < pts.length - 1; i++) {
        const len = Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].z - pts[i].z);
        seg.push({ a: pts[i], b: pts[i + 1], from: total, len });
        total += len;
      }
      const mv = { obj, seg, total, speed: m.speed, s: m.offset * total, y: m.y ?? 0.05, open: !!m.open, wait: 0, pause: m.pause ?? 0, yaw: null };
      E.movers.push(mv);
      moveTo(mv, 0);
    }
  }
  function moveTo(m, dt) {
    if (m.wait > 0) {
      m.wait -= dt;
      m.obj.visible = m.wait <= 0;
      if (m.wait > 0) return;
    }
    m.s += m.speed * dt;
    if (m.s >= m.total) {
      m.s -= m.total;
      if (m.pause) m.wait = m.pause;
    }
    const g = m.seg.find((q) => m.s <= q.from + q.len) ?? m.seg.at(-1);
    const k = (m.s - g.from) / g.len;
    m.obj.position.set(g.a.x + (g.b.x - g.a.x) * k, m.y, g.a.z + (g.b.z - g.a.z) * k);
    const want = Math.atan2(g.b.x - g.a.x, g.b.z - g.a.z);
    if (m.yaw === null) m.yaw = want;
    let d = want - m.yaw;
    d -= Math.round(d / (Math.PI * 2)) * Math.PI * 2;
    m.yaw += d * Math.min(1, dt * 5);
    m.obj.rotation.y = m.yaw;
  }

  function show(E) {
    shown = E;
    const e = skyOf(E.eraId);
    hemi.color.set(e.sky);
    hemi.groundColor.set(e.bounce);
    hemi.intensity = e.skyK;
    warmHemi.copy(hemi);
    paintSky(e);
    scene.background = null;
    renderer.setClearColor(e.horizon, 1);
    if (scene.fog) scene.fog.color.set(e.horizon);
    material.needsUpdate = false;
    if (e.night) {
      nightMat.color.set(e.night.town);
      nightGround.color.set(e.night.ground);
    }
    cloudMat.color.set(e.night?.clouds ?? '#ffffff');
    const tint = e.night ? e.night.water : E.eraId === 'senior' ? '#8fd0ee' : E.eraId === 'middle' ? '#3fcdf2' : '#58cdf0';
    waterMat.color.set(tint);
  }

  return {
    kit,
    /** Materials / textures shared by every era (the caller's disposal must skip them). */
    shared: own,
    get ready() {
      return kitReady();
    },
    setQuality(q) {
      mode = q;
      dropAtlas();
    },
    setBoard(b, w) {
      if (b === board && w === world) return;
      board = b;
      world = w;
      dropAtlas();
    },
    /** Idle-sized build steps after the layout step. The town follows later when the model kit is still loading (`E.lateTown`). */
    steps(E, { density = 1 } = {}) {
      E.lateTown = !kitReady();
      const base = [
        { name: 'ground', fn: () => buildGround(E) },
        { name: 'track', fn: () => buildTrack(E) },
      ];
      return E.lateTown ? [...base, { name: 'sun', fn: () => buildSun(E) }] : [...base, ...townSteps(E, density), { name: 'sun', fn: () => buildSun(E) }];
    },
    /** Steps that add the town to an entry built before the kit was there. */
    lateSteps(E, { density = 1 } = {}) {
      return [
        ...townSteps(E, density),
        {
          name: 'sun',
          fn: () => {
            const old = E.sun;
            old?.target.removeFromParent();
            old?.removeFromParent();
            old?.dispose();
            buildSun(E);
            E.lateTown = false;
            onReady(E);
          },
        },
      ];
    },
    show,
    update(dt, t, camera) {
      sky.position.copy(camera.position);
      clouds.position.copy(camera.position);
      const r = camera.far * 0.9;
      sky.scale.setScalar(r);
      clouds.scale.setScalar(r * 0.98);
      if (reduced) return;
      clouds.rotation.y = t * 0.004;
      water.offset.set(t * 0.012, Math.sin(t * 0.35) * 0.03);
      for (const m of shown?.movers ?? []) moveTo(m, dt);
    },
    dispose() {
      dead = true;
      dropAtlas();
      for (const m of [groundMat, waterMat, skyMat, cloudMat, nightMat, nightGround, glowMat]) m.dispose();
      grass.dispose();
      water.dispose();
      dome.dispose();
      clouds.geometry.dispose();
    },
  };
}
