# 화면 디자인 — 생김새, 3D 말판, 화면 구성, 소리, 그림

지금 화면이 어떻게 생겼고, 어떤 파일이 그리고, 무엇을 지켜야 하는지 적은 문서입니다. 게임 규칙은 `docs/CONTENT.md`와 `CLAUDE.md`에 있습니다.

## 1. 방향

- 본보기는 **「인생게임 for Nintendo Switch」**의 화면 구성입니다: 알록달록한 장난감 마을, 맞닿은 정사각 칸, 거대한 무지개 룰렛, 검은 반투명
  글상자, 노란 선택 표시, 화면 가득한 무늬 위의 그림 창. 분위기는 동화책과 장난감에 가깝습니다.
- 배치와 분위기만 참고합니다. **원작의 그림·로고·소리와 공식 치이카와 그림은 하나도 쓰지 않습니다.**
- 두 세계(🏙️ 현실 / 🐹 치이카와)는 같은 화면을 쓰고 건물, 간판, 이름, 일부 그림만 다릅니다.

### 꼭 지킬 것

1. **그림은 우리가 그리지 않습니다.** 캐릭터, 요괴, 배경, 물건 그림은 사용자가 요청서를 보고 Gemini나 GPT로 만들어 줍니다(9장).
   아직 없는 그림은 3D 이모지, 비슷한 배경, 무늬로 대신합니다. 색, 무늬, 테두리, 글자, 3D 마을 모델은 우리가 만들어도 됩니다.
2. **칸에는 금액이나 +/−를 쓰지 않습니다.** 칸은 색과 그림으로만 말합니다.
3. 외부 에셋은 **CC0 / MIT / OFL만** 쓰고, 넣을 때마다 `public/assets/CREDITS.md`에 적습니다.
4. 정보가 있는 것 위에 다른 것을 겹치지 않습니다. 컷인 창은 구역(5장), 게임 화면은 `hudSpace.js`가 빈자리를 찾습니다.
5. 새 색을 만들지 말고 아래 토큰을 씁니다.

## 2. 색, 글꼴, 이모지

- 토큰: `public/css/theme.css`(모든 페이지에서 `base.css` 바로 뒤)와 같은 값의 JS 판 `public/js/shared/theme.js`. 두 파일이 다르면
  `test/look-kit.test.js`가 실패합니다.
- 기본색: 글상자 `--g-panel` 짙은 갈색 92 %, 글자색 `--g-ink`, 선택 `--g-sel` #fff100, 메뉴 파랑 `--g-menu-blue`, 빨강 `--g-red`.
- 분위기(tone) 9가지: good 노랑 · great 주황 · bad 보라 · love 분홍 · career 청록 · treasure 금색 · holiday 다홍 · neutral 하늘 · result
  파랑. 요소에 `data-tone="love"`를 달면 `--gx-tone`, `--gx-tone-dark` 같은 변수가 맞춰집니다.
- 플레이어 색 8개: `shared/playerColors.js`, 방의 캐릭터 순서대로 보라 · 빨강 · 주황 · 초록 · 분홍 · 하늘 · 노랑 · 갈색. 자동차, 핀, 이름표,
  목록이 모두 이 색입니다.
- 공용 부품(`theme.css`): `.gx-pattern .gx-star-bg .gx-sky .gx-rays .gx-panel .gx-box .gx-name .gx-pill .gx-btn`.
- 글꼴: 본문 나눔스퀘어라운드, 제목·간판 주아(Jua), 큰 영문·숫자 Bagel Fat One. 이모지는 어느 기기에서나 같은 Fluent Emoji로 보입니다
  (글꼴 `fluent-emoji-*.woff2`, 큰 그림은 `ui/emojiArt.js`가 `public/assets/emoji/*.webp`로 바꿈).

## 3. 3D 말판

말판은 **지금 시대 하나만** 보여 줍니다. 시대가 바뀌면 미리 만들어 둔 다음 지도로 갈아 끼웁니다(`board3d.js` `prepareEra`).

- **길**: 직각으로 꺾이는 구불구불한 길(`scene/track.js`), 칸끼리 맞닿은 정사각 타일(한 칸 1.95). 출발·월급날·갈림길·한방역전섬·골은 더 큰
  빨간 STOP 판(출발은 파랑, 골은 노랑). 찬스 광장·고향·사찰·제주·인생역전·토벌·풀뽑기는 칸 옆에 작은 건물이 섭니다. 갈림길 세 길은
  단짝·반려(바깥) · 커리어(가운데) · 금전(안쪽), 길이는 같습니다. 노년은 골까지 이어지는 한 줄 길입니다.
