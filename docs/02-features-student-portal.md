# 02 — Student Portal Complete Functional Specification (A–Z)

> **Owner Tracks**: `FE`, `BE`, `QA`  
> **Scope**: Exhaustive screen-by-screen and flow-by-flow functional specification of the **PlanetLogi Student Portal** for Elementary Grades 1–6.

---

## 1. Authentication & Login Screen (`/login`)

- **Unauthenticated Redirect**: Accessing any protected route redirects to `/[locale]/login?redirect=<encoded_path>`.
- **Own texts per site**: students, parents and teachers each get their own title, label, button and password help (`auth:login.{student,parent,teacher}`).
- **Layout** (stacks vertically on mobile):
  - **Left Panel — Latest Star Points (student site only)**: one line per pilot from the last 24 hours, with masked name, grade, points and activity. The page hides the list when fewer than three pilots are left or the request fails, and never shows invented pilots.
  - **Right Panel — Sign-In Card**:
    - PlanetLogi Logo & Language Toggle (`EN` / `ID`).
    - **Login ID** (students) or **Email** (parents and teachers).
    - **Password** input with **Show / Hide** toggle button.
    - Sign-in button and a link to `/forgot-password`.
    - The demo login is only printed in development. Production builds leave it out, and `verify-web-portals.mjs` checks that.
- **Post-Login Routing**: Redirects to `redirect` query param if valid internal path, otherwise `/[locale]/dashboard`.

---

## 2. Persistent Navigation Shell & Student Dashboard (`/dashboard`)

### 2.1 Persistent Top Navigation Bar
- **Left Cluster**:
  1. **PlanetLogi Logo** (links to `/dashboard`).
  2. **Subject & Plan Switcher Dropdown** (e.g., `Galaxy Math Premium ▾`): Launches with **Math** active; architecture supports future expansion subjects (Science, English, etc.) cleanly via feature flags.
- **Primary Navigation Links**:
  1. **Home** (`/dashboard`)
  2. **Report** (`/report/proficiency`)
  3. **Leaderboard** (`/leaderboard`)
  4. **Achievement** (`/achievement/daily-badges`)
  5. **Events** (`/events`)
- **Right Utility Cluster** (auto-collapses secondary actions—and primary navigation links at narrower widths—into a **3-dot overflow menu** on viewports `<1280px`):
  1. **Orbit Streak Counter** (glowing flame icon + active streak count; links to `/streak/daily-orbit`).
  2. **Bonus Gift Icon** (cosmic gift capsule; opens Daily Login / Mystery Bonus modal when claimable).
  3. **Notification Bell**: Popover dropdown listing only what happened or can be done now: an incoming Star Duel, an assignment that was not started, the Sunday Meteor while it is open and not finished, today's gift until it is taken, and a reached weekly goal. Displays localized *"No new notifications!"* when empty.
     - The list is worked out on every request from the data of those modules (`apps/api/internal/modules/notifications`); nothing is stored but the IDs that were read (`phase2_state`, module `notifications_read_v1`). An item disappears by itself once there is nothing left to do.
     - The API sends a type and values; the web app writes the text in the active language. Pressing a message marks it as read and opens its page.
     - To add a message: a type and a source in `notifications/`, then its icon, target and `social:shell.notifications.<TYPE>` texts in the web app.
  4. **9-Dot App Launcher**: Quick-jump grid modal linking directly to:
     - **Space Academy** (`/academy`)
     - **Star Duels** (`/star-duels`)
     - **Daily Orbit** (`/daily-orbit`)
     - **Sunday Meteor** (`/events/sunday-meteor`)
     - **AstroQuiz** (`/astro-quiz`)
     - **Assignments** (`/assignments`)
     - **Brain Galaxy** (`/brain-galaxy`)
     - **Planet Stories** (`/stories`)
     - **Galaxy Training** (`/training`)
  5. **Account Menu Chevron**: Dropdown with:
     - **Edit Avatar** (`/profile-settings/avatar`)
     - **Edit Profile** (`/profile-settings/profile`)
     - **Settings** (`/profile-settings/settings`)
     - **My Subscription** (`/profile-settings/subscription`)
     - **Help** (`/help`)
     - **Logout**

### 2.2 Dashboard 4-Pillar Hub (`/dashboard`)
- **Left Column — Student Profile Card**:
  - Current **Avatar** (clickable → Edit Avatar), Student **First Name**, **Grade Badge** (`Grade 1`–`Grade 6`), and **Pilot XP Level Pill** (`Lvl 1`–`Lvl 100`, clickable → `/exp-level` showing full XP curve, next milestone rewards, and rank title).
  - **My Astro Buddy** preview widget linking to `/astro-buddy`.
  - **PlanetLogi Live Classes / Academy Info** tooltip/card (optional future live tutoring info).
