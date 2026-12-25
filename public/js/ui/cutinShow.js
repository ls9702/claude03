// Cut-in show rules (pure: no DOM; node-tested in test/client-cutinShow.test.js) — what a cut-in adds around its illustration, the way a
// console party game stages a tile event:
//
//   introTile(spec)          → the tile card shown for ~0.8 s before my own event / decision (「월급날」, 「하트 칸」 …)
//   signFor(anchor, …)       → giant lettering on a marquee board (「승진!」 「합격!」 「대박!」 「GOAL!」 「청년 시대」 …)
//   chancePlan(anchor, …)    → the ○ / × roulette of an outcome the server rolled: ten segments in proportion to the real chance, the stop =
//                              the REAL result of the event (never decided here)
//   statusChange(g, charId)  → {int: +1, money: +30} for the status card; `changeText` = the sentence under it
//   bigStake(prompt, option) → 「정말 전 재산을 걸까요?」 before half the cash or more is at stake
//   phasePlan(spec, …)       → how long intro / roulette / illustration / result card take
//   nextOption(rects, i, k)  → keyboard selection of the option pills / cards
import { josa, won } from '../format.js';
import { STAT_INFO, STAT_KEYS, jobInfo } from '../shared/growth.js';
import { newCardOf } from './cutinChips.js';
import { submapSuccess, parseOptionId } from '../shared/submaps.js';
import { tileKey } from '../shared/tiles.js';
import { THRILL, thrillPlan, wishSign } from './wishCutins.js';

// ---------- tile intro ----------

/** Prompt kind → the tile (or moment) that opened it; kinds that are not listed have no intro card. */
const PROMPT_TILE = Object.freeze({
  shop: 'shop', routeChoice: 'stop', passTile: 'pass', habit: 'habit', club: 'club', exam: 'exam', jobTile: 'job', jobOffer: 'job', hiddenJobOffer: 'job',
  meet: 'heart', date: 'heart', propose: 'heart', house: 'house', hometown: 'hometown', temple: 'temple', jeju: 'jeju', reversal: 'reversal',
  hunt: 'hunt', weed: 'weed', island: 'island', contest: 'contest', auction: 'auction', groupGift: 'gift', holiday: 'holiday', career: 'graduate',
});
/** Outcomes without a prompt before them (their landing gave up its own cut-in). */
const ANCHOR_TILE = Object.freeze({ treasureFound: 'treasure', childBorn: 'heart' });

/** Tile (key: 'shop', 'star:3', 'heart:2' …) of the intro card, or null (no card). `spec` = {anchor?, prompt?}. */
export function introTile({ anchor = null, prompt = null } = {}) {
  if (prompt) return PROMPT_TILE[prompt.kind] === 'heart' && prompt.context?.king ? 'heart:2' : PROMPT_TILE[prompt.kind] ?? null;
  if (anchor?.type === 'landed') return anchor.tileType && anchor.tileType !== 'stop' ? tileKey(anchor) : null;
  return ANCHOR_TILE[anchor?.type] ?? null;
}

// ---------- marquee sign boards ----------

const MEET = { hire: '취업!', change: '전직!', hidden: '숨은 직업!', parttime: '알바 시작!' };
const TILE_SIGN = { salary: '월급날!', treasure: '보물 발견!' };

/**
 * Giant lettering for an anchor. `kind`: gold (bulb marquee, big good news) · love · career · era (title card) · goal · sad (flat, bad news) ·
 * soft (small board, minor good news).
 * @returns {{text: string, sub?: string, kind: string}|null}
 */
