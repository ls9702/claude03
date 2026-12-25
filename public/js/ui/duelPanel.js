// 한판 승부 — the versus screen of the two owners and the cheer card of everybody else (DOM). It replaces the usual decision (cut-in and 2D
// sheet) for prompts of kind `duel`; `duelResult` is a normal cut-in afterwards (friendArt.duelBoardHtml).
//
//   const duel = createDuelPanel(document.body, { getMeta, now, audio, colorOf, send, onToggle });
//   duel.sync(room, characters, { ready })   // on every render; `ready()` false = the board still shows the way there → true when it owns the prompt
//   duel.isOpen · duel.promptId · duel.close()
//
// Rules on this side: only my own answer is ever shown or sent; of the rival it says 「골랐어요」 (pending.answered), in the tap game nothing.
// The countdown starts when the screen opens (context.playMs) and ends before the server's deadline; then 「아무거나」 / 「놓쳤다」 goes out.
// 먼저 탭하기: the signal comes `signalAfterMs` after opening, the reaction is measured here with performance.now(); a press before the signal
// or none at all is a miss.
import { esc, josa, nameHtml, won } from '../format.js';
import { DUEL_ARM_MS, cheerView, duelClock, duelView, ownPick, tapAnswer } from '../shared/friendPlay.js';
import { renderCutinFigure, portraitHtml } from './chara.js';
import { emojiImg, emojify } from './emojiArt.js';
import { pickHtml } from './friendArt.js';

const GUARD_MS = 450; // a late tap meant for the board
const LINGER_MS = 1400; // the screen waits for the result cut-in instead of flashing the board
const DONE_MS = 1600; // the cheer card says thanks, then the board is free again
const RETRY = [300, 700, 1500];

const vars = (c) => (c ? `--pc:${c.main};--pc-l:${c.light};--pc-d:${c.dark}` : '');
const reducedMotion = () => !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/**
 * @param {HTMLElement} host
 * @param {{getMeta?: () => object, now?: () => number, audio?: object|null, colorOf?: (charId: string) => object|null,
 *   send: (body: object) => Promise<boolean>, onToggle?: (open: boolean) => void}} deps  `now` = server clock; `send` = the game action
 */
