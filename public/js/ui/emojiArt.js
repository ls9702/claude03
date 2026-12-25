// 3D emoji pictures (Fluent Emoji, MIT; public/assets/emoji/*.webp, 192 px) for icons drawn at ≥ 28 px. Small emoji inside text need
// nothing: the 'Fluent Emoji' web font is first in every font stack (css/theme.css).
//
//   emojiUrl('💰')                         → '/assets/emoji/1f4b0.webp' | null
//   emojiImg('💰', {size: 48})             → '<img class="emo" …>' (falls back to a <span> with the character)
//   emojify('💰 월급날')                    → html: escaped text, every known emoji as an inline <img class="emo in">
import { EMOJI_KEYS } from '../../assets/emoji/index.js';

const KEYS = new Set(EMOJI_KEYS);
export const EMOJI_BASE = '/assets/emoji/';
/** People-couples are not our cast: they show 💞 (as in the font). */
const ALIAS = { '1f491': '1f49e', '1f48f': '1f49e' };

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** File / index key: code points in hex, VS16 dropped, ZWJ kept. */
export function emojiKey(emoji) {
  const key = [...String(emoji ?? '')]
    .map((c) => c.codePointAt(0))
    .filter((c) => c !== 0xfe0f)
    .map((c) => c.toString(16))
    .join('-');
  return ALIAS[key] ?? key;
}

/** Resolves at once (the index is a generated module); kept so callers can `await` it like other loaders. */
export const loadEmojiIndex = () => Promise.resolve(KEYS);
export const hasEmojiArt = (emoji) => KEYS.has(emojiKey(emoji));

/** Picture url or null when there is none (draw the character then). */
export function emojiUrl(emoji) {
  const key = emojiKey(emoji);
  return KEYS.has(key) ? `${EMOJI_BASE}${key}.webp` : null;
}

/**
 * Html of one emoji picture. `size` = css px or any css length; omitted → 1.2em. `alt` '' (default) = decorative.
 */
export function emojiImg(emoji, { size = null, cls = '', alt = '' } = {}) {
  const url = emojiUrl(emoji);
  const len = typeof size === 'number' ? `${size}px` : size;
  const klass = esc(`emo${cls ? ` ${cls}` : ''}`);
  if (!url) return `<span class="${klass} txt"${len ? ` style="font-size:calc(${esc(len)} * .82)"` : ''}${alt ? ` role="img" aria-label="${esc(alt)}"` : ' aria-hidden="true"'}>${esc(emoji)}</span>`;
  return `<img class="${klass}" src="${url}" alt="${esc(alt)}" draggable="false" decoding="async"${len ? ` style="width:${esc(len)};height:${esc(len)}"` : ''}>`;
}

const PICTO = /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u;
const segmenter = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter('ko', { granularity: 'grapheme' }) : null;

/** Escaped text with every emoji that has a picture as an inline image (1.25em). For titles / signs, not for long texts. */
export function emojify(text) {
  const s = String(text ?? '');
  if (!segmenter || !PICTO.test(s)) return esc(s);
  let out = '';
  for (const { segment } of segmenter.segment(s)) {
    const pic = PICTO.test(segment) && emojiUrl(segment);
    out += pic ? `<img class="emo in" src="${pic}" alt="${esc(segment)}" draggable="false">` : esc(segment);
  }
  return out;
}