- **Center Area — 4-Pillar Navigation Tabs**:
  1. **Star Challenges**: Cards for *Daily Orbit*, *Super Nova Challenge*, *Star Duels*, and *Sunday Meteor*.
  2. **Galaxy Training**: Quick launch to *Missions (6 Curricula)*, *HOTS Constellation Wheel*, *AstroQuiz*, and *Assignments*.
  3. **Space Academy**: Resume last lesson + browse Grade topics & Star Scrolls earned.
  4. **Cosmic Fun**: Quick launch to *Planet Stories*, *Brain Galaxy* (showing remaining daily minutes), *My Astro Buddy*, and *Galaxy Showcase*.
- **Right Panel — Live Currency & Daily Progress Widget**:
  - Displays **Today's Star Points (SP)**, **Total SP**, and **Astro Coins (AC)** balance with info tooltips explaining how each currency is earned and spent.

---

## 3. Daily Orbit (`/daily-orbit`)

The core daily habit loop engineered to take **15–20 minutes**.

- **Operating Hours**: Open **`06:00 – 22:00`** daily in the student's configured timezone. Outside this window, the page displays a friendly cosmic sleeping screen (*"Our planets are recharging! Come back at 6:00 AM."*) while still allowing students to review past worked solutions.
- **10-Question Progression Path** across 3 escalating reward stages:
  - **Q1–Q3** (*"Launchpad Warmup"* — Circle nodes): **1 SP** each
  - **Q4–Q5** (*"Asteroid Hop"* — Circle nodes): **1 SP** each
  - **Q6–Q8** (*"Nebula Push"* — Hexagon nodes): **2 SP** each
  - **Q9–Q10** (*"Supernova Finale"* — Star nodes): **3 SP** each
  - **Max Daily Orbit SP**: `3(1) + 2(1) + 3(2) + 2(3) = 17 SP`
  - **Completion Bonus**: **+5 Astro Coins (AC)** upon completing all 10 questions.
- **4 Progressive Difficulty Tiers** (accessible via Tier Modal):
  1. **Elementary** (Default / Unlocked)
  2. **Intermediate** (Unlocks at **15 total SP**)
  3. **Advanced** (Unlocks at **50 total SP**)
  4. **Master** (Unlocks at **100 total SP**)
- **Which questions come up**:
  - The path differs per student and per day, and stays the same after a reload. It avoids the skills of the last days, so every skill that fits the tier and curricula comes round within two weeks.
  - Within a day no skill comes twice and one topic gives at most two questions, or three where a level has question types in a few topics only. A changed question keeps to the limit of three.
  - The level never goes down along the path. Each tier has a fixed mix of levels per grade (`dailyorbit/bands.go`), because the grades have very different numbers of question types per level. At least seven of the ten questions are of the tier's own levels, and each tier is harder on average than the one before. Levels of the tiers (Elementary / Intermediate / Advanced / Master): grade 1 `1–2 / 1–2 / 2–3 / 2–3`, grade 2 `1–2 / 2–3 / 2–3 / 3–4`, grade 3 `2–3 / 2–3 / 3–4 / 3–4`, grade 4 `2–3 / 2–3 / 3–4 / 3–4`, grade 5 `2–3 / 3–4 / 3–4 / 4–5`, grade 6 `2–4 / 3–4 / 4–5 / 4–5`. Two tiers with the same levels differ in the share of harder questions. Questions below the tier's levels are logged (`daily orbit tier filled from below`).
  - When the chosen curricula have too few skills of a level that the tier needs, questions of that level from the grade's other curricula are added, and the page says so. The chosen curricula go first. One with fewer than ten skills may put up to three questions of the tier's levels or above on the path beyond the mix, so that they come up in every tier, but never so many that two tiers become equally hard.
  - The optional level check places a child in Master only if it asked a question of level 4 or 5. Grades 1 and 2 stop at Advanced.
  - Choosing another tier or curriculum replaces only the questions that are not answered yet. Going back to the first choice brings the first questions back.
- **Active Curriculum(s) Filter Popover**:
  - Allows toggling active question pools for Daily Orbit: **HOTS** and **Singapore Math MOE (G1–G6)** enabled by default, plus **Kurikulum Merdeka**, **Cambridge Primary 0096**, and **Challenging Maths**.
- **Today's SP Breakdown Dropdown**:
  - Summarizes today's points by source: *Daily Orbit*, *Star Duels*, *Sunday Meteor Challenge*, and *Today's Total SP*.
- **Question Management — "Change Question" (Max 3 Edits/Day)**:
  - Before submitting an answer on any Daily Orbit question, student may click **Change Question** (remaining count `3/3` displayed) and choose:
    1. *Make it easier*
    2. *Make it harder*
    3. *Change topic*
  - *Easier* and *harder* select an unused question from the student’s active curricula at a strictly lower or higher level, at most one level outside the tier. *Change topic* keeps the level and tier while changing the topic. Choices with no eligible question are unavailable and do not use a change. Swapped-out questions cannot return that day. The reward is the lower of the slot reward and the replacement level (capped at 3 SP), shown before selection and enforced by the server.
