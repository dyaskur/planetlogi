package mathengine

import (
	"encoding/json"
	"fmt"
	"regexp"
	"strconv"
	"strings"
	"testing"
)

var issue126TotalEN = regexp.MustCompile(`The two rows show (\d+) [a-z]+ altogether`)
var issue126TotalID = regexp.MustCompile(`Kedua baris menunjukkan (\d+) [a-z]+ seluruhnya`)

var issue126Templates = []struct {
	template    string
	skill       string
	kind        string
	difficulty  int
	skillNameEN string
	skillNameID string
}{
	{template: "g2_scaled_pictograph", skill: "data-pictograph-scaled", kind: "total", difficulty: 3, skillNameEN: "Scaled Picture Graphs", skillNameID: "Grafik Gambar Berskala"},
	{template: "g2_scaled_pictograph_key", skill: "data-pictograph-scaled-key", kind: "key", difficulty: 2, skillNameEN: "Decode a Symbol Key", skillNameID: "Membaca Kunci Simbol"},
	{template: "g2_scaled_pictograph_compare", skill: "data-pictograph-scaled-compare", kind: "compare", difficulty: 3, skillNameEN: "Compare Scaled Picture Graph Rows", skillNameID: "Membandingkan Baris Grafik Gambar Berskala"},
	{template: "g2_scaled_pictograph_missing", skill: "data-pictograph-scaled-missing", kind: "missing", difficulty: 3, skillNameEN: "Missing Symbol Count on Picture Graphs", skillNameID: "Jumlah Simbol yang Hilang pada Grafik Gambar"},
}

type issue126Row struct {
	Label   string
	Count   int
	Missing bool
}

type issue126Diagram struct {
	Scale int
	Unit  string
	Rows  []issue126Row
}

func issue126Int(v any) (int, bool) {
	switch n := v.(type) {
	case int:
		return n, true
	case int64:
		return int(n), true
	case float64:
		if n != float64(int(n)) {
			return 0, false
		}
		return int(n), true
	default:
		return 0, false
	}
}

func issue126ParseDiagram(t *testing.T, p GeneratedProblem) issue126Diagram {
	t.Helper()
	if p.Question.Diagram == nil || p.Question.Diagram.Type != "pictograph" {
		t.Fatalf("expected pictograph diagram, got %+v", p.Question.Diagram)
	}
	params := p.Question.Diagram.Params
	scale, ok := issue126Int(params["scale"])
	if !ok || scale < 2 {
		t.Fatalf("invalid scale %v", params["scale"])
	}
	unit, _ := params["unit"].(string)
	if strings.TrimSpace(unit) == "" {
		t.Fatalf("missing unit in diagram params %+v", params)
	}
	rawRows, ok := params["rows"].([]map[string]any)
	if !ok || len(rawRows) == 0 {
		t.Fatalf("missing pictograph rows: %#v", params["rows"])
	}
	rows := make([]issue126Row, 0, len(rawRows))
	for _, raw := range rawRows {
		label, _ := raw["label"].(string)
		if strings.TrimSpace(label) == "" {
			t.Fatalf("row missing label: %+v", raw)
		}
		count, ok := issue126Int(raw["count"])
		if !ok {
			t.Fatalf("row count is not an integer: %#v", raw["count"])
		}
		missing, _ := raw["missing"].(bool)
		rows = append(rows, issue126Row{Label: label, Count: count, Missing: missing})
	}
	return issue126Diagram{Scale: scale, Unit: unit, Rows: rows}
}

func issue126ExpectedSuffix(unit, locale string) string {
	switch unit {
	case "🐚":
		if locale == "en" {
			return "shells"
		}
		return "kerang"
	case "★":
		if locale == "en" {
			return "stars"
		}
		return "bintang"
	case "💎":
		if locale == "en" {
			return "gems"
		}
		return "permata"
	default:
		return ""
	}
}

