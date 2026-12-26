# PlanetLogi Objective Matrix & Gap Batches (Grades 1–6, All 6 Tracks)

> **Review Status:** `PENDING_HUMAN_REVIEW` across all rows — this document records repo-verified coverage against `origin/main` revision `11d7c68`. **Zero human educator or bilingual QA approvals are claimed.**  
> **Curriculum Source Policy:** All objectives are derived strictly from PlanetLogi's own specification ([`docs/04-curriculum-and-pedagogy.md`](../../../docs/04-curriculum-and-pedagogy.md) §§1–3) and original authoring. No external proprietary syllabi or copyrighted items are scraped or copied.  
> **Baseline Reference:** On `11d7c68`, the automated audit ([`sample-report.md`](./sample-report.md)) reproduces PR #107 (`172` distinct skills, `465` track memberships, Indonesian `KURIKULUM_MERDEKA` counts `20/24/20/21/17/18`).

---

## 1. Worked Deep-Dive: Grade 1 Indonesian (`KURIKULUM_MERDEKA` — Fase A)

Per issue #123, **G1 Indonesian Number Sense** and **G1 Indonesian Graph Data** are worked through first to establish the objective-mapping pattern for human educator review and subsequent batches.

### 1.1 G1 Indonesian — Number Sense (`Bilangan`)

