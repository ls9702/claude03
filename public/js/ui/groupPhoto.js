// Stage 9 — 엔딩 단체 사진 📸. Pose picker (브이 / 만세 / 하트 / 점프) → every character's figure (Chiikawa conversion:
// the chara.js rig with the pose baked in, or accepted `ch-<id>-base` raster art) drawn into ONE canvas: an instant-photo frame
// around the studio stage, 호야 and 봄이 in the two corners, names on player-coloured plates, the logo and "방 코드 · 날짜" on the
// frame → PNG download (`canvas.toBlob` + `<a download>`) or the Web Share API. A 3 · 2 · 1 countdown and a flash on the first
// shot. Works without WebGL; in 3D mode a 「🧊 3D 시상대」 style captures the podium scene instead.
import { esc, stripBidi } from '../format.js';
import { charaImage } from './chara.js';
import { mcArt } from './mc.js';
import { sfx } from './menuKit.js';
import { FONT_DISPLAY, FONT_UI, fontsReady } from '../shared/theme.js';
import { audio } from '../audio.js';
import { prefersReducedMotion } from './rig.js';
import { MEDALS, PHOTO_H, PHOTO_POSES, PHOTO_RISER, PHOTO_W, photoFileName, photoLayout, photoPlate, photoPose, photoTitle, poseOffset } from '../shared/result.js';

const FONT_STACK = FONT_UI;
const LOGO_URL = '/assets/ui/logo.svg';
/** White instant-photo frame (px of the 1600×1000 photo): the picture inside, the logo + title on the bottom edge. */
const FRAME = { side: 26, top: 26, bottom: 124 };
function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

/** Figure height (canvas units of the shared full view) relative to the photo slot height: roster figures are small. */
const FIGURE_SCALE = 1.0;

function loadImage(src) {
  return new Promise((resolve) => {
    const im = new Image();
    im.decoding = 'async';
    im.onload = () => resolve(im);
    im.onerror = () => resolve(null);
    if (!src) return resolve(null);
    im.src = src;
  });
}

/** Photo pose → rig key pose baked into the figure (the jump lift comes from the photo layout). */
const RIG_POSE = { wave: 'wave', cheer: 'cheer', jump: 'cheer' };

/** Full-body figure for a character ({img, kind, feet}): raster base art, else the SVG rig as an image. */
async function figureFor(char, pose, h) {
  const fig = await charaImage(char, { expression: pose.expression ?? 'joy', pose: RIG_POSE[pose.pose] ?? null, height: Math.round(h * FIGURE_SCALE) }).catch(() => null);
  return fig ?? null;
}

