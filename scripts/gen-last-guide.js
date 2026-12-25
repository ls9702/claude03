// Request file for every picture that is still missing in the 🐹 world, packed into as few pictures as possible (user: 「디자인에셋
// 최대한 한두장안에 나오도록」): 9 + 9 backgrounds and 42 + 42 small icons (cards, items, jobs, treasures) → docs/asset-requests/
// last-pictures.md + .json. The importer cuts `scenes-1|2.png` (panels between magenta bars) and `icons-1|2.png` (one drawing per cell)
// in the order of these lists. Cell ids are manifest ids. Usage: node scripts/gen-last-guide.js [--out dir]
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Cut-in backgrounds, 3×3 panels per picture. */
export const SCENE_SHEETS = [
  {
    name: 'scenes-1',
    title: '배경 9장 (자연 · 나들이)',
    grid: [3, 3],
    aspect: '16:9',
    cells: [
      { id: 'bg-hometown', label: '고향 시골집', look: 'the front yard of a small country house with a low tiled roof and a wooden porch, brown clay jars, a persimmon tree, hills behind' },
      { id: 'bg-temple', label: '산사', look: 'a quiet mountain temple yard with a small stone pagoda, a bronze bell under a roof, pine trees and morning mist' },
      { id: 'bg-jeju', label: '제주도', look: 'a seaside path with a low black stone wall, a field of yellow flowers, blue sea and one round green mountain' },
      { id: 'bg-house', label: '우리 집', look: 'a sunny cosy living room: a sofa, a round rug, a window with curtains, a plant and picture frames without pictures' },
      { id: 'bg-holiday', label: '명절', look: 'a warm Korean living room on a holiday: a low wooden table full of rice cakes, fruit and little side dishes, a folding screen with simple flowers behind it, round colourful cushions, no people' },
      { id: 'bg-island', label: '한방역전섬', look: 'a bright tropical beach at noon with palm trees, colourful flags and light bulbs on strings, turquoise water, confetti in the air' },
      { id: 'bg-farm', label: '빈곤 농장', look: 'a small poor vegetable field with a crooked wooden fence, a patched shed, one scarecrow hat on a pole, soft evening light, funny and warm' },
      { id: 'bg-hunt-forest', label: '토벌 숲', look: 'a deep soft-green forest at dusk with big round trees, a narrow path, mushrooms and a little mist, slightly spooky but cute' },
      { id: 'bg-weed-field', label: '풀밭', look: 'a wide meadow full of tufts of weeds, a woven basket, a small wooden sign without letters, blue sky with round clouds' },
    ],
  },
  {
    name: 'scenes-2',
    title: '배경 9장 (가게 · 실내)',
    grid: [3, 3],
    aspect: '16:9',
    cells: [
      { id: 'bg-casino', label: '인생역전', look: 'the inside of a cheerful lucky-draw hall: big round light bulbs, rows of colourful slot machines, a red carpet, stars' },
      { id: 'bg-auction', label: '경매장', look: 'a small flea-market auction tent: a wooden stage with a table and a hammer block, old vases, boxes and frames at the sides' },
      { id: 'bg-kuji', label: '쿠지 가게', look: 'a lucky ticket shop: a counter with a big raffle box, shelves full of plush prizes and wrapped boxes, bright and tidy' },
      { id: 'bg-ramen-shop', label: '라멘 가게', look: 'a tiny noodle shop counter with wooden stools, big steaming pots behind the counter, a plain red cloth curtain without letters' },
      { id: 'bg-workshop', label: '갑옷씨 공방', look: 'a cosy workshop: a workbench with a small hammer, shelves with grey helmets, wooden shields and tools, a warm lamp' },
      { id: 'bg-sento', label: '목욕탕', look: 'a bath house with a big blue tiled bath, steam, wooden buckets and folded towels, a calm painted hill on the wall' },
      { id: 'bg-bookstore', label: '고서점', look: 'an old second-hand bookshop with tall full bookshelves, a ladder, piles of books, warm light from one window' },
      { id: 'bg-cafe', label: '카페', look: 'a small bright café with a counter, a coffee machine, a cake display, round tables and a big window with plants' },
      { id: 'bg-nursery', label: '아기방 (아기 시대)', look: 'a soft pastel baby room: a small wooden cradle, building blocks, a mobile with stars and clouds, a round rug' },
    ],
  },
];

