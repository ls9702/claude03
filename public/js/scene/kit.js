// The 3D model kit: ~180 CC0 pack models (public/assets/models/kit/, made by scripts/build-models.mjs) + the procedural
// landmarks of landmarks.js behind one API.
//
//   await loadKit();                                     // once; false when the files are missing
//   kitGeometry('house-a', {variant: 3})                 // THREE.BufferGeometry position / normal / color, or null
//   mergeKit([{id: 'tree-round', x, z, yaw, scale}, …])  // many placed copies → one geometry = one draw call
//
// Geometries are non-indexed with linear Float32 vertex colours, exactly like geo.js makes them → `mergeColored` works with both;
// draw them with one MeshLambertMaterial({vertexColors: true}). One unit rule: road tile ≈ 2 × 1.9, house ≈ 3–4 wide, tower 3 × 3 ×
// ≤ 9, car ≈ 1.8 long. Origin = footprint centre on y = 0, front = +z. Never mutate what comes out of kitInfo().
import * as THREE from 'three';
import { VARIANTS, creaseNormals, landmarkIds, landmarkInfo, landmarkModel, modelGeometry, modelInfo, paintModel } from './landmarks.js';

export { SEASONS, TOWN, VARIANTS } from './landmarks.js';
export const KIT_URL = '/assets/models/kit/';
export const KIT_VERSION = 1;

let pending = null;
let pack = null; // {index, bin: ArrayBuffer-backed Uint8Array}
const models = new Map(); // id → raw model
const infos = new Map();

const fetchFile = (base) => async (name) => {
  const res = await fetch(base + name);
  if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
  return res.arrayBuffer();
};

/**
 * Load the pack files once (later calls share the result). Resolves true, or false when they are missing or unusable — then only the
 * procedural ids work and `kitGeometry(packId)` is null. `load(name)` → ArrayBuffer | Uint8Array (node: `(n) => readFile(dir + n)`).
 */
export function loadKit({ base = KIT_URL, load = fetchFile(base) } = {}) {
  pending ??= Promise.all([load('kit.json'), load('kit.bin')])
    .then(([json, bin]) => {
      const index = JSON.parse(new TextDecoder().decode(json));
      if (index.version !== KIT_VERSION || !index.models) throw new Error('unknown kit version');
      const bytes = bin instanceof ArrayBuffer ? new Uint8Array(bin) : new Uint8Array(bin.buffer, bin.byteOffset, bin.byteLength);
      pack = { index, bin: bytes.byteOffset % 2 ? bytes.slice() : bytes };
      infos.clear();
      return true;
    })
    .catch((err) => {
      console.warn(`3D 모델 묶음을 불러오지 못했어요 (${err.message}) — 기본 도형으로 그려요.`);
      pending = null; // the next call may try again
      return false;
    });
  return pending;
}
export const kitReady = () => !!pack;
/** Forget the loaded files (tests). */
export function resetKit() {
  pending = null;
  pack = null;
  models.clear();
  infos.clear();
}

/** Unpack one model: soup positions, crease normals, palette index per corner. */
function unpack(id) {
  const e = pack?.index.models[id];
  if (!e) return null;
  const { buffer, byteOffset } = pack.bin;
  let o = byteOffset + e.o;
  const take = (wide, n) => {
    if (wide && o % 2) o++;
    const a = new (wide ? Uint16Array : Uint8Array)(buffer, o, n);
    o += a.byteLength;
    return a;
  };
  const xyz = take(true, e.v * 3);
  const idx = take(e.v > 256, e.t * 3);
  const triples = take(false, e.c * 3);
  const which = take(e.c > 256, e.t);
  const pos = new Float32Array(e.t * 9);
  const ci = new Uint8Array(e.t * 3);
  for (let i = 0; i < idx.length; i++) {
    for (let k = 0; k < 3; k++) pos[i * 3 + k] = e.lo[k] + (xyz[idx[i] * 3 + k] / 65535) * e.size[k];
    ci[i] = triples[which[Math.floor(i / 3)] * 3 + (i % 3)];
  }
  const pal = [];
  for (let i = 0; i < e.pal.length; i += 6) pal.push({ hex: `#${e.pal.slice(i, i + 6)}`, rgb: [0, 2, 4].map((k) => parseInt(e.pal.slice(i + k, i + k + 2), 16)), shade: 1 });
  for (const [slot, s] of Object.entries(e.slots ?? {})) {
    const mid = s.i[s.s.reduce((best, x, i) => (Math.abs(x - 1) < Math.abs(s.s[best] - 1) ? i : best), 0)];
    s.i.forEach((p, i) => Object.assign(pal[p], { slot, shade: s.s[i], base: pal[mid].hex }));
  }
  return { id, pos, nor: creaseNormals(pos, e.crease ?? 32), ci, pal };
}
const modelOf = (id) => {
  if (!models.has(id)) {
    const m = landmarkModel(id) ?? unpack(id);
    if (!m) return null;
    models.set(id, m);
  }
  return models.get(id);
};

