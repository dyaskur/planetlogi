package training

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"reflect"
	"sort"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/academy"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/economy"
)

func TestTrainingCurriculaProficiencyAndStars(t *testing.T) {
	ledger := economy.NewMemoryLedger(economy.Wallet{StudentID: "stu-1", PilotLevel: 1})
	svc := NewService(ledger)

	if cur := svc.ListCurricula("id"); len(cur) != 6 {
		t.Fatalf("expected 6 curricula, got %d", len(cur))
	}
	if wheel, err := svc.GetHOTSWheel("stu-1", "ALL", "en"); err != nil || len(wheel) != 4 {
		t.Fatalf("expected 4 HOTS quadrants, got %d", len(wheel))
	}

	sess, err := svc.StartPracticeSession("stu-1", "num-add-within-20", "en")
	if err != nil || len(sess.Questions) != 10 {
		t.Fatalf("expected 10-question practice session, err=%v len=%d", err, len(sess.Questions))
	}

	// Answer 9/10 correctly -> 3 stars + Mastery (90%)
	ctx := context.Background()
	for i, q := range sess.Questions {
		prob, _ := mathengine.GenerateByCode(q.TemplateCode, q.Seed, "en")
		ans := prob.Solution.CorrectAnswers
		if i == 9 {
			ans = map[string]string{"answer": "-999"}
		}
		if _, _, err := svc.SubmitPracticeAnswer(ctx, "stu-1", sess.SessionID, i+1, "en", ans); err != nil {
			t.Fatalf("submit q%d failed: %v", i+1, err)
		}
	}

	skills, err := svc.ListSkills("stu-1", "SINGAPORE_MOE", 1, "en")
	if err != nil {
		t.Fatal(err)
	}
	var found *SkillView
	for i := range skills {
		if skills[i].Code == "num-add-within-20" {
			found = &skills[i]
			break
		}
	}
	if found == nil {
		t.Fatal("expected skill in Grade 1 Singapore MOE list")
	}
	if found.ProficiencyPct != 90 || found.ProficiencyTier != TierMastery || found.BestStars != 3 {
		t.Fatalf("expected 90%% Mastery 3 stars, got %+v", found)
	}
	if found.NationalAvgPct != nil {
		t.Fatalf("expected nil NationalAvgPct without real cohort data, got %v", *found.NationalAvgPct)
	}
}

func TestAllSkillsHaveNilNationalAvgPctWithoutRealData(t *testing.T) {
	svc := NewService(nil)
	for _, locale := range []string{"en", "id"} {
		skills, err := svc.ListSkills("stu-empty", "ALL", 0, locale)
		if err != nil {
			t.Fatalf("ListSkills(ALL, %s): %v", locale, err)
		}
		if len(skills) == 0 {
			t.Fatalf("locale %s: expected non-empty skill catalog", locale)
		}
		for _, sk := range skills {
			if sk.NationalAvgPct != nil {
				t.Errorf("locale %s skill %q: expected nil NationalAvgPct, got %d", locale, sk.Code, *sk.NationalAvgPct)
			}
			raw, err := json.Marshal(sk)
			if err != nil {
				t.Fatalf("marshal skill %q: %v", sk.Code, err)
			}
			var decoded map[string]json.RawMessage
			if err := json.Unmarshal(raw, &decoded); err != nil {
				t.Fatalf("unmarshal skill %q: %v", sk.Code, err)
			}
			val, present := decoded["nationalAvgPct"]
			if !present {
				t.Errorf("locale %s skill %q: nationalAvgPct must be present as JSON null, not omitted", locale, sk.Code)
			} else if string(val) != "null" {
				t.Errorf("locale %s skill %q: expected nationalAvgPct=null in JSON, got %s", locale, sk.Code, string(val))
			}
		}

		wheel, err := svc.GetHOTSWheel("stu-empty", "ALL", locale)
		if err != nil {
			t.Fatalf("GetHOTSWheel(ALL, %s): %v", locale, err)
		}
		for _, q := range wheel {
			for _, h := range q.Heuristics {
				for _, sk := range h.Skills {
					if sk.NationalAvgPct != nil {
						t.Errorf("locale %s HOTS skill %q: expected nil NationalAvgPct, got %d", locale, sk.Code, *sk.NationalAvgPct)
					}
				}
			}
		}
	}
}

func TestRemappedSkillsArePlayableInTraining(t *testing.T) {
	svc := NewService(nil)
	for code, template := range map[string]string{
		"num-add-4digit":      "g3_add_sub_4digit",
		"geo-triangle-angles": "g4_angles_triangle_mcq",
		"geo-triangle-area":   "g5_triangle_area",
		"frac-divide":         "g6_fraction_divide",
	} {
		for _, locale := range []string{"en", "id"} {
			practice, err := svc.StartPracticeSession("stu-1", code, locale)
			if err != nil {
				t.Fatal(err)
			}
			if len(practice.Questions) == 0 || practice.SkillName == "" {
				t.Fatalf("skill %s (%s): missing questions or translation", code, locale)
			}
			q := practice.Questions[0]
			if q.TemplateCode != template || q.SkillCode != code {
				t.Errorf("skill %s (%s): got template %s with skill %s, want %s", code, locale, q.TemplateCode, q.SkillCode, template)
			}
			if wantLesson := academy.LessonCodeForSkill(code); wantLesson != "" && q.VideoTutorialID != wantLesson {
				t.Errorf("skill %s (%s): VideoTutorialID=%q, want %q", code, locale, q.VideoTutorialID, wantLesson)
			}
		}
	}
}

