package training

import (
	"context"
	"encoding/json"
	"net/http"
	"os"
	"reflect"
	"testing"

	"github.com/danielgtaylor/huma/v2/humatest"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/auth"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/economy"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/reqguard/reqguardtest"
)

type practiceSubmitBody struct {
	Result          mathengine.GradeResult `json:"result"`
	Session         PracticeSession        `json:"session"`
	AlreadyAnswered bool                   `json:"alreadyAnswered"`
	SubmittedAnswer map[string]string      `json:"submittedAnswer"`
}

// checkSecondAnswerIsNotGraded answers question 2 wrongly and then correctly.
// The second submission must return the first result and change no numbers.
func checkSecondAnswerIsNotGraded(t *testing.T, svc *Service, studentID string, xp func() int64) {
	t.Helper()
	ctx := context.Background()
	fx := reqguardtest.New(t, auth.Principal{ID: studentID, Role: auth.RoleStudent, Grade: 4, Timezone: "Asia/Jakarta"})
	_, api := humatest.New(t)
	NewHandler(svc, fx.Service).RegisterRoutes(nil, api)
	header := fx.BearerHeader(t, studentID)

	sess, err := svc.StartPracticeSession(studentID, "frac-improper-to-mixed", "en")
	if err != nil {
		t.Fatal(err)
	}
	q := sess.Questions[1]
	var prob mathengine.GeneratedProblem
	var ok bool
	if svc.pool != nil {
		tx, err := svc.pool.Begin(ctx)
		if err != nil {
			t.Fatal(err)
		}
		saved, err := svc.loadSessionPG(ctx, tx, sess.SessionID)
		if err != nil {
			_ = tx.Rollback(ctx)
			t.Fatal(err)
		}
		if err := tx.Commit(ctx); err != nil {
			t.Fatal(err)
		}
		prob, ok = saved.curated[1].Problem(saved.templateCode, saved.generatorVersion, saved.seeds[1], "en")
	} else {
		prob, ok = mathengine.GenerateByCode(q.TemplateCode, q.Seed, "en")
	}
	if !ok || len(prob.Solution.CorrectAnswers) != 2 {
		t.Fatalf("expected a question with two parts, got %+v", prob.Solution.CorrectAnswers)
	}
	wrong := map[string]string{"whole": "99", "numerator": "98"}

	submit := func(answers map[string]string) practiceSubmitBody {
		t.Helper()
		resp := api.Post("/api/v1/training/sessions/submit?locale=en", header, map[string]any{
			"sessionId": sess.SessionID, "questionIndex": 2, "answers": answers,
		})
		if resp.Code != http.StatusOK {
			t.Fatalf("submit: status=%d body=%s", resp.Code, resp.Body.String())
		}
		var body practiceSubmitBody
		if err := json.Unmarshal(resp.Body.Bytes(), &body); err != nil {
			t.Fatal(err)
		}
		return body
	}
	skill := func() SkillView {
		t.Helper()
		skills, err := svc.ListSkillsContext(ctx, studentID, "ALL", 0, "en")
		if err != nil {
			t.Fatal(err)
		}
		for _, sk := range skills {
			if sk.Code == "frac-improper-to-mixed" {
				return sk
			}
		}
		t.Fatal("skill not listed")
		return SkillView{}
	}

	first := submit(wrong)
	if first.Result.IsCorrect || first.AlreadyAnswered || first.SubmittedAnswer != nil {
		t.Fatalf("first submission: %+v", first)
	}
	if !reflect.DeepEqual(first.Session.AnsweredIndexes, []int{2}) {
		t.Fatalf("answered indexes=%v, want [2]", first.Session.AnsweredIndexes)
	}
	xpAfterFirst, skillAfterFirst := xp(), skill()
	if xpAfterFirst == 0 || skillAfterFirst.AttemptsCount != 1 {
		t.Fatalf("first answer was not recorded: xp=%d skill=%+v", xpAfterFirst, skillAfterFirst)
	}

	// A blank second submission also gets the first result, not an error.
	for name, answers := range map[string]map[string]string{"correct": prob.Solution.CorrectAnswers, "blank": {}} {
		second := submit(answers)
		if !second.AlreadyAnswered || !reflect.DeepEqual(second.SubmittedAnswer, wrong) {
			t.Fatalf("%s second submission does not name the first answer: %+v", name, second)
		}
		if !reflect.DeepEqual(second.Result, first.Result) {
			t.Fatalf("%s second submission was graded: got=%+v want=%+v", name, second.Result, first.Result)
		}
		if !reflect.DeepEqual(second.Session, first.Session) {
			t.Fatalf("%s second submission changed the session: got=%+v want=%+v", name, second.Session, first.Session)
		}
	}
	if got := xp(); got != xpAfterFirst {
		t.Fatalf("xp=%d after the second submission, want %d", got, xpAfterFirst)
	}
	if got := skill(); !reflect.DeepEqual(got, skillAfterFirst) {
		t.Fatalf("skill changed: got=%+v want=%+v", got, skillAfterFirst)
	}
	review, err := svc.GetPracticeReview(ctx, studentID, sess.SessionID, "en")
	if err != nil {
		t.Fatal(err)
	}
	if item := review.Items[1]; !reflect.DeepEqual(item.SubmittedAnswer, wrong) || *item.IsCorrect {
		t.Fatalf("review does not show the first answer: %+v", item)
	}
}

// xpCountingLedger adds up every XP request, also the ones that the ledger
// itself would drop as duplicates.
type xpCountingLedger struct {
	economy.Ledger
	xp int64
}

func (l *xpCountingLedger) Apply(ctx context.Context, req economy.MutationRequest) (economy.MutationResult, error) {
	if req.Currency == economy.CurrencyXP {
		l.xp += req.Delta
	}
	return l.Ledger.Apply(ctx, req)
}

func TestSecondPracticeAnswerReturnsTheFirstResult(t *testing.T) {
	ledger := &xpCountingLedger{Ledger: economy.NewMemoryLedger(economy.Wallet{StudentID: "stu-twice", PilotLevel: 1})}
	checkSecondAnswerIsNotGraded(t, NewService(ledger), "stu-twice", func() int64 { return ledger.xp })
}

func TestSecondPracticeAnswerReturnsTheFirstResultPG(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL not set; skipping PostgreSQL test")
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
		SELECT parent_account_id, 'test-' || gen_random_uuid(), password_hash, 'Test Pilot', 'Test Pilot', 4,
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

	checkSecondAnswerIsNotGraded(t, NewServiceWithPG(pool, economy.NewPGLedger(pool)), studentID, func() int64 {
		var xp int64
		if err := pool.QueryRow(ctx, `SELECT pilot_xp FROM student_wallets WHERE student_id = $1::uuid`, studentID).Scan(&xp); err != nil {
			t.Fatal(err)
		}
		return xp
	})
}
