// The MC dogs 호야 & 봄이. On the board they comment from the 「인생 방송국」 booth, a flying roulette plate with the station's sign that
// hovers at the roadside ahead of the acting piece (`booth` → `boothSpot`); on the podium they stand on the floor. The dogs are
// standees of the accepted MC pictures (standees.js: `cast()` / `figures(camera)`); only without a picture the primitive dog of
// mascotParts.js stands there (body / head / tail = 3 draw calls, ≤ 1.5k triangles, idle tail wag + breathing).
// `react('hop'|'spin')` on big events, `look(ms)` turns the primitive heads to the camera (emoji reactions).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MASCOT_IDS, MASCOT_PIVOTS, mascotSpecs } from './mascotParts.js';
import { canvasTexture, outlinedCanvas } from './sprites.js';
import { mcArt } from './standees.js';
import { COLORS, FONT_DISPLAY, fontsReady, ROULETTE_COLORS } from '../shared/theme.js';

const tmpM = new THREE.Matrix4();
const tmpQ = new THREE.Quaternion();
const tmpE = new THREE.Euler();
const tmpC = new THREE.Color();
const tmpV = new THREE.Vector3();

function primitive(s) {
  const a = s.args;
  switch (s.shape) {
    case 'sphere':
      return new THREE.SphereGeometry(...a);
    case 'cyl':
      return new THREE.CylinderGeometry(...a);
    case 'cone':
      return new THREE.ConeGeometry(...a);
    default:
      return new THREE.BoxGeometry(...a);
  }
}

/** Merged geometry of a spec list (position/normal/color, non-indexed). */
export function buildSpecGeometry(specs) {
  const parts = specs.map((s) => {
    let g = primitive(s);
    if (g.index) {
      const n = g.toNonIndexed();
      g.dispose();
      g = n;
    }
    g.deleteAttribute('uv');
    tmpE.set(...(s.rot ?? [0, 0, 0]));
    tmpQ.setFromEuler(tmpE);
    tmpM.compose(new THREE.Vector3(...s.pos), tmpQ, new THREE.Vector3(...(s.scale ?? [1, 1, 1])));
    g.applyMatrix4(tmpM);
    tmpC.set(s.color);
    const n = g.attributes.position.count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) col.set([tmpC.r, tmpC.g, tmpC.b], i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return g;
  });
  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  merged.computeBoundingSphere();
  return merged;
}

/** Geometries of one dog: {body, head, tail} (+ triangle count). */
export function buildMascotGeometry(id) {
  const specs = mascotSpecs(id);
  const out = { body: buildSpecGeometry(specs.body), head: buildSpecGeometry(specs.head), tail: buildSpecGeometry(specs.tail) };
  out.triangles = (out.body.attributes.position.count + out.head.attributes.position.count + out.tail.attributes.position.count) / 3;
  return out;
}

/** Height of the booth's disc over the ground. */
export const BOOTH_LIFT = 1.15;
/** Size of booth + dogs at scale 1 (world units). */
export const BOOTH_SIZE = { w: 2.95, h: 2.9 };
/** Cost of standing in or behind a building: no place at all. */
const HIDDEN = 1000;
/**
 * Where the booth waits in the whole-map view (pure): on free ground as near to the acting piece as possible, where neither the booth nor
 * the dogs come into the picture of a tile or a piece on it. `seen(x, z)` = is that place inside the canvas and clear of the HUD; null =
 * no such place (the booth stays away). `busy` = tiles with pieces, whose pins stand `tall` units up the picture.
 * @param {{tile: {x, z}, yaw: number, scale?: number, seen?: (x, z) => boolean, busy?: Set<string>, tall?: number,
 *   items?: {x, z, r, h}[]}} o  items = things standing around (a roof or a tree in front would hide the booth)
 */
