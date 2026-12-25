// Friends, duels, 리모델링: view models of the prompts `friendPick` / `friendAll` / `duel` / `remodel` and of the events `friendEvent` /
// `duelResult` / `remodelResult` (pure, no imports, node-tested in test/client-friends.test.js). Names, titles and rules come from the
// server / the room's world meta; nothing here decides a result.
//
//   friendOptions(p, who, characters)   → cards of the friend prompts ({option, char, self, off, reason, votes…})
//   friendEventView(e, characters)      → who stands where in the friend cut-in, amounts and stats per character
//   ladderPlan(ids, loserId, seed)      → rungs + the way of every column of 사다리 타기 (ends on the real loser)
//   duelView / duelClock / tapAnswer    → the versus panel (own answer only)     cheerView → the two cheer buttons of everyone else
//   duelResultView(e, characters, meta) → both picks, winner, prizes, cheers
//   remodelOptions / remodelOutcome     → works with their outcome bars, before → after

const list = (v) => (Array.isArray(v) ? v : []);
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const num = (v, d = 0) => (v != null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : d);
const byId = (characters, id) => list(characters).find((c) => c?.id === id) ?? null;

// ---------- friend prompts ----------

/** kind → icon (when the event has none) and the word on the window. */
export const FRIEND_KINDS = Object.freeze({
  thanks: { icon: '💝', verb: '고마워!' },
  visit: { icon: '🍎', verb: '얼른 나아!' },
  praise: { icon: '👏', verb: '칭찬왕!' },
  ladder: { icon: '🪜', verb: '당첨!' },
  trip: { icon: '📸', verb: '찰칵!' },
  santa: { icon: '🎁', verb: '선물 도착!' },
});
export const friendKind = (kind) => FRIEND_KINDS[kind] ?? { icon: '💬', verb: '' };

/** Leading emoji of a server title (「🥞 팬케이크 나눠 먹기」) → {icon, title}. */
export function splitIcon(text) {
  const s = String(text ?? '').trim();
  const m = /^((?:\p{Extended_Pictographic}|\p{Regional_Indicator}{2})(?:\uFE0F|\u200D\p{Extended_Pictographic}\uFE0F?|\p{Emoji_Modifier})*)\s*(.*)$/u.exec(s);
  return m ? { icon: m[1], title: m[2] } : { icon: '', title: s };
}

/**
 * Cards of `friendPick` / `friendAll` (칭찬): one per friend with its character; the own card is off when `context.notSelf`.
 * `extra` = the options without a character (「아무나」, 같이 간다 / 쉴래).
 */
export function friendOptions(p, who = null, characters = []) {
  const notSelf = !!p?.context?.notSelf;
  const answered = new Set(list(p?.answered));
  const cards = [];
  const extra = [];
  for (const o of list(p?.options)) {
    const char = o.targetId ? byId(characters, o.targetId) : null;
    if (!o.targetId) {
      extra.push(o);
      continue;
    }
    const self = !!who && o.targetId === who.id;
    const off = !!o.disabled || (self && notSelf);
    cards.push({ option: o, char: char ?? { id: o.targetId, name: o.name ?? o.label ?? '' }, name: o.name ?? char?.name ?? o.label ?? '', self, off, reason: self && notSelf ? '나는 고를 수 없어요' : off ? o.desc ?? '' : '', desc: self && notSelf ? '' : o.desc ?? '' });
  }
  return { kind: p?.context?.kind ?? null, cards, extra, voters: friendVoters(p, characters), answered };
}

/** Everybody a shared question is for and who has answered it (「3명 중 1명이 골랐어요」). */
export function friendVoters(p, characters = []) {
  const done = new Set(list(p?.answered));
  const rows = list(p?.forCharacterIds).map((id) => ({ char: byId(characters, id), id, done: done.has(id) })).filter((r) => r.char);
  return rows.length > 1 ? rows : [];
}

// ---------- friend events ----------

