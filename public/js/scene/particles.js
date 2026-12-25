// Bursts of little solid things flying around the pieces: coins that spin and bounce, hearts, stars, drops, confetti, dust puffs —
// one instanced draw call per burst — plus the grumpy rain cloud for bad news and the confetti cannons.
import * as THREE from 'three';

/** Particle kind for a landed tile type. */
export const BURST_FOR_TILE = { money: 'coin', heart: 'heart', loss: 'drop', event: 'star', card: 'star', job: 'star', treasure: 'coin', house: 'coin', shop: 'star', stop: 'star', goal: 'confetti', merge: 'star', hunt: 'star', weed: 'leaf', salary: 'coin', contest: 'star', auction: 'coin', habit: 'star', pass: 'star' };

/** Coins of a money burst: a handful for small change, a shower for a fortune (만원). */
export const coinCount = (amount) => Math.round(Math.min(46, 5 + Math.sqrt(Math.abs(Number(amount) || 0)) * 1.9));

const COLORS = {
  confetti: ['#ff3b30', '#ffd400', '#1f8cff', '#23b35c', '#f268dc', '#8b2fd0', '#ff8a00'],
  coin: ['#ffc21a', '#ffd34d'],
  heart: ['#ff4f9a', '#f268dc', '#ff7ab8'],
  star: ['#ffd400', '#ffe76b', '#fff6c2'],
  drop: ['#5aa9f5', '#86c5ff'],
  puff: ['#ffffff', '#f3ead8'],
  leaf: ['#5cc13b', '#8bdc4f', '#3a9d35'],
  spark: ['#ffffff', '#9fe3ff', '#fff6a8'],
};
/** Physics per kind: gravity, drag, spin (rad / s), bounce, base size. */
const KIND = {
  coin: { g: 11, drag: 0.4, spin: 11, bounce: 0.42, size: 0.36 },
  heart: { g: -0.6, drag: 1.6, spin: 1.4, bounce: 0, size: 0.4, upright: true },
  star: { g: 6, drag: 1, spin: 5, bounce: 0.2, size: 0.38 },
  drop: { g: 9, drag: 0.3, spin: 0, bounce: 0, size: 0.24, upright: true },
  confetti: { g: 3.4, drag: 1.7, spin: 9, bounce: 0, size: 0.24 },
  puff: { g: -0.7, drag: 3.4, spin: 1, bounce: 0, size: 0.42, grow: true },
  leaf: { g: 3, drag: 1.7, spin: 6, bounce: 0, size: 0.3 },
  spark: { g: 0.5, drag: 1.4, spin: 3, bounce: 0, size: 0.24 },
};

const geoCache = new Map();
function shape(points, depth) {
  const s = new THREE.Shape();
  points.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y)));
  s.closePath();
  return new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false, steps: 1 }).translate(0, 0, -depth / 2);
}
function geometryOf(kind) {
  if (geoCache.has(kind)) return geoCache.get(kind);
  let g;
  if (kind === 'coin') g = new THREE.CylinderGeometry(0.5, 0.5, 0.14, 12).rotateX(Math.PI / 2);
  else if (kind === 'heart') {
    const pts = [];
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      pts.push([(16 * Math.sin(a) ** 3) / 32, (13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a)) / 32]);
    }
    g = shape(pts, 0.22);
  } else if (kind === 'star' || kind === 'spark') {
    const n = kind === 'star' ? 5 : 4;
    g = shape(Array.from({ length: n * 2 }, (_, i) => {
      const r = i % 2 ? (n === 5 ? 0.24 : 0.14) : 0.52;
      const a = (i / (n * 2)) * Math.PI * 2 + Math.PI / 2;
      return [Math.cos(a) * r, Math.sin(a) * r];
    }), n === 5 ? 0.18 : 0.06);
  } else if (kind === 'drop') g = new THREE.ConeGeometry(0.34, 1, 7).translate(0, 0.1, 0);
  else if (kind === 'puff') g = new THREE.IcosahedronGeometry(0.5, 1);
  else if (kind === 'leaf') g = shape([[0, 0.5], [0.22, 0.12], [0.16, -0.3], [0, -0.5], [-0.16, -0.3], [-0.22, 0.12]], 0.04);
  else g = new THREE.PlaneGeometry(1, 0.62);
  geoCache.set(kind, g);
  return g;
}
const lit = new THREE.MeshLambertMaterial({ emissive: 0x3a2f20 });
const flat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, toneMapped: false });
const soft = new THREE.MeshLambertMaterial({ transparent: true, opacity: 0.85, depthWrite: false, emissive: 0x555555 });
const materialOf = (kind) => (kind === 'confetti' || kind === 'spark' || kind === 'leaf' ? flat : kind === 'puff' ? soft : lit);

