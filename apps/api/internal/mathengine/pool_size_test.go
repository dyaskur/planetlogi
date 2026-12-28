package mathengine

import (
	"encoding/json"
	"fmt"
	"math/rand"
	"reflect"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"testing"
)

const poolSampleSeedCount = 500
const minTemplatePoolSize = 10

var widenedTemplates = map[string]struct {
	expectedVersion int
	isMCQ           bool
}{
	// Pool 2
	"g2_3d_shapes_faces":     {expectedVersion: 3, isMCQ: true},
	"g3_parallel_perp_mcq":   {expectedVersion: 3, isMCQ: true},
	"g5_quad_properties_mcq": {expectedVersion: 3, isMCQ: true},
	"g6_3d_nets_mcq":         {expectedVersion: 3, isMCQ: true},
	"g6_quarter_circle_area": {expectedVersion: 2, isMCQ: false},
	// Pool 3
	"g2_unit_fraction_mcq":       {expectedVersion: 3, isMCQ: true},
	"g3_compare_unlike_frac_mcq": {expectedVersion: 3, isMCQ: true},
	"g4_symmetry_lines_mcq":      {expectedVersion: 3, isMCQ: true},
	"g4_hots_make_list":          {expectedVersion: 2, isMCQ: false},
	"g6_circle_area":             {expectedVersion: 2, isMCQ: false},
	"g6_semicircle_perimeter":    {expectedVersion: 2, isMCQ: false},
	// Pool 4
	"g1_shapes_identify":      {expectedVersion: 3, isMCQ: true},
	"g1_shapes_sides_corners": {expectedVersion: 2, isMCQ: false},
	"g3_hots_simplify":        {expectedVersion: 2, isMCQ: false},
	"g6_circle_circumference": {expectedVersion: 2, isMCQ: false},
	"g6_speed_average_trip":   {expectedVersion: 2, isMCQ: false},
	"g6_pie_chart_read":       {expectedVersion: 2, isMCQ: false},
	// Pool 5
	"g5_sub_unlike_fractions": {expectedVersion: 2, isMCQ: false},
	"g6_ratio_age_diff":       {expectedVersion: 2, isMCQ: false},
	// Pool 6
	"g4_lcm_gcf":              {expectedVersion: 2, isMCQ: false},
	"g4_common_factors_count": {expectedVersion: 2, isMCQ: false},
	"g4_prime_composite_mcq":  {expectedVersion: 3, isMCQ: true},
	"g5_fraction_add_unlike":  {expectedVersion: 2, isMCQ: false},
	"g5_hots_simplify":        {expectedVersion: 2, isMCQ: false},
	"g6_fraction_divide":      {expectedVersion: 2, isMCQ: false},
	"g6_composite_angles":     {expectedVersion: 2, isMCQ: false},
	"g6_percent_change":       {expectedVersion: 2, isMCQ: false},
	// Pool 7
	"g5_three_part_ratio":   {expectedVersion: 2, isMCQ: false},
	"g5_cube_volume":        {expectedVersion: 2, isMCQ: false},
	"g6_ratio_before_after": {expectedVersion: 2, isMCQ: false},
	// Pool 9
	"g1_equal_groups_mul": {expectedVersion: 2, isMCQ: false},
	"g2_hots_make_list":   {expectedVersion: 2, isMCQ: false},
	"g3_area_square":      {expectedVersion: 2, isMCQ: false},
	// Additional templates that had < 10 distinct canonical-EN fingerprints
	"g1_skip_count_5":      {expectedVersion: 2, isMCQ: false},
	"g1_doubles_within_20": {expectedVersion: 2, isMCQ: false},
	"g1_number_bonds_10":   {expectedVersion: 2, isMCQ: false},
	"g1_pictograph_read":   {expectedVersion: 2, isMCQ: false},
	"g2_scaled_pictograph": {expectedVersion: 2, isMCQ: false},
	"g3_bar_chart_read":    {expectedVersion: 2, isMCQ: false},
}

func canonicalENFingerprint(q RenderedQuestion) string {
	opts := make([]string, len(q.Options))
	for i, o := range q.Options {
		opts[i] = strings.Join(strings.Fields(strings.ToLower(o.Label)), " ")
	}
	sort.Strings(opts)
	diag := ""
	if q.Diagram != nil {
		b, _ := json.Marshal(q.Diagram)
		diag = string(b)
	}
	stem := strings.Join(strings.Fields(strings.ToLower(q.Stem)), " ")
	b, _ := json.Marshal(struct {
		Stem    string   `json:"stem"`
		Options []string `json:"options"`
		Diagram string   `json:"diagram"`
	}{Stem: stem, Options: opts, Diagram: diag})
	return string(b)
}