function drawStage(g, W, H, bg) {
  if (bg) {
    const s = Math.max(W / bg.width, H / bg.height);
    g.drawImage(bg, (W - bg.width * s) / 2, (H - bg.height * s) / 2, bg.width * s, bg.height * s);
    g.fillStyle = 'rgba(40,20,70,0.18)';
    g.fillRect(0, 0, W, H);
    return;
  }
  const sky = g.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#3b2d6e');
  sky.addColorStop(0.62, '#6d4fc2');
  sky.addColorStop(1, '#ffb36b');
  g.fillStyle = sky;
  g.fillRect(0, 0, W, H);
  // spotlights
  g.globalAlpha = 0.16;
  g.fillStyle = '#fff6c8';
  for (const [x, d] of [[W * 0.18, 1], [W * 0.5, 0], [W * 0.82, -1]]) {
    g.beginPath();
    g.moveTo(x - 30, 0);
    g.lineTo(x + 30, 0);
    g.lineTo(x + 260 - d * 160, H);
    g.lineTo(x - 260 - d * 160, H);
    g.closePath();
    g.fill();
  }
  g.globalAlpha = 1;
  // stage floor
  g.fillStyle = '#ffcf99';
  g.beginPath();
  g.ellipse(W / 2, H * 0.97, W * 0.62, H * 0.2, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = 'rgba(255,255,255,0.35)';
  g.beginPath();
  g.ellipse(W / 2, H * 0.93, W * 0.4, H * 0.08, 0, 0, Math.PI * 2);
  g.fill();
  // stars
  g.fillStyle = '#ffd23f';
  g.font = `${Math.round(H * 0.04)}px ${FONT_STACK}`;
  for (const [x, y] of [[0.07, 0.3], [0.93, 0.26], [0.12, 0.55], [0.9, 0.58]]) g.fillText('★', W * x, H * y);
}

/** The frame: white card, logo at the left of the bottom edge, title at the right. */
function drawFrame(g, W, H, title, logo) {
  g.save();
  g.fillStyle = '#ffffff';
  g.beginPath();
  g.rect(0, 0, W, H);
  g.rect(FRAME.side, H - FRAME.bottom, W - FRAME.side * 2, -(H - FRAME.bottom - FRAME.top)); // hole (opposite winding)
  g.fill('evenodd');
  const y = H - FRAME.bottom / 2 + 2;
  if (logo) {
    const h = FRAME.bottom * 0.96; // (inside the white strip: 호야 stands right above it)
    g.drawImage(logo, FRAME.side + 2, H - h - FRAME.bottom * 0.02, (h * logo.width) / Math.max(1, logo.height), h);
  }
  g.fillStyle = '#2a2226';
  g.textAlign = 'right';
  g.textBaseline = 'middle';
  g.font = `400 46px ${FONT_DISPLAY}`;
  g.fillText(title.replace(/^인생게임\s*·\s*/, ''), W - FRAME.side - 14, y, W * 0.6);
  g.restore();
}

/** Name plate: medal + name (one or two lines) inside `max`; `up` = `y` is the middle of the LOWEST line (labels over the heads). */
function drawLabel(g, medal, name, x, y, { color = '#5236ff', first = false, fontPx = 30, max = 260, up = false } = {}) {
  const mw = medal.endsWith('위') ? 1.95 : 1.35; // width of the medal / 「4위」 in font px
  const p = photoPlate(name, { max, fontPx, medal: mw, measure: (t, px) => ((g.font = `400 ${px}px ${FONT_DISPLAY}`), g.measureText(t).width) });
  const h = p.h;
  const cy = up ? y - (h - p.px * 1.6) / 2 : y;
  g.fillStyle = first ? '#fff100' : color;
  roundRect(g, x - p.w / 2, cy - h / 2, p.w, h, Math.min(h / 2, p.px * 0.95));
  g.fill();
  g.lineWidth = 4;
  g.strokeStyle = first ? color : '#ffffff';
  g.stroke();
  g.fillStyle = first ? '#2a2226' : '#ffffff';
  g.textBaseline = 'middle';
  g.font = `400 ${p.px * (p.lines.length > 1 ? 1.2 : 1)}px ${FONT_DISPLAY}`;
  g.textAlign = 'center';
  const left = x - p.w / 2 + p.px * 0.5;
  g.fillText(medal, left + p.px * mw * 0.46, cy + 1, p.px * mw * 0.92);
  g.font = `400 ${p.px}px ${FONT_DISPLAY}`;
  const mid = (left + p.px * mw + x + p.w / 2 - p.px * 0.6) / 2;
  p.lines.forEach((l, i) => g.fillText(l, mid, cy + 1 + (i - (p.lines.length - 1) / 2) * p.px * 1.08));
}

/** Paper confetti over the picture (fixed pattern: the same photo every time). */
function drawConfetti(g, W, H) {
  const colors = ['#ffd21f', '#ff9415', '#f0322b', '#e5208a', '#8b2fd0', '#1f74e8', '#1fb5ee', '#23b35c'];
  let s = 41;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 70; i++) {
    const y = rnd() ** 1.7 * H * 0.72;
    g.save();
    g.translate(rnd() * W, y);
    g.rotate(rnd() * 6.3);
    g.fillStyle = colors[i % colors.length];
    g.fillRect(-7, -10, 14, 8 + rnd() * 12);
    g.restore();
  }
}

/**
 * Render the group photo.
 * @param {{entries: {char, rank, color?}[], poseId?: string, title: string, bgUrl?: string|null, width?: number, height?: number,
 *          snapshot?: HTMLCanvasElement|null}} opts  `snapshot` = the 3D podium capture (3D style)
 * @returns {Promise<HTMLCanvasElement>}
 */
