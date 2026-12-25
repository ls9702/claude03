// 2D event cut-in — the console-party-game presentation: a full-screen tone pattern, an illustration window with a thin dark border on top
// (generated background + big character rigs, reaction marks, marquee sign), a dark dialogue box with the acting player's colour bars below
// it (yellow blinking ▼ to go on); decisions = dark pills / game cards over the illustration (yellow selection, pointer hand, ↑↓←→ + Enter).
// My own events run in phases: tile intro card → ○ / × roulette (where the server rolled a chance) → illustration → status / job card.
//
//   const cutin = createCutin(document.body, { getMeta, assets, audio });
//   await cutin.show(groupOrEvent, { characters, onClose });   // queued; resolves when closed
//   cutin.queue([...groups], { characters });                   // several in order
//   cutin.showPrompt(pending, { characters, forMe, onChoose }); // state-driven prompt (options or waiting)
//   cutin.closePrompt(promptId); cutin.hide(); cutin.reaction({emoji, name}); cutin.busy(); cutin.whenIdle()
//
// Modules: cutinSpecs.js (event group / prompt → spec), cutinShow.js (what is added around it, timing; pure), cutinFit.js (sizes and the ZONES of
// the window: figures, options, sign, panel, chips — read its head before adding anything to the window; pure), cutinZones.js (zones on the page),
// cutinArt.js (sign, roulette, marks, job cards, studio set), cutinPanels.js (set pieces in the window).
// Pure HTML/CSS (no WebGL) → identical on low-end / TV mode. Every asset is optional.
import { watchDialog } from './dialogFocus.js';
import { won, esc } from '../format.js';
import { renderCutinFigure, hydratePortraits, preloadChara, portraitHtml } from './chara.js';
import { attachParallax, parallaxLayers, screenShake } from './rig.js';
import { planCutins, resolveSceneBg } from './cutinMap.js';
import { CAST_PRELOAD_MS, PREEMPT_KEEP_MS } from './cutinPolicy.js';
import { FIT, PROMPT_ZONES, bodyCap, boxWidth, chipHideOrder, chipRowCap, chipRows, eventSqueeze, isPortrait, optionLayout, portraitZoom, sideMargin, uiScale, windowSize, zonePlan } from './cutinFit.js';
import { HOP, fitPanels, measureFigure, placeRect, standFigures } from './cutinZones.js';
import { litEmoji } from './cutinChips.js';
import { SHOW, bigStake, changeText, chancePlan, eraIntro, highlightSign, introTile, moneyLost, nextOption, phasePlan, signFor, statusChange } from './cutinShow.js';
import { chanceHtml, eraCardHtml, jobCardHtml, jobOptionsHtml, marksHtml, moodHtml, routeOptionsHtml, signHtml, studioDeskHtml, studioSetHtml, wheelIndex, wheelStop } from './cutinArt.js';
import { createSpecs } from './cutinSpecs.js';
import { createPanels } from './cutinPanels.js';
import { plateHtml, runStatusCard, statusCardHtml } from './hudPlate.js';
import { emojiImg } from './emojiArt.js';
import { tileIntroHtml } from './tileArt.js';
import { MC_NAMES, createMcBooth, mcScriptMs, mcSpeakers, playMcScript, preloadMc } from './mc.js';
import { shopOptionsHtml } from './cardArt.js';
import { houseOptionsHtml } from './houseArt.js';
import { familyOptionsHtml } from './familyArt.js';
import { submapOptionsHtml } from './submapArt.js';
import { worldOptionsHtml } from './worldArt.js';
import { seniorOptionsHtml } from './seniorArt.js';
import { kingRibbonHtml, wishOptionsHtml } from './wishArt.js';
import { friendOptionsHtml, remodelOptionsHtml, syncVoters } from './friendArt.js';
import { lineInBox, playThrill } from './wishShow.js';
import { TONES, toneId } from '../shared/theme.js';
import { playerColor } from '../shared/playerColors.js';
import { monsterArt } from '../shared/worldPlay.js';
import { dataWorld } from '../shared/world.js';

/** A new / changed prompt ignores option taps this long (a late tap meant for the previous one, A5). */
export const PROMPT_GUARD_MS = 700;
/** Option ids that leave a decision without doing anything. */
const WAY_OUT = new Set(['pass', 'leave', 'skip', 'watch', 'back']);
const WIPE_OUT_MS = 240;
const WIPE_IN_MS = 440;
const FAST_KEY = 'jinsei.fastForward'; // game2d's 「⏩ 빨리 감기」 switch: no intro cards / roulettes
const ARROWS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);

/** One-line suspense while the roulette turns. */
const SUSPENSE = '과연 결과는…?';

const MAX_CAST = 5;

const STAT_WORDS = { 지력: 'int', 체력: 'str', 매력: 'charm', 운: 'luck' };
/** Dialogue text → html: stat names and money amounts in their colours (「<지력>이 1 올랐다!」, 「+30만원」). */
export function accentHtml(text) {
  return litEmoji(esc(text))
    .replace(/(지력|체력|매력|운) (?=[+\-−]?\d)/g, '$1\u00a0') // 「지력 10」 stays together
    .replace(/(?:지력|체력|매력)(?=[이가을를은는도 \u00a0+-]|$)|운(?=이 \d)/g, (m) => `<b class="ac s-${STAT_WORDS[m]}">${m}</b>`)
    .replace(/([+\-−]?\d[\d,]*(?:억 ?[\d,]*)?만원)/g, '<b class="ac money">$1</b>')
    .replaceAll('♥', '\u2060♥\u2060') // 「우사기♥두부」 never breaks at the heart
    .replace(/(\p{Extended_Pictographic}\uFE0F?(?:<\/i>)?)(?=[가-힣])/gu, '$1\u2060') // 「🍀네잎클로버」 neither between picture and word
    .replaceAll('\n', '<br>');
}

/** Exciting choices: the wide-eyed face without the gloomy lines (a sunny beach stays sunny). */
const THRILL_PROMPTS = new Set(['island', 'islandPick', 'reversal', 'allIn', 'expedition', 'auction', 'duel', 'hiddenJobOffer']);

/**
 * @param {HTMLElement} root  where the overlay is mounted (document.body)
 * @param {{ getMeta: () => object, assets?: {findAsset, assetUrl}, audio?: object, reducedMotion?: () => boolean,
 *           now?: () => number, hold?: () => boolean, onBoard?: () => ({focus, frame, end} | null) }} deps
 *   `now` = server clock estimate for `deadlineAt` countdowns, `hold` = event cut-ins wait (poke() asks again), `onBoard` = the live 3D
 *   board's look over the three lanes (board3d.showFork): 인생 갈림길 lies over it instead of a picture
 */
