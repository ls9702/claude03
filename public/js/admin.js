// Admin page: login, create room (per-era turns), room list, lobby detail, start/end/delete.
import { loadAssetIndex } from './assets.js';
import { charaToken, setCharaMeta } from './ui/chara.js';
import { cpuHandicapText, cpuLevelOf, cpuLevelOptions, cpuLevelText, cpuPersonalityHtml, cpuPersonalityOptions, ownerHtml } from './format.js';
import { lapSize, loopConfig } from './shared/loop.js';
import { lengthEstimate, paceBadge, paceInfo, pacePlan } from './shared/pace.js';
import { worldLabel, worldOf } from './shared/world.js';

/** 세계 설정 line of the room detail (a room without `world` = an old save = 현실 모드). */
const worldText = (room) => `${worldLabel(worldOf(room))}${worldOf(room) === 'chiikawa' ? ' (토벌·풀뽑기 검정·쿠지)' : ' (현실 세계 직업·아이템·로또)'}`;

const $ = (s, r = document) => r.querySelector(s);
const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const STATUS = { lobby: '대기 중', playing: '진행 중', finished: '종료' };
const MC_FREQ_LABEL = { many: '많이', normal: '보통', few: '적게', off: '끄기' };
const PHASE_LABEL = { awaitSpin: '룰렛 대기', resolveSpace: '칸 처리 중', awaitDecision: '선택 대기', endTurn: '턴 정리', gameOver: '게임 끝' };
/** Route eras (갈림길 + 합류 + ≥1 route tile). Loop maps: the 수능 is a turn-start step (no fixed stop tile any more). */
const ROUTE_ERAS = ['young', 'middle_age'];
const FIXED_STOPS = {};
/** ADDENDUM A2: the final era of lifetime / adult mode is a race to the goal of `finalLength` tiles (no turn limit). */
const FINAL_ERA = 'senior';
const FINAL_DEFAULTS = { min: 20, max: 80, default: 40 };
const finalCfg = () => {
  const f = meta?.board?.finalLength ?? meta?.finalLength ?? meta?.limits?.finalLength ?? {};
  const d = meta?.defaults?.finalLength;
  return {
    min: Number.isFinite(f.min) ? f.min : FINAL_DEFAULTS.min,
    max: Number.isFinite(f.max) ? f.max : FINAL_DEFAULTS.max,
    default: Number.isFinite(d) ? d : Number.isFinite(f.default) ? f.default : FINAL_DEFAULTS.default,
  };
};
/** The mode ends with the final race (lifetime / adult: … → 노년 골인 경쟁; kids ends after 고등학생's turns). */
const raceMode = (mode) => {
  const eras = meta?.eras?.modes?.[mode]?.eras ?? [];
  const last = eras.at(-1);
  const def = meta?.eras?.eras?.find((e) => e.id === last);
  return def?.final === true || def?.race === true || last === FINAL_ERA;
};

/** Server `/admin/api/meta` minTurns[mode][era] when present, else a mirror of server/game/config.js minEraTurns. */
function minTurnsFor(eraId, mode) {
  const fromServer = (meta?.minTurns ?? meta?.minEraTurns)?.[mode]?.[eraId];
  if (Number.isInteger(fromServer)) return fromServer;
  let min = meta?.eras?.limits?.minTurns ?? 1;
  if (ROUTE_ERAS.includes(eraId)) min = Math.max(min, 3);
  const last = meta?.eras?.modes?.[mode]?.eras?.at(-1);
  if (eraId === last && FIXED_STOPS[eraId]) min = Math.max(min, Math.max(...FIXED_STOPS[eraId]) + 2);
  return min;
}

let meta = null;
/** Speed of the room being made: normal | quick (⚡ 빠른 인생, meta.paces.quick). */
let pace = 'normal';
let selectedId = null;
let pollTimer = null;

async function req(method, path, body) {
  const res = await fetch(path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
    credentials: 'same-origin',
  });
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* empty */
  }
  if (res.status === 401 && !path.endsWith('/login')) {
    showLogin();
    throw new Error(data?.error || '로그인이 필요합니다.');
  }
  if (!res.ok) {
    const err = new Error(data?.error || `요청 실패 (${res.status})`);
    err.data = data;
    throw err;
  }
  return data;
}

let toastTimer;
function toast(msg, kind = 'info') {
  const el = $('#toast');
  el.textContent = msg;
  el.dataset.kind = kind;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
}

function showLogin() {
  clearInterval(pollTimer);
  $('#login-view').hidden = false;
  $('#admin-view').hidden = true;
  $('#logout-btn').hidden = true;
}

