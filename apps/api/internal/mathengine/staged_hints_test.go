package mathengine

import (
	"encoding/json"
	"fmt"
	"strings"
	"testing"
)

var pilotStagedHintTemplates = []string{
	"g1_add_within_20",
	"g1_number_bonds_10",
	"g1_doubles_within_20",
	"g1_make_10_add",
	"g1_add_three_numbers",
	"g1_add_within_100_no_regroup",
	"g1_number_bonds_compose_10",
	"g1_missing_part_10",
	"g1_missing_addend_20",
	"g1_fact_family_10",
	"g1_hots_act_it_out",
	"g2_add_within_1000",
	"g2_mental_add_tens",
	"g2_two_step_coins",
	"g2_mass_compare_kg",
	"g3_add_sub_4digit",
	"g3_money_add_sub",
	"g4_decimal_add_sub",
	"g2_bar_model_compare",
	"g2_bar_model_part_whole",
	"g3_hots_sum_diff",
	"g6_hots_draw_models",
	"g2_unit_fraction_mcq",
	"g2_fraction_shaded",
	"g2_fraction_build",
	"g2_add_like_fractions",
	"g2_sub_like_fractions",
	"g3_simplify_fraction",
	"g3_compare_unlike_frac_mcq",
	"g3_sub_related_fractions",
	"g3_equiv_fraction",
	"g3_fraction_add_input",
	"g4_improper_to_mixed",
	"g4_add_mixed_numbers",
	"g4_mixed_to_improper",
	"g4_fraction_of_set",
	"g5_sub_unlike_fractions",
	"g5_mul_fraction_whole",
	"g5_mul_two_fractions",
	"g5_fraction_add_unlike",
	"g5_frac_to_percent",
	"g6_div_whole_by_frac",
	"g6_fraction_divide",
	"g6_probability_g6",
}

func TestPilotStagedHintsAreBilingualSafeAcrossSeeds(t *testing.T) {
	byCode := make(map[string]bool)
	for _, meta := range Registry() {
		byCode[meta.Code] = true
	}
	for _, code := range pilotStagedHintTemplates {
		if !byCode[code] {
			t.Fatalf("pilot template %q is not registered", code)
		}
		for _, locale := range []string{"en", "id"} {
			for seed := int64(1); seed <= 20; seed++ {
				prob, ok := GenerateByCode(code, seed, locale)
				if !ok {
					t.Fatalf("%s seed %d (%s): generation failed", code, seed, locale)
				}
				stages := prob.Question.StagedHints
				if len(stages) != 3 {
					t.Fatalf("%s seed %d (%s): staged hints = %d, want 3", code, seed, locale, len(stages))
				}
				seen := make(map[string]bool, len(stages))
				for i, hint := range stages {
					if strings.TrimSpace(hint) == "" {
						t.Fatalf("%s seed %d (%s): stage %d is empty", code, seed, locale, i+1)
					}
					if seen[hint] {
						t.Fatalf("%s seed %d (%s): duplicate staged hint %q", code, seed, locale, hint)
					}
					seen[hint] = true
					if strings.Contains(hint, "=") {
						t.Fatalf("%s seed %d (%s): hint contains an equation/result %q", code, seed, locale, hint)
					}
					for _, step := range prob.Solution.Steps {
						if step.Text != "" && strings.Contains(hint, step.Text) {
							t.Fatalf("%s seed %d (%s): hint leaks solution step %q in %q", code, seed, locale, step.Text, hint)
						}
					}
					assertHintDoesNotLeakAnswer(t, code, seed, locale, hint, prob.Solution.CorrectAnswers)
				}

				raw, err := json.Marshal(prob.Question)
				if err != nil {
					t.Fatalf("%s seed %d: marshal question: %v", code, seed, err)
				}
				for _, forbidden := range []string{"correctAnswers", "workedSolution", `"solution"`, `"steps"`} {
					if strings.Contains(string(raw), forbidden) {
						t.Fatalf("%s seed %d (%s): pre-answer payload leaks %s: %s", code, seed, locale, forbidden, string(raw))
					}
				}
			}
		}
	}
}

