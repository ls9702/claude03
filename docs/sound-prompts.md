# 사운드 에셋 가이드

게임 소리는 이제 **전부 들어 있습니다** (`public/assets/audio/`, 효과음 86개 · 배경음악 16개, 약 4.7MB).
저작권 걱정이 없는 CC0 소리와 직접 만든 연주로 채웠고, 출처는 `public/assets/CREDITS.md`에 적혀 있습니다.

더 마음에 드는 소리가 있으면 **같은 이름으로 파일을 넣기만 하면 그 파일이 대신 나옵니다.** 필요한 것만 바꾸면 됩니다.

## 전달 방법

1. 파일을 구하거나 만듭니다. 형식은 mp3, ogg, m4a, wav 중 하나이고, 파일 하나에 10MB 이하로 맞춥니다.
2. 파일 이름을 아래 표의 **이름**으로 바꿉니다(예: `bgm_baby.mp3`).
3. GitHub의 `assets-inbox/` 폴더에 올리거나 채팅으로 보내 주시면 됩니다.
   - 채팅 첨부가 소리 파일을 지원하지 않으면 GitHub 방법을 쓰세요.
4. 제가 `public/assets/audio/`에 넣고, 음량과 반복 재생 구간을 확인합니다.

알아 두면 좋은 점
- 배경음악은 길이가 우리 파일과 다르면 "직접 넣은 곡"으로 알아보고 **처음부터 끝까지 반복**합니다. 처음과 끝이 이어지는 곡이 좋습니다.
- 같은 이름의 `ogg` · `m4a` · `wav`가 있으면 기본 `mp3`보다 먼저 나옵니다. 지우면 원래 소리로 돌아갑니다.
- 룰렛 틱은 기본이 세 가지 소리(`sfx_peg_1~3`)를 섞어 냅니다. `sfx_tick`을 넣으면 그 소리 하나로 바뀝니다.

## 바꾸면 가장 효과가 큰 것 (추천 순서)

1. **호야·봄이 짖는 소리** — 지금은 브라우저가 흉내 내는 소리입니다. 실제 녹음이 가장 좋습니다.
   한 번 짖는 소리만 1초 안쪽으로 잘라 `sfx_bark_hoya.mp3`(높고 짧게), `sfx_bark_bomi.mp3`(낮게 한 번)로 보내 주세요.
2. **캐릭터 말소리** `sfx_babble.mp3` — 이것도 흉내 내는 소리입니다. 짧은 옹알이 0.3~0.5초.
3. **청년 · 중년 배경음악** — 게임에서 가장 오래 듣는 곡입니다. 지금 곡은 14~24초짜리 반복이라, 1~2분짜리 곡으로 바꾸면 덜 질립니다.
4. **결과 발표 · 타이틀** 배경음악.

## 어디서 구하나

**배경음악(BGM)** — **Suno**(suno.com)나 **Udio**에서 아래 프롬프트를 넣고 만들면 됩니다.
가사 없는 연주곡(Instrumental)을 켜고, 1~2분 길이로 처음과 끝이 자연스럽게 이어지는 곡을 고르세요.

**효과음** — **Pixabay 효과음**(pixabay.com/sound-effects)이나 **freesound.org**에서 검색어로 찾으면 됩니다. 짧은 것(0.2~2초)이 좋습니다.
다른 게임의 소리를 잘라 온 파일은 저작권 때문에 넣을 수 없습니다.

## 1. 배경음악 (반복 재생)

