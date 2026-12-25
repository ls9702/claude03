// CH-2: import of hand-delivered Chiikawa art (used by scripts/import-assets.js for kinds chara / prop / mc).
//
// One importer per run (`createCharaImporter`) keeps the reference families, the placed bases and the manifest in sync:
//   ch-/npc-/pet- base   ch-: keyed → placed by its OWN head top / feet (`ownFamily`); a new drawing resets the old parts.
//                        npc-/pet-: placed with the family transform (chiikawa's base defines it; every
//                        image drawn with it as reference keeps that scale; a per-image translation correction only when
//                        its own feet / centre are off by > 2 % / 3 % of the height) → anchors measured → published
//   body (= -noarms)     placed with its base's transform → arms = base − body (+ pivots, hand anchors on the base)
//   eyes-closed / mouth-open / expr-*   placed, registered, diffed against the base inside the face box → overlay
//                        (meta.overlay true); an expression edit that changed a lot outside the face → full swap
//   sheet-<action>       2×2 grid → frames uniformly scaled to the base, feet aligned, cells cropped (meta.rect, grid,
//                        frames, seq, frameMs, loop)
//   ch-<c>-faces         one 3×3 sheet of the same figure with nine expressions (gen-faces-guide.js CELLS) → cell 1 is laid over
//                        the base, every other cell is diffed against cell 1 → eyes-closed / mouth-open / expr-* overlays
//   prop-<id>            white → alpha, trimmed, meta.anchor (attach point) + meta.scale
//   props-<n>            sheet of 8 / 9 props on magenta (gen-props-guide.js SHEETS) → one prop-<id> per cell
//   friends-<n> / pets-<n>   several friends (단짝 후보) or pets in one picture (gen-friends-guide.js) → npc-* / pet-*-base
//   mc-<dog>-base        one dog in the roster's style: placed by its figure (MC_FIGURE) → mc-<dog>-neutral
//   mc-<dog>-faces       3×3 sheet → eyes-closed / mouth-open overlays, the other faces as whole pictures at the neutral picture's
//                        size and place; mc-<dog>-poses = 3×1 sheet → whole pictures, too
//   mc-<dog>-*           keyed + fit into the item's size (PNG, old paths); eyes-closed / mouth-open → overlays of neutral
// Every image is stored cropped to its content with `meta.rect` = where it sits on the 1024×1536 logical canvas.
// The placed full-resolution bases are cached losslessly in DATA_DIR/chara-src/ (edits delivered later diff against them;
// without the cache the published WebP is used).
import { readFileSync } from 'node:fs';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import sharp from 'sharp';
import { getItem, loadManifest } from '../server/assets/manifest.js';
import { PART_LABELS, idRole, propAssetId, sheetRole } from '../server/assets/charaIds.js';
import { limitSide, mainShape, slicePanels, sliceGrid } from '../server/assets/sheetSlice.js';
import { ALL_SHEETS as BOARD_SHEETS, YOKAI_SHEET, boardItemId, yokaiFile } from './gen-board-guide.js';
import { CELLS as FACE_CELLS } from './gen-faces-guide.js';
import { FRIEND_SHEETS } from './gen-friends-guide.js';
import { ICON_SHEETS, SCENE_SHEETS } from './gen-last-guide.js';
import { MC_FACE_CELLS, MC_POSE_CELLS } from './gen-mc-guide.js';
import { SHEETS as PROP_SHEETS } from './gen-props-guide.js';
import {
  alignHead,
  CANVAS,
  CHARA_RES,
  SHEET_RES,
  blit,
  boxAt,
  cleanRim,
  components,
  cropToContent,
  extractArms,
  extractOverlay,
  familyFrom,
  familyOfTransform,
  figureStats,
  headInside,
  headOverlay,
  headSpan,
  headWidth,
  headZone,
  keyBackdrop,
  measureAnchors,
  normalizeProp,
  normalizePropRaw,
  normalizeSheet,
  outlineWidth,
  ownFamily,
  placeOnCanvas,
  rawOf,
  rawToPng,
  rectToLogical,
  registerEdit,
  resizeRaw,
  shiftRaw,
  transformFor,
  transparentShare,
} from '../server/assets/charaPipeline.js';
import { removeWatermarkDetailed } from '../server/assets/watermark.js';

/** Frame order / timing of sprite sheets per action (the 2×2 jump: crouch, take-off, apex, take-off again, landing). */
export const SHEET_TIMING = Object.freeze({
  jump: { seq: [0, 1, 2, 1, 3], frameMs: [180, 150, 190, 100, 230], loop: false },
  default: { fps: 8, loop: true },
});
/** An expression edit that changed more than this outside the face box (pixels at the stored res, or share) is a swap. */
export const SWAP_OUTSIDE = { px: 2500, share: 0.25 };
/** Mean difference (0..255) up to which a sheet's head counts as the base's head (`alignHead`; the delivered armour: 10.6). */
const HEAD_MATCH = 24;

/** Hand-written corrections of measured values for single drawings (server/assets/chara-overrides.json), keyed by the source file's hash. */
const OVERRIDES = JSON.parse(readFileSync(new URL('../server/assets/chara-overrides.json', import.meta.url), 'utf8'));

/** Where an MC figure stands in its 1024² picture (head top … feet; free room above for surprise lines). */
export const MC_FIGURE = Object.freeze({ size: 1024, top: 132, feet: 1000 });

/** Pets have no common body: the whole drawing fits this box (canvas units), standing on the feet line, centred. */
const PET_BOX = { w: 800, h: 720 };
function petFamily(raw) {
  const st = figureStats(raw);
  if (!st) return null;
  const k = Math.min(PET_BOX.w / st.width, PET_BOX.h / st.height);
  const mid = (st.bbox.left + st.bbox.right + 1) / 2;
  return { unit: r4(k * raw.h), cx: r4((mid - raw.w / 2) / raw.h), feet: r4(st.feetY / raw.h), fx: r4((st.cx - raw.w / 2) / raw.h) };
}

/** Parts that are cut from / drawn over a base. */
export const PARTS_OF_BASE = Object.freeze(['body', 'arms', 'eyes-closed', 'mouth-open', 'expr-joy', 'expr-cry', 'expr-shock', 'expr-angry', 'expr-love', 'expr-sweat', 'sheet-jump']);

