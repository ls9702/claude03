// Tile art: "kawaii object" pictures (public/assets/tiles/*.webp, built by scripts/build-ui-assets.mjs --tiles) and everything that
// needs them: the 3D board atlas, the 2D board, the tile intro card of a cut-in, notices. See `TILE_FAMILY` for the ids.
//
//   tileFace('job', {world: 'chiikawa'})                 → {url, kind, family, color, edge, label, …}
//   const atlas = createTileAtlas({entries, world, cell, onUpdate}); atlas.canvas / atlas.cellOf(key) / await atlas.ready
//   tileHtml('money', {text: '+30', size: 72})           → 2D board tile / legend chip
//   tileIntroHtml('salary', {sub: '월급이 들어와요!'})      → pattern-less intro card (label pill + flipping tile)
//
// Three file kinds: `<id>.webp` transparent sticker 256², `pic-<id>.webp` full cyan square picture 256² (detours), `stop-<id>.webp`
// full tile 384² with the thick red frame and lettering (STOP family). User-made icons (asset studio `icon-<type>`) win when they
// were accepted after the Chiikawa restyle (USER_ART_SINCE).
import { findAsset } from '../assets.js';
import { findTileIcon } from '../scene/tileIcons.js';
import { FONT_DISPLAY, mixHex, toneId } from '../shared/theme.js';

export const TILE_BASE = '/assets/tiles/';
/** Older accepted icons are in the previous (anime) style: ignored. `/api/assets` urls carry ?v=<YYYYMMDDhhmmss>. */
export const USER_ART_SINCE = 20261016000000;

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const url = (f) => `${TILE_BASE}${f}.webp`;

const STOP_RED = '#e8202a';
const CYAN = '#25c2ec';
/** type → [kind, tone, colour, Korean tile name, picture id] */
const DEF = {
  start: ['stop', 'neutral', STOP_RED, '출발', 'start'],
  salary: ['stop', 'great', STOP_RED, '월급날', 'salary'],
  stop: ['stop', 'neutral', STOP_RED, '갈림길', 'stop'],
  island: ['stop', 'treasure', STOP_RED, '한방역전섬', 'island'],
  goal: ['stop', 'result', STOP_RED, '골인', 'goal'],
  money: ['normal', 'great', '#ff9d1e', '돈', 'money'],
  loss: ['normal', 'bad', '#8f82ea', '지출', 'loss'],
  event: ['normal', 'good', '#ffd400', '이벤트', 'event'],
  heart: ['normal', 'love', '#f268dc', '하트', 'heart'],
  job: ['normal', 'career', '#2ee0bd', '직업', 'job'],
  habit: ['normal', 'good', '#8fdc4a', '습관', 'habit'],
  card: ['normal', 'neutral', '#4aa3ff', '카드', 'card'],
  shop: ['normal', 'treasure', '#ff8272', '상점', 'shop'],
  treasure: ['normal', 'treasure', '#f5b301', '보물', 'treasure'],
  house: ['normal', 'treasure', '#a3dc3d', '집', 'house'],
  contest: ['normal', 'result', '#3f74f0', '대회', 'contest'],
  auction: ['normal', 'treasure', '#5cc6f5', '경매', 'auction'],
  merge: ['normal', 'neutral', '#b9c6ea', '합류', 'merge'],
  pass: ['detour', 'good', CYAN, '찬스 광장', 'pass'],
  hometown: ['detour', 'good', CYAN, '고향', 'hometown'],
  temple: ['detour', 'good', CYAN, '산사', 'temple'],
  jeju: ['detour', 'love', CYAN, '제주', 'jeju'],
  reversal: ['detour', 'treasure', '#ff6f8c', '인생역전', 'reversal'],
  hunt: ['detour', 'career', '#1fb0bb', '토벌', 'hunt'],
  weed: ['detour', 'good', CYAN, '풀뽑기', 'weed'],
  // moments that are not board tiles but use the same intro card / picture
  club: ['notice', 'good', '#8fdc4a', '동아리', 'club'],
  exam: ['notice', 'neutral', '#4aa3ff', '수능', 'exam'],
  news: ['notice', 'neutral', '#35b8f2', '뉴스', 'news'],
  holiday: ['notice', 'holiday', '#ff5a4d', '명절', 'holiday'],
  lotto: ['notice', 'treasure', '#f5b301', '복권', 'lotto'],
  gift: ['notice', 'love', '#f268dc', '선물', 'gift'],
  graduate: ['notice', 'career', '#2ee0bd', '졸업', 'graduate'],
};
/** Pictures that differ in a world. */
const WORLD_PICTURE = { chiikawa: { job: 'job-chiikawa', treasure: 'treasure-chiikawa', house: 'house-chiikawa' } };
/** Tile names that differ in a world (the content does too). */
const WORLD_LABEL = { chiikawa: { auction: '벼룩시장', lotto: '쿠지' } };