- **마을**(`town.js`, `eraWorld.js`, `kit.js`, `landmarks.js`): 시대마다 다른 마을이 길 주위를 채우고 자동차, 기차, 배가 움직입니다. 중년은
  불 켜진 밤 마을입니다(2D 말판은 낮).
- **말**: 플레이어 색 장난감 자동차(`vehicle.js`)에 캐릭터 그림을 세운 판(`standees.js`)이 타고, 단짝과 반려동물은 뒷자리에 탑니다. 위에는
  얼굴과 이름이 든 풍선 핀(`pins.js`)이 있습니다. 배달된 그림이 없는 캐릭터만 옛 입체 말(`pawnParts.js`)이 대신 탑니다.
- **룰렛**(`roulette3d.js`, `rouletteStage.js`): 1~10 무지개 원판. 내 차례에 오른쪽에 나오고 당김 공을 끌거나 누르면 돕니다. 룰렛 카드를 쓰면
  눈금 숫자가 바뀝니다. 눈금은 반드시 `shared/roulette.js`의 `wheelFaces` / `wheelSegment`에서 가져옵니다.
- **카메라**: 따라가기(움직이는 말 뒤에서 길 앞쪽을 봄, `chase.js`)와 지도(지금 시대 전체, `camfit.js`). TV 모드는 항상 지도입니다. 화면 글상자가
  덮은 자리는 `setViewInsets`로 피합니다.
- **방송석**: 호야·봄이가 하늘을 나는 「인생 방송국」 부스에서 중계합니다(`mascots.js`).

### 화질과 예산

| | 고화질 `high` | 저사양 `low` | TV `tv` |
|---|---|---|---|
| 해상도 | 화면 배율 2까지, 최대 520만 화소 | 배율 1 | 720p로 그려 확대 |
| 그림자 / 계단 제거 / 초당 장면 | 있음 / 있음 / 60 | 없음 / 없음 / 30 | 없음 / 없음 / 30 |
| 파티클 / 시점 조작 | 전부 / 됨 | 40 % / 됨 | 없음 / 고정 |
| 예산: 그리기 호출 / 삼각형 | 140 / 22만 | 90 / 9만 | 70 / 5만 |
| 잰 값 (개발 PC의 소프트웨어 렌더러) | 34~50 / 8.8만~14.7만 | 36~47 / 4.8만~6.8만 | 38~48 / 3.2만~4.2만 |

- 고르는 순서: 주소 `?quality=` → 설정 → 기기 추정(코어 4개 이하나 메모리 2 GB 이하면 저사양). 느리면 해상도를 먼저 낮추고, 그래도 느리면
  고화질 → 저사양 → 2D로 내려갑니다(`quality.js`).
- 마을 삼각형 한도는 `eraWorld.js` `TOWN_TRIS`(12.2만 / 4.6만 / 1.8만)이고 넘치면 먼 것부터 뺍니다. 예산은 `test/scene-world.test.js`,
  `test/scene-kit.test.js`가 확인합니다.
- **실제 그래픽카드, 휴대폰, 라즈베리파이에서는 아직 재지 않았습니다.**
- 확인용: `?debug=1`을 붙이면 콘솔에서 `window.__board3d.stats()`, `window.__game`, `window.__cutin`을 볼 수 있습니다.

## 4. 게임 화면 (HUD)와 2D 말판

- 규칙은 `ui/hudModel.js`(순수 함수), 그리는 곳은 `game2d.js`, 모양은 `css/hud.css`, `plate.css`, `status.css`. 배치는 세 가지입니다: 넓은 화면
  `wide`, 세운 휴대폰 `port`, 눕힌 휴대폰 `land`. 화면 크기에 맞춰 전체가 함께 커집니다.
- 왼쪽 위 이름판(`hudPlate.js`: 얼굴, 이름, 직업, 능력치 넷, 돈, 가진 카드), 시대 진행 띠, 캐릭터 목록, 내 차례의 명령(룰렛 · 카드 ·
  스테이터스 · 지도 · 기타), 오른쪽 아래 단축키: C 카드, R 스탬프, M 지도, L 기록, X 기타.
- 이름판의 돈과 순위는 **말판이 보여 준 데까지만** 바뀝니다(`hudStep`). 서버 상태가 먼저 와도 결과를 미리 보여 주지 않기 위해서입니다.
- 속도(`shared/pacing.js`): 서버는 화면이 앞 장면을 보여 줄 시간(`showMs`, 최대 15초)이 지나야 CPU를 움직입니다. 화면이 밀리면 남의
  차례부터 짧게 보여 줍니다.