func assertHintDoesNotLeakAnswer(t *testing.T, code string, seed int64, locale, hint string, answers map[string]string) {
	t.Helper()
	for key, value := range answers {
		if value == "" {
			continue
		}
		if strings.Contains(hint, "= "+value) || strings.Contains(hint, "="+value) {
			t.Fatalf("%s seed %d (%s): hint %q exposes answer %s=%q", code, seed, locale, hint, key, value)
		}
		if key == "answer" && strings.Contains(value, "/") {
			if strings.Contains(hint, value) {
				t.Fatalf("%s seed %d (%s): hint %q exposes fraction answer %q", code, seed, locale, hint, value)
			}
		}
		if num, okNum := answers["numerator"]; okNum {
			if den, okDen := answers["denominator"]; okDen {
				fraction := fmt.Sprintf("%s/%s", num, den)
				if strings.Contains(hint, fraction) {
					t.Fatalf("%s seed %d (%s): hint %q exposes fraction answer %q", code, seed, locale, hint, fraction)
				}
			}
		}
	}
}

func TestStagedHintsHandleRepeatedAndZeroOperands(t *testing.T) {
	cases := []struct {
		name string
		spec StagedHintSpec
	}{
		{"add zero", StagedHintSpec{Kind: "add", A: 0, B: 0}},
		{"add one zero", StagedHintSpec{Kind: "add", A: 5, B: 0}},
		{"add repeated", StagedHintSpec{Kind: "add", A: 4, B: 4}},
		{"add column repeated", StagedHintSpec{Kind: "add_column", A: 25, B: 25}},
		{"add three zero", StagedHintSpec{Kind: "add_three", A: 0, B: 0, C: 0}},
		{"add three repeated", StagedHintSpec{Kind: "add_three", A: 3, B: 3, C: 3}},
		{"two step zero", StagedHintSpec{Kind: "add_sub_two_step", A: 0, B: 0, C: 0}},
		{"number bond zero", StagedHintSpec{Kind: "number_bond", A: 0, Target: 10}},
		{"missing addend zero", StagedHintSpec{Kind: "missing_addend", A: 0, Target: 0}},
		{"decimal zero", StagedHintSpec{Kind: "add_decimal", A: 0, B: 0}},
		{"bar compare zero extra", StagedHintSpec{Kind: "bar_compare", Left: 5, Right: 0, LeftName: LocaleText{EN: "Rina", ID: "Rina"}, RightName: LocaleText{EN: "Budi", ID: "Budi"}}},
		{"bar part whole zero", StagedHintSpec{Kind: "bar_part_whole", Left: 0, Right: 0}},
		{"bar sum diff zero", StagedHintSpec{Kind: "bar_sum_diff", Left: 0, Right: 0}},
		{"bar remaining zero", StagedHintSpec{Kind: "bar_remaining_fraction", N1: 0, D1: 5, Total: 0}},
		{"fraction read zero", StagedHintSpec{Kind: "frac_read_shaded", N1: 0, D1: 4}},
		{"fraction write all", StagedHintSpec{Kind: "frac_write", N1: 4, D1: 4}},
		{"fraction add repeated", StagedHintSpec{Kind: "frac_add_like", N1: 1, D1: 2, N2: 1, D2: 2}},
		{"fraction add zero", StagedHintSpec{Kind: "frac_add_like", N1: 0, D1: 4, N2: 0, D2: 4}},
		{"fraction sub equal", StagedHintSpec{Kind: "frac_sub_like", N1: 2, D1: 4, N2: 2, D2: 4}},
		{"fraction add unlike zero", StagedHintSpec{Kind: "frac_add_unlike", N1: 0, D1: 2, N2: 0, D2: 4}},
		{"fraction simplify repeated", StagedHintSpec{Kind: "frac_simplify", N1: 4, D1: 8}},
		{"fraction mul zero", StagedHintSpec{Kind: "frac_mul", N1: 0, D1: 2, N2: 3, D2: 4}},
		{"fraction div zero", StagedHintSpec{Kind: "frac_div", N1: 0, D1: 2, N2: 1, D2: 4}},
		{"fraction mul whole zero", StagedHintSpec{Kind: "frac_mul_whole", N1: 0, D1: 2, Total: 6}},
		{"fraction div whole zero", StagedHintSpec{Kind: "frac_div_whole", N1: 1, D1: 2, Total: 0}},
		{"fraction of set zero", StagedHintSpec{Kind: "frac_of_set", N1: 0, D1: 4, Total: 0}},
		{"fraction percent zero", StagedHintSpec{Kind: "frac_to_percent", N1: 0, D1: 4}},
		{"fraction probability zero", StagedHintSpec{Kind: "frac_probability", N1: 0, N2: 0}},
		{"fraction compare repeated", StagedHintSpec{Kind: "frac_compare_unit", Dens: []int{2, 2, 2}, CompareGreatest: true}},
		{"fraction compare unlike repeated", StagedHintSpec{Kind: "frac_compare_unlike", Fractions: [][2]int{{1, 2}, {1, 2}, {2, 2}, {3, 2}}, CompareGreatest: false}},
	}
	for _, tc := range cases {
		for _, locale := range []string{"en", "id"} {
			stages := StagedHintsFor(locale, tc.spec)
			if len(stages) != 3 {
				t.Fatalf("%s (%s): staged hints = %d, want 3", tc.name, locale, len(stages))
			}
			seen := map[string]bool{}
			for i, hint := range stages {
				if strings.TrimSpace(hint) == "" {
					t.Fatalf("%s (%s): stage %d empty", tc.name, locale, i+1)
				}
				if seen[hint] {
					t.Fatalf("%s (%s): duplicate stage hint %q", tc.name, locale, hint)
				}
				seen[hint] = true
				if strings.Contains(hint, "=") {
					t.Fatalf("%s (%s): hint contains equation/result: %q", tc.name, locale, hint)
				}
			}
		}
	}
}