/** Small pictures, 6 columns × 7 rows per picture. */
export const ICON_SHEETS = [
  {
    name: 'icons-1',
    title: '카드 31장 · 아이템 8개 · 칸 3개',
    grid: [6, 7],
    aspect: '3:4',
    cells: [
      { id: 'card-study-chiikawa', label: '밤샘 공부', look: 'an open blue book under a small lit desk lamp' },
      { id: 'card-insider-chiikawa', label: '노래 연습', look: 'a pink microphone with two music notes' },
      { id: 'card-energy-chiikawa', label: '푸딩 파워', look: 'a yellow custard pudding with caramel top and a cherry' },
      { id: 'card-taxi-chiikawa', label: '우사기 점프', look: 'a cream-yellow rabbit with long ears jumping high with both arms up and a wide open mouth' },
      { id: 'card-pledge-chiikawa', label: '후원 모금', look: 'an open guitar case with gold coins and a paper heart inside' },
      { id: 'card-bonus', label: '보수 봉투', look: 'a pink envelope with a heart seal and three coins peeking out' },
      { id: 'card-insurance-chiikawa', label: '갑옷씨 보증서', look: 'a rolled paper with a red ribbon in front of a round blue shield' },
      { id: 'card-amulet-chiikawa', label: '수호 부적', look: 'a small red cloth charm pouch with a white star and a gold string' },
      { id: 'card-lotto-chiikawa', label: '쿠지 응모권', look: 'two green raffle tickets with a yellow star on each' },
      { id: 'card-coupon-chiikawa', label: '상점 할인권', look: 'an orange price tag on a string with a pair of small scissors' },
      { id: 'card-lawyer-chiikawa', label: '사스마타 방어', look: 'a long blue pole with a U-shaped fork at the top in front of a round wooden shield' },
      { id: 'card-cut-line-chiikawa', label: '함정 파기', look: 'a round hole in a patch of grass with a small red shovel beside it' },
      { id: 'card-noise-chiikawa', label: '「우라!」 고함', look: 'a yellow megaphone with three loud zigzag lines' },
      { id: 'card-tax-audit-chiikawa', label: '나쁜 녀석 습격', look: 'a small dark-purple imp running away with a brown money bag' },
      { id: 'card-complaint-chiikawa', label: '일거리 뺏기', look: 'a broom and a woven basket with a red cross-shaped patch' },
      { id: 'card-gossip', label: '소문내기', look: 'two small speech bubbles, one pink and one blue, with tiny open mouths' },
      { id: 'card-marriage-luck', label: '단짝운◎', look: 'two pink hearts holding hands' },
      { id: 'card-popular', label: '인기 폭발◎', look: 'a golden star with three small pink hearts bursting out of it' },
      { id: 'card-research', label: '연구열심', look: 'a white microscope beside a green flask' },
      { id: 'card-charisma', label: '카리스마◎', look: 'a silver stage microphone wearing a small golden crown' },
      { id: 'card-tongue', label: '절대미각', look: 'a wooden spoon over a small steaming orange pot' },
      { id: 'card-iron-body', label: '강철 체력', look: 'a strong bent white arm with a big round muscle and one plaster' },
      { id: 'card-health-charm', label: '건강기원 부적', look: 'a green cloth charm pouch with a white cross and a gold string' },
      { id: 'card-salary-charm', label: '보수 부적', look: 'a yellow cloth charm pouch with a gold coin on it and a red string' },
      { id: 'card-merit', label: '공적 카드', look: 'a gold medal on a red ribbon' },
      { id: 'card-big-roll', label: '큰 수 카드', look: 'a rainbow roulette wheel with a big red arrow pointing up' },
      { id: 'card-small-roll', label: '작은 수 카드', look: 'a rainbow roulette wheel with a small blue arrow pointing down' },
      { id: 'card-exact-roll', label: '딱 그 칸', look: 'a round red and white target with one arrow exactly in the centre' },
      { id: 'card-payday-rush', label: '월급날 직행', look: 'a yellow pay envelope with two little wings flying fast' },
      { id: 'card-injury', label: '부상', look: 'a roll of white bandage and two crossed plasters' },
      { id: 'card-remodel-ticket', label: '리모델링 이용권', look: 'a light-blue ticket with a little house on it, a hammer and a paint roller crossed in front' },
      { id: 'item-car-chiikawa', label: '씽씽 킥보드', look: 'a mint-green kick scooter' },
      { id: 'item-laptop-chiikawa', label: '고서점 책 꾸러미', look: 'three old books tied together with a string' },
      { id: 'item-gym-pass-chiikawa', label: '사스마타', look: 'a long wooden pole with a big blue U-shaped fork at the top, lying diagonally' },
      { id: 'item-designer-bag-chiikawa', label: '포셰트', look: 'a round pink shoulder bag with a bow and a long strap' },
      { id: 'item-lucky-cat-chiikawa', label: '네잎클로버', look: 'one big bright-green four-leaf clover' },
      { id: 'item-massage-chair-chiikawa', label: '목욕탕 회수권', look: 'a wooden bath bucket with a folded towel and two blue tickets' },
      { id: 'item-armor', label: '갑옷', look: 'a grey knight helmet and breastplate' },
      { id: 'item-guitar', label: '하치와레표 기타', look: 'a small brown acoustic guitar with a blue strap' },
      { id: 'icon-start', label: '출발 칸', look: 'a red flag with a white star on a short pole in a tuft of grass' },
      { id: 'icon-event', label: '이벤트 칸', look: 'a yellow gift box with a red ribbon, its lid jumping open' },
      { id: 'icon-merge', label: '합류 칸', look: 'two short paths, one pink and one blue, joining into one yellow path' },
    ],
  },
  {
    name: 'icons-2',
    title: '직업 19개 · 보물 23개',
    grid: [6, 7],
    aspect: '3:4',
    cells: [
      { id: 'icon-job-weeder', label: '풀뽑기 일꾼', look: 'a tuft of green weeds with roots beside a woven basket' },
      { id: 'icon-job-hunter', label: '토벌대', look: 'a blue U-shaped fork pole crossed with a wooden sword' },
      { id: 'icon-job-ramen', label: '라멘 가게', look: 'a red bowl of ramen with a mountain of bean sprouts and chopsticks' },
      { id: 'icon-job-workshop', label: '갑옷씨 공방', look: 'a hammer resting on a grey helmet' },
      { id: 'icon-job-bookstore', label: '고서점 직원', look: 'a stack of three old books with a magnifying glass' },
      { id: 'icon-job-busker', label: '길거리 가수', look: 'a guitar with a hat full of coins beside it' },
      { id: 'icon-job-pancake', label: '팬케이크 가게', look: 'three thick pancakes with butter and syrup' },
      { id: 'icon-job-photographer', label: '사진사', look: 'a brown camera with a big round lens' },
      { id: 'icon-job-sento', label: '목욕탕지기', look: 'a wooden bath bucket with three wavy steam lines' },
      { id: 'icon-job-delivery', label: '배달부', look: 'a brown parcel box with two little wings' },
      { id: 'icon-job-fisher', label: '섬 낚시꾼', look: 'a fishing rod with a big blue fish' },
      { id: 'icon-job-cafe', label: '카페 점원', look: 'a white coffee cup with a heart in the foam' },
      { id: 'icon-job-parttime', label: '갑옷씨네 노동', look: 'a yellow work helmet with a pair of white gloves' },
      { id: 'icon-job-legend-hunter', label: '전설의 토벌자', look: 'a golden sword in front of a red round shield with a star' },
      { id: 'icon-job-weed-sage', label: '풀뽑기 1급 명인', look: 'a golden bundle of grass with a blue winner ribbon' },
      { id: 'icon-job-ramen-owner', label: '「郎」 2호점 사장', look: 'a red bowl of ramen wearing a golden crown' },
      { id: 'icon-job-armor-san', label: '갑옷씨', look: 'a full grey knight helmet with a red feather' },
      { id: 'icon-job-landlord', label: '건물주', look: 'a ring with three golden keys in front of a small building' },
      { id: 'icon-job-mountain-spirit', label: '산신령', look: 'a curly wooden staff with a green leaf in front of a small mountain with a cloud' },
      { id: 'treasure-celadon-chiikawa', label: '고대 항아리', look: 'an old brown clay jar with one crack and a bit of moss' },
      { id: 'treasure-white-porcelain-chiikawa', label: '갑옷씨의 은잔', look: 'a shiny silver goblet' },
      { id: 'treasure-old-coin', label: '오래된 동전', look: 'three old bronze coins with square holes on a red string' },
      { id: 'treasure-idol-goods-chiikawa', label: '레어 스티커', look: 'a sheet of shiny stickers: a star, a heart and a flower' },
      { id: 'treasure-dino-fossil-chiikawa', label: '요괴 화석', look: 'a grey rock with the white skeleton of a tiny horned creature' },
      { id: 'treasure-gold-toad-chiikawa', label: '황금 밤', look: 'one golden chestnut with a white shine' },
      { id: 'treasure-stamp-chiikawa', label: '네잎클로버 책갈피', look: 'a white bookmark with a pressed four-leaf clover and a red ribbon' },
      { id: 'treasure-lp-record-chiikawa', label: '낡은 기타 줄', look: 'a rolled-up guitar string with an orange guitar pick' },
      { id: 'treasure-sneakers-chiikawa', label: '랏코의 운동화', look: 'a pair of brown running shoes with white laces' },
      { id: 'treasure-fake-painting', label: '가짜 명화', look: 'a golden picture frame with a childish drawing of a sunflower' },
      { id: 'treasure-antique-clock', label: '골동품 시계', look: 'a round wooden table clock with a small bell on top and no numbers' },
      { id: 'treasure-calligraphy-chiikawa', label: '고서점 희귀본', look: 'one thick red leather book with golden corners' },
      { id: 'treasure-meteorite', label: '별똥별 조각', look: 'a dark rock with glowing yellow cracks and a small star tail' },
      { id: 'treasure-ginseng-chiikawa', label: '거대 버섯', look: 'one huge red mushroom with white dots' },
      { id: 'treasure-retro-console-chiikawa', label: '옛날 장난감', look: 'a red yo-yo and a wooden spinning top' },
      { id: 'treasure-first-edition-chiikawa', label: '초판 그림책', look: 'a light-blue picture book with a white bear on the cover, no letters' },
      { id: 'treasure-black-pearl-chiikawa', label: '진주 조개', look: 'an open pink shell with a big white pearl' },
      { id: 'treasure-vintage-camera', label: '빈티지 카메라', look: 'an old folding camera with black bellows' },
      { id: 'treasure-signed-ball-chiikawa', label: '푸딩 왕관', look: 'a golden crown with a small custard pudding on top' },
      { id: 'treasure-amber-chiikawa', label: '바다 유리', look: 'three smooth pieces of sea glass: green, blue and white' },
      { id: 'treasure-gold-crown-chiikawa', label: '전설의 사스마타', look: 'a golden pole with a golden U-shaped fork and a red ribbon' },
      { id: 'treasure-treasure-map', label: '보물 지도', look: 'an old rolled map with a dotted line and a red cross' },
      { id: 'treasure-kuji-plush', label: '커다란 치이카와 인형', look: 'a big white round plush bear with a pink bow and a paper tag' },
    ],
  },
];
/** Icon sheets are cut like the board sheets (one item per cell). */
export const LAST_SHEETS = [...SCENE_SHEETS, ...ICON_SHEETS];

