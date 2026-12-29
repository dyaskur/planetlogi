package astroquiz

import (
	"context"
	"fmt"
	"sync"
	"testing"

	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
)

func TestAllPapersDiverseNoDuplicatesAndGradeMatch(t *testing.T) {
	reg := mathengine.Registry()
	metaByCode := make(map[string]mathengine.TemplateMeta, len(reg))
	for _, m := range reg {
		metaByCode[m.Code] = m
	}

	svc := NewService(nil)
	if len(svc.papers) != 36 {
		t.Fatalf("expected 36 papers, got %d", len(svc.papers))
	}

	for _, p := range svc.papers {
		t.Run(p.code, func(t *testing.T) {
			distinct := make(map[string]bool)
			hotsOrChallenging := 0
			for i, tpl := range p.templates {
				meta, ok := metaByCode[tpl]
				if !ok {
					t.Fatalf("Q%d template %q not found in registry", i+1, tpl)
				}
				distinct[tpl] = true
				if p.category == CategoryHOTS {
					if meta.Grade != p.grade && meta.Grade != p.grade-1 {
						t.Fatalf("HOTS paper %s Q%d template %q has grade %d (want %d or %d)",
							p.code, i+1, tpl, meta.Grade, p.grade, p.grade-1)
					}
					if meta.Category == "HOTS" || meta.Category == "CHALLENGING" {
						hotsOrChallenging++
					}
				} else if meta.Grade != p.grade {
					t.Fatalf("paper %s Q%d template %q has grade %d (want %d)",
						p.code, i+1, tpl, meta.Grade, p.grade)
				}
			}

			if len(distinct) < 12 {
				t.Fatalf("paper %s has only %d distinct template types (want >= 12)", p.code, len(distinct))
			}

			if p.category == CategoryHOTS && len(p.code) >= 3 && p.code[len(p.code)-3:] == "-01" {
				if hotsOrChallenging < len(p.templates)/2 {
					t.Fatalf("paper %s has only %d/%d HOTS/CHALLENGING questions (want >= %d)",
						p.code, hotsOrChallenging, len(p.templates), len(p.templates)/2)
				}
			}

			for _, locale := range []string{"en", "id"} {
				printable, err := svc.GetPrintablePaper(context.Background(), "audit-user", p.code, locale, true, true)
				if err != nil {
					t.Fatalf("GetPrintablePaper(%s, %s): %v", p.code, locale, err)
				}
				seen := make(map[string]int, len(printable.Questions))
				for i, q := range printable.Questions {
					sig := questionSignature(q)
					if prev, dup := seen[sig]; dup {
						t.Fatalf("paper %s (%s) Q%d duplicates Q%d: stem=%q", p.code, locale, i+1, prev+1, q.Stem)
					}
					seen[sig] = i
				}
			}
		})
	}
}

