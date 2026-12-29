package mathengine

import (
	"math/rand"
	"reflect"
	"regexp"
	"strconv"
	"testing"
)

const mcqInvariantSeedCount = 50
const mcqUniformitySeedCount = 2000
const mcqUniformityMargin = 0.06

var mcqOptionLetterRefRe = regexp.MustCompile(`(?:(?i:option|choice|answer|pilihan|jawaban|opsi)\s*(?i:is\s*)?[:=#-]?\s*[A-D]\b|\b[A-D][.)](?:\s|$)|\b[A-D]\s*,\s*[A-D]\b|\b[A-D]\s+(?i:and|dan|or|atau)\s+[A-D]\b|\(\s*[A-D]\s*\)|\b[A-D]\s*/\s*[A-D]\b|\b[A-D]\s+(?i:is\s+(?:the\s+)?(?:correct|right|best)|adalah\s+(?:jawaban\s+)?(?:benar|tepat))\b)`)

func mcqRegistryTemplates(t *testing.T) []TemplateMeta {
	t.Helper()
	var out []TemplateMeta
	for _, meta := range Registry() {
		if meta.InputType == InputMCQ {
			out = append(out, meta)
		}
	}
	if len(out) < 24 {
		t.Fatalf("expected at least 24 MCQ templates in Registry(), got %d", len(out))
	}
	return out
}

func mcqOptionForKey(t *testing.T, label string, p GeneratedProblem, key string) MCQOption {
	t.Helper()
	for _, opt := range p.Question.Options {
		if opt.Key == key {
			return opt
		}
	}
	t.Fatalf("%s: key %q not found in options %v", label, key, p.Question.Options)
	return MCQOption{}
}

func mcqCorrectLabel(t *testing.T, label string, p GeneratedProblem) string {
	t.Helper()
	key := p.Solution.CorrectAnswers["choice"]
	if key == "" {
		t.Fatalf("%s: missing CorrectAnswers[choice]", label)
	}
	return mcqOptionForKey(t, label, p, key).Label
}

func mcqLabelMultiset(opts []MCQOption) map[string]int {
	out := make(map[string]int, len(opts))
	for _, opt := range opts {
		out[opt.Label]++
	}
	return out
}

func mcqAssertSequentialKeys(t *testing.T, label string, opts []MCQOption) {
	t.Helper()
	if len(opts) < 2 {
		t.Fatalf("%s: expected at least 2 MCQ options, got %d", label, len(opts))
	}
	for i, opt := range opts {
		want := mcqOptionLetter(i)
		if opt.Key != want {
			t.Fatalf("%s: option %d key = %q, want %q (options=%v)", label, i, opt.Key, want, opts)
		}
	}
}

func mcqAssertOnlyOptionsChanged(t *testing.T, label string, v1, v2 GeneratedProblem) {
	t.Helper()
	q1 := v1.Question
	q1.Options = nil
	q2 := v2.Question
	q2.Options = nil
	if !reflect.DeepEqual(q1, q2) {
		t.Fatalf("%s: non-option question fields changed between v1 and v2\nv1=%+v\nv2=%+v", label, q1, q2)
	}
	if !reflect.DeepEqual(v1.Solution.Steps, v2.Solution.Steps) {
		t.Fatalf("%s: worked solution steps changed between v1 and v2\nv1=%+v\nv2=%+v", label, v1.Solution.Steps, v2.Solution.Steps)
	}
	if v1.GradingStrategy != v2.GradingStrategy || v1.Tolerance != v2.Tolerance || v1.OrderIndep != v2.OrderIndep {
		t.Fatalf("%s: grading metadata changed between v1 and v2", label)
	}
	a1 := make(map[string]string, len(v1.Solution.CorrectAnswers))
	for k, v := range v1.Solution.CorrectAnswers {
		if k != "choice" {
			a1[k] = v
		}
	}
	a2 := make(map[string]string, len(v2.Solution.CorrectAnswers))
	for k, v := range v2.Solution.CorrectAnswers {
		if k != "choice" {
			a2[k] = v
		}
	}
	if !reflect.DeepEqual(a1, a2) {
		t.Fatalf("%s: non-choice correct answers changed between v1 and v2: v1=%v v2=%v", label, a1, a2)
	}
}

