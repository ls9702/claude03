// 노년 역전 art (string builders, no DOM; node-tested in test/client-senior.test.js): the 🏝️ 한방역전섬 stake cards and the
// 행운의 숫자 pad, the 🏆 노년 대회 entry card, the 🔨 골동품 경매 lots (cut-in options and the 2D decision sheet), the result
// panels (number wheel, hammer board, trophy).
import { esc } from '../format.js';
import { auctionPrompt, contestPrompt, islandPickPrompt, islandPrompt, standingText } from '../shared/seniorPlay.js';

const attrs = (p, who, o) => `data-choose="${esc(o.id)}" data-prompt="${esc(p.promptId)}" data-char="${esc(who?.id ?? '')}"${o.disabled ? ' disabled' : ''}`;
const whoHead = (p, who) => (who && (p.forCharacterIds?.length > 1 || who.id !== p.charId) ? `<p class="ci-opt-who">${esc(who.name)}의 선택</p>` : '');
const meter = (chance, label) =>
  chance != null
    ? `<span class="sm-chance" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${chance}" aria-label="${esc(label)}"><i style="width:${Math.min(100, chance)}%"></i><b>${chance}%</b></span>`
    : '';

/** Ten number dots: `numbers` lit (the last `lucky` of them green = 🍀). */
export function numberDots(numbers, lucky = 0) {
  const n = Math.max(0, Math.min(10, Math.floor(numbers)));
  const l = Math.max(0, Math.min(n, Math.floor(lucky)));
  return `<span class="isl-dots" aria-label="숫자 ${n}개">${Array.from({ length: 10 }, (_, i) => `<i class="${i < n - l ? 'on' : i < n ? 'on lucky' : ''}"></i>`).join('')}</span>`;
}

/**
 * 한방역전섬 (prompt kind `island`): the standing line, three stake cards (💥 인생 한 방 / 🔥 반반 승부 / 🪙 소소한 재미: stake,
 * the numbers covered, ×mult → the win, 쪽박 warning, risk flames) and 🏖️ 조기 은퇴 / 🍵 욕심 버리기.
 */
export function islandOptionsHtml(p, who, { btnClass = 'ci-opt', won = (n) => `${n}만원` } = {}) {
  const v = islandPrompt(p);
  const stand = standingText(v, won);
  const head = `<div class="isl-head">${stand ? `<span class="isl-stand">📊 ${esc(stand)}</span>` : ''}<span class="isl-cash">💰 현금 ${esc(won(v.cash))}</span>${v.lucky ? `<span class="isl-lucky">🍀 행운의 숫자 +${v.lucky}</span>` : ''}</div>`;
  const cards = v.tiers
    .map((t) => {
      const flames = '🔥'.repeat(Math.max(1, Math.min(3, t.risk)));
      return `<button type="button" class="${esc(btnClass)} isl-tier t-${esc(t.tier)}${t.bust ? ' bust' : ''}${t.disabled ? ' off' : ''}" ${attrs(p, who, t)}>
        <span class="isl-top"><b class="isl-name">${esc(t.icon)} ${esc(t.name)}</b><span class="isl-risk" aria-label="위험도 ${t.risk}">${flames}</span></span>
        <span class="isl-money"><span class="isl-stake">판돈 <b>${esc(won(t.stake))}</b>${t.bust ? ' (전 재산)' : ''}</span><span class="isl-win">맞히면 <b>×${esc(t.mult)}</b> = ${esc(won(t.win))}</span></span>
        <span class="isl-odds"><small class="isl-count">숫자 ${t.numbers}개</small>${numberDots(t.numbers, t.lucky)}${meter(t.chance, '맞힐 확률')}</span>
        <small class="isl-risknote">${t.disabled ? esc(t.reason) : t.bust ? '🌾 틀리면 쪽박 — 빈곤 농장으로' : '틀리면 판돈만 잃어요'}</small>
      </button>`;
    })
    .join('');
  const r = v.retire;
  const ret = r ? `<button type="button" class="${esc(btnClass)} isl-side retire" ${attrs(p, who, r)}><span class="c-icon">🏖️</span><span class="ci-opt-l">조기 은퇴${r.place ? ` · ${r.place}등` : ''}<small class="ci-opt-desc">은퇴 상금 ${esc(won(r.prize))} · 더는 룰렛을 안 돌려요</small></span></button>` : '';
  const ps = v.pass;
  const pass = ps ? `<button type="button" class="${esc(btnClass)} isl-side pass" ${attrs(p, who, ps)}><span class="c-icon">🍵</span><span class="ci-opt-l">욕심 버리기<small class="ci-opt-desc">그냥 지나가요</small></span></button>` : '';
  const others = v.others.map((o) => `<button type="button" class="${esc(btnClass)} isl-side" ${attrs(p, who, o)}><span class="ci-opt-l">${esc(o.label ?? o.id)}</span></button>`).join('');
  return `${whoHead(p, who)}<div class="isl-card">${head}<div class="isl-tiers" role="group" aria-label="판돈">${cards}</div><div class="isl-sides">${ret}${pass}${others}</div></div>`;
}

