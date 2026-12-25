// Bounding box of an SVG fragment made by our own string builders (pure, no DOM): paths (all commands), circles, ellipses, rects and
// lines with nested translate / scale / rotate / matrix transforms. Outline widths are not counted. Used to put a delivered prop
// picture exactly where the drawn version of that prop sits.

const NUM = /-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi;
const nums = (s) => (String(s).match(NUM) ?? []).map(Number);
const mul = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
const ID = [1, 0, 0, 1, 0, 0];

/** `transform` attribute → matrix. */
export function parseTransform(t) {
  let m = ID;
  for (const [, fn, args] of String(t ?? '').matchAll(/(\w+)\(([^)]*)\)/g)) {
    const a = nums(args);
    if (fn === 'matrix') m = mul(m, a);
    else if (fn === 'translate') m = mul(m, [1, 0, 0, 1, a[0], a[1] ?? 0]);
    else if (fn === 'scale') m = mul(m, [a[0], 0, 0, a[1] ?? a[0], 0, 0]);
    else if (fn === 'rotate') {
      const r = (a[0] * Math.PI) / 180;
      const [c, s, x, y] = [Math.cos(r), Math.sin(r), a[1] ?? 0, a[2] ?? 0];
      m = mul(m, [c, s, -s, c, x - c * x + s * y, y - s * x - c * y]);
    }
  }
  return m;
}

/** Points on a path (curves sampled; arcs by their end points and widest reach). */
export function pathPoints(d) {
  const out = [];
  let [x, y, sx, sy, px, py] = [0, 0, 0, 0, 0, 0];
  const curve = (pts) => {
    const n = pts.length - 1;
    for (let i = 1; i <= 10; i++) {
      const t = i / 10;
      const q = pts.map((p) => [...p]);
      for (let k = n; k > 0; k--) for (let j = 0; j < k; j++) q[j] = [q[j][0] + (q[j + 1][0] - q[j][0]) * t, q[j][1] + (q[j + 1][1] - q[j][1]) * t];
      out.push(q[0]);
    }
  };
  const SIZE = { m: 2, l: 2, h: 1, v: 1, c: 6, s: 4, q: 4, t: 2, a: 7, z: 0 };
  let last = '';
  for (const [, cmd, args] of String(d).matchAll(/([a-zA-Z])([^a-zA-Z]*(?:e[-+]?\d+[^a-zA-Z]*)*)/g)) {
    const c = cmd.toLowerCase();
    if (!(c in SIZE)) continue;
    const rel = cmd === c;
    const a = nums(args);
    if (c === 'z') {
      [x, y] = [sx, sy];
      last = c;
      continue;
    }
    for (let i = 0; i + SIZE[c] <= a.length; i += SIZE[c]) {
      const v = a.slice(i, i + SIZE[c]);
      const [ox, oy] = rel ? [x, y] : [0, 0];
      const at = (k) => [v[k] + ox, v[k + 1] + oy];
      if (c === 'h') x = v[0] + ox;
      else if (c === 'v') y = v[0] + oy;
      else if (c === 'm' || c === 'l') {
        [x, y] = at(0);
        if (c === 'm' && i === 0) [sx, sy] = [x, y];
      } else if (c === 'a') {
        const [ex, ey] = at(5);
        const [mx, my] = [(x + ex) / 2, (y + ey) / 2];
        const half = Math.hypot(ex - x, ey - y) / 2;
        const r = Math.max(v[0], half);
        const sag = r - Math.sqrt(Math.max(0, r * r - half * half));
        const reach = v[3] ? 2 * r - sag : sag;
        const len = half * 2 || 1;
        const side = v[4] ? 1 : -1;
        out.push([mx + ((ey - y) / len) * reach * side, my - ((ex - x) / len) * reach * side]);
        [x, y] = [ex, ey];
      } else {
        const pts = [[x, y]];
        if (c === 's') pts.push(last === 'c' || last === 's' ? [2 * x - px, 2 * y - py] : [x, y]);
        if (c === 't') pts.push(last === 'q' || last === 't' ? [2 * x - px, 2 * y - py] : [x, y]);
        for (let k = 0; k < SIZE[c]; k += 2) pts.push(at(k));
        curve(pts);
        [px, py] = pts[pts.length - 2];
        [x, y] = pts[pts.length - 1];
      }
      out.push([x, y]);
      last = c;
    }
  }
  return out;
}

/** @returns {{x, y, w, h}|null} */
export function svgBounds(markup) {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  const stack = [ID];
  for (const [, close, tag, attrs, self] of String(markup).matchAll(/<(\/?)([a-zA-Z]+)([^>]*?)(\/?)>/g)) {
    if (close) {
      if (tag === 'g') stack.pop();
      continue;
    }
    const at = (n) => new RegExp(`(?:^|\\s)${n}="([^"]*)"`).exec(attrs)?.[1];
    const v = (n) => Number(at(n) ?? 0);
    const m = mul(stack[stack.length - 1] ?? ID, parseTransform(at('transform')));
    if (tag === 'g') {
      if (!self) stack.push(m);
      continue;
    }
    let pts = [];
    if (tag === 'path') pts = pathPoints(at('d'));
    else if (tag === 'circle' || tag === 'ellipse') {
      const [rx, ry] = tag === 'circle' ? [v('r'), v('r')] : [v('rx'), v('ry')];
      for (let i = 0; i < 16; i++) pts.push([v('cx') + rx * Math.cos((i * Math.PI) / 8), v('cy') + ry * Math.sin((i * Math.PI) / 8)]);
    } else if (tag === 'rect' || tag === 'image') pts = [[v('x'), v('y')], [v('x') + v('width'), v('y')], [v('x'), v('y') + v('height')], [v('x') + v('width'), v('y') + v('height')]];
    else if (tag === 'line') pts = [[v('x1'), v('y1')], [v('x2'), v('y2')]];
    for (const [x, y] of pts) {
      const X = m[0] * x + m[2] * y + m[4];
      const Y = m[1] * x + m[3] * y + m[5];
      if (!Number.isFinite(X + Y)) continue;
      x0 = Math.min(x0, X);
      x1 = Math.max(x1, X);
      y0 = Math.min(y0, Y);
      y1 = Math.max(y1, Y);
    }
  }
  return x1 >= x0 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
}
