// Cut-in rules of 아슬아슬 · 보물 소원 · 보물섬 · 1등 도착 · 별 / 하트 / 운없음 칸 (pure: no DOM; test/client-wishes.test.js). The shared cut-in modules
// ask here: cutinMap (anchors, folding, tags, texts), cutinPolicy (big / banner), cutinShow (sign, suspense meter), cutinSpecs (look, chips).
import { josa, won } from '../format.js';
import { appraisalText, expeditionStepView, isExpeditionBig, isKingStar, thrillView, tileTag, treasureView, treasureWishView, wasSaved } from '../shared/wishPlay.js';

// ---------- groups (cutinMap.planCutins) ----------

/** Always anchors and boundaries. */
export const WISH_ANCHORS = new Set(['thrillResult', 'treasureWish', 'expeditionStep']);
/** Never a cut-in of their own: a find that lies in a 보물섬 bag, the first step on the island (the prompt shows it), a one-treasure homecoming. */
export const isWishQuiet = (e) => (e?.type === 'treasureFound' && !!e.quiet) || (e?.type === 'expeditionStep' && e.cutin === false);
/** Alone: a small banner. */
export const isWishLone = (e) => e?.type === 'passFirst';

/**
 * One cut-in for one thing: the finds of a 보물섬 bag belong to the 귀환 / 지도 cut-in in front of them (`g.finds`), whose own log line is the
 * text. The souvenir friend of a find joins the group (`g.friendId`).
 */
export function foldWishes(groups) {
  for (const g of groups) {
    const a = g.anchor;
    if (a.type === 'expeditionStep') g.texts = g.texts.slice(0, 1);
    if (a.type === 'treasureFound') {
      g.friendId = a.about ?? null;
      // 「치이카와의 매력 +1」 belongs to the friend's portrait on the card, not to the finder
      if (g.friendId) g.involved = g.involved.filter((id) => id !== g.friendId || id === g.charId);
    }
    if (a.type === 'treasureWish' && a.targetId) g.involved = [g.charId, a.targetId].filter(Boolean);
  }
  return groups;
}

// ---------- tags / texts ----------

const TREASURE_WISH_TAG = { ok: '이루어졌다', fail: '다음 기회에', blocked: '막혔다' };
const TRIP_TAG = { found: '발견!', lost: '놓쳤다', saved: '지도가 지켰다', home: '무사 귀환' };
/** Tag of the window; null = not one of mine. */
export function wishTag(a, { tileTypes = null } = {}) {
  switch (a?.type) {
    case 'thrillResult':
      return '😰 아슬아슬';
    case 'treasureWish':
      return `🌠 보물 소원 · ${TREASURE_WISH_TAG[a.result] ?? '결과'}`;
    case 'expeditionStep':
      return `🏝️ ${a.stepName || '보물섬'} · ${TRIP_TAG[a.result] ?? '탐험'}`;
    case 'passFirst':
      return '🥇 찬스 광장 1등 도착';
    case 'landed':
      return ['star', 'heart', 'thrill', 'unlucky'].includes(a.tileType) ? tileTag(a.tileType, a.grade, { board: { tileTypes } }) || null : null;
    case 'promptResolved':
      return a.kind === 'wishPick' ? '🌠 소원' : null;
    default:
      return null;
  }
}
/** Name of the landed tile for tags of other tile types: 「왕별 칸」, never 「별 칸 칸」. */
export const landedPlace = (a, tileTypes = null) => tileTag(a?.tileType, a?.grade, { board: { tileTypes } }, { icon: false }) || '';