export function boothMapSpot(layout, { tile, yaw, scale = 1, seen = () => true, busy = new Set(), tall = 0, items = [] }) {
  const [fx, fz] = [Math.sin(yaw), Math.cos(yaw)];
  const tiles = Object.values(layout.tiles);
  const box = tiles.reduce((b, t) => [Math.min(b[0], t.x), Math.max(b[1], t.x), Math.min(b[2], t.z), Math.max(b[3], t.z)], [Infinity, -Infinity, Infinity, -Infinity]);
  const [half, behind, before] = [1.5 * scale + 1, 3 * scale + 1, 1.5 * scale + 2.6];
  let best = null;
  for (let x = box[0] - 7; x <= box[1] + 7; x += 1.3)
    for (let z = box[2] - 7; z <= box[3] + 7; z += 1.3) {
      let cost = Math.hypot(x - tile.x, z - tile.z);
      if (best && cost >= best.cost) continue;
      for (const it of items) {
        if (it.h <= 0.5) continue;
        const [dx, dz] = [it.x - x, it.z - z];
        const near = -(dx * fx + dz * fz); // > 0 = between the camera and the booth
        const r = it.r + 1.4 * scale;
        if (Math.hypot(dx, dz) < r) cost += it.h > 1.2 ? HIDDEN : 7;
        else if (near > 0 && near < it.h * 0.9 + r && Math.abs(dx * fz - dz * fx) < r) cost += it.h > 1.2 ? HIDDEN : 4;
      }
      if (cost >= HIDDEN || (best && cost >= best.cost)) continue;
      const hit = tiles.some((t) => {
        const [dx, dz] = [t.x - x, t.z - z];
        const f = dx * fx + dz * fz;
        const pins = busy.has(t.id);
        return f > -(pins ? Math.max(before, tall + 1.5 * scale) : before) && f < behind && Math.abs(dx * fz - dz * fx) < half + (pins ? tall * 0.6 : 0);
      });
      if (!hit && seen(x, z)) best = { x, z, cost };
    }
  return best;
}
/** Roadside places for the booth: [cells to the side (+ = left of the view), cells ahead]. */
const BOOTH_PLACES = [1.75, 2.4, 3.1, 3.9].flatMap((side) => [-1.4, -0.6, 0.2, 0.9, 1.5, 2.2, 3.2, 4.4].flatMap((on) => [[side, on], [-side, on]]));
/** Above this cost there is no good place: the booth stays away for a moment instead of standing on a tile, a pin or the HUD. */
export const BOOTH_FULL = 2.9;
/**
 * Where the booth hovers for a piece on `tile`, seen along `yaw` (pure): beside the road, over as few tiles as possible — above all
 * not over the piece or the road ahead of it (`ahead` tile ids) — clear of tall things, rather on the left (the wheel and the list of
 * players use the right).
 * @param {object} layout  layoutBoard() result
 * @param {{tile: {x, z}, yaw: number, ahead?: string[], items?: {x, z, r, h}[], narrow?: boolean}} o  items = things standing around
 *   (radius, height); narrow = a tall phone picture: closer to the road; `price(x, z)` = extra cost of a place (pins, HUD, screen edge)
 * @returns {{x, z, cost, side, on}}  cost > BOOTH_FULL = no good place
 */
export function boothSpot(layout, { tile, yaw, ahead = [], items = [], narrow = false, price = null }) {
  const step = layout.spacing || 1.95;
  const [fx, fz] = [Math.sin(yaw), Math.cos(yaw)];
  const tiles = Object.values(layout.tiles);
  const road = new Set(ahead);
  let best = null;
  for (const [wide, on] of BOOTH_PLACES) {
    const side = narrow ? Math.sign(wide) * (Math.abs(wide) * 0.45 + 0.6) : wide;
    const x = tile.x + (fz * side + fx * on) * step;
    const z = tile.z + (-fx * side + fz * on) * step;
    let cost = (side < 0 ? 1.1 : 0) + Math.abs(on - 1.9) * 0.25 + (Math.abs(wide) - 1.75) * (narrow ? 1.5 : 0.5);
    if (best && cost >= best.cost) continue;
    cost += price?.(x, z) ?? 0;
    // on the screen the booth covers what lies under and up to two cells behind it
    for (const t of tiles) {
      const [dx, dz] = [t.x - x, t.z - z];
      const f = dx * fx + dz * fz;
      const s = dx * fz - dz * fx;
      if (f < -0.9 || f > 2.6 * step || Math.abs(s) > 1.7) continue;
      cost += t === tile || road.has(t.id) || t.big ? 4 : 1.3;
    }
    for (const it of items) {
      if (it.h <= 0.9) continue;
      const [dx, dz] = [it.x - x, it.z - z];
      if (Math.hypot(dx, dz) < it.r + 1.15) cost += it.h > 2.2 || (it.h > BOOTH_LIFT + 0.3 && it.r > 1) ? 3 : 0.8; // (in a house, a low shop too)
      // a roof between the camera and the booth would hide it
      const f = -(dx * fx + dz * fz);
      if (f > 0 && f < it.r + 4 && it.h > BOOTH_LIFT + Math.max(0, f - it.r * 0.6) * 0.8 && Math.abs(dx * fz - dz * fx) < it.r + (it.h > 3 ? 1.5 : 0.9)) cost += 3;
    }
    if (!best || cost < best.cost - 1e-9) best = { x, z, cost, side, on };
  }
  return best;
}

