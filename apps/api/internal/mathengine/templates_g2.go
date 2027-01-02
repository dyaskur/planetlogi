package mathengine

import (
	"fmt"
	"math/rand"
)

type g2PictographContext struct {
	icon string
	en   string
	id   string
}

var g2PictographContexts = []g2PictographContext{
	{icon: "🐚", en: "shells", id: "kerang"},
	{icon: "★", en: "stars", id: "bintang"},
	{icon: "💎", en: "gems", id: "permata"},
}

var g2PictographDayLabels = []LocaleText{
	{EN: "Monday", ID: "Senin"},
	{EN: "Tuesday", ID: "Selasa"},
	{EN: "Wednesday", ID: "Rabu"},
	{EN: "Thursday", ID: "Kamis"},
	{EN: "Friday", ID: "Jumat"},
}

var g2PictographScales = []int{2, 3, 4, 5, 10}

func g2PictographDiagram(locale string, rows []map[string]any, scale int, unit string) *DiagramSpec {
	return &DiagramSpec{Type: "pictograph", Params: map[string]any{"rows": rows, "scale": scale, "unit": unit}}
}

func grade2ExpandedTemplates() []TemplateMeta {
	return []TemplateMeta{
		{
			Code: "g2_place_value_1000", Grade: 2, SkillCode: "num-place-value-1000",
			SkillName: LocaleText{EN: "Place Value (Hundreds, Tens & Ones)", ID: "Nilai Tempat (Ratusan, Puluhan & Satuan)"},
			TopicCode: "g2-numbers-1000", CurriculumCode: "SINGAPORE_MOE",
			Curricula: []string{"SINGAPORE_MOE", "KURIKULUM_MERDEKA", "CAMBRIDGE_0096"}, Category: "CORE",
			Difficulty: 2, InputType: InputMultiNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				h := 1 + rng.Intn(8)
				t := 1 + rng.Intn(8)
				o := 1 + rng.Intn(8)
				num := h*100 + t*10 + o
				stem := LocaleText{
					EN: fmt.Sprintf("Break down %d into hundreds, tens, and ones.", num),
					ID: fmt.Sprintf("Uraikan %d menjadi ratusan, puluhan, dan satuan.", num),
				}.For(locale)
				return buildMultiNumeric("g2_place_value_1000", seed, 2, "num-place-value-1000",
					LocaleText{EN: "Place Value (Hundreds, Tens & Ones)", ID: "Nilai Tempat (Ratusan, Puluhan & Satuan)"}, "SINGAPORE_MOE", 2, locale, stem,
					[]InputPart{
						{Key: "hundreds", Label: LocaleText{EN: "Hundreds", ID: "Ratusan"}.For(locale)},
						{Key: "tens", Label: LocaleText{EN: "Tens", ID: "Puluhan"}.For(locale)},
						{Key: "ones", Label: LocaleText{EN: "Ones", ID: "Satuan"}.For(locale)},
					},
					map[string]string{"hundreds": fmt.Sprintf("%d", h), "tens": fmt.Sprintf("%d", t), "ones": fmt.Sprintf("%d", o)},
					[]string{LocaleText{EN: "Read each digit from left to right.", ID: "Baca setiap angka dari kiri ke kanan."}.For(locale)},
					[]SolutionStep{{Text: fmt.Sprintf("%d = %d + %d + %d", num, h*100, t*10, o)}})
			},
		},
		{
			Code: "g2_compare_order_1000", Grade: 2, SkillCode: "num-compare-1000",
			SkillName: LocaleText{EN: "Comparing Numbers up to 1,000", ID: "Membandingkan Bilangan sampai 1.000"},
			TopicCode: "g2-numbers-1000", CurriculumCode: "KURIKULUM_MERDEKA",
			Curricula: []string{"KURIKULUM_MERDEKA", "SINGAPORE_MOE", "CAMBRIDGE_0096"}, Category: "CORE",
			Difficulty: 2, InputType: InputMCQ,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				base := 200 + rng.Intn(500)
				v1, v2, v3, v4 := base, base+18, base+45, base+90
				opts := []MCQOption{
					{Key: "A", Label: fmt.Sprintf("%d", v1)},
					{Key: "B", Label: fmt.Sprintf("%d", v2)},
					{Key: "C", Label: fmt.Sprintf("%d", v3)},
					{Key: "D", Label: fmt.Sprintf("%d", v4)},
				}
				stem := LocaleText{
					EN: fmt.Sprintf("Which number is the greatest: %d, %d, %d, or %d?", v3, v1, v4, v2),
					ID: fmt.Sprintf("Bilangan manakah yang paling besar: %d, %d, %d, atau %d?", v3, v1, v4, v2),
				}.For(locale)
				return buildMCQ("g2_compare_order_1000", seed, 2, "num-compare-1000",
					LocaleText{EN: "Comparing Numbers up to 1,000", ID: "Membandingkan Bilangan sampai 1.000"}, "KURIKULUM_MERDEKA", 2, locale, stem, opts, "D",
					[]string{LocaleText{EN: "Compare the hundreds digit first, then tens, then ones.", ID: "Bandingkan ratusan dulu, lalu puluhan, lalu satuan."}.For(locale)},
					[]SolutionStep{{Text: fmt.Sprintf("%d > %d > %d > %d", v4, v3, v2, v1)}})
			},
		},
		{
			Code: "g2_odd_even_mcq", Grade: 2, SkillCode: "num-odd-even",
			SkillName: LocaleText{EN: "Odd and Even Numbers", ID: "Bilangan Ganjil & Genap"},
			TopicCode: "g2-numbers-1000", CurriculumCode: "CAMBRIDGE_0096",
			Curricula: []string{"CAMBRIDGE_0096", "SINGAPORE_MOE", "KURIKULUM_MERDEKA"}, Category: "CORE",
			Difficulty: 1, InputType: InputMCQ,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				even := (10 + rng.Intn(40)) * 2
				odd1 := even + 1
				odd2 := even + 3
				odd3 := even + 5
				opts := []MCQOption{
					{Key: "A", Label: fmt.Sprintf("%d", odd1)},
					{Key: "B", Label: fmt.Sprintf("%d", even)},
					{Key: "C", Label: fmt.Sprintf("%d", odd2)},
					{Key: "D", Label: fmt.Sprintf("%d", odd3)},
				}
				stem := LocaleText{
					EN: "Which of the following numbers is EVEN?",
					ID: "Manakah di antara bilangan berikut yang merupakan bilangan GENAP?",
				}.For(locale)
				return buildMCQ("g2_odd_even_mcq", seed, 2, "num-odd-even",
					LocaleText{EN: "Odd and Even Numbers", ID: "Bilangan Ganjil & Genap"}, "CAMBRIDGE_0096", 1, locale, stem, opts, "B",
					[]string{LocaleText{EN: "Even numbers end in 0, 2, 4, 6, or 8.", ID: "Bilangan genap berakhiran 0, 2, 4, 6, atau 8."}.For(locale)},
					[]SolutionStep{{Text: fmt.Sprintf("%d ÷ 2 = %d", even, even/2)}})
			},
		},
		{
			Code: "g2_round_nearest_10", Grade: 2, SkillCode: "num-round-10",
			SkillName: LocaleText{EN: "Round to Nearest 10", ID: "Membulatkan ke Puluhan Terdekat"},
			TopicCode: "g2-numbers-1000", CurriculumCode: "CAMBRIDGE_0096",
			Curricula: []string{"CAMBRIDGE_0096", "SINGAPORE_MOE"}, Category: "CORE",
			Difficulty: 2, InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				base := (2 + rng.Intn(7)) * 10
				ones := 1 + rng.Intn(9)
				n := base + ones
				rounded := base
				if ones >= 5 {
					rounded = base + 10
				}
				stem := LocaleText{
					EN: fmt.Sprintf("Round %d to the nearest ten.", n),
					ID: fmt.Sprintf("Bulatkan %d ke puluhan terdekat.", n),
				}.For(locale)
				return buildSingleNumeric("g2_round_nearest_10", seed, 2, "num-round-10",
					LocaleText{EN: "Round to Nearest 10", ID: "Membulatkan ke Puluhan Terdekat"}, "CAMBRIDGE_0096", 2, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", rounded), "",
					[]string{LocaleText{EN: "If the ones digit is 5 or more, round up.", ID: "Jika satuan 5 atau lebih, bulatkan ke atas."}.For(locale)}, nil,
					[]SolutionStep{{Text: fmt.Sprintf("%d → %d", n, rounded)}})
			},
		},
		{
			Code: "g2_mental_add_tens", Grade: 2, SkillCode: "num-mental-add-tens",
			SkillName: LocaleText{EN: "Mental Addition of Tens", ID: "Penjumlahan Puluhan Cepat"},
			TopicCode: "g2-add-sub-1000", CurriculumCode: "SINGAPORE_MOE",
			Curricula: []string{"SINGAPORE_MOE", "KURIKULUM_MERDEKA"}, Category: "CORE",
			Difficulty: 2, InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				a := 120 + rng.Intn(400)
				tens := (2 + rng.Intn(7)) * 10
				ans := a + tens
				stem := LocaleText{
					EN: fmt.Sprintf("Calculate mentally: %d + %d = ?", a, tens),
					ID: fmt.Sprintf("Hitung cepat: %d + %d = ?", a, tens),
				}.For(locale)
				return AttachStagedHints(buildSingleNumeric("g2_mental_add_tens", seed, 2, "num-mental-add-tens",
					LocaleText{EN: "Mental Addition of Tens", ID: "Penjumlahan Puluhan Cepat"}, "SINGAPORE_MOE", 2, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", ans), "",
					[]string{LocaleText{EN: "Only add the tens digit; the ones digit stays the same.", ID: "Cukup tambahkan angka puluhannya; satuannya tetap."}.For(locale)}, nil,
					[]SolutionStep{{Text: fmt.Sprintf("%d + %d = %d", a, tens, ans)}}),
					StagedHintSpec{Kind: "add", A: a, B: tens})
			},
		},
		{
			Code: "g2_bar_model_part_whole", Grade: 2, SkillCode: "wp-bar-model-part-whole",
			SkillName: LocaleText{EN: "Part-Whole Bar Model", ID: "Model Batang Bagian-Keseluruhan"},
			TopicCode: "g2-add-sub-1000", CurriculumCode: "SINGAPORE_MOE",
			Curricula: []string{"SINGAPORE_MOE", "HOTS_WHEEL", "KURIKULUM_MERDEKA"}, Category: "WORD_PROBLEM",
			AgeBand: "6-9", HeuristicCode: "DRAW_MODELS", HeuristicName: LocaleText{EN: "Draw Models", ID: "Menggambar Model Batang"},
			Difficulty: 2, InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				partA := 120 + rng.Intn(180)
				partB := 80 + rng.Intn(160)
				total := partA + partB
				diag := &DiagramSpec{
					Type: "bar_model",
					Params: map[string]any{
						"bars": []map[string]any{
							{"label": LocaleText{EN: "Part A", ID: "Bagian A"}.For(locale), "units": partA, "value": fmt.Sprintf("%d", partA)},
							{"label": LocaleText{EN: "Part B", ID: "Bagian B"}.For(locale), "units": partB, "value": fmt.Sprintf("%d", partB)},
							{"label": LocaleText{EN: "Total", ID: "Total"}.For(locale), "parts": []int{partA, partB}, "value": "?"},
						},
					},
				}
				stem := LocaleText{
					EN: fmt.Sprintf("A cargo pod carries %d red crystals and %d green crystals. Use the bar model to find the total.", partA, partB),
					ID: fmt.Sprintf("Sebuah kapsul membawa %d kristal merah dan %d kristal hijau. Gunakan model batang untuk mencari totalnya.", partA, partB),
				}.For(locale)
				return AttachStagedHints(buildSingleNumeric("g2_bar_model_part_whole", seed, 2, "wp-bar-model-part-whole",
					LocaleText{EN: "Part-Whole Bar Model", ID: "Model Batang Bagian-Keseluruhan"}, "SINGAPORE_MOE", 2,
					"DRAW_MODELS", LocaleText{EN: "Draw Models", ID: "Menggambar Model Batang"},
					locale, stem, fmt.Sprintf("%d", total), LocaleText{EN: "crystals", ID: "kristal"}.For(locale),
					[]string{LocaleText{EN: "Add both parts together to find the whole.", ID: "Jumlahkan kedua bagian untuk mendapat keseluruhan."}.For(locale)},
					diag,
					[]SolutionStep{{Text: fmt.Sprintf("%d + %d = %d", partA, partB, total)}}),
					StagedHintSpec{Kind: "bar_part_whole", Left: partA, Right: partB, LeftName: LocaleText{EN: "Part A", ID: "Bagian A"}, RightName: LocaleText{EN: "Part B", ID: "Bagian B"}})
			},
		},
		{
			Code: "g2_mul_table_3_4", Grade: 2, SkillCode: "num-mul-3-4",
			SkillName: LocaleText{EN: "Multiplication Tables of 3 and 4", ID: "Perkalian 3 dan 4"},
			TopicCode: "g2-mul-div", CurriculumCode: "SINGAPORE_MOE",
			Curricula: []string{"SINGAPORE_MOE", "KURIKULUM_MERDEKA", "CAMBRIDGE_0096"}, Category: "CORE",
			Difficulty: 2, InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				a := 3 + rng.Intn(2)
				b := 3 + rng.Intn(8)
				ans := a * b
				stem := LocaleText{
					EN: fmt.Sprintf("Calculate %d × %d = ?", a, b),
					ID: fmt.Sprintf("Hitung %d × %d = ?", a, b),
				}.For(locale)
				return buildSingleNumeric("g2_mul_table_3_4", seed, 2, "num-mul-3-4",
					LocaleText{EN: "Multiplication Tables of 3 and 4", ID: "Perkalian 3 dan 4"}, "SINGAPORE_MOE", 2, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", ans), "",
					[]string{LocaleText{EN: fmt.Sprintf("Skip-count by %d, %d times.", a, b), ID: fmt.Sprintf("Hitung lompat %d sebanyak %d kali.", a, b)}.For(locale)}, nil,
					[]SolutionStep{{Text: fmt.Sprintf("%d × %d = %d", a, b, ans)}})
			},
		},
		{
			Code: "g2_missing_factor", Grade: 2, SkillCode: "num-missing-factor-g2",
			SkillName: LocaleText{EN: "Missing Factor in Multiplication", ID: "Mencari Faktor Perkalian"},
			TopicCode: "g2-mul-div", CurriculumCode: "CHALLENGING_MATHS",
			Curricula: []string{"CHALLENGING_MATHS", "SINGAPORE_MOE"}, Category: "CHALLENGING",
			Difficulty: 3, InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				factors := []int{2, 3, 4, 5, 10}
				a := factors[rng.Intn(len(factors))]
				m := 2 + rng.Intn(8)
				prod := a * m
				stem := LocaleText{
					EN: fmt.Sprintf("Find the missing number: %d × ? = %d", a, prod),
					ID: fmt.Sprintf("Temukan bilangan yang hilang: %d × ? = %d", a, prod),
				}.For(locale)
				return buildSingleNumeric("g2_missing_factor", seed, 2, "num-missing-factor-g2",
					LocaleText{EN: "Missing Factor in Multiplication", ID: "Mencari Faktor Perkalian"}, "CHALLENGING_MATHS", 3, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", m), "",
					[]string{LocaleText{EN: "Use division to find the missing factor.", ID: "Gunakan pembagian untuk mencari angka yang hilang."}.For(locale)}, nil,
					[]SolutionStep{{Text: fmt.Sprintf("%d ÷ %d = %d", prod, a, m)}})
			},
		},
		{
			Code: "g2_div_by_2_5_10", Grade: 2, SkillCode: "num-div-2-5-10",
			SkillName: LocaleText{EN: "Division Facts (2, 5, 10)", ID: "Pembagian 2, 5, dan 10"},
			TopicCode: "g2-mul-div", CurriculumCode: "KURIKULUM_MERDEKA",
			Curricula: []string{"KURIKULUM_MERDEKA", "SINGAPORE_MOE", "CAMBRIDGE_0096"}, Category: "CORE",
			Difficulty: 2, InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				divs := []int{2, 5, 10}
				d := divs[rng.Intn(len(divs))]
				q := 2 + rng.Intn(9)
				n := d * q
				stem := LocaleText{
					EN: fmt.Sprintf("Calculate %d ÷ %d = ?", n, d),
					ID: fmt.Sprintf("Hitung %d ÷ %d = ?", n, d),
				}.For(locale)
				return buildSingleNumeric("g2_div_by_2_5_10", seed, 2, "num-div-2-5-10",
					LocaleText{EN: "Division Facts (2, 5, 10)", ID: "Pembagian 2, 5, dan 10"}, "KURIKULUM_MERDEKA", 2, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", q), "",
					[]string{LocaleText{EN: fmt.Sprintf("Ask yourself: %d × ? = %d.", d, n), ID: fmt.Sprintf("Pikirkan: %d × ? = %d.", d, n)}.For(locale)}, nil,
					[]SolutionStep{{Text: fmt.Sprintf("%d ÷ %d = %d", n, d, q)}})
			},
		},
		{
			Code: "g2_mul_word_problem", Grade: 2, SkillCode: "wp-mul-groups-g2",
			SkillName: LocaleText{EN: "Multiplication Word Problems", ID: "Soal Cerita Perkalian"},
			TopicCode: "g2-mul-div", CurriculumCode: "EXPLORER_SERIES",
			Curricula: []string{"EXPLORER_SERIES", "SINGAPORE_MOE", "KURIKULUM_MERDEKA"}, Category: "WORD_PROBLEM",
			Difficulty: 2, InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				name := pickName(rng)
				packs := 3 + rng.Intn(5)
				each := 4 + rng.Intn(2) // 4 or 5
				ans := packs * each
				stem := LocaleText{
					EN: fmt.Sprintf("%s buys %d packs of star stickers. Each pack has %d stickers. How many stickers does %s have in all?", name, packs, each, name),
					ID: fmt.Sprintf("%s membeli %d bungkus stiker bintang. Setiap bungkus berisi %d stiker. Berapa stiker yang dimiliki %s seluruhnya?", name, packs, each, name),
				}.For(locale)
				return buildSingleNumeric("g2_mul_word_problem", seed, 2, "wp-mul-groups-g2",
					LocaleText{EN: "Multiplication Word Problems", ID: "Soal Cerita Perkalian"}, "EXPLORER_SERIES", 2, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", ans), LocaleText{EN: "stickers", ID: "stiker"}.For(locale),
					[]string{LocaleText{EN: "Multiply the number of packs by stickers per pack.", ID: "Kalikan banyak bungkus dengan isi tiap bungkus."}.For(locale)}, nil,
					[]SolutionStep{{Text: fmt.Sprintf("%d × %d = %d", packs, each, ans)}})
			},
		},
		{
			Code: "g2_fraction_shaded", Grade: 2, SkillCode: "frac-read-shaded",
			SkillName: LocaleText{EN: "Read Shaded Fraction Bars", ID: "Membaca Pecahan pada Gambar"},
			TopicCode: "g2-fractions", CurriculumCode: "SINGAPORE_MOE",
			Curricula: []string{"SINGAPORE_MOE", "CAMBRIDGE_0096", "KURIKULUM_MERDEKA"}, Category: "CORE",
			Difficulty: 2, InputType: InputFraction,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				den := 4 + rng.Intn(5)
				num := 1 + rng.Intn(den-1)
				g := gcd(num, den)
				sNum, sDen := num/g, den/g
				diag := &DiagramSpec{Type: "fraction_bar", Params: map[string]any{"numerator": num, "denominator": den}}
				stem := LocaleText{
					EN: "What fraction of the bar is shaded? (simplest form)",
					ID: "Berapa pecahan bagian yang diarsir pada batang berikut? (paling sederhana)",
				}.For(locale)
				return AttachStagedHints(buildFractionWithDiagram("g2_fraction_shaded", seed, 2, "frac-read-shaded",
					LocaleText{EN: "Read Shaded Fraction Bars", ID: "Membaca Pecahan pada Gambar"}, "SINGAPORE_MOE", 2, locale, stem, sNum, sDen,
					[]string{LocaleText{EN: "Top = shaded parts; Bottom = total equal parts.", ID: "Pembilang = bagian diarsir; Penyebut = total bagian sama besar."}.For(locale)},
					diag,
					[]SolutionStep{{Text: simplifiedText(num, den)}}),
					StagedHintSpec{Kind: "frac_read_shaded", N1: num, D1: den})
			},
		},
		{
			Code: "g2_add_like_fractions", Grade: 2, SkillCode: "frac-add-like-g2",
			SkillName: LocaleText{EN: "Add Like Fractions", ID: "Penjumlahan Pecahan Berpenyebut Sama"},
			TopicCode: "g2-fractions", CurriculumCode: "SINGAPORE_MOE",
			Curricula: []string{"SINGAPORE_MOE", "KURIKULUM_MERDEKA"}, Category: "CORE",
			Difficulty: 2, InputType: InputFraction,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				den := 5 + rng.Intn(5)
				a := 1 + rng.Intn(den/2)
				b := 1 + rng.Intn(den-a-1)
				if b < 1 {
					b = 1
				}
				ans := a + b
				g := gcd(ans, den)
				sNum, sDen := ans/g, den/g
				stem := LocaleText{
					EN: fmt.Sprintf("Add the fractions: %d/%d + %d/%d = ? (simplest form)", a, den, b, den),
					ID: fmt.Sprintf("Jumlahkan pecahan: %d/%d + %d/%d = ? (paling sederhana)", a, den, b, den),
				}.For(locale)
				return AttachStagedHints(buildFraction("g2_add_like_fractions", seed, 2, "frac-add-like-g2",
					LocaleText{EN: "Add Like Fractions", ID: "Penjumlahan Pecahan Berpenyebut Sama"}, "SINGAPORE_MOE", 2, locale, stem, sNum, sDen,
					[]string{LocaleText{EN: "Keep the denominator and add the numerators, then simplify.", ID: "Penyebut tetap, jumlahkan pembilangnya, lalu sederhanakan."}.For(locale)},
					[]SolutionStep{{Text: fmt.Sprintf("(%d + %d) / %d = %s", a, b, den, simplifiedText(ans, den))}}),
					StagedHintSpec{Kind: "frac_add_like", N1: a, D1: den, N2: b, D2: den})
			},
		},
		{
			Code: "g2_sub_like_fractions", Grade: 2, SkillCode: "frac-sub-like-g2",
			SkillName: LocaleText{EN: "Subtract Like Fractions", ID: "Pengurangan Pecahan Berpenyebut Sama"},
			TopicCode: "g2-fractions", CurriculumCode: "CAMBRIDGE_0096",
			Curricula: []string{"CAMBRIDGE_0096", "SINGAPORE_MOE", "KURIKULUM_MERDEKA"}, Category: "CORE",
			Difficulty: 2, InputType: InputFraction,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				den := 6 + rng.Intn(4)
				a := 4 + rng.Intn(den-4)
				b := 1 + rng.Intn(a-1)
				ans := a - b
				g := gcd(ans, den)
				sNum, sDen := ans/g, den/g
				stem := LocaleText{
					EN: fmt.Sprintf("Subtract the fractions: %d/%d − %d/%d = ? (simplest form)", a, den, b, den),
					ID: fmt.Sprintf("Kurangkan pecahan: %d/%d − %d/%d = ? (paling sederhana)", a, den, b, den),
				}.For(locale)
				return AttachStagedHints(buildFraction("g2_sub_like_fractions", seed, 2, "frac-sub-like-g2",
					LocaleText{EN: "Subtract Like Fractions", ID: "Pengurangan Pecahan Berpenyebut Sama"}, "CAMBRIDGE_0096", 2, locale, stem, sNum, sDen,
					[]string{LocaleText{EN: "Keep the denominator and subtract the numerators, then simplify.", ID: "Penyebut tetap, kurangkan pembilangnya, lalu sederhanakan."}.For(locale)},
					[]SolutionStep{{Text: fmt.Sprintf("(%d − %d) / %d = %s", a, b, den, simplifiedText(ans, den))}}),
					StagedHintSpec{Kind: "frac_sub_like", N1: a, D1: den, N2: b, D2: den})
			},
		},
		{
			Code: "g2_mass_compare_kg", Grade: 2, SkillCode: "measure-mass-kg-g2",
			SkillName: LocaleText{EN: "Mass in Kilograms", ID: "Massa dalam Kilogram"},
			TopicCode: "g2-measurement-time-money", CurriculumCode: "KURIKULUM_MERDEKA",
			Curricula: []string{"KURIKULUM_MERDEKA", "SINGAPORE_MOE"}, Category: "CORE",
			Difficulty: 2, InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				a := 12 + rng.Intn(20)
				b := 5 + rng.Intn(10)
				total := a + b
				stem := LocaleText{
					EN: fmt.Sprintf("Moon crate A has mass %d kg. Moon crate B is %d kg heavier than crate A. What is the mass of crate B?", a, b),
					ID: fmt.Sprintf("Peti bulan A bermassa %d kg. Peti bulan B %d kg lebih berat dari peti A. Berapa massa peti B?", a, b),
				}.For(locale)
				return AttachStagedHints(buildSingleNumeric("g2_mass_compare_kg", seed, 2, "measure-mass-kg-g2",
					LocaleText{EN: "Mass in Kilograms", ID: "Massa dalam Kilogram"}, "KURIKULUM_MERDEKA", 2, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", total), "kg",
					[]string{LocaleText{EN: "Add the extra mass to crate A.", ID: "Tambahkan selisih berat ke massa peti A."}.For(locale)}, nil,
					[]SolutionStep{{Text: fmt.Sprintf("%d + %d = %d kg", a, b, total)}}),
					StagedHintSpec{Kind: "add", A: a, B: b})
			},
		},
		{
			Code: "g2_volume_litres", Grade: 2, SkillCode: "measure-volume-litres",
			SkillName: LocaleText{EN: "Volume in Litres", ID: "Volume dalam Liter"},
			TopicCode: "g2-measurement-time-money", CurriculumCode: "SINGAPORE_MOE",
			Curricula: []string{"SINGAPORE_MOE", "KURIKULUM_MERDEKA", "CAMBRIDGE_0096"}, Category: "CORE",
			Difficulty: 2, InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				tank := 25 + rng.Intn(30)
				used := 8 + rng.Intn(14)
				left := tank - used
				stem := LocaleText{
					EN: fmt.Sprintf("A rover water tank holds %d litres of water. After a trip, %d litres are used. How many litres remain?", tank, used),
					ID: fmt.Sprintf("Tangki air rover berisi %d liter air. Setelah perjalanan, %d liter digunakan. Berapa liter yang tersisa?", tank, used),
				}.For(locale)
				return buildSingleNumeric("g2_volume_litres", seed, 2, "measure-volume-litres",
					LocaleText{EN: "Volume in Litres", ID: "Volume dalam Liter"}, "SINGAPORE_MOE", 2, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", left), "L",
					[]string{LocaleText{EN: "Subtract the litres used from the starting volume.", ID: "Kurangi volume awal dengan air yang terpakai."}.For(locale)}, nil,
					[]SolutionStep{{Text: fmt.Sprintf("%d − %d = %d L", tank, used, left)}})
			},
		},
		{
			Code: "g2_clock_five_min", Grade: 2, SkillCode: "measure-clock-5min",
			SkillName: LocaleText{EN: "Read Clocks to 5 Minutes", ID: "Membaca Jam per 5 Menit"},
			TopicCode: "g2-measurement-time-money", CurriculumCode: "SINGAPORE_MOE",
			Curricula: []string{"SINGAPORE_MOE", "CAMBRIDGE_0096", "KURIKULUM_MERDEKA"}, Category: "CORE",
			Difficulty: 2, InputType: InputMCQ,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				hr := 1 + rng.Intn(12)
				min := (1 + rng.Intn(11)) * 5
				fmtT := func(h, m int) string { return fmt.Sprintf("%d:%02d", h, m) }
				alt1 := (min + 10) % 60
				alt2 := (min + 25) % 60
				alt3 := (min + 40) % 60
				opts := []MCQOption{
					{Key: "A", Label: fmtT(hr, alt1)},
					{Key: "B", Label: fmtT(hr, min)},
					{Key: "C", Label: fmtT(hr, alt2)},
					{Key: "D", Label: fmtT(hr, alt3)},
				}
				diag := &DiagramSpec{Type: "clock", Params: map[string]any{"hour": hr, "minute": min}}
				stem := LocaleText{
					EN: "What exact time does this clock show?",
					ID: "Pukul berapakah yang ditunjukkan jam berikut?",
				}.For(locale)
				return buildMCQWithDiagram("g2_clock_five_min", seed, 2, "measure-clock-5min",
					LocaleText{EN: "Read Clocks to 5 Minutes", ID: "Membaca Jam per 5 Menit"}, "SINGAPORE_MOE", 2, "", LocaleText{},
					locale, stem, opts, "B",
					[]string{LocaleText{EN: "Multiply the number pointed by the minute hand by 5.", ID: "Kalikan angka yang ditunjuk jarum menit dengan 5."}.For(locale)},
					diag,
					[]SolutionStep{{Text: fmtT(hr, min)}})
			},
		},
		{
			Code: "g2_money_change", Grade: 2, SkillCode: "measure-money-change",
			SkillName: LocaleText{EN: "Making Change with Money", ID: "Menghitung Uang Kembalian"},
			TopicCode: "g2-measurement-time-money", CurriculumCode: "EXPLORER_SERIES",
			Curricula: []string{"EXPLORER_SERIES", "KURIKULUM_MERDEKA", "SINGAPORE_MOE"}, Category: "EXPLORER",
			Difficulty: 3, InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				paid := 50
				cost := 14 + rng.Intn(28)
				change := paid - cost
				stem := LocaleText{
					EN: fmt.Sprintf("A galaxy notebook costs %d Astro Coins. Maya pays with %d Astro Coins. How much change should she receive?", cost, paid),
					ID: fmt.Sprintf("Buku catatan galaksi berharga %d Koin Astro. Maya membayar %d Koin Astro. Berapa koin kembaliannya?", cost, paid),
				}.For(locale)
				return buildSingleNumeric("g2_money_change", seed, 2, "measure-money-change",
					LocaleText{EN: "Making Change with Money", ID: "Menghitung Uang Kembalian"}, "EXPLORER_SERIES", 3, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", change), LocaleText{EN: "coins", ID: "koin"}.For(locale),
					[]string{LocaleText{EN: "Subtract the item cost from the amount paid.", ID: "Kurangi uang yang dibayar dengan harga barang."}.For(locale)}, nil,
					[]SolutionStep{{Text: fmt.Sprintf("%d − %d = %d", paid, cost, change)}})
			},
		},
		{
			Code: "g2_3d_shapes_faces", Grade: 2, SkillCode: "geo-3d-shapes-faces",
			SkillName: LocaleText{EN: "3D Shapes & Flat Faces", ID: "Bangun Ruang & Sisi Datar"},
			TopicCode: "g2-shapes-graphs", CurriculumCode: "CAMBRIDGE_0096",
			Curricula: []string{"CAMBRIDGE_0096", "KURIKULUM_MERDEKA", "SINGAPORE_MOE"}, Category: "CORE",
			Difficulty: 2, InputType: InputMCQ, Version: 3,
			LegacyGenerate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				shapes := []struct {
					code   string
					prompt LocaleText
					faces  string
				}{
					{"cube", LocaleText{EN: "How many flat square faces does a cube have?", ID: "Berapa banyak sisi datar berbentuk persegi pada kubus?"}, "6"},
					{"cuboid", LocaleText{EN: "How many flat rectangular faces does a cuboid have?", ID: "Berapa banyak sisi datar berbentuk persegi panjang pada balok?"}, "6"},
				}
				pick := shapes[rng.Intn(len(shapes))]
				opts := []MCQOption{
					{Key: "A", Label: "4"},
					{Key: "B", Label: "5"},
					{Key: "C", Label: pick.faces},
					{Key: "D", Label: "8"},
				}
				diag := &DiagramSpec{Type: "shape_figure", Params: map[string]any{"shape": pick.code}}
				return buildMCQWithDiagram("g2_3d_shapes_faces", seed, 2, "geo-3d-shapes-faces",
					LocaleText{EN: "3D Shapes & Flat Faces", ID: "Bangun Ruang & Sisi Datar"}, "CAMBRIDGE_0096", 2, "", LocaleText{},
					locale, pick.prompt.For(locale), opts, "C",
					[]string{LocaleText{EN: "Count top, bottom, front, back, left, and right.", ID: "Hitung sisi atas, bawah, depan, belakang, kiri, dan kanan."}.For(locale)},
					diag,
					[]SolutionStep{{Text: LocaleText{EN: "A box-like 3D solid has 6 flat faces.", ID: "Kubus dan balok memiliki 6 sisi datar."}.For(locale)}})
			},
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				type solidQ struct {
					diagShape string
					prompt    LocaleText
					opts      [4]string
					ansKey    string
					hint      LocaleText
					step      LocaleText
				}
				items := []solidQ{
					{"cube", LocaleText{EN: "How many flat square faces does a cube have?", ID: "Berapa banyak sisi datar berbentuk persegi pada kubus?"}, [4]string{"4", "5", "6", "8"}, "C",
						LocaleText{EN: "Imagine holding a cube-shaped box and counting every flat square side around it.", ID: "Bayangkan memegang kotak berbentuk kubus dan hitung semua sisi datar berbentuk persegi di sekelilingnya."},
						LocaleText{EN: "A cube has 6 flat square faces.", ID: "Kubus memiliki 6 sisi datar berbentuk persegi."}},
					{"cube", LocaleText{EN: "How many corners (vertices) does a cube have?", ID: "Berapa banyak titik sudut pada kubus?"}, [4]string{"6", "8", "10", "12"}, "B",
						LocaleText{EN: "Count the corners around the top face and around the bottom face.", ID: "Hitung semua titik sudut pada bagian atas dan bagian bawah kubus."},
						LocaleText{EN: "A cube has 8 corners (vertices).", ID: "Kubus memiliki 8 titik sudut."}},
					{"cube", LocaleText{EN: "How many straight edges does a cube have?", ID: "Berapa banyak rusuk lurus pada kubus?"}, [4]string{"6", "8", "10", "12"}, "D",
						LocaleText{EN: "Count the straight edges on the top face, the bottom face, and connecting them.", ID: "Hitung rusuk lurus di bagian atas, bagian bawah, dan rusuk tegak yang menghubungkannya."},
						LocaleText{EN: "A cube has 12 straight edges.", ID: "Kubus memiliki 12 rusuk lurus."}},
					{"cuboid", LocaleText{EN: "How many flat rectangular faces does a cuboid have?", ID: "Berapa banyak sisi datar berbentuk persegi panjang pada balok?"}, [4]string{"4", "5", "6", "8"}, "C",
						LocaleText{EN: "Picture a cereal box and count every flat outer face.", ID: "Bayangkan sebuah kotak kardus dan hitung seluruh sisi datar di luarnya."},
						LocaleText{EN: "A cuboid has 6 flat faces.", ID: "Balok memiliki 6 sisi datar."}},
					{"cuboid", LocaleText{EN: "How many corners (vertices) does a cuboid have?", ID: "Berapa banyak titik sudut pada balok?"}, [4]string{"4", "6", "8", "12"}, "C",
						LocaleText{EN: "Look at the top corners and the bottom corners of a box.", ID: "Hitung sudut bagian atas dan bagian bawah sebuah kotak."},
						LocaleText{EN: "A cuboid has 8 corners (vertices).", ID: "Balok memiliki 8 titik sudut."}},
					{"cuboid", LocaleText{EN: "How many straight edges does a cuboid have?", ID: "Berapa banyak rusuk lurus pada balok?"}, [4]string{"6", "8", "10", "12"}, "D",
						LocaleText{EN: "Count the edges along the length, width, and height.", ID: "Hitung rusuk sepanjang panjang, lebar, dan tinggi balok."},
						LocaleText{EN: "A cuboid has 12 straight edges.", ID: "Balok memiliki 12 rusuk lurus."}},
					{"", LocaleText{EN: "How many flat circular faces does a cylinder have?", ID: "Berapa banyak sisi datar berbentuk lingkaran pada tabung?"}, [4]string{"0", "1", "2", "3"}, "C",
						LocaleText{EN: "Picture a soup can and check its flat ends.", ID: "Bayangkan kaleng susu dan periksa bagian ujungnya yang datar."},
						LocaleText{EN: "A cylinder has 2 flat circular faces.", ID: "Tabung memiliki 2 sisi datar berbentuk lingkaran."}},
					{"", LocaleText{EN: "How many curved surfaces does a cylinder have?", ID: "Berapa banyak sisi lengkung pada tabung?"}, [4]string{"0", "1", "2", "3"}, "B",
						LocaleText{EN: "Think of the round wall wrapping around a can.", ID: "Bayangkan bagian samping melingkar yang menyelimuti kaleng."},
						LocaleText{EN: "A cylinder has 1 curved surface.", ID: "Tabung memiliki 1 sisi lengkung."}},
					{"", LocaleText{EN: "How many flat circular faces does a cone have?", ID: "Berapa banyak sisi datar berbentuk lingkaran pada kerucut?"}, [4]string{"0", "1", "2", "3"}, "B",
						LocaleText{EN: "Picture a party hat and check which part can rest flat on a table.", ID: "Bayangkan topi ulang tahun dan periksa bagian mana yang bisa diletakkan rata di meja."},
						LocaleText{EN: "A cone has 1 flat circular face.", ID: "Kerucut memiliki 1 sisi datar berbentuk lingkaran."}},
					{"", LocaleText{EN: "How many curved surfaces does a cone have?", ID: "Berapa banyak sisi lengkung pada kerucut?"}, [4]string{"0", "1", "2", "4"}, "B",
						LocaleText{EN: "The sloping side going up to the tip is curved.", ID: "Bagian selimut miring menuju puncak berbentuk melengkung."},
						LocaleText{EN: "A cone has 1 curved surface.", ID: "Kerucut memiliki 1 sisi lengkung."}},
					{"", LocaleText{EN: "How many flat faces does a sphere have?", ID: "Berapa banyak sisi datar pada bola?"}, [4]string{"0", "1", "2", "6"}, "A",
						LocaleText{EN: "Think of a soccer ball: can it rest flat on a table without rolling?", ID: "Bayangkan sebuah bola: apakah memiliki permukaan rata?"},
						LocaleText{EN: "A sphere has 0 flat faces.", ID: "Bola memiliki 0 sisi datar."}},
					{"", LocaleText{EN: "How many curved surfaces does a sphere have?", ID: "Berapa banyak sisi lengkung pada bola?"}, [4]string{"0", "1", "2", "3"}, "B",
						LocaleText{EN: "Think of a soccer ball: how many smooth curved surfaces cover its outside?", ID: "Bayangkan sebuah bola sepak: berapa banyak permukaan lengkung mulus yang menyelimuti bagian luarnya?"},
						LocaleText{EN: "A sphere has 1 curved surface.", ID: "Bola memiliki 1 sisi lengkung."}},
					{"", LocaleText{EN: "How many flat faces does a square pyramid have in total?", ID: "Berapa jumlah seluruh sisi datar pada limas segi empat?"}, [4]string{"3", "4", "5", "6"}, "C",
						LocaleText{EN: "Count the square base together with all triangular faces rising to the tip.", ID: "Hitung alas persegi bersama seluruh sisi segitiga yang naik ke puncak."},
						LocaleText{EN: "A square pyramid has 5 flat faces (1 square + 4 triangles).", ID: "Limas segi empat memiliki 5 sisi datar (1 persegi + 4 segitiga)."}},
					{"", LocaleText{EN: "How many triangular faces does a square pyramid have?", ID: "Berapa banyak sisi segitiga pada limas segi empat?"}, [4]string{"2", "3", "4", "5"}, "C",
						LocaleText{EN: "Match each edge of the square base to a triangular side rising to the tip.", ID: "Cocokkan setiap tepi alas persegi dengan sisi segitiga yang naik ke puncak."},
						LocaleText{EN: "A square pyramid has 4 triangular faces.", ID: "Limas segi empat memiliki 4 sisi segitiga."}},
					{"", LocaleText{EN: "How many flat faces does a triangular prism have in total?", ID: "Berapa jumlah seluruh sisi datar pada prisma segitiga?"}, [4]string{"3", "4", "5", "6"}, "C",
						LocaleText{EN: "Count the triangular ends together with the rectangular side faces joining them.", ID: "Hitung sisi segitiga di kedua ujung bersama sisi persegi panjang di sampingnya."},
						LocaleText{EN: "A triangular prism has 5 flat faces (2 triangles + 3 rectangles).", ID: "Prisma segitiga memiliki 5 sisi datar (2 segitiga + 3 persegi panjang)."}},
					{"", LocaleText{EN: "How many flat triangular faces does a triangular pyramid have?", ID: "Berapa banyak sisi datar segitiga pada limas segitiga?"}, [4]string{"2", "3", "4", "5"}, "C",
						LocaleText{EN: "Count the triangular base together with all triangular faces meeting at the top point.", ID: "Hitung alas segitiga bersama seluruh sisi segitiga yang bertemu di titik puncak."},
						LocaleText{EN: "A triangular pyramid has 4 flat triangular faces.", ID: "Limas segitiga memiliki 4 sisi datar berbentuk segitiga."}},
				}
				pick := items[rng.Intn(len(items))]
				opts := []MCQOption{
					{Key: "A", Label: pick.opts[0]},
					{Key: "B", Label: pick.opts[1]},
					{Key: "C", Label: pick.opts[2]},
					{Key: "D", Label: pick.opts[3]},
				}
				var diag *DiagramSpec
				if pick.diagShape != "" {
					diag = &DiagramSpec{Type: "shape_figure", Params: map[string]any{"shape": pick.diagShape}}
				}
				return buildMCQWithDiagram("g2_3d_shapes_faces", seed, 2, "geo-3d-shapes-faces",
					LocaleText{EN: "3D Shapes & Flat Faces", ID: "Bangun Ruang & Sisi Datar"}, "CAMBRIDGE_0096", 2, "", LocaleText{},
					locale, pick.prompt.For(locale), opts, pick.ansKey,
					[]string{pick.hint.For(locale)},
					diag,
					[]SolutionStep{{Text: pick.step.For(locale)}})
			},
		},
		{
			Code: "g2_scaled_pictograph", Grade: 2, SkillCode: "data-pictograph-scaled",
			SkillName: LocaleText{EN: "Scaled Picture Graphs", ID: "Grafik Gambar Berskala"},
			TopicCode: "g2-shapes-graphs", CurriculumCode: "SINGAPORE_MOE",
			Curricula: []string{"SINGAPORE_MOE", "KURIKULUM_MERDEKA"}, Category: "CORE",
			Difficulty: 3, InputType: InputSingleNumeric, Version: 2,
			LegacyGenerate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				scale := 2 + rng.Intn(2)*3 // 2 or 5
				r1 := 2 + rng.Intn(4)
				r2 := 2 + rng.Intn(4)
				rows := []map[string]any{
					{"label": LocaleText{EN: "Mon", ID: "Sen"}.For(locale), "count": r1},
					{"label": LocaleText{EN: "Tue", ID: "Sel"}.For(locale), "count": r2},
				}
				total := (r1 + r2) * scale
				diag := &DiagramSpec{Type: "pictograph", Params: map[string]any{"rows": rows, "scale": scale, "unit": "★"}}
				stem := LocaleText{
					EN: fmt.Sprintf("Each ★ represents %d stars collected. How many stars were collected on Monday and Tuesday combined?", scale),
					ID: fmt.Sprintf("Setiap ★ mewakili %d bintang. Berapa jumlah bintang yang terkumpul pada Senin dan Selasa?", scale),
				}.For(locale)
				return buildSingleNumeric("g2_scaled_pictograph", seed, 2, "data-pictograph-scaled",
					LocaleText{EN: "Scaled Picture Graphs", ID: "Grafik Gambar Berskala"}, "SINGAPORE_MOE", 3, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", total), LocaleText{EN: "stars", ID: "bintang"}.For(locale),
					[]string{LocaleText{EN: fmt.Sprintf("Count total symbols first, then multiply by %d.", scale), ID: fmt.Sprintf("Hitung total simbol dulu, lalu kalikan %d.", scale)}.For(locale)},
					diag,
					[]SolutionStep{{Text: fmt.Sprintf("(%d + %d) × %d = %d", r1, r2, scale, total)}})
			},
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				ctx := g2PictographContexts[rng.Intn(len(g2PictographContexts))]
				scale := g2PictographScales[rng.Intn(len(g2PictographScales))]
				perm := rng.Perm(len(g2PictographDayLabels))
				label1 := g2PictographDayLabels[perm[0]]
				label2 := g2PictographDayLabels[perm[1]]
				r1 := 2 + rng.Intn(4)
				r2 := 2 + rng.Intn(4)
				total := (r1 + r2) * scale
				rows := []map[string]any{
					{"label": label1.For(locale), "count": r1},
					{"label": label2.For(locale), "count": r2},
				}
				diag := g2PictographDiagram(locale, rows, scale, ctx.icon)
				stem := LocaleText{
					EN: fmt.Sprintf("Each %s represents %d %s. The %s row shows %d %s and the %s row shows %d %s. How many %s were collected on %s and %s combined?", ctx.icon, scale, ctx.en, label1.EN, r1, ctx.icon, label2.EN, r2, ctx.icon, ctx.en, label1.EN, label2.EN),
					ID: fmt.Sprintf("Setiap %s mewakili %d %s. Baris %s menunjukkan %d %s dan baris %s menunjukkan %d %s. Berapa %s yang terkumpul pada %s dan %s?", ctx.icon, scale, ctx.id, label1.ID, r1, ctx.icon, label2.ID, r2, ctx.icon, ctx.id, label1.ID, label2.ID),
				}.For(locale)
				return buildSingleNumeric("g2_scaled_pictograph", seed, 2, "data-pictograph-scaled",
					LocaleText{EN: "Scaled Picture Graphs", ID: "Grafik Gambar Berskala"}, "SINGAPORE_MOE", 3, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", total), LocaleText{EN: ctx.en, ID: ctx.id}.For(locale),
					[]string{LocaleText{EN: fmt.Sprintf("Count the total symbols first, then multiply by %d.", scale), ID: fmt.Sprintf("Hitung total simbol dulu, lalu kalikan %d.", scale)}.For(locale)},
					diag,
					[]SolutionStep{{Text: fmt.Sprintf("(%d + %d) × %d = %d", r1, r2, scale, total)}})
			},
		},
		{
			Code: "g2_scaled_pictograph_key", Grade: 2, SkillCode: "data-pictograph-scaled-key",
			SkillName: LocaleText{EN: "Decode a Symbol Key", ID: "Membaca Kunci Simbol"},
			TopicCode: "g2-shapes-graphs", CurriculumCode: "SINGAPORE_MOE",
			Curricula: []string{"SINGAPORE_MOE", "KURIKULUM_MERDEKA"}, Category: "CORE",
			Difficulty: 2, InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				ctx := g2PictographContexts[rng.Intn(len(g2PictographContexts))]
				scale := g2PictographScales[rng.Intn(len(g2PictographScales))]
				label := g2PictographDayLabels[rng.Intn(len(g2PictographDayLabels))]
				icons := 2 + rng.Intn(5)
				answer := icons * scale
				rows := []map[string]any{{"label": label.For(locale), "count": icons}}
				diag := g2PictographDiagram(locale, rows, scale, ctx.icon)
				stem := LocaleText{
					EN: fmt.Sprintf("Each %s represents %d %s. The %s row shows %d %s. How many %s does the %s row represent?", ctx.icon, scale, ctx.en, label.EN, icons, ctx.icon, ctx.en, label.EN),
					ID: fmt.Sprintf("Setiap %s mewakili %d %s. Baris %s menunjukkan %d %s. Berapa %s yang diwakili baris %s?", ctx.icon, scale, ctx.id, label.ID, icons, ctx.icon, ctx.id, label.ID),
				}.For(locale)
				return buildSingleNumeric("g2_scaled_pictograph_key", seed, 2, "data-pictograph-scaled-key",
					LocaleText{EN: "Decode a Symbol Key", ID: "Membaca Kunci Simbol"}, "SINGAPORE_MOE", 2, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", answer), LocaleText{EN: ctx.en, ID: ctx.id}.For(locale),
					[]string{LocaleText{EN: "Multiply the number of symbols by the value of one symbol.", ID: "Kalikan banyak simbol dengan nilai satu simbol."}.For(locale)},
					diag,
					[]SolutionStep{{Text: fmt.Sprintf("%d × %d = %d", icons, scale, answer)}})
			},
		},
		{
			Code: "g2_scaled_pictograph_compare", Grade: 2, SkillCode: "data-pictograph-scaled-compare",
			SkillName: LocaleText{EN: "Compare Scaled Picture Graph Rows", ID: "Membandingkan Baris Grafik Gambar Berskala"},
			TopicCode: "g2-shapes-graphs", CurriculumCode: "SINGAPORE_MOE",
			Curricula: []string{"SINGAPORE_MOE", "KURIKULUM_MERDEKA"}, Category: "CORE",
			Difficulty: 3, InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				ctx := g2PictographContexts[rng.Intn(len(g2PictographContexts))]
				perm := rng.Perm(len(g2PictographDayLabels))
				label1 := g2PictographDayLabels[perm[0]]
				label2 := g2PictographDayLabels[perm[1]]
				scale := g2PictographScales[rng.Intn(len(g2PictographScales))]
				r1, r2 := 5, 3
				answer := 2 * scale
				for attempt := 0; attempt < 100; attempt++ {
					cand1 := 2 + rng.Intn(5)
					cand2 := 2 + rng.Intn(5)
					if cand1 == cand2 {
						continue
					}
					diff := cand1 - cand2
					if diff < 0 {
						diff = -diff
					}
					candAns := diff * scale
					if candAns != cand1 && candAns != cand2 {
						r1, r2, answer = cand1, cand2, candAns
						break
					}
				}
				largerLabel, smallerLabel := label1, label2
				largerCount, smallerCount := r1, r2
				if r2 > r1 {
					largerLabel, smallerLabel = label2, label1
					largerCount, smallerCount = r2, r1
				}
				rows := []map[string]any{
					{"label": label1.For(locale), "count": r1},
					{"label": label2.For(locale), "count": r2},
				}
				diag := g2PictographDiagram(locale, rows, scale, ctx.icon)
				stem := LocaleText{
					EN: fmt.Sprintf("Each %s represents %d %s. The %s row shows %d %s and the %s row shows %d %s. How many more %s are in the %s row than in the %s row?", ctx.icon, scale, ctx.en, label1.EN, r1, ctx.icon, label2.EN, r2, ctx.icon, ctx.en, largerLabel.EN, smallerLabel.EN),
					ID: fmt.Sprintf("Setiap %s mewakili %d %s. Baris %s menunjukkan %d %s dan baris %s menunjukkan %d %s. Berapa lebih banyak %s pada baris %s daripada baris %s?", ctx.icon, scale, ctx.id, label1.ID, r1, ctx.icon, label2.ID, r2, ctx.icon, ctx.id, largerLabel.ID, smallerLabel.ID),
				}.For(locale)
				return buildSingleNumeric("g2_scaled_pictograph_compare", seed, 2, "data-pictograph-scaled-compare",
					LocaleText{EN: "Compare Scaled Picture Graph Rows", ID: "Membandingkan Baris Grafik Gambar Berskala"}, "SINGAPORE_MOE", 3, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", answer), LocaleText{EN: ctx.en, ID: ctx.id}.For(locale),
					[]string{LocaleText{EN: "Subtract the smaller number of symbols from the larger number of symbols, then multiply by the value of one symbol.", ID: "Kurangi banyak simbol yang lebih kecil dari yang lebih besar, lalu kalikan dengan nilai satu simbol."}.For(locale)},
					diag,
					[]SolutionStep{{Text: fmt.Sprintf("(%d − %d) × %d = %d", largerCount, smallerCount, scale, answer)}})
			},
		},
		{
			Code: "g2_scaled_pictograph_missing", Grade: 2, SkillCode: "data-pictograph-scaled-missing",
			SkillName: LocaleText{EN: "Missing Symbol Count on Picture Graphs", ID: "Jumlah Simbol yang Hilang pada Grafik Gambar"},
			TopicCode: "g2-shapes-graphs", CurriculumCode: "SINGAPORE_MOE",
			Curricula: []string{"SINGAPORE_MOE", "KURIKULUM_MERDEKA"}, Category: "CORE",
			Difficulty: 3, InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				ctx := g2PictographContexts[rng.Intn(len(g2PictographContexts))]
				perm := rng.Perm(len(g2PictographDayLabels))
				label1 := g2PictographDayLabels[perm[0]]
				label2 := g2PictographDayLabels[perm[1]]
				scale := g2PictographScales[rng.Intn(len(g2PictographScales))]
				known := 2 + rng.Intn(4)
				missing := 2 + rng.Intn(4)
				for missing == known || missing == scale {
					missing = 2 + rng.Intn(4)
				}
				total := (known + missing) * scale
				rows := []map[string]any{
					{"label": label1.For(locale), "count": known},
					{"label": label2.For(locale), "count": 0, "missing": true},
				}
				diag := g2PictographDiagram(locale, rows, scale, ctx.icon)
				stem := LocaleText{
					EN: fmt.Sprintf("Each %s represents %d %s. The two rows show %d %s altogether. The %s row shows %d %s. How many %s icons are in the %s row?", ctx.icon, scale, ctx.en, total, ctx.en, label1.EN, known, ctx.icon, ctx.icon, label2.EN),
					ID: fmt.Sprintf("Setiap %s mewakili %d %s. Kedua baris menunjukkan %d %s seluruhnya. Baris %s menunjukkan %d %s. Berapa ikon %s pada baris %s?", ctx.icon, scale, ctx.id, total, ctx.id, label1.ID, known, ctx.icon, ctx.icon, label2.ID),
				}.For(locale)
				return buildSingleNumeric("g2_scaled_pictograph_missing", seed, 2, "data-pictograph-scaled-missing",
					LocaleText{EN: "Missing Symbol Count on Picture Graphs", ID: "Jumlah Simbol yang Hilang pada Grafik Gambar"}, "SINGAPORE_MOE", 3, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", missing), LocaleText{EN: "icons", ID: "ikon"}.For(locale),
					[]string{LocaleText{EN: fmt.Sprintf("Divide the total %s by %d to find the total symbols, then subtract the symbols shown in the %s row.", ctx.en, scale, label1.EN), ID: fmt.Sprintf("Bagi total %s dengan %d untuk mencari total simbol, lalu kurangi simbol pada baris %s.", ctx.id, scale, label1.ID)}.For(locale)},
					diag,
					[]SolutionStep{{Text: fmt.Sprintf("%d ÷ %d = %d; %d − %d = %d", total, scale, known+missing, known+missing, known, missing)}})
			},
		},
		{
			Code: "g2_hots_make_list", Grade: 2, SkillCode: "hots-make-list-g2",
			SkillName: LocaleText{EN: "Count Combinations (Make a List)", ID: "Menghitung Kombinasi (Membuat Daftar)"},
			TopicCode: "g2-shapes-graphs", CurriculumCode: "HOTS_WHEEL",
			Curricula: []string{"HOTS_WHEEL", "CHALLENGING_MATHS"}, Category: "HOTS", AgeBand: "6-9",
			Difficulty: 3, HeuristicCode: "MAKE_A_LIST", HeuristicName: LocaleText{EN: "Make a List", ID: "Membuat Daftar Teratur"},
			InputType: InputSingleNumeric, Version: 2,
			LegacyGenerate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				helmets := 2 + rng.Intn(3)
				suits := 2 + rng.Intn(3)
				ans := helmets * suits
				stem := LocaleText{
					EN: fmt.Sprintf("A pilot has %d helmets and %d space suits. How many different helmet-and-suit outfits can be made?", helmets, suits),
					ID: fmt.Sprintf("Seorang pilot memiliki %d helm dan %d baju antariksa. Berapa banyak kombinasi helm dan baju berbeda yang bisa dibuat?", helmets, suits),
				}.For(locale)
				return buildSingleNumeric("g2_hots_make_list", seed, 2, "hots-make-list-g2",
					LocaleText{EN: "Count Combinations (Make a List)", ID: "Menghitung Kombinasi (Membuat Daftar)"}, "HOTS_WHEEL", 3,
					"MAKE_A_LIST", LocaleText{EN: "Make a List", ID: "Membuat Daftar Teratur"},
					locale, stem, fmt.Sprintf("%d", ans), LocaleText{EN: "outfits", ID: "kombinasi"}.For(locale),
					[]string{LocaleText{EN: "Pair each helmet with every suit systematically.", ID: "Pasangkan setiap helm dengan semua baju secara teratur."}.For(locale)}, nil,
					[]SolutionStep{{Text: fmt.Sprintf("%d × %d = %d", helmets, suits, ans)}})
			},
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				a := 2 + rng.Intn(5) // 2..6
				b := 2 + rng.Intn(5) // 2..6
				ans := a * b
				contexts := []struct {
					en, id string
					hintEN string
					hintID string
					suffix LocaleText
				}{
					{
						en:     fmt.Sprintf("A pilot has %d helmets and %d space suits. How many different helmet-and-suit outfits can be made?", a, b),
						id:     fmt.Sprintf("Seorang pilot memiliki %d helm dan %d baju antariksa. Berapa banyak kombinasi helm dan baju berbeda yang bisa dibuat?", a, b),
						hintEN: "Pair each helmet with every suit systematically.",
						hintID: "Pasangkan setiap helm dengan semua baju secara teratur.",
						suffix: LocaleText{EN: "outfits", ID: "kombinasi"},
					},
					{
						en:     fmt.Sprintf("A space cafe offers %d drinks and %d snacks. How many different drink-and-snack pairs can you order?", a, b),
						id:     fmt.Sprintf("Kafe antariksa menawarkan %d minuman dan %d camilan. Berapa banyak pasangan minuman dan camilan berbeda yang bisa dipilih?", a, b),
						hintEN: "Pair each drink with every snack systematically.",
						hintID: "Pasangkan setiap minuman dengan semua camilan secara teratur.",
						suffix: LocaleText{EN: "pairs", ID: "pasangan"},
					},
					{
						en:     fmt.Sprintf("There are %d shirts and %d hats. How many different shirt-and-hat outfits can be made?", a, b),
						id:     fmt.Sprintf("Ada %d kemeja dan %d topi. Berapa banyak kombinasi kemeja dan topi berbeda yang bisa dibuat?", a, b),
						hintEN: "Pair each shirt with every hat systematically.",
						hintID: "Pasangkan setiap kemeja dengan semua topi secara teratur.",
						suffix: LocaleText{EN: "outfits", ID: "kombinasi"},
					},
				}
				ctx := contexts[rng.Intn(len(contexts))]
				return buildSingleNumeric("g2_hots_make_list", seed, 2, "hots-make-list-g2",
					LocaleText{EN: "Count Combinations (Make a List)", ID: "Menghitung Kombinasi (Membuat Daftar)"}, "HOTS_WHEEL", 3,
					"MAKE_A_LIST", LocaleText{EN: "Make a List", ID: "Membuat Daftar Teratur"},
					locale, LocaleText{EN: ctx.en, ID: ctx.id}.For(locale), fmt.Sprintf("%d", ans), ctx.suffix.For(locale),
					[]string{LocaleText{EN: ctx.hintEN, ID: ctx.hintID}.For(locale)}, nil,
					[]SolutionStep{{Text: fmt.Sprintf("%d × %d = %d", a, b, ans)}})
			},
		},
	}
}
