// Markup of 찬스 광장 · 소원 메뉴 · 보물섬 · 아슬아슬 · 보물 카드 (string builders, no DOM; test/client-wishes.test.js; css/wishes.css). Pictures are the
// delivered treasure / card / item art and the 3D emoji pictures; everything else is a UI shape. Used by the cut-in and by the 2D decision
// sheet: the option builders return buttons with `data-choose / data-prompt / data-char`.
//
//   wishOptionsHtml(p, who, {meta, room, btnClass, won, artFor})   passTile | wishPick | expedition → html, null for other kinds
//   prizeHtml(prize) · wishedHtml(wished) · tripHtml(trip)          set pieces of the window
//   thrillSceneHtml(plan, {char})                                   the suspense of 아슬아슬 (wishShow.js moves the needle)
import { esc, nameHtml, won as wonFmt } from '../format.js';
import { portraitHtml } from './chara.js';
import { emojiImg } from './emojiArt.js';
import { appraisalText, expeditionView, passTileView, wishPickView } from '../shared/wishPlay.js';

const attrs = (p, who, o) => `data-choose="${esc(o.id)}" data-prompt="${esc(p.promptId)}" data-char="${esc(who?.id ?? '')}"${o.disabled ? ' disabled' : ''}`;
const whoHead = (p, who) => (who && (p.forCharacterIds?.length > 1 || who.id !== p.charId) ? `<p class="ci-opt-who">${esc(who.name)}의 선택</p>` : '');
const pic = (icon, cls = 'ws-ic') => `<span class="${cls}" aria-hidden="true">${emojiImg(icon, { size: '100%' })}</span>`;
const artHtml = (t, cls = 'ws-art') => (t.art ? `<span class="${cls}"><img src="${esc(t.art)}" alt="" decoding="async"></span>` : pic(t.icon, cls));

/** 「확률」 bar: the lit part is the chance. */
export function meterHtml(chance, label = '이뤄질 확률') {
  if (chance == null) return '';
  return `<span class="ws-meter" role="meter" aria-label="${esc(label)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${chance}"><i style="width:${Math.min(100, chance)}%"></i><b>${esc(label)} ${chance}%</b></span>`;
}

// ---------- 찬스 광장 ----------

/** The stamps over the cards: 「딱 멈춤!」 with the buff every choice brings, 「1등 도착 +n만원」. */
export function passStampsHtml(v) {
  const out = [];
  if (v.exact) out.push(`<span class="ws-stamp exact"><b>딱 멈춤!</b>${v.buff ? `<small>뭘 골라도 ${esc(v.buff.icon ?? '🎪')} ${esc(v.buff.name ?? '버프')}까지</small>` : ''}</span>`);
  if (v.first != null) out.push(`<span class="ws-stamp first"><b>🥇 1등 도착</b>${v.first ? `<small>+${esc(v.first)}</small>` : ''}</span>`);
  return out.length ? `<div class="ws-stamps">${out.join('')}</div>` : '';
}

/** 찬스 광장: a card per choice (picture left, words right), 「그냥 지나가기」 with its buff underneath. */
export function passTileOptionsHtml(p, who, { room = null, btnClass = 'ci-opt', artFor = () => null } = {}) {
  const v = passTileView(p, { room });
  const cards = v.cards
    .map((c) => {
      const jobArt = c.jobId ? artFor('job', c.jobId) : null;
      const offers = (c.offers ?? []).slice(0, 3);
      const named = offers.length > 0 && offers.every((o) => o.name); // picture + name each: the server's 「진열: …」 would tell it twice
      const goods = offers.map((o) => {
        const art = artFor(o.kind === 'item' ? 'item' : 'card', o.id);
        return `<span class="ws-good"><i>${art ? `<img src="${esc(art)}" alt="" decoding="async">` : emojiImg(o.icon ?? '🛍️', { size: '100%' })}</i>${named ? `<span>${esc(o.name)}</span>` : ''}</span>`;
      }).join('');
      const desc = named ? c.brief : c.desc;
      return `<button type="button" class="${esc(btnClass)} ws-card ws-pass k-${esc(c.kind)}" ${attrs(p, who, c)}>${
        jobArt ? `<span class="ws-ic"><img src="${esc(jobArt)}" alt="" decoding="async"></span>` : pic(c.icon)
      }<span class="ws-body"><b class="ws-t">${esc(c.title)}</b>${goods ? `<span class="ws-goods">${goods}</span>` : ''}${desc ? `<small class="ws-d ws-long">${esc(desc)}</small>` : ''}${c.brief ? `<small class="ws-d ws-brief">${esc(c.brief)}</small>` : ''}</span></button>`;
    })
    .join('');
  const o = v.pass;
  const pass = o
    ? `<button type="button" class="${esc(btnClass)} ws-out" ${attrs(p, who, o)}>${pic(o.icon, 'ws-out-ic')}<span class="ws-out-b"><b>${esc(o.title)}</b>${o.desc ? `<small>${esc(o.desc)}</small>` : ''}</span></button>`
    : '';
  return `${whoHead(p, who)}<div class="ws-box ws-plaza" data-n="${v.cards.length}">${passStampsHtml(v)}<div class="ws-grid" role="group" aria-label="찬스 광장">${cards}</div></div>${pass}`;
}

