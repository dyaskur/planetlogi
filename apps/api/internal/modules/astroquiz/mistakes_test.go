package astroquiz

import (
	"os"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/state"
)

func TestWrongPaperAnswersReachTheMistakeBankPG(t *testing.T) {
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
SELECT parent_account_id,'quiz-'||gen_random_uuid(),password_hash,'Test','Test',1,left(replace(gen_random_uuid()::text,'-',''),9) FROM student_profiles WHERE login_id='pilot1' RETURNING id::text`).Scan(&student); err != nil {
		t.Fatal(err)
	}
	defer func() {
		if _, err := pool.Exec(ctx, `DELETE FROM student_profiles WHERE id=$1`, student); err != nil {
			t.Error(err)
		}
	}()
	svc := NewServiceWithStore(state.NewPGStore(pool), nil)
	count := func() (n int) {
		t.Helper()
		if err := pool.QueryRow(ctx, `SELECT count(*) FROM practice_mistakes WHERE student_id=$1 AND source='astro-quiz'`, student).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}
	paper, err := svc.OpenPaper(ctx, student, "G1-ESS-01", "en")
	if err != nil {
		t.Fatal(err)
	}
	st := svc.attempts[student]["G1-ESS-01"]
	drafts := map[int]map[string]string{}
	// Questions 1 and 2 are wrong, 3 is right and the others stay open.
	for i := 1; i <= 3; i++ {
		prob, ok := mathengine.GenerateByCodeVersion(st.templateCodes[i-1], st.templateVersions[i-1], st.questionSeeds[i-1], "en")
		if !ok {
			t.Fatal("question could not be regenerated")
		}
		drafts[i] = map[string]string{}
		for key, value := range prob.Solution.CorrectAnswers {
			if i < 3 {
				value = "9999"
			}
			drafts[i][key] = value
		}
	}
	if _, err := svc.SavePaper(ctx, student, paper.PaperCode, "en", 0, drafts); err != nil || count() != 0 {
		t.Fatalf("saving is not handing in: %d mistakes, err=%v", count(), err)
	}
	for range 2 {
		view, err := svc.SubmitPaper(ctx, student, paper.PaperCode, "en", 0, nil)
		if err != nil || view.Score != 1 {
			t.Fatalf("score=%d err=%v", view.Score, err)
		}
	}
	if n := count(); n != 2 {
		t.Fatalf("%d mistakes in the bank, want 2", n)
	}
}
