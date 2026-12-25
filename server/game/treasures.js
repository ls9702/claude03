// Stage 9 — treasures (treasures.json): found on treasure tiles (money route, senior) and on 제주도 trips. The
// appraisal value is drawn at pickup and kept SECRET until the game is over (결과 발표 보물 감정).
//
// character.treasures = [{uid, id, name?, icon?, about?, jobId?, moved?, used?}] (public: everyone sees WHAT was found;
//   name / icon / about / jobId = a friend's signed souvenir (id 'souvenir'), moved = came by a 보물 소원, used = a
//   보물 지도 that already saved a 보물섬 trip) · character.treasureWishEra = the era of its last 보물 소원
// room.treasureValues = {uid: value (만원)} · room.treasureFakes = {uid: true} · room.treasureRaw = {uid: value before the
//   holder's CPU factor} — hidden: `viewFor` sends `treasureValues` only once the room is finished, the raw values
//   never; the fake flags only through `room.result.treasures`. Events carry the public estimate (min / max /
//   fakeChance of treasures.json), never a drawn value.
// room.nextTreasureSeq (uid `tr<n>`)
//
// 보물섬 (treasures.json `expedition`, 청년 / 중년): a find opens a 3-step trip — step 1 always finds a tier-1 treasure, then
//   `expedition` asks 더 깊이 (tier 2, tier 3; a failure loses the whole bag) or 돌아가기. Values are drawn only at home.
// 사인 기념품 (`souvenirs`, jobs.json `souvenir`): sometimes the find is another character's souvenir; its value follows that
//   friend's job rank until the game (or the 경매) decides.
// 보물 소원 (`wish`): 찬스 광장 / 산사 — wish for one treasure of another player (wishes.js asks, `resolveTreasureWish` decides).
import { addLog, addStats, changeMoney, charById, emit, josa, particle, round5 as round5money, won } from './effects.js';
import { treasureValueFor } from './cpuHandicap.js';
import { ENSURE_HOOKS, RESULT_HOOKS, addHook } from './hooks.js';
import { openPrompt, registerPrompts } from './prompts.js';
import { PART_TIME_ID, jobDef } from './jobs.js';
import { cardDef } from './cards.js';
import { fillLine } from './presentation.js';
import { roomData } from './world.js';

export const SOUVENIR_ID = 'souvenir';

export const treasureDefs = (data) => data.treasures?.treasures ?? [];
export const treasureDef = (data, id) => treasureDefs(data).find((t) => t.id === id) ?? null;

const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const pct = (p) => Math.round(p * 100);
const r2 = (x) => Math.round(x * 100) / 100;

/** Fill Stage 9 treasure fields on older saves. */
export function ensureTreasures(c) {
  c.treasures ??= [];
  c.treasureWishEra ??= null;
  return c;
}

export function ensureRoomTreasures(room) {
  room.nextTreasureSeq ??= 0;
  room.treasureValues ??= {};
  room.treasureFakes ??= {};
  room.treasureRaw ??= {};
  return room;
}

addHook(ENSURE_HOOKS, 'treasures', 40, (room) => {
  ensureRoomTreasures(room);
  room.passFirst ??= {}; // 찬스 광장 1등 도착 {eraId: charId} (passTile.js)
  for (const c of room.characters ?? []) ensureTreasures(c);
});

/** Treasures that may turn up in an era (eras filter). */
export function treasurePool(data, eraId) {
  return treasureDefs(data).filter((t) => !t.eras || t.eras.includes(eraId));
}

/** Findable treasures of a 보물섬 depth (weight > 0; tier 1..3) in an era. */
export const tierPool = (data, eraId, tier) => treasurePool(data, eraId).filter((t) => (t.weight ?? 1) > 0 && (t.tier ?? 1) === tier);

const round5 = (v) => Math.round(v / 5) * 5;

