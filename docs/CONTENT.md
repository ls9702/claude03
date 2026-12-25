# 콘텐츠 규칙 — 칸, 소원, 보물, 집, 친구, 한판, 특별상, 빠른 인생

2026년 12월에 원작(인생게임 for Nintendo Switch)의 재미를 따라 넣은 규칙을 코드에 있는 그대로 적은 문서입니다.
이전 단계의 규칙(직업, 가족, 카드, 노년 경주 …)은 `CLAUDE.md`에, 화면은 `docs/DESIGN.md`에 있습니다.

- 돈의 단위는 만원입니다. 두 세계(🏙️ 현실 `real`, 🐹 치이카와 `chiikawa`)는 숫자와 규칙이 거의 같고 이름·문구가 다릅니다.
  치이카와 쪽 값은 `server/data/worlds/chiikawa.json`이 현실 데이터 위에 덮어씁니다.
- 숫자는 모두 데이터 파일에 있습니다. 규칙을 바꿀 때는 먼저 아래 「데이터 파일」 표에서 자리를 찾으세요.
- **시대 단위 U**: 그 시대 별 칸 금액 범위(`board.json` `eras.<시대>.money`)의 가운데 값. 아기 10 · 초등 15 · 중학 20 · 고등 22.5 ·
  청년 45 · 중년 67.5 · 노년 55. (`board.js` `unit(data, eraId)`)

## 1. 칸 가족과 등급

원작처럼 칸은 색과 그림으로 「얼마나 좋은 칸인지」만 알려 줍니다. **칸에는 금액이나 +/− 표시를 절대 그리지 않습니다**(사용자 결정).

| 칸 | `type` / `grade` | 색 | 멈추면 |
|---|---|---|---|
| ⭐ 별 칸 | `star` 1 | 노랑 | 약 0.55 U를 받거나, 작은 좋은 사건 (`cls: star1`) |
| 🌟 큰 별 칸 | `star` 2 | 주황 | 약 1.1 U, 또는 좋은 사건 (`star2`, 친구 사건 포함) |
| 🌠 왕별 칸 | `star` 3 | 빨강 | 약 2.2 U, 또는 큰 사건 (`star3`) |
| 💗 하트 / 💖 왕하트 | `heart` 1 / 2 | 연분홍 / 진분홍 | 새 친구 · 같이 놀기 · 「같이 살자!」 · 반려동물 (2장) |
| 😰 아슬아슬 | `thrill` | 연보라 | 능력치 하나로 갈리는 두 결말 사건 (`thrill`) |
| 💀 운없음 | `unlucky` | 진보라 | 돈을 잃거나 나쁜 사건 (`unlucky`) |

- 별 칸과 운없음 칸은 만들 때 55 % 확률(`MONEY_SHARE`)로 금액 칸이 되고(서버의 `tile.amount`), 나머지는 멈출 때 사건을 뽑습니다. 뽑을
  사건이 없으면 그 등급의 돈을 줍니다.
- 😰 아슬아슬: 성공 확률 = 0.4 + 0.04 × 능력치, 0.2~0.85. 선택은 없고 `thrillResult`가 나옵니다. 액땜 부적이 실패를 막을 수 있습니다
  (`saved: 'amulet'`).
- 나머지 칸(직업·월급날·찬스 광장·습관·카드·상점·보물·부동산·고향·사찰·제주·인생역전·한방역전섬·노년 대회·경매, 🐹 토벌·풀뽑기)은
  장소 칸이고 등급이 없습니다. `landed.grade`는 등급이 없으면 null입니다.
- 옛 저장의 `money` / `loss` / `event` 칸은 그때 규칙대로 계속 동작합니다. 새 판에는 나오지 않습니다.
- 사건 데이터 `events.json`: `cls`, `weight`, `eras`, `conditions`, `text`, `money {min,max}`, `stats`, `card`, 아슬아슬은 두 결말. 현실
  121개(별 22/29/21 · 운없음 22 · 아슬아슬 27), 치이카와 140개(35/32/21/24/28).

