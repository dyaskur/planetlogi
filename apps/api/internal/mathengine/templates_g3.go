package mathengine

import (
	"fmt"
	"math/rand"
)

type g3BarChartContext struct {
	en       string
	id       string
	suffixEN string
	suffixID string
}

var g3BarChartContexts = []g3BarChartContext{
	{en: "books", id: "buku", suffixEN: "books", suffixID: "buku"},
	{en: "shells", id: "kerang", suffixEN: "shells", suffixID: "kerang"},
	{en: "crystals", id: "kristal", suffixEN: "crystals", suffixID: "kristal"},
	{en: "badges", id: "lencana", suffixEN: "badges", suffixID: "lencana"},
	{en: "paper rockets", id: "roket kertas", suffixEN: "rockets", suffixID: "roket"},
	{en: "star cards", id: "kartu bintang", suffixEN: "cards", suffixID: "kartu"},
}

var g3BarChartLabels = []string{"A", "B", "C"}

func g3BarChartDiagram(orientation string, tickStep, tickCount int, values []int) *DiagramSpec {
	labels := g3BarChartLabels[:len(values)]
	bars := make([]map[string]any, len(values))
	for i, v := range values {
		bars[i] = map[string]any{"label": labels[i], "value": v}
	}
	return &DiagramSpec{
		Type: "bar_chart",
		Params: map[string]any{
			"orientation": orientation,
			"tickStep":    tickStep,
			"tickCount":   tickCount,
			"bars":        bars,
		},
	}
}

func g3BarChartHasTwoPositive(ticks []int) bool {
	positive := 0
	for _, t := range ticks {
		if t > 0 {
			positive++
		}
	}
	return positive >= 2
}