/**
 * type → {type, kind: 'normal'|'stop'|'detour'|'notice', family: tone id, color, edge (darker side colour), label, faceUrl (transparent
 * sticker), stopUrl? (whole red STOP tile), picUrl? (whole cyan picture)}.
 */
export const TILE_FAMILY = Object.freeze(
  Object.fromEntries(
    Object.entries(DEF).map(([type, [kind, family, color, label, id]]) => [
      type,
      Object.freeze({
        type,
        kind,
        family: toneId(family),
        color,
        edge: mixHex(color, '#2a1420', 0.38),
        label,
        faceUrl: url(id),
        ...(kind === 'stop' ? { stopUrl: url(`stop-${id}`) } : {}),
        ...(kind === 'detour' ? { picUrl: url(`pic-${id}`) } : {}),
      }),
    ]),
  ),
);
export const TILE_TYPES = Object.freeze(Object.keys(TILE_FAMILY).filter((t) => TILE_FAMILY[t].kind !== 'notice'));
const UNKNOWN = Object.freeze({ type: 'event', kind: 'normal', family: 'neutral', color: '#35b8f2', edge: mixHex('#35b8f2', '#2a1420', 0.38), label: '칸', faceUrl: url('event') });

/** Accepted asset-studio icon of the type in the CURRENT style, else null. */
export function userTileIcon(type, { world = null, find = findAsset } = {}) {
  const recent = (q) => {
    const a = find(q);
    const v = Number(/[?&]v=(\d{14})/.exec(a?.url ?? '')?.[1] ?? 0);
    return v >= USER_ART_SINCE ? a : null;
  };
  return findTileIcon(type, { world, find: recent });
}

/**
 * Everything a renderer needs to draw a tile type in a world.
 * @returns {{type, kind, family, color, edge, label, url: string, faceUrl: string, full: boolean, user: boolean}}
 *   `url` = the best picture: `full: true` → covers the whole square tile (STOP / detour), else a transparent object to put on `color`.
 *   `faceUrl` = always the transparent object (badges, intro, chips).
 */
export function tileFace(type, { world = null, find = findAsset } = {}) {
  const f = TILE_FAMILY[type] ?? UNKNOWN;
  const pic = WORLD_PICTURE[world]?.[type];
  const label = WORLD_LABEL[world]?.[type] ?? f.label;
  const user = f.kind === 'stop' ? null : userTileIcon(type, { world, find });
  const faceUrl = user?.url ?? (pic ? url(pic) : f.faceUrl);
  const whole = user ? null : f.stopUrl ?? f.picUrl ?? null;
  return { type, kind: f.kind, family: f.family, color: f.color, edge: f.edge, label, url: whole ?? faceUrl, faceUrl, full: Boolean(whole), user: Boolean(user) };
}

// ---- html ------------------------------------------------------------------------------------------------------------------------------------

/**
 * One tile as html (2D board, legends, chips): `.gx-tile` in theme.css. `text` = the money amount etc.; `size` = css px (omit → fills its box).
 */
export function tileHtml(type, { world = null, text = '', size = null, cls = '', title = null, find = findAsset } = {}) {
  const f = tileFace(type, { world, find });
  const style = `--tc:${f.color};--te:${f.edge}${size ? `;--ts:${Number(size)}px` : ''}`;
  return `<span class="gx-tile k-${f.kind}${f.full ? ' full' : ''}${text ? ' has-text' : ''}${cls ? ` ${esc(cls)}` : ''}" data-tile="${esc(type)}" style="${style}"${title ? ` title="${esc(title)}"` : ''}><img src="${esc(f.url)}" alt="${esc(f.label)}" draggable="false" decoding="async">${text ? `<b>${esc(text)}</b>` : ''}</span>`;
}