async function showAdmin() {
  $('#login-view').hidden = true;
  $('#admin-view').hidden = false;
  $('#logout-btn').hidden = false;
  if (!meta) {
    meta = await req('GET', '/admin/api/meta');
    try {
      const [pub] = await Promise.all([fetch('/api/meta').then((r) => r.json()), loadAssetIndex()]); // (the delivered pictures of the characters)
      setCharaMeta(pub); // roster / props for the character tokens
    } catch {
      /* fallback defs */
    }
    buildCreateForm();
  }
  await refresh();
  clearInterval(pollTimer);
  pollTimer = setInterval(() => refresh().catch(() => {}), 3000);
}

// ---------- create form ----------
function buildCreateForm() {
  const sel = $('#mode-select');
  sel.innerHTML = Object.entries(meta.eras.modes)
    .map(([id, m]) => `<option value="${esc(id)}">${esc(m.name)} (${m.eras.length}시대)</option>`)
    .join('');
  const { minTurns, maxTurns } = meta.eras.limits;
  $('#era-rows').innerHTML = meta.eras.eras
    .map(
      (e) => `
      <label class="era-row" data-era="${esc(e.id)}">
        <span>${esc(e.name)} <span class="def">기본 ${e.defaultTurns}턴</span> <span class="map" data-map></span></span>
        <input type="number" name="era_${esc(e.id)}" min="${minTurns}" max="${maxTurns}" step="1" value="${e.defaultTurns}">
      </label>`,
    )
    .join('');
  // ADDENDUM A2: 노년 = 골인 경쟁 (no turn limit) → its length in tiles instead of turns
  const fc = finalCfg();
  $('#era-rows').insertAdjacentHTML(
    'beforeend',
    `<label class="era-row final-row" data-final>
      <span>🏁 노년 길이(칸) <span class="def">기본 ${fc.default}칸</span> <span class="def">턴 제한 없는 골인 경쟁</span></span>
      <input type="number" name="finalLength" min="${fc.min}" max="${fc.max}" step="1" value="${fc.default}">
    </label>`,
  );
  const syncMode = () => {
    const included = new Set(meta.eras.modes[sel.value].eras);
    const race = raceMode(sel.value);
    const fr = document.querySelector('.era-row.final-row');
    if (fr) {
      fr.hidden = !race;
      fr.querySelector('input').disabled = !race;
    }
    if (race) included.delete(FINAL_ERA);
    for (const row of document.querySelectorAll('.era-row[data-era]')) {
      row.hidden = race && row.dataset.era === FINAL_ERA;
      const on = included.has(row.dataset.era);
      row.classList.toggle('off', !on);
      const input = row.querySelector('input');
      input.disabled = !on;
      input.min = String(on ? minTurnsFor(row.dataset.era, sel.value) : minTurns);
    }
    checkEraMins();
  };
  sel.addEventListener('change', syncMode);
  $('#era-rows').addEventListener('input', checkEraMins);
  $('#create-form [name=maxCharacters]')?.addEventListener('input', updateEstimate);
  syncMode();
  $('#era-reset').addEventListener('click', fillPace);
  buildPaceButtons();
  $('#create-form').addEventListener('submit', onCreate);
  // 턴 제한 시간 options from the server when it lists them (0 = 끄기)
  const tSel = $('#create-form [name=turnTimeoutSec]');
  if (Array.isArray(meta.turnTimeouts) && meta.turnTimeouts.length && tSel) {
    tSel.innerHTML = meta.turnTimeouts.map((v) => `<option value="${Number(v)}"${Number(v) === Number(meta.defaults?.turnTimeoutSec ?? 0) ? ' selected' : ''}>${Number(v) ? `${Number(v)}초` : '끄기'}</option>`).join('');
  }
}

