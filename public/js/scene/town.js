// The town around the road (pure: no three.js / DOM → unit-tested in node). Everything stands on the lattice of the track (layout.grid):
// streets, blocks, landmarks beside their tiles, districts of the three lanes, parks, fields, the sea, the railway, hills at the horizon.
//
//   const plan = planTown(layout, { eraId, world, info, seasons, density, seed });
//   plan.items      kit models {id, x, z, y?, yaw, scale, variant?, tint?, snow?, far?}      → mergeKit
//   plan.streets    asphalt cells · plan.flats  coloured ground pieces · plan.pads  kerbed side pads · plan.water · plan.rail
//   plan.signs      {x, y, z, yaw, w, h, text, color}  shop signs (one text atlas)
//   plan.movers     {id, variant?, path: {x, z}[] (closed), speed, offset}  driving cars, the train, a boat
//
// Rules: deterministic (seeded); nothing on a tile; nothing that would hide a tile from the chase camera (looking forward along the
// road) or from the usual map angle — `sightLimits` gives the highest allowed roof for every spot.
import { prng } from './math.js';
import { DETOUR_TILES, LAYOUT_DEFAULTS } from './layout.js';
import { LEAN, leanSide } from './chase.js';

/** Cells of town around the course; the ring street runs at RING cells from it. */
export const TOWN_MARGIN = 9;
export const RING = 3;
/** Chase camera assumed by the sight rule (world units behind / above the piece) and the map angle (azimuth, slope up to the camera). */
export const SIGHT = { back: 13.5, height: 9.2, ahead: [0, 2, 4, 6, 8], half: 1.7, map: [-0.3, 0.72, 11] };

// ---------------------------------------------------------------- what stands where
const HOUSES = ['house-a', 'house-c', 'house-d', 'house-e', 'house-f', 'house-h', 'house-i', 'house-j', 'house-k', 'house-m', 'house-o', 'house-s'];
const COTTAGES = ['cottage-a', 'cottage-b', 'cottage-round', 'mushroom-house', 'cottage-round', 'cottage-a'];
const FLATS = ['flat-c', 'flat-d', 'flat-f'];
const TOWERS = ['tower-a', 'tower-b', 'tower-c', 'tower-d', 'tower-e', 'office-a', 'office-i'];
const OFFICES = ['office-a', 'office-d', 'office-e', 'office-i', 'office-l'];
const SHOPS = ['shop-awning', 'shop-brick', 'shop-corner', 'shop-h', 'store'];
const SKY = ['sky-a', 'sky-b', 'sky-d', 'sky-f', 'sky-g', 'sky-h', 'sky-l', 'sky-m'];
const CARS = ['car-sedan', 'car-hatch', 'car-suv', 'car-van', 'car-pickup', 'car-taxi', 'car-delivery'];

/**
 * Towns per era. lots: building ids of the blocks (real / 🐹 chiikawa), heroes: big landmarks near the course, edge: what lies beyond the
 * ring street on every side (N = far side, S = camera side), yards: things between the houses, paved: town floor instead of grass.
 */
export const TOWNS = {
  baby: {
    lots: { real: [...HOUSES, 'store'], chiikawa: [...COTTAGES, 'house-c'] },
    heroes: { real: ['kindergarten', 'hospital'], chiikawa: ['kindergarten', 'windmill', 'sento'] },
    yards: ['slide', 'swing', 'sandbox', 'seesaw', 'pond', 'flowerbed', 'picnic', 'animals'],
    edge: { N: 'hills', E: 'forest', S: 'forest', W: 'hills' },
    rail: 'N', hill: '#86cc62', hillTop: '#b9e986', lots_: 0.62,
  },
  elem: {
    lots: { real: [...HOUSES, 'store', 'stall-bunsik', 'shop-awning'], chiikawa: [...COTTAGES, 'ramen-shop', 'armor-workshop'] },
    heroes: { real: ['school', 'store'], chiikawa: ['kindergarten', 'ramen-shop', 'windmill'] },
    yards: ['school-field', 'swing', 'slide', 'seesaw', 'picnic', 'vending', 'pond', 'garden'],
    edge: { N: 'hills', E: 'fields', S: 'forest', W: 'forest' },
    rail: 'N', hill: '#6fbe58', hillTop: '#a8e077', lots_: 0.7,
  },
  middle: {
    lots: { real: [...HOUSES, 'store', 'shop-awning', 'flat-c'], chiikawa: [...COTTAGES, 'ramen-shop', 'kuji-stall', 'stall-food'] },
    heroes: { real: ['school', 'lighthouse'], chiikawa: ['sento', 'lighthouse', 'ramen-shop'] },
    yards: ['beach', 'picnic', 'vending', 'stalls', 'garden', 'pond', 'school-field'],
    edge: { N: 'hills', E: 'sea', S: 'sea', W: 'forest' },
    rail: 'N', hill: '#48b46c', hillTop: '#8fe08a', lots_: 0.6,
  },
  high: {
    lots: { real: ['shop-awning', 'shop-brick', 'store', 'flat-c', 'flat-d', 'house-e', 'house-k', 'house-s', 'stall-bunsik'], chiikawa: [...COTTAGES, 'ramen-shop', 'armor-workshop', 'shop-awning'] },
    heroes: { real: ['campus', 'school', 'bell-pavilion'], chiikawa: ['campus', 'sento', 'windmill'] },
    yards: ['school-field', 'garden', 'vending', 'picnic', 'logs', 'parking', 'pond'],
    edge: { N: 'mountains', E: 'forest', S: 'forest', W: 'mountains' },
    rail: 'E', hill: '#cf7f3a', hillTop: '#f2c04e', lots_: 0.72,
  },
  young: {
    lots: { real: [...SHOPS, ...OFFICES, 'flat-c', 'flat-f'], chiikawa: ['ramen-shop', 'armor-workshop', 'shop-awning', 'shop-corner', 'cottage-b', 'cottage-round', 'flat-c', 'house-modern'] },
    heroes: { real: ['tower-n', 'campus', 'hospital'], chiikawa: ['sento', 'campus', 'windmill'] },
    yards: ['plaza', 'parking', 'garden', 'picnic', 'cafe', 'garden', 'vending'],
    districts: {
      love: { lots: ['house-modern', 'shop-awning', 'house-f', 'stall-drinks', 'house-k'], lotsChiikawa: ['cottage-round', 'shop-awning', 'house-modern', 'stall-drinks', 'cottage-b'], heroes: ['ferris-wheel'], yards: ['fountain', 'garden', 'picnic', 'pond', 'flowerbed', 'cafe'], trees: 'blossom', floor: '#9fe06a' },
      career: { lots: TOWERS, lotsChiikawa: ['tower-a', 'office-a', 'office-d', 'warehouse-b', 'armor-workshop', 'tower-c', 'factory'], heroes: ['tower-b', 'tower-d', 'office-i'], yards: ['plaza', 'parking', 'garden', 'plaza'], floor: '#cfd3d8' },
      money: { lots: ['stall-market', 'stall-fruit', 'house-t', 'house-n', 'warehouse-a', 'shop-brick', 'stall-food'], lotsChiikawa: ['stall-market', 'kuji-stall', 'stall-fruit', 'warehouse-a', 'house-t', 'cottage-b'], heroes: ['harbour-crane'], yards: ['containers', 'stalls', 'gold', 'parking', 'garden', 'plaza'], floor: '#ecd29a' },
    },
    edge: { N: 'skyline', E: 'skyline', S: 'suburb', W: 'river' },
    rail: 'N', hill: '#69bd5e', hillTop: '#a6df7a', lots_: 0.9,
  },
  middle_age: {
    lots: { real: ['apartment', 'apartment-tower', 'flat-d', 'flat-f', 'store', 'house-modern', ...HOUSES.slice(0, 6)], chiikawa: [...COTTAGES, ...HOUSES.slice(0, 5), 'ramen-shop', 'flat-c'] },
    heroes: { real: ['hospital', 'lighthouse', 'temple'], chiikawa: ['sento', 'lighthouse', 'windmill'] },
    yards: ['parking', 'garden', 'swing', 'fields', 'picnic', 'plaza'],
    districts: {
      love: { lots: ['house-modern', 'house-a', 'house-f', 'house-s', 'stall-drinks'], lotsChiikawa: ['cottage-round', 'house-modern', 'mushroom-house', 'house-f', 'stall-drinks'], heroes: ['ferris-wheel'], yards: ['fountain', 'garden', 'picnic', 'pond', 'cafe', 'flowerbed'], trees: 'blossom', floor: '#cfe07a' },
      career: { lots: TOWERS, lotsChiikawa: ['tower-c', 'office-a', 'office-i', 'factory', 'warehouse-b', 'armor-workshop', 'tower-a'], heroes: ['tower-e', 'tower-a'], yards: ['plaza', 'parking', 'garden'], floor: '#d2d0cc' },
      money: { lots: ['warehouse-a', 'warehouse-b', 'stall-market', 'stall-fruit', 'house-t', 'house-n'], lotsChiikawa: ['warehouse-a', 'stall-market', 'kuji-stall', 'stall-fruit', 'house-n', 'cottage-a'], heroes: ['harbour-crane'], yards: ['containers', 'gold', 'stalls', 'garden', 'plaza'], floor: '#ecd29a' },
    },
    edge: { N: 'mountains', E: 'forest', S: 'fields', W: 'sea' },
    rail: 'N', hill: '#c08f35', hillTop: '#eccb55', lots_: 0.82,
  },
  senior: {
    lots: { real: ['hanok', 'hanok-small', 'hanok', 'house-h', 'house-m', 'hanok-small'], chiikawa: ['cottage-a', 'cottage-b', 'cottage-round', 'mushroom-house', 'house-h'] },
    heroes: { real: ['temple', 'bell-pavilion', 'pagoda', 'hanok-gate'], chiikawa: ['temple', 'sento', 'bell-pavilion', 'windmill'] },
    yards: ['snow', 'jars', 'ice', 'logs', 'xmas', 'lantern', 'garden', 'none', 'none'],
    edge: { N: 'mountains', E: 'mountains', S: 'forest', W: 'forest' },
    rail: 'N', hill: '#cfe0ec', hillTop: '#ffffff', lots_: 0.62,
  },
};
const townOf = (eraId) => TOWNS[eraId] ?? TOWNS.elem;

