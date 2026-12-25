// Stage 9 art (string builders, no DOM; node-tested): horse race, treasure chest, submap prompt option cards, treasure lists.
// Generated art wins when accepted: `findAsset({kind:'treasure', treasure: id})`.
import { esc } from '../format.js';
import { HORSES, racePlan, submapOptions, treasureInfo } from '../shared/submaps.js';
import { lottoBallHtml } from './cardArt.js';

/** Side-view horse with a jockey (viewBox 0 0 120 80), facing right. */
export function horseSvg(color = '#e2504c', { num = '' } = {}) {
  return `<svg class="horse-svg" viewBox="0 0 120 80" aria-hidden="true"><g class="hs-legs" stroke="#5d4037" stroke-width="6" stroke-linecap="round"><path class="hs-l1" d="M34 50 L28 74"/><path class="hs-l2" d="M44 50 L48 74"/><path class="hs-l3" d="M80 50 L74 74"/><path class="hs-l4" d="M90 48 L96 74"/></g>
    <path d="M22 36 Q6 30 4 50 Q14 40 24 44" fill="#5d4037"/><ellipse cx="60" cy="42" rx="38" ry="15" fill="#8d6e63"/>
    <path d="M88 36 L104 12 Q112 8 116 16 L112 26 Q104 26 98 44 Z" fill="#8d6e63"/><circle cx="108" cy="16" r="2.2" fill="#222"/><path d="M98 12 L102 2 L106 12" fill="#5d4037"/>
    <rect x="46" y="30" width="26" height="16" rx="4" fill="${esc(color)}"/><text x="59" y="43" text-anchor="middle" font-size="11" font-weight="900" fill="#fff" font-family="system-ui,sans-serif">${esc(num)}</text>
    <path d="M58 30 L64 12" stroke="${esc(color)}" stroke-width="10" stroke-linecap="round"/><circle cx="66" cy="8" r="7" fill="#f5c9a0"/><path d="M59 6 Q66 -2 73 6 Z" fill="${esc(color)}"/></svg>`;
}

/**
 * Horse race panel (cut-in window). CSS animates each horse to the finish line at its `finishMs` (winner first);
 * the chosen horse is outlined, the result flag pops after the race.
 */
export function raceHtml(plan, { still = false } = {}) {
  const p = plan?.horses ? plan : racePlan(plan);
  return `<div class="sm-race${still ? ' still' : ''}" style="--race:${p.durationMs}ms">${p.horses
    .map(
      (h) => `<div class="sm-lane${h.chosen ? ' chosen' : ''}${h.winner ? ' winner' : ''}" style="--t:${h.finishMs}ms;--ease:${h.ease}"><span class="sm-odds">×${h.odds}</span><span class="sm-horse">${horseSvg(h.color, { num: h.lane + 1 })}</span>${
        h.chosen ? '<b class="sm-mine">내 말</b>' : ''
      }<span class="sm-place" style="--d:${h.finishMs}ms">${h.place}등</span></div>`,
    )
    .join('')}<i class="sm-finish" aria-hidden="true"></i><div class="sm-flag ${p.won ? 'win' : 'lose'}" style="--d:${p.durationMs}ms">${p.won ? '🏆 적중!' : '💸 꽝…'}</div></div>`;
}

/** Starting gate (reversal prompt window): the three horses with their odds. */
export function raceGateHtml() {
  return `<div class="sm-race gate">${HORSES.map((h) => `<div class="sm-lane"><span class="sm-odds">×${h.odds}</span><span class="sm-horse">${horseSvg(h.color, { num: h.lane + 1 })}</span><b class="sm-hname">${esc(h.name)}</b></div>`).join('')}<i class="sm-finish" aria-hidden="true"></i></div>`;
}

/** Treasure chest (viewBox 0 0 120 100); `open` shows the lid up and a glow. */
export function treasureChestSvg({ open = false } = {}) {
  return `<svg class="chest-svg${open ? ' open' : ''}" viewBox="0 0 120 100" aria-hidden="true">${open ? '<ellipse cx="60" cy="46" rx="46" ry="26" fill="#fff3b0" opacity=".8"/>' : ''}
    <rect x="14" y="48" width="92" height="46" rx="6" fill="#a0522d"/><rect x="14" y="62" width="92" height="8" fill="#d4a017"/><rect x="52" y="56" width="16" height="20" rx="3" fill="#ffd23f" stroke="#8a6520" stroke-width="2"/>
    <g class="chest-lid"${open ? ' transform="rotate(-28 14 48)"' : ''}><path d="M14 48 Q14 20 60 20 Q106 20 106 48 Z" fill="#b5652f"/><path d="M14 44 L106 44" stroke="#d4a017" stroke-width="7"/></g></svg>`;
}