func TestTrainingPGConcurrentAnswers(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL not set; skipping PostgreSQL concurrency test")
	}
	ctx := context.Background()
	pool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)

	var studentID string
	if err := pool.QueryRow(ctx, `
		INSERT INTO student_profiles (parent_account_id, login_id, password_hash, first_name, masked_display_name, grade, crew_code)
		SELECT parent_account_id, 'test-' || gen_random_uuid(), password_hash, 'Test Pilot', 'Test Pilot', 1,
			left(replace(gen_random_uuid()::text, '-', ''), 9)
		FROM student_profiles WHERE login_id = 'pilot1'
		RETURNING id::text
	`).Scan(&studentID); err != nil {
		t.Fatalf("create isolated test student (seed pilot1 first): %v", err)
	}
	t.Cleanup(func() {
		if _, err := pool.Exec(ctx, `DELETE FROM student_profiles WHERE id = $1::uuid`, studentID); err != nil {
			t.Error(err)
		}
	})

	newSvc := func() *Service { return NewServiceWithPG(pool, economy.NewPGLedger(pool)) }
	sess, err := newSvc().StartPracticeSession(studentID, "num-add-within-20", "en")
	if err != nil {
		t.Fatal(err)
	}

	// Resolve the same saved mix of curated and generated items on both workers.
	tx, err := pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	saved, err := newSvc().loadSessionPG(ctx, tx, sess.SessionID)
	if err != nil {
		_ = tx.Rollback(ctx)
		t.Fatal(err)
	}
	if err := tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	var wg sync.WaitGroup
	errs := make([]error, 2)
	for i := 0; i < 2; i++ {
		prob, ok := saved.curated[i].Problem(saved.templateCode, saved.generatorVersion, saved.seeds[i], "en")
		if !ok || prob.Question.ID != sess.Questions[i].ID {
			t.Fatalf("saved question %d does not match session", i+1)
		}
		svc := newSvc()
		wg.Add(1)
		go func(idx int) {
			defer wg.Done()
			_, _, errs[idx] = svc.SubmitPracticeAnswer(ctx, studentID, sess.SessionID, idx+1, "en", prob.Solution.CorrectAnswers)
		}(i)
	}
	wg.Wait()
	for i, err := range errs {
		if err != nil {
			t.Fatalf("concurrent answer %d failed: %v", i+1, err)
		}
	}

	var correct int
	if err := pool.QueryRow(ctx, `SELECT correct_count FROM training_practice_sessions WHERE id = $1`, sess.SessionID).Scan(&correct); err != nil || correct != 2 {
		t.Fatalf("expected both answers saved, got correct=%d: %v", correct, err)
	}
	var answered map[string]bool
	if err := pool.QueryRow(ctx, `SELECT answered->'answered' FROM training_practice_sessions WHERE id = $1`, sess.SessionID).Scan(&answered); err != nil || !answered["1"] || !answered["2"] {
		t.Fatalf("expected both answered slots persisted, got %v: %v", answered, err)
	}
	var window, correctStats int
	if err := pool.QueryRow(ctx, `SELECT recent_window_count, recent_correct_count FROM training_skill_stats
		WHERE student_id = $1::uuid AND skill_code = 'num-add-within-20'`, studentID).Scan(&window, &correctStats); err != nil || window != 2 || correctStats != 2 {
		t.Fatalf("expected both attempts in proficiency, got %d/%d: %v", correctStats, window, err)
	}
	var xp int
	if err := pool.QueryRow(ctx, `SELECT pilot_xp FROM student_wallets WHERE student_id = $1::uuid`, studentID).Scan(&xp); err != nil || xp != 4 {
		t.Fatalf("expected exactly 4 XP, got %d: %v", xp, err)
	}
}

func TestAllCurriculaHeuristicsAndTopicsPopulated(t *testing.T) {
	svc := NewService(nil)
	for _, locale := range []string{"en", "id"} {
		for _, cur := range svc.ListCurricula(locale) {
			if cur.SkillCount <= 0 {
				t.Fatalf("curriculum %s (%s) has no skills", cur.Code, locale)
			}
		}
		wheel, err := svc.GetHOTSWheel("stu-1", "ALL", locale)
		if err != nil {
			t.Fatal(err)
		}
		heuristicCount := 0
		for _, q := range wheel {
			for _, h := range q.Heuristics {
				heuristicCount++
				if h.SkillCount < 1 {
					t.Fatalf("HOTS heuristic %s (%s) has 0 skills", h.Code, locale)
				}
			}
		}
		if heuristicCount != 9 {
			t.Fatalf("expected 9 HOTS heuristics, got %d", heuristicCount)
		}
		allSkills, err := svc.ListSkills("stu-1", "ALL", 0, locale)
		if err != nil {
			t.Fatal(err)
		}
		if len(allSkills) < 120 {
			t.Fatalf("expected expanded catalog >= 120 skills, got %d", len(allSkills))
		}
		for _, sk := range allSkills {
			if sk.TopicCode == "" || sk.TopicName == "" {
				t.Fatalf("skill %s (%s) missing topicCode or topicName", sk.Code, locale)
			}
		}
	}
}

