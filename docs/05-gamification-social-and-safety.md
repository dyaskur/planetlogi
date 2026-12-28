# 05 — Gamification Economy, Social Mechanics & Child Safety

> **Owner Tracks**: `BE`, `GAMIFICATION`, `SECURITY`, `QA`  
> **Scope**: Dual-currency economy, XP/Level curve, Streak/Cryo Shield logic, Daily Badge rarity system, Healthy Screen-Time & Operating-Hours engine, Child Privacy (UU PDP / COPPA), and Anti-Cheat controls.

---

## 1. Dual-Currency & Progression Economy

PlanetLogi separates **competitive recognition** from **spendable rewards** so spending coins on stories or games NEVER lowers a student's leaderboard ranking.

### 1.1 Currencies & Tokens
| Asset | Code | Spendable? | How Earned | How Used |
|---|---|---|---|---|
| **Star Points** | `SP` | **No** (Cumulative + Daily/Weekly/Quarterly snapshots) | Daily Orbit (up to 17 SP/day), Star Duels (1–5 SP/duel), Sunday Meteor Challenge (up to 20 SP) | Unlocks Daily Orbit difficulty tiers (15/50/100 SP), drives Galaxy Leaderboards & Galaxy Showcase eligibility (`>=1 SP`) |
| **Astro Coins** | `AC` | **Yes** (Double-entry ledger) | Daily Orbit completion (+5 AC), AstroQuiz Weekly Supply Pod (up to +5 AC/wk), Assignments (+3–5 AC), Daily Bonus Gift (+1–3 AC), Streak Milestones | Unlock Planet Stories chapters (**20 AC**), Brain Galaxy game entry (**1 AC/game/day**), Recover missed Daily Star Badges (**20 AC**), Buy Cryo Shield top-up (optional, capped at max 3) |
| **Pilot XP** | `XP` | **No** (Monotonic) | Every answered question (+1 XP attempt, +2 XP correct), completing lessons, quizzes, and duels | Advances **Pilot Level 1 → 100** and unlocks cosmic rank titles & celebratory badges |
| **Star Scrolls** | `SCROLL` | **No** (Per topic) | Completing Space Academy *Do & Learn* guided drills | Tracks Space Academy topic mastery & unlocks topic mastery crests |
| **Super Diamond** | `S_PTS` | **No** (Weekly reset) | Super Sight (10 pts/diff) + Super Warp (1 pt/correct) | Ranks students on weekly *Super Nova* leaderboard |

### 1.2 Pilot XP Level Curve (Levels 1–100)
- Early levels trigger rapidly so Grade 1–6 newcomers feel immediate momentum (`Lvl 1 → 2` requires **4 XP**; `Lvl 2 → 3` requires **10 XP**).
- Formula for Level `L` (`1 <= L < 100`):
  - `xpRequired(1) = 4`
  - `xpRequired(L) = Math.round(4 + 6 * (L - 1) + 1.8 * Math.pow(L - 1, 1.55))`
- Every 10 levels unlocks a Cosmic Rank Title (bilingual `en`/`id`), e.g.:
  - Lvl 1–9: *Star Cadet / Kadet Bintang*
  - Lvl 10–19: *Orbit Scout / Pengintai Orbit*
  - Lvl 20–29: *Comet Pilot / Pilot Komet*
  - ...
  - Lvl 90–99: *Nebula Admiral / Laksamana Nebula*
  - Lvl 100: *PlanetLogi Grand Commander / Panglima Besar PlanetLogi*

### 1.3 Ledger Integrity Rules
- Every SP, AC, XP, or Scroll mutation writes an immutable `CurrencyTransaction` row with a unique `idempotencyKey` (e.g., `daily_orbit:2026-11-26:student_123:q9` or `story_unlock:planet_1:ch_2:student_123`).
- Spending AC executes inside a PostgreSQL row-locked transaction (`SELECT ... FOR UPDATE`) verifying `balance >= cost` before debiting.

---

## 2. Orbit Streak, Nova Pet & Daily Star Badges

### 2.1 Orbit Streak State Machine
Evaluated per calendar day in the student's configured IANA timezone (e.g., `Asia/Jakarta`, `Asia/Singapore`, `UTC`):
- **Trigger**: When `dailyOrbitCorrectCount >= 5` on day `D`, and day `D` has not yet been credited:
  - `currentStreak += 1`
  - `longestStreak = Math.max(longestStreak, currentStreak)`
  - `novaPetGrowthStage` updates based on `currentStreak` (Stage 1: 1–2d, Stage 2: 3–6d, Stage 3: 7–13d, Stage 4: 14–29d, Stage 5: 30+d).
