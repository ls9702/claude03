// 2D board (phones / PCs without WebGL, 「말판 2D」): the shared era's map as a contiguous tile strip in a little town, with the same
// tile art, balloon pins and roulette as the 3D board. Plays its own short animation (wheel → the pin hops tile by tile) so the HUD can
// treat it like the 3D board: `isBusy()`, `onStep(event)` in order, `onSteps(remaining)`, `onRoulette(mode)`.
//
//   const b = createBoard2D({scroll, track, scene, pop, getMeta, world, colorOf, hooks: {tempo, onStep, onSteps, onRoulette, onIdle}})
//   b.render(room, eraIndex, {curId})   tiles (rebuilt only when the map changes) + pins (kept at their old tile while events are due)
//   b.playEvents(events) → Promise      b.rush()  b.isBusy()  b.whenIdle()  b.setMap(on)  b.resize()  b.clear()
import { esc } from '../format.js';
import { racetrack, tileIdForPosition } from '../shared/loop.js';
import { modRange, spinNote } from '../shared/cards.js';
import { emojiUrl } from './emojiArt.js';
import { createLandChip, createTileLegend, tileHtml } from './tileArt.js';
import { landChip, landShow, tileFamily, tileInfo } from '../shared/tiles.js';
import { portraitHtml, hydratePortraits } from './chara.js';
import { spinWheel, wheelSvg } from './hudWheel.js';
import { aimText } from './rouletteSkill.js';

/** A state arrives a moment before its events: pins wait this long for a `moved` before they jump. */
export const GRACE_MS = 420;
const HOP_MS = 190;
const SPIN_MS = 1500;
const HOLD_MS = 520;
const MAX_BACKLOG = 12; // more waiting batches than this → play at once (hooks.tempo shortens a backlog long before)

/** Town pictures around the strip per era (Fluent Emoji art), by world: [tall, small]. */
const TOWN = {
  base: { baby: ['🏠🏡🌳🎠', '🌷🌼🧸🍼'], elem: ['🏫🏠🌳🏪', '🌻⚽🚲🌷'], middle: ['🏫🏢🌳🏪', '⚽🚲🌻🎧'], high: ['🏫🏢🌲🏪', '📚🍁🚲🎒'], young: ['🏢🏬🏥🏦', '🚕🚌🌳🚦'], middle_age: ['🏡🏢🌳⛪', '🚗🍁🌻🚌'], senior: ['🏯🌲🏡⛩️', '⛄❄️🌲🍵'] },
  chiikawa: { baby: ['🏠🏡🌳🍄', '🌷🌼🌿🍄'], elem: ['🏡🌳🏠🛖', '🌻🌿🍄🌷'], middle: ['🏡🌲🛖🌳', '🌿🍄🌻🐚'], high: ['🌲🏡🛖🌳', '🍁🍄🌰🌿'], young: ['🏪🏡🏭🌳', '🍜🌿🍄🚲'], middle_age: ['🏡🛖🌳♨️', '🍁🍜🌰🌿'], senior: ['🏯🌲🛖⛩️', '⛄❄️🍵🌲'] },
};
/** Smallest tile of the map view (px). */
const MAP_TILE_MIN = 27;
/** Width of the menu column of my turn on a phone on its side (px). */
const LAND_CMDS = 206;
const pick = (s) => [...new Intl.Segmenter('ko', { granularity: 'grapheme' }).segment(s)].map((x) => x.segment);
/** Deterministic 0..1 noise. */
const rnd = (i, k) => {
  const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453;
  return x - Math.floor(x);
};

/** Grid row of a racetrack row: the bottom run sits below an empty strip (the town inside the loop). */
export const gridRow = (row, rows) => (row >= rows ? row + 1 : row);

/**
 * Where the heads of `n` pins on one tile stand (in tiles, from the tile's middle; the first = the acting one, up in front so that its name
 * covers nobody): side by side in a small grid, never over each other's face. `size` = the diameter of a head.
 */
export function pinSlots(n) {
  if (n <= 1) return { size: 0.6, at: [[0, 0]] };
  const cols = Math.ceil(Math.sqrt(n));
  const rows = Math.ceil(n / cols);
  const size = Math.min(0.46, 0.94 / cols);
  const step = size + 0.02;
  return {
    size,
    at: Array.from({ length: n }, (_, i) => {
      const row = Math.floor(i / cols);
      const count = Math.min(cols, n - row * cols);
      return [((i % cols) - (count - 1) / 2) * step, (row - (rows - 1) / 2) * step];
    }),
  };
}

