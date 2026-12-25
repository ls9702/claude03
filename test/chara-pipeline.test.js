// CH-2 — Chiikawa art pipeline: delivered-file names / aliases / takes, keying, the family placement transform, arms
// (base − noarms) + pivots, face overlays, sprite sheets, props, manifest kinds, the importer end to end (characters,
// props, MC overlays) and the renderer / MC plug-ins. Tiny synthetic images only (temp dirs; nothing large in test/).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { aliasCandidates, canonicalId, idRole, importRank, parseDeliveredName, pickTakes, sheetRole } from '../server/assets/charaIds.js';
import {
  alignHead,
  cutProp,
  headInside,
  CANVAS,
  cleanRim,
  cropToContent,
  extractArms,
  extractOverlay,
  familyFrom,
  figureStats,
  headSpan,
  keyBackdrop,
  measureAnchors,
  normalizeProp,
  normalizeSheet,
  outlineWidth,
  ownFamily,
  placeOnCanvas,
  rawOf,
  shiftRaw,
  transformFor,
} from '../server/assets/charaPipeline.js';
import { mainShape, sliceGrid } from '../server/assets/sheetSlice.js';
import { SHEETS as PROP_SHEETS } from '../scripts/gen-props-guide.js';
import { MANIFEST_PATH, getItem, loadManifest, validateItem, validateManifest } from '../server/assets/manifest.js';
import { charaItems, loadRequests, unmappedRequests, upsertCharaItems } from '../scripts/gen-chara-manifest.js';
import { importAssets, parseTakeArg } from '../scripts/import-assets.js';
import { FRIEND_SHEETS } from '../scripts/gen-friends-guide.js';
import { createCharaImporter, differentDrawing, MC_FIGURE, unmixBackdrop } from '../scripts/import-chara.js';
import { createStudio } from '../server/assets/studio.js';
import { setAssetIndex } from '../public/js/assets.js';
import { DRAWN_PROPS, FULL_VIEW, charaSvg, cropBox, photoView, propBox, propSpan, rasterParts, zoomedInfo } from '../public/js/ui/chara.js';
import { svgBounds } from '../public/js/shared/svgBounds.js';
import { sheetDef, spriteDuration, spriteFrame } from '../public/js/ui/rig.js';
import { mcOverlays, mcTalkMs, overlayStyle } from '../public/js/ui/mc.js';
import { tempDir } from './helpers.js';

