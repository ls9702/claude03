// Request file for the props the characters wear and hold, redrawn in the line style of the new character pictures (Gemini / ChatGPT,
// made by the user): docs/asset-requests/props-redo.md + .json — several props per picture. The importer cuts `props-<n>.png` into
// cells in SHEETS order (reading order). Usage: node scripts/gen-props-guide.js [--out dir]
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const WORN = 'exactly as it looks from the front when worn, but without any head or body';

/** One delivered picture each: grid [columns, rows], cells in reading order {id: props.json id, d: drawing description}. */
export const SHEETS = [
  {
    n: 1,
    title: '모자·머리 장식',
    grid: [3, 3],
    cells: [
      { id: 'ribbon', d: 'a big soft hair bow, pink, two round loops and two short tails' },
      { id: 'flower_pin', d: 'one simple pink flower hair pin with five round petals and a yellow centre' },
      { id: 'beanie', d: `a sky-blue knitted beanie with a folded white brim and a round white pompom, ${WORN}` },
      { id: 'straw_hat', d: `a round straw sun hat with a wide brim and a red ribbon band, ${WORN}` },
      { id: 'crown', d: 'a small golden crown with three points and three round red jewels, front view' },
      { id: 'headband', d: `a thin pink headband arch with one red heart on top, ${WORN}` },
      { id: 'beret', d: `a soft red artist beret, tilted a little, with a tiny stem on top, ${WORN}` },
      { id: 'party_hat', d: 'a cone party hat with sky-blue and white stripes and a yellow pompom on top, front view' },
      { id: 'flower_crown', d: `a flower crown: a gently curved arch of small pink, yellow and white flowers with a few green leaves, ${WORN}` },
    ],
  },
  {
    n: 2,
    title: '투구·수건·안경·목 장식',
    grid: [3, 3],
    cells: [
      { id: 'armor_helmet', d: `a small round grey iron helmet, open at the front, with a rim, a few rivets and a tiny red crest, ${WORN}` },
      { id: 'head_towel', d: `a white towel with one blue stripe tied around the head like a ramen cook, knot on the right side, ${WORN}` },
      { id: 'round_glasses', d: 'round glasses with a thin dark-brown frame, front view; the lenses are empty holes that show the plain magenta background' },
      { id: 'sunglasses', d: 'small black sunglasses with one short white shine line on each lens, front view' },
      { id: 'star_glasses', d: 'yellow star-shaped party glasses, front view; the middle of each star is an empty hole that shows the plain magenta background' },
      { id: 'mask', d: 'a white face mask with two soft folds and a thin ear loop on the left and on the right, front view' },
      { id: 'heart_sticker', d: 'two small separate pink hearts side by side, with a gap between them three times as wide as one heart' },
      { id: 'bow_tie', d: 'a red bow tie, front view' },
      { id: 'bell_collar', d: 'a red ribbon collar, a gently curved band with one round golden bell in the middle, front view' },
    ],
  },
  {
    n: 3,
    title: '손에 드는 긴 물건',
    grid: [4, 2],
    cells: [
      { id: 'balloon', d: 'one round red balloon with a white shine spot and a thin wavy string hanging straight down' },
      { id: 'flower', d: 'one pink tulip with a green stem and two leaves, upright' },
      { id: 'lollipop', d: 'a big round pink and white swirl lollipop on a white stick, upright' },
      { id: 'wand', d: 'a toy magic wand, a white stick with a yellow star on top, upright' },
      { id: 'fishing_rod', d: 'a short bamboo fishing rod leaning to the right, with a thin line and a small red float' },
      { id: 'umbrella', d: 'an open sky-blue umbrella seen from the side, straight handle with a hook, upright' },
      { id: 'sasumata', d: 'a sasumata: a long straight wooden pole with a big U-shaped grey metal fork at the top, upright' },
      { id: 'cane', d: 'a plain wooden walking cane with a round hook handle, upright' },
    ],
  },
  {
    n: 4,
    title: '목도리·등에 메는 것',
    grid: [3, 3],
    cells: [
      { id: 'scarf', d: `a cosy red knitted scarf wrapped once, one short end with a fringe hanging down on the right, ${WORN}` },
      { id: 'bandana', d: `an orange triangle bandana with a few white dots, the point hanging down in front, ${WORN}` },
      { id: 'necklace', d: `a short pearl necklace, a gentle U-shaped curve of round white pearls, ${WORN}` },
      { id: 'book', d: 'a small open blue book with white pages, seen from the front, slightly tilted' },
      { id: 'backpack', d: 'a small round orange backpack with one front pocket, seen from behind, no straps visible' },
      { id: 'cape', d: 'a short red hero cape spread out behind an invisible person, seen from the front: narrow at the top, wide and softly waved at the bottom' },
      { id: 'wings', d: 'a pair of small white angel wings, the left wing and the right wing mirrored, with an empty gap between them' },
      { id: 'teddy_bag', d: 'a brown teddy-bear shaped backpack with round ears and a simple cute face, seen from behind the wearer, no straps visible' },
      { id: 'guitar', d: 'a small orange-brown acoustic guitar, upright, the neck leaning a little to the right' },
    ],
  },
  {
    n: 5,
    title: '성장·직업 모자',
    grid: [3, 3],
    cells: [
      { id: 'bonnet', d: `a pale-pink frilly baby bonnet, a soft round arch with ruffles and a small bow, open in the middle where the face is, ${WORN}` },
      { id: 'yellow_hat', d: `a yellow Japanese elementary-school hat, round with a short brim, ${WORN}` },
      { id: 'school_cap', d: `a navy school uniform cap with a small gold badge and a black peak, ${WORN}` },
      { id: 'knit_cap', d: `a red knitted winter cap with ear flaps, two braided strings and a white pompom, ${WORN}` },
      { id: 'baseball_cap', d: `a blue baseball cap with a white front panel and a blue peak, ${WORN}` },
      { id: 'chef_hat', d: `a tall puffy white chef hat, ${WORN}` },
      { id: 'police_cap', d: `a navy police cap with a gold star badge and a black peak, ${WORN}` },
      { id: 'head_mirror', d: `a thin grey headband with one round silver doctor's mirror in the middle, ${WORN}` },
      { id: 'headset', d: `a dark-grey gaming headset, an arch with one round ear cushion on each side and a small microphone on the left, ${WORN}` },
    ],
  },
  {
    n: 6,
    title: '성장·직업 얼굴·목',
    grid: [3, 3],
    cells: [
      { id: 'space_helmet', d: `a big round white astronaut helmet, a thick white ring with small grey details; the whole window in the middle is an empty hole that shows the plain magenta background, ${WORN}` },
      { id: 'fighter_headband', d: `a white cloth headband with one red circle in the middle and two short ends fluttering on the right, ${WORN}` },
      { id: 'pacifier', d: 'a sky-blue baby pacifier with a yellow ring, front view' },
      { id: 'beard', d: 'a long fluffy white beard with a moustache, wavy and pointed at the bottom, front view' },
      { id: 'necktie', d: 'a neat blue necktie with a knot, hanging straight down, front view' },
      { id: 'id_card', d: 'a blue lanyard hanging in a V shape with a white ID card at the bottom; the card shows a tiny smiling face icon and two lines, no letters' },
      { id: 'sash', d: 'a white sash band running diagonally from the upper left to the lower right with a red rosette in the middle, no letters' },
      { id: 'stethoscope', d: `a grey stethoscope hanging around the neck in a U shape with a round silver chest piece, ${WORN}` },
      { id: 'apron', d: `a small green work apron with a neck strap and one front pocket, ${WORN}` },
    ],
  },
  {
    n: 7,
    title: '직업 도구 (작은 것)',
    grid: [3, 3],
    cells: [
      { id: 'soccer_ball', d: 'a white soccer ball with simple black patches' },
      { id: 'script', d: 'a rolled-up cream paper script tied with a red ribbon, a few plain lines, no letters' },
      { id: 'mic', d: 'a pink handheld microphone with a grey round head, upright' },
      { id: 'camera', d: 'a small dark-grey photo camera with one big round lens, front view' },
      { id: 'flask', d: 'a glass lab flask half filled with green liquid and three bubbles; the glass is pale white' },
      { id: 'key_ring', d: 'a big golden ring with three different keys hanging from it' },
      { id: 'sparkle_mic', d: 'a gold and pink stage microphone with two small yellow sparkles beside it, upright' },
      { id: 'golden_mic', d: 'a shiny golden classic broadcast microphone on a short stand, front view' },
      { id: 'pen', d: 'a thick drawing pen with a dark body and a silver nib, leaning to the right' },
    ],
  },
  {
    n: 8,
    title: '직업 도구 (큰 것)·등',
    grid: [4, 2],
    cells: [
      { id: 'bat', d: 'a wooden baseball bat, upright' },
      { id: 'ladle', d: 'a big silver soup ladle, upright with the bowl at the top' },
      { id: 'hammer', d: "a small blacksmith's hammer with a wooden handle and a grey head, upright" },
      { id: 'turner', d: 'a flat metal pancake turner with three slots and a black handle, upright with the blade at the top' },
      { id: 'school_backpack', d: 'a boxy red Japanese school backpack (randoseru), seen from behind, no straps visible' },
      { id: 'weed_basket', d: 'a woven basket full of green pulled weeds with one small yellow flower' },
      { id: 'delivery_box', d: 'a brown cardboard delivery box with a strip of tape, front view' },
      { id: 'armor_plate', d: `a simple grey iron breastplate with shoulder straps and four rivets, ${WORN}` },
    ],
  },
];