/** Appraisal draw (seeded): fake (fakeChance) → fake.min..fake.max, else min..max rounded to 5. */
export function appraise(rng, def, data) {
  if (rng.next() < (def.fakeChance ?? 0)) {
    const f = data.treasures?.fake ?? { min: 0, max: 5 };
    return { value: rng.int(f.min, f.max), fake: true };
  }
  return { value: Math.max(def.min, round5(rng.int(def.min, def.max))), fake: false };
}

/** What everybody may know about a held treasure / bag entry: name, icon and the public estimate of treasures.json. */
export function treasureInfo(data, t) {
  const id = t.id ?? t.treasureId;
  const d = treasureDef(data, id);
  return {
    treasureId: id,
    name: t.name ?? d?.name ?? '보물',
    icon: t.icon ?? d?.icon ?? '🏺',
    min: d?.min ?? 0,
    max: d?.max ?? 0,
    fakeChance: d?.fakeChance ?? 0,
    tier: d?.tier ?? 1,
    about: t.about ?? null,
  };
}

// ---------- 사인 기념품 ----------

const souvenirCfg = (data) => data.treasures?.souvenirs ?? {};

/** A friend whose souvenir can be found: any other character with a real job (not 알바) that has one. */
const souvenirJob = (data, x) => (x.job && x.job.id !== PART_TIME_ID ? jobDef(data, x.job.id) : null);

/** Value of a souvenir now (만원, before the holder's CPU factor): the friend's present job rank. */
export function souvenirValue(room, data, t) {
  const cfg = souvenirCfg(data);
  const def = souvenirJob(data, charById(room, t.about) ?? {});
  if (!def) return cfg.none ?? 5;
  if (def.hidden) return cfg.hidden ?? 250;
  const ranks = cfg.ranks ?? [10, 40, 90, 160];
  const rank = charById(room, t.about).job.rank ?? 1;
  return ranks[clamp(rank, 1, ranks.length) - 1];
}

/** Roll for a souvenir instead of a plain treasure → a bag entry `{treasureId, about, jobId, name, icon}` or null. */
function rollSouvenir(tx, c) {
  const cfg = souvenirCfg(tx.data);
  if (!(cfg.eras ?? []).includes(c.era) || !treasureDef(tx.data, SOUVENIR_ID)) return null;
  const friends = tx.room.characters.filter((x) => x.id !== c.id && souvenirJob(tx.data, x)?.souvenir);
  if (!friends.length || !(tx.rng.next() < (cfg.chance ?? 0))) return null;
  const friend = tx.rng.pick(friends);
  const s = souvenirJob(tx.data, friend).souvenir;
  return { treasureId: SOUVENIR_ID, about: friend.id, jobId: friend.job.id, name: `${friend.name}의 ${s.name}`, icon: s.icon };
}

/** Present worth of a held treasure (hidden information): its stored value, a souvenir by the friend's job now. */
export function treasureWorth(room, data, holder, t) {
  if (t.id === SOUVENIR_ID) return treasureValueFor(room, holder, data, souvenirValue(room, data, t), false);
  return room.treasureValues?.[t.uid] ?? 0;
}

/** RESULT hook: souvenirs are appraised by the friends' final jobs (before awards and the ranking). */
export function settleSouvenirs(room, data) {
  ensureRoomTreasures(room);
  for (const c of room.characters) for (const t of c.treasures ?? []) if (t.id === SOUVENIR_ID) room.treasureValues[t.uid] = treasureWorth(room, data, c, t);
}

addHook(RESULT_HOOKS, 'souvenirs', 10, (room, data) => {
  settleSouvenirs(room, data);
});

// ---------- finding ----------

/** Put a treasure on a character: a uid + the hidden values. */
function storeTreasure(tx, c, t, value, fake) {
  const room = ensureRoomTreasures(tx.room);
  room.nextTreasureSeq += 1;
  const held = { uid: `tr${room.nextTreasureSeq}`, ...t };
  room.treasureRaw[held.uid] = value;
  room.treasureValues[held.uid] = treasureValueFor(room, c, tx.data, value, fake); // CPU handicap (cpuHandicap.js)
  if (fake) room.treasureFakes[held.uid] = true;
  ensureTreasures(c).treasures.push(held);
  return held;
}