/** Shop names for the sign atlas. */
export const SIGN_TEXTS = {
  real: { store: ['편의점', '문구점', '슈퍼'], 'stall-bunsik': ['분식'], school: { elem: '초등학교', middle: '중학교', high: '고등학교', default: '학교' }, campus: ['대학교'], hospital: ['병원'], kindergarten: ['어린이집'], apartment: ['101동', '102동', '103동', '105동'], temple: ['산사'], 'gate-goal': ['골인!'], 'hanok-gate': ['한옥마을'], 'bus-stop': ['버스'], 'beach-hut': ['튜브'] },
  chiikawa: { 'ramen-shop': ['라멘 郎'], 'armor-workshop': ['갑옷씨 공방'], sento: ['목욕탕'], 'kuji-stall': ['쿠지'], 'weed-field': ['풀뽑기'], store: ['편의점', '잡화점'], campus: ['대학교'], hospital: ['병원'], kindergarten: ['어린이집'], temple: ['산사'], 'gate-goal': ['골인!'], 'beach-hut': ['튜브'] },
};
/** Names for the roof boards of shops without their own sign plate. */
const ROOF_SIGNS = {
  real: ['치킨', '약국', '빵집', '카페', '서점', '꽃집', '은행', '미용실', '부동산', 'PC방', '노래방', '학원', '세탁소', '떡볶이', '사진관'],
  chiikawa: ['팬케이크', '고서점', '빵집', '카페', '우체국', '사진관', '잡화점', '꽃집', '떡집', '라멘'],
};
const ROOFED = { 'shop-awning': [2.5, 0.78], 'shop-brick': [2.9, 0.86], 'shop-corner': [2.6, 0.8], 'shop-h': [2.4, 0.76], 'shop-k': [3.2, 0.86], 'office-e': [2.8, 0.84], 'office-d': [2.4, 0.76], 'office-a': [2.4, 0.76], 'house-modern': [2.2, 0.7], 'flat-c': [2.3, 0.74], 'flat-f': [2.6, 0.78] };
const CROPS = [['#79b93a', '#b5e05a'], ['#e0a92e', '#ffe071'], ['#5fae48', '#a4db62'], ['#c9a13f', '#f2d566']];
const SIGN_COLORS = ['#e8202a', '#2f5fe0', '#ff8a00', '#1f9d5b', '#d63fa8', '#7a49d8', '#0fa3a3', '#c98a00'];

/**
 * Landmark on the side pad of a tile: [models for a wide pad (2 × 2 cells)], [models for a narrow pad (1 cell)], `lite` = the low things for
 * a tile whose neighbours have the landmark already. [id, x, z (pad halves), scale, turn in degrees?, text on its board?].
 */
export const PAD_MODELS = {
  pass: { wide: [['tent-big', -0.1, -0.3, 1.02], ['prize-wheel', 0.8, 0.72, 0.72], ['flag', -0.9, 0.84, 0.9]], slim: [['prize-wheel', 0, 0, 0.8]], lite: [['gift-cube', -0.35, -0.1, 1], ['gift-round', 0.4, 0.2, 1]], floor: '#ffd7e8' },
  hometown: { real: [['hanok-small', 0, -0.1, 0.92], ['jangdokdae', 0.55, 0.72, 0.7]], chiikawa: [['cottage-round', 0, -0.1, 1.05], ['flowerbed', 0.1, 0.8, 0.7]], slim: [['well', 0, 0, 0.85]], lite: [['bench', 0, -0.2, 0.9], ['flowerbed', 0, 0.5, 0.6]], floor: '#f1dfb5' },
  temple: { wide: [['temple', 0, 0, 0.72]], slim: [['pagoda', 0, 0, 0.62]], lite: [['lamp-old', -0.42, -0.2, 0.62], ['rock-b', 0.36, -0.1, 0.55], ['planter', 0.1, 0.6, 0.6]], floor: '#ded8cc' },
  jeju: { wide: [['dolharubang', -0.35, 0.1, 1.15], ['palm', 0.5, -0.45, 0.8], ['yuchae', 0.42, 0.55, 0.62]], slim: [['dolharubang', 0, 0, 0.9]], lite: [['yuchae', 0, 0, 0.6]], floor: '#ffe58a' },
  reversal: { wide: [['prize-wheel', -0.3, 0, 1.5], ['claw-machine', 0.55, 0.1, 1.1], ['coins-tall', 0.1, 0.7, 0.9]], slim: [['prize-wheel', 0, 0, 0.95]], lite: [['coins-tall', -0.3, 0, 0.9], ['chest', 0.4, 0.1, 0.8]], floor: '#ffc3d3' },
  // the hunting ground = a camp among rocks: ready-made pack models, all low, readable from above
  hunt: {
    wide: [['tent', -0.42, -0.3, 0.78, 40], ['campfire', 0.32, 0.28, 1.15], ['logs', -0.5, 0.66, 0.7, 70], ['rock-tall', 0.66, -0.66, 0.62, 30], ['rock-b', 0.1, -0.82, 0.62, 200], ['stump-old', 0.86, -0.02, 0.9], ['signpost', 0.84, 0.82, 1.35, -18, '토벌']],
    slim: [['campfire', 0.28, 0.3, 0.9], ['rock-b', -0.4, -0.45, 0.6, 30], ['stump-old', 0.5, -0.55, 0.85], ['signpost', -0.52, 0.55, 1.05, 14, '토벌']],
    lite: [['rock-b', -0.3, -0.3, 0.6, 30], ['stump-old', 0.4, -0.2, 0.8], ['rock-c', 0.2, 0.55, 0.45]],
    floor: '#7fae5d',
  },
  weed: { wide: [['weed-field', 0, 0, 1.25]], slim: [['weed-field', 0, 0, 0.62]], lite: [['crop-leaf', -0.4, -0.3, 1], ['crop-leaf', 0.35, 0.1, 1.1], ['wheelbarrow', 0.1, 0.6, 0.7, 60]], floor: '#b7d86a' },
  island: { wide: [['palm-bend', -0.3, -0.2, 0.9], ['beach-set', 0.35, 0.2, 0.75], ['chest', -0.1, 0.65, 0.8]], slim: [['palm', 0, 0, 0.62]], floor: '#ffe6a6' },
};
/** Pack models with a plain board to write on: {pos, size, yaw} of the board (model units). */
const BOARDS = { signpost: { pos: [0, 0.665, 0.075], size: [0.52, 0.24], yaw: 0 }, 'sign-stop': { pos: [0, 1.29, 0.12], size: [0.36, 0.17], yaw: 0 } };
/** Tiles that stop a move and get a little STOP sign at their entry; how near two pads of one kind may have their landmark (tiles). */
const STOP_SIGNS = new Set(['salary', 'stop', 'island']);
const PAD_GAP = 6;
/** Small low things beside some ordinary tiles (one cell), by look (shared/tiles.js): the biggest of a family show it from far away, the plain
 *  ones speak through their colour alone. */
const TILE_PROPS = {
  'star:3': [['star', 1.9]], 'heart:2': [['heart', 1.9]], 'heart:1': [['flowerbed', 0.6]], thrill: [['cone', 1.2]], unlucky: [['trash', 1], ['rock-c', 0.62]],
  treasure: [['chest', 1.25]], contest: [['flag', 0.8]],
  auction: [['crate', 1.2], ['barrel', 1.2]], shop: [['cart', 0.9], ['gift-cube', 1.4]], house: [['house-h', 0.5], ['house-k', 0.42]], habit: [['bench', 1.0], ['planter', 0.9]], card: [['gems', 1.1]], job: [['signpost', 1.5], ['crate', 1.2]],
};

// ---------------------------------------------------------------- sight lines
/**
 * Highest roof allowed per spot: rays from every tile (and the tiles ahead of it) to the chase camera behind it, and to the usual map
 * camera. `limitAt(x0, z0, x1, z1)` = the lowest ray over a rectangle (Infinity = free).
 */