func TestIsParentLinkedDemoFallback(t *testing.T) {
	svc := NewService(nil)
	ok, err := svc.IsParentLinked(context.Background(), "demo-parent", "demo-pilot1")
	if err != nil || !ok {
		t.Fatalf("expected demo parent link, got ok=%v err=%v", ok, err)
	}
	ok, err = svc.IsParentLinked(context.Background(), "other-parent", "demo-pilot1")
	if err != nil || ok {
		t.Fatalf("expected unrelated parent to be rejected, got ok=%v err=%v", ok, err)
	}
}

type manifestDoc struct {
	Curricula []struct {
		Code string `json:"code"`
	} `json:"curricula"`
	Skills []struct {
		Code          string   `json:"code"`
		Grade         int      `json:"grade"`
		Curricula     []string `json:"curricula"`
		Category      string   `json:"category"`
		HeuristicCode string   `json:"heuristicCode"`
		AgeBand       string   `json:"ageBand"`
		TemplateCode  string   `json:"templateCode"`
	} `json:"skills"`
}

func loadCurriculaManifest(t *testing.T) manifestDoc {
	t.Helper()
	path := filepath.Join("..", "..", "..", "..", "..", "content", "curricula", "g1-g6-curricula.json")
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("read curricula manifest: %v", err)
	}
	var doc manifestDoc
	if err := json.Unmarshal(raw, &doc); err != nil {
		t.Fatalf("decode curricula manifest: %v", err)
	}
	return doc
}

func TestTrainingCatalogMatchesManifestTracks(t *testing.T) {
	manifest := loadCurriculaManifest(t)
	if len(manifest.Curricula) != 6 {
		t.Fatalf("expected 6 curricula in manifest, got %d", len(manifest.Curricula))
	}

	svc := NewService(nil)
	for _, locale := range []string{"en", "id"} {
		allSkills, err := svc.ListSkills("stu-1", "ALL", 0, locale)
		if err != nil {
			t.Fatalf("ListSkills(ALL, %s): %v", locale, err)
		}
		liveByCode := make(map[string]SkillView, len(allSkills))
		for _, sk := range allSkills {
			if _, dup := liveByCode[sk.Code]; dup {
				t.Errorf("locale %s: duplicate skill %q in live catalog", locale, sk.Code)
			}
			liveByCode[sk.Code] = sk
		}

		expectedByTrack := make(map[string][]string, len(manifest.Curricula))
		manifestByCode := make(map[string]struct {
			grade     int
			curricula map[string]bool
		}, len(manifest.Skills))
		for _, sk := range manifest.Skills {
			set := make(map[string]bool, len(sk.Curricula))
			for _, c := range sk.Curricula {
				set[c] = true
				expectedByTrack[c] = append(expectedByTrack[c], sk.Code)
			}
			manifestByCode[sk.Code] = struct {
				grade     int
				curricula map[string]bool
			}{grade: sk.Grade, curricula: set}

			live, ok := liveByCode[sk.Code]
			if !ok {
				t.Errorf("locale %s: manifest skill %q missing from live catalog", locale, sk.Code)
				continue
			}
			if live.Grade != sk.Grade {
				t.Errorf("locale %s: skill %q grade=%d, manifest grade=%d", locale, sk.Code, live.Grade, sk.Grade)
			}
			if live.Category != sk.Category {
				t.Errorf("locale %s: skill %q category=%q, manifest category=%q", locale, sk.Code, live.Category, sk.Category)
			}
			if live.Name == "" {
				t.Errorf("locale %s: skill %q has empty localized name", locale, sk.Code)
			}
		}

		if len(allSkills) != len(manifest.Skills) {
			t.Errorf("locale %s: live catalog has %d skills, manifest has %d", locale, len(allSkills), len(manifest.Skills))
		}

		summaryCount := make(map[string]int, 6)
		for _, cur := range svc.ListCurricula(locale) {
			summaryCount[cur.Code] = cur.SkillCount
		}

		for _, cur := range manifest.Curricula {
			track := cur.Code
			want := append([]string(nil), expectedByTrack[track]...)
			sort.Strings(want)

			skills, err := svc.ListSkills("stu-1", track, 0, locale)
			if err != nil {
				t.Fatalf("ListSkills(%s, %s): %v", track, locale, err)
			}
			seen := make(map[string]bool, len(skills))
			got := make([]string, 0, len(skills))
			for _, sk := range skills {
				if seen[sk.Code] {
					t.Errorf("locale %s track %s: duplicate skill %q", locale, track, sk.Code)
					continue
				}
				seen[sk.Code] = true
				got = append(got, sk.Code)
				if m, ok := manifestByCode[sk.Code]; ok && sk.Grade != m.grade {
					t.Errorf("locale %s track %s: skill %q grade=%d, manifest grade=%d", locale, track, sk.Code, sk.Grade, m.grade)
				}
			}
			sort.Strings(got)

			if summaryCount[track] != len(want) {
				t.Errorf("locale %s track %s: ListCurricula skillCount=%d, manifest=%d", locale, track, summaryCount[track], len(want))
			}

			gotSet := make(map[string]bool, len(got))
			for _, code := range got {
				gotSet[code] = true
			}
			wantSet := make(map[string]bool, len(want))
			for _, code := range want {
				wantSet[code] = true
			}
			for _, code := range want {
				if !gotSet[code] {
					t.Errorf("locale %s track %s: missing skill %q", locale, track, code)
				}
			}
			for _, code := range got {
				if !wantSet[code] {
					t.Errorf("locale %s track %s: unexpected extra skill %q", locale, track, code)
				}
			}
		}

		if got := summaryCount["CAMBRIDGE_0096"]; got != 124 {
			t.Errorf("locale %s: CAMBRIDGE_0096 count=%d, want 124", locale, got)
		}
		if got := summaryCount["KURIKULUM_MERDEKA"]; got != 141 {
			t.Errorf("locale %s: KURIKULUM_MERDEKA count=%d, want 141", locale, got)
		}
	}
}

