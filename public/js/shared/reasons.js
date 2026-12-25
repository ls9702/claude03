// Why money / a stat changed: one icon and one short Korean label per server reason (pure, node-tested in
// test/client-hud-content.test.js). Used by the HUD floats, the banner chips and any chip that names a reason.
//   moneyReason(reason, {meta})   → {icon, label, show}   show = the float says the label too (nothing else on screen names it)
//   statReason(reason)            → {icon, label} | null  (null = the stat speaks for itself)
//   moneyFloat(e, {won, meta})    → 「🎁 남은 칸 보너스 +18만원」 / 「+20만원」
//   statFloat(e, info)            → 「✍️ 기념품 ✨매력 +1」
import { dataWorld } from './world.js';

const row = (icon, label, show = false) => Object.freeze({ icon, label, show });
export const MONEY_REASONS = Object.freeze({
  // 원작 비교 추가분 — these come without a cut-in of their own
  overBonus: row('🎁', '남은 칸 보너스', true), passFirst: row('🏁', '첫 도착 상금', true), houseEvent: row('🏠', '집 사건', true),
  remodel: row('🔨', '공사비', true), treasureWish: row('🌠', '보물 소원', true), treasureComp: row('🤝', '보물 값', true),
  friendEvent: row('💬', '친구 사건', true), duel: row('⚔️', '한판 승부', true), cheer: row('📣', '응원 상금', true), heartGift: row('💗', '하트 선물', true),
  // everything else (the event itself already floats / cuts in)
  salary: row('💵', '월급'), spouseSalary: row('💑', '단짝 생활비'), allowance: row('💌', '펫 광고 수입'), bonus: row('💰', '보너스'), overtime: row('🌙', '야근 수당'), military: row('🪖', '군 월급'),
  tuition: row('🎓', '학자금', true), habit: row('📚', '습관'), exam: row('📝', '수능'), event: row('✨', '사건'), tile: row('⭐', '별 칸'),
  gift: row('🎁', '선물', true), weddingGift: row('🎉', '집들이 선물', true), wedding: row('🎉', '집들이 비용', true), dolGift: row('🎂', '입양 축하금', true), date: row('💑', '같이 놀기'), family: row('🐾', '나들이'),
  birth: row('🐣', '입양 비용'), birthBonus: row('🐾', '입양 지원금', true), school: row('🎒', '펫 학교'), childExam: row('🏆', '펫 대회 상금'), house: row('🏠', '집값'),
  pension: row('👴', '기초연금', true), sebae: row('🧧', '세뱃돈'), gostop: row('🎴', '고스톱'), lotto: row('🎱', '로또'), kuji: row('🎟️', '쿠지'), bet: row('🎲', '훈수 적중', true), betStake: row('🎲', '훈수 판돈', true), betRefund: row('🎲', '판돈 돌려받기', true),
  shop: row('🛍️', '쇼핑'), item: row('🛍️', '아이템'), donation: row('🗳️', '후원금', true), tax: row('🧾', '세금'), fine: row('📮', '벌금'),
  passWish: row('🌠', '소원'), wishGift: row('🌠', '모두의 소원', true), hometown: row('🏡', '고향'), temple: row('🛕', '사찰'), jeju: row('🏝️', '여행'), reversal: row('🎰', '인생역전'),
  island: row('🏝️', '한방역전섬'), contest: row('🏆', '대회'), auction: row('🔨', '경매'), seniorItem: row('👴', '노년 활용'), hunt: row('⚔️', '토벌'), weed: row('🌿', '풀뽑기'), weedFee: row('📝', '검정 응시료', true),
  goalPrize: row('🏁', '골인 상금', true), bonusSpin: row('🎰', '보너스 룰렛', true), thrill: row('🎢', '아슬아슬'),
});
/** Other words of the 🐹 world for the same reason. */
const CHIIKAWA = Object.freeze({ salary: '보수', overtime: '더 일하기 수당', tax: '잃어버린 돈' });

export const STAT_REASONS = Object.freeze({
  thanks: { icon: '🎁', label: '답례' }, souvenir: { icon: '✍️', label: '기념품' }, houseEvent: { icon: '🏠', label: '집 사건' }, friendEvent: { icon: '💬', label: '친구 사건' }, duel: { icon: '⚔️', label: '한판 승부' }, heartGift: { icon: '💗', label: '하트 선물' },
});

export function moneyReason(reason, { meta = null } = {}) {
  const r = MONEY_REASONS[reason];
  if (!r) return { icon: '💰', label: '', show: false };
  const label = dataWorld(meta) === 'chiikawa' ? CHIIKAWA[reason] ?? r.label : r.label;
  return label === r.label ? r : { ...r, label };
}
export const statReason = (reason) => STAT_REASONS[reason] ?? null;

const signed = (n, text) => `${n > 0 ? '+' : ''}${text}`;
/** The small text of a `moneyChanged`; `short` (phones) drops the label. */
export function moneyFloat(e, { won = (n) => `${n}만원`, meta = null, short = false } = {}) {
  const delta = Number(e?.delta) || 0;
  const r = moneyReason(e?.reason, { meta });
  return `${r.show ? `${r.icon} ${short ? '' : `${r.label} `}` : ''}${signed(delta, won(delta))}`;
}
/** The small text of a `statChanged` (`info` = STAT_INFO[e.stat]; `short` drops the reason's label). */
export function statFloat(e, info, { short = false } = {}) {
  const r = statReason(e?.reason);
  const delta = Number(e?.delta) || 0;
  return `${r ? `${r.icon} ${short ? '' : `${r.label} `}` : ''}${info?.icon ?? ''}${info?.label ?? ''} ${signed(delta, delta)}`;
}
