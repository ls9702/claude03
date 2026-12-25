// Quality presets for the 3D board (pure → unit-tested).
//   high: MSAA, the device's pixel ratio up to 2 (lowered step by step while frames are slow), one static shadow map per era, the full town
//   low:  no MSAA / shadows, pixel ratio ≤ 1, 30 fps cap, a lighter town and fewer particles
//   tv:   rendered at 720p and CSS-upscaled, no particles, fixed overhead camera, the lightest town (Raspberry Pi TV)
// Slow device: the governor lowers the resolution first; when that is not enough `stepDown` names the next cheaper way: high → low → 2D.
export const QUALITY_PRESETS = {
  high: { name: 'high', label: '고화질', renderScale: 1, maxRatio: 2, minScale: 0.5, renderHeight: null, maxFps: 60, particles: 1, props: 1, controls: true, fixedCamera: false, msaa: true, shadows: true },
  low: { name: 'low', label: '저사양', renderScale: 1, maxRatio: 1, minScale: 0.6, renderHeight: null, maxFps: 30, particles: 0.4, props: 0.6, controls: true, fixedCamera: false, msaa: false, shadows: false },
  tv: { name: 'tv', label: 'TV 모드', renderScale: 1, maxRatio: 1, minScale: 0.75, renderHeight: 720, maxFps: 30, particles: 0, props: 0.5, controls: false, fixedCamera: true, msaa: false, shadows: false },
};
/** Most pixels of a high-quality frame (a 4K screen at ratio 2 would be 33 M). */
export const MAX_PIXELS = 5_200_000;
export const QUALITY_NAMES = Object.keys(QUALITY_PRESETS);

/**
 * Pick a preset: URL param > saved choice > device heuristic.
 * @param {{param?:string|null, stored?:string|null, isMobile?:boolean, cores?:number, memory?:number}} env
 */
export function pickQuality({ param = null, stored = null, isMobile = false, cores = 8, memory = 8 } = {}) {
  for (const v of [param, stored]) if (v && QUALITY_PRESETS[v]) return v;
  if ((cores && cores <= 4) || (memory && memory <= 2)) return 'low';
  if (isMobile && cores && cores <= 6) return 'low';
  return 'high';
}

/**
 * Drawing-buffer size for a canvas of cssW × cssH under a preset. `dpr` = the device's pixel ratio (used up to the preset's `maxRatio`),
 * `scale` = the governor's factor (1 = full; never below one pixel per CSS pixel on high unless the screen itself is coarser).
 */
export function renderSize(preset, cssW, cssH, { dpr = 1, scale = 1 } = {}) {
  const p = typeof preset === 'string' ? QUALITY_PRESETS[preset] ?? QUALITY_PRESETS.high : preset;
  const w = Math.max(1, Math.round(cssW));
  const h = Math.max(1, Math.round(cssH));
  let k = (p.renderScale ?? 1) * Math.min(Math.max(dpr || 1, 0.5), p.maxRatio ?? 1);
  if (p.renderHeight && h * k > p.renderHeight) k = p.renderHeight / h;
  k = Math.min(k, Math.sqrt(MAX_PIXELS / (w * h)));
  k = Math.max(k * scale, Math.min(k, p.name === 'high' ? 1 : (p.minScale ?? 1) * k));
  return { width: Math.max(1, Math.round(w * k)), height: Math.max(1, Math.round(h * k)) };
}

/** Resolution steps of the governor. */
export const RATIO_STEPS = [1, 0.85, 0.72, 0.6, 0.5];
/**
 * Adaptive resolution: feed it the fps of every second; after `patience` slow seconds in a row the scale drops one step (never back up:
 * a picture that keeps changing its sharpness is worse than a slightly softer one). `sample` returns true when the scale changed.
 */
export function createGovernor(preset, { patience = 3, slow = 0.72, steps = RATIO_STEPS } = {}) {
  const p = typeof preset === 'string' ? QUALITY_PRESETS[preset] ?? QUALITY_PRESETS.high : preset;
  const min = p.minScale ?? 0.6;
  let i = 0;
  let bad = 0;
  return {
    get scale() {
      return steps[i];
    },
    get exhausted() {
      return i + 1 >= steps.length || steps[i + 1] < min - 1e-9;
    },
    sample(fps, { busy = false } = {}) {
      if (busy || !(fps > 0)) return false;
      bad = fps < p.maxFps * slow ? bad + 1 : 0;
      if (bad < patience || this.exhausted) return false;
      bad = 0;
      i++;
      return true;
    },
  };
}

/** The next cheaper way to show the board when the first seconds are slow: 'low' | '2d' | null (fast enough). */
export function stepDown(quality, frames, ms, min = 15) {
  if (!shouldFallback(frames, ms, min)) return null;
  return quality === 'high' ? 'low' : '2d';
}

/** Particle count for a burst (0 when particles are off). */
export const particleCount = (preset, base) => Math.round(base * (QUALITY_PRESETS[preset]?.particles ?? 1));

/** Frame-rate probe decision: fall back to 2D when the average over the probe window is below `min`. */
export function shouldFallback(frames, ms, min = 15) {
  if (ms <= 0) return false;
  return (frames * 1000) / ms < min;
}
