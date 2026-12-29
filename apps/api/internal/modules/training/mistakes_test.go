package training

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"strings"
	"sync"
	"testing"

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
	page, err := s.listMistakes(ctx, student, "id", &filter)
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
	if p, err := s.listMistakes(ctx, other, "en", &filter); err != nil || p.Total != 0 {
		t.Fatal("cross-student list", err)
	}
	if _, err := s.retryMistake(ctx, other, "en", m.ID, 0, correct); err == nil {
		t.Fatal("cross-student retry")
	}
	if _, err := s.retryMistake(ctx, student, "en", m.ID, 0, nil); err == nil {
		t.Fatal("blank retry")
	}
	if resp := api.Post(path+"/"+m.ID+"/retry?locale=id", header, map[string]any{"revision": 0, "answers": correct}); resp.Code != 200 || !strings.Contains(resp.Body.String(), "workedSolution") {
		t.Fatal(resp.Code, resp.Body)
	}
	if _, err := s.retryMistake(ctx, student, "en", m.ID, 0, correct); err == nil {
		t.Fatal("replay advanced mastery")
	}
	for j, answers := range []map[string]string{wrong, correct, correct} {
		i := j + 1
		r, err := s.retryMistake(ctx, student, []string{"id", "en"}[i%2], m.ID, i, answers)
		if err != nil || r.Streak != []int{1, 0, 1, 2}[i] || len(r.Result.WorkedSolution.Steps) == 0 || r.Revision != i+1 {
			t.Fatalf("retry %d: %+v %v", i, r, err)
		}
		if _, err := s.retryMistake(ctx, student, "en", m.ID, i, correct); err == nil {
			t.Fatal("replayed retry")
		}
	}
	if p, err := s.listMistakes(ctx, student, "en", &filter); err != nil || p.Total != 0 {
		t.Fatal("still open", err)
	}
	filter.Status = "mastered"
	filter.Topic = m.Topic
	if p, err := s.listMistakes(ctx, student, "en", &filter); err != nil || p.Total != 1 || p.Items[0].WrongCount != 2 {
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
		page, err := s.listMistakes(ctx, student, "id", &mistakeQuery{Status: "open", Source: source, Page: 1, Limit: 1})
		if err != nil || page.Total != 1 || page.Items[0].WrongCount != 1 {
			t.Fatalf("capture %s: %+v %v", source, page, err)
		}
	}
	// Removing a question between pages must not skip the next UUID.
	for i := 0; i < 51; i++ {
		_, err := pool.Exec(ctx, `INSERT INTO practice_mistakes (student_id,source,instance,template_code,generator_version,seed,grade,topic,skill_code)
VALUES ($1,'academy',$2,$3,1,$4,1,'test-pagination','num-add-within-20')`, student, fmt.Sprintf("pagination-%d", i), saved.templateCode, q.Seed)
		if err != nil {
			t.Fatal(err)
		}
	}
	first, err := s.listMistakes(ctx, student, "en", &mistakeQuery{Status: "open", Topic: "test-pagination", Page: 1, Limit: 50})
	if err != nil || len(first.Items) != 50 {
		t.Fatalf("first page: %d %v", len(first.Items), err)
	}
	_, err = pool.Exec(ctx, "DELETE FROM practice_mistakes WHERE id=$1", first.Items[0].ID)
	if err != nil {
		t.Fatal(err)
	}
	next, err := s.listMistakes(ctx, student, "en", &mistakeQuery{Status: "open", Topic: "test-pagination", Page: 2, Limit: 50, After: first.Items[49].ID})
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
			_, errs[idx] = s.retryMistake(ctx, student, "en", raceItem.ID, 0, raceProb.Solution.CorrectAnswers)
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
