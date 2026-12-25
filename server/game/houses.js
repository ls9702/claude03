// Stage 8 — real estate (houses.json): the `house` tile prompt (2–3 listings, 청약, 럭키 제주 별장), 1인 1채 with a
// trade-in (보상판매 value × tradeIn), 매물당 1명 (capacity), and the 노년 시세 event. Pure helpers over a tx.
//
// character.house = {id, price, value, boughtTurn, remodels} | null · character.houseSwaps (buys while owning a house)
// room.houseOwners = {houseId: [charId]} (derived, kept in sync) · room.housingMarket = {eraId, mult} | null
//
// Content additions: 매물 always show one the character can pay (when one exists), 찬스 광장 「집 보러 가기」 (`openHouse`),
// 월급날 집 사건 (LAND hook, `houseEvent`), 리모델링 (prompt `remodel`, card remodel_ticket), 중년 집값 발표 (ERA hook,
// room.midMarket), 반려동물 자리 (`petSlots`) and the 이사 지원권 (character.movingVoucher {discount, max} | null) that a
// character without a free place gets instead of a pet (family.js). Every text / number is houses.json (🐹 = the overlay).
import { addLog, addStats, changeMoney, charById, emit, josa, particle, round5, statText, won } from './effects.js';
import { effectsFor, newsEffects } from './news.js';
import { openPrompt, registerPrompts } from './prompts.js';
import { ensureFamily } from './family.js';
import { applyLoss, returnCard } from './cards.js';
import { giveTreasure, treasureDefs } from './treasures.js';
import { fillLine } from './presentation.js';
import { bankGain } from './flow.js';
import { ENSURE_HOOKS, ERA_HOOKS, LAND_HOOKS, addHook } from './hooks.js';

export const HOUSE_IDS = ['oneroom', 'villa', 'apartment', 'hanok', 'penthouse', 'jeju_villa'];

const cfgOf = (data) => data.houses ?? {};
export const houseDefs = (data) => cfgOf(data).houses ?? [];
export const houseDef = (data, id) => houseDefs(data).find((h) => h.id === id) ?? null;
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const DEFAULT_TEXTS = { title: '🏠 부동산 매물', subscription: '청약 당첨', kids: '모델하우스 구경만 했다', visit: '집 보러 가기', market: '부동산 시세', ask: '{name}이 부동산에 들렀다! 내 집 마련할까요?', askSwap: '{name}은 지금 {house}에 살아요. 갈아탈까요?', lucky: '골드 매물', tradeIn: '보상판매', tradeInNow: '보상판매', empty: '나온 매물이 없다…', rent: '아직은 월세살이로' };
/** House texts of the room's world (houses.json `texts`; the 🐹 overlay re-words them). */
export const houseTexts = (data) => ({ ...DEFAULT_TEXTS, ...(cfgOf(data).texts ?? {}) });
export const houseName = (data, id) => houseDef(data, id)?.name ?? '집';

/** {houseId: [charId]} from the characters' houses. */
export function houseOwners(room) {
  const out = {};
  for (const c of room.characters ?? []) {
    if (!c.house?.id) continue;
    (out[c.house.id] ??= []).push(c.id);
  }
  return out;
}

export function syncHouseOwners(room) {
  room.houseOwners = houseOwners(room);
  return room.houseOwners;
}

/** Can `c` buy `def` (capacity: others holding it; its own current house does not count)? */
export function houseAvailable(room, def, c = null) {
  if (def.capacity == null) return true;
  const holders = (houseOwners(room)[def.id] ?? []).filter((id) => id !== c?.id);
  return holders.length < def.capacity;
}

/**
 * Price multiplier now for a character: the drawn 노년 시세 once it exists (it already includes that era's news),
 * else the news `housePriceMult` of the character's era.
 */
export function priceMult(tx, c) {
  const m = tx.room.housingMarket;
  if (m && m.eraId === c.era) return m.mult;
  return effectsFor(tx, c).housePriceMult ?? 1;
}

/** Trade-in credit of the character's current house (보상판매). */
export const tradeInValue = (data, c) => (c?.house ? round5(c.house.value * (cfgOf(data).tradeIn ?? 0.7)) : 0);

/** Value of a character's house for the ranking. */
export const houseValue = (c) => c?.house?.value ?? 0;