/** `treasureFound {charId, uid, treasureId, source, name, icon, min, max, fakeChance, tier, about, quiet?}` + the log line. */
function emitFound(tx, c, held, source, quiet) {
  const info = treasureInfo(tx.data, held);
  emit(tx, 'treasureFound', { charId: c.id, uid: held.uid, source, ...info, ...(quiet ? { quiet: true } : {}), tone: 'treasure', emotion: quiet ? 'joy' : 'shock' });
  const later = info.about ? '친구가 유명해질수록 값이 올라요!' : '감정은 결과 발표에서…';
  addLog(tx, `${info.icon} ${josa(c.name, '이/가')} 「${info.name}」${particle(info.name, '을/를')} 발견했다! ${later}`, { tone: 'money', charId: c.id, emotion: 'shock' });
}

/**
 * Give a character a random treasure (weighted pool of its era; from 청년 on sometimes a friend's signed souvenir). The
 * value stays hidden in the room. Emits `treasureFound` (a cut-in anchor). @returns the held treasure | null
 */
export function findTreasure(tx, c, source = 'tile') {
  const souvenir = rollSouvenir(tx, c);
  if (souvenir) return giveSouvenir(tx, c, souvenir, source);
  const pool = treasurePool(tx.data, c.era).filter((t) => (t.weight ?? 1) > 0); // weight 0 = never found on a tile (쿠지 경품)
  if (!pool.length) return null;
  return giveTreasure(tx, c, tx.rng.weighted(pool), source);
}

/**
 * Give a character treasure `def` (a treasures.json entry, e.g. the 쿠지 1등 prize) with a fresh hidden appraisal.
 * `quiet`: the find belongs to another event's cut-in (보물섬). Emits `treasureFound`. @returns the held {uid, id}
 */
export function giveTreasure(tx, c, def, source = 'tile', { quiet = false } = {}) {
  const { value, fake } = appraise(tx.rng, def, tx.data);
  const held = storeTreasure(tx, c, { id: def.id }, value, fake);
  emitFound(tx, c, held, source, quiet);
  return held;
}

/** Give a friend's signed souvenir (a `rollSouvenir` entry); the friend enjoys the fame (매력 +1). @returns the held treasure */
export function giveSouvenir(tx, c, entry, source = 'tile', { quiet = false } = {}) {
  const t = { id: SOUVENIR_ID, about: entry.about, jobId: entry.jobId, name: entry.name, icon: entry.icon };
  const held = storeTreasure(tx, c, t, souvenirValue(tx.room, tx.data, t), false);
  emitFound(tx, c, held, source, quiet);
  const friend = charById(tx.room, entry.about);
  const charm = souvenirCfg(tx.data).charm ?? 1;
  if (friend && charm && addStats(tx, friend, { charm }, 'souvenir').length) {
    addLog(tx, `✍️ ${josa(friend.name, '은/는')} 내 물건을 소중히 간직해 주는 친구가 있어서 으쓱! 매력 +${charm}`, { tone: 'good', charId: friend.id, emotion: 'joy' });
  }
  return held;
}

/** Characters holding a signed souvenir of `charId` (rankUp `holders`). */
export const souvenirHolders = (room, charId) => room.characters.filter((x) => x.treasures?.some((t) => t.id === SOUVENIR_ID && t.about === charId)).map((x) => x.id);

// ---------- 보물섬 ----------

const tripCfg = (data) => data.treasures?.expedition ?? {};
export const TRIP_STEPS = 3;

/** Does a find open a 보물섬 trip in this era (청년 / 중년)? */
export const isTripEra = (data, eraId) => (tripCfg(data).eras ?? []).includes(eraId) && tierPool(data, eraId, 1).length > 0;

/** Chance of going to `step` (2 or 3): base + luck × 운, clamped. */
export function tripChance(data, c, step) {
  const cfg = tripCfg(data);
  const base = cfg.chance?.[step - 1] ?? 0;
  return base >= 1 ? 1 : r2(clamp(base + (cfg.luck ?? 0) * (c.stats?.luck ?? 0), 0, cfg.max ?? 1));
}