const NUM = { 3: 'three', 6: 'six', 7: 'seven', 9: 'nine', 42: 'forty-two' };

export function lastPrompt(s) {
  const [cols, rows] = s.grid;
  const n = s.cells.length;
  if (s.name.startsWith('scenes')) {
    return [
      'The attached picture shows a cartoon character. Use it ONLY as the reference for the drawing style. Do not draw that character or any other person, animal or creature.',
      `Create ONE image that is a sheet of ${NUM[n]} separate background pictures for a cosy game: ${NUM[cols]} columns and ${NUM[rows]} rows, all exactly the same size, each one 16:9. Between them and around them runs a straight bar of flat pure magenta (#FF00FF) of the same width everywhere (about 1.5 % of the image width). The pictures end sharply at the bars.`,
      'Style: like the attached picture: soft dark outlines, flat soft pastel colours, very little shading, round friendly shapes, like a page of a picture book. A little paler and calmer than a character, because characters will stand in front of it. Eye level, the lower third is free ground or floor, the important things stand at the left and right edges and in the back.',
      'From left to right, top to bottom:',
      ...s.cells.map((c, i) => `${i + 1}. ${c.look}`),
      `No text, no letters, no numbers, no people, no animals. Format ${s.aspect}, highest resolution available (4K).`,
    ].join('\n');
  }
  const lines = [];
  for (let r = 0; r < rows; r++) lines.push(`Row ${r + 1}: ${s.cells.slice(r * cols, r * cols + cols).map((c, i) => `(${r * cols + i + 1}) ${c.look}`).join('; ')}.`);
  return [
    'The attached picture shows a cartoon character. Use it ONLY as the reference for the drawing style. Do not draw that character, no people and no hands.',
    `Create ONE image: a sheet of exactly ${NUM[n]} small separate pictures in ${NUM[cols]} columns and ${NUM[rows]} rows, equal cells, one drawing in the middle of each cell, wide empty space between them. Keep the order exactly, leave nothing out, repeat nothing.`,
    'Style: exactly like the attached picture. One bold, even, very dark outline with the same thickness everywhere, flat soft colours, no gradients, no shading, at most one small white shine spot. Very simple, round and cute shapes with few details, readable at the size of a stamp. All about the same size (70 % of the cell).',
    ...lines,
    `Background: one flat solid pure magenta (#FF00FF) everywhere. No floor, no shadow, no frame, no lines between the cells, no numbers, no text. Format ${s.aspect} (portrait), highest resolution available (4K).`,
  ].join('\n');
}