/** 「🚶 보통 속도」 / 「⚡ 빠른 인생」: fills every turn count and the race length with that speed's defaults (each stays editable). */
function buildPaceButtons() {
  const host = $('#pace-btns');
  if (!host || !meta.paces?.quick) return;
  const btn = (id) => {
    const p = paceInfo(id, meta);
    return `<button type="button" class="btn small pace-btn" data-pace="${id}" aria-pressed="${id === pace}"><span aria-hidden="true">${esc(p.icon)}</span> ${esc(p.name)}</button>`;
  };
  host.innerHTML = btn('normal') + btn('quick');
  host.hidden = false;
  host.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-pace]');
    if (!b) return;
    pace = b.dataset.pace;
    for (const x of host.children) x.setAttribute('aria-pressed', String(x === b));
    fillPace();
  });
  fillPace();
}
function fillPace() {
  const plan = pacePlan(pace, meta, { finalLength: finalCfg().default });
  for (const e of meta.eras.eras) {
    $(`[name="era_${e.id}"]`).value = plan.turnsOf(e.id);
    const def = document.querySelector(`.era-row[data-era="${e.id}"] .def`);
    if (def) def.textContent = `기본 ${plan.turnsOf(e.id)}턴`;
  }
  const fl = $('#create-form [name=finalLength]');
  if (fl) {
    fl.value = plan.finalLength;
    const def = fl.closest('.era-row').querySelector('.def');
    if (def) def.textContent = `기본 ${plan.finalLength}칸`;
  }
  const note = $('#pace-note');
  if (note) note.textContent = pace === 'quick' ? `${paceInfo('quick', meta).icon} ${paceInfo('quick', meta).desc || '짧은 게임'}` : '';
  checkEraMins();
}

/** Hints for the per-era minimums (청년·중년 ≥ 3: 갈림길·합류 칸 / kids 고등 ≥ 2: 수능 칸 + 골인 칸). → problems */
function checkEraMins() {
  const mode = $('#mode-select').value;
  const included = new Set(meta.eras.modes[mode].eras);
  if (raceMode(mode)) included.delete(FINAL_ERA);
  const problems = [];
  if (raceMode(mode)) {
    const fc = finalCfg();
    const fl = $('#create-form [name=finalLength]');
    const v = fl?.value === '' ? fc.default : Number(fl?.value);
    const bad = !Number.isInteger(v) || v < fc.min || v > fc.max;
    fl?.closest('.era-row')?.classList.toggle('bad', bad);
    if (bad) problems.push(`노년 길이는 ${fc.min}~${fc.max}칸이어야 해요.`);
  }
  for (const e of meta.eras.eras) {
    const row = document.querySelector(`.era-row[data-era="${e.id}"]`);
    if (!row) continue;
    const min = minTurnsFor(e.id, mode);
    const input = row.querySelector('input');
    const v = input.value === '' ? e.defaultTurns : Number(input.value);
    const bad = included.has(e.id) && Number.isFinite(v) && v < min;
    row.classList.toggle('bad', bad);
    let tag = row.querySelector('.min');
    if (included.has(e.id) && min > (meta.eras.limits?.minTurns ?? 1)) {
      if (!tag) {
        tag = document.createElement('span');
        tag.className = 'min';
        row.querySelector('span').append(' ', tag);
      }
      tag.textContent = `최소 ${min}`;
    } else tag?.remove();
    if (bad) {
      problems.push(
        ROUTE_ERAS.includes(e.id) ? `${e.name}: 갈림길이 있어 ${min}턴 이상이어야 해요.` : `${e.name}: 이 모드에서는 ${min}턴 이상이어야 해요.`,
      );
    }
  }
  $('#era-hint').textContent = problems.join(' ');
  updateEstimate();
  return problems;
}

/**
 * Loop maps: every era lasts its number of TURNS (each character spins once per round); the map of an era is
 * lap = clamp(round(turns × lapPerTurn), lapMin, lapMax) tiles (`meta.board.loop`, fallback 5.4 / 18 / 100). The time: shared/pace.js.
 */
function updateEstimate() {
  const out = $('#era-est');
  if (!out) return;
  const mode = $('#mode-select').value;
  const eras = meta.eras.modes[mode]?.eras ?? [];
  const race = raceMode(mode);
  const cfg = loopConfig(meta);
  let turns = 0;
  for (const id of eras) {
    const e = meta.eras.eras.find((x) => x.id === id);
    const row = document.querySelector(`.era-row[data-era="${id}"]`);
    if (race && id === FINAL_ERA) continue;
    const raw = $(`[name="era_${id}"]`)?.value;
    const t = raw === '' || raw == null ? (e ? pacePlan(pace, meta).turnsOf(id) : 0) : Number(raw) || 0;
    turns += t;
    const map = row?.querySelector('[data-map]');
    if (map) map.textContent = `🗺️ ${lapSize(t, cfg)}칸 순환`;
  }
  const raw = $('#create-form [name=finalLength]')?.value;
  const est = lengthEstimate({ turns, raceTiles: race ? (raw === '' || raw == null ? pacePlan(pace, meta, { finalLength: finalCfg().default }).finalLength : Number(raw) || 0) : null });
  const max = Math.min(8, Math.max(2, Number($('#create-form [name=maxCharacters]')?.value) || 8));
  const people = [...new Set([Math.min(4, max), max])];
  out.classList.toggle('warn', est.long);
  out.innerHTML = est.all
    ? `<b>⏱️ ${people.map((n) => `${n}명이면 약 ${est.minutes(n)}분`).join(' · ')}</b> <span>한 명당 ${turns}턴${race ? ` + 노년 골인 경쟁 약 ${est.raceTurns}턴` : ''}</span>${
        est.long ? ` <span>⚠️ 꽤 긴 게임이에요${pace === 'quick' ? ' — 턴을 줄여 보세요.' : ' — 「⚡ 빠른 인생」이면 절반쯤 걸려요.'}</span>` : ''
      }`
    : '';
}