| 이름 | 쓰이는 곳 | 지금 들어 있는 곡 | 바꾸고 싶을 때 Suno 프롬프트(영문) |
|---|---|---|---|
| `bgm_title` | 타이틀 · 대기실 · 캐릭터 고르기 | 통통 튀는 빠른 곡 두 개를 번갈아 | `cheerful Korean board game lobby music, playful marimba and ukulele, light percussion, warm and welcoming, instrumental, seamless loop` |
| `bgm_baby` | 아기 시대 | 오르골 자장가 (직접 만듦) | `gentle music box lullaby, glockenspiel and soft pizzicato strings, cute and warm, slow tempo, instrumental, seamless loop` |
| `bgm_elem` | 초등학생 | 시골 농장 느낌의 발랄한 곡 | `bouncy elementary school recess music, recorder, xylophone and hand claps, happy and silly, instrumental, seamless loop` |
| `bgm_middle` | 중학생 | 여름 바다 느낌의 레게 | `upbeat pop-rock for a teen school life anime, acoustic guitar and light drums, energetic but light, instrumental, seamless loop` |
| `bgm_high` | 고등학생 | 밝고 흐르는 곡 | `youthful Korean drama high school theme, piano and strings with soft beat, hopeful and slightly nostalgic, instrumental, seamless loop` |
| `bgm_young` | 청년 | 댄스곡 두 개 (현실 / 치이카와 모드가 다른 순서) | `bright city-pop inspired track, funky bass, electric piano and synth, confident and fun, instrumental, seamless loop` |
| `bgm_middle_age` | 중년 | 스윙 재즈풍 워킹 베이스 | `warm jazzy lounge music, brushed drums, upright bass, saxophone, relaxed and mature, instrumental, seamless loop` |
| `bgm_senior` | 노년 | 아리랑: 가야금 · 대금 · 장구 (직접 만듦) | `peaceful Korean traditional fusion, gayageum and daegeum with soft piano, calm and heartwarming, instrumental, seamless loop` |
| `bgm_holiday` | 명절 대잔치 | 자진모리 사물놀이 (직접 만듦) | `festive Korean folk fusion for Lunar New Year, janggu drums, kkwaenggwari and cheerful brass, lively celebration, instrumental, seamless loop` |
| `bgm_studio` | 호야·봄이 방송국 | 능청스러운 산책곡 | `goofy TV variety show background music, pizzicato, kazoo and bongo, comedic and bouncy, instrumental, seamless loop` |
| `bgm_minigame` | 한방역전섬 · 카지노 · 미니게임 | 긴장감 있는 빠른 곡 두 개 | `tense and playful casino game show music, fast bass ostinato, bongos, instrumental, seamless loop` |
| `bgm_result` | 결과 발표 | 신나는 폴카 | `grand award ceremony music, orchestral fanfare build-up, triumphant brass, instrumental, seamless loop` |
| `bgm_ending` | 마지막 장면 | 석별의 정: 오르골 · 우쿨렐레 (직접 만듦) | `nostalgic farewell song, music box, ukulele and warm strings, slow, instrumental, seamless loop` |

`bgm_title_b` · `bgm_young_b` · `bgm_minigame_b`는 번갈아 나오는 두 번째 곡입니다. `bgm_title` 같은 본 이름만 바꾸면 그 곡 하나만 나옵니다.

## 2. 징글 (1~5초, 나오는 동안 배경음악이 작아짐)

예전 안내의 `jingle_…` 이름은 쓰지 않습니다. 모두 `sfx_…` 이름입니다.

| 이름 | 쓰이는 곳 | 프롬프트 / 검색어 |
|---|---|---|
| `sfx_wedding` | 단짝과 같이 살기 | `short happy bells and harp glissando jingle, joyful, 4 seconds` |
| `sfx_adopt` | 반려동물 입양 | `short cute celebration jingle, music box and sparkle chimes, 3 seconds` |
| `sfx_hired` / `sfx_rankup` | 취업 / 승진 | `short level up fanfare, brass and cymbal, triumphant, 3 seconds` |
| `sfx_hidden` | 숨은 직업 해금 | `short magical secret unlock jingle, harp sweep and bells, 3 seconds` |
| `sfx_pass` / `sfx_fail` | 합격 (딩동댕) / 불합격 (땡) | `quiz show correct chime` / `quiz show wrong gong` |
| `sfx_goal` | 노년 골인 | `short victory fanfare, trumpets and timpani, 4 seconds` |
| `sfx_era` | 새 시대 시작 | `short transition sting, harp sweep and brass, 3 seconds` |
| `sfx_jackpot` / `sfx_bust` | 대박 / 쪽박 | `slot machine jackpot win` / `comedic fail brass` |
| `sfx_lose` | 아쉬운 결과 | `sad trombone` |
| `sfx_holiday` | 명절 시작 | `short Korean traditional drum and gong sting, 3 seconds` |
| `sfx_news` / `sfx_march` | 뉴스 속보 / 입대 | `news sting` / `snare march short` |
| `sfx_drumroll` / `sfx_reveal` / `sfx_victory` | 결과 발표: 두구두구 / 짠! / 우승 | `drum roll` / `orchestra hit` / `victory fanfare` |
| `sfx_fanfare` | 그 밖의 좋은 일 | `short fanfare`, `success` |