/** Cut-in view: rows in a fixed order, amounts / stats per character, votes, the crew of the photo. */
export function friendEventView(e, characters = []) {
  const kind = e?.kind ?? null;
  const votes = isObj(e?.votes) ? e.votes : null;
  const row = (id, r = null) => {
    const char = byId(characters, id);
    return char ? { id, char, name: char.name ?? '', me: !!char.isMe, role: r?.role ?? null, amount: num(r?.amount), stats: list(r?.stats).filter((s) => num(s?.delta)), votes: num(votes?.[id]) } : null;
  };
  let rows = list(e?.results).map((r) => row(r?.charId, r)).filter(Boolean);
  if (kind === 'praise') {
    // everybody who was asked: the results only name the winner
    const have = new Map(rows.map((r) => [r.id, r]));
    rows = list(characters).filter((c) => have.has(c.id) || num(votes?.[c.id]) > 0 || !c.finished).map((c) => have.get(c.id) ?? row(c.id));
  }
  if (kind === 'thanks' || kind === 'visit') {
    const order = [e.charId, e.targetId];
    rows.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  }
  const crew = rows.filter((r) => r.role === 'traveller');
  return {
    kind,
    icon: friendKind(kind).icon,
    verb: friendKind(kind).verb,
    title: e?.title ?? '',
    text: e?.text ?? '',
    rows,
    winner: rows.find((r) => r.role === 'winner') ?? null,
    loser: rows.find((r) => r.role === 'loser') ?? null,
    crew,
    home: kind === 'trip' ? rows.filter((r) => r.role !== 'traveller') : [],
    mine: rows.some((r) => r.me),
  };
}

/** mulberry32 (the same ladder on every screen). */
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const hash = (text) => [...String(text)].reduce((h, c) => Math.imul(h ^ c.codePointAt(0), 0x01000193) >>> 0, 0x811c9dc5);

/**
 * 사다리: `cols` posts, rungs between neighbours, and where every post ends. The mark (「한턱!」) hangs where the real loser comes out.
 * @returns {{cols: number, rows: number, rungs: {row: number, gap: number}[], paths: {[id]: [number, number][]}, ends: {[id]: number}, mark: number}}
 *   path points = [column, row 0..rows] in ladder units
 */
export function ladderPlan(ids, loserId, seed = 0, rows = 7) {
  const cols = ids.length;
  const next = rng(hash(`${seed}|${ids.join(',')}`));
  // between two posts: 2 rungs (3 with only two posts) on rows of their own, so that the ways wander evenly over the whole board
  const rungs = [];
  const taken = Array.from({ length: cols }, () => new Set());
  const each = cols > 2 ? 2 : 3;
  for (let g = 0; g < cols - 1; g++) {
    const free = Array.from({ length: rows - 1 }, (_, i) => i + 1).filter((r) => !taken[g].has(r));
    for (let k = 0; k < each && free.length; k++) {
      const part = free.splice(0, Math.max(1, Math.round(free.length / (each - k))));
      const row = part[Math.floor(next() * part.length)];
      rungs.push({ row, gap: g });
      taken[g + 1].add(row);
    }
  }
  rungs.sort((a, b) => a.row - b.row || a.gap - b.gap);
  const paths = {};
  const ends = {};
  ids.forEach((id, start) => {
    let c = start;
    const pts = [[c, 0]];
    for (let r = 1; r < rows; r++) {
      const x = rungs.find((q) => q.row === r && (q.gap === c || q.gap === c - 1));
      if (!x) continue;
      pts.push([c, r]);
      c = x.gap === c ? c + 1 : c - 1;
      pts.push([c, r]);
    }
    pts.push([c, rows]);
    paths[id] = pts;
    ends[id] = c;
  });
  return { cols, rows, rungs, paths, ends, mark: ends[loserId] ?? 0 };
}

// ---------- duel ----------

export const DUEL_GAMES = Object.freeze(['rps', 'sum', 'tap']);
export const RPS_HANDS = Object.freeze({ rock: { icon: '✊', name: '바위' }, scissors: { icon: '✌️', name: '가위' }, paper: { icon: '✋', name: '보' } });
const DUEL_FALLBACK = { rps: { name: '가위바위보', icon: '✊' }, sum: { name: '눈치 룰렛', icon: '🎡' }, tap: { name: '먼저 탭하기', icon: '⚡' } };
/** Room for the answer to travel before the server's deadline. */
export const DUEL_SEND_MS = 900;
/** The panel's own opening (fighters slide in); a tap signal never comes earlier. */
export const DUEL_ARM_MS = 700;