func TestHOTSWheelRoutesSumDiffAndOriginalPrice(t *testing.T) {
	manifest := loadCurriculaManifest(t)
	svc := NewService(nil)

	targets := []struct {
		code          string
		grade         int
		ageBand       string
		heuristicCode string
		templateCode  string
		otherBands    []string
	}{
		{
			code:          "wp-sum-difference",
			grade:         3,
			ageBand:       "8-11",
			heuristicCode: "DRAW_MODELS",
			templateCode:  "g3_hots_sum_diff",
			otherBands:    []string{"6-9", "10-13"},
		},
		{
			code:          "pct-original-price",
			grade:         6,
			ageBand:       "10-13",
			heuristicCode: "WORK_BACKWARDS",
			templateCode:  "g6_percent_discount_orig",
			otherBands:    []string{"6-9", "8-11"},
		},
	}

	for _, locale := range []string{"en", "id"} {
		wheelAll, err := svc.GetHOTSWheel("stu-1", "ALL", locale)
		if err != nil {
			t.Fatalf("GetHOTSWheel(ALL, %s): %v", locale, err)
		}
		occurrences := make(map[string][]string)
		for _, q := range wheelAll {
			for _, h := range q.Heuristics {
				for _, sk := range h.Skills {
					occurrences[sk.Code] = append(occurrences[sk.Code], h.Code)
				}
			}
		}

		// Exact HOTS wheel set: every manifest HOTS_WHEEL skill appears once in its declared heuristic, with no extras.
		expectedWheel := make(map[string]string)
		for _, sk := range manifest.Skills {
			if !containsStr(sk.Curricula, "HOTS_WHEEL") {
				continue
			}
			if sk.HeuristicCode == "" {
				t.Errorf("manifest HOTS_WHEEL skill %q has empty heuristicCode", sk.Code)
				continue
			}
			expectedWheel[sk.Code] = sk.HeuristicCode
			locs := occurrences[sk.Code]
			if len(locs) != 1 || locs[0] != sk.HeuristicCode {
				t.Errorf("locale %s: HOTS_WHEEL skill %q wheel locations=%v, want [%s]", locale, sk.Code, locs, sk.HeuristicCode)
			}
		}
		for code, locs := range occurrences {
			if _, ok := expectedWheel[code]; !ok {
				t.Errorf("locale %s: unexpected extra skill %q in live HOTS wheel at %v", locale, code, locs)
			}
		}

		for _, tc := range targets {
			locs := occurrences[tc.code]
			if len(locs) != 1 || locs[0] != tc.heuristicCode {
				t.Errorf("locale %s: skill %q wheel locations=%v, want [%s]", locale, tc.code, locs, tc.heuristicCode)
			}

			// Appears once in matching age band.
			bandWheel, err := svc.GetHOTSWheel("stu-1", tc.ageBand, locale)
			if err != nil {
				t.Fatalf("GetHOTSWheel(%s, %s): %v", tc.ageBand, locale, err)
			}
			bandHits := 0
			for _, q := range bandWheel {
				for _, h := range q.Heuristics {
					for _, sk := range h.Skills {
						if sk.Code == tc.code {
							bandHits++
							if h.Code != tc.heuristicCode {
								t.Errorf("locale %s band %s: %q in wrong heuristic %q", locale, tc.ageBand, tc.code, h.Code)
							}
							if sk.Grade != tc.grade || sk.AgeBand != tc.ageBand || sk.HeuristicCode != tc.heuristicCode {
								t.Errorf("locale %s band %s: unexpected skill metadata %+v", locale, tc.ageBand, sk)
							}
						}
					}
				}
			}
			if bandHits != 1 {
				t.Errorf("locale %s band %s: expected %q once, got %d", locale, tc.ageBand, tc.code, bandHits)
			}

			// Excluded from unrelated age bands.
			for _, other := range tc.otherBands {
				ow, err := svc.GetHOTSWheel("stu-1", other, locale)
				if err != nil {
					t.Fatalf("GetHOTSWheel(%s, %s): %v", other, locale, err)
				}
				for _, q := range ow {
					for _, h := range q.Heuristics {
						for _, sk := range h.Skills {
							if sk.Code == tc.code {
								t.Errorf("locale %s band %s: %q leaked into wrong age band (heuristic %s)", locale, other, tc.code, h.Code)
							}
						}
					}
				}
			}

			// Standard practice tracks and grade filter remain intact; excluded from unrelated grades.
			for _, track := range []string{"SINGAPORE_MOE", "CHALLENGING_MATHS", "HOTS_WHEEL"} {
				inGrade, err := svc.ListSkills("stu-1", track, tc.grade, locale)
				if err != nil {
					t.Fatalf("ListSkills(%s, G%d, %s): %v", track, tc.grade, locale, err)
				}
				found := false
				for _, sk := range inGrade {
					if sk.Code == tc.code {
						found = true
						break
					}
				}
				if !found {
					t.Errorf("locale %s: %q missing from track %s G%d", locale, tc.code, track, tc.grade)
				}

				for g := 1; g <= 6; g++ {
					if g == tc.grade {
						continue
					}
					otherGrade, err := svc.ListSkills("stu-1", track, g, locale)
					if err != nil {
						t.Fatalf("ListSkills(%s, G%d, %s): %v", track, g, locale, err)
					}
					for _, sk := range otherGrade {
						if sk.Code == tc.code {
							t.Errorf("locale %s: %q leaked into unrelated grade G%d on track %s", locale, tc.code, g, track)
						}
					}
				}
			}

			// Practice session generates valid questions with matching heuristic code & grade.
			sess, err := svc.StartPracticeSession("stu-1", tc.code, locale)
			if err != nil {
				t.Fatalf("StartPracticeSession(%s, %s): %v", tc.code, locale, err)
			}
			if len(sess.Questions) != 10 {
				t.Fatalf("StartPracticeSession(%s, %s): got %d questions, want 10", tc.code, locale, len(sess.Questions))
			}
			for _, q := range sess.Questions {
				if q.TemplateCode != tc.templateCode || q.SkillCode != tc.code || q.Grade != tc.grade {
					t.Errorf("locale %s %s: unexpected question header %+v", locale, tc.code, q)
				}
				if q.HeuristicCode != tc.heuristicCode || q.HeuristicName == "" {
					t.Errorf("locale %s %s: heuristic mismatch code=%q name=%q, want %q", locale, tc.code, q.HeuristicCode, q.HeuristicName, tc.heuristicCode)
				}
				prob, ok := mathengine.GenerateByCode(q.TemplateCode, q.Seed, locale)
				if !ok {
					t.Fatalf("GenerateByCode(%s, %d, %s) failed", q.TemplateCode, q.Seed, locale)
				}
				if !mathengine.Grade(prob, prob.Solution.CorrectAnswers).IsCorrect {
					t.Errorf("locale %s %s seed %d: generated solution failed self-grade", locale, tc.code, q.Seed)
				}
			}
		}
	}
}