export async function renderGroupPhoto({ entries = [], poseId = 'v', title = '', bgUrl = null, width = PHOTO_W, height = PHOTO_H, snapshot = null } = {}) {
  const cv = document.createElement('canvas');
  cv.width = width;
  cv.height = height;
  const g = cv.getContext('2d');
  await fontsReady({ text: `${title}${entries.map((e) => e.char?.name ?? '').join('')}🥇🥈🥉🙌💕✨✌️ 0123456789위`, timeoutMs: 2500 });
  const logo = await loadImage(LOGO_URL);
  const iw = width - FRAME.side * 2;
  const ih = height - FRAME.top - FRAME.bottom;
  g.save();
  g.beginPath();
  g.rect(FRAME.side, FRAME.top, iw, ih);
  g.clip();
  g.translate(FRAME.side, FRAME.top);
  if (snapshot) {
    const s = Math.max(iw / snapshot.width, ih / snapshot.height);
    g.drawImage(snapshot, (iw - snapshot.width * s) / 2, (ih - snapshot.height * s) / 2, snapshot.width * s, snapshot.height * s);
    g.restore();
    drawFrame(g, width, height, title, logo);
    cv.dataset.kind = '3d';
    return cv;
  }
  const [bg, hoya, bomi] = await Promise.all([bgUrl ? loadImage(bgUrl) : null, loadImage(mcArt('hoya', { pose: 'clap' })?.url), loadImage(mcArt('bomi', { pose: 'wave' })?.url)]);
  drawStage(g, iw, ih, bg);
  drawConfetti(g, iw, ih);
  const pose = photoPose(poseId);
  const list = entries.slice(0, 8);
  const dogs = hoya || bomi ? Math.round(ih * 0.44) : 0; // the MCs keep the two corners
  const inset = Math.round(dogs * 0.84); // … and nobody stands behind them
  const slots = photoLayout(list.length, { width: iw - inset * 2, height: ih }).map((s) => ({ ...s, x: s.x + inset }));
  const figs = await Promise.all(list.map((e, i) => figureFor(e.char, pose, slots[i].h)));
  const order = list.map((e, i) => i).sort((a, b) => slots[a].z - slots[b].z);
  const kinds = new Set();
  const backRow = slots.filter((s) => s.row === 'back');
  if (backRow.length) drawRiser(g, iw, backRow, ih);
  for (const i of order) {
    const s = slots[i];
    const f = figs[i];
    const off = poseOffset(pose.id, i);
    const lift = off.lift * s.h;
    // contact shadow (smaller while jumping)
    g.fillStyle = 'rgba(40,20,60,0.28)';
    g.beginPath();
    g.ellipse(s.x, s.y, s.w * (lift ? 0.3 : 0.4), s.h * 0.025, 0, 0, Math.PI * 2);
    g.fill();
    if (!f) continue;
    kinds.add(f.kind);
    g.save();
    g.translate(s.x, s.y - lift);
    g.rotate(off.tilt);
    {
      const hh = s.h * FIGURE_SCALE;
      const k = hh / f.img.height;
      const w = f.img.width * k;
      g.drawImage(f.img, -w / 2, -hh * (f.feet ?? 0.94), w, hh);
    }
    // pose glyph by the raised hand / over the head
    g.font = `${Math.round(s.h * 0.13)}px ${FONT_STACK}`;
    g.fillStyle = '#2a2226'; // (colour emoji take the fill's alpha)
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    if (pose.id === 'banzai') {
      g.fillText('🙌', 0, -s.h * 1.0);
    } else if (pose.id === 'heart') {
      g.fillText('💕', s.w * 0.36, -s.h * 0.86);
    } else if (pose.id === 'jump') {
      g.fillText('✨', -s.w * 0.4, -s.h * 0.35);
    } else {
      g.fillText('✌️', -s.w * 0.46, -s.h * 0.36); // (the free paw: what they hold is on the other side)
    }
    g.restore();
  }
  // the hosts, in front, cropped by the photo's edge a little
  if (hoya) g.drawImage(hoya, -dogs * 0.1, ih - dogs * 0.97, dogs, dogs);
  if (bomi) g.drawImage(bomi, iw - dogs * 0.9, ih - dogs * 0.97, dogs, dogs);
  // names + places (front labels under the feet, back labels above the heads)
  list.forEach((e, i) => {
    const s = slots[i];
    const rank = Number(e.rank) || i + 1;
    const back = s.row === 'back';
    drawLabel(g, MEDALS[rank - 1] ?? `${rank}위`, stripBidi(e.char?.name ?? ''), s.x, s.labelY, { color: e.color, first: rank === 1, fontPx: back ? 25 : 30, max: Math.min(s.labelW, back ? 230 : 300), up: back });
  });
  g.restore();
  drawFrame(g, width, height, title, logo);
  cv.dataset.kind = [...kinds].join(',');
  return cv;
}