/** 행운의 숫자 (prompt kind `islandPick`): the bet summary + a 5 × 2 pad; each number shows the numbers it covers. */
export function islandPickHtml(p, who, { btnClass = 'ci-opt', won = (n) => `${n}만원` } = {}) {
  const v = islandPickPrompt(p);
  const head = `<div class="isl-head"><span class="isl-stand">${esc(v.icon)} ${esc(v.name)} · 판돈 ${esc(won(v.stake))}</span><span class="isl-win">숫자 ${v.numbers}개${v.lucky ? ` (🍀 +${v.lucky})` : ''} → ×${esc(v.mult)} = <b>${esc(won(v.win))}</b></span>${v.bust ? '<span class="isl-warn">🌾 틀리면 쪽박</span>' : ''}</div>`;
  const pad = v.options
    .map((o) => `<button type="button" class="${esc(btnClass)} isl-num" ${attrs(p, who, o)} aria-label="${esc(o.covers.join(', '))}"><b>${o.number}</b>${o.covers.length > 1 ? `<small>${esc(o.covers.join('·'))}</small>` : ''}</button>`)
    .join('');
  return `${whoHead(p, who)}<div class="isl-card pick"><div class="isl-pad" role="group" aria-label="행운의 숫자">${pad}</div>${head}</div>`;
}

/**
 * 노년 대회 (prompt kind `contest`): the theme (icon, name, the stat it uses, a helping item), the win chance, two entry tiers
 * (fee → 우승 / 입상 prizes) and 👀 구경.
 */
export function contestOptionsHtml(p, who, { btnClass = 'ci-opt', won = (n) => `${n}만원`, meta = null } = {}) {
  const v = contestPrompt(p, { meta });
  const t = v.theme;
  const head = `<div class="ct-head"><span class="ct-theme"><i aria-hidden="true">${esc(t.icon)}</i><b>${esc(t.name)}</b></span>${t.statLabel ? `<span class="ct-stat">${esc(t.statIcon)} ${esc(t.statLabel)} ${v.statValue}</span>` : ''}${
    v.item ? `<span class="ct-item">${esc(v.item.icon)} ${esc(v.item.name)} 효과!</span>` : ''
  }</div><div class="ct-odds">${meter(v.chance, '우승 확률')}${v.secondChance != null ? `<small>입상 ${v.secondChance}%</small>` : ''}</div>`;
  const tiers = v.tiers
    .map(
      (x) => `<button type="button" class="${esc(btnClass)} ct-opt t-${esc(x.tier)}${x.disabled ? ' off' : ''}" ${attrs(p, who, x)}><span class="c-icon">${esc(x.icon)}</span><span class="ci-opt-l">${esc(String(x.label).replace(/^\S+\s/, ''))} <span class="ct-fee">참가비 ${esc(won(x.fee))}</span><small class="ci-opt-desc">${
        x.disabled ? esc(x.reason) : `🏆 우승 ${esc(won(x.prize))} · 🥈 입상 ${esc(won(x.second))}`
      }</small></span></button>`,
    )
    .join('');
  const w = v.watch;
  const watch = w ? `<button type="button" class="${esc(btnClass)} ct-opt watch" ${attrs(p, who, w)}><span class="c-icon">👀</span><span class="ci-opt-l">구경만 하기<small class="ci-opt-desc">참가비 없이 박수만 쳐요</small></span></button>` : '';
  return `${whoHead(p, who)}<div class="ct-card">${head}<div class="ct-opts" role="group" aria-label="노년 대회">${tiers}${watch}</div></div>`;
}

/**
 * 골동품 경매 (prompt kind `auction`): one lot card per item / treasure (art, 정산 가치 → 낙찰가 range, 명품 premium, a secret
 * appraisal), 🧺 잡동사니 and 🚶 구경.
 */
export function auctionOptionsHtml(p, who, { btnClass = 'ci-opt', won = (n) => `${n}만원`, artFor = () => null } = {}) {
  const v = auctionPrompt(p);
  const lots = [...v.lots, ...(v.junk ? [v.junk] : [])]
    .map((l) => {
      const art = l.kind === 'item' && l.itemId ? artFor('item', l.itemId) : l.kind === 'treasure' && l.treasureId ? artFor('treasure', l.treasureId) : null;
      const range = l.low != null && l.high != null ? `낙찰 ${won(l.low)}~${won(l.high)}` : '';
      const value = l.kind === 'treasure' ? '🔒 감정가 비공개 · 가짜면 헐값' : l.kind === 'junk' ? '집 안 잡동사니' : l.base != null ? `정산 가치 ${won(l.base)}` : '';
      return `<button type="button" class="${esc(btnClass)} au-lot k-${esc(l.kind)}${l.disabled ? ' off' : ''}" ${attrs(p, who, l)}>
        <span class="au-art">${art ? `<img src="${esc(art)}" alt="" decoding="async">` : `<span aria-hidden="true">${esc(l.icon)}</span>`}</span>
        <b class="au-name">${esc(String(l.label).replace(/^\S+\s/, ''))}</b>
        <small class="au-val">${esc(value)}</small>
        ${range ? `<small class="au-range">🔨 ${esc(range)}</small>` : ''}
        ${l.premium ? `<span class="au-prem">💎 명품 프리미엄 ×${esc(l.premium)}</span>` : ''}
      </button>`;
    })
    .join('');
  const lv = v.leave ? `<button type="button" class="${esc(btnClass)} au-leave" ${attrs(p, who, v.leave)}><span class="c-icon">🚶</span><span class="ci-opt-l">구경만 하기<small class="ci-opt-desc">아무것도 팔지 않아요</small></span></button>` : '';
  const hammer = v.hammer?.length ? `<div class="au-hammer-mini" aria-label="망치 룰렛">${v.hammer.map((m, i) => `<i class="${m >= 2 ? 'hi' : m < 1 ? 'lo' : ''}" title="${i + 1} → ×${m}">×${m}</i>`).join('')}</div>` : '';
  return `${whoHead(p, who)}<div class="au-card">${hammer}<div class="au-lots" style="--n:${Math.max(1, v.lots.length + (v.junk ? 1 : 0))}" role="group" aria-label="경매 물건">${lots}</div>${lv}</div>`;
}

