// Engine event groups / prompts → display specs of a cut-in (what it says and shows; ui/cutin2d.js draws them). Also used by the banners
// (ui/banner.js: tag, who, text, chips, cast) and the result show. Pure apart from `artFor` lookups.
import { josa, won } from '../format.js';
import { autoAdvanceMs, fallbackText, isBigWin, isCardAnchor, planCutins, poseFor, tagLabel } from './cutinMap.js';
import { eraIntro } from './cutinShow.js';
import { OTHERS_AUTO_MS, routeOptionInfo } from './cutinPolicy.js';
import { mcScriptMs } from './mc.js';
import { educationLabel, jobInfo, optionBadgeList, optionExtras, optionLabel, rankName, rankStars, salaryChip, statChip } from '../shared/growth.js';
import { cardInfo, cardKindLabel, cardLostChips, holidayRows, itemInfo, lottoRows, withCardWord } from '../shared/cards.js';
import { HOLIDAY_OPTION_ICON } from './cardArt.js';
import { CHILD_GROW, childInfo, familyCast, houseInfo, marketInfo, npcCharacter, partnerInfo, schoolMeetPairs, weddingGifts } from '../shared/family.js';
import { isSubmapBig, parseOptionId, racePlan, submapInfo, submapOf, submapSuccess } from '../shared/submaps.js';
import { buffText, eraClock, eraClockText, passOptionExtras } from '../shared/loop.js';
import { huntOutcome, isKujiDraw, kujiRows, kujiSummary, weedGrade, weedOutcome } from '../shared/worldPlay.js';
import { moneyReason } from '../shared/reasons.js';
import { mergeMoney, newCardOf, tradeInWord } from './cutinChips.js';
import { isKingPrompt, wishExtras, wishLook } from './wishCutins.js';
import { FRIEND_PROMPT_LOOK, awardNews, extendSpec, friendChip, friendLook, friendPromptTag } from './friendCutins.js';
import { auctionOutcome, contestOutcome, islandOutcome, seniorItemText } from '../shared/seniorPlay.js';

const REASON_ICON = {
  tile: '💰', event: '❗', exam: '📝', gift: '🎁', pension: '👵', goalPrize: '🏁', bonusSpin: '🎰', bet: '🎲', salary: '💵', passTile: '🎪', wish: '🙏', habit: '📚', tuition: '🎓', military: '🪖',
  // Stage 7
  shop: '🛍️', card: '🃏', sabotage: '💢', tax_audit: '🧾', complaint: '📮', pledge: '🗳️', trade: '🤝', sebae: '🧧', gostop: '🎴', holiday: '🎉', lotto: '🎱',
  // Stage 8
  // (Chiikawa theme: wedding = 🎉 집들이 파티, birth = 🐣 반려동물 입양, allowance = 펫 광고 수입, spouse = 단짝 생활비)
  wedding: '🎉', weddingGift: '💌', dolGift: '🎂', date: '💑', house: '🏠', houseSold: '🔁', allowance: '💌', school: '🎒', childExam: '🏆', spouse: '🏠', birth: '🐣', birthBonus: '🐾', family: '🐾',
  // 세계 설정 (🐹 치이카와 모드): 토벌 보수 / 손해, 풀뽑기 보수 / 검정 응시료, 쿠지 상금
  hunt: '⚔️', weed: '🌿', weedFee: '📝', kuji: '🎟️',
  // 노년 역전: 한방역전섬 판돈 / 대박, 노년 대회 참가비 / 상금, 경매 낙찰가, 아이템 노년 활용 수입
  island: '🏝️', contest: '🏆', auction: '🔨', seniorItem: '👴',
};
/** Stage 6 anchors → presentation defaults (the server's tone / scene / emotion win when set). */
const STAGE6_LOOK = {
  jobChanged: { tone: 'career', scene: 'office', pose: 'cheer', emotion: 'joy', sfx: 'fanfare' },
  rankUp: { tone: 'career', scene: 'office', pose: 'cheer', emotion: 'joy', sfx: 'fanfare', bigWin: true },
  hiddenJobUnlocked: { tone: 'treasure', scene: null, pose: 'cheer', emotion: 'shock', sfx: 'fanfare', bigWin: true, fx: 'gold' },
  injured: { tone: 'bad', scene: 'hospital', pose: 'cry', emotion: 'cry', sfx: 'thud', glyph: '🤕' },
  militaryStart: { tone: 'neutral', scene: 'mountain-trail', pose: 'wave', emotion: 'sweat', sfx: 'whoosh', glyph: '🪖' },
  militaryEnd: { tone: 'good', scene: null, pose: 'cheer', emotion: 'joy', sfx: 'fanfare', glyph: '🎖️' },
  educationChanged: { tone: 'good', scene: 'school', pose: 'cheer', emotion: 'joy', sfx: 'fanfare', glyph: '🎓' },
  // loop maps: the shared era transition (everyone waves into the new map) / 찬스 버프
  eraTransition: { tone: 'good', scene: null, pose: 'wave', emotion: 'joy', sfx: 'fanfare' },
  chanceBuff: { tone: 'good', scene: null, pose: 'jump', emotion: 'joy', sfx: 'pop', glyph: '🎪' },
};
/**
 * Stage 7 anchors → presentation defaults (server tone / scene / emotion win). `target*` = the other character on stage
 * (sabotage victim / defender / gift receiver).
 */
function stage7Look(a) {
  switch (a?.type) {
    case 'cardUsed':
      if (a.cardId === 'pledge') return { tone: 'career', scene: 'stage', pose: 'cheer', emotion: 'joy', sfx: 'fanfare', glyph: '🗳️' };
      if (a.targetId) return { tone: 'bad', scene: null, pose: 'cheer', emotion: 'joy', sfx: 'thud', targetPose: 'shock', targetEmotion: 'shock', targetGlyph: '💢' };
      return { tone: 'good', scene: null, pose: 'wave', emotion: 'joy', sfx: 'pop' };
    case 'cardBlocked':
      return { tone: 'good', scene: null, pose: 'shock', emotion: 'sweat', sfx: 'fanfare', targetPose: 'cheer', targetEmotion: 'joy', targetGlyph: '🛡️' };
    case 'itemBought':
      return { tone: 'treasure', scene: 'shop', pose: 'cheer', emotion: 'joy', sfx: 'coin', glyph: '🛍️' };
    case 'holidayStarted':
    case 'holidayResult':
      return { tone: 'holiday', scene: 'holiday', pose: 'wave', emotion: 'joy', sfx: 'fanfare' };
    case 'lottoDraw':
      return { tone: 'treasure', scene: 'studio', pose: 'idle', emotion: null, sfx: 'fanfare' };
    case 'cardGained':
      return a.cardId === 'injury'
        ? { tone: 'bad', scene: 'hospital', pose: 'cry', emotion: 'cry', sfx: 'thud', glyph: '🤕' }
        : { tone: 'good', scene: null, pose: 'jump', emotion: 'joy', sfx: 'pop', glyph: '🃏' };
    case 'cardLost':
      return a.reason === 'healed'
        ? { tone: 'good', scene: 'hospital', pose: 'jump', emotion: 'joy', sfx: 'pop', glyph: '🩹' }
        : a.reason === 'merit'
          ? { tone: 'career', scene: 'office', pose: 'cheer', emotion: 'joy', sfx: 'pop', glyph: '🏅' }
          : { tone: 'neutral', scene: null, pose: 'idle', emotion: a.reason === 'married' ? 'joy' : 'sweat', sfx: 'pop', glyph: a.reason === 'married' ? '💞' : '🗑️' };
    case 'gift':
      return { tone: 'love', scene: null, pose: 'wave', emotion: 'joy', sfx: 'heart', targetPose: 'jump', targetEmotion: 'joy', targetGlyph: '🎁' };
    case 'tradeResolved':
      return a.status === 'accepted'
        ? { tone: 'good', scene: null, pose: 'cheer', emotion: 'joy', sfx: 'coin', targetPose: 'cheer', targetEmotion: 'joy', glyph: '🤝' }
        : { tone: 'neutral', scene: null, pose: 'idle', emotion: 'sweat', sfx: 'pop' };
    default:
      return null;
  }
}
/** 「🃏 단짝운◎ 카드 +1」 chip: 🔵 blue / 🔴 red / 🤕 status colour class. */
function gainedChip(info, who = '') {
  if (info?.kind === 'status') return { text: `🤕 ${who}부상 카드 · 손패 한 칸`, kind: 'card minus c-status' };
  const dot = info?.color === 'blue' ? '🔵' : '🔴';
  return { text: `🃏 ${who}${dot} ${info?.name ?? '카드'} +1`, kind: `card k-${info?.kind ?? 'instant'} c-${info?.color ?? 'red'}` };
}

/**
 * Stage 8 anchors → presentation defaults (server tone / scene / emotion win). `fx`: wedding = 집들이 파티 (confetti + 🎉 frame),
 * hearts (❤️ burst), heartbreak (💔), house / market / dol panels come from the spec.
 */
