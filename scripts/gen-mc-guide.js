// Request file for the two MC dogs in the line style of the roster characters (Gemini / ChatGPT, made by the user):
// docs/asset-requests/mc-redo.md + .json. Step 1 = one base picture per dog (photo of the dog + a roster picture for the style),
// step 2 = a 3×3 sheet of expressions, step 3 = a 3×1 sheet of poses. Cell order = MC_FACE_CELLS / MC_POSE_CELLS (the importer cuts
// `mc-<dog>-faces.png` / `mc-<dog>-poses.png` in that order). Usage: node scripts/gen-mc-guide.js [--out dir]
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const MC_FACE_CELLS = [
  ['neutral', '기본'],
  ['eyes-closed', '눈 감음'],
  ['mouth-open', '말하기'],
  ['joy', '기쁨'],
  ['surprise', '놀람'],
  ['sad', '슬픔'],
  ['angry', '화남'],
  ['proud', '자신만만'],
  ['sleepy', '졸림'],
];
export const MC_POSE_CELLS = [
  ['wave', '손 흔들기'],
  ['clap', '박수'],
  ['mic', '마이크 들기'],
];

const FACES = {
  neutral: 'exactly the same face as in the attached picture',
  'eyes-closed': 'the same face, only the eyes are gently closed (two short, softly curved lines)',
  joy: 'very happy: eyes closed into two upward arcs, a big open laughing mouth',
  surprise: 'surprised: eyes wide open with tiny pupils, mouth in a small open "o", a few short surprise lines right above the head',
  sad: 'sad: wet shining eyes looking down, brows raised in the middle, a small wobbly mouth, one tear',
  angry: 'annoyed: brows pulled down towards the middle, cheeks puffed, mouth pressed into a small wavy line',
  proud: 'proud: chin slightly up, eyes closed into confident arcs, a satisfied little smile, one small sparkle beside the head',
  sleepy: 'sleepy: half closed drowsy eyes, a small open mouth, one little sleep bubble at the nose',
};

export const DOGS = [
  {
    id: 'hoya',
    name: '호야',
    who: 'a boy Shih Tzu, the goofy, cheerful older brother',
    look: 'Coat: white and fluffy with a light cream tint on top of the head; floppy ears that are dark brown with a caramel patch where they join the head; a soft caramel patch around each eye; small black nose; white muzzle. The mouth is a little open and one tiny lower tooth and the tip of the tongue peek out, which gives a lovable silly look. Wears a small orange bandana around the neck. White fluffy tail.',
    faces: { 'mouth-open': 'the same face, only the mouth is CLOSED into a small "ω" shape' },
    openMouth: true,
  },
  {
    id: 'bomi',
    name: '봄이',
    who: 'a girl Shih Tzu, the calm, chic younger sister who is never impressed',
    look: 'Coat: black and white. Both floppy ears, the sides of the head and a mask around both eyes are black (drawn as a very dark grey, so that the dark outline and the eyes stay visible); a clean white stripe runs from between the eyes up over the forehead; white muzzle, white chest, white front legs; dark back; black nose. Because the mask is dark, the eyes have a thin white rim and a clear white highlight. Straight, slightly bored mouth, eyelids a little lowered. Wears a small violet bow tie (#7a4fc4, clearly different from the background). Fluffy tail.',
    faces: { 'mouth-open': 'the same face, only the mouth is open a little, as if talking', joy: 'happy in spite of herself: eyes closed into two upward arcs, an open smiling mouth' },
  },
];

const BG = 'Background: one flat solid pure magenta (#FF00FF) everywhere. No floor, no shadow, no frame, no text, no other objects.';

