// Cut-in pictures (html / svg string builders, node-testable): marquee sign boards, reaction marks around a figure, the ○ / × roulette,
// job cards (offer cards + the RANK UP card), the studio set of 「인생 방송국」. What to show = ui/cutinShow.js, layout = css/cutin.css.
// Letters, bulbs, pills and colours come from the shared look kit (css/theme.css `.gx-…`, shared/theme.js).
import { esc, won } from '../format.js';
import { STAT_INFO, jobInfo, rankName, rankSalary, rankStars, requirementList } from '../shared/growth.js';
import { ROULETTE_COLORS, ROUTE_COLORS } from '../shared/theme.js';
import { portraitHtml } from './chara.js';
import { emojiImg } from './emojiArt.js';
import { moneyHtml } from './hudPlate.js';

// ---------- marquee sign ----------

const SIGN_LOOK = {
  gold: ['', ''],
  love: ['pink', 'gold'],
  career: ['blue', 'gold'],
  goal: ['blue', 'gold'],
  era: ['none', ''],
  sad: ['none', 'gloom'],
  soft: ['none', 'sky'],
};
/** 「내 집 마련!」 → ['내 집', '마련!']: cut at the space that leaves the shortest longer half; short or one-word texts stay whole. */
export function halves(text) {
  const t = String(text);
  if ([...t].length < 5) return [t];
  const cuts = [...t.matchAll(/ /g)].map((m) => [t.slice(0, m.index), t.slice(m.index + 1)]);
  const longer = (c) => Math.max([...c[0]].length, [...c[1]].length);
  return cuts.sort((a, b) => longer(a) - longer(b))[0] ?? [t];
}

/** Lettering on a bulb board (gold / love / career / goal) or free giant lettering (era / sad / soft). `sign` = cutinShow.signFor(…). */
export function signHtml(sign, { cls = '' } = {}) {
  if (!sign?.text) return '';
  const [board, tint] = SIGN_LOOK[sign.kind] ?? SIGN_LOOK.gold;
  const n = [...sign.text].length;
  // its two halves: side by side, or one under the other when the column is narrow (cutin2d fit sets `.two`)
  const words = halves(sign.text);
  const word = (t) => `<b class="gx-lettering play${tint ? ` ${tint}` : ''}" data-t="${esc(t)}">${esc(t)}</b>`;
  const letters = words.length > 1 ? `<span class="ci-words">${words.map(word).join('')}</span>` : word(sign.text);
  const sub = sign.sub ? `<small class="ci-sign-sub">${esc(sign.sub)}</small>` : '';
  const inner = board === 'none' ? `${letters}${sub}` : `<span class="gx-sign${board ? ` ${board}` : ''}">${letters}</span>${sub}`;
  return `<div class="ci-sign k-${esc(sign.kind)}${cls ? ` ${esc(cls)}` : ''}" style="--n1:${n};--n2:${Math.max(...words.map((t) => [...t].length))}"${words.length > 1 ? ' data-words="2"' : ''} aria-hidden="true">${inner}</div>`;
}

// ---------- reaction marks (big, drawn, around the head) ----------

const INK = '#3a2f35';
const petal = (rot, k = 1, fill = '#fff100') => `<path d="M0 -9Q${9 * k} -26 0 ${-50 * k}Q${-9 * k} -26 0 -9Z" transform="rotate(${rot})" fill="${fill}" stroke="${INK}" stroke-width="3.4" stroke-linejoin="round"/>`;
const svg = (cls, box, body) => `<svg class="ci-mk ${cls}" viewBox="${box}" aria-hidden="true">${body}</svg>`;
const heart = (x, y, s, rot, fill = '#ff4fa3') =>
  `<g transform="translate(${x} ${y}) rotate(${rot}) scale(${s})"><path d="M0 18C-34 -6 -26 -34 -8 -32C-2 -31 0 -25 0 -23C0 -25 2 -31 8 -32C26 -34 34 -6 0 18Z" fill="${fill}" stroke="${INK}" stroke-width="3.6" stroke-linejoin="round"/><path d="M-14 -22Q-19 -18 -18 -10" fill="none" stroke="#fff" stroke-width="4.4" stroke-linecap="round"/></g>`;
