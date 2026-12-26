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
cd apps/api && go test -v -count=1 ./cmd/curricula-audit/...
```

The CLI auto-detects the repository root when invoked from the repo root, `apps/api/`, or `apps/api/cmd/curricula-audit/`; pass `-root /path/to/planetlogi` if invoking from elsewhere.

## What the Audit Joins & Checks (Read-Only)

Inputs read without modifying any existing catalog, generator, or help file:

1. `content/curricula/g1-g6-curricula.json` — tracks, HOTS quadrants/heuristics, topics, and canonical skills.
2. `content/academy/g1-g6-lessons.json` — Space Academy topics, lessons, `storyVideo`/`conceptVideo` descriptions, and `selfCheck` items.
3. Live `mathengine.Registry()` + `mathengine.GenerateByCode(code, 1, "en")` — checks primary vs optional variant templates and runtime `HeuristicCode`.
4. Live `training.NewService(nil)` — `ListCurricula`, `ListSkills("ALL")`, and `GetHOTSWheel("ALL")`.
5. Live `academy.LessonCodeForSkill(skillCode)`.
6. `apps/api/internal/modules/academy/media.json` — real video/clip coverage (currently `{}` empty).
7. `apps/web/src/routes/$locale/academy/movie/lessonMovies.ts` — registered interactive story movies.
8. `apps/web/src/routes/$locale/academy/conceptWalkthroughs.ts` — authored bilingual walkthroughs and EN/ID key balance.
9. `apps/web/public/audio/movies/<lessonCode>/{en,id}/` — pre-generated narration MP3 presence.

### Key Design Rules

- **Non-frozen #107 baseline:** Compares against `172` distinct skills and Indonesian (`KURIKULUM_MERDEKA`) counts `20/24/20/21/17/18`. Newer revisions report exact deltas as `INFO` (`BASELINE_DIFF`) instead of failing or freezing curriculum growth.
- **Primary vs optional variant templates:** Each skill's `curricula.templateCode` is its primary template (`172` primary). Additional `mathengine` templates sharing that `skillCode` are listed separately as optional variants (`13` variants; `185` total registered templates).
- **Separate HOTS routing audit:** Checks `HOTS_WHEEL` track membership, manifest `heuristicCode`, `ageBand` (`6-9`, `8-11`, `10-13`), runtime `Generate().Question.HeuristicCode`, and live `training.GetHOTSWheel()` output independently of core grade tracks.
- **Honest bilingual teaching availability (#115):** Real video/clip entries (`media.json`) are tracked strictly separately from interactive story movies, pre-generated narration audio, authored concept walkthroughs, and worked-example fallbacks. Per-grade mode breakdown selects the highest-priority asset per lesson (`movie` > `media_clip` > `walkthrough` > `worked_example_only` > `missing`).

## Artifacts in This Directory

| File | Purpose |
|---|---|
| `README.md` | Rerun command, inputs, check definitions, and limitations |
| `sample-report.md` | Actual output captured from `origin/main` revision `11d7c68` |
| `sample-report.json` | Machine-readable JSON output captured from revision `11d7c68` |
| `objective-matrix.md` | Documented strand matrix, worked-through G1 Indonesian Number Sense & Graph Data, ordered 3–6 objective gap batches, owners, and `#110` scale-target separation |

## Verified Findings on Revision `11d7c68` (Not Modified Here)

Running `cd apps/api && go run ./cmd/curricula-audit` on `11d7c68` reproduced PR #107 (`172` distinct skills, `KURIKULUM_MERDEKA` `20/24/20/21/17/18`, `0` wrong grades, `0` missing translations, `0` duplicate memberships, `0` missing Academy lesson explanations) and surfaced **16 real ERROR findings** plus **1 INFO notice** for owning tracks to fix:

1. **HOTS routing mismatches (4 ERRORs — 2 skills excluded from live HOTS wheel):**
   - `wp-sum-difference` (G3 / `g3_hots_sum_diff`): manifest and `TemplateMeta.HeuristicCode` are empty even though `Generate()` emits `DRAW_MODELS`, so live `training.GetHOTSWheel()` omits it.
   - `pct-original-price` (G6 / `g6_percent_discount_orig`): manifest and `TemplateMeta.HeuristicCode` are empty even though `Generate()` emits `WORK_BACKWARDS`, so live `training.GetHOTSWheel()` omits it.
2. **Manifest vs live `training.Service` track drift (12 ERRORs — 2 track totals + 10 missing memberships):**
   - `KURIKULUM_MERDEKA` (`120` manifest vs `115` live, `-5`): `frac-intro-compare` (G2), `frac-add-like` (G3), `frac-of-set` (G4), `data-average` (G5), `alg-linear-eq` (G6).
   - `CAMBRIDGE_0096` (`104` manifest vs `99` live, `-5`): `num-sub-within-20` (G1), `num-mul-2-3-4-5-10` (G2), `num-mul-6-7-8-9` (G3), `dec-add-sub` (G4), `geo-circles` (G6).
   - Root cause: hardcoded legacy entries in `buildDefaultCatalog()` (`apps/api/internal/modules/training/service.go`) were not kept in sync with `content/curricula/g1-g6-curricula.json` / `mathengine/topics.go`.
3. **Teaching media availability (1 INFO):**
   - `0/172` lessons have real video/clip entries in `apps/api/internal/modules/academy/media.json`.
   - `7/172` lessons have interactive story movies (`lessonMovies.ts`; `1/172` — `g1-wn-l1` — has EN+ID pre-generated narration MP3s).
   - `12/172` lessons have authored bilingual walkthroughs (`conceptWalkthroughs.ts`; `4` overlap with movies).
   - `157/172` lessons rely on worked-example fallback only (metadata & procedural template steps).

## Limitations

- Automated checks verify **structural parity** only (IDs, grades, non-empty EN/ID keys, template joins, HOTS routing, asset presence). They do **not** verify mathematical correctness, Indonesian/English pedagogical quality, age appropriateness, or official external syllabus alignment.
- `conceptWalkthroughs.ts` is parsed via regex for lesson keys and non-empty `en`/`id` literal counts; deeply nested or computed strings would require a TypeScript AST parser if walkthrough authoring switches away from literal objects.
- `academy` `media.json` is empty on `11d7c68`, so clip checks are exercised via synthetic unit tests in `audit_test.go`.
