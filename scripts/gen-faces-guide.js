// Request file for the 3×3 expression sheets of the roster characters (Gemini / ChatGPT, made by the user from the approved base
// pictures): docs/asset-requests/characters-faces.md + .json. Cell order = FACE_CELLS (server/assets/charaIds.js) — the importer
// cuts `ch-<id>-faces.png` in that order. Usage: node scripts/gen-faces-guide.js [--out dir]
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const CELLS = [
  ['neutral', '기본'],
  ['eyes-closed', '눈 감음'],
  ['mouth-open', '말하기'],
  ['joy', '기쁨'],
  ['cry', '울음'],
  ['shock', '놀람'],
  ['angry', '화남'],
  ['love', '두근두근'],
  ['sweat', '진땀'],
];

const COMMON = {
  neutral: 'exactly the same face as in the attached picture',
  'eyes-closed': 'the same face, only the eyes are gently closed (two short, softly curved lines)',
  'mouth-open': 'the same face, only the mouth is open a little, as if talking',
  joy: 'very happy: eyes closed into two upward arcs, a big open laughing mouth',
  cry: 'crying hard: watery trembling eyes, big round tears running down both cheeks, a wobbly mouth',
  shock: 'shocked: eyes wide open with tiny pupils, mouth open in a small wavy shape, a few short surprise lines right above the head',
  angry: 'angry and sulking: brows pulled down towards the middle, cheeks puffed, mouth pressed into a small wavy line',
  love: 'touched and in love: big sparkling eyes with extra highlights, stronger pink blush, a small happy mouth, one small heart beside the head',
  sweat: 'embarrassed: looking sideways, a crooked little smile, one or two sweat drops beside the head',
};

export const CHARACTERS = [
  { id: 'chiikawa', name: '치이카와', faces: { cry: 'crying hard in the typical way of this character: eyes squeezed, large round tears streaming, a trembling wavy mouth', angry: 'trying to be brave: brows pulled together, eyes a little wet, mouth pressed into a small wavy line' } },
  { id: 'hachiware', name: '하치와레', faces: { neutral: 'exactly the same face as in the attached picture (open cheerful mouth)', 'mouth-open': 'the same face, only the mouth is CLOSED into a small "ω" shape', cry: 'crying but still trying to smile: wet eyes, big tears, a trembling open mouth' } },
  { id: 'usagi', name: '우사기', faces: { joy: 'wildly excited: eyes wide open and shining, a huge open shouting mouth', shock: 'frozen in surprise: round staring eyes with tiny pupils, mouth in a small "o", a few short surprise lines right above the head', angry: 'mischievous and annoyed: brows down, a triangular open mouth' } },
  { id: 'momonga', name: '모몽가', faces: { cry: 'dramatic crying to get attention: huge wet eyes looking up, fountains of tears, a wide open wailing mouth', love: 'begging to be adored: enormous sparkling eyes looking up, stronger blush, a tiny sweet smile, one small heart beside the head', angry: 'throwing a tantrum: brows down, cheeks puffed, a wide open complaining mouth' } },
  { id: 'kurimanju', name: '쿠리만쥬', faces: { joy: 'deeply satisfied after a good meal: eyes closed into content arcs, mouth open in a long happy sigh, one small white breath puff beside the mouth', cry: 'moved to quiet tears: eyes closed, one big tear on each cheek, a small smile' } },
  { id: 'rakko', name: '랏코', faces: { joy: 'a calm, proud smile: eyes closed into gentle arcs, a small open smile', cry: 'holding back tears: wet shining eyes, one tear on each cheek, mouth pressed together', angry: 'fierce fighter look: brows sharply down, narrowed eyes, clenched teeth' }, keep: 'The scar on the forehead, the scarf, the cape and the sword on the back stay exactly the same in all nine cells.' },
  { id: 'shisa', name: '시사', faces: {}, keep: 'The curly orange brows are part of the face: they move with the expression, but they never touch the eyes. The orange mane and the tail stay exactly the same.' },
  {
    id: 'pochette',
    name: '포셰트',
    body: true,
    faces: {
      neutral: 'exactly the same pose as in the attached picture',
      'eyes-closed': 'the same pose, only the head is slightly bowed',
      'mouth-open': 'the same pose, only one hand is raised to chest height with the palm up, as if explaining something',
      joy: 'both arms raised high in joy',
      cry: 'one forearm held in front of the visor, shoulders dropped, two big tear drops falling from the helmet',
      shock: 'leaning back with both hands raised in front of the chest, a few short surprise lines right above the helmet',
      angry: 'arms crossed firmly in front of the chest, a small anger mark beside the helmet',
      love: 'both hands gently holding the pink bear bag in front of the chest, one small heart beside the helmet',
      sweat: 'one hand scratching the back of the helmet, one or two sweat drops beside the helmet',
    },
    keep: 'This character wears a closed helmet, so the feeling is shown by the arms only. The legs, the helmet, the armour and the pink bear bag stay the same.',
  },
];