/** {id, size [w, h, d], box, tris, category, tags [], world, eras, low, sign, slots {name: hex}, variants n, source} | null. */
export function kitInfo(id) {
  const own = landmarkInfo(id);
  if (own) return own;
  if (!infos.has(id)) {
    const e = pack?.index.models[id];
    if (!e) return null;
    const m = modelOf(id);
    infos.set(id, Object.freeze({ ...modelInfo(m, id, e.cat, { tags: e.tags ?? [], world: e.world ?? null, eras: e.eras ?? null, variants: e.variants }), source: e.src }));
  }
  return infos.get(id);
}

/** Ids by category / tag / era / world (world: that world's own + the shared ones; `strict` = only its own). */
export function kitIds({ category = null, tag = null, world = null, era = null, strict = false } = {}) {
  const row = (id) => {
    const p = pack?.index.models[id];
    return p ? { category: p.cat, tags: p.tags ?? [], world: p.world ?? null, eras: p.eras ?? null } : landmarkInfo(id);
  };
  return [...landmarkIds(), ...Object.keys(pack?.index.models ?? {})].filter((id) => {
    if (!category && !tag && !world && !era) return true;
    const i = row(id);
    return (!category || i.category === category) && (!tag || i.tags.includes(tag)) && (!era || !i.eras || i.eras.includes(era)) && (!world || (strict ? i.world === world : !i.world || i.world === world));
  });
}

/** `{variant, tint, palette, snow}` → paint options: the variant's colours first, explicit tints over them. */
function paintOptions(id, { variant = 0, tint, palette, snow } = {}) {
  const def = landmarkInfo(id);
  const name = def ? def.variantSet : pack?.index.models[id]?.variants;
  const set = VARIANTS[name];
  const base = variant && set ? set[((variant % set.length) + set.length) % set.length] : null;
  return { tint, palette: base ? { ...base, ...(tint && typeof tint === 'object' && !Array.isArray(tint) ? tint : {}), ...palette } : palette, snow };
}

/**
 * New geometry of a model (yours to transform / dispose), null for unknown or missing ids.
 * variant: number (see kitInfo().variants) · tint: '#hex' | ['#bottom', '#top'] (main slot) or {slot: colour | pair} ·
 * palette: {slot or '#original': colour} · snow: 0..1 whitens upward faces · indexed: true → indexed (InstancedMesh; not for mergeColored).
 */
export function kitGeometry(id, { indexed = false, ...opts } = {}) {
  const m = modelOf(id);
  if (!m) return null;
  const g = modelGeometry(m, paintOptions(id, opts));
  if (!indexed) return g;
  const t = indexTemplate({ pos: m.pos, nor: m.nor, col: g.attributes.color.array });
  g.dispose();
  return bufferGeometry(t.pos, t.nor, t.col, t.idx);
}

function bufferGeometry(pos, nor, col, idx = null) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  if (idx) g.setIndex(new THREE.BufferAttribute(idx, 1));
  return g;
}
/** Merge equal corners. */
function indexTemplate({ pos, nor, col }) {
  const n = pos.length / 3;
  const at = new Map();
  const idx = new Uint32Array(n);
  const keep = [];
  for (let i = 0; i < n; i++) {
    let k = '';
    for (const [a, q] of [[pos, 2e3], [nor, 100], [col, 500]]) for (let j = 0; j < 3; j++) k += `${Math.round(a[i * 3 + j] * q)},`;
    if (!at.has(k)) at.set(k, keep.push(i) - 1);
    idx[i] = at.get(k);
  }
  const pick = (a) => Float32Array.from({ length: keep.length * 3 }, (_, i) => a[keep[Math.floor(i / 3)] * 3 + (i % 3)]);
  return { pos: pick(pos), nor: pick(nor), col: pick(col), idx: keep.length > 65535 ? idx : Uint16Array.from(idx) };
}