const table = (s) => {
  const [cols] = s.grid;
  const out = [];
  for (let i = 0; i < s.cells.length; i += cols) out.push(`| ${s.cells.slice(i, i + cols).map((c, j) => `${i + j + 1}. ${c.label}`).join(' | ')} |`);
  return [`|${'   |'.repeat(cols)}`, `|${'---|'.repeat(cols)}`, ...out].join('\n');
};

export function buildMarkdown() {
  const total = LAST_SHEETS.reduce((n, s) => n + s.cells.length, 0);
  return `# 남은 그림 전부 — ${LAST_SHEETS.length}장으로 끝내기 (Gemini / ChatGPT용)

치이카와 모드에서 아직 그림이 없는 것 ${total}개를 **${LAST_SHEETS.length}장**에 담았어요. 이것과 요괴 1장(\`yokai.md\`)이 오면 그림은 끝이에요. 자르고 크기를 맞추는 일은 게임 쪽 도구가 해요.

**하나만 먼저 뽑는다면 배경 2장**이 좋아요. 화면에서 가장 넓게 보이는 그림이라 차이가 제일 커요. 카드·직업·보물은 그림이 올 때까지 지금처럼 3D 이모지로 나와요.

## 하는 방법

1. 채팅에 보내 주셨던 **치이카와 그림(자홍색 배경)** 을 첨부해요. 그림체의 참고용이에요.
2. 아래에서 프롬프트를 **통째로 복사**해 붙여 넣어요.
3. 비율은 장마다 적혀 있어요. 크기는 꼭 고를 수 있는 **가장 큰 것(4K)** 으로 해 주세요. 한 장에 여러 개가 들어 있어서 작으면 흐려져요.
4. 채팅에 그림만 보내 주셔도 돼요. 파일로 보낼 때는 ${LAST_SHEETS.map((s) => `\`${s.name}.png\``).join(', ')} 로 해 주세요.