/** `「월급날」`, `「이벤트 칸」` — the name on the intro pill. */
export function tileTitle(type, { world = null, label = null } = {}) {
  const l = label ?? tileFace(type, { world, find: () => null }).label;
  const k = TILE_FAMILY[type]?.kind;
  return k === 'normal' && !/[칸장회매]$/.test(l) ? `${l} 칸` : l;
}

/**
 * Tile intro card (700–900 ms before a cut-in): put it into a `.gx-pattern[data-tone]` layer. The outer element carries `data-tone`.
 */
export function tileIntroHtml(type, { world = null, label = null, sub = '', find = findAsset } = {}) {
  const f = tileFace(type, { world, find });
  return `<div class="gx-intro k-${f.kind}" data-tile="${esc(type)}" data-tone="${f.family}"><span class="gx-intro-label">${esc(tileTitle(type, { world, label }))}</span><span class="gx-intro-card">${tileHtml(type, { world, find })}</span>${sub ? `<span class="gx-intro-sub">${esc(sub)}</span>` : ''}</div>`;
}

// ---- canvas ----------------------------------------------------------------------------------------------------------------------------------

const IMAGES = new Map(); // url → Promise<HTMLImageElement|null>
/** Cached image loader (null when it fails). */
export function tileImage(src) {
  if (!src || typeof Image === 'undefined') return Promise.resolve(null);
  if (!IMAGES.has(src)) {
    IMAGES.set(
      src,
      new Promise((resolve) => {
        const img = new Image();
        img.decoding = 'async';
        img.onload = () => resolve(img);
        img.onerror = () => {
          IMAGES.delete(src);
          resolve(null);
        };
        img.src = src;
      }),
    );
  }
  return IMAGES.get(src);
}
/** Warm the pictures of some types (resolves when all are decoded or failed). */
export const preloadTiles = (types = TILE_TYPES, { world = null } = {}) => Promise.all(types.map((t) => tileImage(tileFace(t, { world }).url)));

/**
 * Paint one square tile face at (x, y, s): family colour with a soft light, the picture, the amount in outlined digits.
 * @param {CanvasRenderingContext2D} ctx
 * @param {{img?: CanvasImageSource|null, text?: string, bg?: boolean, glyph?: string}} o  bg false → only the object (transparent sticker)
 */
