// The line-up of the 결산 방송 (ui/resultShow.js): every contestant on the stage with a name plate in the player's colour, a counter
// (「?????만원」 → fills up), a picture card that pops up above it and drops in (집 · 아이템 · 보물 · 특별상), 칭호 ribbon and the rank stamp.
//
//   const line = createLineup({ rows, chars, room, meta });  host.append(line.el)
//   line.open(totals?) / line.add(charId, n, {ms}) / line.pop(charId, html, {amount, cls}) / line.clear(charId?)
//   line.act(charId, {expression, pose, times}) / line.stamp(charId, rank) / line.titles(map) / line.hot(ids) / line.destroy()
import { esc, won } from '../format.js';
import { assetUrl } from '../assets.js';
import { renderChara } from './chara.js';
import { moneyParts } from './hudPlate.js';
import { prefersReducedMotion } from './rig.js';
import { playerColor, playerColorVars } from '../shared/playerColors.js';
import { medal } from '../shared/result.js';

const easeOut = (k) => 1 - (1 - k) ** 3;

export function createLineup({ rows, chars, room, meta }) {
  const el = document.createElement('div');
  el.className = 'rsx-line';
  const n = Math.max(1, rows.length);
  el.style.setProperty('--n', n);
  el.style.setProperty('--n4', n <= 3 ? n : n === 4 ? 2 : n <= 6 ? 3 : 4); // portrait: columns of the two rows
  el.dataset.n = n;
  const reduced = prefersReducedMotion();
  const byId = new Map(rows.map((r) => [r.charId, r]));
  const order = chars.map((c) => c.id).filter((id) => byId.has(id));
  for (const r of rows) if (!order.includes(r.charId)) order.push(r.charId);
  const slots = new Map();

  order.forEach((id, i) => {
    const r = byId.get(id);
    const s = document.createElement('div');
    s.className = `ct${r.char?.isMe ? ' me' : ''}`;
    s.dataset.char = id;
    s.style.cssText = `${playerColorVars(playerColor(room, id))};--i:${i}`;
    s.innerHTML = `<i class="ct-rays" aria-hidden="true"></i>
      <div class="ct-cnt unknown"><b>?????</b><small>만원</small></div>
      <div class="ct-spot"><i class="ct-disc" aria-hidden="true"></i><span class="ct-fig"></span><span class="ct-stamp"></span></div>
      <div class="ct-pop"></div><div class="ct-name"><bdi>${esc(r.name)}</bdi></div><div class="ct-titles"></div>`;
    const fig = r.char ? renderChara(r.char.avatar, { size: 220, crop: 'fit', meta, title: r.name }) : null;
    if (fig) s.querySelector('.ct-fig').append(fig);
    el.append(s);
    slots.set(id, { el: s, fig, value: 0, shown: 0, raf: 0, cnt: s.querySelector('.ct-cnt'), pop: s.querySelector('.ct-pop') });
  });

  function print(sl, v) {
    const p = moneyParts(Math.round(v));
    sl.cnt.classList.remove('unknown');
    sl.cnt.classList.toggle('minus', v < 0);
    sl.cnt.innerHTML = `<b>${esc(p.num)}</b><small>${esc(p.unit)}</small>`;
    sl.cnt.classList.toggle('long', p.num.length > 7);
  }
  function roll(sl, to, ms) {
    cancelAnimationFrame(sl.raf);
    sl.value = to;
    const from = sl.shown;
    if (reduced || ms <= 0 || from === to) {
      sl.shown = to;
      print(sl, to);
      return;
    }
    const t0 = performance.now();
    sl.cnt.classList.remove('up');
    void sl.cnt.offsetWidth;
    sl.cnt.classList.add('up');
    const step = (t) => {
      const k = Math.min(1, (t - t0) / ms);
      sl.shown = from + (to - from) * easeOut(k);
      print(sl, sl.shown);
      if (k < 1) sl.raf = requestAnimationFrame(step);
      else sl.shown = to;
    };
    sl.raf = requestAnimationFrame(step);
  }

  const api = {
    el,
    ids: order,
    value: (id) => slots.get(id)?.value ?? 0,
    /** Counter to an exact value (open(): from 「?????」). */
    set(id, v, { ms = 0 } = {}) {
      const sl = slots.get(id);
      if (sl) roll(sl, v, ms);
    },
    add(id, v, { ms = 700 } = {}) {
      const sl = slots.get(id);
      if (sl) roll(sl, sl.value + v, ms);
    },
    /** A dark picture card above the counter (never over the character): `html` = art, `amount` = a signed number (+n만원) or a ready text. */
    pop(id, html, { amount = null, cls = '', name = '' } = {}) {
      const sl = slots.get(id);
      if (!sl) return null;
      const text = typeof amount === 'number' ? `${amount >= 0 ? '+' : '−'}${won(Math.abs(amount))}` : amount ?? '';
      sl.pop.innerHTML = `<div class="pc ${cls}"><span class="pc-art">${html}</span>${name ? `<b class="pc-name">${esc(name)}</b>` : ''}<span class="pc-n${typeof amount === 'number' && amount < 0 ? ' minus' : ''}">${esc(text)}</span></div>`;
      return sl.pop.firstElementChild;
    },
    clear(id = null) {
      for (const [k, sl] of slots) if (id === null || k === id) sl.pop.innerHTML = '';
    },
    act(id, { expression = 'joy', pose = null, times = 2 } = {}) {
      const f = slots.get(id)?.fig;
      if (!f) return;
      f.setState({ expression });
      if (pose && !reduced) f.play(pose, { times });
    },
    hot(ids = []) {
      const on = new Set(ids);
      el.classList.toggle('has-hot', on.size > 0);
      for (const [k, sl] of slots) sl.el.classList.toggle('hot', on.has(k));
    },
    stamp(id, rank) {
      const sl = slots.get(id);
      if (!sl) return;
      sl.el.classList.add('ranked', `r${Math.min(4, rank)}`);
      sl.el.querySelector('.ct-stamp').innerHTML = `<b>${rank}</b><small>위</small>`;
      sl.el.querySelector('.ct-stamp').title = medal(rank);
    },
    titles(map = {}) {
      for (const [k, sl] of slots) sl.el.querySelector('.ct-titles').innerHTML = (map[k] ?? []).map((t) => `<span title="${esc(t.desc)}"><i>${esc(t.icon)} </i>${esc(t.name)}</span>`).join('');
    },
    destroy() {
      for (const sl of slots.values()) {
        cancelAnimationFrame(sl.raf);
        sl.fig?.stop?.();
      }
      el.remove();
    },
  };
  return api;
}

