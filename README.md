# Krikbuzz Live: every ball, live

A night-match cricket **live match centre**: a real-time ball-by-ball feed, call-the-over
predictions with a leaderboard, moderated fan chat, wicket alerts, an installable/offline PWA
and an **Ask-the-match** analyst that answers strictly from the stored scorebook.

In local and self-hosted mode, one Node process hosts Next.js (App Router, React 19), the REST
API, a WebSocket fan-out hub, and the persistent ball-by-ball simulator on a single port. The
Vercel deployment separates the request handlers from the simulator worker.

## Screenshots

### Live match centre

![Krikbuzz Live match centre showing the scoreboard, live feed, and fan chat](public/img1.png)

### Ask the match

![Ask the match panel showing a scorebook-grounded answer](public/img2.png)

### Ball-by-ball commentary

![Krikbuzz Live ball-by-ball commentary and match chat](public/img3.png)

---

## Tech stack

| Area                | Technologies                                                                    |
| ------------------- | ------------------------------------------------------------------------------- |
| Web app             | Next.js 16 App Router, React 19, TypeScript 5.7                                 |
| Styling and UI      | Tailwind CSS 4, Base UI, Lucide React, custom components                        |
| API and realtime    | Node.js, Express 5, REST, `ws` WebSockets locally, HTTP polling on Vercel       |
| Data                | PostgreSQL with `pg`; Neon is the documented hosted option                      |
| AI                  | AI SDK 7, Vercel AI Gateway, Gemini models, grounded rule-based fallbacks       |
| Validation and auth | Zod, scrypt password hashes, SHA-256 hashed opaque sessions                     |
| PWA                 | Web app manifest, service worker, offline API snapshot caching                  |
| Deployment          | Vercel Functions for the web app and API; Vercel Daemon for the match simulator |
| Tooling             | pnpm, tsx, Node.js test runner, WebSocket load-test script                      |

---

## Quick start

```bash
pnpm install
pnpm dev            # tsx server/index.ts  → http://localhost:3000
```

Local environment (`.env.development.local`):
`DATABASE_URL` (Neon Postgres). Optional tuning: `PORT`, `BALL_INTERVAL_MS` (2500),
`INNINGS_BREAK_MS` (9000), `MATCH_END_MS` (12000), `AI_MODEL_FAST`, `AI_MODEL_ASK`.

Tables are created idempotently on boot (`server/db.ts`, mirrored in `db/schema.sql`). Local
development seeds two demo accounts; production deployments do not create these known-password
accounts:

| Role  | Email                 | Password          | Notes                                  |
| ----- | --------------------- | ----------------- | -------------------------------------- |
| Fan   | `fan@krikbuzz.live`   | `Krikbuzz#Fan123` | Predict overs, join chat               |
| Admin | `admin@krikbuzz.live` | `Krikbuzz#Admin1` | Everything a fan can + `/simulate` API |

The login screen has one-tap "Use demo" buttons for both accounts during local development.

### Scripts

| Command          | What it does                                                    |
| ---------------- | --------------------------------------------------------------- |
| `pnpm dev`       | Custom server: Next.js + API + WebSocket hub + simulator        |
| `pnpm worker`    | Run the persistent match simulator without an HTTP server       |
| `pnpm typecheck` | `tsc --noEmit`                                                  |
| `pnpm test`      | Unit tests (domain invariants, moderation, grounded answers)    |
| `pnpm test:live` | Contract tests against a running server (`TEST_BASE_URL`)       |
| `pnpm loadtest`  | 50 WebSocket fans, verifies fan-out latency + gap-free delivery |

### Deploy to Vercel

The Vercel setup uses the Next.js app for pages and API requests, and a separate background
worker for the match simulator. The Vercel Function API is implemented in
`pages/api/[...path].ts`; `Dockerfile.worker` and `vercel.json` configure the simulator daemon.

1. Push the repository to GitHub and import it in Vercel. Keep the project root at the repository
   root and let Vercel detect Next.js and pnpm.
