// Dev-time tool: curated CC0 model packs (Kenney, KayKit) → one small quantised kit for the 3D board.
//
//   node scripts/build-models.mjs <folder with the unpacked packs> [--out public/assets/models/kit] [--only id,id] [--report]
//
// The source folder is searched recursively for the packs (Kenney "<Pack>/Models/GLB format/<name>.glb", KayKit "<name>.gltf");
// it is NOT part of the repository and nothing here runs at game time. Per model:
//   read (GLB / glTF, node transforms) → bake the colormap texel of every corner into a colour + its atlas swatch → recolour
//   swatches (orange / teal pack defaults → our town colours) and mark tint slots → turn (front = +z), scale to the world unit,
//   footprint centre on the origin, y = 0 → drop everything no camera above the horizon can see (ID buffers, also removes hidden
//   bottoms and interiors) → quadric edge collapse down to the triangle target (colour borders are kept as constraints) → write
//   kit.bin (positions u16 in the bounding box, u8/u16 indices, one colour-triple index per triangle) + kit.json (index, palettes).
// Normals are not stored: public/js/scene/kit.js rebuilds them with a crease angle. Colours are sRGB hex in the index and become
// linear vertex colours at load, so a MeshLambertMaterial({vertexColors: true}) shows the texture's colours.
import { readFileSync, readdirSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// ---------------------------------------------------------------- recipes
// Town colours (sRGB). Pack defaults (orange / teal / slate) never reach the game: every pack maps its swatches onto these.
const C = {
  white: '#fdfaf2', cream: '#fff0d2', sand: '#ecd2a2', tan: '#dfb077', brown: '#a9683c', bark: '#8c5a36', soil: '#b5743f', stone: '#cfc9bd', rock: '#b4b0ad', slate: '#8d93a8',
  steel: '#c3cbd8', dark: '#5d6273', black: '#3b3f4d', glass: '#86d3f7', deepGlass: '#5fb3ea', red: '#ee4538', orange: '#ff8a2a', yellow: '#ffc935', gold: '#ffc02e', lime: '#a6e04a',
  leaf: '#72d043', deepLeaf: '#37b45c', teal: '#2cbcae', sky: '#58b9f2', blue: '#3a83ee', navy: '#3d56a6', purple: '#9a6be6', pink: '#ff8fbd', snow: '#f3f9ff',
};
const slot = (name, to, keep = 0.7) => ({ slot: name, to, keep });
const kenney = (dir, title, paint) => ({ match: new RegExp(`${dir.replace(/[-]/g, '\\-')}/Models/GL(B|TF) format/`), title: `Kenney ${title}`, paint });

/** Pack → where its files are + default recolouring: atlas swatch (column 0–7, row a–d) or material name → colour | slot. */
export const PACKS = {
  city: kenney('City Kit - Commercial', 'City Kit Commercial 2.1', { '3c': slot('wall', C.white, 0.5), '0c': slot('trim', C.cream, 0.5), '1c': slot('base', C.slate, 0.5), '5b': slot('glass', C.glass, 0.9), '0b': slot('accent', C.red), '1b': slot('accent', C.red), '1d': C.leaf, '4c': C.soil }),
  sub: kenney('City Kit - Suburban', 'City Kit Suburban 2.0', { '3c': slot('wall', C.white, 0.5), '0c': slot('trim', C.tan, 0.5), '1c': slot('base', C.stone, 0.4), '5b': slot('glass', C.glass, 0.9), '0b': slot('roof', C.red, 0.9), '1d': C.leaf, '4c': C.soil }),
  ind: kenney('City Kit - Industrial', 'City Kit Industrial 1.0', { '3c': slot('wall', C.leaf, 0.5), '0c': slot('roof', C.steel, 0.6), '1c': C.dark, '5b': C.glass, '1b': slot('accent', C.orange), '1d': C.leaf, '4c': C.soil }),
  road: kenney('City Kit - Roads', 'City Kit Roads 2.1', { '3c': C.steel, '2d': C.dark, '1d': C.black, '4c': C.white, '3b': C.orange, '4b': C.red, '1b': slot('body', C.deepLeaf), '5c': C.brown, '6d': C.yellow, '5d': '#ffd84a', '7d': '#4bd06a' }),
  car: kenney('Car Kit', 'Car Kit 3.1', { '3c': C.dark, '2c': C.black, '5c': C.steel, '6c': C.white, '0d': slot('glass', '#a9e2fb'), '1d': '#ffe06a', '2d': '#ef3b34', '3d': C.blue }),
  train: kenney('Train Kit', 'Train Kit 1.1', { '5d': C.dark, '7d': C.steel, '4d': C.black, '1d': C.white, '1c': C.brown, '3c': C.tan, '6c': C.yellow, '0d': slot('glass', '#a9e2fb') }),
  boat: kenney('Watercraft Pack', 'Watercraft Pack 2.1', { '5d': C.white, '2d': C.steel, '3d': C.dark, '4d': C.steel, '0d': C.glass, '6d': C.brown, '7d': C.bark, '0c': C.sand, '1d': C.black, '3c': C.yellow, '6c': C.blue, '5c': C.red, '2c': C.leaf }),
  town: kenney('Fantasy Town Kit', 'Fantasy Town Kit 2.0', { '4d': C.brown, '5d': C.bark, '1c': C.stone, '7d': C.slate, '2d': C.cream, '3d': C.leaf, '2c': '#ffe9a0', Water: '#6fd6ff', '0d': slot('awning', C.red), '1d': slot('awning', C.red) }),
  fair: kenney('Coaster Kit', 'Coaster Kit 1.0', { '5d': C.brown, '7d': C.tan, '3d': C.steel, '2d': C.dark, '4d': C.white, '4c': slot('awning', C.red), '5c': slot('awning', C.blue), '2c': C.yellow, '1c': slot('body', C.leaf) }),
  holiday: kenney('Holiday Kit', 'Holiday Kit 2.0', { '0d': C.snow, '0c': C.white, '1c': C.brown, '2c': C.bark, '3c': C.gold, '5c': C.deepLeaf, '6c': C.yellow, '6d': C.black, '5d': C.dark, '7d': C.steel, '7c': C.orange, '1b': slot('body', C.red), '3d': slot('body', C.red), '1d': slot('body', C.deepLeaf), '2d': C.pink }),
  nature: kenney('Nature Kit', 'Nature Kit 2.1', {
    grass: C.leaf, leafsGreen: slot('leaf', C.leaf), leafsDark: C.deepLeaf, leafsFall: C.orange, wood: C.tan, woodDark: C.brown, woodBark: slot('bark', C.bark), woodInner: C.sand, woodBirch: C.white, dirt: slot('soil', C.soil), dirtDark: '#8f5a30',
    stone: slot('rock', C.stone), _defaultMat: C.white, colorRed: slot('body', C.red), colorRedDark: slot('body', C.red), colorYellow: slot('body', C.yellow), colorPurple: slot('body', C.purple), colorWhite: C.white,
  }),
  plat: kenney('Platformer Kit', 'Platformer Kit 4.1', { '1c': C.gold, '3c': C.brown, '4c': C.bark, '6d': C.black, '0b': C.gold, '2b': slot('body', C.red), '7d': C.steel, '2c': C.white, '5c': C.cream }),
  pirate: kenney('Pirate Kit', 'Pirate Kit 2.1', { '1c': slot('leaf', C.leaf), '5d': C.brown, '6d': C.bark }),
  arcade: kenney('Mini Arcade', 'Mini Arcade 1.2', { '1d': C.black, '3d': C.steel, '4d': C.white, '4c': slot('body', C.red), glass: '#8fdcff', '0b': C.purple, '0d': C.dark, '2c': C.yellow, '5c': C.blue, '3c': C.orange, '7c': C.purple, '1c': C.leaf }),
  food: kenney('Food Kit', 'Food Kit 2.0', { '7d': C.white, '4c': C.leaf, '5c': C.yellow, '7c': C.red, '1d': C.black, '6c': C.orange, '4d': C.dark, '6d': C.steel, '0d': C.pink }),
  kaycity: { match: /KayKit-City-Builder-Bits.*\/gltf\//, title: 'KayKit City Builder Bits 1.0', paint: { '2a': slot('trim', C.cream, 0.5), '1a': C.white, '0d': C.glass, '1d': C.deepGlass, '6b': C.glass, '6a': C.brown, '5a': C.brown, '5b': C.sand, '5c': C.cream, '3b': C.yellow, '7b': C.dark, '4a': C.black, '4b': C.red } },
  kaymed: { match: /KayKit-Medieval-Hexagon.*\/gltf\//, title: 'KayKit Medieval Hexagon Pack 1.0', paint: { '1a': slot('wall', C.white, 0.5), '1d': slot('roof', C.red, 0.9), '6a': slot('wood', C.brown, 0.8), '5a': C.tan, '5b': C.sand, '2a': C.stone, '3a': C.dark, '4a': C.black, '6b': C.glass, '0b': '#6fd6ff', '2c': slot('rock', C.rock, 0.9), '2b': C.soil, '0c': C.lime, '6c': C.red } },
  kayres: { match: /resource-bits-1\.0\/Assets\/gltf\//, title: 'KayKit Resource Bits 1.0', paint: { '2b': slot('gold', C.gold, 0.9), '7b': slot('gem', '#57d6ff', 1), '3c': slot('bill', '#8fd66a'), '1a': C.white } },
};

export const MODELS = [];
/** m(id, source, size {w|h|d|max: world units}, triangle target, category, extra) */
const m = (id, src, fit, tris, cat, extra = {}) => MODELS.push({ id, src, fit, tris, cat, ...extra });
const BACK = { yaw: 180 };

// city towers: footprint ≈ 3, 6–9 high; glassy, front +z
for (const [k, h] of [['a', 6.4], ['b', 9], ['c', 7.6], ['d', 8.6], ['e', 8]]) m(`tower-${k}`, `city/building-skyscraper-${k}`, { h }, 640, 'tower', { ...BACK, variants: 'tower', eras: ['young', 'middle_age'], tags: ['city', 'glass'] });
m('tower-m', 'city/building-m', { h: 7 }, 900, 'tower', { ...BACK, variants: 'office', eras: ['young', 'middle_age'], tags: ['city', 'hotel'], paint: { '0b': slot('roof', C.teal, 0.9) } });
// plain blocks for the far skyline
const FAR = { '3c': slot('wall', C.white, 0.5), '0c': slot('glass', C.sky, 0.6) };
for (const [k, h] of [['a', 7.5], ['b', 9], ['d', 6.5], ['f', 8], ['g', 7.5], ['h', 7], ['l', 7], ['m', 8]]) m(`sky-${k}`, `city/low-detail-building-${k}`, { h }, 190, 'tower', { variants: 'skyline', tags: ['far', 'city'], paint: FAR });
m('sky-wide', 'city/low-detail-building-wide-b', { h: 4.6 }, 200, 'tower', { variants: 'skyline', tags: ['far', 'city'], paint: FAR });
// offices and flats
m('office-a', 'city/building-a', { h: 4.2 }, 560, 'office', { ...BACK, variants: 'office', tags: ['city'] });
m('office-d', 'city/building-d', { h: 4.2 }, 560, 'office', { ...BACK, variants: 'office', tags: ['city'] });
m('office-e', 'city/building-e', { w: 4.6 }, 700, 'office', { ...BACK, variants: 'office', tags: ['city', 'clinic'] });
m('office-i', 'city/building-i', { h: 4.8 }, 860, 'office', { ...BACK, variants: 'office', tags: ['city', 'shopfront'] });
m('office-l', 'city/building-l', { h: 5.8 }, 900, 'office', { ...BACK, variants: 'office', tags: ['city', 'shopfront'] });
// shop streets
m('shop-f', 'city/building-f', { h: 4.6 }, 780, 'shop', { ...BACK, variants: 'shop', tags: ['city'] });
m('shop-g', 'city/building-g', { h: 4.6 }, 780, 'shop', { ...BACK, variants: 'shop', tags: ['city'] });
m('shop-h', 'city/building-h', { h: 3.8 }, 640, 'shop', { ...BACK, variants: 'shop', tags: ['city'], paint: { '1c': slot('wall', C.white, 0.5), '3c': slot('base', C.cream, 0.5) } });
m('shop-k', 'city/building-k', { w: 5.2 }, 1000, 'shop', { ...BACK, variants: 'shop', tags: ['city', 'wide'] });
const STRIPES = { '1c': slot('awning', C.red), '6c': slot('awning', C.red) };
m('shop-awning', 'kaycity/building_A_withoutBase', { w: 2.7 }, 420, 'shop', { variants: 'shop', tags: ['awning'], paint: { ...STRIPES, '2b': slot('wall', C.sky, 0.6), '3c': slot('base', C.teal, 0.6) } });
m('shop-brick', 'kaycity/building_E_withoutBase', { w: 4 }, 640, 'shop', { variants: 'shop', tags: ['awning', 'wide'], paint: { ...STRIPES, '5a': slot('wall', C.pink, 0.6), '3b': slot('base', C.cream, 0.6), '0b': C.glass } });
m('shop-corner', 'kaycity/building_H_withoutBase', { h: 5.4 }, 800, 'shop', { variants: 'shop', tags: ['awning', 'wide'], paint: { '2b': slot('wall', C.sky, 0.6), '3b': slot('base', C.yellow, 0.6), '7a': slot('awning', C.red) } });
m('flat-c', 'kaycity/building_C_withoutBase', { w: 2.6 }, 480, 'apartment', { variants: 'shop', tags: ['row'], paint: { '7c': slot('wall', '#ff8f7d', 0.6), '0b': C.glass } });
m('flat-d', 'kaycity/building_D_withoutBase', { w: 3.3 }, 560, 'apartment', { variants: 'shop', tags: ['row'], paint: { '2c': slot('wall', '#93dd8c', 0.6), '5b': slot('base', C.cream, 0.6), '2b': C.glass, '7b': C.brown } });
m('flat-f', 'kaycity/building_F_withoutBase', { w: 4 }, 720, 'apartment', { variants: 'shop', tags: ['row', 'wide'], paint: { '7c': slot('wall', C.pink, 0.6), '3b': slot('base', C.yellow, 0.6), '5b': C.cream, '2b': C.glass } });
// houses: footprint ≈ 3–4
for (const [k, w, t] of [['a', 3.8, 520], ['c', 3.6, 540], ['d', 3.6, 600], ['e', 3.4, 600], ['f', 3.4, 600], ['h', 3.2, 420], ['i', 3.4, 440], ['j', 3.6, 540], ['k', 2.8, 460], ['m', 3.4, 520], ['o', 3, 560], ['s', 3.2, 600]])
  m(`house-${k}`, `sub/building-type-${k}`, { w }, t, 'house', { variants: 'house', tags: ['suburb'], colorW: 3 });
m('house-n', 'sub/building-type-n', { w: 4.6 }, 640, 'house', { variants: 'house', tags: ['suburb', 'wide'] });
m('house-t', 'sub/building-type-t', { w: 4.2 }, 760, 'house', { variants: 'house', tags: ['suburb', 'wide'], colorW: 3 });
m('house-modern', 'sub/building-type-q', { w: 3.6 }, 520, 'house', { variants: 'office', tags: ['suburb', 'modern'], paint: { '1c': slot('accent', C.orange, 0.5) } });
m('cottage-a', 'kaymed/building_home_A_red', { w: 2.6 }, 560, 'house', { variants: 'cottage', tags: ['cottage'], world: 'chiikawa' });
m('cottage-b', 'kaymed/building_home_B_red', { w: 2.4 }, 640, 'house', { variants: 'cottage', tags: ['cottage'], world: 'chiikawa' });
// works and harbour
m('warehouse-a', 'ind/building-s', { w: 5.6 }, 520, 'industrial', { ...BACK, variants: 'warehouse', tags: ['harbour'] });
m('warehouse-b', 'ind/building-i', { w: 3.4 }, 480, 'industrial', { ...BACK, variants: 'warehouse', tags: ['harbour'] });
m('factory', 'ind/building-k', { w: 4.6 }, 480, 'industrial', { ...BACK, variants: 'warehouse', tags: ['works'] });
m('chimney', 'ind/chimney-medium', { h: 5 }, 150, 'industrial', { paint: { '3c': C.white, '1b': slot('accent', C.red), '0c': C.stone }, tags: ['works'] });
m('tank', 'ind/detail-tank', { w: 2 }, 150, 'industrial', { paint: { '1b': slot('accent', C.white, 0.6), '0c': C.steel }, tags: ['harbour'] });
// street furniture (street lamps ≈ 2.4 high)
m('lamp-street', 'road/light-curved', { h: 2.5 }, 80, 'street', { yaw: 180, tags: ['lamp'] });
m('lamp-double', 'road/light-curved-double', { h: 2.5 }, 120, 'street', { tags: ['lamp'] });
m('lamp-old', 'town/lantern', { h: 2 }, 140, 'street', { paint: { '1c': slot('body', C.navy), '7d': slot('body', C.navy) }, tags: ['lamp', 'park'] });
m('traffic-light', 'road/traffic-light', { h: 2.1 }, 180, 'street', { yaw: 90 });
m('sign-stop', 'road/road-sign-stop', { h: 1.5 }, 90, 'street', { yaw: 90, tags: ['sign'] });
m('sign-highway', 'road/sign-highway', { h: 2.6 }, 150, 'street', { yaw: 90, tags: ['sign'] });
m('cone', 'road/construction-cone', { h: 0.45 }, 60, 'street');
m('barrier', 'road/construction-barrier', { h: 0.6 }, 60, 'street', { yaw: 90, paint: { '3c': C.white } });
m('pole', 'road/electricity-pole-single', { h: 3.4 }, 130, 'street', { yaw: 90, tags: ['wire'] });
m('dumpster', 'kaycity/dumpster', { w: 1 }, 110, 'street', { paint: { '2c': slot('body', C.deepLeaf) } });
m('hydrant', 'kaycity/firehydrant', { h: 0.55 }, 90, 'street');
m('bench', 'fair/bench', { w: 1.2 }, 98, 'street', { ...BACK, tags: ['park'] });
m('trash', 'fair/trash', { h: 0.6 }, 70, 'street', { tags: ['park'] });
m('parasol', 'city/detail-parasol-a', { h: 1.5 }, 90, 'street', { paint: { '0b': slot('awning', C.red), '0c': C.steel, '1c': C.dark, '3c': C.white }, tags: ['park', 'beach'] });
m('fountain', 'town/fountain-square-detail', { w: 3 }, 280, 'park', { tags: ['park'] });
m('planter', 'sub/planter', { w: 1.3 }, 170, 'park', { paint: { '0c': C.cream }, tags: ['park'] });
m('fence', 'sub/fence', { w: 1.6 }, 60, 'fence', { paint: { '4c': slot('body', C.brown) } });
m('fence-white', 'nature/fence_simple', { w: 1.6 }, 60, 'fence', { paint: { wood: slot('body', C.white), woodDark: slot('body', C.white) } });
m('fence-planks', 'nature/fence_planks', { w: 1.6 }, 90, 'fence', { paint: { wood: slot('body', C.tan) } });
m('park-gate', 'fair/park-entrance', { w: 6 }, 620, 'park', { tags: ['fair', 'gate'], paint: { '3d': slot('roof', C.sky), '2c': C.yellow } });
// vehicles: length ≈ 1.7–2.6, front +z, wheels baked in; `body` is the paint
const car = (id, src, d, t, body, extra = {}) => m(id, `car/${src}`, { d }, t, 'vehicle', { ...extra, drop: 0.05, colorW: 7, paint: { ...Object.fromEntries(body.map((s) => [s, slot('body', extra.color ?? C.red, 0.5)])), ...extra.paint }, tags: ['car', ...(extra.tags ?? [])] });
car('car-sedan', 'sedan', 1.75, 460, ['6b'], { variants: 'car' });
car('car-hatch', 'hatchback-sports', 1.75, 440, ['3b'], { variants: 'car', color: C.yellow });
car('car-suv', 'suv', 1.8, 480, ['3b'], { variants: 'car', color: C.leaf });
car('car-van', 'van', 1.9, 460, ['7b'], { variants: 'car', color: C.sky });
car('car-pickup', 'truck', 2, 480, ['3b'], { variants: 'car', color: C.teal });
car('car-taxi', 'taxi', 1.75, 460, ['4b'], { color: '#ffb51f', tags: ['taxi'] });
car('car-police', 'police', 1.9, 500, ['6c'], { color: C.white, paint: { '3c': C.navy }, tags: ['service'] });
car('car-ambulance', 'ambulance', 2.1, 500, ['6b'], { color: C.red, tags: ['service'] });
car('car-fire', 'firetruck', 2.4, 500, ['6b'], { color: '#e8332b', tags: ['service'] });
car('car-delivery', 'delivery', 2.1, 480, ['3b'], { variants: 'car', color: C.orange, tags: ['truck'] });
car('car-garbage', 'garbage-truck', 2.3, 500, ['3b'], { color: C.lime, tags: ['truck', 'service'] });
car('tractor', 'tractor', 1.7, 500, ['4b'], { color: C.red, tags: ['farm'] });
// railway: track piece 2 long, trains ≈ 3.2–4.2 long, front +z, wheels on y = 0 (put them at rail height 0.16)
const train = (id, src, d, t, paint = {}, extra = {}) => m(id, `train/${src}`, { d }, t, 'train', { drop: 0.05, paint, ...extra });
train('train-steam', 'train-locomotive-c', 3.4, 700, { '1b': slot('body', '#2f3b57'), '2d': C.red }, { variants: 'car' });
train('train-red', 'train-locomotive-b', 3.2, 560, { '2d': slot('body', C.red) }, { variants: 'car' });
train('train-coal', 'train-carriage-coal', 3.3, 380, { '5d': slot('body', C.brown) });
train('train-container', 'train-carriage-container-red', 3.3, 420, { '2d': slot('body', C.sky) }, { variants: 'car', drop: 0.16 });
train('train-lumber', 'train-carriage-lumber', 3.3, 400);
train('train-ktx', 'train-electric-bullet-a', 3.8, 620, { '1b': slot('body', C.blue), '1d': C.white }, { tags: ['ktx'] });
train('train-metro', 'train-electric-city-a', 3.2, 460, { '2d': slot('body', C.red) }, { variants: 'car', tags: ['metro'] });
m('rail', 'train/track-detailed', { d: 2 }, 110, 'train', { tags: ['track'], paint: { '7d': C.slate } });
// water
m('boat-row', 'boat/boat-row-small', { d: 1.7 }, 130, 'boat', { tags: ['harbour', 'beach'] });
m('boat-sail', 'boat/boat-sail-a', { h: 3.2 }, 260, 'boat', { variants: 'car', paint: { '5c': slot('body', C.red) }, tags: ['harbour', 'beach'] });
m('boat-speed', 'boat/boat-speed-e', { d: 2.2 }, 220, 'boat', { variants: 'car', paint: { '5c': slot('body', C.red) }, tags: ['harbour'] });
m('boat-fishing', 'boat/boat-fishing-small', { d: 2.9 }, 230, 'boat', { variants: 'car', paint: { '6c': slot('body', C.blue) }, tags: ['harbour'] });
m('boat-tug', 'boat/boat-tug-c', { d: 2.6 }, 190, 'boat', { variants: 'car', paint: { '3c': slot('body', C.yellow) }, tags: ['harbour'] });
m('boat-house', 'boat/boat-house-c', { d: 4 }, 340, 'boat', { variants: 'car', paint: { '6c': slot('body', C.teal) }, tags: ['harbour'] });
m('ship-cargo', 'boat/ship-cargo-a', { d: 9 }, 700, 'boat', { tags: ['harbour', 'big'], paint: { '3d': slot('body', C.navy), '5c': C.red } });
m('ship-liner', 'boat/ship-ocean-liner-small', { d: 9.5 }, 900, 'boat', { tags: ['harbour', 'big'], paint: { '3d': slot('body', C.navy), '6d': C.red, '2d': C.navy, '0c': C.sand } });
m('buoy', 'boat/buoy', { h: 0.9 }, 90, 'boat', { tags: ['harbour', 'beach'] });
m('container', 'boat/cargo-container-a', { d: 1.9 }, 90, 'boat', { variants: 'car', paint: { '5c': slot('body', C.red) }, tags: ['harbour'] });
// stalls and fairs
m('stall-market', 'town/stall-red', { w: 1.7 }, 230, 'stall', { yaw: 90, variants: 'awning', tags: ['market'] });
m('stall-food', 'fair/stall-food', { w: 1.8 }, 300, 'stall', { yaw: 180, paint: { '3d': slot('awning', C.red) }, variants: 'awning', tags: ['fair'] });
m('stall-drinks', 'fair/stall-drinks', { w: 1.8 }, 240, 'stall', { yaw: 180, paint: { '3d': slot('awning', C.sky), '4c': C.red }, variants: 'awning', tags: ['fair'] });
m('cart', 'town/cart', { d: 1.9 }, 420, 'stall', { tags: ['market', 'farm'] });
m('vending', 'arcade/vending-machine', { h: 1.35 }, 130, 'stall', { variants: 'car', tags: ['city'] });
m('claw-machine', 'arcade/claw-machine', { h: 1.5 }, 260, 'stall', { variants: 'car', tags: ['fair'] });
m('prize-wheel', 'arcade/prize-wheel', { h: 1.7 }, 200, 'stall', { tags: ['fair'], paint: { '1d': C.red } });
// farm and countryside
m('windmill', 'kaymed/building_windmill_red', { h: 5.2 }, 860, 'farm', { variants: 'cottage', tags: ['cottage'], drop: 0.12 });
m('watermill', 'town/watermill', { h: 2.4 }, 380, 'farm', { tags: ['cottage'], full: true });
m('well', 'kaymed/building_well_red', { w: 1.3 }, 260, 'farm', { variants: 'cottage', tags: ['cottage'] });
m('crop-leaf', 'nature/crops_leafsStageA', { h: 0.5 }, 76, 'farm', { tags: ['crop'], full: true });
m('crop-carrot', 'nature/crop_carrot', { h: 0.5 }, 90, 'farm', { tags: ['crop'], full: true });
m('crop-wheat', 'nature/crops_wheatStageB', { h: 0.8 }, 140, 'farm', { tags: ['crop'], paint: { woodInner: slot('leaf', '#f6c944', 0.9), _defaultMat: '#f6c944' }, full: true });
m('soil-row', 'nature/crops_dirtDoubleRow', { w: 2 }, 70, 'farm', { tags: ['crop'] });
m('pumpkin', 'food/pumpkin', { w: 0.55 }, 110, 'farm', { tags: ['crop', 'autumn'] });
m('wheelbarrow', 'kaymed/wheelbarrow', { d: 1.1 }, 150, 'farm', { drop: 0.1 });
m('barrel', 'kaymed/barrel', { h: 0.6 }, 100, 'farm', { tags: ['market'] });
m('crate', 'kaymed/crate_A_big', { w: 0.6 }, 100, 'farm', { tags: ['market', 'harbour'] });
m('sack', 'kaymed/sack', { d: 0.6 }, 70, 'farm', { tags: ['market'] });
// nature: rocks, hills, flowers, small things (trees and bushes are procedural: landmarks.js)
m('rock-a', 'nature/stone_largeA', { w: 1.2 }, 80, 'rock');
m('rock-b', 'nature/stone_largeB', { w: 1.3 }, 85, 'rock', { paint: { _defaultMat: slot('rock', C.white) } });
m('rock-c', 'nature/stone_tallC', { h: 1.1 }, 40, 'rock', { paint: { _defaultMat: slot('rock', C.white) } });
m('rock-tall', 'nature/stone_tallA', { h: 1.8 }, 120, 'rock', { paint: { _defaultMat: slot('rock', C.white) } });
m('rock-grass', 'nature/rock_largeC', { w: 1.6 }, 72, 'rock', { paint: { dirt: slot('rock', C.sand), grass: C.lime } });
m('mountain-a', 'kaymed/mountain_A', { w: 6 }, 120, 'rock', { tags: ['far'] });
m('mountain-b', 'kaymed/mountain_B', { w: 6 }, 120, 'rock', { tags: ['far'] });
m('mountain-c', 'kaymed/mountain_C', { w: 6.5 }, 180, 'rock', { tags: ['far'] });
m('stump', 'nature/stump_round', { w: 0.6 }, 50, 'forest');
m('logs', 'nature/log_stack', { d: 1.3 }, 120, 'forest');
m('mushroom', 'nature/mushroom_red', { h: 0.5 }, 48, 'forest', { full: true });
m('mushrooms', 'nature/mushroom_redGroup', { h: 0.6 }, 130, 'forest', { full: true, world: 'chiikawa' });
m('tent', 'nature/tent_smallOpen', { d: 2 }, 160, 'forest', { variants: 'awning', full: true, tags: ['camp'] });
m('signpost', 'nature/sign', { h: 0.95 }, 44, 'forest', { ...BACK, tags: ['sign'] });
m('bridge', 'nature/bridge_wood', { w: 2.4 }, 180, 'forest', { tags: ['water'] });
m('canoe', 'nature/canoe', { d: 1.9 }, 140, 'boat', { tags: ['beach'], full: true });
m('lily', 'nature/lily_large', { w: 0.8 }, 70, 'flower', { tags: ['water'], full: true });
m('flower-tulip', 'nature/flower_redA', { h: 0.42 }, 76, 'flower', { variants: 'flower', full: true });
m('flower-daisy', 'nature/flower_yellowC', { h: 0.34 }, 78, 'flower', { variants: 'flower', full: true });
m('flower-bell', 'nature/flower_purpleB', { h: 0.4 }, 90, 'flower', { variants: 'flower', full: true });
m('palm', 'nature/tree_palmShort', { h: 2.9 }, 170, 'tree', { tags: ['palm', 'beach'], full: true });
m('palm-bend', 'pirate/palm-bend', { h: 3.2 }, 180, 'tree', { tags: ['palm', 'beach'], full: true });
m('dock', 'pirate/structure-platform-dock', { w: 2 }, 200, 'boat', { tags: ['harbour', 'beach'] });
// winter and presents
m('snowman', 'holiday/snowman-hat', { h: 1.35 }, 260, 'winter', { tags: ['snow'] });
m('snow-pile', 'holiday/snow-pile', { w: 1.3 }, 90, 'winter', { tags: ['snow'] });
m('sled', 'holiday/sled', { d: 1.2 }, 130, 'winter', { tags: ['snow'] });
m('tree-xmas', 'holiday/tree-decorated', { h: 3 }, 420, 'winter', { drop: 0.03, tags: ['snow', 'party'] });
m('candy-cane', 'holiday/candy-cane-red', { h: 0.9 }, 84, 'winter', { tags: ['party'] });
m('gift-cube', 'holiday/present-a-cube', { h: 0.65 }, 140, 'prize', { variants: 'car', paint: { '0c': slot('body', C.red), '3d': slot('ribbon', C.yellow) }, tags: ['party'] });
m('gift-flat', 'holiday/present-a-rectangle', { w: 0.8 }, 140, 'prize', { variants: 'car', paint: { '0c': slot('body', C.sky), '3d': slot('ribbon', C.white) }, tags: ['party'] });
m('gift-round', 'holiday/present-a-round', { h: 0.65 }, 150, 'prize', { variants: 'car', paint: { '0c': slot('body', C.pink), '3d': slot('ribbon', C.white) }, tags: ['party'] });
// money and prizes
m('chest', 'plat/chest', { w: 0.95 }, 180, 'prize', { tags: ['gold'], paint: { '6d': C.dark } });
m('coins', 'kayres/Money_Coins_Stack_Small', { h: 0.5 }, 140, 'prize', { tags: ['gold'] });
m('coins-tall', 'kayres/Money_Coins_Stack_Large', { h: 0.95 }, 180, 'prize', { tags: ['gold'] });
m('gold-bars', 'kayres/Gold_Bars_Stack_Small', { w: 0.9 }, 200, 'prize', { tags: ['gold'], crease: 20 });
m('gold-nuggets', 'kayres/Gold_Nuggets', { w: 0.9 }, 180, 'prize', { tags: ['gold'], crease: 20 });
m('money-pile', 'kayres/Money_Pile_Small', { w: 1.1 }, 280, 'prize', { tags: ['gold'] });
m('bills', 'kayres/Money_Bills_Stack_Small', { d: 0.7 }, 120, 'prize', { tags: ['gold'] });
m('gems', 'kayres/Gems_Pile_Small', { w: 0.9 }, 200, 'prize', { tags: ['gold'], crease: 15 });
m('star', 'plat/star', { h: 0.6 }, 30, 'prize', { paint: { '0b': slot('body', C.yellow) }, full: true });
m('heart', 'plat/heart', { h: 0.6 }, 44, 'prize', { variants: 'flower', full: true });
m('flag', 'plat/flag', { h: 1.6 }, 90, 'prize', { variants: 'car', full: true });
// shop toppers
m('food-burger', 'food/burger', { w: 1 }, 180, 'food', { paint: { '2c': C.orange, '1c': C.brown } });
m('food-ramen', 'food/bowl-broth', { d: 1.1 }, 170, 'food', { paint: { '7d': slot('body', C.red), '2b': slot('body', C.red), '0c': '#ffb347', '2c': '#ffdf8a' }, tags: ['ramen'] });
m('food-chicken', 'food/turkey', { w: 1.1 }, 190, 'food', { paint: { '1c': '#e08a33', '2c': C.cream } });
m('food-icecream', 'food/ice-cream', { h: 1.1 }, 70, 'food', { paint: { '2c': C.tan, '0d': slot('body', C.pink) } });
m('food-donut', 'food/donut-sprinkles', { d: 1 }, 130, 'food', { paint: { '2c': C.tan, '0d': slot('body', C.pink) } });
m('food-coffee', 'food/cup-coffee', { h: 0.7 }, 90, 'food', { paint: { '1d': C.brown } });

// horizon and countryside: the packs' own hills, grassy mountains, fields and tents
const GRASSY = { '0c': slot('leaf', C.leaf, 0.8), '2b': slot('soil', C.soil, 0.8) };
for (const k of ['a', 'b', 'c']) m(`hill-${k}`, `kaymed/hills_${k.toUpperCase()}`, { w: 7 }, 110, 'mountain', { tags: ['far', 'hill'], paint: GRASSY });
for (const k of ['a', 'b']) m(`hill-trees-${k}`, `kaymed/hills_${k.toUpperCase()}_trees`, { w: 7 }, 260, 'mountain', { tags: ['far', 'hill'], paint: GRASSY });
m('mountain-green', 'kaymed/mountain_B_grass', { w: 7 }, 140, 'mountain', { tags: ['far'], paint: GRASSY });
m('field-grain', 'kaymed/building_grain', { w: 3.6 }, 260, 'farm', { tags: ['crop'] });
m('tent-big', 'nature/tent_detailedOpen', { w: 3.2 }, 230, 'stall', { full: true, tags: ['fair'] });
// low-detail builds of the same pack models for the low / TV quality
m('house-low', 'sub/building-type-h', { w: 3.2 }, 100, 'house', { variants: 'house', tags: ['lite'], colorW: 3 });
m('cottage-low', 'kaymed/building_home_A_red', { w: 2.6 }, 120, 'house', { variants: 'cottage', tags: ['lite'] });
m('shop-low', 'kaycity/building_A_withoutBase', { w: 2.7 }, 110, 'shop', { variants: 'shop', tags: ['lite'], paint: { ...STRIPES, '2b': slot('wall', C.sky, 0.6), '3c': slot('base', C.teal, 0.6) } });
m('flat-low', 'kaycity/building_C_withoutBase', { w: 2.6 }, 180, 'apartment', { variants: 'shop', tags: ['lite'], paint: { '7c': slot('wall', '#ff8f7d', 0.6), '0b': C.glass } });
car('car-low', 'sedan', 1.75, 150, ['6b'], { variants: 'car', color: C.yellow, tags: ['lite'] });
m('flower-low', 'nature/flower_redA', { h: 0.42 }, 26, 'flower', { variants: 'flower', full: true, tags: ['lite'] });
m('gold-low', 'kayres/Gold_Bars_Stack_Small', { w: 0.9 }, 96, 'prize', { tags: ['gold', 'lite'], crease: 20 });

// ---------------------------------------------------------------- vectors
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const norm = (a) => {
  const l = len(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const mul = (a, b) => {
  const o = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
};
const nodeMatrix = (n) => {
  if (n.matrix) return n.matrix;
  const [x, y, z, w] = n.rotation ?? [0, 0, 0, 1];
  const [sx, sy, sz] = n.scale ?? [1, 1, 1];
  const [tx, ty, tz] = n.translation ?? [0, 0, 0];
  return [
    (1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0,
    2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0,
    2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0,
    tx, ty, tz, 1,
  ];
};

// ---------------------------------------------------------------- reading
const VIEW = { 5120: ['getInt8', 1, 127], 5121: ['getUint8', 1, 255], 5122: ['getInt16', 2, 32767], 5123: ['getUint16', 2, 65535], 5125: ['getUint32', 4, 1], 5126: ['getFloat32', 4, 1] };
const NUM = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
const textures = new Map();
const texture = (file) => {
  if (!textures.has(file)) textures.set(file, sharp(file).removeAlpha().raw().toBuffer({ resolveWithObject: true }).then(({ data, info }) => ({ data, w: info.width, h: info.height })));
  return textures.get(file);
};
const linToByte = (c) => Math.round(255 * (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055));

/** GLB / glTF → triangle soup {pos (9 per triangle), col ([r,g,b] sRGB per corner), sw (swatch or material name per triangle)}. */
export async function readModel(file, { skip = null } = {}) {
  const b = readFileSync(file);
  let json;
  let bin = null;
  if (b.readUInt32LE(0) === 0x46546c67) {
    for (let o = 12; o < b.length; ) {
      const l = b.readUInt32LE(o);
      const t = b.readUInt32LE(o + 4);
      const c = b.subarray(o + 8, o + 8 + l);
      if (t === 0x4e4f534a) json = JSON.parse(c.toString('utf8'));
      else if (t === 0x004e4942) bin = c;
      o += 8 + l;
    }
  } else json = JSON.parse(b.toString('utf8'));
  const dir = path.dirname(file);
  const bufs = (json.buffers ?? []).map((x) => (x.uri ? readFileSync(path.join(dir, decodeURIComponent(x.uri))) : bin));
  const accessor = (i) => {
    const a = json.accessors[i];
    const v = json.bufferViews[a.bufferView];
    const [get, bytes, div] = VIEW[a.componentType];
    const n = NUM[a.type];
    const stride = v.byteStride ?? n * bytes;
    const base = (v.byteOffset ?? 0) + (a.byteOffset ?? 0);
    const buf = bufs[v.buffer];
    const dv = new DataView(buf.buffer, buf.byteOffset, buf.length);
    const out = new Float64Array(a.count * n);
    for (let k = 0; k < a.count; k++) for (let j = 0; j < n; j++) out[k * n + j] = dv[get](base + k * stride + j * bytes, true) / (a.normalized ? div : 1);
    return out;
  };
  const mats = [];
  for (const m of json.materials ?? []) {
    const p = m.pbrMetallicRoughness ?? {};
    let tex = null;
    if (p.baseColorTexture) {
      const im = json.images[json.textures[p.baseColorTexture.index].source];
      if (im.uri) tex = await texture(path.join(dir, decodeURIComponent(im.uri)));
    }
    mats.push({ name: m.name, f: (p.baseColorFactor ?? [1, 1, 1]).slice(0, 3).map(linToByte), tex });
  }
  const out = { pos: [], col: [], sw: [] };
  const visit = (i, M) => {
    const n = json.nodes[i];
    if (skip?.test(n.name ?? '')) return;
    const W = mul(M, nodeMatrix(n));
    for (const p of n.mesh != null ? json.meshes[n.mesh].primitives : []) {
      const P = accessor(p.attributes.POSITION);
      const U = p.attributes.TEXCOORD_0 != null ? accessor(p.attributes.TEXCOORD_0) : null;
      const I = p.indices != null ? accessor(p.indices) : Float64Array.from({ length: P.length / 3 }, (_, k) => k);
      const mat = mats[p.material] ?? { f: [255, 255, 255], tex: null, name: '-' };
      const det = W[0] * (W[5] * W[10] - W[6] * W[9]) - W[4] * (W[1] * W[10] - W[2] * W[9]) + W[8] * (W[1] * W[6] - W[2] * W[5]);
      for (let k = 0; k < I.length; k += 3) {
        let su = 0;
        let sv = 0;
        for (const v of det < 0 ? [I[k], I[k + 2], I[k + 1]] : [I[k], I[k + 1], I[k + 2]]) {
          const [x, y, z] = [P[v * 3], P[v * 3 + 1], P[v * 3 + 2]];
          out.pos.push(W[0] * x + W[4] * y + W[8] * z + W[12], W[1] * x + W[5] * y + W[9] * z + W[13], W[2] * x + W[6] * y + W[10] * z + W[14]);
          if (mat.tex && U) {
            const u = U[v * 2] - Math.floor(U[v * 2]);
            const w = U[v * 2 + 1] - Math.floor(U[v * 2 + 1]);
            su += u;
            sv += w;
            const o = (Math.min(mat.tex.h - 1, Math.floor(w * mat.tex.h)) * mat.tex.w + Math.min(mat.tex.w - 1, Math.floor(u * mat.tex.w))) * 3;
            out.col.push([mat.tex.data[o], mat.tex.data[o + 1], mat.tex.data[o + 2]]);
          } else out.col.push(mat.f);
        }
        out.sw.push(mat.tex && U ? `${Math.floor((su / 3) * 8)}${'abcd'[Math.floor((sv / 3) * 4)]}` : mat.name); // atlas cell (8 × 4) or material
      }
    }
    for (const c of n.children ?? []) visit(c, W);
  };
  for (const r of json.scenes?.[json.scene ?? 0]?.nodes ?? [0]) visit(r, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  return out;
}

// ---------------------------------------------------------------- mesh
const bounds = (V) => {
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (const p of V)
    for (let k = 0; k < 3; k++) {
      if (p[k] < lo[k]) lo[k] = p[k];
      if (p[k] > hi[k]) hi[k] = p[k];
    }
  return { lo, hi, size: sub(hi, lo) };
};
/** Soup + palette index per corner → {V, F: [{v: [a,b,c], c: [i,j,k]}]} welded by position; degenerate / duplicate faces dropped. */
function weld(pos, ci, eps) {
  const map = new Map();
  const seen = new Set();
  const V = [];
  const F = [];
  const id = (i) => {
    const p = [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]];
    const k = p.map((x) => Math.round(x / eps)).join(',');
    if (!map.has(k)) map.set(k, V.push(p) - 1);
    return map.get(k);
  };
  for (let t = 0; t < pos.length / 9; t++) {
    const v = [id(t * 3), id(t * 3 + 1), id(t * 3 + 2)];
    if (v[0] === v[1] || v[1] === v[2] || v[0] === v[2]) continue;
    const r = v.indexOf(Math.min(...v));
    const k = [v[r], v[(r + 1) % 3], v[(r + 2) % 3]].join(',');
    if (seen.has(k)) continue;
    seen.add(k);
    F.push({ v, c: [ci[t * 3], ci[t * 3 + 1], ci[t * 3 + 2]] });
  }
  return { V, F };
}
const faceCross = (V, f) => cross(sub(V[f.v[1]], V[f.v[0]]), sub(V[f.v[2]], V[f.v[0]]));

/** Visible pixels per face over orthographic ID buffers from cameras above the horizon (`full`: also from below). */
function visibility({ V, F }, { res = 320, azs = 12, full = false } = {}) {
  const count = new Float64Array(F.length);
  const { lo, hi } = bounds(V);
  const c = lo.map((x, k) => (x + hi[k]) / 2);
  const R = len(sub(hi, lo)) / 2 || 1;
  const N = F.map((f) => norm(faceCross(V, f)));
  const depth = new Float32Array(res * res);
  const ids = new Int32Array(res * res);
  for (const el of full ? [-60, -20, 6, 28, 55, 88] : [6, 28, 55, 88])
    for (let a = 0; a < (el > 80 ? 1 : azs); a++) {
      const A = ((a + (el > 40 ? 0.5 : 0)) / azs) * Math.PI * 2;
      const E = (el * Math.PI) / 180;
      const d = [Math.sin(A) * Math.cos(E), Math.sin(E), Math.cos(A) * Math.cos(E)];
      const rx = [Math.cos(A), 0, -Math.sin(A)];
      const up = cross(d, rx);
      depth.fill(-1e9);
      ids.fill(-1);
      const P = V.map((p) => {
        const q = sub(p, c);
        return [((dot(q, rx) / R) * 0.5 + 0.5) * res, ((dot(q, up) / R) * 0.5 + 0.5) * res, dot(q, d)];
      });
      for (let i = 0; i < F.length; i++) {
        if (dot(N[i], d) <= 0.001) continue;
        const [p, q, s] = F[i].v.map((v) => P[v]);
        const ar = (q[0] - p[0]) * (s[1] - p[1]) - (q[1] - p[1]) * (s[0] - p[0]);
        if (Math.abs(ar) < 1e-9) continue;
        const x0 = Math.max(0, Math.floor(Math.min(p[0], q[0], s[0])));
        const x1 = Math.min(res - 1, Math.ceil(Math.max(p[0], q[0], s[0])));
        const y0 = Math.max(0, Math.floor(Math.min(p[1], q[1], s[1])));
        const y1 = Math.min(res - 1, Math.ceil(Math.max(p[1], q[1], s[1])));
        for (let y = y0; y <= y1; y++)
          for (let x = x0; x <= x1; x++) {
            const X = x + 0.5;
            const Y = y + 0.5;
            const w0 = ((q[0] - X) * (s[1] - Y) - (q[1] - Y) * (s[0] - X)) / ar;
            const w1 = ((s[0] - X) * (p[1] - Y) - (s[1] - Y) * (p[0] - X)) / ar;
            const w2 = 1 - w0 - w1;
            if (w0 < -1e-6 || w1 < -1e-6 || w2 < -1e-6) continue;
            const z = w0 * p[2] + w1 * q[2] + w2 * s[2];
            const o = y * res + x;
            if (z > depth[o]) {
              depth[o] = z;
              ids[o] = i;
            }
          }
      }
      for (let o = 0; o < ids.length; o++) if (ids[o] >= 0) count[ids[o]]++;
    }
  return count;
}
const cull = (m, opts) => {
  const vis = visibility(m, opts);
  return { V: m.V, F: m.F.filter((_, i) => vis[i] > 0) };
};

/** Faces grouped by connected shell. */
function shells({ V, F }) {
  const p = V.map((_, i) => i);
  const find = (x) => {
    while (p[x] !== x) x = p[x] = p[p[x]];
    return x;
  };
  for (const f of F) {
    p[find(f.v[0])] = find(f.v[1]);
    p[find(f.v[1])] = find(f.v[2]);
  }
  const m = new Map();
  for (const f of F) {
    const r = find(f.v[0]);
    if (!m.has(r)) m.set(r, []);
    m.get(r).push(f);
  }
  return [...m.values()];
}
/** Drop detached details whose bounding diagonal is below `k` × the model's. */
function dropSmall({ V, F }, k) {
  const D = len(bounds(V).size);
  return { V, F: shells({ V, F }).filter((s) => len(bounds(s.flatMap((f) => f.v.map((v) => V[v]))).size) >= k * D).flat() };
}

/** Quadric half-edge collapse: vertices never move, colour borders and open borders are constraint planes. */
function simplify({ V, F }, target, pal, { maxErr = 0.03, colorW = 4, borderW = 2, flip = 0.35 } = {}) {
  const diag = len(bounds(V).size) || 1;
  const limit = (maxErr * diag) ** 2;
  const faces = F.map((f) => ({ v: [...f.v], c: [...f.c] }));
  let n = faces.length;
  if (n <= target) return { V, F: faces, err: 0 };
  const VF = V.map(() => new Set());
  faces.forEach((f, i) => f.v.forEach((v) => VF[v].add(i)));
  const normalOf = (f, from = -1, to = -1) => {
    const [a, b, c] = f.v.map((v) => V[v === from ? to : v]);
    return cross(sub(b, a), sub(c, a));
  };
  const Q = V.map(() => new Float64Array(11));
  const addPlane = (q, [a, b, c], d, w) => {
    const add = [a * a, a * b, a * c, a * d, b * b, b * c, b * d, c * c, c * d, d * d, 1];
    for (let k = 0; k < 11; k++) q[k] += w * add[k];
  };
  const evaluate = (q, [x, y, z]) => q[0] * x * x + 2 * q[1] * x * y + 2 * q[2] * x * z + 2 * q[3] * x + q[4] * y * y + 2 * q[5] * y * z + 2 * q[6] * y + q[7] * z * z + 2 * q[8] * z + q[9];
  const edges = new Map();
  faces.forEach((f, i) => {
    const N = normalOf(f);
    if (len(N) < 1e-14) return;
    const u = norm(N);
    const d = -dot(u, V[f.v[0]]);
    for (const v of f.v) addPlane(Q[v], u, d, len(N) / 2);
    for (let k = 0; k < 3; k++) {
      const a = f.v[k];
      const b = f.v[(k + 1) % 3];
      const e = a < b ? a * 1e6 + b : b * 1e6 + a;
      if (!edges.has(e)) edges.set(e, []);
      edges.get(e).push([i, a, b]);
    }
  });
  for (const list of edges.values()) {
    const color = new Set(list.map(([i]) => pal[faces[i].c[0]].key)).size > 1;
    if (list.length !== 1 && !color) continue;
    for (const [i, a, b] of list) {
      const e = sub(V[b], V[a]);
      const m = norm(cross(e, normalOf(faces[i])));
      const w = dot(e, e) * (color ? colorW : borderW);
      addPlane(Q[a], m, -dot(m, V[a]), w);
      addPlane(Q[b], m, -dot(m, V[a]), w);
    }
  }
  const heap = [];
  const push = (it) => {
    heap.push(it);
    for (let i = heap.length - 1; i; ) {
      const p = (i - 1) >> 1;
      if (heap[p].e <= heap[i].e) break;
      [heap[p], heap[i]] = [heap[i], heap[p]];
      i = p;
    }
  };
  const pop = () => {
    const r = heap[0];
    const l = heap.pop();
    if (!heap.length) return r;
    heap[0] = l;
    for (let i = 0; ; ) {
      let m = i;
      const a = 2 * i + 1;
      if (a < heap.length && heap[a].e < heap[m].e) m = a;
      if (a + 1 < heap.length && heap[a + 1].e < heap[m].e) m = a + 1;
      if (m === i) return r;
      [heap[m], heap[i]] = [heap[i], heap[m]];
      i = m;
    }
  };
  const version = new Int32Array(V.length);
  const cost = (u, v) => {
    const L = len(sub(V[u], V[v]));
    return Math.max(0, evaluate(Q[u], V[v]) + evaluate(Q[v], V[v])) / (Q[u][10] + Q[v][10] || 1) + 1e-5 * L * L;
  };
  const offer = (u) => {
    const nb = new Set();
    for (const i of VF[u]) for (const v of faces[i].v) if (v !== u) nb.add(v);
    for (const v of nb) {
      push({ e: cost(u, v), u, v, a: version[u], b: version[v] });
      push({ e: cost(v, u), u: v, v: u, a: version[v], b: version[u] });
    }
  };
  const kill = (i) => {
    for (const w of faces[i].v) VF[w].delete(i);
    faces[i] = null;
    n--;
  };
  V.forEach((_, u) => VF[u].size && offer(u));
  let worst = 0;
  while (n > target && heap.length) {
    const { e, u, v, a, b } = pop();
    if (e > limit) break;
    if (version[u] !== a || version[v] !== b || !VF[u].size || !VF[v].size) continue;
    const gone = [];
    let ok = true;
    for (const i of VF[u]) {
      const f = faces[i];
      if (f.v.includes(v)) {
        gone.push(i);
        continue;
      }
      const N0 = normalOf(f);
      const N1 = normalOf(f, u, v);
      if (len(N1) < 1e-12 || dot(N0, N1) < flip * len(N0) * len(N1)) {
        ok = false;
        break;
      }
    }
    if (!ok) continue;
    worst = Math.max(worst, e);
    const colAt = new Map(); // swatch → the shade it has at v
    for (const i of VF[v]) colAt.set(pal[faces[i].c[faces[i].v.indexOf(v)]].key, faces[i].c[faces[i].v.indexOf(v)]);
    gone.forEach(kill);
    for (const i of [...VF[u]]) {
      const f = faces[i];
      const k = f.v.indexOf(u);
      f.v[k] = v;
      f.c[k] = colAt.get(pal[f.c[k]].key) ?? f.c[k];
      VF[v].add(i);
    }
    VF[u].clear();
    const seen = new Map(); // two faces on the same three vertices: back to back → both go, equal → one goes
    for (const i of [...VF[v]]) {
      const k = [...faces[i].v].sort((x, y) => x - y).join(',');
      const j = seen.get(k);
      if (j == null) seen.set(k, i);
      else if (dot(normalOf(faces[i]), normalOf(faces[j])) > 0) kill(i);
      else {
        kill(i);
        kill(j);
        seen.delete(k);
      }
    }
    for (let k = 0; k < 11; k++) Q[v][k] += Q[u][k];
    version[u]++;
    version[v]++;
    offer(v);
  }
  return { V, F: faces.filter(Boolean), err: Math.sqrt(worst) / diag };
}

// ---------------------------------------------------------------- colour
export const hexOf = (c) => `#${c.map((x) => Math.max(0, Math.min(255, Math.round(x))).toString(16).padStart(2, '0')).join('')}`;
const rgbOf = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const lum = ([r, g, b]) => 0.3 * r + 0.59 * g + 0.11 * b;

/**
 * Corner colours → a small palette [{key: swatch (or slot), hex, slot?, shade?}].
 * `map[swatch]` = '#hex' (recolour) | {to, slot, keep?: gradient strength 0..1}; the atlas gradient survives as `shade` (1 = mean).
 */
function paint(soup, map, area) {
  const stat = new Map();
  soup.sw.forEach((s, t) => {
    const e = stat.get(s) ?? { w: 0, l: 0 };
    for (let k = 0; k < 3; k++) e.l += (lum(soup.col[t * 3 + k]) * area[t]) / 3;
    e.w += area[t];
    stat.set(s, e);
  });
  const pal = [];
  const index = new Map();
  const ci = soup.col.map((c, i) => {
    const sw = soup.sw[Math.floor(i / 3)];
    const m = map[sw];
    const rule = typeof m === 'string' ? { to: m } : m;
    const s = stat.get(sw);
    const mean = s.l / (s.w || 1) || 1;
    let shade = 1;
    let rgb = c;
    if (rule) {
      shade = Math.round((1 + (lum(c) / mean - 1) * (rule.keep ?? 0.7)) * 25) / 25;
      if (rule.to) rgb = rgbOf(rule.to).map((x) => x * shade);
    } else rgb = c.map((x) => Math.round(x / 6) * 6);
    const key = rule?.slot ? `${rule.slot}:${rule.to}` : rule?.to ? `=${rule.to}` : sw;
    const k = `${key}|${hexOf(rgb)}`;
    if (!index.has(k)) index.set(k, pal.push({ key, hex: hexOf(rgb), slot: rule?.slot, shade }) - 1);
    return index.get(k);
  });
  return { pal, ci };
}

// ---------------------------------------------------------------- build
function findPacks(src) {
  const files = new Map(); // "<pack key>/<name>" → path
  const walk = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.name === '.git' || e.name === 'node_modules' || /^(FBX|OBJ) format$|^fbx|^obj$/.test(e.name)) continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.(glb|gltf)$/.test(e.name)) {
        const key = Object.keys(PACKS).find((k) => PACKS[k].match.test(p));
        if (key) files.set(`${key}/${e.name.replace(/\.\w+$/, '')}`, p);
      }
    }
  };
  walk(src);
  return files;
}

async function buildModel(recipe, files) {
  const [packKey, name] = recipe.src.split('/');
  const file = files.get(recipe.src);
  if (!file) throw new Error(`source not found: ${recipe.src}`);
  const soup = await readModel(file, { skip: recipe.skip });
  // turn + scale + centre
  const yaw = ((recipe.yaw ?? 0) * Math.PI) / 180;
  const [cs, sn] = [Math.cos(yaw), Math.sin(yaw)];
  const P = [];
  for (let i = 0; i < soup.pos.length; i += 3) P.push([soup.pos[i] * cs + soup.pos[i + 2] * sn, soup.pos[i + 1], -soup.pos[i] * sn + soup.pos[i + 2] * cs]);
  const b0 = bounds(P);
  const f = recipe.fit;
  const k = f.w ? f.w / b0.size[0] : f.h ? f.h / b0.size[1] : f.d ? f.d / b0.size[2] : f.max / Math.max(b0.size[0], b0.size[2]);
  const st = recipe.stretch ?? [1, 1, 1];
  const cx = recipe.origin === 'keep' ? 0 : (b0.lo[0] + b0.hi[0]) / 2;
  const cz = recipe.origin === 'keep' ? 0 : (b0.lo[2] + b0.hi[2]) / 2;
  const pos = P.flatMap((p) => [(p[0] - cx) * k * st[0], (p[1] - b0.lo[1]) * k * st[1], (p[2] - cz) * k * st[2]]);
  const area = [];
  for (let i = 0; i < pos.length; i += 9) area.push(len(cross(sub(pos.slice(i + 3, i + 6), pos.slice(i, i + 3)), sub(pos.slice(i + 6, i + 9), pos.slice(i, i + 3)))) / 2);
  const { pal, ci } = paint(soup, { ...PACKS[packKey].paint, ...recipe.paint }, area);
  let mesh = weld(pos, ci, len(bounds(P).size) * k * 2e-4);
  const visOpts = { full: !!recipe.full };
  mesh = cull(mesh, visOpts);
  if (recipe.drop) mesh = dropSmall(mesh, recipe.drop);
  const seen = mesh.F.length;
  const s = simplify(mesh, recipe.tris, pal, { colorW: recipe.colorW ?? 4, maxErr: recipe.maxErr ?? 0.03 });
  mesh = cull(s, visOpts);
  // compact vertices + palette
  const vmap = new Map();
  const V = [];
  const pmap = new Map();
  const outPal = [];
  const F = mesh.F.map((face) => ({
    v: face.v.map((v) => vmap.get(v) ?? (vmap.set(v, V.push(mesh.V[v]) - 1), V.length - 1)),
    c: face.c.map((c) => pmap.get(c) ?? (pmap.set(c, outPal.push(pal[c]) - 1), outPal.length - 1)),
  }));
  return { id: recipe.id, V, F, pal: outPal, raw: soup.sw.length, seen, err: s.err, name };
}

/** Quantise into one buffer; returns the index entry. Layout per model: pos u16×3, idx (u8|u16)×3, colour triples u8×3, triple index (u8|u16). */
function pack(m, chunks, offset) {
  const { lo, size } = bounds(m.V);
  const pos = new Uint16Array(m.V.length * 3);
  m.V.forEach((p, i) => p.forEach((x, k) => (pos[i * 3 + k] = Math.round(((x - lo[k]) / (size[k] || 1)) * 65535))));
  const triples = new Map();
  const list = [];
  const ti = m.F.map((f) => {
    const k = f.c.join(',');
    if (!triples.has(k)) triples.set(k, list.push(f.c) - 1);
    return triples.get(k);
  });
  if (m.pal.length > 256) throw new Error(`${m.id}: ${m.pal.length} colours`);
  const idx = m.F.flatMap((f) => f.v);
  const parts = [pos, m.V.length > 256 ? Uint16Array.from(idx) : Uint8Array.from(idx), Uint8Array.from(list.flat()), list.length > 256 ? Uint16Array.from(ti) : Uint8Array.from(ti)];
  let o = offset;
  for (const a of parts) {
    if (o % a.BYTES_PER_ELEMENT) {
      chunks.push(Buffer.alloc(1));
      o++;
    }
    chunks.push(Buffer.from(a.buffer, a.byteOffset, a.byteLength));
    o += a.byteLength;
  }
  if (o % 2) {
    chunks.push(Buffer.alloc(1));
    o++;
  }
  const r3 = (x) => Math.round(x * 1000) / 1000;
  const slots = {};
  m.pal.forEach((p, i) => {
    if (!p.slot) return;
    const s = (slots[p.slot] ??= { i: [], s: [] });
    s.i.push(i);
    s.s.push(p.shade);
  });
  return { entry: { o: offset, v: m.V.length, t: m.F.length, c: list.length, lo: lo.map(r3), size: size.map(r3), pal: m.pal.map((p) => p.hex.slice(1)).join(''), ...(Object.keys(slots).length ? { slots } : {}) }, end: o };
}

export async function buildKit(src, { only = null, log = () => {} } = {}) {
  const files = findPacks(src);
  const chunks = [];
  let offset = 0;
  const models = {};
  for (const recipe of MODELS) {
    if (only && !only.includes(recipe.id)) continue;
    const m = await buildModel(recipe, files);
    const { entry, end } = pack(m, chunks, offset);
    offset = end;
    models[recipe.id] = {
      ...entry,
      cat: recipe.cat,
      ...(recipe.tags ? { tags: recipe.tags } : {}),
      ...(recipe.world ? { world: recipe.world } : {}),
      ...(recipe.eras ? { eras: recipe.eras } : {}),
      ...(recipe.crease ? { crease: recipe.crease } : {}),
      ...(recipe.variants ? { variants: recipe.variants } : {}),
      src: recipe.src.split('/')[0],
    };
    log(`${recipe.id.padEnd(22)} ${String(m.raw).padStart(5)} → ${String(m.seen).padStart(5)} visible → ${String(m.F.length).padStart(4)} tris  err ${(m.err * 100).toFixed(2)}%  ${entry.size.join(' × ')}`);
  }
  return { index: { version: 1, unit: 'road tile ≈ 2 × 1.9', packs: Object.fromEntries(Object.entries(PACKS).map(([k, p]) => [k, p.title])), models }, bin: Buffer.concat(chunks) };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const opt = (n) => (args.includes(n) ? args[args.indexOf(n) + 1] : null);
  const src = args.find((a, i) => !a.startsWith('--') && !['--out', '--only'].includes(args[i - 1]));
  if (!src) {
    console.error('usage: node scripts/build-models.mjs <folder with the unpacked Kenney / KayKit packs> [--out dir] [--only id,id]');
    process.exit(1);
  }
  const out = path.resolve(opt('--out') ?? path.join(ROOT, 'public/assets/models/kit'));
  const { index, bin } = await buildKit(path.resolve(src), { only: opt('--only')?.split(','), log: console.log });
  mkdirSync(out, { recursive: true });
  const json = JSON.stringify(index).replace(/("[^"]+":\{"(?:o)")/g, '\n$1');
  writeFileSync(path.join(out, 'kit.json'), json);
  writeFileSync(path.join(out, 'kit.bin'), bin);
  const ids = Object.values(index.models);
  console.log(`${ids.length} models, ${ids.reduce((s, m) => s + (m.t ?? 0), 0)} triangles, kit.bin ${(bin.length / 1024).toFixed(0)} KB + kit.json ${(json.length / 1024).toFixed(0)} KB → ${out}`);
}