export function sightLimits(layout, bounds, sight = SIGHT) {
  const Q = 1;
  const nx = Math.ceil((bounds.maxX - bounds.minX) / Q) + 1;
  const nz = Math.ceil((bounds.maxZ - bounds.minZ) / Q) + 1;
  const h = new Float32Array(nx * nz).fill(1e6);
  const ray = (ax, ay, az, bx, by, bz, half, maxLen = Infinity) => {
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 0.1) return;
    const [ux, uz] = [(bx - ax) / len, (bz - az) / len];
    const n = Math.floor(Math.min(len, maxLen) / Q);
    for (let s = 1; s <= n; s++) {
      const y = ay + ((by - ay) * s * Q) / len;
      for (let o = -half; o <= half + 1e-6; o += half / 2 || 1) {
        const i = Math.round((ax + ux * s * Q - uz * o - bounds.minX) / Q);
        const k = Math.round((az + uz * s * Q + ux * o - bounds.minZ) / Q);
        if (i < 0 || k < 0 || i >= nx || k >= nz) continue;
        const c = k * nx + i;
        if (y < h[c]) h[c] = y;
      }
    }
  };
  const rows = [layout.era.tileIds, ...Object.values(layout.era.routes ?? {}).map((r) => r.tileIds)];
  const [az, slope, mapLen] = sight.map;
  for (const ids of rows) {
    ids.forEach((id, i) => {
      const t = layout.tiles[id];
      if (!t) return;
      const side = leanSide([1, 2, 3, 4, 5, 6].map((j) => layout.tiles[ids[i + j] ?? (layout.closed ? ids[(i + j) % ids.length] : null)]));
      for (const d of t.corner ? [t.dir, t.out] : [t.dir]) {
        const yaw = Math.atan2(d[0], d[1]) + side * LEAN;
        const cx = t.x - Math.sin(yaw) * sight.back;
        const cz = t.z - Math.cos(yaw) * sight.back;
        for (const j of sight.ahead) {
          const q = layout.tiles[ids[i + j] ?? (layout.closed ? ids[(i + j) % ids.length] : null)];
          if (q) ray(q.x, 0.7, q.z, cx, sight.height, cz, sight.half);
        }
      }
      ray(t.x, 0.4, t.z, t.x + Math.sin(az) * mapLen, 0.4 + mapLen * slope, t.z + Math.cos(az) * mapLen, 1.1);
    });
  }
  return {
    limitAt(x0, z0, x1, z1) {
      let m = Infinity;
      const i0 = Math.max(0, Math.round((x0 - bounds.minX) / Q));
      const i1 = Math.min(nx - 1, Math.round((x1 - bounds.minX) / Q));
      const k0 = Math.max(0, Math.round((z0 - bounds.minZ) / Q));
      const k1 = Math.min(nz - 1, Math.round((z1 - bounds.minZ) / Q));
      for (let k = k0; k <= k1; k++) for (let i = i0; i <= i1; i++) m = Math.min(m, h[k * nx + i]);
      return m > 1e5 ? Infinity : m;
    },
  };
}

// ---------------------------------------------------------------- the plan
const FREE = 0;
const TRACK = 1;
const STREET = 2;
const TAKEN = 3;

/**
 * @param {object} layout  layoutBoard result
 * @param {{eraId?: string, world?: string, info: (id) => {size: [w, h, d], tris?, sign?}|null, seasons?: object, density?: number, seed?: number,
 *   low?: boolean}} o   info = kitInfo; density 0..1; low = cheaper models (kit `low` stand-ins are chosen by the caller)
 */
