# 호야 · 봄이 새로 그리기 — Gemini / ChatGPT용

치이카와 캐릭터들과 **같은 그림체**의 진행자로 바꾸는 요청서예요. 한 마리당 3장, 모두 **6장**이면 끝나요. 자르고 맞추는 일은 게임 쪽 도구가 해요.

| 순서 | 무엇 | 첨부할 그림 | 비율 | 파일 이름 |
|---|---|---|---|---|
| 1 | 기본 그림 | 강아지 사진 + 치이카와 그림 | 3:4 | `mc-hoya-base.png`, `mc-bomi-base.png` |
| 2 | 표정 9개 한 장 | 1번에서 고른 그림 | 3:4 | `mc-hoya-faces.png`, `mc-bomi-faces.png` |
| 3 | 동작 3개 한 장 | 1번에서 고른 그림 | 16:9 | `mc-hoya-poses.png`, `mc-bomi-poses.png` |

- **1번이 마음에 들 때까지** 다시 뽑고, 그다음에 2·3번을 해요. 2·3번은 1번 그림을 그대로 따라 그려요.
- 크기는 고를 수 있으면 **가장 큰 것(4K)** 으로 해요. 채팅에 그림과 이름만 적어 보내도 돼요.
- 강아지 사진은 얼굴이 정면으로 잘 보이는 것 1~2장이 좋아요. 사진은 게임이나 저장소에 넣지 않아요.

## 받은 그림에서 볼 것

- 털을 한 올씩 그리지 않고 **치이카와 그림처럼 선이 굵고 색이 평평한지**
- 호야: 갈색 귀, 눈가의 연한 갈색, 주황 스카프 / 봄이: 검은 귀와 눈가, 이마의 흰 줄, 보라 나비넥타이
- 2·3번은 칸마다 **크기와 무늬가 같은지**, 옆 칸과 붙지 않았는지

그림체가 다르게 나오면 이 문장을 이어서 보내 보세요:

```text
Too detailed. Redraw it in exactly the drawing style of picture 2: one thick even dark outline, flat colours, no fur strokes, no shading, simple round mochi shapes. Keep the markings of my dog.
```

무늬나 크기가 칸마다 다르면 이 문장을 보내 보세요:

```text
Keep the character identical to the attached picture in every cell: same size, same position, same markings, same line thickness. Separate characters on plain #FF00FF, no lines and no text.
```

표정 순서

| | 왼쪽 | 가운데 | 오른쪽 |
|---|---|---|---|
| 위 | 1. 기본 | 2. 눈 감음 | 3. 말하기 |
| 가운데 | 4. 기쁨 | 5. 놀람 | 6. 슬픔 |
| 아래 | 7. 화남 | 8. 자신만만 | 9. 졸림 |

동작 순서: 1. 손 흔들기 → 2. 박수 → 3. 마이크 들기

## 호야

### 1. 기본 그림 — `mc-hoya-base.png`

첨부: ① 호야 사진 ② 치이카와 그림(자홍색 배경)

```text
Picture 1 is a photo of my dog 호야 (a boy Shih Tzu, the goofy, cheerful older brother). Picture 2 shows a cartoon character: use it ONLY as the reference for the drawing style, do not draw that character.
Draw my dog as a mascot character in exactly the style of picture 2: the same thick, even, dark outline, flat colours without gradients and without drawn fur texture, the same soft round mochi shapes, simple shining eyes, pink blush with a few short lines on the cheeks, tiny arms and legs, the same proportions (the head is a little wider than the body, about half of the height).
The dog stands upright on two short legs like the character in picture 2, front view, arms hanging relaxed at the sides, looking at the viewer. Fluffiness is shown only by a few soft bumps in the outline (top of the head, cheeks, ears, tail).
It must be recognisable as this dog. Coat: white and fluffy with a light cream tint on top of the head; floppy ears that are dark brown with a caramel patch where they join the head; a soft caramel patch around each eye; small black nose; white muzzle. The mouth is a little open and one tiny lower tooth and the tip of the tongue peek out, which gives a lovable silly look. Wears a small orange bandana around the neck. White fluffy tail.
Complete figure from the top of the head to the feet, centred, with free space on all sides. Background: one flat solid pure magenta (#FF00FF) everywhere. No floor, no shadow, no frame, no text, no other objects. Portrait format 3:4, highest resolution available.
```