| Obj ID | Strand / Sub-Strand | Prerequisite | Assessable Objective (Original PlanetLogi Spec) | Existing Skill Code(s) | Primary Template / Optional Variants | Academy Lesson & Teaching Mode (EN/ID) | Source | Review Status |
|---|---|---|---|---|---|---|---|---|
| `KM-G1-NS-01` | Whole numbers 0–10: counting concrete objects | None (entry objective) | Count 0–10 displayed objects with one-to-one correspondence and record the matching numeral | `num-count-objects-10` | `g1_count_objects_10` *(variants: none)* | `g1-n10-l1` (worked-example only) | `docs/04` §2 (G1 Number & Operations) | `NEEDS_ALIGNMENT_REVIEW` — generator samples `3..10` only; omits counts `0, 1, 2` |
| `KM-G1-NS-02` | Whole numbers 0–10: zero concept | `KM-G1-NS-01` | Identify `0` as representing an empty set or zero remaining objects after taking all away | `num-concept-zero` | `g1_count_to_zero` *(variants: none)* | `g1-n10-l2` (worked-example only) | `docs/04` §2 (G1) | `PENDING_HUMAN_REVIEW` — text-only stem (`nil` diagram); consider adding empty-set visual |
| `KM-G1-NS-03` | Whole numbers 0–10: numerals & words | `KM-G1-NS-01` | Match numerals `0–10` to Indonesian/English number words and vice versa | `num-words-10` | `g1_number_words_10` *(variants: none)* | `g1-n10-l5` (worked-example only) | `docs/04` §2 (G1) | `NEEDS_ALIGNMENT_REVIEW` — samples `1..10` only (omits `0`/nol) and only tests numeral→word direction |
| `KM-G1-NS-04` | Whole numbers 0–20: 1 more / 1 less & before/after | `KM-G1-NS-01` | State the number 1 less and 1 more (and immediately before/after) for a given whole number up to 20 | `num-one-more-less`, `num-before-after-20` | `g1_one_more_less`, `g1_before_after_20` | `g1-n10-l3`, `g1-wn-l3` (worked-example only) | `docs/04` §2 (G1) | `NEEDS_ALIGNMENT_REVIEW` — check whether `num-one-more-less` (up to 19) and `num-before-after-20` (5–19) need distinct G1 IDs or a clearer progression boundary |
| `KM-G1-NS-05` | Ordinal position | `KM-G1-NS-01` | Identify ordinal positions (1st–10th / pertama–kesepuluh) from a specified left/right reference | `num-ordinal-position` | `g1_ordinal_position` *(variants: none)* | `g1-n10-l4` (worked-example only) | `docs/04` §2 (G1) | `PENDING_HUMAN_REVIEW` — verify Indonesian ordinal wording and direction cues |
| `KM-G1-NS-06` | Number bonds within 10 | `KM-G1-NS-01`, `KM-G1-NS-02` | Decompose and compose numbers up to 10 into part-whole pairs (`a + b = 10` and `a + b = n` for `n ≤ 10`) | `GAP` *(partial variant only)* | Variant `g1_number_bonds_10` attached under `num-add-within-20` (not standalone skill!) | None (no dedicated Academy lesson) | `docs/04` §2 (G1: number bonds) | `GAP_PLANNED` — standalone skill & visual part-whole bond lesson missing from `KM` catalog |
| `KM-G1-NS-07` | Comparing & ordering numbers 0–20 | `KM-G1-NS-04` | Compare two numbers and order 3–4 numbers from smallest to greatest (or reverse) within 20 using `<`, `>`, `=` | `num-order-within-20` | `g1_order_numbers_20` *(variant `g1_compare_numbers_mcq` sits under `num-place-value-100`)* | `g1-wn-l4` (worked-example only) | `docs/04` §2 (G1: comparing & ordering) | `NEEDS_ALIGNMENT_REVIEW` — comparison MCQ variant is attached to `num-place-value-100` rather than dedicated compare objective |
| `KM-G1-NS-08` | Whole numbers 21–100: counting, numerals & words | `KM-G1-NS-03`, `KM-G1-NS-07` | Count objects/bundles and read/write numerals & words from `21` to `100` | `GAP` | None | None | `docs/04` §2 (G1: whole numbers 0–100) | `GAP_PLANNED` — only `0–10` words exist today |
| `KM-G1-NS-09` | Place value: tens and ones up to 100 | `KM-G1-NS-08` | Decompose any 2-digit number (10–99) into tens and ones and recompose it | `num-place-value-100` | `g1_place_value_tens_ones` *(variant: `g1_compare_numbers_mcq`)* | `g1-wn-l2` (story movie; no recorded audio yet) | `docs/04` §2 (G1: place value tens/ones) | `PENDING_HUMAN_REVIEW` — confirm bundling visual matches Indonesian Fase A terminology |
| `KM-G1-NS-10` | Addition within 20 (counting on & make-10) | `KM-G1-NS-04`, `KM-G1-NS-06` | Add two whole numbers with sum `≤ 20`, including make-10 bridging strategy | `num-add-within-20` *(also `num-make-10-strategy` is SG/Cam only!)* | `g1_add_within_20` *(variants: `g1_doubles_within_20`, `g1_number_bonds_10`)* | `g1-wn-l1` (movie + walkthrough + EN/ID MP3) | `docs/04` §2 (G1) | `NEEDS_ALIGNMENT_REVIEW` — decide whether `num-make-10-strategy` should be tagged `KURIKULUM_MERDEKA` as optional strategy or stay SG/Cam |
| `KM-G1-NS-11` | Adding three 1-digit numbers | `KM-G1-NS-10` | Add three 1-digit numbers by grouping pairs (e.g., making 10 first) | `num-add-three-1digit` | `g1_add_three_numbers` | `g1-wn-l5` (worked-example only) | `docs/04` §2 (G1) | `PENDING_HUMAN_REVIEW` |
| `KM-G1-NS-12` | Subtraction within 20 (take away & missing part) | `KM-G1-NS-04`, `KM-G1-NS-06` | Subtract within 20 (including finding a missing subtrahend or addend in context) | `num-sub-within-20` *(note: `wp-missing-addend-20` lacks `KM` tag)* | `g1_sub_within_20` *(variant: `g1_missing_subtrahend`)* | `g1-sp-l1` (movie + walkthrough; no MP3) | `docs/04` §2 (G1) | `NEEDS_ALIGNMENT_REVIEW` — verify whether `wp-missing-addend-20` belongs in `KM` G1; also note `training.Service` drops `CAMBRIDGE_0096` from `num-sub-within-20` |
| `KM-G1-NS-13` | Addition & subtraction within 100 (without regrouping) | `KM-G1-NS-09`, `KM-G1-NS-10`, `KM-G1-NS-12` | Add and subtract 2-digit numbers within 100 without regrouping | `num-add-within-100`, `num-sub-within-100` | `g1_add_within_100_no_regroup`, `g1_sub_within_100_no_regroup` | `g1-wn-l6`, `g1-sp-l2` (worked-example only) | `docs/04` §2 (G1) | `PENDING_HUMAN_REVIEW` |
| `KM-G1-NS-14` | Addition & subtraction within 100 (with regrouping) | `KM-G1-NS-13` | Add and subtract within 100 with regrouping (bridging tens) | `GAP` | None | None | `docs/04` §2 (G1: "with/without regrouping") | `GAP_PLANNED` — current G1 templates are no-regroup only; regrouping first appears in G2 |
| `KM-G1-NS-15` | Equal groups & repeated addition / sharing intro | `KM-G1-NS-10` | Model multiplication as equal groups / repeated addition and division as equal sharing/grouping | `num-equal-groups` *(sharing/grouping intro missing)* | `g1_equal_groups_mul` | `g1-tg-l3` (worked-example only) | `docs/04` §2 (G1: intro mul & div) | `GAP_PLANNED` (sharing/grouping half missing from G1; currently starts in G2 `num-div-equal-sharing`) |
| `KM-G1-NS-16` | 1-step addition & subtraction story problems | `KM-G1-NS-10`, `KM-G1-NS-12` | Solve original 1-step Bahasa Indonesia/English join/separate/compare story problems within 20–100 | `GAP` *(no dedicated G1 story skill in `KM`; `wp-missing-addend-20` is non-KM)* | None dedicated | None | `docs/04` §2 (G1: Word Problems) | `GAP_PLANNED` — curate/generate Indonesian context 1-step story problems |

