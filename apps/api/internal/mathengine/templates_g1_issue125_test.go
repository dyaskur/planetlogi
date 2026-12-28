package mathengine

import (
	"encoding/json"
	"fmt"
	"regexp"
	"strconv"
	"strings"
	"testing"
)

var issue125StoryEN = regexp.MustCompile(`(\d+)\s+(more|fewer)\s+★\s+than the (.+?) row`)
var issue125StoryID = regexp.MustCompile(`(\d+)\s+★\s+(lebih banyak|lebih sedikit)\s+daripada baris ([^.]+)\.`)

var issue125Templates = []struct {
	template    string
	skill       string
	topic       string
	kind        string
	difficulty  int
	inputType   InputType
	skillNameEN string
	skillNameID string
}{
	{template: "g1_pictograph_read", skill: "data-pictograph-read", topic: "g1-mul-div-graphs", kind: "total", difficulty: 2, inputType: InputSingleNumeric, skillNameEN: "Read Picture Graphs", skillNameID: "Membaca Grafik Gambar"},
	{template: "g1_pictograph_compare", skill: "data-pictograph-compare", topic: "g1-mul-div-graphs", kind: "compare", difficulty: 2, inputType: InputSingleNumeric, skillNameEN: "Compare Picture Graph Rows", skillNameID: "Membandingkan Baris Grafik Gambar"},
	{template: "g1_pictograph_most_least", skill: "data-pictograph-most-least", topic: "g1-mul-div-graphs", kind: "most_least", difficulty: 2, inputType: InputMCQ, skillNameEN: "Most & Least on Picture Graphs", skillNameID: "Terbanyak & Terkecil pada Grafik Gambar"},
	{template: "g1_pictograph_story", skill: "data-pictograph-story", topic: "g1-mul-div-graphs", kind: "story", difficulty: 2, inputType: InputSingleNumeric, skillNameEN: "Picture Graph Story Problems", skillNameID: "Soal Cerita Grafik Gambar"},
	{template: "g1_pictograph_tally", skill: "data-pictograph-tally", topic: "g1-mul-div-graphs", kind: "tally", difficulty: 2, inputType: InputMCQ, skillNameEN: "Tally Marks & Picture Graph Rows", skillNameID: "Tally dan Baris Grafik Gambar"},
}

type issue125Row struct {
	Label string
	Count int
	Tally bool
}

func issue125DiagramRows(t *testing.T, p GeneratedProblem) []issue125Row {
	t.Helper()
	if p.Question.Diagram == nil || p.Question.Diagram.Type != "pictograph" {
		t.Fatalf("expected pictograph diagram, got %+v", p.Question.Diagram)
	}
	if fmt.Sprintf("%v", p.Question.Diagram.Params["scale"]) != "1" {
		t.Fatalf("expected scale 1, got %v", p.Question.Diagram.Params["scale"])
	}
	if fmt.Sprintf("%v", p.Question.Diagram.Params["unit"]) != "★" {
		t.Fatalf("expected star unit, got %v", p.Question.Diagram.Params["unit"])
	}
	rawRows, ok := p.Question.Diagram.Params["rows"].([]map[string]any)
	if !ok || len(rawRows) == 0 {
		t.Fatalf("missing pictograph rows: %#v", p.Question.Diagram.Params["rows"])
	}
	rows := make([]issue125Row, 0, len(rawRows))
	for _, raw := range rawRows {
		label, _ := raw["label"].(string)
		count := 0
		switch v := raw["count"].(type) {
		case int:
			count = v
		case float64:
			count = int(v)
		default:
			t.Fatalf("row count has unexpected type %T", raw["count"])
		}
		tally, _ := raw["tally"].(bool)
		rows = append(rows, issue125Row{Label: label, Count: count, Tally: tally})
	}
	return rows
}

func issue125FindRow(rows []issue125Row, label string) (issue125Row, bool) {
	for _, row := range rows {
		if row.Label == label {
			return row, true
		}
	}
	return issue125Row{}, false
}

func issue125UniqueExtreme(rows []issue125Row, most bool) (issue125Row, bool) {
	best := rows[0]
	ties := 0
	for _, row := range rows[1:] {
		if (most && row.Count > best.Count) || (!most && row.Count < best.Count) {
			best = row
			ties = 0
		} else if row.Count == best.Count {
			ties++
		}
	}
	return best, ties == 0
}