## 3. 효과음 (0.1~2초)

| 이름 | 쓰이는 곳 |
|---|---|
| `sfx_ui_select` `sfx_ui_confirm` `sfx_ui_cancel` `sfx_ui_open` `sfx_ui_close` `sfx_ui_toggle` `sfx_ui_hover` `sfx_ui_error` | 버튼: 선택 · 확인 · 취소 · 창 열기 · 닫기 · 스위치 · 마우스 올리기 · 안 됨 |
| `sfx_next` `sfx_wipe` `sfx_whoosh` `sfx_pop` | 대사 넘기기 · 화면 전환 · 휙 · 뿅 |
| `sfx_roulette_pull` `sfx_roulette_go` `sfx_tick` `sfx_peg_last` `sfx_ding` | 룰렛 당기기 · 돌아가기 · 틱 · 마지막 틱 · 결과 |
| `sfx_hop` `sfx_engine` `sfx_horn` | 말이 한 칸 움직이기(점점 높은 음) · 자동차 출발 · 빵빵 |
| `sfx_land` `sfx_land_good` `sfx_land_great` `sfx_land_bad` `sfx_land_love` `sfx_land_stop` `sfx_land_payday` `sfx_land_detour` `sfx_land_card` | 도착한 칸: 보통 · 좋음 · 대박(찬스 광장, 보물) · 지출 · 하트 · 멈춤 · 월급날 · 산사/고향/제주/토벌 · 카드 |
| `sfx_coin` `sfx_coins` `sfx_register` `sfx_money_down` | 돈 받기(많을수록 여러 번) · 돈더미 · 계산대 · 돈 나감 |
| `sfx_stat_up` `sfx_stat_down` `sfx_heart` `sfx_tears` `sfx_sparkle` `sfx_boing` `sfx_thud` `sfx_slam` `sfx_poof` | 능력치 오름/내림 · 두근 · 훌쩍 · 반짝 · 띠용 · 쿵 · 쾅 · 펑 |
| `sfx_card` `sfx_card_flip` `sfx_card_play` `sfx_shuffle` `sfx_sabotage` `sfx_shield` `sfx_trade` | 카드 얻기 · 뒤집기 · 쓰기 · 섞기 · 뒤통수 · 방어 · 거래 |
| `sfx_house` `sfx_treasure` `sfx_bell` `sfx_clash` `sfx_weed` `sfx_gallop` `sfx_tumble` `sfx_gavel` `sfx_stamp` | 집 · 보물 · 산사 종 · 토벌 · 풀뽑기 · 경마 · 추첨 · 경매 망치 · 도장 |
| `sfx_count` `sfx_count_go` `sfx_myturn` `sfx_lastturn` `sfx_applause` `sfx_confetti` `sfx_camera` | 카운트다운 · 시작 · 내 차례 · 마지막 턴 종 · 박수 · 폭죽 · 단체 사진 |
| `sfx_bark_hoya` `sfx_bark_bomi` `sfx_babble` | 호야 · 봄이 · 말소리 (파일 없음, 브라우저가 만듦 → 녹음 환영) |

## 다시 만들기 (개발용)

`node scripts/build-audio.mjs --src <Kenney 오디오 팩 폴더>` — ffmpeg가 있어야 합니다. 한 개만: `--only coin`.
소리의 재료와 악보는 `scripts/audio/recipes.mjs`, 게임에서의 크기 · 우선순위 · 장면별 음악은 `public/js/audioBank.js`,
게임 사건 → 소리 연결은 `server/data/tones.json`의 `sfx`에 있습니다.