export function planTown(layout, opts = {}) {
  const job = planTownSteps(layout, opts);
  for (;;) {
    const r = job.next();
    if (r.done) return r.value;
  }
}
/** The same as a generator that can be continued in idle slices (each `yield` = a good place to stop; the plan is the return value). */
export function* planTownSteps(layout, { eraId = layout.era.id, world = 'real', info, seasons = {}, density = 1, seed = 11, low = false } = {}) {
  const T = townOf(eraId);
  const W = world === 'chiikawa' ? 'chiikawa' : 'real';
  const season = seasons[eraId] ?? seasons.elem ?? { trees: [{ id: 'tree-round', w: 1 }], bush: null, flowers: ['#ffffff'], grass: '#97d653', snow: 0 };
  const rng = prng((seed * 7919 + layout.era.lap * 131 + eraId.length * 17 + (W === 'chiikawa' ? 5 : 0)) >>> 0);
  const { step, x0, z0, nx, nz, used } = layout.grid;
  const G = TOWN_MARGIN;
  const cols = nx + 1 + G * 2;
  const rows = nz + 1 + G * 2;
  const cell = new Uint8Array(cols * rows);
  const at = (i, k) => (i < -G || k < -G || i > nx + G || k > nz + G ? TAKEN : cell[(k + G) * cols + i + G]);
  const set = (i, k, v) => {
    if (i >= -G && k >= -G && i <= nx + G && k <= nz + G) cell[(k + G) * cols + i + G] = v;
  };
  const X = (i) => x0 + i * step;
  const Z = (k) => z0 + k * step;
  const isTrack = (i, k) => used.has(`${i},${k}`);
  for (const key of used) set(...key.split(',').map(Number), TRACK);
  const box = { minX: X(-G) - step / 2, maxX: X(nx + G) + step / 2, minZ: Z(-G) - step / 2, maxZ: Z(nz + G) + step / 2 };
  const sight = sightLimits(layout, box);
  const plan = { items: [], streets: [], flats: [], pads: [], signs: [], movers: [], water: null, rail: null, season, bounds: box, ring: null, cells: { G, cols, rows, cell } };
  const pick = (list) => list[Math.floor(rng() * list.length)];
  const add = (id, x, z, o = {}) => {
    const it = { id, x, z, yaw: 0, scale: 1, ...o };
    if (season.snow && !o.far && o.snow === undefined && !/^(car|bus|train|boat|ship|snow|sled|candy|gate)/.test(id)) it.snow = /^tree|^bush/.test(id) ? 0.5 : /^hanok|^temple|^bell|^wall|^pagoda/.test(id) ? 0.42 : 0.62;
    plan.items.push(it);
    return it;
  };

  // --- districts: the lane a spot belongs to
  const lanes = [];
  for (const [key, r] of Object.entries(layout.era.routes ?? {})) for (const id of r.tileIds) lanes.push([layout.tiles[id].x, layout.tiles[id].z, key]);
  const mains = layout.era.routes ? layout.era.tileIds.map((id) => [layout.tiles[id].x, layout.tiles[id].z, 'main']) : [];
  const districtAt = (x, z) => {
    let best = 1e9;
    let d = 'main';
    for (const list of [lanes, mains])
      for (const [a, b, key] of list) {
        const q = (a - x) ** 2 + (b - z) ** 2;
        if (q < best) {
          best = q;
          d = key;
        }
      }
    return best < (step * 5.2) ** 2 ? d : 'main';
  };
  const districtInfo = (key) => T.districts?.[key] ?? null;

  // --- streets: the ring street + cross streets that only meet the track at right angles
  const ring = { i0: -RING, i1: nx + RING, k0: -RING, k1: nz + RING };
  plan.ring = { x0: X(ring.i0), x1: X(ring.i1), z0: Z(ring.k0), z1: Z(ring.k1) };
  for (let i = ring.i0; i <= ring.i1; i++) for (const k of [ring.k0, ring.k1]) set(i, k, STREET);
  for (let k = ring.k0; k <= ring.k1; k++) for (const i of [ring.i0, ring.i1]) set(i, k, STREET);
  yield;
  // --- side pads with a landmark beside detour / payday tiles
  const free = (i, k) => at(i, k) === FREE;
  const yawTo = (dx, dz) => Math.atan2(dx, dz);
  const sidesOf = (t) => {
    const [dx, dz] = t.out;
    return [[-dz, dx], [dz, -dx]]; // left / right of the driving direction
  };
  const nodeOf = (t) => [(t.x - x0) / step, (t.z - z0) / step];
  // the side away from the map camera (−z) first: what stands there covers no tile
  const farFirst = (sides) => sides.sort((a, b) => a[1] - b[1]);
  const rad = Math.PI / 180;
  const stand = (parts, cx, cz, half, yaw, t) => {
    for (const [id, px, pz, sc, turn = 0, text] of parts) {
      const [rx, rz] = [px * half, pz * half];
      add(id, cx + rx * Math.cos(yaw) + rz * Math.sin(yaw), cz - rx * Math.sin(yaw) + rz * Math.cos(yaw), { yaw: yaw + turn * rad, scale: sc, y: 0.17, tile: t.id, variant: id === 'temple' ? 0 : 1, ...(text ? { text } : {}) });
    }
  };
  const landmarks = []; // tiles whose landmark stands already
  const placePads = (want) => {
  for (const t of Object.values(layout.tiles)) {
    if (!PAD_MODELS[t.type] || !want(t)) continue;
    const def = PAD_MODELS[t.type];
    const [ti, tk] = nodeOf(t);
    let done = false;
    // one landmark per group of tiles of a kind; the others get the low things
    const lite = def.lite && landmarks.some((o) => o.type === t.type && Math.max(Math.abs(o.x - t.x), Math.abs(o.z - t.z)) < step * PAD_GAP);
    // wide pad: 2 × 2 cells whose near edge touches the tile
    const wide = def[W] ?? def.wide;
    for (const [sx, sz] of wide && !lite ? farFirst(sidesOf(t)) : []) {
      if (done) break;
      const along = [t.out[0], t.out[1]];
      const i = Math.round(ti);
      const k = Math.round(tk);
      for (const shift of [0, -1]) {
        const cells = [];
        for (const a of [shift, shift + 1]) for (const b of [1, 2]) cells.push([i + along[0] * a + sx * b, k + along[1] * a + sz * b]);
        if (!cells.every(([a, b]) => free(a, b))) continue;
        const cx = cells.reduce((s, c) => s + X(c[0]), 0) / 4;
        const cz = cells.reduce((s, c) => s + Z(c[1]), 0) / 4;
        const half = step * 0.94;
        const yaw = yawTo(-sx, -sz); // front to the road
        const limit = sight.limitAt(cx - half, cz - half, cx + half, cz + half);
        if (wide.some(([id, , , sc]) => (info(id)?.size[1] ?? 1) * sc > limit + 0.5)) continue;
        cells.forEach(([a, b]) => set(a, b, TAKEN));
        plan.pads.push({ x: cx - sx * 0.05, z: cz - sz * 0.05, w: half * 2, d: half * 2, floor: def.floor, tile: t.id });
        stand(wide, cx, cz, half * 0.86, yaw, t);
        landmarks.push(t);
        done = true;
        break;
      }
    }
    for (const [sx, sz] of farFirst(sidesOf(t))) {
      if (done) break;
      const [i, k] = [Math.round(ti) + sx, Math.round(tk) + sz];
      if (!free(i, k)) continue;
      set(i, k, TAKEN);
      const half = step * 0.46;
      plan.pads.push({ x: X(i), z: Z(k), w: half * 2, d: half * 2, floor: def.floor, tile: t.id });
      const yaw = yawTo(-sx, -sz);
      stand(lite ? def.lite : def.slim, X(i), Z(k), half, yaw, t);
      if (!lite) landmarks.push(t);
      done = true;
    }
  }
  };
  placePads((t) => DETOUR_TILES.has(t.type)); // detours first: the streets go round their landmarks

  const crossable = (i, k, vertical) => (vertical ? !isTrack(i, k - 1) && !isTrack(i, k + 1) && isTrack(i - 1, k) && isTrack(i + 1, k) : !isTrack(i - 1, k) && !isTrack(i + 1, k) && isTrack(i, k - 1) && isTrack(i, k + 1));
  const line = (vertical, c) => {
    // pieces of the line that are free (crossing the track at right angles is fine)
    const from = vertical ? ring.k0 : ring.i0;
    const to = vertical ? ring.k1 : ring.i1;
    const pieces = [];
    let cur = null;
    for (let q = from; q <= to; q++) {
      const [i, k] = vertical ? [c, q] : [q, c];
      const v = at(i, k);
      const ok = v !== TAKEN && (!isTrack(i, k) || crossable(i, k, vertical));
      if (ok) {
        cur ??= { a: q, cross: 0 };
        cur.b = q;
        if (isTrack(i, k)) cur.cross++;
      } else if (cur) {
        pieces.push(cur);
        cur = null;
      }
    }
    if (cur) pieces.push(cur);
    return pieces.filter((p) => p.b - p.a >= 3 && (p.a === from || p.b === to));
  };
  const score = (vertical, c) => line(vertical, c).reduce((s, p) => s + (p.b - p.a) - p.cross * 1.4, 0);
  const choose = (vertical) => {
    const [lo, hi] = vertical ? [ring.i0, ring.i1] : [ring.k0, ring.k1];
    const got = [lo, hi];
    const wish = [];
    for (let c = lo + 4; c <= hi - 4; c++) wish.push([score(vertical, c) + rng() * 1.5, c]);
    wish.sort((a, b) => b[0] - a[0]);
    const max = Math.max(1, Math.round((hi - lo) / 7));
    for (const [s, c] of wish) {
      if (got.length - 2 >= max || s < 3) break;
      if (got.some((g) => Math.abs(g - c) < 4)) continue;
      got.push(c);
      for (const p of line(vertical, c)) for (let q = p.a; q <= p.b; q++) if (!isTrack(...(vertical ? [c, q] : [q, c]))) set(...(vertical ? [c, q] : [q, c]), STREET);
    }
  };
  choose(true);
  choose(false);

  // paydays and the island after the streets
  placePads((t) => !DETOUR_TILES.has(t.type));
  // goal gate across the road
  const goal = layout.tiles[layout.goalId];
  if (goal) {
    const [dx, dz] = goal.dir;
    add('gate-goal', goal.x + dx * step * 1.02, goal.z + dz * step * 1.02, { yaw: yawTo(-dx, -dz), scale: 0.92, tile: goal.id, snow: 0 });
    const [gi, gk] = nodeOf(goal);
    for (const a of [1, 2]) for (const b of [-1, 0, 1]) set(Math.round(gi) + dx * a - dz * b, Math.round(gk) + dz * a + dx * b, TAKEN);
    plan.flats.push({ x: goal.x + dx * step * 1.4, z: goal.z + dz * step * 1.4, w: step * (dx ? 1.8 : 3), d: step * (dx ? 3 : 1.8), color: '#fbe3a0', y: 0.02 });
  }

  yield;
  // --- buildings
  const fits = (i, k, w, d) => {
    for (let a = 0; a < w; a++) for (let b = 0; b < d; b++) if (!free(i + a, k + b)) return false;
    return true;
  };
  const take = (i, k, w, d, v = TAKEN) => {
    for (let a = 0; a < w; a++) for (let b = 0; b < d; b++) set(i + a, k + b, v);
  };
  /** Cells and scale of a model turned by quarter turns `q` (front to +z, +x, −z, −x). */
  const footprint = (id, q, max = 1) => {
    const s = info(id)?.size;
    if (!s) return null;
    const [w, d] = q % 2 ? [s[2], s[0]] : [s[0], s[2]];
    const cw = Math.max(1, Math.ceil(w / step - 0.18));
    const cd = Math.max(1, Math.ceil(d / step - 0.18));
    const scale = Math.min(max, (cw * step - 0.12) / w, (cd * step - 0.12) / d);
    return { cw, cd, scale, h: s[1] * scale, w: w * scale, d: d * scale };
  };
  const roofBoards = ROOF_SIGNS[W];
  let board = Math.floor(rng() * roofBoards.length);
  const signFor = (it) => {
    const n = info(it.id);
    if (!n) return;
    const text = it.text ?? SIGN_TEXTS[W][it.id];
    const plate = n.sign ?? (it.text ? BOARDS[it.id] : null);
    const c = Math.cos(it.yaw);
    const s = Math.sin(it.yaw);
    const put = (p, w, h, yaw, value, color, back = false) => {
      const [px, py, pz] = p.map((v) => v * it.scale);
      plan.signs.push({ x: it.x + px * c + pz * s, y: (it.y ?? 0) + py, z: it.z - px * s + pz * c, yaw: it.yaw + yaw, w: w * it.scale, h: h * it.scale, text: value, color, back, of: it });
    };
    if (plate && text) {
      const value = typeof text === 'string' ? text : Array.isArray(text) ? pick(text) : text[eraId] ?? text.default;
      for (const p of [plate, ...(plate.also ?? [])]) {
        const a = (p.yaw * Math.PI) / 180;
        put([p.pos[0] + Math.sin(a) * 0.03, p.pos[1], p.pos[2] + Math.cos(a) * 0.03], p.size[0], p.size[1], a, value, it.id === 'sign-stop' ? '#e8202a' : it.id === 'signpost' ? '#8a5a2c' : /apartment|temple|school|campus|hospital/.test(it.id) ? '#2f4a7d' : pick(SIGN_COLORS));
      }
    } else if (ROOFED[it.id] && rng() < 0.8) {
      const [w, h] = ROOFED[it.id];
      put([0, n.size[1] + h * 0.42, n.size[2] * 0.36], w, h, 0, roofBoards[board++ % roofBoards.length], pick(SIGN_COLORS), true);
    }
  };
  for (const it of plan.items) if (it.tile && (it.text || (info(it.id)?.sign && SIGN_TEXTS[W][it.id]))) signFor(it);
  const build = (id, i, k, q, o = {}) => {
    const f = footprint(id, q);
    if (!f || !fits(i, k, f.cw, f.cd)) return null;
    const cx = X(i) + ((f.cw - 1) * step) / 2;
    const cz = Z(k) + ((f.cd - 1) * step) / 2;
    if (f.h > sight.limitAt(cx - f.w / 2 - 0.3, cz - f.d / 2 - 0.3, cx + f.w / 2 + 0.3, cz + f.d / 2 + 0.3) + 0.25) return null;
    take(i, k, f.cw, f.cd);
    const it = add(id, cx, cz, { yaw: (q * Math.PI) / 2, scale: f.scale, variant: 1 + Math.floor(rng() * 9), ...o });
    signFor(it);
    return { ...f, it };
  };
  // big landmarks: free places near the course, front to the camera side
  const centre = layout.era.center;
  const heroSpots = (id, near) => {
    let best = null;
    for (let i = -G + 1; i <= nx + G; i++)
      for (let k = -G + 1; k <= nz + G; k++) {
        const f = footprint(id, 0);
        if (!f || !fits(i, k, f.cw, f.cd)) continue;
        const cx = X(i) + ((f.cw - 1) * step) / 2;
        const cz = Z(k) + ((f.cd - 1) * step) / 2;
        if (f.h > sight.limitAt(cx - f.w / 2, cz - f.d / 2, cx + f.w / 2, cz + f.d / 2) + 0.25) continue;
        const s = -Math.hypot(cx - near.x, (cz - near.z) * 1.15) - (cz > centre.z ? 5 : 0) + rng() * 2.5;
        if (!best || s > best.s) best = { s, i, k };
      }
    return best;
  };
  const heroes = [];
  for (const id of T.heroes[W]) heroes.push([id, centre]);
  for (const [key, D] of Object.entries(T.districts ?? {})) for (const id of D.heroes ?? []) if (layout.era.routes?.[key]) heroes.push([id, layout.era.routes[key].label]);
  for (const [id, near] of heroes) {
    yield;
    const s = heroSpots(id, near);
    if (s) build(id, s.i, s.k, 0);
  }

  yield;
  // rows of buildings along the streets, front to the street
  const lotsFor = (key) => {
    const D = districtInfo(key);
    if (!D) return T.lots[W];
    return (W === 'chiikawa' && D.lotsChiikawa) || D.lots;
  };
  const DIRS = [[0, 1, 0], [1, 0, 1], [0, -1, 2], [-1, 0, 3]]; // [dx, dz, quarter turn whose front looks that way]
  const order = [];
  for (let k = -G; k <= nz + G; k++) for (let i = -G; i <= nx + G; i++) if (free(i, k)) order.push([i, k]);
  // nearer to the course first, so the visible blocks are complete
  const dist = ([i, k]) => Math.max(0, -i, i - nx) + Math.max(0, -k, k - nz);
  order.sort((a, b) => dist(a) - dist(b) || a[1] - b[1] || a[0] - b[0]);
  const lowLots = W === 'real' ? ['house-h', 'house-m', 'store', 'house-i', 'house-c', 'house-a', 'house-j', 'stall-market', 'house-s'] : ['cottage-round', 'mushroom-house', 'house-h', 'house-m', 'house-i', 'stall-fruit', 'house-j', 'kuji-stall'];
  const last = [];
  let n40 = 0;
  for (const [i, k] of order) {
    if (++n40 % 40 === 0) yield;
    if (!free(i, k)) continue;
    const side = DIRS.find(([dx, dz]) => at(i + dx, k + dz) === STREET);
    if (!side) continue;
    if (rng() > T.lots_ * (0.45 + 0.55 * density)) continue;
    const key = districtAt(X(i), Z(k));
    const list = lotsFor(key).filter((id) => info(id) && !last.includes(id));
    const q = side[2];
    let ok = null;
    for (let n = 0; n < 5 && !ok; n++) {
      const id = pick(n < 3 ? list : lowLots.filter((x) => !last.includes(x)));
      if (low && (info(id)?.tris ?? 0) > 760) continue;
      const f = footprint(id, q);
      if (!f) continue;
      // the building's front row lies on this cell: grow away from the street and along it
      const oi = side[0] > 0 ? i - f.cw + 1 : i;
      const ok_ = side[1] > 0 ? k - f.cd + 1 : k;
      ok = build(id, oi, ok_, q);
      if (ok) {
        last.push(id);
        if (last.length > 4) last.shift();
      }
    }
  }

  yield;
  // --- yards, parks, parking lots … on the free cells between
  const yard = (kind, i, k) => {
    const x = X(i);
    const z = Z(k);
    const mid = [x + step / 2, z + step / 2];
    const lawn = (color, w = 2, d = 2, y = 0.016) => plan.flats.push({ x: x + ((w - 1) * step) / 2, z: z + ((d - 1) * step) / 2, w: w * step - 0.2, d: d * step - 0.2, color, y, round: 0.4 });
    const need = { 'school-field': [3, 2], pond: [2, 2], plaza: [2, 2], parking: [2, 2], fountain: [2, 2], fields: [2, 2], beach: [2, 2], containers: [2, 1], stalls: [2, 1], cafe: [2, 2], garden: [2, 1], picnic: [1, 1], flowerbed: [1, 1], vending: [1, 1], logs: [1, 1], animals: [2, 2], gold: [1, 1], snow: [1, 1], jars: [1, 1], ice: [2, 2], xmas: [1, 1], slide: [2, 2], swing: [2, 1], sandbox: [1, 1], seesaw: [2, 1] }[kind] ?? [1, 1];
    if (!fits(i, k, ...need)) return false;
    const h = sight.limitAt(x - 0.8, z - 0.8, x + (need[0] - 1) * step + 0.8, z + (need[1] - 1) * step + 0.8);
    const c = Math.floor(rng() * 9);
    switch (kind) {
      case 'school-field':
        if (h < 0.8) return false;
        add('school-field', x + step, z + step / 2, { scale: 0.93, variant: 0 });
        break;
      case 'pond':
        plan.flats.push({ x: mid[0], z: mid[1], w: step * 1.9, d: step * 1.8, color: '#e8dcae', y: 0.014, round: 1.4 }, { x: mid[0], z: mid[1], w: step * 1.6, d: step * 1.5, color: '#55cdf2', y: 0.024, round: 1.2 });
        add('lily', mid[0] - 0.6, mid[1] + 0.4, { y: 0.02 });
        add('lily', mid[0] + 0.7, mid[1] - 0.5, { y: 0.02, yaw: 2, scale: 0.8 });
        if (rng() < 0.5) add('rock-c', mid[0] + 1.3, mid[1] + 1.1, { scale: 0.7 });
        break;
      case 'plaza':
        lawn('#e9e3d6');
        plan.flats.push({ x: mid[0], z: mid[1], w: step * 1.2, d: step * 1.2, color: '#f6b7a0', y: 0.022, round: 0.5 });
        add(rng() < 0.4 && h > 0.9 ? 'fountain' : 'planter', mid[0], mid[1], { scale: 0.8 });
        for (const [a, b, r] of [[-1.2, 1.3, 0], [1.2, -1.3, Math.PI]]) add('bench', mid[0] + a, mid[1] + b, { yaw: r });
        break;
      case 'fountain':
        lawn('#f7e7cf');
        add('fountain', mid[0], mid[1], { scale: 1.05 });
        for (const [a, b] of [[-1.5, -1.5], [1.5, -1.5], [1.5, 1.5], [-1.5, 1.5]]) add('bush-flower', mid[0] + a, mid[1] + b, { variant: c + 1, scale: 0.8 });
        break;
      case 'parking':
        lawn('#6c7283');
        for (let n = 0; n < 4; n++) plan.flats.push({ x: x - 0.55 + n * 1.02, z: mid[1] - 0.9, w: 0.07, d: 1.6, color: '#f4f6fa', y: 0.03 });
        for (let n = 0; n < 3; n++) if (rng() < 0.75) add(pick(CARS), x - 0.04 + n * 1.02, mid[1] - 0.85, { yaw: rng() < 0.5 ? 0 : Math.PI, scale: 0.86, variant: Math.floor(rng() * 9) });
        break;
      case 'fields':
        plan.flats.push({ x: mid[0], z: mid[1], w: step * 1.96, d: step * 1.96, color: '#b98552', y: 0.014 });
        // soil rows of the pack; the leafy ones are the same rows tinted like the crop
        for (const e of [-1, 1]) add('soil-row', mid[0] + e * 0.93, mid[1], { scale: [0.93, 1, 1.9], ...(e < 0 ? { tint: CROPS[c % CROPS.length] } : {}) });
        if (!low) for (let r = 0; r < 3; r++) for (let n = 0; n < 2; n++) add(['crop-corn', 'crop-wheat', 'crop-leaf'][c % 3], mid[0] + 0.48 + n * 0.92, mid[1] - 1.15 + r * 1.15, { scale: 0.95 });
        break;
      case 'beach':
        plan.flats.push({ x: mid[0], z: mid[1], w: step * 1.95, d: step * 1.9, color: '#f7e2a8', y: 0.016, round: 0.9 });
        if (h > 1.4) add('beach-set', mid[0], mid[1], { variant: c });
        add('sandbox', mid[0] + 1.1, mid[1] + 1.0, { scale: 0.5 });
        break;
      case 'containers':
        plan.flats.push({ x: x + step / 2, z, w: step * 1.95, d: step * 0.95, color: '#aab2bd', y: 0.014 });
        for (let n = 0; n < 3; n++) add('container', x - 0.35 + n * 1.0, z, { variant: n + c });
        if (h > 1.9) add('container', x + 0.15, z, { y: 0.82, variant: c + 4 });
        break;
      case 'stalls':
        if (h < 2) return false;
        add(pick(['stall-market', 'stall-fruit', 'stall-food'].filter((id) => (info(id)?.size[1] ?? 9) * 0.86 < h) ?? 'stall-fruit') ?? 'stall-fruit', x, z, { scale: 0.86, variant: c });
        add('crate', x + step, z + 0.3, {});
        add('barrel', x + step - 0.6, z - 0.4, {});
        break;
      case 'cafe':
        lawn('#f3d9c4');
        for (const [a, b] of [[-0.8, -0.7], [0.9, 0.6], [0.8, -0.9]]) if (h > 1.5) add('parasol', mid[0] + a, mid[1] + b, { tint: pick(['#ff8fbd', '#ffc935', '#58b9f2']) });
        add('food-icecream', mid[0] - 0.9, mid[1] + 0.9, { scale: 1.3 });
        break;
      case 'garden':
        add('hedge', x + step / 2, z - 0.75, {});
        add('hedge', x + step / 2, z + 0.75, {});
        for (let n = 0; n < 3; n++) add('flower-tulip', x - 0.2 + n * 0.9, z + (n % 2 ? 0.2 : -0.2), { scale: 1.6, variant: c + n });
        break;
      case 'picnic':
        if (h > 1.5) add('parasol', x, z, { tint: pick(['#ff8fbd', '#ffc935', '#58b9f2', '#72d043']) });
        add('bench', x + 0.1, z + 0.6, {});
        break;
      case 'flowerbed':
        add('flowerbed', x, z, { scale: 0.95 });
        add('flower-daisy', x + 0.5, z + 0.7, { variant: c });
        break;
      case 'vending':
        if (h < 1.4) return false;
        add('vending', x - 0.45, z - 0.3, { variant: c });
        add('vending', x + 0.45, z - 0.3, { variant: c + 3 });
        break;
      case 'logs':
        add('logs', x, z, { yaw: 0.5 });
        add('mushroom', x + 0.7, z + 0.5, { scale: 1.2 });
        add('stump', x - 0.7, z + 0.5, {});
        break;
      case 'animals':
        for (const [a, b] of [[-1.2, 0], [1.2, 0]]) add('fence-white', mid[0] + a, mid[1] + b, { yaw: Math.PI / 2, scale: 1.1 });
        add('fence-white', mid[0], mid[1] - 1.2, { scale: 1.1 });
        for (const [a, b] of [[-0.5, 0.2], [0.5, -0.3], [0.2, 0.7]]) add(pick(['cow', 'pig', 'dog', 'bunny', 'chick']), mid[0] + a, mid[1] + b, { yaw: rng() * 6.28, scale: 0.85 });
        break;
      case 'gold':
        add('gold-bars', x, z, { scale: 0.95 });
        add('coins-tall', x + 0.7, z + 0.4, {});
        break;
      case 'none':
        break;
      case 'lantern':
        add('lamp-old', x, z, { snow: 0, scale: 1.1 });
        add('gift-round', x + 0.5, z + 0.4, { snow: 0, variant: c });
        break;
      case 'snow':
        add('snowman', x, z, { snow: 0 });
        add('snow-pile', x + 0.6, z + 0.6, {});
        break;
      case 'jars':
        add(W === 'real' ? 'jangdokdae' : 'mushrooms', x, z, { scale: 1.1 });
        break;
      case 'ice':
        plan.flats.push({ x: mid[0], z: mid[1], w: step * 1.8, d: step * 1.7, color: '#bfe8f8', y: 0.02, round: 1.3 });
        add('sled', mid[0] - 0.4, mid[1] + 0.3, { yaw: 0.7 });
        break;
      case 'xmas':
        if (h < 2.6) return false;
        add('tree-xmas', x, z, { scale: 0.85, snow: 0.35 });
        break;
      default: {
        const s = info(kind)?.size;
        if (!s || s[1] > h + 0.2) return false;
        const f = Math.min(1, (need[0] * step - 0.1) / s[0], (need[1] * step - 0.1) / s[2]);
        if (/slide|swing|sandbox|seesaw/.test(kind)) lawn('#f3dca0', ...need, 0.015);
        add(kind, x + ((need[0] - 1) * step) / 2, z + ((need[1] - 1) * step) / 2, { scale: f, variant: c });
      }
    }
    take(i, k, ...need);
    return true;
  };
  for (const [i, k] of order) {
    if (!free(i, k)) continue;
    const D = districtInfo(districtAt(X(i), Z(k)));
    if (rng() < 0.42 * (0.4 + 0.6 * density)) yard(pick(D?.yards ?? T.yards), i, k);
  }

  yield;
  // --- small things beside ordinary tiles
  for (const t of Object.values(layout.tiles)) {
    const list = TILE_PROPS[t.look ?? t.type];
    if (!list || rng() > 0.42 * density + 0.08) continue;
    const [ti, tk] = nodeOf(t);
    for (const [sx, sz] of rng() < 0.5 ? sidesOf(t) : sidesOf(t).reverse()) {
      const [i, k] = [Math.round(ti) + sx, Math.round(tk) + sz];
      if (!free(i, k)) continue;
      set(i, k, TAKEN);
      const yaw = yawTo(-sx, -sz);
      const [id, sc] = list[Math.floor(rng() * list.length)];
      if (!info(id)) break;
      plan.pads.push({ x: X(i) - sx * 0.28, z: Z(k) - sz * 0.28, w: 1.35, d: 1.35, floor: '#fff6dc', small: true, tile: t.id });
      add(id, X(i) - sx * 0.28, Z(k) - sz * 0.28, { yaw, scale: sc * 0.86, y: 0.1, variant: 1 + Math.floor(rng() * 8), tile: t.id });
      break;
    }
  }

  yield;
  // --- trees, bushes, flowers on what is left; lamps along the streets
  const weights = season.trees.reduce((s, t) => s + t.w, 0);
  const treeOf = (list = season.trees, total = weights) => {
    let r = rng() * total;
    for (const t of list) if ((r -= t.w) <= 0) return t;
    return list[0];
  };
  const blossom = [{ id: 'tree-round', tint: ['#ff86b8', '#ffbcd9'], w: 3 }, { id: 'tree-fluffy', tint: ['#ff9cc6', '#ffd0e4'], w: 2 }, { id: 'tree-round', w: 1 }];
  const plant = (x, z, limit, key, far = false) => {
    const D = districtInfo(key);
    const t = D?.trees === 'blossom' ? treeOf(blossom, 6) : treeOf();
    const s = 0.72 + rng() * 0.42;
    const hgt = (info(t.id)?.size[1] ?? 2.4) * s;
    if (hgt > limit) {
      if (limit > 0.55 && rng() < 0.7) add(rng() < 0.4 ? 'bush-flower' : 'bush', x, z, { scale: 0.75 + rng() * 0.3, yaw: rng() * 6.28, tint: season.bush ? { leaf: season.bush } : undefined, variant: Math.floor(rng() * 8) });
      return;
    }
    add(t.id, x, z, { scale: s, yaw: rng() * 6.28, ...(t.tint ? { tint: t.tint } : {}), ...(t.snow ? { snow: t.snow } : {}), ...(far ? { far: true } : {}) });
  };
  for (const [i, k] of order) {
    if (!free(i, k)) continue;
    const out = dist([i, k]);
    const x = X(i);
    const z = Z(k);
    const near = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => at(i + a, k + b) === STREET);
    const key = districtAt(x, z);
    const p = (out > 4 ? 0.62 : near ? 0.5 : 0.62) * (0.35 + 0.65 * density);
    const n = key === 'career' ? p * 0.5 : p;
    if (rng() < n) {
      const [ox, oz] = [(rng() - 0.5) * 0.8, (rng() - 0.5) * 0.8];
      plant(x + ox, z + oz, sight.limitAt(x + ox - 0.8, z + oz - 0.8, x + ox + 0.8, z + oz + 0.8), key);
    } else if (rng() < 0.35 * density) {
      for (let q = 0; q < 2; q++) add(pick(['flower-tulip', 'flower-daisy', 'grass-tuft', 'flower-bell', 'grass-tuft']), x + (rng() - 0.5) * 1.5, z + (rng() - 0.5) * 1.5, { scale: 1.3 + rng() * 0.6, variant: Math.floor(rng() * 8), snow: 0 });
    }
  }

  yield;
  // --- street furniture and parked cars
  const streetDir = (i, k) => {
    const h = at(i - 1, k) === STREET || at(i + 1, k) === STREET;
    const v = at(i, k - 1) === STREET || at(i, k + 1) === STREET;
    return h && v ? 'x' : h ? 'h' : 'v';
  };
  for (let k = -G; k <= nz + G; k++)
    for (let i = -G; i <= nx + G; i++) {
      if (at(i, k) !== STREET) continue;
      const d = streetDir(i, k);
      const toTrack = [[1, 0], [-1, 0], [0, 1], [0, -1]].find(([a, b]) => isTrack(i + a, k + b) && at(i - a, k - b) === STREET);
      const nb = { l: at(i - 1, k) === STREET, r: at(i + 1, k) === STREET, u: at(i, k - 1) === STREET, d: at(i, k + 1) === STREET };
      plan.streets.push({ x: X(i), z: Z(k), dir: d, ...nb, zebra: toTrack ? (toTrack[0] ? 'h' : 'v') : null, i, k });
      const onRing = i === ring.i0 || i === ring.i1 || k === ring.k0 || k === ring.k1;
      if (d === 'x' || toTrack) continue;
      const s = rng();
      const side = rng() < 0.5 ? 1 : -1;
      const [ox, oz] = d === 'h' ? [0, side] : [side, 0];
      if ((i + k) % 4 === 0 && !low) {
        const [lx, lz] = [X(i) + ox * step * 0.44, Z(k) + oz * step * 0.44];
        if (sight.limitAt(lx - 0.2, lz - 0.2, lx + 0.2, lz + 0.2) > 2.5) add('lamp-street', lx, lz, { yaw: yawTo(-ox, -oz) + Math.PI / 2, scale: 0.95 });
      } else if (!onRing && s < 0.2 * density) {
        add(pick(CARS), X(i) + ox * 0.36, Z(k) + oz * 0.36, { yaw: d === 'h' ? (side * Math.PI) / 2 : side > 0 ? Math.PI : 0, scale: 0.78, variant: Math.floor(rng() * 9) });
      }
    }

  yield;
  // --- town floor: pavement in the city districts, lawn patches elsewhere
  for (let k = -RING; k <= nz + RING; k++)
    for (let i = -RING; i <= nx + RING; i++) {
      if (at(i, k) === STREET || isTrack(i, k)) continue;
      const D = districtInfo(districtAt(X(i), Z(k)));
      if (D?.floor) plan.flats.push({ x: X(i), z: Z(k), w: step + 0.02, d: step + 0.02, color: D.floor, y: 0.008, tone: ((i * 7 + k * 13) & 3) / 3 });
    }

  yield;
  // --- the raised STOP plates are bigger than their cell: nothing small may touch them (the landmarks of the pads keep their place)
  const plates = Object.values(layout.tiles).filter((t) => t.big);
  const half = (LAYOUT_DEFAULTS.tileWidth * PLATE_SIZE) / 2 + 0.1;
  plan.items = plan.items.filter((it) => {
    if (it.tile) return true;
    const { hw, hd } = standSize(it, info);
    return !plates.some((t) => Math.abs(it.x - t.x) < half + hw - 0.03 && Math.abs(it.z - t.z) < half + hd - 0.03);
  });
  // a little STOP sign at the entry of the tiles every move halts at, facing the pieces that come
  for (const t of plates) {
    if (!STOP_SIGNS.has(t.type)) continue;
    const [dx, dz] = t.dir;
    const near = (x, z) => Object.values(layout.tiles).some((q) => q !== t && Math.abs(q.x - x) < step / 2 + 0.22 && Math.abs(q.z - z) < step / 2 + 0.22) || plan.items.some((it) => !it.far && Math.hypot(it.x - x, it.z - z) < 0.3 + Math.min(...(info(it.id)?.size ?? [1, 1, 1]).filter((_, n) => n !== 1)) * 0.4);
    const lane = Object.values(layout.era.routes ?? {}).find((r) => r.tileIds.includes(t.id))?.tileIds ?? layout.era.tileIds;
    const lean = leanSide(lane.slice(lane.indexOf(t.id) + 1, lane.indexOf(t.id) + 7).map((id) => layout.tiles[id])) * LEAN;
    // beside the plate where neither the chase camera nor the map camera sees it in front of a tile
    const views = [Math.atan2(dx, dz) + lean, Math.PI + SIGHT.map[0]].map((a) => [Math.sin(a), Math.cos(a)]);
    const covers = (x, z) => views.reduce((n, [vx, vz], i) => n + [0.35, 0.75, 1.15].filter((q) => Object.values(layout.tiles).some((o) => Math.max(Math.abs(x + vx * q - o.x), Math.abs(z + vz * q - o.z)) < (o.big ? half : step / 2))).length * (i ? 1 : 2), 0);
    let best = null;
    for (const side of [-1, 1])
      for (const back of [0.9, 0.2, -0.5]) {
        const [x, z] = [t.x - dx * back - dz * side * (half + 0.2), t.z - dz * back + dx * side * (half + 0.2)];
        const cost = near(x, z) ? Infinity : covers(x, z) + (0.9 - back) * 0.1;
        if (cost < (best?.cost ?? 4)) best = { x, z, cost };
      }
    if (best) signFor(add('sign-stop', best.x, best.z, { yaw: yawTo(-dx, -dz), scale: 1.1, tile: t.id, snow: 0, text: 'STOP' }));
  }
  yield;
  // --- beyond the town
  edges(plan, { T, layout, rng, add, pick, info, season, density, low, plant, W });
  yield;
  // --- traffic on the ring street
  const R = plan.ring;
  const off = 0.4;
  const drive = [{ x: R.x0 - off, z: R.z1 + off }, { x: R.x1 + off, z: R.z1 + off }, { x: R.x1 + off, z: R.z0 - off }, { x: R.x0 - off, z: R.z0 - off }];
  const back = [{ x: R.x0 + off, z: R.z1 - off }, { x: R.x0 + off, z: R.z0 + off }, { x: R.x1 - off, z: R.z0 + off }, { x: R.x1 - off, z: R.z1 - off }];
  const cars = density >= 0.9 ? 5 : density > 0.5 ? 2 : 0;
  const traffic = ['bus', 'car-taxi', 'car-sedan', 'car-delivery', 'car-hatch', 'car-van'];
  for (let n = 0; n < cars; n++) plan.movers.push({ id: traffic[n % traffic.length], variant: 1 + ((n * 3 + layout.era.lap) % 8), path: n % 2 ? back : drive, speed: 2.6 + rng() * 1.4, offset: n / cars + rng() * 0.1, scale: 0.86 });
  return plan;
}