const exists = (p) => stat(p).then(() => true, () => false);
const BG = 'rgb(250,62,244)'; // a measured-like backdrop: R 254 / G 26–65 / B 247–253, never exactly #FF00FF
const svgPng = (w, h, body, bg = BG) => sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${bg ? `<rect width="100%" height="100%" fill="${bg}"/>` : ''}${body}</svg>`)).png().toBuffer();
const LINE = 'stroke="#7a6868" stroke-width="3"';

/**
 * A chibi on magenta: head circle + body + two stubby arms sticking out (unless `arms: false`), dark eyes, a mouth.
 * Units scale with `s` (1 = a 224×300 portrait, figure ≈ 55 % of the height, feet at ≈ 79 %).
 */
function chibi({ w = 224, h = 300, dx = 0, dy = 0, s = 1, arms = true, eyes = 'open', tears = false, raised = false, extra = '' } = {}) {
  const cx = 112 + dx;
  const k = (v) => v * s;
  const feet = 237 + dy;
  const headCy = feet - k(108);
  const arm = (side) => {
    const ax = cx + side * k(36);
    const ay = feet - k(52);
    const rot = raised ? side * -60 : side * 25;
    return `<ellipse cx="${ax + side * k(16)}" cy="${ay}" rx="${k(17)}" ry="${k(7)}" fill="#fff" ${LINE} transform="rotate(${rot} ${ax} ${ay})"/>`;
  };
  const eye = (side) =>
    eyes === 'open'
      ? `<circle cx="${cx + side * k(15)}" cy="${headCy + k(2)}" r="${k(5)}" fill="#2a2020"/>`
      : `<path d="M${cx + side * k(15) - k(6)} ${headCy + k(2)} q${k(6)} ${k(5)} ${k(12)} 0" fill="none" stroke="#2a2020" stroke-width="3"/>`;
  return svgPng(
    w,
    h,
    `${arms ? arm(-1) + arm(1) : ''}
     <ellipse cx="${cx}" cy="${feet - k(32)}" rx="${k(34)}" ry="${k(32)}" fill="#fff" ${LINE}/>
     <rect x="${cx - k(22)}" y="${feet - k(8)}" width="${k(12)}" height="${k(8)}" rx="3" fill="#fff" ${LINE}/>
     <rect x="${cx + k(10)}" y="${feet - k(8)}" width="${k(12)}" height="${k(8)}" rx="3" fill="#fff" ${LINE}/>
     <circle cx="${cx}" cy="${headCy}" r="${k(46)}" fill="#fff" ${LINE}/>
     <circle cx="${cx - k(30)}" cy="${headCy - k(42)}" r="${k(9)}" fill="#fff" ${LINE}/>
     <circle cx="${cx + k(30)}" cy="${headCy - k(42)}" r="${k(9)}" fill="#fff" ${LINE}/>
     ${eye(-1)}${eye(1)}
     <path d="M${cx - k(6)} ${headCy + k(16)} q${k(6)} ${k(5)} ${k(12)} 0" fill="none" stroke="#5a4848" stroke-width="2"/>
     ${tears ? `<ellipse cx="${cx - k(15)}" cy="${headCy + k(22)}" rx="${k(4)}" ry="${k(8)}" fill="#7cc6ff"/><ellipse cx="${cx + k(15)}" cy="${headCy + k(22)}" rx="${k(4)}" ry="${k(8)}" fill="#7cc6ff"/>` : ''}
     ${extra}`,
  );
}

// ---------- ids / names / takes ----------

test('ids: aliases, take suffixes, originals and take selection', () => {
  const known = new Set(['ch-chiikawa-base', 'ch-chiikawa-body', 'ch-chiikawa-expr-cry', 'ch-chiikawa-sheet-jump', 'npc-penguin-base', 'npc-bear-cub-base', 'bg-park', 'prop-chef-hat', 'pet-guinea-pig-base']);
  const k = (id) => known.has(id);
  assert.equal(canonicalId('ch-chiikawa-cry', k), 'ch-chiikawa-expr-cry');
  assert.equal(canonicalId('ch-chiikawa-noarms', k), 'ch-chiikawa-body');
  assert.equal(canonicalId('ch-chiikawa-jump', k), 'ch-chiikawa-sheet-jump');
  assert.equal(canonicalId('npc-friend-penguin', k), 'npc-penguin-base');
  assert.equal(canonicalId('npc-bear_cub-base', k), 'npc-bear-cub-base');
  assert.equal(canonicalId('pet-guinea_pig', k), 'pet-guinea-pig-base');
  assert.equal(canonicalId('bg-ch-park', k), 'bg-park');
  assert.equal(canonicalId('prop-hat-chef', k), 'prop-chef-hat');
  assert.equal(canonicalId('nope', k), null);
  assert.ok(aliasCandidates('ch-usagi-shock').includes('ch-usagi-expr-shock'));
  // take suffix only splits when the remainder is a known id; `_original` = the JPEG original
  assert.deepEqual(
    (({ id, take, original, ext }) => ({ id, take, original, ext }))(parseDeliveredName('ch-chiikawa-sheet-jump-2_original.jpg', k)),
    { id: 'ch-chiikawa-sheet-jump', take: 2, original: true, ext: 'jpg' },
  );
  assert.equal(parseDeliveredName('bg-ch-park-2.png', k).id, 'bg-park');
  assert.equal(parseDeliveredName('bg-ch-park-2.png', k).take, 2);
  assert.equal(parseDeliveredName('mystery-2.png', k).id, null);
  const parsed = ['ch-chiikawa-base.png', 'ch-chiikawa-base_original.jpg', 'ch-chiikawa-base-2.png', 'bg-ch-park-2.png', 'bg-ch-park_original.jpg', 'prop-hat-chef-2.png'].map((n) => parseDeliveredName(n, k));
  const def = pickTakes(parsed);
  assert.equal(def.get('ch-chiikawa-base').entry.name, 'ch-chiikawa-base.png'); // PNG over the JPEG original, take 1
  assert.deepEqual(def.get('ch-chiikawa-base').alternatives.sort(), ['ch-chiikawa-base-2.png', 'ch-chiikawa-base_original.jpg']);
  assert.equal(def.get('bg-park').entry.name, 'bg-ch-park_original.jpg'); // take 1 exists only as the original
  assert.equal(def.get('prop-chef-hat').entry.name, 'prop-hat-chef-2.png'); // take 1 missing → take 2
  assert.equal(def.get('prop-chef-hat').fallback, true);
  const two = pickTakes(parsed, { takes: { 'bg-park': 2 } });
  assert.equal(two.get('bg-park').entry.name, 'bg-ch-park-2.png');
  assert.equal(pickTakes(parsed, { takeAll: 2 }).get('ch-chiikawa-base').entry.name, 'ch-chiikawa-base-2.png');
  assert.deepEqual(parseTakeArg('2'), { takes: {}, takeAll: 2 });
  assert.deepEqual(parseTakeArg('bg-ch-park=2,ch-chiikawa-sheet_jump=3'), { takes: { 'bg-ch-park': 2, 'ch-chiikawa-sheet-jump': 3 }, takeAll: null });
  assert.deepEqual(idRole('npc-bear-cub-base'), { group: 'npc', name: 'bear-cub', part: 'base', prefix: 'npc-bear-cub' });
  assert.ok(importRank('ch-chiikawa-base') < importRank('ch-usagi-base'));
  assert.ok(importRank('ch-usagi-base') < importRank('ch-chiikawa-body'));
  assert.ok(importRank('ch-chiikawa-body') < importRank('ch-chiikawa-eyes-closed'));
  assert.ok(importRank('mc-hoya-neutral') < importRank('mc-hoya-eyes-closed'));
});

// ---------- keying ----------

test('keyBackdrop: sampled backdrop (G 65), outlined purple / pink interiors stay, enclosed holes clear, small details survive', async () => {
  const png = await svgPng(
    120,
    120,
    `<rect x="20" y="20" width="80" height="80" fill="#fff" ${LINE}/>
     <rect x="40" y="45" width="40" height="18" fill="rgb(215,70,236)" ${LINE}/>
     <rect x="50" y="75" width="20" height="14" fill="rgb(250,62,244)" ${LINE}/>
     <rect x="20" y="5" width="3" height="10" fill="#7a6868"/><rect x="28" y="5" width="3" height="10" fill="#7a6868"/>`,
  );
  const k = keyBackdrop(await rawOf(png));
  const a = (x, y) => k.data[(y * 120 + x) * 4 + 3];
  assert.deepEqual([k.bg.r, k.bg.g, k.bg.b], [250, 62, 244]);
  assert.equal(a(2, 2), 0);
  assert.equal(a(60, 54), 255, 'a purple bow tie inside an outline stays opaque');
  assert.equal(a(60, 82), 0, 'an enclosed backdrop-coloured hole is cleared');
  assert.ok(a(21, 9) > 200, 'a 3×10 shock line survives (min area 30)');
});

// ---------- placement ----------

test('placement: one family transform (head-top → y 420, feet → y 1303, centred); other image sizes map the same; big deviations are corrected', async () => {
  const res = 0.25;
  const base = keyBackdrop(await rawOf(await chibi()));
  const st = figureStats(base);
  const fam = familyFrom(st, base.w, base.h);
  const placed = await placeOnCanvas(base, transformFor(fam, base.w, base.h, st), { res });
  assert.deepEqual([placed.w, placed.h], [256, 384]);
  const ps = figureStats(placed);
  assert.ok(Math.abs(ps.bbox.top - CANVAS.headTop * res) <= 2, `top ${ps.bbox.top}`);
  assert.ok(Math.abs(ps.feetY - CANVAS.feetY * res) <= 2, `feet ${ps.feetY}`);
  assert.ok(Math.abs(ps.cx - CANVAS.cx * res) <= 2, `cx ${ps.cx}`);
  // a taller take (848×1264-like aspect) drawn with the reference at the same relative place → same canvas placement
  const tall = keyBackdrop(await rawOf(await sharp(await chibi()).resize(212, 316, { fit: 'fill' }).png().toBuffer()));
  const t2 = transformFor(fam, tall.w, tall.h, figureStats(tall));
  assert.equal(t2.corrected.y, false);
  const p2 = figureStats(await placeOnCanvas(tall, t2, { res }));
  assert.ok(Math.abs(p2.feetY - ps.feetY) <= 2 && Math.abs(p2.cx - ps.cx) <= 2);
  // an image drawn without the reference (feet 20 px higher, 6.7 %) → translation correction, same scale kept
  const off = keyBackdrop(await rawOf(await chibi({ dy: -20 })));
  const t3 = transformFor(fam, off.w, off.h, figureStats(off));
  assert.equal(t3.corrected.y, true);
  assert.ok(t3.dev.y < -0.05);
  assert.equal(t3.k, transformFor(fam, off.w, off.h).k);
  assert.ok(Math.abs(figureStats(await placeOnCanvas(off, t3, { res })).feetY - ps.feetY) <= 2);
  // anchors: head top between the ears (below the bbox top), eyes found, chin above the arms, hands outside the body
  const an = measureAnchors(placed, { res });
  assert.ok(an.head[1] > an.bbox.y + 10, 'head top is under the ears');
  assert.ok(an.eyes && Math.abs(an.eyes[0][1] - an.eyes[1][1]) < 4 && an.eyes[0][0] < 512 && an.eyes[1][0] > 512);
  assert.ok(an.neck[1] > an.face[1] && an.neck[1] < CANVAS.feetY);
  assert.ok(an.handL[0] < an.headBox.left + 60 && an.handR[0] > an.headBox.right - 60);
  // crop: stored at its content with the logical rect
  const c = cropToContent(placed);
  assert.ok(c.raw.w < placed.w && c.rect[0] > 0 && c.rect[2] === c.raw.w);
});

/** A character with its own proportions: a huge flat head on a tiny body, optionally a mane / long ears / sleepy eyes. */
const mochi = ({ mane = false, ears = false, closeEars = false, tail = false, sleepy = false } = {}) =>
  svgPng(
    300,
    400,
    `${mane ? `<circle cx="150" cy="190" r="118" fill="#f58a2c" ${LINE}/>` : ''}
     ${ears ? `<ellipse cx="115" cy="70" rx="16" ry="62" fill="#fbf0c0" ${LINE}/><ellipse cx="185" cy="70" rx="16" ry="62" fill="#fbf0c0" ${LINE}/>` : ''}
     ${closeEars ? `<ellipse cx="130" cy="75" rx="17" ry="62" fill="#fbf0c0" ${LINE}/><ellipse cx="170" cy="75" rx="17" ry="62" fill="#fbf0c0" ${LINE}/>` : ''}
     ${tail ? `<ellipse cx="222" cy="318" rx="36" ry="24" fill="#6f98b0" ${LINE}/>` : ''}
     <ellipse cx="150" cy="300" rx="50" ry="48" fill="#f4c860" ${LINE}/>
     <ellipse cx="150" cy="190" rx="96" ry="76" fill="#f4c860" ${LINE}/>
     <ellipse cx="85" cy="215" rx="18" ry="11" fill="#f7b0b0"/><ellipse cx="215" cy="215" rx="18" ry="11" fill="#f7b0b0"/>
     ${[76, 84, 92, 206, 214, 222].map((x) => `<path d="M${x} 220 l4 -10" stroke="#7a6868" stroke-width="2.5"/>`).join('')}
     ${sleepy ? '<path d="M108 192 q12 -6 24 0" fill="none" stroke="#7a6868" stroke-width="5"/><path d="M168 192 q12 -6 24 0" fill="none" stroke="#7a6868" stroke-width="5"/>' : '<circle cx="120" cy="190" r="9" fill="#2a2020"/><circle cx="180" cy="190" r="9" fill="#2a2020"/>'}
     <path d="M142 212 q8 6 16 0" fill="none" stroke="#7a6868" stroke-width="3"/>`,
  );

test('own placement: a character with other proportions is scaled by its own head top and feet; long ears stay on the canvas', async () => {
  const res = 0.5;
  for (const opts of [{}, { ears: true }]) {
    const k = keyBackdrop(await rawOf(await mochi(opts)));
    const fam = ownFamily(k);
    const placed = await placeOnCanvas(k, transformFor(fam, k.w, k.h, figureStats(k)), { res });
    const st = figureStats(placed);
    const an = measureAnchors(placed, { res });
    assert.ok(Math.abs(st.feetY / res - CANVAS.feetY) <= 4, `feet ${st.feetY / res}`);
    assert.ok(Math.abs(st.cx / res - CANVAS.cx) <= 4);
    assert.ok(st.bbox.top > 0 && st.bbox.left > 0 && st.bbox.right < placed.w - 1, 'nothing cut off');
    if (!opts.ears) assert.ok(Math.abs(an.head[1] - CANVAS.headTop) <= 6, `head ${an.head[1]}`);
    else assert.ok(an.head[1] > an.bbox.y + 60, 'the head top is between the ears');
  }
  // two long ears standing close together: the head top is still the short gap between them, not an ear
  const near = ownFamily(keyBackdrop(await rawOf(await mochi({ closeEars: true }))));
  const plain = ownFamily(keyBackdrop(await rawOf(await mochi())));
  assert.ok(near.unit > plain.unit * 0.9, `${near.unit} vs ${plain.unit}`);
  // a tail near the ground doesn't move the figure: the face stays on the centre line, edits of it aren't "corrected"
  const k = keyBackdrop(await rawOf(await mochi({ tail: true })));
  const fam = ownFamily(k);
  assert.ok(Math.abs(fam.cx - plain.cx) < 0.006, `centre ${fam.cx}`);
  const t = transformFor(fam, k.w, k.h, figureStats(k));
  assert.equal(t.corrected.x, false);
  assert.ok(Math.abs(t.ax - (k.w / 2 + fam.cx * k.h)) < 0.01);
  const an = measureAnchors(await placeOnCanvas(k, t, { res }), { res });
  assert.ok(an.eyes && Math.abs((an.eyes[0][0] + an.eyes[1][0]) / 2 - CANVAS.cx) < 6, JSON.stringify(an.eyes));
});

test('anchors: sleepy eyes are found (not the blush strokes), a mane does not push the chin down to the feet', async () => {
  const res = 0.5;
  const measure = async (o) => {
    const k = keyBackdrop(await rawOf(await mochi(o)));
    return measureAnchors(await placeOnCanvas(k, transformFor(ownFamily(k), k.w, k.h, figureStats(k)), { res }), { res });
  };
  const plain = await measure({});
  assert.equal(plain.eyeKind, 'disc');
  const sleepy = await measure({ sleepy: true });
  assert.equal(sleepy.eyeKind, 'narrow');
  assert.ok(Math.abs(sleepy.eyes[0][0] - plain.eyes[0][0]) < 12 && Math.abs(sleepy.eyes[0][1] - plain.eyes[0][1]) < 14, JSON.stringify(sleepy.eyes));
  const mane = await measure({ mane: true });
  const part = (a) => (a.neck[1] - a.face[1]) / (a.eyes[1][0] - a.eyes[0][0]);
  assert.ok(mane.eyes && part(mane) < 1.6, `chin ${part(mane).toFixed(2)} eye distances under the eyes`);
});

test('a big tail: stored inside the canvas, drawn larger again (zoom); both paws sit on the arms, not on the tail', async () => {
  const res = 0.5;
  const big = await svgPng(
    400,
    400,
    `<ellipse cx="300" cy="230" rx="78" ry="110" fill="#aee0f7"/>
     <ellipse cx="82" cy="292" rx="12" ry="30" fill="#fff" ${LINE}/><ellipse cx="218" cy="292" rx="12" ry="30" fill="#fff" ${LINE}/>
     <path d="M96 262 L204 262 L200 352 L100 352 Z" fill="#fff" ${LINE}/>
     <ellipse cx="150" cy="190" rx="96" ry="76" fill="#fff" ${LINE}/>
     <circle cx="120" cy="190" r="10" fill="#2a2020"/><circle cx="180" cy="190" r="10" fill="#2a2020"/>`,
  );
  const k = keyBackdrop(await rawOf(big));
  const fam = ownFamily(k);
  assert.ok(fam.zoom > 1.05 && fam.zoom <= 1.2, `zoom ${fam.zoom}`);
  const placed = await placeOnCanvas(k, transformFor(fam, k.w, k.h, figureStats(k)), { res });
  const st = figureStats(placed);
  assert.ok(st.bbox.left > 0 && st.bbox.right < placed.w - 1, 'the tail is not cut off');
  const an = measureAnchors(placed, { res });
  assert.ok(Math.abs(an.handL[0] + an.handR[0] - 2 * an.head[0]) < 12, 'mirrored paws');
  assert.ok(an.handR[0] < an.headBox.right, `paw ${an.handR[0]}, head ends at ${an.headBox.right}`);
  // the soft edge of the tail (no outline) loses its magenta cast, its shape stays
  const clean = cleanRim(placed);
  const cast = (r) => {
    let n = 0;
    for (let i = 0; i < r.data.length; i += 4) if (r.data[i + 3] > 60 && Math.min(r.data[i], r.data[i + 2]) - r.data[i + 1] > 14) n++;
    return n;
  };
  assert.ok(cast(placed) > 0 && cast(clean) === 0, `${cast(placed)} → ${cast(clean)}`);
  for (let i = 3; i < clean.data.length; i += 4) if (clean.data[i] !== placed.data[i]) assert.fail('alpha changed');
  // renderer: everything scales about the feet
  const info = { url: '/t.webp', meta: { rect: [412, 803, 300, 500], anchors: { head: [512, 803] }, eyes: [[462, 903], [562, 903]], bbox: { x: 412, y: 803, w: 300, h: 500 }, headBox: { left: 412, right: 612, top: 803, bottom: 1003 }, heads: [[0, 10]] } };
  const z = zoomedInfo(info, 1.2).meta;
  assert.deepEqual([z.rect, z.anchors.head, z.eyes[0], z.heads[0]].map((v) => v.map(Math.round)), [[392, 703, 360, 600], [512, 703], [452, 823], [0, 12]]);
  assert.equal(zoomedInfo(info, 1), info);
  assert.deepEqual(photoView(info.meta.bbox), { ...FULL_VIEW });
  const wide = photoView({ x: 112, y: 400, w: 995, h: 900 });
  assert.ok(wide.x + wide.w > 1107 && Math.abs(wide.x + wide.w / 2 - 512) < 0.01);
});

test('crops: portraits grow upwards for tall ears instead of cutting them', () => {
  const g = { rx: 340, H: 500, cy: 670, top: 420 };
  const flat = cropBox('face', g, 'character', null, 400);
  const tall = cropBox('face', g, 'character', null, 170);
  assert.deepEqual(flat, cropBox('face', g, 'character', null));
  assert.ok(tall.y <= 170 && tall.w === tall.h && tall.w <= flat.w * 1.2 + 0.01);
  const knight = cropBox('fit', { rx: 106, H: 258, cy: 355, top: 230 }, 'character', null, 229);
  assert.ok(knight.x <= 316 - 20 && knight.x + knight.w >= 724 + 20, 'a tall figure with a small head keeps its shoulders and hands');
  assert.ok(cropBox('fit', g, 'character', null, 100).y < 100 && cropBox('fit', g, 'character', null).y > 200);
  assert.ok(Math.abs(tall.y + tall.h - (flat.y + flat.h)) < 0.01 && Math.abs(tall.x + tall.w / 2 - 512) < 0.01);
});

// ---------- arms / overlays ----------

test('arms: base − noarms → two arms outside the body, pivots at the shoulders, hands at the tips', async () => {
  const res = 0.25;
  const b = keyBackdrop(await rawOf(await chibi()));
  const fam = familyFrom(figureStats(b), b.w, b.h);
  const place = async (png) => {
    const k = keyBackdrop(await rawOf(png));
    return placeOnCanvas(k, transformFor(fam, k.w, k.h, figureStats(k)), { res });
  };
  const base = await place(await chibi());
  const body = await place(await chibi({ arms: false }));
  const a = extractArms(base, body);
  assert.equal(a.found, 2);
  assert.ok(a.areas.every((n) => n > 30), JSON.stringify(a.areas));
  // nothing of the arm layer lies inside the arm-less body (no white patch dragged over the outline when raised)
  for (let p = 0; p < base.w * base.h; p++) if (body.data[p * 4 + 3] > 128) assert.equal(a.arms.data[p * 4 + 3], 0);
  const { armL, armR } = a.pivots;
  assert.ok(armL[0] < 128 && armR[0] > 128, 'one pivot per side');
  assert.ok(Math.abs(armL[1] - armR[1]) < 4, 'symmetric shoulders');
  assert.ok(a.hands.handL[0] < armL[0] && a.hands.handR[0] > armR[0], 'hands further out than the shoulders');
});

test('overlays: registered edit − base inside the face box covers the old eyes; body-wide changes are counted outside', async () => {
  const res = 0.25;
  const b = keyBackdrop(await rawOf(await chibi()));
  const fam = familyFrom(figureStats(b), b.w, b.h);
  const place = async (png) => {
    const k = keyBackdrop(await rawOf(png));
    return placeOnCanvas(k, transformFor(fam, k.w, k.h), { res });
  };
  const base = await place(await chibi());
  const an = measureAnchors(base, { res });
  const box = { left: Math.floor((an.headBox.left - 10) * res), right: Math.ceil((an.headBox.right + 10) * res), top: Math.floor((an.headBox.top - 10) * res), bottom: Math.ceil((an.headBox.bottom + 10) * res) };
  // eyes closed, delivered 1 px off (edits land within 0–1 px)
  const closed = shiftRaw(await place(await chibi({ eyes: 'closed' })), -1, 0);
  const o = extractOverlay(closed, base, { box });
  assert.deepEqual(o.shift, { dx: 1, dy: 0, gain: o.shift.gain });
  assert.ok(o.changed.inside > 10);
  assert.equal(o.changed.outside, 0);
  // the old (open) eye is covered by opaque edit pixels
  const [ex, ey] = an.eyes[0].map((v) => Math.round(v * res));
  assert.ok(o.overlay.data[(ey * base.w + ex) * 4 + 3] > 200, 'overlay covers the old eye');
  assert.equal(o.overlay.data[(5 * base.w + 5) * 4 + 3], 0);
  // raised arms = a body change → counted outside the face box (the importer makes that expression a full swap)
  const raised = await place(await chibi({ raised: true, eyes: 'closed' }));
  const o2 = extractOverlay(raised, base, { box });
  assert.ok(o2.changed.outside > o2.changed.inside * 0.25, JSON.stringify(o2.changed));
});

// ---------- sheets / props ----------

test('sheets: 2×2 frames keyed, one scale (head width), feet bottom-aligned, same crop per cell, head offsets', async () => {
  const cell = (o) => chibi({ w: 112, h: 112, ...o });
  // frames drawn at different sizes / heights inside their cells (as Gemini does), one crouching lower
  const frames = await Promise.all([
    cell({ s: 0.4, dx: -56, dy: -128 }),
    cell({ s: 0.42, dx: -54, dy: -140, raised: true }),
    cell({ s: 0.41, dx: -56, dy: -150, raised: true }),
    cell({ s: 0.4, dx: -58, dy: -130 }),
  ]);
  const sheetPng = await sharp({ create: { width: 224, height: 224, channels: 3, background: { r: 250, g: 40, b: 246 } } })
    .composite(frames.map((f, i) => ({ input: f, left: (i % 2) * 112, top: Math.floor(i / 2) * 112 })))
    .png()
    .toBuffer();
  const keyed = keyBackdrop(await rawOf(sheetPng));
  const r = await normalizeSheet(keyed, { grid: [2, 2], targetHeight: 880, refHeadWidth: 400, refHead: { cx: 512, top: 500 }, res: 0.25 });
  assert.equal(r.frames.length, 4);
  assert.deepEqual([r.sheet.w, r.sheet.h], [r.cell[0] * 2, r.cell[1] * 2]);
  assert.equal(r.rect[2], r.cell[0]);
  // every frame: feet on the canvas feet line (in the cell crop), centred
  for (let i = 0; i < 4; i++) {
    const c = { data: Buffer.alloc(r.cell[0] * r.cell[1] * 4), w: r.cell[0], h: r.cell[1] };
    for (let y = 0; y < r.cell[1]; y++) r.sheet.data.copy(c.data, y * r.cell[0] * 4, (((Math.floor(i / 2) * r.cell[1] + y) * r.sheet.w + (i % 2) * r.cell[0]) * 4), (((Math.floor(i / 2) * r.cell[1] + y) * r.sheet.w + (i % 2 + 1) * r.cell[0]) * 4));
    const st = figureStats(c);
    assert.ok(Math.abs(st.feetY + r.rect[1] - CANVAS.feetY * 0.25) <= 2, `frame ${i} feet`);
    assert.ok(Math.abs(st.cx + r.rect[0] - CANVAS.cx * 0.25) <= 2, `frame ${i} centre`);
  }
  // one scale for all: the median head width maps onto 400 logical units
  const hw = r.heads.slice().sort((a, b) => a - b);
  assert.ok(Math.abs(((hw[1] + hw[2]) / 2) * r.scale - 400) < 1);
  assert.equal(r.offsets.length, 4);
  assert.ok(r.offsets.every((o) => o.length === 2 && o.every(Number.isFinite)));
});

test('props: white → alpha, trimmed, anchor per slot (a hat sinks into the head), scale from the slot width', async () => {
  const png = await svgPng(200, 200, `<path d="M60 130 L60 80 Q100 20 140 80 L140 130 Z" fill="#fff" ${LINE}/>`, '#ffffff');
  const p = await normalizeProp(png, { slot: 'head' });
  assert.ok(p.width < 200 && p.height < 200);
  assert.ok(p.anchor[1] > p.height * 0.75 && p.anchor[1] < p.height, 'head anchor near the bottom');
  assert.ok(Math.abs(p.anchor[0] - p.width / 2) < 1);
  const raw = await rawOf(p.buffer);
  assert.ok(raw.data[(Math.round(p.height / 2) * p.width + Math.round(p.width / 2)) * 4 + 3] > 200, 'white interior inside the outline stays');
  assert.ok(Math.abs(p.scale * p.width - 0.78 * 450) < 1);
  assert.ok(headSpan(raw) === null || headSpan(raw).width > 0);
});

// ---------- manifest ----------

test('manifest: chara / prop kinds and MC overlay parts validate; the shipped manifest holds every requested id', async () => {
  const ok = { id: 'ch-x-base', kind: 'chara', label: '테스트', aspect: '3:4', prompt: 'Chiikawa test prompt', refs: [], output: 'chara/ch/x/base.webp', postprocess: [], status: 'todo', meta: { character: 'x', part: 'base' } };
  assert.deepEqual(validateItem(ok), []);
  assert.ok(validateItem({ ...ok, meta: { character: 'x', npc: 'y', part: 'base' } }).length);
  assert.ok(validateItem({ ...ok, meta: { character: 'x', part: 'elbow' } }).length);
  assert.ok(validateItem({ ...ok, meta: { pet: 'chick', part: 'sheet-jump', grid: [2, 'x'] } }).length);
  assert.ok(validateItem({ ...ok, meta: { character: 'x', part: 'base', rect: [0, 0, -1, 4] } }).length);
  assert.deepEqual(validateItem({ ...ok, id: 'prop-x', kind: 'prop', output: 'chara/props/x.webp', meta: { prop: 'x', slot: 'hand' } }), []);
  assert.ok(validateItem({ ...ok, id: 'prop-x', kind: 'prop', output: 'chara/props/x.webp', meta: { prop: 'x', slot: 'tail' } }).length);
  const mc = { ...ok, id: 'mc-hoya-eyes-closed', kind: 'mc', output: 'mc/hoya/eyes-closed.png', meta: { mc: 'hoya', part: 'eyes-closed', base: 'mc-hoya-neutral' } };
  assert.deepEqual(validateItem(mc), []);
  assert.ok(validateItem({ ...mc, meta: { mc: 'hoya', part: 'eyes-closed', expression: 'joy' } }).length, 'one of expression / pose / part');
  const m = await loadManifest(MANIFEST_PATH);
  assert.equal(validateManifest(m).ok, true);
  assert.deepEqual(unmappedRequests(m), []);
  assert.equal(m.items.filter((i) => i.kind === 'chara').length, 8 * 12 + 10 + 8); // + expr-angry / love / sweat per roster character
  assert.equal(m.items.filter((i) => i.kind === 'prop').length, 70); // 60 + the 세계 설정 props (사스마타 …)
  for (const dog of ['hoya', 'bomi']) for (const part of ['eyes-closed', 'mouth-open']) assert.equal(getItem(m, `mc-${dog}-${part}`)?.meta.base, `mc-${dog}-neutral`);
  // the generator is idempotent on the shipped manifest; arms are derived from base + body
  const again = upsertCharaItems(structuredClone(m));
  assert.equal(again.added, 0);
  assert.equal(again.updated, 0);
  assert.deepEqual(getItem(m, 'ch-usagi-arms').refs, ['ch-usagi-base', 'ch-usagi-body']);
  assert.ok(charaItems({ requests: loadRequests() }).some((i) => i.id === 'npc-bear-cub-base' && i.meta.npc === 'bear_cub'));
});

// ---------- importer end to end ----------

test('import: characters (aliases, takes, placement, arms, overlay vs swap, sheet), props and MC overlays', async () => {
  const t = await tempDir();
  try {
    const ids = ['ch-chiikawa-base', 'ch-chiikawa-body', 'ch-chiikawa-arms', 'ch-chiikawa-eyes-closed', 'ch-chiikawa-expr-cry', 'ch-chiikawa-expr-shock', 'ch-chiikawa-sheet-jump', 'npc-penguin-base', 'prop-chef-hat', 'mc-hoya-neutral', 'mc-hoya-eyes-closed'];
    const src = JSON.parse(await readFile(MANIFEST_PATH, 'utf8'));
    src.items = src.items.filter((i) => ids.includes(i.id)).map(({ accepted, ...i }) => ({ ...i, refs: i.refs.filter((r) => ids.includes(r)), status: 'todo' }));
    await mkdir(path.join(t.dir, 'm'), { recursive: true });
    const manifestPath = path.join(t.dir, 'm', 'manifest.json');
    await writeFile(manifestPath, JSON.stringify(src));
    const inbox = path.join(t.dir, 'inbox');
    await mkdir(inbox);
    const put = async (name, buf) => writeFile(path.join(inbox, name), buf);
    await put('ch-chiikawa-base.png', await chibi());
    await put('ch-chiikawa-base-2.png', await chibi({ dy: -30 })); // a second take: ignored without --take
    await put('ch-chiikawa-noarms_original.jpg', await sharp(await chibi({ arms: false })).jpeg({ quality: 95 }).toBuffer());
    await put('ch-chiikawa-eyes-closed.png', await chibi({ eyes: 'closed' }));
    await put('ch-chiikawa-cry.png', await chibi({ eyes: 'closed', tears: true }));
    await put('ch-chiikawa-expr-shock.png', await chibi({ raised: true }));
    const cellPng = (o) => chibi({ w: 112, h: 112, s: 0.4, dx: -56, dy: -130, ...o });
    await put(
      'ch-chiikawa-sheet-jump.png',
      await sharp({ create: { width: 224, height: 224, channels: 3, background: { r: 250, g: 40, b: 246 } } })
        .composite(await Promise.all([{}, { raised: true }, { raised: true, dy: -140 }, {}].map(async (o, i) => ({ input: await cellPng(o), left: (i % 2) * 112, top: Math.floor(i / 2) * 112 }))))
        .png()
        .toBuffer(),
    );
    await put('npc-friend-penguin.png', await chibi({ s: 0.8, dy: -22 })); // drawn without the reference: smaller, feet higher
    await put('prop-hat-chef.png', await svgPng(160, 160, `<path d="M40 120 L40 70 Q80 10 120 70 L120 120 Z" fill="#fff" ${LINE}/>`, '#ffffff'));
    await put('mc-hoya-neutral.png', await chibi({ w: 200, h: 200, s: 0.7, dy: -60, dx: -12 }));
    await put('mc-hoya-eyes-closed.png', await chibi({ w: 200, h: 200, s: 0.7, dy: -60, dx: -12, eyes: 'closed' }));
    const logs = [];
    const run = await importAssets({ dir: inbox, manifestPath, outputDir: path.join(t.dir, 'out'), dataDir: path.join(t.dir, 'data'), log: (l) => logs.push(l), charaRes: 0.25 });
    assert.equal(run.failed, 0, logs.join('\n'));
    assert.ok(run.bytes > 0);
    const m = await loadManifest(manifestPath);
    for (const id of ids) assert.equal(getItem(m, id).status, 'accepted', id);
    const meta = (id) => getItem(m, id).meta;
    // base: rect + anchors + placement; take 1 used, take 2 removed with it
    assert.equal(getItem(m, 'ch-chiikawa-base').accepted.from, 'ch-chiikawa-base.png');
    assert.equal(meta('ch-chiikawa-base').rect.length, 4);
    assert.ok(meta('ch-chiikawa-base').anchors.head && meta('ch-chiikawa-base').placement.unit > 0);
    assert.deepEqual(await readdir(inbox), []);
    // body (from the JPEG -noarms) + derived arms with pivots; the base got the measured hands
    assert.equal(getItem(m, 'ch-chiikawa-body').accepted.from, 'ch-chiikawa-noarms_original.jpg');
    assert.ok(meta('ch-chiikawa-arms').pivots.armL && meta('ch-chiikawa-arms').pivots.armR);
    assert.deepEqual(meta('ch-chiikawa-base').anchors.handR, meta('ch-chiikawa-arms').hands.handR);
    // expressions: the face-only cry is an overlay, raised arms (shock) a full swap
    assert.equal(meta('ch-chiikawa-expr-cry').overlay, true);
    assert.equal(meta('ch-chiikawa-expr-shock').overlay, false);
    assert.equal(meta('ch-chiikawa-eyes-closed').overlay, true);
    assert.ok(meta('ch-chiikawa-eyes-closed').rect[2] < 400, 'overlay cropped to the face');
    // sheet: grid / timing / rect / head offsets for the renderer
    const sh = meta('ch-chiikawa-sheet-jump');
    assert.deepEqual(sh.grid, [2, 2]);
    assert.deepEqual(sh.seq, [0, 1, 2, 1, 3]);
    assert.equal(sh.heads.length, 4);
    assert.ok(sheetDef({ url: '/x', width: 10, height: 10, meta: sh }).rect);
    // penguin: same family scale, translation corrected (logged)
    assert.ok(logs.some((l) => /npc-penguin-base/.test(l)) && logs.some((l) => /발 위치 보정/.test(l)), logs.join('\n'));
    // prop: anchor + scale
    assert.equal(meta('prop-chef-hat').anchor.length, 2);
    // MC: neutral keyed into 1024² (old PNG path), eyes-closed = an overlay with its rect in the square
    const mcOut = path.join(t.dir, 'out', getItem(m, 'mc-hoya-neutral').output);
    assert.deepEqual(Object.values((({ width, height }) => ({ width, height }))(await sharp(mcOut).metadata())), [1024, 1024]);
    const ov = meta('mc-hoya-eyes-closed');
    assert.deepEqual(ov.size, [1024, 1024]);
    assert.ok(ov.rect[2] < 600 && ov.rect[3] < 400, JSON.stringify(ov.rect));
    assert.ok(await exists(path.join(t.dir, 'data', 'chara-src', 'ch-chiikawa-base.png')), 'placed base cached for later edits');
  } finally {
    await t.cleanup();
  }
});

test('import: a redrawn base retires the parts cut from the old drawing; the same drawing again keeps them', async () => {
  const t = await tempDir();
  try {
    const ids = ['ch-chiikawa-base', 'ch-chiikawa-body', 'ch-chiikawa-arms', 'ch-chiikawa-eyes-closed'];
    const src = JSON.parse(await readFile(MANIFEST_PATH, 'utf8'));
    src.items = src.items.filter((i) => ids.includes(i.id)).map(({ accepted, ...i }) => ({ ...i, refs: i.refs.filter((r) => ids.includes(r)), status: 'todo' }));
    const manifestPath = path.join(t.dir, 'manifest.json');
    await writeFile(manifestPath, JSON.stringify(src));
    const outputDir = path.join(t.dir, 'out');
    const deliver = async (files) => {
      const inbox = path.join(t.dir, 'inbox');
      await mkdir(inbox, { recursive: true });
      for (const [name, buf] of Object.entries(files)) await writeFile(path.join(inbox, name), buf);
      const logs = [];
      const run = await importAssets({ dir: inbox, manifestPath, outputDir, dataDir: path.join(t.dir, 'data'), log: (l) => logs.push(l), charaRes: 0.25 });
      assert.equal(run.failed, 0, logs.join('\n'));
      return { logs: logs.join('\n'), m: await loadManifest(manifestPath) };
    };
    const first = await deliver({ 'ch-chiikawa-base.png': await chibi(), 'ch-chiikawa-noarms.png': await chibi({ arms: false }), 'ch-chiikawa-eyes-closed.png': await chibi({ eyes: 'closed' }) });
    for (const id of ids) assert.equal(getItem(first.m, id).status, 'accepted', id);
    const again = await deliver({ 'ch-chiikawa-base.png': await chibi() });
    for (const id of ids) assert.equal(getItem(again.m, id).status, 'accepted', id);
    const eyes = path.join(outputDir, getItem(again.m, 'ch-chiikawa-eyes-closed').output);
    assert.ok(await exists(eyes));
    const redrawn = await deliver({ 'ch-chiikawa-base.png': await mochi() });
    assert.equal(getItem(redrawn.m, 'ch-chiikawa-base').status, 'accepted');
    for (const id of ids.slice(1)) {
      assert.equal(getItem(redrawn.m, id).status, 'todo', id);
      assert.equal(getItem(redrawn.m, id).accepted, undefined);
    }
    assert.equal(await exists(eyes), false, 'the old overlay is gone');
    assert.match(redrawn.logs, /예전 조각은 뺐어요/);
  } finally {
    await t.cleanup();
  }
});

test('overrides: hand-written positions apply to exactly the drawing they were made for', async () => {
  const t = await tempDir();
  try {
    const src = JSON.parse(await readFile(MANIFEST_PATH, 'utf8'));
    src.items = src.items.filter((i) => i.id === 'ch-chiikawa-base').map(({ accepted, ...i }) => ({ ...i, refs: [], status: 'todo' }));
    const manifestPath = path.join(t.dir, 'manifest.json');
    await writeFile(manifestPath, JSON.stringify(src));
    const png = await chibi();
    const other = await chibi({ s: 0.9 });
    const key = createHash('sha256').update(png).digest('hex').slice(0, 16);
    const studio = createStudio({ dataDir: path.join(t.dir, 'data'), manifestPath, outputDir: path.join(t.dir, 'out'), client: {} });
    const imp = createCharaImporter({ studio, manifestPath, outputDir: path.join(t.dir, 'out'), dataDir: path.join(t.dir, 'data'), log: () => {}, res: 0.25, overrides: { [key]: { set: { handR: [700, 1000] } } } });
    const hand = async (buf) => {
      const file = path.join(t.dir, 'x.png');
      await writeFile(file, buf);
      await imp.importOne('ch-chiikawa-base', file, 'x.png');
      return getItem(await loadManifest(manifestPath), 'ch-chiikawa-base').meta.anchors.handR;
    };
    assert.deepEqual(await hand(png), [700, 1000]);
    assert.notDeepEqual(await hand(other), [700, 1000]);
    // `placement` replaces the automatic scale
    const base = getItem(await loadManifest(manifestPath), 'ch-chiikawa-base').meta;
    const placed = createCharaImporter({ studio, manifestPath, outputDir: path.join(t.dir, 'out'), dataDir: path.join(t.dir, 'data'), log: () => {}, res: 0.25, overrides: { [key]: { placement: { ...base.placement, unit: base.placement.unit / 2 }, set: {} } } });
    await writeFile(path.join(t.dir, 'x.png'), png);
    await placed.importOne('ch-chiikawa-base', path.join(t.dir, 'x.png'), 'x.png');
    assert.ok(getItem(await loadManifest(manifestPath), 'ch-chiikawa-base').meta.bbox.h < base.bbox.h * 0.7);
  } finally {
    await t.cleanup();
  }
  // the shipped file: comments + hash keys with known fields
  const shipped = JSON.parse(await readFile(new URL('../server/assets/chara-overrides.json', import.meta.url), 'utf8'));
  for (const [k, v] of Object.entries(shipped)) {
    if (k.startsWith('_')) continue;
    assert.match(k, /^[0-9a-f]{16}$/);
    if (v.placement) assert.ok(['unit', 'cx', 'feet'].every((f) => Number.isFinite(v.placement[f])));
    for (const f of Object.keys(v.set ?? {})) assert.ok(['head', 'face', 'neck', 'handL', 'handR', 'back', 'eyes', 'mouth', 'headBox'].includes(f), f);
    for (const [id, p] of Object.entries(v.props ?? {})) {
      assert.ok(PROP_SHEETS.some((sheet) => sheet.cells.some((c) => c.id === id)), id);
      for (const c of p.cuts ?? []) assert.ok(c.poly.length >= 3 && c.poly.every((q) => q.length === 2 && q.every(Number.isFinite)), id);
      const w = p.wear;
      assert.ok(w && (w.w > 0.1 && w.w < 1.6 || w.eyes?.length === 2) && w.at.length === 2 && ['head', 'eyes', 'neck', 'hand', 'back'].includes(w.to), id);
    }
  }
});

test('differentDrawing: a re-export is the same drawing, other proportions are not', async () => {
  const a = await rawOf(await chibi());
  assert.equal(differentDrawing(a, a), false);
  assert.equal(differentDrawing(a, shiftRaw(a, 60, 0)), true);
  assert.equal(differentDrawing(a, { ...a, w: a.w + 1 }), true);
});

// ---------- renderer / MC plug-ins ----------

test('renderer: art anchors + rects, `_` ids, hand item rides the right arm, expressions drop blink/talk; sheet timing', () => {
  try {
    setAssetIndex({
      'ch-chiikawa-base': { url: '/b.webp', kind: 'chara', meta: { character: 'chiikawa', part: 'base', rect: [140, 420, 740, 883], anchors: { head: [512, 444], face: [512, 700], neck: [512, 917], handL: [165, 994], handR: [859, 996], back: [512, 1109] }, eyes: [[402, 704], [617, 704]], headBox: { left: 167, right: 856, top: 444, bottom: 917 }, bbox: { x: 140, y: 420, w: 740, h: 883 } } },
      'ch-chiikawa-body': { url: '/body.webp', kind: 'chara', meta: { character: 'chiikawa', part: 'body', rect: [160, 420, 700, 883] } },
      'ch-chiikawa-arms': { url: '/arms.webp', kind: 'chara', meta: { character: 'chiikawa', part: 'arms', rect: [140, 916, 745, 113], pivots: { armL: [250, 956], armR: [775, 957] } } },
      'ch-chiikawa-eyes-closed': { url: '/ec.webp', kind: 'chara', meta: { character: 'chiikawa', part: 'eyes-closed', rect: [380, 680, 260, 70], overlay: true } },
      'ch-chiikawa-expr-cry': { url: '/cry.webp', kind: 'chara', meta: { character: 'chiikawa', part: 'expr-cry', rect: [300, 600, 420, 360], overlay: true } },
      'npc-bear-cub-base': { url: '/bear.webp', kind: 'chara', meta: { npc: 'bear_cub', part: 'base' } },
      'prop-balloon': { url: '/balloon.webp', kind: 'prop', width: 100, height: 200, meta: { prop: 'balloon', slot: 'hand', anchor: [50, 180], scale: 1 } },
    });
    const r = rasterParts({ character: 'chiikawa' });
    assert.deepEqual(r.anchors.handR, [859, 996]);
    const svg = charaSvg({ character: 'chiikawa', props: { hand: 'balloon' } }, { crop: 'full' });
    assert.match(svg, /<image class="ch-r body" href="\/body.webp" x="160" y="420" width="700" height="883" preserveAspectRatio="none"\/>/);
    // the balloon is inside the right arm's rig group, in the place of the drawn balloon at the art's hand anchor
    const armR = svg.slice(svg.indexOf('data-rig="armR"'));
    const m = /data-rig="propR" data-px="859" data-py="996"><image class="ch-prop-img" href="\/balloon.webp" x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/.exec(armR.slice(0, armR.indexOf('</g></g>') + 8));
    assert.ok(m, armR.slice(0, 400));
    const [x, y, w, h] = m.slice(1).map(Number);
    assert.ok(x < 859 && x + w > 859 && y < 900 && y + h > 960 && y + h < 1100, `held at the hand: ${[x, y, w, h]}`);
    assert.ok(Math.abs(h / w - 2) < 0.02, 'keeps its proportions');
    assert.match(svg, /class="ch-ec" display="none"><image class="ch-r eyes"/);
    // with an expression overlay: the cry face, no blink / talk overlays on top of it
    const cry = charaSvg({ character: 'chiikawa' }, { expression: 'cry' });
    assert.match(cry, /class="ch-r expr" href="\/cry.webp"/);
    assert.doesNotMatch(cry, /ch-ec/);
    // crops follow the drawing (face crop centred on the measured head)
    const face = charaSvg({ character: 'chiikawa' }, { crop: 'face' });
    const [, vy, , vh] = /viewBox="([\d.-]+) ([\d.-]+) ([\d.-]+) ([\d.-]+)"/.exec(face).slice(1).map(Number);
    assert.ok(Math.abs(vy + vh / 2 - (444 + 917) / 2) < 60, `face crop centre ${vy + vh / 2}`);
    // art that is only a base so far (no separate arms): the held item doesn't swing with an arm that isn't there
    const base = { url: '/b.webp', kind: 'chara', meta: { character: 'chiikawa', part: 'base', rect: [140, 420, 740, 883], anchors: r.anchors, eyes: r.eyes, headBox: r.headBox, bbox: r.bbox } };
    const waving = () => charaSvg({ character: 'chiikawa', props: { hand: 'umbrella' } }, { pose: 'cheer' });
    assert.match(waving(), /<g transform="[^"]+" data-rig="propR"/);
    setAssetIndex({ 'ch-chiikawa-base': base, 'npc-bear-cub-base': { url: '/bear.webp', kind: 'chara', meta: { npc: 'bear_cub', part: 'base' } } });
    assert.match(waving(), /<g data-rig="propR"/);
    // npc ids with `_` are found by their manifest spelling (npc-bear-cub-base)
    assert.match(charaSvg({ npc: 'bear_cub', props: {} }), /href="\/bear.webp"/);
  } finally {
    setAssetIndex({});
  }
  const sheet = sheetDef({ url: '/s.webp', width: 800, height: 900, meta: { grid: [2, 2], frames: 4, loop: false, seq: [0, 1, 2, 1, 3], frameMs: [180, 150, 190, 100, 230], rect: [118, 430, 788, 882], heads: [[0, 116], [0, 22], [0, 20], [0, 56]] } });
  assert.deepEqual(sheet.size, [800, 900]);
  assert.equal(sheet.heads.length, 4);
  assert.equal(spriteDuration(sheet), 850);
  assert.deepEqual([0, 179, 180, 329, 330, 519, 520, 619, 620, 849].map((t) => spriteFrame(t, sheet)), [0, 0, 1, 1, 2, 2, 1, 1, 3, 3]);
  assert.equal(spriteFrame(850, sheet), -1);
  assert.equal(spriteFrame(900, { ...sheet, loop: true }), 0);
  assert.equal(sheetDef({ url: '/s', meta: { grid: [2, 2], seq: [0, 9], frameMs: [1, 1] } }).seq, undefined, 'out-of-range frames ignored');
});

test('MC overlays: lookup by meta.part, percent box + breathing origin, talk length', () => {
  const find = ({ kind, mc, part }) => (kind === 'mc' && mc === 'hoya' && part === 'eyes-closed' ? { url: '/e.png', meta: { mc, part, rect: [256, 512, 512, 128], size: [1024, 1024] } } : null);
  const o = mcOverlays('hoya', find);
  assert.equal(o.eyes.url, '/e.png');
  assert.equal(o.mouth, null);
  assert.equal(overlayStyle(o.eyes), 'left:25%;top:50%;width:50%;height:12.5%;transform-origin:50% 400%');
  assert.equal(mcTalkMs(''), 700);
  assert.equal(mcTalkMs('가'.repeat(100)), 2600);
});

// ---------- pictures with several drawings ----------

test('sheets: names, whole shapes per cell (over the cell border, soft edges), empty and joined cells, the main shape', async () => {
  assert.deepEqual(sheetRole('ch-usagi-faces'), { group: 'faces', prefix: 'ch-usagi' });
  assert.deepEqual(sheetRole('props-3'), { group: 'props', n: 3 });
  assert.deepEqual(sheetRole('mc-bomi-poses'), { group: 'mc', dog: 'bomi', sheet: 'poses' });
  assert.equal(sheetRole('mc-hoya-neutral'), null);
  assert.deepEqual(sheetRole('pets-1'), { group: 'friends', name: 'pets-1' });
  assert.ok(importRank('ch-usagi-base') < importRank('friends-1'));
  assert.ok(importRank('mc-hoya-base') < importRank('mc-hoya-faces'));
  assert.equal(sheetRole('ch-usagi-base'), null);
  assert.equal(sheetRole('prop-crown'), null);
  assert.ok(importRank('ch-usagi-base') < importRank('ch-usagi-faces') && importRank('ch-usagi-faces') <= importRank('npc-penguin-base') + 8);
  const box = (x, y, w, h) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#3a2020"/>`;
  // 2×2 cells of 60: cell 1 = a block reaching over the border + a dot, cell 2 = a block, cell 3 empty, cell 4 = a very wide block
  const raw = keyBackdrop(await rawOf(await svgPng(120, 120, box(10, 10, 54, 20) + box(12, 44, 6, 6) + box(80, 12, 20, 20) + box(32, 90, 85, 12))));
  const s = sliceGrid(raw, [2, 2]);
  assert.deepEqual(s.cells.map((c) => !!c), [true, true, false, true]);
  assert.deepEqual(s.cells[0].box, { left: 8, top: 8, right: 65, bottom: 51 });
  assert.equal(s.cells[0].shapes, 2);
  assert.deepEqual(s.joined, [3]);
  assert.equal(figureStats(mainShape(s.cells[0].raw)).height, 20, 'without the dot');
});

