# PlanetLogi Curriculum & Teaching Coverage Audit

> **Status:** Automated structural audit only — **no human educator or bilingual QA approvals are claimed** in any artifact in this directory.

This directory holds the repeatable coverage audit artifacts for [issue #123](https://github.com/dyaskur/planetlogi/issues/123) (parent roadmap [#110](https://github.com/dyaskur/planetlogi/issues/110)).

## Single Rerun Command

From the repository root:

```bash
cd apps/api && go run ./cmd/curricula-audit
```

### Useful Options

```bash
# Write Markdown report to file
cd apps/api && go run ./cmd/curricula-audit -format markdown -out ../../content/curricula/audit/sample-report.md

# Write structured JSON report to file
cd apps/api && go run ./cmd/curricula-audit -format json -out ../../content/curricula/audit/sample-report.json

# Fail with non-zero exit code when any ERROR finding is present
cd apps/api && go run ./cmd/curricula-audit -strict

# Run audit regression tests (real repo + synthetic failure fixtures)
cd apps/api && go test -race -count=1 ./cmd/curricula-audit/...
```

### `-root` Flag Semantics (Important)

The CLI auto-detects the repository root when invoked from the repo root, `apps/api/`, or `apps/api/cmd/curricula-audit/`. When `-root /path/to/checkout` is passed explicitly:
- Manifest JSONs (`content/curricula/g1-g6-curricula.json`, `content/academy/g1-g6-lessons.json`, `apps/api/internal/modules/academy/media.json`), TypeScript teaching files (`lessonMovies.ts`, `conceptWalkthroughs.ts`), and narration MP3 folders are read from `-root`.
- Compiled Go catalogs (`mathengine.Registry()`, `training.NewService(nil)`, and `academy.NewService(nil)`) are **always** loaded from the Go module checkout running `go run`.
- If `-root` differs from the detected module checkout, the CLI prints a warning to `stderr` so two revisions are never silently mixed. Run the command from inside the target checkout to audit both sides of the same revision.

## What the Audit Joins & Checks (Read-Only)

Inputs read without modifying any existing catalog, generator, or help file:

1. `content/curricula/g1-g6-curricula.json` — tracks (plus dynamic discovery of any additional tracks), HOTS quadrants/heuristics, topics, and canonical skills.
2. `content/academy/g1-g6-lessons.json` — Space Academy topics, lessons, `storyVideo`/`conceptVideo` **title strings**, and `selfCheck` items.
3. Live `academy.NewService(nil)` — `ListTopics` and `GetLesson` in both `en` and `id`, cross-checked against `content/academy/g1-g6-lessons.json` (topic/lesson IDs, grades, age bands, titles, video titles, and self-check items), plus `academy.LessonCodeForSkill(skillCode)`.
4. Live `mathengine.Registry()` + `mathengine.GenerateByCode(code, 1, "en")` — checks primary vs optional variant templates (grade and EN/ID `skillName` validated for **all** unique templates) and runtime `HeuristicCode`.
5. Live `training.NewService(nil)` — `ListCurricula`, `ListSkills("ALL")`, and `GetHOTSWheel("ALL")` (verifying heuristic code, age band, grade, and extra/missing wheel entries).
6. `apps/api/internal/modules/academy/media.json` — real video/clip coverage using the exact **plural** JSON keys read by `academy/service.go` (`storyVideoUrls`, `conceptVideoUrls`, `storyCaptionUrls`, `conceptCaptionUrls`, `storyYoutubeIds`, `conceptYoutubeIds`). Story clips and concept clips are tracked separately.
7. `apps/web/src/routes/$locale/academy/movie/lessonMovies.ts` — registered interactive story movies.
8. `apps/web/src/routes/$locale/academy/conceptWalkthroughs.ts` — authored bilingual walkthroughs scoped strictly to the `CONCEPT_WALKTHROUGHS` object literal (brace-depth slice; never reads trailing constants such as `SPOKEN_SYMBOLS`).
9. `apps/web/public/audio/movies/<lessonCode>/{en,id}/` — pre-generated narration MP3 presence.

### Key Design Rules

- **Non-frozen #107 baseline:** Compares against `172` distinct skills and Indonesian (`KURIKULUM_MERDEKA`) counts `20/24/20/21/17/18`. Newer revisions report exact deltas as `INFO` (`BASELINE_DIFF`) instead of failing or freezing curriculum growth.
- **Primary vs optional variant templates:** Each skill's `curricula.templateCode` is its primary template (`172` unique primary). Additional `mathengine` templates sharing that `skillCode` are listed separately as optional variants (`13` variants; `185` unique registered templates). Both primary and variant templates are validated for grade parity and non-empty EN/ID `skillName`.
- **Separate HOTS routing audit:** Checks `HOTS_WHEEL` track membership, manifest `heuristicCode`, `TemplateMeta.HeuristicCode`, `ageBand` (`6-9`, `8-11`, `10-13`), runtime `Generate().Question.HeuristicCode`, `Category == "HOTS"`, and live `training.GetHOTSWheel()` membership/fields (including orphan wheel skills).
- **Honest playable vs placeholder teaching status (#115):** Video title strings (`storyVideo`/`conceptVideo`) and `selfCheck` checklists in `g1-g6-lessons.json` are **metadata only**, NOT playable explanations. In `SpaceAcademyPage.tsx`, lessons without a movie, clip, or walkthrough render static `videoPlaceholder` cards, and `DoAndLearn[].WorkedSolution` is `nil` until after a student solves each drill (`academy/service.go`). Playable pre-practice worked-example fallback is tracked in open issue `#115` and does **not** exist yet. Walkthrough-only lessons (`8`) also still render a static placeholder in Stage 1 (`Story Launch`).

## Artifacts in This Directory

| File | Purpose |
|---|---|
| `README.md` | Rerun command, `-root` semantics, inputs, check definitions, and limitations |
| `sample-report.md` | Actual output captured from merged `origin/main` (`3ac28a1`, post-#133) |
| `sample-report.json` | Machine-readable JSON output captured from merged `origin/main` (`3ac28a1`) |
| `objective-matrix.md` | Worked-through G1 Indonesian Number Sense & Graph Data, per-strand G1–G6 matrix across all 6 tracks, ordered 3–6 objective gap batches, owners, and `#110` scale-target separation |

## Verified Findings on Merged Revision (`3ac28a1`, Post-#133)

Running `cd apps/api && go run ./cmd/curricula-audit` reproduced PR #107 (`172` distinct skills, `465` track memberships, `KURIKULUM_MERDEKA` `20/24/20/21/17/18`, `0` wrong grades, `0` missing translations, `0` duplicate memberships, `0` missing Academy metadata/lesson joins, `0` live `academy.Service` drift post-#133) and surfaced **16 real ERROR findings** plus **1 INFO notice** for owning tracks to fix:

1. **HOTS routing mismatches (4 ERRORs — 2 skills excluded from live HOTS wheel):**
   - `wp-sum-difference` (G3 / `g3_hots_sum_diff`): manifest and `TemplateMeta.HeuristicCode` are empty even though `Generate()` emits `DRAW_MODELS`, so live `training.GetHOTSWheel()` omits it.
   - `pct-original-price` (G6 / `g6_percent_discount_orig`): manifest and `TemplateMeta.HeuristicCode` are empty even though `Generate()` emits `WORK_BACKWARDS`, so live `training.GetHOTSWheel()` omits it.
2. **Manifest vs live `training.Service` track drift (12 ERRORs — 2 track totals + 10 missing memberships):**
   - `KURIKULUM_MERDEKA` (`120` manifest vs `115` live, `-5`): `frac-intro-compare` (G2), `frac-add-like` (G3), `frac-of-set` (G4), `data-average` (G5), `alg-linear-eq` (G6).
   - `CAMBRIDGE_0096` (`104` manifest vs `99` live, `-5`): `num-sub-within-20` (G1), `num-mul-2-3-4-5-10` (G2), `num-mul-6-7-8-9` (G3), `dec-add-sub` (G4), `geo-circles` (G6).
   - Root cause: hardcoded legacy entries in `buildDefaultCatalog()` (`apps/api/internal/modules/training/service.go`) were not kept in sync with `content/curricula/g1-g6-curricula.json` / `mathengine/topics.go`.
3. **Teaching asset availability (1 INFO):**
   - `0/172` lessons have real story or concept video clips in `apps/api/internal/modules/academy/media.json`.
   - `7/172` lessons have interactive story movies (`lessonMovies.ts`; `1/7` — `g1-wn-l1` — has EN+ID pre-generated narration MP3s).
   - `12/172` lessons have authored bilingual walkthroughs (`conceptWalkthroughs.ts`; `4` overlap with movies; the `8` walkthrough-only lessons still show a static placeholder in Stage 1 `Story Launch`).
   - `157/172` lessons are **placeholder-only** (no movie, video clip, or walkthrough; static `videoPlaceholder` cards on both stages; `DoAndLearn[].WorkedSolution` is post-solve only until `#115` lands).
   - `165/172` lessons still render a static placeholder in Stage 1 (`Story Launch`).

## Limitations

- Automated checks verify **structural parity** only (IDs, grades, non-empty EN/ID keys, template joins, HOTS routing, asset presence, and live `academy.Service`/`training.Service` parity). They do **not** verify mathematical correctness, Indonesian/English pedagogical quality, age appropriateness, or official external syllabus alignment.
- `conceptWalkthroughs.ts` scopes strictly to the `CONCEPT_WALKTHROUGHS` object literal using a string/comment-aware brace matcher, but still parses inner `en`/`id` literal counts via regex; computed or imported strings would require a TypeScript AST parser.
- `academy/media.json` is empty on `3ac28a1`, so plural self-hosted/YouTube clip parsing and stage separation are verified via JSON-unmarshal unit tests in `audit_test.go`.