/** Two placed figures are different drawings when > `share` of their common area differs clearly (a re-export doesn't). */
export function differentDrawing(a, b, share = 0.06) {
  if (a.w !== b.w || a.h !== b.h) return true;
  let area = 0;
  let diff = 0;
  for (let i = 0; i < a.data.length; i += 4) {
    const oa = a.data[i + 3] > 128;
    const ob = b.data[i + 3] > 128;
    if (!oa && !ob) continue;
    area++;
    if (oa !== ob || Math.max(Math.abs(a.data[i] - b.data[i]), Math.abs(a.data[i + 1] - b.data[i + 1]), Math.abs(a.data[i + 2] - b.data[i + 2])) > 48) diff++;
  }
  return area === 0 || diff / area > share;
}

/** Connected drawn parts of a transparent picture. */
const partsOf = (raw) => components(Uint8Array.from({ length: raw.w * raw.h }, (_, p) => (raw.data[p * 4 + 3] > 0 ? 1 : 0)), raw.w, raw.h);
const biggestPart = (raw) => partsOf(raw).comps.reduce((a, b) => (b.area > (a?.area ?? 0) ? b : a), null);
const overlaps = (a, b) => a.minX <= b.maxX && a.maxX >= b.minX && a.minY <= b.maxY && a.maxY >= b.minY;
/** Only the connected parts that pass `keep`. */
function keepParts(raw, keep) {
  const { labels, comps } = partsOf(raw);
  const ok = new Set(comps.filter((c) => keep(c, labels)).map((c) => c.id));
  const data = Buffer.from(raw.data);
  for (let p = 0; p < labels.length; p++) if (!ok.has(labels[p])) data[p * 4 + 3] = 0;
  return { ...raw, data };
}
/** Share of dark pixels of `base` under one connected part (an open eye is dark, blush hatches are mostly not). */
function darkShare(base, labels, c) {
  let dark = 0;
  for (let y = c.minY; y <= c.maxY; y++) {
    for (let x = c.minX; x <= c.maxX; x++) {
      const p = y * base.w + x;
      if (labels[p] === c.id && base.data[p * 4 + 3] > 128 && Math.max(base.data[p * 4], base.data[p * 4 + 1], base.data[p * 4 + 2]) < 90) dark++;
    }
  }
  return dark / c.area;
}

const r1 = (v) => Math.round(v * 10) / 10;
const r4 = (v) => Math.round(v * 10000) / 10000;
const pct = (v) => `${v >= 0 ? '+' : ''}${(v * 100).toFixed(1)}%`;
const kb = (n) => `${Math.round(n / 1024)} KB`;

/**
 * @param {{studio, manifestPath, outputDir, dataDir, log?, res?}} ctx
 */
/**
 * Backdrop left inside tiny enclosed gaps (between railings, under a stair): every pixel that is clearly part magenta is un-mixed into
 * drawing colour + transparency. Only for pictures without magenta of their own (board sheets).
 */
export function unmixBackdrop(raw, bg = { r: 255, g: 0, b: 255 }) {
  const { data } = raw;
  const full = Math.max(1, Math.min(bg.r, bg.b) - bg.g);
  for (let p = 0; p < data.length; p += 4) {
    if (!data[p + 3]) continue;
    const [r, g, b] = [data[p], data[p + 1], data[p + 2]];
    if (Math.min(r, b) - g < 64 || Math.abs(r - b) > 60) continue;
    const t = Math.min(1, (Math.min(r, b) - g) / full);
    const keep = 1 - t;
    data[p + 3] = Math.round(data[p + 3] * (keep < 0.12 ? 0 : keep));
    if (keep >= 0.12) for (const [c, v] of [[0, bg.r], [1, bg.g], [2, bg.b]]) data[p + c] = Math.max(0, Math.min(255, Math.round((data[p + c] - v * t) / keep)));
  }
  return raw;
}