const drop = (x, y, s, rot = 0) =>
  `<g transform="translate(${x} ${y}) rotate(${rot}) scale(${s})"><path d="M0 -26C10 -8 16 0 16 10A16 16 0 0 1 -16 10C-16 0 -10 -8 0 -26Z" fill="#7fd4ff" stroke="${INK}" stroke-width="3.4" stroke-linejoin="round"/><path d="M-7 8Q-7 15 -1 17" fill="none" stroke="#fff" stroke-width="3.6" stroke-linecap="round"/></g>`;

const MARKS = {
  joy: () => svg('l', '-60 -64 90 90', petal(-62, 0.86) + petal(-28) + petal(6, 0.8)) + svg('r', '-30 -64 90 90', petal(62, 0.86) + petal(28) + petal(-6, 0.8)),
  love: () => svg('heart h1', '-40 -48 80 80', heart(0, 0, 1, 10)) + svg('heart h2', '-40 -48 80 80', heart(0, 0, 0.74, -14, '#ff86c4')) + svg('heart h3', '-40 -48 80 80', heart(0, 0, 0.6, 16, '#ff6bb5')),
  cry: () => svg('tears tl', '-60 -46 92 100', drop(-14, 0, 0.9, 38) + drop(-38, 26, 0.7, 48)) + svg('tears tr', '-32 -46 92 100', drop(14, 0, 0.9, -38) + drop(38, 26, 0.7, -48)),
  sweat: () => svg('drop', '-34 -44 80 90', drop(0, 0, 1.1, 14) + drop(28, 26, 0.58, 18)),
  shock: () => svg('l', '-60 -64 90 90', petal(-70, 0.9, '#8fd8ff') + petal(-36, 1.06, '#8fd8ff') + petal(-4, 0.86, '#8fd8ff')) + svg('r', '-30 -64 90 90', petal(70, 0.9, '#8fd8ff') + petal(36, 1.06, '#8fd8ff') + petal(4, 0.86, '#8fd8ff')),
  angry: () => svg('vein', '-44 -44 88 88', `<g fill="none" stroke="${INK}" stroke-width="15" stroke-linecap="round"><path d="M-30 -10Q-10 -10 -10 -30M10 -30Q10 -10 30 -10M-30 10Q-10 10 -10 30M10 30Q10 10 30 10"/></g><g fill="none" stroke="#ff3b30" stroke-width="8.6" stroke-linecap="round"><path d="M-30 -10Q-10 -10 -10 -30M10 -30Q10 -10 30 -10M-30 10Q-10 10 -10 30M10 30Q10 10 30 10"/></g>`),
  shy: () => svg('heart h1', '-40 -48 80 80', heart(0, 0, 0.62, 12, '#ff86c4')) + svg('l soft', '-60 -64 90 90', petal(-48, 0.5) + petal(-16, 0.56)),
  wave: () => svg('note', '-34 -44 72 84', `<g fill="#ffb400" stroke="${INK}" stroke-width="3.4" stroke-linejoin="round"><path d="M-8 20V-30L22 -36V12"  fill="none" stroke-width="10"/><path d="M-8 20V-30L22 -36V12" fill="none" stroke="#ffb400" stroke-width="4.4"/><ellipse cx="-15" cy="21" rx="12" ry="9.4"/><ellipse cx="15" cy="13" rx="12" ry="9.4"/></g>`),
};
/** Marks for an emotion (joy love cry sweat shock angry shy); `''` for neutral. Placed by css around the head of `.ci-slot`. */
export const marksHtml = (emotion) => (MARKS[emotion] ? `<span class="ci-marks m-${emotion}" aria-hidden="true">${MARKS[emotion]()}</span>` : '');

