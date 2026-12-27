package academy

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"testing"

	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
)

type generatedExampleOption struct {
	Key   string `json:"key"`
	Label string `json:"label"`
}

type generatedExampleStep struct {
	Text    string                  `json:"text"`
	Diagram *mathengine.DiagramSpec `json:"diagram,omitempty"`
}

type generatedExampleDTO struct {
	LessonCode     string                   `json:"lessonCode"`
	Grade          int                      `json:"grade"`
	SkillCode      string                   `json:"skillCode"`
	Title          string                   `json:"title"`
	ConceptTitle   string                   `json:"conceptTitle"`
	Source         string                   `json:"source"`
	ReviewStatus   string                   `json:"reviewStatus,omitempty"`
	Seed           int64                    `json:"seed,omitempty"`
	Stem           string                   `json:"stem"`
	ConceptSummary string                   `json:"conceptSummary"`
	Hints          []string                 `json:"hints,omitempty"`
	Diagram        *mathengine.DiagramSpec  `json:"diagram,omitempty"`
	Options        []generatedExampleOption `json:"options,omitempty"`
	Steps          []generatedExampleStep   `json:"steps"`
	Answer         string                   `json:"answer"`
	Recap          string                   `json:"recap,omitempty"`
}

type generatedGradeBundle struct {
	Locale   string                         `json:"locale"`
	Grade    int                            `json:"grade"`
	Examples map[string]generatedExampleDTO `json:"examples"`
}

var parityNonAlphaNumRe = regexp.MustCompile(`[^\p{L}\p{N}]+`)
var paritySpaceRe = regexp.MustCompile(`\s+`)

func parityNormalizeStem(s string) string {
	cleaned := parityNonAlphaNumRe.ReplaceAllString(strings.ToLower(s), " ")
	return strings.TrimSpace(paritySpaceRe.ReplaceAllString(cleaned, " "))
}

func parityNormalizeLabel(s string) string {
	return strings.TrimSpace(paritySpaceRe.ReplaceAllString(strings.ToLower(s), " "))
}

// parityFingerprint hashes ONLY the visible problem (normalizedStem, diagram, sortedOptions).
// Question.Parts is intentionally omitted to match examplesgen symmetrically.
func parityFingerprint(stem string, diagram *mathengine.DiagramSpec, options []string) string {
	sortedOpts := make([]string, len(options))
	for i, o := range options {
		sortedOpts[i] = parityNormalizeLabel(o)
	}
	sort.Strings(sortedOpts)
	b, _ := json.Marshal(struct {
		Stem    string                  `json:"stem"`
		Diagram *mathengine.DiagramSpec `json:"diagram,omitempty"`
		Options []string                `json:"options,omitempty"`
	}{
		Stem:    parityNormalizeStem(stem),
		Diagram: diagram,
		Options: sortedOpts,
	})
	sum := sha256.Sum256(b)
	return fmt.Sprintf("%x", sum[:8])
}

func parityMCQCorrectLabel(answer string, opts []generatedExampleOption) string {
	if len(opts) == 0 {
		return ""
	}
	parts := strings.SplitN(strings.TrimSpace(answer), ".", 2)
	if len(parts) == 2 {
		key := strings.TrimSpace(parts[0])
		for _, o := range opts {
			if o.Key == key {
				return parityNormalizeLabel(o.Label)
			}
		}
	}
	return parityNormalizeLabel(answer)
}

func checkWorkedExampleAgainstLiveDrills(lsCode, loc string, ex generatedExampleDTO, detail LessonDetail) error {
	return checkWorkedExampleAgainstLiveDrillsVersion(lsCode, loc, ex, detail, -1)
}