/** {id, name, icon, rule, unit} of a duel game in the room's world. */
export function duelGameInfo(id, meta = null) {
  const def = list(meta?.balance?.duel?.games).find((g) => g?.id === id) ?? {};
  const fb = DUEL_FALLBACK[id] ?? { name: '한판', icon: '⚔️' };
  return { id, name: def.name ?? fb.name, icon: def.icon ?? fb.icon, rule: def.rule ?? '', unit: def.unit ?? '' };
}

/**
 * The versus panel. `me` = my character in it (null → I watch); it always stands on the left. Of the rival only 「has answered」 is known
 * (`pending.answered`), and in the tap game not even that means a press.
 */
export function duelView(p, { characters = [], meta = null } = {}) {
  if (p?.kind !== 'duel' || !isObj(p.context)) return null;
  const ctx = p.context;
  const a = byId(characters, ctx.a);
  const b = byId(characters, ctx.b);
  if (!a || !b) return null;
  const me = a.isMe ? a : b.isMe ? b : null;
  const info = duelGameInfo(ctx.game, meta);
  const answered = new Set(list(p.answered));
  return {
    promptId: p.promptId,
    title: splitIcon(p.title || '한판 승부!').title,
    game: ctx.game,
    name: ctx.gameName ?? info.name,
    icon: info.icon,
    rule: info.rule,
    unit: info.unit,
    me,
    left: me ?? a,
    right: me ? (me === a ? b : a) : b,
    prize: num(ctx.prize),
    consolation: num(ctx.consolation),
    options: list(p.options),
    answered,
    sent: !!me && answered.has(me.id),
    deadlineAt: num(p.deadlineAt, null),
    playMs: num(ctx.playMs, 10000),
    openedAt: num(ctx.openedAt, null),
    signalAfterMs: ctx.game === 'tap' ? num(ctx.signalAfterMs, 2000) : null,
    range: { min: num(meta?.balance?.duel?.tap?.min, 80), max: num(meta?.balance?.duel?.tap?.max, 5000) },
  };
}

/**
 * Times of the panel, ms after it opened. `now` = server clock at that moment. The countdown never runs past the server's deadline; the
 * signal waits `signalAfterMs` (and never comes earlier than the server allows), but leaves time to react when the panel opened late.
 */
export function duelClock(v, now) {
  const left = v.deadlineAt != null ? v.deadlineAt - now - DUEL_SEND_MS : Infinity;
  const playMs = Math.max(0, Math.min(v.playMs, left));
  if (v.signalAfterMs == null) return { playMs, signalMs: null };
  const earliest = Math.max(0, v.openedAt != null ? v.openedAt + v.signalAfterMs - now : v.signalAfterMs);
  const want = DUEL_ARM_MS + v.signalAfterMs;
  return { playMs, signalMs: Math.round(Math.max(earliest, Math.min(want, playMs - 2500), 0)) };
}

/** Reaction time → the answer: no press / a press before the signal (null) or outside the range = a miss. */
export function tapAnswer(ms, { min = 80, max = 5000 } = {}) {
  const t = ms == null ? NaN : Math.round(Number(ms));
  return t >= min && t <= max ? { optionId: 'tap', value: t } : { optionId: 'miss' };
}

/** What a pick looks like: {icon | n | text}. */
export function duelPick(game, pick, { unit = '' } = {}) {
  if (game === 'tap') return pick?.missed || pick?.ms == null ? { icon: '🙈', text: '놓쳤어요', missed: true } : { icon: '⚡', text: `${(pick.ms / 1000).toFixed(2)}초` };
  if (game === 'rps') return RPS_HANDS[pick?.pick] ? { icon: RPS_HANDS[pick.pick].icon, text: RPS_HANDS[pick.pick].name } : { icon: '🎲', text: '아무거나' };
  const n = /^n:(\d+)$/.exec(String(pick?.pick ?? ''))?.[1];
  return n ? { n: Number(n), icon: '', text: `${n}${unit}` } : { icon: '🎲', text: '아무거나' };
}

/** Own answer of the prompt as a pick (option id + my reaction time): what I sent, nothing about the rival. */
export function ownPick(v, optionId, ms = null) {
  if (!optionId) return null;
  if (v.game === 'tap') return duelPick('tap', { ms: optionId === 'tap' ? ms : null, missed: optionId !== 'tap' });
  return duelPick(v.game, { pick: optionId }, { unit: v.unit });
}

