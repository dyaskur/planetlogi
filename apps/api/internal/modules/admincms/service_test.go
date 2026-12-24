package admincms

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/AICSbench/planetlogi/apps/api/internal/modules/auth"
)

func saveQuestion(t *testing.T, svc *Service, actor string, q CMSQuestion) CMSQuestion {
	t.Helper()
	saved, err := svc.SaveQuestion(actor, q)
	if err != nil {
		t.Fatal(err)
	}
	return saved
}

func completeDraft(code string) CMSQuestion {
	return CMSQuestion{
		Code:           code,
		Grade:          4,
		SkillCode:      "g4_area_rect",
		Difficulty:     2,
		StemEN:         "Find the area of a rectangle that is 5 cm wide and 6 cm long.",
		StemID:         "Hitung luas persegi panjang dengan lebar 5 cm dan panjang 6 cm.",
		HintEN:         "Multiply width by length to get the area.",
		HintID:         "Kalikan lebar dengan panjang untuk mendapatkan luas.",
		CorrectAnswer:  "30",
		SolutionStepEN: "5 × 6 = 30 square centimeters.",
		SolutionStepID: "5 × 6 = 30 sentimeter persegi.",
	}
}

func allChecked() EditorialReviewChecklist {
	return EditorialReviewChecklist{
		MathCorrectnessVerified:      true,
		BilingualAccuracyVerified:    true,
		GradeAppropriatenessVerified: true,
		SolutionPedagogyVerified:     true,
	}
}

func checkByCode(t *testing.T, rep *ValidationReport, code string) ValidationCheck {
	t.Helper()
	if rep == nil {
		t.Fatalf("validation report is nil while looking for %q", code)
	}
	for _, c := range rep.Checks {
		if c.Code == code {
			return c
		}
	}
	t.Fatalf("validation check %q not found in report: %+v", code, rep.Checks)
	return ValidationCheck{}
}

func TestStructuralValidationChecksAndHonestDisclaimer(t *testing.T) {
	q := completeDraft("g4_val_ok")
	rep := ValidateQuestion(q)
	if !rep.StructuralValid || rep.ErrorCount != 0 {
		t.Fatalf("expected valid complete draft, got %+v", rep)
	}
	lowerDisc := strings.ToLower(rep.ScopeDisclaimer)
	if !strings.Contains(lowerDisc, "do not verify mathematical correctness") ||
		!strings.Contains(lowerDisc, "translation accuracy") ||
		!strings.Contains(lowerDisc, "human editorial sign-off") {
		t.Fatalf("disclaimer must honestly bound automated checks: %q", rep.ScopeDisclaimer)
	}

	// Copy-pasted identical EN/ID stem fails blocking check
	copyPaste := completeDraft("g4_copy")
	copyPaste.StemID = copyPaste.StemEN
	rep = ValidateQuestion(copyPaste)
	if rep.StructuralValid || checkByCode(t, &rep, "bilingual_stems_distinct").Passed {
		t.Fatalf("expected identical EN/ID stem to fail: %+v", rep)
	}

	// Placeholder tokens fail blocking check
	placeholder := completeDraft("g4_todo")
	placeholder.HintEN = "TODO add a helpful hint {{val}}"
	rep = ValidateQuestion(placeholder)
	if rep.StructuralValid || checkByCode(t, &rep, "no_placeholder_tokens").Passed {
		t.Fatalf("expected placeholder token to fail: %+v", rep)
	}

	// Missing hints & solutions fail blocking checks
	missing := completeDraft("g4_missing")
	missing.HintID = "   "
	missing.SolutionStepEN = ""
	rep = ValidateQuestion(missing)
	if rep.StructuralValid || checkByCode(t, &rep, "bilingual_hints_present").Passed || checkByCode(t, &rep, "bilingual_solutions_present").Passed {
		t.Fatalf("expected missing hint/solution to fail: %+v", rep)
	}

	// Non-blocking warning signals
	warned := completeDraft("g4_warn")
	warned.StemID = "Hitung luas persegi panjang dengan lebar 5 cm dan panjang 8 cm." // 8 != 6
	warned.SolutionStepID = "Kalikan sisi-sisinya untuk mendapatkan hasilnya."        // omits 30
	warned.SkillCode = "custom_unlisted_skill"                                        // not in mathengine catalog
	warned.StemEN = "Find the total surface area of a very large rectangular space station landing pad that measures exactly 5 cm wide and 6 cm long in the updated orbital blueprint diagram."
	rep = ValidateQuestion(warned)
	if !rep.StructuralValid {
		t.Fatalf("warnings must not block structural validity: %+v", rep)
	}
	for _, code := range []string{"numeric_token_parity", "solution_references_answer", "skill_code_catalog", "stem_length_balance"} {
		c := checkByCode(t, &rep, code)
		if c.Severity != SeverityWarning || c.Passed {
			t.Fatalf("expected warning %q to fail non-blockingly, got %+v", code, c)
		}
	}
}

