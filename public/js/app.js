// Game page controller: title + join (ui/title.js) → 대기실 (ui/lobbyView.js) → game (game2d.js) → result.
import { watchDialog } from './ui/dialogFocus.js';
import {
  api,
  connectEvents,
  ensureSession,
  getMeta,
  lastSseMessageAt,
  onNetwork,
  savedName,
  sseConnected,
  sseSuperseded,
  storageMode,
  savedRoomId,
  setSavedName,
  setSavedRoomId,
} from './api.js';
import { CPU_LEVEL_IDS, NAME_MAX, cleanName, cpuHandicapText, cpuLevelInfo, cpuLevelOf, cpuPersonalityOptions, josa, nameFits } from './format.js';
import { bindNameInput } from './ui/nameInput.js';
import { worldMeta, worldOf } from './shared/world.js';
import { answersInvite, inviteCode, scrollCue, withoutInvite } from './ui/lobbyText.js';
import { createLobbyView } from './ui/lobbyView.js';
import { createTitle } from './ui/title.js';
import { stageBackHtml } from './ui/resultStage.js';
import { placeStamp, placeToast } from './ui/hudSpace.js';
import { sfx, soundScene } from './ui/menuKit.js';
import { playerColor, playerColorVars } from './shared/playerColors.js';
import { audio } from './audio.js';
import { createGameUI } from './game2d.js';
// Chiikawa conversion (CH-1): roster characters + props (ui/chara.js renderer, ui/picker.js); the human paper-doll /
// AI-art modules (ui/avatar2d.js, avatarCompose.js, customize.js, charArt.js) are legacy and no longer called here.
import { setCharaMeta } from './ui/chara.js';
import { openCharaPicker } from './ui/picker.js';
import { loadAssetIndex } from './assets.js';
import { renderMc } from './ui/mc.js';
import { closePhotoDialogs } from './ui/groupPhoto.js';
import { repairScrollLock } from './ui/scrollLock.js';

const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const state = {
  meta: null,
  room: null,
  closeEvents: null,
  customizer: null, // { destroy, charId|null }
  screen: null,
  title: null, // title scene (createTitle)
  lobby: null, // 대기실 view (createLobbyView)
  game: null, // 2D board UI (createGameUI)
};

/**
 * 세계 설정: /api/meta of the current room's world (🐹 치이카와 모드 / 🏙️ 현실 모드: jobs, items, cards, treasures, news,
 * tile labels, MC lines …) — lobby, game, cut-ins, result; outside a room the base meta.
 */
const roomMeta = (room = state.room) => (room ? worldMeta(state.meta, worldOf(room)) : state.meta);

/** Accept a room view unless it is older than the one we already show (SSE vs. POST response races). */
function acceptRoom(r) {
  const cur = state.room;
  if (cur && r && cur.id === r.id && (r.version ?? 0) < (cur.version ?? 0)) return false;
  state.room = r;
  return true;
}

// ---------- toast / screens ----------
let toastTimer;
let toastWatch;
function toast(msg, kind = 'info', ms = 2600) {
  const el = $('#toast');
  el.textContent = msg;
  el.dataset.kind = kind;
  el.style.bottom = '';
  placeToast(el); // on the board: where nothing else is written
  el.classList.add('show');
  clearTimeout(toastTimer);
  clearInterval(toastWatch);
  toastWatch = setInterval(() => placeToast(el), 150); // commands and cards come and go meanwhile
  toastTimer = setTimeout(() => {
    clearInterval(toastWatch);
    el.classList.remove('show');
    document.body.classList.remove('toast-top');
  }, ms);
}

/** 👀 관전 (spectator seat, Stage fix): no characters / spin / bet / choose — board, cut-ins, log, reactions. */
const isSpectator = (room = state.room) => room?.me?.role === 'spectator';
const playersOnly = (room) => (room?.players ?? []).filter((p) => p.role !== 'spectator');

function applyRole() {
  const spec = !!state.room && isSpectator();
  document.body.classList.toggle('spectator', spec);
  $('#spec-badge').hidden = !spec || state.screen === 'join';
}

function showScreen(name) {
  if (state.screen === name) return applyRole();
  state.screen = name;
  for (const s of document.querySelectorAll('.screen')) s.hidden = s.id !== `screen-${name}`;
  const inRoom = name !== 'join';
  $('#room-badge').hidden = !inRoom;
  $('#conn').hidden = !inRoom;
  $('#leave-btn').hidden = !inRoom;
  $('#reaction-bar').hidden = !(name === 'lobby' || name === 'game');
  document.body.dataset.screen = name;
  if (name === 'join') {
    state.title?.start();
    refreshResume();
  } else {
    state.title?.stop();
    openJoin(false);
  }
  if (name !== 'lobby') state.lobby?.leave();
  if (name !== 'game') soundScene(name === 'join' ? 'title' : name); // the board / result show set their own scenes
  applyRole();
}

