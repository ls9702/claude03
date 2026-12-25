// Request file for the symbols of the board tiles and the houses in the line style of the roster characters (Gemini / ChatGPT, made
// by the user): docs/asset-requests/board-redo.md + .json. As many drawings per picture as possible (user: 「최대한 한두 장 안에」); the
// importer cuts `board-1.png` / `board-2.png` in the order of BOARD_SHEETS. Usage: node scripts/gen-board-guide.js [--out dir]
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const BOARD_SHEETS = [
  {
    name: 'board-1',
    title: '말판 칸 그림 전부 (25개)',
    grid: [5, 5],
    aspect: '1:1',
    what: 'little symbols for the tiles of a board game',
    rule: 'They are shown very small: each one must be readable at the size of a stamp, so big, bold and simple. All have about the same size (75 % of the cell). Faces, where asked for, are as simple as the face of the attached character.',
    // id = tile picture (`tile-<id>`)
    cells: [
      { id: 'heart', label: '하트', look: 'one plump white heart with a soft pink edge and a small happy face' },
      { id: 'heart-2', label: '왕하트', look: 'a big strawberry-pink heart (soft warm pink, clearly different from the background colour) with a laughing face and two tiny hearts beside it' },
      { id: 'star-1', label: '별 (노랑 칸)', look: 'one plump pale-yellow star with rounded points and a calm little smile' },
      { id: 'star-2', label: '큰 별 (주황 칸)', look: 'one plump golden-yellow star, winking, with one tiny orange star beside it' },
      { id: 'star-3', label: '왕별 (빨강 칸)', look: 'one big golden star cheering with closed happy eyes and an open mouth, three small stars around it' },
      { id: 'thrill', label: '아슬아슬', look: 'one light-blue water drop, pointed at the top, with a nervous face: wide worried eyes and a wobbly mouth' },
      { id: 'unlucky', label: '운없음', look: 'one grumpy little grey-violet storm cloud with two tiny horns and one zigzag yellow lightning bolt below it' },
      { id: 'salary', label: '월급날', look: 'one fat yellow pay envelope with green banknotes sticking out, a happy face' },
      { id: 'stop', label: '갈림길', look: 'one wooden signpost with three arrow boards pointing left, up and right, in pink, blue and yellow' },
      { id: 'pass', label: '찬스 광장', look: 'one small round circus tent with red and white stripes and a yellow flag' },
      { id: 'job', label: '직업', look: 'one brown work bag with a happy face, a hammer and a pencil sticking out' },
      { id: 'card', label: '카드', look: 'two playing cards side by side, one blue and one red, each with a white star' },
      { id: 'shop', label: '상점', look: 'one orange shopping bag with two handles and a happy face' },
      { id: 'house', label: '집', look: 'one little house with a red roof, a yellow door and a happy face' },
      { id: 'treasure', label: '보물', look: 'one open wooden treasure chest full of gold coins and one blue gem' },
      { id: 'hometown', label: '고향', look: 'one small straw-roofed country house with a persimmon tree beside it' },
      { id: 'temple', label: '산사', look: 'one small three-storey stone pagoda with a little bronze bell' },
      { id: 'jeju', label: '제주', look: 'one round smiling Jeju stone grandfather statue with a tangerine' },
      { id: 'reversal', label: '인생역전', look: 'one slot machine showing three red cherries, with a yellow handle' },
      { id: 'island', label: '한방역전섬', look: 'one tiny round island with a palm tree and a rainbow roulette wheel standing on it' },
      { id: 'contest', label: '노년 대회', look: 'one golden trophy cup with two handles and a happy face' },
      { id: 'auction', label: '경매', look: 'one wooden auction hammer on its round block' },
      { id: 'hunt', label: '토벌', look: 'one two-pronged blue sasumata fork crossed with a small round wooden shield' },
      { id: 'weed', label: '풀뽑기', look: 'one tuft of green weeds with a happy face, its roots just pulled out of a bit of brown earth' },
      { id: 'habit', label: '습관', look: 'one red school backpack with a happy face and a notebook' },
    ],
  },
  {
    name: 'board-2',
    title: '집 12채와 토벌 몬스터 4마리',
    grid: [4, 4],
    aspect: '1:1',
    what: 'little pictures: twelve houses and four monsters',
    rule: 'Each house is complete, seen from the front and very slightly from above, standing alone without ground or scenery except what is described; houses have no faces. The monsters stand complete, looking to the left. All have about the same size (80 % of the cell).',
    // id = `<world>:<house id>` or `monster:<monster id>` (hunts.json)
    cells: [
      { id: 'chiikawa:oneroom', label: '동굴 방', look: 'a tiny cosy cave home in a round grey rock: a small round wooden door, one little lit window, a flower on top' },
      { id: 'chiikawa:villa', label: '숲속 오두막', look: 'a small log cabin with a green moss roof and a little chimney' },
      { id: 'chiikawa:apartment', label: '모두의 기숙사', look: 'a friendly three-storey wooden dormitory with many small round windows and a big front door' },
      { id: 'chiikawa:hanok', label: '버섯 지붕 집', look: 'a round white cottage whose roof is one big red mushroom cap with white dots' },
      { id: 'chiikawa:penthouse', label: '별 전망 저택', look: 'an elegant white mansion with a round glass star observatory dome on top and blue roof parts' },
      { id: 'chiikawa:jeju_villa', label: '바닷가 오두막', look: 'a beach hut on short wooden stilts with a straw roof and one palm tree' },
      { id: 'real:oneroom', label: '원룸', look: 'a small narrow three-storey studio-flat building, beige bricks, one small balcony with a clothes rack' },
      { id: 'real:villa', label: '빌라', look: 'a low four-storey apartment house of red bricks with small balconies and a green water tank on the roof' },
      { id: 'real:apartment', label: '아파트', look: 'two tall modern white apartment towers side by side with a light-blue stripe and many small windows' },
      { id: 'real:hanok', label: '한옥', look: 'a traditional Korean hanok house: curved dark-grey tiled roof, wooden pillars, paper doors' },
      { id: 'real:penthouse', label: '펜트하우스', look: 'the top floors of a luxury glass tower with a roof garden, a small pool and a parasol' },
      { id: 'real:jeju_villa', label: '제주 별장', look: 'a white holiday house with a low black stone wall and a tangerine tree' },
      { id: 'monster:small_chimera', label: '꼬마 키메라', look: 'a tiny round lavender caterpillar monster with two little horns and one tooth, more silly than scary' },
      { id: 'monster:chimera', label: '키메라', look: 'a round purple monster with small horns, bat ears and a big toothy grin, silly' },
      { id: 'monster:big_chimera', label: '커다란 키메라', look: 'a big orange dinosaur-like monster with a striped belly and a long tail, grumpy but cute' },
      { id: 'monster:dekatsuyo', label: '데카츠요', look: 'a huge dark-indigo monster with three eyes, a crown of horns and crossed arms, a proud boss, still cute' },
    ],
  },
];

