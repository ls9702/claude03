// The giant roulette over the board: a white disc tilted in perspective, a rainbow ring 1–10 with fat white numerals (upright at
// the near side, where the pointer is), tapered dark ticks, a faceted knob, rim posts and a white ball on a flexible stick whose
// tip is flicked by every passing post. Own little scene, rendered by the board's renderer into a scissored viewport on top of the
// board (one WebGL context, ≤ 12 draw calls, ≈ 2.8k triangles).
//
//   const rl = createRoulette3D({ onTick: (speed 0..1) => {} });
//   await rl.spin(7, { target: 7 });    // real deceleration, stops on the server's value, a small settle at the end
//   rl.highlight(true);                 // the winning segment glows and the camera pushes in
//   rl.setLimit({ min: 6, max: 10 });   // roulette cards: the segments read 6 6 7 7 8 8 9 9 10 10 (null = 1 … 10)
//   rl.setLimit({ rush: true });        // 월급날 직행: every segment reads 월급날
//   rl.setAim({ cell: 7, reach: [0, …], pick: 7 }); // 실력 룰렛: the segments a roll can land on stay lit, the aimed one is framed
//   rl.setPull(0..1); rl.setAsk('돌려요!'); // pull ball + speech pill while it waits for my tap
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { colored, mat4 as M } from './geo.js';
import { ROULETTE_COLORS, FONT_IMPACT, FONT_DISPLAY, COLORS, fontsReady, mixHex } from '../shared/theme.js';
import { wheelFaces, wheelSegment } from '../shared/roulette.js';
import { ROULETTE_SEGMENTS, rouletteTargetAngle, rouletteRestAngle, rouletteValueAt, clamp, lerp, smoothstep } from './math.js';

export { ROULETTE_COLORS };

const TAU = Math.PI * 2;
const SEG = TAU / ROULETTE_SEGMENTS;
/** Radii in disc units (disc = 1): coloured ring from…to, height of the disc's top. */
const RING = { r0: 0.655, r1: 0.945 };
const TOP = 0.06;
/** Angle (screen CCW from +x) of the middle of number v on the unturned wheel: 1 starts right after the pointer (bottom). */
const midAngle = (v) => -Math.PI / 2 + (v - 0.5) * SEG;
const TEX = 1024;

/**
 * Wheel progress at spin time k ∈ [0, 1]: a short spin-up, then friction — the speed falls linearly to almost nothing, so the
 * last posts click by one at a time. Monotonic, 0 → 1.
 */
export function spinProgress(k) {
  const q = clamp(k, 0, 1);
  const up = 0.06; // spin-up share
  // v(q) = q/up for q < up, then ((1 − q)/(1 − up))^1.55
  const p = 1.55;
  const A = up / 2;
  const B = (1 - up) / (p + 1);
  if (q < up) return (q * q) / (2 * up) / (A + B);
  return (A + B * (1 - ((1 - q) / (1 - up)) ** (p + 1))) / (A + B);
}

/** Bill green → payday red for the 월급날 직행 wheel: every segment leads there. */
const RUSH_COLORS = ['#e8202a', '#ff6a3d'];

