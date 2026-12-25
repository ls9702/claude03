// Tile art: how every board tile looks, the same on the 3D board (canvas atlas), the 2D board, the intro card of a cut-in and in legends.
// A tile = ground (family colour + pattern: public/assets/tiles/ground-*.svg) + picture (the user's icon, manifest kind `icon`, meta.tile =
// 'star:1' … 'heart:2' | type) + frame with lettering for plates (over-*.svg). Grounds and frames: scripts/ui-art/tile-grounds.mjs.
//
//   tileFace('star:2', {world}) | tileFace({type: 'star', grade: 2})   → {key, look, kind, family (tone id), color, edge, label, url, groundUrl, overUrl …}
//   const atlas = createTileAtlas({entries, world, cell, onUpdate}); atlas.canvas / atlas.cellOf(key) / await atlas.ready
//   tileHtml('heart:2', {size: 72})                                    → 2D board tile / legend chip
//   createLandChip(host).show(landedEvent, {world, meta})               → name chip of a landing (3D and 2D board)
//   tileIntroHtml('salary', {sub: '월급이 들어와요!', meta})              → intro card (name pill + flipping tile)
//
// Without a delivered picture (USER_ART_SINCE) the sticker of the pack (public/assets/tiles/<id>.webp) stands in.
import { findAsset } from '../assets.js';
import { findTileIcon } from '../scene/tileIcons.js';
import { FONT_DISPLAY, mixHex, toneId } from '../shared/theme.js';
import { tileFamily, tileInfo, tileKey, tileLegend, tileLook } from '../shared/tiles.js';

export const TILE_BASE = '/assets/tiles/';
/** Older accepted icons are in the previous (anime) style: ignored. `/api/assets` urls carry ?v=<YYYYMMDDhhmmss>. */
export const USER_ART_SINCE = 20261016000000;

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const url = (f) => `${TILE_BASE}${f}.webp`;
const svgUrl = (f) => `${TILE_BASE}${f}.svg`;

