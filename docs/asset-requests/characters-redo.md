# 캐릭터 다시 그리기 — Gemini / ChatGPT용 (2026-12-25)

치이카와·하치와레·우사기 등이 **원작과 다르게 보인다**는 지적을 받아, 캐릭터 기본 그림 8장을 처음부터 다시 받기 위한 문서예요.

## 왜 원작 같지 않았나

지난번 프롬프트(제가 쓴 것)에 문제가 있었어요.

| 지난번 | 이번 |
|---|---|
| 생김새를 **글로만** 설명했어요 | **원작 그림을 첨부**하고, 그 그림을 그대로 따라 그리게 해요 |
| 모든 캐릭터를 치이카와 그림 한 장의 **자세·몸 크기에 맞추게** 했어요 | 캐릭터마다 자기 원작 그림의 비율을 따라요 |
| 팔을 몸에서 **떼라고** 해서 팔 벌린 쿠키 모양이 됐어요 | 팔은 자연스럽게 내려요 |
| 그 결과 몸이 길고, 눈에 회색 테가 생기고, 선이 보랏빛이 됐어요 | 프롬프트에 「이렇게 하지 말 것」으로 적었어요 |

## 하는 방법

1. 캐릭터마다 **원작 그림 1~3장**을 준비해요. 정면 전신이 가장 좋아요. 이 그림은 PC에만 두고 저장소에는 올리지 않아요.
2. Gemini나 ChatGPT에 원작 그림을 첨부하고 아래 프롬프트를 **영문 그대로** 붙여 넣어요.
3. 눈으로 보고 **「이 캐릭터다」 싶을 때까지** 다시 뽑아요. 비율이나 눈이 다르면 「Match the reference more closely: 다른 점」을 덧붙이면 돼요.
4. 파일 이름은 `ch-chiikawa-base.png`처럼 **id 그대로** 저장해서, zip으로 채팅에 올려 주세요.
5. **1단계 8장은 모두 받았어요.** 이제 표정([`characters-faces.md`](characters-faces.md))을 뽑을 차례예요.

> 2단계 편집은 Gemini를 추천해요. ChatGPT는 편집할 때 그림 전체를 조금씩 다시 그리는 편이라 겹쳐 쓰는 표정 그림이 어긋날 수 있어요.

## 1단계 — 기본 그림 8장

받은 그림: ✅ **8명 모두 받았어요** (2026-12-25)

### `ch-chiikawa-base` — 치이카와 기본

- 첨부: 치이카와 원작 그림 1~3장 (사용자 PC, 정면 전신이 가장 좋음)
- 비율: 3:4

```text
Copy the character from the attached reference picture(s) as faithfully as possible: the same head shape, the same head-to-body proportions, the same eyes (shape, size, distance, highlights), brows, mouth, blush, ears, tail, arms and legs, the same line colour and line thickness, the same flat colours. The reference decides everything; do not redesign, beautify or simplify it. (Only as a backup, in words: a very small round white creature, small round ears, short brows with a slightly worried look, solid dark round eyes with white highlights, pink blush with short slanted strokes, a tiny mouth.) Avoid these mistakes of the previous attempt: a long tall body (the head must be clearly wider and bigger than the body, the body short and small); arms stretched out sideways like a gingerbread man; ringed or grey irises instead of the solid dark eyes of the reference; an extra nose, chin line or neck line that the reference does not have; purple or pale outlines; a bear-like or human-like look. Output: ONE character, full body, facing the viewer, standing calmly on both feet with a neutral, gentle expression, both short arms visible and hanging naturally in front of or beside the body. Portrait 3:4, the whole character including ears and tail inside the frame with some empty space on every side, centred. Flat solid pure magenta background (#FF00FF) everywhere, no floor, no shadow, no text, no watermark, no other objects.
```

### `ch-hachiware-base` — 하치와레 기본

- 첨부: 하치와레 원작 그림 1~3장 (사용자 PC, 정면 전신이 가장 좋음)
- 비율: 3:4

