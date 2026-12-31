package mathengine

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"testing"
	"time"
)

func TestAllProceduralTemplatesDeterministicBilingual(t *testing.T) {
	reg := Registry()
	if len(reg) < 180 {
		t.Fatalf("expected at least 180 procedural templates across G1-G6, got %d", len(reg))
	}

	gradeCounts := map[int]int{}
	seenCodes := map[string]bool{}
	for _, meta := range reg {
		if seenCodes[meta.Code] {
			t.Fatalf("duplicate template code %s", meta.Code)
		}
		seenCodes[meta.Code] = true
		if meta.TopicCode == "" || meta.TopicName.EN == "" || meta.TopicName.ID == "" {
			t.Fatalf("template %s missing topic metadata", meta.Code)
		}
		if len(meta.Curricula) == 0 {
			t.Fatalf("template %s missing curricula metadata", meta.Code)
		}
		gradeCounts[meta.Grade]++
		for _, locale := range []string{"en", "id"} {
			for seed := int64(1); seed <= 15; seed++ {
				p1, ok1 := GenerateByCode(meta.Code, seed, locale)
				p2, ok2 := GenerateByCode(meta.Code, seed, locale)
				if !ok1 || !ok2 {
					t.Fatalf("failed to generate template %s", meta.Code)
				}
				if p1.Question.SkillCode != meta.SkillCode || p1.Question.SkillName == "" {
					t.Fatalf("template %s (%s) has inconsistent skill metadata", meta.Code, locale)
				}
				if p1.Question.Stem == "" || p1.Question.TTSText == "" {
					t.Fatalf("empty stem or ttsText for %s (%s)", meta.Code, locale)
				}
				if p1.Question.Stem != p2.Question.Stem {
					t.Fatalf("non-deterministic stem for %s", meta.Code)
				}
				if len(p1.Solution.CorrectAnswers) == 0 || len(p1.Solution.Steps) == 0 {
					t.Fatalf("missing answer or worked solution for %s", meta.Code)
				}
				if len(p1.Question.Options) > 0 {
					seenLabels := make(map[string]bool, len(p1.Question.Options))
					for _, opt := range p1.Question.Options {
						if seenLabels[opt.Label] {
							t.Fatalf("template %s (%s seed=%d) has duplicate MCQ label %q", meta.Code, locale, seed, opt.Label)
						}
						seenLabels[opt.Label] = true
					}
				}

				// Verify serialized RenderedQuestion NEVER leaks CorrectAnswers
				if seed == 1 {
					rawJSON, err := json.Marshal(p1.Question)
					if err != nil {
						t.Fatal(err)
					}
					if strings.Contains(string(rawJSON), "correctAnswers") {
						t.Fatalf("RenderedQuestion leaked correctAnswers JSON field!")
					}
				}

				// Submitting exact expected answers MUST grade correct
				res := Grade(p1, p1.Solution.CorrectAnswers)
				if !res.IsCorrect {
					t.Fatalf("expected correct grading for %s (%s seed=%d) with %v", meta.Code, locale, seed, p1.Solution.CorrectAnswers)
				}
			}
		}
	}

	for g := 1; g <= 6; g++ {
		if gradeCounts[g] < 30 {
			t.Fatalf("expected at least 30 templates for Grade %d, got %d", g, gradeCounts[g])
		}
	}
}

func TestGraderLocaleDecimalsAndFractions(t *testing.T) {
	pDec, ok := GenerateByCode("g4_decimal_add_sub", 101, "id")
	if !ok {
		t.Fatal("missing decimal template")
	}
	ansDot := pDec.Solution.CorrectAnswers["answer"]
	ansComma := strings.ReplaceAll(ansDot, ".", ",")
	if !Grade(pDec, map[string]string{"answer": ansComma}).IsCorrect {
		t.Fatalf("expected Indonesian comma decimal %q to match %q", ansComma, ansDot)
	}
	if !Grade(pDec, map[string]string{"answer": " " + ansDot + " "}).IsCorrect {
		t.Fatalf("expected padded dot decimal to pass")
	}

	// Fraction equivalence: 2/4 == 1/2
	fracProb := GeneratedProblem{
		Solution:        WorkedSolution{CorrectAnswers: map[string]string{"answer": "1/2"}},
		GradingStrategy: "fraction_equiv",
	}
	if !Grade(fracProb, map[string]string{"answer": "2/4"}).IsCorrect {
		t.Fatalf("expected 2/4 to be equivalent to 1/2")
	}
	if Grade(fracProb, map[string]string{"answer": "3/4"}).IsCorrect {
		t.Fatalf("expected 3/4 to fail against 1/2")
	}
}