export function createDuelPanel(host, { getMeta = () => null, now = () => Date.now(), audio = null, colorOf = () => null, send, onToggle = null }) {
  const el = document.createElement('section');
  el.className = 'duel';
  el.hidden = true;
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.dataset.el = 'duel';
  const card = document.createElement('aside');
  card.className = 'duel-card';
  card.hidden = true;
  card.dataset.el = 'duelcard';
  card.setAttribute('aria-live', 'polite');
  host.append(el, card);

  /** The open versus screen: {v, t0, clock, phase: 'play'|'ready'|'now'|'sent', pick, timers, signalAt}. */
  let S = null;
  let ending = 0;
  let cardKey = '';
  let cheering = false;
  /** {id, timer, over}: the card of this prompt has nothing left to ask. */
  let done = null;
  const q = (sel) => el.querySelector(sel);

  // ---------- versus screen ----------
  function fighterHtml(c, i, v) {
    return `<div class="du-side ${i ? 'r' : 'l'}" data-du-side="${esc(c.id)}" style="${esc(vars(colorOf(c.id)))}"><span class="du-fig"></span><span class="du-plate"><b class="du-name">${nameHtml(c.name)}</b>${v.me?.id === c.id ? '<i class="du-me">나</i>' : ''}</span><span class="du-state" data-du="state-${i}"></span></div>`;
  }
  /** Buttons of the three games; every answer is a `data-du-pick`. */
  function playHtml(v) {
    if (v.game === 'tap') return `<button type="button" class="du-tap" data-du="tap" data-sfx="off"><span class="du-tap-ic" data-du="tapic">${emojiImg('✋', { size: '100%' })}</span><b data-du="taptext">기다려요…</b></button>`;
    const random = v.options.find((o) => o.id === 'random');
    const main = v.options.filter((o) => o.id !== 'random');
    const btn = (o, i) => {
      const p = ownPick(v, o.id);
      return `<button type="button" class="du-btn" data-du-pick="${esc(o.id)}" data-sfx="off" aria-label="${esc(p?.text ?? o.label)}"><span class="du-face">${p?.n != null ? `<b>${p.n}</b>` : emojiImg(p?.icon ?? o.icon ?? '❔', { size: '100%' })}</span><small>${esc(p?.text ?? o.label)}</small><kbd>${i + 1}</kbd></button>`;
    };
    return `<div class="du-btns" style="--n:${main.length}">${main.map(btn).join('')}</div>${random ? `<button type="button" class="du-any" data-du-pick="random" data-sfx="off">${emojiImg('🎲', { size: '1.3em' })} 아무거나</button>` : ''}`;
  }

  function open(v) {
    clearTimeout(ending);
    end(true);
    S = { v, t0: performance.now(), clock: duelClock(v, now()), phase: v.sent ? 'sent' : v.game === 'tap' ? 'ready' : 'play', pick: null, timers: [], signalAt: null, tries: 0 };
    el.dataset.game = v.game;
    el.setAttribute('aria-label', `${v.title} ${v.name}`);
    el.innerHTML = `<div class="du-bg" aria-hidden="true"><i class="l" style="${esc(vars(colorOf(v.left.id)))}"></i><i class="r" style="${esc(vars(colorOf(v.right.id)))}"></i></div>
      <div class="du-in"><header class="du-head"><b class="du-title gx-lettering" data-t="${esc(v.title)}">${esc(v.title)}</b><span class="du-clock" data-du="clock" role="timer"></span></header>
      ${fighterHtml(v.left, 0, v)}<span class="du-vs" aria-hidden="true"><b class="gx-lettering" data-t="VS">VS</b></span>${fighterHtml(v.right, 1, v)}
      <div class="du-play"><p class="du-rule"><b>${emojiImg(v.icon, { size: '1.3em' })} ${esc(v.name)}</b><span>${esc(v.rule)}</span></p><div class="du-game" data-du="game">${playHtml(v)}</div>
      <p class="du-prize"><span>${emojify(`🏆 이기면 +${won(v.prize)}`)}</span><span>${emojify(`🍀 져도 +${won(v.consolation)}`)}</span></p></div></div>`;
    [v.left, v.right].forEach((c, i) => el.querySelectorAll('.du-fig')[i].replaceChildren(renderCutinFigure(c, { pose: 'idle', emotion: null, name: c.name, flip: i > 0 })));
    el.hidden = false;
    el.classList.remove('bye');
    el.classList.toggle('still', reducedMotion());
    document.body?.classList.add('duel-open');
    onToggle?.(true);
    audio?.play?.('slam');
    setPhase(S.phase);
    const s = S;
    s.timers.push(setInterval(() => tick(s), 100));
    if (s.phase === 'ready' && s.clock.signalMs != null) s.timers.push(setTimeout(() => signal(s), s.clock.signalMs));
    if (s.phase !== 'sent') requestAnimationFrame(() => S === s && (q('[data-du="tap"]') ?? q('[data-du-pick]'))?.focus({ preventScroll: true }));
    tick(s);
  }

  function setPhase(phase) {
    if (!S) return;
    S.phase = phase;
    el.dataset.phase = phase;
    if (phase === 'sent') renderSent();
    states();
  }
  /** What the two fighters are doing (the rival's pick stays unknown). */
  function states() {
    const { v, phase } = S;
    const say = (i, text, done) => {
      const box = q(`[data-du="state-${i}"]`);
      if (!box) return;
      box.textContent = text;
      box.classList.toggle('done', done);
    };
    const sent = phase === 'sent';
    if (v.game === 'tap') {
      say(0, sent ? '✔ 끝!' : '준비!', sent);
      say(1, '준비!', false); // an early 「answered」 of a CPU is no press
      return;
    }
    say(0, sent ? '✔ 골랐어요' : '고르는 중…', sent);
    const rival = v.answered.has(v.right.id);
    say(1, rival ? '✔ 골랐어요' : '고르는 중…', rival);
  }
  const leftMs = (s) => Math.max(0, s.clock.playMs - (performance.now() - s.t0));
  function tick(s) {
    if (S !== s) return;
    const box = q('[data-du="clock"]');
    if (s.phase === 'sent') {
      box.hidden = true;
      return;
    }
    const ms = leftMs(s);
    const sec = Math.ceil(ms / 1000);
    if (box.textContent !== String(sec)) {
      box.textContent = String(sec);
      box.classList.toggle('hot', sec <= 3);
      if (sec <= 3 && sec > 0) audio?.play?.('count');
    }
    box.style.setProperty('--k', String(s.clock.playMs ? ms / s.clock.playMs : 0));
    if (ms <= 0) answer(s.v.game === 'tap' ? 'miss' : 'random');
  }

  /** 「지금!」: the time of the first painted frame counts. */
  function signal(s) {
    if (S !== s || s.phase !== 'ready') return;
    requestAnimationFrame((t) => {
      if (S !== s || s.phase !== 'ready') return;
      q('[data-du="tapic"]').innerHTML = emojiImg('⚡', { size: '100%' });
      q('[data-du="taptext"]').textContent = s.v.options.find((o) => o.id === 'tap')?.label?.replace(/^\S+\s/, '') ?? '지금이야!';
      setPhase('now');
      s.signalAt = Math.max(t, performance.now() - 16);
      audio?.play?.('count_go');
    });
  }
  function press(at) {
    const s = S;
    if (!s || s.v.game !== 'tap' || at - s.t0 < GUARD_MS) return;
    if (s.phase === 'ready') return answer('miss', null, true);
    if (s.phase !== 'now') return;
    const ms = Math.max(0, at - s.signalAt);
    const a = tapAnswer(ms, s.v.range);
    answer(a.optionId, a.value ?? null, a.optionId === 'miss');
  }

  /** Send my answer once; a refused call (busy line) is tried again while the prompt is open. */
  function answer(optionId, ms = null, early = false) {
    const s = S;
    if (!s || s.phase === 'sent') return;
    s.pick = ownPick(s.v, optionId, ms);
    s.early = early;
    setPhase('sent');
    audio?.play?.(s.pick?.missed ? 'thud' : 'ui_confirm');
    const body = { type: 'choose', characterId: s.v.me.id, promptId: s.v.promptId, optionId, ...(ms != null ? { value: ms } : {}) };
    const go = async () => {
      if (S !== s || s.v.answered.has(s.v.me.id)) return;
      const ok = await Promise.resolve(send(body)).catch(() => false);
      if (!ok && S === s && !s.v.answered.has(s.v.me.id) && s.tries < RETRY.length) s.timers.push(setTimeout(go, RETRY[s.tries++]));
    };
    go();
  }
  /** After my answer: my own pick, then who we wait for; my other characters may cheer meanwhile. */
  function renderSent() {
    const { v, pick } = S;
    const text = v.game === 'tap' ? (pick ? (pick.missed ? (S.early ? '너무 빨랐어요!' : '신호를 놓쳤어요') : `${pick.text}에 눌렀어요!`) : '눌렀어요!') : pick ? `${josa(pick.text, '을/를')} 골랐어요!` : '골랐어요!';
    q('[data-du="game"]').innerHTML = `<div class="du-sent">${pick ? pickHtml(pick, { cls: 'open' }) : ''}<p class="du-wait"><b>${esc(text)}</b><span data-du="wait"></span></p></div><div class="du-cheer" data-du="cheer"></div>`;
    waitText();
    if (pick) el.querySelectorAll('.du-fig .chara')[0]?.closest('.du-side')?.classList.add('ok');
  }
  function waitText() {
    const w = q('[data-du="wait"]');
    if (!w) return;
    const { v } = S;
    w.innerHTML = v.game !== 'tap' && v.answered.has(v.right.id) ? '결과는 과연…?!' : `${nameHtml(v.right.name)} ${v.game === 'tap' ? '쪽을 확인하는 중…' : '기다리는 중…'}`;
  }

  /** The prompt is gone: the screen stays (without input) until the result cut-in opens over it. */
  function linger() {
    if (!S) return;
    S.timers.forEach((t) => (clearTimeout(t), clearInterval(t)));
    const s = S;
    S = null;
    el.classList.add('bye');
    for (const x of el.querySelectorAll('.du-state')) if (s.v.game !== 'tap') Object.assign(x, { textContent: '✔ 골랐어요', className: 'du-state done' });
    el.querySelector('[data-du="cheer"]')?.replaceChildren();
    const w = el.querySelector('[data-du="wait"]');
    if (w) w.textContent = '결과는 과연…?!';
    onToggle?.(false);
    const t0 = performance.now();
    const step = () => {
      if (S || s === S) return;
      if (document.body?.classList.contains('cutin-open') || performance.now() - t0 > LINGER_MS) return end(true);
      ending = setTimeout(step, 80);
    };
    step();
  }
  function end(now_ = false) {
    clearTimeout(ending);
    if (S) {
      S.timers.forEach((t) => (clearTimeout(t), clearInterval(t)));
      S = null;
      onToggle?.(false);
    }
    if (now_) {
      el.hidden = true;
      el.innerHTML = '';
      document.body?.classList.remove('duel-open');
    }
  }

  el.addEventListener('pointerdown', (ev) => {
    if (S?.v.game === 'tap' && ev.target.closest('[data-du="tap"]')) {
      ev.preventDefault();
      press(performance.now());
    }
  });
  el.addEventListener('click', (ev) => {
    const ch = ev.target.closest('[data-du-cheer]');
    if (ch) return cheer(ch);
    const b = ev.target.closest('[data-du-pick]');
    if (!b || !S || S.phase !== 'play' || performance.now() - S.t0 < GUARD_MS) return;
    answer(b.dataset.duPick);
  });
  /** Keys: 1–5 pick, ← → move, Enter / Space press, Escape = the cursor on 「아무거나」. */
  const onKey = (ev) => {
    if (!S || el.hidden || ev.altKey || ev.ctrlKey || ev.metaKey) return;
    if (ev.key === 'Tab') return trapTab(ev);
    if (S.v.game === 'tap' && (S.phase === 'ready' || S.phase === 'now')) {
      if (ev.key === ' ' || ev.key === 'Enter') {
        ev.preventDefault();
        ev.stopPropagation();
        if (!ev.repeat) press(performance.now());
      }
      return;
    }
    if (S.phase !== 'play') return;
    const all = [...el.querySelectorAll('[data-du-pick]')];
    const i = all.indexOf(document.activeElement);
    const n = Number(ev.key);
    let to = null;
    if (n >= 1 && n < all.length) {
      ev.preventDefault();
      if (performance.now() - S.t0 >= GUARD_MS) answer(all[n - 1].dataset.duPick);
      return;
    }
    if (ev.key === 'ArrowRight' || ev.key === 'ArrowDown') to = all[(i + 1) % all.length];
    else if (ev.key === 'ArrowLeft' || ev.key === 'ArrowUp') to = all[(i - 1 + all.length) % all.length];
    else if (ev.key === 'Escape') to = all.at(-1);
    else return;
    ev.preventDefault();
    ev.stopPropagation();
    to?.focus({ preventScroll: true });
  };
  document.addEventListener('keydown', onKey, true);
  function trapTab(ev) {
    const all = [...el.querySelectorAll('button:not(:disabled)')];
    if (!all.length) return ev.preventDefault();
    const i = all.indexOf(document.activeElement);
    ev.preventDefault();
    all[(i + (ev.shiftKey ? -1 : 1) + all.length) % all.length].focus({ preventScroll: true });
  }

  // ---------- cheer ----------
  /** Two cheer buttons for the next of my characters that may cheer; what they did afterwards. */
  function cheerHtml(p, characters) {
    const c = cheerView(p, characters);
    if (!c) return '';
    const bonus = Number(getMeta()?.balance?.duel?.cheer) || 0;
    const who = c.cheerers[0];
    if (who) {
      return `<p class="dc-ask"><i class="dc-f" style="${esc(vars(colorOf(who.id)))}">${portraitHtml(who, { size: 34 })}</i><span><b>${nameHtml(who.name)}</b> 누구를 응원할까요?${bonus ? ` <small>맞히면 +${esc(won(bonus))}</small>` : ''}</span></p><div class="dc-btns">${c.sides
        .map((s) => `<button type="button" class="dc-btn" data-du-cheer="${esc(s.id)}" data-du-by="${esc(who.id)}" data-du-prompt="${esc(p.promptId)}" style="${esc(vars(colorOf(s.id)))}">${emojiImg('📣', { size: '1.3em' })}<b>${nameHtml(s.name)}</b></button>`)
        .join('')}</div>`;
    }
    if (!c.cheered.length) return '';
    return `<p class="dc-done">${c.cheered
      .map((x) => {
        const t = c.sides.find((s) => s.id === x.targetId);
        return `<span>${emojiImg('📣', { size: '1.2em' })} ${nameHtml(x.char.name)} → <b>${t ? `${nameHtml(t.name)}, 힘내!` : '응원 완료!'}</b></span>`;
      })
      .join('')}</p>`;
  }
  async function cheer(b) {
    if (cheering) return;
    cheering = true;
    for (const x of b.parentElement.querySelectorAll('button')) x.disabled = true;
    b.classList.add('picked');
    audio?.play?.('stamp');
    try {
      const ok = await send({ type: 'cheer', characterId: b.dataset.duBy, promptId: b.dataset.duPrompt, targetId: b.dataset.duCheer });
      if (!ok) for (const x of b.parentElement?.querySelectorAll('button') ?? []) x.disabled = false;
    } finally {
      cheering = false;
    }
  }
  card.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-du-cheer]');
    if (b) cheer(b);
  });
  /** The small card of everybody else: who fights what, my cheer. Nobody (left) of mine may cheer → it goes, the turn banner tells the rest. */
  function renderCard(v, p, characters) {
    const c = cheerView(p, characters);
    if (done?.id !== p.promptId) {
      clearTimeout(done?.timer);
      done = null;
    }
    if (!c?.cheerers.length) {
      if (done?.over || !c?.cheered.length || card.hidden) return hideCard();
      done ??= { id: p.promptId, over: false, timer: setTimeout(() => ((done.over = true), hideCard()), DONE_MS) };
    }
    const face = (c) => `<span class="dc-side" style="${esc(vars(colorOf(c.id)))}"><i class="dc-f">${portraitHtml(c, { size: 54 })}</i><b>${nameHtml(c.name)}</b></span>`;
    const html = `<p class="dc-t">${emojify(`⚔️ ${v.title}`)} <small>${esc(v.icon)} ${esc(v.name)}</small></p><div class="dc-vs">${face(v.left)}<i class="dc-x">VS</i>${face(v.right)}</div>${cheerHtml(p, characters)}`;
    if (cardKey !== html) {
      cardKey = html;
      card.innerHTML = html;
    }
    card.hidden = false;
    document.body?.classList.add('duel-watch');
  }
  function hideCard() {
    if (card.hidden) return;
    card.hidden = true;
    cardKey = '';
    document.body?.classList.remove('duel-watch');
  }

  return {
    element: el,
    card,
    get isOpen() {
      return !!S;
    },
    get promptId() {
      return S?.v.promptId ?? null;
    },
    /**
     * @param {object|null} p  the open `duel` prompt; `ready(mine)` = the board has shown the way there
     * @returns {true|'wait'|false} true = drawn here (cut-in and sheet stay closed), 'wait' = ask again in a moment
     */
    sync(p, characters = [], { ready = () => true } = {}) {
      const v = duelView(p, { characters, meta: getMeta() });
      if (!v) {
        if (S) linger();
        hideCard();
        return false;
      }
      if (!v.me) {
        if (S) end(true);
        if (card.hidden && !ready(false)) return 'wait';
        renderCard(v, p, characters);
        return true;
      }
      hideCard();
      if (S?.v.promptId !== v.promptId) {
        if (!v.sent && !ready(true)) return 'wait';
        open(v);
      } else {
        const before = S.v;
        S.v = { ...before, answered: v.answered, sent: v.sent };
        if (v.sent && S.phase !== 'sent') setPhase('sent'); // answered elsewhere (another tab)
        else states();
        waitText();
      }
      const box = q('[data-du="cheer"]');
      if (box) {
        const html = cheerHtml(p, characters);
        if (box.dataset.k !== html) {
          box.dataset.k = html;
          box.innerHTML = html;
        }
      }
      return true;
    },
    close() {
      end(true);
      hideCard();
    },
    destroy() {
      this.close();
      document.removeEventListener('keydown', onKey, true);
      el.remove();
      card.remove();
    },
    ARM_MS: DUEL_ARM_MS,
  };
}