**칸 구성** (`board.json`): 시대마다 풀(`eras.<시대>.pool`), 갈림길 세 길은 `routePools.<길>`, 시대별 수정은 `eraOverrides`. 항목은
`{type, grade?, weight, scale?, moneyShare?}`이고 `eraOverrides`의 열쇠는 `type` 또는 `type:grade`입니다. 별·하트·아슬아슬·운없음이 한 바퀴의
62~71 %입니다. 단짝·반려 길에는 왕하트가 1~2개(서로 4칸 이상 떨어짐) 꼭 있습니다. 노년 길은 별·아슬아슬에 노년 대회·경매가 많고,
운없음은 정해진 3곳뿐입니다(금액 × 1.5). 상점 칸은 청년·중년 풀에 있습니다.

## 2. 하트, 단짝, 반려동물

- 💗 하트: 혼자면 새 친구 만남, 후보가 있으면 같이 놀기 / 「같이 살자!」, 단짝과 살면 반려동물 입양 판정, 자리가 없으면 나들이.
- 💖 왕하트 (`partners.json` `heartKing`): 고등학생 전에는 우정 선물(매력 +1, 돈 0.5 U). 혼자면 후보 3명(모두 ★2 이상, 한 명은 꼭 찰떡궁합,
  시작 친밀도 +10). 후보가 있으면 같이 놀기가 전부 무료이고 친밀도 2배. 「같이 살자!」 확률 +0.15(최대 0.95). 단짝과 살면 입양 확률
  1.5배, 자리가 없으면 비용 없는 나들이 2배. 프롬프트의 선택지와 `context`, `met`, `dated`에 `king: true`가 붙습니다.
- 반려동물 자리 (`houses.json` `petSlots`): 집 없음 2, 원룸 3, 나머지 집 4. 자리가 2곳 이상 남으면 12 % 확률로 쌍둥이
  (`childBorn.twin`). 자리가 없으면 입양 대신 **이사 지원권**(`character.movingVoucher`, 다음 집값 20 % 할인, 최대 200, 한 장만).
  이벤트 `movingVoucher {charId, action: 'gained' | 'used', amount?}`.

## 3. 친구 사건

⭐2 칸에서 나오는 여럿이 함께하는 사건입니다(`events.json`의 `kind`, 코드 `friends.js`). 「친구」는 아직 골인하지 않은 다른 캐릭터입니다.

| `kind` | 내용 | 물어보는 것 |
|---|---|---|
| `thanks` 고마운 친구 | 둘 다 40(아이 시대 10), 고른 친구 매력 +1 | `friendPick` |
| `praise` 칭찬 릴레이 | 가장 많이 뽑힌 캐릭터 매력 +2, 30 (비기면 가난한 쪽) | `friendAll` (`context.notSelf`) |
| `visit` 병문안 | 다친 친구가 바로 낫고, 찾아간 쪽 60 | `friendPick` |
| `ladder` 사다리 타기 | 진 사람이 모두에게 10씩(최대 30, 빚은 안 생김) | 없음 |
| `trip` 다 같이 여행 | 2명 이상 가면 각자 30을 내고 매력 +1 · 운 +1 | `friendAll` (join / stay) |
| `santa` 비밀 산타 | 모두가 한 명씩 뽑아 20을 선물(은행 돈) | 없음 |
| `groupGift` 생일 파티 | 10 선물, 50 %로 답례 매력 +1 | `groupGift` |

- `praise`, `trip`, `groupGift`는 합쳐서 게임당 2번까지입니다(`room.groupEvents`).
- 결과는 `friendEvent {charId, eventId, kind, title, text, targetId|null, results: [{charId, amount, stats, role}], votes|null}`,
  `role` = giver · receiver · winner · loser · traveller · stay. 돈의 이유(`moneyChanged.reason`)는 `friendEvent`.
