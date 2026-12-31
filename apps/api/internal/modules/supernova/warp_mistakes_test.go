package supernova

import (
	"context"
	"os"
	"sync"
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
	student := newWarpStudent(t, pool)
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

func newWarpStudent(t *testing.T, pool *pgxpool.Pool) string {
	t.Helper()
	var student string
	if err := pool.QueryRow(t.Context(), `INSERT INTO student_profiles(parent_account_id,login_id,password_hash,first_name,masked_display_name,grade,crew_code)
SELECT parent_account_id,'warp-'||gen_random_uuid(),password_hash,'Test','Test',1,left(replace(gen_random_uuid()::text,'-',''),9) FROM student_profiles WHERE login_id='pilot1' RETURNING id::text`).Scan(&student); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if _, err := pool.Exec(context.Background(), `DELETE FROM student_profiles WHERE id=$1`, student); err != nil {
			t.Error(err)
		}
	})
	return student
}

// Two instances hold the same running sprint and get different answers. The
// grade that was saved first decides about the score, the bank and the review.
func TestTwoInstancesShareOneWarpGradePG(t *testing.T) {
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
	for round := range 8 {
		student := newWarpStudent(t, pool)
		services := []*Service{NewServiceWithPG(pool, nil), NewServiceWithPG(pool, nil)}
		start, err := services[0].StartSuperWarp(ctx, student, warpTZ, "en", 1, false)
		if err != nil {
			t.Fatal(err)
		}
		right := warpAnswersFromScreen(t, services[0], start, "en")
		wrong := map[int]map[string]string{}
		for index, answer := range right {
			wrong[index] = map[string]string{}
			for key := range answer {
				wrong[index][key] = "9999"
			}
		}
		// Both have the running sprint in memory.
		if _, err := services[1].PauseSuperWarp(ctx, student, start.SessionID, 1); err != nil {
			t.Fatal(err)
		}
		if _, err := services[1].ResumeSuperWarp(ctx, student, start.SessionID, 1); err != nil {
			t.Fatal(err)
		}
		var scores, weekly [2]int
		var errs [2]error
		var wg sync.WaitGroup
		finish := func(i int, answers map[int]map[string]string) {
			var hub HubSummary
			scores[i], hub, errs[i] = services[i].FinishSuperWarp(ctx, student, start.SessionID, "en", answers)
			weekly[i] = hub.WeeklyDiamondScore
		}
		if round < 2 {
			// One after the other, with either set of answers first.
			answers := []map[int]map[string]string{right, wrong}
			finish(round, answers[round])
			finish(1-round, answers[1-round])
		} else {
			for i, answers := range []map[int]map[string]string{right, wrong} {
				wg.Go(func() { finish(i, answers) })
			}
			wg.Wait()
		}
		if errs[0] != nil || errs[1] != nil || scores[0] != scores[1] || weekly != scores {
			t.Fatalf("round %d: scores %v, weekly %v, errors %v", round, scores, weekly, errs)
		}
		var bank int
		if err := pool.QueryRow(ctx, `SELECT count(*) FROM practice_mistakes WHERE student_id=$1`, student).Scan(&bank); err != nil || bank != len(start.Questions)-scores[0] {
			t.Fatalf("round %d: score %d, %d mistakes, err=%v", round, scores[0], bank, err)
		}
		for i, service := range services {
			review := service.WarpReview(student, start.SessionID, "en")
			if len(review) != len(start.Questions) || review[0].IsCorrect != (scores[0] > 0) {
				t.Fatalf("round %d: review of instance %d doesn't fit score %d", round, i, scores[0])
			}
		}
	}
}