/** 반려동물 자리: how many pets fit into the character's home (`petSlots` per house, `petSlotsNone` without one). */
export function petSlots(data, c) {
  const cfg = cfgOf(data);
  if (!c?.house) return cfg.petSlotsNone ?? 2;
  return houseDef(data, c.house.id)?.petSlots ?? 4;
}

/** Free pet places now (never negative: pets that are already home stay after a move to a smaller house). */
export const freePetSlots = (data, c) => Math.max(0, petSlots(data, c) - (c?.children?.length ?? 0));

/** 이사 지원권: 만원 taken off `price` (discount share, capped); 0 without a voucher. */
export function voucherOff(c, price) {
  const v = c?.movingVoucher;
  if (!v || !(price > 0)) return 0;
  return Math.min(Math.max(0, price - 5), round5(Math.min(price * (v.discount ?? 0.2), v.max ?? 200)));
}

/** No free pet place: an 이사 지원권 instead of a pet (one at a time). @returns the voucher or null */
export function giveMovingVoucher(tx, c) {
  if (c.movingVoucher) return null;
  const v = cfgOf(tx.data).voucher ?? {};
  c.movingVoucher = { discount: v.discount ?? 0.2, max: v.max ?? 200 };
  emit(tx, 'movingVoucher', { charId: c.id, action: 'gained', tone: 'good', emotion: 'joy' });
  addLog(tx, `🐾 ${c.name}: 자리가 없어서 이사 지원권을 받았다! 이사하면 한 마리 더 키울 수 있어요`, { tone: 'good', charId: c.id, emotion: 'joy' });
  return c.movingVoucher;
}

/**
 * Listings for the house tile: up to `listings` distinct available houses of the era (not the one owned), seeded;
 * a lucky roll (money route `luckyChance.money`, elsewhere `.other`, + luck × perLuck) adds the 제주 별장. When the
 * character could pay for some house but for none of the picks, the dearest pick gives way to the dearest one it can pay
 * (cash cost = price − 이사 지원권 − trade-in). `price` = what is charged (청약 and voucher included), `voucher` = 만원 off.
 */
export function houseListings(tx, c, { route = null } = {}) {
  const cfg = cfgOf(tx.data);
  const room = tx.room;
  const pool = houseDefs(tx.data).filter((d) => !d.lucky && (!d.eras || d.eras.includes(c.era)) && d.id !== c.house?.id && houseAvailable(room, d, c));
  const n = Math.min(cfg.listings ?? 3, pool.length);
  const picks = [];
  const left = [...pool];
  while (picks.length < n) {
    const d = tx.rng.pick(left);
    left.splice(left.indexOf(d), 1);
    picks.push(d);
  }
  const lc = cfg.luckyChance ?? {};
  const luckyP = (route === 'money' ? lc.money ?? 0 : lc.other ?? 0) + (lc.perLuck ?? 0) * (c.stats?.luck ?? 0);
  const lucky = houseDefs(tx.data).find((d) => d.lucky && d.id !== c.house?.id && houseAvailable(room, d, c));
  if (lucky && tx.rng.next() < luckyP) {
    if (picks.length >= (cfg.listings ?? 3)) left.push(picks.pop()); // still a candidate for the payable swap below
    picks.push(lucky);
  }
  const sub = cfg.subscription ?? {};
  const won_ = picks.some((d) => d.id === sub.houseId) && tx.rng.next() < (sub.chance ?? 0);
  const mult = priceMult(tx, c);
  const listing = (d) => {
    const basePrice = round5(d.price * mult);
    const value = round5(d.value * mult);
    const subscription = won_ && d.id === sub.houseId;
    const full = subscription ? round5(basePrice * (1 - (sub.discount ?? 0))) : basePrice;
    const voucher = voucherOff(c, full);
    return { houseId: d.id, price: full - voucher, basePrice, value, subscription, lucky: !!d.lucky, voucher };
  };
  const budget = Math.max(0, c.money ?? 0) + tradeInValue(tx.data, c);
  const affordable = (d) => listing(d).price <= budget;
  if (picks.length && !picks.some(affordable)) {
    const dearest = (list) => list.reduce((best, d) => (!best || d.price > best.price ? d : best), null);
    const swapIn = dearest(left.filter(affordable));
    const out = dearest(picks.filter((d) => !d.lucky));
    if (swapIn && out) picks.splice(picks.indexOf(out), 1, swapIn);
  }
  return picks.map(listing).sort((a, b) => a.price - b.price);
}