async function onCreate(ev) {
  ev.preventDefault();
  const f = ev.currentTarget;
  const errEl = f.querySelector('.form-error');
  errEl.textContent = '';
  const included = new Set(meta.eras.modes[f.mode.value].eras);
  const race = raceMode(f.mode.value);
  if (race) included.delete(FINAL_ERA); // the final race has no turn limit (its length is `finalLength`)
  const eraTurns = {};
  for (const e of meta.eras.eras) {
    if (!included.has(e.id)) continue;
    const raw = f[`era_${e.id}`].value;
    eraTurns[e.id] = raw === '' ? pacePlan(pace, meta).turnsOf(e.id) : Number(raw);
  }
  const problems = checkEraMins();
  if (problems.length) {
    errEl.innerHTML = problems.map(esc).join('<br>');
    return;
  }
  const body = {
    mode: f.mode.value,
    eraTurns,
    maxCharacters: Number(f.maxCharacters.value),
    startingMoney: Number(f.startingMoney.value),
    turnOrder: f.turnOrder.value,
    mcFrequency: f.mcFrequency.value,
  };
  // 세계 설정: always sent (🐹 치이카와 모드 = the default of new rooms; 🏙️ 현실 모드 = the realistic content)
  if (f.world?.value) body.world = f.world.value;
  if (race && f.finalLength) body.finalLength = f.finalLength.value === '' ? pacePlan(pace, meta, { finalLength: finalCfg().default }).finalLength : Number(f.finalLength.value);
  if (pace !== 'normal') body.pace = pace; // ⚡ 빠른 인생: money and growth are bigger too (server)
  const timeout = Number(f.turnTimeoutSec?.value ?? 0);
  if (timeout > 0) body.turnTimeoutSec = timeout;
  // Stage 6 「성장 소품」 (was 성장 의상; default on; only sent when turned off → older servers keep working)
  if (f.growthOutfits && !f.growthOutfits.checked) body.growthOutfits = false;
  // Stage 7 「명절 대잔치」 (default on; only sent when turned off)
  if (f.holidays && !f.holidays.checked) body.holidays = false;
  // 룰렛 실력 모드 (default random; only sent when skill → older servers keep working)
  if (f.rouletteMode?.value === 'skill') body.rouletteMode = 'skill';
  // Stage 9-C 「CPU 허용」 (default off; only sent when on)
  if (f.allowCpu?.checked) body.allowCpu = true;
  // CPU 난이도: always sent (easy = the weak CPUs + handicap, normal, hard = the old strong CPUs)
  if (f.cpuLevel?.value) body.cpuLevel = f.cpuLevel.value;
  try {
    const { room } = await req('POST', '/admin/api/rooms', body);
    toast(`방을 만들었습니다. 코드: ${room.code}`);
    selectedId = room.id;
    await refresh();
    revealDetail({ flash: true }); // the form's button is far below the card on a small screen
  } catch (err) {
    errEl.innerHTML = (err.data?.errors ?? [err.message]).map(esc).join('<br>');
  }
}

// ---------- list & detail ----------
async function refresh() {
  const { rooms } = await req('GET', '/admin/api/rooms');
  const modes = meta.eras.modes;
  $('#no-rooms').hidden = rooms.length > 0;
  $('#room-rows').innerHTML = rooms
    .map(
      (r) => `
      <tr data-id="${esc(r.id)}" class="${r.id === selectedId ? 'sel' : ''}">
        <td class="code">${esc(r.code)}</td>
        <td>${esc(modes[r.mode]?.name ?? r.mode)}${paceBadge(r, meta) ? ` <span class="pace-chip">${esc(paceBadge(r, meta))}</span>` : ''}</td>
        <td><span class="status ${esc(r.status)}">${STATUS[r.status] ?? esc(r.status)}</span>${r.broken ? ` <span class="status broken" title="${esc(r.broken)}">⚠️ 손상</span>` : ''}</td>
        <td>${r.connected}/${r.players + (r.spectators ?? 0)}${r.spectators ? ` <small class="muted">👀${r.spectators}</small>` : ''}</td>
        <td>${r.characters}/${r.maxCharacters}</td>
        <td>${new Date(r.createdAt).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</td>
        <td><button class="btn tiny" data-open="${esc(r.id)}">상세</button></td>
      </tr>`,
    )
    .join('');
  if (selectedId && !rooms.some((r) => r.id === selectedId)) selectedId = null;
  await renderDetail();
}