func TestFractionFieldsGradeAsOneRational(t *testing.T) {
	problem := buildFraction("fraction-test", 1, 4, "fraction-test", LocaleText{}, "", 1, "en", "", 5, 2, nil, nil)
	for _, tc := range []struct {
		num, den string
		correct  bool
	}{
		{"10", "4", true},
		{"10", "2", false},
		{"10", "0", false},
		{"10", "", false},
		{"2.5", "1", false},
		{"2500000000000000001", "1000000000000000000", false},
	} {
		if got := Grade(problem, map[string]string{"numerator": tc.num, "denominator": tc.den}).IsCorrect; got != tc.correct {
			t.Errorf("grading %s/%s against 5/2: got %t, want %t", tc.num, tc.den, got, tc.correct)
		}
	}
}

func TestGeneratedClockAndTriangleQuestions(t *testing.T) {
	clock := regexp.MustCompile(`\d\d:\d\d`)
	for _, locale := range []string{"en", "id"} {
		rolledOver := false
		for seed := int64(1); seed <= 256; seed++ {
			p, _ := GenerateByCode("g2_clock_minutes", seed, locale)
			times := clock.FindAllString(p.Question.Stem, -1)
			if len(times) != 2 {
				t.Fatalf("seed %d (%s) did not generate two clock times: %q", seed, locale, p.Question.Stem)
			}
			start, startErr := time.Parse("15:04", times[0])
			end, endErr := time.Parse("15:04", times[1])
			if startErr != nil || endErr != nil || end.Before(start) {
				t.Fatalf("invalid clock times at seed %d (%s): %v", seed, locale, times)
			}
			rolledOver = rolledOver || start.Hour() != end.Hour()
			if got, want := p.Solution.CorrectAnswers["answer"], strconv.Itoa(int(end.Sub(start).Minutes())); got != want {
				t.Fatalf("seed %d (%s): duration %s, want %s", seed, locale, got, want)
			}

			p, _ = GenerateByCode("g4_angles_triangle_mcq", seed, locale)
			seen := make(map[string]bool)
			for _, opt := range p.Question.Options {
				if seen[opt.Label] {
					t.Fatalf("seed %d (%s) repeats angle option %s", seed, locale, opt.Label)
				}
				seen[opt.Label] = true
			}
		}
		if !rolledOver {
			t.Fatalf("no clock fixture crossed an hour (%s)", locale)
		}
	}
}

func TestTTSVerbalizer(t *testing.T) {
	en := VerbalizeMath("3/4 + 2 × 5 = 10", "en")
	if !strings.Contains(en, "3 over 4") || !strings.Contains(en, "times") {
		t.Fatalf("unexpected en verbalization: %q", en)
	}
	id := VerbalizeMath("3/4 + 2 × 5 = 10", "id")
	if !strings.Contains(id, "3 per 4") || !strings.Contains(id, "dikali") {
		t.Fatalf("unexpected id verbalization: %q", id)
	}
}