/** Outer belts: sea, river, hills, mountains, skyline, fields, forest — and the railway with its train. */
function edges(plan, { T, rng, add, pick, info, season, density, low, plant, W }) {
  const R = plan.ring;
  const B = plan.bounds;
  const SIDES = { N: [0, -1], S: [0, 1], E: [1, 0], W: [-1, 0] };
  const len = { N: B.maxX - B.minX, S: B.maxX - B.minX, E: B.maxZ - B.minZ, W: B.maxZ - B.minZ };
  const mid = { x: (B.minX + B.maxX) / 2, z: (B.minZ + B.maxZ) / 2 };
  // a point `u` along a side (−0.5..0.5 of its length, may run past the corners) and `v` beyond the edge of the planned town
  const spot = (side, u, v) => {
    const [dx, dz] = SIDES[side];
    return { x: dx ? (dx > 0 ? B.maxX + v : B.minX - v) : mid.x + u * len[side], z: dz ? (dz > 0 ? B.maxZ + v : B.minZ - v) : mid.z + u * len[side] };
  };
  const inward = (side) => Math.atan2(-SIDES[side][0], -SIDES[side][1]);
  const water = [];
  for (const side of Object.keys(SIDES)) {
    const kind = T.edge[side];
    const L = len[side];
    const n = (gap) => Math.max(2, Math.round((L * 1.5) / gap));
    if (kind === 'sea' || kind === 'river') {
      water.push({ side, from: kind === 'river' ? 3 : 1.5, to: kind === 'river' ? 15 : 150 });
      const boats = ['boat-sail', 'boat-fishing', 'boat-tug', 'boat-speed', 'boat-house'];
      for (let q = 0; q < (low ? 3 : 7); q++) {
        const p = spot(side, (q / 6 - 0.5) * 1.1 + (rng() - 0.5) * 0.06, (kind === 'river' ? 5 : 7) + rng() * (kind === 'river' ? 6 : 18));
        add(pick(boats), p.x, p.z, { y: -0.42, yaw: rng() * 6.28, variant: Math.floor(rng() * 9), far: true, scale: 1.2 });
      }
      if (kind === 'sea') {
        const p = spot(side, 0.2, 26);
        add('ship-cargo', p.x, p.z, { y: -0.7, yaw: inward(side) + Math.PI / 2 + 0.2, far: true, scale: 1.7 });
        for (let q = 0; q < 6; q++) {
          const s = spot(side, q / 5 - 0.5, -0.6);
          add(pick(['beach-set', 'palm', 'beach-set', 'boat-row']), s.x, s.z, { variant: q, far: true });
        }
      } else {
        for (let q = 0; q < n(3.4); q++) {
          const p = spot(side, (q / (n(3.4) - 1) - 0.5) * 1.5, 19 + rng() * 2);
          add(pick(SKY), p.x, p.z, { variant: 1 + Math.floor(rng() * 5), far: true, scale: 1.2 + rng() * 0.5 });
        }
      }
    }
    if (kind === 'skyline') {
      for (const [v, gap, sc] of low ? [[4, 5, 1.3]] : [[3, 3.6, 1.15], [8, 4.2, 1.5], [14, 5.5, 2]])
        for (let q = 0; q < n(gap); q++) {
          const p = spot(side, (q / (n(gap) - 1) - 0.5) * 1.45 + (rng() - 0.5) * 0.02, v + rng() * 1.6);
          add(rng() < 0.1 ? 'sky-wide' : pick(SKY), p.x, p.z, { yaw: (Math.floor(rng() * 4) * Math.PI) / 2, variant: 1 + Math.floor(rng() * 5), far: true, scale: sc * (0.85 + rng() * 0.4) });
        }
    }
    if (kind === 'suburb' || kind === 'fields') {
      for (let q = 0; q < n(5); q++) {
        const p = spot(side, (q / (n(5) - 1) - 0.5) * 1.4, 3 + rng() * 7);
        if (kind === 'fields' && rng() < 0.6) {
          for (const e of [-1, 1]) add('soil-row', p.x + e * 1.9, p.z, { far: true, tint: pick(CROPS), yaw: 0, scale: [1.8, 1.4, 1.9] });
          if (rng() < 0.3) add(pick(['barn', 'silo', 'tractor']), p.x + 4, p.z + 1, { variant: q, far: true });
        } else add(pick(W === 'real' ? HOUSES : COTTAGES), p.x, p.z, { yaw: inward(side), variant: 1 + Math.floor(rng() * 9), far: true });
      }
    }
    // trees everywhere outside except on water
    if (kind !== 'sea') {
      const belts = low ? [[6, 3.4]] : [[1.5, 2.6], [5, 2.8], [9.5, 3.4], [15, 4.2]];
      if (kind !== 'skyline' && kind !== 'river')
        for (const [v, gap] of belts)
          for (let q = 0; q < n(gap); q++) {
            if (rng() > 0.35 + 0.5 * density) continue;
            const p = spot(side, (q / (n(gap) - 1) - 0.5) * 1.5 + (rng() - 0.5) * 0.03, v + rng() * 2.4);
            plant(p.x, p.z, 99, 'main', true);
          }
      // hills, then mountains, close the view on every side
      const high = kind === 'mountains';
      const leaf = [T.hill, season.snow ? '#ffffff' : T.hillTop ?? T.hill];
      const HILLS = [['hill-a', 3], ['hill-b', 4], ['hill-c', 4], ['hill-trees-a', low ? 0 : 2], ['hill-trees-b', low ? 0 : 2]].flatMap(([id, w]) => Array(w).fill(id));
      for (const [ids, v, gap, sc] of low ? [[HILLS, 24, 12, 2.3]] : [[HILLS, 18, 8.5, 1.45], [HILLS, 28, 11, 2.3], ...(high ? [[['mountain-green', 'mountain-c', 'mountain-b'], 41, 13, 2.1]] : [])])
        for (let q = 0; q < n(gap) + 3; q++) {
          const p = spot(side, (q / (n(gap) + 2) - 0.5) * 2 + (rng() - 0.5) * 0.03, v + rng() * 5);
          const k = sc * (0.8 + rng() * 0.45);
          add(pick(ids), p.x, p.z, { yaw: (Math.floor(rng() * 6) * Math.PI) / 3, scale: [k, k * (0.75 + rng() * 0.4), k], tint: { leaf, soil: T.hill }, far: true, y: -0.1 });
        }
    }
  }
  if (water.length) {
    plan.water = water.map(({ side, from, to }) => waterRect(B, side, from, to));
    // the belts of the neighbouring sides reach around the corner: on the water only boats, rocks and hills (= islands) stay
    plan.items = plan.items.filter((it) => !it.far || AFLOAT.test(it.id) || !onWater(plan, it.x, it.z));
  }
  // railway: a straight line outside the ring street, tunnels at both ends, one train going round
  if (T.rail) {
    const side = T.rail;
    const horizontal = side === 'N' || side === 'S';
    const line = horizontal ? (side === 'N' ? R.z0 - 5.2 : R.z1 + 5.2) : side === 'E' ? R.x1 + 5.2 : R.x0 - 5.2;
    let a = (horizontal ? B.minX : B.minZ) - 9;
    let b = (horizontal ? B.maxX : B.maxZ) + 9;
    // the line ends on the shore, not in the sea
    const crossing = (plan.water ?? []).filter((w) => (horizontal ? line > w.minZ && line < w.maxZ : line > w.minX && line < w.maxX));
    const shore = [false, false];
    for (const w of crossing) {
      const [lo, hi] = horizontal ? [w.minX, w.maxX] : [w.minZ, w.maxZ];
      if (hi < (a + b) / 2 && hi + 5.6 > a) [a, shore[0]] = [hi + 5.6, true];
      if (lo > (a + b) / 2 && lo - 5.6 < b) [b, shore[1]] = [lo - 5.6, true];
    }
    // clear the way
    plan.items = plan.items.filter((it) => {
      const s = info(it.id)?.size ?? [1, 1, 1];
      const r = (Math.max(s[0], s[2]) * (typeof it.scale === 'number' ? it.scale : it.scale[0])) / 2;
      const d = Math.abs((horizontal ? it.z : it.x) - line);
      const u = horizontal ? it.x : it.z;
      return d > r * 0.8 + 1.0 || u < a - 2 || u > b + 2 || it.y > 0.3;
    });
    plan.signs = plan.signs.filter((s) => Math.abs((horizontal ? s.z : s.x) - line) > 1.9);
    plan.rail = { horizontal, line, a, b };
    for (const [u, turn] of [[a, 1], [b, -1]]) {
      const yaw = horizontal ? (turn * Math.PI) / 2 : turn > 0 ? 0 : Math.PI;
      add('rail-tunnel', horizontal ? u - turn * 2.4 : line, horizontal ? line : u - turn * 2.4, { yaw, scale: 1.15, far: true, tint: T.hill });
    }
    if (density > 0.5) {
      const p = (u) => (horizontal ? { x: u, z: line } : { x: line, z: u });
      plan.movers.push({ id: 'train', cars: W === 'chiikawa' ? ['train-red', 'train-coach', 'train-coach'] : ['train-metro', 'train-metro', 'train-metro'], path: [p(a - (shore[0] ? 3 : 8)), p(b + (shore[1] ? 3 : 8))], open: true, speed: 6.5, offset: 0.35, y: 0.16, pause: 9 });
    }
  }
}

