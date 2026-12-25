// Chiikawa conversion (CH-1) — lobby character picker (replaces the human customizer, ui/customize.js = legacy).
// A full-screen "make your character" page: the character stands big on a spotlit disc at the left (live 2D rig with action
// buttons, or the 3D board pawn via scene/pawnPreview.js), an icon panel at the right with tabs 캐릭터 · 머리 · 얼굴 · 목 · 손 · 등
// (selected = yellow + ✓, 「없음」 first), the MCs comment below, key hints in the footer. 🎲 random look / slot. Two players may
// pick the same character. Styles: css/picker.css.
//   openCharaPicker(host, {title, titleName?, initial: {name, avatar}, submitLabel, onSave({name, avatar}), onCancel, meta, color, mc})
//     → {destroy, getAvatar}
// Pure helpers (node-tested): propThumbCrop, randomizeSlot, autoName, rosterCardsModel, propsSummary, pickLines.
import { watchDialog } from './dialogFocus.js';
import { charaSvg, renderChara } from './chara.js';
import { bindNameInput } from './nameInput.js';
import { createTalk, sfx } from './menuKit.js';
import { NAME_MAX, cleanName, nameFits, nameLength } from '../format.js';
import { PROP_SLOTS, normalizeLook, propInfo, propList, propSlots, randomLook, rosterInfo, rosterList } from '../shared/roster.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** Crop of a prop thumbnail (the slot's region of the current character). */
export function propThumbCrop(slot) {
  return slot === 'head' ? 'head' : slot === 'face' ? 'face' : slot === 'neck' ? 'bust' : 'fit';
}

/** Random prop for one slot (always a change when the slot has ≥ 2 choices incl. 「없음」). */
export function randomizeSlot(look, slot, meta = null, rnd = Math.random) {
  const opts = [null, ...propList(meta, slot).map((p) => p.id)];
  const cur = look.props?.[slot] ?? null;
  const pool = opts.filter((id) => id !== cur);
  const pick = pool.length ? pool[Math.floor(rnd() * pool.length) % pool.length] : cur;
  const props = { ...(look.props ?? {}) };
  if (pick) props[slot] = pick;
  else delete props[slot];
  return { ...look, props };
}

/** The name field follows the chosen character until the player types their own name. */
export function autoName(current, prevLook, nextLook, meta = null) {
  const prev = prevLook ? rosterInfo(normalizeLook(prevLook, meta).character, meta).name : '';
  const cur = String(current ?? '');
  if (cur && cur !== prev) return cur;
  return rosterInfo(normalizeLook(nextLook, meta).character, meta).name;
}

/** Roster cards view model [{id, name, icon, desc, traits, on}]. */
export function rosterCardsModel(look, meta = null) {
  const cur = normalizeLook(look, meta).character;
  return rosterList(meta).map((c) => {
    const info = rosterInfo(c.id, meta);
    return { id: info.id, name: info.name, icon: info.icon, desc: info.desc, traits: info.traits, on: info.id === cur };
  });
}

/** Short description of the chosen props ("🎀 리본 · 🎈 풍선"). */
export function propsSummary(look, meta = null) {
  return PROP_SLOTS.map((s) => look.props?.[s])
    .filter(Boolean)
    .map((id) => propInfo(id, meta))
    .filter(Boolean)
    .map((p) => `${p.icon} ${p.name}`);
}