## 받은 그림에서 볼 것

- 개수와 **순서**가 표와 같은지. 한두 개만 다르면 그냥 보내 주세요. 맞는 것부터 넣을게요
- 42개짜리가 자꾸 빠지거나 겹치면, 프롬프트 끝에 이 문장을 붙여 위아래로 나눠 두 장으로 뽑아도 돼요: \`Draw only rows 1 to 4 now.\` / \`Draw only rows 5 to 7 now.\`
- 배경 장은 그림 사이에 자홍색 띠가 있어야 자를 수 있어요. 사람이나 동물, 글자는 없어야 해요

${LAST_SHEETS.map((s, i) => `## ${i + 1}번 — ${s.title} · \`${s.name}.png\` (비율 ${s.aspect})

${table(s)}

\`\`\`text
${lastPrompt(s)}
\`\`\`
`).join('\n')}`;
}

export const buildJson = () => ({
  about: 'The last missing pictures of the 🐹 world: backgrounds (3×3 panels between magenta bars) and icons (6×7 cells); cells in reading order.',
  items: LAST_SHEETS.map((s) => ({ id: s.name, label: s.title, aspect: s.aspect, grid: s.grid, refs: ['ch-chiikawa-base'], cells: s.cells.map((c) => c.id), prompt: lastPrompt(s) })),
});

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const i = process.argv.indexOf('--out');
  const dir = i > 0 ? process.argv[i + 1] : fileURLToPath(new URL('../docs/asset-requests/', import.meta.url));
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, 'last-pictures.md'), buildMarkdown());
  await writeFile(path.join(dir, 'last-pictures.json'), `${JSON.stringify(buildJson(), null, 2)}\n`);
  console.log(`last-pictures.md / .json — ${LAST_SHEETS.length}장, ${LAST_SHEETS.reduce((n, s) => n + s.cells.length, 0)}개`);
}