### 2. 표정 9개 — `mc-hoya-faces.png`

첨부: 1번에서 고른 그림

기본 그림이 입을 벌리고 있어서, 3번 칸은 거꾸로 **입을 다문** 얼굴이에요.

```text
Use the attached picture as the only reference for the character. Create ONE image: a sheet of exactly this same character in 3 columns and 3 rows, nine equal cells.
In every cell draw the complete character from head to feet, copied exactly from the attached picture: same head shape and proportions, same markings, same line colour and line thickness, same flat colours, same accessory. Same size in every cell, same place in every cell (centred, feet at the same height). ONLY THE FACE changes from cell to cell; arms, body, ears and tail do not move at all.
The nine cells, from left to right, top to bottom:
1. exactly the same face as in the attached picture
2. the same face, only the eyes are gently closed (two short, softly curved lines)
3. the same face, only the mouth is CLOSED into a small "ω" shape
4. very happy: eyes closed into two upward arcs, a big open laughing mouth
5. surprised: eyes wide open with tiny pupils, mouth in a small open "o", a few short surprise lines right above the head
6. sad: wet shining eyes looking down, brows raised in the middle, a small wobbly mouth, one tear
7. annoyed: brows pulled down towards the middle, cheeks puffed, mouth pressed into a small wavy line
8. proud: chin slightly up, eyes closed into confident arcs, a satisfied little smile, one small sparkle beside the head
9. sleepy: half closed drowsy eyes, a small open mouth, one little sleep bubble at the nose
Leave a wide empty gap between the characters. Tears, sparkles and lines stay close to their own character and never reach another cell.
Background: one flat solid pure magenta (#FF00FF) everywhere. No floor, no shadow, no frame, no text, no other objects. No grid lines, no numbers. Portrait format 3:4, highest resolution available.
```

### 3. 동작 3개 — `mc-hoya-poses.png`

첨부: 1번에서 고른 그림

```text
Use the attached picture as the only reference for the character. Create ONE image: exactly this same character three times side by side in one row, three equal cells.
In every cell draw the complete character from head to feet, copied exactly from the attached picture: same head shape and proportions, same markings, same line colour and line thickness, same flat colours, same accessory. Same size in every cell, same place in every cell (centred, feet at the same height). The face is friendly and the mouth is open as if talking to an audience; only the arms change.
The three cells, from left to right:
1. waving: the arm on the right side of the picture is raised high and waves, the other arm hangs down
2. clapping: both paws together in front of the chest, two short motion lines beside them
3. host of a TV show: the arm on the right side of the picture holds a simple dark grey microphone in front of the mouth without covering the eyes, the other arm is stretched out to the side to present something
Leave a wide empty gap between the characters.
Background: one flat solid pure magenta (#FF00FF) everywhere. No floor, no shadow, no frame, no text, no other objects. No grid lines, no numbers. Landscape format 16:9, highest resolution available.
```

## 봄이

### 1. 기본 그림 — `mc-bomi-base.png`

첨부: ① 봄이 사진 ② 치이카와 그림(자홍색 배경)