func TestContentPacksBilingualSchemaValidation(t *testing.T) {
	currPath := filepath.Join("..", "..", "..", "..", "content", "curricula", "g1-g6-curricula.json")
	currBytes, err := os.ReadFile(currPath)
	if err != nil {
		t.Fatalf("failed reading curriculum taxonomy file: %v", err)
	}
	var currDoc struct {
		Curricula []struct {
			Code         string     `json:"code"`
			Translations LocaleText `json:"translations"`
		} `json:"curricula"`
		Skills []struct {
			Code         string     `json:"code"`
			Grade        int        `json:"grade"`
			TemplateCode string     `json:"templateCode"`
			Translations LocaleText `json:"translations"`
		} `json:"skills"`
	}
	if err := json.Unmarshal(currBytes, &currDoc); err != nil {
		t.Fatalf("invalid curricula json: %v", err)
	}
	if len(currDoc.Curricula) != 6 {
		t.Fatalf("expected 6 curricula, got %d", len(currDoc.Curricula))
	}
	for _, s := range currDoc.Skills {
		if s.Translations.EN == "" || s.Translations.ID == "" {
			t.Fatalf("skill %s missing en or id translation", s.Code)
		}
		if s.Grade < 1 || s.Grade > 6 {
			t.Fatalf("skill %s has out-of-range grade %d", s.Code, s.Grade)
		}
		if s.TemplateCode != "" {
			if _, ok := GenerateByCode(s.TemplateCode, 1, "en"); !ok {
				t.Fatalf("skill %s references unknown template %s", s.Code, s.TemplateCode)
			}
		}
	}

	qPath := filepath.Join("..", "..", "..", "..", "content", "questions", "g1-g6-curated-pack.json")
	qBytes, err := os.ReadFile(qPath)
	if err != nil {
		t.Fatalf("failed reading curated questions file: %v", err)
	}
	var qDoc struct {
		Questions []struct {
			Code         string     `json:"code"`
			Grade        int        `json:"grade"`
			SkillCode    string     `json:"skillCode"`
			Difficulty   int        `json:"difficulty"`
			InputType    string     `json:"inputType"`
			Stem         LocaleText `json:"stem"`
			Hint         LocaleText `json:"hint"`
			SolutionText LocaleText `json:"solutionText"`
			Answer       string     `json:"answer"`
			Options      []struct {
				ID    string     `json:"id"`
				Label LocaleText `json:"label"`
			} `json:"options"`
			QaStatus string `json:"qaStatus"`
		} `json:"questions"`
	}
	if err := json.Unmarshal(qBytes, &qDoc); err != nil {
		t.Fatalf("invalid curated questions json: %v", err)
	}
	if len(qDoc.Questions) < 1500 {
		t.Fatalf("expected at least 1500 curated bilingual questions across G1-G6, got %d", len(qDoc.Questions))
	}
	skillGrades := make(map[string]int, len(currDoc.Skills))
	for _, s := range currDoc.Skills {
		skillGrades[s.Code] = s.Grade
	}
	gradeCounts := map[int]int{}
	seenCodes := make(map[string]bool, len(qDoc.Questions))
	seenEN := make(map[string]bool, len(qDoc.Questions))
	seenID := make(map[string]bool, len(qDoc.Questions))
	seenSkills := make(map[string]bool, len(currDoc.Skills))
	validQA := map[string]bool{
		"PENDING_HUMAN_QA": true,
		"APPROVED":         true,
		"NEEDS_EDIT":       true,
		"REJECTED":         true,
	}
	normStem := func(s string) string {
		return strings.ToLower(strings.Join(strings.Fields(strings.TrimSpace(s)), " "))
	}
	for _, q := range qDoc.Questions {
		if q.Code == "" || seenCodes[q.Code] {
			t.Fatalf("missing or duplicate curated question code %q", q.Code)
		}
		seenCodes[q.Code] = true
		expectedGrade, ok := skillGrades[q.SkillCode]
		if !ok {
			t.Fatalf("curated question %s references unknown skill %q", q.Code, q.SkillCode)
		}
		if q.Grade != expectedGrade {
			t.Fatalf("curated question %s grade=%d mismatches skill %s grade=%d", q.Code, q.Grade, q.SkillCode, expectedGrade)
		}
		if q.Difficulty < 1 || q.Difficulty > 5 {
			t.Fatalf("curated question %s has invalid difficulty %d", q.Code, q.Difficulty)
		}
		if !validQA[q.QaStatus] {
			t.Fatalf("curated question %s has invalid qaStatus %q", q.Code, q.QaStatus)
		}
		if strings.TrimSpace(q.Stem.EN) == "" || strings.TrimSpace(q.Stem.ID) == "" ||
			strings.TrimSpace(q.Hint.EN) == "" || strings.TrimSpace(q.Hint.ID) == "" ||
			strings.TrimSpace(q.SolutionText.EN) == "" || strings.TrimSpace(q.SolutionText.ID) == "" ||
			strings.TrimSpace(q.Answer) == "" {
			t.Fatalf("curated question %s incomplete bilingual fields", q.Code)
		}
		nEN := normStem(q.Stem.EN)
		nID := normStem(q.Stem.ID)
		if seenEN[nEN] {
			t.Fatalf("duplicate normalized EN stem in %s: %q", q.Code, q.Stem.EN)
		}
		if seenID[nID] {
			t.Fatalf("duplicate normalized ID stem in %s: %q", q.Code, q.Stem.ID)
		}
		seenEN[nEN] = true
		seenID[nID] = true
		if q.InputType == "mcq" {
			if len(q.Options) < 2 {
				t.Fatalf("MCQ curated question %s has fewer than 2 options", q.Code)
			}
			matched := false
			for _, o := range q.Options {
				if strings.TrimSpace(o.ID) == "" || strings.TrimSpace(o.Label.EN) == "" || strings.TrimSpace(o.Label.ID) == "" {
					t.Fatalf("MCQ curated question %s has incomplete option %+v", q.Code, o)
				}
				if o.ID == q.Answer {
					matched = true
				}
			}
			if !matched {
				t.Fatalf("MCQ curated question %s answer %q matches no option ID", q.Code, q.Answer)
			}
		}
		gradeCounts[q.Grade]++
		seenSkills[q.SkillCode] = true
	}
	for g := 1; g <= 6; g++ {
		if gradeCounts[g] < 250 {
			t.Fatalf("grade %d expected at least 250 curated questions, got %d", g, gradeCounts[g])
		}
	}
	if len(seenSkills) < len(skillGrades) {
		t.Fatalf("expected all %d skills covered by curated questions, got %d", len(skillGrades), len(seenSkills))
	}
}

func TestSimplifyFractionRequiresReducedAnswer(t *testing.T) {
	prob, ok := GenerateByCode("g3_simplify_fraction", 1, "en")
	if !ok {
		t.Fatal("missing g3_simplify_fraction template")
	}
	num, err1 := strconv.Atoi(prob.Solution.CorrectAnswers["numerator"])
	den, err2 := strconv.Atoi(prob.Solution.CorrectAnswers["denominator"])
	if err1 != nil || err2 != nil {
		t.Fatalf("unexpected fraction answer: %+v", prob.Solution.CorrectAnswers)
	}
	unreduced := map[string]string{
		"numerator":   strconv.Itoa(num * 2),
		"denominator": strconv.Itoa(den * 2),
	}
	if Grade(prob, unreduced).IsCorrect {
		t.Fatalf("expected unreduced fraction %v to be rejected for %s", unreduced, prob.Question.Stem)
	}
	if !Grade(prob, prob.Solution.CorrectAnswers).IsCorrect {
		t.Fatalf("expected reduced fraction %v to be accepted for %s", prob.Solution.CorrectAnswers, prob.Question.Stem)
	}
}