- **Single-Attempt Lock & Skip Mechanics**:
  - Submitting an answer locks the question permanently (server rejects repeat submissions with `HTTP 409 Conflict` / `400`).
  - Clicking **Show Answer** before submitting opens a **Skip Question Confirmation** modal warning that **0 SP** will be earned for that question; confirming reveals the full worked solution and marks the node skipped.

---

## 4. Orbit Streak & Cryo Shields (`/streak/daily-orbit`)

- **Daily Milestone Rule**: Answering **at least 5 questions correctly** in Daily Orbit advances the streak by +1 day.
- **Nova Pet Growth Tracker**: Visual cosmic companion evolves across streak milestones (e.g., Egg → Spark → Hatchling → Star Fox → Cosmic Phoenix) with daily progress ring (`X / 5 correct today`).
- **Cryo Shields (Streak Freeze)**:
  - Student can store up to **3 Cryo Shields**.
  - If a student misses a calendar day, 1 Cryo Shield is automatically consumed at midnight to preserve the streak without penalty.
  - **Top-Up / Info Modal** explains auto-protection and how shields are earned (streak milestones, Supply Pods, or Astro Coins).
- **Monthly Orbit Calendar**: Color-coded monthly view showing Completed days (flame), Cryo-Protected days (crystal shield), and Missed days.
- **Daily Reminder Toggle**: *"Turn on Reminder"* requests browser Web Push notification permission (or in-app reminder time preference).

---

## 5. Super Nova Challenge (`/super-nova`)

- **Schedule**: Open **`06:00 – 22:00`**, **Monday – Saturday**.
- **Weekly Diamond `S` Score**: Aggregates weekly points from both modes to feed the weekly *Super Nova* leaderboard.
- **Mode 1: Super Sight (`/super-nova/super-sight`)**:
  - Spot-the-difference visual cognition puzzle using galaxy/kid illustrations.
  - **Rules**: **5 differences** per puzzle, **max 5 wrong taps/attempts**, **10 pts per difference found**, **5-minute countdown limit**.
  - **Every Find Counts**: At 0:00 the page ends the round itself (`POST /api/v1/super-nova/super-sight/finish`) and shows the result. Going back to the hub during a round asks first, then ends it the same way. A round that nobody finished (closed tab, flat battery, no connection) is recorded by the server when the hub is opened or a new round starts, with the time of its deadline and in the week it was played. A round without a single find that was left or ran out unattended is not recorded. The session carries an `endReason` (`completed`, `too_many_wrong`, `time_up`, `left`), and a tap after the deadline is never shown as wrong.
  - Includes **Score History** table.
- **Mode 2: Super Warp (`/super-nova/super-warp`)**:
  - Rapid-fire **2-minute timed math sprint** tailored to the student's grade.
  - **Rules**: **1 pt per correct answer**, **auto-skips after 10 seconds** per question with **no penalty**.
  - Two entry modes: **"Practise First"** (unranked warmup) and **"Challenge Now"** (ranked attempt).
  - **Fair Pause Mechanic**: Clicking *Pause* takes effect **after the current question** finishes so students cannot freeze a question to calculate offline. The pause runs on the **server clock** (`POST /api/v1/super-nova/super-warp/pause` and `/api/v1/super-nova/super-warp/resume`, max 3 per sprint): the time that was left is kept. Both requests carry the number of the pause (`pause`, from 1), so the current one can be repeated after a lost reply, and one that is late or skips a number is refused (409). The question stays hidden until the server answers; if a resume gets no answer, the page plays on with the waiting time taken off its own clock, because the server's clock may already be running. The page never waits longer than the sprint has left: at zero it sends the answers.
  - **Time Is Up**: Answers that reach the server after the deadline score 0 and come back with `expired: true`; the page then says that the time was up instead of "0 questions solved".
  - **Answers Shown Afterwards**: The reply to an on-time finish lists every question with the student's answer and the worked solution (`review`). Nothing about the solutions is sent while the sprint runs. An answer that is completely typed when the 10 seconds end counts.
  - **Answer Inputs & Pictures**: Super Warp, Speed Drill, Star Duels and Sunday Meteor draw a question with the shared `QuestionStem` (text plus its diagram) and `AnswerFields` (labelled boxes with prefix/suffix, or options). In Super Warp one tap on an option is the answer.
  - **Frozen-Snapshot Finalization & Idempotent Retry**: Once the first finish request is triggered (manual finish, final-question submit, or timer expiry), the client immediately freezes an immutable snapshot of submitted answers (merging any non-empty current input), stops both sprint and question timers, and locks out gameplay input so students cannot enter extra answers the server silently ignores. On finish failure—including reward-recording `503` failures and ambiguous network timeouts or disconnects—the exact frozen snapshot is preserved with a localized (`en` & `id`) error alert and Retry control that resubmits the identical snapshot. Server-side grading freezes the on-time score and handles already-finalized retries idempotently without re-grading new answers or double-counting weekly `S` score or history.
  - Includes **Score History** table.