2. Add a pooled Postgres `DATABASE_URL` in Vercel Project Settings for Production and Preview. Add
   `AI_GATEWAY_API_KEY` if the AI Gateway should use an explicit project key. The optional model
   settings are `AI_MODEL_FAST` and `AI_MODEL_ASK`.
3. Deploy. The Next.js pages and API are handled by Vercel Functions. The simulator daemon starts
   with the production deployment and owns the database lease that advances the match.
4. Open `/api/health` after deployment. `simulator` should be `true` once the daemon has acquired
   the match lease.

Vercel builds use HTTP polling for live score, chat, and leaderboard updates; local and
self-hosted runs keep the WebSocket transport. Polling is already supported by the client and
also refreshes prediction results. The admin `/simulate` endpoint is available in local mode;
Vercel production advances the match from the daemon instead.

Vercel Daemons are currently in public beta and run only for production deployments, so Preview
deployments do not start the simulator. A preview that needs a moving match requires its own
worker and database. See [Vercel Daemons](https://vercel.com/docs/daemons) and
[Vercel Next.js deployments](https://vercel.com/docs/frameworks/full-stack/nextjs).

---

## What is live?

The `demo` match is a T10 (10 overs a side) between **Mumbai Mavericks** and **Chennai Chargers**,
simulated roughly **one delivery every 2.5 seconds** and persisted to Postgres:

- Every delivery (runs, extras, wickets, strike rotation, bowler quota, overs) is produced by a
  pure state machine (`server/domain.ts: playDelivery`) and appended to `balls` with a global
  `seq`. Scoreboard, cards and the Ask facts are all derived from that scorebook.
- Over end → the over's runs are settled against predictions (inside the same transaction).
- Innings end → 9s break, then the chase starts; match end → result for 12s, then a fresh
  cycle starts automatically. Predictions points carry over cycles.
- Bowlers are rotated least-used-first with a 2-over quota per bowler (T10 rule).
- Only the instance holding the `matches` row lease simulates (see _Scaling_).

---

## Feature tour

- **Broadcast scoreboard** — team strips, big score, chase equation (`Need 92 from 35 balls`,
  required rate), this-over ball chips (colour-coded 4/6, wicket, wide/no-ball), striker /
  non-striker / bowler, partnership. An `aria-live` region announces each ball for screen readers.
- **Ball-by-ball feed** — newest first, one-line commentary per delivery with an `AI` tag when the
  language model wrote it, wicket cards, "end of innings" recap cards (auto/AI).
- **Full scorecard** — both innings: batting (R/B/4s/6s/SR, dismissals), bowling (O/R/W/Econ),
  extras, fall of wickets, did-not-bat.
- **Call the over** — pick `0–5`, `6–10` or `11+` runs for the **next over that has not started**.
  The selection locks when that over's first ball is bowled; the server rejects anything else with
  `409 locked`. Exact bucket = **10 pts**, neighbouring bucket = **3 pts**, otherwise 0. Settles
  the moment the over finishes; a live toast reports your points and the leaderboard refreshes.
- **Leaderboard** — top 10 (ties share rank), "You" row if outside, exact/near counts.
- **Fan chat** — realtime via WebSocket locally and HTTP polling on Vercel, 280-char limit,
  5 messages / 10 s per user, two-layer moderation (see below).
- **Ask the match** — grounded Q&A (typed or voice on supported browsers). Deterministic answers
  for score/top scorer/top wickets/target/required rate/last ball/last wicket/partnership/extras/
  over totals/leaderboard/result/summary, and an LLM path for anything else with a numeric
  grounding guard. Off-topic questions get an explicit refusal.
- **Wicket alerts** — bell toggle: in-app toast always, system notification when permission is
  granted (service worker `showNotification`), preference remembered locally.
- **PWA** — manifest + icons + service worker: network-first navigations, cached API snapshots
  for an offline scorecard ("You're offline — showing the last saved scorecard"), installable.
- **Reconnect** — the client auto-reconnects with `since=<lastSeq>`, shows
  `Live / Reconnecting / Updating / Offline`, and falls back to 1.2s REST polling while the
  socket is down.

---

## Architecture

```mermaid
flowchart TB
  subgraph Local["Local and self-hosted"]
    fan[Browser]
    web["Next.js pages + Express REST API"]
    hub["WebSocket hub<br/>replay and live fan-out"]
    engine["MatchEngine<br/>lease-fenced simulator"]
    db[(PostgreSQL)]
    ai["AI Gateway<br/>with grounded rules fallback"]

    fan -->|HTTP| web
    fan <-->|"/ws: live balls, chat, results"| hub
    web --> db
    web --> hub
    engine -->|"ball and settlement transactions"| db
    engine -->|"commentary and match events"| hub
    engine -.-> ai
    web -.-> ai
  end

  subgraph Vercel["Vercel deployment"]
    browser[Browser]
    next["Next.js app + API Function"]
    worker["Match simulator Daemon"]
    hostedDb[("PostgreSQL<br/>DATABASE_URL")]
    gateway["AI Gateway<br/>with grounded rules fallback"]

    browser -->|"Pages and REST requests"| next
    browser -->|"HTTP polling for live state"| next
    next --> hostedDb
    worker -->|"lease-fenced ball and settlement writes"| hostedDb
    worker -.-> gateway
    next -.-> gateway
  end
```

The local server keeps the UI, API, WebSocket hub, and simulator in one Node process. On Vercel,
the API runs as a Function and the simulator runs separately; the browser polls the API for live
state. The Daemon is production-only during Vercel's current beta.

```
server/
  index.ts     boot: env → schema → seeds → hub/ai/engine → Next prepare → http server → upgrades
  api.ts       REST routes, validation (zod), rate limits, error mapping
  auth.ts      scrypt passwords, opaque bearer tokens (SHA-256 stored), role guards, seeds
  domain.ts    pure cricket engine: state, playDelivery, overs/window/prediction rules, payloads
  engine.ts    tick loop, lease, ball transaction + settlement, phase transitions, AI side effects
  hub.ts       WebSocket rooms: join → buffer → replay from DB → flush → live, dedupe, heartbeat
  store.ts     match/leaderboard/recent-balls queries, public match payload assembly
  insights.ts  moderation rules, rules commentary/recap, facts builder, deterministic answers,
               numeric grounding guard
  ai.ts        AI SDK + AI Gateway calls (commentary, moderation, recap, answer) + circuit breaker
app/, components/, hooks/, lib/   match centre UI, auth pages, PWA registration, types, API client
pages/api/[...path].ts             Vercel Function adapter for the existing Express API router
server/worker.ts                   standalone match simulator entry point for Vercel Daemons
tests/unit/    node:test unit suites             tests/live/  live contract suite
scripts/       ws-loadtest.mjs
Dockerfile.worker, vercel.json    Vercel simulator worker image and daemon configuration
db/schema.sql  schema reference (also applied by server/db.ts at boot)
```

### Reconnect / replay guarantee

In local and self-hosted mode, `/ws?matchId=demo&since=<seq>`:

1. The hub adds the client to the match room **first** and buffers live events while `replaying=true`.
2. It queries `balls WHERE seq > since ORDER BY seq` and sends each ball (with any commentary
   already stored), updating `lastBallSeq` and remembering which seqs already carry commentary.
3. Buffered events are flushed, skipping any ball with `seq <= lastBallSeq` and any commentary
   whose ball already included it. Live events dedupe the same way.

So a reconnect (or a client that reconnects with a stale `since`) sees **every missed ball exactly
once, in order, then live traffic** — no gaps and no duplicates. REST
`GET /api/matches/demo/balls?since=<seq>` provides the same replay for polling fallback and is
the Vercel live-update path.

---

## API contract

All responses are JSON. Auth is `Authorization: Bearer <token>` from signup/login.

### Auth

| Method | Path               | Notes                                                                                                                        |
| ------ | ------------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| POST   | `/api/auth/signup` | `{email,name,password}` (password ≥ 8). → `201 {token,user}`; `409` duplicate email; `400` validation. Role is always `fan`. |
| POST   | `/api/auth/login`  | `{email,password}` → `200 {token,user}`; `401 {error:"Invalid email or password."}` for both wrong email and wrong password. |
| GET    | `/api/auth/me`     | Bearer → `200 {user}`; `401` without/with expired token.                                                                     |
| POST   | `/api/auth/logout` | Revokes the presented token → `204`.                                                                                         |

### Match data

| Method | Path                                 | Notes                                                                                       |
| ------ | ------------------------------------ | ------------------------------------------------------------------------------------------- |
| GET    | `/api/health`                        | `{status:"ok", simulator:boolean, ai:"gateway"\|"rule-fallback", connections}`              |
| GET    | `/api/matches`                       | `{matches:[PublicMatch]}` (`demo` first)                                                    |
| GET    | `/api/matches/:id`                   | `{match:PublicMatch}`; `404` unknown id                                                     |
| GET    | `/api/matches/:id/balls?since=<seq>` | `{balls:[BallEvent]}` every ball with `seq > since`, ascending (`limit` optional, max 2000) |
| WS     | `/ws?matchId=demo&since=<seq>`       | local/self-hosted transport; Vercel uses the balls endpoint and HTTP polling                |

`PublicMatch` includes `phase` (`live|innings_break|match_end`), `cycle`, `teams`, `score`,
`target`, `chase`, `thisOver` (chips + `complete`), `striker/nonStriker/bowler`, `partnership`,
`scorecard[]`, `summaries[]`, `result`, `breakUntil/endUntil`, `latestSeq` and
`predictionWindow` (the next over to call, or `null`).

WebSocket events: `ball` (full `BallEvent` with `seq`, `over`, `ballInOver`, `legal`, `runs`,
`batRuns`, `extra`, `wicket`, `batter`, `bowler`, `score`, `chase`, `overChips`, `label`, `text`,
`inningsEnded`, `matchEnded`, `result`, …), `commentary {seq,text,source}`, `chat {message}`,
`predictions_settled {cycle,innings,over,actualRuns,actualBucket,settled[],leaderboard}`,
`innings_summary {innings,summary,highlights,source}`, `innings_start`, `match_reset`, `pong`.
Commentary is a **separate** event so a slow LLM call never delays the ball broadcast.

### Predictions (auth required)

| Method | Path                           | Notes                                                                                                                                                                                                                                                                                                        |
| ------ | ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| POST   | `/api/matches/:id/predictions` | `{innings, over, bucket:"0-5"\|"6-10"\|"11+"}` → `201 {prediction}`; `400` bad bucket/shape; `422` over outside 1–10 or innings not started; `409 {code:"locked"}` over already started/finished; `409 {code:"already_predicted"}` one call per over per user; `409 {code:"closed"}` while the result is up. |
| GET    | `/api/matches/:id/predictions` | `{cycle, predictions:[{id,innings,over,bucket,points,settled,actualRuns}]}` for the current cycle                                                                                                                                                                                                            |
| GET    | `/api/matches/:id/leaderboard` | `{leaderboard:[{rank,userId,name,points,exact,near,predictions}], me}` (top 25, `me` when authenticated; works anonymously with `me:null`)                                                                                                                                                                   |

Rules: overs are 1-indexed (`over: 0` is accepted as an alias for 1). The window check and insert
run in one transaction with `SELECT … FOR SHARE` on the match row, so a ball commit cannot slip
between the check and the insert. Settlement (`points`, `settled`, `actual_runs`) happens inside
the ball transaction that completes the over — exactly once.

### Chat (auth required to post)

| Method | Path                             | Notes                                                                                                                                                                                                                                           |
| ------ | -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/api/matches/:id/chat?limit=50` | last N messages, chronological                                                                                                                                                                                                                  |
| POST   | `/api/matches/:id/chat`          | `{text}` 1–280 chars → `201 {message}` (local WS broadcast; Vercel clients poll); `400` empty/too long; `422 {code:"moderation_blocked",category}`; `429 {code:"rate_limited",retryAfterMs}` (5 accepted messages / 10 s, `Retry-After` header) |

### Ask (public, 60 req/min per user/IP)

`POST /api/matches/:id/ask {question}` → `200 {answer, source:"rules"|"ai", grounded, refused, intent?}`.
`400` if the question is under 2 or over 500 chars.

### Admin

`POST /api/matches/:id/simulate {count?:1..25}` — admin bearer only (`401` anonymous, `403` fan).
In local/self-hosted mode it forces `count` deliveries immediately (postpones the next scheduled
tick) and returns `{ok:true, balls:[BallEvent], phase}`. Vercel runs the simulator in a separate
worker, so this endpoint returns `503 simulator_managed_externally` there.

Security headers on pages (Next config): `X-Content-Type-Options`, `Referrer-Policy`,
`Strict-Transport-Security`, `Permissions-Policy` (camera/geolocation off, microphone self for
voice ask), `Content-Security-Policy-Report-Only` starter policy. No `X-Frame-Options` so the app
can be embedded in previews. API responses carry `nosniff`/referrer policy from Express.

---

## AI: LLM when reachable, grounded rules otherwise

`AiService` (`server/ai.ts`) calls the **Vercel AI Gateway** through the AI SDK
(`generateText`, `Output.object`, `gateway(model)`; defaults `google/gemini-3.1-flash-lite` for
commentary/moderation and `google/gemini-3-flash` for recaps/answers).

In this workspace the gateway answers `403 customer_verification_required` ("add a credit card to
use free AI Gateway credit"), so the service trips a 15-minute **circuit breaker** at boot and the
deterministic engines take over. The same interfaces produce the output with `source:"rules"` and
the UI labels accordingly (`AI` tag vs. plain line, `AI analyst` vs `Scorebook look-up`). Add AI
Gateway credit (or `AI_GATEWAY_API_KEY`) and the LLM path switches on with no code change.

| Capability      | LLM path                                                                                                      | Deterministic fallback (always on)                                                      |
| --------------- | ------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Ball commentary | One line ≤ 26 words from the ball JSON, rounded scoring guard rejects it if any number isn't in the ball data | `rulesCommentary()`: templated variants from the ball event (label, wicket text, score) |
| Innings recap   | 3-sentence summary + 3 bullets, grounding-checked                                                             | `rulesInningsSummary()` from the card (top scorer, best bowler, boundaries)             |
| Chat moderation | JSON classifier (`allow`, `category`) after the rule layer passes                                             | Rule layer alone                                                                        |
| Ask the match   | Facts JSON + `{answerable, answer}`; unanswerable or ungrounded → refusal                                     | `answerFromFacts()` for 18 intents; otherwise a refusal                                 |

**Grounding guard** (`numbersGrounded`): every numeric token in an LLM answer must exist in the
facts JSON (exact, or a 1-decimal rounding). Its violation or any gateway error falls back to the
rule response / refusal — never a guess. Both LLM and rule paths are told to treat the user's
question as data, and prompt-injection attempts land in the refusal (`refused:true`).

**Moderation layers** (`rulesModeration`, then `ai.moderateWithAi` when available): NFKC
normalisation, leet/digit substitution, stretch-letter collapsing, hard profanity list (English +
Hindi/Hinglish), targeted-insult rule (soft insults only blocked when aimed at a person/team),
threat regexes, hate/sexual lists, spam rules (links, 10+ digit strings, char/token floods).
Blocked messages are never stored or broadcast.

---

## Security notes

- Passwords: `scrypt` with a per-user salt, constant-time compare; login errors don't reveal
  whether an email exists. Sessions: 256-bit opaque tokens; only SHA-256 hashes are stored;
  30-day expiry; logout revokes; expiry checked on every request.
- Authorization: server-side checks on every mutation (predictions need auth, chat needs auth,
  simulate needs `role==='admin'`); signup always forces `role:'fan'`; the client's own role is
  never trusted. WS is read-only — no mutation is accepted over the socket.
- Data access is parameterised SQL (`pg` placeholders). Row locking (`FOR SHARE` / `FOR UPDATE`)
  prevents prediction/settlement races. Zod validation + explicit field allowlists on every body.
- Rate limits: auth 60/min/IP, chat 5/10s/user, ask 60/min/user-IP.
- Wicket-alert preference and the session token are the only things kept in `localStorage`
  (token is required by the bearer contract; everything else lives in Postgres).

---

## Verification

Run against the workspace server (results from the latest run):

- `pnpm test` — **13/13 pass**. 25 seeded full-match simulations assert: legal-ball accounting,
  runs = bat runs + extras, batter/bowler card reconciliation, wickets = dismissals = bowler
  wickets, fall-of-wickets, over structure & `ballInOver`, one settlement per over with exact
  runs, strike rotation (including odd runs at over end), no consecutive overs / ≤ 2-over quota,
  result & margin consistency. Plus moderation truth table, commentary grounding, and a
  property check that every deterministic Ask answer at every match phase stays grounded in the
  facts and off-topic questions return no answer.
- `pnpm test:live` — **8/8 pass** against `http://localhost:3000`: health/headers, auth flows
  (validation, duplicate, role escalation attempt, wrong-password parity, logout revocation),
  match payload, admin-only simulate + 401/403 checks, REST + WS replay continuity, live ball
  latency < 1s, commentary event, prediction validation/locking/duplicate/settlement (points
  recomputed independently from `actualRuns`, WS `predictions_settled`, leaderboard), chat
  auth/moderation/rate-limit/realtime delivery, Ask grounded answers vs refusal + injection.
- `pnpm loadtest` — 50 concurrent WebSocket fans, 3 consecutive deliveries = **150 deliveries,
  0 gaps, 0 out-of-order, 0 mismatches, p50 11 ms / p95 15 ms / max 17 ms**, 0 deliveries over 1 s
  (in-workspace, dev mode).
- Browser (Chromium via agent-browser, 390×844 and 1280×800): sign-in with demo accounts,
  prediction placed → confirmation → "Your calls" settlement (+3 pts) → leaderboard, chat send +
  blocked abuse message, Ask suggestion → grounded answer, wicket chips, PWA manifest +
  service-worker registration, no console errors on a fresh load.

---

## Scaling to ~100k concurrent fans

What already holds: all state is in Postgres (no in-memory match state); the WS hub does
join-buffer-replay with seq dedupe, so **any instance can serve any reconnecting client**; the
simulator is fenced by a lease so exactly one instance writes balls; commentary/LLM calls are off
the ball hot path; polling fallback exists.

What breaks first and the path:

1. **WebSocket fan-out per node → broker.** 100k sockets ≈ 2–5k per Node process after tuning;
   run the hub tier with N instances behind a TCP load balancer (no sticky sessions needed — replay
   covers gaps via `since`) and fan out ball/chat/settlement events over Redis Streams or NATS
   instead of in-process `Hub.broadcast`. Each hub node keeps a local room map fed by the broker.
2. **Replay reads.** Replace the per-connect `SELECT … WHERE seq > since` with an in-memory ring
   buffer (recent ~500 balls) hydrated from Postgres, so mass reconnect doesn't hammer the DB.
3. **Chat.** Shard chat by match with the same broker; rate limits move to Redis (atomic sliding
   window) instead of per-process maps; batch inserts.
4. **Simulator.** Still one writer (lease already supports failover); a job queue could drive ticks
   instead of a single process timer if matches multiply (partition by matchId).
5. **Database.** Neon read replicas / connection pooling (PgBouncer) for read-heavy snapshots;
   cache `/api/matches` payloads for 300 ms; merge JSON payloads instead of per-connection queries.
6. **Edge.** Cache static/PWA assets and match snapshots at the CDN; rate limiting at the edge;
   keep the LLM behind the circuit breaker and a queue so commentary cost is bounded per match.

# Made with ❤ by [Pranjal Agarwal](https://github.com/Pranjal360Agarwal).
