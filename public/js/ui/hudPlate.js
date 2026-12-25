// Shared player plate + status card (string builders, node-testable). Used by the board HUD (top-left plate, status sheet) and by
// the cut-ins (plate over the illustration, 「능력치가 올랐다!」 status card) so both always look the same.
//
//   plateHtml(character, {room, meta, color, compact, artFor})         → `.plate` (portrait · name · job pill · 4 stats · money · held cards)
//   statusCardHtml(character, {meta, color, changed, before, artFor})  → `.scard` (figure · 4 big stats, the changed ones lit · money)
//   moneyParts(1300) → {num: '1,300', unit: '만원'}                     → big number + small unit everywhere
//
// `color` = {main, dark, light} (shared/playerColors.js); missing → a neutral violet. `changed` = {int: +1, …, money: +30} (deltas);
// `before` = the stat values before the change (bars / numbers animate from there, see `runStatusCard`).
import { litEmoji } from './cutinChips.js';
import { esc, nameHtml, won } from '../format.js';
import { STAT_KEYS, STAT_INFO, educationLabel, jobBadge, statCap, statPct } from '../shared/growth.js';
import { DEFAULT_HAND_LIMIT, handOf, heldCards, meritCount, statusCards } from '../shared/cards.js';
import { portraitHtml } from './chara.js';

const FALLBACK_COLOR = Object.freeze({ main: '#5236ff', dark: '#2f1bb0', light: '#d9d3ff' });
const SHORT = { int: '지', str: '체', charm: '매', luck: '운' };
const ERA_PILL = { baby: '아기', elem: '초등학생', middle: '중학생', high: '고등학생', young: '구직 중', middle_age: '구직 중', senior: '은퇴 생활' };

const styleOf = (color) => {
  const c = { ...FALLBACK_COLOR, ...(color ?? {}) };
  return `--pc:${esc(c.main)};--pc-d:${esc(c.dark)};--pc-l:${esc(c.light)}`;
};

/** 1300 → {num: '1,300', unit: '만원'}; 12345 → {num: '1억 2,345', unit: '만원'} (the project's `won` format, unit split off). */
export function moneyParts(n) {
  const text = won(Number(n) || 0);
  const m = /^(.*?)(만원|원)$/.exec(text);
  return m ? { num: m[1], unit: m[2] } : { num: text, unit: '' };
}
export function moneyHtml(n, { cls = '' } = {}) {
  const p = moneyParts(n);
  return `<span class="gx-money${cls ? ` ${cls}` : ''}"><b>${esc(p.num)}</b><small>${esc(p.unit)}</small></span>`;
}

/** What the white pill of the plate says: job (icon · name · ★) > school enrolled > era role. */
export function plateRole(character, { room = null, meta = null } = {}) {
  const jb = jobBadge(character, meta?.jobs);
  if (jb) return { text: jb.name, icon: jb.icon, stars: jb.stars, rank: jb.rank, kind: jb.partTime ? 'part' : 'job' };
  if (character?.school) return { text: character.school.tier === 'elite' ? '명문대생' : '대학생', icon: '🎓', stars: '', kind: 'school' };
  const eraId = character?.era ?? room?.board?.eras?.[room?.eraIndex ?? 0]?.id ?? null;
  const edu = educationLabel(character?.education);
  return { text: ERA_PILL[eraId] ?? edu ?? '', icon: '', stars: '', kind: 'era' };
}

/** Held (blue) cards as small square badges, then the red-card count, then dashed empty slots up to the hand limit. */
export function plateCards(character, meta) {
  const limit = Number(meta?.cards?.handLimit) || DEFAULT_HAND_LIMIT;
  const total = handOf(character, meta).length;
  const held = heldCards(character, meta);
  const status = statusCards(character, meta);
  const merits = meritCount(character, meta);
  const heldN = held.reduce((n, h) => n + (h.count ?? 1), 0) + status.length + merits;
  return { limit, total, held, status, merits, red: Math.max(0, total - heldN), empty: Math.max(0, limit - total) };
}

