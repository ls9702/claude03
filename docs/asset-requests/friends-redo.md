# 친구와 반려동물 새로 그리기 — Gemini / ChatGPT용

게임에서 만나는 친구(단짝 후보) 10종과 반려동물 8종이에요. 아직 옛날 그림이라 새 캐릭터 옆에 서면 혼자 달라 보여요. 한 장에 여러 마리씩, 18마리를 **3장**으로 끝내요. 자르고 크기를 맞추는 일은 게임 쪽 도구가 해요.

## 하는 방법

1. 채팅에 보내 주셨던 **치이카와 그림(자홍색 배경)** 을 첨부해요. 그림체와 몸 비율의 참고용이에요. 3장 모두 같은 그림을 첨부해요.
2. 아래에서 프롬프트를 **통째로 복사**해 붙여 넣어요.
3. 비율은 장마다 적혀 있어요. 크기는 고를 수 있으면 **가장 큰 것(4K)** 으로 해요.
4. 채팅에 그림만 보내 주셔도 돼요. 파일로 보낼 때는 `friends-1.png`, `friends-2.png`, `pets-1.png` 로 해 주세요.

## 받은 그림에서 볼 것

- 마릿수와 **순서**가 표와 같은지
- 서로 붙지 않았고 머리부터 발까지 다 나왔는지
- 친구들은 모두 **서 있고 손이 비어 있는지** (게임에서 안경이나 목도리를 씌워요)
- 배경이 한 가지 자홍색이고 칸 선이나 글자가 없는지

이상하면 이 문장을 이어서 보내 보세요:

```text
Same animals in the same order, but drawn exactly like the attached picture: one bold even dark outline, flat colours without shading, all the same size, clear gaps between them, plain #FF00FF background, no lines and no text.
```

## 1번 — 친구들 1 · `friends-1.png` (가로 4:3)

|   |   |   |
|---|---|---|
| 1. 🐧 펭귄 | 2. 🐹 햄스터 | 3. 🐥 오리 |
| 4. 🐼 판다 | 5. 🌰 다람쥐 | 6. 🐑 아기양 |

```text
The attached picture shows a cartoon character. Use it ONLY as the reference for the drawing style and the proportions. Do not draw that character itself.
Create ONE image with six different little animal characters in three columns and two rows: six equal cells, one animal in the middle of each cell, with clear empty space around it. No animal touches or crosses into another cell.
Style: exactly like the attached picture. The same bold, even, very dark outline with the same thickness on every animal, flat soft colours, no gradients, no shading, no drawn fur texture. Simple round mochi shapes, the same simple shining dark eyes, soft pink blush with a few short lines on the cheeks, a tiny mouth.
Body: every animal stands upright on two short legs like the attached character, front view, looking at the viewer, arms hanging relaxed at the sides, hands empty. The same proportions as the attached character: the head is a little wider than the body and about half of the whole height. All have the same height, and the feet of one row are on the same line. No clothes and no accessories.
The animals, from left to right, top to bottom:
1. a baby penguin: dark slate-blue back and head, white face patch and white belly, a tiny orange beak, two small flippers as arms, little orange feet
2. a hamster: golden-beige fur, white cheeks and belly, two tiny round ears, very puffy cheeks, no visible tail
3. a duckling: soft yellow all over, a small flat orange bill, a little tuft of three feathers on the head, tiny wings as arms, little orange feet
4. a panda: white head and belly, black round ears, a soft black patch around each eye with a clear white shine in the eye, black arms and legs
5. a squirrel: orange-brown fur, cream muzzle and belly, small pointed ears, one big bushy curled tail visible behind the body on the right side
6. a lamb: white woolly cloud-shaped fleece on the head and the body (soft bumps in the outline only), a pale beige face, two small drooping ears
Background: one flat solid pure magenta (#FF00FF) everywhere, also between the legs and between the figures. No floor, no shadow, no frame, no lines between the cells, no numbers, no text. Format 4:3, highest resolution available.
```

## 2번 — 친구들 2 · `friends-2.png` (정사각형 1:1)