function setConn(kind) {
  const el = $('#conn');
  const off = typeof navigator !== 'undefined' && navigator.onLine === false;
  // superseded (≥ 4 tabs of this session in the room): this tab's stream stopped for good until 「다시 연결」
  const gone = kind === 'gone' || (kind !== 'ok' && !!sseSuperseded());
  const k = gone ? 'bad' : kind === 'ok' && off ? 'bad' : kind;
  el.dataset.kind = k;
  el.textContent = gone ? '● 다시 연결' : k === 'ok' ? '● 연결됨' : off ? '● 오프라인 · 재연결 중…' : '● 재연결 중…';
  el.classList.toggle('gone', gone);
  if (gone) {
    el.setAttribute('role', 'button');
    el.tabIndex = 0;
    el.title = '다른 탭에서 열려 있어 연결을 멈췄어요 · 눌러서 이 탭으로 다시 연결';
  } else {
    el.removeAttribute('role');
    el.removeAttribute('tabindex');
    el.removeAttribute('title');
  }
}
/** 「다시 연결」: this tab takes the room stream back (the server then retires the oldest other tab of this session). */
function reclaimStream() {
  if (!sseSuperseded() || !state.room) return;
  enterRoom(state.room);
}

// ---------- connection watchdog (A9) ----------
// The server's SSE heartbeat is a comment (invisible to EventSource), so a dead connection (Wi-Fi gone, laptop lid)
// can look open for minutes. After WATCHDOG_QUIET_MS without a message the page probes the server: a network failure
// flips the badge to 「재연결 중…」 and reopens the stream; the browser's offline / online events act at once.
const WATCHDOG_QUIET_MS = 35000;
const WATCHDOG_PROBE_EVERY_MS = 30000;
let lastProbeAt = 0;
async function watchdogTick() {
  if (!state.room || state.screen === 'join' || sseSuperseded()) return;
  if (navigator.onLine === false) return setConn('bad');
  const quiet = Date.now() - Math.max(lastSseMessageAt(), state.connectedAt ?? 0);
  if (quiet < WATCHDOG_QUIET_MS || Date.now() - lastProbeAt < WATCHDOG_PROBE_EVERY_MS) return;
  lastProbeAt = Date.now();
  try {
    await api('GET', '/api/session');
    setConn(sseConnected() ? 'ok' : 'bad');
  } catch (err) {
    if (err.status) return; // the server answered (4xx): the connection itself works
    setConn('bad');
    reconnect();
  }
}
function reconnect() {
  const room = state.room;
  if (!room) return;
  clearTimeout(state.reconnectTimer);
  state.reconnectTimer = setTimeout(() => state.room?.id === room.id && enterRoom(state.room), 1500);
}
setInterval(() => watchdogTick(), 5000);
window.addEventListener('offline', () => state.room && setConn('bad'));
// a request that fails at the network level flips the badge at once; the next SSE message / answered probe restores it
onNetwork((ok) => {
  if (!state.room || state.screen === 'join') return;
  if (!ok) setConn('bad');
});
/** Any SSE message proves the stream is alive (clears a 「재연결 중…」 left by a failed request / the watchdog). */
function markAlive() {
  if ($('#conn')?.dataset.kind !== 'ok' && navigator.onLine !== false && sseConnected()) setConn('ok');
}
window.addEventListener('online', () => {
  if (!state.room || sseSuperseded()) return;
  setConn('bad');
  reconnect(); // a fresh stream (its first message is the current state)
});

// ---------- browser back / forward (A: back must not drop a player out of the game) ----------
// In a room the page keeps one extra history entry. The first Back pops it and stays (toast: press again to leave);
// a second Back within BACK_AGAIN_MS really leaves the page — the room is kept (saved id), so returning / reloading
// resumes it. A page restored from the back-forward cache reconnects (its stream was closed) and re-arms the guard.
const BACK_AGAIN_MS = 3000;
let lastBackAt = 0;
function armBackGuard() {
  try {
    if (!history.state?.jinseiRoom) history.pushState({ jinseiRoom: true }, '');
  } catch {
    /* history unavailable */
  }
}
window.addEventListener('popstate', () => {
  if (!state.room || state.screen === 'join') return;
  const now = Date.now();
  if (now - lastBackAt < BACK_AGAIN_MS) {
    lastBackAt = 0;
    history.back(); // second press: leave the page (the room stays saved)
    return;
  }
  lastBackAt = now;
  armBackGuard();
  toast('한 번 더 누르면 페이지를 떠나요. 방은 그대로라 돌아오면 이어서 할 수 있어요. (방을 나가려면 「나가기」)', 'info', BACK_AGAIN_MS);
});
window.addEventListener('pageshow', (ev) => {
  if (!ev.persisted || !state.room) return;
  armBackGuard();
  setConn('bad');
  enterRoom(state.room); // fresh stream: its first message is the current state
});

