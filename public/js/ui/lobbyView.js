// 대기실 (contract 3.2): the characters stand on spotlit spots of a stage as live figures in their player colour, team panels on the
// left, the game as a cartridge on the right, 호야·봄이 say what to do next, big buttons, a dark key bar.
//
//   const lobby = createLobbyView($('#screen-lobby'), { getMeta, onEdit, onDelete, onAdd, toast });
//   lobby.render(room)   — figures are kept while their look stays the same (they never restart on an SSE update)
//   lobby.leave()
//
// The CPU tools of the host (`#cpu-tools`) are filled by app.js (requests); everything else of the screen is drawn here.
import { cpuPersonalityHtml, esc, isCpu, nameHtml, ownerHtml } from '../format.js';
import { lookKey } from '../shared/roster.js';
import { playerColor, playerColorVars } from '../shared/playerColors.js';
import { worldInfo, worldOf } from '../shared/world.js';
import { portraitHtml, renderChara } from './chara.js';
import { lobbyGuide, modeSummary, spotRows, teamRows } from './lobbyText.js';
import { mcLinesFrom } from './mc.js';
import { createTalk, sfx } from './menuKit.js';
import { tileHtml } from './tileArt.js';

const setHtml = (el, html) => {
  if (!el || el.lastHtml === html) return false;
  el.lastHtml = html;
  el.innerHTML = html;
  return true;
};
const isSpectator = (room) => room?.me?.role === 'spectator';

const MAX_PLAYERS = 4; // server/game/lobby.js

/** Tiles on the cartridge label per world. */
const CART_TILES = { chiikawa: ['treasure', 'house', 'job'], real: ['job', 'house', 'star'] };

/**
 * @param {HTMLElement} screen `#screen-lobby`
 * @param {{getMeta: () => object, onEdit: Function, onDelete: Function, onAdd: Function}} deps
 */
