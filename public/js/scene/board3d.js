// Three.js board scene (Stage 4): town + track + route ribbons, pawns, roulette overlay, event animations.
// Loop maps (원작식 순환 맵): only the current shared era's loop is shown (`setBoard(board, {eraIndex})`); an
// `eraTransition` event fades out, swaps in the new era's static board (prebuilt in idle time during the era's last
// rounds — `prepareEra(i)` — else built on the spot), puts every pawn on the start tile and shows the whole new loop
// (camera overview) before following the current pawn again. The old era's group is disposed after the fade.
// Hops follow wraps (last tile → start), route branches, the pass pause (`moved.halted: 'pass'` then a second
// `moved {resumed: true}`) and forced stops (payday / fork).
//
// Camera (camfit.js): `setView('follow' | 'overview')` — follow = a close orbit on the current pawn, overview = the
// whole shown era fitted into the canvas (exact perspective fit of tiles + lanes, pawns, signs and labels for the
// canvas aspect and vertical FOV, refitted on resize / rotation). TV quality always shows the overview.
//
//   const b3 = createBoard3D(canvas, { quality: 'high'|'low'|'tv', meta, hooks });
//   b3.setBoard(room.board, {eraIndex}); b3.setCharacters(room.characters); b3.setCurrent(charId, {mine, subtitle});
//   b3.prepareEra(i)               // build era i's static board in idle time (the next era, during the last rounds)
//   b3.setView('overview')         // 🗺️ whole-map view (hooks.onViewChange(mode) reports every change)
//   await b3.playEvents(events);   // SSE `events` → animator queue (returns when the queue drains)
//   b3.onIdle(cb) / b3.isBusy()    // the 2D UI shows decision modals only after animations finish
//   b3.animator.pause()/resume()/enqueue(fn)  // Stage 5 cut-ins take over the screen between steps
//
// Pieces: every character rides a toy car (vehicle.js) as a cut-out standee of its delivered picture (standees.js) under a balloon pin
// with its face and name (pins.js); the wheel is a big 3D roulette over the board (rouletteStage.js); while a piece acts the camera
// chases it from behind along the road (chase.js).
//
// Budget of a visible frame (draw calls / triangles): high ≤ 140 / 220k, low ≤ 90 / 90k, tv ≤ 70 / 50k.
// Throws when WebGL is unavailable (the caller falls back to the 2D board).
import * as THREE from 'three';
import { layoutBoard, roadPath, TILE_TOP, ROUTE_ORDER, ROUTE_COLORS, themeFor } from './layout.js';
import { overviewView, fitPoints, screenBoxPoints, zoneView, viewPoints, viewExtent, quantizeAngle, fogRange, defaultOrbit as orbitDefaults, isPortrait, TV_ORBIT, LOOK_Y, CAMERA_FOV, coverInset, ndcBox, projectPoint } from './camfit.js';
import { runSteps, stepStats } from './chunks.js';
import { haltNote, tileIdForPosition as loopTileId } from '../shared/loop.js';
import { QUALITY_PRESETS, renderSize, particleCount, createGovernor } from './quality.js';
import { boothMapSpot, boothSpot, createMascots, BOOTH_FULL, BOOTH_SIZE } from './mascots.js';
import { createAnimator } from './animator.js';
import { loadPawnTemplate } from './pawn.js';
import { ACTING_SCALE, createBlobShadows, createPiece, pieceSlots, PIECE_SCALE } from './vehicle.js';
import { createStandees } from './standees.js';
import { NAMES_FROM, NAMES_UPTO, createPins, pinPixels } from './pins.js';
import { createRouletteStage } from './rouletteStage.js';
import { createTileGlow, tileTop } from './tileGlow.js';
import { STOP_PLATE } from './trackMesh.js';
import { createForkLanes } from './forkLanes.js';
import { chaseOrbit, dampAngle, driveEase, driveTime, flyOver, focusPoint, lensOffset, lookYaw, overlapShare, reachable, leanFlip, leanSide, leanYaw, roadAhead, turnTo } from './chase.js';
import { createEmotionLayer, createThrottle, FLOAT_COLORS } from './emotion.js';
import { createParticles, coinCount } from './particles.js';
import { createOrbitControls, ORBIT_LIMITS } from './controls.js';
import { createEraWorld } from './eraWorld.js';
import { kitInfo } from './kit.js';
import { textCanvas, canvasTexture } from './sprites.js';
import { clamp, lerp, easeInOutCubic, rouletteRegion, landPose, bobPose, breathePose } from './math.js';
import { audio } from '../audio.js';
import { won } from '../format.js';
import { playerColor } from '../shared/playerColors.js';
import { FONT_DISPLAY, mixHex } from '../shared/theme.js';
import { landChip, landShow, tileInfo } from '../shared/tiles.js';
import { createLandChip, createTileLegend } from '../ui/tileArt.js';
import { boxHitsPoly, placeSigns } from './labelSpots.js';
import { cardLostInfo, modRange, spinNote } from '../shared/cards.js';
import { CONTENT_STEPS, contentPops } from '../shared/contentNotes.js';
import { dataWorld } from '../shared/world.js';
import { aimShort, aimText } from '../ui/rouletteSkill.js';

const SETTLE_SEC = 0.28; // CH-1 pawn settle wobble after a move
const REST_POSE = { y: 0, sy: 1, sxz: 1 };
/** How long the board stays with the acting piece (ms) after it landed / after money or a stat changed; less while more turns wait. */
const LINGER = { landed: 700, result: 1300, waiting: 750 };
/** A piece between the camera and the acting one: this much see-through and this much smaller. */
const GHOST = { alpha: 0.42, shrink: 0.3 };
const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
/** Stage 9 board reactions: submap arrival / outcome, treasure find. */
const SUBMAP_POP = { hometown: '🏡', temple: '🛕', jeju: '🌴', reversal: '🎰', casino: '🎰' };
/** Stage 6 board reactions over the pawn (the cut-in follows). */
const STAGE6_POP = { jobChanged: '💼', rankUp: '⭐', hiddenJobUnlocked: '🌟', injured: '🤕', militaryStart: '🪖', militaryEnd: '🎖️', educationChanged: '🎓' };
const STAT_FLOAT = { int: ['🧠', '#8fd3ff'], str: ['💪', '#ffb36b'], charm: ['✨', '#ff9be8'], luck: ['🍀', '#9cf08a'] };
/** Stage 7 board reactions over the pawn (sabotage / block pop over the target). */
const STAGE7_POP = { cardGained: '🃏', itemBought: '🛍️', gift: '🎁', lottoDraw: '🎱' };
/** 세계 설정: 쿠지 ranks over the holders' pawns. */
const KUJI_POP = { 1: '🧸 1등!', 2: '🎁 2등', 3: '🃏 3등', 4: '🍜 4등', 5: '🧻 꽝' };
/** Red roulette cards: their own pop when used (큰 수 / 작은 수 / 딱 그 칸 / 월급날 직행). */
const ROLL_CARD_POP = { big_roll: '🔼', small_roll: '🔽', exact_roll: '🎯', payday_rush: '💨' };
/** Stage 8 board reactions over the pawn (the cut-in follows). */
const STAGE8_POP = { met: '💘', dated: '💕', married: '💍', childBorn: '👶', allowance: '💌', houseBought: '🏠', houseSold: '🔁' };
const CHILD_GROW_POP = { dol: '🎂', school: '🎒', exam: '📝', job: '💼' };
/** Name tag text: name + Stage 7 roulette-modifier badge (`tagBadge`, e.g. 「✂️−3」). */
const tagName = (c) => (c?.tagBadge ? `${c.name} ${c.tagBadge}` : c?.name ?? '');

/** tile id for a character position (same rule as server board.tileIdAt; loop maps: index < 0 → the start tile). */
export function tileIdForPosition(board, pos) {
  return loopTileId(board, pos) ?? 'start';
}

function createTweens() {
  const list = [];
  const finish = (tw) => {
    const i = list.indexOf(tw);
    if (i < 0) return;
    list.splice(i, 1);
    clearTimeout(tw.safety);
    tw.fn(1);
    tw.resolve();
  };
  return {
    /** Run fn(k) for k∈[0,1] over `sec` seconds (eased). Resolves at the end; a timer guards stalls. */
    add(sec, fn, ease = (x) => x) {
      return new Promise((resolve) => {
        const tw = { t: 0, sec: Math.max(0.001, sec), fn: (k) => fn(ease(k)), resolve };
        tw.safety = setTimeout(() => finish(tw), sec * 1000 + 600);
        list.push(tw);
        tw.fn(0);
      });
    },
    update(dt) {
      for (const tw of [...list]) {
        tw.t += dt;
        if (tw.t >= tw.sec) finish(tw);
        else tw.fn(tw.t / tw.sec);
      }
    },
    finishAll() {
      for (const tw of [...list]) finish(tw);
    },
  };
}

/**
 * @param {HTMLCanvasElement} canvas
 * @param {{ quality?: string, meta?: object, hooks?: {
 *   onStep?: (event) => void,          // engine event reached in the animation (toasts / side panel floats)
 *   onRouletteTap?: () => void,        // the waiting roulette was tapped / its ball pulled (spin shortcut)
 *   onRoulette?: (mode) => void,       // the giant roulette is 'hidden' | 'idle' (waits) | 'active' (spins)
 *   onSteps?: (left|null, {charId, total}) => void, // tiles still to drive, on every tile of a move (null = arrived)
 *   onViewChange?: (mode) => void,     // camera view switched ('follow' | 'overview')
 *   onError?: (err) => void }}} opts
 */
