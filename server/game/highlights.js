// Stage 9 — life records & highlights (인생 결산 방송). Pure post-passes over an engine event batch.
//
// character.record (public counters for the ending titles): {minNet, maxDebt, bankruptcies, inDebt, worstRankPct,
//   luckWin, gambles, gambleNet, sabotage, sabotaged, rankUps, overtime, proposeFails, partners,
//   submaps {hometown, temple, jeju, reversal}, … (counters of the 올해의 특별상, see initRecord)} — `trackRecords`
//   updates them from events.
// room.highlights = {charId: [{turnNo, type, text, tone, scene, emotion, amount?, score, eventRef}]} — the most
//   dramatic moments per character (top `balance.result.highlights.keep` by score, kept in chronological order).
//   `eventRef` = a scalar-only copy of the event (type, ids, amounts, line) so the client can rebuild a cut-in.
import { charById, josa, netWorth, won } from './effects.js';
import { roomData } from './world.js';
import { unit } from './board.js';

export const ADULT_ERAS = ['young', 'middle_age', 'senior'];
const SUBMAP_KEYS = ['hometown', 'temple', 'jeju', 'reversal'];
/** Counters added with the content additions (all 0 at the start, all counted in `trackRecords`). */
/** A money present counts for 선물왕 from this amount (만원); a card always does. */
const GIFT_KING_MIN = 10;
const COUNTERS = ['tens', 'unluckyTiles', 'gifts', 'trips', 'plays', 'cardsUsed', 'salarySum', 'ramen', 'duels', 'duelWins', 'remodels', 'thrillWins', 'thrillLosses'];

export function initRecord(c) {
  return {
    minNet: netWorth(c),
    maxDebt: 0,
    bankruptcies: 0,
    inDebt: false,
    worstRankPct: 0,
    luckWin: 0,
    gambles: 0,
    gambleNet: 0,
    sabotage: 0,
    sabotaged: 0,
    rankUps: 0,
    overtime: 0,
    proposeFails: 0,
    partners: 0,
    submaps: Object.fromEntries(SUBMAP_KEYS.map((k) => [k, 0])),
    // 세계 설정 (치이카와 모드): 토벌 prompts seen / run away from / lost (wins = character.hunts)
    huntPrompts: 0,
    huntRuns: 0,
    huntLosses: 0,
    // 노년 역전: 한방역전섬 대박 / 잃은 한 방 (인생역전 + 한방역전섬), 노년 대회 우승, 골동품 경매 (횟수 / 낙찰가 합계)
    islandJackpot: 0,
    gambleLosses: 0,
    contestWins: 0,
    auctions: 0,
    auctionTotal: 0,
    // 올해의 특별상 (awards.json metric `record`): 룰렛 10, 운없음 칸, 선물, 여행(고향·산사·제주·보물섬), 같이 놀기, 쓴 카드, 월급 합계, 라멘
    ...Object.fromEntries(COUNTERS.map((k) => [k, 0])),
  };
}

/** Does the character's record have every counter? (false = an older save: ensureRecord fills it) */
export const hasFullRecord = (c) => !!c.record && COUNTERS.every((k) => Object.hasOwn(c.record, k));

/** Fill Stage 9 character fields (older saves). */
export function ensureRecord(c) {
  const base = initRecord(c);
  c.record = { ...base, ...(c.record ?? {}), submaps: { ...base.submaps, ...(c.record?.submaps ?? {}) } };
  c.wishes ??= 0;
  return c;
}

/** 0 = the richest, 1 = the poorest (net worth; ties share the better rank). */
function rankPct(room, c) {
  const n = room.characters.length;
  if (n < 2) return 0;
  const mine = netWorth(c);
  const above = room.characters.filter((x) => netWorth(x) > mine).length;
  return above / (n - 1);
}

/**
 * Update `character.record` counters from events[from..] (the tx's events so far). Idempotent per event range:
 * the caller passes the index already processed. @returns the new processed index
 */
