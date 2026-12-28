package mathengine

import (
	"encoding/json"
	"fmt"
	"regexp"
	"strconv"
	"strings"
	"testing"
)

var (
	issue127HorizontalTargetEN = regexp.MustCompile(`bar ([A-C]) show\?`)
	issue127HorizontalTargetID = regexp.MustCompile(`batang ([A-C])\?`)
	issue127StoryLeaveEN       = regexp.MustCompile(`then give (\d+) `)
	issue127StoryLeaveID       = regexp.MustCompile(`lalu (\d+) `)
)

type issue127Template struct {
	template    string
	skill       string
	kind        string
	difficulty  int
	skillNameEN string
	skillNameID string
}

var issue127Templates = []issue127Template{
	{template: "g3_bar_chart_read", skill: "data-bar-chart-read", kind: "combine", difficulty: 2, skillNameEN: "Read Bar Graphs", skillNameID: "Membaca Diagram Batang"},
	{template: "g3_bar_chart_horizontal", skill: "data-bar-chart-horizontal", kind: "horizontal", difficulty: 2, skillNameEN: "Read Horizontal Bar Graphs", skillNameID: "Membaca Diagram Batang Horizontal"},
	{template: "g3_bar_chart_compare", skill: "data-bar-chart-compare", kind: "compare", difficulty: 3, skillNameEN: "Compare Two Bars on a Bar Graph", skillNameID: "Membandingkan Dua Batang Diagram Batang"},
	{template: "g3_bar_chart_story", skill: "data-bar-chart-story", kind: "story", difficulty: 3, skillNameEN: "Bar Graph Two-Step Stories", skillNameID: "Soal Cerita Dua Langkah Diagram Batang"},
}

type issue127Bar struct {
	Label string
	Value int
}

type issue127Chart struct {
	Orientation string
	TickStep    int
	TickCount   int
	Bars        []issue127Bar
}

