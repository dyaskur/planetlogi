package training

import (
	"context"
	"os"
	"reflect"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"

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