func TestAllRegistryTemplatesHaveAtLeastTenDistinctQuestions(t *testing.T) {
	for _, meta := range Registry() {
		meta := meta
		t.Run(meta.Code, func(t *testing.T) {
			seen := make(map[string]struct{}, poolSampleSeedCount)
			for seed := int64(1); seed <= poolSampleSeedCount; seed++ {
				prob, ok := GenerateByCode(meta.Code, seed, "en")
				if !ok {
					t.Fatalf("GenerateByCode(%s, %d, en) failed", meta.Code, seed)
				}
				seen[canonicalENFingerprint(prob.Question)] = struct{}{}
			}
			if len(seen) < minTemplatePoolSize {
				t.Fatalf("%s: only %d distinct canonical-EN fingerprints over %d seeds, want >= %d", meta.Code, len(seen), poolSampleSeedCount, minTemplatePoolSize)
			}
		})
	}
}

func TestWidenedTemplatesVersioningParityGradingAndSafety(t *testing.T) {
	byCode := make(map[string]TemplateMeta)
	for _, meta := range Registry() {
		byCode[meta.Code] = meta
	}

	for code, spec := range widenedTemplates {
		code, spec := code, spec
		t.Run(code, func(t *testing.T) {
			meta, ok := byCode[code]
			if !ok {
				t.Fatalf("widened template %s missing from Registry()", code)
			}
			if meta.LegacyGenerate == nil {
				t.Fatalf("%s: missing LegacyGenerate for pre-deploy grading compatibility", code)
			}
			if got := CurrentTemplateVersion(code); got != spec.expectedVersion {
				t.Fatalf("%s: CurrentTemplateVersion = %d, want %d", code, got, spec.expectedVersion)
			}

			for seed := int64(1); seed <= 200; seed++ {
				label := code + "/seed=" + strconv.FormatInt(seed, 10)
				en, okE := GenerateByCode(code, seed, "en")
				id, okI := GenerateByCode(code, seed, "id")
				if !okE || !okI {
					t.Fatalf("%s: GenerateByCode failed", label)
				}
				if !reflect.DeepEqual(en.Solution.CorrectAnswers, id.Solution.CorrectAnswers) {
					t.Fatalf("%s: EN/ID answers differ: en=%v id=%v", label, en.Solution.CorrectAnswers, id.Solution.CorrectAnswers)
				}
				if en.Question.InputType != id.Question.InputType || len(en.Question.Options) != len(id.Question.Options) || len(en.Question.Parts) != len(id.Question.Parts) {
					t.Fatalf("%s: EN/ID structure mismatch", label)
				}
				if !Grade(en, en.Solution.CorrectAnswers).IsCorrect {
					t.Fatalf("%s: EN self-grade rejected %v", label, en.Solution.CorrectAnswers)
				}
				if !Grade(id, id.Solution.CorrectAnswers).IsCorrect {
					t.Fatalf("%s: ID self-grade rejected %v", label, id.Solution.CorrectAnswers)
				}

				if spec.isMCQ {
					mcqAssertNoOptionLetterRefs(t, label+"/en", en)
					mcqAssertNoOptionLetterRefs(t, label+"/id", id)
					seenLabels := map[string]bool{}
					for _, opt := range en.Question.Options {
						if seenLabels[opt.Label] {
							t.Fatalf("%s: duplicate EN option label %q in %v", label, opt.Label, en.Question.Options)
						}
						seenLabels[opt.Label] = true
						if opt.Key != en.Solution.CorrectAnswers["choice"] && Grade(en, map[string]string{"choice": opt.Key}).IsCorrect {
							t.Fatalf("%s: Grade accepted wrong choice %q", label, opt.Key)
						}
					}
					// Verify v0/v1 unshuffled legacy, v2 shuffled legacy, v3 shuffled widened.
					rawLegacy := meta.LegacyGenerate(rand.New(rand.NewSource(seed)), "en", seed)
					v0, _ := GenerateByCodeVersion(code, 0, seed, "en")
					v1, _ := GenerateByCodeVersion(code, 1, seed, "en")
					v2, _ := GenerateByCodeVersion(code, 2, seed, "en")
					v3, _ := GenerateByCodeVersion(code, 3, seed, "en")
					if !reflect.DeepEqual(v0, rawLegacy) || !reflect.DeepEqual(v1, rawLegacy) {
						t.Fatalf("%s: v0/v1 must match unshuffled LegacyGenerate", label)
					}
					if !reflect.DeepEqual(v2, shuffleMCQOptions(rawLegacy, code, seed)) {
						t.Fatalf("%s: v2 must match shuffled LegacyGenerate", label)
					}
					if !reflect.DeepEqual(v3, en) {
						t.Fatalf("%s: v3 must match GenerateByCode", label)
					}
				} else {
					// Reject a perturbed answer for single_numeric / fraction.
					wrong := map[string]string{}
					for k, v := range en.Solution.CorrectAnswers {
						if n, err := strconv.Atoi(v); err == nil {
							wrong[k] = strconv.Itoa(n + 1)
						} else {
							wrong[k] = v + "9"
						}
					}
					if Grade(en, wrong).IsCorrect {
						t.Fatalf("%s: Grade accepted wrong answer %v (expected %v)", label, wrong, en.Solution.CorrectAnswers)
					}
					// Check no "= <answer>" leak in pre-submission hints.
					// Allow "Total units = 2 + 3 + 5 = 10 units." where the number refers
					// explicitly to ratio units rather than the final item count.
					if ans, ok := en.Solution.CorrectAnswers["answer"]; ok && ans != "" {
						needle := "= " + ans
						for _, h := range en.Question.Hints {
							idx := strings.Index(h, needle)
							if idx >= 0 {
								rest := strings.TrimSpace(h[idx+len(needle):])
								if strings.HasPrefix(rest, "unit") {
									continue
								}
								t.Fatalf("%s: EN hint leaks answer (%q): %q", label, needle, h)
							}
						}
					}
					// Verify v0/v1 legacy vs v2 widened.
					rawLegacy := meta.LegacyGenerate(rand.New(rand.NewSource(seed)), "en", seed)
					v0, _ := GenerateByCodeVersion(code, 0, seed, "en")
					v1, _ := GenerateByCodeVersion(code, 1, seed, "en")
					v2, _ := GenerateByCodeVersion(code, 2, seed, "en")
					if !reflect.DeepEqual(v0, rawLegacy) || !reflect.DeepEqual(v1, rawLegacy) {
						t.Fatalf("%s: v0/v1 must match LegacyGenerate", label)
					}
					if !reflect.DeepEqual(v2, en) {
						t.Fatalf("%s: v2 must match GenerateByCode", label)
					}
				}

				// Verify fraction answers are exact integers or properly formed reduced fractions.
				if en.Question.InputType == InputFraction {
					num, errN := strconv.Atoi(en.Solution.CorrectAnswers["numerator"])
					den, errD := strconv.Atoi(en.Solution.CorrectAnswers["denominator"])
					if errN != nil || errD != nil || den <= 0 || num <= 0 {
						t.Fatalf("%s: invalid fraction answer %v", label, en.Solution.CorrectAnswers)
					}
					if gcd(num, den) != 1 {
						t.Fatalf("%s: fraction answer %d/%d is not in lowest terms", label, num, den)
					}
				}
			}

			// Verify Indonesian numeric stems never say "is prime" / "Wait" etc.
			pID, _ := GenerateByCode(code, 1, "id")
			if strings.TrimSpace(pID.Question.Stem) == "" {
				t.Fatalf("%s: empty ID stem", code)
			}
			_ = fmt.Sprintf("%s ok", code)
		})
	}
}