/**
 * 토벌 (치이카와 mode): the nine yokai. Second version (user: 「요괴 그림은 치이카와처럼 안 나와」): described creatures came out as another
 * cartoon, so every yokai is now the roster body itself with two or three things changed, next to a picture of four roster characters.
 */
export const YOKAI_SHEET = {
  name: 'yokai-1',
  title: '토벌 요괴 9마리',
  grid: [3, 3],
  aspect: '1:1',
  cells: [
    { id: 'monster:goblin', label: '꼬마 고블린', look: 'mint-green body; instead of the small ears two long pointed ears that stick out sideways; one tiny white tooth; hugs a red mushroom with white dots' },
    { id: 'monster:tofu', label: '둔갑 두부', look: 'the body is a soft white block of tofu with rounded corners, on the same two tiny feet; no ears; a thick lilac tail with a white tip shows behind it; one eyebrow up, a sly little smile' },
    { id: 'monster:antlion', label: '모래 함정 요괴', look: 'sandy-brown body that sits up to the belly in a small round pile of sand; two big smooth curved pincers on top of the head like a stag beetle; mouth wide open and happy' },
    { id: 'monster:big_bird', label: '심술 괴조', look: 'dark-blue body, wider than the others; a small yellow beak instead of the mouth; the arms are two short smooth wings; three messy tufts on top of the head; angry eyebrows' },
    { id: 'monster:witch', label: '심술 마녀', look: 'pale-lilac body; a big purple witch hat with a bent tip pulled down over the forehead; a short purple cape; holds a small round green bottle; a sly smile' },
    { id: 'monster:yamanba', label: '산할멈', look: 'cream body; very long white hair that falls on both sides down to the feet and frames the face; a plain brown apron; holds a wooden rice spoon; a smile that is much too wide' },
    { id: 'monster:one_eye', label: '외눈박이 거인', look: 'yellow body, the tallest and widest of its row; ONE big round black eye with a white spot in the middle of the face instead of two; one small horn on top of the head; one arm on the head, embarrassed' },
    { id: 'monster:siren', label: '세이렌', look: 'pale-aqua body, large; long wavy turquoise hair; a small crown made of a pink shell; the arms are two big smooth white wings; eyes closed and mouth open, singing; one music note next to it' },
    { id: 'monster:dekatsuyo', label: '데카츠요', look: 'very big and very wide cream-white body that fills the cell, on the same tiny feet; two curved brown horns; a thick tail with brown stripes; a wide grin with small square teeth; proud eyebrows' },
  ],
};
/** Every sheet the importer can cut. */
export const ALL_SHEETS = [...BOARD_SHEETS, YOKAI_SHEET];