export function createBoard3D(canvas, { quality = 'high', meta = null, hooks = {} } = {}) {
  let preset = QUALITY_PRESETS[quality] ?? QUALITY_PRESETS.high;
  // MSAA is a property of the context: chosen by the quality the board starts with
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: !!preset.msaa, alpha: false, powerPreference: 'high-performance', preserveDrawingBuffer: false });
  renderer.setPixelRatio(1); // renderSize already contains the device's pixel ratio
  renderer.shadowMap.enabled = !!preset.shadows;
  renderer.autoClear = false;
  renderer.info.autoReset = false;

  const wrap = canvas.parentElement;
  const overlay = document.createElement('div');
  overlay.className = 'b3-overlay';
  overlay.innerHTML = '<div class="b3-fade"></div><div class="b3-sub" hidden></div><div class="b3-banner" hidden></div><div class="b3-num" hidden></div>';
  wrap.appendChild(overlay);
  const elSub = overlay.querySelector('.b3-sub');
  const elBanner = overlay.querySelector('.b3-banner');
  const elNum = overlay.querySelector('.b3-num');
  const chip = createLandChip(overlay); // the name of the tile a piece has landed on / somebody has tapped
  const legend = createTileLegend(overlay); // the families of tiles, in the whole-map view
  const elFade = overlay.querySelector('.b3-fade');

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog('#d9f0ff', 60, 190); // colour = the horizon of the shown era (eraWorld.js)
  const camera = new THREE.PerspectiveCamera(CAMERA_FOV, 1, 0.5, 420);
  // warm-up scene: same lights + fog (→ the same shader programs) for uploading a prebuilt era off screen
  const warmScene = new THREE.Scene();
  warmScene.fog = scene.fog;

  // shared by every era of a board (never disposed with an era's group): the vertex-colour material, the materials, light
  // and tile atlas of eraWorld.js and the cached label textures
  const vcMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const ghostMat = new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: GHOST.alpha, depthWrite: false }); // cars in front of the acting piece
  const world = createEraWorld({ renderer, scene, warmScene, material: vcMat, quality: preset.name, reduced: reducedMotion() });
  const SHARED = world.shared;
  const shared = { labels: new Map() };
  const tweens = createTweens();
  const stage = createRouletteStage({ onMode: (m) => hooks.onRoulette?.(m), onPull: () => hooks.onRouletteTap?.(), anisotropy: 4 });
  const emotionThrottle = createThrottle(900);

  // ---------- state ----------
  const S = {
    board: null,
    boardKey: null,
    world: dataWorld(meta), // 세계 설정: the room's world (setBoard `world`; tile icon variants), else the meta's
    layout: null,
    eraIndex: 0, // the era whose loop is built
    wantEra: null, // the state's era (switched when the eraTransition animation plays, else once idle)
    staticGroup: null,
    labels: { routes: {}, eras: [] },
    eras: new Map(), // eraIndex → built (or building) era entry of the current board (the shown one + a prebuilt next)
    shown: null, // the shown era entry
    layoutSeq: 0, // bumps on every swap
    extent: 0, // shown era: farthest drawn point from its centre (fog / far plane)
    warmQueue: [], // prebuilt entries waiting for their off-screen upload pass
    lastBuild: null, // timings of the last shown era (stats().build)
    pawns: new Map(), // charId → { pawn (vehicle.js piece), tileId, moving, order, target: Vector3, yaw, scale, settleAt?, look?, s? }
    reduced: reducedMotion(), // prefers-reduced-motion: no idle breathing / settle wobble (hops stay)
    chars: [],
    current: null, // state's current char (applied when idle)
    shownCurrent: null, // ring / follow target actually shown
    mine: false,
    subtitle: '',
    animSubtitle: '',
    rouletteIdleWanted: false,
    wheelAway: false, // a tray / side sheet lies where the waiting wheel stands
    limit: null, // roulette cards of the current player: {min, max} | {exact} | {rush}
    syncTimer: null,
    template: null,
    frames: 0,
    fps: 0,
    fpsWindow: { t: 0, n: 0 },
    stats: { calls: 0, triangles: 0 },
    lingerUntil: 0, // the acting piece keeps the stage until then (performance.now())
    net: new Map(), // charId → money of the steps that were rushed over (shown once as one amount when the queue is empty)
    covered: false, // an opaque page overlay (cut-in, result show) hides the canvas: nothing is drawn
    disposed: false,
  };

  // camera rig (orbit state mutated by controls; camfit.js has the pure defaults / fit math)
  const defaultOrbit = () => orbitDefaults(canvas.clientWidth || 1, canvas.clientHeight || 1);
  const orbit = defaultOrbit();
  orbit.maxRadius = ORBIT_LIMITS.maxRadius; // raised to the whole-map radius (controls clamp the zoom with it)
  const rig = {
    hud: [], // boxes of the HUD over the canvas (setViewInsets)
    hudCover: { top: 0, bottom: 0, left: 0, right: 0 }, // … and the fractions of the canvas under it
    legend: null, // … and of the legend of the map view
    legendKey: '',
    target: new THREE.Vector3(),
    goal: new THREE.Vector3(),
    follow: null, // charId
    view: 'follow', // 'follow' (current pawn) | 'overview' (the whole shown era)
    hold: null, // timed camera shot: { kind: 'overview' | 'zone', view?, t, sec, swing, resolve }
    ov: null, // the last whole-map fit used
    ovCache: new Map(), // fit key → whole-map fit (a few angles: the transition swing, a drag)
    lens: { x: 0.5, y: 0.5 }, // where the looked-at point stands on the canvas (fractions; the lens is shifted)
    push: 0, // 0..1 landing push-in (held while the acting piece keeps the stage)
    side: { key: '' }, // on which side of the road the chase camera stands (leanAt)
    swing: null, // big-event orbit around the followed piece: { t, sec, amp }
    actor: null, // the character the free (user-turned) camera belongs to
    cover: { top: 0, bottom: 0 }, // canvas fractions hidden under page overlays (sticky spin dock, reaction bar, top bar)
    over: [], // … and of strips that come and go (event strip, steps left, toast): pins and letterings dodge them, the camera does not
    avoid: [], // canvas CSS-px rects of buttons over the board (🗺️ view toggle) the whole map should stay clear of
    userZoom: false,
    userPan: false,
    userRotate: false,
    portrait: null, // orientation the default orbit was chosen for
  };
  const controls = createOrbitControls(canvas, {
    state: orbit,
    onInput: (kind) => {
      if (kind === 'zoom') rig.userZoom = true;
      if (kind === 'pan') rig.userPan = true;
      if (kind === 'rotate') rig.userRotate = true;
    },
    onGrab: (x, y) => stage.grab(x, y),
    onTap: (x, y) => tellTile(x, y),
  });
  controls.enabled = preset.controls;

  /** 「여기는 무슨 칸?」: a tap on a tile says its name and what happens there. */
  function tellTile(px, py) {
    if (!S.layout || !(cssW > 0)) return;
    tmpRay.setFromCamera({ x: (px / cssW) * 2 - 1, y: 1 - (py / cssH) * 2 }, camera);
    const { origin: o, direction: d } = tmpRay.ray;
    if (d.y > -0.05) return;
    let best = null;
    for (const t of Object.values(S.layout.tiles)) {
      const k = (tileTop(t) - o.y) / d.y;
      const [dx, dz] = [Math.abs(o.x + d.x * k - t.x), Math.abs(o.z + d.z * k - t.z)];
      const half = (t.big ? STOP_PLATE.size : 1) / 2;
      if (k > 0 && dx <= t.w * half && dz <= t.d * half && (!best || dx + dz < best.d)) best = { t, d: dx + dz };
    }
    if (!best) return chip.hide();
    chip.show(best.t, { world: S.world, meta, what: true });
    glow.light(best.t, landShow(best.t).tone, { power: 1 });
  }
  const tmpRay = new THREE.Raycaster();

  const particles = createParticles(scene);
  const glow = createTileGlow(scene); // reachable tiles + arrow, landing light
  const shadows = createBlobShadows(scene);
  const pins = createPins(scene, { meta, anisotropy: 4 });
  const pinBoost = () => (preset.fixedCamera && S.pawns.size <= 5 ? 1.25 : 1); // read from the sofa
  // Stage 5.6: the MC dogs (호야 & 봄이) comment from the flying 「인생 방송국」 booth at the roadside (8 draw calls)
  const mascots = createMascots(scene, { material: vcMat, booth: preset.name === 'high' ? 'high' : 'lite' });
  /** Beside the course (the outer rows of houses belong to it too, the skyline does not). */
  const nearRoad = (it) => {
    const b = (S.layout.area ??= Object.values(S.layout.tiles).reduce((a, t) => [Math.min(a[0], t.x), Math.max(a[1], t.x), Math.min(a[2], t.z), Math.max(a[3], t.z)], [Infinity, -Infinity, Infinity, -Infinity]));
    return it.x > b[0] - 12 && it.x < b[1] + 12 && it.z > b[2] - 12 && it.z < b[3] + 12;
  };
  const mascotState = { on: false, key: null, things: null, layout: null, spot: null, showAt: 0 };

  /** Fly to the roadside ahead of the acting piece (while it drives: to where it will stop) and keep facing the camera. */
  function updateMascots(dt, t) {
    if (!mascotState.on || !S.layout) return;
    const id = S.shownCurrent ?? S.chars[0]?.id;
    const P = S.pawns.get(id);
    const tileId = P?.goalTile ?? P?.tileId ?? S.layout.startId;
    const narrow = cssH > cssW;
    const map = preset.fixedCamera || rig.view === 'overview';
    const where = map ? '' : `|${[...S.pawns.values()].map((q) => q.goalTile ?? q.tileId).join()}|${stage.mode}|${rig.avoidKey}`;
    const key = `${S.layoutSeq}|${tileId}|${!!S.shown?.plan}|${narrow}|${map}${where}${map ? `|${rig.avoidKey}|${rig.userRotate ? quantizeAngle(orbit.azimuth, 0.2) : ''}` : ''}`;
    if (key !== mascotState.key) {
      const tile = S.layout.tiles[tileId] ?? S.layout.tiles[S.layout.startId];
      const c = S.chars.find((x) => x.id === id);
      const ahead = roadAhead(S.board?.eras?.[S.eraIndex], tile.id, map ? 5 : 10, { route: c?.route ?? null });
      const lean = map ? null : leanAt(tile.id, P);
      const yaw = map ? viewAngles().azimuth + Math.PI : leanYaw(lean.heading, lean.look, lean);
      if (S.shown?.plan) S.shown.things ??= S.shown.plan.items.filter((it) => !it.far || nearRoad(it)).map((it) => {
        const [w, h, d] = kitInfo(it.id)?.size ?? [1, 1, 1];
        const k = typeof it.scale === 'number' ? it.scale : it.scale?.[0] ?? 1;
        return { x: it.x, z: it.z, r: (Math.max(w, d) * k) / 2, h: h * k + (it.y ?? 0) };
      });
      let spot;
      if (map) {
        // the whole map: small, on free ground outside the road and the HUD, never over a tile
        const v = overviewFor(viewAngles().azimuth, viewAngles().polar);
        const ppu = (cssH || 720) / (2 * Math.tan((camera.fov * Math.PI) / 360) * Math.max(8, v?.depth ?? 40));
        const px = preset.fixedCamera ? 118 : 74;
        const k = clamp(px / (BOOTH_SIZE.h * ppu), 0.5, 1.7);
        const busy = new Set([...S.pawns.values()].map((q) => q.goalTile ?? q.tileId));
        const tall = (pinPixels(0, { current: true, canvasH: cssH }) * pinBoost() * 1.2) / ppu / Math.cos(viewAngles().polar) + 1.5;
        // clear of the HUD, of every tile and of the pieces with their pins in the settled picture
        const V = v && settled({ target: v.target, radius: v.radius, azimuth: viewAngles().azimuth, polar: viewAngles().polar });
        const [polys, pieces] = V ? [tilePolys(V), pieceBoxes(V)] : [[], []];
        const free = (x, z) => {
          const half = { x: BOOTH_SIZE.w * 0.5 * k * ppu, y: BOOTH_SIZE.h * 0.62 * k * ppu };
          if (!onScreen({ x, y: BOOTH_SIZE.h * 0.6 * k, z }, v, half) || !V) return !V;
          const q = V.at({ x, y: 0.6 + BOOTH_SIZE.h * 0.5 * k, z });
          const b = { x: q.x - half.x - 4, y: q.y - half.y - 2, w: half.x * 2 + 8, h: half.y * 2 + 4 };
          return !polys.some((t) => boxHitsPoly(b, t)) && !pieces.some((c) => overlapShare(b, c) > 0);
        };
        spot = narrow ? null : boothMapSpot(S.layout, { tile, yaw, scale: k, busy, tall, items: S.shown?.things ?? [], seen: free });
        // (nearer than the middle of the map: smaller, so that it takes the same room on the screen)
        const depth = spot && v ? onView({ x: spot.x, y: 1, z: spot.z }, v).depth : 0;
        mascots.setScale(k * clamp(depth / Math.max(1, v?.depth ?? 1) || 1, 0.5, 1.3));
      } else {
        mascots.setScale(narrow ? 0.66 : 0.8); // (not taller than the acting piece)
        spot = boothSpot(S.layout, { tile, yaw, ahead, items: S.shown?.things ?? [], narrow, price: followPrice(tile, yaw, narrow ? 0.66 : 0.8) });
        if (spot.cost > BOOTH_FULL) spot = null;
      }
      // (another place for the same tile — the HUD or the camera changed —: at once, no flight across the pieces)
      const first = mascotState.key == null || mascotState.layout !== S.layoutSeq || mascotState.tile === tileId;
      mascotState.tile = tileId;
      mascotState.key = key;
      mascotState.layout = S.layoutSeq;
      if (spot) mascots.setTarget(spot.x, spot.z, orbit.azimuth, true);
      mascotState.spot = spot && { x: spot.x, z: spot.z, scale: mascots.scale ?? 1 };
      mascotState.showAt = first ? 0 : performance.now() + 650;
    }
    // away while the camera travels and a piece walks (its place is chosen for the settled picture), then back with a hop
    // … and while a strip (event, notice) lies over the dogs
    const [b] = mascotState.spot ? boothNow() : [];
    const under = !!b && rig.over.some((o) => overlapShare({ x: b.x - b.w / 2, y: b.y - b.h / 2, w: b.w, h: b.h }, o) > (mascots.group.visible ? 0.12 : 0.02));
    const show = !!mascotState.spot && !mascotState.away && !under && !P?.goalTile && performance.now() >= mascotState.showAt;
    if (show !== mascots.group.visible) {
      mascots.setVisible(show);
      if (show && !S.reduced) mascots.react('hop');
    }
    mascots.face(orbit.azimuth);
    mascots.update(dt, t, camera);
  }
  const onView = (p, view) => {
    const a = viewAngles();
    return projectPoint(p, { target: view.target, radius: view.radius, azimuth: a.azimuth, polar: a.polar, fov: camera.fov, aspect: camera.aspect || 1.6 });
  };
  /** The follow camera once it has settled on `tile` looking along `yaw`: {at(p) → canvas px, ppu (px per world unit there), boxes (HUD px)}. */
  function settledFollow(tile, yaw) {
    const [w, h] = [cssW || 1, cssH || 1];
    const o = chaseOrbit(w, h, { mine: S.mine || !S.spectating });
    const view = { target: { x: tile.x + Math.sin(yaw) * 0.9, y: 0, z: tile.z + Math.cos(yaw) * 0.9 }, radius: o.radius, azimuth: yaw + Math.PI, polar: o.polar };
    const wheel = stage.mode === 'hidden' ? null : rouletteRegion(stage.mode, w, h, { sheet: stage.sheet });
    const left = rig.cover.left || (wheel && stage.mode === 'idle' && w > h && w > 700 ? 0.2 : 0);
    const V = settled(view, lensOffset(focusPoint(w, h, { ...rig.cover, left, box: wheel }), w, h));
    if (wheel) V.boxes.push({ x: wheel.x, y: wheel.y, w: wheel.size, h: wheel.size });
    if (left) V.boxes.push({ x: 0, y: h * 0.4, w: w * left, h: h * 0.6 });
    return V;
  }
  function settled(view, off = { x: 0, y: 0 }) {
    const [w, h] = [cssW || 1, cssH || 1];
    const V = { ...view, fov: camera.fov, aspect: w / h };
    return {
      at: (p) => {
        const q = projectPoint(p, V);
        return { x: ((q.x + 1) / 2) * w - off.x, y: ((1 - q.y) / 2) * h - off.y, depth: q.depth };
      },
      ppu: h / (2 * Math.tan((camera.fov * Math.PI) / 360) * view.radius),
      boxes: [...rig.avoid],
    };
  }
  /** Corners of the tiles on the canvas in a settled view. */
  const tilePolys = (V) => Object.values(S.layout.tiles).map((t) => {
    const k = t.big ? STOP_PLATE.size : 1;
    return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, z]) => V.at({ x: t.x + (x * t.w * k) / 2, y: tileTop(t), z: t.z + (z * t.d * k) / 2 }));
  }).filter((q) => q.every((p) => p.depth > 1));
  /** Canvas boxes of the pieces with their pins in a settled view. */
  function pieceBoxes(V) {
    return [...S.pawns].flatMap(([pid, P]) => {
      const t = S.layout.tiles[P.goalTile ?? P.tileId];
      if (!t) return [];
      const q = V.at({ x: t.x, y: tileTop(t) + P.pawn.height, z: t.z });
      const ppu = cssH / (2 * Math.tan((camera.fov * Math.PI) / 360) * Math.max(1, q.depth));
      const pin = pinPixels(1.5 * ppu, { current: pid === S.shownCurrent, canvasH: cssH }) * pinBoost();
      const mine = pid === S.shownCurrent || (S.chars.find((x) => x.id === pid)?.isMe && (cssW >= NAMES_FROM || rig.view === 'follow'));
      const w = Math.max(pin * 1.5, mine ? clamp(pin * 0.3, 20, 36) * pins.nameOf(pid) + 12 : 0);
      return [{ x: q.x - w / 2, y: q.y - pin * 1.4, w, h: pin * 1.4 + P.pawn.height * ppu }];
    });
  }
  /** What a booth place costs in the follow view: the screen edge, the HUD, the wheel and the pins are no place for it (boothSpot `price`). */
  function followPrice(tile, yaw, scale) {
    const [w, h] = [cssW || 1, cssH || 1];
    const V = settledFollow(tile, yaw);
    const boxes = [...V.boxes, ...pieceBoxes(V)];
    const [bw, bh] = [BOOTH_SIZE.w * scale * V.ppu, BOOTH_SIZE.h * scale * V.ppu];
    const polys = tilePolys(V);
    return (x, z) => {
      const q = V.at({ x, y: 0.25 + (BOOTH_SIZE.h / 2) * scale + 0.6, z });
      const b = { x: q.x - bw / 2, y: q.y - bh / 2, w: bw, h: bh };
      if (b.x < 0 || b.y < rig.cover.top * h || b.x + b.w > w || b.y + b.h > h * (1 - rig.cover.bottom)) return 6;
      const core = { x: b.x + bw * 0.08, y: b.y + bh * 0.1, w: bw * 0.84, h: bh * 0.84 }; // (the corners of its box are empty)
      return boxes.reduce((n, c) => n + (overlapShare(b, c) > 0 ? 5 : 0), 0) + polys.reduce((n, t) => n + (boxHitsPoly(core, t) ? 1.6 : 0), 0);
    };
  }
  /** Is a world point of the whole-map view inside the canvas and clear of the HUD boxes, with `half` px around it? */
  function onScreen(p, view, half) {
    if (!view) return true;
    const q = onView(p, view);
    const [x, y] = [((q.x + 1) / 2) * cssW, ((1 - q.y) / 2) * cssH];
    if (x < half.x || x > cssW - half.x || y < half.y || y > cssH - half.y) return false;
    const r = rouletteRegion('mini', cssW, cssH, { beside: dialBeside(cssW, cssH) });
    const gap = Math.min(26, cssW * 0.02);
    return [...rig.avoid, { x: r.x, y: r.y, w: r.size, h: r.size }].every((b) => x + half.x + gap < b.x || x - half.x - gap > b.x + b.w || y + half.y < b.y || y - half.y > b.y + b.h);
  }
  const pinAt = (P) => P.pawn.height * (P.pawn.group.scale.y || 1) + P.pawn.holder.position.y + 0.16; // the tail's height over the tile
  /** Where popups of a character hang: the tail of its pin + the pin's size on the screen. */
  const pawnAnchor = (charId) => {
    const P = S.pawns.get(charId);
    if (!P) return null;
    const g = P.pawn.group.position;
    const at = { x: g.x, y: g.y + pinAt(P), z: g.z };
    const q = tmpTail.copy(at).project(camera);
    return { ...at, ...pins.sizeOf(charId), ...pins.axes, sx: ((q.x + 1) / 2) * cssW, sy: ((1 - q.y) / 2) * cssH, width: cssW, top: Math.max(8, rig.cover.top * cssH, cssW > cssH ? cssH * 0.13 : 0), bottom: cssH > cssW ? cssH - 132 : cssH }; // (top: a wide picture has its steps and notices up there; an upright phone: a waiting card may come up over the keys)
  };
  const tmpTail = new THREE.Vector3();
  /** The wheel's box while it stands on the screen (px, top left corner). */
  const wheelNow = () => {
    if (stage.mode === 'hidden') return [];
    const r = stage.place();
    return [{ x: r.x, y: r.y, w: r.size, h: r.size }];
  };
  /** The 호야·봄이 booth as it is on the screen now (px, centre): no amount or bubble over the dogs. */
  const boothNow = () => {
    const m = mascotState.on && !mascotState.away && mascotState.spot;
    if (!m) return [];
    const q = tmpTail.set(m.x, 0.85 + (BOOTH_SIZE.h / 2) * m.scale, m.z);
    const k = cssH / (2 * Math.tan((camera.fov * Math.PI) / 360) * Math.max(1, q.distanceTo(camera.position)));
    q.project(camera);
    return q.z > 1 ? [] : [{ x: ((q.x + 1) / 2) * cssW, y: ((1 - q.y) / 2) * cssH, w: BOOTH_SIZE.w * 0.8 * m.scale * k, h: BOOTH_SIZE.h * 0.9 * m.scale * k }];
  };
  const emotion = createEmotionLayer(scene, { anchor: pawnAnchor, lead: () => S.shownCurrent, blocks: () => [...rig.avoid, ...rig.over, ...wheelNow()], pins: () => [...pins.boxes(), ...boothNow(), ...signBoxes()], face: (id) => pins.faceOf(id), figures: () => figureBoxes(0.62, 0.72).map((b) => ({ x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2, w: b.x1 - b.x0, h: b.y1 - b.y0 })) });
  // the characters, their friends and pets and the MC dogs: the delivered 2D art as cut-out standees
  const standees = createStandees(scene, { res: preset.name === 'high' ? 1 : 0.75 });
  const syncCast = () => standees.set([...[...S.pawns.values()].flatMap((P) => P.pawn.cast()), ...mascots.cast()]);
  /** The figure of a character smiles / cries for a moment. */
  const moodOf = (charId, mood, sec = 2.4) => {
    const P = S.pawns.get(charId);
    if (P) P.mood = { kind: mood, until: performance.now() + sec * 1000 };
    return false;
  };

  // ---------- board building ----------
  const routeInfo = (key) => meta?.board?.routes?.[key] ?? { name: key, icon: '' };

  const startTileId = () => S.layout?.startId ?? 'start';
  function tileWorld(id, out = new THREE.Vector3()) {
    const t = S.layout?.tiles[id] ?? S.layout?.tiles[startTileId()];
    return t ? out.set(t.x, tileTop(t), t.z) : out.set(0, TILE_TOP, 0);
  }

  // ---------- board building ----------
  // One entry per era of the current board ({index, group, layout, labels, …}): the shown era plus, during the era's
  // last rounds, the next one built step by step in idle time (`prepareEra`) and uploaded off screen (`warmUp`), so the
  // era transition only swaps groups. Materials, the board-wide icon atlas and label textures are shared by every era
  // (no shader recompiles, no texture re-uploads); an era's own geometry is disposed after the transition's fade.
  const eraTilesOf = (era) => [...(era?.tiles ?? []), ...Object.values(era?.routes ?? {}).flatMap((r) => r.tiles ?? [])];
  const idle = (cb, timeout = 400) => (typeof requestIdleCallback === 'function' ? requestIdleCallback(cb, { timeout }) : setTimeout(() => cb(null), 30));

  /** Dispose an era group's own GPU resources (shared materials, the atlas and label textures stay). */
  function disposeGroup(g) {
    if (!g) return;
    g.removeFromParent();
    g.traverse((o) => {
      // sprites share three's internal quad geometry: only their own (uncached) material goes
      if (!o.isSprite) o.geometry?.dispose();
      if (o.isInstancedMesh || o.isLight) o.dispose(); // instance buffers / the era's shadow map
      const m = o.material;
      if (m && !SHARED.has(m)) {
        m.map?.dispose();
        m.dispose();
      }
    });
  }

  /** Drop every era build (board / quality change) plus the board-wide atlas and label textures. */
  function clearEras() {
    for (const E of S.eras.values()) {
      E.job?.cancel();
      E.lateJob?.cancel();
      disposeGroup(E.group);
    }
    S.eras.clear();
    S.warmQueue = [];
    S.shown = null;
    S.staticGroup = null;
    S.labels = { routes: {}, eras: [] };
    for (const l of shared.labels.values()) {
      l.material.map?.dispose();
      l.material.dispose();
      SHARED.delete(l.material);
    }
    shared.labels.clear();
  }

  /** Billboard label whose texture + material are cached per text / style (identical payday signs share one). */
  function labelSprite(text, { height = 0.6, renderOrder = 20, ...style } = {}) {
    const key = JSON.stringify([text, style]);
    let l = shared.labels.get(key);
    if (!l) {
      const c = textCanvas(text, style);
      const material = new THREE.SpriteMaterial({ map: canvasTexture(c), transparent: true, depthTest: false, depthWrite: false });
      SHARED.add(material);
      l = { material, aspect: c.width / c.height };
      shared.labels.set(key, l);
    }
    const sp = new THREE.Sprite(l.material);
    sp.scale.set(height * l.aspect, height, 1);
    sp.renderOrder = renderOrder;
    sp.userData.aspect = l.aspect;
    sp.userData.baseHeight = height;
    return sp;
  }

  // labels: the names of the three lanes over their districts (cached label textures); every other name is on its tile
  function buildLabels(E) {
    for (const key of ROUTE_ORDER) {
      const r = E.layout.era.routes?.[key];
      if (!r) continue;
      const info = routeInfo(key);
      const sp = labelSprite(`${info.icon} ${info.name}`, { height: 1.5, size: 56, weight: 400, font: FONT_DISPLAY, color: '#ffffff', bg: ROUTE_COLORS[key], pad: 26, renderOrder: 13, border: '#ffffff', borderWidth: 9 });
      sp.position.set(r.label.x, 3.2, r.label.z);
      E.group.add(sp);
      (E.labels.routes[E.index] ??= {})[key] = sp;
    }
  }

  /** The build of one era as idle-sized steps (each a few ms … ~30 ms in SwiftShader). */
  function eraSteps(E) {
    return [
      {
        name: 'layout',
        fn: () => {
          E.layout = layoutBoard(S.board, { eraIndex: E.index });
          E.viewPts = viewPoints(E.layout); // camera fit points (whole-map view)
          E.extent = viewExtent(E.layout, E.viewPts);
        },
      },
      ...world.steps(E, { density: preset.props }),
      { name: 'labels', fn: () => buildLabels(E) },
    ];
  }

  function finishEntry(E) {
    if (E.built || !E.job?.done) return;
    E.built = true;
    E.stats = stepStats(E.job.times);
    E.builtAt = performance.now();
    // a prebuilt era is uploaded off screen next frame (no buffer / texture uploads at the swap)
    if (E.lateTown) lateTown(E);
    else if (E !== S.shown && E.mode === 'idle') S.warmQueue.push(E);
  }

  // the model kit arrived after an era was built: its town follows. Right after the page opened the town should simply be there (one short
  // hitch instead of houses popping up one by one); a prebuilt era gets it in idle time and is uploaded off screen afterwards.
  world.kit.then(() => {
    if (S.disposed) return;
    for (const E of S.eras.values()) if (E.lateTown && E.built) lateTown(E, { now: S.frames < 200 });
  });
  function lateTown(E, { now = false } = {}) {
    if (!world.ready) return;
    if (!E.lateJob) {
      E.lateJob = runSteps(world.lateSteps(E, { density: preset.props }), { schedule: E === S.shown ? (cb) => idle(cb, 60) : idle, now: () => performance.now(), busyMs: 10 });
      E.lateJob.promise.then((ok) => ok && !S.disposed && E !== S.shown && S.warmQueue.push(E));
    }
    if (now && E === S.shown) E.lateJob.flush();
  }

  /** Start building era `index` of the current board in idle time (or, with `sync`, finish it now). */
  function prepare(index, { sync = false } = {}) {
    const n = S.board?.eras?.length ?? 0;
    if (!S.board || !Number.isInteger(index) || index < 0 || index >= n) return null;
    let E = S.eras.get(index);
    if (!E) {
      E = { index, eraId: S.board.eras[index]?.id, group: new THREE.Group(), labels: { routes: {}, eras: [] }, layout: null, props: null, ground: null, extent: 0, built: false, warm: false, mode: sync ? 'sync' : 'idle', job: null };
      E.group.name = `era-${index}`;
      S.eras.set(index, E);
      E.job = runSteps(eraSteps(E), { schedule: sync ? () => {} : idle, now: () => performance.now(), busyMs: 10 });
      E.job.promise.then((ok) => ok && !S.disposed && finishEntry(E));
    }
    if (sync && !E.job.done) E.job.flush();
    finishEntry(E);
    return E;
  }

  /** Upload a prebuilt era off screen (1×1 scissor before the frame's clear) so swapping it in costs no uploads. */
  function warmUp(E) {
    if (!E?.built || E.warm || E === S.shown || S.eras.get(E.index) !== E) return;
    const t0 = performance.now();
    warmScene.add(E.group);
    const culled = [];
    E.group.traverse((o) => {
      if (o.frustumCulled) {
        o.frustumCulled = false;
        culled.push(o);
      }
    });
    renderer.setScissorTest(true);
    renderer.setScissor(0, 0, 1, 1);
    renderer.setViewport(0, 0, 1, 1);
    renderer.render(warmScene, camera);
    renderer.setScissorTest(false);
    for (const o of culled) o.frustumCulled = true;
    warmScene.remove(E.group);
    E.warm = true;
    E.warmMs = performance.now() - t0;
  }

  /** Show a built era: its group replaces the shown one (disposed in idle time, after the fade). */
  function showEntry(E) {
    const old = S.shown;
    if (old && old !== E) {
      old.group.removeFromParent();
      old.job?.cancel();
      old.lateJob?.cancel();
      if (S.eras.get(old.index) === old) S.eras.delete(old.index);
      const g = old.group;
      idle(() => disposeGroup(g));
    }
    // keep only the shown era and a prebuilt next one
    for (const [i, x] of [...S.eras]) {
      if (x === E || i === E.index + 1) continue;
      S.eras.delete(i);
      x.job?.cancel();
      if (x !== old) disposeGroup(x.group);
    }
    S.warmQueue = S.warmQueue.filter((x) => S.eras.get(x.index) === x && x !== E);
    scene.add(E.group);
    S.shown = E;
    world.show(E);
    if (E.lateTown) lateTown(E, { now: true }); // (behind the fade)
    S.staticGroup = E.group;
    S.layout = E.layout;
    S.labels = E.labels;
    S.eraIndex = E.index;
    S.extent = E.extent;
    S.viewPts = E.viewPts;
    S.layoutSeq++;
    rig.ovCache.clear();
    rig.ov = null;
  }

  /** Show era `i` of S.board (prebuilt → a swap; else built on the spot); every pawn stands on the start tile. */
  function buildEra(i) {
    const t0 = performance.now();
    const n = S.board?.eras?.length ?? 1;
    const idx = clamp(Number.isInteger(i) ? i : 0, 0, Math.max(0, n - 1));
    S.wantEra = null;
    const before = S.eras.get(idx);
    const prebuilt = !!before?.built;
    const E = prepare(idx, { sync: true });
    if (!E) return;
    showEntry(E);
    for (const P of S.pawns.values()) {
      P.moving = false;
      P.goalTile = null;
      placeAt(P, S.layout.startId, true);
    }
    const st = S.layout.tiles[S.layout.startId] ?? { x: 0, z: 0 };
    rig.target.set(st.x, 0, st.z);
    const t1 = performance.now();
    const steps = Object.fromEntries(E.job.times.map((t) => [t.name, Math.round(t.ms * 10) / 10]));
    // timings (stats().build): `swapMs` = main-thread time of this call; a prebuilt era spent `buildMs` in idle slices
    S.lastBuild = { era: idx, prebuilt, partial: !prebuilt && !!before, warm: !!E.warm, swapMs: t1 - t0, buildMs: E.stats.total, maxStepMs: E.stats.max, maxStep: E.stats.maxName, slices: E.job.slices, warmMs: E.warmMs ?? null, steps };
    S.measureRender = true;
    try {
      performance.measure(prebuilt ? 'b3:swap' : 'b3:build', { start: t0, end: t1 });
    } catch {
      /* old browsers */
    }
  }

  /** Era transition: fade out → swap in the new era → fade in on the whole new map → back to the view mode. */
  async function switchEra(i, { animate = true } = {}) {
    const fade = animate && !document.hidden;
    if (fade) {
      elFade.classList.add('on');
      await new Promise((r) => setTimeout(r, 380));
    }
    if (S.disposed) return;
    const t0 = performance.now();
    buildEra(i);
    reconcile();
    if (!fade) return;
    snapOverview(!preset.fixedCamera && !S.reduced); // behind the fade: no glide across the old map
    if (S.lastBuild) S.lastBuild.switchMs = performance.now() - t0; // swap + pawns + the whole-map fit
    elFade.classList.remove('on');
    if (preset.fixedCamera || S.reduced) return new Promise((r) => setTimeout(r, preset.fixedCamera ? 900 : 1600));
    await holdShot({ kind: 'flyover', sec: TOUR_SEC });
  }

  // ---------- pawns ----------
  /** How far the small dial has to move left of a list of players that reaches down to its corner (px). */
  function dialBeside(w, h) {
    const r = rouletteRegion('mini', w, h);
    const hit = rig.avoid.filter((b) => b.x > w * 0.6 && b.x + b.w > w * 0.95 && b.h > h * 0.2 && b.y + b.h > r.y + r.size * 0.06);
    return hit.length ? Math.max(0, w - Math.min(...hit.map((b) => b.x)) - 4) : 0;
  }
  function arrange() {
    const groups = new Map();
    for (const [id, P] of S.pawns) {
      if (P.moving) continue;
      if (!groups.has(P.tileId)) groups.set(P.tileId, []);
      groups.get(P.tileId).push(id);
    }
    for (const [tileId, ids] of groups) {
      // the acting piece takes the last place = nearest to the camera
      ids.sort((a, b) => (a === S.shownCurrent) - (b === S.shownCurrent) || S.pawns.get(a).order - S.pawns.get(b).order);
      const base = tileWorld(tileId);
      const t = S.layout?.tiles[tileId];
      const h = t?.heading ?? t?.yaw ?? 0;
      const [sn, cs] = [Math.sin(h), Math.cos(h)];
      const slots = pieceSlots(ids.length);
      ids.forEach((id, k) => {
        const o = slots[k];
        const P = S.pawns.get(id);
        P.target.set(base.x + cs * o.side + sn * o.along, base.y, base.z - sn * o.side + cs * o.along);
        P.yaw = h;
        P.scale = id === S.shownCurrent ? Math.min(1, o.scale * ACTING_SCALE) : o.scale;
      });
    }
  }

  /** Whose turn the board shows: bigger, in front, under the ring. */
  function setShown(id) {
    if (S.shownCurrent === id) return;
    S.shownCurrent = id;
    arrange();
  }

  function placeAt(P, tileId, snap = true) {
    P.tileId = S.layout?.tiles[tileId] ? tileId : startTileId();
    arrange();
    if (!snap) return;
    P.pawn.group.position.copy(P.target);
    P.pawn.group.rotation.y = P.yaw ?? 0;
    P.pawn.group.scale.setScalar(P.scale ?? 1);
  }

  // ---------- camera ----------
  // Two view modes (`setView`): 'follow' = the chase camera behind the acting piece (chase.js: road ahead runs up the screen, soft
  // turns, the lens shifted into the area the HUD and the roulette leave free), 'overview' = the whole shown era fitted exactly
  // into the canvas (camfit.js; refitted whenever the canvas aspect or the orbit angle changes). TV quality always shows the
  // overview from its fixed overhead angle. A turned / zoomed camera stays the user's until the next character acts. On top:
  // timed shots (`holdShot`: the era fly-over, the route-zone look), the landing push-in and the big-event orbit.
  const TOUR_SEC = 3; // era transition: fly-over from the far end of the new map up to the whole view

  /** Orbit angles of the whole-map view (TV: the fixed overhead camera; a map the user turned keeps their angles). */
  const viewAngles = () => {
    if (preset.fixedCamera) return TV_ORBIT;
    const d = rig.view === 'overview' && rig.userRotate ? orbit : defaultOrbit();
    return { azimuth: d.azimuth, polar: d.polar };
  };
  /** The followed piece's road ahead → camera yaw. */
  function chaseYaw(P) {
    const step = S.layout.spacing || 1.95;
    const ahead = chaseOrbit(cssW || 1, cssH || 1).ahead * step;
    if (P.look) return lookYaw(P.look, P.s ?? 0, ahead, P.yaw);
    const c = S.chars.find((x) => x.id === rig.follow);
    const key = `${S.layoutSeq}|${P.tileId}|${c?.route ?? ''}|${ahead}`;
    if (P.aheadKey !== key) {
      P.aheadKey = key;
      const ids = [P.tileId, ...roadAhead(S.board?.eras?.[S.eraIndex], P.tileId, 5, { route: c?.route ?? null })];
      P.aheadYaw = lookYaw(roadPath(S.layout, ids), 0, ahead, S.layout.tiles[P.tileId]?.heading ?? P.yaw ?? 0);
    }
    return P.aheadYaw;
  }

  /** Which side of the road the camera stands on for a tile (the bends ahead decide; the other one when pieces would be in the way). */
  function leanAt(tileId, P = null) {
    const others = [...S.pawns.values()].filter((q) => q !== P && !q.moving && q.tileId !== tileId);
    const key = `${S.layoutSeq}|${tileId}|${others.map((q) => q.tileId).join()}`;
    if (key !== rig.side.key) {
      const t = S.layout.tiles[tileId];
      const route = S.chars.find((x) => x.id === rig.follow)?.route ?? null;
      const ids = [tileId, ...roadAhead(S.board?.eras?.[S.eraIndex], tileId, 6, { route })];
      const side = leanSide(ids.slice(1).map((id) => S.layout.tiles[id]));
      const heading = t ? Math.atan2(t.out[0], t.out[1]) : 0; // (on a bend: where the road goes on)
      const look = t ? lookYaw(roadPath(S.layout, ids), 0, 3.4 * (S.layout.spacing || 1.95), heading) : heading;
      rig.side = { key, side, heading, look, flip: t ? leanFlip(t, others.map((q) => q.target), heading, look, side) : false };
    }
    return rig.side;
  }
  /** The chase camera's yaw: along the road from a little beside it, so that the tiles ahead stand clear of the pin. */
  const viewYaw = (P, road) => {
    const q = leanAt(P.goalTile ?? P.tileId, P);
    return leanYaw(P.moving ? P.yaw ?? road : q.heading, road, q);
  };

  /** The acting piece for the whole-map fit: its pin and name must be seen beside the HUD. */
  function mapActor(h, ppu) {
    const id = S.shownCurrent;
    const P = S.pawns.get(id);
    const tile = P && S.layout.tiles[P.goalTile ?? P.tileId];
    if (!tile) return null;
    const pin = pinPixels(1.5 * ppu, { current: true, canvasH: h }) * pinBoost();
    const name = (clamp(pin * 0.3, 20, 36) * pins.nameOf(id)) / 2;
    const side = Math.ceil(Math.max(pin * 0.4, name)) + 6;
    return { key: `${tile.id}|${Math.round(side)}`, x: tile.x, y: P.pawn.height + TILE_TOP, z: tile.z, tile, px: { l: side, r: side, t: Math.ceil(pin * 1.38) + 8, b: 6 } }; // (it bounces a little)
  }
  /** … and the others, tile by tile (pins on one tile stand side by side: pinPack.js). */
  function mapOthers(h, ppu) {
    const at = new Map();
    for (const [id, P] of S.pawns) {
      const tileId = P.goalTile ?? P.tileId;
      if (id === S.shownCurrent || !S.layout.tiles[tileId]) continue;
      if (!at.has(tileId)) at.set(tileId, []);
      at.get(tileId).push({ P, name: cssW >= NAMES_FROM && S.pawns.size <= NAMES_UPTO && S.chars.find((c) => c.id === id)?.isMe ? pins.nameOf(id) : 0 });
    }
    const pin = pinPixels(1.5 * ppu, { canvasH: h }) * pinBoost();
    const nh = clamp(pin * 0.3, 20, 36);
    const here = S.layout.tiles[S.pawns.get(S.shownCurrent)?.goalTile ?? S.pawns.get(S.shownCurrent)?.tileId];
    return [...at].map(([tileId, list]) => {
      const tile = S.layout.tiles[tileId];
      const names = list.some((q) => q.name);
      const side = Math.ceil(list.reduce((w, q) => w + Math.max(pin * 0.8, q.name * nh), 0) / 2) + 4;
      // (right behind or before the acting piece its pin stands higher: they stack)
      const near = here && Math.hypot(here.x - tile.x, here.z - tile.z) < 2.6 * (S.layout.spacing || 1.95) ? pin * 0.5 : 0;
      return { key: `${tileId}*${list.length}${names ? 'n' : ''}`, x: tile.x, y: Math.max(...list.map((q) => q.P.pawn.height)) + TILE_TOP, z: tile.z, px: { l: side, r: side, t: Math.ceil(pin * 1.05 + (names ? nh : 0) + near) + 4, b: 0 } };
    });
  }

  /**
   * Whole-map fit of the shown era for these angles and the canvas (cached per quantized angle / aspect / cover —
   * a drag or the transition swing refits about every degree, not every frame).
   */
  function overviewFor(azimuth, polar) {
    if (!S.layout) return null;
    const az = quantizeAngle(azimuth);
    const pol = quantizeAngle(polar);
    const aspect = camera.aspect || 1.6;
    const cv = rig.cover;
    const w = cssW || canvas.clientWidth || 1;
    const h = cssH || canvas.clientHeight || 1;
    // px per world unit on the plain map: the pins of a small, near map are bigger
    const plain = `${aspect.toFixed(3)}|${cv.top}|${cv.bottom}`;
    if (S.layout.plain?.key !== plain) S.layout.plain = { key: plain, depth: fitPoints(S.viewPts, { azimuth: az, polar: pol, aspect, fov: camera.fov, inset: coverInset(cv) }).depth };
    const ppu = h / (2 * Math.max(4, S.layout.plain.depth) * Math.tan((camera.fov * Math.PI) / 360));
    const actor = mapActor(h, ppu);
    const others = mapOthers(h, ppu);
    const key = `${az.toFixed(2)}|${pol.toFixed(2)}|${aspect.toFixed(4)}|${camera.fov}|${cv.top}|${cv.bottom}|${w}x${h}|${rig.avoidKey ?? ''}|${actor?.key ?? ''}|${others.map((o) => o.key).join()}`;
    // the list of players leaves the right edge during a spin: the map doesn't move for that
    const size = `${w}x${h}|${S.layoutSeq}`;
    if (stage.mode === 'active' && rig.ov && rig.ovSize === size) return rig.ov;
    rig.ovSize = size;
    let ov = rig.ovCache.get(key);
    if (!ov) {
      const inset = coverInset(cv);
      // a high panel at the right edge (the list of players): the map stands beside it
      const list = w > h ? rig.avoid.filter((b) => b.x > w * 0.6 && b.x + b.w > w * 0.95 && b.h > h * 0.2) : [];
      if (list.length) inset.right = Math.max(inset.right, 1 - Math.min(...list.map((b) => b.x)) / w + 0.01);
      for (const b of rig.avoid) {
        // a bar across the middle of the top / bottom (the timeline of the eras) takes its whole edge
        if (!(b.x < w * 0.6 && b.x + b.w > w * 0.4 && b.h < h * 0.3)) continue;
        if (b.y < h * 0.06) inset.top = Math.max(inset.top, (b.y + b.h) / h + 0.015);
        else if (b.y + b.h > h * 0.94) inset.bottom = Math.max(inset.bottom, 1 - b.y / h + 0.015);
      }
      if (preset.fixedCamera) {
        // the sofa view: the pieces on a tile at the edge and their (bigger) pins stand beside it too
        const half = (pinPixels(0, { current: true, canvasH: h }) * pinBoost() * 0.5 + 30) / w;
        inset.left = Math.max(inset.left, half);
        inset.right = Math.max(inset.right, half);
      }
      // stay clear of the small roulette dial (always, so the view doesn't move when it shows / hides) and buttons
      const r = rouletteRegion('mini', w, h, { beside: dialBeside(w, h) });
      const avoid = [ndcBox({ x: r.x, y: r.y, w: r.size, h: r.size }, w, h), ...rig.avoid.map((b) => ndcBox(b.x < w * 0.05 && b.h > h * 0.35 ? { ...b, w: b.w + 0.04 * w } : b, w, h))].filter(Boolean); // (the menu's hand points a little beyond it)
      ov = overviewView(S.layout, { azimuth: az, polar: pol, aspect, fov: camera.fov, inset, avoid, points: S.viewPts, actor, others, height: h, maxGrow: 1.9, keyGrow: 1.9 });
      if (rig.ovCache.size >= 8) rig.ovCache.delete(rig.ovCache.keys().next().value);
      rig.ovCache.set(key, ov);
    }
    rig.ov = ov;
    return ov;
  }

  function followChar(charId) {
    rig.follow = charId;
    if (charId == null || charId === rig.actor) return;
    // somebody else acts: the camera drives itself again (a map view the user turned stays as it is)
    rig.actor = charId;
    if (rig.view === 'follow') rig.userRotate = rig.userPan = false;
    if (rig.view === 'follow') orbit.panX = orbit.panZ = 0;
  }
  /** A swing of the follow camera around the piece ('orbit'), on top of everything. */
  function accent(kind, { sec = 1.1, amp = 0.5 } = {}) {
    if (S.reduced || preset.fixedCamera) return;
    rig.swing = { t: 0, sec, amp: Math.random() < 0.5 ? -amp : amp };
  }

  /** 'follow' | 'overview' — a fresh framing (zoom / pan reset); hooks.onViewChange reports changes. */
  /** HUD boxes + the legend: what the map, the pins and the signs stay clear of. */
  function joinAvoid() {
    rig.avoid = rig.legend ? [...rig.hud, rig.legend] : rig.hud;
    // (upright phones: the legend hangs under the timeline, the map starts below it)
    const low = rig.legend && rig.legend.y < cssH / 2 ? (rig.legend.y + rig.legend.h + 6) / cssH : 0;
    rig.cover = low > rig.hudCover.top ? { ...rig.hudCover, top: low } : rig.hudCover;
    rig.avoidKey = rig.avoid.map((b) => `${b.x},${b.y},${b.w},${b.h}`).join(';');
  }
  function updateLegend() {
    const on = (preset.fixedCamera || rig.view === 'overview') && !!S.layout;
    const key = `${on}|${S.layoutSeq}|${cssW}x${cssH}|${rig.hud.map((b) => `${b.x},${b.y},${b.w}`).join(';')}`;
    if (key === rig.legendKey) return;
    rig.legendKey = key;
    const c = canvas.getBoundingClientRect();
    const keys = rig.hud.filter((b) => b.y + b.h > cssH * 0.85 && b.x > cssW * 0.35).map((b) => b.x);
    const r = legend.set(on ? S.board?.eras?.[S.eraIndex] : null, { world: S.world, meta, limit: c.left + Math.min(cssW, ...keys) - 10 });
    rig.legend = r && { x: Math.round(r.left - c.left), y: Math.round(r.top - c.top), w: Math.round(r.width), h: Math.round(r.height) };
    joinAvoid();
  }
  function setView(mode) {
    const next = mode === 'overview' ? 'overview' : 'follow';
    const changed = next !== rig.view;
    rig.view = next;
    rig.userZoom = false;
    rig.userPan = false;
    rig.userRotate = false;
    orbit.panX = orbit.panZ = 0;
    if (changed) hooks.onViewChange?.(next);
  }

  /** Put the camera straight onto the first frame of the fly-over / the whole-map view (behind the era-transition fade). */
  function snapOverview(fly = true) {
    const a = viewAngles();
    const ov = overviewFor(a.azimuth, a.polar);
    if (!ov) return;
    const f = flyOver(fly ? 0 : 1);
    const st = S.layout.start ?? { x: 0, z: 0 };
    rig.target.set(lerp(ov.target.x, st.x, f.near), 0, lerp(ov.target.z, st.z, f.near));
    Object.assign(orbit, { azimuth: a.azimuth + f.swing, polar: a.polar + f.polar, radius: ov.radius * f.radius });
    rig.lens = { x: 0.5, y: 0.5 };
  }

  /**
   * 인생 갈림길: the camera looks over the three lanes for as long as the choice is open. → {focus(route), frame({top, bottom}), end()}
   * (`frame`: shares of the canvas the page covers), null without lanes / on the TV's fixed view.
   */
  let fork = null;
  function showFork() {
    const L = S.layout;
    const R = L?.era?.routes;
    if (!R || preset.fixedCamera) return null;
    fork?.end();
    const lanes = createForkLanes(scene, R, { colors: ROUTE_COLORS });
    const pts = Object.values(R).flatMap((r) => [...r.ribbon.map((p) => ({ x: p.x, y: 0.3, z: p.z })), ...(r.label ? [{ x: r.label.x, y: 4, z: r.label.z }] : [])]);
    const signs = (on, focus = null) => {
      for (const [id, sp] of Object.entries(S.labels.routes[S.eraIndex] ?? {})) sp.userData.pulse = !on ? 1 : id === focus ? 2.1 : focus ? 1.35 : 1.7;
    };
    let inset = {};
    const hold = { kind: 'fork', t: 0, sec: Infinity, resolve() {} };
    const aim = () => {
      const cam = { ...viewAngles(), aspect: camera.aspect || 1.6, fov: camera.fov };
      // (a low screen with high cards leaves a slit: the lanes keep a quarter of the height, or the pin alone would send the camera to the moon)
      const top = inset.top ?? 0.12;
      const free = { ...inset, bottom: Math.min(inset.bottom ?? 0.14, 0.74 - top) };
      let v = zoneView(pts, { ...cam, inset: free });
      const far = v.radius * 2.2;
      // the piece that chooses stands in the picture with its pin and name
      const actor = mapActor(cssH || 720, 0);
      for (let i = 0; actor && i < 2; i++) {
        const w = zoneView([...pts, ...screenBoxPoints(actor, actor.px, v, { ...cam, height: cssH || 720 })], { ...cam, inset: free });
        if (w.radius > far) break;
        v = w;
      }
      hold.view = v;
      hold.inset = inset;
    };
    aim();
    rig.hold?.resolve();
    rig.hold = hold;
    signs(true);
    fork = {
      update: lanes.update,
      focus(id) {
        lanes.focus(id);
        glow.focusFork(id);
        signs(true, id);
      },
      frame(cover) {
        inset = cover;
        aim();
      },
      end() {
        if (rig.hold === hold) rig.hold = null;
        lanes.dispose();
        glow.focusFork(null);
        signs(false);
        if (fork === this) fork = null;
      },
    };
    return fork;
  }

  /** A timed camera shot ({kind: 'flyover'} | {kind: 'zone', view}); resolves when it ends. */
  function holdShot(shot) {
    rig.hold?.resolve();
    return new Promise((resolve) => {
      const H = { t: 0, ...shot, resolve };
      rig.hold = H;
      setTimeout(() => {
        if (rig.hold === H) {
          rig.hold = null;
          resolve();
        }
      }, shot.sec * 1000 + 800);
    });
  }

  function updateCamera(dt) {
    const ease = (rate) => 1 - Math.exp(-dt * rate);
    const [w, h] = [cssW || canvas.clientWidth || 1, cssH || canvas.clientHeight || 1];
    const H = rig.hold;
    const P = rig.follow ? S.pawns.get(rig.follow) : null;
    const map = preset.fixedCamera || rig.view === 'overview';
    let lens = null; // null = the picture's centre
    let zoom = 1;
    let az = 0;
    let pol = 0;
    if (H) {
      H.t += dt;
      const k = Math.min(1, H.t / H.sec);
      const a = viewAngles();
      if (H.kind === 'flyover') {
        const ov = overviewFor(a.azimuth, a.polar);
        const f = flyOver(k);
        const st = S.layout?.start ?? { x: 0, z: 0 };
        if (ov) {
          rig.target.set(lerp(ov.target.x, st.x, f.near), 0, lerp(ov.target.z, st.z, f.near));
          Object.assign(orbit, { azimuth: a.azimuth + f.swing, polar: a.polar + f.polar, radius: ov.radius * f.radius });
        }
      } else if (H.view) {
        rig.target.lerp(rig.goal.set(H.view.target.x, 0, H.view.target.z), ease(4));
        orbit.radius = lerp(orbit.radius, H.view.radius, ease(3));
        if (!rig.userRotate) {
          orbit.azimuth = dampAngle(orbit.azimuth, a.azimuth, dt);
          orbit.polar = lerp(orbit.polar, a.polar, ease(3));
        }
      }
      if (H.t >= H.sec) {
        rig.hold = null;
        H.resolve();
      }
    } else if (map) {
      const a = viewAngles();
      const ov = overviewFor(a.azimuth, a.polar);
      if (!rig.userRotate || preset.fixedCamera) {
        orbit.azimuth = dampAngle(orbit.azimuth, a.azimuth, dt, { rate: 4.5, maxTurn: 6 });
        orbit.polar = lerp(orbit.polar, a.polar, ease(4.5));
      }
      if (ov) {
        rig.goal.set(ov.target.x, 0, ov.target.z);
        if (!preset.fixedCamera) {
          rig.goal.x += orbit.panX;
          rig.goal.z += orbit.panZ;
        }
        rig.target.lerp(rig.goal, ease(4.5));
        if (!rig.userZoom || preset.fixedCamera) orbit.radius = lerp(orbit.radius, ov.radius, ease(3));
      }
    } else {
      const o = chaseOrbit(w, h, { mine: S.mine || !S.spectating });
      let far = 0;
      if (P) {
        const road = chaseYaw(P);
        const yaw = rig.userRotate ? road : viewYaw(P, road);
        const g = P.pawn.group.position;
        // look a little ahead of the piece; pans move the looked-at point
        rig.goal.set(g.x + Math.sin(yaw) * 0.9 + orbit.panX, 0, g.z + Math.cos(yaw) * 0.9 + orbit.panZ);
        far = Math.hypot(rig.goal.x - rig.target.x, rig.goal.z - rig.target.z);
        rig.target.lerp(rig.goal, ease(P.moving ? 7 : 3.6));
        if (!rig.userRotate) {
          orbit.azimuth = dampAngle(orbit.azimuth, yaw + Math.PI, dt);
          orbit.polar = lerp(orbit.polar, o.polar, ease(3));
        }
      }
      // flying to a piece far away: rise on the way so the map can be read
      if (!rig.userZoom) orbit.radius = lerp(orbit.radius, o.radius * (1 + Math.min(0.75, far / 45)), ease(far > 8 ? 4 : 2.4));
      const box = stage.mode === 'hidden' ? null : rouletteRegion(stage.mode, w, h, { sheet: stage.sheet });
      // my turn: the command menu stands at the left edge while the wheel waits (unless the HUD says how wide it is)
      const left = rig.cover.left || (box && stage.mode === 'idle' && w > h && w > 700 ? 0.2 : 0);
      lens = focusPoint(w, h, { ...rig.cover, left, box });
      // the landing: closer while the acting piece keeps the stage
      const close = !S.reduced && P && !P.moving && performance.now() < S.lingerUntil ? 1 : 0;
      rig.push += (close - rig.push) * ease(close ? 7 : 3.2);
      zoom *= 1 - 0.16 * rig.push;
      if (rig.swing) {
        const q = rig.swing;
        q.t += dt;
        const k = q.t / q.sec;
        if (k >= 1) rig.swing = null;
        else {
          const wave = Math.sin(k * Math.PI);
          az += q.amp * Math.sin(k * Math.PI * 2) * 0.6;
          pol += 0.16 * wave;
          zoom *= 1 - 0.3 * wave;
        }
      }
    }
    const lk = ease(5);
    rig.lens.x = lerp(rig.lens.x, lens?.x ?? 0.5, lk);
    rig.lens.y = lerp(rig.lens.y, lens?.y ?? 0.5, lk);
    // a far overview: fog behind the board's far edge, far plane beyond it, zoom limit above the whole-map radius
    const r = orbit.radius * zoom;
    const fog = fogRange(r, S.extent);
    scene.fog.near = fog.near;
    scene.fog.far = fog.far;
    camera.far = fog.cameraFar;
    const off = lensOffset(rig.lens, w, h);
    if (Math.abs(off.x) + Math.abs(off.y) > 0.5) camera.setViewOffset(w, h, off.x, off.y, w, h);
    else if (camera.view?.enabled) camera.clearViewOffset();
    else camera.updateProjectionMatrix();
    orbit.maxRadius = Math.max(ORBIT_LIMITS.maxRadius, (rig.ov?.radius ?? 0) * 1.3, S.extent * 2.6);
    az += orbit.azimuth;
    pol = clamp(pol + orbit.polar, 0.05, 1.45);
    const sp = Math.sin(pol);
    camera.position.set(rig.target.x + Math.sin(az) * sp * r, rig.target.y + LOOK_Y + Math.cos(pol) * r, rig.target.z + Math.cos(az) * sp * r);
    camera.lookAt(rig.target.x, rig.target.y + LOOK_Y, rig.target.z);
  }

  // ---------- overlays ----------
  let bannerTimer = null;
  let bannerAt = 0;
  function banner(text, ms = 1600) {
    bannerAt = performance.now();
    elBanner.textContent = text;
    elBanner.hidden = false;
    elBanner.classList.remove('show');
    void elBanner.offsetWidth;
    elBanner.classList.add('show');
    clearTimeout(bannerTimer);
    bannerTimer = setTimeout(() => (elBanner.hidden = true), ms);
  }
  /** The amount over the piece takes over from the banner in front of it (which was up long enough to be read). */
  function bannerAway() {
    if (elBanner.hidden) return;
    clearTimeout(bannerTimer);
    bannerTimer = setTimeout(() => {
      elBanner.classList.remove('show'); // (its CSS: opacity 0 without `show`)
      elBanner.hidden = true;
    }, Math.max(0, 700 - (performance.now() - bannerAt)));
  }
  function renderSubtitle() {
    const text = S.animSubtitle || S.subtitle;
    elSub.hidden = !text;
    elSub.textContent = text;
    elSub.classList.toggle('mine', S.mine && !S.animSubtitle);
    elSub.classList.toggle('plain', !!S.animSubtitle && !/목표|·/.test(text)); // (only names the player and the wheel / the steps: an upright phone shows both already)
  }
  function showNumber(v) {
    const r = rouletteRegion('active', canvas.clientWidth, canvas.clientHeight);
    elNum.textContent = String(v);
    elNum.style.left = `${r.x + r.size / 2}px`;
    elNum.style.top = `${r.y + r.size / 2}px`;
    elNum.style.fontSize = `${Math.round(r.size * (typeof v === 'number' ? 0.32 : 0.17))}px`;
    elNum.hidden = false;
    elNum.classList.remove('show');
    void elNum.offsetWidth;
    elNum.classList.add('show');
    setTimeout(() => (elNum.hidden = true), 800);
  }

  /** The waiting wheel (or none) for the shown character + the shimmering tiles of my coming roll. */
  function syncRoulette() {
    if (stage.mode === 'active') return;
    stage.setSmall(preset.fixedCamera || rig.view === 'overview');
    stage.setLimit(S.limit);
    // it waits only for somebody who can pull it here; other players' wheels slide in for their spin
    const waits = S.rouletteIdleWanted && S.rouletteIdleTappable && !S.wheelAway;
    stage.setMode(waits ? 'idle' : 'hidden');
    stage.setTappable(waits);
    syncGlow();
  }
  /** Somebody stands at the fork and has no route yet: arrows on the first tile of every route. */
  function syncFork(P) {
    const era = S.layout?.era;
    const at = era?.fork != null ? S.layout.tiles[era.tileIds[era.fork]] ?? S.layout.tiles[era.fork] : null;
    const c = S.chars.find((x) => x.id === S.shownCurrent);
    const on = !!at && !!P && !P.moving && P.tileId === at.id && !c?.route;
    const key = on ? at.id : '';
    if (on) glow.forkScale = clamp(camera.position.distanceTo(P.pawn.group.position) / 27, 1, 1.9);
    if (key === S.forkKey) return;
    S.forkKey = key;
    glow.setFork(on ? Object.entries(era.routes ?? {}).map(([id, r]) => [id, S.layout.tiles[r.tileIds[0]]]).filter(([, t]) => t).map(([id, t]) => ({ id, x: t.x, z: t.z, yaw: Math.atan2(t.x - at.x, t.z - at.z) })) : null);
  }
  function syncGlow() {
    const P = S.pawns.get(S.shownCurrent);
    if (!P || !S.mine || (stage.mode !== 'idle' && !(S.wheelAway && stage.mode === 'hidden')) || !S.rouletteIdleTappable || P.moving || !S.layout) return glow.setPath(null);
    const c = S.chars.find((x) => x.id === S.shownCurrent);
    const list = reachable(S.board?.eras?.[S.eraIndex], P.tileId, { route: c?.route ?? null, limit: S.limit }).map((o) => ({ ...o, tile: S.layout.tiles[o.id] })).filter((o) => o.tile);
    const t = S.layout.tiles[P.tileId];
    glow.setPath(list, t ? { x: P.target.x, z: P.target.z, yaw: list.length ? Math.atan2(S.layout.tiles[list[0].id].x - t.x, S.layout.tiles[list[0].id].z - t.z) : t.heading ?? t.yaw, view: viewYaw(P, chaseYaw(P)), side: rig.userRotate ? 1 : turnTo(leanAt(P.tileId, P).heading, viewYaw(P, chaseYaw(P))) < 0 ? -1 : 1, big: t.big } : null);
  }

  // ---------- current / sync ----------
  function applyCurrent() {
    const id = S.current;
    if (!animator.busy()) {
      // the state moved on to another era without an eraTransition animation (reload / missed events) → rebuild now
      if (S.wantEra != null && S.wantEra !== S.eraIndex) buildEra(S.wantEra);
      setShown(id);
      S.animSubtitle = '';
      renderSubtitle();
      followChar(id); // (the overview view keeps showing the whole map)
      reconcile();
      syncRoulette();
    }
  }

  /** Glide pawns whose shown tile differs from the authoritative state (no pending animation). */
  function reconcile() {
    if (animator.busy()) return;
    let changed = false;
    for (const c of S.chars) {
      const P = S.pawns.get(c.id);
      if (!P || P.moving) continue;
      if ((c.position?.eraIndex ?? S.eraIndex) !== S.eraIndex) continue; // still showing the previous era's map
      const want = tileIdForPosition(S.board, c.position);
      if (P.tileId !== want) {
        P.tileId = S.layout?.tiles[want] ? want : startTileId();
        changed = true;
      }
    }
    if (changed) arrange();
  }

  function scheduleSync() {
    clearTimeout(S.syncTimer);
    S.syncTimer = setTimeout(() => {
      if (!animator.busy()) applyCurrent();
    }, 380);
  }

  // ---------- animation steps ----------
  const cameraOn = (charId) => {
    if (!preset.fixedCamera && !rig.userPan) followChar(charId);
    else rig.follow = charId;
  };

  async function hopPath(e, ctx) {
    const P = S.pawns.get(e.charId);
    if (!P || !S.layout) return;
    clearTimeout(S.syncTimer);
    setShown(e.charId);
    cameraOn(e.charId);
    const name = S.chars.find((c) => c.id === e.charId)?.name ?? '';
    S.animSubtitle = e.resumed ? `🚶 ${name} 이어서 ${e.path.length}칸` : `🚶 ${name} ${e.path.length}칸 이동`;
    renderSubtitle();
    if (e.from && S.layout.tiles[e.from] && P.tileId !== e.from) placeAt(P, e.from, true);
    const path = (e.path ?? []).filter((id) => S.layout.tiles[id]);
    const wait = Math.max(0, Number(e.remaining) || 0); // a pause at 찬스 광장 / 한방역전섬: these tiles come after it
    const total = path.length + wait;
    if (ctx.instant || !path.length) {
      if (path.length) placeAt(P, path.at(-1), true);
      hooks.onSteps?.(null, { charId: e.charId, total });
      return;
    }
    glow.setPath(null);
    const startId = startTileId();
    const from = P.tileId;
    const n = path.length;
    const line = roadPath(S.layout, [from, ...path]);
    const c = S.chars.find((x) => x.id === e.charId);
    // the camera already looks round the bend behind the last tile
    P.look = roadPath(S.layout, [from, ...path, ...roadAhead(S.board?.eras?.[S.eraIndex], path.at(-1), 4, { route: c?.route ?? null })]);
    P.s = 0;
    P.goalTile = path.at(-1);
    P.moving = true;
    // STOP plates are a little higher than the road: a soft ramp around their stops
    const tops = [from, ...path].map((id) => tileTop(S.layout.tiles[id]) - TILE_TOP);
    const roadY = (s) => TILE_TOP + Math.max(0, ...line.stops.map((q, i) => (tops[i] ? tops[i] * clamp((1.5 - Math.abs(s - q)) / 0.35, 0, 1) : 0)));
    arrange();
    const grp = P.pawn.group;
    const holder = P.pawn.holder;
    const bs = P.pawn.baseScale;
    const p0 = line.at(0);
    const off = { x: grp.position.x - p0.x, z: grp.position.z - p0.z, scale: grp.scale.x, yaw: turnTo(p0.yaw, grp.rotation.y) };
    let at = 0;
    let lastYaw = p0.yaw;
    let lean = 0;
    hooks.onSteps?.(total, { charId: e.charId, total });
    const arrive = (i) => {
      P.tileId = path[i];
      audio.hop(i, { total: n, car: true });
      hooks.onSteps?.(total - i - 1, { charId: e.charId, total });
      if (path[i] === startId && n > 1) emotion.pop(e.charId, '🔁', { dur: 1.1 }); // wrapped past the start
      const g = grp.position;
      const y = grp.rotation.y;
      const dust = particleCount(preset.name, 4);
      if (dust && !S.reduced) particles.burst('puff', { x: g.x - Math.sin(y) * 0.8, y: TILE_TOP - 0.25, z: g.z - Math.cos(y) * 0.8 }, dust, { up: 0.9, spread: 0.8, life: 0.5, floor: TILE_TOP });
    };
    const sec = driveTime(n, preset.name !== 'high') / (ctx.speed ?? 1);
    let prev = 0;
    await tweens.add(sec, (k) => {
      const s = driveEase(k, n) * line.length;
      P.s = s;
      while (at < n && s >= (line.stops[at + 1] ?? line.length) - 0.2) arrive(at++);
      const p = line.at(s);
      const b = 1 - Math.min(1, s / Math.max(0.1, line.stops[1] ?? line.length)); // off the parking slot during the first tile
      grp.position.set(p.x + off.x * b, roadY(s), p.z + off.z * b);
      grp.rotation.y = P.yaw = p.yaw + off.yaw * b;
      grp.scale.setScalar(lerp(1, off.scale, b));
      // a light bounce per tile, squash on the ground, leaning out of the bends, nose up when starting and down when braking
      const i0 = Math.min(at, n - 1);
      const [a0, a1] = [line.stops[i0] ?? 0, line.stops[i0 + 1] ?? line.length];
      const u = clamp((s - a0) / Math.max(0.01, a1 - a0), 0, 1);
      const hop = S.reduced ? 0 : 4 * u * (1 - u);
      const turn = clamp(turnTo(lastYaw, p.yaw) / Math.max(0.004, k - prev) / sec / 9, -1, 1);
      lean = lerp(lean, turn, 0.25);
      lastYaw = p.yaw;
      prev = k;
      holder.position.y = hop * 0.2;
      const sq = 1 + (hop - 0.45) * 0.1;
      holder.scale.set((bs * (2 - sq + 1)) / 2, bs * sq, (bs * (2 - sq + 1)) / 2);
      P.pawn.pose({ lean: S.reduced ? 0 : -lean * 0.16, pitch: S.reduced ? 0 : -0.1 * clamp(1 - k * 6, 0, 1) + 0.1 * clamp((k - 0.86) * 9, 0, 1) });
    });
    holder.scale.setScalar(bs);
    holder.position.y = 0;
    P.pawn.pose({});
    P.tileId = path.at(-1);
    P.goalTile = null;
    P.settleAt = performance.now() / 1000; // settle wobble (frame loop)
    P.moving = false;
    P.look = null;
    arrange();
    if (!wait) hooks.onSteps?.(null, { charId: e.charId, total });
  }

  /** The tile lights up, the camera comes closer, things fly; bad tiles get a rain cloud. */
  function landedFx(e) {
    const t = S.layout?.tiles[e.tileId];
    if (!t) return;
    // light, particles and face by family and grade of the tile (shared/tiles.js): a 왕별 is a bigger show than a 별
    const show = landShow(e);
    glow.light(t, show.tone, { strong: preset.name !== 'tv' && show.power > 1, power: show.power });
    linger(LINGER.landed);
    const n = particleCount(preset.name, 10 + 26 * show.n);
    if (show.mood) moodOf(e.charId, show.mood);
    if (show.mood === 'cry' && n) particles.rain(() => overHead(e.charId), { sec: 1.5, drops: n });
    if (show.burst === 'confetti') cheer(e.charId, 40);
    else if (show.burst && n) particles.burst(show.burst, { x: t.x, y: TILE_TOP, z: t.z }, n, show.burst === 'gloom' ? { up: 1.2, spread: 1.3, life: 1.2 } : { up: 2.8 + show.power * 0.6, colors: ['star', 'heart', 'spark'].includes(show.burst) ? [show.tone, '#fffbe0', show.tone] : undefined });
    if (show.confetti) cheer(e.charId, 26);
    if (landChip(e)) chip.show(e, { world: S.world, meta });
  }
  /** The board stays with the acting piece for at least `ms` more (the camera close, no turn change: the `beat` step waits for it). */
  function linger(ms) {
    S.lingerUntil = Math.max(S.lingerUntil, performance.now() + ms);
  }
  /** Upright phones: the row of pins under the plate names everybody else's gains, their pieces stay quiet (four on one tile = a heap of numbers). */
  const toldByPins = (charId) => cssW < 700 && cssH > cssW && charId !== S.shownCurrent;
  /** Money: the one big amount over the pin, the face, coins that fly to the player's plate. */
  function money(charId, delta) {
    const P = S.pawns.get(charId);
    if (P) P.paidUntil = performance.now() + LINGER.result;
    if (charId === S.shownCurrent) bannerAway();
    if (!toldByPins(charId)) emotion.amount(charId, delta, (v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${won(Math.abs(v))}`);
    moodOf(charId, delta > 0 ? 'joy' : 'cry', LINGER.result / 1000 + 0.2);
    if (delta > 0) coinsHome(charId, delta);
  }
  function coinsHome(charId, delta) {
    const n = particleCount(preset.name, coinCount(delta) / 2);
    const to = n && !S.reduced && !document.hidden ? hooks.moneyHome?.(charId) : null;
    const at = to && pins.sizeOf(charId);
    if (!at) return;
    const P = S.pawns.get(charId);
    const q = tmpLabel.copy(P.pawn.group.position).setY(P.pawn.group.position.y + pinAt(P)).project(camera);
    const box = canvas.getBoundingClientRect();
    const [x0, y0] = [((q.x + 1) / 2) * cssW, ((1 - q.y) / 2) * cssH];
    const [x1, y1] = [to.x + to.width / 2 - box.left, to.y + to.height / 2 - box.top];
    for (let i = 0; i < Math.min(10, n); i++) {
      const c = document.createElement('i');
      c.className = 'b3-coin';
      overlay.appendChild(c);
      const [sx, sy] = [x0 + (Math.random() - 0.5) * 90, y0 - 20 + (Math.random() - 0.5) * 70];
      const at3 = (x, y, k) => `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) scale(${k})`;
      const a = c.animate([{ transform: at3(x0, y0, 0.2), opacity: 1 }, { transform: at3(sx, sy, 1), opacity: 1, offset: 0.3, easing: 'cubic-bezier(.5,0,.8,.6)' }, { transform: at3(x1, y1, 0.55), opacity: 1 }], { duration: 720 + i * 45, delay: 260 + i * 35, easing: 'ease-out', fill: 'backwards' });
      a.onfinish = a.oncancel = () => c.remove();
    }
  }
  /** World point just over a piece (under its pin). */
  function overHead(charId) {
    const P = S.pawns.get(charId);
    if (!P) return null;
    const g = P.pawn.group.position;
    return { x: g.x, y: g.y + pinAt(P) + 0.55, z: g.z };
  }
  /** Things burst out of a piece. */
  function burstAt(charId, kind, count, opts) {
    moodOf(charId, kind === 'puff' || kind === 'drop' ? 'cry' : 'joy');
    const P = S.pawns.get(charId);
    const n = particleCount(preset.name, count);
    if (P && n) particles.burst(kind, { x: P.pawn.group.position.x, y: TILE_TOP + 0.3, z: P.pawn.group.position.z }, n, opts);
  }
  /** Confetti cannons from both sides + a camera swing around the piece: something big happened. */
  function cheer(charId, count = 40, { swing = true } = {}) {
    const P = S.pawns.get(charId);
    const n = particleCount(preset.name, count);
    if (P && n && !S.reduced) particles.cannons({ x: P.pawn.group.position.x, y: TILE_TOP, z: P.pawn.group.position.z }, pins.axes.right, n);
    if (swing) accent('orbit', { sec: 1.7 });
    if (mascotState.on) mascots.react('hop');
  }

  const handlers = {
    turnStarted: () => {},
    // the end of a turn: what it did stays on the stage for a moment before the next player gets the camera
    beat: (e, ctx) => {
      const left = S.lingerUntil - performance.now();
      if (ctx.instant || left <= 0) return;
      return ctx.sleep(ctx.waiting('spun') ? Math.min(left, LINGER.waiting) : left);
    },
    spun: async (e, ctx) => {
      hooks.onStep?.(e);
      setShown(e.charId);
      cameraOn(e.charId);
      const name = S.chars.find((c) => c.id === e.charId)?.name ?? '';
      // 룰렛 실력 모드: everyone sees what was aimed, then 「🎯 목표 7 → 결과 8」
      S.animSubtitle = e.skill ? `🎯 ${name}의 룰렛! 목표 ${e.target}` : `🎡 ${name}의 룰렛!`;
      // 큰 수 / 작은 수 카드: the range this roulette is limited to (딱 그 칸 / 월급날 직행 say it after the wheel)
      const rng = modRange((Array.isArray(e.mods) ? e.mods : []).find((m) => m?.kind === 'range'));
      if (rng) S.animSubtitle += ` · ${rng.icon} ${rng.text}`;
      renderSubtitle();
      if (ctx.instant) {
        hooks.onSpinResult?.(e);
        return;
      }
      glow.setPath(null);
      const at = S.pawns.get(e.charId)?.tileId;
      const only = (Array.isArray(e.mods) ? e.mods : []).find((m) => m?.kind === 'exact');
      stage.setLimit(spinNote(e)?.rush ? { rush: true } : only ? { exact: e.value } : rng ? { min: rng.min, max: rng.max } : null);
      stage.setMode('active');
      stage.setTappable(false);
      await stage.spin(e.value, { duration: (preset.name === 'high' ? 2.6 : 2.2) / (ctx.speed ?? 1), target: e.skill ? e.target : null });
      stage.wheel.highlight(true);
      audio.play('ding');
      showNumber(spinNote(e)?.rush ? '월급날!' : e.value);
      // the tile this roll leads to blinks before the car starts
      const era = S.board?.eras?.[S.eraIndex];
      const goal = at && roadAhead(era, at, e.steps ?? e.value, { route: S.chars.find((c) => c.id === e.charId)?.route ?? null, halt: true }).at(-1);
      if (goal) glow.light(S.layout?.tiles[goal], '#ffffff', { strong: false });
      hooks.onSpinResult?.(e); // the wheel has stopped (no spoiler): game2d toasts my own 🎯 result above cut-ins
      if (e.skill) {
        banner(aimText(e), 1900);
        emotion.pop(e.charId, aimShort(e), { dur: 1.8 });
      }
      // Stage 6: while serving the pawn moves only `steps` (half the roulette)
      if (e.halved && Number.isFinite(e.steps) && e.steps !== e.value) emotion.pop(e.charId, `🪖${e.steps}칸`, { dur: 1.6 });
      else if (spinNote(e)) {
        const note = spinNote(e); // Stage 7 card / item, 큰 수 · 작은 수 · 딱 그 칸 · 월급날 직행
        emotion.pop(e.charId, note.text.replace(' ', ''), { dur: 1.6 });
        if (note.rush) banner(`💨 ${name}, 월급날로 직행!`, 1600);
      }
      await ctx.sleep(800);
      stage.setMode('hidden');
    },
    betResolved: (e) => hooks.onStep?.(e),
    moved: async (e, ctx) => {
      await hopPath(e, ctx);
      hooks.onStep?.(e); // halted / resumed / wrapped notes (side panel floats)
      if (ctx.instant) return;
      const note = haltNote(e);
      if (!note || !e.halted) return;
      emotion.pop(e.charId, note.icon, { dur: 1.6 });
      banner(e.halted === 'salary' ? (e.rush ? '💨 월급날 직행! 도착' : '💵 월급날! 여기서 멈춰요') : e.halted === 'pass' ? '🎪 찬스 광장! 잠깐 멈춤' : e.halted === 'island' ? '🏝️ 한방역전섬! 인생 한 방?' : '🔀 인생 갈림길!', 1500);
      await ctx.sleep(e.halted === 'pass' || e.halted === 'island' ? 450 : 300);
    },
    // Loop maps: the whole table moves to the next era's map together (one transition per era)
    eraTransition: async (e, ctx) => {
      hooks.onStep?.(e);
      const eras = S.board?.eras ?? [];
      let i = eras.findIndex((x) => x.id === e.toEraId);
      if (i < 0) i = Number.isInteger(e.eraIndex) ? e.eraIndex : S.eraIndex + 1;
      const era = eras[i];
      banner(`${themeFor(era?.id).sign} ${era?.name ?? ''} 시대! 모두 새 지도로`, 2200);
      await switchEra(i, { animate: !ctx.instant });
    },
    eraChanged: (e, ctx) => {
      hooks.onStep?.(e);
      // per-character entries of a transition: a small sparkle (the transition itself tours the new map)
      if (!ctx.instant) emotion.pop(e.charId, '✨', { dur: 1.1 });
    },
    landed: async (e, ctx) => {
      if (ctx.instant) return;
      landedFx(e);
      await ctx.sleep(360);
    },
    moneyChanged: (e, ctx) => {
      hooks.onStep?.(e);
      if (!e.delta) return;
      if (ctx.instant) {
        if (ctx.rushed) S.net.set(e.charId, (S.net.get(e.charId) ?? 0) + e.delta);
        return;
      }
      money(e.charId, e.delta);
      linger(LINGER.result);
      if (e.delta > 0) burstAt(e.charId, 'coin', coinCount(e.delta), { up: 4 + Math.min(3, e.delta / 200), spread: 1.3, life: 1.15 });
      return ctx.sleep(180);
    },
    routeChosen: async (e, ctx) => {
      hooks.onStep?.(e);
      const info = routeInfo(e.route);
      banner(`${info.icon} ${info.name} 루트!`);
      if (ctx.instant || !S.layout?.era?.routes) return;
      const labels = S.labels.routes[S.eraIndex] ?? {};
      const chosen = labels[e.route];
      if (chosen) {
        tweens.add(2.4, (k) => (chosen.userData.pulse = 1 + Math.sin(k * Math.PI) * 0.45));
      }
      if (preset.fixedCamera) return ctx.sleep(1400);
      // a quick look over the branch zone: fork → the chosen lane → rejoin
      const L = S.layout;
      const r = L.era.routes[e.route];
      const fork = L.tiles[S.board.eras[S.eraIndex]?.tiles?.[L.era.fork]?.id];
      const rejoin = L.tiles[S.board.eras[S.eraIndex]?.tiles?.[L.era.rejoin]?.id];
      const pts = [fork, rejoin, ...(r?.ribbon ?? [])].filter(Boolean).map((p) => ({ x: p.x, y: 0.3, z: p.z }));
      if (r?.label) pts.push({ x: r.label.x, y: 2.8, z: r.label.z });
      const zone = zoneView(pts, { ...viewAngles(), aspect: camera.aspect || 1.6, fov: camera.fov });
      await holdShot({ kind: 'zone', view: zone, sec: 1.8 });
      followChar(e.charId);
    },
    finished: async (e, ctx) => {
      hooks.onStep?.(e);
      const name = S.chars.find((c) => c.id === e.charId)?.name ?? '';
      // final era (노년 골인 경쟁): goal order is back; 빈곤 농장 / 조기 은퇴 finish without the goal
      banner(e.retired === 'early' ? `🏖️ ${name} 조기 은퇴!` : e.retired === 'late' ? `⏰ 노년 마감 — ${name} ${e.place}등` : e.retired === 'bust' ? `🌾 ${name} 빈곤 농장행…` : `🏁 ${name} ${e.place}등 골인!`, 2000);
      if (ctx.instant) return;
      cheer(e.charId, e.retired ? 24 : 60);
      await ctx.sleep(1300);
    },
    bonusSpin: (e, ctx) => {
      hooks.onStep?.(e);
      if (!ctx.instant) emotion.pop(e.charId, `🎰${e.value}`, { dur: 1.4 });
      return ctx.sleep(ctx.instant ? 0 : 300);
    },
    gameOver: async (e, ctx) => {
      hooks.onStep?.(e);
      banner('🏆 게임 종료! 결과 발표', 1800);
      if (!ctx.instant) await ctx.sleep(1500);
    },
    emotion: (e, ctx) => {
      if (!ctx.instant && performance.now() < (S.pawns.get(e.charId)?.paidUntil ?? 0)) return; // the pin's face and the amount say it already
      if (!ctx.instant && emotionThrottle(`${e.charId}:${e.emotion}`)) emotion.pop(e.charId, e.emotion);
    },
    // ---------- Stage 6 ----------
    statChanged: (e, ctx) => {
      hooks.onStep?.(e);
      if (ctx.instant || !e.delta) return;
      const [icon, color] = STAT_FLOAT[e.stat] ?? ['⭐', '#1f7a45'];
      if (!toldByPins(e.charId)) emotion.float(e.charId, `${e.reason === 'thanks' ? '🎁' : ''}${icon}${e.delta > 0 ? '+' : ''}${e.delta}`, e.delta > 0 ? color : FLOAT_COLORS.loss);
      linger(LINGER.result);
      return ctx.sleep(120);
    },
    salary: (e, ctx) => {
      hooks.onStep?.(e);
      if (ctx.instant) return;
      emotion.pop(e.charId, '💵', { dur: 1.4 });
      return ctx.sleep(120);
    },
    newsFlash: async (e, ctx) => {
      hooks.onStep?.(e);
      if (e.title) banner(`📰 ${e.title}`, 2600);
      if (!ctx.instant) await ctx.sleep(900);
    },
    // ---------- Stage 7 ----------
    cardUsed: async (e, ctx) => {
      hooks.onStep?.(e);
      if (ctx.instant) return;
      if (e.targetId) {
        emotion.pop(e.charId, '🃏', { dur: 1.2 });
        emotion.pop(e.targetId, '💢', { dur: 1.8 });
      } else emotion.pop(e.charId, e.cardId === 'pledge' ? '🗳️' : ROLL_CARD_POP[e.cardId] ?? '✨', { dur: 1.4 });
      await ctx.sleep(420);
    },
    // blue / red cards: a card left the hand (💍 결혼운 소멸 · 🩹 부상 회복 · 🗑️ 버림 · 🏅 공적 사용)
    cardLost: async (e, ctx) => {
      hooks.onStep?.(e);
      if (ctx.instant || !e.charId || e.reason === 'used') return; // 응모권 / 복권 used in a draw: the draw pops say it
      emotion.pop(e.charId, cardLostInfo(e, null).glyph, { dur: 1.3 });
      await ctx.sleep(250);
    },
    cardBlocked: async (e, ctx) => {
      hooks.onStep?.(e);
      if (ctx.instant) return;
      emotion.pop(e.targetId ?? e.charId, '🛡️', { dur: 1.8 });
      if (e.targetId && e.charId) emotion.pop(e.charId, '💦', { dur: 1.2 });
      await ctx.sleep(420);
    },
    holidayStarted: async (e, ctx) => {
      hooks.onStep?.(e);
      banner(e.kind === 'chuseok' ? '🌕 추석 대잔치!' : e.kind === 'seol' ? '🧧 설날 대잔치!' : '🎉 명절 대잔치!', 2000);
      if (!ctx.instant) await ctx.sleep(700);
    },
    holidayResult: async (e, ctx) => {
      hooks.onStep?.(e);
      if (ctx.instant) return;
      for (const r of e.results ?? []) if (r.won) emotion.pop(r.charId, '🎴', { dur: 1.6 });
      await ctx.sleep(300);
    },
    tradeResolved: async (e, ctx) => {
      hooks.onStep?.(e);
      if (ctx.instant || e.status !== 'accepted') return;
      emotion.pop(e.fromId, '🤝', { dur: 1.4 });
      emotion.pop(e.toId, '🤝', { dur: 1.4 });
      await ctx.sleep(200);
    },
    ...Object.fromEntries(
      Object.entries(STAGE7_POP).map(([type, glyph]) => [
        type,
        async (e, ctx) => {
          hooks.onStep?.(e);
          if (ctx.instant) return;
          const id = type === 'gift' ? e.toId : e.charId;
          if (type === 'lottoDraw' && e.kuji) {
            // 세계 설정: 쿠지 뽑기 — every holder pops their rank (1등 🧸 … 꽝 🧻)
            for (const r of e.entries ?? []) emotion.pop(r.charId, KUJI_POP[r.rank] ?? '🎟️', { dur: 1.8 });
          } else if (type === 'lottoDraw') {
            for (const r of e.entries ?? []) if (Number(r.prize) > 0) emotion.pop(r.charId, '🎱', { dur: 1.8 });
          } else if (id) emotion.pop(id, type === 'cardGained' && e.cardId === 'injury' ? '🤕' : glyph, { dur: 1.5 });
          await ctx.sleep(type === 'lottoDraw' ? 300 : 350);
        },
      ]),
    ),
    // ---------- Stage 8 ----------
    ...Object.fromEntries(
      Object.entries(STAGE8_POP).map(([type, glyph]) => [
        type,
        async (e, ctx) => {
          hooks.onStep?.(e);
          if (ctx.instant) return;
          emotion.pop(e.charId, glyph, { dur: type === 'allowance' || type === 'houseSold' ? 1.2 : 1.7 });
          if (type === 'married' || type === 'childBorn' || type === 'houseBought') cheer(e.charId, type === 'married' ? 50 : 34);
          if (type === 'met' || type === 'dated' || type === 'married') burstAt(e.charId, 'heart', 14, { up: 2.4, spread: 1.4, life: 1.4 });
          await ctx.sleep(type === 'allowance' || type === 'houseSold' || type === 'dated' ? 200 : 450);
        },
      ]),
    ),
    // ---------- Stage 9 ----------
    submapEntered: async (e, ctx) => {
      hooks.onStep?.(e);
      if (ctx.instant) return;
      emotion.pop(e.charId, SUBMAP_POP[e.submap] ?? '🗺️', { dur: 1.5 });
      await ctx.sleep(350);
    },
    submapResult: async (e, ctx) => {
      hooks.onStep?.(e);
      if (ctx.instant) return;
      const amt = Number(e.amount) || 0;
      const r = String(e.result ?? '').toLowerCase();
      const lost = ['lose', 'lost', 'fail', 'failed', 'miss', 'none'].includes(r) || amt < 0;
      emotion.pop(e.charId, lost ? '💸' : amt > 0 ? `💰+${won(amt)}` : '✨', { dur: 1.7 });
      if (!lost && amt > 0) burstAt(e.charId, 'coin', coinCount(amt), { up: 5, spread: 1.6, life: 1.2 });
      else if (lost) moodOf(e.charId, 'cry') || particles.rain(() => overHead(e.charId), { sec: 1.2, drops: particleCount(preset.name, 10) });
      await ctx.sleep(420);
    },
    // ---------- 노년 역전 ----------
    islandResult: async (e, ctx) => {
      hooks.onStep?.(e);
      if (ctx.instant) return;
      const amt = Number(e.amount) || 0;
      const r = String(e.result ?? '');
      emotion.pop(e.charId, r === 'jackpot' ? `💥 대박! +${won(amt)}` : r === 'bust' ? '🌾 쪽박…' : r === 'retire' ? '🏖️ 은퇴' : e.win ? `🎯 +${won(amt)}` : `💸 ${won(amt)}`, { dur: r === 'jackpot' ? 2.4 : 1.8 });
      if (r === 'jackpot') banner(`💥 한방역전섬 대박!!! ×${Number(e.mult) || 1}`, 1800);
      else if (r === 'bust') banner('🌾 쪽박… 빈곤 농장으로', 1600);
      if (r === 'jackpot') cheer(e.charId, 60);
      if (e.win) burstAt(e.charId, 'coin', coinCount(amt), { up: 6, spread: 1.8, life: 1.3 });
      else if (r === 'bust') moodOf(e.charId, 'cry') || particles.rain(() => overHead(e.charId), { sec: 1.8, drops: particleCount(preset.name, 18) });
      await ctx.sleep(r === 'jackpot' ? 650 : 420);
    },
    contestResult: async (e, ctx) => {
      hooks.onStep?.(e);
      if (ctx.instant) return;
      emotion.pop(e.charId, e.place === 1 ? `🏆 우승! +${won(Number(e.prize) || 0)}` : e.place === 2 ? `🥈 +${won(Number(e.prize) || 0)}` : '😅 탈락', { dur: 1.6 });
      if (e.place === 1) cheer(e.charId, 32);
      await ctx.sleep(380);
    },
    auctionResult: async (e, ctx) => {
      hooks.onStep?.(e);
      if (ctx.instant) return;
      emotion.pop(e.charId, e.fake ? '💥 가짜!' : `🔨 ×${Number(e.mult) || 1} +${won(Number(e.amount) || 0)}`, { dur: 1.6 });
      if (!e.fake && Number(e.mult) >= 1.5) burstAt(e.charId, 'coin', coinCount(e.amount), { up: 5, spread: 1.6, life: 1.2 });
      await ctx.sleep(360);
    },
    seniorItem: async (e, ctx) => {
      hooks.onStep?.(e);
      if (ctx.instant) return;
      const icon = { dodge: '🚗', health: '💪', guard: '🛡️', pension: '♨️', busking: '🎸', royalty: '📖' }[e.use] ?? '👴';
      emotion.pop(e.charId, Number(e.amount) > 0 ? `${icon} +${won(Number(e.amount))}` : `${icon} 👴`, { dur: 1.4 });
      await ctx.sleep(260);
    },
    // ---------- 세계 설정 (🐹 치이카와 모드) ----------
    huntResult: async (e, ctx) => {
      hooks.onStep?.(e);
      if (ctx.instant) return;
      const amt = Number(e.amount) || 0;
      emotion.pop(e.charId, e.success ? `⚔️${amt > 0 ? ` +${won(amt)}` : ''}` : Number(e.injured) > 0 ? '💥🤕' : '💥', { dur: 1.7 });
      burstAt(e.charId, e.success ? 'coin' : 'puff', e.success ? coinCount(amt) : 14, { up: 4, spread: 1.6, life: 1.1 });
      await ctx.sleep(420);
    },
    weedResult: async (e, ctx) => {
      hooks.onStep?.(e);
      if (ctx.instant) return;
      const exam = e.action === 'exam';
      emotion.pop(e.charId, exam ? (e.success ? `📝 ${e.grade ?? ''} 합격!` : '📝 불합격…') : `🌿${Number(e.amount) > 0 ? ` +${won(Number(e.amount))}` : ''}`, { dur: 1.6 });
      if (exam && e.success) cheer(e.charId, Number(e.level) >= 5 ? 50 : 24, { swing: Number(e.level) >= 5 });
      else if (!exam) burstAt(e.charId, 'leaf', 14, { up: 3.4, spread: 1.5 });
      await ctx.sleep(exam ? 420 : 250);
    },
    treasureFound: async (e, ctx) => {
      hooks.onStep?.(e);
      if (ctx.instant) return;
      emotion.pop(e.charId, '💎', { dur: 1.8 });
      burstAt(e.charId, 'spark', 26, { up: 3.6, spread: 1.7, life: 1.2 });
      accent('orbit', { sec: 1.5, amp: 0.35 });
      await ctx.sleep(420);
    },
    proposed: async (e, ctx) => {
      hooks.onStep?.(e);
      if (ctx.instant) return;
      emotion.pop(e.charId, e.success ? '💍' : '💔', { dur: 1.7 });
      if (e.success) burstAt(e.charId, 'heart', 18, { up: 2.6, spread: 1.6, life: 1.5 });
      else moodOf(e.charId, 'cry') || particles.rain(() => overHead(e.charId), { sec: 1.3, drops: particleCount(preset.name, 10) });
      await ctx.sleep(420);
    },
    childGrew: async (e, ctx) => {
      hooks.onStep?.(e);
      if (ctx.instant) return;
      emotion.pop(e.charId, CHILD_GROW_POP[e.kind] ?? '🧒', { dur: 1.5 });
      await ctx.sleep(300);
    },
    schoolMeet: async (e, ctx) => {
      hooks.onStep?.(e);
      banner('🏫 고교 첫 만남!', 1800);
      if (ctx.instant) return;
      for (const pr of e.pairs ?? []) emotion.pop(pr.charId, '💘', { dur: 1.6 });
      await ctx.sleep(500);
    },
    houseValueChanged: async (e, ctx) => {
      hooks.onStep?.(e);
      const m = Number(e.mult) || 1;
      banner(`${m >= 1 ? '📈' : '📉'} 부동산 시세 ${m >= 1 ? '+' : ''}${Math.round((m - 1) * 100)}%`, 2200);
      if (!ctx.instant) await ctx.sleep(600);
    },
    ...Object.fromEntries(
      Object.entries(STAGE6_POP).map(([type, glyph]) => [
        type,
        async (e, ctx) => {
          hooks.onStep?.(e);
          if (ctx.instant) return;
          emotion.pop(e.charId, glyph, { dur: 1.6 });
          if (type === 'rankUp' || type === 'hiddenJobUnlocked' || type === 'educationChanged') cheer(e.charId, 40);
          await ctx.sleep(450);
        },
      ]),
    ),
  };

  // 원작 비교 추가분 (shared/contentNotes.js): a glyph over every piece it concerns; amounts pop with their own moneyChanged
  for (const type of CONTENT_STEPS) {
    handlers[type] ??= async (e, ctx) => {
      hooks.onStep?.(e);
      const pops = ctx.instant ? [] : contentPops(e);
      for (const p of pops) {
        emotion.pop(p.charId, p.glyph, { dur: 1.5 });
        if (p.good) burstAt(p.charId, 'spark', 10, { up: 3, spread: 1.2, life: 0.9 });
      }
      if (pops.length) await ctx.sleep(280);
    };
  }

  const animator = createAnimator({
    handlers,
    isHidden: () => typeof document !== 'undefined' && document.hidden,
    tempo: (step) => hooks.tempo?.(step) ?? 1, // the HUD decides: my own turns in full, others' backlog shortened
    onError: (err) => hooks.onError?.(err),
  });
  animator.onIdle(() => {
    S.animSubtitle = '';
    // a backlog was rushed over: what it came to, one amount per character
    if (!document.hidden) for (const [id, sum] of S.net) if (sum) money(id, sum);
    S.net.clear();
    applyCurrent();
    applyOutfits();
  });
  const colorOf = (c, order) => (c.color?.main ? c.color : typeof c.color === 'string' ? { ...playerColor(order), main: c.color, dark: mixHex(c.color, '#1b1024', 0.42) } : playerColor(order));
  /** Car, passengers and driver of a character with the look that may be shown now. */
  function dress(P, c) {
    P.pawn.update({ ...c, avatar: P.avatar }, colorOf(c, P.order));
    syncPins();
  }
  const syncPins = () => (syncCast(), pins.set(S.chars.map((c, i) => ({ id: c.id, look: c.chosenAvatar ?? S.pawns.get(c.id)?.avatar ?? c.avatar, name: tagName(c), color: colorOf(c, i), isMe: !!c.isMe }))));
  /** Costumes held back during the animation (Stage 6 growth outfits) → put on with a sparkle. */
  function applyOutfits() {
    if (S.disposed) return;
    for (const c of S.chars ?? []) {
      const P = S.pawns.get(c.id);
      if (!P?.pendingAvatar) continue;
      P.pendingAvatar = false;
      P.avatar = c.avatar;
      P.avatarKey = JSON.stringify(c.avatar);
      dress(P, c);
      if (preset.particles > 0 && !document.hidden) emotion.pop(c.id, '✨', { dur: 1.1 });
    }
  }

  // ---------- render loop ----------
  let raf = 0;
  let last = performance.now();
  let lastRender = 0;
  let cssW = 0;
  let cssH = 0;
  const fpsProbes = [];
  let governor = createGovernor(preset); // lowers the drawing resolution step by step while the frames are slow
  const bufSize = new THREE.Vector2();

  function resize() {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h) return;
    sizeDue = false;
    cssW = w;
    cssH = h;
    // pick the default view for the orientation (path runs up the screen on portrait phones); the whole-map fit
    // follows the new aspect by itself (camfit key)
    const portrait = isPortrait(w, h);
    if (portrait !== rig.portrait && !rig.userRotate) {
      rig.portrait = portrait;
      const d = defaultOrbit();
      orbit.azimuth = d.azimuth;
      orbit.polar = d.polar;
      if (!rig.userZoom) orbit.radius = d.radius;
    }
    const size = renderSize(preset, w, h, { dpr: window.devicePixelRatio || 1, scale: governor.scale });
    renderer.setSize(size.width, size.height, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  let sizeDue = false; // a new size clears the canvas → it is set right before the next frame is drawn, never after one (an empty frame)
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => (sizeDue = true)) : null;
  ro?.observe(canvas);

  /** The three lane names keep a readable size on the screen in every view (never a wall of letters in front of the road). */
  /** Height of a route sign on the screen (px) at a depth. */
  const signPx = (sp, depth) => {
    const perPx = (2 * depth * Math.tan((camera.fov * Math.PI) / 360)) / (cssH || 1); // world units per px
    const side = Math.min(cssH, cssW * 1.4);
    return { perPx, px: clamp(sp.userData.baseHeight / perPx, clamp(side * 0.034, 23, 40), clamp(side * 0.052, 24, 52)) * (sp.userData.pulse ?? 1) };
  };
  function sizeLabels(dt) {
    placeLabels();
    for (const sp of Object.values(S.labels.routes[S.eraIndex] ?? {})) {
      const to = sp.userData.to;
      if (to) sp.position.lerp(to, sp.userData.fresh ? 1 : 1 - Math.exp(-dt * 6));
      sp.userData.fresh = false;
      const depth = Math.max(1, tmpLabel.copy(sp.position).applyMatrix4(camera.matrixWorldInverse).z * -1);
      const q = signPx(sp, depth);
      const [perPx, px] = [q.perPx, q.px * (sp.userData.size ?? 1)];
      sp.scale.set(px * perPx * sp.userData.aspect, px * perPx, 1);
      // half under a strip that comes and goes (steps left, event, notice) it steps back
      // (also under a panel or cut by the edge of the picture while the camera is still on its way; at 「인생 갈림길」 the panels are away)
      const b = sp.visible ? boxOnScreen(sp.position.x, sp.position.y, sp.position.z, sp.scale.x, sp.scale.y) : null;
      const box = b && { x: b.x0, y: b.y0, w: b.x1 - b.x0, h: b.y1 - b.y0 };
      const cut = b && (b.x0 < -box.w * 0.06 || b.x1 > cssW + box.w * 0.06);
      sp.material.opacity = b && (cut || [...rig.over, ...(rig.hold?.kind === 'fork' ? [] : rig.avoid)].some((o) => overlapShare(box, o) > 0.02)) ? 0 : 1;
    }
  }
  const SIGN_Y = 0.9;
  /** Every route sign stands on free ground beside its lane, off the tiles, the pins, the booth and the HUD (labelSpots.js), for the view the
   *  camera settles in. In the close view a sign without such a place stays away. */
  function placeLabels() {
    const signs = Object.entries(S.labels.routes[S.eraIndex] ?? {});
    if (!signs.length || !S.layout) return;
    const H = rig.hold?.view && rig.hold.kind !== 'flyover' ? rig.hold : null;
    const map = !H && (rig.hold || preset.fixedCamera || rig.view === 'overview');
    const P = S.pawns.get(rig.follow);
    const tile = P && S.layout.tiles[P.goalTile ?? P.tileId];
    if (!H && !map && !tile) return;
    const pawns = [...S.pawns.values()].map((q) => q.goalTile ?? q.tileId).join();
    const a = viewAngles();
    const where = H ? `h${H.view.radius.toFixed(1)},${H.view.target.x.toFixed(1)},${H.view.target.z.toFixed(1)}` : map ? `m${quantizeAngle(a.azimuth, 0.1)}` : `f${tile.id}|${stage.mode}`;
    const key = `${S.layoutSeq}|${where}|${cssW}x${cssH}|${rig.avoidKey}|${rig.cover.top},${rig.cover.bottom},${rig.cover.left}|${H?.inset ? `${H.inset.top},${H.inset.bottom}` : ''}|${pawns}|${signs.map(([, sp]) => (sp.userData.pulse ?? 1).toFixed(1)).join()}|${mascotState.spot ? `${mascotState.spot.x.toFixed(1)},${mascotState.spot.z.toFixed(1)}` : ''}`;
    if (key === S.signKey) return;
    const fresh = S.signSeq !== S.layoutSeq;
    S.signKey = key;
    S.signSeq = S.layoutSeq;
    let V;
    if (H || map) {
      const v = H ? H.view : overviewFor(a.azimuth, a.polar);
      if (!v) return;
      V = settled({ target: v.target, radius: v.radius, azimuth: a.azimuth, polar: a.polar });
      if (map) {
        const r = rouletteRegion('mini', cssW, cssH, { beside: dialBeside(cssW, cssH) });
        V.boxes.push({ x: r.x, y: r.y, w: r.size, h: r.size });
      }
    } else V = settledFollow(tile, leanAt(tile.id, P) && leanYaw(rig.side.heading, rig.side.look, rig.side));
    const polys = tilePolys(V);
    const boxes = [...V.boxes, ...pieceBoxes(V)];
    if (mascotState.on && mascotState.spot) {
      const m = mascotState.spot;
      const q = V.at({ x: m.x, y: 0.85 + (BOOTH_SIZE.h / 2) * m.scale, z: m.z });
      const k = cssH / (2 * Math.tan((camera.fov * Math.PI) / 360) * Math.max(1, q.depth));
      boxes.push({ x: q.x - (BOOTH_SIZE.w * m.scale * k) / 2, y: q.y - (BOOTH_SIZE.h * m.scale * k) / 2, w: BOOTH_SIZE.w * m.scale * k, h: BOOTH_SIZE.h * m.scale * k });
    }
    for (const [i, b] of boxes.entries()) boxes[i] = { x: b.x - 7, y: b.y - 7, w: b.w + 14, h: b.h + 14 }; // (a sign never sticks to a panel or a pin)
    const list = signs.map(([id, sp]) => {
      const lane = S.layout.era.routes[id].tileIds.map((t) => S.layout.tiles[t]).filter(Boolean);
      const [xs, zs] = [lane.map((t) => t.x), lane.map((t) => t.z)];
      const spots = [];
      for (let x = Math.min(...xs) - 5; x <= Math.max(...xs) + 5; x += 1.2)
        for (let z = Math.min(...zs) - 5; z <= Math.max(...zs) + 5; z += 1.2) {
          const q = V.at({ x, y: SIGN_Y, z });
          if (q.depth > 1) spots.push({ x: q.x, y: q.y, depth: q.depth, ref: [x, z] });
        }
      const at = lane.map((t) => V.at({ x: t.x, y: 0.3, z: t.z }));
      const seen = at.filter((q) => q.depth > 1 && q.x > 0 && q.x < cssW && q.y > rig.cover.top * cssH && q.y < cssH * (1 - rig.cover.bottom));
      const depth = (seen.length ? seen : at).reduce((n, q) => n + q.depth, 0) / Math.max(1, (seen.length ? seen : at).length);
      const { px } = signPx(sp, Math.max(1, depth));
      return { id, w: px * sp.userData.aspect, h: px, lane: seen, spots: seen.length ? spots : [] };
    });
    // (인생 갈림길: the page's cards lie below, the usual HUD is away; a sign without a free place stays away: the cards name the lanes)
    const page = H?.kind === 'fork' ? H.inset ?? {} : null;
    if (page) boxes.splice(0, V.boxes.length, { x: 0, y: 0, w: cssW, h: cssH * (page.top ?? 0) });
    const out = placeSigns(list, { polys, boxes, width: cssW, height: cssH * (1 - (page ? page.bottom ?? 0 : rig.cover.bottom)), sizes: page ? [1, 0.75, 0.55] : undefined });
    for (const [id, sp] of signs) {
      const o = out[id];
      const show = !!o && !o.hits && (!!H || map || (cssW >= 700 && o.near < 40));
      if (o) sp.userData.size = o.size;
      sp.userData.fresh = fresh || (show && !sp.visible);
      sp.visible = show;
      if (o) (sp.userData.to ??= new THREE.Vector3()).set(o.ref[0], SIGN_Y, o.ref[1]);
    }
  }
  const tmpLabel = new THREE.Vector3();

  /** Pieces that stand in front of the acting one on the screen, or under the HUD, turn see-through and smaller (and lose their pin). */
  function ghostPieces(dt) {
    const me = S.pawns.get(S.shownCurrent);
    const f = cssH / (2 * Math.tan((camera.fov * Math.PI) / 360));
    const boxOf = (P) => {
      const g = P.pawn.group;
      const q = tmpLabel.copy(g.position).setY(g.position.y + P.pawn.height * 0.5 * (P.scale ?? 1)).applyMatrix4(camera.matrixWorldInverse);
      const depth = Math.max(0.5, -q.z);
      q.applyMatrix4(camera.projectionMatrix);
      const k = ((P.scale ?? 1) * f) / depth;
      const [w, h] = [1.25 * k, P.pawn.height * k];
      return { x: ((q.x + 1) / 2) * cssW - w / 2, y: ((1 - q.y) / 2) * cssH - h / 2, w, h, depth };
    };
    const mine = me && boxOf(me);
    for (const P of S.pawns.values()) {
      const b = mine && P !== me && !P.moving ? boxOf(P) : null;
      const over = b && b.depth < mine.depth - 0.25 ? overlapShare(mine, b) : 0;
      const under = b && rig.view === 'follow' && !preset.fixedCamera ? Math.max(0, ...rig.avoid.map((h) => overlapShare({ ...b, h: b.h * 0.6 }, h))) : 0; // its head lies under a panel or the turn counter
      const to = over > (P.ghost > 0.5 ? 0.06 : 0.12) || under > (P.ghost > 0.5 ? 0.18 : 0.3) ? 1 : 0; // (a little sticky)
      P.ghost = (P.ghost ?? 0) + (to - (P.ghost ?? 0)) * (1 - Math.exp(-dt * 8));
      if (P.ghost < 0.01) P.ghost = 0;
      P.pawn.wear(P.ghost > 0.4 ? ghostMat : undefined);
    }
  }

  /** The box of something round in the world on the canvas (px), or null behind the camera. */
  function boxOnScreen(x, y, z, w, h) {
    const q = tmpLabel.set(x, y, z).applyMatrix4(camera.matrixWorldInverse);
    if (q.z > -0.5) return null;
    const k = cssH / (2 * Math.tan((camera.fov * Math.PI) / 360)) / -q.z;
    q.applyMatrix4(camera.projectionMatrix);
    const [cx, cy] = [((q.x + 1) / 2) * cssW, ((1 - q.y) / 2) * cssH];
    return { x0: cx - (w * k) / 2, x1: cx + (w * k) / 2, y0: cy - (h * k) / 2, y1: cy + (h * k) / 2 };
  }
  /** The route signs in sight ({x, y} = middle, canvas px). */
  function signBoxes() {
    return Object.values(S.labels.routes[S.eraIndex] ?? {}).filter((sp) => sp.visible && sp.material.opacity).flatMap((sp) => {
      const b = boxOnScreen(sp.position.x, sp.position.y, sp.position.z, sp.scale.x, sp.scale.y);
      return b ? [{ x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2, w: b.x1 - b.x0, h: b.y1 - b.y0 }] : [];
    });
  }
  /** The heads of the standing figures (`mid`, `tall` = middle and height, shares of the figure): [{id, x0, x1, y0, y1}] (canvas px). */
  function figureBoxes(mid = 0.66, tall = 0.62) {
    const out = [];
    for (const [id, P] of S.pawns) {
      if (!P.pawn.group.visible || P.moving || P.ghost > 0.25) continue;
      const [g, h, s] = [P.pawn.group.position, P.pawn.height, P.scale ?? 1];
      const b = boxOnScreen(g.x, g.y + h * s * mid, g.z, 0.95 * s, h * s * tall);
      if (b) out.push({ id, ...b });
    }
    return out;
  }
  /** What the pins leave in sight (canvas px, pinPack.js `soft`): the heads of the figures, the step numbers of the coming roll, the route signs, the booth. */
  function softBoxes() {
    const out = figureBoxes().map((b) => ({ ...b, cost: 3.4 }));
    if (S.mine && stage.mode === 'idle')
      for (const b of glow.badges) {
        const q = boxOnScreen(b.x, b.y, b.z, b.r * 1.7, b.r * 1.3);
        if (q) out.push({ ...q, cost: 1.6 });
      }
    for (const b of signBoxes()) out.push({ cost: 3, x0: b.x - b.w / 2 - 6, x1: b.x + b.w / 2 + 6, y0: b.y - b.h / 2 - 4, y1: b.y + b.h / 2 + 4 });
    for (const b of boothNow()) out.push({ cost: 6, x0: b.x - b.w / 2, x1: b.x + b.w / 2, y0: b.y - b.h / 2, y1: b.y + b.h / 2 });
    return out;
  }

  function frame(now) {
    raf = requestAnimationFrame(frame);
    if (!canvas.isConnected || canvas.clientWidth === 0) return;
    if (now - lastRender < 1000 / preset.maxFps - 2) return;
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    lastRender = now;
    if (sizeDue || canvas.clientWidth !== cssW || canvas.clientHeight !== cssH) resize();

    tweens.update(dt);
    stage.update(dt, cssW, cssH);
    if (S.covered || hooks.covered?.()) {
      // nobody sees the canvas: time goes on (tweens, wheel), nothing is placed or drawn; the frame rate isn't judged meanwhile
      if (S.warmQueue.length && !animator.busy()) warmUp(S.warmQueue.shift());
      for (const p of fpsProbes) p.t0 += dt * 1000;
      S.fpsWindow = { t: now, n: 0 };
      return;
    }
    particles.update(dt);
    glow.update(dt);
    fork?.update(dt);
    const t = now / 1000;
    updateMascots(dt, t);
    for (const [id, P] of S.pawns) {
      const grp = P.pawn.group;
      if (!P.moving) {
        grp.position.lerp(P.target, 1 - Math.exp(-dt * 10));
        // CH-1: settle wobble after a move > the current pawn's squashy bounce > gentle breathing for everyone
        const settle = P.settleAt != null ? (t - P.settleAt) / SETTLE_SEC : 2;
        const calm = preset.name === 'tv' || S.reduced;
        const pose = settle < 1 && !calm ? landPose(settle) : id === S.shownCurrent && !S.reduced && !animator.busy() ? bobPose(t) : calm ? REST_POSE : breathePose(t, P.order * 1.7);
        const bs = P.pawn.baseScale;
        const h = P.pawn.holder;
        h.position.y = lerp(h.position.y, pose.y, 0.3);
        h.scale.set(lerp(h.scale.x, bs * pose.sxz, 0.35), lerp(h.scale.y, bs * pose.sy, 0.35), lerp(h.scale.z, bs * pose.sxz, 0.35));
        grp.rotation.y = dampAngle(grp.rotation.y, P.yaw ?? 0, dt, { rate: 10, maxTurn: 9 });
        grp.scale.setScalar(lerp(grp.scale.x, (P.scale ?? 1) * (1 - GHOST.shrink * (P.ghost ?? 0)), 1 - Math.exp(-dt * 9)));
        // the fallback pawn turns round to the camera while it waits for the roulette, on the road it looks ahead
        const back = id === S.shownCurrent && stage.mode !== 'hidden' && !calm ? 1 : 0;
        P.pawn.driver.rotation.y = lerp(P.pawn.driver.rotation.y, back * 2.5, 1 - Math.exp(-dt * 6));
      } else P.pawn.driver.rotation.y = lerp(P.pawn.driver.rotation.y, 0, 1 - Math.exp(-dt * 12));
    }
    syncFork(S.pawns.get(S.shownCurrent));
    updateLegend();
    updateCamera(dt);
    camera.updateMatrixWorld();
    ghostPieces(dt);
    const figures = [...S.pawns.values()].flatMap((P) => (P.pawn.group.visible ? P.pawn.figures(camera, P.mood?.until > now ? P.mood.kind : 'neutral', 1 - (1 - GHOST.alpha) * P.ghost) : []));
    standees.update(dt, camera, mascots.group.visible ? [...figures, ...mascots.figures(camera)] : figures);
    sizeLabels(dt);
    world.update(dt, t, camera);
    const shade = [];
    const tags = [];
    const onTile = new Map();
    for (const P of S.pawns.values()) if (!P.moving) onTile.set(P.tileId, (onTile.get(P.tileId) ?? 0) + 1);
    const zone = !!rig.hold?.view; // a look over the lanes: a map without the usual HUD
    const near = !preset.fixedCamera && rig.view === 'follow' && !zone; // close up a crowd is readable by its figures: only the acting one keeps its pin
    for (const [id, P] of S.pawns) {
      const g = P.pawn.group;
      shade.push({ x: g.position.x, y: g.position.y + 0.015, z: g.position.z, yaw: g.rotation.y, scale: g.scale.x * PIECE_SCALE, lift: P.pawn.holder.position.y });
      tags.push({ id, x: g.position.x, y: g.position.y + pinAt(P), z: g.position.z, current: id === S.shownCurrent, moving: P.moving, mood: P.mood?.until > now ? P.mood.kind : null, hidden: near && !P.moving && id !== S.shownCurrent && (onTile.get(P.tileId) > 2 || P.ghost > 0.25) });
    }
    shadows.update(shade);
    const hudBoxes = () => {
      if (zone) return [];
      return [...rig.avoid, ...rig.over, ...wheelNow()];
    };
    pins.update(dt, { camera, width: cssW, height: cssH, items: tags, reduced: S.reduced || preset.name === 'tv', boost: pinBoost(), top: rig.cover.top * cssH, solid: hudBoxes(), soft: zone ? [] : softBoxes(), dodge: !near });
    emotion.update(dt, { k: clamp(cssH / 720, 0.7, 1.5) });

    // a prebuilt era waiting for its upload: drawn once into a 1×1 scissor before this frame's clear (idle frames only)
    if (S.warmQueue.length && !animator.busy()) warmUp(S.warmQueue.shift());
    const size = renderer.getSize(bufSize);
    renderer.info.reset();
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, size.x, size.y);
    renderer.clear();
    const tr0 = S.measureRender ? performance.now() : 0;
    renderer.render(scene, camera);
    if (S.measureRender) {
      // first frame of a newly shown era (buffer / texture uploads unless it was warmed up)
      S.measureRender = false;
      if (S.lastBuild) S.lastBuild.firstRenderMs = performance.now() - tr0;
    }
    stage.render(renderer, size.y, size.x / cssW);
    S.stats = { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, points: renderer.info.render.points };
    S.frames++;
    for (const p of [...fpsProbes]) {
      p.n++;
      if (now - p.t0 >= p.ms) {
        fpsProbes.splice(fpsProbes.indexOf(p), 1);
        p.resolve((p.n * 1000) / (now - p.t0));
      }
    }
    S.fpsWindow.n++;
    if (now - S.fpsWindow.t >= 1000) {
      S.fps = (S.fpsWindow.n * 1000) / (now - S.fpsWindow.t);
      S.fpsWindow = { t: now, n: 0 };
      if (governor.sample(S.fps, { busy: document.hidden })) sizeDue = true;
    }
  }
  resize();
  raf = requestAnimationFrame(frame);

  loadPawnTemplate().then((t) => {
    if (!t || S.disposed) return;
    S.template = t;
    for (const P of S.pawns.values()) P.pawn.useTemplate(t);
  });

  // ---------- public API ----------
  const api = {
    renderer,
    scene,
    camera,
    animator,
    get layout() {
      return S.layout;
    },
    get quality() {
      return preset.name;
    },

    /**
     * Build the scene for a board: only the loop of era `eraIndex` (the room's shared era). A new board rebuilds at
     * once; a new era of the same board waits for its `eraTransition` animation (else it switches once idle).
     * @param {object} board  room.board
     * @param {string|{key?: string, eraIndex?: number, world?: string}} opts  (a string = the old `key` argument;
     *   `world` = the room's world → tile icon variants, default the meta's)
     */
    setBoard(board, opts = {}) {
      const o = typeof opts === 'string' ? { key: opts } : opts ?? {};
      const k = o.key ?? JSON.stringify(board.eras.map((e) => [e.id, e.tiles.map((t) => t.type), Object.values(e.routes ?? {}).map((r) => r.tiles.map((t) => t.type))]));
      const era = Number.isInteger(o.eraIndex) ? o.eraIndex : 0;
      const roomWorld = typeof o.world === 'string' && o.world ? o.world : S.world;
      if (k !== S.boardKey || roomWorld !== S.world) {
        clearEras();
        S.boardKey = k;
        S.world = roomWorld;
        S.board = board;
        world.setBoard(board, roomWorld);
        animator.clear();
        tweens.finishAll();
        buildEra(era);
        return;
      }
      S.board = board;
      if (era !== S.eraIndex) {
        S.wantEra = era;
        if (!animator.busy()) scheduleSync();
      } else S.wantEra = null;
    },
    /** Index of the era whose loop is shown. */
    get eraIndex() {
      return S.eraIndex;
    },

    /** Sync pawns with room.characters (positions glide unless an animation is pending). */
    setCharacters(chars) {
      if (!S.layout) return;
      S.chars = chars;
      const seen = new Set();
      chars.forEach((c, order) => {
        seen.add(c.id);
        let P = S.pawns.get(c.id);
        if (!P) {
          const pawn = createPiece({ id: c.id, char: c, meta, color: colorOf(c, order), material: vcMat }); // CH-1: roster / props from /api/meta
          if (S.template) pawn.useTemplate(S.template);
          scene.add(pawn.group);
          P = { pawn, tileId: startTileId(), moving: false, order, target: new THREE.Vector3(), yaw: 0, scale: 1, isMe: !!c.isMe, avatar: c.avatar, avatarKey: JSON.stringify(c.avatar) };
          S.pawns.set(c.id, P);
          placeAt(P, tileIdForPosition(S.board, c.position), true);
        } else {
          // Stage 6 growth outfits: a new costume (era / job) waits until the board has played the events
          // (state arrives before its events → wait out the sync grace, then for the animator to go idle)
          const next = JSON.stringify(c.avatar);
          P.order = order;
          P.pawn.update({ ...c, avatar: P.avatar }, colorOf(c, order));
          if (P.avatarKey !== next) {
            P.pendingAvatar = true;
            clearTimeout(S.outfitTimer);
            S.outfitTimer = setTimeout(() => !animator.busy() && applyOutfits(), 420);
          }
          P.isMe = !!c.isMe;
        }
      });
      for (const [id, P] of S.pawns) {
        if (seen.has(id)) continue;
        P.pawn.dispose();
        S.pawns.delete(id);
      }
      syncPins();
      arrange();
      scheduleSync();
    },

    /** 실력 룰렛: what my aim panel points at (rouletteStage.setAim), null = closed. */
    setAim: (aim) => stage.setAim(aim),
    /**
     * Current character from the room state. Applied right away when idle (after a short grace so the
     * matching SSE `events` can arrive first), otherwise once the animation queue drains.
     */
    setCurrent(charId, { mine = false, subtitle = '', rouletteIdle = false, rouletteTappable = false, limit = null, spectating = false } = {}) {
      S.current = charId;
      S.limit = limit ?? null; // roulette cards (shared/cards.js rollConstraint): {min, max, exact, rush}
      S.spectating = !!spectating;
      S.mine = !!mine;
      S.subtitle = subtitle;
      S.rouletteIdleWanted = !!rouletteIdle;
      S.rouletteIdleTappable = !!rouletteTappable;
      if (!animator.busy()) {
        renderSubtitle();
        if (!S.shownCurrent) applyCurrent();
        else scheduleSync();
      }
    },

    /** The waiting wheel slides out while a tray or a side sheet needs its place. */
    setWheelAway(away) {
      if (!!S.wheelAway === !!away) return;
      S.wheelAway = !!away;
      if (!animator.busy()) syncRoulette();
    },

    focus(charId) {
      rig.userPan = rig.userRotate = false;
      orbit.panX = orbit.panZ = 0;
      followChar(charId);
    },

    /** Whole-map view of the shown era (loop maps: other eras aren't built) = setView('overview'). */
    focusEra(eraIndex = S.eraIndex) {
      if (eraIndex !== S.eraIndex || !S.layout) return;
      setView('overview');
    },

    showFork,

    /** Default orbit angle / zoom, back to following the current pawn. */
    resetCamera() {
      setView('follow');
      syncRoulette();
      followChar(S.shownCurrent ?? S.current);
    },

    /**
     * Camera view: 'follow' (close orbit on the current pawn) | 'overview' (the whole shown era fitted to the canvas).
     * The overview stays until switched back (turns / hops don't leave it); TV quality always shows the overview.
     */
    setView(mode) {
      setView(mode);
      syncRoulette();
    },
    get view() {
      return preset.fixedCamera ? 'overview' : rig.view;
    },
    /**
     * Parts of the canvas hidden under page overlays (fractions: the sticky spin dock / reaction bar below, the top bar
     * above) — the whole-map view keeps the loop in the visible part.
     */
    setViewInsets({ top = 0, bottom = 0, left = 0, right = 0, avoid = [], topPx = 0 } = {}) {
      const f = (v) => clamp(Math.round((Number(v) || 0) * 100) / 100, 0, 0.6);
      // (upright phones: to the pixel — the pin's name stands right under the badges)
      const h = canvas.clientHeight || cssH || 1;
      rig.hudCover = { top: f(topPx && h > canvas.clientWidth ? (topPx + 4) / h : top), bottom: f(bottom), left: f(left), right: f(right) };
      rig.hud = (Array.isArray(avoid) ? avoid : []).filter((b) => b && Number.isFinite(b.x) && Number.isFinite(b.y) && b.w > 0 && b.h > 0).map((b) => ({ x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.w), h: Math.round(b.h) }));
      joinAvoid();
      stage.setBeside(dialBeside(canvas.clientWidth, canvas.clientHeight));
    },
    /** Boxes [{x, y, w, h}] (canvas px) of strips lying over the board for a moment. */
    setOverlays(boxes) {
      rig.over = Array.isArray(boxes) ? boxes : [];
    },
    /** The heads of the standing figures on the canvas (px): what a strip of the HUD should not lie on. */
    figures: () => figureBoxes(),
    /** The route signs in sight (px, top left corner). */
    signs: () => signBoxes().map((b) => ({ x: b.x - b.w / 2, y: b.y - b.h / 2, w: b.w, h: b.h })),
    /** Every whole piece with its car, the pins and the booth on the canvas (px): no stamp or note may lie on them. */
    crowd: () => [...figureBoxes(0.42, 1.25).map((b) => ({ x: b.x0, y: b.y0, w: b.x1 - b.x0, h: b.y1 - b.y0 })), ...[...pins.boxes(), ...(mascots.group.visible ? boothNow() : [])].map((b) => ({ x: b.x - b.w / 2, y: b.y - b.h / 2, w: b.w, h: b.h }))],
    /** Whole-map fit for the current canvas + orbit angle: {target, radius, extent, axis} (debug / tests). */
    overview() {
      const a = viewAngles();
      return overviewFor(a.azimuth, a.polar);
    },

    /**
     * Build era `i`'s static board in idle time (game2d: the next era during the era's last rounds) so its
     * eraTransition is a swap. No-op when it is shown, built or building.
     */
    prepareEra(i) {
      if (!S.board || i === S.eraIndex) return false;
      return !!prepare(i);
    },

    /** Queue engine events for animation; resolves when the queue drains. */
    playEvents(events) {
      return animator.push(events);
    },
    onIdle: (cb) => animator.onIdle(cb),
    /** Board banner (era / route / news flash). */
    showBanner: (text, ms) => banner(String(text ?? ''), ms),
    isBusy: () => animator.busy(),
    whenIdle: () => animator.whenIdle(),

    /** A stamp beside the pins of its sender (SSE reactions). @returns {boolean} one of them is in sight */
    reaction(charIds, emoji) {
      const blocks = [...rig.avoid, ...rig.over, ...wheelNow()];
      const inSight = charIds.filter((id) => {
        const h = pawnAnchor(id)?.head;
        return h && h.x > 0 && h.x < cssW && h.y > h.r && h.y < cssH && !blocks.some((b) => h.x > b.x && h.x < b.x + b.w && h.y > b.y && h.y < b.y + b.h);
      });
      for (const id of inSight) emotion.pop(id, emoji, { dur: 2.2 });
      mascots.look(2400); // the MCs look at the camera
      return inSight.length > 0;
    },

    /** Stage 5.6: show/hide the MC dog mascots (room config mcFrequency !== 'off'). */
    setMascots(on) {
      mascotState.on = !!on;
      if (!on) mascots.setVisible(false);
    },
    /** The dogs speak on the page (MC corner): meanwhile their booth is empty, so it is away. */
    setMascotsAway(away) {
      mascotState.away = !!away;
    },
    /** MC mascots react to a big event: 'hop' | 'spin'. */
    mascotReact(kind = 'hop') {
      if (mascotState.on) mascots.react(kind);
    },
    get mascots() {
      return mascots;
    },

    resize,
    setQuality(q) {
      const next = QUALITY_PRESETS[q];
      if (!next || next.name === preset.name) return;
      preset = next;
      controls.enabled = preset.controls;
      governor = createGovernor(preset);
      renderer.shadowMap.enabled = !!preset.shadows;
      world.setQuality(preset.name);
      resize();
      if (S.board) {
        const shown = new Map([...S.pawns].map(([id, P]) => [id, P.tileId]));
        const want = S.wantEra;
        clearEras(); // prop density differs per preset
        buildEra(S.eraIndex);
        S.wantEra = want;
        S.pawns.forEach((P, id) => {
          // other level of detail: new geometry
          const c = S.chars.find((x) => x.id === id) ?? { avatar: P.avatar };
          P.pawn.dispose();
          P.pawn = createPiece({ id, char: { ...c, avatar: P.avatar }, meta, color: colorOf(c, P.order), material: vcMat });
          if (S.template) P.pawn.useTemplate(S.template);
          scene.add(P.pawn.group);
          placeAt(P, shown.get(id), true);
        });
        syncRoulette();
      }
    },

    /** renderer.info of the last frame + fps. */
    stats() {
      return { ...S.stats, fps: Math.round(S.fps * 10) / 10, quality: preset.name, popups: emotion.count, bursts: particles.count, busy: animator.busy(),
        mascots: { visible: mascots.group.visible, triangles: mascots.triangles, x: mascots.group.position.x, z: mascots.group.position.z },
        buffer: { width: canvas.width, height: canvas.height }, css: { width: canvas.clientWidth, height: canvas.clientHeight }, geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures, frames: S.frames, pops: emotion.count, build: S.lastBuild ?? null, scale: governor.scale, town: { ready: world.ready, late: !!S.shown?.lateTown, items: S.shown?.townItems ?? 0, step: Math.round(stepStats([...(S.shown?.job?.times ?? []), ...(S.shown?.lateJob?.times ?? [])]).max * 10) / 10 },
        pieces: [...S.pawns.values()].reduce((n, P) => n + P.pawn.triangles, 0), roulette: { mode: stage.mode, box: stage.box() }, reach: glow.reach, lens: { ...rig.lens }, azimuth: orbit.azimuth, polar: orbit.polar,
        view: rig.view, shot: rig.hold?.kind ?? null, radius: Math.round(orbit.radius * 10) / 10, cover: { ...rig.cover }, eras: [...S.eras.values()].map((E) => ({ index: E.index, built: E.built, late: !!E.lateTown, warm: E.warm, next: E.job?.next ?? 0 })) };
    },

    /** Average fps over the next `ms` milliseconds of rendering. */
    measureFps(ms = 3000) {
      return new Promise((resolve) => fpsProbes.push({ t0: performance.now(), ms, n: 0, resolve }));
    },

    dispose() {
      S.disposed = true;
      cancelAnimationFrame(raf);
      clearTimeout(S.syncTimer);
      clearTimeout(S.outfitTimer);
      clearTimeout(bannerTimer);
      ro?.disconnect();
      controls.dispose();
      animator.clear();
      tweens.finishAll();
      emotion.clear();
      particles.clear();
      for (const P of S.pawns.values()) P.pawn.dispose();
      S.pawns.clear();
      clearEras();
      world.dispose();
      vcMat.dispose();
      ghostMat.dispose();
      stage.dispose();
      pins.dispose();
      standees.dispose();
      shadows.dispose();
      glow.dispose();
      mascots.dispose();
      chip.remove();
      legend.remove();
      renderer.dispose();
      overlay.remove();
    },
  };
  return api;
}