/** Window-wide mood: blue gloom lines from the top (bad news), sun rays (big wins). */
export function moodHtml(kind) {
  if (kind === 'gloom') {
    const lines = Array.from({ length: 26 }, (_, i) => {
      const x = 12 + i * 39 + ((i * 37) % 17);
      return `<path d="M${x} -10V${70 + ((i * 53) % 120)}" stroke-width="${5 + ((i * 7) % 6)}"/>`;
    }).join('');
    return `<svg class="ci-mood gloom" viewBox="0 0 1024 300" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="cig" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2a2a78" stop-opacity=".78"/><stop offset="1" stop-color="#2a2a78" stop-opacity="0"/></linearGradient></defs><rect width="1024" height="230" fill="url(#cig)"/><g stroke="#20205c" stroke-opacity=".6" stroke-linecap="round">${lines}</g></svg>`;
  }
  if (kind === 'rays') return '<span class="ci-mood rays" aria-hidden="true"></span>';
  return '';
}

// ---------- ○ / × roulette ----------

const SEG_NO = ['#6f6690', '#5c5480'];
/** Ring colour of a segment: bright rainbow for ◎ / ○, muted violet for ×. */
const segColor = (id, i) => (id === 'no' ? SEG_NO[i % 2] : ROULETTE_COLORS[i % ROULETTE_COLORS.length]);
const polar = (deg, r) => [Math.sin((deg * Math.PI) / 180) * r, -Math.cos((deg * Math.PI) / 180) * r].map((v) => Math.round(v * 10) / 10);

/** Rotation (deg) that brings segment `i` of `n` under the ball at the bottom, after `turns` full turns; ± a little inside the segment. */
export function wheelStop(i, n, { turns = 4, jitter = 0 } = {}) {
  const seg = 360 / n;
  return 360 * turns + 180 - i * seg + jitter * seg * 0.32;
}
/** Segment under the ball for a rotation. */
export function wheelIndex(rot, n) {
  const seg = 360 / n;
  return ((Math.round((180 - rot) / seg) % n) + n) % n;
}

