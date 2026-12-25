// Cut-in rules of 친구 사건 · 한판 승부 · 리모델링 · 올해의 특별상 · 집 사건 (pure: no DOM; test/client-friends.test.js). The shared cut-in modules
// ask here: cutinMap (anchors, folding, tags, texts), cutinPolicy (big / banner / mine), cutinSpecs (look of an event, board of the window).
import { josa, won } from '../format.js';
import { announcedAwards } from '../shared/awardPlan.js';
import { duelGameInfo, duelResultView, friendEventView, friendKind, remodelOutcome, splitIcon } from '../shared/friendPlay.js';

// ---------- groups (cutinMap.planCutins) ----------

/** Always anchors and boundaries. */
export const FRIEND_ANCHORS = new Set(['friendEvent', 'duelResult', 'remodelResult', 'awardsAnnounced']);
/** Starts something new, but is never a cut-in: the versus panel / the cheer card is the show. */
export const isFriendQuiet = (e) => e?.type === 'duelStarted';
/** Chips of the group in front of them; alone a small banner. */
export const FRIEND_FOLLOWUPS = new Set(['houseEvent', 'movingVoucher']);
export const isFriendLone = (e) => FRIEND_FOLLOWUPS.has(e?.type);

/** Full for everybody in 「간단히」: the duel all of them could cheer for, the prizes of this game. */
export const isFriendBig = (a) => a?.type === 'duelResult' || a?.type === 'awardsAnnounced';
export const FRIEND_RANK = Object.freeze({ awardsAnnounced: 9, duelResult: 7, friendEvent: 6, remodelResult: 5, houseEvent: 0, movingVoucher: 0 });

/** Everybody an event is about (so a cut-in with my character in it is mine). */
export function friendInvolved(a) {
  const ids = [a?.charId, a?.targetId, ...(a?.results ?? []).map((r) => r?.charId), ...Object.keys(a?.votes ?? {}), ...(a?.cheers ?? []).map((c) => c?.charId), ...(a?.others ?? []).map((o) => o?.charId)];
  return [...new Set(ids.filter(Boolean))];
}
/** A friend event / duel with one of these characters in it. */
export const friendInvolves = (a, ids) => (a?.type === 'friendEvent' || a?.type === 'duelResult') && friendInvolved(a).some((id) => ids.has(id));

// ---------- tags / texts ----------

/** Tag of the window; null = not one of mine. */
export function friendTag(a) {
  switch (a?.type) {
    case 'friendEvent': {
      const t = splitIcon(a.title);
      return `${t.icon || friendKind(a.kind).icon} ${t.title || '친구 사건'}`;
    }
    case 'duelResult':
      return `⚔️ ${a.gameName || '한판 승부'} · ${a.draw ? '무승부' : '결과'}`;
    case 'remodelResult':
      return `🔨 리모델링${a.name ? ` · ${a.name}` : ''}`;
    case 'awardsAnnounced':
      return '🏅 올해의 특별상 예고';
    case 'houseEvent':
      return '🏠 집 사건';
    case 'movingVoucher':
      return '🚚 이사 지원권';
    default:
      return null;
  }
}
/** Sentence when the batch has no log line; null = not one of mine. */
export function friendText(a, name = '') {
  switch (a?.type) {
    case 'friendEvent':
      return a.text || `${name}의 친구 사건`;
    case 'duelResult':
      return a.draw ? `${a.gameName || '한판'} 무승부! 상금을 나눠 가졌어요` : `${a.gameName || '한판'} 한판, ${josa(name, '이/가')} 이겼다!`;
    case 'remodelResult':
      return `${name}의 집 리모델링 — ${a.delta > 0 ? `집값 +${won(a.delta)}` : a.delta < 0 ? `집값 −${won(-a.delta)}` : '집값은 그대로'}`;
    case 'awardsAnnounced':
      return '올해의 특별상 소식!';
    case 'houseEvent':
      return a.text || `${name}의 집에 일이 생겼다`;
    case 'movingVoucher':
      return a.action === 'used' ? `${josa(name, '이/가')} 이사 지원권을 썼다${a.amount ? ` (−${won(a.amount)})` : ''}` : `${josa(name, '이/가')} 이사 지원권을 받았다`;
    default:
      return null;
  }
}

// ---------- chips of follow-ups ----------

/** 🏠 이웃이 수프를 나눠 줬다 / 🎫 이사 지원권. `who` = 「하치와레 」 for another character. */
export function friendChip(f, who = '') {
  if (f?.type === 'houseEvent') return { text: `🏠 ${who}${f.text ?? '집 사건'}`, kind: f.good ? 'plus' : 'minus' };
  if (f?.type === 'movingVoucher') return { text: f.action === 'used' ? `🚚 ${who}이사 지원권 −${won(Number(f.amount) || 0)}` : `🚚 ${who}이사 지원권 획득`, kind: 'plus' };
  return null;
}