export function trackRecords(room, events, from = 0) {
  const get = (id) => {
    const c = id ? charById(room, id) : null;
    if (c && !c.record) ensureRecord(c);
    return c;
  };
  const count = (id, key, n = 1) => {
    const x = get(id);
    if (x) x.record[key] = (x.record[key] ?? 0) + n;
  };
  for (let i = from; i < events.length; i++) {
    const ev = events[i];
    const c = get(ev.charId);
    switch (ev.type) {
      case 'spun':
        if (ev.value === 10) count(ev.charId, 'tens');
        break;
      case 'landed':
        if (ev.tileType === 'unlucky' || ev.tileType === 'loss') count(ev.charId, 'unluckyTiles');
        break;
      case 'gift': {
        // 선물왕 can't be farmed: real presents (a card or ≥ 10만원) to other players' characters, one a turn
        const giver = (ev.cardId || (ev.money ?? 0) >= GIFT_KING_MIN) && get(ev.fromId);
        const turnNo = room.turn?.turnNo ?? 0;
        if (!giver || ev.family || giver.record.giftTurn === turnNo) break;
        giver.record.giftTurn = turnNo;
        count(giver.id, 'gifts');
        break;
      }
      case 'dated':
        count(ev.charId, 'plays');
        break;
      case 'friendEvent':
        for (const r of ev.results ?? []) if (r.role === 'giver') count(r.charId, 'gifts');
        break;
      case 'expeditionStep': // 보물섬 탐험: every finished one is a trip
        if (ev.result !== 'found' || ev.step >= 3) count(ev.charId, 'trips'); // (the deepest find goes straight home)
        break;
      case 'duelResult':
        for (const id of [ev.charId, ev.targetId]) count(id, 'duels');
        if (ev.winnerId) count(ev.winnerId, 'duelWins');
        break;
      case 'remodelResult':
        count(ev.charId, 'remodels');
        if (ev.ticket) count(ev.charId, 'cardsUsed');
        break;
      case 'thrillResult':
        count(ev.charId, ev.success ? 'thrillWins' : 'thrillLosses');
        if (isRamen(room, ev.eventId)) count(ev.charId, 'ramen');
        break;
      case 'log': // an event tile's log line carries the event id
        if (ev.eventId && !thrilled(events, i) && isRamen(room, ev.eventId)) count(ev.charId, 'ramen');
        break;
      case 'moneyChanged': {
        if (!c) break;
        const r = c.record;
        const debt = ev.debt ?? 0;
        if (debt > 0 && !r.inDebt) {
          r.inDebt = true;
          // a loss that pushed the character into debt (a 학자금 loan is not a bankruptcy); public event flag
          if (ev.delta < 0 && ev.reason !== 'tuition') {
            r.bankruptcies += 1;
            ev.bankrupt = true;
          }
        } else if (debt <= 0) r.inDebt = false;
        r.maxDebt = Math.max(r.maxDebt, debt);
        if (ev.reason === 'salary' && ev.delta > 0) r.salarySum = (r.salarySum ?? 0) + ev.delta;
        if (ev.reason === 'gift' && ev.delta < 0 && ev.to && events[i - 1]?.type !== 'gift') count(ev.charId, 'gifts'); // 생일 선물 (a 선물 action counted above)
        if ((ev.reason === 'lotto' || ev.reason === 'kuji') && ev.delta > 0) r.luckWin += ev.delta;
        if (ev.reason === 'reversal' || ev.reason === 'island') {
          r.gambleNet += ev.delta;
          if (ev.delta > 0) r.luckWin += ev.delta;
        }
        break;
      }
      case 'submapResult':
        if (!c) break;
        if (!['leave', 'skip'].includes(ev.result)) {
          c.record.submaps[ev.submap] = (c.record.submaps[ev.submap] ?? 0) + 1;
          if (ev.submap !== 'reversal') count(ev.charId, 'trips'); // 고향 / 산사 / 제주도
        }
        if (ev.submap === 'reversal' && ev.result !== 'skip') c.record.gambles += 1;
        if (ev.submap === 'reversal' && ['lottoLose', 'horseLose', 'allInLose'].includes(ev.result)) c.record.gambleLosses += 1;
        break;
      case 'treasureWish': // 산사 보물 소원: a temple visit like the plain wish (which speaks as submapResult)
        if (!c || ev.source !== 'temple') break;
        c.record.submaps.temple = (c.record.submaps.temple ?? 0) + 1;
        count(ev.charId, 'trips');
        break;
      case 'islandResult': // 노년 역전: 한방역전섬
        if (!c || ev.result === 'retire') break;
        c.record.gambles += 1;
        if (ev.result === 'jackpot') c.record.islandJackpot += 1;
        if (!ev.win) c.record.gambleLosses += 1;
        break;
      case 'contestResult':
        if (c && ev.place === 1) c.record.contestWins += 1;
        break;
      case 'auctionResult':
        if (!c) break;
        c.record.auctions += 1;
        c.record.auctionTotal += ev.amount ?? 0;
        break;
      case 'cardUsed':
        if (!ev.auto && ev.cardId !== 'remodel_ticket') count(ev.charId, 'cardsUsed'); // (the ticket counts once a work is done)
        if (c && ev.cardKind === 'sabotage' && !ev.auto) {
          c.record.sabotage += 1;
          const t = get(ev.targetId);
          if (t) t.record.sabotaged += 1;
        }
        break;
      case 'cardBlocked': // the card was played (and is gone), only its effect was stopped
        count(ev.charId, 'cardsUsed');
        if (c) c.record.sabotage += 1;
        break;
      case 'rankUp':
        if (c) c.record.rankUps += 1;
        break;
      case 'promptResolved':
        if (c && ev.kind === 'jobTile' && ev.result === 'overtime') c.record.overtime += 1;
        if (ev.result === 'wishAll') count(ev.charId, 'gifts'); // 모두를 위한 소원
        if (c && ev.kind === 'hunt' && ev.result === 'run') {
          c.record.huntPrompts += 1;
          c.record.huntRuns += 1;
        }
        break;
      case 'huntResult':
        if (!c) break;
        c.record.huntPrompts += 1;
        if (!ev.success) c.record.huntLosses += 1;
        break;
      case 'proposed':
        if (c && !ev.success) c.record.proposeFails += 1;
        break;
      case 'met':
        if (c) c.record.partners += 1;
        break;
      case 'schoolMeet':
        for (const pr of ev.pairs ?? []) {
          const x = get(pr.charId);
          if (x) x.record.partners += 1;
        }
        break;
      case 'eraChanged':
        if (c && ADULT_ERAS.includes(ev.era)) c.record.worstRankPct = Math.max(c.record.worstRankPct, rankPct(room, c));
        break;
      default:
        break;
    }
  }
  for (const c of room.characters) {
    if (!c.record) ensureRecord(c);
    c.record.minNet = Math.min(c.record.minNet ?? netWorth(c), netWorth(c));
    c.record.maxDebt = Math.max(c.record.maxDebt, c.debt ?? 0);
  }
  return events.length;
}

