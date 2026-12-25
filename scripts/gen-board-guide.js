// Request file for the symbols of the board tiles and the houses in the line style of the roster characters (Gemini / ChatGPT, made
// by the user): docs/asset-requests/board-redo.md + .json. Several objects per picture; the importer cuts `tiles-1.png`,
// `houses-1.png` (치이카와 world) and `houses-2.png` (real world) in the order of BOARD_SHEETS. Usage: node scripts/gen-board-guide.js [--out dir]
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const BOARD_SHEETS = [
  {
    name: 'tiles-1',
    group: 'tile',
    title: '말판 칸 그림',
    grid: [4, 2],
    aspect: '16:9',
    intro: '원작처럼 말판 대부분을 이 그림들로 채워요. 칸 색은 게임이 칠하니까 그림만 있으면 돼요.',
    cells: [
      { id: 'heart', label: '하트', look: 'one plump white heart with a pink outline tint inside the dark line, a small happy face' },
      { id: 'big-heart', label: '왕하트', look: 'a big strawberry-pink heart (soft warm pink, clearly different from the background colour) with a very happy laughing face and two tiny hearts in the same pink floating beside it' },
      { id: 'star-1', label: '별 (노랑 칸)', look: 'one plump pale-yellow star with rounded points and a calm little smile' },
      { id: 'star-2', label: '큰 별 (주황 칸)', look: 'one plump golden-yellow star winking with a big smile, and one tiny orange star beside it' },
      { id: 'star-3', label: '왕별 (빨강 칸)', look: 'one big shining golden star cheering with closed happy eyes and an open mouth, and three small yellow and orange stars around it' },
      { id: 'thrill', label: '아슬아슬', look: 'one round light-blue water drop, pointed at the top, with a nervous face: wide worried eyes, a wobbly mouth, one small sweat drop' },
      { id: 'unlucky', label: '운없음', look: 'one grumpy little storm cloud in light grey-violet with two tiny horns, a cross face, and one zigzag yellow lightning bolt below it' },
      { id: 'unlucky-2', label: '운없음 (다른 안)', look: 'one round white cartoon ghost with two tiny purple horns, a mischievous grin and dizzy spiral eyes, not scary' },
    ],
  },
  {
    name: 'houses-1',
    group: 'house',
    world: 'chiikawa',
    title: '치이카와 모드의 집 6채',
    grid: [3, 2],
    aspect: '4:3',
    intro: '집 이름은 이렇게 바뀔 예정이에요. 집 사기 화면, 내 집 마련 컷인, 결과 화면에 나와요.',
    cells: [
      { id: 'oneroom', label: '동굴 방', look: 'a tiny cosy cave home in a round grey rock: a small wooden round door, one little lit window, some moss and a flower on top' },
      { id: 'villa', label: '숲속 오두막', look: 'a small log cabin with a green moss roof, a little chimney with one puff of smoke, and a tiny bush beside the door' },
      { id: 'apartment', label: '모두의 기숙사', look: 'a friendly three-storey wooden dormitory with many small round windows, a shared balcony with laundry on a line, and a big front door' },
      { id: 'hanok', label: '버섯 지붕 집', look: 'a round white cottage whose roof is one big red mushroom cap with white dots, a round window and a small wooden door' },
      { id: 'penthouse', label: '별 전망 저택', look: 'a tall elegant white mansion on a little hill with a round glass star observatory dome on top, a small telescope, blue roof parts and golden window light' },
      { id: 'jeju_villa', label: '바닷가 오두막', look: 'a beach hut on short wooden stilts over a bit of sand, a straw roof, a hammock, one palm tree and a shell beside the steps' },
    ],
  },
  {
    name: 'houses-2',
    group: 'house',
    world: 'real',
    title: '현실 모드의 집 6채',
    grid: [3, 2],
    aspect: '4:3',
    intro: '',
    cells: [
      { id: 'oneroom', label: '원룸', look: 'a small narrow Korean studio-flat building with three floors, beige bricks, one small balcony with a clothes rack' },
      { id: 'villa', label: '빌라', look: 'a low Korean "villa" apartment house with four floors, red bricks, small balconies, a rooftop water tank in green' },
      { id: 'apartment', label: '아파트', look: 'two tall modern Korean apartment towers side by side, white with a light-blue stripe, many small windows, a few green trees at the bottom' },
      { id: 'hanok', label: '한옥', look: 'a traditional Korean hanok house with a curved dark-grey tiled roof, wooden pillars, paper doors and a stone step with a pair of shoes' },
      { id: 'penthouse', label: '펜트하우스', look: 'the top two floors of a luxury tower with big glass windows, a roof garden with a small pool and a parasol, golden details' },
      { id: 'jeju_villa', label: '제주 별장', look: 'a white Jeju holiday house with a round dark volcanic-stone wall, a tangerine tree with orange fruits and a small stone grandfather statue' },
    ],
  },
];