- 창이 열리면 키보드 초점은 그 안에 머물고 닫으면 돌아옵니다(`dialogFocus.js` `watchDialog`). 새 창도 꼭 등록하세요.
- **2D 말판**(`hudBoard2d.js`, `css/loop.css`): WebGL이 없거나 설정에서 2D를 고르면 같은 칸 그림, 핀, 룰렛으로 그립니다. 바깥에서 쓰는 방법은
  3D와 같습니다(`isBusy`, `playEvents`, `onStep`).

## 5. 컷인

순서는 원작처럼 **칸 소개 카드 → ○/× 룰렛(서버가 확률로 정한 일만) → 그림 창 → 결과 카드**입니다. 남의 컷인은 그림 창만 짧게 보여 줍니다.

| 파일 | 맡은 일 |
|---|---|
| `cutinMap.js` | 서버 이벤트를 컷인 단위로 묶기, 배경 고르기 (`resolveSceneBg`) |
| `cutinPolicy.js` | 전체 / 배너 / 건너뛰기 판단, 묶기 |
| `cutinSpecs.js` | 무엇을 말하고 보여 줄지 |
| `cutinShow.js` | 단계별 시간, 간판 글자, 확률 룰렛, 큰돈 걸기 전 다시 묻기 |
| `cutinFit.js`, `cutinZones.js` | 크기와 구역 (`zonePlan`) |
| `cutinPanels.js`, `cutinArt.js` | 창 안의 소품, 간판, 룰렛, 직업 카드 |
| `cutin2d.js` | 실제로 그리기 |

- 창은 인물 · 선택지 · 말(간판, 말풍선) · 소품 · 칩 구역으로 나뉘고 서로 겹치지 않습니다. 새 소품이나 프롬프트는 `spec.zones` 또는
  `PROMPT_ZONES` 한 줄로 자리를 부탁하세요. 설명은 `cutinFit.js` 맨 위에 있습니다.
- 결정은 창 위에 노란 선택 표시로 고르고 ↑↓←→ + Enter로도 됩니다. 갈림길 선택은 말판을 보면서 합니다(`forkLanes.js`가 세 길을 밝힘).
- 배경은 그 장면의 그림 → 비슷한 장면 → 분위기 무늬 순서로 고릅니다. 배경 그림을 코드로 그리지 않습니다.

## 6. 나머지 화면

- **타이틀**(`ui/title.js`): 하늘, 무지개, 도는 룰렛 위의 로고, 우리 3D 마을 사진(`assets/ui/title-town.webp`), 호야·봄이.
- **대기실**(`ui/lobbyView.js`): 조명 받는 무대 위의 캐릭터들, 팀 표, 방 설정 카트리지. 초대 주소는 `/?code=방코드`입니다.
- **캐릭터 고르기**(`ui/picker.js`): 큰 캐릭터와 소품 탭. 저장 형식은 `{character, props}`.
- **결산 방송**(`ui/resultShow.js`, `resultStage.js`): 인사 → 하이라이트 → 재산 집계 → 보물 감정 → 특별상과 칭호 → 순위 발표 → 시상대, 그다음
  결과 화면(MVP 투표, 순위, 📸 단체 사진 `groupPhoto.js`). 건너뛰기와 다시 보기가 됩니다.
- **관리자**(`/admin`, 에셋 화면 `/admin/assets`): 같은 토큰을 쓰는 단순한 화면입니다.

### 새 콘텐츠 화면

규칙과 숫자는 `docs/CONTENT.md`, 여기는 화면만 적습니다. 화면마다 「무엇을 보여 줄지 정하는 파일」(그림 없이 계산만)과 「그리는 파일」이 나뉘어 있습니다.

| 화면 | 계산 | 그리기 |
|---|---|---|
| 칸 생김새, 이름표, 범례 | `shared/tiles.js` | `ui/tileArt.js` + `assets/tiles/ground-*.svg` · `over-*.svg` |
| 아슬아슬, 소원, 보물 소원, 보물섬, 찬스 광장, 왕하트 | `shared/wishPlay.js`, `ui/wishCutins.js` | `ui/wishArt.js`, `ui/wishShow.js`, `css/wishes.css` |
| 친구 사건, 리모델링, 쌍둥이, 집값 발표 | `shared/friendPlay.js`, `ui/friendCutins.js` | `ui/friendArt.js`, `ui/friendShow.js`, `css/friends.css` |
| 한판 승부와 응원 | `shared/friendPlay.js` (`duelView`) | `ui/duelPanel.js` |
| 올해의 특별상 예고와 공개 | `shared/awardPlan.js` | `ui/awardArt.js` |
| 토벌 요괴 | `shared/worldPlay.js` | `ui/worldArt.js` |
| 상태창, 월급날 줄, 기다리는 사람 | `shared/contentNotes.js`, `paydaySlip.js`, `pace.js` | `ui/statusFacts.js`, `ui/waitList.js`, `css/status.css` |

