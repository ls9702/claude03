// Balloon pins over the pieces: a round 2D portrait in a thick ring of the player's colour with a pointed tail, always facing the
// camera, kept at a readable size in the close view and in the whole-map view. The current player's pin is bigger and bounces; its
// name (and the names of my characters) hangs above it. All pins and names live in one atlas texture and one mesh = 1 draw call.
//
//   const pins = createPins(scene, { meta });
//   pins.set([{ id, look, name, color: {main, dark}, isMe, badge? }]);     // order = atlas cell; repaints what changed
//   pins.update(dt, { camera, width, height, items: [{ id, x, y, z, current, moving, hidden, mood? }] });
// `mood` 'joy' | 'cry' (money won / lost): the face changes and the pin pops up a quarter bigger for as long as it lasts.
import * as THREE from 'three';
import { FONT_DISPLAY, fontsReady } from '../shared/theme.js';
import { charaSvg, charaImage, rasterParts, FULL_VIEW } from '../ui/chara.js';
import { clamp } from './math.js';
import { packPins } from './pinPack.js';

const MAX = 8;
/** Narrower whole-map pictures name the acting piece only (the portraits are enough). */
export const NAMES_FROM = 900;
/** More pieces than this: only the acting one has its name on (the list of players has them all). */
export const NAMES_UPTO = 5;
/** Width of a balloon's string (px). */
const STRING = 5;
/** Atlas (px): pins in 4 columns × 2 rows, the name pills below in 2 columns × 4 rows. */
const CELL = { w: 256, pin: 320 };
const NAME = { w: 512, h: 72, y: 648 };
const COLS = 4;
/** Pin circle in its cell. */
const DISC = { x: 128, y: 126, r: 118 };
const FACE_R = 94;
const BIDI = /[\u202A-\u202E\u2066-\u2069\u200E\u200F\u061C]/g;

/** Screen height (CSS px) of a pin whose natural projected height is `px`: readable far away, never huge close up. */
export function pinPixels(px, { current = false, canvasH = 720 } = {}) {
  const k = clamp(canvasH / 720, 0.72, 1.5);
  const lo = (current ? 68 : 46) * k;
  const hi = (current ? 104 : 70) * k;
  return clamp(px * (current ? 1.25 : 1), lo, hi);
}

/** How far a tail may turn from straight down towards its piece (radians); the face stays upright, a string bridges the rest. */
export const MAX_TILT = 1.75;
function svgImage(svg) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    const im = new Image();
    im.onload = () => resolve(im);
    im.onerror = () => resolve(null);
    im.src = url;
    setTimeout(() => URL.revokeObjectURL(url), 8000);
  });
}

/** Faces of a pin; how much bigger a pin with a mood is. */
export const PIN_MOODS = ['neutral', 'joy', 'cry'];
export const MOOD_POP = 0.25;
const FACE_PX = 220;

/** The head of a look for the pin as a small square canvas | null. Drawn art when there is any. */
async function portrait(look, meta, mood = 'neutral') {
  const f = await headOf(look, meta, mood);
  if (!f) return null;
  const c = document.createElement('canvas');
  c.width = c.height = FACE_PX;
  c.getContext('2d').drawImage(f.img, f.sx, f.sy, f.sw, f.sh, 0, 0, FACE_PX, FACE_PX);
  return c;
}
/** {img, sx, sy, sw, sh} = the square box of the head in a picture. */
async function headOf(look, meta, mood) {
  const r = rasterParts(look, meta);
  const hb = r?.headBox;
  if (r && (r.base || r.body) && hb) {
    const H = 900;
    const c = await charaImage(look, { expression: mood, height: H }).catch(() => null);
    if (c?.kind === 'raster') {
      const v = c.view ?? FULL_VIEW; // (wider with a big tail or an umbrella)
      const k = H / v.h;
      const w = hb.right - hb.left;
      const side = w * 1.16;
      const cx = (hb.left + hb.right) / 2;
      const cy = ((hb.top ?? 420) + (hb.bottom ?? hb.top + w)) / 2;
      return { img: c.img, sx: (cx - side / 2 - v.x) * k, sy: (cy - side * 0.53 - v.y) * k, sw: side * k, sh: side * k };
    }
  }
  const im = await svgImage(charaSvg(look, { size: 256, crop: 'face', meta, shadow: false, expression: mood }));
  return im ? { img: im, sx: 0, sy: 0, sw: im.naturalWidth || 256, sh: im.naturalHeight || 256 } : null;
}

