// Small kit of the full-screen menus (title, 대기실, 캐릭터 고르기, 결산): the MC talk box, key-hint bar and sounds.
//
//   const talk = createTalk({ ids: ['hoya', 'bomi'] }); host.append(talk.el);
//   talk.say([{speaker: 'hoya', line, expression?, pose?}, …], {key, loop}) — typed line by line; the same key again = no-op
//   talk.next() / talk.mood({hoya: {expression, pose}}) / talk.destroy()
//   keyBarHtml([{key: 'Enter', label: '준비'}])  → footer hints
//   sfx('sparkle') / soundScene('lobby')
import { MC_NAMES, mcArt, renderMc, mcTalkMs } from './mc.js';
import { prefersReducedMotion } from './rig.js';
import { audio } from '../audio.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** One effect by name (audioBank.js SFX; never throws: a page without sound works the same). Clicks come from audio.bindUi. */
export function sfx(name, o) {
  try {
    audio.play?.(name, o);
  } catch {
    /* no audio */
  }
}
/** Background music scene (title / lobby / picker / result). */
export function soundScene(name) {
  try {
    audio.setScene?.(name);
  } catch {
    /* no audio */
  }
}

/** Load an MC picture before switching to it (the art is a big PNG: a cold switch would flash an empty dog). */
const loaded = new Map();
export function preloadMc(id, state) {
  const url = mcArt(id, state)?.url;
  if (!url || typeof Image === 'undefined') return Promise.resolve();
  if (!loaded.has(url)) {
    loaded.set(
      url,
      new Promise((res) => {
        const im = new Image();
        im.src = url;
        (im.decode?.() ?? Promise.resolve()).then(res, res);
      }),
    );
  }
  return loaded.get(url);
}
/** setState once the picture is there (the last request wins). */
export function moodMc(dog, state) {
  if (!dog) return;
  const want = { expression: state.expression ?? 'neutral', pose: state.pose ?? 'idle' };
  const token = (dog.moodToken = (dog.moodToken ?? 0) + 1);
  preloadMc(dog.dataset.mc, want).then(() => {
    if (dog.moodToken !== token) return;
    dog.setState(want);
    for (const im of dog.querySelectorAll('img')) im.decoding = 'sync'; // no empty frame while the new picture decodes
  });
}

/** `[{key, label, act?}]` → key-hint pills (a hint with `act` is a button: `data-key="<act>"`). */
export function keyBarHtml(hints = []) {
  return hints
    .filter(Boolean)
    .map((h) => {
      const body = `<kbd>${esc(h.key)}</kbd><span>${esc(h.label)}</span>`;
      return h.act ? `<button type="button" class="kh" data-key="${esc(h.act)}">${body}</button>` : `<span class="kh">${body}</span>`;
    })
    .join('');
}

/** How long a line stays before the next one (ms) — pure. */
export const talkHoldMs = (line = '') => Math.min(9000, 2600 + [...String(line)].length * 75);
const TYPE_MS = 26;

/**
 * MC talk box: a dog at each side, the dark box between them, typed lines, ▼. Tapping the box = finish the line / next line.
 * @param {{ids?: string[], className?: string, onLine?: Function}} [opts]
 */
export function createTalk({ ids = ['hoya', 'bomi'], className = '', onLine = null } = {}) {
  const el = document.createElement('div');
  el.className = `talk ${className}`.trim();
  el.innerHTML = `<button type="button" class="talk-box" data-sfx="next" aria-live="polite"><b class="talk-who"></b><span class="talk-text"></span><i class="talk-next" aria-hidden="true">▼</i></button>`;
  const dogs = {};
  ids.forEach((id, i) => {
    dogs[id] = renderMc(id, { size: 0 });
    dogs[id].classList.add('talk-dog', i === 0 ? 'l' : 'r');
    el.appendChild(dogs[id]);
  });
  const box = el.querySelector('.talk-box');
  const who = el.querySelector('.talk-who');
  const text = el.querySelector('.talk-text');
  const reduced = prefersReducedMotion();
  let lines = [];
  let key = null;
  let i = 0;
  let loop = true;
  let timer = null;
  let typing = null;
  let dead = false;

  const stopTyping = () => {
    clearInterval(typing);
    typing = null;
    el.classList.remove('typing');
  };
  function show(n) {
    clearTimeout(timer);
    stopTyping();
    const l = lines[n];
    if (!l || dead) return;
    i = n;
    const dog = dogs[l.speaker];
    who.textContent = MC_NAMES[l.speaker] ?? '';
    el.dataset.speaker = l.speaker ?? '';
    // every character is laid out from the start (a word never jumps to the next line while it is typed)
    const chars = [...String(l.line ?? '')];
    text.innerHTML = String(l.line ?? '')
      .split(' ')
      .map((w) => `<span class="w">${[...w].map((c) => `<i>${esc(c)}</i>`).join('')}</span>`)
      .join(' ');
    const cells = [...text.querySelectorAll('i')];
    for (const [id, d] of Object.entries(dogs)) {
      d.classList.toggle('speaking', id === l.speaker);
      if (id !== l.speaker) moodMc(d, { expression: 'neutral', pose: 'idle' });
    }
    if (dog) {
      moodMc(dog, l);
      dog.talk?.(mcTalkMs(l.line));
    }
    onLine?.(l);
    if (reduced) cells.forEach((c) => c.classList.add('on'));
    else {
      let k = 0;
      el.classList.add('typing');
      typing = setInterval(() => {
        cells[k++]?.classList.add('on');
        if (k >= cells.length) {
          clearInterval(typing);
          typing = null;
          el.classList.remove('typing');
        }
      }, TYPE_MS);
    }
    if (lines.length > 1 && (loop || n < lines.length - 1)) timer = setTimeout(() => tick(), talkHoldMs(l.line) + chars.length * TYPE_MS);
  }
  const tick = () => {
    if (dead || !el.isConnected) return;
    show((i + 1) % lines.length);
  };
  box.addEventListener('click', () => {
    if (typing) {
      clearInterval(typing);
      typing = null;
      el.classList.remove('typing');
      for (const c of text.querySelectorAll('i')) c.classList.add('on');
    } else if (lines.length > 1) {
      show((i + 1) % lines.length);
    }
  });
  return {
    el,
    dogs,
    get key() {
      return key;
    },
    say(next, o = {}) {
      const k = o.key ?? JSON.stringify(next);
      if (k === key) return;
      key = k;
      lines = (Array.isArray(next) ? next : [next]).filter((l) => l?.line);
      loop = o.loop !== false;
      el.classList.toggle('multi', lines.length > 1);
      el.classList.remove('bump');
      void el.offsetWidth;
      el.classList.add('bump');
      show(0);
    },
    next: tick,
    mood(m = {}) {
      for (const [id, s] of Object.entries(m)) moodMc(dogs[id], s);
    },
    destroy() {
      dead = true;
      clearTimeout(timer);
      clearInterval(typing);
      el.remove();
    },
  };
}