// ---------- room lifecycle ----------
/** Everything a room put on screen goes away: cut-ins, banners, MC corner, dialogs, the result show (A6). */
function tearDownRoomUi() {
  state.game?.teardown?.();
  state.game?.result?.reset(); // Stage 9: stop the result show, drop the podium
  state.game?.cutin?.setExit?.(null);
  closePhotoDialogs();
  closeCustomizer();
  state.waitingResult = false;
  state.resultWait = null;
  document.body.classList.remove('spin-docked', 'has-inbox', 'spin-fab-on');
  $('#float-layer')?.replaceChildren();
  // the cut-in closes its overlay on the next tick: recompute the scroll lock from what is really open then
  setTimeout(repairScrollLock, 300);
}
// safety net: a scroll-lock class without its overlay (cut-in / result show / photo / customizer) never lingers
setInterval(() => repairScrollLock(), 2000);

function leaveRoom(message) {
  state.closeEvents?.();
  state.closeEvents = null;
  clearTimeout(state.reconnectTimer);
  tearDownRoomUi();
  if (state.room) rememberRoom(message === '방이 삭제되었습니다.' ? null : state.room);
  state.room = null;
  setSavedRoomId(null);
  if (history.state?.jinseiRoom) history.back(); // drop the back-guard entry (popstate is a no-op without a room)
  showScreen('join');
  if (message) toast(message);
}

/** In a room the invite code has done its job: without it in the address a refresh comes back to THIS room. */
function dropInvite() {
  const clean = withoutInvite(location.href);
  if (clean === null) return;
  try {
    history.replaceState(history.state, '', clean);
  } catch {
    /* history unavailable */
  }
}

function enterRoom(room) {
  state.room = room;
  setSavedRoomId(room.id);
  dropInvite();
  state.closeEvents?.();
  state.connectedAt = Date.now();
  armBackGuard();
  // the top bar (with 나가기) is covered while a cut-in is open → the cut-in has its own exit button
  // (asked first: a tap meant to advance the cut-in must not throw anyone out of the game)
  state.game?.cutin?.setExit?.(() => {
    if (confirm('방에서 나갈까요? 방 코드로 다시 들어올 수 있어요.')) leaveRoom('방에서 나왔어요. 코드로 다시 들어올 수 있어요.');
  });
  state.closeEvents = connectEvents(room.id, {
    open: () => {
      state.connectedAt = Date.now();
      setConn('ok');
    },
    state: (r) => {
      markAlive();
      if (acceptRoom(r)) render();
    },
    events: (payload) => {
      markAlive();
      state.game?.onEvents(payload);
    },
    log: () => {},
    reaction: (r) => floatReaction(r),
    deleted: () => leaveRoom('방이 삭제되었습니다.'),
    superseded: () => {
      setConn('gone');
      toast('이 방이 같은 브라우저의 다른 탭 여러 개에서 열려 있어서 이 탭의 실시간 연결을 멈췄어요. 위의 「● 다시 연결」을 누르면 이 탭에서 이어서 봐요.', 'error', 7000);
    },
    error: async (closed) => {
      setConn('bad');
      if (!closed) return; // EventSource auto-retries
      try {
        const r = await api('GET', `/api/rooms/${room.id}`);
        setTimeout(() => state.room?.id === r.id && enterRoom(r), 2000);
      } catch (err) {
        if (err.status === 403 || err.status === 404) leaveRoom('방에 다시 들어갈 수 없습니다.');
        else setTimeout(() => state.room && enterRoom(state.room), 3000);
      }
    },
  });
  render();
}

function render() {
  const room = state.room;
  if (!room) return showScreen('join');
  $('#room-badge').textContent = `방 ${room.code}`;
  if (room.status === 'lobby') {
    showScreen('lobby');
    renderLobby(room);
  } else {
    closeCustomizer();
    if (room.status === 'playing') {
      showScreen('game');
      renderGame(room);
    } else {
      renderFinished(room);
    }
  }
}

/**
 * The room is finished. Natural end while the board is on screen: the last roll, the drive and the GOAL cut-in play first
 * (`game.finale()`, ≤ ~13 s), then the result show opens. The admin's forced end switches at once (the 3D backlog rushes, ≤ 2.5 s:
 * A1, A8); a reload of a finished room goes straight to the result.
 */
function renderFinished(room) {
  const onBoard = state.screen === 'game' && state.resultWait !== room.id;
  if (onBoard && !state.waitingResult) {
    let wait = null;
    if (!room.result?.forced && state.game?.finale) wait = state.game.finale(); // (before the board draws the finished room)
    else {
      state.game?.finish?.();
      if (state.game?.isBusy?.()) wait = state.game.whenIdle({ maxMs: 2500 });
    }
    if (wait) {
      state.waitingResult = true;
      wait
        .catch((err) => console.warn('[finale]', err))
        .then(() => {
          if (state.room?.id !== room.id || !state.waitingResult) return;
          state.waitingResult = false;
          state.resultWait = room.id;
          render();
        });
    }
  }
  if (state.waitingResult) return renderGame(room);
  state.game?.finish?.();
  showScreen('result');
  renderResult(room);
}

