# 말판 칸과 집 그리기 — Gemini / ChatGPT용

원작처럼 바꿀 말판 칸 그림 1장과, 두 모드의 집 그림 2장이에요. 모두 **3장**이고 한 장에 여러 개씩 들어 있어요. 자르고 크기를 맞추는 일은 게임 쪽 도구가 해요.

## 하는 방법

1. 채팅에 보내 주셨던 **치이카와 그림(자홍색 배경)** 을 첨부해요. 그림체의 참고용이에요.
2. 아래에서 프롬프트를 **통째로 복사**해 붙여 넣어요.
3. 비율은 장마다 적혀 있어요. 크기는 고를 수 있으면 **가장 큰 것(4K)** 으로 해요.
4. 채팅에 그림만 보내 주셔도 돼요. 파일로 보낼 때는 `tiles-1.png`, `houses-1.png`, `houses-2.png` 로 해 주세요.

## 받은 그림에서 볼 것

- 개수와 **순서**가 표와 같은지, 서로 붙지 않았는지
- 배경이 한 가지 자홍색이고 칸 선·글자·바닥 그림자가 없는지

이상하면 이 문장을 이어서 보내 보세요:

```text
Same drawings in the same order, but simpler and bolder: one bold even dark outline exactly like the attached picture, flat colours without shading, clear gaps, plain #FF00FF background, no floor, no lines and no text.
```

## 1번 — 말판 칸 그림 · `tiles-1.png` (가로 16:9)

원작처럼 말판 대부분을 이 그림들로 채워요. 칸 색은 게임이 칠하니까 그림만 있으면 돼요.

|   |   |   |   |
|---|---|---|---|
| 1. 하트 | 2. 왕하트 | 3. 별 (노랑 칸) | 4. 큰 별 (주황 칸) |
| 5. 왕별 (빨강 칸) | 6. 아슬아슬 | 7. 운없음 | 8. 운없음 (다른 안) |

```text
The attached picture shows a cartoon character. Use it ONLY as the reference for the drawing style. Do not draw that character, no people and no hands.
Create ONE image with eight separate little symbol characters in four columns and two rows: eight equal cells, one drawing in the middle of each cell, with clear empty space around it.
Style: exactly like the attached picture. One bold, even, very dark outline with the same thickness everywhere, flat soft colours, no gradients, no shading, at most one small white shine spot. Very simple, round and cute shapes with few details.
They are shown very small on a game board: each one must be readable at the size of a stamp. All have about the same height (75 % of the cell). The faces are as simple as the face of the attached character.
From left to right, top to bottom:
1. one plump white heart with a pink outline tint inside the dark line, a small happy face
2. a big strawberry-pink heart (soft warm pink, clearly different from the background colour) with a very happy laughing face and two tiny hearts in the same pink floating beside it
3. one plump pale-yellow star with rounded points and a calm little smile
4. one plump golden-yellow star winking with a big smile, and one tiny orange star beside it
5. one big shining golden star cheering with closed happy eyes and an open mouth, and three small yellow and orange stars around it
6. one round light-blue water drop, pointed at the top, with a nervous face: wide worried eyes, a wobbly mouth, one small sweat drop
7. one grumpy little storm cloud in light grey-violet with two tiny horns, a cross face, and one zigzag yellow lightning bolt below it
8. one round white cartoon ghost with two tiny purple horns, a mischievous grin and dizzy spiral eyes, not scary
Background: one flat solid pure magenta (#FF00FF) everywhere, also between separate parts. No floor, no shadow, no frame, no lines between the cells, no numbers, no text. Format 16:9, highest resolution available.
```

## 2번 — 치이카와 모드의 집 6채 · `houses-1.png` (가로 4:3)

집 이름은 이렇게 바뀔 예정이에요. 집 사기 화면, 내 집 마련 컷인, 결과 화면에 나와요.

|   |   |   |
|---|---|---|
| 1. 동굴 방 | 2. 숲속 오두막 | 3. 모두의 기숙사 |
| 4. 버섯 지붕 집 | 5. 별 전망 저택 | 6. 바닷가 오두막 |

```text
The attached picture shows a cartoon character. Use it ONLY as the reference for the drawing style. Do not draw that character, no people and no hands.
Create ONE image with six separate little houses in three columns and two rows: six equal cells, one drawing in the middle of each cell, with clear empty space around it.
Style: exactly like the attached picture. One bold, even, very dark outline with the same thickness everywhere, flat soft colours, no gradients, no shading, at most one small white shine spot. Very simple, round and cute shapes with few details.
Each house is complete, seen from the front and very slightly from above, standing alone without ground, garden or scenery except what is described. All have about the same height (80 % of the cell). The houses have no faces.
From left to right, top to bottom:
1. a tiny cosy cave home in a round grey rock: a small wooden round door, one little lit window, some moss and a flower on top
2. a small log cabin with a green moss roof, a little chimney with one puff of smoke, and a tiny bush beside the door
3. a friendly three-storey wooden dormitory with many small round windows, a shared balcony with laundry on a line, and a big front door
4. a round white cottage whose roof is one big red mushroom cap with white dots, a round window and a small wooden door
5. a tall elegant white mansion on a little hill with a round glass star observatory dome on top, a small telescope, blue roof parts and golden window light
6. a beach hut on short wooden stilts over a bit of sand, a straw roof, a hammock, one palm tree and a shell beside the steps
Background: one flat solid pure magenta (#FF00FF) everywhere, also between separate parts. No floor, no shadow, no frame, no lines between the cells, no numbers, no text. Format 4:3, highest resolution available.
```

## 3번 — 현실 모드의 집 6채 · `houses-2.png` (가로 4:3)

|   |   |   |
|---|---|---|
| 1. 원룸 | 2. 빌라 | 3. 아파트 |
| 4. 한옥 | 5. 펜트하우스 | 6. 제주 별장 |

```text
The attached picture shows a cartoon character. Use it ONLY as the reference for the drawing style. Do not draw that character, no people and no hands.
Create ONE image with six separate little houses in three columns and two rows: six equal cells, one drawing in the middle of each cell, with clear empty space around it.
Style: exactly like the attached picture. One bold, even, very dark outline with the same thickness everywhere, flat soft colours, no gradients, no shading, at most one small white shine spot. Very simple, round and cute shapes with few details.
Each house is complete, seen from the front and very slightly from above, standing alone without ground, garden or scenery except what is described. All have about the same height (80 % of the cell). The houses have no faces.
From left to right, top to bottom:
1. a small narrow Korean studio-flat building with three floors, beige bricks, one small balcony with a clothes rack
2. a low Korean "villa" apartment house with four floors, red bricks, small balconies, a rooftop water tank in green
3. two tall modern Korean apartment towers side by side, white with a light-blue stripe, many small windows, a few green trees at the bottom
4. a traditional Korean hanok house with a curved dark-grey tiled roof, wooden pillars, paper doors and a stone step with a pair of shoes
5. the top two floors of a luxury tower with big glass windows, a roof garden with a small pool and a parasol, golden details
6. a white Jeju holiday house with a round dark volcanic-stone wall, a tangerine tree with orange fruits and a small stone grandfather statue
Background: one flat solid pure magenta (#FF00FF) everywhere, also between separate parts. No floor, no shadow, no frame, no lines between the cells, no numbers, no text. Format 4:3, highest resolution available.
```