func mcqPermutationFromV1(t *testing.T, label string, v1, v2 GeneratedProblem) []int {
	t.Helper()
	if len(v1.Question.Options) != len(v2.Question.Options) {
		t.Fatalf("%s: option count changed between v1 (%d) and v2 (%d)", label, len(v1.Question.Options), len(v2.Question.Options))
	}
	indexByLabel := make(map[string]int, len(v1.Question.Options))
	for i, opt := range v1.Question.Options {
		if _, dup := indexByLabel[opt.Label]; dup {
			t.Fatalf("%s: v1 duplicate option label %q", label, opt.Label)
		}
		indexByLabel[opt.Label] = i
	}
	perm := make([]int, len(v2.Question.Options))
	seen := make([]bool, len(v1.Question.Options))
	for i, opt := range v2.Question.Options {
		orig, ok := indexByLabel[opt.Label]
		if !ok {
			t.Fatalf("%s: v2 option label %q not found in v1 options %v", label, opt.Label, v1.Question.Options)
		}
		if seen[orig] {
			t.Fatalf("%s: v2 repeats original option label %q", label, opt.Label)
		}
		seen[orig] = true
		perm[i] = orig
	}
	return perm
}

func mcqAssertNoOptionLetterRefs(t *testing.T, label string, p GeneratedProblem) {
	t.Helper()
	texts := make([]string, 0, 1+len(p.Question.Hints)+len(p.Solution.Steps))
	texts = append(texts, p.Question.Stem)
	texts = append(texts, p.Question.Hints...)
	for _, step := range p.Solution.Steps {
		texts = append(texts, step.Text)
	}
	for _, txt := range texts {
		if match := mcqOptionLetterRefRe.FindString(txt); match != "" {
			t.Fatalf("%s: learner text refers to an option by letter (%q): %q", label, match, txt)
		}
	}
}

