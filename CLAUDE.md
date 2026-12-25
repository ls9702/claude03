# CLAUDE.md — 인생게임 프로젝트 규칙

설계의 기준 문서는 `docs/PLAN.md` (아키텍처, 도메인 모델, 로드맵). 화면은 `docs/DESIGN.md`, 칸·소원·집·한판·특별상·빠른 인생은 `docs/CONTENT.md`.
The sections below are in the order the stages were built; where one of them disagrees with 「Redesign」 / 「Content additions」 (the last two
sections) or those documents, the later one holds.

## Conventions
- ESM everywhere (`"type": "module"`), no build step, no TypeScript, no frontend framework/bundler. Node 20+.
- Identifiers (code, JSON keys, ids) in English; all UI strings / error messages shown to users in Korean.
- Engine code (`server/game/*`) must be pure functions: take state, return new state (+ events). No I/O, timers,
  `Date.now()` defaults are the only allowed impurity (pass `now` explicitly in tests). Side effects only in
  `server/routes/*` and `server/store/*`.
- Rule content lives in `server/data/*.json`; code reads it via the `server/data/index.js` loader (`loadData(name)`,
  cached + deep-frozen). Don't `import` JSON files directly.
- Tests: `npm test` = `node scripts/run-tests.js`: `test/*.test.js` in parallel shards — one Node process per CPU core
  (≤ 8), each running its files one after another in that process (`--test-isolation=none`, `--test-force-exit`) →
  ≈ 6–8 s on 4 idle cores (10–15 s while other agents load the machine), ≈ 60 % of the CPU of one process per
  file. Shards are balanced (longest first) on the last runs' per-file times (`node_modules/.cache/
  jinsei-test-times.json`; tracked seed `scripts/test-times.json`, refresh with `TEST_SAVE_TIMES=1 npm test`); each
  shard's output is printed when it ends, then one summary
  (`# tests/pass/fail …`, `# failed:` with file:line). Args: files / `dir/*.test.js` / `--test-name-pattern=…`; env
  `TEST_SHARDS=n`, `TEST_ISOLATION=process`. **Files of a shard share globals**: a top-level `before/after/beforeEach/
  afterEach` is a root hook there (it also wraps the other files' tests of that shard — prefer per-test setup or
  `t.after`), and mock timers / `process.env` / module-level state (e.g. `setAssetIndex`, `setCharaMeta`) must be
  restored by the test that changes them. `npm run test:isolated` = `node --test test/*.test.js` (one process per file,
  ≈ 2× slower; rules out leaks between files — Node 22 no longer accepts a bare directory argument). `npm run
  test:legacy` = `test/legacy/*.test.js` (≈ 5 s): the slow full-size pixel work of LEGACY features (11-step AI art jobs
  + 402 resume + paper-doll reference composition, paper-doll diffExtract / front-back / erase masks + the part studio
  round trip) — not part of `npm test`; their cheap contracts stay in `test/charArt.test.js` / `test/assets-parts.test.js`.
  Use `node:test` + `node:assert/strict`, temp dirs for any disk I/O. Keep `npm test` fast (<10s): share expensive
  fixtures per file, keep full games short (small eraTurns / finalLength), no real sleeps where a mock timer works.
- Never commit secrets; keys via env or `data/secrets.json` (gitignored along with all of `data/`).
- **Gemini API is OFF in this repo's tooling by the user's decision (billing).** Never set a key, never call the API or run
  `scripts/gen-assets.js` / `part-qa.js --fix`. Exception: the user's OWN local Gemini skill (on their PC) may generate images
  for an explicit request file in `docs/asset-requests/*.json` — it saves PNGs to `assets-inbox/` (test batches: `assets-inbox/test/`).
  New art comes only from the user's images (all requests of `docs/asset-requests/` are delivered) → `node scripts/import-assets.js`.
- **We never draw pictures ourselves** (user decision: 「그림은 니가 그리지 마」, let Gemini / GPT make them): no hand-drawn SVG / 3D characters, monsters,
  scenes or objects. A missing picture = a 3D emoji, a stand-in scene or a tone pattern. Third-party assets: CC0 / MIT / OFL only, listed in
  `public/assets/CREDITS.md`; nothing of the original game, no official Chiikawa art.
- Do not run git commands; the orchestrator commits.

## Layout (Stage 1)
- `server/index.js` — `createApp({store, runner, adminPassword, heartbeatMs, assets, log, rate, trustProxy})` /
  `startServer({port, dataDir, adminPassword, heartbeatMs, debounceMs, log, assets, rate, trustProxy, finishedRoomTtlMs,
  lobbyRoomTtlMs})` (post-simulation ops options: see "Post-simulation fixes (server)"; port 0 = ephemeral,
  used by tests; `rate = {session?, login?: {windowMs, max}}` overrides the limits). Runs as main when executed
  directly; on Linux main first re-execs itself once (`process.execve`, Node ≥ 22.15) with `MALLOC_ENV`
  (`MALLOC_ARENA_MAX=2`, `MALLOC_MMAP_THRESHOLD_=131072`; skipped under `--watch`, when already set or with
  `JINSEI_NO_MALLOC_TUNING`) and `configureSharpForServer()` (`sharp.cache(false)`, concurrency 1) — RSS after 3 AI
  art jobs 418 → ~158 MB.
- `server/config.js` — `PORT`, `ADMIN_PASSWORD` (null when unset), `DATA_DIR` from env. `resolveAdminPassword(dataDir,
  explicit)`: explicit/env wins, else `DATA_DIR/admin-password` (random 10 chars, mode 600, created on first boot and
  printed once via `log` in Korean; later boots only say where the file is). There is no default "admin" password.
- `server/store/roomStore.js` — in-memory rooms + sessions, debounced JSON snapshots to `DATA_DIR/saves/<id>.json`
  and `DATA_DIR/sessions.json`, restore on `load()`. SSE registry: `subscribe`, `broadcast(roomId, event, payload)`,
  `broadcastState(roomId)` (per-session `viewFor`). Mutations go through `store.commit(nextRoom, logs)`
  (bump version, save, broadcast `state` + `log`); silent updates via `store.put(room)`. Snapshot writes are chained
  per file (serialized at call time, written after the previous write of that file) → an older snapshot can never
  overwrite a newer one; nothing is scheduled after `close()`. The debounce has a max wait (`maxWaitMs`, `SAVE_MAX_WAIT_MS`
  2000): a room committing faster than every `debounceMs` is still written at least every 2 s. Sessions `{createdAt, lastSeenAt}` (`hasSession`
  refreshes lastSeenAt, persisted at most hourly); `pruneSessions()` drops sessions unused for `SESSION_TTL_MS`
  (7 days) that are not a player of any room — at `load()` and hourly (`startPruning()`, started by `startServer`).
  `subscribe(roomId, sessionId, res, {state})` caps SSE streams at `MAX_STREAMS_PER_SESSION` (3) per session per room: the
  oldest first gets `event: superseded {roomId, reason: 'tabs', max}`, then is ended (the client stops reconnecting, see
  "E2E round 4 fixes"). Every write goes through `#send`: a stream whose unsent buffer (`res.writableLength`) exceeds
  `maxBufferedBytes` (`SSE_MAX_BUFFERED_BYTES` 1.5 MB — a client that stopped reading) is destroyed + unsubscribed (log
  「느린 SSE 연결을 끊었습니다…」). `state` frames go through `stateFrame(room, sub)`: the static board only when this stream
  has not got that `boardKey` yet (SSE board cache). `load()` skips save files whose players / characters / status are
  malformed (`savedRoomProblem`, Korean log) and fills missing `log` / `config` / `code` (`normalizeSavedRoom`).
- `server/game/lobby.js` — pure lobby rules (join, characters, ready, presence, start, end). Each returns
  `{ok:true, room, logs}` or `{ok:false, status, error}` and never mutates its input.
- `server/game/config.js` — room config validation. `server/game/order.js` — `buildTurnOrder`.
- `server/game/view.js` — `viewFor(room, sessionId)`: **the single place for masking** state sent to clients.
  Session tokens never leave the server: players are exposed as `p1..`, characters carry `ownerId`/`ownerName`/`isMe`.
  Add future secret-info masking (hands, bets, hidden jobs) here.
- `server/routes/{api,sse,admin}.js` — HTTP layer. Player auth = `X-Session-Token` header (`?token=` for SSE).
  Admin auth = HttpOnly cookie `jinsei_admin` (Path=/admin, Max-Age 7 days); `createAdminSessions` keeps
  sha256(token) → expiresAt in `DATA_DIR/admin-sessions.json` (mode 600) so a restart keeps the admin logged in.
  Rate limits (`routes/common.js` `createRateLimiter`, sliding window, self-pruning, per `clientIp(req)`):
  `POST /admin/api/login` `LOGIN_RATE` 10/min/IP → 429 "로그인 시도가 너무 많아요…", `POST /api/session`
  `SESSION_RATE` 30/min/IP → 429, reactions 5 per 2 s per session.
- `public/` — `index.html` + `js/app.js` (join → lobby → game → result), `js/api.js` (fetch/SSE),
  `js/ui/avatar2d.js` (`renderAvatar(parts, {size})` → SVG string), `js/ui/customize.js`, `admin.html` + `js/admin.js`.

## Layout (Stage 2 — engine core)
- `server/game/rng.js` — `createRng(seed)` mulberry32: `next/int/pick/weighted`, `.state` (uint32). The room keeps
  `rngState`; the engine resumes from it, so a restored game continues deterministically.
- `server/game/board.js` — `buildBoard(config, rng, data)` from `board.json` + `eras.json` (loop maps + the final race,
  see "Loop maps (원작식 순환 맵) — server"); nav helpers (`nextPosition` (wraps), `wrapsAt`, `lapPositions`, `tileAt`,
  `tileIdAt`, `findTile`, `eraPathLength` (= lap), `startPosition(eraIndex)`, `lapSize`, `paydayCount`, `passCount`).
- `server/game/engine.js` — `startGame(room, ctx)`, `endGame(room, ctx)`, `applyAction(room, action, ctx) →
  {room, events, logs}`; ctx = `{rng?, now?, data?}` (rng defaults to `createRng(room.rngState)`). Throws
  `EngineError{status}` (400/403/404/409). `action.actor` = `{sessionId}` | `{admin:true}` | `{system:true}`;
  omitted = trusted (tests/simulator, no ownership check). Every action copies the whole room with
  `server/game/clone.js` `cloneState` (deep copy of plain objects / arrays, ≈ 5× faster than structuredClone on a
  120 KB lifetime room; other types fall back to structuredClone; like a JSON save → restore, shared references become
  separate copies) — also used by lobby.js and view.js. Room state must stay JSON-like (no cycles).
- `server/game/spaces.js` — tile resolution (`resolveTile`) + the `routeChoice` / `groupGift` prompts; the `PROMPTS`
  registry lives in `prompts.js` (`registerPrompts`, each kind `{build(tx, c, extra) → spec, resolve(tx, pending)}`; Stage 6
  kinds in `growth.js` / `jobs.js`). Add new decisions/minigames by registering a kind.
- `server/game/effects.js` — tx helpers: `emit`, `addLog` (room.log cap 500 + `log` event), `changeMoney`
  (gains repay debt first; losses beyond cash become debt), `netWorth`, `josa`, `won` (만원 units).
- `server/game/result.js` — `computeRanking` (money − debt; later stages add assets/awards), `applyResult`.
- `server/store/gameRunner.js` — side-effect layer: `start/end/dispatch` via `store.transact` (commit = `state` +
  `log` + `events` SSE), one deadline timer per room (`GameRunner.deadlineOf`: `pending.deadlineAt` → `timeout`, else
  `turn.spinDeadlineAt` in awaitSpin → `{type:'spin', auto:true, actor:{system:true}}`), re-armed on every dispatch
  and on boot. `start` passes `ctx.secret` = crypto random uint32 (option `secret` for tests).
- RNG secrecy: the board is public and built from `room.seed`, so `startGame` mixes `ctx.secret` into the RNG after
  `buildBoard` (`mixSecret(state, secret)`); tests/simulator omit it (or inject one) and stay deterministic. Note the
  mulberry32 state is still 32-bit.
