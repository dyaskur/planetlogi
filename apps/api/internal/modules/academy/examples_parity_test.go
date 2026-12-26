package academy

import (
	"context"
	"crypto/sha256"
	"encoding/json"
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

func parityFingerprint(stem string, diagram *mathengine.DiagramSpec, options []string, parts []mathengine.InputPart) string {
	sortedOpts := append([]string(nil), options...)
	sort.Strings(sortedOpts)
	b, _ := json.Marshal(struct {
		Stem    string                  `json:"stem"`
		Diagram *mathengine.DiagramSpec `json:"diagram,omitempty"`
		Options []string                `json:"options,omitempty"`
		Parts   []mathengine.InputPart  `json:"parts,omitempty"`
	}{
		Stem:    parityNormalizeStem(stem),
		Diagram: diagram,
		Options: sortedOpts,
		Parts:   parts,
	})
	sum := sha256.Sum256(b)
	return fmt.Sprintf("%x", sum[:8])
}

func TestGeneratedWorkedExamplesNeverLeakLiveDrills(t *testing.T) {
	dataDir := filepath.Join("..", "..", "..", "..", "..", "apps", "web", "src", "routes", "$locale", "academy", "examples", "data")
	svc := NewService(nil)
	ctx := context.Background()

	// Load all generated EN & ID bundles.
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
				byLocale[loc][code] = ex
			}
		}
	}

	topics, err := svc.ListTopics(ctx, "example-parity", 0, "en")
	if err != nil {
		t.Fatal(err)
	}
	checked := 0
	for _, tp := range topics {
		for _, ls := range tp.Lessons {
			checked++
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
				exOpts := make([]string, len(ex.Options))
				for i, o := range ex.Options {
					exOpts[i] = strings.TrimSpace(o.Label)
				}
				exFP := parityFingerprint(ex.Stem, ex.Diagram, exOpts, nil)
				exNormStem := parityNormalizeStem(ex.Stem)

				detail, err := svc.GetLesson(ctx, "example-parity", ls.Code, loc)
				if err != nil {
					t.Fatalf("GetLesson(%s, %s): %v", ls.Code, loc, err)
				}
				for _, q := range detail.DoAndLearn {
					if ex.Source == "mathengine" && ex.Seed == q.Question.Seed {
						t.Fatalf("lesson %s (%s): worked example reused live drill seed %d", ls.Code, loc, ex.Seed)
					}
					qOpts := make([]string, len(q.Question.Options))
					for i, o := range q.Question.Options {
						qOpts[i] = strings.TrimSpace(o.Label)
					}
					qFP := parityFingerprint(q.Question.Stem, q.Question.Diagram, qOpts, q.Question.Parts)
					if exFP == qFP {
						t.Fatalf("lesson %s (%s): worked example matches live drill Q%d visible problem", ls.Code, loc, q.Index)
					}
					if ex.Diagram == nil && len(ex.Options) == 0 && exNormStem == parityNormalizeStem(q.Question.Stem) {
						t.Fatalf("lesson %s (%s): text-only worked example stem matches live drill Q%d", ls.Code, loc, q.Index)
					}
					if q.WorkedSolution != nil {
						t.Fatalf("lesson %s (%s): unsolved live drill Q%d leaked workedSolution", ls.Code, loc, q.Index)
					}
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