func issue125ExpectedAnswer(t *testing.T, tc struct {
	template    string
	skill       string
	topic       string
	kind        string
	difficulty  int
	inputType   InputType
	skillNameEN string
	skillNameID string
}, p GeneratedProblem, locale string) (string, []issue125Row) {
	t.Helper()
	rows := issue125DiagramRows(t, p)
	switch tc.kind {
	case "total":
		if len(rows) < 2 || len(rows) > 3 {
			t.Fatalf("total rows=%d, want 2 or 3", len(rows))
		}
		total := 0
		positive := 0
		for _, row := range rows {
			if row.Count < 0 || row.Count > 5 {
				t.Fatalf("total row count out of bounds: %d", row.Count)
			}
			total += row.Count
			if row.Count > 0 {
				positive++
			}
		}
		if positive < 2 {
			t.Fatalf("total must have at least two non-zero rows: %+v", rows)
		}
		return strconv.Itoa(total), rows
	case "compare":
		if len(rows) != 2 {
			t.Fatalf("compare rows=%d, want 2", len(rows))
		}
		diff := rows[0].Count - rows[1].Count
		if diff < 0 {
			diff = -diff
		}
		return strconv.Itoa(diff), rows
	case "most_least":
		if len(rows) != 3 {
			t.Fatalf("most/least rows=%d, want 3", len(rows))
		}
		most := strings.Contains(p.Question.Stem, "most") || strings.Contains(p.Question.Stem, "terbanyak")
		least := strings.Contains(p.Question.Stem, "least") || strings.Contains(p.Question.Stem, "paling sedikit")
		if most == least {
			t.Fatalf("ambiguous most/least stem: %q", p.Question.Stem)
		}
		winner, unique := issue125UniqueExtreme(rows, most)
		if !unique {
			t.Fatalf("ambiguous winner for %q: %+v", p.Question.Stem, rows)
		}
		key := strings.TrimSpace(p.Solution.CorrectAnswers["choice"])
		var label string
		for _, opt := range p.Question.Options {
			if opt.Key == key {
				label = opt.Label
			}
		}
		if label == "" {
			t.Fatalf("correct choice key %q missing from options %+v", key, p.Question.Options)
		}
		if label != winner.Label {
			t.Fatalf("choice label %q != unique winner %q (%+v)", label, winner.Label, rows)
		}
		return key, rows
	case "story":
		if len(rows) != 2 {
			t.Fatalf("story rows=%d, want 2", len(rows))
		}
		var extra int
		var op, label string
		if locale == "en" {
			m := issue125StoryEN.FindStringSubmatch(p.Question.Stem)
			if m == nil {
				t.Fatalf("story EN stem missing story pattern: %q", p.Question.Stem)
			}
			extra, _ = strconv.Atoi(m[1])
			op, label = m[2], m[3]
		} else {
			m := issue125StoryID.FindStringSubmatch(p.Question.Stem)
			if m == nil {
				t.Fatalf("story ID stem missing story pattern: %q", p.Question.Stem)
			}
			extra, _ = strconv.Atoi(m[1])
			op, label = m[2], m[3]
		}
		row, ok := issue125FindRow(rows, label)
		if !ok {
			t.Fatalf("story references missing row %q in %+v", label, rows)
		}
		add := op == "more" || op == "lebih banyak"
		if add {
			return strconv.Itoa(row.Count + extra), rows
		}
		if row.Count < extra {
			t.Fatalf("story subtraction underflow: row=%d extra=%d", row.Count, extra)
		}
		return strconv.Itoa(row.Count - extra), rows
	case "tally":
		if len(rows) != 4 {
			t.Fatalf("tally rows=%d, want 4", len(rows))
		}
		tallyCount := -1
		categories := make([]issue125Row, 0, 3)
		for _, row := range rows {
			if row.Tally {
				if tallyCount >= 0 {
					t.Fatalf("multiple tally rows: %+v", rows)
				}
				tallyCount = row.Count
			} else {
				categories = append(categories, row)
			}
		}
		if tallyCount < 0 || len(categories) != 3 {
			t.Fatalf("invalid tally diagram: %+v", rows)
		}
		seenCounts := map[int]bool{}
		var matches []issue125Row
		for _, row := range categories {
			if seenCounts[row.Count] {
				t.Fatalf("tally category counts must be distinct: %+v", categories)
			}
			seenCounts[row.Count] = true
			if row.Count == tallyCount {
				matches = append(matches, row)
			}
		}
		if len(matches) != 1 {
			t.Fatalf("tally count %d matched %d rows: %+v", tallyCount, len(matches), categories)
		}
		key := strings.TrimSpace(p.Solution.CorrectAnswers["choice"])
		var label string
		for _, opt := range p.Question.Options {
			if opt.Key == key {
				label = opt.Label
			}
		}
		if label != matches[0].Label {
			t.Fatalf("tally choice label %q != matching row %q", label, matches[0].Label)
		}
		return key, rows
	default:
		t.Fatalf("unknown kind %q", tc.kind)
		return "", nil
	}
}