/** What happened, when the server sent no line; null = not one of mine. */
export function wishText(a, name = '') {
  switch (a?.type) {
    case 'thrillResult':
      return a.text || `${name}의 아슬아슬한 순간!`;
    case 'treasureWish':
      return a.result === 'ok' ? `소원이 이루어졌다! 「${a.name ?? '보물'}」${josa(a.name ?? '보물', '이/가').slice((a.name ?? '보물').length)} ${name}에게 왔다!` : a.result === 'blocked' ? '보물 소원이 막혔어요!' : `${name}의 보물 소원은 다음 기회에… 🍂`;
    case 'expeditionStep':
      return { found: `${name}, 보물을 찾았다!`, lost: `${name}, 가방을 통째로 놓쳤다…`, saved: '지도가 가방을 지켜 줬다!', home: `${name}, 보물을 챙겨 무사히 돌아왔다!` }[a.result] ?? '';
    case 'passFirst':
      return `${name}, 찬스 광장 1등 도착! +${won(Number(a.amount) || 0)}`;
    default:
      return null;
  }
}

// ---------- policy ----------

export const isWishBig = (a) => (a?.type === 'treasureWish' && a.result === 'ok') || isExpeditionBig(a) || isKingStar(a);
/** The holder of a wished-for treasure sees the cut-in like the one who wished. */
export const wishTarget = (a) => (a?.type === 'treasureWish' ? a.targetId ?? null : null);
export const WISH_RANK = { treasureWish: 7, expeditionStep: 5, thrillResult: 5, passFirst: 0 };

// ---------- show: sign + suspense ----------

/** Lettering of my anchors; undefined = not mine (null = mine, without a sign). */
export function wishSign(a, g = null) {
  switch (a?.type) {
    case 'thrillResult': {
      const v = thrillView(a);
      return v.outcome === 'saved' ? { text: '액땜 성공!', kind: 'gold' } : v.outcome === 'ok' ? { text: '성공!', kind: 'gold' } : { text: '아이고…', kind: 'sad' };
    }
    case 'treasureWish':
      return a.result === 'ok' ? { text: '소원 성취!', kind: 'gold' } : a.result === 'blocked' ? { text: '방어 성공!', kind: 'career' } : { text: '다음 기회에…', kind: 'sad' };
    case 'expeditionStep':
      return { found: { text: '보물 발견!', kind: 'gold' }, lost: { text: '놓쳤다…', kind: 'sad' }, saved: { text: '지도 덕분!', kind: 'gold' }, home: { text: '무사 귀환!', kind: 'gold' } }[a.result] ?? null;
    case 'treasureFound':
      return a.about ? { text: '사인 기념품!', kind: 'love' } : { text: '보물 발견!', kind: 'gold' };
    case 'landed':
      if (isKingStar(a)) return { text: '왕별!', kind: 'gold' };
      if (a.tileType === 'unlucky') return g && wasSaved(g) ? { text: '액땜 성공!', kind: 'gold' } : { text: '운없음…', kind: 'sad' };
      return undefined;
    default:
      return undefined;
  }
}

/** Needle position 0..1 on the 아슬아슬 bar: inside the part of the real outcome, away from its borders. */
export function needleStop(chance, success, seed = 0) {
  const p = Math.max(0.02, Math.min(0.98, Number(chance) || 0));
  const [lo, hi] = success ? [0, p] : [p, 1];
  const pad = Math.min(0.05, (hi - lo) * 0.25);
  const f = (Math.abs(Math.floor(seed)) % 1000) / 1000;
  return Math.round((lo + pad + (hi - lo - pad * 2) * f) * 1000) / 1000;
}
export const THRILL = Object.freeze({ spinMs: 1200, holdMs: 600 });
/** Suspense of an 아슬아슬 event (cutinShow.chancePlan): a trembling needle on a chance bar; null for other anchors. */
export function thrillPlan(a, seed = 0) {
  if (a?.type !== 'thrillResult') return null;
  const v = thrillView(a);
  if (v.chance == null) return null;
  return { meter: true, title: v.title, stat: v.stat, percent: v.chance, stop: needleStop(a.chance, a.success === true, seed), win: a.success === true, outcome: v.outcome };
}

// ---------- look + chips (cutinSpecs) ----------