test('keying: a dark pen line keeps its soft edge without a magenta cast; its thickness is measured', async () => {
  const src = await rawOf(await svgPng(120, 120, '<circle cx="60" cy="60" r="40" fill="#fff" stroke="#000" stroke-width="8"/>', 'rgb(255,0,255)'));
  const k = keyBackdrop(src);
  let soft = 0;
  for (let p = 0; p < 120 * 120; p++) {
    const [r, g, b, a] = k.data.subarray(p * 4, p * 4 + 4);
    if (a > 30 && a < 225) {
      soft++;
      assert.ok(r - g < 40 && b - g < 40, `pink edge ${[r, g, b, a]}`);
    }
  }
  assert.ok(soft > 60, `soft edge pixels ${soft}`);
  const w = outlineWidth(k, '#000000');
  assert.ok(w >= 7 && w <= 10, `${w}`);
  assert.equal(outlineWidth({ data: Buffer.alloc(400), w: 10, h: 10 }, '#000000'), null);
});

test('import: a 3×3 face sheet becomes blink / talk / expression overlays; a body that moves is a full swap; a prop sheet fills its props', async () => {
  const t = await tempDir();
  try {
    const parts = ['eyes-closed', 'mouth-open', 'expr-joy', 'expr-cry', 'expr-shock', 'expr-angry', 'expr-love', 'expr-sweat'];
    const props = PROP_SHEETS[2].cells.map((c) => `prop-${c.id.replace(/_/g, '-')}`);
    const ids = ['ch-chiikawa-base', ...parts.map((p) => `ch-chiikawa-${p}`), ...props];
    const src = JSON.parse(await readFile(MANIFEST_PATH, 'utf8'));
    src.items = src.items.filter((i) => ids.includes(i.id)).map(({ accepted, ...i }) => ({ ...i, refs: i.refs.filter((r) => ids.includes(r)), status: 'todo' }));
    await mkdir(path.join(t.dir, 'm'), { recursive: true });
    const manifestPath = path.join(t.dir, 'm', 'manifest.json');
    await writeFile(manifestPath, JSON.stringify(src));
    const inbox = path.join(t.dir, 'inbox');
    await mkdir(inbox);
    const grid = async (cells, cols, w, h) => sharp({ create: { width: cols * w, height: (cells.length / cols) * h, channels: 3, background: { r: 250, g: 62, b: 244 } } })
      .composite(cells.map((input, i) => ({ input, left: (i % cols) * w, top: Math.floor(i / cols) * h }))).png().toBuffer();
    const heart = '<path d="M170 90 l12 -12 l8 8 l-20 24 l-20 -24 l8 -8 Z" fill="#f55" stroke="#7a2020" stroke-width="3"/>';
    const cells = [{}, { eyes: 'closed' }, { extra: '<ellipse cx="112" cy="152" rx="7" ry="9" fill="#a33"/>' }, { eyes: 'closed' }, { eyes: 'closed', tears: true }, { raised: true }, { eyes: 'closed' }, { eyes: 'closed', extra: heart }, {}];
    await writeFile(path.join(inbox, 'ch-chiikawa-base.png'), await chibi());
    // the sheet comes back squeezed by 3 % (as delivered sheets do at times)
    const sheet = await grid(await Promise.all(cells.map((o) => chibi(o))), 3, 224, 300);
    await writeFile(path.join(inbox, 'ch-chiikawa-faces.png'), await sharp(sheet).resize(652, 900, { fit: 'fill' }).png().toBuffer());
    await writeFile(path.join(inbox, 'props-3.png'), await grid(await Promise.all(props.map((_, i) => svgPng(80, 120, `<rect x="${30 - i}" y="20" width="${20 + 2 * i}" height="80" fill="#fc6" stroke="#3a2020" stroke-width="5"/>`))), 4, 80, 120));
    await writeFile(path.join(inbox, 'props-9.png'), await chibi());
    const logs = [];
    const run = await importAssets({ dir: inbox, manifestPath, outputDir: path.join(t.dir, 'out'), dataDir: path.join(t.dir, 'data'), log: (l) => logs.push(l), charaRes: 0.25 });
    assert.equal(run.failed, 1, logs.join('\n')); // props-9 is not in the request
    assert.match(run.results.find((r) => !r.ok).error, /9번 장은 요청서에 없어요/);
    assert.ok(logs.some((l) => /가로 비율을 기본 그림에 맞춤/.test(l)), logs.join('\n'));
    assert.ok(!logs.some((l) => /몸이 기본 그림과 달라요/.test(l)));
    const m = await loadManifest(manifestPath);
    const meta = (p) => getItem(m, `ch-chiikawa-${p}`).meta;
    for (const p of parts.slice(0, 7)) assert.equal(getItem(m, `ch-chiikawa-${p}`).status, 'accepted', p);
    assert.equal(getItem(m, 'ch-chiikawa-expr-sweat').status, 'todo', 'the same face again is not an expression');
    assert.match(run.results.find((r) => r.id === 'ch-chiikawa-faces').warnings.join(), /9번 칸\(진땀\)이 기본 얼굴과 똑같아요/);
    for (const p of ['eyes-closed', 'mouth-open', 'expr-joy', 'expr-cry', 'expr-love']) assert.equal(meta(p).overlay, true, p);
    assert.equal(meta('expr-shock').overlay, false, 'raised arms → the whole figure');
    const b = getItem(m, 'ch-chiikawa-base').meta;
    const inHead = ([x, y, w, h]) => x >= b.headBox.left && x + w <= b.headBox.right && y >= b.headBox.top && y + h <= b.headBox.bottom + 20;
    assert.ok(inHead(meta('eyes-closed').rect), `${meta('eyes-closed').rect}`);
    assert.ok(meta('expr-love').rect[0] + meta('expr-love').rect[2] > b.headBox.right - 40, 'the heart beside the head is part of it');
    assert.ok(b.lineWidth > 4 && b.lineWidth < 40);
    for (const p of props) assert.equal(getItem(m, p).status, 'accepted', p);
    const size = (i) => getItem(m, props[i]).accepted;
    assert.ok(size(7).width / size(7).height > (size(0).width / size(0).height) * 1.3, 'cells in reading order');
    assert.deepEqual((await readdir(inbox)).sort(), ['props-9.png']);
  } finally {
    await t.cleanup();
  }
});

