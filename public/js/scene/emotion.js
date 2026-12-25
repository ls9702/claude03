// Emoji / text popups around the balloon pins (engine `emotion` fields, SSE reactions, money and stat floats). Everything keeps a
// readable size on the screen in the close view and in the whole-map view.
import * as THREE from 'three';
import { canvasTexture, disposeSprite, glyphTexture, outlinedCanvas } from './sprites.js';
import { easeOutBack, clamp } from './math.js';

export const EMOTION_GLYPH = { joy: '😆', cry: '😭', angry: '😡', sweat: '😅', love: '😍', shock: '😱' };
/** Lettering of a float: gains are gold, losses red. */
export const FLOAT_COLORS = { gain: '#ffd400', loss: '#ff3f3f', plain: '#ffffff' };
/** The amount of a turn: lettering (px at k = 1; never below 0.9 of it), seconds it stands, seconds it counts. */
export const AMOUNT = { px: 80, hold: 1.5, count: 0.5 };
/** What the counting amount shows `t` seconds after it started from `from` towards `to` (whole 만원, exact at the end). */
export function countAt(from, to, t, sec = AMOUNT.count) {
  const k = clamp(t / sec, 0, 1);
  return k >= 1 ? to : Math.round(from + (to - from) * (1 - (1 - k) ** 2));
}

/** How much smaller the lettering of the others is than that of the acting piece (several get money at once: 명절 정산, 집들이 선물). */
export const OTHERS = { amount: 0.52, float: 0.72 };
/**
 * Letterings on one screen (px; x, y = centre, y grows downwards; the most important first) moved apart: each goes up until it is clear of
 * the ones before it and of `blocks` (HUD parts, faces, bubbles) — a little to the side when something is in the way up there, and down only
 * when nothing else is free; none passes the sides, the top or the `bottom` of the free canvas: where all is taken it gets smaller.
 * `was` of a box = {x, y, s} where it stood a moment ago: it stays there as long as nothing is in its way (no lettering wanders across others
 * because a neighbour is gone). → [{x, y, s}] centres and size (1 = as asked for)
 */