### 1.2 G1 Indonesian — Graph Data (`Analisis Data dan Peluang`)

| Obj ID | Strand / Sub-Strand | Prerequisite | Assessable Objective (Original PlanetLogi Spec) | Existing Skill Code(s) | Primary Template / Optional Variants | Academy Lesson & Teaching Mode (EN/ID) | Source | Review Status |
|---|---|---|---|---|---|---|---|---|
| `KM-G1-DG-01` | Sort & classify objects into categories | `KM-G1-NS-01` | Sort a mixed set of concrete/pictured objects by one attribute (color, shape, or type) and count each group | `GAP` | None | None | `docs/04` §2 (G1 Data foundation) | `GAP_PLANNED` — prerequisite for reading picture graphs; human reviewer to confirm Fase A placement |
| `KM-G1-DG-02` | Read a single category count from a picture graph (scale = 1) | `KM-G1-DG-01`, `KM-G1-NS-01` | Read how many items belong to a named category in a 1-to-1 picture graph | `GAP` *(partial inside `data-pictograph-read`)* | `g1_pictograph_read` currently asks **only the grand total** (`a + b + c`) | `g1-tg-l1` (worked-example only) | `docs/04` §2 (G1: Picture Graphs) | `NEEDS_ALIGNMENT_REVIEW` — verify whether to expand `g1_pictograph_read` prompt variants or split into distinct assessable objective |
| `KM-G1-DG-03` | Find total items in a picture graph (scale = 1) | `KM-G1-NS-10`, `KM-G1-DG-02` | Compute the combined total across 3 categories in a 1-to-1 picture graph | `data-pictograph-read` | `g1_pictograph_read` *(variants: none)* | `g1-tg-l1` (worked-example only) | `docs/04` §2 (G1: Picture Graphs) | `PENDING_HUMAN_REVIEW` — verify pictogram rendering clarity at 375px/768px |
| `KM-G1-DG-04` | Compare categories (most, least, how many more/fewer) | `KM-G1-NS-07`, `KM-G1-NS-12`, `KM-G1-DG-02` | Identify which category has the most/least and compute the difference between two categories in a 1-to-1 picture graph | `GAP` | None | None | `docs/04` §2 (G1: Picture Graphs) | `GAP_PLANNED` — essential comprehension objective for Indonesian SD data literacy |
| `KM-G1-DG-05` | Build/complete a simple picture graph from counts or tally marks | `KM-G1-DG-01`, `KM-G1-DG-02` | Represent given category counts (up to 10 each) as rows/columns of 1-to-1 icons | `GAP` | None | None | `docs/04` §2 (G1: Picture Graphs) | `GAP_PLANNED` — interactive representation check (may require new input type or MCQ selection) |

