// 세계 설정 art (string builders, no DOM; node-tested in test/client-world.test.js): the 요괴 of 토벌 (delivered pictures facing
// left = towards the character on the cut-in stage), the hunt battle card and the 풀뽑기 field card (cut-in options and the
// 2D decision sheet), the 쿠지 box / tickets, the 검정 stamp + grade badge.
import { esc } from '../format.js';
import { stripIcon } from '../shared/submaps.js';
import { KUJI_RANKS, huntPrompt, monsterInfo, weedGrade, weedPrompt, WEED_MAX } from '../shared/worldPlay.js';

const LINE = '#3d2b52';
const sw = (w = 5) => `stroke="${LINE}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"`;

/** A 요괴's picture (`art` url, see worldPlay `monsterArt`), else its emoji on a card. `mood` = a CSS class for the entrance. */
export function monsterArtHtml(id, { art = null, mood = 'idle', cls = '', name = '', icon = null } = {}) {
  return art
    ? `<span class="monster-art img mood-${esc(mood)} ${esc(cls)}"><img src="${esc(art)}" alt="${esc(name)}" decoding="async"></span>`
    : `<span class="monster-art emo mood-${esc(mood)} ${esc(cls)}" role="img" aria-label="${esc(name)}"><i>${esc(icon ?? monsterInfo(id).icon)}</i></span>`;
}

/** ★★☆☆ danger of a monster power (1..4). */
export const powerStars = (power) => '★'.repeat(Math.max(1, Math.min(4, power))) + '☆'.repeat(4 - Math.max(1, Math.min(4, power)));

const chanceMeter = (chance, label = '성공 확률') =>
  chance != null
    ? `<span class="sm-chance" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${chance}" aria-label="${esc(label)}"><i style="width:${Math.min(100, chance)}%"></i><b>${chance}%</b></span>`
    : '';
const attrs = (p, who, o) => `data-choose="${esc(o.id)}" data-prompt="${esc(p.promptId)}" data-char="${esc(who?.id ?? '')}"${o.disabled ? ' disabled' : ''}`;
const whoHead = (p, who) => (who && (p.forCharacterIds?.length > 1 || who.id !== p.charId) ? `<p class="ci-opt-who">${esc(who.name)}의 선택</p>` : '');

/**
 * 토벌 battle card (prompt kind `hunt`): the 요괴 (art + name + ★ danger; `art: false` in the cut-in, whose window shows it),
 * ⚔️ the way to face it (chance meter, reward range, 🔱 / 🛡️ badges) and 🏃 the way to get away, both named by its story.
 */
export function huntOptionsHtml(p, who, { meta = null, btnClass = 'ci-opt', won = (n) => `${n}만원`, art = true, artFor = () => null } = {}) {
  const v = huntPrompt(p, { meta });
  const m = v.monster;
  const foe = `<div class="hw-foe${art ? '' : ' mini'} danger-${esc(v.danger)}">${art ? monsterArtHtml(m.id, { art: artFor('monster', m.id), name: m.name, icon: m.icon, cls: 'hw-foe-art' }) : ''}<span class="hw-foe-txt"><b>${esc(m.name)}</b><small class="hw-stars" title="위험도">위험도 ${powerStars(m.power)}</small></span></div>`;
  const f = v.fight;
  const fight = f
    ? `<button type="button" class="${esc(btnClass)} hw-opt fight" ${attrs(p, who, f)}><span class="hw-ic" aria-hidden="true">⚔️</span><span class="hw-body"><b>${esc(stripIcon(f.label, '⚔️'))}</b>${chanceMeter(f.chance)}${
        f.reward ? `<small class="hw-reward">💰 성공하면 ${esc(won(f.reward[0]))}~${esc(won(f.reward[1]))}</small>` : ''
      }${f.badges.length ? `<span class="hw-badges">${f.badges.map((b) => `<span class="hw-badge">${esc(b.text)}</span>`).join('')}</span>` : ''}${f.disabled && f.desc ? `<small class="sm-desc">${esc(f.desc)}</small>` : ''}</span></button>`
    : '';
  const r = v.run;
  const run = r ? `<button type="button" class="${esc(btnClass)} hw-opt run" ${attrs(p, who, r)}><span class="hw-ic" aria-hidden="true">🏃</span><span class="hw-body"><b>${esc(stripIcon(r.label, '🏃'))}</b><small class="sm-desc">${esc(r.desc || '아무 일 없이 빠져나가요')}</small></span></button>` : '';
  const others = v.others.map((o) => `<button type="button" class="${esc(btnClass)} hw-opt" ${attrs(p, who, o)}><span class="hw-body"><b>${esc(o.label ?? o.id)}</b>${o.desc ? `<small class="sm-desc">${esc(o.desc)}</small>` : ''}</span></button>`).join('');
  return `${whoHead(p, who)}<div class="hw-card">${foe}<div class="hw-opts" role="group" aria-label="토벌">${fight}${run}${others}</div></div>`;
}

/** 풀뽑기 검정 ladder: 5급 … 1급 dots (passed = filled). */
export function gradeLadderHtml(level) {
  return `<span class="wd-ladder" aria-label="풀뽑기 검정 ${esc(weedGrade(level))}">${[1, 2, 3, 4, 5]
    .map((l) => `<i class="${l <= level ? 'on' : ''}${l === level + 1 ? ' next' : ''}" title="${WEED_MAX + 1 - l}급">${WEED_MAX + 1 - l}</i>`)
    .join('')}</span>`;
}