---

## 6. Galaxy Training / Self-Practice (`/training`)

Offers **6 Structured Curriculum Tracks** (detailed pedagogically in `docs/04-curriculum-and-pedagogy.md`):
1. **Kurikulum Merdeka** (Grades 1–6)
2. **Singapore Math MOE** (Grades 1–6, via **Change Grade** selector; categorized into *Core Topics*, *Word Problems*, and *Challenging*)
3. **Cambridge Primary 0096** (Grades 1–6)
4. **Challenging Maths** (Olympiad/Enrichment)
5. **HOTS Constellation Wheel** (`/training/hots`):
   - Interactive **4-Quadrant Heuristic Wheel** covering **9 problem-solving strategies** across **3 Age Bands** (`6–9`, `8–11`, `10–13`):
     - *Using a Representation*: Draw Diagrams, Draw Models, Make a List
     - *Walking Through the Process*: Act It Out, Work Backwards
     - *Making a Guess*: Guess & Check, Look for Patterns
     - *Changing the Problem*: Make Supposition, Simplify the Problem
6. **Real-World Explorer Series** (`/training/explorer-series`):
   - Competition-style & student-inspired real-world math challenges organized by year & division (**Junior** G1–G3 & **Senior** G4–G6).

### Skill List View Modes & Indicators
Students can toggle every curriculum skill list between two visual modes:
- **High Score Mode**: Shows **3-star rating** per skill (best 10-question session score scaled `0/10` → 0–3 stars) + **5-level difficulty meter**.
- **Proficiency % Mode**: Color-coded mastery badges:
  - **Mastery** (`80–100%`, Emerald)
  - **Competent** (`60–79%`, Blue)
  - **Beginning** (`0–59%`, Amber)
  - **Incomplete** (`<10 questions answered`, Slate)
  - Displays **Your Proficiency % (`X out of Y`)**; only shows **PlanetLogi Avg** (`PlanetLogi Avg: X%` / `Rata-rata PlanetLogi: X%`) beside it when a real value computed from qualifying student data is available (`>= 10` attempts per student, minimum `50` qualifying students per skill, refreshed nightly), and hides it when `nationalAvgPct` is `null` — never displays a static or fallback benchmark as an average.
- Each skill row includes direct **Video Tutorial** modal button and **Practice** CTA (launches a 10-question Galaxy Training session with progress bar *"Complete 10 questions to unlock rewards"*).
- **Mistake Bank**: wrong answers from practice, Super Warp, Star Duels and AstroQuiz papers are kept for another try; questions left open are not. The newest mistake comes first. A mistake is mastered after right answers on **two different days** in the student's time zone, and each retry after the first uses new numbers for the same kind of question. The first retry is the question that went wrong; hand-written questions stay as they are. Mistakes of a duel appear when its review opens.
- **Speed Drill** goes on after a reload or a visit to another page. Going to another tab of the page or following a link uses one of the three pauses. A reload or a closed browser uses none, so the clock runs on, as it does without a pause left. `GET /api/v1/training/speed-drills/active` finds the running drill on another device.

### Answering Once & Session Review
- **Only the first answer to a question counts.** A second submission (another tab or device, or a repeated request) is not graded: `POST /api/v1/training/sessions/submit` returns the stored result with `alreadyAnswered: true` and the first answer in `submittedAnswer`, and changes no totals. The page shows the first answer, and says that it is the first one when the child just sent something else. (Sessions from before answers were stored have no first answer to return and are graded as before.)
- **Next Question** opens the next question without an answer, then any that were jumped over, then the review.
- **Session Review** always loads the current state after an answer or a flag. It shows the question with its picture, if it has one, the child's answer, the correct answer and the steps.

---

## 7. Space Academy (`/academy`)

Structured video-and-guided-practice curriculum designed for first-time concept learning.