func TestRetakeGeneratesDifferentQuestionsAndTracksBestLatestScore(t *testing.T) {
	ctx := context.Background()
	svc := NewService(nil)
	const studentID = "stu-retake-1"
	const paperCode = "G1-ESS-01"

	attempt1, err := svc.OpenPaper(ctx, studentID, paperCode, "en")
	if err != nil {
		t.Fatalf("OpenPaper attempt 1: %v", err)
	}
	if attempt1.AttemptNumber != 1 {
		t.Fatalf("attempt 1 number = %d, want 1", attempt1.AttemptNumber)
	}
	drafts := make(map[int]map[string]string, len(attempt1.Questions))
	for _, pq := range attempt1.Questions {
		prob, _ := mathengine.GenerateByCode(pq.Question.TemplateCode, pq.Question.Seed, "en")
		drafts[pq.Index] = prob.Solution.CorrectAnswers
	}
	sub1, err := svc.SubmitPaper(ctx, studentID, paperCode, "en", 30, drafts)
	if err != nil {
		t.Fatalf("SubmitPaper attempt 1: %v", err)
	}
	if sub1.Score != len(attempt1.Questions) || sub1.BestScore != sub1.Score || sub1.LatestScore != sub1.Score {
		t.Fatalf("unexpected attempt 1 scores: score=%d best=%d latest=%d", sub1.Score, sub1.BestScore, sub1.LatestScore)
	}

	attempt2, err := svc.RetakePaper(ctx, studentID, paperCode, "en")
	if err != nil {
		t.Fatalf("RetakePaper: %v", err)
	}
	if attempt2.Status != "IN_PROGRESS" || attempt2.AttemptNumber != 2 {
		t.Fatalf("unexpected retake state: status=%s num=%d", attempt2.Status, attempt2.AttemptNumber)
	}
	if attempt2.BestScore != sub1.Score || attempt2.LatestScore != sub1.Score {
		t.Fatalf("retake lost previous scores: best=%d latest=%d want=%d", attempt2.BestScore, attempt2.LatestScore, sub1.Score)
	}

	// Ensure questions actually differ between attempt 1 and attempt 2.
	diffCount := 0
	for i := range attempt1.Questions {
		if attempt1.Questions[i].Question.Seed != attempt2.Questions[i].Question.Seed ||
			attempt1.Questions[i].Question.Stem != attempt2.Questions[i].Question.Stem {
			diffCount++
		}
	}
	if diffCount == 0 {
		t.Fatal("retake generated identical questions to attempt 1")
	}

	// Submit attempt 2 with blank answers -> latest drops to 0, best stays perfect.
	sub2, err := svc.SubmitPaper(ctx, studentID, paperCode, "en", 10, map[int]map[string]string{})
	if err != nil {
		t.Fatalf("SubmitPaper attempt 2: %v", err)
	}
	if sub2.Score != 0 || sub2.LatestScore != 0 || sub2.BestScore != sub1.Score {
		t.Fatalf("unexpected attempt 2 scores: score=%d best=%d latest=%d wantBest=%d",
			sub2.Score, sub2.BestScore, sub2.LatestScore, sub1.Score)
	}

	papers, _, err := svc.ListPapers(ctx, studentID, 1, "ESSENTIAL", "en")
	if err != nil {
		t.Fatalf("ListPapers: %v", err)
	}
	found := false
	for _, p := range papers {
		if p.Code == paperCode {
			found = true
			if p.BestScore != sub1.Score || p.LatestScore != 0 || p.AttemptCount != 2 {
				t.Fatalf("PaperSummary mismatch: %+v", p)
			}
		}
	}
	if !found {
		t.Fatalf("paper %s missing from ListPapers", paperCode)
	}
}