/** The wheel (rotate `.cw-ring`): white disc, ring with ◎ ○ × on every segment, black ticks, knob, the ball at the bottom. */
export function chanceWheelSvg(plan) {
  const n = plan.segs.length;
  const seg = 360 / n;
  const R = 184;
  const r = 128;
  const parts = plan.segs
    .map((id, i) => {
      const [a0, a1] = [i * seg - seg / 2, i * seg + seg / 2];
      const [x0, y0] = polar(a0, R);
      const [x1, y1] = polar(a1, R);
      const [x2, y2] = polar(a1, r);
      const [x3, y3] = polar(a0, r);
      const [gx, gy] = polar(i * seg, (R + r) / 2);
      const n10 = i + 1;
      const mark = plan.nums
        ? `<text y="15" text-anchor="middle" font-family="var(--font-impact)" font-size="42" fill="${id === 'no' ? '#a79fc4' : '#fff'}"${id === 'no' ? '' : ' stroke="#2b2328" stroke-width="7" paint-order="stroke" stroke-linejoin="round"'}>${n10}</text>${n10 === 6 || n10 === 9 ? `<path d="M-9 21H9" stroke="${id === 'no' ? '#a79fc4' : '#fff'}" stroke-width="4" stroke-linecap="round"/>` : ''}`
        : id === 'no'
          ? '<path d="M-11 -11L11 11M11 -11L-11 11" stroke="#ff9d9d" stroke-width="8" stroke-linecap="round"/>'
          : `<circle r="14" fill="none" stroke="#fff" stroke-width="7"/>${id === 'best' ? '<circle r="5.4" fill="#fff"/>' : ''}`;
      return `<path d="M${x0} ${y0}A${R} ${R} 0 0 1 ${x1} ${y1}L${x2} ${y2}A${r} ${r} 0 0 0 ${x3} ${y3}Z" fill="${segColor(id, i)}"/><g transform="translate(${gx} ${gy}) rotate(${i * seg})">${mark}</g>`;
    })
    .join('');
  const ticks = plan.segs.map((_, i) => `<path d="M-5 -112L5 -112L2.6 -58A2.6 2.6 0 0 1 -2.6 -58Z" transform="rotate(${i * seg + seg / 2})" fill="#3a3340"/>`).join('');
  const posts = plan.segs.map((_, i) => `<circle cx="${polar(i * seg + seg / 2, 190)[0]}" cy="${polar(i * seg + seg / 2, 190)[1]}" r="6.5" fill="#fff" stroke="#b9b2c4" stroke-width="2"/>`).join('');
  const knob = Array.from({ length: 12 }, (_, i) => {
    const [ax, ay] = polar(i * 30 - 15, 46);
    const [bx, by] = polar(i * 30 + 15, 46);
    return `<path d="M0 0L${ax} ${ay}L${bx} ${by}Z" fill="${['#ffffff', '#ece9f2', '#d9d5e2', '#c9c4d4'][Math.min(3, Math.abs(((i + 2) % 12) - 6) >> 1)]}"/>`;
  }).join('');
  return `<svg class="cw-svg" viewBox="-212 -212 424 470" aria-hidden="true"><ellipse cx="0" cy="22" rx="198" ry="194" fill="rgba(20,10,30,.28)"/><g class="cw-ring"><circle r="198" fill="#fff"/><circle r="198" fill="none" stroke="#d8d3e2" stroke-width="3"/>${parts}<circle r="128" fill="#fff"/>${ticks}${posts}</g><circle r="50" fill="#fff" stroke="#d5d0de" stroke-width="3"/>${knob}<circle r="24" fill="#fff" stroke="#dcd7e6" stroke-width="2"/><path d="M0 184V214" stroke="#b9b2c4" stroke-width="9" stroke-linecap="round"/><ellipse class="cw-ball" cx="0" cy="226" rx="21" ry="24" fill="#fff" stroke="#b9b2c4" stroke-width="4"/><ellipse cx="-6" cy="218" rx="6" ry="7" fill="#fff" stroke="none"/></svg>`;
}

/** Whole roulette scene: title + percent on top, the ten outcomes as a list, the wheel. The current row gets `.on` while it spins. */
export function chanceHtml(plan) {
  const rows = plan.rows
    .map((r) => `<li class="cw-row k-${r.cls}"><i>${r.mark}</i><span>${esc(r.label)}</span></li>`)
    .join('');
  return `<div class="ci-wheel${plan.nums ? ' nums' : ''}" data-outcome="${plan.outcome}"><div class="cw-head">${emojiImg(plan.icon, { size: '1.5em' })}<b>${esc(plan.title)}</b><span class="cw-pct">${esc(plan.percent)}</span></div><ol class="cw-list" aria-hidden="true">${rows}</ol><div class="cw-disc">${chanceWheelSvg(plan)}</div></div>`;
}

// ---------- jobs ----------

const statGoal = (info) => (info?.rankUp?.stat && STAT_INFO[info.rankUp.stat] ? `${STAT_INFO[info.rankUp.stat].icon} ${STAT_INFO[info.rankUp.stat].label}` : '');