const waterRect = (B, side, from, to) => {
  const far = 170;
  if (side === 'N') return { side, minX: B.minX - far, maxX: B.maxX + far, minZ: B.minZ - to, maxZ: B.minZ - from };
  if (side === 'S') return { side, minX: B.minX - far, maxX: B.maxX + far, minZ: B.maxZ + from, maxZ: B.maxZ + to };
  if (side === 'E') return { side, minX: B.maxX + from, maxX: B.maxX + to, minZ: B.minZ - far, maxZ: B.maxZ + far };
  return { side, minX: B.minX - to, maxX: B.minX - from, minZ: B.minZ - far, maxZ: B.maxZ + far };
};
/** Size of the raised STOP plates in tile widths (= trackMesh STOP_PLATE.size). */
export const PLATE_SIZE = 1.3;
/** Half width / depth of an item as it stands (turned, scaled). */
export function standSize(it, info) {
  const [w, , d] = info(it.id)?.size ?? [0, 0, 0];
  const [kx, , kz] = Array.isArray(it.scale) ? it.scale : [it.scale ?? 1, 0, it.scale ?? 1];
  const [s, c] = [Math.abs(Math.sin(it.yaw ?? 0)), Math.abs(Math.cos(it.yaw ?? 0))];
  return { hw: (w * kx * c + d * kz * s) / 2, hd: (w * kx * s + d * kz * c) / 2 };
}
/** What may stand on the water. */
const AFLOAT = /^(boat|ship|buoy|dock|canoe|lighthouse|rock|hill|mountain|harbour)/;
/** Is a point on open water? */
export const onWater = (plan, x, z) => (plan.water ?? []).some((w) => x > w.minX && x < w.maxX && z > w.minZ && z < w.maxZ);