test('import: a sheet of friends / pets becomes one base picture per species, standing on the same line', async () => {
  const t = await tempDir();
  try {
    const def = FRIEND_SHEETS.find((f) => f.name === 'friends-2');
    const pets = FRIEND_SHEETS.find((f) => f.name === 'pets-1');
    const idOf = (d) => (c) => `${d.owner}-${c.id.replace(/_/g, '-')}-base`;
    const ids = [...def.cells.map(idOf(def)), ...pets.cells.map(idOf(pets))];
    const src = JSON.parse(await readFile(MANIFEST_PATH, 'utf8'));
    src.items = src.items.filter((i) => ids.includes(i.id)).map(({ accepted, ...i }) => ({ ...i, refs: [], status: 'todo' }));
    assert.equal(src.items.length, ids.length);
    const manifestPath = path.join(t.dir, 'manifest.json');
    await writeFile(manifestPath, JSON.stringify(src));
    const inbox = path.join(t.dir, 'inbox');
    await mkdir(inbox);
    const sheet = async (cells, cols) => sharp({ create: { width: cols * 224, height: (cells.length / cols) * 300, channels: 3, background: { r: 250, g: 62, b: 244 } } })
      .composite((await Promise.all(cells.map((o) => chibi(o)))).map((input, i) => ({ input, left: (i % cols) * 224, top: Math.floor(i / cols) * 300 }))).png().toBuffer();
    // drawn at different sizes: the head-to-feet height is made the same, a pet fits its own (smaller) box
    await writeFile(path.join(inbox, 'friends-2.png'), await sheet([{}, { s: 0.8 }, { s: 1.1 }, { s: 0.9 }], 2));
    await writeFile(path.join(inbox, 'pets-1.png'), await sheet(pets.cells.map((_, i) => ({ s: 0.7 + i * 0.04 })), 4));
    await writeFile(path.join(inbox, 'pets-2.png'), await chibi());
    const run = await importAssets({ dir: inbox, manifestPath, outputDir: path.join(t.dir, 'out'), dataDir: path.join(t.dir, 'data'), log: () => {}, charaRes: 0.25 });
    assert.match(run.results.find((r) => !r.ok).error, /요청서에 없는 장/);
    assert.equal(run.failed, 1);
    const m = await loadManifest(manifestPath);
    const metas = ids.map((id) => {
      assert.equal(getItem(m, id).status, 'accepted', id);
      return getItem(m, id).meta;
    });
    const feet = metas.map((x) => x.bbox.y + x.bbox.h);
    assert.ok(Math.max(...feet) - Math.min(...feet) <= 12, `${feet}`);
    const h = metas.map((x) => x.bbox.h);
    assert.ok(Math.max(...h.slice(0, 4)) - Math.min(...h.slice(0, 4)) <= 24, `friends ${h.slice(0, 4)}`);
    assert.ok(Math.max(...h.slice(4)) - Math.min(...h.slice(4)) <= 24 && h[4] < h[0] * 0.9, `pets ${h.slice(4)}`);
  } finally {
    await t.cleanup();
  }
});

