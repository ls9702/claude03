// Board tiles in words (pure, no imports; test/client-tiles.test.js): which look a tile has, what it is called, what happens there.
// The families like the original game: ⭐ 별 칸 (yellow) · 🌟 큰 별 칸 (orange) · 🌠 왕별 칸 (red) · 💗 하트 (soft pink) · 💖 왕하트 (hot pink) ·
// 😰 아슬아슬 (lilac) · 💀 운없음 (dark purple); red STOP plates; every other place = a turquoise picture tile.
//
//   tileKey({type: 'star', grade: 2}) → 'star:2'      also tileKey('star', 2), tileKey('star:2'), tileKey(landedEvent) (tileType, grade)
//   tileLook('money') → 'star:2'                      boards saved before the families: money = 큰 별, loss = 운없음, event = 아슬아슬
//   tileInfo(tile, meta) → {key, type, grade, look, family, name, title, icon, color, what}
//   landShow(landedEvent) → {tone, burst, n, power, mood, confetti, sfx}: light, particles and sound of a landing, by family and grade
//   tileLegend(era, meta) → the looks of a map in a fixed order (families first)

/** Tile types of boards from before the families → the look they get now. */
export const LEGACY_LOOK = Object.freeze({ money: 'star:2', loss: 'unlucky', event: 'thrill' });
/** Types with grades (a missing grade is the smallest one). */
const GRADED = new Set(['star', 'heart']);

/** Key of a tile / landing / type: `type`, with `:grade` on graded types. */
export function tileKey(t, grade = null) {
  const obj = t && typeof t === 'object';
  const raw = String((obj ? t.tileType ?? t.type : t) ?? '');
  const [type, own] = raw.split(':');
  if (!GRADED.has(type)) return type;
  const g = Math.round(Number(own ?? (obj ? t.grade : null) ?? grade ?? 1)) || 1;
  return `${type}:${Math.max(1, Math.min(type === 'star' ? 3 : 2, g))}`;
}
/** Key of the picture a tile is drawn with (old types borrow the look of a new family). */
export const tileLook = (t, grade = null) => {
  const key = tileKey(t, grade);
  return LEGACY_LOOK[key] ?? key;
};

const STOPS = new Set(['salary', 'stop', 'island']);
/** 'star' | 'heart' | 'thrill' | 'unlucky' | 'stop' | 'start' | 'goal' | 'merge' | 'place' */
export function tileFamily(t, grade = null) {
  const type = tileLook(t, grade).split(':')[0];
  return ['star', 'heart', 'thrill', 'unlucky', 'start', 'goal', 'merge'].includes(type) ? type : STOPS.has(type) ? 'stop' : 'place';
}

/** Names / icons while `/api/meta` is not there (its board.tileTypes wins). */
const FALLBACK = {
  'star:1': ['별 칸', '⭐', '#ffe27a'], 'star:2': ['큰 별 칸', '🌟', '#ff9f3d'], 'star:3': ['왕별 칸', '🌠', '#ff5a36'],
  'heart:1': ['하트', '💗', '#ff9ec4'], 'heart:2': ['왕하트', '💖', '#ff3f8e'], thrill: ['아슬아슬', '😰', '#c9a7f0'], unlucky: ['운없음', '💀', '#4b2a63'],
};
/** Board names that say more than the type's own name. */
const NAMES = { stop: ['갈림길', '🪧'], merge: ['합류', '🌈'], goal: ['골인', '🏁'] };
/** What happens there: one short line. */
const WHAT = {
  'star:1': '작은 행운! 돈이 조금 들어오거나 좋은 일이 생겨요',
  'star:2': '큰 행운! 돈이 더 많이 들어와요',
  'star:3': '가장 큰 행운! 한 번에 많이 벌 수 있어요',
  'heart:1': '새 친구를 만나거나 단짝과 더 친해져요',
  'heart:2': '하트가 두 배! 만남도 나들이도 더 특별해요',
  thrill: '잘되면 대박, 안되면 앗! 능력치가 높으면 유리해요',
  unlucky: '돈이 나가거나 곤란한 일이 생겨요',
  start: '한 바퀴가 시작되는 곳이에요',
  salary: '누구나 멈춰서 월급을 받아요',
  stop: '누구나 멈춰서 세 갈래 길 중 하나를 골라요',
  island: '누구나 멈춰서 큰 승부를 걸지 정해요',
  goal: '먼저 들어올수록 상금이 커요',
  merge: '세 갈래 길이 다시 만나는 곳이에요',
  pass: '소원을 빌거나 찬스를 골라요. 딱 멈추면 더 좋아요',
  job: '승진에 도전하거나 일을 바꿀 수 있어요',
  habit: '습관을 하나 골라 능력치를 키워요',
  card: '카드를 한 장 받아요',
  shop: '카드와 아이템을 살 수 있어요',
  treasure: '보물을 찾아요. 진짜 값은 마지막에 알 수 있어요',
  house: '집을 사거나 고칠 수 있어요',
  hometown: '가족을 만나거나 푹 쉬어 가요',
  temple: '수련하거나 소원을 빌어요',
  jeju: '여행이나 보물섬 탐험을 떠나요',
  reversal: '복권과 경마로 역전을 노려요',
  contest: '대회에 나가 상금을 노려요',
  auction: '가진 물건을 팔아 목돈을 만들어요',
  hunt: '요괴를 만나요. 이기면 보상을 받아요',
  weed: '풀을 뽑아 돈을 벌거나 검정 시험을 봐요',
};

