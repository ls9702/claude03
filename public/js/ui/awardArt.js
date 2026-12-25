// 올해의 특별상 on the studio screen: the announced award cards with their hint and the secret 「?」 cards (string builder, node-tested in
// test/client-friends.test.js; look: css/friends.css `.an-*`). `view` = friendCutins.awardNews(event).
import { esc, won as wonFmt } from '../format.js';
import { emojiImg } from './emojiArt.js';

export function awardNewsHtml(view, { won = wonFmt } = {}) {
  const cards = view.awards.map(
    (a, i) => `<li class="an-card" style="--i:${i}"><span class="an-ic">${emojiImg(a.icon, { size: '100%' })}</span><b class="an-n">${esc(a.name)}</b><span class="an-h">${esc(a.hint)}</span>${a.bonus > 0 ? `<i class="an-b">+${esc(won(a.bonus))}</i>` : ''}</li>`,
  );
  const secret = Array.from({ length: Math.min(4, view.secret) }, (_, i) => `<li class="an-card secret" style="--i:${view.awards.length + i}"><span class="an-q">?</span><b class="an-n">비밀 상</b><span class="an-h">끝나면 공개!</span></li>`);
  return `<div class="an-board" style="--n:${cards.length + secret.length}"><p class="an-t">${emojiImg('🏅', { size: '1.25em' })} 올해의 특별상</p><ul class="an-cards">${cards.join('')}${secret.join('')}</ul></div>`;
}