export function signFor(a, { meta = null, eraName = '', delta = 0, group = null } = {}) {
  const wish = wishSign(a, group); // 아슬아슬 · 보물 소원 · 보물섬 · 왕별 · 운없음
  if (wish !== undefined) return wish;
  if (newCardOf(group)) return { text: 'GET!', kind: 'soft' }; // its picture and name stand beside it
  switch (a?.type) {
    case 'eraTransition':
    case 'eraChanged': {
      const name = eraName || a.eraName || '';
      return name ? { text: /시대$/.test(name) ? name : `${name} 시대`, kind: 'era' } : null;
    }
    case 'routeChosen':
      return { text: '출발!', kind: { love: 'love', career: 'career' }[a.route] ?? 'gold' };
    case 'rankUp':
      return { text: '승진!', kind: 'gold', sub: a.rankName ?? '' };
    case 'jobChanged':
      return { text: MEET[a.reason] ?? '취업!', kind: a.reason === 'hidden' ? 'gold' : 'career', sub: jobInfo(a.jobId, meta?.jobs)?.name ?? '' };
    case 'hiddenJobUnlocked':
      return { text: '숨은 직업 해금!', kind: 'gold' }; // (its card with the name stands below)
    case 'educationChanged':
      return { text: '졸업!', kind: 'gold' };
    case 'injured':
      return { text: '부상…', kind: 'sad' };
    case 'militaryStart':
      return { text: '입대!', kind: 'career' };
    case 'militaryEnd':
      return { text: '전역!', kind: 'gold' };
    case 'finished':
      if (a.retired === 'bust') return { text: '쪽박…', kind: 'sad' };
      return { text: a.retired === 'early' ? '조기 은퇴' : a.retired === 'late' ? '노년 마감' : 'GOAL!', kind: a.retired === 'late' ? 'soft' : 'goal', sub: a.place ? `${a.place}등` : '' };
    case 'gameOver':
      return { text: 'FINISH!', kind: 'goal' };
    case 'proposed':
      return a.success ? { text: '같이 살자!', kind: 'love' } : { text: '다음에…', kind: 'sad' };
    case 'married':
      return { text: '집들이 파티!', kind: 'love' };
    case 'childBorn':
      return { text: '입양!', kind: 'love' };
    case 'childGrew':
      if (a.kind === 'dol') return { text: '입양 파티!', kind: 'love' };
      if (a.kind === 'job') return { text: '펫 스타 데뷔!', kind: 'gold' };
      if (a.kind === 'exam') return a.result === 'elite' ? { text: '우승!', kind: 'gold' } : a.result === 'college' ? { text: '입상!', kind: 'soft' } : { text: '아쉽다…', kind: 'sad' };
      return null;
    case 'met':
      return { text: a.match ? '찰떡궁합!' : '새 친구!', kind: 'love' };
    case 'schoolMeet':
      return { text: '첫 친구!', kind: 'love' };
    case 'houseBought':
      return { text: a.lucky ? '골드 매물!' : Number(a.tradeIn) > 0 ? '새 집으로!' : '내 집 마련!', kind: 'gold' }; // (집 갈아타기)
    case 'houseValueChanged':
      return Number(a.mult) >= 1 ? { text: '집값 급등!', kind: 'gold' } : { text: '집값 폭락…', kind: 'sad' };
    case 'itemBought':
      return { text: 'GET!', kind: 'soft' };
    case 'treasureFound':
      return { text: '보물 발견!', kind: 'gold' };
    case 'holidayStarted':
      return { text: `${a.name || '명절'} 대잔치!`, kind: 'gold' };
    case 'holidayResult':
      return { text: `${a.name || '명절'} 정산`, kind: 'soft' };
    case 'lottoDraw':
      return null;
    case 'cardBlocked':
      return { text: '방어 성공!', kind: 'gold' };
    case 'cardUsed':
      return a.cardId === 'pledge' ? { text: '모금!', kind: 'career' } : a.targetId ? { text: '뒤통수!', kind: 'sad' } : null;
    case 'huntResult':
      return a.success ? { text: '토벌 성공!', kind: 'gold' } : { text: '토벌 실패…', kind: 'sad' };
    case 'weedResult':
      if (a.action !== 'exam') return null;
      return a.success ? { text: '합격!', kind: 'gold' } : { text: '불합격…', kind: 'sad' };
    case 'islandResult':
      return (
        {
          jackpot: { text: '대박!!', kind: 'gold', sub: a.mult ? `×${a.mult}` : '' },
          win: { text: '적중!', kind: 'gold', sub: a.mult ? `×${a.mult}` : '' },
          lose: { text: '꽝…', kind: 'sad' },
          bust: { text: '쪽박…', kind: 'sad' },
          retire: { text: '조기 은퇴', kind: 'goal', sub: a.place ? `${a.place}등` : '' },
        }[a.result] ?? null
      );
    case 'contestResult':
      return a.place === 1 ? { text: '우승!', kind: 'gold' } : a.place === 2 ? { text: '입상!', kind: 'soft' } : { text: '탈락…', kind: 'sad' };
    case 'auctionResult':
      return a.fake ? { text: '가짜!', kind: 'sad' } : { text: '낙찰!', kind: Number(a.mult) >= 2 ? 'gold' : 'soft' };
    case 'submapResult': {
      const ok = submapSuccess(a);
      const { kind } = parseOptionId(a.optionId);
      if (kind === 'wish') return ok ? { text: '소원 성취!', kind: 'gold' } : { text: '다음 기회에…', kind: 'sad' };
      if (a.result === 'jackpot') return { text: '1등 대박!!', kind: 'gold' };
      if (kind === 'horse' || kind === 'lotto') return ok ? { text: kind === 'horse' ? '적중!' : '당첨!', kind: 'gold' } : { text: '꽝…', kind: 'sad' };
      return { trip: { text: '제주 여행!', kind: 'soft' }, rest: { text: '푹 쉬었다!', kind: 'soft' }, visit: { text: '다녀왔어!', kind: 'love' }, train: { text: '수련 완료!', kind: 'gold' }, retire: { text: '조기 은퇴', kind: 'goal' } }[a.result] ?? null;
    }
    case 'promptResolved':
      if (a.kind === 'exam') return a.result === 'elite' ? { text: '명문대 합격!', kind: 'gold' } : a.result === 'college' ? { text: '합격!', kind: 'gold' } : a.result === 'fail' ? { text: '불합격…', kind: 'sad' } : null;
      if (a.result === 'wishOk') return { text: '소원 성취!', kind: 'gold' };
      if (a.result === 'wishFail') return { text: '다음 기회에…', kind: 'sad' };
      if (a.kind === 'jobTile' && /fail/i.test(String(a.result))) return { text: '승진 실패…', kind: 'sad' };
      return null;
    case 'landed':
      if (a.tileType === 'salary') return { text: TILE_SIGN.salary, kind: 'gold' };
      if (a.tileType === 'event' && delta >= 100) return { text: '럭키!', kind: 'gold' };
      if (a.tileType === 'heart' && Number(a.grade) === 2 && !group?.homes?.length) return { text: '왕하트!', kind: 'love' };
      if (group?.homes?.some((f) => f.type === 'movingVoucher' && f.action !== 'used')) return { text: 'GET!', kind: 'soft' }; // its chip names it
      return null;
    default:
      return null;
  }
}

