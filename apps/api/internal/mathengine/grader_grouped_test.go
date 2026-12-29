package mathengine

import (
	"strconv"
	"testing"
)

func formatGroupedInt(n int64, sep string) string {
	digits := strconv.FormatInt(n, 10)
	if len(digits) <= 3 {
		return digits
	}
	first := len(digits) % 3
	if first == 0 {
		first = 3
	}
	out := digits[:first]
	for i := first; i < len(digits); i += 3 {
		out += sep + digits[i:i+3]
	}
	return out
}

func copyCorrectAnswers(answers map[string]string) map[string]string {
	copied := make(map[string]string, len(answers))
	for k, v := range answers {
		copied[k] = v
	}
	return copied
}

func TestGroupedThousandsAcceptedForAllRegistryWholeNumbers(t *testing.T) {
	affectedTemplates := map[string]bool{
		"g3_add_sub_4digit":       true,
		"g3_round_nearest_100":    true,
		"g3_km_to_m":              true,
		"g3_litres_ml_convert":    true,
		"g3_sub_4digit":           true,
		"g3_mul_3x1":              true,
		"g3_place_value_10000":    true,
		"g3_hots_simplify":        true,
		"g4_round_nearest_1000":   true,
		"g4_mul_4x1":              true,
		"g4_place_value_100k":     true,
		"g5_millions_place_value": true,
		"g5_cube_volume":          true,
		"g5_dec_mul_pow10":        true,
		"g6_quarter_circle_area":  true,
		"g6_circle_area":          true,
		"g6_composite_circle":     true,
	}

	registryCodes := make(map[string]bool)
	for _, meta := range Registry() {
		meta := meta
		registryCodes[meta.Code] = true
		mustProduceLarge := affectedTemplates[meta.Code]
		t.Run(meta.Code, func(t *testing.T) {
			t.Parallel()
			seenLarge := false
			for _, locale := range []string{"en", "id"} {
				for seed := int64(0); seed < 200; seed++ {
					prob, ok := GenerateByCode(meta.Code, seed, locale)
					if !ok {
						t.Fatalf("GenerateByCode(%s, %d, %s) failed", meta.Code, seed, locale)
					}
					if prob.GradingStrategy != "exact_numeric" && prob.GradingStrategy != "exact_multi_numeric" {
						if seed == 0 {
							break
						}
						continue
					}
					for key, expected := range prob.Solution.CorrectAnswers {
						n, err := strconv.ParseInt(normalizeToken(expected), 10, 64)
						if err != nil || n < 1000 {
							continue
						}
						for _, sep := range []string{".", ","} {
							submitted := copyCorrectAnswers(prob.Solution.CorrectAnswers)
							submitted[key] = formatGroupedInt(n, sep)
							if !Grade(prob, submitted).IsCorrect {
								t.Fatalf("%s (%s seed=%d): grouped %q rejected for %s=%q",
									meta.Code, locale, seed, submitted[key], key, expected)
							}
						}
						seenLarge = true
					}
				}
			}
			if mustProduceLarge && !seenLarge {
				t.Errorf("affected template %s did not produce a whole-number answer >= 1000 to test", meta.Code)
			}
		})
	}
	for code := range affectedTemplates {
		if !registryCodes[code] {
			t.Errorf("affected template %s missing from Registry()", code)
		}
	}
}