const m4 = new THREE.Matrix4();
const q = new THREE.Quaternion();
const e = new THREE.Euler();
const p3 = new THREE.Vector3();
const s3 = new THREE.Vector3();
const col = new THREE.Color();

export function createParticles(scene) {
  const bursts = [];
  const clouds = [];
  let cloudGeo = null;
  const drop = (b) => {
    b.mesh.removeFromParent();
    b.mesh.dispose(); // instance buffers; geometry + material are shared
    const i = bursts.indexOf(b);
    if (i >= 0) bursts.splice(i, 1);
  };
  const api = {
    /**
     * Burst of `count` things of `kind` from world position p. `dir` {x, y, z} aims it (cannon), else all around upwards.
     */
    burst(kind, p, count = 18, { up = 3.6, spread = 1.8, life = 1.1, size = null, dir = null, floor = 0.34, delay = 0 } = {}) {
      if (!(count > 0)) return;
      const K = KIND[kind] ?? KIND.star;
      const n = Math.min(120, Math.round(count));
      const mesh = new THREE.InstancedMesh(geometryOf(KIND[kind] ? kind : 'star'), materialOf(kind), n);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.renderOrder = 12;
      const colors = COLORS[kind] ?? COLORS.star;
      const parts = Array.from({ length: n }, (_, i) => {
        const a = Math.random() * Math.PI * 2;
        const r = Math.sqrt(Math.random()) * spread;
        const k = 0.55 + Math.random() * 0.6;
        mesh.setColorAt(i, col.set(colors[i % colors.length]));
        return {
          x: p.x + Math.cos(a) * 0.15,
          y: p.y + 0.35,
          z: p.z + Math.sin(a) * 0.15,
          vx: (dir ? dir.x * k : 0) + Math.cos(a) * r,
          vy: dir ? dir.y * k + (Math.random() - 0.5) * spread : up * k,
          vz: (dir ? dir.z * k : 0) + Math.sin(a) * r,
          r1: Math.random() * 6.28,
          r2: Math.random() * 6.28,
          w: (0.6 + Math.random() * 0.8) * (Math.random() < 0.5 ? -1 : 1),
          s: 0.75 + Math.random() * 0.5,
        };
      });
      const b = { mesh, parts, K, t: -delay, life: kind === 'confetti' ? life * 1.9 : life, size: size ?? K.size, floor };
      mesh.visible = false;
      scene.add(mesh);
      bursts.push(b);
      if (bursts.length > 14) drop(bursts[0]);
    },
    /** Confetti cannons left and right of p, seen from the camera (`right` = its horizontal right axis). */
    cannons(p, right, count = 40, { reach = 2.6 } = {}) {
      for (const s of [-1, 1]) {
        const from = { x: p.x + right.x * reach * s, y: p.y, z: p.z + right.z * reach * s };
        api.burst('confetti', from, count, { dir: { x: -right.x * s * 2.6, y: 8.2, z: -right.z * s * 2.6 }, spread: 1.5, life: 1.25, delay: s > 0 ? 0.12 : 0 });
      }
    },
    /** A grey cloud raining on whoever stands at `anchor()` (→ {x, y, z} above the head) for `sec` seconds. */
    rain(anchor, { sec = 1.5, drops = 16 } = {}) {
      if (!cloudGeo) {
        cloudGeo = new THREE.IcosahedronGeometry(1, 2);
      }
      const mesh = new THREE.InstancedMesh(cloudGeo, new THREE.MeshLambertMaterial({ color: '#8f8aa8', emissive: 0x2a2838, transparent: true }), 5);
      [[0, 0.05, 0, 0.5], [-0.5, -0.05, 0.02, 0.36], [0.5, -0.04, 0, 0.38], [-0.24, 0.22, 0, 0.36], [0.26, 0.2, 0.02, 0.33]].forEach(([x, y, z, r], i) => mesh.setMatrixAt(i, m4.makeScale(r, r * 0.86, r).setPosition(x, y, z)));
      mesh.frustumCulled = false;
      mesh.renderOrder = 13;
      scene.add(mesh);
      clouds.push({ mesh, anchor, t: 0, sec, next: 0.15, gap: sec / Math.max(1, drops) });
    },
    update(dt) {
      for (const b of [...bursts]) {
        b.t += dt;
        if (b.t < 0) continue;
        b.mesh.visible = true;
        const { K } = b;
        const keep = Math.exp(-K.drag * dt);
        const k = b.t / b.life;
        if (k >= 1) {
          drop(b);
          continue;
        }
        const fade = K.grow ? (0.45 + k * 1.1) * (1 - k * k) : Math.min(1, b.t * 9) * (k > 0.7 ? 1 - (k - 0.7) / 0.3 : 1);
        b.parts.forEach((o, i) => {
          o.vx *= keep;
          o.vz *= keep;
          o.vy = o.vy * keep - K.g * dt;
          o.x += o.vx * dt;
          o.y += o.vy * dt;
          o.z += o.vz * dt;
          if (o.y < b.floor && o.vy < 0) {
            o.y = b.floor;
            o.vy *= -K.bounce;
            o.vx *= 0.6;
            o.vz *= 0.6;
          }
          const turn = b.t * K.spin * o.w;
          q.setFromEuler(K.upright ? e.set(0, o.r1 + turn, K.g < 0 ? Math.sin(b.t * 4 + o.r2) * 0.25 : 0) : e.set(o.r1 + turn, o.r2 + turn * 0.7, 0));
          const s = b.size * o.s * fade;
          b.mesh.setMatrixAt(i, m4.compose(p3.set(o.x, o.y, o.z), q, s3.set(s, s, s)));
        });
        b.mesh.instanceMatrix.needsUpdate = true;
      }
      for (const c of [...clouds]) {
        c.t += dt;
        const a = c.anchor();
        const k = c.t / c.sec;
        if (!a || k >= 1.15) {
          c.mesh.removeFromParent();
          c.mesh.material.dispose();
          c.mesh.dispose();
          clouds.splice(clouds.indexOf(c), 1);
          continue;
        }
        c.mesh.position.set(a.x, a.y + 0.5, a.z);
        c.mesh.scale.setScalar(Math.min(1, c.t * 6) * (k > 1 ? 1 - (k - 1) / 0.15 : 1));
        c.next -= dt;
        if (c.next <= 0 && k < 1) {
          c.next = c.gap * 3;
          api.burst('drop', { x: a.x, y: a.y - 0.1, z: a.z }, 3, { up: -1.5, spread: 1.1, life: 0.5 });
        }
      }
    },
    get count() {
      return bursts.length + clouds.length;
    },
    clear() {
      while (bursts.length) drop(bursts[0]);
      for (const c of clouds.splice(0)) {
        c.mesh.removeFromParent();
        c.mesh.material.dispose();
        c.mesh.dispose();
      }
    },
  };
  return api;
}