func TestIssue125Grade1PictureGraphTemplatesMetadata(t *testing.T) {
	byCode := make(map[string]TemplateMeta)
	for _, meta := range Registry() {
		byCode[meta.Code] = meta
	}
	for _, tc := range issue125Templates {
		meta, ok := byCode[tc.template]
		if !ok {
			t.Fatalf("missing template %q", tc.template)
		}
		if meta.Grade != 1 || meta.SkillCode != tc.skill || meta.TopicCode != tc.topic {
			t.Fatalf("template %s metadata mismatch: grade=%d skill=%q topic=%q", tc.template, meta.Grade, meta.SkillCode, meta.TopicCode)
		}
		if meta.Difficulty != tc.difficulty || meta.Category != "CORE" || meta.InputType != tc.inputType {
			t.Fatalf("template %s difficulty/category/input mismatch: %+v", tc.template, meta)
		}
		if meta.SkillName.EN != tc.skillNameEN || meta.SkillName.ID != tc.skillNameID {
			t.Fatalf("template %s skill name mismatch: %+v", tc.template, meta.SkillName)
		}
		if len(meta.Curricula) != 3 {
			t.Fatalf("template %s expected all three G1 tracks, got %v", tc.template, meta.Curricula)
		}
	}
	if got := CurrentTemplateVersion("g1_pictograph_read"); got != 2 {
		t.Fatalf("g1_pictograph_read version=%d, want 2", got)
	}
	if byCode["g1_pictograph_read"].LegacyGenerate == nil {
		t.Fatal("g1_pictograph_read must keep LegacyGenerate for existing student history")
	}
}