- **Topic Hub**: Grid of Grade-level topic cards (e.g., ~30 topics per grade such as *Whole Numbers 1–2*, *Addition & Subtraction*, *Fractions*, etc.), each displaying **Star Scrolls** earned (`0 out of 14`).
- **Lesson List (Inside Topic)**: Lists sequential lessons with age tags (e.g., `6–8`) and completion percentage (`0%–100%`).
- **4-Stage Lesson Activity Timeline**:
  1. **Story Launch (*Fun with Math*)**: Short animated/embedded story video introducing the math concept in a real-world or cosmic setting.
  2. **Watch & Learn**: Concise instructional concept video(s) with bilingual subtitles/audio track.
     - Some lessons have an authored interactive walkthrough or playable story movie, shown while a real video is missing. Other lessons without a video show a placeholder. A real video always takes its own stage.
     - Story movies (`g1-mm-l1`, `g1-mm-l2`, `g1-mm-l3`, `g1-n10-l1`, `g1-n10-l2`, `g1-n10-l3`, `g1-n10-l4`, `g1-n10-l5`, `g1-n10-l6`, `g1-n10-l7`, `g1-sh-l1`, `g1-sh-l2`, `g1-sh-l3`, `g1-sh-l4`, `g1-sp-l1`, `g1-sp-l2`, `g1-sp-l3`, `g1-sp-l4`, `g1-sp-l5`, `g1-tg-l1`, `g1-tg-l2`, `g1-tg-l3`, `g1-tg-l4`, `g1-tg-l5`, `g1-tg-l6`, `g1-tg-l7`, `g1-wn-l1`, `g1-wn-l2`, `g1-wn-l3`, `g1-wn-l4`, `g1-wn-l5`, `g1-wn-l6`, `g1-wn-l7`, `g2-bm-l1`, `g2-tm-l1`, `g3-ap-l1`, `g3-md-l1`, `g4-dec-l1`, `g4-fm-l1`, `g5-rv-l1`) cover stages 1 and 2 together. Ali the Star Explorer tells the story, and the movie waits at each challenge until the learner solves it. A movie can carry more challenge sets for "Watch again" (`replays`), as `g1-mm-l1`, `g1-mm-l2`, `g1-mm-l3`, `g1-n10-l1`, `g1-n10-l2`, `g1-n10-l3`, `g1-n10-l4`, `g1-n10-l5`, `g1-n10-l6`, `g1-n10-l7`, `g1-sh-l1`, `g1-sh-l2`, `g1-sh-l3`, `g1-sh-l4`, `g1-sp-l2`, `g1-sp-l3`, `g1-sp-l4`, `g1-sp-l5`, `g1-tg-l1`, `g1-tg-l2`, `g1-tg-l3`, `g1-tg-l4`, `g1-tg-l5`, `g1-tg-l6`, `g1-tg-l7`, `g1-wn-l3`, `g1-wn-l4`, `g1-wn-l5`, `g1-wn-l6`, `g1-wn-l7`, `g4-dec-l1`, `g4-fm-l1` and `g5-rv-l1` do. The first play always has the same numbers. Challenge answers are practice only and award nothing.
     - A movie plays in focus mode: it fills the screen, so the picture, subtitle and every button are in view without scrolling. The close button, Escape and the phone's back button return to the lesson and keep the progress.
     - Movies have narration and sound effects, and no background music. Movies set outdoors can also play quiet sounds of the place, such as birds, a river or crickets.
  3. **Do & Learn**: Interactive 4–6 question guided drill using the Space Academy Question Player (`Save`, `Check Answer` → `Try Again` on wrong answer to encourage mastery) awarding **Star Scrolls**.
  4. **Mission Self-Check**: Interactive learning-objective checklist (e.g., *"Count on to 10"*, *"Write numbers 0–10 in numerals and words"*) with a direct button to jump into **Galaxy Training** for extra practice.
- **Catalog Generation**: The Go lesson catalog (`apps/api/internal/modules/academy/catalog_gen.go`) is generated deterministically from `content/academy/g1-g6-lessons.json` (validated against `content/curricula/g1-g6-curricula.json` and `mathengine.Registry()`); run `make academy-generate` (or `cd apps/api && go generate ./internal/modules/academy`) after editing the manifest. Per-lesson media URLs/IDs remain separate in `apps/api/internal/modules/academy/media.json`.

---

## 8. Planet Stories (`/stories`)

- **6 Grade Worlds Dropdown**:
  - Grade 1: *Terra Pebble*
  - Grade 2: *Planet Tropica*
  - Grade 3: *Planet Aquaris*
  - Grade 4: *Planet Crystalia*
  - Grade 5: *Planet Lumina*
  - Grade 6: *Planet Solaris*
- Each world contains an opening and two follow-up chapters, each with 20 authored pages in English and Indonesian. Switching languages keeps the same chapter access and page bookmark for that student.
- **Horizontal Chapter Timeline**:
  - **Opening Chapter** (e.g., *Ali the Star Explorer*) is **unlocked free by default** for every planet.
  - Subsequent story arcs (**Prologue / Chapter 1 / Chapter 2 / ...**) unlock for **20 Astro Coins (AC)** each.