/** Option cards of a 노년 역전 prompt (island / islandPick / contest / auction), null for other kinds. */
export function seniorOptionsHtml(p, who, opts = {}) {
  if (p?.kind === 'island') return islandOptionsHtml(p, who, opts);
  if (p?.kind === 'islandPick') return islandPickHtml(p, who, opts);
  if (p?.kind === 'contest') return contestOptionsHtml(p, who, opts);
  if (p?.kind === 'auction') return auctionOptionsHtml(p, who, opts);
  return null;
}

// ---------- result panels ----------

/**
 * The 한방역전섬 number wheel (viewBox 0 0 220 220): ten wedges, the covered numbers gold, the pointer on top. `spin`
 * class + `--rot` (CSS) turns it so the rolled number stops under the pointer.
 */
export function islandWheelHtml(o) {
  const covers = new Set(o?.covers ?? []);
  const roll = Number(o?.roll) || 1;
  const wedges = Array.from({ length: 10 }, (_, i) => {
    const n = i + 1;
    const a0 = ((i - 0.5) * 36 - 90) * (Math.PI / 180);
    const a1 = ((i + 0.5) * 36 - 90) * (Math.PI / 180);
    const p = (a, r) => `${(110 + Math.cos(a) * r).toFixed(1)} ${(110 + Math.sin(a) * r).toFixed(1)}`;
    const mid = (i * 36 - 90) * (Math.PI / 180);
    const fill = covers.has(n) ? (n === roll ? '#ffd23f' : '#ffe58a') : i % 2 ? '#ff8a6b' : '#7cc4ff';
    return `<path d="M110 110 L${p(a0, 100)} A100 100 0 0 1 ${p(a1, 100)} Z" fill="${fill}" stroke="#3d2b52" stroke-width="3"/><text x="${(110 + Math.cos(mid) * 72).toFixed(1)}" y="${(118 + Math.sin(mid) * 72).toFixed(1)}" text-anchor="middle" font-size="22" font-weight="900" fill="#3d2b52" font-family="system-ui,sans-serif">${n}</text>`;
  }).join('');
  const rot = -((roll - 1) * 36) - 360 * 5;
  return `<div class="isl-wheel ${o?.win ? 'win' : 'lose'}${o?.jackpot ? ' jackpot' : ''}${o?.bust ? ' bust' : ''}" style="--rot:${rot}deg"><svg viewBox="0 0 220 220" aria-hidden="true"><g class="w-rot">${wedges}<circle cx="110" cy="110" r="18" fill="#3d2b52"/></g><path d="M110 4 L98 26 L122 26 Z" fill="#e2504c" stroke="#3d2b52" stroke-width="3"/></svg><b class="w-roll" aria-label="결과 ${roll}">${roll}</b></div>`;
}

/** The hammer board of a 경매 result: the ten multipliers, the rolled one lit. */
export function hammerBoardHtml(o, hammer = []) {
  const list = hammer.length ? hammer : [0.5, 0.7, 1, 1, 1.2, 1.2, 1.5, 1.8, 2.2, 3];
  const roll = Number(o?.roll) || 0;
  return `<div class="au-board${o?.big ? ' big' : ''}${o?.fake ? ' fake' : ''}"><span class="au-gavel" aria-hidden="true">🔨</span><span class="au-cells">${list
    .map((m, i) => `<i class="${i + 1 === roll ? 'hit' : ''}${m >= 2 ? ' hi' : m < 1 ? ' lo' : ''}" style="--i:${i}">×${m}</i>`)
    .join('')}</span><b class="au-price">${o?.fake ? '💥 가짜!' : `×${o?.mult ?? 1}`}</b></div>`;
}

/** 노년 대회 trophy / medal for the window. */
export const trophyHtml = (place) => `<div class="ct-trophy p-${place ?? 0}" aria-hidden="true"><span class="ct-glow"></span><span class="ct-cup">${place === 1 ? '🏆' : place === 2 ? '🥈' : '🎗️'}</span></div>`;