// ---------- lobby ----------
function renderLobby(room) {
  state.lobby.render(room);
  renderCpuTools(room);

  const mine = room.characters.filter((c) => c.isMe);
  const max = room.config.maxCharacters;
  const full = room.characters.length >= max;
  const addBtn = $('#add-char-btn');
  addBtn.disabled = full;
  addBtn.textContent = full ? `자리가 꽉 찼어요 (${max}명)` : mine.length ? '+ 캐릭터 더 만들기' : '캐릭터 만들기';
  addBtn.classList.toggle('primary', !mine.length && !full);

  const ready = !!room.me?.ready;
  const readyBtn = $('#ready-btn');
  readyBtn.textContent = ready ? '준비 취소' : '준비 완료!';
  readyBtn.classList.toggle('on', ready);
  readyBtn.classList.toggle('primary', !ready && mine.length > 0);
  readyBtn.disabled = mine.length === 0 && !ready;

  // Editing a character that no longer exists → close the editor.
  if (state.customizer?.charId && !room.characters.some((c) => c.id === state.customizer.charId)) closeCustomizer();
}

// Stage 9-C: the host (first joined player) adds / removes CPU characters in rooms created with 「CPU 허용」, picks a
// personality for a new one (🎲 무작위 / 🐢 신중 / 🙂 보통 / 🔥 대담) and changes it per CPU chip (lobby only); the room's
// CPU 난이도 (😊 쉬움 / 🙂 보통 / 😈 어려움) has its own picker (PATCH /api/rooms/:id/cpu-level).
function renderCpuTools(room) {
  const box = $('#cpu-tools');
  const host = playersOnly(room)[0];
  const on = room.status === 'lobby' && room.config.allowCpu && !!host?.isMe && !isSpectator(room);
  if (!on) {
    box.hidden = true;
    return;
  }
  if (!box.wired) {
    box.wired = true;
    box.addEventListener('click', async (ev) => {
      const btn = ev.target.closest('[data-cpu]');
      if (!btn || btn.disabled) return;
      btn.disabled = true;
      try {
        const personality = box.querySelector('[data-cpu-new]')?.value ?? 'random';
        const res =
          btn.dataset.cpu === 'add'
            ? await api('POST', `/api/rooms/${state.room.id}/cpu`, { personality })
            : await api('DELETE', `/api/rooms/${state.room.id}/cpu/${btn.dataset.cpu}`);
        state.room = res.room;
        render();
      } catch (err) {
        toast(err.message || 'CPU를 바꾸지 못했어요.', 'error');
        btn.disabled = false;
      }
    });
    box.addEventListener('change', async (ev) => {
      const lv = ev.target.closest('[data-cpu-level]');
      if (lv) {
        lv.disabled = true;
        try {
          const res = await api('PATCH', `/api/rooms/${state.room.id}/cpu-level`, { level: lv.value });
          state.room = res.room;
          render();
        } catch (err) {
          toast(err.message || 'CPU 난이도를 바꾸지 못했어요.', 'error');
          box.cpuHtml = '';
          render();
        }
        return;
      }
      const sel = ev.target.closest('[data-cpu-pers]');
      if (!sel) return; // the new-CPU picker just keeps its value
      sel.disabled = true;
      try {
        const res = await api('PATCH', `/api/rooms/${state.room.id}/cpu/${sel.dataset.cpuPers}`, { personality: sel.value });
        state.room = res.room;
        render();
      } catch (err) {
        toast(err.message || 'CPU 성향을 바꾸지 못했어요.', 'error');
        box.cpuHtml = '';
        render();
      }
    });
  }
  box.hidden = false;
  const cpus = room.characters.filter((c) => c.ownerId === 'cpu');
  const full = room.characters.length >= room.config.maxCharacters;
  const pick = box.querySelector('[data-cpu-new]')?.value ?? 'random';
  const level = cpuLevelOf(room);
  const handicap = level === 'easy' ? cpuHandicapText(state.meta) : ''; // the handicap exists only at 쉬움
  // 「CPU 추가」 stands above the list: the column scrolls on low screens and the button must not slide away with every new CPU
  const html = `
    <label class="cpu-level"><span>CPU 난이도 <small>${esc(cpuLevelInfo(level, state.meta).desc)}</small></span><select data-cpu-level aria-label="CPU 난이도">${CPU_LEVEL_IDS.map((id) => cpuLevelInfo(id, state.meta)).map((x) => `<option value="${esc(x.id)}"${x.id === level ? ' selected' : ''}>${x.icon} ${esc(x.name)}</option>`).join('')}</select></label>
    <div class="cpu-add">
      <select data-cpu-new aria-label="새 CPU 성향" title="새 CPU의 성향">${cpuPersonalityOptions(pick)}</select>
      <button class="btn tiny primary" type="button" data-cpu="add" ${full ? 'disabled' : ''}>🤖 CPU 추가</button>
    </div>
    ${cpus.length ? `<div class="cpu-list">${cpus.map(cpuChipHtml).join('')}</div>` : ''}
    <small class="cpu-hint">🐢 돈을 아끼고 모험을 피해요 · 🔥 도박·투자를 좋아해요${handicap ? `<br>${esc(handicap)}` : ''}</small>`;
  // re-render only when something changed (an open picker would close on every lobby update)
  if (box.cpuHtml !== html) {
    box.cpuHtml = html;
    box.innerHTML = html;
  }
}