func TestQuestionDiagramsDoNotLeakAnswers(t *testing.T) {
	for _, locale := range []string{"en", "id"} {
		for seed := int64(1); seed <= 20; seed++ {
			addProb, ok := GenerateByCode("g1_add_within_20", seed, locale)
			if !ok {
				t.Fatalf("missing g1_add_within_20 template")
			}
			if addProb.Question.Diagram == nil || addProb.Question.Diagram.Type != "number_line" {
				t.Fatalf("expected number_line diagram on g1_add_within_20 question")
			}
			if got := addProb.Question.Diagram.Params["end"]; got != "?" {
				t.Fatalf("g1_add_within_20 question diagram leaked end=%v (seed=%d locale=%s)", got, seed, locale)
			}
			ans := addProb.Solution.CorrectAnswers["answer"]
			if len(addProb.Solution.Steps) == 0 || addProb.Solution.Steps[0].Diagram == nil {
				t.Fatalf("expected worked-solution diagram for g1_add_within_20")
			}
			if got := addProb.Solution.Steps[0].Diagram.Params["end"]; got == "?" || got == nil {
				t.Fatalf("expected g1_add_within_20 solution diagram to reveal end=%s, got %v", ans, got)
			}

			barProb, ok := GenerateByCode("g2_bar_model_compare", seed, locale)
			if !ok {
				t.Fatalf("missing g2_bar_model_compare template")
			}
			if barProb.Question.Diagram == nil || barProb.Question.Diagram.Type != "bar_model" {
				t.Fatalf("expected bar_model diagram on g2_bar_model_compare question")
			}
			qBars, ok := barProb.Question.Diagram.Params["bars"].([]map[string]any)
			if !ok || len(qBars) != 2 {
				t.Fatalf("unexpected bar_model question bars: %#v", barProb.Question.Diagram.Params["bars"])
			}
			if qBars[1]["value"] != "?" {
				t.Fatalf("g2_bar_model_compare question bar leaked value=%v (seed=%d locale=%s)", qBars[1]["value"], seed, locale)
			}
			sBars, ok := barProb.Solution.Steps[0].Diagram.Params["bars"].([]map[string]any)
			if !ok || len(sBars) != 2 || sBars[1]["value"] == "?" {
				t.Fatalf("expected g2_bar_model_compare solution bar to include formula and answer, got %#v", barProb.Solution.Steps[0].Diagram.Params["bars"])
			}

			fracProb, ok := GenerateByCode("g2_unit_fraction_mcq", seed, locale)
			if !ok {
				t.Fatalf("missing g2_unit_fraction_mcq template")
			}
			if fracProb.Question.Diagram != nil {
				t.Fatalf("g2_unit_fraction_mcq question must not show winning fraction diagram before answer (seed=%d locale=%s)", seed, locale)
			}
			if len(fracProb.Solution.Steps) < 2 || fracProb.Solution.Steps[0].Diagram == nil || fracProb.Solution.Steps[0].Diagram.Type != "fraction_bar" {
				t.Fatalf("expected fraction_bar diagram in g2_unit_fraction_mcq worked solution")
			}
			if d := fracProb.Solution.Steps[1].Diagram; d == nil || d.Type != "fraction_compare" || len(d.Params["fractions"].([][2]int)) != 3 {
				t.Fatal("missing three-way comparison in worked solution")
			}
		}
	}
}