- **Illustrated Digital Storybook Reader (within `/stories`)**:
  - ~20-page illustrated picture book with arrow/keyboard page navigation, bottom page-thumbnail strip, bilingual text overlays driven by the active `en`/`id` app locale, and optional TTS narration.
  - Saved page bookmarks resume across devices and locales; locked chapters cannot be opened or bookmarked until unlocked for 20 AC.
  - Links to **PlanetLogi Book Club** reading challenges.

---

## 9. AstroQuiz (`/astro-quiz`)

Structured exam and revision paper hub across **Grades 1–6**:
- **3 Paper Categories**:
  1. **Essential Skills** (Topic-by-topic revision papers)
  2. **Top School Year-End Papers** (Full exam-style mock papers, e.g., `Math-F1`, `Math-I1`)
  3. **HOTS Papers** (Heuristic papers grouped by strategy & age band)
- **Weekly Supply Pod Reward**: Completing any paper before the weekly deadline (Sunday `23:59` local time) awards **1 Supply Pod per week** containing up to **5 Astro Coins (AC)**.
- **Exam Player & Printable Mode**:
  - Live elapsed timer (`00:00:00`), 20-question Proficiency sidebar, answers saved to the student's account per question (**Save & Next**) and whenever the paper is left (back, another page, reload, closed tab), a warning before leaving when a save fails, **Save Progress**, **Submit** (*"Submit paper to see the solutions"*), and **Print Worksheet** (`/astro-quiz/print/[id]`) rendering an ink-friendly A4 printable layout.

---

## 10. Assignments (`/assignments`)

- **My Assignments (`/assignments`)**:
  - Tabs: **All**, **Complete**, **Incomplete**.
  - Filters: **Assigned Year** (e.g., `2026`), **Assigned By** (`All`, `PlanetLogi`, `Parents`, `Teachers`), and **Refresh** button.
  - Shows due date, progress (`X/Y questions`), assigned by badge, and reward (`AC` + `XP`).
- **Create Personalised Assignment (`/assignments/parent-assign`)**:
  - Parent-accessible builder (gated when accessed by child or opened directly from Parent Portal) allowing selection of specific questions per skill with live child proficiency tags to generate targeted practice homework.

---

## 11. Social Features: Star Duels, Star Crew & Galaxy Leaderboards