/** A CPU chip of the host tools: name + personality picker + ✕. */
function cpuChipHtml(c) {
  return `<span class="cpu-chip"><span class="cpu-chip-n">🤖 ${esc(c.name)}</span><select data-cpu-pers="${esc(c.id)}" aria-label="${esc(c.name)} 성향" title="${esc(c.name)}의 성향">${cpuPersonalityOptions(c.cpuPersonality, { random: false })}</select><button class="btn tiny ghost" type="button" data-cpu="${esc(c.id)}" title="CPU 빼기" aria-label="${esc(c.name)} 빼기">✕</button></span>`;
}

function closeCustomizer() {
  if (state.customizer && state.screen === 'lobby') soundScene('lobby');
  state.customizer?.destroy();
  state.customizer = null;
}

function startCustomizer(charId = null) {
  const room = state.room;
  const existing = charId ? room.characters.find((c) => c.id === charId) : null;
  closeCustomizer();
  const ui = openCharaPicker($('#customizer-host'), {
    title: existing ? '꾸미기' : '새 캐릭터 고르기',
    titleName: existing?.name ?? '',
    submitLabel: existing ? '저장' : '만들기',
    initial: existing ? { name: existing.name, avatar: existing.avatar } : {},
    meta: roomMeta(room),
    mc: (room.config.mcFrequency ?? 'normal') !== 'off',
    color: playerColorVars(charId ? playerColor(room, charId) : playerColor(room.characters.length)),
    onSave: async ({ name, avatar }) => {
      const res = existing
        ? await api('PATCH', `/api/rooms/${room.id}/characters/${existing.id}`, { name, avatar })
        : await api('POST', `/api/rooms/${room.id}/characters`, { name, avatar });
      state.room = res.room;
      closeCustomizer();
      render();
      toast(existing ? '캐릭터를 저장했어요.' : `「${name}」 등장!`);
    },
    onCancel: () => closeCustomizer(),
  });
  state.customizer = { ...ui, charId };
  soundScene('picker');
}

async function deleteCharacter(id) {
  const c = state.room?.characters.find((x) => x.id === id);
  if (!c || !confirm(`「${c.name}」${josa(c.name, '을/를').slice(c.name.length)} 삭제할까요?`)) return;
  try {
    const res = await api('DELETE', `/api/rooms/${state.room.id}/characters/${id}`);
    state.room = res.room;
    render();
  } catch (err) {
    toast(err.message, 'error');
  }
}

/** Invite link of the room (the ticket in the 대기실): the address other phones on the same network open. */
async function copyInvite() {
  const url = `${location.origin}/?code=${state.room?.code ?? ''}`;
  try {
    if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(url);
    else {
      const t = document.createElement('textarea'); // http:// on a LAN address: no clipboard API
      t.value = url;
      t.style.cssText = 'position:fixed;opacity:0';
      document.body.append(t);
      t.select();
      const ok = document.execCommand('copy');
      t.remove();
      if (!ok) throw new Error('copy');
    }
    toast(`초대 링크를 복사했어요! ${url.replace(/^https?:\/\//, '')}`, 'info', 4000);
  } catch {
    toast(`이 주소로 들어오면 돼요: ${url}`, 'info', 7000);
  }
}

// ---------- game / result ----------
async function act(body) {
  const room = state.room;
  const res = await api('POST', `/api/rooms/${room.id}/actions`, body);
  if (acceptRoom(res.room)) render();
}

/** Fetch the latest room view (stale actions: the game moved on) and show it. */
async function resync() {
  if (!state.room) return null;
  const r = await api('GET', `/api/rooms/${state.room.id}`);
  if (acceptRoom(r)) render();
  return state.room;
}

function renderGame(room) {
  state.game.render(room);
}

function renderResult(room) {
  state.game.renderResult(room, $('#result-root'));
}