func TestGroupedThousandsExplicitCases(t *testing.T) {
	numericProblem := func(expected string) GeneratedProblem {
		return GeneratedProblem{
			Solution:        WorkedSolution{CorrectAnswers: map[string]string{"answer": expected}},
			GradingStrategy: "exact_numeric",
		}
	}

	cases := []struct {
		name      string
		expected  string
		submitted string
		want      bool
	}{
		{name: "id grouped 2000", expected: "2000", submitted: "2.000", want: true},
		{name: "en grouped 2000", expected: "2000", submitted: "2,000", want: true},
		{name: "ungrouped 2000", expected: "2000", submitted: "2000", want: true},
		{name: "padded grouped 2000", expected: "2000", submitted: " 2.000 ", want: true},
		{name: "grouped millions dot", expected: "1250000", submitted: "1.250.000", want: true},
		{name: "grouped millions comma", expected: "1250000", submitted: "1,250,000", want: true},
		{name: "grouped ten millions", expected: "12345678", submitted: "12.345.678", want: true},
		{name: "grouped ten millions comma", expected: "12345678", submitted: "12,345,678", want: true},
		{name: "bad grouped 20.00", expected: "2000", submitted: "20.00", want: false},
		{name: "bad grouped 2.0000", expected: "2000", submitted: "2.0000", want: false},
		{name: "bad grouped 2,00.0", expected: "2000", submitted: "2,00.0", want: false},
		{name: "bad grouped 2.00.0", expected: "2000", submitted: "2.00.0", want: false},
		{name: "bad grouped 2,0000", expected: "2000", submitted: "2,0000", want: false},
		{name: "bad grouped internal space", expected: "2000", submitted: "2.0 00", want: false},
		{name: "spaced decimal control", expected: "2000", submitted: "2 000", want: true},
		{name: "mixed grouped millions dot-comma", expected: "1250000", submitted: "1.250,000", want: false},
		{name: "mixed grouped millions comma-dot", expected: "1250000", submitted: "1,250.000", want: false},
		{name: "bad grouped millions", expected: "1250000", submitted: "12.50.000", want: false},
		{name: "grouped 1000 dot", expected: "1000", submitted: "1.000", want: true},
		{name: "grouped 1000 comma", expected: "1000", submitted: "1,000", want: true},
		{name: "wrong grouped 1000", expected: "1000", submitted: "0.100", want: false},
		{name: "below 1000 grouped-like rejected as wrong", expected: "999", submitted: "9.99", want: false},
		// Deliberate choice: decimal reading stays first, so trailing zeros after
		// a separator are decimal-equivalent to small whole-number answers.
		// "2.000" for 2 remains accepted as decimal 2.000 == 2, exactly as before.
		{name: "small whole number decimal trailing zeros dot", expected: "2", submitted: "2.000", want: true},
		{name: "small whole number decimal trailing zeros comma", expected: "2", submitted: "2,000", want: true},
		{name: "small whole number decimal", expected: "2", submitted: "2.0", want: true},
		{name: "small whole number comma decimal", expected: "2", submitted: "2,0", want: true},
		{name: "decimal expected keeps dot input", expected: "3.5", submitted: "3.5", want: true},
		{name: "decimal expected keeps comma input", expected: "3.5", submitted: "3,5", want: true},
		{name: "decimal expected trailing zero dot", expected: "3.5", submitted: "3.50", want: true},
		{name: "decimal expected trailing zero comma", expected: "3.5", submitted: "3,50", want: true},
		{name: "decimal expected rejects other value", expected: "3.5", submitted: "35", want: false},
		// Decimal reading first keeps "1.250" as 1.25 for expected 1.25.
		{name: "decimal 1.25 accepts 1.250 as decimal", expected: "1.25", submitted: "1.250", want: true},
		{name: "decimal 1.25 accepts 1,250 as decimal", expected: "1.25", submitted: "1,250", want: true},
		{name: "decimal 1.25 rejects 1250", expected: "1.25", submitted: "1250", want: false},
		{name: "whole 1250 accepts grouped 1.250", expected: "1250", submitted: "1.250", want: true},
		{name: "whole 1250 accepts grouped 1,250", expected: "1250", submitted: "1,250", want: true},
		{name: "whole 1250 rejects 1.25", expected: "1250", submitted: "1.25", want: false},
		{name: "decimal template style answer trailing zeros", expected: "2.0", submitted: "2.000", want: true},
		{name: "decimal template style answer comma", expected: "2.0", submitted: "2,000", want: true},
		{name: "large integer exact round down rejected", expected: "9007199254740992", submitted: "9.007.199.254.740.993", want: false},
		{name: "large integer exact match accepted", expected: "9007199254740993", submitted: "9.007.199.254.740.993", want: true},
		{name: "large integer grouped exact round down accepted", expected: "9007199254740992", submitted: "9.007.199.254.740.992", want: true},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			prob := numericProblem(tc.expected)
			got := Grade(prob, map[string]string{"answer": tc.submitted}).IsCorrect
			if got != tc.want {
				t.Fatalf("Grade(expected=%q, submitted=%q) = %t, want %t", tc.expected, tc.submitted, got, tc.want)
			}
		})
	}
}