// ---------- look + board (cutinSpecs) ----------

export function friendLook(a) {
  switch (a?.type) {
    case 'friendEvent':
      return { tone: a.kind === 'thanks' || a.kind === 'visit' ? 'love' : 'holiday', scene: a.kind === 'visit' ? 'hospital' : 'park', sfx: { santa: 'sparkle', trip: 'camera', praise: 'applause', ladder: 'boing', thanks: 'heart', visit: 'heart' }[a.kind] ?? 'pop' };
    case 'duelResult':
      return { tone: 'result', scene: 'stage', sfx: a.draw ? 'ding' : 'fanfare' };
    case 'remodelResult':
      return { tone: a.outcome === 'up' ? 'treasure' : a.outcome === 'down' ? 'bad' : 'neutral', scene: 'house', sfx: a.outcome === 'up' ? 'house' : a.outcome === 'down' ? 'fail' : 'poof' };
    default:
      return null;
  }
}

/** How long a board of mine / of others stays (ms): the reveal plus time to read it. */
export function boardMs(board, { owner = false } = {}) {
  const base = { ladder: 5600, duel: 5200, remodel: 4800, praise: 4600, trip: 4600, santa: 4400, thanks: 4000, visit: 4200 }[board?.id] ?? 4400;
  return owner ? base + 1600 : Math.min(base, 4200);
}

/**
 * The spec of a cut-in group with one of my anchors becomes a board: everybody stands on it, amounts and results under each figure, so the
 * window has no cast, chips, sign or bubble of its own (`chips` stay for the banner). Other groups come back unchanged.
 */
export function extendSpec(spec, g, { characters = [], meta = null, owner = false } = {}) {
  const a = g?.anchor;
  const lead = characters.find((c) => c.id === g?.charId);
  const base = { line: null, badge: null, sign: null, quote: a?.line ?? null, face: lead ?? null }; // (`face` = the banner's portrait)
  switch (a?.type) {
    case 'friendEvent': {
      const view = friendEventView(a, characters);
      return withBoard({ ...spec, ...base, chips: friendChips(view), strip: friendStrip(view), names: true, text: [a.text || friendText(a, lead?.name ?? '')], own: spec.own || view.mine }, { id: view.kind, view, seed: `${a.eventId}:${g.charId}:${view.rows.map((r) => r.id).join('')}` }, owner || view.mine);
    }
    case 'duelResult': {
      const view = duelResultView(a, characters, meta);
      const chips = [...view.sides].sort((x, y) => Number(y.win) - Number(x.win)).map((s) => ({ text: `${s.win ? '🏆' : view.draw ? '🤝' : '🍀'} ${s.name} +${won(s.amount)}`, kind: 'plus' }));
      const text = view.draw ? `${view.icon} ${view.name} 한판은 무승부! 상금을 사이좋게 나눠 가졌어요.` : `${view.icon} ${view.name} 한판, ${view.winner?.name ?? ''} 승리!`;
      return withBoard({ ...spec, ...base, chips, names: true, text: [text], own: spec.own || view.mine, face: view.winner?.char ?? lead ?? null, strip: { tag: `⚔️ ${view.name}`, line: view.draw ? '무승부! 상금은 반씩!' : `${view.winner?.name ?? ''} 승리! +${won(view.winner?.amount ?? 0)}`, chips: false } }, { id: 'duel', view }, owner || view.mine);
    }
    case 'remodelResult': {
      const view = remodelOutcome(a);
      const chips = [{ text: view.delta ? `🏠 집값 ${view.delta > 0 ? '+' : '−'}${won(Math.abs(view.delta))}` : '🏠 집값 그대로', kind: view.delta > 0 ? 'plus' : view.delta < 0 ? 'minus' : '' }, ...(view.cost > 0 ? [{ text: `🔨 공사비 −${won(view.cost)}`, kind: 'minus' }] : [])];
      const text = view.outcome === 'up' ? `「${view.work}」 공사 대성공! 집값이 ${won(view.delta)} 올랐어요.` : view.outcome === 'down' ? `「${view.work}」 공사가 꼬였어요… 집값이 ${won(-view.delta)} 내렸어요.` : `「${view.work}」 공사를 마쳤어요. 집값은 그대로예요.`;
      const worth = view.delta ? `집값 ${view.delta > 0 ? '+' : '−'}${won(Math.abs(view.delta))}` : '집값 그대로';
      return withBoard({ ...spec, ...base, chips, text: [text], strip: { tag: `🔨 ${view.work}`, line: `${worth}${view.cost > 0 ? ` (공사비 ${won(view.cost)})` : ''}`, chips: false } }, { id: 'remodel', view, charId: g.charId }, owner);
    }
    case 'childBorn': {
      if (!a.twin) return spec;
      const rows = (spec.cast ?? []).filter((m) => m?.char).map((m) => ({ id: m.char.id, char: m.char, name: m.char.name ?? '', role: m.role ?? '', genius: !!m.genius, me: !!m.char.isMe }));
      return withBoard({ ...spec, badge: null, sign: null, line: null, names: true, face: lead ?? null }, { id: 'twins', view: { kind: 'twins', rows, cost: Number(g.delta) || 0 } }, owner);
    }
    default:
      return spec;
  }
}
function withBoard(spec, board, owner) {
  const ms = boardMs(board, { owner });
  return { ...spec, cast: [], board, bigWin: false, fx: null, fx8: null, autoMs: Math.max(ms, 0), capMs: null };
}
/** Amount chips of a friend event (banner of other players' events). */
function friendChips(view) {
  const rows = view.rows.filter((r) => r.amount);
  if (view.kind === 'praise') return view.winner ? [{ text: `👑 ${view.winner.name} +${won(view.winner.amount)}`, kind: 'plus' }] : [];
  if (view.kind === 'ladder') return view.loser ? [{ text: `${view.icon} ${view.loser.name} −${won(-view.loser.amount)}`, kind: 'minus' }] : [];
  if (view.kind === 'trip') return view.crew.length ? [{ text: `📸 ${view.crew.map((r) => r.name).join('·')} 출발!`, kind: 'plus' }] : [{ text: '이번엔 못 갔어요', kind: '' }];
  return rows.map((r) => ({ text: `${r.name} ${r.amount > 0 ? '+' : '−'}${won(Math.abs(r.amount))}`, kind: r.amount > 0 ? 'plus' : 'minus' }));
}

