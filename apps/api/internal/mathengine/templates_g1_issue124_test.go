package mathengine

import (
	"encoding/json"
	"fmt"
	"regexp"
	"strconv"
	"strings"
	"testing"
)

var issue124PlusBlankEq = regexp.MustCompile(`(\d+)\s*\+\s*\?\s*=\s*(\d+)`)
var issue124MinusEq = regexp.MustCompile(`(\d+)\s*−\s*(\d+)\s*=\s*\?`)

var issue124Templates = []struct {
	template    string
	skill       string
	topic       string
	kind        string
	difficulty  int
	skillNameEN string
	skillNameID string
}{
	{template: "g1_number_bonds_compose_10", skill: "num-number-bonds-10", topic: "g1-numbers-10", kind: "compose", difficulty: 1, skillNameEN: "Number Bonds to 10", skillNameID: "Pasangan Bilangan 10"},
	{template: "g1_missing_part_10", skill: "num-missing-part-10", topic: "g1-numbers-10", kind: "missing", difficulty: 2, skillNameEN: "Missing Part within 10", skillNameID: "Bagian yang Hilang sampai 10"},
	{template: "g1_sub_within_10_take_away", skill: "num-sub-within-10", topic: "g1-add-sub", kind: "sub", difficulty: 1, skillNameEN: "Subtraction within 10", skillNameID: "Pengurangan sampai 10"},
	{template: "g1_fact_family_10", skill: "num-fact-family-10", topic: "g1-add-sub", kind: "fact", difficulty: 2, skillNameEN: "Addition & Subtraction Fact Families", skillNameID: "Keluarga Fakta Penjumlahan & Pengurangan"},
}

func parseIssue124Statement(t *testing.T, kind, stem, locale string) (int, int, int) {
	t.Helper()
	switch kind {
	case "compose":
		m := issue124PlusBlankEq.FindStringSubmatch(stem)
		if m == nil || m[2] != "10" {
			t.Fatalf("%s stem missing a + ? = 10 (%s): %q", kind, locale, stem)
		}
		have, _ := strconv.Atoi(m[1])
		return have, 10, 10 - have
	case "missing", "fact":
		m := issue124PlusBlankEq.FindStringSubmatch(stem)
		if m == nil {
			t.Fatalf("%s stem missing a + ? = whole (%s): %q", kind, locale, stem)
		}
		known, _ := strconv.Atoi(m[1])
		whole, _ := strconv.Atoi(m[2])
		if kind == "fact" && !strings.Contains(stem, "−") {
			t.Fatalf("fact stem missing a subtraction relation (%s): %q", locale, stem)
		}
		return known, whole, whole - known
	case "sub":
		m := issue124MinusEq.FindStringSubmatch(stem)
		if m == nil {
			t.Fatalf("sub stem missing total − away = ? (%s): %q", locale, stem)
		}
		total, _ := strconv.Atoi(m[1])
		away, _ := strconv.Atoi(m[2])
		return total, away, total - away
	default:
		t.Fatalf("unknown kind %q", kind)
		return 0, 0, 0
	}
}

func TestIssue124Grade1TemplatesMetadata(t *testing.T) {
	byCode := make(map[string]TemplateMeta)
	for _, meta := range Registry() {
		byCode[meta.Code] = meta
	}
	for _, tc := range issue124Templates {
		meta, ok := byCode[tc.template]
		if !ok {
			t.Fatalf("missing template %q", tc.template)
		}
		if meta.Grade != 1 || meta.SkillCode != tc.skill || meta.TopicCode != tc.topic {
			t.Fatalf("template %s metadata mismatch: grade=%d skill=%q topic=%q", tc.template, meta.Grade, meta.SkillCode, meta.TopicCode)
		}
		if meta.Difficulty != tc.difficulty || meta.Category != "CORE" || meta.InputType != InputSingleNumeric {
			t.Fatalf("template %s difficulty/category/input mismatch: %+v", tc.template, meta)
		}
		if meta.SkillName.EN != tc.skillNameEN || meta.SkillName.ID != tc.skillNameID {
			t.Fatalf("template %s skill name mismatch: %+v", tc.template, meta.SkillName)
		}
		if len(meta.Curricula) != 3 {
			t.Fatalf("template %s expected all three G1 tracks, got %v", tc.template, meta.Curricula)
		}
	}
	for code, skill := range map[string]string{
		"g1_add_within_20":     "num-add-within-20",
		"g1_sub_within_20":     "num-sub-within-20",
		"g1_missing_addend_20": "wp-missing-addend-20",
		"g1_number_bonds_10":   "num-add-within-20",
	} {
		meta, ok := byCode[code]
		if !ok || meta.SkillCode != skill {
			t.Fatalf("broader template %s (%q) must remain unchanged, got ok=%v meta=%+v", code, skill, ok, meta)
		}
	}
}