func probeTemplatePool(t *testing.T, templateCode string, maxSeeds int) map[string]bool {
	t.Helper()
	pool := make(map[string]bool)
	for seed := int64(1); seed <= int64(maxSeeds); seed++ {
		prob, ok := mathengine.GenerateByCode(templateCode, seed, "en")
		if !ok {
			t.Fatalf("GenerateByCode(%s, %d, en) not found", templateCode, seed)
		}
		pool[questionFingerprint(prob.Question)] = true
	}
	return pool
}

func templateHasLargePool(t *testing.T, templateCode string, maxSeeds, minUnique int) bool {
	t.Helper()
	pool := make(map[string]struct{}, minUnique)
	for seed := int64(1); seed <= int64(maxSeeds); seed++ {
		prob, ok := mathengine.GenerateByCode(templateCode, seed, "en")
		if !ok {
			t.Fatalf("GenerateByCode(%s, %d, en) not found", templateCode, seed)
		}
		pool[questionFingerprint(prob.Question)] = struct{}{}
		if len(pool) >= minUnique {
			return true
		}
	}
	return false
}

func TestCatalogSkillsWithLargePoolsHaveNoRepeatedQuestions(t *testing.T) {
	svc := NewService(nil)
	largePool := make(map[string]bool)
	for _, sk := range svc.catalog {
		if _, done := largePool[sk.templateCode]; !done {
			largePool[sk.templateCode] = templateHasLargePool(t, sk.templateCode, 300, practiceSessionQuestionCount)
		}
	}

	checked := 0
	for _, sk := range svc.catalog {
		if !largePool[sk.templateCode] {
			continue
		}
		checked++
		sess, err := svc.StartPracticeSession("stu-1", sk.code, "en")
		if err != nil {
			t.Fatalf("skill %s (%s): %v", sk.code, sk.templateCode, err)
		}
		if len(sess.Questions) != practiceSessionQuestionCount {
			t.Fatalf("skill %s (%s): got %d questions, want %d", sk.code, sk.templateCode, len(sess.Questions), practiceSessionQuestionCount)
		}
		seen := make(map[string]int, len(sess.Questions))
		for i, q := range sess.Questions {
			fp := questionFingerprint(q)
			if prev, dup := seen[fp]; dup {
				t.Errorf("skill %s (%s): repeated question at positions %d and %d", sk.code, sk.templateCode, prev, i)
			}
			seen[fp] = i
		}
	}
	if checked == 0 {
		t.Fatal("expected at least one skill with a large question pool")
	}
}