/** The unused 보물 지도 a character carries (it saves the bag once), or null. */
export const unusedMap = (data, c) => (c.treasures ?? []).find((t) => t.id === tripCfg(data).mapId && !t.used) ?? null;

const stepDef = (data, step) => tripCfg(data).steps?.[step - 1] ?? { name: `${step}단계`, icon: '🏝️' };
const bagRow = ({ treasureId, name, icon, tier, about }) => ({ treasureId, name, icon, tier, ...(about ? { about } : {}) });
const names = (bag) => bag.map((b) => `${b.icon}${b.name}`).join(' · ');

/** One find of a trip step → a bag entry (public estimate; the value is drawn at home). */
function drawTripFind(tx, c, step) {
  const souvenir = step === 1 ? rollSouvenir(tx, c) : null;
  const pool = souvenir ? [] : tierPool(tx.data, c.era, step);
  const entry = souvenir ?? { treasureId: tx.rng.weighted(pool.length ? pool : tierPool(tx.data, c.era, 1)).id };
  const info = treasureInfo(tx.data, entry);
  return { ...info, ...(entry.jobId ? { jobId: entry.jobId } : {}) };
}

function emitStep(tx, c, { source, step, chance, result, found = null, bag }, extra = {}) {
  emit(tx, 'expeditionStep', { charId: c.id, source, step, stepName: stepDef(tx.data, step).name, chance, result, found: found ? bagRow(found) : null, bag: bag.map(bagRow), ...extra });
}

/** Back home: every bag entry becomes a real treasure (values drawn now). */
function unpackBag(tx, c, bag, source, quiet) {
  for (const b of bag) {
    if (b.treasureId === SOUVENIR_ID) giveSouvenir(tx, c, b, source, { quiet });
    else giveTreasure(tx, c, treasureDef(tx.data, b.treasureId), source, { quiet });
  }
}

/**
 * A treasure was found (tile, 제주도): in 청년 / 중년 the 보물섬 trip starts (step 1 always finds something, then the
 * `expedition` prompt), elsewhere one plain find. @returns 'prompt' | null
 */
export function startTreasureTrip(tx, c, source = 'tile') {
  if (!isTripEra(tx.data, c.era)) {
    if (!findTreasure(tx, c, source)) addLog(tx, `🏺 ${c.name}: 반짝이는 걸 봤는데 그냥 병뚜껑이었다`, { tone: 'info', charId: c.id });
    return null;
  }
  const found = drawTripFind(tx, c, 1);
  const bag = [found];
  emitStep(tx, c, { source, step: 1, chance: 1, result: 'found', found, bag }, { tone: 'treasure', emotion: 'joy' });
  addLog(tx, `${stepDef(tx.data, 1).icon} ${josa(c.name, '이/가')} ${stepDef(tx.data, 1).name}에서 ${found.icon} 「${found.name}」${particle(found.name, '을/를')} 찾았다! 더 깊이 가 볼까?`, { tone: 'money', charId: c.id, emotion: 'joy' });
  openPrompt(tx, 'expedition', c, { source, step: 1, bag });
  return 'prompt';
}

/** Treasure tile: always finds something (the appraisal decides whether it is worth anything). @returns 'prompt' | null */
export function resolveTreasureTile(tx, c) {
  return startTreasureTrip(tx, c, 'tile');
}