func TestStagedHintsSafeFallbackForUnsupportedTemplates(t *testing.T) {
	for _, code := range []string{"g1_sub_within_20", "g3_area_perimeter_rect", "g4_decimal_sub", "g5_volume_cuboid"} {
		prob, ok := GenerateByCode(code, 7, "en")
		if !ok {
			t.Fatalf("missing template %s", code)
		}
		if len(prob.Question.StagedHints) != 0 {
			t.Fatalf("unsupported template %s should not invent staged hints: %v", code, prob.Question.StagedHints)
		}
		if len(prob.Question.Hints) == 0 {
			t.Fatalf("unsupported template %s must keep its existing safe hint", code)
		}
	}
	if got := StagedHintsFor("en", StagedHintSpec{Kind: "unsupported"}); got != nil {
		t.Fatalf("unsupported spec returned generic filler: %v", got)
	}
}

func TestAllTemplatesEitherHaveThreeStagedHintsOrNone(t *testing.T) {
	pilot := make(map[string]bool)
	for _, code := range pilotStagedHintTemplates {
		pilot[code] = true
	}
	for _, meta := range Registry() {
		prob, ok := GenerateByCode(meta.Code, 11, "en")
		if !ok {
			t.Fatalf("generate %s failed", meta.Code)
		}
		if pilot[meta.Code] && len(prob.Question.StagedHints) != 3 {
			t.Fatalf("pilot %s staged hints = %d, want 3", meta.Code, len(prob.Question.StagedHints))
		}
		if len(prob.Question.StagedHints) != 0 && len(prob.Question.StagedHints) != 3 {
			t.Fatalf("%s produced partial staged hints: %v", meta.Code, prob.Question.StagedHints)
		}
	}
}

func TestTwoStepHintsUseNeutralTakeAwayWording(t *testing.T) {
	for _, locale := range []string{"en", "id"} {
		stages := StagedHintsFor(locale, StagedHintSpec{Kind: "add_sub_two_step", A: 10, B: 4, C: 3})
		if len(stages) != 3 {
			t.Fatalf("%s: staged hints = %d, want 3", locale, len(stages))
		}
		final := strings.ToLower(stages[2])
		if strings.Contains(final, "spent") || strings.Contains(final, "dibelanjakan") {
			t.Fatalf("%s: final two-step hint is money-specific: %q", locale, stages[2])
		}
	}
}