test('import: an MC dog from its base, 3×3 faces and 3×1 poses: one size and place, blink / talk overlays only touch eyes / mouth', async () => {
  const t = await tempDir();
  try {
    const all = ['neutral', 'eyes-closed', 'mouth-open', 'joy', 'surprise', 'sad', 'angry', 'proud', 'sleepy', 'pose-wave', 'pose-clap', 'pose-mic'].map((p) => `mc-hoya-${p}`);
    const src = JSON.parse(await readFile(MANIFEST_PATH, 'utf8'));
    src.items = src.items.filter((i) => all.includes(i.id)).map(({ accepted, ...i }) => ({ ...i, refs: [], localRefs: [], status: 'todo' }));
    assert.equal(src.items.length, all.length);
    const manifestPath = path.join(t.dir, 'manifest.json');
    await writeFile(manifestPath, JSON.stringify(src));
    const inbox = path.join(t.dir, 'inbox');
    await mkdir(inbox);
    const mouth = '<ellipse cx="112" cy="152" rx="9" ry="11" fill="#a33" stroke="#2a2020" stroke-width="2"/>';
    const row = async (cells, cols) => sharp({ create: { width: cols * 224, height: (cells.length / cols) * 300, channels: 3, background: { r: 250, g: 62, b: 244 } } })
      .composite((await Promise.all(cells.map((o) => chibi(o)))).map((input, i) => ({ input, left: (i % cols) * 224, top: Math.floor(i / cols) * 300 }))).png().toBuffer();
    const faces = await row([{}, { eyes: 'closed' }, { extra: mouth }, { eyes: 'closed', extra: mouth }, { extra: mouth }, { tears: true }, { eyes: 'closed' }, { raised: true }, {}], 3);
    const poses = await row([{ raised: true }, { extra: mouth }, {}], 3);
    const args = { dir: inbox, manifestPath, outputDir: path.join(t.dir, 'out'), dataDir: path.join(t.dir, 'data'), log: () => {}, mcRes: 0.25 };
    await writeFile(path.join(inbox, 'mc-hoya-poses.png'), poses);
    const early = await importAssets(args);
    assert.match(early.results[0].error, /기본 그림\(mc-hoya-base\)을 먼저/);
    await writeFile(path.join(inbox, 'mc-hoya-base.png'), await chibi({ s: 1.1 })); // another size than the sheets
    await writeFile(path.join(inbox, 'mc-hoya-faces.png'), faces);
    const run = await importAssets(args);
    assert.equal(run.failed, 0, run.results.map((r) => r.error).join('\n'));
    const m = await loadManifest(manifestPath);
    for (const id of all) assert.equal(getItem(m, id).status, id === 'mc-hoya-sleepy' ? 'todo' : 'accepted', id);
    assert.match(run.results.find((r) => r.id === 'mc-hoya-faces').warnings.join(), /9번 칸\(졸림\)이 기본 얼굴과 똑같아요/);
    const pic = async (id) => rawOf(await readFile(path.join(t.dir, 'out', getItem(m, id).accepted.file)));
    const ref = figureStats(await pic('mc-hoya-neutral'));
    assert.ok(Math.abs(ref.feetY - MC_FIGURE.feet / 4) <= 2 && Math.abs(ref.bbox.top - MC_FIGURE.top / 4) <= 3, `${ref.bbox.top} ${ref.feetY}`);
    for (const p of ['joy', 'sad', 'proud', 'pose-wave', 'pose-mic']) {
      const st = figureStats(await pic(`mc-hoya-${p}`));
      assert.ok(Math.abs(st.feetY - ref.feetY) <= 3 && Math.abs(st.height - ref.height) <= 5, `${p} ${st.feetY} ${st.height}`);
    }
    const eyes = getItem(m, 'mc-hoya-eyes-closed').meta;
    const talk = getItem(m, 'mc-hoya-mouth-open').meta;
    assert.deepEqual(eyes.size, [256, 256]);
    assert.ok(eyes.rect[1] + eyes.rect[3] <= talk.rect[1] + 10 && eyes.rect[2] > talk.rect[2], `${eyes.rect} / ${talk.rect}`);
    // a new base makes the old overlays wrong until their sheet comes again
    await writeFile(path.join(inbox, 'mc-hoya-base.png'), await chibi({ s: 0.8 }));
    await importAssets(args);
    assert.equal(getItem(await loadManifest(manifestPath), 'mc-hoya-eyes-closed').status, 'todo');
  } finally {
    await t.cleanup();
  }
});