export function drawTileFace(ctx, face, x, y, s, { img = null, text = '', bg = true, glyph = '' } = {}) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, s, s);
  ctx.clip();
  if (bg) {
    ctx.fillStyle = face.color;
    ctx.fillRect(x, y, s, s);
    if (!face.full) {
      const g = ctx.createRadialGradient(x + s * 0.5, y + s * 0.44, s * 0.05, x + s * 0.5, y + s * 0.5, s * 0.72);
      g.addColorStop(0, 'rgba(255,255,255,0.5)');
      g.addColorStop(0.55, 'rgba(255,255,255,0.12)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x, y, s, s);
    }
  }
  const small = text && !face.full;
  if (img) {
    if (face.full && bg) ctx.drawImage(img, x, y, s, s);
    else {
      const k = small ? 0.8 : 0.94;
      ctx.drawImage(img, x + (s * (1 - k)) / 2, y + (small ? s * 0.01 : (s * (1 - k)) / 2), s * k, s * k);
    }
  } else if (glyph) {
    ctx.font = `${Math.round(s * 0.5)}px ${FONT_DISPLAY}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#fff';
    ctx.fillText(glyph, x + s / 2, y + s * (small ? 0.42 : 0.52));
  }
  if (text) {
    let px = Math.round(s * 0.25);
    ctx.font = `${px}px ${FONT_DISPLAY}`;
    const w = ctx.measureText(text).width;
    if (w > s * 0.9) {
      px = Math.floor((px * s * 0.9) / w);
      ctx.font = `${px}px ${FONT_DISPLAY}`;
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.lineJoin = 'round';
    ctx.lineWidth = px * 0.3;
    ctx.strokeStyle = face.edge;
    ctx.strokeText(text, x + s / 2, y + s * 0.95);
    ctx.fillStyle = '#fff';
    ctx.fillText(text, x + s / 2, y + s * 0.95);
  }
  ctx.restore();
}

/**
 * One canvas with every needed tile face (three.js texture, 2D canvas …). Drawn at once with flat colours + `glyph`, then repainted per
 * cell when its picture / the font is there → `onUpdate()` (set `texture.needsUpdate = true`).
 * @param {{entries: {key?: string, type: string, text?: string, glyph?: string}[], world?: string|null, cell?: number, cols?: number,
 *   bg?: boolean, pad?: number, onUpdate?: () => void, find?: Function, canvas?: HTMLCanvasElement}} o
 *   key defaults to `type` or `type|text`; cell 256 (high) / 128 (low, tv); `bg: false` = transparent objects; `pad` px of the face repeated
 *   around each cell (default 2) so mipmaps don't bleed.
 * @returns {{canvas, cell: number, keys: string[], cellOf: (key) => [u0, v0, u1, v1], rectOf: (key) => [x, y, w, h], ready: Promise, dispose()}}
 *   `cellOf` uses the three.js convention (v up, flipY texture): [left, bottom, right, top].
 */
export function createTileAtlas({ entries, world = null, cell = 256, cols = null, bg = true, pad = 2, onUpdate = null, find = findAsset, canvas = null } = {}) {
  const map = new Map();
  for (const e of entries ?? []) {
    const key = e.key ?? (e.text ? `${e.type}|${e.text}` : e.type);
    if (!map.has(key)) map.set(key, { ...e, key });
  }
  const list = [...map.values()];
  const COLS = cols ?? Math.max(1, Math.ceil(Math.sqrt(list.length)));
  const rows = Math.max(1, Math.ceil(list.length / COLS));
  const full = cell + pad * 2;
  const c = canvas ?? document.createElement('canvas');
  c.width = COLS * full;
  c.height = rows * full;
  const ctx = c.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  let dead = false;
  const at = (i) => [(i % COLS) * full, Math.floor(i / COLS) * full];
  const paint = (e, i, img) => {
    const [x, y] = at(i);
    ctx.clearRect(x, y, full, full);
    const face = tileFace(e.type, { world, find });
    if (bg && pad) {
      ctx.fillStyle = face.kind === 'stop' ? face.color : face.full ? '#ffffff' : face.color;
      ctx.fillRect(x, y, full, full);
    }
    drawTileFace(ctx, face, x + pad, y + pad, cell, { img, text: e.text ?? '', bg, glyph: e.glyph ?? '' });
  };
  list.forEach((e, i) => paint(e, i, null));
  const index = new Map(list.map((e, i) => [e.key, i]));
  const rectOf = (key) => {
    const [x, y] = at(index.get(key) ?? 0);
    return [x + pad, y + pad, cell, cell];
  };
  let timer = null;
  const changed = () => {
    if (!onUpdate || dead || timer) return;
    timer = setTimeout(() => {
      timer = null;
      if (!dead) onUpdate();
    }, 0);
  };
  const fonts = globalThis.document?.fonts;
  const text = list.map((e) => e.text ?? '').join('');
  const font = text && fonts?.load ? fonts.load("400 32px 'Jua'", text).catch(() => null) : Promise.resolve(null);
  const ready = Promise.all(
    list.map(async (e, i) => {
      const face = tileFace(e.type, { world, find });
      const [img] = await Promise.all([tileImage(bg ? face.url : face.faceUrl), font]);
      if (dead || (!img && !e.text)) return;
      paint(e, i, img);
      changed();
    }),
  ).then(() => undefined);
  return {
    canvas: c,
    cell,
    keys: list.map((e) => e.key),
    rectOf,
    cellOf: (key) => {
      const [x, y, w, h] = rectOf(key);
      return [x / c.width, 1 - (y + h) / c.height, (x + w) / c.width, 1 - y / c.height];
    },
    ready,
    dispose() {
      dead = true;
      clearTimeout(timer);
    },
  };
}

/** Promise version: resolves with the finished atlas. */
export async function loadTileAtlas(opts) {
  const atlas = createTileAtlas({ entries: (opts?.types ?? TILE_TYPES).map((type) => ({ type })), ...opts });
  await atlas.ready;
  return atlas;
}
