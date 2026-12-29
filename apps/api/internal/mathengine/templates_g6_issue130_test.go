package mathengine

import (
	"reflect"
	"regexp"
	"strconv"
	"strings"
	"testing"
)

func TestIssue130PieSynthesis(t *testing.T) {
	number := regexp.MustCompile(`\d+`)
	for _, code := range []string{"g6_pie_remainder", "g6_pie_compare_totals", "g6_pie_table_synthesis"} {
		for _, locale := range []string{"en", "id"} {
			for seed := int64(1); seed <= 40; seed++ {
				p, ok := GenerateByCode(code, seed, locale)
				if !ok {
					t.Fatalf("missing %s", code)
				}
				p2, _ := GenerateByCode(code, seed, locale)
				if !reflect.DeepEqual(p, p2) {
					t.Fatalf("%s seed %d is not deterministic", code, seed)
				}
				if p.Question.Diagram == nil || p.Question.Diagram.Type != "pie_chart" {
					t.Fatalf("%s missing chart", code)
				}
				slices := p.Question.Diagram.Params["slices"].([]map[string]any)
				sum := 0
				for _, slice := range slices {
					pct := slice["pct"].(int)
					if pct <= 0 {
						t.Fatal("invalid sector")
					}
					sum += pct
				}
				if sum != 100 {
					t.Fatalf("sum = %d", sum)
				}
				nums := number.FindAllString(p.Question.Stem, -1)
				values := make([]int, len(nums))
				for i, n := range nums {
					values[i], _ = strconv.Atoi(n)
				}
				var expected int
				switch code {
				case "g6_pie_remainder":
					expected = values[0] / 4
					if slices[1]["valueLabel"] != "?" {
						t.Fatal("missing mystery label")
					}
				case "g6_pie_compare_totals":
					expected = values[1]/4 - values[0]/4
				case "g6_pie_table_synthesis":
					expected = values[0]/4 + values[1]
				}
				if expected <= 0 || p.Solution.CorrectAnswers["answer"] != strconv.Itoa(expected) {
					t.Fatalf("%s %s %d: expected %d got %v stem %s", code, locale, seed, expected, p.Solution.CorrectAnswers, p.Question.Stem)
				}
				if !Grade(p, map[string]string{"answer": strconv.Itoa(expected)}).IsCorrect || Grade(p, map[string]string{"answer": strconv.Itoa(expected + 1)}).IsCorrect {
					t.Fatalf("%s incorrect grading", code)
				}
				if len(p.Question.Parts) == 0 || p.Question.Parts[0].Suffix != map[string]string{"en": "students", "id": "siswa"}[locale] || len(p.Solution.Steps) == 0 || strings.TrimSpace(p.Question.Hints[0]) == "" {
					t.Fatalf("%s incomplete localized content", code)
				}
			}
		}
	}
	if 80/4 != 20 || 120/4 != 30 || 120/4-80/4 != 10 {
		t.Fatal("quarter comparison")
	}
}

func TestIssue130QuarterOfEightyAndOneTwenty(t *testing.T) {
	for _, locale := range []string{"en", "id"} {
		found := false
		for seed := int64(1); seed <= 1000; seed++ {
			p, ok := GenerateByCode("g6_pie_compare_totals", seed, locale)
			if !ok {
				t.Fatal("template missing")
			}
			nums := regexp.MustCompile(`\d+`).FindAllString(p.Question.Stem, -1)
			if len(nums) >= 2 && nums[0] == "80" && nums[1] == "120" {
				found = true
				if p.Solution.CorrectAnswers["answer"] != "10" || !Grade(p, map[string]string{"answer": "10"}).IsCorrect {
					t.Fatalf("bad quarter comparison: %+v", p.Solution)
				}
				break
			}
		}
		if !found {
			t.Fatalf("%s: no 80/120 example", locale)
		}
	}
}