func TestBarModelCompareScalesUnitsToGeneratedValues(t *testing.T) {
	for _, locale := range []string{"en", "id"} {
		for seed := int64(1); seed <= 30; seed++ {
			prob, ok := GenerateByCode("g2_bar_model_compare", seed, locale)
			if !ok {
				t.Fatalf("missing g2_bar_model_compare template")
			}
			if prob.Question.Diagram == nil {
				t.Fatalf("missing g2_bar_model_compare question diagram")
			}
			qBars, ok := prob.Question.Diagram.Params["bars"].([]map[string]any)
			if !ok || len(qBars) != 2 {
				t.Fatalf("unexpected question bars: %#v", prob.Question.Diagram.Params["bars"])
			}
			baseStr, ok := qBars[0]["value"].(string)
			if !ok {
				t.Fatalf("unexpected Rina value type: %#v", qBars[0]["value"])
			}
			base, err := strconv.Atoi(baseStr)
			if err != nil {
				t.Fatalf("invalid base value %q: %v", baseStr, err)
			}
			ans, err := strconv.Atoi(prob.Solution.CorrectAnswers["answer"])
			if err != nil {
				t.Fatalf("invalid answer %q: %v", prob.Solution.CorrectAnswers["answer"], err)
			}
			if got, ok := qBars[0]["units"].(int); !ok || got != base {
				t.Fatalf("seed=%d locale=%s Rina question units = %#v, want %d", seed, locale, qBars[0]["units"], base)
			}
			if parts, ok := qBars[1]["parts"].([]int); !ok || len(parts) != 2 || parts[0] != base || parts[1] != ans-base || qBars[1]["units"] != nil {
				t.Fatalf("unexpected comparison parts: %v", qBars[1])
			}
			if len(prob.Solution.Steps) == 0 || prob.Solution.Steps[0].Diagram == nil {
				t.Fatalf("missing g2_bar_model_compare solution diagram")
			}
			sBars, ok := prob.Solution.Steps[0].Diagram.Params["bars"].([]map[string]any)
			if !ok || len(sBars) != 2 {
				t.Fatalf("unexpected solution bars: %#v", prob.Solution.Steps[0].Diagram.Params["bars"])
			}
			if got, ok := sBars[0]["units"].(int); !ok || got != base {
				t.Fatalf("seed=%d locale=%s Rina solution units = %#v, want %d", seed, locale, sBars[0]["units"], base)
			}
			if got, ok := sBars[1]["units"].(int); !ok || got != ans {
				t.Fatalf("seed=%d locale=%s Budi solution units = %#v, want %d", seed, locale, sBars[1]["units"], ans)
			}
		}
	}
}

func TestG6QuadAnglesTrapeziumAnglePlacement(t *testing.T) {
	found := 0
	for _, locale := range []string{"en", "id"} {
		for seed := int64(1); seed <= 200; seed++ {
			prob, ok := GenerateByCode("g6_quad_angles", seed, locale)
			if !ok {
				t.Fatalf("missing g6_quad_angles template")
			}
			if prob.Question.Diagram == nil || prob.Question.Diagram.Type != "quad_angle_figure" {
				t.Fatalf("expected quad_angle_figure diagram (seed=%d locale=%s)", seed, locale)
			}
			shape, _ := prob.Question.Diagram.Params["shape"].(string)
			if shape != "trapezium" {
				continue
			}
			found++
			angles, ok := prob.Question.Diagram.Params["angles"].([]any)
			if !ok || len(angles) != 4 {
				t.Fatalf("unexpected trapezium angles: %#v", prob.Question.Diagram.Params["angles"])
			}
			if angles[0] != "?" || angles[1] != "" || angles[3] != "" {
				t.Fatalf("seed=%d locale=%s trapezium angles = %#v, want [?, \"\", given, \"\"]", seed, locale, angles)
			}
			given, ok := angles[2].(string)
			if !ok || given == "" || !strings.HasSuffix(given, "°") {
				t.Fatalf("seed=%d locale=%s trapezium given angle = %#v, want degree value", seed, locale, angles[2])
			}
		}
	}
	if found == 0 {
		t.Fatal("expected at least one trapezium sample across seeds")
	}
}