/** Manifest id of a cell: tile symbol → `icon-…`, `<world>:<house>` → `house-…[-chiikawa]`, `monster:<id>` → `monster-…`. */
export function boardItemId(cell) {
  const [a, b] = String(cell).split(':');
  if (b === undefined) return `icon-${a}`;
  const slug = b.replace(/_/g, '-');
  return a === 'monster' ? `monster-${slug}` : `house-${slug}${a === 'chiikawa' ? '-chiikawa' : ''}`;
}

const NUM = { 3: 'three', 4: 'four', 5: 'five', 9: 'nine', 16: 'sixteen', 25: 'twenty-five' };

/** What makes a drawing look like the roster (the part a model gets wrong when it only hears 「cute」). */
const FAMILY = 'one soft round mochi body without a neck, the head wider than tall and more than half of the whole height; tiny stub arms without fingers; two tiny feet; two small round black eyes with a white spot, far apart and low on the face; a tiny mouth right between the eyes; three short slanted lines on a pink spot on each cheek; one bold, even, very dark outline; one flat pale colour';

/** @param {boolean} [refs] the user also attaches pictures of the yokai as they want them */
export function yokaiPrompt({ refs = false } = {}) {
  const s = YOKAI_SHEET;
  return [
    'The FIRST attached picture shows four characters of one cartoon family, drawn by the same hand.',
    `This is what they share: ${FAMILY}.`,
    ...(refs ? ['The OTHER attached pictures show the creatures I want. Take from them only which creature it is: its colours, ears, horns, hair, clothes and the thing it holds. Where a picture differs from the row below, the picture wins. Do not copy their drawing style, and leave out the background.'] : []),
    `Create ONE image with NINE NEW members of exactly this family, as if the same hand had drawn them on the same day: three columns and three rows, nine equal cells, one figure in the middle of each cell, clear empty space around it. They are the naughty little spirits of that world: funny, never scary.`,
    'Start every figure from the body, face and line of the first picture and change ONLY the two or three things named in its row. Everything else stays exactly the same, also for the big ones. Do not make them more realistic or more detailed: no nose, no fingers, no claws, no muscles, no wrinkles, no fur or feather strokes, no scales, no folds in the clothes, no shading, no gradients, no shine except the white spot in the eyes.',
    'All stand upright, whole body visible, seen from the front.',
    'From left to right, top to bottom:',
    ...s.cells.map((c, i) => `${i + 1}. ${c.look}`),
    `Background: one flat solid pure magenta (#FF00FF) everywhere. No floor, no shadow, no frame, no lines between the cells, no numbers, no text. Format ${s.aspect}, highest resolution available (4K).`,
  ].join('\n');
}

export function boardPrompt(s) {
  if (s === YOKAI_SHEET) return yokaiPrompt();
  const n = s.cells.length;
  const [cols, rows] = s.grid;
  return [
    `The attached picture shows a cartoon character. Use it ONLY as the reference for the drawing style. Do not draw that character${s.figures ? '' : ', no people and no hands'}.`,
    `Create ONE image with ${NUM[n]} separate ${s.what}, in ${NUM[cols]} columns and ${NUM[rows]} rows: ${NUM[n]} equal cells, one drawing in the middle of each cell, with clear empty space around it.`,
    'Style: exactly like the attached picture. One bold, even, very dark outline with the same thickness everywhere, flat soft colours, no gradients, no shading, at most one small white shine spot. Very simple, round and cute shapes with few details.',
    s.rule,
    'From left to right, top to bottom:',
    ...s.cells.map((c, i) => `${i + 1}. ${c.look}`),
    `Background: one flat solid pure magenta (#FF00FF) everywhere, also between separate parts. No floor, no shadow, no frame, no lines between the cells, no numbers, no text. Format ${s.aspect}, highest resolution available.`,
  ].join('\n');
}

const table = (s) => {
  const [cols] = s.grid;
  const rows = [];
  for (let i = 0; i < s.cells.length; i += cols) rows.push(`| ${s.cells.slice(i, i + cols).map((c, j) => `${i + j + 1}. ${c.label}`).join(' | ')} |`);
  return [`|${'   |'.repeat(cols)}`, `|${'---|'.repeat(cols)}`, ...rows].join('\n');
};