/** Big job card (취업 / 승진 / 숨은 직업): figure, job, rank title, salary, what the next rank wants. */
export function jobCardHtml(character, { jobId, rank = 1, jobs = null, art = null, color = null } = {}) {
  const info = jobInfo(jobId, jobs);
  if (!character || !info) return '';
  const c = { main: '#5236ff', dark: '#2f1bb0', light: '#d9d3ff', ...(color ?? {}) };
  const max = Math.max(info.maxRank, rank);
  const title = rankName(info, rank) || info.name; // (some ranks are named like the job itself)
  const pay = rankSalary(info, rank);
  const next = rank < max ? rankName(info, rank + 1) : '';
  const merit = info.rankUp?.merit && !(Number(info.rankUp?.meritFrom) > rank + 1);
  return `<div class="ci-job" style="--pc:${esc(c.main)}"><span class="cj-fig">${portraitHtml(character, { size: 190, crop: 'full' })}</span><span class="cj-ic">${art ? `<img src="${esc(art)}" alt="">` : emojiImg(info.icon, { size: '100%' })}</span><span class="cj-head">${title !== info.name ? `<small>${esc(info.name)}</small>` : ''}<b>${esc(title)}</b></span><span class="cj-stars" aria-label="랭크 ${rank}/${max}">${esc(rankStars(rank, max))}</span>${
    pay != null ? `<span class="cj-pay"><i>${info.partTime ? '일당' : '월급'}</i>${moneyHtml(pay)}</span>` : ''
  }<span class="cj-next">${next ? `<i>다음 랭크 ▶ <b>${esc(next)}</b></i><span>${[statGoal(info) ? `${statGoal(info)}이 높을수록 유리해요` : '', merit ? '🏅 공적 카드가 필요해요' : ''].filter(Boolean).map((t) => `<span class="nw">${esc(t)}</span>`).join(' ')}</span>` : '<i>⭐ 최고 랭크예요!</i>'}</span></div>`;
}

/** 인생 갈림길: the three roads as cards in their lane colours (`meta.board.routes` icon, the option's own words). */
export function routeOptionsHtml(p, who, { meta = null, btnClass = 'ci-opt' } = {}) {
  const attrs = (o) => `data-choose="${esc(o.id)}" data-prompt="${esc(p.promptId ?? '')}" data-char="${esc(who?.id ?? '')}"${o.disabled ? ' disabled' : ''}`;
  return `<div class="route-grid" style="--n:${p.options.length}">${p.options
    .map((o) => {
      const color = ROUTE_COLORS[o.id];
      return `<button type="button" class="${btnClass} route-card" ${attrs(o)}${color ? ` style="--rc:${color}"` : ''}><span class="rc-ic">${emojiImg(meta?.board?.routes?.[o.id]?.icon ?? o.icon, { size: '100%' })}</span><b class="rc-name">${esc(o.label ?? o.id).replaceAll('·', '\u2060·\u200B')}</b>${o.desc ? `<small class="ci-opt-desc">${esc(o.desc)}</small>` : ''}</button>`;
    })
    .join('')}</div>`;
}