/** `duelResult` → both sides (mine first, else the order of the room), picks, prizes, cheers. */
export function duelResultView(e, characters = [], meta = null) {
  const info = duelGameInfo(e?.game, meta);
  const ids = [e?.charId, e?.targetId];
  const order = (id) => (byId(characters, id)?.isMe ? -1 : list(characters).findIndex((c) => c.id === id));
  const sides = ids
    .map((id, i) => {
      const char = byId(characters, id);
      if (!char) return null;
      return { id, char, name: char.name ?? '', me: !!char.isMe, win: !e.draw && e.winnerId === id, amount: num(i ? e.consolation : e.prize), luck: !e.draw && e.winnerId !== id, pick: duelPick(e.game, e.picks?.[id], info) };
    })
    .filter(Boolean)
    .sort((a, b) => order(a.id) - order(b.id));
  const gap = e?.gap == null ? null : num(e.gap);
  return {
    game: e?.game ?? null,
    name: e?.gameName ?? info.name,
    icon: info.icon,
    draw: !!e?.draw,
    winner: sides.find((s) => s.win) ?? null,
    sides,
    note: e?.game === 'sum' && gap != null && !e.draw ? (gap >= 3 ? `차이가 ${gap}${info.unit}! 욕심쟁이 — 작은 수가 이겨요` : '큰 수가 이겨요') : '',
    cheers: list(e?.cheers).map((c) => ({ id: c.charId, char: byId(characters, c.charId), name: byId(characters, c.charId)?.name ?? '', target: byId(characters, c.targetId)?.name ?? '', right: !!c.right, amount: num(c.amount) })).filter((c) => c.char),
    mine: sides.some((s) => s.me) || list(e?.cheers).some((c) => byId(characters, c.charId)?.isMe),
  };
}

/**
 * Who of my characters may still cheer: outside the duel, not finished, not a CPU, not done yet. `cheered` = the ones that have cheered
 * already (with their side — the server only tells me my own).
 */
export function cheerView(p, characters = []) {
  if (p?.kind !== 'duel') return null;
  const inside = new Set(list(p.forCharacterIds));
  const done = new Set(list(p.cheered));
  const own = isObj(p.cheers) ? p.cheers : {};
  const mine = list(characters).filter((c) => c.isMe && !c.finished && !inside.has(c.id));
  return {
    cheerers: mine.filter((c) => !done.has(c.id) && !own[c.id]),
    cheered: mine.filter((c) => done.has(c.id) || own[c.id]).map((c) => ({ char: c, targetId: own[c.id] ?? null })),
    sides: [byId(characters, p.context?.a), byId(characters, p.context?.b)].filter(Boolean),
  };
}

// ---------- remodel ----------

const outcomeKind = (amount) => (amount > 0 ? 'up' : amount < 0 ? 'down' : 'same');
/** Works of the `remodel` prompt with their outcome bar (percent + amount, the good end first). */
export function remodelOptions(p) {
  const works = [];
  let leave = null;
  for (const o of list(p?.options)) {
    if (!o.workId && !String(o.id).startsWith('remodel:')) {
      leave ??= o;
      continue;
    }
    const price = num(o.price);
    const base = num(o.basePrice, price);
    const segs = list(o.outcomes).map((x) => ({ pct: Math.round(num(x.chance) * 100), amount: num(x.amount), kind: outcomeKind(num(x.amount)) })).filter((x) => x.pct > 0).sort((a, b) => b.amount - a.amount);
    works.push({ option: o, name: o.name ?? splitIcon(o.label).title, icon: o.icon ?? splitIcon(o.label).icon, price, basePrice: base > price ? base : null, segs, off: !!o.disabled, reason: o.disabled ? o.reason ?? o.desc ?? '' : '' });
  }
  return { works, leave, houseId: p?.context?.houseId ?? null, ticket: !!p?.context?.ticket, value: num(p?.context?.base), left: num(p?.context?.left) };
}

/** `remodelResult` → what the curtain shows. */
export function remodelOutcome(e) {
  const delta = num(e?.delta, num(e?.after) - num(e?.before));
  const outcome = ['up', 'same', 'down'].includes(e?.outcome) ? e.outcome : outcomeKind(delta);
  return { houseId: e?.houseId ?? null, work: e?.name ?? '', cost: num(e?.cost), ticket: !!e?.ticket, before: num(e?.before), after: num(e?.after), delta, outcome, word: outcome === 'up' ? '짜잔!' : outcome === 'down' ? '이게 아닌데…' : '음, 그대로?' };
}
