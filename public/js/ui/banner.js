// Compact spectator banner (「관전 컷인: 간단히」): other players' minor events as a pill sliding in at the top centre —
// portrait in the player's colour, tag, one line, money chips — for ~2 s, without covering the board or taking input.
//
//   const banner = createBanner(document.body);
//   banner.show(spec, { ms });   // spec = cutin.specFromGroup(...) or {tag, who, text[], chips[], cast[], tone, colors}
//   banner.clear(); banner.busy(); banner.destroy();
import { esc, nameHtml } from '../format.js';
import { hydratePortraits, portraitHtml } from './chara.js';
import { BANNER_MS } from './cutinPolicy.js';
import { toneId } from '../shared/theme.js';

const MAX_QUEUE = 2;

/** @param {{colorOf?: (charId: string) => {main: string}|null, blocked?: () => boolean}} deps  `colorOf` = player colour of the subject */
export function createBanner(root, { colorOf = () => null, blocked = () => !!globalThis.document?.body?.classList.contains('cutin-open') } = {}) {
  const host = document.createElement('div');
  host.className = 'ev-banner';
  host.hidden = true;
  host.setAttribute('role', 'status');
  host.setAttribute('aria-live', 'polite');
  root.appendChild(host);
  const q = [];
  let timer = null;
  let showing = false;
  let current = null; // item on screen

  function paint(item) {
    const { spec } = item;
    const main = spec.cast?.find((m) => m.char.id === spec.speaker)?.char ?? spec.cast?.[0]?.char ?? null;
    const line = (spec.text ?? []).find(Boolean) ?? (spec.lottoText ?? spec.marketText ?? []).find(Boolean) ?? spec.line ?? '';
    const chips = (spec.chips ?? []).slice(0, 3);
    const pc = main ? colorOf(main.id) : null;
    host.style.cssText = pc ? `--ebc:${pc.main}` : '';
    host.dataset.tone = toneId(spec.tone);
    host.dataset.key = spec.key ?? '';
    host.innerHTML = `
      ${main ? `<span class="eb-pt">${portraitHtml(main, { size: 48 })}</span>` : ''}
      <span class="eb-body">
        <span class="eb-tag">${esc(spec.tag ?? '')}${main && !spec.names ? ` · <b>${nameHtml(main.name)}</b>` : ''}</span>
        <span class="eb-line">${esc(line)}</span>
      </span>
      ${chips.length ? `<span class="eb-chips">${chips.map((c) => `<span class="eb-chip ${esc(c.kind ?? '')}">${esc(c.text)}</span>`).join('')}</span>` : ''}`;
    hydratePortraits(host);
    host.hidden = false;
    host.classList.remove('leaving');
    host.classList.remove('in');
    // what stands under the strip (「앞으로 n칸」, the board's banner) moves down by its height
    root.style?.setProperty?.('--eb-h', `${Math.round(host.getBoundingClientRect().height / (parseFloat(getComputedStyle(host).zoom) || 1))}px`);
    host.classList.add('in');
  }

  function next() {
    clearTimeout(timer);
    // a cut-in is open: the strip is hidden under it → wait instead of timing out unseen (merges still land)
    if (q.length && blocked()) {
      current = null;
      showing = true;
      host.hidden = true;
      timer = setTimeout(next, 300);
      return;
    }
    const item = q.shift();
    current = item ?? null;
    if (!item) {
      showing = false;
      host.classList.add('leaving');
      timer = setTimeout(() => {
        if (!showing) host.hidden = true;
      }, 220);
      return;
    }
    showing = true;
    try {
      paint(item);
    } catch (err) {
      console.warn('[banner]', err);
    }
    // a backlog plays faster so the strip keeps up with the game
    const ms = q.length ? Math.min(item.ms, 1400) : item.ms;
    timer = setTimeout(next, ms);
  }

  return {
    element: host,
    /** Queue a banner (backlog capped: the oldest waiting one is dropped). */
    show(spec, { ms = BANNER_MS } = {}) {
      if (!spec) return;
      // mergeable banners (later entrants of one era → 「민수·지영 청년 시대 진입」): one strip, names combined
      if (spec.mergeKey) {
        const same = [current, ...q].find((it) => it?.spec?.mergeKey === spec.mergeKey);
        if (same) {
          same.spec = typeof spec.merge === 'function' ? spec.merge(same.spec) : spec;
          if (same === current && showing) {
            try {
              paint(same);
            } catch (err) {
              console.warn('[banner]', err);
            }
            clearTimeout(timer);
            timer = setTimeout(next, q.length ? Math.min(same.ms, 1400) : same.ms);
          }
          return;
        }
      }
      if (q.length >= MAX_QUEUE) q.shift();
      q.push({ spec, ms });
      if (!showing) next();
    },
    clear() {
      q.length = 0;
      clearTimeout(timer);
      showing = false;
      current = null;
      host.hidden = true;
    },
    busy: () => showing || q.length > 0,
    destroy() {
      clearTimeout(timer);
      q.length = 0;
      host.remove();
    },
  };
}