func issue126ExpectedAnswer(t *testing.T, kind string, p GeneratedProblem, locale string) (int, issue126Diagram) {
	t.Helper()
	d := issue126ParseDiagram(t, p)
	switch kind {
	case "key":
		if len(d.Rows) != 1 || d.Rows[0].Missing {
			t.Fatalf("key diagram rows=%+v, want one visible row", d.Rows)
		}
		icons := d.Rows[0].Count
		if icons < 2 || icons > 6 {
			t.Fatalf("key icon count out of bounds: %d", icons)
		}
		ans := icons * d.Scale
		if ans == icons || ans == d.Scale {
			t.Fatalf("key answer %d collides with visible diagram values", ans)
		}
		return ans, d
	case "total":
		if len(d.Rows) != 2 {
			t.Fatalf("total rows=%d, want 2", len(d.Rows))
		}
		sum := 0
		for _, row := range d.Rows {
			if row.Missing || row.Count < 2 || row.Count > 5 {
				t.Fatalf("total row out of bounds: %+v", row)
			}
			sum += row.Count
		}
		ans := sum * d.Scale
		for _, row := range d.Rows {
			if ans == row.Count || ans == d.Scale {
				t.Fatalf("total answer %d collides with visible diagram values", ans)
			}
		}
		return ans, d
	case "compare":
		if len(d.Rows) != 2 {
			t.Fatalf("compare rows=%d, want 2", len(d.Rows))
		}
		if d.Rows[0].Count == d.Rows[1].Count {
			t.Fatalf("compare rows must differ: %+v", d.Rows)
		}
		diff := d.Rows[0].Count - d.Rows[1].Count
		if diff < 0 {
			diff = -diff
		}
		ans := diff * d.Scale
		for _, row := range d.Rows {
			if ans == row.Count {
				t.Fatalf("compare answer %d collides with visible row count: %+v scale=%d", ans, d.Rows, d.Scale)
			}
		}
		return ans, d
	case "missing":
		if len(d.Rows) != 2 {
			t.Fatalf("missing rows=%d, want 2", len(d.Rows))
		}
		known, missingRow := d.Rows[0], d.Rows[1]
		if known.Missing || !missingRow.Missing {
			t.Fatalf("missing diagram must have known then missing row: %+v", d.Rows)
		}
		if missingRow.Count != 0 {
			t.Fatalf("missing row must not carry a count, got %d", missingRow.Count)
		}
		var total int
		var m []string
		if locale == "en" {
			m = issue126TotalEN.FindStringSubmatch(p.Question.Stem)
		} else {
			m = issue126TotalID.FindStringSubmatch(p.Question.Stem)
		}
		if m == nil {
			t.Fatalf("missing stem lacks total value: %q", p.Question.Stem)
		}
		total, _ = strconv.Atoi(m[1])
		if total%d.Scale != 0 {
			t.Fatalf("total %d is not divisible by scale %d (fractional icons)", total, d.Scale)
		}
		totalSymbols := total / d.Scale
		ans := totalSymbols - known.Count
		if ans < 2 || ans > 5 {
			t.Fatalf("missing answer out of bounds: %d", ans)
		}
		if ans == known.Count || ans == d.Scale {
			t.Fatalf("missing answer %d collides with visible diagram values", ans)
		}
		return ans, d
	default:
		t.Fatalf("unknown kind %q", kind)
		return 0, issue126Diagram{}
	}
}

func TestIssue126Grade2ScaledPictographMetadata(t *testing.T) {
	byCode := make(map[string]TemplateMeta)
	for _, meta := range Registry() {
		byCode[meta.Code] = meta
	}
	for _, tc := range issue126Templates {
		meta, ok := byCode[tc.template]
		if !ok {
			t.Fatalf("missing template %q", tc.template)
		}
		if meta.Grade != 2 || meta.SkillCode != tc.skill || meta.TopicCode != "g2-shapes-graphs" {
			t.Fatalf("template %s metadata mismatch: grade=%d skill=%q topic=%q", tc.template, meta.Grade, meta.SkillCode, meta.TopicCode)
		}
		if meta.Difficulty != tc.difficulty || meta.Category != "CORE" || meta.InputType != InputSingleNumeric {
			t.Fatalf("template %s difficulty/category/input mismatch: %+v", tc.template, meta)
		}
		if meta.SkillName.EN != tc.skillNameEN || meta.SkillName.ID != tc.skillNameID {
			t.Fatalf("template %s skill name mismatch: %+v", tc.template, meta.SkillName)
		}
		if len(meta.Curricula) != 2 || meta.Curricula[0] != "SINGAPORE_MOE" || meta.Curricula[1] != "KURIKULUM_MERDEKA" {
			t.Fatalf("template %s curricula mismatch: %v", tc.template, meta.Curricula)
		}
	}
	if got := CurrentTemplateVersion("g2_scaled_pictograph"); got != 2 {
		t.Fatalf("g2_scaled_pictograph version=%d, want 2", got)
	}
	if byCode["g2_scaled_pictograph"].LegacyGenerate == nil {
		t.Fatal("g2_scaled_pictograph must keep LegacyGenerate for existing student history")
	}
	if meta, ok := byCode["g2_bar_model_part_whole"]; !ok || meta.SkillCode != "wp-bar-model-part-whole" {
		t.Fatalf("broader wp-bar-model-part-whole template must remain unchanged, got ok=%v meta=%+v", ok, meta)
	}
}