func TestIssue125TemplatesSeedsBilingualGradingUnitsAndSafety(t *testing.T) {
	for _, tc := range issue125Templates {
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
				if en.Question.InputType != tc.inputType || id.Question.InputType != tc.inputType {
					t.Fatalf("seed %d: input type mismatch en=%q id=%q", seed, en.Question.InputType, id.Question.InputType)
				}
				if !strings.Contains(en.Question.Stem, "?") || !strings.Contains(id.Question.Stem, "?") {
					t.Fatalf("seed %d: stem must contain '?' en=%q id=%q", seed, en.Question.Stem, id.Question.Stem)
				}
				if len(en.Question.Hints) == 0 || len(id.Question.Hints) == 0 {
					t.Fatalf("seed %d: missing hints", seed)
				}
				enWant, enRows := issue125ExpectedAnswer(t, tc, en, "en")
				idWant, idRows := issue125ExpectedAnswer(t, tc, id, "id")
				if enWant != idWant {
					t.Fatalf("seed %d: EN/ID expected answers differ en=%q id=%q", seed, enWant, idWant)
				}
				if len(enRows) != len(idRows) {
					t.Fatalf("seed %d: EN/ID row counts differ", seed)
				}
				for i := range enRows {
					if enRows[i].Count != idRows[i].Count || enRows[i].Tally != idRows[i].Tally {
						t.Fatalf("seed %d: EN/ID row %d differs: %+v vs %+v", seed, i, enRows[i], idRows[i])
					}
				}
				for _, lp := range []struct {
					locale string
					p      GeneratedProblem
					want   string
				}{{"en", en, enWant}, {"id", id, idWant}} {
					if tc.inputType == InputSingleNumeric {
						if got := lp.p.Solution.CorrectAnswers["answer"]; got != lp.want {
							t.Fatalf("seed %d %s: answer=%q want=%q", seed, lp.locale, got, lp.want)
						}
						if !Grade(lp.p, lp.p.Solution.CorrectAnswers).IsCorrect {
							t.Fatalf("seed %d %s: correct answer rejected", seed, lp.locale)
						}
						ans, err := strconv.Atoi(lp.want)
						if err != nil {
							t.Fatalf("seed %d %s: non-numeric answer %q", seed, lp.locale, lp.want)
						}
						if ans < 0 || ans > 15 {
							t.Fatalf("seed %d %s: answer out of bounds %d", seed, lp.locale, ans)
						}
						for _, wrong := range []int{ans + 1, ans - 1, ans + 2, ans - 2} {
							if wrong < 0 || wrong > 15 || wrong == ans {
								continue
							}
							if Grade(lp.p, map[string]string{"answer": strconv.Itoa(wrong)}).IsCorrect {
								t.Fatalf("seed %d %s: plausible wrong answer %d accepted for %d", seed, lp.locale, wrong, ans)
							}
						}
						if Grade(lp.p, map[string]string{"answer": ""}).IsCorrect {
							t.Fatalf("seed %d %s: blank answer accepted", seed, lp.locale)
						}
						parts := lp.p.Question.Parts
						if len(parts) != 1 || parts[0].Key != "answer" || parts[0].Suffix == "" {
							t.Fatalf("seed %d %s: missing unit suffix in parts %+v", seed, lp.locale, parts)
						}
						if !issue125ExpectedSuffix(tc.kind, parts[0].Suffix, lp.locale) {
							t.Fatalf("seed %d %s: unexpected unit suffix %q", seed, lp.locale, parts[0].Suffix)
						}
						for _, hint := range lp.p.Question.Hints {
							if strings.Contains(hint, fmt.Sprintf("= %d", ans)) || strings.Contains(hint, fmt.Sprintf("=%d", ans)) {
								t.Fatalf("seed %d %s: hint leaks answer %d: %q", seed, lp.locale, ans, hint)
							}
						}
						if tc.kind != "compare" {
							for _, row := range issue125DiagramRows(t, lp.p) {
								if row.Count == ans {
									t.Fatalf("seed %d %s: diagram row count leaks answer %d: %+v", seed, lp.locale, ans, row)
								}
							}
						}
					} else {
						key := strings.TrimSpace(lp.p.Solution.CorrectAnswers["choice"])
						if key != lp.want {
							t.Fatalf("seed %d %s: choice=%q want=%q", seed, lp.locale, key, lp.want)
						}
						if !Grade(lp.p, lp.p.Solution.CorrectAnswers).IsCorrect {
							t.Fatalf("seed %d %s: correct choice rejected", seed, lp.locale)
						}
						if len(lp.p.Question.Options) != 3 {
							t.Fatalf("seed %d %s: options=%d want 3", seed, lp.locale, len(lp.p.Question.Options))
						}
						seenLabels := map[string]bool{}
						for _, opt := range lp.p.Question.Options {
							if seenLabels[opt.Label] {
								t.Fatalf("seed %d %s: duplicate option label %q", seed, lp.locale, opt.Label)
							}
							seenLabels[opt.Label] = true
							if opt.Key != key && Grade(lp.p, map[string]string{"choice": opt.Key}).IsCorrect {
								t.Fatalf("seed %d %s: wrong choice %q accepted", seed, lp.locale, opt.Key)
							}
						}
						if Grade(lp.p, map[string]string{"choice": ""}).IsCorrect {
							t.Fatalf("seed %d %s: blank choice accepted", seed, lp.locale)
						}
					}
					raw, err := json.Marshal(lp.p.Question)
					if err != nil {
						t.Fatal(err)
					}
					for _, forbidden := range []string{"correctAnswers", "workedSolution", `"answer":`, `"choice":`} {
						if strings.Contains(string(raw), forbidden) {
							t.Fatalf("seed %d %s: pre-answer payload leaked %q: %s", seed, lp.locale, forbidden, raw)
						}
					}
					if lp.p.Question.Diagram != nil {
						for key := range lp.p.Question.Diagram.Params {
							lower := strings.ToLower(key)
							if strings.Contains(lower, "answer") || strings.Contains(lower, "solution") || strings.Contains(lower, "correct") {
								t.Fatalf("seed %d %s: diagram param %q leaks answer metadata", seed, lp.locale, key)
							}
						}
					}
				}
			}
		})
	}
}

func issue125ExpectedSuffix(kind, suffix, locale string) bool {
	if kind == "total" {
		if locale == "en" {
			return suffix == "badges"
		}
		return suffix == "lencana"
	}
	if locale == "en" {
		return suffix == "stars"
	}
	return suffix == "bintang"
}