```text
Copy the character from the attached reference picture(s) as faithfully as possible: the same head shape, the same head-to-body proportions, the same eyes (shape, size, distance, highlights), brows, mouth, blush, ears, tail, arms and legs, the same line colour and line thickness, the same flat colours. The reference decides everything; do not redesign, beautify or simplify it. (Only as a backup, in words: a small white cat-like creature with blue-grey ears and a blue-grey forehead pattern parted in the middle, a blue-grey tail, bright solid dark eyes, a cheerful mouth.) Avoid these mistakes of the previous attempt: a long tall body (the head must be clearly wider and bigger than the body, the body short and small); arms stretched out sideways like a gingerbread man; ringed or grey irises instead of the solid dark eyes of the reference; an extra nose, chin line or neck line that the reference does not have; purple or pale outlines; a bear-like or human-like look. Output: ONE character, full body, facing the viewer, standing calmly on both feet with a neutral, gentle expression, both short arms visible and hanging naturally in front of or beside the body. Portrait 3:4, the whole character including ears and tail inside the frame with some empty space on every side, centred. Flat solid pure magenta background (#FF00FF) everywhere, no floor, no shadow, no text, no watermark, no other objects.
```

### `ch-usagi-base` — 우사기 기본

- 첨부: 우사기 원작 그림 1~3장 (사용자 PC, 정면 전신이 가장 좋음)
- 비율: 3:4

```text
Copy the character from the attached reference picture(s) as faithfully as possible: the same head shape, the same head-to-body proportions, the same eyes (shape, size, distance, highlights), brows, mouth, blush, ears, tail, arms and legs, the same line colour and line thickness, the same flat colours. The reference decides everything; do not redesign, beautify or simplify it. (Only as a backup, in words: a small cream-yellow rabbit-like creature with two long upright ears, pink inside the ears, solid dark eyes, a lively open mouth, a mischievous energetic look.) Avoid these mistakes of the previous attempt: a long tall body (the head must be clearly wider and bigger than the body, the body short and small); arms stretched out sideways like a gingerbread man; ringed or grey irises instead of the solid dark eyes of the reference; an extra nose, chin line or neck line that the reference does not have; purple or pale outlines; a bear-like or human-like look. Output: ONE character, full body, facing the viewer, standing calmly on both feet with a neutral, gentle expression, both short arms visible and hanging naturally in front of or beside the body. Portrait 3:4, the whole character including ears and tail inside the frame with some empty space on every side, centred. Flat solid pure magenta background (#FF00FF) everywhere, no floor, no shadow, no text, no watermark, no other objects.
```

### `ch-momonga-base` — 모몽가 기본

- 첨부: 모몽가 원작 그림 1~3장 (사용자 PC, 정면 전신이 가장 좋음)
- 비율: 3:4

```text
Copy the character from the attached reference picture(s) as faithfully as possible: the same head shape, the same head-to-body proportions, the same eyes (shape, size, distance, highlights), brows, mouth, blush, ears, tail, arms and legs, the same line colour and line thickness, the same flat colours. The reference decides everything; do not redesign, beautify or simplify it. (Only as a backup, in words: a small round white flying squirrel, large upright ears with pale-blue insides, very big glossy dark eyes looking up, a small pale-blue nose, a big fluffy pale-blue tail with darker stripes.) Avoid these mistakes of the previous attempt: a long tall body (the head must be clearly wider and bigger than the body, the body short and small); arms stretched out sideways like a gingerbread man; ringed or grey irises instead of the solid dark eyes of the reference; an extra nose, chin line or neck line that the reference does not have; purple or pale outlines; a bear-like or human-like look. Output: ONE character, full body, facing the viewer, standing calmly on both feet with a neutral, gentle expression, both short arms visible and hanging naturally in front of or beside the body. Portrait 3:4, the whole character including ears and tail inside the frame with some empty space on every side, centred. Flat solid pure magenta background (#FF00FF) everywhere, no floor, no shadow, no text, no watermark, no other objects.
```

### `ch-kurimanju-base` — 쿠리만쥬 기본

- 첨부: 쿠리만쥬 원작 그림 1~3장 (사용자 PC, 정면 전신이 가장 좋음)
- 비율: 3:4

