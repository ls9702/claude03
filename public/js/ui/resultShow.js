// 「인생 결산 방송」 — the result show + the result page. Driven only by `room.result` (identical for everyone).
// The show is one TV stage (`.rshow`: curtains, truss lights, audience, a bulb sign, the MCs' talk box) with every contestant in a
// line (ui/resultStage.js) whose 「?????만원」 counter fills up step by step:
//   a. intro (the contestants drop in, the MCs open)      b. highlights: per character LAST → FIRST, quick cut-in slides (tap = next
//      character)      「집계 중」 현금 → 집 → 아이템 (played once, before c or whatever comes first)      c. 보물 감정 (a card per treasure
//      over its owner, 💥 가짜!)      d. 특별상 one by one + 칭호      e. 순위 발표 from the last place, drum roll      f. 「최종 결과」 + 시상대
// then the static page: podium, 👑 MVP vote (live counts, countdown, mvpDecided), ranking plates with bars, awards, treasures,
// 📸 단체 사진. Skippable (「건너뛰기」, tap = next) and re-watchable (「다시 보기」); autoplays once per room per browser session.
//
//   const rs = createResultScreen({ getMeta, cutin, act, toast, … });
//   rs.render(displayRoom, host, { autoplay }); rs.onEvents(events); rs.play(); rs.skip(); rs.reset();
import { esc, won } from '../format.js';
import { hydratePortraits, portraitHtml } from './chara.js';
import { createMcBooth, mcHash, mcScriptMs, playMcScript, resultMcFrom } from './mc.js';
import { createLineup, stageBackHtml } from './resultStage.js';
import { createTalk, sfx, soundScene } from './menuKit.js';
import { confettiHtml } from './patterns.js';
import { moneyHtml } from './hudPlate.js';
import { houseArtHtml } from './houseArt.js';
import { itemIconHtml } from './cardArt.js';
import { audio } from '../audio.js';
import { playerColor, playerColorVars } from '../shared/playerColors.js';
import { houseOf } from '../shared/family.js';
import { itemsOf } from '../shared/cards.js';
import { poseFor, TONES } from './cutinMap.js';
import {
  BREAKDOWN,
  MEDALS,
  appraisalRows,
  appraisalTotals,
  AWARD_KINDS,
  awardCards,
  awardAdds,
  awardGroupMs,
  awardGroups,
  awardLine,
  awardShowOrder,
  starAward,
  starTreasure,
  breakdownBars,
  countdownText,
  fallbackMc,
  mcParts,
  medal,
  mvpState,
  planResultShow,
  podiumLayout,
  rankRows,
  revealDelays,
  revealGroups,
  TALLY_MS,
  tallyPhases,
  titleBadges,
  voteButtons,
  winnersText,
} from '../shared/result.js';
import { treasureArtHtml } from './submapArt.js';
import { openPhotoDialog } from './groupPhoto.js';

const WATCHED_KEY = 'jinsei.resultShow';
const reduced = () => !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

function sGet(k) {
  try {
    return sessionStorage.getItem(k);
  } catch {
    return null;
  }
}
function sSet(k, v) {
  try {
    sessionStorage.setItem(k, v);
  } catch {
    /* storage unavailable */
  }
}


/**
 * @param {{getMeta: () => object, cutin: object, act: (body) => Promise, toast?: Function, rowExtras?: (row, char) => string,
 *   artFor?: (kind, id) => string|null, findAsset?: Function, mcOn?: () => boolean, want3D?: () => boolean,
 *   now?: () => number}} deps  `rowExtras` = extra ranking-row markup (career, items, family); `now` = server clock
 */
