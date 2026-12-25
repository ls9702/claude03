// 인생 갈림길: while the choice is open the three lanes light up on the board, the one under the cursor strongest (board3d `showFork`).
import * as THREE from 'three';

/** Flat ribbon along `points` ([{x, z}]) as a triangle strip: positions + indices. */
export function ribbonGeometry(points, { width = 1.9, y = 0.36 } = {}) {
  const pos = [];
  const idx = [];
  points.forEach((p, i) => {
    const a = points[Math.max(0, i - 1)];
    const b = points[Math.min(points.length - 1, i + 1)];
    const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    const nx = (-(b.z - a.z) / len) * (width / 2);
    const nz = ((b.x - a.x) / len) * (width / 2);
    pos.push(p.x + nx, y, p.z + nz, p.x - nx, y, p.z - nz);
    if (i) {
      const k = i * 2;
      idx.push(k - 2, k, k - 1, k - 1, k, k + 1);
    }
  });
  return { positions: pos, indices: idx };
}

/** Light of a lane at time `t` (s): the focused one pulses, the others glimmer in turn; opacity 0..1. */
export function laneLight(t, { focused = false, any = false, order = 0 } = {}) {
  if (focused) return 0.62 + 0.16 * Math.sin(t * 5);
  if (any) return 0;
  return 0.12 + 0.3 * Math.max(0, Math.sin(t * 2.4 - order * 2.1)) ** 2;
}

/**
 * @param {THREE.Scene} scene
 * @param {Record<string, {ribbon: {x: number, z: number}[]}>} routes  layout.era.routes
 * @returns {{focus: (id: string|null) => void, update: (dt: number) => void, dispose: () => void}}
 */
export function createForkLanes(scene, routes, { colors = {} } = {}) {
  const group = new THREE.Group();
  const lanes = Object.entries(routes).map(([id, r]) => {
    const g = ribbonGeometry(r.ribbon ?? []);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(g.positions, 3));
    geo.setIndex(g.indices);
    const color = new THREE.Color(colors[id] ?? '#ffffff').lerp(new THREE.Color('#ffffff'), 0.08);
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = 2;
    mesh.frustumCulled = false;
    group.add(mesh);
    return { id, mesh };
  });
  scene.add(group);
  let t = 0;
  let on = null;
  return {
    focus(id) {
      on = lanes.some((l) => l.id === id) ? id : null;
    },
    update(dt) {
      t += dt;
      lanes.forEach((l, i) => (l.mesh.material.opacity = laneLight(t, { focused: l.id === on, any: !!on, order: i })));
    },
    dispose() {
      scene.remove(group);
      for (const l of lanes) {
        l.mesh.geometry.dispose();
        l.mesh.material.dispose();
      }
    },
  };
}