// ---------- reactions ----------
const REACTION_WINDOW_MS = 2000;
const REACTION_MAX = 4;
function buildReactionBar() {
  const bar = $('#reaction-bar');
  bar.innerHTML = (state.meta?.reactions ?? []).map((e) => `<button type="button" class="react" data-emoji="${esc(e)}">${esc(e)}</button>`).join('');
  // a row that doesn't fit scrolls; the hidden side fades out (data-more → CSS mask) so the last emoji isn't just cut
  const cue = () => {
    const more = scrollCue(bar);
    if ((bar.dataset.more ?? '') !== more) {
      if (more) bar.dataset.more = more;
      else delete bar.dataset.more;
    }
  };
  bar.addEventListener('scroll', cue, { passive: true });
  window.addEventListener('resize', cue);
  if (typeof ResizeObserver === 'function') new ResizeObserver(cue).observe(bar);
  requestAnimationFrame(cue);
  // client-side pacing below the server limit (5 per 2 s per session): extra taps just wiggle the button
  const sent = [];
  bar.addEventListener('click', async (ev) => {
    const b = ev.target.closest('.react');
    if (!b || !state.room) return;
    const now = Date.now();
    while (sent.length && now - sent[0] > REACTION_WINDOW_MS) sent.shift();
    if (sent.length >= REACTION_MAX) {
      b.classList.remove('wiggle');
      void b.offsetWidth;
      b.classList.add('wiggle');
      return;
    }
    sent.push(now);
    try {
      await api('POST', `/api/rooms/${state.room.id}/reactions`, { emoji: b.dataset.emoji });
    } catch (err) {
      if (err.status !== 429) toast(err.message, 'error');
    }
  });
}

function floatReaction(r) {
  const shown = state.game?.onReaction?.(r); // 3D: a bubble at that player's pins
  // a cut-in is open → its reaction chip row shows it; no floating emoji over the dialogue / options
  if (shown || document.body.classList.contains('cutin-open')) return;
  const { emoji, name } = r;
  const layer = $('#float-layer');
  const el = document.createElement('div');
  el.className = 'floating';
  el.style.left = `${10 + Math.random() * 80}%`;
  el.innerHTML = `<span class="f-emoji">${esc(emoji)}</span><span class="f-name">${esc(name)}</span>`;
  layer.appendChild(el);
  el.addEventListener('animationend', () => el.remove());
  if (document.body.dataset.screen === 'game' && !placeStamp(el, { crowd: state.game?.crowd?.() })) return void el.remove(); // no free place: the board is full of things to read
  if (layer.childElementCount > 30) layer.firstElementChild.remove();
}

// ---------- title / join ----------
const LAST_ROOM_KEY = 'jinsei.lastRoom';
/** Remember the room we just left → 「이어하기」 on the title. */
function rememberRoom(room) {
  try {
    if (room) localStorage.setItem(LAST_ROOM_KEY, JSON.stringify({ id: room.id, code: room.code }));
    else localStorage.removeItem(LAST_ROOM_KEY);
  } catch {
    /* no storage */
  }
}
function lastRoom() {
  try {
    const r = JSON.parse(localStorage.getItem(LAST_ROOM_KEY) ?? 'null');
    return r && typeof r.id === 'string' && /^[A-Z0-9]{4,8}$/.test(r.code ?? '') ? r : null;
  } catch {
    return null;
  }
}
/** 「이어하기」: shown when the last room still exists and this browser still has a seat in it. */
async function refreshResume() {
  const btn = $('#title-resume');
  btn.hidden = true;
  const last = lastRoom();
  if (!last) return;
  try {
    const room = await api('GET', `/api/rooms/${last.id}`);
    if (state.screen !== 'join') return;
    btn.innerHTML = `이어하기 · 방 <b>${esc(room.code)}</b> <small>${room.status === 'lobby' ? '대기실' : room.status === 'playing' ? '게임 중' : '결과 발표'}</small>`;
    btn.hidden = false;
    btn.onclick = () => enterRoom(room);
  } catch (err) {
    if (err.status === 403 || err.status === 404) rememberRoom(null);
  }
}