/** The booth: a round plate with the ten roulette colours as its rim and a red front panel for the sign. */
function boothGeometry(fine = true) {
  const parts = [];
  const put = (g, hex) => {
    const n = g.index ? g.toNonIndexed() : g;
    n.deleteAttribute('uv');
    tmpC.set(hex);
    const col = new Float32Array(n.attributes.position.count * 3);
    for (let i = 0; i < col.length; i += 3) col.set([tmpC.r, tmpC.g, tmpC.b], i);
    n.setAttribute('color', new THREE.BufferAttribute(col, 3));
    parts.push(n);
  };
  const seg = (Math.PI * 2) / 10;
  put(new THREE.CylinderGeometry(1.42, 1.3, 0.16, fine ? 30 : 18).translate(0, -0.05, 0), '#ffffff');
  ROULETTE_COLORS.forEach((c, i) => put(new THREE.TorusGeometry(1.45, 0.085, fine ? 7 : 5, fine ? 4 : 2, seg).rotateX(-Math.PI / 2).rotateY(i * seg), c));
  put(new THREE.CylinderGeometry(1.2, 1.2, 0.46, 18, 1, true, -1.05, 2.1).translate(0, 0.27, 0), COLORS.red);
  put(new THREE.CylinderGeometry(1.205, 1.205, 0.05, 18, 1, true, -1.05, 2.1).translate(0, 0.49, 0), '#ffffff');
  const g = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  return g;
}

/** Height of a dog's standee picture. */
const DOG_H = 1.72;
/**
 * @param {THREE.Scene} scene
 * @param {{material?: THREE.Material, booth?: false|'high'|'lite'}} opts  booth = the flying 「인생 방송국」 desk
 */