registerPrompts({
  /** 보물섬: 더 깊이 들어가기 (a better treasure, or the whole bag is lost) / 보물 챙겨 돌아가기. */
  expedition: {
    resultCutin: 'auto',
    build(tx, c, { source = 'tile', step = 1, bag = [] } = {}) {
      const next = step + 1;
      const chance = tripChance(tx.data, c, next);
      const def = stepDef(tx.data, next);
      const map = !!unusedMap(tx.data, c);
      const tier = treasureDefs(tx.data).some((t) => t.tier === next) ? next : 1;
      return {
        forCharacterIds: [c.id],
        title: tripCfg(tx.data).title ?? '🏝️ 보물섬 탐험',
        text: `${josa(c.name, '이/가')} ${stepDef(tx.data, step).name}에서 보물을 찾았다! 가방: ${names(bag)} — 더 깊이 가 볼까?`,
        options: [
          {
            id: 'deeper',
            label: `${def.icon} 더 깊이: ${def.name}`,
            icon: def.icon,
            step: next,
            tier,
            chance,
            stepName: def.name,
            saved: map,
            desc: `성공 약 ${pct(chance)}% → 더 귀한 보물 하나 더 · ${map ? '실패해도 보물 지도가 가방을 한 번 지켜 줘요' : '실패하면 가방의 보물을 모두 놓쳐요'}`,
          },
          { id: 'home', label: '🏠 보물 챙겨 돌아가기', icon: '🏠', desc: `가방의 보물 ${bag.length}개를 안전하게 가져가요` },
        ],
        defaultOptionId: 'home',
        context: { source, step, bag: structuredClone(bag), map, stepName: stepDef(tx.data, step).name },
      };
    },
    resolve(tx, p) {
      const c = charById(tx.room, p.charId);
      const { source = 'tile', step = 1, bag = [] } = p.context ?? {};
      if (p.answers[c.id] !== 'deeper' || step >= TRIP_STEPS) {
        const quiet = bag.length > 1; // one treasure speaks for itself (treasureFound), more share the trip's cut-in
        emitStep(tx, c, { source, step, chance: 1, result: 'home', bag }, { tone: quiet ? 'treasure' : 'good', emotion: 'joy' });
        addLog(tx, `🏠 ${josa(c.name, '이/가')} 보물 ${bag.length}개를 챙겨 돌아왔다! (${names(bag)})`, { tone: 'good', charId: c.id, emotion: 'joy' });
        unpackBag(tx, c, bag, source, quiet);
        return null;
      }
      const next = step + 1;
      const chance = tripChance(tx.data, c, next);
      const def = stepDef(tx.data, next);
      if (tx.rng.next() < chance) {
        const found = drawTripFind(tx, c, next);
        const full = [...bag, found];
        emitStep(tx, c, { source, step: next, chance, result: 'found', found, bag: full }, { tone: 'treasure', emotion: next >= TRIP_STEPS ? 'shock' : 'joy' });
        addLog(tx, `${def.icon} ${josa(c.name, '이/가')} ${def.name}에서 ${found.icon} 「${found.name}」까지 찾아냈다!`, { tone: 'money', charId: c.id, emotion: 'joy' });
        if (next < TRIP_STEPS) openPrompt(tx, 'expedition', c, { source, step: next, bag: full });
        else unpackBag(tx, c, full, source, true); // the deepest spot: straight home with everything
        return null;
      }
      const map = unusedMap(tx.data, c);
      if (map) {
        map.used = true;
        emitStep(tx, c, { source, step: next, chance, result: 'saved', bag }, { tone: 'good', emotion: 'sweat', uid: map.uid });
        addLog(tx, `🗺️ ${c.name}: ${def.name}에서 길을 잃을 뻔했지만 보물 지도 덕분에 가방을 지켜서 돌아왔다!`, { tone: 'good', charId: c.id, emotion: 'sweat' });
        unpackBag(tx, c, bag, source, true);
        return null;
      }
      emitStep(tx, c, { source, step: next, chance, result: 'lost', bag }, { tone: 'bad', emotion: 'cry' });
      addLog(tx, `🌊 ${c.name}: ${def.name}에서 길을 잃고 가방의 보물 ${bag.length}개를 모두 놓쳤다… (${names(bag)})`, { tone: 'bad', charId: c.id, emotion: 'cry' });
      return null;
    },
  },
});

// ---------- 보물 소원 ----------

const wishCfg = (data) => data.treasures?.wish ?? {};

/** One player's characters are one owner; every CPU is its own owner (like the 기초연금 families). */
const ownerOf = (c) => (c.ownerSessionId && c.ownerSessionId !== 'cpu' ? `s:${c.ownerSessionId}` : `c:${c.id}`);

