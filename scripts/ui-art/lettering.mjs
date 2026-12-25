// Outlined lettering from lettering.json (made by lettering.py): SVG groups with any number of strokes, round joins.
import fs from 'node:fs';

const DATA = JSON.parse(fs.readFileSync(new URL('./lettering.json', import.meta.url), 'utf8'));

/** @returns {{upm: number, w: number, glyphs: {c: string, x: number, w: number, d: string}[]}} */
export function outline(text, font = 'bagel') {
  const o = DATA[`${font}|${text}`];
  if (!o) throw new Error(`lettering.json has no ${font}|${text} — add it to lettering.py`);
  return o;
}

/**
 * Lettering centred on (cx, cy), `size` px high (≈ cap height 0.72 em). `strokes` = [[width, colour], …] from the outermost to the innermost (px).
 * `arc` bends the line (px the middle rises), `tilt` rotates every letter in turn, `track` = extra letter spacing (px).
 */
export function letters(text, { cx = 0, cy = 0, size = 60, font = 'bagel', fill = '#fff', strokes = [], maxWidth = 0, track = 0, arc = 0, tilt = 0, rotate = 0, dy = 0, shadow = null } = {}) {
  const o = outline(text, font);
  let k = size / 1000;
  let total = o.w * k + track * (o.glyphs.length - 1);
  if (maxWidth && total > maxWidth) {
    k *= maxWidth / total;
    track *= maxWidth / total;
    total = maxWidth;
  }
  const n = o.glyphs.length;
  const place = o.glyphs
    .map((g, i) => {
      const x = g.x * k + track * i;
      const mid = (x + (g.w * k) / 2) / total - 0.5; // −0.5 … 0.5
      const rise = arc * (1 - 4 * mid * mid);
      const rot = tilt * (i % 2 ? 1 : -1) + (arc ? mid * arc * 0.9 : 0);
      return { d: g.d, x: x - total / 2, y: 0.36 * 1000 * k - rise + (n > 1 && dy ? dy * (i % 2 ? 1 : -1) : 0), rot, w: g.w * k };
    })
    .filter((g) => g.d);
  const paths = (attrs) =>
    place.map((g) => `<path transform="translate(${g.x.toFixed(2)} ${g.y.toFixed(2)}) rotate(${g.rot.toFixed(2)} ${(g.w / 2).toFixed(2)} ${(-0.36 * 1000 * k).toFixed(2)}) scale(${k.toFixed(5)})" d="${g.d}" ${attrs}/>`).join('');
  const layers = strokes.map(([w, c]) => paths(`fill="${c}" stroke="${c}" stroke-width="${(w * 2) / k}" stroke-linejoin="round"`)).join('');
  const drop = shadow ? `<g transform="translate(${shadow[0]} ${shadow[1]})">${paths(`fill="${shadow[2]}" stroke="${shadow[2]}" stroke-width="${((strokes[0]?.[0] ?? 0) * 2) / k}" stroke-linejoin="round"`)}</g>` : '';
  return `<g transform="translate(${cx} ${cy}) rotate(${rotate})">${drop}${layers}${paths(`fill="${fill}"`)}</g>`;
}