// ---------- 소원 메뉴 ----------

const chip = (icon, text, cls = '') => `<span class="ws-chip ${cls}">${icon ? `${esc(icon)} ` : ''}${esc(text)}</span>`;

/** 무슨 소원을 빌까: 나 / 모두 as cards, the friends' treasures as cards with their holder, 「다음에 빌기」 underneath. */
export function wishPickOptionsHtml(p, who, { meta = null, room = null, btnClass = 'ci-opt', won = wonFmt, artFor = () => null } = {}) {
  const v = wishPickView(p, { meta, room });
  const rows = v.rows
    .map((r) => {
      const gains = r.kind === 'all'
        ? [r.gift ? chip('🎁', `친구 ${r.others ?? ''}명에게 ${won(r.gift)}씩`) : '', chip('🍀', '내 운 +1')]
        : r.kind === 'money'
          ? [r.money ? chip('💰', `+${won(r.money)}`) : '', chip('🍀', '운 +1')]
          : [];
      return `<button type="button" class="${esc(btnClass)} ws-card ws-wish k-${esc(r.kind)}" ${attrs(p, who, r)}>${pic(r.icon)}<span class="ws-body"><b class="ws-t">${esc(r.title)}</b>${
        r.chance != null && r.kind !== 'all' ? meterHtml(r.chance) : ''
      }<span class="ws-chips">${r.cost ? chip('', `시주 ${won(r.cost)}`, 'cost') : ''}${gains.join('')}${r.kind === 'all' ? chip('', '반드시 이뤄져요', 'sure') : ''}</span>${r.disabled ? `<small class="ws-d">${esc(r.desc)}</small>` : ''}</span></button>`;
    })
    .join('');
  const treasures = v.treasures
    .map((t) => {
      const art = t.souvenir ? null : artFor('treasure', t.treasureId);
      const holder = t.holder ? `<span class="ws-holder"><span class="ws-face">${portraitHtml(t.holder, { size: 40, crop: 'face', title: '' })}</span><span>${nameHtml(t.holderName)}의 보물</span></span>` : t.holderName ? `<span class="ws-holder">${nameHtml(t.holderName)}의 보물</span>` : '';
      return `<button type="button" class="${esc(btnClass)} ws-card ws-treasure" ${attrs(p, who, t)}>${artHtml({ ...t, art }, 'ws-art')}<span class="ws-body"><b class="ws-t">${esc(t.name)}</b>${holder}${valueHtml(t, 'ws-d')}${meterHtml(t.chance)}<span class="ws-chips">${
        t.cost ? chip('', `시주 ${won(t.cost)}`, 'cost') : ''
      }</span>${t.disabled ? `<small class="ws-d why">${esc(String(t.desc).split('·').pop().trim())}</small>` : ''}</span></button>`;
    })
    .join('');
  const b = v.back;
  const back = b ? `<button type="button" class="${esc(btnClass)} ws-out" ${attrs(p, who, b)}>${pic(b.icon, 'ws-out-ic')}<span class="ws-out-b"><b>${esc(b.title)}</b>${b.desc ? `<small>${esc(b.desc)}</small>` : ''}</span></button>` : '';
  return `${whoHead(p, who)}<div class="ws-box ws-menu" data-n="${v.rows.length}" data-t="${v.treasures.length}"><div class="ws-grid" role="group" aria-label="소원">${rows}</div>${
    treasures ? `<div class="ws-grid ws-treasures" style="--n:${v.treasures.length}" role="group" aria-label="친구의 보물">${treasures}</div>` : ''
  }</div>${back}`;
}

