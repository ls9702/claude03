// 룰렛 실력 모드 — the aim panel (DOM). Opens instead of a direct spin for my current character in a skill-mode
// room (spin dock button, floating spin button, 3D roulette tap): 📱 흔들기 (DeviceMotion) or 👆 버튼으로 (a sweeping
// gauge + 「멈춰!」 / Space / Enter) → a target 1..10 → `onAim(target, input)` sends the spin. The chosen input is
// remembered (localStorage `jinsei.rouletteInput`). 「빠를수록 위험」: while aiming, the odds line shows the number under the
// needle / the live shake meter (「🎯 10 → 명중 25% · ±1 35% · …」), bars under the cells show where it can land and `onPoint` tells
// the big wheel the same. The cells have the colours of the wheel's segments.
// Pure helpers live in rouletteSkill.js.
import { wheelFaces } from '../shared/roulette.js';
import { ROULETTE_COLORS } from '../shared/theme.js';
import {
  DEADLINE_WARN_MS,
  SHAKE,
  accelToTarget,
  aimRiskText,
  aimCells,
  createShakeMeter,
  defaultInput,
  detectShakeEnv,
  gaugePosition,
  gaugeTarget,
  jitterHint,
  loadInputPref,
  motionMagnitude,
  saveInputPref,
  shakeSupport,
} from './rouletteSkill.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
const storage = () => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
};

/** iOS motion permission for this page (asked once from a tap). */
let motionPermission = null;

/**
 * @param {HTMLElement} host  where the panel element is appended
 * @param {{onAim: (target: number, input: 'shake'|'gauge') => Promise<boolean>|boolean, getMeta?: () => object,
 *   now?: () => number, win?: Window, onToggle?: (open: boolean) => void}} deps  `now` = server clock (turn deadline);
 *   `onAim` → true = spun; `onToggle` = opened / closed (the board's camera makes room); `onPoint({cell, reach, pick?} | null)` = the
 *   cell under the needle, the chance of every segment, the final pick (→ the wheel)
 */