/** An event with `food: 'ramen'` in the room's world (🐹 라멘왕)? */
const isRamen = (room, eventId) => !!eventId && (roomData(room).events?.events ?? []).find((e) => e.id === eventId)?.food === 'ramen';
/** Does the log line events[i] belong to an 아슬아슬 result (counted there)? */
const thrilled = (events, i) => events.some((e) => e.type === 'thrillResult' && e.charId === events[i].charId && e.eventId === events[i].eventId);

// ---------- highlights ----------

const REF_SKIP = new Set(['mc', 'mcWeight', 'mcKey', 'mcStudio', 'cutin']);

/** Scalar-only copy of an event (+ partner / child / spouse names) for `eventRef`. */
export function eventRef(ev) {
  const out = {};
  for (const [k, v] of Object.entries(ev)) {
    if (REF_SKIP.has(k)) continue;
    if (v == null || ['string', 'number', 'boolean'].includes(typeof v)) out[k] = v;
  }
  for (const k of ['partner', 'spouse', 'child']) if (ev[k]?.name) out[`${k}Name`] = ev[k].name;
  return out;
}

const nameOf = (room, id) => charById(room, id)?.name ?? '';

/**
 * Highlight candidates of one event: [{charId, score, text, amount?}] (drama score: bigger = more dramatic).
 * Room-level events (lottoDraw, houseValueChanged, holidayResult) produce one per affected character.
 */