test('prop pictures take the place and size of the drawn prop', () => {
  assert.deepEqual(svgBounds('<g transform="translate(10 0)"><rect x="0" y="0" width="10" height="4"/></g><circle cx="50" cy="0" r="5"/>'), { x: 10, y: -5, w: 45, h: 10 });
  const arc = svgBounds('<path d="M0 0 h10 v10 q0 10 -10 10 Z" transform="rotate(90 0 0)"/>');
  assert.ok(Math.abs(arc.x + 20) < 0.01 && Math.abs(arc.y) < 0.01 && Math.abs(arc.w - 20) < 0.01 && Math.abs(arc.h - 10) < 0.01);
  assert.equal(svgBounds('<g></g>'), null);
  const k = { head: [512, 420], face: [512, 700], neck: [512, 950], handL: [230, 1050], handR: [800, 1050], back: [512, 1100], rx: 390, H: 500, ex: 116, er: 30, bw: 200, mouthY: 800 };
  for (const [slot, ids] of Object.entries(DRAWN_PROPS)) {
    for (const id of ids) {
      for (const [w, h] of [[300, 300], [380, 120], [100, 384]]) {
        const b = propBox(slot, { width: w, height: h }, k, id);
        assert.ok(Object.values(b).every(Number.isFinite) && b.w > 5 && b.h > 5, `${id}`);
        assert.ok(Math.abs(b.w / b.h - w / h) < 0.01, `${id} keeps its proportions`);
        assert.ok(b.x > -400 && b.x + b.w < 1500 && b.y > -500 && b.y + b.h < 1700, `${id} ${JSON.stringify(b)}`);
      }
    }
  }
  const hat = propBox('head', { width: 300, height: 200 }, k, 'beanie');
  assert.ok(Math.abs(hat.x + hat.w / 2 - 512) < 25 && hat.w > 390 && hat.y + hat.h > 480, 'a hat sits on the head');
});