export function createCharaImporter({ studio, manifestPath, outputDir, dataDir, log = console.log, res = CHARA_RES, mcRes = 1, overrides = OVERRIDES }) {
  const cacheDir = path.join(dataDir, 'chara-src');
  const placedMem = new Map(); // prefix → placed base raw (full canvas at res)
  let written = 0;

  const manifest = () => loadManifest(manifestPath);

  async function readSource(file, { mark = false } = {}) {
    const png = await sharp(await readFile(file)).rotate().png().toBuffer();
    // the ✦ of the Gemini app may lie on a drawing of a sheet (on the plain backdrop the keying removes it anyway)
    return rawOf(mark ? (await removeWatermarkDetailed(png)).buffer : png);
  }

  async function publish(id, raw, meta, from) {
    const png = await rawToPng(raw);
    const out = await studio.publish(id, png, { meta, from });
    written += out.bytes ?? 0;
    return out;
  }

  /** Published (cropped) canvas image of an item → the full canvas raw at `res` (null when missing). */
  async function publishedCanvas(item) {
    if (item?.status !== 'accepted' || !item.accepted?.file) return null;
    const file = path.join(outputDir, item.accepted.file);
    let raw;
    try {
      raw = await rawOf(await readFile(file));
    } catch {
      return null;
    }
    const r = item.meta?.res ?? res;
    const rect = item.meta?.rect ?? [0, 0, CANVAS.w, CANVAS.h];
    const W = Math.round(CANVAS.w * res);
    const H = Math.round(CANVAS.h * res);
    const w = Math.round(rect[2] * res);
    const h = Math.round(rect[3] * res);
    if (r !== res || raw.w !== w || raw.h !== h) raw = await resizeRaw(raw, w, h);
    return blit(raw, W, H, Math.round(rect[0] * res), Math.round(rect[1] * res));
  }

  /** The placed base of a family (memory → DATA_DIR/chara-src cache → published WebP). */
  async function placedBase(prefix, m) {
    if (placedMem.has(prefix)) return placedMem.get(prefix);
    try {
      const raw = await rawOf(await readFile(path.join(cacheDir, `${prefix}-base.png`)));
      if (raw.w === Math.round(CANVAS.w * res)) {
        placedMem.set(prefix, raw);
        return raw;
      }
    } catch {
      /* no cache */
    }
    const raw = await publishedCanvas(getItem(m, `${prefix}-base`));
    if (raw) placedMem.set(prefix, raw);
    return raw;
  }

  async function cacheBase(prefix, raw) {
    placedMem.set(prefix, raw);
    await mkdir(cacheDir, { recursive: true });
    await writeFile(path.join(cacheDir, `${prefix}-base.png`), await rawToPng(raw));
  }

  /** Place one keyed source with a family; logs a correction. */
  async function place(keyed, family) {
    const st = figureStats(keyed);
    if (!st) throw new Error('그림이 비어 있어요 (배경 제거 후 남은 게 없음)');
    const t = transformFor(family, keyed.w, keyed.h, st);
    const placed = cleanRim(await placeOnCanvas(keyed, t, { res }));
    return { placed, t, st };
  }

  const placementNote = (t) => {
    const parts = [];
    if (t.corrected.y) parts.push(`발 위치 보정 ${pct(t.dev.y)}`);
    if (t.corrected.x) parts.push(`가운데 보정 ${pct(t.dev.x)}`);
    return parts.length ? `⚠️ ${parts.join(' · ')} (이 그림만 이동)` : `배치 그대로 (발 ${pct(t.dev.y)} · 가운데 ${pct(t.dev.x)})`;
  };

  /** The figure itself (`ch-` / `npc-` / `pet-` … `-base`): placed on the canvas, measured, published. `keyed` = the cut-out drawing. */
  async function importBase(id, keyed, file, name, { src, notes, warnings, derived, before, batch, family: given = null, fix: givenFix = null }) {
    const m = await manifest();
    const item = getItem(m, id);
    const { prefix } = idRole(id);
    const isMaster = prefix === 'ch-chiikawa';
    const master = getItem(m, 'ch-chiikawa-base');
    // roster characters are drawn from their own reference picture → placed by their own drawing; friends / pets are
    // drawn next to chiikawa's base and keep that scale
    const fix = givenFix ?? overrides[createHash('sha256').update(await readFile(file)).digest('hex').slice(0, 16)];
    let family = given;
    if (family) family = { ...family };
    else if (fix?.placement) family = { ...fix.placement, fx: r4((figureStats(keyed).cx - keyed.w / 2) / keyed.h) };
    else if (prefix.startsWith('ch-')) family = ownFamily(keyed);
    else if (master?.status === 'accepted' && master.meta?.placement) family = master.meta.placement;
    else {
      family = ownFamily(keyed);
      warnings.push('치이카와 기본 그림(ch-chiikawa-base)이 아직 없어서 이 그림 자체 기준으로 배치했어요');
    }
    if (!family) throw new Error('그림이 비어 있어요 (배경 제거 후 남은 게 없음)');
    const { placed, t } = await place(keyed, family);
    notes.push(placementNote(t));
    const anchors = measureAnchors(placed, { res });
    if (fix?.set) {
      Object.assign(anchors, fix.set);
      notes.push(`직접 적은 위치 사용: ${Object.keys(fix.set).join(', ')}`);
    }
    if (!anchors.eyes) warnings.push('눈을 찾지 못했어요 — 얼굴 소품(안경) 위치는 추정값');
    const crop = cropToContent(placed);
    const mainH = isMaster ? anchors.bbox.h : master?.meta?.bbox?.h ?? null;
    if (mainH) notes.push(`키 = 치이카와 대비 ×${(anchors.bbox.h / mainH).toFixed(2)}`);
    const meta = {
      res,
      rect: rectToLogical(crop.rect, res),
      zoom: family.zoom ?? 1, // drawn × zoom about the feet (a big tail made the stored figure small)
      placement: { ...familyOfTransform(t, keyed.w, keyed.h), ...(family.fx != null ? { fx: family.fx } : {}) },
      anchors: { head: anchors.head, face: anchors.face, neck: anchors.neck, handL: anchors.handL, handR: anchors.handR, back: anchors.back },
      eyes: anchors.eyes,
      eyeKind: fix?.set?.eyes ? 'disc' : anchors.eyeKind,
      mouth: anchors.mouth,
      line: anchors.line,
      lineWidth: r1((outlineWidth(placed, anchors.line) ?? 9) / res),
      headBox: anchors.headBox,
      headWidth: r1(headWidth(placed) / res),
      bbox: anchors.bbox,
      source: [src.w, src.h],
    };
    // parts cut from another drawing of this character would no longer fit: they go back to the wanted list
    const parts = PARTS_OF_BASE.filter((p) => getItem(m, `${prefix}-${p}`)?.status === 'accepted' && !batch.has(`${prefix}-${p}`) && !(p === 'arms' && batch.has(`${prefix}-body`)));
    const old = parts.length ? await publishedCanvas(getItem(m, id)) : null;
    const redrawn = parts.length > 0 && (!old || differentDrawing(old, placed));
    if (redrawn) {
      for (const p of parts) await studio.resetItem(`${prefix}-${p}`);
      warnings.push(`새로 그린 기본 그림이라 예전 조각은 뺐어요 — ${parts.join(', ')}을(를) 이 그림으로 다시 만들어 주세요`);
    } else {
      // arms delivered before? keep their measured hands
      const arms = getItem(m, `${prefix}-arms`);
      if (arms?.status === 'accepted' && arms.meta?.hands) Object.assign(meta.anchors, arms.meta.hands);
    }
    await publish(id, crop.raw, meta, name);
    await cacheBase(prefix, placed);
    return { ok: true, output: item.output, width: crop.raw.w, height: crop.raw.h, transparent: transparentShare(placed), notes, warnings, derived, bytes: written - before };
  }

  /**
   * Import one delivered file for a chara / prop / mc item.
   * @returns {Promise<{ok: true, output, width, height, transparent?, notes: string[], warnings: string[], derived: object[]}>}
   */
  async function importOne(id, file, name, { batch = new Set() } = {}) {
    const m = await manifest();
    const item = getItem(m, id);
    const role = idRole(id);
    const warnings = [];
    const notes = [];
    const derived = [];
    const before = written;
    if (item.kind === 'prop') {
      const p = await normalizeProp(await readFile(file), { slot: item.meta.slot });
      const out = await studio.publish(id, p.buffer, { meta: { anchor: p.anchor, scale: p.scale }, from: name });
      written += out.bytes ?? 0;
      const tr = transparentShare(await rawOf(p.buffer));
      if (tr < 0.05) warnings.push('투명 영역이 거의 없음 — 흰 배경인지 확인');
      notes.push(`붙는 점 (${p.anchor.join(', ')}) · 크기 ×${p.scale}`);
      return { ok: true, output: item.output, width: p.width, height: p.height, transparent: tr, notes, warnings, derived, bytes: written - before };
    }
    if (item.kind === 'mc') return importMc(m, item, file, name, { notes, warnings, before, batch });
    // ----- character / npc / pet parts -----
    const src = await readSource(file);
    const keyed = keyBackdrop(src);
    notes.push(`원본 ${src.w}×${src.h} · 배경 rgb(${keyed.bg.r},${keyed.bg.g},${keyed.bg.b})`);
    const prefix = role.prefix;
    const part = role.part;
    if (part === 'base') return importBase(id, keyed, file, name, { src, notes, warnings, derived, before, batch });
    // everything else hangs off the family's base
    const baseItem = getItem(m, `${prefix}-base`);
    const base = await placedBase(prefix, m);
    if (!base || !baseItem?.meta?.placement) throw new Error(`기본 그림(${prefix}-base)을 먼저 가져와야 해요`);
    const family = baseItem.meta.placement;
    const anchors = baseItem.meta;
    if (part.startsWith('sheet-')) {
      const action = part.slice(6);
      const timing = SHEET_TIMING[action] ?? SHEET_TIMING.default;
      const bh = headSpan(base);
      const refHead = bh ? { cx: bh.cx / res, top: bh.top / res } : null;
      const sh = await normalizeSheet(keyed, { grid: [2, 2], targetHeight: anchors.bbox?.h, refHeadWidth: anchors.headWidth ?? (bh ? bh.width / res : null), refHead, res: SHEET_RES });
      const meta = {
        res: SHEET_RES,
        rect: rectToLogical(sh.rect, SHEET_RES),
        grid: [2, 2],
        frames: 4,
        loop: timing.loop,
        ...(timing.seq ? { seq: timing.seq, frameMs: timing.frameMs } : { fps: timing.fps }),
        ...(sh.offsets ? { heads: sh.offsets } : {}),
      };
      const hs = sh.frames.map((f) => Math.round(f.height));
      notes.push(`프레임 키 ${hs.join(' / ')} (기본 ${Math.round(anchors.bbox?.h ?? 0)}) · 머리 폭 기준 ×${sh.scale} · 발 정렬 · 칸 ${sh.cell.join('×')}`);
      const feet = sh.frames.map((f) => f.feet);
      if (Math.max(...feet) - Math.min(...feet) > 0.08) notes.push(`원본 칸마다 발 위치가 달랐어요 (${feet.map((f) => `${Math.round(f * 100)}%`).join(' / ')}) → 맞춤`);
      await publish(id, sh.sheet, meta, name);
      return { ok: true, output: item.output, width: sh.sheet.w, height: sh.sheet.h, notes, warnings, derived, bytes: written - before };
    }
    const { placed, t } = await place(keyed, family);
    notes.push(placementNote(t));
    if (part === 'body') {
      const arms = extractArms(base, placed, { cx: CANVAS.cx * res });
      if (arms.found < 2) warnings.push(`팔을 ${arms.found}개만 찾았어요 — 팔이 몸에 붙어 있으면 몸통과 구분이 안 돼요`);
      const L = (p) => (p ? [r1(p[0] / res), r1(p[1] / res)] : undefined);
      const pivots = { armL: L(arms.pivots.armL), armR: L(arms.pivots.armR) };
      const hands = { handL: L(arms.hands.handL), handR: L(arms.hands.handR) };
      const bodyCrop = cropToContent(placed);
      await publish(id, bodyCrop.raw, { res, rect: rectToLogical(bodyCrop.rect, res), pivots }, name);
      const armsId = `${prefix}-arms`;
      if (arms.found && getItem(m, armsId)) {
        const ac = cropToContent(arms.arms);
        await publish(armsId, ac.raw, { res, rect: rectToLogical(ac.rect, res), pivots, hands }, `${name} (기본 − 팔 없음)`);
        derived.push({ id: armsId, note: `팔 ${arms.found}개 · 축 L(${pivots.armL?.join(',') ?? '-'}) R(${pivots.armR?.join(',') ?? '-'}) · 손 L(${hands.handL?.join(',') ?? '-'}) R(${hands.handR?.join(',') ?? '-'})` });
        await studio.patchMeta(`${prefix}-base`, { anchors: { ...(baseItem.meta.anchors ?? {}), ...(hands.handL ? { handL: hands.handL } : {}), ...(hands.handR ? { handR: hands.handR } : {}) } });
      }
      return { ok: true, output: item.output, width: bodyCrop.raw.w, height: bodyCrop.raw.h, notes, warnings, derived, bytes: written - before };
    }
    // overlays: eyes-closed / mouth-open / expr-*
    const hb = anchors.headBox ?? { left: 200, right: 824, top: 420, bottom: 900 };
    const bb = anchors.bbox ?? { y: 420 };
    const isExpr = part.startsWith('expr-');
    const faceBox = isExpr
      ? { left: hb.left - 60, right: hb.right + 60, top: bb.y - 240, bottom: hb.bottom + (CANVAS.feetY - hb.bottom) * 0.45 }
      : { left: hb.left - 12, right: hb.right + 12, top: hb.top - 8, bottom: hb.bottom + 12 };
    const box = boxAt(faceBox, res, placed.w, placed.h);
    const o = extractOverlay(placed, base, { box });
    if (o.shift.dx || o.shift.dy) notes.push(`기본 그림에 맞춰 (${o.shift.dx}, ${o.shift.dy})px 이동`);
    const { inside, outside } = o.changed;
    if (!inside) throw new Error('기본 그림과 다른 곳이 없어요 (편집이 안 된 그림?)');
    const swap = isExpr && (outside > SWAP_OUTSIDE.px * (res / CHARA_RES) ** 2 || outside > inside * SWAP_OUTSIDE.share);
    if (!isExpr && outside > inside * 0.5) warnings.push(`얼굴 밖도 많이 바뀌었어요 (${outside}px) — 겹침 그림에는 얼굴만 써요`);
    const img = swap ? o.edited : o.overlay;
    const crop = cropToContent(img);
    await publish(id, crop.raw, { res, rect: rectToLogical(crop.rect, res), overlay: !swap }, name);
    notes.push(`${swap ? '통째 교체 (얼굴 밖 변화가 큼)' : '겹침 그림'} · 바뀐 픽셀 얼굴 ${inside} / 밖 ${outside}`);
    return { ok: true, output: item.output, width: crop.raw.w, height: crop.raw.h, notes, warnings, derived, bytes: written - before };
  }

  /** Key a delivered sheet and cut it into its cells. */
  async function readSheet(file, grid, maxSide, notes, warnings) {
    const src = await limitSide(await readSource(file, { mark: true }), maxSide);
    const keyed = keyBackdrop(src);
    notes.push(`원본 ${src.w}×${src.h} · 배경 rgb(${keyed.bg.r},${keyed.bg.g},${keyed.bg.b})`);
    const sheet = { ...sliceGrid(keyed, grid), bg: keyed.bg };
    const empty = sheet.cells.flatMap((c, i) => (c ? [] : [i + 1]));
    if (empty.length) throw new Error(`${grid[0]}×${grid[1]}칸 중 ${empty.join(', ')}번 칸이 비어 있어요`);
    if (sheet.joined.length) warnings.push(`${sheet.joined.map((i) => i + 1).join(', ')}번 칸 그림이 옆 칸과 붙은 것 같아요 — 확인해 주세요`);
    return sheet;
  }

  /** `ch-<c>-faces`: nine expressions of one figure → overlays of its base. */
  async function importFaces(prefix, file, name) {
    const m = await manifest();
    const notes = [];
    const warnings = [];
    const derived = [];
    const before = written;
    const baseItem = getItem(m, `${prefix}-base`);
    const base = await placedBase(prefix, m);
    if (!base || !baseItem?.meta?.headBox) throw new Error(`기본 그림(${prefix}-base)을 먼저 가져와야 해요`);
    const sheet = await readSheet(file, [3, 3], 4096, notes, warnings);
    // one scale for the whole sheet: cell 1 is the base figure again (sheets come back squeezed by a few percent at times)
    const ref = figureStats(mainShape(base));
    let cells = sheet.cells.map((c) => c.raw);
    const c0 = figureStats(mainShape(cells[0]));
    const squeeze = ref.width / ref.height / (c0.width / c0.height);
    if (Math.abs(squeeze - 1) > 0.003 && Math.abs(squeeze - 1) < 0.06) {
      cells = await Promise.all(cells.map((c) => resizeRaw(c, Math.round(c.w * squeeze), c.h)));
      if (Math.abs(squeeze - 1) > 0.012) notes.push(`표정 장의 가로 비율을 기본 그림에 맞춤 (×${squeeze.toFixed(3)})`);
    }
    const mains = cells.map((c) => figureStats(mainShape(c)));
    const k = ref.height / mains[0].height / res;
    let put = async (i) => cleanRim(await placeOnCanvas(cells[i], { k, ax: mains[i].cx - (ref.cx / res - CANVAS.cx) / k, ay: mains[i].feetY - (ref.feetY / res - CANVAS.feetY) / k }, { res }));
    let first = await put(0);
    const d0 = registerEdit(first, base, { maxShift: 6 });
    first = shiftRaw(first, d0.dx, d0.dy);
    const { headBox: hb, bbox: bb } = baseItem.meta;
    let headOnly = null;
    if (differentDrawing(base, first, 0.09)) {
      // the same head on a differently built body (Pochette's armour): lay the heads over each other and take only the face
      const head = alignHead(cells[0], base, boxAt(hb, res, base.w, base.h));
      if (head.error < HEAD_MATCH) {
        headOnly = headInside(base, boxAt(hb, res, base.w, base.h), (baseItem.meta.lineWidth ?? 16) * res);
        // every cell on its own: a redrawn head is a little bigger or smaller from cell to cell
        const zone = headZone(base, boxAt(hb, res, base.w, base.h));
        const headAt = async (i) => {
          const t = i ? alignHead(cells[i], base, boxAt(hb, res, base.w, base.h), { from: { ...head, tx: head.tx + (mains[0].cx - mains[i].cx) * head.sx, ty: head.ty + (mains[0].feetY - mains[i].feetY) * head.sy } }) : head;
          const w = Math.round(cells[i].w * t.sx);
          const h = Math.round(cells[i].h * t.sy);
          return cleanRim(blit(await resizeRaw(cells[i], w, h), base.w, base.h, Math.round(t.tx), Math.round(t.ty)));
        };
        first = await headAt(0);
        put = async (i) => {
          const raw = await headAt(i);
          for (let p = 0; p < zone.length; p++) if (!zone[p]) first.data.copy(raw.data, p * 4, p * 4, p * 4 + 4); // the other body stays out
          return raw;
        };
        notes.push(`몸 비율이 기본 그림과 달라서 머리를 맞춰 겹침 (머리 ×${head.sx.toFixed(2)}, 차이 ${head.error.toFixed(1)})`);
      } else warnings.push('1번 칸의 몸이 기본 그림과 달라요 — 표정이 바뀔 때 어긋나 보일 수 있어요');
    }
    const box = boxAt({ left: hb.left - 110, right: hb.right + 110, top: bb.y - 240, bottom: headOnly ? hb.bottom : hb.bottom + (CANVAS.feetY - hb.bottom) * 0.45 }, res, base.w, base.h);
    for (let i = 1; i < FACE_CELLS.length; i++) {
      const [cell, label] = FACE_CELLS[i];
      const blink = cell === 'eyes-closed' || cell === 'mouth-open';
      const id = `${prefix}-${blink ? cell : `expr-${cell}`}`;
      const opts = { box, thr: 18, strong: 34, rim: Math.round(((baseItem.meta.lineWidth ?? 16) + 8) * res), grow: 5, strokes: Math.round((headOnly ? 1500 : 9000) * (res / CHARA_RES) ** 2), minArea: 10, maxShift: 6 };
      const o = headOnly && !blink ? headOverlay(await put(i), first, headOnly, opts) : extractOverlay(await put(i), first, opts);
      const { inside, outside, erased } = o.changed;
      if (!inside) {
        warnings.push(`${i + 1}번 칸(${label})이 기본 얼굴과 똑같아요 — 건너뜀`);
        continue;
      }
      const moved = !headOnly && (outside > Math.max(SWAP_OUTSIDE.px * (res / CHARA_RES) ** 2, inside * SWAP_OUTSIDE.share) || erased > 700 * (res / CHARA_RES) ** 2);
      if (moved && blink) {
        warnings.push(`${i + 1}번 칸(${label})은 몸도 움직여서 깜빡임·말하기에 쓸 수 없어요 — 건너뜀`);
        continue;
      }
      const crop = cropToContent(moved ? o.edited : o.overlay);
      await publish(id, crop.raw, { res, rect: rectToLogical(crop.rect, res), overlay: !moved }, `${name} (${i + 1}번 칸)`);
      derived.push({ id, note: `${label} · ${moved ? '통째 교체' : '겹침 그림'} ${crop.raw.w}×${crop.raw.h} · 바뀐 픽셀 ${inside} / 밖 ${outside} / 사라짐 ${erased}` });
    }
    return { ok: true, output: `${prefix} 표정 ${derived.length}개`, width: sheet.cells.length, height: 1, notes, warnings, derived, bytes: written - before };
  }

  /** `friends-<n>` / `pets-<n>`: several figures → one `npc-` / `pet-` … `-base` per cell, each placed by its own drawing. */
  async function importFriends(sheetName, file, name, batch) {
    const def = FRIEND_SHEETS.find((s) => s.name === sheetName);
    if (!def) throw new Error(`${sheetName}: 요청서에 없는 장이에요 (docs/asset-requests/friends-redo.md)`);
    const m = await manifest();
    const notes = [];
    const warnings = [];
    const derived = [];
    const before = written;
    const sheet = await readSheet(file, def.grid, 4096, notes, warnings);
    const fixes = overrides[createHash('sha256').update(await readFile(file)).digest('hex').slice(0, 16)]?.cells ?? {};
    for (const [i, c] of def.cells.entries()) {
      const id = `${def.owner}-${c.id.replace(/_/g, '-')}-base`;
      if (!getItem(m, id)) throw new Error(`${id}: 매니페스트에 없는 그림이에요`);
      const raw = sheet.cells[i].raw;
      const own = { notes: [], warnings: [], derived: [] };
      const fix = fixes[id] ?? {};
      const family = fix.placement ?? (def.owner === 'pet' ? petFamily(raw) : ownFamily(raw));
      const r = await importBase(id, raw, file, `${name} (${i + 1}번 칸)`, { src: raw, ...own, before: written, batch, family, fix });
      derived.push({ id, note: `${r.width}×${r.height} · ${own.notes.filter((n) => /키 =|직접/.test(n)).join(' · ')}` });
      warnings.push(...own.warnings.map((w) => `${i + 1}번 칸(${c.id}): ${w}`));
    }
    return { ok: true, output: `${def.title} ${derived.length}마리`, width: sheet.cells[0].raw.w, height: sheet.cells[0].raw.h, notes, warnings, derived, bytes: written - before };
  }

  /** `board-<n>` / `yokai-<n>`: tile symbols, houses and 토벌 opponents → one square transparent picture per cell, centred. */
  async function importBoard(sheetName, file, name) {
    const icons = ICON_SHEETS.find((s) => s.name === sheetName); // its cells are manifest ids already
    const one = YOKAI_SHEET.cells.find((c) => yokaiFile(c) === sheetName); // yokai-<slug>.png: a picture of its own
    const def = icons ?? (one ? { title: one.label, grid: [1, 1], cells: [one] } : BOARD_SHEETS.find((s) => s.name === sheetName));
    if (!def) throw new Error(`${sheetName}: 요청서에 없는 장이에요 (docs/asset-requests/board-redo.md, last-pictures.md)`);
    const m = await manifest();
    const notes = [];
    const warnings = [];
    const derived = [];
    const before = written;
    const sheet = await readSheet(file, def.grid, 4096, notes, warnings);
    for (const [i, c] of def.cells.entries()) {
      const id = icons ? c.id : boardItemId(c.id);
      const item = getItem(m, id);
      if (!item) throw new Error(`${id}: 매니페스트에 없는 그림이에요 (node scripts/gen-world-manifest.js)`);
      const { w: size } = item.size;
      const raw = cropToContent(unmixBackdrop(cleanRim(sheet.cells[i].raw), sheet.bg)).raw;
      const k = Math.min(1, (size * 0.96) / Math.max(raw.w, raw.h));
      const small = k < 1 ? await resizeRaw(raw, Math.max(1, Math.round(raw.w * k)), Math.max(1, Math.round(raw.h * k))) : raw;
      const out = await studio.publish(id, await rawToPng(blit(small, size, size, Math.round((size - small.w) / 2), Math.round((size - small.h) / 2))), { from: `${name} (${i + 1}번 칸)` });
      written += out.bytes ?? 0;
      derived.push({ id, note: `${c.label} ${small.w}×${small.h}` });
    }
    return { ok: true, output: `${def.title} — ${derived.length}개`, width: def.grid[0], height: def.grid[1], notes, warnings, derived, bytes: written - before };
  }

  /** `scenes-<n>`: backgrounds between straight magenta bars → one `bg-…` item per panel. */
  async function importScenes(sheetName, file, name) {
    const def = SCENE_SHEETS.find((s) => s.name === sheetName);
    if (!def) throw new Error(`${sheetName}: 요청서에 없는 장이에요 (docs/asset-requests/last-pictures.md)`);
    const m = await manifest();
    const warnings = [];
    const derived = [];
    const before = written;
    const src = await readSource(file, { mark: true });
    const panels = slicePanels(src, def.grid);
    for (const [i, c] of def.cells.entries()) {
      const item = getItem(m, c.id);
      if (!item) throw new Error(`${c.id}: 매니페스트에 없는 배경이에요 (node scripts/gen-world-manifest.js)`);
      const b = panels[i];
      const w = Math.min(item.size.w, Math.max(1280, b.w)); // a panel is ≈ 900–1300 px wide: never blown up to the full 1920
      const h = Math.round((w * item.size.h) / item.size.w);
      if (b.w < 800) warnings.push(`${c.label}: 원본 칸이 ${b.w}×${b.h}로 작아서 흐릴 수 있어요 (4K로 뽑아 주세요)`);
      const png = await sharp(src.data, { raw: { width: src.w, height: src.h, channels: 4 } }).extract({ left: b.x, top: b.y, width: b.w, height: b.h }).resize(w, h, { fit: 'cover', kernel: 'lanczos3' }).removeAlpha().png().toBuffer();
      const out = await studio.publish(c.id, png, { from: `${name} (${i + 1}번 칸)` });
      written += out.bytes ?? 0;
      derived.push({ id: c.id, note: `${c.label} ${b.w}×${b.h} → ${w}×${h}` });
    }
    return { ok: true, output: `${def.title} — ${derived.length}개`, width: def.grid[0], height: def.grid[1], notes: [`원본 ${src.w}×${src.h}`], warnings, derived, bytes: written - before };
  }

  /** `props-<n>`: 8 or 9 props → one prop item per cell. */
  async function importProps(n, file, name) {
    const def = PROP_SHEETS.find((s) => s.n === n);
    if (!def) throw new Error(`소품 ${n}번 장은 요청서에 없어요 (1~${PROP_SHEETS.length})`);
    const m = await manifest();
    const notes = [];
    const warnings = [];
    const derived = [];
    const before = written;
    const sheet = await readSheet(file, def.grid, 3072, notes, warnings);
    const fix = overrides[createHash('sha256').update(await readFile(file)).digest('hex').slice(0, 16)];
    for (const [i, cell] of def.cells.entries()) {
      const id = propAssetId(cell.id);
      const item = getItem(m, id);
      if (!item) throw new Error(`${id}: 매니페스트에 없는 소품이에요`);
      const own = fix?.props?.[cell.id] ?? {};
      const p = await normalizePropRaw(cleanRim(sheet.cells[i].raw), { slot: item.meta.slot, cuts: own.cuts });
      const out = await studio.publish(id, p.buffer, { meta: { anchor: p.anchor, scale: p.scale, wear: own.wear ?? null }, from: `${name} (${i + 1}번 칸)` });
      written += out.bytes ?? 0;
      derived.push({ id, note: `${item.label} ${p.width}×${p.height}` });
    }
    return { ok: true, output: `소품 ${derived.length}개`, width: def.grid[0], height: def.grid[1], notes, warnings, derived, bytes: written - before };
  }

  /** One MC dog drawn like the roster characters: `mc-<dog>-base` | `-faces` | `-poses` (gen-mc-guide.js). */
  async function importMcSheet({ dog, sheet: kind }, file, name) {
    const m = await manifest();
    const notes = [];
    const warnings = [];
    const derived = [];
    const before = written;
    const W = Math.round(MC_FIGURE.size * mcRes);
    const feet = Math.round(MC_FIGURE.feet * mcRes);
    const top = Math.round(MC_FIGURE.top * mcRes);
    const tall = feet - top;
    const u = (px) => Math.max(1, Math.round(px * mcRes));
    const put = async (id, raw, meta, from) => {
      if (!getItem(m, id)) throw new Error(`${id}: 매니페스트에 없는 그림이에요`);
      const out = await studio.publish(id, await rawToPng(raw), { ...(meta ? { meta } : {}), from });
      written += out.bytes ?? 0;
    };
    const place = async (raw, k, st, cx) => cleanRim(blit(await resizeRaw(raw, Math.round(raw.w * k), Math.round(raw.h * k)), W, W, Math.round(cx - st.cx * k), Math.round(feet - st.feetY * k)));
    const done = (output) => ({ ok: true, output, width: W, height: W, notes, warnings, derived, bytes: written - before });
    if (kind === 'base') {
      const src = await readSource(file, { mark: true });
      const keyed = keyBackdrop(src);
      const st = figureStats(mainShape(keyed));
      const k = tall / st.height;
      const mid = (st.bbox.left + st.bbox.right) / 2; // ears and tail stay inside: centred by the whole drawing
      await put(`mc-${dog}-neutral`, await place(keyed, k, st, W / 2 + (st.cx - mid) * k), null, name);
      notes.push(`원본 ${src.w}×${src.h} · 크기 ×${k.toFixed(3)}`);
      for (const part of ['eyes-closed', 'mouth-open']) if (getItem(m, `mc-${dog}-${part}`)?.status === 'accepted') await studio.resetItem(`mc-${dog}-${part}`);
      return done(`mc-${dog}-neutral`);
    }
    const baseItem = getItem(m, `mc-${dog}-neutral`);
    if (baseItem?.status !== 'accepted') throw new Error(`기본 그림(mc-${dog}-base)을 먼저 가져와야 해요`);
    const base = await rawOf(await readFile(path.join(outputDir, baseItem.accepted.file)));
    const ref = figureStats(mainShape(base));
    const cellsDef = kind === 'faces' ? MC_FACE_CELLS : MC_POSE_CELLS;
    const sheet = await readSheet(file, kind === 'faces' ? [3, 3] : [3, 1], 4096, notes, warnings);
    let cells = sheet.cells.map((c) => c.raw);
    let mains = cells.map((c) => figureStats(mainShape(c)));
    // sheets come back a few percent wider or narrower than the base picture (the ears are the widest part in every cell)
    const ratios = mains.map((s) => s.width / s.height).sort((a, b) => a - b);
    const squeeze = ref.width / ref.height / ratios[ratios.length >> 1];
    if (Math.abs(squeeze - 1) > 0.003 && Math.abs(squeeze - 1) < 0.1) {
      cells = await Promise.all(cells.map((c) => resizeRaw(c, Math.round(c.w * squeeze), c.h)));
      mains = cells.map((c) => figureStats(mainShape(c)));
      if (Math.abs(squeeze - 1) > 0.012) notes.push(`가로 비율을 기본 그림에 맞춤 (×${squeeze.toFixed(3)})`);
    }
    const heights = mains.map((s) => s.height).sort((a, b) => a - b);
    const k = ref.height / (kind === 'faces' ? mains[0].height : heights[heights.length >> 1]);
    if (kind === 'poses') {
      for (const [i, [pose, label]] of cellsDef.entries()) {
        await put(`mc-${dog}-pose-${pose}`, await place(cells[i], k, mains[i], ref.cx), null, `${name} (${i + 1}번 칸)`);
        derived.push({ id: `mc-${dog}-pose-${pose}`, note: label });
      }
      return done(`mc-${dog} 동작 ${derived.length}개`);
    }
    const first = await place(cells[0], k, mains[0], ref.cx);
    const d0 = registerEdit(first, base, { maxShift: u(8) });
    const at0 = shiftRaw(first, d0.dx, d0.dy);
    if (differentDrawing(base, at0, 0.12)) warnings.push('1번 칸이 기본 그림과 달라 보여요 — 얼굴이 어긋나지 않는지 확인해 주세요');
    const box = { left: 0, right: W - 1, top: 0, bottom: Math.round(top + tall * 0.66) };
    const overlayOf = async (i) => {
      const raw = shiftRaw(await place(cells[i], k, mains[i], ref.cx), d0.dx, d0.dy);
      return extractOverlay(raw, at0, { box, thr: 20, strong: 40, rim: u(14), grow: u(5), strokes: Math.round(9000 * mcRes ** 2), minArea: u(16), maxShift: u(6) });
    };
    const mouth = await overlayOf(MC_FACE_CELLS.findIndex(([id]) => id === 'mouth-open'));
    const mouthBox = biggestPart(mouth.overlay);
    for (const [i, [cell, label]] of cellsDef.entries()) {
      if (!i) continue;
      const o = cell === 'mouth-open' ? mouth : await overlayOf(i);
      if (!o.changed.inside) {
        warnings.push(`${i + 1}번 칸(${label})이 기본 얼굴과 똑같아요 — 건너뜀`);
        continue;
      }
      if (cell === 'eyes-closed' || cell === 'mouth-open') {
        // a blink may only touch the eyes, talking only the mouth: the rest of the redrawn face stays out
        // (specks where the sheet only redrew a line are far smaller than an eye)
        const inMouth = (c) => (c.minX + c.maxX) / 2 > mouthBox.minX && (c.minX + c.maxX) / 2 < mouthBox.maxX && (c.minY + c.maxY) / 2 > mouthBox.minY;
        const min = biggestPart(o.overlay).area / 20;
        const keep = cell === 'mouth-open' ? (c) => overlaps(c, mouthBox) : (c, labels) => !inMouth(c) && c.area > min && darkShare(at0, labels, c) > 0.4;
        const crop = cropToContent(keepParts(o.overlay, keep));
        if (!crop.rect) {
          warnings.push(`${i + 1}번 칸(${label})에서 바뀐 곳을 못 찾았어요 — 건너뜀`);
          continue;
        }
        await put(`mc-${dog}-${cell}`, crop.raw, { rect: crop.rect, size: [W, W] }, `${name} (${i + 1}번 칸)`);
        derived.push({ id: `mc-${dog}-${cell}`, note: `${label} · 겹침 그림 ${crop.raw.w}×${crop.raw.h}` });
      } else {
        await put(`mc-${dog}-${cell}`, shiftRaw(await place(cells[i], k, mains[i], ref.cx), d0.dx, d0.dy), null, `${name} (${i + 1}번 칸)`);
        derived.push({ id: `mc-${dog}-${cell}`, note: `${label} · 바뀐 픽셀 ${o.changed.inside}` });
      }
    }
    return done(`mc-${dog} 표정 ${derived.length}개`);
  }

  /** Import one delivered sheet (`sheetRole`). */
  async function importSheet(id, file, name, batch = new Set()) {
    const role = sheetRole(id);
    if (role.group === 'friends') return importFriends(role.name, file, name, batch);
    if (role.group === 'board') return importBoard(role.name, file, name);
    if (role.group === 'scenes') return importScenes(role.name, file, name);
    if (role.group === 'mc') return importMcSheet(role, file, name);
    return role.group === 'faces' ? importFaces(role.prefix, file, name) : importProps(role.n, file, name);
  }

  /** MC art: keyed, fit into the item's size (old PNG paths); eyes-closed / mouth-open → overlays of mc-<dog>-neutral. */
  async function importMc(m, item, file, name, { notes, warnings, before, batch }) {
    const src = await readSource(file);
    const keyed = keyBackdrop(src);
    notes.push(`원본 ${src.w}×${src.h} · 배경 rgb(${keyed.bg.r},${keyed.bg.g},${keyed.bg.b})`);
    const W = item.size?.w ?? 1024;
    const H = item.size?.h ?? 1024;
    const s = Math.min(W / keyed.w, H / keyed.h);
    const fitted = blit(await resizeRaw(keyed, Math.round(keyed.w * s), Math.round(keyed.h * s)), W, H, Math.round((W - keyed.w * s) / 2), Math.round((H - keyed.h * s) / 2));
    if (Math.abs(keyed.w / keyed.h - W / H) > 0.05) notes.push(`비율이 달라 ${W}×${H} 안에 맞춤 (여백 투명)`);
    const part = item.meta?.part;
    if (!part) {
      const out = await studio.publish(item.id, await rawToPng(fitted), { from: name });
      written += out.bytes ?? 0;
      if (item.meta?.expression === 'neutral') {
        const stale = ['eyes-closed', 'mouth-open'].filter((p) => getItem(m, `mc-${item.meta.mc}-${p}`)?.status === 'accepted' && !batch.has(`mc-${item.meta.mc}-${p}`));
        if (stale.length && item.status === 'accepted') warnings.push(`기본 그림이 바뀌었어요 — ${stale.join(', ')}도 다시 가져오세요`);
      }
      return { ok: true, output: item.output, width: W, height: H, transparent: transparentShare(fitted), notes, warnings, derived: [], bytes: written - before };
    }
    const baseItem = getItem(m, item.meta.base);
    if (baseItem?.status !== 'accepted') throw new Error(`기본 그림(${item.meta.base})을 먼저 가져와야 해요`);
    const base = await rawOf(await readFile(path.join(outputDir, baseItem.accepted.file)));
    if (base.w !== W || base.h !== H) throw new Error(`기본 그림 크기가 달라요 (${base.w}×${base.h})`);
    const st = figureStats(base);
    const box = { left: st.bbox.left, right: st.bbox.right, top: Math.max(0, st.bbox.top - 10), bottom: Math.round(st.bbox.top + st.bbox.height * 0.8) };
    const o = extractOverlay(fitted, base, { box });
    if (!o.changed.inside) throw new Error('기본 그림과 다른 곳이 없어요 (편집이 안 된 그림?)');
    if (o.shift.dx || o.shift.dy) notes.push(`기본 그림에 맞춰 (${o.shift.dx}, ${o.shift.dy})px 이동`);
    const crop = cropToContent(o.overlay);
    const out = await studio.publish(item.id, await rawToPng(crop.raw), { meta: { rect: crop.rect, size: [W, H] }, from: name });
    written += out.bytes ?? 0;
    notes.push(`겹침 그림 · 바뀐 픽셀 ${o.changed.inside} (밖 ${o.changed.outside})`);
    return { ok: true, output: item.output, width: crop.raw.w, height: crop.raw.h, notes, warnings, derived: [], bytes: written - before };
  }

  return { importOne, importSheet, bytesWritten: () => written, label: (id) => PART_LABELS[idRole(id)?.part] ?? '' };
}

/** Size of a file in bytes (0 when missing). */
export const fileSize = (p) => stat(p).then((s) => s.size, () => 0);
export { kb };