export function highlightsOf(ev, { room, data, events, index }) {
  const big = data?.balance?.result?.highlights?.bigMoney ?? 300;
  const c = ev.charId ? charById(room, ev.charId) : null;
  const n = c?.name ?? '';
  const out = [];
  const add = (charId, score, text, amount) => out.push({ charId, score, text, ...(amount != null ? { amount } : {}) });
  switch (ev.type) {
    case 'married':
      add(ev.charId, 8, `🎉 ${josa(ev.spouse?.name ?? '', '과/와')} 단짝 동거 시작!`);
      break;
    case 'childBorn':
      if (ev.twin) add(ev.charId, [ev.child, ev.twin].some((k) => k?.talent === 'genius') ? 8 : 7, `🐣🐣 ${josa(ev.child?.name ?? '', '과/와')} ${ev.twin.name}, 두 마리를 한꺼번에 입양!`);
      else add(ev.charId, ev.child?.talent === 'genius' ? 8 : 6, `🐣 ${ev.child?.name ?? '새 식구'} 입양!${ev.child?.talent === 'genius' ? ' (천재 펫)' : ''}`);
      break;
    case 'proposed':
      if (!ev.success) add(ev.charId, 4, `💔 ${ev.partner?.name ?? ''}에게 「같이 살자!」 했다가 거절당했다`);
      break;
    case 'jobChanged': {
      const def = jobName(data, ev.jobId);
      if (ev.reason === 'hidden') add(ev.charId, 9, `🌟 숨은 직업 「${def}」 등극!`);
      else if (ev.reason === 'hire') add(ev.charId, 3, `💼 ${def} 취업`);
      break;
    }
    case 'rankUp': {
      const def = jobDefOf(data, ev.jobId);
      const top = (def?.ranks?.length ?? 1) <= ev.rank;
      add(ev.charId, top ? 7 : 3, `🎉 ${def?.name ?? ''} 「${ev.rankName ?? ''}」${top ? ' — 최고 직급!' : ' 승진'}`);
      break;
    }
    case 'hiddenJobUnlocked':
      add(ev.charId, 6, `🌟 숨은 직업 「${jobName(data, ev.jobId)}」 해금`);
      break;
    case 'injured':
      add(ev.charId, 3, '🤕 부상으로 쉬어야 했다');
      break;
    case 'treasureFound':
      add(ev.charId, ev.quiet ? 3 : 4, `${ev.about ? '✍️' : '🏺'} 보물 「${ev.name ?? treasureName(data, ev.treasureId)}」 발견`);
      break;
    case 'expeditionStep': // 보물섬: the deepest find / a bag of two or more lost
      if (ev.result === 'found' && ev.step >= 3) add(ev.charId, 6, `🏝️ 보물섬 가장 깊은 곳에서 「${ev.found?.name ?? '보물'}」 발견!`);
      else if (ev.result === 'lost' && (ev.bag?.length ?? 0) >= 2) add(ev.charId, 5, `🌊 보물섬에서 욕심부리다 보물 ${ev.bag.length}개를 몽땅 놓쳤다`);
      break;
    case 'treasureWish':
      if (ev.result === 'ok') {
        const what = ev.name ?? treasureName(data, ev.treasureId);
        add(ev.charId, 6, `🌠 소원으로 ${nameOf(room, ev.targetId)}의 「${what}」${josa(what, '을/를').slice(what.length)} 얻었다!`);
        add(ev.targetId, 5, `🌠 「${what}」${josa(what, '이/가').slice(what.length)} ${n}에게 가 버렸다…`);
      }
      break;
    case 'submapResult': {
      const amt = ev.amount ?? 0;
      if (ev.submap === 'reversal') {
        if (ev.result === 'jackpot') add(ev.charId, 10 + amt / 500, `💥 인생역전 로또 1등! +${won(ev.prize ?? amt)}`, amt);
        else if (amt > 0) add(ev.charId, 4 + amt / 300, `🏇 인생역전 대성공 +${won(amt)}`, amt);
        else if (amt < 0) add(ev.charId, 2 + -amt / 300, `🏇 인생역전 실패 ${won(amt)}`, amt);
      } else if (ev.submap === 'temple' && ev.result === 'wishOk') add(ev.charId, 4 + (ev.wishes >= 3 ? 3 : 0), `🙏 사찰 소원 성취 (${ev.wishes}번째)`);
      else if (ev.submap === 'jeju' && ev.result === 'trip') add(ev.charId, 2, '🏝️ 제주도 여행');
      else if (ev.submap === 'hometown') add(ev.charId, 1.5, ev.result === 'rest' ? '🏡 고향에서 푹 쉬었다' : '🏡 고향에 안부 인사');
      else if (ev.submap === 'temple' && ev.result === 'train') add(ev.charId, 2, '🧘 템플스테이 수련');
      break;
    }
    case 'houseBought':
      add(ev.charId, ev.lucky ? 7 : 5, `🏠 ${houseName(data, ev.houseId)} ${ev.swap ? '갈아타기' : '내 집 마련'}`, -(ev.price ?? 0));
      break;
    case 'remodelResult': {
      const d = ev.delta ?? 0;
      if (ev.outcome === 'up' && d >= 200) add(ev.charId, 5 + d / 300, `🔨 ${houseName(data, ev.houseId)} 리모델링 대성공! 집값 +${won(d)}`, d);
      else if (ev.outcome === 'down') add(ev.charId, 4, `🔨 ${houseName(data, ev.houseId)} 리모델링 실패… 집값 −${won(-d)}`, d);
      break;
    }
    // 노년 역전: 한방역전섬 대박 / 쪽박, 노년 대회 우승, 경매 대박 / 가짜
    case 'islandResult': {
      const amt = ev.amount ?? 0;
      if (ev.result === 'jackpot') add(ev.charId, 10 + amt / 500, `💥 한방역전섬 대박! ${ev.roll} 적중 ×${ev.mult} +${won(amt)}`, amt);
      else if (ev.result === 'win') add(ev.charId, 4 + amt / 300, `🏝️ 한방역전섬 적중 +${won(amt)}`, amt);
      else if (ev.result === 'bust') add(ev.charId, 8 + -amt / 500, `🌾 한방역전섬 쪽박… 전 재산 ${won(-amt)}을 잃고 빈곤 농장으로`, amt);
      else if (ev.result === 'lose' && -amt >= big / 2) add(ev.charId, 2 + -amt / 300, `🏝️ 한방역전섬에서 ${won(-amt)} 날림`, amt);
      break;
    }
    case 'contestResult':
      if (ev.place === 1) add(ev.charId, 3 + (ev.prize ?? 0) / 150, `🏆 노년 대회 「${contestThemeName(data, ev.themeId)}」 우승! +${won(ev.prize ?? 0)}`, ev.prize ?? 0);
      break;
    case 'auctionResult':
      if (ev.fake) add(ev.charId, 3, `🔨 경매에 내놓은 보물이 가짜였다…`, ev.amount ?? 0);
      else if ((ev.mult ?? 1) >= 2.2 && (ev.amount ?? 0) >= 100) add(ev.charId, 3 + (ev.amount ?? 0) / 300, `🔨 경매 대박 ×${ev.mult} +${won(ev.amount ?? 0)}`, ev.amount ?? 0);
      break;
    case 'houseValueChanged':
      for (const ch of ev.changes ?? []) {
        const d = (ch.after ?? 0) - (ch.before ?? 0);
        if (Math.abs(d) >= big / 2) add(ch.charId, 3 + Math.abs(d) / 300, `${d >= 0 ? '📈 집값 폭등' : '📉 집값 폭락'} ${d >= 0 ? '+' : ''}${won(d)}`, d);
      }
      break;
    case 'lottoDraw':
      if (ev.kuji) {
        // 세계 설정: 쿠지 뽑기 — the top prizes are moments (1등 = the big plush)
        for (const e of ev.entries ?? []) {
          const m = e.prize?.money ?? 0;
          if (e.rank === 1) add(e.charId, 6 + m / 300, `🎟️ 쿠지 1등! ${e.prize?.name ?? ''}`.trim(), m || undefined);
          else if (e.rank === 2) add(e.charId, 3 + m / 300, `🎟️ 쿠지 2등 당첨${m ? ` +${won(m)}` : ''}`, m || undefined);
        }
      } else for (const e of ev.entries ?? []) if (e.prize > 0) add(e.charId, 4 + e.prize / 300, `🎱 전국 로또 ${e.matches}개 적중! +${won(e.prize)}`, e.prize);
      break;
    case 'thrillResult': {
      // 😰 아슬아슬: only the big swings (≥ 1.5 money units of the era)
      const eraId = charById(room, ev.charId)?.era;
      const amt = ev.amount ?? 0;
      if (data?.board?.eras?.[eraId] && Math.abs(amt) >= 1.5 * unit(data, eraId)) add(ev.charId, 3, `😰 ${ev.title ?? ''} ${ev.success ? '성공!' : '아이고…'} ${amt > 0 ? '+' : '−'}${won(Math.abs(amt))}`, amt);
      break;
    }
    case 'huntResult': {
      // 세계 설정: 토벌 — a win over a legendary yokai (power 4; 7), a big win, a painful defeat
      const m = monsterDefOf(data, ev.monsterId);
      const amt = ev.amount ?? 0;
      if (ev.success && (m?.power ?? 1) >= 4) add(ev.charId, 7 + amt / 300, `⚔️ 전설의 ${m?.name ?? '요괴'} 토벌! +${won(amt)}`, amt);
      else if (ev.success && amt >= big / 2) add(ev.charId, 3 + amt / 300, `⚔️ ${m?.name ?? '요괴'} 토벌 대성공 +${won(amt)}`, amt);
      else if (ev.success && (m?.power ?? 1) >= 3) add(ev.charId, 3, `⚔️ ${m?.name ?? '요괴'} 토벌 성공`, amt);
      else if (!ev.success && ev.injured) add(ev.charId, 3, `💥 ${m?.name ?? '요괴'}에게 지고 다쳤다`, amt);
      break;
    }
    case 'weedResult':
      if (ev.action === 'exam' && ev.success && (ev.level ?? 0) >= 5) add(ev.charId, 6, '🌾 풀뽑기 1급 합격! 명인의 길');
      else if (ev.action === 'exam' && ev.success && (ev.level ?? 0) >= 3) add(ev.charId, 2.5, `🌿 풀뽑기 ${ev.grade ?? ''} 합격`);
      break;
    case 'duelResult':
      if (ev.winnerId) add(ev.winnerId, 3, `⚔️ ${josa(nameOf(room, ev.targetId), '과/와')} 한판 승부에서 이겼다! +${won(ev.prize)}`, ev.prize);
      break;
    case 'holidayResult':
      for (const r of ev.results ?? []) if (Math.abs(r.won ?? 0) >= 100) add(r.charId, 2 + Math.abs(r.won) / 200, `🎴 고스톱 ${r.won > 0 ? '대박' : '쪽박'} ${r.won > 0 ? '+' : ''}${won(r.won)}`, r.won);
      break;
    case 'friendEvent': // 친구 사건: the group photo of a trip, the most praised character
      for (const r of ev.results ?? []) {
        if (r.role === 'traveller') add(r.charId, 4, '📸 다 같이 떠난 여행, 단체 사진 찰칵!');
        else if (r.role === 'winner') add(r.charId, 4, '👏 칭찬 릴레이의 주인공으로 뽑혔다!');
      }
      break;
    case 'cardUsed':
      if (ev.cardKind === 'sabotage' && !ev.auto && ev.targetId) {
        const card = cardName(data, ev.cardId);
        add(ev.targetId, 5, `😱 ${n}의 「${card}」 뒤통수를 맞았다`);
        add(ev.charId, 3, `🗡️ ${nameOf(room, ev.targetId)}에게 「${card}」 뒤통수!`);
      }
      break;
    case 'cardBlocked':
      add(ev.targetId, 4, `⚖️ ${n}의 뒤통수를 변호사 카드로 막았다`);
      break;
    case 'promptResolved':
      if (ev.kind === 'exam' && ev.result === 'elite') add(ev.charId, 5, '📝 수능 대박, 명문대 합격!');
      else if (ev.kind === 'exam' && ev.result === 'fail') add(ev.charId, 3, '📝 수능 불합격…');
      break;
    case 'educationChanged':
      add(ev.charId, 2.5, `🎓 ${ev.education === 'elite' ? '명문대' : '대학'} 졸업`);
      break;
    case 'finished': {
      const last = ev.place === room.characters.length && room.characters.length > 2;
      add(ev.charId, ev.place === 1 ? 8 : last ? 5 : 3, `🏁 ${ev.place}등으로 골인!${ev.place === 1 ? ' 인생 급행열차' : last ? ' 느긋하게 마지막으로' : ''}`, ev.prize ?? 0);
      break;
    }
    case 'moneyChanged': {
      if (!c) break;
      const d = ev.delta ?? 0;
      // a loss that pushed the character into debt (from no debt) = 파산 위기
      if (ev.bankrupt) add(ev.charId, 7, `💸 빚더미에 앉았다 (빚 ${won(ev.debt)})`, d);
      else if (Math.abs(d) >= big && !OWN_HIGHLIGHT_REASONS.has(ev.reason)) add(ev.charId, 3 + Math.abs(d) / 300, `${d > 0 ? '💰 큰돈이 들어왔다' : '💸 큰돈이 나갔다'} ${d > 0 ? '+' : ''}${won(d)}`, d);
      break;
    }
    default:
      break;
  }
  void events;
  void index;
  return out;
}