/** Chance that a treasure wish comes true: base + luck × 운, clamped. */
export function treasureWishChance(data, c) {
  const w = wishCfg(data);
  return r2(clamp((w.base ?? 0.15) + (w.luck ?? 0.03) * (c.stats?.luck ?? 0), 0, w.max ?? 0.45));
}

/** Offering of a treasure wish at a place (`pass` | `temple`) in an era, null = no such wish there. */
export const treasureWishCost = (data, source, eraId) => wishCfg(data).cost?.[source]?.[eraId] ?? null;

/** What people may guess a held treasure is worth: a souvenir by the friend's job, else the mean of its range × (1 − 가짜 확률). */
export function treasureEstimate(room, data, t) {
  if (t.id === SOUVENIR_ID) return souvenirValue(room, data, t);
  const d = treasureDef(data, t.id);
  return d ? ((d.min + d.max) / 2) * (1 - (d.fakeChance ?? 0)) : 0;
}

/**
 * Treasures `c` may wish for here: held by unfinished characters of another owner, never moved before, not about `c`
 * itself, one try per character and era. The `list` (3) with the highest public estimate.
 * @returns [{holder, t, guess}]
 */
export function wishableTreasures(room, data, c, source) {
  if (treasureWishCost(data, source, c.era) == null || c.treasureWishEra === c.era) return [];
  const rows = [];
  for (const holder of room.characters) {
    if (holder.finished || ownerOf(holder) === ownerOf(c)) continue;
    for (const t of holder.treasures ?? []) if (!t.moved && t.about !== c.id) rows.push({ holder, t, guess: treasureEstimate(room, data, t) });
  }
  return rows.sort((a, b) => b.guess - a.guess || (a.t.uid < b.t.uid ? -1 : 1)).slice(0, wishCfg(data).list ?? 3);
}

/** The `treasure:<uid>` options of the `wishPick` prompt (public estimates only). */
export function treasureWishOptions(room, data, c, source) {
  const cost = treasureWishCost(data, source, c.era);
  const chance = treasureWishChance(data, c);
  const comp = wishCfg(data).compensation ?? 0;
  return wishableTreasures(room, data, c, source).map(({ holder, t }) => {
    const { treasureId, name, icon, min, max, fakeChance, about } = treasureInfo(data, t);
    const o = {
      id: `treasure:${t.uid}`,
      uid: t.uid,
      treasureId,
      name,
      icon,
      holderId: holder.id,
      holderName: holder.name,
      min,
      max,
      fakeChance,
      ...(about ? { about } : {}),
      cost,
      price: cost,
      chance,
      label: `${icon} ${josa(holder.name, '이/가')} 가진 「${name}」`,
      desc: `시주 ${won(cost)} · 이뤄질 확률 약 ${pct(chance)}% · 감정가 ${won(min)}~${won(max)}${fakeChance ? ` (가짜일 확률 ${pct(fakeChance)}%)` : ''} · 내준 친구는 위로금 ${won(comp)}`,
    };
    if (cost > (c.money ?? 0)) Object.assign(o, { disabled: true, desc: `${o.desc} · 시주할 돈이 부족해요` });
    return o;
  });
}

/**
 * 보물 소원: pay the offering, roll; a holder with a 변호사 (🐹 사스마타) card keeps the treasure (the card is used up), else it
 * moves with its uid (`moved: true`) and the holder gets a consolation from the bank. The hidden value follows: the raw
 * appraisal × the new owner's CPU factor; fakes stay fakes. Emits `treasureWish` (never a value or a fake flag).
 * @returns 'ok' | 'fail' | 'blocked' | null (no longer possible)
 */