/** The audience = the delivered character pictures as silhouettes (nobody without art; heads only, the rest is below the edge). */
const CROWD = ['ch-hachiware-base', 'ch-usagi-base', 'mc-hoya-neutral', 'ch-shisa-base', 'ch-chiikawa-base', 'ch-rakko-base', 'npc-penguin-base', 'ch-kurimanju-base', 'mc-bomi-neutral'];
const CROWD_SEATS = 14;

/**
 * The TV studio stage: curtains, lighting truss, beams, floor (plain CSS shapes) and, in the show, the audience.
 * @param {{audience?: boolean}} [opts]
 */
export function stageBackHtml({ audience = true } = {}) {
  const urls = audience ? CROWD.map((id) => assetUrl(id)).filter(Boolean) : [];
  const crowd = urls.length ? `<div class="sb-crowd">${Array.from({ length: CROWD_SEATS }, (_, i) => `<img src="${esc(urls[(i * 4) % urls.length])}" alt="" style="--i:${i};--l:${(i * 37) % 5}" decoding="async">`).join('')}</div>` : '';
  return `<div class="sb" aria-hidden="true"><i class="sb-wall"></i><i class="sb-cur l"></i><i class="sb-cur r"></i>${[0, 1, 2, 3, 4].map((i) => `<i class="sb-beam" style="--i:${i}"></i>`).join('')}<i class="sb-floor"></i><i class="sb-val"></i><div class="sb-truss">${Array.from({ length: 9 }, (_, i) => `<i style="--i:${i}"></i>`).join('')}</div>${crowd}</div>`;
}