```text
Picture 1 is a photo of my dog 봄이 (a girl Shih Tzu, the calm, chic younger sister who is never impressed). Picture 2 shows a cartoon character: use it ONLY as the reference for the drawing style, do not draw that character.
Draw my dog as a mascot character in exactly the style of picture 2: the same thick, even, dark outline, flat colours without gradients and without drawn fur texture, the same soft round mochi shapes, simple shining eyes, pink blush with a few short lines on the cheeks, tiny arms and legs, the same proportions (the head is a little wider than the body, about half of the height).
The dog stands upright on two short legs like the character in picture 2, front view, arms hanging relaxed at the sides, looking at the viewer. Fluffiness is shown only by a few soft bumps in the outline (top of the head, cheeks, ears, tail).
It must be recognisable as this dog. Coat: black and white. Both floppy ears, the sides of the head and a mask around both eyes are black (drawn as a very dark grey, so that the dark outline and the eyes stay visible); a clean white stripe runs from between the eyes up over the forehead; white muzzle, white chest, white front legs; dark back; black nose. Because the mask is dark, the eyes have a thin white rim and a clear white highlight. Straight, slightly bored mouth, eyelids a little lowered. Wears a small violet bow tie (#7a4fc4, clearly different from the background). Fluffy tail.
Complete figure from the top of the head to the feet, centred, with free space on all sides. Background: one flat solid pure magenta (#FF00FF) everywhere. No floor, no shadow, no frame, no text, no other objects. Portrait format 3:4, highest resolution available.
```

### 2. 표정 9개 — `mc-bomi-faces.png`

첨부: 1번에서 고른 그림

```text
Use the attached picture as the only reference for the character. Create ONE image: a sheet of exactly this same character in 3 columns and 3 rows, nine equal cells.
In every cell draw the complete character from head to feet, copied exactly from the attached picture: same head shape and proportions, same markings, same line colour and line thickness, same flat colours, same accessory. Same size in every cell, same place in every cell (centred, feet at the same height). ONLY THE FACE changes from cell to cell; arms, body, ears and tail do not move at all.
The nine cells, from left to right, top to bottom:
1. exactly the same face as in the attached picture
2. the same face, only the eyes are gently closed (two short, softly curved lines)
3. the same face, only the mouth is open a little, as if talking
4. happy in spite of herself: eyes closed into two upward arcs, an open smiling mouth
5. surprised: eyes wide open with tiny pupils, mouth in a small open "o", a few short surprise lines right above the head
6. sad: wet shining eyes looking down, brows raised in the middle, a small wobbly mouth, one tear
7. annoyed: brows pulled down towards the middle, cheeks puffed, mouth pressed into a small wavy line
8. proud: chin slightly up, eyes closed into confident arcs, a satisfied little smile, one small sparkle beside the head
9. sleepy: half closed drowsy eyes, a small open mouth, one little sleep bubble at the nose
Leave a wide empty gap between the characters. Tears, sparkles and lines stay close to their own character and never reach another cell.
Background: one flat solid pure magenta (#FF00FF) everywhere. No floor, no shadow, no frame, no text, no other objects. No grid lines, no numbers. Portrait format 3:4, highest resolution available.
```

### 3. 동작 3개 — `mc-bomi-poses.png`

첨부: 1번에서 고른 그림

```text
Use the attached picture as the only reference for the character. Create ONE image: exactly this same character three times side by side in one row, three equal cells.
In every cell draw the complete character from head to feet, copied exactly from the attached picture: same head shape and proportions, same markings, same line colour and line thickness, same flat colours, same accessory. Same size in every cell, same place in every cell (centred, feet at the same height). The face is friendly and the mouth is open as if talking to an audience; only the arms change.
The three cells, from left to right:
1. waving: the arm on the right side of the picture is raised high and waves, the other arm hangs down
2. clapping: both paws together in front of the chest, two short motion lines beside them
3. host of a TV show: the arm on the right side of the picture holds a simple dark grey microphone in front of the mouth without covering the eyes, the other arm is stretched out to the side to present something
Leave a wide empty gap between the characters.
Background: one flat solid pure magenta (#FF00FF) everywhere. No floor, no shadow, no frame, no text, no other objects. No grid lines, no numbers. Landscape format 16:9, highest resolution available.
```
