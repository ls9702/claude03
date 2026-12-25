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
 * 토벌 (치이카와 mode): the nine yokai, all of them known from the comic (user: 「요기 요괴들 있자나」, the wiki page of its monsters). The
 * looks are our own short descriptions; the user attaches the pictures they want next to them. `like` = what to look for on that page.
 */
export const YOKAI_SHEET = {
  name: 'yokai-1',
  title: '토벌 요괴 9마리',
  grid: [3, 3],
  aspect: '1:1',
  cells: [
    { id: 'monster:goblin', label: '꼬마 고블린', like: '초록 몸, 머리 위 뿔 하나, 방망이', look: 'light green, exactly the body of the first picture but without ears; ONE small pointed horn in the middle of the head; a small wooden club in one paw and a red mushroom with white dots under the other arm' },
    { id: 'monster:tofu', label: '둔갑 두부', like: '두부 몸에 긴 팔다리', look: 'the body is a plain soft white block of tofu with rounded corners and a tiny blank face; four very long thin white arms that reach out to all sides and two long thin legs' },
    { id: 'monster:antlion', label: '모래 함정 요괴', like: '모래 구덩이 속, 뿔 달린 머리', look: 'a round brown head with two big curved horns like pincers, looking out of a small round funnel of sand; the rest of the body is hidden in the sand; staring round eyes' },
    { id: 'monster:big_bird', label: '심술 괴조', like: '오리와 솔개를 섞은 큰 새, 머리에 더듬이 둘', look: 'a big plump bird, half duck and half hawk, brown with a pale belly; a wide flat yellow beak; two thin feelers on top of the head; sleepy eyes that look in different directions; two simple wings and two duck feet' },
    { id: 'monster:witch', label: '심술 마녀', like: '초록 피부의 마법사 할머니', look: 'a small old woman with green skin; a dark pointed hat and a long dark robe; a big round nose, a wide thin mouth and half-closed eyes; holds a wooden stick' },
    { id: 'monster:yamanba', label: '산할멈', like: '긴 흰머리, 흙빛 피부, 초록 옷', look: 'a large old woman with earth-brown skin; long loose white hair down to the waist; a plain dark-green robe with a belt; the same big round nose and wide thin mouth as number 5, a very friendly smile; holds a soup ladle' },
    { id: 'monster:one_eye', label: '외눈박이 거인', like: '노란 큰 몸, 커다란 눈 하나, 두꺼운 입술 (오데)', look: 'a very large yellow body like the first picture but twice as wide; ONE huge round eye in the middle of the face; very wide thick lips; small arms; a little shy' },
    { id: 'monster:siren', label: '세이렌', like: '강아지·고양이 같은 상반신, 물고기 꼬리', look: 'very large; the upper body is a soft white animal between a cat and a toy dog with short ears, worried eyebrows, big black eyes and a small cat mouth; the paws are fish fins; from the belly down it is a big fish tail with a few round scales' },
    { id: 'monster:dekatsuyo', label: '데카츠요', like: '노란 털 몸, 가는 검은 다리 여럿, 뿔 둘, 긴 혀', look: 'the biggest one, fills the cell: a round shaggy yellow body with a zigzag outline; several long thin black legs like a spider; a face like a lion-dog mask with round staring eyes and square teeth; two horns; a long red tongue that hangs out of the mouth' },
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
    ...(refs ? ['The OTHER attached pictures show the nine creatures as I want them. Keep their design: shape, colours, face, horns, hair, clothes. Where a picture differs from the row below, the picture wins. Clean the line so that it matches the first picture, show the whole body, and leave out background, text and other characters.'] : []),
    'Create ONE image with the NINE STRANGE CREATURES of the same comic, as if the same hand had drawn them on the same day: three columns and three rows, nine equal cells, one creature in the middle of each cell, clear empty space around it. They look a little weird and funny, never bloody.',
    'Their bodies may be different from the four characters, but the DRAWING is the same: the same bold even dark outline, the same flat pale colours, the same very few lines, big simple shapes, simple small faces. If a detail needs more than three strokes, leave it out. No realistic anatomy, no muscles, no fur or feather texture, no folds in the clothes, no shading, no gradients. Do not turn them into a western cartoon, a film monster or a typical fantasy game creature.',
    'The whole creature is visible, seen from the front.',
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

아홉 마리 모두 원작 만화에 나오는 요괴예요. 앞의 요청서는 생김새를 원작과 다르게 적어서 엉뚱하게 나왔어요. 이번에는 원작의 특징대로 고쳤어요.

## 하는 방법

1. \`yokai-style.png\` 를 **첫 번째로** 첨부해요. 주셨던 치이카와 · 우사기 · 하치와레 · 쿠리만쥬를 나란히 놓은 그림이고, 선과 색의 기준이에요.
2. 알려 주신 **몬스터 문서**에서 아래 아홉 마리의 그림을 저장하거나 화면을 캡처해서 **함께** 첨부해요. 한 장에 여러 마리가 있어도 되고, 몇 마리가 빠져도 돼요. 캐릭터 때처럼 그림을 보여 주는 것이 말로 설명하는 것보다 훨씬 비슷하게 나와요.
3. 프롬프트 **A**를 통째로 복사해 붙여 넣어요. 비율 **1:1**, 크기는 **가장 큰 것(4K)** 이에요. 그림을 구하기 어려우면 **B**를 써요.
4. 채팅에 그림만 보내 주셔도 돼요. 파일로 보낼 때는 \`${s.name}.png\` 로 해 주세요.

| 순서 | 이름 | 문서에서 찾을 모습 |
|---|---|---|
${s.cells.map((c, i) => `| ${i + 1} | ${c.label} | ${c.like} |`).join('\n')}

이 중에 다른 요괴로 바꾸고 싶은 것이 있으면 이름만 알려 주세요. 게임 속 이름과 이야기도 함께 바꿀게요.

놓는 자리:

${table(s)}

## A. 문서의 그림을 함께 첨부할 때 (추천)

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
These look like a different cartoon. Compare them with the attached pictures and redraw all nine: the design of each creature exactly as in its picture, drawn with the bold even dark outline and the flat pale colours of the first picture, as few lines as possible, simple small faces. Remove every detail that the comic does not have.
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
