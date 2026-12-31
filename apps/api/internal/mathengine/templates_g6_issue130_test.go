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
	targetRe := regexp.MustCompile(`(?:category |chose |memilih |pemilih |kategori )([ABC])\b`)
	for _, code := range []string{"g6_pie_remainder", "g6_pie_compare_totals", "g6_pie_table_synthesis"} {
		seenSplits := map[[3]int]bool{}
		forms := map[string]int{}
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
				wantType := "pie_chart"
				if code == "g6_pie_table_synthesis" {
					wantType = "pie_with_table"
				}
				if p.Question.Diagram == nil || p.Question.Diagram.Type != wantType {
					t.Fatalf("%s missing chart", code)
				}
				if strings.Contains(p.Question.Stem, "|") {
					t.Fatalf("%s stem must not contain raw pipe table syntax: %s", code, p.Question.Stem)
				}
				slices := p.Question.Diagram.Params["slices"].([]map[string]any)
				sum := 0
				pctByLabel := map[string]int{}
				var split [3]int
				for i, slice := range slices {
					pct := slice["pct"].(int)
					if pct <= 0 {
						t.Fatal("invalid sector")
					}
					sum += pct
					pctByLabel[slice["label"].(string)] = pct
					if i < 3 {
						split[i] = pct
					}
				}
				seenSplits[split] = true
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
					mysteryIdx := -1
					mysteryCount := 0
					for i, slice := range slices {
						if slice["valueLabel"] == "?" {
							mysteryIdx = i
							mysteryCount++
						}
					}
					if mysteryCount != 1 {
						t.Fatalf("expected exactly 1 mystery label, got %d", mysteryCount)
					}
					pct := slices[mysteryIdx]["pct"].(int)
					expected = (values[0] * pct) / 100
				case "g6_pie_compare_totals":
					m := targetRe.FindStringSubmatch(p.Question.Stem)
					if len(m) != 2 {
						t.Fatalf("missing target label in stem: %s", p.Question.Stem)
					}
					pct := pctByLabel[m[1]]
					expected = (values[1]*pct)/100 - (values[0]*pct)/100
				case "g6_pie_table_synthesis":
					rows := p.Question.Diagram.Params["rows"].([][]string)
					if len(rows) != 3 || len(values) != 1 {
						t.Fatalf("%d table rows, numbers %v in the stem: %s", len(rows), values, p.Question.Stem)
					}
					both, best, ties := map[string]int{}, "", 0
					rowValues := map[string]bool{}
					for _, row := range rows {
						n, err := strconv.Atoi(row[1])
						if err != nil || rowValues[row[1]] || n == values[0] {
							t.Fatalf("unsuitable table %v for %d students", rows, values[0])
						}
						rowValues[row[1]] = true
						both[row[0]] = values[0]*pctByLabel[row[0]]/100 + n
						if both[row[0]] > both[best] {
							best = row[0]
						}
					}
					for _, n := range both {
						if n == both[best] {
							ties++
						}
					}
					if m := targetRe.FindStringSubmatch(p.Question.Stem); m != nil {
						expected = both[m[1]]
						if !strings.Contains(p.Question.Hints[0], map[string]string{"en": "row ", "id": "baris "}[locale]+m[1]) {
							t.Fatalf("the hint does not name the row: %s", p.Question.Hints[0])
						}
						forms["category"]++
					} else {
						expected = both[best]
						if ties != 1 {
							t.Fatalf("no single winner: %v", both)
						}
						forms["most popular"]++
					}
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
		if code == "g6_pie_table_synthesis" && (forms["category"] < 10 || forms["most popular"] < 10) {
			t.Fatalf("forms: %v", forms)
		}
		if len(seenSplits) < 4 {
			t.Fatalf("%s expected varied percentage splits, got %v", code, seenSplits)
		}
	}
	if 80/4 != 20 || 120/4 != 30 || 120/4-80/4 != 10 {
		t.Fatal("quarter comparison")
	}
}

// Stored questions of the first version keep the number in the text.
func TestPieAndTableKeepsStoredQuestions(t *testing.T) {
	old, ok := GenerateByCodeVersion("g6_pie_table_synthesis", 1, 792772, "en")
	if !ok || old.Question.Diagram.Type != "pie_chart" || old.Solution.CorrectAnswers["answer"] != "159" {
		t.Fatalf("version 1 changed: %+v", old)
	}
}

func TestIssue130QuarterOfEightyAndOneTwenty(t *testing.T) {
	targetRe := regexp.MustCompile(`(?:chose |memilih )([ABC])\b`)
	for _, locale := range []string{"en", "id"} {
		found := false
		for seed := int64(1); seed <= 5000; seed++ {
			p, ok := GenerateByCode("g6_pie_compare_totals", seed, locale)
			if !ok {
				t.Fatal("template missing")
			}
			nums := regexp.MustCompile(`\d+`).FindAllString(p.Question.Stem, -1)
			if len(nums) >= 2 && nums[0] == "80" && nums[1] == "120" {
				m := targetRe.FindStringSubmatch(p.Question.Stem)
				if len(m) != 2 {
					continue
				}
				slices := p.Question.Diagram.Params["slices"].([]map[string]any)
				pct := 0
				for _, s := range slices {
					if s["label"].(string) == m[1] {
						pct = s["pct"].(int)
					}
				}
				if pct != 25 {
					continue
				}
				found = true
				if p.Solution.CorrectAnswers["answer"] != "10" || !Grade(p, map[string]string{"answer": "10"}).IsCorrect {
					t.Fatalf("bad quarter comparison: %+v", p.Solution)
				}
				break
			}
		}
		if !found {
			t.Fatalf("%s: no 80/120 25%% example", locale)
		}
	}
}