export function createResultScreen({ getMeta, cutin, act, toast = () => {}, rowExtras = () => '', artFor = () => null, findAsset = () => null, mcOn = () => true, want3D = () => false, now = () => Date.now() }) {
  const S = {
    key: null,
    host: null,
    room: null,
    rows: [],
    podium: null,
    show: null, // running show token
    line: null, // the contestants on the stage (createLineup)
    talk: null, // the MCs' box of the show
    tally: new Map(), // phases not yet added to the counters
    keys: {},
    mvpSeen: null,
    tick: null,
  };
  const meta = () => getMeta() ?? {};

  // ---------- show overlay (created once) ----------
  const overlay = document.createElement('div');
  overlay.className = 'rshow';
  overlay.hidden = true;
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', '인생 결산 방송');
  overlay.innerHTML = `
    ${stageBackHtml()}
    <div class="rshow-top"><span class="rshow-live">LIVE</span><span class="rshow-steps" data-rshow="steps" aria-hidden="true"></span></div>
    <div class="gx-sign rshow-sign" data-rshow="sign"><b class="rshow-title" data-rshow="title"></b></div>
    <p class="rshow-cap" data-rshow="cap" aria-live="polite"></p>
    <div class="rshow-line" data-rshow="line"></div>
    <div class="rshow-body" data-rshow="body"></div>
    <div class="rshow-mc" data-rshow="mc"></div>`;
  document.body.appendChild(overlay);
  const skipBtn = document.createElement('button');
  skipBtn.type = 'button';
  skipBtn.className = 'rshow-skip';
  skipBtn.hidden = true;
  skipBtn.innerHTML = '건너뛰기 <kbd>Esc</kbd>';
  skipBtn.setAttribute('aria-label', '결산 방송 건너뛰기');
  document.body.appendChild(skipBtn);
  // the MVP vote runs on the server clock from the game end → while the show plays, a floating 「👑 MVP 투표」 button
  // jumps straight to the vote (players who haven't voted yet)
  const voteBtn = document.createElement('button');
  voteBtn.type = 'button';
  voteBtn.className = 'rshow-vote';
  voteBtn.hidden = true;
  document.body.appendChild(voteBtn);
  const $o = Object.fromEntries([...overlay.querySelectorAll('[data-rshow]')].map((n) => [n.dataset.rshow, n]));
  skipBtn.addEventListener('click', () => skip());
  voteBtn.addEventListener('click', () => {
    skip();
    const box = S.host?.querySelector('[data-rs="mvp"]');
    box?.scrollIntoView({ block: 'center', behavior: reduced() ? 'auto' : 'smooth' });
    box?.querySelector('[data-vote]:not([disabled])')?.focus({ preventScroll: true });
  });
  // 「건너뛰기」 / 「MVP 투표하기」 with the keyboard: the button itself, not the 「next」 of the stage or of a highlight cut-in
  for (const b of [skipBtn, voteBtn]) b.addEventListener('keydown', (ev) => (ev.key === 'Enter' || ev.key === ' ') && ev.stopPropagation());
  overlay.addEventListener('click', (ev) => {
    if (ev.target.closest('button:not(.talk-box), a')) return;
    S.show?.next();
  });
  document.addEventListener('keydown', (ev) => {
    if (!S.show) return;
    if (ev.key === 'Escape') skip(); // also while a highlight cut-in is open
    else if (ev.key === 'Enter' || ev.key === ' ') {
      if (overlay.classList.contains('under') || ev.target.closest?.('button, a, input, select, textarea')) return; // the cut-in / the button handles it
      ev.preventDefault();
      S.show.next();
    }
  });

  // ---------- data ----------
  // curtain call: everybody in the look they chose (the shared 노년 props would make eight look-alikes); display rooms keep it in
  // `chosenAvatar` (game2d displayRoom)
  const ownLook = new WeakMap();
  const charsOf = (room) => {
    const list = room?.characters ?? [];
    let out = ownLook.get(list);
    if (!out) ownLook.set(list, (out = list.map((c) => (c.chosenAvatar && c.chosenAvatar !== c.avatar ? { ...c, avatar: c.chosenAvatar } : c))));
    return out;
  };
  const orderedChars = (room) => {
    const m = new Map(charsOf(room).map((c) => [c.id, c]));
    const order = (room?.turn?.order ?? []).map((id) => m.get(id)).filter(Boolean);
    return order.length ? order : charsOf(room);
  };
  const resultKey = (room) => `${room.id}:${room.result?.finishedAt ?? ''}:${(room.result?.ranking ?? []).length}`;
  const watchedKey = (room) => `${WATCHED_KEY}.${room.id}.${room.result?.finishedAt ?? ''}`;

  /** MC lines of a part: server `result.mc`, else the client pools (intro / winner / last / penalty), else built-ins. */
  function linesFor(room, part, vars = {}) {
    if (!mcOn()) return [];
    const parts = mcParts(room.result);
    if (parts[part]?.length) return parts[part];
    if (['intro', 'winner', 'last', 'penalty'].includes(part)) {
      const ranking = (room.result?.ranking ?? []).map((r) => ({ ...r }));
      return resultMcFrom(meta().mc, ranking, { seed: mcHash(room.id, 'result'), won }).filter((l) => l.part === part);
    }
    return fallbackMc(part, vars);
  }

  // ---------- page ----------
  function render(room, host, { autoplay = true } = {}) {
    if (!host || !room?.result) return;
    S.room = room;
    const key = resultKey(room);
    const rows = rankRows(room.result, charsOf(room));
    S.rows = rows;
    if (!rows.length) {
      host.innerHTML = '<p class="muted">순위 정보가 없어요.</p>';
      S.key = null;
      return;
    }
    if (S.key !== key || S.host !== host || !host.querySelector('.rs')) {
      // A2: the host is known before build() → ranking / awards / treasures are filled in the same pass (spectators,
      // CPU-only rooms and TVs may never get another state push)
      S.key = key;
      S.host = host;
      build(room, host);
      if (autoplay && !sGet(watchedKey(room))) play(); // in the same frame: the ranking never shows before the show
      return;
    }
    update(room);
  }

  function build(room, host) {
    stopShow(false);
    S.podium?.dispose();
    S.podium = null;
    S.keys = {};
    S.mvpSeen = room.result?.mvp?.winner ?? null;
    host.innerHTML = `
      <div class="rs" data-n="${S.rows.length}">
        <div class="rs-col">
          <section class="rs-sec rs-podium" data-rs="podium" aria-label="시상대"></section>
          <div class="rs-tools">
            <button type="button" class="btn primary" data-rs="photo" aria-label="단체 사진 찍기">📸 단체 사진<span class="rs-tl-long"> 찍기</span></button>
            <button type="button" class="btn" data-rs="replay" aria-label="결산 방송 다시 보기">▶ <span class="rs-tl-long">결산 방송 </span>다시 보기</button>
          </div>
          <section class="rs-sec rs-mvp" data-rs="mvp" aria-label="MVP 투표" hidden></section>
        </div>
        <div class="rs-col">
          <section class="rs-sec rs-rank" aria-label="최종 순위"><h3 class="rs-h">최종 순위</h3>${room.result.forced ? '<p class="rs-note">관리자가 게임을 종료했어요. 현재 자산 기준 순위입니다.</p>' : ''}<div data-rs="ranking"></div><p class="rs-note">총자산 = 현금 − 빚 + 집 + 아이템 되팔기 값 + 보물 감정가 + 특별상 상금</p></section>
        </div>
        <section class="rs-sec rs-wide" data-rs="awards-sec" aria-label="특별상" hidden><h3 class="rs-h">특별상 · 칭호</h3><div data-rs="awards"></div></section>
        <section class="rs-sec rs-wide" data-rs="treasures-sec" aria-label="보물 감정" hidden><h3 class="rs-h">보물 감정</h3><div data-rs="treasures"></div></section>
      </div>`;
    S.podium = createPodiumView(room);
    host.querySelector('[data-rs="podium"]').appendChild(S.podium.el);
    if (!host.dataset.rsBound) {
      host.dataset.rsBound = '1';
      host.addEventListener('click', (ev) => onHostClick(ev));
    }
    update(room);
    clearInterval(S.tick);
    S.tick = setInterval(tick, 500);
  }

  function update(room) {
    const host = S.host;
    if (!host) return;
    const sec = (k) => host.querySelector(`[data-rs="${k}"]`);
    const rows = S.rows;
    const titles = titleBadges(room.result, { meta: meta() });
    const rankKey = JSON.stringify([room.result.ranking, room.result.titles, room.result.mvp?.winner ?? null]);
    if (S.keys.rank !== rankKey) {
      S.keys.rank = rankKey;
      sec('ranking').innerHTML = rankingHtml(rows, room, { titles, full: true });
      hydratePortraits(sec('ranking'));
    }
    const cards = awardCards(room.result, charsOf(room), { meta: meta(), won });
    const awardsKey = JSON.stringify([room.result.awards, room.result.titles]);
    if (S.keys.awards !== awardsKey) {
      S.keys.awards = awardsKey;
      const has = cards.length || Object.values(titles).some((t) => t.length);
      sec('awards-sec').hidden = !has;
      sec('awards').innerHTML = has ? awardsHtml(cards, titles, rows) : '';
      hydratePortraits(sec('awards'));
    }
    const appr = appraisalRows(room.result, charsOf(room), { meta: meta(), won });
    const trKey = JSON.stringify(room.result.treasures ?? null);
    if (S.keys.treasures !== trKey) {
      S.keys.treasures = trKey;
      sec('treasures-sec').hidden = !appr.length;
      sec('treasures').innerHTML = appr.length ? treasuresHtml(appr, rows) : '';
    }
    renderMvp(room);
  }

  // ---------- ranking ----------
  const nb = (t) => `<span class="nb">${esc(t)}</span>`; // a part of the sum never breaks inside
  function rankingHtml(rows, room, { titles = {}, full = false } = {}) {
    const bars = breakdownBars(rows);
    const routes = meta().board?.routes ?? {};
    return `<ol class="ranking rs-ranking${full ? '' : ' show'}${full && S.expanded ? ' expanded' : ''}" style="--n:${rows.length}">${rows
      .map((r, i) => {
        const c = r.char;
        const b = bars[i];
        const ts = titles[r.charId] ?? [];
        const routesTxt = (c?.routeHistory ?? []).map((h) => routes[h.route]?.icon ?? '').join(' ');
        const mvp = room.result?.mvp?.winner === r.charId;
        const parts = [
          `현금 ${won(r.money)}`,
          r.debt ? `빚 ${won(r.debt)}` : '',
          r.items > 0 ? `아이템 ${won(r.items)}` : '',
          r.house > 0 ? `집 ${won(r.house)}` : '',
          r.treasures ? `보물 ${won(r.treasures)}` : '',
          r.awards > 0 ? `특별상 ${won(r.awards)}` : '',
        ]
          .filter(Boolean)
          .map(nb);
        const titlesHtml = ts.length ? `<span class="rs-titles">${ts.map((t) => `<span class="rs-title" title="${esc(t.desc)}">${esc(t.icon)} ${esc(t.name)}</span>`).join('')}</span>` : '';
        const extra = full
          ? `<div class="rk-tags">${titlesHtml}${rowExtras(r.raw, c) ?? ''}</div><span class="small muted">${parts.join(' · ')}${Number(r.goalBonus) ? ` · ${nb(`${r.place ? `${r.place}번째 ` : ''}골인 보너스 ${won(r.goalBonus)}`)}` : ''}${routesTxt ? ` · ${nb(`루트 ${routesTxt}`)}` : ''}</span>`
          : `<span class="small muted">${parts.join(' · ')}</span>`;
        return `<li class="rank-row${r.rank === 1 ? ' first' : ''}${c?.isMe ? ' me' : ''}${mvp ? ' mvp' : ''}${full && i >= 3 ? ' rk-fold' : ''}" style="--k:${rows.length - 1 - i};${playerColorVars(playerColor(room, r.charId))}" data-char="${esc(r.charId)}">
          <span class="rk" title="${esc(medal(r.rank))}"><b>${r.rank}</b><small>위</small></span>
          <span class="rk-portrait">${c ? portraitHtml(c, { size: 64 }) : ''}</span>
          <div class="rk-body"><div class="rk-head"><b>${esc(r.name)}</b>${mvp ? ' <span class="rs-crown" title="MVP">👑 MVP</span>' : ''} <small class="muted">${c ? ownerName(c) : ''}</small></div>
            <span class="rs-bar" role="img" aria-label="${esc(b.segments.map((s) => `${s.label} ${won(s.value)}`).join(', ') || '자산 없음')}">${b.segments
              .map((s) => `<i class="seg" style="--w:${s.pct}%;--c:${s.color}" title="${esc(`${s.icon} ${s.label} ${won(s.value)}`)}"></i>`)
              .join('')}${b.negative ? `<i class="seg neg" style="--w:${b.negPct}%" title="${esc(`빚 -${won(b.negative)}`)}"></i>` : ''}</span>
            ${extra}</div>
          <span class="rk-total">${moneyHtml(r.total)}</span>
        </li>`;
      })
      .join('')}</ol>${
      full && rows.length > 3
        ? `<button type="button" class="btn small rs-more" data-rs="more" aria-expanded="${S.expanded ? 'true' : 'false'}">${S.expanded ? '▲ 4위부터 간단히' : `▼ 4위부터 자세히 (${rows.length - 3}명)`}</button>`
        : ''
    }<div class="rs-legend" aria-hidden="true">${BREAKDOWN.map((b) => `<span><i style="--c:${b.color}"></i>${esc(b.icon)} ${esc(b.label)}</span>`).join('')}<span><i class="neg"></i>빚</span></div>`;
  }
  const ownerName = (c) => (c.ownerId === 'cpu' || c.cpu ? '<span class="cpu-badge" title="컴퓨터 플레이어">🤖 CPU</span>' : esc(c.ownerName ?? ''));

  function awardsHtml(cards, titles, rows) {
    const names = new Map(rows.map((r) => [r.charId, r]));
    const tRows = Object.entries(titles).filter(([, t]) => t.length);
    return `${cards.length ? `<div class="rs-awards">${[...cards].sort((a, b) => Object.keys(AWARD_KINDS).indexOf(a.kind) - Object.keys(AWARD_KINDS).indexOf(b.kind)).map(awardCardHtml).join('')}</div>` : ''}${
      tRows.length
        ? `<div class="rs-title-list">${tRows
            .map(([id, ts]) => {
              const r = names.get(id);
              return `<div class="rs-title-row"><span class="rs-tr-av">${r?.char ? portraitHtml(r.char, { size: 28 }) : ''}</span><b>${esc(r?.name ?? '')}</b>${ts
                .map((t) => `<span class="rs-title" title="${esc(t.desc)}">${esc(t.icon)} ${esc(t.name)}</span>`)
                .join('')}</div>`;
            })
            .join('')}</div>`
        : ''
    }`;
  }
  function awardCardHtml(a) {
    const kind = AWARD_KINDS[a.kind];
    return `<div class="rs-award${kind ? ` k-${kind.id}` : ''}"><span class="rs-aw-ic" aria-hidden="true">${esc(a.icon)}</span>${kind ? `<span class="rs-aw-kind">${kind.icon} ${esc(kind.label)}</span>` : ''}<b class="rs-aw-name">${esc(a.name)}</b>${a.desc ? `<small class="rs-aw-desc">${esc(a.desc)}</small>` : ''}<span class="rs-aw-win">${a.winners
      .map((w) => `<span class="rs-aw-who">${w.char ? portraitHtml(w.char, { size: 32 }) : ''}<b>${esc(w.name)}</b></span>`)
      .join('')}</span>${a.bonusText ? `<span class="rs-aw-bonus">${esc(a.bonusText)}</span>` : ''}</div>`;
  }

  function treasuresHtml(appr) {
    const totals = appraisalTotals(appr);
    return `<ul class="rs-tr">${appr
      .map(
        (t) => `<li class="rs-tr-item${t.fake ? ' fake' : ''}">${treasureArtHtml(t.treasureId, { art: artFor('treasure', t.treasureId), meta: meta(), icon: t.info.icon, name: t.info.name, cls: 'rs-tr-art' })}<span class="rs-tr-body"><b>${t.souvenir ? '✍️ ' : ''}${esc(t.info.name)}</b><small>${esc(t.name)}${t.moved ? ' · 🙏 소원으로 받음' : ''}</small></span><span class="rs-tr-v">${esc(t.text)}</span></li>`,
      )
      .join('')}</ul><p class="small muted rs-tr-sum">${Object.entries(totals)
      .map(([id, v]) => `${esc(appr.find((x) => x.charId === id)?.name ?? '')} ${esc(won(v))}`)
      .join(' · ')}</p>`;
  }

  // ---------- podium ----------
  function podiumEntries(room) {
    return S.rows.map((r) => ({ char: { ...(r.char ?? { id: r.charId, name: r.name, avatar: {} }), color: playerColor(room, r.charId) }, step: r.rank <= 3 ? r.rank : 0, rank: r.rank, total: r.total, crown: room.result?.mvp?.winner === r.charId }));
  }

  function podium2dHtml(room) {
    const lay = podiumLayout(S.rows);
    const mvp = room.result?.mvp?.winner ?? null;
    const col = (place) => {
      const step = lay.steps.find((s) => s.place === place);
      const k = step.rows.length;
      return `<div class="pd2-col p${place}"><div class="pd2-figs${k > 1 ? ' multi' : ''}">${step.rows
        .map(
          (r) => `<div class="pd2-fig${r.char?.isMe ? ' me' : ''}" data-char="${esc(r.charId)}" style="${playerColorVars(playerColor(room, r.charId))}">${mvp === r.charId ? '<span class="pd2-crown" title="MVP">👑</span>' : ''}<span class="pd2-av">${
            r.char ? portraitHtml(r.char, { size: k > 1 ? (k > 2 ? 54 : 74) : place === 1 ? 138 : 112, crop: 'fit' }) : ''
          }</span><b class="pd2-name">${esc(r.name)}</b><small class="pd2-total">${esc(won(r.total))}</small></div>`,
        )
        .join('')}</div><div class="pd2-block"><span class="pd2-num">${place}</span></div></div>`;
    };
    return `<div class="pd2"><div class="pd2-confetti" aria-hidden="true">${Array.from({ length: 18 }, (_, i) => `<i style="--i:${i};--x:${(i * 41) % 100}%"></i>`).join('')}</div><div class="pd2-steps">${lay.order
      .map(col)
      .join('')}</div>${lay.others.length ? `<div class="pd2-others">${lay.others.map((r) => `<span class="pd2-other${r.char?.isMe ? ' me' : ''}">${medal(r.rank)} ${r.char ? portraitHtml(r.char, { size: 24 }) : ''}${esc(r.name)}</span>`).join('')}</div>` : ''}</div>`;
  }

  /** Podium element (moved between the show overlay and the page — a WebGL canvas keeps its context). */
  function createPodiumView(room) {
    const el = document.createElement('div');
    el.className = 'rs-podium-view';
    const view = { el, is3d: false, pd: null, shot: 'page' };
    const top = S.rows.filter((r) => r.rank <= 3);
    const caption = `<p class="rs-podium-cap">${top.map((r) => nb(`${medal(r.rank)} ${r.name} ${won(r.total)}`)).join(' · ')}</p>`;
    const as2d = () => {
      view.is3d = false;
      el.classList.remove('is3d');
      el.innerHTML = podium2dHtml(room);
      hydratePortraits(el);
    };
    if (want3D()) {
      view.is3d = true;
      el.classList.add('is3d');
      el.innerHTML = `<canvas class="rs-podium-canvas" aria-label="3D 시상대"></canvas>${caption}`;
      import('../scene/podium3d.js')
        .then(({ createPodium3D }) => {
          if (!el.isConnected && !el.parentNode) return;
          view.pd = createPodium3D(el.querySelector('canvas'), { defs: meta(), entries: podiumEntries(room), reducedMotion: reduced(), mascots: false }); // the MCs have their own places
          view.pd.setShot(view.shot);
          if (typeof location !== 'undefined' && new URLSearchParams(location.search).has('debug')) globalThis.__podium3d = view.pd;
        })
        .catch((err) => {
          console.warn('[podium3d]', err);
          as2d();
        });
    } else as2d();
    view.celebrate = () => {
      view.pd?.celebrate();
      if (!view.is3d) {
        const c = el.querySelector('.pd2');
        c?.classList.remove('party');
        void c?.offsetWidth;
        c?.classList.add('party');
      }
    };
    view.setShot = (kind) => {
      view.shot = kind;
      view.pd?.setShot(kind);
    };
    view.setCrown = (charId) => {
      view.pd?.setCrown(charId);
      if (!view.is3d) for (const f of el.querySelectorAll('.pd2-fig')) {
        const on = f.dataset.char === charId;
        const has = f.querySelector('.pd2-crown');
        if (on && !has) f.insertAdjacentHTML('afterbegin', '<span class="pd2-crown" title="MVP">👑</span>');
        if (!on && has) has.remove();
      }
    };
    view.snapshot = (w, h) => view.pd?.snapshot(w, h) ?? null;
    view.dispose = () => view.pd?.dispose();
    return view;
  }

  // ---------- MVP ----------
  function renderMvp(room) {
    const box = S.host?.querySelector('[data-rs="mvp"]');
    if (!box) return;
    const t = now();
    const st = mvpState(room, { now: t });
    if (!st) {
      box.hidden = true;
      return;
    }
    const btns = voteButtons(room, { now: t });
    const key = JSON.stringify([room.result.mvp, st.open, room.me?.id ?? null]);
    if (S.keys.mvp === key) return;
    S.keys.mvp = key;
    box.hidden = false;
    const byId = new Map(charsOf(room).map((c) => [c.id, c]));
    const winner = st.winner ? byId.get(st.winner) : null;
    box.classList.toggle('decided', !!winner);
    box.innerHTML = `
      <h3>👑 MVP 투표 ${
        winner ? '<span class="rs-mvp-state done">결과 발표!</span>' : st.open ? `<span class="rs-mvp-state" data-rs-deadline="${st.closesAt ?? ''}">${st.closesAt ? `남은 시간 ${countdownText(st.closesAt - t)}` : '투표 중'}</span>` : '<span class="rs-mvp-state">투표 마감</span>'
      }</h3>
      ${
        winner
          ? `<div class="rs-mvp-win"><span class="rs-mvp-av">${portraitHtml(winner, { size: 72, crop: 'bust' })}</span><span><b>👑 MVP · ${esc(winner.name)}</b><small>${st.counts[winner.id] ?? 0}표 / 총 ${st.total}표${room.result.mvp?.note === 'noVoters' ? ' · 투표할 사람이 없어 1등이 MVP' : room.result.mvp?.note === 'noVotes' ? ' · 표가 없어 1등이 MVP' : ''}</small>${room.result.mvp?.line ? `<q class="rs-mvp-line">${esc(room.result.mvp.line)}</q>` : ''}</span><span class="rs-mvp-mc" data-rs="mvp-mc"></span></div>`
          : `<p class="small muted">${st.spectator ? '👀 관전자는 투표 결과만 볼 수 있어요.' : st.open ? '오늘 가장 빛난 인생에게 한 표! 내 캐릭터에는 투표할 수 없어요. (마감 전까지 바꿀 수 있어요)' : '투표가 마감됐어요. 결과를 기다리는 중…'}</p>`
      }
      <div class="rs-votes">${btns
        .map((b) => {
          const c = byId.get(b.charId);
          const pct = st.total ? Math.round((b.count / st.total) * 100) : 0;
          return `<div class="rs-vote${b.winner ? ' winner' : ''}${b.leader && !winner ? ' leader' : ''}${b.voted ? ' voted' : ''}${b.own ? ' own' : ''}">
            <span class="rs-vote-av">${c ? portraitHtml(c, { size: 40 }) : ''}</span>
            <span class="rs-vote-body"><b>${b.winner ? '👑 ' : ''}${esc(b.name)}</b><span class="rs-vote-bar" role="meter" aria-label="${esc(b.name)} 득표" aria-valuemin="0" aria-valuemax="${st.total}" aria-valuenow="${b.count}"><i style="width:${pct}%"></i></span><small>${b.count}표</small></span>
            ${
              b.showButton && !winner
                ? `<button type="button" class="btn tiny${b.voted ? ' on' : ''}" data-vote="${esc(b.charId)}" ${b.disabled ? 'disabled' : ''} title="${esc(b.reason ?? `${b.name}에게 투표`)}">${b.voted ? '✅ 내 한 표' : b.own ? '내 캐릭터' : '👍 투표'}</button>`
                : ''
            }
          </div>`;
        })
        .join('')}</div>`;
    hydratePortraits(box);
    const invite = !winner && st.open && mcOn() ? mcParts(room.result).mvp ?? [] : [];
    if (invite.length) {
      const l = invite.at(-1);
      const booth = createMcBooth({ ids: [l.speaker], size: 48 });
      booth.say(l);
      booth.el.classList.add('rs-mvp-invite');
      box.querySelector('h3')?.after(booth.el);
    }
    if (winner && S.mvpSeen !== winner.id) {
      S.mvpSeen = winner.id;
      // the state arrives before its events: give mvpDecided (with its MC lines) a moment to land
      setTimeout(() => S.room === room && celebrateMvp(room, winner), 120);
    } else if (winner) {
      const lines = decidedLines(winner);
      const last = lines.at(-1);
      const slot = box.querySelector('[data-rs="mvp-mc"]');
      if (slot && last && mcOn()) {
        const booth = createMcBooth({ ids: [last.speaker], size: 56 });
        booth.say(last);
        slot.replaceChildren(booth.el);
      }
    }
  }

  function celebrateMvp(room, winner) {
    S.podium?.setCrown(winner.id);
    S.podium?.celebrate();
    const lines = decidedLines(winner);
    const slot = S.host?.querySelector('[data-rs="mvp-mc"]');
    if (slot && lines.length && mcOn()) {
      const booth = createMcBooth({ ids: ['hoya', 'bomi'].filter((id) => lines.some((l) => l.speaker === id)), size: 56 });
      slot.replaceChildren(booth.el);
      playMcScript(booth, lines, { gap: 1300, hold: 99999, cancelled: () => !slot.isConnected });
    }
    if (!S.show) toast(`👑 MVP는 ${winner.name}!`);
  }

  /** MC lines of the decided MVP: the mvpDecided event's, else built-ins (result.mc 'mvp' = the vote invitation). */
  function decidedLines(winner) {
    if (!mcOn()) return [];
    return S.mvpLines?.length ? S.mvpLines : fallbackMc('mvp', { name: winner.name });
  }

  function tick() {
    if (!S.host?.isConnected || !S.room) return;
    const t = now();
    for (const d of S.host.querySelectorAll('[data-rs-deadline]')) {
      const at = Number(d.dataset.rsDeadline);
      if (at) d.textContent = `남은 시간 ${countdownText(at - t)}`;
    }
    // the deadline passed locally → the key (with `open`) changes → buttons lock (the server sends mvpDecided)
    renderMvp(S.room);
    const st = mvpState(S.room, { now: t });
    const showVote = !!S.show && !!st?.canVote && !st.myVote;
    voteBtn.hidden = !showVote;
    overlay.classList.toggle('has-vote', showVote); // phones: the pill sits at the bottom → the MC booth moves above it
    if (showVote) {
      voteBtn.innerHTML = `👑 <span class="rv-long">MVP </span><span class="rv-mid">투표</span><span class="rv-long">하기</span>${st.closesAt ? `<span class="rv-mid"> · </span>${countdownText(st.closesAt - t)}` : ''}`;
      voteBtn.classList.toggle('urgent', !!st.closesAt && st.closesAt - t < 20000);
    }
  }

  async function onHostClick(ev) {
    const t = ev.target;
    const more = t.closest('[data-rs="more"]');
    if (more) {
      // phones: places 4+ start folded (name + total); this toggles their details
      S.expanded = !S.expanded;
      const ol = S.host.querySelector('.rs-ranking');
      ol?.classList.toggle('expanded', S.expanded);
      more.setAttribute('aria-expanded', String(S.expanded));
      more.textContent = S.expanded ? '▲ 4위부터 간단히' : `▼ 4위부터 자세히 (${Math.max(0, S.rows.length - 3)}명)`;
      return;
    }
    const v = t.closest('[data-vote]');
    if (v && !v.disabled) {
      const box = S.host.querySelector('[data-rs="mvp"]');
      for (const b of box.querySelectorAll('[data-vote]')) b.disabled = true;
      try {
        await act({ type: 'vote', targetId: v.dataset.vote });
// (no toast: the card itself turns into 「✅ 내 한 표」 and counts it)
      } catch (err) {
        toast(err?.message || '투표하지 못했어요.', 'error');
      } finally {
        S.keys.mvp = null;
        if (S.room) renderMvp(S.room);
      }
      return;
    }
    if (t.closest('[data-rs="replay"]')) return play({ force: true });
    if (t.closest('[data-rs="photo"]')) return openPhoto();
  }

  function openPhoto() {
    const room = S.room;
    if (!room) return;
    openPhotoDialog({
      entries: S.rows.map((r) => ({ char: r.char ?? { id: r.charId, name: r.name, avatar: {} }, rank: r.rank, color: playerColor(room, r.charId).main })),
      code: room.code ?? '',
      findAsset,
      podium: S.podium?.is3d && S.podium.pd ? S.podium : null,
      toast,
      date: new Date(room.result?.finishedAt ?? Date.now()),
    });
  }

  function onEvents(events = []) {
    for (const e of events) {
      if (e.type !== 'mvpDecided') continue;
      const room = S.room;
      const c = room?.characters?.find((x) => x.id === e.charId);
      S.mvpLines = e.mc?.length ? e.mc : null;
      if (room && c && S.mvpSeen !== c.id && room.result?.mvp?.winner === c.id) {
        S.keys.mvp = null;
        renderMvp(room);
      } else if (c && S.mvpSeen !== c.id) {
        // the state has not caught up yet → celebrate once it does (renderMvp); meanwhile a toast
        toast(`👑 MVP는 ${c.name}!`);
      }
    }
  }

  // ---------- the show ----------
  function stepDots(steps, i) {
    $o.steps.innerHTML = steps.map((s, k) => `<i class="${k < i ? 'done' : k === i ? 'on' : ''}"></i>`).join('');
  }

  /** The stage of a step: sign text (+ colour), dots, an empty middle. The line-up stays (hidden with `line: false`). */
  function setStage(title, steps, i, { sign = '', line = true, cap = '', step = steps[i]?.id ?? '' } = {}) {
    if (overlay.hidden) {
      // the curtain is closed in the first frame and opens on the stage
      overlay.classList.remove('opening');
      overlay.hidden = false;
      void overlay.offsetWidth;
      overlay.classList.add('opening');
    }
    overlay.classList.remove('under');
    document.body.classList.add('rshow-open');
    $o.sign.className = `gx-sign rshow-sign ${sign}`;
    void $o.sign.offsetWidth;
    $o.sign.classList.add('swap');
    $o.title.textContent = title;
    stepDots(steps, i);
    caption(cap);
    $o.body.innerHTML = '';
    if (line) ensureLine();
    $o.line.hidden = !line;
    overlay.classList.remove('dim');
    overlay.dataset.step = step;
  }
  function caption(html) {
    $o.cap.innerHTML = html;
    $o.cap.hidden = !html;
  }
  /** The contestants (built once per play). */
  function ensureLine() {
    if (S.line) return S.line;
    S.line = createLineup({ rows: S.rows, chars: orderedChars(S.room), room: S.room, meta: meta() });
    S.tally = new Map(tallyPhases(S.rows).map((p) => [p.key, p]));
    $o.line.replaceChildren(S.line.el);
    return S.line;
  }

  function makeToken() {
    const tk = { cancelled: false, skipStep: false, skipChar: null, wake: null, step: null };
    tk.next = () => {
      tk.skipStep = true;
      tk.wake?.();
    };
    tk.wait = (ms) =>
      new Promise((resolve) => {
        if (tk.cancelled || tk.skipStep) return resolve();
        const t = setTimeout(done, ms);
        function done() {
          clearTimeout(t);
          tk.wake = null;
          resolve();
        }
        tk.wake = done;
      });
    return tk;
  }

  function sayMc(lines, key) {
    if (!lines?.length || !mcOn()) return;
    if (!S.talk) {
      S.talk = createTalk({ ids: ['hoya', 'bomi'] });
      $o.mc.replaceChildren(S.talk.el);
    }
    S.talk.say(lines, { key, loop: false });
  }

  // ---------- 「집계 중」 ----------
  const TALLY_TEXT = { cash: '현금에서 빚을 뺀 금액!', house: '노년 시세로 계산한 집값!', items: '아이템을 되팔면 얼마?' };
  const TALLY_SAY = {
    cash: { speaker: 'bomi', line: '먼저 현금에서 빚을 뺍니다.', pose: 'mic' },
    house: { speaker: 'hoya', line: '집값은 얼마나 됐을까멍?', expression: 'surprise' },
    items: { speaker: 'bomi', line: '아이템은 되파는 값으로 계산합니다.' },
  };
  function tallyArt(key, id) {
    const c = charsOf(S.room).find((x) => x.id === id);
    if (key === 'house') {
      const h = houseOf(c, meta());
      return { html: houseArtHtml(h?.id ?? c?.house?.id, { art: artFor('house', h?.id ?? c?.house?.id) }), name: h?.name ?? '집' };
    }
    if (key === 'items') return { html: itemsOf(c, meta()).slice(0, 3).map((i) => itemIconHtml(i.id, { art: artFor('item', i.id), meta: meta() })).join('') || '🛍️', name: '' };
    return { html: '<span class="pc-emoji">💰</span>', name: '' };
  }
  const TALLY_ROOM_MS = 420; // > the size transition of `.ct-spot` (result.css)
  /** The phases that play on their own (cash, house, items): everybody's card pops at once and drops into the counter. */
  async function playTally(tk, steps, i) {
    const line = ensureLine();
    for (const key of ['cash', 'house', 'items']) {
      const p = S.tally.get(key);
      if (!p) continue;
      S.tally.delete(key);
      if (tk.cancelled) return;
      if (tk.skipStep) {
        for (const a of p.adds) line.add(a.charId, a.value, { ms: 0 });
        continue;
      }
      const opening = overlay.dataset.step !== 'tally';
      setStage('집계 중!', steps, i, { step: 'tally', sign: 'pink', cap: `<b class="cap-tab">${p.icon} ${esc(p.label)}</b>${esc(TALLY_TEXT[key])}` });
      sayMc([TALLY_SAY[key]], `tally-${key}`);
      if (opening) await tk.wait(TALLY_ROOM_MS); // the figures shrink first: the cards need the room below the caption
      if (tk.cancelled) return;
      p.adds.forEach((a, k) =>
        setTimeout(() => {
          if (tk.cancelled) return;
          const art = tallyArt(key, a.charId);
          line.pop(a.charId, art.html, { amount: a.value, name: art.name });
        }, 90 * k),
      );
      sfx('pop');
      await tk.wait(TALLY_MS * 0.42);
      if (tk.cancelled) return;
      line.el.classList.add('drop');
      sfx(p.adds.some((a) => a.value > 0) ? 'coins' : 'money_down');
      for (const a of p.adds) {
        line.add(a.charId, a.value, { ms: 650 });
        line.act(a.charId, { expression: a.value > 0 ? 'joy' : a.value < 0 ? 'cry' : 'neutral' });
      }
      await tk.wait(TALLY_MS * 0.58);
      line.el.classList.remove('drop');
      line.clear();
    }
    tk.skipStep = false;
  }
  /** Whatever a skipped step would have added (so the totals are right when the ranks are called). */
  function settle() {
    const line = ensureLine();
    for (const r of S.rows) line.set(r.charId, r.total);
    S.tally.clear();
    line.clear();
  }

  async function play({ force = false } = {}) {
    const room = S.room;
    if (!room?.result || !S.rows.length) return;
    if (S.show && !force) return;
    stopShow(false);
    sSet(watchedKey(room), '1');
    const tk = makeToken();
    S.show = tk;
    skipBtn.hidden = false;
    dropStage();
    soundScene('result');
    const chars = orderedChars(room);
    const intro = linesFor(room, 'intro');
    const plan = planResultShow(room.result, { characters: charsOf(room), meta: meta(), introMs: intro.length ? mcScriptMs(intro, { delay: 350, gap: 1500, hold: 1600 }) : 3000, won });
    try {
      for (let i = 0; i < plan.steps.length && !tk.cancelled; i++) {
        const step = plan.steps[i];
        tk.step = step.id;
        tk.skipStep = false;
        if (step.id === 'intro') await stepIntro(room, step, intro, plan.steps, i, tk);
        else if (step.id === 'highlights') await stepHighlights(room, step, chars, tk);
        else {
          await playTally(tk, plan.steps, i);
          if (tk.cancelled) break;
          if (step.id === 'appraisal') await stepAppraisal(room, step, plan.steps, i, tk);
          else if (step.id === 'awards') await stepAwards(room, step, plan.steps, i, tk);
          else if (step.id === 'ranking') await stepRanking(room, step, plan.steps, i, tk);
          else if (step.id === 'podium') await stepPodium(room, step, plan.steps, i, tk);
        }
      }
    } catch (err) {
      console.warn('[result show]', err);
    }
    if (S.show === tk) stopShow(true);
  }

  async function stepIntro(room, step, lines, steps, i, tk) {
    setStage('인생 결산 방송', steps, i, { sign: 'gold' });
    S.line.el.classList.add('enter');
    sfx('applause');
    for (const id of S.line.ids) S.line.act(id, { expression: 'joy', pose: 'wave' });
    sayMc(lines.length ? lines : [{ speaker: 'hoya', line: '인생 결산 방송을 시작한다멍!' }, { speaker: 'bomi', line: '과연 누가 제일 잘 살았을까요?' }], 'intro');
    await tk.wait(step.ms);
    S.line?.el.classList.remove('enter');
  }

  async function stepHighlights(room, step, chars, tk) {
    overlay.classList.add('under'); // the stage stays behind the cut-ins (and between two of them), not the result page
    const byId = new Map(charsOf(room).map((c) => [c.id, c]));
    for (const sl of step.slides) {
      if (tk.cancelled) return;
      if (tk.skipChar === sl.charId) continue;
      const c = byId.get(sl.charId);
      const tone = TONES.includes(sl.tone) ? sl.tone : 'neutral';
      const amount = sl.amount;
      let auto = false;
      await cutin.show(
        {
          key: `hl:${sl.charId}:${sl.index}`,
          kind: 'highlight',
          tone,
          scene: sl.scene || 'none',
          tag: `🎬 하이라이트 · ${medal(sl.rank)} ${sl.name}`,
          who: `${sl.name}${sl.turnNo ? ` · 턴 ${sl.turnNo}` : ''}`,
          text: [sl.text || '인생의 한 장면'],
          line: sl.line || null,
          speaker: sl.charId,
          chips: amount ? [{ text: `${amount > 0 ? '+' : ''}${won(amount)}`, kind: amount > 0 ? 'plus' : 'minus' }] : [],
          cast: c ? [{ char: c, pose: poseFor({ type: sl.type, tone, emotion: sl.emotion }, { delta: amount ?? 0 }), emotion: sl.emotion && sl.emotion !== 'neutral' ? sl.emotion : tone === 'bad' ? 'cry' : tone === 'love' ? 'love' : 'joy' }] : [],
          bigWin: false,
          currentId: sl.charId,
          era: `${sl.name}의 인생 ${sl.index + 1}/${sl.count}`,
          autoMs: sl.ms,
          ref: sl.ref,
          amount,
          room,
          characters: chars,
        },
        { onClose: (r) => (auto = r === 'auto') },
      );
      // tapped before the slide ran out → skip the rest of this character's highlights
      if (!auto && !tk.cancelled) tk.skipChar = sl.charId;
    }
  }

  async function stepAppraisal(room, step, steps, i, tk) {
    const line = ensureLine();
    setStage('보물 감정!', steps, i, { sign: 'blue' });
    // the server's lines name the best treasure → said when that card turns, not before
    const star = starTreasure(step.rows);
    sayMc([{ speaker: 'hoya', line: '두근두근! 진짜 보물은 얼마일까멍?', expression: 'surprise' }], 'appraisal-open');
    const art = (t) => treasureArtHtml(t.treasureId, { art: artFor('treasure', t.treasureId), meta: meta(), icon: t.info.icon, name: t.info.name, cls: 'rs-tc-art' });
    const done = new Set();
    await tk.wait(700);
    for (const t of step.rows) {
      if (tk.cancelled || tk.skipStep) break;
      line.clear();
      line.hot([t.charId]);
      line.pop(t.charId, art(t), { amount: '???', cls: 'drum', name: t.info.name });
      caption(`<b class="cap-tab">💎 ${esc(t.name)}</b>「${esc(t.info.name)}」 감정가는…?`);
      sfx('tick');
      await tk.wait(step.flipMs * 0.5);
      if (tk.cancelled) return;
      line.pop(t.charId, art(t), { amount: t.fake ? '가짜!' : t.value, cls: `flip${t.fake ? ' fake' : ''}`, name: t.info.name });
      caption(`<b class="cap-tab">💎 ${esc(t.name)}</b>${t.line ? esc(t.line) : `「${esc(t.info.name)}」 ${esc(t.text)}`}`);
      sfx(t.fake ? 'fail' : t.value >= 150 ? 'treasure' : 'coins');
      line.add(t.charId, t.value, { ms: step.flipMs * 0.4 });
      line.act(t.charId, { expression: t.fake ? 'shock' : 'joy' });
      if (t === star) sayMc(linesFor(room, 'appraisal'), 'appraisal');
      done.add(t);
      await tk.wait(step.flipMs * 0.5);
    }
    if (tk.cancelled) return;
    for (const t of step.rows) if (!done.has(t)) line.add(t.charId, t.value, { ms: 300 });
    S.tally.delete('treasures');
    tk.skipStep = false;
    const best = [...step.rows].sort((a, b) => b.value - a.value)[0];
    if (best && !best.fake) caption(`<b class="cap-tab">💎 최고 감정가</b>${esc(best.name)}의 「${esc(best.info.name)}」 ${esc(best.text)}!`);
    await tk.wait(1600);
    line.clear();
    line.hot();
  }

  async function stepAwards(room, step, steps, i, tk) {
    const line = ensureLine();
    setStage('특별상!', steps, i, { sign: 'gold' });
    const groups = awardGroups(awardShowOrder(step.cards)); // up to three at once, the finale alone at the end
    const ms = awardGroupMs(groups.length);
    const star = starAward(step.cards); // the server's MC lines are about this one
    const done = new Set();
    let secret = false;
    for (const [k, g] of groups.entries()) {
      if (tk.cancelled || tk.skipStep) break;
      const last = k === groups.length - 1;
      const adds = awardAdds(g);
      const hidden = g[0].kind === 'secret';
      if (hidden && !secret) {
        secret = true;
        setStage('비밀 상 공개!', steps, i, { sign: 'blue' });
      }
      $o.body.innerHTML = `<div class="aw-row${g.length > 1 ? ' many' : ''}${hidden ? ' secret' : ''}">${g
        .map(
          (a, i) => `<div class="aw-card" style="--i:${i}"><span class="aw-ic" aria-hidden="true">${esc(a.icon)}</span><span class="aw-txt"><b>${esc(a.name)}</b>${a.desc ? `<small>${esc(a.desc)}</small>` : ''}${last && a.line ? `<q>${esc(a.line)}</q>` : ''}</span><span class="aw-who">${esc(winnersText(a, S.rows.length))}</span>${hidden ? '<span class="aw-cover" aria-hidden="true"><i>🔒</i><b>비밀 상</b></span>' : ''}</div>`,
        )
        .join('')}</div>`;
      line.hot(hidden ? [] : adds.map((x) => x.charId));
      if (hidden) {
        // face down first: nobody knew these awards existed; then every card turns
        sfx('tick');
        await tk.wait(last ? 1150 : 850);
        if (tk.cancelled) return;
        $o.body.querySelector('.aw-row')?.classList.add('open');
        line.hot(adds.map((x) => x.charId));
      }
      sfx('stamp');
      const server = g.includes(star) ? linesFor(room, 'awards') : [];
      sayMc(server.length ? server : [awardLine(g, k)], `awards-${k}`);
      await tk.wait(480);
      if (tk.cancelled) return;
      for (const x of adds) {
        if (x.bonus) {
          line.pop(x.charId, x.icons.map((ic) => `<span class="pc-emoji">${esc(ic)}</span>`).join(''), { amount: x.bonus, cls: 'small' });
          line.add(x.charId, x.bonus, { ms: 600 });
        }
        line.act(x.charId, { expression: 'joy', pose: 'cheer' });
      }
      sfx('coins');
      for (const a of g) done.add(a);
      await tk.wait(ms - 480);
      line.clear();
    }
    if (tk.cancelled) return;
    for (const a of step.cards) if (!done.has(a)) for (const w of a.winners) line.add(w.charId, a.bonus, { ms: 300 });
    S.tally.delete('awards');
    tk.skipStep = false;
    line.hot();
    $o.body.innerHTML = '';
    if (Object.values(step.titles).some((t) => t.length)) {
      setStage('인생 칭호', steps, i, { step: 'titles', sign: 'green', cap: '<b class="cap-tab">🎖️ 칭호</b>이런 인생을 살았다고 합니다!' });
      line.titles(step.titles);
      sfx('sparkle');
      await tk.wait(3000);
    } else await tk.wait(600);
  }

  async function stepRanking(room, step, steps, i, tk) {
    const line = ensureLine();
    setStage('순위 발표!', steps, i, { sign: '' });
    settle();
    line.titles();
    const groups = revealGroups(S.rows);
    sayMc([{ speaker: 'bomi', line: '최종 순위를 발표하겠습니다.', pose: 'mic' }], 'ranking-open');
    overlay.classList.add('dim');
    const waits = revealDelays(groups.length, step.ms - 1800);
    let roll = null;
    try {
      roll = audio.drumroll?.(Math.min(3900, step.ms - 1800), { hit: null }) ?? null;
    } catch {
      /* no audio */
    }
    for (let k = 0; k < groups.length; k++) {
      const g = groups[k];
      const first = k === groups.length - 1;
      caption(first ? '<b class="cap-tab">👑 1위</b>오늘의 인생 우승자는…!' : `<b class="cap-tab">${g.rank}위</b>`);
      await tk.wait(waits[k]);
      if (tk.cancelled) return roll?.stop?.();
      for (const r of g.rows) {
        line.stamp(r.charId, g.rank);
        line.act(r.charId, { expression: first ? 'joy' : k === 0 && groups.length > 2 ? 'cry' : 'sweat', pose: first ? 'cheer' : k === 0 && groups.length > 2 ? 'cry' : null });
      }
      if (!first) caption(`<b class="cap-tab">${g.rank}위</b>${esc(g.rows.map((r) => r.name).join(' · '))} · ${esc(won(g.rows[0].total))}`);
      sfx(first ? 'slam' : 'stamp');
      // the MCs speak about the one who is on the stage right now: the penalty with the last place, the congratulations with the first
      if (first) sayMc(linesFor(room, 'winner'), 'winner');
      else if (k === 0) sayMc([...linesFor(room, 'last'), ...linesFor(room, 'penalty')], 'last');
    }
    roll?.stop?.();
    overlay.classList.remove('dim');
    const win = groups.at(-1).rows;
    line.hot(win.map((r) => r.charId));
    caption(`<b class="cap-tab">👑 1위</b>${esc(win.map((r) => r.name).join(' · '))} · ${esc(won(win[0].total))}!`);
    $o.body.innerHTML = `${confettiHtml(46, { seed: 3, once: true })}`;
    sfx('applause');
    tk.skipStep = false;
    await tk.wait(1800);
  }

  async function stepPodium(room, step, steps, i, tk) {
    setStage('최종 결과', steps, i, { sign: 'gold', line: false });
    const win = S.rows.filter((r) => r.rank === 1);
    $o.body.innerHTML = `${confettiHtml(60, { seed: 11 })}<div class="rs-podium-stage${S.podium?.is3d ? ' is3d' : ''}"></div><div class="win-card"${win.length === 1 ? ` style="${playerColorVars(playerColor(room, win[0].charId))}"` : ''}><span class="gx-lettering gold play" data-t="우승!">우승!</span><b>${esc(win.map((r) => r.name).join(' · '))}</b>${moneyHtml(win[0]?.total ?? 0, { cls: 'big' })}</div>`;
    if (S.podium) $o.body.querySelector('.rs-podium-stage').appendChild(S.podium.el);
    S.podium?.setShot('show');
    S.podium?.celebrate();
    sfx('victory');
    sfx('confetti', { delay: 0.35 });
    sayMc(linesFor(room, 'winner'), 'winner');
    await tk.wait(step.ms);
  }

  /** Remove the line-up and the talk box (a new play builds fresh ones). */
  function dropStage() {
    S.line?.destroy();
    S.line = null;
    S.tally = new Map();
    S.talk?.destroy();
    S.talk = null;
    $o.body.innerHTML = '';
    $o.mc.innerHTML = '';
    overlay.classList.remove('dim');
  }

  /** End the show (natural end or skip): the podium goes back into the page. */
  function stopShow(finished) {
    const tk = S.show;
    if (tk) {
      tk.cancelled = true;
      tk.wake?.();
    }
    S.show = null;
    skipBtn.hidden = true;
    voteBtn.hidden = true;
    overlay.classList.remove('has-vote', 'under', 'opening');
    if (tk) cutin.hide();
    overlay.hidden = true;
    document.body.classList.remove('rshow-open');
    const slot = S.host?.querySelector('[data-rs="podium"]');
    if (slot && S.podium && S.podium.el.parentNode !== slot) slot.appendChild(S.podium.el);
    S.podium?.setShot('page');
    dropStage();
    if (tk) soundScene('ending');
    if (finished && tk) S.podium?.celebrate();
  }

  function skip() {
    if (!S.show) return;
    stopShow(true);
  }

  return {
    render,
    onEvents,
    play,
    skip,
    get playing() {
      return !!S.show;
    },
    get podium() {
      return S.podium;
    },
    openPhoto,
    /** Leaving the room: stop the show, drop the podium. */
    reset() {
      stopShow(false);
      clearInterval(S.tick);
      S.podium?.dispose();
      S.podium = null;
      S.key = null;
      S.host = null;
      S.room = null;
    },
    destroy() {
      this.reset();
      overlay.remove();
      skipBtn.remove();
      voteBtn.remove();
    },
  };
}