func TestLegacySubmittedAttemptPreservesOldQuestionsAnswersAndScore(t *testing.T) {
	ctx := context.Background()
	svc := NewService(nil)
	const studentID = "legacy-hots-student"
	const paperCode = "G1-HOTS-01"

	oldTemplates := legacyPaperTemplates[paperCode]
	if len(oldTemplates) == 0 {
		t.Fatalf("missing legacyPaperTemplates for %s", paperCode)
	}
	oldDrafts := make(map[int]map[string]string)
	oldQ1, _ := mathengine.GenerateByCodeVersion(oldTemplates[0], 0, seedForPaperQ(paperCode, 1), "en")
	oldDrafts[1] = oldQ1.Solution.CorrectAnswers

	svc.attempts[studentID] = map[string]*attemptState{
		paperCode: {
			status:           "SUBMITTED",
			attemptNumber:    0,
			templateCodes:    nil,
			templateVersions: nil,
			questionSeeds:    nil,
			drafts:           oldDrafts,
			draftUpdatedAt:   map[int]int64{},
			score:            7,
		},
	}

	opened, err := svc.OpenPaper(ctx, studentID, paperCode, "en")
	if err != nil {
		t.Fatalf("OpenPaper legacy: %v", err)
	}
	if opened.Score != 7 || opened.BestScore != 7 || opened.LatestScore != 7 {
		t.Fatalf("legacy scores changed: score=%d best=%d latest=%d", opened.Score, opened.BestScore, opened.LatestScore)
	}
	if opened.Questions[0].Question.TemplateCode != oldTemplates[0] ||
		opened.Questions[0].Question.Stem != oldQ1.Question.Stem {
		t.Fatalf("legacy Q1 changed: got tpl=%s stem=%q, want tpl=%s stem=%q",
			opened.Questions[0].Question.TemplateCode, opened.Questions[0].Question.Stem,
			oldTemplates[0], oldQ1.Question.Stem)
	}
	if opened.Questions[0].IsCorrect == nil || !*opened.Questions[0].IsCorrect {
		t.Fatalf("legacy Q1 answer no longer graded correct")
	}

	// Retaking upgrades the new attempt to the current diverse template list while preserving best score.
	retake, err := svc.RetakePaper(ctx, studentID, paperCode, "en")
	if err != nil {
		t.Fatalf("RetakePaper legacy: %v", err)
	}
	if retake.AttemptNumber != 2 || retake.BestScore != 7 || retake.LatestScore != 7 {
		t.Fatalf("retake after legacy failed: num=%d best=%d latest=%d",
			retake.AttemptNumber, retake.BestScore, retake.LatestScore)
	}
	distinct := make(map[string]bool)
	for _, pq := range retake.Questions {
		distinct[pq.Question.TemplateCode] = true
	}
	if len(distinct) < 12 {
		t.Fatalf("retake did not use new diverse template list: only %d distinct templates", len(distinct))
	}
}

type spyAttemptRecorder struct {
	mu      sync.Mutex
	calls   int
	unique  map[string]bool
	sources map[string]int
}

func (r *spyAttemptRecorder) RecordSkillAttemptWithMeta(_ context.Context, _, attemptID, _, source, _ string, _ bool) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.calls++
	if r.unique == nil {
		r.unique = make(map[string]bool)
	}
	if r.sources == nil {
		r.sources = make(map[string]int)
	}
	if !r.unique[attemptID] {
		r.unique[attemptID] = true
		r.sources[source]++
	}
	return nil
}

func TestSubmitRecordsSkillAttemptsIdempotently(t *testing.T) {
	ctx := context.Background()
	svc := NewService(nil)
	rec := &spyAttemptRecorder{}
	svc.SetAttemptRecorder(rec)

	const studentID = "stu-report-1"
	const paperCode = "G2-ESS-01"

	opened, err := svc.OpenPaper(ctx, studentID, paperCode, "en")
	if err != nil {
		t.Fatal(err)
	}
	n := len(opened.Questions)

	if _, err := svc.SubmitPaper(ctx, studentID, paperCode, "en", 20, map[int]map[string]string{}); err != nil {
		t.Fatal(err)
	}
	// Submit same attempt a second time.
	if _, err := svc.SubmitPaper(ctx, studentID, paperCode, "en", 20, map[int]map[string]string{}); err != nil {
		t.Fatal(err)
	}

	if len(rec.unique) != n {
		t.Fatalf("submitting twice recorded %d unique attempts, want %d", len(rec.unique), n)
	}
	for i := 1; i <= n; i++ {
		key := fmt.Sprintf("aq:%s:%s:a1:q%d", studentID, paperCode, i)
		if !rec.unique[key] {
			t.Fatalf("missing deterministic idempotency key %q", key)
		}
	}
	if rec.sources[SourceAstroQuiz] != n {
		t.Fatalf("expected %d ASTRO_QUIZ source records, got %d", n, rec.sources[SourceAstroQuiz])
	}

	// Retake and submit attempt 2 -> records a2 keys without colliding with a1.
	if _, err := svc.RetakePaper(ctx, studentID, paperCode, "en"); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.SubmitPaper(ctx, studentID, paperCode, "en", 15, map[int]map[string]string{}); err != nil {
		t.Fatal(err)
	}
	if len(rec.unique) != 2*n {
		t.Fatalf("expected %d unique attempts across 2 attempts, got %d", 2*n, len(rec.unique))
	}
}