export function createPins(scene, { meta = null, anisotropy = 1 } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = CELL.w * COLS;
  canvas.height = NAME.y + NAME.h * Math.ceil(MAX / 2);
  const ctx = canvas.getContext('2d');
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  const geo = new THREE.BufferGeometry();
  const quads = MAX * 4; // string, balloon with its tail, upright face, name
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(quads * 12), 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(quads * 8), 2).setUsage(THREE.DynamicDrawUsage));
  const idx = [];
  for (let i = 0; i < quads; i++) idx.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
  geo.setIndex(idx);
  geo.setDrawRange(0, 0);
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, toneMapped: false, fog: false, premultipliedAlpha: false });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 14;
  scene.add(mesh);

  const cells = new Map(); // id → {slot, key, label, color, isMe, faces {mood: canvas}, mood, k (0 plain … 1 current), m (0 … 1 mood pop), x / y (head from the piece, px)}
  let disposed = false;
  let t = 0;
  let lead = null; // the acting piece on the canvas in the last frame {id, x, y (px), ppu}

  function paint(c) {
    // name pill
    const [nx, ny] = [(c.slot % 2) * NAME.w, NAME.y + Math.floor(c.slot / 2) * NAME.h];
    ctx.clearRect(nx, ny, NAME.w, NAME.h);
    let size = 38;
    const text = c.label;
    ctx.font = `400 ${size}px ${FONT_DISPLAY}`;
    while (size > 20 && ctx.measureText(text).width > NAME.w - 44) ctx.font = `400 ${--size}px ${FONT_DISPLAY}`;
    const tw = ctx.measureText(text).width;
    const pw = Math.min(NAME.w - 8, tw + 38);
    c.nameW = pw + 8;
    ctx.beginPath();
    ctx.roundRect(nx + (NAME.w - pw) / 2, ny + 7, pw, 56, 28);
    ctx.fillStyle = c.color.main;
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 6;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = c.color.dark;
    ctx.strokeText(text, nx + NAME.w / 2, ny + 37);
    ctx.fillText(text, nx + NAME.w / 2, ny + 37);
    // balloon: dark rim, colour ring, white inside, tail
    const ox = (c.slot % COLS) * CELL.w;
    const oy = Math.floor(c.slot / COLS) * CELL.pin;
    ctx.save();
    ctx.clearRect(ox, oy, CELL.w, CELL.pin);
    ctx.beginPath();
    ctx.rect(ox, oy, CELL.w, CELL.pin);
    ctx.clip();
    const [x, y] = [ox + DISC.x, oy + DISC.y];
    const drop = (r, tail) => {
      ctx.beginPath();
      const a = 0.42;
      ctx.arc(x, y, r, Math.PI / 2 + a, Math.PI / 2 - a + Math.PI * 2);
      ctx.quadraticCurveTo(x + r * 0.16, y + r * 1.12, x, y + tail);
      ctx.quadraticCurveTo(x - r * 0.16, y + r * 1.12, x + Math.cos(Math.PI / 2 + a) * r, y + Math.sin(Math.PI / 2 + a) * r);
      ctx.closePath();
    };
    drop(DISC.r + 6, DISC.r + 72);
    ctx.fillStyle = c.color.dark;
    ctx.fill();
    drop(DISC.r, DISC.r + 58);
    ctx.fillStyle = c.color.main;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x, y, FACE_R + 5, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, FACE_R, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = c.color.light ?? '#eef6ff';
    ctx.fillRect(x - FACE_R, y - FACE_R, FACE_R * 2, FACE_R * 2);
    const face = c.faces[c.mood] ?? c.faces.neutral;
    if (face) {
      const s = FACE_R * 1.96;
      ctx.drawImage(face, x - s / 2, y - s / 2, s, s);
    }
    ctx.restore();
    // glossy arc on the ring
    ctx.beginPath();
    ctx.arc(x, y, (DISC.r + FACE_R) / 2 + 3, Math.PI * 1.1, Math.PI * 1.42);
    ctx.lineWidth = 9;
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(255,255,255,0.75)';
    ctx.stroke();
    ctx.restore();
    tex.needsUpdate = true;
  }

  /** Size of a name pill (px) over a pin `h` px high. */
  const pillOf = (h, c) => {
    const nh = clamp(h * 0.3, 20, 36);
    return { w: (nh * (c.nameW ?? 0)) / NAME.h, h: nh };
  };
  const v = new THREE.Vector3();
  const right = new THREE.Vector3();
  const up = new THREE.Vector3();
  const fwd = new THREE.Vector3();

  return {
    mesh,
    canvas,
    set(list) {
      const seen = new Set();
      list.slice(0, MAX).forEach((it, slot) => {
        seen.add(it.id);
        const label = `${String(it.name ?? '').replace(BIDI, '')}`;
        const color = it.color ?? { main: '#5236ff', dark: '#2a1c80', light: '#e8e4ff' };
        const lookKey = JSON.stringify(it.look ?? null);
        const key = `${slot}|${label}|${color.main}|${lookKey}`;
        let c = cells.get(it.id);
        if (!c) cells.set(it.id, (c = { t: Math.random() * 6, k: 0, m: 0, x: null, faces: {}, mood: 'neutral' }));
        c.isMe = !!it.isMe;
        if (c.key === key) return;
        const newFace = c.lookKey !== lookKey;
        Object.assign(c, { key, slot, label, color, lookKey });
        paint(c);
        fontsReady({ text: label }).then((ok) => ok && !disposed && cells.get(it.id) === c && paint(c));
        // the usual face at once, the others one after the other when there is time
        const load = async () => {
          for (const mood of PIN_MOODS) {
            const face = await portrait(it.look, meta, mood);
            if (disposed || c.lookKey !== lookKey) return;
            if (mood === 'neutral') c.faces = {}; // (the old look stays on until the new one is there)
            if (face) c.faces[mood] = face;
            if (c.mood === mood || mood === 'neutral') paint(c);
            await new Promise((r) => (typeof requestIdleCallback === 'function' ? requestIdleCallback(r, { timeout: 1500 }) : setTimeout(r, 60)));
          }
        };
        if (newFace) load();
      });
      for (const id of [...cells.keys()]) if (!seen.has(id)) cells.delete(id);
    },
    /** Lay the pins out for this frame (after the camera has moved). `items` y = where the tail points; `top` = px covered at the top edge,
     *  `solid` = boxes {x, y, w, h} (px) of the HUD: with `dodge` the pins move out of their way (the whole map), else a pin that would hang
     *  there is not shown (the close view: that piece stands under the HUD anyway); the acting piece always keeps its pin. `soft` = what the
     *  pins rather leave in sight (pinPack.js: figures, tiles ahead). */
    update(dt, { camera, width, height, items, reduced = false, boost = 1, top = 0, solid = [], soft = [], dodge = true }) {
      t += dt;
      camera.updateMatrixWorld();
      right.setFromMatrixColumn(camera.matrixWorld, 0);
      up.setFromMatrixColumn(camera.matrixWorld, 1);
      fwd.setFromMatrixColumn(camera.matrixWorld, 2); // towards the viewer
      const tan = Math.tan((camera.fov * Math.PI) / 360);
      const vis = [];
      for (const it of items) {
        const c = cells.get(it.id);
        if (c) c.head = null;
        if (!c || it.hidden) continue;
        v.set(it.x, it.y, it.z);
        const depth = -v.clone().applyMatrix4(camera.matrixWorldInverse).z;
        if (depth < 0.5) continue;
        const pxPerUnit = height / (2 * tan * depth);
        const bounce = it.current && !it.moving && !reduced ? Math.abs(Math.sin(t * 3.4)) : 0;
        c.k += ((it.current ? 1 : 0) - c.k) * (1 - Math.exp(-dt * 9));
        const mood = it.mood === 'joy' || it.mood === 'cry' ? it.mood : 'neutral';
        if (mood !== c.mood) {
          c.mood = mood;
          paint(c);
        }
        c.m += ((mood === 'neutral' ? 0 : 1) - c.m) * (1 - Math.exp(-dt * 12));
        const h = (pinPixels(1.5 * pxPerUnit, { canvasH: height }) * (1 - c.k) + pinPixels(1.5 * pxPerUnit, { current: true, canvasH: height }) * c.k) * (1 + bounce * 0.03) * (1 + c.m * MOOD_POP) * boost;
        const s = v.clone().project(camera);
        const [sx, sy] = [((s.x + 1) / 2) * width, ((1 - s.y) / 2) * height];
        Object.assign(c, { ppu: pxPerUnit, h, sx, width });
        const r = h * 0.38;
        const tag = !it.current && c.isMe && items.length <= NAMES_UPTO ? pillOf(h, c) : null; // (my other characters have their name on in the close view)
        const half = Math.max(r, (tag?.w ?? 0) / 2);
        const high = h + (tag?.h ?? 0);
        const under = !it.current && !dodge && (sy < top || sx < 0 || sx > width || sy - h > height || sy - h < top - r || solid.some((b) => sx + half > b.x && sx - half < b.x + b.w && sy - h * 0.25 > b.y && sy - high < b.y + b.h));
        if (c.ban && Math.hypot(sx - c.ban.x, sy - c.ban.y) > 26) c.ban = null; // (pushed under the HUD by its neighbours: away until the picture changes)
        const off = under || (!it.current && !dodge && c.ban);
        c.show = (c.show ?? (off ? 0 : 1)) + ((off ? 0 : 1) - (c.show ?? 1)) * (1 - Math.exp(-dt * 14));
        if (c.show < 0.05) continue;
        const k = h * c.show;
        vis.push({ c, it, depth, pxPerUnit, h: k, w: (k * CELL.w) / CELL.pin, sx, sy: sy - bounce * h * 0.12 });
      }
      const headAt = (DISC.r + 72) / CELL.pin; // height of the disc centre above the tail, in pin heights
      const named = (p) => p.it.current || (p.c.isMe && items.length <= NAMES_UPTO && (width >= NAMES_FROM || !dodge));
      const pill = (p) => {
        // (a pin that goes away takes its name with it)
        const q = pillOf(p.h / p.c.show, p.c);
        return { w: q.w * p.c.show, h: q.h * p.c.show };
      };
      const roomy = (q) => ({ w: q.w + 6, h: q.h + 4 }); // (a little air between two names, the acting pin bounces)
      // heads and names side by side; nothing covers the acting piece's car
      const m = vis.find((p) => p.it.current);
      lead = m ? { id: m.it.id, x: m.sx, y: m.sy, ppu: m.pxPerUnit } : null;
      // (close up only the acting pin moves out of the HUD's way: the others are away there)
      const boxes = solid.map((b) => ({ only: !dodge, x0: b.x, x1: b.x + b.w, y0: b.y, y1: b.y + b.h }));
      if (m) boxes.push({ lead: true, x0: m.sx - 0.6 * m.pxPerUnit, x1: m.sx + 0.6 * m.pxPerUnit, y0: m.sy, y1: m.sy + 1.5 * m.pxPerUnit });
      const pack = vis.map((p) => ({ id: p.it.id, moving: p.it.moving, x: p.sx, y: p.sy, r: (p.h * (DISC.r + 6)) / CELL.pin, up: p.h * headAt, name: named(p) ? roomy(pill(p)) : null, lead: !!p.it.current, was: p.c.off ?? null }));
      const heads = packPins(pack, { width, height, top, solid: boxes, soft });
      vis.forEach((p, i) => (p.c.off = pack[i].off));
      vis.forEach((p, i) => {
        const [x, y] = [heads[i].x - p.sx, p.sy - heads[i].y]; // from the piece, y up
        if (!dodge && !p.it.current && !p.c.ban) {
          const r = (p.h * (DISC.r + 6)) / CELL.pin;
          const tag = named(p) ? pill(p) : { w: 0, h: 0 };
          const [hw, y0] = [Math.max(r, tag.w / 2), heads[i].y - r - tag.h];
          const sunk = heads[i].y > p.sy - p.h * headAt + r * 0.3; // (the HUD pushed it down onto its own figure)
          if (sunk || y0 < 0 || solid.some((b) => heads[i].x + hw > b.x && heads[i].x - hw < b.x + b.w && heads[i].y + r > b.y && y0 < b.y + b.h)) p.c.ban = { x: p.sx, y: p.sy };
        }
        const k = p.c.x == null ? 1 : 1 - Math.exp(-dt * 12);
        p.c.x = (p.c.x ?? 0) + (x - (p.c.x ?? 0)) * k;
        p.c.y = (p.c.y ?? 0) + (y / p.h - (p.c.y ?? 0)) * k;
        const hy = p.c.y * p.h;
        p.tilt = clamp(Math.atan2(p.c.x, hy || 1), -MAX_TILT, MAX_TILT);
        // the balloon's tip: on the piece, or on the end of its string when the head had to float away
        p.tip = [p.c.x - Math.sin(p.tilt) * p.h * headAt, hy - Math.cos(p.tilt) * p.h * headAt];
        p.c.head = { x: p.sx + p.c.x, y: p.sy - hy, r: (p.h * (DISC.r + 6)) / CELL.pin, name: named(p) ? pill(p) : null };
      });
      // far ones first; the current player's pin is always in front
      vis.sort((a, b) => (a.it.current ? 1 : 0) - (b.it.current ? 1 : 0) || b.depth - a.depth);
      const P = geo.attributes.position;
      const U = geo.attributes.uv;
      let q = 0;
      // corners = screen offsets (px, y up) from the tail point → world at the pin's depth
      const quad = (p, corners, u0, u1, v0, v1) => {
        const k = 1 / p.pxPerUnit;
        const uv = [[u0, v1], [u1, v1], [u1, v0], [u0, v0]];
        corners.forEach(([x, y], n) => {
          v.set(p.it.x, p.it.y, p.it.z).addScaledVector(right, x * k).addScaledVector(up, y * k).addScaledVector(fwd, 0.02);
          P.setXYZ(q * 4 + n, v.x, v.y, v.z);
          U.setXY(q * 4 + n, uv[n][0] / canvas.width, 1 - uv[n][1] / canvas.height);
        });
        q++;
      };
      const baseOf = (p) => (p.it.current && !p.it.moving && !reduced ? Math.abs(Math.sin(t * 3.4)) * p.h * 0.12 : 0);
      const cellOf = (p) => [(p.c.slot % COLS) * CELL.w, Math.floor(p.c.slot / COLS) * CELL.pin];
      // all the strings first: they run behind every head, like a bunch of balloons
      for (const p of vis) {
        const base = baseOf(p);
        const [u, w0] = cellOf(p);
        const away = Math.hypot(...p.tip);
        if (away > 3) {
          // the string: a strip in the player's colour (a spot of the ring in the atlas)
          const [nx, ny] = [(-p.tip[1] / away) * STRING / 2, (p.tip[0] / away) * STRING / 2];
          const [tx, ty] = [p.tip[0], base + p.tip[1] + p.h * 0.02];
          const [cx, cy] = [u + DISC.x, w0 + DISC.y + (DISC.r + FACE_R) / 2 + 3];
          quad(p, [[nx, ny], [-nx, -ny], [tx - nx, ty - ny], [tx + nx, ty + ny]], cx - 2, cx + 2, cy - 2, cy + 2);
        }
      }
      for (const p of vis) {
        const base = baseOf(p);
        const [sn, cs] = [Math.sin(p.tilt), Math.cos(p.tilt)];
        const turn = (x, y) => [p.tip[0] + x * cs + y * sn, base + p.tip[1] + y * cs - x * sn];
        const w = p.w / 2;
        const [u, w0] = cellOf(p);
        quad(p, [turn(-w, 0), turn(w, 0), turn(w, p.h), turn(-w, p.h)], u + 1, u + CELL.w - 1, w0 + 1, w0 + CELL.pin - 1);
        if (Math.abs(p.tilt) > 0.04) {
          // the tail points at the piece, the face looks straight ahead: the round part once more, upright
          const e = p.h / CELL.pin;
          const [R, low] = [DISC.r + 6, (DISC.r + 6) * 0.93]; // (without the root of the tail)
          const [x, y] = [p.c.x, base + p.c.y * p.h];
          quad(p, [[x - R * e, y - low * e], [x + R * e, y - low * e], [x + R * e, y + R * e], [x - R * e, y + R * e]], u + DISC.x - R, u + DISC.x + R, w0 + DISC.y - R, w0 + DISC.y + low);
        }
        if (named(p)) {
          const nh = pill(p).h;
          const nw = pill(p).w / 2;
          const [hx, cy] = [p.c.x, base + p.c.y * p.h + (p.h * (DISC.r + 6)) / CELL.pin];
          const cx = nw * 2 < width - 12 ? clamp(hx, nw + 6 - p.sx, width - nw - 6 - p.sx) : hx; // the name never leaves the canvas
          const mid = (p.c.slot % 2) * NAME.w + NAME.w / 2;
          const top = NAME.y + Math.floor(p.c.slot / 2) * NAME.h;
          quad(p, [[cx - nw, cy], [cx + nw, cy], [cx + nw, cy + nh], [cx - nw, cy + nh]], mid - p.c.nameW / 2, mid + p.c.nameW / 2, top + 1, top + NAME.h - 1);
        }
      }
      geo.setDrawRange(0, q * 6);
      P.needsUpdate = true;
      U.needsUpdate = true;
      mesh.visible = q > 0;
    },
    /** A pin in the last frame: {ppu (px per world unit there), pin (its height in px), sx (px from the left), width (of the canvas), head
     *  ({x, y, r, name: {w, h}|null} on the canvas; null = not shown)}; null = not drawn yet. */
    sizeOf(id) {
      const c = cells.get(id);
      return c?.ppu ? { ppu: c.ppu, pin: c.h, sx: c.sx, width: c.width, head: c.head ?? null } : null;
    },
    /** Canvas boxes {x, y (centre), w, h, id} of every head and name pill of the last frame and of the acting piece: nothing else may be
     *  written there. */
    boxes() {
      const car = lead ? [{ id: lead.id, x: lead.x, y: lead.y + 0.75 * lead.ppu, w: 1.2 * lead.ppu, h: 1.5 * lead.ppu }] : [];
      return [...cells].flatMap(([id, { head: a }]) => (a ? [{ id, x: a.x, y: a.y, w: a.r * 2, h: a.r * 2 }, ...(a.name ? [{ id, x: a.x, y: a.y - a.r - a.name.h / 2, w: a.name.w, h: a.name.h }] : [])] : [])).concat(car);
    },
    /** The round face of a pin (its picture in the atlas): {image, x, y, r}, or null. */
    faceOf(id) {
      const c = cells.get(id);
      return c ? { image: canvas, x: (c.slot % COLS) * CELL.w + DISC.x, y: Math.floor(c.slot / COLS) * CELL.pin + DISC.y, r: DISC.r } : null;
    },
    /** Width : height of a character's name pill. */
    nameOf: (id) => (cells.get(id)?.nameW ?? 0) / NAME.h,
    /** Horizontal right axis / up axis of the last camera. */
    axes: { right, up },
    dispose() {
      disposed = true;
      mesh.removeFromParent();
      geo.dispose();
      mat.dispose();
      tex.dispose();
      cells.clear();
    },
  };
}
