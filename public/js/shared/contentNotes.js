// The small texts of the new rules outside a cut-in (pure, node-tested in test/client-hud-content.test.js): beside the character in the
// HUD (`contentFeedback().floats`), as a toast when no cut-in tells it, and the glyphs over the pieces on the 3D board (`contentPops`).
import { josa, won as wonFmt } from '../format.js';
import { duelResultView, friendEventView, friendKind, remodelOutcome } from './friendPlay.js';
import { expeditionStepView, thrillView, treasureWishView } from './wishPlay.js';

const list = (v) => (Array.isArray(v) ? v : []);
const nameOf = (characters, id) => list(characters).find((c) => c?.id === id)?.name ?? '';
const isMine = (characters, ...ids) => ids.some((id) => list(characters).find((c) => c?.id === id)?.isMe);
const signed = (n, won) => `${n > 0 ? '+' : ''}${won(n)}`;

/** 아슬아슬 · 보물 소원 · 보물섬 in a few words. */
function wishLine(e, { meta, won }) {
  if (e.type === 'thrillResult') {
    const v = thrillView(e);
    if (v.outcome === 'saved') return { text: '🧿 부적이 막아 줬다!', kind: 'plus' };
    return v.outcome === 'ok' ? { text: '😆 아슬아슬 성공!', kind: 'plus' } : { text: '😱 아슬아슬 실패…', kind: 'minus' };
  }
  if (e.type === 'treasureWish') {
    const v = treasureWishView(e, { meta });
    return v.result === 'ok' ? { text: `🌠 ${v.treasure.icon} ${v.treasure.name} 데려오기!`, kind: 'plus' } : v.result === 'blocked' ? { text: '🛡️ 보물 소원이 막혔어요', kind: 'info' } : { text: '🍂 소원은 다음 기회에…', kind: 'info' };
  }
  const v = expeditionStepView(e, { meta });
  if (v.result === 'found') return v.found ? { text: `${v.found.icon} ${v.found.name} 발견!`, kind: 'plus' } : null;
  if (v.result === 'lost') return { text: '🌊 가방을 놓쳤다…', kind: 'minus' };
  return v.result === 'saved' ? { text: '🗺️ 지도가 지켜 줬다!', kind: 'plus' } : { text: `🏠 보물 ${v.bag.length}개 챙겨 귀환!`, kind: 'plus' };
}

/**
 * @returns {{floats: {charId: string, text: string, kind: 'plus'|'minus'|'info'}[], toast?: string, mine: boolean, always?: boolean}|null}
 *   `mine` = one of my characters takes part; `always` = the toast is shown with cut-ins on as well
 */