func grade3ExpandedTemplates() []TemplateMeta {
	return []TemplateMeta{
		{
			Code: "g3_place_value_10000", Grade: 3, SkillCode: "num-place-value-10000",
			SkillName: LocaleText{EN: "Place Value up to 10,000", ID: "Nilai Tempat sampai 10.000"},
			TopicCode: "g3-numbers-10000", CurriculumCode: "SINGAPORE_MOE",
			Curricula: []string{"SINGAPORE_MOE", "KURIKULUM_MERDEKA", "CAMBRIDGE_0096"}, Category: "CORE",
			Difficulty: 2, InputType: InputSingleNumeric,
			Version: 2,
			LegacyGenerate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				th := 1 + rng.Intn(8)
				pickOther := func() int {
					d := rng.Intn(9)
					if d >= th {
						return d + 1
					}
					return d
				}
				h := pickOther()
				if h == 0 {
					h = pickOther()
				}
				t := pickOther()
				o := pickOther()
				num := th*1000 + h*100 + t*10 + o
				ans := th * 1000
				stem := LocaleText{
					EN: fmt.Sprintf("What is the value of the digit %d in the number %d?", th, num),
					ID: fmt.Sprintf("Berapa nilai angka %d pada bilangan %d?", th, num),
				}.For(locale)
				return buildSingleNumeric("g3_place_value_10000", seed, 3, "num-place-value-10000",
					LocaleText{EN: "Place Value up to 10,000", ID: "Nilai Tempat sampai 10.000"}, "SINGAPORE_MOE", 2, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", ans), "",
					[]string{LocaleText{EN: "The first digit of a 4-digit number stands for thousands.", ID: "Angka paling depan pada bilangan 4 angka menempati ribuan."}.For(locale)}, nil,
					[]SolutionStep{{Text: fmt.Sprintf("%d × 1000 = %d", th, ans)}})
			},
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				spec := generatePlaceValueSpec(rng, 4)
				stem := LocaleText{
					EN: fmt.Sprintf("What is the value of the digit %d in the number %s?", spec.Digit, formatLocaleInt(spec.Number, "en")),
					ID: fmt.Sprintf("Berapa nilai angka %d pada bilangan %s?", spec.Digit, formatLocaleInt(spec.Number, "id")),
				}.For(locale)
				return buildSingleNumeric("g3_place_value_10000", seed, 3, "num-place-value-10000",
					LocaleText{EN: "Place Value up to 10,000", ID: "Nilai Tempat sampai 10.000"}, "SINGAPORE_MOE", 2, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", spec.Answer), "",
					[]string{spec.Hint().For(locale)}, nil,
					[]SolutionStep{{Text: spec.Step().For(locale)}})
			},
		},
		{
			Code: "g3_round_nearest_100", Grade: 3, SkillCode: "num-round-100",
			SkillName: LocaleText{EN: "Round to Nearest 100", ID: "Membulatkan ke Ratusan Terdekat"},
			TopicCode: "g3-numbers-10000", CurriculumCode: "CAMBRIDGE_0096",
			Curricula: []string{"CAMBRIDGE_0096", "SINGAPORE_MOE", "KURIKULUM_MERDEKA"}, Category: "CORE",
			Difficulty: 2, InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				base := (12 + rng.Intn(40)) * 100
				rem := 12 + rng.Intn(80)
				n := base + rem
				rounded := base
				if rem >= 50 {
					rounded = base + 100
				}
				stem := LocaleText{
					EN: fmt.Sprintf("Round %d to the nearest hundred.", n),
					ID: fmt.Sprintf("Bulatkan %d ke ratusan terdekat.", n),
				}.For(locale)
				return buildSingleNumeric("g3_round_nearest_100", seed, 3, "num-round-100",
					LocaleText{EN: "Round to Nearest 100", ID: "Membulatkan ke Ratusan Terdekat"}, "CAMBRIDGE_0096", 2, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", rounded), "",
					[]string{LocaleText{EN: "Look at the tens digit: 5 or more rounds up.", ID: "Lihat angka puluhan: 5 atau lebih dibulatkan ke atas."}.For(locale)}, nil,
					[]SolutionStep{{Text: fmt.Sprintf("%d → %d", n, rounded)}})
			},
		},
		{
			Code: "g3_sub_4digit", Grade: 3, SkillCode: "num-sub-4digit",
			SkillName: LocaleText{EN: "4-Digit Subtraction", ID: "Pengurangan 4 Angka"},
			TopicCode: "g3-numbers-10000", CurriculumCode: "KURIKULUM_MERDEKA",
			Curricula: []string{"KURIKULUM_MERDEKA", "SINGAPORE_MOE", "CAMBRIDGE_0096"}, Category: "CORE",
			Difficulty: 3, InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				a := 3500 + rng.Intn(4500)
				b := 1200 + rng.Intn(2000)
				ans := a - b
				stem := LocaleText{
					EN: fmt.Sprintf("Calculate %d − %d = ?", a, b),
					ID: fmt.Sprintf("Hitung %d − %d = ?", a, b),
				}.For(locale)
				return buildSingleNumeric("g3_sub_4digit", seed, 3, "num-sub-4digit",
					LocaleText{EN: "4-Digit Subtraction", ID: "Pengurangan 4 Angka"}, "KURIKULUM_MERDEKA", 3, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", ans), "",
					[]string{LocaleText{EN: "Use the column grid to subtract ones, tens, hundreds, then thousands.", ID: "Gunakan grid bersusun untuk mengurangi satuan sampai ribuan."}.For(locale)}, nil,
					[]SolutionStep{{Text: fmt.Sprintf("%d − %d = %d", a, b, ans)}})
			},
		},
		{
			Code: "g3_mul_3x1", Grade: 3, SkillCode: "num-mul-3x1",
			SkillName: LocaleText{EN: "Multiply 3-Digit by 1-Digit", ID: "Perkalian 3 Angka dengan 1 Angka"},
			TopicCode: "g3-mul-div", CurriculumCode: "SINGAPORE_MOE",
			Curricula: []string{"SINGAPORE_MOE", "KURIKULUM_MERDEKA", "CAMBRIDGE_0096"}, Category: "CORE",
			Difficulty: 3, InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				a := 120 + rng.Intn(350)
				b := 3 + rng.Intn(6)
				ans := a * b
				stem := LocaleText{
					EN: fmt.Sprintf("Calculate %d × %d = ?", a, b),
					ID: fmt.Sprintf("Hitung %d × %d = ?", a, b),
				}.For(locale)
				return buildSingleNumeric("g3_mul_3x1", seed, 3, "num-mul-3x1",
					LocaleText{EN: "Multiply 3-Digit by 1-Digit", ID: "Perkalian 3 Angka dengan 1 Angka"}, "SINGAPORE_MOE", 3, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", ans), "",
					[]string{LocaleText{EN: "Multiply ones, tens, and hundreds separately with regrouping.", ID: "Kalikan satuan, puluhan, lalu ratusan dengan menyimpan."}.For(locale)}, nil,
					[]SolutionStep{{Text: fmt.Sprintf("%d × %d = %d", a, b, ans)}})
			},
		},
		{
			Code: "g3_div_exact_3x1", Grade: 3, SkillCode: "num-div-3x1",
			SkillName: LocaleText{EN: "Divide 3-Digit by 1-Digit", ID: "Pembagian 3 Angka dengan 1 Angka"},
			TopicCode: "g3-mul-div", CurriculumCode: "KURIKULUM_MERDEKA",
			Curricula: []string{"KURIKULUM_MERDEKA", "SINGAPORE_MOE"}, Category: "CORE",
			Difficulty: 3, InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				d := 3 + rng.Intn(6)
				minQ := (100 + d - 1) / d
				maxQ := 999 / d
				q := minQ + rng.Intn(maxQ-minQ+1)
				n := d * q
				stem := LocaleText{
					EN: fmt.Sprintf("Calculate %d ÷ %d = ?", n, d),
					ID: fmt.Sprintf("Hitung %d ÷ %d = ?", n, d),
				}.For(locale)
				return buildSingleNumeric("g3_div_exact_3x1", seed, 3, "num-div-3x1",
					LocaleText{EN: "Divide 3-Digit by 1-Digit", ID: "Pembagian 3 Angka dengan 1 Angka"}, "KURIKULUM_MERDEKA", 3, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", q), "",
					[]string{LocaleText{EN: "Divide from the leftmost place value step by step.", ID: "Bagi dari nilai tempat paling kiri secara bertahap."}.For(locale)}, nil,
					[]SolutionStep{{Text: fmt.Sprintf("%d ÷ %d = %d", n, d, q)}})
			},
		},
		{
			Code: "g3_two_step_mul_div", Grade: 3, SkillCode: "wp-two-step-mul-div",
			SkillName: LocaleText{EN: "2-Step Multiply & Share", ID: "Soal Cerita 2 Langkah Kali & Bagi"},
			TopicCode: "g3-mul-div", CurriculumCode: "EXPLORER_SERIES",
			Curricula: []string{"EXPLORER_SERIES", "SINGAPORE_MOE", "CHALLENGING_MATHS"}, Category: "WORD_PROBLEM",
			Difficulty: 3, InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				boxes := 4 + rng.Intn(4)
				perBox := 6 * (1 + rng.Intn(3))
				kids := 3
				total := boxes * perBox
				ans := total / kids
				stem := LocaleText{
					EN: fmt.Sprintf("There are %d crates with %d apples in each crate. If the apples are shared equally among %d teams, how many apples does each team get?", boxes, perBox, kids),
					ID: fmt.Sprintf("Ada %d peti berisi masing-masing %d apel. Jika semua apel dibagi rata kepada %d tim, berapa apel yang diterima tiap tim?", boxes, perBox, kids),
				}.For(locale)
				diagram := &DiagramSpec{Type: "object_count", Params: map[string]any{"groups": boxes, "perGroup": perBox, "icon": "cube"}}
				return buildSingleNumeric("g3_two_step_mul_div", seed, 3, "wp-two-step-mul-div",
					LocaleText{EN: "2-Step Multiply & Share", ID: "Soal Cerita 2 Langkah Kali & Bagi"}, "EXPLORER_SERIES", 3, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", ans), LocaleText{EN: "apples", ID: "apel"}.For(locale),
					[]string{LocaleText{EN: "Find total apples first, then divide by the number of teams.", ID: "Cari total apel dulu, lalu bagi dengan banyak tim."}.For(locale)}, diagram,
					[]SolutionStep{{Diagram: diagram, Text: fmt.Sprintf("%d × %d = %d → %d ÷ %d = %d", boxes, perBox, total, total, kids, ans)}})
			},
		},
		{
			Code: "g3_simplify_fraction", Grade: 3, SkillCode: "frac-simplify",
			SkillName: LocaleText{EN: "Simplify Fractions", ID: "Menyederhanakan Pecahan"},
			TopicCode: "g3-fractions", CurriculumCode: "SINGAPORE_MOE",
			Curricula: []string{"SINGAPORE_MOE", "CAMBRIDGE_0096", "KURIKULUM_MERDEKA"}, Category: "CORE",
			Difficulty: 3, InputType: InputFraction,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				numBase := []int{1, 1, 2, 3}[rng.Intn(4)]
				denBase := []int{2, 3, 5, 4}[rng.Intn(4)]
				if numBase >= denBase {
					numBase = 1
				}
				mult := 2 + rng.Intn(3)
				num := numBase * mult
				den := denBase * mult
				g := gcd(num, den)
				stem := LocaleText{
					EN: fmt.Sprintf("Write %d/%d in its simplest form.", num, den),
					ID: fmt.Sprintf("Tuliskan %d/%d dalam bentuk paling sederhana.", num, den),
				}.For(locale)
				p := buildFraction("g3_simplify_fraction", seed, 3, "frac-simplify",
					LocaleText{EN: "Simplify Fractions", ID: "Menyederhanakan Pecahan"}, "SINGAPORE_MOE", 3, locale, stem, num/g, den/g,
					[]string{LocaleText{EN: fmt.Sprintf("Divide both numerator and denominator by %d.", g), ID: fmt.Sprintf("Bagi pembilang dan penyebut dengan %d.", g)}.For(locale)},
					[]SolutionStep{{Text: fmt.Sprintf("%d/%d ÷ %d/%d = %d/%d", num, den, g, g, num/g, den/g)}})
				p.GradingStrategy = "reduced_fraction"
				return AttachStagedHints(p, StagedHintSpec{Kind: "frac_simplify", N1: num, D1: den})
			},
		},
		{
			Code: "g3_compare_unlike_frac_mcq", Grade: 3, SkillCode: "frac-compare-unlike",
			SkillName: LocaleText{EN: "Compare Fractions", ID: "Membandingkan Pecahan Berbeda"},
			TopicCode: "g3-fractions", CurriculumCode: "CAMBRIDGE_0096",
			Curricula: []string{"CAMBRIDGE_0096", "SINGAPORE_MOE"}, Category: "CORE",
			Difficulty: 3, InputType: InputMCQ, Version: 3,
			LegacyGenerate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				smallOpts := []struct{ n, d int }{{1, 6}, {1, 8}, {1, 5}}
				smallPick := smallOpts[rng.Intn(len(smallOpts))]
				small := fmt.Sprintf("%d/%d", smallPick.n, smallPick.d)
				mid1 := "1/4"
				mid2 := "1/3"
				big := "3/4"
				opts := []MCQOption{
					{Key: "A", Label: small},
					{Key: "B", Label: mid1},
					{Key: "C", Label: mid2},
					{Key: "D", Label: big},
				}
				stem := LocaleText{
					EN: "Which of the following fractions is the greatest?",
					ID: "Pecahan manakah yang nilainya paling besar?",
				}.For(locale)
				return AttachStagedHints(buildMCQ("g3_compare_unlike_frac_mcq", seed, 3, "frac-compare-unlike",
					LocaleText{EN: "Compare Fractions", ID: "Membandingkan Pecahan Berbeda"}, "CAMBRIDGE_0096", 3, locale, stem, opts, "D",
					[]string{LocaleText{EN: "Compare each fraction with 1/2.", ID: "Bandingkan setiap pecahan dengan 1/2."}.For(locale)},
					[]SolutionStep{{Text: LocaleText{EN: "Only 3/4 is greater than 1/2.", ID: "Hanya 3/4 yang lebih besar dari 1/2."}.For(locale)}}),
					StagedHintSpec{Kind: "frac_compare_unlike", Fractions: [][2]int{{smallPick.n, smallPick.d}, {1, 4}, {1, 3}, {3, 4}}, CompareGreatest: true})
			},
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				type fracItem struct {
					n, d int
				}
				// Pairwise distinct proper fractions (no equivalent duplicates).
				pool := []fracItem{
					{1, 10}, {1, 8}, {1, 6}, {1, 5}, {1, 4}, {1, 3}, {3, 8},
					{2, 5}, {1, 2}, {3, 5}, {5, 8}, {2, 3}, {3, 4}, {4, 5},
					{5, 6}, {7, 8},
				}
				idxs := rng.Perm(len(pool))[:4]
				chosen := []fracItem{pool[idxs[0]], pool[idxs[1]], pool[idxs[2]], pool[idxs[3]]}
				askGreatest := rng.Intn(2) == 0
				bestIdx := 0
				for i := 1; i < len(chosen); i++ {
					cmp := chosen[i].n*chosen[bestIdx].d - chosen[bestIdx].n*chosen[i].d
					if (askGreatest && cmp > 0) || (!askGreatest && cmp < 0) {
						bestIdx = i
					}
				}
				keys := []string{"A", "B", "C", "D"}
				opts := make([]MCQOption, 4)
				for i, f := range chosen {
					opts[i] = MCQOption{Key: keys[i], Label: fmt.Sprintf("%d/%d", f.n, f.d)}
				}
				best := chosen[bestIdx]
				commonDen := 1
				for _, f := range chosen {
					commonDen = (commonDen * f.d) / gcd(commonDen, f.d)
				}
				stem := LocaleText{
					EN: "Which of the following fractions is the greatest?",
					ID: "Pecahan manakah yang nilainya paling besar?",
				}.For(locale)
				step := LocaleText{
					EN: fmt.Sprintf("Using common denominator %d, %d/%d (= %d/%d) is the greatest.", commonDen, best.n, best.d, best.n*(commonDen/best.d), commonDen),
					ID: fmt.Sprintf("Dengan penyebut sama %d, %d/%d (= %d/%d) adalah yang paling besar.", commonDen, best.n, best.d, best.n*(commonDen/best.d), commonDen),
				}.For(locale)
				if !askGreatest {
					stem = LocaleText{
						EN: "Which of the following fractions is the smallest?",
						ID: "Pecahan manakah yang nilainya paling kecil?",
					}.For(locale)
					step = LocaleText{
						EN: fmt.Sprintf("Using common denominator %d, %d/%d (= %d/%d) is the smallest.", commonDen, best.n, best.d, best.n*(commonDen/best.d), commonDen),
						ID: fmt.Sprintf("Dengan penyebut sama %d, %d/%d (= %d/%d) adalah yang paling kecil.", commonDen, best.n, best.d, best.n*(commonDen/best.d), commonDen),
					}.For(locale)
				}
				fractions := make([][2]int, len(chosen))
				for i, f := range chosen {
					fractions[i] = [2]int{f.n, f.d}
				}
				return AttachStagedHints(buildMCQ("g3_compare_unlike_frac_mcq", seed, 3, "frac-compare-unlike",
					LocaleText{EN: "Compare Fractions", ID: "Membandingkan Pecahan Berbeda"}, "CAMBRIDGE_0096", 3, locale, stem, opts, keys[bestIdx],
					[]string{LocaleText{EN: "Convert the fractions to a common denominator, or compare each one to half.", ID: "Samakan penyebut pecahan-pecahan tersebut, atau bandingkan masing-masing dengan setengah."}.For(locale)},
					[]SolutionStep{{Text: step}}),
					StagedHintSpec{Kind: "frac_compare_unlike", Fractions: fractions, CompareGreatest: askGreatest})
			},
		},
		{
			Code: "g3_sub_related_fractions", Grade: 3, SkillCode: "frac-sub-related",
			SkillName: LocaleText{EN: "Subtract Related Fractions", ID: "Pengurangan Pecahan Senilai"},
			TopicCode: "g3-fractions", CurriculumCode: "SINGAPORE_MOE",
			Curricula: []string{"SINGAPORE_MOE", "KURIKULUM_MERDEKA"}, Category: "CORE",
			Difficulty: 3, InputType: InputFraction,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				baseDen := 2 + rng.Intn(3) // 2, 3, 4
				bigDen := baseDen * 2
				a := 2 + rng.Intn(bigDen-2)
				b := 1
				num := a - b
				if num <= 0 {
					num = 1
					a = 2
				}
				g := gcd(num, bigDen)
				stem := LocaleText{
					EN: fmt.Sprintf("Subtract: %d/%d − %d/%d = ?", a, bigDen, 1, bigDen),
					ID: fmt.Sprintf("Kurangkan: %d/%d − %d/%d = ?", a, bigDen, 1, bigDen),
				}.For(locale)
				displayN1, displayD1 := a, bigDen
				if a%2 == 0 && a/2 > 0 {
					displayN1, displayD1 = a/2, baseDen
					stem = LocaleText{
						EN: fmt.Sprintf("Subtract: %d/%d − 1/%d = ?", a/2, baseDen, bigDen),
						ID: fmt.Sprintf("Kurangkan: %d/%d − 1/%d = ?", a/2, baseDen, bigDen),
					}.For(locale)
				}
				specKind := "frac_sub_unlike"
				if displayD1 == bigDen {
					specKind = "frac_sub_like"
				}
				return AttachStagedHints(buildFraction("g3_sub_related_fractions", seed, 3, "frac-sub-related",
					LocaleText{EN: "Subtract Related Fractions", ID: "Pengurangan Pecahan Senilai"}, "SINGAPORE_MOE", 3, locale, stem, num/g, bigDen/g,
					[]string{LocaleText{EN: fmt.Sprintf("Convert to denominator %d first.", bigDen), ID: fmt.Sprintf("Samakan penyebut menjadi %d terlebih dahulu.", bigDen)}.For(locale)},
					[]SolutionStep{{Text: fmt.Sprintf("%d/%d − 1/%d = %d/%d", a, bigDen, bigDen, num/g, bigDen/g)}}),
					StagedHintSpec{Kind: specKind, N1: displayN1, D1: displayD1, N2: 1, D2: bigDen})
			},
		},
		{
			Code: "g3_km_to_m", Grade: 3, SkillCode: "measure-km-m",
			SkillName: LocaleText{EN: "Convert km & m to Meters", ID: "Konversi km & m ke Meter"},
			TopicCode: "g3-measurement-time", CurriculumCode: "KURIKULUM_MERDEKA",
			Curricula: []string{"KURIKULUM_MERDEKA", "SINGAPORE_MOE", "CAMBRIDGE_0096"}, Category: "CORE",
			Difficulty: 2, InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				km := 1 + rng.Intn(7)
				m := (1 + rng.Intn(9)) * 50
				ans := km*1000 + m
				stem := LocaleText{
					EN: fmt.Sprintf("Convert %d km %d m into meters.", km, m),
					ID: fmt.Sprintf("Ubah %d km %d m menjadi meter.", km, m),
				}.For(locale)
				return buildSingleNumeric("g3_km_to_m", seed, 3, "measure-km-m",
					LocaleText{EN: "Convert km & m to Meters", ID: "Konversi km & m ke Meter"}, "KURIKULUM_MERDEKA", 2, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", ans), "m",
					[]string{LocaleText{EN: "1 km = 1,000 m.", ID: "1 km = 1.000 m."}.For(locale)}, nil,
					[]SolutionStep{{Text: fmt.Sprintf("%d × 1000 + %d = %d m", km, m, ans)}})
			},
		},
		{
			Code: "g3_litres_ml_convert", Grade: 3, SkillCode: "measure-l-ml",
			SkillName: LocaleText{EN: "Convert Litres & Millilitres", ID: "Konversi Liter & Mililiter"},
			TopicCode: "g3-measurement-time", CurriculumCode: "SINGAPORE_MOE",
			Curricula: []string{"SINGAPORE_MOE", "KURIKULUM_MERDEKA"}, Category: "CORE",
			Difficulty: 2, InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				l := 2 + rng.Intn(5)
				ml := (1 + rng.Intn(8)) * 100
				ans := l*1000 + ml
				stem := LocaleText{
					EN: fmt.Sprintf("A fuel tank holds %d L %d mL. How many mL is that?", l, ml),
					ID: fmt.Sprintf("Tangki bahan bakar berisi %d L %d mL. Berapa mL seluruhnya?", l, ml),
				}.For(locale)
				return buildSingleNumeric("g3_litres_ml_convert", seed, 3, "measure-l-ml",
					LocaleText{EN: "Convert Litres & Millilitres", ID: "Konversi Liter & Mililiter"}, "SINGAPORE_MOE", 2, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", ans), "mL",
					[]string{LocaleText{EN: "1 L = 1,000 mL.", ID: "1 L = 1.000 mL."}.For(locale)}, nil,
					[]SolutionStep{{Text: fmt.Sprintf("%d × 1000 + %d = %d mL", l, ml, ans)}})
			},
		},
		{
			Code: "g3_elapsed_hours_mins", Grade: 3, SkillCode: "measure-elapsed-hours",
			SkillName: LocaleText{EN: "Duration in Hours & Minutes", ID: "Durasi Jam & Menit"},
			TopicCode: "g3-measurement-time", CurriculumCode: "EXPLORER_SERIES",
			Curricula: []string{"EXPLORER_SERIES", "SINGAPORE_MOE", "CAMBRIDGE_0096"}, Category: "EXPLORER",
			Difficulty: 3, InputType: InputMultiNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				startH := 8 + rng.Intn(4)
				durH := 1 + rng.Intn(2)
				durM := 15 + rng.Intn(3)*15 // 15, 30, 45
				endH := startH + durH
				stem := LocaleText{
					EN: fmt.Sprintf("A science mission starts at %02d:00 and finishes at %02d:%02d. How long did it last?", startH, endH, durM),
					ID: fmt.Sprintf("Misi sains dimulai pukul %02d:00 dan selesai pukul %02d:%02d. Berapa lama durasinya?", startH, endH, durM),
				}.For(locale)
				return buildMultiNumeric("g3_elapsed_hours_mins", seed, 3, "measure-elapsed-hours",
					LocaleText{EN: "Duration in Hours & Minutes", ID: "Durasi Jam & Menit"}, "EXPLORER_SERIES", 3, locale, stem,
					[]InputPart{
						{Key: "hours", Label: LocaleText{EN: "Hours", ID: "Jam"}.For(locale)},
						{Key: "minutes", Label: LocaleText{EN: "Minutes", ID: "Menit"}.For(locale)},
					},
					map[string]string{"hours": fmt.Sprintf("%d", durH), "minutes": fmt.Sprintf("%d", durM)},
					[]string{LocaleText{EN: "Subtract the start time from the end time.", ID: "Kurangi waktu selesai dengan waktu mulai."}.For(locale)},
					[]SolutionStep{{Text: fmt.Sprintf("%02d:%02d − %02d:00 = %dh %dm", endH, durM, startH, durH, durM)}})
			},
		},
		{
			Code: "g3_money_add_sub", Grade: 3, SkillCode: "measure-money-total-g3",
			SkillName: LocaleText{EN: "Adding Prices", ID: "Menjumlahkan Harga"},
			TopicCode: "g3-measurement-time", CurriculumCode: "KURIKULUM_MERDEKA",
			Curricula: []string{"KURIKULUM_MERDEKA", "EXPLORER_SERIES", "SINGAPORE_MOE"}, Category: "WORD_PROBLEM",
			Difficulty: 2, InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				a := (15 + rng.Intn(25)) * 10
				b := (12 + rng.Intn(20)) * 10
				total := a + b
				stem := LocaleText{
					EN: fmt.Sprintf("A telescope kit costs %d Astro Coins and a star map costs %d Astro Coins. What is the total cost?", a, b),
					ID: fmt.Sprintf("Kit teleskop berharga %d Koin Astro dan peta bintang berharga %d Koin Astro. Berapa total harganya?", a, b),
				}.For(locale)
				model := func(last map[string]any) *DiagramSpec {
					return &DiagramSpec{Type: "bar_model", Params: map[string]any{"bars": []map[string]any{
						{"label": LocaleText{EN: "Kit", ID: "Kit"}.For(locale), "units": a, "value": fmt.Sprint(a)},
						{"label": LocaleText{EN: "Map", ID: "Peta"}.For(locale), "units": b, "value": fmt.Sprint(b)},
						last,
					}}}
				}
				diagram := model(map[string]any{"label": "Total", "parts": []int{a, b}, "value": "?"})
				solved := model(map[string]any{"label": "Total", "units": total, "value": fmt.Sprint(total)})
				return AttachStagedHints(buildSingleNumeric("g3_money_add_sub", seed, 3, "measure-money-total-g3",
					LocaleText{EN: "Adding Prices", ID: "Menjumlahkan Harga"}, "KURIKULUM_MERDEKA", 2, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", total), LocaleText{EN: "coins", ID: "koin"}.For(locale),
					[]string{LocaleText{EN: "Add both prices together.", ID: "Jumlahkan kedua harga."}.For(locale)}, diagram,
					[]SolutionStep{{Diagram: solved, Text: fmt.Sprintf("%d + %d = %d", a, b, total)}}),
					StagedHintSpec{Kind: "add", A: a, B: b})
			},
		},
		{
			Code: "g3_area_square", Grade: 3, SkillCode: "geo-area-square",
			SkillName: LocaleText{EN: "Area of a Square", ID: "Luas Persegi"},
			TopicCode: "g3-area-perimeter", CurriculumCode: "SINGAPORE_MOE",
			Curricula: []string{"SINGAPORE_MOE", "KURIKULUM_MERDEKA", "CAMBRIDGE_0096"}, Category: "CORE",
			Difficulty: 2, InputType: InputSingleNumeric, Version: 2,
			LegacyGenerate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				s := 4 + rng.Intn(9)
				area := s * s
				diag := &DiagramSpec{Type: "rectangle_grid", Params: map[string]any{"length": s, "width": s, "unit": "cm"}}
				stem := LocaleText{
					EN: fmt.Sprintf("Find the area of a square tile with side %d cm.", s),
					ID: fmt.Sprintf("Hitung luas ubin persegi dengan panjang sisi %d cm.", s),
				}.For(locale)
				return buildSingleNumeric("g3_area_square", seed, 3, "geo-area-square",
					LocaleText{EN: "Area of a Square", ID: "Luas Persegi"}, "SINGAPORE_MOE", 2, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", area), "cm²",
					[]string{LocaleText{EN: "Area of a square = side × side.", ID: "Luas persegi = sisi × sisi."}.For(locale)},
					diag,
					[]SolutionStep{{Text: fmt.Sprintf("%d × %d = %d cm²", s, s, area)}})
			},
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				s := 2 + rng.Intn(19) // 2..20
				area := s * s
				unit := "cm"
				if rng.Intn(2) == 1 {
					unit = "m"
				}
				nouns := []LocaleText{
					{EN: "tile", ID: "ubin"},
					{EN: "solar panel", ID: "panel surya"},
					{EN: "garden plot", ID: "taman"},
				}
				noun := nouns[rng.Intn(len(nouns))]
				diag := &DiagramSpec{Type: "rectangle_grid", Params: map[string]any{"length": s, "width": s, "unit": unit}}
				stem := LocaleText{
					EN: fmt.Sprintf("Find the area of a square %s with side %d %s.", noun.EN, s, unit),
					ID: fmt.Sprintf("Hitung luas %s persegi dengan panjang sisi %d %s.", noun.ID, s, unit),
				}.For(locale)
				return buildSingleNumeric("g3_area_square", seed, 3, "geo-area-square",
					LocaleText{EN: "Area of a Square", ID: "Luas Persegi"}, "SINGAPORE_MOE", 2, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", area), unit+"²",
					[]string{LocaleText{EN: "Area of a square = side × side.", ID: "Luas persegi = sisi × sisi."}.For(locale)},
					diag,
					[]SolutionStep{{Text: fmt.Sprintf("%d × %d = %d %s²", s, s, area, unit)}})
			},
		},
		{
			Code: "g3_perimeter_from_area", Grade: 3, SkillCode: "geo-perimeter-from-area",
			SkillName: LocaleText{EN: "Perimeter from Area & Length", ID: "Keliling dari Luas & Panjang"},
			TopicCode: "g3-area-perimeter", CurriculumCode: "CHALLENGING_MATHS",
			Curricula: []string{"CHALLENGING_MATHS", "SINGAPORE_MOE"}, Category: "CHALLENGING",
			Difficulty: 4, InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				l := 7 + rng.Intn(8)
				w := 3 + rng.Intn(5)
				area := l * w
				perim := 2 * (l + w)
				stem := LocaleText{
					EN: fmt.Sprintf("A rectangular solar deck has area %d m² and length %d m. What is its perimeter?", area, l),
					ID: fmt.Sprintf("Dek surya persegi panjang memiliki luas %d m² dan panjang %d m. Berapa kelilingnya?", area, l),
				}.For(locale)
				return buildSingleNumeric("g3_perimeter_from_area", seed, 3, "geo-perimeter-from-area",
					LocaleText{EN: "Perimeter from Area & Length", ID: "Keliling dari Luas & Panjang"}, "CHALLENGING_MATHS", 4, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", perim), "m",
					[]string{LocaleText{EN: "Find width = Area ÷ Length first.", ID: "Cari lebar = Luas ÷ Panjang terlebih dahulu."}.For(locale)}, nil,
					[]SolutionStep{{Text: fmt.Sprintf("w = %d ÷ %d = %d m → P = 2 × (%d + %d) = %d m", area, l, w, l, w, perim)}})
			},
		},
		{
			Code: "g3_angle_types_mcq", Grade: 3, SkillCode: "geo-angle-types",
			SkillName: LocaleText{EN: "Acute, Right & Obtuse Angles", ID: "Sudut Lancip, Siku-siku & Tumpul"},
			TopicCode: "g3-angles-graphs", CurriculumCode: "CAMBRIDGE_0096",
			Curricula: []string{"CAMBRIDGE_0096", "SINGAPORE_MOE", "KURIKULUM_MERDEKA"}, Category: "CORE",
			Difficulty: 2, InputType: InputMCQ,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				pick := rng.Intn(3)
				var deg int
				var key string
				switch pick {
				case 0:
					deg = 35 + rng.Intn(40)
					key = "A"
				case 1:
					deg = 90
					key = "B"
				default:
					deg = 105 + rng.Intn(55)
					key = "C"
				}
				opts := []MCQOption{
					{Key: "A", Label: LocaleText{EN: "Acute angle", ID: "Sudut lancip"}.For(locale)},
					{Key: "B", Label: LocaleText{EN: "Right angle", ID: "Sudut siku-siku"}.For(locale)},
					{Key: "C", Label: LocaleText{EN: "Obtuse angle", ID: "Sudut tumpul"}.For(locale)},
					{Key: "D", Label: LocaleText{EN: "Straight angle", ID: "Sudut lurus"}.For(locale)},
				}
				diag := &DiagramSpec{Type: "angle_figure", Params: map[string]any{"kind": "classify", "angles": []any{fmt.Sprintf("%d°", deg)}}}
				stem := LocaleText{
					EN: fmt.Sprintf("What type of angle measures %d°?", deg),
					ID: fmt.Sprintf("Termasuk jenis sudut apakah sudut sebesar %d°?", deg),
				}.For(locale)
				return buildMCQWithDiagram("g3_angle_types_mcq", seed, 3, "geo-angle-types",
					LocaleText{EN: "Acute, Right & Obtuse Angles", ID: "Sudut Lancip, Siku-siku & Tumpul"}, "CAMBRIDGE_0096", 2, "", LocaleText{},
					locale, stem, opts, key,
					[]string{LocaleText{EN: "Less than 90° is acute; 90° is right; between 90° and 180° is obtuse.", ID: "Kurang dari 90° lancip; 90° siku-siku; antara 90° dan 180° tumpul."}.For(locale)},
					diag,
					[]SolutionStep{{Text: fmt.Sprintf("%d°", deg)}})
			},
		},
		{
			Code: "g3_parallel_perp_mcq", Grade: 3, SkillCode: "geo-parallel-perp",
			SkillName: LocaleText{EN: "Parallel & Perpendicular Lines", ID: "Garis Sejajar & Tegak Lurus"},
			TopicCode: "g3-angles-graphs", CurriculumCode: "SINGAPORE_MOE",
			Curricula: []string{"SINGAPORE_MOE", "CAMBRIDGE_0096", "KURIKULUM_MERDEKA"}, Category: "CORE",
			Difficulty: 2, InputType: InputMCQ, Version: 3,
			LegacyGenerate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				askParallel := rng.Intn(2) == 0
				if askParallel {
					opts := []MCQOption{
						{Key: "A", Label: LocaleText{EN: "Parallel lines", ID: "Garis sejajar"}.For(locale)},
						{Key: "B", Label: LocaleText{EN: "Perpendicular lines", ID: "Garis tegak lurus"}.For(locale)},
						{Key: "C", Label: LocaleText{EN: "Curved lines", ID: "Garis lengkung"}.For(locale)},
						{Key: "D", Label: LocaleText{EN: "Intersecting at 45°", ID: "Berpotongan 45°"}.For(locale)},
					}
					stem := LocaleText{
						EN: "Two straight railway tracks stay the same distance apart and never meet. What kind of lines are they?",
						ID: "Dua rel lurus selalu berjarak sama dan tidak pernah bertemu. Disebut garis apakah keduanya?",
					}.For(locale)
					return buildMCQ("g3_parallel_perp_mcq", seed, 3, "geo-parallel-perp",
						LocaleText{EN: "Parallel & Perpendicular Lines", ID: "Garis Sejajar & Tegak Lurus"}, "SINGAPORE_MOE", 2, locale, stem, opts, "A",
						[]string{LocaleText{EN: "Parallel lines never cross.", ID: "Garis sejajar tidak pernah berpotongan."}.For(locale)},
						[]SolutionStep{{Text: LocaleText{EN: "They are parallel lines.", ID: "Keduanya adalah garis sejajar."}.For(locale)}})
				}
				opts := []MCQOption{
					{Key: "A", Label: LocaleText{EN: "Parallel lines", ID: "Garis sejajar"}.For(locale)},
					{Key: "B", Label: LocaleText{EN: "Perpendicular lines", ID: "Garis tegak lurus"}.For(locale)},
					{Key: "C", Label: LocaleText{EN: "Diagonal curves", ID: "Lengkungan diagonal"}.For(locale)},
					{Key: "D", Label: LocaleText{EN: "Acute lines", ID: "Garis lancip"}.For(locale)},
				}
				stem := LocaleText{
					EN: "Two straight lines meet to form a right angle (90°). What kind of lines are they?",
					ID: "Dua garis lurus bertemu membentuk sudut siku-siku (90°). Disebut garis apakah keduanya?",
				}.For(locale)
				return buildMCQ("g3_parallel_perp_mcq", seed, 3, "geo-parallel-perp",
					LocaleText{EN: "Parallel & Perpendicular Lines", ID: "Garis Sejajar & Tegak Lurus"}, "SINGAPORE_MOE", 2, locale, stem, opts, "B",
					[]string{LocaleText{EN: "Lines forming a 90° corner are perpendicular.", ID: "Garis yang membentuk sudut 90° saling tegak lurus."}.For(locale)},
					[]SolutionStep{{Text: LocaleText{EN: "They are perpendicular lines.", ID: "Keduanya adalah garis tegak lurus."}.For(locale)}})
			},
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				type lineScenario struct {
					parallel bool
					stem     LocaleText
				}
				scenarios := []lineScenario{
					{true, LocaleText{EN: "Two straight railway tracks stay the same distance apart and never meet. What kind of lines are they?", ID: "Dua rel lurus selalu berjarak sama dan tidak pernah bertemu. Disebut garis apakah keduanya?"}},
					{true, LocaleText{EN: "The opposite long edges of a rectangular table never meet and stay equal distance apart. What kind of lines are they?", ID: "Kedua tepi panjang yang berhadapan pada meja persegi panjang tidak pernah bertemu dan berjarak sama. Disebut garis apakah keduanya?"}},
					{true, LocaleText{EN: "The horizontal rungs of a straight ladder stay the same distance apart. What kind of lines are they?", ID: "Anak tangga mendatar pada sebuah tangga lurus selalu berjarak sama. Disebut garis apakah semuanya?"}},
					{true, LocaleText{EN: "The ruled lines on a notebook page run straight side by side and never cross. What kind of lines are they?", ID: "Garis-garis lurus pada kertas buku tulis berjajar rata dan tidak pernah berpotongan. Disebut garis apakah garis-garis itu?"}},
					{true, LocaleText{EN: "The left and right edges of a rectangular door stay the same distance apart. What kind of lines are they?", ID: "Tepi kiri dan tepi kanan sebuah pintu persegi panjang selalu berjarak sama. Disebut garis apakah keduanya?"}},
					{true, LocaleText{EN: "Two straight lane markings on a highway never meet even if extended forever. What kind of lines are they?", ID: "Dua garis marka jalan lurus tidak pernah bertemu meskipun diperpanjang terus. Disebut garis apakah keduanya?"}},
					{true, LocaleText{EN: "The top and bottom edges of a square tile stay the same distance apart. What kind of lines are they?", ID: "Tepi atas dan tepi bawah sebuah ubin persegi selalu berjarak sama. Disebut garis apakah keduanya?"}},
					{false, LocaleText{EN: "Two straight lines meet to form a right angle (90°). What kind of lines are they?", ID: "Dua garis lurus bertemu membentuk sudut siku-siku (90°). Disebut garis apakah keduanya?"}},
					{false, LocaleText{EN: "The top edge and side edge of a rectangular book meet at a 90° corner. What kind of lines are they?", ID: "Tepi atas dan tepi samping sebuah buku persegi panjang bertemu di sudut 90°. Disebut garis apakah keduanya?"}},
					{false, LocaleText{EN: "The two straight strokes of a plus sign (+) cross at a 90° right angle. What kind of lines are they?", ID: "Dua garis lurus pada tanda tambah (+) berpotongan membentuk sudut siku-siku 90°. Disebut garis apakah keduanya?"}},
					{false, LocaleText{EN: "A vertical wall and a flat floor meet to form a 90° angle. What kind of lines are they?", ID: "Dinding tegak dan lantai datar bertemu membentuk sudut 90°. Disebut garis apakah keduanya?"}},
					{false, LocaleText{EN: "The two straight lines of a capital letter L meet at a square 90° corner. What kind of lines are they?", ID: "Dua garis lurus pada huruf kapital L bertemu di sudut siku-siku 90°. Disebut garis apakah keduanya?"}},
					{false, LocaleText{EN: "Two straight roads cross at an intersection forming four 90° right angles. What kind of lines are they?", ID: "Dua jalan lurus berpotongan di persimpangan membentuk empat sudut siku-siku 90°. Disebut garis apakah keduanya?"}},
					{false, LocaleText{EN: "Two neighboring edges of a square frame meet at a 90° corner. What kind of lines are they?", ID: "Dua tepi berdekatan pada bingkai persegi bertemu di sudut 90°. Disebut garis apakah keduanya?"}},
				}
				sc := scenarios[rng.Intn(len(scenarios))]
				neutralHint := LocaleText{
					EN: "Check whether the lines stay the same distance apart without meeting, or meet at a 90° right-angle corner.",
					ID: "Periksa apakah kedua garis selalu berjarak sama tanpa bertemu, atau bertemu membentuk sudut siku-siku 90°.",
				}.For(locale)
				if sc.parallel {
					opts := []MCQOption{
						{Key: "A", Label: LocaleText{EN: "Parallel lines", ID: "Garis sejajar"}.For(locale)},
						{Key: "B", Label: LocaleText{EN: "Perpendicular lines", ID: "Garis tegak lurus"}.For(locale)},
						{Key: "C", Label: LocaleText{EN: "Curved lines", ID: "Garis lengkung"}.For(locale)},
						{Key: "D", Label: LocaleText{EN: "Intersecting at 45°", ID: "Berpotongan 45°"}.For(locale)},
					}
					return buildMCQ("g3_parallel_perp_mcq", seed, 3, "geo-parallel-perp",
						LocaleText{EN: "Parallel & Perpendicular Lines", ID: "Garis Sejajar & Tegak Lurus"}, "SINGAPORE_MOE", 2, locale, sc.stem.For(locale), opts, "A",
						[]string{neutralHint},
						[]SolutionStep{{Text: LocaleText{EN: "They are parallel lines.", ID: "Keduanya adalah garis sejajar."}.For(locale)}})
				}
				opts := []MCQOption{
					{Key: "A", Label: LocaleText{EN: "Parallel lines", ID: "Garis sejajar"}.For(locale)},
					{Key: "B", Label: LocaleText{EN: "Perpendicular lines", ID: "Garis tegak lurus"}.For(locale)},
					{Key: "C", Label: LocaleText{EN: "Diagonal curves", ID: "Lengkungan diagonal"}.For(locale)},
					{Key: "D", Label: LocaleText{EN: "Intersecting at 45°", ID: "Berpotongan 45°"}.For(locale)},
				}
				return buildMCQ("g3_parallel_perp_mcq", seed, 3, "geo-parallel-perp",
					LocaleText{EN: "Parallel & Perpendicular Lines", ID: "Garis Sejajar & Tegak Lurus"}, "SINGAPORE_MOE", 2, locale, sc.stem.For(locale), opts, "B",
					[]string{neutralHint},
					[]SolutionStep{{Text: LocaleText{EN: "They are perpendicular lines.", ID: "Keduanya adalah garis tegak lurus."}.For(locale)}})
			},
		},
		{
			Code: "g3_bar_chart_read", Grade: 3, SkillCode: "data-bar-chart-read",
			SkillName: LocaleText{EN: "Read Bar Graphs", ID: "Membaca Diagram Batang"},
			TopicCode: "g3-angles-graphs", CurriculumCode: "KURIKULUM_MERDEKA",
			Curricula: []string{"KURIKULUM_MERDEKA", "SINGAPORE_MOE", "CAMBRIDGE_0096"}, Category: "CORE",
			Difficulty: 2, InputType: InputSingleNumeric, Version: 2,
			LegacyGenerate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				v1 := 10 + rng.Intn(4)*5
				v2 := 15 + rng.Intn(5)*5
				v3 := 10 + rng.Intn(4)*5
				total := v1 + v2 + v3
				diag := &DiagramSpec{
					Type: "bar_chart",
					Params: map[string]any{
						"bars": []map[string]any{
							{"label": LocaleText{EN: "Red", ID: "Merah"}.For(locale), "value": v1},
							{"label": LocaleText{EN: "Blue", ID: "Biru"}.For(locale), "value": v2},
							{"label": LocaleText{EN: "Gold", ID: "Emas"}.For(locale), "value": v3},
						},
						"yLabel": LocaleText{EN: "Books", ID: "Buku"}.For(locale),
					},
				}
				stem := LocaleText{
					EN: "How many books are shown altogether in the bar graph?",
					ID: "Berapa jumlah buku seluruhnya pada diagram batang berikut?",
				}.For(locale)
				return buildSingleNumeric("g3_bar_chart_read", seed, 3, "data-bar-chart-read",
					LocaleText{EN: "Read Bar Graphs", ID: "Membaca Diagram Batang"}, "KURIKULUM_MERDEKA", 2, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", total), LocaleText{EN: "books", ID: "buku"}.For(locale),
					[]string{LocaleText{EN: "Read each bar height and add them together.", ID: "Baca nilai setiap batang lalu jumlahkan."}.For(locale)},
					diag,
					[]SolutionStep{{Text: fmt.Sprintf("%d + %d + %d = %d", v1, v2, v3, total)}})
			},
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				ctx := g3BarChartContexts[rng.Intn(3)]
				step := []int{2, 5}[rng.Intn(2)]
				maxTicks := 4 + rng.Intn(3)
				ticks := []int{rng.Intn(maxTicks + 1), rng.Intn(maxTicks + 1), rng.Intn(maxTicks + 1)}
				if rng.Intn(5) == 0 {
					ticks[rng.Intn(3)] = 0
				}
				if rng.Intn(6) == 0 {
					t := 1 + rng.Intn(maxTicks)
					ticks[0], ticks[1] = t, t
				}
				if !g3BarChartHasTwoPositive(ticks) {
					ticks[0] = 1 + rng.Intn(maxTicks)
					ticks[1] = 1 + rng.Intn(maxTicks)
				}
				values := []int{ticks[0] * step, ticks[1] * step, ticks[2] * step}
				total := values[0] + values[1] + values[2]
				diag := g3BarChartDiagram("vertical", step, maxTicks, values)
				stem := LocaleText{
					EN: fmt.Sprintf("The vertical bar graph shows %s collected by teams A, B and C. How many %s were collected altogether?", ctx.en, ctx.en),
					ID: fmt.Sprintf("Diagram batang vertikal menunjukkan %s yang dikumpulkan regu A, B, dan C. Berapa %s yang terkumpul seluruhnya?", ctx.id, ctx.id),
				}.For(locale)
				return buildSingleNumeric("g3_bar_chart_read", seed, 3, "data-bar-chart-read",
					LocaleText{EN: "Read Bar Graphs", ID: "Membaca Diagram Batang"}, "KURIKULUM_MERDEKA", 2, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", total), LocaleText{EN: ctx.suffixEN, ID: ctx.suffixID}.For(locale),
					[]string{LocaleText{EN: "Read each bar against the vertical scale, then add the three values.", ID: "Baca setiap batang pada skala vertikal, lalu jumlahkan ketiga nilainya."}.For(locale)},
					diag,
					[]SolutionStep{{Text: fmt.Sprintf("%d + %d + %d = %d", values[0], values[1], values[2], total)}})
			},
		},
		{
			Code: "g3_bar_chart_horizontal", Grade: 3, SkillCode: "data-bar-chart-horizontal",
			SkillName: LocaleText{EN: "Read Horizontal Bar Graphs", ID: "Membaca Diagram Batang Horizontal"},
			TopicCode: "g3-angles-graphs", CurriculumCode: "KURIKULUM_MERDEKA",
			Curricula: []string{"KURIKULUM_MERDEKA", "SINGAPORE_MOE", "CAMBRIDGE_0096"}, Category: "CORE",
			Difficulty: 2, InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				ctx := g3BarChartContexts[rng.Intn(len(g3BarChartContexts))]
				step := []int{2, 5}[rng.Intn(2)]
				maxTicks := 4 + rng.Intn(3)
				target := rng.Intn(3)
				ticks := []int{rng.Intn(maxTicks + 1), rng.Intn(maxTicks + 1), rng.Intn(maxTicks + 1)}
				if rng.Intn(4) == 0 {
					ticks[target] = 0
				} else if rng.Intn(6) == 0 {
					ticks[(target+1)%3] = 0
				}
				if ticks[0] == 0 && ticks[1] == 0 && ticks[2] == 0 {
					ticks[(target+1)%3] = 1 + rng.Intn(maxTicks)
				}
				if rng.Intn(3) == 0 {
					ticks[(target+2)%3] = maxTicks
				}
				values := []int{ticks[0] * step, ticks[1] * step, ticks[2] * step}
				answer := values[target]
				targetLabel := g3BarChartLabels[target]
				diag := g3BarChartDiagram("horizontal", step, maxTicks, values)
				stem := LocaleText{
					EN: fmt.Sprintf("The horizontal bar graph counts %s in steps of %d %s per tick. How many %s does bar %s show?", ctx.en, step, ctx.en, ctx.en, targetLabel),
					ID: fmt.Sprintf("Diagram batang mendatar menghitung %s dengan skala %d %s per garis. Berapa %s yang ditunjukkan batang %s?", ctx.id, step, ctx.id, ctx.id, targetLabel),
				}.For(locale)
				hint := LocaleText{
					EN: fmt.Sprintf("Start at 0 on the horizontal axis and count tick marks up to the end of bar %s, then multiply by %d.", targetLabel, step),
					ID: fmt.Sprintf("Mulai dari 0 pada sumbu horizontal dan hitung garis sampai ujung batang %s, lalu kalikan dengan %d.", targetLabel, step),
				}.For(locale)
				stepText := LocaleText{
					EN: fmt.Sprintf("Bar %s ends at tick %d on a scale of %d: %d × %d = %d %s.", targetLabel, ticks[target], step, ticks[target], step, answer, ctx.en),
					ID: fmt.Sprintf("Batang %s berakhir pada garis %d dengan skala %d: %d × %d = %d %s.", targetLabel, ticks[target], step, ticks[target], step, answer, ctx.id),
				}.For(locale)
				return buildSingleNumeric("g3_bar_chart_horizontal", seed, 3, "data-bar-chart-horizontal",
					LocaleText{EN: "Read Horizontal Bar Graphs", ID: "Membaca Diagram Batang Horizontal"}, "KURIKULUM_MERDEKA", 2,
					"", LocaleText{}, locale, stem, fmt.Sprintf("%d", answer), LocaleText{EN: ctx.suffixEN, ID: ctx.suffixID}.For(locale),
					[]string{hint}, diag,
					[]SolutionStep{{Text: stepText}})
			},
		},
		{
			Code: "g3_bar_chart_compare", Grade: 3, SkillCode: "data-bar-chart-compare",
			SkillName: LocaleText{EN: "Compare Two Bars on a Bar Graph", ID: "Membandingkan Dua Batang Diagram Batang"},
			TopicCode: "g3-angles-graphs", CurriculumCode: "KURIKULUM_MERDEKA",
			Curricula: []string{"KURIKULUM_MERDEKA", "SINGAPORE_MOE", "CAMBRIDGE_0096"}, Category: "CORE",
			Difficulty: 3, InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				ctx := g3BarChartContexts[rng.Intn(len(g3BarChartContexts))]
				orientation := "vertical"
				if rng.Intn(2) == 0 {
					orientation = "horizontal"
				}
				step := []int{2, 5}[rng.Intn(2)]
				maxTicks := 4 + rng.Intn(3)
				ticks := []int{0, 0}
				switch rng.Intn(8) {
				case 0, 1:
					t := 1 + rng.Intn(maxTicks)
					ticks[0], ticks[1] = t, t
				case 2:
					ticks[0] = 0
					ticks[1] = 1 + rng.Intn(maxTicks)
				case 3:
					ticks[0] = 1 + rng.Intn(maxTicks)
					ticks[1] = 0
				default:
					ticks[0] = rng.Intn(maxTicks + 1)
					ticks[1] = rng.Intn(maxTicks + 1)
					if ticks[0] == 0 && ticks[1] == 0 {
						ticks[1] = 1 + rng.Intn(maxTicks)
					}
				}
				values := []int{ticks[0] * step, ticks[1] * step}
				larger, smaller := values[0], values[1]
				if smaller > larger {
					larger, smaller = smaller, larger
				}
				answer := larger - smaller
				diag := g3BarChartDiagram(orientation, step, maxTicks, values)
				orientationEN, orientationID := "vertical", "vertikal"
				if orientation == "horizontal" {
					orientationEN, orientationID = "horizontal", "mendatar"
				}
				stem := LocaleText{
					EN: fmt.Sprintf("The %s bar graph uses a scale of %d %s per tick. What is the difference between the values of bar A and bar B?", orientationEN, step, ctx.en),
					ID: fmt.Sprintf("Diagram batang %s menggunakan skala %d %s per garis. Berapa selisih nilai batang A dan batang B?", orientationID, step, ctx.id),
				}.For(locale)
				hint := LocaleText{
					EN: "Read both bars on the numbered scale, then subtract the smaller value from the larger value.",
					ID: "Baca kedua batang pada skala bernomor, lalu kurangi nilai yang lebih kecil dari yang lebih besar.",
				}.For(locale)
				stepText := LocaleText{
					EN: fmt.Sprintf("Bar A = %d and bar B = %d: %d − %d = %d %s.", values[0], values[1], larger, smaller, answer, ctx.en),
					ID: fmt.Sprintf("Batang A = %d dan batang B = %d: %d − %d = %d %s.", values[0], values[1], larger, smaller, answer, ctx.id),
				}.For(locale)
				return buildSingleNumeric("g3_bar_chart_compare", seed, 3, "data-bar-chart-compare",
					LocaleText{EN: "Compare Two Bars on a Bar Graph", ID: "Membandingkan Dua Batang Diagram Batang"}, "KURIKULUM_MERDEKA", 3,
					"", LocaleText{}, locale, stem, fmt.Sprintf("%d", answer), LocaleText{EN: ctx.suffixEN, ID: ctx.suffixID}.For(locale),
					[]string{hint}, diag,
					[]SolutionStep{{Text: stepText}})
			},
		},
		{
			Code: "g3_bar_chart_story", Grade: 3, SkillCode: "data-bar-chart-story",
			SkillName: LocaleText{EN: "Bar Graph Two-Step Stories", ID: "Soal Cerita Dua Langkah Diagram Batang"},
			TopicCode: "g3-angles-graphs", CurriculumCode: "KURIKULUM_MERDEKA",
			Curricula: []string{"KURIKULUM_MERDEKA", "SINGAPORE_MOE", "CAMBRIDGE_0096"}, Category: "CORE",
			Difficulty: 3, InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				ctx := g3BarChartContexts[rng.Intn(len(g3BarChartContexts))]
				orientation := "vertical"
				if rng.Intn(2) == 0 {
					orientation = "horizontal"
				}
				step := []int{2, 5}[rng.Intn(2)]
				maxTicks := 3 + rng.Intn(3)
				ticks := []int{rng.Intn(maxTicks + 1), rng.Intn(maxTicks + 1), rng.Intn(maxTicks + 1)}
				if rng.Intn(4) == 0 {
					ticks[rng.Intn(3)] = 0
				}
				if rng.Intn(5) == 0 {
					t := 1 + rng.Intn(maxTicks)
					ticks[0], ticks[1] = t, t
				}
				if !g3BarChartHasTwoPositive(ticks) {
					ticks[0] = 1 + rng.Intn(maxTicks)
					ticks[1] = 1 + rng.Intn(maxTicks)
				}
				values := []int{ticks[0] * step, ticks[1] * step, ticks[2] * step}
				total := values[0] + values[1] + values[2]
				leave := 1 + rng.Intn(total/2)
				remaining := total - leave
				diag := g3BarChartDiagram(orientation, step, maxTicks, values)
				orientationEN, orientationID := "vertical", "vertikal"
				if orientation == "horizontal" {
					orientationEN, orientationID = "horizontal", "mendatar"
				}
				stem := LocaleText{
					EN: fmt.Sprintf("The %s bar graph shows %s collected by teams A, B and C. The teams combine all the %s, then give %d %s away. How many %s remain?", orientationEN, ctx.en, ctx.en, leave, ctx.en, ctx.en),
					ID: fmt.Sprintf("Diagram batang %s menunjukkan %s yang dikumpulkan regu A, B, dan C. Semua %s digabung, lalu %d %s diberikan. Berapa %s yang tersisa?", orientationID, ctx.id, ctx.id, leave, ctx.id, ctx.id),
				}.For(locale)
				hint := LocaleText{
					EN: fmt.Sprintf("Add the values of all three bars first, then subtract the %d %s that are given away.", leave, ctx.en),
					ID: fmt.Sprintf("Jumlahkan nilai ketiga batang terlebih dahulu, lalu kurangi %d %s yang diberikan.", leave, ctx.id),
				}.For(locale)
				stepText := LocaleText{
					EN: fmt.Sprintf("%d + %d + %d = %d; %d − %d = %d %s.", values[0], values[1], values[2], total, total, leave, remaining, ctx.en),
					ID: fmt.Sprintf("%d + %d + %d = %d; %d − %d = %d %s.", values[0], values[1], values[2], total, total, leave, remaining, ctx.id),
				}.For(locale)
				return buildSingleNumeric("g3_bar_chart_story", seed, 3, "data-bar-chart-story",
					LocaleText{EN: "Bar Graph Two-Step Stories", ID: "Soal Cerita Dua Langkah Diagram Batang"}, "KURIKULUM_MERDEKA", 3,
					"", LocaleText{}, locale, stem, fmt.Sprintf("%d", remaining), LocaleText{EN: ctx.suffixEN, ID: ctx.suffixID}.For(locale),
					[]string{hint}, diag,
					[]SolutionStep{{Text: stepText}})
			},
		},
		{
			Code: "g3_hots_draw_diagram", Grade: 3, SkillCode: "hots-fence-posts-g3",
			SkillName: LocaleText{EN: "Lamp Posts & Intervals (Draw Diagram)", ID: "Tiang & Jarak (Menggambar Diagram)"},
			TopicCode: "g3-area-perimeter", CurriculumCode: "HOTS_WHEEL",
			Curricula: []string{"HOTS_WHEEL", "CHALLENGING_MATHS"}, Category: "HOTS", AgeBand: "8-11",
			Difficulty: 4, HeuristicCode: "DRAW_DIAGRAMS", HeuristicName: LocaleText{EN: "Draw Diagrams", ID: "Menggambar Diagram"},
			InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				posts := 5 + rng.Intn(5)
				gap := 4 + rng.Intn(5)
				dist := (posts - 1) * gap
				stem := LocaleText{
					EN: fmt.Sprintf("%d space beacons are placed in a straight line, %d m apart from each other. What is the distance from the first beacon to the last beacon?", posts, gap),
					ID: fmt.Sprintf("%d suar antariksa dipasang berjajar lurus dengan jarak %d m antar suar. Berapa jarak dari suar pertama ke suar terakhir?", posts, gap),
				}.For(locale)
				return buildSingleNumeric("g3_hots_draw_diagram", seed, 3, "hots-fence-posts-g3",
					LocaleText{EN: "Lamp Posts & Intervals (Draw Diagram)", ID: "Tiang & Jarak (Menggambar Diagram)"}, "HOTS_WHEEL", 4,
					"DRAW_DIAGRAMS", LocaleText{EN: "Draw Diagrams", ID: "Menggambar Diagram"},
					locale, stem, fmt.Sprintf("%d", dist), "m",
					[]string{LocaleText{EN: "The number of gaps is 1 less than the number of beacons.", ID: "Banyak jarak selalu 1 lebih sedikit dari banyak suar."}.For(locale)}, nil,
					[]SolutionStep{{Text: fmt.Sprintf("(%d − 1) × %d = %d × %d = %d m", posts, gap, posts-1, gap, dist)}})
			},
		},
		{
			Code: "g3_hots_simplify", Grade: 3, SkillCode: "hots-simplify-sum-g3",
			SkillName: LocaleText{EN: "Sum Pairing (Simplify the Problem)", ID: "Pasangan Bilangan (Menyederhanakan Masalah)"},
			TopicCode: "g3-numbers-10000", CurriculumCode: "HOTS_WHEEL",
			Curricula: []string{"HOTS_WHEEL", "CHALLENGING_MATHS"}, Category: "HOTS", AgeBand: "8-11",
			Difficulty: 4, HeuristicCode: "SIMPLIFY_PROBLEM", HeuristicName: LocaleText{EN: "Simplify the Problem", ID: "Menyederhanakan Masalah"},
			InputType: InputSingleNumeric, Version: 2,
			LegacyGenerate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				n := 10 + rng.Intn(4)*2 // even: 10, 12, 14, 16
				sum := n * (n + 1) / 2
				stem := LocaleText{
					EN: fmt.Sprintf("Find the sum of all whole numbers from 1 to %d.", n),
					ID: fmt.Sprintf("Hitung jumlah semua bilangan bulat dari 1 sampai %d.", n),
				}.For(locale)
				return buildSingleNumeric("g3_hots_simplify", seed, 3, "hots-simplify-sum-g3",
					LocaleText{EN: "Sum Pairing (Simplify the Problem)", ID: "Pasangan Bilangan (Menyederhanakan Masalah)"}, "HOTS_WHEEL", 4,
					"SIMPLIFY_PROBLEM", LocaleText{EN: "Simplify the Problem", ID: "Menyederhanakan Masalah"},
					locale, stem, fmt.Sprintf("%d", sum), "",
					[]string{LocaleText{EN: fmt.Sprintf("Pair 1 + %d, 2 + %d, and so on.", n, n-1), ID: fmt.Sprintf("Pasangkan 1 + %d, 2 + %d, dan seterusnya.", n, n-1)}.For(locale)}, nil,
					[]SolutionStep{{Text: fmt.Sprintf("(%d ÷ 2) × (1 + %d) = %d × %d = %d", n, n, n/2, n+1, sum)}})
			},
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				n := 6 + rng.Intn(23)*2 // even: 6, 8, ..., 50 (23 distinct sums)
				sum := n * (n + 1) / 2
				stem := LocaleText{
					EN: fmt.Sprintf("Find the sum of all whole numbers from 1 to %d.", n),
					ID: fmt.Sprintf("Hitung jumlah semua bilangan bulat dari 1 sampai %d.", n),
				}.For(locale)
				return buildSingleNumeric("g3_hots_simplify", seed, 3, "hots-simplify-sum-g3",
					LocaleText{EN: "Sum Pairing (Simplify the Problem)", ID: "Pasangan Bilangan (Menyederhanakan Masalah)"}, "HOTS_WHEEL", 4,
					"SIMPLIFY_PROBLEM", LocaleText{EN: "Simplify the Problem", ID: "Menyederhanakan Masalah"},
					locale, stem, fmt.Sprintf("%d", sum), "",
					[]string{LocaleText{EN: fmt.Sprintf("Pair 1 + %d, 2 + %d, and so on.", n, n-1), ID: fmt.Sprintf("Pasangkan 1 + %d, 2 + %d, dan seterusnya.", n, n-1)}.For(locale)}, nil,
					[]SolutionStep{{Text: fmt.Sprintf("(%d ÷ 2) × (1 + %d) = %d × %d = %s", n, n, n/2, n+1, formatLocaleInt(sum, locale))}})
			},
		},
	}
}