/** Everything a legend, a tile card or a landing chip says about a tile. `t` = tile, `landed` event, type or key. */
export function tileInfo(t, meta = null) {
  const key = tileKey(t);
  const look = tileLook(t);
  // a tile of an old board is called what it looks like now
  const [type, grade] = look.split(':');
  const def = meta?.board?.tileTypes?.[type] ?? null;
  const g = grade ? def?.grades?.[grade] ?? null : null;
  const fb = FALLBACK[look] ?? null;
  const [own, ownIcon] = NAMES[type] ?? [];
  const name = own ?? g?.name ?? (fb && !def?.name ? fb[0] : grade && fb ? fb[0] : def?.name) ?? '칸';
  return { key, type, grade: grade ? Number(grade) : null, look, family: tileFamily(look), name, title: name, icon: ownIcon ?? g?.icon ?? def?.icon ?? fb?.[1] ?? '', color: g?.color ?? (grade && fb ? fb[2] : def?.color) ?? fb?.[2] ?? null, what: WHAT[look] ?? WHAT[type] ?? '' };
}

const ORDER = ['star:1', 'star:2', 'star:3', 'heart:1', 'heart:2', 'thrill', 'unlucky', 'salary', 'stop', 'island', 'pass'];
/** Looks on one map ({tiles, routes?}), families and STOP plates first, then the places in board order. */
export function tileLegend(era, meta = null, { places = false } = {}) {
  const seen = new Set();
  for (const t of [...(era?.tiles ?? []), ...Object.values(era?.routes ?? {}).flatMap((r) => r.tiles ?? [])]) seen.add(tileLook(t));
  const rest = places ? [...seen].filter((k) => !ORDER.includes(k) && !['start', 'goal', 'merge'].includes(k)) : [];
  return [...ORDER.filter((k) => seen.has(k)), ...rest].map((k) => tileInfo(k, meta));
}

/** Landing light, burst and sound by look: `tone` = colour of the light, `burst` = particle kind, `n` = how many (0–1 of a big show),
 *  `power` 1–3 = how big the light is (3 = with the tall beam), `mood` = the face of the piece, `sfx` = landing sound. */
const LAND = {
  'star:1': { tone: '#ffd028', burst: 'star', n: 0.3, power: 1, sfx: 'land_good' },
  'star:2': { tone: '#ff9f3d', burst: 'star', n: 0.6, power: 2, sfx: 'land_good' },
  'star:3': { tone: '#ff3d1f', burst: 'star', n: 1, power: 3, confetti: true, sfx: 'land_great' },
  'heart:1': { tone: '#ff9ec4', burst: 'heart', n: 0.4, power: 1, sfx: 'land_love' },
  'heart:2': { tone: '#ff3f8e', burst: 'heart', n: 1, power: 3, sfx: 'land_love' },
  thrill: { tone: '#b48bf0', burst: 'spark', n: 0.6, power: 2, mood: 'sweat', sfx: 'land_detour' },
  unlucky: { tone: '#6a3fa0', burst: 'gloom', n: 0.5, power: 1, mood: 'cry', sfx: 'land_bad' },
  salary: { tone: '#ff3b30', burst: 'coin', n: 0.7, power: 3, sfx: 'land_payday' },
  goal: { tone: '#ffd400', burst: 'confetti', n: 1, power: 3, sfx: 'land_stop' },
  stop: { tone: '#ff3b30', burst: null, n: 0, power: 2, sfx: 'land_stop' },
  island: { tone: '#ff3b30', burst: null, n: 0, power: 3, sfx: 'land_stop' },
  treasure: { burst: 'coin', n: 0.6, power: 3, sfx: 'land_great' },
};
const LAND_PLACE = { tone: '#17d3e6', burst: 'spark', n: 0.35, power: 1, mood: null, confetti: false, sfx: null };
/** How a landing on a tile / `landed` event shows (sfx null = the sound of the tile type itself). */
export const landShow = (t) => ({ ...LAND_PLACE, ...(LAND[tileLook(t)] ?? {}) });
/** Does the board greet this landing with the tile's name chip? Not where a cut-in says it, nor on the start / the way back together (nothing
 *  happens there); `stops` = the STOP plates too (the 3D board has its own words for them when the piece halts). */
export const landChip = (e, { stops = false } = {}) => !!e && !e.cutin && !['start', 'merge', 'goal'].includes(tileFamily(e)) && (stops || (tileFamily(e) !== 'stop' && tileKey(e) !== 'pass'));