/** Bring the room card into view (its top is off screen: a phone, or the bottom of the long form); `flash` = a new room: it lights up. */
function revealDetail({ flash = false } = {}) {
  const box = $('#detail');
  if (box.hidden) return;
  const { top } = box.getBoundingClientRect();
  if (top < 60 || top > innerHeight * 0.6) box.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  if (!flash) return;
  box.classList.remove('fresh');
  void box.offsetWidth; // replay
  box.classList.add('fresh');
}

/** The personality picked for the next 「🤖 CPU 추가」 (kept across the 3 s re-renders). */
let cpuNewPick = 'random';

async function renderDetail() {
  const box = $('#detail');
  if (!selectedId) {
    box.hidden = true;
    return;
  }
  // a CPU personality picker in use: don't clobber it while polling
  if (box.contains(document.activeElement) && document.activeElement?.tagName === 'SELECT') return;
  let room;
  try {
    ({ room } = await req('GET', `/admin/api/rooms/${selectedId}`));
  } catch {
    box.hidden = true;
    return;
  }
  // Don't clobber an open <details> while polling.
  const openJson = box.querySelector('details')?.open ?? false;
  const eras = meta.eras;
  const included = eras.modes[room.config.mode].eras;
  const eraText = included
    .map((id) =>
      id === FINAL_ERA && raceMode(room.config.mode)
        ? `${eras.eras.find((e) => e.id === id)?.name ?? id} 골인 경쟁 ${room.config.finalLength ?? finalCfg().default}칸`
        : `${eras.eras.find((e) => e.id === id)?.name ?? id} ${room.config.eraTurns?.[id] ?? '-'}턴`,
    )
    .join(' · ');
  const byId = new Map(room.characters.map((c) => [c.id, c]));
  const players = room.players.filter((p) => p.role !== 'spectator');
  const spectators = room.players.filter((p) => p.role === 'spectator');
  box.hidden = false;
  box.innerHTML = `
    <h2>방 ${esc(room.code)} <span class="status ${esc(room.status)}">${STATUS[room.status]}</span>${room.broken ? ' <span class="status broken">⚠️ 손상</span>' : ''}</h2>
    ${room.broken ? `<p class="broken-note">⚠️ 저장 파일이 손상돼서 이 방은 진행할 수 없어요. 삭제해 주세요. <small class="muted">(${esc(room.broken)})</small></p>` : ''}
    <div class="detail-actions">
      <button class="btn primary small" data-act="start" ${room.status !== 'lobby' || room.characters.length < 2 ? 'disabled' : ''}>게임 시작</button>
      <button class="btn small" data-act="end" ${room.status === 'finished' ? 'disabled' : ''}>강제 종료</button>
      <button class="btn small danger" data-act="delete">삭제</button>
      <button class="btn small ghost" data-act="copy">입장 링크 복사</button>
    </div>
    ${hostTools(room, byId)}
    ${mvpTools(room, byId)}
    <dl class="kv">
      <dt>세계</dt><dd>${worldText(room)}</dd>
      <dt>모드</dt><dd>${esc(eras.modes[room.config.mode].name)}</dd>
      <dt>속도</dt><dd>${paceBadge(room, meta) ? `${esc(paceBadge(room, meta))}${meta.paces?.quick?.desc ? ` <small class="muted">${esc(meta.paces.quick.desc)}</small>` : ''}` : '보통'}</dd>
      <dt>시대 길이(턴)</dt><dd>${esc(eraText)}</dd>
      <dt>최대 캐릭터</dt><dd>${room.config.maxCharacters}</dd>
      <dt>초기 자금</dt><dd>${room.config.startingMoney.toLocaleString()}만원</dd>
      <dt>턴 순서</dt><dd>${room.config.turnOrder === 'family' ? '가문 순' : '캐릭터 번호 순'}</dd>
      <dt>MC 빈도</dt><dd>${MC_FREQ_LABEL[room.config.mcFrequency ?? 'normal'] ?? '보통'}</dd>
      <dt>턴 제한 시간</dt><dd>${room.config.turnTimeoutSec ? `${room.config.turnTimeoutSec}초` : '끄기'}</dd>
      <dt>성장 소품</dt><dd>${room.config.growthOutfits === false ? '끄기 (로비에서 고른 소품 그대로)' : '켜기 (시대·직업 소품)'}</dd>
      <dt>명절 대잔치</dt><dd>${room.config.holidays === false ? '끄기' : '켜기 (설날·추석 미니게임)'}</dd>
      <dt>룰렛</dt><dd>${room.config.rouletteMode === 'skill' ? '🎯 실력 모드 (흔들기·타이밍, 훈수 베팅 없음)' : '완전 랜덤'}</dd>
      <dt>CPU 허용</dt><dd>${room.config.allowCpu ? '켜기 (방장도 CPU 추가 가능)' : '끄기 (관리자만 추가)'}</dd>
      <dt>CPU 난이도</dt><dd>${
        room.status === 'lobby'
          ? `<select class="cpu-level-sel" data-cpu-level aria-label="CPU 난이도" title="CPU 난이도 (로비에서만 바꿀 수 있어요)">${cpuLevelOptions(cpuLevelOf(room), meta)}</select>`
          : esc(cpuLevelText(room, meta))
      }</dd>
      ${room.turn ? `<dt>턴 순서(실제)</dt><dd>${room.turn.order.map((id) => esc(byId.get(id)?.name ?? id)).join(' → ')}</dd>` : ''}
    </dl>
    <h3>참가자 (${players.length}/4)${spectators.length ? ` <small class="muted">· 👀 관전 ${spectators.length}</small>` : ''}</h3>
    <ul class="detail-players">
      ${spectators.map((p) => `<li><span class="dot ${p.connected ? 'on' : 'off'}"></span>👀 ${esc(p.name)} <small class="muted">관전</small></li>`).join('')}
      ${players.map((p) => `<li><span class="dot ${p.connected ? 'on' : 'off'}"></span>${esc(p.name)} ${p.ready ? '✅' : ''} <small class="muted">캐릭터 ${room.characters.filter((c) => c.ownerId === p.id).length}</small></li>`).join('') || '<li class="muted">없음</li>'}
    </ul>
    <h3>캐릭터 (${room.characters.length}/${room.config.maxCharacters})</h3>
    <div class="detail-chars">
      ${room.characters.map((c) => `<div class="detail-char">${charaToken(c, { size: 56 })}<div><b>${esc(c.name)}</b></div><small class="muted">${ownerHtml(c)}${cpuPersonalityHtml(c) ? ` ${cpuPersonalityHtml(c)}` : ''}</small></div>`).join('') || '<p class="muted">없음</p>'}
    </div>
    ${cpuTools(room)}
    <details ${openJson ? 'open' : ''}><summary>상태 JSON</summary><pre class="json">${esc(JSON.stringify(room, null, 2))}</pre></details>`;
}