func TestIssue126TemplatesSeedsBilingualGradingUnitsAndSafety(t *testing.T) {
	for _, tc := range issue126Templates {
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
				if en.Question.InputType != InputSingleNumeric || id.Question.InputType != InputSingleNumeric {
					t.Fatalf("seed %d: input type mismatch en=%q id=%q", seed, en.Question.InputType, id.Question.InputType)
				}
				if !strings.Contains(en.Question.Stem, "?") || !strings.Contains(id.Question.Stem, "?") {
					t.Fatalf("seed %d: stem must contain '?' en=%q id=%q", seed, en.Question.Stem, id.Question.Stem)
				}
				if len(en.Question.Hints) == 0 || len(id.Question.Hints) == 0 {
					t.Fatalf("seed %d: missing hints", seed)
				}
				enWant, enDiag := issue126ExpectedAnswer(t, tc.kind, en, "en")
				idWant, idDiag := issue126ExpectedAnswer(t, tc.kind, id, "id")
				if enWant != idWant {
					t.Fatalf("seed %d: EN/ID expected answers differ en=%d id=%d", seed, enWant, idWant)
				}
				if enDiag.Scale != idDiag.Scale || enDiag.Unit != idDiag.Unit || len(enDiag.Rows) != len(idDiag.Rows) {
					t.Fatalf("seed %d: EN/ID diagram structure differs: %+v vs %+v", seed, enDiag, idDiag)
				}
				for i := range enDiag.Rows {
					if enDiag.Rows[i].Count != idDiag.Rows[i].Count || enDiag.Rows[i].Missing != idDiag.Rows[i].Missing {
						t.Fatalf("seed %d: EN/ID row %d differs: %+v vs %+v", seed, i, enDiag.Rows[i], idDiag.Rows[i])
					}
				}
				for _, lp := range []struct {
					locale string
					p      GeneratedProblem
					want   int
					diag   issue126Diagram
				}{{"en", en, enWant, enDiag}, {"id", id, idWant, idDiag}} {
					wantStr := strconv.Itoa(lp.want)
					if got := lp.p.Solution.CorrectAnswers["answer"]; got != wantStr {
						t.Fatalf("seed %d %s: answer=%q want=%q", seed, lp.locale, got, wantStr)
					}
					if !Grade(lp.p, lp.p.Solution.CorrectAnswers).IsCorrect {
						t.Fatalf("seed %d %s: correct answer rejected", seed, lp.locale)
					}
					if lp.want < 0 || lp.want > 120 {
						t.Fatalf("seed %d %s: answer out of bounds %d", seed, lp.locale, lp.want)
					}
					for _, wrong := range []int{lp.want + 1, lp.want - 1, lp.want + 2, lp.want - 2} {
						if wrong < 0 || wrong > 120 || wrong == lp.want {
							continue
						}
						if Grade(lp.p, map[string]string{"answer": strconv.Itoa(wrong)}).IsCorrect {
							t.Fatalf("seed %d %s: plausible wrong answer %d accepted for %d", seed, lp.locale, wrong, lp.want)
						}
					}
					if Grade(lp.p, map[string]string{"answer": ""}).IsCorrect {
						t.Fatalf("seed %d %s: blank answer accepted", seed, lp.locale)
					}
					parts := lp.p.Question.Parts
					if len(parts) != 1 || parts[0].Key != "answer" || parts[0].Suffix == "" {
						t.Fatalf("seed %d %s: missing unit suffix in parts %+v", seed, lp.locale, parts)
					}
					wantSuffix := issue126ExpectedSuffix(lp.diag.Unit, lp.locale)
					if tc.kind == "missing" {
						if lp.locale == "en" {
							wantSuffix = "icons"
						} else {
							wantSuffix = "ikon"
						}
					}
					if parts[0].Suffix != wantSuffix {
						t.Fatalf("seed %d %s: suffix=%q want=%q", seed, lp.locale, parts[0].Suffix, wantSuffix)
					}
					for _, hint := range lp.p.Question.Hints {
						if strings.Contains(hint, fmt.Sprintf("= %d", lp.want)) || strings.Contains(hint, fmt.Sprintf("=%d", lp.want)) {
							t.Fatalf("seed %d %s: hint leaks answer %d: %q", seed, lp.locale, lp.want, hint)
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

func TestIssue126CanonicalExamplesAndNoFractionalIcons(t *testing.T) {
	foundKey := false
	foundTotal := false
	foundCompare := false
	foundMissing := false
	for seed := int64(1); seed <= 3000; seed++ {
		key, ok := GenerateByCode("g2_scaled_pictograph_key", seed, "en")
		if !ok {
			t.Fatal("key generate failed")
		}
		kd := issue126ParseDiagram(t, key)
		if kd.Scale == 2 && kd.Unit == "🐚" && len(kd.Rows) == 1 && kd.Rows[0].Count == 4 && key.Solution.CorrectAnswers["answer"] == "8" {
			id, _ := GenerateByCode("g2_scaled_pictograph_key", seed, "id")
			if strings.Contains(key.Question.Stem, "4 🐚") && strings.Contains(key.Question.Stem, "2 shells") &&
				strings.Contains(id.Question.Stem, "4 🐚") && strings.Contains(id.Question.Stem, "2 kerang") &&
				!strings.Contains(key.Question.Stem, "8") && !strings.Contains(id.Question.Stem, "8") {
				foundKey = true
			}
		}

		total, ok := GenerateByCode("g2_scaled_pictograph", seed, "en")
		if !ok {
			t.Fatal("total generate failed")
		}
		td := issue126ParseDiagram(t, total)
		if td.Scale == 2 && td.Unit == "🐚" && len(td.Rows) == 2 &&
			((td.Rows[0].Count == 4 && td.Rows[1].Count == 3) || (td.Rows[0].Count == 3 && td.Rows[1].Count == 4)) &&
			total.Solution.CorrectAnswers["answer"] == "14" {
			id, _ := GenerateByCode("g2_scaled_pictograph", seed, "id")
			if strings.Contains(total.Question.Stem, "4 🐚") && strings.Contains(total.Question.Stem, "3 🐚") &&
				strings.Contains(id.Question.Stem, "4 🐚") && strings.Contains(id.Question.Stem, "3 🐚") &&
				!strings.Contains(total.Question.Stem, "14") && !strings.Contains(id.Question.Stem, "14") {
				foundTotal = true
			}
		}

		compare, ok := GenerateByCode("g2_scaled_pictograph_compare", seed, "en")
		if !ok {
			t.Fatal("compare generate failed")
		}
		cd := issue126ParseDiagram(t, compare)
		if cd.Scale == 2 && cd.Unit == "🐚" && len(cd.Rows) == 2 &&
			((cd.Rows[0].Count == 4 && cd.Rows[1].Count == 3) || (cd.Rows[0].Count == 3 && cd.Rows[1].Count == 4)) &&
			compare.Solution.CorrectAnswers["answer"] == "2" {
			id, _ := GenerateByCode("g2_scaled_pictograph_compare", seed, "id")
			if strings.Contains(compare.Question.Stem, "4 🐚") && strings.Contains(compare.Question.Stem, "3 🐚") &&
				strings.Contains(id.Question.Stem, "4 🐚") && strings.Contains(id.Question.Stem, "3 🐚") {
				foundCompare = true
			}
		}

		missing, ok := GenerateByCode("g2_scaled_pictograph_missing", seed, "en")
		if !ok {
			t.Fatal("missing generate failed")
		}
		md := issue126ParseDiagram(t, missing)
		if md.Scale == 2 && md.Unit == "🐚" && len(md.Rows) == 2 && md.Rows[0].Count == 4 && md.Rows[1].Missing &&
			missing.Solution.CorrectAnswers["answer"] == "3" {
			id, _ := GenerateByCode("g2_scaled_pictograph_missing", seed, "id")
			if strings.Contains(missing.Question.Stem, "14 shells") && strings.Contains(id.Question.Stem, "14 kerang") &&
				!strings.Contains(missing.Question.Stem, "3") && !strings.Contains(id.Question.Stem, "3") {
				foundMissing = true
			}
		}
	}
	if !foundKey {
		t.Fatal("key objective never produced 4 icons at scale 2 = 8 shells")
	}
	if !foundTotal {
		t.Fatal("total objective never produced 4 and 3 icons at scale 2 = 14 shells")
	}
	if !foundCompare {
		t.Fatal("compare objective never produced rows 4 and 3 at scale 2 with difference 2 shells")
	}
	if !foundMissing {
		t.Fatal("missing objective never produced total 14 shells, 4 known icons, missing 3 icons")
	}
}

func TestIssue126LegacyScaledPictographPreserved(t *testing.T) {
	for seed := int64(1); seed <= 20; seed++ {
		legacy, ok := GenerateByCodeVersion("g2_scaled_pictograph", 1, seed, "en")
		if !ok {
			t.Fatalf("seed %d legacy generate failed", seed)
		}
		d := issue126ParseDiagram(t, legacy)
		if d.Scale != 2 && d.Scale != 5 {
			t.Fatalf("seed %d legacy scale=%d want 2 or 5", seed, d.Scale)
		}
		if d.Unit != "★" || len(d.Rows) != 2 {
			t.Fatalf("seed %d legacy diagram mismatch: %+v", seed, d)
		}
		if !strings.Contains(legacy.Question.Stem, "Monday and Tuesday combined") {
			t.Fatalf("seed %d legacy stem changed: %q", seed, legacy.Question.Stem)
		}
	}
}