/** Treasure art: accepted image (`art` url) else the definition's emoji. */
export function treasureArtHtml(id, { art = null, meta = null, cls = '' } = {}) {
  const info = treasureInfo(id, meta);
  return `<span class="treasure-art ${esc(cls)}">${art ? `<img src="${esc(art)}" alt="${esc(info.name)}" decoding="async">` : `<span class="ta-emoji" aria-hidden="true">${esc(info.icon)}</span>`}</span>`;
}

/**
 * Submap prompt options → cards (null for other prompt kinds): 산사 수련 = stat chips, 인생역전 = odds cards with the
 * horse + chance / stake / payout and the lotto ball, others = icon cards with desc / cost. Buttons carry
 * `data-choose/data-prompt/data-char` like every prompt option.
 */
export function submapOptionsHtml(p, who, { meta = null, btnClass = 'ci-opt', won = (n) => `${n}만원` } = {}) {
  if (p?.kind === 'allIn') return allInOptionsHtml(p, who, { btnClass, won });
  if (!['hometown', 'temple', 'jeju', 'reversal'].includes(p?.kind)) return null;
  const opts = submapOptions(p, { meta });
  const attrs = (o) => `data-choose="${esc(o.id)}" data-prompt="${esc(p.promptId)}" data-char="${esc(who?.id ?? '')}"${o.disabled ? ' disabled' : ''}`;
  const meter = (o) => (o.chance != null ? `<span class="sm-chance" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${o.chance}" aria-label="확률"><i style="width:${Math.min(100, o.chance)}%"></i><b>${o.chance}%</b></span>` : '');
  const card = (o) => {
    if (o.kind === 'horse') {
      return `<button type="button" class="${esc(btnClass)} sm-opt horse" ${attrs(o)} style="--hc:${esc(o.horse?.color ?? '#8d6e63')}"><span class="sm-opt-art">${horseSvg(o.horse?.color, { num: (o.horse?.lane ?? 0) + 1 })}</span><span class="sm-opt-body"><b>${esc(o.horseName || o.label)} <span class="sm-odds-big">×${esc(o.odds ?? '?')}</span></b>${meter(o)}${
        o.stake ? `<small>판돈 ${esc(won(o.stake))}${o.payout ? ` → 적중 ${esc(won(o.payout))}` : ''}</small>` : o.desc ? `<small class="sm-desc">${esc(o.desc)}</small>` : ''
      }${o.disabled && o.desc ? `<small class="sm-desc">${esc(o.desc)}</small>` : ''}</span></button>`;
    }
    if (o.kind === 'lotto') {
      return `<button type="button" class="${esc(btnClass)} sm-opt lotto" ${attrs(o)}><span class="sm-opt-art sm-balls">${[7, 14, 3].map((n) => lottoBallHtml(n, { small: true })).join('')}</span><span class="sm-opt-body"><b>${esc(o.icon)} ${esc(o.label)}</b>${meter(o)}${
        o.desc ? `<small class="sm-desc">${esc(o.desc)}</small>` : o.cost ? `<small>${esc(won(o.cost))}</small>` : ''
      }</span></button>`;
    }
    if (o.kind === 'train') {
      // the server desc names the gain / cost already; without one, build it
      return `<button type="button" class="${esc(btnClass)} sm-opt train" ${attrs(o)} style="--sc:${esc(o.statColor)}"><span class="sm-stat-ic">${esc(o.icon)}</span><span class="sm-opt-body"><b>${esc(o.label)}</b>${
        o.desc ? `<small class="sm-desc">${esc(o.desc)}</small>` : `${o.gain ? `<small>${esc(o.statLabel)} +${esc(o.gain)}</small>` : ''}${o.cost ? `<small>${esc(won(o.cost))}</small>` : ''}`
      }</span></button>`;
    }
    return `<button type="button" class="${esc(btnClass)} sm-opt ${esc(o.kind)}" ${attrs(o)}><span class="sm-stat-ic">${esc(o.icon)}</span><span class="sm-opt-body"><b>${esc(o.label)}</b>${meter(o)}${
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

/** Detail card list of a character's treasures (value hidden until appraised). */
export function treasureListHtml(list, { values = null, won = (n) => `${n}만원`, artFor = () => null } = {}) {
  if (!list?.length) return '';
  return `<ul class="tr-list">${list
    .map((t) => {
      const v = values?.get?.(t.uid) ?? null;
      const text = v ? v.text : '감정 전 ???';
      return `<li class="tr-item${v?.fake ? ' fake' : ''}">${treasureArtHtml(t.id, { art: artFor('treasure', t.id), cls: 'tr-art' })}<span class="tr-name">${esc(t.info.name)}</span><small class="tr-val${v ? '' : ' unknown'}">${esc(v ? (v.fake ? text : won(v.value)) : text)}</small></li>`;
    })
    .join('')}</ul>`;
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