func TestParseCanonicalAnswerSyntax(t *testing.T) {
	cases := []struct {
		raw   string
		canon string
		valid bool
	}{
		{"3", "3", true},
		{"-5", "-5", true},
		{"3/4", "3/4", true},
		{"-1/2", "-1/2", true},
		{"2/4", "1/2", true},
		{"1.5", "3/2", true},
		{"-1.5", "-3/2", true},
		{"-1,5", "-3/2", true},
		{"1,5", "3/2", true},
		{"1_1/2", "3/2", true},
		{"-1_1/2", "-3/2", true},
		{"-0_1/2", "-1/2", true},
		{"+0_1/2", "1/2", true},
		{"", "", false},
		{"not an answer", "", false},
		{"1/0", "", false},
		{"1/2/3", "", false},
		{"1.2,3", "", false},
		{"1_2/0", "", false},
	}
	for _, tc := range cases {
		_, canon, ok := ParseCanonicalAnswer(tc.raw)
		if ok != tc.valid || (tc.valid && canon != tc.canon) {
			t.Errorf("ParseCanonicalAnswer(%q) = (%q, %v), want (%q, %v)", tc.raw, canon, ok, tc.canon, tc.valid)
		}
	}
}

func TestEditorialWorkflowSeparationOfDutiesAndInvalidation(t *testing.T) {
	svc := NewService()

	// Incomplete draft saves cleanly (200) but cannot submit for review or publish.
	incomplete := saveQuestion(t, svc, "editor-1", CMSQuestion{
		Code:          "g4_incomplete",
		Grade:         4,
		SkillCode:     "g4_area_rect",
		Difficulty:    2,
		StemEN:        "Find area of 5 by 6 rectangle.",
		StemID:        "",
		CorrectAnswer: "30",
	})
	if _, err := svc.SubmitForReview("editor-1", string(auth.RoleContentEditor), incomplete.ID); !errors.Is(err, ErrStructuralValidation) {
		t.Fatalf("expected ErrStructuralValidation on incomplete submit, got %v", err)
	}
	if _, err := svc.PublishQuestion("editor-1", incomplete.ID); !errors.Is(err, ErrStructuralValidation) {
		t.Fatalf("expected ErrStructuralValidation on incomplete publish, got %v", err)
	}

	// Complete draft cannot bypass review to publish directly.
	draft := saveQuestion(t, svc, "editor-1", completeDraft("g4_editorial_flow"))
	if _, err := svc.PublishQuestion("editor-1", draft.ID); !errors.Is(err, ErrEditorialReviewRequired) {
		t.Fatalf("expected ErrEditorialReviewRequired when publishing directly from DRAFT, got %v", err)
	}

	// Submit for review transitions to REVIEW.
	inReview, err := svc.SubmitForReview("editor-1", string(auth.RoleContentEditor), draft.ID)
	if err != nil || inReview.Status != "REVIEW" {
		t.Fatalf("expected REVIEW status, err=%v q=%+v", err, inReview)
	}

	// CONTENT_EDITOR author CANNOT self-approve even with a reason.
	if _, err := svc.ReviewQuestion("editor-1", string(auth.RoleContentEditor), draft.ID, EditorialReviewInput{
		ExpectedContentHash: draft.ContentHash,
		Decision:            ReviewDecisionApproved,
		Checklist:           allChecked(),
		SelfApprovalReason:  "I wrote this and checked it twice myself",
	}); !errors.Is(err, ErrSelfReviewForbidden) {
		t.Fatalf("expected ErrSelfReviewForbidden for author self-approval, got %v", err)
	}

	// Independent reviewer cannot approve with incomplete checklist.
	partial := allChecked()
	partial.BilingualAccuracyVerified = false
	if _, err := svc.ReviewQuestion("editor-2", string(auth.RoleContentEditor), draft.ID, EditorialReviewInput{
		ExpectedContentHash: draft.ContentHash,
		Decision:            ReviewDecisionApproved,
		Checklist:           partial,
	}); !errors.Is(err, ErrChecklistIncomplete) {
		t.Fatalf("expected ErrChecklistIncomplete, got %v", err)
	}

	// Requesting changes requires notes and moves back to DRAFT.
	if _, err := svc.ReviewQuestion("editor-2", string(auth.RoleContentEditor), draft.ID, EditorialReviewInput{
		ExpectedContentHash: draft.ContentHash,
		Decision:            ReviewDecisionChangesRequested,
	}); !errors.Is(err, ErrReviewNotesRequired) {
		t.Fatalf("expected ErrReviewNotesRequired, got %v", err)
	}
	returned, err := svc.ReviewQuestion("editor-2", string(auth.RoleContentEditor), draft.ID, EditorialReviewInput{
		ExpectedContentHash: draft.ContentHash,
		Decision:            ReviewDecisionChangesRequested,
		Notes:               "Clarify unit label in Indonesian hint.",
	})
	if err != nil || returned.Status != "DRAFT" || returned.Review == nil || returned.Review.Decision != ReviewDecisionChangesRequested {
		t.Fatalf("expected DRAFT with CHANGES_REQUESTED, err=%v q=%+v", err, returned)
	}

	// Re-submit, independently approve, and publish.
	if _, err := svc.SubmitForReview("editor-1", string(auth.RoleContentEditor), draft.ID); err != nil {
		t.Fatalf("re-submit failed: %v", err)
	}
	approved, err := svc.ReviewQuestion("editor-2", string(auth.RoleContentEditor), draft.ID, EditorialReviewInput{
		ExpectedContentHash: draft.ContentHash,
		Decision:            ReviewDecisionApproved,
		Checklist:           allChecked(),
		Notes:               "Math and EN/ID translation verified.",
	})
	if err != nil || approved.Review == nil || approved.Review.Decision != ReviewDecisionApproved || approved.Review.SelfApproved {
		t.Fatalf("expected independent approval, err=%v q=%+v", err, approved)
	}
	pub, err := svc.PublishQuestion("editor-2", draft.ID)
	if err != nil || pub.Status != "PUBLISHED" || pub.PublishedBy != "editor-2" {
		t.Fatalf("expected PUBLISHED question, err=%v q=%+v", err, pub)
	}

	// Editing a published question MUST reset to DRAFT, invalidate approval, and block republish.
	pub.StemEN = "Find the area of a rectangle that is 5 cm wide and 7 cm long."
	edited := saveQuestion(t, svc, "editor-1", pub)
	if edited.Status != "DRAFT" || edited.Review == nil || !edited.Review.InvalidatedByEdit || edited.Review.Decision != ReviewDecisionPending {
		t.Fatalf("editing published question must invalidate review and reset to DRAFT: %+v", edited)
	}
	if _, err := svc.PublishQuestion("editor-2", edited.ID); !errors.Is(err, ErrEditorialReviewRequired) {
		t.Fatalf("expected ErrEditorialReviewRequired after edit, got %v", err)
	}

	logs := svc.ListAuditLogs()
	seen := map[string]bool{}
	for _, entry := range logs {
		seen[entry.Action] = true
	}
	for _, want := range []string{"SAVE_QUESTION", "SUBMIT_FOR_REVIEW", "REVIEW_CHANGES_REQUESTED", "REVIEW_APPROVED", "PUBLISH_QUESTION"} {
		if !seen[want] {
			t.Fatalf("missing audit log action %q in %+v", want, logs)
		}
	}
}