const houseEras = (data) => [...new Set(houseDefs(data).flatMap((d) => d.eras ?? []))];

/**
 * Open the house prompt: from a house tile, 찬스 광장 「집 보러 가기」 (`from: 'pass'`, only in `passEras`) or a card.
 * @returns true when a prompt opened (false: wrong era / nothing for sale)
 */
export function openHouse(tx, c, { from = 'tile', route = null } = {}) {
  ensureFamily(c);
  const eras = from === 'pass' ? cfgOf(tx.data).passEras ?? ['young', 'middle_age'] : houseEras(tx.data);
  if (eras.length && !eras.includes(c.era)) return false;
  const listings = houseListings(tx, c, { route });
  if (!listings.length) return false;
  openPrompt(tx, 'house', c, { listings, from });
  return true;
}

/** House tile → house prompt (job eras only; kids only look around). @returns true when a prompt opened */
export function resolveHouseTile(tx, c, tile) {
  ensureFamily(c);
  const eras = houseEras(tx.data);
  const texts = houseTexts(tx.data);
  if (eras.length && !eras.includes(c.era)) {
    addLog(tx, `🏠 ${c.name}: ${texts.kids}`, { tone: 'money', charId: c.id });
    return false;
  }
  if (openHouse(tx, c, { from: 'tile', route: tile?.route ?? null })) return true;
  addLog(tx, `🏠 ${c.name}: ${texts.empty}`, { tone: 'info', charId: c.id });
  return false;
}

function listingOption(tx, c, l) {
  const def = houseDef(tx.data, l.houseId);
  const texts = houseTexts(tx.data);
  const tradeIn = tradeInValue(tx.data, c);
  const cost = Math.max(0, l.price - tradeIn);
  const refund = Math.max(0, tradeIn - l.price); // moving to a cheaper house: the rest of the trade-in is paid out
  const voucher = l.voucher ?? 0;
  const extras = [];
  if (l.subscription) extras.push(`🎉 ${texts.subscription}! ${won(l.basePrice)} → ${won(l.price + voucher)}`);
  if (voucher) extras.push(`🐾 이사 지원권 −${won(voucher)}`);
  if (l.lucky) extras.push(`✨ ${texts.lucky}`);
  if (tradeIn) extras.push(`지금 집 ${texts.tradeIn} ${won(tradeIn)}`);
  if (refund) extras.push(`차액 +${won(refund)} 받아요`);
  extras.push(`자산가치 ${won(l.value)}`);
  const opt = {
    id: `buy:${l.houseId}`,
    houseId: l.houseId,
    label: `${def.icon} ${def.name} ${won(l.price)}`,
    icon: def.icon,
    price: l.price,
    basePrice: l.basePrice,
    value: l.value,
    tradeIn,
    cost,
    refund,
    voucher,
    subscription: l.subscription,
    lucky: l.lucky,
    capacity: def.capacity ?? null,
    petSlots: def.petSlots ?? null,
    desc: extras.join(' · '),
  };
  if (cost > (c.money ?? 0)) Object.assign(opt, { disabled: true, desc: `${opt.desc} · 현금 ${won(cost)} 필요` });
  return opt;
}

/** The 🔨 리모델링 row of the house prompt (only for a home owner). */
function remodelRow(tx, c) {
  const left = remodelsLeft(tx.data, c);
  const works = remodelWorks(tx.data, c);
  const price = works.length ? Math.min(...works.map((w) => w.price)) : 0;
  const reason = left <= 0 ? '이 집은 더 고칠 곳이 없어요' : price > (c.money ?? 0) ? '공사비가 부족해요' : null;
  return {
    id: 'remodel',
    label: '🔨 리모델링',
    icon: '🔨',
    price,
    houseId: c.house.id,
    left,
    desc: reason ?? `${houseName(tx.data, c.house.id)} 고치기 · 공사비 ${won(price)}부터 · 남은 공사 ${left}번`,
    ...(reason ? { disabled: true } : {}),
  };
}