test('prop pictures fitted by hand: eyes, grip, floor, tilt, before the body', () => {
  const k = { head: [512, 420], face: [512, 720], neck: [512, 950], handL: [230, 1050], handR: [800, 1050], back: [512, 1120], rx: 400, H: 640, ex: 116, er: 30, bw: 200, mouthY: 800 };
  const at = (slot, wear, w = 200, h = 100, ctx = k) => propBox(slot, { width: w, height: h, meta: { wear } }, ctx, 'beanie');
  const g = at('face', { eyes: [0.25, 0.75], at: [0.5, 0.4], to: 'eyes' });
  assert.ok(Math.abs(g.x + g.w * 0.25 - (512 - 116)) < 0.01 && Math.abs(g.x + g.w * 0.75 - (512 + 116)) < 0.01, 'the lenses sit on the eyes');
  assert.ok(Math.abs(g.y + g.h * 0.4 - 720) < 0.01);
  const b = at('hand', { w: 0.4, at: [0.5, 0.9], to: 'hand', rot: 12 }, 100, 200);
  assert.deepEqual([b.x + b.w / 2, b.y + b.h * 0.9, b.w, b.rot, b.px, b.py], [800, 1050, 320, 12, 800, 1050]);
  const span = propSpan(b);
  assert.ok(span.w > b.w && span.x + span.w > b.x + b.w, 'a tilted thing leans outwards');
  assert.deepEqual(propSpan({ x: 1, y: 2, w: 3, h: 4 }), { x: 1, y: 2, w: 3, h: 4 });
  const cane = at('hand', { w: 0.2, at: [0.4, 0], to: 'hand', ground: true }, 100, 300);
  assert.ok(Math.abs(cane.y + cane.h - 1317) < 1 && Math.abs(cane.w / cane.h - 1 / 3) < 0.001, 'a cane reaches the floor');
  const cape = at('back', { w: 1.1, at: [0.5, 0.1], to: 'neck', ground: 'stretch' });
  assert.ok(Math.abs(cape.w - 880) < 0.01 && Math.abs(cape.y + cape.h - 1317) < 1, 'a cape keeps its width and hangs to the floor');
  const pack = at('back', { w: 0.8, at: [0.5, 0.5], to: 'back', above: true }, 100, 120);
  assert.ok(pack.y + pack.h <= 1311.01);
  assert.equal(at('back', { w: 0.3, at: [0.5, 0.1], to: 'back', front: true }).front, true);
  // a tall figure with a small head: held things follow the body, worn things the head
  const tall = { ...k, head: [512, 230], rx: 105 };
  assert.ok(at('hand', { w: 0.4, at: [0.5, 0.9], to: 'hand' }, 100, 200, tall).w > 170);
  assert.equal(at('head', { w: 1, at: [0.5, 1], to: 'head' }, 100, 100, tall).w, 210);
});