// ---------------------------------------------------------------- cheap towns (low / TV quality)
const LITE = [
  [/^(house-(?!low)|cottage-[ab]$|cottage-round|mushroom-house)/, (id) => (id.startsWith('house') ? 'house-low' : 'cottage-low')],
  [/^(money-pile|gold-bars|coins-tall)$/, (id, it) => (it.tile && id !== 'coins-tall' ? 'gold-low' : null)],
  [/^(shop|office)-(?!low)/, () => 'shop-low'],
  [/^flat-(?!low)/, () => 'flat-low'],
  [/^tower-[a-m]/, (id) => (id.charCodeAt(6) % 2 ? 'sky-d' : 'sky-f')],
  [/^car-(?!low)/, () => 'car-low'],
  [/^(stall-(fruit|food)|kuji-stall)$/, (id) => (id === 'kuji-stall' ? id : 'stall-market')],
  [/^bush(-flower)?$/, () => 'bush-low'],
  [/^(flower-(?!low)|flowerbed)/, () => 'flower-low'],
  [/^(bench|crate|barrel|sack|trash|logs|lamp-old|mushrooms?|snow-pile|gift-(round|flat|cube)|stump|sled|lily|grass-tuft|pumpkin)$/, (id, it) => (it.tile ? id : null)], // too small to be missed
];
// `*-low` ids are low-detail builds of the same pack models (scripts/build-models.mjs).
/** The cheap stand-in of an item (null = left out), scaled to the original's footprint and height; `lowOf` = kitLow for everything else. */
export function liteItem(it, info, lowOf = (id) => id) {
  const rule = LITE.find(([re]) => re.test(it.id));
  const id = rule ? rule[1](it.id, it) : lowOf(it.id);
  if (!id) return null;
  if (id === it.id) return it;
  const [a, b] = [info(it.id), info(id)];
  if (!a || !b) return it;
  const s = typeof it.scale === 'number' ? [it.scale, it.scale, it.scale] : it.scale ?? [1, 1, 1];
  if (!rule || !/^(house|shop|flat|sky|car|cottage|gold)/.test(id)) return { ...it, id };
  // buildings keep the footprint and height of what they replace
  return { ...it, id, scale: [0, 1, 2].map((k) => (s[k] * a.size[k] * (k === 1 ? 0.94 : 0.92)) / b.size[k]) };
}