/** `faces` = what the ten segments read (shared/roulette.js `wheelFaces`); `rush` (월급날 직행) = 월급날 on every one. */
function paintFace(ctx, faces, { rush = false } = {}) {
  const R = TEX / 2;
  ctx.clearRect(0, 0, TEX, TEX);
  ctx.save();
  ctx.translate(R, R);
  // white inner disc with a soft dish shading
  const g = ctx.createRadialGradient(0, 0, R * 0.2, 0, 0, R * RING.r0);
  g.addColorStop(0, '#dfe0e6');
  g.addColorStop(0.35, '#f3f3f6');
  g.addColorStop(1, '#ffffff');
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(0, 0, R, 0, TAU);
  ctx.fill();
  for (let v = 1; v <= ROULETTE_SEGMENTS; v++) {
    const a = midAngle(v);
    ctx.beginPath();
    ctx.arc(0, 0, R * RING.r1, -(a + SEG / 2) - 0.004, -(a - SEG / 2) + 0.004);
    ctx.arc(0, 0, R * RING.r0, -(a - SEG / 2) + 0.004, -(a + SEG / 2) - 0.004, true);
    ctx.closePath();
    ctx.fillStyle = rush ? RUSH_COLORS[v % 2] : ROULETTE_COLORS[v - 1];
    ctx.fill();
  }
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, R * RING.r0, 0, TAU);
  ctx.fill();
  // contact shade of the white rim on the ring and of the ring on the inner disc
  for (const [r, w, c] of [[RING.r1 - 0.008, 0.02, 'rgba(40,20,60,0.16)'], [RING.r0 - 0.006, 0.014, 'rgba(60,50,90,0.14)']]) {
    ctx.beginPath();
    ctx.arc(0, 0, R * r, 0, TAU);
    ctx.lineWidth = R * w;
    ctx.strokeStyle = c;
    ctx.stroke();
  }
  // numerals: their feet point outwards → upright at the near side
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  for (let v = 1; v <= ROULETTE_SEGMENTS; v++) {
    const a = midAngle(v);
    const r = R * (RING.r0 + RING.r1) * 0.5;
    ctx.save();
    ctx.translate(Math.cos(a) * r, -Math.sin(a) * r);
    ctx.rotate(Math.atan2(-Math.cos(a), -Math.sin(a)));
    if (rush) {
      ctx.fillStyle = '#ffffff';
      ctx.font = `400 ${Math.round(R * 0.15)}px ${FONT_DISPLAY}`;
      ctx.fillText('월급날', 0, R * 0.055);
      ctx.restore();
      continue;
    }
    const n = faces[v - 1];
    const marked = n === 6 || n === 9; // a turned wheel shows them upside down: the bar under them tells which way is up
    const px = Math.round(R * (marked ? 0.255 : 0.29));
    ctx.font = `400 ${px}px ${FONT_IMPACT}`;
    ctx.scale(n === 10 ? 0.92 : 1.06, 1);
    const m = ctx.measureText(String(n));
    const h = m.actualBoundingBoxAscent - m.actualBoundingBoxDescent;
    const y = h / 2 - (marked ? R * 0.02 : 0);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(String(n), 0, y);
    if (marked) {
      ctx.beginPath();
      ctx.roundRect(-R * 0.07, y + R * 0.024, R * 0.14, R * 0.027, R * 0.0135);
      ctx.fill();
    }
    ctx.restore();
  }
  ctx.restore();
}

/** Flat ring sector centred on the pointer side (+z). */
function sectorGeometry(r0, r1, span, n = 10) {
  const pos = [];
  for (let i = 0; i < n; i++) {
    const [a, b] = [i, i + 1].map((k) => -Math.PI / 2 - span / 2 + (span * k) / n);
    const p = (r, t) => [Math.cos(t) * r, 0, -Math.sin(t) * r];
    pos.push(...p(r0, a), ...p(r1, a), ...p(r1, b), ...p(r0, a), ...p(r1, b), ...p(r0, b));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  return g;
}

/** Tapered bar on the disc (tick): wide outside, narrow inside. */
function tickGeometry(v) {
  const g = new THREE.BoxGeometry(1, 1, 1).toNonIndexed();
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const out = p.getX(i) > 0;
    p.setXYZ(i, out ? 0.615 : 0.4, p.getY(i) > 0 ? 0.03 : 0, p.getZ(i) * (out ? 0.052 : 0.02));
  }
  g.computeVertexNormals();
  g.deleteAttribute('uv');
  return colored(g, mixHex(ROULETTE_COLORS[v - 1], '#1c1026', 0.72), M(0, TOP, 0, 0, midAngle(v), 0));
}

const flat = (g) => {
  const n = g.index ? g.toNonIndexed() : g;
  n.computeVertexNormals();
  return n;
};

