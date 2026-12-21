package admincms

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"
)

func saveQuestion(t *testing.T, svc *Service, actor string, q CMSQuestion) CMSQuestion {
	t.Helper()
	saved, err := svc.SaveQuestion(actor, q)
	if err != nil {
		t.Fatal(err)
	}
	return saved
}

func TestCMSBilingualPublishValidationAndAuditLog(t *testing.T) {
	svc := NewService()

	// Missing Indonesian translation MUST be rejected on publish
	incomplete := saveQuestion(t, svc, "editor-1", CMSQuestion{
		Grade:         4,
		SkillCode:     "g4_area",
		StemEN:        "Find area of 5 by 6 rectangle.",
		StemID:        "",
		CorrectAnswer: "30",
	})
	if _, err := svc.PublishQuestion("editor-1", incomplete.ID); err != ErrBilingualRequired {
		t.Fatalf("expected ErrBilingualRequired for missing ID stem, got %v", err)
	}

	// Complete bilingual question publishes cleanly and appends audit log
	incomplete.StemID = "Hitung luas persegi panjang 5 kali 6."
	saveQuestion(t, svc, "editor-1", incomplete)
	pub, err := svc.PublishQuestion("editor-1", incomplete.ID)
	if err != nil || pub.Status != "PUBLISHED" {
		t.Fatalf("expected PUBLISHED question, err=%v pub=%+v", err, pub)
	}

	logs := svc.ListAuditLogs()
	if len(logs) < 3 || logs[0].Action != "PUBLISH_QUESTION" {
		t.Fatalf("expected PUBLISH_QUESTION audit log entry, got %+v", logs)
	}
	pub.StemID = ""
	if saved := saveQuestion(t, svc, "editor-1", pub); saved.Status != "DRAFT" {
		t.Fatalf("editing a published question must require republishing: %+v", saved)
	}
	if _, err := svc.PublishQuestion("editor-1", pub.ID); err != ErrBilingualRequired {
		t.Fatalf("edited question must be validated again: %v", err)
	}
}

func TestInvalidFeedbackStatusDoesNotResolve(t *testing.T) {
	svc := NewService()
	if _, err := svc.UpdateFeedbackStatus("editor", "fb-1", "not-a-status"); err != ErrFeedbackStatus {
		t.Fatalf("expected invalid status error, got %v", err)
	}
	if got := svc.ListFeedback()[0].Status; got != "OPEN" {
		t.Fatalf("feedback status changed to %q", got)
	}
}

func TestGeneratedQuestionIDDoesNotOverwriteExplicitID(t *testing.T) {
	svc := NewService()
	saveQuestion(t, svc, "editor", CMSQuestion{ID: "cms-q-13", Code: "existing"})
	created := saveQuestion(t, svc, "editor", CMSQuestion{Code: "new"})
	if created.ID == "cms-q-13" {
		t.Fatal("generated ID overwrote existing question")
	}
	questions := svc.ListQuestions()
	if len(questions) != 3 || questions[1].Code != "existing" {
		t.Fatalf("existing question lost: %+v", questions)
	}
}

func TestNewQuestionsReceiveDistinctGeneratedCodes(t *testing.T) {
	svc := NewService()
	saveQuestion(t, svc, "editor", CMSQuestion{ID: "custom", Code: "g3_cms_cms-q-13", Grade: 3})
	first := saveQuestion(t, svc, "editor", CMSQuestion{Grade: 3})
	second := saveQuestion(t, svc, "editor", CMSQuestion{Grade: 3})
	if first.Code == "" || second.Code == "" || first.Code == second.Code || first.Code == "g3_cms_cms-q-13" {
		t.Fatalf("generated codes must distinguish questions: %q, %q", first.Code, second.Code)
	}
}

func TestDuplicateCustomCodeRejectedWithoutChangingQuestions(t *testing.T) {
	svc := NewService()
	first := saveQuestion(t, svc, "editor", CMSQuestion{Code: "custom"})
	second := saveQuestion(t, svc, "editor", CMSQuestion{Code: "other"})
	for _, q := range []CMSQuestion{{Code: "custom"}, {ID: second.ID, Code: "custom"}} {
		if _, err := svc.SaveQuestion("editor", q); err != ErrDuplicateCode {
			t.Fatalf("expected duplicate code error, got %v", err)
		}
	}
	if got := svc.ListQuestions(); len(got) != 3 || got[0].Code != "other" || got[1].Code != "custom" {
		t.Fatalf("rejected save changed questions: %+v", got)
	}
	saveQuestion(t, svc, "editor", first) // Retaining a question's own code is allowed.
}