/** The step the back row stands on: a plain box in the studio's colours. */
function drawRiser(g, iw, row, ih) {
  const pad = row[0].w * 0.62;
  const x0 = Math.max(0, Math.min(...row.map((s) => s.x)) - pad);
  const x1 = Math.min(iw, Math.max(...row.map((s) => s.x)) + pad);
  const y = row[0].y;
  const h = ih * PHOTO_RISER;
  const lip = ih * 0.05;
  g.save();
  const face = g.createLinearGradient(0, y, 0, y + h);
  face.addColorStop(0, '#7a45d6');
  face.addColorStop(1, '#4a2796');
  g.fillStyle = face;
  g.beginPath();
  g.roundRect(x0, y - lip / 2, x1 - x0, h + lip / 2, 14);
  g.fill();
  g.fillStyle = '#b98bff';
  g.beginPath();
  g.roundRect(x0, y - lip / 2, x1 - x0, lip, 14);
  g.fill();
  g.fillStyle = '#ffc62e';
  g.fillRect(x0, y + lip / 2, x1 - x0, 6);
  g.restore();
}

/** PNG blob of a canvas (null when the browser refuses). */
export const canvasBlob = (cv) => new Promise((resolve) => (cv?.toBlob ? cv.toBlob((b) => resolve(b), 'image/png') : resolve(null)));

/**
 * The 📸 dialog. `entries` in rank order ({char, rank}); `podium` = the 3D podium view (optional 3D style).
 * @returns {{el: HTMLElement, close: () => void}}
 */
/** Open photo dialogs (A15: at most one; a second 📸 tap brings the open one back into focus). */
const openDialogs = new Set();
/** Close every open photo dialog (leaving the room). */
export function closePhotoDialogs() {
  for (const d of [...openDialogs]) d.close();
}