/**
 * Buy a house (trade-in of the current one). Emits `houseBought` (+ `houseSold`) and ONE net moneyChanged: what is paid,
 * or what is left of the trade-in (`refund`) when the new house costs less than the old one brings in.
 */
export function buyHouse(tx, c, l) {
  const def = houseDef(tx.data, l.houseId);
  const room = tx.room;
  const old = c.house;
  const tradeIn = tradeInValue(tx.data, c);
  const net = tradeIn - l.price;
  c.house = { id: def.id, price: l.price, value: l.value, boughtTurn: room.turn?.turnNo ?? 0, remodels: 0 };
  const voucher = c.movingVoucher && l.voucher > 0 ? l.voucher : 0;
  if (voucher) c.movingVoucher = null;
  if (old) c.houseSwaps = (c.houseSwaps ?? 0) + 1;
  syncHouseOwners(room);
  emit(tx, 'houseBought', {
    charId: c.id,
    houseId: def.id,
    price: l.price,
    basePrice: l.basePrice,
    value: l.value,
    tradeIn,
    refund: Math.max(0, net),
    subscription: !!l.subscription,
    lucky: !!l.lucky,
    swap: !!old,
    fromHouseId: old?.id ?? null,
    ...(voucher ? { voucher } : {}),
    tone: 'treasure',
    emotion: 'joy',
  });
  const texts = houseTexts(tx.data);
  if (old) {
    const odef = houseDef(tx.data, old.id);
    emit(tx, 'houseSold', { charId: c.id, houseId: old.id, value: old.value, amount: tradeIn, tone: 'treasure', emotion: 'neutral' });
    addLog(tx, `🔁 ${c.name}: ${odef?.name ?? old.id} ${texts.tradeIn} ${won(tradeIn)}${net > 0 ? ` · 새 집을 사고 +${won(net)}` : ''}`, { tone: 'money', charId: c.id });
  }
  if (voucher) emit(tx, 'movingVoucher', { charId: c.id, action: 'used', amount: voucher, tone: 'good', emotion: 'joy' });
  const extra = `${l.subscription ? ` (${texts.subscription}!)` : l.lucky ? ` (${texts.lucky}!)` : ''}${voucher ? ` (🐾 이사 지원권 −${won(voucher)})` : ''}`;
  addLog(tx, `${def.icon} ${josa(c.name, '이/가')} ${josa(def.name, '을/를')} ${won(l.price)}에 샀다!${extra}`, { tone: 'money', charId: c.id, emotion: 'joy' });
  if (net) changeMoney(tx, c, net, 'house', { houseId: def.id, tradeIn, tone: 'treasure', emotion: 'joy' });
  return c.house;
}

// ---------- 노년 시세 ----------

/**
 * First character entering the market era (senior): draw the market multiplier (min..max × that era's news
 * housePriceMult, clamped) → every owned house's value × mult. Emits `houseValueChanged {mult, eraId, changes}`.
 */
export function drawHousingMarket(tx, eraId) {
  const room = tx.room;
  const m = cfgOf(tx.data).market ?? {};
  if (room.housingMarket || eraId !== (m.era ?? 'senior')) return null;
  const lo = m.min ?? 0.8;
  const hi = m.max ?? 1.5;
  const raw = tx.rng.int(Math.round(lo * 100), Math.round(hi * 100)) / 100;
  const news = newsEffects(room, eraId, tx.data).housePriceMult ?? 1;
  const mult = Math.round(clamp(raw * news, lo, hi) * 100) / 100;
  room.housingMarket = { eraId, mult };
  announceMult(tx, eraId, mult, 'market', `📈 ${houseTexts(tx.data).market} 발표!`);
  return room.housingMarket;
}

/** Every owned house × mult → `houseValueChanged {eraId, mult, changes, reason}` + the announcement log. */
function announceMult(tx, eraId, mult, reason, head) {
  const changes = [];
  for (const c of tx.room.characters) {
    if (!c.house) continue;
    const before = c.house.value;
    c.house.value = round5(before * mult);
    changes.push({ charId: c.id, houseId: c.house.id, before, after: c.house.value });
  }
  const up = mult >= 1;
  emit(tx, 'houseValueChanged', { eraId, mult, changes, reason, tone: up ? 'treasure' : 'bad', emotion: up ? 'joy' : 'shock' });
  const pct = Math.round((mult - 1) * 100);
  addLog(tx, `${head} 집값 ${pct >= 0 ? '+' : ''}${pct}% (×${mult})${changes.length ? ` · 집주인 ${changes.length}명` : ''}`, { tone: up ? 'money' : 'bad' });
  return changes;
}