export function basePrompt(d) {
  return [
    `Picture 1 is a photo of my dog ${d.name} (${d.who}). Picture 2 shows a cartoon character: use it ONLY as the reference for the drawing style, do not draw that character.`,
    `Draw my dog as a mascot character in exactly the style of picture 2: the same thick, even, dark outline, flat colours without gradients and without drawn fur texture, the same soft round mochi shapes, simple shining eyes, pink blush with a few short lines on the cheeks, tiny arms and legs, the same proportions (the head is a little wider than the body, about half of the height).`,
    `The dog stands upright on two short legs like the character in picture 2, front view, arms hanging relaxed at the sides, looking at the viewer. Fluffiness is shown only by a few soft bumps in the outline (top of the head, cheeks, ears, tail).`,
    `It must be recognisable as this dog. ${d.look}`,
    `Complete figure from the top of the head to the feet, centred, with free space on all sides. ${BG} Portrait format 3:4, highest resolution available.`,
  ].join('\n');
}

const SAME = (what) => `draw the complete character from head to feet, copied exactly from the attached picture: same head shape and proportions, same markings, same line colour and line thickness, same flat colours, same accessory. Same size in every cell, same place in every cell (centred, feet at the same height). ${what}`;

export function facesPrompt(d) {
  const f = { ...FACES, ...d.faces };
  return [
    'Use the attached picture as the only reference for the character. Create ONE image: a sheet of exactly this same character in 3 columns and 3 rows, nine equal cells.',
    `In every cell ${SAME('ONLY THE FACE changes from cell to cell; arms, body, ears and tail do not move at all.')}`,
    'The nine cells, from left to right, top to bottom:',
    ...MC_FACE_CELLS.map(([id], i) => `${i + 1}. ${f[id]}`),
    'Leave a wide empty gap between the characters. Tears, sparkles and lines stay close to their own character and never reach another cell.',
    `${BG} No grid lines, no numbers. Portrait format 3:4, highest resolution available.`,
  ].join('\n');
}

export function posesPrompt(d) {
  return [
    'Use the attached picture as the only reference for the character. Create ONE image: exactly this same character three times side by side in one row, three equal cells.',
    `In every cell ${SAME('The face is friendly and the mouth is open as if talking to an audience; only the arms change.')}`,
    'The three cells, from left to right:',
    '1. waving: the arm on the right side of the picture is raised high and waves, the other arm hangs down',
    '2. clapping: both paws together in front of the chest, two short motion lines beside them',
    '3. host of a TV show: the arm on the right side of the picture holds a simple dark grey microphone in front of the mouth without covering the eyes, the other arm is stretched out to the side to present something',
    'Leave a wide empty gap between the characters.',
    `${BG} No grid lines, no numbers. Landscape format 16:9, highest resolution available.`,
  ].join('\n');
}