func TestMCQOptionsShuffleAcrossAllTemplatesAndSeeds(t *testing.T) {
	templates := mcqRegistryTemplates(t)
	for _, meta := range templates {
		meta := meta
		t.Run(meta.Code, func(t *testing.T) {
			t.Parallel()
			choiceCounts := map[string]int{}
			optionCount := -1

			for seed := int64(1); seed <= mcqInvariantSeedCount; seed++ {
				v1EN, ok := GenerateByCodeVersion(meta.Code, 1, seed, "en")
				if !ok {
					t.Fatalf("seed %d: GenerateByCodeVersion v1 en failed", seed)
				}
				v2EN, ok := GenerateByCodeVersion(meta.Code, mcqShuffleVersion, seed, "en")
				if !ok {
					t.Fatalf("seed %d: GenerateByCodeVersion v2 en failed", seed)
				}
				v1ID, ok := GenerateByCodeVersion(meta.Code, 1, seed, "id")
				if !ok {
					t.Fatalf("seed %d: GenerateByCodeVersion v1 id failed", seed)
				}
				v2ID, ok := GenerateByCodeVersion(meta.Code, mcqShuffleVersion, seed, "id")
				if !ok {
					t.Fatalf("seed %d: GenerateByCodeVersion v2 id failed", seed)
				}
				repeatEN, ok := GenerateByCodeVersion(meta.Code, mcqShuffleVersion, seed, "en")
				if !ok || !reflect.DeepEqual(v2EN, repeatEN) {
					t.Fatalf("seed %d: repeated v2 en generation is not deterministic", seed)
				}

				n := len(v2EN.Question.Options)
				if n < 2 {
					t.Fatalf("seed %d: expected at least 2 options, got %d", seed, n)
				}
				if optionCount == -1 {
					optionCount = n
				} else if n != optionCount {
					t.Fatalf("seed %d: option count changed from %d to %d", seed, optionCount, n)
				}

				for _, tc := range []struct {
					locale string
					v1     GeneratedProblem
					v2     GeneratedProblem
				}{
					{"en", v1EN, v2EN},
					{"id", v1ID, v2ID},
				} {
					label := meta.Code + "/" + tc.locale + "/seed=" + strconv.FormatInt(seed, 10)
					mcqAssertSequentialKeys(t, label, tc.v2.Question.Options)
					mcqAssertOnlyOptionsChanged(t, label, tc.v1, tc.v2)
					if !reflect.DeepEqual(mcqLabelMultiset(tc.v1.Question.Options), mcqLabelMultiset(tc.v2.Question.Options)) {
						t.Fatalf("%s: option label multiset changed between v1 %v and v2 %v", label, tc.v1.Question.Options, tc.v2.Question.Options)
					}
					if got1, got2 := mcqCorrectLabel(t, label+" v1", tc.v1), mcqCorrectLabel(t, label+" v2", tc.v2); got1 != got2 {
						t.Fatalf("%s: correct option label changed from v1 %q to v2 %q", label, got1, got2)
					}
					mcqAssertNoOptionLetterRefs(t, label, tc.v2)
				}

				if CurrentTemplateVersion(meta.Code) > mcqShuffleVersion {
					latestEN, okE := GenerateByCode(meta.Code, seed, "en")
					latestID, okI := GenerateByCode(meta.Code, seed, "id")
					rawEN := meta.Generate(rand.New(rand.NewSource(seed)), "en", seed)
					rawID := meta.Generate(rand.New(rand.NewSource(seed)), "id", seed)
					if !okE || !okI {
						t.Fatalf("seed %d: GenerateByCode latest failed", seed)
					}
					for _, tc := range []struct {
						locale string
						raw    GeneratedProblem
						latest GeneratedProblem
					}{
						{"en", rawEN, latestEN},
						{"id", rawID, latestID},
					} {
						label := meta.Code + "/" + tc.locale + "/latest/seed=" + strconv.FormatInt(seed, 10)
						mcqAssertSequentialKeys(t, label, tc.latest.Question.Options)
						mcqAssertOnlyOptionsChanged(t, label, tc.raw, tc.latest)
						if !reflect.DeepEqual(mcqLabelMultiset(tc.raw.Question.Options), mcqLabelMultiset(tc.latest.Question.Options)) {
							t.Fatalf("%s: option label multiset changed between raw and latest", label)
						}
						if got1, got2 := mcqCorrectLabel(t, label+" raw", tc.raw), mcqCorrectLabel(t, label+" latest", tc.latest); got1 != got2 {
							t.Fatalf("%s: correct option label changed from raw %q to latest %q", label, got1, got2)
						}
						mcqAssertNoOptionLetterRefs(t, label, tc.latest)
					}
					permEN := mcqPermutationFromV1(t, meta.Code+"/en/latest-perm/seed="+strconv.FormatInt(seed, 10), rawEN, latestEN)
					permID := mcqPermutationFromV1(t, meta.Code+"/id/latest-perm/seed="+strconv.FormatInt(seed, 10), rawID, latestID)
					if !reflect.DeepEqual(permEN, permID) {
						t.Fatalf("seed %d: latest EN permutation %v != ID permutation %v", seed, permEN, permID)
					}
					keyLatestEN := latestEN.Solution.CorrectAnswers["choice"]
					keyLatestID := latestID.Solution.CorrectAnswers["choice"]
					if keyLatestEN != keyLatestID {
						t.Fatalf("seed %d: latest EN correct letter %q != ID correct letter %q", seed, keyLatestEN, keyLatestID)
					}
					if !Grade(latestEN, map[string]string{"choice": keyLatestEN}).IsCorrect {
						t.Fatalf("seed %d: Grade rejected latest EN correct letter %q", seed, keyLatestEN)
					}
					if !Grade(latestID, map[string]string{"choice": keyLatestID}).IsCorrect {
						t.Fatalf("seed %d: Grade rejected latest ID correct letter %q", seed, keyLatestID)
					}
					for _, opt := range latestEN.Question.Options {
						if opt.Key == keyLatestEN {
							continue
						}
						if Grade(latestEN, map[string]string{"choice": opt.Key}).IsCorrect {
							t.Fatalf("seed %d: Grade accepted wrong latest option letter %q (correct=%q)", seed, opt.Key, keyLatestEN)
						}
					}
				}

				permEN := mcqPermutationFromV1(t, meta.Code+"/en/perm/seed="+strconv.FormatInt(seed, 10), v1EN, v2EN)
				permID := mcqPermutationFromV1(t, meta.Code+"/id/perm/seed="+strconv.FormatInt(seed, 10), v1ID, v2ID)
				if !reflect.DeepEqual(permEN, permID) {
					t.Fatalf("seed %d: EN permutation %v != ID permutation %v", seed, permEN, permID)
				}
				keyEN := v2EN.Solution.CorrectAnswers["choice"]
				keyID := v2ID.Solution.CorrectAnswers["choice"]
				if keyEN != keyID {
					t.Fatalf("seed %d: EN correct letter %q != ID correct letter %q", seed, keyEN, keyID)
				}

				if !Grade(v2EN, map[string]string{"choice": keyEN}).IsCorrect {
					t.Fatalf("seed %d: Grade rejected shuffled v2 correct letter %q", seed, keyEN)
				}
				if !Grade(v2ID, map[string]string{"choice": keyID}).IsCorrect {
					t.Fatalf("seed %d: Grade rejected shuffled ID v2 correct letter %q", seed, keyID)
				}
				for _, opt := range v2EN.Question.Options {
					if opt.Key == keyEN {
						continue
					}
					if Grade(v2EN, map[string]string{"choice": opt.Key}).IsCorrect {
						t.Fatalf("seed %d: Grade accepted wrong option letter %q (correct=%q)", seed, opt.Key, keyEN)
					}
				}

				choiceCounts[keyEN]++
			}

			if len(choiceCounts) < 2 {
				t.Fatalf("%s: expected shuffled correct letters to vary across %d seeds, got counts=%v", meta.Code, mcqInvariantSeedCount, choiceCounts)
			}
			for letter := range choiceCounts {
				if len(letter) != 1 || letter[0] < 'A' || letter[0] >= byte('A'+optionCount) {
					t.Fatalf("%s: unexpected correct letter %q (counts=%v)", meta.Code, letter, choiceCounts)
				}
			}
		})
	}
}

