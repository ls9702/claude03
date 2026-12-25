// Lights on the road (at most 3 draw calls, 1 at a fork): the tiles the coming roll can reach shimmer in a running wave with their step number,
// a big blue arrow bounces in front of the piece, two or three of them on the first tiles of the routes while somebody chooses one, and
// the tile somebody lands on lights up with a beam and a ring.
import * as THREE from 'three';
import { COLORS, FONT_IMPACT, fontsReady } from '../shared/theme.js';
import { TILE_TOP } from './layout.js';
import { STOP_PLATE } from './trackMesh.js';

const N = 10;
const CELL = 128;
/** Height of a tile's face: pieces and lights stand on it (STOP plates are raised). */
export const tileTop = (tile) => TILE_TOP + (tile?.big ? STOP_PLATE.lift : 0);

/** Brightness of the step-th tile in the running wave (0.6 … 1). */
export const waveAt = (t, step) => 0.6 + 0.4 * Math.max(0, Math.cos(t * 4.2 - step * 0.62)) ** 2;

/** Size of the arrow in front of the acting piece (the ones at the fork are bigger). */
const ARROW_K = 0.62;

export function createTileGlow(scene) {
  const still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  // atlas: 10 step badges (5 × 2) + the frame (right)
  const canvas = document.createElement('canvas');
  canvas.width = CELL * 6;
  canvas.height = CELL * 2;
  const ctx = canvas.getContext('2d');
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const draw = () => {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < N; i++) {
      const [x, y] = [(i % 5) * CELL + 64, Math.floor(i / 5) * CELL + 64];
      for (const [rad, hex] of [[60, COLORS.dark], [55, '#ffffff'], [46, '#1f74e8']]) {
        ctx.beginPath();
        ctx.arc(x, y, rad, 0, Math.PI * 2);
        ctx.fillStyle = hex;
        ctx.fill();
      }
      ctx.fillStyle = '#ffffff';
      ctx.font = `400 ${i === 9 ? 58 : 72}px ${FONT_IMPACT}`;
      ctx.fillText(String(i + 1), x, y + 5);
    }
    const [x, y] = [5 * CELL, 0];
    // (a light rim only: the family colour of the tile must stay what it is)
    const g = ctx.createRadialGradient(x + 64, 64, 52, x + 64, 64, 84);
    g.addColorStop(0, 'rgba(255,255,255,0)');
    g.addColorStop(1, 'rgba(255,255,220,0.45)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.roundRect(x + 7, y + 7, 114, 114, 14);
    ctx.fill();
    for (const [w, hex] of [[15, '#ffffff'], [9, COLORS.sel]]) {
      ctx.lineWidth = w;
      ctx.strokeStyle = hex;
      ctx.stroke();
    }
    tex.needsUpdate = true;
  };
  draw();
  fontsReady({ text: '0123456789' }).then((ok) => ok && draw());

  const geo = new THREE.BufferGeometry();
  const P = new THREE.BufferAttribute(new Float32Array(N * 24), 3).setUsage(THREE.DynamicDrawUsage);
  const U = new THREE.BufferAttribute(new Float32Array(N * 16), 2).setUsage(THREE.DynamicDrawUsage);
  const C = new THREE.BufferAttribute(new Float32Array(N * 32), 4).setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', P);
  geo.setAttribute('uv', U);
  geo.setAttribute('color', C);
  geo.setIndex(Array.from({ length: N * 2 }, (_, i) => [0, 1, 2, 0, 2, 3].map((k) => i * 4 + k)).flat());
  geo.setDrawRange(0, 0);
  const mat = new THREE.MeshBasicMaterial({ map: tex, vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, toneMapped: false });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  mesh.visible = false;
  scene.add(mesh);

  // the arrow: a fat flat arrow with a white rim lying over the road, point towards +z
  const outline = (s) => {
    const sh = new THREE.Shape();
    const pts = [[0, 0.62], [0.58, 0.02], [0.25, 0.02], [0.25, -0.55], [-0.25, -0.55], [-0.25, 0.02], [-0.58, 0.02]];
    pts.forEach(([x, y], i) => (i ? sh.lineTo(x * s, y * s) : sh.moveTo(x * s, y * s)));
    sh.closePath();
    return sh;
  };
  const arrowGeo = new THREE.ExtrudeGeometry([outline(1)], { depth: 0.14, bevelEnabled: true, bevelSize: 0.07, bevelThickness: 0.05, bevelSegments: 1, steps: 1, curveSegments: 1 });
  arrowGeo.rotateX(Math.PI / 2).translate(0, 0.14, 0);
  const cols = new Float32Array(arrowGeo.attributes.position.count * 3);
  const nor = arrowGeo.attributes.normal;
  const [blue, white] = [new THREE.Color('#1f8cff'), new THREE.Color('#ffffff')];
  for (let i = 0; i < nor.count; i++) {
    const c = nor.getY(i) > 0.9 ? blue : white;
    cols.set([c.r, c.g, c.b], i * 3);
  }
  arrowGeo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  const arrow = new THREE.Mesh(arrowGeo, new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }));
  arrow.visible = false;
  scene.add(arrow);

  // the fork: one arrow on the first tile of every route
  const FORK = 4;
  const forks = new THREE.InstancedMesh(arrowGeo, arrow.material, FORK);
  forks.count = 0;
  forks.visible = false;
  forks.frustumCulled = false;
  scene.add(forks);
  const dummy = new THREE.Object3D();

  // landing light: an open cone of light fading upwards + a ring
  const beamGeo = new THREE.CylinderGeometry(1.25, 0.95, 3.4, 20, 1, true).translate(0, 1.7, 0);
  const bc = new Float32Array(beamGeo.attributes.position.count * 4);
  for (let i = 0; i < beamGeo.attributes.position.count; i++) bc.set([1, 1, 1, beamGeo.attributes.position.getY(i) > 1 ? 0 : 0.8], i * 4);
  beamGeo.setAttribute('color', new THREE.BufferAttribute(bc, 4));
  const beam = new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, toneMapped: false, fog: false }));
  beam.visible = false;
  beam.renderOrder = 11;
  scene.add(beam);
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.78, 1, 36).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, toneMapped: false }));
  ring.visible = false;
  ring.renderOrder = 3;
  scene.add(ring);

  const S = { tiles: [], badges: [], from: null, fork: [], t: 0, lit: null, key: '' };

  /** Frame on a tile's face (quad i) + its step badge (quad i + n, solid) at the near corner for somebody looking along `h`, on the `side`
   *  away from the piece's pin (+1 right); the first one at the far corner, clear of the arrow. */
  function place(i, n, tile, steps, h, side = 1) {
    const y = tileTop(tile) + 0.02;
    const q = Math.round(h / (Math.PI / 2)) * (Math.PI / 2);
    const [fx, fz] = [Math.round(Math.sin(q)), Math.round(Math.cos(q))]; // forward
    const [lx, lz] = [fz, -fx]; // left of forward
    const grow = tile.big ? STOP_PLATE.size : 1;
    const hw = (((fx ? tile.d : tile.w) ?? 1.9) * grow) / 2 - 0.05;
    const hd = (((fx ? tile.w : tile.d) ?? 1.9) * grow) / 2 - 0.05;
    const quad = (k, cl, cf, a, b, up, [u0, u1, v0, v1]) => {
      const at = (l, f) => [tile.x + lx * (cl + l * a) + fx * (cf + f * b), y + up, tile.z + lz * (cl + l * a) + fz * (cf + f * b)];
      P.array.set([...at(1, -1), ...at(-1, -1), ...at(-1, 1), ...at(1, 1)], k * 12);
      U.array.set([u0, v0, u1, v0, u1, v1, u0, v1], k * 8);
    };
    quad(i, 0, 0, hw, hd, 0, [5 / 6, 1, 0.5, 1]);
    const [cx, cy] = [(steps - 1) % 5, Math.floor((steps - 1) / 5)];
    const [bl, bf] = [-(hw - 0.42) * side, (hd - 0.42) * (steps === 1 ? 1 : -1)];
    quad(i + n, bl, bf, 0.4, 0.4, 0.015, [cx / 6, (cx + 1) / 6, 0.5 - cy * 0.5, 1 - cy * 0.5]);
    return { x: tile.x + lx * bl + fx * bf, y, z: tile.z + lz * bl + fz * bf, r: 0.4 };
  }

  return {
    /**
     * Shimmer on the reachable tiles: [{tile (layout tile), steps}] and the arrow in front of `from` ({x, z, yaw, view = the
     * camera's yaw, side = where the road leans to on the screen (+1 right)}); null = off.
     */
    setPath(list, from = null) {
      const view = from?.view ?? from?.yaw ?? 0;
      const key = list ? `${Math.round(view * 10)}|${from?.side}|${list.map((r) => `${r.tile.id}:${r.steps}`).join('|')}` : '';
      S.from = list?.length ? from : null;
      arrow.visible = !!S.from;
      if (key === S.key) return;
      S.key = key;
      S.tiles = (list ?? []).filter((r) => r.steps <= N).slice(0, N);
      S.badges = S.tiles.map((r, i) => place(i, S.tiles.length, r.tile, r.steps, view, from?.side));
      P.needsUpdate = true;
      U.needsUpdate = true;
      geo.setDrawRange(0, S.tiles.length * 12);
      mesh.visible = S.tiles.length > 0;
    },
    /** … as big as this distance needs (1 = the chase camera; the choice looks at the whole branch zone from far). */
    set forkScale(k) {
      S.forkK = k;
    },
    /** Somebody chooses a route: big arrows on these places ([{id, x, z, yaw}], the first tiles of the routes); null = off. */
    setFork(list) {
      S.fork = (list ?? []).slice(0, FORK);
      forks.count = S.fork.length;
      forks.visible = S.fork.length > 0;
    },
    /** The route under the cursor gets the biggest arrow (null = all the same). */
    focusFork(id) {
      S.forkFocus = id ?? null;
    },
    /** Light up a tile for a moment (landing). `strong` = with the beam, `power` 1–3 = how wide the ring runs. */
    light(tile, color = '#ffffff', { strong = true, sec = 0.9, power = 2 } = {}) {
      if (!tile) return;
      S.lit = { t: 0, sec: sec * (0.7 + power * 0.15), strong, power };
      beam.position.set(tile.x, tileTop(tile), tile.z);
      ring.position.set(tile.x, tileTop(tile) + 0.03, tile.z);
      beam.material.color.set(color);
      ring.material.color.set(color);
      beam.visible = strong;
      ring.visible = true;
    },
    update(dt) {
      S.t += dt;
      if (mesh.visible) {
        S.tiles.forEach((r, i) => {
          const a = waveAt(still ? 0 : S.t, r.steps);
          for (let k = 0; k < 4; k++) {
            C.array.set([1, 1, 1, a], i * 16 + k * 4);
            C.array.set([1, 1, 1, 1], (i + S.tiles.length) * 16 + k * 4);
          }
        });
        C.needsUpdate = true;
      }
      if (S.from) {
        const b = still ? 0.5 : Math.abs(Math.sin(S.t * 3.6));
        const f = (S.from.big ? 1.42 : 1.12) + b * 0.16; // (over the edge to the next tile: its picture stays free)
        arrow.scale.setScalar(ARROW_K);
        arrow.position.set(S.from.x + Math.sin(S.from.yaw) * f, TILE_TOP + 0.34 + b * 0.16, S.from.z + Math.cos(S.from.yaw) * f);
        arrow.rotation.y = S.from.yaw;
      }
      if (forks.visible) {
        S.fork.forEach((q, i) => {
          const b = still ? 0.5 : Math.abs(Math.sin(S.t * 3.4 - i * 0.45));
          const k = S.forkK ?? 1;
          const f = (b * 0.24 - 0.12) * k + (k - 1) * 1.2;
          dummy.position.set(q.x + Math.sin(q.yaw) * f, TILE_TOP + 0.26 + b * 0.42 * k, q.z + Math.cos(q.yaw) * f);
          dummy.rotation.y = q.yaw;
          dummy.scale.setScalar(k * (!S.forkFocus ? 1.55 : q.id === S.forkFocus ? 1.95 : 1.2));
          dummy.updateMatrix();
          forks.setMatrixAt(i, dummy.matrix);
        });
        forks.instanceMatrix.needsUpdate = true;
      }
      if (S.lit) {
        S.lit.t += dt;
        const k = Math.min(1, S.lit.t / S.lit.sec);
        beam.material.opacity = (1 - k) * 0.75;
        beam.scale.set(1 + k * 0.12, 0.6 + 0.4 * Math.min(1, k * 4), 1 + k * 0.12);
        ring.scale.setScalar(0.7 + (0.5 + S.lit.power * 0.5) * (1 - (1 - k) ** 3));
        ring.material.opacity = (1 - k) * 0.95;
        if (k >= 1) {
          S.lit = null;
          beam.visible = ring.visible = false;
        }
      }
    },
    /** For tests / stats. */
    get forks() {
      return S.fork.length;
    },
    /** Where the step numbers lie now ({x, y, z, r} in the world): no pin in front of them. */
    get badges() {
      return S.badges;
    },
    get reach() {
      return S.tiles.map((r) => ({ id: r.tile.id, steps: r.steps }));
    },
    dispose() {
      forks.dispose();
      for (const m of [mesh, arrow, forks, beam, ring]) {
        m.removeFromParent();
        m.geometry.dispose();
        m.material.dispose();
      }
      tex.dispose();
    },
  };
}