const NUM = { 2: 'two', 3: 'three', 4: 'four', 8: 'eight', 9: 'nine' };

/** The complete prompt of one sheet. */
export function propsPrompt(s) {
  const [cols, rows] = s.grid;
  const total = cols * rows;
  return [
    'The attached picture shows a character. Use it ONLY as the reference for the drawing style. Do not draw the character itself, no person and no hands.',
    `Create ONE image: ${NUM[total]} separate objects in ${cols} columns and ${rows} rows, ${NUM[total]} equal cells, one object in the middle of each cell.`,
    'Style: exactly like the attached picture. One bold, slightly wobbly hand-drawn outline in the same very dark brown, flat soft colours, no gradients, no shading, at most one small white shine spot. Very simple, round and cute shapes with few details, like the little belongings in a gentle Japanese comic. The outline has the same thickness on every object and is clearly bold, because the objects are shown small.',
    'The objects, from left to right, top to bottom:',
    ...s.cells.map((c, i) => `${i + 1}. ${c.d}`),
    'Every object is complete, fills about 70 % of its cell and has a closed outline all around. Leave a wide empty gap between the objects; nothing touches or reaches another cell.',
    `Background: one flat solid pure magenta (#FF00FF) everywhere, also inside every hole and gap of an object. Never use magenta or purple in an object. No grid lines, no frames, no numbers, no words, no shadows. ${cols > rows ? 'Landscape format 4:3' : 'Square format 1:1'}, highest resolution available.`,
  ].join('\n');
}