func TestShuffleMCQOptionsUniformDistribution(t *testing.T) {
	for _, optionCount := range []int{2, 3, 4, 5} {
		optionCount := optionCount
		t.Run(strconv.Itoa(optionCount)+"_options", func(t *testing.T) {
			t.Parallel()
			opts := make([]MCQOption, optionCount)
			for i := 0; i < optionCount; i++ {
				opts[i] = MCQOption{Key: mcqOptionLetter(i), Label: "opt-" + strconv.Itoa(i)}
			}
			base := GeneratedProblem{
				Question: RenderedQuestion{
					InputType: InputMCQ,
					Stem:      "Pick the right value",
					Options:   opts,
				},
				Solution: WorkedSolution{
					CorrectAnswers: map[string]string{"choice": "A"},
				},
				GradingStrategy: "mcq",
			}

			choiceCounts := make(map[string]int, optionCount)
			code := "uniformity_test_" + strconv.Itoa(optionCount)
			for seed := int64(1); seed <= mcqUniformitySeedCount; seed++ {
				shuffled := shuffleMCQOptions(base, code, seed)
				key := shuffled.Solution.CorrectAnswers["choice"]
				choiceCounts[key]++
			}

			expected := 1 / float64(optionCount)
			low := expected - mcqUniformityMargin
			high := expected + mcqUniformityMargin
			for i := 0; i < optionCount; i++ {
				letter := mcqOptionLetter(i)
				ratio := float64(choiceCounts[letter]) / float64(mcqUniformitySeedCount)
				if ratio < low || ratio > high {
					t.Fatalf("%d options: correct-letter position %s frequency %.3f outside [%.3f, %.3f] over %d seeds (counts=%v)", optionCount, letter, ratio, low, high, mcqUniformitySeedCount, choiceCounts)
				}
			}
			for letter := range choiceCounts {
				if len(letter) != 1 || letter[0] < 'A' || letter[0] >= byte('A'+optionCount) {
					t.Fatalf("%d options: unexpected correct letter %q (counts=%v)", optionCount, letter, choiceCounts)
				}
			}
		})
	}
}