/** … and its one line there: who, and what it brought. */
function friendStrip(view) {
  const gains = (rows) => rows.filter((r) => r.amount).map((r) => `${r.name} ${r.amount > 0 ? '+' : '−'}${won(Math.abs(r.amount))}`).join(' · ');
  const [a, b] = view.rows;
  const line = {
    praise: () => (view.winner ? `👑 ${gains([view.winner]) || view.winner.name}` : ''),
    ladder: () => (view.loser ? `${josa(view.loser.name, '이/가')} 한턱! −${won(-view.loser.amount)}` : ''),
    santa: () => '모두 선물을 하나씩 받았어요!',
    trip: () => (view.crew.length ? `${view.crew.map((r) => r.name).join('·')} 출발!` : '이번엔 못 갔어요. 다음에 꼭 가자!'),
    visit: () => `${b ? `${josa(b.name, '이/가')} 다 나았어요!` : ''}${a?.amount ? ` (${gains([a])})` : ''}`,
    thanks: () => gains(view.rows),
  }[view.kind]?.();
  return line ? { line: line.trim(), chips: false } : null;
}

/** `awardsAnnounced` → what the studio shows: two award cards and the secret ones. */
export function awardNews(a) {
  const awards = announcedAwards(a);
  return { awards, secret: Math.max(0, Number(a?.secretCount) || 0), text: awards.length ? `올해의 특별상은 「${awards.map((x) => x.name).join('」, 「')}」!` : '올해의 특별상 소식!' };
}

// ---------- prompts ----------

/** Default look of my prompt kinds (the server's tone / scene win). */
export const FRIEND_PROMPT_LOOK = Object.freeze({
  friendPick: { tone: 'love', scene: 'park' },
  friendAll: { tone: 'holiday', scene: 'park' },
  remodel: { tone: 'treasure', scene: 'house' },
  duel: { tone: 'result', scene: 'stage' },
});
/** Tag of a decision: a house offer on 찬스 광장 says that it comes from there. */
export function friendPromptTag(p, meta = null) {
  if (p?.kind === 'house' && p.context?.from === 'pass') return `🎪 ${meta?.houses?.texts?.visit || '집 보러 가기'}`;
  if (p?.kind === 'remodel' && p.context?.ticket) return '🔨 리모델링 · 할인 카드';
  return null;
}
/** 「상승」 / 「급등」 of the housing market (±15 % and more is a jump). */
export function marketWord(mult) {
  const pct = Math.round(((Number(mult) || 1) - 1) * 100);
  return pct >= 15 ? '급등' : pct > 0 ? '상승' : pct === 0 ? '그대로' : pct > -15 ? '하락' : '폭락';
}

export { duelGameInfo };