/** Sign of a result-show highlight slide: the one its moment had in the game (`ref` = the highlight's `eventRef`), else by its tone. */
export function highlightSign(tone, ref = null, { meta = null, amount = 0 } = {}) {
  const own = ref ? signFor(ref, { meta }) : null;
  if (own) return own;
  if (ref?.type === 'comeback') return { text: '대역전!', kind: 'gold' };
  if (ref?.type === 'lottoDraw') return { text: '당첨!', kind: 'gold' };
  if (ref?.bankrupt) return { text: '빚더미…', kind: 'sad' };
  if (tone === 'bad' || amount < 0) return { text: '아찔한 순간…', kind: 'sad' };
  return tone === 'love' ? { text: '설레는 순간!', kind: 'love' } : { text: '명장면!', kind: 'gold' };
}

// ---------- ○ / × roulette ----------

export const WHEEL_SEGMENTS = 10;

/** 32-bit FNV-1a: the same stop on every screen. */
export function hash(...parts) {
  let h = 0x811c9dc5;
  for (const ch of parts.map((p) => String(p ?? '')).join('|')) {
    h ^= ch.codePointAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/**
 * Ten wheel segments in proportion to `groups` [{id, p}] (p = probability 0..1; the rest belongs to the last group). Every group that is
 * possible (0 < p) gets at least one segment, so a 97 % chance still shows its ×.
 * @returns {string[]} group ids, one contiguous run per group in the given order
 */
export function wheelSegments(groups, n = WHEEL_SEGMENTS) {
  const g = groups.map((x) => ({ id: x.id, p: Math.max(0, Math.min(1, Number(x.p) || 0)) }));
  if (!g.length) return [];
  const rest = 1 - g.slice(0, -1).reduce((s, x) => s + x.p, 0);
  g[g.length - 1].p = Math.max(0, rest);
  const count = g.map((x) => (x.p > 0.0005 ? Math.max(1, Math.round(x.p * n)) : 0));
  // rounding: take from / give to the largest run
  for (let guard = 0; guard < 40; guard++) {
    const sum = count.reduce((a, b) => a + b, 0);
    if (sum === n) break;
    const big = count.indexOf(Math.max(...count));
    count[big] += sum > n ? -1 : 1;
  }
  return g.flatMap((x, i) => Array(Math.max(0, count[i])).fill(x.id));
}

/** Percent printed in an option text: 「성공 확률 약 89%」 → 0.89, 「합격 약 67% (명문대 21%)」 → 0.67. */
export function chanceFromText(text) {
  const m = /(\d+(?:\.\d+)?)\s*%/.exec(String(text ?? ''));
  return m ? Math.min(1, Number(m[1]) / 100) : null;
}

const MARK = {
  best: { mark: '◎', cls: 'best' },
  ok: { mark: '○', cls: 'ok' },
  no: { mark: '×', cls: 'no' },
};
const pct = (p) => (p > 0 && p < 0.01 ? '1% 미만' : `${Math.round(p * 100)}%`);

/**
 * The roulette of an outcome that the server really rolled, or null when the anchor has no chance to show.
 * @param {object} a  engine event
 * @param {{choice?: {chance?, desc?, label?}|null}} opts  `choice` = the option I picked in the prompt before (its printed chance), for
 *   results whose event does not carry the chance (수능, 승진 시험)
 * @returns {{title, icon, percent: string, rows: {id, label, mark, cls}[], segs: string[], stop: number, outcome: string, win: boolean}|null}
 *   `segs` ids: best | ok | no; `stop` = the winning segment (index into `segs` = row of the list).
 */
export function chancePlan(a, { choice = null, seed = '' } = {}) {
  if (a?.type === 'islandResult') return numberPlan(a);
  if (a?.type === 'thrillResult') return thrillPlan(a, hash(seed, a.charId, a.eventId));
  const spec = chanceSpec(a, choice);
  if (!spec || !(spec.chance > 0)) return null;
  const { title, icon, chance, best = null, labels, outcome, chanceText } = spec;
  const groups = best != null && best > 0 ? [{ id: 'best', p: Math.min(best, 1) }, { id: 'ok', p: Math.max(0, chance - best) }, { id: 'no', p: 0 }] : [{ id: 'ok', p: chance }, { id: 'no', p: 0 }];
  const segs = wheelSegments(groups);
  let slots = segs.map((id, i) => (id === outcome ? i : -1)).filter((i) => i >= 0);
  if (!slots.length) {
    // the server's result had (almost) no room on the wheel: give it one segment instead of showing another result
    const i = outcome === 'best' ? 0 : segs.length - 1;
    segs[i] = outcome;
    slots = [i];
  }
  const stop = slots[hash(seed, a.type, a.charId, a.promptId, a.chance, outcome) % slots.length];
  return {
    title,
    icon,
    percent: `${chanceText ?? '성공 확률'} ${pct(chance)}`,
    rows: segs.map((id) => ({ id, label: labels[id], ...MARK[id] })),
    segs,
    stop,
    outcome,
    win: outcome !== 'no',
  };
}

/** 한방역전섬: ten numbers — the ones the stake lies on are lit, the rest of the ring is dark; everybody watches it (`all`). */
function numberPlan(a) {
  const roll = Number(a.roll);
  const on = new Set((a.covers ?? []).map(Number));
  if (!(roll >= 1 && roll <= WHEEL_SEGMENTS) || !on.size) return null;
  const segs = Array.from({ length: WHEEL_SEGMENTS }, (_, i) => (on.has(i + 1) ? 'ok' : 'no'));
  const lost = a.tier === 'all' ? '쪽박…' : '꽝…';
  return {
    title: '한방역전섬',
    icon: '🏝️',
    percent: `${a.stake ? `${won(a.stake)} 걸고 ` : ''}맞히면 ×${a.mult ?? '?'}`,
    rows: segs.map((id, i) => ({ id, label: id === 'ok' ? `×${a.mult ?? '?'} 적중!` : lost, mark: String(i + 1), cls: `${id} num` })),
    segs,
    nums: true,
    all: true,
    stop: roll - 1,
    outcome: a.win ? 'ok' : 'no',
    win: !!a.win,
  };
}

function chanceSpec(a, choice) {
  const bin = (title, icon, chance, ok, yes = '성공!', no = '실패…', chanceText = null) => ({ title, icon, chance: Number(chance), labels: { ok: yes, no }, outcome: ok ? 'ok' : 'no', chanceText });
  switch (a?.type) {
    case 'proposed':
      return bin('「같이 살자!」 제안', '🏡', a.chance, a.success, '좋아!', '아직은…');
    case 'huntResult':
      return bin('토벌', '⚔️', a.chance, a.success, '성공!', '실패…', '성공 확률');
    case 'weedResult':
      return a.action === 'exam' && !a.payday ? bin('풀뽑기 검정', '📝', a.chance, a.success, '합격!', '불합격…', '합격 확률') : null;
    case 'contestResult': {
      const chance = Number(a.chance);
      if (!(chance > 0)) return null;
      const second = Number.isFinite(Number(a.secondChance)) ? Number(a.secondChance) : (1 - chance) * 0.35;
      return { title: '노년 대회', icon: '🏆', chance: chance + second, best: chance, labels: { best: '우승!', ok: '입상', no: '탈락…' }, outcome: a.place === 1 ? 'best' : a.place === 2 ? 'ok' : 'no', chanceText: '입상 확률' };
    }
    case 'submapResult':
      if (parseOptionId(a.optionId).kind !== 'wish' || !['wishOk', 'wishFail'].includes(a.result)) return null;
      return bin('소원 빌기', '🙏', a.chance, a.result === 'wishOk', '이루어졌다!', '다음에…', '이뤄질 확률');
    case 'rankUp':
      return choice?.kind === 'jobTile' && choice.optionId === 'promotion' ? bin('승진 시험', '📝', choice.chance ?? chanceFromText(choice.desc), true, '승진!', '탈락…') : null;
    case 'promptResolved': {
      if (a.result === 'wishOk' || a.result === 'wishFail') return bin('소원 빌기', '🙏', a.chance, a.result === 'wishOk', '이루어졌다!', '다음에…', '이뤄질 확률');
      if (a.kind === 'jobTile' && /fail/i.test(String(a.result)) && choice?.optionId === 'promotion') return bin('승진 시험', '📝', choice.chance ?? chanceFromText(choice.desc), false, '승진!', '탈락…');
      if (a.kind === 'exam' && ['elite', 'college', 'fail'].includes(a.result) && choice?.kind === 'exam') {
        const chance = choice.chance ?? chanceFromText(choice.desc);
        const elite = chanceFromText(/명문대[^)]*/.exec(String(choice.desc ?? ''))?.[0]);
        if (!(chance > 0)) return null;
        return { title: '수능', icon: '📝', chance, best: elite, labels: { best: '명문대!', ok: '합격!', no: '불합격…' }, outcome: a.result === 'elite' ? 'best' : a.result === 'college' ? 'ok' : 'no', chanceText: '합격 확률' };
      }
      return null;
    }
    default:
      return null;
  }
}

// ---------- status card ----------

/** Stat / money deltas of one character in a cut-in group: {int: +1, money: +30}; null when nothing changed for them. */
export function statusChange(g, charId) {
  if (!charId) return null;
  const out = {};
  for (const m of g?.money ?? []) if (m.charId === charId && Number(m.delta)) out.money = (out.money ?? 0) + Number(m.delta);
  for (const s of g?.stats ?? []) if (s.charId === charId && STAT_KEYS.includes(s.stat) && Number(s.delta)) out[s.stat] = (out[s.stat] ?? 0) + Number(s.delta);
  for (const k of Object.keys(out)) if (!out[k]) delete out[k];
  return Object.keys(out).length ? out : null;
}

/** Money that went without anything in return (a bet, a 지출 tile, a fine): 「잃었다…」, not 「썼다…」. */
const LOST_REASONS = new Set(['island', 'reversal', 'gostop', 'bet', 'hunt', 'tile', 'event', 'fine', 'donation']);
/** Did the character lose (not spend) the money of this group? The biggest minus decides. */
export function moneyLost(g, charId) {
  const minus = (g?.money ?? []).filter((m) => m.charId === charId && Number(m.delta) < 0).sort((a, b) => a.delta - b.delta);
  return minus.length > 0 && LOST_REASONS.has(minus[0].reason);
}

/** 「치이카와의 지력이 3 올랐다! 30만원을 썼다.」 */
export function changeText(name, changed, { lost = false } = {}) {
  if (!changed) return '';
  const word = (k, d) => `${josa(STAT_INFO[k].label, '이/가')} ${Math.abs(d)} ${d > 0 ? '올랐다!' : '내려갔다…'}`;
  const stats = STAT_KEYS.filter((k) => changed[k]).map((k) => word(k, changed[k]));
  const out = [];
  if (stats.length) out.push(`${name}의 ${stats.join(' ')}`);
  const m = Number(changed.money) || 0;
  if (m) out.push(`${stats.length ? '' : `${josa(name, '은/는')} `}${josa(won(Math.abs(m)), '을/를')} ${m > 0 ? '받았다!' : lost ? '잃었다…' : '썼다…'}`);
  return out.join('\n');
}

// ---------- big stakes ----------

/** From this share of the cash on a stake is asked for once more. */
export const BIG_STAKE = 0.5;
/**
 * The question before a stake of half the cash or more, null for every other option: {share, text, sub}.
 * `cash` = what the character has (the prompt's own `context.cash` wins).
 */
export function bigStake(prompt, option, { cash = null } = {}) {
  const stake = Number(option?.stake) || 0;
  const have = Number(prompt?.context?.cash ?? cash) || 0;
  if (!(stake > 0) || !(have > 0) || stake < have * BIG_STAKE) return null;
  const all = stake >= have;
  const chance = Number(option.chance) || 0;
  return {
    share: Math.min(1, stake / have),
    text: all ? '정말 전 재산을 걸까요?' : `정말 ${josa(won(stake), '을/를')} 걸까요?`,
    sub: [all ? `판돈 ${won(stake)}` : '', chance > 0 ? `맞힐 확률 ${Math.round(chance * 100)}%` : '', option.bust || all ? '틀리면 빈털터리!' : '틀리면 판돈을 잃어요'].filter(Boolean).join(' · '),
  };
}

// ---------- timing ----------

export const SHOW = Object.freeze({
  forkMs: 1500, // 인생 갈림길: the look over the three lanes before the cards
  introMs: 850, // tile card (pattern + label + flipping tile)
  eraMs: 1700, // title card of an era that opens
  wheelSpinMs: 1500, // ○ / × roulette
  wheelHoldMs: 650, // the stopped segment stays lit
  cardAtMin: 1500, // the illustration is shown at least this long before the result card
  cardShare: 0.52, // … or this share of the auto time
  introDeadlineMs: 12000, // no intro card in front of a decision with less time than this left
});

/**
 * Phases of one cut-in. Only my own cut-ins get the intro card and the roulette (other players' ones keep their 3 s cap — cutinPolicy);
 * fast-forward and reduced motion skip both; a roulette that everybody watches (`chance.all`: 한방역전섬) turns for the others too. `autoMs` counts from the illustration on; the result card replaces the illustration inside it.
 * @param {{autoMs?: number, prompt?: boolean, own?: boolean, intro?: string|null, chance?: object|null, card?: object|null, panelMs?: number}} spec
 * @param {{reduced?: boolean, fast?: boolean, deadlineLeft?: number|null}} env
 * @returns {{introMs: number, wheelMs: number, cardAt: number|null}}
 */
export function phasePlan({ autoMs = 0, prompt = false, own = false, intro = null, chance = null, card = null, panelMs = 0 } = {}, { reduced = false, fast = false, deadlineLeft = null } = {}) {
  const still = reduced || fast;
  const calm = still || !own;
  const late = prompt && deadlineLeft != null && deadlineLeft < SHOW.introDeadlineMs;
  const introMs = intro && !calm && !late ? (intro === 'fork' ? SHOW.forkMs : SHOW.introMs) : 0;
  const spin = chance?.meter ? THRILL.spinMs + THRILL.holdMs : SHOW.wheelSpinMs + SHOW.wheelHoldMs; // 아슬아슬: the trembling needle
  const wheelMs = chance && !prompt && !(chance.all ? still : calm) ? spin : 0;
  const cardAt = card && !prompt && autoMs > 0 ? Math.round(Math.max(SHOW.cardAtMin, panelMs, autoMs * SHOW.cardShare)) : null;
  // a card that would only flash (< 0.9 s before the auto-close) stays a tap away
  return { introMs, wheelMs, cardAt: cardAt != null && autoMs - cardAt >= 900 ? cardAt : null };
}

// ---------- keyboard selection ----------

/**
 * Next option for an arrow key: the nearest option whose centre lies in that direction (rows first), else wrap-around in DOM order.
 * @param {{x: number, y: number, w: number, h: number}[]} rects  enabled options in DOM order
 * @param {number} i  current index (−1 = none)
 * @param {'ArrowUp'|'ArrowDown'|'ArrowLeft'|'ArrowRight'} key
 */
export function nextOption(rects, i, key) {
  const n = rects.length;
  if (!n) return -1;
  if (!(i >= 0 && i < n)) return key === 'ArrowUp' || key === 'ArrowLeft' ? n - 1 : 0;
  const c = (r) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
  const me = c(rects[i]);
  const vertical = key === 'ArrowUp' || key === 'ArrowDown';
  const sign = key === 'ArrowDown' || key === 'ArrowRight' ? 1 : -1;
  let best = -1;
  let score = Infinity;
  rects.forEach((r, k) => {
    if (k === i) return;
    const p = c(r);
    const along = (vertical ? p.y - me.y : p.x - me.x) * sign;
    const across = Math.abs(vertical ? p.x - me.x : p.y - me.y);
    const min = vertical ? Math.min(r.h, rects[i].h) / 2 : Math.min(r.w, rects[i].w) / 2;
    if (along < min) return; // same row / column
    const s = along + across * 2;
    if (s < score) {
      score = s;
      best = k;
    }
  });
  if (best >= 0) return best;
  return (i + sign + n) % n;
}

// ---------- era title card ----------

const ERA_LOOK = Object.freeze({
  baby: { scene: 'park', wash: ['#ff9ec7', '#ffe3a8'], things: ['🧸', '🍼', '🎈'], sub: '응애! 인생의 첫걸음' },
  elem: { scene: 'school', wash: ['#39b7ff', '#ffe98a'], things: ['🎒', '✏️', '⚽'], sub: '새 책가방 메고 출발!' },
  middle: { scene: 'stadium', wash: ['#2fc7c1', '#d3fff0'], things: ['🎧', '🚲', '📐'], sub: '사춘기가 온다!' },
  high: { scene: 'school', wash: ['#6f8dff', '#ffc4e4'], things: ['🌸', '📚', '🎸'], sub: '꿈을 향해 전력 질주!' },
  young: { scene: 'campus', wash: ['#ff8a2b', '#ffe89a'], things: ['💼', '🎓', '🏙️'], sub: '진짜 인생은 지금부터!' },
  middle_age: { scene: 'office', wash: ['#8a63e8', '#ffd3b8'], things: ['🏡', '🚗', '💰'], sub: '인생의 한가운데를 달린다!' },
  senior: { scene: 'mountain-trail', wash: ['#ff6a4d', '#ffe08a'], things: ['🌅', '🍵', '🏁'], sub: '마지막 골인 경쟁!' },
});
/** Title card of an era that opens: lettering, one line, the scene whose picture stands for that time, a colour wash and three big things. */
export function eraIntro({ eraId = null, name = '', final = false } = {}) {
  const look = ERA_LOOK[eraId];
  const text = name ? (/시대$/.test(name) ? name : `${name} 시대`) : '';
  if (!text) return null;
  return { eraId, text, ...(look ?? ERA_LOOK.young), ...(final && !look ? { sub: '마지막 골인 경쟁!' } : null) };
}