func TestHOTSTemplateMetaMatchesGeneratedQuestions(t *testing.T) {
	byCode := make(map[string]TemplateMeta)
	for _, tm := range Registry() {
		byCode[tm.Code] = tm
	}

	targets := []struct {
		code          string
		skillCode     string
		grade         int
		ageBand       string
		heuristicCode string
		heuristicEN   string
		heuristicID   string
	}{
		{
			code:          "g3_hots_sum_diff",
			skillCode:     "wp-sum-difference",
			grade:         3,
			ageBand:       "8-11",
			heuristicCode: "DRAW_MODELS",
			heuristicEN:   "Draw Models",
			heuristicID:   "Menggambar Model Batang",
		},
		{
			code:          "g6_percent_discount_orig",
			skillCode:     "pct-original-price",
			grade:         6,
			ageBand:       "10-13",
			heuristicCode: "WORK_BACKWARDS",
			heuristicEN:   "Work Backwards",
			heuristicID:   "Bekerja Mundur",
		},
	}

	for _, tc := range targets {
		tm, ok := byCode[tc.code]
		if !ok {
			t.Fatalf("template %s missing from Registry", tc.code)
		}
		if tm.SkillCode != tc.skillCode || tm.Grade != tc.grade || tm.AgeBand != tc.ageBand {
			t.Errorf("template %s metadata mismatch: skill=%q grade=%d ageBand=%q", tc.code, tm.SkillCode, tm.Grade, tm.AgeBand)
		}
		if tm.HeuristicCode != tc.heuristicCode {
			t.Errorf("template %s TemplateMeta.HeuristicCode=%q, want %q", tc.code, tm.HeuristicCode, tc.heuristicCode)
		}
		if tm.HeuristicName.EN != tc.heuristicEN || tm.HeuristicName.ID != tc.heuristicID {
			t.Errorf("template %s TemplateMeta.HeuristicName=%+v, want EN=%q ID=%q", tc.code, tm.HeuristicName, tc.heuristicEN, tc.heuristicID)
		}
		for _, locale := range []string{"en", "id"} {
			prob, ok := GenerateByCode(tc.code, 1, locale)
			if !ok {
				t.Fatalf("GenerateByCode(%s, 1, %s) failed", tc.code, locale)
			}
			if prob.Question.HeuristicCode != tc.heuristicCode {
				t.Errorf("template %s (%s): generated HeuristicCode=%q, want %q", tc.code, locale, prob.Question.HeuristicCode, tc.heuristicCode)
			}
			if prob.Question.HeuristicName != tm.HeuristicName.For(locale) {
				t.Errorf("template %s (%s): generated HeuristicName=%q, want %q", tc.code, locale, prob.Question.HeuristicName, tm.HeuristicName.For(locale))
			}
		}
	}

	// Ensure every template's Generate() matches TemplateMeta.HeuristicCode and localized HeuristicName exactly.
	for _, tm := range Registry() {
		for _, locale := range []string{"en", "id"} {
			prob, ok := GenerateByCode(tm.Code, 1, locale)
			if !ok {
				t.Fatalf("GenerateByCode(%s, 1, %s) failed", tm.Code, locale)
			}
			if prob.Question.HeuristicCode != tm.HeuristicCode {
				t.Errorf("template %s (%s): TemplateMeta.HeuristicCode=%q but Generate() emitted %q",
					tm.Code, locale, tm.HeuristicCode, prob.Question.HeuristicCode)
			}
			if tm.HeuristicCode != "" {
				if tm.HeuristicName.For(locale) == "" || prob.Question.HeuristicName != tm.HeuristicName.For(locale) {
					t.Errorf("template %s (%s): HeuristicName meta=%q vs generated=%q",
						tm.Code, locale, tm.HeuristicName.For(locale), prob.Question.HeuristicName)
				}
			} else if prob.Question.HeuristicName != "" {
				t.Errorf("template %s (%s): unexpected HeuristicName=%q when HeuristicCode is empty",
					tm.Code, locale, prob.Question.HeuristicName)
			}
		}
	}

	// Ensure both g6_composite_circle branches emit SIMPLIFY_PROBLEM and localized HeuristicName in EN and ID.
	ccMeta := byCode["g6_composite_circle"]
	for _, locale := range []string{"en", "id"} {
		seenVariants := make(map[string]bool)
		for seed := int64(1); seed <= 50 && len(seenVariants) < 2; seed++ {
			prob, ok := GenerateByCode("g6_composite_circle", seed, locale)
			if !ok {
				t.Fatalf("GenerateByCode(g6_composite_circle, %d, %s) failed", seed, locale)
			}
			if prob.Question.Diagram == nil {
				t.Fatalf("g6_composite_circle seed %d (%s): missing diagram", seed, locale)
			}
			variant, _ := prob.Question.Diagram.Params["variant"].(string)
			seenVariants[variant] = true
			if prob.Question.HeuristicCode != "SIMPLIFY_PROBLEM" {
				t.Errorf("g6_composite_circle variant=%q seed=%d (%s): HeuristicCode=%q, want SIMPLIFY_PROBLEM",
					variant, seed, locale, prob.Question.HeuristicCode)
			}
			if prob.Question.HeuristicName != ccMeta.HeuristicName.For(locale) || prob.Question.HeuristicName == "" {
				t.Errorf("g6_composite_circle variant=%q seed=%d (%s): HeuristicName=%q, want %q",
					variant, seed, locale, prob.Question.HeuristicName, ccMeta.HeuristicName.For(locale))
			}
		}
		for _, v := range []string{"square_minus_quadrant", "rugby_ball"} {
			if !seenVariants[v] {
				t.Fatalf("g6_composite_circle (%s): variant %q was not exercised across seeds 1..50", locale, v)
			}
		}
	}

	// Ensure manifest HOTS_WHEEL skills match TemplateMeta.HeuristicCode.
	currPath := filepath.Join("..", "..", "..", "..", "content", "curricula", "g1-g6-curricula.json")
	currBytes, err := os.ReadFile(currPath)
	if err != nil {
		t.Fatalf("read curricula manifest: %v", err)
	}
	var currDoc struct {
		Skills []struct {
			Code          string   `json:"code"`
			Curricula     []string `json:"curricula"`
			HeuristicCode string   `json:"heuristicCode"`
			TemplateCode  string   `json:"templateCode"`
		} `json:"skills"`
	}
	if err := json.Unmarshal(currBytes, &currDoc); err != nil {
		t.Fatalf("decode curricula manifest: %v", err)
	}
	for _, sk := range currDoc.Skills {
		inHOTS := false
		for _, c := range sk.Curricula {
			if c == "HOTS_WHEEL" {
				inHOTS = true
				break
			}
		}
		if !inHOTS {
			continue
		}
		tm, ok := byCode[sk.TemplateCode]
		if !ok {
			t.Errorf("manifest HOTS skill %s references unknown template %s", sk.Code, sk.TemplateCode)
			continue
		}
		if sk.HeuristicCode == "" || sk.HeuristicCode != tm.HeuristicCode {
			t.Errorf("manifest HOTS skill %s heuristicCode=%q disagrees with template %s TemplateMeta.HeuristicCode=%q",
				sk.Code, sk.HeuristicCode, sk.TemplateCode, tm.HeuristicCode)
		}
	}
}