const JOIN_HINTS = [
  '방 코드 여섯 글자를 넣어라멍! 관리자 화면에 나와 있다멍!',
  '좋다멍! 이제 이름을 알려달라멍!',
  '준비 끝이다멍! 「입장하기」를 눌러라멍!',
];
/** What the server says → what 봄이 says. */
function friendlyJoinError(err) {
  const m = String(err?.message ?? '');
  if (err?.status === 404) return '그런 방은 없습니다. 방 코드를 다시 확인해 주십시오.';
  if (err?.status === 429) return m || '너무 자주 시도했습니다. 잠시 뒤에 다시 눌러 주십시오.';
  if (!err?.status) return '방송국 서버에 연결되지 않습니다. 같은 와이파이에 있는지 확인해 주십시오.';
  return m || '입장하지 못했습니다. 다시 시도해 주십시오.';
}
let joinDogs = null; // 호야 gives the hints, 봄이 reads the errors
function setJoinError(text) {
  const form = $('#join-form');
  form.querySelector('.form-error').textContent = text ?? '';
  const say = form.querySelector('[data-tt="say"]');
  say.classList.remove('bad');
  if (text) {
    void say.offsetWidth; // replay the shake
    say.classList.add('bad');
    sfx('ui_error');
  }
  if (joinDogs) {
    joinDogs.hoya.hidden = !!text;
    joinDogs.bomi.hidden = !text;
    if (text) joinDogs.bomi.talk(700);
  }
}
function updateJoinForm() {
  const form = $('#join-form');
  const code = form.code.value;
  const focused = document.activeElement === form.code;
  form.querySelectorAll('.cb').forEach((b, i) => {
    const ch = code[i] ?? '';
    if ((b.dataset.ch ?? '') !== ch) {
      b.dataset.ch = ch;
      b.innerHTML = ch ? `<b>${esc(ch)}</b>` : '';
    }
    b.classList.toggle('cur', focused && i === Math.min(5, code.length) && code.length < 6);
  });
  const step = code.length < 6 ? 0 : cleanName(form.name.value) ? 2 : 1;
  form.querySelector('[data-tt="hint"]').textContent = JOIN_HINTS[step];
}
function openJoin(open, { focus = true } = {}) {
  const dlg = $('#join-dialog');
  if (dlg.hidden === !open) return;
  dlg.hidden = !open;
  $('#screen-join').classList.toggle('joining', open);
  if (!open) return;
  if (!joinDogs) {
    joinDogs = { hoya: renderMc('hoya', { size: 0, expression: 'joy' }), bomi: renderMc('bomi', { size: 0, expression: 'neutral' }) };
    $('[data-tt="say-dog"]').append(joinDogs.hoya, joinDogs.bomi);
  }
  setJoinError('');
  updateJoinForm();
  state.title?.mood({ hoya: { expression: 'joy', pose: 'clap' }, bomi: { expression: 'neutral', pose: 'mic' } });
  const form = $('#join-form');
  if (focus) (form.code.value.length === 6 ? form.name : form.code).focus({ preventScroll: true });
  updateJoinForm();
}

async function onJoin(ev) {
  ev.preventDefault();
  const form = ev.currentTarget;
  const spectator = ev.submitter?.value === 'spectator';
  const code = form.code.value.trim().toUpperCase();
  let name = cleanName(form.name.value); // same cleaning as the server: invisible / bidi characters vanish (A10)
  setJoinError('');
  if (code.length !== 6) {
    form.code.focus();
    return setJoinError('방 코드는 6자리입니다. 빈칸을 모두 채워 주십시오.');
  }
  if (!name && spectator) name = '관전자';
  if (!name) {
    form.name.focus();
    return setJoinError('이름을 입력해 주십시오. 방송에 이름이 나갑니다.');
  }
  if (!nameFits(name)) return setJoinError(`이름은 ${NAME_MAX}자까지 쓸 수 있습니다.`);
  const btns = [...form.querySelectorAll('button[type=submit]')];
  for (const b of btns) b.disabled = true;
  try {
    const res = await api('POST', '/api/rooms/join', spectator ? { code, name, spectator: true } : { code, name });
    if (!spectator || name !== '관전자') setSavedName(name);
    if (spectator && res.room?.me && res.room.me.role !== 'spectator') toast('이 서버는 관전 입장을 지원하지 않아 참가자로 들어왔어요.', 'error');
    enterRoom(res.room);
  } catch (err) {
    setJoinError(friendlyJoinError(err));
  } finally {
    for (const b of btns) b.disabled = false;
  }
}

function wireTitle() {
  const form = $('#join-form');
  form.addEventListener('submit', onJoin);
  form.code.addEventListener('input', () => {
    const v = form.code.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
    if (v.length > (form.code.lastLen ?? 0)) sfx('pop');
    form.code.lastLen = v.length;
    form.code.value = v;
    setJoinError('');
    if (v.length === 6 && !cleanName(form.name.value)) form.name.focus({ preventScroll: true });
    updateJoinForm();
  });
  for (const t of ['focus', 'blur']) form.code.addEventListener(t, updateJoinForm);
  form.name.addEventListener('input', () => {
    setJoinError('');
    updateJoinForm();
  });
  $('#title-start').addEventListener('click', () => openJoin(true));
  $('#join-close').addEventListener('click', () => openJoin(false));
  watchDialog($('#join-dialog'));
  $('#join-dialog').addEventListener('click', (ev) => ev.target === ev.currentTarget && openJoin(false));
  window.addEventListener('keydown', (ev) => {
    if (state.screen !== 'join' || ev.isComposing) return;
    if (ev.key === 'Escape') openJoin(false);
    const idle = $('#join-dialog').hidden && (document.activeElement === document.body || !document.activeElement);
    if ((ev.key === 'Enter' || ev.key === ' ') && idle) {
      ev.preventDefault();
      sfx('ui_confirm');
      openJoin(true);
    }
  });
}