/** Look defaults of my anchors (server tone / scene / emotion win); null = not mine. */
export function wishLook(a) {
  switch (a?.type) {
    case 'thrillResult': {
      const o = thrillView(a).outcome;
      if (o === 'saved') return { tone: 'good', scene: null, pose: 'cheer', emotion: 'joy', sfx: 'fanfare', glyph: '🧿' };
      return o === 'ok' ? { tone: 'good', scene: null, pose: 'jump', emotion: 'joy', sfx: 'fanfare', glyph: '😆' } : { tone: 'bad', scene: null, pose: 'shock', emotion: 'cry', sfx: 'thud', glyph: '😱' };
    }
    case 'treasureWish':
      if (a.result === 'ok') return { tone: 'treasure', scene: null, pose: 'cheer', emotion: 'joy', sfx: 'fanfare', targetPose: 'wave', targetEmotion: 'joy', bigWin: true };
      if (a.result === 'blocked') return { tone: 'good', scene: null, pose: 'shock', emotion: 'sweat', sfx: 'fanfare', targetPose: 'cheer', targetEmotion: 'joy' };
      return { tone: 'neutral', scene: null, pose: 'cry', emotion: 'sweat', sfx: 'thud', targetPose: 'idle', targetEmotion: 'sweat' };
    case 'expeditionStep':
      return {
        found: { tone: 'treasure', scene: 'island', pose: 'jump', emotion: 'joy', sfx: 'fanfare', bigWin: Number(a.step) >= 3 },
        lost: { tone: 'bad', scene: 'island', pose: 'cry', emotion: 'cry', sfx: 'thud' },
        saved: { tone: 'good', scene: 'island', pose: 'cheer', emotion: 'joy', sfx: 'pop' },
        home: { tone: 'treasure', scene: 'island', pose: 'cheer', emotion: 'joy', sfx: 'fanfare' },
      }[a.result] ?? null;
    case 'passFirst':
      return { tone: 'good', scene: null, pose: 'jump', emotion: 'joy', sfx: 'coin', glyph: '🥇' };
    case 'passFirst':
    case 'chanceBuff': {
      const strip = wishStrip(a, { meta, text: texts[0] });
      return strip && { strip };
    }
    case 'landed':
      return isKingStar(a) ? { tone: 'treasure', scene: null, pose: 'cheer', emotion: 'joy', sfx: 'fanfare', glyph: '🌠', bigWin: true, fx: 'gold' } : null;
    default:
      return null;
  }
}

/**
 * What the window shows for my anchors (mutates `chips`): `prize` (a find: picture, name, 감정가, the friend of a souvenir), `wished` (보물 소원:
 * the treasure between the two), `trip` (보물섬: the path and the bag), and the text of an 아슬아슬 event.
 * @returns {{prize?, wished?, trip?, text?: string[], festive?: boolean, king?: boolean}|null}
 */