export function contentFeedback(e, { characters = [], meta = null, won = wonFmt } = {}) {
  const name = nameOf(characters, e?.charId);
  const one = (text, kind, toast, extra = {}) => ({ floats: text ? [{ charId: e.charId, text, kind }] : [], toast, mine: isMine(characters, e.charId, e.targetId), ...extra });
  switch (e?.type) {
    case 'thrillResult':
    case 'treasureWish':
    case 'expeditionStep': {
      if (e.quiet) return null;
      const v = wishLine(e, { meta, won });
      return v ? one(v.text, v.kind, `${name}: ${v.text}`) : null;
    }
    case 'passFirst':
      return one('🥇 1등 도착!', 'plus', `🥇 ${name}, 찬스 광장 1등 도착! ${signed(Number(e.amount) || 0, won)}`); // the amount floats with its moneyChanged
    case 'paydayOver':
      return one(`🎁 남은 ${Number(e.left) || 0}칸`, 'plus', `🎁 ${name}: 남은 ${Number(e.left) || 0}칸 → ${signed(Number(e.amount) || 0, won)}`);
    case 'houseEvent':
      return one(e.good === false ? '🏠 집에 사고!' : '🏠 집에 좋은 일!', e.good === false ? 'minus' : 'plus', `🏠 ${name}: ${e.text ?? ''}`);
    case 'movingVoucher':
      return e.action === 'used'
        ? one('🚚 이사 지원권 사용', 'plus', `🚚 ${name}: 이사 지원권으로 ${won(Number(e.amount) || 0)} 할인!`)
        : one('🚚 이사 지원권!', 'plus', `🚚 ${name}: 이사 지원권을 받았어요. 다음 집을 싸게 살 수 있어요!`);
    case 'remodelResult': {
      const r = remodelOutcome(e);
      const text = r.delta ? `🔨 집값 ${signed(r.delta, won)}` : '🔨 집값 그대로';
      return one(text, r.delta < 0 ? 'minus' : 'plus', `🔨 ${name}: ${r.work || '리모델링'} 끝! 집값 ${r.delta ? signed(r.delta, won) : '그대로'}`);
    }
    case 'awardsAnnounced':
      return { floats: [], toast: list(e.awards).length ? `🎖️ 올해의 특별상: ${list(e.awards).map((a) => a.name).join(', ')}` : '', mine: true };
    case 'friendEvent': {
      const v = friendEventView(e, characters);
      return { floats: [], toast: `${v.icon} ${v.title}: ${v.text}`, mine: v.mine }; // every amount / stat floats by itself
    }
    case 'duelStarted':
      return { floats: [e.charId, e.targetId].filter(Boolean).map((id) => ({ charId: id, text: '⚔️ 한판 승부!', kind: 'info' })), toast: `⚔️ ${josa(name, '이/가')} ${nameOf(characters, e.targetId)}에게 한판 승부를 신청했어요!`, mine: isMine(characters, e.charId, e.targetId) };
    case 'duelResult': {
      const v = duelResultView(e, characters, meta);
      const floats = v.draw ? v.sides.map((s) => ({ charId: s.id, text: '🤝 비겼다!', kind: 'info' })) : v.sides.map((s) => ({ charId: s.id, text: s.win ? '🏆 한판 승리!' : '😅 아깝다!', kind: s.win ? 'plus' : 'info' }));
      return { floats, toast: v.draw ? `🤝 ${v.name}: 비겼어요!` : v.winner ? `🏆 ${v.name}: ${v.winner.name} 승리!` : '', mine: v.mine };
    }
    default:
      return null;
  }
}

/** Board steps of the new rules (3D: `scene/animator.js` plays them, board3d pops the glyphs over the pieces). */
export const CONTENT_STEPS = Object.freeze(['paydayOver', 'passFirst', 'houseEvent', 'movingVoucher', 'thrillResult', 'remodelResult', 'treasureWish', 'expeditionStep', 'friendEvent', 'duelStarted', 'duelResult', 'awardsAnnounced']);
/** [{charId, glyph, good}] over the pieces; amounts come with their own moneyChanged. */
export function contentPops(e) {
  const at = (glyph, good = true, id = e.charId) => (id ? [{ charId: id, glyph, good }] : []);
  switch (e?.type) {
    case 'paydayOver':
      return at('🎁');
    case 'passFirst':
      return at('🥇');
    case 'houseEvent':
      return at(e.good === false ? '🏚️' : '🏠', e.good !== false);
    case 'movingVoucher':
      return at('🚚');
    case 'thrillResult':
      return at(e.saved ? '🧿' : e.success ? '😆' : '😱', !!(e.saved || e.success));
    case 'remodelResult':
      return at('🔨', e.outcome !== 'down');
    case 'treasureWish':
      return at(e.result === 'ok' ? '🌠' : e.result === 'blocked' ? '🛡️' : '🍂', e.result === 'ok');
    case 'expeditionStep':
      return e.quiet ? [] : at(e.result === 'lost' ? '🌊' : e.result === 'saved' ? '🗺️' : e.result === 'home' ? '🏠' : '💎', e.result !== 'lost');
    case 'friendEvent':
      return list(e.results).filter((r) => r?.charId && (Number(r.amount) || list(r.stats).length)).map((r) => ({ charId: r.charId, glyph: friendKind(e.kind).icon, good: Number(r.amount) >= 0 }));
    case 'duelStarted':
      return [...at('⚔️', false), ...at('⚔️', false, e.targetId)];
    case 'duelResult':
      return e.draw ? [...at('🤝'), ...at('🤝', true, e.targetId)] : at('🏆', true, e.winnerId);
    default:
      return [];
  }
}