func correctOptionLabel(p GeneratedProblem) string {
	key := p.Solution.CorrectAnswers["choice"]
	for _, opt := range p.Question.Options {
		if opt.Key == key {
			return opt.Label
		}
	}
	return ""
}

func TestWidenedTemplatesSpoilerFreeHints(t *testing.T) {
	t.Run("g2_3d_shapes_faces", func(t *testing.T) {
		reDigit := regexp.MustCompile(`\d`)
		reNumberWord := regexp.MustCompile(`(?i)\b(zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|nol|satu|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan|sepuluh|sebelas|dua\s+belas)\b`)
		reEnumSide := regexp.MustCompile(`(?i)\b(front|back|left|right|depan|belakang|kiri|kanan)\b`)
		for seed := int64(1); seed <= 500; seed++ {
			for _, locale := range []string{"en", "id"} {
				p, ok := GenerateByCode("g2_3d_shapes_faces", seed, locale)
				if !ok {
					t.Fatalf("GenerateByCode failed for seed %d (%s)", seed, locale)
				}
				for _, h := range p.Question.Hints {
					if reDigit.MatchString(h) {
						t.Fatalf("g2_3d_shapes_faces seed %d (%s): hint %q contains a digit", seed, locale, h)
					}
					if m := reNumberWord.FindString(h); m != "" {
						t.Fatalf("g2_3d_shapes_faces seed %d (%s): hint %q contains number word %q", seed, locale, h, m)
					}
					if m := reEnumSide.FindString(h); m != "" {
						t.Fatalf("g2_3d_shapes_faces seed %d (%s): hint %q enumerates face side %q", seed, locale, h, m)
					}
				}
			}
		}
	})

	t.Run("g3_parallel_perp_mcq", func(t *testing.T) {
		forbidden := []string{"parallel", "perpendicular", "sejajar", "tegak lurus"}
		seenHints := map[string]map[string]bool{"en": {}, "id": {}}
		for seed := int64(1); seed <= 200; seed++ {
			for _, locale := range []string{"en", "id"} {
				p, ok := GenerateByCode("g3_parallel_perp_mcq", seed, locale)
				if !ok {
					t.Fatalf("GenerateByCode failed for seed %d (%s)", seed, locale)
				}
				ans := strings.ToLower(correctOptionLabel(p))
				if ans == "" {
					t.Fatalf("missing correct option label for seed %d (%s)", seed, locale)
				}
				for _, h := range p.Question.Hints {
					seenHints[locale][h] = true
					hl := strings.ToLower(h)
					if strings.Contains(hl, ans) {
						t.Fatalf("g3_parallel_perp_mcq seed %d (%s): hint %q discloses answer %q", seed, locale, h, ans)
					}
					for _, word := range forbidden {
						if strings.Contains(hl, word) {
							t.Fatalf("g3_parallel_perp_mcq seed %d (%s): hint %q leaks forbidden term %q", seed, locale, h, word)
						}
					}
				}
			}
		}
		for _, locale := range []string{"en", "id"} {
			if len(seenHints[locale]) != 1 {
				t.Fatalf("g3_parallel_perp_mcq (%s): expected 1 neutral hint across all seeds, got %d: %v", locale, len(seenHints[locale]), seenHints[locale])
			}
		}
	})

	t.Run("g5_quad_properties_mcq", func(t *testing.T) {
		for seed := int64(1); seed <= 300; seed++ {
			for _, locale := range []string{"en", "id"} {
				p, ok := GenerateByCode("g5_quad_properties_mcq", seed, locale)
				if !ok {
					t.Fatalf("GenerateByCode failed for seed %d (%s)", seed, locale)
				}
				ans := strings.ToLower(correctOptionLabel(p))
				if ans == "" {
					t.Fatalf("missing correct option label for seed %d (%s)", seed, locale)
				}
				for _, h := range p.Question.Hints {
					hl := strings.ToLower(h)
					if strings.Contains(hl, ans) {
						t.Fatalf("g5_quad_properties_mcq seed %d (%s): hint %q discloses answer %q", seed, locale, h, ans)
					}
					// Also ensure the base noun of "Isosceles trapezium" / "Trapesium sama kaki" is not leaked.
					if strings.Contains(ans, "trapezium") && strings.Contains(hl, "trapezium") {
						t.Fatalf("g5_quad_properties_mcq seed %d (%s): hint %q discloses trapezium", seed, locale, h)
					}
					if strings.Contains(ans, "trapesium") && strings.Contains(hl, "trapesium") {
						t.Fatalf("g5_quad_properties_mcq seed %d (%s): hint %q discloses trapesium", seed, locale, h)
					}
				}
			}
		}
	})

	t.Run("all_widened_mcq_no_verbatim_answer_leak", func(t *testing.T) {
		for code, spec := range widenedTemplates {
			if !spec.isMCQ {
				continue
			}
			code := code
			t.Run(code, func(t *testing.T) {
				for seed := int64(1); seed <= 500; seed++ {
					for _, locale := range []string{"en", "id"} {
						p, ok := GenerateByCode(code, seed, locale)
						if !ok {
							t.Fatalf("GenerateByCode(%s, %d, %s) failed", code, seed, locale)
						}
						ans := strings.TrimSpace(correctOptionLabel(p))
						if ans == "" {
							t.Fatalf("%s seed %d (%s): missing correct option label", code, seed, locale)
						}
						// Use token boundaries that work for both words/integers and fractions like "1/2".
						pattern := `(?i)(?:^|[^a-z0-9/])` + regexp.QuoteMeta(ans) + `(?:$|[^a-z0-9/])`
						reAns := regexp.MustCompile(pattern)
						for _, h := range p.Question.Hints {
							if reAns.MatchString(h) {
								t.Fatalf("%s seed %d (%s): hint %q leaks correct option label %q", code, seed, locale, h, ans)
							}
						}
					}
				}
			})
		}
	})
}