const HOYA_PROP = ['우와, {p}! 딱이다멍!', '{p}! 방송국이 난리 났다멍!', '{p}라니, 센스 최고다멍!'];
const BOMI_PROP = ['{p}… 나쁘지 않습니다.', '{p}, 카메라에 잘 나옵니다.', '흥, {p} 정도는 되어야 합니다.'];
/** What the MCs say about a choice — pure: `{name, traits}` of the character or `{prop}` (a name), `n` = how many choices so far. */
export function pickLines({ name = '', traits = [], prop = null } = {}, n = 0) {
  if (prop) {
    const hoya = n % 2 === 0;
    const pool = hoya ? HOYA_PROP : BOMI_PROP;
    return [{ speaker: hoya ? 'hoya' : 'bomi', line: pool[Math.floor(n / 2) % pool.length].replace('{p}', `「${prop}」`), expression: 'joy', pose: hoya ? 'clap' : 'idle' }];
  }
  return [
    { speaker: 'hoya', line: `「${name}」 등장이다멍!${traits.length ? ` 별명은 ${traits.map((t) => `「${t}」`).join(' · ')}!` : ''}`, expression: 'joy', pose: 'wave' },
    { speaker: 'bomi', line: '위 칸을 눌러 소품도 골라 주십시오. 이름은 마음대로 바꿔도 됩니다.', expression: 'neutral', pose: 'mic' },
  ];
}

function want3dPreview() {
  try {
    if (localStorage.getItem('jinsei.boardMode') === '2d') return false;
  } catch {
    /* storage unavailable */
  }
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    return !!gl;
  } catch {
    return false;
  }
}

const PREVIEW_ACTIONS = [
  { id: 'wave', icon: '👋', label: '인사' },
  { id: 'jump', icon: '🎉', label: '점프' },
  { id: 'cheer', icon: '🙌', label: '만세' },
  { id: 'cry', icon: '😭', label: '울기' },
];
const ACTION_FACE = { wave: 'joy', jump: 'joy', cheer: 'joy', cry: 'cry' };
const CHARA_TAB = 'chara';

/**
 * The picker page in `host` (fixed, full screen).
 * @param {{color?: string, mc?: boolean}} o color = the player's colour (disc, name plate), mc = the MCs talk (default)
 * @returns {{destroy(): void, getAvatar(): object}}
 */