### 11.1 Star Duels — 1v1 Peer Challenge (`/star-duels`)
- The lobby lists unfinished outgoing and accepted duels, even at zero energy. Resume reopens the same questions without charging energy. Typed answers are kept on the device per account and duel (`localStorage`, `pl_duel_<account>_<duel>`) until the duel is sent. If a reward is pending after grading, retry saves the frozen result without asking for new answers.
- After a failed submission, the player checks the refreshed lobby. A frozen grade offers only the save-result action. When grading rolled back, the student can edit the original answers and resubmit.
- If the lobby cannot load, show a retry action and withhold launch controls until the server confirms the balance.
- **Daily Energy Cap**: **3 energy cells per day** (prevents grinding; resets midnight user TZ).
- **Tabs**: **New Challenge**, **Incoming**, **History**, **Rules** (`?tab=incoming` opens a tab directly).
- **Choosing an opponent**: **All Pilots**, **My Classmate** and **My Star Crew** only filter the list (crewmates and classmates come first, at most 30 pilots). A duel starts from the card of a pilot or with the separate **Random Pilot** button (same-grade opponent, masked identity).
- **Confirmation first**: starting and accepting a duel both ask for confirmation and show the energy left. The energy cell is used as soon as the student confirms. Sending a duel with empty boxes asks for confirmation too.
- Awards **Star Points (SP)** based on duel score & win bonus (counted in Today's SP breakdown).
- **Answers shown afterwards**: the result and **History** open a review with the student's answers and the worked solutions (`GET /api/v1/duels/{id}/review`). Whoever plays first gets it when the opponent has played too, or after 14 days, so that a pilot can't pass the answers on.

### 11.2 Star Crew — Best Friends Team (`/star-crew`)
- Creating, joining or leaving a crew commits both rosters and the student membership in one transaction. A concurrent change cancels the stale request. Rejoining repairs an earlier incomplete leave when the membership still points to the same crew.
- Each student receives a unique **9-digit Crew Code** to invite friends safely (no open chat, no public search by personal details).
- Crew members pool weekly SP to compete on the weekly **Star Crew** leaderboard.

### 11.3 Galaxy Leaderboards (`/leaderboard`)
- Updates every **5 minutes** via Redis-backed ranking snapshots.
- Subject switcher (`Math` active; multi-subject ready).
- **6 Open Challenges**:
  1. **Hero of the Day** (Daily `06:00–22:00`)
  2. **Top Brain** (Quarterly)
  3. **Champion Class** (Monthly)
  4. **Star Crew** (Weekly Mon–Sun)
  5. **Super Nova** (Weekly Mon–Sat, ranked by diamond `S` score)
  6. **Orbit Streak** (Daily `06:00–22:00`)
- Seasonal challenges are hidden until scheduled events and score sources are available.
- **Drill-Down Controls**:
  - Scopes: **My Class**, **My School**, **National** (e.g., *Indonesia Schools* / *Global*).
  - Views: **Show Top 50** and **See Who is Nearby** (`±5` positions around student). Rankings use the student’s grade, displayed beside the board title. The Hall of Fame is hidden while empty.
  - **Privacy**: Peer names are always masked (e.g., `Amr S.` or `Pilot A***`).

---

## 12. Collectibles, Customization & Brain Galaxy

### 12.1 Daily Star Badges (`/achievement`)
- Monthly calendar grid of collectible cosmic/math trivia cards. The first request omits month so the server selects the student’s local month. The picker displays that result until the student chooses another month.
- **4 Upgradeable Rarity Tiers** per day: **1★ Bronze**, **2★ Silver**, **3★ Gold**, **4★ Holographic** (upgraded by completing Daily Orbit + bonus milestones / future multi-subject challenges).
- Missed days of the current or previous calendar month can be unlocked retroactively for **20 Astro Coins (AC)**. The confirmation shows the current balance and blocks the button when it is too low. Older missed days show no price.
- Today's card links to Daily Orbit until it is earned, and coming days read "Coming soon". Neither is shown as missed. See [`05`](./05-gamification-social-and-safety.md) §2.2 for the card states.

### 12.2 My Astro Buddy (`/astro-buddy`) & Galaxy Showcase (`/showcase`)
- **Astro Buddy Builder**: Interactive SVG/layered alien-monster customizer:
  - **Body Shape**, **15 Cosmic Colors**, **Horns / Antennae / Ears**, **Eyes**, **Mouth**.
  - **2-Part Cosmic Name Generator**: ~50 kid-friendly adjectives (e.g., *Turbo, Starry, Cosmic, Nebula, Bouncy*) + student's first name (zero free-text profanity risk!).
- **Galaxy Showcase (`/showcase`)**: Shows up to 50 saved Astro Buddies for the selected grade across **Grades 1–6**, ranked by current wallet Star Points (API callers may pass `grade=0` for all grades, up to 50 entries total). Students need at least 1 SP and an explicitly saved creation; unsaved defaults and the legacy demo showcase do not appear. Each card uses a sanitized masked display name and rebuilds the Buddy name from an approved adjective and the public first name.

### 12.3 Brain Galaxy (`/brain-galaxy`)
- Interactive **HTML5 Galaxy Island** with **5 Cognitive Zones**:
  1. **Memory** (pattern & sequence recall)
  2. **Flexibility** (rule-switching & categorization)
  3. **Speed** (reflex arithmetic & visual matching)
  4. **Problem Solving** (spatial & logic puzzles)
  5. **Adventure** (multi-stage math exploration)
- **Strict Healthy Usage Guardrails & Authoritative Persistence (Server-Enforced)**:
  - **Durable Multi-Instance Storage**: Daily elapsed time (millisecond precision in `brain_galaxy_daily_trackers`), paid daily unlocks (`brain_galaxy_daily_unlocks`), owned game sessions (`brain_galaxy_game_sessions`), and verified high scores (`brain_galaxy_high_scores`) live exclusively in PostgreSQL under per-student advisory locks (`pg_advisory_xact_lock`) — surviving restarts and coordinating concurrent API instances with zero in-memory caches.
  - **Account, School & Parent Policies**: Policies are loaded live inside each transaction from `student_profiles` (`brain_galaxy_daily_cap_sec`, `brain_galaxy_window_start`, `brain_galaxy_window_end`, and school/classroom linkage). Base operating hours are **`08:00–18:00`** for School accounts (`school_id IS NOT NULL OR classroom_id IS NOT NULL`) and **`08:00–20:00`** for Individual accounts; parent settings can only tighten via window intersection (`max(baseStart, parentStart)` to `min(baseEnd, parentEnd)`). An inverted or empty effective window closes access all day, and the daily cap is clamped to **`0–25 minutes/day`**. Live cap/window tightening applies on the next reconciliation without decreasing already-recorded elapsed time.
  - **Explicit Idle Policy (`120s`) & Session/Date Reconciliation**: Every game entry creates a server-owned session bound to an immutable `(local_date, timezone, window_end_at, seed)`. Elapsed time is reconciled strictly from the server clock onto the session's **original `local_date`** (never client clocks and never today's tracker after midnight):
    - **Re-entry & Exit**: Exiting (`POST /api/v1/brain-galaxy/sessions/{sessionId}/exit` or `pagehide` keepalive) or entering a new game reconciles and closes any prior active session (`EXIT` or `SUPERSEDED`) before checking today's quota.
    - **Idle Timeout (`IDLE_TIMEOUT`)**: Active sessions credit at most **120 seconds (2 minutes)** past their last live game interaction (`last_seen_at`) and then auto-close at `last_seen_at + 120s`. Passive `GET /hub` polls reconcile elapsed time **without** extending `last_seen_at`, so abandoned tabs cannot keep the timer open.
    - **Closed-Window & Midnight Rollover Behavior**: Mid-session window close (`WINDOW_CLOSED`) reconciles play time up to the window boundary before rejecting live periodic heartbeats with `403`. Past-midnight or closed-window `final`/`exit` sync calls (including retries and late in-flight requests) reconcile strictly onto `session.local_date`, close the session idempotently (`DAY_ROLLOVER` / `WINDOW_CLOSED`), and return `200 OK` with both session-date stats and `currentLocalDate` / `currentRemainingSec` / `currentIsOpen` stats without altering today's tracker.
    - **Failure UX**: Failed same-day final/exit sync displays a localized alert with Retry and disables launching another game for that same date until synced; once the server's `localDate` rolls forward, `GET /hub` reconciles yesterday server-side and unlocks today's quota rather than permanently stranding the student behind yesterday's failed request. UI retry is a convenience only — server-side session records remain the sole timing authority.
  - **Atomic Entry Economy**: **1 Astro Coin (AC) per game per local day** (re-entering the same game later the same day is free). Prior-session reconciliation runs first; quota checking, daily unlock, session creation, and the AC debit execute atomically inside a PostgreSQL transaction using a savepoint (`SAVEPOINT`) so rejected entries (closed window, exhausted cap, or insufficient funds) commit prior time reconciliation without charging AC or unlocking the game. Non-transactional ledger fallbacks apply an idempotent compensating `+1 AC` refund if session persistence fails.
  - **Server-Authoritative Score Integrity**: Client-submitted numeric scores are ignored. `POST /api/v1/brain-galaxy/games/{gameId}/score` requires the student's server-issued `sessionId` and replays the submitted move transcript against the session's immutable server `seed` and duration-based rate bounds across all 5 mini-games. Once a session closes, its first verified score submission freezes `score_finalized = true` so subsequent retries are idempotent and cannot farm extra points.

