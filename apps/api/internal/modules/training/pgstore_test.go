package training

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"os"
	"reflect"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	_ "github.com/jackc/pgx/v5/stdlib"

	dbmigrations "github.com/dyaskur/planetlogi/apps/api/db"
	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
)

func TestLegacySavedPracticeSessionSeedsLoadAndGradeFromPostgres(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL not set; skipping PostgreSQL legacy practice session reload test")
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
		if _, err := pool.Exec(context.Background(), `DELETE FROM student_profiles WHERE id = $1::uuid`, studentID); err != nil {
			t.Error(err)
		}
	})

	seeds := make([]int64, practiceSessionQuestionCount)
	for i := range seeds {
		seeds[i] = 100101 + int64(i)
	}
	sessionID := "trn-legacy-pg-" + studentID
	writer := NewServiceWithPG(pool, nil)
	stored := &activePractice{
		resumeEligible: true,
		sessionID:      sessionID,
		studentID:      studentID,
		skillCode:      "num-add-within-20",
		templateCode:   "g1_add_within_20",
		seeds:          seeds,
		answered:       make(map[int]bool),
	}
	if err := writer.saveSessionPG(ctx, stored, 1); err != nil {
		t.Fatalf("save legacy practice session: %v", err)
	}

	restarted := NewServiceWithPG(pool, nil)
	lockTx, err := pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = lockTx.Rollback(ctx) }()
	if id, err := restarted.latestActiveSessionIDPG(ctx, lockTx, studentID); err != nil || id != sessionID {
		t.Fatalf("lock active session: id=%s err=%v", id, err)
	}
	waitCtx, cancelWait := context.WithTimeout(ctx, 150*time.Millisecond)
	_, waitErr := restarted.ActivePracticeSession(waitCtx, studentID, "en")
	cancelWait()
	if !errors.Is(waitErr, context.DeadlineExceeded) {
		t.Fatalf("concurrent active selection must wait for row lock, got %v", waitErr)
	}
	if err := lockTx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	restored, err := restarted.ActivePracticeSession(ctx, studentID, "en")
	if err != nil || restored.SessionID != sessionID || len(restored.Questions) != len(seeds) {
		t.Fatalf("restore persisted session: %+v, %v", restored, err)
	}
	if _, err := restarted.ActivePracticeSession(ctx, "00000000-0000-0000-0000-000000000000", "en"); !errors.Is(err, ErrSessionNotFound) {
		t.Fatalf("another student must not see the session: %v", err)
	}
	if len(restarted.sessions) != 0 {
		t.Fatalf("fresh service should start with empty in-memory sessions, got %d", len(restarted.sessions))
	}

	tx, err := pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	loaded, err := restarted.loadSessionPG(ctx, tx, sessionID)
	if err != nil {
		_ = tx.Rollback(ctx)
		t.Fatalf("reload legacy practice session: %v", err)
	}
	_ = tx.Rollback(ctx)

	if loaded.sessionID != sessionID || loaded.studentID != studentID || loaded.skillCode != stored.skillCode || loaded.templateCode != stored.templateCode {
		t.Fatalf("loaded session metadata mismatch: got=%+v want session=%s student=%s skill=%s template=%s", loaded, sessionID, studentID, stored.skillCode, stored.templateCode)
	}
	if !reflect.DeepEqual(loaded.seeds, seeds) {
		t.Fatalf("loaded seeds=%v, want %v", loaded.seeds, seeds)
	}
	if len(loaded.answered) != 0 || loaded.correct != 0 {
		t.Fatalf("loaded empty progress answered=%v correct=%d", loaded.answered, loaded.correct)
	}

	var finalView PracticeSession
	for i, seed := range seeds {
		prob, ok := mathengine.GenerateByCode("g1_add_within_20", seed, "en")
		if !ok {
			t.Fatalf("GenerateByCode(g1_add_within_20, %d, en) not found", seed)
		}
		regenerated, ok := mathengine.GenerateByCode(loaded.templateCode, loaded.seeds[i], "en")
		if !ok {
			t.Fatalf("regenerate legacy seed %d not found", loaded.seeds[i])
		}
		if !reflect.DeepEqual(regenerated.Question, prob.Question) {
			t.Fatalf("regenerated legacy question %d differs: got=%+v want=%+v", i, regenerated.Question, prob.Question)
		}
		want := mathengine.Grade(prob, prob.Solution.CorrectAnswers)
		got, view, err := restarted.SubmitPracticeAnswer(ctx, studentID, sessionID, i+1, "en", prob.Solution.CorrectAnswers)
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
	var storedBaseSeed int64
	var storedCorrect int
	if err := pool.QueryRow(ctx, `SELECT seed, correct_count FROM training_practice_sessions WHERE id = $1`, sessionID).Scan(&storedBaseSeed, &storedCorrect); err != nil {
		t.Fatalf("read persisted legacy session: %v", err)
	}
	if storedBaseSeed != seeds[0] || storedCorrect != practiceSessionQuestionCount {
		t.Fatalf("persisted legacy session seed=%d correct=%d, want seed=%d correct=%d", storedBaseSeed, storedCorrect, seeds[0], practiceSessionQuestionCount)
	}
}