func checkWorkedExampleAgainstLiveDrillsVersion(lsCode, loc string, ex generatedExampleDTO, detail LessonDetail, generatorVersion int) error {
	exOpts := make([]string, len(ex.Options))
	for i, o := range ex.Options {
		exOpts[i] = o.Label
	}
	exFP := parityFingerprint(ex.Stem, ex.Diagram, exOpts)
	exNormStem := parityNormalizeStem(ex.Stem)
	exMCQAns := parityMCQCorrectLabel(ex.Answer, ex.Options)

	for _, q := range detail.DoAndLearn {
		if ex.Source == "mathengine" && ex.Seed == q.Question.Seed {
			return fmt.Errorf("lesson %s (%s): worked example reused live drill seed %d", lsCode, loc, ex.Seed)
		}
		qOpts := make([]string, len(q.Question.Options))
		for i, o := range q.Question.Options {
			qOpts[i] = o.Label
		}
		qFP := parityFingerprint(q.Question.Stem, q.Question.Diagram, qOpts)
		if exFP == qFP {
			return fmt.Errorf("lesson %s (%s): worked example matches live drill Q%d visible problem", lsCode, loc, q.Index)
		}
		if ex.Diagram == nil && len(ex.Options) == 0 && exNormStem == parityNormalizeStem(q.Question.Stem) {
			return fmt.Errorf("lesson %s (%s): text-only worked example stem matches live drill Q%d", lsCode, loc, q.Index)
		}
		if q.Question.InputType == mathengine.InputMCQ && len(ex.Options) > 0 && exNormStem == parityNormalizeStem(q.Question.Stem) {
			var prob mathengine.GeneratedProblem
			if generatorVersion >= 0 {
				prob, _ = mathengine.GenerateByCodeVersion(q.Question.TemplateCode, generatorVersion, q.Question.Seed, loc)
			} else {
				prob, _ = mathengine.GenerateByCode(q.Question.TemplateCode, q.Question.Seed, loc)
			}
			key := strings.TrimSpace(prob.Solution.CorrectAnswers["choice"])
			if key == "" {
				key = strings.TrimSpace(prob.Solution.CorrectAnswers["answer"])
			}
			for _, o := range q.Question.Options {
				if o.Key == key && parityNormalizeLabel(o.Label) == exMCQAns {
					return fmt.Errorf("lesson %s (%s): worked example MCQ leaks live drill Q%d stem and answer", lsCode, loc, q.Index)
				}
			}
		}
		if q.WorkedSolution != nil {
			return fmt.Errorf("lesson %s (%s): unsolved live drill Q%d leaked workedSolution", lsCode, loc, q.Index)
		}
	}
	return nil
}

func TestGeneratedWorkedExamplesNeverLeakLiveDrills(t *testing.T) {
	webDir := filepath.Join("..", "..", "..", "..", "..", "apps", "web")
	if os.Getenv("CI") != "true" {
		if _, err := os.Stat(webDir); errors.Is(err, os.ErrNotExist) {
			t.Skip("apps/web directory not present in standalone apps/api checkout")
		}
	}
	dataDir := filepath.Join(webDir, "src", "routes", "$locale", "academy", "examples", "data")
	svc := NewService(nil)
	ctx := context.Background()

	byLocale := map[string]map[string]generatedExampleDTO{
		"en": {},
		"id": {},
	}
	for _, loc := range []string{"en", "id"} {
		for g := 1; g <= 6; g++ {
			p := filepath.Join(dataDir, loc, fmt.Sprintf("g%d.json", g))
			raw, err := os.ReadFile(p)
			if err != nil {
				t.Fatalf("read %s: %v", p, err)
			}
			var bundle generatedGradeBundle
			if err := json.Unmarshal(raw, &bundle); err != nil {
				t.Fatalf("parse %s: %v", p, err)
			}
			if bundle.Locale != loc || bundle.Grade != g {
				t.Fatalf("bundle metadata mismatch in %s: locale=%q grade=%d", p, bundle.Locale, bundle.Grade)
			}
			for code, ex := range bundle.Examples {
				if ex.Grade != g {
					t.Fatalf("lesson %s placed in grade %d bundle, expected grade %d", code, g, ex.Grade)
				}
				if ex.Source == "reviewed" {
					t.Fatalf("lesson %s uses forbidden source='reviewed'", code)
				}
				byLocale[loc][code] = ex
			}
		}
	}

	topics, err := svc.ListTopics(ctx, "example-parity", 0, "en")
	if err != nil {
		t.Fatal(err)
	}
	legacySvc := NewService(nil)
	legacySvc.progress["example-parity-legacy"] = map[string]*lessonProgress{}
	checked := 0
	for _, tp := range topics {
		for _, ls := range tp.Lessons {
			checked++
			legacySvc.progress["example-parity-legacy"][ls.Code] = &lessonProgress{
				generatorVersion:   0,
				seedVersion:        0,
				drafts:             map[int]map[string]string{},
				draftUpdatedAt:     map[int]int64{},
				solved:             map[int]bool{},
				lastWrong:          map[int]bool{},
				selfChecked:        map[string]bool{},
				selfCheckUpdatedAt: map[string]int64{},
			}
			for _, loc := range []string{"en", "id"} {
				ex, ok := byLocale[loc][ls.Code]
				if !ok {
					t.Fatalf("missing generated %s worked example for lesson %s", loc, ls.Code)
				}
				if strings.TrimSpace(ex.Stem) == "" || len(ex.Steps) == 0 || strings.TrimSpace(ex.Answer) == "" {
					t.Fatalf("incomplete %s worked example for lesson %s", loc, ls.Code)
				}
				if strings.TrimSpace(ex.ConceptSummary) == "" {
					t.Fatalf("missing conceptSummary in %s worked example for lesson %s", loc, ls.Code)
				}
				detail, err := svc.GetLesson(ctx, "example-parity", ls.Code, loc)
				if err != nil {
					t.Fatalf("GetLesson(%s, %s): %v", ls.Code, loc, err)
				}
				if err := checkWorkedExampleAgainstLiveDrills(ls.Code, loc, ex, detail); err != nil {
					t.Fatal(err)
				}
				legacyDetail, err := legacySvc.GetLesson(ctx, "example-parity-legacy", ls.Code, loc)
				if err != nil {
					t.Fatalf("legacy GetLesson(%s, %s): %v", ls.Code, loc, err)
				}
				if err := checkWorkedExampleAgainstLiveDrillsVersion(ls.Code, loc, ex, legacyDetail, 0); err != nil {
					t.Fatalf("legacy progress collision: %v", err)
				}
			}
		}
	}
	if checked == 0 {
		t.Fatal("checked 0 lessons")
	}
	if len(byLocale["en"]) != checked || len(byLocale["id"]) != checked {
		t.Fatalf("example bundle count mismatch: catalog=%d en=%d id=%d", checked, len(byLocale["en"]), len(byLocale["id"]))
	}
}

