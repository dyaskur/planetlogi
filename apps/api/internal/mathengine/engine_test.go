package mathengine

import (
	"encoding/json"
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
			if len(fracProb.Solution.Steps) == 0 || fracProb.Solution.Steps[0].Diagram == nil || fracProb.Solution.Steps[0].Diagram.Type != "fraction_bar" {
				t.Fatalf("expected fraction_bar diagram in g2_unit_fraction_mcq worked solution")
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
			if got, ok := qBars[1]["units"].(int); !ok || got != ans {
				t.Fatalf("seed=%d locale=%s Budi question units = %#v, want %d", seed, locale, qBars[1]["units"], ans)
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