function stage8Look(a) {
  switch (a?.type) {
    case 'met':
      return { tone: 'love', scene: null, pose: 'wave', emotion: 'shy', sfx: 'heart', glyph: '💘' };
    case 'dated':
      return { tone: 'love', scene: null, pose: 'cheer', emotion: 'love', sfx: 'heart' };
    case 'proposed':
      return a.success
        ? { tone: 'love', scene: 'park', pose: 'jump', emotion: 'love', sfx: 'fanfare', fx: 'hearts', bigWin: true }
        : { tone: 'bad', scene: null, pose: 'cry', emotion: 'cry', sfx: 'thud', fx: 'heartbreak', glyph: '💔' };
    case 'married':
      return { tone: 'love', scene: 'house', pose: 'cheer', emotion: 'joy', sfx: 'fanfare', fx: 'wedding', bigWin: true };
    case 'schoolMeet':
      return { tone: 'love', scene: 'school', pose: 'wave', emotion: 'shy', sfx: 'heart' };
    case 'childBorn':
      return { tone: 'love', scene: 'house', pose: 'cheer', emotion: 'joy', sfx: 'fanfare', fx: 'hearts' };
    case 'childGrew':
      return { tone: a.kind === 'job' ? 'career' : 'good', scene: CHILD_GROW[a.kind]?.scene ?? null, pose: 'cheer', emotion: 'joy', sfx: 'fanfare' };
    case 'houseBought':
      return { tone: 'treasure', scene: null, pose: 'cheer', emotion: 'joy', sfx: 'fanfare', glyph: '🏠', bigWin: true };
    case 'houseValueChanged':
      return (Number(a.mult) || 1) >= 1 ? { tone: 'treasure', scene: 'studio', pose: 'cheer', emotion: 'joy', sfx: 'fanfare' } : { tone: 'bad', scene: 'studio', pose: 'shock', emotion: 'shock', sfx: 'thud' };
    default:
      return null;
  }
}

/**
 * Stage 9 anchors → presentation defaults (server tone / scene / emotion win): submap results (success → the submap's
 * tone, a loss → bad), treasure finds (treasure tone, 💎). `fx9`: race (경마 animation) / wish (✨ rising) / wishfail /
 * lotto; the submap scene (시골집 · 산사 · 제주도 · 경마장) is the default background.
 */
function stage9Look(a) {
  if (a?.type === 'treasureFound') return { tone: 'treasure', scene: null, pose: 'jump', emotion: 'joy', sfx: 'fanfare', glyph: '💎', bigWin: true };
  if (a?.type !== 'submapResult') return null;
  const info = submapInfo(submapOf(a));
  const ok = submapSuccess(a);
  const kind = parseOptionId(a.optionId).kind;
  const fx9 = kind === 'horse' ? 'race' : kind === 'wish' ? (ok === false ? 'wishfail' : 'wish') : kind === 'lotto' ? 'lotto' : null;
  return {
    tone: ok === false ? 'bad' : ok && (kind === 'horse' || kind === 'lotto') ? 'treasure' : info.tone,
    scene: info.scene,
    pose: ok === false ? 'cry' : ok ? (kind === 'horse' || kind === 'lotto' ? 'jump' : 'cheer') : 'wave',
    emotion: ok === false ? 'cry' : 'joy',
    sfx: ok === false ? 'thud' : ok ? 'fanfare' : 'pop',
    glyph: ok === false ? null : kind === 'wish' ? '🙏' : kind === 'train' ? '🧘' : null,
    fx9,
    bigWin: isSubmapBig(a),
  };
}

/**
 * 세계 설정 anchors → presentation defaults (server tone / scene / emotion win): 토벌 win (cheer, the 요괴 hops along + coins) /
 * defeat (cry, the 요괴 gloats, 🤕 when injured), 풀뽑기 검정 pass (jump + 「합격!」 stamp) / fail (sweat) / work (wave).
 */
function worldLook(a) {
  if (a?.type === 'huntResult') {
    return a.success
      ? { tone: 'good', scene: 'hunt-forest', pose: 'cheer', emotion: 'joy', sfx: 'fanfare', glyph: '⚔️', bigWin: false }
      : { tone: 'bad', scene: 'hunt-forest', pose: 'cry', emotion: 'cry', sfx: 'thud', glyph: Number(a.injured) > 0 ? '🤕' : '💥' };
  }
  if (a?.type === 'weedResult') {
    if (a.action !== 'exam') return { tone: 'good', scene: 'weed-field', pose: 'wave', emotion: 'joy', sfx: 'coin', glyph: '🌿' };
    return a.success
      ? { tone: 'good', scene: 'weed-field', pose: 'jump', emotion: 'joy', sfx: 'fanfare', glyph: '📝', bigWin: Number(a.level) >= 5 }
      : { tone: 'neutral', scene: 'weed-field', pose: 'cry', emotion: 'sweat', sfx: 'thud', glyph: '📝' };
  }
  return null;
}

/**
 * 노년 역전 anchors → presentation defaults (server tone / scene / emotion win): 한방역전섬 대박 (jump + gold) / 적중 (cheer) / 꽝
 * (sweat) / 쪽박 (cry, 빈곤 농장) / 조기 은퇴 (wave), 노년 대회 우승 (cheer + 🏆) / 입상 / 탈락, 경매 낙찰 (big hammer = jump) / 가짜.
 */
function seniorLook(a) {
  if (a?.type === 'islandResult') {
    const o = islandOutcome(a);
    if (o.retire) return { tone: 'result', scene: 'island', pose: 'wave', emotion: 'joy', sfx: 'fanfare', glyph: '🏖️' };
    if (o.jackpot) return { tone: 'treasure', scene: 'island', pose: 'jump', emotion: 'shock', sfx: 'fanfare', glyph: '💥', bigWin: true, fx: 'gold' };
    if (o.bust) return { tone: 'bad', scene: 'farm', pose: 'cry', emotion: 'cry', sfx: 'tears', glyph: '🌾' };
    return o.win ? { tone: 'treasure', scene: 'island', pose: 'cheer', emotion: 'joy', sfx: 'fanfare', glyph: '🎯' } : { tone: 'bad', scene: 'island', pose: 'cry', emotion: 'sweat', sfx: 'thud', glyph: '💸' };
  }
  if (a?.type === 'contestResult') {
    return a.place === 1
      ? { tone: 'result', scene: 'stage', pose: 'cheer', emotion: 'joy', sfx: 'fanfare', glyph: '🏆', bigWin: a.tier === 'big' }
      : a.place === 2
        ? { tone: 'good', scene: 'stage', pose: 'wave', emotion: 'joy', sfx: 'pop', glyph: '🥈' }
        : { tone: 'neutral', scene: 'stage', pose: 'cry', emotion: 'sweat', sfx: 'thud', glyph: null };
  }
  if (a?.type === 'auctionResult') {
    const o = auctionOutcome(a);
    if (o.fake) return { tone: 'neutral', scene: 'auction', pose: 'shock', emotion: 'shock', sfx: 'thud', glyph: '💥' };
    return o.big ? { tone: 'treasure', scene: 'auction', pose: 'jump', emotion: 'joy', sfx: 'fanfare', glyph: '🔨', bigWin: true } : { tone: o.cheap ? 'neutral' : 'good', scene: 'auction', pose: o.cheap ? 'idle' : 'cheer', emotion: o.cheap ? 'sweat' : 'joy', sfx: 'coin', glyph: '🔨' };
  }
  if (a?.type === 'seniorItem') return { tone: 'good', scene: null, pose: 'cheer', emotion: 'joy', sfx: 'pop', glyph: '👴' };
  return null;
}


/** Look defaults of an anchor: the first table that knows it. */
const lookOf = (a) => wishLook(a) ?? friendLook(a) ?? STAGE6_LOOK[a.type] ?? stage7Look(a) ?? stage8Look(a) ?? stage9Look(a) ?? worldLook(a) ?? seniorLook(a) ?? null;

/**
 * @param {{getMeta: () => object, artFor: (kind: string, id: string) => string|null, pres: () => object, isReduced: () => boolean}} deps
 */
