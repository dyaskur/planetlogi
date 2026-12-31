package mathengine

import (
	"fmt"
	"math/rand"
	"strings"
)

func fmtDecLocale(s, locale string) string {
	if locale == "id" {
		return strings.ReplaceAll(s, ".", ",")
	}
	return s
}

func grade4ExpandedTemplates() []TemplateMeta {
	return []TemplateMeta{
		{
			Code: "g4_place_value_100k", Grade: 4, SkillCode: "num-place-value-100k",
			SkillName: LocaleText{EN: "Place Value up to 100,000", ID: "Nilai Tempat sampai 100.000"},
			TopicCode: "g4-numbers-factors", CurriculumCode: "SINGAPORE_MOE",
			Curricula: []string{"SINGAPORE_MOE", "KURIKULUM_MERDEKA", "CAMBRIDGE_0096"}, Category: "CORE",
			Difficulty: 2, InputType: InputSingleNumeric,
			Version: 2,
			LegacyGenerate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				tenTh := 1 + rng.Intn(8)
				pickOther := func() int {
					d := rng.Intn(9)
					if d >= tenTh {
						return d + 1
					}
					return d
				}
				num := tenTh*10000 + pickOther()*1000 + pickOther()*100 + pickOther()*10 + pickOther()
				ans := tenTh * 10000
				stem := LocaleText{
					EN: fmt.Sprintf("What is the value of the digit %d in %d?", tenTh, num),
					ID: fmt.Sprintf("Berapa nilai angka %d pada bilangan %d?", tenTh, num),
				}.For(locale)
				return buildSingleNumeric("g4_place_value_100k", seed, 4, "num-place-value-100k",
					LocaleText{EN: "Place Value up to 100,000", ID: "Nilai Tempat sampai 100.000"}, "SINGAPORE_MOE", 2, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", ans), "",
					[]string{LocaleText{EN: "Count the digits to the right to see the place value.", ID: "Hitung banyak angka di sebelah kanannya untuk mengetahui nilai tempat."}.For(locale)}, nil,
					[]SolutionStep{{Text: fmt.Sprintf("%d × 10000 = %d", tenTh, ans)}})
			},
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				spec := generatePlaceValueSpec(rng, 5)
				stem := LocaleText{
					EN: fmt.Sprintf("What is the value of the digit %d in %s?", spec.Digit, formatLocaleInt(spec.Number, "en")),
					ID: fmt.Sprintf("Berapa nilai angka %d pada bilangan %s?", spec.Digit, formatLocaleInt(spec.Number, "id")),
				}.For(locale)
				return buildSingleNumeric("g4_place_value_100k", seed, 4, "num-place-value-100k",
					LocaleText{EN: "Place Value up to 100,000", ID: "Nilai Tempat sampai 100.000"}, "SINGAPORE_MOE", 2, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", spec.Answer), "",
					[]string{spec.Hint().For(locale)}, nil,
					[]SolutionStep{{Text: spec.Step().For(locale)}})
			},
		},
		{
			Code: "g4_round_nearest_1000", Grade: 4, SkillCode: "num-round-1000",
			SkillName: LocaleText{EN: "Round to Nearest 1,000", ID: "Membulatkan ke Ribuan Terdekat"},
			TopicCode: "g4-numbers-factors", CurriculumCode: "CAMBRIDGE_0096",
			Curricula: []string{"CAMBRIDGE_0096", "SINGAPORE_MOE", "KURIKULUM_MERDEKA"}, Category: "CORE",
			Difficulty: 2, InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				base := (10 + rng.Intn(40)) * 1000
				rem := 120 + rng.Intn(800)
				n := base + rem
				rounded := base
				if rem >= 500 {
					rounded = base + 1000
				}
				stem := LocaleText{
					EN: fmt.Sprintf("Round %d to the nearest thousand.", n),
					ID: fmt.Sprintf("Bulatkan %d ke ribuan terdekat.", n),
				}.For(locale)
				return buildSingleNumeric("g4_round_nearest_1000", seed, 4, "num-round-1000",
					LocaleText{EN: "Round to Nearest 1,000", ID: "Membulatkan ke Ribuan Terdekat"}, "CAMBRIDGE_0096", 2, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", rounded), "",
					[]string{LocaleText{EN: "Check the hundreds digit: 5 or more rounds up.", ID: "Lihat angka ratusan: 5 atau lebih bulatkan ke atas."}.For(locale)}, nil,
					[]SolutionStep{{Text: fmt.Sprintf("%d → %d", n, rounded)}})
			},
		},
		{
			Code: "g4_common_factors_count", Grade: 4, SkillCode: "num-count-factors",
			SkillName: LocaleText{EN: "Counting Factors of a Number", ID: "Menghitung Banyak Faktor Bilangan"},
			TopicCode: "g4-numbers-factors", CurriculumCode: "KURIKULUM_MERDEKA",
			Curricula: []string{"KURIKULUM_MERDEKA", "SINGAPORE_MOE", "CHALLENGING_MATHS"}, Category: "CORE",
			Difficulty: 3, InputType: InputSingleNumeric, Version: 2,
			LegacyGenerate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				choices := []struct{ n, cnt int }{{12, 6}, {16, 5}, {18, 6}, {20, 6}, {24, 8}, {30, 8}}
				p := choices[rng.Intn(len(choices))]
				stem := LocaleText{
					EN: fmt.Sprintf("How many positive whole-number factors does %d have in total?", p.n),
					ID: fmt.Sprintf("Berapa banyak faktor bulat positif dari bilangan %d seluruhnya?", p.n),
				}.For(locale)
				return buildSingleNumeric("g4_common_factors_count", seed, 4, "num-count-factors",
					LocaleText{EN: "Counting Factors of a Number", ID: "Menghitung Banyak Faktor Bilangan"}, "KURIKULUM_MERDEKA", 3, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", p.cnt), LocaleText{EN: "factors", ID: "faktor"}.For(locale),
					[]string{LocaleText{EN: "List factor pairs starting from 1 × number.", ID: "Daftarkan pasangan perkalian mulai dari 1 × bilangan tersebut."}.For(locale)}, nil,
					[]SolutionStep{{Text: LocaleText{EN: fmt.Sprintf("%d has %d factors.", p.n, p.cnt), ID: fmt.Sprintf("%d memiliki %d faktor.", p.n, p.cnt)}.For(locale)}})
			},
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				nums := []int{12, 16, 18, 20, 24, 28, 30, 32, 36, 40, 42, 45, 48, 50, 54, 56, 60, 64, 72, 80, 90}
				n := nums[rng.Intn(len(nums))]
				cnt := 0
				for d := 1; d*d <= n; d++ {
					if n%d == 0 {
						if d*d == n {
							cnt++
						} else {
							cnt += 2
						}
					}
				}
				stem := LocaleText{
					EN: fmt.Sprintf("How many positive whole-number factors does %d have in total?", n),
					ID: fmt.Sprintf("Berapa banyak faktor bulat positif dari bilangan %d seluruhnya?", n),
				}.For(locale)
				return buildSingleNumeric("g4_common_factors_count", seed, 4, "num-count-factors",
					LocaleText{EN: "Counting Factors of a Number", ID: "Menghitung Banyak Faktor Bilangan"}, "KURIKULUM_MERDEKA", 3, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", cnt), LocaleText{EN: "factors", ID: "faktor"}.For(locale),
					[]string{LocaleText{EN: "List factor pairs starting from 1 × number.", ID: "Daftarkan pasangan perkalian mulai dari 1 × bilangan tersebut."}.For(locale)}, nil,
					[]SolutionStep{{Text: LocaleText{EN: fmt.Sprintf("%d has %d factors.", n, cnt), ID: fmt.Sprintf("%d memiliki %d faktor.", n, cnt)}.For(locale)}})
			},
		},
		{
			Code: "g4_prime_composite_mcq", Grade: 4, SkillCode: "num-prime-numbers",
			SkillName: LocaleText{EN: "Identify Prime Numbers", ID: "Mengenal Bilangan Prima"},
			TopicCode: "g4-numbers-factors", CurriculumCode: "CAMBRIDGE_0096",
			Curricula: []string{"CAMBRIDGE_0096", "KURIKULUM_MERDEKA", "CHALLENGING_MATHS"}, Category: "CORE",
			Difficulty: 3, InputType: InputMCQ, Version: 3,
			LegacyGenerate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				primes := []int{11, 13, 17, 19, 23, 29}
				composites := []int{12, 15, 21, 25, 27, 33}
				p := primes[rng.Intn(len(primes))]
				c1 := composites[0]
				c2 := composites[2]
				c3 := composites[4]
				opts := []MCQOption{
					{Key: "A", Label: fmt.Sprintf("%d", c1)},
					{Key: "B", Label: fmt.Sprintf("%d", c2)},
					{Key: "C", Label: fmt.Sprintf("%d", p)},
					{Key: "D", Label: fmt.Sprintf("%d", c3)},
				}
				stem := LocaleText{
					EN: "Which of the following numbers is a PRIME number?",
					ID: "Manakah di antara bilangan berikut yang merupakan bilangan PRIMA?",
				}.For(locale)
				return buildMCQ("g4_prime_composite_mcq", seed, 4, "num-prime-numbers",
					LocaleText{EN: "Identify Prime Numbers", ID: "Mengenal Bilangan Prima"}, "CAMBRIDGE_0096", 3, locale, stem, opts, "C",
					[]string{LocaleText{EN: "A prime number has exactly two factors: 1 and itself.", ID: "Bilangan prima hanya memiliki tepat dua faktor: 1 dan dirinya sendiri."}.For(locale)},
					[]SolutionStep{{Text: LocaleText{EN: fmt.Sprintf("%d is prime.", p), ID: fmt.Sprintf("%d adalah bilangan prima.", p)}.For(locale)}})
			},
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				primes := []int{11, 13, 17, 19, 23, 29, 31, 37, 41, 43, 47, 53, 59}
				composites := []int{12, 15, 18, 20, 21, 24, 25, 27, 28, 33, 35, 39, 45, 49, 51, 55, 57}
				p := primes[rng.Intn(len(primes))]
				cIdx := rng.Perm(len(composites))[:3]
				opts := []MCQOption{
					{Key: "A", Label: fmt.Sprintf("%d", composites[cIdx[0]])},
					{Key: "B", Label: fmt.Sprintf("%d", composites[cIdx[1]])},
					{Key: "C", Label: fmt.Sprintf("%d", p)},
					{Key: "D", Label: fmt.Sprintf("%d", composites[cIdx[2]])},
				}
				stem := LocaleText{
					EN: "Which of the following numbers is a PRIME number?",
					ID: "Manakah di antara bilangan berikut yang merupakan bilangan PRIMA?",
				}.For(locale)
				return buildMCQ("g4_prime_composite_mcq", seed, 4, "num-prime-numbers",
					LocaleText{EN: "Identify Prime Numbers", ID: "Mengenal Bilangan Prima"}, "CAMBRIDGE_0096", 3, locale, stem, opts, "C",
					[]string{LocaleText{EN: "A prime number has exactly two factors: 1 and itself.", ID: "Bilangan prima hanya memiliki tepat dua faktor: 1 dan dirinya sendiri."}.For(locale)},
					[]SolutionStep{{Text: LocaleText{EN: fmt.Sprintf("%d is prime.", p), ID: fmt.Sprintf("%d adalah bilangan prima.", p)}.For(locale)}})
			},
		},
		{
			Code: "g4_mul_4x1", Grade: 4, SkillCode: "num-mul-4x1",
			SkillName: LocaleText{EN: "Multiply 4-Digit by 1-Digit", ID: "Perkalian 4 Angka dengan 1 Angka"},
			TopicCode: "g4-whole-ops", CurriculumCode: "SINGAPORE_MOE",
			Curricula: []string{"SINGAPORE_MOE", "KURIKULUM_MERDEKA"}, Category: "CORE",
			Difficulty: 3, InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				a := 1120 + rng.Intn(1800)
				b := 3 + rng.Intn(6)
				ans := a * b
				stem := LocaleText{
					EN: fmt.Sprintf("Calculate %d × %d = ?", a, b),
					ID: fmt.Sprintf("Hitung %d × %d = ?", a, b),
				}.For(locale)
				return buildSingleNumeric("g4_mul_4x1", seed, 4, "num-mul-4x1",
					LocaleText{EN: "Multiply 4-Digit by 1-Digit", ID: "Perkalian 4 Angka dengan 1 Angka"}, "SINGAPORE_MOE", 3, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", ans), "",
					[]string{LocaleText{EN: "Multiply from ones up to thousands carefully.", ID: "Kalikan mulai dari satuan hingga ribuan dengan teliti."}.For(locale)}, nil,
					[]SolutionStep{{Text: fmt.Sprintf("%d × %d = %d", a, b, ans)}})
			},
		},
		{
			Code: "g4_order_ops_basic", Grade: 4, SkillCode: "num-order-ops-g4",
			SkillName: LocaleText{EN: "Order of Operations (× before +/−)", ID: "Urutan Operasi Hitung"},
			TopicCode: "g4-whole-ops", CurriculumCode: "KURIKULUM_MERDEKA",
			Curricula: []string{"KURIKULUM_MERDEKA", "SINGAPORE_MOE", "CAMBRIDGE_0096"}, Category: "CORE",
			Difficulty: 3, InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				a := 10 + rng.Intn(20)
				b := 3 + rng.Intn(6)
				c := 4 + rng.Intn(6)
				ans := a + b*c
				stem := LocaleText{
					EN: fmt.Sprintf("Evaluate: %d + %d × %d = ?", a, b, c),
					ID: fmt.Sprintf("Hitung nilai dari: %d + %d × %d = ?", a, b, c),
				}.For(locale)
				return buildSingleNumeric("g4_order_ops_basic", seed, 4, "num-order-ops-g4",
					LocaleText{EN: "Order of Operations (× before +/−)", ID: "Urutan Operasi Hitung"}, "KURIKULUM_MERDEKA", 3, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", ans), "",
					[]string{LocaleText{EN: "Multiply before you add.", ID: "Kerjakan perkalian sebelum penjumlahan."}.For(locale)}, nil,
					[]SolutionStep{{Text: fmt.Sprintf("%d + (%d × %d) = %d + %d = %d", a, b, c, a, b*c, ans)}})
			},
		},
		{
			Code: "g4_improper_to_mixed", Grade: 4, SkillCode: "frac-improper-to-mixed",
			SkillName: LocaleText{EN: "Improper Fraction to Mixed Number", ID: "Pecahan Biasa ke Campuran"},
			TopicCode: "g4-fractions", CurriculumCode: "SINGAPORE_MOE",
			Curricula: []string{"SINGAPORE_MOE", "CAMBRIDGE_0096", "KURIKULUM_MERDEKA"}, Category: "CORE",
			Difficulty: 3, InputType: InputMultiNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				den := 3 + rng.Intn(6)
				whole := 2 + rng.Intn(4)
				rem := 1 + rng.Intn(den-1)
				improper := whole*den + rem
				stem := LocaleText{
					EN: fmt.Sprintf("Convert %d/%d to a mixed number (whole number and remaining numerator over %d).", improper, den, den),
					ID: fmt.Sprintf("Ubah %d/%d menjadi bilangan campuran (bilangan bulat dan pembilang sisa per %d).", improper, den, den),
				}.For(locale)
				return AttachStagedHints(buildMultiNumeric("g4_improper_to_mixed", seed, 4, "frac-improper-to-mixed",
					LocaleText{EN: "Improper Fraction to Mixed Number", ID: "Pecahan Biasa ke Campuran"}, "SINGAPORE_MOE", 3, locale, stem,
					[]InputPart{
						{Key: "whole", Label: LocaleText{EN: "Whole", ID: "Bulat"}.For(locale)},
						{Key: "numerator", Label: LocaleText{EN: "Numerator", ID: "Pembilang"}.For(locale)},
					},
					map[string]string{"whole": fmt.Sprintf("%d", whole), "numerator": fmt.Sprintf("%d", rem)},
					[]string{LocaleText{EN: fmt.Sprintf("Divide %d by %d.", improper, den), ID: fmt.Sprintf("Bagi %d dengan %d.", improper, den)}.For(locale)},
					[]SolutionStep{{Text: LocaleText{
						EN: fmt.Sprintf("%d ÷ %d = %d R %d → %d %d/%d", improper, den, whole, rem, whole, rem, den),
						ID: fmt.Sprintf("%d ÷ %d = %d sisa %d → %d %d/%d", improper, den, whole, rem, whole, rem, den),
					}.For(locale)}}),
					StagedHintSpec{Kind: "frac_improper_to_mixed", N1: improper, D1: den})
			},
		},
		{
			Code: "g4_add_mixed_numbers", Grade: 4, SkillCode: "frac-add-mixed",
			SkillName: LocaleText{EN: "Add Mixed Numbers (Like Denom)", ID: "Penjumlahan Pecahan Campuran"},
			TopicCode: "g4-fractions", CurriculumCode: "KURIKULUM_MERDEKA",
			Curricula: []string{"KURIKULUM_MERDEKA", "SINGAPORE_MOE"}, Category: "CORE",
			Difficulty: 3, InputType: InputFraction,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				den := 5 + rng.Intn(4)
				w1 := 1 + rng.Intn(3)
				w2 := 1 + rng.Intn(3)
				n1 := 1 + rng.Intn(2)
				n2 := 1 + rng.Intn(2)
				num := (w1+w2)*den + (n1 + n2)
				g := gcd(num, den)
				stem := LocaleText{
					EN: fmt.Sprintf("Find the sum as an improper fraction: %d %d/%d + %d %d/%d = ?", w1, n1, den, w2, n2, den),
					ID: fmt.Sprintf("Hitung hasilnya sebagai pecahan biasa: %d %d/%d + %d %d/%d = ?", w1, n1, den, w2, n2, den),
				}.For(locale)
				return AttachStagedHints(buildFraction("g4_add_mixed_numbers", seed, 4, "frac-add-mixed",
					LocaleText{EN: "Add Mixed Numbers (Like Denom)", ID: "Penjumlahan Pecahan Campuran"}, "KURIKULUM_MERDEKA", 3, locale, stem, num/g, den/g,
					[]string{LocaleText{EN: "Add whole parts and fraction parts separately, then convert.", ID: "Jumlahkan bagian bulat dan pecahan, lalu ubah ke pecahan biasa."}.For(locale)},
					[]SolutionStep{{Text: fmt.Sprintf("%d %d/%d = %d/%d", w1+w2, n1+n2, den, num/g, den/g)}}),
					StagedHintSpec{Kind: "frac_add_mixed", Whole1: w1, N1: n1, Whole2: w2, N2: n2, D1: den})
			},
		},
		{
			Code: "g4_decimal_place_value", Grade: 4, SkillCode: "dec-place-value",
			SkillName: LocaleText{EN: "Decimal Place Value (Tenths/Hundredths)", ID: "Nilai Tempat Desimal"},
			TopicCode: "g4-decimals", CurriculumCode: "SINGAPORE_MOE",
			Curricula: []string{"SINGAPORE_MOE", "CAMBRIDGE_0096", "KURIKULUM_MERDEKA"}, Category: "CORE",
			Difficulty: 2, InputType: InputMCQ,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				w := 2 + rng.Intn(7)
				th := 1 + rng.Intn(8)
				hd := 1 + rng.Intn(8)
				valStr := fmt.Sprintf("%d.%d%d", w, th, hd)
				if locale == "id" {
					valStr = fmt.Sprintf("%d,%d%d", w, th, hd)
				}
				opts := []MCQOption{
					{Key: "A", Label: fmt.Sprintf("%d", hd)},
					{Key: "B", Label: fmt.Sprintf("0.%d", hd)},
					{Key: "C", Label: fmt.Sprintf("0.0%d", hd)},
					{Key: "D", Label: fmt.Sprintf("0.00%d", hd)},
				}
				if locale == "id" {
					opts = []MCQOption{
						{Key: "A", Label: fmt.Sprintf("%d", hd)},
						{Key: "B", Label: fmt.Sprintf("0,%d", hd)},
						{Key: "C", Label: fmt.Sprintf("0,0%d", hd)},
						{Key: "D", Label: fmt.Sprintf("0,00%d", hd)},
					}
				}
				stem := LocaleText{
					EN: fmt.Sprintf("In %s, what is the value of the digit %d in the hundredths place?", valStr, hd),
					ID: fmt.Sprintf("Pada bilangan %s, berapa nilai angka %d di tempat perseratusan?", valStr, hd),
				}.For(locale)
				return buildMCQ("g4_decimal_place_value", seed, 4, "dec-place-value",
					LocaleText{EN: "Decimal Place Value (Tenths/Hundredths)", ID: "Nilai Tempat Desimal"}, "SINGAPORE_MOE", 2, locale, stem, opts, "C",
					[]string{LocaleText{EN: "The second digit after the decimal mark is hundredths.", ID: "Angka kedua di belakang koma menempati perseratusan."}.For(locale)},
					[]SolutionStep{{Text: opts[2].Label}})
			},
		},
		{
			Code: "g4_decimal_round_tenth", Grade: 4, SkillCode: "dec-round-tenth",
			SkillName: LocaleText{EN: "Round Decimals to 1 d.p.", ID: "Membulatkan Desimal ke 1 Tempat"},
			TopicCode: "g4-decimals", CurriculumCode: "CAMBRIDGE_0096",
			Curricula: []string{"CAMBRIDGE_0096", "SINGAPORE_MOE"}, Category: "CORE",
			Difficulty: 3, InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				w := 1 + rng.Intn(9)
				t := 1 + rng.Intn(7)
				h := 1 + rng.Intn(9)
				ansT := t
				ansW := w
				if h >= 5 {
					ansT++
					if ansT == 10 {
						ansT = 0
						ansW++
					}
				}
				inStr := fmt.Sprintf("%d.%d%d", w, t, h)
				if locale == "id" {
					inStr = fmt.Sprintf("%d,%d%d", w, t, h)
				}
				ans := fmt.Sprintf("%d.%d", ansW, ansT)
				stem := LocaleText{
					EN: fmt.Sprintf("Round %s to 1 decimal place (nearest tenth).", inStr),
					ID: fmt.Sprintf("Bulatkan %s ke 1 tempat desimal (persepuluhan terdekat).", inStr),
				}.For(locale)
				return buildSingleNumeric("g4_decimal_round_tenth", seed, 4, "dec-round-tenth",
					LocaleText{EN: "Round Decimals to 1 d.p.", ID: "Membulatkan Desimal ke 1 Tempat"}, "CAMBRIDGE_0096", 3, "", LocaleText{},
					locale, stem, ans, "",
					[]string{LocaleText{EN: "Check the hundredths digit: 5 or more rounds up.", ID: "Lihat angka perseratusan: 5 atau lebih bulatkan ke atas."}.For(locale)}, nil,
					[]SolutionStep{{Text: fmt.Sprintf("%s → %s", inStr, fmtDecLocale(ans, locale))}})
			},
		},
		{
			Code: "g4_decimal_sub", Grade: 4, SkillCode: "dec-sub-g4",
			SkillName: LocaleText{EN: "Subtracting Decimals", ID: "Pengurangan Desimal"},
			TopicCode: "g4-decimals", CurriculumCode: "SINGAPORE_MOE",
			Curricula: []string{"SINGAPORE_MOE", "KURIKULUM_MERDEKA"}, Category: "CORE",
			Difficulty: 3, InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				aTenths := 55 + rng.Intn(40)
				bTenths := 12 + rng.Intn(35)
				diff := aTenths - bTenths
				aStr := fmt.Sprintf("%d.%d", aTenths/10, aTenths%10)
				bStr := fmt.Sprintf("%d.%d", bTenths/10, bTenths%10)
				ans := fmt.Sprintf("%d.%d", diff/10, diff%10)
				stem := LocaleText{
					EN: fmt.Sprintf("Subtract: %s − %s = ?", aStr, bStr),
					ID: fmt.Sprintf("Kurangkan: %d,%d − %d,%d = ?", aTenths/10, aTenths%10, bTenths/10, bTenths%10),
				}.For(locale)
				return buildSingleNumeric("g4_decimal_sub", seed, 4, "dec-sub-g4",
					LocaleText{EN: "Subtracting Decimals", ID: "Pengurangan Desimal"}, "SINGAPORE_MOE", 3, "", LocaleText{},
					locale, stem, ans, "",
					[]string{LocaleText{EN: "Line up the decimal marks before subtracting.", ID: "Sejajarkan tanda koma sebelum mengurangkan."}.For(locale)}, nil,
					[]SolutionStep{{Text: fmt.Sprintf("%s − %s = %s", fmtDecLocale(aStr, locale), fmtDecLocale(bStr, locale), fmtDecLocale(ans, locale))}})
			},
		},
		{
			Code: "g4_decimal_div_whole", Grade: 4, SkillCode: "dec-div-whole",
			SkillName: LocaleText{EN: "Divide Decimals by Whole Number", ID: "Pembagian Desimal dengan Bilangan Bulat"},
			TopicCode: "g4-decimals", CurriculumCode: "EXPLORER_SERIES",
			Curricula: []string{"EXPLORER_SERIES", "SINGAPORE_MOE"}, Category: "EXPLORER",
			Difficulty: 4, InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				d := 2 + rng.Intn(4)
				qTenths := 11 + rng.Intn(25)
				totalTenths := d * qTenths
				totStr := fmt.Sprintf("%d.%d", totalTenths/10, totalTenths%10)
				ans := fmt.Sprintf("%d.%d", qTenths/10, qTenths%10)
				stem := LocaleText{
					EN: fmt.Sprintf("A cable %s m long is cut into %d equal pieces. What is the length of 1 piece?", totStr, d),
					ID: fmt.Sprintf("Kabel sepanjang %d,%d m dipotong menjadi %d bagian sama panjang. Berapa panjang 1 bagian?", totalTenths/10, totalTenths%10, d),
				}.For(locale)
				return buildSingleNumeric("g4_decimal_div_whole", seed, 4, "dec-div-whole",
					LocaleText{EN: "Divide Decimals by Whole Number", ID: "Pembagian Desimal dengan Bilangan Bulat"}, "EXPLORER_SERIES", 4, "", LocaleText{},
					locale, stem, ans, "m",
					[]string{LocaleText{EN: "Divide the total length by the number of equal pieces.", ID: "Bagi panjang total dengan banyak potongan."}.For(locale)}, nil,
					[]SolutionStep{{Text: fmt.Sprintf("%s ÷ %d = %s m", fmtDecLocale(totStr, locale), d, fmtDecLocale(ans, locale))}})
			},
		},
		{
			Code: "g4_24hour_clock", Grade: 4, SkillCode: "measure-24h-clock",
			SkillName: LocaleText{EN: "24-Hour Clock Conversion", ID: "Konversi Waktu 24 Jam"},
			TopicCode: "g4-geometry-time", CurriculumCode: "SINGAPORE_MOE",
			Curricula: []string{"SINGAPORE_MOE", "CAMBRIDGE_0096", "KURIKULUM_MERDEKA"}, Category: "CORE",
			Difficulty: 2, InputType: InputMCQ,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				pmHour := 1 + rng.Intn(10)
				min := (rng.Intn(4)) * 15
				h24 := pmHour + 12
				opts := []MCQOption{
					{Key: "A", Label: fmt.Sprintf("%02d:%02d", h24-1, min)},
					{Key: "B", Label: fmt.Sprintf("%02d:%02d", h24, min)},
					{Key: "C", Label: fmt.Sprintf("%02d:%02d", pmHour, min)},
					{Key: "D", Label: fmt.Sprintf("%02d:%02d", h24+1, min)},
				}
				stem := LocaleText{
					EN: fmt.Sprintf("Write %d:%02d PM using the 24-hour clock format.", pmHour, min),
					ID: fmt.Sprintf("Tuliskan pukul %d:%02d malam/sore (PM) dalam format 24 jam.", pmHour, min),
				}.For(locale)
				return buildMCQ("g4_24hour_clock", seed, 4, "measure-24h-clock",
					LocaleText{EN: "24-Hour Clock Conversion", ID: "Konversi Waktu 24 Jam"}, "SINGAPORE_MOE", 2, locale, stem, opts, "B",
					[]string{LocaleText{EN: "Add 12 to the hour for PM times (1:00 PM–11:59 PM).", ID: "Tambahkan 12 pada angka jam untuk waktu PM."}.For(locale)},
					[]SolutionStep{{Text: fmt.Sprintf("%d + 12 = %d → %02d:%02d", pmHour, h24, h24, min)}})
			},
		},
		{
			Code: "g4_composite_rect_area", Grade: 4, SkillCode: "geo-composite-area",
			SkillName: LocaleText{EN: "Area of Two Joined Rectangles", ID: "Luas Bangun Gabungan Persegi Panjang"},
			TopicCode: "g4-geometry-time", CurriculumCode: "SINGAPORE_MOE",
			Curricula: []string{"SINGAPORE_MOE", "KURIKULUM_MERDEKA"}, Category: "CORE",
			Difficulty: 3, InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				l1 := 6 + rng.Intn(6)
				w1 := 4 + rng.Intn(4)
				l2 := 3 + rng.Intn(4)
				w2 := 2 + rng.Intn(3)
				area := l1*w1 + l2*w2
				stem := LocaleText{
					EN: fmt.Sprintf("A launch platform is built from two rectangles: %d m × %d m and %d m × %d m (no overlap). What is its total area?", l1, w1, l2, w2),
					ID: fmt.Sprintf("Landasan roket terdiri dari dua persegi panjang tanpa tumpang tindih: %d m × %d m dan %d m × %d m. Berapa total luasnya?", l1, w1, l2, w2),
				}.For(locale)
				return buildSingleNumeric("g4_composite_rect_area", seed, 4, "geo-composite-area",
					LocaleText{EN: "Area of Two Joined Rectangles", ID: "Luas Bangun Gabungan Persegi Panjang"}, "SINGAPORE_MOE", 3, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", area), "m²",
					[]string{LocaleText{EN: "Find each rectangle's area separately, then add them.", ID: "Hitung luas tiap persegi panjang lalu jumlahkan."}.For(locale)}, nil,
					[]SolutionStep{{Text: fmt.Sprintf("(%d × %d) + (%d × %d) = %d + %d = %d m²", l1, w1, l2, w2, l1*w1, l2*w2, area)}})
			},
		},
		{
			Code: "g4_straight_line_angle", Grade: 4, SkillCode: "geo-straight-line-angle",
			SkillName: LocaleText{EN: "Angles on a Straight Line", ID: "Sudut Berpelurus (180°)"},
			TopicCode: "g4-geometry-time", CurriculumCode: "SINGAPORE_MOE",
			Curricula: []string{"SINGAPORE_MOE", "CAMBRIDGE_0096", "KURIKULUM_MERDEKA"}, Category: "CORE",
			Difficulty: 3, InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				known := 40 + rng.Intn(90)
				ans := 180 - known
				diag := &DiagramSpec{Type: "angle_figure", Params: map[string]any{"kind": "straight_line", "angles": []any{fmt.Sprintf("%d°", known), "?"}}}
				stem := LocaleText{
					EN: fmt.Sprintf("Two angles sit on a straight line. One angle is %d°. Find the unknown angle.", known),
					ID: fmt.Sprintf("Dua sudut berada pada garis lurus. Salah satu sudut besarnya %d°. Hitung sudut yang belum diketahui.", known),
				}.For(locale)
				return buildSingleNumeric("g4_straight_line_angle", seed, 4, "geo-straight-line-angle",
					LocaleText{EN: "Angles on a Straight Line", ID: "Sudut Berpelurus (180°)"}, "SINGAPORE_MOE", 3, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", ans), "°",
					[]string{LocaleText{EN: "Angles on a straight line sum to 180°.", ID: "Jumlah sudut berpelurus adalah 180°."}.For(locale)},
					diag,
					[]SolutionStep{{Text: fmt.Sprintf("180° − %d° = %d°", known, ans)}})
			},
		},
		{
			Code: "g4_right_angle_missing", Grade: 4, SkillCode: "geo-right-angle-split",
			SkillName: LocaleText{EN: "Angles Inside a Right Angle", ID: "Sudut Berpenyiku (90°)"},
			TopicCode: "g4-geometry-time", CurriculumCode: "CAMBRIDGE_0096",
			Curricula: []string{"CAMBRIDGE_0096", "SINGAPORE_MOE"}, Category: "CORE",
			Difficulty: 3, InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				known := 22 + rng.Intn(45)
				ans := 90 - known
				diag := &DiagramSpec{Type: "angle_figure", Params: map[string]any{"kind": "right_angle", "angles": []any{fmt.Sprintf("%d°", known), "?"}}}
				stem := LocaleText{
					EN: fmt.Sprintf("A right angle (90°) is split into two angles. If one angle is %d°, find the other angle.", known),
					ID: fmt.Sprintf("Sudut siku-siku (90°) terbagi menjadi dua sudut. Jika salah satunya %d°, berapa besar sudut lainnya?", known),
				}.For(locale)
				return buildSingleNumeric("g4_right_angle_missing", seed, 4, "geo-right-angle-split",
					LocaleText{EN: "Angles Inside a Right Angle", ID: "Sudut Berpenyiku (90°)"}, "CAMBRIDGE_0096", 3, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", ans), "°",
					[]string{LocaleText{EN: "Subtract the known angle from 90°.", ID: "Kurangi 90° dengan sudut yang diketahui."}.For(locale)},
					diag,
					[]SolutionStep{{Text: fmt.Sprintf("90° − %d° = %d°", known, ans)}})
			},
		},
		{
			Code: "g4_symmetry_lines_mcq", Grade: 4, SkillCode: "geo-line-symmetry",
			SkillName: LocaleText{EN: "Lines of Symmetry", ID: "Simetri Lipat"},
			TopicCode: "g4-geometry-time", CurriculumCode: "CAMBRIDGE_0096",
			Curricula: []string{"CAMBRIDGE_0096", "KURIKULUM_MERDEKA", "SINGAPORE_MOE"}, Category: "CORE",
			Difficulty: 3, InputType: InputMCQ, Version: 3,
			LegacyGenerate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				shapes := []struct {
					code  string
					name  LocaleText
					lines string
				}{
					{"square", LocaleText{EN: "square", ID: "persegi"}, "4"},
					{"rectangle", LocaleText{EN: "rectangle (non-square)", ID: "persegi panjang"}, "2"},
					{"hexagon", LocaleText{EN: "regular hexagon", ID: "segi enam beraturan"}, "6"},
				}
				s := shapes[rng.Intn(len(shapes))]
				opts := []MCQOption{
					{Key: "A", Label: "1"},
					{Key: "B", Label: "2"},
					{Key: "C", Label: "4"},
					{Key: "D", Label: "6"},
				}
				correctKey := "C"
				if s.lines == "2" {
					correctKey = "B"
				} else if s.lines == "6" {
					correctKey = "D"
				}
				diag := &DiagramSpec{Type: "shape_figure", Params: map[string]any{"shape": s.code}}
				stem := LocaleText{
					EN: fmt.Sprintf("How many lines of symmetry does a %s have?", s.name.EN),
					ID: fmt.Sprintf("Berapa banyak sumbu simetri lipat pada %s?", s.name.ID),
				}.For(locale)
				return buildMCQWithDiagram("g4_symmetry_lines_mcq", seed, 4, "geo-line-symmetry",
					LocaleText{EN: "Lines of Symmetry", ID: "Simetri Lipat"}, "CAMBRIDGE_0096", 3, "", LocaleText{},
					locale, stem, opts, correctKey,
					[]string{LocaleText{EN: "Count all folds where both halves match exactly.", ID: "Hitung lipatan di mana kedua sisi saling menutupi sempurna."}.For(locale)},
					diag,
					[]SolutionStep{{Text: s.lines}})
			},
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				shapes := []struct {
					code  string
					name  LocaleText
					lines int
				}{
					{"square", LocaleText{EN: "square", ID: "persegi"}, 4},
					{"rectangle", LocaleText{EN: "rectangle (non-square)", ID: "persegi panjang (bukan persegi)"}, 2},
					{"equilateral_triangle", LocaleText{EN: "equilateral triangle", ID: "segitiga sama sisi"}, 3},
					{"pentagon", LocaleText{EN: "regular pentagon", ID: "segi lima beraturan"}, 5},
					{"hexagon", LocaleText{EN: "regular hexagon", ID: "segi enam beraturan"}, 6},
					{"parallelogram", LocaleText{EN: "slanted parallelogram with unequal adjacent sides (not a rectangle or rhombus)", ID: "jajar genjang miring bersisi berdekatan tak sama panjang (bukan persegi panjang atau belah ketupat)"}, 0},
					{"trapezium", LocaleText{EN: "isosceles trapezium", ID: "trapesium sama kaki"}, 1},
					{"", LocaleText{EN: "regular heptagon", ID: "segi tujuh beraturan"}, 7},
					{"", LocaleText{EN: "regular octagon", ID: "segi delapan beraturan"}, 8},
					{"", LocaleText{EN: "rhombus (non-square)", ID: "belah ketupat (bukan persegi)"}, 2},
					{"", LocaleText{EN: "kite (non-rhombus)", ID: "layang-layang (bukan belah ketupat)"}, 1},
				}
				s := shapes[rng.Intn(len(shapes))]
				allChoices := []int{0, 1, 2, 3, 4, 5, 6, 7, 8}
				distractors := make([]int, 0, len(allChoices)-1)
				for _, v := range allChoices {
					if v != s.lines {
						distractors = append(distractors, v)
					}
				}
				rng.Shuffle(len(distractors), func(i, j int) { distractors[i], distractors[j] = distractors[j], distractors[i] })
				chosen := []int{s.lines, distractors[0], distractors[1], distractors[2]}
				rng.Shuffle(len(chosen), func(i, j int) { chosen[i], chosen[j] = chosen[j], chosen[i] })
				keys := []string{"A", "B", "C", "D"}
				opts := make([]MCQOption, 4)
				correctKey := "A"
				for i, v := range chosen {
					opts[i] = MCQOption{Key: keys[i], Label: fmt.Sprintf("%d", v)}
					if v == s.lines {
						correctKey = keys[i]
					}
				}
				var diag *DiagramSpec
				if s.code != "" {
					diag = &DiagramSpec{Type: "shape_figure", Params: map[string]any{"shape": s.code}}
				}
				article := "a"
				articleCap := "A"
				switch s.name.EN[0] {
				case 'a', 'e', 'i', 'o', 'u', 'A', 'E', 'I', 'O', 'U':
					article = "an"
					articleCap = "An"
				}
				stem := LocaleText{
					EN: fmt.Sprintf("How many lines of symmetry does %s %s have?", article, s.name.EN),
					ID: fmt.Sprintf("Berapa banyak sumbu simetri lipat pada %s?", s.name.ID),
				}.For(locale)
				lineWordEN := "lines"
				if s.lines == 1 {
					lineWordEN = "line"
				}
				return buildMCQWithDiagram("g4_symmetry_lines_mcq", seed, 4, "geo-line-symmetry",
					LocaleText{EN: "Lines of Symmetry", ID: "Simetri Lipat"}, "CAMBRIDGE_0096", 3, "", LocaleText{},
					locale, stem, opts, correctKey,
					[]string{LocaleText{EN: "Count all folds where both halves match exactly.", ID: "Hitung lipatan di mana kedua sisi saling menutupi sempurna."}.For(locale)},
					diag,
					[]SolutionStep{{Text: LocaleText{
						EN: fmt.Sprintf("%s %s has %d %s of symmetry.", articleCap, s.name.EN, s.lines, lineWordEN),
						ID: fmt.Sprintf("Bangun %s memiliki %d sumbu simetri lipat.", s.name.ID, s.lines),
					}.For(locale)}})
			},
		},
		{
			Code: "g4_bar_chart_diff", Grade: 4, SkillCode: "data-bar-chart-diff",
			SkillName: LocaleText{EN: "Compare Bar Graph Data", ID: "Selisih Data Diagram Batang"},
			TopicCode: "g4-data-hots", CurriculumCode: "KURIKULUM_MERDEKA",
			Curricula: []string{"KURIKULUM_MERDEKA", "SINGAPORE_MOE", "EXPLORER_SERIES"}, Category: "CORE",
			Difficulty: 3, InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				hi := 60 + rng.Intn(4)*10
				lo := 25 + rng.Intn(3)*5
				mid := 40
				diff := hi - lo
				diag := &DiagramSpec{
					Type: "bar_chart",
					Params: map[string]any{
						"bars": []map[string]any{
							{"label": LocaleText{EN: "Team A", ID: "Tim A"}.For(locale), "value": hi},
							{"label": LocaleText{EN: "Team B", ID: "Tim B"}.For(locale), "value": mid},
							{"label": LocaleText{EN: "Team C", ID: "Tim C"}.For(locale), "value": lo},
						},
						"yLabel": "SP",
					},
				}
				stem := LocaleText{
					EN: "Find the difference in Star Points between the highest-scoring team and the lowest-scoring team.",
					ID: "Hitung selisih Poin Bintang antara tim dengan nilai tertinggi dan tim dengan nilai terendah.",
				}.For(locale)
				return buildSingleNumeric("g4_bar_chart_diff", seed, 4, "data-bar-chart-diff",
					LocaleText{EN: "Compare Bar Graph Data", ID: "Selisih Data Diagram Batang"}, "KURIKULUM_MERDEKA", 3, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", diff), "SP",
					[]string{LocaleText{EN: "Subtract the shortest bar from the tallest bar.", ID: "Kurangi nilai batang tertinggi dengan batang terendah."}.For(locale)},
					diag,
					[]SolutionStep{{Text: fmt.Sprintf("%d − %d = %d SP", hi, lo, diff)}})
			},
		},
		{
			Code: "g4_hots_make_list", Grade: 4, SkillCode: "hots-make-list-g4",
			SkillName: LocaleText{EN: "2-Digit Codes (Make a List)", ID: "Kode 2 Angka (Membuat Daftar)"},
			TopicCode: "g4-data-hots", CurriculumCode: "HOTS_WHEEL",
			Curricula: []string{"HOTS_WHEEL", "CHALLENGING_MATHS"}, Category: "HOTS", AgeBand: "8-11",
			Difficulty: 4, HeuristicCode: "MAKE_A_LIST", HeuristicName: LocaleText{EN: "Make a List", ID: "Membuat Daftar Teratur"},
			InputType: InputSingleNumeric, Version: 2,
			LegacyGenerate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				digits := 3 + rng.Intn(3) // 3, 4, or 5 non-zero digits
				ans := digits * (digits - 1)
				stem := LocaleText{
					EN: fmt.Sprintf("Using %d distinct non-zero digits without repetition, how many different 2-digit lock codes can be formed?", digits),
					ID: fmt.Sprintf("Dari %d angka berbeda (bukan nol) tanpa pengulangan, berapa banyak kode 2 angka berbeda yang dapat dibuat?", digits),
				}.For(locale)
				return buildSingleNumeric("g4_hots_make_list", seed, 4, "hots-make-list-g4",
					LocaleText{EN: "2-Digit Codes (Make a List)", ID: "Kode 2 Angka (Membuat Daftar)"}, "HOTS_WHEEL", 4,
					"MAKE_A_LIST", LocaleText{EN: "Make a List", ID: "Membuat Daftar Teratur"},
					locale, stem, fmt.Sprintf("%d", ans), LocaleText{EN: "codes", ID: "kode"}.For(locale),
					[]string{LocaleText{EN: fmt.Sprintf("Choose from %d digits first, then %d remaining digits.", digits, digits-1), ID: fmt.Sprintf("Pilih %d angka untuk puluhan, lalu %d sisa angka untuk satuan.", digits, digits-1)}.For(locale)}, nil,
					[]SolutionStep{{Text: fmt.Sprintf("%d × %d = %d", digits, digits-1, ans)}})
			},
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				mode := rng.Intn(3)
				switch mode {
				case 0:
					digits := 3 + rng.Intn(7) // 3..9
					ans := digits * (digits - 1)
					stem := LocaleText{
						EN: fmt.Sprintf("Using %d distinct non-zero digits without repetition, how many different 2-digit lock codes can be formed?", digits),
						ID: fmt.Sprintf("Dari %d angka berbeda (bukan nol) tanpa pengulangan (setiap angka tidak boleh dipakai dua kali), berapa banyak kode berbeda yang terdiri dari 2 angka yang dapat dibuat?", digits),
					}.For(locale)
					return buildSingleNumeric("g4_hots_make_list", seed, 4, "hots-make-list-g4",
						LocaleText{EN: "2-Digit Codes (Make a List)", ID: "Kode 2 Angka (Membuat Daftar)"}, "HOTS_WHEEL", 4,
						"MAKE_A_LIST", LocaleText{EN: "Make a List", ID: "Membuat Daftar Teratur"},
						locale, stem, fmt.Sprintf("%d", ans), LocaleText{EN: "codes", ID: "kode"}.For(locale),
						[]string{LocaleText{EN: fmt.Sprintf("Choose from %d digits first, then %d remaining digits.", digits, digits-1), ID: fmt.Sprintf("Pilih %d angka untuk puluhan, lalu %d sisa angka untuk satuan.", digits, digits-1)}.For(locale)}, nil,
						[]SolutionStep{{Text: fmt.Sprintf("%d × %d = %d", digits, digits-1, ans)}})
				case 1:
					digits := 3 + rng.Intn(7) // 3..9
					ans := digits * digits
					stem := LocaleText{
						EN: fmt.Sprintf("Using %d distinct non-zero digits where repetition is allowed, how many different 2-digit lock codes can be formed?", digits),
						ID: fmt.Sprintf("Dari %d angka berbeda (bukan nol) dengan pengulangan diperbolehkan (misalnya 11 boleh dipakai), berapa banyak kode berbeda yang terdiri dari 2 angka yang dapat dibuat?", digits),
					}.For(locale)
					return buildSingleNumeric("g4_hots_make_list", seed, 4, "hots-make-list-g4",
						LocaleText{EN: "2-Digit Codes (Make a List)", ID: "Kode 2 Angka (Membuat Daftar)"}, "HOTS_WHEEL", 4,
						"MAKE_A_LIST", LocaleText{EN: "Make a List", ID: "Membuat Daftar Teratur"},
						locale, stem, fmt.Sprintf("%d", ans), LocaleText{EN: "codes", ID: "kode"}.For(locale),
						[]string{LocaleText{EN: fmt.Sprintf("Each of the 2 places can use any of the %d digits.", digits), ID: fmt.Sprintf("Masing-masing dari 2 tempat dapat diisi salah satu dari %d angka.", digits)}.For(locale)}, nil,
						[]SolutionStep{{Text: fmt.Sprintf("%d × %d = %d", digits, digits, ans)}})
				default:
					digits := 3 + rng.Intn(4) // 3..6
					ans := digits * (digits - 1) * (digits - 2)
					stem := LocaleText{
						EN: fmt.Sprintf("Using %d distinct non-zero digits without repetition, how many different 3-digit lock codes can be formed?", digits),
						ID: fmt.Sprintf("Dari %d angka berbeda (bukan nol) tanpa pengulangan (setiap angka tidak boleh dipakai dua kali), berapa banyak kode berbeda yang terdiri dari 3 angka yang dapat dibuat?", digits),
					}.For(locale)
					return buildSingleNumeric("g4_hots_make_list", seed, 4, "hots-make-list-g4",
						LocaleText{EN: "2-Digit Codes (Make a List)", ID: "Kode 2 Angka (Membuat Daftar)"}, "HOTS_WHEEL", 4,
						"MAKE_A_LIST", LocaleText{EN: "Make a List", ID: "Membuat Daftar Teratur"},
						locale, stem, fmt.Sprintf("%d", ans), LocaleText{EN: "codes", ID: "kode"}.For(locale),
						[]string{LocaleText{EN: fmt.Sprintf("Multiply choices for each place: %d, then %d, then %d.", digits, digits-1, digits-2), ID: fmt.Sprintf("Kalikan pilihan tiap tempat: %d, lalu %d, lalu %d.", digits, digits-1, digits-2)}.For(locale)}, nil,
						[]SolutionStep{{Text: fmt.Sprintf("%d × %d × %d = %d", digits, digits-1, digits-2, ans)}})
				}
			},
		},
		{
			Code: "g4_hots_guess_check", Grade: 4, SkillCode: "hots-guess-check-g4",
			SkillName: LocaleText{EN: "Quiz Scoring (Guess & Check)", ID: "Skor Kuis (Tebak & Periksa)"},
			TopicCode: "g4-data-hots", CurriculumCode: "HOTS_WHEEL",
			Curricula: []string{"HOTS_WHEEL", "CHALLENGING_MATHS"}, Category: "HOTS", AgeBand: "8-11",
			Difficulty: 4, HeuristicCode: "GUESS_AND_CHECK", HeuristicName: LocaleText{EN: "Guess & Check", ID: "Tebak & Periksa"},
			InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				correct := 6 + rng.Intn(5)
				wrong := 2 + rng.Intn(4)
				totalQ := correct + wrong
				score := correct*4 - wrong*1
				stem := LocaleText{
					EN: fmt.Sprintf("In a math quiz of %d questions, each correct answer earns 4 points and each wrong answer loses 1 point. If a student scores %d points, how many questions were answered correctly?", totalQ, score),
					ID: fmt.Sprintf("Dalam kuis %d soal, jawaban benar mendapat 4 poin dan salah dikurangi 1 poin. Jika skor siswa %d poin, berapa soal yang dijawab benar?", totalQ, score),
				}.For(locale)
				return buildSingleNumeric("g4_hots_guess_check", seed, 4, "hots-guess-check-g4",
					LocaleText{EN: "Quiz Scoring (Guess & Check)", ID: "Skor Kuis (Tebak & Periksa)"}, "HOTS_WHEEL", 4,
					"GUESS_AND_CHECK", LocaleText{EN: "Guess & Check", ID: "Tebak & Periksa"},
					locale, stem, fmt.Sprintf("%d", correct), LocaleText{EN: "questions", ID: "soal"}.For(locale),
					[]string{LocaleText{EN: "Test a guess for correct answers, compute score = 4×correct − 1×wrong, and adjust.", ID: "Coba tebak jumlah benar, hitung skor = 4×benar − 1×salah, lalu sesuaikan."}.For(locale)}, nil,
					[]SolutionStep{{Text: fmt.Sprintf("%d×4 − %d×1 = %d → %d", correct, wrong, score, correct)}})
			},
		},
		{
			Code: "g4_table_read", Grade: 4, SkillCode: "data-table-read",
			SkillName: LocaleText{EN: "Read a Data Table Cell", ID: "Membaca Sel Tabel Data"},
			TopicCode: "g4-data-hots", CurriculumCode: "KURIKULUM_MERDEKA",
			Curricula: []string{"KURIKULUM_MERDEKA", "SINGAPORE_MOE", "CAMBRIDGE_0096"}, Category: "CORE",
			Difficulty: 2, InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				type tableTheme struct {
					title   LocaleText
					rowHdr  LocaleText
					rows    []LocaleText
					cols    []LocaleText
					unit    LocaleText
					stemTpl LocaleText
					// Full row names for the sentence, when the table shows short ones.
					stemRows []LocaleText
				}
				themes := []tableTheme{
					{
						title:    LocaleText{EN: "Station Crystal Log", ID: "Catatan Kristal Stasiun"},
						rowHdr:   LocaleText{EN: "Day", ID: "Hari"},
						rows:     []LocaleText{{EN: "Mon", ID: "Sen"}, {EN: "Tue", ID: "Sel"}, {EN: "Wed", ID: "Rab"}, {EN: "Thu", ID: "Kam"}},
						cols:     []LocaleText{{EN: "Alpha", ID: "Alfa"}, {EN: "Beta", ID: "Beta"}, {EN: "Gamma", ID: "Gamma"}},
						unit:     LocaleText{EN: "crystals", ID: "kristal"},
						stemTpl:  LocaleText{EN: "According to the table, how many crystals were logged by Team %s on %s?", ID: "Berdasarkan tabel, berapa kristal yang dicatat Tim %s pada hari %s?"},
						stemRows: []LocaleText{{EN: "Monday", ID: "Senin"}, {EN: "Tuesday", ID: "Selasa"}, {EN: "Wednesday", ID: "Rabu"}, {EN: "Thursday", ID: "Kamis"}},
					},
					{
						title:   LocaleText{EN: "Solar Panel Output (kWh)", ID: "Output Panel Surya (kWh)"},
						rowHdr:  LocaleText{EN: "Sector", ID: "Sektor"},
						rows:    []LocaleText{{EN: "North", ID: "Utara"}, {EN: "East", ID: "Timur"}, {EN: "South", ID: "Selatan"}, {EN: "West", ID: "Barat"}},
						cols:    []LocaleText{{EN: "Morning", ID: "Pagi"}, {EN: "Noon", ID: "Siang"}, {EN: "Evening", ID: "Sore"}},
						unit:    LocaleText{EN: "kWh", ID: "kWh"},
						stemTpl: LocaleText{EN: "From the table, what was the output of the %s sector during %s?", ID: "Dari tabel, berapa output sektor %s pada waktu %s?"},
					},
					{
						title:   LocaleText{EN: "Library Star Books Borrowed", ID: "Buku Bintang Dipinjam"},
						rowHdr:  LocaleText{EN: "Grade", ID: "Kelas"},
						rows:    []LocaleText{{EN: "Grade 1", ID: "Kelas 1"}, {EN: "Grade 2", ID: "Kelas 2"}, {EN: "Grade 3", ID: "Kelas 3"}, {EN: "Grade 4", ID: "Kelas 4"}},
						cols:    []LocaleText{{EN: "Space", ID: "Antariksa"}, {EN: "Nature", ID: "Alam"}, {EN: "Math", ID: "Matematika"}},
						unit:    LocaleText{EN: "books", ID: "buku"},
						stemTpl: LocaleText{EN: "Read the table: how many %s books were borrowed by %s?", ID: "Baca tabel: berapa buku %s yang dipinjam oleh %s?"},
					},
				}
				themeIdx := rng.Intn(len(themes))
				th := themes[themeIdx]
				tableRows := make([][]any, len(th.rows))
				values := make([][]int, len(th.rows))
				used := map[int]bool{}
				for r := range th.rows {
					row := make([]any, 1+len(th.cols))
					row[0] = th.rows[r].For(locale)
					values[r] = make([]int, len(th.cols))
					for c := range th.cols {
						v := 8 + rng.Intn(40)
						for used[v] {
							v = 8 + rng.Intn(40)
						}
						used[v] = true
						values[r][c] = v
						row[c+1] = v
					}
					tableRows[r] = row
				}
				colHeader := make([]string, 1+len(th.cols))
				colHeader[0] = th.rowHdr.For(locale)
				for c, col := range th.cols {
					colHeader[c+1] = col.For(locale)
				}
				targetR := rng.Intn(len(th.rows))
				targetC := rng.Intn(len(th.cols))
				ans := values[targetR][targetC]
				rowName := th.rows[targetR].For(locale)
				colName := th.cols[targetC].For(locale)
				stemRow := rowName
				if th.stemRows != nil {
					stemRow = th.stemRows[targetR].For(locale)
				}
				var stem string
				if themeIdx == 1 {
					stem = fmt.Sprintf(th.stemTpl.For(locale), stemRow, colName)
				} else {
					stem = fmt.Sprintf(th.stemTpl.For(locale), colName, stemRow)
				}
				diag := &DiagramSpec{
					Type: "data_table",
					Params: map[string]any{
						"title":   th.title.For(locale),
						"columns": colHeader,
						"rows":    tableRows,
					},
				}
				return buildSingleNumeric("g4_table_read", seed, 4, "data-table-read",
					LocaleText{EN: "Read a Data Table Cell", ID: "Membaca Sel Tabel Data"}, "KURIKULUM_MERDEKA", 2, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", ans), th.unit.For(locale),
					[]string{LocaleText{
						EN: fmt.Sprintf("Find the row labeled %s, then move across to the %s column.", rowName, colName),
						ID: fmt.Sprintf("Cari baris berlabel %s, lalu geser ke kolom %s.", rowName, colName),
					}.For(locale)},
					diag,
					[]SolutionStep{{Text: LocaleText{
						EN: fmt.Sprintf("Row %s, column %s: %d %s", rowName, colName, ans, th.unit.For(locale)),
						ID: fmt.Sprintf("Pada baris %s dan kolom %s, nilainya %d %s.", rowName, colName, ans, th.unit.For(locale)),
					}.For(locale)}})
			},
		},
		{
			Code: "g4_table_line_match", Grade: 4, SkillCode: "data-table-line-match",
			SkillName: LocaleText{EN: "Match a Table to a Line Graph", ID: "Mencocokkan Tabel ke Grafik Garis"},
			TopicCode: "g4-data-hots", CurriculumCode: "KURIKULUM_MERDEKA",
			Curricula: []string{"KURIKULUM_MERDEKA", "SINGAPORE_MOE", "CAMBRIDGE_0096"}, Category: "CORE",
			Difficulty: 3, InputType: InputMCQ,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				step := []int{2, 4, 5}[rng.Intn(3)]
				labels := []string{"P1", "P2", "P3", "P4"}
				vals := make([]int, 4)
				for i := range vals {
					vals[i] = step * (2 + rng.Intn(6))
				}
				// Ensure not all flat so graph interpretation is meaningful.
				if vals[0] == vals[1] && vals[1] == vals[2] && vals[2] == vals[3] {
					vals[3] += step
				}
				maxVal := vals[0]
				for _, v := range vals[1:] {
					if v > maxVal {
						maxVal = v
					}
				}
				tickCount := maxVal/step + 1
				formatSeries := func(s []int) string {
					parts := make([]string, len(s))
					for i, v := range s {
						parts[i] = fmt.Sprintf("%s: %d", labels[i], v)
					}
					return strings.Join(parts, ", ")
				}
				d1 := []int{vals[0], vals[2], vals[1], vals[3]}
				if formatSeries(d1) == formatSeries(vals) {
					d1[1] += step
				}
				d2 := []int{vals[0], vals[1], vals[2] + step, vals[3]}
				d3 := []int{vals[3], vals[2], vals[1], vals[0]}
				if formatSeries(d3) == formatSeries(vals) || formatSeries(d3) == formatSeries(d1) || formatSeries(d3) == formatSeries(d2) {
					d3 = []int{vals[0] + step, vals[1], vals[2], vals[3]}
				}
				// Deduplicate distractors defensively.
				seen := map[string]bool{formatSeries(vals): true}
				fixUnique := func(s []int, idx int) []int {
					out := append([]int(nil), s...)
					for attempts := 0; seen[formatSeries(out)] && attempts < 10; attempts++ {
						out[idx] += step
					}
					seen[formatSeries(out)] = true
					return out
				}
				d1 = fixUnique(d1, 2)
				d2 = fixUnique(d2, 1)
				d3 = fixUnique(d3, 0)
				candidates := [][]int{vals, d1, d2, d3}
				perm := rng.Perm(4)
				keys := []string{"A", "B", "C", "D"}
				opts := make([]MCQOption, 4)
				correctKey := "A"
				for i, idx := range perm {
					opts[i] = MCQOption{Key: keys[i], Label: formatSeries(candidates[idx])}
					if idx == 0 {
						correctKey = keys[i]
					}
				}
				points := make([]map[string]any, len(vals))
				for i, v := range vals {
					points[i] = map[string]any{"label": labels[i], "value": v}
				}
				titles := []LocaleText{
					{EN: "Rover Signal Readings", ID: "Sinyal Rover"},
					{EN: "Comet Dust Collected", ID: "Debu Komet Terkumpul"},
					{EN: "Beacon Charge Level", ID: "Daya Suar"},
					{EN: "Solar Panel Output", ID: "Keluaran Panel Surya"},
				}
				title := titles[rng.Intn(len(titles))]
				diag := &DiagramSpec{
					Type: "line_graph",
					Params: map[string]any{
						"title":     title.For(locale),
						"xLabel":    LocaleText{EN: "Point", ID: "Titik"}.For(locale),
						"yLabel":    LocaleText{EN: "Units", ID: "Satuan"}.For(locale),
						"points":    points,
						"tickStep":  step,
						"tickCount": tickCount,
						"legend":    title.For(locale),
					},
				}
				stem := LocaleText{
					EN: fmt.Sprintf("Which table row matches the plotted line graph for %s?", title.For(locale)),
					ID: fmt.Sprintf("Baris tabel manakah yang sesuai dengan grafik garis untuk %s?", title.For(locale)),
				}.For(locale)
				return buildMCQWithDiagram("g4_table_line_match", seed, 4, "data-table-line-match",
					LocaleText{EN: "Match a Table to a Line Graph", ID: "Mencocokkan Tabel ke Grafik Garis"}, "KURIKULUM_MERDEKA", 3, "", LocaleText{},
					locale, stem, opts, correctKey,
					[]string{LocaleText{
						EN: fmt.Sprintf("Read each dot straight across to the vertical axis (steps of %d).", step),
						ID: fmt.Sprintf("Tarik garis lurus dari setiap titik ke sumbu tegak (skala %d).", step),
					}.For(locale)},
					diag,
					[]SolutionStep{{Text: formatSeries(vals)}})
			},
		},
		{
			Code: "g4_line_graph_change", Grade: 4, SkillCode: "data-line-graph-change",
			SkillName: LocaleText{EN: "Calculate Adjacent Changes", ID: "Menghitung Perubahan Berurutan"},
			TopicCode: "g4-data-hots", CurriculumCode: "KURIKULUM_MERDEKA",
			Curricula: []string{"KURIKULUM_MERDEKA", "SINGAPORE_MOE", "CAMBRIDGE_0096"}, Category: "CORE",
			Difficulty: 3, InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				step := []int{2, 4, 5}[rng.Intn(3)]
				labels := []string{"P1", "P2", "P3", "P4"}
				vals := []int{
					step * (2 + rng.Intn(4)),
					step * (4 + rng.Intn(4)),
					step * (2 + rng.Intn(4)),
					step * (5 + rng.Intn(4)),
				}
				// Pick an adjacent pair with a non-zero change.
				idx := rng.Intn(len(vals) - 1)
				if vals[idx+1] == vals[idx] {
					vals[idx+1] += step
				}
				v1, v2 := vals[idx], vals[idx+1]
				diff := v2 - v1
				var stem string
				var stepText string
				if diff > 0 {
					stem = LocaleText{
						EN: fmt.Sprintf("By how many units did the reading increase from %s to %s?", labels[idx], labels[idx+1]),
						ID: fmt.Sprintf("Berapa satuan kenaikan nilai dari %s ke %s?", labels[idx], labels[idx+1]),
					}.For(locale)
					stepText = fmt.Sprintf("%d − %d = %d", v2, v1, diff)
				} else {
					diff = -diff
					stem = LocaleText{
						EN: fmt.Sprintf("By how many units did the reading decrease from %s to %s?", labels[idx], labels[idx+1]),
						ID: fmt.Sprintf("Berapa satuan penurunan nilai dari %s ke %s?", labels[idx], labels[idx+1]),
					}.For(locale)
					stepText = fmt.Sprintf("%d − %d = %d", v1, v2, diff)
				}
				maxVal := vals[0]
				for _, v := range vals[1:] {
					if v > maxVal {
						maxVal = v
					}
				}
				tickCount := maxVal/step + 1
				points := make([]map[string]any, len(vals))
				for i, v := range vals {
					points[i] = map[string]any{"label": labels[i], "value": v}
				}
				diag := &DiagramSpec{
					Type: "line_graph",
					Params: map[string]any{
						"title":     LocaleText{EN: "Orbital Sensor Readings", ID: "Pembacaan Sensor Orbit"}.For(locale),
						"xLabel":    LocaleText{EN: "Point", ID: "Titik"}.For(locale),
						"yLabel":    LocaleText{EN: "Units", ID: "Satuan"}.For(locale),
						"points":    points,
						"tickStep":  step,
						"tickCount": tickCount,
						"legend":    LocaleText{EN: "Sensor Output", ID: "Output Sensor"}.For(locale),
					},
				}
				return buildSingleNumeric("g4_line_graph_change", seed, 4, "data-line-graph-change",
					LocaleText{EN: "Calculate Adjacent Changes", ID: "Menghitung Perubahan Berurutan"}, "KURIKULUM_MERDEKA", 3, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", diff), LocaleText{EN: "units", ID: "satuan"}.For(locale),
					[]string{LocaleText{
						EN: fmt.Sprintf("Read both %s and %s from the vertical axis, then subtract the smaller value from the larger.", labels[idx], labels[idx+1]),
						ID: fmt.Sprintf("Baca nilai %s dan %s pada sumbu tegak, lalu kurangkan nilai besar dengan nilai kecil.", labels[idx], labels[idx+1]),
					}.For(locale)},
					diag,
					[]SolutionStep{{Text: stepText}})
			},
		},
		{
			Code: "g4_line_graph_largest_rise", Grade: 4, SkillCode: "data-line-graph-largest-rise",
			SkillName: LocaleText{EN: "Identify the Largest Rise", ID: "Menentukan Kenaikan Terbesar"},
			TopicCode: "g4-data-hots", CurriculumCode: "KURIKULUM_MERDEKA",
			Curricula: []string{"KURIKULUM_MERDEKA", "SINGAPORE_MOE", "CAMBRIDGE_0096"}, Category: "CORE",
			Difficulty: 3, InputType: InputMCQ,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				// Canonical datasets with strictly unique positive largest rise across adjacent intervals.
				// Entry 0 matches issue #128 acceptance example: 8, 12, 10, 16 -> largest rise 6 between points 3 and 4.
				type riseCase struct {
					vals     []int
					tickStep int
				}
				baseCases := []riseCase{
					{vals: []int{8, 12, 10, 16}, tickStep: 2},
					{vals: []int{6, 14, 12, 16}, tickStep: 2},
					{vals: []int{10, 12, 18, 16}, tickStep: 2},
					{vals: []int{4, 8, 6, 16}, tickStep: 2},
					{vals: []int{10, 20, 15, 35}, tickStep: 5},
					{vals: []int{15, 35, 25, 40}, tickStep: 5},
					{vals: []int{5, 10, 25, 20}, tickStep: 5},
					{vals: []int{12, 16, 12, 24}, tickStep: 4},
					{vals: []int{8, 20, 16, 24}, tickStep: 4},
					{vals: []int{4, 8, 24, 20}, tickStep: 4},
				}
				chosen := baseCases[rng.Intn(len(baseCases))]
				vals := append([]int(nil), chosen.vals...)
				step := chosen.tickStep
				// Mild shift keeps differences identical (strictly unique largest rise) while expanding variety.
				shift := rng.Intn(3) * step
				for i := range vals {
					vals[i] += shift
				}
				bestIdx := 0
				bestRise := vals[1] - vals[0]
				for i := 1; i < len(vals)-1; i++ {
					rise := vals[i+1] - vals[i]
					if rise > bestRise {
						bestRise = rise
						bestIdx = i
					}
				}
				maxVal := vals[0]
				for _, v := range vals[1:] {
					if v > maxVal {
						maxVal = v
					}
				}
				tickCount := maxVal/step + 1
				labels := []string{"1", "2", "3", "4"}
				pointLabels := make([]string, len(vals))
				points := make([]map[string]any, len(vals))
				for i, v := range vals {
					pointLabels[i] = LocaleText{EN: "P" + labels[i], ID: "T" + labels[i]}.For(locale)
					points[i] = map[string]any{
						"label": pointLabels[i],
						"value": v,
					}
				}
				intervalLabel := func(a, b int) string {
					return LocaleText{
						EN: fmt.Sprintf("Point %d to Point %d", a+1, b+1),
						ID: fmt.Sprintf("Titik %d ke Titik %d", a+1, b+1),
					}.For(locale)
				}
				optionsText := []struct {
					label   string
					correct bool
				}{
					{label: intervalLabel(0, 1), correct: bestIdx == 0},
					{label: intervalLabel(1, 2), correct: bestIdx == 1},
					{label: intervalLabel(2, 3), correct: bestIdx == 2},
					{label: LocaleText{EN: "All rises are equal", ID: "Semua kenaikan sama besar"}.For(locale), correct: false},
				}
				perm := rng.Perm(4)
				keys := []string{"A", "B", "C", "D"}
				opts := make([]MCQOption, 4)
				correctKey := "A"
				for i, idx := range perm {
					opts[i] = MCQOption{Key: keys[i], Label: optionsText[idx].label}
					if optionsText[idx].correct {
						correctKey = keys[i]
					}
				}
				changeNotes := make([]string, len(vals)-1)
				for i := 0; i < len(vals)-1; i++ {
					d := vals[i+1] - vals[i]
					if d >= 0 {
						changeNotes[i] = fmt.Sprintf("%s→%s: +%d", pointLabels[i], pointLabels[i+1], d)
					} else {
						changeNotes[i] = fmt.Sprintf("%s→%s: %d", pointLabels[i], pointLabels[i+1], d)
					}
				}
				riseTitles := []struct {
					title  LocaleText
					legend LocaleText
				}{
					{title: LocaleText{EN: "Energy Capsule Level", ID: "Level Kapsul Energi"}, legend: LocaleText{EN: "Energy", ID: "Energi"}},
					{title: LocaleText{EN: "Water Tank Level", ID: "Ketinggian Tangki Air"}, legend: LocaleText{EN: "Water", ID: "Air"}},
					{title: LocaleText{EN: "Library Books Borrowed", ID: "Buku Perpustakaan Dipinjam"}, legend: LocaleText{EN: "Books", ID: "Buku"}},
					{title: LocaleText{EN: "Greenhouse Plant Growth", ID: "Pertumbuhan Tanaman"}, legend: LocaleText{EN: "Height", ID: "Tinggi"}},
				}
				riseTheme := riseTitles[rng.Intn(len(riseTitles))]
				diag := &DiagramSpec{
					Type: "line_graph",
					Params: map[string]any{
						"title":     riseTheme.title.For(locale),
						"xLabel":    LocaleText{EN: "Point", ID: "Titik"}.For(locale),
						"yLabel":    LocaleText{EN: "Units", ID: "Satuan"}.For(locale),
						"points":    points,
						"tickStep":  step,
						"tickCount": tickCount,
						"legend":    riseTheme.legend.For(locale),
					},
				}
				stem := LocaleText{
					EN: fmt.Sprintf("On the %s line graph, between which two consecutive points is the largest rise?", riseTheme.title.For(locale)),
					ID: fmt.Sprintf("Pada grafik garis %s, di antara dua titik berurutan manakah kenaikan terbesar terjadi?", riseTheme.title.For(locale)),
				}.For(locale)
				return buildMCQWithDiagram("g4_line_graph_largest_rise", seed, 4, "data-line-graph-largest-rise",
					LocaleText{EN: "Identify the Largest Rise", ID: "Menentukan Kenaikan Terbesar"}, "KURIKULUM_MERDEKA", 3, "", LocaleText{},
					locale, stem, opts, correctKey,
					[]string{LocaleText{
						EN: "Find the upward jump between each pair of consecutive points and pick the steepest rise.",
						ID: "Hitung kenaikan di antara setiap pasang titik berurutan, lalu pilih lonjakan tertinggi.",
					}.For(locale)},
					diag,
					[]SolutionStep{{Text: fmt.Sprintf("%s → %s (+%d)", strings.Join(changeNotes, ", "), intervalLabel(bestIdx, bestIdx+1), bestRise)}})
			},
		},
	}
}