export function buildYokaiMarkdown() {
  const s = YOKAI_SHEET;
  return `# 토벌 요괴 9마리 — 그림 1장 (Gemini / ChatGPT용)

앞의 요청서는 요괴를 말로만 설명해서 다른 만화처럼 나왔어요. 이번에는 **치이카와의 몸과 얼굴을 그대로 두고, 요괴마다 두세 가지만 바꾸게** 했어요.

## 하는 방법

1. \`yokai-style.png\` 를 **첫 번째로** 첨부해요. 주셨던 치이카와 · 우사기 · 하치와레 · 쿠리만쥬를 나란히 놓은 그림이에요. 한 마리보다 넷을 보여 줘야 「같은 집안」 그림체를 잘 따라 해요.
2. 아래 둘 중 하나를 **통째로 복사**해 붙여 넣어요. 비율 **1:1**, 크기는 **가장 큰 것(4K)** 이에요.
   - **A. 요괴 그림도 함께 첨부할 때 (추천)** — 캐릭터 때처럼, 원하는 요괴의 모습이 담긴 그림을 갖고 계시면 이쪽이 훨씬 잘 나와요. 몇 마리만 있어도 돼요.
   - **B. 말로만 부탁할 때**
3. 채팅에 그림만 보내 주셔도 돼요. 파일로 보낼 때는 \`${s.name}.png\` 로 해 주세요.

${table(s)}

## A. 요괴 그림도 함께 첨부할 때 (추천)

\`\`\`text
${yokaiPrompt({ refs: true })}
\`\`\`

## B. 말로만 부탁할 때

\`\`\`text
${yokaiPrompt()}
\`\`\`

## 그래도 다른 만화처럼 나오면

이 문장을 이어서 보내요:

\`\`\`text
These look like a different cartoon. Compare them with the first attached picture and redraw all nine: the same round mochi body and head shape, the same tiny feet and stub arms, the same small eyes far apart with the mouth right between them, the same cheek marks, the same bold even outline, one flat pale colour. Remove every detail that the four characters do not have.
\`\`\`

한꺼번에 아홉 마리가 어려우면 끝에 \`Draw only numbers 1 to 3 now, in one row.\` 처럼 붙여 세 마리씩 뽑아도 돼요. 잘 나온 것만 보내 주셔도 하나씩 넣을 수 있어요.
`;
}

export function buildMarkdown() {
  return `# 말판 칸 · 집 · 몬스터 — 그림 2장으로 끝내기 (Gemini / ChatGPT용)

말판의 칸 그림 전부와 두 모드의 집, 토벌 몬스터까지 ${BOARD_SHEETS.reduce((n, s) => n + s.cells.length, 0)}개를 **${BOARD_SHEETS.length}장**에 담았어요. 자르고 크기를 맞추는 일은 게임 쪽 도구가 해요.

## 하는 방법

1. 채팅에 보내 주셨던 **치이카와 그림(자홍색 배경)** 을 첨부해요. 그림체의 참고용이에요.
2. 아래에서 프롬프트를 **통째로 복사**해 붙여 넣어요.
3. 비율은 장마다 적혀 있어요. 크기는 고를 수 있으면 **가장 큰 것(4K)** 으로 해요.
4. 채팅에 그림만 보내 주셔도 돼요. 파일로 보낼 때는 ${BOARD_SHEETS.map((s) => `\`${s.name}.png\``).join(', ')} 로 해 주세요.

## 받은 그림에서 볼 것

- 개수와 **순서**가 표와 같은지, 서로 붙지 않았는지
- 한두 개만 이상하면 그냥 보내 주세요. 잘 나온 것부터 넣고, 이상한 것만 따로 부탁드릴게요
- 배경이 한 가지 자홍색이고 칸 선·글자·바닥 그림자가 없는지

이상하면 이 문장을 이어서 보내 보세요:

\`\`\`text
Same drawings in the same order, but simpler and bolder: one bold even dark outline exactly like the attached picture, flat colours without shading, clear gaps, plain #FF00FF background, no floor, no lines and no text.
\`\`\`

${BOARD_SHEETS.map((s, i) => `## ${i + 1}번 — ${s.title} · \`${s.name}.png\` (정사각형 ${s.aspect})

${table(s)}

\`\`\`text
${boardPrompt(s)}
\`\`\`
`).join('\n')}`;
}

export const buildJson = () => ({
  about: 'Board tile symbols, houses and yokai in the roster line style; cells in reading order.',
  items: ALL_SHEETS.map((s) => ({ id: s.name, label: s.title, aspect: s.aspect, grid: s.grid, refs: ['ch-chiikawa-base'], cells: s.cells.map((c) => c.id), prompt: boardPrompt(s) })),
});

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const i = process.argv.indexOf('--out');
  const dir = i > 0 ? process.argv[i + 1] : fileURLToPath(new URL('../docs/asset-requests/', import.meta.url));
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, 'board-redo.md'), buildMarkdown());
  await writeFile(path.join(dir, 'yokai.md'), buildYokaiMarkdown());
  await writeFile(path.join(dir, 'board-redo.json'), `${JSON.stringify(buildJson(), null, 2)}\n`);
  console.log(`board-redo.md / yokai.md / board-redo.json — ${ALL_SHEETS.length}장`);
}