- **Settling Missed Days**: The worker runs every hour, because each student has their own timezone. The same step runs before a completion is counted, in case the worker was down overnight. It must give the same result at any hour and after any number of runs:
  - Only days after the last day with an outcome, up to yesterday (`D - 1`), are settled. Once day `D` is completed, nothing before it is settled, so a streak that started today never pays for an earlier day.
  - While a streak is running, each missed day costs one of these, once:
    - If `cryoShieldCount > 0`: decrement `cryoShieldCount -= 1`, mark the day as `FROZEN` on the monthly calendar, keep `currentStreak` intact.
    - Else: reset `currentStreak = 0`, mark the day as `MISSED`.
  - Without a running streak, yesterday is marked `MISSED` and nothing is spent. A student who has never completed a day gets no entry.
- **Cryo Shield Cap**: Hard cap of **3** stored Cryo Shields per student.

### 2.2 Daily Star Badges (Collectible Trivia Cards)
- Omitting `month` selects the student’s local calendar month. Run `go generate ./internal/modules/customization` from `apps/api` after editing the catalog. The API embeds all 365 cards for standalone deployments.
- Each calendar date maps to its real day count (`28`/`29`/`30`/`31` days, leap-year aware) and loads the matching bilingual (`en`/`id`) space/math trivia card from the 365-day catalog (`content/badges/daily-star-badges-365.json`, mapping `((dayOfYear - 1) % 365) + 1`). No simulated earned entries are returned; un-earned days appear as **0 (`Locked`)**.
- **Durable Per-Student Storage**: Earned badge tiers (`1..4`) and recovery markers are persisted per student in PostgreSQL `phase2_state` under module `customization_progress_v1` via row-locked `SaveMerged` / `SaveMergedTx`, preserving Astro Buddy settings and upgrading tiers **monotonically** (a lower-tier award never downgrades a higher earned tier).
- **PostgreSQL Activity Reconciliation**: Calendar reads and recovery eligibility checks reconcile durable student activity in the student's configured IANA timezone from `daily_orbit_sessions`, `phase2_state` (`supernova_progress_v1`, `star_duels_v1`, `astroquiz`), and `currency_transactions` (`SUPER_SIGHT`, `SUPER_WARP`, `ASTRO_QUIZ_SUPPLY_POD`, `STAR_DUEL_WIN`, `STAR_DUEL_DRAW`, `STAR_DUEL_LOSS`).
- **4 Rarity Tiers** (require completing Daily Orbit as the base: session completed, `>= 10` attempted questions, or `>= 5` correct answers):
  - **1★ Bronze** *(Standard)*: Complete Daily Orbit base (`< 8` correct answers without bonus milestones)
  - **2★ Silver**: Daily Orbit base with `>= 8/10` correct answers
  - **3★ Gold**: Daily Orbit base with `10/10` correct answers, **OR** Daily Orbit base + a ranked Super Nova run or submitted AstroQuiz paper on the same local date
  - **4★ Holographic**: Daily Orbit base + both a completed Star Duel and a ranked Super Nova run on the same local date
- **Day State**: Every calendar card carries `state`, computed only on the server in the student's configured timezone with the same date rule as the recovery endpoint: `EARNED` (tier 1–4), `RECOVERABLE` (missed, inside the recovery window), `EXPIRED` (missed, older than the window; no price), `TODAY` (not earned yet; links to Daily Orbit), `UPCOMING` (not started). Clients draw the card from `state` and never compare dates with the device clock.
- **Retroactive Unlock & Validation**:
  - Only strictly formatted (`YYYY-MM-DD`) **missed past days** within the **current or previous calendar month** in the student's configured timezone (`firstDayOfPreviousMonth(today) <= date < today`) are eligible.
  - Malformed dates, future dates, today's date, and dates older than the previous calendar month are rejected (`HTTP 400`) without touching the wallet.
  - Already-earned dates (including unsynced earned activity detected during reconciliation) are rejected (`HTTP 409`) without debiting the wallet.
  - Eligible missed days unlock at **1★ Bronze** by atomically locking `phase2_state` (`SaveMergedTx`), recording `badges[date] = 1` + `recovered[date] = true`, and debiting **20 AC** via `PGLedger.ApplyBatchTx` in the **same PostgreSQL transaction** (idempotency key `badge_recover:<studentID>:<YYYY-MM-DD>`). Repeated retries for an already-recovered day return the unlocked card idempotently without a second debit; insufficient balance rolls back both the badge update and ledger write.