export function createCutin(root, { getMeta = () => ({}), assets = {}, audio = null, reducedMotion, now = () => Date.now(), hold = null, onBoard = null } = {}) {
  const findAsset = assets.findAsset ?? (() => null);
  const isReduced = reducedMotion ?? (() => !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  const finePointer = () => !!globalThis.matchMedia?.('(hover: hover) and (pointer: fine)').matches;
  const isFast = () => {
    try {
      return globalThis.localStorage?.getItem(FAST_KEY) === '1';
    } catch {
      return false;
    }
  };
  const q = [];
  let openedAt = 0; // when the overlay last wiped in
  let cur = null; // { spec, resolve, timers[], phase: 'loading'|'intro'|'wheel'|'main'|'card' }
  const idle = new Set();
  const pres = () => getMeta()?.presentation ?? {};
  /**
   * Card / item illustrations and job badges (`{kind:'icon', job}`) when accepted, else null. Monsters are item-pipeline icons
   * (`{kind: 'item', monster}`); the world comes from the world meta (`getMeta` = game2d's room-world meta, `dataWorld`).
   */
  const artFor = (kind, id) => {
    if (!id) return null;
    try {
      const world = dataWorld(getMeta());
      return (kind === 'job' ? findAsset({ kind: 'icon', job: id, world }) : kind === 'monster' ? { url: monsterArt(id, findAsset, { meta: getMeta(), world }) } : kind === 'pet' || kind === 'npc' ? findAsset({ kind: 'chara', [kind]: id, part: 'base' }) : findAsset({ kind, [kind]: id, world }))?.url ?? null;
    } catch {
      return null;
    }
  };

  const overlay = document.createElement('div');
  overlay.className = 'cutin';
  overlay.hidden = true;
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.innerHTML = `
    <div class="ci-pat gx-pattern" aria-hidden="true"></div>
    <div class="ci-tools" data-ci="tools">
      <button type="button" class="ci-exit" data-ci="exit" data-ci-exit data-sfx="open" hidden aria-label="방 나가기" title="방 나가기">${emojiImg('🚪', { size: '1.5em' })}</button>
      <span class="ci-era" data-ci="era"></span>
      ${audio ? '<button type="button" class="ci-mute" data-ci="mute" data-ci-act="mute" aria-pressed="false" aria-label="소리 끄기"></button>' : ''}
    </div>
    <div class="ci-stage" data-ci="stage">
      <div class="ci-win" data-ci="win">
        <div class="ci-view" data-ci="view">
          <div class="ci-bg" data-ci="bg"></div>
          <div class="ci-moodbox" data-ci="mood" aria-hidden="true"></div>
          <div class="ci-set" data-ci="set"></div>
          <div class="ci-fx rain" data-ci="rain" aria-hidden="true"></div>
          <div class="ci-cast" data-ci="cast"></div>
          <div class="ci-panels" data-ci="panels" aria-hidden="true"></div>
          <div class="ci-fx" data-ci="fx" aria-hidden="true"></div>
          <div class="ci-say" data-ci="say"></div>
          <div class="ci-chips" data-ci="chips"></div>
          <div class="ci-options" data-ci="options"></div>
          <div class="ci-tag" data-ci="tag"></div>
        </div>
        <div class="ci-reacts" data-ci="reacts" aria-live="polite"></div>
        <div class="ci-over" data-ci="over" hidden></div>
        <div class="ci-plate" data-ci="plate"></div>
      </div>
      <div class="ci-box gx-box" data-ci="box">
        <div class="ci-who gx-name" data-ci="who"></div>
        <div class="ci-body" data-ci="body">
          <div class="ci-text" aria-live="polite"><span class="ci-text-ghost" data-ci="ghost" aria-hidden="true"></span><span class="ci-text-live" data-ci="text"></span></div>
          <div class="ci-extra" data-ci="extra"></div>
        </div>
        <span class="ci-wait" data-ci="wait"></span>
        <button type="button" class="ci-next" data-ci="next" data-sfx="next" aria-label="다음"><i></i></button>
        <i class="ci-progress" data-ci="progress" aria-hidden="true"></i>
      </div>
    </div>
    <div class="ci-intro" data-ci="intro" hidden></div>`;
  root.appendChild(overlay);
  watchDialog(overlay, { level: 10, restore: false, also: '.trade-inbox, #reaction-bar' }); // Tab stays in the window (no opener: it comes by itself)
  const $ = Object.fromEntries([...overlay.querySelectorAll('[data-ci]')].map((n) => [n.dataset.ci, n]));

  const { specFromGroup, studioSpec, promptSpec } = createSpecs({ getMeta, artFor, pres, isReduced });
  const panels = createPanels({ $, overlay, getMeta, artFor, audio, isReduced, isCur: (item) => cur === item, colorOf: (spec, id) => colorOf(spec, id) });

  /** The option I picked per character in the last decision (its printed chance feeds the 승진 시험 / 수능 roulette). */
  const lastChoice = new Map();
  /** Show data of an engine group: intro card, sign, roulette, result card (never changes what happened). */
  function stageSpec(spec, g, { room = null } = {}) {
    const a = g.anchor;
    const me = (spec.characters ?? []).find((c) => c.id === g.charId) ?? null;
    const meta = getMeta();
    spec.room = room;
    spec.anchorType = a.type;
    spec.sign = signFor(a, { meta, eraName: g.eraName ?? '', delta: g.delta ?? 0, group: g });
    spec.intro = introTile({ anchor: a });
    spec.introSub = '';
    if (a.type === 'eraTransition') spec.eraCard = eraIntro({ eraId: a.toEraId, name: g.eraName || a.toEraName || '', final: a.final === true });
    const choice = lastChoice.get(g.charId) ?? null;
    spec.chance = spec.own || a.type === 'islandResult' ? chancePlan(a, { choice, seed: spec.key }) : null;
    const changed = me ? statusChange(g, me.id) : null;
    const job = ['jobChanged', 'rankUp'].includes(a.type) && me ? { jobId: a.jobId ?? me.job?.id, rank: Number(a.rank) || me.job?.rank || 1 } : null;
    if (me && (job || changed) && !spec.holiday && !spec.lotto && !spec.kuji && !spec.board) spec.card = job ? { char: me, job, changed } : { char: me, changed, lost: moneyLost(g, me.id) };
    return spec;
  }

  // ---------- rendering ----------
  const later = (item, fn, ms) => item.timers.push(setTimeout(() => cur === item && fn(), ms));
  /** Player colours follow the order of the ROOM (like the HUD), not the turn order of `spec.characters`. */
  const colorRoom = (spec) => [spec.room, spec.prompt?.room].find((r) => r?.characters?.length) ?? { characters: spec.characters ?? [] };
  function colorOf(spec, id = spec.currentId) {
    const chars = spec.characters ?? [];
    return chars.some((c) => c.id === id) ? playerColor(colorRoom(spec), id) : null;
  }

  function applyTheme(spec) {
    const tone = toneId(spec.tone);
    overlay.dataset.tone = spec.tone;
    overlay.style.setProperty('--gx-tone', `var(--t-${tone})`);
    for (const el of [$.box, overlay.querySelector('.ci-pat'), $.intro, $.over]) el.dataset.tone = tone;
    const c = colorOf(spec);
    $.box.classList.toggle('rainbow', spec.kind === 'mc' || !c);
    for (const [k, v] of [['--pc', c?.main], ['--pc-d', c?.dark], ['--pc-l', c?.light], ['--bar', c?.main]]) {
      if (v) overlay.style.setProperty(k, v);
      else overlay.style.removeProperty(k);
    }
    overlay.style.setProperty('--tone-c', TONES[tone]?.main ?? '');
  }

  /** Background picture of the scene (cutinMap.resolveSceneBg); none fits → light tone pattern with rays. */
  let plx = null;
  const sceneBg = (scene) =>
    resolveSceneBg(scene, {
      presentation: pres(),
      assetUrl: (id) => assets.assetUrl?.(id) ?? null,
      findBg: (sc) => findAsset({ kind: 'bg', scene: sc })?.url ?? null,
    });
  function renderBg(scene) {
    const r = sceneBg(scene);
    $.bg.dataset.scene = scene ?? 'none';
    $.bg.dataset.bgScene = r.url ? r.scene : 'pattern';
    plx?.stop();
    plx = null;
    // layered `bg-<scene>-far|mid|near` art drifts by depth (rig.js); a single bg keeps its slow zoom
    const layers = scene ? parallaxLayers(scene, (id) => assets.assetUrl?.(id) ?? null) : [];
    if (layers.length) {
      $.bg.innerHTML = '';
      $.bg.dataset.bgScene = scene;
      plx = attachParallax($.bg, layers, { reduced: isReduced() });
      return;
    }
    $.bg.innerHTML = r.url ? `<img class="ci-bg-img" src="${esc(r.url)}" alt="" decoding="async">` : '<div class="ci-bg-plain gx-pattern"><span class="gx-rays"></span></div>';
  }

  /** A set piece stands in the window (house card, race, 요괴, chest …): it gets the panel zone. */
  const hasPanel = () => !!$.panels.childElementCount;
  /** Studio boards that fill the window: they keep their own place. */
  const fullPanels = (s) => s.kind === 'mc' || !!(s.board || s.lotto || s.kuji || s.market || s.holiday);
  const askedZones = (spec) => spec.zones ?? PROMPT_ZONES[spec.prompt?.kind] ?? null;

  function renderCast(spec) {
    $.cast.innerHTML = '';
    // family members (partner / spouse / pets) may add figures; the characters alone stay ≤ 3
    // (새 친구 decision: the candidates are on the cards)
    let cast = (road ? [] : spec.cast ?? []).filter((m) => !(m.role && spec.prompt?.kind === 'meet' && spec.prompt.forMe?.length));
    // a shared decision (명절, 생일 파티): the one who decides now and whose day it is — the options need the right side
    const p = spec.prompt;
    if (p?.forMe?.length && cast.length > 2 && !cast.some((m) => m.role)) cast = cast.filter((m) => m.char.id === p.forMe[0].id || m.char.id === p.charId).slice(0, 2);
    if (askedZones(spec)?.figure === 'one') cast = cast.slice(0, 1);
    const list = cast.some((m) => m.role) ? cast.slice(0, MAX_CAST) : cast.slice(0, 3);
    const n = list.length;
    $.cast.dataset.n = String(n);
    const back = document.createDocumentFragment();
    const front = document.createDocumentFragment();
    const els = list.map((m, i) => {
      const right = n > 1 && i >= n / 2; // the right half looks to the left
      const slot = document.createElement('div');
      slot.className = `ci-slot chara-slot${m.role ? ` fam ${m.role}` : ''}${m.stage ? ` st-${m.stage}` : ''}${m.genius ? ' genius' : ''}`;
      slot.dataset.char = m.char.id;
      // first pose is a neutral stand; the target pose follows after the entry squash (cut-out rig + procedural fx)
      const av = renderCutinFigure(m.char, { pose: 'idle', emotion: null, name: m.char.name, flip: right });
      av.motion = { intensity: HOP }; // hops stay below the plate / the window's edge
      slot.appendChild(av);
      front.appendChild(slot);
      const marks = document.createElement('div'); // reaction marks stand behind the whole row: they never lie on a face
      marks.className = 'ci-slot marks';
      back.appendChild(marks);
      let tag = null;
      if (m.role && m.char.name && !(spec.chips ?? []).some((c) => String(c.text ?? '').includes(m.char.name))) {
        // (a chip with the name says it already)
        tag = document.createElement('span');
        tag.className = `ci-famtag ${m.role}${m.genius ? ' genius' : ''}`;
        tag.textContent = `${m.role === 'spouse' ? '💞 ' : m.role === 'partner' ? '💕 ' : m.genius && n < 4 ? '🌟 ' : ''}${m.char.name}`; // (twins: the gold tag says it, the name needs the room)
        front.appendChild(tag);
      }
      // pets are drawn small in their canvas: they stand larger than their stage scale
      return { m, av, slot, back: marks, tag, right, k: m.role === 'child' ? Math.min(1, (m.scale ?? 1) * 1.4) : m.scale ?? 1 };
    });
    $.cast.append(back, front);
    for (const e of els) e.reach = measureFigure(e.av, [e.m.pose, ...(spec.bigWin && e.m.char.id === (spec.speaker ?? els[0].m.char.id) ? ['jump'] : [])], { flip: e.right });
    return els;
  }
  /** Big drawn marks around the head (behind the figures). */
  function addMarks(e) {
    e.back.innerHTML = marksHtml(e.m.emotion ?? (e.m.pose === 'cheer' || e.m.pose === 'jump' ? 'joy' : null)) || '';
  }

  /** What the character says: a bubble beside its head; several faces, a narrow picture, my decision → a line in the box. There from the start (nothing moves later), it pops in with `speak`. */
  function renderBubble(spec, els, { wait = false } = {}) {
    if (!spec.line) return;
    if (spec.prompt?.forMe?.length || els.length !== 1 || lineInBox(spec) || overlay.classList.contains('portrait')) {
      $.extra.insertAdjacentHTML('afterbegin', `<p class="ci-lineq">${esc(spec.line)}</p>`);
      return;
    }
    const b = document.createElement('div');
    b.className = `ci-bubble${wait ? ' wait' : ''}`;
    b.textContent = spec.line;
    $.say.appendChild(b); // under the sign, its tail points at the head on the left
  }

  function renderPlate(spec) {
    const id = spec.prompt?.forMe?.[0]?.id ?? spec.currentId;
    const c = (spec.characters ?? []).find((x) => x.id === id);
    const card = overlay.dataset.phase === 'card';
    const show = c && spec.kind !== 'mc' && (spec.prompt || (card && spec.card?.job)); // (the status card itself shows name, stats and money)
    $.plate.innerHTML = show ? plateHtml(c, { room: spec.room ?? spec.prompt?.room ?? null, meta: getMeta(), color: playerColor(colorRoom(spec), id), compact: overlay.classList.contains('compact-plate'), cards: false, artFor }) : '';
    if (show) hydratePortraits($.plate);
  }

  // ---------- MCs ----------
  const mcSound = (l) => audio?.play('bark', { mc: l.speaker, force: true });

  /** 「인생 방송국」: light beams, monitor with the topic, desk, the two dogs big; the line on air is in the box (name pill = speaker). */
  function renderStudio(item) {
    const { spec } = item;
    const lines = spec.mcScript ?? [];
    $.set.innerHTML = studioSetHtml(spec.topic ?? topicOf(spec));
    const booth = createMcBooth({ ids: ['hoya', 'bomi'], size: 0 });
    const stage = document.createElement('div');
    stage.className = 'ci-studio';
    stage.appendChild(booth.el);
    stage.insertAdjacentHTML('beforeend', studioDeskHtml());
    $.set.appendChild(stage);
    // the box keeps the height of its tallest line from the start
    $.ghost.innerHTML = lines.map((l) => `<span>${esc(l.line)}</span>`).join('');
    playMcScript(booth, lines, {
      delay: isReduced() ? 0 : 350,
      gap: 1500,
      hold: 1600,
      cancelled: () => cur !== item,
      onLine: (l) => {
        mcSound(l);
        cur.typing = null;
        $.who.hidden = false;
        $.who.dataset.mc = l.speaker;
        $.who.textContent = MC_NAMES[l.speaker] ?? '';
        $.text.textContent = l.line ?? '';
        $.text.classList.remove('say');
        void $.text.offsetWidth;
        $.text.classList.add('say');
      },
    });
  }
  /** What the studio monitor shows: the breaking news, the era, else the programme title. */
  function topicOf(spec) {
    if (spec.news?.title) return { icon: '📰', title: spec.news.title, sub: '뉴스 속보' };
    if (spec.eraCard) return { html: `<b class="gx-lettering sky" data-t="${esc(spec.eraCard.text)}">${esc(spec.eraCard.text)}</b>` };
    const t = String(spec.tag ?? '').replace(/^🎙️\s*/, '');
    return { title: t || '인생 방송국' };
  }

  /** Small MC(s) at the bottom-right of the window (upright phones: in the box), after the character's own line. */
  function renderSmallMc(item) {
    const lines = item.spec.mc;
    const box = document.createElement('div');
    box.className = 'ci-mc';
    const booth = createMcBooth({ ids: mcSpeakers(lines), size: 0 });
    box.appendChild(booth.el);
    box.classList.add('wait');
    placeMc(box);
    const delay = isReduced() ? 0 : item.spec.line ? 1100 : 500;
    later(item, () => box.classList.remove('wait'), delay);
    playMcScript(booth, lines, { delay, gap: 1200, hold: 99999, cancelled: () => cur !== item, onLine: mcSound });
  }

  /** The dogs have their own corner under the sign on wide screens; where it is too small they stand in a row of the dialogue box. */
  function placeMc(box, inBox = overlay.classList.contains('portrait')) {
    const to = inBox ? $.extra : $.fx;
    if (box.parentNode !== to) to.appendChild(box);
    overlay.classList.toggle('mc-box', inBox);
  }
  /** Width left for the line beside the dogs. */
  const mcRoom = (spec, u, w) => w - 132 * u * (mcSpeakers(spec.mc).length > 1 ? 1.9 : 1) - 60 * u;
  /** Height the dogs' corner needs: their size or the longest line beside them. */
  function mcNeed(spec, u, w) {
    const dogs = 132 * u;
    const font = Math.max(15, 21 * u);
    const room = Math.max(120, Math.min(440 * u - 34, mcRoom(spec, u, w))); // (mc.css: the bubble is at most 440 u wide)
    const lines = Math.max(...spec.mc.map((l) => Math.ceil((String(l.line ?? '').length * font * 0.86) / room)), 1);
    return Math.max(dogs, lines * font * 1.36 + font * 1.3 + 34); // (+ the lift of the bubble above the floor)
  }
  /** The phone was turned during a cut-in: the bubble and the dogs change between the window and the box. */
  function replace(item) {
    const mc = overlay.querySelector('.ci-mc');
    if (mc) placeMc(mc);
    if (!item.els || item.spec.prompt?.forMe?.length || (item.spec.kind === 'mc')) return;
    for (const el of overlay.querySelectorAll('.ci-bubble, .ci-lineq')) el.remove();
    renderBubble(item.spec, item.els, { wait: !item.spoke });
  }

  function renderTools() {
    if (!$.mute) return;
    const muted = !!audio?.state?.muted;
    $.mute.innerHTML = emojiImg(muted ? '🔇' : '🔊', { size: '1.5em' });
    $.mute.setAttribute('aria-pressed', String(muted));
    $.mute.setAttribute('aria-label', muted ? '소리 켜기' : '소리 끄기');
  }

  // ---------- fit: window + box always fit the screen beside / above the reaction bar (math: cutinFit.js) ----------
  let fitRaf = 0;
  let fitBoxH = 0;
  function scheduleFit() {
    if (fitRaf) return;
    fitRaf = requestAnimationFrame(() => {
      fitRaf = 0;
      fit();
    });
  }
  /** Beyond the row cap the chips fold into a 「+n」 chip (minor ones first, totals stay). */
  /** A text that wraps keeps the width of its longest line (else its card ends with an empty strip). */
  function hugLines(el) {
    if (!el) return;
    el.style.width = '';
    if (el.offsetHeight < parseFloat(getComputedStyle(el).fontSize) * 2) return;
    const r = document.createRange();
    r.selectNodeContents(el);
    const rects = [...r.getClientRects()].filter((b) => b.width > 0);
    const k = el.getBoundingClientRect().width / (el.offsetWidth || 1) || 1;
    const w = rects.length ? (Math.max(...rects.map((b) => b.right)) - Math.min(...rects.map((b) => b.left))) / k : 0;
    if (w && w < el.offsetWidth - 4) el.style.width = `${Math.ceil(w) + 1}px`;
  }

  function layoutChips(cap = chipRowCap({ vw: innerWidth, vh: innerHeight })) {
    const was = $.chips.querySelector('.ci-chip.more');
    was?.remove();
    const chips = [...$.chips.querySelectorAll('.ci-chip')];
    for (const c of chips) c.classList.remove('fold');
    if (chips.length < 3) return;
    const open = $.chips.classList.contains('open');
    const rowsOf = (list) => chipRows(list.filter((c) => !c.classList.contains('fold')).map((c) => c.offsetTop));
    if (!open && rowsOf(chips) <= cap) return;
    const more = document.createElement('button');
    more.type = 'button';
    more.className = was ? 'ci-chip more still' : 'ci-chip more';
    more.dataset.ciAct = 'chips';
    $.chips.appendChild(more);
    if (open) {
      more.textContent = '접기 ▲';
      more.setAttribute('aria-expanded', 'true');
      return;
    }
    const order = chipHideOrder(chips.map((c) => ({ minor: !!c.dataset.minor, keep: !!c.dataset.keep })));
    let n = 0;
    for (const i of order) {
      chips[i].classList.add('fold');
      n++;
      more.textContent = `+${n} ▾`;
      if (rowsOf([...chips, more]) <= cap) break;
    }
    if (!n) more.remove();
    else {
      more.setAttribute('aria-expanded', 'false');
      more.setAttribute('aria-label', `${n}개 더 보기`);
    }
  }
  /** Nothing more below: scrolled to the end, or the last option is whole (its pointer hand hangs a little lower and does not count). */
  const markEnd = (el) => {
    if (!el) return;
    const last = el.classList.contains('ci-optscroll') ? [...el.querySelectorAll('.ci-opt')].at(-1) : null;
    const whole = !!last && last.getBoundingClientRect().bottom <= el.getBoundingClientRect().bottom + 1;
    el.classList.toggle('at-end', whole || el.scrollTop + el.clientHeight >= el.scrollHeight - 2);
  };
  $.body.addEventListener('scroll', () => markEnd($.body), { passive: true });
  /** The part of the options that scrolls (the way out stands below it, pinWayOut). */
  const optScroller = () => $.options.querySelector(':scope > .ci-optscroll');

  /** Edge taken by the reaction bar (it stays usable during a cut-in): a column on the right or a row at the bottom. */
  function barReserve() {
    const r = document.querySelector('.reaction-bar')?.getBoundingClientRect();
    if (!r || !(r.width > 0 && r.height > 0)) return { right: 0, bottom: 0 };
    return r.height > r.width ? { right: Math.max(0, innerWidth - r.left + 6), bottom: 0 } : { right: 0, bottom: Math.max(0, innerHeight - r.top + 6) };
  }
  /** One line of text that does not fit: smaller letters (≥ 12 px) before the ellipsis. */
  function shrinkLine(el) {
    el.style.fontSize = '';
    if (el.hidden || el.scrollWidth <= el.clientWidth) return;
    const cs = getComputedStyle(el);
    const pad = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
    const k = (el.clientWidth - pad) / Math.max(1, el.scrollWidth - pad);
    el.style.fontSize = `${Math.max(12, Math.floor(parseFloat(cs.fontSize) * k * 10) / 10 - 0.2)}px`;
  }
  function fit() {
    if (!cur || overlay.hidden) return;
    const { spec } = cur;
    const st = overlay.style;
    const vw = overlay.clientWidth || innerWidth;
    const vh = overlay.clientHeight || innerHeight;
    const portrait = isPortrait({ vw, vh });
    const u = uiScale({ vw, vh });
    const mine = !!spec.prompt?.forMe?.length;
    const short = !portrait && vh < 520;
    const draw = !!(spec.lotto || spec.kuji); // 로또 / 쿠지: a row per ticket in the box
    const zones = askedZones(spec);
    const layout = road ? 'over' : mine ? optionLayout(spec.prompt.kind, { portrait, cards: !!$.options.querySelector('.job-grid, .shop-grid, .house-grid'), zones }) : '';
    const relayout = overlay.dataset.layout !== layout || overlay.classList.contains('portrait') !== portrait;
    overlay.classList.toggle('portrait', portrait);
    overlay.classList.toggle('short', short);
    overlay.classList.toggle('compact-plate', portrait || u < 0.8);
    overlay.dataset.layout = layout;
    st.setProperty('--u', String(u));
    st.setProperty('--ci-z', String(portrait ? portraitZoom({ vw, vh }) : u < 0.8 ? Math.max(0.72, u * 1.2) : u));
    st.setProperty('--ci-cardz', String(portrait ? Math.min(portraitZoom({ vw: (vw - 24) * 1.026, vh }), (vw - 14) / 380) : u * (short ? 1.5 : 1.12))); // (held sideways: the narrow cards, larger)
    if (relayout && cur.els) replace(cur);
    if (relayout || !$.plate.childElementCount) renderPlate(spec);
    overlay.classList.remove('fit-scroll', 'lean', 'tight', 'chips-s');
    st.removeProperty('--ci-body-max');
    $.options.style.maxHeight = $.options.style.zoom = '';

    const bar = barReserve();
    const highlight = portrait && spec.kind === 'highlight'; // the show's own pills take the first row, the tools the second
    const padT = highlight ? $.tools.offsetTop + $.tools.offsetHeight + 8 : portrait ? $.tools.offsetHeight + 14 : 34 * u;
    const padB = portrait ? 8 : 26 * u;
    const inbox = document.body?.classList.contains('has-inbox') ? parseFloat(getComputedStyle(document.body).getPropertyValue('--inbox-h')) || 0 : 0;
    const top = padT + (portrait ? inbox : 0);
    const bottom = Math.max(padB, bar.bottom);
    const skip = !portrait && spec.kind === 'highlight' ? document.querySelector('.rshow-skip')?.getBoundingClientRect() : null; // the show's own pill at the top right
    const side = portrait ? 8 : Math.max(bar.right + 4, skip?.width ? vw - skip.left + 8 * u : 0, sideMargin({ u, toolsW: $.tools.offsetWidth, prompt: !!spec.prompt }));
    // upright: the plate lies over the window's title tab → the title stands between the round buttons
    const title = portrait && !!spec.prompt ? spec.tag ?? '' : spec.era ?? '';
    if ($.era.textContent !== title) $.era.textContent = title;
    $.era.hidden = !title;
    if (portrait) shrinkLine($.era); // a long title gets smaller instead of losing its end
    st.setProperty('--ci-top', `${Math.round(top)}px`);
    st.setProperty('--ci-bottom', `${Math.round(bottom)}px`);
    const availW = vw - side * 2;
    const availH = vh - top - bottom;
    const gap = portrait ? Math.max(20, Math.round(30 * u)) : Math.round(34 * u); // (the name pill stands in it)
    st.setProperty('--ci-gap', `${gap}px`);
    const put = (w, h) => {
      st.setProperty('--ci-winw', `${w}px`);
      st.setProperty('--ci-winh', `${h}px`);
      st.setProperty('--ci-boxw', `${boxWidth({ winW: road ? w * 1.16 : w, availW, u, portrait, wide: short && (draw || overlay.classList.contains('mc-box')) })}px`);
    };
    // plate over the window's top: options / signs start below it (portrait: it overlaps the window by a part of its height)
    const headOf = () => {
      const p = $.plate.firstElementChild?.getBoundingClientRect();
      return p?.height ? Math.max(0, p.bottom - $.win.getBoundingClientRect().top) : 0;
    };
    // 명절 정산 board: its columns wrap on upright phones, the window grows with them
    const boardH = () => [...($.panels.querySelector('.ci-hboard, .ci-pboard')?.children ?? [])].reduce((h, el) => h + el.offsetHeight + 8, 40);
    let size = { w: Math.min(availW, 1048 * u), h: 300 };
    let headH = 0;
    let plan = null;
    const els = cur.els ?? [];
    const figs = els.map((e) => ({ ...e.reach, k: e.k }));
    const event = !mine && cur.phase === 'main' && spec.kind !== 'mc';
    let figure = zones?.figure ?? null;
    const mcEl = event && spec.mc?.length ? $.fx.querySelector('.ci-mc') ?? $.extra.querySelector('.ci-mc') : null;
    /** Zones of the picture at its present size. */
    const zone = (over = {}) => {
      const w = $.view.clientWidth;
      const h = $.view.clientHeight;
      const tagH = $.tag.hidden || $.tag.offsetHeight === 0 ? 0 : $.tag.offsetHeight;
      const footH = els.some((e) => e.tag) ? Math.max(...els.map((e) => e.tag?.offsetHeight ?? 0)) + 6 : 0;
      return zonePlan({ w, h, u, portrait, mine, layout, figure, figs, headH, tagH, footH, chipsH: event && $.chips.childElementCount ? $.chips.offsetHeight : 0, optH: mine ? $.options.offsetHeight : 0, panel: hasPanel() && !fullPanels(spec), ...over });
    };
    /** Options into their zone (natural height; the zone's width decides how they wrap). */
    const putOptions = () => {
      if (!mine || road) return;
      const z = zone({ optH: 0 }).opt;
      for (const [k, v] of [['left', z.x], ['width', z.w]]) $.options.style[k] = `${v}px`;
    };
    /** Height the options may take in the window. */
    const optRoom = (strip = FIT.castStrip) => (road ? Math.floor(size.h - headH - 12 * u) : zone({ optH: 0, figure: 'none' }).opt.h - (portrait && figs.length && figure !== 'none' ? strip : 0));
    const measure = () => {
      for (let i = 0; i < 3; i++) {
        put(size.w, size.h);
        headH = headOf();
        putOptions();
        const next = windowSize({ availW, availH, u, boxH: $.box.offsetHeight, gap, portrait, prompt: mine, optH: mine ? $.options.offsetHeight : 0, headH, contentH: portrait ? boardH() : 0 });
        if (road) Object.assign(next, { w: Math.round(Math.min(availW, 1160 * u)), h: Math.max(next.h, Math.round(availH - $.box.offsetHeight - gap)) }); // the board is the picture
        const same = next.w === size.w && next.h === size.h;
        size = next;
        if (same) break;
      }
      put(size.w, size.h);
      headH = headOf();
      putOptions();
    };
    if (mcEl) placeMc(mcEl, portrait || hasPanel() || els.length > 3);
    // the title tab stands beside the plate
    const plateR = mine && !portrait ? ($.plate.firstElementChild?.getBoundingClientRect().right ?? 0) - $.view.getBoundingClientRect().left : 0;
    $.tag.style.maxWidth = plateR > 0 ? `${Math.max(90, Math.floor($.view.clientWidth - plateR - 10 * u))}px` : '';
    shrinkLine($.tag);
    layoutChips();
    measure();
    layoutChips(); // (the window has its width now)
    // an event with much text: the quote goes first (a draw: the blanks), then the dogs' row — the picture keeps its size
    const squeeze = () => {
      if (!(event && !fullPanels(spec)) && !(cur.phase === 'main' && draw)) return;
      for (const [i, step] of ['lean', 'tight'].entries()) {
        if (overlay.classList.contains(step)) continue;
        if (eventSqueeze({ winH: size.h, availW, vh, portrait }) <= i) return;
        overlay.classList.add(step);
        measure();
      }
    };
    squeeze();
    // a small upright picture: smaller chips, then one row of them, before the figures become tiny
    if (event && portrait && els.length && $.chips.childElementCount) {
      const tiny = () => (zone({ sayH: $.say.childElementCount ? 1e4 : 0 }).fig?.h ?? 1e4) < $.view.clientWidth * 0.36;
      if (tiny()) {
        overlay.classList.add('chips-s');
        layoutChips();
        if (tiny()) layoutChips(1);
      }
    }
    // options higher than the window: the quote goes first, then they stand closer together, then the figure; only then they scroll
    for (const step of ['lean', 'tight']) {
      if (!mine || $.options.offsetHeight <= optRoom()) break;
      overlay.classList.add(step);
      measure();
    }
    if (mine && portrait && $.options.offsetHeight > optRoom()) figure = 'none';
    // 찬스 광장 / 소원 cards on a low wide screen: more columns in the figure's place
    if (mine && !portrait && $.options.querySelector('.ws-box'))
      for (const f of ['small', 'none']) {
        if ($.options.offsetHeight <= optRoom()) break;
        figure = f;
        measure();
      }
    st.setProperty('--ci-head', `${Math.round(headH)}px`);
    // last resorts: the box body scrolls; options that do not fit the window scroll inside it
    if (size.over > 0) {
      const cap = bodyCap({ bodyH: $.body.offsetHeight, over: size.over });
      if (cap != null) {
        st.setProperty('--ci-body-max', `${cap}px`);
        overlay.classList.add('fit-scroll');
      }
    }
    if (mine) {
      if (road) $.options.style.maxHeight = `${optRoom()}px`;
      else {
        plan = zone();
        // a few px too high: a little smaller instead of scrolling
        let k = Math.min(1, plan.opt.h / Math.max(1, $.options.offsetHeight));
        if (k < 1 && k >= 0.86) {
          for (let i = 0; i < 3 && k < 1; i++) {
            Object.assign($.options.style, { zoom: String(k), left: `${plan.opt.x / k}px`, width: `${plan.opt.w / k}px` });
            const h = $.options.offsetHeight * k;
            if (h <= plan.opt.h + 1) break;
            k = Math.max(0.84, (k * plan.opt.h) / h - 0.004);
          }
        } else k = 1;
        $.options.style.maxHeight = `${plan.opt.h / k}px`;
        const h = Math.min($.options.offsetHeight * k, plan.opt.h);
        $.options.style.top = `${Math.round((plan.opt.y + (portrait ? plan.opt.h - h : (plan.opt.h - h) / 2)) / k)}px`;
      }
    } else if (event) {
      // sign + badge + bubble: their natural height, then scaled into the zone; the dogs move to the box when it gets too tight
      const talk = $.say.childElementCount > 0;
      const natural = (z) => {
        st.setProperty('--say-w', `${z.w}px`);
        $.say.style.display = ''; // (hidden by a cut-in without words before this one: it would measure 0 and stay hidden)
        $.say.style.width = `${z.w}px`;
        $.say.style.zoom = '';
        const kids = [...$.say.children];
        const wide = Math.max(0, ...kids.map((k) => Math.max(k.offsetWidth, k.firstElementChild?.offsetWidth ?? 0)));
        return { h: kids.reduce((a, k) => a + k.offsetHeight, 0) + (kids.length - 1) * (parseFloat(getComputedStyle($.say).rowGap) || 0), k: wide > z.w ? z.w / wide : 1 };
      };
      const look = () => {
        const inWin = mcEl && !overlay.classList.contains('mc-box');
        const first = zone({ sayH: talk ? 1 : 0, mcH: inWin ? 1 : 0 });
        const mcH = inWin ? mcNeed(spec, u, first.mc?.w ?? size.w * 0.5) : 0;
        plan = zone({ sayH: talk ? (first.say ? natural(first.say).h : 1) : 0, mcH });
        const need = talk && plan.say ? natural(plan.say) : null;
        return { k: need?.h ? Math.min(1, need.k, plan.say.h / need.h) : 1, cramped: !!plan.mc && plan.mc.h < mcH - 2 };
      };
      $.say.querySelector('.ci-sign.two')?.classList.remove('two');
      const badge = $.say.querySelector('.ci-badge');
      if (badge) {
        badge.hidden = false;
        badge.classList.remove('nosub');
        badge.querySelector('.ci-badge-sub')?.style.removeProperty('width');
      }
      let r = look();
      if (mcEl && !overlay.classList.contains('mc-box') && (r.k < 0.8 || r.cramped || (plan.mc && (plan.mc.h < 90 * u || mcRoom(spec, u, plan.mc.w) < 230 * u)))) {
        placeMc(mcEl, true);
        measure();
        squeeze();
        r = look();
      }
      // a badge that would be too small to read: first its small line goes, then the badge (the sign and the box tell the rest)
      const sized = (sel) => (badge?.querySelector(sel) ? parseFloat(getComputedStyle(badge.querySelector(sel)).fontSize) * r.k : 99);
      if (sized('.ci-badge-sub') < 10.5) {
        badge.classList.add('nosub');
        r = look();
        if (sized('.ci-badge-t') < 13) {
          badge.hidden = true;
          r = look();
        }
      } else if (badge) hugLines(badge.querySelector('.ci-badge-sub'));
      // two short words that came out small: one under the other, when that makes them clearly bigger
      const sign = $.say.querySelector('.ci-sign[data-words]');
      const letters = () => parseFloat(getComputedStyle(sign.querySelector('.gx-lettering')).fontSize) * r.k;
      if (sign && plan.say) {
        const one = letters();
        if (one < 50 * u) {
          sign.classList.add('two');
          r = look();
          if (letters() < one * 1.2) {
            sign.classList.remove('two');
            r = look();
          }
        }
      }
      placeRect($.say, plan.say);
      if (plan.say) {
        const k = Math.round(r.k * 1000) / 1000;
        $.say.style.zoom = k < 1 ? String(k) : '';
        if (k < 1) for (const [key, v] of [['left', plan.say.x], ['top', plan.say.y], ['width', plan.say.w], ['height', plan.say.h]]) $.say.style[key] = `${v / k}px`;
      }
      if (mcEl && !overlay.classList.contains('mc-box')) {
        placeRect(mcEl, plan.mc);
        mcEl.style.setProperty('--mc-size', `${Math.round(Math.min(150 * u, plan.mc?.h ?? 0))}px`);
      } else if (mcEl) mcEl.removeAttribute('style');
    }
    if (plan) standFigures({ els, plan, h: $.view.clientHeight, w: $.view.clientWidth, duo: layout === 'duo' });
    if (fullPanels(spec)) Object.assign($.panels.style, { display: '', transform: '' }); // boards that fill the picture keep their own place
    else if (!plan) fitPanels($.panels, null);
    else fitPanels($.panels, plan.panel ?? plan.foe);
    // the lanes stand between the plate and the cards
    if (road && cur.phase !== 'intro') road.frame({ top: Math.min(0.3, ($.plate.getBoundingClientRect().bottom + 56 * u) / vh), bottom: Math.min(0.62, 1 - ($.options.getBoundingClientRect().top - 6) / vh), left: 0.04, right: 0.04 });
    markEnd($.body);
    markEnd(optScroller());
    fitBoxH = $.box.offsetHeight;
  }
  globalThis.addEventListener?.('resize', () => cur && !overlay.hidden && scheduleFit());
  // late layout changes (portraits, rows appended by an animation, answered prompts): refit next frame
  const fitObserver =
    typeof ResizeObserver === 'function'
      ? new ResizeObserver(() => {
          if (cur && !overlay.hidden && Math.abs($.box.offsetHeight - fitBoxH) > 2) scheduleFit();
        })
      : null;
  fitObserver?.observe($.box);
  // pictures of the set pieces and cards know their size only when they are loaded
  for (const el of [$.panels, $.options, $.say, $.chips]) el.addEventListener('load', () => cur && !overlay.hidden && scheduleFit(), { capture: true });

  /** One chip; `who` (a name inside the text) ellipsizes on its own, `minor` / `keep` steer the +n folding (fit). */
  function chipHtml(c) {
    const t = String(c.text ?? '');
    const at = c.who ? t.indexOf(c.who) : -1;
    const body = at >= 0 ? `${esc(t.slice(0, at))}<bdi class="ci-chip-n">${esc(c.who)}</bdi>${esc(t.slice(at + c.who.length))}` : litEmoji(esc(t));
    return `<span class="ci-chip ${esc(c.kind ?? '')}"${c.minor ? ' data-minor="1"' : ''}${c.keep ? ' data-keep="1"' : ''}${at >= 0 ? ` title="${esc(t)}"` : ''}>${body}</span>`;
  }

  // ---------- text ----------
  function typeText(lines, done) {
    // the hidden ghost holds the full text: the box has its final height at any width while the live line types
    // (fit() measures the final size, nothing grows under a finger)
    const full = lines.map((l) => accentHtml(l)).join('<br>');
    $.ghost.innerHTML = `<span>${full}</span>`;
    $.text.innerHTML = '';
    if (isReduced()) {
      $.text.innerHTML = full;
      return done?.();
    }
    const plain = [...lines.join('\n')]; // (whole characters: no half emoji on the way)
    let i = 0;
    const step = () => {
      if (!cur || cur.typing !== step) return;
      i = Math.min(plain.length, i + 2);
      $.text.innerHTML = i < plain.length ? accentHtml(plain.slice(0, i).join('')) : full;
      if (i < plain.length) cur.timers.push(setTimeout(step, 22));
      else {
        cur.typing = null;
        done?.();
      }
    };
    cur.typing = step;
    cur.full = full;
    step();
  }

  // ---------- one cut-in ----------
  let leaveScene = null; // audio mix while a cut-in is open
  function sceneSound(spec) {
    const name = spec.kind === 'mc' ? 'studio' : ['holidayStarted', 'holidayResult'].includes(spec.anchorType) || spec.prompt?.kind === 'holiday' ? 'holiday' : ['island', 'islandPick', 'reversal', 'allIn'].includes(spec.prompt?.kind) || spec.island || spec.race ? 'island' : spec.prompt ? 'prompt' : 'cutin';
    const next = audio?.enterScene?.(name, { fade: 0.4 }) ?? null;
    leaveScene?.();
    leaveScene = next;
  }
  function setPhase(item, phase) {
    item.phase = phase;
    overlay.dataset.phase = phase;
    renderPlate(item.spec);
  }

  /** 인생 갈림길 over the live board: its camera / lane lights while the choice is open (null = the usual picture). */
  let road = null;
  function openRoad(spec) {
    endRoad();
    road = spec?.prompt?.kind === 'routeChoice' && spec.prompt.forMe?.length ? onBoard?.() ?? null : null;
    overlay.classList.toggle('onboard', !!road);
    document.body?.classList.toggle('cutin-board', !!road);
  }
  function endRoad() {
    road?.end();
    road = null;
  }

  function render(item) {
    const { spec } = item;
    openRoad(spec);
    const fresh = overlay.hidden;
    overlay.hidden = false;
    overlay.classList.remove('leaving', 'enter', 'open', 'swap', 'racing');
    overlay.classList.toggle('prompt', !!spec.prompt);
    overlay.classList.toggle('mine', !!spec.prompt?.forMe?.length);
    overlay.classList.toggle('lotto', !!spec.lotto || !!spec.kuji);
    overlay.classList.toggle('market', !!spec.market);
    overlay.classList.toggle('holiday-res', !!spec.holiday?.rows?.length);
    overlay.dataset.kind = spec.prompt ? 'prompt' : spec.kind ?? 'event';
    overlay.dataset.key = spec.key ?? '';
    overlay.setAttribute('aria-label', spec.tag || '이벤트');
    applyTheme(spec);
    renderTools();
    sceneSound(spec);
    for (const k of ['cast', 'fx', 'rain', 'panels', 'set', 'say', 'mood', 'extra', 'chips', 'reacts', 'intro', 'over', 'text', 'ghost']) $[k].innerHTML = '';
    $.over.hidden = true;
    $.intro.hidden = true;
    $.view.hidden = false;
    $.chips.classList.remove('open');
    $.progress.classList.remove('run');
    $.plate.innerHTML = '';
    delete $.who.dataset.mc;
    item.els = null;
    renderBg(spec.scene);
    $.tag.innerHTML = litEmoji(esc(spec.tag ?? ''));
    $.tag.hidden = !spec.tag;
    $.era.textContent = spec.era ?? '';
    $.era.hidden = !spec.era;
    // name pill of the dialogue box: the acting character (the place is on the window's tag)
    $.who.textContent = spec.kind === 'mc' || (!colorOf(spec) && !spec.prompt) ? '' : (spec.who ?? '').split(' · ')[0];
    $.who.hidden = !$.who.textContent;
    void overlay.offsetWidth;
    overlay.classList.add(fresh ? 'open' : 'swap');
    if (fresh) {
      audio?.play('wipe');
      openedAt = Date.now();
    }

    const p = spec.prompt;
    const env = { reduced: isReduced(), fast: isFast(), deadlineLeft: p?.deadlineAt ? p.deadlineAt - now() : null };
    const introType = road ? 'fork' : p?.forMe?.length ? introTile({ prompt: p }) : spec.intro ?? null;
    const plan = phasePlan({ autoMs: spec.autoMs, prompt: !!p, own: spec.own || !!p?.forMe?.length || isOwnItem(item), intro: introType, chance: spec.chance, card: spec.card, panelMs: spec.panelMs }, env);
    item.plan = plan;
    if (item.introDone) plan.introMs = 0; // the same decision, re-opened after an update
    const eraMs = spec.eraCard && !env.reduced && !env.fast ? SHOW.eraMs : 0;
    const wheel = () => (plan.wheelMs ? playWheel(item, () => play(item)) : play(item));
    if (eraMs) playIntro(item, eraCardHtml(spec.eraCard, { figures: eraFigures(spec), bg: sceneBg(spec.eraCard.scene).url }), eraMs, 'era', wheel);
    else if (plan.introMs && road) {
      // first the whole fork with its three signs, then the cards slide in
      road.frame({ top: 0.12, bottom: 0.08, left: 0.05, right: 0.05 });
      playIntro(item, '', plan.introMs, 'land', wheel);
    } else if (plan.introMs) {
      const world = dataWorld(getMeta());
      playIntro(item, tileIntroHtml(introType, { world, meta: getMeta() }), plan.introMs, 'land', wheel);
    } else wheel();
  }

  /** Full-screen card in front of the window (tile intro, era title); a tap skips it. */
  function playIntro(item, html, ms, sfx, next) {
    setPhase(item, 'intro');
    $.intro.innerHTML = html;
    $.intro.hidden = false;
    $.intro.classList.toggle('era', !!item.spec.eraCard);
    audio?.play(sfx);
    let done = false;
    item.skip = () => {
      if (done || cur !== item) return;
      done = true;
      item.skip = null;
      item.introDone = true;
      $.intro.hidden = true;
      $.intro.innerHTML = '';
      next();
    };
    later(item, () => item.skip?.(), ms);
  }
  const eraFigures = (spec) =>
    (spec.characters ?? [])
      .slice(0, 8)
      .map((c, i) => `<span class="ce-fig" style="--i:${i}">${portraitHtml(c, { size: 150, crop: 'full' })}</span>`)
      .join('');

  /** The ○ / × roulette: turns to the segment of the real result, then the illustration follows. A tap skips it. */
  function playWheel(item, next) {
    const plan = item.spec.chance;
    setPhase(item, 'wheel');
    $.view.hidden = true;
    $.over.innerHTML = plan.meter ? '' : chanceHtml(plan);
    $.over.hidden = false;
    $.next.hidden = true;
    $.ghost.innerHTML = `<span>${esc(SUSPENSE)}</span>`;
    $.text.textContent = SUSPENSE;
    const finish = () => {
      if (done || cur !== item) return;
      done = true;
      item.skip = null;
      $.over.hidden = true;
      $.over.innerHTML = '';
      $.view.hidden = false;
      next();
    };
    let done = false;
    item.skip = finish;
    fit();
    if (plan.meter) return playThrill($.over, plan, { char: (item.spec.characters ?? []).find((c) => c.id === item.spec.currentId) ?? null, later: (fn, ms) => later(item, fn, ms), alive: () => !done && cur === item, audio, done: finish }); // 아슬아슬
    const ring = $.over.querySelector('.cw-ring');
    const rows = [...$.over.querySelectorAll('.cw-row')];
    const n = plan.segs.length;
    const end = wheelStop(plan.stop, n, { turns: 4 });
    const t0 = performance.now();
    let at = -1;
    const put = (rot) => {
      ring.style.transform = `rotate(${rot}deg)`;
      const i = wheelIndex(rot, n);
      if (i === at) return;
      rows[at]?.classList.remove('on');
      rows[(at = i)]?.classList.add('on');
    };
    audio?.rouletteTicks?.(SHOW.wheelSpinMs);
    const step = () => {
      if (done || cur !== item) return;
      const k = Math.min(1, (performance.now() - t0) / SHOW.wheelSpinMs);
      put(end * (1 - (1 - k) ** 3.2));
      if (k < 1) return requestAnimationFrame(step);
      put(end);
      $.over.firstElementChild?.classList.add('stopped');
      rows[plan.stop]?.classList.add('hit');
      audio?.play(plan.win ? 'ding' : 'thud');
      later(item, finish, SHOW.wheelHoldMs);
    };
    step();
  }

  /** The illustration: cast, set pieces, sign, text; then the auto timer and (mine: a tap, else in time) the result card. */
  function play(item) {
    const { spec, plan } = item;
    setPhase(item, 'main');
    renderOptions(spec);
    $.chips.innerHTML = (spec.chips ?? []).map(chipHtml).join('');
    const els = renderCast(spec);
    item.els = els;
    if (spec.sign && spec.kind !== 'mc') $.say.innerHTML = signHtml(spec.sign);
    // no sign: the event's own glyph (🤕 🪖 🎓 …) stands there
    else if (spec.kind !== 'mc' && !spec.prompt && !spec.badge && els.length === 1 && els[0].m.glyph) $.say.innerHTML = `<span class="ci-emo">${emojiImg(els[0].m.glyph, { size: '100%' })}</span>`;
    overlay.classList.toggle('crowd', els.length > 1);
    overlay.classList.toggle('has-mc', spec.kind !== 'mc' && !!spec.mc?.length);
    overlay.classList.remove('mc-box');
    panels.render(item);
    if (hasPanel() && spec.kind !== 'mc') $.say.querySelector('.ci-emo')?.remove();
    const mood = spec.sign?.kind === 'sad' ? 'gloom' : spec.bigWin || ['gold', 'goal'].includes(spec.sign?.kind) ? 'rays' : !THRILL_PROMPTS.has(spec.prompt?.kind) && els.some((e) => e.m.emotion === 'shock') ? 'gloom' : '';
    $.mood.innerHTML = moodHtml(mood);
    if (spec.kind === 'mc') renderStudio(item);
    else if (spec.mc?.length) renderSmallMc(item);
    overlay.classList.add('enter');
    audio?.play(spec.sfx ?? pres().tones?.[spec.tone]?.sfx ?? 'pop');
    if (spec.kind !== 'mc') typeText(spec.text ?? [], null);
    if (spec.kind !== 'mc') renderBubble(spec, els, { wait: !isReduced() });
    // a race tells its result when the horses are home: till then sign, words, chips and faces wait (a tap: straight to the end)
    const race = spec.race && !isReduced() ? 450 + spec.race.durationMs : 0;
    overlay.classList.toggle('racing', race > 0);
    if (race) {
      item.typing = null;
      $.text.textContent = SUSPENSE;
      item.skip = () => {
        item.skip = null;
        overlay.classList.remove('racing');
        const track = $.panels.querySelector('.sm-race');
        if (track) track.className = 'sm-race still';
        typeText(spec.text ?? [], null);
        speak();
      };
      later(item, () => item.skip?.(), race);
    }
    fit();
    // keyposes after the entry squash: the target pose + marks, the speech bubble pops, a big win jumps
    const speak = () => {
      for (const e of els) {
        e.av.setState({ pose: e.m.pose, emotion: e.m.emotion });
        addMarks(e);
      }
      item.spoke = true;
      $.say.querySelector('.ci-bubble')?.classList.remove('wait');
      if (spec.line) audio?.play('babble', { seed: spec.line.length, count: Math.min(6, 2 + Math.floor(spec.line.length / 6)) });
      const main = els.find((e) => e.m.char.id === spec.speaker) ?? els[0];
      // the speaker's mouth flaps while the bubble line is read (rig `talk`), unless a one-shot action plays
      if (spec.line && main && !['jump', 'shock'].includes(main.m.pose) && !isReduced()) main.av.talk?.(Math.min(2600, 500 + spec.line.length * 70));
      if (main?.m.emotion === 'cry') audio?.play('tears');
      if (main?.m.pose === 'shock' || (spec.tone === 'bad' && main?.m.emotion === 'shock')) screenShake($.win, { amp: 7, ms: 380 });
      if (spec.bigWin && main && !isReduced()) later(item, () => main.av.playSprite?.(), 450);
    };
    if (!race) later(item, speak, isReduced() ? 0 : 320);
    if (spec.autoMs && spec.kind !== 'mc' && spec.mc?.length && !spec.capMs) spec.autoMs = Math.max(spec.autoMs, (spec.line ? 1100 : 500) + mcScriptMs(spec.mc, { gap: 1200, hold: 1500 }));
    if (spec.autoMs) {
      later(item, () => close('auto'), spec.autoMs); // 'auto' → onClose tells auto from tap
      $.progress.style.setProperty('--ci-auto', `${spec.autoMs}ms`);
      void $.progress.offsetWidth;
      $.progress.classList.add('run');
      if (plan.cardAt != null) later(item, () => showCard(item), plan.cardAt);
    }
    $.next.hidden = !!spec.prompt?.forMe?.length;
    requestAnimationFrame(() => {
      if (cur !== item) return;
      if (spec.prompt?.forMe?.length) selectFirst();
      else $.next.focus({ preventScroll: true });
    });
  }

  /** Result card in place of the illustration: status card (stats / money count up) or job card. */
  function showCard(item) {
    const c = item.spec.card;
    if (!c || item.phase !== 'main') return false;
    cur.typing = null;
    const meta = getMeta();
    const color = playerColor(colorRoom(item.spec), c.char.id);
    setPhase(item, 'card');
    $.view.hidden = true;
    $.over.innerHTML = `<div class="ci-result">${
      c.job ? jobCardHtml(c.char, { ...c.job, jobs: meta?.jobs, art: artFor('job', c.job.jobId), color }) : statusCardHtml(c.char, { room: item.spec.room ?? null, meta, color, changed: c.changed, artFor })
    }</div>`;
    $.over.hidden = false;
    hydratePortraits($.over);
    if (!c.job) {
      runStatusCard($.over, { reduced: isReduced() });
      const d = Number(c.changed.money) || 0;
      later(item, () => (d ? audio?.money?.(d) : audio?.play(Object.values(c.changed).some((x) => x > 0) ? 'stat_up' : 'stat_down')), 250);
      typeText([changeText(c.char.name, c.changed, { lost: c.lost })]);
    }
    fit();
    return true;
  }

  // ---------- options ----------
  function renderOptions(spec) {
    const p = spec.prompt;
    $.wait.innerHTML = '';
    // keep the option buttons when only the answered list changed (others answering a group prompt):
    // rebuilding them would swallow a click that's in flight
    const optKey = p?.forMe?.length ? `${p.promptId}|${p.forMe[0].id}|${p.forMe.length}` : '';
    if (!optKey || $.options.dataset.key !== optKey) {
      $.options.innerHTML = '';
      $.options.dataset.key = optKey;
      $.options.dataset.kind = p?.kind ?? '';
      // a new prompt / my next character: taps are ignored for a moment (a late tap meant for the previous one)
      optionsAt = performance.now();
      $.options.classList.remove('arming', 'asking');
      if (optKey) {
        void $.options.offsetWidth;
        $.options.classList.add('arming');
      }
    }
    if (!p) return;
    if (p.forMe?.length && !$.options.childElementCount) {
      const who = p.forMe[0];
      const head = p.forMe.length > 1 || who.id !== p.charId ? `<p class="ci-opt-who">${esc(who.name)}의 선택${p.forMe.length > 1 ? ` <small>(내 캐릭터 ${p.forMe.length}명 남음)</small>` : ''}</p>` : '';
      $.options.innerHTML = `${head}${spec.king ? kingRibbonHtml(p) : ''}${cardOptionsHtml(p, who) ?? pillsHtml(p, who)}`;
      $.options.classList.toggle('many', p.options.length >= 6);
      pinWayOut();
      hydratePortraits($.options);
      for (const b of $.options.querySelectorAll('button')) b.dataset.sfx = 'off'; // the pick has its own sound
    }
    syncVoters($.options, p); // 친구 사건: who has answered
    const waiting = p.waitingNames ?? [];
    if (!p.forMe?.length && waiting.length) $.wait.innerHTML = `${emojiImg('⏳', { size: '1.2em' })} ${esc(waiting.join(', '))}의 선택을 기다리는 중…`;
    if (p.deadlineAt) $.wait.innerHTML += ` <span class="ci-deadline" data-deadline="${p.deadlineAt}"></span>`;
    tickDeadline();
  }

  /**
   * The options scroll when a small screen has no room for all of them (fade + ▼ while there is more below); the way out of the decision
   * (그냥 지나가기, 나가기, 구경만 하기 …) always stands under them.
   */
  function pinWayOut() {
    const list = document.createElement('div');
    list.className = 'ci-optscroll';
    list.append(...$.options.childNodes);
    list.addEventListener('scroll', () => markEnd(list), { passive: true });
    const more = document.createElement('i');
    more.className = 'ci-optmore';
    more.setAttribute('aria-hidden', 'true');
    $.options.append(list, more);
    const all = [...list.querySelectorAll('.ci-opt')];
    const out = all.at(-1);
    if (all.length < 2 || !WAY_OUT.has(out.dataset.choose)) return;
    const foot = document.createElement('div');
    foot.className = 'ci-optfoot';
    foot.append(out.closest('.isl-sides') ?? out);
    $.options.append(foot);
  }

  /** Plain options: dark pills with the label in the middle, a small line and badges under it. */
  function pillsHtml(p, who) {
    return `<div class="ci-opt-list" style="--n:${p.options.length}">${p.options
      .map(
        (o) =>
          `<button type="button" class="ci-opt pill${o.desc || o.badges?.length ? ' has-desc' : ''}${o.disabled ? ' off' : ''}" data-choose="${esc(o.id)}" data-prompt="${esc(p.promptId)}" data-char="${esc(who.id)}"${o.disabled ? ' disabled' : ''}>${
            o.icon ? `<span class="c-icon">${emojiImg(o.icon, { size: '1.35em' })}</span>` : ''
          }<span class="ci-opt-l">${esc(o.label)}</span>${o.desc ? `<small class="ci-opt-desc">${esc(o.desc)}</small>` : ''}${
            o.badges?.length ? `<span class="ci-opt-badges">${o.badges.map((b) => (typeof b === 'string' ? `<span class="ci-opt-badge">${esc(b)}</span>` : `<span class="ci-opt-badge${b.miss ? ' miss' : ''}${b.card ? ' req-card' : ''}"${b.miss ? ' title="아직 없어요"' : ''}>${b.miss ? '✗ ' : ''}${esc(b.text)}</span>`)).join('')}</span>` : ''
          }</button>`,
      )
      .join('')}</div>`;
  }
  /** Game cards by kind (상점, 매물, 직업 제안, 새 친구, 산사 / 제주 / 인생역전, 토벌 / 검정, 한방역전섬 / 대회 / 경매 …); null = plain pills. */
  function cardOptionsHtml(p, who) {
    const base = { meta: getMeta(), btnClass: 'ci-opt', won, artFor };
    if (p.kind === 'routeChoice') return routeOptionsHtml(p, who, base);
    if (p.kind === 'shop') return shopOptionsHtml(p, who, base);
    if (p.kind === 'house') return houseOptionsHtml(p, who, { ...base, room: p.room ?? null });
    if (p.kind === 'jobOffer' || p.kind === 'hiddenJobOffer') return jobOptionsHtml(p, who, { jobs: getMeta()?.jobs, cards: getMeta()?.cards, artFor });
    return friendOptionsHtml(p, who, { ...base, characters: p.room?.characters ?? [] }) ?? remodelOptionsHtml(p, who, base) ?? wishOptionsHtml(p, who, { ...base, room: p.room ?? null }) ?? submapOptionsHtml(p, who, base) ?? seniorOptionsHtml(p, who, base) ?? worldOptionsHtml(p, who, { ...base, art: false }) ?? familyOptionsHtml(p, who, base);
  }

  function tickDeadline() {
    for (const d of overlay.querySelectorAll('[data-deadline]')) {
      const left = Math.max(0, Math.ceil((Number(d.dataset.deadline) - now()) / 1000));
      d.textContent = `남은 시간 ${left}초`;
      d.classList.toggle('urgent', left <= 5);
    }
  }
  const ticker = setInterval(tickDeadline, 250);

  // the selected option (yellow + pointer hand): follows the mouse and the keyboard focus
  const enabledOptions = () => [...($.options.querySelector('.ci-ask') ?? $.options).querySelectorAll('.ci-opt:not(:disabled)')];
  function select(btn, { focus = false } = {}) {
    if (!btn) return;
    for (const b of $.options.querySelectorAll('.ci-opt.sel')) if (b !== btn) b.classList.remove('sel');
    btn.classList.add('sel');
    road?.focus(btn.dataset.choose ?? null);
    if (focus) {
      btn.focus({ preventScroll: true });
      // only the list scrolls (scrollIntoView would push the picture out of its window, too)
      const list = btn.closest('.ci-optscroll');
      if (list) {
        const r = btn.getBoundingClientRect();
        const q = list.getBoundingClientRect();
        if (r.bottom > q.bottom - 36) list.scrollTop += r.bottom - q.bottom + 36;
        else if (r.top < q.top + 6) list.scrollTop += r.top - q.top - 6;
      }
    }
  }
  /** The cursor starts on the harmless option (the prompt's default) when there is one, else on the first. */
  function selectFirst() {
    const list = enabledOptions();
    const b = list.find((x) => x.dataset.choose === String(cur?.spec.prompt?.defaultOptionId ?? '')) ?? list[0];
    if (!b) return;
    if (finePointer()) select(b, { focus: true });
    else b.focus({ preventScroll: true }); // touch: nothing looks chosen before a tap
  }
  /** Half the cash or more at stake: 「정말 전 재산을 걸까요?」 over the options, the cursor on 아니요. */
  let askFor = null;
  function askStake(opt, q) {
    closeAsk();
    const box = document.createElement('div');
    box.className = 'ci-ask';
    box.setAttribute('role', 'alertdialog');
    box.setAttribute('aria-label', q.text);
    box.innerHTML = `<div class="ci-ask-card"><b>${esc(q.text)}</b><small>${esc(q.sub)}</small><div class="ci-ask-row"><button type="button" class="ci-opt" data-ask="no" data-sfx="off">아니요</button><button type="button" class="ci-opt" data-ask="yes" data-sfx="off">네, 걸게요</button></div></div>`;
    $.options.appendChild(box);
    $.options.classList.add('asking');
    askFor = opt;
    select(box.querySelector('[data-ask="no"]'), { focus: true });
    audio?.ui?.('select');
  }
  function closeAsk() {
    const box = $.options.querySelector('.ci-ask');
    if (!box) return null;
    const opt = askFor;
    box.remove();
    $.options.classList.remove('asking');
    askFor = null;
    return opt;
  }
  $.options.addEventListener('pointerover', (ev) => {
    if (ev.pointerType === 'touch') return;
    const b = ev.target.closest('.ci-opt:not(:disabled)');
    if (b && !b.classList.contains('sel')) select(b);
  });
  $.options.addEventListener('focusin', (ev) => {
    const b = ev.target.closest('.ci-opt');
    if (b?.matches(':focus-visible')) select(b);
  });

  // ---------- queue ----------
  /** Warm the cast's art so the window opens with the characters in place (capped wait). */
  function preloadCast(spec) {
    preloadMc(spec.mc, findAsset); // (never waited for: the dogs come after the window)
    const cast = (spec.cast ?? []).slice(0, (spec.cast ?? []).some((m) => m.role) ? MAX_CAST : 3);
    if (!cast.length) return Promise.resolve();
    const jobs = cast.map((m) => preloadChara(m.char).catch(() => {}));
    const cap = spec.prompt ? Math.min(300, CAST_PRELOAD_MS) : CAST_PRELOAD_MS;
    return Promise.race([Promise.all(jobs), new Promise((r) => setTimeout(r, cap))]);
  }

  /** Something of mine is running that a cut-in must not cover (the aim gauge): event cut-ins wait, `poke()` asks again. */
  const held = () => !!hold?.() && q[0] !== promptItem?.item;
  function pump() {
    if (!cur && q.length && held()) return;
    if (cur || !q.length) {
      if (!cur && !q.length) {
        overlay.hidden = true;
        document.body?.classList.remove('cutin-open', 'cutin-board');
        leaveScene?.();
        leaveScene = null;
        for (const cb of [...idle]) cb();
      }
      return;
    }
    const it = q.shift();
    cur = it;
    cur.timers = [];
    cur.phase = 'loading';
    cur.loading = true;
    const start = () => {
      if (cur !== it) return; // closed / pre-empted while the cast was loading
      it.loading = false;
      it.shownAt = Date.now();
      document.body?.classList.add('cutin-open');
      try {
        render(it);
        if (it.closeBy != null) it.timers.push(setTimeout(() => cur === it && close(), Math.max(0, it.closeBy - Date.now())));
      } catch (err) {
        console.warn('[cutin]', err);
        cur = null;
        it.resolve(false);
        pump();
      }
    };
    let pre = null;
    try {
      pre = isReduced() ? null : preloadCast(it.spec);
    } catch {
      pre = null;
    }
    if (pre) pre.then(start, start);
    else start();
  }

  function close(result = true) {
    const it = cur;
    if (!it) return;
    for (const t of it.timers) clearTimeout(t);
    cur = null;
    it.skip = null;
    endRoad();
    const last = !q.length;
    if (!it.loading && last) overlay.classList.add('leaving'); // iris out; another cut-in behind it only swaps the stage
    try {
      it.opts?.onClose?.(result);
    } catch (err) {
      console.warn('[cutin] onClose', err);
    }
    it.resolve(result);
    setTimeout(pump, isReduced() ? 0 : last && !it.loading ? WIPE_OUT_MS - 20 : 90);
  }

  function enqueue(spec, opts = {}) {
    return new Promise((resolve) => {
      q.push({ spec, opts, resolve, timers: [] });
      if (!cur) pump();
    });
  }

  function toSpecs(input, opts) {
    if (!input) return [];
    if (input.anchor) return [stageSpec(specFromGroup(input, opts), input, opts)];
    if (input.tone && input.text && input.cast) return [input.kind === 'highlight' && !input.sign ? { ...input, sign: highlightSign(input.tone, input.ref, { meta: getMeta(), amount: input.amount ?? 0 }) } : input]; // prebuilt spec
    if (input.type) {
      const gs = planCutins([{ ...input, cutin: true }]);
      return gs.map((g) => stageSpec(specFromGroup(g, opts), g, opts));
    }
    return [];
  }

  // ---------- interaction ----------
  function advance() {
    if (!cur) return;
    if (cur.skip) return cur.skip(); // intro card / roulette
    if (cur.typing) {
      cur.typing = null;
      $.text.innerHTML = cur.full ?? $.text.innerHTML;
      return;
    }
    if (cur.spec.prompt?.forMe?.length) return; // must choose
    if (cur.spec.prompt) {
      // spectator: dismiss the waiting cut-in (it closes for good when the prompt resolves)
      cur.dismissed = true;
      return close(false);
    }
    if ((cur.spec.own || isOwnItem(cur)) && showCard(cur)) return; // my result card first
    close(true);
  }

  let optionsAt = 0;
  overlay.addEventListener('click', (ev) => {
    if (ev.target.closest('[data-ci-exit]')) {
      exitHandler?.();
      return;
    }
    const ask = ev.target.closest('[data-ask]');
    if (ask) {
      const asked = closeAsk();
      select(asked, { focus: true });
      if (ask.dataset.ask === 'yes' && asked) choose(asked);
      else audio?.ui?.('close');
      return;
    }
    const opt = ev.target.closest('[data-choose]');
    if (opt && cur?.opts?.onChoose && performance.now() - optionsAt < PROMPT_GUARD_MS) return; // A5 input guard
    if (opt && cur?.opts?.onChoose) {
      const p = cur.spec.prompt;
      const q = bigStake(p, p?.options?.find((x) => String(x.id) === opt.dataset.choose), { cash: p?.forMe?.[0]?.money });
      if (q) askStake(opt, q);
      else choose(opt);
      return;
    }
    if (ev.target.closest('[data-ci-act="chips"]')) {
      $.chips.classList.toggle('open');
      fit();
      return;
    }
    if (ev.target.closest('[data-ci-act="mute"]')) {
      audio?.toggleMuted();
      renderTools();
      return;
    }
    if (ev.target.closest('.ci-options') && cur?.spec.prompt?.forMe?.length && !cur.skip) return;
    advance();
  });
  /** My pick goes to the server; the options stay locked unless it was refused. */
  function choose(opt) {
    const p = cur.spec.prompt;
    const o = p?.options?.find((x) => String(x.id) === opt.dataset.choose) ?? null;
    if (o) lastChoice.set(opt.dataset.char, { kind: p.kind, promptId: p.promptId, optionId: String(o.id), chance: o.chance, desc: o.desc ?? '', label: o.label ?? '' });
    select(opt);
    for (const b of overlay.querySelectorAll('.ci-opt')) b.disabled = true;
    opt.classList.add('picked');
    if (audio?.ui) audio.ui('confirm');
    else audio?.play('pop');
    Promise.resolve(cur.opts.onChoose({ characterId: opt.dataset.char, promptId: opt.dataset.prompt, optionId: opt.dataset.choose })).then((ok) => {
      if (ok === false) for (const b of overlay.querySelectorAll('.ci-opt:not(.off)')) b.disabled = false;
    });
  }
  document.addEventListener('keydown', (ev) => {
    if (overlay.hidden || !cur) return;
    if (ev.target.closest?.('input, textarea, select')) return;
    if (document.body.classList.contains('stamp-open')) return; // the stamp tray lies on top: the keys are its own
    const mine = !!cur.spec.prompt?.forMe?.length;
    if (mine && !cur.skip && ARROWS.has(ev.key)) {
      const list = enabledOptions();
      const i = list.findIndex((b) => b.classList.contains('sel'));
      const at = nextOption(list.map((b) => b.getBoundingClientRect()).map((r) => ({ x: r.x, y: r.y, w: r.width, h: r.height })), i, ev.key);
      if (at >= 0) {
        ev.preventDefault();
        select(list[at], { focus: true });
        audio?.ui?.('hover');
      }
      return;
    }
    if (ev.key === 'Enter' || ev.key === ' ' || ev.key === 'Spacebar') {
      // buttons inside the cut-in (▼, options, sound) activate natively → click handler; don't advance twice
      if (ev.target.closest?.('button') && overlay.contains(ev.target) && !(mine && cur.skip)) return;
      ev.preventDefault(); // keep Enter/Space from pressing board buttons hidden behind the overlay
      advance();
    } else if (ev.key === 'Escape') {
      if (!mine) advance();
      else select(closeAsk(), { focus: true });
    }
  });

  // ---------- prompts ----------
  let promptItem = null;
  let exitHandler = null;
  /** My own cut-in (my character / involves mine; `opts.own` from the caller wins). */
  function isOwnItem(it) {
    return !!(it?.opts?.own ?? it?.spec?.own);
  }
  const dismissedPrompts = new Set();

  const api = {
    /** Show (queued) one cut-in: a planCutins group, an engine event, or a prebuilt spec. */
    show(input, opts = {}) {
      const specs = toSpecs(input, opts);
      if (!specs.length) return Promise.resolve(false);
      return Promise.all(specs.map((s) => enqueue(s, opts))).then((r) => r.every(Boolean));
    },
    /** Queue several groups/events. */
    queue(list, opts = {}) {
      return Promise.all((list ?? []).map((g) => api.show(g, opts)));
    },
    specFromGroup,
    studioSpec,
    /**
     * Prompt cut-in from `room.turn.pending`: options for my characters, a waiting screen for others.
     * Re-calling with the same prompt updates it in place (e.g. my next character, answered list).
     */
    showPrompt(p, opts = {}) {
      if (!p) return;
      const forMe = opts.forMe ?? [];
      const key = `${p.promptId}:${forMe[0]?.id ?? '-'}:${(p.answered ?? []).length}`;
      if (!forMe.length && dismissedPrompts.has(p.promptId)) return;
      if (promptItem && promptItem.promptId === p.promptId) {
        if (promptItem.key === key) return;
        promptItem.key = key;
        const spec = promptSpec(p, opts);
        if (cur && cur === promptItem.item) {
          cur.spec = spec;
          if (cur.skip) return; // still behind its tile card: play() draws the latest spec
          overlay.classList.toggle('mine', !!forMe.length);
          applyTheme(spec);
          renderOptions(spec);
          renderPlate(spec);
          $.next.hidden = !!forMe.length;
          fit();
          if (forMe.length && !$.options.querySelector('.ci-opt.sel, .ci-opt:focus')) selectFirst();
        } else promptItem.item.spec = spec;
        return;
      }
      api.closePrompt();
      const spec = promptSpec(p, opts);
      const item = { spec, opts: { onChoose: opts.onChoose }, timers: [] };
      promptItem = { promptId: p.promptId, key, item };
      new Promise((resolve) => {
        item.resolve = resolve;
        if (opts.urgent) q.unshift(item); // my prompt jumps the queue (see preempt)
        else q.push(item);
        if (!cur) pump();
      }).then((r) => {
        if (r === false && promptItem?.item === item && !forMe.length) dismissedPrompts.add(p.promptId);
        if (promptItem?.item === item) promptItem = null;
      });
    },
    /** Close the prompt cut-in (resolved / no longer mine). */
    closePrompt(promptId) {
      if (!promptItem || (promptId && promptItem.promptId !== promptId)) return;
      const { item } = promptItem;
      promptItem = null;
      if (cur === item) close(true);
      else {
        const i = q.indexOf(item);
        if (i >= 0) q.splice(i, 1);
        item.resolve?.(true);
      }
    },
    get promptId() {
      return promptItem?.promptId ?? null;
    },
    /**
     * A prompt of mine is waiting: drop every queued event cut-in (their promises resolve false) and close the
     * one on screen after at most `keepMs` in total. The prompt cut-in itself is kept. → number dropped
     */
    preempt({ keepMs = PREEMPT_KEEP_MS, keepOwn = false, onDrop = null } = {}) {
      let dropped = 0;
      const kept = (it) => it === promptItem?.item || (keepOwn && isOwnItem(it));
      for (let i = q.length - 1; i >= 0; i--) {
        const it = q[i];
        if (kept(it)) continue;
        q.splice(i, 1);
        try {
          onDrop?.(it.spec);
        } catch {
          /* ignore */
        }
        it.resolve(false);
        dropped++;
      }
      if (cur && !kept(cur)) {
        const it = cur;
        if (it.loading) {
          close(false);
          dropped++;
        } else {
          const by = (it.shownAt ?? Date.now()) + keepMs;
          if (it.closeBy == null || by < it.closeBy) {
            it.closeBy = by;
            it.timers.push(setTimeout(() => cur === it && close(false), Math.max(0, by - Date.now())));
          }
        }
      }
      return dropped;
    },
    /** Something other than my own / prompt cut-ins is on screen or queued (my turn pre-empts those). */
    busyOthers: () => (!!cur && cur !== promptItem?.item && !isOwnItem(cur)) || q.some((it) => it !== promptItem?.item && !isOwnItem(it)),
    /** Exit button (「나가기」) inside the cut-in top bar: the top bar is covered while a cut-in is open (A6). */
    setExit(fn) {
      exitHandler = typeof fn === 'function' ? fn : null;
      $.exit.hidden = !exitHandler;
    },
    /** `hold()` may have changed (the aim gauge closed): play what waited. */
    poke() {
      if (!cur && q.length) pump();
    },
    /** Another room / the room was left: prompt ids start again at pr1, nothing remembered about them may survive. */
    reset() {
      api.hide();
      dismissedPrompts.clear();
      lastChoice.clear();
      $.options.innerHTML = '';
      $.options.dataset.key = '';
    },
    /** Drop queued (not yet shown) event cut-ins, e.g. at game over. */
    clearQueue() {
      for (let i = q.length - 1; i >= 0; i--) {
        const it = q[i];
        if (it === promptItem?.item) continue;
        q.splice(i, 1);
        it.resolve(false);
      }
    },
    /** Close everything. */
    hide() {
      for (const it of q.splice(0)) it.resolve(false);
      promptItem = null;
      close(false);
    },
    /** Emoji reaction chip under the illustration window. */
    reaction({ emoji, name } = {}) {
      if (overlay.hidden || !emoji) return false;
      const chip = document.createElement('span');
      chip.className = 'ci-react';
      chip.textContent = `${emoji} ${name ?? ''}`.trim();
      $.reacts.appendChild(chip);
      while ($.reacts.childElementCount > 3) $.reacts.firstElementChild.remove();
      setTimeout(() => chip.remove(), 4000);
      return true;
    },
    /** The opaque overlay hides everything behind it (between its opening and its closing wipe): the 3D board needn't draw. */
    covers: () => !overlay.hidden && !road && !overlay.classList.contains('leaving') && Date.now() - openedAt > WIPE_IN_MS,
    /** True while a cut-in is shown or queued (prompt waiting screens included). */
    busy: () => !!cur || q.length > 0,
    /** Busy with something other than a (persistent) prompt cut-in. */
    busyEvents: () => (!!cur && cur !== promptItem?.item) || q.some((it) => it !== promptItem?.item),
    size: () => q.length + (cur ? 1 : 0),
    current: () => cur?.spec ?? null,
    whenIdle() {
      if (!api.busy()) return Promise.resolve();
      return new Promise((resolve) => {
        const cb = () => {
          idle.delete(cb);
          resolve();
        };
        idle.add(cb);
      });
    },
    onIdle(cb) {
      idle.add(cb);
      return () => idle.delete(cb);
    },
    /** Something above the overlay (the trade strip) changed its height. */
    refit: () => cur && scheduleFit(),
    element: overlay,
    destroy() {
      clearInterval(ticker);
      fitObserver?.disconnect();
      api.hide();
      overlay.remove();
    },
  };
  return api;
}