// ---------- 보물섬 ----------

/** Three places on a path: where the bag was filled, where we stand, what comes next. */
export function pathHtml(path) {
  const word = { done: '지나온 곳', here: '지금 여기', next: '다음', far: '', lost: '여기서 놓쳤어요' };
  return `<ol class="ws-path" aria-label="보물섬">${path
    .map((s) => `<li class="ws-step s-${s.state}"${s.state === 'here' ? ' aria-current="step"' : ''}><span class="ws-step-ic">${emojiImg(s.icon, { size: '100%' })}</span><b>${esc(s.name)}</b>${word[s.state] ? `<small>${esc(word[s.state])}</small>` : ''}</li>`)
    .join('')}</ol>`;
}
/** The bag: the treasures with picture, name and 감정가. */
export function bagHtml(bag, { lost = false, title = '가방' } = {}) {
  if (!bag?.length) return '';
  return `<div class="ws-bag${lost ? ' lost' : ''}"><span class="ws-bag-t">🎒 ${esc(title)}</span><ul>${bag
    .map((t) => {
      const val = appraisalText(t, { short: true }).split(' · ').filter(Boolean).map((x) => `<span>${esc(x)}</span>`).join(' ');
      return `<li>${artHtml(t, 'ws-bag-art')}<span class="ws-bag-b"><b>${esc(t.name)}</b>${val ? `<small class="ws-val ws-d">${val}</small>` : t.souvenir ? '<small>✍️ 사인 기념품</small>' : ''}</span></li>`;
    })
    .join('')}</ul></div>`;
}
/** 보물섬: path + bag, 「더 깊이」 (chance, what a failure costs) and 「돌아가기」. */
export function expeditionOptionsHtml(p, who, { meta = null, btnClass = 'ci-opt', artFor = () => null } = {}) {
  const v = expeditionView(p, { meta });
  const bag = v.bag.map((t) => ({ ...t, art: t.souvenir ? null : artFor('treasure', t.id) }));
  const d = v.deeper;
  const deeper = d
    ? `<button type="button" class="${esc(btnClass)} ws-card ws-go" ${attrs(p, who, d)}>${pic(d.icon)}<span class="ws-body"><b class="ws-t">${esc(d.title)}</b>${meterHtml(d.chance, '성공 확률')}<small class="ws-d ${v.map ? 'safe' : 'risk'}">${v.map ? '🗺️ ' : '⚠️ '}${esc(d.warn)}</small></span></button>`
    : '';
  const h = v.home;
  const home = h ? `<button type="button" class="${esc(btnClass)} ws-card ws-home" ${attrs(p, who, h)}>${pic(h.icon)}<span class="ws-body"><b class="ws-t">${esc(h.title)}</b>${h.desc ? `<small class="ws-d">${esc(h.desc)}</small>` : ''}</span></button>` : '';
  const others = v.others.map((o) => `<button type="button" class="${esc(btnClass)} ws-card" ${attrs(p, who, o)}><span class="ws-body"><b class="ws-t">${esc(o.label ?? o.id)}</b></span></button>`).join('');
  return `${whoHead(p, who)}<div class="ws-box ws-trip">${pathHtml(v.path)}${bagHtml(bag)}<div class="ws-grid" role="group" aria-label="보물섬 탐험">${deeper}${home}${others}</div></div>`;
}

/** Option cards of 찬스 광장 / 소원 메뉴 / 보물섬; null for other kinds. */
export function wishOptionsHtml(p, who, opts = {}) {
  if (p?.kind === 'passTile') return passTileOptionsHtml(p, who, opts);
  if (p?.kind === 'wishPick') return wishPickOptionsHtml(p, who, opts);
  if (p?.kind === 'expedition') return expeditionOptionsHtml(p, who, opts);
  return null;
}

/** 왕하트 ribbon over the options of 새 친구 / 같이 놀기 / 「같이 살자!」. */
export const kingRibbonHtml = (p) => {
  const n = (p?.options ?? []).filter((o) => o.partnerId || o.partner).length;
  const text = p?.kind === 'date' ? '오늘은 전부 무료 · 친밀도 2배' : p?.kind === 'propose' ? '성공 확률이 쑥!' : `${n > 2 ? `친구 후보가 ${n}명 · ` : ''}첫 친밀도 2배`;
  return `<div class="ws-king"><b>💖 왕하트!</b><small>${esc(text)}</small></div>`;
};