func TestPublishRequiresNumericAnswer(t *testing.T) {
	for _, tc := range []struct {
		answer string
		valid  bool
	}{
		{"3/4", true}, {"1,5", true}, {"3", true}, {"not an answer", false}, {"1/0", false},
	} {
		svc := NewService()
		q := saveQuestion(t, svc, "editor", CMSQuestion{StemEN: "Question", StemID: "Soal", CorrectAnswer: tc.answer})
		_, err := svc.PublishQuestion("editor", q.ID)
		if (err == nil) != tc.valid {
			t.Fatalf("answer %q: err=%v", tc.answer, err)
		}
	}
}

// This checks the shape of planning targets, not the existence or QA of content.
func TestReleaseCandidateCorpusPlanningTargets(t *testing.T) {
	path := filepath.Join("..", "..", "..", "..", "..", "content", "release-candidate", "g1-g6-corpus-manifest.json")
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("read RC manifest: %v", err)
	}
	var manifest struct {
		TotalProceduralTemplates int `json:"totalProceduralTemplates"`
		TotalCuratedProblems     int `json:"totalCuratedProblems"`
		SpaceAcademyTopics       int `json:"spaceAcademyTopics"`
		AstroQuizPapers          int `json:"astroQuizPapers"`
		PlanetStoryArcs          int `json:"planetStoryArcs"`
		Grades                   []struct {
			Grade      int      `json:"grade"`
			SkillCount int      `json:"skillCount"`
			EmptyCount int      `json:"targetEmptySkillsCount"`
			Locales    []string `json:"plannedLocales"`
		} `json:"grades"`
	}
	if err := json.Unmarshal(raw, &manifest); err != nil {
		t.Fatalf("unmarshal RC manifest: %v", err)
	}
	if manifest.TotalProceduralTemplates < 150 || manifest.TotalCuratedProblems < 1500 ||
		manifest.SpaceAcademyTopics < 30 || manifest.AstroQuizPapers < 36 || manifest.PlanetStoryArcs < 6 {
		t.Fatalf("RC planning targets are below the roadmap: %+v", manifest)
	}
	if len(manifest.Grades) != 6 {
		t.Fatalf("expected 6 grades (G1-G6), got %d", len(manifest.Grades))
	}
	for _, g := range manifest.Grades {
		if g.EmptyCount != 0 || g.SkillCount == 0 || len(g.Locales) != 2 {
			t.Fatalf("grade %d has invalid planning targets: %+v", g.Grade, g)
		}
	}
}

func TestAdminCMSPersistsAcrossRestartPG(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL not set")
	}
	ctx := context.Background()
	pool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	t.Cleanup(func() {
		_, _ = pool.Exec(context.Background(), `DELETE FROM shared_state WHERE scope = $1 AND key = $2`, cmsStateScope, cmsStateKey)
	})
	_, _ = pool.Exec(ctx, `DELETE FROM shared_state WHERE scope = $1 AND key = $2`, cmsStateScope, cmsStateKey)

	svc1 := NewServiceWithPG(pool)
	saved, err := svc1.SaveQuestion("admin-1", CMSQuestion{
		Code:          "g4_pg_persist_test",
		Grade:         4,
		SkillCode:     "g4_area",
		StemEN:        "What is 6 + 7?",
		StemID:        "Berapa 6 + 7?",
		CorrectAnswer: "13",
	})
	if err != nil {
		t.Fatalf("SaveQuestion: %v", err)
	}
	if _, err := svc1.PublishQuestion("admin-1", saved.ID); err != nil {
		t.Fatalf("PublishQuestion: %v", err)
	}

	svc2 := NewServiceWithPG(pool)
	var found bool
	for _, q := range svc2.ListQuestions() {
		if q.Code == "g4_pg_persist_test" && q.Status == "PUBLISHED" {
			found = true
		}
	}
	if !found {
		t.Fatal("expected published CMS question to persist across restart")
	}
	if _, err := svc2.SaveQuestion("admin-1", CMSQuestion{Code: "g4_pg_persist_test", Grade: 4}); err != ErrDuplicateCode {
		t.Fatalf("expected ErrDuplicateCode across restart, got %v", err)
	}
}
