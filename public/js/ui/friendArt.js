// Friends, duels, 리모델링 — html of their decisions and of the boards inside the cut-in window (string builders, node-tested in
// test/client-friends.test.js; look: css/friends.css). Every figure stands in its own cell with its name and result under it: nothing lies
// over a face. Pictures are the delivered art, the emoji pictures and UI shapes (ladder lines, photo frame, curtain).
//
//   friendOptionsHtml(p, who, {characters, btnClass, won})   friendPick / friendAll (cut-in window and the 2D sheet), null for other kinds
//   remodelOptionsHtml(p, who, {btnClass, won})              works with outcome bars
//   syncVoters(root, p)                                      「누가 골랐나」 of an open shared question
//   friendBoardHtml(view, {colorOf, seed}) · duelBoardHtml(view, {colorOf}) · remodelBoardHtml(view, {char, art, house})
//   mountFigures(root, characters)                           fills `.fb-fig[data-fig]` with the living figures (DOM)
import { esc, nameHtml, won as wonFmt } from '../format.js';
import { STAT_INFO } from '../shared/growth.js';
import { friendOptions, ladderPlan, remodelOptions, splitIcon } from '../shared/friendPlay.js';
import { charaSvg, portraitHtml, renderCutinFigure } from './chara.js';
import { emojiImg, emojify } from './emojiArt.js';

