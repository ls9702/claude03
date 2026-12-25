// Game screen UI. Renders the masked room view from the server: HUD, character panel, log, side bets,
// decision modals, and the board — the Three.js 3D board (Stage 4, scene/board3d.js) when WebGL works
// and the user hasn't chosen 2D, else the 2D simple track (Stage 2). Engine events (SSE `events`) go to
// the 3D animator (which calls back into `feedback` at the right moment) or straight to 2D feedback.
// Stage 5: cut-in-worthy events (`cutin: true`) open the 2D cut-in (ui/cutin2d.js) after the board's own
// animation (3D: animator paused meanwhile), prompts use the cut-in dialogue box, sounds via audio.js.
import { preloadChara, portraitHtml, hydratePortraits } from './ui/chara.js';
import { createCutin, PROMPT_GUARD_MS } from './ui/cutin2d.js';
import { bigStake } from './ui/cutinShow.js';
import { createBanner } from './ui/banner.js';
import { moneyParts, plateHtml, statusCardHtml } from './ui/hudPlate.js';
import { MY_TURN_GRACE_MS, cashLine, coverInsets, eraSteps, fanLayout, haltLine, hudCommands, hudHoldLeft, hudKeys, hudLayout, hudStep, moveSelection, promptWaitMs, standings, turnReady } from './ui/hudModel.js';
import { CASH_DWELL_MS, QUICK_TURNS, boardTempo } from './shared/pacing.js';
import { createBoard2D } from './ui/hudBoard2d.js';
import { wheelSvg } from './ui/hudWheel.js';
import { playerColor, playerColorVars } from './shared/playerColors.js';
import { rouletteRegion } from './scene/math.js';
import { planCutins } from './ui/cutinMap.js';
import {
  CUTIN_MODES,
  CUTIN_MODE_LABEL,
  DEADLINE_RESERVE_MS,
  LEAD_SHOW_MS,
  MY_TURN_CATCHUP_MS,
  PROMPT_BOARD_WAIT_MS,
  betPicks,
  classifyGroup,
  eraBannerText,
  involvesMe,
  isBannerGroup,
  markRepeats,
  mergeGroups,
  myPendingChars,
  normalizeCutinMode,
  promptLead,
  routeOptionInfo,
  seenFromRoom,
} from './ui/cutinPolicy.js';
import { clockOffset } from './api.js';
import { worldMeta, worldOf } from './shared/world.js';
import { huntOutcome, isKujiDraw, kujiRows, weedGrade, weedOutcome, monsterArt } from './shared/worldPlay.js';
import { worldOptionsHtml } from './ui/worldArt.js';
import { auctionOutcome, contestOutcome, islandOutcome, seniorItemText } from './shared/seniorPlay.js';
import { seniorOptionsHtml } from './ui/seniorArt.js';
import { kingRibbonHtml, wishOptionsHtml } from './ui/wishArt.js';
import { isKingPrompt } from './ui/wishCutins.js';
import {
  CARD_KINDS,
  TRADE_STATUS,
  cardDefs,
  cardEffectText,
  cardInfo,
  cardKindLabel,
  cardPlayability,
  handOf,
  handStacks,
  rollConstraint,
  betBlockReason,
  statusCards,
  tradableCards,
  useCardBody,
  itemInfo,
  itemsOf,
  sabotageTargets,
  cardLostInfo,
  spinModBadges,
  tradeLists,
  tradeSideText,
  validateGift,
  validateTrade,
  holidayTitle,
  handFull,
  spinNote,
  withCardWord,
} from './shared/cards.js';
import { HOLIDAY_OPTION_ICON, cardHtml, itemIconHtml, shopOptionsHtml } from './ui/cardArt.js';
import { CHILD_GROW, familyIcons, familySummary, familyTagBadge, houseInfo, houseOf, marketInfo } from './shared/family.js';
import { houseArtHtml, houseOptionsHtml } from './ui/houseArt.js';
import { familyOptionsHtml } from './ui/familyArt.js';
import { awardPageHtml, statusFactsHtml } from './ui/statusFacts.js';
import { awardPlanView } from './shared/awardPlan.js';
import { paydaySlips } from './shared/paydaySlip.js';
import { moneyFloat, statFloat } from './shared/reasons.js';
import { contentFeedback } from './shared/contentNotes.js';
import { waitListHtml } from './ui/waitList.js';
import { createFloats, visibleRects } from './ui/hudSpace.js';
import { createMcCorner } from './ui/mc.js';
import { submapInfo, submapOf, submapSuccess, treasureCount, treasureInfo } from './shared/submaps.js';
import { submapOptionsHtml } from './ui/submapArt.js';
import { createResultScreen } from './ui/resultShow.js';
import { audio } from './audio.js';
import { loadAssetIndex, findAsset, assetUrl } from './assets.js';
import { won, esc, isCpu, secondsLeft, ownerHtml, josa, nameHtml, cpuPersonalityHtml } from './format.js';
import { aimText, isSkillRoom } from './ui/rouletteSkill.js';
import { keepFocus, watchDialog } from './ui/dialogFocus.js';
import { createSkillPanel } from './ui/skillPanel.js';
import { createDuelPanel } from './ui/duelPanel.js';
import { friendOptionsHtml, remodelOptionsHtml, syncVoters } from './ui/friendArt.js';
import { pickQuality, QUALITY_PRESETS, shouldFallback } from './scene/quality.js';
import {
  buffText,
  currentEraIndex,
  eraClock,
  eraClockText,
  haltNote,
  lastTurnHint,
  passOptionExtras,
} from './shared/loop.js';
import { tileKey } from './shared/tiles.js';
import {
  STAT_INFO,
  displayCharacters,
  educationLabel,
  jobBadge,
  jobInfo,
  meritNeed,
  militaryLabel,
  optionBadgeList,
  optionExtras,
  optionLabel,
  requirementList,
} from './shared/growth.js';

export { won };

const MODE_KEY = 'jinsei.boardMode'; // '2d' | '3d' (explicit choice); absent = auto
const QUALITY_KEY = 'jinsei.quality';
const CUTIN_KEY = 'jinsei.cutins'; // legacy 'off' (→ spectator mode off); `?cutins=off` = every cut-in off
const SPECTATOR_KEY = 'jinsei.spectatorCutins'; // 「관전 컷인」 full | compact | off (default compact)
const FAST_KEY = 'jinsei.fastForward'; // 「⏩ 빨리 감기」: other players' cut-ins → banners only ('1' = on)
const VIEW_KEY = 'jinsei.boardView'; // 3D camera: 'overview' (🗺️ 전체 보기) | 'follow' (default)
/** Stage 6 cut-in anchors (3D: shown after their board step). */
const STAGE6_CUTIN_TYPES = ['jobChanged', 'rankUp', 'hiddenJobUnlocked', 'injured', 'newsFlash', 'militaryStart', 'militaryEnd', 'educationChanged'];
/** Stage 7 cut-in anchors / lone banner events (3D: shown after their board step). */
const STAGE7_CUTIN_TYPES = ['cardUsed', 'cardBlocked', 'itemBought', 'holidayStarted', 'holidayResult', 'lottoDraw', 'cardGained', 'gift', 'tradeResolved'];
/** Stage 8 cut-in anchors (3D: shown after their board step). */
const STAGE8_CUTIN_TYPES = ['met', 'dated', 'proposed', 'married', 'schoolMeet', 'childBorn', 'childGrew', 'houseBought', 'houseValueChanged'];
/** Stage 9 cut-in anchors (3D: shown after their board step). */
const STAGE9_CUTIN_TYPES = ['submapResult', 'treasureFound'];
/** 세계 설정 (🐹 치이카와 모드) cut-in anchors: 토벌 / 풀뽑기 결과 (3D: shown after their board step). */
const WORLD_CUTIN_TYPES = ['huntResult', 'weedResult'];
/** 노년 역전 cut-in anchors / lone banners: 한방역전섬 · 노년 대회 · 경매 결과, 아이템 노년 활용 (3D: shown after their board step). */
const SENIOR_CUTIN_TYPES = ['islandResult', 'contestResult', 'auctionResult', 'seniorItem'];
/** 원작 비교 추가분: 아슬아슬 · 리모델링 · 보물 소원 · 보물섬 · 특별상 예고 · 친구 사건 · 한판 승부; the last ones never have a cut-in of their own. */
const CONTENT_CUTIN_TYPES = ['thrillResult', 'remodelResult', 'treasureWish', 'expeditionStep', 'awardsAnnounced', 'friendEvent', 'duelResult'];
const CUTIN_TYPES = ['landed', 'eraChanged', 'eraTransition', 'routeChosen', 'finished', 'promptResolved', ...STAGE6_CUTIN_TYPES, ...STAGE7_CUTIN_TYPES, ...STAGE8_CUTIN_TYPES, ...STAGE9_CUTIN_TYPES, ...WORLD_CUTIN_TYPES, ...SENIOR_CUTIN_TYPES, ...CONTENT_CUTIN_TYPES, 'passFirst'];
/** Board steps that change what plate / list / counters show (hudModel.hudStep); every step tells the HUD that the board is alive. */
const HUD_STEP_TYPES = ['turnStarted', 'spun', 'moved', 'moneyChanged', 'statChanged', 'cardGained', 'cardUsed', 'cardLost', 'finished', 'eraTransition'];
/** Animated event types that may carry MC lines shown in the board corner (Stage 5.6). */
const MC_CORNER_TYPES = ['turnStarted', 'landed', 'moneyChanged', 'betResolved', 'promptResolved', 'routeChosen', 'finished', 'eraChanged', 'eraTransition', 'gameOver', ...STAGE6_CUTIN_TYPES, 'salary', 'statChanged', ...STAGE7_CUTIN_TYPES, ...STAGE8_CUTIN_TYPES, 'allowance', 'houseSold', ...STAGE9_CUTIN_TYPES, 'submapEntered', ...WORLD_CUTIN_TYPES, ...SENIOR_CUTIN_TYPES, ...CONTENT_CUTIN_TYPES];
/** The status sheet's last tab: what is awarded at the end of this game. */
const AWARDS_TAB = '@awards';
/** Life strip (map view): one picture per era. */
const ERA_ICON = { baby: '🍼', elem: '🎒', middle: '⚽', high: '📚', young: '🏢', middle_age: '🏡', senior: '🍵' };
const FALLBACK_KEY = 'jinsei.board3dFallback'; // sessionStorage: auto-fallback happened this session
const PROMPT_RUSH_MS = 2500; // … and this long for a hurried board before my prompt opens over it
const SLIP_MS = 3600; // 월급날 strip of my character (others: ¾)
const FPS_MIN = 15;
const FPS_PROBE_MS = 3000;

function store(kind) {
  try {
    return kind === 'session' ? window.sessionStorage : window.localStorage;
  } catch {
    return null;
  }
}
function sGet(key, kind = 'local') {
  try {
    return store(kind)?.getItem(key) ?? null;
  } catch {
    return null;
  }
}
function sSet(key, value, kind = 'local') {
  try {
    if (value == null) store(kind)?.removeItem(key);
    else store(kind)?.setItem(key, value);
  } catch {
    /* storage unavailable */
  }
}

function modeParamCutin(params) {
  const v = params.get('cutins');
  return v === 'off' ? 'off' : v === 'on' ? 'on' : null;
}

/** Cheap WebGL capability probe (the real renderer may still fail → fallback). */
function webglAvailable() {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    return !!gl;
  } catch {
    return false;
  }
}

const FINISH_BOARD_MS = 1500; // 3D at game over: the board may animate this long before the result screen (A8)

/**
 * @param {HTMLElement} root  container inside #screen-game
 * @param {{ getMeta: () => object, act: (body) => Promise<void>, toast: (msg, kind?) => void,
 *           resync?: () => Promise<object|null> }} deps  `resync` = fetch + apply the latest room (stale actions)
 */