- `POST /api/rooms/:id/actions {type: spin|choose|bet|timeout, characterId, promptId, optionId, kind, pick, amount}`
  (spectators → 403 "관전자는 …"); admin `POST /admin/api/rooms/:id/actions {type}` — `timeout` (force-resolve the
  pending prompt), `forceSpin` (spin for the current character now, admin log line), `skipTurn` (engine `skip`: the
  current turn ends without moving, this turn's side bets are void). Not playing → 409 "게임이 진행 중이 아니에요.";
  forceSpin/skipTurn outside awaitSpin (or with a prompt open) → 409 "룰렛을 기다리는 중에만 대신 돌리기/턴 넘기기를
  할 수 있어요."; unknown type → 400. Response `{room: adminView, events}`.
- `public/js/game2d.js` (`createGameUI(root, {getMeta, act, toast})` → `render/onEvents/renderResult`) +
  `public/css/game.css` — 2D simple board; Stage 4's 3D board replaces only the track part.
- `scripts/simulate.js --games N --seed S` — headless random full games over the pure engine (random eraTurns are
  clamped to `minEraTurns`). `--bias --games N --seed S` = turn-order bias check (8-character lifetime, index order):
  final 1st-place share + average rank per turn position; `simulateBias({games, seed, data?})` is importable.

## Domain notes
- Room: `{id, code, status: lobby|playing|finished, config, players[], characters[], turn, log[], seed, version,
  nextPlayerSeq, nextCharSeq, createdAt, updatedAt}` (+ `artRequests {[sessionId]: n}`, `artRequestTotal` — never
  sent to clients). Config: `mode, eraTurns, maxCharacters, startingMoney, allowCpu, turnOrder, mcFrequency,
  turnTimeoutSec` (`TURN_TIMEOUTS` 0 = off (default) | 30 | 60 | 90 | 120), `rouletteMode` random | skill (see "Roulette skill mode"), `world`, `cpuLevel`, `holidays`,
  `growthOutfits`, `pace` normal | quick (빠른 인생). `minEraTurns(eraId, mode)`: route eras
  (young/middle_age) ≥ 3 ("청년 턴 수는 갈림길·합류 칸이 있어 3 이상이어야 합니다."), every other era ≥ `limits.minTurns` (1);
  checked on the merged config; the mode's final era (goal race) is skipped — `finalLength` (20–80, default 40, "노년 길이는
  20~80칸 사이의 정수여야 합니다.") is validated instead. `minTurnsTable()` → `/api/meta.minTurns` (final era → null).
- Player: `{id, sessionId, name, role: 'player'|'spectator', connected, lastSeen, ready, joinedAt}`. Spectators
  (`POST /api/rooms/join {code, name, spectator: true}`, `joinRoom(..., {spectator})`) may join lobby/playing/finished
  rooms (max `MAX_SPECTATORS` 20), do not count toward `MAX_PLAYERS` (4), cannot create characters / ready / spin /
  bet / choose (403 `spectatorFail()`), can send reactions and open SSE. A session keeps its first role. `viewFor`
  exposes `players[].role` and `me.role`; `adminSummary` has `spectators`.
- Character ids `c<seq>` and player ids `p<seq>` are per-room counters; `seq` = creation order.
- Playing room adds: `board {eras:[{id,name,turns,loop,lap,tiles[],routes?:{love|career|money:{tiles}},fork?,rejoin?} |
  {id,name,turns:null,loop:false,final:true,length,tiles[]}]}`, `eraIndex` (the shared era), `rngState`,
  `bets {[turnNo]: {[charId]: {kind,pick,amount,target,resolved,staked?,won?,delta?,refunded?}}}`, `promptSeq`, `result {ranking, forced}`,
  `pension {recipients[], decidedAt, turnNo} | null`.
- Side bets (`balance.bets`): `ranges {"1-3":[1,3], "4-6":[4,6], "7-10":[7,10]}`, `payouts` per pick (stake
  included) `{odd:2, even:2, "1-3":3, "4-6":3, "7-10":2.5}`; winnings `betWinDelta` = floor(amount × (payout − 1))
  → no pick has a positive expected value (tested for every stake). `/api/meta.balance.bets` carries both. The stake is
  HELD at bet time (see "Post-simulation fixes (server)"). Any pending spin mod that changes the value bets settle on —
  `cards.BET_VOID_MODS` exact / range / rush AND 택시 max2 / 층간소음 min2 (`betsVoided`, `betVoidReason`) — refuses new bets
  (409 「…카드로 정해져서 / 두 번 돌려서 훈수 베팅을 할 수 없어요.」) and voids + refunds the turn's bets when the card is played
  after them (a visible taxi was +58 % EV).
- 기초연금 (`balance.pension`): recipients are decided ONCE at the transition into the pension era — bottom
  `bottomN` characters by FAMILY-average total assets (`pensionRankWorth`: `pensionWorth` = cash − debt + house + items,
  averaged over `pensionFamily` = one player's characters (same owner session); every CPU is its own family; ties → the
  poorer character itself, then creation order; ≥ `minCharacters`) → `room.pension`; each recipient is paid at once (amount
  = base + the gap between the richest family average and the recipient's × gapRatio, ≤ max). Never more than `bottomN`
  payouts. (E2E-4: with per-character worth a player could gift cash between own characters right before the transition to
  make one look poor; the family average can't be moved by own-character transfers.)
- Goal race (final era only since the loop maps): `goalPrizes [60,50,45,40,35,30,25,20]`, `bonusSpinUnit` 2,
  `retirePrizeMult` 0.5 (조기 은퇴).
- Board: tile ids `${eraId}:${main|love|career|money}:${index}` are stable. Every era but the final one is a loop map
  (`tiles[0]` = start; route eras: fork `stop` + `merge` inside the ring, three equal route tracks); the final era is a
  linear goal race ending at `goal` — details in "Loop maps (원작식 순환 맵) — server".
- Character (in game): `money, debt, position {eraIndex, route:'main'|route, index (0 = the era start)}, era, route
  (the route of the current lap, null off-route), routeHistory[{era, route, completed}] (one per lap), laps, finished,
  place, goalBonus, retired?, pensionGiven, chanceBuff, club`.
- Turn: `{order, currentIndex, phase: awaitSpin|resolveSpace|awaitDecision|endTurn|gameOver, pending, turnNo, round,
  eraRound, eraTurns, move, spun, lastSpin, spinDeadlineAt}` (`eraRound`/`eraTurns` null in the final race; `move` =
  a paused move; `spun` / `announce` are internal). `pending = {promptId, kind, charId, title, text, forCharacterIds[], options[],
  defaultOptionId, simultaneous, answers{}, deadlineAt|null, context}`. Multi-character prompts get
  `balance.prompts.multiTimeoutMs` (40000); single-character ones `decisionTimeoutMs` (null) else the room's turn
  timer. Host turn timer (`config.turnTimeoutSec` > 0): every `turnStarted` sets `turn.spinDeadlineAt = now +
  sec×1000` (ms epoch; null when off / after the spin); the runner auto-spins (log "⏰ 시간 초과! …자동으로 돌렸어요.",
  `spun.auto: true`) and single prompts time out to their default. Engine `spin` with `auto` needs a system actor and a
  passed deadline (409 "아직 시간이 남았어요.").
- Events: `turnStarted, spun, moved{path,halted}, landed{tileId,tileType,grade,route}, moneyChanged{delta,reason,money,debt}`,
  `prompt, chose` (optionId omitted for simultaneous prompts), `eraChanged, routeChosen, finished{place,prize},
  bonusSpin, betPlaced, betResolved, promptResolved{promptId,kind,charId} (exam/groupGift result anchor),
  gameOver{ranking}, log{text,tone}`. Since Stage 5 every event also has `tone, emotion, scene, line, cutin, lineTag`
  (see Stage 5). Events are broadcast to everyone → never put secret info in them (masking lives in `viewFor`).
- `viewFor` masks: other sessions' pending answers (exposes `pending.answered[]` instead) and unresolved bets.
- Every tile type has a handler (`resolveTile`); add new tiles as handlers + `PROMPTS` entries. Rule modules plug into the engine through
  `server/game/hooks.js` (`docs/CONTENT.md` §13).
- Player looks (CH-1): `character.avatar = {character: rosterId, props: {head?, face?, neck?, hand?, back?}}` (roster.json /
  props.json, see "Chiikawa conversion (CH-1) — server"); partners `{npc, props}`, pets `{pet}`. LEGACY: avatar part ids in
  `server/data/avatars.json` (human paper doll) stay stable contracts for the asset pipeline only; `eraOutfits` is legacy.
- Reactions are SSE-only (`reaction` event), never stored in room state.

## Asset studio (Stage 3)
- `server/assets/gemini.js` — `createGeminiClient({dataDir, fetchImpl, env, model, dailyCap, sleep, now, log})` →
  `generateImage({prompt, refs:[{path|buffer}], aspectRatio, model})` → `{buffer, mimeType, text, model}` over plain
  REST (`x-goog-api-key` header). Key: env `GEMINI_API_KEY` → `DATA_DIR/secrets.json` (`setKey` writes mode 0600).
  The key is scrubbed from errors and must never appear in responses/logs (tests grep for it). Limiter 2, 3 retries
  on 429/5xx/network, daily cap in `DATA_DIR/assets-usage.json` (env `ASSET_DAILY_CAP`, `GEMINI_MODEL`). The
  `timeoutMs` (120 s) abort timer stays armed until the response body is fully read (stalled body → retryable
  `NETWORK` "응답 시간이 초과되었습니다").
- `server/assets/manifest.json` + `manifest.js` — items `{id, kind, label(KO), aspect, size?, prompt(EN template with
  {{style}}/{{sameStyle}}/{{magentaBg}}/{{whiteBg}}/{{keepCharacter}}/{{fullBody}}/{{seamless}}/{{noPeople}} + item
  vars), refs[], output (relative to public/assets/generated/), postprocess[], status todo|candidate|accepted,
  accepted{file, model, promptUsed, generatedAt,...}, meta{}}`; sprites add `frames[{id,prompt}]`, `frameDelays`,
  `anchor`. `validateManifest` checks ids/outputs/refs/cycles; `saveManifest` validates + writes atomically.
  Add items by editing the JSON; never rename existing ids/outputs (the game keys off them).
- `server/assets/postprocess.js` (sharp) — `chromaKey` (corner-sampled backdrop + hue kill + despill + small
  component removal, keeps canvas size), `whiteToAlpha` (border flood fill), `trim`, `resize`, `normalizeFrames`
  (bottom-center baseline + bbox height), `sheet` → `{buffer, meta}`, `animatedWebp`, `isSeamless`, `applySteps`.
- `server/assets/studio.js` — `createStudio({dataDir, manifestPath, outputDir, client|fetchImpl, env})`:
  `generateCandidates` (→ `DATA_DIR/asset-candidates/<id>/<n>.png|.preview.webp|.json[|.anim.webp]`), `accept`,
  `upload`, `regenerate` (force), `deleteCandidates`, `listItems`, `publicIndex`, `invalidateIndex`, `select` (CLI).
  Refs must be accepted first (409 `REF_MISSING`); accepted items are only regenerated with `force`. Every candidate
  path goes through `candDir(id)` (`ITEM_ID_RE` + containment → 400 `BAD_ID`; `..%2Foutside` is decoded by Express).
  `publicIndex()` is cached, keyed by the manifest file's mtime+size and invalidated by every manifest save /
  `writeOutput` (accept, upload).
- Routes (`server/routes/adminAssets.js`): `/admin/api/assets/*` behind the admin cookie (`GET /`, `/status`,
  `/items/:id`, `POST|DELETE /key`, `POST /generate/:id` → 202 job, `GET /jobs/:jobId`, `GET /candidates/:id[/:n]`
  (`?preview=1`, `?anim=1`), `DELETE /candidates/:id`, `POST /accept/:id {n}`, `POST /upload/:id` raw `image/*` or
  JSON `{data: base64, process}` — parsed only after auth). Public `GET /api/assets` →
  `{version, assets: {<id>: {url, kind, width, height, meta, anchor?, sheet?, anim?}}}`. Page `/admin/assets`.
- Client contract for later stages: `public/js/assets.js` — `await loadAssetIndex()` once, then `assetUrl(id, fallback)`,
  `assetInfo(id)`, `findAsset({kind, ...meta})` (e.g. `{kind:'frame', tone:'love'}`, `{kind:'bg', scene:'office'}`,
  `{kind:'icon', tile:'money'}`, `{kind:'pose', character:'schoolgirl', pose:'jump'}`); all return null/fallback when
  an asset is not accepted yet, so keep the SVG placeholders as the default path.
- Tests use `test/assetFixtures.js` (synthetic magenta/white images, fake Gemini fetch, temp manifest copy) and small
  real samples in `test/fixtures/`. Never hit the real API in tests.

## 3D board (Stage 4)
- Three.js is an npm dependency; `postinstall` → `scripts/vendor.js` copies it, the addons we use and the fonts into `public/vendor/`
  (gitignored). `index.html` has the import map (`three`, `three/addons/`). No CDN.
- The look, the modules of `public/js/scene/` and the budgets per quality (high ≤ 140 draw calls / 220k triangles, low ≤ 90 / 90k, tv ≤ 70 /
  50k) are in `docs/DESIGN.md` §3. Pure (node-testable) modules: `math track layout town chase camfit quality animator chunks labelSpots pinPack
  podiumLayout tileIcons pawnParts mascotParts`. Keep new scenery inside the era build steps (`eraWorld.js`) and their merged meshes.
- `board3d.js` `createBoard3D(canvas, {quality, meta, hooks})` → `setBoard(board, {eraIndex, key, world}) / setCharacters / setCurrent / setView /
  view / overview / resetCamera / focusEra / showFork / setAim / setViewInsets / prepareEra / playEvents / onIdle / isBusy / whenIdle / reaction / resize /
  setQuality / stats / dispose`, `.animator`. Hooks: `onStep onSteps onRoulette onRouletteTap onSpinResult onViewChange onError tempo covered moneyHome`
  (`covered()` = an opaque cut-in lies over the canvas → nothing is drawn).
- Camera (`camfit.js`, pure): `fitPoints(points, {azimuth, polar, fov 40, aspect, inset, align, avoid})` = exact perspective fit at a fixed
  orientation; `avoid` boxes are cleared by sliding along the slack, never by zooming. `overviewView(layout, …)` = whole map, `zoneView` = the
  branch zone, `coverInset`, `fogRange`, `quantizeAngle` (fits cached per ~1°). `setView('follow' | 'overview')`: follow = the chase camera
  (`chase.js`); overview is refitted on resize / rotation and stays until switched back; TV quality is always the overview (`TV_ORBIT`).
  localStorage `jinsei.boardView`. game2d passes the HUD boxes with `setViewInsets({top, bottom, left, right, avoid})`.
- Sync model: SSE `state` arrives before its `events`. `setCharacters` never teleports a piece while an animation may follow; pieces glide to the
  authoritative tile only when the animator is idle. `moved` drives from `event.from` along `event.path`. `setCurrent` is applied when idle.
- `game2d.js` owns mode selection: `?board=2d|3d` > localStorage `jinsei.boardMode` > auto (WebGL probe; too slow → high → low → 2D, remembered in
  sessionStorage `jinsei.board3dFallback`). Quality: `?quality=high|low|tv` > localStorage `jinsei.quality` > device heuristic. `?debug=1` exposes
  `window.__board3d` and `&fpsMin=` for fallback tests.
- Engine events stay the only animation input; a new animation = a handler in `board3d.js` `handlers` (+ the type in `ANIMATED_EVENTS`,
  + its length in `shared/pacing.js` `STEP_MS`). Floats and toasts go through `hooks.onStep` → `game2d.feedback(e, true)`.
- `gameUI.animator` (null in 2D) → `pause()/resume()` between steps, `enqueue(fn)` a custom step (a cut-in that resolves when closed),
  `setHandler(type, fn)` to wrap an event's animation. A handler returning a Promise blocks the queue (safety timeout 12 s per step; `maxMs`).

## Cut-ins & sound (Stage 5)
- `server/game/presentation.js` — pure post-pass `decorateEvents(events, {room, data, seed})`, called at the end of
  `applyAction`/`startGame`: every event gets `tone` (love|career|treasure|good|bad|holiday|result|neutral; aliases
  money→treasure, info→neutral), `emotion` (joy|cry|angry|sweat|love|shock|neutral), `scene` (school|mountain-trail|
  wedding-hall|office|hospital|…|none), `line` (speech bubble; null for chose/betPlaced), `lineTag`, `cutin` (bool).
  Explicit `tone`/`emotion` set at emit sites win. `landed` looks at its follow-ups (money/log/prompt) for the outcome.
  Lines come from a sub-RNG `createRng(hashSeed(engineRngState, turnNo, index, type))` → identical for all clients
  and the gameplay RNG stream is not consumed. The prompt presentation is copied onto `turn.pending` (`tone, emotion,
  scene, line, cutin`) so a reloaded client rebuilds the prompt cut-in from state. `EVENT_TYPES`/`CUTIN_TYPES` list
  what the tests enforce — a new event type must be added there (and get a mapping).
- `cutin: true`: `landed` on `tones.cutinTiles` (not when a prompt follows — the prompt cut-in replaces it; star / unlucky tiles only with a drawn
  event or grade 3, thrill never: its `thrillResult` speaks), `routeChosen, finished, prompt, promptResolved, gameOver` and the later
  `CUTIN_TYPES`. Money tiles and `moneyChanged` stay on the board (floating text).
- Data: `server/data/lines.json` (`tags.<tag>` = 5–30 반말 lines, placeholders `{name} {era} {amount} {place}` …),
  `server/data/tones.json` (tone → frame asset id | null, colors, sfx, default scene; `scenes` → bg asset id;
  `eraScenes/routeScenes/tagScenes/eventScenes`, `cutinTiles`, `tileTones`, `sfx` event map). Both are in `gameData()`;
  `/api/meta.presentation` = tones.json. `PROMPTS[kind].resultCutin` → `promptResolved` anchor.
- Client pure module `public/js/ui/cutinMap.js` (node-tested): `planCutins(events)` (anchor + money/log follow-ups;
  prompts excluded — they are state-driven), `poseFor`, `expressionFor`, `resolveSceneBg`, `tagLabel`, `autoAdvanceMs`,
  `sfxForEvent` (`layerPlan`, `resolveCharacterArt` = legacy avatars).
- `public/js/ui/cutin2d.js` `createCutin(document.body, {getMeta, assets:{findAsset, assetUrl}, audio})` →
  `show(group|event|spec, {characters, room, onClose}) → Promise` (queued), `queue`, `showPrompt(pending, {characters,
  forMe, room, onChoose})` / `closePrompt(id)` / `promptId`, `hide`, `reaction({emoji,name})`, `busy/busyEvents/
  whenIdle/onIdle`. Overlay z-index 22 (above the top bar, below the inbox and toasts). Spectators auto-advance 4 s,
  owners 7 s, prompts never (deadline). Phases, zones and modules: `docs/DESIGN.md` §5. A spec is `{key, kind, tone, scene, tag, who, text[], line, speaker, chips[],
  cast[{char, pose, emotion}], bigWin, currentId, era, autoMs, characters, prompt?}` — later stages can build specs
  directly (e.g. wedding with spouse in `cast`, stat chips in `chips`).
- game2d: 3D → wraps animator handlers (`getHandler`/`setHandler`) for `landed, eraChanged, routeChosen, finished,
  promptResolved`: after the board animation it pauses the animator, shows the cut-in, resumes on close. 2D → cut-ins
  are queued straight from `onEvents`. Prompts: cut-in options when `promptCutins()`, else the decision sheet. `gameOver` is not a board
  cut-in: the result show starts after `game.finale()`. `isBusy/whenIdle` include event cut-ins. localStorage `jinsei.cutins`, `?cutins=off`.
  `?debug=1` also exposes `window.__cutin`.
- Sound: `public/js/audioBank.js` (pure tables: `SFX`, `MUSIC`, which event sounds how) + `public/js/audio.js` (`install()` unlocks on the first
  gesture; `play(name)`, `setScene`, `setEra`, `playEvent(e)` = tones.json `sfx` map; localStorage `jinsei.muted|bgm|volume`). 86 effects and 16
  tracks in `public/assets/audio/(sfx|bgm)_<name>.mp3` made by `scripts/build-audio.mjs`; a file of the same name replaces one; a missing file
  falls back to the synthesizer. `GET /api/audio` lists the files once (no 404 probes).
- New scene = a `bg-<scene>` manifest item + `tones.json.scenes` / `sceneFallbacks` + `SCENES` in presentation.js; a new line tag needs a pool in
  lines.json; stat chips → `spec.chips` (`{text, kind}`).

## Customization UI (Stage 5.5-A) — LEGACY since CH-1 (human paper-doll avatars; player looks are roster characters + props, see "Chiikawa conversion (CH-1)")
- `avatar2d.renderAvatar(parts, {size, bg, title, expression?, crop?, hat?})` — SVG head-and-shoulders portrait for every
  avatars.json option (build = torso `scaleX` group, face = head path, 20 hairs, 30 outfits via the `OUTFIT_PAINTERS`
  table + `OUTFIT_HATS`/`OUTFIT_BACKS` for police cap/chef toque/dino hood/idol headset). Gradient/clip ids are unique per
  call (`av<n>-s|h|c|k|t`; strip them when comparing markup). `expression` ∈ `AVATAR_EXPRESSIONS` (neutral joy cry shock
  angry love sweat) swaps brows/eyes/mouth + fx. `crop` = `AVATAR_CROPS` key or "x y w h". `hat:false` hides outfit
  headwear (thumbnails). `tintable:false` outfits (doctor/police/chef/taekwondo) use `FIXED_OUTFIT_COLORS` and ignore
  `outfitColor` (`outfitTintable(id)`). A new option = a new branch/table entry here and in `pawnParts.js`; the
  distinctness tests in `test/avatarCustomize.test.js` fail until both render it differently.
- `pawnParts.js`: build → body x/z scale, face → head scale (+ jaw box for square), `OUTFITS_3D` table (painters return
  `{sleeves, legs}`), `HATS_3D`, `FIXED_OUTFIT_COLORS_3D`. Budget ≤ 2000 triangles per pawn (tested on heavy combos).
- `customize.js` — `openCustomizer(host, {title, initial, submitLabel, onSave, onCancel}) → {destroy, getAvatar}`:
  fixed overlay dialog (`body.cz-open`), tabs from `buildTabs(defs)` (avatars.json `tabs`, leftovers → 기타), swatch
  grids for `COLOR_PARTS`, cached zoomed thumbnails (`THUMB_CROPS`, only the active tab re-renders), 2-row horizontal
  scroll on mobile for > `MANY_OPTIONS`, radiogroup keyboard nav (arrows move focus, Enter selects), outfit color locked
  for fixed-color outfits, 🎲 전체/이 탭만 (`randomizeParts`), 2D|3D preview (3D lazily via `pawnPreview`, hidden in
  2D board mode / no WebGL), expression chips 기본/기쁨/울음/놀람, empty `.cz-ai-slot` in the footer (Stage 5.5-D).
- Preview hook: `setPreviewRenderer(fn|null)`; `fn(avatar, {expression, size, defs})` → markup string | Node |
  Promise of either (stale results dropped; null/throw → SVG fallback). Open customizers re-render immediately.

## Paper-doll layers (Stage 5.5-B) — LEGACY since CH-1 (human paper-doll avatars; player looks are roster characters + props, see "Chiikawa conversion (CH-1)")
- Every avatar option is a transparent layer on ONE shared 1024×1536 canvas, same front-facing pose, so composing =
  drawing the stack at (0,0). Made by Gemini *edits* of a bald, blank-faced mannequin ("keep everything, ONLY add X")
  + `diffExtract` (edit − base inside a category region). Neutral colours are tinted in the browser.
- Pure contract `server/assets/partStack.js` (no Node/DOM; part C imports/copies it): `CANVAS`, `CROP {x:96,y:24,
  w:848,h:1376}` (union of all layers), `Z_ORDER = backHair, mannequin, face, outfit, cheek, eyes, mouth, frontHair,
  hat, accessory` (eyes slot = eyesClosed when blinking / expression, which also drops mouth), `partId.*` /
  `partOutput.*` (option ids slugged camel→kebab: `hanbokTrad` → `hanbok-trad`), `NO_LAYER` (face slim, cheek none,
  accessory none), `EXPRESSIONS` (joy cry shock angry love sweat shy), `layerStack(avatar, {lookup, avatars,
  expression, blink})` → `[{slot, id, src, tint:{channel,color,ref,mode}|null, erase?:[urls]}]`. `lookup(id)` =
  `/api/assets` entry `{url, files?, meta}`. Missing layers are skipped; a missing outfit build variant falls back to
  the `normal` build (without its erase mask).
- Ids / files (under `public/assets/generated/`, WebP; extras = same stem + `-<key>`, listed in `accepted.files` and
  in `/api/assets` `files` minus generation-only `base`/`src`): `part-mannequin-<body>-<build>` →
  `parts/mannequin/<body>-<build>.webp` (display: underwear recoloured dark) + `-base` (keyed original with pale-cyan
  underwear = edit ref/diff base); `part-hair-<id>` → `parts/hair/<id>.webp` (whole layer) + `-front` + `-back`
  (= whole hair, drawn under the mannequin) + `-erase?`; `part-face-<id>`, `part-eyes-<id>`, `part-eyes-closed-<id>`,
  `part-mouth-<id>`, `part-cheek-<id>`, `part-expr-<id>`, `part-acc-<id>` → `parts/<face|eyes|eyes-closed|mouth|
  cheek|expression|accessory>/<id>.webp`; `part-outfit-<id>-<body>-<build>` → `parts/outfit/<body>-<build>/<id>.webp`
  (+ `-hat` headwear drawn above front hair, + `-erase`). `meta.src: true` items (eyes, hair bob) also publish
  `-src` (keyed edit) used as ref/base by glasses / closed eyes / hair accessories.
- `erase` masks (alpha = cut) = pixels an edit removed from the mannequin (ears hidden by hair, underwear beside
  narrow trousers); apply destination-out to backHair AND mannequin.
- Tint contract (`server/assets/tintMath.js`, pure RGBA): `tintPixels(data, meta.tintRef, colorHex, {mode})` keeps
  luminance relative to the reference (ref-bright pixel → exactly the target, darker → target×k, brighter → blend to
  white). `meta.tint`: `skin` (mannequin, face overlays, freckles; mode `selective` = only skin-hued pixels) → avatars
  `skin[].color`; `hair` → `hairColor[].color`; `outfit` → `outfitColor[].color`; `null` = natural colours (eyes,
  mouths, expressions, accessories, `tintable:false` outfits). `meta.tintRef` = measured neutral median at accept;
  `meta.neutral` = the colour asked for (hair #4a4440, outfits #c8c8c8, skin #e6b48f).
- Pipeline: manifest kind `part`, meta `{category, option, body?, build?, slot, tint, tintMode?, tintRef?, base,
  src?, expression?, diff?}`; steps `chromaKey, resize:1024x1536` then `mannequin` (+`alignHead` for variants, aligned
  by head box) or `diffExtract:<hair|face|eyes|mouth|cheek|expression|accessory|body>` (needs `meta.base`, a
  dependency in `topoOrder`). `postprocess.js`: `detectFigure`, `regionBox`, `diffExtract[Detailed|Pixels]` (global
  shift registration, luma/opponent distance with chroma ×2, wider search for line art, neutral-only chroma veto for
  hair/outfits, close → open, hole fill, silhouette hug, edge band for inner-face parts), `splitFrontBack`,
  `splitHat`, `mannequinDisplay`, `alignToHead`, `tintLayer`, `composeLayers`. Studio: candidates hold
  `<n>.<layer>.png`; `accept` publishes all layers; `reprocess(id, n)` re-runs extraction from `<n>.src.png` (no API).
- Add an option: add it to `server/data/avatars.json` (+ promptDesc) → `node scripts/gen-part-manifest.js`
  (idempotent upsert, keeps accepted) → `node scripts/gen-assets.js --kind part --accept-first --parallel 2` →
  `node scripts/part-qa.js [--fix]` (alignment/coverage QA, regenerates outliers) → `node scripts/part-sheets.js --out
  <dir>` (contact sheets) for a visual check.
- Tests: schema / gen-part-manifest / layerStack / tint math in `test/assets-parts.test.js`; the pixel extraction tests and
  the studio round trip in `test/legacy/assets-parts-pixels.test.js` (`npm run test:legacy`).

## AI character art (Stage 5.5-D) — LEGACY since CH-1 (human paper-doll avatars; player looks are roster characters + props, see "Chiikawa conversion (CH-1)")
- Optional per-character illustration set generated with Gemini that matches the customization exactly. Room state:
  `character.art = {key, status: 'pending'|'ready'|'failed', progress: 0..1, reason?, files?: {base, poses: {idle, wave,
  jump, cheer, cry, shock}, expressions: {joy, cry, shock, angry}}}` + `character.artGenerations` (successful player
  requests) + `character.artRequests` (player requests made). URLs `/api/char-art/<key>/<name>.webp` (`base`, `pose-<id>`, `expr-<id>`; `?v=<rev>` only after an admin
  force). Transparent WebP, 1024×1536, schoolgirl placement (bbox y 371..1303, feet on 1303, centred x 512).
  `viewFor` passes `art` to everyone (contract fields only).
- `server/assets/charArt.js` — pure: `artKey(avatar)` (sha256 of stable JSON + `ART_VERSION`, 24 hex), `ART_STEPS`
  (base + 6 poses + 4 expressions = 11), `artFiles(key, rev)`, `describeAvatar`/`buildArtPrompt` (STYLE bible +
  promptDesc of every category, hex colours, outfitColor skipped for `tintable:false`, "match the reference character's
  design exactly", magenta, full body, front view), `buildEditPrompt(step)`, `classifyError` (402 → "AI 생성 크레딧이
  부족합니다. 관리자에게 문의하세요.", 401/403/NO_KEY/DAILY_CAP fatal). Service `createCharArtService({dataDir, client,
  avatars, composeRef?, styleAnchorPath?, stepRetries=2, editConcurrency=2})`: `generate(avatar, {onProgress, force})`
  → `{key, cached, promise, detach}` (jobs deduped per key across rooms; detach of the last listener cancels before
  the next step), `cached(key)` (sync), `filePath(key, file)` (regex + containment). Base refs = style anchor +
  `composeReference` (paper-doll `layerStack` + `composeLayers` of the exact avatar on white); edits ref = base on
  flat magenta. Each result → `chromaKey` → `placeFigure` (base) / `normalizeFrames([base, frame])` → WebP. Cache
  `DATA_DIR/char-art/<key>/{index.json, *.webp}`; index lists finished steps, so a failed/cancelled job resumes.
  Uses the studio's Gemini client (same limiter, retries and daily cap).
- `server/store/charArtRunner.js` — `CharArtRunner(store, service, {throttleMs=1000, limits?})`: `request(roomId, charId,
  {admin, force, sessionId})` (409 without key / already pending / limit; cached look → ready at once, not counted).
  Limits (`balance.json` `charArt` → `artLimits()`: `perSession` 2, `perCharacter` 1, `perRoom` 8) count REQUESTS at
  request time — a failed, cancelled (delete) or edited-away job still counts: `character.artRequests`,
  `room.artRequests[sessionId]` (survives delete/recreate), `room.artRequestTotal`. Admin requests skip the
  per-session/per-character limits but count toward and respect the room cap unless `force`. Per-room queue (max 1
  running job per room), progress committed ≤ 1/s per room + SSE `charArt {charId, status, progress, done?, total?,
  reason?}`, `syncCharacter(room, charId)` (called by add/edit routes: unchanged look keeps art, changed look → cached
  set or cleared; lobby `updateCharacter` itself drops `art` on an avatar change), `cancel` (delete), `restore()`
  (boot: pending → failed "서버 재시작"), `enabled()` (key present). `createApp` exposes it as `app.locals.charArt`.
- Routes: `POST /api/rooms/:id/characters/:charId/art` (owner 403, lobby 409, feature off 409 "AI 일러스트 기능이 꺼져
  있어요", limits above → 409 Korean, → 202 pending | 200 cached), admin `POST /admin/api/rooms/:id/characters/:charId/art?force=1`,
  `GET /api/char-art/:key/:file` (key `/^[a-f0-9]{16,64}$/`, file `/^[a-z0-9-]+\.webp$/` → 400; `max-age=604800`),
  `GET /api/meta` → `features.charArt`.
- Client: `public/js/ui/charArt.js` `mountArtSlot(slot, {initial, target, getAvatar})` renders into the customizer's
  `.cz-ai-slot` (button → "AI가 그리는 중… n/11" → thumbnail + "완성!", failed → reason + 다시 시도); `openCustomizer`
  accepts `art: {roomId, charId}` (else it finds the edited character in the saved room by name + avatar). Polls the
  room once a second while pending. Hidden when `features.charArt` is false or the look is unsaved.
- TEST-ONLY smoke hook: env `CHAR_ART_FAKE=1` (fake Gemini echoing the reference on magenta; `402` = credits
  exhausted; `CHAR_ART_FAKE_DELAY_MS`, default 250) → `server/assets/fakeGemini.js`. Never set it in production.
  Tests (`test/charArt*.test.js`) inject `assets.studioOptions.fetchImpl` / `charArtOptions` / `charArtThrottleMs`; the
  full image jobs (11 steps, 402 resume, reference composition) are in `test/legacy/charArt-pipeline.test.js`
  (`npm run test:legacy`).

## Layered avatars (Stage 5.5-C) — LEGACY since CH-1 (human paper-doll avatars; player looks are roster characters + props, see "Chiikawa conversion (CH-1)")
- Shared pure modules: `public/js/shared/partStack.js` + `public/js/shared/tintMath.js` are the ONLY implementations
  (served as `/js/shared/*`); `server/assets/partStack.js` / `tintMath.js` are `export *` re-exports, so server code,
  scripts and tests keep their imports. Keep both files free of Node/DOM imports (a test greps for it).
- `public/js/ui/avatarCompose.js` — browser compositor, pixel-identical to `scripts/part-sheets.js` (mean abs diff
  < 0.3/255). `composeAvatar(avatar, {expression, blink, size, crop: 'full'|'bust'|'face'|{x,y,w,h}, dpr})` →
  `Promise<canvas|null>` (a fresh copy, class `av-cmp`; null = layers missing → keep the SVG). `size` = CSS px of
  the longer side, canvas = size × dpr (≤ 2). `peekAvatar(...)` = synchronous copy when cached (no SVG flicker),
  `preloadAvatar`, `composeKey` (pure, normalized avatar in `defs.order` + expr + blink + size + crop + dpr),
  `stackFor` (= `layerStack` + fixed-colour outfits forced untinted), `COMPOSE_CROPS`, `FIGURE_SPAN` (hairline 200 …
  feet 1360: the cut-in figure box), `composeGeometry/levelFor`, `layeredPreviewRenderer` (customizer hook,
  registered in app.js). Caches: images by URL (+ alpha bbox measured once on a 128×192 thumb), prepared layers
  (tint via `tintPixels` / erase via destination-out, cropped to the bbox, at working level 0.25|0.5|0.75|1; LRU 90),
  composed results (LRU `COMPOSE_CACHE_MAX` 40). AI art: `AI_CROPS` (schoolgirl placement), `composeArt(url, {size,
  crop})` / `peekArt`. `composeStats()` for debugging.
- Source priority = pure `cutinMap.resolveCharacterArt(character, {pose, expression, portrait})`: `art.status ===
  'ready'` → AI file (non-idle pose file > expression file (joy/cry/shock/angry) > idle pose > base; portraits: base >
  idle) > paper-doll layers (`motion` = requested pose, `expression` ∈ `PART_EXPRESSIONS`) > SVG (compose → null).
  `expressionFor(emotion)` now also returns `part` (joy cry shock angry love sweat shy).
- `avatar2d.renderAvatarLayers(parts, {pose, emotion, name, flip, art})` (cut-ins; `cutin2d` passes `char.art`):
  AI → `<img class="av2-layer full ai">` (broken file → layers from then on); layers → composed canvas
  `.av2-layer.cmp.main` sized from `FIGURE_SPAN` (inline height/bottom) + a `.blink` canvas toggled every 3–6 s
  (`.av2.blinking`); SVG last. `el.dataset.source` = ai|layers|svg. Layered art has only the front pose: poses are
  CSS motion (`data-pose`: jump hop, cheer bounce + ✨ overlay, wave sway (`.av2.cmp`), cry sob, shock shake);
  `playSprite()` = procedural double hop (`.av2.bigjump`). `layerPlan` stays
  for Stage 6 costume sets. `preloadAvatarLayers(characterOrAvatar, {expressions})`.
- Portraits: `renderPortrait(el, characterOrAvatar, {size, crop: 'face'|'bust', title})` (SVG first, composed/AI
  canvas `canvas.av-pt-img` when ready; AI art uses the bust of `files.base`), and for HTML templates
  `portraitHtml(subject, opts)` + `hydratePortraits(root)` right after `innerHTML` (synchronous when cached). Used by
  lobby cards (bust), HUD panel / now-playing / decision sheet / ranking (face), cut-in tabs. 2D board pawns (26 px)
  and admin stay SVG.
- Customizer: preview = `layeredPreviewRenderer` (bust in the circle; 「전신 보기」 chip `[data-crop-toggle]` passes
  `crop: 'full'` → `.cz-preview.full` tall card); expression chips → part expressions.

## MC NPCs (Stage 5.6)
- 호야 (`hoya`, boy, the OLDER brother, 리액션, goofy 반말 "~멍!") & 봄이 (`bomi`, girl, his YOUNGER sister, 진행, chic deadpan
  짧은 존댓말 "…그렇습니다"/"흥", teases her brother) — the user's Shih Tzus. 호야 calls her 봄이 / 봄이야 / 동생; 봄이 calls him
  오빠 / 호야 오빠 (never 누나 / 형 / 언니 / 호야 씨 — `test/mc.test.js` checks it). mc.json profiles carry `gender` + `relation`;
  gen-mc-manifest `DOG_DESC` says "a boy … the older brother" / "a girl … the younger sister". Photos live
  ONLY in `DATA_DIR/mc-refs/` (gitignored); never copy them into `public/` or tracked paths.
- Data: `server/data/mc.json` (`getMc()`, in `gameData().mc`): `order`, `expressions` (neutral joy surprise sad angry proud
  sleepy), `poses` (idle wave clap mic), `profiles.<id>` {name, role, personality, speech, looks, colors}, `bigAmount`,
  `frequency.<many|normal|few|off>` {label, medium, minor (chances), cooldown, duoChance}, `situations.<key>` {weight
  big|medium|minor, lead hoya|bomi|any, duo true|false|'chance', vars[], hoya/bomi: {expression, pose}}, `eraSituations`,
  `tileSituations` (tile type → situation; `{}`: outcomes such as `childBorn`, `jobChanged`, `treasureFound` speak, not the landing). Pools: `lines.json` `mc.<key>.{hoya,bomi}` = string | {t, e?, p?},
  `mc.<key>.duo` = 2–3 line dialogues [{s, t, e?, p?}] (both MCs). Tests: ≥6 per speaker + ≥6 duos per situation,
  ≤48 chars, placeholders ⊂ situation `vars`, every 호야 line has 멍. `birth` = Stage 8 `childBorn`.
- Engine: `presentation.js` `attachMc` (end of `decorateEvents`) → qualifying events get `mc: [{speaker, line, expression,
  pose, part?}]`, `mcWeight`, `mcKey`, `mcStudio` (game start + first character entering each era after the first).
  Situations: gameStarted→gameStart, first turnStarted→firstSpin, eraChanged→era<Era>|eraChange, routeChosen→routeChoice,
  landed→tile situation | bankrupt/bigWin/bigLoss/smallWin/smallLoss (skipped when a prompt follows), moneyChanged
  pension, exam promptResolved→examPass/Fail, finished→goalFirst/goalLast/goal, betResolved win→betWin, gameOver→result
  show (parts intro/winner/last/penalty, also copied to `room.result.mc` for reloads). Sub-RNG `hashSeed(seed, turnNo,
  index, type, 'mc')`; big = always (unless off), medium/minor roll `frequency` and respect `room.mcState.cool`
  (`{cool, eras[], firstSpin}`, engine-only). Room config `mcFrequency` many|normal|few|off (default normal;
  `server/game/config.js` `MC_FREQUENCIES`, admin form 많이/보통/적게/끄기). `/api/meta.mc` = mc.json + `lines` (mc pools).
- Client `public/js/ui/mc.js`: `renderMc` (the delivered pictures via `mcArt`: pose > expression > neutral; `mcSvg`, an SVG dog, only when the
  neutral picture is missing),
  `createMcBooth` / `playMcScript` / `mcScriptMs` / `mcSpeakers`, `createMcCorner` (fixed bottom-right booth for lines outside
  cut-ins, waits for `cutin.whenIdle()`), `mcLinesFrom` / `resultMcFrom` (client picking for the lobby greeting and the
  result fallback after an admin force-end). Sizes come from `--mc-size` (cut-ins use `cqw`).
- Cut-ins: `planCutins` groups carry `mc` (anchor's lines, else the first follow-up's), `studio` (anchor lines of an
  `mcStudio` event) and `mcEvents`. `cutin2d`: `spec.mc` → `.ci-mc` small booth bottom-right of the window after the
  character line (1.2 s apart, auto-advance stretched, never blocks ▼); `cutin.studioSpec(lines, {key, tone, title, era,
  characters})` → spec `kind: 'mc'` (TV studio bg `findAsset({kind:'bg', scene:'studio'})`, `.ci-studio` = beams, monitor with the topic, desk, the two
  dogs). game2d: `showGroup` = studio (if any) then the event cut-in;
  gameStarted studio from `onEvents`; other `mc` events → corner (3D: after their animator step via `MC_CORNER_TYPES`
  wrappers). Result intro = studio (`part: 'intro'`) → podium cut-in with the other parts as `spec.mc`. `mcFrequency: off`
  hides everything client-side too. Sound: `audio.play('bark', {mc})` (`SFX_NAMES` has `bark`).
- 3D: `scene/mascots.js` — the dogs (cut-outs of their pictures) comment from the flying 「인생 방송국」 booth at the roadside (`boothSpot`: never over
  the HUD, wheel or pins); `mascotParts.js` = primitive dogs, only without pictures. API `setMascots(on)`, `mascotReact(kind)`.
- Assets: manifest kind `mc` (meta `{mc: hoya|bomi|duo, expression | pose}`), items `mc-<dog>-<expression>` (7),
  `mc-<dog>-pose-<wave|clap|mic>`, `mc-duo`, plus `bg-studio` (kind bg, meta.scene studio — NOT in tones.json scenes).
  `localRefs: ['data/mc-refs/<file>']` (validated by `localRefName`; plain file names only) are read by the studio from
  `DATA_DIR/mc-refs` at generation time (realpath containment, 409 `LOCAL_REF_MISSING`, 400 `LOCAL_REF_INVALID`), sent as
  JPEG refs, never published. `scripts/gen-mc-manifest.js` = idempotent upsert of the 22 items (prompts describe the
  markings). All delivered (2026-12) through the sheets `mc-<dog>-base|faces|poses`.
- Tests: `test/mc.test.js`.

## Host tools & hardening (post-5.6 fixes)
- Contract for the client (details above in Stage 1/2 + Domain notes): room config `turnTimeoutSec` (0|30|60|90|120),
  state `turn.spinDeadlineAt` (ms epoch | null) + `pending.deadlineAt`; admin actions `timeout | forceSpin | skipTurn`;
  spectators via `POST /api/rooms/join {code, name, spectator: true}` → `players[].role`, `me.role`; bets
  `balance.bets.payouts[pick]` with ranges 1-3 / 4-6 / 7-10; group prompts 40 s.
- Tests: `test/fixes-engine.test.js` (pension, bet EV, turn timer, skip/force spin, RNG secret, era minimums,
  spectators, small bias simulation), `test/fixes-server.test.js` (admin password file, persistent admin sessions,
  rate limits, host tools + spectators over HTTP, SSE cap, session TTL, ordered writes, runner auto spin with mocked
  timers), `test/fixes-assets.test.js` (candidate traversal, index cache, Gemini body timeout, AI art request limits).
- sharp ≥ 0.35.4 (npm audit clean).

## Verification fixes — client (post-5.6)
- Pure policy `public/js/ui/cutinPolicy.js` (`test/client-cutinPolicy.test.js`): `classifyGroup(g, {mine, mode, promptForMe, gameOver, queued,
  globalOff, fastForward, myTurn})` → `full|banner|skip|defer` (my events full; 「관전 컷인」 `full|compact|off`, default `compact` = other
  players' minor events as banners, big ones full; a pending prompt of mine turns every event cut-in into a banner; others' full cut-ins
  beyond `SPECTATOR_BACKLOG` 2 queued become banners), `mergeGroups` (one batch's consecutive groups of the same OTHER character → one
  cut-in, biggest anchor wins), `myPendingChars`, `ROUTE_INFO` / `routeOptionInfo` (server `option.desc` wins), `betPicks(balance.bets)`.
- game2d: every group goes through `presentGroup` (3D animator handlers classify at play time; `full` pauses the animator, banners never do).
  My prompt: `cutin.preempt()` + `showPrompt(p, {urgent})`; it waits for the wheel and the walk that led to it (`hudModel.promptWaitMs`, ≥ 15 s
  of a deadline stay). Others' prompts: 「전체」 = the waiting cut-in, else one banner. Setting: localStorage `jinsei.spectatorCutins`,
  `?spectatorCutins=`; legacy `jinsei.cutins=off` → off; `?cutins=off` = board only incl. prompts → decision sheet.
- `public/js/ui/banner.js` `createBanner(root, {getMeta, blocked})` → `show(spec, {ms})` (spec = `cutin.specFromGroup`), `clear`, `busy`; no pointer
  events, waits while a cut-in is open, backlog 2, `spec.mergeKey` + `spec.merge(prev)` merge into the strip on screen / queued.
- cutin2d: `createCutin(..., {now})` (server clock for countdowns); the cast is preloaded before a window opens. Prompt options keep their buttons
  while only `answered` changes (no swallowed clicks); route options show a description line; prompt tag = its title.
- Commands and bets are held while the board, the HUD or a cut-in still shows what led to my turn (`hudModel.turnReady`, `MY_TURN_GRACE_MS` 700).
  Countdowns: `turn.spinDeadlineAt` (⏱) and `pending.deadlineAt` via `format.secondsLeft` + `api.clockOffset()` (HTTP `Date` header bounds,
  `format.clockBounds`). `run()`: a 409 after the state moved on → silent resync (app `resync`), no toast. `spun.auto` → toast.
- Spectators (`me.role === 'spectator'`): 「👀 관전」 join (`POST /api/rooms/join {spectator:true}`, empty name → 관전자), `body.spectator`,
  `.game.spectator` hides spin / bet; the lobby lists spectators separately. Names: `format.graphemes/nameLength/clampName/nameFits` +
  `ui/nameInput.js` `bindNameInput(input, counter)` (n/12 counter, IME-safe cut).
- Admin: host box (turn / phase / deadline + 「프롬프트 시간 초과 처리」「대신 룰렛 돌리기」「이번 턴 건너뛰기」 → `POST
  /admin/api/rooms/:id/actions`), 「턴 제한 시간」 select (`meta.turnTimeouts`), era minimum hints (`meta.minTurns[mode][era]`).
- CSS habits: `minmax(0,1fr)` grids — grid items need `min-width: 0` or a nowrap child widens the page; inputs ≥ 16 px on touch devices; the
  reaction client paces itself (4 per 2 s, no toast on 429); no floating emoji while a cut-in is open.

## Stage 6 — stats, careers, jobs (server)
- Data: `server/data/jobs.json` (`jobs[]` 17 regular + 6 hidden `{id, name, icon, hidden, desc, requires: {stats?, education?},
  ranks: [{name, salary}], rankUp: {stat, base, perStat, expNeeded}, injuryRisk, outfit, scene, tone, unlock?}` + `partTime`
  (id `parttime` 알바, 3 ranks)), `news.json` (era news `{id, eras?, title, text, tone, effects}`), `events.json` (life events of the
  star / thrill / unlucky tiles, `cls` = tile class: `{id, cls, eras?, text {name}, money?{min,max}, scale?, stats?, tone, scene?, emotion,
  lineTag?, conditions?{job: id|'any'|'parttime'|'none', education, route}, weight?, kind?: 'groupGift', gift?}`), all via
  `gameData()` (`getJobs/getNews/getEvents`) and `/api/meta.jobs|news` (+ `balance.stats|military|career`).
  `balance.json`: `stats` (cap 10, start 2 + 1 seeded point; adult mode +5), `habits`, `exam` (probability table), `career`
  (tuition, collegeTurns, 재수), `military`, `jobs` (offer count/weights, salary era mult, rank-up/education/exam bonuses,
  injury, overtime, max-rank 성과급). `avatars.json.eraOutfits` = contract table (client `effectiveAvatar`).
- Board: tile types `habit` (kids eras), `salary` (the forced-stop 월급날, placed by `placePaydays`, never in a pool), `job`. The pools are in
  `board.json`, explained in `docs/CONTENT.md` §1.
- Modules: `prompts.js` (registry `PROMPTS` + `registerPrompts`, `openPrompt`, `resolvePrompt`; `resultCutin: true` always
  emits a `promptResolved` anchor, `'auto'` only when the resolution emitted no other anchor (`ANCHOR_TYPES`); a plain object
  returned by `resolve` is merged into it, e.g. exam `{result}`, habit `{result, stat}`, jobTile `{result}`); `growth.js`
  (`initLife`, `ensureLife` (pre-Stage-6 saves), `examChances/examOutcome`, habit/exam/career/military prompts,
  `spinSteps`, `startMilitary/endMilitary/graduate`, **`lifeStep(tx, c)`**); `jobs.js` (`jobDef`, `eligibleJobs`,
  `offerWeight/offerCandidates/offerJob`, `hire`, `salaryAmount/paySalary`, `rankUpChance/tryRankUp`, `rollInjury`,
  `unlockMet/checkHiddenUnlocks`, `resolveJobTile`, jobOffer/jobTile/hiddenJobOffer prompts); `news.js` (`NEWS_DEFAULTS`,
  `newsEffects/effectsFor`, `drawNews`, `applyEraNews`, `drawStartNews`); `spaces.js` keeps tiles + routeChoice/groupGift
  (+ `eventConditionsMet/eventPool`). `effects.js`: `addStat/addStats` (clamp 0..cap, `statChanged` with the actual delta),
  `addDebt` (loans), `round5`, `statName/statText`; `josa(word, '으로/로')` handles ㄹ.
- Character (public): `stats {int,str,charm,luck}`, `education none|college|elite`, `examResult elite|college|fail|null`,
  `military {status none|serving|done|exempt, turnsLeft, deferred?}`, `job {id, rank, exp, injured} | null`, `jobHistory
  [{id, rank (highest), era (hired in)}]` (every job incl. the current one), `hiddenUnlocked [jobId]`; additive: `school
  {tier, turnsLeft} | null` (enrolled), `careerDone`, `careerChoice college|job|retake`, `retook`, `skipTurns`, `badEvents`.
  Room: `news {eraId: newsId}` (in `viewFor`), config `growthOutfits` (bool, default true).
- Turn flow: `continueTurn` resolves prompts, then runs `lifeStep` for the current character until it opens nothing:
  전역 (turnsLeft 0) → 졸업 (`educationChanged`, int +1) → 진로 prompt (lifetime; since the loop maps it comes BEFORE the spin via `preSpinStep`, see "Loop maps") → 군 복무 decision →
  job offer (`jobOffer`, or 알바 at once when nothing is eligible) → automatic 입대 (mandatory body, not enrolled) →
  `routeChoice` (only when the character stands on its era's fork stop; the stop tile itself never opens it) → hidden-job unlocks (`hiddenJobUnlocked` +
  `hiddenJobOffer`). Loop guard 64. `endTurn` skips characters with `skipTurns` (재수) with a log line.
- Rules: habit prompt (4 options, stat +gain (+1 at `bonusChance`), money cost/roll × era scale × news). 수능: `r = rng.next()`
  vs `examChances` (base + int×지력 + luck×운 + news `examBonus` (+ `retakeBonus`)), the better result is kept. 진로: college
  (tuition as debt, `collegeTurns` of school, then graduation → job offer), 바로 취업, 재수 (not for elite, once: skip
  `retakeSkipTurns`, retake exam → a pass enrolls, a fail goes to work — no second 진로 prompt). 군 (CH-1: no gender —
  `balance.military.mandatory` false / `volunteer` true): everyone with str ≥ `volunteerMinStr` → volunteer prompt, else exempt;
  only with `mandatory: true` (data override) everyone is drafted — enrolled → prompt 지금/졸업 후 (once), otherwise automatic
  after hiring (job kept). Serving: spins move `ceil(value/2)` (`spun.steps`, `halved: true`), military pay
  `military.pay` per spin and on salary tiles (0 since the post-simulation fixes → no pay, a log line on salary tiles), str
  +`strGain` (1) at 전역; school is paused. Jobs: `eligibleJobs` = requirements + news
  (`jobRequireDelta`, `jobDelta`) + education; offers weighted by `offerWeight` (1 + 0.5×(Σreq−3) + 1.5 with a degree), no
  hidden jobs. Salary tile: `ranks[rank-1].salary × salaryEraMult × news salaryMult (× partTimeMult) × (injured ? 0.5)`,
  jobless students = 알바 pay; exp +1 → passive rank-up at `expNeeded`. Rank-up chance = base + perStat×stat +
  luckBonus×luck + educationBonus (+ examBonus on a promotion exam) + news `rankUpBonus`, clamped; success → `rankUp` + the
  job's stat +1; injury blocks. Job tile: `jobTile` prompt 승진 시험 (or 성과급 at max rank) / 전직 (one eligible candidate,
  `option.jobId`) / 야근 (`overtime.salaryShare` 50 % salary, exp `overtime.exp` 0, str −1); students / soldiers only look around; a pending unlocked hidden job
  is offered instead. Injury: `injuryRisk × news injuryMult` after salary / promotion exams → `injured` = 2 turns (+ the 🤕 status card; 🧿 건강기원 부적 blocks it)
  (decremented per spin). Hidden unlocks (data `unlock`, all must hold, job eras only; values since the post-simulation
  fixes): 우주비행사 int 8 & str 8; 국민 MC max rank of 개그맨/배우/유튜버 (now or history) & charm 8; 재벌 총수 max 대기업 &
  net worth ≥ 3,000; 트로트 스타 senior & charm 7 & luck 7; 산신령 (Stage 9) 사찰 소원 성취 `wishes` ≥ 2; 건물주 (Stage 8)
  houseSwaps ≥ 3 or penthouse / jeju_villa (loop-map values: 우주비행사 9/9, 국민 MC charm 9, 재벌 총수 net worth ≥ 1,200 (E2E-4;
  was 2,000), 트로트 스타 charm 9 & luck 9, 산신령 wishes ≥ 8 (granted 찬스 광장 소원 count too; 모두를 위한 소원 never), 건물주
  houseSwaps ≥ 3 (E2E-4; was 4)). News: every era transition (loop maps: `eraTransition`, not a first entrant; adult mode draws 청년 at start) → `room.news[era]`, `newsFlash`
  (global, no charId; MC studio `news`), `statBonus` for every entrant; effects via `effectsFor(tx, c)` (character's era).
- Events: `statChanged {charId, stat, delta, value, reason}` (habit/event/news/military/graduation/rankUp/overtime),
  `jobChanged {charId, jobId, fromJobId, rank, reason: hire|change|hidden|parttime}`, `rankUp {charId, jobId, rank, rankName}`,
  `salary {charId, jobId, rank, amount}` (+ `moneyChanged` reason salary), `injured {charId, jobId, turns}`,
  `hiddenJobUnlocked {charId, jobId}`, `newsFlash {eraId, newsId, title, text, tone}`, `militaryStart {charId, turns}`,
  `militaryEnd {charId}`, `educationChanged {charId, education}`; moneyChanged reasons tuition (debt), military, habit,
  overtime, bonus. Presentation: all in `EVENT_TYPES`; `CUTIN_TYPES` + jobChanged rankUp hiddenJobUnlocked injured newsFlash
  militaryStart educationChanged (statChanged / salary / militaryEnd are follow-ups; militaryEnd is a boundary); job events
  use the job's `scene`/`tone`; event tiles use events.json `lineTag`/`scene`/`tone` (eventId rides on the log event);
  character-less logs use the `neutral` pool. New line tags (5–10 each) + placeholders `{job} {rank} {news} {stat}`.
  MC situations `job` (hire only), `promotion`, `hiddenJob`, `injury`, `military`, `news` (studio) — never a job-tile landing.
- Balance (`scripts/simulate.js` prints the Stage 6 block: spins per mode, lifetime decisions per character by kind, final
  job distribution, 알바/무직/hidden %, final ranks, salary share of income, stats at era entry, exam / career / military
  splits, net worth by education and by route per era, news counts).
- Tests: `test/stage6-life.test.js` (init, stat caps, habits, exam table, 진로 branches incl. 재수 once, 군 복무, news,
  migration, restore mid-career), `test/stage6-jobs.test.js` (data schemas, offers, salary, rank-ups, injury, job tile, all
  6 hidden unlocks, presentation/MC mapping, random lifetime games, growthOutfits, `/api/meta`).

## Stage 6 — client (stats, jobs, growth outfits)
- Pure `public/js/shared/growth.js` (no imports; node-tested in `test/client-growth.test.js`): `effectiveAvatar(character,
  {room, meta, jobs, props, job?})` = the look drawn in game — only in playing/finished rooms with `config.growthOutfits !==
  false`: era props, `job: true` eras → the job's props (`roster.effectiveLook`). `characterEra` =
  `character.era` else board position. `displayCharacters(room, {avatars, jobs, overrides: {[id]: {job}}})` → characters
  with `avatar` = effective look + `chosenAvatar`. Also `STAT_KEYS/STAT_INFO` (지력 🧠 / 체력 💪 / 매력 ✨ / 운 🍀 + colours),
  `statCap(meta)` (`balance.stats.cap`, else 10), `statPct`, `statRows`, `statChip`, `salaryChip`, `jobInfo`, `jobBadge`
  (icon · name · ★ rank/max · rankName · injured · partTime · hidden), `rankStars`, `rankSalary`, `educationLabel`
  (대졸/명문대졸), `militaryLabel` (복무 중 (n턴)/군필/면제), `requirementBadges` (`requires` {stats:{…}} / flat / education),
  `optionExtras(pending, option, {jobs})` (job prompts: icon, rank-1 salary, requirement badges; `option.jobId` wins).
- game2d draws a **display room**: `render(room)` → `displayRoom()` (WeakMap display → raw, so internal `render(ui.room)`
  calls are safe); `ui.rawRoom` = server view. Everything that reads `c.avatar` (portraits, cut-in cast, banners, tabs,
  pieces, pins, result) gets the growth props; lobby / picker keep using `state.room` (chosen look). Caches key off the look
  JSON, so an era / job change re-renders. `cutinOpts(g)`: a `jobChanged` cut-in shows its character in the event's job costume.
- Side list rows (`.gc-row` button, `data-char-detail`): job badge and status tags; tap → the status sheet (`openStatus`, facts from
  `ui/statusFacts.js`). Result rows: final job badge + 학력 (`.rk-career`). Everything hides when the fields are absent.
- News: `data-el="news"` badge (📰 title of the shown character's era: `room.news[eraId]` → `/api/meta.news.news`,
  else the last `newsFlash` payload; tap → `data-el="newspop"`). `newsFlash` → 2D strip `data-el="newsflash"` / 3D
  `b3.showBanner('📰 …')`. `planCutins` folds the batch's newsFlash into the era's studio group (`g.news`, its own MC
  lines appended to `g.studio`, no separate cut-in); without a studio group (adult mode: after gameStarted) it keeps its
  own studio lines + `news`; studio spec `news` → `.ci-news` 「📰 속보」 strip; MCs off / no lines → `kind: 'news'` cut-in.
- Cut-ins: `cutinMap.STAGE6_ANCHORS` (jobChanged rankUp hiddenJobUnlocked injured newsFlash militaryStart
  educationChanged) are anchors even without `cutin: true` and are follow-up boundaries; `statChanged`/`salary`/`militaryEnd`
  follow-ups → `g.stats[]`/`g.salary[]`/`g.discharged[]` → chips (`ci-chip stat stat-<key>`, `salary`, 🎖️ 전역; a salary
  chip replaces its moneyChanged chip); a militaryEnd with no anchor before it = its own group → banner.
  `spun.halved`/`steps` (serving): 2D float / 3D pop 「🪖 n칸」, spin hint 「(🪖 복무 중 n칸 이동)」.
  `tagLabel`: 💼 취업/전직 (reason hire/change), 🧾 알바 시작 (parttime), 🌟 숨은 직업 전직 (hidden), 🎉 승진, 🌟 숨은 직업 해금, 🤕 부상, 🪖 입대/전역, 🎓 졸업, 📰 뉴스 속보. `cutin2d` `STAGE6_LOOK`
  (tone/scene/pose/emotion/sfx defaults; server values win), `spec.badge` → `.ci-badge` (job icon, name, ★, rank name),
  `spec.fx: 'gold'` (hidden job: gold frame + sparkles), cast `glyph` (🤕 🪖 🎖️ 🎓), `spec.sfx` ('fanfare' for hire /
  rank-up / graduation). Prompt options get `badges` (💵 첫 월급, requirement badges) in the cut-in and the decision sheet.
- Policy: `isBigGroup` adds jobChanged/rankUp/hiddenJobUnlocked/newsFlash (full even in compact); `MINOR_TILE_TYPES`
  habit/salary never count as big; `BANNER_TYPES` militaryEnd = banner (also mine). Option labels drop a leading copy of the
  option icon (`optionLabel`); no 💵 badge when the server desc already names the pay. Merge ranks: hidden 9, job/rankUp 8.
- 3D: animator `ANIMATED_EVENTS` + statChanged, salary and the Stage 6 anchors; board3d handlers float stat changes (stat colour), pop
  💼⭐🌟🤕🪖🎖️🎓 (+ confetti for rank-up / hidden / graduation), newsFlash banner. A look change waits for the animator, then ✨.
- Debug (`?debug=1`): `window.__game` = the game UI (`render`, `onEvents`, `renderResult`, `room` = display room).

## Stage 7 — cards, items, interaction (server)
- Manual asset import (the user draws in the Gemini app, no API): `assets-inbox/<asset id>.png|jpg|jpeg|webp` (gitignored
  except its README) → `node scripts/import-assets.js [--dir assets-inbox] [--only id[,id]] [--dry-run] [--keep]` =
  `importAssets({dir, only, dryRun, keep, manifestPath, outputDir, dataDir, studio, log})` → `studio.upload(id, buf,
  {process: true, watermark: true})` (item postprocess, accepted `source: 'upload'`), inbox file deleted unless `--keep`,
  Korean summary per file (output size, % transparent for keyed kinds, warnings: small source upscaled, aspect far off,
  almost no / almost all transparency, 워터마크 제거 (x,y) | 없음). Unknown id / kind part / sprite → skipped, exit 1. Picture sheets (several
  drawings in one file) and placed characters: see "Chiikawa art pipeline (CH-2)". The
  studio gets a client that refuses API calls. `watermark: true` (upload option, set by the importer): first
  `server/assets/watermark.js` `removeWatermarkDetailed` un-blends the Gemini-app sparkle ✦ (white alpha overlay:
  obs = orig·(1−a) + 255a → orig = (obs − 255a)/(1 − a), a ≥ 0.9 inpainted). Alpha template = tracked
  `server/assets/watermark-alpha.png` (64×64, a×255, max a ≈ 0.31, averaged from 16 flat-magenta 1024² originals);
  placement `WATERMARK_RULE`: s = √(w·h)/1024, centre (w − 120.5·s, h − 120.5·s) (checked at 1024², 1024×687, 1024×572).
  Search ±6 px then sub-pixel × ±6 % scale; matched filter on luminance gradients (line-art pixels skipped), accepted
  when gain k ∈ [0.65, 2.5] and every arm ≥ 0.25 (real marks k 1.0–1.2, clean images ≤ 0.25) → otherwise a no-op; the
  result carries `watermarkRemoved`. `cleanEdgeBand` then removes the compression ring on the outline: band = dilate −
  erode of a > 0.08 (≈ 2 px at source scale); reference = median luma/chroma of nearby non-band pixels; band pixels
  take the reference luma when ≤ 12 off or when a lone 1–2 px speck, reference chroma when ≤ 24 off; inside only lone
  specks; pixels on a line crossing the ring (`crossesBand`: same deviation outside the band on both sides) are kept
  (`edgeCleanup: false` disables). Then bg/anchor are flattened (cover resize, the old 4 % crop is gone); keyed kinds
  keep the 3-corner backdrop sample + `clearCornerIslands` safety net (defaults unchanged for other callers).
  `addWatermark` stamps a synthetic mark (tests).
- Manifest kinds `card` (meta.card = cards.json id), `item` (meta.item), `icon` (meta.tile | meta.job), `treasure`, `house` — icon pipeline
  (`whiteToAlpha, trim, resize:256x256`; the file type is the item's `output`, new ones are WebP). Ids = data id with `_` → `-`:
  `card-<…>`, `item-<…>`, `icon-job-<…>`. Scenes = `bg-<scene>` items; `tones.json.sceneFallbacks` leads from every scene to one that has a
  picture (a test enforces that). jobs.json scenes: stage (idol actor comedian esports trot_star national_mc),
  stadium (baseball soccer), gym (fighter), kitchen (chef), police, lab (researcher), space (astronaut); tagScenes
  military/military_end → army, graduation → campus (educationChanged scene campus).
- Data: `cards.json` `{handLimit (5 → 6, see "Blue / red cards — server"), eraScale, cards[{id, name, icon, color, kind instant|passive|sabotage
  (+ held|merit|status), desc, price, weight, jobOnly?, hold?, effect}]}` (31 ids), `items.json` `{items[{id, name, icon, desc, price, resale, stats?, effect}]}` (6),
  `holidays.json` (eras, kinds seol/chuseok, names/icons, sebae ranges per era, nagging, stakes × stakeScale, hwatu 1..10),
  `balance.json` `lotto {pool 20, pick 3, prizes {3:1000, 2:100, 1:10}, keepDraws}`, `shop {cards 1, items 2}`, `trades
  {ttlMs 60000, maxMoney}`; `gameData().cards/items/holidays` (`getCards/getItems/getHolidays`); `/api/meta` adds `cards`,
  `items`, `holidays`, `balance.lotto|shop|trades`. Card tiles are in most pools, `shop` tiles in the young / middle_age main
  pools; the 찬스 광장 「구입」 option opens the same `shop` prompt with its own `offers`.
- Modules: `server/game/cards.js` (hands, passive helpers, spin mods, `useCard`, card tile, `shop` prompt, trades, gifts),
  `server/game/holidays.js` (era openings, lotto, `holiday` prompt). `assertOwner` moved to effects.js.
- Character (public): `cards [{uid, id}]` (uid `k<seq>` from `room.nextCardSeq`; hand limit → a card is discarded (blue / red discard order) with
  a log, `cardGained.discarded`), `items [itemId]` (one each), `spinMods [{kind: plus|minus|max2|min2, value?, by?, card}]`
  (applied + cleared at the next spin), `lastTargetedBy {attackerId: round}`. Room: `nextCardSeq`, `nextTradeSeq`,
  `trades [{id 't<seq>', fromId, toId, give, want, createdAt, expiresAt}]` (sides `{money}` | `{cardUid, cardId}`),
  `holidayCount`, `holidays {eraId: seol|chuseok}`, `lotto {draws [{eraId, numbers, entries, at}]}`, `erasOpened [eraId]`,
  `eraQueue`; config `holidays` (bool, default true, validated "명절 대잔치 값은 true/false여야 합니다."). `turn.cardUsed`.
  `viewFor` adds `trades`, `holidays`, `lotto` (hands/items/trades are open information; nothing new is masked).
  `ensureCards` / `ensureRoomCards` migrate older saves (eras already reached count as opened).
- Actions (`POST /api/rooms/:id/actions`, spectators 403, owner via actor): `useCard {characterId, cardUid, targetId?}` —
  current character, awaitSpin without a prompt, 1 per turn, passive / blue / status → 409, `jobOnly` (pledge = politician) → 409, sabotage
  needs another unfinished target (400 missing/self, 409 finished) not sabotaged by you this or last round
  (`lastTargetedBy[you] ≥ round − 1` → 409); target's `lawyer` blocks it (both consumed → `cardBlocked`, no `cardUsed`).
  `offerTrade {characterId, toId, give, want}` (one side = exactly one of money (int > 0) | cardUid; not money↔money; own
  characters / finished refused (CPU targets allowed since Stage 9-C); one open offer per character; give cash / both cards checked), `respondTrade
  {characterId (target), tradeId, accept: bool}` (re-validated → `tradeResolved {status: 'cancelled', reason: 'invalid'}`
  when a side is gone), `cancelTrade {characterId (offerer), tradeId}`, `gift {characterId, toId, money? | cardUid?}`
  (immediate, own characters allowed → `gift.family`), `expireTrades` (system/admin; runner). Offers expire before every
  action at `now ≥ expiresAt` (60 s), when the offerer's turn starts and when either side finishes (`tradeResolved expired`);
  game end clears them. Trades/gifts never change phase/pending. `GameRunner.deadlineOf` returns `{kind: 'trades'}` when
  the earliest `expiresAt` comes before the prompt/spin deadline → dispatches `expireTrades`. `choose` refuses an option
  with `disabled: true` (409 "지금은 고를 수 없는 선택지예요.").
- Card effects: study int+1, insider charm+1, energy `plus 2`, taxi `max2` (second roll, keep the higher), pledge = every
  other unfinished character pays `donation × eraScale[era]` (≤ their cash); passive (auto, `cardUsed {auto: true}`):
  bonus (next salary ×2 in `paySalary`), insurance (`applyLoss`: 운없음 money, bad events, tax, fines → halved once),
  amulet (`tryAmulet`: cancels an injury roll or a bad event tile, `cancelled: 'injury'|'badEvent'`), lotto (ticket),
  coupon (next shop purchase 50 %), lawyer (blocks one sabotage); sabotage: cut_line `minus 3` (move ≥ 1), noise `min2`,
  tax_audit 10 % of cash ≤ 300 (via applyLoss), complaint (job → exp −2, else fine 30 × eraScale), gossip charm −1.
  Spin: `applySpinMods` → `spun {value (roulette result, bets resolve on it), steps? (move when ≠ value), rolls? [a, b],
  mods? [...], car?, halved? (military only)}`; 경차 turns a move of 1 into 2.
- Tiles: `card` → one weighted card (`drawableCards`: job-only cards only for that job) → `cardGained {source: 'tile'}`;
  `shop` → prompt `shop` (single): options `buy:0..2` (1 card + 2 unowned items; `{price, basePrice, cardId|itemId,
  disabled?}`, desc names the coupon / shortage) + `leave` (default); item → `itemBought {charId, itemId, price}` (anchor,
  stats via addStats reason 'item'), card → `cardGained {source: 'shop'}` + `promptResolved {result: 'card', cardId}`,
  leave → `promptResolved {result: 'left'|'noMoney'}` (resultCutin 'auto'). Items: car (move 1 → 2), laptop (int +1,
  +10 % salary for webtoonist/youtuber/esports via `itemSalaryMult`), gym_pass str +1, designer_bag charm +1 (resale 0.9),
  lucky_cat luck +1, massage_chair (`guardStats`: no str loss from senior events). Every item also has a use in 노년 ("Senior race"). `computeRanking(room, {data})` rows add
  `items` (Σ floor(price × resale)) and `total = money − debt + items`.
- Era openings: every `eraTransition` (loop maps; was: the first entrant of an era) queues it (`queueEraOpening`, after
  news/pension); `continueTurn` runs `runEraOpenings` whenever no prompt is open, before the current character's
  `lifeStep`: ① lotto draw (holders of a `lotto` card use one each; 3 seeded numbers of 1..20 each, 3 drawn → `lottoDraw
  {eraId, numbers, entries [{charId, numbers, matches, prize}]}` + moneyChanged `lotto`; skipped without tickets; exact EV
  `lottoExpectedValue` 8.93 < price 20) ② holiday (holidays.json `eras`: middle / middle_age since the post-simulation fixes, config on, once per era,
  seol/chuseok alternate by `holidayCount`) → `holidayStarted {eraId, kind, name}` + ONE simultaneous prompt `holiday`
  (all unfinished characters, 40 s, options `pass` (default) | `small` | `big` with `stake` = stakes × stakeScale[era]).
  Resolution → `holidayResult {eraId, kind, name, results [{charId, sebae, nagging {stat, delta, line}, stake, card, won,
  line, lineTag}], pot, winners}` then moneyChanged (`sebae`, `gostop`) / statChanged (`nagging`): ① 세뱃돈 roulette
  (kids eras +, adult eras − never into debt) ② 잔소리 (random stat ±1) ③ 고스톱: stakers (stake ≤ cash, ≥ 2 of them) draw
  1..10; each loser pays min(own stake, top winner stake), tied winners split (floor, remainder to the first) → Σ won = 0.
- Events (all in `EVENT_TYPES`): `cardGained {charId, cardId, uid, source: tile|shop|event|trade|gift (+ club|graduation|job|status|start), color, discarded?, from?}`,
  `cardUsed {charId, cardId, uid, cardKind, targetId?, auto?, cancelled?}` (+ `targetLine` from pool `sabotaged` on
  sabotage), `cardBlocked {charId (attacker), targetId, cardId, uid, lawyerUid}`, `itemBought`, `tradeOffered {tradeId,
  fromId, toId, give, want, expiresAt}`, `tradeResolved {tradeId, fromId, toId, status: accepted|rejected|expired|
  cancelled, reason?, give?, want?}`, `gift {fromId, toId, charId (= fromId), money? | cardId + uid, family}`,
  `holidayStarted`, `holidayResult`, `lottoDraw`. Cut-in anchors: `cardBlocked itemBought holidayStarted holidayResult
  lottoDraw` + `cardUsed` only for sabotage / pledge (`isCutinCardUse`; also a follow-up boundary via `isBoundary`);
  cardGained / passive cardUsed are chips, gift / trade* banners. Line tags: card, card_use, sabotage, sabotaged, blocked,
  shop, shop_buy, holiday, holiday_sebae, holiday_nagging, gostop_win, gostop_lose, lotto_win, lotto_lose, gift,
  gift_send, trade (placeholders + `{target} {card} {item} {holiday}`). Scenes: shop/itemBought/lotto → shop, holiday* →
  holiday. MC situations (mc.json + lines.json pools): sabotage, blocked, shopping (minor), holiday (big, studio on
  holidayStarted), lotto (big, studio on lottoDraw), gift (minor); passive triggers stay quiet.
- Simulation (`scripts/simulate.js`, exports `playableCards`, `randomCardAction`; `simulateBias({cards = true})`): random
  card play 50 %, random enabled options, rare gifts / trade offers; prints the Stage 7 block (cards per character by
  source, hand vs auto, sabotage count / target net-worth rank / blocks, shop purchase rate, items, holiday pot + Σ won,
  sebae flow, lotto payout vs EV vs price, gifts, trade outcomes).
- Tests: `test/stage7-import.test.js` (importer, watermark keying, synthetic sparkle removal + no-op, edge-ring cleanup keeps lines), `test/stage7-cards.test.js` (data, useCard rules, every
  card effect, spin mods, passive cards, hand limit, shop, items, ranking), `test/stage7-social.test.js` (trades incl.
  expiry / runner deadline / re-validation, gifts, holidays incl. pot conservation / ties / config, lotto EV + draws,
  presentation + MC, a random lifetime game, restore + migration, HTTP). `test/helpers.js` `makeRoom` sets
  `holidays: false` so pre-Stage-7 rule tests keep their flow; Stage 7 tests turn it on.

## Stage 7 — client (cards, items, interaction)
- Pure `public/js/shared/cards.js` (no imports; `test/client-cards.test.js`): `cardDefs/cardInfo/itemInfo` (`/api/meta.cards|items`,
  contract fallback names `DEFAULT_CARDS/DEFAULT_ITEMS`), `CARD_KINDS` (colours: see "Blue / red cards — client"), `handOf`,
  `itemsOf`, `cardPlayability(room, char, card, {meta, spectator})` → `{playable, reason, needsTarget}` (mine, its turn,
  awaitSpin without prompt, `!turn.cardUsed`, not passive, `jobOnly` = current job, a sabotage needs a valid target),
  `sabotageTargets` (other unfinished characters; invalid when `target.lastTargetedBy[attacker] >= round − 1`),
  `validateTrade` / `validateGift` (mirror the server: no trades between own characters, both sides exactly one of money /
  card, not money↔money, cash checked on both sides, cards still in hand, one open offer per character; gifts to own
  characters OK) → `{ok, error, body}` (= the action), `openTrades/tradeLists/openTradeOf` (expiry by server clock),
  `tradeSideText`, `TRADE_STATUS`, `spinModBadges` (⚡+2 / ✂️−3 / 🚕×2 / 📢×2↓), `spinNote(spun)` (what cards / 경차 did
  to a roulette: "🚕 3·8 → 8칸" — spin hint, 2D float, 3D pop; military halving keeps its 🪖 note), `handLayout`, `handFull`, `holidayRows`
  (세뱃돈 / 잔소리 stat + line / 고스톱 stake·card·net, `event.winners`), `lottoRows`, `holidayTitle`.
- `public/js/ui/cardArt.js` (string builders, node-tested): `cardHtml` (SVG frame per kind + art `findAsset({kind:'card', card})`
  or emoji + name, 「자동」 tag for passive), `itemIconHtml` (`{kind:'item', item}` or emoji), `hwatuSvg(n)` / `hwatuFlipHtml`
  (화투 1..10 + red back, CSS 3D flip), `lottoBallHtml`, `shopOptionsHtml(p, who, {meta, artFor, btnClass})` (product cards:
  art, kind tag, def desc, price, `basePrice` strike + 🎟️ 쿠폰 할인, disabled → 「돈이 부족해요」; `data-choose` like every option).
- game2d: **hand** `data-el="hand"` (「🃏 카드」 command / key C; a fan of my current character's cards, else my chosen / first one, tabs when I
  own several; playable cards glow, others are dimmed with the reason; re-rendered only when its markup changes). Tap → **card
  sheet** `data-el="cardsheet"` (desc, kind, jobOnly, sabotage target picker with portraits / reasons, 「사용」 →
  `useCard {characterId, cardUid, targetId?}`). Side rows: spinMods badges, 🃏 hand count, item icons; status sheet: hand
  (public), items, next-roulette mods, 「🤝 거래 제안」 (others' characters) / 「🎁 선물」 (any other character when I own one
  that can send) → **trade dialog** `data-el="tradedlg"` (sender select, 💰 money input / 🃏 card chips per side, live
  validation, full-hand note; re-rendered when a card of either hand moves). **Inbox** `data-el="inbox"` (fixed, z 24 = over cut-ins): incoming offers
  for my characters with 수락/거절 + ⏳ countdown (`expiresAt`, server clock), my open offers with 취소; the compact
  banner moves below it (`body.has-inbox`, `--inbox-h`). `tradeOffered` → toast for the receiver (not a board event).
  Spectators: no hand / inbox / trade buttons. 409s go through `run()` (silent resync).
- Cut-ins (`cutinMap` / `cutinPolicy` / `cutin2d`): anchors `STAGE7_ANCHORS` (cardBlocked itemBought holidayStarted
  holidayResult lottoDraw) + `cardUsed` when `isCardAnchor` (sabotage / `targetId` / 공약, never `auto`); `cardGained`, plain
  `cardUsed`, `gift` are follow-up chips (`g.cards`, `g.gifts`); lone cardGained / gift / tradeResolved / plain cardUsed →
  own groups → banners (`BANNER_TYPES`, `isBannerGroup`). `g.targetId` (sabotage target / gift & trade receiver) → cast
  (attacker cheer + target shock 💢 + the target's `targetLine` in the text; block: defender cheer 🛡️, attacker sweat), `isOwnGroup` counts a target of mine →
  sabotage on me is full in compact. Big: holidayStarted/Result, lottoDraw; minor tiles + card, shop. `classifyGroup` →
  `'defer'` for lottoDraw / holidayResult while my prompt is open (game2d `ui.deferred`, flushed on render). Tags 💢 뒤통수
  카드 / 🗳️ 공약 카드 / 🛡️ 방어 성공 / 🛍️ 쇼핑 / 🧧 설날·🌕 추석 대잔치·정산 / 🎱 전국 로또 / 🃏 카드 획득 / 🎁 선물 / 🤝 거래.
  cutin2d `stage7Look` (tone/scene/pose defaults), card / item badges (art image when accepted; card badges bottom-centre),
  holidayResult = 화투 flip row in the window + result table in `.ci-extra` (세뱃돈, 잔소리 chip + quote, 판돈 / net, winner
  outlined; generic money / stat chips suppressed), lottoDraw = `lottoSpec` (studio with the MCs when the group has
  `studio`/`mc` lines, else kind `lotto`): balls drop one by one, entries with hit balls + prize chips; holiday prompt =
  3 face-down 화투 + stake icons (🙅/🪙/💰 fallback); shop prompt = product cards (also in the decision sheet). Prompts of kind
  shop / holiday default to scene shop / holiday. Job badges use `findAsset({kind:'icon', job})` when accepted (cut-in
  badge, side rows, result).
- Scene pictures: `cutinMap.resolveSceneBg(scene, {presentation, assetUrl, findBg})` → own bg > `SCENE_STAND_INS` > `sceneFallbacks` chain >
  `url: null` = the tone pattern (scenes are never drawn in code).
- 3D: animator `ANIMATED_EVENTS` + the Stage 7 types; board3d pops 🃏 (cardGained) 🛍️ (itemBought) 🎁 (gift, over the
  receiver) 💢 (sabotage target) 🛡️ (block) 🤝 (trade) 🎱 (lotto winners) 🎴 (gostop winners), 설날/추석 banner.
- Result rows: item icons (+ names ≥ 431 px) and 「아이템 N만원」 (ranking `items`). Admin: 「명절 대잔치」 checkbox
  (`holidays`, sent only when off) + room detail. CSS in `public/css/cards.css`.

## Stage 8 — romance, family, real estate (server)
- Data (`loadData` / `gameData().partners|houses|avatars`, `/api/meta.partners|houses`): `server/data/partners.json` — `traits`
  (int 지력형 / str 체력형 / charm 매력형 / luck 운형 `{name, icon, desc, weight}`), `stars` 1..4 `{salary, allowanceMult, weight}`
  (30/45/65/85 만원 per payday; 고교 첫 만남 is always ★1), `heartKing` (왕하트), `meetEras`, `affection {meet 30,
  dateGain, matchBonus 8, proposeAt 60, max 100, failDrop 15, steadyGain 10, familyGain 10, eraGain 5, loveRoute 30}`, `propose {base 0.45, perAffection, charm,
  luck, match, min, max, eras}`, `dates[]` (walk 5 / library int 12 / hiking str 12 / concert charm 16 / amusement luck 16: `{cost, gain}`), `costs
  {scale per era, wedding, weddingGift, birth}`, `birth {eras young/middle_age, base 0.6, perAffection, perChild, max, perSpin 0.03}`, `children {max 4,
  genius {base, match, luck}, growTurns 6, dolGift, schoolCost, examGift (genius 60 / college 20), allowance 15, talentMult, allowanceOnEra?}`, `outings[]`.
  `server/data/houses.json` — 6 fixed ids `oneroom villa apartment
  hanok penthouse jeju_villa` `{name, icon, price, value (= price × 1.05; jeju 1500 → 2000), capacity 1 | null (apartment), eras, lucky? (jeju), desc}`, `listings` 3,
  `tradeIn` 0.7, `subscription {houseId apartment, chance, discount}`, `luckyChance {money, other, perLuck}`, `market {era senior,
  min 0.8, max 1.3}`. news.json: `housing_boom` (young/middle_age ×1.3), `housing_slump` (middle_age/senior ×0.8) and
  `redevelopment` (senior ×1.2) = `housePriceMult`; `birth_bonus.birthBonus` 300 = 출산장려금. Heart grades, pet places (`petSlots`), twins, moving
  voucher, remodelling, 집 사건 and the 중년 집값 발표: `docs/CONTENT.md` §2 and §7.
- Modules: `server/game/family.js` (init / `ensureFamily` / `ensureRoomFamily`, `topStats` / `traitMatch` (찰떡궁합 = partner trait
  is one of my best stats), `makePartner` (CH-1: an NPC friend, `npcLook`), `schoolMeet`, `resolveHeartTile`, `blindDate`, `loveRouteChosen`, `proposeStep`, `proposeChance`, `birthChance`, `bearChild`, `growChildrenOnEra|OnSpin`,
  `allowanceAmount` / `payAllowances`, `spouseSalary`; prompts meet / date / propose) and `server/game/houses.js` (`houseOwners` /
  `syncHouseOwners`, `houseAvailable`, `priceMult`, `tradeInValue`, `houseListings`, `resolveHouseTile`, `buyHouse`,
  `drawHousingMarket`; prompt house). spaces.js: `heart` / `house` tile cases; routeChoice `love` → `loveRouteChosen`; growth.js `lifeStep` ends with
  `proposeStep`.
- Character (public): `love {candidates [partnerSpec] (the open 만남 prompt's people, else []), partner, affection, dates}`,
  partnerSpec = `{id 'pt<n>', name, trait, stars, species, avatar {npc, props}}` (CH-1: an NPC friend, no body); `spouse` =
  partnerSpec + `{salary, marriedTurn}` | null; `children` (CH-1: pets) `[{id 'ch<n>', name, species, trait, talent genius|normal,
  stage baby|kid|teen|adult, bornTurn, avatar {pet}, growth 0..4, turns}]` (max 4); `house {id, price, value, boughtTurn}` | null; `houseSwaps`. Room: `nextPartnerSeq`,
  `nextChildSeq`, `schoolMeetDone`, `houseOwners {houseId: [charId]}` (kept in sync), `housingMarket {eraId, mult}` | null — the last
  two in `viewFor`. Older saves migrate in `applyAction` (a save already past 고등학생 never gets a late 전원 만남).
- Rules: 고교 첫 만남 (loop maps, ADDENDUM A3): at each character's FIRST high-school turn (`preSpinStep`) a single character gets a
  `meet` prompt with ★1 school candidates (`context.school`, `met {school: true}`, `c.schoolMet`); once everyone had theirs (or on
  leaving `high`) ONE recap `schoolMeet {eraId: 'high', pairs [{charId, partner}], summary: true}` (`room.schoolMeetPairs`). Heart tile: single →
  `meet` prompt (meetEras: high+, earlier eras only a log; 왕하트 `king`: a gift); partner → `date` prompt, or `propose` when affection ≥ proposeAt in a
  propose era (young+; a date that reaches it opens the propose prompt at once); married → birth roll (`birthChance`, birth eras,
  fewer pets than places, else the 이사 지원권) or a family outing (outings money × scale, stats, affection + familyGain). Love route (`loveRouteChosen`): single →
  소개팅 = a partner at once (`met {blindDate: true}`, no prompt); dating → affection + `loveRoute`. Era entries (every `eraTransition`) add `eraGain` to a
  dating couple. Epilogue proposal (`proposeStep`, end of `lifeStep`): a dating couple at ≥ proposeAt in a propose era gets ONE
  `propose` prompt per era (`love.askedEra`, set by every propose prompt; heart tiles may still ask again). Proposal: `proposeChance` = base + (affection − proposeAt) ×
  perAffection + charm × 매력 + luck × 운 (+ match), clamped → success = wedding, fail = affection − failDrop. Wedding: spouse (salary = ★
  salary), 축의금 `weddingGift × scale` from EVERY other character capped at their cash (moneyChanged `weddingGift` pairs → Σ
  conserved) − wedding cost (capped at cash). Salary tiles: `salary.spouseAmount` = ★ salary × salaryEraMult × news salaryMult →
  moneyChanged `spouseSalary`; employed children send 용돈 (`allowance` + moneyChanged `allowance`) = allowance × talentMult ×
  spouse ★ allowanceMult × salaryEraMult — also paid at every era entry of the parent (before the children's growth step). Birth (`bearChild`): genius = base + match (spouse trait is my best stat) + luck ×
  genius.luck; trait = spouse's (50 %) or my best stat; moneyChanged `birth` (cost) + `birthBonus` (news). A married parent also
  rolls a birth at every era entry and `birthChance × birth.perSpin` on every spin. Growth steps (`GROWTH_STEPS`): each era entry of the parent + every `growTurns` parent spins
  (no double step on an era-entry spin) → dol (stage kid; 돌잔치 gifts `dolGift × scale` from every other character, capped) →
  school (teen; cost `school`) → exam (teen; genius → elite 축하금, normal → college (chance) small 축하금 / fail) → job (adult;
  용돈 from then on). House tile (job eras): `houseListings` = `listings` distinct available houses of the era (capacity: holders
  other than me; my own house never), seeded; lucky roll (money route `luckyChance.money`, else `.other`, + luck × perLuck) swaps the
  last pick for 제주 별장; 청약 roll discounts the apartment's price (value unchanged); prices / values × `priceMult` (the drawn market
  in its era, else news housePriceMult). Buy = cash only (price − trade-in ≤ cash, else `disabled`), trade-in = value × 0.7 →
  `houseSwaps` +1, one net moneyChanged `house`. Resolve re-checks capacity / cash (→ promptResolved `noMoney`). 노년 시세: the
  transition into senior draws `market.min … max × senior news housePriceMult`, clamped → every house value × mult →
  `houseValueChanged {eraId, mult, changes [{charId, houseId, before, after}], reason: 'market'}`. Ranking: `house` = value, total =
  money − debt + items + house. 건물주 unlock (jobs.json `unlock.anyOf`): `houseSwaps ≥ 3` or owning penthouse / jeju_villa
  (`unlockMet` also knows `houseSwaps`, `house`, `anyOf`).
- Prompts (CPU-readable fields; defaults): `meet` options `meet:<partnerId>` ×2 `{partnerId, partner (full spec), trait, stars,
  salary, match}` + `pass` (default = 찰떡궁합 / higher ★ candidate; context.candidates), resultCutin 'auto' (`met` anchors, pass →
  promptResolved `{result: 'pass'}`); `date` options `date:<walk|library|hiking|concert|amusement>` `{dateId, trait, cost, price,
  gain, match, disabled?}` (default = matched affordable date, else cheapest), resultCutin true → `promptResolved {result: 'dated',
  dateId, gain, affection, propose}`; `propose` options `propose {chance, partnerId}` (default) / `steady {chance: 0}`; `house`
  options `buy:<houseId> {houseId, price, basePrice, value, tradeIn, cost (net cash), subscription, lucky, capacity, disabled?}` +
  `pass` (default), resultCutin 'auto' (`houseBought` anchors; pass / noMoney → promptResolved).
- Events (all in `EVENT_TYPES`): `met {charId, partner, affection, match, blindDate?}`, `dated {charId, partnerId, partner, dateId,
  trait, cost, gain, affection, match}` (chip; `steady` = 조금 더 사귀기), `proposed {charId, partnerId, partner, success, chance}`,
  `married {charId, spouse, gifts [{fromId, amount}], total, cost}`, `schoolMeet {eraId, pairs [{charId, partner, line, lineTag}]}`,
  `childBorn {charId, child, spouse}`, `childGrew {charId, childId, stage, kind dol|school|exam|job, amount, child, gifts? (dol),
  result? (exam elite|college|fail)}`, `allowance {charId, childId, amount}` (chip), `houseBought {charId, houseId, price, basePrice,
  value, tradeIn, subscription, lucky, swap, fromHouseId}`, `houseSold {charId, houseId, value, amount}` (chip, right after
  houseBought), `houseValueChanged` (rows carry `line` / `lineTag`). `salary.spouseAmount`. moneyChanged reasons: date, wedding,
  weddingGift, birth, birthBonus, family, dolGift, school, childExam, spouseSalary, allowance, house. Anchors (`CUTIN_TYPES` +
  prompts.js `ANCHOR_TYPES`): met proposed married schoolMeet childBorn houseBought houseValueChanged + childGrew dol/exam/job
  (`isCutinChildGrew`, also a boundary via `isBoundary`); a heart / house landing followed by met / proposed / married / childBorn
  / houseBought of the same character has `cutin: false` (the outcome takes the stage). Avatars ride on met.partner /
  dated.partner / proposed.partner / married.spouse / childBorn.child + spouse / childGrew.child / schoolMeet.pairs[].partner.
  Presentation: tags meet, school_meet, date, propose, propose_ok, propose_fail, wedding, birth, dol, child_school, child_exam,
  child_exam_fail, child_job, allowance, house_buy, house_sell, market_up, market_down (+ `heart` / `house` for prompts); new
  placeholders `{partner} {child} {house}`; scenes park (meet / date / propose),
  school (schoolMeet) — current scenes per tag: tones.json `tagScenes` (CH-1: married / childBorn → house, dol → park). MC situations: marriage (married, big),
  proposeFail (medium), birth (childBorn, big), house (houseBought, medium), market (houseValueChanged, big, studio), schoolMeet
  (medium); `tileSituations` stays `{}` (never on a heart / house TILE landing).
- `scripts/simulate.js` prints the Stage 8 block (`--family default` answers 만남 / 같이 놀기 / 「같이 살자!」 with the prompt default).
- Tests: `test/stage8-family.test.js` (data, init / view, schoolMeet once, meet / date / propose seeded success & fail, 축의금
  conservation, spouse salary, birth + max 4 + 출산장려금, child steps + allowance, engine era-entry growth + birth, presentation /
  MC, random lifetime games, restore mid-proposal + pre-Stage-8 migration), `test/stage8-houses.test.js` (houses.json, listings
  capacity / own house / 청약 / lucky jeju / news prices, buy / swap / trade-in / cash / race, market once + news + clamp + engine,
  ranking, 건물주 via swaps / penthouse, HTTP meta + choose).

## Stage 8 — client (romance, family, real estate)
- Pure `public/js/shared/family.js` (imports only `growth.js`; `test/client-family.test.js`): `DEFAULT_TRAITS` / `DEFAULT_HOUSES`
  (contract fallbacks; `/api/meta.partners.traits` / `.houses.houses` win), `HOUSE_IDS` (oneroom villa apartment hanok penthouse
  jeju_villa), `CHILD_STAGES` (baby 0.5 / kid 0.64 / teen 0.78 / adult 0.9 cut-in scale + label + icon), `traitInfo`, `starsText`
  (★★☆☆), `partnerInfo`, `npcCharacter(spec, {prefix, avatar})` (partner / pet as a portrait / cut-in "character"), `affectionInfo(love, meta)` (❤️ bar to `affection.proposeAt`), `childInfo`,
  `houseInfo` (capacity null → 0 = many owners), `houseOf`, `houseOwners` (`room.houseOwners` else derived),
  `marketInfo(room.housingMarket | event)`, `familyOf`, `familyIcons`, `familySummary`, `familyCast(group,
  characters, {avatars})` (met/dated/proposed → partner, married → spouse, childBorn → spouse + pets, childGrew → the
  event's pet copy at its stage; entries `{char, role, scale, stage?, pose, emotion, glyph, genius?}`), `schoolMeetPairs`,
  `weddingGifts` (축의금 / 돌잔치 gifts), `CHILD_GROW` (dol/school/exam/job label · icon · scene), `meetOptions` (spec from the option
  `partner`, else `love.candidates` / `context.candidates` by `partnerId`), `dateOptions` (cost, gain, match), `proposeOptions`
  (chance % only on the propose option; `steady` is a pass), `houseOptions` (price, `basePrice` → 청약 discount, trade-in, net =
  `cost`, owners, sold out by capacity, lucky, reason). User-visible wording: "Chiikawa conversion (CH-1) — client (2D)" (단짝 / 반려동물, never
  결혼 / 자녀).
- `public/js/ui/houseArt.js` (string builders): `houseArtHtml(id, {art})` (the delivered picture `findAsset({kind:'house', house: id})`; `houseSvg`
  only if it is missing), `houseOptionsHtml` (매물 listing
  cards: art, name, price (basePrice struck on 청약), 🔁 보상판매 → 실제, 💎 자산가치 when ≠ price, 👥 capacity + 🏠 owners, 🎫 청약 /
  ✨ 골드 매물 ribbon, sold-out / no-cash reason; pass button), `marketChartSvg(mult)` (red ▲ / blue ▼ line).
  `public/js/ui/familyArt.js`: `meetOptionsHtml` (candidate cards: portrait slot, trait, ★, 💞 찰떡궁합, 💼 맞벌이, 「💘 만나기」 +
  pass), `dateOptionsHtml` (💸 cost / ❤️ gain / 🎯 취향 저격 badges; server desc only for the disabled reason), `proposeOptionsHtml`
  (`.chance-meter` role=meter), `familyOptionsHtml(p)` (by kind, null otherwise), `partnerCardHtml`, `familyDetailHtml(c, {meta,
  room, artFor})` (친밀도 bar · 단짝 · 반려동물 · 집 art/value/gain/swaps + market). Portraits are `portraitHtml` slots → `hydratePortraits` after insertion.
- Cut-ins: `cutinMap.STAGE8_ANCHORS` (met dated proposed married schoolMeet childBorn houseBought houseValueChanged) +
  `childGrew` of `CHILD_GROW_ANCHORS` (dol exam job; `isFamilyAnchor`) are anchors and follow-up boundaries; `allowance` /
  `houseSold` / childGrew school follow-ups → `g.family[]` chips; schoolMeet involves every pair's character. Policy: married / childBorn / schoolMeet /
  houseValueChanged are big (full in 「간단히」), `MINOR_TYPES` dated (banner for others), a schoolMeet with my character counts as
  mine; merge ranks married 9, childBorn 8, proposed/schoolMeet 7. Looks, chips and badges:
  `cutinSpecs.js`; panels `.ci-house` / `.ci-dol` / `.ci-pairs` / `.ci-market`: `cutinPanels.js`; the market cut-in = studio with the MCs when the
  group has lines, chips `before → after` per owner from `changes`. Cast: family entries join the character (up to `MAX_CAST` 5).
- game2d: side rows `gc-tag fam` and `gc-tag house` (icon + value); status sheet = `familyDetailHtml`; result rows
  `familyLine` (house art + name + value, family icons + summary) and 「집 N만원」 (ranking `house`); floats / toasts (cut-ins off)
  for every Stage 8 event (`stage8Float` / `stage8Toast`); `houseValueChanged` goes through the lotto path of `showGroup` (one
  studio cut-in). 3D: animator `ANIMATED_EVENTS` + met dated proposed married schoolMeet childBorn childGrew allowance houseBought
  houseSold houseValueChanged.
- CPU players (9-C): `format.isCpu(c)` (`c.cpu` or ownerId 'cpu'), `cpuBadgeHtml(c)`, `ownerHtml(c)` = the escaped owner name, or
  only the 「🤖 CPU」 badge for CPU characters (their ownerName is 'CPU' → never "CPU 🤖 CPU") — side list, now-playing line, result
  rows, lobby cards, admin room detail.
- CSS `public/css/family.css`.

## Stage 9 — CPU players (9-C)
- Owner id `'cpu'` (`lobby.CPU_OWNER`, `cpu.CPU_OWNER`): `viewFor` shows `ownerId 'cpu'`, `ownerName 'CPU'`; order.js puts
  CPUs after the players' characters (family order). CPU characters carry `cpuPersonality` cautious|normal|bold (public).
- **CPU 난이도 (room setting `config.cpuLevel`, user decision)**: `config.js` `CPU_LEVELS` easy | normal | hard, `DEFAULT_CPU_LEVEL`
  easy (new rooms; a room without one — old saves — is easy too: `cpuLevelOf(room)`), 400 「CPU 난이도는 쉬움(easy)·보통(normal)·
  어려움(hard) 중 하나여야 해요.」, `CPU_LEVEL_INFO` 😊 쉬움 「사람이 거의 이겨요」 / 🙂 보통 「비슷한 실력」 / 😈 어려움 「예전의 강한 CPU」
  (`/api/meta.cpu.levels` + `defaultLevel`). easy = the weak personality tables + the money handicap (below; `handicapActive` needs
  level easy); normal = no handicap, `balance.cpu.levels.normal` `{hardShare 0.05, cardHardShare 0.05, aimRandom 1}`: each prompt
  answer is the strong heuristic with chance `hardShare` (hashed sub-RNG `normal:answer:<kind>`), else the personality table; the card
  before the spin likewise (`cardHardShare`); skill rooms aim at a liked (uniform) number with chance `aimRandom` 1, else the best ± noise;
  trades use the strong margin; hard = the strong heuristic alone (`level: 'hard'`), no handicap. `cpu.js` `cpuLevelFor(room, opts)` =
  a valid `opts.level` (scripts / tests / the expert proxy) else the room's — the runner calls `cpuDecide(live, id)` without opts.
  Lobby `setCpuLevel(room, level, now, {by})` (lobby only 409 「로비에서만 CPU 난이도를 바꿀 수 있어요.」, invalid 400, the same effective
  level → `{changed: false}`, log 「🤖 ○○ 님이 CPU 난이도를 😈 어려움으로 바꿨습니다.」); routes `PATCH /api/rooms/:id/cpu-level {level}`
  (host, `canManageCpu`: 「CPU 허용」 rooms only) and `PATCH /admin/api/rooms/:id/cpu-level {level}`. UI: admin create form 「CPU 난이도」
  (always sent); admin room detail row 「CPU 난이도」 = `select.cpu-level-sel[data-cpu-level]` in the lobby (PATCH at once)
  else text; lobby host CPU tools: first row `label.cpu-level` + `select[data-cpu-level]` (wraps under the label on narrow screens, ≤ 20em),
  the handicap line only at easy; lobby mode line 「🤖 CPU 😊 쉬움」 when 「CPU 허용」 is on or CPUs joined (`lobbyText.modeSummary`);
  `format.js` `CPU_LEVEL_IDS / CPU_LEVEL_INFO / cpuLevelOf / cpuLevelInfo(id, meta) / cpuLevelOptions / cpuLevelText(room, meta,
  {short})`. Tests `test/cpu-level.test.js`. Measured: see "Measured (CPU 난이도)" below.
- Lobby (pure, `server/game/lobby.js`): `addCpuCharacter(room, {name?, avatar?, personality?}, now, {by})` (lobby only, max
  characters, name = first unused `CPU_NAMES` entry unless given, look = `randomAvatar(seed)` (CH-1: `avatar.randomLook` = roster
  character + 0–2 props) seeded by room seed + id + seq, personality cautious|normal|bold, absent / '' / 'random' → seeded the
  same way, anything else → 400 「CPU 성향은 신중·보통·대담 중 하나여야 해요.」 (`parseCpuPersonality`)),
  `setCpuPersonality(room, charId, personality, now, {by})` (lobby only 409, CPU only 409, unknown 404, invalid / missing 400;
  'random' = a different seeded one; same value → `{changed: false}`; log 「🤖 ○○ 님이 CPU 「…」의 성향을 🔥 대담으로 바꿨습니다.」,
  `CPU_PERSONALITY_LABELS`), `removeCpuCharacter(room, charId, now, {by})` (CPU only → 409, lobby only),
  `roomHost(room)` (= first joined non-spectator), `canManageCpu(room, sessionId)` (409 without `config.allowCpu`, 403
  for non-hosts / spectators). A CPU-only room starts like any other (≥ 2 characters, no ready check) — admin only.
- Routes: admin `POST /admin/api/rooms/:id/cpu {name?, avatar?, personality?}` → 201 `{characterId, room}` (always allowed in
  a lobby), `PATCH /admin/api/rooms/:id/cpu/:charId {personality}` → `{room}`, `DELETE /admin/api/rooms/:id/cpu/:charId`; host
  player `POST /api/rooms/:id/cpu {personality?}` → 201 / `PATCH /api/rooms/:id/cpu/:charId {personality}` / `DELETE
  /api/rooms/:id/cpu/:charId` (only with 「CPU 허용」, `canManageCpu`). `/api/meta.cpu` and `/admin/api/meta.cpu` =
  `cpuHandicap.cpuMeta` `{personalities, levels, defaultLevel, handicap: {startMoneyMult, incomeMult, treasureMult} | null}`. Client (`format.js`):
  `CPU_PERSONALITY_INFO` 🐢 신중 「돈을 아끼고 모험을 피해요」 / 🙂 보통 / 🔥 대담 「도박·투자를 좋아해요」 + `CPU_RANDOM_INFO` 🎲 무작위,
  `cpuPersonalityHtml(c, {short, desc})` (`.cpu-pers.p-<id>` chip), `cpuPersonalityOptions(value, {random})`,
  `cpuHandicapText(meta)`. Admin page: 「CPU 허용」 create checkbox (sent only when on); room detail: a `.cpu-chip` per CPU
  (🤖 name + personality `<select data-cpu-pers>` → PATCH at once + ✕), a 🎲/🐢/🙂/🔥 `<select data-cpu-new>` (kept across the 3 s
  polling; the detail is not re-rendered while a picker has focus) + 「🤖 CPU 추가」, the style hint and the handicap line; detail
  cards show the chip. Lobby (`app.js` `renderCpuTools`, host only when `allowCpu`, `#cpu-tools`): the same chips / pickers
  (re-rendered only when the markup changes); lobby cards 「🤖 CPU 🐢」 (icon chip, 390 px); in game the side row 「🤖 CPU 🔥」 and
  the detail card row 「CPU 성향 🔥 대담 도박·투자를 좋아해요」.
- `server/game/cpu.js` (pure; never consumes the game RNG — ties use a sub-RNG hashed from seed/rngState/turn/prompt/char):
  every entry point takes `opts = {level, personality}` (last argument; `level` easy | normal | hard, else the room's CPU 난이도):
  `level: 'hard'` = the strong heuristic below (the expert human proxy, the aim / 찬스 광장 duels and `--bias --aim cpu` of simulate.js,
  hard rooms), 'easy' = the weak real CPUs (see "Weak CPUs" below), 'normal' = the mix (CPU 난이도 above); `personality` overrides the
  character's. `cpuDecide(room, charId, data, opts) → action | null` (order: answer a trade
  offer made to it → answer the pending prompt →
  on its awaitSpin turn `cpuCardAction` or `spin`); `cpuDue(room) → {kind: trade|prompt|spin, charId, key}` (what the
  room waits on from a CPU; the key changes per step, e.g. `s:<turnNo>:<cardUsed>`); `cpuNextAction` (both, headless);
  `cpuAnswer`, `CPU_ANSWERS[kind](ctx, c, pending) → optionId | null` (null / unknown kind / disabled → the prompt default,
  else the first enabled option — every answer is an enabled option); `cpuTradeAccept` (value got ≥ value given ×
  `tradeMargin`; money at face value, cards at `cardValue` = price, job-only cards of another job ×0.1, lotto ×0.45, a
  card pushed out of a full hand counts); `jobScore` (rank salary + odds of the next two ranks − injury), `targetJob`,
  `jobDeficit`; `PERSONALITY` knobs (promotion / retake / propose thresholds, cash reserve, shop multiplier, sabotage
  ratio, trade margin, holiday stake style, route bias). CPUs never bet, offer trades or gift.
- Strong heuristics (level hard): route = max of love (charm ×0.4 + family: single 1.5 (+1 charm ≥ 6, 소개팅), dating 1.5 + affection/proposeAt,
  married 1.5 while < max children else 0.5) / career (1.5 + min(3, regular salary/150) + int ×0.2) / money (min(3, 1.5 ×
  cash / the room's average cash) + luck ×0.2 + 1 without a house) + personality bias (post-simulation fixes); habit → the biggest requirement gap
  of `targetJob`, else int before a degree job, else its rank-up stat; exam = higher `college + elite/2` of study/guess;
  career = college when admitted, 재수 when the retake pass chance ≥ threshold, else job; military = now/volunteer for
  str jobs (전역 체력 +2), else later/skip (bold volunteers); jobOffer = max `jobScore`; jobTile = change when the new job
  scores > 1.15 × the current rank, promotion when `rankUpChance(exam)` ≥ threshold (not injured), max-rank bonus when its
  EV ≥ overtime share, else overtime; hiddenJobOffer accept; shop = best positive (worth × shopMult − price) keeping the
  reserve (items: resale + 90 per useful stat, laptop salary bonus; bonus card = next salary; lotto/coupon ≈ worthless);
  holiday stake by cash multiples; groupGift default; Stage 8 kinds read option fields (meet: ★ + 맞벌이 월급 + 찰떡궁합,
  never pass; date: gain − 0.3 × cost within the reserve; propose when `chance` ≥ threshold else the other option;
  house: value − cash cost − current house + 15 % drift until 노년 시세, keeping half the reserve).
  Cards before the spin (one): 공약 with the job; sabotage vs the richest rival (ranking total, no lawyer in hand, not
  targeted by anyone this / last round) when it is ≥ own total × `sabotage` ratio (tax audit ≥ 300 cash > complaint with a
  job > cut_line > noise > gossip for charm jobs); stat cards for a useful stat; taxi / energy within 12 tiles of the goal
  or when the expected landing (tile worth over rolls 1..10, stops halt) gains ≥ 25; a (nearly) full hand plays anyway.
- **Weak CPUs (the real CPUs, default level; user decision 「사람이 웬만하면 9할 이상 이기게」)** — all knobs in
  `balance.json` `cpu` (`_comment` / `_knobs` keys explain them): per prompt kind the personality's preference table
  (`cpu.personalities.<p>.prefs.<kind>`, else `cpu.prefs.<kind>`, else `cpu.prefs['*']` = `{best: 3, '*': 1}`) weights every
  ENABLED option — keys: option id, prefix (`"train:"`, `"buy:"`, `"meet:"`, `"date:"`), `"*"` (any), `"best"` (the strong
  heuristic's pick), `"default"`, `"dream"` (leads to the CPU's dream job) — weights add up, one pick by the hashed sub-RNG
  (`easyAnswer`, `prefWeight` exported). Styles: 🐢 cautious = timid (college 1 : job 3, overtime 3 : promotion 1, never buys a
  house, 「조금 더 친하게」 3 : propose 1, rests at home, temple training, 찬스 광장 「그냥 지나가기」 6, retire early, never
  sabotages, aims at a liked number 100 %); 🔥 bold = reckless (재수, job hopping 3, shopping, house swaps, expensive dates,
  propose at once, 소원 / 모두를 위한 소원 at 찬스 광장, jeju trips, favourite-horse bets + lotto — never 전 재산 올인 / 5배 / 10배:
  a jackpot would hand a weak CPU the game); 🙂 normal = a mixture. Shared: random routes (`best` 1 : any 2), birthday gifts 2 : 1,
  hidden jobs accepted. Dream job (`cpuDreamJob`): seeded per CPU (room seed + id) from `dreamJobs` (🐢 stable jobs, 🙂 all with
  doctor / politician / chef / researcher / teacher doubled, 🔥 flashy jobs + doctor / politician / chef) → habits / clubs train its
  missing stats (and the stat whose graduation card it needs, e.g. luck → 절대미각 for chef), 진로 leans to 대학 for degree jobs,
  job offers / 전직 / 이직 / shop requirement cards that lead there weigh `dream`. Cards (`easyCardAction`): a red card with
  `cardPlay` chance (🐢 0.2 / 🙂 0.35 / 🔥 0.5; always with a full hand), sabotage only with `sabotage` chance (0 / 0.3 / 0.5) at a
  RANDOM eligible rival, 딱 그 칸 a random number. Skill rooms: `aimRandom` 1 (a uniformly random target like an average person).
  Trades: accept when value got ≥ value given × `tradeMargin` (1 / 0.85 / 0.7).
- **CPU handicap against people** (`server/game/cpuHandicap.js`, `balance.cpu.handicap`, only at CPU 난이도 easy and only in rooms with
  at least one non-CPU character — CPU-only demo rooms play as before): `startMoneyMult` 0.2 (engine `startGame` → `startMoneyFor`, rounded to
  10만원), `incomeMult` 0.45 (folded into `news.effectsFor` for CPUs: `salaryMult` (salary, 용돈, 단짝 생활비, 알바) and
  `moneyTileMult` × it, plus `incomeMult` for every other gain from the bank — `flow.bankGain` for new rules — amounts are reduced where they are
  computed, before logging, so every number on screen matches), `treasureMult` 0.3 (`treasures.findTreasure` →
  `treasureValueFor`: a CPU's real treasure is appraised × it after the same RNG draws; fakes stay fakes; values are hidden until
  the result show). Losses, prizes, transfers, houses and awards untouched. Why: totals spread ±700만원 (SD) around ≈ 2,500만원, so
  decision-level weakening alone (even extreme tables) left a casual human at 33–42 % vs 3 CPUs; halving every CPU gain gave 81 %;
  starting money (a large common base) and treasures (what lifted most lucky CPUs over people) are the efficient levers. The lobby /
  admin CPU tools print it (`cpuHandicapText`: 「🤖 CPU 핸디캡(사람이 이기기 쉽게): 시작 자금 20% · 월급·돈 칸 수입 45% · 보물 감정가
  30% — CPU끼리만 하는 방은 그대로」).
- Runner (`GameRunner`): sibling CPU timer per room (`cpuTimers`), armed by `schedule(room, events)` from start / dispatch /
  restore with `cpuDue`; delay `cpuDelayMs` (`CPU_DELAY_MS` spin 700 / prompt 700 / trade 800 / `show` 1 = × the time the screens need
  for the events before it, `pacing.showMs`, ≤ 15 s; a number = a fixed delay without the show time — tests pass 0), fires `runCpu(roomId, key)` →
  `cpuDecide` dispatched with actor `{system: true, cpu: true}` (only for `ownerSessionId === 'cpu'`); a refused action
  falls back to the default option / plain spin / reject, then logs. `end()` / `stop()` clear it. Simultaneous prompts:
  each CPU answers on its own timer. `startServer({cpuDelayMs})` passes it through.
- Engine edits: `prompts.js` `openPrompt` no longer pre-answers CPU characters with the default (the runner answers);
  `cards.js` `offerTrade` accepts CPU targets (the runner answers). A system actor may already act for any character.
- Scripts: `node scripts/cpu-game.js --cpus M --humans N --human-policy casual|random|expert [--mode lifetime|adult|kids]
  [--roulette skill] [--cpu-personality cautious|normal|bold|mix|random] [--cpu-level easy|normal|hard] [--games G --seed S]
  [--workers W] [--verbose]` (`--cpu-level` = the room's CPU 난이도 `config.cpuLevel`: easy with the handicap, normal / hard without) —
  human proxies: `random` = a random enabled option + a playable card half the time (worst case),
  `casual` = the prompt default 70 % / a random enabled option 30 % (a random route at forks), a red card ~30 % of its turns
  (random target / number), skill rooms a uniformly random target; `expert` = the strong heuristic (`level: 'hard'`, normal);
  nobody bets / trades / gifts; seats rotate per game (`seatPlan`, turn order `index`); summary = human 1st-place share, CPU 1st
  by personality + a style line (대학 / 단짝 / 집 shares, 소원 / 도박 / 야근 / 승진 / 뒤통수 / 아이템 per CPU), jobs, routes.
  `--matrix` = `TARGETS` (casual1 ≥ 90 %, random1 ≥ 75 %, casual2 / casual4 ≥ 97 %, expert1 ≥ 95 %) in lifetime + casual1 in
  adult / kids / skill + random1 skill + casual1 vs each personality; per level (`levelTargets(level)`): normal = casual1 25–45 % only,
  hard = no target; `--only casual1,random1,expert1` = just those lifetime rows. `--random R` still works (= R random humans). Exports
  `playCpuGame`, `cpuVsHumans` (async; `workers` threads), `cpuVsRandom` (legacy), `targetMatrix`, `levelTargets`, `humanAction`,
  `seatPlan`, `summarize`, `TARGETS`, `HUMAN_POLICIES`. `scripts/simulate.js --policy random|cpu|mixed [--cpu-level easy|normal|hard]` (its
  characters are not owned by 'cpu' → no handicap; mixed prints the 1st-place share per policy).
- Measured (person's 1st place, 1 person + 3 CPUs, lifetime; the current table is in `docs/CONTENT.md` §15): easy casual 93–98 %, random
  85–93 %, expert 100 %; normal casual 23–33 % (fair 25), random 20–25 %, expert 58–62 %; hard (before the content additions) casual 5–8 %,
  expert ≈ fair. Without the handicap the easy tables alone give a casual person 33–37 %. Kids mode: the start money is most of a total, so
  easy CPUs lose there nearly always.
- Tests: `test/cpu.test.js` (lobby rules incl. personality add / change, every registered prompt kind answered with an
  enabled option the engine accepts for every level (easy / normal / hard) × every personality without touching the game RNG — kinds without a
  fixture get a synthetic prompt, strong heuristics (`level: 'hard'`), Stage 8 option fields, sabotage targeting, card legality
  (hard + the real CPUs' red-card play), `prefWeight`, personality styles, dream jobs, the handicap (start money, effect
  multipliers, a money tile's log = its delta, treasure appraisal, CPU-only rooms untouched, off switch, `cpuMeta`), trade
  answers, CPU-only games in 3 modes with no bets / offers / gifts, the harness: proxies / seats / summaries),
  `test/cpu-server.test.js` (delays, mocked-timer pacing incl. a trade answer, a CPU-only runner game to the
  end, admin / host routes incl. personality POST / PATCH + permissions + /api/meta.cpu + the handicapped start money, admin start
  of a CPU-only room watched by a spectator). Tests that assert the strong heuristic's exact picks pass `{level: 'hard'}`
  (roulette-skill, cards-bluered, stage9-submaps).

## Stage 9 — submaps, treasures, awards, result show (server)
- Data (`gameData().treasures|awards|titles`, `/api/meta.treasures|awards|titles`, `/api/meta.balance.submaps|result`):
  `server/data/treasures.json` (`{id, name, icon, desc, tier, min, max, fakeChance, weight, eras?}` + `fake {min 0, max 5}`; max ≤ 400,
  5–50 … 200–400), `awards.json` (`{id, name, icon, desc, metric, route?, min, bonus, tie: all|split|place|qualify, modes, hint}`; every game draws
  its own set: `docs/CONTENT.md` §9), `titles.json` (`perCharacter` 2, titles `{id, name, icon, desc, priority, when}` + the `fallback` 평범한 인생), `balance.json` `submaps`
  (era `scale`, hometown / temple / jeju / reversal numbers) and `result` (`mvpVoteMs` 180000 (the result show takes ~60–80 s), `mvpSettleMs` 5000, `highlights
  {keep 8, show 5, bigMoney 300}`). jobs.json 산신령 `unlock {wishes: 8}` (`unlockMet` knows `wishes`). board.json: tile types `hometown 🏡 / temple 🛕 / jeju 🌴 / reversal 🎰`.
- Submaps (`server/game/submaps.js`, single-tile detours; `resolveTile` → `resolveSubmapTile`): landing emits `submapEntered
  {charId, submap, tileId}` (a follow-up: the prompt takes the stage, `landed.cutin` false) and opens prompt `<submap>` (single):
  - `hometown` options `rest {money, stats {str:1}, skipTurns 1}` / `visit {money, stats {charm:1}}` (default visit); rest = the next
    turn is skipped (`skipTurns` + `skipReason: 'hometown'`, endTurn logs by reason: retake / hometown / temple).
  - `temple` options `train:<stat> {stat, gain 2, skipTurns 1}` for the weakest and the strongest stat below the cap
    (`trainStats`), `wish {chance, cost = price = offering, money}` (disabled without the 시주), `leave` (default). Wish: offering
    paid, `rng.next() < wishChance` (base 0.5 + 0.05 × 운, [0.1, 0.9]) → 운 +1 + money, `character.wishes` += 1 (public). When another character's treasure can be wished for, the wish opens the
    `wishPick` menu instead (`docs/CONTENT.md` §5).
  - `jeju` options `trip {cost, price, stats {charm, luck}, treasureChance}` (disabled without cash; default trip when affordable) /
    `skip`; a trip finds a treasure with `jejuTreasureChance` (0.3 + 0.02 × 운 ≤ 0.6) → `treasureFound {source: 'jeju'}`.
  - `reversal` options `lotto {cost 35, prizes [{id jackpot|second|third, chance, amount}], ev}` (EV 30 < 35), `horse:2|5|10 {odds,
    chance 0.47/0.188/0.094, stake = 20 % of cash (10..1500, 5 단위), ev < 1}` (disabled without cash), `skip` (default).
  - Resolution → `submapResult {charId, submap, optionId, result, amount?, ...}` (anchor, emitted BEFORE its moneyChanged
    (reasons hometown / temple / jeju / reversal) / statChanged (reason = submap) follow-ups). `result`: hometown rest|visit ·
    temple train (+stat, gain) | wishOk | wishFail (+chance, wishes) | leave · jeju trip (+treasure bool) | skip · reversal jackpot |
    lottoWin | lottoLose (+prize, rank) | horseWin | horseLose (+odds, stake, chance) | skip. skip / leave results have `cutin: false`.
- Treasures (`server/game/treasures.js`; expedition, souvenirs and treasure wishes: `docs/CONTENT.md` §5–6): `findTreasure` (weighted pool of the era, `appraise` = fake with
  `fakeChance` → 0..5, else min..max rounded to 5) → character `treasures [{uid 'tr<n>', id}]` (public), `room.treasureValues {uid:
  value}` + `room.treasureFakes {uid: true}` (hidden), `room.nextTreasureSeq`; `treasureFound {charId, uid, treasureId, source:
  tile|jeju|kuji|…, min, max, fakeChance, tier, quiet?}` (anchor; takes over the landing's cut-in like Stage 8 outcomes). `viewFor`: `treasureValues` only when the room is
  finished (else null), `treasureFakes` never (the fake flag goes out in `result.treasures`). Mid-game `computeRanking` never counts
  treasure values (`reveal: false`, so CPU heuristics can't peek).
- Life records + highlights (`server/game/highlights.js`, pure post-passes in `applyAction`): `trackRecords` (before decoration; the
  gameOver path runs it first so titles see the whole batch) keeps `character.record {minNet, maxDebt, bankruptcies, inDebt,
  worstRankPct (net-worth rank at adult era entries, 1 = poorest), luckWin (lotto + reversal gains), gambles, gambleNet, sabotage,
  sabotaged, rankUps, overtime, proposeFails, partners, submaps {hometown, temple, jeju, reversal} (non-pass visits)}` and flags a
  loss that pushed a character into debt with `moneyChanged.bankrupt: true` (학자금 loans never count). `recordHighlights` (after
  `decorateEvents`) → `room.highlights {charId: [{seq, turnNo, type, text (Korean), tone, scene, emotion, era, amount?, score,
  eventRef}]}` (public; top `keep` by score, chronological; `eventRef` = scalar fields of the event + partner/spouse/child names).
  Scores: jackpot 10+, hidden job 9, wedding / 1st goal 8, genius birth 8, max rank / bankruptcy 7, birth 6, sabotaged 5, house 5–7,
  exam elite 5, big money swings 3 + |Δ|/300, …; `topHighlights(n)`. `room.highlightSeq`.
- Result (`result.js` `applyResult`, also on the admin force end): `computeAwards` (`AWARD_METRICS` in awards.js: children, careerScore (hidden
  +100, rank × 10, +5 at max; 알바 0), treasureValue, houseValue, routeMedal, allRoutes, luckWinnings, `record`, `stat` …) → `computeRanking(room,
  {reveal: true, awards})` rows `{rank, charId, name, money, debt, goalBonus, items, house, treasures, awards, total, place}` (total =
  money − debt + items + house + treasures + awards; award bonuses are NOT added to cash) → `computeTitles` (`titleFacts` +
  `conditionMet`) → `room.result = {ranking, treasures [{charId, uid, treasureId, value, fake, line, lineTag}], awards [{id, name,
  icon, desc, charIds, bonus (per winner), value, line, lineTag}], titles {charId: [titleId]}, highlights (top 5 per character),
  mvp {votes {playerId: charId}, winner, closesAt, closed, counts?, closedAt?, note?, line?}, finishedAt, forced, mc?}`. `gameOver`
  event: `{ranking, awards, titles, treasures, mvpClosesAt (null when already decided)}`.
- MVP vote (engine `RESULT_ACTIONS`, status finished only, else 409 "결과 발표 중이 아니에요."): `vote {targetId}` — actor
  `{sessionId}` of a room player (spectators 403 "관전자는 투표할 수 없어요.", admin/system 403, trusted callers pass `voterId`),
  one vote per player (changeable, `mvpVoted {playerId, charId, changed, count}`), own characters 409 unless the voter owns every
  character; when every eligible player voted, `closesAt` = min(closesAt, now + mvpSettleMs). `closeVote` — system only once
  `closesAt` passed (409 "아직 투표 시간이 남았어요."), admin any time → `decideMvp` (most votes; ties → higher final rank; no votes
  → 1st place + `note: 'noVotes'`) → `mvpDecided {charId, votes {charId: n}, note?}`. No eligible voters (CPU-only / spectators) →
  decided inside applyResult (`note: 'noVoters'`) and `mvpDecided` follows `gameOver` in the same batch. CPUs never vote.
  `GameRunner.deadlineOf` returns `{kind: 'vote', at: closesAt}` for a finished room with an open vote → `closeVote` (system);
  `runner.end` re-schedules so a forced result closes too; `restore()` re-arms it. Routes: player `POST /api/rooms/:id/actions
  {type: 'vote', targetId}`; admin `POST /admin/api/rooms/:id/actions {type: 'closeVote'}` (finished rooms).
- Presentation: `EVENT_TYPES` + submapEntered submapResult treasureFound mvpVoted mvpDecided; `CUTIN_TYPES` / prompts.js
  `ANCHOR_TYPES` + submapResult treasureFound mvpDecided (boundaries also mvpVoted); scenes `hometown temple jeju casino`
  (`SUBMAP_SCENES`), mvpDecided scene stage. Prompt tone / tag / emotion / scene per kind (tags hometown temple jeju reversal).
  Line tags: hometown hometown_rest hometown_visit temple temple_train temple_wish_ok temple_wish_fail temple_leave jeju jeju_trip
  jeju_skip reversal reversal_jackpot reversal_win reversal_lose reversal_skip appraisal_real appraisal_fake award mvp mvp_vote
  (+ placeholders `{treasure} {award}`); `treasureFound` uses tag treasure. gameOver rows: every revealed treasure / award gets a
  `line` (copied onto `room.result`). MC (mc.json + lines.json pools): `temple` (medium; a wish / training), `jeju` (medium; a trip),
  `reversalWin` (big) / `reversalLose` (medium), `treasure` (big, on treasureFound only; vars + treasure), `mvp` (big, studio, on
  mvpDecided), and the result show parts: intro → `appraisal` (best real treasure, else a fake) → `awards` (biggest award) → winner →
  last → penalty → `mvp` (situation `mvpVote`, only while the vote is open). Manifest kind `treasure` (meta.treasure required, icon
  pipeline): `treasure-<id with _→->`.
- CPU (`cpu.js`, strong heuristic = `level: 'hard'`; the real CPUs use the personality tables of "Weak CPUs" in 9-C): hometown = rest only when 체력 helps, the goal is > 12 tiles away and the gift beats a lost landing (bold: visit);
  temple = wish when already granted one (or bold with ≥ 40 %), else train a useful stat (not bold, goal far), else wish at ≥ 50 %
  within the reserve, else leave; jeju = trip within the reserve (bold looser); reversal = cautious skip, normal lotto only when
  trailing, bold horse:10 when far behind the leader, else horse:2 with ample cash, else lotto. `tileWorth` knows treasure / submaps.
- Tests: `test/stage9-submaps.test.js` (data, appraisal, every submap option, skip turns, temple train stats / wish / 산신령 via
  wishes, jeju treasure, reversal EV + outcomes, treasure masking before / after the end, presentation / MC, CPU answers, restore +
  migration, random lifetime games), `test/stage9-result.test.js` (award / title schemas, award ties, metrics, title conditions,
  records, highlight capture + cap, ranking composition + gameOver payload, MVP rules, no-voter games, forced end + runner timer +
  restore, HTTP vote / closeVote / meta).

## Stage 9 — client (submaps, result show, podium, photo)
- Pure `public/js/shared/submaps.js` (imports only growth.js; `test/client-submaps.test.js`): `SUBMAPS` / `submapInfo(id, meta)`
  (reversal → scene casino; `meta.submaps` wins), `SUBMAP_TILE_TYPES` (+ treasure 💎; board.json
  wins), `submapOf`, `parseOptionId` (`train:<stat>`, `horse:<odds>`), `stripIcon`, `submapOptions(p)` (cards: stat chips, horse odds /
  chance % / stake / payout, lotto, server `desc` wins), `submapSuccess(e)` (9-A results wishOk/lottoWin/horseWin/jackpot → true,
  wishFail/lottoLose/horseLose → false, rest/visit/train/trip → null), `isSubmapPass` (skip / leave / `cutin: false` → banner),
  `isWishUnlock` (wishOk with `wishes` ≥ jobs.json `unlock.wishes`, default 3), `isSubmapBig` (jackpot, reversal win ≥ `BIG_REVERSAL`
  500, 산신령 wish), `racePlan(e)` (deterministic from the event: the chosen horse wins exactly on a win, a lost bet's horse comes in
  last; `winner`/`winnerOdds` honoured; finish times + easing per horse), treasures `treasureInfo/treasuresOf/treasureCount/
  treasureValueText` (「감정 전 ???」 until `result.treasures`, fake → 「💥 가짜!」).
- `public/js/ui/submapArt.js` (string builders, node-tested): `horseSvg`, `raceHtml(plan)` (3 lanes, CSS race `.sm-race.go`, `--t` finish times,
  place labels, 🏆 적중 / 💸 꽝 flag), `treasureChestSvg`, `treasureArtHtml` (accepted
  `findAsset({kind:'treasure', treasure})` img, else emoji), `submapOptionsHtml(p, who, {btnClass})` (null for other kinds; used by
  the cut-in prompt AND the decision sheet).
- cutinMap: `STAGE9_ANCHORS` submapResult / treasureFound (anchors + boundaries), `submapEntered` / `mvpDecided` never anchors
  (the prompt / result screen take the stage); a jeju `treasureFound` right after its trip result folds into that group
  (`g.treasure`, ONE cut-in); tags 「🎰 인생역전 · 경마」「🛕 산사 · 소원」「💎 보물 발견」. cutinPolicy: treasureFound in
  `MINOR_TYPES` (banner for others in 「간단히」, full when mine), submapResult big only by `isSubmapBig`, passes = banners, merge
  ranks submapResult 6 / treasureFound 5. Set pieces (race, scratch ticket, treasure chest): `cutinPanels.js`. Auto-close resolves `'auto'` (→ `onClose('auto')` tells a tap from a timeout).
- game2d: side-row 💎 n tag, treasure list in the status sheet, floats / toasts for submapEntered / submapResult / treasureFound. Admin: 「👑 MVP 투표」 box on finished rooms with live counts + 「🗳️ 투표 마감」 (`closeVote`).
- Result show — pure `public/js/shared/result.js` (`test/client-result.test.js`): `rankRows` (server `rank`, else competition ranking),
  `BREAKDOWN` / `breakdown` / `breakdownBars` (현금 − 빚 · 집 · 아이템 · 보물 · 특별상; Σ segments − negative = total), `podiumLayout`
  (steps 2·1·3, ties share a step), `appraisalRows` (cheapest first, fake 💥, per-treasure `line`) / `appraisalTotals`, `awardCards`
  (+ acceptance `line`) / `titleBadges` (meta.awards / meta.titles), `highlightSlides` (LAST → FIRST place, ≤ 3 per character spread
  over the lifetime, `HIGHLIGHT_BUDGET_MS` 60 s: fewer per character, then slides 1500 → ≥ 1100 ms), `planResultShow` (intro →
  highlights → appraisal → awards → ranking → podium; empty steps dropped), `mcParts`, `FALLBACK_MC` / `fallbackMc` (appraisal /
  awards / decided MVP), `mvpState` / `voteButtons` (players only, own characters refused unless all are mine, `closed` / deadline /
  winner, my vote = ✅ and still changeable to another), `countdownText`, `photoLayout(n)` (1–8, ≤ 4 in one row, else back row
  smaller / higher / between, rank 1 front centre, `centerOut`), `PHOTO_POSES` 브이/만세/하트/점프, `poseOffset`, `photoTitle` /
  `photoFileName` (`jinsei-<code>-<yyyymmdd>.png`). `public/js/scene/podiumLayout.js` `podiumSlots(steps)` (pure).
- `public/js/ui/resultShow.js` `createResultScreen({getMeta, cutin, act, toast, rowExtras, artFor, findAsset, mcOn, want3D, now})` →
  `render(room, host, {autoplay})` (page built once per result key; later renders only update ranking / awards / treasures / MVP by
  JSON keys), `onEvents` (mvpDecided → MC lines from the event), `play({force})`, `skip`, `reset` (app `leaveRoom`), `podium`,
  `openPhoto`. Show: a/b through `cutin` (studio intro from `result.mc` intro or client pools; highlight slides = cut-in specs with the
  character art, scene, tone, `eventRef.line` bubble, amount chip; a tap before the auto-close skips the rest of that character),
  c–f in the `.rshow` overlay (z 23, line-up `ui/resultStage.js`) with an MC booth per step (`result.mc` parts appraisal / awards / last+penalty /
  winner). Fixed 「⏭ 건너뛰기」 and, while the vote is open and I haven't voted, 「👑 MVP 투표하기 · n초」. Autoplays once per room per browser
  session (sessionStorage `jinsei.resultShow.<room>.<finishedAt>`); 「▶ 다시 보기」 replays; `?cutins=off` → page only. Page: podium (3D canvas
  in 3D mode — the same element moves between the overlay and the page, WebGL context kept — else a CSS podium), 👑 MVP section (live counts,
  countdown, decided card, note noVotes / noVoters), ranking, awards + titles, treasure appraisal list.
- `public/js/scene/podium3d.js` `createPodium3D(canvas, {defs, entries, reducedMotion})` → `celebrate/setShot/setCrown/snapshot(w, h)/stats/
  dispose` (own tiny scene, ≤ 34 draw calls). `?debug=1` → `window.__result`.
- `public/js/ui/groupPhoto.js` `renderGroupPhoto({entries, poseId, title, bgUrl, snapshot})` (1600×1000: studio bg
  `findAsset({kind:'bg', scene:'studio'})`, figures = `chara.charaImage` with baked poses, 호야 and 봄이 in the corners) and `openPhotoDialog`
  (pose radio, 🎨 일러스트 / 🧊 3D 시상대 (podium `snapshot`) in 3D mode, 📥 PNG 저장 = `canvas.toBlob` + `<a download>`, 📤 공유 = Web Share API).
  Works without WebGL.
- CSS `public/css/stage9.css`, `result.css`.

## Post-simulation fixes (client)
- Source: `docs/playtest-report.md` A1–A10, A14–A16, A18 + C (waiting time).
- Pure policy (`public/js/ui/cutinPolicy.js`, `test/client-postsim.test.js`): `classifyGroup(g, {…, fastForward, myTurn})` — other
  players' groups become banners while 「⏩ 빨리 감기」 is on or my roulette waits (`myTurn`), except shared shows I take part in
  (`involvesMe`: 명절 start / 정산 rows, lotto entries, schoolMeet pairs, gifts); `markRepeats(groups, seen, {mine})` marks other players'
  2nd+ entrant of an era (no MC studio) and 2nd+ wedding `repeat: true` → banner in 「간단히」 (「전체」 keeps everything); `seenFromRoom`
  (reload mid-game), `eraBannerText` (「민수·지영 청년 시대 진입」); constants `OTHERS_AUTO_MS` 3000 (other players' plain cut-ins
  auto-advance ≤ 3 s even with MC lines — race / 명절 정산 / treasure / studio shows keep their length; `spec.capMs`, `spec.own`),
  `MY_TURN_CATCHUP_MS` 900, `DEADLINE_RESERVE_MS` 12000.
- My turn (A3, game2d `catchUp`): when my character's awaitSpin starts, other players' queued cut-ins are dropped into banners and the one on
  screen closes ≤ 0.7 s after it appeared (`cutin.preempt({keepMs, keepOwn, onDrop})`; my own / the opening studio (`opts.own`) stay). With a
  turn timer the commands are never held once < 12 s are left: my own cut-ins are pre-empted and the board rushes its backlog
  (`animator.rush()`: queued steps run with `ctx.instant` + `ctx.rushed`).
- ⏩ 빨리 감기 (기타 menu, localStorage `jinsei.fastForward`): others' cut-ins and prompt waiting screens → banners, the current one closes.
- Game over / forced end (A1, A8): app `render()` always calls `game.finish()` for a finished room (idempotent per game: `teardown()` =
  cut-ins, banners, MC corner, every sheet and dialog; 3D animator `rush()` + clear after `FINISH_BOARD_MS` 1500). A natural end first plays the
  last events (`game.finale()`, ≤ 13 s), a forced end waits ≤ 2.5 s. After game over a stale "playing" view (idle callbacks / timers) never
  renders or reopens a prompt.
- Leaving (A6): app `tearDownRoomUi()` on 나가기 / room deleted / 403·404 → `game.teardown()` (also forgets the room: `ui.room = null`),
  result show reset, `closePhotoDialogs()`, customizer, sheet, body classes. Cut-ins have their own 「🚪 나가기」 (`.ci-exit`, top-left,
  `cutin.setExit(fn)` set by the app while in a room, asks `confirm` first — a tap meant to advance must not leave; hidden in TV
  mode).
- Side list (A4): `renderChars` is keyed per row (`li[data-id]` kept, parts replaced only when their markup changes via `setHtml`) → taps land;
  a row opens the status sheet (`openStatus`). Bet panel rebuilt only when its key changes (slider / select keep focus).
- Prompt input guard (A5): options of a new / changed prompt ignore taps for `PROMPT_GUARD_MS` 700 (cutin2d exports it; the decision sheet via `ui.modalAt`). `chose {timedOut: true}` of my character → toast 「⏰ 시간 초과 — ○○(으)로 처리됐어요」 (label from
  the last seen pending, `josa`).
- Connection (A9): api.js `lastSseMessageAt()`; app watchdog every 5 s — after 35 s without an SSE message it probes `GET /api/session`
  (≤ every 30 s): a network failure → 「● 재연결 중…」 + stream reopened; `offline` / `online` events act at once (「● 오프라인 · 재연결 중…」).
- Names (A10): api.js strips bidi controls (U+202A–202E, U+2066–2069, U+200E/200F, U+061C; raw and `\uXXXX`-escaped) from every HTTP /
  SSE payload before `JSON.parse` (`format.stripBidiJson`); `format.cleanName` = the server's lobby cleaning (Cc/Cf/fillers removed, ZWJ
  only inside emoji, NFC, whitespace collapsed); `nameLength` = graphemes after cleaning (the n/12 counter = the server's count),
  `nameFits` = ≤ 12 graphemes and ≤ `NAME_MAX_UNITS` 64 UTF-16 units; join / customizer submit the cleaned name. `nameHtml(name)` =
  `<bdi>`; CSS `unicode-bidi: isolate` on name elements (HUD, side rows, banners, cut-in who / tabs, ranking…); 3D `textCanvas` and the
  group photo labels strip bidi controls.
- Korean particles (A16): `format.josa(word, '이/가' | '을/를' | '은/는' | '과/와' | '으로/로')` mirrors the server (isolates ignored);
  every client template uses it (cards.js keeps a local `josaTopic`, it has no imports). A lost side bet / a declined trade → info toast.
- Photo dialog (A15): one instance (`openPhotoDialog` returns the open one), Tab focus trap, Escape, focus back to the opener,
  `photo-open` removed only when the last one closes, `closePhotoDialogs()`. Storage (A15): api.js localStorage → sessionStorage → memory
  (`storageMode()`); memory only → a one-time 7 s notice that a refresh will join as a new player.
- A2: `resultShow.render` sets `S.host` before `build()` → ranking / awards / treasures are filled in the first pass (spectators, CPU-only
  rooms, TVs).
- Trade dialog: neither hand has a card (money ↔ money is not a trade) → 「🃏 거래할 카드가 없어요」 + 🎁 선물하기; amount inputs are
  text + `inputmode=numeric`, digits only; `cards.js` amounts must be `^\d+$` strings (「1e3」, 「+5」, 「0x10」 → 「금액은 숫자로만…」).
- Monkey flags (follow-up): `public/js/ui/scrollLock.js` — `SCROLL_LOCKS` (body class → overlay selector: cutin-open / rshow-open /
  photo-open / cz-open), pure `staleLocks(classes, isOpen)`, `repairScrollLock(doc)` drops a lock class whose overlay isn't open; the
  app runs it after a room teardown and every 2 s. Connection: api.js `onNetwork(fn(ok))` reports every HTTP request (a network
  failure flips the badge at once), any SSE `state` / `events` message restores 「● 연결됨」 (`markAlive`). Browser back: in a room the
  app keeps one extra history entry (`history.state.jinseiRoom`) — the first Back stays in the game with a toast 「한 번 더 누르면 페이지를
  떠나요…」, a second Back within 3 s leaves (the room stays saved → forward / return resumes); `pageshow` from the bfcache reopens the
  stream; leaving a room drops the guard entry.

## Post-simulation fixes (server)
Source: `docs/playtest-report.md` (A, B, D). Tests: `test/fixes-playtest.test.js` (+ updated expectations elsewhere, read from
the data files) and the MC sibling test in `test/mc.test.js`.
- **Side bets hold the stake (A11)**: `placeBet` moves the stake out of cash at once (`moneyChanged {reason: 'betStake',
  delta: −amount}`; replacing a bet moves only the difference, `betRefund` when it shrinks; affordability = cash + the held
  stake). Resolution: a win pays stake + winnings (`moneyChanged reason 'bet'`, delta = stake + `betWinDelta`), a loss pays
  nothing (no moneyChanged). `betResolved.results[]` keep `delta` = the NET result (win: winnings, loss: −stake) and add
  `stake`, `paid`. Bets get `staked: true` (saves from before settle the old net way). Void → refund (`betRefund`): admin
  skip, `pruneBets` of an unresolved old slot, `gameOver`, admin force end (`endGame`, silent, `refunded: true`). EV rules
  unchanged. Finished characters cannot bet (409 "골인한 캐릭터는 훈수 베팅을 할 수 없어요.").
- **Finished characters (A12/A13)**: `gift` refuses a finished sender (409 "골인한 캐릭터는 선물을 보낼 수 없어요.") or
  receiver (409 "이미 골인한 캐릭터에게는 선물할 수 없어요."); `groupGift` (생일 파티) invites only unfinished others
  (`giftGuests`) and, with nobody left, never opens a prompt (a log line instead).
- **Action lookup (A17)**: engine `HANDLERS` and prompts `PROMPTS` are null-prototype; a non-string / `toString` /
  `__proto__` action type → 400.
- **Names (A10)**: `lobby.cleanName` (players, characters, CPU names): NFC, strips Cc / Cf (ZWSP…RLM, LRE…RLO, LRI…PDI, word
  joiner, BOM, soft hyphen, tag chars) and the blank Hangul / braille fillers; a ZWJ survives only inside an emoji sequence;
  collapses whitespace; empty → refused; length = grapheme clusters (`graphemeCount`, Intl.Segmenter) ≤ `NAME_MAX` 12, plus a
  `NAME_MAX_UNITS` 64 UTF-16 guard (zalgo). The client counter can count graphemes only.
- **Korean particles (A16)**: `server/game/korean.js` (`hasBatchim`, `particle`, `josa`, `fixParticle`; effects.js re-exports).
  No server text writes 이(가)/을(를)/은(는)/(으)로 after a value (lobby / shop / lawyer / pledge logs use `particle`).
  `presentation.fillLine` fixes the particle written after a placeholder for the inserted value ("{name}이 왔다" → "뚱이가
  왔다", copula "{name}이다" → "뚱이다", "{era}는" → "청년은"); unknown finals (Latin, emoji) keep the template's particle.
  Spelling 「프러포즈」 everywhere (data, code, tests).
- **Line repetition (report C4)**: `presentationFor` returns `bland`: `turnStarted / spun / moved / log`, `moneyChanged` below
  `BIG_GAIN` (100) except pension / gift / goalPrize / bonusSpin / bet / exam, and the betStake / betRefund moves → `line:
  null` ('always'); plain money / loss landings below `BIG_GAIN` and uneventful landings (generic tags) speak only
  `BLAND_LINE_CHANCE` 25 % of the time (sub-RNG, 'rare'). `lineTag` stays set. `pickLine(lines, tag, seed, vars, history)`
  skips a pool entry picked within the room's last `LINE_HISTORY` 20 picks (next unused entry from the seeded start, else the
  least recently used); `room.lineHistory` (`tag#index`, engine-only, never in `viewFor`) is shared by event lines and row
  lines (holiday / lotto / schoolMeet / market / appraisal / award rows).
- **Balance rules that came from those simulations** (numbers live in the data files, current results in `docs/CONTENT.md` §15): house value =
  price × 1.05; `goalPrizes [60,50,45,40,35,30,25,20]`, `bonusSpinUnit` 2; holidays only in `["middle", "middle_age"]`; `costs.weddingGift` 10,
  `children.dolGift` 5; military `pay` 0 / `strGain` 1; overtime `salaryShare` 0.5 / `exp` 0. `routePools.<route>.eraOverrides.<era>` keyed by
  `type` or `type:grade` = `{weight?, scale?, moneyShare?}` merged by `board.routePool(bd, route, eraId)` (keys starting with `_` are
  comments): the three routes stay within ±3 pt of a fair 1st-place share. Kids habits never make debt: fees and 뽑기 losses are capped at cash
  (option `cost` = what is charged, `basePrice` when capped, desc 「무료 (부모님 찬스)」 when broke).
- **Ops (D)**: `RoomStore({finishedRoomTtlMs = FINISHED_ROOM_TTL_MS 3 days, lobbyRoomTtlMs = LOBBY_ROOM_TTL_MS 7 days})`
  (≤ 0 = keep; env `FINISHED_ROOM_TTL_MS` / `LOBBY_ROOM_TTL_MS` via `config.envMs`): `roomExpiresAt(room)` (finished:
  `finishedAt` + TTL; lobby: last of updatedAt / createdAt / players' lastSeen + TTL; playing: null), `pruneRooms(now)` (→
  `deleteRoom`, SSE `deleted`, save file removed), `pruneAll` = rooms then sessions (at `load()` and hourly via
  `startPruning`), `onRoomDeleted(fn)` (the GameRunner drops that room's deadline + CPU timers). Admin `GET /admin/api/rooms`
  rows and `GET /admin/api/rooms/:id` carry `expiresAt` (ms | null). `trust proxy`: env `TRUST_PROXY` →
  `config.parseTrustProxy` (off by default; `1`, `loopback`, CIDR list, `true`) → `createApp({trustProxy})` →
  `app.set('trust proxy', …)` so `clientIp(req)` = the forwarded client for the rate limits (README documents it).
- **MC siblings (user correction)**: 호야 = boy, older brother; 봄이 = girl, younger sister (see the MC section). All MC pools
  were rewritten accordingly (no 누나 / 형아 / 호야 씨).

## Roulette skill mode (룰렛 실력 모드)
- Room config `rouletteMode: 'random' | 'skill'` (`ROULETTE_MODES`, default random, 400 "룰렛 방식은 완전 랜덤(random) 또는 실력 모드(skill)
  중 하나여야 합니다."); admin form 「룰렛: 완전 랜덤 / 실력 모드 (흔들기·타이밍)」 (sent only when skill) + room detail line; lobby
  mode line (`ui/lobbyText.js` `modeSummary`) shows 「🎯 룰렛 실력 모드」. `/api/meta.balance.roulette` = `balance.json.roulette` {`skill.jitter`,
  `skill.jitterByTarget`, `cpu.aimNoise`}.
- Pure rules `public/js/shared/roulette.js` (no imports; `server/game/roulette.js` = `export *` re-export): `isSkillRoom`, `parseTarget`
  (int 1..10 or digit string, else null), `jitterFor(t, {jitter, jitterByTarget})` (the target's table: an exact key "7" > a range key
  "1-5" > `jitter` > `DEFAULT_JITTER`), `jitterTable(jitter)` (`{"<|offset|>": share}` → signed offsets 0, −1, +1, −2, +2 … with ± halves,
  normalized; invalid → `DEFAULT_JITTER` 50/40/10), `reflect` (0 → 2, 11 → 9, 12 → 8), `skillValueFor(t, r, skill)` / `skillValue(rng, t,
  skill)` (ONE `rng.next()` whatever the table), `skillDistribution(t, skill)` (exact, CPU + tests + client), `aimRisk(t, skill)` →
  `{hit, spread, shares [{offset, p}] (by |result − t|, bounces included), low, high, mean}` (client hint).
- **「빠를수록 위험」 (user decision: 큰 숫자를 노릴수록 더 크게 빗나가게)**: `balance.roulette.skill.jitterByTarget` — 1–5 = 50 / 40 / 10
  (±2, as before), 6 = 45 / 40 / 15, 7 = 40 / 40 / 15 / 5 (±3), 8 = 30 / 40 / 20 / 10, 9 = 25 / 35 / 20 / 12 / 8 (±4), 10 = 20 / 30 / 20 /
  15 / 10 / 5 (±5); misses past 10 bounce back, so aiming 10 never goes past 10 and falls short instead (mean roll: 10 → 8.2, 9 → 8.3,
  8 → 7.9; was 10 → 9.4). `jitter` (50 / 40 / 10) stays the fallback for a target without an entry.
- Engine `doSpin`: `spin {characterId, target, input}` — in a skill room, unless the actor is admin (forceSpin) or the system auto spin
  (turn timer), a valid target (ANY number 1..10, every turn) →
  `skillValue` with that target's table (`jitterByTarget`) for the first roll; spin mods / 경차 / military halving apply after it (a taxi / noise SECOND roll stays random; the bonus spin
  after the goal is random). Missing / invalid target = a plain random spin (old clients), random rooms ignore it (same RNG draw).
  `spun` + `turn.lastSpin` gain `{target, input? ('shake'|'gauge'|'cpu', `ROULETTE_INPUTS`), skill: true}`; log
  「🎡 ○○의 룰렛: 🎯 목표 7 → 결과 8[ 명중!]」 (first roll). `placeBet` → 409 "실력 모드에서는 훈수 베팅이 없어요." before anything else.
  Route `POST /api/rooms/:id/actions` passes `target` + `input` (string).
- Presentation (`spun`): exact hit (first roll) → `lineTag aim_hit` + line, |miss| ≥ 2 → `aim_miss` + line (placeholder `{aim}` added to
  `lines.json.placeholders`), else the bland `spin` tag (no line). No new event types.
- **No number deck (user decision, 「덱모드 삭제」)**: there used to be a per-character number deck (`character.aimUsed`: a used number
  snapped to the nearest free one until all ten were used, `spun.wanted`, greyed cells, `balance.roulette.skill.deck`). It was removed
  completely — any number 1..10 can be aimed at every turn, no used-number tracking; a leftover `aimUsed` in an old save is ignored.
- **Check `node scripts/simulate.js --aim-duel` after every balance change**: every landing pays on average, so a rule can make crawling
  (always aim 1) or rushing (always 10) the best strategy — both have happened (always-1 once won 55 % of 8-way duels). Goal: no fixed aim
  clearly above the CPU's aim; current numbers in `docs/CONTENT.md` §15.
- CPU (`cpu.js`): `cpuSpinAction` (skill rooms → `{target: cpuSkillTarget, input: 'cpu'}`; the real CPUs aim at a uniformly random number with
  `cpu.personalities.<p>.aimRandom` (1), the rest below = `level: 'hard'`), `cpuAimScores(room, charId)` = expected worth per
  target under that target's own table (`skillDistribution(t, skill)`): `landingFor` mirrors the engine (plus / minus mods, 경차, military halving, stops / goal halt) × `aimTileWorth` with losses × `lossAversion` + `aimSpeed` per tile moved (PERSONALITY:
  cautious 1 / 1.5, normal 2 / 1.2, bold 4 / 0.8); best of all ten numbers (ties → bigger), then `balance.roulette.cpu.aimNoise[personality]`
  (cautious 0, normal 0.25, bold 0.5) chance of ±1 from the hashed sub-RNG (`subRng(…, 'aim')`) — the game RNG is never consumed.
- Client pure `public/js/ui/rouletteSkill.js` (node-tested, `test/client-roulette.test.js`): `INPUT_KEY` `jinsei.rouletteInput`,
  `detectShakeEnv(win)` {hasMotion, secure (`isSecureContext`), needsPermission (iOS `DeviceMotionEvent.requestPermission`), coarse},
  `shakeSupport(env, permission)` → {ok, needsPermission, reason} (「흔들기는 HTTPS 주소에서만 돼요 · 버튼으로 해요」 / 「이 기기는 흔들기를 지원하지
  않아요 · 버튼으로 해요」 / 「흔들기 권한이 거부됐어요 · 버튼으로 해요」), `defaultInput(stored, env)` (shake only on coarse-pointer devices
  unless chosen), `motionMagnitude(ev)` (`acceleration`, else |accelerationIncludingGravity| − g), `accelToTarget(a)` (`SHAKE` aMin 3 → 1,
  aMax 28 → 10, gamma 0.8), `createShakeMeter()` (EMA α 0.35, starts at 3 m/s², score = 0.6 peak + 0.4 avg, done after 300 ms still or
  1.5 s), `gaugePosition(ms)` (ping-pong, 1100 ms per sweep, ×0.9 per sweep from the 4th, ≥ 650 ms), `gaugeTarget(pos)`, `aimText` (「🎯 목표 7 →
  결과 8」/「… 명중!」/「🎯 목표 10 → 결과 7 (3칸 빗나감)」 for a miss ≥ 2, first roll), `aimShort`, `aimGrade`, `jitterHint(meta, target?)`
  (a target → 「🎯 10 → 명중 20% · ±1 30% · ±2 20% · ±3 15% · ±4 10% · ±5 5%」; none → 「작은 숫자일수록 정확해요 · 🎯1 명중 50% … 🎯10 명중
  20% (±5칸까지)」, or the old 「정확히 50% · ±1 40% · ±2 10%」 when every target shares one table), `aimRiskText(meta, t)` (「🎯 10: 명중 20% ·
  ±5칸까지 빗나갈 수 있어요」), `aimCells(meta, t)` ([{v, p}] for the 10 cells), `load/saveInputPref`, `DEADLINE_WARN_MS` 5000.
- `public/js/ui/skillPanel.js` `createSkillPanel(host, {onAim, getMeta, now})` → `open({charId, name, deadlineAt})`, `close`,
  `update`, `isOpen`, `charId`, `input`: fixed sheet `.skill-panel` (its cells and `onPoint` colour the 3D wheel through `b3.setAim`), tabs 📱 흔들기 /
  👆 버튼으로 (saved), gauge (rAF needle over 10 cells, all always enabled, 「✋ 멈춰!」, Space / Enter via a capture keydown listener
  — not the 700 ms prompt guard), shake (「📱 흔들기 켜기」 once when iOS needs permission, live 1..10 meter, tutorial line, "no sensor"
  hint after 1.5 s without samples), result flash 「🎯 7!」, ⏰ warning under 5 s of the turn timer, Escape /
  ✕ closes. 「빠를수록 위험」: `showRisk(t)` — the odds line `[data-sk="odds"]` (min-height 2 lines) shows `jitterHint(meta, t)` of the cell
  under the needle / the live shake level / the pick (general line before), and every reachable cell gets `.reach` + `--p` (a bar under
  it, height = chance); the 💡 line says 「…자주 만나지만, 더 크게 빗나가요 (빠를수록 위험!)」. `?debug=1` → `window.__skill`.
- game2d: `spinNow()` (「돌리기」 key, 3D wheel tap, Space) opens the panel in skill rooms (else, and under 딱 그 칸 / 월급날 직행, the plain
  spin); the panel closes when it's no longer my roulette, `update` keeps the deadline fresh; bets never open in skill rooms. After the wheel
  stopped: `hooks.onSpinResult(e)` → my own 🎯 result toast (`aimText`), side float `aimShort` for everyone. CSS `public/css/roulette.css`.
- Scripts: `simulate.js --roulette skill` (random-policy characters aim at a uniform random number = an average human, CPU policy aims;
  no bets; prints hit / ±1 / ±2 shares + landings per policy), `--bias --roulette skill [--aim random|cpu]` (`simulateBias({roulette,
  aim})`), `--aim-duel --games N --seed S [--strategies cpu,random,…]` (`simulateAim({games, seed, strategies: cpu|random|max 10|high 8|mid 6|
  min 1|none, data})`; prints the mean move per strategy and the CPU's aim histogram), `cpu-game.js
  --roulette skill` (`playCpuGame({roulette})`).
- Tests: `test/roulette-skill.test.js` (config, jitter table + reflection + seeded 12k samples per target, 빠를수록 위험 (per-target tables:
  sums, spread / exact share monotone, 10 never past 10, lookup order, seeded samples for 1 / 7 / 10, one draw per spin, 200 engine spins at
  10), no deck helpers / field, engine spins incl.
  the same target twice in a row / leftover `aimUsed` ignored / log / lastSpin, 160 seeded spins through applyAction, invalid / random / auto / admin, bets 409, presentation tags, CPU target on a
  crafted board + legality + RNG untouched, HTTP spin + meta + admin), `test/client-roulette.test.js`.

## Loop maps (원작식 순환 맵) — server
Tests: `test/loop-board.test.js`, `test/board.test.js`, era / goal-race cases in `test/engine.test.js`.
- Eras are turn-limited: every character spins `era.turns` times per era (defaults `eras.json` baby / elem / middle / high 3,
  young / middle_age 15, senior 6 — the final era's turns are ignored), then EVERYONE moves together (`room.eraIndex`,
  `turn.eraRound` 1..`turn.eraTurns`). `endTurn`: when the order wraps and `eraRound ≥ eraTurns` → `eraTransition` (or
  `gameOver` after the last era of a mode without a final race, i.e. kids). Skipped turns (재수 / 고향 휴식 / 산사 수련) still
  consume rounds.
- Map (`board.js`): `loopConfig()` = `board.json.loop`; `lapSize(turns)` = clamp(round(turns × 5.4), 18, 100) (15 turns → 81, 3 → 18);
  `tiles[0]` = `start`; `paydayCount(lap)` / `placePaydays` = forced-stop `salary` tiles every 18–25 tiles on every lap path (each
  route and across the wrap; laps that cannot be split use the nearest count: ≤ 27 → 1, 32 → 2); `placePasses` = round(lap / 45)
  (1–3) `pass` tiles (찬스 광장), never next to a payday; blocked slots = start, fork ± 1, merge ± 1. Route eras (young /
  middle_age): `fork` (a `stop` with `promptId: 'routeChoice'`) and `rejoin` (`merge`) inside the ring, three equal route tracks
  (≈ 40–50 % of the lap) that carry their paydays / passes at the same indexes. `nextPosition` wraps (`wrapsAt`), `lapPositions`,
  `eraPathLength` = lap (or the final length), `HALT_TYPES` salary / stop / goal. Tile pools (star / thrill / unlucky families, 왕하트): `docs/CONTENT.md` §1; `salary` is never in a pool.
- Final era (lifetime / adult: `eras.json.modes.<mode>.finalEra` senior; `finalEra` absent = no race): `buildFinalTrack` = linear
  `config.finalLength` tiles (20–80, default 40, `/api/meta.finalLength`), start → goal, paydays from the start every 18–25 (the last
  ≥ `paydayTail` 7 before the goal), trouble (`unlucky` × `troubleScale` 1.5) only at 3 spots (before the last payday, 5 after it, just
  before the goal), one `island`, 1–2 `reversal`, no pass / shop. Goal order, `goalPrizes`, bonus spins
  only here; `turn.eraRound/eraTurns` null; the game ends when everyone finished or at ⏰ 노년 마감 ("Senior race comeback"). Without a race (kids) places = final ranking
  (`result.hasGoalRace`, awards / titles skip goal-place facts).
- Turn loop (`continueTurn`): pending prompt → resume a paused move (`turn.move`) → era openings (lotto / 명절) → `announceTurn`
  (`turnStarted {eraRound, eraTurns, eraIndex}`) → `preSpinStep` (중학생 `club` on the first middle turn, 고교 첫 만남 `meet` on the
  first high turn, 수능 on the last high turn (`examDue`), `careerStep` = 전역 / 졸업 / 진로 / 군 / 취업) → roulette → `walk` →
  `lifeStep` (careerStep, a missed 수능, `routeChoice` when standing on the fork, hidden jobs, 프러포즈) → `endTurn`. Internal flags
  `turn.announce`, `turn.spun`.
- `walk`: counts laps (`c.laps`, `moved.wrapped/laps`, log), reaching the merge ends the route (`c.route = null`, routeHistory
  completed), stops on HALT tiles; passing a `pass` with steps left pauses the move (`turn.move = {charId, remaining, tileId}`, the
  prompt opens, then `moved {resumed: true}` continues). Landing: `resolveTile(tx, c, tile, {onGoal})` — `salary` → `jobs.payday`
  (job salary + spouse + 용돈; kids = `balance.salary.pocketMoney[era]` → `salary {jobId: null, rank: 0, pocket: true}` + 동아리
  training), `start` nothing, `pass` → the 찬스 광장 prompt too.
- 찬스 광장 (`passTile.js`, prompt `passTile`, resultCutin true; always opens — landing or passing): options `wish {price, kinds}` (→ the
  `wishPick` menu), `buy {price, offers}` (→ the `shop` prompt with those offers; disabled when nothing is affordable), `houseView` (young /
  middle_age), `jobChange {jobId, salary, requires}` (one eligible other job, adult job eras; disabled with a Korean reason otherwise) and `pass
  {buff}` (default); wishes, 보물 소원, 딱 멈춤 and 1등 도착: `docs/CONTENT.md` §5. The buff is rolled when the prompt
  opens (`balance.chanceBuffs` weights salaryX2 4 / moneyX15 3 / lossShield 3 / statUp 2) and becomes `character.chanceBuff` until the
  next 찬스 광장 (expired first: `chanceBuff {charId, buff, action: 'expired'}`, gained: `action: 'gained'`). Effects via
  `effects.hasBuff`: paydays ×2 (`salary.buff`), star tiles / good events ×1.5, `applyLoss` halves, stat gains +1.
- Final race 인생역전: `reversal` adds `retire` and, only on boards without an island (old saves), `allIn` (→ prompt `allIn`, options '1'..'10', ALWAYS a plain random draw, hit → cash ×
  `submaps.reversal.allIn.mult` 7, miss → cash 0 + retired bust = the last free place, no prize); `retire` (→ the next free place,
  prize × `retirePrizeMult` 0.5, no more turns / bonus spins). `finish.js` `nextPlace` / `finishCharacter(tx, c, {retired})` →
  `finished {place, prize, retired?: 'early' | 'bust'}` (`character.retired`).
- Era transition (`eraTransition`): `eraTransition {fromEraId, toEraId, eraIndex, turns, lap, final?, length?, eraName}` (cut-in anchor,
  MC studio `eraSituations`) → `eraChanged {era, eraId, from}` per character (`cutin: false`, bland) → news → 기초연금 (all bottomN at
  once, `grantPensions`) → 고교 첫 만남 recap (leaving high) → 노년 시세 → per character news statBonus + children / 용돈 / affection →
  queued lotto + 명절. Positions reset to `startPosition(eraIndex)` (index 0), `c.route = null`.
- Kids eras (A3): `balance.clubs` (5 clubs: joining stat +1, a training stat +1 on middle / high paydays, related jobs × `jobBonus` 1.5
  in `offerWeight`), events `school_trip` / `sports_day`, 고교 첫 만남 = per-character `meet` prompt (★1 school candidates,
  `met {school: true}`), then one `schoolMeet {summary: true}` recap.
- Migration: `migrateLoopBoard(room)` (called by `applyAction` and `GameRunner.restore()` for playing rooms whose board isn't
  loop-shaped): board rebuilt from `room.seed` with the room's eraTurns / finalLength, `eraIndex` = the most advanced character's era,
  everyone at its start (finished characters stay finished / at the goal), `eraRound` 1, a pending `routeChoice` dropped, log
  「🔄 새 순환 맵으로 옮겼어요!…」. Lobby / finished rooms need nothing.
- Balance (data): `jobs.expNeededMult` 3, `submaps.scale`, `partners.children.growTurns` 6, `birth.perSpin` 0.03, `military.turns` 4,
  `career.collegeTurns` 3; hidden unlocks: Stage 6 and jobs.json `unlock`.
- CPU (`cpu.js`, strong heuristic = `level: 'hard'`): `walkFor` / `expectedLanding` follow HALT tiles and pass tiles, `tileWorth` knows salary (`paydayWorth`) / pass
  (`PASS_WORTH` 35) / goal / start, `progressWorth` in aim scores (final race only); `answerPassTile` (`cpuPassScores`: wish EV,
  shop EV, job change by `jobScore`, pass = buff worth), `answerClub` (the target job's stat), `answerAllIn` (any number),
  reversal: `retire` when comfortably ahead of the runner-up (not bold), `allIn` only when far behind the leader within 25 tiles
  of the goal.
- `scripts/simulate.js`: random eraTurns around the defaults (±30 %) + random finalLength; loop block (rounds, laps, paydays per
  character, halt reasons, 찬스 광장 choices per policy, buffs, clubs, allIn / retire, payday share, money flow per reason);
  `--pass-duel` (`simulatePass`, `PASS_STRATEGIES` cpu / always / never / random); aim duel types include pass.
- Current measurements (spins and decisions per game, routes, turn order, aiming): `docs/CONTENT.md` §15. Paydays halt everyone and the era
  clock caps the spins, so neither crawling (always aim 1) nor rushing (always 10) pays.

## Loop maps (원작식 순환 맵) — client
- The board shows ONLY the shared era (`room.eraIndex`); eras are turn-limited (`turn.eraRound` / `turn.eraTurns`); the final 노년 era of
  lifetime / adult mode is a LINEAR goal race (`loop: false, final: true`; clock = `turn.raceRound` / `raceRounds`, see "Senior race").
- Pure `public/js/shared/loop.js` (no imports; `test/client-loop.test.js`, fixture `test/client-loopFixture.js`): `loopConfig(meta)` (`meta.board.loop`, fallback 5.4 / 18 / 100) + `lapSize`, `isLoopBoard`,
  `isRaceEra`, `currentEraIndex(room)` (`room.eraIndex`, else the characters' era), `eraClock(room)` → `{index, name, round, turns,
  left, last, final, race}` + `eraClockText` (「청년 7/15턴」 / 「노년 · 골인 경쟁」) + `lastTurnHint`, `forkOf(era)` (server `fork` /
  `rejoin`, else the routeChoice stop), `lapOrder(era, route)`, `tileIdForPosition` (index < 0 → the era's first tile),
  `racetrack(era)` (2D model below), `haltNote(moved)` (💵 월급날! 멈춤 / 🎪 찬스 광장 (남은 n칸) / 🔀 갈림길 / 🚶 이어서 / 🔁 한 바퀴),
  `lapsOf`, `buffText`, `passOptionExtras(pending, option)` (passTile icons; wish badges only without a server `desc`; 「그냥 지나가기」
  shows `option.buff` unless the desc names it), `clubLabel(club, meta)`, `playEstimate` (`SEC_PER_TURN` 15, `LONG_GAME_TURNS` 40).
- 3D layout (`public/js/scene/layout.js` + `track.js`, pure): `layoutBoard(board, {eraIndex})` lays out ONE era on a right-angled lattice course
  (`TILE_STEP` 1.95, tiles touch, another silhouette per era), tile 0 on the near side, walking counter-clockwise on screen. Route eras: three
  lanes of equal length between `fork` and `rejoin` — love outside, career in the middle, money inside. `era.loop === false` → an open winding
  road (`closed: false`, `goalId`).
- `board3d.js`: a new board builds at once (`buildEra`); a new era of the same board waits for its `eraTransition` animation (`S.wantEra`). Era
  builds are cached entries made of idle-sized steps (`eraWorld.js` `steps(E)`); `prepareEra(i)` (game2d: the next era once
  `eraClock(room).left ≤ 1`) runs them in idle slices, then `warmUp` draws the finished group once off screen. `eraTransition` = banner →
  `switchEra` behind `.b3-fade` → every piece on the start tile → `holdShot` overview 2.4 s → back to the view mode; the old group is disposed
  in an idle callback. `stats().build` / `.eras` / `.view`. Materials, the tile atlas and the label textures are shared by all eras: never
  dispose them with one.
- `moved` follows the path ids (wraps, lanes); `halted` → pop + banner (💵 / 🎪 / 🔀 / 🏝️), 🔁 pop when passing the start; `resumed` = 「이어서
  n칸」. `finished` banner: 골인 / 🏖️ 조기 은퇴 (`retired: 'early'`) / 🌾 빈곤 농장 (`'bust'`) / ⏰ 노년 마감 (`'late'`).
- 2D (`ui/hudBoard2d.js` + `public/css/loop.css`): `racetrack(era)` → a hairpin strip on a CSS grid (top row →, bottom row ←; a route era puts
  three lanes in the top row — love above, money below; the goal ends the bottom row of the final race). Horizontal scroll follows the current
  piece; no page overflow at 390 px.
- HUD: era clock 「7/15」 (+ 「이번 시대 마지막 턴!」), life-progress strip, laps, race place, `chanceBuff` and `club` tags.
- Cut-ins: `planCutins` → ONE `eraTransition` group (anchor always; boundary) with the batch's per-character `eraChanged` (cutin
  false) + their money / stat / log follow-ups folded in (`entrants`, `eraId`, `eraName`); the batch's newsFlash joins its studio.
  game2d: studio (MCs) = the transition cut-in (no second event cut-in), else an era cut-in (cast = entrants, chips ⏳ n턴 · 🗺️ n칸);
  banner 「모두 함께 ○○ 시대로!」. Policy: `eraTransition` big + `involvesMe` for everyone; `isPaydayGroup` (landed salary) → banner
  unless mine and `delta ≥ PAYDAY_BIG` 300; `isPassSkip` (promptResolved passTile passed/left) + `chanceBuff` (lone → banner, else
  `g.buffs` chips) are banners; `pass` in `MINOR_TILE_TYPES`. Prompt looks: passTile (good · shop scene), club (school), allIn
  (casino). passTile options = the generic option list + `passOptionExtras` badges (cut-in and decision sheet); `allIn` (10 number options)
  = a 5 × 2 number pad (`submapArt.allInOptionsHtml`, via `submapOptionsHtml`); reversal `allIn` / `retire` options use the generic
  submap cards, results allInWin / allInLose (big) / retire. Floats: `moved` notes, 💵 용돈날 (`salary.pocket`), buffs.
- Admin: 「시대 길이(턴)」 rows with 「🗺️ n칸 순환」 per era (`lapSize`), 「🏁 노년 길이(칸)」 (`finalLength`) instead of senior turns in race modes
  (senior turns not sent); length estimate = `shared/pace.js` `lengthEstimate`. Result rows name 골인 보너스 only when there was a goal prize.

## Blue / red cards — server
Tests: `test/cards-bluered.test.js`.
- Data: every `cards.json` card has `color` blue | red; kinds `instant` / `sabotage` / `passive` (red; passive = auto one-shot) +
  `held` / `merit` / `status` (blue). `handLimit` 6. Held `marriage_luck` 단짝운◎ (`affectionBonus` 5, `hold.until: 'married'`),
  `popular` 인기 폭발◎ (`starChance` 0.5 / `match` / `dateGain` 2, until married), requirement cards `research` 🔬 / `charisma` 🎤 /
  `tongue` 👅 / `iron_body` 🦾 (`effect.requirement`), `health_charm` 🧿 (`noInjury`), `salary_charm` 💴 (`salaryBonus` 0.1), `merit` 🏅
  (weight 0), red `big_roll` [6,10] / `small_roll` [1,5] (`effect.range`), `exact_roll` (`exact`), `payday_rush` (`rush: 'salary'`),
  status `injury` 🤕 (color blue, price / weight 0). The 31st card is the red `remodel_ticket` 리모델링 쿠폰 (`docs/CONTENT.md` §7).
- `cards.js`: `CARD_COLORS`, `CARD_KINDS`, `PLAYABLE_KINDS`, `REQUIREMENT_CARDS`, `ROLL_CARDS`, `cardColor`, `cardCount`, `meritCount`,
  `transferable` (all but status), `discardIndex` (full hand: oldest red → oldest non-requirement blue → oldest requirement card; never
  the injury card; `cardLost {reason: 'discarded'}` + the old `cardGained.discarded`), `loseCard(tx, c, id, reason, {count, all})`,
  `dropHeldCards(tx, c, 'married')` (called by family `marry`), `syncInjuryCard` (the 🤕 card mirrors `job.injured`: rollInjury adds it,
  `spinSteps` removes it when the countdown hits 0, `hire` / the `heal` event clear it; `applyAction` silently adds it to old saves),
  `clubCardRoll`, `affectionBonus` / `popularEffect` / `salaryCharmMult` / `injuryProof`, `drawableCards` (weight > 0, no merit /
  status), `rollPlan` / `spinFixed`, `rushDistance(room, c)` (tiles to the next payday on the path; null when the fork / goal comes
  first or no payday is left), `cardBlockReason(room, c, def, data)` (shared by useCard, simulators, CPU). `cardGained` gains `color`
  and sources `club | graduation | job | status | start`; new event `cardLost {charId, cardId, uid, reason: married|healed|discarded|
  merit|used}` (EVENT_TYPES; chip, never a line; `used` = a 로또 복권 / 쿠지 응모권 spent in an era-opening draw, emitted right
  after its `lottoDraw`). Trades / gifts refuse the injury card (409); blue cards trade / gift like any card.
- useCard: blue / merit / status → 409; `exact_roll` needs `value` 1..10 (digit string OK; route passes `body.value`) → 400; roulette
  cards push spin mods `{kind: 'range', min, max}` / `{kind: 'exact', value}` / `{kind: 'rush'}`; a card-fixed spin refunds side bets
  already placed on the turn and refuses new ones (409). doSpin: exact = the number (no draw, no aim, no taxi / noise second roll),
  range = `rng.int(lo, hi)` (skill rooms: the aimed result clamped; a second roll stays in range), rush = `walk(…, {rush})` straight to
  the payday (no military halving, 찬스 광장 not paused), `spun.rush` / `moved.rush`, log notes.
- Held effects: 단짝운◎ via family `gainAffection(tx, c, gain, {set})` (every affection gain incl. the starting one; date options show
  the card bonuses in `gain`), 인기 폭발◎ `popularize` (meet prompt / 소개팅 candidates: ★+1 chance for non-school candidates, one
  찰떡궁합 guaranteed), 월급 부적 in `salaryAmount`, 건강기원 부적 cancels an injury roll (log only; the one-shot 🧧 amulet stays).
- Requirement cards (mandatory): `jobs.json requires.cards` (doctor / researcher research, politician / idol charisma, chef tongue,
  baseball / soccer / fighter iron_body) checked by `meetsRequirements` (hiring, job tile / 찬스 광장 job change), national_mc
  `unlock.cards`; `missingJobCards`, `jobCardRequirements`. Sources: graduation (`growth.grantSkillCard`: best stat →
  `balance.cardSources.statCards`, next best when held), adult-mode graduates at the start (source 'start'), clubs (`clubs.options[].card`
  + `clubs.cardChance` join 0.5 / train 0.35), events (`card` + `conditions.lacksCard`), card tiles / shop / 찬스 광장 buy (weight 3).
  Offer weight +`offerWeight.card` 2 for (eligible) card jobs.
- Merit: `rankUp.merit` (doctor 1, politician 2, idol 1, actor 1, office_worker 1) — `tryRankUp` returns `'noMerit'` without enough 🏅
  cards, consumes them on success (`cardLost merit`); jobTile `promotion` is `disabled` + `merit` / `merits` fields then (default = first
  enabled option). Earned only at those jobs (`balance.jobs.merit`: paydayChance 0.2, overtimeChance 0.35, +1 on a passed promotion exam
  below max rank; bonus off) and from events (`project_win` for merit jobs, `crisis_save` any job).
- Events.json: `conditions.injured`, `conditions.lacksCard`, `heal: true` (`rehab`).
  `/api/meta.balance` adds `cardSources` and `merit`.
- CPU (strong heuristic = `level: 'hard'`; the real CPUs play a random red card by personality chance): `cardValue(data, c, id, room?)` values blue cards (`blueWorth`: wanted requirement card 130 while jobless, 부적 by injury risk,
  월급 부적 by salary, romance cards while unmarried, merit for merit jobs); `jobDeficit` +2 per missing requirement card; plays only
  red cards (`cardBlockReason`); `rollCardChoice` = expected landing worth (tile + 찬스 광장 + aimSpeed × progress, losses ×
  lossAversion) of 딱 그 칸 (best number) / 큰 수 / 작은 수 / 월급날 직행 vs the plain roulette (skill rooms: its aim), thresholds 40 /
  20 / 30; trade answers use the discard slot of `discardIndex`.
- `scripts/simulate.js` prints the block 「파랑/빨강 카드」.

## Blue / red cards — client
- Tests: `test/client-bluered.test.js`.
- Pure `public/js/shared/cards.js`: `CARD_COLORS` blue 「보유」 / red 「사용」 / status 「부상」; `CARD_KINDS` instant · sabotage · passive (red,
  passive = 「자동」) · held · merit (blue) · status (grey) with `colorId`. `cardInfo` adds `color` (`cardColor`: kind status always
  status — the server sends the injury card `color: 'blue'`), `tag` (`cardTag`), `auto`, `needsValue` (딱 그 칸), `rush` (월급날
  직행); `DEFAULT_CARDS` knows every new id (fallback names / icons); `DEFAULT_HAND_LIMIT` 6. `cardKindLabel`, `cardEffectText`
  (보유 효과 · `hold.until` / 사용 효과 / 자동 / 부상 / 공적 text for the sheet). Hand: `sortHand` (status → held → merit → instant →
  sabotage → auto), `handStacks` (🏅 merit cards of one id → one entry `{count, uids}`), `heldCards` (side-list icon row),
  `meritCount`, `statusCards`, `hasCard`. `cardPlayability` → `{playable, reason, needsTarget, needsValue, kind, color}`: blue /
  merit / status / auto never; 월급날 직행 refused when `paydayAhead` is false (= `nextHaltTile` — the next
  salary / stop / goal on the path: route track → rejoin → ring (wraps), the final race stops at the goal — is not a payday, the
  server's 409). `useCardBody(char, card, {targetId, value})` → the `useCard` action (`value` 1..10 via `exactValue`).
  `tradableCards` = every card but the status card (blue held + 🏅 merit trade and gift; server deviation); `validateTrade` /
  `validateGift` take `{meta}` and refuse the injury card. Spin mods: `modRange` (`{min, max}` | `range: [a, b]` | `card` /
  `value` big|small), `modExact`; `spinModBadges` + 🔼6–10 / 🔽1–5 / 🎯n / 💨월급날; `rollConstraint(spinMods)` → `{min, max, exact,
  rush, text, short}` (rush > exact > range) for the HUD / skill panel / bets; `spinNote` knows `range` (「🔼 8칸
  (6~10)」), `exact` (「🎯 딱 3칸」), `rush` / `spun.rush` (「💨 월급날 직행 11칸」). `cardLostInfo(e)` / `cardLostChips(events)` (단짝운◎ 소멸 · 🩹 부상 회복 · 🗑️ 버림 ·
  🏅 공적 카드 n장 사용, merged per character + reason + card).
- `public/js/shared/growth.js`: `requirementList(requires, {character, cards})` → `[{text, kind: stat|edu|military|card, id, need,
  ok}]` (card badges 「🔬 연구열심 필요」, names from `meta.cards` else `REQUIREMENT_CARDS`; `ok` null without a character),
  `requirementBadges` = its texts, `meritNeed(character, jobs)` (`rankUp.merit` for the next rank → `{need, have, ok}`),
  `optionExtras(p, o, {jobs, character, cards})` adds `reqs` (the option's own `requires` wins — 찬스 광장 이직; jobTile 승진 option
  `merit` / `merits` → a 🏅 badge), `optionBadgeList(x, extra)` → `[{text, miss, card}]`: the cut-in list and the decision sheet render
  missing requirements red (`.ci-opt-badge.miss` / `.c-badge.miss`, 「✗ 」 prefix), requirement cards blue. Disabled options of the
  generic cut-in list are now disabled buttons (`.ci-opt.off`).
- `ui/cardArt.js`: `cardFrameSvg(kind, color)` (blue double ring, red, sabotage orange-red, status grey with hand-clipped diagonal
  stripes — no SVG ids), `cardHtml(card, {count})` → classes `k-<kind> c-<color>` (+ `stacked`), corner `.cf-tag t-<color>` 보유 / 사용
  / 자동 (`cf-auto`) / 부상, `.cf-stack` 「×n」; `cardChipHtml(id, {count})` (detail hand list); shop cards tag 🔵 보유 / 🔴 사용.
- game2d: hand fan = `handStacks` (the status card is not clickable; blue cards open the sheet; red `can` / `dim`), `n/limit` red when full.
  Card sheet: kind line, 🔵 / 🔴 effect box, requirement jobs (「🔑 취업 조건: …」), 🏅 count + next-promotion need, 「사용」 only for red
  non-auto cards, sabotage targets, 딱 그 칸 5 × 2 number pad (`data-card-value`, button 「🎯 n칸 가기」) → `useCard {…, value}`. Trade
  dialog lists `tradableCards`. Side rows: 🤕 (job injury turns or the status card), 🔵 held-card icons (`gc-tag held`, requirement
  cards underlined), 🏅×n; detail: colour chips for the hand, 「직업 카드」 row (requirement cards ✓ / ✗ + 「🏅 다음 승진에 공적 n장 ·
  보유 m」). Spin: `.roll-lim` hint, `spinNow` spins plainly (no aim panel) under
  딱 그 칸 / 월급날 직행; skill panel `open/update({limit})` shades out-of-range cells (`.sk-cell.out`) + `.sk-lim` line; bets
  close while the current character has a bet-voiding mod. Floats / toasts: `cardLost` (discard toast for mine), injury card gained, `cardUsed.value`.
- Cut-ins: `cardLost` is a follow-up chip (`g.cards[].reason`) and a lone banner group (`STAGE7_LONE`, `BANNER_TYPES`, merge rank 0,
  tag 🩹 부상 회복 / 카드 소멸 / 🏅 공적 사용 / 🗑️ 카드 버림); `cutinSpecs.js` `gainedChip` (🔵 / 🔴 dot, 🤕 injury card = minus chip),
  `cardLostChips` chips (a lone healed banner skips its own chip), injury `cardGained` / `cardLost` looks, card badges use
  `cardKindLabel` + `c-<color>`. 3D (board3d): `cardLost` pop (animator `ANIMATED_EVENTS`), injury card gained 🤕, 🔼 / 🔽 / 🎯 / 💨 pops on
  `cardUsed`, `spun` subtitle 「· 🔼 6~10」, rush banner 「💨 ○○, 월급날로 직행!」, name-tag badges via `spinModBadges`.
- CSS `public/css/cards.css`.

## Chiikawa conversion (CH-1) — server
Tests: `test/chiikawa-server.test.js`. The event types / field names / line-tag ids / MC keys of Stage 8 kept their names (`married`,
`childBorn` …); texts, looks and rules changed.
- Data (`loadData` / `gameData().roster|props|npcs|pets`, `/api/meta.roster|props|npcs|pets`; `/api/meta.avatars` stays, LEGACY):
  `roster.json` (8 fixed ids chiikawa hachiware usagi momonga kurimanju rakko shisa pochette, `default` chiikawa, `canvas`, `earTypes`;
  `{id, name, icon, colors {body, line, blush, accent, extra?}, ears, size 0.8–1.25, traits (display only), desc, promptDesc, anchors
  {head, face, neck, handL, handR, back}}` in the 1024×1536 canvas — data-driven, an entry can be swapped without code), `props.json`
  (`slots` head face neck hand back; `props [{id, slot, name, icon, choice, color, tintable?, promptDesc}]` = 35 `choice: true` player
  props + growth / job props; `eraProps {era: {slot: prop} | {job: true}}`; `jobProps {jobId: {slot: prop}}` = jobs.json job `props`
  (a test keeps them equal; jobs.json `outfit` is gone)), `npcs.json` (10 단짝 후보 species `{id, name, icon, colors, ears,
  promptDesc}`, 28 gender-free `names`, `traitProps` + `traitPropChance` 0.5), `pets.json` (8 반려동물 species `{id, name, icon,
  colors, size, promptDesc}` — no roster duplicates, 28 `names`, `stages` baby 새끼 / kid 꼬마 / teen 청소년 / adult 어른 + scale).
- Avatar model (`server/game/avatar.js`, pure): `character.avatar = {character, props}` (props = only set slots, in slot order,
  `choice` props of that slot). `sanitizeAvatar(input, data?)`: unknown character → roster default; a legacy human avatar →
  `migrateHumanAvatar` (roster pick = `hash32('look', stableJson(old)) % 8`; `ACCESSORY_PROPS` glasses → round_glasses, sunglasses,
  cap → beanie, ribbon, headband, earrings → necklace, hairpin → flower_pin). `randomLook(seed)` (CPU: seeded character + 0–2
  props in distinct slots; lobby `randomAvatar` delegates), `sanitizeNpcLook` → `{npc, props}`, `sanitizePetLook` → `{pet}`,
  `sanitizeHumanAvatar` (LEGACY). Config `growthOutfits` keeps its key (= growth props on / off, 「성장 소품 값은 true/false여야
  합니다.」); the server never applies growth props (the client's `effectiveLook`).
- Migration `migrateRoomLooks(room, data?)` (idempotent, mutates, true when changed): player avatars (human → roster, the human
  AI `art` dropped), `love.candidates` / `love.partner` / `spouse` → NPC friends (species = hash of id + name + old avatar;
  `species`; accessory → props; `body` dropped), `children` → pets (species by hash, `avatar {pet}`, `species`, `body` dropped),
  `room.schoolMeetPairs[].partner`, an open prompt's `options[].partner` / `context.candidates` (copies of one partner migrate the
  same way). Called by `RoomStore.load` (every saved room; the file is rewritten on the next commit), engine `applyAction` (after the
  clone) and engine `startGame`; lobby add / update / CPU sanitize their input the same way.
- No gender: nothing reads `avatar.body` (a test greps server/game for `bodyOf` / `avatar.body` / 'boy' / 'girl').
  `balance.military {mandatory: false, volunteer: true}` (`growth.militaryMandatory/militaryVolunteer`; a legacy array counts as on
  when non-empty): nobody is drafted, everyone with 체력 ≥ `volunteerMinStr` gets the volunteer prompt (else `exempt`), adult mode
  starts `exempt`; the drafted flow (지금 / 졸업 후, service right after hiring) still works with `mandatory: true` (tested through a
  data override). Partners: `family.makePartner` = species `rng.pick(npcs.species)`, trait / ★ as before, name from `npcs.names`,
  `npcLook` (trait prop with `traitPropChance`) → partnerSpec `{id, name, trait, stars, species, avatar {npc, props}}`. Children →
  pets: `bearChild` = species `rng.pick(pets.species)`, name from `pets.names` → `{id, name, species, trait, talent, stage,
  bornTurn, avatar {pet}, growth, turns}`. CPU heuristics unchanged (they read option fields only).
- Wording (every server label / log / prompt / line): route love 「단짝·반려」 (board routes + tones love label), 💘 새
  친구 / 🏫 고교 첫 친구 (meet prompt titles; log 「…친구가 됐다!」), 💑 같이 놀기 (date; dates 동네 산책 · 도서관 공부 모임 · 등산
  나들이 · 콘서트 관람 · 놀이공원 나들이), 친밀도, 🏡 「같이 살자!」 제안 (options 「🏡 같이 살자!」 / 「💕 조금 더 친하게 지내기」),
  🎉 집들이 파티 · 집들이 선물 · 단짝 동거 (married), 단짝 생활비 (spouse salary log 「💑 단짝 ○○의 생활비」), 🐣 반려동물 입양,
  🎂 입양 파티 (dol), 🎒 펫 훈련 학교, 🏆 펫 경연대회 (우승 / 입상 / 탈락), ⭐ 펫 스타 데뷔 + 💌 펫 광고 수입 (allowance), 천재 펫,
  🐾 반려동물 입양 지원금 (news `birth_bonus`), card `marriage_luck` 단짝운◎, awards 대가족 집사상 🐾 / 천재 펫 집사상 / 단짝·반려
  루트 메달, titles 영원한 솔로 / 고향 지킴이 / 럭키 스타, love-route tile labels, events (친구 소개 · 우정 팔찌 · 반려동물 훈련비 ·
  단짝운), 명절 잔소리 「단짝은 있니?」. Line pools (heart meet school_meet date propose* wedding birth dol child_* allowance
  route_love + era_high / era_senior / holiday_nagging lines) and MC pools (marriage, birth, proposeFail, schoolMeet; mc.json
  marriage vars + `partner`, birth vars + `child`; the MC dogs' `gender` stays, `relation` text has no 남자/여자) rewritten. Scenes:
  married / childBorn → house, dol → park, child exam / job → stage, route love / love tone / love-route events → park.
  `chiikawa-server` greps server/data (keys `_*` and legacy avatars.json skipped) and server/game strings (comments stripped) for 결혼
  신랑 신부 아내 남편 아들 딸 육아 출산 임신 남자 여자 프러포즈 축의금 돌잔치 배우자 맞벌이 호감도 데이트 자녀 연애 연인 영재 소개팅
  청혼 손주 첫사랑 부케 애인 커플 효자 효녀 신혼.
- LEGACY kept as is: avatars.json, `server/assets/partStack|tintMath|postprocess|charArt` + their tests (human avatars), the
  `/api/char-art` routes (keyed by whatever avatar JSON a character has; still off without a Gemini key).
- Scripts: `simulate.js` / `cpu-game.js` give random characters a random roster look.

## Chiikawa conversion (CH-1) — client (3D)
- On the board, the podium and the picker preview a character is a cut-out of its delivered picture (`scene/standees.js`) riding a toy car
  (`vehicle.js`); see `docs/DESIGN.md` §3. The primitive pawn below is only the fallback of a look without art. Tests: `test/client-pawn3d.test.js`,
  `client-pieces3d.test.js`, squash & stretch math in `test/scene.test.js`.
- `scene/pawnParts.js` (pure): a look `{character, props}` → primitive specs from `shared/roster.js` data (`rosterEntry`, `FEATURES_3D`,
  `PROP_BUILDERS` for every props.json id — a test checks that; unknown ids → `SLOT_FALLBACK`; `propColor`: `tintable` → the character's accent).
  `scene/pawn.js` `buildPawnGeometry(look, defs)` = one merged vertex-coloured geometry (1 draw call, LRU of 48 looks); ≤ 2,000 triangles per
  look (tested). Do not add new shapes here: a new character or prop needs a picture.
- LEGACY: `scene/pawnHuman.js` = the old human paper-doll pawn, kept for the legacy avatar tests.
- Growth props are not applied in 3D: pieces draw `c.avatar` of game2d's display room (= `effectiveLook`).
- Squash & stretch (pure, `scene/math.js`, volume-preserving, pivot at the feet): `hopPose`, `landPose`, `bobPose`, `breathePose`; tv quality /
  prefers-reduced-motion → no breathing / settle.
- `scene/pawnPreview.js` (picker): `createPawnPreview(canvas, {meta, size})` → `set(look)`, `play('hop' | 'cheer')`, `dispose()`; `previewFrame`
  fits every vertex into the round canvas. `scene/podium3d.js` `createPodium3D(canvas, {defs, entries, reducedMotion})`, ≤ 34 draw calls.

## Chiikawa conversion (CH-1) — client (2D)
- Tests: `test/client-chara.test.js` (roster / props / looks, raster plug-in, rig timing, sprite / particle math, picker helpers, a wording grep
  over public/), `client-family`, `client-growth`. `test/avatarCustomize.test.js` = LEGACY human avatar contracts (modules kept, not called).
- LEGACY (no longer called by the game): the human 2D avatar paths of Stage 5.5-A/B/C/D — `ui/avatar2d.js` (renderAvatar,
  renderAvatarLayers, portraits), `ui/avatarCompose.js` (paper-doll compositor), `ui/customize.js` (human customizer + preview hook),
  `ui/charArt.js` (AI art slot), `growth.js` `DEFAULT_ERA_OUTFITS` / `eraOutfitTable` / `jobOutfit`. Modules and their tests stay (asset
  tools, old saves); every 2D drawing now goes through `ui/chara.js`.
- Pure `public/js/shared/roster.js` (no imports): `/api/meta.roster|props|npcs|pets` first, inline fallbacks mirroring the data
  (`DEFAULT_ROSTER` (anchors incl.), `DEFAULT_PROPS` (`choice`, `color`, `tintable`), `DEFAULT_NPCS`, `DEFAULT_PETS` (+ `size`),
  names, `DEFAULT_PET_STAGES`, `DEFAULT_ERA_PROPS`, `DEFAULT_JOB_PROPS`); `CANVAS` (1024×1536, feet y 1303, x 512), `PROP_SLOTS`
  head face neck hand back. `rosterList/rosterInfo/rosterDefault`, `propSlots`, `propList(meta, slot)` (choosable = `choice: true`),
  `propInfo` ({slot, name, icon, color, tintable, choice}), `npcList/npcInfo`, `petList/petInfo/petStages`, `lookKind` (character |
  npc | pet | legacy), `normalizeLook` (sanitize; legacy human avatar → roster pick by FNV hash of its stable JSON + accessory prop
  via `LEGACY_ACCESSORY_PROPS` — the server's migration is authoritative), `sanitizeProps`, `lookKey`, `randomLook`, `lookName`,
  growth: `eraPropsTable`, `lookEra`, `jobProps(jobId, {jobs, props})` (jobs.json `props` > props.json `jobProps` > default),
  `growthProps`, `effectiveLook(character, {room, jobs, props, job?, meta?})` (playing / finished rooms with `growthOutfits !== false`:
  era props, `job: true` eras → job props; each overrides only the chosen prop of the SAME slot; same object when unchanged).
  `growth.js` `effectiveAvatar` / `displayCharacters(room, {props, jobs, meta, overrides})` delegate to it (game2d's display room:
  `avatar` = effective look, `chosenAvatar` = chosen look; the 3D side reads the same `c.avatar`). `militaryLabel(exempt)` = 「미입대」.
- Renderer `public/js/ui/chara.js` (+ `public/css/chara.css`): the delivered picture of a look (next bullet); without one an SVG drawn in the shared canvas
  coordinates — the fallback described here; never add art by drawing more SVG (Conventions).
  `chibiGeom(anchors)` derives a mochi head (top = anchors.head, chin below anchors.neck), a squat bell body, stubby arm capsules
  (shoulder pivots), feet; eyes on its own face line (`charaAnchors(look)` = the anchors the SVG rig really uses — glasses sit on the
  eyes, hand items on the right paw; raster art uses the roster `anchors`). Ears by `ears` type (nub, cat/fox, rabbit, tall, squirrel,
  bun, otter, lion, pouch, round, lamb, tuft, frog, none) + `FEATURES` per id with ear-type fallbacks + a data entry's own `features`. Pets have
  their own body plans (unknown species = a blob with its icon). Faces: `CHARA_EXPRESSIONS` neutral joy cry (squeezed eyes + tear streams) shock angry
  love sweat shy; eyes open `.ch-eo` / closed `.ch-ec` and mouth `.ch-mc` / open `.ch-mo` (closed / open groups carry
  `display="none"` so SVG-as-image renders right; CSS classes `blink` / `mouth-open` on the svg toggle them). Groups with pivots
  (`data-rig` root / shadow / head / earL / earR / armL / armR / tail / propR, `data-px|py`), CSS idle inner groups (`.ch-idle` breathing,
  `.ch-head-i` sway, `.ch-ear-i` twitch, `.ch-tail-i` wag, `.ch-wings`). Props: a painter for every props.json id (`DRAWN_PROPS`; hand
  items ×1.35 inside the right arm, counter-rotated `propR` so they stay upright; back items behind the body + `BACK_FRONT` straps);
  colour = props.json `color`, `tintable` → the character's `colors.accent`; unknown ids → a generic badge with the prop icon. No SVG
  ids (except raster arm clip paths). Line width scales with the rendered size (`size` px) so 26 px tokens keep a line.
  API: `charaSvg(look, {size, crop: full|fit|bust|face|head|{x,y,w,h}, expression, pose (baked key pose), title, flip, meta, shadow,
  cls})` (`FULL_VIEW` is shared → relative sizes show; rakko > chiikawa > momonga), `renderChara(look, opts)` → `.chara` element
  (`setState({expression, pose})`, `play(action, {times, ms})` → Promise, `talk(ms)`, `stop()`, `ready`; idle anim + blink 2–5 s unless
  `motion: false` / reduced motion), `renderCutinFigure(character, {pose, emotion, name, flip})` (drop-in for the old
  renderAvatarLayers: `setState({pose, emotion})`, `playSprite()` = double jump + sparkles), `preloadChara`, portraits
  `portraitHtml / renderPortrait / hydratePortraits` (drop-in names; SVG is complete on insert, hydrate is a no-op), `charaToken`
  (2D board / admin), `charaImage(subject, {expression, pose, height})` → `{img, feet}` (group photo), `setCharaMeta(meta)` (app /
  admin install `/api/meta`), `rasterParts / rasterPrefix`, `chibiGeom`, `scaledAnchors`.
- Raster contract (plug-in details: "Chiikawa art pipeline (CH-2)"): `assetInfo('<ch-id|npc-species|pet-species>-<part>')` — `base` (full
  figure, replaces the SVG body / head / arms; root squash / hop still apply), `body` + `arms` (cut-out: the arms image twice, clipped to
  the left / right half and rotated around `meta.pivots.armL|armR`), `eyes-closed` / `mouth-open` overlays (blink / talk),
  `expr-<joy|cry|shock|angry|love|sweat>` (`meta.overlay` false = swap the figure, else an overlay), `sheet-<action>` (meta `{grid,
  frames, fps, loop}` → `rig.sheetDef` → the sprite player replaces the rig for that action); props `prop-<id>` (or `_` → `-`) placed
  so `meta.anchor` sits on the slot anchor (scale `H/450 × meta.scale`). Images are `<image>` elements in the same 1024×1536 space.
- Animation `public/js/ui/rig.js`: pure `ACTIONS` (idle talk wave cheer jump cry shock walk; ms, loop), `samplePose(action, t)`
  (per-part {x, y, sx, sy, r}, eyes / mouth; jump = anticipation squash → stretched take-off → airborne arms up → land squash → jelly
  settle; cry = sob shake + heave + arms to the face; shock = startled hop + decaying tremble; volume-preserving `squashStretch`),
  `keyPose`, `restPose`, `mouthOpenAt`, `blinkDelay` (2–5 s), `partTransform` (SVG transform about a pivot), `dampedSine` / `jelly` /
  `shakeOffset` / `shakeKeyframes`, `spriteFrame` / `spriteBgPos` / `spriteDuration` / `sheetDef`, `spawnParticles` (seeded: tears from
  both eyes, sweat, hearts, sparkles, stars, puffs, notes) → `particlesSvg` (CSS-animated `.ch-pt` with `--dx/--dy`), `parallaxOffset`
  / `parallaxLayers(scene, assetUrl, single)` (`bg-<scene>-far|mid|near`). DOM: `createRig(svg)` (one shared rAF ticker; `play`,
  `loop`, `stop`, `destroy`; drops rigs removed from the page; a group's `data-amp` scales its rotations), `createSpritePlayer`, `screenShake` (WAAPI), `attachParallax`,
  `prefersReducedMotion` (reduced → key poses, no loops / particles motion).
- Cut-ins (`cutin2d`): cast slots `.ci-slot.chara-slot` (aspect 0.78, 80 % height; pets × `childScale`) with `renderCutinFigure`;
  poses → rig loops (wave / cheer / cry) or one-shots (jump / shock), emotions → faces + particles (tears / hearts / sweat /
  sparkles); the speaker's mouth flaps while its bubble shows (`talk`), a shock shakes the window (`screenShake`), big wins double-jump;
  layered parallax backgrounds when `bg-<scene>-far|mid|near` exist (`.ci-plx`). Family looks: married / childBorn → scene house, dol →
  park, proposal → park, 🏡 frame for the 집들이 party.
- Lobby picker `public/js/ui/picker.js` (the 「캐릭터 고르기」 stage, DESIGN §6): `openCharaPicker(host, {title, initial, submitLabel, onSave,
  onCancel, meta})` → `{destroy, getAvatar}`; the `.cz-*` dialog shell; 8 roster cards (live idle figures, radiogroup, arrows),
  slot tabs 🎀 머리 · 👓 얼굴 · 🎗️ 목 · 🎈 손 · 🎒 등 (`jinsei.cpSlot`), prop grid (「없음」 + thumbnails of the current character
  with that prop, crop by slot via `propThumbCrop`), 🎲 이 자리만 / 전체 랜덤, live preview (2D rig with 👋 인사 / 🎉 점프 / 🙌 만세 /
  😭 울기 chips, or 3D via `scene/pawnPreview.js`), the name follows the chosen character until typed
  (`autoName`). Saves `{name, avatar: {character, props}}`. Pure helpers `propThumbCrop`, `randomizeSlot`, `autoName`,
  `rosterCardsModel`, `propsSummary`.
- Everything drawn with chara.js: lobby cards (bust), HUD / side list / now-playing / decision sheet / trade dialog / card sheet
  (face), cut-in cast, banners, result ranking / CSS podium / MVP cards, group photo (`charaImage` with baked poses: v → wave,
  만세 / 점프 → cheer, 하트 → love face; `FIGURE_SCALE` 1.0), 2D board tokens (`charaToken`), admin room detail. NPC friends
  (`{npc, props}`) and pets (`{pet}`) use the same renderer (`family.npcLook / petLook / npcCharacter`).
- Family wording in the client: `family.js` `FAMILY_WORDS`, `CHILD_STAGES` 새끼 / 꼬마 / 청소년 / 어른 (pets.json stage names win),
  `childScale(stage, {meta, species})` = stage scale × species size × `PET_SLOT_BOOST` 1.45 (0.5..1), `CHILD_GROW` 입양 파티 (park) /
  펫 훈련 학교 / 펫 경연대회 (stage) / 펫 스타 데뷔 (stage), `PET_CONTEST` 우승 / 입상 / 탈락, `familyIcons` 💞 단짝 / 💕 단짝 후보 + pet
  species icons (🌟 천재 펫), `familySummary` 「💞 단짝 ○○(★3) · 반려동물 n마리」, `familyTagBadge` 💞🐾n🏠; partner view models carry
  `species / speciesName / speciesIcon`. familyArt (새 친구 cards 「💘 친구 하기」, 🏠 단짝 생활비, 친밀도 bar, 「같이 살자!」 /
  「조금 더 친해지기」, side detail 단짝 후보 / 단짝 / 반려동물), cutinMap tags + fallback texts, cutin2d chips (집들이 선물, 🐣 입양, 펫 광고
  수입, 단짝 생활비), game2d floats / toasts / result family line, cards.js 단짝운◎, cutinPolicy route desc,
  admin 「성장 소품」. `client-chara` greps public/ (legacy avatar modules and scene/ excepted) for 결혼 자녀 출산 육아 프러포즈 배우자
  맞벌이 축의금 돌잔치 돌잡이 신랑 신부 남편 아내 아들 남자 여자 임신.

## Chiikawa art pipeline (CH-2)
Hand-delivered Chiikawa-style art (the user's local Gemini skill; the API stays OFF here) → `node scripts/import-assets.js
--dir <folder>` → placed / split / keyed parts in the manifest → the chara.js raster plug-in. **No request is open: everything has been
delivered** (which file name goes where:
`docs/DESIGN.md` §9). The older request files stay for their prompts (gen-chara-manifest reads them). The delivered Kurimanju base has closed
eyes, so it has no eyes-closed picture. Tests: `test/chara-pipeline.test.js`, `test/faces-guide.test.js`, `test/last-guide.test.js`.
- Manifest (`node scripts/gen-chara-manifest.js [--dry-run]`, idempotent upsert; reads roster / npcs / pets / props.json and the
  request JSONs for prompts + refs; keeps status / accepted / output and every importer-measured meta field): kind **`chara`**
  (meta `{character|npc|pet: data id, part}`; `ch-<roster id>-{base, body, arms, eyes-closed, mouth-open, expr-joy, expr-cry,
  expr-shock, expr-angry, expr-love, expr-sweat, sheet-jump}` ×8 (body / arms / sheet-jump are not requested: nothing waits for them), `npc-<species>-base` ×10, `pet-<species>-base` ×8 → `chara/<ch|npc|pet>/<slug>/<part>.webp`), kind
  **`prop`** (meta `{prop, slot}`; `prop-<props.json id>` ×70 → `chara/props/<slug>.webp`), and kind `mc` overlays
  `mc-<dog>-eyes-closed|mouth-open` (meta `{mc, part, base: mc-<dog>-neutral}`, `mc/<dog>/<part>.png`). Ids use `-` for data ids
  with `_` (`npc-bear-cub-base`, `pet-guinea-pig-base`, `prop-chef-hat`); the renderer looks both spellings up. Validation
  (`manifest.js`): chara = exactly one owner field + `CHARA_ITEM_PARTS_RE` part (+ `rect` / `grid` shapes), prop = `PROP_ITEM_SLOTS`
  slot, mc = exactly one of expression / pose / part. `studio.upload` refuses kind chara (placement is import-only); new
  `studio.publish(id, png, {meta, from})` (accepted `source: 'import'`, meta merged, `bytes`) and `studio.patchMeta(id, patch)`.
  The `bg-*` / `mc-*` ids stay — new art simply re-accepts them.
- Names (`server/assets/charaIds.js`, pure): `<id>.png` beats `<id>_original.jpg`; `<id>-2.png` = a second take, used only with
  `--take 2` (all) / `--take <id>=2[,…]` or when take 1 is missing (the `-<n>` suffix splits off only when the rest is a known id).
  Aliases: `ch-<c>-<joy|cry|shock|…>` → `ch-<c>-expr-<e>`, `ch-<c>-noarms` → `ch-<c>-body`, `ch-<c>-jump` → `ch-<c>-sheet-jump`,
  `npc-friend-<s>` / `npc-<s>` → `npc-<s>-base`, `pet-<s>` → `pet-<s>-base`, `bg-ch-<scene>` → `bg-<scene>`, `prop-hat-chef` →
  `prop-chef-hat` (slot word first → last), `_` → `-`; `--only` / `--take` accept delivered names too. After a successful import
  every file of that id (all takes + originals) leaves the inbox unless `--keep`. Import order = `importRank` (chiikawa base → other
  bases → bodies → overlays → sheets → MC neutral → MC overlays → props → the rest). The run ends with the bytes added.
- Image steps (`server/assets/charaPipeline.js`): `keyBackdrop` = corner-sampled backdrop (measured G 26–65, never #FF00FF),
  distance + magenta-hue ramp, but only on pixels flood-filled from the border (outlined interiors — a purple bow tie, blush — stay
  opaque); enclosed holes cleared by distance; specks < 30 px dropped (shock lines / tear drops survive). **Placement**: ONE
  transform per reference family, normalised by the image height (`familyFrom` → `{unit, cx, feet}`): the accepted
  `ch-chiikawa-base` maps its figure head-top → y 420 … feet → y 1303, feet-band centre → x 512; every image drawn with it as the
  reference (other bases, npc / pet bases) uses that scale, and a family's edits use their base's applied transform
  (`meta.placement`). Per image only a translation correction when its own feet / centre deviate > 2 % / 3 % of the image height
  (logged 「⚠️ 발 위치 보정」). Edits are also
  registered ±4 px (`registerEdit`, logged). Stored at **`CHARA_RES` 0.75** (768×1152 logical canvas ≈ the sources' own figure size;
  measured decode of an uncropped canvas 8.5 / 14–17 / 26 ms at 0.5 / 0.75 / 1.0) and **cropped to content** with `meta.rect`
  [x, y, w, h] in logical units (base ≈ 23 KB, eyes overlay 1 KB); the placed base is cached losslessly in `DATA_DIR/chara-src/`
  for edits delivered later (else the published WebP is used).
- **Redrawn characters (2026-12, user decision: pictures are drawn by Gemini / GPT from the user's own reference pictures, never
  by us — no hand-drawn SVG / 3D characters, scenes or objects)**: requests `characters-redo.md`
  (bases) + `characters-faces.md` (one 3×3 sheet of nine expressions per character, `scripts/gen-faces-guide.js`), all delivered 2026-12-25. `ch-*-base` files are placed by their OWN drawing (`ownFamily`: head top between the
  ears → y 420, feet → y 1303, face middle = halfway between the eyes → x 512, smaller only when ears / tail would leave the full
  view); npc / pet bases keep chiikawa's family
  scale. A base that is a different drawing than the published one (`differentDrawing`, > 6 % of the area) resets the parts cut from
  the old one (`PARTS_OF_BASE` → `studio.resetItem`: status todo, file removed), the same drawing keeps them. `measureAnchors`:
  sleepy eyes count and blush hatches don't (`eyeKind` narrow | disc), a mane isn't the head (face size from the eye distance,
  `FACE_RATIO`), plus `mouth` and `line` (ink colour). Portrait crops grow upwards for tall ears (`cropBox(…, artTop)`).
  A big tail makes the stored figure small → base `meta.zoom` (≤ 1.2): `rasterParts` scales every part's geometry about the feet
  (`zoomedInfo`). `server/assets/chara-overrides.json` = hand-written measurements / placement for single drawings, keyed by the source
  file's sha256 (16 hex): covered hands (Rakko's cape), brows touching the eyes (Shisa), the armoured Pochette (a person: 갑옷씨 with
  the pink bear pochette — not the former lavender creature). `cleanRim` removes the magenta cast of edges without an outline.
- **Pictures with several drawings** (`sheetRole`, `server/assets/sheetSlice.js` `sliceGrid` = whole connected shapes per cell):
  `ch-<c>-faces.png` (3×3, order `CELLS` in `scripts/gen-faces-guide.js`) → `importFaces`: cell 1 is the base figure again (one scale
  for the sheet, laid over the placed base), every other cell is diffed against cell 1 (`extractOverlay` `thr` 18 / `strong` 34 soft
  glows, `rim` drops outline jitter, `strokes` takes a touched pen stroke whole) → eyes-closed / mouth-open / expr-* overlays; moved or
  `erased` arms → full swap (`meta.overlay: false`; blink / talk skipped then). `props-<n>.png` (`SHEETS` in
  `scripts/gen-props-guide.js`: 70 props in 8 pictures) →
  `importProps` → one `prop-<id>` per cell. `keyBackdrop` un-mixes the soft edge of dark lines (no saw-tooth, no magenta cast).
  Same idea for `mc-<dog>-base|faces|poses`, `friends-<n>`, `pets-<n>`, `board-<n>`, `icons-<n>`, `yokai-<n>` (`SHEETS` of the matching
  `scripts/gen-*-guide.js`) and `scenes-<n>` (nine 16:9 backgrounds between magenta bars). Changing a cell order means a new request file.
- **Props next to drawn characters**: a delivered prop picture is put in the place of the drawn (SVG) version of that prop
  (`chara.js` `propBox` + pure `shared/svgBounds.js`: width-matched head / face / neck, area-matched hand / back); until it exists
  the SVG prop is drawn with the picture's own pen (base `meta.line` + `meta.lineWidth` = `outlineWidth`).
- Derived parts: `-noarms` → `-body` (placed) + **`-arms`** = base − body (alpha / colour > 64, opened, the largest component per
  side, only pixels OUTSIDE the arm-less body — at rest the body outline shows as a thin crease, raised arms never drag a white
  junction patch over the outline) with `meta.pivots` (centre of each arm's contact with the body) and `meta.hands` (80 % to the
  tip; also written into the base's `meta.anchors.handL|R`). Base meta: `anchors {head (head top between the ears), face (eye line),
  neck (chin), handL, handR, back}`, `eyes`, `headBox`, `headWidth`, `bbox`, `placement`, `source`. **Overlays** (eyes-closed,
  mouth-open, expr-*): placed + registered edit − base inside the face box (expressions: wider — 240 above the figure for shock
  lines, down to 45 % of chin→feet for tears), opened, specks dropped, dilated 4, holes filled → the edit's own pixels (they cover
  the old eyes / mouth), `meta.overlay: true`; an expression that changed more than 2 500 px (at 0.75) or 25 % of its face change
  outside the box (arms moved) is a full swap (`meta.overlay: false`).
  **Sheets** (`sheet-<action>`, 2×2): keyed, sliced, ONE scale = base head width ÷ median frame head width (`headSpan`: widest run
  through the centre column in the top half — the body squashes, the head doesn't), feet on y 1303, feet centre on x 512, every
  cell the same crop of the canvas → meta `{res: 0.5, rect, grid: [2, 2], frames: 4, loop, seq, frameMs}` (jump: seq 0 1 2 1 3 /
  180 150 190 100 230 ms = in step with the rig hop) + `heads` (per-frame head offset from the base's head). **Props**: white →
  alpha (border flood fill), trimmed, ≤ 384 px, `meta.anchor` = slot attach point (head [0.5, 0.84] of the box: a hat sinks into
  the head; face centre; neck top; hand [0.5, 0.62]; back centre) and `meta.scale` = slot width (H units: head 0.78, face 0.66,
  neck 0.5, hand 0.36, back 0.72) × 450 ÷ width. **Backgrounds** keep the old path (cover 1920×1080, upscaled from 1376×768).
  **MC**: keyed the same way and fit into the item size;
  `mc-<dog>-eyes-closed|mouth-open` = overlays of the published neutral (box = top 80 % of the figure) with `meta.rect` in the
  1024² square + `meta.size`.
- Renderer plug-in (`public/js/ui/chara.js`, SVG fallback unchanged): `rasterParts` also returns the art's `anchors / eyes / headBox
  / bbox` and looks ids up with `_` → `-`; `rasterGeom` = chibiGeom of the art anchors with the measured head half-width / centre and
  eye spacing → props, crops (face / bust / fit / head) and particles follow the drawing; pets crop to `meta.bbox`. `imgOf` places
  each part at `meta.rect` (`preserveAspectRatio="none"`). Draw order body → expression overlay → blink / talk overlays → arms; blink
  / talk overlays only on the neutral face. The hand item rides in the right arm's rig group (counter-rotated `propR`, at the art's
  hand anchor). Sheets with `rect` play INSIDE the svg right after `.ch-raster` (`createSpritePlayer(host, sheet, {mount, after,
  onFrame})`, a nested `<svg>` whose viewBox walks the cells; `.chara.sheet-on .ch-raster` hidden; head / neck / face / back props
  follow `heads[i]`, hand items hide) while the rig keeps the root hop (`rig.play(action, {squash: 0.2})` — the drawn frames carry
  the squash); a redraw stops a playing sheet; `spriteFrame` / `spriteDuration` / `sheetDef` know `seq` / `frameMs` / `rect` /
  `size` / `heads`. `charaImage` (group photo) composes raster art on a canvas in the FULL_VIEW box (props behind / in front as
  vector-only SVG layers via `charaSvg({only: 'back'|'front'|'hand'})`, raster props via `rasterPropBoxes`, arms + hand item rotated
  by the pose's key pose) → the PNG export never taints. `preloadChara` warms every part.
- MC (`public/js/ui/mc.js`): `mcOverlays(id)` (`findAsset({kind:'mc', mc, part})`), `overlayStyle` (percent box + a transform-origin
  on the art's bottom centre so overlays breathe with it), `mcTalkMs(line)`; `renderMc` adds `.mc-ov` images only on the neutral
  art (`can-blink` / `can-talk`), blinks every 2–5 s (`.mc.blink`), `el.talk(ms)` flaps `.mc.mouth-open` with the rig's talk beat,
  `el.hush()`; `booth.say` flaps for `mcTalkMs(line)` and hushes the other dog; no overlays / reduced motion → the old behaviour.
- Import a delivered zip: unzip into its own folder (e.g. `assets-inbox/<batch>/`), `node scripts/import-assets.js --dir
  assets-inbox/<batch> --dry-run` (mapping, takes, replacements), then without `--dry-run` (add `--take <id>=2` for a preferred
  second take, `--keep` to leave the files). Bases must come first (same run or earlier); an edit without its base fails with
  「기본 그림(…)을 먼저 가져와야 해요」. Re-importing a base warns that its body / overlays / sheet need re-import too. Then
  `npm test` and a look in the game (`?debug=1`, cut-ins via `window.__cutin.show(spec)`).
- Tile icons (`scripts/gen-world-manifest.js`): `icon-<type>` (kind icon, meta `{tile: type}` or a grade `{tile: 'star:3'}`) → `icons/<type>.webp`;
  houses: kind `house` (meta `{house}`, `house-<slug>`), both delivered. The board asks `scene/tileIcons.js` `findTileIcon(type, {glyph, world,
  find})`: the graded picture, the type's own icon, then a borrowed older one (`ICON_ASSET_TILE`); none accepted → the glyph.

## World setting (치이카와 모드 / 현실 모드) — server
Tests: `test/cworld.test.js`.
- Room config `world: 'chiikawa' | 'real'` (`config.js` `WORLDS`, 400 「세계는 치이카와 모드(chiikawa) 또는 현실 모드(real) 중 하나여야
  합니다.」): `defaultRoomConfig()` / `validateRoomConfig({})` = **'chiikawa'** (new rooms); inside the engine a missing / unknown
  `config.world` = **'real'** (`worldOf`) → old saves, `makeRoom` engine tests and every pre-world fixture play today's content.
  Admin create form 「세계」 select (always sent) + hint, room detail 「세계」 line (`worldText`), `adminSummary.world`; the lobby shows
  it on its own world line (`#lobby-world`). Only the CONTENT differs (rules, roster looks, family rules are shared).
- Data: the data files ARE the real world. The Chiikawa world = overlay `server/data/worlds/chiikawa.json` `{<dataName>: patch}`
  (loader: `loadData('worlds/<id>')` — one sub-folder allowed — `getWorldOverlays()` = `{chiikawa}`). Pure module
  `public/js/shared/world.js` (no imports; `server/game/world.js` = `export *` + `dataForWorld(world, data?)` / `roomData(room,
  data?)`): `WORLDS`, `DEFAULT_WORLD`, `ENGINE_WORLD` 'real', `WORLD_INFO` [{id, name, icon, desc}], `worldOf`, `worldInfo`,
  `worldLabel`, `applyPatch(base, patch)` (an array of `{id}` objects patched by `{replace: {id: fields}, add: [entries], remove:
  [ids]}` — replace shallow-merges, a null field deletes, add of an existing id replaces it; order remove → replace → add; plain
  objects deep-merge, arrays / scalars replace, `null` deletes a key, `_` keys are comments; unchanged subtrees are shared),
  `patchProblems(base, patch)` (unknown replace / remove ids, duplicate adds — the shipped overlay has none, tested),
  `worldData(data, world, overlays)` (real → `data` itself; else memoized per (data object, world, overlays), deep-frozen; a merged
  object is resolved from its base, never patched twice), `dataWorld(data)`. `gameData()` is now cached (one frozen object, the
  memo key) and adds `hunts`.
- Resolution: engine `makeCtx` (applyAction / startGame / migrateLoopBoard / result actions), `endGame`, `result.computeRanking` /
  `applyResult`, every exported `cpu.js` entry point (`data = roomData(room, data)`), `scripts/*` — so all engine code reads the
  world's jobs, items, cards, events, news, pools, lines, numbers without per-call checks; a test's `ctx.data` override is respected
  (and gets the overlay in a Chiikawa room). `jobs.jobDef` falls back to the real-world job for an id missing in the world (old save).
  presentation reads treasure / house / monster names from `data` (no `getTreasures()` defaults left in the MC paths).
- `/api/meta` = the real meta + `worlds` (WORLD_INFO) + `worldOverlays` ({chiikawa: the overlay as stored}) + `hunts` + `balance.
  lottoMode | kuji | weed`; `/admin/api/meta` + `worlds`. The client resolves `worldData(meta, room.config.world, meta.worldOverlays)`
  (the overlay's `lines.mc` pools land on `meta.lines.mc`; the real meta keeps them under `meta.mc.lines`).
- 치이카와 jobs (overlay `jobs`: remove the 21 human jobs, add 12 + 4 hidden; landlord / mountain_spirit kept; `partTime` 「갑옷씨네
  노동」 🪖 노동 견습 / 반장 / 대장, scene workshop): weeder 풀뽑기 일꾼 (weed ≥ 1, `salaryPerWeedLevel` 0.1, `paydayWeedExam`), hunter
  토벌대 (str 4 + iron_body, merit from rank 3 = `rankUp.meritFrom`, `paydayPatrol` small_chimera, injury 0.12), ramen 「郎」 (str 3 +
  tongue), workshop 갑옷씨 공방 (int 4, merit for 공방장), bookstore 고서점 (int 5 + research), busker 길거리 가수 (charm 4 + charisma,
  merit for the top), pancake, photographer, sento, delivery, fisher, cafe (salaries ≈ 25–55 → 90–170); hidden legend_hunter
  (hunts ≥ 8 & str ≥ 8, patrols too), weed_sage (weed = 5), ramen_owner (max rank ramen & net worth ≥ 1500), armor_san (max rank
  workshop & int ≥ 8). `jobs.js`: `requires.weed` / `requires.hunts`, `unlock.weed` / `unlock.hunts`, `meritNeeded(def, toRank)`,
  news `jobSalaryMult {jobId}`, `PAYDAY_HOOKS` (hunt.js registers the payday patrol / 검정: a patrol win = hunts +1 (log only), a
  payday 검정 pass = `weedResult {action: 'exam', payday: true}`, a fail = tries +1). props.json `jobProps` holds both worlds' jobs
  (tested); `pledge` = busker in the overlay; CPU `dreamJobs` per personality from the world's list; clubs `jobs` re-pointed.
- 토벌 (`server/game/hunt.js`; tile `hunt` ⚔️ in base `board.json.tileTypes`, only the overlay pools have it, most on the
  career route; never kids eras / the final race): prompt `hunt` (resultCutin 'auto') — a 요괴 drawn
  when it opens (hunts.json `monsters`: nine 요괴 with powers 1–4, weighted by era, power 4 only in middle_age; `docs/CONTENT.md` §11; the ids
  `small_chimera / chimera / big_chimera` stay with weight 0 for old saves), options `fight {chance, reward [lo, hi], monsterId, armor?, sasumata?}` / `run` (default); context {monsterId,
  monster {id, name, icon, power}, chance, reward, armor, sasumata, era}. chance = base[power−1] (0.85 / 0.65 / 0.45 / 0.28) + 0.03
  × 체력 + 0.015 × 운 (+0.1 사스마타 item `huntBonus`, +0.04 × rank for hunter jobs) ∈ [0.05, 0.95]; reward × eraScale (young 1,
  middle_age 1.4) × news `huntRewardMult` × CPU income handicap. Win → `huntResult {charId, monsterId, chance, armor, sasumata,
  success: true, amount, injured: 0, hunts}` then moneyChanged `hunt`, hunts +1, 체력 +1 at 30 %, a merit card at 35 % for 토벌대.
  Lose → loss int(20..50) × eraScale (갑옷 `huntArmor` halves; 실손 보험 / 액땜 via applyLoss — `amount` = the actual loss) and,
  with a job and no armor, an injury at 0.6 × news `huntInjuryMult` (건강기원 부적 / 건강 부적 prevent; `huntResult.injured` = turns
  + the 🤕 status card, no separate `injured` event). Run → `promptResolved {kind: 'hunt', result: 'run', monsterId}` (cutin false,
  tag hunt_run). Records `huntPrompts / huntRuns / huntLosses`; highlights (데카츠요 win 7+, big wins, a painful defeat).
- 풀뽑기 검정 (hunt.js; tile `weed` 🌿: middle / high (kids eras: work + free exams), young / middle_age and the love route):
  `character.weed {level 0..5, tries}` (1 = 5급 … 5 = 1급, `weedGrade`), prompt `weed` options `work {amount}` (default; base 20 ×
  (1 + 0.5 × level) × eraScale (middle 0.5, high 0.6, young 1, middle_age 1.3) × 1.5 for weeder jobs × news `weedMult` × CPU
  handicap; 체력 +1 at 25 %) / `exam {chance, fee, price, level (target), grade}` (fee [5,10,20,30,40] × eraScale, kids eras free;
  disabled at 1급 or when short of cash; chance = base [0.7, 0.55, 0.42, 0.3, 0.2] + 0.025 지력 + 0.02 체력 + 0.01 운 + 0.05 per failed
  try (≤ 0.15) ∈ [0.05, 0.9]). → `weedResult {charId, action: work|exam, level, grade, amount? | success, target, chance, fee?,
  payday?}` (anchor) then moneyChanged `weed` / `weedFee`. `balance.json.weed` (base) holds the knobs.
- 쿠지 (holidays.js `kujiDraw`, `balance.lottoMode` 'numbers' (base) | 'kuji' (overlay)): at the era opening every holder of a
  `lotto` card (🎟️ 쿠지 응모권) draws one ticket (seeded) from `balance.kuji.prizes` (1등 0.02 money 150 + treasure `kuji_plush`
  (overlay add, weight 0, 60–120), 2등 0.06 money 60, 3등 0.15 a random card, 4등 0.27 money 10 + 체력 +1, 꽝 휴지); news `kujiLuck`
  multiplies the chances of `luckRanks` 1–3 (꽝 shrinks; Chiikawa `lotto_fever` 1.25). `lottoDraw {eraId, kuji: true, entries [{charId,
  rank, prize {name, money?, cardId?, treasureId?, stats?}}]}` (no numbers; lines per entry) then moneyChanged `kuji` (CPU handicap),
  statChanged `kuji`, cardGained `{source: 'kuji'}`, treasureFound `{source: 'kuji'}` (`treasures.giveTreasure`). `room.lotto.draws`
  keeps `{eraId, kuji: true, entries, at}`. `kujiExpectedValue(data, {luck})` (money + card at 0.5 × mean price + plush mean) = 14.55
  (17.51 with the fever) < price 20 (tested). Records count kuji money as `luckWin`; highlights for 1등 / 2등.
- Presentation: `EVENT_TYPES` / `CUTIN_TYPES` / `BOUNDARY` / prompts `ANCHOR_TYPES` + huntResult, weedResult; `SCENES` + weed-field
  hunt-forest ramen-shop workshop sento bookstore cafe kuji (tones.json scenes + `sceneFallbacks` park / mountain-trail / kitchen /
  office / house (→ office chain) / office / kitchen / shop); prompt looks hunt (career, shock,
  hunt-forest) / weed (good, joy, weed-field); tags hunt hunt_win hunt_lose hunt_run weed weed_work weed_pass weed_fail (base lines,
  placeholders + `{monster}` `{grade}`); lottoDraw kuji → scene kuji, best = the best won rank. MC situations (base mc.json + pools):
  huntWin (medium, big for a power-4 monster), huntLose (medium), weedPass (medium, big at 1급) — `mcSituationFor` can promote a
  situation to big per event. Awards metrics `hunts`, `weedLevel`; title facts `hunts huntPrompts huntRuns huntOnlyRan weedLevel`.
- Overlay content (real files untouched): items (킥보드 · 고서점 책 꾸러미 (bookstore / photographer / busker +10 %) · 사스마타
  (`huntBonus`) · 포셰트 · 네잎클로버 · 목욕탕 평생 회수권 + new `armor` 갑옷 250 (`huntArmor`) / `guitar` 하치와레표 기타 200 (charm
  +1, busker +10 %)), cards (names / icons / desc; `texts {block | hit | miss | exp | fine}` re-word 사스마타 방어 / 나쁜 녀석 습격 /
  일거리 뺏기 logs — real logs unchanged), treasures (renamed + kuji_plush), events (≈ 40 rewrites + new ones: pancake_party sento_day
  ramen_bowl chimera_flee usagi_yaha rain_umbrella picnic_day island_trip hachiware_song momonga_tantrum kurimanju_cheers rakko_training
  labor_reward weed_job kuji_miss armor_shop_sale shisa_bakery pochette_fashion chimera_reward), money / loss labels, news (renamed +
  chimera_surge / weed_boom / ramen_price; new effect keys huntRewardMult huntInjuryMult weedMult jobSalaryMult eventMult kujiLuck in
  `NEWS_DEFAULTS`), habits labels, `balance.shop.title` 「🛍️ 갑옷씨 상점」, awards (+hunt_king 토벌왕, weed_master
  풀뽑기왕, 60 each), titles (만년 풀뽑기 일꾼, 쿠지 인생, + 사스마타 마스터 hunts ≥ 5, 평화주의자 (≥ 3 hunts, always ran),
  풀뽑기 1급), line pools that named 회사 / 코인 / 로또 … and MC job / lotto (쿠지) pools.
- Props (base props.json, world-independent; the client draws them): sasumata, armor_helmet, guitar, head_towel (choosable),
  weed_basket, ladle, hammer, turner, delivery_box, armor_plate; `shared/roster.js` DEFAULT_PROPS / DEFAULT_JOB_PROPS mirror them.
  Manifest: `monster-<id>` = kind item with `meta.monster` (the item validator takes `meta.item` OR `meta.monster`).
- CPU (`cpu.js`): hard `answerHunt` (EV: chance × (mean reward + pursuit of 전설의 토벌자) − (1 − chance) × (mean loss + injury ≈
  0.6 × salary), cautious margin 20 / bold −10) and `answerWeed` (exam when chance × level value (35 + 120 if the target job needs it
  + 60 for weeders + 50 toward 1급) − fee > the work pay; kids eras → exam); real CPUs: overlay `balance.cpu.prefs.hunt|weed` +
  personality tables (🐢 run 4 : fight 1, work 3 : exam 1; 🔥 fight 4 : run 1, exam 3 : work 1) + `dream` (weed exam toward 풀뽑기
  일꾼, fight toward 토벌대). `jobDeficit` counts missing weed levels / hunts; `tileWorth` hunt 40 / weed 20; shop worth of 사스마타 / 갑옷.
  The handicap covers hunt rewards, weed pay and kuji money (`effectsFor(...).incomeMult`).
- Scripts: `simulate.js --world real|chiikawa` (default real; the header prints the world; block 「세계 설정」: 토벌 visits / fight
  rates per policy / wins per monster / money per visit, 풀뽑기 visits / exam rates / pass rates per grade (검정소) + payday passes /
  final levels, hidden jobs held, the kuji line replaces the lotto line), `cpu-game.js --world` (also `playCpuGame({world})`,
  `targetMatrix({world})`).

## World setting (치이카와 모드 / 현실 모드) — client
Tests: `test/client-world.test.js`, `test/asset-worlds.test.js`.
- World meta: `shared/world.js` `worldMeta(meta, world)` = `worldData(meta, world, meta.worldOverlays)` + the two meta-shape aliases
  (the overlay's `tones` patch also lands on `meta.presentation`, its `lines.mc` pools on `meta.mc.lines`), memoized, frozen; the real
  world / no overlay = `meta` itself; a world meta passed again resolves to itself (and `'real'` back to the base). app.js
  `roomMeta(room)` (lobby label + MC greeting, picker, the game UI's `getMeta`); game2d wraps its `getMeta` once more with the shown
  room (`ui.rawRoom`, so injected / switched rooms resolve too) → cut-ins, banners, result show, 3D board (`meta` at creation), side
  list all read the world's cards / items / jobs / treasures / news / awards / titles / scene labels / MC pools. `window.__game.getMeta`
  (debug). Admin keeps the real admin meta. Fallbacks for ids only the 🐹 world has: `growth.WORLD_JOB_FALLBACK` (16 jobs, `jobInfo`),
  cards.js `DEFAULT_ITEMS.armor / guitar`, submaps.js `WORLD_TREASURE_FALLBACK.kuji_plush`; other `DEFAULT_*` stay real-world.
- Pure `shared/worldPlay.js` (imports growth.js only): `WORLD_TILE_TYPES` (hunt ⚔️ #c0392b / weed 🌿 #6ab04c = board.json, tested),
  `DEFAULT_MONSTERS` / `MONSTER_IDS` / `monsterList` / `monsterInfo` (meta.hunts wins), `monsterArt(id, find)` (its own picture, else the
  delivered stand-in of the same power), `huntsOf`, `isHuntRun` (promptResolved hunt
  run), `huntPrompt(p)` → {monster, fight {chance %, reward, armor, sasumata, badges}, run, danger easy|mid|hard}, `huntOutcome(e)`,
  `isHuntBig` (a power-4 데카츠요 win), `WEED_MAX` / `weedGrade` (0 무자격, 1 = 5급 … 5 = 1급) / `weedLevelOf`, `worldTags(c)` (🌿 n급 when
  level > 0, ⚔️ 토벌 n회 when hunts > 0), `weedPrompt(p)` → {level, grade, maxed, work {amount}, exam {target, grade, chance %, fee,
  free, disabled, reason}}, `weedOutcome(e)`, `isWeedBig` (1급 pass), `isWeedWork`; kuji: `KUJI_RANKS` (1등 🧸 … 꽝 🧻), `kujiWon`,
  `isKujiDraw` (lottoDraw `kuji: true`; the numbered payload stays `cards.js lottoRows`), `isKujiBig` (a 1등), `kujiRankInfo` (「1등 ·
  …」 → label + title), `kujiRows(e, {characters, meta, won})` (best rank first; chips 💰 / 🃏 card name of the world / plush only when
  the title doesn't name it / stat), `kujiSummary`.
- `ui/worldArt.js` (string builders): `monsterArtHtml` (picture, else the emoji on a card), `powerStars`, `huntOptionsHtml` (「⚔️ 싸운다」 chance meter + reward
  range + 🔱 / 🛡️ badges, 「🏃 도망친다」, both worded by the 요괴), `weedOptionsHtml` (`gradeLadderHtml`, work pay, exam meter + fee), `worldOptionsHtml`
  (dispatcher, null for other kinds; used by the cut-in prompt and the decision sheet), `passStampHtml` / `gradeBadgeHtml`, `kujiBoxSvg` /
  `kujiTicketHtml` / `kujiPlushHtml`.
- Cut-ins: cutinMap `WORLD_ANCHORS` huntResult / weedResult (anchors + boundaries), `isHuntRunEvent` → never an anchor, a lone
  (banner) group; a `treasureFound {source: 'kuji'}` folds into its kuji draw (`g.treasure`, no second cut-in); `WORLD_TAGS` 「⚔️ 토벌 ·
  승리 / 패배」「🌿 풀뽑기 검정 · 합격 / 불합격」「🌿 풀뽑기 일하기」「🏃 토벌 · 도망」, lottoDraw 「🎟️ 쿠지 뽑기」 vs 「🎱 전국 로또」;
  fallback texts. Looks and chips (`worldLook`, `worldExtras`, `kujiSpec`) in `cutinSpecs.js`, set pieces (`renderWorld`: the 요괴 `.ci-foe`, stamps,
  kuji tickets) in `cutinPanels.js`. `overlay.dataset.world` = hunt-win | hunt-lose | weed-pass | weed-fail | weed-work | kuji | hunt-prompt |
  weed-prompt (test hook). The prompt spec carries `context` (the 요괴).
- Policy (cutinPolicy): huntResult big only by `isHuntBig`, weedResult by `isWeedBig`, lottoDraw kuji by `isKujiBig` (the numbered lotto
  stays always big; a studio group is big anyway); a kuji draw with one of my tickets is mine (`isOwnGroup`); other players' plain 풀뽑기
  work (`isWeedWorkGroup`) = a banner in every mode (mine: a short cut-in); running away (`isBannerGroup`) = a banner, also mine; merge
  ranks huntResult 6 / weedResult 4.
- game2d: `WORLD_CUTIN_TYPES` (3D cut-in handlers + MC corner); side rows `gc-tag world weed |
  hunts` (`worldTags`), detail facts 「풀뽑기 검정」「토벌」; floats / toasts (cut-ins off or 「끄기」):
  huntResult (⚔️ 토벌! / 💥 패배, 🤕; the injury card toast is skipped after a hunt injury), weedResult (📝 합격 / 불합격, 🌿 +pay; a payday
  검정 pass always toasts), 토벌 run 🏃, kuji (rank float per holder, a toast for my tickets). Requirement badges (`growth.requirementList`)
  know `weed` (「🌿 풀뽑기 n급 필요」) and `hunts` (「⚔️ 토벌 n회 필요」), checked against the character (red ✗ when missing);
  `growth.meritNeed` honours `rankUp.meritFrom` (no 🏅 need below that rank).
- **World art variants** (`node scripts/gen-world-manifest.js [--dry-run]`, idempotent upsert like gen-chara-manifest; tests
  `test/asset-worlds.test.js`): manifest `meta.world` ('chiikawa' | 'real'; `manifest.js` `WORLD_ART_KINDS` card / item / treasure /
  icon only) marks a world's own picture. 🐹 variants `card-<slug>-chiikawa` ×14 (study insider energy taxi pledge insurance amulet lotto
  coupon lawyer cut_line noise tax_audit complaint), `item-<slug>-chiikawa` ×6 (car laptop gym_pass designer_bag lucky_cat
  massage_chair), `treasure-<slug>-chiikawa` ×16 (the renamed objects; the other cards / treasures keep one shared picture) →
  `cards|items|treasures/chiikawa/<slug>.png` (slug = id with `_` → `-`), plus `icon-job-<slug>` for the 16 jobs the overlay adds
  (`icons/jobs/<slug>.png`, no world field) and the tile icons of CH-2. `assets.js` `findAsset({…, world})`: that world's variant, else
  the shared art (no `meta.world`), never another world's variant; without `world` variants are skipped. Callers pass the room's
  world: game2d `artFor` (`worldOf(ui.rawRoom)`; also handed to resultShow / option builders), cutin2d `artFor` (`dataWorld(getMeta())`),
  board3d tile icons (`setBoard(board, {world})` from sync3D, default `dataWorld(meta)`). Prompts = `CHIIKAWA_STYLE` + an English
  object description (`DESC`) + the overlay's emoji, labels name the overlay object, refs `ch-chiikawa-base` (style only); the
  generator refuses a listed id the overlay doesn't change and an added overlay job without a description.

## E2E round 4 fixes (server)
Tests: `test/fixes-e2e4-engine.test.js`, `test/fixes-e2e4-server.test.js`.
- **Bugs / stability**: ① side bets vs 택시 / 층간소음 — see Domain notes (`BET_VOID_MODS`; a played taxi voids + refunds the
  turn's bets, log 「…카드로 두 번 돌려서 이번 훈수 베팅은 무효예요 (판돈 반환)」); every pick's EV ≤ 0 in every mod state is tested by
  exact enumeration. ② RoomStore debounce max wait 2 s (Layout Stage 1). ③ slow SSE consumers dropped past 1.5 MB unsent. ④ `superseded` before a stream is evicted
  (≥ 4 tabs). ⑤ boot robustness: `RoomStore.load` skips saves with malformed players / characters / status (Korean log) and
  normalizes log / config / code; `GameRunner.restore()` wraps every room — a playing room the engine can't run
  (`playingRoomProblem`: no characters / board eras / turn order / config, or migrateLoopBoard throws) is kept but marked broken
  (`runner.brokenReason(id)`, Korean log 「방 …을(를) 복원하지 못해 멈춰 둡니다…」): no timers, `dispatch` / `end` → 409 「이 방은
  저장 파일이 손상돼서 진행할 수 없어요. 관리자가 삭제해 주세요. (…)」, admin `GET /admin/api/rooms[/:id]` rows carry `broken` (reason |
  null), delete works. `start / end / dispatch` go through `#transact`: an unexpected engine error → logged + `{ok: false, status: 500,
  error: '게임을 처리하다 오류가 났어요. 관리자에게 알려 주세요.'}`; the deadline and CPU timer callbacks are try/catch'd (a bug can't
  crash the process from a timer). ⑥ 기초연금 by family average (Domain notes). ⑦ names: `lobby.cleanName` also drops U+034F, U+17B4–
  17B5, U+180B–180F and lone surrogates; variation selectors (U+FE00–FE0F, U+E0100–E01EF) survive only right after a visible base
  character (❤️, 1️⃣, ideographic variants); a name needs at least one visible base character (not whitespace / a mark / a selector)
  → 「️」, 「឵」, 「᠋͏」 … refused. (Client mirror: `format.cleanName`.) ⑧ `studio.upload` decodes the whole
  image inside a try (a truncated PNG passes `metadata()` but fails to decode) → 400 「이미지 파일을 읽을 수 없습니다.」; the app
  error handler answers 413 「요청이 너무 커요.」, other 4xx 「요청 형식이 올바르지 않습니다.」. ⑨ SSE board cache (`boardKey`,
  below). ⑩ 로또 / 쿠지 tickets: `cardLost {reason: 'used'}` per used ticket right after its `lottoDraw` (holidays.js `takeTicket` +
  cards.js `emitLost`, now exported); `gameStarted.laps` = lap per loop era and the final race's length (no nulls; `turns` stays null
  for the final era — no client reads either). ⑪ MC 봄이 「투표 시간은 1분입니다.」 → 「마감 전까지는 투표를 바꿀 수 있습니다.」 /
  「마감 전에 투표해 주세요.」 (time-free; `mvpVoteMs` is 3 min); baby events `doljabi_*` say 「첫 생일 선물 고르기」 (ids kept; the
  CH-1 wording grep now also bans 돌잡이).
- **SSE board cache (item 9)**: the engine sets `room.boardKey` whenever it builds a board (`startGame`, `migrateLoopBoard`; old
  saves get it on their next action) = `view.boardKeyFor(board)` (FNV-1a of the board JSON + its length, base 36; rooms without one
  get the same key computed + WeakMap-cached in `view.boardKeyOf`). `viewFor(room, sid, {board})` always carries `boardKey`
  (null without a board) and leaves `board` out with `board: false`. `roomStore.stateFrame(room, sub)` sends the board only when the
  stream (`sub.boardKey`) has not got that key yet — the first frame of every stream (the SSE route's initial state now goes through
  `store.subscribe(…, {state: true})`), game start, a migration. HTTP responses keep the full board. This halves the
  traffic of a game.
- **Client network contract (public/js/api.js)**: `connectEvents(roomId, handlers)` — `handlers.state` always gets a
  room WITH `board` (the stream's cached board re-attached by the pure `attachBoard(cache, state)`; a frame whose key the cache
  doesn't hold → the room is fetched over HTTP instead); `room.boardKey` is available (board3d can use it as its `setBoard` key).
  `superseded {roomId, reason: 'tabs', max}` → the EventSource is closed for good (no auto-reconnect ping-pong), then
  `handlers.superseded(payload)` + every `onSuperseded(fn)` listener; `sseSuperseded()` = the payload or null (reset by the next
  `connectEvents`). 「다시 연결」 = call `connectEvents` again (app.js `enterRoom`), which supersedes the oldest other tab instead.
- **CPU pacing**: `CPU_DELAY_MS` spin 700 / prompt 700 / trade 800 after the screens have shown the last batch (`shared/pacing.js` `showMs`,
  `runner.shownUntil`, ≤ `MAX_SHOW_MS` 15 s; a person's spin / choice ends the wait).
- **Balance (both worlds; numbers as of that round — the current ones are in `docs/CONTENT.md` §15)**:
  - B1 「모두를 위한 소원」 never counts toward `wishes` (else always choosing it won 39 % of duels). B3 `board.json loop.pass` every 45 / min 1 /
    max 3. B6 chaebol `netWorth` 1200, landlord `houseSwaps` 3.
  - B4 treasures × 0.6 with max ≤ 400: 「remove the treasures and the winner changes」 27.5 → 14.5 % of casual games.
  - B7 line pools ≥ 20 (≤ 30) for the tags that speak most (pass_tile, house, card, job, stat_up, route_choice, club, promotion).
  - B8 생일 파티 답례: `balance.groupGift.thanks {stat: charm, gain: 1, chance: 0.5}` → statChanged reason `thanks` + log 「💝 ○○의 답례 인사! …」;
    the gift option carries `desc`, `price`, `thanks` (`spaces.giftThanks(data)`).
  - B9 kids: the wish prize of 찬스 광장 is 35 × scale (only passing, for the free buff, used to win).

## E2E round 4 fixes — client pages (lobby / picker / result / admin; Fix-B2)
Tests: `test/client-pages.test.js`. The pages were redrawn since (`docs/DESIGN.md` §6); what still holds:
- Touch targets ≥ 40 px on coarse pointers; phones 320 px wide without horizontal scroll; short landscape (≤ 520 px tall) has its own layout.
  Note: a Playwright full-page screenshot drops the `pointer: coarse` emulation of that page — measure touch targets before taking one.
- Lobby: `modeSummary(room, meta)`; the world has its own line `#lobby-world`. A reaction bar that does not fit scrolls and fades
  (`data-more` from `scrollCue`). Superseded stream (≥ 4 tabs of one session): the connection badge becomes 「● 다시 연결」 (`.conn.gone`) →
  `enterRoom` takes the stream back; the watchdog / `online` handler skip a superseded tab.
- Result show: the body scrolls its own content, the MC booth stays below it; ranking rows fold from the 4th place on phones (`.rk-fold`);
  `user-select: none` + `touch-action: manipulation` on the show and the photo dialog. Asset studio caption = `ui/assetText.js`
  `acceptedCaption(acc)`.

## E2E round 4 fixes — in-game client layout (Fix-B1)
Tests: `test/client-cutinFit.test.js` (+ a block in `client-bluered`). The cut-in and the HUD were rebuilt since (`docs/DESIGN.md` §4–5); what
still holds:
- Cut-in fit: `cutinFit.js` plans sizes and zones, cutin2d measures the real page (render, prompt updates, resize, `ResizeObserver`). Last resort
  `bodyCap` → `.cutin.fit-scroll`: the box body scrolls, ▼ and tabs stay on screen. A hidden ghost (`.ci-text-ghost`) reserves the full text, so
  the box never grows while typing.
- Chips: beyond `chipRowCap` they fold into 「+n ▾」; `chipHideOrder` = `minor` chips first, the first chip and `keep` stay.
- The HUD follows the board step by step and stops waiting only for a silent board (`hudModel.hudHoldLeft`, `HUD_HOLD_MS` 12 s). sync3D passes
  `k:${room.boardKey}` as the `setBoard` key (no JSON key per render).
- Shrink-to-fit centring: a `left: 50%` box is capped at half the screen → `left/right + margin-inline: auto + width: fit-content`.
- Side bets close while the spinner has ANY bet-voiding mod: `shared/cards.js` `BET_VOID_MODS` (= the server's, tested) + `betBlockReason(spinMods)`;
  `cardLost {reason: 'used'}` (로또 복권 / 쿠지 응모권 spent in a draw) is `quiet`: folded into its lottoDraw group, never a banner; 답례 =
  `statChanged {reason: 'thanks'}` chip.

## Senior race comeback (노년 역전)
User request: 「노년기때 앞선 시대에서 아이템을 잘 구비해왔으면 역전이 가능한 시나리오가 나오게. 또한 원작의 한방역전섬 같은 것으로 대박
혹은 쪽박이 나올수 있게」. Tests: `test/senior-race.test.js` (server), `test/client-senior.test.js` (client pure parts).
- Server module `server/game/senior.js` (pure; registers prompts island / islandPick / contest / auction and a `FINISH_HOOKS` entry):
  `SENIOR_TILE_TYPES`, `SENIOR_USES`, `seniorCfg`, `inFinalRace`, `seniorItems / itemWithUse / luckyNumbers`, `standing(room, data, c)`
  (visible ranking: `computeRanking(reveal: false)` → {ranks, totals, n, rank, gap}), `recordSeniorStart` (`room.seniorStart {ranks, totals,
  n, turnNo}` at the transition into the final race), `seniorDodge / seniorLoss / seniorPayday`, `islandTiers / tierStake / coverSet /
  retireOffer / islandOptions / enterIsland`, `contestThemes / themeItem / contestChance`, `hammerTable / hammerEv / itemAuctionBase`,
  `resolveSeniorTile`, the race clock `raceRoundsFor / startRaceClock / tickRaceClock`, CPU worth helpers `tilesAhead / seniorUseWorth /
  itemAuctionEv / treasureGuess / seniorShopWorth`. Data `balance.json` `senior {race, island, contest, auction}` (+ chiikawa overlay
  renames), `/api/meta.balance.senior`.
- **Final race board** (`board.js` `buildFinalTrack`, `board.json.finalTrack`): pool mostly contest 5 · auction 3 · star · thrill, plus
  treasure / house / temple / hometown / heart / job / card, ONE `island` 🏝️ at ≈ 60 % (`finalTrack.island.at`, the free
  tile nearest, never next to specials / paydays), 1–2 `reversal` (`reversal {every 30, min 1, max 2}`, not next to the island).
  `submaps.js`: the final-race 인생역전 prompt offers `allIn` only when
  the era has no island (old saves); title 「🎰 인생역전」.
- **🏝️ 한방역전섬** (engine `walk`: passing it with steps left pauses the move like a 찬스 광장 → `moved {halted: 'island', remaining}`;
  landing opens it too): prompt `island` (resultCutin 'auto'; text names the rank; context {cash, lucky, rank, n, gap}) — options
  `bet:all|half|little {tier, stake, numbers, mult, chance, ev, win, bust, desc, disabled?}` (stake = cash × share, 5-unit, ≥ min /
  `minStake` 10; numbers + 🍀 lucky items), `retire {place, prize}` (조기 은퇴 at the next free place, prize × retirePrizeMult) and `pass`
  (default; promptResolved `{result: 'pass'}`, cutin false → a banner). Tiers: 💥 인생 한 방 all-in share 1 · 1 number · ×8 · bust (EV 0.8),
  🔥 반반 승부 share 0.5 · 3 numbers · ×3 (0.9), 🪙 소소한 재미 share 0.1 · 5 numbers · ×1.8 (0.9); each 🍀 item adds a number (EV of the
  all-in with one = 1.6 — the preparation reward). A tier → prompt `islandPick` (10 options `'1'..'10'` `{number, covers}`; the covered
  numbers run from the pick, 10 wraps to 1; default by turnNo) → ALWAYS a plain random roll (skill rooms too) → `islandResult {charId,
  tier, stake, pick, covers, numbers, lucky, roll, mult, win, amount, result: jackpot|win|lose|bust}` (+ moneyChanged `island`); 쪽박 = cash
  0 + `finished {retired: 'bust'}` (빈곤 농장, last free place, no prize); 은퇴 = `islandResult {result: 'retire', place, prize}` + finished
  `retired: 'early'`. Only the all-in can 쪽박.
- **🏆 노년 대회** (tile contest): prompt `contest` — the theme drawn with the game RNG (themes of the character's items weigh
  `ownThemeWeight` 2): sing 노래자랑 charm / baduk 바둑 int / gateball 게이트볼 str / raffle 경품 추첨 luck / rally 실버 드라이브 랠리 luck
  (🐹: 하치와레 노래자랑 · 고서점 퀴즈 · 토벌대 체력 대회 · 행운 쿠지 추첨 · 씽씽 킥보드 경주); win chance = 0.08 + 0.05 × stat (+0.25 with the
  theme's item) ∈ [0.05, 0.85], 입상 = (1 − chance) × 0.35. Options `join:small {fee 20, prize 90, second 20, chance, secondChance, ev, themeId,
  stat, itemId?}` / `join:big {60, 270, 60}` / `watch` (default = the cheapest affordable tier with EV ≥ 0, else watch; prizes × CPU income
  handicap). → `contestResult {charId, themeId, tier, stat, statValue, itemId, chance, place (1 | 2 | null), fee, prize, amount}` +
  moneyChanged `contest`.
- **🔨 골동품 경매** (tile auction; 🐹 「🔨 벼룩시장 경매」): prompt `auction` — `sell:item:<id> {base = price × resale (× 1.5 명품 premium),
  low, high, ev}`, `sell:treasure:<uid>` (the hidden appraisal is the base; fakes ≈ 0), `sell:junk {base 20}` (default), `leave`; the
  hammer roulette `hammer [0.5, 0.7, 1, 1, 1.2, 1.2, 1.5, 1.8, 2.2, 3]` (EV ≈ 1.41) → `auctionResult {charId, kind, itemId | treasureId,
  uid, fake, base, premium?, roll, mult, amount}` + moneyChanged `auction`; the sold item / treasure leaves the character (and
  `treasureValues / treasureFakes`).
- **아이템 노년 활용** (items.json `senior` + `seniorDesc`, both worlds; the shop desc ends 「· 👴 노년: …」, shop options carry
  `seniorDesc`): car 경차 / 🛴 킥보드 `dodge` (a stop on an unlucky (운없음) tile drives one tile on: `moved {dodge: true}`), laptop 노트북 / 고서점 책
  `royalty` (지력 × 15 at the goal or early retirement, never on a bust), gym_pass 헬스 / 사스마타 `health` (its loss × 0.5), designer_bag 명품
  가방 / 포셰트 `premium` (auction × 1.5), lucky_cat 복고양이 / 네잎클로버 `lucky` (+1 island number), massage_chair 안마의자 / 목욕탕 회수권
  `pension` (+40 every final-race payday + heals an injury), 🐹 armor 갑옷 `guard` (blocks one 운없음, once: `c.seniorUsed.guard`), 🐹 guitar
  기타 `busking` (매력 × 6 every final-race payday); every item also has a contest `theme`. → `seniorItem {charId, itemId, use, amount?,
  saved?, tileId?, healed?}` (+ moneyChanged `seniorItem`). Shops: `balance.shop {cards 1, items 2}`; `shop` tiles are in the young /
  middle_age main pools of both worlds.
- **⏰ 노년 마감** (round cap, `balance.senior.race {perTile 0.3, min 8, max 30}` → 40 tiles = 12 rounds; a normal character needs ~7–8):
  the transition into the final era sets `turn.raceRound` 1 / `turn.raceRounds` (also on `turnStarted`); `endTurn` ticks it when the order
  wraps; past the last round everyone still on the track retires (`finished {retired: 'late'}`, the next free places by progress, prize ×
  retirePrizeMult, log 「⏰ 노년 마감! …」, tag `retire_late`) → game over. An older save in the race starts a clock at its next full round.
  Why: the race tiles pay, so crawling (skill roulette aimed at 1) bought ~17 extra landings and won 13.8–21.3 % of 8-way aim duels
  (fair 12.5).
- Comebacks: `awards.comebackOf(room, ranking)` → `{charId, from, n}` when the winner's `seniorStart` rank was in the bottom half (n ≥ 3)
  → `room.result.comeback`, `gameOver.comeback`, a highlight 「🔥 노년 시작 n위에서 대역전 1위!」 (score 9.5), the winner part of the MC
  show = situation `resultComeback` (duo). Titles: comeback_king 「노년 대역전극」, island_jackpot 「인생역전 대박」, jjokbak_master 「쪽박
  장인」 (gambleLosses ≥ 2), contest_star 「노인정 스타」 (🐹 동네 대회 스타; contestWins ≥ 2), antique_dealer 「골동품 큰손」 (🐹 벼룩시장 큰손;
  auctionTotal ≥ 500). Records: islandJackpot, gambleLosses, contestWins, auctions, auctionTotal (+ island money in gambleNet / luckWin).
- Presentation: `EVENT_TYPES` + islandResult contestResult auctionResult seniorItem; `CUTIN_TYPES` / `BOUNDARY` / prompts `ANCHOR_TYPES` +
  the 3 results; scenes island / farm / auction (tones.json, `sceneFallbacks` → jeju / hometown / shop); tags island island_pick island_jackpot island_win island_lose island_bust island_pass contest contest_win contest_second
  contest_lose auction auction_big auction_sold auction_cheap auction_fake senior_item retire_late (+ placeholder `{contest}`); MC situations
  islandJackpot (big duo) / islandBust (big) / islandWin / contestWin / auctionBig / resultComeback (big duo); sfx islandResult /
  islandJackpot / islandBust / contestResult / contestWin / auctionResult / seniorItem.
- CPU (`cpu.js`, additive): `CPU_ANSWERS.island` (hard: an expected-standing utility — the trailing gamble, the leader passes / retires),
  `islandPick` (sub-RNG), `contest` (best EV over a personality margin), `auction` (gain-based; the 명품 premium sells); easy tables
  `balance.cpu.prefs.island|islandPick|contest|auction` + personality rows (never `bet:all`; 🔥 mostly `bet:little`); `tileWorth` contest 35 /
  auction 25 + 25 per item + 15 per treasure / island 20; `shopWorth` + `seniorShopWorth`; `progressWorth` in the final race = the goal
  share − `FINAL_LANDING` 8 / 5.5 per tile (paydays halt there anyway).
- Client pure `public/js/shared/seniorPlay.js` (`ISLAND_TIERS`, `ISLAND_RESULTS`, `DEFAULT_THEMES`, `DEFAULT_ITEM_SENIOR`, `itemSenior /
  seniorDescOf / seniorItemsOf`, `islandPrompt / standingText / islandPickPrompt / islandOutcome / isIslandBig`, `contestPrompt /
  contestOutcome / isContestBig`, `auctionPrompt / auctionOutcome / isAuctionBig`, `seniorItemText`, `isSeniorPass`), `ui/seniorArt.js`
  (`islandOptionsHtml` stake cards: name + 🔥 risk, 판돈 / 맞히면 ×n = …, 숫자 n개 dots + chance meter, 쪽박 note; side buttons 🏖️ 조기
  은퇴 · n등 / 🍵 욕심 버리기 — `islandPickHtml` 5 × 2 pad with covered numbers, `contestOptionsHtml`, `auctionOptionsHtml` lots + mini hammer
  row, `seniorOptionsHtml` dispatcher (cut-in prompt and the decision sheet), `hammerBoardHtml`, `trophyHtml`), `css/senior.css`. cutinMap
  `SENIOR_ANCHORS` + `g.senior[]` chips, lone seniorItem / pass groups; cutinPolicy big = jackpot / bust / win ≥ 500 / contest win / auction
  ×2.2+, banners = seniorItem + passes. HUD: `loop.js` `eraClock` race → `turn.raceRound/raceRounds`, `lastTurnHint` 「⏰ 노년 마감 턴! …」;
  finished late 「⏰ 노년 마감」 everywhere; side tag 👴 n in the final race; shop cards 「👴 노년: …」 (`cardArt.shopOptionsHtml`).
- Scripts: `node scripts/senior-race.js [--games N --seed S --policy casual|random|expert --cpus M --chars C --world real|chiikawa --mode]`
  (decision-turn share, item-effect turns, decisions per character, longest run without a decision, goal prize / bonus spin shares,
  comebacks, items bought / shop visits per era, island / contest / auction / reversal outcomes, prompt kinds) and `--duel cpu,<strategy>…`
  (`DUEL_STRATEGIES` island:pass|all|half|little|retire, contest:watch|small|big, auction:leave|junk|sell, shop:noItems|items; 4 hard
  CPUs, one seat fixed).
- The tool prints the share of turns with a decision (goal ≥ 50 %), comebacks and the duels; no option of the island, contest, auction or shop may
  dominate, and buying items must pay. Current numbers: `docs/CONTENT.md` §15.

## Redesign (2026-12)
The whole look (3D toy town, HUD, cut-ins, lobby, result, sound): **`docs/DESIGN.md`**. Read it before touching `public/`. What must not break:
- **We never draw pictures** (user: 「그림은 니가 그리지 마」): a missing picture is a 3D emoji (`ui/emojiArt.js`), a similar background or a pattern.
  Colours, patterns, frames, lettering and models from the CC0 packs are ours to make. New third-party files: CC0 / MIT / OFL only + a line in
  `public/assets/CREDITS.md`; never original 「인생게임」 or official Chiikawa art, logos or sounds.
- **Tiles never print an amount or +/−** (user decision): colour + picture only. `landed` / `moneyChanged` show the money.
- Tokens: `css/theme.css` ↔ `shared/theme.js` say the same (`test/look-kit.test.js`); no new colours in other files. One colour per character
  (`shared/playerColors.js`): car, plate, cards, results.
- Wheel numbers and positions come only from `shared/roulette.js` `wheelFaces` / `wheelSegment` (3D wheel, HUD wheel, aim panel, number pads).
- The HUD draws `ui.hudRoom` = what the board animation has reached, not `ui.room` (the server is ahead). Money, turn and place never run ahead of
  the wheel or the car.
- Pacing is one table: `shared/pacing.js` `STEP_MS` (client animations) and `showMs` (how long the server's CPUs wait). A new animated event needs an
  entry there, a handler in board3d and its type in the animator's `ANIMATED_EVENTS`.
- Cut-ins: placement = zones (`ui/cutinFit.js` `PROMPT_ZONES`, `spec.zones`; figures stand in `cutinZones.js`), backgrounds = `cutinMap.resolveSceneBg` (own picture → `sceneFallbacks` →
  pattern; no drawn scenes), specs in `cutinSpecs.js`, set pieces in `cutinPanels.js` / `cutinShow.js`. Every new dialog calls `watchDialog`
  (`ui/dialogFocus.js`: focus, Escape, scroll lock).
- `public/assets/models/kit/`, `emoji/`, fonts and the sound bank are BUILT files: change the script input and rebuild (DESIGN §8), never edit
  them. The board budget is in DESIGN §3; a new `scene/*` file has to stay inside it.
- Anything new over the board must register its place (`docs/DESIGN.md` 「겹치지 않게 하는 규칙」): lasting HUD boxes → `setViewInsets`, strips that come and
  go → the selector list of `setOverlays` in game2d, gains and toasts → `ui/hudSpace.js`; pins `scene/pinPack.js`, amounts `scene/emotion.js`. A new
  `moneyChanged` / `statChanged` reason = one row in `shared/reasons.js`.
- Cut-in css never sets left / right / top / width of `.ci-options .ci-say .ci-slot .ci-panels .ci-chips .ci-mc` (`fit()` writes them inline); an element that
  is always hidden must not be appended to the panels (it reserves the zone); confetti goes into `$.fx`. `--u` is a length on `:root` but a plain
  number inside `.cutin` / `.choice-list`.
- `duel` is no cut-in prompt: `ui/duelPanel.js` opens the versus panel for the two owners and the cheer card for the others.
- Static files (`server/routes/static.js`): URLs with `?v=` are cached forever, everything else is revalidated; JSON and text are compressed. Put
  a version in the URL of a new large asset.
- **Pictures with several drawings in one file** are cut by `node scripts/import-assets.js`: `ch-<id>-faces`, `mc-<dog>-base|faces|poses`,
  `friends-<n>`, `pets-<n>`, `props-<n>`, `board-<n>`, `icons-<n>`, `yokai-<n>`, `scenes-<n>`. The cell order lives in `scripts/gen-*-guide.js`,
  which also writes the request the user pastes into Gemini / ChatGPT; the two must match.

## Content additions (2026-12)
Tile families, friends, duels, wishes, treasure expedition, houses, awards of the year, 빠른 인생, 요괴: rules, payloads, numbers and
measurements are in **`docs/CONTENT.md`**. What must not break:
- A feature module registers itself in `server/game/hooks.js` (`addHook`, `EVENT_KINDS`) and is imported by `engine.js`; don't add feature code to
  `engine.js`. Saves from before a feature are completed in an `ENSURE_HOOKS` entry.
- A new event type goes into `presentation.js` `EVENT_TYPES` (+ `CUTIN_TYPES`) and, when it can answer a prompt, `prompts.js` `ANCHOR_TYPES`; a new
  prompt kind into `registerPrompts`, with a row in `balance.cpu.prefs` and an answer in `cpu.js` `CPU_ANSWERS`. Read the options of one
  character through `prompts.optionsFor(pending, charId)` (it drops what that character may not pick), not `pending.options`.
- Money that the bank gives goes through `flow.bankGain` (pace and CPU handicap included); money between characters stays zero-sum.
- Never leave the server: `room.treasureRaw`, `treasureFakes`, `treasureValues` before the end, ids and order of the secret awards
  (`viewFor` sends only `awardPlan {fixed, announced, secretCount}`), an opponent's duel answer before the result.
- Tile families: `star` (grade 1–3), `heart` (grade 2 = 왕하트, none = 1), `thrill`, `unlucky`. The old `money`, `loss`, `event` tiles still work
  for saved boards and are never generated. A tile's grade is `tile.grade`; look it up as `type:grade`, then `type`.
- While a `duel` prompt is open, the players outside it may `cheer` (`POST …/actions {type: 'cheer', …}`); it never blocks the game. CPUs never
  cheer, offer trades, gift or bet.
- Room config `pace` normal | quick (eras.json `paces` = lengths, balance.json `pace` = multipliers).
- A room without `awardPlan` (old saves, unit tests) uses the `legacy` list of awards.json with its old amounts.
- After changing a number: `node scripts/simulate.js`, `scripts/cpu-game.js --matrix`, `scripts/senior-race.js`, and compare with CONTENT §15.
- Tests: `tiles-families`, `treasure-plus`, `houses-plus`, `awards-friends`, `flow-plus`, `fixes-content`, `pacing`, `client-tiles`,
  `client-wishes`, `client-friends`, `client-hud-content`.