---

## 3. Healthy Social & Fair Competition Rules

- **Zero Free-Text Child-to-Child Chat**: Prevents cyberbullying, grooming, and PII sharing. All social interactions use structured game actions, preset cosmic reactions (e.g., *"Great Duel!"*, *"Star Job!"*), 9-digit **Star Crew Codes**, and preset 2-part **Astro Buddy** adjective names.
- Star Crew displays initials only, including legacy single names and names ending in the former P. placeholder. Reads mask a copy and roster writes normalize old entries; a failed membership or roster read is returned rather than treated as missing membership, and a missing or mismatched roster fails closed. Crew codes are reserved with a conditional insert and creation retries collisions. Membership changes lock rosters in code order and commit roster edits with the membership pointer in one transaction after comparing the observed pointer.
- **Star Duels Anti-Farming**:
  - PostgreSQL-backed duels read authoritative snapshots without a per-student memory cache. A pending reward returns HTTP 503 with a generic retry message. Retrying the same duel uses the original reward key.
  - The lobby reads energy and duel records together. Active challenges expire after seven days unless a frozen grade still needs settlement. When a legacy ledger outcome conflicts with the retry score, the UI reports the score as unavailable.
  - Starting or accepting a duel reserves that classmate for the student’s local day. A repeat attempt returns HTTP 422 before spending energy.
  - Hard cap of **3 energy cells/day** per student.
  - Cannot duel the exact same classmate more than once per day for SP.
  - Matchmaking reads persisted same-grade student profiles; `CLASSMATE` and `CREW` modes require matching school/class or both a shared membership pointer and both members in the roster. Opponent scores come from the opponent’s latest server-graded completed duel (score-unavailable results are skipped), and a completed outgoing challenge is replayed once as an incoming round using its persisted score. Already-delivered challenges and currently ineligible senders are skipped so older deliverable rounds are not starved. Peer-facing Buddy names are rebuilt from an allowlisted adjective plus masked initials; raw `astro_buddy_name` values (which embed first names) and legacy synthetic pending invitations are never exposed in PostgreSQL lobby responses. If no eligible opponent has a completed result yet, matchmaking uses that persisted masked peer with an opponent score of 0 rather than a seeded bot. No seeded opponents or fixed opponent scores are used in PostgreSQL mode.
- **Leaderboard Fairness & Privacy**:
  - Rankings are computed from persisted PostgreSQL results scoped to the viewer’s grade: daily, weekly, and seasonal SP ledger totals, longest streak, weekly Super Nova S score, monthly Champion Class SP, and weekly Star Crew SP. Disabled classroom leaderboards and zero-score entries are excluded, and Hall of Fame stays empty until persisted season archives exist. Responses expose the 5-minute refresh boundary for clients.
  - All leaderboard entries mask surnames (`Raka P.` style for multi-word display names; single-word names reduce to initials) and never expose raw names, login IDs, school addresses, or crew invite codes; group entries use one stable representative.
  - Dedicated **Nearby Pilots** view (`±5` ranks) keeps motivation high even for students outside the Top 50.

---

## 4. Healthy Screen-Time & Operating-Hours Engine

A central `TimeWindowService` enforces healthy study-play rhythms server-side:

| Feature | Default Hours (Student Local TZ) | Daily Cap | Parent Override |
|---|---|---|---|
| **Daily Orbit** | `06:00 – 22:00` | 10 questions/day | Can tighten window |
| **Super Nova Challenge** | `06:00 – 22:00` (Mon–Sat) | Unlimited practice; ranked attempts tracked | Can disable/tighten |
| **Sunday Meteor Challenge** | `06:00 – 22:00` (Sunday only) | 10 questions | — |
| **Brain Galaxy Mini-Games** | `08:00 – 18:00` (School) / `08:00 – 20:00` (Individual) | **25 minutes/day hard cap** + 1 AC/game/day | Parent can reduce cap (e.g., `0–25 min`) or narrow hours |
| **Galaxy Training, Space Academy, Stories, AstroQuiz** | `24/7` (review/learning never blocked, unless parent sets bedtime lock) | None | Optional bedtime lock |

