package training

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"regexp"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/danielgtaylor/huma/v2/humatest"
	"github.com/dyaskur/planetlogi/apps/api/internal/config"
	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/academy"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/assignments"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/auth"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/state"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
	"golang.org/x/crypto/bcrypt"
)

func TestMistakeBank(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("requires seeded PostgreSQL")
	}
	ctx := context.Background()
	pool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	password := uuid.NewString()
	hash, err := bcrypt.GenerateFromPassword([]byte(password), bcrypt.MinCost)
	if err != nil {
		t.Fatal(err)
	}
	var student, login, parent string
	err = pool.QueryRow(ctx, `INSERT INTO student_profiles(parent_account_id,login_id,password_hash,first_name,masked_display_name,grade,crew_code)
SELECT parent_account_id,'test-'||gen_random_uuid(),$1,'Test','Test',1,left(replace(gen_random_uuid()::text,'-',''),9) FROM student_profiles WHERE login_id='pilot1' RETURNING id::text,login_id,parent_account_id::text`, string(hash)).Scan(&student, &login, &parent)
	if err != nil {
		t.Fatal(err)
	}
	defer func() {
		if _, err := pool.Exec(ctx, "DELETE FROM student_profiles WHERE id=$1", student); err != nil {
			t.Error(err)
		}
	}()
	s := NewServiceWithPG(pool, nil)
	session, err := s.StartPracticeSession(student, "num-add-within-20", "en")
	if err != nil {
		t.Fatal(err)
	}
	q := session.Questions[0]
	tx, err := pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	saved, err := s.loadSessionPG(ctx, tx, session.SessionID)
	if err != nil {
		_ = tx.Rollback(ctx)
		t.Fatal(err)
	}
	if err := tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	prob, ok := saved.curated[0].Problem(saved.templateCode, saved.generatorVersion, saved.seeds[0], "en")
	if !ok || prob.Question.ID != q.ID {
		t.Fatal("question snapshot changed")
	}
	correct := prob.Solution.CorrectAnswers
	wrong := map[string]string{}
	for k := range correct {
		wrong[k] = "9999"
	}
	for range 2 {
		if _, _, err := s.SubmitPracticeAnswer(ctx, student, session.SessionID, 1, "en", wrong); err != nil {
			t.Fatal(err)
		}
	}
	filter := mistakeQuery{Page: 1, Limit: 10, Status: "open", Grade: 1, Source: "training"}
	page, err := s.listMistakes(ctx, student, "id", "UTC", &filter)
	if err != nil || page.Total != 1 || len(page.Items) != 1 {
		t.Fatalf("%+v %v", page, err)
	}
	m := page.Items[0]
	if m.Question.ID != q.ID {
		t.Fatalf("mistake question %s differs from %s", m.Question.ID, q.ID)
	}
	authSvc := auth.NewService(config.Load(), auth.NewPGStore(pool), nil, nil)
	_, pair, err := authSvc.Login(ctx, login, password)
	if err != nil {
		t.Fatal(err)
	}
	_, api := humatest.New(t)
	NewHandler(s, authSvc).registerMistakes(api)
	path := "/api/v1/practice/mistakes"
	header := "Authorization: Bearer " + pair.AccessToken
	if resp := api.Get(path); resp.Code != 401 {
		t.Fatal(resp.Code)
	}
	if resp := api.Get(path+"?locale=id", header); resp.Code != 200 || !strings.Contains(resp.Body.String(), m.ID) || strings.Contains(resp.Body.String(), "correctAnswers") || resp.Header().Get("Cache-Control") != "private, no-store" {
		t.Fatal(resp.Code, resp.Body)
	}

	raw, _ := json.Marshal(m)
	if strings.Contains(string(raw), "correctAnswers") || strings.Contains(string(raw), "workedSolution") || strings.Contains(string(raw), "stagedHints") || m.Question.Locale != "id" || m.WrongCount != 1 || m.Question.Seed != q.Seed {
		t.Fatal(string(raw))
	}
	other := "00000000-0000-0000-0000-000000000000"
	if p, err := s.listMistakes(ctx, other, "en", "UTC", &filter); err != nil || p.Total != 0 {
		t.Fatal("cross-student list", err)
	}
	// The clock of the service decides, from here on in the student's time zone.
	const tz = "Asia/Jakarta"
	now := time.Date(2099, 1, 4, 16, 0, 0, 0, time.UTC) // 23:00 in Jakarta
	s.nowClock = func() time.Time { return now }
	// current is the question of the next try with its right answers, built from
	// the stored seed the way the list shows it.
	current := func() (Mistake, map[string]string) {
		t.Helper()
		page, err := s.listMistakes(ctx, student, "en", tz, &filter)
		if err != nil || len(page.Items) != 1 {
			t.Fatalf("%+v %v", page, err)
		}
		row := mistakeRow{code: saved.templateCode, version: saved.generatorVersion, seed: saved.seeds[0], revision: page.Items[0].Revision, curated: saved.curated[0]}
		prob, _ := row.problem("en")
		if prob.Question.Stem != page.Items[0].Question.Stem {
			t.Fatalf("revision %d: list asks %q, grader %q", row.revision, page.Items[0].Question.Stem, prob.Question.Stem)
		}
		return page.Items[0], prob.Solution.CorrectAnswers
	}
	if _, err := s.retryMistake(ctx, other, "en", tz, m.ID, 0, correct); err == nil {
		t.Fatal("cross-student retry")
	}
	if _, err := s.retryMistake(ctx, student, "en", tz, m.ID, 0, nil); err == nil {
		t.Fatal("blank retry")
	}
	resp := api.Post(path+"/"+m.ID+"/retry?locale=id", header, map[string]any{"revision": 0, "answers": correct})
	if resp.Code != 200 || !strings.Contains(resp.Body.String(), "workedSolution") || !strings.Contains(resp.Body.String(), `"due":false`) {
		t.Fatal(resp.Code, resp.Body)
	}
	if _, err := s.retryMistake(ctx, student, "en", tz, m.ID, 0, correct); err == nil {
		t.Fatal("replay advanced mastery")
	}
	// The same local day: a second right answer isn't taken.
	now = now.Add(59 * time.Minute)
	item, answers := current()
	if item.Due || item.Streak != 1 {
		t.Fatalf("due again on the same day: %+v", item)
	}
	if _, err := s.retryMistake(ctx, student, "en", tz, m.ID, 1, answers); err == nil || !strings.Contains(err.Error(), "tomorrow") {
		t.Fatalf("second answer on the same day: %v", err)
	}
	// Midnight in Jakarta is still the same day in UTC.
	now = now.Add(2 * time.Minute)
	if item, answers = current(); !item.Due {
		t.Fatal("not due on the next local day")
	}
	if len(saved.curated) > 0 && saved.curated[0] == nil && item.Question.Stem == m.Question.Stem {
		t.Fatalf("the second try repeats %q", item.Question.Stem)
	}
	for i, step := range []struct {
		right bool
		wait  time.Duration
		want  int
	}{{false, 0, 0}, {true, 24 * time.Hour, 1}, {true, 0, 2}} {
		revision := i + 1
		item, answers = current()
		if !step.right {
			answers = wrong
		}
		r, err := s.retryMistake(ctx, student, []string{"id", "en"}[revision%2], tz, m.ID, revision, answers)
		if err != nil || r.Streak != step.want || len(r.Result.WorkedSolution.Steps) == 0 || r.Revision != revision+1 || r.Due == (step.want == 1) {
			t.Fatalf("retry %d: %+v %v", revision, r, err)
		}
		if step.want < 2 {
			if next, _ := current(); r.Question.Seed != next.Question.Seed {
				t.Fatalf("retry %d announced seed %d, the list asks %d", revision, r.Question.Seed, next.Question.Seed)
			}
		}
		if _, err := s.retryMistake(ctx, student, "en", tz, m.ID, revision, answers); err == nil {
			t.Fatal("replayed retry")
		}
		now = now.Add(step.wait)
	}
	if p, err := s.listMistakes(ctx, student, "en", tz, &filter); err != nil || p.Total != 0 {
		t.Fatal("still open", err)
	}
	filter.Status = "mastered"
	filter.Topic = m.Topic
	if p, err := s.listMistakes(ctx, student, "en", "UTC", &filter); err != nil || p.Total != 1 || p.Items[0].WrongCount != 2 {
		t.Fatalf("mastered %+v %v", p, err)
	}

	lessons := academy.NewServiceWithStore(state.NewPGStore(pool), nil)
	lessons.MistakeWriter = pool
	lesson, err := lessons.GetLesson(ctx, student, m.Lesson, "en")
	if err != nil {
		t.Fatal(err)
	}
	aq := lesson.DoAndLearn[0].Question
	generated, _ := mathengine.GenerateByCode(aq.TemplateCode, aq.Seed, "en")
	bad := map[string]string{}
	for key := range generated.Solution.CorrectAnswers {
		bad[key] = "9999"
	}
	tasks := assignments.NewServiceWithDeps(pool, state.NewPGStore(pool), nil)
	task, err := tasks.CreateParentCustomAssignment(ctx, parent, "Parent", student, "Practice", "2099-01-01", []string{saved.templateCode}, uuid.NewString())
	if err != nil {
		t.Fatal(err)
	}
	for range 2 {
		if _, _, err := lessons.CheckAnswerWithSetID(ctx, student, m.Lesson, "en", lesson.SetID, 1, bad); err != nil {
			t.Fatal(err)
		}
		if _, _, err := tasks.SubmitQuestion(ctx, student, task.ID, 1, wrong, "en"); err != nil {
			t.Fatal(err)
		}
	}
	for _, source := range []string{"academy", "assignments"} {
		page, err := s.listMistakes(ctx, student, "id", "UTC", &mistakeQuery{Status: "open", Source: source, Page: 1, Limit: 1})
		if err != nil || page.Total != 1 || page.Items[0].WrongCount != 1 {
			t.Fatalf("capture %s: %+v %v", source, page, err)
		}
	}
	// Removing a question between pages must not skip the next one.
	for i := 0; i < 51; i++ {
		_, err := pool.Exec(ctx, `INSERT INTO practice_mistakes (student_id,source,instance,template_code,generator_version,seed,grade,topic,skill_code)
VALUES ($1,'academy',$2,$3,1,$4,1,'test-pagination','num-add-within-20')`, student, fmt.Sprintf("pagination-%d", i), saved.templateCode, q.Seed)
		if err != nil {
			t.Fatal(err)
		}
	}
	// The latest mistake comes first, and a hidden one is not listed at all.
	if _, err := pool.Exec(ctx, `UPDATE practice_mistakes SET last_attempt_at=now()+interval '1 hour' WHERE student_id=$1 AND instance='pagination-7'`, student); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `INSERT INTO practice_mistakes (student_id,source,instance,template_code,generator_version,seed,grade,topic,skill_code,available_from)
VALUES ($1,'star-duels','hidden',$2,1,$3,1,'test-pagination','num-add-within-20',$4)`, student, saved.templateCode, q.Seed, now.Add(time.Hour)); err != nil {
		t.Fatal(err)
	}
	first, err := s.listMistakes(ctx, student, "en", "UTC", &mistakeQuery{Status: "open", Topic: "test-pagination", Page: 1, Limit: 50})
	if err != nil || len(first.Items) != 50 {
		t.Fatalf("first page: %d %v", len(first.Items), err)
	}
	if !first.Items[0].LastAttemptAt.After(first.Items[1].LastAttemptAt) || first.Total != 51 {
		t.Fatalf("total %d, first two at %s and %s", first.Total, first.Items[0].LastAttemptAt, first.Items[1].LastAttemptAt)
	}
	_, err = pool.Exec(ctx, "DELETE FROM practice_mistakes WHERE id=$1", first.Items[0].ID)
	if err != nil {
		t.Fatal(err)
	}
	// Another tab retries the last one on the page, which moves it to the top.
	last := first.Items[49]
	if _, err := pool.Exec(ctx, "UPDATE practice_mistakes SET last_attempt_at=now()+interval '2 hours' WHERE id=$1", last.ID); err != nil {
		t.Fatal(err)
	}
	next, err := s.listMistakes(ctx, student, "en", "UTC", &mistakeQuery{Status: "open", Topic: "test-pagination", Page: 2, Limit: 50, After: last.ID, AfterTime: last.LastAttemptAt})
	if err != nil || len(next.Items) != 1 || next.Total != 50 {
		t.Fatalf("next page: len=%d total=%d err=%v", len(next.Items), next.Total, err)
	}

	// Concurrent retries at the same revision: exactly one wins, the other gets 409.
	raceItem := next.Items[0]
	raceProb, _ := mathengine.GenerateByCode(saved.templateCode, q.Seed, "en")
	var wg sync.WaitGroup
	errs := make([]error, 2)
	for i := range 2 {
		wg.Add(1)
		go func(idx int) {
			defer wg.Done()
			_, errs[idx] = s.retryMistake(ctx, student, "en", tz, raceItem.ID, 0, raceProb.Solution.CorrectAnswers)
		}(i)
	}
	wg.Wait()
	won, conflicted := 0, 0
	for _, e := range errs {
		if e == nil {
			won++
		} else if strings.Contains(e.Error(), "already updated") {
			conflicted++
		} else {
			t.Fatalf("unexpected concurrent retry error: %v", e)
		}
	}
	if won != 1 || conflicted != 1 {
		t.Fatalf("concurrent retry expected 1 win / 1 conflict, got won=%d conflicted=%d errs=%v", won, conflicted, errs)
	}

}