export function buildMarkdown(props) {
  const by = new Map(props.map((p) => [p.id, p]));
  const L = [];
  const p = (...s) => L.push(...s);
  p('# 소품 새로 그리기 — Gemini / ChatGPT용', '');
  p(`캐릭터가 쓰고 들고 메는 소품 ${SHEETS.reduce((n, s) => n + s.cells.length, 0)}개를 새 캐릭터 그림체에 맞춰 다시 그려요. 한 장에 8~9개씩, **모두 ${SHEETS.length}장**이에요. 자르고 캐릭터에 맞게 붙이는 일은 게임 쪽 도구가 해요.`, '');
  p('**1~4번 장부터** 해 주세요. 플레이어가 직접 고르는 소품이라 가장 자주 보여요. 5~8번은 시대·직업에 따라 자동으로 입는 소품이에요.', '');
  p('## 하는 방법', '');
  p('1. 채팅에 보내 주셨던 **치이카와 그림(자홍색 배경)** 을 첨부해요. 그림체를 맞추는 참고용이에요. 여덟 장 모두 같은 그림을 첨부하면 선 굵기와 색이 통일돼요.');
  p('2. 아래에서 프롬프트를 **통째로 복사**해 붙여 넣어요.');
  p('3. 비율은 장마다 적혀 있어요 (정사각형 1:1 또는 가로 4:3). 크기는 고를 수 있으면 **가장 큰 것(4K)** 으로 해요.');
  p('4. 결과는 `props-1.png` … `props-8.png` 로 보내 주세요. 채팅에 그림과 「소품 1」처럼 번호만 적어 보내도 돼요.', '');
  p('## 받은 그림에서 볼 것', '');
  p('- 물건 개수와 **순서**가 표와 같은지');
  p('- 옆 물건과 붙지 않았는지, 글자·숫자·칸 선이 없는지');
  p('- 안경알처럼 뚫린 곳이 **자홍색**으로 보이는지', '');
  p('이상하면 이 문장을 이어서 보내 보세요:', '');
  p('```text', 'Same objects in the same order, but thicker and simpler: one bold dark-brown outline exactly like the attached picture, flat colours, plain #FF00FF background, clear gaps between the objects, no lines and no text.', '```', '');
  for (const s of SHEETS) {
    p(`## ${s.n}번 — ${s.title} · \`props-${s.n}.png\` (${s.grid[0] > s.grid[1] ? '가로 4:3' : '정사각형 1:1'})`, '');
    p(`| ${Array.from({ length: s.grid[0] }, () => ' ').join(' | ')} |`, `|${'---|'.repeat(s.grid[0])}`);
    for (let r = 0; r < s.grid[1]; r++) p(`| ${s.cells.slice(r * s.grid[0], (r + 1) * s.grid[0]).map((c, i) => `${r * s.grid[0] + i + 1}. ${by.get(c.id).icon} ${by.get(c.id).name}`).join(' | ')} |`);
    p('', '```text', propsPrompt(s), '```', '');
  }
  return L.join('\n');
}

export const buildJson = () => ({
  batch: 'props-redo',
  note: 'Props in the line style of the redrawn characters, several per picture. File name props-<n>.png; cells in reading order.',
  items: SHEETS.map((s) => ({ id: `props-${s.n}`, label: s.title, aspect: s.grid[0] > s.grid[1] ? '4:3' : '1:1', grid: s.grid, cells: s.cells.map((c) => c.id), refs: ['ch-chiikawa-base'], prompt: propsPrompt(s) })),
});

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const i = process.argv.indexOf('--out');
  const dir = i > 0 ? process.argv[i + 1] : fileURLToPath(new URL('../docs/asset-requests/', import.meta.url));
  const { props } = JSON.parse(await readFile(new URL('../server/data/props.json', import.meta.url), 'utf8'));
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, 'props-redo.md'), buildMarkdown(props));
  await writeFile(path.join(dir, 'props-redo.json'), `${JSON.stringify(buildJson(), null, 2)}\n`);
  console.log(`props-redo.md / .json — ${SHEETS.length}장, 소품 ${SHEETS.reduce((n, s) => n + s.cells.length, 0)}개`);
}
