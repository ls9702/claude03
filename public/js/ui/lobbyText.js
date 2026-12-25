// Lobby / result page text helpers (pure, node-tested in test/client-lobbytext.test.js).
//   modeSummary(room, meta) → {title, badge?, extras[], eras[]}  the lobby's mode line: 「인생 전체 · 초기 자금 1,000만원 · 🎯 룰렛 실력 모드」
//                                                         + the era list 「아기 3턴 · … · 노년 🏁 40칸」 (the world has its own line)
//   lobbyGuide(room, {spectator}) → [{speaker, line, expression, pose}]  what 호야·봄이 tell the viewer to do next
//   teamRows(room, colorOf) → one panel per player + a CPU panel + spectators
//   spotRows(n, perRow) → {back, front}  how n characters stand on the lobby stage
//   inviteCode(search) / answersInvite(room, code) / withoutInvite(href)  invite links 「/?code=ABC234」
//   scrollCue({scrollLeft, scrollWidth, clientWidth}) → '' | 'left' | 'right' | 'both'  (which side of a scroller hides more)
import { cpuLevelText } from '../format.js';
import { paceBadge } from '../shared/pace.js';

/** The room code of an invite link (`location.search`), cleaned like the code boxes; null without a whole one. */
export function inviteCode(search) {
  const code = (new URLSearchParams(search ?? '').get('code') ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  return code.length === 6 ? code : null;
}
/** May the browser go straight back into `room` (the one it remembers)? Not when an invite link asks for another room. */
export const answersInvite = (room, code) => !!room && (!code || room.code === code);
/** The same address without the invite (it did its job once a room is open: a refresh must keep THAT room). Null = nothing to drop. */
export function withoutInvite(href) {
  const url = new URL(href);
  if (!url.searchParams.has('code')) return null;
  url.searchParams.delete('code');
  return url.pathname + url.search + url.hash;
}

/**
 * @param {object} room  lobby room view (config.mode / eraTurns / finalLength / startingMoney / rouletteMode)
 * @param {object} meta  /api/meta (eras.modes, eras.eras)
 */
export function modeSummary(room, meta) {
  const cfg = room?.config ?? {};
  const eras = meta?.eras;
  const mode = eras?.modes?.[cfg.mode];
  const extras = [];
  const badge = paceBadge(room, meta); // ⚡ 빠른 인생
  const pace = badge ? { badge } : {};
  if (Number.isFinite(cfg.startingMoney)) extras.push(`초기 자금 ${cfg.startingMoney.toLocaleString('ko-KR')}만원`);
  if (cfg.rouletteMode === 'skill') extras.push('🎯 룰렛 실력 모드');
  // CPU 난이도 — when CPUs may join (「CPU 허용」) or already did
  if (cfg.allowCpu || room?.characters?.some((c) => c?.ownerId === 'cpu')) extras.push(cpuLevelText(room, meta, { short: true }));
  if (!mode) return { title: String(cfg.mode ?? ''), extras, eras: [], ...pace };
  // loop maps: turns per era; the final 노년 era of lifetime / adult mode is a goal race of `finalLength` tiles
  const list = mode.eras.map((id, i) => {
    const era = eras.eras?.find((e) => e.id === id);
    const name = era?.name ?? id;
    const race = i === mode.eras.length - 1 && id === 'senior' && Number.isInteger(cfg.finalLength);
    return race ? `${name} 🏁 ${cfg.finalLength}칸` : `${name} ${cfg.eraTurns?.[id] ?? '-'}턴`;
  });
  return { title: mode.name, extras, eras: list, ...pace };
}

/** Which edge of a horizontal scroller still hides content (for an edge fade). */
export function scrollCue({ scrollLeft = 0, scrollWidth = 0, clientWidth = 0 } = {}) {
  if (scrollWidth - clientWidth <= 1) return '';
  const left = scrollLeft > 1;
  const right = scrollLeft + clientWidth < scrollWidth - 1;
  return left && right ? 'both' : left ? 'left' : right ? 'right' : '';
}

const MIN_CHARACTERS = 2;
const josaI = (name) => {
  const code = [...String(name)].at(-1)?.codePointAt(0) ?? 0;
  return code >= 0xac00 && code <= 0xd7a3 && (code - 0xac00) % 28 === 0 ? '가' : '이';
};

/**
 * What the viewer should do next, said by the MCs (호야 ~멍! / 봄이 short 존댓말). Order: make a character → 준비 → wait → on air.
 * @returns {{speaker: 'hoya'|'bomi', line: string, expression: string, pose: string}[]}
 */
export function lobbyGuide(room, { spectator = room?.me?.role === 'spectator' } = {}) {
  const say = (speaker, line, expression = 'neutral', pose = 'idle') => ({ speaker, line, expression, pose });
  const chars = room?.characters ?? [];
  const players = (room?.players ?? []).filter((p) => p.role !== 'spectator');
  const mine = chars.filter((c) => c.isMe);
  const max = room?.config?.maxCharacters ?? 8;
  const waiting = players.filter((p) => !p.ready && chars.some((c) => c.ownerId === p.id));
  const empty = players.filter((p) => !chars.some((c) => c.ownerId === p.id));
  const few = chars.length < MIN_CHARACTERS;
  const onAir = [
    say('hoya', '모두 준비됐다멍! 관리자가 시작 버튼을 누르면 바로 온에어다멍!', 'joy', 'clap'),
    say('bomi', '카메라 돌아갑니다. 마지막으로 옷매무새를 확인해 주십시오.', 'proud'),
  ];
  if (spectator) {
    if (!waiting.length && !few) return onAir;
    return [
      say('hoya', '관전석에 온 걸 환영한다멍! 게임이 시작되면 말판이 크게 나온다멍!', 'joy', 'wave'),
      say('bomi', '응원 도장은 아래에서 언제든 보낼 수 있습니다.', 'neutral', 'mic'),
    ];
  }
  if (!mine.length) {
    if (chars.length >= max) return [say('bomi', `자리가 모두 찼습니다. (${max}명) 캐릭터를 지우거나 관전으로 들어와 주십시오.`, 'neutral')];
    return [
      say('hoya', '먼저 오늘의 주인공을 만들어라멍! 여러 명을 조종해도 된다멍!', 'joy', 'wave'),
      say('bomi', '「캐릭터 만들기」를 누르면 됩니다. 소품까지 골라 주십시오.', 'neutral', 'mic'),
    ];
  }
  if (!room?.me?.ready) {
    return [
      say('hoya', mine.length > 1 ? `${mine.length}명 다 멋지다멍! 준비가 끝났으면 「준비 완료」를 눌러라멍!` : `「${mine[0].name}」, 잘 어울린다멍! 준비가 끝났으면 「준비 완료」를 눌러라멍!`, 'joy', 'clap'),
      say('bomi', '캐릭터를 누르면 다시 꾸밀 수 있습니다.', 'neutral'),
    ];
  }
  if (few) return [say('bomi', `캐릭터가 ${MIN_CHARACTERS}명 이상 있어야 방송을 시작할 수 있습니다.`, 'neutral', 'mic'), say('hoya', '친구를 부르거나 캐릭터를 하나 더 만들어라멍!', 'joy')];
  if (waiting.length) {
    const who = waiting.map((p) => p.name);
    const text = who.length > 2 ? `${who[0]} 님 외 ${who.length - 1}명` : who.map((n) => `${n} 님`).join(', ');
    return [say('bomi', `${text}의 준비를 기다리는 중입니다.`, 'neutral'), say('hoya', '두근두근하다멍! 조금만 기다려라멍!', 'joy')];
  }
  if (empty.length) {
    const n = empty[0].name;
    return [say('hoya', empty.length > 1 ? `아직 캐릭터를 안 만든 사람이 ${empty.length}명 있다멍!` : `${n}${josaI(n)} 아직 캐릭터를 안 만들었다멍!`, 'surprise'), ...onAir.slice(1)];
  }
  return onAir;
}

/**
 * Lobby side panels: one per player (team colour = its first character's), then the CPUs, then the spectators.
 * @param {(charId: string) => {main: string}} colorOf
 */
export function teamRows(room, colorOf = () => null) {
  const chars = room?.characters ?? [];
  const teams = (room?.players ?? [])
    .filter((p) => p.role !== 'spectator')
    .map((p, i) => {
      const own = chars.filter((c) => c.ownerId === p.id);
      return { kind: 'player', id: p.id, no: i + 1, name: p.name, isMe: !!p.isMe, connected: !!p.connected, ready: !!p.ready, characters: own, color: own.length ? colorOf(own[0].id) : null };
    });
  const cpus = chars.filter((c) => c.ownerId === 'cpu');
  if (cpus.length) teams.push({ kind: 'cpu', id: 'cpu', name: 'CPU', characters: cpus, ready: true, color: colorOf(cpus[0].id) });
  const watch = (room?.players ?? []).filter((p) => p.role === 'spectator');
  if (watch.length) teams.push({ kind: 'spectators', id: 'spectators', names: watch.map((p) => ({ name: p.name, isMe: !!p.isMe })), characters: [] });
  return teams;
}

/** Rows of the lobby stage: up to `perRow` stand in one row, more → a back row (the smaller half) and a front row. */
export function spotRows(n, perRow = 5) {
  const k = Math.max(0, Math.floor(n) || 0);
  if (k <= perRow) return { back: 0, front: k };
  const back = Math.floor(k / 2);
  return { back, front: k - back };
}