### 1.3 G1 Uncertain Alignments Flagged for Human Educator Review

1. **IDR Rupiah vs generic coins (`measure-money-coins`):** `g1_money_coins_total` counts generic coins — needs review for Indonesian Rupiah (`Rp 100`, `Rp 200`, `Rp 500`, `Rp 1.000`, `Rp 2.000`, `Rp 5.000`, `Rp 10.000`) locale adaptation vs SGD/USD.
2. **G1 mass (`docs/04` §2 lists Mass under G1):** Zero mass skill exists in G1 (`measure-mass-kg-g2` begins in G2). Confirm non-standard balance-scale mass comparison belongs in G1 `KM`.
3. **G1 `num-make-10-strategy` & `wp-missing-addend-20`:** Present in G1 catalog but excluded from `KURIKULUM_MERDEKA`. Educators should decide whether to cross-tag or keep SG/Cambridge-only.
4. **G1 `num-one-more-less` vs `num-before-after-20`:** Both cover `+1/−1` within `20`. Confirm whether to keep both with clearer number ranges or merge curriculum expectations.
5. **G1 `g1_length_units` missing visual:** `docs/04` mentions non-standard & `cm`; current template is text-only abstract units with no diagram and no `cm` ruler reading.

---

## 2. Grades 1–6 Documented Strand Matrix (All 6 Tracks)

Counts verified directly from `sample-report.md` (`11d7c68`):