export function createGameUI(root, { getMeta: getMetaIn, act, toast, resync = null }) {
  // 세계 설정: every lookup (cards, items, jobs, treasures, news, monsters, tile labels, scenes, MC lines …) reads the
  // /api/meta of the shown room's world (🐹 치이카와 모드 / 🏙️ 현실 모드); the app's getMeta already resolves it — this keeps
  // injected / switched rooms right too (no room yet → the meta as given).
  const uiRef = { ui: null }; // set right after `ui` exists (getMeta may run before: no room yet)
  const getMeta = () => {
    const m = getMetaIn();
    const raw = uiRef.ui?.rawRoom;
    return raw ? worldMeta(m, worldOf(raw)) : m;
  };
  root.innerHTML = `
    <div class="g-stage">
      <div class="board3d" data-el="wrap3d" hidden><canvas class="board3d-canvas" data-el="canvas3d" aria-label="3D 말판"></canvas></div>
      <div class="track-scroll" data-el="scroll" hidden><div class="track-scene" data-el="scene" aria-hidden="true"></div><div class="track" data-el="track"></div></div>
    </div>
    <div class="hud" data-el="hud">
      <section class="hud-tl" aria-label="지금 차례">
        <button type="button" class="hud-plate" data-el="now" data-cmd="status" data-sfx="open" aria-label="지금 차례인 캐릭터 · 눌러서 스테이터스 보기"></button>
        <div class="hud-badges" data-el="badges"></div>
      </section>
      <section class="hud-tc">
        <div class="era-strip" data-el="tabs" role="tablist" aria-label="시대"></div>
        <div class="hud-steps" data-el="steps" hidden aria-live="polite"></div>
        <div class="news-flash" data-el="newsflash" hidden aria-live="polite"></div>
      </section>
      <section class="hud-tr" data-el="tr" aria-label="게임 진행">
        <div class="hud-clock"><div class="hc-turn" data-el="era"></div><div class="hc-pay" data-el="turninfo"></div></div>
        <button type="button" class="news-badge" data-el="news" hidden aria-expanded="false"></button>
        <div class="news-pop" data-el="newspop" hidden role="note"></div>
        <ul class="g-chars" data-el="chars" aria-label="캐릭터"></ul>
      </section>
      <section class="hud-bl" data-el="dock" aria-label="명령">
        <div class="hud-wait" data-el="wait" hidden><span class="hud-wf" data-el="waitface"></span><span class="hw-main"><b class="hw-t" data-el="waitname"></b><span class="hw-s" data-el="hint" aria-live="polite"></span></span><span class="hw-dial" data-el="dial" title="최근 룰렛">?</span></div>
        <div class="g-bet bet-panel" data-el="bet" hidden></div>
        <nav class="hud-cmds" data-el="cmds" aria-label="내 차례 명령" hidden>
          <button type="button" class="cmd cmd-spin" data-el="spin" data-cmd="spin" data-sfx="confirm" hidden disabled></button>
          <button type="button" class="cmd" data-el="cardbtn" data-cmd="cards" data-sfx="open"></button>
          <button type="button" class="cmd" data-el="statusbtn" data-cmd="status" data-sfx="open"></button>
          <button type="button" class="cmd" data-el="viewbtn" data-cmd="map" data-sfx="open" aria-pressed="false"></button>
          <button type="button" class="cmd" data-el="menubtn" data-cmd="menu" data-sfx="open"></button>
        </nav>
      </section>
    </div>
    <div class="hud-keys" data-el="keys" role="toolbar" aria-label="바로 가기"></div>
    <div class="trade-inbox" data-el="inbox" hidden aria-live="polite"></div>
    <div class="hud-tray" data-el="tray" hidden role="dialog" aria-label="손패"><div class="hand" data-el="hand"></div></div>
    <aside class="hud-log" data-el="logbox" hidden aria-label="기록"><header><b>📜 기록</b><button type="button" class="hud-x" data-close="log" data-sfx="close" aria-label="기록 닫기">✕</button></header><ul class="g-log" data-el="log"></ul></aside>
    <div class="g-modal status-wrap" data-el="status" hidden role="dialog" aria-modal="true" aria-label="스테이터스"><div class="g-sheet status-sheet"><div class="ss-tabs" data-el="sstabs" role="tablist" aria-label="캐릭터"></div><div class="ss-main"><div class="ss-card" data-el="sscard"></div><div class="gd-body" data-el="ssbody"></div></div><footer class="cs-actions"><span class="gd-acts" data-el="ssacts"></span><button type="button" class="btn ghost" data-close="status" data-sfx="close">닫기</button></footer></div></div>
    <div class="g-modal settings-wrap" data-el="settings" hidden role="dialog" aria-modal="true" aria-label="기타 설정"></div>
    <div class="g-modal" data-el="modal" hidden role="dialog" aria-modal="true"></div>
    <div class="g-modal card-sheet-wrap" data-el="cardsheet" hidden role="dialog" aria-modal="true" aria-label="카드"></div>
    <div class="g-modal trade-wrap" data-el="tradedlg" hidden role="dialog" aria-modal="true" aria-label="거래·선물"></div>
    <div class="roulette-pop" data-el="pop" hidden></div>`;

  root.dataset.wheel = 'hidden'; // hidden | idle (my turn) | active (spinning) — the pins slide away while the giant wheel is out
  const el = Object.fromEntries([...root.querySelectorAll('[data-el]')].map((n) => [n.dataset.el, n]));
  for (const d of [el.status, el.settings, el.modal, el.cardsheet, el.tradedlg]) watchDialog(d, d === el.modal ? { also: '.trade-inbox' } : {});
  // small gains beside the plate / a row of the list: always on a free place
  const floats = createFloats({ root, layout: () => ui.layout, signs: () => onClient(ui.b3?.signs?.()), plateId: () => ui.plate?.id, rowOf: (id) => (root.dataset.wheel !== 'hidden' && ui.layout.mode !== 'port' ? null : el.chars.querySelector(`[data-id="${CSS.escape(id)}"]`)) });
  document.body.append(el.inbox); // over cut-ins, which live on the body (the game itself is one layer below them)
  const reactBar = typeof document !== 'undefined' ? document.getElementById('reaction-bar') : null;
  const params = new URLSearchParams(location.search);
  const modeParam = params.get('board');
  // debug-only knob for testing the automatic 2D fallback (e.g. ?debug=1&fpsMin=1000)
  const fpsMin = params.has('debug') && Number(params.get('fpsMin')) > 0 ? Number(params.get('fpsMin')) : FPS_MIN;
  const ui = {
    room: null,
    pref: modeParam === '2d' || modeParam === '3d' ? modeParam : sGet(MODE_KEY), // explicit 2d/3d or null (auto)
    quality: pickQuality({
      param: params.get('quality'),
      stored: sGet(QUALITY_KEY),
      isMobile: window.matchMedia?.('(pointer: coarse)').matches,
      cores: navigator.hardwareConcurrency,
      memory: navigator.deviceMemory,
    }),
    b3: null, // 3D board instance
    b3Loading: null,
    b3Failed: false,
    lastVersion: null,
    lastStateAt: 0,
    modalTimer: null,
    viewEra: null, // era index being shown; null = follow the current character
    followKey: null,
    busy: false,
    modalKey: null,
    bet: { bettor: null, pick: 'odd', amount: null },
    globalOff: modeParamCutin(params) === 'off', // ?cutins=off: board only (toasts + decision modal)
    // 「관전 컷인」: other players' events → full / compact banners / off (my own events are always full)
    cutinMode: normalizeCutinMode(params.get('spectatorCutins') ?? sGet(SPECTATOR_KEY) ?? (sGet(CUTIN_KEY) === 'off' ? 'off' : null)),
    gameOver: false,
    promptSeen: { id: null, at: 0, bannered: null },
    cutinGroups: new WeakMap(), // engine event (animator step) → cut-in group
    due: new Set(), // … those of mine / of everyone that the board has not reached yet (showsDue)
    mcCornerEvents: new WeakSet(), // 3D: events whose MC lines go to the corner when the animator plays them
    promptTimer: null,
    assetsReady: false,
    preloaded: new Set(),
    gameOverLine: null,
    slips: new WeakMap(), // 월급날 strips of the batch: opening event → slip (shared/paydaySlip.js)
    slipped: new WeakSet(), // events the strip tells: no float of their own
    openChar: null, // Stage 6: character detail card open in the side list
    newsSeen: {}, // Stage 6: eraId → {title, text, tone} from newsFlash events (before meta.news knows it)
    newsOpen: false,
    // Stage 7
    handFor: null, // my character whose hand the dock shows (default: current if mine, else first)
    cardSheet: null, // {charId, uid, targetId}
    trade: null, // trade / gift dialog state
    inboxKey: '',
    deferred: [], // lotto / holiday results that arrived while my prompt was open
    // post-simulation fixes
    fastForward: sGet(FAST_KEY) === '1', // ⏩ 빨리 감기
    seen: null, // markRepeats state {eras, weddings} (initialised from the first room view)
    lastPending: null, // last prompt seen (its option labels name the default on a timeout toast)
    modalAt: 0, // 2D decision sheet: when its options appeared (input guard)
    // HUD
    layout: { mode: 'wide', zoom: 1 }, // hudLayout
    hudRoom: null, // the room as the board has played it so far: plate, counters, list, log (hudModel.hudStep)
    hudStepAt: null, // the board's last step while the HUD waits for it
    cashAt: -1e9, // the plate's money started counting
    askKey: null, // my roulette is asked for (turn) …
    freeAt: null, // … and its commands have appeared (ui.turnAt of that moment)
    hurry3: false, // the board hurries through other players' steps until it is idle (hurryBoard)
    plate: null, // {id, money} shown on the plate (its money counts up / down)
    cmdSel: 'spin', // selected command pill
    cmdIds: [],
    betOpen: null, // 훈수 베팅 panel unfolded (null = by layout)
    leaveAsk: false, // settings sheet: 「나가기」 asked
    coverKey: '',
    b2: null, // 2D board (ui/hudBoard2d.js)
  };
  uiRef.ui = ui;


  // ---------- Stage 5: cut-ins + sound ----------
  const cutin = createCutin(document.body, { getMeta, assets: { findAsset, assetUrl }, audio, now: () => Date.now() + clockOffset(), hold: () => skillPanel.isOpen || duelPanel.isOpen || aimedSpin(), onBoard: () => ui.b3?.showFork?.() ?? null });
  /** My aimed roulette is on its way / turning: event cut-ins wait for it too (8 s at most). */
  const aimedSpin = () => {
    const ms = Date.now() - (ui.aimedAt ?? 0);
    return ms < 8000 && (ms < 1200 || root.dataset.wheel === 'active');
  };
  const banner = createBanner(document.body, { colorOf: (id) => (ui.rawRoom?.characters?.some((c) => c.id === id) ? colorOf({ id }) : null) });
  // 룰렛 실력 모드: my spin opens the aim panel (shake / gauge) and sends {target, input}
  const skillPanel = createSkillPanel(document.body, {
    onToggle: () => {
      applyBoardCover();
      cutin.poke(); // event cut-ins wait while I aim
    },
    // the wheel shows what the needle points at; on an upright phone it stands on the sheet
    onPoint: (aim) => ui.b3?.setAim?.(aim && { ...aim, sheet: ui.layout.mode === 'port' ? Math.max(0, innerHeight - skillPanel.el.getBoundingClientRect().top + 6) : 0 }),
    getMeta,
    now: () => Date.now() + clockOffset(),
    onAim: async (target, input) => {
      const cur = currentChar();
      if (!cur?.isMe || cur.id !== skillPanel.charId) return true; // the turn moved on → just close
      audio.play('pop');
      ui.aimedAt = Date.now();
      for (const ms of [1250, 8050]) setTimeout(() => cutin.poke(), ms);
      return run({ type: 'spin', characterId: cur.id, target, input });
    },
  });
  // ⚔️ 한판 승부: the versus screen of the two owners, the cheer card of the others (instead of a decision window)
  const duelPanel = createDuelPanel(document.body, { getMeta, audio, now: () => Date.now() + clockOffset(), colorOf: (id) => (byId(id) ? colorOf({ id }) : null), send: (body) => run(body), onToggle: () => cutin.poke() });
  const skillOn = () => isSkillRoom(ui.room);
  /** Spin button / floating button / 3D roulette tap: the aim panel in skill mode, else a plain spin. */
  function spinNow() {
    const cur = currentChar();
    if (!cur?.isMe || ui.room?.turn?.phase !== 'awaitSpin' || ui.room.turn.pending) return;
    // 딱 그 칸 / 월급날 직행 fix the move → nothing to aim at
    const lim = rollConstraint(cur.spinMods);
    if (!skillOn() || lim?.exact != null || lim?.rush) {
      run({ type: 'spin', characterId: cur.id });
      return;
    }
    skillPanel.open({ charId: cur.id, name: cur.name, deadlineAt: ui.room.turn.spinDeadlineAt ?? null, limit: lim });
  }
  if (params.has('debug')) window.__skill = skillPanel;
  audio.install();
  audio.setSfxMap(getMeta()?.presentation?.sfx);
  loadAssetIndex().then(() => {
    ui.assetsReady = true;
    if (ui.room?.status === 'playing') render(ui.room);
  });
  cutin.onIdle(() => ui.room?.status === 'playing' && render(ui.room));
  // Stage 5.6 MCs: lines outside cut-ins go to a small booth in the board corner (after cut-ins close)
  const mcCorner = createMcCorner(document.body, {
    whenFree: async () => {
      await cutin.whenIdle();
      while (ui.layout.mode === 'port' && banner.busy() && !ui.gameOver) await new Promise((r) => setTimeout(r, 250)); // the strip has the same row
    },
    onLine: (l) => audio.play('bark', { mc: l.speaker, force: true }),
  });
  /** Room setting 「MC 등장 빈도」 (off hides the MCs everywhere). */
  const mcOn = () => (ui.room?.config?.mcFrequency ?? 'normal') !== 'off';
  if (params.has('debug')) window.__mcCorner = mcCorner;
  if (params.has('debug')) window.__cutin = cutin;
  if (params.has('debug')) window.__banner = banner;
  audio.onChange(() => applySoundUi());
  /** Cut-ins at all (`?cutins=off` = board only). Other players' events also follow `ui.cutinMode`. */
  const cutinsOn = () => !ui.globalOff;
  const myIds = () => new Set(chars().filter((c) => c.isMe).map((c) => c.id));
  const isSpectator = () => ui.room?.me?.role === 'spectator';
  /** A prompt waits for one of my characters → it pre-empts every event cut-in. */
  const promptForMe = () => ui.room?.status === 'playing' && myPendingChars(ui.room?.turn?.pending, chars()).length > 0;
  const hasCutinArt = () => !!(findAsset({ kind: 'frame' }) || findAsset({ kind: 'bg' }));
  /** Prompts use the cut-in dialogue box in 3D, or in 2D once generated art exists; else the modal. */
  const promptCutins = () => cutinsOn() && (!!ui.b3 || hasCutinArt());
  const orderedChars = () => (ui.room?.turn?.order ?? []).map((id) => byId(id)).filter(Boolean);
  /**
   * Cut-in characters. Stage 6: a job-change cut-in shows the character in the costume of the event's job (the
   * state may already be further on); everyone else wears their current effective look.
   */
  const cutinOpts = (g = null) => {
    const a = g?.anchor;
    if (a?.type === 'jobChanged' && a.charId && a.jobId && ui.rawRoom) {
      const overrides = { [a.charId]: { job: { id: a.jobId, rank: a.rank ?? 1 } } };
      const list = displayCharacters(ui.rawRoom, { props: getMeta()?.props, jobs: getMeta()?.jobs, meta: getMeta(), overrides });
      const m = new Map(list.map((c) => [c.id, c]));
      return { characters: (ui.room?.turn?.order ?? []).map((id) => m.get(id)).filter(Boolean), room: ui.room };
    }
    return { characters: orderedChars(), room: ui.room };
  };
  /** Growth props (CH-1; was Stage 6 outfits): the room as drawn (`avatar` = roster character + era / job props, `chosenAvatar` = own look). */
  function displayRoom(room) {
    if (!Array.isArray(room?.characters)) return room;
    const meta = getMeta();
    const raw = rawOf.get(room) ?? room;
    const characters = displayCharacters(raw, { props: meta?.props, jobs: meta?.jobs, meta });
    if (characters.every((c, i) => c === raw.characters[i])) return raw;
    const out = { ...raw, characters };
    rawOf.set(out, raw);
    return out;
  }
  const rawOf = new WeakMap(); // display room → server room

  function applySoundUi() {
    if (!el.settings.hidden) renderSettings();
  }

  /** Warm raster character art in the background (SVG rigs need nothing; accepted `ch-<id>-…` art loads early). */
  function preloadLayers() {
    if (!ui.assetsReady || !cutinsOn()) return;
    const pk = (c) => `${c.id}|${c.avatar?.character ?? ''}`;
    const todo = chars().filter((c) => !ui.preloaded.has(pk(c)));
    if (!todo.length) return;
    for (const c of todo) ui.preloaded.add(pk(c));
    let i = 0;
    const next = () => {
      const c = todo[i++];
      if (!c) return;
      preloadChara(c).finally(() => setTimeout(next, 60));
    };
    setTimeout(next, 200);
  }

  /**
   * Present one cut-in group by policy (cutinPolicy.classifyGroup): full cut-in (my events, big events, 「전체」),
   * compact banner (other players' minor events, anything while my prompt waits) or nothing.
   * @returns {Promise} resolves when a full cut-in closes (right away for banners / skips)
   */
  /** My character's roulette is waiting (other players' cut-ins shrink to banners meanwhile, A3). */
  const myTurnWaiting = () => {
    const r = ui.room;
    const cur = currentChar();
    return r?.status === 'playing' && !!cur?.isMe && !cur.finished && r.turn.phase === 'awaitSpin' && !r.turn.pending;
  };
  const policyCtx = ({ quick = false } = {}) => ({
    mine: myIds(),
    mode: ui.cutinMode,
    promptForMe: promptForMe(),
    lead: ui.room?.turn?.pending && !promptOpen() ? leadOf(ui.room.turn.pending) : 'none',
    gameOver: ui.gameOver,
    queued: cutin.size(),
    globalOff: !cutinsOn(),
    fastForward: ui.fastForward || quick,
    myTurn: myTurnWaiting(),
  });
  /** My decision is on screen already (cut-in or sheet). */
  const promptOpen = () => ((duelPanel.promptId ?? cutin.promptId ?? null) !== null && [duelPanel.promptId, cutin.promptId].includes(ui.room?.turn?.pending?.promptId)) || !el.modal.hidden;
  const leadOf = (p) => promptLead(p.deadlineAt ? Number(p.deadlineAt) - serverNow() : null);
  /** Shows of mine / of everyone that the board has not reached yet: my roulette and my decision come after them. */
  const showsDue = () => ui.due.size > 0 && (!ui.b3 || boardBusy());
  /** Banner of one group; later entrants of an era merge into one strip (「민수·지영 청년 시대 진입」). */
  function bannerSpec(g) {
    const base = cutin.specFromGroup(g, cutinOpts(g));
    if (g.anchor?.type === 'eraTransition') {
      const names = (g.entrants ?? []).map((id) => byId(id)?.name).filter(Boolean);
      return { ...base, tag: `🗺️ ${g.eraName || ''} 시대 개막`.trim(), text: [`모두 함께 ${g.eraName || '새'} 시대로!${names.length ? ` (${names.length}명)` : ''}`], chips: base.chips.slice(0, 2) };
    }
    if (!(g.eraId && g.anchor?.type === 'eraChanged')) return base;
    const mk = (names) => ({
      ...base,
      tag: `🌱 ${g.eraName || ''} 시대`.trim(),
      text: [eraBannerText(names, g.eraName)],
      chips: [],
      names,
      mergeKey: `era:${g.eraId}`,
      merge: (prev) => mk([...(prev?.names ?? []), ...names]),
    });
    return mk([byId(g.charId)?.name].filter(Boolean));
  }

  function presentGroup(g, { quick = false } = {}) {
    const kind = classifyGroup(g, policyCtx({ quick }));
    if (kind === 'full') return showGroup(g);
    if (kind === 'defer') {
      // Stage 7: a lotto draw / holiday result waits until my prompt is answered (flushDeferred on render)
      if (!ui.deferred.includes(g)) ui.deferred.push(g);
      return Promise.resolve(false);
    }
    if (kind === 'banner') {
      try {
        banner.show(bannerSpec(g));
      } catch (err) {
        console.warn('[banner]', err);
      }
      if (g.mc?.length) mcFeedback({ mc: g.mc });
    }
    return Promise.resolve(false);
  }

  /** Deferred groups (Stage 7) once no prompt of mine is open any more. */
  function flushDeferred() {
    if (!ui.deferred.length || promptForMe() || ui.gameOver) return;
    const list = ui.deferred.splice(0);
    for (const g of list) presentGroup(g);
  }

  /** A cut-in group, preceded by the MC studio cut-in when it opens an era (Stage 5.6). */
  function showGroup(g) {
    // Stage 7 lotto: one studio cut-in (MCs + ball draw) built by cutin2d from the group
    // my events / shared shows I take part in are "own": neither my turn (A3 catch-up) nor my next decision pre-empts them
    const own = involvesMe(g, myIds()) || undefined;
    if (['lottoDraw', 'houseValueChanged', 'awardsAnnounced'].includes(g.anchor?.type)) return cutin.show(mcOn() ? g : { ...g, mc: null, studio: null }, { ...cutinOpts(g), own });
    const jobs = [];
    if (g.news) noteNews(g.news);
    if (g.studio && mcOn()) jobs.push(cutin.show(studioSpecFor(g.studio, g.anchor, g.news, g), { own }));
    else if (g.news && g.anchor?.type !== 'newsFlash') jobs.push(cutin.show({ anchor: { type: 'newsFlash', ...g.news, cutin: true }, charId: null, texts: [], money: [], delta: 0, involved: [], mc: null, studio: null, mcEvents: [], news: g.news }, cutinOpts()));
    // a news flash that opened its own studio cut-in is not repeated as a news cut-in; the era transition's studio IS
    // its cut-in (the board has toured the new map already)
    if (!((g.anchor?.type === 'newsFlash' || g.anchor?.type === 'eraTransition') && g.studio && mcOn())) jobs.push(cutin.show(mcOn() ? g : { ...g, mc: null }, { ...cutinOpts(g), own }));
    return Promise.all(jobs);
  }

  function studioSpecFor(lines, anchor, news = null, g = null) {
    const transition = anchor?.type === 'eraTransition';
    const toName = transition ? g?.eraName || anchor.toEraName || ui.room?.board?.eras?.find((e) => e.id === anchor.toEraId)?.name || '' : '';
    const era = anchor?.type === 'eraChanged' ? anchor.eraName ?? '' : toName;
    return cutin.studioSpec(lines, {
      key: `${anchor?.type ?? 'mc'}:${anchor?.era ?? anchor?.toEraId ?? ''}:${anchor?.charId ?? ''}`,
      tone: anchor?.type === 'gameStarted' || anchor?.type === 'holidayStarted' || anchor?.type === 'holidayResult' ? 'holiday' : 'good',
      title:
        anchor?.type === 'gameStarted'
          ? '🎙️ 인생 방송국 · 생방송 시작'
          : anchor?.type === 'holidayStarted' || anchor?.type === 'holidayResult'
            ? `🎙️ ${holidayTitle(anchor.kind)}`
            : era
              ? `🎙️ ${era} 시대 개막`
              : '🎙️ 인생 방송국',
      era: era ? `${era} 시대` : '',
      characters: orderedChars(),
      currentId: anchor?.charId ?? null,
      news,
    });
  }

  /** MC lines on the board (corner booth). */
  function mcFeedback(e) {
    if (!mcOn() || !e?.mc?.length) return;
    mcCorner.say(e.mc);
  }

  // ---------- helpers ----------
  const chars = () => ui.room?.characters ?? [];
  const byId = (id) => chars().find((c) => c.id === id);
  const currentChar = () => byId(ui.room?.turn?.order?.[ui.room.turn.currentIndex]);
  const routes = () => getMeta()?.board?.routes ?? {};
  const betCfg = () => getMeta()?.balance?.bets ?? { minAmount: 5, maxAmount: 20 }; // ranges / payouts[pick] from /api/meta

  async function run(body) {
    if (ui.busy) return false;
    if (ui.room?.status !== 'playing') return false;
    ui.busy = true;
    root.classList.add('busy');
    const v0 = ui.room?.version;
    try {
      await act(body);
      return true;
    } catch (err) {
      // 409 on a spin/bet/choice the game already moved past (turn changed, prompt resolved, game over):
      // quietly catch up with the latest state instead of a confusing toast
      if (err.status === 409 && resync) {
        const fresh = await resync().catch(() => null);
        if (!fresh || fresh.version !== v0 || fresh.status !== 'playing') return false;
      }
      toast(err.message, 'error');
      return false;
    } finally {
      ui.busy = false;
      root.classList.remove('busy');
    }
  }

  // ---------- HUD arrangement ----------
  /** One colour per character (order of joining): plate, pin, car, list row, box side bars. */
  const colorOf = (c) => playerColor(ui.rawRoom ?? ui.room, c?.id);
  const colorVars = (c) => playerColorVars(colorOf(c));
  const reducedMotion = () => !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  /** wide (desktop / TV) · port (upright phone) · land (phone on its side) + the HUD zoom → `data-layout`, `--hz`. */
  function applyHudLayout() {
    const L = hudLayout(innerWidth, innerHeight, { tv: ui.quality === 'tv' });
    const changed = L.mode !== ui.layout.mode;
    ui.layout = L;
    root.dataset.layout = L.mode;
    document.body.dataset.hud = L.mode;
    document.documentElement.style.setProperty('--hz', String(L.zoom));
    placeKeys();
    ui.b2?.resize();
    fitHand();
    placeInbox();
    applyBoardCover();
    if (changed && ui.room?.status === 'playing') render(ui.room);
  }
  window.addEventListener('resize', () => applyHudLayout(), { passive: true });
  if (typeof ResizeObserver === 'function') for (const n of [el.inbox, el.badges]) new ResizeObserver(() => el.inbox.hidden || placeInbox()).observe(n);

  // ---------- plate, counters, news ----------
  /** Whose turn a room (view) is in. */
  const actingChar = (room) => {
    const id = room?.turn?.order?.[room.turn.currentIndex];
    return room?.characters?.find((c) => c.id === id);
  };
  /** Turns between the game and what the board has shown (0–1 = live). */
  const turnsBehind = () => Math.max(0, (Number(ui.room?.turn?.turnNo) || 0) - (Number((ui.hudRoom ?? ui.room)?.turn?.turnNo) || 0));
  /** How fast the board plays its next step (pacing.boardTempo): my own turns in full, others' shortened when it falls behind. */
  function boardSpeed(step) {
    const who = actingChar(ui.hudRoom ?? ui.room);
    const mine = !!who?.isMe || !!byId(step?.event?.charId)?.isMe;
    if (ui.hurry3 && !mine) return Infinity;
    return boardTempo({ mine, cpu: !!who && isCpu(who), behind: turnsBehind(), fast: ui.fastForward });
  }
  /** Get on with it: other players' steps play at once until the board is idle (a deadline / my open decision is waiting). */
  function hurryBoard() {
    if (boardBusy()) ui.hurry3 = true;
  }
  /** The board has played one event → the HUD shows its result (hudModel.hudStep), not the final state of the batch. */
  function boardStep(e) {
    ui.hudStepAt = performance.now();
    if (!ui.hudRoom || ui.gameOver) return;
    const next = hudStep(ui.hudRoom, e);
    if (next !== ui.hudRoom) paintHud(next);
  }
  /** The board has shown a whole batch: the HUD takes over the room that came with it. */
  function boardDone(room) {
    ui.hudStepAt = performance.now();
    if (ui.hudRoom && !ui.gameOver && room?.id === ui.roomId && room.turn.turnNo >= ui.hudRoom.turn.turnNo) paintHud(room);
  }
  function paintHud(view) {
    ui.hudRoom = view;
    renderTop(view);
    renderTabs(view, Math.min(ui.viewEra ?? currentEraIndex(view), view.board.eras.length - 1));
    renderChars(view);
    renderLog(view);
  }
  /** The plate's count-up is watched before the next player's name takes its place. */
  const cashLeft = () => CASH_DWELL_MS - (performance.now() - ui.cashAt);

  function renderTop(room) {
    const cur = actingChar(room);
    const meta = getMeta();
    // loop maps: everyone is in the same era; 「청년 7/15턴」 (the final race: 「노년 5/12턴」 with the 노년 마감 clock)
    const clock = eraClock(room);
    const era = room.board.eras[clock.index];
    const hint = lastTurnHint(clock);
    setHtml(
      el.era,
      `<span class="hc-era">${esc(era?.name ?? '')}</span> ${
        clock.round != null ? `<b>${Math.min(clock.round, clock.turns)}</b><small>/${clock.turns}턴</small>` : clock.race ? '<small>골인 경쟁</small>' : `<b>${room.turn.round}</b><small>라운드</small>`
      }`,
    );
    el.era.classList.toggle('last', !!hint);
    el.era.title = clock.round != null ? `${eraClockText(clock)} · 전체 ${room.turn.round}라운드` : '';
    const halt = cur ? haltLine(room, cur) : null;
    setHtml(
      el.turninfo,
      `${halt ? `<span class="hc-halt k-${esc(halt.type)}">${esc(halt.label)} <b>${halt.steps}</b>칸</span>` : ''}${
        hint ? `<span class="era-last" title="${esc(hint)}">${esc(clock.race ? '⏰ 노년 마감 턴!' : clock.final ? '🏁 마지막 턴!' : '⏳ 마지막 턴!')}</span>` : ''
      }`,
    );
    // the era's last round: 「마지막 턴!」 jingle once, the tune runs faster until the era changes
    if (!!hint !== !!ui.hurry) {
      ui.hurry = !!hint;
      audio.setHurry(ui.hurry);
      if (hint) audio.play('lastturn');
    }
    renderNews(room, era?.id);
    if (!cur) {
      setHtml(el.now, '');
      setHtml(el.badges, '');
      return;
    }
    const was = ui.plate;
    const changed = setHtml(el.now, plateHtml(cur, { room, meta, color: colorOf(cur), compact: ui.layout.mode !== 'wide', artFor }), true);
    if (changed && was?.id === cur.id && was.money !== cur.money) {
      ui.cashAt = performance.now();
      if (cur.money > 0 && was.money > 0) countUp(el.now.querySelector('.plate-cash'), was.money, cur.money);
    }
    if (was?.id !== cur.id) {
      for (const f of el.now.parentNode.querySelectorAll(':scope > .gc-float')) f.remove(); // they were somebody else's
      replay(el.now, 'swap');
    }
    ui.plate = { id: cur.id, money: cur.money };
    el.now.classList.toggle('mine', !!cur.isMe);
    setHtml(el.badges, badgesHtml(cur));
  }

  /** Restart a one-shot CSS animation class. */
  function replay(node, cls) {
    node.classList.remove(cls);
    void node.offsetWidth;
    node.classList.add(cls);
  }

  /** Money on the plate counts to its new value (nothing to animate with reduced motion). */
  function countUp(node, from, to, ms = 700) {
    const b = node?.querySelector('.gx-money b');
    if (!b || reducedMotion()) return;
    const t0 = performance.now();
    node.classList.add(to > from ? 'up' : 'down');
    const step = () => {
      if (!b.isConnected) return;
      const k = Math.min(1, (performance.now() - t0) / ms);
      b.textContent = moneyParts(Math.round(from + (to - from) * (1 - (1 - k) ** 3))).num;
      if (k < 1) requestAnimationFrame(step);
      else node.classList.remove('up', 'down');
    };
    step();
  }

  /** Chips under the plate: whose character, what changes its next roulette / payday, what it carries. */
  function badgesHtml(c) {
    const meta = getMeta();
    const out = c.isMe ? [] : [`<span class="hb">${ownerHtml(c)}${cpuPersonalityHtml(c, { short: true })}</span>`]; // (my turn: the command pills say so)
    for (const b of spinModBadges(c.spinMods)) out.push(`<span class="hb mod ${b.kind}" title="${esc(b.title)}">${esc(b.text)}</span>`);
    if (c.chanceBuff) out.push(`<span class="hb buff" title="${esc(`${c.chanceBuff.desc ?? ''} (다음 찬스 광장까지)`)}">${esc(buffText(c.chanceBuff))}</span>`);
    if (c.job?.injured) out.push(`<span class="hb bad">🤕 부상 ${c.job.injured}턴</span>`);
    if (c.military?.status === 'serving') out.push(`<span class="hb">🪖 ${esc(militaryLabel(c.military) ?? '')}</span>`);
    const fam = familyIcons(c, meta);
    if (fam) out.push(`<span class="hb fam" title="${esc(familySummary(c, meta) || '')}">${esc(fam)}</span>`);
    const house = houseOf(c, meta);
    if (house) out.push(`<span class="hb" title="${esc(house.name)}">${esc(house.icon)} ${esc(won(house.value ?? 0))}</span>`);
    if (treasureCount(c)) out.push(`<span class="hb">💎 ${treasureCount(c)}</span>`);
    const items = itemsOf(c, meta);
    if (items.length) out.push(`<span class="hb items" title="${esc(items.map((i) => i.info.name).join(', '))}">${items.slice(0, 5).map((i) => itemIconHtml(i.id, { art: artFor('item', i.id), meta })).join('')}</span>`);
    return out.join('');
  }

  // ---------- Stage 6: era news badge ----------
  /** News of an era: `room.news[eraId]` → `/api/meta.news`, else what a newsFlash event told us. */
  function newsFor(room, eraId) {
    if (!eraId) return null;
    const id = room?.news?.[eraId];
    const list = getMeta()?.news?.news ?? (Array.isArray(getMeta()?.news) ? getMeta().news : []);
    const def = id ? list.find((n) => n?.id === id) : null;
    if (def) return { title: def.title, text: def.text, tone: def.tone };
    const seen = ui.newsSeen[eraId];
    if (seen && (!id || seen.newsId === id || !seen.newsId)) return seen;
    return id ? { title: '이번 시대 뉴스', text: '', tone: 'neutral' } : null;
  }
  function noteNews(n) {
    if (n?.eraId && n.title) ui.newsSeen[n.eraId] = { newsId: n.newsId ?? null, title: n.title, text: n.text ?? '', tone: n.tone ?? 'neutral' };
  }
  function renderNews(room, eraId) {
    const n = newsFor(room, eraId);
    el.news.hidden = !n;
    if (!n) {
      el.newspop.hidden = true;
      ui.newsOpen = false;
      return;
    }
    const key = `${eraId}|${n.title}`;
    if (el.news.dataset.key !== key) {
      el.news.dataset.key = key;
      el.news.innerHTML = `<span class="nb-ic" aria-hidden="true">📰</span><span class="nb-t">${esc(n.title)}</span>`;
      el.news.title = `이번 시대 뉴스: ${n.title}`;
      el.news.dataset.tone = n.tone ?? 'neutral';
      el.newspop.innerHTML = `<b>📰 ${esc(n.title)}</b>${n.text ? `<p>${esc(n.text)}</p>` : ''}<small>이 시대 동안 모두에게 적용돼요.</small>`;
    }
    el.newspop.hidden = !ui.newsOpen;
    el.news.setAttribute('aria-expanded', String(ui.newsOpen));
  }
  /** News strip (2D) / 3D banner when an era's news breaks. */
  function flashNews(n) {
    if (!n?.title) return;
    if (ui.b3?.showBanner) return; // the 3D board shows it in its own era banner
    el.newsflash.innerHTML = `<span class="nf-tag">속보</span><span class="nf-t">${esc(n.title)}</span>`;
    el.newsflash.hidden = false;
    replay(el.newsflash, 'show');
    clearTimeout(ui.newsFlashTimer);
    ui.newsFlashTimer = setTimeout(() => (el.newsflash.hidden = true), 3200);
  }

  // ---------- 「앞으로 n칸」 + the wheel's place ----------
  /** hooks.onSteps: tiles left of the running move (null = the piece has arrived). */
  function showSteps(remaining) {
    const n = Number(remaining);
    if (remaining == null || !Number.isFinite(n) || n <= 0) {
      clearTimeout(ui.stepsTimer);
      ui.stepsTimer = setTimeout(() => (el.steps.hidden = true), n === 0 ? 260 : 0);
      if (n === 0) setHtml(el.steps, '<span>도착!</span>');
      return;
    }
    clearTimeout(ui.stepsTimer);
    const fresh = el.steps.hidden;
    el.steps.hidden = false;
    setHtml(el.steps, `<span>앞으로</span><b>${n}</b><span>칸</span>`);
    replay(el.steps, fresh ? 'in' : 'tick');
  }
  /** hooks.onRoulette: 'hidden' | 'idle' (my turn, waiting) | 'active' (spinning): the character list makes room. */
  function setWheel(mode) {
    if (root.dataset.wheel === mode) return;
    root.dataset.wheel = mode;
    cutin.poke();
    placeKeys();
    applyBoardCover();
    setTimeout(applyBoardCover, 320); // the list has slid away
  }
  /** Keep the key hints left of the wheel while it is out (wide screens; `rouletteRegion` is the wheel's own box). */
  function placeKeys() {
    const mode = root.dataset.wheel ?? 'hidden';
    let right = 0;
    if (mode !== 'hidden' && ui.layout.mode !== 'port') {
      const r = rouletteRegion(mode, innerWidth, innerHeight);
      if (r.y + r.size > innerHeight - 70 * ui.layout.zoom) right = Math.max(0, innerWidth - r.x);
    }
    root.style.setProperty('--wheel-w', `${Math.round(right / ui.layout.zoom)}px`);
    document.documentElement.style.setProperty('--wheel-px', `${Math.round(right)}px`); // the MC corner stands beside the wheel
    measureKeys(); // (they have moved: the corner stands left of them)
  }
  function fromRight(node) {
    return node?.offsetWidth ? `${Math.max(0, Math.round(innerWidth - node.getBoundingClientRect().left))}px` : '0px';
  }
  function measureKeys() {
    document.documentElement.style.setProperty('--keys-w', el.keys.childElementCount ? fromRight(el.keys) : '0px');
  }

  // ---------- life progress strip (map view) ----------
  /**
   * The life as stepping stones (loop maps: everyone is in the same era): past eras ✓, the current one with its round, later ones
   * dimmed. Shown with the map; in 2D a stone previews that era's map.
   */
  function renderTabs(room, shownEra) {
    const html = eraSteps(room)
      .map(
        (e) =>
          `<button type="button" role="tab" class="era-tab ${e.state}${e.index === shownEra ? ' on' : ''}" data-era="${e.index}" data-sfx="select" aria-selected="${e.index === shownEra}"${e.state === 'now' ? ' aria-current="step"' : ''}><i>${
            ERA_ICON[e.id] ?? '🌱'
          }</i><span>${esc(e.name)}</span><b class="era-count">${esc(e.badge)}</b></button>`,
      )
      .join('');
    setHtml(el.tabs, html);
  }

  // ---------- commands ----------
  const cmdInner = (c) => `<span class="cmd-hand" aria-hidden="true">👉</span><span class="cmd-ic" aria-hidden="true">${c.id === 'spin' ? wheelSvg() : c.icon}</span><span class="cmd-l">${esc(c.label)}</span>${c.n ? `<b class="cmd-n">${c.n}</b>` : ''}`;
  /** My-turn pills + the key hints of the corner (`hudCommands` / `hudKeys`). */
  function renderCommands(room) {
    const view = mapOn() ? 'overview' : 'follow';
    const map = !ui.b3 || !!QUALITY_PRESETS[ui.quality]?.controls;
    const who = handOwner(room);
    const cards = who ? handOf(who, getMeta()).length : null;
    const list = hudCommands({ canSpin: !!ui.canSpin, skill: isSkillRoom(room), cards: cards ?? 0, view, map });
    const nodes = { spin: el.spin, cards: el.cardbtn, status: el.statusbtn, map: el.viewbtn, menu: el.menubtn };
    const wasHidden = el.cmds.hidden;
    el.cmds.hidden = !list.length;
    root.classList.toggle('my-turn', !!list.length); // (CSS: where the key hints go on phones)
    for (const [id, node] of Object.entries(nodes)) {
      const c = list.find((x) => x.id === id);
      node.hidden = !c;
      if (c) setHtml(node, cmdInner(c));
    }
    el.viewbtn.setAttribute('aria-pressed', String(view === 'overview'));
    ui.cmdIds = list.map((c) => c.id);
    if (wasHidden && list.length) {
      ui.cmdSel = 'spin';
      replay(el.cmds, 'in');
    }
    paintSel();
    const keys = room.status === 'playing' ? hudKeys({ canSpin: !!ui.canSpin, spectator: isSpectator(), cards, view, map, port: ui.layout.mode === 'port' }) : [];
    setHtml(
      el.keys,
      keys
        .map((k) => `<button type="button" class="hkey k-${k.id}" data-cmd="${k.id}" data-sfx="open" aria-label="${esc(k.label)}"><kbd>${k.key}</kbd><i aria-hidden="true">${k.icon}</i><span>${esc(k.label)}</span>${k.n ? `<b>${k.n}</b>` : ''}</button>`)
        .join(''),
    );
    // what stands beside them asks for their room: MC corner / the strips and 「앞으로 n칸」 (css/hud.css)
    measureKeys();
    document.documentElement.style.setProperty('--clock-w', fromRight(ui.layout.mode === 'port' ? el.era.parentNode : el.tr)); // (the whole column: a strip with three lines reaches down to the players)
  }
  function paintSel() {
    for (const b of el.cmds.children) b.classList.toggle('sel', b.dataset.cmd === ui.cmdSel);
  }
  function selectCommand(id, { focus = false } = {}) {
    if (!id || !ui.cmdIds.includes(id)) return;
    const moved = ui.cmdSel !== id;
    ui.cmdSel = id;
    paintSel();
    const node = el.cmds.querySelector(`[data-cmd="${id}"]`);
    if (focus) node?.focus({ preventScroll: true });
    if (moved && focus) audio.ui('hover');
  }
  function runCommand(id) {
    if (id !== 'stamp') toggleStamp(false);
    if (id !== 'log') toggleLog(false);
    if (id !== 'cards') toggleTray(false);
    if (id === 'spin') return spinNow();
    if (id === 'cards') return toggleTray();
    if (id === 'status') return openStatus((ui.canSpin || !isSpectator() ? currentChar()?.id : null) ?? currentChar()?.id);
    if (id === 'map') return toggleMap();
    if (id === 'menu') return openSettings();
    if (id === 'stamp') return toggleStamp();
    if (id === 'log') return toggleLog();
  }

  /** Either board (3D animator / 2D strip) still plays events. */
  const boardBusy = () => !!(ui.b3 ? ui.b3.isBusy() : ui.b2?.isBusy());
  const mapOn = () => (ui.b3 ? ui.b3.view === 'overview' : !!ui.b2?.map);
  /** 「지도」: the whole map of this era ↔ following the piece. */
  function toggleMap(on = !mapOn()) {
    if (ui.b3) ui.b3.setView(on ? 'overview' : 'follow');
    else {
      ui.b2?.setMap(on);
      if (!on) ui.viewEra = null;
      viewChanged(on ? 'overview' : 'follow');
      if (ui.room) render(ui.room);
    }
  }
  function viewChanged(mode) {
    root.classList.toggle('map-on', mode === 'overview');
    if (ui.room?.turn) renderCommands(ui.room);
    applyBoardCover();
  }
  function toggleTray(on = el.tray.hidden) {
    if (on === !el.tray.hidden) return;
    el.tray.hidden = !on;
    document.body.classList.toggle('tray-open', on);
    if (on && ui.room) renderHand(ui.room, ui.handHold);
    ui.b3?.setWheelAway?.(on || !el.logbox.hidden);
    applyBoardCover();
  }
  /** Boxes of the 3D canvas as client px. */
  function onClient(boxes) {
    if (!boxes?.length || el.wrap3d.hidden) return [];
    const o = el.wrap3d.getBoundingClientRect();
    return boxes.map((b) => ({ x: b.x + o.left, y: b.y + o.top, w: b.w, h: b.h }));
  }
  function closeNews() {
    ui.newsOpen = false;
    el.newspop.hidden = true;
    el.news.setAttribute('aria-expanded', 'false');
  }
  /** 「스탬프」: the reaction row of the app shell (`#reaction-bar`) opens as a tray over the keys (`--stamp-r` = its right edge). */
  function toggleStamp(on = !document.body.classList.contains('stamp-open')) {
    if (on && ui.newsOpen) closeNews(); // (one small window at a time)
    if (on && reactBar) {
      for (const b of reactBar.children) b.classList.toggle('txt', !/\p{Extended_Pictographic}/u.test(b.textContent));
      // in the corner of the keys (left of the wheel while it waits): the acting piece stands further left
      const wheel = root.dataset.wheel !== 'hidden' && ui.layout.mode !== 'port' ? rouletteRegion(root.dataset.wheel, innerWidth, innerHeight).x : innerWidth;
      reactBar.style.setProperty('--stamp-r', `${Math.max(12, Math.round(innerWidth - wheel + 12))}px`);
    }
    document.body.classList.toggle('stamp-open', on);
    // keyboard: the first stamp takes the focus (a cut-in may lie behind the tray), closing gives it back
    if (on) {
      ui.stampFrom = document.activeElement;
      reactBar?.querySelector('button')?.focus({ preventScroll: true });
    } else if (reactBar?.contains(document.activeElement)) {
      document.activeElement.blur();
      if (ui.stampFrom?.isConnected) ui.stampFrom.focus({ preventScroll: true });
    }
  }
  function toggleLog(on = el.logbox.hidden) {
    if (on === !el.logbox.hidden) return;
    el.logbox.hidden = !on;
    ui.b3?.setWheelAway?.(on || !el.tray.hidden);
    applyBoardCover();
    if (on && ui.room) renderLog(ui.hudRoom ?? ui.room);
  }

  // ---------- spin + bets ----------
  /**
   * My-turn commands / the 「○○의 차례」 card. `hold` (3D board still animating the previous state): the HUD shows the old turn, so
   * the commands stay hidden (never "지영의 차례" next to a "민수" roulette) until the board is idle again.
   */
  function renderSpin(room, { hold = false } = {}) {
    const cur = currentChar();
    const turn = room.turn;
    const canSpin = room.status === 'playing' && !!cur?.isMe && turn.phase === 'awaitSpin' && !turn.pending && !hold;
    el.spin.hidden = !canSpin;
    el.spin.disabled = !canSpin; // in-flight requests are blocked via the .busy class
    el.dock.classList.toggle('can-spin', canSpin);
    document.body.classList.toggle('spin-docked', canSpin); // the MC corner moves out of the commands' way
    const skill = isSkillRoom(room);
    // 룰렛 실력 모드: the aim panel follows the turn (closed when it's no longer my roulette)
    if (skillPanel.isOpen) {
      if (!canSpin && !hold) skillPanel.close();
      else if (cur?.id !== skillPanel.charId) skillPanel.close();
      else skillPanel.update({ deadlineAt: turn.spinDeadlineAt ?? null, limit: rollConstraint(cur?.spinMods) });
    }
    if (canSpin && !ui.canSpin && ui.turnChime !== turn.turnNo) {
      ui.turnChime = turn.turnNo;
      audio.play('myturn');
    }
    ui.canSpin = canSpin;
    el.spin.setAttribute('aria-label', cur ? `${cur.name} 룰렛 돌리기` : '룰렛 돌리기');
    renderCommands(room);
    renderWait(room, { hold, canSpin, skill, cur });
  }

  /** Who is playing and what everybody waits for; on my turn only what I need (time, card limits). */
  function renderWait(room, { hold, canSpin, skill, cur }) {
    const turn = room.turn;
    const last = turn.lastSpin;
    const lim = rollConstraint(cur?.spinMods);
    let kind = 'turn';
    let title = cur ? `${nameHtml(cur.name)}의 차례` : '';
    let hint = '';
    if (hold) kind = 'hold';
    else if (room.status !== 'playing') {
      kind = 'over';
      title = '🏁 게임 종료!';
      hint = '결과를 준비하는 중…';
    } else if (turn.pending) {
      kind = 'pending';
      title = esc(turn.pending.title ?? '선택');
      hint = waitListHtml(turn.pending, room.characters) || `${esc(turn.pending.forCharacterIds.map((id) => byId(id)?.name ?? id).join(', '))} 고르는 중…`;
      hint += deadlineHtml(turn.pending.deadlineAt, '⏱');
    } else if (canSpin) {
      kind = 'mine';
      const bits = [];
      if (cur?.finished) bits.push('🏁 골인! 보너스 룰렛으로 상금을 더 받아요');
      if (lim) bits.push(`<span class="roll-lim${lim.rush ? ' rush' : ''}">${esc(ui.layout.mode === 'land' ? lim.short : lim.text)}</span>`);
      if (turn.spinDeadlineAt) bits.push(deadlineHtml(turn.spinDeadlineAt, '⏱'));
      hint = bits.join('');
    } else if (cur) {
      if (lim) hint = `<span class="roll-lim${lim.rush ? ' rush' : ''}">${esc(lim.short)}</span> `;
      hint += `${cur.isMe ? '' : isCpu(cur) ? '🤖 ' : `${esc(cur.ownerName)} 님이 `}${skill ? '🎯 조준하는 중…' : '룰렛을 돌리려는 중…'}${deadlineHtml(turn.spinDeadlineAt, '⏱')}`;
    }
    // 3D: don't spoil the roulette result before the wheel stops (render again on idle)
    const spoiler = boardBusy() || performance.now() - ui.lastStateAt < 400;
    const note = last && !spoiler && kind !== 'mine' && !(kind === 'pending' && hint.includes('wl-row')) ? lastSpinNote(last) : ''; // (the faces take that line)
    el.wait.hidden = kind === 'hold' || (kind === 'mine' && !hint) || !cur;
    el.wait.dataset.kind = kind;
    el.wait.style.cssText = cur ? colorVars(cur) : '';
    setHtml(el.waitface, cur && kind !== 'mine' ? portraitHtml(cur, { size: 44 }) : '', true);
    setHtml(el.waitname, title);
    if (setHtml(el.hint, `${hint}${note}`, true)) tickDeadlines();
    if (!hold) el.dial.textContent = last && !spoiler ? String(last.value) : '?';
    el.dial.hidden = !last || kind === 'mine' || !byId(last.charId);
  }
  /** 「최근 룰렛」 line: who rolled what, with the aim / card / 복무 notes. */
  function lastSpinNote(last) {
    const who = byId(last.charId);
    if (!who) return '';
    const n = spinNote(last);
    const steps = last.halved && Number.isFinite(last.steps) && last.steps !== last.value ? `🪖 복무 중 ${last.steps}칸` : n ? n.text : '';
    const aim = aimText(last); // 룰렛 실력 모드: 「🎯 목표 7 → 결과 8」
    return `<span class="last-spin">${nameHtml(who.name)} ${aim ? `<span class="aim-note">${esc(aim)}</span>` : `${last.value}칸`}${steps ? ` <small>(${esc(steps)})</small>` : ''}</span>`;
  }

  /** Countdown to a server deadline (ms epoch; `turn.spinDeadlineAt` / `pending.deadlineAt`). */
  function deadlineHtml(at, icon = '') {
    return at ? ` <span class="deadline" data-deadline="${Number(at)}" data-icon="${esc(icon)}"></span>` : '';
  }

  function renderBets(room, { hold = false } = {}) {
    const cur = currentChar();
    const turn = room.turn;
    // betting on another family's roulette only (the server refuses my own family's turn)
    const mine = chars().filter((c) => c.isMe && !c.finished && c.ownerId !== cur?.ownerId); // finished characters can't bet
    // 룰렛 실력 모드: no side bets (the server refuses them)
    // a red roulette card (큰 수 / 작은 수 / 딱 그 칸 / 월급날 직행) fixes this spin, a 🚕 택시 / 📢 층간소음 rolls twice → no side
    // bets (the server refuses new ones and refunds earlier ones: `betBlockReason`)
    const open = room.status === 'playing' && !hold && !isSkillRoom(room) && cur && !cur.isMe && turn.phase === 'awaitSpin' && !turn.pending && mine.length > 0 && !betBlockReason(cur.spinMods);
    if (el.bet.hidden === open) requestAnimationFrame(applyBoardCover);
    el.bet.hidden = !open;
    if (!open) {
      el.bet.innerHTML = '';
      el.bet.dataset.key = '';
      ui.bet.turnKey = null;
      return;
    }
    const cfg = betCfg();
    const PICKS = betPicks(cfg);
    const PICK_LABEL = Object.fromEntries(PICKS.map((p) => [p.pick, p.label]));
    if (!PICKS.some((p) => p.pick === ui.bet.pick)) ui.bet.pick = PICKS[0].pick;
    ui.bet.turnKey = `${turn.turnNo}:${cur.id}`;
    const slot = room.bets?.[turn.turnNo] ?? {};
    if (!mine.some((c) => c.id === ui.bet.bettor)) ui.bet.bettor = mine[0].id;
    const bettor = byId(ui.bet.bettor);
    const placed = slot[bettor.id];
    // the stake is held at bet time → a replaced bet may use cash + the stake already placed
    const held = placed && !placed.resolved && placed.staked ? Number(placed.amount) || 0 : 0;
    const maxAmt = Math.min(cfg.maxAmount, Math.floor(bettor.money + held));
    const canAfford = maxAmt >= cfg.minAmount;
    if (ui.bet.amount == null || ui.bet.amount > maxAmt) ui.bet.amount = Math.max(cfg.minAmount, Math.min(10, maxAmt));
    if (ui.bet.amount < cfg.minAmount) ui.bet.amount = cfg.minAmount;
    const others = Object.entries(slot).filter(([id]) => !byId(id)?.isMe).length;
    const pickObj = PICKS.find((p) => p.pick === ui.bet.pick) ?? PICKS[0];
    // the panel is open while a person plays on a big screen; CPU turns / phones show the pill until it's tapped (remembered)
    const unfold = ui.betOpen ?? (ui.layout.mode === 'wide' && !isCpu(cur));
    // A4: rebuilt only when something shown changed (the slider / select keep focus and position otherwise;
    // the amount label and button follow the slider through the input handler)
    const key = JSON.stringify([ui.bet.turnKey, unfold, mine.map((c) => [c.id, c.name, Math.floor(c.money)]), bettor.id, ui.bet.pick, placed ?? null, others, maxAmt, canAfford, cfg.minAmount, PICKS.map((p) => p.pick)]);
    if (el.bet.dataset.key === key && el.bet.childElementCount) return;
    if (el.bet.dataset.key && el.bet.classList.contains('open') !== unfold) requestAnimationFrame(applyBoardCover);
    el.bet.dataset.key = key;
    el.bet.classList.toggle('open', unfold);
    const status = placed ? `✅ ${esc(PICK_LABEL[placed.pick] ?? placed.pick)}에 ${won(placed.amount)}` : '';
    const head = `<button type="button" class="bet-head" data-bet="toggle" data-sfx="${unfold ? 'close' : 'open'}" aria-expanded="${unfold}"><i aria-hidden="true">🎲</i><b>훈수 베팅</b><small>${status || (unfold ? `${nameHtml(cur.name)}의 룰렛 맞히기` : `최대 ×${Math.max(...PICKS.map((p) => Number(p.payout) || 0))}`)}</small><span class="bet-chev" aria-hidden="true">${unfold ? '▾' : '▴'}</span></button>`;
    if (!unfold) {
      el.bet.innerHTML = head;
      return;
    }
    el.bet.innerHTML = `${head}
      ${
        mine.length > 1
          ? `<label class="bet-row"><span>거는 캐릭터</span>
              <select data-bet="bettor">${mine
                .map((c) => `<option value="${esc(c.id)}"${c.id === bettor.id ? ' selected' : ''}>${esc(c.name)} (${won(c.money)})</option>`)
                .join('')}</select></label>`
          : ''
      }
      <div class="bet-picks" role="group" aria-label="베팅 선택" style="--n:${PICKS.length}">${PICKS.map(
        (p) =>
          `<button type="button" class="bet-pick${p.pick === ui.bet.pick ? ' on' : ''}" data-pick="${esc(p.pick)}" data-kind="${esc(p.kind)}" data-sfx="select" aria-pressed="${p.pick === ui.bet.pick}">${esc(p.label)}${
            p.payout != null ? `<small>×${esc(p.payout)}</small>` : ''
          }</button>`,
      ).join('')}</div>
      <label class="bet-row"><span>금액 <b data-bet="amt-label">${won(ui.bet.amount)}</b></span>
        <input type="range" data-bet="amount" min="${cfg.minAmount}" max="${Math.max(cfg.minAmount, maxAmt)}" step="1" value="${ui.bet.amount}" ${canAfford ? '' : 'disabled'}>
      </label>
      <button type="button" class="btn primary bet-go" data-bet="go" data-sfx="coin" ${canAfford ? '' : 'disabled'}>${placed ? '베팅 바꾸기' : '베팅하기'} (${esc(pickObj.label)} · ${won(ui.bet.amount)})</button>
      ${canAfford ? '' : '<p class="bet-status">돈이 부족해 베팅할 수 없어요.</p>'}${others ? `<p class="bet-status">다른 가문 ${others}명도 베팅 중</p>` : ''}`;
  }

  // ---------- Stage 7: hand, card sheet, trade / gift, inbox ----------
  const hasCards = () => chars().some((c) => Array.isArray(c.cards));
  /** 세계 설정: art of the shown room's world (`card-taxi-chiikawa` …) wins over the shared picture (findAsset `world`). */
  const artFor = (kind, id) => {
    if (!id || !ui.assetsReady) return null;
    const world = worldOf(ui.rawRoom);
    if (kind === 'monster') return monsterArt(id, findAsset, { meta: getMeta(), world });
    return (kind === 'job' ? findAsset({ kind: 'icon', job: id, world }) : findAsset({ kind, [kind]: id, world }))?.url ?? null;
  };
  /** Job badge icon: generated badge art (`{kind:'icon', job}`) when accepted, else the emoji. */
  const jbIcon = (jb) => {
    const url = artFor('job', jb?.id);
    return url ? `<img class="jb-img" src="${esc(url)}" alt="" decoding="async">` : esc(jb?.icon ?? '💼');
  };
  const serverNow = () => Date.now() + clockOffset();

  /** Whose hand the tray shows: the current character when it's mine, else my chosen / first character. */
  function handChar() {
    const mine = chars().filter((c) => c.isMe);
    if (!mine.length) return null;
    const cur = currentChar();
    if (cur?.isMe && !cur.finished) return cur;
    return mine.find((c) => c.id === ui.handFor) ?? mine.find((c) => !c.finished) ?? mine[0];
  }
  const handOwner = (room) => (room.status === 'playing' && !isSpectator() && hasCards() ? handChar() : null);

  /** The hand as a fan of big cards (bottom tray, opened with 「카드」). */
  function renderHand(room, { hold = false } = {}) {
    ui.handHold = { hold };
    const who = handOwner(room);
    if (!who) toggleTray(false);
    if (el.tray.hidden || !who) return;
    const meta = getMeta();
    const hand = handOf(who, meta);
    const stacks = handStacks(hand); // status → blue (held, 🏅 stacked) → red
    const lim = cardDefs(meta).handLimit;
    const mine = chars().filter((c) => c.isMe);
    const cur = currentChar();
    const myTurn = cur?.id === who.id;
    const cards = stacks
      .map((card, i) => {
        const kind = card.info.kind;
        const pl = hold ? { playable: false, reason: '이벤트 진행 중이에요.', kind } : cardPlayability(room, who, card, { meta });
        const blue = card.info.color === 'blue';
        const cls = ['big', kind === 'status' ? 'status' : pl.playable ? 'can' : blue ? 'held' : 'dim', kind === 'passive' ? 'passive' : ''].filter(Boolean).join(' ');
        const attrs = `data-card-uid="${esc(card.uid)}" data-card-char="${esc(who.id)}" data-sfx="card" style="--i:${i}"`;
        return `<li>${cardHtml(card, { art: artFor('card', card.id), meta, cls, attrs, note: kind === 'status' ? '부상이 나으면 사라져요' : blue ? card.info.desc : pl.reason ?? '' })}</li>`;
      })
      .join('');
    const hasRed = hand.some((c) => c.info.color === 'red' && c.info.kind !== 'passive');
    let hint;
    if (!hand.length) hint = '카드가 없어요 · 카드 칸이나 상점에서 얻어요';
    else if (myTurn && room.turn.cardUsed) hint = '이번 턴에는 이미 카드를 썼어요';
    else if (!hasRed) hint = '파란 카드는 가지고만 있어도 효과가 있어요';
    else if (myTurn && room.turn.phase === 'awaitSpin' && !room.turn.pending) hint = '빨간 카드를 룰렛 전에 1장 쓸 수 있어요';
    else hint = '빨간 카드는 내 차례, 룰렛을 돌리기 전에 1장';
    const tabs =
      mine.length > 1 && !(cur?.isMe && !cur.finished)
        ? `<span class="hand-tabs" role="group" aria-label="손패 볼 캐릭터">${mine
            .map((c) => `<button type="button" class="hand-tab${c.id === who.id ? ' on' : ''}" data-hand-for="${esc(c.id)}" data-sfx="select" aria-pressed="${c.id === who.id}">${esc(c.name)}</button>`)
            .join('')}</span>`
        : '';
    const full = hand.length >= lim ? ' full' : '';
    el.tray.style.cssText = colorVars(who);
    setHtml(
      el.hand,
      `<div class="hand-head"><span class="hand-t">🃏 <b>${nameHtml(who.name)}</b>의 카드 <small class="hand-n${full}" title="${full ? '손패가 가득 찼어요 · 새 카드가 오면 오래된 카드가 버려져요' : ''}">${hand.length}/${lim}</small></span>${tabs}<button type="button" class="hud-x" data-close="tray" data-sfx="close" aria-label="손패 닫기">✕</button></div>
      <ul class="hand-row" data-n="${stacks.length}">${cards}</ul><p class="hand-hint">${esc(hint)}</p>`,
    );
    fitHand();
  }

  /** Card size, overlap and tilt of the fan (`fanLayout`): six cards fit a 360 px phone. */
  function fitHand() {
    const row = el.hand.querySelector('.hand-row');
    if (!row || el.tray.hidden) return;
    const n = Number(row.dataset.n) || 0;
    const cs = getComputedStyle(row);
    const w = row.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0);
    if (!n || w <= 0) return;
    const F = fanLayout(n, w - 8, { max: { wide: 136, port: 112, land: 88 }[ui.layout.mode], min: 62 });
    row.style.setProperty('--cw', `${F.cardW}px`);
    row.style.setProperty('--fan-w', `${F.total}px`);
    [...row.children].forEach((li, i) => {
      li.style.setProperty('--x', `${F.cards[i].x}px`);
      li.style.setProperty('--r', `${F.cards[i].deg}deg`);
      li.style.setProperty('--y', `${F.cards[i].y}px`);
    });
  }

  function openCardSheet(charId, uid) {
    ui.cardSheet = { charId, uid, targetId: null, value: null };
    renderCardSheet();
    el.cardsheet.querySelector('[data-card-use], [data-sheet-close]')?.focus({ preventScroll: true });
  }
  function closeCardSheet() {
    ui.cardSheet = null;
    el.cardsheet.hidden = true;
    el.cardsheet.innerHTML = '';
    el.cardsheet.dataset.html = '';
  }

  /**
   * Card detail sheet: art, colour / kind, effect (보유 효과 · 사용 효과 · 자동 · 부상 · 공적), 「사용」 only for red cards
   * (+ a target picker for sabotage cards, a 1..10 number pad for 딱 그 칸). Re-rendered on state changes.
   */
  function renderCardSheet() {
    const cs = ui.cardSheet;
    const room = ui.room;
    const who = cs ? byId(cs.charId) : null;
    const meta = getMeta();
    const hand = who ? handOf(who, meta) : [];
    const card = hand.find((c) => c.uid === cs?.uid);
    if (!cs || !card || room?.status !== 'playing') {
      if (cs) closeCardSheet();
      return;
    }
    const info = card.info;
    const pl = cardPlayability(room, who, card, { meta, spectator: isSpectator() });
    const kind = CARD_KINDS[info.kind] ?? CARD_KINDS.instant;
    const count = info.kind === 'merit' ? hand.filter((c) => c.id === card.id).length : 1;
    const eff = cardEffectText(info);
    const red = info.color === 'red' && info.kind !== 'passive';
    let targets = '';
    if (pl.needsTarget) {
      const list = sabotageTargets(room, who);
      if (cs.targetId && !list.some((x) => x.valid && x.char.id === cs.targetId)) cs.targetId = null;
      targets = `<h3 class="cs-sub">누구에게 쓸까요?</h3><div class="cs-targets" role="radiogroup" aria-label="대상">${
        list.length
          ? list
              .map(
                (x) => `<button type="button" class="cs-target${x.char.id === cs.targetId ? ' on' : ''}" data-card-target="${esc(x.char.id)}" role="radio" aria-checked="${x.char.id === cs.targetId}"${x.valid ? '' : ' disabled'}>
                  <span class="cs-tp">${portraitHtml(x.char, { size: 36 })}</span><span class="cs-tn"><b>${esc(x.char.name)}</b><small>${esc(x.char.ownerName ?? '')}${x.char.isMe ? ' · 나' : ''} · ${esc(room.board?.eras?.[x.char.position?.eraIndex ?? 0]?.name ?? '')}</small>${
                    x.reason ? `<small class="cs-why">${esc(x.reason)}</small>` : ''
                  }</span></button>`,
              )
              .join('')
          : '<p class="muted small">노릴 수 있는 캐릭터가 없어요.</p>'
      }</div>`;
    }
    // 딱 그 칸 카드: pick the exact number of steps (sent as useCard {value})
    let picker = '';
    if (pl.needsValue) {
      picker = `<h3 class="cs-sub">몇 칸 갈까요?</h3><div class="cs-exact" role="radiogroup" aria-label="이동할 칸 수">${Array.from({ length: 10 }, (_, i) => i + 1)
        .map((v) => `<button type="button" class="cs-num${cs.value === v ? ' on' : ''}" data-card-value="${v}" role="radio" aria-checked="${cs.value === v}"${pl.playable ? '' : ' disabled'}>${v}</button>`)
        .join('')}</div>`;
    }
    const body = useCardBody(who, card, { targetId: cs.targetId, value: cs.value, meta });
    const ready = pl.playable && body.ok;
    const reason = pl.reason ?? (body.ok ? '' : body.error);
    const extra = [];
    if (info.jobOnly) extra.push(`💼 ${esc(jobInfo(info.jobOnly, meta?.jobs)?.name ?? info.jobOnly)} 전용`);
    // requirement cards: which jobs ask for it
    if (info.color === 'blue' && info.kind === 'held') {
      const jobsList = Array.isArray(meta?.jobs) ? meta.jobs : Array.isArray(meta?.jobs?.jobs) ? meta.jobs.jobs : [];
      const need = jobsList.filter((j) => requirementList(j?.requires).some((r) => r.kind === 'card' && r.id === card.id));
      if (need.length) extra.push(`🔑 취업 조건: ${need.map((j) => `${esc(j.icon ?? '💼')} ${esc(j.name ?? j.id)}`).join(' · ')}`);
    }
    if (info.kind === 'merit') {
      const mn = meritNeed(who, meta?.jobs);
      extra.push(`🏅 ${count}장 보유${mn ? ` · 다음 승진에 ${mn.need}장 필요${mn.ok ? ' ✅' : ''}` : ''}`);
    }
    const note = info.color === 'blue' ? '' : reason;
    const html = `<div class="g-sheet card-sheet k-${esc(info.kind)} c-${esc(info.color)}">
      <div class="cs-top">${cardHtml({ ...card, count }, { art: artFor('card', card.id), meta, tag: 'div', cls: 'big' })}
        <div class="cs-info"><span class="cs-kind c-${esc(info.color)}" style="--kc:${kind.color}">${esc(cardKindLabel(info))}</span><h2>${esc(info.icon)} ${esc(info.name)}</h2><p>${esc(info.desc)}</p>
        <p class="cs-eff c-${esc(info.color)}"><b>${esc(eff.title)}</b> ${esc(eff.text)}</p>${extra.map((x) => `<p class="small muted">${x}</p>`).join('')}<p class="small muted">${esc(who.name)}의 카드</p></div></div>
      ${targets}${picker}
      ${note ? `<p class="cs-reason${pl.playable ? '' : ' no'}">${esc(note)}</p>` : ''}
      <div class="cs-actions"><button type="button" class="btn ghost" data-sheet-close>닫기</button>${
        red ? `<button type="button" class="btn primary" data-card-use${ready ? '' : ' disabled'}>${info.kind === 'sabotage' ? '💢 뒤통수 치기' : pl.needsValue && cs.value ? `🎯 ${cs.value}칸 가기` : '✨ 사용'}</button>` : ''
      }</div></div>`;
    el.cardsheet.hidden = false;
    if (el.cardsheet.dataset.html === html) return; // unchanged → keep focus / portraits
    keepFocus(el.cardsheet, () => (el.cardsheet.innerHTML = html));
    el.cardsheet.dataset.html = html;
    hydratePortraits(el.cardsheet);
  }

  async function useCard() {
    const cs = ui.cardSheet;
    const who = cs ? byId(cs.charId) : null;
    const card = who ? handOf(who, getMeta()).find((c) => c.uid === cs.uid) : null;
    if (!card) return closeCardSheet();
    const body = useCardBody(who, card, { targetId: cs.targetId, value: cs.value, meta: getMeta() });
    if (!body.ok) return renderCardSheet();
    const ok = await run(body.body);
    if (ok) {
      closeCardSheet();
      toggleTray(false); // one card per turn → back to 「룰렛」
      if (card.info.kind !== 'sabotage' && card.id !== 'pledge') toast(`${card.info.icon} ${withCardWord(card.info.name)}를 썼어요!${body.body.value ? ` (딱 ${body.body.value}칸)` : ''}`);
    }
  }

  // --- trade / gift dialog ---
  function openTrade(mode, toId) {
    const mine = chars().filter((c) => c.isMe && c.id !== toId && !(mode === 'trade' && c.ownerId && c.ownerId === byId(toId)?.ownerId));
    if (!mine.length) return;
    const cur = currentChar();
    const from = mine.find((c) => c.id === cur?.id) ?? mine.find((c) => !c.finished) ?? mine[0];
    const to = byId(toId);
    // default: my money for one of their cards (money ↔ money is not a trade)
    const meta = getMeta();
    const giveKind = mode === 'trade' && !tradableCards(to, meta).length && tradableCards(from, meta).length ? 'card' : 'money';
    const wantKind = giveKind === 'card' ? 'money' : 'card';
    ui.trade = { mode, toId, fromId: from.id, give: { kind: giveKind, money: '', cardUid: null }, want: { kind: wantKind, money: '', cardUid: null } };
    renderTradeDlg();
    el.tradedlg.querySelector('input, button')?.focus({ preventScroll: true });
  }
  function closeTrade() {
    ui.trade = null;
    el.tradedlg.hidden = true;
    el.tradedlg.innerHTML = '';
  }
  function tradeCheck() {
    const t = ui.trade;
    if (!t) return { ok: false, error: '' };
    if (t.mode === 'gift') return validateGift({ fromId: t.fromId, toId: t.toId, kind: t.give.kind, money: t.give.money, cardUid: t.give.cardUid }, { room: ui.room, meta: getMeta() });
    return validateTrade({ fromId: t.fromId, toId: t.toId, give: t.give, want: t.want }, { room: ui.room, meta: getMeta() });
  }
  /** Something is still to be filled in: the line under the form is a hint, not a mistake. */
  const tradeBlank = () => [ui.trade?.give, ui.trade?.mode === 'trade' ? ui.trade.want : null].some((x) => x && !(x.kind === 'card' ? x.cardUid : x.money));
  function sideHtml(side, key, owner, { label }) {
    const meta = getMeta();
    // never the 🤕 status card
    const hand = tradableCards(owner, meta);
    const kinds = [['money', '💰 돈'], ['card', '🃏 카드']];
    return `<fieldset class="td-side"><legend>${esc(label)}</legend>
      <div class="td-kinds" role="radiogroup">${kinds
        .map(([k, l]) => `<button type="button" class="td-kind${side.kind === k ? ' on' : ''}" data-td-side="${key}" data-td-kind="${k}" role="radio" aria-checked="${side.kind === k}"${k === 'card' && !hand.length ? ' disabled' : ''}>${l}</button>`)
        .join('')}</div>
      ${
        side.kind === 'money'
          ? `<label class="td-money"><input type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off" maxlength="7" placeholder="0" aria-label="금액 (만원)" value="${esc(side.money)}" data-td-money="${key}"><span>만원</span>${
              key === 'give' ? `<small class="muted">보유 ${won(owner.money)}</small>` : `<small class="muted">${esc(owner.name)} 보유 ${won(owner.money)}</small>`
            }</label>`
          : ''
      }
      ${
        side.kind === 'card'
          ? `<div class="td-cards">${hand
              .map((c) => cardHtml(c, { art: artFor('card', c.id), meta, cls: `mini${String(side.cardUid) === c.uid ? ' on' : ''}`, attrs: `data-td-card="${esc(c.uid)}" data-td-side="${key}" aria-pressed="${String(side.cardUid) === c.uid}"` }))
              .join('')}</div>`
          : ''
      }</fieldset>`;
  }
  function renderTradeDlg() {
    const t = ui.trade;
    const to = t ? byId(t.toId) : null;
    if (!t || !to || ui.room?.status !== 'playing') return closeTrade();
    const mine = chars().filter((c) => c.isMe && c.id !== to.id && !(t.mode === 'trade' && c.ownerId && c.ownerId === to.ownerId));
    if (!mine.some((c) => c.id === t.fromId)) t.fromId = mine[0]?.id ?? null;
    const from = byId(t.fromId);
    if (!from) return closeTrade();
    const check = tradeCheck();
    // a trade needs a card on at least one side (money ↔ money is not a trade): nothing to pick → say so
    if (t.mode === 'trade' && !mine.some((c) => tradableCards(c, getMeta()).length) && !tradableCards(to, getMeta()).length) {
      el.tradedlg.innerHTML = `<div class="g-sheet trade-sheet">
        <div class="sheet-who">${portraitHtml(to, { size: 48 })}<div><h2>🤝 거래 제안</h2><p class="small muted">받는 사람: <b>${nameHtml(to.name)}</b></p></div></div>
        <p class="td-empty">🃏 거래할 카드가 없어요.</p>
        <p class="small muted">거래는 돈 ↔ 카드, 카드 ↔ 카드로만 할 수 있어요. 돈을 보내고 싶다면 🎁 선물을 써 보세요.</p>
        <div class="cs-actions"><button type="button" class="btn ghost" data-td-close>닫기</button><button type="button" class="btn" data-gift-open="${esc(to.id)}">🎁 선물하기</button></div>
      </div>`;
      hydratePortraits(el.tradedlg);
      el.tradedlg.hidden = false;
      return;
    }
    const fromSel =
      mine.length > 1
        ? `<label class="td-from">보내는 캐릭터 <select data-td-from>${mine.map((c) => `<option value="${esc(c.id)}"${c.id === from.id ? ' selected' : ''}>${esc(c.name)} (${won(c.money)})</option>`).join('')}</select></label>`
        : `<p class="small muted td-from">보내는 캐릭터: <b>${esc(from.name)}</b> (${won(from.money)})</p>`;
    const html = `<div class="g-sheet trade-sheet">
      <div class="sheet-who">${portraitHtml(to, { size: 48 })}<div><h2>${t.mode === 'gift' ? '🎁 선물하기' : '🤝 거래 제안'}</h2><p class="small muted">받는 사람: <b>${esc(to.name)}</b> (${esc(to.ownerName ?? '')}${to.isMe ? ' · 내 캐릭터' : ''})</p></div></div>
      ${fromSel}
      ${
        t.mode === 'gift'
          ? sideHtml(t.give, 'give', from, { label: '보낼 것' })
          : `${sideHtml(t.give, 'give', from, { label: `줄 것 (${from.name})` })}${sideHtml(t.want, 'want', to, { label: `받고 싶은 것 (${to.name})` })}<p class="small muted">상대가 수락하면 바로 교환돼요. 60초 안에 답이 없으면 없던 일이 돼요.</p>`
      }
      ${handFull(t.give.kind === 'card' ? to : null, getMeta()) ? `<p class="small muted">✋ ${esc(to.name)}의 손패가 가득 차서 가장 오래된 카드 한 장이 버려져요.</p>` : ''}
      <p class="td-error${tradeBlank() ? ' hint' : ''}" data-td-error role="alert">${check.ok ? '' : esc(check.error ?? '')}</p>
      <div class="cs-actions"><button type="button" class="btn ghost" data-td-close>닫기</button><button type="button" class="btn primary" data-td-send${check.ok ? '' : ' disabled'}>${t.mode === 'gift' ? '🎁 보내기' : '🤝 제안하기'}</button></div>
    </div>`;
    keepFocus(el.tradedlg, () => (el.tradedlg.innerHTML = html));
    hydratePortraits(el.tradedlg);
    el.tradedlg.hidden = false;
  }
  function refreshTradeCheck() {
    const check = tradeCheck();
    const err = el.tradedlg.querySelector('[data-td-error]');
    if (err) err.textContent = check.ok ? '' : check.error ?? '';
    err?.classList.toggle('hint', tradeBlank());
    const go = el.tradedlg.querySelector('[data-td-send]');
    if (go) go.disabled = !check.ok;
  }
  async function sendTrade() {
    const t = ui.trade;
    const check = tradeCheck();
    if (!t || !check.ok) return refreshTradeCheck();
    const to = byId(t.toId);
    const ok = await run(check.body);
    if (ok) {
      closeTrade();
      toast(t.mode === 'gift' ? `🎁 ${to?.name ?? ''}에게 선물을 보냈어요!` : `🤝 ${to?.name ?? ''}에게 거래를 제안했어요.`);
    }
  }

  /** Persistent strip: incoming offers (수락 / 거절 + countdown) and my open offers (취소). */
  function renderInbox(room) {
    const show = room?.status === 'playing' && !isSpectator() && Array.isArray(room.trades);
    const lists = show ? tradeLists(room, serverNow()) : { incoming: [], outgoing: [] };
    const key = [...lists.incoming, ...lists.outgoing].map((t) => `${t.id}:${t.expiresAt}`).join('|') + `|${chars().map((c) => (c.cards ?? []).length).join(',')}`;
    if (key === ui.inboxKey) return;
    ui.inboxKey = key;
    const meta = getMeta();
    const n = (id) => byId(id)?.name ?? '';
    const sides = (t) => {
      const from = byId(t.fromId);
      const to = byId(t.toId);
      const one = (side, owner) => tradeSideText(side, { owner, meta, won }).replaceAll(' ', '\u00a0'); // (a picture and its amount stay on one line)
      return { give: one(t.give, from), want: one(t.want, to) };
    };
    const rows = [
      ...lists.incoming.map((t) => {
        const s2 = sides(t);
        return `<div class="ti-row in" data-trade="${esc(t.id)}"><span class="ti-t"><span class="ti-tt">🤝 <b>${esc(n(t.fromId))}</b> → <b>${esc(n(t.toId))}</b></span>${
          t.expiresAt ? `<span class="deadline" data-deadline="${Number(t.expiresAt)}" data-icon="⏳"></span>` : ''
        }</span><span class="ti-d">줄게&nbsp;<b>${esc(s2.give)}</b><i class="ti-dot"> · </i>원해&nbsp;<b>${esc(s2.want)}</b></span><span class="ti-a"><button type="button" class="btn tiny primary" data-trade-accept="${esc(t.id)}" data-char="${esc(t.toId)}">수락</button><button type="button" class="btn tiny" data-trade-reject="${esc(t.id)}" data-char="${esc(t.toId)}">거절</button></span></div>`;
      }),
      ...lists.outgoing.map((t) => {
        const s2 = sides(t);
        return `<div class="ti-row out" data-trade="${esc(t.id)}"><span class="ti-t"><span class="ti-tt">⏳ <b>${esc(n(t.fromId))}</b> → ${esc(n(t.toId))} <i>답을 기다려요</i></span>${
          t.expiresAt ? `<span class="deadline" data-deadline="${Number(t.expiresAt)}"></span>` : ''
        }</span><span class="ti-d">줄게&nbsp;${esc(s2.give)}<i class="ti-dot"> · </i>원해&nbsp;${esc(s2.want)}</span><span class="ti-a"><button type="button" class="btn tiny ghost" data-trade-cancel="${esc(t.id)}" data-char="${esc(t.fromId)}">취소</button></span></div>`;
      }),
    ];
    el.inbox.hidden = !rows.length;
    el.inbox.dataset.in = String(lists.incoming.length); // only offers to me stay above a cut-in (hud.css)
    el.inbox.innerHTML = rows.join('');
    document.body.classList.toggle('has-inbox', rows.length > 0);
    tickDeadlines();
    placeInbox();
  }

  /** The offers hang under the plate (upright phones: in the place of the faces); over a cut-in they are a slim strip at the top edge. */
  function placeInbox() {
    const px = (node) => node.getBoundingClientRect().bottom;
    const { mode, zoom } = ui.layout;
    const under = mode === 'port' ? px(el.tr.firstElementChild) : mode === 'land' ? px(el.now) : Math.max(px(el.now), px(el.badges));
    if (under > 0) document.body.style.setProperty('--inbox-y', `${Math.round((under + 8) / zoom)}px`);
    const h = el.inbox.hidden ? 0 : Math.round(el.inbox.getBoundingClientRect().height);
    const next = h ? `${h + 8}px` : '0px';
    if (document.body.style.getPropertyValue('--inbox-h') === next) return;
    document.body.style.setProperty('--inbox-h', next);
    applyBoardCover(); // the acting piece drives below the offers
    cutin.refit?.(); // an upright cut-in starts below the strip
  }

  // ---------- character list (pins) / status sheet / log ----------
  const cashHtml = (c, short = false) => {
    const m = cashLine(c, { short });
    return `<span class="gc-money${m.bad ? ' debt' : ''}">${esc(m.text)}${m.debt ? ` <small class="gc-debt">${esc(m.debt)}</small>` : ''}</span>`;
  };
  function renderChars(room) {
    const cur = actingChar(room);
    const order = room.turn.order.map((id) => room.characters.find((c) => c.id === id)).filter(Boolean);
    const race = eraClock(room).race;
    const jobs = getMeta()?.jobs;
    const rank = standings(order, getMeta());
    // A4: keyed per row — only the parts whose markup changed are touched, so a tap is never swallowed by a state push
    // re-creating the button
    const existing = new Map([...el.chars.children].filter((li) => li.dataset.id).map((li) => [li.dataset.id, li]));
    const keep = new Set();
    let prev = null;
    for (const c of order) {
      const place = rank.get(c.id)?.rank ?? 0;
      const jb = jobBadge(c, jobs);
      const hurt = !!jb?.injured || statusCards(c, getMeta()).length > 0;
      // the final race: goal order / retirement instead of the worth medal
      const done = c.finished ? (c.retired === 'early' ? '🏖️' : c.retired === 'late' ? '⏰' : c.retired === 'bust' ? '🌾' : '🏁') : '';
      const status = c.finished
        ? c.retired === 'early' ? '조기 은퇴' : c.retired === 'late' ? '노년 마감' : c.retired === 'bust' ? '빈곤 농장' : `${c.place ? `${c.place}등 ` : ''}골인`
        : race ? '' : jb?.name ?? '';
      let li = existing.get(c.id);
      if (!li) {
        li = document.createElement('li');
        li.dataset.id = c.id;
        li.innerHTML = `<button type="button" class="gc-row" data-char-detail="${esc(c.id)}" data-sfx="open"><span class="gc-pin"><span class="gc-portrait"></span><i class="gc-ic"></i></span><span class="gc-body"></span><span class="gc-rank"></span></button>`;
        li.style.cssText = colorVars(c);
      }
      keep.add(c.id);
      li.className = `g-char${c.id === cur?.id ? ' cur' : ''}${c.isMe ? ' me' : ''}${c.finished ? ' done' : ''}`;
      const btn = li.firstElementChild;
      btn.title = `${c.name}${isCpu(c) ? ' (CPU)' : c.ownerName ? ` (${c.ownerName})` : ''}${status ? ` · ${status}` : ''} · 눌러서 자세히 보기`;
      const [pin, body, medal] = btn.children;
      setHtml(pin.firstElementChild, portraitHtml(c, { size: 44 }), true);
      setHtml(pin.lastElementChild, done || (hurt ? '🤕' : jb ? jbIcon(jb) : ''));
      setHtml(
        body,
        `<span class="gc-name">${nameHtml(c.name)}</span>${cashHtml(c, ui.layout.mode !== 'wide')}`,
      );
      medal.className = `gc-rank r${place}`;
      setHtml(medal, `${place}<small>위</small>`);
      if ((prev ? prev.nextElementSibling : el.chars.firstElementChild) !== li) {
        if (prev) prev.after(li);
        else el.chars.prepend(li);
      }
      prev = li;
    }
    for (const [id, li] of existing) if (!keep.has(id)) li.remove();
    el.chars.dataset.n = String(order.length);
    if (ui.openChar) renderStatus(room);
  }

  /** Replace an element's markup only when it changed (+ hydrate its portraits). */
  function setHtml(node, html, portraits = false) {
    if (node.dataset.html === html) return false;
    keepFocus(node, () => (node.innerHTML = html));
    node.dataset.html = html;
    if (portraits) hydratePortraits(node);
    return true;
  }

  /** `id` = a character or AWARDS_TAB (「올해의 특별상」 of this game). */
  function openStatus(id) {
    if (!byId(id) && !(id === AWARDS_TAB && awardPlanView(ui.room, getMeta()))) return;
    ui.openChar = id;
    renderStatus(ui.hudRoom ?? ui.room);
    el.status.hidden = false;
    el.ssbody.parentNode.scrollTop = 0;
    el.sstabs.querySelector('.on')?.focus({ preventScroll: true });
  }
  function closeStatus() {
    ui.openChar = null;
    el.status.hidden = true;
  }
  /** Status sheet: every character as a tab, the chosen one's card (figure, stats, money) and all facts; keyed like the list. */
  function renderStatus(room) {
    const order = room?.turn?.order?.map((id) => room.characters.find((x) => x.id === id)).filter(Boolean) ?? [];
    const meta = getMeta();
    const awards = room?.status === 'playing' ? awardPlanView(room, meta) : null;
    const awardsOn = !!awards && ui.openChar === AWARDS_TAB;
    const c = awardsOn ? null : order.find((x) => x.id === ui.openChar) ?? byId(ui.openChar);
    if (!c && !awardsOn) return closeStatus();
    const rank = standings(order, meta);
    el.status.style.cssText = c ? colorVars(c) : '';
    el.status.classList.toggle('awards', awardsOn);
    const curId = actingChar(room)?.id;
    if (
      setHtml(
        el.sstabs,
        order
          .map(
            (x) =>
              `<button type="button" role="tab" class="ss-tab${x.id === c?.id ? ' on' : ''}${x.id === curId ? ' cur' : ''}" data-char-detail="${esc(x.id)}" data-sfx="select" aria-selected="${x.id === c?.id}" style="${colorVars(x)}"><span class="gc-pin"><span class="gc-portrait">${portraitHtml(x, { size: 44 })}</span></span><span class="gc-body"><span class="gc-name">${nameHtml(x.name)}</span>${cashHtml(x, ui.layout.mode === 'land')}</span><span class="gc-rank r${rank.get(x.id)?.rank}">${rank.get(x.id)?.rank}<small>위</small></span></button>`,
          )
          .join('') + (awards ? `<button type="button" role="tab" class="ss-tab ss-aw${awardsOn ? ' on' : ''}" data-char-detail="${AWARDS_TAB}" data-sfx="select" aria-selected="${awardsOn}" aria-label="올해의 특별상"><span class="ss-aw-ic" aria-hidden="true">🎖️</span><span class="ss-aw-t">올해의 특별상</span></button>` : ''),
        true,
      )
    ) {
      const on = el.sstabs.querySelector('.on');
      if (on && el.sstabs.scrollWidth > el.sstabs.clientWidth + 1) el.sstabs.scrollLeft = on.offsetLeft - (el.sstabs.clientWidth - on.offsetWidth) / 2;
    }
    el.sscard.hidden = awardsOn;
    if (awardsOn) {
      setHtml(el.ssbody, awardPageHtml(awards));
      setHtml(el.ssacts, '');
      return;
    }
    setHtml(el.sscard, statusCardHtml(c, { room, meta, color: colorOf(c), artFor }), true);
    setHtml(el.ssbody, statusFactsHtml(c, { room: ui.room, meta, rank: rank.get(c.id), artFor }), true);
    setHtml(el.ssacts, statusActsHtml(c));
  }

  /** 🤝 거래 제안 / 🎁 선물 at the foot of the status sheet. */
  function statusActsHtml(c) {
    const acts = [];
    if (ui.room?.status === 'playing' && !isSpectator() && Array.isArray(c.cards)) {
      const mine = chars().filter((x) => x.isMe);
      const others = mine.filter((x) => x.id !== c.id);
      if (!c.isMe && mine.some((x) => !x.ownerId || x.ownerId !== c.ownerId)) acts.push(`<button type="button" class="btn" data-trade-open="${esc(c.id)}">🤝 거래 제안</button>`);
      if (others.length) acts.push(`<button type="button" class="btn" data-gift-open="${esc(c.id)}">🎁 선물</button>`);
    }
    return acts.join('');
  }

  function renderLog(room) {
    if (el.logbox.hidden) return;
    setHtml(
      el.log,
      room.log
        .slice(-60)
        .reverse()
        .map((l) => `<li class="tone-${esc(l.tone ?? 'info')}">${esc(l.text)}</li>`)
        .join(''),
    );
  }

  // ---------- 「기타」: settings sheet ----------
  function openSettings() {
    ui.leaveAsk = false;
    renderSettings();
    el.settings.hidden = false;
    el.settings.querySelector('.st-seg .on, button')?.focus({ preventScroll: true });
  }
  function closeSettings() {
    el.settings.hidden = true;
  }
  function renderSettings() {
    const st = audio.state;
    const on3d = !!(ui.b3 || ui.b3Loading);
    const seg = (key, icon, label, list, val, { off = false, note = '' } = {}) =>
      `<div class="st-row${off ? ' off' : ''}"><span class="st-l"><i aria-hidden="true">${icon}</i>${label}${note ? `<small>${note}</small>` : ''}</span><span class="st-seg" role="radiogroup" aria-label="${label}">${list
        .map(([v, l]) => `<button type="button" role="radio" aria-checked="${v === val}" class="${v === val ? 'on' : ''}" data-set="${key}:${v}" data-sfx="toggle"${off ? ' disabled' : ''}>${l}</button>`)
        .join('')}</span></div>`;
    const onOff = [['on', '켜기'], ['off', '끄기']];
    const conn = document.getElementById('conn');
    const room = ui.room;
    setHtml(
      el.settings,
      `<div class="g-sheet settings-sheet"><header class="sh-head"><h2>⚙️ 기타</h2><button type="button" class="hud-x" data-close="settings" data-sfx="close" aria-label="닫기">✕</button></header>
      <div class="st-list">
        ${seg('board', '🗺️', '말판', [['3d', '3D'], ['2d', '2D']], on3d ? '3d' : '2d')}
        ${seg('quality', '✨', '그래픽', Object.values(QUALITY_PRESETS).map((q) => [q.name, esc(q.label)]), ui.quality, { off: !on3d })}
        ${seg('cutins', '🎬', '관전 컷인', CUTIN_MODES.map((m) => [m, CUTIN_MODE_LABEL[m]]), ui.cutinMode, { off: !cutinsOn(), note: '다른 사람 이벤트' })}
        ${seg('ff', '⏩', '빨리 감기', onOff, ui.fastForward ? 'on' : 'off', { off: !cutinsOn(), note: '다른 사람 컷인은 알림만' })}
        ${seg('sound', '🔊', '소리', onOff, st.muted ? 'off' : 'on')}
        ${seg('bgm', '🎵', '배경음악', onOff, st.bgm ? 'on' : 'off', { off: st.muted })}
        <label class="st-row${st.muted ? ' off' : ''}"><span class="st-l"><i aria-hidden="true">🎚️</i>음량</span><input type="range" min="0" max="100" step="5" data-vol aria-label="음량"${st.muted ? ' disabled' : ''}></label>
      </div>
      <div class="st-tools">
        <button type="button" class="btn" data-set="camera:reset"${on3d && QUALITY_PRESETS[ui.quality]?.controls ? '' : ' hidden'}>🎥 카메라 되돌리기</button>
        <button type="button" class="btn" data-set="log:open">📜 기록 보기</button>
        <button type="button" class="btn" data-set="stamp:open">😆 스탬프 보내기</button>
      </div>
      <footer class="st-foot"><span class="st-room"><small>방 코드</small><b>${esc(room?.code ?? '')}</b></span><span class="st-conn" data-kind="${esc(conn?.dataset.kind ?? 'ok')}">${esc(conn?.textContent ?? '')}</span>${
        ui.leaveAsk
          ? '<span class="st-ask"><b>방에서 나갈까요?</b><button type="button" class="btn" data-set="leave:no">계속하기</button><button type="button" class="btn danger" data-set="leave:yes" data-sfx="cancel">나가기</button></span>'
          : '<button type="button" class="btn danger" data-set="leave:ask">🚪 나가기</button>'
      }</footer></div>`,
    );
    // not in the markup: a new value would replace the slider under the finger that drags it
    const vol = el.settings.querySelector('[data-vol]');
    const v = String(Math.round((st.volume ?? 1) * 100));
    if (vol.value !== v) vol.value = v;
  }
  /** One tap in the settings sheet (`data-set="key:value"`). */
  function applySetting(key, value) {
    if (key === 'board') setBoardMode(value, { explicit: true });
    else if (key === 'quality') {
      ui.quality = value;
      sSet(QUALITY_KEY, ui.quality);
      ui.b3?.setQuality(ui.quality);
      applyModeUi(); // TV ↔ others: camera tools and the TV body class follow the preset
      applyHudLayout();
      if (ui.room) render(ui.room);
    } else if (key === 'cutins') setCutinMode(value);
    else if (key === 'ff') setFastForward(value === 'on');
    else if (key === 'sound') {
      if (audio.state.muted === (value === 'on')) audio.toggleMuted();
    } else if (key === 'bgm') audio.setBgm(value === 'on');
    else if (key === 'camera') {
      ui.viewEra = null;
      ui.b3?.resetCamera();
      closeSettings();
    } else if (key === 'log') {
      closeSettings();
      toggleLog(true);
    } else if (key === 'stamp') {
      closeSettings();
      toggleStamp(true);
    } else if (key === 'leave') {
      if (value === 'yes') {
        closeSettings();
        document.getElementById('leave-btn')?.click(); // the app owns leaving (stream, history, saved room)
        return;
      }
      ui.leaveAsk = value === 'ask';
    }
    if (!el.settings.hidden) renderSettings();
  }

  // ---------- decision modal ----------
  /** Prompt as a cut-in: options for my characters, a waiting screen for everyone else. */
  function renderPromptCutin(room) {
    const p = room.status === 'playing' ? room.turn.pending : null;
    clearTimeout(ui.promptTimer);
    if (!p) return cutin.closePrompt();
    if (cutin.promptId && cutin.promptId !== p.promptId) cutin.closePrompt();
    const forMe = myPendingChars(p, chars());
    promptSeenAt(p.promptId);
    let urgent = false;
    if (cutin.promptId !== p.promptId) {
      if (forMe.length) {
        // mine: what led to it plays first (leadWait), other players' cut-ins go at once
        if (leadWait(room, p)) {
          ui.promptTimer = setTimeout(() => ui.room && renderModal(ui.room), 150);
          return;
        }
        banner.clear();
        urgent = true;
      } else {
        // someone else's decision: 「간단히」/「끄기」/⏩ → a small banner (the spin dock shows who is choosing)
        if (ui.cutinMode !== 'full' || ui.fastForward) {
          if (ui.promptSeen.bannered !== p.promptId && ui.cutinMode !== 'off') {
            // … once the board has shown the way there
            if (boardBusy() || performance.now() - ui.lastStateAt < 380) {
              ui.promptTimer = setTimeout(() => ui.room && renderModal(ui.room), 250);
              return;
            }
            ui.promptSeen.bannered = p.promptId;
            const who = byId(p.charId);
            const names = p.forCharacterIds.map((id) => byId(id)?.name).filter(Boolean);
            banner.show({
              key: `prompt:${p.promptId}`,
              tone: p.tone ?? 'neutral',
              tag: `⏳ ${p.title ?? '선택'}`,
              text: [names.length > 1 ? `${names.length}명이 고르는 중…` : '고르는 중…'],
              chips: [],
              cast: who ? [{ char: who }] : [],
              speaker: who?.id ?? null,
            });
          }
          return;
        }
        // 「전체」: the waiting screen after the board animation and earlier cut-ins have played
        if (boardBusy() || performance.now() - ui.lastStateAt < 380 || cutin.busyEvents()) {
          ui.promptTimer = setTimeout(() => ui.room && renderModal(ui.room), 250);
          return;
        }
      }
    }
    if (!forMe.length && ui.cutinMode !== 'full' && cutin.promptId === p.promptId) {
      // I've answered (group prompt): 「간단히」/「끄기」 go back to the board; the dock shows who's still choosing
      if (!ui.promptCloseTimer) {
        ui.promptCloseTimer = setTimeout(() => {
          ui.promptCloseTimer = null;
          if (ui.room?.turn?.pending?.promptId === p.promptId && !myPendingChars(ui.room.turn.pending, chars()).length) cutin.closePrompt(p.promptId);
        }, 700);
      }
      return;
    }
    cutin.showPrompt(p, {
      characters: orderedChars(),
      forMe,
      room,
      urgent,
      onChoose: (b) => run({ type: 'choose', ...b }),
    });
  }

  function renderModal(room) {
    if (ui.gameOver || !room) return; // finished: no prompt (cut-in or sheet) ever reopens (A1)
    if (room.status === 'playing' && room.turn.pending) ui.lastPending = room.turn.pending;
    const dp = room.status === 'playing' && room.turn.pending?.kind === 'duel' ? room.turn.pending : null;
    const duel = duelPanel.sync(dp, chars(), { ready: (mine) => (mine ? !leadWait(room, dp) : !boardBusy() && !cutin.busyEvents()) });
    if (duel) {
      cutin.closePrompt();
      el.modal.hidden = true;
      ui.modalKey = null;
      clearTimeout(ui.promptTimer);
      if (duel === 'wait') ui.promptTimer = setTimeout(() => ui.room && renderModal(ui.room), 150);
      return;
    }
    if (promptCutins()) {
      el.modal.hidden = true;
      ui.modalKey = null;
      return renderPromptCutin(room);
    }
    cutin.closePrompt();
    const p = room.status === 'playing' ? room.turn.pending : null;
    const forMe = myPendingChars(p, chars());
    if (!forMe.length) {
      el.modal.hidden = true;
      ui.modalKey = null;
      return;
    }
    const who = forMe[0];
    const key = `${p.promptId}:${who.id}`;
    if (key === ui.modalKey && !el.modal.hidden) return syncVoters(el.modal, p); // 친구 사건: who has answered
    // open a new decision only after the board animation (wheel → walk → landing) has played.
    // (Switching to my next character within an already open prompt happens right away.)
    const samePrompt = !el.modal.hidden && ui.modalKey?.startsWith(`${p.promptId}:`);
    if (!samePrompt) {
      // …and what led to it (leadWait); never longer than that over a board that lags behind
      if (leadWait(room, p)) {
        el.modal.hidden = true; // never leave a stale prompt clickable meanwhile
        ui.modalKey = null;
        clearTimeout(ui.modalTimer);
        ui.modalTimer = setTimeout(() => ui.room && renderModal(ui.room), 150);
        return;
      }
    }
    ui.modalKey = key;
    ui.modalAt = performance.now(); // A5: taps are ignored for PROMPT_GUARD_MS (a late tap meant for the last prompt)
    const subject = byId(p.charId);
    el.modal.innerHTML = `
      <div class="g-sheet dec-sheet${isKingPrompt(p) ? ' king' : ''}" style="${colorVars(who)}">
        <div class="dec-head">${portraitHtml(who, { size: 62 })}<div><small><b>${esc(who.name)}</b>의 선택${
          forMe.length > 1 ? ` (내 캐릭터 ${forMe.length}명 남음)` : ''
        }</small><h2>${esc(p.title ?? '선택')}</h2></div></div>
        <p class="dec-text">${esc(p.text ?? '')}</p>
        ${subject && subject.id !== who.id ? `<p class="small muted">대상: ${esc(subject.name)}</p>` : ''}
        ${isKingPrompt(p) ? kingRibbonHtml(p) : ''}${
          wishOptionsHtml(p, who, { btnClass: 'btn choice' }) != null
            ? `<div class="choice-list wish-choices">${wishOptionsHtml(p, who, { meta: getMeta(), room, btnClass: 'btn choice', won, artFor })}</div>`
            : seniorOptionsHtml(p, who, { meta: getMeta(), btnClass: 'btn choice', won, artFor }) != null
            ? `<div class="choice-list senior-choices">${seniorOptionsHtml(p, who, { meta: getMeta(), btnClass: 'btn choice', won, artFor })}</div>`
            : worldOptionsHtml(p, who, { meta: getMeta(), btnClass: 'btn choice', won, artFor }) != null
            ? `<div class="choice-list world-choices">${worldOptionsHtml(p, who, { meta: getMeta(), btnClass: 'btn choice', won, artFor })}</div>`
            : submapOptionsHtml(p, who, { meta: getMeta(), btnClass: 'btn choice', won }) != null
            ? `<div class="choice-list sm-choices">${submapOptionsHtml(p, who, { meta: getMeta(), btnClass: 'btn choice', won })}</div>`
            : (friendOptionsHtml(p, who, { characters: chars(), btnClass: 'btn choice' }) ?? remodelOptionsHtml(p, who, { btnClass: 'btn choice', won })) != null
            ? `<div class="choice-list friend-choices">${friendOptionsHtml(p, who, { characters: chars(), btnClass: 'btn choice' }) ?? remodelOptionsHtml(p, who, { btnClass: 'btn choice', won })}</div>`
            : p.kind === 'shop'
            ? `<div class="choice-list shop-choices">${shopOptionsHtml(p, who, { meta: getMeta(), artFor, btnClass: 'btn choice' })}</div>`
            : p.kind === 'house'
              ? `<div class="choice-list house-choices">${houseOptionsHtml(p, who, { meta: getMeta(), room, artFor, btnClass: 'btn choice' })}</div>`
              : familyOptionsHtml(p, who, { meta: getMeta(), btnClass: 'btn choice' }) != null
                ? `<div class="choice-list fam-choices">${familyOptionsHtml(p, who, { meta: getMeta(), btnClass: 'btn choice' })}</div>`
                : `<div class="choice-list">${p.options
          .map((o) => {
            const x = optionExtras(p, o, { jobs: getMeta()?.jobs, character: subject ?? who, cards: getMeta()?.cards });
            const px = passOptionExtras(p, o, { won }); // loop maps: 찬스 광장 (시주 / 확률 / 찬스 버프)
            const badges = optionBadgeList(x, px.badges, { won });
            const icon = o.icon || x.icon || px.icon || (p.kind === 'holiday' ? HOLIDAY_OPTION_ICON[o.id] ?? '' : '');
            return `<button type="button" class="btn choice" data-choose="${esc(o.id)}" data-prompt="${esc(p.promptId)}" data-char="${esc(who.id)}"${o.disabled ? ' disabled' : ''}>
                <span class="c-icon">${esc(icon)}</span><span class="c-label">${esc(optionLabel({ ...o, icon }))}${
                  routeOptionInfo(p, o) ? `<small class="c-desc">${esc(routeOptionInfo(p, o))}</small>` : ''
                }${badges.length ? `<span class="c-badges">${badges.map((b) => `<span class="c-badge${b.miss ? ' miss' : ''}${b.card ? ' req-card' : ''}"${b.miss ? ' title="아직 없어요"' : ''}>${b.miss ? '✗ ' : ''}${esc(b.text)}</span>`).join('')}</span>` : ''}</span></button>`;
          })
          .join('')}</div>`
        }
        ${p.deadlineAt ? `<p class="small muted">남은 시간${deadlineHtml(p.deadlineAt)} — 시간이 지나면 기본 선택으로 처리돼요.</p>` : ''}
      </div>`;
    hydratePortraits(el.modal);
    el.modal.hidden = false;
    const list = el.modal.querySelector('.choice-list');
    list?.classList.add('arming');
    // the cursor starts on the harmless option (the prompt's default), like the cut-in
    const open = [...el.modal.querySelectorAll('.choice:not(:disabled)')];
    (open.find((b) => b.dataset.choose === String(p.defaultOptionId ?? '')) ?? open[0])?.focus();
  }

  function tickDeadlines() {
    const off = clockOffset();
    for (const d of [...root.querySelectorAll('[data-deadline]'), ...el.inbox.querySelectorAll('[data-deadline]')]) {
      const left = secondsLeft(d.dataset.deadline, Date.now(), off);
      d.textContent = `${d.dataset.icon ? `${d.dataset.icon} ` : ''}${left}초`;
      d.classList.toggle('urgent', left <= 5);
    }
    // Stage 7: an offer ran out → drop it from the inbox
    if (!el.inbox.hidden && ui.room?.trades?.some((t) => Number(t.expiresAt) > 0 && Number(t.expiresAt) <= serverNow())) renderInbox(ui.room);
  }
  /** How long my prompt may wait for the board (hudModel.promptWaitMs: the live wheel + walk, else PROMPT_BOARD_WAIT_MS). */
  const promptWait = (room, p) =>
    promptWaitMs({
      base: PROMPT_BOARD_WAIT_MS,
      behind: turnsBehind(),
      leftMs: p.deadlineAt ? Number(p.deadlineAt) - serverNow() : null,
    });
  /** When this client first saw a prompt (my prompt waits ≤ promptWait for the board). */
  function promptSeenAt(promptId) {
    if (ui.promptSeen.id !== promptId) ui.promptSeen = { id: promptId, at: performance.now(), asked: performance.now(), bannered: null };
    return ui.promptSeen.at;
  }
  /**
   * What led to my decision plays before it: the wheel and the walk (≤ promptWait, then the board hurries through the rest), my own results,
   * the opening of a new era / a holiday. Other players' cut-ins go at once. Close to the deadline (cutinPolicy.promptLead) a show gets 3 s,
   * then the decision opens over whatever is left. → true = ask again in a moment
   */
  function leadWait(room, p) {
    const lead = leadOf(p);
    cutin.preempt(lead === 'full' ? { keepOwn: true } : { keepMs: lead === 'short' ? LEAD_SHOW_MS : 700 });
    const now = performance.now();
    promptSeenAt(p.promptId);
    const seen = ui.promptSeen;
    const show = cutin.busyEvents();
    if (show) seen.at += now - seen.asked; // the board's time stands still under a cut-in
    seen.asked = now;
    if (show && lead !== 'none') return true;
    if (!boardBusy() && !showsDue() && now - ui.lastStateAt >= 380) return false;
    const over = now - seen.at - promptWait(room, p);
    if (over < 0) return true;
    if (lead === 'none') return false;
    hurryBoard();
    return over < PROMPT_RUSH_MS;
  }
  const ticker = setInterval(tickDeadlines, 250);

  // ---------- HUD boxes → camera insets (the acting piece / the whole map stay in the free part of the canvas) ----------
  function boardCover() {
    if (!ui.b3 || el.wrap3d.hidden) return null;
    const W = innerWidth;
    const H = innerHeight;
    const box = (node, kind) => {
      if (!node || node.hidden) return null;
      const r = node.getBoundingClientRect();
      return { kind, x: r.left, y: r.top, w: r.width, h: r.height };
    };
    const away = (root.dataset.wheel && root.dataset.wheel !== 'hidden' && ui.layout.mode !== 'port') || (ui.layout.mode === 'land' && !el.tray.hidden);
    return coverInsets(
      [
        box(el.now, 'top'),
        box(el.badges, 'top'),
        box(el.tr.firstElementChild, 'top'),
        away ? null : box(el.chars, 'top'),
        mapOn() ? box(el.tabs, 'top') : null,
        skillPanel.isOpen ? box(skillPanel.el, 'left') : box(el.cmds, 'left'),
        box(el.wait, 'bottom'),
        ui.layout.mode === 'wide' ? box(el.inbox, 'box') : box(el.inbox, 'lid'),
        box(el.bet, 'left'),
        box(el.keys, 'box'),
        el.tray.hidden ? null : box(el.tray, 'bottom'),
        el.logbox.hidden ? null : box(el.logbox, 'right'),
      ],
      W,
      H,
      ui.layout.mode,
    );
  }
  /** The news strip over somebody's face → only its little picture (a tap still opens it). */
  function foldNews(o) {
    if (el.news.hidden) return;
    const r = el.news.getBoundingClientRect();
    if (!el.news.classList.contains('mini')) ui.newsW = r.width;
    const [x1, y0, y1] = [r.right - o.left, r.top - o.top, r.bottom - o.top];
    const hit = ui.b3.figures?.().some((f) => f.x1 > x1 - ui.newsW && f.x0 < x1 && f.y1 > y0 && f.y0 < y1);
    ui.newsHits = Math.max(0, Math.min(3, (ui.newsHits ?? 0) + (hit ? 1 : -1))); // (nothing flickers when somebody passes by)
    if (ui.newsHits === 3) el.news.classList.add('mini');
    else if (!ui.newsHits) el.news.classList.remove('mini');
  }
  // the strips that come and go over the 3D board (event strip, steps left, toast): its pins and money letterings keep clear of them
  setInterval(() => {
    if (!ui.b3?.setOverlays || document.hidden) return;
    const o = el.wrap3d.getBoundingClientRect();
    ui.b3.setMascotsAway?.(!mcCorner.element.hidden); // (one pair of dogs on the screen)
    foldNews(o);
    ui.b3.setOverlays(visibleRects(['.ev-banner:not([hidden])', '.hud-steps:not([hidden])', '.toast', '.b3-banner.show', '.land-chip:not([hidden])', '.news-badge:not([hidden])', '.hud-badges > *', '.trade-inbox:not([hidden]) > *', '.mc-corner:not([hidden]) :is(.mc, .mc-bubble)', '.hud-gains > *', ...(ui.layout.mode === 'port' ? ['.hud-wait:not([hidden])', '.bet-panel:not([hidden])', '.hud-cmds:not([hidden]) > *'] : [])]).map((b) => ({ x: b.x - o.left, y: b.y - o.top, w: b.w, h: b.h })));
  }, 150);
  for (const ev of ['animationend', 'transitionend']) root.addEventListener(ev, () => applyBoardCover(), true); // (a panel was measured while it was still dropping in)
  let coverRaf = 0;
  function applyBoardCover() {
    if (coverRaf) return;
    coverRaf = requestAnimationFrame(() => {
      coverRaf = 0;
      const cv = boardCover();
      if (!cv) return;
      const key = JSON.stringify(cv);
      if (key === ui.coverKey) return;
      ui.coverKey = key;
      ui.b3?.setViewInsets?.(cv);
      el.wrap3d.style.setProperty('--b3-cover-b', `${cv.bottomPx ?? 0}px`); // the 3D subtitle sits above it
    });
  }
  // the reaction row (app shell) scrolls on narrow phones: fade the hidden side
  if (reactBar) {
    const hintBar = () => scrollHint(reactBar);
    reactBar.addEventListener('scroll', hintBar, { passive: true });
    window.addEventListener('resize', hintBar, { passive: true });
    setTimeout(hintBar, 400);
  }
  /** Horizontal strip: fade the side that hides more content (no scrollbar hint otherwise). */
  function scrollHint(strip) {
    const more = strip.scrollWidth > strip.clientWidth + 1;
    strip.classList.toggle('fade-l', more && strip.scrollLeft > 2);
    strip.classList.toggle('fade-r', more && strip.scrollLeft + strip.clientWidth < strip.scrollWidth - 2);
  }
  queueMicrotask(() => {
    applyModeUi();
    applyHudLayout();
  });

  // ---------- interactions ----------
  el.inbox.addEventListener('click', (ev) => void stage7Click(ev.target, ev));
  root.addEventListener('click', (ev) => {
    const t = ev.target;
    if (stage7Click(t, ev)) return;
    const close = t.closest('[data-close]');
    if (close) return closeLayer(close.dataset.close);
    if (t === el.status) return closeStatus();
    if (t === el.settings) return closeSettings();
    const set = t.closest('[data-set]');
    if (set) {
      const [key, value] = set.dataset.set.split(':');
      return applySetting(key, value);
    }
    const detail = t.closest('[data-char-detail]');
    if (detail) return openStatus(detail.dataset.charDetail);
    if (t.closest('[data-el="news"]')) {
      ui.newsOpen = !ui.newsOpen;
      el.newspop.hidden = !ui.newsOpen;
      el.news.setAttribute('aria-expanded', String(ui.newsOpen));
      return;
    }
    if (ui.newsOpen && !t.closest('[data-el="newspop"]')) closeNews();
    const tab = t.closest('[data-era]');
    if (tab) {
      const i = Number(tab.dataset.era);
      const now = ui.room ? currentEraIndex(ui.room) : 0;
      if (ui.b3) {
        // loop maps: the 3D board only builds the current era's map
        ui.viewEra = null;
        if (i === now) ui.b3.focusEra(i);
        else toast('3D 말판은 지금 시대 지도만 보여요. 「기타」에서 2D 말판으로 바꾸면 다른 시대도 미리 볼 수 있어요.', 'info');
      } else ui.viewEra = i === now ? null : i;
      return render(ui.room);
    }
    const cmd = t.closest('[data-cmd]');
    if (cmd) {
      selectCommand(cmd.dataset.cmd);
      return runCommand(cmd.dataset.cmd);
    }
    const choice = t.closest('[data-choose]');
    if (choice) {
      if (el.modal.contains(choice) && performance.now() - ui.modalAt < PROMPT_GUARD_MS) return; // A5 input guard
      const p = ui.room?.turn?.pending;
      const stake = el.modal.contains(choice) && !choice.dataset.sure ? bigStake(p, p?.options?.find((o) => String(o.id) === choice.dataset.choose), { cash: byId(choice.dataset.char)?.money }) : null;
      if (stake) {
        choice.dataset.sure = '1';
        toast(`${stake.text} 한 번 더 누르면 걸어요. (${stake.sub})`, 'info');
        return;
      }
      run({ type: 'choose', characterId: choice.dataset.char, promptId: choice.dataset.prompt, optionId: choice.dataset.choose });
      return;
    }
    const pick = t.closest('[data-pick]');
    if (pick) {
      ui.bet.pick = pick.dataset.pick;
      return renderBets(ui.room);
    }
    if (t.closest('[data-bet="toggle"]')) {
      ui.betOpen = !el.bet.classList.contains('open');
      return renderBets(ui.room);
    }
    if (t.closest('[data-bet="go"]')) {
      const p = betPicks(betCfg()).find((x) => x.pick === ui.bet.pick);
      if (!p || !ui.bet.turnKey) return;
      run({ type: 'bet', characterId: ui.bet.bettor, kind: p.kind, pick: p.pick, amount: ui.bet.amount }).then((ok) => ok && toast('훈수 베팅 완료!'));
    }
  });
  // mouse: the pointed command is the selected one (like the stick on a pad)
  el.cmds.addEventListener('pointerover', (ev) => {
    if (ev.pointerType === 'mouse') selectCommand(ev.target.closest?.('[data-cmd]')?.dataset.cmd);
  });
  el.cmds.addEventListener('focusin', (ev) => selectCommand(ev.target.closest?.('[data-cmd]')?.dataset.cmd));
  // a tap beside the open corner trays closes them
  document.addEventListener('pointerdown', (ev) => {
    const t = ev.target;
    if (document.body.classList.contains('stamp-open') && !t.closest?.('#reaction-bar, [data-cmd="stamp"]')) toggleStamp(false);
    if (!el.logbox.hidden && !t.closest?.('[data-el="logbox"], [data-cmd="log"]')) toggleLog(false);
  });
  root.addEventListener('input', (ev) => {
    if (ev.target.dataset.tdMoney && ui.trade) {
      const side = ev.target.dataset.tdMoney;
      // digits only (「1e3」 / 「-5」 / 「3.5」 never reach the form)
      const digits = ev.target.value.replace(/[^0-9]/g, '').replace(/^0+(?=\d)/, '');
      if (digits !== ev.target.value) ev.target.value = digits;
      ui.trade[side].money = ev.target.value;
      refreshTradeCheck();
      return;
    }
    if ('vol' in ev.target.dataset) {
      audio.setVolume(Number(ev.target.value) / 100);
      return;
    }
    if (ev.target.dataset.bet === 'amount') {
      ui.bet.amount = Number(ev.target.value);
      const lbl = el.bet.querySelector('[data-bet="amt-label"]');
      if (lbl) lbl.textContent = won(ui.bet.amount);
      const go = el.bet.querySelector('[data-bet="go"]');
      const p = betPicks(betCfg()).find((x) => x.pick === ui.bet.pick) ?? { label: '' };
      if (go) go.textContent = `${go.textContent.startsWith('베팅 바꾸기') ? '베팅 바꾸기' : '베팅하기'} (${p.label} · ${won(ui.bet.amount)})`;
    }
  });
  root.addEventListener('change', (ev) => {
    if ('tdFrom' in ev.target.dataset && ui.trade) {
      ui.trade.fromId = ev.target.value;
      ui.trade.give.cardUid = null;
      renderTradeDlg();
      return;
    }
    if (ev.target.dataset.bet === 'bettor') {
      ui.bet.bettor = ev.target.value;
      renderBets(ui.room);
    }
  });

  /** Stage 7 clicks: hand cards, card sheet, trade / gift dialog, inbox. → true when handled. */
  function stage7Click(t, ev) {
    const cardBtn = t.closest('[data-card-uid]');
    if (cardBtn && el.hand.contains(cardBtn)) {
      openCardSheet(cardBtn.dataset.cardChar, cardBtn.dataset.cardUid);
      return true;
    }
    const handFor = t.closest('[data-hand-for]');
    if (handFor) {
      ui.handFor = handFor.dataset.handFor;
      renderHand(ui.room);
      return true;
    }
    if (el.cardsheet.contains(t)) {
      if (t === el.cardsheet || t.closest('[data-sheet-close]')) closeCardSheet();
      else if (t.closest('[data-card-target]') && ui.cardSheet) {
        const b = t.closest('[data-card-target]');
        if (!b.disabled) {
          ui.cardSheet.targetId = b.dataset.cardTarget;
          renderCardSheet();
        }
      } else if (t.closest('[data-card-value]') && ui.cardSheet) {
        const b = t.closest('[data-card-value]');
        if (!b.disabled) {
          ui.cardSheet.value = Number(b.dataset.cardValue);
          renderCardSheet();
          el.cardsheet.querySelector(`[data-card-value="${ui.cardSheet.value}"]`)?.focus({ preventScroll: true });
        }
      } else if (t.closest('[data-card-use]')) useCard();
      return true;
    }
    const tOpen = t.closest('[data-trade-open]');
    if (tOpen) {
      openTrade('trade', tOpen.dataset.tradeOpen);
      return true;
    }
    const gOpen = t.closest('[data-gift-open]');
    if (gOpen) {
      openTrade('gift', gOpen.dataset.giftOpen);
      return true;
    }
    if (el.tradedlg.contains(t)) {
      const tr = ui.trade;
      if (t === el.tradedlg || t.closest('[data-td-close]')) closeTrade();
      else if (t.closest('[data-td-send]')) sendTrade();
      else if (tr && t.closest('[data-td-kind]')) {
        const b = t.closest('[data-td-kind]');
        const side = tr[b.dataset.tdSide];
        side.kind = b.dataset.tdKind;
        if (side.kind !== 'card') side.cardUid = null;
        renderTradeDlg();
        el.tradedlg.querySelector(`[data-td-money="${b.dataset.tdSide}"]`)?.focus({ preventScroll: true });
      } else if (tr && t.closest('[data-td-card]')) {
        const b = t.closest('[data-td-card]');
        tr[b.dataset.tdSide].cardUid = b.dataset.tdCard;
        renderTradeDlg();
      }
      return true;
    }
    const acc = t.closest('[data-trade-accept], [data-trade-reject]');
    if (acc) {
      const accept = 'tradeAccept' in acc.dataset;
      const tradeId = acc.dataset.tradeAccept ?? acc.dataset.tradeReject;
      for (const b of el.inbox.querySelectorAll(`[data-trade="${CSS.escape(tradeId)}"] button`)) b.disabled = true;
      run({ type: 'respondTrade', characterId: acc.dataset.char, tradeId, accept }).then((ok) => {
        if (!ok) {
          ui.inboxKey = '';
          renderInbox(ui.room);
        } else if (!accept) toast('🤝 거래를 거절했어요.');
      });
      return true;
    }
    const cancel = t.closest('[data-trade-cancel]');
    if (cancel) {
      cancel.disabled = true;
      run({ type: 'cancelTrade', characterId: cancel.dataset.char, tradeId: cancel.dataset.tradeCancel }).then((ok) => {
        if (ok) toast('🤝 거래 제안을 취소했어요.');
        else {
          ui.inboxKey = '';
          renderInbox(ui.room);
        }
      });
      return true;
    }
    void ev;
    return false;
  }

  /** 「⏩ 빨리 감기」: other players' cut-ins (and their prompt waiting screens) → banners only (per device). */
  function setFastForward(on) {
    ui.fastForward = !!on;
    sSet(FAST_KEY, ui.fastForward ? '1' : null);
    if (ui.fastForward) {
      cutin.preempt({ keepMs: 250, keepOwn: true, onDrop: (spec) => !spec?.prompt && spec?.kind !== 'mc' && banner.show(spec) });
      if (!promptForMe() && cutin.promptId) cutin.closePrompt(); // someone else's decision: the dock shows it
    }
    applySoundUi();
    toast(ui.fastForward ? '⏩ 빨리 감기: 다른 사람 이벤트는 작은 알림으로만 보여요' : '⏩ 빨리 감기 끔');
    if (ui.room) render(ui.room);
  }

  /** 「관전 컷인」 전체 / 간단히 / 끄기 (remembered per device). */
  function setCutinMode(mode) {
    ui.cutinMode = normalizeCutinMode(mode);
    sSet(SPECTATOR_KEY, ui.cutinMode);
    sSet(CUTIN_KEY, null); // the legacy on/off switch is replaced by this setting
    if (ui.cutinMode !== 'full') cutin.clearQueue();
    if (ui.cutinMode === 'off') banner.clear();
    applySoundUi();
    toast(`🎬 관전 컷인: ${CUTIN_MODE_LABEL[ui.cutinMode]}${ui.cutinMode === 'compact' ? ' (큰 이벤트만 컷인, 나머지는 작은 알림)' : ''}`);
    if (ui.room) render(ui.room);
  }

  /** The layer on top (dialog → drawer → tray → map view) closes first. */
  function closeTop() {
    if (ui.cardSheet) closeCardSheet();
    else if (ui.trade) closeTrade();
    else if (!el.settings.hidden) closeSettings();
    else if (!el.status.hidden) closeStatus();
    else if (document.body.classList.contains('stamp-open')) toggleStamp(false);
    else if (!el.logbox.hidden) toggleLog(false);
    else if (!el.tray.hidden) toggleTray(false);
    else if (mapOn() && QUALITY_PRESETS[ui.quality]?.controls !== false) toggleMap(false);
    else return false;
    audio.ui('close');
    return true;
  }
  function closeLayer(id) {
    if (id === 'status') closeStatus();
    else if (id === 'settings') closeSettings();
    else if (id === 'log') toggleLog(false);
    else if (id === 'tray') toggleTray(false);
  }
  const dialogOpen = () => !!ui.cardSheet || !!ui.trade || !el.settings.hidden || !el.status.hidden || !el.modal.hidden;
  const KEY_CMD = { KeyC: 'cards', KeyR: 'stamp', KeyM: 'map', KeyL: 'log', KeyX: 'menu', KeyS: 'status' }; // by position: works with the Korean IME too

  // keyboard: ↑↓ (upright phones ←→) pick a command, Enter / Space runs it, Esc closes the top layer, letters = the key hints
  document.addEventListener('keydown', (ev) => {
    if (ev.defaultPrevented || ev.ctrlKey || ev.metaKey || ev.altKey) return;
    if (document.body.dataset.screen !== 'game' || ui.room?.status !== 'playing' || skillPanel.isOpen) return;
    const cut = document.body.classList.contains('cutin-open');
    if (ev.key === 'Escape') {
      if (cut && !document.body.classList.contains('stamp-open')) return;
      if (closeTop()) ev.preventDefault();
      return;
    }
    if (ev.target.closest?.('input, select, textarea, [contenteditable]')) return;
    const letter = KEY_CMD[ev.code];
    if (letter === 'stamp' && !ev.repeat) return runCommand('stamp');
    if (cut) return;
    if (letter && !ev.repeat && !dialogOpen()) return runCommand(letter);
    if (!ui.canSpin || dialogOpen() || !el.tray.hidden) return;
    const dir = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[ev.key];
    if (dir) {
      ev.preventDefault();
      return selectCommand(moveSelection(ui.cmdIds, ui.cmdSel, dir), { focus: true });
    }
    if (ev.key !== 'Enter' && ev.key !== ' ') return;
    // a focused control handles its own Enter; otherwise it runs the selected command
    const on = document.activeElement;
    if (on && on !== document.body && on.matches?.('button, a, [role="button"]') && on.getClientRects().length) return;
    ev.preventDefault();
    if (!ev.repeat) runCommand(ui.cmdSel ?? 'spin');
  });

  // ---------- main render ----------
  function render(input) {
    if (!input?.board || !input.turn) return;
    // Stage 6: everything below draws the effective look (era / job costume); `rawRoom` keeps the server view
    const raw = rawOf.get(input) ?? input;
    // after game over / a forced end, a stale "playing" view (idle callbacks, timers) never reopens a prompt (A1)
    if (ui.gameOver && raw.status === 'playing' && raw.id === ui.roomId) return;
    const room = raw === ui.rawRoom && ui.room ? ui.room : displayRoom(raw);
    ui.rawRoom = raw;
    ui.room = room;
    const cur = currentChar();
    const followKey = `${room.turn.turnNo}`;
    if (followKey !== ui.followKey) {
      ui.followKey = followKey;
      ui.viewEra = null; // new turn → follow the current character again
    }
    if (room.id !== ui.roomId) {
      ui.roomId = room.id;
      ui.hudRoom = null;
      ui.hudStepAt = null;
      ui.askKey = null;
      ui.freeAt = null;
      ui.hurry3 = false;
      ui.gameOver = false;
      // prompt ids / turn numbers start again in every room
      cutin.reset();
      ui.promptSeen = { id: null, at: 0, bannered: null };
      ui.turnChime = null;
      ui.due.clear();
      ui.seen = seenFromRoom(raw, { mine: raw.characters?.filter((c) => c.isMe).map((c) => c.id) ?? [] });
    }
    if (room.status !== 'playing') finish();
    if (room.version !== ui.lastVersion) {
      ui.lastVersion = room.version;
      ui.lastStateAt = performance.now();
      // re-render once the grace window for the matching SSE `events` has passed
      clearTimeout(ui.graceTimer);
      ui.graceTimer = setTimeout(() => ui.room && !boardBusy() && render(ui.room), 420);
    }
    // my roulette is asked for from now on: a new turn, or my last answer before it. Its events / cut-ins are still on their way →
    // 「룰렛」 waits until they have been seen (turnReady)
    const turnKey = `${room.turn.turnNo}:${room.turn.currentIndex}`;
    const askKey = myTurnWaiting() ? turnKey : null;
    if (turnKey !== ui.turnKey || askKey !== ui.askKey) {
      ui.turnKey = turnKey;
      ui.askKey = askKey;
      ui.turnAt = performance.now();
      clearTimeout(ui.turnTimer);
      ui.turnTimer = setTimeout(() => ui.room?.status === 'playing' && render(ui.room), MY_TURN_GRACE_MS + 20);
      // other players' cut-ins must not keep the button hidden (A3)
      clearTimeout(ui.catchupTimer);
      clearTimeout(ui.deadlineTimer);
      if (askKey) {
        ui.catchupTimer = setTimeout(() => catchUp('turn'), MY_TURN_CATCHUP_MS);
        const at = Number(room.turn.spinDeadlineAt);
        if (at > 0) ui.deadlineTimer = setTimeout(() => ui.room?.status === 'playing' && render(ui.room), Math.max(0, at - (Date.now() + clockOffset()) - DEADLINE_RESERVE_MS + 50));
      }
    }
    const shown = Math.min(ui.viewEra ?? currentEraIndex(room), room.board.eras.length - 1);
    if (!ui.b3 && !ui.b3Loading && !ui.b3Failed && wants3D()) ensureBoard3D();
    // my turn: the board stands still, no cut-in is open or on its way (showsDue: the era's opening …) → my commands appear and stay
    // for this roulette; only the turn deadline brings them earlier
    const now = performance.now();
    let myTurnFree = !!askKey && ui.freeAt === ui.turnAt;
    if (askKey && !myTurnFree) {
      myTurnFree = turnReady({ sinceMs: now - ui.turnAt, stateMs: now - ui.lastStateAt, board: boardBusy(), cutin: cutin.busyEvents() || showsDue() });
      if (!myTurnFree && deadlineNear(room)) {
        catchUp('deadline');
        myTurnFree = true;
      }
      if (myTurnFree) ui.freeAt = ui.turnAt;
    }
    // plate / counters / list / log follow the board step by step (boardStep): the state behind them waits until it stands still.
    // Only a board that got stuck (no step, no cut-in for HUD_HOLD_MS) gives way.
    let holdHud = !myTurnFree && !!ui.hudRoom && (boardBusy() || cutin.busyEvents() || now - ui.lastStateAt < 400);
    if (holdHud) {
      if (ui.hudStepAt == null || cutin.busyEvents()) ui.hudStepAt = now;
      const left = hudHoldLeft({ heldMs: now - ui.hudStepAt });
      clearTimeout(ui.hudTimer);
      if (left <= 0) holdHud = false;
      else ui.hudTimer = setTimeout(() => ui.room?.status === 'playing' && render(ui.room), left + 30);
    }
    if (!holdHud) {
      ui.hudStepAt = null;
      ui.hudRoom = room;
      if (!boardBusy()) ui.hurry3 = false;
    }
    const view = ui.hudRoom;
    const bgmEra = view.board.eras[currentEraIndex(view)]?.id;
    if (bgmEra) audio.setEra(bgmEra, { world: worldOf(raw) });
    preloadLayers();
    root.classList.toggle('spectator', isSpectator());
    renderTop(view);
    renderTabs(view, ui.viewEra != null ? shown : currentEraIndex(view));
    if (ui.b3) sync3D(room);
    else if (!ui.b3Loading) board2D().render(room, shown, { curId: cur?.id ?? null, preview: ui.viewEra != null });
    const holdSpin = !myTurnFree && (!!askKey || holdHud || cutin.busyEvents() || now - (ui.turnAt ?? 0) < MY_TURN_GRACE_MS);
    renderSpin(room, { hold: holdSpin });
    renderHand(room, { hold: holdSpin });
    renderBets(room, { hold: holdSpin });
    if (ui.cardSheet) renderCardSheet();
    if (ui.trade) {
      const handsKey = [ui.trade.fromId, ui.trade.toId].map((id) => (byId(id)?.cards ?? []).map((k) => k.uid).join(',')).join('|');
      if (room.status !== 'playing' || !byId(ui.trade.toId)) closeTrade();
      else if (ui.trade.handsKey != null && ui.trade.handsKey !== handsKey) {
        ui.trade.handsKey = handsKey;
        renderTradeDlg(); // a card moved → fresh card lists (the check names a card that's gone)
      } else {
        ui.trade.handsKey = handsKey;
        refreshTradeCheck();
      }
    }
    renderInbox(room);
    if (reactBar) scrollHint(reactBar);
    flushDeferred();
    renderChars(view);
    renderLog(view);
    renderModal(room);
    tickDeadlines();
  }

  // ---------- 3D board ----------
  function wants3D() {
    if (ui.pref === '2d') return false;
    if (ui.pref === '3d') return true;
    return !sGet(FALLBACK_KEY, 'session') && webglAvailable();
  }

  function applyModeUi() {
    const on = !!(ui.b3 || ui.b3Loading);
    root.classList.toggle('is3d', on);
    root.dataset.quality = ui.quality;
    document.body.classList.toggle('q-tv', ui.quality === 'tv'); // TV: bigger cut-ins (cutin.css)
    el.wrap3d.hidden = !on;
    el.scroll.hidden = on;
    if (!el.settings.hidden) renderSettings();
    applyHudLayout();
  }

  function fallback2D(message) {
    disposeBoard3D();
    ui.b3Failed = true;
    applyModeUi();
    if (ui.room) render(ui.room);
    if (message) toast(message, 'error');
  }

  /** The 2D board (tile strip + pins + SVG wheel), made when it is first shown. */
  function board2D() {
    return (ui.b2 ??= createBoard2D({
      scroll: el.scroll,
      track: el.track,
      scene: el.scene,
      pop: el.pop,
      getMeta,
      world: () => worldOf(ui.rawRoom ?? ui.room),
      colorOf,
      hooks: {
        tempo: boardSpeed,
        // (a promise = the board waits: the plate counts up before the next player takes it)
        onStep: async (e) => {
          if (e.type === 'turnStarted' && cashLeft() > 0 && !document.hidden) await new Promise((r) => setTimeout(r, cashLeft()));
          boardStep(e);
          feedback(e, false);
        },
        onSteps: showSteps,
        onHop: (i, total) => audio.hop(i, { total }),
        onRoulette: setWheel,
        onSpinDone: (e) => {
          // (the wheel's own label tells the aim) what cards / the uniform made of the number
          const n = spinNote(e);
          if (e.halved && Number.isFinite(e.steps) && e.steps !== e.value) floatOn(e.charId, `🪖 ${e.steps}칸만 이동`, 'minus');
          else if (n && !n.rush && n.icon !== '🎯') floatOn(e.charId, n.text, n.steps < e.value ? 'minus' : 'plus');
        },
        onIdle: () => ui.room?.status === 'playing' && render(ui.room),
      },
    }));
  }

  function disposeBoard3D() {
    try {
      ui.b3?.dispose();
    } catch {
      /* ignore */
    }
    if (ui.b3 && window.__board3d === ui.b3) window.__board3d = null;
    ui.b3 = null;
    ui.b3Loading = null;
    if (!el.canvas3d.isConnected) return;
    // a disposed WebGL canvas cannot get a fresh context reliably → swap in a new element
    const fresh = el.canvas3d.cloneNode(false);
    el.canvas3d.replaceWith(fresh);
    el.canvas3d = fresh;
    setWheel('hidden');
    showSteps(null);
    root.classList.remove('map-on');
  }

  function ensureBoard3D() {
    if (ui.b3 || ui.b3Loading) return ui.b3Loading;
    const auto = ui.pref !== '3d';
    ui.b3Loading = (async () => {
      applyModeUi();
      try {
        const { createBoard3D } = await import('./scene/board3d.js');
        if (!ui.b3Loading) return; // switched back to 2D meanwhile
        const b3 = createBoard3D(el.canvas3d, {
          quality: ui.quality,
          meta: getMeta(),
          hooks: {
            tempo: boardSpeed,
            onStep: (e) => feedback(e, true),
            onRouletteTap: () => spinNow(),
            onViewChange: (mode) => {
              sSet(VIEW_KEY, mode === 'overview' ? 'overview' : null);
              viewChanged(mode);
            },
            onSteps: showSteps,
            onRoulette: setWheel,
            covered: () => cutin.covers?.() ?? false,
            moneyHome: (id) => (ui.plate?.id === id ? el.now.querySelector('.plate-cash') : null)?.getBoundingClientRect() ?? null, // coins fly there
            onError: (err) => console.warn('[board3d]', err),
          },
        });
        ui.b3 = b3;
        if (sGet(VIEW_KEY) === 'overview') b3.setView('overview');
        installCutinHandlers(b3);
        b3.onIdle(() => ui.room && ui.room.status === 'playing' && render(ui.room));
        if (typeof window !== 'undefined' && params.has('debug')) window.__board3d = b3;
        applyModeUi();
        if (ui.room) render(ui.room);
        if (auto) {
          let fps = await b3.measureFps(FPS_PROBE_MS);
          // slow: 저사양 first (this session only), 2D when that is not enough either
          if (ui.b3 === b3 && ui.quality === 'high' && shouldFallback(fps, 1000, fpsMin)) {
            ui.quality = 'low';
            b3.setQuality('low');
            applyModeUi();
            fps = await b3.measureFps(FPS_PROBE_MS);
          }
          if (ui.b3 === b3 && shouldFallback(fps, 1000, fpsMin)) {
            sSet(FALLBACK_KEY, '1', 'session');
            fallback2D(`3D 화면이 느려서(${fps.toFixed(0)}fps) 2D 말판으로 바꿨어요. 「기타」에서 3D를 다시 켤 수 있어요.`);
          }
        }
      } catch (err) {
        console.warn('[board3d] init failed', err);
        fallback2D('이 기기에서는 3D 말판을 켤 수 없어 2D로 보여 드려요.');
      } finally {
        if (ui.b3Loading && !ui.b3) ui.b3Loading = null;
      }
    })();
    return ui.b3Loading;
  }

  /**
   * 3D: after the board's own animation of a cut-in-worthy event, pause the animator, show the cut-in and
   * resume on close. Also hooks hop/landing sounds.
   */
  function installCutinHandlers(b3) {
    const anim = b3.animator;
    for (const type of CUTIN_TYPES) {
      const orig = anim.getHandler(type);
      anim.setHandler(type, async (e, ctx) => {
        if (type === 'landed' && !ctx.instant) audio.land(tileKey(e), { tone: e.tone });
        if (type === 'promptResolved') feedback(e, true);
        if (orig) await orig(e, ctx);
        const g = ui.cutinGroups.get(e);
        if (!g) return;
        ui.cutinGroups.delete(e);
        ui.due.delete(g);
        if (!cutinsOn() || ui.b3 !== b3 || ui.gameOver) return;
        // a board that catches up: my own cut-ins still play, others' become banners
        const quick = ctx.instant || ctx.speed >= QUICK_TURNS;
        if (ctx.instant) {
          if (!document.hidden) presentGroup(g, { quick });
          return;
        }
        // policy decides at play time (my prompt may have arrived meanwhile → banner, no pause)
        const kind = classifyGroup(g, policyCtx({ quick }));
        if (kind !== 'full') {
          // 'defer' (Stage 7 lotto / holiday result under my prompt) is queued by presentGroup
          presentGroup(g, { quick });
          return;
        }
        anim.pause();
        showGroup(g).finally(() => anim.resume());
      });
    }
    // Stage 5.6: MC corner lines + mascot reactions once the event's own animation has played
    for (const type of MC_CORNER_TYPES) {
      const orig = anim.getHandler(type);
      anim.setHandler(type, async (e, ctx) => {
        if (!ctx.instant && e?.mc?.length && mcOn()) b3.mascotReact?.(e.mcWeight === 'big' ? 'spin' : 'hop');
        if (orig) await orig(e, ctx);
        if (ui.mcCornerEvents.has(e)) {
          ui.mcCornerEvents.delete(e);
          if (!ctx.instant) mcFeedback(e);
        }
      });
    }
    // the HUD shows what the board has played so far
    for (const type of HUD_STEP_TYPES) {
      const orig = anim.getHandler(type);
      anim.setHandler(type, async (e, ctx) => {
        if (type === 'turnStarted' && !ctx.instant && cashLeft() > 0) await ctx.sleep(cashLeft());
        if (type !== 'moved') boardStep(e);
        await orig?.(e, ctx);
        if (type === 'moved') boardStep(e);
      });
    }
  }

  function setBoardMode(mode, { explicit = false } = {}) {
    if (explicit) {
      ui.pref = mode;
      sSet(MODE_KEY, mode);
      if (mode === '3d') sSet(FALLBACK_KEY, null, 'session');
    }
    if (mode === '2d') {
      disposeBoard3D();
      applyModeUi();
      if (ui.room) render(ui.room);
    } else {
      ui.b3Failed = false;
      ensureBoard3D();
    }
  }

  function sync3D(room) {
    const b3 = ui.b3;
    const cur = currentChar();
    // loop maps: only the shared era's loop; the server's `boardKey` (every view carries it) saves a JSON key per render
    b3.setBoard(room.board, { eraIndex: currentEraIndex(room), key: typeof room.boardKey === 'string' ? `k:${room.boardKey}` : undefined, world: worldOf(ui.rawRoom ?? room) });
    // the era's last rounds: build the next era's map in idle time so the transition is a swap (no hitch)
    const clock = eraClock(room);
    if (!clock.race && clock.left != null && clock.left <= 1 && clock.index + 1 < clock.count) b3.prepareEra?.(clock.index + 1);
    // Stage 7: roulette modifiers ride on the pin's name tag (「✂️−3」「⚡+2」)
    // Stage 8: 💍 / 👶n / 🏠 ride on it too (no extra draw calls: the name tag is one sprite); loop maps: 찬스 버프 icon
    b3.setCharacters(
      chars().map((c) => {
        const badge = [...spinModBadges(c.spinMods).map((b) => b.text), familyTagBadge(c), c.chanceBuff?.icon ?? ''].filter(Boolean).join(' ');
        return { ...c, color: colorOf(c), ...(badge ? { tagBadge: badge } : null) };
      }),
    );
    // the HUD says whose turn it is (plate, wait card); the wheel waits on screen only for my own roulette
    const canSpin = !!cur?.isMe && room.turn.phase === 'awaitSpin' && !room.turn.pending;
    b3.setCurrent(cur?.id ?? null, { mine: !!cur?.isMe, subtitle: '', rouletteIdle: canSpin, rouletteTappable: canSpin, limit: rollConstraint(cur?.spinMods) });
    b3.setMascots?.(mcOn());
    applyBoardCover();
  }

  // ---------- engine events → feedback ----------
  /** Small result text that rises from the plate (the acting character) or its row / pin of the list. */
  function floatOn(charId, text, kind) {
    const c = byId(charId);
    if (c) floats.show(c, text, kind);
  }

  function onEvents(payload) {
    const events = payload?.events ?? [];
    // Stage 9: 👑 MVP decided (finished room → the result screen)
    if (events.some((e) => e.type === 'mvpDecided')) resultScreen.onEvents(events);
    // Stage 7: trade offers are not board events → notify the receiver right away (the inbox has the buttons)
    for (const e of events) {
      if (e.type !== 'tradeOffered') continue;
      const to = byId(e.toId);
      if (to?.isMe && !byId(e.fromId)?.isMe) {
        audio.play('pop'); // the offer itself pops up in the inbox (hidden behind a sheet of mine: say so)
        if (ui.cardSheet || ui.trade || !el.settings.hidden || !el.status.hidden) toast(`🤝 ${josa(byId(e.fromId)?.name ?? '상대', '이/가')} 거래를 제안했어요!`, 'info');
      }
      ui.inboxKey = '';
    }
    const go = events.find((e) => e.type === 'gameOver');
    if (go) {
      ui.gameOverLine = go.line ?? null;
      if (ui.finale) ui.finale.arrived();
      else finish(); // forced end: straight to the MC result intro, no more spectator cut-ins / banners
    }
    // gameOver is shown as the result screen's intro instead of a board cut-in; one turn's events of another
    // character merge into a single cut-in (e.g. landing + era change)
    const groups = cutinsOn() && !ui.gameOver ? mergeGroups(planCutins(events).filter((g) => g.anchor.type !== 'gameOver'), { mine: myIds() }) : [];
    // repeated shows of other players (2nd+ entrant of an era, 2nd+ wedding) → banners in 「간단히」
    if (!ui.seen && ui.rawRoom) ui.seen = seenFromRoom(ui.rawRoom, { mine: myIds() });
    if (ui.seen) markRepeats(groups, ui.seen, { mine: myIds() });
    timeoutToasts(events);
    for (const s of cutinsOn() && !ui.gameOver ? paydaySlips(events, { meta: getMeta() }) : []) {
      if (ui.cutinMode === 'off' && !byId(s.charId)?.isMe) continue;
      ui.slips.set(s.at, s);
      for (const e of s.covered) ui.slipped.add(e);
    }
    // Stage 5.6 MCs: game start → studio cut-in; lines not shown inside a cut-in → board corner booth
    const covered = new Set(groups.flatMap((g) => g.mcEvents ?? []));
    const start = events.find((e) => e.type === 'gameStarted' && e.mc?.length);
    const corner = events.filter((e) => e.mc?.length && e.type !== 'gameStarted' && e.type !== 'gameOver' && !covered.has(e));
    const hidden = typeof document !== 'undefined' && document.hidden;
    if (start && mcOn() && !hidden) {
      if (cutinsOn() && start.mcStudio) cutin.show(studioSpecFor(start.mc, start), { own: true }); // the shared opening: never pre-empted by my first turn
      else mcFeedback(start);
      ui.b3?.mascotReact?.('spin');
    }
    const mineDue = groups.filter((g) => involvesMe(g, myIds()) && !isBannerGroup(g));
    if (ui.b3) {
      // the merged cut-in plays after the last merged anchor's board animation
      for (const g of groups) ui.cutinGroups.set(g.anchors?.at(-1) ?? g.anchor, g);
      if (!hidden) for (const g of mineDue) ui.due.add(g);
      for (const e of corner) ui.mcCornerEvents.add(e);
      if (go && ui.finale && ui.b3.isBusy()) {
        // turns the board has not shown yet play instantly, the last one of the game at normal speed
        const b3 = ui.b3;
        b3.animator.rush();
        b3.animator.whenIdle().then(() => ui.b3 === b3 && b3.playEvents(events));
      } else {
        ui.b3.playEvents(events);
        const at = ui.room; // the state that came with this batch
        ui.b3.animator.enqueue(() => boardDone(at), { label: 'hud' });
      }
      return;
    }
    const after = () => {
      for (const g of mineDue) ui.due.delete(g);
      if (hidden || ui.gameOver) return;
      for (const g of groups) presentGroup(g); // full / banner / skip (spectator backlog capped by policy)
      for (const e of corner) mcFeedback(e);
    };
    if (ui.b3Loading || ui.gameOver) {
      for (const e of events) feedback(e, false);
      after();
    } else {
      for (const g of mineDue) ui.due.add(g);
      const at = ui.room;
      board2D()
        .playEvents(events) // wheel → walk → the cut-ins
        .then(() => {
          boardDone(at);
          after();
        });
    }
  }

  /** The turn timer runs out soon (≤ DEADLINE_RESERVE_MS): my spin button is shown whatever still plays. */
  function deadlineNear(room) {
    const at = Number(room?.turn?.spinDeadlineAt);
    return Number.isFinite(at) && at > 0 && at - (Date.now() + clockOffset()) < DEADLINE_RESERVE_MS;
  }

  /**
   * My roulette is waiting (A3): other players' queued cut-ins become banners, the one on screen closes soon; the board finishes the
   * turns before mine at its own speed (boardSpeed). `deadline`: my own cut-ins go too and the board plays the rest at once.
   */
  function catchUp(reason) {
    if (!myTurnWaiting() || ui.gameOver) return;
    const mark = `${ui.turnKey}|${ui.turnAt}|${reason}`;
    if (ui.caughtUp === mark) return; // once per turn and reason (render calls this)
    ui.caughtUp = mark;
    const own = reason !== 'deadline';
    cutin.preempt({
      keepMs: 700,
      keepOwn: own,
      onDrop: (spec) => {
        if (!spec?.prompt && spec?.kind !== 'mc') banner.show(spec);
      },
    });
    if (!own) rushBoard();
    setTimeout(() => ui.room?.status === 'playing' && render(ui.room), 0);
  }
  /** Play the board's backlog instantly (the turn deadline is close). */
  function rushBoard() {
    if (!myTurnWaiting() || ui.gameOver) return;
    ui.b3?.animator?.rush?.();
    ui.b2?.rush();
    clearTimeout(ui.catchupRender);
    ui.catchupRender = setTimeout(() => ui.room?.status === 'playing' && render(ui.room), 1700);
  }

  /** My prompt ran out of time: 「⏰ 시간 초과 — ○○(으)로 처리됐어요」 (once per prompt, A5). */
  function timeoutToasts(events) {
    const done = new Set();
    for (const e of events) {
      if (e.type !== 'chose' || !e.timedOut || done.has(e.promptId) || !byId(e.charId)?.isMe) continue;
      done.add(e.promptId);
      const p = ui.lastPending?.promptId === e.promptId ? ui.lastPending : null;
      const o = p?.options?.find((x) => x.id === e.optionId);
      const label = o ? optionLabel(o).trim() || o.id : '';
      toast(label ? `⏰ 시간 초과 — ${josa(label, '으로/로')} 처리됐어요` : '⏰ 시간 초과 — 기본 선택으로 처리됐어요');
    }
  }

  /** Game over / finished room: drop every pending cut-in, banner and MC line; controls are locked. */
  function finish() {
    if (ui.gameOver || ui.finale) return; // finale(): the last events are still playing, it calls finish() itself
    ui.gameOver = true;
    if (ui.hurry) audio.setHurry((ui.hurry = false));
    teardown();
    ui.b2?.rush();
    // 3D: the backlog plays instantly (no two-turns-old replay after a forced end) and the result screen follows
    // within ~FINISH_BOARD_MS (A8)
    if (ui.b3) {
      const anim = ui.b3.animator;
      anim.rush?.();
      anim.resume();
      clearTimeout(ui.finishTimer);
      ui.finishTimer = setTimeout(() => {
        anim.clear();
        anim.resume();
      }, FINISH_BOARD_MS);
    }
  }

  /**
   * Natural end of the game: the controls lock, but the last roll, the drive and the GOAL cut-in play like any other turn (the
   * `gameOver` batch follows its state: ≤ `graceMs`; a backlog of earlier turns is rushed); then finish(). Resolves when the result
   * show may open, `maxMs` at the latest.
   */
  async function finale({ graceMs = 1500, maxMs = 13000 } = {}) {
    if (ui.gameOver || ui.finale) return;
    const t0 = performance.now();
    const sleep = (ms) => new Promise((r) => setTimeout(r, Math.max(0, ms)));
    let arrived;
    const batch = new Promise((r) => (arrived = r));
    const f = (ui.finale = { arrived: () => arrived(true) });
    teardown();
    if (await Promise.race([batch, sleep(graceMs)])) {
      const left = () => maxMs - (performance.now() - t0);
      // quiet twice in a row: a cut-in opens a moment after its board step
      for (let quiet = 0; quiet < 2 && left() > 0 && ui.finale === f; ) {
        const busy = boardBusy() || cutin.busy();
        quiet = busy ? 0 : quiet + 1;
        if (busy) await gameApi.whenIdle({ maxMs: left() });
        else await sleep(Math.min(200, left()));
      }
    }
    if (ui.finale !== f) return; // the room was left meanwhile
    ui.finale = null;
    finish();
  }

  /**
   * Close everything the game screen put on top of the page: cut-ins (event + prompt), banners, the MC corner, the
   * decision sheet, card sheet, trade dialog, status / settings sheets, tray, drawer, inbox; controls locked. Used by `finish()` (game
   * over, forced end: A1) and by the app when leaving a room / the room is deleted (A6).
   */
  function teardown() {
    for (const t of ['promptTimer', 'modalTimer', 'promptCloseTimer', 'catchupTimer', 'catchupRender', 'deadlineTimer', 'turnTimer', 'graceTimer']) clearTimeout(ui[t]);
    ui.promptCloseTimer = null;
    ui.due.clear();
    cutin.hide();
    banner.clear();
    mcCorner.clear();
    skillPanel.close();
    duelPanel.close();
    el.spin.hidden = true;
    el.spin.disabled = true;
    el.dock.classList.remove('can-spin');
    document.body.classList.remove('spin-docked');
    el.cmds.hidden = true;
    ui.canSpin = false;
    ui.cmdIds = [];
    el.bet.hidden = true;
    el.modal.hidden = true;
    ui.modalKey = null;
    el.pop.hidden = true;
    toggleTray(false);
    toggleStamp(false);
    toggleLog(false);
    closeStatus();
    closeSettings();
    setHtml(el.keys, '');
    showSteps(null);
    closeCardSheet();
    closeTrade();
    el.inbox.hidden = true;
    ui.inboxKey = '';
    document.body.classList.remove('has-inbox');
    ui.deferred.length = 0;
  }

  /** Per-event feedback (toasts / side-panel floats); in 3D it is called by the animator in sync. */
  function feedback(e, in3d) {
    const c = e.charId ? byId(e.charId) : null;
    const slip = ui.slips.get(e);
    if (slip) banner.show({ key: `payday:${slip.charId}`, tone: 'good', cast: [{ char: byId(slip.charId) ?? { id: slip.charId, name: '' } }], slip }, { ms: c?.isMe ? SLIP_MS : SLIP_MS * 0.75 });
    const told = ui.slipped.has(e); // the payday strip says it
    if (!in3d && e.type === 'spun') audio.rouletteTicks(1500);
    else if (!in3d && e.type === 'landed') audio.land(tileKey(e), { tone: e.tone });
    else if (e.type !== 'moved') audio.playEvent(e);
    {
      switch (e.type) {
        case 'spun':
          if (e.auto) toast(`⏰ 시간 초과! ${c?.name ?? ''}의 룰렛을 자동으로 돌렸어요.`);
          break; // the number and what the cards made of it: once the wheel has stopped (3D: over the piece, 2D: onSpinDone)
        case 'moneyChanged':
          if (told || (in3d && ui.layout.mode !== 'wide' && ui.plate?.id === e.charId)) break; // the big number stands over the piece, the coins fly to the plate
          floatOn(e.charId, moneyFloat(e, { won, meta: getMeta(), short: ui.layout.mode !== 'wide' || ui.plate?.id !== e.charId }), e.delta > 0 ? 'plus' : 'minus');
          break;
        case 'eraChanged':
          if (c?.isMe && !in3d && !cutinsOn() && !ui.transitionToast) toast(`🌱 ${c.name}: ${e.eraName} 시대 시작!`);
          break;
        // ---------- loop maps ----------
        case 'moved': {
          const note = e.halted === 'salary' ? null : haltNote(e); // the 월급날 strip opens anyway
          if (note && !ui.b3) floatOn(e.charId, note.text, note.kind); // the 3D board pops it over the piece
          break;
        }
        case 'eraTransition': {
          const name = ui.room?.board?.eras?.find((x) => x.id === e.toEraId)?.name ?? e.toEraName ?? '';
          ui.lastScrollKey = null;
          ui.viewEra = null;
          if (!cutinsOn()) {
            ui.transitionToast = true;
            setTimeout(() => (ui.transitionToast = false), 1500);
            toast(`🗺️ 모두 함께 ${name} 시대로!${Number(e.turns) > 0 ? ` (${Number(e.turns)}턴)` : ' 🏁 골인 경쟁!'}`);
          }
          break;
        }
        case 'chanceBuff':
          if (e.buff) floatOn(e.charId, `${buffText(e.buff)}${e.action === 'expired' ? ' 끝' : ''}`, e.action === 'expired' ? 'info' : 'plus');
          break;
        case 'routeChosen': {
          const r = routes()[e.route];
          if (!cutinsOn() || ui.cutinMode === 'off') toast(`${r?.icon ?? ''} ${c?.name ?? ''} → ${r?.name ?? e.route} 루트`);
          break;
        }
        case 'finished':
          if (!in3d && !cutinsOn()) toast(e.retired === 'late' ? `⏰ 노년 마감 — ${c?.name ?? ''} ${e.place}등으로 은퇴` : e.retired === 'early' ? `🏖️ ${c?.name ?? ''} 조기 은퇴 (${e.place}등)` : e.retired === 'bust' ? `🌾 ${c?.name ?? ''} 빈곤 농장행…` : `🏁 ${c?.name ?? ''} ${e.place}등 골인!`);
          break;
        case 'betResolved':
          for (const r of e.results) {
            const b = byId(r.charId);
            if (b?.isMe) toast(`${r.won ? '🤑 훈수 적중!' : '😅 훈수 꽝…'} ${b.name} ${r.delta > 0 ? '+' : ''}${won(r.delta)}`, 'info'); // a lost bet is news, not an error (A16)
          }
          break;
        case 'bonusSpin':
          floatOn(e.charId, `🎰 ${e.value}`, 'plus');
          break;
        // ---------- Stage 6 ----------
        case 'statChanged': {
          const info = STAT_INFO[e.stat];
          if (info && e.delta && !told) floatOn(e.charId, statFloat(e, info, { short: ui.layout.mode !== 'wide' || ui.plate?.id !== e.charId }), e.delta > 0 ? 'plus stat' : 'minus stat'); // 「🎁 답례 ✨매력 +1」
          break;
        }
        case 'salary':
          if (!told) floatOn(e.charId, e.pocket ? '💵 용돈날!' : '💵 월급날!', 'plus');
          break;
        case 'newsFlash':
          noteNews(e);
          flashNews(e);
          if (ui.room) renderNews(ui.room, ui.room.board?.eras?.[currentEraIndex(ui.room)]?.id);
          break;
        case 'jobChanged':
        case 'rankUp':
        case 'hiddenJobUnlocked':
        case 'injured':
        case 'militaryStart':
        case 'militaryEnd':
        case 'educationChanged':
          if (!cutinsOn() || (!c?.isMe && ui.cutinMode === 'off')) toast(stage6Toast(e, c));
          break;
        case 'gameOver':
          if (!cutinsOn()) toast('🏆 게임 종료! 결과 발표'); // else the result intro cut-in announces it
          break;
        // ---------- Stage 7 ----------
        case 'cardLost': {
          const lost = cardLostInfo(e, getMeta());
          // a 로또 복권 / 쿠지 응모권 spent in the era-opening draw: silent (the draw's rank / prize floats say it)
          if (lost.quiet) break;
          floatOn(e.charId, lost.text, e.reason === 'healed' ? 'plus' : 'minus');
          if (c?.isMe && e.reason === 'discarded') toast(`🗑️ ${c.name}: 손패가 가득 차서 ${lost.info.icon} ${withCardWord(lost.info.name)}를 버렸어요`, 'info');
          else if (c?.isMe && !cutinsOn()) toast(`${c.name}: ${lost.text}`, 'info');
          break;
        }
        case 'cardGained': {
          const info = cardInfo(e.cardId, getMeta());
          floatOn(e.charId, info.kind === 'status' ? '🤕 부상 카드' : `🃏 ${info.name}`, info.kind === 'status' ? 'minus' : 'plus');
          // (a 토벌 defeat already said 🤕 부상 in its own toast)
          const huntHurt = info.kind === 'status' && ui.huntHurt?.charId === e.charId && Date.now() - ui.huntHurt.at < 3000;
          if (c?.isMe && !huntHurt && (!cutinsOn() || e.source === 'gift' || e.source === 'trade')) toast(`🃏 ${c.name}: ${info.icon} ${withCardWord(info.name)}를 얻었어요!`);
          break;
        }
        case 'cardUsed': {
          const info = cardInfo(e.cardId, getMeta());
          if (e.targetId) {
            floatOn(e.targetId, `💢 ${info.name}`, 'minus');
            const tgt = byId(e.targetId);
            if (tgt?.isMe && (!cutinsOn() || ui.cutinMode === 'off')) toast(`💢 ${josa(c?.name ?? '누군가', '이/가')} ${tgt.name}에게 「${info.name}」${/카드$/.test(info.name) ? '' : ' 카드'}를 썼어요!`, 'error');
          } else floatOn(e.charId, `${info.icon} ${info.name}${Number(e.value) > 0 ? ` ${e.value}칸` : ''}`, 'plus');
          break;
        }
        case 'cardBlocked':
          floatOn(e.targetId ?? e.charId, '🛡️ 방어!', 'plus');
          if (!cutinsOn()) toast(`🛡️ ${byId(e.targetId)?.name ?? ''}: 뒤통수를 막아 냈어요!`);
          break;
        case 'itemBought': {
          const info = itemInfo(e.itemId, getMeta());
          floatOn(e.charId, `🛍️ ${info.name}`, 'plus');
          if (!cutinsOn() && c?.isMe) toast(`🛍️ ${c.name}: ${info.icon} ${info.name} 구매!`);
          break;
        }
        case 'gift': {
          const what = Number(e.money) > 0 ? won(e.money) : e.cardId ? cardInfo(e.cardId, getMeta()).name : '';
          floatOn(e.toId, `🎁 ${what}`, 'plus');
          if (byId(e.toId)?.isMe && !byId(e.fromId)?.isMe) toast(`🎁 ${byId(e.fromId)?.name ?? ''} → ${byId(e.toId)?.name ?? ''}: ${what} 선물!`);
          break;
        }
        case 'tradeResolved': {
          if (e.status === 'accepted') {
            floatOn(e.fromId, '🤝 거래 성사', 'plus');
            floatOn(e.toId, '🤝 거래 성사', 'plus');
          }
          const from = byId(e.fromId);
          if (from?.isMe && e.status !== 'accepted') toast(`🤝 ${josa(byId(e.toId)?.name ?? '상대', '과/와')}의 거래가 ${TRADE_STATUS[e.status] ?? '끝'}됐어요.`, 'info');
          else if ((from?.isMe || byId(e.toId)?.isMe) && e.status === 'accepted') toast('🤝 거래 성사!');
          ui.inboxKey = '';
          break;
        }
        case 'holidayStarted':
          if (!cutinsOn()) toast(`${holidayTitle(e.kind)} 시작!`);
          break;
        case 'lottoDraw':
          if (isKujiDraw(e)) {
            // 세계 설정: 쿠지 뽑기 — a float per holder, a toast for my tickets when cut-ins are off
            const rows = kujiRows(e, { characters: chars(), meta: getMeta(), won });
            for (const r of rows) floatOn(r.charId, `${r.icon} ${r.label}`, r.won ? 'plus' : 'info');
            const mineRows = rows.filter((r) => r.char?.isMe);
            if (!cutinsOn() || (ui.cutinMode === 'off' && mineRows.length)) toast(mineRows.length ? `🎟️ 쿠지 뽑기: ${mineRows.map((r) => `${r.name} ${r.label}${r.won ? ` (${r.title})` : ''}`).join(', ')}` : '🎟️ 쿠지 뽑기가 열렸어요!');
            break;
          }
          if (!cutinsOn()) {
            const hit = (e.entries ?? []).filter((x) => Number(x.prize) > 0 && byId(x.charId)?.isMe);
            toast(hit.length ? `🎱 로또 당첨! ${hit.map((x) => `${byId(x.charId)?.name ?? ''} ${won(x.prize)}`).join(', ')}` : `🎱 전국 로또 추첨: ${(e.numbers ?? []).join(', ')}`);
          }
          break;
        // ---------- Stage 8 ----------
        case 'met':
        case 'dated':
        case 'proposed':
        case 'married':
        case 'childBorn':
        case 'childGrew':
        case 'houseBought': {
          const t = stage8Float(e);
          if (t) floatOn(e.charId, t.text, t.kind);
          if (c?.isMe && (!cutinsOn() || (e.type === 'dated' && ui.cutinMode === 'off'))) toast(stage8Toast(e, c));
          else if (!c?.isMe && ui.cutinMode === 'off' && ['married', 'childBorn', 'houseBought'].includes(e.type)) toast(stage8Toast(e, c));
          break;
        }
        case 'allowance':
          if (!told) floatOn(e.charId, `💌 펫 광고 수입 +${won(Number(e.amount) || 0)}`, 'plus');
          break;
        case 'houseSold':
          floatOn(e.charId, `🔁 ${getMeta()?.houses?.texts?.tradeIn ?? '보상판매'}${Number(e.amount ?? e.price) ? ` +${won(Number(e.amount ?? e.price))}` : ''}`, 'plus');
          break;
        case 'schoolMeet':
          for (const pr of e.pairs ?? []) floatOn(pr.charId, `💘 ${pr.partner?.name ?? ''}`, 'plus');
          if (!cutinsOn()) toast('🏫 고등학교에서 운명의 첫 만남!');
          break;
        // ---------- Stage 9 ----------
        case 'submapEntered': {
          const info = submapInfo(submapOf(e), getMeta());
          floatOn(e.charId, `${info.icon} ${info.name}`, 'plus');
          if (c?.isMe && !cutinsOn()) toast(`${info.icon} ${c.name}: ${info.name} 도착!`);
          break;
        }
        case 'submapResult': {
          const info = submapInfo(submapOf(e), getMeta());
          const ok = submapSuccess(e);
          const amt = Number(e.amount);
          floatOn(e.charId, `${info.icon} ${amt ? `${amt > 0 ? '+' : ''}${won(amt)}` : ok === false ? '꽝' : ok ? '성공!' : info.name}`, ok === false || amt < 0 ? 'minus' : 'plus');
          if (c?.isMe && !cutinsOn()) toast(`${info.icon} ${c.name}: ${info.name} ${ok === false ? '결과는 꽝…' : ok ? '대성공!' : '다녀왔어요'}`);
          break;
        }
        case 'treasureFound': {
          const t = { ...treasureInfo(e.treasureId, getMeta()), ...(e.name ? { name: e.name, icon: e.icon ?? '✍️' } : null) }; // a friend's souvenir has its own name
          floatOn(e.charId, `💎 ${t.name}`, 'plus');
          if (c?.isMe && !e.quiet && (!cutinsOn() || ui.cutinMode === 'off')) toast(`💎 ${c.name}: ${t.icon} ${t.name} 발견! 감정은 게임이 끝나면…`);
          break;
        }
        // ---------- 세계 설정 (🐹 치이카와 모드) ----------
        case 'promptResolved':
          if (e.kind === 'hunt' && e.result === 'run' && (!cutinsOn() || ui.cutinMode === 'off')) floatOn(e.charId, '🏃 도망!', 'info');
          if (e.kind === 'island' && e.result === 'pass') floatOn(e.charId, '🍵 욕심 버리기', 'info');
          if (e.kind === 'contest' && e.result === 'watch') floatOn(e.charId, '👀 대회 구경', 'info');
          if (e.kind === 'auction' && e.result === 'leave') floatOn(e.charId, '🚶 경매 구경', 'info');
          break;
        // ---------- 노년 역전 ----------
        case 'islandResult': {
          const o = islandOutcome(e);
          floatOn(e.charId, o.retire ? `🏖️ 조기 은퇴 ${o.place ?? ''}등` : o.jackpot ? `💥 대박! +${won(o.amount)}` : o.bust ? '🌾 쪽박…' : o.win ? `🎯 적중 +${won(o.amount)}` : `💸 꽝 ${won(o.amount)}`, o.win || o.retire ? 'plus' : 'minus');
          if (c?.isMe && (!cutinsOn() || ui.cutinMode === 'off')) toast(o.retire ? `🏖️ ${c.name}: 조기 은퇴! ${o.place ?? ''}등` : o.jackpot ? `💥 ${c.name}: 한방역전섬 대박!!! ${o.roll} 적중 → +${won(o.amount)}` : o.bust ? `🌾 ${c.name}: 쪽박… 전 재산을 잃고 빈곤 농장으로` : o.win ? `🎯 ${c.name}: 적중! +${won(o.amount)}` : `💸 ${c.name}: ${o.covers.join('·')}을 골랐지만 ${o.roll}… ${won(o.amount)}`, o.win || o.retire ? 'info' : 'error');
          break;
        }
        case 'contestResult': {
          const o = contestOutcome(e, { meta: getMeta() });
          floatOn(e.charId, `${o.icon} ${o.theme.name} ${o.label}${o.prize ? ` +${won(o.prize)}` : ''}`, o.place ? 'plus' : 'info');
          if (c?.isMe && (!cutinsOn() || ui.cutinMode === 'off')) toast(`${o.icon} ${c.name}: 「${o.theme.name}」 ${o.label}${o.prize ? `! 상금 +${won(o.prize)}` : '…'}`);
          break;
        }
        case 'auctionResult': {
          const o = auctionOutcome(e, { meta: getMeta() });
          floatOn(e.charId, o.fake ? `💥 ${o.name} 가짜!` : `🔨 ×${o.mult} +${won(o.amount)}`, o.cheap ? 'info' : 'plus');
          if (c?.isMe && (!cutinsOn() || ui.cutinMode === 'off')) toast(o.fake ? `💥 ${c.name}: ${o.name}… 가짜였어요!` : `🔨 ${c.name}: ${o.icon} ${o.name} 낙찰 ×${o.mult} → +${won(o.amount)}`);
          break;
        }
        case 'seniorItem': {
          const t = seniorItemText(e, { meta: getMeta(), won });
          floatOn(e.charId, t.text, t.kind);
          if (c?.isMe && (!cutinsOn() || ui.cutinMode === 'off')) toast(`👴 ${c.name}: ${t.text}`);
          break;
        }
        case 'huntResult': {
          const h = huntOutcome(e, { meta: getMeta() });
          floatOn(e.charId, h.win ? '⚔️ 토벌 성공!' : '💥 토벌 실패…', h.win ? 'plus' : 'minus');
          if (h.injured) {
            floatOn(e.charId, `🤕 ${h.injured}턴`, 'minus');
            ui.huntHurt = { charId: e.charId, at: Date.now() };
          }
          if (c?.isMe && (!cutinsOn() || ui.cutinMode === 'off')) toast(h.win ? `⚔️ ${c.name}: ${h.monster.icon} ${h.monster.name} 토벌 성공!${h.amount ? ` +${won(h.amount)}` : ''}` : `💥 ${c.name}: ${h.monster.icon} ${h.monster.name} 토벌 실패…${h.injured ? ` 🤕 부상 ${h.injured}턴` : ''}`, h.win ? 'info' : 'error');
          break;
        }
        case 'weedResult': {
          const w = weedOutcome(e);
          floatOn(e.charId, w.action === 'exam' ? (w.pass ? `📝 ${w.grade} 합격!` : `📝 ${weedGrade(w.target)} 불합격`) : `🌿 풀뽑기${w.amount ? ` +${won(w.amount)}` : ''}`, w.pass === false ? 'info' : 'plus');
          if (c?.isMe && w.action === 'exam' && (!cutinsOn() || ui.cutinMode === 'off' || w.payday)) toast(w.pass ? `📝 ${c.name}: 풀뽑기 ${w.grade} 검정 합격!${w.payday ? ' (일하면서)' : ''}` : `📝 ${c.name}: 풀뽑기 ${weedGrade(w.target)} 검정 불합격…`);
          break;
        }
        case 'houseValueChanged': {
          const mk = marketInfo(e);
          if (mk && (!cutinsOn() || ui.cutinMode === 'off')) toast(`🏠 부동산 ${mk.text}`, mk.dir === 'down' ? 'error' : 'info');
          break;
        }
        default: {
          // 원작 비교 추가분 (ui/hudNotes.js): small texts beside the character(s); a toast when no cut-in tells it
          if (told) break;
          const n = contentFeedback(e, { characters: chars(), meta: getMeta(), won });
          for (const f of n?.floats ?? []) floatOn(f.charId, f.text, f.kind);
          if (n?.toast && (n.always || !cutinsOn() || (ui.cutinMode === 'off' && n.mine))) toast(n.toast, 'info');
          break;
        }
      }
    }
  }

  /** Stage 8 side-list floats. */
  function stage8Float(e) {
    switch (e.type) {
      case 'met':
        return { text: `💘 ${e.partner?.name ?? '새 친구'}`, kind: 'plus' };
      case 'dated':
        return { text: '💑 같이 놀기', kind: 'plus' };
      case 'proposed':
        return e.success ? { text: '🏡 「같이 살자!」 성공!', kind: 'plus' } : { text: '💔 아직은 이르대요…', kind: 'minus' };
      case 'married':
        return { text: '🎉 단짝 동거!', kind: 'plus' };
      case 'childBorn':
        return { text: `🐣 ${e.child?.name ?? '반려동물'} 입양`, kind: 'plus' };
      case 'childGrew':
        return { text: `${CHILD_GROW[e.kind] ? `${CHILD_GROW[e.kind].icon} ${CHILD_GROW[e.kind].label}` : '🐾 성장'}`, kind: Number(e.amount) < 0 ? 'minus' : 'plus' };
      case 'houseBought':
        return { text: `🏠 ${houseInfo(e.houseId, getMeta())?.name ?? '집'}`, kind: 'plus' };
      default:
        return null;
    }
  }

  function stage8Toast(e, c) {
    const name = c?.name ?? '';
    switch (e.type) {
      case 'met':
        return `💘 ${name}: ${josa(e.partner?.name ?? '새 친구', '과/와')} 친구가 됐어요!`;
      case 'dated':
        return `💑 ${name}, 단짝 후보와 같이 놀아요!`;
      case 'proposed':
        return e.success ? `🏡 ${name}의 「같이 살자!」 제안 성공!` : `💔 ${name}의 「같이 살자!」 제안 실패…`;
      case 'married':
        return `🎉 ${name} 단짝 동거! 집들이 선물 ${won(Number(e.total) || 0)}`;
      case 'childBorn':
        return `🐣 ${name}네 반려동물 ${e.child?.name ?? ''} 입양!`;
      case 'childGrew':
        return `${stage8Float(e)?.text ?? '🐾'} — ${name}네 반려동물`;
      case 'houseBought':
        return `🏠 ${name}: ${houseInfo(e.houseId, getMeta())?.name ?? '집'} 구매!`;
      default:
        return '';
    }
  }

  function stage6Toast(e, c) {
    const name = c?.name ?? '';
    const info = e.jobId ? jobInfo(e.jobId, getMeta()?.jobs) : null;
    const job = info ? `${info.icon} ${info.name}` : '';
    switch (e.type) {
      case 'jobChanged':
        return `💼 ${name} → ${job || '새 직업'}`;
      case 'rankUp':
        return `🎉 ${name} 승진! ${job}${e.rankName ? ` ${e.rankName}` : ''}`;
      case 'hiddenJobUnlocked':
        return `🌟 ${name}: 숨은 직업 ${job} 해금!`;
      case 'injured':
        return `🤕 ${name} 부상${e.turns ? ` (${e.turns}턴)` : ''}`;
      case 'militaryStart':
        return `🪖 ${name} 입대!${e.turns ? ` ${e.turns}턴 복무` : ''}`;
      case 'militaryEnd':
        return `🎖️ ${name} 전역!`;
      case 'educationChanged':
        return `🎓 ${name} ${educationLabel(e.education) || '졸업'}!`;
      default:
        return '';
    }
  }

  /** SSE reaction → a bubble at that player's pins (3D). @returns {boolean} it shows there (else the page lets it float up) */
  function onReaction(r) {
    audio.play('pop');
    cutin.reaction(r); // chip under the cut-in window (spectators react to the current event)
    if (!ui.b3 || !r?.playerId || root.hidden || document.body.classList.contains('cutin-open')) return false;
    const ids = chars()
      .filter((c) => c.ownerId === r.playerId)
      .map((c) => c.id);
    return ids.length > 0 && !!ui.b3.reaction(ids, r.emoji);
  }

  // ---------- results (Stage 9: 인생 결산 방송 + podium + MVP + 단체 사진 — ui/resultShow.js) ----------
  const resultScreen = createResultScreen({
    getMeta,
    cutin,
    act,
    toast,
    artFor,
    findAsset,
    mcOn,
    want3D: () => wants3D(),
    now: () => Date.now() + clockOffset(),
    // ranking-row extras: final job + education, items, house / family
    rowExtras: (r, c) => {
      const jb = c ? jobBadge(c, getMeta()?.jobs) : null;
      const edu = educationLabel(c?.education);
      const career = jb || edu
        ? `<span class="rk-career">${jb ? `<span class="job-badge${jb.partTime ? ' parttime' : ''}"><span class="jb-ic">${jbIcon(jb)}</span><span class="jb-n">${esc(jb.name)}</span>${jb.stars ? `<span class="jb-stars">${esc(jb.stars)}</span>` : ''}</span>` : ''}${
            edu ? `<span class="gc-tag">🎓 ${esc(edu)}</span>` : ''
          }</span>`
        : '';
      return `${career}${itemsLine(r, c)}${familyLine(r, c)}`;
    },
  });
  if (params.has('debug')) window.__result = resultScreen;

  function renderResult(input, host) {
    const room = displayRoom(input);
    resultScreen.render(room, host, { autoplay: cutinsOn() });
  }

  /** Stage 7 result row: item icons (resale value is in the money line). */
  function itemsLine(r, c) {
    const items = itemsOf(c, getMeta());
    if (!items.length) return '';
    return `<span class="rk-items" title="아이템 되팔기 가치${Number(r.items) > 0 ? ` ${won(r.items)}` : ''}">${items
      .map((i) => `<span class="rk-item">${itemIconHtml(i.id, { art: artFor('item', i.id), meta: getMeta() })}<small>${esc(i.info.name)}</small></span>`)
      .join('')}</span>`;
  }

  /** Stage 8 result row: 🏠 house (art · name · value) + family (💞 단짝, 반려동물, 🌟 천재 펫). */
  function familyLine(r, c) {
    const meta = getMeta();
    const h = c ? houseOf(c, meta) : null;
    const value = Number(r.house) > 0 ? Number(r.house) : h?.value ?? 0;
    const icons = c ? familyIcons(c, meta) : '';
    const fam = c ? familySummary(c, meta).replace(/^(💞|💕) /u, '') : ''; // the icons already show the 💞 / 💕
    if (!h && !icons) return '';
    return `<span class="rk-family">${
      h ? `<span class="rk-house" title="${esc(`${h.name} · 자산가치 ${won(value)}`)}">${houseArtHtml(h.id, { art: artFor('house', h.id), label: h.name, cls: 'rk-house-art' })}<small>${esc(h.name)} ${esc(won(value))}</small></span>` : ''
    }${icons ? `<span class="rk-kids" title="${esc(fam)}"><span class="rk-ic">${esc(icons)}</span>${fam ? `<small>${esc(fam)}</small>` : ''}</span>` : ''}</span>`;
  }

  const gameApi = {
    render,
    onEvents,
    /** The room as drawn (Stage 6: characters wear their effective era / job costume). */
    get room() {
      return ui.room;
    },
    onReaction,
    /** The pieces, pins and dogs of the 3D board (client px): what nothing may be written on. */
    crowd() {
      return ui.b3?.crowd && !el.wrap3d.hidden ? onClient(ui.b3.crowd()) : null;
    },
    renderResult,
    /** Stage 9: the result screen / show (play, skip, reset on leave). */
    result: resultScreen,
    /** True while the 3D board is still animating events (result screen waits for it). */
    isBusy: () => boardBusy() || cutin.busyEvents(),
    /**
     * Resolves once the board animation and the event cut-ins have finished (prompt cut-ins are closed), or after
     * `maxMs` at the latest (A8: the result screen never waits long for the board).
     */
    async whenIdle({ maxMs = 2500 } = {}) {
      cutin.closePrompt();
      const wait = (async () => {
        for (let i = 0; i < 20; i++) {
          await ((ui.b3 ?? ui.b2)?.whenIdle() ?? Promise.resolve());
          if (cutin.busy()) await cutin.whenIdle();
          if (!boardBusy() && !cutin.busy()) return;
        }
      })();
      await Promise.race([wait, new Promise((r) => setTimeout(r, maxMs))]);
    },
    /** Game over / forced end: lock the controls, close cut-ins / prompts / dialogs, rush the board (A1, A8). */
    finish,
    /** Natural end: play the last turn, then finish() (resolves when the result show may open). */
    finale,
    /** Close every overlay of the game screen (leaving a room, room deleted: A6). */
    teardown() {
      teardown();
      ui.finale = null;
      ui.roomId = null; // re-entering (same room) starts fresh: HUD, repeat marks, game-over flag
      ui.seen = null;
      ui.room = null; // idle callbacks / timers have nothing left to draw
      ui.rawRoom = null;
      ui.lastVersion = null;
      ui.turnKey = null;
      ui.b2?.clear();
      ui.plate = null;
      ui.b3?.animator?.clear();
      ui.b3?.animator?.resume();
    },
    /** Stage 5: the cut-in controller (show/queue/showPrompt/reaction…). */
    cutin,
    audio,
    /** 세계 설정: the /api/meta of the shown room's world (debug / E2E). */
    getMeta,
    /** Stage 5 hook: the animator (pause/resume/enqueue) of the 3D board, or null in 2D. */
    get animator() {
      return ui.b3?.animator ?? null;
    },
    get board3d() {
      return ui.b3;
    },
    get board2d() {
      return ui.b2;
    },
    setBoardMode,
    destroy() {
      clearInterval(ticker);
      clearTimeout(ui.modalTimer);
      clearTimeout(ui.promptTimer);
      cutin.destroy();
      mcCorner.destroy();
      clearTimeout(ui.graceTimer);
      clearTimeout(ui.finishTimer);
      clearTimeout(ui.turnTimer);
      banner.destroy();
      resultScreen.destroy();
      disposeBoard3D();
    },
  };
  if (params.has('debug')) window.__game = gameApi; // E2E: inject rooms / events (?debug=1 only)
  return gameApi;
}