func issue127Int(v any) (int, bool) {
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

func issue127ParseChart(t *testing.T, p GeneratedProblem) issue127Chart {
	t.Helper()
	if p.Question.Diagram == nil || p.Question.Diagram.Type != "bar_chart" {
		t.Fatalf("expected bar_chart diagram, got %+v", p.Question.Diagram)
	}
	params := p.Question.Diagram.Params
	for key := range params {
		lower := strings.ToLower(key)
		if strings.Contains(lower, "answer") || strings.Contains(lower, "solution") || strings.Contains(lower, "correct") || strings.Contains(lower, "alt") {
			t.Fatalf("diagram param %q leaks answer metadata", key)
		}
	}
	orientation, _ := params["orientation"].(string)
	if orientation != "horizontal" && orientation != "vertical" {
		t.Fatalf("invalid orientation %q", orientation)
	}
	step, ok := issue127Int(params["tickStep"])
	if !ok || step < 2 {
		t.Fatalf("invalid tickStep %v", params["tickStep"])
	}
	tickCount, ok := issue127Int(params["tickCount"])
	if !ok || tickCount < 1 || tickCount > 8 {
		t.Fatalf("invalid tickCount %v", params["tickCount"])
	}
	rawBars, ok := params["bars"].([]map[string]any)
	if !ok || len(rawBars) < 2 || len(rawBars) > 3 {
		t.Fatalf("invalid bar rows %#v", params["bars"])
	}
	seenLabels := map[string]bool{}
	bars := make([]issue127Bar, 0, len(rawBars))
	for _, raw := range rawBars {
		label, _ := raw["label"].(string)
		if strings.TrimSpace(label) == "" || seenLabels[label] {
			t.Fatalf("invalid or duplicate label %q", label)
		}
		seenLabels[label] = true
		value, ok := issue127Int(raw["value"])
		if !ok || value < 0 || value > tickCount*step {
			t.Fatalf("bar %q value %v out of scale bounds (ticks=%d step=%d)", label, raw["value"], tickCount, step)
		}
		if value%step != 0 {
			t.Fatalf("bar %q value %d is not a multiple of tickStep %d", label, value, step)
		}
		bars = append(bars, issue127Bar{Label: label, Value: value})
	}
	return issue127Chart{Orientation: orientation, TickStep: step, TickCount: tickCount, Bars: bars}
}

func issue127BarByLabel(chart issue127Chart, label string) (issue127Bar, bool) {
	for _, bar := range chart.Bars {
		if bar.Label == label {
			return bar, true
		}
	}
	return issue127Bar{}, false
}

func issue127ExpectedAnswer(t *testing.T, kind string, p GeneratedProblem, locale string) (int, issue127Chart, string) {
	t.Helper()
	chart := issue127ParseChart(t, p)
	switch kind {
	case "combine":
		if chart.Orientation != "vertical" || len(chart.Bars) != 3 {
			t.Fatalf("combine chart mismatch: %+v", chart)
		}
		positive := 0
		total := 0
		for _, bar := range chart.Bars {
			total += bar.Value
			if bar.Value > 0 {
				positive++
			}
		}
		if positive < 2 {
			t.Fatalf("combine needs at least two positive bars: %+v", chart.Bars)
		}
		return total, chart, "altogether"
	case "horizontal":
		if chart.Orientation != "horizontal" || len(chart.Bars) != 3 {
			t.Fatalf("horizontal chart mismatch: %+v", chart)
		}
		var m []string
		if locale == "en" {
			m = issue127HorizontalTargetEN.FindStringSubmatch(p.Question.Stem)
		} else {
			m = issue127HorizontalTargetID.FindStringSubmatch(p.Question.Stem)
		}
		if m == nil {
			t.Fatalf("horizontal stem missing target bar: %q", p.Question.Stem)
		}
		bar, ok := issue127BarByLabel(chart, m[1])
		if !ok {
			t.Fatalf("target bar %q missing from %+v", m[1], chart.Bars)
		}
		if !strings.Contains(p.Question.Stem, fmt.Sprintf("%d", chart.TickStep)) {
			t.Fatalf("horizontal stem missing tick step %d: %q", chart.TickStep, p.Question.Stem)
		}
		return bar.Value, chart, "show"
	case "compare":
		if len(chart.Bars) != 2 || chart.Bars[0].Label != "A" || chart.Bars[1].Label != "B" {
			t.Fatalf("compare chart mismatch: %+v", chart)
		}
		diff := chart.Bars[0].Value - chart.Bars[1].Value
		if diff < 0 {
			diff = -diff
		}
		if !strings.Contains(p.Question.Stem, "bar A") || !strings.Contains(p.Question.Stem, "bar B") {
			if !strings.Contains(p.Question.Stem, "batang A") || !strings.Contains(p.Question.Stem, "batang B") {
				t.Fatalf("compare stem must name both bars: %q", p.Question.Stem)
			}
		}
		if !strings.Contains(p.Question.Stem, fmt.Sprintf("%d", chart.TickStep)) {
			t.Fatalf("compare stem missing tick step %d: %q", chart.TickStep, p.Question.Stem)
		}
		return diff, chart, "difference"
	case "story":
		if len(chart.Bars) != 3 {
			t.Fatalf("story chart mismatch: %+v", chart)
		}
		total := 0
		positive := 0
		for _, bar := range chart.Bars {
			total += bar.Value
			if bar.Value > 0 {
				positive++
			}
		}
		if positive < 2 {
			t.Fatalf("story needs at least two positive bars: %+v", chart.Bars)
		}
		var m []string
		if locale == "en" {
			m = issue127StoryLeaveEN.FindStringSubmatch(p.Question.Stem)
		} else {
			m = issue127StoryLeaveID.FindStringSubmatch(p.Question.Stem)
		}
		if m == nil {
			t.Fatalf("story stem missing leaving amount: %q", p.Question.Stem)
		}
		leave, _ := strconv.Atoi(m[1])
		if leave <= 0 || leave >= total {
			t.Fatalf("story leave=%d must be between 1 and total=%d", leave, total)
		}
		return total - leave, chart, "remain"
	default:
		t.Fatalf("unknown kind %q", kind)
		return 0, issue127Chart{}, ""
	}
}

func issue127SuffixAllowed(suffix, locale string) bool {
	allowed := map[string]map[string]bool{
		"en": {"books": true, "shells": true, "crystals": true, "badges": true, "rockets": true, "cards": true},
		"id": {"buku": true, "kerang": true, "kristal": true, "lencana": true, "roket": true, "kartu": true},
	}[locale]
	return allowed[suffix]
}

func TestIssue127Grade3BarGraphTemplatesMetadata(t *testing.T) {
	byCode := make(map[string]TemplateMeta)
	for _, meta := range Registry() {
		byCode[meta.Code] = meta
	}
	for _, tc := range issue127Templates {
		meta, ok := byCode[tc.template]
		if !ok {
			t.Fatalf("missing template %q", tc.template)
		}
		if meta.Grade != 3 || meta.SkillCode != tc.skill || meta.TopicCode != "g3-angles-graphs" {
			t.Fatalf("template %s metadata mismatch: grade=%d skill=%q topic=%q", tc.template, meta.Grade, meta.SkillCode, meta.TopicCode)
		}
		if meta.Difficulty != tc.difficulty || meta.Category != "CORE" || meta.InputType != InputSingleNumeric {
			t.Fatalf("template %s difficulty/category/input mismatch: %+v", tc.template, meta)
		}
		if meta.SkillName.EN != tc.skillNameEN || meta.SkillName.ID != tc.skillNameID {
			t.Fatalf("template %s skill name mismatch: %+v", tc.template, meta.SkillName)
		}
		if len(meta.Curricula) != 3 || meta.Curricula[0] != "KURIKULUM_MERDEKA" || meta.Curricula[1] != "SINGAPORE_MOE" || meta.Curricula[2] != "CAMBRIDGE_0096" {
			t.Fatalf("template %s curricula mismatch: %v", tc.template, meta.Curricula)
		}
	}
	if got := CurrentTemplateVersion("g3_bar_chart_read"); got != 2 {
		t.Fatalf("g3_bar_chart_read version=%d, want 2", got)
	}
	if byCode["g3_bar_chart_read"].LegacyGenerate == nil {
		t.Fatal("g3_bar_chart_read must keep LegacyGenerate for existing student history")
	}
	if byCode["g3_bar_chart_horizontal"].LegacyGenerate != nil {
		t.Fatal("new g3_bar_chart_horizontal should not need LegacyGenerate")
	}
	if byCode["g4_bar_chart_diff"].Grade != 4 || byCode["g4_bar_chart_diff"].SkillCode != "data-bar-chart-diff" {
		t.Fatalf("broader Grade 4 compare skill must remain unchanged")
	}
}

func TestIssue127TemplatesSeedsBilingualGradingUnitsAndSafety(t *testing.T) {
	for _, tc := range issue127Templates {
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
					t.Fatalf("seed %d: input type mismatch", seed)
				}
				if !strings.Contains(en.Question.Stem, "?") || !strings.Contains(id.Question.Stem, "?") {
					t.Fatalf("seed %d: stem must contain '?': en=%q id=%q", seed, en.Question.Stem, id.Question.Stem)
				}
				if len(en.Question.Hints) == 0 || len(id.Question.Hints) == 0 {
					t.Fatalf("seed %d: missing hints", seed)
				}
				enWant, enChart, enWord := issue127ExpectedAnswer(t, tc.kind, en, "en")
				idWant, idChart, idWord := issue127ExpectedAnswer(t, tc.kind, id, "id")
				if enWant != idWant {
					t.Fatalf("seed %d: EN/ID expected answers differ en=%d id=%d", seed, enWant, idWant)
				}
				if enChart.Orientation != idChart.Orientation || enChart.TickStep != idChart.TickStep || enChart.TickCount != idChart.TickCount || len(enChart.Bars) != len(idChart.Bars) {
					t.Fatalf("seed %d: EN/ID chart structure differs: %+v vs %+v", seed, enChart, idChart)
				}
				for i := range enChart.Bars {
					if enChart.Bars[i] != idChart.Bars[i] {
						t.Fatalf("seed %d: EN/ID bar %d differs: %+v vs %+v", seed, i, enChart.Bars[i], idChart.Bars[i])
					}
				}
				if tc.kind == "horizontal" && enChart.Orientation != "horizontal" {
					t.Fatalf("seed %d: horizontal template used orientation %q", seed, enChart.Orientation)
				}
				if tc.kind == "combine" && enChart.Orientation != "vertical" {
					t.Fatalf("seed %d: combine template used orientation %q", seed, enChart.Orientation)
				}
				for _, lp := range []struct {
					locale string
					p      GeneratedProblem
					want   int
				}{{"en", en, enWant}, {"id", id, idWant}} {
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
					if !issue127SuffixAllowed(parts[0].Suffix, lp.locale) {
						t.Fatalf("seed %d %s: unexpected suffix %q", seed, lp.locale, parts[0].Suffix)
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
				}
				if en.Question.Stem == id.Question.Stem || en.Question.Hints[0] == id.Question.Hints[0] {
					t.Fatalf("seed %d: EN/ID wording not localized: %q vs %q", seed, en.Question.Stem, id.Question.Stem)
				}
				_ = enWord
				_ = idWord
			}
		})
	}
}