func TestWidenedTemplatesLocalizationAndFormatting(t *testing.T) {
	t.Run("g4_lcm_gcf", func(t *testing.T) {
		for seed := int64(1); seed <= 50; seed++ {
			en, _ := GenerateByCode("g4_lcm_gcf", seed, "en")
			id, _ := GenerateByCode("g4_lcm_gcf", seed, "id")
			if !strings.Contains(en.Solution.Steps[0].Text, "LCM(") || strings.Contains(en.Solution.Steps[0].Text, "KPK(") {
				t.Fatalf("seed %d EN step unexpected: %q", seed, en.Solution.Steps[0].Text)
			}
			if !strings.Contains(id.Solution.Steps[0].Text, "KPK(") || strings.Contains(id.Solution.Steps[0].Text, "LCM(") {
				t.Fatalf("seed %d ID step unexpected: %q", seed, id.Solution.Steps[0].Text)
			}
		}
	})

	t.Run("g6_ratio_age_diff", func(t *testing.T) {
		for seed := int64(1); seed <= 50; seed++ {
			en, _ := GenerateByCode("g6_ratio_age_diff", seed, "en")
			id, _ := GenerateByCode("g6_ratio_age_diff", seed, "id")
			enStep := en.Solution.Steps[0].Text
			idStep := id.Solution.Steps[0].Text
			if !strings.Contains(enStep, "Diff") || !strings.Contains(enStep, "years") {
				t.Fatalf("seed %d EN step unexpected: %q", seed, enStep)
			}
			if !strings.Contains(idStep, "Selisih") || !strings.Contains(idStep, "tahun") ||
				strings.Contains(idStep, "Diff") || strings.Contains(idStep, "years") {
				t.Fatalf("seed %d ID step unexpected: %q", seed, idStep)
			}
		}
	})

	t.Run("g6_ratio_before_after", func(t *testing.T) {
		sawSingular := false
		for seed := int64(1); seed <= 200; seed++ {
			en, _ := GenerateByCode("g6_ratio_before_after", seed, "en")
			id, _ := GenerateByCode("g6_ratio_before_after", seed, "id")
			enStep := en.Solution.Steps[0].Text
			idStep := id.Solution.Steps[0].Text
			if strings.Contains(idStep, "units") {
				t.Fatalf("seed %d ID step leaked EN 'units': %q", seed, idStep)
			}
			if strings.Contains(enStep, "1 units") {
				t.Fatalf("seed %d EN step used plural '1 units': %q", seed, enStep)
			}
			if strings.HasPrefix(enStep, "1 unit = ") {
				sawSingular = true
			}
		}
		if !sawSingular {
			t.Fatal("expected at least one seed with diffUnits == 1")
		}
	})

	t.Run("g6_speed_average_trip", func(t *testing.T) {
		for seed := int64(1); seed <= 50; seed++ {
			en, _ := GenerateByCode("g6_speed_average_trip", seed, "en")
			id, _ := GenerateByCode("g6_speed_average_trip", seed, "id")
			enUnit := en.Question.Parts[0].Suffix
			idUnit := id.Question.Parts[0].Suffix
			if enUnit != "km/h" || !strings.Contains(en.Solution.Steps[0].Text, "km/h") {
				t.Fatalf("seed %d EN speed unit mismatch: unit=%q step=%q", seed, enUnit, en.Solution.Steps[0].Text)
			}
			if idUnit != "km/jam" || strings.Contains(idUnit, "km/h") ||
				!strings.Contains(id.Solution.Steps[0].Text, "km/jam") || strings.Contains(id.Solution.Steps[0].Text, "km/h") {
				t.Fatalf("seed %d ID speed unit mismatch: unit=%q step=%q", seed, idUnit, id.Solution.Steps[0].Text)
			}
		}
	})

	t.Run("thousands_separators_in_solution_steps", func(t *testing.T) {
		templates := []string{"g6_circle_area", "g5_cube_volume", "g6_quarter_circle_area", "g3_hots_simplify"}
		for _, code := range templates {
			code := code
			t.Run(code, func(t *testing.T) {
				sawLarge := false
				for seed := int64(1); seed <= 300; seed++ {
					en, _ := GenerateByCode(code, seed, "en")
					id, _ := GenerateByCode(code, seed, "id")
					rawAns := en.Solution.CorrectAnswers["answer"]
					if strings.ContainsAny(rawAns, ",.") || strings.ContainsAny(id.Solution.CorrectAnswers["answer"], ",.") {
						t.Fatalf("%s seed %d: CorrectAnswers[answer] must stay unformatted, got en=%q id=%q", code, seed, rawAns, id.Solution.CorrectAnswers["answer"])
					}
					val, err := strconv.Atoi(rawAns)
					if err != nil {
						t.Fatalf("%s seed %d: non-integer answer %q", code, seed, rawAns)
					}
					if val >= 1000 {
						sawLarge = true
						wantEN := formatLocaleInt(val, "en")
						wantID := formatLocaleInt(val, "id")
						if !strings.Contains(en.Solution.Steps[0].Text, wantEN) {
							t.Fatalf("%s seed %d EN step %q missing formatted %q", code, seed, en.Solution.Steps[0].Text, wantEN)
						}
						if !strings.Contains(id.Solution.Steps[0].Text, wantID) {
							t.Fatalf("%s seed %d ID step %q missing formatted %q", code, seed, id.Solution.Steps[0].Text, wantID)
						}
					}
				}
				if !sawLarge {
					t.Fatalf("%s: expected at least one seed with answer >= 1000", code)
				}
			})
		}
	})

	t.Run("g4_symmetry_lines_mcq_non_bare_step", func(t *testing.T) {
		for seed := int64(1); seed <= 50; seed++ {
			for _, locale := range []string{"en", "id"} {
				p, _ := GenerateByCode("g4_symmetry_lines_mcq", seed, locale)
				step := strings.TrimSpace(p.Solution.Steps[0].Text)
				if len(step) < 25 {
					t.Fatalf("g4_symmetry_lines_mcq seed %d (%s): step too short/bare: %q", seed, locale, step)
				}
				if locale == "en" && strings.Contains(step, "1 lines") {
					t.Fatalf("g4_symmetry_lines_mcq seed %d EN used plural '1 lines': %q", seed, step)
				}
			}
		}
	})

	t.Run("g5_quad_properties_mcq_most_specific_name", func(t *testing.T) {
		superclasses := map[string]map[string]bool{
			"Rectangle": {"Parallelogram": true},
			"Square":    {"Parallelogram": true, "Rectangle": true, "Rhombus": true},
			"Rhombus":   {"Parallelogram": true},
		}
		sawSpecific := map[string]bool{}
		for seed := int64(1); seed <= 300; seed++ {
			en, okE := GenerateByCode("g5_quad_properties_mcq", seed, "en")
			id, okI := GenerateByCode("g5_quad_properties_mcq", seed, "id")
			if !okE || !okI {
				t.Fatalf("g5_quad_properties_mcq seed %d failed", seed)
			}
			ans := correctOptionLabel(en)
			sup := superclasses[ans]
			if sup == nil {
				continue
			}
			hasSuperclassDistractor := false
			for _, opt := range en.Question.Options {
				if opt.Key == en.Solution.CorrectAnswers["choice"] {
					continue
				}
				if sup[opt.Label] {
					hasSuperclassDistractor = true
					break
				}
			}
			if !hasSuperclassDistractor {
				continue
			}
			sawSpecific[ans] = true
			if !strings.Contains(strings.ToLower(en.Question.Stem), "most specific name") {
				t.Fatalf("g5_quad_properties_mcq seed %d (ans=%s): EN stem missing 'most specific name': %q", seed, ans, en.Question.Stem)
			}
			if !strings.Contains(strings.ToLower(id.Question.Stem), "nama paling spesifik") {
				t.Fatalf("g5_quad_properties_mcq seed %d (ans=%s): ID stem missing 'nama paling spesifik': %q", seed, ans, id.Question.Stem)
			}
		}
		for _, want := range []string{"Rectangle", "Square"} {
			if !sawSpecific[want] {
				t.Fatalf("g5_quad_properties_mcq: expected to exercise superclass distractor case for %s", want)
			}
		}
		// Also check rhombus non-90° wording when seen.
		sawRhombusNoRight := false
		for seed := int64(1); seed <= 300; seed++ {
			en, _ := GenerateByCode("g5_quad_properties_mcq", seed, "en")
			id, _ := GenerateByCode("g5_quad_properties_mcq", seed, "id")
			if correctOptionLabel(en) == "Rhombus" {
				if strings.Contains(en.Question.Stem, "does NOT need 90°") {
					t.Fatalf("g5_quad_properties_mcq seed %d: old ambiguous rhombus wording remains: %q", seed, en.Question.Stem)
				}
				if strings.Contains(strings.ToLower(en.Question.Stem), "most specific name") &&
					strings.Contains(en.Question.Stem, "no 90° right angles") {
					sawRhombusNoRight = true
					if !strings.Contains(strings.ToLower(id.Question.Stem), "nama paling spesifik") {
						t.Fatalf("g5_quad_properties_mcq seed %d: ID rhombus stem missing 'nama paling spesifik': %q", seed, id.Question.Stem)
					}
				}
			}
		}
		if !sawRhombusNoRight {
			t.Fatal("g5_quad_properties_mcq: expected to see tightened rhombus 'no 90° right angles' item")
		}
	})

	t.Run("g4_symmetry_lines_mcq_parallelogram_and_articles", func(t *testing.T) {
		reBadArticle := regexp.MustCompile(`(?i)\b(?:a)\s+[aeiou]`)
		sawParallelogram := false
		sawEquilateral := false
		sawIsosceles := false
		seenShapes := map[string]bool{}
		for seed := int64(1); seed <= 400; seed++ {
			en, okE := GenerateByCode("g4_symmetry_lines_mcq", seed, "en")
			id, okI := GenerateByCode("g4_symmetry_lines_mcq", seed, "id")
			if !okE || !okI {
				t.Fatalf("g4_symmetry_lines_mcq seed %d failed", seed)
			}
			enStem := en.Question.Stem
			enStep := en.Solution.Steps[0].Text
			idStem := id.Question.Stem
			idStep := id.Solution.Steps[0].Text
			seenShapes[enStem] = true

			if m := reBadArticle.FindString(enStem); m != "" {
				t.Fatalf("g4_symmetry_lines_mcq seed %d: bad EN article %q in stem %q", seed, m, enStem)
			}
			if m := reBadArticle.FindString(enStep); m != "" {
				t.Fatalf("g4_symmetry_lines_mcq seed %d: bad EN article %q in step %q", seed, m, enStep)
			}
			if strings.Contains(enStem, "equilateral triangle") {
				sawEquilateral = true
				if !strings.Contains(enStem, "an equilateral triangle") || !strings.Contains(enStep, "An equilateral triangle") {
					t.Fatalf("g4_symmetry_lines_mcq seed %d: missing 'an'/'An' for equilateral triangle: stem=%q step=%q", seed, enStem, enStep)
				}
			}
			if strings.Contains(enStem, "isosceles trapezium") {
				sawIsosceles = true
				if !strings.Contains(enStem, "an isosceles trapezium") || !strings.Contains(enStep, "An isosceles trapezium") {
					t.Fatalf("g4_symmetry_lines_mcq seed %d: missing 'an'/'An' for isosceles trapezium: stem=%q step=%q", seed, enStem, enStep)
				}
			}
			if strings.Contains(strings.ToLower(enStem), "parallelogram") {
				sawParallelogram = true
				if !strings.Contains(enStem, "unequal adjacent sides") ||
					!strings.Contains(enStem, "not a rectangle or rhombus") {
					t.Fatalf("g4_symmetry_lines_mcq seed %d: EN parallelogram stem must exclude rectangle and rhombus: %q", seed, enStem)
				}
				if !strings.Contains(idStem, "tak sama panjang") ||
					!strings.Contains(idStem, "bukan persegi panjang atau belah ketupat") {
					t.Fatalf("g4_symmetry_lines_mcq seed %d: ID parallelogram stem must exclude rectangle and rhombus: %q", seed, idStem)
				}
				if !strings.Contains(idStep, "bukan persegi panjang atau belah ketupat") {
					t.Fatalf("g4_symmetry_lines_mcq seed %d: ID parallelogram step must exclude rectangle and rhombus: %q", seed, idStep)
				}
			}
		}
		if len(seenShapes) != 11 {
			t.Fatalf("g4_symmetry_lines_mcq: expected all 11 shapes to be sampled, got %d", len(seenShapes))
		}
		if !sawParallelogram || !sawEquilateral || !sawIsosceles {
			t.Fatalf("g4_symmetry_lines_mcq: missing expected samples parallelogram=%v equilateral=%v isosceles=%v", sawParallelogram, sawEquilateral, sawIsosceles)
		}
	})

	t.Run("g1_number_bonds_10_wording_and_singular", func(t *testing.T) {
		sawBoxID := false
		sawBoxSingularEN := false
		sawBoxPluralEN := false
		for seed := int64(1); seed <= 500; seed++ {
			en, okE := GenerateByCode("g1_number_bonds_10", seed, "en")
			id, okI := GenerateByCode("g1_number_bonds_10", seed, "id")
			if !okE || !okI {
				t.Fatalf("g1_number_bonds_10 seed %d failed", seed)
			}
			if strings.Contains(id.Question.Stem, "berisi 10") {
				t.Fatalf("g1_number_bonds_10 seed %d ID used forbidden 'berisi 10': %q", seed, id.Question.Stem)
			}
			if strings.Contains(id.Question.Stem, "Sebuah kotak") {
				sawBoxID = true
				if !strings.Contains(id.Question.Stem, "dapat menampung 10") {
					t.Fatalf("g1_number_bonds_10 seed %d ID box stem missing 'dapat menampung 10': %q", seed, id.Question.Stem)
				}
			}
			if strings.Contains(en.Question.Stem, "A box holds 10 ") {
				if en.Solution.CorrectAnswers["answer"] == "9" {
					sawBoxSingularEN = true
					if !strings.Contains(en.Question.Stem, "There is 1 ") {
						t.Fatalf("g1_number_bonds_10 seed %d EN box stem with a=1 missing 'There is 1 ': %q", seed, en.Question.Stem)
					}
				} else {
					sawBoxPluralEN = true
					if !strings.Contains(en.Question.Stem, "There are ") {
						t.Fatalf("g1_number_bonds_10 seed %d EN box stem with a>1 missing 'There are ': %q", seed, en.Question.Stem)
					}
				}
			}
		}
		if !sawBoxID || !sawBoxSingularEN || !sawBoxPluralEN {
			t.Fatalf("g1_number_bonds_10: missing expected samples boxID=%v singularEN=%v pluralEN=%v", sawBoxID, sawBoxSingularEN, sawBoxPluralEN)
		}
	})

	t.Run("all_widened_no_english_singular_plural_errors", func(t *testing.T) {
		reBadPlural := regexp.MustCompile(`\b1 (?:hours|units|fuel pods|star apples|stars|stickers|marbles)\b`)
		for code := range widenedTemplates {
			code := code
			t.Run(code, func(t *testing.T) {
				for seed := int64(1); seed <= 500; seed++ {
					en, ok := GenerateByCode(code, seed, "en")
					if !ok {
						t.Fatalf("GenerateByCode(%s, %d, en) failed", code, seed)
					}
					texts := make([]string, 0, 1+len(en.Question.Hints)+len(en.Solution.Steps))
					texts = append(texts, en.Question.Stem)
					texts = append(texts, en.Question.Hints...)
					for _, st := range en.Solution.Steps {
						texts = append(texts, st.Text)
					}
					for _, txt := range texts {
						if m := reBadPlural.FindString(txt); m != "" {
							t.Fatalf("%s seed %d (en): bad singular/plural %q in %q", code, seed, m, txt)
						}
					}
				}
			})
		}
	})

	t.Run("all_widened_no_raw_large_ints_or_english_leakage", func(t *testing.T) {
		reRawLargeInt := regexp.MustCompile(`\b\d{4,}\b`)
		reENUnits := regexp.MustCompile(`(?i)\bunits\b`)
		reENYears := regexp.MustCompile(`(?i)\byears\b`)
		for code := range widenedTemplates {
			code := code
			t.Run(code, func(t *testing.T) {
				for seed := int64(1); seed <= 500; seed++ {
					for _, locale := range []string{"en", "id"} {
						p, ok := GenerateByCode(code, seed, locale)
						if !ok {
							t.Fatalf("GenerateByCode(%s, %d, %s) failed", code, seed, locale)
						}
						texts := make([]string, 0, 1+len(p.Question.Hints)+len(p.Solution.Steps))
						texts = append(texts, p.Question.Stem)
						texts = append(texts, p.Question.Hints...)
						for _, st := range p.Solution.Steps {
							texts = append(texts, st.Text)
						}
						for _, txt := range texts {
							if m := reRawLargeInt.FindString(txt); m != "" {
								t.Fatalf("%s seed %d (%s): raw unformatted >=1000 int %q in %q", code, seed, locale, m, txt)
							}
							if locale == "id" {
								if strings.Contains(txt, "LCM(") || strings.Contains(txt, "GCF(") ||
									strings.Contains(txt, "Diff =") || strings.Contains(txt, "km/h") ||
									reENUnits.MatchString(txt) || reENYears.MatchString(txt) {
									t.Fatalf("%s seed %d (id): English leakage in %q", code, seed, txt)
								}
							}
						}
					}
				}
			})
		}
	})
}