- 자기 자신은 고를 수 없습니다(409). 프롬프트에 대신 답하는 코드(테스트, 시뮬레이터)는 `prompts.js` `optionsFor(prompt, charId)`를 쓰세요.

## 4. 한판 승부

청년·중년에서 움직임이 끝난 칸에 **다른 플레이어**의 캐릭터가 있으면 둘이 짧은 승부를 합니다(`duel.js`, `balance.duel`). 이기면 상금,
져도 위로금과 운 +1. 아무도 돈을 잃지 않습니다.

| 게임 (`game`) | 규칙 |
|---|---|
| `rps` 가위바위보 | rock / scissors / paper, 「아무거나」(random) |
| `sum` 눈치 룰렛 | 1~5 중 하나(`n:1`…). 차이가 1~2면 **큰 수**가, 3~4면 **작은 수**가 이깁니다. 같으면 비김 |
| `tap` 먼저 탭하기 | 신호(1.5~4초 뒤)를 보고 누르기. 신호 전에 누르거나 안 누르면 놓친 것 |

- 세 게임이 차례로 돌아갑니다. 상금 청년 40 · 중년 60, 위로금 10, 비기면 상금 절반씩.
- 한 라운드에 한 번, 한 캐릭터는 2라운드에 한 번(`everyRounds`), 게임당 5번(`maxPerGame`, 빠른 인생 3번). 출발·갈림길·합류·월급날 칸은
  제외. CPU끼리의 승부는 사람이 없는 방에서만 열립니다.
- 프롬프트 `duel`은 두 사람이 동시에 답합니다. 서버 마감 20초, 화면 10초. `tap`은 `choose {optionId: 'tap', value: 반응 ms}`로 보냅니다.
  상대의 선택은 결과 전까지 아무에게도 보이지 않습니다(`view.js`가 가리고 `answered` / `cheered` 목록만 보냅니다).
- 응원: 구경하는 캐릭터는 `cheer {characterId, promptId, targetId}`로 한쪽을 응원하고, 맞히면 5를 받습니다. CPU와 골인한 캐릭터는
  응원하지 않고 관전자는 403입니다. 응원은 게임을 기다리게 하지 않습니다.
- 이벤트: `duelStarted {charId, targetId, tileId, game}` → `duelResult {charId, targetId, game, gameName, tileId, winnerId|null, draw, prize,
  consolation, sum, gap, picks: {<id>: {pick, ms, missed}}, cheers: [{charId, targetId, right, amount}]}`.

## 5. 찬스 광장과 소원

`passTile` 프롬프트의 선택지는 최대 다섯 개입니다. 지나가기만 해도 열리고, 정확히 멈추면(「딱 멈춤!」) 무엇을 골라도 찬스 버프를 함께 받습니다.

| 선택지 | 내용 |
|---|---|
| `wish` 소원 빌기 | 소원 메뉴 `wishPick`으로 이어집니다 |
| `buy` 구입 | 상점과 같은 진열(카드 1 + 아이템 2) |
| `houseView` 집 보러 가기 | 청년·중년만. 부동산 칸과 같은 매물 |
| `jobChange` 이직 | 갈 수 있는 다른 직업 하나 |
| `pass` 그냥 지나가기 | 기본값. 찬스 버프(월급 두 배 / 행운 주머니 / 액땜 / 성장 버프) |

- **1등 도착**: 시대마다 광장에 처음 닿은 캐릭터가 아이 시대 5, 청년·중년 20을 받습니다(`passFirst {charId, eraId, amount}`).
- **소원 메뉴** `wishPick` (`wishes.js`, 찬스 광장과 사찰이 함께 씀)
  - `money` 나를 위한 소원: 시주 10 × 시대 배율(아기 0.5 · 초등 1 · 중학 1.5 · 고등 2 · 청년 4 · 중년 5), 확률 0.3 + 0.04 × 운(0.1~0.7) →
    35 × 배율과 운 +1. 이뤄진 소원만 `wishes`에 쌓입니다(산신령 해금).
  - `all` 모두를 위한 소원(광장만): 시주 5 × 배율, 다른 캐릭터에게 2 × 배율씩, 내 운 +1. 소원 횟수에는 들어가지 않습니다.
  - `treasure:<uid>` 보물 소원, 최대 3개(아래). `back` 다음에 빌기(기본값).
  - 결과는 `promptResolved {kind: 'wishPick', source: 'pass' | 'temple', result: wishOk | wishFail | wishAll | treasure | back}`.
