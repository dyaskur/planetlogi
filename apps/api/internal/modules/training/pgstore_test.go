package training

import (
	"context"
	"database/sql"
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
		sessionID:    sessionID,
		studentID:    studentID,
		skillCode:    "num-add-within-20",
		templateCode: "g1_add_within_20",
		seeds:        seeds,
		answered:     make(map[int]bool),
	}
	if err := writer.saveSessionPG(ctx, stored, 1); err != nil {
		t.Fatalf("save legacy practice session: %v", err)
	}

	restarted := NewServiceWithPG(pool, nil)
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

	const testSkill = "num-add-within-20"
	t.Cleanup(func() {
		cleanupCtx := context.Background()
		if _, err := pool.Exec(cleanupCtx, `DELETE FROM training_skill_averages WHERE skill_code = $1`, testSkill); err != nil {
			t.Error(err)
		}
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

	var studentSeq int
	createStudent := func(windowCount, pct int) string {
		t.Helper()
		var id string
		if err := pool.QueryRow(ctx, `
			INSERT INTO student_profiles (parent_account_id, login_id, password_hash, first_name, masked_display_name, grade, crew_code)
			VALUES ($1::uuid, $2, 'synthetic-hash', 'Avg Pilot', 'Avg Pilot', 1, $3)
			RETURNING id::text
		`, parentID, fmt.Sprintf("avg-pilot-%s-%02d", suffix, studentSeq), fmt.Sprintf("AVG%06d", studentSeq)).Scan(&id); err != nil {
			t.Fatalf("create synthetic student %d: %v", studentSeq, err)
		}
		studentSeq++
		correct := windowCount * pct / 100
		if _, err := pool.Exec(ctx, `
			INSERT INTO training_skill_stats (student_id, skill_code, recent_window_count, recent_correct_count, proficiency_pct, proficiency_tier)
			VALUES ($1::uuid, $2, $3, $4, $5, 'MASTERY')
		`, id, testSkill, windowCount, correct, pct); err != nil {
			t.Fatalf("seed skill stats for synthetic student %s: %v", id, err)
		}
		return id
	}

	// 49 students with >= 10 attempts qualify, while 5 students with 9 attempts must be excluded.
	for i := 0; i < MinBenchmarkQualifyingStudents-1; i++ {
		createStudent(MinBenchmarkAttemptsPerStudent, 81)
	}
	var reporterID string
	for i := 0; i < 5; i++ {
		id := createStudent(MinBenchmarkAttemptsPerStudent-1, 0)
		if i == 0 {
			reporterID = id
		}
	}

	svc := NewServiceWithPG(pool, nil)
	skillAvg := func() *int {
		t.Helper()
		skills, err := svc.ListSkills(reporterID, "SINGAPORE_MOE", 1, "en")
		if err != nil {
			t.Fatalf("ListSkills: %v", err)
		}
		for _, sk := range skills {
			if sk.Code == testSkill {
				return sk.NationalAvgPct
			}
		}
		t.Fatalf("skill %q not returned by ListSkills", testSkill)
		return nil
	}
	publishedRowCount := func() int {
		t.Helper()
		var count int
		if err := pool.QueryRow(ctx, `SELECT COUNT(*) FROM training_skill_averages WHERE skill_code = $1`, testSkill).Scan(&count); err != nil {
			t.Fatalf("count training_skill_averages: %v", err)
		}
		return count
	}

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
	if avg := skillAvg(); avg != nil {
		t.Fatalf("expected nil NationalAvgPct with 49 qualifying students, got %d", *avg)
	}

	// The 50th qualifying student unlocks publication; the 5 students with 9 attempts stay excluded.
	// Average of the 50 qualifying students = (49*81 + 56) / 50 = 80.5 -> rounded 81.
	// Including the 5 non-qualifying 0% rows would instead give 73.
	fiftiethID := createStudent(MinBenchmarkAttemptsPerStudent, 56)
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
	avg := skillAvg()
	if avg == nil {
		t.Fatalf("expected non-nil NationalAvgPct with 50 qualifying students")
	}
	if *avg != 81 {
		t.Fatalf("expected rounded average 81 of only the 50 qualifying students, got %d", *avg)
	}

	// Dropping back to 49 qualifying students removes the stale published row.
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
	if avg := skillAvg(); avg != nil {
		t.Fatalf("expected nil NationalAvgPct after dropping below threshold, got %d", *avg)
	}
}
