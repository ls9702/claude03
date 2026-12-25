// Canvas-text sprites / glyph textures shared by the 3D board modules.
import * as THREE from 'three';
import { COLORS, FONT_DISPLAY, FONT_IMPACT, FONT_UI, fontsReady } from '../shared/theme.js';

/** Body font of every canvas label (theme.js; the emoji face in it only holds emoji, never the space glyph). */
export const FONT_STACK = FONT_UI;

export function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

/** Canvas text never carries bidi controls (a name with U+202E would mirror the tag, A10). */
const BIDI = /[\u202A-\u202E\u2066-\u2069\u200E\u200F\u061C]/g;
/** Pill-shaped text label on a canvas. */
export function textCanvas(rawText, { size = 40, weight = 800, font: face = FONT_STACK, color = '#2d2a32', bg = 'rgba(255,255,255,0.94)', pad = 16, border = null, borderWidth = 5 } = {}) {
  const text = String(rawText ?? '').replace(BIDI, '');
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d');
  const font = `${weight} ${size}px ${face}`;
  ctx.font = font;
  const w = Math.ceil(ctx.measureText(text).width) + pad * 2;
  const h = Math.ceil(size * 1.5) + pad;
  c.width = w;
  c.height = h;
  ctx.font = font;
  if (bg) {
    ctx.fillStyle = bg;
    roundRect(ctx, 0, 0, w, h, h / 2);
    ctx.fill();
  }
  if (border) {
    ctx.lineWidth = borderWidth;
    ctx.strokeStyle = border;
    roundRect(ctx, borderWidth / 2, borderWidth / 2, w - borderWidth, h - borderWidth, h / 2);
    ctx.stroke();
  }
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, w / 2, h / 2 + size * 0.05);
  return c;
}

export function canvasTexture(canvas) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  return tex;
}

/**
 * Billboard text sprite. `height` = world height of the label.
 * Always drawn on top (no depth test) so name tags / signs stay readable.
 */
export function makeTextSprite(text, { height = 0.6, depthTest = false, renderOrder = 20, ...opts } = {}) {
  const c = textCanvas(text, opts);
  const tex = canvasTexture(c);
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest, depthWrite: false });
  const sp = new THREE.Sprite(mat);
  sp.scale.set((height * c.width) / c.height, height, 1);
  sp.renderOrder = renderOrder;
  sp.userData.aspect = c.width / c.height;
  sp.userData.baseHeight = height;
  // the web font may arrive later: draw the label again with it (keeping the scale somebody may have changed meanwhile)
  fontsReady({ text: String(text ?? '') }).then((ok) => {
    if (!ok || sp.userData.disposed) return;
    const next = textCanvas(text, opts);
    if (next.width === c.width && next.height === c.height) {
      c.getContext('2d').clearRect(0, 0, c.width, c.height);
      c.getContext('2d').drawImage(next, 0, 0);
      tex.needsUpdate = true;
      return;
    }
    const k = next.width / next.height / sp.userData.aspect;
    const fresh = canvasTexture(next);
    if (mat.map === tex) mat.map = fresh;
    tex.dispose();
    sp.scale.x *= k;
    sp.userData.aspect = next.width / next.height;
  });
  return sp;
}

export function disposeSprite(sp) {
  sp.userData.disposed = true;
  sp.material.map?.dispose();
  sp.material.dispose();
}

/** Cached texture with a glyph (emoji or short text) in a white speech bubble with a dark rim. */
const glyphCache = new Map();
export function glyphTexture(glyph, { bubble = true } = {}) {
  const key = `${glyph}|${bubble}`;
  if (glyphCache.has(key)) return glyphCache.get(key);
  const text = String(glyph).replace(BIDI, '');
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d');
  const short = [...text].length <= 2;
  const font = `400 ${short ? 82 : 58}px ${FONT_DISPLAY}`;
  ctx.font = font;
  const W = Math.max(136, Math.ceil(ctx.measureText(text).width + (short ? 48 : 60)));
  c.width = W;
  c.height = 136;
  const draw = () => {
    ctx.clearRect(0, 0, W, 136);
    if (bubble) {
      const outline = (g) => {
        roundRect(ctx, 6 - g, 6 - g, W - 12 + g * 2, 106 + g * 2, 53 + g);
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(W / 2 - 17 - g, 104);
        ctx.lineTo(W / 2, 128 + g * 1.4);
        ctx.lineTo(W / 2 + 17 + g, 104);
        ctx.fill();
      };
      ctx.fillStyle = COLORS.dark;
      outline(5);
      ctx.fillStyle = '#ffffff';
      outline(0);
    }
    ctx.font = font;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = COLORS.ink;
    ctx.fillText(text, W / 2, short ? 62 : 61, W - 28);
  };
  draw();
  const tex = canvasTexture(c);
  tex.userData = { aspect: W / 136 };
  glyphCache.set(key, tex);
  fontsReady({ text }).then((ok) => {
    if (!ok) return;
    draw();
    tex.needsUpdate = true;
  });
  return tex;
}

/** Outlined lettering without a box (money, stats, 「대박!」): fat fill, white rim, dark outer stroke. */
export function outlinedCanvas(rawText, { size = 72, color = '#ffd400', rim = '#ffffff', stroke = COLORS.dark, strokeWidth = 0.36, font = FONT_IMPACT } = {}) {
  const text = String(rawText ?? '').replace(BIDI, '');
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d');
  const face = `400 ${size}px ${font}`;
  ctx.font = face;
  const pad = Math.ceil(size * 0.3);
  c.width = Math.ceil(ctx.measureText(text).width) + pad * 2;
  c.height = Math.ceil(size * 1.3) + pad;
  ctx.font = face;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  const [x, y] = [c.width / 2, c.height / 2 + size * 0.04];
  ctx.lineWidth = size * strokeWidth;
  ctx.strokeStyle = stroke;
  ctx.strokeText(text, x, y);
  if (rim) {
    ctx.lineWidth = size * 0.17;
    ctx.strokeStyle = rim;
    ctx.strokeText(text, x, y);
  }
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
  return c;
}

/** Does this browser draw color emoji on canvas? (else icon atlases fall back to text) */
let emojiOk = null;
export function canvasHasEmoji() {
  if (emojiOk != null) return emojiOk;
  try {
    const c = document.createElement('canvas');
    c.width = c.height = 32;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.font = `28px ${FONT_STACK}`;
    ctx.textBaseline = 'middle';
    ctx.fillText('💰', 2, 16);
    const d = ctx.getImageData(0, 0, 32, 32).data;
    emojiOk = false;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] > 0 && (Math.abs(d[i] - d[i + 1]) > 30 || Math.abs(d[i + 1] - d[i + 2]) > 30)) {
        emojiOk = true;
        break;
      }
    }
  } catch {
    emojiOk = false;
  }
  return emojiOk;
}