func TestRetryNumbersAreNewAndRepeatable(t *testing.T) {
	for _, meta := range mathengine.Registry() {
		row := mistakeRow{code: meta.Code, version: mathengine.CurrentTemplateVersion(meta.Code), seed: 4711}
		first, ok := row.problem("en")
		if !ok || first.Question.Seed != 4711 {
			t.Fatalf("%s: the first try is another question", meta.Code)
		}
		previous := row.signature(4711)
		for row.revision = 1; row.revision <= 12; row.revision++ {
			en, okEN := row.problem("en")
			id, okID := row.problem("id")
			if !okEN || !okID || en.Question.Seed != id.Question.Seed {
				t.Fatalf("%s revision %d differs between languages", meta.Code, row.revision)
			}
			if row.signature(en.Question.Seed) == row.signature(4711) {
				t.Errorf("%s revision %d repeats the original question", meta.Code, row.revision)
			}
			shown := row.signature(en.Question.Seed)
			if shown == previous {
				t.Errorf("%s revision %d repeats the question before it", meta.Code, row.revision)
			}
			previous = shown
		}
	}
}

func TestActiveSpeedDrill(t *testing.T) {
	ctx := context.Background()
	s := NewService(nil)
	now := time.Date(2026, 12, 28, 9, 0, 0, 0, time.UTC)
	s.nowClock = func() time.Time { return now }
	if _, err := s.ActiveSpeedDrill(ctx, "drill-a", "en"); !errors.Is(err, ErrSpeedDrillNotFound) {
		t.Fatal(err)
	}
	drill, err := s.StartSpeedDrill(ctx, "drill-a", StartSpeedDrillInput{Grade: 1, DurationSec: SpeedDrill2MinSec, Locale: "en"})
	if err != nil {
		t.Fatal(err)
	}
	now = now.Add(30 * time.Second)
	if got, err := s.ActiveSpeedDrill(ctx, "drill-a", "id"); err != nil || got.DrillID != drill.DrillID || got.RemainingSec != 90 {
		t.Fatalf("%+v %v", got, err)
	}
	if _, err := s.ActiveSpeedDrill(ctx, "drill-b", "en"); !errors.Is(err, ErrSpeedDrillNotFound) {
		t.Fatalf("another student: %v", err)
	}
	now = now.Add(2 * time.Minute)
	if _, err := s.ActiveSpeedDrill(ctx, "drill-a", "en"); !errors.Is(err, ErrSpeedDrillNotFound) {
		t.Fatalf("expired drill: %v", err)
	}
}

// Another name in the story doesn't make the same sum a new question.
func TestRetryNumbersIgnoreNames(t *testing.T) {
	numbers := regexp.MustCompile(`\d+`)
	for seed := range int64(40) {
		row := mistakeRow{code: "g1_add_within_20", version: mathengine.CurrentTemplateVersion("g1_add_within_20"), seed: seed}
		previous := ""
		for row.revision = 0; row.revision <= 8; row.revision++ {
			prob, _ := row.problem("en")
			sum := strings.Join(numbers.FindAllString(prob.Question.Stem, -1), "+")
			if sum == previous {
				t.Fatalf("seed %d revision %d asks for %s again: %q", seed, row.revision, sum, prob.Question.Stem)
			}
			previous = sum
		}
	}
}