export function plateHtml(character, { room = null, meta = null, color = null, compact = false, cards = true, artFor = null } = {}) {
  if (!character) return '';
  const role = plateRole(character, { room, meta });
  const cap = statCap(meta);
  const roleIcon = role.icon ? (artFor?.('job', character.job?.id) ? `<img src="${esc(artFor('job', character.job.id))}" alt="">` : `<i>${esc(role.icon)}</i>`) : '';
  const stats = STAT_KEYS.map((k) => {
    const v = Number(character.stats?.[k]) || 0;
    return `<span class="plate-stat s-${k}" title="${esc(STAT_INFO[k].label)} ${v}"><i>${SHORT[k]}</i><b>${v}</b><em style="--p:${statPct(v, cap)}%"></em></span>`;
  }).join('');
  const pc = cards ? plateCards(character, meta) : null;
  const slots = pc
    ? `<span class="plate-cards" aria-label="카드 ${pc.total}/${pc.limit}">${pc.held.map((h) => `<i class="pc-b held" title="${esc(h.name)}">${esc(h.icon)}</i>`).join('')}${
        pc.merits ? `<i class="pc-b held" title="공적 카드">🏅${pc.merits > 1 ? `<u>${pc.merits}</u>` : ''}</i>` : ''
      }${pc.status.map((s) => `<i class="pc-b hurt" title="${esc(s.name ?? '부상')}">${esc(s.icon ?? '🤕')}</i>`).join('')}${pc.red ? `<i class="pc-b red" title="사용 카드 ${pc.red}장">🃏${pc.red > 1 ? `<u>${pc.red}</u>` : ''}</i>` : ''}${'<i class="pc-b none"></i>'.repeat(pc.empty)}</span>`
    : '';
  return `<div class="plate${compact ? ' compact' : ''}" style="${styleOf(color)}" data-char="${esc(character.id ?? '')}">
    <span class="plate-face">${portraitHtml(character, { size: compact ? 52 : 76 })}</span>
    <span class="plate-band"><b class="plate-name">${nameHtml(character.name)}</b>${role.text ? `<span class="plate-role k-${role.kind}">${roleIcon}<span>${esc(role.text)}</span>${role.stars ? `<u>${compact ? `★${role.rank}` : esc(role.stars)}</u>` : ''}</span>` : ''}</span>
    <span class="plate-row"><span class="plate-stats">${stats}</span><span class="plate-cash${character.debt > 0 ? ' debt' : ''}">${character.debt > 0 && !(character.money > 0) ? `<em>빚</em>${moneyHtml(character.debt)}` : `${character.debt > 0 ? `<em class="plate-debt">빚 ${esc(moneyParts(character.debt).num)}</em>` : ''}${moneyHtml(character.money)}`}</span></span>${slots}
  </div>`;
}

/** Big status card of a cut-in: the changed stats are lit, their bars / numbers animate with `runStatusCard`. */
export function statusCardHtml(character, { room = null, meta = null, color = null, changed = {}, before = null, artFor = null } = {}) {
  if (!character) return '';
  const cap = statCap(meta);
  const role = plateRole(character, { room, meta });
  const cell = (k) => {
    const v = Number(character.stats?.[k]) || 0;
    const d = Number(changed?.[k]) || 0;
    const from = Number(before?.[k] ?? v - d) || 0;
    return `<span class="scard-stat${d ? ` lit ${d > 0 ? 'up' : 'down'}` : ''}" data-from="${from}" data-to="${v}" data-cap="${cap}"><i>${esc(STAT_INFO[k].label)}</i><b>${d ? from : v}</b><em style="--p:${statPct(d ? from : v, cap)}%"></em>${
      d ? `<u>${d > 0 ? '▲' : '▼'}${Math.abs(d)}</u>` : ''
    }</span>`;
  };
  const dm = Number(changed?.money) || 0;
  return `<div class="scard" style="${styleOf(color)}">
    <span class="scard-fig" data-fig>${portraitHtml(character, { size: 150, crop: 'full' })}</span>
    <span class="scard-head"><b>${nameHtml(character.name)}</b>${role.text ? `<small>${role.icon ? `${litEmoji(esc(role.icon))} ` : ''}${esc(role.text)}</small>` : ''}</span>
    <span class="scard-stats">${STAT_KEYS.map(cell).join('')}</span>
    <span class="scard-cash${dm ? ` lit ${dm > 0 ? 'up' : 'down'}` : ''}" data-from="${(Number(character.money) || 0) - dm}" data-to="${Number(character.money) || 0}"><i>가진 돈</i>${moneyHtml(dm ? (Number(character.money) || 0) - dm : character.money)}</span>
  </div>`;
}

/** Animate a mounted status card: numbers count and bars grow from `data-from` to `data-to` (reduced motion → at once). */
export function runStatusCard(root, { ms = 700, delay = 250, now = () => performance.now(), raf = globalThis.requestAnimationFrame, reduced = false } = {}) {
  if (!root) return;
  const stats = [...root.querySelectorAll('.scard-stat.lit')];
  const cash = root.querySelector('.scard-cash.lit');
  const put = (k) => {
    for (const s of stats) {
      const [a, b, cap] = [s.dataset.from, s.dataset.to, s.dataset.cap].map(Number);
      s.querySelector('b').textContent = String(Math.round(a + (b - a) * k));
      s.querySelector('em').style.setProperty('--p', `${statPct(a + (b - a) * k, cap)}%`);
    }
    if (cash) {
      const p = moneyParts(Math.round(Number(cash.dataset.from) + (Number(cash.dataset.to) - Number(cash.dataset.from)) * k));
      cash.querySelector('.gx-money b').textContent = p.num;
    }
  };
  if (reduced || !raf) return put(1);
  const t0 = now() + delay;
  const step = () => {
    if (!root.isConnected) return;
    const k = Math.min(1, Math.max(0, (now() - t0) / ms));
    put(1 - (1 - k) ** 3);
    if (k < 1) raf(step);
  };
  raf(step);
}
