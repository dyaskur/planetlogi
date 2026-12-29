package main

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"os"
	"strings"
	"testing"

	"github.com/dyaskur/planetlogi/apps/api/internal/config"
	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/academy"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/admincms"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/training"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/state"
	"github.com/dyaskur/planetlogi/apps/api/internal/practicebank"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestPublishedPracticePG(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL not set")
	}
	ctx := context.Background()
	db, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	t.Chdir("../..")
	seed := func() {
		if err := seedCore(ctx, db, config.Config{AppEnv: "development"}, slog.New(slog.NewTextHandler(io.Discard, nil))); err != nil {
			t.Fatal(err)
		}
	}
	seed()
	fingerprint := func() string {
		var result string
		if err := db.QueryRow(ctx, `SELECT string_agg(concat(s.id,s.heuristic_code,q.id,q.code,q.heuristic_code,q.translations,q.grading_rule),',' ORDER BY q.code)
 FROM questions q JOIN skills s ON q.skill_id=s.id WHERE s.canonical_code IN ('wp-sum-difference','pct-original-price')`).Scan(&result); err != nil {
			t.Fatal(err)
		}
		return result
	}
	clean := fingerprint()
	if _, err := db.Exec(ctx, `UPDATE questions SET heuristic_code='STALE' WHERE skill_id IN (SELECT id FROM skills WHERE canonical_code IN ('wp-sum-difference','pct-original-price'));
 UPDATE skills SET heuristic_code='STALE' WHERE canonical_code IN ('wp-sum-difference','pct-original-price')`); err != nil {
		t.Fatal(err)
	}
	for range 2 {
		seed()
		if fingerprint() != clean {
			t.Fatal("reseed changed IDs, strategies or authored content")
		}
	}
	// Verify the persisted representation of every approved item in both locales.
	total, blanks := 0, 0
	for grade := 1; grade <= 6; grade++ {
		templates := map[string]string{}
		skills := []string{}
		for _, m := range mathengine.TemplatesForGrade(grade) {
			templates[m.SkillCode] = m.Code
			skills = append(skills, m.SkillCode)
		}
		items, err := practicebank.Load(ctx, db, grade, skills)
		if err != nil {
			t.Fatal(err)
		}
		for _, i := range items {
			if !strings.HasPrefix(i.Code, "PL-CUR-") {
				continue
			}
			total++
			if i.Input == mathengine.InputMultiNumeric {
				blanks++
			}
			for _, locale := range []string{"en", "id"} {
				prob, _ := i.Problem(templates[i.Skill], 1, 42, locale)
				if prob.Question.Stem == "" || prob.Solution.Steps[0].Text == "" || !mathengine.Grade(prob, prob.Solution.CorrectAnswers).IsCorrect {
					t.Errorf("%s (%s) invalid question or grading key", i.Code, locale)
				}
			}
		}
	}
	packPath, _ := resolveContentFile("content/questions/g1-g6-curated-pack.json")
	raw, err := os.ReadFile(packPath)
	if err != nil {
		t.Fatal(err)
	}
	var pack struct {
		Questions []struct{ QaStatus, InputType string }
	}
	if err := json.Unmarshal(raw, &pack); err != nil {
		t.Fatal(err)
	}
	approved, multi := 0, 0
	for _, q := range pack.Questions {
		if q.QaStatus == "APPROVED" {
			approved++
			if q.InputType == "multi_numeric" {
				multi++
			}
		}
	}
	if total != approved || blanks != multi || multi == 0 {
		t.Fatalf("loaded %d approved items including %d multi-part", total, blanks)
	}
	tx, err := db.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	for j, status := range []string{"DRAFT", "IN_REVIEW", "ARCHIVED"} {
		if _, err := tx.Exec(ctx, "UPDATE questions SET status=$1 WHERE code=$2", status, []string{"PL-CUR-G3-051", "PL-CUR-G3-052", "PL-CUR-G3-053"}[j]); err != nil {
			t.Fatal(err)
		}
	}
	rows, err := practicebank.Load(ctx, tx, 3, []string{"wp-sum-difference"})
	if err != nil || len(rows) != 7 {
		t.Fatalf("published rows %d: %v", len(rows), err)
	}
	if err := tx.Rollback(ctx); err != nil {
		t.Fatal(err)
	}
	en, id, err := admincms.NewServiceWithPG(db).PreviewGenerator("PL-CUR-G1-032", 42)
	if err != nil || en.Stem == id.Stem || en.Parts[0].Key != "less" || id.Parts[1].Key != "more" {
		t.Fatalf("curated preview %v %v: %v", en, id, err)
	}
	var student string
	if err := db.QueryRow(ctx, `INSERT INTO student_profiles(parent_account_id,login_id,password_hash,first_name,masked_display_name,grade,crew_code)
 SELECT parent_account_id,'practice-'||left(gen_random_uuid()::text,8),password_hash,'Pilot','P.',1,left(gen_random_uuid()::text,8) FROM student_profiles WHERE login_id='pilot1' RETURNING id::text`).Scan(&student); err != nil {
		t.Fatal(err)
	}
	defer func() { _, _ = db.Exec(ctx, "DELETE FROM student_profiles WHERE id=$1", student) }()
	svc := training.NewServiceWithPG(db, nil)
	wheel, err := svc.GetHOTSWheelFilteredContext(ctx, student, "ALL", "hard", "id")
	if err != nil {
		t.Fatal(err)
	}
	found := false
	for _, quad := range wheel {
		for _, node := range quad.Heuristics {
			for _, sk := range node.Skills {
				if sk.Code == "wp-sum-difference" && node.Code == "ACT_IT_OUT" && sk.HeuristicCode == node.Code {
					found = true
				}
			}
		}
	}
	if !found {
		t.Fatal("missing authored strategy on HOTS wheel")
	}
	for _, locale := range []string{"en", "id"} {
		for _, tc := range []struct{ skill, h string }{{"wp-sum-difference", "DRAW_MODELS"}, {"wp-sum-difference", "ACT_IT_OUT"}, {"wp-sum-difference", "WORK_BACKWARDS"}, {"pct-original-price", "WORK_BACKWARDS"}} {
			sess, err := svc.StartPracticeSessionWithOptions(student, tc.skill, locale, training.StartPracticeOptions{HeuristicCode: tc.h, Curriculum: "HOTS_WHEEL"})
			if err != nil {
				t.Fatal(err)
			}
			static, procedural := false, false
			for _, q := range sess.Questions {
				if q.HeuristicCode != tc.h || q.SkillCode != tc.skill || q.Locale != locale {
					t.Fatalf("strategy mismatch: %+v", q)
				}
				if strings.HasPrefix(q.TemplateCode, "PL-CUR") {
					static = true
				} else {
					procedural = true
				}
			}
			if !static || (!procedural && tc.skill == "pct-original-price") {
				t.Fatalf("unexpected mix for %v", tc)
			}
		}
		_, err := svc.StartPracticeSessionWithOptions(student, "pct-original-price", locale, training.StartPracticeOptions{HeuristicCode: "ACT_IT_OUT"})
		if !errors.Is(err, training.ErrNoEligibleCandidate) {
			t.Fatalf("unrelated strategy: %v", err)
		}
	}
	const skill = "num-one-more-less"
	items, err := practicebank.Load(ctx, db, 1, []string{skill})
	if err != nil {
		t.Fatal(err)
	}
	answers := map[string]map[string]string{}
	for _, i := range items {
		prob, _ := i.Problem("g1_one_more_less", 1, 1, "id")
		answers[i.Code] = prob.Solution.CorrectAnswers
	}
	sess, err := svc.StartPracticeSessionWithOptions(student, skill, "en", training.StartPracticeOptions{ResumeEligible: true})
	if err != nil {
		t.Fatal(err)
	}
	resumed, err := training.NewServiceWithPG(db, nil).ActivePracticeSession(ctx, student, "id")
	if err != nil || len(resumed.Questions) != len(sess.Questions) {
		t.Fatalf("resume: %v", err)
	}
	for i := range sess.Questions {
		if resumed.Questions[i].ID != sess.Questions[i].ID {
			t.Fatalf("resume changed question %d", i)
		}
	}
	idx := 0
	for j, q := range sess.Questions {
		if q.InputType == mathengine.InputMultiNumeric && answers[q.ID] != nil {
			idx = j
			break
		}
	}
	q := sess.Questions[idx]
	if q.InputType != mathengine.InputMultiNumeric || answers[q.ID] == nil {
		t.Fatalf("expected curated blanks: %+v", q)
	}
	for range 2 {
		res, _, err := training.NewServiceWithPG(db, nil).SubmitPracticeAnswer(ctx, student, sess.SessionID, idx+1, "id", answers[q.ID])
		if err != nil || !res.IsCorrect {
			t.Fatal(res, err)
		}
	}
	review, err := svc.GetPracticeReview(ctx, student, sess.SessionID, "en")
	if err != nil || review.Items[idx].Question.ID != q.ID || review.Items[idx].WorkedSolution == nil || review.Items[1].WorkedSolution != nil {
		t.Fatalf("review did not preserve graded and ungraded slots: %v", err)
	}
	var count int
	if err := db.QueryRow(ctx, "SELECT recent_correct_count FROM training_skill_stats WHERE student_id=$1 AND skill_code=$2", student, skill).Scan(&count); err != nil || count != 1 {
		t.Fatalf("mastery count %d: %v", count, err)
	}
	newAcademy := func() *academy.Service {
		a := academy.NewServiceWithStore(state.NewPGStore(db), nil)
		a.SetPracticeBank(db)
		return a
	}
	lesson := academy.LessonCodeForSkill(skill)
	detail, err := newAcademy().GetLesson(ctx, student, lesson, "id")
	if err != nil {
		t.Fatal(err)
	}
	first := detail.DoAndLearn[0].Question
	if answers[first.ID] == nil {
		t.Fatalf("expected curated academy: %+v", first)
	}
	grade, _, err := newAcademy().CheckAnswer(ctx, student, lesson, "en", 1, answers[first.ID])
	if err != nil || !grade.IsCorrect {
		t.Fatal(grade, err)
	}
}
