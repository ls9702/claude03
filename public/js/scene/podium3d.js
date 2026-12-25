// Stage 9 — 3D 시상대 (result screen): a tiny separate Three.js scene. The guests are the delivered 2D pictures as cut-out standees
// (standees.js; the podium places smile and cheer), a character without art = the primitive pawn; squash & stretch celebration hops;
// `defs` = `/api/meta` (the old avatars defs still work).
// 1st / 2nd / 3rd stand on a gold / silver / bronze podium in the middle of a giant roulette lying on the studio floor, a rainbow
// arch of the ten roulette colours behind them, 호야·봄이 at the front; ties share a step, everyone else in a half circle beside it.
// Confetti cannons + a slow camera orbit. Budget: ≤ 34 draw calls (set 1 + rays 1 + standees 1 + tags ≤ 8 + step numbers 3 +
// confetti ≤ 4, + 1 per pawn without art), pixel ratio ≤ 1.5, Hemisphere + 1 Directional, Lambert + vertex colours.
//
//   const pd = createPodium3D(canvas, { defs, entries: [{char, step: 1|2|3|0, crown?}] });
//   pd.celebrate(); pd.setCrown(charId); pd.snapshot() → 2D canvas copy; pd.stats(); pd.dispose();
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildPawnGeometry, pawnHeight } from './pawn.js';
import { pawnLook } from './pawnParts.js';
import { hopPose, breathePose } from './math.js';
import { canvasTexture, makeTextSprite, disposeSprite, outlinedCanvas } from './sprites.js';
import { createMascots } from './mascots.js';
import { artTop, createStandees, hasArt } from './standees.js';
import { COLORS, FONT_DISPLAY, fontsReady, ROULETTE_COLORS } from '../shared/theme.js';
import { createParticles } from './particles.js';
import { podiumSlots } from './podiumLayout.js';

const STEP = {
  1: { h: 1.5, color: '#ffc21a', x: 0 },
  2: { h: 1.05, color: '#c3cfe2', x: -2.3 },
  3: { h: 0.75, color: '#e0915a', x: 2.3 },
};
const PAWN_SCALE = 0.9;
/** Height of a guest's whole picture (feet … ear tips ≈ 0.72 of it). */
const GUEST_H = 2.5;
const guestH = (slot) => GUEST_H * (slot.step ? 1 : 0.84);

function paint(geo, color) {
  let g = geo;
  if (g.index) {
    g = geo.toNonIndexed();
    geo.dispose();
  }
  g.deleteAttribute('uv');
  const c = new THREE.Color(color);
  const n = g.attributes.position.count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}