/**
 * Stage 9-C: add / remove CPU characters in the lobby (a CPU-only room can be started for demos / TV mode); a new
 * CPU's personality (🎲 무작위 / 🐢 신중 / 🙂 보통 / 🔥 대담) and a picker per CPU chip to change it.
 */
function cpuTools(room) {
  if (room.status !== 'lobby') return '';
  const cpus = room.characters.filter((c) => c.ownerId === 'cpu');
  const full = room.characters.length >= room.config.maxCharacters;
  const handicap = cpuLevelOf(room) === 'easy' ? cpuHandicapText(meta) : ''; // the handicap exists only at 쉬움
  const chip = (c) =>
    `<span class="cpu-chip"><span class="cpu-chip-n">🤖 ${esc(c.name)}</span><select data-cpu-pers="${esc(c.id)}" aria-label="${esc(c.name)} 성향" title="${esc(c.name)}의 성향">${cpuPersonalityOptions(c.cpuPersonality, { random: false })}</select><button class="btn tiny ghost" data-cpu-remove="${esc(c.id)}" title="CPU 빼기" aria-label="${esc(c.name)} 빼기">✕</button></span>`;
  return `
    <div class="cpu-tools">
      ${cpus.length ? `<div class="cpu-list">${cpus.map(chip).join('')}</div>` : ''}
      <div class="cpu-add">
        <select data-cpu-new aria-label="새 CPU 성향" title="새 CPU의 성향">${cpuPersonalityOptions(cpuNewPick)}</select>
        <button class="btn tiny" data-act="addCpu" ${full ? 'disabled' : ''}>🤖 CPU 추가</button>
      </div>
      <small class="muted cpu-hint">🐢 신중 = 돈을 아끼고 모험을 피해요 · 🙂 보통 · 🔥 대담 = 도박·투자를 좋아해요</small>
      ${handicap ? `<small class="muted cpu-hint">${esc(handicap)}</small>` : ''}
    </div>`;
}