func TestAdminSelfApprovalRequiresDocumentedReason(t *testing.T) {
	svc := NewService()
	q, err := svc.SaveQuestionWithRoleContext(t.Context(), "admin-1", string(auth.RoleAdmin), completeDraft("g4_admin_self"))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.SubmitForReview("admin-1", string(auth.RoleAdmin), q.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.ReviewQuestion("admin-1", string(auth.RoleAdmin), q.ID, EditorialReviewInput{
		ExpectedContentHash: q.ContentHash,
		Decision:            ReviewDecisionApproved,
		Checklist:           allChecked(),
		SelfApprovalReason:  "已核对题",
	}); !errors.Is(err, ErrSelfReviewForbidden) {
		t.Fatalf("expected ErrSelfReviewForbidden without adequate reason, got %v", err)
	}
	approved, err := svc.ReviewQuestion("admin-1", string(auth.RoleAdmin), q.ID, EditorialReviewInput{
		ExpectedContentHash: q.ContentHash,
		Decision:            ReviewDecisionApproved,
		Checklist:           allChecked(),
		SelfApprovalReason:  "Solo admin hotfix verified against answer key.",
	})
	if err != nil || approved.Review == nil || !approved.Review.SelfApproved {
		t.Fatalf("expected audited admin self-approval, err=%v q=%+v", err, approved)
	}
	logs := svc.ListAuditLogs()
	if logs[0].Action != "REVIEW_SELF_OVERRIDE_APPROVED" {
		t.Fatalf("expected REVIEW_SELF_OVERRIDE_APPROVED audit action, got %+v", logs[0])
	}
	if _, err := svc.PublishQuestionWithRoleContext(t.Context(), "admin-1", string(auth.RoleAdmin), q.ID); err != nil {
		t.Fatalf("publish after admin override failed: %v", err)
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
	saveQuestion(t, svc, "editor", first)
}

func TestPublishRequiresValidAnswerSyntax(t *testing.T) {
	for _, tc := range []struct {
		answer string
		valid  bool
	}{
		{"3/4", true}, {"1,5", true}, {"3", true}, {"1_1/2", true}, {"not an answer", false}, {"1/0", false}, {"1.2,3", false},
	} {
		svc := NewService()
		d := completeDraft("g4_ans_check")
		d.CorrectAnswer = tc.answer
		q := saveQuestion(t, svc, "editor-1", d)
		_, err := svc.SubmitForReview("editor-1", string(auth.RoleContentEditor), q.ID)
		if (err == nil) != tc.valid {
			t.Fatalf("answer %q: submit-review err=%v wantValid=%v", tc.answer, err, tc.valid)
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
		TotalProceduralTemplates int   `json:"totalProceduralTemplates"`
		TotalCuratedProblems     int   `json:"totalCuratedProblems"`
		SpaceAcademyTopics       int   `json:"spaceAcademyTopics"`
		AstroQuizPapers          int   `json:"astroQuizPapers"`
		PlanetStoryArcs          int   `json:"planetStoryArcs"`
		BilingualQaSignedOff     *bool `json:"bilingualQaSignedOff"`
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
	if manifest.BilingualQaSignedOff == nil || *manifest.BilingualQaSignedOff {
		t.Fatalf("RC manifest must honestly keep bilingualQaSignedOff=false, got %v", manifest.BilingualQaSignedOff)
	}
	if len(manifest.Grades) != 6 {
		t.Fatalf("expected 6 grades (G1-G6), got %d", len(manifest.Grades))
	}
	seenGrades := make(map[int]bool, 6)
	for _, g := range manifest.Grades {
		if seenGrades[g.Grade] {
			t.Fatalf("duplicate grade %d in RC manifest planning targets", g.Grade)
		}
		seenGrades[g.Grade] = true
		if g.EmptyCount != 0 || g.SkillCount == 0 {
			t.Fatalf("grade %d has invalid planning targets: %+v", g.Grade, g)
		}
		if len(g.Locales) != 2 {
			t.Fatalf("grade %d must plan exactly 2 locales, got %v", g.Grade, g.Locales)
		}
		seenLocales := make(map[string]bool, 2)
		for _, loc := range g.Locales {
			if loc != "en" && loc != "id" {
				t.Fatalf("grade %d has unexpected planned locale %q", g.Grade, loc)
			}
			if seenLocales[loc] {
				t.Fatalf("grade %d has duplicate planned locale %q", g.Grade, loc)
			}
			seenLocales[loc] = true
		}
		if !seenLocales["en"] || !seenLocales["id"] {
			t.Fatalf("grade %d must plan both en and id, got %v", g.Grade, g.Locales)
		}
	}
	for grade := 1; grade <= 6; grade++ {
		if !seenGrades[grade] {
			t.Fatalf("missing grade %d in RC manifest planning targets", grade)
		}
	}
	if len(seenGrades) != 6 {
		t.Fatalf("expected exact grade set {1,2,3,4,5,6}, got %v", seenGrades)
	}
}

func TestReviewRequiresInspectedContent(t *testing.T) {
	svc := NewService()
	role := string(auth.RoleContentEditor)
	q := saveQuestion(t, svc, "author", completeDraft("g4_conflict"))
	first, err := svc.SubmitForReview("author", role, q.ID)
	if err != nil {
		t.Fatal(err)
	}
	q.HintEN += " Check units."
	q = saveQuestion(t, svc, "author", q)
	if _, err = svc.SubmitForReview("author", role, q.ID); err != nil {
		t.Fatal(err)
	}
	for _, decision := range []string{ReviewDecisionApproved, ReviewDecisionChangesRequested} {
		for _, hash := range []string{"", first.ContentHash} {
			_, err = svc.ReviewQuestion("reviewer", role, q.ID, EditorialReviewInput{ExpectedContentHash: hash, Decision: decision, Checklist: allChecked(), Notes: "Check units"})
			if !errors.Is(err, ErrReviewConflict) {
				t.Fatalf("%s stale review: %v", decision, err)
			}
		}
	}
}

func TestMixedNumberTokens(t *testing.T) {
	if got := extractNumericTokens("Answer: 1_1/2"); len(got) != 1 || got[0] != "3/2" {
		t.Fatal(got)
	}
	if got := extractNumericTokens("-0_1/2"); len(got) != 1 || got[0] != "-1/2" {
		t.Fatalf("negative zero mixed number canonicalized incorrectly: %v", got)
	}
}

func TestNumericTokenSignsAndSubtractionBoundaries(t *testing.T) {
	cases := []struct {
		text string
		want []string
	}{
		{"-1/2 and -1.5 and -3 and -1_1/2", []string{"-1/2", "-3", "-3/2", "-3/2"}},
		{"+1/2, +1.5, +3, +1_1/2", []string{"1/2", "3", "3/2", "3/2"}},
		{"5-1_1/2", []string{"3/2", "5"}},
		{"5 - 1_1/2", []string{"3/2", "5"}},
		{"5-1.5", []string{"3/2", "5"}},
		{"5-1/2", []string{"1/2", "5"}},
		{"10-5", []string{"10", "5"}},
		{"3/4 - 1/4 = -1/2", []string{"-1/2", "1/4", "3/4"}},
		{"1/2-1/3", []string{"1/2", "1/3"}},
		{"(-1/2)", []string{"-1/2"}},
		{"5--1", []string{"-1", "5"}},
		{"2 + 3", []string{"2", "3"}},
	}
	for _, tc := range cases {
		if got := extractNumericTokens(tc.text); !equalStringSlices(got, tc.want) {
			t.Errorf("extractNumericTokens(%q) = %v, want %v", tc.text, got, tc.want)
		}
	}
}

func TestValidationNegativeNumbersParityAndSolutionReferences(t *testing.T) {
	q := completeDraft("g4_negative_tokens")
	q.StemEN = "Compare the temperatures -1/2 and -1.5 in the rocket bay."
	q.StemID = "Bandingkan suhu -1/2 dan -1_1/2 di ruang roket."
	q.CorrectAnswer = "-1_1/2"
	q.SolutionStepEN = "The colder temperature is -1.5 degrees."
	q.SolutionStepID = "Suhu yang lebih dingin adalah -1_1/2 derajat."
	rep := ValidateQuestion(q)
	if !rep.StructuralValid {
		t.Fatalf("expected structurally valid negative-number question: %+v", rep)
	}
	if c := checkByCode(t, &rep, "numeric_token_parity"); !c.Passed {
		t.Fatalf("expected negative decimal/mixed forms to preserve parity: %+v", c)
	}
	if c := checkByCode(t, &rep, "solution_references_answer"); !c.Passed {
		t.Fatalf("expected negative decimal/mixed solutions to match negative answer: %+v", c)
	}

	positiveSolution := q
	positiveSolution.SolutionStepEN = "The temperature is 1.5 degrees."
	positiveSolution.SolutionStepID = "Suhunya 3/2 derajat."
	rep = ValidateQuestion(positiveSolution)
	if c := checkByCode(t, &rep, "solution_references_answer"); c.Passed {
		t.Fatalf("positive solution must not satisfy negative answer reference: %+v", c)
	}

	wrongSignStem := q
	wrongSignStem.StemID = "Bandingkan suhu -1/2 dan 1,5 di ruang roket."
	rep = ValidateQuestion(wrongSignStem)
	if c := checkByCode(t, &rep, "numeric_token_parity"); c.Passed {
		t.Fatalf("opposite-sign stems must not report numeric parity: %+v", c)
	}

	subtraction := completeDraft("g4_subtraction_tokens")
	subtraction.StemEN = "What is 5-1_1/2?"
	subtraction.StemID = "Berapa hasil 5 - 1_1/2?"
	subtraction.CorrectAnswer = "3/2"
	subtraction.SolutionStepEN = "5-1_1/2 = 3/2."
	subtraction.SolutionStepID = "5 - 1_1/2 = 3/2."
	rep = ValidateQuestion(subtraction)
	if c := checkByCode(t, &rep, "numeric_token_parity"); !c.Passed {
		t.Fatalf("subtraction operands should keep positive mixed-number token: %+v", c)
	}
	if c := checkByCode(t, &rep, "solution_references_answer"); !c.Passed {
		t.Fatalf("subtraction solution should reference positive answer: %+v", c)
	}
}
