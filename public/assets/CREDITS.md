# 에셋 출처와 라이선스 (third-party assets)

이 게임에 들어 있는 외부 에셋 목록입니다. CC0 / MIT / OFL 라이선스만 사용합니다. 나머지 그림은 이 프로젝트에서 직접 만든 것입니다.

## 글꼴 (fonts) — SIL Open Font License 1.1

| 글꼴 | 쓰는 곳 | 저작권 | 가져온 곳 / 파일 |
|---|---|---|---|
| NanumSquareRound (나눔스퀘어라운드) Bold / ExtraBold | 본문 · 대사 · 버튼 (`--font-ui`) | © NAVER Corp. (Reserved Font Name: Nanum) — 원본 그대로 사용 | npm `@kfonts/nanum-square-round` 0.2.0 → `public/vendor/fonts/` (`npm install` 때 복사, 저장소에는 없음) |
| Jua (배달의민족 주아) | 제목 · 간판 (`--font-display`), 로고 글자 | © 2018 The BM JUA Project Authors | npm `@fontsource/jua` 5.3.1 → `public/vendor/fonts/`, 자주 쓰는 글자만 모은 `public/assets/fonts/jua-core.woff2` · `OFL-Jua.txt` |
| Bagel Fat One | 큰 영문 · 숫자 (`--font-impact`) | © 2022 The Bagel Fat Project Authors | npm `@expo-google-fonts/bagel-fat-one` 0.4.0 → `public/assets/fonts/bagel-core.woff2` (영문·숫자만) · `OFL-BagelFatOne.txt` |

로고와 칸 그림의 글자는 위 글꼴의 윤곽선으로 만든 그림입니다 (`scripts/ui-art/lettering.json`, `public/assets/ui/lettering.js`).

## 이모지 (emoji) — MIT License

Fluent Emoji, © Microsoft Corporation (https://github.com/microsoft/fluentui-emoji).

- 3D 그림 `public/assets/emoji/*.webp` (192 px로 줄임): npm `@lobehub/fluent-emoji-3d` 1.1.0
- 컬러 글꼴 `public/assets/fonts/fluent-emoji-*.woff2` (COLRv1, 부분 글꼴): `tetunori/fluent-emoji-webfont`
- 칸 그림 `public/assets/tiles/*.webp`: 일부 물건은 위 3D 그림에 이 프로젝트의 얼굴 · 테두리 · 배경을 더한 것이고, 나머지(산사, 돌하르방, 집, 보물상자, 표지판, 카드, 키메라, 룰렛 …)는 직접 그린 것입니다 (`scripts/ui-art/`).

## 소리 (sound) — CC0 1.0 (Public Domain)

`public/assets/audio/*.mp3` (효과음 86개 · 배경음악 16개). `scripts/build-audio.mjs`가 아래 원본을 자르고 · 겹치고 · 음량을 맞춰 만든 파일입니다. 무엇으로 만들었는지는 `scripts/audio/recipes.mjs`에 파일별로 적혀 있습니다.

| 원본 | 쓰는 곳 | 저작자 | 라이선스 |
|---|---|---|---|
| Kenney Music Loops | 배경음악: `title`·`title_b` (Cheerful Annoyance, Wacky Waiting), `elem` (Farm Frolics), `middle` (Night at the Beach), `high` (Flowing Rocks), `young`·`young_b` (Alpha Dance, Drumming Sticks), `middle_age` (Swinging Pants), `studio` (Mishief Stroll), `minigame`·`minigame_b` (Time Driving, Infinite Descent), `result` (Polka Train) | Kenney (www.kenney.nl) | CC0 |
| Kenney Casino Audio · Foley Sounds · Impact Sounds · Interface Sounds · Music Jingles · RPG Audio · UI Audio | 효과음의 재료 (카드 · 칩 · 동전 · 나무 · 버튼 소리 …) | Kenney (www.kenney.nl) | CC0 |
| Starter Kit Racing (`engine`, `skid`) | `sfx_engine`, `sfx_land_stop` | Kenney, 브레이크 소리는 Landeplage | CC0 |

- 직접 만든 것: 팡파르 · 징글 전부와 `bgm_baby` · `bgm_senior` · `bgm_holiday` · `bgm_ending` (이 프로젝트의 신시사이저 `scripts/audio/synth.mjs`로 연주). 곡도 직접 썼고, 두 곡만 저작권이 없는 전래 노래입니다: `bgm_senior` = 아리랑, `bgm_ending` = 석별의 정 (Auld Lang Syne).
- 호야·봄이 짖는 소리와 말소리는 파일 없이 브라우저가 만들어 냅니다 (`public/js/audio.js`).

## 3D 모델 (models) — CC0 1.0 (퍼블릭 도메인)

`public/assets/models/kit/` (`kit.json` + `kit.bin`)의 모델은 아래 묶음에서 골라 `scripts/build-models.mjs`로 색을 다시 칠하고 면 수를 줄인 것입니다. 각 묶음에 들어 있는 라이선스 파일이 CC0 1.0임을 확인했습니다 (https://creativecommons.org/publicdomain/zero/1.0/).

| 만든이 | 묶음 (버전) | 가져온 곳 |
|---|---|---|
| Kenney | City Kit Commercial 2.1 · City Kit Suburban 2.0 · City Kit Industrial 1.0 · City Kit Roads 2.1 · Car Kit 3.1 · Train Kit 1.1 · Watercraft Pack 2.1 · Fantasy Town Kit 2.0 · Coaster Kit 1.0 · Holiday Kit 2.0 · Nature Kit 2.1 · Platformer Kit 4.1 · Pirate Kit 2.1 · Mini Arcade 1.2 · Food Kit 2.0 · Cube Pets 2.0 | https://www.kenney.nl |
| Kay Lousberg (KayKit) | City Builder Bits 1.0 · Medieval Hexagon Pack 1.0 · Resource Bits 1.0 | https://www.kaylousberg.com |

한옥 · 산사 · 학교 · 아파트 · 남산식 타워 · 분식 포장마차 · 라멘 가게 · 장난감 자동차 · 나무 등 `public/js/scene/landmarks.js`의 모델은 이 프로젝트에서 직접 만든 것입니다.

## 직접 만든 것 (this project)

로고 「인생게임」 · 엠블럼 · 컷인 무늬 · 별 배경 · 하늘 (`public/assets/ui/`, `public/js/ui/{logo,patterns}.js`).
타이틀 화면의 마을 그림 `public/assets/ui/title-town.webp`는 위 3D 모델 묶음(CC0)과 직접 만든 모델을 `scripts/render-title-town.mjs`로 찍은 사진입니다.

<details><summary>MIT License (Fluent Emoji)</summary>

Copyright (c) Microsoft Corporation.

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

</details>