func TestMCQTemplateVersioningAndLegacyGenerators(t *testing.T) {
	future := enrichTemplateMeta(TemplateMeta{Code: "future_mcq_template", InputType: InputMCQ})
	if future.Version < mcqShuffleVersion {
		t.Fatalf("enrichTemplateMeta future MCQ Version = %d, want >= %d", future.Version, mcqShuffleVersion)
	}

	for _, meta := range mcqRegistryTemplates(t) {
		meta := meta
		t.Run(meta.Code, func(t *testing.T) {
			t.Parallel()
			if meta.Version < mcqShuffleVersion {
				t.Fatalf("%s: TemplateMeta.Version = %d, want >= %d", meta.Code, meta.Version, mcqShuffleVersion)
			}
			if got := CurrentTemplateVersion(meta.Code); got < mcqShuffleVersion {
				t.Fatalf("%s: CurrentTemplateVersion = %d, want >= %d", meta.Code, got, mcqShuffleVersion)
			}

			orderChanged := false
			for seed := int64(1); seed <= 100; seed++ {
				for _, locale := range []string{"en", "id"} {
					label := meta.Code + "/" + locale + "/seed=" + strconv.FormatInt(seed, 10)
					v0, ok0 := GenerateByCodeVersion(meta.Code, 0, seed, locale)
					v1, ok1 := GenerateByCodeVersion(meta.Code, 1, seed, locale)
					v2, ok2 := GenerateByCodeVersion(meta.Code, mcqShuffleVersion, seed, locale)
					currentVer := CurrentTemplateVersion(meta.Code)
					current, okCur := GenerateByCodeVersion(meta.Code, currentVer, seed, locale)
					latest, okLatest := GenerateByCode(meta.Code, seed, locale)
					if !ok0 || !ok1 || !ok2 || !okCur || !okLatest {
						t.Fatalf("%s: versioned generation failed", label)
					}
					if !reflect.DeepEqual(v0, v1) {
						t.Fatalf("%s: version 0 and version 1 differ", label)
					}
					if !reflect.DeepEqual(current, latest) {
						t.Fatalf("%s: GenerateByCode differs from current version %d", label, currentVer)
					}
					expectedLegacyGen := meta.Generate
					if meta.LegacyGenerate != nil {
						expectedLegacyGen = meta.LegacyGenerate
					}
					raw := expectedLegacyGen(rand.New(rand.NewSource(seed)), locale, seed)
					if !reflect.DeepEqual(v0, raw) {
						t.Fatalf("%s: version 0 is not the unshuffled legacy generator output", label)
					}
					if !reflect.DeepEqual(v1.Question.Options, v2.Question.Options) || v1.Solution.CorrectAnswers["choice"] != v2.Solution.CorrectAnswers["choice"] {
						orderChanged = true
					}
					if currentVer > mcqShuffleVersion {
						rawCurrent := meta.Generate(rand.New(rand.NewSource(seed)), locale, seed)
						wantCurrent := shuffleMCQOptions(rawCurrent, meta.Code, seed)
						if !reflect.DeepEqual(latest, wantCurrent) {
							t.Fatalf("%s: current v%d does not match shuffled Generate()", label, currentVer)
						}
						wantV2 := shuffleMCQOptions(raw, meta.Code, seed)
						if !reflect.DeepEqual(v2, wantV2) {
							t.Fatalf("%s: v2 does not match shuffled LegacyGenerate()", label)
						}
					}
				}
			}
			if !orderChanged {
				t.Fatalf("%s: v2 never changed option order or correct letter over 100 seeds", meta.Code)
			}
		})
	}
}

