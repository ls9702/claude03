// The playing piece: a little open toy car in the player's colour with the player's character in it — the delivered 2D art as a
// cut-out standee (standees.js), the partner and the pets as smaller ones on the back seat. A character without art keeps the
// primitive pawn of pawn.js in the driver's seat. One draw call per car, one for all standees together, one for all blob shadows.
//
//   const piece = createPiece({ id, char, meta, color: playerColor(...), material });
//   piece.group (tile pose) → piece.holder (bounce, squash, lean) → car mesh + piece.driver (the fallback pawn)
//   piece.update(char, color);  piece.pose({ lean, pitch });  piece.dispose();
//   standees.set(pieces.flatMap((p) => p.cast()));  standees.update(dt, camera, pieces.flatMap((p) => p.figures(camera, mood)));
import * as THREE from 'three';
import { landmarkGeometry } from './landmarks.js';
import { buildPawnGeometry, pawnHeight, cloneTemplate, templateColors } from './pawn.js';
import { pawnLook, lookKey } from './pawnParts.js';
import { artTop, hasArt } from './standees.js';
import { PLAYER_COLORS } from '../shared/playerColors.js';
import { npcLook, petLook } from '../shared/family.js';

/** Size of the whole piece on a tile (car 1.12 × 1.92 before it). */
export const PIECE_SCALE = 0.9;
/** Seats in the car's own frame: foot point [x, y, z] and height of the whole picture (feet … ear tips ≈ 0.72 of it). */
export const SEAT = Object.freeze({
  driver: [0, 0.24, -0.06, 2.05],
  partner: [-0.24, 0.26, -0.5, 0.98],
  pets: [[0.26, 0.4, -0.52, 0.72], [0, 0.62, -0.78, 0.56], [0.36, 0.62, -0.76, 0.5], [-0.36, 0.62, -0.76, 0.5]],
});
/** The primitive pawn in the driver's seat. */
const PAWN = { scale: 0.74, y: 0.32, z: -0.06 };

/** '#hex' | playerColor() object | nothing → '#hex'. */
export const colorHex = (c) => (typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c) ? c : typeof c?.main === 'string' ? c.main : PLAYER_COLORS[0].main);

/** Who rides in the back: [{look, seat: [x, y, z, height]}] (partner first, up to four pets). */
export function passengersOf(char, meta = null) {
  const out = [];
  if (char?.spouse?.avatar) out.push({ look: npcLook(char.spouse, meta), seat: SEAT.partner });
  const pets = Array.isArray(char?.children) ? char.children.slice(0, SEAT.pets.length) : [];
  pets.forEach((p, i) => {
    const [x, y, z, h] = SEAT.pets[i];
    const grown = { baby: 0.82, kid: 0.9, teen: 1, adult: 1.08 }[p?.stage] ?? 0.95;
    out.push({ look: petLook(p, meta), seat: [x, y, z, h * grown] });
  });
  return out.filter((r) => r.look);
}

const v = new THREE.Vector3();
const axis = new THREE.Vector3();
const view = new THREE.Vector3();

/**
 * @param {{id?: string, char: object, meta: object, color?: string|object, material: THREE.Material}} o
 *   char = the display character (avatar = effective look, spouse, children)
 */