export function createSpecs({ getMeta, artFor, pres, isReduced }) {
  const nameOf = (chars, id) => chars.find((c) => c.id === id)?.name ?? '';

  /** Engine group (planCutins) → display spec. */
  function specFromGroup(g, { characters = [], room = null } = {}) {
    const a = g.anchor;
    if (a.type === 'newsFlash') return newsSpec(g, { characters });
    if (a.type === 'lottoDraw') return isKujiDraw(a) ? kujiSpec(g, { characters }) : lottoSpec(g, { characters });
    if (a.type === 'houseValueChanged') return marketSpec(g, { characters });
    if (a.type === 'awardsAnnounced') return awardSpec(g, { characters });
    const look = lookOf(a);
    const meta = getMeta();
    const main = characters.find((c) => c.id === g.charId) ?? null;
    const name = main?.name ?? '';
    const chips = [];
    // Stage 6: pay day replaces its own money chip; stat changes get coloured chips
    const salary = g.salary ?? [];
    const salaryHidden = new Set();
    const money = mergeMoney(g.money, g.charId);
    for (const s of salary) {
      const i = money.findIndex((m, k) => !salaryHidden.has(k) && m.charId === s.charId && (m.reason === 'salary' || m.delta === s.amount));
      if (i >= 0) salaryHidden.add(i);
      const who = s.charId !== g.charId ? `${nameOf(characters, s.charId)} ` : '';
      const c = salaryChip(s, won);
      chips.push({ ...c, text: who ? c.text.replace('월급', `${who}월급`) : c.text });
    }
    // Stage 8: 집들이 선물 / 입양 파티 축하금 transfers are listed per guest (💌 chips) instead of one money chip per side
    const giftReasons = Array.isArray(a.gifts) && (a.type === 'married' || a.type === 'childGrew') ? new Set(['weddingGift', 'dolGift']) : null;
    // a 입학 follow-up chip names the child and the 학원비 → its own money chip is dropped
    const schoolChip = (g.family ?? []).some((f) => f.type === 'childGrew' && f.kind === 'school' && Number(f.amount));
    money.forEach((m, k) => {
      if (salaryHidden.has(k)) return;
      if (giftReasons?.has(m.reason)) return;
      if (schoolChip && m.reason === 'school') return;
      if (m.reason === 'seniorItem') return; // 노년 역전: the 👴 item chip names the amount
      const who = m.charId !== g.charId ? `${nameOf(characters, m.charId)} ` : '';
      chips.push({ text: `${REASON_ICON[m.reason] ?? moneyReason(m.reason).icon} ${who}${m.delta > 0 ? '+' : ''}${won(m.delta)}`, kind: m.delta > 0 ? 'plus' : 'minus' });
    });
    for (const st of g.stats ?? []) {
      const c = statChip(st);
      const who = st.charId && st.charId !== g.charId ? `${nameOf(characters, st.charId)} ` : '';
      // 생일 파티 답례 (reason thanks): the giver's ✨ 매력 chip says why
      const note = st.reason === 'thanks' ? '🎁 답례 · ' : '';
      chips.push({ ...c, text: `${note}${who}${c.text}` });
    }
    for (const id of g.discharged ?? []) chips.push({ text: `🎖️ ${id !== g.charId ? `${nameOf(characters, id)} ` : ''}전역!`, kind: 'plus' });
    // Stage 7: cards gained / used, gifts, a purchase without its own money chip
    // 카드 칸 · 상점: the new card stands in the window (picture, name, effect); no chip and no 「(효과)」 in the log line on top of it
    const found = newCardOf(g);
    for (const cd of g.cards ?? []) {
      if (cd === found) continue;
      if (a.type === 'gift' && cd.type === 'cardGained' && cd.source === 'gift') continue; // the 🎁 chip names the card
      if (cd.type === 'cardLost') continue; // merged below (🏅 ×n)
      if (a.type === 'huntResult' && cd.cardId === 'injury') continue; // 세계 설정: the 🤕 부상 n턴 chip says it
      const info = cardInfo(cd.cardId, meta);
      const who = cd.charId && cd.charId !== g.charId ? `${nameOf(characters, cd.charId)} ` : '';
      chips.push(cd.type === 'cardGained' ? gainedChip(info, who) : { text: `${info.icon} ${who}${info.name} 사용`, kind: `card k-${info.kind} c-${info.color}` });
    }
    // blue / red cards leaving the hand: 💞 단짝운◎ 소멸 · 🩹 부상 회복 · 🗑️ 버림 · 🏅 공적 카드 n장 사용
    // (a lone 🩹 healed anchor: its tag + title already say it)
    const lostList = [...(a.type === 'cardLost' && a.reason !== 'healed' ? [a] : []), ...(g.cards ?? []).filter((cd) => cd.type === 'cardLost')];
    for (const lc of cardLostChips(lostList.map((x) => ({ ...x, type: 'cardLost' })), meta)) {
      const who = lc.charId && lc.charId !== g.charId ? `${nameOf(characters, lc.charId)} ` : '';
      chips.push({ text: who ? `${who}${lc.text}` : lc.text, kind: `card lost${lc.reason === 'healed' ? ' plus' : ''}` });
    }
    for (const gf of g.gifts ?? []) chips.push({ text: `🎁 ${nameOf(characters, gf.fromId)} → ${nameOf(characters, gf.toId)} ${giftWhat(gf, meta)}`, kind: 'plus' });
    if (a.type === 'gift') chips.unshift({ text: `🎁 ${giftWhat(a, meta)}`, kind: 'plus' });
    if (a.type === 'cardGained') chips.unshift(gainedChip(cardInfo(a.cardId, meta), ''));
    if (a.type === 'itemBought' && Number(a.price) > 0 && !g.money.some((m) => m.charId === a.charId && m.delta < 0)) chips.push({ text: `🛍️ -${won(Number(a.price))}`, kind: 'minus' });
    if (a.type === 'cardUsed' && isCardAnchor(a) && a.targetId) {
      const info = cardInfo(a.cardId, meta);
      chips.unshift({ text: `💢 ${nameOf(characters, a.targetId)} ← ${info.icon} ${info.name}`, kind: 'minus' });
    }
    if (a.type === 'cardBlocked') chips.unshift({ text: `🛡️ ${nameOf(characters, a.targetId)} 방어 성공`, kind: 'plus' });
    if (a.type === 'holidayStarted') chips.push({ text: a.kind === 'chuseok' ? '🧧 용돈 룰렛' : '🧧 세배 룰렛', kind: '' }, { text: '💬 잔소리 룰렛', kind: '' }, { text: '🎴 고스톱 한 판', kind: '' });
    if (a.type === 'finished') {
      // the sign tells the way it ended and the place, the chip the prize
      const prize = Number(a.prize) > 0 && !g.money.some((m) => m.reason === 'goalPrize') ? `🏁 ${a.retired ? '은퇴' : '골인'} 상금 +${won(Number(a.prize))}` : '';
      const text = a.retired === 'bust' ? '🌾 빈곤 농장' : prize;
      if (text) chips.unshift({ text, kind: 'plus' });
    }
    // loop maps: 찬스 버프 chips; the era transition names its length and map size
    for (const b of g.buffs ?? []) {
      const who = b.charId && b.charId !== g.charId ? `${nameOf(characters, b.charId)} ` : '';
      chips.push({ text: `${who}${buffText(b.buff) || '🎪 찬스 버프'}${b.action === 'expired' ? ' 끝' : ' 획득'}`, kind: b.action === 'expired' ? '' : 'plus' });
    }
    if (a.type === 'chanceBuff' && a.buff) chips.unshift({ text: `${buffText(a.buff)}${a.action === 'expired' ? ' 끝' : ''}`, kind: a.action === 'expired' ? '' : 'plus' });
    if (a.type === 'eraTransition') {
      const race = a.final === true || !(Number(a.turns) > 0);
      chips.unshift(race ? { text: '🏁 턴 제한 없는 골인 경쟁', kind: 'plus' } : { text: `⏳ ${Number(a.turns)}턴`, kind: '' });
      const size = Number(race ? a.length ?? a.lap : a.lap);
      if (size > 0) chips.splice(1, 0, { text: `🗺️ ${size}칸 ${race ? '코스' : '순환 지도'}`, kind: '' });
    }
    for (const h of g.homes ?? []) chips.push(friendChip(h, h.charId && h.charId !== g.charId ? `${nameOf(characters, h.charId)} ` : '')); // 집 사건 · 이사 지원권
    if (!g.texts.length && friendChip(a)) chips.unshift(friendChip(a));
    const fam = stage8Extras(g, { characters, chips, meta });
    const s9 = stage9Extras(g, { chips, meta });
    const wx = worldExtras(g, { chips, meta });
    const sx = seniorExtras(g, { chips, meta, characters });
    const ws = wishExtras(g, { chips, meta, characters, artFor }); // 보물 · 보물 소원 · 보물섬 · 아슬아슬 · 왕별
    const badge = jobBadgeFor(a) ?? stage7Badge(found ?? a, meta) ?? stage8Badge(a, g, { characters, meta }) ?? s9.badge ?? wx.badge;
    if (a.type === 'educationChanged' && educationLabel(a.education)) chips.unshift({ text: `🎓 ${educationLabel(a.education)}`, kind: 'plus' });
    if (a.type === 'militaryStart' && a.turns) chips.unshift({ text: `🪖 복무 ${a.turns}턴`, kind: '' });
    if (a.type === 'injured' && a.turns) chips.unshift({ text: `🤕 ${a.turns}턴 부상`, kind: 'minus' });
    const castIds = a.type === 'holidayResult'
      ? []
      : (a.type === 'holidayStarted' || a.type === 'eraTransition') && !g.involved.length
        ? characters.slice(0, 3).map((c) => c.id)
        : a.type === 'married' || a.type === 'childBorn' || a.type === 'childGrew' || a.type === 'dated' || a.type === 'met' || a.type === 'proposed'
          ? [g.charId].filter(Boolean) // the partner / spouse / child joins below (wedding guests: the chips)
          : a.type === 'schoolMeet'
            ? fam.pairCast.map((x) => x.char.id)
            : g.involved;
    const cast = castIds
      .map((id) => characters.find((c) => c.id === id))
      .filter(Boolean)
      .map((c, i) => {
        const isMain = c.id === g.charId;
        const isTarget = !isMain && !!look?.targetPose && c.id === g.targetId;
        const delta = g.money.filter((m) => m.charId === c.id).reduce((s, m) => s + m.delta, 0);
        let pose = isMain ? (look?.pose ?? poseFor(a, { delta })) : isTarget ? look.targetPose : delta > 0 ? 'jump' : delta < 0 ? 'idle' : 'wave';
        let emotion = isMain
          ? a.emotion && a.emotion !== 'neutral' && !look?.targetPose ? a.emotion : look?.emotion ?? a.emotion
          : isTarget ? look.targetEmotion : delta > 0 ? 'joy' : delta < 0 ? 'love' : null;
        if (a.type === 'gameOver') {
          pose = i === 0 ? 'cheer' : 'wave';
          emotion = i === 0 ? 'joy' : null;
        }
        if (a.type === 'holidayStarted' || a.type === 'eraTransition') {
          pose = 'wave';
          emotion = 'joy';
        }
        if (a.type === 'schoolMeet') {
          pose = 'wave';
          emotion = 'shy';
        }
        return { char: c, pose, emotion: emotion === 'neutral' ? null : emotion, glyph: isMain ? look?.glyph ?? null : isTarget ? look.targetGlyph ?? null : null };
      });
    // Stage 8: partner / spouse / child next to the character (schoolMeet: each character with their match)
    if (a.type === 'schoolMeet') {
      const out = [];
      for (const m of cast) {
        out.push(m);
        const pc = fam.pairCast.find((x) => x.char.id === m.char.id);
        if (pc?.npc) out.push({ char: pc.npc, role: 'partner', scale: 1, pose: 'wave', emotion: 'shy', glyph: null });
      }
      cast.splice(0, cast.length, ...out.slice(0, 4));
    } else if (fam.cast.length) {
      if (cast[0] && look?.glyph && fam.cast.some((m) => m.glyph === look.glyph)) cast[0].glyph = null; // one 🎉 is enough
      cast.push(...fam.cast);
    }
    const ownerChar = characters.find((c) => c.id === g.charId);
    const scene = a.scene && a.scene !== 'none' ? a.scene : look?.scene ?? a.scene ?? 'none';
    const holiday = a.type === 'holidayResult' ? { kind: a.kind ?? null, rows: holidayRows(a, { characters, won }) } : null;
    const mineInvolved = characters.some((c) => c.isMe && (c.id === g.charId || c.id === g.targetId || holiday?.rows.some((r) => r.charId === c.id)));
    const owner = !!ownerChar?.isMe || mineInvolved;
    let autoMs = autoAdvanceMs({ owner, reduced: isReduced() });
    if (holiday) autoMs = Math.max(autoMs, 5200 + holiday.rows.length * 450);
    if (s9.race) autoMs = Math.max(autoMs, s9.race.durationMs + (owner ? 4600 : 3000)); // (the result comes after the race: time to read it)
    if (ws) autoMs = Math.max(autoMs, 4600);
    if (wx.hunt || wx.weed?.action === 'exam') autoMs = Math.max(autoMs, owner ? 5200 : 3400); // 토벌 / 검정 animations
    if (sx.island && !sx.island.retire) autoMs = Math.max(autoMs, (owner ? 5200 : 3600) + (sx.island.jackpot ? 1500 : 0)); // 노년 역전 (after the number wheel)
    if (sx.auction || sx.contest) autoMs = Math.max(autoMs, owner ? 4800 : 3200);
    // other players' plain event cut-ins: ≤ 3 s even with MC lines (post-simulation waiting-time fix); shows keep theirs
    const capMs = !owner && !holiday && !s9.race && !ws && !wx.big && !sx.big && !sx.island ? Math.min(autoMs, wx.hunt || sx.auction || sx.contest ? 3400 : OTHERS_AUTO_MS) : null;
    if (capMs) autoMs = capMs;
    const texts = ws?.text ?? (g.texts.length ? g.texts.slice(0, 3) : [fallbackText(a, name)]);
    for (const cd of (g.cards ?? []).filter((x) => x.type === 'cardGained')) {
      const effect = cardInfo(cd.cardId, meta)?.desc;
      if (!effect) continue;
      const short = effect.replace(/\s*\([^()]*\)$/, ''); // no 「(… (계속 보유))」
      texts.forEach((t, i) => (texts[i] = t.replace(` (${effect})`, cd === found ? '' : ` (${short})`)));
    }
    if (a.text && (a.type === 'huntResult' || a.kind === 'hunt')) texts.forEach((t, i) => t.includes(a.text) && (texts[i] = a.text)); // the 요괴's story alone: sign + chips say the rest of the log line
    // sabotage: the victim's reaction line (server `targetLine`, pool `sabotaged`)
    if (a.type === 'cardUsed' && a.targetId && a.targetLine) texts.splice(2, texts.length, `${nameOf(characters, a.targetId)}: “${a.targetLine}”`);
    if (holiday) {
      chips.length = 0; // the result table carries 세뱃돈 / 잔소리 / 고스톱 per character
      if (Number(a.pot) > 0) chips.push({ text: `🎴 판돈 ${won(Number(a.pot))}`, kind: 'plus' });
      const win = holiday.rows.filter((r) => r.winner);
      const played = holiday.rows.some((r) => r.card != null);
      texts.splice(0, texts.length, win.length ? `🎴 고스톱 승자: ${win.map((r) => r.name).join(', ')}! ${win.map((r) => r.winText).filter(Boolean).join(' ')}` : played ? '🎴 고스톱은 무승부!' : '🎴 이번 명절 고스톱은 쉬어 갔어요');
    }
    const spec = {
      key: `${a.type}:${a.charId ?? ''}:${a.tileId ?? a.era ?? a.eraId ?? a.route ?? a.promptId ?? a.jobId ?? a.cardId ?? a.itemId ?? a.tradeId ?? ''}`,
      tone: look && (!a.tone || a.tone === 'neutral') ? look.tone : a.tone ?? 'neutral',
      scene,
      tag: tagLabel(a, { tones: pres().tones, tileTypes: getMeta()?.board?.tileTypes, routes: getMeta()?.board?.routes }),
      who: name ? `${name}${sceneLabel(scene) ? ` · ${sceneLabel(scene)}` : ''}` : sceneLabel(scene),
      text: texts,
      line: holiday || (texts.length === 1 && texts[0] === a.line) ? null : a.line ?? null, // 명절 정산: nobody on stage (the 화투 row fills the window); never the same words in bubble and box
      speaker: g.charId ?? cast[0]?.char.id ?? null,
      chips,
      cast,
      badge,
      fx: look?.fx === 'gold' ? 'gold' : null,
      sfx: look?.sfx ?? null,
      bigWin: isBigWin(a, g.delta) || !!look?.bigWin,
      currentId: g.charId,
      era: a.type === 'eraChanged' ? `${a.eraName ?? ''} 시대` : a.type === 'eraTransition' ? `${g.eraName || a.toEraName || ''} 시대` : '', // board state may already be ahead → no turn/era spoilers
      autoMs,
      capMs, // other players' cut-in: the MC corner lines never stretch it past this
      own: owner, // mine (or involves my character): kept when my turn pre-empts other players' cut-ins
      holiday, // Stage 7: 고스톱 flip row + result table
      house: fam.house, // Stage 8: 🏠 illustration panel (houseBought)
      dol: fam.dol, // 입양 파티 table
      pairs: fam.pairs, // 고교 첫 만남: every pair in the box
      gifts: fam.gifts, // 💌 집들이 선물 list
      fx8: look?.fx && ['wedding', 'hearts', 'heartbreak'].includes(look.fx) ? look.fx : null,
      fx9: look?.fx9 ?? null, // Stage 9: race / wish / wishfail / lotto
      race: s9.race, // 경마: deterministic race panel
      prize: ws?.prize ?? null, // 보물: picture, 감정가, the friend of a souvenir
      wished: ws?.wished ?? null, // 보물 소원: the treasure between the two
      trip: ws?.trip ?? null, // 보물섬: path + bag
      festive: !!ws?.festive, // 왕별 칸
      king: !!ws?.king, // 왕하트 칸: golden-pink frame
      strip: ws?.strip ?? null, // the same news in one line for the small strip (banner.js)
      lottoNums: s9.lottoNums,
      ticket: s9.ticket, // 인생역전 로또 긁기

      submap: a.type === 'submapResult' ? submapOf(a) : null,
      hunt: wx.hunt, // 세계 설정: 토벌 — the 요괴 in the window (hop / gloat)
      weed: wx.weed, // 풀뽑기 검정 — stamp + grade badge / work basket
      island: sx.island, // 노년 역전: 한방역전섬 (대박 / 적중 / 꽝 / 쪽박 / 은퇴)
      contest: sx.contest, // 노년 대회 — trophy / medal
      auction: sx.auction, // 골동품 경매 — hammer board
      characters,
      mc: g.mc ?? null, // Stage 5.6: small MC corner lines
    };
    return extendSpec(spec, g, { characters, meta, owner }); // 친구 사건 · 한판 승부 · 리모델링: a board fills the window
  }

  /** Stage 6: job badge in the window for job / rank-up / hidden-job cut-ins ({icon, title, stars, sub}). */
  function jobBadgeFor(a) {
    if (!['jobChanged', 'rankUp', 'hiddenJobUnlocked'].includes(a?.type) || !a.jobId) return null;
    const info = jobInfo(a.jobId, getMeta()?.jobs);
    const rank = Number(a.rank) || 1;
    const max = Math.max(info?.maxRank ?? 1, rank);
    const title = info?.name ?? a.jobName ?? a.jobId;
    const rn = a.rankName ?? rankName(info, rank);
    const img = artFor('job', a.jobId);
    if (a.type === 'hiddenJobUnlocked') return { icon: info?.icon ?? '🌟', img, title, stars: '', sub: info?.desc ?? '', kind: 'hiddenjob' };
    return { icon: info?.icon ?? '💼', img, title, stars: info?.partTime && max <= 1 ? '' : rankStars(rank, max), sub: rn === title ? '' : rn, kind: a.type === 'rankUp' ? 'rankup' : 'job' };
  }

  /** Stage 7: card art badge (sabotage / 공약 / block / card gained) or item badge (purchase). */
  function stage7Badge(a, meta) {
    if ((a?.type === 'cardUsed' && isCardAnchor(a)) || a?.type === 'cardBlocked' || a?.type === 'cardGained') {
      const info = cardInfo(a.cardId, meta);
      if (!info) return null;
      const sub = a.type === 'cardBlocked' ? `🛡️ ${josa(cardInfo('lawyer', meta).name, '으로/로')} 막았다!` : a.type === 'cardGained' ? info.desc || cardKindLabel(info) : cardKindLabel(info);
      return { icon: info.icon, img: artFor('card', a.cardId), title: info.name, stars: '', sub, kind: `card k-${info.kind} c-${info.color}${a.type === 'cardBlocked' ? ' blocked' : ''}` };
    }
    if (a?.type === 'itemBought') {
      const info = itemInfo(a.itemId, meta);
      return { icon: info.icon, img: artFor('item', a.itemId), title: info.name, stars: '', sub: info.desc || '새 아이템!', kind: 'item' };
    }
    return null;
  }

  /**
   * Stage 8 chips / panels of a group (mutates `chips`): 💌 집들이 선물 per guest + total, 🐣 반려동물 입양, 🎂 / 🏆 / ⭐ pet
   * events, 🏠 purchase (price, 🔁 보상판매, 🎫 청약), 펫 광고 수입 / 보상판매 / 펫 훈련 학교 follow-ups, 🏠 단짝 생활비 on pay
   * day. → {cast, house, dol, pairs,
   * pairCast, gifts}
   */
  function stage8Extras(g, { characters, chips, meta }) {
    const a = g.anchor;
    const out = { cast: [], house: null, dol: null, pairs: null, pairCast: [], gifts: null };
    const who = (id) => (id && id !== g.charId ? `${nameOf(characters, id)} ` : '');
    const main = characters.find((c) => c.id === g.charId) ?? null;
    const kidName = (charId, childId) => (characters.find((c) => c.id === charId)?.children ?? []).find((k) => k.id === childId)?.name ?? '';
    try {
      out.cast = familyCast(g, characters, { meta });
    } catch {
      out.cast = [];
    }
    switch (a.type) {
      case 'married': {
        const gifts = weddingGifts(a, characters);
        out.gifts = gifts;
        const sp = partnerInfo(a.spouse ?? main?.spouse, meta);
        if (sp) chips.unshift({ text: `💞 단짝 ${sp.name} ${sp.speciesIcon} ${sp.traitIcon}${sp.starsText ? ` ${sp.starsText}` : ''}`, kind: 'plus love' });
        const many = gifts.rows.length > 2; // per-guest chips get short (the total names the gift)
        for (const r of gifts.rows) chips.push({ text: many ? `💌 ${r.name} +${won(r.amount)}` : `💌 ${r.name} 집들이 선물 +${won(r.amount)}`, who: r.name, kind: 'plus', minor: many });
        if (!gifts.rows.length) chips.push({ text: '💌 집들이 선물은 마음만…', kind: '' });
        if (gifts.total > 0 && gifts.rows.length > 1) chips.push({ text: `🎉 집들이 선물 합계 +${won(gifts.total)}${many ? ` (${gifts.rows.length}명)` : ''}`, kind: 'plus', keep: true });
        break;
      }
      case 'childBorn': {
        if (a.twin) chips.unshift({ text: '🐣🐣 쌍둥이 입양!', kind: 'plus love' }); // both names stand under the pets (a single one: the badge names it)
        break;
      }
      case 'childGrew': {
        const info = CHILD_GROW[a.kind];
        const name = kidName(g.charId, a.childId);
        if (info && !['dol', 'exam', 'job'].includes(a.kind)) chips.unshift({ text: `${info.icon} ${name ? `${name} ` : ''}${info.label}`, kind: '' }); // (those three: the sign says it, the name stands under the pet)
        if (a.kind === 'dol') {
          out.dol = true;
          const gifts = weddingGifts(a, characters);
          out.gifts = gifts;
          const many = gifts.rows.length > 2;
          for (const r of gifts.rows) chips.push({ text: many ? `💌 ${r.name} +${won(r.amount)}` : `💌 ${r.name} 입양 축하금 +${won(r.amount)}`, who: r.name, kind: 'plus', minor: many });
          if (many && gifts.total > 0) chips.push({ text: `🎂 입양 축하금 합계 +${won(gifts.total)} (${gifts.rows.length}명)`, kind: 'plus', keep: true });
        } else if (a.kind === 'job' && Number(a.amount) > 0) chips.push({ text: `💌 앞으로 펫 광고 수입 +${won(Number(a.amount))}`, kind: 'plus' });
        else if (Number(a.amount) && !g.money.some((m) => m.charId === g.charId)) chips.push({ text: `${info?.icon ?? '💰'} ${Number(a.amount) > 0 ? '+' : ''}${won(Number(a.amount))}`, kind: Number(a.amount) > 0 ? 'plus' : 'minus' });
        break;
      }
      case 'houseBought': {
        const h = houseInfo(a.houseId, meta);
        const discount = Number(a.discount) || (a.subscription && Number(a.basePrice) > Number(a.price) ? Number(a.basePrice) - Number(a.price) : 0);
        out.house = { id: a.houseId, name: h?.name ?? a.houseId, icon: h?.icon ?? '🏠', price: Number(a.price) || null, value: Number(a.value) || null, lucky: !!a.lucky, art: artFor('house', a.houseId) };
        if (Number(a.price) > 0 && !g.money.some((m) => m.charId === a.charId && m.delta < 0)) chips.push({ text: `🏠 -${won(Number(a.price))}`, kind: 'minus' });
        // the houseSold follow-up names the old house → its chip replaces this one
        if (Number(a.tradeIn) > 0 && !(g.family ?? []).some((f) => f.type === 'houseSold' && f.charId === a.charId)) chips.push({ text: `🔁 ${tradeInWord(meta)} +${won(Number(a.tradeIn))}`, kind: 'plus' });
        if (discount > 0) chips.push({ text: `🎫 청약 당첨 -${won(discount)}`, kind: 'plus' });
        if (a.lucky) chips.push({ text: `✨ 골드 매물${Number(a.value) > Number(a.price) ? ` (자산가치 ${won(Number(a.value))})` : ''}`, kind: 'plus' });
        break;
      }
      case 'schoolMeet': {
        const pairs = schoolMeetPairs(a, characters, meta);
        out.pairs = pairs;
        // the window: my pair first, then the others (2 pairs = 4 figures at most)
        const mine = pairs.filter((p) => p.char.isMe);
        out.pairCast = [...mine, ...pairs.filter((p) => !p.char.isMe)].slice(0, 2);
        break;
      }
      case 'met': {
        // (name, species, trait and ★ stand on the badge)
        if (a.match) chips.push({ text: '💞 찰떡궁합!', kind: 'plus love' });
        if (Number(a.affection) > 0) chips.push({ text: `❤️ 친밀도 ${Number(a.affection)}`, kind: 'love' });
        break;
      }
      case 'dated': {
        const gain = Number(a.gain);
        if (gain > 0) chips.push({ text: `❤️ 친밀도 +${gain}${Number(a.affection) > 0 ? ` (${Number(a.affection)})` : ''}`, kind: 'plus love' });
        if (a.match) chips.push({ text: '🎯 취향 저격!', kind: 'plus love' });
        break;
      }
      case 'proposed':
        if (!a.success) chips.unshift({ text: '💔 아직은 이르대요…', kind: 'minus' });
        break;
      default:
        break;
    }
    // follow-ups: 펫 광고 수입 / 집 보상판매 / 펫 훈련 학교 (훈련비)
    for (const f of g.family ?? []) {
      if (f.type === 'allowance') chips.push({ text: `💌 ${who(f.charId)}${kidName(f.charId, f.childId) || '반려동물'} 펫 광고 수입 +${won(Number(f.amount) || 0)}`, kind: 'plus' });
      else if (f.type === 'houseSold') chips.push({ text: `🔁 ${who(f.charId)}${houseInfo(f.houseId, meta)?.name ?? '집'} ${tradeInWord(meta)}${Number(f.amount) ? ` +${won(Number(f.amount))}` : ''}`, kind: 'plus' });
      else if (f.type === 'childGrew') {
        const info = CHILD_GROW[f.kind];
        chips.push({ text: `${info?.icon ?? '🐾'} ${who(f.charId)}${kidName(f.charId, f.childId)} ${info?.label ?? '성장'}${Number(f.amount) ? ` ${Number(f.amount) > 0 ? '+' : ''}${won(Number(f.amount))}` : ''}`, kind: Number(f.amount) < 0 ? 'minus' : '' });
      }
    }
    // 🏠 단짝 생활비: the 단짝's share of a pay day
    for (const s of g.salary ?? []) if (Number(s.spouseAmount) > 0) chips.push({ text: `🏠 ${who(s.charId)}단짝 생활비 +${won(Number(s.spouseAmount))}`, kind: 'salary' });
    return out;
  }

  /** Stage 8 badges: 💘 the new friend (species · trait · ★), 🐣 the new pet. */
  function stage8Badge(a, g, { characters, meta }) {
    if (a?.type === 'met') {
      const c = characters.find((x) => x.id === g.charId);
      const pi = partnerInfo(a.partner ?? c?.love?.partner, meta);
      if (pi) return { icon: pi.speciesIcon ?? pi.traitIcon, img: artFor('npc', pi.species), title: pi.name, stars: pi.starsText, sub: `${pi.speciesName ?? ''} · ${pi.traitIcon} ${pi.traitName}`, kind: 'partner' };
    }
    if (a?.type === 'childBorn' && !a.twin) {
      const k = childInfo(a.child, meta);
      if (k) return { icon: k.speciesIcon ?? '🐣', img: artFor('pet', k.species), title: k.name, stars: '', sub: `${k.speciesName} · ${k.genius ? '🌟 천재 펫 · ' : ''}${k.traitName || '우리 집에 왔어요'}`, kind: `baby${k.genius ? ' genius' : ''}` };
    }
    return null;
  }

  /**
   * Stage 9 chips / panels (mutates `chips`): the submap outcome (💰 amount when no money follow-up names it, 🎟️ odds,
   * stat), the treasure badge + chest panel. → {badge, race, treasure, lottoNums}
   */
  function stage9Extras(g, { chips, meta }) {
    const a = g.anchor;
    const out = { badge: null, race: null, lottoNums: null, ticket: null };
    if (a.type !== 'submapResult') return out;
    const opt = parseOptionId(a.optionId);
    const ok = submapSuccess(a);
    if (opt.kind === 'horse') {
      out.race = racePlan(a);
      chips.unshift({ text: `🐎 배당 ×${out.race.chosen ?? '?'}`, kind: '' }); // the sign says how it ended
    }
    if (opt.kind === 'lotto' && Array.isArray(a.numbers)) out.lottoNums = a.numbers.slice(0, 6);
    if (opt.kind === 'lotto') out.ticket = { rank: a.rank ?? null, prize: Number(a.prize) || 0, win: ok === true, jackpot: String(a.result) === 'jackpot' || a.rank === 'jackpot' };
    const amt = Number(a.amount);
    if (amt && !g.money.some((m) => m.charId === g.charId)) chips.push({ text: `${amt > 0 ? '💰 +' : '💸 '}${won(amt)}`, kind: amt > 0 ? 'plus' : 'minus' });
    if (a.stat && !(g.stats ?? []).some((st) => st.charId === g.charId && st.stat === a.stat)) {
      const c = statChip({ stat: a.stat, delta: Number(a.delta ?? a.gain) || 1 });
      chips.push(c);
    }
    return out;
  }

  /**
   * 세계 설정 chips / panels (mutates `chips`): 토벌 — the monster (⚔️ name 토벌 성공 / 💥 실패), 토벌 n회, 🔱 / 🛡️ helpers, 🤕 injury,
   * the reward when no money follow-up names it; 풀뽑기 — 📝 합격 / 불합격 with the grade, work pay. → {badge, hunt, weed, big}
   */
  function worldExtras(g, { chips, meta }) {
    const a = g.anchor;
    const out = { badge: null, hunt: null, weed: null, big: false };
    if (a.type === 'huntResult') {
      const h = huntOutcome(a, { meta });
      const m = h.monster;
      out.hunt = { monsterId: m.id, name: m.name, icon: m.icon, power: m.power, win: h.win, injured: h.injured, art: artFor('monster', m.id) };
      out.big = h.big;
      chips.unshift({ text: out.hunt.art ? m.name : `${m.icon} ${m.name}`, kind: h.win ? 'plus' : 'minus' }); // the sign says how it ended, the picture who it was
      const amt = h.amount;
      if (amt && !g.money.some((x) => x.charId === g.charId)) chips.push({ text: `${amt > 0 ? '💰 +' : '💸 '}${won(amt)}`, kind: amt > 0 ? 'plus' : 'minus' });
      if (h.win && h.hunts) chips.push({ text: `⚔️ 토벌 ${h.hunts}회`, kind: '' });
      if (h.sasumata) chips.push({ text: '🔱 사스마타', kind: 'plus' });
      if (h.armor) chips.push({ text: h.win ? '🛡️ 갑옷' : '🛡️ 갑옷 덕분에 손해 절반', kind: 'plus' });
      if (h.injured > 0) chips.push({ text: `🤕 부상 ${h.injured}턴`, kind: 'minus' });
    } else if (a.type === 'weedResult') {
      const w = weedOutcome(a);
      out.weed = { action: w.action, pass: w.pass, level: w.level, grade: w.grade, target: w.target, payday: w.payday };
      out.big = w.big;
      // (검정: the sign, the stamp with the grade and the box tell it; no chip says it again)
      if (w.action !== 'exam' && w.amount && !g.money.some((x) => x.charId === g.charId)) chips.push({ text: `🌿 +${won(w.amount)}`, kind: 'plus' });
    }
    return out;
  }

  /**
   * 노년 역전 chips / panels (mutates `chips`): items' 노년 활용 (follow-ups or a lone seniorItem), 한방역전섬 (대박 ×n / 쪽박 /
   * 꽝, the numbers vs the roll, 🍀), 노년 대회 (theme · 우승 / 입상 / 탈락, the helping item), 경매 (lot · ×hammer, 💎 명품, 가짜).
   * → {island, contest, auction, big}
   */
  function seniorExtras(g, { chips, meta, characters = [] }) {
    const a = g.anchor;
    const out = { island: null, contest: null, auction: null, big: false };
    for (const s of [...(a.type === 'seniorItem' ? [a] : []), ...(g.senior ?? [])]) {
      const t = seniorItemText(s, { meta, won });
      const who = s.charId && s.charId !== g.charId ? `${nameOf(characters, s.charId)} ` : '';
      chips.push({ text: who ? `${who}${t.text}` : t.text, kind: 'plus senior' });
    }
    if (a.type === 'islandResult') {
      const o = islandOutcome(a);
      out.island = o;
      out.big = o.big;
      if (o.retire) {
        // (the sign shows the place)
        if (o.prize && !g.money.some((m) => m.reason === 'goalPrize')) chips.unshift({ text: `🏁 은퇴 상금 +${won(o.prize)}`, kind: 'plus' });
      } else {
        // (the lettering and the line in the box tell the outcome: the chips only add the rest)
        if (o.bust) chips.unshift({ text: '🌾 빈곤 농장행', kind: 'minus' });
        if (o.covers.length && o.roll != null) chips.push({ text: `🎯 ${o.covers.join('·')} → ${o.roll}`, kind: '' });
        if (o.lucky) chips.push({ text: '🍀 행운의 숫자', kind: 'plus' });
      }
    } else if (a.type === 'contestResult') {
      const o = contestOutcome(a, { meta });
      out.contest = o;
      out.big = o.big;
      // (the name of the contest stands in the text)
      if (o.item) chips.push({ text: `${o.item.icon} ${o.item.name} 효과`, kind: 'plus senior' });
    } else if (a.type === 'auctionResult') {
      const o = auctionOutcome(a, { meta });
      out.auction = { ...o, hammer: meta?.balance?.senior?.auction?.hammer ?? [] };
      out.big = o.big;
      chips.unshift(o.fake ? { text: `💥 ${o.name} 가짜!`, kind: 'minus' } : { text: `${o.icon} ${o.name} 낙찰`, kind: o.cheap ? '' : 'plus' });
      if (o.premium) chips.push({ text: `💎 명품 프리미엄 ×${o.premium}`, kind: 'plus senior' });
    }
    return out;
  }

  /**
   * 세계 설정: 쿠지 뽑기 (the Chiikawa world's lottoDraw) → studio cut-in (MCs when they have lines) or a kuji cut-in: the box,
   * one ticket per holder peeled in turn (1등 … 꽝), the rows with prize chips in the box; 1등 = the big plush + confetti.
   */
  function kujiSpec(g, { characters = [] } = {}) {
    const a = g.anchor;
    const meta = getMeta();
    const rows = kujiRows(a, { characters, meta, won });
    const lines = g.studio?.length ? g.studio : g.mc?.length ? g.mc : null;
    const text = [kujiSummary(rows)];
    const mine = rows.some((r) => r.char?.isMe);
    const jackpot = rows.find((r) => r.jackpot) ?? null;
    const drawMs = 900 + rows.length * 700;
    const base = {
      key: `kuji:${a.eraId ?? ''}:${rows.map((r) => `${r.charId}${r.rank}`).join('-')}`,
      tone: 'treasure',
      scene: 'kuji',
      tag: '🎟️ 쿠지 뽑기',
      who: '🎟️ 쿠지 뽑기',
      text,
      line: null,
      speaker: null,
      chips: rows.filter((r) => r.won).map((r) => ({ text: `${r.icon} ${r.name} ${r.label}`, kind: 'plus' })),
      cast: [],
      bigWin: !!jackpot,
      currentId: null,
      era: '',
      characters,
      kuji: { rows, jackpot: jackpot ? { name: jackpot.name, title: jackpot.title } : null },
      sfx: 'fanfare',
    };
    if (lines) {
      const spec = studioSpec(lines, { key: base.key, tone: 'treasure', title: base.tag, characters });
      return { ...spec, ...base, kind: 'mc', mcScript: lines, text: [], kujiText: text, autoMs: Math.max(spec.autoMs, drawMs + 3500) + (mine ? 1500 : 0), own: mine };
    }
    return { ...base, kind: 'kuji', autoMs: drawMs + (mine ? 6000 : 4200) + (jackpot ? 1200 : 0), own: mine };
  }

  /**
   * Stage 8: 부동산 시세 → studio cut-in (MCs when the group has lines) with the market chart and every owner's new value.
   */
  function marketSpec(g, { characters = [] } = {}) {
    const a = g.anchor;
    const mk = marketInfo(a) ?? { mult: 1, pct: 0, dir: 'flat', text: '' };
    const meta = getMeta();
    const up = mk.mult >= 1;
    // owners at the time of the event (`changes`), else the current state
    const owners = Array.isArray(a.changes)
      ? a.changes.map((x) => ({ char: characters.find((c) => c.id === x.charId), house: houseInfo(x.houseId, meta), before: Number(x.before) || 0, value: Number(x.after) || 0 })).filter((o) => o.char)
      : characters.filter((c) => c.house?.id).map((c) => ({ char: c, house: houseInfo(c.house.id, meta), value: Number(c.house.value) || 0 }));
    const text = [fallbackText(a), owners.length ? `집주인 ${owners.length}명의 자산가치가 ${up ? '올랐어요' : '내렸어요'}!` : '아직 집을 가진 사람이 없어요.'];
    const lines = g.studio?.length ? g.studio : g.mc?.length ? g.mc : null;
    const base = {
      key: `market:${a.eraId ?? ''}:${mk.mult}`,
      tone: up ? 'treasure' : 'bad',
      scene: 'studio',
      tag: tagLabel(a, { tones: pres().tones }),
      who: `🏠 ${meta?.houses?.texts?.market || '부동산 시세'} 속보`,
      text,
      line: null,
      speaker: null,
      chips: [], // every owner's value stands on the board (houseArt.marketBoardHtml)
      cast: [],
      bigWin: false,
      currentId: null,
      era: '',
      characters,
      market: { mult: mk.mult, dir: mk.dir, rows: owners, title: `🏠 ${a.reason === 'announce' ? '중년 ' : ''}${meta?.houses?.texts?.market || '부동산 시세'}` },
      sfx: up ? 'fanfare' : 'thud',
    };
    if (lines) {
      const spec = studioSpec(lines, { key: base.key, tone: base.tone, title: base.tag, characters });
      return { ...spec, ...base, kind: 'mc', mcScript: lines, text: [], marketText: text, autoMs: Math.max(spec.autoMs, 5200), own: owners.some((o) => o.char.isMe) };
    }
    return { ...base, kind: 'market', autoMs: autoAdvanceMs({ owner: owners.some((o) => o.char.isMe), reduced: isReduced() }) + 1200, own: owners.some((o) => o.char.isMe) };
  }

  /** 🏅 올해의 특별상 (once per game): 호야 & 봄이 with the announced cards and the secret ones; without the dogs the cards alone. */
  function awardSpec(g, { characters = [] } = {}) {
    const a = g.anchor;
    const news = awardNews(a);
    const lines = g.studio?.length ? g.studio : g.mc?.length ? g.mc : null;
    const base = { key: 'awards', tone: 'result', scene: 'studio', tag: tagLabel(a, { tones: pres().tones }), chips: [], cast: [], bigWin: false, currentId: null, era: '', characters, own: true, awardNews: news, sfx: 'fanfare' };
    if (!lines) return { ...base, kind: 'market', who: '', text: [news.text], line: null, speaker: null, autoMs: 6500 };
    const spec = studioSpec(lines, { key: base.key, tone: base.tone, title: base.tag, characters });
    return { ...spec, ...base, kind: 'mc', mcScript: lines, autoMs: Math.max(spec.autoMs, 7000) };
  }

  /** 🎁 what a gift / trade side carries ("50만원" / "택시 카드"). */
  function giftWhat(x, meta) {
    if (Number(x?.money) > 0) return won(Number(x.money));
    if (x?.cardId) return withCardWord(cardInfo(x.cardId, meta).name);
    return '';
  }

  /**
   * Stage 7: 전국 로또 → studio cut-in (MCs when they have lines) with the ball draw on the screen and the entries in
   * the dialogue box. `g.studio` / `g.mc` = 봄이·호야 lines (`lotto`).
   */
  function lottoSpec(g, { characters = [] } = {}) {
    const a = g.anchor;
    const lotto = lottoRows(a, { characters, won });
    const lines = g.studio?.length ? g.studio : g.mc?.length ? g.mc : null;
    const best = lotto.rows[0];
    const text = !lotto.rows.length ? ['로또 카드를 가진 사람이 없어 추첨만 했어요.'] : best?.prize > 0 ? [`🎉 ${best.name} ${best.matches}개 일치! ${won(best.prize)} 당첨!`] : ['아쉽게도 이번 회차 당첨자는 없어요…'];
    const mine = lotto.rows.some((r) => r.char?.isMe);
    const drawMs = 900 + lotto.numbers.length * 900;
    const base = {
      key: `lotto:${a.eraId ?? ''}:${lotto.numbers.join('-')}`,
      tone: 'treasure',
      scene: 'studio',
      tag: tagLabel(a, { tones: pres().tones }),
      who: '🎱 전국 로또 추첨',
      text,
      line: null,
      speaker: null,
      chips: lotto.rows.filter((r) => r.prize > 0).map((r) => ({ text: `🎱 ${r.name} +${won(r.prize)}`, kind: 'plus' })),
      cast: [],
      bigWin: false,
      currentId: null,
      era: '',
      characters,
      lotto,
      sfx: 'fanfare',
    };
    if (lines) {
      const spec = studioSpec(lines, { key: base.key, tone: 'treasure', title: base.tag, characters });
      return { ...spec, ...base, kind: 'mc', mcScript: lines, text: [], lottoText: text, autoMs: Math.max(spec.autoMs, drawMs + 3500) + (mine ? 1500 : 0), own: mine };
    }
    return { ...base, kind: 'lotto', autoMs: drawMs + (mine ? 6000 : 4200), own: mine };
  }

  /** Stage 6: a news flash on its own (no MC studio in the batch / MCs off) → 📰 속보 cut-in in the studio. */
  function newsSpec(g, { characters = [] } = {}) {
    const a = g.anchor;
    const news = g.news ?? { title: a.title, text: a.text, tone: a.tone };
    return {
      key: `news:${a.eraId ?? ''}:${a.newsId ?? ''}`,
      kind: 'news',
      tone: news.tone && news.tone !== 'neutral' ? news.tone : 'neutral',
      scene: 'studio',
      tag: '📰 뉴스 속보',
      who: '📰 인생 뉴스',
      text: [news.title, news.text].filter(Boolean),
      line: null,
      speaker: null,
      chips: [],
      cast: [],
      news,
      bigWin: false,
      currentId: null,
      era: '',
      autoMs: autoAdvanceMs({ owner: false, reduced: isReduced() }) + 1500,
      characters,
      mc: g.mc ?? null,
    };
  }

  /**
   * Studio MC cut-in (Stage 5.6): 호야 & 봄이 center stage on the TV-studio background, dialogue in the box.
   * @param {object[]} lines  [{speaker, line, expression, pose}]
   */
  function studioSpec(lines, { key = 'mc', tone = 'good', title = '', era = '', characters = [], currentId = null, news = null } = {}) {
    return {
      key: `mc:${key}`,
      kind: 'mc',
      tone,
      scene: 'studio',
      tag: title?.replace(/^🎙️\s*(?=\p{Extended_Pictographic})/u, '') || '🎙️ 인생 방송국', // one picture on the tab: 「🧧 설날 대잔치」
      who: '🎙️ 인생 방송국 · 호야 & 봄이',
      text: [],
      line: null,
      speaker: null,
      chips: [],
      cast: [],
      bigWin: false,
      currentId,
      era,
      autoMs: mcScriptMs(lines, { delay: 350, gap: 1500, hold: 1600 }) + 400,
      characters,
      mcScript: lines,
      eraCard: /^eraTransition:/.test(key) ? eraIntro({ eraId: key.split(':')[1] || null, name: era }) : null, // the era's title card comes first
      news, // Stage 6: the era's news flash (headline strip on the studio screen)
    };
  }

  function sceneLabel(scene) {
    return pres().scenes?.[scene]?.label ?? '';
  }

  function eraLabel(room, c) {
    if (!room?.board) return '';
    // loop maps: the shared era clock (「청년 7/15턴」 / 「노년 · 골인 경쟁」)
    const clock = eraClock(room);
    if (clock.round != null || clock.race) return eraClockText(clock);
    const era = room.board.eras[c?.position?.eraIndex ?? 0];
    return `${era?.name ?? ''} 시대 · 턴 ${room.turn?.turnNo ?? ''}`;
  }

  function promptSpec(p, { characters = [], forMe = [], room = null } = {}) {
    const subject = characters.find((c) => c.id === p.charId);
    const answered = new Set(p.answered ?? []);
    const waitingIds = p.forCharacterIds.filter((id) => !answered.has(id));
    const castIds = [...(p.kind === 'friendAll' ? [] : [p.charId]), ...forMe.map((c) => c.id), ...waitingIds].filter((id, i, a) => id && a.indexOf(id) === i).slice(0, 3);
    const cast = castIds
      .map((id) => characters.find((c) => c.id === id))
      .filter(Boolean)
      .map((c) => ({ char: c, pose: c.id === p.charId ? (p.kind === 'routeChoice' ? 'wave' : 'idle') : 'idle', emotion: c.id === p.charId && p.emotion !== 'neutral' ? p.emotion : null }));
    // Stage 7: 상점 / 명절 prompts default to their own scene + tone when the server leaves them neutral
    const kindLook =
      {
        shop: { tone: 'treasure', scene: 'shop' },
        holiday: { tone: 'holiday', scene: 'holiday' },
        // Stage 8
        meet: { tone: 'love', scene: 'none' },
        date: { tone: 'love', scene: 'none' },
        propose: { tone: 'love', scene: 'park' },
        house: { tone: 'treasure', scene: 'none' },
        // Stage 9 submaps
        hometown: { tone: 'good', scene: 'hometown' },
        temple: { tone: 'good', scene: 'temple' },
        jeju: { tone: 'holiday', scene: 'jeju' },
        reversal: { tone: 'treasure', scene: 'casino' },
        // loop maps
        passTile: { tone: 'good', scene: 'shop' },
        wishPick: { tone: 'good', scene: p.context?.source === 'temple' ? 'temple' : 'none' },
        expedition: { tone: 'treasure', scene: 'island' },
        allIn: { tone: 'treasure', scene: 'casino' },
        club: { tone: 'good', scene: 'school' },
        // 세계 설정 (치이카와 모드)
        hunt: { tone: 'career', scene: 'hunt-forest' },
        weed: { tone: 'good', scene: 'weed-field' },
        // 노년 역전
        island: { tone: 'treasure', scene: 'island' },
        islandPick: { tone: 'treasure', scene: 'island' },
        contest: { tone: 'result', scene: 'stage' },
        auction: { tone: 'treasure', scene: 'auction' },
        ...FRIEND_PROMPT_LOOK, // 친구 사건 · 리모델링 · 한판 승부
      }[p.kind] ?? null;
    // Stage 8: the partner (date / propose) or the candidates (meet) stand next to the character
    if (subject && cast.length && ['meet', 'date', 'propose'].includes(p.kind)) {
      const extra = [];
      if (p.kind === 'meet') {
        for (const o of p.options ?? []) {
          const spec = o.partner ?? (subject.love?.candidates ?? []).find((x) => x?.id === o.partnerId) ?? (p.context?.candidates ?? []).find((x) => x?.id === o.partnerId);
          const npc = npcCharacter(spec, { prefix: 'partner' });
          if (npc) extra.push({ char: npc, role: 'partner', scale: 1, pose: 'wave', emotion: 'shy', glyph: null });
        }
      } else {
        const npc = npcCharacter(subject.love?.partner ?? subject.spouse, { prefix: 'partner' });
        if (npc) extra.push({ char: npc, role: 'partner', scale: 1, pose: p.kind === 'propose' ? 'idle' : 'wave', emotion: p.kind === 'propose' ? 'shy' : 'love', glyph: null });
      }
      if (extra.length) cast.splice(1, cast.length, ...extra.slice(0, 2));
    }
    const tone = p.tone && (p.tone !== 'neutral' || !kindLook) ? p.tone : kindLook?.tone ?? 'neutral';
    const scene = p.scene && (p.scene !== 'none' || !kindLook) ? p.scene : kindLook?.scene ?? 'none';
    const anchor = { type: 'prompt', tone, title: p.title, kind: p.kind };
    return {
      key: `prompt:${p.promptId}`,
      kind: 'prompt',
      tone,
      scene,
      tag: friendPromptTag(p, getMeta()) ?? tagLabel(anchor, { tones: pres().tones }),
      who: `${p.kind === 'holiday' && !forMe.length ? '' : subject?.name ?? ''}${sceneLabel(scene) ? ` · ${sceneLabel(scene)}` : ''}`.replace(/^ · /, ''),
      text: [p.text || p.title].filter(Boolean), // the title is the tag above the window (no repeat)
      line: p.line ?? null,
      speaker: p.charId,
      chips: [],
      cast,
      bigWin: false,
      king: isKingPrompt(p), // 왕하트: golden-pink frame
      currentId: p.charId,
      era: eraLabel(room, subject),
      autoMs: 0,
      characters,
      prompt: {
        promptId: p.promptId,
        charId: p.charId,
        kind: p.kind,
        defaultOptionId: p.defaultOptionId ?? null, // where the cursor starts
        options: (p.options ?? []).map((o) => {
          const x = optionExtras(p, o, { jobs: getMeta()?.jobs, character: subject, cards: getMeta()?.cards });
          const px = passOptionExtras(p, o, { won }); // loop maps: 찬스 광장 (시주 / 확률 / 찬스 버프)
          const desc = routeOptionInfo(p, o);
          const icon = o.icon || x.icon || px.icon || (p.kind === 'holiday' ? HOLIDAY_OPTION_ICON[o.id] ?? '' : '');
          return { ...o, icon, label: optionLabel({ ...o, icon }), desc, badges: optionBadgeList(x, px.badges, { won }) };
        }),
        forMe,
        context: p.context ?? null, // 세계 설정: the hunt prompt's monster (window art)
        room, // Stage 8 house listings: owners / capacity
        forCharacterIds: p.forCharacterIds ?? [], // 친구 사건: whom the question is for, who has answered
        answered: p.answered ?? [],
        deadlineAt: p.deadlineAt,
        waitingNames: waitingIds.map((id) => characters.find((c) => c.id === id)?.name ?? id),
      },
    };
  }

  return { specFromGroup, studioSpec, promptSpec, sceneLabel };
}
