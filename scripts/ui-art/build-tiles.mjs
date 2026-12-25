// Tile pictures: Fluent 3D objects (MIT) or our own drawings (objects.mjs) + our faces (faces.mjs) → white sticker outline, soft shadow, 256 px webp;
// full square faces for STOP tiles (red frame, lettering) and detours (cyan picture). Definitions = tile-defs.mjs.
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { sourceImage } from '../build-ui-assets.mjs';
import { STICKERS, PICTURES, STOPS } from './tile-defs.mjs';

const N = 512; // composition size
const svg = (body, w = N, h = w) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${w}" height="${h}" viewBox="0 0 ${N} ${N}">${body}</svg>`);

export async function emojiUris(dir, list) {
  const out = {};
  for (const e of list) {
    const p = sourceImage(dir, e);
    if (!p) throw new Error(`no 3D picture for ${e}`);
    out[e] = `data:image/png;base64,${(await sharp(p).png().toBuffer()).toString('base64')}`;
  }
  return out;
}

/** Recording pass: which emoji a drawing asks for. */
async function emojiUsed(draws) {
  const used = new Set();
  const ctx = { emoji: (e) => (used.add(e), ''), sticker: async () => Buffer.alloc(0) };
  for (const d of draws) await d(ctx);
  return used;
}

function makeCtx(uris) {
  return {
    /** Fluent 3D picture centred on (x, y), `size` px. */
    emoji: (e, { x = 256, y = 256, size = 400, rot = 0, flip = false, opacity = 1 } = {}) =>
      `<g transform="translate(${x} ${y}) rotate(${rot}) scale(${flip ? -1 : 1} 1)" opacity="${opacity}"><image href="${uris[e]}" x="${-size / 2}" y="${-size / 2}" width="${size}" height="${size}"/></g>`,
  };
}

/** Transparent art → white outline (`w` px at 512) + thin dark rim + soft shadow. @returns raw PNG buffer 512² */
async function sticker(body, { w = 15, rim = 'rgba(70,38,46,.55)' } = {}) {
  const art = await sharp(svg(body)).ensureAlpha().png().toBuffer();
  const alpha = await sharp(art).extractChannel('alpha').toBuffer();
  // grow the silhouette by r: blur then a steep ramp around a low threshold (round, antialiased)
  const grow = async (r) => {
    const { data, info } = await sharp(alpha).blur(r * 0.62).raw().toBuffer({ resolveWithObject: true });
    const out = Buffer.alloc(info.width * info.height);
    for (let i = 0; i < out.length; i++) out[i] = Math.max(0, Math.min(255, (data[i * info.channels] - 13) * 9));
    return { data: out, width: info.width, height: info.height };
  };
  const flat = async (mask, [r, g, b, a = 1]) => {
    const px = Buffer.alloc(mask.width * mask.height * 4);
    for (let i = 0; i < mask.data.length; i++) px.set([r, g, b, Math.round(mask.data[i] * a)], i * 4);
    return sharp(px, { raw: { width: mask.width, height: mask.height, channels: 4 } }).png().toBuffer();
  };
  const outer = await grow(w + 4);
  const white = await grow(w);
  const m = /(\d+),(\d+),(\d+),([\d.]+)/.exec(rim);
  const rimPng = await flat(outer, m ? [+m[1], +m[2], +m[3], +m[4]] : [70, 38, 46, 0.5]);
  const whitePng = await flat(white, [255, 255, 255]);
  const shadow = await sharp(await flat(outer, [60, 30, 50, 0.38])).blur(7).png().toBuffer();
  return sharp({ create: { width: N, height: N, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: await sharp(shadow).extract({ left: 0, top: 0, width: N, height: N - 10 }).toBuffer(), top: 10, left: 0 }, { input: rimPng }, { input: whitePng }, { input: art }])
    .png()
    .toBuffer();
}

export async function buildTiles({ emojiDir, out, only = null, log = console.log }) {
  fs.mkdirSync(out, { recursive: true });
  const draws = [...Object.values(STICKERS).map((d) => d.draw), ...Object.values(PICTURES).map((d) => d.draw), ...Object.values(STOPS).map((d) => d.draw)];
  const uris = await emojiUris(emojiDir, await emojiUsed(draws));
  const ctx = makeCtx(uris);
  let bytes = 0;
  let n = 0;
  const save = async (name, img, size, q) => {
    const buf = await img.resize(size, size, { kernel: 'lanczos3' }).webp({ quality: q, alphaQuality: 92, effort: 6 }).toBuffer();
    fs.writeFileSync(path.join(out, `${name}.webp`), buf);
    bytes += buf.length;
    n++;
  };
  const want = (id) => !only || only.includes(id);
  for (const [id, d] of Object.entries(STICKERS)) if (want(id)) await save(id, sharp(await sticker(d.draw(ctx), d)), 256, 88);
  for (const [id, d] of Object.entries(PICTURES)) if (want(`pic-${id}`)) await save(`pic-${id}`, sharp(svg(await d.draw({ ...ctx, sticker }), N)), 256, 86);
  for (const [id, d] of Object.entries(STOPS)) if (want(`stop-${id}`)) await save(`stop-${id}`, sharp(svg(d.draw(ctx), 768)), 384, 86);
  log(`tiles: ${n} files, ${(bytes / 1024).toFixed(0)} KB`);
}