func TestNewServiceInstancesRandomizeFirstSessionSeeds(t *testing.T) {
	first := NewService(nil)
	second := NewService(nil)
	sessA, err := first.StartPracticeSession("stu-1", "num-add-within-20", "en")
	if err != nil {
		t.Fatal(err)
	}
	sessB, err := second.StartPracticeSession("stu-1", "num-add-within-20", "en")
	if err != nil {
		t.Fatal(err)
	}

	seedsA := make([]int64, len(sessA.Questions))
	seedsB := make([]int64, len(sessB.Questions))
	for i, q := range sessA.Questions {
		if q.Seed <= 0 {
			t.Fatalf("session A seed %d is not positive: %d", i, q.Seed)
		}
		seedsA[i] = q.Seed
	}
	for i, q := range sessB.Questions {
		if q.Seed <= 0 {
			t.Fatalf("session B seed %d is not positive: %d", i, q.Seed)
		}
		seedsB[i] = q.Seed
	}
	if len(seedsA) == 0 || len(seedsB) == 0 {
		t.Fatal("expected non-empty session seed lists")
	}
	if seedsA[0] == seedsB[0] {
		t.Fatalf("expected different first-session seeds across service instances, both got %d", seedsA[0])
	}
	if seedsA[0] == 100101 {
		t.Fatalf("first-session seed %d came from the legacy deterministic sequence", seedsA[0])
	}
}

func TestPracticeSeedsStayWithinJavaScriptSafeIntegerRange(t *testing.T) {
	const maxSafeSeed = int64(1<<53 - 1)

	for i := 0; i < 1000; i++ {
		seed := randomBaseSeed()
		if seed < 1 || seed > maxSafeSeed {
			t.Fatalf("randomBaseSeed draw %d = %d, want within [1, %d]", i, seed, maxSafeSeed)
		}
	}

	svc := NewService(nil)
	if len(svc.catalog) == 0 {
		t.Fatal("expected non-empty skill catalog")
	}
	for _, sk := range svc.catalog {
		sess, err := svc.StartPracticeSession("stu-1", sk.code, "en")
		if err != nil {
			t.Fatalf("skill %s: %v", sk.code, err)
		}
		if len(sess.Questions) != practiceSessionQuestionCount {
			t.Fatalf("skill %s: got %d questions, want %d", sk.code, len(sess.Questions), practiceSessionQuestionCount)
		}
		for i, q := range sess.Questions {
			if q.Seed < 1 || q.Seed > maxSafeSeed {
				t.Errorf("skill %s question %d seed %d outside [1, %d]", sk.code, i, q.Seed, maxSafeSeed)
			}
		}
	}
}

func TestAllCatalogSkillsProduceTenUniqueQuestionsAcrossSessions(t *testing.T) {
	const sessionsPerSkill = 25
	baseSvc := NewService(nil)
	if len(baseSvc.catalog) < 167 {
		t.Fatalf("expected at least 167 catalog skills, got %d", len(baseSvc.catalog))
	}
	for _, sk := range baseSvc.catalog {
		sk := sk
		t.Run(sk.code, func(t *testing.T) {
			t.Parallel()
			svc := NewService(nil)
			for s := 0; s < sessionsPerSkill; s++ {
				sess, err := svc.StartPracticeSession("stu-norepeat", sk.code, "en")
				if err != nil {
					t.Fatalf("skill %s (%s) session %d: %v", sk.code, sk.templateCode, s, err)
				}
				if len(sess.Questions) != practiceSessionQuestionCount {
					t.Fatalf("skill %s (%s) session %d: got %d questions, want %d", sk.code, sk.templateCode, s, len(sess.Questions), practiceSessionQuestionCount)
				}
				seen := make(map[string]int, practiceSessionQuestionCount)
				for i, q := range sess.Questions {
					fp := questionFingerprint(q)
					if prev, dup := seen[fp]; dup {
						t.Fatalf("skill %s (%s) session %d: repeated question at positions %d and %d", sk.code, sk.templateCode, s, prev, i)
					}
					seen[fp] = i
				}
			}
		})
	}
}

func TestPracticeSessionTinyPoolFallback(t *testing.T) {
	svc := NewService(nil)
	pool := probeTemplatePool(t, "g5_quad_properties_mcq", 500)
	if len(pool) < practiceSessionQuestionCount {
		t.Fatalf("g5_quad_properties_mcq expected >= %d unique questions after #82 Part 2, got %d", practiceSessionQuestionCount, len(pool))
	}
	sess, err := svc.StartPracticeSession("stu-1", "geo-quadrilaterals", "en")
	if err != nil {
		t.Fatal(err)
	}
	if len(sess.Questions) != practiceSessionQuestionCount {
		t.Fatalf("got %d questions, want %d", len(sess.Questions), practiceSessionQuestionCount)
	}
	uniqueInSession := make(map[string]bool, practiceSessionQuestionCount)
	for i, q := range sess.Questions {
		fp := questionFingerprint(q)
		if !pool[fp] {
			t.Fatalf("question %d fingerprint %s not in the known template pool", i, fp)
		}
		if uniqueInSession[fp] {
			t.Fatalf("question %d repeats an earlier question in geo-quadrilaterals session", i)
		}
		uniqueInSession[fp] = true
	}
	if len(uniqueInSession) != practiceSessionQuestionCount {
		t.Fatalf("session discovered %d unique questions, want %d", len(uniqueInSession), practiceSessionQuestionCount)
	}
}

