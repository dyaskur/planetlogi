# 06 — Parent Portal, Teacher/School Portal & Admin Content CMS

> **Owner Tracks**: `BE`, `FE`, `ADMIN_CMS`  
> **Scope**: Complete functional specifications for the three supporting portals that power the PlanetLogi ecosystem alongside the Student Portal.

---

## 1. Parent Portal (`/parent/*`)

Designed for busy parents on both **mobile phones** and desktops to monitor progress, customize homework, and manage healthy digital boundaries in under 3 minutes.

### 1.1 Multi-Child Family Dashboard (`/parent/dashboard`)
- **Child Switcher**: Seamlessly toggle between multiple linked children (Grades 1–6) under one Parent account.
- **Weekly Snapshot Cards**:
  - Daily Orbit Completion (`X / 7 days this week`) & Current Orbit Streak + Cryo Shields left.
  - Questions Solved, Overall Accuracy %, and Total Study Time.
  - **Top 3 Strengths** (*Mastery 80–100%*) and **Top 3 Focus Areas** (*Beginning 0–59%*).
- **One-Click Action**: *"Assign Practice on Focus Areas"* pre-fills the Personalised Assignment Builder with questions targeting the child's weakest skills.

### 1.2 Detailed Skill & High-Score Reports (`/parent/reports`)
- Mirrors and expands the student's **Proficiency Report** and **High Score Report** across all 6 curricula and Grades 1–6.
- Includes **Mistake Review Drawer**: Parents can inspect recent incorrectly answered questions alongside the child's submitted answer and the visual worked solution so they can coach their child effectively at home.
- Weekly automated bilingual **Email / Push Progress Digest** (opt-in).

### 1.3 Personalised Assignment Builder (`/parent/assignments/new` & `/assignments/parent-assign`)
- Step 1: Select Child, Curriculum Track, and Grade Level.
- Step 2: Browse Topics & Skills displaying the child's live **Proficiency % badge** (`Mastery` / `Competent` / `Beginning` / `Incomplete`) right next to each skill.
- Step 3: Expand a skill to **preview and hand-pick specific questions** (or click *"Auto-Pick 5 Questions"*), see difficulty flames & bilingual preview.
- Step 4: Set Assignment Title, Due Date, and optional encouragement note → Click **Assign**.
- Child receives an immediate notification bell alert and sees the task under **My Assignments → Assigned by: Parents**.

### 1.4 Family Controls, Security & Billing (`/parent/settings`, `/parent/billing`)
- **OTP Security Toggle**: Protect sensitive account & setting changes with 6-digit OTP verification.
- **Language & Curricula**: Set child's default language (`en` / `id`), active Daily Orbit curricula, and Star Duel curricula.
- **Screen-Time & Healthy Limits**: Adjust Brain Galaxy daily cap (`0–25 min`), operating hours window, bedtime lock, and study reminder time.
- **Child Profile & Grade Override**: Edit name, birthday, school, reset child password, or override grade level.
- **Subscription & Invoices**: Manage Free/Premium plans, view payment receipts, and handle account data export / deletion requests.

---

## 2. Teacher & School Portal (`/teacher/*` — Phase 4 B2B)

Enables elementary schools (SD / Primary Schools) to deploy PlanetLogi across classes Grades 1–6.

### 2.1 School & Class Management (`/teacher/classes`)
- **School-Scoped Role Hierarchy (`school_memberships` & `classrooms.teacher_id`)**:
  - `TEACHER`: Bound directly to classrooms via `classrooms.teacher_id` (and scoped to their `school_memberships` rows when present). Teachers cannot read or mutate colleague classrooms or classrooms in another school (`403 Forbidden`), and cannot run academic rollover (`403 Forbidden`).
  - `SCHOOL_ADMIN`: Scoped strictly to schools granted via `school_memberships (school_id, user_id, role = 'SCHOOL_ADMIN')`. Unassigned `SCHOOL_ADMIN` accounts fail closed (`403 Forbidden`) on every endpoint. Cross-school reads, writes, teacher-classroom bindings, and rollovers are rejected with `403 Forbidden`.
  - `ADMIN`: Platform administrators may inspect classrooms across schools (optionally filtered by `?schoolId=`) and execute academic rollover only when targeting an explicit `schoolId` (`400 Bad Request` if omitted in PostgreSQL mode). Global multi-school rollover is disallowed.
- **Durable Classroom & Roster Persistence**:
  - Classrooms, rosters, memberships, bulk assignment deliveries, and academic rollover receipts persist directly in PostgreSQL (`schools`, `school_memberships`, `classrooms`, `student_profiles`, `classroom_bulk_assignments`, `classroom_bulk_assignment_deliveries`, `school_academic_rollovers`).
- **Roster Onboarding & Real Account Provisioning**:
  - **CSV Bulk Import** (`display_name,grade[,preferred_locale]`, supporting 500+ rows with physical line-number validation) provisions real, loginable student accounts inside a PostgreSQL transaction:
    - Generates kid-friendly unique `login_id`s and cryptographically random one-time temporary passwords (`star-xxxxxx`), hashed with `bcrypt` before storage. Plaintext temporary passwords are returned **only once** in the import response for Printable Student Login Slips and are never exposed on subsequent roster reads.
    - Generates unique 9-digit `crew_code`s, initializes `student_wallets` and `student_streaks`, and links `parent_account_id` to a locked per-school custodian account (`password_hash = '!locked-school-custodian'`, never usable for login).
  - The seed command always creates or reuses the demo school, parent and `pilot1`, including in production. It seeds staff accounts, school memberships, the `1-Alpha` classroom and pilot enrollment only when `SEED_DEMO_STAFF=true` and `APP_ENV != production`.