export function createLobbyView(screen, { getMeta, onEdit, onDelete, onAdd }) {
  const $ = (s) => screen.querySelector(s);
  const grid = $('#char-grid');
  const rows = { back: document.createElement('div'), front: document.createElement('div') };
  rows.back.className = 'spot-row back';
  rows.front.className = 'spot-row front';
  grid.append(rows.back, rows.front);
  const spots = new Map(); // charId → {el, fig, look}
  let talk = null;
  let roomId = null;
  let first = true;
  let shown = null; // the room on screen
  let own = null; // my character the shared ✏️ / 🗑️ pair (`#own-bar`, phones) acts on
  const ownBar = $('#own-bar');
  ownBar.addEventListener('click', (ev) => {
    const act = ev.target.closest('[data-own]')?.dataset.own;
    if (act === 'edit') onEdit(own);
    else if (act === 'delete') onDelete(own);
  });

  grid.addEventListener('click', (ev) => {
    const act = ev.target.closest('[data-act]');
    const spot = ev.target.closest('.spot');
    if (!spot) return;
    if (act?.dataset.act === 'delete') return onDelete(spot.dataset.id);
    if (spot.classList.contains('add')) return onAdd();
    if (act?.dataset.act === 'edit') return onEdit(spot.dataset.id);
    const s = spots.get(spot.dataset.id);
    if (spot.classList.contains('mine') && spot.dataset.id !== own) {
      own = spot.dataset.id;
      renderOwn(shown);
    }
    if (s) s.fig.play(Math.random() < 0.5 ? 'jump' : 'wave', { times: 2 }); // a tap on anyone: they wave / hop
  });

  function spotHtml(c, room) {
    const mine = c.isMe && !isSpectator(room);
    return `<span class="spot-beam"></span><span class="spot-disc"></span><span class="spot-fig"></span>
      <span class="spot-tag">${isCpu(c) ? '<i class="spot-cpu" title="CPU">🤖</i>' : '<i class="spot-ok" role="img" aria-label="준비 완료">✓</i>'}<b>${nameHtml(c.name)}</b></span>
      ${mine ? '' : `<span class="spot-own">${isCpu(c) ? `${ownerHtml(c)}${cpuPersonalityHtml(c, { short: true })}` : nameHtml(c.ownerName)}</span>`}
      ${mine ? `<span class="spot-act"><button type="button" class="sa" data-act="edit" aria-label="${esc(c.name)} 꾸미기" title="꾸미기">✏️</button><button type="button" class="sa" data-act="delete" data-sfx="cancel" aria-label="${esc(c.name)} 삭제" title="삭제">🗑️</button></span>` : ''}`;
  }

  function renderStage(room) {
    const chars = room.characters;
    const max = room.config.maxCharacters;
    const canAdd = !isSpectator(room) && chars.length < max;
    const list = canAdd ? [...chars, null] : chars;
    const narrow = grid.clientWidth > 0 && grid.clientWidth < 560;
    const n = list.length;
    const { back, front } = spotRows(n, narrow ? 4 : 5);
    grid.dataset.rows = back ? '2' : '1';
    grid.style.setProperty('--cols', Math.max(back, front, 1));
    grid.parentElement.dataset.rows = grid.dataset.rows; // phones: the stage is as tall as its figures
    grid.parentElement.style.setProperty('--cols', Math.max(back, front, 1));
    grid.classList.toggle('narrow', narrow);
    const seen = new Set();
    list.forEach((c, i) => {
      const id = c?.id ?? '+';
      seen.add(id);
      let s = spots.get(id);
      const color = c ? playerColor(room, c.id) : null;
      if (!s) {
        const el = document.createElement('div');
        el.dataset.id = id;
        s = { el, fig: null, look: null };
        spots.set(id, s);
        if (!first && c) {
          el.classList.add('drop');
          if (c.isMe) own = c.id;
          sfx('boing', { delay: 0.18 });
        }
      }
      const { el } = s;
      if (!c) {
        el.className = 'spot add';
        setHtml(el, '<span class="spot-beam"></span><span class="spot-disc"></span><button type="button" class="spot-plus" aria-label="캐릭터 만들기"><i>+</i></button><span class="spot-tag"><b>만들기</b></span><span class="spot-own">빈자리</span>');
      } else {
        const drop = el.classList.contains('drop');
        el.className = `spot${c.isMe ? ' mine' : ''}${isCpu(c) ? ' cpu' : ''}${drop ? ' drop' : ''}`;
        el.setAttribute('style', playerColorVars(color));
        const look = lookKey(c.avatar);
        const html = spotHtml(c, room);
        if (s.html !== html || s.look !== look) {
          const keep = s.look === look ? s.fig : null;
          s.html = html;
          s.look = look;
          el.innerHTML = html;
          if (!keep) s.fig?.stop();
          s.fig = keep ?? renderChara(c.avatar, { size: 260, crop: 'full', meta: getMeta(), title: c.name, shadow: false });
          el.querySelector('.spot-fig').append(s.fig);
          if (!keep && !first) s.fig.play('jump');
        }
        const owner = room.players.find((p) => p.id === c.ownerId);
        const ready = isCpu(c) || !!owner?.ready;
        if (ready && s.ready === false) {
          s.fig.play('cheer', { times: 2 });
          sfx('stamp');
        }
        s.ready = ready;
        el.classList.toggle('ready', ready);
        el.classList.toggle('off', !!owner && !owner.connected);
      }
      const row = i < back ? rows.back : rows.front;
      const at = i < back ? i : i - back;
      if (row.children[at] !== el) row.insertBefore(el, row.children[at] ?? null);
    });
    for (const [id, s] of spots) {
      if (seen.has(id)) continue;
      s.fig?.stop();
      s.el.remove();
      spots.delete(id);
    }
    $('#char-count').textContent = `${chars.length}/${max}`;
    first = false;
    renderOwn(room);
  }

  /** Phones: one ✏️ / 🗑️ pair for the chosen character (a pair under each of four figures would overlap); a tap on another of mine moves it. */
  function renderOwn(room) {
    const mine = isSpectator(room) ? [] : room.characters.filter((c) => c.isMe);
    const c = mine.find((x) => x.id === own) ?? mine[0] ?? null;
    own = c?.id ?? null;
    ownBar.hidden = !c;
    setHtml(
      ownBar,
      c ? `<span class="ob-n">${nameHtml(c.name)}</span><button type="button" class="sa" data-own="edit" aria-label="${esc(c.name)} 꾸미기">✏️<span>꾸미기</span></button><button type="button" class="sa" data-own="delete" data-sfx="cancel" aria-label="${esc(c.name)} 삭제">🗑️</button>` : '',
    );
    ownBar.setAttribute('style', c ? playerColorVars(playerColor(room, c.id)) : '');
    for (const [id, s] of spots) s.el.classList.toggle('sel', mine.length > 1 && id === own);
  }

  function renderTeams(room) {
    const teams = teamRows(room, (id) => playerColor(room, id));
    const face = (c) => `<span class="tm-f" style="${playerColorVars(playerColor(room, c.id))}">${portraitHtml(c, { size: 40, crop: 'face' })}</span>`;
    const players = teams.filter((t) => t.kind === 'player').length;
    const free = Array.from({ length: Math.max(0, MAX_PLAYERS - players) }, (_, i) => `<span class="seat"><span class="tm-no">${players + i + 1}P</span><span class="tm-n">빈자리</span></span>`).join('');
    const seats = free ? `<li class="seats">${free}</li>` : ''; // (side by side: the list has room for the CPU tools)
    const watchAt = teams.findIndex((t) => t.kind !== 'player');
    setHtml(
      $('#player-list'),
      teams
        .map((t, i) => {
          const pre = i === (watchAt < 0 ? -1 : watchAt) ? seats : '';
          if (t.kind === 'spectators') return `${pre}<li class="team watch"><span class="tm-no">👀</span><span class="tm-n">관전 ${t.names.map((x) => `${nameHtml(x.name)}${x.isMe ? '(나)' : ''}`).join(', ')}</span></li>`;
          const style = t.color ? ` style="${playerColorVars(t.color)}"` : '';
          const state = t.kind === 'cpu' ? '' : t.ready ? '<span class="tm-s ok">준비 완료</span>' : `<span class="tm-s">${t.characters.length ? '꾸미는 중' : '고르는 중'}</span>`;
          return `${pre}<li class="team${t.isMe ? ' me' : ''}${t.kind === 'cpu' ? ' cpu' : ''}${t.connected === false ? ' off' : ''}"${style}>
            <span class="tm-no">${t.kind === 'cpu' ? '🤖' : `${t.no}P`}</span>
            <span class="tm-n" title="${esc(t.name)}">${t.kind === 'cpu' ? 'CPU' : nameHtml(t.name)}${t.isMe ? '<em>나</em>' : ''}${t.connected === false ? '<em class="gone">오프라인</em>' : ''}</span>${state}
            <span class="tm-fs">${t.characters.map(face).join('') || '<i>캐릭터 없음</i>'}</span></li>`;
        })
        .join('') + (watchAt < 0 ? seats : ''),
    );
    $('#player-count').textContent = `${players}/${MAX_PLAYERS}`;
  }

  function renderCart(room) {
    const meta = getMeta();
    const w = worldInfo(worldOf(room));
    const m = modeSummary(room, meta);
    const cart = $('#lobby-cart');
    cart.dataset.world = w.id;
    setHtml(cart.querySelector('[data-lb="cart-pic"]'), `${(CART_TILES[w.id] ?? CART_TILES.real).map((t) => tileHtml(t, { world: w.id })).join('')}`);
    setHtml($('#lobby-world'), `<b>${esc(w.icon)} ${esc(w.name)}</b><span>${esc(w.desc)}</span>`);
    setHtml(
      $('#lobby-mode'),
      `<b class="cm-t">${esc(m.title)}</b>${m.badge ? `<b class="cm-pace">${esc(m.badge)}</b>` : ''}${m.extras.length ? `<ul class="cm-x">${m.extras.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}${
        m.eras.length ? `<ol class="cm-eras">${m.eras.map((e) => `<li>${esc(e)}</li>`).join('')}</ol>` : ''
      }`,
    );
  }

  function renderTalk(room) {
    const meta = getMeta();
    const off = (room.config.mcFrequency ?? 'normal') === 'off' || !meta?.mc;
    const host = $('#lobby-talk');
    if (!talk || talk.off !== off) {
      talk?.destroy();
      talk = createTalk({ ids: off ? [] : ['hoya', 'bomi'], className: off ? 'solo' : '' });
      talk.off = off;
      host.replaceChildren(talk.el);
    }
    const guide = lobbyGuide(room);
    const key = guide.map((l) => l.line).join('|');
    if (talk.key === key) return;
    // the greeting dialogue of the MC pool follows the first guide lines (a little studio chatter while waiting)
    const chat = off ? [] : mcLinesFrom(meta.mc, 'gameStart', { duo: true, seed: `${room.id}:${key.length}` });
    talk.say(off ? guide.map((l) => ({ ...l, speaker: null })) : [...guide, ...chat], { key });
  }

  return {
    render(room) {
      if (roomId !== room.id) this.leave();
      roomId = room.id;
      shown = room;
      $('#lobby-code').textContent = room.code;
      renderStage(room);
      renderTeams(room);
      renderCart(room);
      renderTalk(room);
      const log = room.log.slice(-30).reverse();
      const time = (at) => new Date(at).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' });
      setHtml($('#log-list'), log.map((l) => `<li><time>${time(l.at)}</time><span>${esc(l.text)}</span></li>`).join(''));
      setHtml($('#log-line'), log[0] ? `<span>${esc(log[0].text)}</span>` : '');
    },
    /** Stage rows depend on the width (rotation, resize). */
    relayout(room) {
      if (!room) return;
      shown = room;
      renderStage(room);
    },
    leave() {
      for (const s of spots.values()) {
        s.fig?.stop();
        s.el.remove();
      }
      spots.clear();
      talk?.destroy();
      talk = null;
      roomId = null;
      own = null;
      first = true;
    },
  };
}