func trainingTestScopedDSN(rawDSN, schema string) (string, error) {
	u, err := url.Parse(rawDSN)
	if err != nil {
		return "", err
	}
	q := u.Query()
	q.Set("search_path", schema)
	u.RawQuery = q.Encode()
	return u.String(), nil
}

func TestRefreshSkillAveragesThresholdAndAttemptFilterPG(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL not set; skipping PostgreSQL skill averages test")
	}
	ctx := context.Background()
	suffix := fmt.Sprintf("%d", time.Now().UnixNano())

	adminPool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(adminPool.Close)

	schema := fmt.Sprintf("training_avg_test_%d", time.Now().UnixNano())
	quotedSchema := pgx.Identifier{schema}.Sanitize()
	if _, err := adminPool.Exec(ctx, `CREATE SCHEMA `+quotedSchema); err != nil {
		t.Fatalf("create isolated schema %s: %v", schema, err)
	}
	t.Cleanup(func() {
		if _, err := adminPool.Exec(context.Background(), `DROP SCHEMA IF EXISTS `+quotedSchema+` CASCADE`); err != nil {
			t.Errorf("drop isolated schema %s: %v", schema, err)
		}
	})

	scopedDSN, err := trainingTestScopedDSN(dsn, schema)
	if err != nil {
		t.Fatal(err)
	}
	migrateDB, err := sql.Open("pgx", scopedDSN)
	if err != nil {
		t.Fatal(err)
	}
	migErr := dbmigrations.Up(ctx, migrateDB)
	_ = migrateDB.Close()
	if migErr != nil {
		t.Fatalf("dbmigrations.Up in schema %s: %v", schema, migErr)
	}

	cfg, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		t.Fatal(err)
	}
	if cfg.ConnConfig.RuntimeParams == nil {
		cfg.ConnConfig.RuntimeParams = map[string]string{}
	}
	cfg.ConnConfig.RuntimeParams["search_path"] = schema
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)

	var parentID string
	if err := pool.QueryRow(ctx, `
		INSERT INTO user_accounts (role, email, display_name, password_hash)
		VALUES ('PARENT', $1, 'Averages Test Parent', 'synthetic-hash')
		RETURNING id::text
	`, fmt.Sprintf("averages-test-%s@example.invalid", suffix)).Scan(&parentID); err != nil {
		t.Fatalf("create synthetic parent: %v", err)
	}

	// Use a skill present on both SINGAPORE_MOE (grade 2) and HOTS_WHEEL (ageBand 6-9).
	const testSkill = "wp-bar-model-compare"
	const testCurriculum = "SINGAPORE_MOE"
	const testGrade = 2
	const testAgeBand = "6-9"

	t.Cleanup(func() {
		cleanupCtx := context.Background()
		_, _ = pool.Exec(cleanupCtx, `DELETE FROM training_skill_averages WHERE skill_code = $1`, testSkill)
		if _, err := pool.Exec(cleanupCtx, `DELETE FROM training_skill_stats WHERE skill_code = $1`, testSkill); err != nil {
			t.Error(err)
		}
		if _, err := pool.Exec(cleanupCtx, `DELETE FROM student_profiles WHERE parent_account_id = $1::uuid`, parentID); err != nil {
			t.Error(err)
		}
		if _, err := pool.Exec(cleanupCtx, `DELETE FROM user_accounts WHERE id = $1::uuid`, parentID); err != nil {
			t.Error(err)
		}
	})

	svc := NewServiceWithPG(pool, nil)

	assertAllNilAverages := func(label string, studentID string) {
		t.Helper()
		skills, err := svc.ListSkillsContext(ctx, studentID, "ALL", 0, "en")
		if err != nil {
			t.Fatalf("%s ListSkillsContext(ALL): %v", label, err)
		}
		if len(skills) == 0 {
			t.Fatalf("%s ListSkillsContext(ALL): expected non-empty catalog", label)
		}
		for _, sk := range skills {
			if sk.NationalAvgPct != nil {
				t.Fatalf("%s ListSkillsContext skill %q: expected nil NationalAvgPct, got %d", label, sk.Code, *sk.NationalAvgPct)
			}
		}
		wheel, err := svc.GetHOTSWheelContext(ctx, studentID, "ALL", "en")
		if err != nil {
			t.Fatalf("%s GetHOTSWheelContext(ALL): %v", label, err)
		}
		for _, q := range wheel {
			for _, h := range q.Heuristics {
				for _, sk := range h.Skills {
					if sk.NationalAvgPct != nil {
						t.Fatalf("%s GetHOTSWheelContext skill %q: expected nil NationalAvgPct, got %d", label, sk.Code, *sk.NationalAvgPct)
					}
				}
			}
		}
	}

	skillViewFromList := func(studentID string) SkillView {
		t.Helper()
		skills, err := svc.ListSkillsContext(ctx, studentID, testCurriculum, testGrade, "en")
		if err != nil {
			t.Fatalf("ListSkillsContext: %v", err)
		}
		for _, sk := range skills {
			if sk.Code == testSkill {
				return sk
			}
		}
		t.Fatalf("skill %q not returned by ListSkillsContext", testSkill)
		return SkillView{}
	}
	skillViewFromWheel := func(studentID string) SkillView {
		t.Helper()
		wheel, err := svc.GetHOTSWheelContext(ctx, studentID, testAgeBand, "en")
		if err != nil {
			t.Fatalf("GetHOTSWheelContext: %v", err)
		}
		for _, q := range wheel {
			for _, h := range q.Heuristics {
				for _, sk := range h.Skills {
					if sk.Code == testSkill {
						return sk
					}
				}
			}
		}
		t.Fatalf("skill %q not returned by GetHOTSWheelContext", testSkill)
		return SkillView{}
	}
	publishedRowCount := func() int {
		t.Helper()
		var count int
		if err := pool.QueryRow(ctx, `SELECT COUNT(*) FROM training_skill_averages WHERE skill_code = $1`, testSkill).Scan(&count); err != nil {
			t.Fatalf("count training_skill_averages: %v", err)
		}
		return count
	}

	// 1. Empty database: RefreshSkillAverages publishes 0 rows and both endpoints return nil averages.
	if published, err := svc.RefreshSkillAverages(ctx); err != nil {
		t.Fatalf("RefreshSkillAverages on empty DB: %v", err)
	} else if published != 0 {
		t.Fatalf("expected 0 published skills on empty DB, got %d", published)
	}
	if publishedRowCount() != 0 {
		t.Fatalf("expected 0 rows in training_skill_averages on empty DB")
	}
	assertAllNilAverages("empty DB", "stu-empty")

	var studentSeq int
	createStudentRaw := func(recentResultsJSON []byte, summaryWindowCount, summaryCorrect, summaryPct int) string {
		t.Helper()
		var id string
		if err := pool.QueryRow(ctx, `
			INSERT INTO student_profiles (parent_account_id, login_id, password_hash, first_name, masked_display_name, grade, crew_code)
			VALUES ($1::uuid, $2, 'synthetic-hash', 'Avg Pilot', 'Avg Pilot', $4, $3)
			RETURNING id::text
		`, parentID, fmt.Sprintf("avg-pilot-%s-%02d", suffix, studentSeq), fmt.Sprintf("AVG%06d", studentSeq), testGrade).Scan(&id); err != nil {
			t.Fatalf("create synthetic student %d: %v", studentSeq, err)
		}
		studentSeq++
		if _, err := pool.Exec(ctx, `
			INSERT INTO training_skill_stats (student_id, skill_code, recent_results, recent_window_count, recent_correct_count, proficiency_pct, proficiency_tier)
			VALUES ($1::uuid, $2, $3::jsonb, $4, $5, $6, 'MASTERY')
		`, id, testSkill, recentResultsJSON, summaryWindowCount, summaryCorrect, summaryPct); err != nil {
			t.Fatalf("seed skill stats for synthetic student %s: %v", id, err)
		}
		return id
	}
	makeBoolWindow := func(correct, total int) []bool {
		win := make([]bool, total)
		for i := 0; i < correct; i++ {
			win[i] = true
		}
		return win
	}
	createStudentWithWindow := func(win []bool, summaryWindowCount, summaryCorrect, summaryPct int) string {
		t.Helper()
		raw, err := json.Marshal(win)
		if err != nil {
			t.Fatal(err)
		}
		return createStudentRaw(raw, summaryWindowCount, summaryCorrect, summaryPct)
	}

	// 2 & 3. 49 real qualifying students: 11-attempt [true*9, false*2] -> (9*100)/11 = 81%.
	// Deliberately corrupt summary columns on the first few rows to prove RefreshSkillAverages ignores them.
	win81 := makeBoolWindow(9, 11)
	if gotPct, _ := ComputeProficiency(win81); gotPct != 81 {
		t.Fatalf("expected ComputeProficiency(9/11) = 81, got %d", gotPct)
	}
	for i := 0; i < MinBenchmarkQualifyingStudents-1; i++ {
		summaryPct := 81
		summaryCorrect := 9
		summaryWindow := 11
		if i < 5 {
			summaryPct = 10
			summaryCorrect = 1
			summaryWindow = 5
		}
		createStudentWithWindow(win81, summaryWindow, summaryCorrect, summaryPct)
	}

	// 5 students with 9 real boolean attempts (<10) must be excluded.
	// Give reporterID 6/9 true (66% INCOMPLETE) so we can verify personal stats survive missing-table degradation.
	reporterID := createStudentWithWindow(makeBoolWindow(6, 9), 9, 6, 66)
	for i := 0; i < 4; i++ {
		createStudentWithWindow(makeBoolWindow(0, 9), 9, 0, 0)
	}

	// Bogus summary-drift rows (claimed 15 attempts, 99%) backed by empty/malformed/non-array JSONB must be excluded.
	createStudentRaw([]byte(`[]`), 15, 15, 99)
	createStudentRaw([]byte(`["bad"]`), 15, 15, 99)
	createStudentRaw([]byte(`[true,true,true,true,true,true,true,true,true,"bad"]`), 15, 15, 99)
	createStudentRaw([]byte(`{"correct":15}`), 15, 15, 99)

	published, err := svc.RefreshSkillAverages(ctx)
	if err != nil {
		t.Fatalf("RefreshSkillAverages with 49 qualifying students: %v", err)
	}
	if published != 0 {
		t.Fatalf("expected 0 published skills with 49 qualifying students, got %d", published)
	}
	if publishedRowCount() != 0 {
		t.Fatalf("expected no stored average row with 49 qualifying students")
	}
	if avg := skillViewFromList(reporterID).NationalAvgPct; avg != nil {
		t.Fatalf("expected nil ListSkillsContext NationalAvgPct with 49 qualifying students, got %d", *avg)
	}
	if avg := skillViewFromWheel(reporterID).NationalAvgPct; avg != nil {
		t.Fatalf("expected nil GetHOTSWheelContext NationalAvgPct with 49 qualifying students, got %d", *avg)
	}

	// 50th real qualifying student: 16-attempt [true*9, false*7] -> (9*100)/16 = 56%.
	// Corrupt its summary column to proficiency_pct = 10 to prove only recent_results is trusted.
	// Real average = (49*81 + 56) / 50 = 80.5 -> ROUND = 81.
	win56 := makeBoolWindow(9, 16)
	if gotPct, _ := ComputeProficiency(win56); gotPct != 56 {
		t.Fatalf("expected ComputeProficiency(9/16) = 56, got %d", gotPct)
	}
	fiftiethID := createStudentWithWindow(win56, 16, 1, 10)
	published, err = svc.RefreshSkillAverages(ctx)
	if err != nil {
		t.Fatalf("RefreshSkillAverages with 50 qualifying students: %v", err)
	}
	if published != 1 {
		t.Fatalf("expected 1 published skill with 50 qualifying students, got %d", published)
	}
	if publishedRowCount() != 1 {
		t.Fatalf("expected 1 stored average row with 50 qualifying students")
	}
	listView := skillViewFromList(reporterID)
	if listView.NationalAvgPct == nil || *listView.NationalAvgPct != 81 {
		t.Fatalf("ListSkillsContext NationalAvgPct=%v, want 81", listView.NationalAvgPct)
	}
	wheelView := skillViewFromWheel(reporterID)
	if wheelView.NationalAvgPct == nil || *wheelView.NationalAvgPct != 81 {
		t.Fatalf("GetHOTSWheelContext NationalAvgPct=%v, want 81", wheelView.NationalAvgPct)
	}

	// 4. Stale publication expiry: rows older than BenchmarkMaxAge (48h) are suppressed until refreshed.
	if _, err := pool.Exec(ctx, `
		UPDATE training_skill_averages
		SET computed_at = NOW() - INTERVAL '49 hours'
		WHERE skill_code = $1
	`, testSkill); err != nil {
		t.Fatalf("backdate computed_at: %v", err)
	}
	if avg := skillViewFromList(reporterID).NationalAvgPct; avg != nil {
		t.Fatalf("expected stale ListSkillsContext NationalAvgPct to be nil, got %d", *avg)
	}
	if avg := skillViewFromWheel(reporterID).NationalAvgPct; avg != nil {
		t.Fatalf("expected stale GetHOTSWheelContext NationalAvgPct to be nil, got %d", *avg)
	}
	if published, err = svc.RefreshSkillAverages(ctx); err != nil {
		t.Fatalf("RefreshSkillAverages after stale expiry: %v", err)
	} else if published != 1 {
		t.Fatalf("expected 1 published skill after refresh, got %d", published)
	}
	if avg := skillViewFromList(reporterID).NationalAvgPct; avg == nil || *avg != 81 {
		t.Fatalf("expected refreshed ListSkillsContext NationalAvgPct=81, got %v", avg)
	}
	if avg := skillViewFromWheel(reporterID).NationalAvgPct; avg == nil || *avg != 81 {
		t.Fatalf("expected refreshed GetHOTSWheelContext NationalAvgPct=81, got %v", avg)
	}

	// 5. Dropping back to 49 qualifying students removes the stale published row.
	if _, err := pool.Exec(ctx, `DELETE FROM student_profiles WHERE id = $1::uuid`, fiftiethID); err != nil {
		t.Fatalf("delete 50th student: %v", err)
	}
	published, err = svc.RefreshSkillAverages(ctx)
	if err != nil {
		t.Fatalf("RefreshSkillAverages after dropping below threshold: %v", err)
	}
	if published != 0 {
		t.Fatalf("expected 0 published skills after dropping below threshold, got %d", published)
	}
	if publishedRowCount() != 0 {
		t.Fatalf("expected stale training_skill_averages row to be deleted")
	}
	if avg := skillViewFromList(reporterID).NationalAvgPct; avg != nil {
		t.Fatalf("expected nil ListSkillsContext NationalAvgPct after dropping below threshold, got %d", *avg)
	}
	if avg := skillViewFromWheel(reporterID).NationalAvgPct; avg != nil {
		t.Fatalf("expected nil GetHOTSWheelContext NationalAvgPct after dropping below threshold, got %d", *avg)
	}

	// 7. Context cancellation returns context.Canceled cleanly without hanging.
	t.Run("canceled context", func(t *testing.T) {
		canceledCtx, cancel := context.WithCancel(context.Background())
		cancel()
		if _, err := svc.ListSkillsContext(canceledCtx, reporterID, testCurriculum, testGrade, "en"); !errors.Is(err, context.Canceled) {
			t.Fatalf("ListSkillsContext(canceledCtx) err=%v, want context.Canceled", err)
		}
		if _, err := svc.GetHOTSWheelContext(canceledCtx, reporterID, testAgeBand, "en"); !errors.Is(err, context.Canceled) {
			t.Fatalf("GetHOTSWheelContext(canceledCtx) err=%v, want context.Canceled", err)
		}
		if _, err := svc.loadNationalAveragesPG(canceledCtx); !errors.Is(err, context.Canceled) {
			t.Fatalf("loadNationalAveragesPG(canceledCtx) err=%v, want context.Canceled", err)
		}
	})

	// 8. PG reads and attempt writes do not acquire s.mu.
	t.Run("pg reads and writes bypass mutex", func(t *testing.T) {
		writerID := createStudentWithWindow(makeBoolWindow(1, 2), 2, 1, 50)
		svc.mu.Lock()
		defer svc.mu.Unlock()

		done := make(chan error, 3)
		go func() {
			_, err := svc.ListSkillsContext(ctx, reporterID, testCurriculum, testGrade, "en")
			done <- err
		}()
		go func() {
			_, err := svc.GetHOTSWheelContext(ctx, reporterID, testAgeBand, "en")
			done <- err
		}()
		go func() {
			done <- svc.RecordSkillAttempt(ctx, writerID, "mu-bypass-"+suffix, testSkill, true)
		}()
		for i := 0; i < 3; i++ {
			select {
			case err := <-done:
				if err != nil {
					t.Fatalf("PG call failed while svc.mu held: %v", err)
				}
			case <-time.After(5 * time.Second):
				t.Fatalf("PG call blocked on svc.mu")
			}
		}

		canceledCtx, cancel := context.WithCancel(context.Background())
		cancel()
		if _, err := svc.ListSkillsContext(canceledCtx, reporterID, testCurriculum, testGrade, "en"); !errors.Is(err, context.Canceled) {
			t.Fatalf("ListSkillsContext(canceledCtx) err=%v, want context.Canceled", err)
		}
		if _, err := svc.GetHOTSWheelContext(canceledCtx, reporterID, testAgeBand, "en"); !errors.Is(err, context.Canceled) {
			t.Fatalf("GetHOTSWheelContext(canceledCtx) err=%v, want context.Canceled", err)
		}
	})

	// 6. Missing optional benchmark table degrades gracefully: no error, full personal stats, nil NationalAvgPct.
	t.Run("missing benchmark table degrades gracefully", func(t *testing.T) {
		if _, err := pool.Exec(ctx, `DROP TABLE training_skill_averages`); err != nil {
			t.Fatalf("drop training_skill_averages: %v", err)
		}
		lv := skillViewFromList(reporterID)
		if lv.NationalAvgPct != nil {
			t.Fatalf("expected nil ListSkillsContext NationalAvgPct without benchmark table, got %d", *lv.NationalAvgPct)
		}
		if lv.AttemptsCount != 9 || lv.CorrectCount != 6 || lv.ProficiencyPct != 66 || lv.ProficiencyTier != TierIncomplete {
			t.Fatalf("expected personal stats preserved in ListSkillsContext, got %+v", lv)
		}
		wv := skillViewFromWheel(reporterID)
		if wv.NationalAvgPct != nil {
			t.Fatalf("expected nil GetHOTSWheelContext NationalAvgPct without benchmark table, got %d", *wv.NationalAvgPct)
		}
		if wv.AttemptsCount != 9 || wv.CorrectCount != 6 || wv.ProficiencyPct != 66 || wv.ProficiencyTier != TierIncomplete {
			t.Fatalf("expected personal stats preserved in GetHOTSWheelContext, got %+v", wv)
		}
	})
}