export function createBoard2D({ scroll, track, scene, pop, getMeta, world, colorOf, hooks = {} }) {
  const S = { room: null, era: null, key: '', shown: new Map(), pending: new Map(), queue: [], busy: false, rushing: false, speed: 1, map: false, waiters: [], ts: 120, zoom: 1, curId: null, stateAt: -1e9 };
  const reduced = () => !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const wait = (ms) => new Promise((r) => setTimeout(r, S.rushing ? 0 : ms / S.speed));
  const pins = document.createElement('div');
  pins.className = 'pins';
  // the scaled strip of the map view still counts with its full width for scrolling: this frame has the width that is seen
  const strip = document.createElement('div');
  strip.className = 'track-strip';
  track.replaceWith(strip);
  strip.append(track);

  /** Tile size for the free height: 2 rows (plain loop) or 4 (three lanes + the way back). */
  function resize() {
    if (!S.track) return;
    const h = scroll.clientHeight || innerHeight;
    const w = scroll.clientWidth || innerWidth;
    const rows = S.track.rows;
    const port = document.body.dataset.hud === 'port';
    const land = document.body.dataset.hud === 'land';
    const low = port && h < 640; // a small phone: the names over the first lane must stay under the badges
    const free = low ? h - 386 : port ? Math.min(h * 0.47, h - 346) : h * (land ? 0.58 : 0.7); // what the HUD's top and bottom parts leave
    const ts = Math.max(low ? 44 : land ? 48 : 56, Math.min(port ? 104 : 150, Math.floor(free / (rows + (rows > 2 ? 0.95 : 1.15) - (low ? 0.3 : 0)))));
    S.ts = ts;
    track.style.setProperty('--ts', `${ts}px`);
    // map view: the whole strip scaled into the screen (tiles never under MAP_TILE_MIN: a phone scrolls it)
    scroll.classList.toggle('map', S.map);
    legend.set(S.map ? S.room?.board.eras[S.era] : null, { world: world(), meta: getMeta() });
    const side = S.map && land && scroll.closest('.my-turn') ? LAND_CMDS : 0; // a phone on its side: the map begins beside the menu
    track.style.marginLeft = '';
    S.zoom = S.map ? Math.max(MAP_TILE_MIN / ts, Math.min(1, (w - side - 8) / track.offsetWidth)) : 1;
    track.style.setProperty('--mz', String(S.zoom));
    const seen = track.offsetWidth * S.zoom;
    strip.style.width = S.map ? `${Math.max(w, side + seen)}px` : '';
    if (S.map) track.style.marginLeft = `${Math.round(side + Math.max(0, (w - side - seen) / 2))}px`;
    drawScene();
    placePins(true);
    follow(false);
  }

  function build(room, eraIndex) {
    const era = room.board.eras[eraIndex];
    const g = racetrack(era);
    const meta = getMeta();
    const w = world();
    S.track = g;
    const byTile = new Map([...(era.tiles ?? []), ...Object.values(era.routes ?? {}).flatMap((r) => r.tiles ?? [])].map((t) => [t.id, t]));
    track.className = `track loop${g.laneRows ? ' has-routes' : ''}${g.linear ? ' linear' : ''}`;
    track.style.setProperty('--cols', String(g.cols - 2));
    const lanes = g.rows - 1;
    track.style.gridTemplateRows = `repeat(${lanes}, var(--ts)) calc(var(--ts) * ${lanes > 1 ? 0.62 : 0.86}) var(--ts)`;
    let html = '';
    for (const cap of g.caps) {
      html += `<div class="loop-cap ${cap.side}" style="grid-column:${cap.col};grid-row:${gridRow(cap.row, g.rows)} / span ${cap.rowSpan + 1}" aria-hidden="true"><i>${cap.side === 'right' ? '▼' : '▲'}</i></div>`;
    }
    if (g.road) html += `<div class="loop-road" style="grid-column:${g.road.col} / span ${g.road.colSpan};grid-row:${gridRow(g.road.row, g.rows)}" aria-hidden="true">${g.linear ? '' : '<i>◀</i><i>◀</i><i>◀</i>'}</div>`;
    for (const l of g.labels) {
      const info = meta?.board?.routes?.[l.route] ?? { name: l.route, icon: '' };
      html += `<div class="route-label r-${esc(l.route)}" style="grid-column:${l.col};grid-row:${gridRow(l.row, g.rows)}"><i>${esc(info.icon)}</i><b>${esc(info.name)}</b></div>`;
    }
    for (const cell of g.cells) {
      const t = byTile.get(cell.id);
      if (!t) continue;
      const row = gridRow(cell.row, g.rows);
      const stop = ['stop', 'start', 'goal'].includes(tileFamily(t));
      const info = tileInfo(t, meta);
      html += `<div class="tile t-${esc(t.type)}${t.route ? ` r-${esc(t.route)}` : ''}${stop ? ' stop' : ''}${cell.fork ? ' is-fork' : ''}${cell.rejoin ? ' is-rejoin' : ''} dir-${cell.dir}" data-tile="${esc(t.id)}" style="grid-column:${cell.col};grid-row:${row}${cell.rowSpan ? ` / span ${cell.rowSpan}` : ''}" title="${esc(info.name)}">${tileHtml(t, { world: w })}</div>`;
    }
    track.innerHTML = html;
    track.append(pins);
    scene.dataset.key = '';
  }

  /** Grass, streets and a few buildings around the strip (deterministic per map). */
  function drawScene() {
    if (!S.track || !S.eraId) return;
    const W = Math.max(S.map ? strip.offsetWidth : track.offsetWidth, scroll.clientWidth);
    const H = scroll.clientHeight;
    const key = `${S.eraId}|${world()}|${Math.round(W)}|${H}|${S.ts}|${S.zoom}`;
    if (scene.dataset.key === key) return;
    scene.dataset.key = key;
    scene.dataset.era = S.eraId;
    scene.style.width = `${W}px`;
    const ts = S.ts * S.zoom;
    const box = track.getBoundingClientRect(); // (the strip is centred with a transform)
    const top = box.top - scroll.getBoundingClientRect().top;
    const lanes = S.track.rows - 1;
    const inner = [top + lanes * ts, ts * (lanes > 1 ? 0.62 : 0.86)];
    const bottom = top + box.height;
    const [tall, small] = (TOWN[world()] ?? TOWN.base)[S.eraId] ?? TOWN.base[S.eraId] ?? TOWN.base.young;
    const T = pick(tall);
    const M = pick(small);
    let html = '';
    const put = (e, x, y, s, flip) => {
      const url = emojiUrl(e);
      if (url) html += `<img src="${url}" alt="" style="left:${Math.round(x)}px;top:${Math.round(y - s)}px;width:${Math.round(s)}px${flip ? ';transform:scaleX(-1)' : ''}" loading="lazy" decoding="async">`;
    };
    const line = (y, size, list, step, seed, jitter) => {
      for (let i = 0, x = ts * 0.2; x < W - size * 0.4; i++) {
        const r = rnd(i, seed);
        const s = size * (0.78 + 0.34 * rnd(i, seed + 1));
        put(list[Math.floor(r * list.length)], x, y + (rnd(i, seed + 2) - 0.5) * jitter, s, r > 0.5);
        x += s + step * (0.35 + rnd(i, seed + 3));
      }
    };
    if (S.map) {
      // map view: the little town fills the screen around the (small) strip
      const z = H < 480 ? 34 : 54;
      for (let y = top - z * 0.45, n = 0; y > H * 0.13 + z * 0.6; y -= z * 1.75, n++) line(y, z, [...T, ...M, ...M], z * 1.1, 21 + n * 4, z * 0.4);
      for (let y = bottom + z * 1.55, n = 0; y < H + z * 0.5; y += z * 1.75, n++) line(y, z, [...T, ...M, ...M], z * 1.1, 61 + n * 4, z * 0.4);
      scene.innerHTML = html;
      return;
    }
    html += `<div class="ts-street" style="top:${Math.round(top - ts * 0.98)}px"></div><div class="ts-street" style="top:${Math.round(bottom + ts * 0.62)}px"></div>`;
    line(top - ts * 1.02, ts * 0.95, T, ts * 0.5, 1, 6);
    line(top - ts * 0.2, ts * 0.36, M, ts * 1.6, 5, 8);
    line(inner[0] + inner[1] * 0.92, inner[1] * 0.74, [...T, ...M], ts * 0.9, 9, 4);
    line(bottom + ts * 0.56, ts * 0.4, M, ts * 1.4, 13, 10);
    line(bottom + ts * 1.92, ts * 0.95, T, ts * 0.6, 17, 8);
    scene.innerHTML = html;
  }

  const tileNode = (id) => track.querySelector(`.tile[data-tile="${CSS.escape(id)}"]`);
  const realTile = (c) => tileIdForPosition(S.room.board, c.position);

  /** Pins: one balloon pin per character on this map (current one on top), slots when several share a tile. */
  function placePins(jump = false) {
    if (!S.room) return;
    const at = new Map();
    const list = (S.room.characters ?? []).filter((c) => (c.position?.eraIndex ?? 0) === S.era);
    for (const c of list) {
      const id = S.shown.get(c.id) ?? realTile(c);
      if (!at.has(id)) at.set(id, []);
      at.get(id).push(c);
    }
    const keep = new Set();
    for (const [id, cs] of at) {
      const node = tileNode(id);
      if (!node) continue;
      const cx = node.offsetLeft + node.offsetWidth / 2;
      const cy = node.offsetTop + node.offsetHeight * 0.56;
      const mid = node.offsetTop + node.offsetHeight / 2;
      const sorted = [...cs].sort((a, b) => (b.id === S.curId) - (a.id === S.curId));
      const slots = pinSlots(sorted.length);
      const many = sorted.length > 1;
      sorted.forEach((c, i) => {
        keep.add(c.id);
        let p = pins.querySelector(`[data-char="${CSS.escape(c.id)}"]`);
        const col = colorOf(c);
        const html = `<span class="pin-b">${portraitHtml(c, { size: 60 })}</span><span class="pin-n">${esc(c.name)}</span>`;
        if (!p) {
          p = document.createElement('span');
          p.dataset.char = c.id;
          pins.append(p);
        }
        p.className = `pin${c.id === S.curId ? ' cur' : ''}${c.isMe ? ' me' : ''}${sorted.length > 1 ? ' many' : ''}`;
        p.title = c.name;
        if (p.dataset.html !== html) {
          p.dataset.html = html;
          p.innerHTML = html;
          hydratePortraits(p);
        }
        const [dx, dy] = slots.at[i];
        // (a pin's own point is the tip of its needle; heads that share a tile stand on their slots, without needles)
        const top = many ? mid + (dy + slots.size / 2) * S.ts : cy;
        p.style.cssText = `--pc:${col.main};--pc-d:${col.dark};--hs:${slots.size};--nx:${Math.round(-dx * S.ts)}px;left:${cx + dx * S.ts}px;top:${top}px;z-index:${(c.id === S.curId ? 60 : 10) - i}${jump ? ';transition:none' : ''}`;
      });
    }
    for (const p of [...pins.children]) if (!keep.has(p.dataset.char)) p.remove();
  }

  /** Keep the acting pin in the middle of the free area. */
  function follow(smooth = true, tileId = null) {
    if (!S.room) return;
    const c = S.room.characters?.find((x) => x.id === S.curId);
    const node = tileNode(tileId ?? S.shown.get(S.curId) ?? (c ? realTile(c) : ''));
    if (!node) return;
    // the way ahead gets the larger part of the screen: forward lanes run to the right, the way back to the left
    const ahead = document.body.dataset.hud === 'port' || !scroll.closest('.my-turn') ? 0.2 : 0.14; // (another player's turn: the list stands at the right)
    const back = node.classList.contains('dir-l') ? 1 : node.classList.contains('dir-r') ? -1 : 0;
    const left = track.offsetLeft + (node.offsetLeft + node.offsetWidth / 2) * S.zoom - scroll.clientWidth * (0.5 + back * ahead);
    scroll.scrollTo({ left: Math.max(0, left), behavior: smooth && !reduced() && !S.rushing ? 'smooth' : 'auto' });
  }

  let settleTimer = 0;
  function render(room, eraIndex, { curId = null, preview = false } = {}) {
    const key = `${room.id}|${room.boardKey ?? ''}|${eraIndex}|${room.board.eras[eraIndex]?.tiles?.length}|${world()}`;
    if (room.version !== S.version) {
      S.version = room.version;
      S.stateAt = performance.now();
    }
    const newMap = S.key !== key;
    // the next era's state is here but the last move of this one has not played yet → keep this map until the board is idle
    if (newMap && S.key && S.room?.id === room.id && !preview && !S.preview && (S.busy || performance.now() - S.stateAt < GRACE_MS)) {
      clearTimeout(settleTimer);
      if (!S.busy) settleTimer = setTimeout(() => !S.busy && hooks.onIdle?.(), GRACE_MS + 20);
      return;
    }
    S.preview = preview;
    S.room = room;
    if (newMap) {
      S.key = key;
      S.era = eraIndex;
      S.eraId = room.board.eras[eraIndex]?.id;
      S.shown.clear();
      build(room, eraIndex);
    }
    // a changed position waits for its `moved` event (grace), then jumps
    const due = performance.now() - S.stateAt < GRACE_MS || S.busy;
    S.nextCur = curId;
    if (S.curId == null || !due || preview || newMap) S.curId = curId; // the pin in play stays on top until its walk is over
    for (const c of room.characters ?? []) {
      if ((c.position?.eraIndex ?? 0) !== eraIndex) {
        S.shown.delete(c.id);
        continue;
      }
      const real = realTile(c);
      if (!S.shown.has(c.id) || !due) S.shown.set(c.id, real);
    }
    if (due && !S.busy) {
      clearTimeout(settleTimer);
      settleTimer = setTimeout(() => !S.busy && settle(), GRACE_MS + 20);
    }
    if (newMap) resize();
    placePins(newMap);
    const fk = `${S.curId}|${S.shown.get(S.curId)}|${S.map}`;
    if (S.followKey !== fk && !S.busy) {
      S.followKey = fk;
      follow(!newMap);
    }
  }
  function settle() {
    if (!S.room) return;
    S.curId = S.nextCur ?? S.curId;
    for (const c of S.room.characters ?? []) if ((c.position?.eraIndex ?? 0) === S.era) S.shown.set(c.id, realTile(c));
    placePins();
    follow();
    hooks.onIdle?.();
  }

  // ---------- events ----------
  async function spin(e) {
    const c = S.room?.characters?.find((x) => x.id === e.charId);
    const aim = e.skill && Number.isInteger(e.target);
    const range = modRange((Array.isArray(e.mods) ? e.mods : []).find((m) => m?.kind === 'range'));
    const only = (Array.isArray(e.mods) ? e.mods : []).some((m) => m?.kind === 'exact');
    const n = spinNote(e);
    const limit = n?.rush ? { rush: true } : only ? { exact: e.value } : range ? { min: range.min, max: range.max } : null; // the card's numbers on the wheel
    const note = n && (n.rush || n.icon === '🎯') ? n.text : aim ? aimText(e) : '';
    hooks.onRoulette?.('active');
    pop.hidden = false;
    pop.classList.remove('done', 'out');
    pop.innerHTML = `<div class="rp-name"><span class="rp-who">${esc(c?.name ?? '')}</span><span>의 룰렛</span>${aim ? ` <span class="rp-aim">🎯 ${e.target}</span>` : ''}${range ? ` <span class="rp-aim">${esc(range.icon)} ${esc(range.text)}</span>` : ''}</div><div class="rp-wheel">${wheelSvg(limit)}<i class="rp-ball"></i></div><div class="rp-num${n?.rush ? ' txt' : ''}">${n?.rush ? '월급날!' : Number(e.value)}</div>${note ? `<div class="rp-res">${esc(note)}</div>` : ''}`;
    void pop.offsetWidth;
    if (!S.rushing && !reduced()) await Promise.race([spinWheel(pop, e.value, { ms: SPIN_MS / S.speed, limit }), rushed()]);
    else spinWheel(pop, e.value, { ms: 0, limit });
    pop.classList.add('done');
    hooks.onSpinDone?.(e);
    await Promise.race([wait(note ? HOLD_MS + 600 : HOLD_MS), rushed()]);
    pop.classList.add('out');
    setTimeout(() => pop.classList.contains('out') && (pop.hidden = true), 220);
    hooks.onRoulette?.('hidden');
  }
  async function move(e) {
    const path = Array.isArray(e.path) ? e.path : [];
    const p = pins.querySelector(`[data-char="${CSS.escape(e.charId)}"]`);
    if (!path.length || !tileNode(path[0]) || !p) return;
    if (S.map) follow(false);
    const total = path.length;
    for (let i = 0; i < path.length; i++) {
      if (S.rushing) break;
      hooks.onSteps?.(total - i, { charId: e.charId, total });
      S.shown.set(e.charId, path[i]);
      p.classList.remove('hop');
      void p.offsetWidth;
      p.classList.add('hop');
      placePins();
      follow(true, path[i]);
      hooks.onHop?.(i, total);
      await wait(HOP_MS);
    }
    S.shown.set(e.charId, path.at(-1));
    hooks.onSteps?.(0, { charId: e.charId, total });
    p.classList.remove('hop');
  }
  /** The landing: the tile flashes in the colour of its family (a 왕별 / 왕하트 longer and bigger) and says its name. */
  const chip = createLandChip(pop);
  const legend = createTileLegend(scroll.parentElement); // the families, in the map view
  // 「여기는 무슨 칸?」: a click on a tile says its name and what happens there
  track.addEventListener('click', (ev) => {
    const id = ev.target.closest?.('.tile')?.dataset.tile;
    const era = S.room?.board.eras[S.era];
    const t = id && [...(era?.tiles ?? []), ...Object.values(era?.routes ?? {}).flatMap((r) => r.tiles ?? [])].find((x) => x.id === id);
    if (t) chip.show(t, { world: world(), meta: getMeta(), what: true });
  });
  function land(e) {
    const node = tileNode(e.tileId);
    const show = landShow(e);
    if (node) {
      node.style.setProperty('--land', show.tone);
      node.dataset.power = show.power;
      node.classList.remove('lit');
      void node.offsetWidth;
      node.classList.add('lit');
      setTimeout(() => node.classList.remove('lit'), 1100);
    }
    if (landChip(e, { stops: true })) chip.show(e, { world: world(), meta: getMeta() });
  }
  const rushed = () => new Promise((r) => (S.rushing ? r() : S.rushers.push(r)));
  S.rushers = [];

  async function run() {
    S.busy = true;
    while (S.queue.length) {
      const { events, done } = S.queue.shift();
      for (const e of events) {
        const speed = Number(hooks.tempo?.({ kind: e.type, event: e })) || 1;
        const instant = S.rushing || document.hidden || speed === Infinity;
        S.speed = instant ? 1 : speed;
        if (e.type === 'spun' && !instant) {
          await hooks.onStep?.(e);
          await spin(e).catch(() => {});
        } else {
          if (e.type === 'moved' && !instant && !reduced()) await move(e).catch(() => {});
          if (e.type === 'landed' && !instant) land(e);
          await hooks.onStep?.(e); // a promise: the HUD wants a moment (the plate's count-up)
        }
      }
      done();
      await null; // the batch's cut-ins open before the board calls itself idle
    }
    S.busy = false;
    S.rushing = false;
    S.rushers.length = 0;
    hooks.onSteps?.(null, null);
    settle();
    for (const w of S.waiters.splice(0)) w();
  }

  return {
    render,
    resize,
    isBusy: () => S.busy,
    whenIdle: () => (S.busy ? new Promise((r) => S.waiters.push(r)) : Promise.resolve()),
    /** Resolves when this batch has been shown. */
    playEvents(events) {
      return new Promise((done) => {
        S.queue.push({ events, done });
        if (S.queue.length > MAX_BACKLOG) this.rush();
        if (!S.busy) run();
      });
    },
    rush() {
      if (!S.busy) return;
      S.rushing = true;
      for (const r of S.rushers.splice(0)) r();
    },
    setMap(on) {
      S.map = !!on;
      S.followKey = '';
      resize();
    },
    get map() {
      return S.map;
    },
    clear() {
      S.queue.length = 0;
      S.shown.clear();
      S.key = '';
      this.rush();
      pop.hidden = true;
      chip.hide();
      legend.set(null);
    },
  };
}