- **보물 소원** (`treasures.json` `wish`): 다른 캐릭터의 보물 하나를 내 것으로 해 달라고 빕니다. 시주는 청년 40, 중년·노년(사찰) 50.
  확률 0.15 + 0.03 × 운(최대 0.45). 한 시대에 한 번. 이뤄지면 원래 주인은 위로금 50을 받고, 주인의 변호사 카드는 소원을 막습니다.
  `treasureWish {charId, targetId, uid, treasureId, name, icon, source, cost, chance, result: ok | fail | blocked, compensation}`.

## 6. 보물섬 탐험과 기념품

- **보물섬 탐험**: 청년·중년의 보물 칸은 세 단계 탐험이 됩니다(현실: 얕은 바다 → 난파선 → 선장실, 🐹: 모래밭 → 동굴 → 요괴 둥지). 제주 여행에서 보물을 찾아도 같은 탐험으로 이어집니다. 노년에는 보물 하나를 바로 줍니다. 첫 보물은 꼭 나오고, 더 깊이 갈 확률은 55 % → 45 %(+ 운 × 1 %, 최대 75 %).
  실패하면 가방이 비고, 보물 지도가 있으면 한 번 지켜 줍니다. 프롬프트 `expedition`: `deeper` / `home`(기본값). 이벤트
  `expeditionStep {charId, source, step, stepName, chance, result: found | lost | saved | home, found, bag, uid?}`. 가방을 챙겨 돌아오면 보물마다
  `treasureFound {…, quiet: true}`가 나옵니다(컷인 없음).
- 보물에는 등급 `tier` 1~3이 있습니다. 진짜 값과 가짜 여부는 게임이 끝날 때까지 서버 밖으로 나가지 않습니다(`room.treasureValues`는 끝난 방만,
  `treasureRaw`와 `treasureFakes`는 절대 보내지 않음).
- **친구의 기념품** (`souvenirs`): 직업이 있는 친구가 있으면 청년 이후 보물 칸에서 25 % 확률로 그 친구가 사인한 물건을 받습니다. 친구 매력
  +1. 값은 **친구의 마지막 직업**이 정합니다: 직급 1~4 → 10 / 40 / 90 / 160, 숨은 직업 250, 무직 5. 물건 이름은 `jobs.json`
  `souvenir {name, icon}`.

## 7. 집

| `houseId` | 현실 이름 / 🐹 이름 | 가격 → 가치 | 자리 |
|---|---|---|---|
| `oneroom` | 원룸 / 동굴 방 | 300 → 315 | 1명 |
| `villa` | 빌라 / 숲속 오두막 | 700 → 735 | 1명 |
| `apartment` | 아파트 / 모두의 기숙사 | 1,200 → 1,260 | 여러 명, 청약 35 %로 30 % 할인 |
| `hanok` | 한옥 / 버섯 지붕 집 | 1,800 → 1,890 | 1명 |
| `penthouse` | 펜트하우스 / 별 전망 저택 | 3,000 → 3,150 | 1명 |
| `jeju_villa` | 제주 별장 / 바닷가 오두막 | 1,500 → 2,000 | 1명, 운 좋을 때만 매물에 |

- 매물은 3채이고, 살 수 있는 집이 하나라도 있으면 꼭 하나는 살 수 있는 집이 나옵니다. 살던 집은 가치의 70 %에 넘깁니다. 더 싼 집으로 옮기면
  차액을 돌려받습니다.