func TestMoneyCoinsTotalValueWordingAndUnit(t *testing.T) {
	stemPatterns := map[string]*regexp.Regexp{
		"en": regexp.MustCompile(`has (\d+) coins? worth 10, (\d+) coins? worth 5 and (\d+) coins? worth 1\.`),
		"id": regexp.MustCompile(`memiliki (\d+) keping koin bernilai 10, (\d+) keping koin bernilai 5, dan (\d+) keping koin bernilai 1\.`),
	}
	for _, locale := range []string{"en", "id"} {
		for seed := int64(1); seed <= 200; seed++ {
			prob, ok := GenerateByCode("g1_money_coins_total", seed, locale)
			if !ok {
				t.Fatalf("g1_money_coins_total seed %d (%s) failed to generate", seed, locale)
			}
			stemLower := strings.ToLower(prob.Question.Stem)
			if locale == "en" && !strings.Contains(stemLower, "value") {
				t.Fatalf("seed %d (en): stem must ask for value: %q", seed, prob.Question.Stem)
			}
			if locale == "id" && !strings.Contains(stemLower, "nilai") {
				t.Fatalf("seed %d (id): stem must ask for nilai: %q", seed, prob.Question.Stem)
			}
			if strings.Contains(stemLower, "how many coins is that") || strings.Contains(stemLower, "berapa total koin seluruhnya") {
				t.Fatalf("seed %d (%s): stem still asks for coin count: %q", seed, locale, prob.Question.Stem)
			}
			if strings.Contains(prob.Question.Stem, "1 coins") {
				t.Fatalf("seed %d (%s): singular coin grammar broken: %q", seed, locale, prob.Question.Stem)
			}
			matches := stemPatterns[locale].FindStringSubmatch(prob.Question.Stem)
			if len(matches) != 4 {
				t.Fatalf("seed %d (%s): stem missing coin counts: %q", seed, locale, prob.Question.Stem)
			}
			counts := make([]int, 3)
			for i := range counts {
				n, err := strconv.Atoi(matches[i+1])
				if err != nil {
					t.Fatalf("seed %d (%s): invalid coin count %q: %v", seed, locale, matches[i+1], err)
				}
				counts[i] = n
			}
			products := []int{counts[0] * 10, counts[1] * 5, counts[2]}
			total := products[0] + products[1] + products[2]
			expressions := []string{
				fmt.Sprintf("%d × 10 = %d", counts[0], products[0]),
				fmt.Sprintf("%d × 5 = %d", counts[1], products[1]),
				fmt.Sprintf("%d × 1 = %d", counts[2], products[2]),
			}
			if len(prob.Question.Parts) != 1 {
				t.Fatalf("seed %d (%s): expected 1 answer part, got %d", seed, locale, len(prob.Question.Parts))
			}
			suffixLower := strings.ToLower(strings.TrimSpace(prob.Question.Parts[0].Suffix))
			if suffixLower == "" || suffixLower == "coins" || suffixLower == "koin" ||
				strings.Contains(suffixLower, "coin") || strings.Contains(suffixLower, "koin") {
				t.Fatalf("seed %d (%s): invalid coin suffix %q", seed, locale, prob.Question.Parts[0].Suffix)
			}
			if len(prob.Question.Hints) == 0 {
				t.Fatalf("seed %d (%s): missing hint", seed, locale)
			}
			hint := prob.Question.Hints[0]
			for i, expression := range expressions {
				if !strings.Contains(hint, expression) {
					t.Fatalf("seed %d (%s): hint missing expression %d %q: %q", seed, locale, i+1, expression, hint)
				}
			}
			if len(prob.Solution.Steps) != 4 {
				t.Fatalf("seed %d (%s): expected 4 solution steps, got %d", seed, locale, len(prob.Solution.Steps))
			}
			for i, expression := range expressions {
				if !strings.Contains(prob.Solution.Steps[i].Text, expression) {
					t.Fatalf("seed %d (%s): step %d missing expression %q: %q", seed, locale, i+1, expression, prob.Solution.Steps[i].Text)
				}
			}
			sumStep := prob.Solution.Steps[3].Text
			expectedSum := fmt.Sprintf("%d + %d + %d = %d", products[0], products[1], products[2], total)
			if strings.TrimSpace(sumStep) != expectedSum {
				t.Fatalf("seed %d (%s): final sum step unexpected: got %q want %q", seed, locale, sumStep, expectedSum)
			}
			if got := prob.Solution.CorrectAnswers["answer"]; got != strconv.Itoa(total) {
				t.Fatalf("seed %d (%s): correct answer %q, want %d", seed, locale, got, total)
			}
		}
	}
}

