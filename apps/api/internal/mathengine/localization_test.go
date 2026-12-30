package mathengine

import (
	"fmt"
	"regexp"
	"sort"
	"strings"
	"testing"
)

const idLocalizationSeedCount = 200

func problemUserTexts(p GeneratedProblem) []struct {
	field string
	text  string
} {
	out := []struct {
		field string
		text  string
	}{
		{"stem", p.Question.Stem},
		{"ttsText", p.Question.TTSText},
		{"skillName", p.Question.SkillName},
		{"heuristicName", p.Question.HeuristicName},
	}
	for i, h := range p.Question.Hints {
		out = append(out, struct {
			field string
			text  string
		}{fmt.Sprintf("hints[%d]", i), h})
	}
	for _, o := range p.Question.Options {
		out = append(out, struct {
			field string
			text  string
		}{fmt.Sprintf("options[%s]", o.Key), o.Label})
	}
	for _, part := range p.Question.Parts {
		if part.Label != "" {
			out = append(out, struct {
				field string
				text  string
			}{fmt.Sprintf("parts[%s].label", part.Key), part.Label})
		}
		if part.Prefix != "" {
			out = append(out, struct {
				field string
				text  string
			}{fmt.Sprintf("parts[%s].prefix", part.Key), part.Prefix})
		}
		if part.Suffix != "" {
			out = append(out, struct {
				field string
				text  string
			}{fmt.Sprintf("parts[%s].suffix", part.Key), part.Suffix})
		}
	}
	for i, st := range p.Solution.Steps {
		out = append(out, struct {
			field string
			text  string
		}{fmt.Sprintf("steps[%d]", i), st.Text})
	}
	keys := make([]string, 0, len(p.Solution.CorrectAnswers))
	for k := range p.Solution.CorrectAnswers {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	for _, k := range keys {
		out = append(out, struct {
			field string
			text  string
		}{fmt.Sprintf("correctAnswers[%s]", k), p.Solution.CorrectAnswers[k]})
	}
	return out
}

func TestIndonesianTemplateTextHasNoEnglishLeakage(t *testing.T) {
	forbidden := []struct {
		name string
		re   *regexp.Regexp
	}{
		{"greater than", regexp.MustCompile(`(?i)\bgreater than\b`)},
		{"area", regexp.MustCompile(`(?i)\barea\b`)},
		{"perimeter", regexp.MustCompile(`(?i)\bperimeter\b`)},
		{"no remainder", regexp.MustCompile(`(?i)\bno remainder\b`)},
		{"GCF(", regexp.MustCompile(`(?i)\bGCF\(`)},
		{"units (plural)", regexp.MustCompile(`(?i)\bunits\b`)},
		{"liters", regexp.MustCompile(`(?i)\bliters\b`)},
		{"hours", regexp.MustCompile(`(?i)\bhours\b`)},
		{"short hour option", regexp.MustCompile(`(?i)\b\d+ h\b`)},
		{"If all", regexp.MustCompile(`(?i)\bif all\b`)},
		{"Extra wheels", regexp.MustCompile(`(?i)\bextra wheels\b`)},
		{"rovers (plural)", regexp.MustCompile(`(?i)\brovers\b`)},
		{"wheels", regexp.MustCompile(`(?i)\bwheels\b`)},
		{"and", regexp.MustCompile(`(?i)\band\b`)},
		{"short weekday in a sentence", regexp.MustCompile(`(?i)\bhari (?:Sen|Sel|Rab|Kam|Jum|Sab|Min)\b`)},
		{"remainder abbreviation R", regexp.MustCompile(`\d R \d`)},
	}

	combinedForbidden := regexp.MustCompile(`(?i)\bgreater than\b|\barea\b|\bperimeter\b|\bno remainder\b|\bGCF\(|\bunits\b|\bliters\b|\bhours\b|\b\d+ h\b|\bif all\b|\bextra wheels\b|\brovers\b|\bwheels\b|\band\b|\bhari (?:Sen|Sel|Rab|Kam|Jum|Sab|Min)\b|\d R \d`)

	for _, meta := range Registry() {
		meta := meta
		t.Run(meta.Code, func(t *testing.T) {
			t.Parallel()
			for seed := int64(0); seed < idLocalizationSeedCount; seed++ {
				prob, ok := GenerateByCode(meta.Code, seed, "id")
				if !ok {
					t.Fatalf("GenerateByCode(%s, %d, id) failed", meta.Code, seed)
				}
				for _, item := range problemUserTexts(prob) {
					if !combinedForbidden.MatchString(item.text) {
						continue
					}
					for _, bad := range forbidden {
						if loc := bad.re.FindStringIndex(item.text); loc != nil {
							t.Fatalf(
								"seed %d %s leaks English %q (%q) in %q",
								seed, item.field, item.text[loc[0]:loc[1]], bad.name, item.text,
							)
						}
					}
				}
			}
		})
	}
}

func TestIndonesianTemplateTextUsesCommaDecimals(t *testing.T) {
	multiDotToken := regexp.MustCompile(`\d+(?:\.\d+)+`)

	for _, meta := range Registry() {
		meta := meta
		t.Run(meta.Code, func(t *testing.T) {
			t.Parallel()
			for seed := int64(0); seed < idLocalizationSeedCount; seed++ {
				prob, ok := GenerateByCode(meta.Code, seed, "id")
				if !ok {
					t.Fatalf("GenerateByCode(%s, %d, id) failed", meta.Code, seed)
				}
				for _, item := range problemUserTexts(prob) {
					for _, token := range multiDotToken.FindAllString(item.text, -1) {
						groups := strings.Split(token, ".")
						validThousands := true
						for _, group := range groups[1:] {
							if len(group) != 3 {
								validThousands = false
								break
							}
						}
						if !validThousands {
							t.Fatalf(
								"seed %d %s uses dot decimal %q in %q",
								seed, item.field, token, item.text,
							)
						}
					}
				}
			}
		})
	}
}

func TestAffectedTemplatesKeepEnglishTextAndUseIndonesianText(t *testing.T) {
	for seed := int64(0); seed < idLocalizationSeedCount; seed++ {
		{
			// Shared examples with deterministic values for easier assertions.
			generate := func(code string, locale string) GeneratedProblem {
				t.Helper()
				p, ok := GenerateByCode(code, seed, locale)
				if !ok {
					t.Fatalf("GenerateByCode(%s, %d, %s) failed", code, seed, locale)
				}
				return p
			}

			cmpEN := generate("g1_compare_numbers_mcq", "en")
			if !strings.Contains(cmpEN.Solution.Steps[0].Text, " is greater than ") {
				t.Fatalf("g1_compare_numbers_mcq EN step changed: %q", cmpEN.Solution.Steps[0].Text)
			}
			cmpID := generate("g1_compare_numbers_mcq", "id")
			if !strings.Contains(cmpID.Solution.Steps[0].Text, " lebih besar dari ") {
				t.Fatalf("g1_compare_numbers_mcq ID step missing Indonesian: %q", cmpID.Solution.Steps[0].Text)
			}

			areaEN := generate("g3_area_perimeter_rect", "en")
			if !strings.HasPrefix(areaEN.Solution.Steps[0].Text, "Area = ") ||
				!strings.HasPrefix(areaEN.Solution.Steps[1].Text, "Perimeter = ") {
				t.Fatalf("g3_area_perimeter_rect EN steps changed: %q / %q", areaEN.Solution.Steps[0].Text, areaEN.Solution.Steps[1].Text)
			}
			areaID := generate("g3_area_perimeter_rect", "id")
			if !strings.HasPrefix(areaID.Solution.Steps[0].Text, "Luas = ") ||
				!strings.HasPrefix(areaID.Solution.Steps[1].Text, "Keliling = ") {
				t.Fatalf("g3_area_perimeter_rect ID steps not localized: %q / %q", areaID.Solution.Steps[0].Text, areaID.Solution.Steps[1].Text)
			}

			multEN := generate("g3_multiple_mcq", "en")
			if !strings.HasSuffix(multEN.Solution.Steps[0].Text, " (no remainder)") {
				t.Fatalf("g3_multiple_mcq EN step changed: %q", multEN.Solution.Steps[0].Text)
			}
			multID := generate("g3_multiple_mcq", "id")
			if !strings.HasSuffix(multID.Solution.Steps[0].Text, " (tanpa sisa)") {
				t.Fatalf("g3_multiple_mcq ID step not localized: %q", multID.Solution.Steps[0].Text)
			}

			gcfEN := generate("g4_gcf_two_numbers", "en")
			if !strings.HasPrefix(gcfEN.Solution.Steps[0].Text, "GCF(") {
				t.Fatalf("g4_gcf_two_numbers EN step changed: %q", gcfEN.Solution.Steps[0].Text)
			}
			gcfID := generate("g4_gcf_two_numbers", "id")
			if !strings.HasPrefix(gcfID.Solution.Steps[0].Text, "FPB(") {
				t.Fatalf("g4_gcf_two_numbers ID step not localized: %q", gcfID.Solution.Steps[0].Text)
			}

			ratioEN := generate("g5_ratio_word_problem", "en")
			if !strings.Contains(ratioEN.Solution.Steps[0].Text, " units → 1 unit = ") ||
				!strings.Contains(ratioEN.Question.Hints[0], "1 unit") {
				t.Fatalf("g5_ratio_word_problem EN changed: %q / %q", ratioEN.Solution.Steps[0].Text, ratioEN.Question.Hints[0])
			}
			ratioID := generate("g5_ratio_word_problem", "id")
			if !strings.Contains(ratioID.Solution.Steps[0].Text, " bagian → 1 bagian = ") ||
				!strings.Contains(ratioID.Question.Hints[0], "1 bagian") {
				t.Fatalf("g5_ratio_word_problem ID not localized: %q / %q", ratioID.Solution.Steps[0].Text, ratioID.Question.Hints[0])
			}

			rateEN := generate("g5_unit_conversion_rate", "en")
			if !strings.HasSuffix(rateEN.Solution.Steps[0].Text, " liters") {
				t.Fatalf("g5_unit_conversion_rate EN step changed: %q", rateEN.Solution.Steps[0].Text)
			}
			rateID := generate("g5_unit_conversion_rate", "id")
			if !strings.HasSuffix(rateID.Solution.Steps[0].Text, " liter") {
				t.Fatalf("g5_unit_conversion_rate ID step not localized: %q", rateID.Solution.Steps[0].Text)
			}

			suppEN := generate("g6_supposition_hots", "en")
			if !strings.HasPrefix(suppEN.Solution.Steps[0].Text, "If all ") ||
				!strings.Contains(suppEN.Solution.Steps[0].Text, " were 2-wheel: ") ||
				!strings.HasSuffix(suppEN.Solution.Steps[0].Text, " wheels") ||
				!strings.HasPrefix(suppEN.Solution.Steps[1].Text, "Extra wheels: ") ||
				!strings.HasSuffix(suppEN.Solution.Steps[1].Text, " rovers") {
				t.Fatalf("g6_supposition_hots EN steps changed: %q / %q", suppEN.Solution.Steps[0].Text, suppEN.Solution.Steps[1].Text)
			}
			suppID := generate("g6_supposition_hots", "id")
			if !strings.HasPrefix(suppID.Solution.Steps[0].Text, "Jika semua ") ||
				!strings.Contains(suppID.Solution.Steps[0].Text, " beroda 2: ") ||
				!strings.HasSuffix(suppID.Solution.Steps[0].Text, " roda") ||
				!strings.HasPrefix(suppID.Solution.Steps[1].Text, "Roda tambahan: ") ||
				!strings.HasSuffix(suppID.Solution.Steps[1].Text, " rover") {
				t.Fatalf("g6_supposition_hots ID steps not localized: %q / %q", suppID.Solution.Steps[0].Text, suppID.Solution.Steps[1].Text)
			}

			speedEN := generate("g6_speed_time_mcq", "en")
			if !strings.HasSuffix(speedEN.Solution.Steps[0].Text, " hours") {
				t.Fatalf("g6_speed_time_mcq EN step changed: %q", speedEN.Solution.Steps[0].Text)
			}
			for _, opt := range speedEN.Question.Options {
				if !strings.HasSuffix(opt.Label, " h") {
					t.Fatalf("g6_speed_time_mcq EN option changed: %q", opt.Label)
				}
			}
			speedID := generate("g6_speed_time_mcq", "id")
			if !strings.HasSuffix(speedID.Solution.Steps[0].Text, " jam") {
				t.Fatalf("g6_speed_time_mcq ID step not localized: %q", speedID.Solution.Steps[0].Text)
			}
			for _, opt := range speedID.Question.Options {
				if !strings.HasSuffix(opt.Label, " jam") {
					t.Fatalf("g6_speed_time_mcq ID option not localized: %q", opt.Label)
				}
			}

			modelsEN := generate("g6_hots_draw_models", "en")
			if !strings.HasPrefix(modelsEN.Solution.Steps[0].Text, "3 units = ") ||
				!strings.Contains(modelsEN.Solution.Steps[0].Text, " → 1 unit = ") ||
				!strings.Contains(modelsEN.Solution.Steps[0].Text, " → 5 units = ") {
				t.Fatalf("g6_hots_draw_models EN step changed: %q", modelsEN.Solution.Steps[0].Text)
			}
			modelsID := generate("g6_hots_draw_models", "id")
			if !strings.HasPrefix(modelsID.Solution.Steps[0].Text, "3 bagian = ") ||
				!strings.Contains(modelsID.Solution.Steps[0].Text, " → 1 bagian = ") ||
				!strings.Contains(modelsID.Solution.Steps[0].Text, " → 5 bagian = ") {
				t.Fatalf("g6_hots_draw_models ID step not localized: %q", modelsID.Solution.Steps[0].Text)
			}

			addEN := generate("g4_decimal_add_sub", "en")
			addID := generate("g4_decimal_add_sub", "id")
			addStepEN := addEN.Solution.Steps[0].Text
			addStepID := addID.Solution.Steps[0].Text
			if !strings.Contains(addStepEN, ".") || strings.Contains(addStepEN, ",") {
				t.Fatalf("g4_decimal_add_sub EN step changed: %q", addStepEN)
			}
			if strings.Contains(addStepID, ".") {
				t.Fatalf("g4_decimal_add_sub ID step uses dot: %q", addStepID)
			}
			addENResult := strings.TrimSuffix(strings.Split(addStepEN, " = ")[1], " km")
			if addEN.Solution.CorrectAnswers["answer"] != addENResult {
				t.Fatalf("g4_decimal_add_sub EN answer changed: %q vs step %q", addEN.Solution.CorrectAnswers["answer"], addENResult)
			}
			if addID.Solution.CorrectAnswers["answer"] != formatLocaleDecimal(addENResult, "id") {
				t.Fatalf("g4_decimal_add_sub ID answer mismatch: %q", addID.Solution.CorrectAnswers["answer"])
			}

			mulEN := generate("g4_decimal_mul_10", "en")
			mulID := generate("g4_decimal_mul_10", "id")
			mulStepEN := mulEN.Solution.Steps[0].Text
			mulStepID := mulID.Solution.Steps[0].Text
			if !strings.Contains(mulStepEN, ".") || strings.Contains(mulStepID, ".") {
				t.Fatalf("g4_decimal_mul_10 decimal separators wrong: EN=%q ID=%q", mulStepEN, mulStepID)
			}
			mulENResult := strings.TrimSuffix(strings.Split(mulStepEN, " = ")[1], " kg")
			if mulEN.Solution.CorrectAnswers["answer"] != mulENResult {
				t.Fatalf("g4_decimal_mul_10 EN answer changed: %q vs step %q", mulEN.Solution.CorrectAnswers["answer"], mulENResult)
			}
			if mulID.Solution.CorrectAnswers["answer"] != formatLocaleDecimal(mulENResult, "id") {
				t.Fatalf("g4_decimal_mul_10 ID answer mismatch: %q", mulID.Solution.CorrectAnswers["answer"])
			}

			mulPow10EN := generate("g5_dec_mul_pow10", "en")
			mulPow10ID := generate("g5_dec_mul_pow10", "id")
			mulPow10StepEN := mulPow10EN.Solution.Steps[0].Text
			mulPow10StepID := mulPow10ID.Solution.Steps[0].Text
			if !strings.Contains(mulPow10EN.Question.Stem, ".") || strings.Contains(mulPow10ID.Question.Stem, ".") {
				t.Fatalf("g5_dec_mul_pow10 stem decimal separators wrong: EN=%q ID=%q", mulPow10EN.Question.Stem, mulPow10ID.Question.Stem)
			}
			if strings.Contains(mulPow10StepID, ".") {
				t.Fatalf("g5_dec_mul_pow10 ID step uses dot: %q", mulPow10StepID)
			}
			mulPow10ENResult := strings.Split(mulPow10StepEN, " = ")[1]
			if mulPow10EN.Solution.CorrectAnswers["answer"] != mulPow10ENResult {
				t.Fatalf("g5_dec_mul_pow10 EN answer changed: %q vs step %q", mulPow10EN.Solution.CorrectAnswers["answer"], mulPow10ENResult)
			}
			if mulPow10ID.Solution.CorrectAnswers["answer"] != formatLocaleDecimal(mulPow10ENResult, "id") {
				t.Fatalf("g5_dec_mul_pow10 ID answer mismatch: %q", mulPow10ID.Solution.CorrectAnswers["answer"])
			}

			divPow10EN := generate("g5_dec_div_pow10", "en")
			divPow10ID := generate("g5_dec_div_pow10", "id")
			divPow10StepEN := divPow10EN.Solution.Steps[0].Text
			divPow10StepID := divPow10ID.Solution.Steps[0].Text
			if strings.Contains(divPow10StepEN, ",") || strings.Contains(divPow10StepID, ".") {
				t.Fatalf("g5_dec_div_pow10 decimal separators wrong: EN=%q ID=%q", divPow10StepEN, divPow10StepID)
			}
			divPow10ENResult := strings.Split(divPow10StepEN, " = ")[1]
			if divPow10EN.Solution.CorrectAnswers["answer"] != divPow10ENResult {
				t.Fatalf("g5_dec_div_pow10 EN answer changed: %q vs step %q", divPow10EN.Solution.CorrectAnswers["answer"], divPow10ENResult)
			}
			if divPow10ID.Solution.CorrectAnswers["answer"] != formatLocaleDecimal(divPow10ENResult, "id") {
				t.Fatalf("g5_dec_div_pow10 ID answer mismatch: %q", divPow10ID.Solution.CorrectAnswers["answer"])
			}

			discEN := generate("g6_percent_discount_orig", "en")
			if !strings.Contains(discEN.Solution.Steps[0].Text, " ÷ 0.8 = ") {
				t.Fatalf("g6_percent_discount_orig EN step changed: %q", discEN.Solution.Steps[0].Text)
			}
			discID := generate("g6_percent_discount_orig", "id")
			if !strings.Contains(discID.Solution.Steps[0].Text, " ÷ 0,8 = ") {
				t.Fatalf("g6_percent_discount_orig ID step not localized: %q", discID.Solution.Steps[0].Text)
			}

			roundEN := generate("g4_decimal_round_tenth", "en")
			roundID := generate("g4_decimal_round_tenth", "id")
			if !strings.Contains(roundEN.Solution.CorrectAnswers["answer"], ".") {
				t.Fatalf("g4_decimal_round_tenth EN answer changed: %q", roundEN.Solution.CorrectAnswers["answer"])
			}
			if strings.Contains(roundID.Solution.CorrectAnswers["answer"], ".") {
				t.Fatalf("g4_decimal_round_tenth ID answer uses dot: %q", roundID.Solution.CorrectAnswers["answer"])
			}
			if roundID.Solution.CorrectAnswers["answer"] != formatLocaleDecimal(roundEN.Solution.CorrectAnswers["answer"], "id") {
				t.Fatalf("g4_decimal_round_tenth ID answer mismatch: %q", roundID.Solution.CorrectAnswers["answer"])
			}
		}
	}
}