func TestGroupedThousandsOtherStrategiesUnchanged(t *testing.T) {
	multiPart := GeneratedProblem{
		Solution:        WorkedSolution{CorrectAnswers: map[string]string{"a": "2000", "b": "3.5"}},
		GradingStrategy: "exact_multi_numeric",
	}
	if !Grade(multiPart, map[string]string{"a": "2.000", "b": "3,5"}).IsCorrect {
		t.Fatal("expected grouped multi-part answers to grade correct")
	}
	if Grade(multiPart, map[string]string{"a": "20.00", "b": "3,5"}).IsCorrect {
		t.Fatal("expected badly grouped multi-part answer to grade wrong")
	}

	orderIndependent := GeneratedProblem{
		Solution:        WorkedSolution{CorrectAnswers: map[string]string{"a": "2000", "b": "3000"}},
		GradingStrategy: "exact_numeric",
		OrderIndep:      true,
	}
	if !Grade(orderIndependent, map[string]string{"a": "3,000", "b": "2.000"}).IsCorrect {
		t.Fatal("expected grouped answers in any order to grade correct")
	}
	if Grade(orderIndependent, map[string]string{"a": "3,000", "b": "20.00"}).IsCorrect {
		t.Fatal("expected badly grouped order-independent answer to grade wrong")
	}
	orderIndependentGrouped := GeneratedProblem{
		Solution:        WorkedSolution{CorrectAnswers: map[string]string{"a": "1010", "b": "10000"}},
		GradingStrategy: "exact_numeric",
		OrderIndep:      true,
	}
	if !Grade(orderIndependentGrouped, map[string]string{"a": "1.010", "b": "10.000"}).IsCorrect {
		t.Fatal("expected order-independent grouped multisets to grade correct")
	}
	if !Grade(orderIndependentGrouped, map[string]string{"a": "10,000", "b": "1,010"}).IsCorrect {
		t.Fatal("expected order-independent grouped multiset in any key order to grade correct")
	}
	if Grade(orderIndependentGrouped, map[string]string{"a": "1.010", "b": "20.000"}).IsCorrect {
		t.Fatal("expected order-independent wrong grouped multiset to grade wrong")
	}

	textProblem := GeneratedProblem{
		Solution:        WorkedSolution{CorrectAnswers: map[string]string{"answer": "jakarta"}},
		GradingStrategy: "text_exact",
	}
	if !Grade(textProblem, map[string]string{"answer": " Jakarta "}).IsCorrect {
		t.Fatal("expected text_exact to remain case-insensitive")
	}
	if Grade(textProblem, map[string]string{"answer": "bandung"}).IsCorrect {
		t.Fatal("expected text_exact to reject wrong text")
	}

	mcqProblem := GeneratedProblem{
		Solution:        WorkedSolution{CorrectAnswers: map[string]string{"choice": "B"}},
		GradingStrategy: "mcq",
	}
	if !Grade(mcqProblem, map[string]string{"choice": "b"}).IsCorrect {
		t.Fatal("expected mcq to remain case-insensitive")
	}
	if Grade(mcqProblem, map[string]string{"choice": "A"}).IsCorrect {
		t.Fatal("expected mcq to reject wrong choice")
	}
}