/** Block with rounded vertical edges and a soft bevel, standing on y0. */
function block(w, h, d, color, x, y0, z, r = 0.22) {
  const s = new THREE.Shape();
  const [a, b] = [w / 2 - 0.05, d / 2 - 0.05];
  s.moveTo(-a + r, -b).lineTo(a - r, -b).quadraticCurveTo(a, -b, a, -b + r).lineTo(a, b - r).quadraticCurveTo(a, b, a - r, b).lineTo(-a + r, b).quadraticCurveTo(-a, b, -a, b - r).lineTo(-a, -b + r).quadraticCurveTo(-a, -b, -a + r, -b);
  const g = new THREE.ExtrudeGeometry(s, { depth: h - 0.1, bevelEnabled: true, bevelSize: 0.05, bevelThickness: 0.05, bevelSegments: 2, curveSegments: 4 });
  return paint(g.rotateX(-Math.PI / 2).translate(x, y0 + 0.05, z), color);
}
/** The studio set: roulette floor, podium, rainbow arch. */
function buildSet() {
  const parts = [paint(new THREE.CylinderGeometry(8.6, 8.8, 0.3, 48).translate(0, -0.17, 0.4), '#ffffff'), paint(new THREE.CircleGeometry(5.7, 40).rotateX(-Math.PI / 2).translate(0, -0.005, 0.4), '#ece8f6')];
  const seg = (Math.PI * 2) / 10;
  for (let i = 0; i < 10; i++) parts.push(paint(new THREE.BoxGeometry(0.16, 0.02, 1).translate(0, 0.006, 4.8).rotateY((i + 0.5) * seg).translate(0, 0, 0.4), '#4a3f5e'));
  ROULETTE_COLORS.forEach((c, i) => {
    parts.push(paint(new THREE.RingGeometry(5.7, 7.9, 6, 1, i * seg, seg).rotateX(-Math.PI / 2).translate(0, 0.0, 0.4), c));
    // arch: half a wheel standing behind the podium
    const a0 = Math.PI - (i + 1) * (Math.PI / 10);
    const s = new THREE.Shape();
    s.absarc(0, 0, 6.3, a0, a0 + Math.PI / 10, false).absarc(0, 0, 4.7, a0 + Math.PI / 10, a0, true);
    parts.push(paint(new THREE.ExtrudeGeometry(s, { depth: 0.4, bevelEnabled: false, curveSegments: 5 }).translate(0, 0.1, -3.6), c));
  });
  const rim = new THREE.Shape();
  rim.absarc(0, 0, 6.52, 0, Math.PI, false).absarc(0, 0, 4.5, Math.PI, 0, true);
  parts.push(paint(new THREE.ExtrudeGeometry(rim, { depth: 0.3, bevelEnabled: false, curveSegments: 28 }).translate(0, 0.02, -3.72), '#ffffff'));
  for (const s of Object.values(STEP)) {
    parts.push(block(2.24, s.h - 0.06, 2.05, s.color, s.x, 0, 0));
    parts.push(block(2.36, 0.16, 2.17, '#ffffff', s.x, s.h - 0.1, 0));
  }
  for (const p of parts) p.deleteAttribute('uv');
  const g = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  return g;
}
/** Sun rays behind the arch. */
function raysTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const ctx = c.getContext('2d');
  ctx.translate(256, 256);
  for (let i = 0; i < 24; i++) {
    ctx.fillStyle = i % 2 ? '#2f8ff0' : '#4aa8ff';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, 380, (i / 24) * Math.PI * 2, ((i + 1.02) / 24) * Math.PI * 2);
    ctx.fill();
  }
  const g = ctx.createRadialGradient(0, 0, 10, 0, 0, 250);
  g.addColorStop(0, 'rgba(255,255,255,0.95)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(-256, -256, 512, 512);
  return canvasTexture(c);
}

/**
 * @param {HTMLCanvasElement} canvas
 * @param {{meta?: object, defs?: object, entries: {char: object, step: number, crown?: boolean}[], reducedMotion?: boolean}} opts
 *   meta = `/api/meta` (roster / props; wins over `defs`); `char.color` (playerColor) paints the name tag; `mascots: false` = no dogs
 */
