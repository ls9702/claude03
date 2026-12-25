// Stage manager of the giant roulette: slides it in from the right, holds it beside the road while a player may pull, brings it to
// the front for the spin, keeps a small dial in the whole-map view and slides it away. The box always comes from math.js
// `rouletteRegion` (the HUD reads the same function). Pulling the ball (drag) or tapping the wheel = `onPull`.
import { audio } from '../audio.js';
import { createRoulette3D } from './roulette3d.js';
import { clamp, rouletteRegion } from './math.js';

/** Drag distance (share of the wheel box) that counts as a full pull / that releases a spin. */
const PULL_FULL = 0.2;
const PULL_GO = 0.45;
/** The picture is drawn this much (share of the box) beyond the box on every side. */
const MARGIN = 0.22;

export function createRouletteStage({ onMode = () => {}, onPull = () => {}, anisotropy = 1 } = {}) {
  const wheel = createRoulette3D({ onTick: (speed) => audio.tick(speed), anisotropy });
  wheel.camera.setViewOffset(1, 1, -MARGIN, -MARGIN, 1 + MARGIN * 2, 1 + MARGIN * 2);
  const S = { mode: 'hidden', small: false, tappable: false, show: 0, box: null, w: 1, h: 1, beside: 0, sheet: 0, drag: null, v: 0, told: 'hidden' };

  const target = () => rouletteRegion(S.mode === 'active' ? 'active' : S.small && !S.sheet ? 'mini' : 'idle', S.w, S.h, { beside: S.beside, sheet: S.sheet });
  /** Current box in canvas px, slide included; null while it is out of sight. */
  function box() {
    if (S.show < 0.004 || !S.box) return null;
    const out = (1 - S.show) * (S.w - S.box.x + S.box.size * 0.1);
    return { x: S.box.x + out, y: S.box.y, size: S.box.size };
  }
  const inBall = (x, y, b) => Math.hypot(x - (b.x + b.size * 0.42), y - (b.y + b.size * 0.9)) < b.size * 0.2;
  const inWheel = (x, y, b) => ((x - (b.x + b.size * 0.5)) / (b.size * 0.5)) ** 2 + ((y - (b.y + b.size * 0.46)) / (b.size * 0.44)) ** 2 < 1;

  // the small dial leaves the HUD alone → reported as 'hidden'
  const report = () => {
    const m = S.mode === 'idle' && S.small ? 'hidden' : S.mode;
    if (m !== S.told) onMode((S.told = m));
  };

  return {
    wheel,
    box,
    get mode() {
      return S.mode;
    },
    /** 'hidden' | 'idle' (waits beside the road) | 'active' (the spin). */
    setMode(mode) {
      if (mode === S.mode) return;
      const shown = S.mode !== 'hidden' || S.show > 0.3;
      S.mode = mode;
      if (mode === 'hidden') {
        wheel.setAsk(null);
        S.drag = null;
      } else {
        if (!shown) S.box = null; // slide in at the right size
        wheel.highlight(false);
      }
      report();
    },
    /** The small dial moves `px` to the left: a long list of players reaches down to its corner. */
    setBeside(px) {
      S.beside = px;
    },
    /** Small dial (whole-map view, TV) instead of the big idle wheel. */
    setSmall(on) {
      if (S.small === !!on) return;
      S.small = !!on;
      report();
    },
    /** It waits for my tap: speech pill + bouncing ball. */
    setTappable(on, text = '돌려요!') {
      S.tappable = !!on;
      wheel.setAsk(on && S.mode === 'idle' ? text : null);
    },
    /** Is (x, y) (canvas px) on the wheel while it waits for my pull? */
    hit(x, y) {
      const b = box();
      return !!b && S.mode === 'idle' && S.tappable && (inWheel(x, y, b) || inBall(x, y, b));
    },
    /** Pointer down: returns a drag handler ({move(x, y), up(tap)}) when it lands on the wheel, else null. */
    grab(x, y) {
      if (!this.hit(x, y)) return null;
      const b = box();
      S.drag = { x, y, k: 0 };
      let sounded = false;
      return {
        move: (px, py) => {
          if (!S.drag) return;
          S.drag.k = clamp(Math.hypot(px - x, py - y) / (b.size * PULL_FULL), 0, 1);
          wheel.setPull(S.drag.k);
          if (!sounded && S.drag.k > 0.25) {
            sounded = true;
            audio.play('roulette_pull');
          }
        },
        up: (tap) => {
          const k = S.drag?.k ?? 0;
          S.drag = null;
          wheel.setPull(0);
          if ((tap || k >= PULL_GO) && S.mode === 'idle' && S.tappable) onPull();
        },
      };
    },
    setLimit: (limit) => wheel.setLimit(limit),
    /**
     * My aim panel is open: `{cell, reach: [chance per segment], pick, sheet}` (px of the panel at the bottom of an upright phone) →
     * the segments a roll can land on stay lit, the aimed one is framed; null = closed.
     */
    setAim(aim) {
      S.sheet = aim?.sheet ?? 0;
      wheel.setAim(S.mode === 'active' ? null : aim);
    },
    get sheet() {
      return S.sheet;
    },
    /** Where the wheel stands or is going to (`rouletteRegion` of the way it is shown now). */
    place: target,
    async spin(value, opts) {
      audio.play('roulette_go');
      await wheel.spin(value, opts);
    },
    update(dt, w, h) {
      S.w = w;
      S.h = h;
      const t = target();
      if (!S.box) S.box = { ...t };
      const k = 1 - Math.exp(-dt * 8);
      for (const key of ['x', 'y', 'size']) S.box[key] += (t[key] - S.box[key]) * k;
      // slide: a soft spring in (small overshoot), a quick ease out
      const want = S.mode === 'hidden' ? 0 : 1;
      if (want) {
        S.v += ((want - S.show) * 120 - S.v * 15) * Math.min(dt, 0.034);
        S.show += S.v * Math.min(dt, 0.034);
      } else {
        S.v = 0;
        S.show *= Math.exp(-dt * 9);
      }
      wheel.setPillScale(clamp(330 / S.box.size, 1, 1.9));
      if (S.show > 0.004 || want) wheel.update(dt);
    },
    /** Draw it into its box on top of the finished board frame. `ratio` = buffer px per canvas px. */
    render(renderer, bufferH, ratio) {
      const b = box();
      if (!b || b.x >= S.w) return;
      // drawn a little beyond the box, so a pulled ball and the soft shadow are never cut off
      const m = b.size * MARGIN;
      const rs = (b.size + m * 2) * ratio;
      const rx = (b.x - m) * ratio;
      const ry = bufferH - ((b.y - m) * ratio + rs);
      renderer.setScissorTest(true);
      renderer.setScissor(rx, ry, rs, rs);
      renderer.setViewport(rx, ry, rs, rs);
      renderer.clearDepth();
      renderer.render(wheel.scene, wheel.camera);
      renderer.setScissorTest(false);
    },
    dispose: () => wheel.dispose(),
  };
}