func TestIssue125CanonicalFiveAndThreeRowsAndEdgeCases(t *testing.T) {
	foundTotal53 := false
	foundCompare53 := false
	foundTotalZero := false
	foundTotalTie := false
	foundCompareTie := false
	foundCompareZero := false
	foundMostLeastTie := false
	foundMostLeastZero := false
	foundStoryZero := false
	foundTallyZero := false

	for seed := int64(1); seed <= 2500; seed++ {
		total, ok := GenerateByCode("g1_pictograph_read", seed, "en")
		if !ok {
			t.Fatal("total generate failed")
		}
		totalRows := issue125DiagramRows(t, total)
		counts := map[int]int{}
		hasZero := false
		hasTie := false
		for _, row := range totalRows {
			counts[row.Count]++
			if row.Count == 0 {
				hasZero = true
			}
			if counts[row.Count] > 1 {
				hasTie = true
			}
		}
		if counts[5] > 0 && counts[3] > 0 && total.Solution.CorrectAnswers["answer"] == "8" {
			foundTotal53 = true
		}
		if hasZero {
			foundTotalZero = true
		}
		if hasTie {
			foundTotalTie = true
		}

		compare, ok := GenerateByCode("g1_pictograph_compare", seed, "en")
		if !ok {
			t.Fatal("compare generate failed")
		}
		compareRows := issue125DiagramRows(t, compare)
		if compareRows[0].Count == 5 && compareRows[1].Count == 3 && compare.Solution.CorrectAnswers["answer"] == "2" {
			foundCompare53 = true
		}
		if compareRows[0].Count == compareRows[1].Count && compare.Solution.CorrectAnswers["answer"] == "0" {
			foundCompareTie = true
		}
		if compareRows[0].Count == 0 || compareRows[1].Count == 0 {
			foundCompareZero = true
		}

		mostLeast, ok := GenerateByCode("g1_pictograph_most_least", seed, "en")
		if !ok {
			t.Fatal("most/least generate failed")
		}
		mlRows := issue125DiagramRows(t, mostLeast)
		mlCounts := map[int]int{}
		mlZero := false
		for _, row := range mlRows {
			mlCounts[row.Count]++
			if row.Count == 0 {
				mlZero = true
			}
		}
		if mlZero {
			foundMostLeastZero = true
		}
		mlHasTie := false
		for _, n := range mlCounts {
			if n > 1 {
				mlHasTie = true
			}
		}
		if mlHasTie {
			foundMostLeastTie = true
			// The asked extreme must still be unique even when the other rows tie.
			most := strings.Contains(mostLeast.Question.Stem, "most")
			if _, unique := issue125UniqueExtreme(mlRows, most); !unique {
				t.Fatalf("seed %d: ambiguous asked winner with tie rows %+v stem=%q", seed, mlRows, mostLeast.Question.Stem)
			}
		}

		story, ok := GenerateByCode("g1_pictograph_story", seed, "en")
		if !ok {
			t.Fatal("story generate failed")
		}
		for _, row := range issue125DiagramRows(t, story) {
			if row.Count == 0 {
				foundStoryZero = true
			}
		}

		tally, ok := GenerateByCode("g1_pictograph_tally", seed, "en")
		if !ok {
			t.Fatal("tally generate failed")
		}
		for _, row := range issue125DiagramRows(t, tally) {
			if row.Tally && row.Count == 0 {
				foundTallyZero = true
			}
		}
	}

	if !foundTotal53 {
		t.Fatal("total objective never produced rows of 5 and 3 stars totalling 8")
	}
	if !foundCompare53 {
		t.Fatal("compare objective never produced rows of 5 and 3 stars with difference 2")
	}
	if !foundTotalZero || !foundTotalTie {
		t.Fatalf("total objective must cover zero (%v) and ties (%v)", foundTotalZero, foundTotalTie)
	}
	if !foundCompareTie || !foundCompareZero {
		t.Fatalf("compare objective must cover ties (%v) and zero (%v)", foundCompareTie, foundCompareZero)
	}
	if !foundMostLeastTie || !foundMostLeastZero {
		t.Fatalf("most/least objective must cover ties (%v) and zero (%v)", foundMostLeastTie, foundMostLeastZero)
	}
	if !foundStoryZero {
		t.Fatal("story objective must cover a zero row")
	}
	if !foundTallyZero {
		t.Fatal("tally objective must cover a zero tally row")
	}
}

func TestIssue125LegacyPictographReadPreserved(t *testing.T) {
	for seed := int64(1); seed <= 20; seed++ {
		legacy, ok := GenerateByCodeVersion("g1_pictograph_read", 1, seed, "en")
		if !ok {
			t.Fatalf("seed %d legacy generate failed", seed)
		}
		rows := issue125DiagramRows(t, legacy)
		if len(rows) != 3 {
			t.Fatalf("seed %d legacy rows=%d want 3", seed, len(rows))
		}
		for _, row := range rows {
			if row.Count < 2 || row.Count > 6 {
				t.Fatalf("seed %d legacy row count %d outside 2..6", seed, row.Count)
			}
		}
	}
}
