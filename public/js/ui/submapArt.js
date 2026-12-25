// Stage 9 art (string builders, no DOM; node-tested): horse race, submap prompt option cards, treasure pictures.
// Generated art wins when accepted: `findAsset({kind:'treasure', treasure: id})`.
import { esc } from '../format.js';
import { HORSES, racePlan, submapOptions, treasureInfo } from '../shared/submaps.js';
import { emojiImg } from './emojiArt.js';

/** A race horse facing right: the 3D emoji picture on its colour, with the start number. */
export function horseHtml(color = '#e2504c', { num = '' } = {}) {
  return `<span class="horse-art" style="--hc:${esc(color)}" aria-hidden="true">${emojiImg('🐎')}${num === '' ? '' : `<b>${esc(num)}</b>`}</span>`;
}

/**
 * Horse race panel (cut-in window). CSS animates each horse to the finish line at its `finishMs` (winner first);
 * the chosen horse's lane is lit; the sign beside the track tells the result (cutin2d holds it back till the end).
 */
export function raceHtml(plan, { still = false } = {}) {
  const p = plan?.horses ? plan : racePlan(plan);
  return `<div class="sm-race${still ? ' still' : ''}" style="--race:${p.durationMs}ms">${p.horses
    .map(
      (h) => `<div class="sm-lane${h.chosen ? ' chosen' : ''}${h.winner ? ' winner' : ''}" style="--t:${h.finishMs}ms;--ease:${h.ease}"><span class="sm-odds">×${h.odds}${h.chosen ? ' <b class="sm-mine">내 말</b>' : ''}</span><span class="sm-horse">${horseHtml(h.color, { num: h.lane + 1 })}</span><span class="sm-place" style="--d:${h.finishMs}ms">${h.place}등</span></div>`,
    )
    .join('')}<i class="sm-finish" aria-hidden="true"></i></div>`;
}

/** Treasure art: accepted image (`art` url) else the emoji: its own (`icon`, a friend's souvenir) or the definition's. */
export function treasureArtHtml(id, { art = null, meta = null, cls = '', icon = null, name = null } = {}) {
  const info = treasureInfo(id, meta);
  return `<span class="treasure-art ${esc(cls)}">${art ? `<img src="${esc(art)}" alt="${esc(name || info.name)}" decoding="async">` : `<span class="ta-emoji" aria-hidden="true">${esc(icon || info.icon)}</span>`}</span>`;
}

/**
 * Submap prompt options → cards (null for other prompt kinds): 산사 수련 = stat chips, 인생역전 = odds cards with the
 * horse + chance / stake / payout, others = icon cards with desc / cost. Buttons carry
 * `data-choose/data-prompt/data-char` like every prompt option.
 */
