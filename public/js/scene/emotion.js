// Emoji / text popups around the balloon pins (engine `emotion` fields, SSE reactions, money and stat floats). Everything keeps a
// readable size on the screen in the close view and in the whole-map view.
import * as THREE from 'three';
import { canvasTexture, disposeSprite, glyphTexture, outlinedCanvas } from './sprites.js';
import { easeOutBack, clamp } from './math.js';

export const EMOTION_GLYPH = { joy: '😆', cry: '😭', angry: '😡', sweat: '😅', love: '😍', shock: '😱' };
/** Lettering of a float: gains are gold, losses the blue-violet of 나쁜 일. */
export const FLOAT_COLORS = { gain: '#ffd400', loss: '#8fb4ff', plain: '#ffffff' };

/**
 * @param {THREE.Scene} scene
 * @param {{ anchor: (charId) => ({x, y, z, ppu?, pin?}|null) }} opts  world position of a pin's tail; `ppu` = px per world unit
 *   there, `pin` = the pin's height in px (without them world-sized defaults are used)
 */
export function createEmotionLayer(scene, { anchor }) {
  const items = []; // { sprite, charId, t, dur, kind, aspect, px, own, slot }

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

  return {
    /** Speech bubble with an emoji (emotion id like 'joy' or any glyph / short text) beside the pin. */
    pop(charId, kindOrGlyph, { dur = 1.8 } = {}) {
      const glyph = EMOTION_GLYPH[kindOrGlyph] ?? kindOrGlyph;
      if (!glyph || !anchor(charId)) return;
      const tex = glyphTexture(String(glyph));
      add({ sprite: spriteOf(tex), charId, t: 0, dur, kind: 'pop', aspect: tex.userData?.aspect ?? 1, px: 58, slot: slotOf(charId, 'pop'), own: false });
    },
    /** Rising outlined lettering over the pin (e.g. '+50만원'). `big` 1 … 2 = more important. */
    float(charId, text, color = FLOAT_COLORS.gain, { big = 1 } = {}) {
      if (!anchor(charId)) return;
      const c = outlinedCanvas(text, { color, rim: null });
      add({ sprite: spriteOf(canvasTexture(c)), charId, t: 0, dur: 1.7, kind: 'float', aspect: c.width / c.height, px: 46 * big, slot: slotOf(charId, 'float'), own: true });
    },
    /** `k` = canvas scale of the px sizes (height / 720, clamped). */
    update(dt, { k = 1 } = {}) {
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
        const h = (it.px * k) / ppu;
        const grow = easeOutBack(clamp(it.t / (it.kind === 'pop' ? 0.24 : 0.18), 0, 1));
        const right = p.right ?? { x: 1, z: 0 };
        let side = 0;
        let up;
        if (it.kind === 'pop') {
          // to the right of the pin's face, the next ones above
          side = pin * 0.36 + (h * it.aspect) / 2;
          up = pin * 0.72 + it.slot * h * 1.02 + Math.min(q * 4, 1) * h * 0.12;
        } else up = pin * 1.28 + it.slot * h * 0.9 + (1 - (1 - q) ** 2) * h * 1.1;
        const v = p.up ?? { x: 0, y: 1, z: 0 };
        it.sprite.position.set(p.x + right.x * side + v.x * up, p.y + v.y * up, p.z + right.z * side + v.z * up);
        it.sprite.scale.set(h * it.aspect * grow, h * grow, 1);
        it.sprite.material.opacity = q > 0.78 ? 1 - (q - 0.78) / 0.22 : 1;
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