/** Colour of every special place (the families own all the others). */
export const PLACE_COLOR = '#17b8c9';
const STOP_RED = '#e8202a';
/** look → [kind, tone, colour, Korean tile name, pack sticker, ground, frame] (star … unlucky: the colours of board.json) */
const DEF = {
  'star:1': ['normal', 'good', '#ffe27a', '별 칸', 'event', 'star-1'],
  'star:2': ['normal', 'great', '#ff9f3d', '큰 별 칸', 'event', 'star-2'],
  'star:3': ['normal', 'great', '#ff5a36', '왕별 칸', 'event', 'star-3'],
  'heart:1': ['normal', 'love', '#ff9ec4', '하트', 'heart', 'heart-1'],
  'heart:2': ['normal', 'love', '#ff3f8e', '왕하트', 'heart', 'heart-2'],
  thrill: ['normal', 'neutral', '#c9a7f0', '아슬아슬', 'loss', 'thrill'],
  unlucky: ['normal', 'bad', '#4b2a63', '운없음', 'loss', 'unlucky'],
  salary: ['stop', 'great', STOP_RED, '월급날', 'salary', 'stop', 'salary'],
  stop: ['stop', 'neutral', STOP_RED, '갈림길', 'stop', 'stop', 'stop'],
  island: ['stop', 'treasure', STOP_RED, '한방역전섬', 'island', 'stop', 'island'],
  start: ['stop', 'neutral', '#1f74e8', '출발', 'start', 'start', 'start'],
  goal: ['stop', 'result', '#ffb414', '골인', 'goal', 'goal', 'goal'],
  merge: ['normal', 'neutral', '#6fdc6f', '합류', null, 'merge'],
  job: ['normal', 'career', PLACE_COLOR, '직업', 'job', 'place'],
  habit: ['normal', 'good', PLACE_COLOR, '습관', 'habit', 'place'],
  card: ['normal', 'neutral', PLACE_COLOR, '카드', 'card', 'place'],
  shop: ['normal', 'treasure', PLACE_COLOR, '상점', 'shop', 'place'],
  treasure: ['normal', 'treasure', PLACE_COLOR, '보물', 'treasure', 'place'],
  house: ['normal', 'treasure', PLACE_COLOR, '부동산', 'house', 'place'],
  contest: ['normal', 'result', PLACE_COLOR, '대회', 'contest', 'place'],
  auction: ['normal', 'treasure', PLACE_COLOR, '경매', 'auction', 'place'],
  pass: ['detour', 'good', PLACE_COLOR, '찬스 광장', 'pass', 'place'],
  hometown: ['detour', 'good', PLACE_COLOR, '고향', 'hometown', 'place'],
  temple: ['detour', 'good', PLACE_COLOR, '사찰', 'temple', 'place'],
  jeju: ['detour', 'love', PLACE_COLOR, '제주', 'jeju', 'place'],
  reversal: ['detour', 'treasure', PLACE_COLOR, '인생역전', 'reversal', 'place'],
  hunt: ['detour', 'career', PLACE_COLOR, '토벌', 'hunt', 'place'],
  weed: ['detour', 'good', PLACE_COLOR, '풀뽑기', 'weed', 'place'],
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

const entryOf = (look, [kind, tone, color, label, id, ground = null, over = null]) =>
  Object.freeze({
    type: look.split(':')[0],
    look,
    kind,
    family: toneId(tone),
    color,
    edge: look === 'unlucky' ? '#25123a' : mixHex(color, '#2a1420', 0.38),
    label,
    faceUrl: id ? url(id) : null,
    groundUrl: ground ? svgUrl(`ground-${ground}`) : null,
    overUrl: over ? svgUrl(`over-${over}`) : null,
  });
/**
 * look or type → {type, look, kind: 'normal'|'stop' (big plate)|'detour'|'notice', family: tone id, color, edge (darker side colour), label,
 * faceUrl (pack sticker), groundUrl, overUrl}. `star` = `star:1`, old types (money, loss, event) = the look they have now.
 */
export const TILE_FAMILY = Object.freeze(
  (() => {
    const out = Object.fromEntries(Object.entries(DEF).map(([look, d]) => [look, entryOf(look, d)]));
    for (const type of ['star', 'heart', 'money', 'loss', 'event']) out[type] = out[tileLook(type)];
    return out;
  })(),
);
/** Every type a board can have (without grades). */
export const TILE_TYPES = Object.freeze(Object.keys(TILE_FAMILY).filter((t) => !t.includes(':') && TILE_FAMILY[t].kind !== 'notice'));
const UNKNOWN = Object.freeze({ type: 'unknown', look: 'unknown', kind: 'normal', family: 'neutral', color: PLACE_COLOR, edge: mixHex(PLACE_COLOR, '#2a1420', 0.38), label: '칸', faceUrl: url('event'), groundUrl: svgUrl('ground-place'), overUrl: null });

/** Accepted asset-studio icon of the type in the CURRENT style, else null. */
export function userTileIcon(type, { world = null, find = findAsset } = {}) {
  const recent = (q) => {
    const a = find(q);
    const v = Number(/[?&]v=(\d{14})/.exec(a?.url ?? '')?.[1] ?? 0);
    return v >= USER_ART_SINCE ? a : null;
  };
  return findTileIcon(tileLook(type), { world, find: recent });
}

/**
 * Everything a renderer needs to draw a tile in a world. `t` = a tile / `landed` event / type / key ('star:2').
 * @returns {{type, key, look, kind, family, color, edge, label, url: string|null, faceUrl: string|null, groundUrl: string|null, overUrl: string|null, user: boolean}}
 *   ground under the picture (`url` = `faceUrl`, a transparent object; null = the ground says it all), `overUrl` over it.
 */
export function tileFace(t, { world = null, find = findAsset } = {}) {
  const key = tileKey(t);
  const f = TILE_FAMILY[key] ?? UNKNOWN;
  const pic = WORLD_PICTURE[world]?.[key];
  const label = WORLD_LABEL[world]?.[key] ?? f.label;
  const user = f.faceUrl ? userTileIcon(key, { world, find }) : null;
  const faceUrl = user?.url ?? (pic ? url(pic) : f.faceUrl);
  return { type: key.split(':')[0], key, look: f.look, kind: f.kind, family: f.family, color: f.color, edge: f.edge, label, url: faceUrl, faceUrl, groundUrl: f.groundUrl, overUrl: f.overUrl, user: Boolean(user) };
}

// ---- html ------------------------------------------------------------------------------------------------------------------------------------

/**
 * One tile as html (2D board, legends, chips): `.gx-tile` in theme.css. `size` = css px (omit → fills its box); `text` = a word on the lower
 * edge (never an amount on a board).
 */
export function tileHtml(t, { world = null, text = '', size = null, cls = '', title = null, find = findAsset } = {}) {
  const f = tileFace(t, { world, find });
  const style = `--tc:${f.color};--te:${f.edge}${size ? `;--ts:${Number(size)}px` : ''}${f.groundUrl ? `;background:url(${esc(f.groundUrl)}) center/100% 100%` : ''}`;
  const pic = f.url ? `<img src="${esc(f.url)}" alt="${esc(f.label)}" draggable="false" decoding="async">` : '';
  const over = f.overUrl ? `<i class="gx-over" style="background-image:url(${esc(f.overUrl)})"></i>` : '';
  return `<span class="gx-tile k-${f.kind} f-${tileFamily(f.look)}${text ? ' has-text' : ''}${cls ? ` ${esc(cls)}` : ''}" data-tile="${esc(f.key)}" style="${style}"${title ? ` title="${esc(title)}"` : ''}>${pic}${over}${text ? `<b>${esc(text)}</b>` : ''}</span>`;
}

/** `「월급날」`, `「큰 별 칸」`, `「상점 칸」` — the name on the intro pill (`meta` = the room's: its names win). */
export function tileTitle(t, { world = null, label = null, meta = null } = {}) {
  const f = TILE_FAMILY[tileKey(t)];
  const board = f && f.kind !== 'notice' && meta?.board?.tileTypes?.[f.type];
  const l = label ?? (board ? tileInfo(t, meta).name : tileFace(t, { world, find: () => null }).label);
  return f?.kind === 'normal' && tileFamily(f.look) === 'place' && !/[칸장회매]$/.test(l) ? `${l} 칸` : l;
}

/**
 * Tile intro card (700–900 ms before a cut-in): put it into a `.gx-pattern[data-tone]` layer. The outer element carries `data-tone`.
 */
export function tileIntroHtml(t, { world = null, label = null, sub = '', meta = null, find = findAsset } = {}) {
  const f = tileFace(t, { world, find });
  return `<div class="gx-intro k-${f.kind} f-${tileFamily(f.look)}" data-tile="${esc(f.key)}" data-tone="${f.family}"><span class="gx-intro-label">${esc(tileTitle(t, { world, label, meta }))}</span><span class="gx-intro-card">${tileHtml(t, { world, find })}</span>${sub ? `<span class="gx-intro-sub">${esc(sub)}</span>` : ''}</div>`;
}

/** Inside of the name chip that greets a landing: the tile's little picture + its name (the frame has its colour, `--tc`). */
export function landChipHtml(t, { world = null, meta = null, what = false, find = findAsset } = {}) {
  const i = tileInfo(t, meta);
  return `${tileHtml(t, { world, find })}${what ? `<span><b>${esc(i.name)}</b><small>${esc(i.what)}</small></span>` : `<b>${esc(i.name)}</b>`}`;
}
/** The chip itself, for both boards: it stands where 「앞으로 n칸」 stood (`.hud-tc` of the HUD; phones: css), else in `host`. With `what` it is the
 *  card of a tile somebody has tapped: its name and what happens there. */
export function createLandChip(host) {
  const el = document.createElement('div');
  el.className = 'land-chip';
  el.hidden = true;
  el.setAttribute('role', 'status');
  let timer = 0;
  const hide = () => {
    clearTimeout(timer);
    el.hidden = true;
  };
  return {
    el,
    hide,
    show(e, { world = null, meta = null, what = false, ms = what ? 5000 : 1500 } = {}) {
      const home = host.closest?.('.game')?.querySelector('.hud-tc') ?? host;
      if (el.parentElement !== home) home.append(el);
      el.innerHTML = landChipHtml(e, { world, meta, what });
      el.classList.toggle('info', what);
      el.dataset.tile = tileKey(e);
      el.style.setProperty('--tc', tileFace(e, { world }).color);
      el.hidden = false;
      el.classList.remove('in');
      void el.offsetWidth;
      el.classList.add('in');
      clearTimeout(timer);
      timer = setTimeout(hide, ms);
    },
    remove() {
      hide();
      el.remove();
    },
  };
}

/** Legend of the whole-map view (both boards): the families on this map with their names. `set` returns the element's box on the page or null. */
export function createTileLegend(host) {
  const el = document.createElement('div');
  el.className = 'tile-legend';
  el.hidden = true;
  el.setAttribute('aria-label', '칸 종류');
  host.append(el);
  let key = '';
  return {
    el,
    /** `era` = the map shown ({tiles, routes}), null = put the legend away; `limit` = px from the left it may reach (the keys stand there). */
    set(era, { world = null, meta = null, limit = Infinity } = {}) {
      const list = era ? tileLegend(era, meta).filter((i) => ['star', 'heart', 'thrill', 'unlucky'].includes(i.family)) : [];
      const k = `${world}|${list.map((i) => i.look + i.name).join()}`;
      if (k !== key) {
        key = k;
        // no lonely last one: up to 5 (upright phone 4) side by side, more in two even rows
        const cols = (most) => (list.length <= most ? list.length : Math.ceil(list.length / 2));
        el.style.setProperty('--np', cols(4));
        el.innerHTML = list.map((i) => `<span>${tileHtml(i.look, { world })}<b>${esc(i.name)}</b></span>`).join('');
      }
      el.hidden = !list.length;
      if (!el.hidden) {
        // … and as many rows as it takes to stay clear of the row of keys at its right
        for (let rows = list.length > 5 ? 2 : 1; rows <= 4; rows++) {
          el.style.setProperty('--n', Math.ceil(list.length / rows));
          if (el.getBoundingClientRect().right <= limit) break;
        }
      }
      const r = el.hidden ? null : el.getBoundingClientRect();
      return r?.width ? r : null;
    },
    remove: () => el.remove(),
  };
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
/** The three pictures of a face: {ground, img, over} (null = none / failed). */
export const faceImages = async (face, { bg = true } = {}) => {
  const [ground, img, over] = await Promise.all([bg ? tileImage(face.groundUrl) : null, tileImage(face.url), bg ? tileImage(face.overUrl) : null]);
  return { ground, img, over };
};
/** Warm the pictures of some tiles (resolves when all are decoded or failed). */
export const preloadTiles = (types = TILE_TYPES, { world = null } = {}) => Promise.all(types.map((t) => faceImages(tileFace(t, { world }))));

/** Where the picture lies in the tile: [centre x, centre y, size] in tiles. The css of `.gx-tile` says the same. */
export const picBox = (face) => (face.overUrl ? [0.53, 0.41, 0.58] : tileFamily(face.look) === 'place' ? [0.5, 0.5, 0.72] : [0.5, 0.5, 0.87]);

/**
 * Paint one square tile face at (x, y, s): ground, picture, frame. Without the pictures: the flat family colour + `glyph`.
 * @param {CanvasRenderingContext2D} ctx
 * @param {{img?: CanvasImageSource|null, ground?: CanvasImageSource|null, over?: CanvasImageSource|null, text?: string, bg?: boolean, glyph?: string}} o
 *   bg false → only the object (transparent sticker)
 */
export function drawTileFace(ctx, face, x, y, s, { img = null, ground = null, over = null, text = '', bg = true, glyph = '' } = {}) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, s, s);
  ctx.clip();
  if (bg) {
    ctx.fillStyle = face.color;
    ctx.fillRect(x, y, s, s);
    if (ground) ctx.drawImage(ground, x, y, s, s);
    else if (!face.overUrl) {
      const g = ctx.createRadialGradient(x + s * 0.5, y + s * 0.44, s * 0.05, x + s * 0.5, y + s * 0.5, s * 0.72);
      g.addColorStop(0, 'rgba(255,255,255,0.4)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x, y, s, s);
    }
  }
  const small = Boolean(text);
  if (img) {
    const [cx, cy, k0] = bg ? picBox(face) : [0.5, 0.5, 0.94];
    const k = small ? k0 * 0.86 : k0;
    ctx.drawImage(img, x + s * (cx - k / 2), y + s * (cy - k / 2 - (small ? 0.08 : 0)), s * k, s * k);
  } else if (glyph && face.url) {
    ctx.font = `${Math.round(s * 0.5)}px ${FONT_DISPLAY}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#fff';
    ctx.fillText(glyph, x + s / 2, y + s * (small ? 0.42 : 0.52));
  }
  if (bg && over) ctx.drawImage(over, x, y, s, s);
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
 * @param {{entries: {key?: string, type: string, grade?: number, text?: string, glyph?: string}[], world?: string|null, cell?: number, cols?: number,
 *   bg?: boolean, pad?: number, onUpdate?: () => void, find?: Function, canvas?: HTMLCanvasElement}} o
 *   key defaults to `tileKey` (`star:2`) or `star:2|text`; cell 256 (high) / 128 (low, tv); `bg: false` = transparent objects; `pad` px of the face repeated
 *   around each cell (default 2) so mipmaps don't bleed.
 * @returns {{canvas, cell: number, keys: string[], cellOf: (key) => [u0, v0, u1, v1], rectOf: (key) => [x, y, w, h], ready: Promise, dispose()}}
 *   `cellOf` uses the three.js convention (v up, flipY texture): [left, bottom, right, top].
 */
export function createTileAtlas({ entries, world = null, cell = 256, cols = null, bg = true, pad = 2, onUpdate = null, find = findAsset, canvas = null } = {}) {
  const map = new Map();
  for (const e of entries ?? []) {
    const base = tileKey(e);
    const key = e.key ?? (e.text ? `${base}|${e.text}` : base);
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
  const paint = (e, i, pics) => {
    const [x, y] = at(i);
    ctx.clearRect(x, y, full, full);
    const face = tileFace(e, { world, find });
    if (bg && pad) {
      ctx.fillStyle = face.color;
      ctx.fillRect(x, y, full, full);
    }
    drawTileFace(ctx, face, x + pad, y + pad, cell, { ...pics, text: e.text ?? '', bg, glyph: e.glyph ?? '' });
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
      const [pics] = await Promise.all([faceImages(tileFace(e, { world, find }), { bg }), font]);
      if (dead || (!pics.img && !pics.ground && !e.text)) return;
      paint(e, i, pics);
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
  const atlas = createTileAtlas({ entries: (opts?.types ?? TILE_TYPES).map((t) => ({ type: t })), ...opts });
  await atlas.ready;
  return atlas;
}