const NUM = { 2: 'two', 3: 'three', 4: 'four', 6: 'six', 8: 'eight' };

export function boardPrompt(s) {
  const n = s.cells.length;
  const [cols, rows] = s.grid;
  const what = s.group === 'tile' ? 'little symbol characters' : 'little houses';
  return [
    'The attached picture shows a cartoon character. Use it ONLY as the reference for the drawing style. Do not draw that character, no people and no hands.',
    `Create ONE image with ${NUM[n]} separate ${what} in ${NUM[cols]} columns and ${NUM[rows]} rows: ${NUM[n]} equal cells, one drawing in the middle of each cell, with clear empty space around it.`,
    'Style: exactly like the attached picture. One bold, even, very dark outline with the same thickness everywhere, flat soft colours, no gradients, no shading, at most one small white shine spot. Very simple, round and cute shapes with few details.',
    s.group === 'tile'
      ? 'They are shown very small on a game board: each one must be readable at the size of a stamp. All have about the same height (75 % of the cell). The faces are as simple as the face of the attached character.'
      : 'Each house is complete, seen from the front and very slightly from above, standing alone without ground, garden or scenery except what is described. All have about the same height (80 % of the cell). The houses have no faces.',
    'From left to right, top to bottom:',
    ...s.cells.map((c, i) => `${i + 1}. ${c.look}`),
    `Background: one flat solid pure magenta (#FF00FF) everywhere, also between separate parts. No floor, no shadow, no frame, no lines between the cells, no numbers, no text. Format ${s.aspect}, highest resolution available.`,
  ].join('\n');
}

export function buildMarkdown() {
  const table = (s) => {
    const [cols] = s.grid;
    const rows = [];
    for (let i = 0; i < s.cells.length; i += cols) rows.push(`| ${s.cells.slice(i, i + cols).map((c, j) => `${i + j + 1}. ${c.label}`).join(' | ')} |`);
    return [`|${'   |'.repeat(cols)}`, `|${'---|'.repeat(cols)}`, ...rows].join('\n');
  };
  return `# 말판 칸과 집 그리기 — Gemini / ChatGPT용

원작처럼 바꿀 말판 칸 그림 1장과, 두 모드의 집 그림 2장이에요. 모두 **${BOARD_SHEETS.length}장**이고 한 장에 여러 개씩 들어 있어요. 자르고 크기를 맞추는 일은 게임 쪽 도구가 해요.

## 하는 방법

1. 채팅에 보내 주셨던 **치이카와 그림(자홍색 배경)** 을 첨부해요. 그림체의 참고용이에요.
2. 아래에서 프롬프트를 **통째로 복사**해 붙여 넣어요.
3. 비율은 장마다 적혀 있어요. 크기는 고를 수 있으면 **가장 큰 것(4K)** 으로 해요.
4. 채팅에 그림만 보내 주셔도 돼요. 파일로 보낼 때는 ${BOARD_SHEETS.map((s) => `\`${s.name}.png\``).join(', ')} 로 해 주세요.

## 받은 그림에서 볼 것

- 개수와 **순서**가 표와 같은지, 서로 붙지 않았는지
- 배경이 한 가지 자홍색이고 칸 선·글자·바닥 그림자가 없는지

이상하면 이 문장을 이어서 보내 보세요:

\`\`\`text
Same drawings in the same order, but simpler and bolder: one bold even dark outline exactly like the attached picture, flat colours without shading, clear gaps, plain #FF00FF background, no floor, no lines and no text.
\`\`\`

${BOARD_SHEETS.map((s, i) => `## ${i + 1}번 — ${s.title} · \`${s.name}.png\` (가로 ${s.aspect})
${s.intro ? `\n${s.intro}\n` : ''}
${table(s)}

\`\`\`text
${boardPrompt(s)}
\`\`\`
`).join('\n')}`;
}

export const buildJson = () => ({
  about: 'Board tile symbols and houses in the roster line style; cells in reading order.',
  items: BOARD_SHEETS.map((s) => ({ id: s.name, label: s.title, aspect: s.aspect, grid: s.grid, ...(s.world ? { world: s.world } : {}), refs: ['ch-chiikawa-base'], cells: s.cells.map((c) => c.id), prompt: boardPrompt(s) })),
});

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const i = process.argv.indexOf('--out');
  const dir = i > 0 ? process.argv[i + 1] : fileURLToPath(new URL('../docs/asset-requests/', import.meta.url));
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, 'board-redo.md'), buildMarkdown());
  await writeFile(path.join(dir, 'board-redo.json'), `${JSON.stringify(buildJson(), null, 2)}\n`);
  console.log(`board-redo.md / .json — ${BOARD_SHEETS.length}장`);
}