export function buildMarkdown() {
  const L = [];
  const p = (...s) => L.push(...s);
  p('# 호야 · 봄이 새로 그리기 — Gemini / ChatGPT용', '');
  p('치이카와 캐릭터들과 **같은 그림체**의 진행자로 바꾸는 요청서예요. 한 마리당 3장, 모두 **6장**이면 끝나요. 자르고 맞추는 일은 게임 쪽 도구가 해요.', '');
  p('| 순서 | 무엇 | 첨부할 그림 | 비율 | 파일 이름 |', '|---|---|---|---|---|');
  p('| 1 | 기본 그림 | 강아지 사진 + 치이카와 그림 | 3:4 | `mc-hoya-base.png`, `mc-bomi-base.png` |');
  p('| 2 | 표정 9개 한 장 | 1번에서 고른 그림 | 3:4 | `mc-hoya-faces.png`, `mc-bomi-faces.png` |');
  p('| 3 | 동작 3개 한 장 | 1번에서 고른 그림 | 16:9 | `mc-hoya-poses.png`, `mc-bomi-poses.png` |', '');
  p('- **1번이 마음에 들 때까지** 다시 뽑고, 그다음에 2·3번을 해요. 2·3번은 1번 그림을 그대로 따라 그려요.');
  p('- 크기는 고를 수 있으면 **가장 큰 것(4K)** 으로 해요. 채팅에 그림과 이름만 적어 보내도 돼요.');
  p('- 강아지 사진은 얼굴이 정면으로 잘 보이는 것 1~2장이 좋아요. 사진은 게임이나 저장소에 넣지 않아요.', '');
  p('## 받은 그림에서 볼 것', '');
  p('- 털을 한 올씩 그리지 않고 **치이카와 그림처럼 선이 굵고 색이 평평한지**');
  p('- 호야: 갈색 귀, 눈가의 연한 갈색, 주황 스카프 / 봄이: 검은 귀와 눈가, 이마의 흰 줄, 보라 나비넥타이');
  p('- 2·3번은 칸마다 **크기와 무늬가 같은지**, 옆 칸과 붙지 않았는지', '');
  p('그림체가 다르게 나오면 이 문장을 이어서 보내 보세요:', '');
  p('```text', 'Too detailed. Redraw it in exactly the drawing style of picture 2: one thick even dark outline, flat colours, no fur strokes, no shading, simple round mochi shapes. Keep the markings of my dog.', '```', '');
  p('무늬나 크기가 칸마다 다르면 이 문장을 보내 보세요:', '');
  p('```text', 'Keep the character identical to the attached picture in every cell: same size, same position, same markings, same line thickness. Separate characters on plain #FF00FF, no lines and no text.', '```', '');
  p('표정 순서', '', '| | 왼쪽 | 가운데 | 오른쪽 |', '|---|---|---|---|');
  for (let r = 0; r < 3; r++) p(`| ${['위', '가운데', '아래'][r]} | ${MC_FACE_CELLS.slice(r * 3, r * 3 + 3).map(([, ko], i) => `${r * 3 + i + 1}. ${ko}`).join(' | ')} |`);
  p('', `동작 순서: ${MC_POSE_CELLS.map(([, ko], i) => `${i + 1}. ${ko}`).join(' → ')}`, '');
  for (const d of DOGS) {
    p(`## ${d.name}`, '');
    p(`### 1. 기본 그림 — \`mc-${d.id}-base.png\``, '', `첨부: ① ${d.name} 사진 ② 치이카와 그림(자홍색 배경)`, '', '```text', basePrompt(d), '```', '');
    p(`### 2. 표정 9개 — \`mc-${d.id}-faces.png\``, '', '첨부: 1번에서 고른 그림');
    if (d.openMouth) p('', '기본 그림이 입을 벌리고 있어서, 3번 칸은 거꾸로 **입을 다문** 얼굴이에요.');
    p('', '```text', facesPrompt(d), '```', '');
    p(`### 3. 동작 3개 — \`mc-${d.id}-poses.png\``, '', '첨부: 1번에서 고른 그림', '', '```text', posesPrompt(d), '```', '');
  }
  return L.join('\n');
}

export const buildJson = () => ({
  batch: 'mc-redo',
  note: 'The two MC dogs in the line style of the roster characters. base = one figure, faces = 3×3 sheet, poses = 3×1 sheet; cells in reading order.',
  cells: { faces: MC_FACE_CELLS.map(([id, label]) => ({ id, label })), poses: MC_POSE_CELLS.map(([id, label]) => ({ id, label })) },
  items: DOGS.flatMap((d) => [
    { id: `mc-${d.id}-base`, label: `${d.name} 기본`, aspect: '3:4', refs: ['(photo of the dog)', 'ch-chiikawa-base'], prompt: basePrompt(d) },
    { id: `mc-${d.id}-faces`, label: `${d.name} 표정 9개`, aspect: '3:4', refs: [`mc-${d.id}-base`], prompt: facesPrompt(d) },
    { id: `mc-${d.id}-poses`, label: `${d.name} 동작 3개`, aspect: '16:9', refs: [`mc-${d.id}-base`], prompt: posesPrompt(d) },
  ]),
});

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const i = process.argv.indexOf('--out');
  const dir = i > 0 ? process.argv[i + 1] : fileURLToPath(new URL('../docs/asset-requests/', import.meta.url));
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, 'mc-redo.md'), buildMarkdown());
  await writeFile(path.join(dir, 'mc-redo.json'), `${JSON.stringify(buildJson(), null, 2)}\n`);
  console.log(`mc-redo.md / .json — ${buildJson().items.length}장`);
}