/**
 * 중년 집값 발표 (ERA hook): once, when 중년 starts — owned houses × clamp(draw × that era's news housePriceMult). Listing
 * prices and the 노년 시세 draw (room.housingMarket) stay as they are. Nobody owns a house → nothing is drawn or emitted.
 */
export function announceMidMarket(tx, eraId) {
  const m = cfgOf(tx.data).midMarket;
  if (!m || eraId !== (m.era ?? 'middle_age') || tx.room.midMarket || !tx.room.characters.some((c) => c.house)) return null;
  const [lo, hi] = m.draw ?? [0.9, 1.1];
  const raw = tx.rng.int(Math.round(lo * 100), Math.round(hi * 100)) / 100;
  const news = newsEffects(tx.room, eraId, tx.data).housePriceMult ?? 1;
  const mult = Math.round(clamp(raw * news, m.min ?? 0.8, m.max ?? 1.2) * 100) / 100;
  tx.room.midMarket = { eraId, mult };
  announceMult(tx, eraId, mult, 'announce', `📈 중년의 ${houseTexts(tx.data).market} 발표!`);
  return tx.room.midMarket;
}

// ---------- 월급날 집 사건 ----------

/** Everyone still playing who lives in the same kind of house as `c` (an apartment has many owners), `c` excluded. */
const housemates = (room, c) => room.characters.filter((o) => o.id !== c.id && !o.finished && o.house?.id === c.house?.id);

/** What the others got, true for every one of them: 「모두에게 +10만원」, or a list when the amounts differ (CPU 핸디캡). */
function shareText(room, others, who) {
  if (others.every((o) => o.amount === others[0].amount)) return `${who}에게 +${won(others[0].amount)}`;
  return others.map((o) => `${charById(room, o.charId).name} +${won(o.amount)}`).join(', ');
}

/** A treasure for the 「보물 발견」 event: tier `payday.treasureTier` (treasures.json `tier`), else the listed ids. */
function houseTreasure(tx, cfg) {
  const all = treasureDefs(tx.data).filter((t) => (t.weight ?? 0) > 0);
  let pool = all.filter((t) => t.tier === (cfg.treasureTier ?? 1));
  if (!pool.length) pool = all.filter((t) => (cfg.treasures ?? []).includes(t.id));
  if (!pool.length) pool = all;
  return pool.length ? tx.rng.weighted(pool) : null;
}

/**
 * LAND hook: a home owner standing on a payday has a house event with chance `payday.chance` (houses.json
 * `payday.events.<house id>`): bank money / a loss (보험, 액땜 count) / a stat / a treasure, sometimes shared with the
 * neighbours. No prompt, no cut-in: `houseEvent {charId, houseId, eventId, good, text, amount, stats, others, treasure}`.
 */
export function paydayHouseEvent(tx, c, { tile } = {}) {
  if (tile?.type !== 'salary' || !c.house || c.finished || !houseEras(tx.data).includes(c.era)) return null;
  const cfg = cfgOf(tx.data).payday ?? {};
  const list = cfg.events?.[c.house.id] ?? [];
  if (!list.length || !(tx.rng.next() < (cfg.chance ?? 0.5))) return null;
  const pick = tx.rng.weighted(list.map((e) => ({ id: e.id, weight: e.w ?? 1 })));
  let ev = list.find((e) => e.id === pick.id);
  const mates = ev.neighbours ? housemates(tx.room, c) : [];
  if (ev.neighbours && !mates.length) ev = list[0]; // living alone: nobody to share with
  return runHouseEvent(tx, c, ev, mates);
}