- **집 사건**: 월급날에 멈추면 50 % 확률로 집마다 다른 일이 생깁니다(좋은 일 2 : 나쁜 일 1).
  `houseEvent {charId, houseId, eventId, good, text, amount, stats, others, treasure}`.
- **리모델링**: 집 한 채에 2번. 집 선택 창(부동산 칸, 찬스 광장 「집 보러 가기」)에서 고르거나, 룰렛 전에 쓰는 빨간 카드 `remodel_ticket`(공사비 반값)으로. 기준 금액은
  집값(최대 1,500)입니다. 도배 4 % → +8 % 확정 · 욕실과 주방 8 % → 70 %로 +20 % · 옥상 수영장 12 % → 45 % +45 %, 35 % 그대로, 20 % −15 %.
  프롬프트 `remodel` (`remodel:<공사>` / `leave`), 결과 `remodelResult {charId, houseId, workId, name, cost, ticket, outcome: up | same | down,
  before, after, delta, remodels}`.
- **중년 집값 발표**: 중년이 시작될 때 집주인들의 집값이 한 번 움직입니다(0.9~1.1 × 뉴스, 0.8~1.2로 제한). `houseValueChanged {reason:
  'announce'}`. 노년 시세(`reason: 'market'`, 0.8~1.3)는 그대로입니다.

## 8. 월급날 남은 칸 보너스

월급날에 강제로 멈추느라 못 쓴 룰렛 칸마다 보너스를 받습니다: 아이 시대 1, 청년 3, 중년·노년 4 (`balance.paydayOver`). 「월급날 직행」
카드로 멈추면 없습니다. `paydayOver {charId, left, per, amount}`, 돈의 이유는 `overBonus`.

## 9. 올해의 특별상

게임마다 상을 새로 뽑습니다(`awards.json` `plan`, `awards.js`).

- 인생 전체·성인 모드: 고정 상 3개(커리어상 180, 보물왕 100, 건물주상 100) + 뽑은 상 4개. 뽑은 상 중 2개는 **예고**하고(인생 전체는
  청년, 성인 모드는 시작할 때) 나머지는 결과 발표에서 공개합니다.
- 어린이 모드: 고정 상 없이 5개를 뽑고(예고는 중학생), 상금은 절반입니다.
- 예고한 상을 아무도 받지 못하면 비밀 상이 하나 더 나옵니다. 비밀 상은 받을 사람이 있는 상만 순서대로 고릅니다.
- 뽑히는 상과 상금:

  | 상금 | 상 (`id`) |
  |---|---|
  | 90 | 대가족 집사상 `dabok` · 한길 인생 메달 `route_medal` · 행운상 `lucky` |
  | 80 | 천재 펫 집사상 `genius_parent` · 운없음 위로상 `comfort`* |
  | 70 | 룰렛 10의 제왕 `ten_king`* · 선물왕 `gift_king`* · 평생 월급왕 `salary_king` |
  | 60 | 인생 만렙 `max_level` · 이직왕 `job_hopper` · 여행왕 `traveller`* · 같이 놀기왕 `play_king` · 지력왕/체력왕/매력왕/운왕 `int_king str_king charm_king luck_king`* · 카드왕 `card_king`* |
  | 60 (🐹만) | 토벌왕 `hunt_king` · 풀뽑기왕 `weed_master`* · 라멘왕 `ramen_king` · 도망왕 `runaway_king` |

  `*` = 어린이 모드에서도 뽑힙니다. 조건(`metric`, `min`)은 `awards.json`에 있습니다.
- 화면으로 가는 것은 `room.awardPlan {fixed, announced, secretCount}`뿐입니다. 비밀 상의 id는 보내지 않습니다. 이벤트 `awardsAnnounced
  {awards: [{id, name, icon, desc, hint, bonus}], secretCount}`, 결과 행에는 `kind: fixed | announced | secret`.