/** Job offers as cards: art, name, first salary, requirement badges, description. `null` when no option is a job. */
export function jobOptionsHtml(p, who, { jobs = null, cards = null, artFor = () => null, btnClass = 'ci-opt' } = {}) {
  const jobOf = (o) => jobInfo(o.jobId ?? (p.kind === 'jobOffer' ? o.id : p.kind === 'hiddenJobOffer' && o.id === 'accept' ? p.context?.jobId : null), jobs);
  const opts = (p.options ?? []).map((o) => ({ o, info: jobOf(o) }));
  if (!opts.some((x) => x.info)) return null;
  const attrs = (o) => `data-choose="${esc(o.id)}" data-prompt="${esc(p.promptId)}" data-char="${esc(who.id)}"${o.disabled ? ' disabled' : ''}`;
  const list = opts.filter((x) => x.info);
  const rest = opts.filter((x) => !x.info);
  return `<div class="job-grid" style="--n:${list.length}">${list
    .map(({ o, info }) => {
      const art = artFor('job', info.id);
      const reqs = requirementList(o.requires ?? info.requires, { character: who, cards });
      const full = String(o.desc ?? '').replace(/\s*·\s*첫 월급[^·]*/g, '').trim();
      const risk = /\s*·\s*부상 위험$/.test(full);
      const desc = full.replace(/\s*·\s*부상 위험$/, '');
      return `<button type="button" class="${btnClass} job-card" ${attrs(o)}><span class="jc-art">${art ? `<img src="${esc(art)}" alt="" decoding="async">` : emojiImg(info.icon, { size: '100%' })}</span><b class="jc-name">${esc(p.kind === 'hiddenJobOffer' ? info.name : o.label ?? info.name)}</b><span class="jc-pay"><i>첫 월급</i><b>${esc(won(rankSalary(info, 1) ?? 0))}</b></span>${
        reqs.length ? `<span class="ci-opt-badges">${reqs.map((r) => `<span class="ci-opt-badge${r.ok === false ? ' miss' : ''}${r.kind === 'card' ? ' req-card' : ''}">${r.ok === false ? '✗ ' : ''}${esc(r.text)}</span>`).join('')}</span>` : ''
      }${desc ? `<small class="ci-opt-desc">${esc(desc)}</small>` : ''}${risk ? `<small class="ci-opt-desc jc-risk">${emojiImg('🤕', { size: '1.2em' })} 부상 위험</small>` : ''}</button>`;
    })
    .join('')}</div>${rest.length ? `<div class="ci-opt-list tail">${rest.map(({ o }) => `<button type="button" class="${btnClass} slim" ${attrs(o)}><span class="ci-opt-l">${esc(o.label ?? o.id)}</span></button>`).join('')}</div>` : ''}`;
}

// ---------- studio set (인생 방송국) ----------

/** Coloured light beams (css) and the monitor with the topic over the studio picture. `topic` = {title, sub?, icon?, html?}. */
export function studioSetHtml(topic = {}) {
  const beams = [8, 26, 74, 92].map((x, i) => `<i class="cs-beam" style="--x:${x}%;--r:${[20, 8, -8, -20][i]}deg;--c:${['#ffe45c', '#ff8fd0', '#7fd4ff', '#9bffb0'][i]};--d:${i * 0.7}s"></i>`).join('');
  return `<div class="cs-beams" aria-hidden="true">${beams}</div><div class="cs-monitor${topic.html ? ' has-html' : ''}"><span class="cs-live">● 생방송</span>${topic.html ?? `<b>${topic.icon ? emojiImg(topic.icon, { size: '1.25em' }) : ''}<span>${esc(topic.title ?? '인생 방송국')}</span></b>${topic.sub ? `<small>${esc(topic.sub)}</small>` : ''}`}</div>`;
}
/** 「인생 방송국」 desk front (in front of the dogs' feet). */
export const studioDeskHtml = () => `<div class="cs-desk" aria-hidden="true"><b>${emojiImg('📺', { size: '1.2em' })}인생 방송국</b></div>`;

// ---------- era title card ----------

/** A new era opens: the picture of that time (`bg` url, else the tone pattern) under a colour wash and sun rays, three big things, the characters, giant lettering. `card` = cutinShow.eraIntro(…). */
export function eraCardHtml(card, { figures = '', bg = null } = {}) {
  const [c0, c1] = card.wash;
  const things = card.things.map((e, i) => `<span class="ce-thing t${i + 1}" style="--i:${i}">${emojiImg(e, { size: '100%' })}</span>`).join('');
  return `<div class="ci-eracard${bg ? '' : ' plain'}" style="--s0:${c0};--s1:${c1}">${bg ? `<img class="ce-bg" src="${esc(bg)}" alt="">` : ''}<span class="ce-wash"></span><span class="gx-rays"></span>${things}<div class="ce-cast">${figures}</div><div class="ce-title"><b class="gx-lettering play" data-t="${esc(card.text)}">${esc(card.text)}</b><small>${esc(card.sub ?? '')}</small></div></div>`;
}