/** moneyChanged reasons whose own event already makes the highlight (house purchase, lotto, gambling, goal…). */
const OWN_HIGHLIGHT_REASONS = new Set(['house', 'lotto', 'kuji', 'hunt', 'reversal', 'goalPrize', 'bonusSpin', 'gostop', 'island', 'contest', 'auction', 'remodel', 'duel', 'friendEvent', 'treasureComp']);

function jobDefOf(data, id) {
  if (!id) return null;
  if (id === data?.jobs?.partTime?.id) return data.jobs.partTime;
  return data?.jobs?.jobs?.find((j) => j.id === id) ?? null;
}
const jobName = (data, id) => jobDefOf(data, id)?.name ?? '';
const treasureName = (data, id) => data?.treasures?.treasures?.find((t) => t.id === id)?.name ?? '보물';
const houseName = (data, id) => data?.houses?.houses?.find((h) => h.id === id)?.name ?? '집';
const cardName = (data, id) => data?.cards?.cards?.find((k) => k.id === id)?.name ?? '카드';
const monsterDefOf = (data, id) => data?.hunts?.monsters?.find((m) => m.id === id) ?? null;
const contestThemeName = (data, id) => data?.balance?.senior?.contest?.themes?.find((t) => t.id === id)?.name ?? '노년 대회';