func TestTrainingWidenedMCQVersionsGradeLegacyAndCurrent(t *testing.T) {
	const code = "g5_quad_properties_mcq"
	if got := mathengine.CurrentTemplateVersion(code); got != 3 {
		t.Fatalf("%s CurrentTemplateVersion = %d, want 3", code, got)
	}
	var seed int64
	var v1Key, v2Key, v3Key string
	for s := int64(1); s <= 500; s++ {
		p0, ok0 := mathengine.GenerateByCodeVersion(code, 0, s, "en")
		p1, ok1 := mathengine.GenerateByCodeVersion(code, 1, s, "en")
		p2, ok2 := mathengine.GenerateByCodeVersion(code, 2, s, "en")
		p3, ok3 := mathengine.GenerateByCodeVersion(code, 3, s, "en")
		if !ok0 || !ok1 || !ok2 || !ok3 {
			t.Fatalf("%s seed %d: missing version", code, s)
		}
		k0 := p0.Solution.CorrectAnswers["choice"]
		k1 := p1.Solution.CorrectAnswers["choice"]
		k2 := p2.Solution.CorrectAnswers["choice"]
		k3 := p3.Solution.CorrectAnswers["choice"]
		if k0 == k1 && k1 != k2 && p3.Question.Stem != p0.Question.Stem {
			seed, v1Key, v2Key, v3Key = s, k1, k2, k3
			break
		}
	}
	if seed == 0 {
		t.Fatalf("no seed found where %s differs across v0/v1, v2, and v3", code)
	}

	makeSession := func(id, student string, version int) *activePractice {
		return &activePractice{
			sessionID:        id,
			studentID:        student,
			skillCode:        "geo-quadrilaterals",
			templateCode:     code,
			generatorVersion: version,
			seeds:            []int64{seed},
			answered:         map[int]bool{},
		}
	}
	check := func(name string, version int, choice string, wantCorrect bool) {
		t.Helper()
		svc := NewService(nil)
		svc.sessions[name] = makeSession(name, "stu-"+name, version)
		res, _, err := svc.SubmitPracticeAnswer(context.Background(), "stu-"+name, name, 1, "en", map[string]string{"choice": choice})
		if err != nil {
			t.Fatalf("%s: SubmitPracticeAnswer err=%v", name, err)
		}
		if res.IsCorrect != wantCorrect {
			t.Fatalf("%s (v%d choice=%q): IsCorrect=%v, want %v", name, version, choice, res.IsCorrect, wantCorrect)
		}
	}
	check("v0-accepts-legacy", 0, v1Key, true)
	check("v0-rejects-v2", 0, v2Key, false)
	check("v1-accepts-legacy", 1, v1Key, true)
	check("v1-rejects-v2", 1, v2Key, false)
	check("v2-accepts-shuffled-legacy", 2, v2Key, true)
	check("v2-rejects-unshuffled-legacy", 2, v1Key, false)
	check("v3-accepts-widened", 3, v3Key, true)
}

func TestSelectPracticeSeedsTinyPoolFallbackAndRetryBound(t *testing.T) {
	t.Run("two-question pool", func(t *testing.T) {
		questions := []mathengine.RenderedQuestion{
			{Stem: "Question A"},
			{Stem: "Question B"},
		}
		calls := 0
		fallbackCalls := 0
		seeds, err := selectPracticeSeeds(practiceSessionQuestionCount, 100000, func(seed int64) (mathengine.RenderedQuestion, bool) {
			calls++
			return questions[seed%2], true
		}, func(uniqueCount int) {
			fallbackCalls++
			if uniqueCount != 2 {
				t.Errorf("fallback uniqueCount=%d, want 2", uniqueCount)
			}
		})
		if err != nil {
			t.Fatal(err)
		}
		if len(seeds) != practiceSessionQuestionCount {
			t.Fatalf("got %d seeds, want %d", len(seeds), practiceSessionQuestionCount)
		}
		if calls > practiceSessionQuestionCount*maxQuestionDedupAttempts {
			t.Fatalf("generator called %d times, above retry bound %d", calls, practiceSessionQuestionCount*maxQuestionDedupAttempts)
		}
		if fallbackCalls == 0 {
			t.Fatal("expected fallback to be used for a 2-question pool")
		}
		fps := make([]string, len(seeds))
		for i, seed := range seeds {
			fps[i] = questionFingerprint(questions[seed%2])
		}
		seen := make(map[string]bool)
		firstRepeat := -1
		for i, fp := range fps {
			if i > 0 && fp == fps[i-1] {
				t.Fatalf("consecutive repeat at position %d", i)
			}
			if firstRepeat == -1 && seen[fp] {
				firstRepeat = i
			}
			seen[fp] = true
		}
		if len(seen) != 2 {
			t.Fatalf("got %d unique questions, want 2", len(seen))
		}
		if firstRepeat != 2 {
			t.Fatalf("first repeat at position %d, want 2", firstRepeat)
		}
	})

	t.Run("one-question pool", func(t *testing.T) {
		only := mathengine.RenderedQuestion{Stem: "Only question"}
		calls := 0
		fallbackCalls := 0
		seeds, err := selectPracticeSeeds(practiceSessionQuestionCount, 100000, func(seed int64) (mathengine.RenderedQuestion, bool) {
			calls++
			return only, true
		}, func(uniqueCount int) {
			fallbackCalls++
			if uniqueCount != 1 {
				t.Errorf("fallback uniqueCount=%d, want 1", uniqueCount)
			}
		})
		if err != nil {
			t.Fatal(err)
		}
		if len(seeds) != practiceSessionQuestionCount {
			t.Fatalf("got %d seeds, want %d", len(seeds), practiceSessionQuestionCount)
		}
		if calls > practiceSessionQuestionCount*maxQuestionDedupAttempts {
			t.Fatalf("generator called %d times, above retry bound %d", calls, practiceSessionQuestionCount*maxQuestionDedupAttempts)
		}
		if fallbackCalls != practiceSessionQuestionCount-1 {
			t.Fatalf("fallback called %d times, want %d", fallbackCalls, practiceSessionQuestionCount-1)
		}
		for i, seed := range seeds {
			if seed != seeds[0] {
				t.Fatalf("seed %d = %d, want repeated unique seed %d", i, seed, seeds[0])
			}
		}
	})
}