export function createMascots(scene, { material = new THREE.MeshLambertMaterial({ vertexColors: true }), booth = false } = {}) {
  const group = new THREE.Group();
  group.name = 'mc-mascots';
  group.visible = false;
  scene.add(group);
  const extra = [];
  if (booth) {
    const geo = boothGeometry(booth === 'high');
    group.add(new THREE.Mesh(geo, material));
    // the sign, bent around the front panel
    const signGeo = new THREE.CylinderGeometry(1.215, 1.215, 0.4, 14, 1, true, -0.84, 1.68).translate(0, 0.25, 0);
    const paint = () => {
      const c = outlinedCanvas('인생 방송국', { size: 72, color: '#ffffff', rim: null, stroke: '#7a0d16', strokeWidth: 0.2, font: FONT_DISPLAY });
      const out = document.createElement('canvas');
      out.width = 512;
      out.height = 128;
      const x = out.getContext('2d');
      const k = Math.min(480 / c.width, 124 / c.height);
      x.drawImage(c, 256 - (c.width * k) / 2, 64 - (c.height * k) / 2, c.width * k, c.height * k);
      return canvasTexture(out);
    };
    const signMat = new THREE.MeshBasicMaterial({ map: paint(), transparent: true, toneMapped: false });
    group.add(new THREE.Mesh(signGeo, signMat));
    fontsReady({ text: '인생방송국' }).then((ok) => {
      if (!ok || S.disposed) return;
      signMat.map.dispose();
      signMat.map = paint();
    });
    extra.push(geo, signGeo, signMat);
  }
  const dogs = MASCOT_IDS.map((id, i) => {
    const root = new THREE.Group();
    root.position.set(i === 0 ? -0.52 : 0.52, booth ? 0.04 : 0, booth ? 0.25 : 0);
    root.rotation.y = i === 0 ? 0.18 : -0.18; // slightly towards each other
    const hop = new THREE.Group(); // jump/spin offset
    const head = new THREE.Group();
    const tail = new THREE.Group();
    // the accepted MC picture as a standee; without one the primitive dog
    const art = !!mcArt(id);
    const geo = art ? null : buildMascotGeometry(id);
    const body = art ? new THREE.Group() : new THREE.Mesh(geo.body, material);
    if (!art) {
      head.position.set(...MASCOT_PIVOTS.head);
      head.add(new THREE.Mesh(geo.head, material));
      tail.position.set(...MASCOT_PIVOTS.tail);
      tail.add(new THREE.Mesh(geo.tail, material));
    }
    hop.add(body, head, tail);
    root.add(hop);
    group.add(root);
    return { id, art, geo, root, hop, body, head, tail, baseYaw: root.rotation.y, jump: null, joyUntil: 0, phase: i * 1.7 };
  });
  const S = { target: new THREE.Vector3(), yaw: 0, travel: null, lookUntil: 0, time: 0, placed: false, lift: booth ? BOOTH_LIFT : 0 };

  const still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  function startJump(d, kind, delay = 0) {
    d.jump = { t: -delay, dur: kind === 'spin' ? 0.9 : 0.55, kind, h: kind === 'spin' ? 0.75 : 0.45 };
  }

  const api = {
    group,
    dogs,
    get triangles() {
      return dogs.reduce((n, d) => n + (d.geo?.triangles ?? 2), 0);
    },
    setVisible(v) {
      group.visible = !!v && S.placed;
      S.wantVisible = !!v;
    },
    /** Sit at (x, z) facing `yaw`; far moves hop over there (snap = teleport). */
    setTarget(x, z, yaw, snap = false) {
      const far = group.position.distanceTo(tmpV.set(x, S.lift, z));
      S.target.set(x, S.lift, z);
      S.yaw = yaw;
      if (snap || !S.placed) {
        group.position.copy(S.target);
        group.rotation.y = yaw;
        S.placed = true;
        group.visible = !!S.wantVisible;
        return;
      }
      if (far > (booth ? 0.4 : 0.05)) S.travel = { from: group.position.clone(), t: 0, dur: Math.min(1.6, 0.5 + far * (booth ? 0.07 : 0.04)) };
    },
    setScale(k) {
      group.scale.setScalar(k);
    },
    get scale() {
      return group.scale.x;
    },
    /** Turn to `yaw` (the booth keeps facing the camera). */
    face(yaw) {
      S.yaw = yaw;
    },
    /** Big-event reaction: 'hop' (both hop) or 'spin' (jump + full turn, staggered). */
    react(kind = 'hop') {
      dogs.forEach((d, i) => {
        startJump(d, kind, i * 0.12);
        d.joyUntil = S.time + 1.8;
      });
    },
    /** Turn the heads to the camera for `ms`. */
    look(ms = 2200) {
      S.lookUntil = S.time + ms / 1000;
    },
    /** The dogs for `standees.set` / `standees.update` (only those with a picture). */
    cast: () => dogs.filter((d) => d.art).map((d) => ({ key: `mc:${d.id}`, mc: d.id })),
    figures(camera) {
      group.updateWorldMatrix(true, true);
      const k = group.scale.x;
      return dogs.filter((d) => d.art).map((d) => {
        d.hop.getWorldPosition(tmpV);
        const br = still ? 1 : 1 + Math.sin(S.time * 2.3 + d.phase) * 0.02;
        const spin = d.jump?.kind === 'spin' ? Math.cos(Math.max(0, Math.min(1, d.jump.t / d.jump.dur)) * Math.PI * 2) : 1;
        return { key: `mc:${d.id}`, x: tmpV.x, y: tmpV.y, z: tmpV.z, h: DOG_H, sx: k * br * spin, sy: k * (2 - br), roll: still ? 0 : Math.sin(S.time * 1.3 + d.phase) * 0.05, mood: d.joyUntil > S.time ? 'joy' : 'neutral' };
      });
    },
    update(dt, t, camera) {
      S.time = t;
      if (!group.visible) return;
      if (S.travel) {
        const tr = S.travel;
        tr.t += dt;
        const k = Math.min(1, tr.t / tr.dur);
        const e = booth ? k * k * (3 - 2 * k) : k;
        const [px, pz] = [group.position.x, group.position.z];
        group.position.lerpVectors(tr.from, S.target, e);
        group.position.y = S.lift + Math.sin(k * Math.PI) * 0.8;
        if (booth) {
          // leans into the flight
          const [vx, vz] = [(group.position.x - px) / Math.max(dt, 1e-3), (group.position.z - pz) / Math.max(dt, 1e-3)];
          const [sn, cs] = [Math.sin(group.rotation.y), Math.cos(group.rotation.y)];
          group.rotation.z = Math.max(-0.3, Math.min(0.3, -(vx * cs - vz * sn) * 0.03));
          group.rotation.x = Math.max(-0.2, Math.min(0.2, (vx * sn + vz * cs) * 0.02));
        }
        if (k >= 1) S.travel = null;
      } else if (booth) {
        group.position.y = S.lift + (still ? 0 : Math.sin(t * 1.7) * 0.07);
        group.rotation.z *= 1 - Math.min(1, dt * 6);
        group.rotation.x *= 1 - Math.min(1, dt * 6);
      }
      let dy = S.yaw - group.rotation.y;
      dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      group.rotation.y += dy * (1 - Math.exp(-dt * 4));
      const looking = t < S.lookUntil && camera;
      for (const d of dogs) {
        const hoya = d.id === 'hoya';
        d.tail.rotation.z = Math.sin(t * (hoya ? 11 : 6.5) + d.phase) * (hoya ? 0.55 : 0.35);
        d.tail.rotation.x = -0.35;
        const br = 1 + Math.sin(t * 2.3 + d.phase) * 0.02;
        d.body.scale.set(br, 2 - br, br);
        if (d.jump) {
          const j = d.jump;
          j.t += dt;
          const k = Math.max(0, j.t / j.dur);
          if (k >= 1) {
            d.jump = null;
            d.hop.position.y = 0;
            d.hop.rotation.y = 0;
          } else {
            d.hop.position.y = Math.sin(k * Math.PI) * j.h;
            d.hop.rotation.y = j.kind === 'spin' ? k * Math.PI * 2 : 0;
          }
        }
        // head: idle sway, or look at the camera
        let yaw = Math.sin(t * 0.7 + d.phase) * 0.25;
        let pitch = 0;
        if (looking) {
          d.head.getWorldPosition(tmpV);
          const to = camera.position.clone().sub(tmpV);
          const inv = new THREE.Quaternion();
          d.hop.getWorldQuaternion(inv).invert();
          to.applyQuaternion(inv);
          yaw = Math.max(-1.2, Math.min(1.2, Math.atan2(to.x, to.z)));
          pitch = -Math.max(-0.5, Math.min(0.5, Math.atan2(to.y, Math.hypot(to.x, to.z)))) * 0.6;
        }
        d.head.rotation.y += (yaw - d.head.rotation.y) * (1 - Math.exp(-dt * (looking ? 8 : 2)));
        d.head.rotation.x += (pitch - d.head.rotation.x) * (1 - Math.exp(-dt * 6));
        d.head.rotation.z = hoya ? Math.sin(t * 1.3 + d.phase) * 0.08 : 0.04;
      }
    },
    dispose() {
      for (const d of dogs) {
        d.geo?.body.dispose();
        d.geo?.head.dispose();
        d.geo?.tail.dispose();
      }
      S.disposed = true;
      for (const x of extra) {
        x.map?.dispose();
        x.dispose();
      }
      group.removeFromParent();
    },
  };
  return api;
}
