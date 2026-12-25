// Cut-out standees (like the acrylic stands of the fan shops): the delivered 2D art of a character, a friend, a pet or an MC dog as
// a flat figure with a white die-cut border that always turns towards the camera. Nothing is drawn or modelled here — the pictures
// come from ui/chara.js (`charaImage`: accepted raster parts, else its vector figure) and from the accepted `mc-*` items, so new
// pictures show up on the board without a code change. All standees of a scene are one draw call (one atlas, one dynamic mesh).
//
//   const layer = createStandees(scene, { res: 1 });
//   layer.set([{ key, look | mc, small? }]);           // which figures there are (small = passengers: one mood, a quarter of a cell)
//   layer.update(dt, camera, [{ key, x, y, z, h, sx, sy, roll, mood }]);   // foot point + height of the whole picture, every frame
//   layer.has(key) → its picture is painted
import * as THREE from 'three';
import { charaImage, rasterParts } from '../ui/chara.js';
import { findAsset } from '../assets.js';

/** Moods of a big figure: [expression, pose] for charaImage, and the picture of an MC dog. */
export const MOODS = Object.freeze({
  neutral: { expression: 'neutral', pose: null, mc: ['pose', 'mic'] },
  joy: { expression: 'joy', pose: 'wave', mc: ['expression', 'joy'] },
  cry: { expression: 'cry', pose: null, mc: ['expression', 'surprise'] },
});
export const STANDEE_CELL = Object.freeze({ w: 192, h: 240 });
/** Margin around a picture in its cell (atlas px): room for the white border. */
const PAD = 7;
/** Foot line of a picture in its cell (0 = top): chara.js FULL_VIEW has it at 0.937. */
export const FOOT = (PAD + 0.937 * (STANDEE_CELL.h - PAD * 2)) / STANDEE_CELL.h;
/** How far a standee leans back towards the camera's own up axis (0 upright … 1 flat on the screen). */
export const LEAN = 0.42;
const COLS = 10;
const MAX_QUADS = 64;

/** A delivered picture exists for this look (else the primitive pawn of pawnParts.js stands in on the board). */
export function hasArt(look, meta = null) {
  const r = rasterParts(look, meta);
  return !!(r && (r.base || r.body));
}
/** Height of a figure's top (ear tips, a hat) over its feet, as a share of the whole picture's height. */
export function artTop(look, meta = null) {
  const r = rasterParts(look, meta);
  const y = r?.bbox?.y ?? r?.headBox?.top ?? 420;
  return Math.min(FOOT, ((1303 - y) / 1230) * (1 - (PAD * 2) / STANDEE_CELL.h) + (look?.props?.head ? 0.08 : 0));
}
export const mcArt = (id, mood = 'neutral') => {
  const [k, v] = MOODS[mood]?.mc ?? MOODS.neutral.mc;
  return findAsset({ kind: 'mc', mc: id, [k]: v })?.url ?? findAsset({ kind: 'mc', mc: id, expression: 'neutral' })?.url ?? null;
};

/** Which cells a list of figures needs: Map(cell id → {src, mood, small}); equal looks share their cells (pure). */
export function cellPlan(list) {
  const out = new Map();
  for (const f of list) {
    const src = f.mc ? `mc:${f.mc}` : JSON.stringify(f.look ?? null);
    for (const mood of f.small ? ['neutral'] : Object.keys(MOODS)) {
      const id = `${f.small ? 's' : 'b'}|${mood}|${src}`;
      if (!out.has(id)) out.set(id, { look: f.look ?? null, mc: f.mc ?? null, mood, small: !!f.small });
    }
  }
  return out;
}

/** Atlas of `big` + `small` cells: {w, h, rect(small, i) → [x, y, w, h]} in atlas units (a small cell = a quarter of a big one). */
export function atlasGrid(big, small) {
  const { w, h } = STANDEE_CELL;
  const cols = Math.min(COLS, Math.max(1, big));
  const rows = Math.ceil(big / cols);
  const rect = (isSmall, i) => (isSmall ? [(i % (cols * 2)) * (w / 2), rows * h + Math.floor(i / (cols * 2)) * (h / 2), w / 2, h / 2] : [(i % cols) * w, Math.floor(i / cols) * h, w, h]);
  return { w: cols * w, h: rows * h + Math.ceil(small / (cols * 2)) * (h / 2), rect };
}

const loadImage = (url) =>
  new Promise((resolve) => {
    const im = new Image();
    im.onload = () => resolve(im);
    im.onerror = () => resolve(null);
    im.src = url;
  });