/** CPU personality pickers: the new-CPU pick is remembered; a CPU chip's picker changes that CPU at once. */
async function onDetailChange(ev) {
  if (ev.target.matches?.('[data-cpu-new]')) {
    cpuNewPick = ev.target.value;
    return;
  }
  // CPU 난이도 (lobby only)
  const lv = ev.target.closest?.('[data-cpu-level]');
  if (lv && selectedId) {
    lv.disabled = true;
    try {
      await req('PATCH', `/admin/api/rooms/${selectedId}/cpu-level`, { level: lv.value });
      toast('CPU 난이도를 바꿨어요.');
    } catch (err) {
      toast(err.message, 'error');
    }
    lv.blur();
    await refresh().catch(() => {});
    return;
  }
  const sel = ev.target.closest?.('[data-cpu-pers]');
  if (!sel || !selectedId) return;
  sel.disabled = true;
  try {
    await req('PATCH', `/admin/api/rooms/${selectedId}/cpu/${sel.dataset.cpuPers}`, { personality: sel.value });
    toast('CPU 성향을 바꿨어요.');
  } catch (err) {
    toast(err.message, 'error');
  }
  sel.blur();
  await refresh().catch(() => {});
}

/** Host tools for a running game: current turn / phase + timeout, spin for, skip turn. */
function hostTools(room, byId) {
  if (room.status !== 'playing' || !room.turn) return '';
  const t = room.turn;
  const cur = byId.get(t.order?.[t.currentIndex]);
  const p = t.pending;
  const now = Date.now();
  const left = (at) => (at ? ` · 남은 ${Math.max(0, Math.ceil((at - now) / 1000))}초` : '');
  const waiting = p ? p.forCharacterIds.filter((id) => !(p.answered ?? []).includes(id)).map((id) => byId.get(id)?.name ?? id) : [];
  const canSpin = t.phase === 'awaitSpin' && !p;
  return `
    <div class="host-box">
      <h3>🎛 진행 도구</h3>
      <p class="host-now">턴 ${t.turnNo} · ${t.round}라운드 · <b>${esc(cur?.name ?? '-')}</b>${cur ? ` <small class="muted">(${esc(cur.ownerName ?? '')})</small>` : ''}
        · <span class="phase">${esc(PHASE_LABEL[t.phase] ?? t.phase)}</span>${canSpin ? left(t.spinDeadlineAt) : ''}
        ${p ? `<br>⏳ ${esc(p.title ?? '선택')} — ${esc(waiting.join(', ') || '없음')} 선택 중${left(p.deadlineAt)}` : ''}</p>
      <div class="host-actions">
        <button class="btn small" data-host="timeout" ${p ? '' : 'disabled'} title="대기 중인 선택을 기본 선택으로 처리해요">⏱ 프롬프트 시간 초과 처리</button>
        <button class="btn small" data-host="forceSpin" ${canSpin ? '' : 'disabled'} title="현재 캐릭터 대신 룰렛을 돌려요">🎡 대신 룰렛 돌리기</button>
        <button class="btn small danger" data-host="skipTurn" ${canSpin ? '' : 'disabled'} title="현재 캐릭터의 이번 턴을 넘겨요">⏭ 이번 턴 건너뛰기</button>
      </div>
      <p class="muted small host-hint">자리를 비운 사람이 있을 때 쓰세요. 결과는 모든 화면에 바로 반영돼요.</p>
    </div>`;
}

/** Stage 9: the MVP vote of a finished game (live counts, 「투표 마감」 → mvpDecided at once). */
function mvpTools(room, byId) {
  const mvp = room.status === 'finished' ? room.result?.mvp : null;
  if (!mvp) return '';
  const counts = {};
  for (const id of Object.values(mvp.votes ?? {})) counts[id] = (counts[id] ?? 0) + 1;
  const list = Object.entries(counts)
    .sort((a, b) => b[1] - a[1])
    .map(([id, n]) => `${esc(byId.get(id)?.name ?? id)} ${n}표`)
    .join(' · ');
  const left = mvp.closesAt ? Math.max(0, Math.ceil((mvp.closesAt - Date.now()) / 1000)) : null;
  const winner = mvp.winner ? byId.get(mvp.winner)?.name ?? mvp.winner : null;
  return `
    <div class="host-box">
      <h3>👑 MVP 투표</h3>
      <p class="host-now">${winner ? `MVP: <b>${esc(winner)}</b>` : `진행 중${left != null ? ` · 남은 ${left}초` : ''}`} · ${list || '아직 표가 없어요'}</p>
      <div class="host-actions">
        <button class="btn small" data-host="closeVote" ${mvp.closed || mvp.winner ? 'disabled' : ''} title="지금까지의 표로 MVP를 정해요">🗳️ 투표 마감</button>
      </div>
    </div>`;
}