func TestIssue124TemplatesSeedsBilingualGradingUnitsAndSafety(t *testing.T) {
	for _, tc := range issue124Templates {
		tc := tc
		t.Run(tc.template, func(t *testing.T) {
			for seed := int64(1); seed <= 24; seed++ {
				en, okE := GenerateByCode(tc.template, seed, "en")
				id, okI := GenerateByCode(tc.template, seed, "id")
				if !okE || !okI {
					t.Fatalf("seed %d: GenerateByCode failed en=%v id=%v", seed, okE, okI)
				}
				if en.Question.SkillCode != tc.skill || id.Question.SkillCode != tc.skill {
					t.Fatalf("seed %d: skill mismatch en=%q id=%q", seed, en.Question.SkillCode, id.Question.SkillCode)
				}
				if !strings.Contains(en.Question.Stem, "?") || !strings.Contains(id.Question.Stem, "?") {
					t.Fatalf("seed %d: stem must contain an unknown '?' en=%q id=%q", seed, en.Question.Stem, id.Question.Stem)
				}
				enA, enB, enWant := parseIssue124Statement(t, tc.kind, en.Question.Stem, "en")
				idA, idB, idWant := parseIssue124Statement(t, tc.kind, id.Question.Stem, "id")
				if enA != idA || enB != idB || enWant != idWant {
					t.Fatalf("seed %d: EN/ID operands differ en=(%d,%d,%d) id=(%d,%d,%d)", seed, enA, enB, enWant, idA, idB, idWant)
				}
				if enA < 0 || enA > 10 || enB < 0 || enB > 10 || enWant < 0 || enWant > 10 {
					t.Fatalf("seed %d: operands out of bounds en=%d,%d want=%d", seed, enA, enB, enWant)
				}
				for _, localeProblem := range []struct {
					locale string
					p      GeneratedProblem
				}{{"en", en}, {"id", id}} {
					ans, err := strconv.Atoi(localeProblem.p.Solution.CorrectAnswers["answer"])
					if err != nil {
						t.Fatalf("seed %d %s: bad answer %q", seed, localeProblem.locale, localeProblem.p.Solution.CorrectAnswers["answer"])
					}
					if ans != enWant {
						t.Fatalf("seed %d %s: answer=%d want=%d stem=%q", seed, localeProblem.locale, ans, enWant, localeProblem.p.Question.Stem)
					}
					if !Grade(localeProblem.p, map[string]string{"answer": strconv.Itoa(ans)}).IsCorrect {
						t.Fatalf("seed %d %s: correct answer rejected", seed, localeProblem.locale)
					}
					for _, wrong := range []int{ans + 1, ans - 1, ans + 2, ans - 2} {
						if wrong < 0 || wrong > 10 || wrong == ans {
							continue
						}
						if Grade(localeProblem.p, map[string]string{"answer": strconv.Itoa(wrong)}).IsCorrect {
							t.Fatalf("seed %d %s: plausible wrong answer %d accepted for answer %d", seed, localeProblem.locale, wrong, ans)
						}
					}
					if Grade(localeProblem.p, map[string]string{"answer": ""}).IsCorrect {
						t.Fatalf("seed %d %s: blank answer accepted", seed, localeProblem.locale)
					}
					parts := localeProblem.p.Question.Parts
					if len(parts) != 1 || parts[0].Key != "answer" || parts[0].Suffix == "" {
						t.Fatalf("seed %d %s: missing unit suffix in parts %+v", seed, localeProblem.locale, parts)
					}
					if !issue124ExpectedSuffix(parts[0].Suffix, localeProblem.locale) {
						t.Fatalf("seed %d %s: unexpected unit suffix %q", seed, localeProblem.locale, parts[0].Suffix)
					}
					for _, hint := range localeProblem.p.Question.Hints {
						if strings.Contains(hint, fmt.Sprintf("= %d", ans)) || strings.Contains(hint, fmt.Sprintf("=%d", ans)) {
							t.Fatalf("seed %d %s: hint leaks answer %d: %q", seed, localeProblem.locale, ans, hint)
						}
					}
					if localeProblem.p.Question.Diagram != nil {
						if localeProblem.p.Question.Diagram.Type != "object_count" {
							t.Fatalf("seed %d %s: unexpected diagram type %q", seed, localeProblem.locale, localeProblem.p.Question.Diagram.Type)
						}
						if count, ok := localeProblem.p.Question.Diagram.Params["count"]; ok && fmt.Sprintf("%v", count) == strconv.Itoa(ans) {
							t.Fatalf("seed %d %s: diagram count leaks answer %d", seed, localeProblem.locale, ans)
						}
					}
					raw, err := json.Marshal(localeProblem.p.Question)
					if err != nil {
						t.Fatal(err)
					}
					for _, forbidden := range []string{"correctAnswers", "workedSolution", `"answer":`} {
						if strings.Contains(string(raw), forbidden) {
							t.Fatalf("seed %d %s: pre-answer payload leaked %q: %s", seed, localeProblem.locale, forbidden, raw)
						}
					}
				}
			}
		})
	}
}