/** Opaque box of a picture: [x, y, w, h] in its own pixels. */
function alphaBox(img) {
  const n = 128;
  const c = document.createElement('canvas');
  c.width = c.height = n;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, n, n);
  const d = ctx.getImageData(0, 0, n, n).data;
  let [x0, y0, x1, y1] = [n, n, 0, 0];
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++)
      if (d[(y * n + x) * 4 + 3] > 40) {
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x + 1);
        y0 = Math.min(y0, y);
        y1 = Math.max(y1, y + 1);
      }
  if (x1 <= x0) return [0, 0, img.width, img.height];
  return [(x0 / n) * img.width, (y0 / n) * img.height, ((x1 - x0) / n) * img.width, ((y1 - y0) / n) * img.height];
}

/**
 * @param {THREE.Scene} scene
 * @param {{res?: number, big?: number, small?: number, anisotropy?: number, border?: number}} opts  res = canvas px per atlas px;
 *   big / small = how many cells (default: eight drivers and two dogs in three moods, forty passengers)
 */
export function createStandees(scene, { res = 1, big = COLS * 3, small = COLS * 4, anisotropy = 4, border = 5 } = {}) {
  const canvas = document.createElement('canvas');
  const { w: W, h: H, rect: slotRect } = atlasGrid(big, small);
  canvas.width = Math.round(W * res);
  canvas.height = Math.round(H * res);
  const ctx = canvas.getContext('2d');
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  tex.premultiplyAlpha = true; // clean edges in the small mip levels
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX_QUADS * 12), 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(MAX_QUADS * 8), 2).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(MAX_QUADS * 16).fill(1), 4).setUsage(THREE.DynamicDrawUsage)); // (premultiplied: r = g = b = a = opacity)
  geo.setIndex(Array.from({ length: MAX_QUADS }, (_, i) => [0, 1, 2, 0, 2, 3].map((k) => i * 4 + k)).flat());
  geo.setDrawRange(0, 0);
  const mat = new THREE.MeshBasicMaterial({ map: tex, vertexColors: true, transparent: true, alphaTest: 0.3, depthWrite: true, toneMapped: false, fog: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 3;
  scene.add(mesh);

  const cells = new Map(); // cell id → {small, slot, state: 'wait'|'ok'|'none'}
  const free = { true: Array.from({ length: small }, (_, i) => i), false: Array.from({ length: big }, (_, i) => i) };
  const figures = new Map(); // key → {mood → cell id}
  const tmp = document.createElement('canvas');
  let disposed = false;
  let dirty = false;
  let wait = 0;

  async function picture({ look, mc, mood, small }) {
    if (mc) {
      const url = mcArt(mc, mood);
      const img = url && (await loadImage(url));
      return img ? { img, box: alphaBox(img) } : null;
    }
    const c = await charaImage(look, { ...MOODS[mood], height: Math.round(STANDEE_CELL.h * res * 1.5) }).catch(() => null);
    return c ? { img: c.img, box: small ? alphaBox(c.img) : null } : null;
  }

  function paint(cell, pic) {
    const [x, y, w, h] = slotRect(cell.small, cell.slot).map((v) => v * res);
    tmp.width = Math.ceil(w);
    tmp.height = Math.ceil(h);
    const t = tmp.getContext('2d');
    const b = border * res * (cell.small ? 0.7 : 1);
    const pad = PAD * res * (cell.small ? 0.7 : 1);
    t.clearRect(0, 0, w, h);
    const draw = (dx, dy) => {
      if (pic.box) {
        // friends, pets and dogs fill their cell whatever their size in the picture
        const [sx, sy, sw, sh] = pic.box;
        const k = Math.min((h * FOOT - pad) / sh, (w - pad * 2) / sw);
        t.drawImage(pic.img, sx, sy, sw, sh, w / 2 - (sw * k) / 2 + dx, h * FOOT - sh * k + dy, sw * k, sh * k);
      } else {
        // the whole view keeps its proportions; a wide one (tail, umbrella) gets smaller about the feet
        const iw = pic.img.width;
        const ih = pic.img.height;
        const k = Math.min((w - pad * 2) / iw, (h - pad * 2) / ih);
        t.drawImage(pic.img, (w - iw * k) / 2 + dx, pad + (h - pad * 2 - ih * k) * FOOT + dy, iw * k, ih * k);
      }
    };
    // white die-cut border: the silhouette pushed out all around, filled white
    for (let i = 0; i < 24; i++) draw(Math.cos((i / 12) * Math.PI) * b, Math.sin((i / 12) * Math.PI) * b);
    t.globalCompositeOperation = 'source-in';
    t.fillStyle = '#ffffff';
    t.fillRect(0, 0, w, h);
    t.globalCompositeOperation = 'source-over';
    draw(0, 0);
    ctx.clearRect(x, y, w, h);
    ctx.drawImage(tmp, 0, 0, Math.ceil(w), Math.ceil(h), x, y, w, h);
    dirty = true;
  }

  const [right, up, back, base] = [0, 1, 2, 3].map(() => new THREE.Vector3());
  const layer = {
    mesh,
    canvas,
    set(list) {
      const plan = cellPlan(list);
      for (const [id, c] of cells)
        if (!plan.has(id)) {
          free[c.small].push(c.slot);
          cells.delete(id);
        }
      for (const [id, want] of plan) {
        if (cells.has(id) || !free[want.small].length) continue;
        const cell = { small: want.small, slot: free[want.small].shift(), state: 'wait' };
        cells.set(id, cell);
        picture(want).then((pic) => {
          if (disposed || cells.get(id) !== cell) return;
          cell.state = pic ? 'ok' : 'none';
          if (pic) paint(cell, pic);
        });
      }
      figures.clear();
      for (const f of list) {
        const src = f.mc ? `mc:${f.mc}` : JSON.stringify(f.look ?? null);
        figures.set(f.key, Object.fromEntries(Object.keys(MOODS).map((m) => [m, `${f.small ? 's' : 'b'}|${f.small ? 'neutral' : m}|${src}`])));
      }
    },
    has: (key) => cells.get(figures.get(key)?.neutral)?.state === 'ok',
    /** No picture could be made (a broken file): the caller shows its fallback. */
    failed: (key) => cells.get(figures.get(key)?.neutral)?.state === 'none',
    update(dt, camera, items) {
      // many pictures arrive one by one: upload the atlas at most five times a second
      wait -= dt;
      if (dirty && wait <= 0) {
        tex.needsUpdate = true;
        dirty = false;
        wait = 0.2;
      }
      camera.updateMatrixWorld();
      right.setFromMatrixColumn(camera.matrixWorld, 0);
      up.setFromMatrixColumn(camera.matrixWorld, 1).multiplyScalar(LEAN).add(base.set(0, 1 - LEAN, 0)).normalize();
      back.setFromMatrixColumn(camera.matrixWorld, 2);
      const P = geo.attributes.position;
      const U = geo.attributes.uv;
      const C = geo.attributes.color;
      const list = [];
      for (const it of items) {
        const f = figures.get(it.key);
        if (!f) continue;
        const cell = [cells.get(f[it.mood]), cells.get(f.neutral)].find((c) => c?.state === 'ok');
        if (cell) list.push({ it, cell, depth: base.set(it.x, it.y, it.z).applyMatrix4(camera.matrixWorldInverse).z });
      }
      list.sort((a, b) => a.depth - b.depth); // far ones first (z towards the camera is larger)
      let q = 0;
      for (const { it, cell } of list.slice(0, MAX_QUADS)) {
        const [u, v, w, h] = slotRect(cell.small, cell.slot);
        const hw = (it.h * (STANDEE_CELL.w / STANDEE_CELL.h) * (it.sx ?? 1)) / 2;
        const top = it.h * FOOT * (it.sy ?? 1);
        const low = -it.h * (1 - FOOT) * (it.sy ?? 1);
        const [sn, cs] = [Math.sin(it.roll ?? 0), Math.cos(it.roll ?? 0)];
        [[-hw, low, u, v + h], [hw, low, u + w, v + h], [hw, top, u + w, v], [-hw, top, u, v]].forEach(([x, y, tu, tv], n) => {
          base.set(it.x, it.y, it.z).addScaledVector(right, x * cs + y * sn).addScaledVector(up, y * cs - x * sn);
          P.setXYZ(q * 4 + n, base.x, base.y, base.z);
          U.setXY(q * 4 + n, tu / W, 1 - tv / H);
        });
        const a = it.alpha ?? 1;
        if (C.array[q * 16] !== a) {
          C.array.fill(a, q * 16, q * 16 + 16);
          C.needsUpdate = true;
        }
        q++;
      }
      geo.setDrawRange(0, q * 6);
      P.needsUpdate = true;
      U.needsUpdate = true;
      mesh.visible = q > 0;
      layer.quads = q;
    },
    quads: 0,
    axes: { right, up },
    dispose() {
      disposed = true;
      mesh.removeFromParent();
      geo.dispose();
      mat.dispose();
      tex.dispose();
      cells.clear();
      figures.clear();
    },
  };
  return layer;
}
