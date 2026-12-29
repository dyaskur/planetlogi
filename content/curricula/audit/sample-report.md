# PlanetLogi Curriculum & Teaching Coverage Audit

> **Review Status:** PENDING_HUMAN_REVIEW — automated structural audit only; zero human QA approvals claimed.

## 1. Summary

| Metric | Value |
|---|---:|
| Distinct canonical skills | 189 |
| Total track memberships (skills can span multiple tracks) | 513 |
| Unique registered templates | 202 |
| Primary template mappings (unique) | 189 |
| Optional variant templates | 13 |
| Orphan templates | 0 |
| Academy topics / lessons | 36 / 189 |
| Findings (ERROR / WARNING / INFO) | 0 / 0 / 2 |

## 2. Reference Baseline Comparison (Non-Frozen)

- **Reference:** PR #107 reference snapshot
- **Distinct skills:** expected `172`, actual `189` (delta `+17`)
- **Indonesian (`KURIKULUM_MERDEKA`) by grade G1–G6:** expected `20/24/20/21/17/18`, actual `28/27/23/21/17/21` (delta `+8/+3/+3/+0/+0/+3`)
- **Matches PR #107 snapshot:** `false`
- **Policy:** Comparison against PR #107 reports differences only; legitimate curriculum growth must not be frozen or blocked.

## 3. Coverage Matrix by Grade × Track

| Grade | Distinct Skills | Memberships | ID (`KM`) | SG (`MOE`) | Cambridge | Challenging | HOTS | Explorer | Primary Tmpl | Variant Tmpl | Lessons |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| G1 | 33 | 92 | 28 | 30 | 25 | 3 | 3 | 3 | 33 | 5 | 33 |
| G2 | 33 | 88 | 27 | 32 | 18 | 3 | 3 | 5 | 33 | 0 | 33 |
| G3 | 31 | 85 | 23 | 28 | 20 | 6 | 3 | 5 | 31 | 2 | 31 |
| G4 | 29 | 76 | 21 | 25 | 17 | 6 | 3 | 4 | 29 | 1 | 29 |
| G5 | 27 | 74 | 17 | 25 | 18 | 5 | 4 | 5 | 27 | 3 | 27 |
| G6 | 36 | 98 | 21 | 31 | 20 | 13 | 7 | 6 | 36 | 2 | 36 |

## 4. Manifest vs Live Service Parity

### 4.1 `training.Service` Track Parity

| Track | Manifest Count | `training.Service` Count | Delta |
|---|---:|---:|---:|
| `KURIKULUM_MERDEKA` | 137 | 137 | +0 |
| `SINGAPORE_MOE` | 171 | 171 | +0 |
| `CAMBRIDGE_0096` | 118 | 118 | +0 |
| `CHALLENGING_MATHS` | 36 | 36 | +0 |
| `HOTS_WHEEL` | 23 | 23 | +0 |
| `EXPLORER_SERIES` | 28 | 28 | +0 |

### 4.2 `academy.Service` Catalog Parity

- Manifest vs live `academy.Service`: topics `36` vs `36`, lessons `189` vs `189`, drift findings `0`.

## 5. Bilingual Teaching Availability (#115)

Real video/clip entries (`academy/media.json`, plural keys `storyVideoUrls`/`conceptVideoUrls`/`storyYoutubeIds`/`conceptYoutubeIds`) are reported separately from interactive story movies (`lessonMovies.ts`), authored walkthroughs (`conceptWalkthroughs.ts`), and **static video placeholders**. Media coverage counts below use authored-language entries, while stage rendering classification resolves each locale with `LocaleText.For(locale)` EN fallback to match `academy.Service`. Video title strings and `selfCheck` items in `g1-g6-lessons.json` are **metadata only** — `SpaceAcademyPage.tsx` renders static placeholder cards when no movie, clip, or walkthrough exists, and `DoAndLearn[].WorkedSolution` is `nil` until after a student solves each drill (pre-practice worked-example fallback is open issue `#115`).

| Metric | EN | ID |
|---|---:|---:|
| Real story video/clip (`media.json`) | 0 | 0 |
| Real concept video/clip (`media.json`) | 0 | 0 |
| Both story & concept clips present | 0 | 0 |
| Interactive story movies (`lessonMovies.ts`) | 7 | 7 |
| Recorded movie narration MP3 sets | 1 | 1 |
| Authored walkthroughs (`conceptWalkthroughs.ts`) | 12 | 12 |
| Stage 1 (Story Launch) still renders placeholder | 182 | 182 |
| Placeholder-only lessons (no movie/clip/walkthrough) | 174 | 174 |
| Missing video-title / selfCheck metadata (or missing lesson) | 0 | 0 |