export function createPodium3D(canvas, { defs: defsOpt = null, meta = null, entries = [], reducedMotion = false, mascots: withDogs = true } = {}) {
  const defs = meta ?? defsOpt;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'default', preserveDrawingBuffer: false });
  renderer.setPixelRatio(1); // the buffer size below carries the ratio
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#2f8ff0');
  scene.add(new THREE.HemisphereLight(0xffffff, 0xd9b8a0, 2.5));
  const sun = new THREE.DirectionalLight(0xfff1d6, 1.5);
  sun.position.set(3, 8, 6);
  scene.add(sun);
  const camera = new THREE.PerspectiveCamera(38, 16 / 9, 0.1, 80);

  const lambert = new THREE.MeshLambertMaterial({ vertexColors: true });
  const setGeo = buildSet();
  scene.add(new THREE.Mesh(setGeo, lambert));
  const rays = new THREE.Mesh(new THREE.CircleGeometry(26, 32), new THREE.MeshBasicMaterial({ map: raysTexture(), toneMapped: false, fog: false }));
  rays.position.set(0, 2.4, -9);
  scene.add(rays);
  const disposables = [lambert, setGeo, rays.geometry, rays.material.map, rays.material];
  // step numbers on the fronts
  Object.entries(STEP).forEach(([place, s]) => {
    const tex = canvasTexture(outlinedCanvas(place, { size: 120, color: '#ffffff', rim: null, strokeWidth: 0.2 }));
    const h = Math.min(0.95, s.h * 0.82);
    const m = new THREE.Mesh(new THREE.PlaneGeometry((h * tex.image.width) / tex.image.height, h), new THREE.MeshBasicMaterial({ map: tex, transparent: true, toneMapped: false }));
    m.position.set(s.x, s.h * 0.47, 1.05);
    scene.add(m);
    disposables.push(m.geometry, m.material, tex);
    fontsReady({ text: '123' }).then((ok) => {
      if (!ok || S.disposed) return;
      const c = outlinedCanvas(place, { size: 120, color: '#ffffff', rim: null, strokeWidth: 0.2 });
      const next = canvasTexture(c);
      disposables.push(next);
      m.material.map = next;
      m.scale.x = c.width / c.height / (tex.image.width / tex.image.height);
    });
  });
  const few = entries.length <= 4; // a small party: the camera comes closer
  const dogs = withDogs ? createMascots(scene, { material: lambert }) : null;
  if (dogs) {
    dogs.setTarget(few ? -2.5 : -3.1, few ? 2.7 : 3.5, 0.3, true);
    dogs.group.scale.setScalar(0.78);
    dogs.setVisible(true);
  }

  // pawns: names on pills in the player's colour
  const tagOf = (e) => makeTextSprite(`${e.crown ? '👑 ' : ''}${e.char?.name ?? ''}`, { height: 0.46, size: 44, font: FONT_DISPLAY, weight: 400, color: '#ffffff', bg: e.char?.color?.main ?? (e.char?.isMe ? '#ff7a2f' : COLORS.dark), border: '#ffffff', pad: 14, renderOrder: 15 });
  const slots = podiumSlots(entries.map((e) => e.step));
  const pawns = entries.map((e, i) => {
    const slot = slots[i];
    const base = new THREE.Group();
    const holder = new THREE.Group();
    holder.scale.setScalar(PAWN_SCALE);
    base.add(holder);
    const look = pawnLook(e.char?.avatar ?? null, defs);
    const art = hasArt(look, defs);
    if (!art) holder.add(new THREE.Mesh(buildPawnGeometry(look, defs, { expression: slot.step === 1 ? 'joy' : undefined }), lambert));
    const tagY = (art ? artTop(look, defs) * guestH(slot) + 0.1 : pawnHeight(look, defs)) * PAWN_SCALE + 0.36;
    const y = slot.step ? STEP[slot.step].h + 0.06 : 0;
    base.position.set(slot.x, y, slot.z);
    base.rotation.y = slot.face;
    const tag = tagOf(e);
    tag.position.set(0, tagY, 0);
    base.add(tag);
    scene.add(base);
    return { key: `guest${i}`, entry: e, slot, base, holder, look, art, tag, tagY, phase: i * 0.7 };
  });
  const standees = createStandees(scene, { res: 1.3, small: 0 });
  standees.set([...pawns.filter((p) => p.art).map((p) => ({ key: p.key, look: p.look })), ...(dogs?.cast() ?? [])]);
  const foot = new THREE.Vector3();
  const figures = () => [
    ...pawns.filter((p) => p.art).map((p) => {
      p.holder.getWorldPosition(foot);
      return { key: p.key, x: foot.x, y: foot.y, z: foot.z, h: guestH(p.slot), sx: p.holder.scale.x, sy: p.holder.scale.y, mood: p.slot.step ? 'joy' : 'neutral' };
    }),
    ...(dogs?.figures(camera) ?? []),
  ];

  const particles = createParticles(scene);
  const S = { t: 0, last: performance.now(), raf: 0, disposed: false, burstAt: 0, bursts: 0, frames: 0, stats: { calls: 0, triangles: 0 } };

  function size() {
    const q = Math.min(1.5, globalThis.devicePixelRatio || 1);
    const w = Math.max(1, Math.round(canvas.clientWidth * q));
    const h = Math.max(1, Math.round(canvas.clientHeight * q));
    if (canvas.width !== w || canvas.height !== h) {
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    }
  }

  function burst(n = 70) {
    for (const place of [1, 2, 3]) {
      if (!pawns.some((p) => p.slot.step === place)) continue;
      if (place === 1) particles.cannons({ x: 0, y: 0.4, z: 1.2 }, { x: 1, z: 0 }, Math.round(n * 0.7), { reach: 3.6 });
      else particles.burst('confetti', { x: STEP[place].x, y: STEP[place].h + 1.2, z: 0 }, Math.round(n * 0.4), { up: 5, spread: 2.4, life: 1.2, floor: 0 });
    }
    dogs?.react('hop');
  }

  function place(t) {
    // slow orbit (±25°) around the podium, a little closer on narrow screens
    const narrow = camera.aspect < 1.1;
    const a = reducedMotion ? 0 : Math.sin(t * 0.22) * 0.44;
    const r = narrow ? (few ? 12.4 : 14) : few ? 9.7 : 11.5;
    camera.position.set(Math.sin(a) * r, narrow ? 4.6 : 4.1, Math.cos(a) * r);
    camera.lookAt(0, narrow ? 1.6 : 1.45, 0);
  }

  function frame(now) {
    S.raf = requestAnimationFrame(frame);
    if (S.disposed || !canvas.isConnected || canvas.clientWidth === 0) return;
    const dt = Math.min(0.05, (now - S.last) / 1000);
    S.last = now;
    S.t += dt;
    size();
    place(S.t);
    for (const p of pawns) {
      // celebration hops with squash & stretch (1st: big and fast, 2nd/3rd: small, others: breathing)
      const period = p.slot.step === 1 ? 0.95 : 1.45;
      const h = p.slot.step === 1 ? 0.42 : p.slot.step ? 0.18 : 0;
      const k = (S.t + p.phase) / period;
      const pose = reducedMotion ? { y: 0, sy: 1, sxz: 1 } : h ? hopPose(Math.min(1, (k % 1) / 0.62), h) : breathePose(S.t, p.phase, 0.03);
      p.holder.position.y = pose.y;
      p.holder.scale.set(PAWN_SCALE * pose.sxz, PAWN_SCALE * pose.sy, PAWN_SCALE * pose.sxz);
    }
    if (!reducedMotion && S.bursts < 5 && S.t - S.burstAt > 2.6) {
      S.burstAt = S.t;
      S.bursts++;
      burst(S.bursts === 1 ? 90 : 50);
    }
    particles.update(dt);
    if (!reducedMotion) rays.rotation.z = S.t * 0.05;
    dogs?.update(dt, S.t, camera);
    standees.update(dt, camera, figures());
    renderer.render(scene, camera);
    S.stats = { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles };
    S.frames++;
  }
  size();
  place(0);
  S.raf = requestAnimationFrame(frame);

  return {
    canvas,
    /** Confetti again + restart the orbit. */
    celebrate() {
      S.bursts = 0;
      S.burstAt = S.t - 10;
    },
    /** Put 👑 on one character's name tag (MVP). */
    setCrown(charId) {
      for (const p of pawns) {
        const crown = p.entry.char?.id === charId;
        if (!!p.entry.crown === crown) continue;
        p.entry.crown = crown;
        p.base.remove(p.tag);
        disposeSprite(p.tag);
        p.tag = tagOf(p.entry);
        p.tag.position.set(0, p.tagY, 0);
        p.base.add(p.tag);
      }
    },
    /** A 2D copy of the current view (rendered now, so no preserveDrawingBuffer is needed). */
    snapshot(width = 1600, height = 900) {
      if (S.disposed) return null;
      const prev = { w: canvas.width, h: canvas.height, aspect: camera.aspect };
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      place(S.t);
      standees.update(1, camera, figures());
      renderer.render(scene, camera);
      const out = document.createElement('canvas');
      out.width = width;
      out.height = height;
      out.getContext('2d').drawImage(canvas, 0, 0, width, height);
      renderer.setSize(prev.w, prev.h, false);
      camera.aspect = prev.aspect;
      camera.updateProjectionMatrix();
      return out;
    },
    stats: () => ({ ...S.stats, frames: S.frames, pawns: pawns.length, bursts: particles.count }),
    dispose() {
      if (S.disposed) return;
      S.disposed = true;
      cancelAnimationFrame(S.raf);
      particles.clear();
      for (const p of pawns) disposeSprite(p.tag);
      dogs?.dispose();
      standees.dispose();
      for (const d of disposables) d.dispose();
      renderer.dispose();
    },
  };
}
