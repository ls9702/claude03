// Request file for the friends (단짝 후보, npcs.json) and the pets (반려동물, pets.json) in the line style of the roster characters
// (Gemini / ChatGPT, made by the user): docs/asset-requests/friends-redo.md + .json. Several figures per picture; the importer cuts
// `friends-<n>.png` / `pets-1.png` in the order of FRIEND_SHEETS. Usage: node scripts/gen-friends-guide.js [--out dir]
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** `cells[].id` = species id of npcs.json / pets.json (`owner`). */
export const FRIEND_SHEETS = [
  {
    name: 'friends-1',
    owner: 'npc',
    title: '친구들 1',
    grid: [3, 2],
    aspect: '4:3',
    cells: [
      { id: 'penguin', look: 'a baby penguin: dark slate-blue back and head, white face patch and white belly, a tiny orange beak, two small flippers as arms, little orange feet' },
      { id: 'hamster', look: 'a hamster: golden-beige fur, white cheeks and belly, two tiny round ears, very puffy cheeks, no visible tail' },
      { id: 'duckling', look: 'a duckling: soft yellow all over, a small flat orange bill, a little tuft of three feathers on the head, tiny wings as arms, little orange feet' },
      { id: 'panda', look: 'a panda: white head and belly, black round ears, a soft black patch around each eye with a clear white shine in the eye, black arms and legs' },
      { id: 'squirrel', look: 'a squirrel: orange-brown fur, cream muzzle and belly, small pointed ears, one big bushy curled tail visible behind the body on the right side' },
      { id: 'lamb', look: 'a lamb: white woolly cloud-shaped fleece on the head and the body (soft bumps in the outline only), a pale beige face, two small drooping ears' },
    ],
  },
  {
    name: 'friends-2',
    owner: 'npc',
    title: '친구들 2',
    grid: [2, 2],
    aspect: '1:1',
    cells: [
      { id: 'frog', look: 'a frog: fresh light green, a pale green belly, two round eye bumps on top of the head with the eyes in them, a wide gentle smile' },
      { id: 'bear_cub', look: 'a brown bear cub: warm brown fur, two round ears with a lighter inside, a light beige muzzle and belly' },
      { id: 'fox', look: 'a fox: orange fur, white cheeks, muzzle and belly, two big pointed ears with a dark brown tip, one fluffy tail with a white tip visible behind the body on the right side' },
      { id: 'owl', look: 'an owl: light brown, a cream heart-shaped face, two small pointed feather tufts, a tiny yellow beak, big round eyes, small wings as arms, a cream belly with a few small V marks' },
    ],
  },
  {
    name: 'pets-1',
    owner: 'pet',
    title: '반려동물',
    grid: [4, 2],
    aspect: '16:9',
    pets: true,
    cells: [
      { id: 'goldfish', look: 'a round orange goldfish seen from the side, looking to the left, short flowing tail fin and one small side fin, no water and no bowl' },
      { id: 'chick', look: 'a tiny round yellow chick standing, small orange beak, stubby wings, two little orange feet' },
      { id: 'turtle', look: 'a little green turtle standing on four short legs, body turned slightly to the left, a round darker green shell with three simple shapes on it, a friendly smile' },
      { id: 'hedgehog', look: 'a little hedgehog sitting, cream face and belly, soft brown spines drawn as one rounded zigzag shape around the head and back, a tiny black nose' },
      { id: 'parrot', look: 'a round green parrot standing, yellow face, a small red crest of feathers on the head, a short curved beak, short tail' },
      { id: 'guinea_pig', look: 'a plump guinea pig sitting, white with two tan patches, tiny folded ears, a pink nose, no tail' },
      { id: 'puppy', look: 'a small cream-coloured puppy sitting, floppy caramel-brown ears, a small round tail, a happy little mouth, no clothes and no collar' },
      { id: 'snail', look: 'a small beige snail looking to the left, a round pink shell with one simple swirl, two short eye stalks, a sleepy smile' },
    ],
  },
];

const NUM = { 2: 'two', 3: 'three', 4: 'four', 6: 'six', 8: 'eight' };
const BG = 'Background: one flat solid pure magenta (#FF00FF) everywhere, also between the legs and between the figures. No floor, no shadow, no frame, no lines between the cells, no numbers, no text.';