- 계획이 없는 방(옛 저장, 단위 테스트)은 `awards.json` `legacy` 목록과 옛 상금을 씁니다.

## 10. 빠른 인생

방 설정 `pace: 'normal' | 'quick'`(없으면 normal). 캐릭터 4명이면 약 30분입니다(보통은 약 50분, 한 턴을 15초로 어림).

- 길이(`eras.json` `paces.quick`): 아기 1 · 초등 2 · 중학 2 · 고등 2 · 청년 8 · 중년 8턴, 노년 25칸. 직접 적은 턴 수가 이깁니다.
- 돈과 성장(`balance.pace.quick`): 버는 돈 × 1.4, 잃는 돈 × 1.3, 습관·동아리 능력치 +1, 반려동물은 룰렛 3번마다 성장, 입양 확률 2배,
  군 복무 2턴, 대학 2턴, 승진 경험치 2배, 한판 3번까지.
- 그대로인 것: 물건값, 학자금, 시작 자금, 노년 대회·경매·섬, 로또·쿠지, 보물, 특별상, 서로 주고받는 돈.
- 은행에서 받는 돈은 `flow.bankGain(tx, c, amount)`로 계산합니다(뉴스, CPU 핸디캡, 속도 배율이 함께 들어감). 새 규칙도 이 함수를 쓰세요.

## 11. 토벌의 요괴 (🐹)

괴물 대신 원작의 요괴가 나옵니다(사용자 결정). 나무위키 「몬스터(먼작귀)」 목차의 아홉 항목과 같습니다. `hunts.json`: 강도 1 곤충 요괴 `insect` ·
풍뎅이 `beetle` / 2 꿈 벌레 `bug` · 꿈 코끼리 `elephant` / 3 키메라 `winged_chimera` · 아노코 `anoko` · 오데 `ode` / 4(중년만) 세이렌 `siren` · 데카츠요
`dekatsuyo`. 승률은 강도가
정하고(85 / 65 / 45 / 28 %), 요괴마다 등장·싸움·승리·패배·도망 문구가 있습니다. 옛 id `small_chimera chimera big_chimera`는 옛 저장을 위해 가중치
0으로 남아 있습니다. 토벌·풀뽑기의 나머지 규칙은 `CLAUDE.md` 「World setting — server」.

## 12. CPU

- 새 결정의 성향표는 `balance.json` `cpu.prefs`의 `friendPick friendAll wishPick expedition remodel duel`(+ 성향별 줄)입니다. 표가 없는 종류는
  「강한 판단 3 : 나머지 1」로 고릅니다. 강한 판단은 `cpu.js` `CPU_ANSWERS[kind]`.
- 보통 난이도는 결정의 5 %만 강한 판단입니다(`cpu.levels.normal` `hardShare`, `cardHardShare`).
- CPU는 응원, 거래 제안, 선물, 훈수 베팅을 하지 않습니다. 탭하기 반응 시간은 난이도별 `duel.cpuTapMs`.
- 새 프롬프트를 만들면 `CPU_ANSWERS`에 답을 넣거나 기본값이 괜찮은지 확인하세요. `test/cpu.test.js`가 모든 프롬프트 종류를 검사합니다.

## 13. 확장하는 방법: `hooks.js`

기능 모듈은 엔진을 고치지 않고 등록만 합니다(`addHook(list, id, order, run)`, 작은 `order` 먼저). `engine.js`가 모듈을 import하면 등록됩니다.

