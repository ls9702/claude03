// Boards of friends / duels / 리모델링 and the award cards in the cut-in window (DOM; markup friendArt.js + awardArt.js, rules friendCutins.js,
// css/friends.css). A board fills the picture: everybody stands on it, amounts under each figure — the window's own cast, sign, bubble and
// chips stay empty. Called by cutinPanels.js.
import { playerColor } from '../shared/playerColors.js';
import { houseInfo } from '../shared/family.js';
import { hydratePortraits } from './chara.js';
import { houseArtHtml } from './houseArt.js';
import { awardNewsHtml } from './awardArt.js';
import { duelBoardHtml, friendBoardHtml, mountFigures, remodelBoardHtml, twinsBoardHtml } from './friendArt.js';

/** ms after the board opened: the picks flip / the curtain opens / the ladder's way is drawn (css delays follow --rv). */
const REVEAL = { duel: 900, remodel: 900, ladder: 500 };

/** A board that is still higher than the picture (a small phone with a long text under it) gets a little smaller. */
function keepInside(el) {
  const fb = el.firstElementChild;
  if (!fb || typeof ResizeObserver !== 'function') return;
  const fit = () => {
    const css = getComputedStyle(el);
    const room = el.clientHeight - parseFloat(css.paddingTop) - parseFloat(css.paddingBottom);
    const k = room > 0 && fb.offsetHeight > room + 1 ? Math.max(0.6, room / fb.offsetHeight) : 1;
    fb.style.transform = k < 1 ? `scale(${k.toFixed(3)})` : '';
  };
  const ro = new ResizeObserver(() => (el.isConnected ? fit() : ro.disconnect()));
  ro.observe(el);
  ro.observe(fb);
}

export function renderFriendPanels({ $, overlay, getMeta, artFor, audio, isReduced }, { spec }) {
  const b = spec.board ?? null;
  overlay.classList.toggle('fboard', !!b);
  overlay.classList.toggle('awards', !!spec.awardNews);
  if (spec.awardNews) $.panels.insertAdjacentHTML('beforeend', awardNewsHtml(spec.awardNews));
  if (!b) return;
  $.chips.innerHTML = '';
  $.say.innerHTML = '';
  const chars = [...(spec.characters ?? []), ...(b.id === 'twins' ? b.view.rows.filter((r) => r.role).map((r) => r.char) : [])];
  const colors = spec.room?.characters?.length ? spec.room : { characters: spec.characters ?? [] }; // the colours follow the order of the room
  const colorOf = (id) => (colors.characters.some((c) => c.id === id) ? playerColor(colors, id) : null);
  const el = document.createElement('div');
  el.className = 'ci-pboard';
  if (b.id === 'twins') el.innerHTML = twinsBoardHtml(b.view, { colorOf });
  else if (b.id === 'duel') el.innerHTML = duelBoardHtml(b.view, { colorOf });
  else if (b.id === 'remodel') {
    const h = houseInfo(b.view.houseId, getMeta());
    el.innerHTML = remodelBoardHtml(b.view, { char: chars.find((c) => c.id === b.charId) ?? null, colorOf, houseArt: houseArtHtml(b.view.houseId, { art: artFor('house', b.view.houseId), label: h?.name ?? '' }), houseName: h?.name ?? '' });
  } else el.innerHTML = friendBoardHtml(b.view, { colorOf, seed: b.seed });
  $.panels.appendChild(el);
  mountFigures(el, chars);
  hydratePortraits(el);
  keepInside(el);
  const at = REVEAL[b.id];
  if (at == null || isReduced()) return el.classList.add('on');
  if (b.id !== 'ladder') audio?.play?.('drumroll');
  setTimeout(() => {
    if (!el.isConnected) return;
    el.classList.add('on');
    audio?.play?.({ duel: 'card_flip', remodel: 'whoosh', ladder: 'whoosh' }[b.id]);
  }, at);
}
