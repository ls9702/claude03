// Dev only: renders the title screen's town (public/assets/ui/title-town.webp, transparent sky) from our own 3D model kit + tile faces.
// The game never runs this; needs a Chromium through `playwright` (not a dependency of this repo).
//   node scripts/render-title-town.mjs [out.webp]          PLAYWRIGHT_DIR=<node_modules that has playwright>
// The page below is served by a throw-away game server (it imports /js/scene/kit.js and /js/ui/tileArt.js like the game does).
import { createRequire } from 'node:module';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { startServer } from '../server/index.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.resolve(process.argv[2] ?? path.join(ROOT, 'public/assets/ui/title-town.webp'));
const { chromium } = createRequire(path.join(process.env.PLAYWRIGHT_DIR ?? '/opt/node22/lib/node_modules', '/'))('playwright');

const SCENE = String.raw`
import * as THREE from 'three';
import { loadKit, mergeKit, kitInfo } from '/js/scene/kit.js';
import { faceImages, tileFace, drawTileFace } from '/js/ui/tileArt.js';
import { loadAssetIndex } from '/js/assets.js';
const W = 2560, H = 1100;
await Promise.all([loadKit(), loadAssetIndex()]); // (the tiles wear the delivered pictures)
const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
r.setSize(W, H, false); r.setClearColor(0, 0); document.body.append(r.domElement); r.domElement.style.width = '1280px';
r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0xaee2ff, 40, 112);
const cam = new THREE.PerspectiveCamera(33, W / H, 0.1, 300);
cam.position.set(0, 10.4, 23.5); cam.lookAt(0, 2.4, -14);
scene.add(new THREE.HemisphereLight(0xffffff, 0xc9d8a8, 1.75));
const sun = new THREE.DirectionalLight(0xfff3d6, 2.4); sun.position.set(-22, 34, 22); sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096); Object.assign(sun.shadow.camera, { left: -48, right: 48, top: 48, bottom: -48, near: 1, far: 140 }); sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.05; sun.target.position.set(0, 0, -14);
scene.add(sun, sun.target);
const lam = new THREE.MeshLambertMaterial({ vertexColors: true });
// ground: soft rolling (the far edge bends down), light strips
{
  const g = new THREE.PlaneGeometry(260, 170, 130, 85); g.rotateX(-Math.PI / 2); g.translate(0, 0, -55);
  const p = g.attributes.position; const col = []; const a = new THREE.Color('#8fdc58'), b = new THREE.Color('#7ccf49');
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i); p.setY(i, ground(x, z)); }
  g.computeVertexNormals();
  const cv = document.createElement('canvas'); cv.width = cv.height = 128; const c = cv.getContext('2d'); c.fillStyle = '#8ada54'; c.fillRect(0, 0, 128, 128); c.fillStyle = '#7ed04a'; c.fillRect(0, 0, 64, 64); c.fillRect(64, 64, 64, 64);
  const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(260 / 7, 170 / 7); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 16;
  const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ map: t })); m.receiveShadow = true; scene.add(m);
}
function ground(x, z) { const far = Math.max(0, -z - 34); return -far * far * 0.0011 + Math.max(0, Math.abs(x) - 15) * 0.055; }
// the road: an S that runs from the camera into the town
const path = new THREE.CatmullRomCurve3([[0.5, 24], [1.2, 14], [3.4, 6], [1.2, -1.5], [-5.6, -7], [-7.4, -13.5], [-1, -19], [7, -23.5], [9.2, -30], [3, -36], [-5, -42], [-9, -52]].map(([x, z]) => new THREE.Vector3(x, ground(x, z), z)));
const LEN = path.getLength(); const STEP = 2.62; const N = Math.floor(LEN / STEP);
const types = ['star:1', 'heart:1', 'star:2', 'job', 'thrill', 'star:3', 'unlucky', 'treasure', 'salary', 'heart:2', 'star:1', 'pass', 'star:2', 'house', 'unlucky', 'star:1', 'heart:1', 'card', 'star:3', 'thrill'];
const imgs = {}; await Promise.all([...new Set(types)].map(async (t) => { const f = tileFace(t); imgs[t] = { f, ...(await faceImages(f)) }; }));
const rr = (w, h, q) => { const s = new THREE.Shape(); const x = -w / 2, y = -h / 2; s.moveTo(x + q, y); s.lineTo(x + w - q, y); s.quadraticCurveTo(x + w, y, x + w, y + q); s.lineTo(x + w, y + h - q); s.quadraticCurveTo(x + w, y + h, x + w - q, y + h); s.lineTo(x + q, y + h); s.quadraticCurveTo(x, y + h, x, y + h - q); s.lineTo(x, y + q); s.quadraticCurveTo(x, y, x + q, y); return s; };
// white kerb ribbon
{
  const pts = 500, pos = [], idx = [], w = 1.78;
  for (let i = 0; i <= pts; i++) { const u = i / pts, q = path.getPointAt(u), t = path.getTangentAt(u), n = new THREE.Vector3(-t.z, 0, t.x).normalize(); pos.push(q.x + n.x * w, q.y + 0.16, q.z + n.z * w, q.x - n.x * w, q.y + 0.16, q.z - n.z * w); if (i < pts) { const k = i * 2; idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color: '#ffffff', side: THREE.DoubleSide, emissive: '#999999' })); scene.add(m);
}
for (let i = 0; i < N; i++) {
  const u = (i + 0.5) * STEP / LEN, q = path.getPointAt(u), t = path.getTangentAt(u); const type = types[i % types.length];
  const cv = document.createElement('canvas'); cv.width = cv.height = 512; drawTileFace(cv.getContext('2d'), imgs[type].f, 0, 0, 512, imgs[type]);
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 16;
  const g = new THREE.ExtrudeGeometry(rr(3.05, 2.36, 0.34), { depth: 0.14, bevelEnabled: false }); const uv = g.attributes.uv, ps = g.attributes.position;
  for (let k = 0; k < uv.count; k++) uv.setXY(k, ps.getX(k) / 3.05 + 0.5, ps.getY(k) / 2.36 + 0.5);
  const side = new THREE.MeshLambertMaterial({ color: '#e8e2f4' });
  const m = new THREE.Mesh(g, [new THREE.MeshLambertMaterial({ map: tex, emissive: '#ffffff', emissiveMap: tex, emissiveIntensity: 0.12 }), side]); m.rotation.set(-Math.PI / 2, 0, Math.atan2(-t.x, -t.z)); m.position.set(q.x, q.y + 0.17, q.z); m.receiveShadow = true; scene.add(m);
}
const items = []; const put = (id, x, z, yaw = 0, o = {}) => items.push({ id, x, y: ground(x, z) + (o.y ?? 0), z, yaw, ...o });
// near sides (low things, framing the road and the cast)
put('house-c', -12.5, 2.5, 0.75, { variant: 2 }); put('cottage-round', -16.4, 7.2, 0.9, { variant: 3 }); put('house-k', -17.6, -0.5, 0.7, { variant: 5 }); put('house-f', 12.8, 3.6, -0.8, { variant: 4 }); put('mushroom-house', 17.4, 7, -0.9); put('house-t', 18.2, -0.4, -0.7, { variant: 7 });
put('store', -7.6, 3.6, 0.95, { variant: 1 }); put('stall-bunsik', 8.8, 7.2, -1, { variant: 0 }); put('stall-fruit', -9.4, 9, 1, { variant: 2 });
// middle
put('kindergarten', -13.5, -5.4, 0.55, { variant: 0 }); put('school', 13.2, -7.4, -0.35, { variant: 0 }); put('ferris-wheel', -17.8, -13.4, 0.35, { scale: 1.55 }); put('hanok', 3.6, -11.6, -0.05, { variant: 0 }); put('hanok-gate', 7.8, -8.2, -0.4); put('house-modern', 20.5, -9.6, -0.5, { variant: 2 }); put('ramen-shop', 10.6, -14.6, -0.4, { variant: 1 }); put('kuji-stall', 8.6, -2.6, -0.8);
put('hospital', -1.8, -27, 0.1, { variant: 0 }); put('campus', 15.2, -21, -0.35, { variant: 1 }); put('temple', -12.6, -22.6, 0.4); put('tower-n', 23, -31, -0.2, { scale: 1.9 }); put('sento', -21.5, -22, 0.5);
put('windmill', 24.6, -16, -0.7, { scale: 1.2 }); put('lighthouse', -28, -12, 0.5, { scale: 1.2 });
// skyline
const sky = ['tower-a', 'tower-c', 'tower-b', 'tower-d', 'tower-e', 'apartment', 'apartment-tower', 'office-i', 'tower-b', 'tower-c', 'office-a', 'tower-d', 'apartment', 'tower-a', 'tower-e', 'office-d'];
sky.forEach((id, i) => { const x = -33 + i * 4.4; if (Math.abs(x - 23) > 3) put(id, x, -36 - ((i * 7) % 5) * 1.5, ((i % 3) - 1) * 0.2, { variant: (i * 3 + 1) % 6, scale: 1.15 }); });
for (let i = 0; i < 26; i++) put(['tower-c', 'apartment', 'tower-b', 'office-d', 'tower-e'][i % 5], -62 + i * 5, -52 - ((i * 5) % 4) * 2, 0, { variant: (i * 2 + 3) % 6, scale: 1.35 });
// green
const T = [['tree-round', '#ff9ec4', '#ffd3e6'], ['tree-round', '#46b93f', '#9be35a'], ['tree-pine', '#1f9c55', '#58c96a'], ['tree-fluffy', '#f0672e', '#ffc23a'], ['tree-round', '#3fae3a', '#a4e660'], ['tree-poplar', '#36a84a', '#86d95a']];
const spots = [[-5.2, 8.6], [9.6, 11.6], [-13, 11], [14.4, 11], [-20.5, 3.6], [21.4, 3.2], [-9.2, -1.2], [14.6, -2.6], [-22.4, -4], [22.8, -4.4], [-10.8, -9.6], [-2.2, -12.2], [-3.4, -9.6], [10, -10.8], [17.6, -13], [-14, -17.6], [-7.6, -19.4], [-3.6, -23], [3.4, -27.4], [11, -16.2], [20, -17], [-24.5, -16.4], [-26.4, -7.4], [27, -9.4], [-18, -27.4], [-8, -30], [13.4, -28], [18.4, -26], [-26, -28], [28.6, -24], [-31, -20], [31, -14], [-14.6, 5.4], [16, 1.6], [-21, 10], [21.6, 10]];
spots.forEach(([x, z], i) => { const [id, a, b] = T[(i * 5 + (i >> 2)) % T.length]; put(id, x, z, i, { tint: [a, b], scale: 1.05 + ((i * 37) % 10) / 22 }); });
for (let i = 0; i < 40; i++) { const a = i * 2.399, rad = 7 + (i % 13) * 1.7; const x = Math.cos(a) * rad * 1.6, z = Math.sin(a) * rad - 6; put(i % 3 ? 'bush-flower' : 'bush', x, z, a, { variant: i % 8 }); }
put('lamp-old', -3.4, 9.8, 0); put('lamp-old', 10.4, 4.4, 0); put('bench', -4.6, 5.6, 1); put('bus-stop', 11.6, -1.2, -0.9); put('fountain', -9.6, -14.4, 0, { scale: 0.9 }); put('slide', -9.4, -6.4, 0.7, { variant: 1 }); put('swing', -17.6, -7.8, 0.6); put('dolharubang', 7, 2.4, -0.5, { scale: 0.9 });
for (const i of items) if (!kitInfo(i.id)) console.log('missing model', i.id);
const geo = mergeKit(items); const town = new THREE.Mesh(geo, lam); town.castShadow = town.receiveShadow = true; scene.add(town);
// cars on the road
for (const [i, color] of [[3.1, '#e8202a'], [7.2, '#1f74e8'], [11.6, '#ffb400'], [15.2, '#23b35c']]) {
  const u = i * STEP / LEN, q = path.getPointAt(u), t = path.getTangentAt(u);
  const m = new THREE.Mesh(mergeKit([{ id: 'piece-car', x: 0, z: 0, yaw: Math.atan2(t.x, t.z), scale: 1.12, tint: color }]), lam); m.position.set(q.x + (i % 2 > 1 ? 0.3 : -0.3), q.y + 0.32, q.z); m.castShadow = true; scene.add(m);
}
r.render(scene, cam); window.__done = geo.userData.tris;
`;

