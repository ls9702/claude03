// "Kawaii object" faces (SVG, drawn around 0,0; `s` = distance between the eyes / 2 in px). Pure string builders.
const INK = '#3b2028';

const eye = (x, s, { ry = 0.46, rx = 0.33 } = {}) =>
  `<ellipse cx="${x}" cy="0" rx="${s * rx}" ry="${s * ry}" fill="${INK}"/><ellipse cx="${x - s * 0.09}" cy="${-s * 0.17}" rx="${s * 0.13}" ry="${s * 0.15}" fill="#fff"/><circle cx="${x + s * 0.11}" cy="${s * 0.17}" r="${s * 0.065}" fill="#fff" opacity=".85"/>`;
const line = (d, w) => `<path d="${d}" fill="none" stroke="${INK}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
const arcEye = (x, s, up = true) => line(`M${x - s * 0.34} ${up ? s * 0.12 : -s * 0.12} Q${x} ${up ? -s * 0.42 : s * 0.42} ${x + s * 0.34} ${up ? s * 0.12 : -s * 0.12}`, s * 0.17);
const heart = (x, y, r, c = '#ff2f6e') => `<path transform="translate(${x} ${y}) scale(${r})" d="M0 .95 C-1.3 .1 -1.15 -.95 -.5 -.95 C-.15 -.95 0 -.65 0 -.5 C0 -.65 .15 -.95 .5 -.95 C1.15 -.95 1.3 .1 0 .95Z" fill="${c}"/>`;
const openMouth = (s, w = 0.42, h = 0.5, y = 0.42) =>
  `<path d="M${-s * w} ${s * y} Q0 ${s * (y + 0.12)} ${s * w} ${s * y} Q${s * w * 0.95} ${s * (y + h)} 0 ${s * (y + h)} Q${-s * w * 0.95} ${s * (y + h)} ${-s * w} ${s * y}Z" fill="#8e2036" stroke="${INK}" stroke-width="${s * 0.1}" stroke-linejoin="round"/><path d="M${-s * w * 0.55} ${s * (y + h * 0.86)} Q0 ${s * (y + h * 0.45)} ${s * w * 0.55} ${s * (y + h * 0.86)} Q0 ${s * (y + h * 1.02)} ${-s * w * 0.55} ${s * (y + h * 0.86)}Z" fill="#ff7f8f"/>`;
const smile = (s, w = 0.3, y = 0.42, d = 0.26) => line(`M${-s * w} ${s * y} Q0 ${s * (y + d * 1.6)} ${s * w} ${s * y}`, s * 0.13);
const omega = (s, y = 0.38) => line(`M${-s * 0.32} ${s * y} Q${-s * 0.16} ${s * (y + 0.26)} 0 ${s * y} Q${s * 0.16} ${s * (y + 0.26)} ${s * 0.32} ${s * y}`, s * 0.12);

const EXPR = {
  smile: (s) => eye(-s, s) + eye(s, s) + smile(s),
  happy: (s) => eye(-s, s) + eye(s, s) + openMouth(s),
  joy: (s) => arcEye(-s, s) + arcEye(s, s) + openMouth(s, 0.46, 0.56, 0.32),
  wink: (s) => eye(-s, s) + line(`M${s * 0.7} ${-s * 0.2} L${s * 1.2} ${s * 0.02} L${s * 0.7} ${s * 0.24}`, s * 0.17) + openMouth(s, 0.38, 0.46),
  cry: (s) =>
    eye(-s, s, { ry: 0.44 }) + eye(s, s, { ry: 0.44 }) + line(`M${-s * 1.42} ${-s * 0.62} L${-s * 0.72} ${-s * 0.86}`, s * 0.13) + line(`M${s * 1.42} ${-s * 0.62} L${s * 0.72} ${-s * 0.86}`, s * 0.13) +
    `<path d="M${-s * 0.34} ${s * 0.86} Q0 ${s * 0.3} ${s * 0.34} ${s * 0.86} Q0 ${s * 0.98} ${-s * 0.34} ${s * 0.86}Z" fill="#8e2036" stroke="${INK}" stroke-width="${s * 0.1}" stroke-linejoin="round"/>` +
    [-1, 1].map((k) => `<path d="M${k * s * 1.25} ${s * 0.4} q${s * 0.3} ${s * 0.5} 0 ${s * 0.62} q${-s * 0.3} ${-s * 0.12} 0 ${-s * 0.62}Z" fill="#dff4ff" stroke="#3f8fe0" stroke-width="${s * 0.07}"/>`).join(''),
  shock: (s) => eye(-s, s) + eye(s, s) + `<ellipse cx="0" cy="${s * 0.66}" rx="${s * 0.2}" ry="${s * 0.27}" fill="#8e2036" stroke="${INK}" stroke-width="${s * 0.1}"/>`,
  love: (s) => heart(-s, -s * 0.02, s * 0.48) + heart(s, -s * 0.02, s * 0.48) + `<ellipse cx="${-s * 1.14}" cy="${-s * 0.2}" rx="${s * 0.09}" ry="${s * 0.12}" fill="#fff"/><ellipse cx="${s * 0.86}" cy="${-s * 0.2}" rx="${s * 0.09}" ry="${s * 0.12}" fill="#fff"/>` + openMouth(s, 0.38, 0.46, 0.46),
  shy: (s) => arcEye(-s, s, false) + arcEye(s, s, false) + smile(s, 0.24, 0.4, 0.2),
  proud: (s) => eye(-s, s) + eye(s, s) + line(`M${-s * 1.45} ${-s * 0.78} L${-s * 0.7} ${-s * 0.6}`, s * 0.15) + line(`M${s * 1.45} ${-s * 0.78} L${s * 0.7} ${-s * 0.6}`, s * 0.15) + smile(s, 0.34, 0.42, 0.24),
  sparkle: (s) =>
    [-s, s].map((x) => `<ellipse cx="${x}" cy="0" rx="${s * 0.42}" ry="${s * 0.52}" fill="${INK}"/><path transform="translate(${x - s * 0.04} ${-s * 0.1}) scale(${s * 0.32})" d="M0 -1 Q.12 -.12 1 0 Q.12 .12 0 1 Q-.12 .12 -1 0 Q-.12 -.12 0 -1Z" fill="#fff"/><circle cx="${x + s * 0.14}" cy="${s * 0.26}" r="${s * 0.09}" fill="#fff"/>`).join('') + openMouth(s, 0.34, 0.42, 0.5),
  omega: (s) => eye(-s, s) + eye(s, s) + omega(s),
  calm: (s) => arcEye(-s, s, false) + arcEye(s, s, false) + omega(s, 0.36),
  cheeky: (s) => eye(-s, s) + eye(s, s) + openMouth(s, 0.36, 0.34) + line(`M${-s * 1.4} ${-s * 0.62} Q${-s} ${-s * 0.9} ${-s * 0.64} ${-s * 0.74}`, s * 0.12) + line(`M${s * 1.4} ${-s * 0.86} Q${s} ${-s * 1.06} ${s * 0.64} ${-s * 0.8}`, s * 0.12),
};

/** `face('wink', {cx, cy, s, blush, rot})`; blush = colour | null. */
export function face(expr, { cx = 0, cy = 0, s = 30, blush = '#ff6f91', rot = 0, sx = 1 } = {}) {
  const b = blush ? [-1, 1].map((k) => `<ellipse cx="${k * s * 1.62}" cy="${s * 0.52}" rx="${s * 0.36}" ry="${s * 0.23}" fill="${blush}" opacity=".62"/>`).join('') : '';
  return `<g transform="translate(${cx} ${cy}) rotate(${rot}) scale(${sx} 1)">${b}${(EXPR[expr] ?? EXPR.smile)(s)}</g>`;
}
export const EXPRESSIONS = Object.keys(EXPR);