const HOST_DONE = { timeout: '선택을 기본값으로 처리했어요.', forceSpin: '대신 룰렛을 돌렸어요.', skipTurn: '이번 턴을 건너뛰었어요.', closeVote: 'MVP 투표를 마감했어요.' };

async function onDetailClick(ev) {
  const host = ev.target.closest('[data-host]')?.dataset.host;
  if (host && selectedId) {
    if (host === 'skipTurn' && !confirm('현재 캐릭터의 이번 턴을 건너뛸까요?')) return;
    try {
      await req('POST', `/admin/api/rooms/${selectedId}/actions`, { type: host });
      toast(HOST_DONE[host] ?? '처리했어요.');
    } catch (err) {
      toast(err.message || '처리하지 못했어요.', 'error');
    }
    await refresh().catch(() => {});
    return;
  }
  const cpuRemove = ev.target.closest('[data-cpu-remove]')?.dataset.cpuRemove;
  if (cpuRemove && selectedId) {
    try {
      await req('DELETE', `/admin/api/rooms/${selectedId}/cpu/${cpuRemove}`);
      toast('CPU를 뺐어요.');
      await refresh();
    } catch (err) {
      toast(err.message, 'error');
    }
    return;
  }
  const act = ev.target.closest('[data-act]')?.dataset.act;
  if (!act || !selectedId) return;
  try {
    if (act === 'start') {
      await req('POST', `/admin/api/rooms/${selectedId}/start`);
      toast('게임을 시작했습니다.');
    } else if (act === 'end') {
      if (!confirm('이 방의 게임을 종료할까요?')) return;
      await req('POST', `/admin/api/rooms/${selectedId}/end`);
      toast('게임을 종료했습니다.');
    } else if (act === 'delete') {
      if (!confirm('이 방을 삭제할까요? 되돌릴 수 없습니다.')) return;
      await req('DELETE', `/admin/api/rooms/${selectedId}`);
      selectedId = null;
      toast('방을 삭제했습니다.');
    } else if (act === 'addCpu') {
      const { room } = await req('POST', `/admin/api/rooms/${selectedId}/cpu`, { personality: cpuNewPick });
      toast(`🤖 ${room.characters.at(-1)?.name ?? 'CPU'} 참가!`);
    } else if (act === 'copy') {
      const code = $('#detail h2').textContent.match(/방 (\w+)/)?.[1];
      const url = `${location.origin}/?code=${code}`;
      await navigator.clipboard?.writeText(url).catch(() => {});
      toast(`복사됨: ${url}`);
      return;
    }
    await refresh();
  } catch (err) {
    toast(err.message, 'error');
  }
}

// ---------- boot ----------
$('#login-form').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const f = ev.currentTarget;
  const errEl = f.querySelector('.form-error');
  errEl.textContent = '';
  try {
    await req('POST', '/admin/api/login', { password: f.password.value });
    f.password.value = '';
    await showAdmin();
  } catch (err) {
    errEl.textContent = err.message;
  }
});
$('#logout-btn').addEventListener('click', async () => {
  await req('POST', '/admin/api/logout').catch(() => {});
  showLogin();
});
$('#refresh-btn').addEventListener('click', () => refresh().catch((e) => toast(e.message, 'error')));
$('#room-rows').addEventListener('click', (ev) => {
  const tr = ev.target.closest('tr[data-id]');
  if (!tr) return;
  selectedId = tr.dataset.id;
  for (const row of document.querySelectorAll('#room-rows tr')) row.classList.toggle('sel', row === tr);
  renderDetail().then(() => revealDetail());
});
$('#detail').addEventListener('click', onDetailClick);
$('#detail').addEventListener('change', onDetailChange);

(async () => {
  try {
    const { admin } = await req('GET', '/admin/api/me');
    if (admin) await showAdmin();
    else showLogin();
  } catch {
    showLogin();
  }
})();