/**
 * Record the batch's highlights into `room.highlights` (after the presentation pass, so tone / scene / line are
 * set). Keeps the top `keep` per character by score (ties → the earlier one), stored in chronological order.
 */
export function recordHighlights(room, events, { data } = {}) {
  if (!room || !events?.length) return room?.highlights;
  const keep = data?.balance?.result?.highlights?.keep ?? 8;
  room.highlights ??= {};
  // the batch may span a turn change: count back from the room's turn number, follow turnStarted events
  let turnNo = (room.turn?.turnNo ?? 0) - events.filter((e) => e.type === 'turnStarted').length;
  events.forEach((ev, index) => {
    if (ev.type === 'turnStarted') turnNo = ev.turnNo ?? turnNo + 1;
    for (const h of highlightsOf(ev, { room, data, events, index })) {
      if (!h.charId || !charById(room, h.charId)) continue;
      const list = (room.highlights[h.charId] ??= []);
      const seq = (room.highlightSeq = (room.highlightSeq ?? 0) + 1);
      list.push({
        seq,
        turnNo,
        type: ev.type,
        text: h.text,
        tone: ev.tone ?? 'neutral',
        scene: ev.scene ?? 'none',
        emotion: ev.emotion ?? 'neutral',
        era: charById(room, h.charId)?.era ?? null,
        ...(h.amount != null ? { amount: h.amount } : {}),
        score: Math.round(h.score * 100) / 100,
        eventRef: eventRef(ev),
      });
      if (list.length > keep) {
        const drop = list.reduce((w, x, i) => (w < 0 || x.score < list[w].score || (x.score === list[w].score && x.seq > list[w].seq) ? i : w), -1);
        list.splice(drop, 1);
      }
    }
  });
  return room.highlights;
}

/** The best `n` highlights per character (by score, ties → earlier), in chronological order. */
export function topHighlights(highlights, n = 5) {
  const out = {};
  for (const [id, list] of Object.entries(highlights ?? {})) {
    out[id] = [...list]
      .sort((a, b) => b.score - a.score || a.seq - b.seq)
      .slice(0, n)
      .sort((a, b) => a.seq - b.seq);
  }
  return out;
}