- **Calendar-Based Per-School Academic Rollover Policy**:
  - Each school configures `(academic_rollover_month, academic_rollover_day, timezone)` (default `07/01`, `Asia/Jakarta`). The server computes `currentCalendarAcademicYear` in the school's IANA timezone and enforces:
    - Target year strictly after `currentCalendarAcademicYear` (not yet due) → `409 Conflict`.
    - Target year strictly before `currentCalendarAcademicYear` (without an existing receipt) → `400 Bad Request`.
    - Only classrooms in the target school with `academic_year < targetAcademicYear` and active (`is_alumni = FALSE`) students in that school (or unassigned students with `next_promotion_date <= rolloverDate`) are updated: Grades 1–5 advance by +1 (syncing `daily_orbit_prefs.grade` and `next_promotion_date`), Grade 6 graduates to `is_alumni = TRUE` (`graduated_academic_year = targetAcademicYear`).
  - Durable idempotency is guaranteed across API instances and concurrent retries by row-locking `schools` (`SELECT ... FOR UPDATE`) and recording a primary-key receipt in `school_academic_rollovers (school_id, academic_year)` alongside an `audit_logs` entry (`SCHOOL_ACADEMIC_ROLLOVER`). Repeating a completed `(school_id, academic_year)` returns `alreadyRan: true` without mutating grades again.

### 2.2 Class Analytics & Mastery Heatmap (`/teacher/analytics`)
- **Real Progress-Driven Class Proficiency Matrix**: Computed live from PostgreSQL `training_skill_stats` (`recent_window_count > 0`) for active (non-alumni) students in the classroom across the authoritative curriculum skills for the classroom's grade from `mathengine.TemplatesForGrade`.
- When no student has attempted a skill yet, the API honestly returns `attemptedCount: 0`, `avgMasteryPct: 0`, `weakCount: 0`, and `strongCount: 0` (never synthetic placeholder numbers).
- Highlights *"Focus topic (>40% need support)"* whenever `weakCount / attemptedCount > 0.4`.
- Exportable **CSV / PDF Class Progress Report** for parent-teacher conferences.

### 2.3 Bulk Assignments & Class Leaderboards (`/teacher/assignments`, `/teacher/leaderboard`)
- Teachers select one or more **grade-validated real curriculum skill codes** derived from `mathengine.TemplatesForGrade` (synthetic identifiers like `g3_fractions` or cross-grade skill codes are rejected with `400 Bad Request`).
- Creating a bulk assignment writes a `classroom_bulk_assignments` header (with optional `requestId` idempotency) and atomically merges real `TEACHER` assignment records into every active (non-alumni) student's durable `phase2_state` (`module = 'assignments'`) document, tracking delivery links in `classroom_bulk_assignment_deliveries`.
- Real completion progress (`completedCount / assignedCount`) is aggregated directly from persisted student assignment completion state (`phase2_state`).
- View Class & School leaderboards (Champion Class, Hero of the Day, Orbit Streak) and optionally pause/resume class leaderboard visibility during exam weeks.

---

## 3. Admin & Bilingual Content CMS (`/admin/*`)

Internal operations portal (`ADMIN` & `CONTENT_EDITOR` roles) allowing non-engineers to scale PlanetLogi's bilingual library and live operations safely.

### 3.1 Bilingual Question & Procedural Template Studio (`/admin/questions`)
- **Side-by-Side `en` / `id` Editor**: Edit stem, hints, TTS pronunciation overrides, input boxes, and step-by-step worked solutions simultaneously.
- **Live Question Player Preview**: Renders the exact student view (including mobile/tablet toggle and interactive grading test) before publishing.
- **Procedural Template Sandbox**: Test generator constraints across 50 random seeds to verify zero invalid numbers, zero divide-by-zero errors, and crisp diagram rendering.
- **Workflow States**: `DRAFT` → `IN_REVIEW` (Pedagogy + Bilingual QA) → `PUBLISHED` → `ARCHIVED` (versioned so historical student attempts never break).

### 3.2 Curriculum, Academy, Quiz & Story Managers (`/admin/content/*`)
- **Curriculum Tree Manager**: Map canonical skills into the 6 curriculum tracks, reorder topics, set difficulty (`1–5`), and attach video tutorial links.
- **Space Academy Manager**: Compose Topics and 4-step Lessons (*Story Launch*, *Watch & Learn*, *Do & Learn* question sets, bilingual *Self-Check* checklists).
- **AstroQuiz Paper Builder**: Assemble 15–20 question revision/exam/HOTS papers, set weekly Supply Pod deadlines, and test A4 Print preview.
- **Planet Stories Manager**: Upload ordered ~20-page illustrations per chapter, author bilingual page captions/narration, and configure unlock cost (`0 AC` for Opening Chapter, `20 AC` for subsequent chapters).
- **Super Sight & Badge Trivia Manager**: Upload spot-the-difference image pairs with visual bounding-box editor (5 target zones) and manage the 365-day bilingual Daily Star Badges trivia calendar.

### 3.3 Live Ops, Events & Moderation (`/admin/ops/*`)
- **Event Scheduler**: Configure seasonal leaderboard events (*Zodiac Warp*, *Comet vs Meteor*, *Star Academy Cup*, *Galactic City Race*), Sunday Meteor Challenge question pools, and Quarterly Creator Challenges.
- **Student Feedback Triage Queue**: Lists every *"Report / Feedback"* ticket submitted from the Question Player (linked directly to Question ID, seed, locale, and student comment) with status workflow (`OPEN` → `FIXED` → `DISMISSED`).
- **Support & Audit Logs**: Impersonation-free read-only support diagnostics, subscription adjustment logs, and immutable audit trail of all Admin/CMS actions.