export function wishExtras(g, { chips = [], meta = null, characters = [], artFor = () => null } = {}) {
  const a = g?.anchor;
  const texts = g?.texts?.length ? g.texts : [wishText(a, characters.find((c) => c.id === g?.charId)?.name ?? '')].filter(Boolean);
  const art = (t) => (t && !t.souvenir ? artFor('treasure', t.id) : null);
  const drop = (test) => {
    for (let i = chips.length - 1; i >= 0; i--) if (test(chips[i])) chips.splice(i, 1);
  };
  const prizeOf = (e) => {
    const v = treasureView(e, meta);
    // always readable, on the smallest window too: the value and the odds of a fake are chips
    const [value, fake] = appraisalText(v).split(' · ');
    if (value) chips.unshift({ text: value, kind: 'plus', keep: true }, ...(fake ? [{ text: fake, kind: v.fake >= 50 ? 'minus' : '', keep: true }] : []));
    return { prize: { ...v, art: art(v), friend: v.about ? characters.find((c) => c.id === v.about) ?? null : null } };
  };
  const saved = wasSaved(g);
  if (saved && ['thrillResult', 'landed'].includes(a?.type)) {
    drop((c) => /사용$/.test(String(c.text ?? '')) && /card/.test(String(c.kind ?? '')));
    chips.unshift({ text: '🧿 부적이 막아 줬다!', kind: 'plus', keep: true });
  }
  // the general mark of event money says nothing here: the tile / the title already names the event
  if (['thrillResult', 'landed'].includes(a?.type)) for (const c of chips) if (/^❗/u.test(String(c.text ?? ''))) c.text = c.text.replace(/^❗\uFE0F?/u, c.kind === 'minus' ? '💸' : '💰');
  switch (a?.type) {
    case 'thrillResult': {
      const v = thrillView(a);
      if (a.saved && !saved) chips.unshift({ text: '🧿 부적이 막아 줬다!', kind: 'plus', keep: true });
      return { text: [v.title, v.text].filter(Boolean), thrill: v, strip: wishStrip(a, { meta }) };
    }
    case 'treasureFound':
      // a souvenir: its second log line (the friend's 매력 +1) is already a chip
      return { ...prizeOf(a), ...(a.about ? { text: texts.slice(0, 1) } : null), strip: wishStrip(a, { meta }) };
    case 'treasureWish': {
      const v = treasureWishView(a, { meta });
      const who = (id) => characters.find((c) => c.id === id) ?? null;
      const holder = who(a.targetId);
      const comp = v.result === 'ok' && v.compensation ? chips.find((c) => /\+/.test(String(c.text)) && String(c.text).includes(holder?.name ?? '\0')) : null;
      if (comp) Object.assign(comp, { text: `💝 ${holder.name} 위로금 +${won(v.compensation)}`, who: holder.name });
      return { text: texts.slice(0, 1), wished: { ...v, art: art(v.treasure), wisher: who(a.charId), holder } };
    }
    case 'expeditionStep': {
      const v = expeditionStepView(a, { meta });
      return { trip: { ...v, bag: v.bag.map((t) => ({ ...t, art: art(t) })), found: v.found ? { ...v.found, art: art(v.found) } : null } };
    }
    case 'passFirst':
    case 'chanceBuff': {
      const strip = wishStrip(a, { meta, text: texts[0] });
      return strip && { strip };
    }
    case 'landed':
      return isKingStar(a) ? { festive: true } : a.tileType === 'heart' && Number(a.grade) >= 2 ? { king: true } : null;
    case 'submapResult': // a 제주 trip that brought a treasure home: one cut-in (cutinMap folds the find into the trip)
      return g.treasure?.type === 'treasureFound' ? prizeOf(g.treasure) : null;
    default:
      return null;
  }
}

/**
 * The small strip for other players' turns (banner.js) tells the outcome in one line: {tag?, line, chips?: false} — the strip names the player itself.
 * null = the cut-in's own tag, first text and chips.
 */
export function wishStrip(a, { meta = null, text = '' } = {}) {
  switch (a?.type) {
    case 'thrillResult': {
      const v = thrillView(a);
      return { tag: v.outcome === 'fail' ? '😰 아슬아슬 실패…' : v.outcome === 'saved' ? '🧿 아슬아슬 액땜' : '😰 아슬아슬 성공!', line: v.text || v.title };
    }
    case 'treasureFound': {
      const v = treasureView(a, meta);
      return { line: [`${v.icon} 「${v.name}」`, appraisalText(v)].filter(Boolean).join(' '), chips: false };
    }
    case 'passFirst':
      return { tag: '🎪 찬스 광장', line: '🥇 이번 시대 1등으로 도착!' };
    case 'chanceBuff': {
      const line = text.replace(/^.*?」 버프! /, ''); // the tag says 찬스 버프, the chip its name
      return line && line !== text ? { line } : null;
    }
    default:
      return null;
  }
}

/** Extra decoration of a decision (왕하트: golden-pink frame + 「무료 · 2배」). */
export const isKingPrompt = (p) => ['meet', 'date', 'propose'].includes(p?.kind) && !!p?.context?.king;