func TestLegacySavedPracticeSessionSeedsLoadAndGradeIdentically(t *testing.T) {
	svc := NewService(nil)
	seeds := make([]int64, practiceSessionQuestionCount)
	for i := range seeds {
		seeds[i] = 100101 + int64(i)
	}
	sess := &activePractice{
		sessionID:    "trn-legacy-100101-100110",
		studentID:    "stu-legacy",
		skillCode:    "num-add-within-20",
		templateCode: "g1_add_within_20",
		seeds:        seeds,
		answered:     make(map[int]bool),
	}
	svc.sessions[sess.sessionID] = sess

	ctx := context.Background()
	var finalView PracticeSession
	for i, seed := range seeds {
		prob, ok := mathengine.GenerateByCode(sess.templateCode, seed, "en")
		if !ok {
			t.Fatalf("GenerateByCode(%s, %d, en) not found", sess.templateCode, seed)
		}
		want := mathengine.Grade(prob, prob.Solution.CorrectAnswers)
		got, view, err := svc.SubmitPracticeAnswer(ctx, sess.studentID, sess.sessionID, i+1, "en", prob.Solution.CorrectAnswers)
		if err != nil {
			t.Fatalf("submit legacy seed %d: %v", seed, err)
		}
		if got.IsCorrect != want.IsCorrect || !reflect.DeepEqual(got.CorrectAnswers, want.CorrectAnswers) || !reflect.DeepEqual(got.WorkedSolution, want.WorkedSolution) {
			t.Fatalf("legacy seed %d graded differently: got=%+v want=%+v", seed, got, want)
		}
		if !got.IsCorrect {
			t.Fatalf("legacy seed %d correct answer was graded wrong", seed)
		}
		if view.Answered != i+1 || view.Correct != i+1 {
			t.Fatalf("legacy seed %d view answered=%d correct=%d, want %d/%d", seed, view.Answered, view.Correct, i+1, i+1)
		}
		finalView = view
	}
	if finalView.StarsEarned != 3 {
		t.Fatalf("legacy session stars=%d, want 3", finalView.StarsEarned)
	}
}

func TestRefreshSkillAveragesWithoutPool(t *testing.T) {
	svc := NewService(nil)
	count, err := svc.RefreshSkillAverages(context.Background())
	if err != nil || count != 0 {
		t.Fatalf("expected 0, nil without a pool, got count=%d err=%v", count, err)
	}
	if MinBenchmarkAttemptsPerStudent != 10 || MinBenchmarkQualifyingStudents != 50 || BenchmarkMaxAge != 48*time.Hour {
		t.Fatalf("unexpected benchmark constants: attempts=%d students=%d maxAge=%v", MinBenchmarkAttemptsPerStudent, MinBenchmarkQualifyingStudents, BenchmarkMaxAge)
	}
	canceledCtx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, err := svc.ListSkillsContext(canceledCtx, "stu-1", "ALL", 0, "en"); !errors.Is(err, context.Canceled) {
		t.Fatalf("ListSkillsContext(canceled) err=%v, want context.Canceled", err)
	}
	if _, err := svc.GetHOTSWheelContext(canceledCtx, "stu-1", "ALL", "en"); !errors.Is(err, context.Canceled) {
		t.Fatalf("GetHOTSWheelContext(canceled) err=%v, want context.Canceled", err)
	}
}

func TestInMemoryReadsCheckContextAfterWaitingOnMutex(t *testing.T) {
	cases := []struct {
		name string
		call func(svc *Service, ctx context.Context) error
	}{
		{
			name: "ListSkillsContext",
			call: func(svc *Service, ctx context.Context) error {
				_, err := svc.ListSkillsContext(ctx, "stu-wait", "ALL", 0, "en")
				return err
			},
		},
		{
			name: "GetHOTSWheelContext",
			call: func(svc *Service, ctx context.Context) error {
				_, err := svc.GetHOTSWheelContext(ctx, "stu-wait", "ALL", "en")
				return err
			},
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			svc := NewService(nil)
			ctx, cancel := context.WithCancel(context.Background())
			passedPreLock := make(chan struct{})

			svc.mu.Lock()
			svc.beforeMemLock = func() {
				close(passedPreLock)
			}

			errCh := make(chan error, 1)
			go func() {
				errCh <- tc.call(svc, ctx)
			}()

			<-passedPreLock
			cancel()
			svc.mu.Unlock()

			if err := <-errCh; !errors.Is(err, context.Canceled) {
				t.Fatalf("%s canceled after passing pre-lock check: err=%v, want context.Canceled", tc.name, err)
			}
		})
	}
}
