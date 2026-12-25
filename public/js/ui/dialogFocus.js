// One keyboard-focus rule for every modal layer (settings / status / card / trade / decision sheets, the join dialog, the character
// picker, the cut-ins): Tab stays inside the top open dialog and closing it gives the focus back to the control that opened it.
//   const off = watchDialog(el, {level = 0, restore = true, also = ''})   el opens / closes with its `hidden` attribute (or leaves the
//                 page); a higher `level` lies on top of a lower one; `also` = selector of layers above it that stay reachable (inbox)
//   keepFocus(root, render)   a re-render that replaces the focused control → its twin gets the focus back (focusKey)
// Pure (node-tested): nextTab(n, i, back), focusKey(el), topDialog(list)
const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Tab inside a ring of n controls, i = the focused one (−1 = outside): the index to jump to, null = the browser's own step is fine. */
export function nextTab(n, i, back = false) {
  if (n < 1) return null;
  if (i < 0) return back ? n - 1 : 0;
  if (back) return i === 0 ? n - 1 : null;
  return i === n - 1 ? 0 : null;
}

/** Selector that finds the same control after its markup was written again (id, name, data-*), null without any. */
export function focusKey(el) {
  if (!el) return null;
  if (el.id) return `#${el.id}`;
  const parts = [];
  if (el.name) parts.push(`[name="${el.name}"]`);
  for (const a of el.attributes ?? []) if (a.name.startsWith('data-') && a.name !== 'data-html' && a.value.length < 80) parts.push(`[${a.name}="${a.value.replace(/["\\]/g, '\\$&')}"]`);
  return parts.length ? parts.join('') : null;
}

/** The dialog on top: the highest level, then the one opened last. */
export function topDialog(list) {
  let top = null;
  for (const d of list) if (d.open && (!top || d.level > top.level || (d.level === top.level && d.at > top.at))) top = d;
  return top;
}

const dialogs = new Set();
let seq = 0;
let wired = false;
const shown = (el) => !!el?.isConnected && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';

function onTab(ev) {
  if (ev.key !== 'Tab' || ev.defaultPrevented || ev.altKey || ev.ctrlKey || ev.metaKey) return;
  const top = topDialog(dialogs);
  if (!top) return;
  const roots = [top.el, ...(top.also ? document.querySelectorAll(top.also) : [])];
  const list = roots.flatMap((r) => [...r.querySelectorAll(FOCUSABLE)]).filter((b) => shown(b) && b.tabIndex >= 0);
  const i = list.indexOf(document.activeElement);
  const inside = i < 0 && top.el.contains(document.activeElement); // the sheet itself (or something not in the ring) has the focus
  const at = inside && !ev.shiftKey ? null : nextTab(list.length, i, ev.shiftKey);
  if (at == null && list.length) return;
  ev.preventDefault();
  list[at]?.focus();
}
/** The last control that had the focus outside a closed dialog is its opener. */
function onFocus(ev) {
  const to = ev.type === 'focusin' ? ev.target : ev.relatedTarget;
  for (const d of dialogs) if (!d.open && !d.el.contains(to)) d.opener = to;
}

function sync(d) {
  const open = d.el.isConnected && !d.el.hidden;
  if (open === d.open) return;
  d.open = open;
  if (open) {
    d.at = ++seq;
    d.key = focusKey(d.opener);
    // a dialog that didn't focus one of its controls takes the focus itself (no ring): Enter must not press the button behind it
    if (d.restore && !d.el.contains(document.activeElement)) {
      d.el.tabIndex = -1;
      d.el.focus({ preventScroll: true });
    }
    return;
  }
  const act = document.activeElement;
  if (!d.restore || (act && act !== document.body && !d.el.contains(act))) return; // the focus has moved on already
  const back = shown(d.opener) ? d.opener : d.key ? [...document.querySelectorAll(d.key)].find(shown) : null;
  back?.focus({ preventScroll: true });
}

export function watchDialog(el, { level = 0, restore = true, also = '' } = {}) {
  if (!wired) {
    wired = true;
    document.addEventListener('keydown', onTab, true);
    for (const t of ['focusin', 'focusout']) document.addEventListener(t, onFocus, true);
  }
  const act = document.activeElement;
  const d = { el, level, restore, also, open: false, at: 0, opener: act && act !== document.body && !el.contains(act) ? act : null, key: null };
  dialogs.add(d);
  const mo = new MutationObserver(() => sync(d));
  mo.observe(el, { attributes: true, attributeFilter: ['hidden'] });
  sync(d);
  return () => {
    mo.disconnect();
    d.el = { isConnected: false, hidden: true, contains: () => false };
    sync(d);
    dialogs.delete(d);
  };
}

/** Run a re-render of `root`; a focused control inside it that was replaced gives its focus to its twin. */
export function keepFocus(root, render) {
  const act = document.activeElement;
  const key = act && act !== root && root.contains(act) ? focusKey(act) : null;
  render();
  if (key && !act.isConnected) root.querySelector(key)?.focus({ preventScroll: true });
}
