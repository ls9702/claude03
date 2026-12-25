// Lobby 3D preview: the piece the board uses — the character's standee in its toy car (vehicle.js), slowly turning with idle
// breathing, a squashy pop when the look changes and optional `play('hop' | 'cheer')`. One small WebGL canvas.
import * as THREE from 'three';
import { createPiece, SEAT } from './vehicle.js';
import { createStandees, STANDEE_CELL } from './standees.js';
import { hopPose, landPose, breathePose } from './math.js';

const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

const BASE_R = 0.8; // the round stand under the pawn
const BASE_Y = -0.04;

/**
 * Camera framing of the turning preview pawn (pure, node-tested). The canvas is a CIRCLE (border-radius 50%) and the pawn
 * turns about its y axis, so every vertex is fitted by its distance from the view centre: √(distance from the y axis² +
 * (y − centre)²) — wide back items (wings) and long hand items (fishing rod, balloon, sasumata) stay inside the circle.
 * @param {ArrayLike<number>} positions  xyz triples (everything of the piece)
 * @returns {{target: number[], position: number[], radius: number}}
 */
export function previewFrame(positions, { fov = 30, margin = 1.1, elev = 0.12 } = {}) {
  let minY = BASE_Y - 0.04;
  let maxY = 1.2;
  for (let i = 1; i < positions.length; i += 3) {
    if (positions[i] < minY) minY = positions[i];
    if (positions[i] > maxY) maxY = positions[i];
  }
  const cy = (minY + maxY) / 2;
  let r = Math.hypot(BASE_R, cy - BASE_Y);
  for (let i = 0; i + 2 < positions.length; i += 3) {
    const d = Math.hypot(Math.hypot(positions[i], positions[i + 2]), positions[i + 1] - cy);
    if (d > r) r = d;
  }
  const dist = (r * margin) / Math.tan((fov * Math.PI) / 360);
  return { target: [0, cy, 0], position: [0, cy + dist * Math.sin(elev), dist * Math.cos(elev)], radius: r };
}

/**
 * @param {HTMLCanvasElement} canvas
 * @param {{ meta?: object, defs?: object, size?: number }} opts  meta = `/api/meta` (roster / props; wins over `defs`, which
 *   may also be `/api/meta` or the old avatars defs → inline fallbacks)
 * @returns {{ set(look): void, play(action?: 'hop'|'cheer'): void, dispose(): void }}
 */
export function createPawnPreview(canvas, { defs: defsOpt = null, meta = null, size = 140, color = null } = {}) {
  const defs = meta ?? defsOpt;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.setSize(size, size, false);
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffffff, 0x9a8a70, 2.2));
  const sun = new THREE.DirectionalLight(0xfff1d6, 1.6);
  sun.position.set(2, 4, 3);
  scene.add(sun);
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 20);
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  const base = new THREE.Mesh(new THREE.CylinderGeometry(BASE_R - 0.05, BASE_R, 0.08, 28), new THREE.MeshLambertMaterial({ color: 0xffd9b8 }));
  base.position.y = BASE_Y;
  scene.add(base);
  const holder = new THREE.Group(); // squash / hop pivot at the feet
  scene.add(holder);
  const still = reducedMotion();
  const standees = createStandees(scene, { res: 2.5, big: 3, small: 0, border: 3 });
  let piece = null;
  let raf = 0;
  let t0 = performance.now();
  let action = null; // {kind, t0}
  const frame = (now) => {
    raf = requestAnimationFrame(frame);
    if (!canvas.isConnected) return;
    const t = (now - t0) / 1000;
    if (piece) holder.rotation.y = still ? 0.45 : 0.35 + Math.sin(t / 1.4) * 0.75;
    let pose = still ? { y: 0, sy: 1, sxz: 1 } : breathePose(now / 1000);
    if (action && !still) {
      const k = (now - action.t0) / 1000;
      if (action.kind === 'pop') pose = k < 0.32 ? landPose(k / 0.32) : pose;
      else if (action.kind === 'hop') pose = k < 0.45 ? hopPose(k / 0.45, 0.45) : k < 0.75 ? landPose((k - 0.45) / 0.3) : pose;
      else if (action.kind === 'cheer') {
        const n = Math.floor(k / 0.36);
        pose = n < 3 ? hopPose((k % 0.36) / 0.36, 0.3) : k < 1.36 ? landPose((k - 1.08) / 0.28) : pose;
      }
      if (k > 1.6) action = null;
    }
    holder.position.y = pose.y;
    holder.scale.set(pose.sxz, pose.sy, pose.sxz);
    if (piece) standees.update(1 / 60, camera, piece.figures(camera, action?.kind === 'cheer' || action?.kind === 'hop' ? 'joy' : 'neutral'));
    renderer.render(scene, camera);
  };
  raf = requestAnimationFrame(frame);
  /** Frame the whole piece: the car plus the standee's picture (see previewFrame). */
  const frameCamera = () => {
    const pos = [];
    for (const m of piece ? [piece.car, ...piece.driver.children] : []) {
      const a = m.geometry?.attributes?.position;
      const seat = m === piece.car ? null : piece.driver;
      for (let i = 0; i < (a?.count ?? 0); i += 3) {
        const k = seat ? seat.scale.x : 1;
        pos.push(a.getX(i) * k * piece.baseScale, (a.getY(i) * k + (seat?.position.y ?? 0)) * piece.baseScale, a.getZ(i) * k * piece.baseScale);
      }
    }
    if (piece?.art) {
      const [, y, , h] = SEAT.driver;
      const w = (h * STANDEE_CELL.w) / STANDEE_CELL.h / 2.4;
      for (const s of [-w, w]) pos.push(s, piece.height, 0, s, (y + h * 0.3) * piece.baseScale, 0);
    }
    const f = previewFrame(pos, { elev: 0.34, margin: 1.02 });
    camera.position.set(...f.position);
    camera.lookAt(...f.target);
  };
  frameCamera();
  return {
    set(avatar) {
      if (!piece) {
        piece = createPiece({ id: 'preview', char: { avatar }, meta: defs, color, material });
        holder.add(piece.group);
      } else {
        piece.update({ avatar });
        action = { kind: 'pop', t0: performance.now() };
      }
      standees.set(piece.cast());
      frameCamera();
      t0 = performance.now();
    },
    /** A cosmetic little hop ('hop') or three happy bounces ('cheer'). */
    play(kind = 'hop') {
      action = { kind: kind === 'cheer' ? 'cheer' : 'hop', t0: performance.now() };
    },
    dispose() {
      cancelAnimationFrame(raf);
      piece?.dispose();
      standees.dispose();
      base.geometry.dispose();
      base.material.dispose();
      material.dispose();
      renderer.dispose();
      renderer.forceContextLoss(); // free the context right away (the customizer opens often)
    },
  };
}