/**
 * Place many models into ONE geometry: items [{id, x = 0, y = 0, z = 0, yaw = 0 (radians, + = counter-clockwise from above), scale = 1
 * (number | [x, y, z]), variant, tint, palette, snow}]. Unknown / missing ids are skipped (collected in `userData.missing`). `indexed: true` ≈
 * half the vertices, but then it can't be merged with non-indexed geometry. `glow(entry, item)` → [r, g, b] (linear, may be > 1) | null
 * repaints palette entries `{hex, slot}` (lit windows at night). null when nothing was placed.
 */
export function mergeKit(items, { indexed = false, glow = null } = {}) {
  const templates = new Map();
  const missing = new Set();
  const jobs = [];
  let verts = 0;
  let index = 0;
  for (const it of items) {
    const key = `${it.id}|${it.variant || 0}|${it.snow || 0}|${it.tint || it.palette ? JSON.stringify([it.tint, it.palette]) : ''}|${it.lights ?? ''}`;
    let t = templates.get(key);
    if (t === undefined) {
      const m = modelOf(it.id);
      t = m ? { pos: m.pos, nor: m.nor, col: paintModel(m, paintOptions(it.id, it)), idx: null } : null;
      if (t && glow) {
        const lit = m.pal.map((p) => glow(p, it));
        if (lit.some(Boolean)) m.ci.forEach((c, i) => lit[c] && t.col.set(lit[c], i * 3));
      }
      if (t && indexed) t = indexTemplate(t);
      templates.set(key, t);
    }
    if (!t) {
      missing.add(it.id);
      continue;
    }
    jobs.push([it, t]);
    verts += t.pos.length / 3;
    index += t.idx?.length ?? 0;
  }
  if (!jobs.length) return null;
  const pos = new Float32Array(verts * 3);
  const nor = new Float32Array(verts * 3);
  const col = new Float32Array(verts * 3);
  const idx = indexed ? new (verts > 65535 ? Uint32Array : Uint16Array)(index) : null;
  let o = 0;
  let q = 0;
  for (const [{ x = 0, y = 0, z = 0, yaw = 0, scale = 1 }, t] of jobs) {
    const [sx, sy, sz] = typeof scale === 'number' ? [scale, scale, scale] : scale;
    const even = sx === sy && sy === sz;
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    const n = t.pos.length;
    if (idx) for (let i = 0; i < t.idx.length; i++) idx[q++] = o / 3 + t.idx[i];
    for (let i = 0; i < n; i += 3) {
      const px = t.pos[i] * sx;
      const pz = t.pos[i + 2] * sz;
      pos[o + i] = px * c + pz * s + x;
      pos[o + i + 1] = t.pos[i + 1] * sy + y;
      pos[o + i + 2] = -px * s + pz * c + z;
      let nx = t.nor[i];
      let ny = t.nor[i + 1];
      let nz = t.nor[i + 2];
      if (!even) {
        nx /= sx;
        ny /= sy;
        nz /= sz;
        const l = Math.hypot(nx, ny, nz) || 1;
        nx /= l;
        ny /= l;
        nz /= l;
      }
      nor[o + i] = nx * c + nz * s;
      nor[o + i + 1] = ny;
      nor[o + i + 2] = -nx * s + nz * c;
    }
    col.set(t.col, o);
    o += n;
  }
  const g = bufferGeometry(pos, nor, col, idx);
  g.computeBoundingSphere();
  g.userData = { tris: (idx ? index : verts) / 3, missing: [...missing] };
  return g;
}

/** Cheap stand-in for small screens / far away: `info.low` when the model has one, else the id itself. */
export const kitLow = (id) => kitInfo(id)?.low ?? id;
/** Triangles of a list of items (budget checks before merging). */
export const kitTris = (items) => items.reduce((n, it) => n + (kitInfo(it.id ?? it)?.tris ?? 0), 0);