export function openCharaPicker(host, { title = '캐릭터 고르기', titleName = '', initial = {}, submitLabel = '저장', onSave, onCancel, meta = null, color = '', mc = true } = {}) {
  let look = initial.avatar ? normalizeLook(initial.avatar, meta) : randomLook(meta, Math.random, { maxProps: 1 });
  let tab = CHARA_TAB; // 'chara' | a prop slot
  if (initial.avatar) {
    try {
      const saved = localStorage.getItem('jinsei.cpSlot');
      if (PROP_SLOTS.includes(saved)) tab = saved;
    } catch {
      /* ignore */
    }
  }
  let busy = false;
  let destroyed = false;
  let view = '2d';
  let preview3d = null;
  let picks = 0;
  const can3d = want3dPreview();
  const TABS = [{ id: CHARA_TAB, name: '캐릭터', icon: '🐹' }, ...propSlots(meta)];

  host.innerHTML = `
    <div class="cz-overlay cp-overlay">
      <form class="customizer cp gx-star-bg" novalidate role="dialog" aria-modal="true" aria-label="${esc(titleName ? `「${titleName}」 ${title}` : title)}"${color ? ` style="${esc(color)}"` : ''}>
        <h2 class="tab-title cp-title">${titleName ? `<span class="cp-tn">「<bdi>${esc(titleName)}</bdi></span><span>」 ${esc(title)}</span>` : esc(title)}</h2>
        <button type="button" class="gw-x cp-x" data-act="cancel" data-sfx="cancel" aria-label="닫기">✕</button>
        <section class="cp-stage">
          <div class="cp-light" aria-hidden="true"></div>
          <div class="cp-disc" aria-hidden="true"></div>
          <div class="cp-preview" aria-live="polite">
            <div class="cp-2d"></div>
            <canvas class="cz-3d" width="260" height="260" hidden aria-label="3D 미리보기"></canvas>
          </div>
          <div class="cp-acts" role="group" aria-label="동작 미리보기">
            ${PREVIEW_ACTIONS.map((a) => `<button type="button" class="cp-act" data-action="${a.id}" data-sfx="pop" title="${esc(a.label)}" aria-label="${esc(a.label)}"><i>${a.icon}</i><span>${esc(a.label)}</span></button>`).join('')}
          </div>
          <div class="cp-view" role="group" aria-label="미리보기 방식"${can3d ? '' : ' hidden'}>
            <button type="button" data-view="2d" aria-pressed="true">그림</button><button type="button" data-view="3d" aria-pressed="false">말판<span> 모습</span></button>
          </div>
          <label class="cp-name">
            <span>이름 <span class="name-count" data-name-count aria-live="polite"></span></span>
            <input name="name" maxlength="40" required placeholder="캐릭터 이름 (12자까지)" value="${esc(initial.name ?? '')}" autocomplete="off">
          </label>
          <p class="form-error" role="alert"></p>
        </section>
        <section class="cp-panel">
          <div class="cp-slots" role="tablist" aria-label="꾸미기 자리">
            ${TABS.map((s) => `<button type="button" role="tab" id="cp-tab-${s.id}" data-slot="${s.id}" data-sfx="tab" aria-controls="cp-grid" aria-selected="false" tabindex="-1"><i>${esc(s.icon)}</i><span>${esc(s.name)}</span></button>`).join('')}
          </div>
          <div class="cp-strip"><b></b><span></span></div>
          <div class="cp-gridbox" id="cp-grid" role="tabpanel">
            <div class="cp-roster" role="radiogroup" aria-label="캐릭터"></div>
            <div class="cp-props" id="cp-props" role="radiogroup" aria-label="소품" hidden></div>
          </div>
          <div class="cp-randoms">
            <button type="button" class="btn small" data-act="random-slot">🎲 이 자리만 랜덤</button>
            <button type="button" class="btn small" data-act="random">🎲 전체 랜덤</button>
          </div>
        </section>
        <div class="cp-talk"></div>
        <div class="cp-go"><button type="submit" class="btn primary cp-submit" data-sfx="confirm">${esc(submitLabel)}</button></div>
        <footer class="kbar cp-bar">
          <button type="button" class="kh" data-act="cancel" data-sfx="cancel"><kbd>Esc</kbd><span>돌아가기</span></button>
          <button type="button" class="kh" data-act="random"><kbd>R</kbd><span>전체 랜덤</span></button>
          <span class="kh cp-arrows"><kbd>←→</kbd><span>고르기</span></span>
          <span class="kh right"><kbd>Enter</kbd><span>선택</span></span>
        </footer>
      </form>
    </div>`;

  const form = host.querySelector('form');
  const nameInput = form.elements.name;
  bindNameInput(nameInput, form.querySelector('[data-name-count]'));
  // a long name shrinks to fit its plate (a field can't do that by itself)
  nameInput.addEventListener('input', () => nameInput.style.setProperty('--fit', Math.min(1, 7.5 / Math.max(1, nameLength(nameInput.value))).toFixed(2)));
  if (!nameInput.value) nameInput.value = rosterInfo(look.character, meta).name;
  nameInput.dispatchEvent(new Event('input'));
  const errEl = form.querySelector('.form-error');
  const prev2d = form.querySelector('.cp-2d');
  const canvas3d = form.querySelector('.cz-3d');
  const rosterEl = form.querySelector('.cp-roster');
  const propsEl = form.querySelector('.cp-props');
  const stripB = form.querySelector('.cp-strip b');
  const stripS = form.querySelector('.cp-strip span');
  const talk = mc ? createTalk({ ids: ['hoya', 'bomi'] }) : null;
  if (talk) form.querySelector('.cp-talk').append(talk.el);
  form.classList.toggle('no-mc', !talk);
  document.body.classList.add('cz-open');
  const unwatch = watchDialog(host.querySelector('.cp-overlay')); // Tab stays in, the opener gets the focus back

  // roster cards: one live (idle) figure each, built once
  rosterEl.innerHTML = rosterCardsModel(look, meta)
    .map((c) => `<button type="button" class="cp-card" role="radio" aria-checked="false" tabindex="-1" data-char="${esc(c.id)}" title="${esc(c.desc)}"><span class="cp-fig"></span><b>${esc(c.name)}</b></button>`)
    .join('');
  for (const card of rosterEl.querySelectorAll('.cp-card')) {
    const fig = renderChara({ character: card.dataset.char, props: {} }, { size: 104, crop: 'fit', meta, title: card.querySelector('b').textContent });
    card.querySelector('.cp-fig').replaceWith(fig);
  }

  let previewEl = null;
  function refreshPreview(pop = false) {
    previewEl?.stop?.();
    previewEl = renderChara(look, { size: 420, crop: 'fit', meta, title: '미리보기', pose: 'idle' });
    prev2d.replaceChildren(previewEl);
    if (!pop) return;
    prev2d.classList.remove('pop');
    void prev2d.offsetWidth; // replay
    prev2d.classList.add('pop');
  }
  /** The dark strip over the grid names what the cursor stands on (else the current choice). */
  function strip(el = null) {
    const isChara = tab === CHARA_TAB;
    if (isChara) {
      const c = rosterInfo(el?.dataset.char ?? look.character, meta);
      stripB.textContent = `${c.icon} ${c.name}`;
      stripS.textContent = c.desc ?? '';
      return;
    }
    const id = el ? el.dataset.prop : look.props?.[tab];
    const p = id ? propInfo(id, meta) : null;
    stripB.textContent = p ? `${p.icon} ${p.name}` : '없음';
    const all = propsSummary(look, meta);
    stripS.textContent = all.length ? `지금 소품: ${all.join(' · ')}` : '소품은 자리마다 하나씩, 겹쳐서 꾸밀 수 있어요';
  }

  function renderProps() {
    if (tab === CHARA_TAB) return;
    const crop = propThumbCrop(tab);
    const cur = look.props?.[tab] ?? null;
    const thumb = (id) => {
      const props = { ...(look.props ?? {}) };
      if (id) props[tab] = id;
      else delete props[tab];
      return charaSvg({ character: look.character, props }, { size: 96, crop, meta, shadow: false });
    };
    const cell = (id, name, art) =>
      `<button type="button" class="cp-prop${(id || null) === cur ? ' on' : ''}" role="radio" aria-checked="${(id || null) === cur}" tabindex="${(id || null) === cur ? 0 : -1}" data-prop="${esc(id)}" title="${esc(name)}"><span class="cp-thumb">${art}</span><b>${esc(name)}</b></button>`;
    propsEl.innerHTML = cell('', '없음', '<i class="cp-none" aria-hidden="true"></i>') + propList(meta, tab).map((p) => cell(p.id, p.name, thumb(p.id))).join('');
  }

  function syncRoster() {
    for (const card of rosterEl.querySelectorAll('.cp-card')) {
      const on = card.dataset.char === look.character;
      card.classList.toggle('on', on);
      card.setAttribute('aria-checked', String(on));
      if (!rosterEl.contains(document.activeElement)) card.tabIndex = on ? 0 : -1;
    }
  }

  function selectSlot(id, focus = false) {
    tab = id;
    for (const b of form.querySelectorAll('[data-slot]')) {
      const on = b.dataset.slot === id;
      b.setAttribute('aria-selected', String(on));
      b.tabIndex = on ? 0 : -1;
      if (on && focus) b.focus();
      if (on) b.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    }
    if (id !== CHARA_TAB) {
      try {
        localStorage.setItem('jinsei.cpSlot', id);
      } catch {
        /* ignore */
      }
    }
    rosterEl.hidden = id !== CHARA_TAB;
    propsEl.hidden = id === CHARA_TAB;
    form.querySelector('[data-act="random-slot"]').disabled = id === CHARA_TAB;
    form.querySelector('.cp-gridbox').scrollTop = 0;
    renderProps();
    strip();
  }

  function setLook(next, { keepFocus = null, say = null } = {}) {
    const prevLook = look;
    look = normalizeLook(next, meta);
    nameInput.value = autoName(cleanName(nameInput.value), prevLook, look, meta);
    nameInput.dispatchEvent(new Event('input'));
    refreshPreview(true);
    syncRoster();
    renderProps();
    strip();
    preview3d?.set(look);
    if (keepFocus) form.querySelector(keepFocus)?.focus({ preventScroll: true });
    if (say) talk?.say(pickLines(say, picks++), { key: `p${picks}`, loop: false });
  }
  const introduce = () => {
    const c = rosterInfo(look.character, meta);
    return { name: c.name, traits: c.traits ?? [] };
  };

  function setView(next) {
    view = next === '3d' && can3d ? '3d' : '2d';
    for (const b of form.querySelectorAll('[data-view]')) b.setAttribute('aria-pressed', String(b.dataset.view === view));
    prev2d.hidden = view !== '2d';
    form.querySelector('.cp-stage').dataset.view = view;
    canvas3d.hidden = view !== '3d' || !preview3d;
    if (view === '3d' && !preview3d) {
      import('../scene/pawnPreview.js')
        .then(({ createPawnPreview }) => {
          if (destroyed) return;
          const box = form.querySelector('.cp-preview');
          preview3d = createPawnPreview(canvas3d, { defs: meta, size: Math.round(Math.max(260, Math.min(620, box.clientWidth, box.clientHeight))) });
          preview3d.set(look);
          canvas3d.hidden = view !== '3d';
        })
        .catch(() => {
          setView('2d');
          form.querySelector('.cp-view').hidden = true;
        });
    }
  }
  function playAction(action) {
    if (view === '3d') return preview3d?.play(action === 'jump' || action === 'wave' ? 'hop' : 'cheer');
    if (!previewEl) return;
    const el = previewEl;
    el.setState({ expression: ACTION_FACE[action] ?? 'joy' });
    const done = action === 'cry' ? el.play('cry', { times: 3 }) : action === 'jump' ? el.play('jump') : el.play(action, { times: 2 });
    done.then(() => el === previewEl && el.setState({ expression: 'neutral' }));
  }
  function randomAll() {
    setLook(randomLook(meta), { say: introduce() });
    talk?.say(pickLines(introduce(), 0), { key: `r${picks++}`, loop: false });
    sfx('sparkle');
  }

  // ----- events -----
  form.addEventListener('click', (ev) => {
    const card = ev.target.closest('.cp-card');
    if (card) {
      if (card.dataset.char !== look.character) {
        const c = rosterInfo(card.dataset.char, meta);
        setLook({ ...look, character: card.dataset.char }, { say: { name: c.name, traits: c.traits ?? [] } });
      } else playAction('jump');
      return;
    }
    const prop = ev.target.closest('.cp-prop');
    if (prop) {
      const props = { ...(look.props ?? {}) };
      if (prop.dataset.prop) props[tab] = prop.dataset.prop;
      else delete props[tab];
      setLook({ ...look, props }, { keepFocus: `.cp-prop[data-prop="${CSS.escape(prop.dataset.prop)}"]`, say: prop.dataset.prop ? { prop: propInfo(prop.dataset.prop, meta)?.name } : null });
      return;
    }
    const tb = ev.target.closest('[data-slot]');
    if (tb) return selectSlot(tb.dataset.slot);
    const v = ev.target.closest('[data-view]');
    if (v) return setView(v.dataset.view);
    const a = ev.target.closest('[data-action]');
    if (a) return playAction(a.dataset.action);
    const act = ev.target.closest('[data-act]')?.dataset.act;
    if (act === 'random') randomAll();
    else if (act === 'random-slot' && tab !== CHARA_TAB) {
      const next = randomizeSlot(look, tab, meta);
      const id = next.props?.[tab];
      setLook(next, { say: id ? { prop: propInfo(id, meta)?.name } : null });
    } else if (act === 'cancel') onCancel?.();
  });
  for (const [on, off] of [['mouseover', 'mouseout'], ['focusin', 'focusout']]) {
    form.addEventListener(on, (ev) => {
      const el = ev.target.closest?.('.cp-card, .cp-prop');
      if (el) strip(el);
    });
    form.addEventListener(off, (ev) => ev.target.closest?.('.cp-card, .cp-prop') && strip());
  }

  form.addEventListener('keydown', (ev) => {
    const tb = ev.target.closest?.('[data-slot]');
    if (tb && ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(ev.key)) {
      ev.preventDefault();
      const ids = TABS.map((t) => t.id);
      const n = ids.length;
      const i = ids.indexOf(tb.dataset.slot);
      const j = ev.key === 'Home' ? 0 : ev.key === 'End' ? n - 1 : (i + (ev.key === 'ArrowRight' ? 1 : -1) + n) % n;
      selectSlot(ids[j], true);
      return;
    }
    const item = ev.target.closest?.('.cp-card, .cp-prop');
    if (item && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(ev.key)) {
      ev.preventDefault();
      const items = [...item.parentElement.children];
      const i = items.indexOf(item);
      const cols = Math.max(1, items.filter((b) => b.offsetTop === items[0].offsetTop).length);
      const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -cols, ArrowDown: cols }[ev.key];
      const j = ev.key === 'Home' ? 0 : ev.key === 'End' ? items.length - 1 : Math.min(items.length - 1, Math.max(0, i + step));
      for (const b of items) b.tabIndex = b === items[j] ? 0 : -1;
      items[j].focus();
      items[j].scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
      return;
    }
    if (item && (ev.key === 'Enter' || ev.key === ' ')) {
      ev.preventDefault();
      item.click();
      return;
    }
    if (ev.key === 'Escape') {
      ev.preventDefault();
      onCancel?.();
    } else if ((ev.key === 'r' || ev.key === 'R' || ev.key === 'ㄱ') && !ev.isComposing && !ev.ctrlKey && !ev.metaKey && !ev.target.closest?.('input')) {
      ev.preventDefault();
      randomAll();
    }
  });

  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (busy) return;
    const name = cleanName(nameInput.value); // same cleaning as the server (invisible / bidi characters)
    if (!name) {
      errEl.textContent = '이름을 입력하세요.';
      nameInput.focus();
      return;
    }
    if (!nameFits(name)) {
      errEl.textContent = `이름은 ${NAME_MAX}자까지 쓸 수 있어요.`;
      nameInput.focus();
      return;
    }
    busy = true;
    errEl.textContent = '';
    try {
      await onSave?.({ name, avatar: { character: look.character, props: { ...(look.props ?? {}) } } });
    } catch (err) {
      errEl.textContent = err.message || '저장하지 못했습니다.';
    } finally {
      busy = false;
    }
  });

  refreshPreview();
  syncRoster();
  selectSlot(tab);
  setView('2d');
  talk?.say(pickLines(introduce(), 0), { key: 'intro' });
  requestAnimationFrame(() => !destroyed && form.querySelector(tab === CHARA_TAB ? '.cp-card.on' : '.cp-prop.on')?.focus({ preventScroll: true }));

  return {
    getAvatar: () => ({ character: look.character, props: { ...(look.props ?? {}) } }),
    destroy() {
      destroyed = true;
      previewEl?.stop?.();
      talk?.destroy();
      for (const f of rosterEl.querySelectorAll('.chara')) f.stop?.();
      preview3d?.dispose();
      preview3d = null;
      host.innerHTML = '';
      document.body.classList.remove('cz-open');
      unwatch();
    },
  };
}
