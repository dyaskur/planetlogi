package supernova

import (
	"os"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"
)

// One wrong, one half-filled or open, the rest right: only the wrong one is a mistake.
func TestWrongWarpAnswersReachTheMistakeBankPG(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL not set")
	}
	ctx := t.Context()
	pool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	var student string
	if err := pool.QueryRow(ctx, `INSERT INTO student_profiles(parent_account_id,login_id,password_hash,first_name,masked_display_name,grade,crew_code)
SELECT parent_account_id,'warp-'||gen_random_uuid(),password_hash,'Test','Test',1,left(replace(gen_random_uuid()::text,'-',''),9) FROM student_profiles WHERE login_id='pilot1' RETURNING id::text`).Scan(&student); err != nil {
		t.Fatal(err)
	}
	defer func() {
		if _, err := pool.Exec(ctx, `DELETE FROM student_profiles WHERE id=$1`, student); err != nil {
			t.Error(err)
		}
	}()
	svc := NewServiceWithPG(pool, nil)
	start, err := svc.StartSuperWarp(ctx, student, warpTZ, "en", 1, true)
	if err != nil {
		t.Fatal(err)
	}
	if got := svc.WarpReview(student, start.SessionID, "en"); got != nil {
		t.Fatalf("solutions of a running sprint: %+v", got)
	}
	answers := warpAnswersFromScreen(t, svc, start, "en")
	for key := range answers[1] {
		answers[1][key] = "9999"
	}
	delete(answers, 2)
	for range 2 {
		score, _, err := svc.FinishSuperWarp(ctx, student, start.SessionID, "en", answers)
		if err != nil || score != len(start.Questions)-2 {
			t.Fatalf("score=%d err=%v", score, err)
		}
	}
	var count int
	var instance string
	if err := pool.QueryRow(ctx, `SELECT count(*),min(instance) FROM practice_mistakes WHERE student_id=$1 AND source='super-warp'`, student).Scan(&count, &instance); err != nil || count != 1 || instance != start.SessionID+":q1" {
		t.Fatalf("%d mistakes, first %q, err=%v", count, instance, err)
	}
	review := svc.WarpReview(student, start.SessionID, "id")
	if len(review) != len(start.Questions) || !review[0].Answered || review[0].IsCorrect || review[1].Answered || !review[2].IsCorrect || review[0].Question.Locale != "id" {
		t.Fatalf("review: %+v", review)
	}
	if got := svc.WarpReview("someone-else", start.SessionID, "en"); got != nil {
		t.Fatal("another student sees the review")
	}
}
