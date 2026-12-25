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
 * Letterings on one screen (px; x, y = centre, y grows downwards; the most important first) moved apart: each goes up until it is clear
 * of the ones before it and of `blocks` (HUD parts, bubbles), or down when it would leave the free part of the canvas; none passes the
 * sides. → [{x, y}] centres
 */
export function spreadFloats(boxes, { width = Infinity, top = -Infinity, gap = 2, blocks = [] } = {}) {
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
  for (const b of boxes) {
    const x = b.w >= width ? width / 2 : clamp(b.x, b.w / 2, width - b.w / 2);
    let y = place(b, x, -1);
    if (y - b.h / 2 < top) y = place(b, x, 1);
    put.push({ x, y, w: b.w, h: b.h });
  }
  return put.slice(blocks.length).map(({ x, y }) => ({ x, y }));
}

/**
 * @param {THREE.Scene} scene
 * @param {{ anchor: (charId) => ({x, y, z, ppu?, pin?, sx?, sy?, width?, top?}|null), lead?: () => string }} opts  world position of a
 *   pin's tail; `ppu` = px per world unit there, `pin` = the pin's height in px (without them world-sized defaults are used), `sx, sy` =
 *   the tail on the screen, `width` / `top` = the free canvas; `lead` = the acting character; `blocks` = HUD boxes over the canvas ({x, y,
 *   w, h} from their top left corner)
 */
export function createEmotionLayer(scene, { anchor, lead = () => null, blocks = () => [] }) {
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

  /** Draw the counting amount again when its number changed. */
  function drawAmount(it) {
    const a = it.amount;
    const v = countAt(a.from, a.to, a.t);
    if (v === a.shown) return;
    a.shown = v;
    const c = outlinedCanvas(a.text(v), { color: v < 0 ? FLOAT_COLORS.loss : FLOAT_COLORS.gain, size: 64 });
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
        old.t = Math.min(old.t, 0.3);
        return;
      }
      add({ sprite: spriteOf(canvasTexture(outlinedCanvas(text(0)))), charId, t: 0, dur: AMOUNT.hold, kind: 'amount', aspect: 4, px: AMOUNT.px, slot: 0, own: true, amount: { from: 0, to: delta, t: 0, shown: null, text } });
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
        let side = 0;
        let up;
        if (it.kind === 'pop') {
          // to the right of the pin's face, the next ones above (to the left where the canvas ends)
          side = pin * 0.36 + (h * it.aspect) / 2;
          if (p.width && p.sx + (side + (h * it.aspect) / 2) * ppu > p.width - 4) side = -side;
          up = pin * 0.72 + it.slot * h * 1.02 + Math.min(q * 4, 1) * h * 0.12;
        } else if (it.amount) up = pin * 1.3 + h * 0.5;
        else up = pin * 1.28 + it.slot * h * 0.9 + (1 - (1 - q) ** 2) * h * 1.1;
        placed.push({ it, p, ppu, h, side, up, q, grow, mine });
      }
      // amounts and stat floats of several characters on one tile stand one over the other (the acting one's first)
      const texts = placed.filter((o) => o.it.kind !== 'pop' && o.p.width);
      texts.sort((a, b) => b.mine - a.mine || !!b.it.amount - !!a.it.amount);
      if (texts.length) {
        const { width, top } = texts[0].p;
        const inWay = blocks().map((b) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2, w: b.w, h: b.h }));
        for (const o of placed) if (o.it.kind === 'pop' && o.p.width) inWay.push({ x: o.p.sx + o.side * o.ppu, y: o.p.sy - o.up * o.ppu, w: o.h * o.ppu * o.it.aspect * 0.9, h: o.h * o.ppu * 0.9 });
        const at = spreadFloats(texts.map((o) => ({ x: o.p.sx + o.side * o.ppu, y: o.p.sy - o.up * o.ppu, w: o.h * o.ppu * (o.it.aspect - 0.3), h: o.h * o.ppu * 0.72 })), { width, top, blocks: inWay });
        texts.forEach((o, i) => {
          o.side = (at[i].x - o.p.sx) / o.ppu;
          o.up = (o.p.sy - at[i].y) / o.ppu;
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