/** Apply one house event (exported for tests). */
export function runHouseEvent(tx, c, ev, mates = housemates(tx.room, c)) {
  const def = houseDef(tx.data, c.house.id);
  const money = ev.money ?? 0;
  const good = money > 0 || (money === 0 && (!!ev.stats || !!ev.treasure));
  const tone = good ? 'good' : 'bad';
  const emotion = good ? 'joy' : 'sweat';
  const others = [];
  const share = ev.neighbours ? mates : ev.others ? tx.room.characters.filter((o) => o.id !== c.id && !o.finished) : [];
  for (const o of share) others.push({ charId: o.id, amount: bankGain(tx, o, ev.neighbours ? money : ev.others) });
  const event = emit(tx, 'houseEvent', { charId: c.id, houseId: def.id, eventId: ev.id, good, text: ev.text, amount: 0, stats: [], others, treasure: !!ev.treasure, tone, emotion });
  if (money > 0) {
    event.amount = bankGain(tx, c, money);
    changeMoney(tx, c, event.amount, 'houseEvent', { houseId: def.id, tone, emotion });
  } else if (money < 0) event.amount = -applyLoss(tx, c, round5(-money * (effectsFor(tx, c).paceLoss ?? 1)), 'houseEvent', { houseId: def.id, tone, emotion }).amount;
  if (ev.stats) event.stats = addStats(tx, c, ev.stats, 'houseEvent').map(({ stat, delta }) => ({ stat, delta }));
  for (const o of others) changeMoney(tx, charById(tx.room, o.charId), o.amount, 'houseEvent', { houseId: def.id, from: c.id, tone: 'good', emotion: 'joy' });
  const parts = [];
  if (event.amount) parts.push(`${event.amount > 0 ? '+' : '−'}${won(Math.abs(event.amount))}`);
  if (event.stats.length) parts.push(statText(tx.data, event.stats));
  if (others.length) parts.push(shareText(tx.room, others, ev.neighbours ? '이웃' : '모두'));
  addLog(tx, `🏠 ${c.name}의 ${def.name}: ${ev.text}${parts.length ? ` (${parts.join(' · ')})` : ''}`, { tone: good ? 'good' : 'bad', charId: c.id, emotion });
  if (ev.treasure) {
    const t = houseTreasure(tx, cfgOf(tx.data).payday ?? {});
    if (t) giveTreasure(tx, c, t, 'house');
  }
  return event;
}

// ---------- 리모델링 ----------

const remodelCfg = (data) => cfgOf(data).remodel ?? {};

/** Works still possible on the character's house (0 without one). */
export const remodelsLeft = (data, c) => (c?.house ? Math.max(0, (remodelCfg(data).max ?? 2) - (c.house.remodels ?? 0)) : 0);

/**
 * The works on offer: [{id, name, icon, price, basePrice, outcomes: [{chance, amount}], ev}] — amounts from
 * min(house value, baseCap); `price` with a 리모델링 이용권 = × ticketMult; `ev` = expected value gained − price.
 */
export function remodelWorks(data, c, { ticket = false } = {}) {
  const cfg = remodelCfg(data);
  if (!c?.house) return [];
  const base = Math.min(c.house.value ?? 0, cfg.baseCap ?? 1500);
  return (cfg.works ?? []).map((w) => {
    const basePrice = round5(base * w.cost);
    const price = ticket ? round5(basePrice * (cfg.ticketMult ?? 0.5)) : basePrice;
    const outcomes = (w.outcomes ?? []).map((o) => ({ chance: o.chance, amount: round5(base * o.value) }));
    const ev = Math.round((outcomes.reduce((s, o) => s + o.chance * o.amount, 0) - price) * 10) / 10;
    return { id: w.id, name: w.name, icon: w.icon, price, basePrice, outcomes, ev };
  });
}

/** Why a 리모델링 cannot start (Korean) or null. */
export function remodelBlockReason(data, c, { ticket = false } = {}) {
  if (!c?.house) return '리모델링할 집이 없어요.';
  if (remodelsLeft(data, c) <= 0) return '이 집은 더 고칠 곳이 없어요.';
  if (!remodelWorks(data, c, { ticket }).some((w) => w.price <= (c.money ?? 0))) return '공사비가 부족해요.';
  return null;
}

const signed = (v) => `${v > 0 ? '+' : '−'}${won(Math.abs(v))}`;
const outcomeText = (list) => list.map((o) => `${list.length > 1 ? `${Math.round(o.chance * 100)}% ` : ''}${o.amount ? `집값 ${signed(o.amount)}` : '그대로'}`).join(' · ');

