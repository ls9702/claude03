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
  what: 'creatures of the comic',
  figures: true,
  rule: 'One figure per cell, whole body.',
  cells: [
    { id: 'monster:goblin', label: '꼬마 고블린', like: '초록 몸, 머리 위 뿔 하나, 방망이', look: 'light green, a small round mochi body without ears; ONE small pointed horn in the middle of the head; a small wooden club in one paw and a red mushroom with white dots under the other arm' },
    { id: 'monster:tofu', label: '둔갑 두부', like: '두부 몸에 긴 팔다리', look: 'the body is a plain soft white block of tofu with rounded corners and a tiny blank face; four very long thin white arms that reach out to all sides and two long thin legs' },
    { id: 'monster:antlion', label: '모래 함정 요괴', like: '모래 구덩이 속, 뿔 달린 머리', look: 'a round brown head with two big curved horns like pincers, looking out of a small round funnel of sand; the rest of the body is hidden in the sand; staring round eyes' },
    { id: 'monster:big_bird', label: '심술 괴조', like: '오리와 솔개를 섞은 큰 새, 머리에 더듬이 둘', look: 'a big plump bird, half duck and half hawk, brown with a pale belly; a wide flat yellow beak; two thin feelers on top of the head; sleepy eyes that look in different directions; two simple wings and two duck feet' },
    { id: 'monster:witch', label: '심술 마녀', like: '초록 피부의 마법사 할머니', look: 'a small old woman with green skin; a dark pointed hat and a long dark robe; a big round nose, a wide thin mouth and half-closed eyes; holds a wooden stick' },
    { id: 'monster:yamanba', label: '산할멈', like: '긴 흰머리, 흙빛 피부, 초록 옷', look: 'a large old woman with earth-brown skin; long loose white hair down to the waist; a plain dark-green robe with a belt; a big round nose and a wide thin mouth with a very friendly smile; holds a soup ladle' },
    { id: 'monster:one_eye', label: '외눈박이 거인', like: '노란 큰 몸, 커다란 눈 하나, 두꺼운 입술 (오데)', look: 'a very large, very wide round yellow body; ONE huge round eye in the middle of the face; very wide thick lips; small arms; a little shy' },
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

/**
 * One yokai per picture, copied from the reference the user attaches (the way the eight characters came out right; user: 「치이카와 그릴
 * 때처럼 하나씩」). The same text for all nine: only the attached reference changes.
 */
export function yokaiPrompt() {
  return [
    'Copy the creature from the attached reference picture(s) as faithfully as possible: the same body shape and proportions, the same number of arms and legs, the same head, eyes (shape, size, distance), mouth, teeth, horns, ears, hair, tail and clothes, the same line colour and line thickness, the same flat colours. The reference decides everything: do not redesign, beautify, simplify or modernise it, do not make it cuter or scarier, and do not add anything that the reference does not show.',
    'Avoid these mistakes of the previous attempt: a different animal or monster that only fits the name; a western cartoon, fantasy-game or film-monster look; extra details, muscles, fur strokes, shading or gradients that the reference does not have; a changed face.',
    'If the reference shows only a part of the body, complete the rest in the plainest way that fits. Leave out all other characters, speech bubbles, text and the background of the reference.',
    'Output: ONE creature, the whole body, standing calmly and facing the viewer or turned slightly to the left, with some empty space on every side, centred. Square 1:1, highest resolution available. Flat solid pure magenta background (#FF00FF) everywhere, also between arms and legs; no floor, no shadow, no text, no watermark, no other objects.',
  ].join('\n');
}

export function boardPrompt(s) {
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

/** File name of a yokai picture: `monster:big_bird` → `yokai-big-bird`. */
export const yokaiFile = (cell) => `yokai-${String(cell.id).split(':')[1].replace(/_/g, '-')}`;

export function buildYokaiMarkdown() {
  const s = YOKAI_SHEET;
  return `# 토벌 요괴 9마리 — 한 마리씩, 원작 그림을 보여 주고 뽑기 (Gemini / ChatGPT용)

치이카와와 우사기를 그릴 때 잘 됐던 방법이에요. **원작 그림을 첨부하고, 아래 프롬프트 하나를 그대로 붙여 넣어요.** 프롬프트는 아홉 마리 모두 같아요. 첨부하는 그림만 바꾸면 돼요.

## 하는 방법

1. 그릴 요괴의 **원작 그림 1~3장**을 준비해요(나무위키 「몬스터(먼작귀)」 문서 등). 온몸이 보이는 그림이 가장 좋아요. 이 그림은 PC에만 두고 저장소에는 올리지 않아요.
2. **새 채팅**을 열고 그 그림만 첨부해요. 앞에서 잘못 나온 그림이 같은 채팅에 있으면 그걸 따라가요.
3. 아래 프롬프트를 붙여 넣어요.
4. 다르게 나온 곳이 있으면 이어서 이렇게 보내요: \`Match the reference more closely: 다른 점\`
5. 한 마리씩 채팅에 보내 주세요. 이름만 적어 주셔도 돼요. 받은 것부터 바로 넣을게요.

## 프롬프트 (아홉 마리 공통)

\`\`\`text
${yokaiPrompt()}
\`\`\`

## 그릴 요괴

| | 이름 | 원작에서 찾을 모습 | 파일 이름 |
|---|---|---|---|
${s.cells.map((c, i) => `| ${i + 1} | ${c.label} | ${c.like} | \`${yokaiFile(c)}.png\` |`).join('\n')}

다른 요괴로 바꾸고 싶으면 그 요괴 그림을 보내 주시면서 이름을 적어 주세요. 게임 속 이름과 이야기도 함께 바꿀게요. 다 뽑지 않아도 괜찮아요. 없는 요괴는 힘이 비슷한 전의 괴물 그림이 대신 나와요.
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
