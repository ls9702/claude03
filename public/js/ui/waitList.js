// Who everybody is waiting for while a shared question is open (명절 · 칭찬 롤링페이퍼 · 돌발 여행 · 한판 승부 …): a face per character with
// a check once it has answered, for the players who are done, the ones it is not for and the spectators.
//   waitListHtml(pending, characters) → markup for the waiting card, '' when only one character answers (its portrait is there already)
import { esc } from '../format.js';
import { friendVoters } from '../shared/friendPlay.js';
import { portraitHtml } from './chara.js';

export function waitListHtml(pending, characters = []) {
  const rows = friendVoters(pending, characters);
  if (!rows.length) return '';
  const duel = pending.kind === 'duel';
  const done = rows.filter((r) => r.done).length;
  const face = (r) => `<span class="wl-f${r.done ? ' done' : ''}" title="${esc(r.char.name)}">${portraitHtml(r.char, { size: 26, title: r.char.name })}${r.done ? '<i aria-hidden="true">✓</i>' : ''}</span>`;
  const label = duel ? `${rows.map((r) => r.char.name).join(' 대 ')}, ${done}명 준비 끝` : `${rows.length}명 중 ${done}명이 골랐어요`;
  return `<span class="wl-row${duel ? ' vs' : ''}" role="img" aria-label="${esc(label)}">${rows.map(face).join(duel ? '<b>VS</b>' : '')}</span>${duel ? '' : `<span class="wl-t" title="${esc(label)}">${done}/${rows.length}명</span>`}`;
}