export function friendsPrompt(s) {
  const n = s.cells.length;
  const [cols, rows] = s.grid;
  return [
    'The attached picture shows a cartoon character. Use it ONLY as the reference for the drawing style and the proportions. Do not draw that character itself.',
    `Create ONE image with ${NUM[n]} different little animal characters in ${NUM[cols]} columns and ${NUM[rows]} rows: ${NUM[n]} equal cells, one animal in the middle of each cell, with clear empty space around it. No animal touches or crosses into another cell.`,
    'Style: exactly like the attached picture. The same bold, even, very dark outline with the same thickness on every animal, flat soft colours, no gradients, no shading, no drawn fur texture. Simple round mochi shapes, the same simple shining dark eyes, soft pink blush with a few short lines on the cheeks, a tiny mouth.',
    s.pets
      ? 'They are small pets: each one is a complete little animal, even rounder and simpler than the attached character. All are drawn at about the same size (about 70 % of the cell height), complete, with a gentle, happy face.'
      : 'Body: every animal stands upright on two short legs like the attached character, front view, looking at the viewer, arms hanging relaxed at the sides, hands empty. The same proportions as the attached character: the head is a little wider than the body and about half of the whole height. All have the same height, and the feet of one row are on the same line. No clothes and no accessories.',
    'The animals, from left to right, top to bottom:',
    ...s.cells.map((c, i) => `${i + 1}. ${c.look}`),
    `${BG} Format ${s.aspect}, highest resolution available.`,
  ].join('\n');
}

const FIX = 'Same animals in the same order, but drawn exactly like the attached picture: one bold even dark outline, flat colours without shading, all the same size, clear gaps between them, plain #FF00FF background, no lines and no text.';

/** @param {{npcs: object, pets: object}} data */
export function buildMarkdown({ npcs, pets }) {
  const info = (owner, id) => (owner === 'npc' ? npcs : pets).species.find((x) => x.id === id);
  const table = (s) => {
    const [cols] = s.grid;
    const rows = [];
    for (let i = 0; i < s.cells.length; i += cols) rows.push(`| ${s.cells.slice(i, i + cols).map((c, j) => `${i + j + 1}. ${info(s.owner, c.id).icon} ${info(s.owner, c.id).name}`).join(' | ')} |`);
    return [`|${'   |'.repeat(cols)}`, `|${'---|'.repeat(cols)}`, ...rows].join('\n');
  };
  const count = FRIEND_SHEETS.reduce((n, s) => n + s.cells.length, 0);
  return `# 친구와 반려동물 새로 그리기 — Gemini / ChatGPT용

게임에서 만나는 친구(단짝 후보) ${npcs.species.length}종과 반려동물 ${pets.species.length}종이에요. 아직 옛날 그림이라 새 캐릭터 옆에 서면 혼자 달라 보여요. 한 장에 여러 마리씩, ${count}마리를 **${FRIEND_SHEETS.length}장**으로 끝내요. 자르고 크기를 맞추는 일은 게임 쪽 도구가 해요.

## 하는 방법

1. 채팅에 보내 주셨던 **치이카와 그림(자홍색 배경)** 을 첨부해요. 그림체와 몸 비율의 참고용이에요. ${FRIEND_SHEETS.length}장 모두 같은 그림을 첨부해요.
2. 아래에서 프롬프트를 **통째로 복사**해 붙여 넣어요.
3. 비율은 장마다 적혀 있어요. 크기는 고를 수 있으면 **가장 큰 것(4K)** 으로 해요.
4. 채팅에 그림만 보내 주셔도 돼요. 파일로 보낼 때는 ${FRIEND_SHEETS.map((s) => `\`${s.name}.png\``).join(', ')} 로 해 주세요.

## 받은 그림에서 볼 것

- 마릿수와 **순서**가 표와 같은지
- 서로 붙지 않았고 머리부터 발까지 다 나왔는지
- 친구들은 모두 **서 있고 손이 비어 있는지** (게임에서 안경이나 목도리를 씌워요)
- 배경이 한 가지 자홍색이고 칸 선이나 글자가 없는지

이상하면 이 문장을 이어서 보내 보세요:

\`\`\`text
${FIX}
\`\`\`

${FRIEND_SHEETS.map((s, i) => `## ${i + 1}번 — ${s.title} · \`${s.name}.png\` (${s.aspect === '1:1' ? '정사각형 1:1' : `가로 ${s.aspect}`})

${table(s)}

\`\`\`text
${friendsPrompt(s)}
\`\`\`
`).join('\n')}`;
}

export const buildJson = () => ({
  about: 'Friends (npcs.json) and pets (pets.json) in the roster line style; cells in reading order.',
  items: FRIEND_SHEETS.map((s) => ({ id: s.name, label: s.title, aspect: s.aspect, grid: s.grid, refs: ['ch-chiikawa-base'], cells: s.cells.map((c) => `${s.owner}-${c.id.replace(/_/g, '-')}-base`), prompt: friendsPrompt(s) })),
});

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const i = process.argv.indexOf('--out');
  const dir = i > 0 ? process.argv[i + 1] : fileURLToPath(new URL('../docs/asset-requests/', import.meta.url));
  const load = async (f) => JSON.parse(await readFile(new URL(`../server/data/${f}.json`, import.meta.url), 'utf8'));
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, 'friends-redo.md'), buildMarkdown({ npcs: await load('npcs'), pets: await load('pets') }));
  await writeFile(path.join(dir, 'friends-redo.json'), `${JSON.stringify(buildJson(), null, 2)}\n`);
  console.log(`friends-redo.md / .json — ${FRIEND_SHEETS.length}장`);
}