func TestIssue127TiesZeroBarsAndCanonicalExamples(t *testing.T) {
	foundCompareTie := false
	foundCompareZero := false
	foundHorizontalZero := false
	foundCombineZero := false
	foundStoryZero := false
	foundCanonicalCompare := false
	foundCanonicalStory := false

	for seed := int64(1); seed <= 6000; seed++ {
		if foundCompareTie && foundCompareZero && foundHorizontalZero && foundCombineZero && foundStoryZero && foundCanonicalCompare && foundCanonicalStory {
			break
		}
		compare, ok := GenerateByCode("g3_bar_chart_compare", seed, "en")
		if !ok {
			t.Fatal("compare generate failed")
		}
		cc := issue127ParseChart(t, compare)
		if cc.TickStep == 2 {
			v0, v1 := cc.Bars[0].Value, cc.Bars[1].Value
			if (v0 == 12 && v1 == 8) || (v0 == 8 && v1 == 12) {
				id, _ := GenerateByCode("g3_bar_chart_compare", seed, "id")
				idChart := issue127ParseChart(t, id)
				if idChart.TickStep == 2 && idChart.Bars[0].Value+idChart.Bars[1].Value == 20 &&
					compare.Solution.CorrectAnswers["answer"] == "4" && id.Solution.CorrectAnswers["answer"] == "4" {
					foundCanonicalCompare = true
				}
			}
		}
		if cc.Bars[0].Value == cc.Bars[1].Value && compare.Solution.CorrectAnswers["answer"] == "0" {
			if !Grade(compare, map[string]string{"answer": "0"}).IsCorrect || Grade(compare, map[string]string{"answer": "1"}).IsCorrect {
				t.Fatalf("compare tie grading failed at seed %d", seed)
			}
			foundCompareTie = true
		}
		if (cc.Bars[0].Value == 0 && cc.Bars[1].Value > 0) || (cc.Bars[1].Value == 0 && cc.Bars[0].Value > 0) {
			want := strconv.Itoa(cc.Bars[0].Value + cc.Bars[1].Value)
			if compare.Solution.CorrectAnswers["answer"] != want {
				t.Fatalf("compare zero-bar seed %d answer=%q want=%s", seed, compare.Solution.CorrectAnswers["answer"], want)
			}
			foundCompareZero = true
		}

		horiz, ok := GenerateByCode("g3_bar_chart_horizontal", seed, "en")
		if !ok {
			t.Fatal("horizontal generate failed")
		}
		hc := issue127ParseChart(t, horiz)
		for _, bar := range hc.Bars {
			if bar.Value == 0 && strings.Contains(horiz.Question.Stem, "bar "+bar.Label+" show") && horiz.Solution.CorrectAnswers["answer"] == "0" {
				if !Grade(horiz, map[string]string{"answer": "0"}).IsCorrect || Grade(horiz, map[string]string{"answer": "2"}).IsCorrect {
					t.Fatalf("horizontal zero-bar grading failed at seed %d", seed)
				}
				foundHorizontalZero = true
			}
		}

		combine, ok := GenerateByCode("g3_bar_chart_read", seed, "en")
		if !ok {
			t.Fatal("combine generate failed")
		}
		cb := issue127ParseChart(t, combine)
		if cb.Bars[0].Value == 0 || cb.Bars[1].Value == 0 || cb.Bars[2].Value == 0 {
			total := cb.Bars[0].Value + cb.Bars[1].Value + cb.Bars[2].Value
			if combine.Solution.CorrectAnswers["answer"] != strconv.Itoa(total) {
				t.Fatalf("combine zero-bar seed %d answer=%q want=%d", seed, combine.Solution.CorrectAnswers["answer"], total)
			}
			foundCombineZero = true
		}

		story, ok := GenerateByCode("g3_bar_chart_story", seed, "en")
		if !ok {
			t.Fatal("story generate failed")
		}
		sc := issue127ParseChart(t, story)
		total := sc.Bars[0].Value + sc.Bars[1].Value + sc.Bars[2].Value
		if sc.Bars[0].Value == 0 || sc.Bars[1].Value == 0 || sc.Bars[2].Value == 0 {
			foundStoryZero = true
		}
		m := issue127StoryLeaveEN.FindStringSubmatch(story.Question.Stem)
		if m != nil {
			leave, _ := strconv.Atoi(m[1])
			if leave == 5 && total == 20 && story.Solution.CorrectAnswers["answer"] == "15" {
				id, _ := GenerateByCode("g3_bar_chart_story", seed, "id")
				mid := issue127StoryLeaveID.FindStringSubmatch(id.Question.Stem)
				if mid != nil && mid[1] == "5" && id.Solution.CorrectAnswers["answer"] == "15" &&
					!strings.Contains(story.Question.Stem, "20") && !strings.Contains(story.Question.Stem, "15") &&
					!strings.Contains(id.Question.Stem, "20") && !strings.Contains(id.Question.Stem, "15") {
					foundCanonicalStory = true
				}
			}
		}
	}

	if !foundCanonicalCompare {
		t.Fatal("compare objective never produced bars 12 and 8 with ticks every 2 and difference 4")
	}
	if !foundCanonicalStory {
		t.Fatal("story objective never produced 5 combined items leaving 15 remaining")
	}
	if !foundCompareTie {
		t.Fatal("compare objective never produced a tie")
	}
	if !foundCompareZero {
		t.Fatal("compare objective never produced a zero bar")
	}
	if !foundHorizontalZero {
		t.Fatal("horizontal objective never produced a read of a zero bar")
	}
	if !foundCombineZero {
		t.Fatal("combine objective never produced a zero bar")
	}
	if !foundStoryZero {
		t.Fatal("story objective never produced a zero bar")
	}
}

func TestIssue127LegacyBarChartReadPreserved(t *testing.T) {
	for seed := int64(1); seed <= 20; seed++ {
		legacy, ok := GenerateByCodeVersion("g3_bar_chart_read", 1, seed, "en")
		if !ok {
			t.Fatalf("seed %d legacy generate failed", seed)
		}
		if !strings.Contains(legacy.Question.Stem, "How many books are shown altogether in the bar graph?") {
			t.Fatalf("seed %d legacy stem changed: %q", seed, legacy.Question.Stem)
		}
		if legacy.Question.Diagram == nil || legacy.Question.Diagram.Type != "bar_chart" {
			t.Fatalf("seed %d legacy diagram missing", seed)
		}
		if _, ok := legacy.Question.Diagram.Params["tickStep"]; ok {
			t.Fatalf("seed %d legacy diagram unexpectedly has tickStep", seed)
		}
		v0, _ := GenerateByCodeVersion("g3_bar_chart_read", 0, seed, "en")
		if v0.Question.Stem != legacy.Question.Stem || v0.Solution.CorrectAnswers["answer"] != legacy.Solution.CorrectAnswers["answer"] {
			t.Fatalf("seed %d version 0 differs from legacy", seed)
		}
	}
}