| 목록 | 부르는 때 | 지금 등록된 것 |
|---|---|---|
| `ENSURE_HOOKS` `run(room, data)` | 모든 `applyAction`의 복사 직후(옛 저장 보정)와 시작할 때 | duel, people, records, houses, treasures |
| `START_HOOKS` `run(tx)` | `startGame` 끝 | awards |
| `ERA_HOOKS` `run(tx, eraId, chars)` | 시대 전환의 끝 | mid-market, awards |
| `LAND_HOOKS` `run(tx, c, {tile, left})` | 칸 효과 직후(`left` = 월급날 때문에 못 쓴 칸) | payday-over, house-event |
| `TURN_HOOKS` `run(tx, c)` → true면 다시 | 칸의 프롬프트가 끝난 뒤, `lifeStep` 전 | duel |
| `RESULT_HOOKS` `run(room, data)` | `applyResult` 처음 | souvenirs |
| `EVENT_KINDS[kind]` `{can, run}` | 별 칸이 `kind`가 있는 사건을 뽑을 때 | 3장의 일곱 가지 |

새 이벤트 종류는 `presentation.js`의 `EVENT_TYPES`(컷인이 있으면 `CUTIN_TYPES`도)에, 새 프롬프트는 `prompts.js` `registerPrompts`에 넣습니다.

## 14. 데이터 파일

| 파일 | 이 문서와 관련된 열쇠 |
|---|---|
| `board.json` | `tileTypes`, `eras.<시대>` (money, pool), `routePools` (`eraOverrides`), `loop`, `finalTrack` |
| `events.json` | `cls`, `kind`, 아슬아슬의 두 결말, 친구 사건의 숫자와 문구 |
| `partners.json` | `heartKing`, `birth`, `children` |
| `houses.json` | `petSlots`, `twins`, `voucher`, `payday`, `remodel`, `midMarket`, `texts` |
| `treasures.json` | `tier`, `expedition`, `souvenirs`, `wish` |
| `awards.json` | `plan`, `legacy`, 상마다 `modes`, `kids`, `hint` |
| `eras.json` / `balance.json` | `paces` / `duel`, `paydayOver`, `pace`, `passTile`, `shop`, `cpu` |
| `hunts.json`, `worlds/chiikawa.json` | 요괴, 🐹 이름·문구·추가 항목 |

`/api/meta`는 현실 데이터 전부와 `worldOverlays`, `paces`, `balance.{pace, duel, paydayOver …}`를 보냅니다.

## 15. 측정한 균형

도구: `scripts/simulate.js`, `scripts/cpu-game.js`, `scripts/senior-race.js`. 값은 이 규칙을 넣기 전 → 넣은 뒤이며, 두 값은 시드 1 / 2입니다.
바꾼 뒤에는 같은 도구로 다시 재서 비교하세요.

| 항목 | 현실 | 치이카와 |
|---|---|---|
| 인생 전체, 캐릭터당 결정 수 (평범한 사람) | 31.3 / 31.8 → 33.7 / 33.5 | 33.3 / 33.3 → 34.8 / 34.6 |
| 평균 총재산 | 2,264 / 2,356 → 2,533 / 2,512 | 2,343 / 2,426 → 2,601 / 2,556 |
| 쉬움 CPU 3명을 이길 확률, 평범한 사람 | 97 / 92 → 93 / 96 % | 96 / 94 → 94 / 98 % |
| 보통 CPU 3명을 이길 확률, 평범한 사람 (공평 25 %) | 35 / 37 → 29 / 27 % | 27 / 25 → 33 / 23 % |
| 보물이 1등을 바꾼 게임 | 12 / 12 % | 11 / 15 % |
| 특별상이 1등을 바꾼 게임 | 11 / 14 % | 17 / 18 % |

- 갈림길 1등 비율(공평 25 %, 단짝·반려 / 커리어 / 금전): 청년 24.7 / 26.0 / 24.6, 중년 24.2 / 24.7 / 26.2.
- 게임이 끝날 때 집을 가진 캐릭터 28~34 %, 단짝과 사는 집의 반려동물 약 1.6마리.
- 빠른 인생: 29.5~29.8라운드, 결정 23.0~23.7번, 평균 총재산 약 2,100, 쉬움 CPU 3명을 이길 확률 91~96 %.
- 선택지마다 「항상 이것만 고르는」 비교에서 공평한 몫보다 3 %p 넘게 이기는 선택지는 없었습니다.