---

## 13. Cosmic Events (`/events`)

- **Sunday Meteor Challenge**: Opens every **Sunday `06:00–22:00`** — special 10-question timed/themed challenge awarding bonus SP & AC.
- **Quarterly Creator Challenge**: Seasonal real-world problem-solving competition where students submit solutions (and optional problem ideas moderated via CMS) to win medals and be featured in the *Real-World Explorer Series*.

---

## 14. Progress Reports (`/report/proficiency`)

- **Proficiency Report Tab**:
  - Filters: All **6 Curricula** & **Grade Level (G1–G6)**.
  - Categorizes every skill into **Mastery (80–100%)**, **Competent (60–79%)**, **Beginning (0–59%)**, and **Incomplete (<10 Qs)** with expandable per-topic grids and "Practice Now" links that open that skill in Galaxy Training.
- **High Score Report Tab**:
  - Visualizes best scores across **star tiers** (`9–10`, `6–8`, `4–5`, `0–3` out of 10) for every skill with a finished 10-question session.
  - Skills with answers but no finished session are listed as *Practiced, No 10-Question Session Yet* with their recent correct answers; only skills without a single answer are *Not Practiced Yet*.

---

## 15. Account, Profile, Settings, Subscription & Help (`/profile-settings/*`)

- **Edit Avatar (`/profile-settings/avatar`)**: 8 illustrated cosmic & kid theme packs (*Space Pets*, *Cosmic Sea Creatures*, *Frost Explorers*, *Star Royals*, *Astro Dinos*, *Logi Crew*, *Mini Bots*, *Mecha Pilots*).
- **Edit Profile (`/profile-settings/profile`)**:
  - **Parent Profile**: Parent Name, Phone Number, Email (masked).
  - **Child Profile**: Avatar, First Name, School Name (with visible note of scheduled automatic grade promotion, e.g., *"Auto-promotes to Grade 2 on 1 Jul 2027"*), Current Grade, Birthday, Gender, Change Password, and link to Parent Portal.
- **Settings (`/profile-settings/settings`)** *(Parent-OTP gated when enabled)*:
  - Toggle **OTP Account Security**.
  - **Language Switcher**: **English (`en`)** and **Bahasa Indonesia (`id`)** (architecture extensible to additional languages).
  - Active **Daily Orbit Curriculum(s)** & **Star Duel Curriculum(s)** checkboxes.
  - Healthy screen-time & reminder preferences.
- **My Subscription (`/profile-settings/subscription`)**: Active plan name (e.g., *PlanetLogi Math Premium*), validity dates, billing history, and *Manage Subscription* CTA (Parent-gated).
- **Help (`/help`)**: Bilingual Help Center with searchable FAQs, video walkthroughs, and parent support contact form.