function wheelGeometry() {
  const white = '#ffffff';
  const parts = [
    // body: rounded lip, side wall, underside
    colored(new THREE.LatheGeometry([[0.9, -0.09], [0.985, -0.08], [1.012, -0.045], [1.012, 0.035], [1.0, 0.07], [0.975, 0.078], [0.955, 0.07], [0.947, TOP - 0.004]].map(([x, y]) => new THREE.Vector2(x, y)), 72), white),
    // knob: 12 flat facets under a round flat top
    colored(flat(new THREE.LatheGeometry([[0.262, TOP], [0.25, TOP + 0.05], [0.232, TOP + 0.3]].map(([x, y]) => new THREE.Vector2(x, y)), 12)), '#e9e9ee'),
    colored(new THREE.LatheGeometry([[0.236, TOP + 0.292], [0.226, TOP + 0.325], [0.2, TOP + 0.336], [0, TOP + 0.338]].map(([x, y]) => new THREE.Vector2(x, y)), 36), white),
  ];
  for (let i = 0; i < ROULETTE_SEGMENTS; i++) {
    const a = -Math.PI / 2 + i * SEG;
    const [x, z] = [Math.cos(a) * 0.985, -Math.sin(a) * 0.985];
    parts.push(colored(new THREE.CylinderGeometry(0.017, 0.02, 0.09, 8, 1, true), white, M(x, 0.115, z)));
    parts.push(colored(new THREE.SphereGeometry(0.022, 8, 5), white, M(x, 0.165, z)));
    parts.push(tickGeometry(i + 1));
  }
  const bare = parts.map((g) => {
    const n = g.index ? g.toNonIndexed() : g;
    for (const k of Object.keys(n.attributes)) if (!['position', 'normal', 'color'].includes(k)) n.deleteAttribute(k);
    return n;
  });
  const out = mergeGeometries(bare, false);
  for (const p of [...parts, ...bare]) p.dispose();
  return out;
}

// ---- the flexible stick: a thin tube along a quadratic curve from the ball to the rim, rewritten when it bends
const STICK = { rings: 9, sides: 6 };
function stickMesh(material) {
  const n = STICK.rings * STICK.sides;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).fill(1), 3));
  const idx = [];
  for (let i = 0; i + 1 < STICK.rings; i++)
    for (let k = 0; k < STICK.sides; k++) {
      const [a, b] = [i * STICK.sides + k, i * STICK.sides + ((k + 1) % STICK.sides)];
      idx.push(a, b, a + STICK.sides, b, b + STICK.sides, a + STICK.sides);
    }
  g.setIndex(idx);
  const mesh = new THREE.Mesh(g, material);
  mesh.frustumCulled = false;
  return mesh;
}