### Per-Grade Teaching Asset Mode Breakdown (EN / ID)

Per-grade columns classify each skill into one mutually exclusive highest-priority mode (`movie` > `media_clip` > `walkthrough_only` > `placeholder_only` > `missing_lesson`); some lessons have both a movie and a walkthrough, and `walkthrough_only` lessons still render a static placeholder in Stage 1.

| Grade | Movie | Media Clip (Full/Partial) | Walkthrough Only | Placeholder Only | Missing Metadata/Lesson |
|---|---:|---:|---:|---:|---:|
| G1 | 3 / 3 | 0 / 0 | 0 / 0 | 30 / 30 | 0 / 0 |
| G2 | 2 / 2 | 0 / 0 | 1 / 1 | 30 / 30 | 0 / 0 |
| G3 | 2 / 2 | 0 / 0 | 1 / 1 | 28 / 28 | 0 / 0 |
| G4 | 0 / 0 | 0 / 0 | 2 / 2 | 27 / 27 | 0 / 0 |
| G5 | 0 / 0 | 0 / 0 | 2 / 2 | 25 / 25 | 0 / 0 |
| G6 | 0 / 0 | 0 / 0 | 2 / 2 | 34 / 34 | 0 / 0 |

## 6. Primary vs Optional Variant Templates

| Grade | Skill Code | Primary Template | Optional Variant Templates |
|---|---|---|---|
| G1 | `num-add-within-20` | `g1_add_within_20` | `g1_doubles_within_20`, `g1_number_bonds_10` |
| G1 | `num-sub-within-20` | `g1_sub_within_20` | `g1_missing_subtrahend` |
| G1 | `num-place-value-100` | `g1_place_value_tens_ones` | `g1_compare_numbers_mcq` |
| G1 | `hots-look-for-patterns-g1` | `g1_pattern_hots` | `g1_skip_count_5` |
| G3 | `geo-area-perimeter-rect` | `g3_area_perimeter_rect` | `g3_perimeter_square` |
| G3 | `frac-add-like` | `g3_equiv_fraction` | `g3_fraction_add_input` |
| G4 | `num-factors-multiples` | `g4_lcm_gcf` | `g4_gcf_two_numbers` |
| G5 | `data-average` | `g5_average_mean` | `g5_average_total` |
| G5 | `pct-discount` | `g5_percentage_discount` | `g5_percentage_increase` |
| G5 | `ratio-two-quantities` | `g5_ratio_word_problem` | `g5_ratio_simplify_mcq` |
| G6 | `alg-linear-eq` | `g6_algebra_linear` | `g6_algebra_two_step` |
| G6 | `rate-speed-dst` | `g6_speed_distance_time` | `g6_speed_time_mcq` |

## 7. HOTS Constellation Routing Audit (Separate Track)

- Quadrants: `4`, Heuristics: `9`
- Skills in `HOTS_WHEEL` track: `23`
- Skills with manifest `heuristicCode`: `23`
- Skills rendered by live `training.GetHOTSWheel()`: `23`

### Heuristic × Age Band Counts

| Heuristic | `6-9` | `8-11` | `10-13` | `UNSPECIFIED` |
|---|---:|---:|---:|---:|
| `ACT_IT_OUT` | 1 | 0 | 1 | 0 |
| `DRAW_DIAGRAMS` | 1 | 1 | 0 | 0 |
| `DRAW_MODELS` | 2 | 3 | 2 | 0 |
| `GUESS_AND_CHECK` | 0 | 1 | 0 | 0 |
| `LOOK_FOR_PATTERNS` | 1 | 0 | 1 | 0 |
| `MAKE_A_LIST` | 1 | 1 | 0 | 0 |
| `MAKE_SUPPOSITION` | 0 | 0 | 1 | 0 |
| `SIMPLIFY_PROBLEM` | 0 | 1 | 2 | 0 |
| `WORK_BACKWARDS` | 0 | 1 | 2 | 0 |

## 8. Findings

| Severity | Code | Scope | Grade | Subject | Message |
|---|---|---|---:|---|---|
| INFO | `BASELINE_DIFF` | baseline | — | `baseline` | catalog differs from PR #107 reference snapshot: distinct 189 (delta +17), ID counts [28 27 23 21 17 21] (delta [8 3 3 0 0 3]) |
| INFO | `PLACEHOLDER_ONLY_LESSONS` | teaching | — | `academy` | 174/189 Academy lessons have no playable movie, video clip, or walkthrough (SpaceAcademyPage renders static video placeholders; DoAndLearn[].WorkedSolution is post-solve only; playable fallback is open issue #115; real video clips: story EN=0/ID=0, concept EN=0/ID=0) |