export function createPiece({ id = 'piece', char, meta, color = null, material }) {
  const group = new THREE.Group();
  const holder = new THREE.Group();
  holder.scale.setScalar(PIECE_SCALE);
  group.add(holder);
  const car = new THREE.Mesh(new THREE.BufferGeometry(), material);
  holder.add(car);
  const driver = new THREE.Group();
  driver.position.set(0, PAWN.y, PAWN.z);
  driver.scale.setScalar(PAWN.scale);
  holder.add(driver);
  let body = null; // the fallback pawn (or the pawn.glb drop-in)
  let look = null;
  let lk = '';
  let art = false;
  let riders = [];
  let carColor = null;
  let template = null;

  const drawPawn = () => {
    if (template) return;
    if (art) {
      body?.removeFromParent();
      body = null;
      return;
    }
    const geo = buildPawnGeometry(look, meta);
    if (body) body.geometry = geo;
    else driver.add((body = new THREE.Mesh(geo, material)));
  };
  const piece = {
    id,
    group,
    holder,
    driver,
    car,
    baseScale: PIECE_SCALE,
    /** Height of the figure's top above the tile. */
    height: 1.2,
    get art() {
      return art;
    },
    get triangles() {
      return ((car.geometry.attributes.position?.count ?? 0) + (body?.geometry?.attributes?.position?.count ?? 0)) / 3;
    },
    /** New look / family / colour (cheap when nothing changed). → true when the cast of standees changed. */
    update(next, nextColor = color) {
      color = nextColor;
      const l = pawnLook(next?.avatar ?? null, meta);
      const k = lookKey(l, meta);
      const drawn = hasArt(l, meta);
      const back = passengersOf(next, meta);
      const changed = k !== lk || drawn !== art || JSON.stringify(back) !== JSON.stringify(riders);
      if (k !== lk || drawn !== art) {
        [lk, look, art] = [k, l, drawn];
        drawPawn();
        piece.height = (art ? SEAT.driver[1] + SEAT.driver[3] * artTop(l, meta) * 0.92 : PAWN.y + pawnHeight(l, meta) * PAWN.scale) * PIECE_SCALE;
      }
      riders = back;
      const hex = colorHex(color);
      if (hex !== carColor) {
        carColor = hex;
        car.geometry.dispose();
        car.geometry = landmarkGeometry('piece-car', { tint: { body: hex } });
      }
      return changed;
    },
    /** The figures of this piece for `standees.set`. */
    cast: () => [...(art && !template ? [{ key: `${id}:driver`, look }] : []), ...riders.map((r, i) => ({ key: `${id}:back${i}`, look: r.look, small: true }))],
    /** Where they are right now, for `standees.update`: at their seats, scaled and tilted with the car. `alpha` < 1 = see-through. */
    figures(camera, mood = 'neutral', alpha = 1) {
      holder.updateWorldMatrix(true, false);
      const m = holder.matrixWorld;
      const e = m.elements;
      const sx = Math.hypot(e[0], e[1], e[2]);
      const sy = Math.hypot(e[4], e[5], e[6]);
      // the car's lean as seen on the screen
      view.setFromMatrixColumn(camera.matrixWorld, 0);
      axis.setFromMatrixColumn(m, 1).normalize();
      const roll = Math.asin(Math.max(-1, Math.min(1, axis.dot(view)))) * 1.3;
      return piece.cast().map((f) => {
        const [x, y, z, h] = f.small ? riders[Number(f.key.split(':back')[1])].seat : SEAT.driver;
        v.set(x, y, z).applyMatrix4(m);
        return { key: f.key, x: v.x, y: v.y, z: v.z, h, sx, sy, roll, mood, alpha };
      });
    },
    /** Draw the car with another material (see-through while it stands in front of the acting piece). */
    wear(m = material) {
      car.material = m;
      if (body?.isMesh) body.material = m;
    },
    /** Body language: lean into a bend (roll), nose up / down (pitch), both in radians. */
    pose({ lean = 0, pitch = 0 } = {}) {
      holder.rotation.z = lean;
      holder.rotation.x = pitch;
      driver.rotation.z = lean * 0.8;
    },
    /** Optional pawn.glb drop-in instead of the figure. */
    async useTemplate(t) {
      if (!t) return;
      template = t;
      const obj = await cloneTemplate(t, templateColors(look, meta));
      body?.removeFromParent();
      body = obj;
      driver.add(obj);
    },
    dispose() {
      car.geometry.dispose();
      group.removeFromParent();
    },
  };
  piece.update(char, color);
  return piece;
}

/**
 * Places of n pieces standing on one tile, in the tile's own frame: `side` (+ = left of the driving direction), `along`
 * (+ = forwards), `scale` (relative to a lone piece). One in the middle, two side by side, then neat rows that still fit the tile. The last
 * place is in the rearmost row: nearest to the camera, which hangs behind — the board gives it to the acting piece (× `ACTING_SCALE`).
 */
export const ACTING_SCALE = 1.25;
export function pieceSlots(n) {
  if (n <= 1) return [{ side: 0, along: 0, scale: 1 }];
  const cols = n <= 4 ? 2 : 3;
  const rows = Math.ceil(n / cols);
  const scale = n === 2 ? 0.8 : n <= 4 ? 0.64 : n <= 6 ? 0.56 : 0.52;
  const gapX = n === 2 ? 0.92 : cols === 2 ? 0.86 : 0.64;
  const gapZ = rows === 1 ? 0 : rows === 2 ? 1.02 : 0.86;
  return Array.from({ length: n }, (_, i) => {
    const row = Math.floor(i / cols);
    const inRow = Math.min(cols, n - row * cols);
    return { side: ((inRow - 1) / 2 - (i % cols)) * gapX, along: ((rows - 1) / 2 - row) * gapZ, scale };
  });
}

/** Soft blob shadows under every piece (one instanced draw call; pieces never cast into the board's shadow map). */
export function createBlobShadows(scene, max = 12) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 6, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.6, 'rgba(255,255,255,0.72)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({ color: 0x24182c, alphaMap: tex, transparent: true, opacity: 0.46, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  // alphaMap reads the green channel: paint the falloff into rgb
  ctx.globalCompositeOperation = 'destination-over';
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, 64, 64);
  tex.needsUpdate = true;
  const mesh = new THREE.InstancedMesh(geo, mat, max);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;
  mesh.count = 0;
  scene.add(mesh);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const p = new THREE.Vector3();
  const s = new THREE.Vector3();
  const e = new THREE.Euler();
  return {
    mesh,
    /** @param {{x, y, z, yaw, scale, lift}[]} list lift = height above the ground (smaller and thinner in the air) */
    update(list) {
      mesh.count = Math.min(max, list.length);
      for (let i = 0; i < mesh.count; i++) {
        const o = list[i];
        const k = (o.scale ?? 1) * (1 - Math.min(0.35, (o.lift ?? 0) * 0.35));
        mesh.setMatrixAt(i, m.compose(p.set(o.x, o.y, o.z), q.setFromEuler(e.set(0, o.yaw ?? 0, 0)), s.set(1.62 * k, 1, 2.35 * k)));
      }
      mesh.instanceMatrix.needsUpdate = true;
    },
    dispose() {
      mesh.removeFromParent();
      geo.dispose();
      mat.dispose();
      tex.dispose();
      mesh.dispose();
    },
  };
}
