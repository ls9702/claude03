// Look-and-feel constants shared by CSS (public/css/theme.css mirrors them, test/look-kit.test.js compares) and by everything
// that paints on a canvas / in 3D: tone colours, roulette rainbow, font stacks. Pure (node-testable) except `fontsReady`.

/** Base UI colours (`--g-…`). */
export const COLORS = Object.freeze({
  dark: '#3a2f35',
  panel: 'rgba(58, 47, 53, 0.92)',
  ink: '#2a2226',
  sel: '#fff100',
  white: '#ffffff',
  menuBlue: '#2f5fe0',
  red: '#e8202a',
  num: '#ffffff',
});

const hex2 = (n) => Math.round(Math.max(0, Math.min(255, n))).toString(16).padStart(2, '0');
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
/** Mix two `#rrggbb` colours: t = 0 → a, 1 → b. */
export function mixHex(a, b, t) {
  const [x, y] = [rgb(a), rgb(b)];
  return `#${x.map((v, i) => hex2(v + (y[i] - v) * t)).join('')}`;
}
/** `#rrggbb` → `rgba(r, g, b, a)`. */
export const withAlpha = (h, a) => `rgba(${rgb(h).join(', ')}, ${a})`;
/** `#rrggbb` → 0xrrggbb (three.js). */
export const hexNumber = (h) => parseInt(h.slice(1), 16);

const tone = (main, name) =>
  Object.freeze({
    main,
    name,
    dark: mixHex(main, '#2a1420', 0.42), // text / outlines on the tone colour
    light: mixHex(main, '#ffffff', 0.62),
    box: mixHex(main, '#2b2228', 0.78), // dialogue box: the tone inside dark charcoal
  });

/** Cut-in / tile-family tones. `data-tone="<id>"` in CSS gives --gx-tone, --gx-tone-dark, --gx-tone-light, --gx-tone-box. */
export const TONES = Object.freeze({
  good: tone('#ffd400', '좋은 일'),
  great: tone('#ff8a00', '대박'),
  bad: tone('#8f82ea', '나쁜 일'),
  love: tone('#f268dc', '단짝'),
  career: tone('#2ee0bd', '일'),
  treasure: tone('#f5b301', '보물'),
  holiday: tone('#ff5a4d', '명절'),
  neutral: tone('#35b8f2', '안내'),
  result: tone('#2f5fe0', '결과'),
});
const ALIAS = { money: 'treasure', info: 'neutral', good2: 'great', big: 'great', stop: 'holiday', detour: 'neutral' };
/** Any tone id the game sends → a tone id of TONES (aliases as in server/game/presentation.js; unknown → neutral). */
export const toneId = (id) => (TONES[id] ? id : ALIAS[id] ?? 'neutral');
export const toneOf = (id) => TONES[toneId(id)];

/** Roulette ring colours, index 0 = number 1 … index 9 = number 10. */
export const ROULETTE_COLORS = Object.freeze(['#ffd21f', '#ff9415', '#f0322b', '#e5208a', '#8b2fd0', '#3a37b8', '#1f74e8', '#1fb5ee', '#23b35c', '#9bd31e']);

/** The three routes (단짝 / 일 / 보물). */
export const ROUTE_COLORS = Object.freeze({ love: '#f268dc', career: '#2ec5bd', money: '#f5b301' });

// 'Fluent Emoji' comes first: its unicode-range has only emoji (no digits, spaces, ★ ▶ ♥), so Korean text is never touched.
const UI_FALLBACK = "'Pretendard', 'Apple SD Gothic Neo', 'Noto Sans KR', 'Noto Sans CJK KR', 'Malgun Gothic', system-ui, sans-serif";
/** Body, dialogue, buttons — use weight 700 / 800. */
export const FONT_UI = `'Fluent Emoji', 'NanumSquareRound', ${UI_FALLBACK}`;
/** Big friendly titles, signs, tile names (one weight: 400). */
export const FONT_DISPLAY = `'Fluent Emoji', 'Jua', 'NanumSquareRound', ${UI_FALLBACK}`;
/** Giant outlined lettering, Latin words, big numbers (one weight: 400). */
export const FONT_IMPACT = `'Fluent Emoji', 'Bagel Fat One', 'Jua', 'NanumSquareRound', ${UI_FALLBACK}`;

/**
 * Canvas users: web fonts load lazily, so `await fontsReady({ text })` before (re)drawing text on a canvas.
 * @param {{text?: string, timeoutMs?: number}} [opts] text = the characters you are going to draw (the fonts are split by unicode-range).
 * @returns {Promise<boolean>} true once every slice needed for `text` is there; false without a font API / after the timeout (draw anyway).
 */
export function fontsReady({ text = '인생게임 0123456789 만원 칸', timeoutMs = 4000 } = {}) {
  const fonts = globalThis.document?.fonts;
  if (!fonts?.load) return Promise.resolve(false);
  const want = ["800 32px 'NanumSquareRound'", "400 32px 'Jua'", "400 32px 'Bagel Fat One'", "400 32px 'Fluent Emoji'"];
  let timer = null;
  const late = new Promise((r) => {
    timer = setTimeout(() => r(false), timeoutMs);
  });
  const all = Promise.all(want.map((f) => fonts.load(f, text).catch(() => []))).then(() => true);
  return Promise.race([all, late]).finally(() => clearTimeout(timer));
}
