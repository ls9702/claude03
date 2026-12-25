// Money chips of a cut-in (pure, node-tested): one chip per character and reason, whatever number of transfers it took.

/**
 * 공약 카드, 집사장, gifts …: the engine sends one move per payer. Moves of one character for the same reason (same sign) become one; the
 * main character's own result comes first.
 * @param {Array<{charId: string, delta: number, reason?: string}>} moves
 * @param {string|null} [mainId]
 */
export function mergeMoney(moves = [], mainId = null) {
  const out = new Map();
  for (const m of moves) {
    const key = `${m.charId}|${m.reason ?? ''}|${Math.sign(m.delta)}`;
    const had = out.get(key);
    out.set(key, had ? { ...had, ...m, delta: had.delta + m.delta } : m);
  }
  const list = [...out.values()];
  return list.length === moves.length ? list : [...list.filter((m) => m.charId === mainId), ...list.filter((m) => m.charId !== mainId)];
}

/** What the old house brings in when moving: 보상판매 in the real world, 판 값 in the 🐹 world (houses.json `texts`). */
export const tradeInWord = (meta) => meta?.houses?.texts?.tradeIn || '보상판매';

/** Emoji pictures that are nearly black: on the dark sign and speech bar they get a light rim (`.dk`), else nobody sees them. */
const DARK_EMOJI = /(?:[🗣🕳🕶✔✖♟]\uFE0F?|[🐾🎵🎶🎓🎥🎱➖])/gu;
/** `html` = already escaped text. */
export const litEmoji = (html) => String(html).replace(DARK_EMOJI, '<i class="dk">$&</i>');

/** The card a 카드 칸 landing or a shop visit brought to the main character (its follow-up `cardGained`), else null. */
export function newCardOf(g) {
  const a = g?.anchor;
  const spot = (a?.type === 'landed' && ['card', 'shop', 'pass'].includes(a.tileType)) || (a?.type === 'promptResolved' && ['shop', 'passTile'].includes(a.kind));
  return spot ? (g.cards ?? []).find((cd) => cd.type === 'cardGained' && cd.charId === g.charId) ?? null : null;
}