export function createSkillPanel(host, { onAim, getMeta = () => null, now = () => Date.now(), win = window, onToggle = null, onPoint = null } = {}) {
  const el = document.createElement('div');
  el.className = 'skill-panel';
  el.hidden = true;
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', '실력 룰렛');
  el.dataset.el = 'skillpanel';
  host.appendChild(el);

  const S = {
    open: false,
    charId: null,
    name: '',
    input: 'gauge',
    deadlineAt: null,
    // 큰 수 / 작은 수 카드: {min, max, text} (cells outside are shaded — the server clamps the result into the range)
    limit: null,
    sending: false,
    // gauge
    gaugeT0: 0,
    stopped: false,
    raf: 0,
    // shake
    meter: createShakeMeter(),
    listening: false,
    lastSample: 0,
    enabledAt: 0,
    tick: 0,
    env: detectShakeEnv(win),
  };

  function support() {
    return shakeSupport(S.env, motionPermission);
  }

  // ---------- markup ----------
  function cellsHtml(kind) {
    let out = '';
    wheelFaces(S.limit).forEach((v, i) => (out += `<span class="sk-cell" style="--cc: ${ROULETTE_COLORS[i]}" data-v="${v}">${v}</span>`));
    return `<div class="sk-cells ${kind}">${out}</div>`;
  }

  function render() {
    const sup = support();
    const body =
      S.input === 'gauge'
        ? `<div class="sk-gauge" data-sk="gauge">${cellsHtml('gauge')}<div class="sk-needle" data-sk="needle"></div></div>
           <button type="button" class="btn primary sk-stop" data-sk="stop">✋ 멈춰!</button>
           <p class="small muted sk-tip">바늘이 원하는 숫자 위에 올 때 누르세요 · Space / Enter도 돼요</p>`
        : sup.ok && !sup.needsPermission
          ? `<div class="sk-meter" data-sk="meter">${cellsHtml('meter')}</div>
             <p class="sk-status" data-sk="status" aria-live="polite">📱 휴대폰을 흔들어 주세요!</p>
             <p class="small muted sk-tip">약하게 흔들면 작은 수, 세게 흔들면 큰 수</p>`
          : sup.needsPermission
            ? `<p class="sk-status">흔들기를 쓰려면 한 번만 허락해 주세요.</p>
               <button type="button" class="btn primary sk-enable" data-sk="enable">📱 흔들기 켜기</button>
               <p class="small muted sk-tip">약하게 흔들면 작은 수, 세게 흔들면 큰 수</p>`
            : `<p class="sk-status sk-na">${esc(sup.reason)}</p>
               <button type="button" class="btn sk-to-gauge" data-sk="to-gauge">👆 버튼으로 하기</button>`;
    el.innerHTML = `
      <div class="sk-box">
        <div class="sk-head">
          <b class="sk-title">🎯 실력 룰렛 · <bdi>${esc(S.name)}</bdi></b>
          <button type="button" class="btn tiny ghost sk-close" data-sk="close" aria-label="닫기">✕</button>
        </div>
        <div class="sk-tabs" role="tablist" aria-label="입력 방식">
          <button type="button" role="tab" class="sk-tab${S.input === 'shake' ? ' on' : ''}" data-sk-input="shake" aria-selected="${S.input === 'shake'}">📱 흔들기</button>
          <button type="button" role="tab" class="sk-tab${S.input === 'gauge' ? ' on' : ''}" data-sk-input="gauge" aria-selected="${S.input === 'gauge'}">👆 버튼으로</button>
        </div>
        <div class="sk-body" data-sk="body">${body}</div>
        <p class="sk-result" data-sk="result" aria-live="assertive" hidden></p>
        <p class="sk-lim" data-sk="lim"${S.limit ? '' : ' hidden'}>${esc(S.limit?.text ?? '')}</p>
        <p class="small muted sk-odds" data-sk="odds" aria-live="off">${esc(jitterHint(getMeta()))}</p>
        <p class="small muted sk-loop">💡 큰 숫자일수록 멀리 가서 💵 월급날·🎪 찬스 광장을 자주 만나지만, 더 크게 빗나가요 (빠를수록 위험!)</p>
        <p class="sk-warn" data-sk="warn" hidden>⏰ 곧 자동으로 돌아가요! 서둘러요</p>
      </div>`;
    applyLimit();
    riskShown = undefined;
    showRisk(null);
    if (S.input === 'gauge') startGauge();
    else stopGauge();
    if (S.input === 'shake' && sup.ok && !sup.needsPermission) listen(true);
    else listen(false);
    tickWarn();
  }

  /**
   * 「빠를수록 위험」: the odds of the number being aimed at (needle cell / live shake level / the pick) in the odds line
   * and a bar under every cell it can land on (height = chance). null → the general hint, no bars.
   */
  let riskShown = null;
  function showRisk(t, cell = null, pick = false) {
    const key = t == null ? null : `${t}/${cell}/${pick}`;
    if (key === riskShown) return;
    riskShown = key;
    const odds = el.querySelector('[data-sk="odds"]');
    // (phones: one line; the bars and the wheel show the rest)
    if (odds) odds.innerHTML = `<span class="sk-long">${esc(jitterHint(getMeta(), t)).replace(/(±\d+|명중) (?=\d)/g, '$1\u00a0')}</span><span class="sk-short">${esc(t == null ? '작은 숫자일수록 정확해요' : aimRiskText(getMeta(), t))}</span>`;
    const cells = aimCells(getMeta(), t);
    el.querySelectorAll('.sk-cells').forEach((row) => {
      row.querySelectorAll('.sk-cell').forEach((c) => {
        const p = cells[Number(c.dataset.v) - 1]?.p ?? 0;
        c.classList.toggle('reach', t != null && p > 0);
        if (t != null && p > 0) c.style.setProperty('--p', p.toFixed(3));
        else c.style.removeProperty('--p');
      });
    });
    if (S.open) onPoint?.(t == null ? { cell: null, reach: null } : { cell, reach: wheelFaces(S.limit).map((v) => cells[v - 1]?.p ?? 0), ...(pick ? { pick: t } : {}) });
  }

  /** A 큰 수 / 작은 수 card prints its numbers on the cells, like on the wheel (6 6 7 7 8 8 9 9 10 10): `aimed(cell)` = what a cell reads. */
  const aimed = (cell) => wheelFaces(S.limit)[cell - 1] ?? cell;
  function applyLimit() {
    const lim = S.limit;
    el.classList.toggle('limited', !!lim);
    const faces = wheelFaces(lim);
    el.querySelectorAll('.sk-cells').forEach((row) =>
      row.querySelectorAll('.sk-cell').forEach((c, i) => {
        c.dataset.v = String(faces[i]);
        c.textContent = String(faces[i]);
      }),
    );
    const p = el.querySelector('[data-sk="lim"]');
    if (p) {
      p.hidden = !lim;
      p.textContent = lim?.text ?? '';
    }
  }

  // ---------- gauge ----------
  function startGauge() {
    stopGauge();
    S.stopped = false;
    S.gaugeT0 = performance.now();
    const needle = el.querySelector('[data-sk="needle"]');
    const cells = [...el.querySelectorAll('.sk-cells.gauge .sk-cell')];
    let lastCell = 0;
    const frame = () => {
      if (!S.open || S.stopped || S.input !== 'gauge') return;
      const { pos } = gaugePosition(performance.now() - S.gaugeT0);
      if (needle) needle.style.left = `${(pos * 100).toFixed(2)}%`;
      const v = gaugeTarget(pos);
      if (v !== lastCell) {
        cells[lastCell - 1]?.classList.remove('hot');
        cells[v - 1]?.classList.add('hot');
        lastCell = v;
        showRisk(aimed(v), v);
      }
      S.raf = requestAnimationFrame(frame);
    };
    S.raf = requestAnimationFrame(frame);
  }
  function stopGauge() {
    if (S.raf) cancelAnimationFrame(S.raf);
    S.raf = 0;
  }
  function stopNeedle() {
    if (!S.open || S.input !== 'gauge' || S.stopped || S.sending) return;
    S.stopped = true;
    stopGauge();
    const { pos } = gaugePosition(performance.now() - S.gaugeT0);
    const needle = el.querySelector('[data-sk="needle"]');
    if (needle) needle.style.left = `${(pos * 100).toFixed(2)}%`;
    submit(aimed(gaugeTarget(pos)), 'gauge', gaugeTarget(pos));
  }

  // ---------- shake ----------
  function onMotion(ev) {
    if (!S.open || S.input !== 'shake' || S.sending) return;
    const mag = motionMagnitude(ev);
    if (mag == null) return;
    const t = performance.now();
    S.lastSample = t;
    const st = S.meter.feed(mag, t);
    const meterCells = el.querySelectorAll('.sk-cells.meter .sk-cell');
    const live = st.phase === 'wait' ? accelToTarget(st.level) : st.target;
    meterCells.forEach((c, i) => c.classList.toggle('lit', i < live));
    showRisk(st.phase === 'wait' ? null : aimed(live), live);
    const status = el.querySelector('[data-sk="status"]');
    if (status && st.phase === 'shaking') status.textContent = `🔥 ${aimed(st.target)}! 멈추면 결정돼요`;
    if (st.phase === 'done') submit(aimed(st.target), 'shake', st.target);
  }
  function listen(on) {
    if (on && !S.listening) {
      S.meter.reset();
      S.enabledAt = performance.now();
      S.lastSample = 0;
      win.addEventListener('devicemotion', onMotion);
      S.listening = true;
    } else if (!on && S.listening) {
      win.removeEventListener('devicemotion', onMotion);
      S.listening = false;
    }
  }
  async function enableMotion() {
    try {
      const r = await win.DeviceMotionEvent.requestPermission();
      motionPermission = r === 'granted' ? 'granted' : 'denied';
    } catch {
      motionPermission = 'denied';
    }
    if (motionPermission === 'denied') {
      S.input = 'gauge';
      saveInputPref(storage(), 'gauge');
    }
    if (S.open) render();
  }

  // ---------- result ----------
  async function submit(target, input, cell = target) {
    if (S.sending) return;
    S.sending = true;
    listen(false);
    const t = target;
    const res = el.querySelector('[data-sk="result"]');
    if (res) {
      res.hidden = false;
      res.innerHTML = `🎯 <b>${t}</b>!`;
    }
    showRisk(t, cell, true);
    (el.querySelector(`.sk-cell.hot[data-v="${t}"]`) ?? el.querySelector(`.sk-cells .sk-cell[data-v="${t}"]`))?.classList.add('pick');
    el.classList.add('picked');
    await new Promise((r) => setTimeout(r, 450));
    let ok = false;
    try {
      ok = !!(await onAim(t, input));
    } catch {
      ok = false;
    }
    S.sending = false;
    el.classList.remove('picked');
    if (ok || !S.open) close();
    else render(); // refused (state moved on / network) → try again or close
  }

  // ---------- deadline / sensor watchdog ----------
  function tickWarn() {
    const warn = el.querySelector('[data-sk="warn"]');
    if (warn) {
      const left = S.deadlineAt ? Number(S.deadlineAt) - now() : Infinity;
      warn.hidden = !(left < DEADLINE_WARN_MS);
      if (left < DEADLINE_WARN_MS) warn.textContent = `⏰ ${Math.max(0, Math.ceil(left / 1000))}초 뒤 자동으로 돌아가요! 서둘러요`;
    }
    if (S.listening && !S.lastSample && performance.now() - S.enabledAt > SHAKE.noSensorMs) {
      const status = el.querySelector('[data-sk="status"]');
      if (status && !status.dataset.nosensor) {
        status.dataset.nosensor = '1';
        status.innerHTML = '📱 흔들어 주세요! <small class="muted">(센서 신호가 없으면 「👆 버튼으로」를 눌러요)</small>';
      }
    }
  }

  // ---------- events ----------
  el.addEventListener('click', (ev) => {
    const t = ev.target;
    const tab = t.closest('[data-sk-input]');
    if (tab) {
      if (S.sending) return;
      S.input = tab.dataset.skInput;
      saveInputPref(storage(), S.input);
      render();
      return;
    }
    const act = t.closest('[data-sk]')?.dataset.sk;
    if (act === 'close') close();
    else if (act === 'stop') stopNeedle();
    else if (act === 'enable') enableMotion();
    else if (act === 'to-gauge') {
      S.input = 'gauge';
      saveInputPref(storage(), 'gauge');
      render();
    }
  });
  const onKey = (ev) => {
    if (!S.open) return;
    if (ev.key === 'Escape') {
      close();
      return;
    }
    if (S.input !== 'gauge' || (ev.key !== ' ' && ev.key !== 'Enter')) return;
    // the key that opened the panel is still down: its repeats (and its click on 「멈춰!」, which has the focus) are not a stop
    if (ev.repeat) {
      if (!ev.target?.closest?.('[data-sk-input], [data-sk="close"]')) ev.preventDefault();
      return;
    }
    const tag = ev.target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (ev.target?.closest?.('[data-sk-input], [data-sk="close"]')) return; // Enter on a tab / ✕ keeps its own meaning
    ev.preventDefault();
    stopNeedle();
  };

  function open({ charId, name, deadlineAt = null, limit = null } = {}) {
    const same = S.open && S.charId === charId;
    S.charId = charId;
    S.name = name ?? '';
    S.deadlineAt = deadlineAt;
    const limKey = JSON.stringify(limit ?? null);
    const limChanged = limKey !== JSON.stringify(S.limit ?? null);
    S.limit = limit ?? null;
    if (same) {
      if (limChanged) applyLimit();
      return;
    }
    S.env = detectShakeEnv(win);
    S.input = defaultInput(loadInputPref(storage()), S.env);
    S.open = true;
    S.sending = false;
    el.hidden = false;
    document.body.classList.add('skill-open');
    document.addEventListener('keydown', onKey, true);
    clearInterval(S.tick);
    S.tick = setInterval(tickWarn, 250);
    render();
    el.querySelector('[data-sk="stop"]')?.focus({ preventScroll: true });
    onToggle?.(true);
  }

  function close() {
    if (!S.open) return;
    S.open = false;
    stopGauge();
    listen(false);
    clearInterval(S.tick);
    document.removeEventListener('keydown', onKey, true);
    el.hidden = true;
    el.innerHTML = '';
    document.body.classList.remove('skill-open');
    onPoint?.(null);
    onToggle?.(false);
  }

  return {
    open,
    close,
    /** Keep the deadline fresh while open (state updates). */
    update({ deadlineAt, limit } = {}) {
      if (!S.open) return;
      if (deadlineAt !== undefined) S.deadlineAt = deadlineAt;
      if (limit !== undefined && JSON.stringify(limit ?? null) !== JSON.stringify(S.limit ?? null)) {
        S.limit = limit ?? null;
        applyLimit();
      }
    },
    get limit() {
      return S.limit;
    },
    get isOpen() {
      return S.open;
    },
    get charId() {
      return S.charId;
    },
    get input() {
      return S.input;
    },
    el,
  };
}