// ---------- set pieces of the window ----------

/** 감정가 · 가짜일 확률: two parts that never break inside (they stand in one line or in two). */
function valueHtml(t, cls = '') {
  const part = (o) => appraisalText(t, o).split(' · ').map((x) => `<span>${esc(x)}</span>`).join(' ');
  return appraisalText(t) ? `<small class="ws-val${cls ? ` ${cls} ws-long` : ''}">${part({})}</small>${cls ? `<small class="ws-val ${cls} ws-brief">${part({ short: true })}</small>` : ''}` : '';
}

/** A find: the picture on rays and its name (감정가 and 가짜일 확률 are chips of the cut-in); a souvenir with its friend's face. */
export function prizeHtml(t) {
  const name = t.friend ? `<span class="ws-sign"><span class="ws-face">${portraitHtml(t.friend, { size: 56, crop: 'face', title: '' })}</span><b>${esc(t.name)}</b>${emojiImg('✍️', { size: '1.3em' })}</span>` : `<b>${esc(t.name)}</b>`;
  return `<div class="ws-prize${t.souvenir ? ' souvenir' : ''}"><span class="ws-prize-pic"><i class="ws-rays"></i>${artHtml(t, 'ws-prize-art')}</span><span class="ws-prize-card">${name}</span></div>`;
}

/**
 * 보물 소원: the treasure on its way between the holder (right) and the one who wished (left) — it flies over, bounces off the shield, or stays
 * where it is with some leaves.
 */
export function wishedHtml(w) {
  const t = w.treasure;
  const face = (c) => (c ? `<span class="ws-who"><span class="ws-face">${portraitHtml(c, { size: 60, crop: 'face', title: '' })}</span><b>${nameHtml(c.name)}</b></span>` : '');
  const over = w.result === 'blocked' ? `<span class="ws-shield">${emojiImg('🛡️', { size: '100%' })}</span>` : w.result === 'fail' ? `<span class="ws-leaves">${emojiImg('🍂', { size: '100%' })}${emojiImg('🍂', { size: '100%' })}</span>` : '';
  const way = w.result === 'ok' ? `${face(w.holder)}<i class="ws-arrow" aria-label="에게서"></i>${face(w.wisher)}` : `${face(w.holder)}<span class="ws-keep">${w.result === 'blocked' ? '보물을 지켰어요' : '보물은 그대로'}</span>`;
  return `<div class="ws-wished r-${esc(w.result)}"><span class="ws-wished-pic">${w.result === 'ok' ? '<i class="ws-rays"></i>' : ''}${artHtml({ ...t, art: w.art }, 'ws-wished-art')}${over}</span><span class="ws-prize-card"><b>${esc(t.name)}</b><span class="ws-way">${way}</span></span></div>`;
}

/** 보물섬 outcome: the path and what is (or was) in the bag. */
export function tripHtml(t) {
  const title = { lost: '놓친 보물', home: '챙겨 온 보물', saved: '지켜 낸 보물', found: '가방' }[t.result] ?? '가방';
  return `<div class="ws-trip-res r-${esc(t.result)}">${pathHtml(t.path)}${bagHtml(t.bag, { lost: t.result === 'lost', title })}</div>`;
}

/** 아슬아슬 suspense: who, what, which stat helps, the needle that trembles over the chance bar. */
export function thrillSceneHtml(plan, { char = null } = {}) {
  return `<div class="ws-thrill"><b class="ws-thrill-t">${esc(plan.title)}</b><div class="ws-thrill-m">${char ? `<span class="ws-thrill-f">${portraitHtml(char, { size: 220, crop: 'bust', title: '' })}</span>` : ''}<div class="ws-gauge"><span class="ws-gauge-h">${
    plan.stat ? `<span class="ws-gauge-s" style="--sc:${esc(plan.stat.color)}">${esc(plan.stat.icon)} ${esc(plan.stat.label)}의 힘!</span>` : ''
  }<b>성공 확률 ${plan.percent}%</b></span><span class="ws-gauge-bar" role="meter" aria-label="성공 확률" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${plan.percent}"><i class="ok" style="width:${plan.percent}%"><u>○</u></i><i class="no"><u>×</u></i><em class="ws-needle"></em></span></div></div></div>`;
}
