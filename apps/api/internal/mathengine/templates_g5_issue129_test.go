package mathengine

import (
	"fmt"
	"regexp"
	"strconv"
	"testing"
)

func TestIssue129MeanObjectives(t *testing.T) {
	digits := regexp.MustCompile(`[0-9]+`)
	for _, tc := range []struct {
		code string
		kind string
	}{{"g5_mean_recover_total", "total"}, {"g5_average_find_missing", "missing"}, {"g5_mean_add_value", "update"}} {
		for _, locale := range []string{"en", "id"} {
			for seed := int64(0); seed < 24; seed++ {
				p, ok := GenerateByCode(tc.code, seed, locale)
				if !ok {
					t.Fatal(tc.code)
				}
				numbers := digits.FindAllString(p.Question.Stem, -1)
				n := make([]int, len(numbers))
				for i, s := range numbers {
					n[i], _ = strconv.Atoi(s)
				}
				var expected int
				switch tc.kind {
				case "total":
					if len(n) != 2 {
						t.Fatal(p.Question.Stem)
					}
					expected = n[0] * n[1]
				case "missing":
					if len(n) != 5 {
						t.Fatal(p.Question.Stem)
					}
					expected = n[0]*n[1] - n[2] - n[3] - n[4]
				case "update":
					if len(n) != 3 {
						t.Fatal(p.Question.Stem)
					}
					if (n[0]*n[1]+n[2])%(n[0]+1) != 0 {
						t.Fatal("noninteger mean")
					}
					expected = (n[0]*n[1] + n[2]) / (n[0] + 1)
				}
				if expected < 0 || expected > 200 {
					t.Fatalf("invalid result %d", expected)
				}
				var key string
				for k := range p.Solution.CorrectAnswers {
					key = k
				}
				if key == "" || !Grade(p, map[string]string{key: fmt.Sprint(expected)}).IsCorrect {
					t.Fatalf("%s %s seed %d: got %v expected %d", tc.code, locale, seed, p.Solution.CorrectAnswers, expected)
				}
				if Grade(p, map[string]string{key: fmt.Sprint(expected + 1)}).IsCorrect || Grade(p, map[string]string{key: ""}).IsCorrect {
					t.Fatalf("wrong answer accepted %s", tc.code)
				}
				if p.Question.Diagram != nil || len(p.Question.Hints) == 0 || len(p.Solution.Steps) == 0 {
					t.Fatalf("incomplete or unsafe question %+v", p.Question)
				}
				if tc.kind != "missing" {
					want := "points"
					if locale == "id" {
						want = "poin"
					}
					if len(p.Question.Parts) != 1 || p.Question.Parts[0].Suffix != want {
						t.Fatalf("unit: %+v", p.Question.Parts)
					}
				}
			}
		}
	}
}