export function submapOptionsHtml(p, who, { meta = null, btnClass = 'ci-opt', won = (n) => `${n}만원` } = {}) {
  if (p?.kind === 'allIn') return allInOptionsHtml(p, who, { btnClass, won });
  if (!['hometown', 'temple', 'jeju', 'reversal'].includes(p?.kind)) return null;
  const opts = submapOptions(p, { meta });
  const attrs = (o) => `data-choose="${esc(o.id)}" data-prompt="${esc(p.promptId)}" data-char="${esc(who?.id ?? '')}"${o.disabled ? ' disabled' : ''}`;
  const meter = (o) => (o.chance != null ? `<span class="sm-chance" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${o.chance}" aria-label="확률"><i style="width:${Math.min(100, o.chance)}%"></i><b>${o.chance}%</b></span>` : '');
  const brief = (n, sign = '') => (Number(n) > 0 ? `<span class="sm-brief">${sign}${esc(won(n))}</span>` : ''); // phones held sideways: instead of the hidden line
  const card = (o) => {
    if (o.kind === 'horse') {
      return `<button type="button" class="${esc(btnClass)} sm-opt horse" ${attrs(o)} style="--hc:${esc(o.horse?.color ?? '#8d6e63')}"><span class="sm-opt-art">${horseHtml(o.horse?.color, { num: (o.horse?.lane ?? 0) + 1 })}</span><span class="sm-opt-body"><b>${esc(o.horseName || o.label)} <span class="sm-odds-big">×${esc(o.odds ?? '?')}</span></b>${meter(o)}${
        o.stake ? `<small><span class="nw">판돈 ${esc(won(o.stake))}</span>${o.payout ? ` <span class="sm-to">→</span> <span class="nw">적중 ${esc(won(o.payout))}</span>` : ''}</small>` : o.desc ? `<small class="sm-desc">${esc(o.desc)}</small>` : ''
      }${o.disabled && o.desc ? `<small class="sm-desc">${esc(o.desc)}</small>` : ''}</span></button>`;
    }
    if (o.kind === 'lotto') {
      return `<button type="button" class="${esc(btnClass)} sm-opt lotto" ${attrs(o)}><span class="sm-stat-ic">${esc(o.icon)}</span><span class="sm-opt-body"><b>${esc(o.label)}${brief(o.cost, '−')}</b>${meter(o)}${
        o.desc ? `<small class="sm-desc">${esc(o.desc)}</small>` : o.cost ? `<small>${esc(won(o.cost))}</small>` : ''
      }</span></button>`;
    }
    if (o.kind === 'train') {
      // the server desc names the gain / cost already; without one, build it
      return `<button type="button" class="${esc(btnClass)} sm-opt train" ${attrs(o)} style="--sc:${esc(o.statColor)}"><span class="sm-stat-ic">${esc(o.icon)}</span><span class="sm-opt-body"><b>${esc(o.label)}</b>${
        o.desc ? `<small class="sm-desc">${esc(o.desc)}</small>` : `${o.gain ? `<small>${esc(o.statLabel)} +${esc(o.gain)}</small>` : ''}${o.cost ? `<small>${esc(won(o.cost))}</small>` : ''}`
      }</span></button>`;
    }
    return `<button type="button" class="${esc(btnClass)} sm-opt ${esc(o.kind)}" ${attrs(o)}><span class="sm-stat-ic">${esc(o.icon)}</span><span class="sm-opt-body"><b>${esc(o.label)}${o.kind === 'retire' ? brief(o.prize, '+') : ''}</b>${meter(o)}${
      o.desc ? `<small class="sm-desc">${esc(o.desc)}</small>` : o.cost ? `<small>💸 ${esc(won(o.cost))}</small>` : ''
    }</span></button>`;
  };
  const trains = opts.filter((o) => o.kind === 'train');
  const horses = opts.filter((o) => o.kind === 'horse');
  const rest = opts.filter((o) => o.kind !== 'train' && o.kind !== 'horse');
  const head = who && (p.forCharacterIds?.length > 1 || who.id !== p.charId) ? `<p class="ci-opt-who">${esc(who.name)}의 선택</p>` : '';
  return `${head}${trains.length ? `<div class="sm-opts sm-train-row" role="group" aria-label="수련할 능력치">${trains.map(card).join('')}</div>` : ''}${
    horses.length ? `<div class="sm-opts sm-horse-row" role="group" aria-label="경마">${horses.map(card).join('')}</div>` : ''
  }${rest.length ? `<div class="sm-opts">${rest.map(card).join('')}</div>` : ''}`;
}

/**
 * ADDENDUM A2 인생역전섬 「🎯 전 재산 올인」 number pick (prompt kind `allIn`, options "1"…"10"): a 5 × 2 number pad
 * (a plain random roll decides; hit = cash × mult, miss = 빈곤 농장).
 */
export function allInOptionsHtml(p, who, { btnClass = 'ci-opt', won = (n) => `${n}만원` } = {}) {
  const stake = Number(p?.context?.stake);
  const mult = Number(p?.context?.mult);
  const head = who && (p.forCharacterIds?.length > 1 || who.id !== p.charId) ? `<p class="ci-opt-who">${esc(who.name)}의 선택</p>` : '';
  const info = stake > 0 && mult > 0 ? `<p class="sm-allin-info">💰 ${esc(won(stake))} 전부 → 맞히면 <b>${esc(won(stake * mult))}</b> · 틀리면 🌾 빈곤 농장</p>` : '';
  return `${head}${info}<div class="sm-opts sm-allin" role="group" aria-label="올인할 숫자">${(p.options ?? [])
    .map(
      (o) =>
        `<button type="button" class="${esc(btnClass)} sm-num" data-choose="${esc(o.id)}" data-prompt="${esc(p.promptId)}" data-char="${esc(who?.id ?? '')}"${o.disabled ? ' disabled' : ''} title="${esc(o.desc ?? '')}"><b>${esc(o.number ?? o.label ?? o.id)}</b></button>`,
    )
    .join('')}</div>`;
}