- **칸**: 별(노랑 · 주황 · 빨강), 하트와 왕하트, 아슬아슬, 운없음은 바탕색과 무늬로, 나머지 장소는 청록 바탕에 그림으로 알아봅니다. 바탕은
  `scripts/ui-art/tile-grounds.mjs`가 만들고 그 위에 사용자가 준 그림이 올라갑니다. 그림이 없는 골인 칸과 알림 카드에는 3D 이모지를 씁니다.
- **한판 승부**는 컷인이 아니라 화면 절반씩 나눈 대결판입니다. 당사자 둘은 대결판을, 나머지는 응원 카드를 봅니다.
- **판을 가득 쓰는 컷인**(칭찬 릴레이, 다 같이 여행, 사다리, 집값 발표, 쌍둥이 …)은 `spec.board = {id, view}`로 부탁합니다. 이때 인물과 간판은 판 안에 있습니다.
- 남의 차례에 한 줄로만 보여 줄 말은 `spec.strip = {tag, line}`에 넣습니다.
- 요괴는 자기 그림으로 나오고, 자기 장소(`hunts.json`의 `scene`)가 있으면 그곳에서 만납니다(세이렌은 바닷가).
- 노년의 모습은 돋보기안경과 지팡이입니다. 모자를 씌우면 누가 누군지 알아볼 수 없어서 바꿨습니다.

### 겹치지 않게 하는 규칙

화면 위에 새로 무엇을 올릴 때는 아래 자리에 등록하세요. 등록하지 않으면 다른 것 위에 얹힙니다.

| 무엇 | 어디서 자리를 정하나 |
|---|---|
| 컷인 안의 인물 · 선택지 · 말 · 소품 · 칩 | `cutinFit.js` `zonePlan`, 부탁은 `spec.zones` / `PROMPT_ZONES` (CSS에서 위치를 직접 정하지 않음) |
| 말판 위의 핀과 이름 | `scene/pinPack.js` (지금 차례가 먼저, 말이 6개부터는 지금 차례만 이름) |
| 말판 위의 금액과 글자 | `scene/emotion.js` `spreadFloats`, `ui/hudSpace.js` |
| 길 이름표, 호야·봄이 방송석 | `scene/labelSpots.js`, `scene/mascots.js` `boothSpot` |
| 계속 떠 있는 HUD 상자 / 잠깐 나오는 줄 | `game2d.js`가 `setViewInsets` / `setOverlays`로 말판에 알려 줌 |
| 짧은 알림(토스트) | `ui/hudSpace.js` `placeToast` |

## 7. 소리

- 효과음 86개, 배경음악 16곡(`public/assets/audio/{sfx,bgm}_<이름>.mp3`, 약 5 MB). 무엇이 언제 나는지는 `public/js/audioBank.js`, 재생은 `audio.js`.
- 재료는 Kenney의 CC0 묶음과 우리 신시사이저(`scripts/audio/`)입니다. 노년 음악은 아리랑, 끝 음악은 석별의 정(저작권 없는 노래). 호야·봄이
  목소리는 브라우저가 만듭니다.
- 같은 이름의 파일을 넣으면 그 소리로 바뀝니다. 파일이 없거나 깨졌으면 신시사이저 소리가 납니다. 새 소리를 부탁할 때는 `docs/sound-prompts.md`.

## 8. 만들어 넣은 파일을 다시 만들기

게임은 완성된 파일만 씁니다. 아래 도구는 개발 PC에서만 돌립니다.

| 무엇 | 명령 | 필요한 것 |
|---|---|---|
| 3D 모델 (`public/assets/models/kit/`, 모델 147개, 약 530 KB) | `node scripts/build-models.mjs <푼 묶음 폴더> [--only id] [--report]` | Kenney·KayKit 묶음 (목록은 CREDITS.md) |
| 이모지 그림 | `node scripts/build-ui-assets.mjs --emoji <폴더>` | npm `@lobehub/fluent-emoji-3d` |
| 칸 바탕·테두리 / 무늬 | `… --grounds` / `… --patterns` | 없음 |
| 이모지 글꼴 | `node scripts/build-ui-assets.mjs --emoji-list used.json` 뒤에 `python3 -I scripts/build-emoji-font.py <FluentEmojiColor.ttf> used.json public/assets/fonts` | 글꼴 원본 |
| 제목 글꼴 | `python3 -I scripts/build-ui-fonts.py <Jua.ttf> <BagelFatOne.ttf>` | 글꼴 원본 |
| 타이틀 마을 사진 | `node scripts/render-title-town.mjs` | Playwright의 Chromium |
| 소리 | `node scripts/build-audio.mjs --src <푼 묶음 폴더> [--only 이름]` | ffmpeg (libmp3lame), Kenney 소리 묶음 |