export function resolveTreasureWish(tx, c, opt, source) {
  const { room, data } = tx;
  const row = wishableTreasures(room, data, c, source).find((x) => x.t.uid === opt?.uid);
  const cost = treasureWishCost(data, source, c.era);
  if (!row || cost > (c.money ?? 0)) return null;
  const { holder, t } = row;
  const cfg = wishCfg(data);
  const info = treasureInfo(data, t);
  const chance = treasureWishChance(data, c);
  c.treasureWishEra = c.era;
  const hit = tx.rng.next() < chance;
  const li = hit ? (holder.cards ?? []).findIndex((k) => k.id === 'lawyer') : -1;
  const result = !hit ? 'fail' : li >= 0 ? 'blocked' : 'ok';
  const compensation = result === 'ok' ? cfg.compensation ?? 0 : 0;
  const wish = { name: cfg.name ?? '보물 소원', icon: cfg.icon ?? '🌠' };
  emit(tx, 'treasureWish', {
    charId: c.id,
    targetId: holder.id,
    uid: t.uid,
    treasureId: info.treasureId,
    name: info.name,
    icon: info.icon,
    source,
    cost,
    chance,
    result,
    compensation,
    tone: result === 'ok' ? 'treasure' : result === 'blocked' ? 'good' : 'neutral',
    emotion: result === 'ok' ? 'joy' : result === 'blocked' ? 'shock' : 'sweat',
  });
  changeMoney(tx, c, -cost, 'treasureWish', { tone: 'neutral', emotion: 'neutral' });
  if (result === 'fail') {
    addLog(tx, `🍂 ${josa(c.name, '이/가')} 「${info.name}」${particle(info.name, '을/를')} 빌었지만 ${wish.name}은 바람에 흩어졌다… (−${won(cost)})`, { tone: 'info', charId: c.id, emotion: 'sweat' });
  } else if (result === 'blocked') {
    holder.cards.splice(li, 1);
    const text = cardDef(data, 'lawyer')?.texts?.block ?? `⚖️ {target}의 변호사가 {name}의 「{card}」${particle(wish.name, '을/를')} 막아냈다!`;
    addLog(tx, fillLine(text, { target: holder.name, name: c.name, card: `${wish.icon} ${wish.name}` }), { tone: 'good', charId: holder.id, emotion: 'joy' });
  } else {
    holder.treasures = holder.treasures.filter((x) => x.uid !== t.uid);
    ensureTreasures(c).treasures.push({ ...t, moved: true });
    const raw = room.treasureRaw?.[t.uid];
    if (raw != null && t.id !== SOUVENIR_ID) room.treasureValues[t.uid] = treasureValueFor(room, c, data, raw, !!room.treasureFakes?.[t.uid]);
    addLog(tx, `${wish.icon} 소원이 이루어졌다! ${holder.name}의 ${info.icon} 「${info.name}」${particle(info.name, '이/가')} ${c.name}에게 왔다!`, { tone: 'good', charId: c.id, emotion: 'joy' });
    if (compensation) {
      changeMoney(tx, holder, round5money(compensation), 'treasureComp', { from: c.id, tone: 'good', emotion: 'joy' });
      addLog(tx, `💝 ${josa(holder.name, '은/는')} 보물을 내준 위로금으로 ${won(compensation)}${particle(won(compensation), '을/를')} 받았다`, { tone: 'good', charId: holder.id, emotion: 'joy' });
    }
  }
  return result;
}

// ---------- result ----------

/** Revealed treasures of a finished game: [{charId, uid, treasureId, name, icon, about, moved, value, fake}] (in pickup order per character). */
export function revealTreasures(room, data = roomData(room)) {
  const out = [];
  for (const c of room.characters) {
    for (const t of c.treasures ?? []) {
      const { treasureId, name, icon, about } = treasureInfo(data, t);
      out.push({ charId: c.id, uid: t.uid, treasureId, name, icon, about, moved: !!t.moved, value: room.treasureValues?.[t.uid] ?? 0, fake: !!room.treasureFakes?.[t.uid] });
    }
  }
  return out;
}

/** Σ appraisal values of a character's treasures (hidden information: only for the final result). */
export function treasureValue(room, c) {
  return (c.treasures ?? []).reduce((s, t) => s + (room.treasureValues?.[t.uid] ?? 0), 0);
}