/** Do one work: roll its outcome, change the house value, pay. Emits `remodelResult` (anchor) + moneyChanged `remodel`. */
export function doRemodel(tx, c, w, { ticket = false } = {}) {
  const def = houseDef(tx.data, c.house.id);
  let r = tx.rng.next();
  let hit = w.outcomes[w.outcomes.length - 1];
  for (const o of w.outcomes) {
    r -= o.chance;
    if (r < 0) {
      hit = o;
      break;
    }
  }
  const before = c.house.value;
  c.house.value = Math.max(5, before + (hit?.amount ?? 0));
  c.house.remodels = (c.house.remodels ?? 0) + 1;
  const delta = c.house.value - before;
  const outcome = delta > 0 ? 'up' : delta < 0 ? 'down' : 'same';
  emit(tx, 'remodelResult', {
    charId: c.id,
    houseId: c.house.id,
    workId: w.id,
    name: w.name,
    cost: w.price,
    ticket,
    outcome,
    before,
    after: c.house.value,
    delta,
    remodels: c.house.remodels,
    tone: { up: 'treasure', same: 'neutral', down: 'bad' }[outcome],
    emotion: { up: 'joy', same: 'sweat', down: 'cry' }[outcome],
  });
  const tail = { up: `짜잔! 집값 +${won(delta)}`, same: '음… 달라진 게 없네? 집값 그대로', down: `앗, 공사가 꼬였다! 집값 −${won(-delta)}` }[outcome];
  addLog(tx, `🔨 ${c.name}의 ${def?.name ?? '집'} 리모델링 「${w.name}」 — ${tail} (공사비 ${won(w.price)})`, { tone: outcome === 'up' ? 'money' : outcome === 'down' ? 'bad' : 'info', charId: c.id, emotion: outcome === 'down' ? 'cry' : 'joy' });
  changeMoney(tx, c, -w.price, 'remodel', { houseId: c.house.id, tone: 'treasure', emotion: 'neutral' });
  return outcome;
}

// ---------- hooks ----------

/** Content fields of older saves (also run at the end of startGame's init). */
export function ensureHouses(room) {
  room.midMarket ??= null;
  for (const c of room.characters ?? []) {
    c.movingVoucher ??= null;
    if (c.house) c.house.remodels ??= 0;
  }
}

addHook(ENSURE_HOOKS, 'houses', 20, ensureHouses);
addHook(ERA_HOOKS, 'mid-market', 10, (tx, eraId) => void announceMidMarket(tx, eraId));
addHook(LAND_HOOKS, 'house-event', 20, (tx, c, info) => void paydayHouseEvent(tx, c, info));

/**
 * The recommended answer (preset like the best 새 친구 / the paying 노년 대회) for a character without a house: the dearest
 * home that costs at most `defaultBuy.cashShare` of its cash; owners and everybody else keep 「다음에 살게요」.
 */
function firstHome(data, c, options) {
  const share = cfgOf(data).defaultBuy?.cashShare ?? 0;
  if (c.house || !share) return null;
  const ok = options.filter((o) => o.houseId && !o.disabled && o.cost <= (c.money ?? 0) * share);
  return ok.sort((a, b) => b.price - a.price)[0]?.id ?? null;
}

