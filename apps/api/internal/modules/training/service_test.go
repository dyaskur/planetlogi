package training

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"sort"
	"sync"
	"testing"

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

	var wg sync.WaitGroup
	errs := make([]error, 2)
	for i := 0; i < 2; i++ {
		q := sess.Questions[i]
		prob, _ := mathengine.GenerateByCode(q.TemplateCode, q.Seed, "en")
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

		if got := summaryCount["CAMBRIDGE_0096"]; got != 104 {
			t.Errorf("locale %s: CAMBRIDGE_0096 count=%d, want 104", locale, got)
		}
		if got := summaryCount["KURIKULUM_MERDEKA"]; got != 120 {
			t.Errorf("locale %s: KURIKULUM_MERDEKA count=%d, want 120", locale, got)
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