func TestShuffleMCQOptionsEdgeCases(t *testing.T) {
	makeProb := func(opts []MCQOption, choice string) GeneratedProblem {
		return GeneratedProblem{
			Question: RenderedQuestion{
				InputType: InputMCQ,
				Stem:      "Pick the right value",
				Options:   opts,
			},
			Solution: WorkedSolution{
				CorrectAnswers: map[string]string{"choice": choice},
			},
			GradingStrategy: "mcq",
		}
	}

	twentySeven := make([]MCQOption, 27)
	for i := range twentySeven {
		twentySeven[i] = MCQOption{Key: strconv.Itoa(i + 1), Label: "opt-" + strconv.Itoa(i+1)}
	}

	skipCases := []struct {
		name string
		prob GeneratedProblem
	}{
		{
			name: "exact duplicate option keys",
			prob: makeProb([]MCQOption{
				{Key: "A", Label: "one"},
				{Key: "A", Label: "two"},
				{Key: "B", Label: "three"},
			}, "A"),
		},
		{
			name: "case-equivalent duplicate option keys",
			prob: makeProb([]MCQOption{
				{Key: "A", Label: "one"},
				{Key: "a", Label: "two"},
				{Key: "B", Label: "three"},
			}, "A"),
		},
		{
			name: "whitespace-equivalent duplicate option keys",
			prob: makeProb([]MCQOption{
				{Key: "A", Label: "one"},
				{Key: " a ", Label: "two"},
				{Key: "B", Label: "three"},
			}, "A"),
		},
		{
			name: "duplicate non-correct option keys",
			prob: makeProb([]MCQOption{
				{Key: "A", Label: "one"},
				{Key: "B", Label: "two"},
				{Key: " b ", Label: "three"},
			}, "A"),
		},
		{
			name: "empty option key",
			prob: makeProb([]MCQOption{
				{Key: "A", Label: "one"},
				{Key: "", Label: "two"},
				{Key: "C", Label: "three"},
			}, "A"),
		},
		{
			name: "empty choice key",
			prob: makeProb([]MCQOption{
				{Key: "A", Label: "one"},
				{Key: "B", Label: "two"},
			}, ""),
		},
		{
			name: "whitespace-only choice key",
			prob: makeProb([]MCQOption{
				{Key: "A", Label: "one"},
				{Key: "B", Label: "two"},
			}, "   "),
		},
		{
			name: "unmatched choice key",
			prob: makeProb([]MCQOption{
				{Key: "A", Label: "one"},
				{Key: "B", Label: "two"},
			}, "Z"),
		},
		{
			name: "single option",
			prob: makeProb([]MCQOption{
				{Key: "A", Label: "only"},
			}, "A"),
		},
		{
			name: "more than 26 options",
			prob: makeProb(twentySeven, "1"),
		},
	}

	for _, tc := range skipCases {
		t.Run(tc.name, func(t *testing.T) {
			got := shuffleMCQOptions(tc.prob, "edge_case", 42)
			if !reflect.DeepEqual(got, tc.prob) {
				t.Fatalf("expected prob unchanged for %s\ngot=%+v\nwant=%+v", tc.name, got, tc.prob)
			}
		})
	}

	caseMismatchCases := []struct {
		name         string
		opts         []MCQOption
		choice       string
		correctLabel string
	}{
		{
			name: "lowercase options with uppercase choice",
			opts: []MCQOption{
				{Key: "a", Label: "alpha"},
				{Key: "b", Label: "beta"},
				{Key: "c", Label: "gamma"},
			},
			choice:       "A",
			correctLabel: "alpha",
		},
		{
			name: "uppercase options with lowercase choice",
			opts: []MCQOption{
				{Key: "A", Label: "alpha"},
				{Key: "B", Label: "beta"},
				{Key: "C", Label: "gamma"},
			},
			choice:       "a",
			correctLabel: "alpha",
		},
	}

	for _, tc := range caseMismatchCases {
		t.Run(tc.name, func(t *testing.T) {
			orig := makeProb(tc.opts, tc.choice)
			got := shuffleMCQOptions(orig, "case_mismatch", 1)
			repeat := shuffleMCQOptions(orig, "case_mismatch", 1)
			if !reflect.DeepEqual(got, repeat) {
				t.Fatalf("shuffleMCQOptions is not deterministic")
			}

			// Verify determinism and that at least one seed permutes option order.
			orderChanged := false
			for seed := int64(1); seed <= 20; seed++ {
				cand := shuffleMCQOptions(orig, "case_mismatch", seed)
				if !reflect.DeepEqual(mcqLabelMultiset(cand.Question.Options), mcqLabelMultiset(orig.Question.Options)) {
					t.Fatalf("seed %d: label multiset changed", seed)
				}
				for i, opt := range cand.Question.Options {
					if opt.Label != orig.Question.Options[i].Label {
						orderChanged = true
						break
					}
				}
				if orderChanged {
					break
				}
			}
			if !orderChanged {
				t.Fatalf("expected at least one seed to change option order")
			}

			mcqAssertSequentialKeys(t, tc.name, got.Question.Options)
			if gotLabel := mcqCorrectLabel(t, tc.name, got); gotLabel != tc.correctLabel {
				t.Fatalf("correct option label = %q, want %q", gotLabel, tc.correctLabel)
			}

			newKey := got.Solution.CorrectAnswers["choice"]
			if !Grade(got, map[string]string{"choice": newKey}).IsCorrect {
				t.Fatalf("Grade rejected new correct key %q", newKey)
			}
			for _, opt := range got.Question.Options {
				if opt.Key == newKey {
					continue
				}
				if Grade(got, map[string]string{"choice": opt.Key}).IsCorrect {
					t.Fatalf("Grade accepted wrong option key %q (correct=%q)", opt.Key, newKey)
				}
			}
		})
	}
}