registerPrompts({
  /** 부동산 칸 / 찬스 광장 「집 보러 가기」: buy one listing (swap = trade in the current house), 리모델링 or pass. */
  house: {
    resultCutin: 'auto',
    build(tx, c, { listings, from = 'tile' }) {
      const texts = houseTexts(tx.data);
      const options = listings.map((l) => listingOption(tx, c, l));
      if (c.house) options.push(remodelRow(tx, c));
      options.push({ id: 'pass', label: '🙅 다음에 살게요', icon: '🙅', desc: c.house ? `지금 집(${houseName(tx.data, c.house.id)}) 그대로` : texts.rent });
      const vars = { name: c.name, house: c.house ? houseName(tx.data, c.house.id) : '', amount: won(tradeInValue(tx.data, c)) };
      return {
        forCharacterIds: [c.id],
        title: texts.title,
        text: fillLine(c.house ? texts.askSwap : texts.ask, vars),
        options,
        defaultOptionId: firstHome(tx.data, c, options) ?? 'pass',
        context: { listings, from },
      };
    },
    resolve(tx, p) {
      const c = charById(tx.room, p.charId);
      const answer = p.answers[c.id];
      if (answer === 'remodel' && !remodelBlockReason(tx.data, c)) {
        openPrompt(tx, 'remodel', c); // the next prompt is the outcome (no promptResolved of this one)
        return undefined;
      }
      const l = (p.context?.listings ?? []).find((x) => `buy:${x.houseId}` === answer);
      if (!l) {
        addLog(tx, `🙅 ${josa(c.name, '은/는')} 이번엔 집을 사지 않았다`, { tone: 'info', charId: c.id });
        return { result: 'pass' };
      }
      const def = houseDef(tx.data, l.houseId);
      const cost = Math.max(0, l.price - tradeInValue(tx.data, c));
      if (!def || !houseAvailable(tx.room, def, c) || cost > (c.money ?? 0)) {
        addLog(tx, `😅 ${c.name}: 계약 직전에 틀어졌다… (돈이 부족하거나 이미 팔린 매물)`, { tone: 'bad', charId: c.id, emotion: 'sweat' });
        return { result: 'noMoney' };
      }
      buyHouse(tx, c, l);
      return { result: 'bought', houseId: l.houseId };
    },
  },

  /** 🔨 리모델링: one work on my house (paper / bath / pool: cost, chances, value change) or leave it. `ticket` = the card. */
  remodel: {
    resultCutin: 'auto', // remodelResult anchors every finished work
    build(tx, c, { ticket = false, card = null } = {}) {
      const def = houseDef(tx.data, c.house?.id);
      const left = remodelsLeft(tx.data, c);
      const cash = c.money ?? 0;
      const options = remodelWorks(tx.data, c, { ticket }).map((w) => ({
        id: `remodel:${w.id}`,
        workId: w.id,
        label: `${w.icon} ${w.name} ${won(w.price)}`,
        icon: w.icon,
        name: w.name,
        price: w.price,
        basePrice: w.basePrice,
        outcomes: w.outcomes,
        ev: w.ev,
        desc: `${ticket ? `🔨 이용권 반값 (${won(w.basePrice)} → ${won(w.price)}) · ` : ''}${outcomeText(w.outcomes)}${w.price > cash ? ' · 공사비가 부족해요' : ''}`,
        ...(w.price > cash ? { disabled: true } : {}),
      }));
      options.push({ id: 'leave', label: '🙅 그냥 두기', icon: '🙅', desc: ticket ? '이용권은 다시 손패로 돌아와요' : '지금 이대로도 충분해요' });
      return {
        forCharacterIds: [c.id],
        title: '🔨 리모델링',
        text: `${c.name}의 ${def?.icon ?? '🏠'} ${def?.name ?? '집'}, 어디를 고쳐 볼까요? (지금 집값 ${won(c.house?.value ?? 0)} · 남은 공사 ${left}번)`,
        options,
        defaultOptionId: 'leave',
        context: { houseId: c.house?.id ?? null, ticket: !!ticket, base: Math.min(c.house?.value ?? 0, remodelCfg(tx.data).baseCap ?? 1500), left, ...(card ? { card: { uid: card.uid, id: card.id } } : {}) },
      };
    },
    resolve(tx, p) {
      const c = charById(tx.room, p.charId);
      const ticket = !!p.context?.ticket;
      const w = remodelsLeft(tx.data, c) > 0 ? remodelWorks(tx.data, c, { ticket }).find((x) => `remodel:${x.id}` === p.answers[c.id]) : null;
      if (!w || w.price > (c.money ?? 0)) {
        const name = houseName(tx.data, c.house?.id);
        addLog(tx, `🙅 ${josa(c.name, '은/는')} ${name}${particle(name, '을/를')} 그대로 두기로 했다`, { tone: 'info', charId: c.id });
        if (p.context?.card) returnCard(tx, c, p.context.card); // 이용권: nothing was built, the card is kept
        return { result: w ? 'noMoney' : 'leave' };
      }
      return { result: doRemodel(tx, c, w, { ticket }), workId: w.id };
    },
  },
});