```text
Copy the character from the attached reference picture(s) as faithfully as possible: the same head shape, the same head-to-body proportions, the same eyes (shape, size, distance, highlights), brows, mouth, blush, ears, tail, arms and legs, the same line colour and line thickness, the same flat colours. The reference decides everything; do not redesign, beautify or simplify it. (Only as a backup, in words: a chestnut-bun creature: warm beige body, glossy brown top of the head, small round ears, narrow satisfied eyes.) Avoid these mistakes of the previous attempt: a long tall body (the head must be clearly wider and bigger than the body, the body short and small); arms stretched out sideways like a gingerbread man; ringed or grey irises instead of the solid dark eyes of the reference; an extra nose, chin line or neck line that the reference does not have; purple or pale outlines; a bear-like or human-like look. Output: ONE character, full body, facing the viewer, standing calmly on both feet with a neutral, gentle expression, both short arms visible and hanging naturally in front of or beside the body. Portrait 3:4, the whole character including ears and tail inside the frame with some empty space on every side, centred. Flat solid pure magenta background (#FF00FF) everywhere, no floor, no shadow, no text, no watermark, no other objects.
```

### `ch-rakko-base` — 랏코 기본

- 첨부: 랏코 원작 그림 1~3장 (사용자 PC, 정면 전신이 가장 좋음)
- 비율: 3:4

```text
Copy the character from the attached reference picture(s) as faithfully as possible: the same head shape, the same head-to-body proportions, the same eyes (shape, size, distance, highlights), brows, mouth, blush, ears, tail, arms and legs, the same line colour and line thickness, the same flat colours. The reference decides everything; do not redesign, beautify or simplify it. (Only as a backup, in words: a sea-otter creature: brown body, lighter face, small dark nose, calm confident look.) Avoid these mistakes of the previous attempt: a long tall body (the head must be clearly wider and bigger than the body, the body short and small); arms stretched out sideways like a gingerbread man; ringed or grey irises instead of the solid dark eyes of the reference; an extra nose, chin line or neck line that the reference does not have; purple or pale outlines; a bear-like or human-like look. Output: ONE character, full body, facing the viewer, standing calmly on both feet with a neutral, gentle expression, both short arms visible and hanging naturally in front of or beside the body. Portrait 3:4, the whole character including ears and tail inside the frame with some empty space on every side, centred. Flat solid pure magenta background (#FF00FF) everywhere, no floor, no shadow, no text, no watermark, no other objects.
```

### `ch-shisa-base` — 시사 기본

- 첨부: 시사 원작 그림 1~3장 (사용자 PC, 정면 전신이 가장 좋음)
- 비율: 3:4

```text
Copy the character from the attached reference picture(s) as faithfully as possible: the same head shape, the same head-to-body proportions, the same eyes (shape, size, distance, highlights), brows, mouth, blush, ears, tail, arms and legs, the same line colour and line thickness, the same flat colours. The reference decides everything; do not redesign, beautify or simplify it. (Only as a backup, in words: a golden-orange lion-dog creature with a curly mane around the face, thick brows, an earnest look.) Avoid these mistakes of the previous attempt: a long tall body (the head must be clearly wider and bigger than the body, the body short and small); arms stretched out sideways like a gingerbread man; ringed or grey irises instead of the solid dark eyes of the reference; an extra nose, chin line or neck line that the reference does not have; purple or pale outlines; a bear-like or human-like look. Output: ONE character, full body, facing the viewer, standing calmly on both feet with a neutral, gentle expression, both short arms visible and hanging naturally in front of or beside the body. Portrait 3:4, the whole character including ears and tail inside the frame with some empty space on every side, centred. Flat solid pure magenta background (#FF00FF) everywhere, no floor, no shadow, no text, no watermark, no other objects.
```

### `ch-pochette-base` — 포셰트 기본

- 첨부: 포셰트 원작 그림 1~3장 (사용자 PC, 정면 전신이 가장 좋음)
- 비율: 3:4

```text
Copy the character from the attached reference picture(s) as faithfully as possible: the same head shape, the same head-to-body proportions, the same eyes (shape, size, distance, highlights), brows, mouth, blush, ears, tail, arms and legs, the same line colour and line thickness, the same flat colours. The reference decides everything; do not redesign, beautify or simplify it. (Only as a backup, in words: the character shown in the reference picture.) Avoid these mistakes of the previous attempt: a long tall body (the head must be clearly wider and bigger than the body, the body short and small); arms stretched out sideways like a gingerbread man; ringed or grey irises instead of the solid dark eyes of the reference; an extra nose, chin line or neck line that the reference does not have; purple or pale outlines; a bear-like or human-like look. Output: ONE character, full body, facing the viewer, standing calmly on both feet with a neutral, gentle expression, both short arms visible and hanging naturally in front of or beside the body. Portrait 3:4, the whole character including ears and tail inside the frame with some empty space on every side, centred. Flat solid pure magenta background (#FF00FF) everywhere, no floor, no shadow, no text, no watermark, no other objects.
```