|   |   |
|---|---|
| 1. 🐸 개구리 | 2. 🧸 아기곰 |
| 3. 🦊 여우 | 4. 🦉 부엉이 |

```text
The attached picture shows a cartoon character. Use it ONLY as the reference for the drawing style and the proportions. Do not draw that character itself.
Create ONE image with four different little animal characters in two columns and two rows: four equal cells, one animal in the middle of each cell, with clear empty space around it. No animal touches or crosses into another cell.
Style: exactly like the attached picture. The same bold, even, very dark outline with the same thickness on every animal, flat soft colours, no gradients, no shading, no drawn fur texture. Simple round mochi shapes, the same simple shining dark eyes, soft pink blush with a few short lines on the cheeks, a tiny mouth.
Body: every animal stands upright on two short legs like the attached character, front view, looking at the viewer, arms hanging relaxed at the sides, hands empty. The same proportions as the attached character: the head is a little wider than the body and about half of the whole height. All have the same height, and the feet of one row are on the same line. No clothes and no accessories.
The animals, from left to right, top to bottom:
1. a frog: fresh light green, a pale green belly, two round eye bumps on top of the head with the eyes in them, a wide gentle smile
2. a brown bear cub: warm brown fur, two round ears with a lighter inside, a light beige muzzle and belly
3. a fox: orange fur, white cheeks, muzzle and belly, two big pointed ears with a dark brown tip, one fluffy tail with a white tip visible behind the body on the right side
4. an owl: light brown, a cream heart-shaped face, two small pointed feather tufts, a tiny yellow beak, big round eyes, small wings as arms, a cream belly with a few small V marks
Background: one flat solid pure magenta (#FF00FF) everywhere, also between the legs and between the figures. No floor, no shadow, no frame, no lines between the cells, no numbers, no text. Format 1:1, highest resolution available.
```

## 3번 — 반려동물 · `pets-1.png` (가로 16:9)

|   |   |   |   |
|---|---|---|---|
| 1. 🐠 금붕어 | 2. 🐤 병아리 | 3. 🐢 거북이 | 4. 🦔 고슴도치 |
| 5. 🦜 앵무새 | 6. 🐁 기니피그 | 7. 🐶 강아지 | 8. 🐌 달팽이 |

```text
The attached picture shows a cartoon character. Use it ONLY as the reference for the drawing style and the proportions. Do not draw that character itself.
Create ONE image with eight different little animal characters in four columns and two rows: eight equal cells, one animal in the middle of each cell, with clear empty space around it. No animal touches or crosses into another cell.
Style: exactly like the attached picture. The same bold, even, very dark outline with the same thickness on every animal, flat soft colours, no gradients, no shading, no drawn fur texture. Simple round mochi shapes, the same simple shining dark eyes, soft pink blush with a few short lines on the cheeks, a tiny mouth.
They are small pets: each one is a complete little animal, even rounder and simpler than the attached character. All are drawn at about the same size (about 70 % of the cell height), complete, with a gentle, happy face.
The animals, from left to right, top to bottom:
1. a round orange goldfish seen from the side, looking to the left, short flowing tail fin and one small side fin, no water and no bowl
2. a tiny round yellow chick standing, small orange beak, stubby wings, two little orange feet
3. a little green turtle standing on four short legs, body turned slightly to the left, a round darker green shell with three simple shapes on it, a friendly smile
4. a little hedgehog sitting, cream face and belly, soft brown spines drawn as one rounded zigzag shape around the head and back, a tiny black nose
5. a round green parrot standing, yellow face, a small red crest of feathers on the head, a short curved beak, short tail
6. a plump guinea pig sitting, white with two tan patches, tiny folded ears, a pink nose, no tail
7. a small cream-coloured puppy sitting, floppy caramel-brown ears, a small round tail, a happy little mouth, no clothes and no collar
8. a small beige snail looking to the left, a round pink shell with one simple swirl, two short eye stalks, a sleepy smile
Background: one flat solid pure magenta (#FF00FF) everywhere, also between the legs and between the figures. No floor, no shadow, no frame, no lines between the cells, no numbers, no text. Format 16:9, highest resolution available.
```