export function openPhotoDialog({ entries = [], code = '', findAsset = () => null, podium = null, toast = () => {}, date = new Date() } = {}) {
  const already = [...openDialogs][0];
  if (already?.el?.isConnected) {
    already.el.querySelector('[data-pose].on, [data-pose]')?.focus({ preventScroll: true });
    return already;
  }
  const opener = typeof document !== 'undefined' ? document.activeElement : null;
  const title = photoTitle({ code, date });
  const fileName = photoFileName({ code, date });
  const state = { poseId: 'v', style: 'art', canvas: null, blob: null, seq: 0, shots: 0 };
  const el = document.createElement('div');
  el.className = 'photo-dlg';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-label', '단체 사진');
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  el.innerHTML = `
    <div class="photo-sheet"><div class="photo-side">
      <div class="photo-head"><h3>단체 사진</h3><button type="button" class="gw-x photo-x" data-photo="close" aria-label="닫기">✕</button></div>
      <div class="photo-poses" role="radiogroup" aria-label="포즈">${PHOTO_POSES.map(
        (p) => `<button type="button" class="photo-pose${p.id === state.poseId ? ' on' : ''}" role="radio" aria-checked="${p.id === state.poseId}" data-pose="${esc(p.id)}"><span>${esc(p.icon)}</span>${esc(p.label)}</button>`,
      ).join('')}</div>
      ${podium?.is3d ? `<div class="photo-style" role="radiogroup" aria-label="사진 스타일"><button type="button" class="photo-pose on" role="radio" aria-checked="true" data-style="art">🎨 일러스트</button><button type="button" class="photo-pose" role="radio" aria-checked="false" data-style="3d">🧊 3D 시상대</button></div>` : ''}
      <p class="photo-title muted small">${esc(title)}</p>
      <div class="photo-actions">
        <button type="button" class="btn primary" data-photo="save" disabled>📥 PNG 저장</button>
        ${canShare ? '<button type="button" class="btn" data-photo="share" disabled>📤 공유</button>' : ''}
      </div>
      </div>
      <div class="photo-preview" data-photo="preview"><span class="photo-wait">📸 찰칵… 사진을 만드는 중</span></div>
    </div>`;
  document.body.appendChild(el);
  document.body.classList.add('photo-open');
  const $ = (s) => el.querySelector(s);

  async function countdown(box, alive) {
    for (const n of [3, 2, 1]) {
      if (!alive() || !el.isConnected) return;
      box.innerHTML = `<b class="photo-count">${n}</b>`;
      try {
        audio.count?.(n);
      } catch {
        /* no audio */
      }
      await new Promise((r) => setTimeout(r, 520));
    }
  }

  async function build() {
    const seq = ++state.seq;
    for (const b of el.querySelectorAll('[data-photo="save"], [data-photo="share"]')) b.disabled = true;
    const box = $('[data-photo="preview"]');
    box.classList.remove('snap');
    box.innerHTML = '<span class="photo-wait">자, 찍습니다!</span>';
    let cv = null;
    // the first shot: 3 · 2 · 1 while the picture is being drawn
    const counted = state.shots++ || prefersReducedMotion() ? null : countdown(box, () => seq === state.seq);
    try {
      const snapshot = state.style === '3d' && podium?.snapshot ? podium.snapshot(1600, 1000) : null;
      const bgUrl = findAsset({ kind: 'bg', scene: 'studio' })?.url ?? null;
      cv = await renderGroupPhoto({ entries, poseId: state.poseId, title, bgUrl, snapshot });
    } catch (err) {
      console.warn('[photo]', err);
    }
    await counted;
    if (seq !== state.seq || !el.isConnected) return;
    if (!cv) {
      $('[data-photo="preview"]').innerHTML = '<span class="photo-wait">사진을 만들지 못했어요. 다시 시도해 주세요.</span>';
      return;
    }
    cv.className = 'photo-canvas';
    cv.setAttribute('role', 'img');
    cv.setAttribute('aria-label', `${title} 단체 사진`);
    state.canvas = cv;
    state.blob = null;
    box.replaceChildren(cv);
    box.classList.add('snap');
    sfx('camera');
    for (const b of el.querySelectorAll('[data-photo="save"], [data-photo="share"]')) b.disabled = false;
  }

  async function blob() {
    state.blob ??= await canvasBlob(state.canvas);
    return state.blob;
  }

  async function save() {
    const b = await blob();
    if (!b) return toast('사진을 저장하지 못했어요.', 'error');
    const url = URL.createObjectURL(b);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    toast('📥 단체 사진을 저장했어요!');
  }

  async function share() {
    const b = await blob();
    if (!b) return;
    const file = typeof File === 'function' ? new File([b], fileName, { type: 'image/png' }) : null;
    try {
      if (file && navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], title, text: title });
      else await navigator.share({ title, text: title });
    } catch (err) {
      if (err?.name !== 'AbortError') toast('공유하지 못했어요. PNG로 저장해 주세요.', 'error');
    }
  }

  function close() {
    if (!openDialogs.has(api)) return;
    openDialogs.delete(api);
    state.seq++;
    el.remove();
    if (!openDialogs.size) document.body.classList.remove('photo-open'); // only when the last one closes
    document.removeEventListener('keydown', onKey, true);
    if (opener?.isConnected) opener.focus?.({ preventScroll: true });
  }
  // focus trap: Tab / Shift+Tab cycle inside the dialog, Escape closes it
  const onKey = (ev) => {
    if (ev.key === 'Escape') {
      ev.stopPropagation();
      close();
      return;
    }
    if (ev.key !== 'Tab') return;
    const f = [...el.querySelectorAll('button:not([disabled]), [href], input, select, [tabindex]:not([tabindex="-1"])')].filter((n) => n.offsetParent !== null || n === document.activeElement);
    if (!f.length) return;
    const first = f[0];
    const last = f[f.length - 1];
    if (!el.contains(document.activeElement)) {
      ev.preventDefault();
      first.focus();
    } else if (ev.shiftKey && document.activeElement === first) {
      ev.preventDefault();
      last.focus();
    } else if (!ev.shiftKey && document.activeElement === last) {
      ev.preventDefault();
      first.focus();
    }
  };
  document.addEventListener('keydown', onKey, true);
  el.addEventListener('click', (ev) => {
    const t = ev.target;
    if (t === el || t.closest('[data-photo="close"]')) return close();
    const p = t.closest('[data-pose]');
    if (p) {
      state.poseId = p.dataset.pose;
      state.style = 'art';
      for (const b of el.querySelectorAll('[data-pose]')) {
        b.classList.toggle('on', b === p);
        b.setAttribute('aria-checked', String(b === p));
      }
      for (const b of el.querySelectorAll('[data-style]')) {
        b.classList.toggle('on', b.dataset.style === 'art');
        b.setAttribute('aria-checked', String(b.dataset.style === 'art'));
      }
      return build();
    }
    const st = t.closest('[data-style]');
    if (st) {
      state.style = st.dataset.style;
      for (const b of el.querySelectorAll('[data-style]')) {
        b.classList.toggle('on', b === st);
        b.setAttribute('aria-checked', String(b === st));
      }
      return build();
    }
    if (t.closest('[data-photo="save"]')) return save();
    if (t.closest('[data-photo="share"]')) return share();
  });
  const api = { el, close, build, get canvas() { return state.canvas; } };
  openDialogs.add(api);
  build();
  $('[data-pose]')?.focus({ preventScroll: true });
  return api;
}