test('cutProp removes the hidden inside and closes the new edge with the line of the picture', async () => {
  const src = await rawOf(await svgPng(200, 200, '<rect x="20" y="20" width="160" height="160" fill="#e05050" stroke="#301818" stroke-width="10"/><rect x="60" y="60" width="80" height="60" fill="#808488" stroke="#301818" stroke-width="10"/>', null));
  const alpha = (r, x, y) => r.data[(y * r.w + x) * 4 + 3];
  const dark = (r, x, y) => r.data[(y * r.w + x) * 4] < 90;
  const inner = cutProp(src, [{ poly: [[0.2, 0.2], [0.8, 0.2], [0.8, 0.7], [0.2, 0.7]], luma: [110, 160] }]);
  assert.ok(alpha(inner, 100, 90) === 0 && alpha(inner, 60, 90) === 255 && dark(inner, 60, 90), 'only the grey inside goes, its line stays');
  assert.equal(alpha(inner, 100, 150), 255);
  const half = cutProp(src, [{ poly: [[-0.1, -0.1], [1.1, -0.1], [1.1, 0.75], [-0.1, 0.75]], close: true }]);
  assert.equal(alpha(half, 100, 140), 0);
  assert.ok(alpha(half, 100, 154) === 255 && dark(half, 100, 154), 'the cut edge has an outline');
  assert.ok(!dark(half, 100, 166), 'and the colour below it');
});

test('a sheet with the same head on another body: the heads are laid over each other', async () => {
  const head = '<circle cx="0" cy="0" r="50" fill="#c0c4c8" stroke="#301818" stroke-width="6"/><path d="M-34 -4 H34 L20 14 Q0 4 -20 14Z" fill="#301818"/>';
  const figure = (hs, hx, hy, body) => svgPng(300, 400, `${body}<g transform="translate(${hx} ${hy}) scale(${hs})">${head}</g>`, null);
  const base = await rawOf(await figure(0.8, 150, 60, '<rect x="100" y="90" width="100" height="290" fill="#c0c4c8" stroke="#301818" stroke-width="6"/>'));
  const cell = await rawOf(await figure(1.2, 140, 80, '<rect x="80" y="130" width="120" height="200" fill="#c0c4c8" stroke="#301818" stroke-width="6"/>'));
  const box = { left: 108, right: 192, top: 18, bottom: 100 };
  const a = alignHead(cell, base, box);
  assert.ok(Math.abs(a.sx - 0.8 / 1.2) < 0.02 && Math.abs(a.sy - 0.8 / 1.2) < 0.02, JSON.stringify(a));
  assert.ok(Math.abs(a.tx + 140 * a.sx - 150) < 1.5 && Math.abs(a.ty + 80 * a.sy - 60) < 1.5, JSON.stringify(a));
  assert.ok(a.error < 14);
  const again = alignHead(cell, base, box, { from: { ...a, tx: a.tx + 3 } });
  assert.ok(Math.abs(again.tx - a.tx) < 0.8, 'settles from a nearby answer');
  const inside = headInside(base, box, 5);
  assert.ok(inside[60 * 300 + 150] && !inside[60 * 300 + 109] && !inside[200 * 300 + 150], 'the face only: not the outline, not the body');
});

test('board sheets: leftover backdrop in tiny gaps becomes transparent, the drawing keeps its colours', () => {
  const px = [[254, 2, 253, 255], [150, 16, 141, 255], [232, 90, 100, 255], [190, 160, 220, 255], [45, 28, 30, 255]];
  const raw = unmixBackdrop({ data: Buffer.from(px.flat()), w: 5, h: 1 }, { r: 254, g: 2, b: 253 });
  const out = px.map((_, i) => [...raw.data.subarray(i * 4, i * 4 + 4)]);
  assert.equal(out[0][3], 0, 'pure backdrop');
  assert.ok(out[1][3] > 90 && out[1][3] < 160 && Math.max(...out[1].slice(0, 3)) < 60, 'half backdrop, half dark line');
  assert.deepEqual(out.slice(2), px.slice(2), 'pink, lavender and the line stay');
});