// ---------- boot ----------
async function boot() {
  const form = $('#join-form');
  wireTitle();
  form.name.value = savedName();
  bindNameInput(form.name, form.querySelector('[data-name-count]'));
  const invite = inviteCode(location.search);
  if (invite) form.code.value = invite;
  audio.install();
  audio.bindUi?.(document);

  $('[data-result="back"]').innerHTML = stageBackHtml({ audience: false });
  state.title = createTitle($('#screen-join'), { getMeta: () => state.meta });
  state.lobby = createLobbyView($('#screen-lobby'), { getMeta: () => roomMeta(), onEdit: startCustomizer, onDelete: deleteCharacter, onAdd: () => startCustomizer(null) });
  window.addEventListener('resize', () => state.screen === 'lobby' && state.lobby.relayout(state.room));

  $('#add-char-btn').addEventListener('click', () => startCustomizer(null));
  $('#ready-btn').addEventListener('click', async () => {
    try {
      const res = await api('POST', `/api/rooms/${state.room.id}/ready`, { ready: !state.room.me?.ready });
      state.room = res.room;
      render();
    } catch (err) {
      toast(err.message, 'error');
    }
  });
  $('#lobby-ticket').addEventListener('click', copyInvite);
  const toggleLog = (open = $('#log-drawer').hidden) => {
    $('#log-drawer').hidden = !open;
    $('#log-open').setAttribute('aria-expanded', String(open));
  };
  $('#log-open').addEventListener('click', () => toggleLog());
  // phones: 참가자 + CPU stand below the stage — one tap there and back
  const lobbyEl = $('#screen-lobby');
  const teamBtn = $('#team-open');
  const teamTop = () => Math.min($('#lobby-team').offsetTop - teamBtn.parentElement.offsetHeight * 1.7, lobbyEl.scrollHeight - lobbyEl.clientHeight);
  const atTeam = () => lobbyEl.scrollTop > teamTop() * 0.6 && lobbyEl.scrollTop > 0;
  teamBtn.addEventListener('click', () => lobbyEl.scrollTo({ top: atTeam() ? 0 : teamTop(), behavior: 'smooth' }));
  lobbyEl.addEventListener('scroll', () => {
    const at = atTeam();
    if (teamBtn.classList.contains('up') === at) return;
    teamBtn.classList.toggle('up', at);
    teamBtn.lastElementChild.textContent = at ? '무대로' : '참가자';
  }, { passive: true });
  window.addEventListener('keydown', (ev) => {
    if (state.screen !== 'lobby' || document.body.classList.contains('cz-open') || ev.isComposing || ev.ctrlKey || ev.metaKey || ev.altKey) return;
    if (ev.target.closest?.('input, select, textarea')) return;
    if (ev.key === 'l' || ev.key === 'L') toggleLog();
    if (ev.key === 'Escape') toggleLog(false);
  });
  $('#leave-btn').addEventListener('click', () => leaveRoom('방에서 나왔어요. 코드로 다시 들어올 수 있어요.'));
  $('#conn').addEventListener('click', reclaimStream);
  $('#conn').addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter' || ev.key === ' ') {
      ev.preventDefault();
      reclaimStream();
    }
  });
  $('#result-leave').addEventListener('click', () => leaveRoom());

  try {
    state.meta = await getMeta();
    setCharaMeta(state.meta); // roster / props / NPC friends / pets for every character drawing
    await Promise.race([loadAssetIndex(), new Promise((r) => setTimeout(r, 1500))]); // raster art (ch-<id>-…, the MCs) before the first drawing
    buildReactionBar();
    state.game = createGameUI($('#game-root'), { getMeta: () => roomMeta(), act, toast, resync });
    await ensureSession();
    // A15: no site storage → every refresh would join as a new player; say so once
    if (storageMode() === 'memory') toast('⚠️ 이 브라우저는 저장소가 막혀 있어서 새로고침하면 새 참가자로 들어가요. 새로고침하지 말고 이 화면을 계속 써 주세요.', 'error', 7000);
  } catch (err) {
    showScreen('join');
    toast(err.message || '서버에 연결할 수 없습니다.', 'error');
    return;
  }

  // the room this browser remembers — unless an invite link asks for another one (then it waits behind 「이어하기」)
  const saved = savedRoomId();
  if (saved) {
    try {
      const room = await api('GET', `/api/rooms/${saved}`);
      if (answersInvite(room, invite)) return enterRoom(room);
      rememberRoom(room);
    } catch {
      setSavedRoomId(null);
    }
  }
  showScreen('join');
  if (invite) openJoin(true); // an invite link lands right in the dialog
}

boot();