func issue124ExpectedSuffix(suffix, locale string) bool {
	if locale == "en" {
		return map[string]bool{"stars": true, "rockets": true, "gems": true, "planets": true, "cubes": true}[suffix]
	}
	return map[string]bool{"bintang": true, "roket": true, "permata": true, "planet": true, "kubus": true}[suffix]
}

func TestIssue124CanonicalAcceptanceExamples(t *testing.T) {
	assertFound := func(t *testing.T, template, enNeedle, idNeedle, want string, wantStemEN, wantStemID string) {
		t.Helper()
		found := false
		for seed := int64(1); seed <= 2000; seed++ {
			en, okE := GenerateByCode(template, seed, "en")
			id, okI := GenerateByCode(template, seed, "id")
			if !okE || !okI {
				t.Fatalf("seed %d generate failed", seed)
			}
			if en.Solution.CorrectAnswers["answer"] != want || id.Solution.CorrectAnswers["answer"] != want {
				continue
			}
			if !strings.Contains(en.Question.Stem, enNeedle) || !strings.Contains(id.Question.Stem, idNeedle) {
				continue
			}
			if wantStemEN != "" && !strings.Contains(en.Question.Stem, wantStemEN) {
				continue
			}
			if wantStemID != "" && !strings.Contains(id.Question.Stem, wantStemID) {
				continue
			}
			found = true
			if strings.Contains(en.Question.Stem, want) {
				t.Fatalf("%s seed %d leaks answer %q in EN stem: %q", template, seed, want, en.Question.Stem)
			}
			if strings.Contains(id.Question.Stem, want) {
				t.Fatalf("%s seed %d leaks answer %q in ID stem: %q", template, seed, want, id.Question.Stem)
			}
			break
		}
		if !found {
			t.Fatalf("%s: could not find canonical example %q / %q -> %s", template, enNeedle, idNeedle, want)
		}
	}

	assertFound(t, "g1_number_bonds_compose_10", "7 + ? = 10", "7 + ? = 10", "3", "", "")
	foundStarSeed := false
	for seed := int64(1); seed <= 2000; seed++ {
		en, ok := GenerateByCode("g1_number_bonds_compose_10", seed, "en")
		if !ok {
			t.Fatal("generate failed")
		}
		if en.Solution.CorrectAnswers["answer"] == "3" && strings.Contains(en.Question.Stem, "7 stars") {
			id, _ := GenerateByCode("g1_number_bonds_compose_10", seed, "id")
			if strings.Contains(id.Question.Stem, "7 bintang") {
				foundStarSeed = true
				break
			}
		}
	}
	if !foundStarSeed {
		t.Fatal("expected a seed where 7 stars need 3 more to make 10 in both locales")
	}
	assertFound(t, "g1_sub_within_10_take_away", "8 − 3 = ?", "8 − 3 = ?", "5", "", "")
	foundLeftSeed := false
	for seed := int64(1); seed <= 2000; seed++ {
		en, ok := GenerateByCode("g1_sub_within_10_take_away", seed, "en")
		if !ok {
			t.Fatal("generate failed")
		}
		if en.Solution.CorrectAnswers["answer"] == "5" && strings.Contains(en.Question.Stem, "8 − 3 = ?") && strings.Contains(en.Question.Stem, "left") {
			id, _ := GenerateByCode("g1_sub_within_10_take_away", seed, "id")
			if strings.Contains(id.Question.Stem, "8 − 3 = ?") && strings.Contains(id.Question.Stem, "tersisa") {
				foundLeftSeed = true
				break
			}
		}
	}
	if !foundLeftSeed {
		t.Fatal("expected a seed where 8 − 3 shows 5 remaining in both locales")
	}
}

func TestIssue124BoundariesZeroAndTenCovered(t *testing.T) {
	for _, tc := range issue124Templates {
		tc := tc
		t.Run(tc.template, func(t *testing.T) {
			seen := map[int]bool{}
			seenOperand := map[int]bool{}
			for seed := int64(1); seed <= 1200; seed++ {
				for _, locale := range []string{"en", "id"} {
					p, ok := GenerateByCode(tc.template, seed, locale)
					if !ok {
						t.Fatalf("seed %d %s generate failed", seed, locale)
					}
					ans, err := strconv.Atoi(p.Solution.CorrectAnswers["answer"])
					if err != nil || ans < 0 || ans > 10 {
						t.Fatalf("seed %d %s answer out of bounds: %q", seed, locale, p.Solution.CorrectAnswers["answer"])
					}
					seen[ans] = true
					a, b, _ := parseIssue124Statement(t, tc.kind, p.Question.Stem, locale)
					seenOperand[a] = true
					seenOperand[b] = true
				}
			}
			if !seen[0] || !seen[10] {
				t.Fatalf("%s answers over fixed seeds must include 0 and 10, got %v", tc.template, seen)
			}
			if !seenOperand[0] || !seenOperand[10] {
				t.Fatalf("%s operands over fixed seeds must include 0 and 10, got %v", tc.template, seenOperand)
			}
		})
	}
}