function pillTexture(text) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 200;
  const ctx = c.getContext('2d');
  const paint = () => {
    ctx.clearRect(0, 0, 512, 200);
    ctx.fillStyle = COLORS.sel;
    ctx.strokeStyle = COLORS.dark;
    ctx.lineWidth = 12;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.roundRect(14, 14, 440, 150, 75);
    ctx.moveTo(420, 120);
    ctx.lineTo(500, 168);
    ctx.lineTo(380, 158);
    ctx.stroke();
    ctx.fill();
    ctx.fillStyle = COLORS.ink;
    ctx.font = `400 92px ${FONT_DISPLAY}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 234, 94);
  };
  paint();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return { tex, paint };
}

/** 「목표 7」 on a little flag; its pole stands on the aimed segment. */
function flagTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 192;
  const ctx = c.getContext('2d');
  const paint = (text) => {
    ctx.clearRect(0, 0, 256, 192);
    ctx.lineJoin = ctx.lineCap = 'round';
    ctx.strokeStyle = COLORS.dark;
    ctx.beginPath();
    ctx.moveTo(128, 100);
    ctx.lineTo(128, 182);
    ctx.lineWidth = 20;
    ctx.stroke();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 9;
    ctx.stroke();
    ctx.beginPath();
    ctx.roundRect(10, 10, 236, 100, 30);
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = COLORS.dark;
    ctx.lineWidth = 12;
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = COLORS.ink;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `400 62px ${FONT_DISPLAY}`;
    ctx.fillText(text, 128, 64, 212);
  };
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return { tex, paint };
}

function shadowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 36, 64, 64, 64);
  g.addColorStop(0, 'rgba(20,14,30,0.42)');
  g.addColorStop(0.55, 'rgba(20,14,30,0.26)');
  g.addColorStop(1, 'rgba(20,14,30,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

const TILT = 0.62; // angle between the view direction and the disc's normal (≈ 35°)
const VIEW = { dist: 5.05, fov: 27, at: [0, 0, 0.29] };

export function createRoulette3D({ onTick = null, anisotropy = 4 } = {}) {
  const still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches; // no idle sway / ball nudges
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffffff, 0xc9c6dc, 2.35));
  const sun = new THREE.DirectionalLight(0xffffff, 1.25);
  sun.position.set(-2.4, 5, 2.2);
  scene.add(sun);
  const camera = new THREE.PerspectiveCamera(VIEW.fov, 1, 0.1, 30);

  const vc = new THREE.MeshLambertMaterial({ vertexColors: true });
  const basic = (o) => new THREE.MeshBasicMaterial({ toneMapped: false, ...o });

  const shadowTex = shadowTexture();
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(2.75, 2.75), basic({ map: shadowTex, transparent: true, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.set(0.05, -0.3, 0.2);
  shadow.renderOrder = -1;
  scene.add(shadow);

  const root = new THREE.Group(); // idle sway
  scene.add(root);
  const wheel = new THREE.Group();
  root.add(wheel);
  wheel.add(new THREE.Mesh(wheelGeometry(), vc));
  const faceCanvas = document.createElement('canvas');
  faceCanvas.width = faceCanvas.height = TEX;
  const faceCtx = faceCanvas.getContext('2d');
  const faceTex = new THREE.CanvasTexture(faceCanvas);
  faceTex.colorSpace = THREE.SRGBColorSpace;
  faceTex.anisotropy = anisotropy;
  let limit = null;
  const repaint = () => {
    paintFace(faceCtx, wheelFaces(limit), { rush: !!limit?.rush });
    faceTex.needsUpdate = true;
  };
  repaint();
  const face = new THREE.Mesh(new THREE.CircleGeometry(0.95, 64), basic({ map: faceTex }));
  {
    // planar mapping of the whole disc (radius 1 = texture edge), lying flat
    const uv = face.geometry.attributes.uv;
    const p = face.geometry.attributes.position;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.5 + p.getX(i) / 2, 0.5 + p.getY(i) / 2);
    face.geometry.rotateX(-Math.PI / 2);
  }
  face.position.y = TOP;
  wheel.add(face);

  // glow of the winning number (fills the segment at the pointer) and the outline of the aimed one
  const glow = new THREE.Mesh(sectorGeometry(RING.r0, RING.r1, SEG), basic({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }));
  glow.position.y = TOP + 0.004;
  glow.visible = false;
  wheel.add(glow);
  // … white on a dark edge, so it shows on every colour; it floats a little over the disc
  const frame = (grow) => {
    const w = 0.022 + grow;
    const parts = [sectorGeometry(RING.r1 - w, RING.r1 + 0.012 + grow, SEG + grow), sectorGeometry(RING.r0 - 0.012 - grow, RING.r0 + w, SEG + grow)];
    for (const s of [-1, 1]) {
      const g = sectorGeometry(RING.r0, RING.r1, 0.034 + grow * 2, 1);
      g.rotateY((s * (SEG - 0.034)) / 2);
      parts.push(g);
    }
    const out = mergeGeometries(parts);
    for (const g of parts) g.dispose();
    return out;
  };
  const aim = new THREE.Group();
  const aimEdge = new THREE.Mesh(frame(0.018), basic({ color: COLORS.dark, side: THREE.DoubleSide }));
  const aimLine = new THREE.Mesh(frame(0), basic({ color: 0xffffff, side: THREE.DoubleSide }));
  aimLine.position.y = 0.004;
  aim.add(aimEdge, aimLine);
  aim.position.y = TOP + 0.02;
  aim.visible = false;
  wheel.add(aim);
  const flagTex = flagTexture();
  const flag = new THREE.Sprite(new THREE.SpriteMaterial({ map: flagTex.tex, transparent: true, depthTest: false, toneMapped: false }));
  flag.center.set(0.5, 0.05);
  flag.scale.set(0.5, 0.375, 1);
  flag.position.set(0, 0.02, 0.86); // (the group turns with the wheel; sector angles count from the pointer side)
  flag.renderOrder = 6;
  flag.visible = false;
  aim.add(flag);
  // while the needle moves: the segments it cannot reach are in the shade (one mesh, alpha per vertex)
  const SHADE_N = 6;
  const shadeGeo = mergeGeometries(Array.from({ length: ROULETTE_SEGMENTS }, (_, i) => sectorGeometry(RING.r0, RING.r1, SEG, SHADE_N).rotateY(midAngle(i + 1) + Math.PI / 2)));
  shadeGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(shadeGeo.attributes.position.count * 4), 4));
  const shade = new THREE.Mesh(shadeGeo, basic({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
  shade.position.y = TOP + 0.003;
  shade.visible = false;
  wheel.add(shade);
  /** Frame segment `cell` (1 … 10), flag text or none. */
  function mark(cell, text = '') {
    aim.visible = Number.isFinite(cell);
    if (!aim.visible) return;
    aim.rotation.y = midAngle(cell) + Math.PI / 2;
    flag.visible = !!text;
    if (text && flag.userData.text !== text) {
      flag.userData.text = text;
      flagTex.paint(text);
      flagTex.tex.needsUpdate = true;
    }
  }
  function shadeSegments(reach) {
    shade.visible = Array.isArray(reach);
    if (!shade.visible) return;
    const c = shadeGeo.attributes.color;
    const per = SHADE_N * 6;
    for (let i = 0; i < c.count; i++) c.setXYZW(i, 0.1, 0.07, 0.14, reach[Math.floor(i / per)] > 0 ? 0 : 0.66);
    c.needsUpdate = true;
  }

  // pull ball + stick + small tip ball at the pointer
  const BALL = { x: 0.1, y: 0.02, z: 1.4, r: 0.145 };
  const TIP = { x: 0, y: 0.155, z: 1.03 };
  const ball = new THREE.Mesh(new THREE.SphereGeometry(BALL.r, 24, 16), new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0x1a1a22 }));
  scene.add(ball);
  const tipBall = new THREE.Mesh(new THREE.SphereGeometry(0.032, 10, 8), ball.material);
  scene.add(tipBall);
  const stick = stickMesh(vc);
  scene.add(stick);

  const pill = { mesh: null, tex: null, text: '', k: 0 };

  const S = { angle: rouletteRestAngle(1), anim: null, t: 0, bend: 0, bendV: 0, lastPost: 0, pull: 0, pullShown: 0, pullV: 0, hot: 0, hotWanted: false, waiting: false, settle: null };
  S.lastPost = Math.floor(S.angle / SEG);
  wheel.rotation.y = -S.angle;

  fontsReady({ text: '0123456789돌려요!월급날목표 ' }).then(() => {
    if (S.disposed) return;
    repaint();
    if (pill.tex) {
      pill.tex.paint();
      pill.tex.tex.needsUpdate = true;
    }
  });

  const v0 = new THREE.Vector3();
  const v1 = new THREE.Vector3();
  const v2 = new THREE.Vector3();
  const tan = new THREE.Vector3();
  const side = new THREE.Vector3();
  const upv = new THREE.Vector3();
  function placeStick() {
    ball.position.set(BALL.x + S.bend * 0.05, BALL.y - S.pullShown * 0.06, BALL.z + S.pullShown * 0.34);
    const tip = v2.set(TIP.x + S.bend * 0.085, TIP.y + S.pullShown * 0.02, TIP.z + S.pullShown * 0.035);
    tipBall.position.copy(tip);
    v0.copy(ball.position).add(v1.set(-0.01, BALL.r * 0.8, -BALL.r * 0.45));
    // control point: the stick leaves the ball upwards and curves over to the rim
    const cx = 0.135 + S.bend * 0.1;
    const p = stick.geometry.attributes.position;
    const nr = stick.geometry.attributes.normal;
    const [ax, ay, az] = [v0.x, v0.y, v0.z];
    const [bx, by, bz] = [cx, 0.25, 1.2 + S.pullShown * 0.12];
    for (let i = 0; i < STICK.rings; i++) {
      const t = i / (STICK.rings - 1);
      const u = 1 - t;
      const x = u * u * ax + 2 * u * t * bx + t * t * tip.x;
      const y = u * u * ay + 2 * u * t * by + t * t * tip.y;
      const z = u * u * az + 2 * u * t * bz + t * t * tip.z;
      tan.set(2 * u * (bx - ax) + 2 * t * (tip.x - bx), 2 * u * (by - ay) + 2 * t * (tip.y - by), 2 * u * (bz - az) + 2 * t * (tip.z - bz)).normalize();
      side.set(1, 0, 0).addScaledVector(tan, -tan.x).normalize();
      upv.crossVectors(tan, side);
      const r = lerp(0.024, 0.014, t);
      for (let k = 0; k < STICK.sides; k++) {
        const a = (k / STICK.sides) * TAU;
        const [c, s] = [Math.cos(a), Math.sin(a)];
        const nx = side.x * c + upv.x * s;
        const ny = side.y * c + upv.y * s;
        const nz = side.z * c + upv.z * s;
        const j = i * STICK.sides + k;
        p.setXYZ(j, x + nx * r, y + ny * r, z + nz * r);
        nr.setXYZ(j, nx, ny, nz);
      }
    }
    p.needsUpdate = true;
    nr.needsUpdate = true;
  }

  function placeCamera() {
    const z = smoothstep(0, 1, S.hot);
    const [tx, ty, tz] = [0, lerp(VIEW.at[1], 0.02, z), lerp(VIEW.at[2], 0.42, z)];
    const d = lerp(VIEW.dist, 3.75, z);
    const a = lerp(TILT, TILT - 0.06, z);
    camera.position.set(tx, ty + Math.cos(a) * d, tz + Math.sin(a) * d);
    camera.up.set(0, 1, 0);
    camera.lookAt(tx, ty, tz);
  }

  const setAngle = (a) => {
    S.angle = a;
    wheel.rotation.y = -a;
  };

  function finish() {
    const an = S.anim;
    if (!an) return;
    setAngle(an.to);
    S.lastPost = Math.floor(S.angle / SEG);
    S.anim = null;
    S.settle = { t: 0, at: an.to };
    an.resolve();
  }

  placeStick();
  placeCamera();

  return {
    scene,
    camera,
    get spinning() {
      return !!S.anim;
    },
    get angle() {
      return S.angle;
    },
    /** A roulette card prints its numbers on the segments: {min, max} | {exact} | null (the usual 1 … 10). */
    setLimit(next) {
      const norm = next?.rush ? { rush: true } : next && (Number.isFinite(next.exact) || (next.min ?? 1) > 1 || (next.max ?? ROULETTE_SEGMENTS) < ROULETTE_SEGMENTS) ? { min: next.min, max: next.max, exact: next.exact } : null;
      if (JSON.stringify(norm) === JSON.stringify(limit)) return;
      limit = norm;
      repaint();
    },
    /** The aim panel is open: what it points at (rouletteStage.setAim); null = closed. No 「돌려요!」 meanwhile. */
    setAim(next) {
      S.aiming = !!next;
      mark(next?.cell ?? null, next?.pick ? `목표 ${next.pick}` : '');
      shadeSegments(next?.reach);
    },
    /** The wheel waits for my pull: speech pill beside the ball (null = off). */
    setAsk(text) {
      S.waiting = !!text;
      if (!text || pill.text === text) return;
      pill.text = text;
      if (!pill.mesh) {
        pill.tex = pillTexture(text);
        pill.mesh = new THREE.Sprite(new THREE.SpriteMaterial({ map: pill.tex.tex, transparent: true, depthTest: false, toneMapped: false }));
        pill.mesh.center.set(0.95, 0.12);
        pill.mesh.renderOrder = 5;
        pill.mesh.position.set(BALL.x - BALL.r * 1.05, BALL.y + 0.05, BALL.z);
        scene.add(pill.mesh);
      }
    },
    /** The speech pill of a small dial is drawn bigger: its two words stay readable. */
    setPillScale(k) {
      pill.big = k;
    },
    /** 0..1 while the player pulls the ball. */
    setPull(k) {
      S.pull = clamp(k, 0, 1);
    },
    /** Glow + push-in on the number at the pointer. */
    highlight(on) {
      S.hotWanted = !!on;
      if (on) glow.rotation.y = midAngle(rouletteValueAt(S.angle)) + Math.PI / 2;
      if (on) S.waiting = false;
      else if (!S.aiming) mark(null); // the next roulette: last time's 「목표 7」 is history
    },
    /** Spin to `value`; resolves when the wheel stops (at once when instant). */
    spin(value, { instant = false, duration = 2.5, turns = 4, target = null } = {}) {
      if (S.anim) finish();
      S.settle = null;
      S.hotWanted = false;
      S.waiting = false;
      S.aiming = false;
      shadeSegments(null);
      mark(Number.isFinite(target) ? wheelSegment(target, limit) : null, `목표 ${target}`);
      // (a segment that shows the number: the aimed one when it was hit)
      const to = rouletteTargetAngle(S.angle, wheelSegment(value, limit, aim.visible && target === value ? 0 : Math.random()), turns, Math.random() * 1.7 - 0.85);
      if (instant) {
        setAngle(to);
        S.lastPost = Math.floor(S.angle / SEG);
        return Promise.resolve();
      }
      return new Promise((resolve) => {
        const pull = S.pull > 0.3 ? 0.05 : 0.26; // already pulled by the player → it goes at once
        S.anim = { t: 0, from: S.angle, to, dur: duration, pull, resolve };
        S.pull = 0;
        setTimeout(() => S.anim?.resolve === resolve && finish(), (duration + pull + 1.5) * 1000);
      });
    },
    update(dt) {
      S.t += dt;
      const an = S.anim;
      let pullWanted = S.pull;
      let speed = 0;
      if (an) {
        an.t += dt;
        if (an.t < an.pull) pullWanted = Math.max(S.pullShown, (an.t / an.pull) * 0.45); // (a short tug: under the big wheel stands the acting pin with its name)
        else {
          pullWanted = 0;
          const k = clamp((an.t - an.pull) / an.dur, 0, 1);
          const a = an.from + (an.to - an.from) * spinProgress(k);
          speed = dt > 0 ? (a - S.angle) / dt : 0;
          setAngle(a);
          const post = Math.floor(a / SEG);
          if (post !== S.lastPost) {
            // a post flicks the tip and lets go; many posts per frame = one tick
            S.lastPost = post;
            const v = clamp(speed / 14, 0.12, 1);
            S.bendV += 9 + 10 * v;
            onTick?.(v);
          }
          if (k >= 1) finish();
        }
      } else if (S.settle) {
        // the wheel rocks once against the stick before it rests
        S.settle.t += dt;
        const q = S.settle.t / 0.5;
        const off = q >= 1 ? 0 : Math.sin(q * Math.PI * 2) * (1 - q) * 0.035;
        wheel.rotation.y = -(S.settle.at + off);
        if (q >= 1) S.settle = null;
      }
      // stick: damped spring; before it is flicked the next post pushes it along
      const frac = S.angle / SEG - Math.floor(S.angle / SEG);
      const push = an && an.t > an.pull && speed < 5 ? smoothstep(0.72, 1, frac) * 0.9 : 0;
      // (both springs in small steps: with the long frames of a slow device they would swing up and throw the ball over the pin below)
      const steps = Math.max(1, Math.ceil(dt / 0.012));
      const h = dt / steps;
      for (let i = 0; i < steps; i++) {
        S.bendV += (-(S.bend - push) * 420 - S.bendV * 16) * h;
        S.bend = clamp(S.bend + S.bendV * h, -1.2, 1.2);
        // ball pull follows with a snappy spring
        S.pullV += ((pullWanted - S.pullShown) * 380 - S.pullV * 22) * h;
        S.pullShown = clamp(S.pullShown + S.pullV * h, -0.6, 1.15);
      }
      const idle = !an && S.waiting && !S.aiming;
      const nudge = idle && !still ? Math.max(0, Math.sin(S.t * 2.6)) : 0;
      if (idle && S.pull < 0.02) S.pullShown = lerp(S.pullShown, nudge * 0.42, 1 - Math.exp(-dt * 14));
      root.rotation.x = idle && !still ? Math.sin(S.t * 1.7) * 0.012 : 0;
      root.position.y = idle && !still ? Math.sin(S.t * 1.7) * 0.012 : 0;
      placeStick();
      // glow + push-in
      S.hot += ((S.hotWanted ? 1 : 0) - S.hot) * (1 - Math.exp(-dt * 9));
      if (S.hot < 0.002) S.hot = 0;
      glow.visible = S.hot > 0;
      glow.material.opacity = S.hot * (0.26 + 0.24 * Math.sin(S.t * 11));
      placeCamera();
      if (pill.mesh) {
        pill.k += ((S.waiting && !S.aiming ? 1 : 0) - pill.k) * (1 - Math.exp(-dt * 14));
        pill.mesh.visible = pill.k > 0.02;
        const s = 0.62 * (pill.big ?? 1) * pill.k * (still ? 1 : 1 + 0.05 * Math.sin(S.t * 5.2));
        pill.mesh.scale.set(s, (s * 200) / 512, 1);
      }
    },
    dispose() {
      S.disposed = true;
      scene.traverse((o) => {
        o.geometry?.dispose();
        o.material?.map?.dispose();
        o.material?.dispose();
      });
    },
  };
}