`three`와 나눔·주아 글꼴 전체는 `npm install` 때 `scripts/vendor.js`가 `public/vendor/`로 복사합니다. CDN은 쓰지 않습니다.

**받는 양**: 게임까지 처음 여는 데 약 5 MB, 다시 열 때 약 0.1 MB. `server/routes/static.js`가 글 파일을 압축해 메모리에 두고, `?v=`가 붙은
그림은 다시 받지 않게 합니다. 큰 그림을 넣을 때는 WebP로 넣으세요(가져오기 도구가 바꿔 줍니다).

## 9. 그림을 넣는 방법

사용자가 요청서의 문장으로 그림을 만들어 zip으로 줍니다. 여러 그림이 한 장에 든 모음 그림(시트)은 도구가 알아서 잘라 넣습니다.

1. `assets-inbox/<묶음 이름>/`에 풀고 `node scripts/import-assets.js --dir assets-inbox/<묶음 이름> --dry-run`으로 어디에 들어가는지 봅니다.
2. `--dry-run`을 빼고 실행합니다. 원본을 남기려면 `--keep`, 두 번째 후보를 쓰려면 `--take <id>=2`.
3. `npm test`를 돌리고 게임에서 직접 봅니다.

| 파일 이름 | 내용 | 요청서 |
|---|---|---|
| `scenes-1`, `scenes-2` | 배경 18장 | `last-pictures.md` |
| `icons-1`, `icons-2` | 카드·아이템·보물·직업 아이콘 | `last-pictures.md` |
| `yokai-<이름>` (한 마리씩) | 토벌 요괴 9마리 | `yokai.md` |
| `ch-<id>-faces` | 캐릭터 표정 9칸 | 받음 (`characters-faces.md`) |
| `props-1`~`props-8` | 소품 70개 | 받음 |
| `friends-1`, `friends-2`, `pets-1` | 단짝 친구 10, 반려동물 8 | 받음 |
| `mc-hoya-*`, `mc-bomi-*` | 호야·봄이 기본, 표정, 자세 | 받음 |
| `board-1`, `board-2` | 칸 그림과 집 | 받음 |

- 요청서는 `docs/asset-requests/`에 있고 `scripts/gen-*-guide.js`가 만듭니다. 칸 순서도 그 파일들이 정하므로 순서를 바꾸면 요청서도 다시
  만들어야 합니다. 옛 요청서(`remaining-all`, `chiikawa-*`)는 더 쓰지 않습니다.
- 어떤 그림이 있고 없는지는 `server/assets/manifest.json`의 `status`(`accepted` / `todo`)에 있습니다. 게임은 `accepted`만 씁니다.
- 자르기, 배경 지우기, 크기 맞추기는 `CLAUDE.md` 「Chiikawa art pipeline (CH-2)」에 있습니다. 이 저장소에서는 Gemini API를 부르지 않습니다.

## 10. 없어졌거나 바뀐 것

| 전에 | 지금 |
|---|---|
| 원통·상자로 만든 입체 말 | 배달된 그림을 세운 판 + 장난감 자동차 (옛 말은 그림이 없을 때만) |
| 둥근 고리 모양 트랙과 떨어진 칸 | 직각 길과 맞닿은 칸 |
| 웹 카드처럼 생긴 옆 목록, 아래 고정 룰렛 단추, 도구 줄 단추 | 이름판, 명령, 기타 메뉴, 오른쪽 아래 단축키 |
| 코드로 그린 배경 장면, 키메라, 한방역전섬 원판, 입양 파티 상 | 배달된 배경 또는 대신하는 배경·무늬, 요괴, 3D 룰렛 |
| 신시사이저 소리만 | 소리 파일 (신시사이저는 비상용) |
| 사람 종이 인형 아바타 (`avatar2d.js`, `avatarCompose.js`, `customize.js`, `charArt.js`, `pawnHuman.js`) | 게임에서는 쓰지 않음. 옛 저장 변환과 테스트 때문에 파일만 남음 |