func TestMakeListCodeStemsStateRepetitionRule(t *testing.T) {
	seen2NoRep, seen2Rep, seen3NoRep := false, false, false
	for seed := int64(1); seed <= 500; seed++ {
		prob, ok := GenerateByCode("g4_hots_make_list", seed, "id")
		if !ok {
			t.Fatalf("g4_hots_make_list seed %d failed to generate", seed)
		}
		stem := prob.Question.Stem
		if strings.Contains(stem, "kode 2 angka berbeda") || strings.Contains(stem, "kode 3 angka berbeda") {
			t.Fatalf("seed %d: ambiguous code wording remains: %q", seed, stem)
		}
		switch {
		case strings.Contains(stem, "terdiri dari 2 angka"):
			if strings.Contains(stem, "pengulangan diperbolehkan") {
				seen2Rep = true
				if !strings.Contains(stem, "11 boleh dipakai") {
					t.Fatalf("seed %d: repetition allowed must show 11 boleh dipakai: %q", seed, stem)
				}
			} else {
				seen2NoRep = true
				if !strings.Contains(stem, "tanpa pengulangan") || !strings.Contains(stem, "tidak boleh dipakai dua kali") {
					t.Fatalf("seed %d: no repetition must be stated clearly: %q", seed, stem)
				}
			}
		case strings.Contains(stem, "terdiri dari 3 angka"):
			seen3NoRep = true
			if !strings.Contains(stem, "tanpa pengulangan") || !strings.Contains(stem, "tidak boleh dipakai dua kali") {
				t.Fatalf("seed %d: 3-digit no repetition must be stated clearly: %q", seed, stem)
			}
		default:
			t.Fatalf("seed %d: missing clear code-length phrase: %q", seed, stem)
		}
	}
	if !seen2NoRep || !seen2Rep || !seen3NoRep {
		t.Fatalf("expected all make-list modes, got 2-no-rep=%v 2-rep=%v 3-no-rep=%v", seen2NoRep, seen2Rep, seen3NoRep)
	}
}

func TestIssue161StableAnswersAcross200Seeds(t *testing.T) {
	expected := map[string]string{
		"g1_money_coins_total": "29,36,26,32,42,26,37,17,33,44,27,33,19,39,46,23,39,59,31,36,24,26,52,27,52,34,47,17,28,44,16,42,28,29,46,16,48,29,36,42,22,36,51,32,32,58,29,27,48,29,46,26,34,49,29,37,27,49,56,27,42,53,46,52,33,38,29,42,28,39,59,16,27,49,31,51,17,38,51,17,42,18,39,47,38,48,49,39,28,54,16,41,52,47,59,32,37,22,33,56,37,48,54,31,38,29,49,26,37,44,26,42,21,37,58,26,37,47,38,54,32,38,49,29,51,23,39,46,31,42,26,41,47,17,38,47,27,43,23,39,36,23,34,24,26,47,19,31,57,37,47,21,47,57,38,58,27,43,59,34,56,17,49,29,36,41,22,46,52,32,43,19,41,53,34,39,39,23,48,54,29,41,22,36,47,36,43,18,27,52,38,44,19,37,53,29,36,21,38,59",
		"g4_hots_make_list":    "120,16,36,16,6,72,60,16,6,6,6,30,64,6,20,12,72,16,6,6,120,12,6,49,36,120,120,24,30,30,120,120,9,20,6,6,20,24,6,12,72,120,72,6,42,12,16,72,12,56,42,20,20,64,56,12,120,24,6,20,56,56,30,9,6,42,64,42,49,36,6,60,20,60,30,81,60,42,60,9,120,24,56,120,25,6,12,6,60,6,36,16,16,20,12,20,6,72,120,16,72,16,72,6,6,6,60,24,12,6,30,6,24,60,42,25,60,24,12,49,72,60,24,120,64,6,16,49,25,6,16,16,36,36,81,9,25,25,24,6,16,9,9,24,30,56,30,120,42,72,30,25,120,24,81,81,81,6,6,25,6,81,6,36,24,6,60,6,24,6,6,49,72,42,24,36,64,120,6,25,6,56,42,24,16,36,64,81,9,24,25,56,9,81,56,25,24,9,24,81",
	}
	for code, raw := range expected {
		want := strings.Split(raw, ",")
		if len(want) != 200 {
			t.Fatalf("%s: expected 200 captured answers, got %d", code, len(want))
		}
		for _, locale := range []string{"en", "id"} {
			for seed := int64(1); seed <= 200; seed++ {
				prob, ok := GenerateByCode(code, seed, locale)
				if !ok {
					t.Fatalf("%s seed %d (%s) failed to generate", code, seed, locale)
				}
				if got := prob.Solution.CorrectAnswers["answer"]; got != want[seed-1] {
					t.Fatalf("%s seed %d (%s): answer changed from %s to %s", code, seed, locale, want[seed-1], got)
				}
			}
		}
	}
}
