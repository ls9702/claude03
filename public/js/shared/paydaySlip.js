// 월급날: everything one payday brings (월급, 생활비, 펫 광고 수입, 남은 칸 보너스, the 집 사건) as ONE slip in the strip at the top of the
// board instead of five floating texts (pure, node-tested in test/client-hud-content.test.js).
//   paydaySlips(events, {meta, characters}) → [{at, covered: Set<event>, charId, title, rows: [{icon, label, amount}], total, house}]
//     at = the event the strip opens with; covered = events the strip already tells (no float of their own)
import { STAT_INFO } from './growth.js';
import { moneyReason } from './reasons.js';

const list = (v) => (Array.isArray(v) ? v : []);
const START = new Set(['salary', 'paydayOver', 'houseEvent', 'allowance']);
/** A payday is over when the turn goes on somewhere else. */
const END = new Set(['turnStarted', 'landed', 'moved', 'spun', 'prompt', 'eraTransition', 'gameOver', 'submapEntered']);
const PAY = new Set(['salary', 'spouseSalary', 'allowance', 'military', 'overBonus', 'seniorItem']);

export function paydaySlips(events, { meta = null } = {}) {
  const out = [];
  let slip = null;
  for (const e of list(events)) {
    if (END.has(e?.type)) slip = null;
    if (!e?.charId) continue;
    if (!slip) {
      if (!START.has(e.type)) continue;
      slip = { at: e, covered: new Set(), charId: e.charId, title: e.pocket ? '용돈날' : '월급날', rows: [], total: 0, house: null };
      out.push(slip);
    }
    if (e.charId !== slip.charId) continue; // a neighbour's present floats on the neighbour
    if (e.type === 'moneyChanged' && PAY.has(e.reason) && e.delta) {
      const last = slip.rows.at(-1);
      const r = moneyReason(e.reason, { meta });
      slip.total += e.delta;
      if (last?.reason === e.reason) last.amount += e.delta; // several pets: one row
      else if (e.reason === 'overBonus' && slip.left != null) slip.rows.push({ reason: e.reason, icon: r.icon, label: `남은 ${slip.left}칸 →`, amount: e.delta });
      else slip.rows.push({ reason: e.reason, icon: r.icon, label: e.pocket ? '용돈' : r.label, amount: e.delta });
      slip.covered.add(e);
    } else if (e.type === 'paydayOver') {
      slip.left = Number(e.left) || 0;
      slip.covered.add(e);
    } else if (e.type === 'houseEvent') {
      slip.house = { text: String(e.text ?? ''), good: e.good !== false, amount: Number(e.amount) || 0, stats: list(e.stats).filter((s) => s?.delta && STAT_INFO[s.stat]).map((s) => ({ ...s, icon: STAT_INFO[s.stat].icon, label: STAT_INFO[s.stat].label })) };
      slip.total += slip.house.amount;
      slip.covered.add(e);
    } else if (['salary', 'allowance'].includes(e.type) || (['moneyChanged', 'statChanged'].includes(e.type) && e.reason === 'houseEvent')) slip.covered.add(e);
  }
  return out.filter((s) => s.rows.length || s.house);
}