export function spreadFloats(boxes, { width = Infinity, top = -Infinity, bottom = Infinity, gap = 2, blocks = [] } = {}) {
  const put = [...blocks];
  const place = (b, x, dir) => {
    let y = dir < 0 ? b.y : Math.max(b.y, top + b.h / 2);
    for (let n = 0; n <= put.length; n++) {
      const q = put.find((o) => Math.abs(x - o.x) < (b.w + o.w) / 2 && Math.abs(y - o.y) < (b.h + o.h) / 2 + gap - 0.01);
      if (!q) break;
      y = q.y + dir * ((b.h + q.h) / 2 + gap);
    }
    return y;
  };
  const seat = (b) => {
    const mid = b.w >= width ? width / 2 : clamp(b.x, b.w / 2, width - b.w / 2);
    let best = null;
    for (let i = 0; i <= 20; i++) {
      const dx = (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 26;
      const x = mid + dx;
      if (i && (x - b.w / 2 < 0 || x + b.w / 2 > width)) continue;
      const side = Math.abs(dx) * 1.2;
      if (best && side >= best.cost) break;
      for (const dir of [-1, 1]) {
        const y = place(b, x, dir);
        const cost = side + Math.abs(y - b.y) + (dir > 0 && y > b.y ? 150 : 0);
        if (y - b.h / 2 >= top && y + b.h / 2 <= bottom && (!best || cost < best.cost)) best = { x, y, cost };
      }
    }
    return best;
  };
  const stays = ({ was, w, h }) => {
    if (!was) return null;
    const c = { x: was.x, y: was.y, w: w * was.s, h: h * was.s, s: was.s };
    const inside = c.x - c.w / 2 >= -1 && c.x + c.w / 2 <= width + 1 && c.y - c.h / 2 >= top - 1 && c.y + c.h / 2 <= bottom + 1;
    return inside && !put.some((o) => Math.abs(c.x - o.x) < (c.w + o.w) / 2 - 1 && Math.abs(c.y - o.y) < (c.h + o.h) / 2 - 1) ? c : null;
  };
  for (const b of boxes) {
    let got = stays(b);
    for (const s of got ? [] : [1, 0.8, 0.64, 0.52]) {
      const c = { ...b, w: b.w * s, h: b.h * s };
      const at = seat(c);
      if (!at) continue;
      got = { ...c, x: at.x, y: at.y, s };
      break;
    }
    const x = b.w >= width ? width / 2 : clamp(b.x, b.w / 2, width - b.w / 2);
    put.push(got ?? { x, y: b.y, w: b.w * 0.52, h: b.h * 0.52, s: 0.52 }); // (no room at all: small, over its own piece)
  }
  return put.slice(blocks.length).map(({ x, y, s }) => ({ x, y, s }));
}

/**
 * Where the bubble of a pin stands (pure; px, centres, y down): beside the face, else on its other side, higher up, over the name — the first
 * place that is on the canvas and free of `blocks` (pins, names, HUD, other bubbles); `prev` = its place so far (it does not jump about).
 * @param {{x, y, r, name?: {h}|null}} head  @param {{w, h}} b
 * @returns {{x, y, at: number}}
 */
export function popSpot(head, b, { width = Infinity, top = -Infinity, blocks = [], prev = -1 } = {}) {
  const dx = head.r * 0.94 + b.w / 2;
  const over = head.r + (head.name?.h ?? 0) + b.h / 2 + 2;
  const places = [[dx, -head.r * 0.1], [-dx, -head.r * 0.1], [dx, -head.r * 0.1 - b.h], [-dx, -head.r * 0.1 - b.h], [0, -over], [dx * 0.8, -over], [-dx * 0.8, -over], [0, -over - b.h], [dx, -over - b.h], [-dx, -over - b.h]];
  const cost = ([ox, oy]) => {
    const [x, y] = [head.x + ox, head.y + oy];
    if (x - b.w / 2 < 0 || x + b.w / 2 > width || y - b.h / 2 < top) return 9;
    return blocks.filter((o) => Math.abs(x - o.x) < (b.w + o.w) / 2 - 2 && Math.abs(y - o.y) < (b.h + o.h) / 2 - 2).length;
  };
  // (it keeps its place, but goes back beside the face as soon as it can: the amounts stand over the name)
  if (prev >= 0 && !cost(places[prev]) && (prev < 4 || places.slice(0, 4).every(cost))) return { x: head.x + places[prev][0], y: head.y + places[prev][1], at: prev };
  let best = 0;
  let least = Infinity;
  places.forEach((q, i) => {
    const c = cost(q);
    if (c < least) [best, least] = [i, c];
  });
  return { x: head.x + places[best][0], y: head.y + places[best][1], at: best };
}

/**
 * @param {THREE.Scene} scene
 * @param {{ anchor: (charId) => ({x, y, z, ppu?, pin?, sx?, sy?, width?, top?}|null), lead?: () => string }} opts  world position of a
 *   pin's tail; `ppu` = px per world unit there, `pin` = the pin's height in px (without them world-sized defaults are used), `sx, sy` =
 *   the tail on the screen, `head` = the pin's face there ({x, y, r, name}), `width` / `top` = the free canvas; `lead` = the acting
 *   character; `blocks` = HUD boxes over the canvas ({x, y, w, h} from their top left corner); `pins` = boxes of the heads and names
 *   ({id, x, y, w, h}, centres); `figures` = heads of the figures (no amount over them); `face` = the round face of a pin ({image, x, y, r}): it stands before an amount of anyone but the lead
 */
export function createEmotionLayer(scene, { anchor, lead = () => null, blocks = () => [], pins = () => [], figures = () => [], face = () => null }) {
  const items = []; // { sprite, charId, t, dur, kind, aspect, px, own, slot, amount?: {from, to, t, shown, text(v)} }

  const slotOf = (charId, kind) => {
    const used = new Set(items.filter((i) => i.charId === charId && i.kind === kind && i.t < 1).map((i) => i.slot));
    let n = 0;
    while (used.has(n)) n++;
    return n;
  };
  function remove(item) {
    const i = items.indexOf(item);
    if (i >= 0) items.splice(i, 1);
    item.sprite.removeFromParent();
    if (item.own) disposeSprite(item.sprite);
    else item.sprite.material.dispose();
  }
  function add(item) {
    item.sprite.renderOrder = item.kind === 'pop' ? 30 : 31;
    item.sprite.visible = false; // placed by the next update
    items.push(item);
    scene.add(item.sprite);
    if (items.length > 40) remove(items[0]);
  }
  const spriteOf = (tex) => new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, fog: false, toneMapped: false }));

  /** … and goes over to a new place in a moment (the counting number grows, a neighbour's fades out). */
  function glide(o, at, dt) {
    const to = { x: at.x - o.p.sx, y: o.p.sy - at.y };
    const k = o.it.off ? 1 - Math.exp(-dt * 16) : 1;
    const was = o.it.off ?? to;
    o.it.off = { x: was.x + (to.x - was.x) * k, y: was.y + (to.y - was.y) * k };
    o.side = o.it.off.x / o.ppu;
    o.up = o.it.off.y / o.ppu;
  }
  /** Whose amount? Everybody's but the acting piece's starts with a face (several are paid at once: 명절 정산, 집들이 선물). */
  function withFace(c, charId) {
    const f = charId === lead() ? null : face(charId);
    if (!f) return c;
    const s = Math.round(c.height * 0.8);
    const out = document.createElement('canvas');
    out.height = c.height;
    out.width = c.width + s - 8;
    const ctx = out.getContext('2d');
    ctx.save();
    ctx.beginPath();
    ctx.arc(s / 2 + 2, c.height / 2, s / 2, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(f.image, f.x - f.r, f.y - f.r, f.r * 2, f.r * 2, 2, (c.height - s) / 2, s, s);
    ctx.restore();
    ctx.drawImage(c, s - 8, 0);
    return out;
  }
  /** Width : height of the finished amount: its place is chosen for that, the number only grows into it. */
  function wideOf(text, charId) {
    const c = withFace(outlinedCanvas(text, { size: 64 }), charId);
    return c.width / c.height;
  }
  /** Draw the counting amount again when its number changed. */
  function drawAmount(it) {
    const a = it.amount;
    const v = countAt(a.from, a.to, a.t);
    if (v === a.shown) return;
    a.shown = v;
    const c = withFace(outlinedCanvas(a.text(v), { color: v < 0 ? FLOAT_COLORS.loss : FLOAT_COLORS.gain, size: 64 }), it.charId);
    const m = it.sprite.material;
    m.map?.dispose();
    m.map = canvasTexture(c);
    it.aspect = c.width / c.height;
  }

  return {
    /** Speech bubble with an emoji (emotion id like 'joy' or any glyph / short text) beside the pin. */
    pop(charId, kindOrGlyph, { dur = 1.8 } = {}) {
      const glyph = EMOTION_GLYPH[kindOrGlyph] ?? kindOrGlyph;
      if (!glyph || !anchor(charId)) return;
      const same = items.find((i) => i.glyph === glyph && i.charId === charId && i.t < i.dur); // 💵 STOP + 💵 월급: one bubble that stays longer
      if (same) {
        same.dur = Math.max(same.dur, same.t + dur);
        return;
      }
      const tex = glyphTexture(String(glyph));
      add({ sprite: spriteOf(tex), charId, glyph, t: 0, dur, kind: 'pop', aspect: tex.userData?.aspect ?? 1, px: 58, slot: slotOf(charId, 'pop'), own: false });
    },
    /** Rising outlined lettering over the pin (e.g. '+50만원'). `big` 1 … 2 = more important. */
    float(charId, text, color = FLOAT_COLORS.gain, { big = 1 } = {}) {
      if (!anchor(charId)) return;
      const c = outlinedCanvas(text, { color, rim: null });
      add({ sprite: spriteOf(canvasTexture(c)), charId, t: 0, dur: 1.7, kind: 'float', aspect: c.width / c.height, px: 46 * big, slot: slotOf(charId, 'float'), own: true });
    },
    /**
     * The money of this moment as ONE big number over the pin, counting up from 0; more money for the same character while it stands
     * goes on counting from there (월급 + 단짝 생활비 + 용돈 = one amount). `text(v)` words a value.
     */
    amount(charId, delta, text) {
      if (!anchor(charId) || !delta) return;
      const old = items.find((i) => i.amount && i.charId === charId && i.t < i.dur - 0.2);
      if (old) {
        old.amount = { ...old.amount, from: old.amount.shown, to: old.amount.to + delta, t: 0, text };
        old.wide = Math.max(old.wide, wideOf(text(old.amount.to), charId));
        old.t = Math.min(old.t, 0.3);
        return;
      }
      add({ sprite: spriteOf(canvasTexture(outlinedCanvas(text(0)))), charId, t: 0, dur: AMOUNT.hold, kind: 'amount', aspect: 4, wide: wideOf(text(delta), charId), px: AMOUNT.px, slot: 0, own: true, amount: { from: 0, to: delta, t: 0, shown: null, text } });
    },
    /** `k` = canvas scale of the px sizes (height / 720, clamped). */
    update(dt, { k = 1 } = {}) {
      const who = lead();
      const placed = [];
      for (const it of [...items]) {
        it.t += dt;
        const q = it.t / it.dur;
        const p = q < 1 ? anchor(it.charId) : null;
        if (!p) {
          remove(it);
          continue;
        }
        const ppu = p.ppu || 45;
        const pin = (p.pin || 90) / ppu;
        if (it.amount) {
          it.amount.t += dt;
          drawAmount(it);
        }
        const mine = it.kind === 'pop' || !who || it.charId === who;
        const h = (it.px * (it.amount ? Math.max(0.9, k) : k) * (mine ? 1 : OTHERS[it.kind])) / ppu;
        const grow = easeOutBack(clamp(it.t / (it.kind === 'pop' ? 0.24 : 0.18), 0, 1));
        // from the tail of the pin (world units): over the head and its name; the bubbles find their place below. A piece whose pin is put
        // away (a crowd on one tile) keeps the place of its head
        p.head ??= p.width ? { x: p.sx, y: p.sy - pin * ppu * 0.62, r: pin * ppu * 0.3, name: null } : null;
        const side = p.head && it.kind !== 'pop' ? (p.head.x - p.sx) / ppu : 0;
        let up = p.head ? (p.sy - p.head.y + p.head.r + (p.head.name?.h ?? 0) + 3) / ppu : pin * 1.28;
        if (it.kind === 'pop') up = pin * 0.72 + it.slot * h * 1.02;
        else if (it.amount) up += h * 0.42;
        else up += h * 0.42 + it.slot * h * 0.9 + (1 - (1 - q) ** 2) * h * 0.6;
        placed.push({ it, p, ppu, h, side: it.kind === 'pop' ? pin * 0.36 + (h * it.aspect) / 2 : side, up, q, grow, mine });
      }
      // nothing covers a face, a name, the HUD or another popup: bubbles first (beside their face), then the letterings, the acting one's first,
      // one over the other when several stand on one tile
      const near = placed.filter((o) => o.p.width);
      if (near.length) {
        const { width, top, bottom } = near[0].p;
        const hud = blocks().map((b) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2, w: b.w, h: b.h }));
        const inWay = [...hud, ...pins()];
        for (const o of near) {
          if (o.it.kind !== 'pop' || !o.p.head) continue;
          const b = { w: o.h * o.ppu * o.it.aspect * 0.92, h: o.h * o.ppu * 0.92 };
          const at = popSpot(o.p.head, b, { width, top, blocks: inWay, prev: o.it.at ?? -1 });
          o.it.at = at.at;
          glide(o, at, dt);
          inWay.push({ x: at.x, y: at.y, ...b });
        }
        const texts = near.filter((o) => o.it.kind !== 'pop').sort((a, b) => b.mine - a.mine || !!b.it.amount - !!a.it.amount);
        const at = spreadFloats(texts.map((o) => ({ x: o.p.sx + o.side * o.ppu, y: o.p.sy - o.up * o.ppu, w: o.h * o.ppu * ((o.it.wide ?? o.it.aspect) - 0.16), h: o.h * o.ppu * 0.84, was: o.it.amount && o.it.stood ? { x: o.p.sx + o.it.stood.x, y: o.p.sy + o.it.stood.y, s: o.it.stood.s } : null })), { width, top, bottom, blocks: [...inWay, ...figures()] });
        texts.forEach((o, i) => {
          glide(o, at[i], dt);
          if (o.it.amount) o.it.stood = { x: at[i].x - o.p.sx, y: at[i].y - o.p.sy, s: at[i].s };
          o.it.size = Math.min(o.it.size ?? 1, at[i].s); // (once made smaller it stays so)
          o.h *= o.it.size;
        });
      }
      for (const { it, p, h, side, up, q, grow } of placed) {
        const right = p.right ?? { x: 1, z: 0 };
        const v = p.up ?? { x: 0, y: 1, z: 0 };
        it.sprite.position.set(p.x + right.x * side + v.x * up, p.y + v.y * up, p.z + right.z * side + v.z * up);
        it.sprite.scale.set(h * it.aspect * grow, h * grow, 1);
        const fade = it.amount ? 0.88 : 0.78;
        it.sprite.material.opacity = q > fade ? 1 - (q - fade) / (1 - fade) : 1;
        it.sprite.visible = true;
      }
    },
    clear() {
      for (const it of [...items]) remove(it);
    },
    get count() {
      return items.length;
    },
  };
}

/** Throttle helper: true when `key` has not fired within `ms` (per-layer memory). */
export function createThrottle(ms = 900, now = () => performance.now()) {
  const last = new Map();
  return (key) => {
    const t = now();
    if (t - (last.get(key) ?? -Infinity) < ms) return false;
    last.set(key, t);
    return true;
  };
}