const attrs = (p, who, o, off = false) => `data-choose="${esc(o.id)}" data-prompt="${esc(p?.promptId ?? '')}" data-char="${esc(who?.id ?? '')}"${off ? ' disabled' : ''}`;
const signed = (n, won) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${won(Math.abs(n))}`;
const vars = (c) => (c ? ` style="--pc:${esc(c.main)};--pc-l:${esc(c.light)};--pc-d:${esc(c.dark)}"` : '');

// ---------- decisions ----------

/** A plain option in the look of the caller: cut-in pill or button of the sheet. */
function plainHtml(p, who, o, btnClass, cls = '') {
  const { icon, title } = splitIcon(o.label);
  const pic = o.icon || icon;
  return `<button type="button" class="${btnClass} pill ${cls}${o.desc ? ' has-desc' : ''}${o.disabled ? ' off' : ''}" ${attrs(p, who, o, !!o.disabled)}>${pic ? `<span class="c-icon">${emojiImg(pic, { size: '1.35em' })}</span>` : ''}<span class="ci-opt-l">${esc(title || o.label)}</span>${o.desc ? `<small class="ci-opt-desc">${esc(o.desc)}</small>` : ''}</button>`;
}

/** 「누가 골랐나」: a face per asked character, ✔ once it has answered (never what). */
function votersHtml(rows) {
  if (!rows.length) return '';
  const left = rows.filter((r) => !r.done).length;
  return `<p class="fv" data-fv><span class="fv-t">${left ? `${left}명 고르는 중` : '모두 골랐어요!'}</span>${rows
    .map((r) => `<span class="fv-c${r.done ? ' done' : ''}" data-fv-id="${esc(r.id)}" title="${esc(r.char.name)}"><i class="fv-f">${portraitHtml(r.char, { size: 34 })}</i><i class="fv-k" aria-label="${r.done ? '골랐어요' : '고르는 중'}">${r.done ? '✔' : '…'}</i></span>`)
    .join('')}</p>`;
}

/** Answers that came in while the question is open: only the marks change (the buttons stay under the finger). */
export function syncVoters(root, p) {
  const host = root?.querySelector?.('[data-fv]');
  if (!host) return;
  const done = new Set(p?.answered ?? []);
  let left = 0;
  for (const el of host.querySelectorAll('[data-fv-id]')) {
    const on = done.has(el.dataset.fvId);
    if (!on) left++;
    if (el.classList.contains('done') === on) continue;
    el.classList.toggle('done', on);
    const k = el.querySelector('.fv-k');
    k.textContent = on ? '✔' : '…';
    k.setAttribute('aria-label', on ? '골랐어요' : '고르는 중');
  }
  host.querySelector('.fv-t').textContent = left ? `${left}명 고르는 중` : '모두 골랐어요!';
}

/** Columns of the faces: wide / upright (--c / --cp). */
const gridCols = (n) => `--c:${n > 4 ? Math.ceil(n / 2) : n};--cp:${n === 4 ? 2 : Math.min(n, n > 6 ? 4 : 3)}`;

/** friendPick (고마운 친구, 병문안) and friendAll (칭찬 릴레이 = faces, 다 같이 여행 = two answers); null for other kinds. */
export function friendOptionsHtml(p, who, { characters = [], btnClass = 'ci-opt' } = {}) {
  if (p?.kind !== 'friendPick' && p?.kind !== 'friendAll') return null;
  const v = friendOptions(p, who, characters);
  const n = v.cards.length;
  const cards = v.cards
    .map(
      (c) => `<button type="button" class="${btnClass} friend-item${c.off ? ' off' : ''}${c.self ? ' self' : ''}" ${attrs(p, who, c.option, c.off)}><span class="fi-pic">${portraitHtml(c.char, { size: 120, crop: 'bust' })}</span><b class="fi-name">${nameHtml(c.name)}</b>${
        c.off && c.reason ? `<small class="fi-off">${esc(c.reason)}</small>` : c.desc ? `<small class="fi-desc">${c.desc.split(' · ').map((t) => `<span>${esc(t)}</span>`).join('')}</small>` : ''
      }</button>`,
    )
    .join('');
  const extra = v.extra.map((o) => plainHtml(p, who, o, btnClass, n ? 'friend-any' : `trip-${esc(o.id)}`)).join('');
  return `${votersHtml(v.voters)}${n ? `<div class="friend-grid" style="${gridCols(n)}">${cards}</div>` : ''}${extra ? (n ? extra : `<div class="ci-opt-list trip-opts">${extra}</div>`) : ''}`;
}

const SEG_WORD = { up: '집값', same: '그대로', down: '집값' };
/** Outcome bar: one segment per possible end, as wide as its chance. */
export function outcomeBarHtml(segs, { won = wonFmt } = {}) {
  return `<span class="rm-bar" role="img" aria-label="${esc(segs.map((s) => `${s.pct}% ${s.kind === 'same' ? '그대로' : `집값 ${signed(s.amount, won)}`}`).join(', '))}">${segs
    .map((s) => `<span class="rm-seg ${s.kind}" style="--w:${s.pct}"><b>${s.pct}%</b><i>${s.kind === 'same' ? SEG_WORD.same : esc(signed(s.amount, won))}</i></span>`)
    .join('')}</span>`;
}

/** 리모델링: one row per work (picture, name, price, outcome bar) + 그냥 두기; null for other kinds. */
export function remodelOptionsHtml(p, who, { btnClass = 'ci-opt', won = wonFmt } = {}) {
  if (p?.kind !== 'remodel') return null;
  const v = remodelOptions(p);
  const rows = v.works
    .map(
      (w) => `<button type="button" class="${btnClass} rm-opt${w.off ? ' off' : ''}" ${attrs(p, who, w.option, w.off)}><span class="rm-ic">${emojiImg(w.icon || '🔨', { size: '100%' })}</span><span class="rm-body"><span class="rm-top"><b class="rm-name">${esc(w.name)}</b><span class="rm-price">${
        w.basePrice ? `<s>${esc(won(w.basePrice))}</s>` : ''
      }<b>${w.price > 0 ? esc(won(w.price)) : '무료'}</b></span></span>${w.off ? `<small class="rm-off">${esc(w.reason || '지금은 못 해요')}</small>` : outcomeBarHtml(w.segs, { won })}</span></button>`,
    )
    .join('');
  return `<div class="rm-list${v.ticket ? ' half' : ''}">${v.ticket ? `<p class="rm-note">${emojiImg('🎫', { size: '1.3em' })} 리모델링 카드 할인 적용!</p>` : ''}${rows}</div>${v.leave ? plainHtml(p, who, v.leave, btnClass, 'slim') : ''}`;
}

// ---------- boards in the window ----------

const LIVE_MAX = 4; // living figures; more of them stand still
/** Place of a figure; `mountFigures` puts it there. */
const figHtml = (row, { pose = 'idle', emotion = '', flip = false, live = true } = {}) =>
  live
    ? `<span class="fb-fig" data-fig="${esc(row.id)}" data-pose="${esc(pose)}" data-emotion="${esc(emotion)}"${flip ? ' data-flip="1"' : ''}></span>`
    : `<span class="fb-fig still">${charaSvg(row.char?.avatar, { size: 200, crop: 'full', expression: emotion === 'shy' ? 'shy' : ['joy', 'love', 'cry', 'sweat', 'shock'].includes(emotion) ? emotion : 'neutral', pose: pose === 'idle' ? null : pose, title: row.name, flip, shadow: true })}</span>`;

const gainHtml = (row, { won = wonFmt, extra = '' } = {}) => {
  const chips = [
    ...(row.amount ? [`<span class="ci-chip ${row.amount > 0 ? 'plus' : 'minus'}">${esc(signed(row.amount, won))}</span>`] : []),
    ...row.stats.map((s) => `<span class="ci-chip stat stat-${esc(s.stat)}">${esc(STAT_INFO[s.stat]?.icon ?? '')} ${esc(STAT_INFO[s.stat]?.label ?? s.stat)} ${esc(signed(Number(s.delta), String))}</span>`),
  ];
  return `<span class="fb-gain">${chips.join('')}${extra}</span>`;
};
const nameTag = (row, crown = false) => `<b class="fb-name">${crown ? `${emojiImg('👑', { size: '1.05em' })} ` : ''}${nameHtml(row.name)}</b>`;
const cell = (row, inner, { colorOf, cls = '' }) => `<div class="fb-cell${row.me ? ' me' : ''}${cls ? ` ${cls}` : ''}"${vars(colorOf(row.id))}>${inner}</div>`;
const lettering = (text, tint = '') => `<b class="gx-lettering${tint ? ` ${tint}` : ''}" data-t="${esc(text)}">${esc(text)}</b>`;

/** 사다리: posts and rungs as lines, the way of the one who treats everybody drawn over them. */
function ladderSvg(plan, loserId) {
  const W = 100;
  const H = 26;
  const xy = ([c, r]) => `${c * W + W / 2} ${r * H}`;
  const h = plan.rows * H;
  const posts = Array.from({ length: plan.cols }, (_, c) => `M${xy([c, 0])}V${h}`).join('');
  const rungs = plan.rungs.map((r) => `M${xy([r.gap, r.row])}H${(r.gap + 1) * W + W / 2}`).join('');
  const way = (plan.paths[loserId] ?? []).map((pt, i) => `${i ? 'L' : 'M'}${xy(pt)}`).join('');
  return `<svg class="ld-svg" viewBox="0 0 ${plan.cols * W} ${h}" preserveAspectRatio="none" aria-hidden="true"><path class="ld-line edge" d="${posts}${rungs}"/><path class="ld-line" d="${posts}${rungs}"/><path class="ld-way" pathLength="100" d="${way}"/></svg>`;
}

/** Columns of a board: one row (--n), upright (--pc-n), two rows of a crowd (--sc-n). */
const boardCols = (n) => `--n:${Math.max(1, n)};--pc-n:${n > 4 || n === 3 ? Math.min(n > 6 ? 4 : 3, n) : Math.min(2, Math.max(1, n))};--sc-n:${n > 4 ? Math.ceil(n / 2) : Math.max(1, n)}`;

/** Board of a `friendEvent` (view = friendPlay.friendEventView). */
export function friendBoardHtml(v, { colorOf = () => null, won = wonFmt, seed = 0 } = {}) {
  const n = v.rows.length;
  const live = n <= LIVE_MAX;
  const opt = { colorOf };
  const icon = splitIcon(v.title).icon || v.icon;
  const wrap = (inner, cls = '') => `<div class="fb fb-${esc(v.kind)}${n > 4 ? ' crowd' : ''}${cls ? ` ${cls}` : ''}" style="${boardCols(n)}">${inner}</div>`;
  switch (v.kind) {
    case 'thanks':
    case 'visit': {
      const [a, b] = v.rows;
      const side = (r, i) => (r ? cell(r, `${figHtml(r, { pose: i ? 'cheer' : 'wave', emotion: i ? 'joy' : 'love', flip: i > 0 })}${nameTag(r)}${gainHtml(r, { won, extra: v.kind === 'visit' && i ? '<span class="ci-chip plus love">🩹 다 나았어요!</span>' : '' })}`, opt) : '');
      return wrap(`${side(a, 0)}<div class="fb-mid"><span class="fb-gift">${emojiImg(icon, { size: '100%' })}</span><span class="fb-say">${lettering(v.verb, 'love')}</span></div>${side(b, 1)}`, 'pair');
    }
    case 'praise':
      return wrap(
        `<div class="fb-cols">${v.rows
          .map((r) => {
            const win = v.winner?.id === r.id;
            const tally = r.votes ? `<span class="fb-votes" aria-label="${r.votes}표">${Array.from({ length: Math.min(8, r.votes) }, () => emojiImg(v.icon, { size: '1em' })).join('')}<b>${r.votes}표</b></span>` : '<span class="fb-votes none">0표</span>';
            return cell(r, `${figHtml(r, { pose: win ? 'cheer' : 'wave', emotion: win ? 'shy' : 'joy', live })}${nameTag(r, win)}${tally}${win ? gainHtml(r, { won }) : '<span class="fb-gain"></span>'}`, { ...opt, cls: win ? 'win' : '' });
          })
          .join('')}</div>`,
      );
    case 'santa':
      return wrap(
        `<div class="fb-cols">${v.rows.map((r, i) => cell(r, `${figHtml(r, { pose: 'cheer', emotion: 'joy', live })}${nameTag(r)}<span class="fb-box" style="--i:${i}">${emojiImg('🎁', { size: '100%' })}</span>${gainHtml(r, { won })}`, opt)).join('')}</div>`,
      );
    case 'ladder': {
      const ids = v.rows.map((r) => r.id).sort();
      const plan = ladderPlan(ids, v.loser?.id ?? null, seed);
      const rows = ids.map((id) => v.rows.find((r) => r.id === id));
      const rest = rows.filter((r) => r.id !== v.loser?.id);
      const even = rest.length > 0 && rest[0].amount !== 0 && rest.every((r) => r.amount === rest[0].amount); // (many on an upright phone: one line instead of an amount per post)
      return wrap(
        `<div class="fb-cols">${rows.map((r) => cell(r, `<span class="fb-face">${portraitHtml(r.char, { size: 96 })}</span>${nameTag(r)}`, { ...opt, cls: v.loser?.id === r.id ? 'lose' : '' })).join('')}</div>${ladderSvg(plan, v.loser?.id)}<div class="ld-ends">${rows
          .map((_, c) => {
            // under every post: who came out there, and what it meant
            const out = rows.find((r) => plan.ends[r.id] === c);
            const treat = c === plan.mark;
            return `<span class="ld-end${treat ? ' treat' : ''}"${vars(colorOf(out?.id))}>${treat ? `<i class="ld-w">${emojiImg(icon, { size: '1.4em' })} 한턱!</i>` : ''}${n > 5 && out ? `<i class="fb-face ld-f">${portraitHtml(out.char, { size: 40 })}</i>` : ''}<b class="ld-n">${nameHtml(out?.name ?? '')}</b>${out ? `<i class="ld-a ${out.amount < 0 ? 'minus' : 'plus'}">${out.amount ? esc(signed(out.amount, won)) : '냠냠'}</i>` : ''}</span>`;
          })
          .join('')}</div>${n > 5 && even ? `<p class="ld-all">다른 친구들은 모두 ${esc(signed(rest[0].amount, won))}</p>` : ''}`,
        n > 5 && even ? 'many' : '',
      );
    }
    case 'trip': {
      if (!v.crew.length) {
        return wrap(`<span class="fb-later">${lettering('다음에 꼭 가자!', 'sky')}</span><div class="fb-cols">${v.rows.map((r) => cell(r, `${figHtml(r, { pose: 'idle', emotion: 'sweat', live })}${nameTag(r)}`, opt)).join('')}</div>`, 'nobody');
      }
      const crew = v.crew.map((r, i) => cell(r, `${figHtml(r, { pose: i % 2 ? 'wave' : 'cheer', emotion: 'joy', flip: i % 2 > 0 && v.crew.length > 1, live: v.crew.length <= LIVE_MAX })}${nameTag(r)}${gainHtml(r, { won })}`, opt)).join('');
      const home = v.home.length ? `<div class="fb-home"><span class="fb-home-t">${emojiImg('🛋️', { size: '1.3em' })} 집에서 쉬었어요</span>${v.home.map((r) => `<span class="fb-home-c"${vars(colorOf(r.id))}><i class="fb-face">${portraitHtml(r.char, { size: 56 })}</i><b>${nameHtml(r.name)}</b></span>`).join('')}</div>` : '';
      return wrap(`<div class="fb-photo${v.crew.length > 4 ? ' crowd' : ''}" style="${boardCols(v.crew.length)}"><div class="fb-cols">${crew}</div><p class="fb-cap">${emojiImg('📸', { size: '1.25em' })} ${esc(splitIcon(v.title).title)}</p></div>${home}`, v.home.length ? 'has-home' : '');
    }
    default:
      return wrap(`<div class="fb-cols">${v.rows.map((r) => cell(r, `${figHtml(r, { pose: 'wave', emotion: 'joy', live })}${nameTag(r)}${gainHtml(r, { won })}`, opt)).join('')}</div>`);
  }
}

/** 쌍둥이 입양: the household with both new pets, everybody with a name (view = {rows: [{id, char, name, role?, genius?}], cost}). */
export function twinsBoardHtml(v, { colorOf = () => null, won = wonFmt } = {}) {
  const rows = v.rows.map((r) => {
    const pet = r.role === 'child';
    return cell(r, `${figHtml(r, { pose: pet ? 'jump' : 'cheer', emotion: 'joy', flip: pet })}${nameTag(r)}`, { colorOf, cls: r.role ? `kin ${pet ? 'pet' : 'mate'}${r.genius ? ' genius' : ''}` : '' });
  });
  return `<div class="fb fb-trip nobody fb-twins" style="${boardCols(rows.length)}"><span class="fb-later">${lettering('쌍둥이 입양!', 'love')}${v.cost ? `<span class="ci-chip minus">${esc(signed(v.cost, won))}</span>` : ''}</span><div class="fb-cols">${rows.join('')}</div></div>`;
}

/** The card of a duel pick: hand / number / reaction time. `hidden` = its back until the reveal. */
export function pickHtml(pick, { cls = '' } = {}) {
  const word = String(pick?.text ?? '');
  const small = pick?.n != null ? word.replace(new RegExp(`^${pick.n}\\s*`), '') : word; // 「4」 over 「포기」, not the number twice
  const face = pick?.n != null ? `<b class="pk-n">${pick.n}</b>` : `<span class="pk-ic">${emojiImg(pick?.icon ?? '❔', { size: '100%' })}</span>`;
  return `<span class="pk${pick?.missed ? ' missed' : ''}${cls ? ` ${cls}` : ''}"><span class="pk-in"><span class="pk-back" aria-hidden="true">?</span><span class="pk-face">${face}<small>${esc(small)}</small></span></span></span>`;
}

/** Board of `duelResult` (view = friendPlay.duelResultView): fighters outside, their picks between them, the result over the picks. */
export function duelBoardHtml(v, { colorOf = () => null, won = wonFmt } = {}) {
  const [a, b] = v.sides;
  if (!a || !b) return '';
  const side = (s, i) =>
    `<div class="db-side ${i ? 'r' : 'l'}${s.win ? ' win' : v.draw ? ' draw' : ' lose'}"${vars(colorOf(s.id))}>${figHtml(s, { pose: s.win ? 'cheer' : v.draw ? 'wave' : 'idle', emotion: s.win || v.draw ? 'joy' : 'sweat', flip: i > 0 })}${nameTag(s, s.win)}<span class="fb-gain"><span class="ci-chip plus">${s.luck ? '위로금 ' : ''}${esc(signed(s.amount, won))}</span>${s.luck ? '<span class="ci-chip stat stat-luck">🍀 운 +1</span>' : ''}</span></div>`;
  const word = v.draw ? '무승부!' : `${v.winner?.name ?? ''} 승리!`;
  const right = v.cheers.filter((c) => c.right);
  const cheer = right.length ? `📣 응원 적중! ${right.map((c) => `${c.name} ${signed(c.amount, won)}`).join(' · ')}` : v.cheers.length ? `📣 ${v.cheers.map((c) => c.name).join('·')}의 응원은 아쉽게 빗나갔어요` : '';
  return `<div class="fb fb-duel g-${esc(v.game)}">${side(a, 0)}<div class="db-mid"><span class="db-word" style="--n:${Math.max(4, [...word].length)}">${lettering(word, v.draw ? 'sky' : '')}</span><span class="db-picks">${pickHtml(a.pick, { cls: a.win ? 'win' : '' })}<i class="db-vs">VS</i>${pickHtml(b.pick, { cls: b.win ? 'win' : '' })}</span>${v.note ? `<span class="db-note">${esc(v.note)}</span>` : ''}</div>${side(b, 1)}${cheer ? `<p class="db-cheer${right.length ? ' ok' : ''}">${emojify(cheer)}</p>` : ''}</div>`;
}

/** Board of `remodelResult`: the owner beside a small stage; the curtain opens on the house, its value before → after below. */
export function remodelBoardHtml(v, { char = null, colorOf = () => null, houseArt = '', houseName = '', won = wonFmt } = {}) {
  const mood = { up: ['cheer', 'joy'], same: ['idle', 'sweat'], down: ['cry', 'cry'] }[v.outcome];
  const row = char ? { id: char.id, char, name: char.name ?? '', me: !!char.isMe } : null;
  return `<div class="fb fb-remodel o-${v.outcome}">${row ? cell(row, `${figHtml(row, { pose: mood[0], emotion: mood[1] })}${nameTag(row)}`, { colorOf }) : ''}<div class="rv"><span class="rv-word">${lettering(v.word, v.outcome === 'up' ? '' : 'sky')}</span><div class="rv-stage"><span class="rv-house">${houseArt}</span><i class="rv-cur l"></i><i class="rv-cur r"></i><i class="rv-top"></i></div><p class="rv-val"><b class="rv-name">${esc(houseName)}</b><span class="rv-num">${v.before !== v.after ? `<s>${esc(won(v.before))}</s><i>→</i>` : ''}<b>${esc(won(v.after))}</b></span><span class="ci-chip ${v.delta > 0 ? 'plus' : v.delta < 0 ? 'minus' : ''}">${v.delta ? `집값 ${esc(signed(v.delta, won))}` : '집값 그대로'}</span><span class="ci-chip minus">${v.cost > 0 ? `공사비 −${esc(won(v.cost))}` : '공사비 무료'}</span></p></div></div>`;
}

/** Puts the living figures into their places. → stop() */
export function mountFigures(root, characters = []) {
  for (const el of root.querySelectorAll('.fb-fig[data-fig]')) {
    const c = characters.find((x) => x.id === el.dataset.fig);
    if (!c) continue;
    const fig = renderCutinFigure(c, { pose: el.dataset.pose || 'idle', emotion: el.dataset.emotion || null, name: c.name, flip: el.dataset.flip === '1' });
    el.replaceChildren(fig);
  }
}