## 2단계 — 표정과 팔 (기본 그림이 통과한 캐릭터만, 캐릭터당 9장)

> **표정은 [`characters-faces.md`](characters-faces.md)로 뽑아 주세요.** 캐릭터마다 한 장에 표정 9개가 나와서 훨씬 빨라요. 아래의 한 장씩 뽑는 방법은 예비용이고, 여기서는 **팔 없음**(`noarms`)만 따로 필요해요 (인사·만세 때 팔이 움직이게 하는 그림).

방금 만든 `ch-<이름>-base.png`를 첨부하고 아래 문장을 써요. `<이름>`은 chiikawa, hachiware, usagi, momonga, kurimanju, rakko, shisa, pochette예요 (갑옷씨 포셰트는 얼굴이 가려져 있어서 표정 편집이 필요 없어요).

| 파일 이름 | 내용 |
|---|---|
| `ch-<이름>-noarms.png` | 팔 없음 |
| `ch-<이름>-eyes-closed.png` | 눈 감음 |
| `ch-<이름>-mouth-open.png` | 입 벌림 |
| `ch-<이름>-expr-joy.png` | 기쁨 |
| `ch-<이름>-expr-cry.png` | 울음 |
| `ch-<이름>-expr-shock.png` | 놀람 |
| `ch-<이름>-expr-angry.png` | 화남 |
| `ch-<이름>-expr-love.png` | 두근 |
| `ch-<이름>-expr-sweat.png` | 진땀 |

**팔 없음** (`noarms`)

```text
Edit the attached picture. Keep EVERYTHING exactly the same — the same character, position, size, line, colours, magenta background and framing — and change ONLY what is described here: remove both arms so that the body outline continues smoothly where the arms were.
```

**눈 감음** (`eyes-closed`)

```text
Edit the attached picture. Keep EVERYTHING exactly the same — the same character, position, size, line, colours, magenta background and framing — and change ONLY what is described here: the eyes are gently closed (two small curved lines).
```

**입 벌림** (`mouth-open`)

```text
Edit the attached picture. Keep EVERYTHING exactly the same — the same character, position, size, line, colours, magenta background and framing — and change ONLY what is described here: the mouth is slightly open as if talking.
```

**기쁨** (`expr-joy`)

```text
Edit the attached picture. Keep EVERYTHING exactly the same — the same character, position, size, line, colours, magenta background and framing — and change ONLY what is described here: a very happy face in the way the original character laughs. Arms, body, ears and tail stay exactly where they are.
```

**울음** (`expr-cry`)

```text
Edit the attached picture. Keep EVERYTHING exactly the same — the same character, position, size, line, colours, magenta background and framing — and change ONLY what is described here: a crying face in the way the original character cries: big tears. Arms, body, ears and tail stay exactly where they are.
```

**놀람** (`expr-shock`)

```text
Edit the attached picture. Keep EVERYTHING exactly the same — the same character, position, size, line, colours, magenta background and framing — and change ONLY what is described here: a shocked face in the way the original character is startled. Arms, body, ears and tail stay exactly where they are.
```

**화남** (`expr-angry`)

```text
Edit the attached picture. Keep EVERYTHING exactly the same — the same character, position, size, line, colours, magenta background and framing — and change ONLY what is described here: an angry, sulking face. Arms, body, ears and tail stay exactly where they are.
```

**두근** (`expr-love`)

```text
Edit the attached picture. Keep EVERYTHING exactly the same — the same character, position, size, line, colours, magenta background and framing — and change ONLY what is described here: a smitten face: sparkling eyes and stronger blush. Arms, body, ears and tail stay exactly where they are.
```

**진땀** (`expr-sweat`)

```text
Edit the attached picture. Keep EVERYTHING exactly the same — the same character, position, size, line, colours, magenta background and framing — and change ONLY what is described here: an embarrassed face with one sweat drop beside the head. Arms, body, ears and tail stay exactly where they are.
```

쿠리만쥬는 원래 눈이 가늘어서 「눈 감음」은 건너뛰어도 돼요.

프롬프트 전체는 `characters-redo.json`에도 들어 있어요.