### Brain Galaxy Authoritative Timer Enforcement
1. Opening a game calls `POST /api/v1/brain-galaxy/games/{gameId}/enter` after verifying the operating window, remaining daily quota `> 0`, and atomic 1 AC daily entry. The server creates a session bound to its original `(localDate, timezone, windowEndAt, seed)` and returns the authoritative `sessionId`.
2. While playing, the client sends `POST /api/v1/brain-galaxy/heartbeat` with `sessionId` every **10 seconds** (and a `final` reconciliation at timer expiry). The server ignores client-supplied elapsed values, reconciles elapsed time from its own clock into PostgreSQL under per-student advisory locks, caps idle gaps at **120 seconds**, and returns both session and current-day timer status.
3. Exiting (`POST /api/v1/brain-galaxy/sessions/{sessionId}/exit`, including a `pagehide` keepalive) or entering another game closes and reconciles the prior session. At the daily cap the session closes with `TIMER_EXPIRED`; verified scores require `sessionId` plus a server-validated move transcript (`POST /api/v1/brain-galaxy/games/{gameId}/score`), and the first score for a closed session is frozen so retries are idempotent. The UI displays the localized 25-minute completion state and refreshes at local midnight; parent cap/window tightening applies on the next reconciliation.

#### Legacy `brain_galaxy_v1` continuity & rollout policy
- The pre-authority `phase2_state` document (`module = 'brain_galaxy_v1'`) is migrated once per student under transaction-scoped advisory locks (lazily on the first student transaction and via the seed helper `BackfillLegacyAll`). The backfill is idempotent: daily `used_ms` merges with `GREATEST` so an exhausted quota stays exhausted and is never reset by rollout; paid `daily_unlocks` use `ON CONFLICT DO NOTHING` so purchased games stay unlocked; legacy high scores are copied into `brain_galaxy_legacy_high_scores` (never `brain_galaxy_high_scores`) and returned by the hub as a separately tagged, unverified historical `legacyBestScore` rather than masquerading as a transcript-verified record.
- **Single-writer cutover caveat**: the new authority service does not write back into `brain_galaxy_v1`. Old browser tabs still running the pre-authority bundle may keep sending legacy heartbeats without `sessionId`; the server can only reconcile whichever active session exists for that student/game, so a stale tab's heartbeat may extend that game's active session's `lastSeenAt` (it still cannot submit a score because verified scoring requires a server-issued `sessionId` and move transcript). Roll out at a quiet boundary or accept that legacy tabs are closed by the 120-second idle timeout; a rollback to the old binary after cutover would ignore migrated authoritative state and the separate legacy high scores.

---

## 5. Security, Child Privacy & Anti-Cheat

### 5.1 Child Data Protection (UU PDP Indonesia & COPPA Principles)
- **Minimal Data Collection**: Child accounts store only First Name, Grade, School (optional), Birth Month/Year (or Date gated to parent), Gender (optional), and Avatar/Buddy config. No third-party ad trackers or behavioral ad SDKs anywhere in the app.
- **Parental Consent & Control**: Parent account holds the email/phone, billing relationship, OTP security toggle, and full right to **Export Child Data** or **Permanently Delete Account** (hard-deletes PII within 30 days).
- **No Direct Child Monetization Pressure**: Subscription upgrade buttons inside the student view ALWAYS trigger a **Parent Gate** (parent login / OTP / math+PIN gate) before showing checkout.

### 5.2 Anti-Cheat & API Integrity
- **Server-Side Grading Only**: Correct answer keys and worked solutions are NEVER transmitted to the client prior to submission (except after explicit Skip or Space Academy retry feedback).
- **Single-Attempt Idempotency**: Daily Orbit questions enforce a database unique constraint on `(dailyOrbitSessionId, questionIndex)` once submitted; retries return `409 Conflict`.
- **Rate Limiting & Bot Protection**: Strict per-user/IP rate limits on Login, OTP verify (max 5 attempts / 15 min), Star Duel matchmaking, and submission endpoints (flags impossibly fast `<1.5s` multi-step answers for anomaly review without falsely banning fast arithmetic kids).
- **Parent OTP Gate**: Enabling OTP Security in Settings requires verifying a 6-digit time-limited code (Email/SMS/WhatsApp) before modifying password, linked parent contact, curriculum locks, or billing.