/** The complete prompt of one character. */
export function facesPrompt(c) {
  const f = { ...COMMON, ...c.faces };
  return [
    'Use the attached picture as the only reference for the character. Create ONE image: a sheet of exactly this same character in 3 columns and 3 rows, nine equal cells.',
    `In every cell draw the complete character from head to feet, front view, copied exactly from the attached picture: same head shape and proportions, same line colour and line thickness, same flat colours, same ${c.body ? 'legs, clothes and accessories' : 'arms, legs, ears and body'}. Same size in every cell, same place in every cell (centred, feet at the same height). ${c.body ? 'Only the pose of the arms and the head changes from cell to cell.' : 'ONLY THE FACE changes from cell to cell; arms, body and ears do not move at all.'}`,
    ...(c.keep ? [c.keep] : []),
    'The nine cells, from left to right, top to bottom:',
    ...CELLS.map(([id], i) => `${i + 1}. ${f[id]}`),
    'Leave a wide empty gap between the characters. Tears, sweat drops, hearts and lines stay close to their own character and never reach another cell.',
    'Background: one flat solid pure magenta (#FF00FF) everywhere. No grid lines, no frames, no numbers, no words, no shadows, no other objects. Portrait format 3:4, highest resolution available.',
  ].join('\n');
}

export function buildMarkdown() {
  const L = [];
  const p = (...s) => L.push(...s);
  p('# 표정 9개를 한 장에 — Gemini / ChatGPT용', '');
  p('캐릭터마다 **한 장**만 뽑으면 돼요. 가로 3칸 × 세로 3칸에 같은 캐릭터가 표정만 바꿔서 나와요. 자르는 일은 게임 쪽 도구가 해요.', '');
  p('## 하는 방법', '');
  p('1. 채팅에 보내 주셨던 **그 캐릭터 그림(자홍색 배경)** 을 첨부해요. 원작 그림이 있으면 두 번째로 같이 넣어도 좋아요.');
  p('2. 아래에서 그 캐릭터의 프롬프트를 **통째로 복사**해 붙여 넣어요.');
  p('3. 비율은 **3:4**, 크기는 고를 수 있으면 **가장 큰 것(4K)** 으로 해요. 한 장을 아홉 칸으로 나누기 때문에 클수록 선명해요.');
  p('4. 결과는 이 이름으로 보내 주세요: `ch-<이름>-faces.png`. 채팅에 그림과 캐릭터 이름만 적어 보내도 돼요.', '');
  p('## 받은 그림에서 볼 것', '');
  p('- 아홉 칸 모두 **몸 크기와 위치가 같은지** (다르면 표정이 바뀔 때 몸이 흔들려 보여요)');
  p('- 선·글자·숫자가 없고, 옆 칸과 **붙지 않았는지**');
  p('- 칸 순서가 아래 표와 같은지', '');
  p('| | 왼쪽 | 가운데 | 오른쪽 |', '|---|---|---|---|');
  for (let r = 0; r < 3; r++) p(`| ${['위', '가운데', '아래'][r]} | ${CELLS.slice(r * 3, r * 3 + 3).map(([, ko], i) => `${r * 3 + i + 1}. ${ko}`).join(' | ')} |`);
  p('', '이상하면 이 문장을 이어서 보내 보세요:', '');
  p('```text', 'Keep the character in all nine cells identical to the attached picture in size, position, proportions and line thickness. Only the face may differ. Nine separate characters on plain #FF00FF, 3 columns × 3 rows, no lines and no text.', '```', '');
  for (const c of CHARACTERS) {
    p(`## ${c.name} — \`ch-${c.id}-faces.png\``, '');
    if (c.body) p('얼굴이 투구에 가려져 있어서, 표정 대신 **팔 동작**으로 감정을 보여 줘요.', '');
    if (c.id === 'hachiware') p('기본 그림이 입을 벌리고 있어서, 3번 칸은 거꾸로 **입을 다문** 얼굴이에요. 두 얼굴을 번갈아 보여 주면 말하는 것처럼 보여요.', '');
    p('```text', facesPrompt(c), '```', '');
  }
  return L.join('\n');
}

export const buildJson = () => ({
  batch: 'characters-faces',
  note: 'One 3×3 sheet per character, made from its approved base picture. File name ch-<id>-faces.png; cells in reading order.',
  cells: CELLS.map(([id, label]) => ({ id, label })),
  items: CHARACTERS.map((c) => ({ id: `ch-${c.id}-faces`, label: `${c.name} 표정 9개`, aspect: '3:4', refs: [`ch-${c.id}-base`], prompt: facesPrompt(c) })),
});

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const i = process.argv.indexOf('--out');
  const dir = i > 0 ? process.argv[i + 1] : fileURLToPath(new URL('../docs/asset-requests/', import.meta.url));
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, 'characters-faces.md'), buildMarkdown());
  await writeFile(path.join(dir, 'characters-faces.json'), `${JSON.stringify(buildJson(), null, 2)}\n`);
  console.log(`characters-faces.md / .json — ${CHARACTERS.length}장`);
}