| Grade | Documented Strands (`docs/04` §2) | Distinct Skills | `KM` | `SG` | `Cam` | `Chal` | `HOTS` | `Expl` | Key Documented Gaps Across Tracks | Review Status |
|---|---|---:|---:|---:|---:|---:|---:|---:|---|---|
| **G1** | Whole 0–100, Add/Sub (w/ & w/o regroup), Intro Mul/Div, Length/Mass/Time/Money (IDR/SGD), 2D Shapes & Patterns, Picture Graphs, 1-step stories | 25 | 20 | 22 | 17 | 3 | 3 | 3 | Number bonds skill, 21–100 words/counting, regrouping within 100, equal sharing (div intro), non-standard/cm visual length, mass, IDR/SGD notes, pictograph read/compare/build, 1-step stories, `CAMBRIDGE_0096` missing `num-sub-within-20` in live `training.Service` | `PENDING_HUMAN_REVIEW` |
| **G2** | Whole to 1,000, Add/Sub w/ regroup, Tables 2/3/4/5/10 & Div, Mental calc, Unit/like fractions, m/cm, kg/g, L, 5-min time & AM/PM, Money change, 2D/3D flat/curved & turns, Scaled pictographs, 1–2 step bar models | 30 | 24 | 29 | 18 | 3 | 3 | 5 | AM/PM explicit time, 2D/3D flat vs curved surfaces, quarter/half turns, mental subtraction, Indonesian IDR change, optional variant templates (`0` variants in G2!), live `training.Service` missing `KM` on `frac-intro-compare` and `Cam` on `num-mul-2-3-4-5-10` | `PENDING_HUMAN_REVIEW` |
| **G3** | Whole to 10,000, Add/Sub to 10,000, Tables 6–9, 3×1 mul, Div w/ remainder, Equiv/unlike/related fractions, km/m/cm, kg/g, L/mL, sec/duration/24h intro, Area/Perimeter, Angles (right/acute/obtuse), Perp/Parallel, Bar Graphs | 28 | 20 | 25 | 17 | 6 | 3 | 5 | Seconds & 24h clock intro, horizontal vs vertical bar graph authoring/compare, 8 diagram-less G3 skills (#96), **`wp-sum-difference` omitted from live HOTS wheel**, live `training.Service` missing `KM` on `frac-add-like` and `Cam` on `num-mul-6-7-8-9` | `PENDING_HUMAN_REVIEW` |
| **G4** | Whole to 100,000, Factors/Multiples (KPK/FPB), 4×1 & 2×2 mul/div, Mixed/Improper/Frac of set, Decimals (tenths/hundredths/thousandths, rounding, 4 ops), 24h clock/duration, Composite area/perim, Protractor angles, Rect properties, Symmetry, Tables & Line Graphs | 29 | 21 | 25 | 17 | 6 | 3 | 4 | Thousandths decimals, protractor interactive measurement, square/rectangle properties, line graphs & pie chart intro (#96), nets/volume/basic %/negatives/probability (#96), live `training.Service` missing `Cam` on `dec-add-sub` and `KM` on `frac-of-set` | `PENDING_HUMAN_REVIEW` |
| **G5** | Whole to 10,000,000, Order of ops (BODMAS), Mul/Div fractions, Decimals ×/÷ 10/100/1000 & whole, Percentage (part/discount/tax/interest), Ratio (equiv & 3-qty), Rate, Triangle area, Cube/Cuboid volume (`cm³`/`m³`/L), Line/Vert-opp/Point angles, Triangle & Quad properties, Average | 27 | 17 | 25 | 18 | 5 | 4 | 5 | Dividing fractions in G5 (if SG/Cam scope), simple interest, decimal ×/÷ whole numbers, triangle angle properties (isosceles/equilateral/right), frequency-table % & probability experiments (#96), interactive protractor/3D visuals (#96), live `training.Service` missing `KM` on `data-average` | `PENDING_HUMAN_REVIEW` |
| **G6** | Algebra (expr/simplify/eval/linear eq), Div frac÷frac, Adv ratio & % change, Speed/Avg speed/Meeting, Circles (r/d/C/A/semi/quad/composite), Water-level & flow-rate volume, Unknown angles composite, Nets of 3D solids, Pie charts & multi-source data, Exam synthesis / HOTS | 33 | 18 | 28 | 17 | 13 | 7 | 6 | Multi-source data interpretation, flow-rate volume, catching-up speed variant, full exam-readiness synthesis paper joins, **`pct-original-price` omitted from live HOTS wheel**, `0/27` new G6 lessons have real video media (#96), live `training.Service` missing `KM` on `alg-linear-eq` and `Cam` on `geo-circles` | `PENDING_HUMAN_REVIEW` |

### 2.1 HOTS 4-Quadrant / 9-Heuristic Matrix (`HOTS_WHEEL` — Separate Track)

Verified from `sample-report.md` §7 (`4` quadrants, `9` heuristics, `23` track members, `21` rendered by live `training.GetHOTSWheel()`):

| Quadrant | Heuristic Code | `6-9` (G1–G3) | `8-11` (G3–G5) | `10-13` (G5–G6) | Status / Gap Note |
|---|---|---:|---:|---:|---|
| `REPRESENTATION` | `DRAW_DIAGRAMS` | 1 | 1 | 0 | Missing `10-13` (G5–G6) |
| `REPRESENTATION` | `DRAW_MODELS` | 2 | 2 *(+1 runtime-only!)* | 2 | **Bug:** G3 `wp-sum-difference` missing static `heuristicCode` |
| `REPRESENTATION` | `MAKE_A_LIST` | 1 | 1 | 0 | Missing `10-13` (G5–G6) |
| `PROCESS` | `ACT_IT_OUT` | 1 | 0 | 1 | Missing `8-11` (G3–G5) |
| `PROCESS` | `WORK_BACKWARDS` | 0 | 1 | 1 *(+1 runtime-only!)* | Missing `6-9`; **Bug:** G6 `pct-original-price` missing static `heuristicCode` |
| `GUESSING` | `GUESS_AND_CHECK` | 0 | 1 | 0 | Missing `6-9` and `10-13` |
| `GUESSING` | `LOOK_FOR_PATTERNS` | 1 | 0 | 1 | Missing `8-11` (G3–G5) |
| `CHANGING_PROBLEM` | `MAKE_SUPPOSITION` | 0 | 0 | 1 | Missing `6-9` and `8-11` |
| `CHANGING_PROBLEM` | `SIMPLIFY_PROBLEM` | 0 | 1 | 2 | Missing `6-9` (G1–G3) |

---

## 3. Ordered Gap Batches (3–6 Objectives per Batch)

Each batch groups **3–6 cohesive, assessable objectives** in priority order and links existing GitHub issue owners. Do **not** merge, close, or override sibling tickets here.

### Batch 0 — Parity & Routing Defects (Prerequisite Hygiene)
- **Owner:** `#123` follow-up / `#110` / `#60` (backend training & mathengine maintainers; coordinate `#111` / `#133` after merge)
- **Objectives (4 items):**
  1. Populate static `heuristicCode` on `wp-sum-difference` (`DRAW_MODELS`, G3) in curricula JSON and `mathengine` `TemplateMeta`.
  2. Populate static `heuristicCode` on `pct-original-price` (`WORK_BACKWARDS`, G6) in curricula JSON and `mathengine` `TemplateMeta`.
  3. Sync the 5 missing `KURIKULUM_MERDEKA` track memberships in `training/service.go` (`frac-intro-compare`, `frac-add-like`, `frac-of-set`, `data-average`, `alg-linear-eq`).
  4. Sync the 5 missing `CAMBRIDGE_0096` track memberships in `training/service.go` (`num-sub-within-20`, `num-mul-2-3-4-5-10`, `num-mul-6-7-8-9`, `dec-add-sub`, `geo-circles`).

### Batch 1 — Grade 1 Indonesian Number Sense & Graph Data (Priority 1)
- **Tracks:** `KURIKULUM_MERDEKA`, `SINGAPORE_MOE`, `CAMBRIDGE_0096`
- **Owner:** `#60` (skill/template expansion), `#96` (Academy lessons), `#115` (bilingual explanations)
- **Objectives (6 items):**
  1. `KM-G1-NS-06`: Standalone number bonds within 10 (promote/split cleanly from `g1_number_bonds_10` variant with visual part-whole diagram).
  2. `KM-G1-NS-08`: Numbers 21–100 counting, numerals, and words (EN/ID).
  3. `KM-G1-NS-14`: Addition & subtraction within 100 with regrouping.
  4. `KM-G1-NS-15`: Introduction to equal sharing & grouping (division intro).
  5. `KM-G1-DG-01` & `KM-G1-DG-02`: Sort/classify objects & read single category from 1-to-1 picture graph.
  6. `KM-G1-DG-04`: Compare categories (most, least, how many more/fewer) in 1-to-1 picture graphs.

### Batch 2 — Grade 1 Measurement, Currency & 1-Step Stories
- **Tracks:** `KURIKULUM_MERDEKA`, `SINGAPORE_MOE`, `CAMBRIDGE_0096`, `EXPLORER_SERIES`
- **Owner:** `#60`, `#96`, `#115`
- **Objectives (5 items):**
  1. `KM-G1-DG-05`: Construct/complete a 1-to-1 picture graph from given counts.
  2. `KM-G1-NS-16`: 1-step addition & subtraction story problems in bilingual everyday contexts.
  3. Non-standard & `cm` ruler length reading with visual diagram (replace text-only gap).
  4. Mass comparison using balance-scale visual (heavier/lighter/equal).
  5. Localized currency recognition & totals (IDR Rupiah coins/notes vs SGD/USD).

### Batch 3 — Grade 2 Shapes, Turns, Mental Math & Bar Models
- **Tracks:** `KURIKULUM_MERDEKA`, `SINGAPORE_MOE`, `CAMBRIDGE_0096`, `CHALLENGING_MATHS`, `EXPLORER_SERIES`
- **Owner:** `#60`, `#96`, `#100` (practice filters/goals)
- **Objectives (5 items):**
  1. AM/PM time reading & elapsed time across noon/midnight boundaries.
  2. 2D/3D flat vs curved surfaces classification with visual diagrams.
  3. Quarter, half, and full turns (clockwise/anticlockwise — Cambridge Stage 2 / SG P2).
  4. Mental subtraction strategies (make-10 / break tens) & IDR/SGD making-change variants.
  5. 2-step mixed add/sub bar-model story problems (`CHALLENGING_MATHS` / `EXPLORER_SERIES` depth).

### Batch 4 — Grade 3 Time, Diagrams & Bar Graph Depth
- **Tracks:** `KURIKULUM_MERDEKA`, `SINGAPORE_MOE`, `CAMBRIDGE_0096`, `EXPLORER_SERIES`
- **Owner:** `#96` (8 diagram-less G3 skills), `#60`, `#115`
- **Objectives (5 items):**
  1. Reading/converting seconds and minutes + 24-hour clock introduction.
  2. Horizontal vs vertical bar graph interpretation and difference comparisons.
  3. Two-step multiplication/division word problems with bar-model diagrams (#96).
  4. G3 money word problems (IDR/SGD) with diagrams (#96).
  5. Related/unlike fraction comparison with visual strip models.

### Batch 5 — Grade 4 Extended Strands & Visual Tooling
- **Tracks:** `KURIKULUM_MERDEKA`, `SINGAPORE_MOE`, `CAMBRIDGE_0096`, `CHALLENGING_MATHS`
- **Owner:** `#96` (explicit G4 scope), `#60`
- **Objectives (6 items):**
  1. Thousandths place value & rounding decimals to nearest hundredth/tenth.
  2. Properties of squares and rectangles (equal/parallel sides, right angles) & composite figures.
  3. Line graphs reading & trend interpretation (#96).
  4. Basic pie charts, basic percentages, and negative numbers intro (#96).
  5. Cube/cuboid nets & introductory volume (#96).
  6. Introductory probability language (certain/likely/unlikely/impossible — #96).

### Batch 6 — Grade 5 Rates, Percentage, Geometry & Probability
- **Tracks:** `KURIKULUM_MERDEKA`, `SINGAPORE_MOE`, `CAMBRIDGE_0096`, `EXPLORER_SERIES`
- **Owner:** `#96` (explicit G5 scope), `#60`
- **Objectives (5 items):**
  1. Multiplying & dividing decimals by 1-digit whole numbers.
  2. Simple interest calculation (`EXPLORER_SERIES` / `SINGAPORE_MOE`).
  3. Triangle angle properties (isosceles, equilateral, right-angled).
  4. Frequency-table percentages & probability experiment interpretation (#96).
  5. Interactive protractor & 3D solid visual tooling (#96).

### Batch 7 — Grade 6 Synthesis, Speed & Media Completion
- **Tracks:** `KURIKULUM_MERDEKA`, `SINGAPORE_MOE`, `CAMBRIDGE_0096`, `CHALLENGING_MATHS`, `EXPLORER_SERIES`
- **Owner:** `#96` (27 G6 lesson media entries), `#66` (media), `#62`, `#60`
- **Objectives (5 items):**
  1. Water flow-rate volume problems (litres/min filling & draining tanks).
  2. Catching-up vs meeting speed problems (`CHALLENGING_MATHS` / `EXPLORER_SERIES`).
  3. Multi-source data interpretation (pie chart + table/bar graph).
  4. Full Primary 6 / Ujian Sekolah / PSLE-style synthesis & review sets.
  5. Bilingual teaching media / walkthrough coverage for remaining G6 lessons (#96, #115).

### Batch 8 — HOTS Constellation & Enrichment Gap Fill (`HOTS_WHEEL`, `CHALLENGING_MATHS`, `EXPLORER_SERIES`)
- **Tracks:** `HOTS_WHEEL`, `CHALLENGING_MATHS`, `EXPLORER_SERIES`
- **Owner:** `#60`, `#99` (mistake capture & retry), `#100`
- **Objectives (6 items):**
  1. `6-9` age band: `WORK_BACKWARDS` (simple step reversal within 20).
  2. `6-9` age band: `GUESS_AND_CHECK` (two-item coin/sticker totals).
  3. `6-9` age band: `SIMPLIFY_PROBLEM` (small dot/tile growth patterns).
  4. `8-11` age band: `ACT_IT_OUT` & `LOOK_FOR_PATTERNS` (cyclic/calendar patterns).
  5. `10-13` age band: `DRAW_DIAGRAMS` (route/path & overlap Venn-style) & `MAKE_A_LIST` (systematic combinatorics).
  6. `6-9` & `8-11` age bands: `MAKE_SUPPOSITION` (age-appropriate animal legs / token exchange).

### Batch 9 — Bilingual Teaching Availability & Media Backlog
- **Owner:** `#115` (fallback rendering & coverage tests), `#62`, `#66`, `#96`
- **Objectives (4 items):**
  1. Expand authored bilingual concept walkthroughs starting with Batch 1 G1 Indonesian lessons (currently `0` walkthrough-only G1 lessons; `22/25` G1 lessons rely on worked-example fallback).
  2. Populate verified bilingual clips in `apps/api/internal/modules/academy/media.json` (currently `0/172` real clips in EN and ID).
  3. Add recorded EN/ID narration audio for remaining interactive story movies (currently `1/7` — `g1-wn-l1` only).
  4. Maintain #115 fallback coverage test keeping real video clips strictly distinct from movies, walkthroughs, and worked-example fallbacks.

---

## 4. Separation of `#110` Scale Targets vs Approved Objectives

Roadmap issue [#110](https://github.com/dyaskur/planetlogi/issues/110) cites proposed scale targets (**150+ G1–G2** and **700+ G1–G6** Indonesian skill targets). **Those numbers are NOT approved objective targets** and must be tracked separately from documented, assessable objectives:

| Metric | Current Repo (`11d7c68`) | Documented Gap Batches (Estimated) | `#110` Proposed Scale Target | Governance Rule |
|---|---:|---:|---:|---|
| Distinct G1–G6 canonical skills | `172` | `+~43` cohesive objectives (Batches 1–8) | N/A | Only add skills backed by distinct assessable objectives |
| G1–G2 Indonesian (`KURIKULUM_MERDEKA`) | `44` (`20` + `24`) | `+~16` cohesive objectives (Batches 1–3) | `150+` *(unapproved)* | **Never** split, duplicate, or retag skills just to hit a numeric target |
| G1–G6 Indonesian (`KURIKULUM_MERDEKA`) | `120` | `+~35–45` cohesive objectives | `700+` *(unapproved)* | Requires explicit curriculum-board review before expanding beyond `docs/04` |
| Track memberships (all 6 tracks) | `465` | Grows naturally as skills cross-map | N/A | Keep distinct skills and memberships counted separately |
| Human-approved objectives | `0` | `0` | Requires educator sign-off | Automated structural audit never implies human QA approval |

### Explicit Decision Note
Achieving 150+ G1–G2 or 700+ G1–G6 skills would require **fine-grained micro-skill decomposition** (e.g., separating `+1`, `+2`, `+3` facts or individual word-problem schemas into separate skills) or importing a substantially deeper external scope — **neither is justified without educator approval**. Content teams should execute Batches 0–8 first, run human bilingual QA (`P4-CNT-01`), and revisit scale targets only based on real student mastery diagnostics from `#99` / `#100`.