func TestParityCheckRejectsDiagrammedNumericAndMCQLeaks(t *testing.T) {
	svc := NewService(nil)
	ctx := context.Background()

	// 1. Diagrammed numeric collision (g6-ch-l5 with Parts non-nil on live drill).
	g6, err := svc.GetLesson(ctx, "parity-regress", "g6-ch-l5", "en")
	if err != nil {
		t.Fatal(err)
	}
	liveQ := g6.DoAndLearn[0].Question
	collidingNum := generatedExampleDTO{
		LessonCode: "g6-ch-l5",
		Source:     "supplemental",
		Stem:       liveQ.Stem,
		Diagram:    liveQ.Diagram,
		Answer:     "154 cm²",
		Steps:      []generatedExampleStep{{Text: "Step"}},
	}
	if err := checkWorkedExampleAgainstLiveDrills("g6-ch-l5", "en", collidingNum, g6); err == nil {
		t.Fatal("expected parity check to reject diagrammed numeric collision even with Parts omitted")
	}

	// 2. MCQ stem + correct option label leak (g3-fr-l4 with altered distractor).
	g3, err := svc.GetLesson(ctx, "parity-regress", "g3-fr-l4", "en")
	if err != nil {
		t.Fatal(err)
	}
	liveG3, ok := mathengine.GenerateByCode("g3_compare_unlike_frac_mcq", g3.DoAndLearn[0].Question.Seed, "en")
	if !ok {
		t.Fatal("failed to generate live g3-fr-l4 problem")
	}
	liveAnsKey := liveG3.Solution.CorrectAnswers["choice"]
	liveAnsLabel := ""
	opts := make([]generatedExampleOption, len(liveG3.Question.Options))
	replaced := false
	for i, o := range liveG3.Question.Options {
		lbl := o.Label
		if o.Key == liveAnsKey {
			liveAnsLabel = o.Label
		} else if !replaced {
			lbl = "1/99"
			replaced = true
		}
		opts[i] = generatedExampleOption{Key: o.Key, Label: lbl}
	}
	leakingMCQ := generatedExampleDTO{
		LessonCode: "g3-fr-l4",
		Source:     "mathengine",
		Seed:       999999,
		Stem:       liveG3.Question.Stem,
		Options:    opts,
		Answer:     liveAnsKey + ". " + liveAnsLabel,
		Steps:      []generatedExampleStep{{Text: "Leak test step."}},
	}
	if err := checkWorkedExampleAgainstLiveDrills("g3-fr-l4", "en", leakingMCQ, g3); err == nil {
		t.Fatal("expected parity check to reject MCQ stem + answer leak")
	}
}

func TestParityMCQCorrectLabelKeepsDecimalAnswers(t *testing.T) {
	opts := []generatedExampleOption{{Key: "A", Label: "0.5"}, {Key: "B", Label: "0.05"}}
	if got := parityMCQCorrectLabel("0.5", opts); got != "0.5" {
		t.Errorf("decimal answer without key prefix: got %q, want %q", got, "0.5")
	}
	if got := parityMCQCorrectLabel("A. 0.5", opts); got != "0.5" {
		t.Errorf("keyed decimal answer: got %q, want %q", got, "0.5")
	}
}