const PAGE = `<!doctype html><meta charset="utf-8"><script type="importmap">{"imports":{"three":"/vendor/three/three.module.js","three/addons/":"/vendor/three/addons/"}}</script><script type="module">${SCENE}</script>`;

const dataDir = await mkdtemp(path.join(os.tmpdir(), 'jinsei-town-'));
const srv = await startServer({ port: 0, dataDir, adminPassword: 'x', log: () => {} });
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 550 } });
  page.on('pageerror', (e) => console.error(e.message));
  page.on('console', (m) => /missing/.test(m.text()) && console.warn(m.text()));
  await page.route('**/title-town-render.html', (r) => r.fulfill({ contentType: 'text/html', body: PAGE }));
  await page.goto(`${srv.url}/title-town-render.html`);
  await page.waitForFunction(() => window.__done, null, { timeout: 90000 });
  const png = await page.evaluate(() => document.querySelector('canvas').toDataURL('image/png'));
  const webp = await sharp(Buffer.from(png.split(',')[1], 'base64')).resize(1920).webp({ quality: 84, alphaQuality: 90 }).toBuffer();
  await writeFile(OUT, webp);
  console.log(OUT, `${Math.round(webp.length / 1024)} KB`);
} finally {
  await browser.close();
  await srv.close();
  await rm(dataDir, { recursive: true, force: true });
}