/** 풀뽑기 field card (prompt kind `weed`): current grade + ladder, 「🌿 일하기 (+n만원)」 and 「📝 n급 검정 응시」 (chance, fee). */
export function weedOptionsHtml(p, who, { btnClass = 'ci-opt', won = (n) => `${n}만원` } = {}) {
  const v = weedPrompt(p);
  const head = `<div class="wd-head"><span class="wd-cur">🌿 지금 자격: <b>${esc(v.grade)}</b></span>${gradeLadderHtml(v.level)}</div>`;
  const w = v.work;
  const work = w
    ? `<button type="button" class="${esc(btnClass)} wd-opt work" ${attrs(p, who, w)}><span class="hw-ic" aria-hidden="true">🌿</span><span class="hw-body"><b>풀뽑기 일하기${w.amount ? ` (+${esc(won(w.amount))})` : ''}</b><small class="sm-desc">${esc(w.desc || '풀을 쏙쏙 뽑고 보수를 받아요')}</small></span></button>`
    : '';
  const x = v.exam;
  const exam = x
    ? `<button type="button" class="${esc(btnClass)} wd-opt exam" ${attrs(p, who, x)}><span class="hw-ic" aria-hidden="true">📝</span><span class="hw-body"><b>${v.maxed ? '검정 응시' : `${esc(x.grade)} 검정 응시`}</b>${v.maxed ? '' : chanceMeter(x.chance, '합격 확률')}${
        v.maxed ? '' : `<small class="wd-fee">${x.free ? '🆓 응시료 무료 (부모님 찬스)' : `💸 응시료 ${esc(won(x.fee))}`}</small>`
      }${x.disabled && x.reason ? `<small class="sm-desc wd-why">${esc(x.reason)}</small>` : ''}</span></button>`
    : '';
  const others = v.others.map((o) => `<button type="button" class="${esc(btnClass)} wd-opt" ${attrs(p, who, o)}><span class="hw-body"><b>${esc(o.label ?? o.id)}</b></span></button>`).join('');
  return `${whoHead(p, who)}<div class="wd-card">${head}<div class="hw-opts" role="group" aria-label="풀뽑기 검정소">${work}${exam}${others}</div></div>`;
}

/** Option cards of a 세계 설정 prompt (hunt / weed), null for other kinds. */
export function worldOptionsHtml(p, who, opts = {}) {
  if (p?.kind === 'hunt') return huntOptionsHtml(p, who, opts);
  if (p?.kind === 'weed') return weedOptionsHtml(p, who, opts);
  return null;
}

/** 검정 stamp: the grade with 「합격!」 (red ring) / 「불합격…」 (grey). */
export function passStampHtml(pass, { grade = '' } = {}) {
  return `<span class="wd-stamp ${pass ? 'pass' : 'fail'}" aria-hidden="true">${grade ? `<b>${esc(grade)}</b>` : ''}<small>${pass ? '합격!' : '불합격…'}</small></span>`;
}

/** The kuji ticket box (viewBox 0 0 220 170): a red box with a hand hole and a 「쿠지」 label. */
export function kujiBoxSvg() {
  return `<svg class="kuji-box-svg" viewBox="0 0 220 170" aria-hidden="true"><ellipse cx="110" cy="162" rx="96" ry="7" fill="#000" opacity=".15"/>
    <path d="M24 56 L196 56 L188 158 L32 158 Z" fill="#e2504c" ${sw()}/><path d="M24 56 L50 26 L170 26 L196 56 Z" fill="#ff7a6e" ${sw()}/>
    <ellipse cx="110" cy="40" rx="30" ry="9" fill="#5a1f2b" ${sw(4)}/>
    ${[[70, 34, -18], [146, 30, 14], [96, 22, 6]].map(([x, y, r]) => `<rect x="${x - 9}" y="${y - 14}" width="18" height="22" rx="3" fill="#fff4d6" ${sw(3)} transform="rotate(${r} ${x} ${y})"/>`).join('')}
    <rect x="56" y="84" width="108" height="46" rx="12" fill="#fff4d6" ${sw(4)}/><text x="110" y="118" text-anchor="middle" font-size="30" font-weight="900" fill="#e2504c" font-family="system-ui,sans-serif">쿠지</text>
    ${[40, 180].map((x) => `<circle cx="${x}" cy="108" r="7" fill="#ffd23f" ${sw(3)}/>`).join('')}</svg>`;
}

/**
 * One drawn ticket (flip card): back = folded ticket, front = the rank (1등 … 꽝) with its icon. `delay` (ms) staggers the peel.
 */
export function kujiTicketHtml(row, { delay = 0 } = {}) {
  const r = KUJI_RANKS[row?.rank] ?? KUJI_RANKS[5];
  return `<span class="kuji-ticket rank-${esc(row?.rank ?? 5)}${row?.jackpot ? ' jackpot' : ''}${row?.won ? ' won' : ''}" style="--d:${Math.max(0, Math.round(delay))}ms;--kc:${esc(row?.color ?? r.color)}"><span class="kt-in"><span class="kt-back">🎟️</span><span class="kt-front"><i>${esc(row?.icon ?? r.icon)}</i><b>${esc(row?.label ?? r.label)}</b></span></span></span>`;
}

/** Big 1등 prize (the plush) for the window: 🧸 + ✨. */
export const kujiPlushHtml = (title = '커다란 치이카와 인형') => `<div class="kuji-plush" aria-hidden="true"><span class="kp-glow"></span><span class="kp-toy">🧸</span><b class="kp-name">${esc(title)}</b></div>`;
