// Flow of a game (content additions, points 5 and 12): the 남은 칸 보너스 of a payday that swallowed roulette steps, the
// pace presets (빠른 인생: shorter eras, bigger money and growth) and the shared bank-money multiplier. Pure helpers
// over a tx; the payday bonus registers itself as a LAND hook.
import { addLog, changeMoney, emit, round5, won } from './effects.js';
import { LAND_HOOKS, addHook } from './hooks.js';
import { effectsFor } from './news.js';

/** The room's pace: 'normal' | 'quick' (a room without one — an old save — is normal). */
export const paceOf = (room) => (room?.config?.pace === 'quick' ? 'quick' : 'normal');

/** The pace's rule changes (`balance.pace.<pace>`), or null in normal rooms. */
export const paceCfg = (room, data) => {
  const pace = paceOf(room);
  return pace === 'normal' ? null : data?.balance?.pace?.[pace] ?? null;
};

/** A pace knob: the pace's own value, else `base` (normal rooms, a missing key). */
export const paceValue = (room, data, key, base) => paceCfg(room, data)?.[key] ?? base;

/**
 * Bank money for a character after the income multipliers (CPU handicap × 빠른 인생 gain), rounded to 5만원 steps;
 * amounts below 5 stay whole numbers (≥ 1).
 */
export function bankGain(tx, c, amount) {
  if (!(amount > 0)) return 0;
  const v = amount * incomeMult(tx, c);
  return v < 5 ? Math.max(1, Math.round(v)) : round5(v);
}

/** `news.effectsFor` income × pace multiplier of gains. */
export function incomeMult(tx, c) {
  const eff = effectsFor(tx, c);
  return (eff.incomeMult ?? 1) * (eff.paceGain ?? 1);
}

/** 만원 per lost roulette step in an era (`balance.paydayOver.per`; 0 = off). */
export const overBonusPer = (data, eraId) => Math.max(0, data?.balance?.paydayOver?.per?.[eraId] ?? 0);

/**
 * 월급날 남은 칸 보너스: a payday that stopped the move early pays `left × per[era]` (× the income multipliers, ≥ 1만원)
 * → `paydayOver {charId, left, per, amount}` + moneyChanged `overBonus`. @returns the amount
 */
export function payOverBonus(tx, c, left) {
  const per = overBonusPer(tx.data, c.era);
  if (!(left > 0) || !per) return 0;
  const amount = Math.max(1, Math.round(left * per * incomeMult(tx, c)));
  const label = (tx.data.balance.paydayOver.label ?? '🎁 {name}: 남은 {left}칸 보너스').replace('{name}', () => c.name).replace('{left}', String(left)); // a function: 「$&」 in a name stays as it is
  emit(tx, 'paydayOver', { charId: c.id, left, per, amount, tone: 'good', emotion: 'joy' });
  changeMoney(tx, c, amount, 'overBonus', { emotion: 'joy', tone: 'good' });
  addLog(tx, `${label} +${won(amount)}`, { tone: 'good', charId: c.id, emotion: 'joy' });
  return amount;
}

addHook(LAND_HOOKS, 'payday-over', 10, (tx, c, { tile, left }) => {
  if (tile?.type === 'salary') payOverBonus(tx, c, left);
});
