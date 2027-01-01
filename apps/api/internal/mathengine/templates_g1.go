package mathengine

import (
	"fmt"
	"math/rand"
	"strings"
)

type g1CountItem struct {
	icon       string
	enPlural   string
	enSingular string
	id         string
}

func (it g1CountItem) enCount(n int) string {
	if n == 1 {
		return fmt.Sprintf("1 %s", it.enSingular)
	}
	return fmt.Sprintf("%d %s", n, it.enPlural)
}

func (it g1CountItem) enThereIs(n int) string {
	if n == 1 {
		return fmt.Sprintf("There is 1 %s", it.enSingular)
	}
	return fmt.Sprintf("There are %d %s", n, it.enPlural)
}

func (it g1CountItem) idCount(n int) string {
	return fmt.Sprintf("%d %s", n, it.id)
}

var g1PictographCategoryList = []LocaleText{
	{EN: "Blue", ID: "Biru"},
	{EN: "Gold", ID: "Emas"},
	{EN: "Teal", ID: "Toska"},
	{EN: "Red", ID: "Merah"},
	{EN: "Green", ID: "Hijau"},
}

func g1PictographCategory(i int) LocaleText {
	return g1PictographCategoryList[i%len(g1PictographCategoryList)]
}

func g1PictographCategoriesFor(rng *rand.Rand, n int) []LocaleText {
	perm := rng.Perm(len(g1PictographCategoryList))
	out := make([]LocaleText, n)
	for i := 0; i < n; i++ {
		out[i] = g1PictographCategoryList[perm[i]]
	}
	return out
}

func grade1ExpandedTemplates() []TemplateMeta {
	numberWordsEN := []string{"zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"}
	numberWordsID := []string{"nol", "satu", "dua", "tiga", "empat", "lima", "enam", "tujuh", "delapan", "sembilan", "sepuluh"}
	iconKinds := []string{"star", "planet", "rocket", "gem", "cube"}
	items := []g1CountItem{
		{icon: "star", enPlural: "stars", enSingular: "star", id: "bintang"},
		{icon: "rocket", enPlural: "rockets", enSingular: "rocket", id: "roket"},
		{icon: "gem", enPlural: "gems", enSingular: "gem", id: "permata"},
		{icon: "planet", enPlural: "planets", enSingular: "planet", id: "planet"},
		{icon: "cube", enPlural: "cubes", enSingular: "cube", id: "kubus"},
	}

	return []TemplateMeta{
		{
			Code: "g1_count_objects_10", Grade: 1, SkillCode: "num-count-objects-10",
			SkillName: LocaleText{EN: "Count Objects up to 10", ID: "Menghitung Benda sampai 10"},
			TopicCode: "g1-numbers-10", CurriculumCode: "SINGAPORE_MOE",
			Curricula: []string{"SINGAPORE_MOE", "KURIKULUM_MERDEKA", "CAMBRIDGE_0096"}, Category: "CORE",
			Difficulty: 1, InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				count := 3 + rng.Intn(8)
				icon := iconKinds[rng.Intn(len(iconKinds))]
				stem := LocaleText{
					EN: "Count the cosmic objects shown below. How many objects are there?",
					ID: "Hitung benda kosmik di bawah ini. Ada berapa benda semuanya?",
				}.For(locale)
				objects := make([]string, count)
				for i := range objects {
					objects[i] = icon
				}
				diag := &DiagramSpec{Type: "object_count", Params: map[string]any{"objects": objects}}
				return buildSingleNumeric("g1_count_objects_10", seed, 1, "num-count-objects-10",
					LocaleText{EN: "Count Objects up to 10", ID: "Menghitung Benda sampai 10"}, "SINGAPORE_MOE", 1, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", count), LocaleText{EN: "objects", ID: "benda"}.For(locale),
					[]string{LocaleText{EN: "Touch and count each object once from left to right.", ID: "Tunjuk dan hitung satu per satu dari kiri ke kanan."}.For(locale)},
					diag,
					[]SolutionStep{{Text: LocaleText{EN: fmt.Sprintf("Counting each item gives %d objects.", count), ID: fmt.Sprintf("Jika dihitung satu per satu ada %d benda.", count)}.For(locale)}})
			},
		},
		{
			Code: "g1_count_to_zero", Grade: 1, SkillCode: "num-concept-zero",
			SkillName: LocaleText{EN: "Understand Zero", ID: "Mengenal Bilangan Nol"},
			TopicCode: "g1-numbers-10", CurriculumCode: "KURIKULUM_MERDEKA",
			Curricula: []string{"KURIKULUM_MERDEKA", "SINGAPORE_MOE", "CAMBRIDGE_0096"}, Category: "CORE",
			Difficulty: 1, InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				name := pickName(rng)
				n := 2 + rng.Intn(7)
				stem := LocaleText{
					EN: fmt.Sprintf("%s had %d energy orbs and used all %d of them. How many energy orbs are left?", name, n, n),
					ID: fmt.Sprintf("%s memiliki %d bola energi lalu memakai semuanya (%d). Berapa bola energi yang tersisa?", name, n, n),
				}.For(locale)
				return buildSingleNumeric("g1_count_to_zero", seed, 1, "num-concept-zero",
					LocaleText{EN: "Understand Zero", ID: "Mengenal Bilangan Nol"}, "KURIKULUM_MERDEKA", 1, "", LocaleText{},
					locale, stem, "0", LocaleText{EN: "orbs", ID: "bola"}.For(locale),
					[]string{LocaleText{EN: "When nothing is left, the number is 0.", ID: "Jika tidak ada yang tersisa, angkanya adalah 0."}.For(locale)},
					nil,
					[]SolutionStep{{Text: fmt.Sprintf("%d − %d = 0", n, n)}})
			},
		},
		{
			Code: "g1_number_words_10", Grade: 1, SkillCode: "num-words-10",
			SkillName: LocaleText{EN: "Numbers to 10 in Words", ID: "Bilangan sampai 10 dalam Huruf"},
			TopicCode: "g1-numbers-10", CurriculumCode: "CAMBRIDGE_0096",
			Curricula: []string{"CAMBRIDGE_0096", "SINGAPORE_MOE", "KURIKULUM_MERDEKA"}, Category: "CORE",
			Difficulty: 1, InputType: InputMCQ,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				target := 1 + rng.Intn(10)
				words := numberWordsEN
				if locale == "id" {
					words = numberWordsID
				}
				d1 := (target+2)%10 + 1
				d2 := (target+4)%10 + 1
				d3 := (target+6)%10 + 1
				opts := []MCQOption{
					{Key: "A", Label: words[target]},
					{Key: "B", Label: words[d1]},
					{Key: "C", Label: words[d2]},
					{Key: "D", Label: words[d3]},
				}
				stem := LocaleText{
					EN: fmt.Sprintf("Which word matches the numeral %d?", target),
					ID: fmt.Sprintf("Kata manakah yang sesuai dengan angka %d?", target),
				}.For(locale)
				return buildMCQ("g1_number_words_10", seed, 1, "num-words-10",
					LocaleText{EN: "Numbers to 10 in Words", ID: "Bilangan sampai 10 dalam Huruf"}, "CAMBRIDGE_0096", 1, locale, stem, opts, "A",
					[]string{LocaleText{EN: "Read the numeral aloud slowly.", ID: "Ucapkan angka tersebut perlahan."}.For(locale)},
					[]SolutionStep{{Text: fmt.Sprintf("%d → %s", target, words[target])}})
			},
		},
		{
			Code: "g1_one_more_less", Grade: 1, SkillCode: "num-one-more-less",
			SkillName: LocaleText{EN: "1 More and 1 Less", ID: "1 Lebihnya dan 1 Kurangnya"},
			TopicCode: "g1-numbers-10", CurriculumCode: "SINGAPORE_MOE",
			Curricula: []string{"SINGAPORE_MOE", "KURIKULUM_MERDEKA", "CAMBRIDGE_0096"}, Category: "CORE",
			Difficulty: 1, InputType: InputMultiNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				n := 2 + rng.Intn(17)
				stem := LocaleText{
					EN: fmt.Sprintf("Write the number that is 1 less than %d and the number that is 1 more than %d.", n, n),
					ID: fmt.Sprintf("Tulis bilangan yang 1 kurang dari %d dan 1 lebih dari %d.", n, n),
				}.For(locale)
				return buildMultiNumeric("g1_one_more_less", seed, 1, "num-one-more-less",
					LocaleText{EN: "1 More and 1 Less", ID: "1 Lebihnya dan 1 Kurangnya"}, "SINGAPORE_MOE", 1, locale, stem,
					[]InputPart{
						{Key: "less", Label: LocaleText{EN: "1 less", ID: "1 kurangnya"}.For(locale)},
						{Key: "more", Label: LocaleText{EN: "1 more", ID: "1 lebihnya"}.For(locale)},
					},
					map[string]string{"less": fmt.Sprintf("%d", n-1), "more": fmt.Sprintf("%d", n+1)},
					[]string{LocaleText{EN: "Subtract 1 for less, add 1 for more.", ID: "Kurangi 1 untuk lebih kecil, tambah 1 untuk lebih besar."}.For(locale)},
					[]SolutionStep{{Text: fmt.Sprintf("%d − 1 = %d ; %d + 1 = %d", n, n-1, n, n+1)}})
			},
		},
		{
			Code: "g1_before_after_20", Grade: 1, SkillCode: "num-before-after-20",
			SkillName: LocaleText{EN: "Number Just Before & After", ID: "Bilangan Tepat Sebelum & Sesudah"},
			TopicCode: "g1-numbers-20-100", CurriculumCode: "KURIKULUM_MERDEKA",
			Curricula: []string{"KURIKULUM_MERDEKA", "SINGAPORE_MOE"}, Category: "CORE",
			Difficulty: 1, InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				n := 5 + rng.Intn(14)
				isBefore := rng.Intn(2) == 0
				if isBefore {
					stem := LocaleText{
						EN: fmt.Sprintf("What number comes just before %d?", n),
						ID: fmt.Sprintf("Bilangan apa yang tepat sebelum %d?", n),
					}.For(locale)
					return buildSingleNumeric("g1_before_after_20", seed, 1, "num-before-after-20",
						LocaleText{EN: "Number Just Before & After", ID: "Bilangan Tepat Sebelum & Sesudah"}, "KURIKULUM_MERDEKA", 1, "", LocaleText{},
						locale, stem, fmt.Sprintf("%d", n-1), "",
						[]string{LocaleText{EN: "Count back 1 step.", ID: "Hitung mundur 1 langkah."}.For(locale)}, nil,
						[]SolutionStep{{Text: fmt.Sprintf("%d − 1 = %d", n, n-1)}})
				}
				stem := LocaleText{
					EN: fmt.Sprintf("What number comes just after %d?", n),
					ID: fmt.Sprintf("Bilangan apa yang tepat sesudah %d?", n),
				}.For(locale)
				return buildSingleNumeric("g1_before_after_20", seed, 1, "num-before-after-20",
					LocaleText{EN: "Number Just Before & After", ID: "Bilangan Tepat Sebelum & Sesudah"}, "KURIKULUM_MERDEKA", 1, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", n+1), "",
					[]string{LocaleText{EN: "Count on 1 step.", ID: "Hitung maju 1 langkah."}.For(locale)}, nil,
					[]SolutionStep{{Text: fmt.Sprintf("%d + 1 = %d", n, n+1)}})
			},
		},
		{
			Code: "g1_order_numbers_20", Grade: 1, SkillCode: "num-order-within-20",
			SkillName: LocaleText{EN: "Greatest & Smallest within 20", ID: "Bilangan Terbesar & Terkecil sampai 20"},
			TopicCode: "g1-numbers-20-100", CurriculumCode: "CAMBRIDGE_0096",
			Curricula: []string{"CAMBRIDGE_0096", "SINGAPORE_MOE", "KURIKULUM_MERDEKA"}, Category: "CORE",
			Difficulty: 2, InputType: InputMCQ,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				base := 2 + rng.Intn(8)
				a, b, c, d := base, base+3, base+6, base+9
				askGreatest := rng.Intn(2) == 0
				correctKey := "D"
				ansVal := d
				stem := LocaleText{
					EN: fmt.Sprintf("Which is the greatest number among %d, %d, %d, and %d?", b, a, d, c),
					ID: fmt.Sprintf("Manakah bilangan terbesar dari %d, %d, %d, dan %d?", b, a, d, c),
				}.For(locale)
				if !askGreatest {
					correctKey = "A"
					ansVal = a
					stem = LocaleText{
						EN: fmt.Sprintf("Which is the smallest number among %d, %d, %d, and %d?", c, d, a, b),
						ID: fmt.Sprintf("Manakah bilangan terkecil dari %d, %d, %d, dan %d?", c, d, a, b),
					}.For(locale)
				}
				opts := []MCQOption{
					{Key: "A", Label: fmt.Sprintf("%d", a)},
					{Key: "B", Label: fmt.Sprintf("%d", b)},
					{Key: "C", Label: fmt.Sprintf("%d", c)},
					{Key: "D", Label: fmt.Sprintf("%d", d)},
				}
				return buildMCQ("g1_order_numbers_20", seed, 1, "num-order-within-20",
					LocaleText{EN: "Greatest & Smallest within 20", ID: "Bilangan Terbesar & Terkecil sampai 20"}, "CAMBRIDGE_0096", 2, locale, stem, opts, correctKey,
					[]string{LocaleText{EN: "Order the four numbers from smallest to greatest.", ID: "Urutkan keempat bilangan dari terkecil ke terbesar."}.For(locale)},
					[]SolutionStep{{Text: fmt.Sprintf("%d < %d < %d < %d → %d", a, b, c, d, ansVal)}})
			},
		},
		{
			Code: "g1_make_10_add", Grade: 1, SkillCode: "num-make-10-strategy",
			SkillName: LocaleText{EN: "Making 10 to Add", ID: "Strategi Membuat 10"},
			TopicCode: "g1-add-sub", CurriculumCode: "SINGAPORE_MOE",
			Curricula: []string{"SINGAPORE_MOE", "CAMBRIDGE_0096"}, Category: "CORE",
			Difficulty: 2, InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				a := 7 + rng.Intn(3) // 7, 8, or 9
				need := 10 - a
				b := need + 2 + rng.Intn(5)
				rem := b - need
				ans := a + b
				stem := LocaleText{
					EN: fmt.Sprintf("Use making 10 to solve: %d + %d = ?", a, b),
					ID: fmt.Sprintf("Gunakan strategi membuat 10 untuk menghitung: %d + %d = ?", a, b),
				}.For(locale)
				return AttachStagedHints(buildSingleNumeric("g1_make_10_add", seed, 1, "num-make-10-strategy",
					LocaleText{EN: "Making 10 to Add", ID: "Strategi Membuat 10"}, "SINGAPORE_MOE", 2, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", ans), "",
					[]string{LocaleText{EN: fmt.Sprintf("Split %d into %d and %d so %d + %d = 10.", b, need, rem, a, need), ID: fmt.Sprintf("Uraikan %d menjadi %d dan %d supaya %d + %d = 10.", b, need, rem, a, need)}.For(locale)},
					nil,
					[]SolutionStep{{Text: fmt.Sprintf("(%d + %d) + %d = 10 + %d = %d", a, need, rem, rem, ans)}}),
					StagedHintSpec{Kind: "add", A: a, B: b})
			},
		},
		{
			Code: "g1_add_three_numbers", Grade: 1, SkillCode: "num-add-three-1digit",
			SkillName: LocaleText{EN: "Adding 3 Numbers", ID: "Menjumlahkan 3 Bilangan"},
			TopicCode: "g1-add-sub", CurriculumCode: "KURIKULUM_MERDEKA",
			Curricula: []string{"KURIKULUM_MERDEKA", "SINGAPORE_MOE"}, Category: "CORE",
			Difficulty: 2, InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				a := 2 + rng.Intn(6)
				b := 2 + rng.Intn(6)
				c := 1 + rng.Intn(6)
				ans := a + b + c
				stem := LocaleText{
					EN: fmt.Sprintf("Find the sum: %d + %d + %d = ?", a, b, c),
					ID: fmt.Sprintf("Hitung jumlahnya: %d + %d + %d = ?", a, b, c),
				}.For(locale)
				return AttachStagedHints(buildSingleNumeric("g1_add_three_numbers", seed, 1, "num-add-three-1digit",
					LocaleText{EN: "Adding 3 Numbers", ID: "Menjumlahkan 3 Bilangan"}, "KURIKULUM_MERDEKA", 2, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", ans), "",
					[]string{LocaleText{EN: "Add the first two numbers, then add the third.", ID: "Jumlahkan dua bilangan pertama dulu, lalu tambahkan yang ketiga."}.For(locale)},
					nil,
					[]SolutionStep{{Text: fmt.Sprintf("(%d + %d) + %d = %d + %d = %d", a, b, c, a+b, c, ans)}}),
					StagedHintSpec{Kind: "add_three", A: a, B: b, C: c})
			},
		},
		{
			Code: "g1_add_within_100_no_regroup", Grade: 1, SkillCode: "num-add-within-100",
			SkillName: LocaleText{EN: "Addition within 100", ID: "Penjumlahan sampai 100"},
			TopicCode: "g1-add-sub", CurriculumCode: "SINGAPORE_MOE",
			Curricula: []string{"SINGAPORE_MOE", "KURIKULUM_MERDEKA", "CAMBRIDGE_0096"}, Category: "CORE",
			Difficulty: 2, InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				t1 := 1 + rng.Intn(5)
				o1 := 1 + rng.Intn(4)
				t2 := 1 + rng.Intn(4)
				o2 := 1 + rng.Intn(5)
				a := t1*10 + o1
				b := t2*10 + o2
				ans := a + b
				stem := LocaleText{
					EN: fmt.Sprintf("Calculate %d + %d = ?", a, b),
					ID: fmt.Sprintf("Hitung %d + %d = ?", a, b),
				}.For(locale)
				return AttachStagedHints(buildSingleNumeric("g1_add_within_100_no_regroup", seed, 1, "num-add-within-100",
					LocaleText{EN: "Addition within 100", ID: "Penjumlahan sampai 100"}, "SINGAPORE_MOE", 2, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", ans), "",
					[]string{LocaleText{EN: "Add the ones first, then add the tens.", ID: "Jumlahkan satuan dulu, lalu puluhan."}.For(locale)}, nil,
					[]SolutionStep{{Text: fmt.Sprintf("(%d + %d) + (%d + %d) = %d + %d = %d", t1*10, t2*10, o1, o2, (t1+t2)*10, o1+o2, ans)}}),
					StagedHintSpec{Kind: "add_column", A: a, B: b})
			},
		},
		{
			Code: "g1_sub_within_100_no_regroup", Grade: 1, SkillCode: "num-sub-within-100",
			SkillName: LocaleText{EN: "Subtraction within 100", ID: "Pengurangan sampai 100"},
			TopicCode: "g1-add-sub", CurriculumCode: "KURIKULUM_MERDEKA",
			Curricula: []string{"KURIKULUM_MERDEKA", "SINGAPORE_MOE"}, Category: "CORE",
			Difficulty: 2, InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				t1 := 4 + rng.Intn(5)
				o1 := 5 + rng.Intn(5)
				t2 := 1 + rng.Intn(3)
				o2 := 1 + rng.Intn(4)
				a := t1*10 + o1
				b := t2*10 + o2
				ans := a - b
				stem := LocaleText{
					EN: fmt.Sprintf("Calculate %d − %d = ?", a, b),
					ID: fmt.Sprintf("Hitung %d − %d = ?", a, b),
				}.For(locale)
				return buildSingleNumeric("g1_sub_within_100_no_regroup", seed, 1, "num-sub-within-100",
					LocaleText{EN: "Subtraction within 100", ID: "Pengurangan sampai 100"}, "KURIKULUM_MERDEKA", 2, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", ans), "",
					[]string{LocaleText{EN: "Subtract the ones, then subtract the tens.", ID: "Kurangi satuan, lalu kurangi puluhan."}.For(locale)}, nil,
					[]SolutionStep{{Text: fmt.Sprintf("%d − %d = %d", a, b, ans)}})
			},
		},
		{
			Code: "g1_missing_addend_20", Grade: 1, SkillCode: "wp-missing-addend-20",
			SkillName: LocaleText{EN: "Missing Addend within 20", ID: "Bilangan yang Hilang (Penjumlahan)"},
			TopicCode: "g1-add-sub", CurriculumCode: "CHALLENGING_MATHS",
			Curricula: []string{"CHALLENGING_MATHS", "SINGAPORE_MOE", "CAMBRIDGE_0096"}, Category: "WORD_PROBLEM",
			Difficulty: 3, InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				a := 3 + rng.Intn(7)
				missing := 3 + rng.Intn(8)
				total := a + missing
				stem := LocaleText{
					EN: fmt.Sprintf("Fill in the blank: %d + ? = %d", a, total),
					ID: fmt.Sprintf("Isi titik-titik: %d + ? = %d", a, total),
				}.For(locale)
				return AttachStagedHints(buildSingleNumeric("g1_missing_addend_20", seed, 1, "wp-missing-addend-20",
					LocaleText{EN: "Missing Addend within 20", ID: "Bilangan yang Hilang (Penjumlahan)"}, "CHALLENGING_MATHS", 3, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", missing), "",
					[]string{LocaleText{EN: "Subtract the known part from the total.", ID: "Kurangi total dengan bagian yang diketahui."}.For(locale)}, nil,
					[]SolutionStep{{Text: fmt.Sprintf("%d − %d = %d", total, a, missing)}}),
					StagedHintSpec{Kind: "missing_addend", A: a, Target: total})
			},
		},
		{
			Code: "g1_shapes_identify", Grade: 1, SkillCode: "geo-2d-shapes-identify",
			SkillName: LocaleText{EN: "Identify 2D Shapes", ID: "Mengenal Bangun Datar"},
			TopicCode: "g1-shapes-patterns", CurriculumCode: "CAMBRIDGE_0096",
			Curricula: []string{"CAMBRIDGE_0096", "KURIKULUM_MERDEKA", "SINGAPORE_MOE"}, Category: "CORE",
			Difficulty: 1, InputType: InputMCQ, Version: 3,
			LegacyGenerate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				type shapeDef struct {
					code string
					name LocaleText
				}
				defs := []shapeDef{
					{"triangle", LocaleText{EN: "Triangle", ID: "Segitiga"}},
					{"square", LocaleText{EN: "Square", ID: "Persegi"}},
					{"rectangle", LocaleText{EN: "Rectangle", ID: "Persegi Panjang"}},
					{"circle", LocaleText{EN: "Circle", ID: "Lingkaran"}},
				}
				pick := rng.Intn(len(defs))
				target := defs[pick]
				keys := []string{"A", "B", "C", "D"}
				opts := make([]MCQOption, 4)
				for i := range defs {
					opts[i] = MCQOption{Key: keys[i], Label: defs[i].name.For(locale)}
				}
				stem := LocaleText{
					EN: "What is the name of the 2D shape shown below?",
					ID: "Apa nama bangun datar yang ditampilkan di bawah ini?",
				}.For(locale)
				diag := &DiagramSpec{Type: "shape_figure", Params: map[string]any{"shape": target.code}}
				return buildMCQWithDiagram("g1_shapes_identify", seed, 1, "geo-2d-shapes-identify",
					LocaleText{EN: "Identify 2D Shapes", ID: "Mengenal Bangun Datar"}, "CAMBRIDGE_0096", 1, "", LocaleText{},
					locale, stem, opts, keys[pick],
					[]string{LocaleText{EN: "Count the straight sides and corners.", ID: "Hitung sisi lurus dan sudutnya."}.For(locale)},
					diag,
					[]SolutionStep{{Text: target.name.For(locale)}})
			},
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				type shapeDef struct {
					code string
					name LocaleText
				}
				defs := []shapeDef{
					{"triangle", LocaleText{EN: "Triangle", ID: "Segitiga"}},
					{"square", LocaleText{EN: "Square", ID: "Persegi"}},
					{"rectangle", LocaleText{EN: "Rectangle", ID: "Persegi Panjang"}},
					{"circle", LocaleText{EN: "Circle", ID: "Lingkaran"}},
					{"pentagon", LocaleText{EN: "Pentagon", ID: "Segi Lima"}},
					{"hexagon", LocaleText{EN: "Hexagon", ID: "Segi Enam"}},
				}
				pick := rng.Intn(len(defs))
				target := defs[pick]
				others := make([]shapeDef, 0, len(defs)-1)
				for i, d := range defs {
					if i != pick {
						others = append(others, d)
					}
				}
				rng.Shuffle(len(others), func(i, j int) { others[i], others[j] = others[j], others[i] })
				chosen := []shapeDef{target, others[0], others[1], others[2]}
				rng.Shuffle(len(chosen), func(i, j int) { chosen[i], chosen[j] = chosen[j], chosen[i] })
				keys := []string{"A", "B", "C", "D"}
				opts := make([]MCQOption, 4)
				correctKey := "A"
				for i, c := range chosen {
					opts[i] = MCQOption{Key: keys[i], Label: c.name.For(locale)}
					if c.code == target.code {
						correctKey = keys[i]
					}
				}
				prompts := []LocaleText{
					{EN: "What is the name of the 2D shape shown below?", ID: "Apa nama bangun datar yang ditampilkan di bawah ini?"},
					{EN: "Which 2D shape is shown in the figure below?", ID: "Bangun datar manakah yang ditunjukkan gambar di bawah ini?"},
				}
				stem := prompts[rng.Intn(len(prompts))].For(locale)
				diag := &DiagramSpec{Type: "shape_figure", Params: map[string]any{"shape": target.code}}
				return buildMCQWithDiagram("g1_shapes_identify", seed, 1, "geo-2d-shapes-identify",
					LocaleText{EN: "Identify 2D Shapes", ID: "Mengenal Bangun Datar"}, "CAMBRIDGE_0096", 1, "", LocaleText{},
					locale, stem, opts, correctKey,
					[]string{LocaleText{EN: "Count the straight sides and corners.", ID: "Hitung sisi lurus dan sudutnya."}.For(locale)},
					diag,
					[]SolutionStep{{Text: target.name.For(locale)}})
			},
		},
		{
			Code: "g1_shapes_sides_corners", Grade: 1, SkillCode: "geo-2d-sides-corners",
			SkillName: LocaleText{EN: "Sides of 2D Shapes", ID: "Jumlah Sisi Bangun Datar"},
			TopicCode: "g1-shapes-patterns", CurriculumCode: "KURIKULUM_MERDEKA",
			Curricula: []string{"KURIKULUM_MERDEKA", "SINGAPORE_MOE"}, Category: "CORE",
			Difficulty: 2, InputType: InputSingleNumeric, Version: 2,
			LegacyGenerate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				type poly struct {
					code  string
					sides int
				}
				polys := []poly{{"triangle", 3}, {"square", 4}, {"pentagon", 5}, {"hexagon", 6}}
				p := polys[rng.Intn(len(polys))]
				stem := LocaleText{
					EN: "How many straight sides does the shape shown below have?",
					ID: "Berapa banyak sisi lurus pada bangun datar di bawah ini?",
				}.For(locale)
				diag := &DiagramSpec{Type: "shape_figure", Params: map[string]any{"shape": p.code}}
				return buildSingleNumeric("g1_shapes_sides_corners", seed, 1, "geo-2d-sides-corners",
					LocaleText{EN: "Sides of 2D Shapes", ID: "Jumlah Sisi Bangun Datar"}, "KURIKULUM_MERDEKA", 2, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", p.sides), LocaleText{EN: "sides", ID: "sisi"}.For(locale),
					[]string{LocaleText{EN: "Trace around the edge and count each straight segment.", ID: "Telusuri tepinya dan hitung setiap garis lurus."}.For(locale)},
					diag,
					[]SolutionStep{{Text: LocaleText{EN: fmt.Sprintf("This shape has %d straight sides.", p.sides), ID: fmt.Sprintf("Bangun ini memiliki %d sisi lurus.", p.sides)}.For(locale)}})
			},
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				type poly struct {
					code  string
					sides int
				}
				polys := []poly{
					{"triangle", 3}, {"square", 4}, {"rectangle", 4},
					{"pentagon", 5}, {"hexagon", 6}, {"parallelogram", 4},
					{"trapezium", 4}, {"circle", 0},
				}
				p := polys[rng.Intn(len(polys))]
				askSides := rng.Intn(2) == 0
				diag := &DiagramSpec{Type: "shape_figure", Params: map[string]any{"shape": p.code}}
				if askSides {
					stem := LocaleText{
						EN: "How many straight sides does the shape shown below have?",
						ID: "Berapa banyak sisi lurus pada bangun datar di bawah ini?",
					}.For(locale)
					return buildSingleNumeric("g1_shapes_sides_corners", seed, 1, "geo-2d-sides-corners",
						LocaleText{EN: "Sides of 2D Shapes", ID: "Jumlah Sisi Bangun Datar"}, "KURIKULUM_MERDEKA", 2, "", LocaleText{},
						locale, stem, fmt.Sprintf("%d", p.sides), LocaleText{EN: "sides", ID: "sisi"}.For(locale),
						[]string{LocaleText{EN: "Trace around the edge and count each straight segment.", ID: "Telusuri tepinya dan hitung setiap garis lurus."}.For(locale)},
						diag,
						[]SolutionStep{{Text: LocaleText{EN: fmt.Sprintf("This shape has %d straight sides.", p.sides), ID: fmt.Sprintf("Bangun ini memiliki %d sisi lurus.", p.sides)}.For(locale)}})
				}
				stem := LocaleText{
					EN: "How many corners does the shape shown below have?",
					ID: "Berapa banyak sudut (pojok) pada bangun datar di bawah ini?",
				}.For(locale)
				return buildSingleNumeric("g1_shapes_sides_corners", seed, 1, "geo-2d-sides-corners",
					LocaleText{EN: "Sides of 2D Shapes", ID: "Jumlah Sisi Bangun Datar"}, "KURIKULUM_MERDEKA", 2, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", p.sides), LocaleText{EN: "corners", ID: "sudut"}.For(locale),
					[]string{LocaleText{EN: "Count each sharp corner where two straight sides meet.", ID: "Hitung setiap pojok tempat dua sisi lurus bertemu."}.For(locale)},
					diag,
					[]SolutionStep{{Text: LocaleText{EN: fmt.Sprintf("This shape has %d corners.", p.sides), ID: fmt.Sprintf("Bangun ini memiliki %d sudut.", p.sides)}.For(locale)}})
			},
		},
		{
			Code: "g1_pictograph_read", Grade: 1, SkillCode: "data-pictograph-read",
			SkillName: LocaleText{EN: "Read Picture Graphs", ID: "Membaca Grafik Gambar"},
			TopicCode: "g1-mul-div-graphs", CurriculumCode: "SINGAPORE_MOE",
			Curricula: []string{"SINGAPORE_MOE", "KURIKULUM_MERDEKA", "CAMBRIDGE_0096"}, Category: "CORE",
			Difficulty: 2, InputType: InputSingleNumeric, Version: 2,
			LegacyGenerate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				a := 2 + rng.Intn(5)
				b := 2 + rng.Intn(5)
				c := 2 + rng.Intn(5)
				total := a + b + c
				rows := []map[string]any{
					{"label": LocaleText{EN: "Blue", ID: "Biru"}.For(locale), "count": a},
					{"label": LocaleText{EN: "Gold", ID: "Emas"}.For(locale), "count": b},
					{"label": LocaleText{EN: "Teal", ID: "Toska"}.For(locale), "count": c},
				}
				diag := &DiagramSpec{Type: "pictograph", Params: map[string]any{"rows": rows, "scale": 1, "unit": "★"}}
				stem := LocaleText{
					EN: "Each ★ stands for 1 star badge. How many star badges are shown in total?",
					ID: "Setiap ★ mewakili 1 lencana bintang. Berapa jumlah lencana bintang seluruhnya?",
				}.For(locale)
				return buildSingleNumeric("g1_pictograph_read", seed, 1, "data-pictograph-read",
					LocaleText{EN: "Read Picture Graphs", ID: "Membaca Grafik Gambar"}, "SINGAPORE_MOE", 2, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", total), LocaleText{EN: "badges", ID: "lencana"}.For(locale),
					[]string{LocaleText{EN: "Add the counts from all three rows.", ID: "Jumlahkan banyak simbol pada ketiga baris."}.For(locale)},
					diag,
					[]SolutionStep{{Text: fmt.Sprintf("%d + %d + %d = %d", a, b, c, total)}})
			},
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				rowCount := 2
				if rng.Intn(2) == 0 {
					rowCount = 3
				}
				counts := make([]int, rowCount)
				if rowCount == 2 {
					counts[0] = 1 + rng.Intn(5)
					counts[1] = 1 + rng.Intn(5)
				} else {
					zeros := 0
					for i := range counts {
						counts[i] = rng.Intn(6)
						if counts[i] == 0 {
							zeros++
						}
					}
					if zeros > 1 {
						for i := range counts {
							if counts[i] == 0 {
								counts[i] = 1 + rng.Intn(5)
								zeros--
								if zeros == 1 {
									break
								}
							}
						}
					}
				}
				rows := make([]map[string]any, rowCount)
				terms := make([]string, rowCount)
				total := 0
				for i, count := range counts {
					rows[i] = map[string]any{"label": g1PictographCategory(i).For(locale), "count": count}
					terms[i] = fmt.Sprintf("%d", count)
					total += count
				}
				diag := &DiagramSpec{Type: "pictograph", Params: map[string]any{"rows": rows, "scale": 1, "unit": "★"}}
				stem := LocaleText{
					EN: "Each ★ stands for 1 star badge. How many star badges are shown in total?",
					ID: "Setiap ★ mewakili 1 lencana bintang. Berapa jumlah lencana bintang seluruhnya?",
				}.For(locale)
				return buildSingleNumeric("g1_pictograph_read", seed, 1, "data-pictograph-read",
					LocaleText{EN: "Read Picture Graphs", ID: "Membaca Grafik Gambar"}, "SINGAPORE_MOE", 2, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", total), LocaleText{EN: "badges", ID: "lencana"}.For(locale),
					[]string{LocaleText{EN: "Add the counts from all rows.", ID: "Jumlahkan banyak simbol pada semua baris."}.For(locale)},
					diag,
					[]SolutionStep{{Text: fmt.Sprintf("%s = %d", strings.Join(terms, " + "), total)}})
			},
		},
		{
			Code: "g1_pictograph_compare", Grade: 1, SkillCode: "data-pictograph-compare",
			SkillName: LocaleText{EN: "Compare Picture Graph Rows", ID: "Membandingkan Baris Grafik Gambar"},
			TopicCode: "g1-mul-div-graphs", CurriculumCode: "SINGAPORE_MOE",
			Curricula: []string{"SINGAPORE_MOE", "KURIKULUM_MERDEKA", "CAMBRIDGE_0096"}, Category: "CORE",
			Difficulty: 2, InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				categories := g1PictographCategoriesFor(rng, 2)
				a := rng.Intn(7)
				b := rng.Intn(7)
				if a == 0 && b == 0 {
					b = 1 + rng.Intn(6)
				}
				diff := a - b
				larger, smaller := a, b
				if diff < 0 {
					diff = -diff
					larger, smaller = b, a
				}
				rows := []map[string]any{
					{"label": categories[0].For(locale), "count": a},
					{"label": categories[1].For(locale), "count": b},
				}
				diag := &DiagramSpec{Type: "pictograph", Params: map[string]any{"rows": rows, "scale": 1, "unit": "★"}}
				stem := LocaleText{
					EN: fmt.Sprintf("What is the difference between the number of ★ in the %s row and the %s row?", categories[0].EN, categories[1].EN),
					ID: fmt.Sprintf("Berapa selisih banyak ★ pada baris %s dan baris %s?", categories[0].ID, categories[1].ID),
				}.For(locale)
				return buildSingleNumeric("g1_pictograph_compare", seed, 1, "data-pictograph-compare",
					LocaleText{EN: "Compare Picture Graph Rows", ID: "Membandingkan Baris Grafik Gambar"}, "SINGAPORE_MOE", 2, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", diff), LocaleText{EN: "stars", ID: "bintang"}.For(locale),
					[]string{LocaleText{
						EN: "Look at both rows and subtract the smaller number from the larger number.",
						ID: "Perhatikan kedua baris lalu kurangi bilangan yang lebih kecil dari yang lebih besar.",
					}.For(locale)},
					diag,
					[]SolutionStep{{Text: fmt.Sprintf("%d − %d = %d", larger, smaller, diff)}})
			},
		},
		{
			Code: "g1_pictograph_most_least", Grade: 1, SkillCode: "data-pictograph-most-least",
			SkillName: LocaleText{EN: "Most & Least on Picture Graphs", ID: "Terbanyak & Terkecil pada Grafik Gambar"},
			TopicCode: "g1-mul-div-graphs", CurriculumCode: "SINGAPORE_MOE",
			Curricula: []string{"SINGAPORE_MOE", "KURIKULUM_MERDEKA", "CAMBRIDGE_0096"}, Category: "CORE",
			Difficulty: 2, InputType: InputMCQ,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				categories := g1PictographCategoriesFor(rng, 3)
				counts := make([]int, 3)
				askMost := rng.Intn(2) == 0
				switch rng.Intn(3) {
				case 0:
					perm := rng.Perm(7)
					counts = []int{perm[0], perm[1], perm[2]}
				case 1:
					low := rng.Intn(4)
					high := low + 1 + rng.Intn(6-low)
					vals := []int{low, low, high}
					rng.Shuffle(len(vals), func(i, j int) { vals[i], vals[j] = vals[j], vals[i] })
					counts = vals
					askMost = true
				default:
					high := 1 + rng.Intn(5)
					low := rng.Intn(high)
					vals := []int{high, high, low}
					rng.Shuffle(len(vals), func(i, j int) { vals[i], vals[j] = vals[j], vals[i] })
					counts = vals
					askMost = false
				}
				targetIdx := 0
				if askMost {
					for i := 1; i < len(counts); i++ {
						if counts[i] > counts[targetIdx] {
							targetIdx = i
						}
					}
				} else {
					for i := 1; i < len(counts); i++ {
						if counts[i] < counts[targetIdx] {
							targetIdx = i
						}
					}
				}
				rows := make([]map[string]any, 3)
				options := make([]MCQOption, 3)
				keys := []string{"A", "B", "C"}
				for i := range categories {
					rows[i] = map[string]any{"label": categories[i].For(locale), "count": counts[i]}
					options[i] = MCQOption{Key: keys[i], Label: categories[i].For(locale)}
				}
				diag := &DiagramSpec{Type: "pictograph", Params: map[string]any{"rows": rows, "scale": 1, "unit": "★"}}
				roleEN, roleID := "most", "terbanyak"
				if !askMost {
					roleEN, roleID = "least", "paling sedikit"
				}
				stem := LocaleText{
					EN: fmt.Sprintf("The picture graph shows the %s, %s, and %s rows. Which row has the %s ★?", categories[0].EN, categories[1].EN, categories[2].EN, roleEN),
					ID: fmt.Sprintf("Grafik gambar menunjukkan baris %s, %s, dan %s. Baris manakah yang memiliki ★ %s?", categories[0].ID, categories[1].ID, categories[2].ID, roleID),
				}.For(locale)
				step := LocaleText{
					EN: fmt.Sprintf("%s = %d ★, %s = %d ★, %s = %d ★. The %s row has the %s.", categories[0].EN, counts[0], categories[1].EN, counts[1], categories[2].EN, counts[2], categories[targetIdx].EN, roleEN),
					ID: fmt.Sprintf("%s = %d ★, %s = %d ★, %s = %d ★. Baris %s memiliki ★ %s.", categories[0].ID, counts[0], categories[1].ID, counts[1], categories[2].ID, counts[2], categories[targetIdx].ID, roleID),
				}.For(locale)
				return buildMCQWithDiagram("g1_pictograph_most_least", seed, 1, "data-pictograph-most-least",
					LocaleText{EN: "Most & Least on Picture Graphs", ID: "Terbanyak & Terkecil pada Grafik Gambar"}, "SINGAPORE_MOE", 2, "", LocaleText{},
					locale, stem, options, keys[targetIdx],
					[]string{LocaleText{
						EN: "Compare the star counts in all three rows. The longest row has the most; the shortest row has the least.",
						ID: "Bandingkan banyak ★ pada ketiga baris. Baris terpanjang paling banyak; baris terpendek paling sedikit.",
					}.For(locale)},
					diag,
					[]SolutionStep{{Text: step}})
			},
		},
		{
			Code: "g1_pictograph_story", Grade: 1, SkillCode: "data-pictograph-story",
			SkillName: LocaleText{EN: "Picture Graph Story Problems", ID: "Soal Cerita Grafik Gambar"},
			TopicCode: "g1-mul-div-graphs", CurriculumCode: "SINGAPORE_MOE",
			Curricula: []string{"SINGAPORE_MOE", "KURIKULUM_MERDEKA", "CAMBRIDGE_0096"}, Category: "CORE",
			Difficulty: 2, InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				categories := g1PictographCategoriesFor(rng, 2)
				name := pickName(rng)
				rowCount := 1 + rng.Intn(6)
				extra := 1 + rng.Intn(3)
				add := rng.Intn(2) == 0
				if !add {
					for rowCount <= extra || rowCount-extra == extra {
						rowCount = 1 + rng.Intn(6)
					}
				}
				answer := rowCount + extra
				opTextEN, opTextID := "more", "lebih banyak"
				sign := "+"
				if !add {
					answer = rowCount - extra
					opTextEN, opTextID = "fewer", "lebih sedikit"
					sign = "−"
				}
				otherCount := rng.Intn(7)
				for otherCount == answer {
					otherCount = (otherCount + 1) % 7
				}
				rows := []map[string]any{
					{"label": categories[0].For(locale), "count": rowCount},
					{"label": categories[1].For(locale), "count": otherCount},
				}
				diag := &DiagramSpec{Type: "pictograph", Params: map[string]any{"rows": rows, "scale": 1, "unit": "★"}}
				stem := LocaleText{
					EN: fmt.Sprintf("%s has %d %s ★ than the %s row. How many ★ does %s have?", name, extra, opTextEN, categories[0].EN, name),
					ID: fmt.Sprintf("%s memiliki %d ★ %s daripada baris %s. Berapa ★ yang dimiliki %s?", name, extra, opTextID, categories[0].ID, name),
				}.For(locale)
				hintEN := fmt.Sprintf("Read the %s row in the picture graph, then add %d more.", categories[0].EN, extra)
				hintID := fmt.Sprintf("Baca baris %s pada grafik gambar, lalu tambahkan %d lagi.", categories[0].ID, extra)
				if !add {
					hintEN = fmt.Sprintf("Read the %s row in the picture graph, then take away %d.", categories[0].EN, extra)
					hintID = fmt.Sprintf("Baca baris %s pada grafik gambar, lalu kurangi %d.", categories[0].ID, extra)
				}
				return buildSingleNumeric("g1_pictograph_story", seed, 1, "data-pictograph-story",
					LocaleText{EN: "Picture Graph Story Problems", ID: "Soal Cerita Grafik Gambar"}, "SINGAPORE_MOE", 2, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", answer), LocaleText{EN: "stars", ID: "bintang"}.For(locale),
					[]string{LocaleText{EN: hintEN, ID: hintID}.For(locale)},
					diag,
					[]SolutionStep{{Text: fmt.Sprintf("%d %s %d = %d", rowCount, sign, extra, answer)}})
			},
		},
		{
			Code: "g1_pictograph_tally", Grade: 1, SkillCode: "data-pictograph-tally",
			SkillName: LocaleText{EN: "Tally Marks & Picture Graph Rows", ID: "Tally dan Baris Grafik Gambar"},
			TopicCode: "g1-mul-div-graphs", CurriculumCode: "SINGAPORE_MOE",
			Curricula: []string{"SINGAPORE_MOE", "KURIKULUM_MERDEKA", "CAMBRIDGE_0096"}, Category: "CORE",
			Difficulty: 2, InputType: InputMCQ,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				categories := g1PictographCategoriesFor(rng, 3)
				perm := rng.Perm(7)
				counts := []int{perm[0], perm[1], perm[2]}
				targetIdx := rng.Intn(3)
				tallyCount := counts[targetIdx]
				tallyLabel := LocaleText{EN: "Tally marks", ID: "Tanda turus"}.For(locale)
				rows := make([]map[string]any, 0, 4)
				options := make([]MCQOption, 3)
				keys := []string{"A", "B", "C"}
				for i := range categories {
					rows = append(rows, map[string]any{"label": categories[i].For(locale), "count": counts[i]})
					options[i] = MCQOption{Key: keys[i], Label: categories[i].For(locale)}
				}
				rows = append(rows, map[string]any{"label": tallyLabel, "count": tallyCount, "tally": true})
				diag := &DiagramSpec{Type: "pictograph", Params: map[string]any{"rows": rows, "scale": 1, "unit": "★"}}
				stem := LocaleText{
					EN: fmt.Sprintf("Which row (%s, %s, or %s) has the same number of ★ as the tally marks?", categories[0].EN, categories[1].EN, categories[2].EN),
					ID: fmt.Sprintf("Baris manakah (%s, %s, atau %s) yang memiliki jumlah ★ sama dengan tanda turus?", categories[0].ID, categories[1].ID, categories[2].ID),
				}.For(locale)
				step := LocaleText{
					EN: fmt.Sprintf("The tally marks show %d. The %s row has %d ★, so it matches the tally marks.", tallyCount, categories[targetIdx].EN, tallyCount),
					ID: fmt.Sprintf("Tanda turus menunjukkan %d. Baris %s memiliki %d ★, sehingga cocok dengan tanda turus.", tallyCount, categories[targetIdx].ID, tallyCount),
				}.For(locale)
				return buildMCQWithDiagram("g1_pictograph_tally", seed, 1, "data-pictograph-tally",
					LocaleText{EN: "Tally Marks & Picture Graph Rows", ID: "Tally dan Baris Grafik Gambar"}, "SINGAPORE_MOE", 2, "", LocaleText{},
					locale, stem, options, keys[targetIdx],
					[]string{LocaleText{
						EN: "Count the tally marks in groups of five and ones, then find the row with the same count.",
						ID: "Hitung tanda turus dalam kelompok lima dan satuan, lalu temukan baris dengan banyak yang sama.",
					}.For(locale)},
					diag,
					[]SolutionStep{{Text: step}})
			},
		},
		{
			Code: "g1_length_units", Grade: 1, SkillCode: "measure-length-compare",
			SkillName: LocaleText{EN: "Measure Length in Units", ID: "Mengukur Panjang dengan Satuan"},
			TopicCode: "g1-measurement-time-money", CurriculumCode: "KURIKULUM_MERDEKA",
			Curricula: []string{"KURIKULUM_MERDEKA", "SINGAPORE_MOE", "CAMBRIDGE_0096"}, Category: "CORE",
			Difficulty: 2, InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				pencilA := 6 + rng.Intn(6)
				diff := 2 + rng.Intn(5)
				pencilB := pencilA + diff
				stem := LocaleText{
					EN: fmt.Sprintf("A red rocket ruler is %d units long. A blue rocket ruler is %d units long. How many units longer is the blue ruler?", pencilA, pencilB),
					ID: fmt.Sprintf("Penggaris roket merah panjangnya %d satuan. Penggaris roket biru panjangnya %d satuan. Berapa satuan lebih panjang penggaris biru?", pencilA, pencilB),
				}.For(locale)
				return buildSingleNumeric("g1_length_units", seed, 1, "measure-length-compare",
					LocaleText{EN: "Measure Length in Units", ID: "Mengukur Panjang dengan Satuan"}, "KURIKULUM_MERDEKA", 2, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", diff), LocaleText{EN: "units", ID: "satuan"}.For(locale),
					[]string{LocaleText{EN: "Subtract the shorter length from the longer length.", ID: "Kurangi panjang yang lebih besar dengan yang lebih kecil."}.For(locale)}, nil,
					[]SolutionStep{{Text: fmt.Sprintf("%d − %d = %d", pencilB, pencilA, diff)}})
			},
		},
		{
			Code: "g1_clock_oclock_half", Grade: 1, SkillCode: "measure-clock-oclock-half",
			SkillName: LocaleText{EN: "Telling Time (O'Clock & Half Past)", ID: "Membaca Jam (Tepat & Setengah)"},
			TopicCode: "g1-measurement-time-money", CurriculumCode: "SINGAPORE_MOE",
			Curricula: []string{"SINGAPORE_MOE", "CAMBRIDGE_0096", "KURIKULUM_MERDEKA"}, Category: "CORE",
			Difficulty: 2, InputType: InputMCQ,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				hr := 1 + rng.Intn(12)
				isHalf := rng.Intn(2) == 1
				min := 0
				if isHalf {
					min = 30
				}
				fmtTime := func(h, m int) string { return fmt.Sprintf("%d:%02d", h, m) }
				altMin := 30 - min
				nextHr := hr%12 + 1
				prevHr := (hr+10)%12 + 1
				opts := []MCQOption{
					{Key: "A", Label: fmtTime(hr, min)},
					{Key: "B", Label: fmtTime(hr, altMin)},
					{Key: "C", Label: fmtTime(nextHr, min)},
					{Key: "D", Label: fmtTime(prevHr, altMin)},
				}
				diag := &DiagramSpec{Type: "clock", Params: map[string]any{"hour": hr, "minute": min}}
				stem := LocaleText{
					EN: "What time is shown on the station clock?",
					ID: "Pukul berapakah yang ditunjukkan jam stasiun berikut?",
				}.For(locale)
				return buildMCQWithDiagram("g1_clock_oclock_half", seed, 1, "measure-clock-oclock-half",
					LocaleText{EN: "Telling Time (O'Clock & Half Past)", ID: "Membaca Jam (Tepat & Setengah)"}, "SINGAPORE_MOE", 2, "", LocaleText{},
					locale, stem, opts, "A",
					[]string{LocaleText{EN: "Short hand shows hours; long hand at 12 is :00 and at 6 is :30.", ID: "Jarum pendek menunjukkan jam; jarum panjang di 12 artinya :00 dan di 6 artinya :30."}.For(locale)},
					diag,
					[]SolutionStep{{Text: fmtTime(hr, min)}})
			},
		},
		{
			Code: "g1_money_coins_total", Grade: 1, SkillCode: "measure-money-coins",
			SkillName: LocaleText{EN: "Counting Coins Total", ID: "Menghitung Total Koin"},
			TopicCode: "g1-measurement-time-money", CurriculumCode: "EXPLORER_SERIES",
			Curricula: []string{"EXPLORER_SERIES", "SINGAPORE_MOE", "KURIKULUM_MERDEKA"}, Category: "EXPLORER",
			Difficulty: 2, InputType: InputSingleNumeric, Version: 2,
			LegacyGenerate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				tens := 1 + rng.Intn(4)
				fives := 1 + rng.Intn(3)
				ones := 1 + rng.Intn(4)
				total := tens*10 + fives*5 + ones
				stem := LocaleText{
					EN: fmt.Sprintf("A space cadet has %d ten-coin tokens, %d five-coin tokens, and %d one-coin tokens. How many coins is that in total?", tens, fives, ones),
					ID: fmt.Sprintf("Kadet antariksa memiliki %d keping koin 10-an, %d keping koin 5-an, dan %d keping koin 1-an. Berapa total koin seluruhnya?", tens, fives, ones),
				}.For(locale)
				return buildSingleNumeric("g1_money_coins_total", seed, 1, "measure-money-coins",
					LocaleText{EN: "Counting Coins Total", ID: "Menghitung Total Koin"}, "EXPLORER_SERIES", 2, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", total), LocaleText{EN: "coins", ID: "koin"}.For(locale),
					[]string{LocaleText{EN: "Add the tens, then fives, then ones.", ID: "Jumlahkan nilai 10-an, lalu 5-an, lalu 1-an."}.For(locale)}, nil,
					[]SolutionStep{{Text: fmt.Sprintf("%d + %d + %d = %d", tens*10, fives*5, ones, total)}})
			},
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				tens := 1 + rng.Intn(4)
				fives := 1 + rng.Intn(3)
				ones := 1 + rng.Intn(4)
				total := tens*10 + fives*5 + ones
				enCoin := func(count int) string {
					if count == 1 {
						return "1 coin"
					}
					return fmt.Sprintf("%d coins", count)
				}
				stem := LocaleText{
					EN: fmt.Sprintf("A space cadet has %s worth 10, %s worth 5 and %s worth 1. What is the total value of the coins?", enCoin(tens), enCoin(fives), enCoin(ones)),
					ID: fmt.Sprintf("Kadet antariksa memiliki %d keping koin bernilai 10, %d keping koin bernilai 5, dan %d keping koin bernilai 1. Berapa nilai semua koin itu?", tens, fives, ones),
				}.For(locale)
				return buildSingleNumeric("g1_money_coins_total", seed, 1, "measure-money-coins",
					LocaleText{EN: "Counting Coins Total", ID: "Menghitung Total Koin"}, "EXPLORER_SERIES", 2, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", total), LocaleText{EN: "orbit credits", ID: "kredit orbit"}.For(locale),
					[]string{LocaleText{
						EN: fmt.Sprintf("Multiply each group first: %d × 10 = %d, %d × 5 = %d, and %d × 1 = %d. Then add the three values.", tens, tens*10, fives, fives*5, ones, ones),
						ID: fmt.Sprintf("Kalikan tiap kelompok dulu: %d × 10 = %d, %d × 5 = %d, dan %d × 1 = %d. Lalu jumlahkan ketiga nilainya.", tens, tens*10, fives, fives*5, ones, ones),
					}.For(locale)}, nil,
					[]SolutionStep{
						{Text: LocaleText{EN: fmt.Sprintf("Coins worth 10: %d × 10 = %d", tens, tens*10), ID: fmt.Sprintf("Koin bernilai 10: %d × 10 = %d", tens, tens*10)}.For(locale)},
						{Text: LocaleText{EN: fmt.Sprintf("Coins worth 5: %d × 5 = %d", fives, fives*5), ID: fmt.Sprintf("Koin bernilai 5: %d × 5 = %d", fives, fives*5)}.For(locale)},
						{Text: LocaleText{EN: fmt.Sprintf("Coins worth 1: %d × 1 = %d", ones, ones), ID: fmt.Sprintf("Koin bernilai 1: %d × 1 = %d", ones, ones)}.For(locale)},
						{Text: fmt.Sprintf("%d + %d + %d = %d", tens*10, fives*5, ones, total)},
					})
			},
		},
		{
			Code: "g1_equal_groups_mul", Grade: 1, SkillCode: "num-equal-groups",
			SkillName: LocaleText{EN: "Equal Groups & Repeated Addition", ID: "Kelompok Sama & Penjumlahan Berulang"},
			TopicCode: "g1-mul-div-graphs", CurriculumCode: "SINGAPORE_MOE",
			Curricula: []string{"SINGAPORE_MOE", "CAMBRIDGE_0096", "KURIKULUM_MERDEKA"}, Category: "CORE",
			Difficulty: 2, InputType: InputSingleNumeric, Version: 2,
			LegacyGenerate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				groups := 2 + rng.Intn(3)
				perGroup := 2 + rng.Intn(3)
				total := groups * perGroup
				diag := &DiagramSpec{Type: "object_count", Params: map[string]any{"icon": "star", "groups": groups, "perGroup": perGroup}}
				stem := LocaleText{
					EN: fmt.Sprintf("There are %d equal pods with %d stars in each pod. How many stars are there altogether?", groups, perGroup),
					ID: fmt.Sprintf("Ada %d kapsul sama besar yang masing-masing berisi %d bintang. Berapa jumlah bintang seluruhnya?", groups, perGroup),
				}.For(locale)
				return buildSingleNumeric("g1_equal_groups_mul", seed, 1, "num-equal-groups",
					LocaleText{EN: "Equal Groups & Repeated Addition", ID: "Kelompok Sama & Penjumlahan Berulang"}, "SINGAPORE_MOE", 2, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", total), LocaleText{EN: "stars", ID: "bintang"}.For(locale),
					[]string{LocaleText{EN: "Add the number in one pod repeatedly.", ID: "Jumlahkan isi tiap kapsul secara berulang."}.For(locale)},
					diag,
					[]SolutionStep{{Text: fmt.Sprintf("%d × %d = %d", groups, perGroup, total)}})
			},
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				groups := 2 + rng.Intn(5)   // 2..6
				perGroup := 2 + rng.Intn(4) // 2..5 (max total = 30 <= 40)
				total := groups * perGroup
				items := []struct {
					icon string
					name LocaleText
				}{
					{"star", LocaleText{EN: "stars", ID: "bintang"}},
					{"planet", LocaleText{EN: "planets", ID: "planet"}},
					{"rocket", LocaleText{EN: "rockets", ID: "roket"}},
					{"gem", LocaleText{EN: "gems", ID: "permata"}},
					{"cube", LocaleText{EN: "cubes", ID: "kubus"}},
				}
				it := items[rng.Intn(len(items))]
				diag := &DiagramSpec{Type: "object_count", Params: map[string]any{"icon": it.icon, "groups": groups, "perGroup": perGroup}}
				stem := LocaleText{
					EN: fmt.Sprintf("There are %d equal pods with %d %s in each pod. How many %s are there altogether?", groups, perGroup, it.name.EN, it.name.EN),
					ID: fmt.Sprintf("Ada %d kapsul sama besar yang masing-masing berisi %d %s. Berapa jumlah %s seluruhnya?", groups, perGroup, it.name.ID, it.name.ID),
				}.For(locale)
				return buildSingleNumeric("g1_equal_groups_mul", seed, 1, "num-equal-groups",
					LocaleText{EN: "Equal Groups & Repeated Addition", ID: "Kelompok Sama & Penjumlahan Berulang"}, "SINGAPORE_MOE", 2, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", total), it.name.For(locale),
					[]string{LocaleText{EN: "Add the number in one pod repeatedly.", ID: "Jumlahkan isi tiap kapsul secara berulang."}.For(locale)},
					diag,
					[]SolutionStep{{Text: fmt.Sprintf("%d × %d = %d", groups, perGroup, total)}})
			},
		},
		{
			Code: "g1_hots_draw_diagram", Grade: 1, SkillCode: "hots-draw-diagram-g1",
			SkillName: LocaleText{EN: "Line Queue Position (Draw Diagram)", ID: "Posisi Antrean (Menggambar Diagram)"},
			TopicCode: "g1-shapes-patterns", CurriculumCode: "HOTS_WHEEL",
			Curricula: []string{"HOTS_WHEEL", "CHALLENGING_MATHS"}, Category: "HOTS", AgeBand: "6-9",
			Difficulty: 3, HeuristicCode: "DRAW_DIAGRAMS", HeuristicName: LocaleText{EN: "Draw Diagrams", ID: "Menggambar Diagram"},
			InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				name := pickName(rng)
				front := 2 + rng.Intn(4)
				back := 2 + rng.Intn(4)
				total := front + 1 + back
				stem := LocaleText{
					EN: fmt.Sprintf("In a rocket queue, %d pilots stand in front of %s and %d pilots stand behind %s. How many pilots are in the queue altogether?", front, name, back, name),
					ID: fmt.Sprintf("Dalam antrean roket, ada %d pilot di depan %s dan %d pilot di belakang %s. Berapa jumlah seluruh pilot di antrean?", front, name, back, name),
				}.For(locale)
				return buildSingleNumeric("g1_hots_draw_diagram", seed, 1, "hots-draw-diagram-g1",
					LocaleText{EN: "Line Queue Position (Draw Diagram)", ID: "Posisi Antrean (Menggambar Diagram)"}, "HOTS_WHEEL", 3,
					"DRAW_DIAGRAMS", LocaleText{EN: "Draw Diagrams", ID: "Menggambar Diagram"},
					locale, stem, fmt.Sprintf("%d", total), LocaleText{EN: "pilots", ID: "pilot"}.For(locale),
					[]string{LocaleText{EN: fmt.Sprintf("Remember to count %s too!", name), ID: fmt.Sprintf("Jangan lupa ikut menghitung %s!", name)}.For(locale)}, nil,
					[]SolutionStep{{Text: fmt.Sprintf("%d + 1 + %d = %d", front, back, total)}})
			},
		},
		{
			Code: "g1_hots_act_it_out", Grade: 1, SkillCode: "hots-act-it-out-g1",
			SkillName: LocaleText{EN: "Trading Tokens (Act It Out)", ID: "Menukar Token (Memperagakan Langkah)"},
			TopicCode: "g1-mul-div-graphs", CurriculumCode: "HOTS_WHEEL",
			Curricula: []string{"HOTS_WHEEL", "EXPLORER_SERIES"}, Category: "HOTS", AgeBand: "6-9",
			Difficulty: 3, HeuristicCode: "ACT_IT_OUT", HeuristicName: LocaleText{EN: "Act It Out", ID: "Memperagakan Langkah"},
			InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				name := pickName(rng)
				start := 4 + rng.Intn(5)
				gain := 3 + rng.Intn(4)
				give := 2 + rng.Intn(3)
				ans := start + gain - give
				stem := LocaleText{
					EN: fmt.Sprintf("%s starts with %d star cards, wins %d more cards, then gives %d cards to a teammate. How many star cards does %s have now?", name, start, gain, give, name),
					ID: fmt.Sprintf("%s memulai dengan %d kartu bintang, menang %d kartu lagi, lalu memberi %d kartu kepada temannya. Berapa kartu bintang %s sekarang?", name, start, gain, give, name),
				}.For(locale)
				return AttachStagedHints(buildSingleNumeric("g1_hots_act_it_out", seed, 1, "hots-act-it-out-g1",
					LocaleText{EN: "Trading Tokens (Act It Out)", ID: "Menukar Token (Memperagakan Langkah)"}, "HOTS_WHEEL", 3,
					"ACT_IT_OUT", LocaleText{EN: "Act It Out", ID: "Memperagakan Langkah"},
					locale, stem, fmt.Sprintf("%d", ans), LocaleText{EN: "cards", ID: "kartu"}.For(locale),
					[]string{LocaleText{EN: "Follow each step in order: add first, then subtract.", ID: "Ikuti langkah berurutan: tambah dulu, lalu kurangi."}.For(locale)}, nil,
					[]SolutionStep{{Text: fmt.Sprintf("%d + %d = %d → %d − %d = %d", start, gain, start+gain, start+gain, give, ans)}}),
					StagedHintSpec{Kind: "add_sub_two_step", A: start, B: gain, C: give})
			},
		},
		{
			Code: "g1_number_bonds_compose_10", Grade: 1, SkillCode: "num-number-bonds-10",
			SkillName:  LocaleText{EN: "Number Bonds to 10", ID: "Pasangan Bilangan 10"},
			TopicCode:  "g1-numbers-10",
			Curricula:  []string{"SINGAPORE_MOE", "KURIKULUM_MERDEKA", "CAMBRIDGE_0096"},
			Category:   "CORE",
			Difficulty: 1, InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				have := rng.Intn(11)
				need := 10 - have
				it := items[rng.Intn(len(items))]
				mode := rng.Intn(3)
				var stem LocaleText
				switch mode {
				case 0:
					stem = LocaleText{
						EN: fmt.Sprintf("%s. How many more %s are needed to make 10? (%d + ? = 10)", it.enThereIs(have), it.enPlural, have),
						ID: fmt.Sprintf("Ada %s. Berapa %s lagi yang dibutuhkan agar menjadi 10? (%d + ? = 10)", it.idCount(have), it.id, have),
					}
				case 1:
					stem = LocaleText{
						EN: fmt.Sprintf("A tray holds 10 %s. %s in the tray now. How many more %s are needed to make 10? (%d + ? = 10)", it.enPlural, it.enThereIs(have), it.enPlural, have),
						ID: fmt.Sprintf("Sebuah baki dapat menampung 10 %s. Sekarang ada %s di baki. Berapa %s lagi yang dibutuhkan agar menjadi 10? (%d + ? = 10)", it.id, it.idCount(have), it.id, have),
					}
				default:
					stem = LocaleText{
						EN: fmt.Sprintf("How many more %s make 10 with %s? (%d + ? = 10)", it.enPlural, it.enCount(have), have),
						ID: fmt.Sprintf("Berapa %s lagi yang membuat 10 bersama %s? (%d + ? = 10)", it.id, it.idCount(have), have),
					}
				}
				var diag *DiagramSpec
				if need != have {
					diag = &DiagramSpec{Type: "object_count", Params: map[string]any{"icon": it.icon, "count": have}}
				}
				return AttachStagedHints(buildSingleNumeric("g1_number_bonds_compose_10", seed, 1, "num-number-bonds-10",
					LocaleText{EN: "Number Bonds to 10", ID: "Pasangan Bilangan 10"}, "SINGAPORE_MOE", 1, "", LocaleText{},
					locale, stem.For(locale), fmt.Sprintf("%d", need), LocaleText{EN: it.enPlural, ID: it.id}.For(locale),
					[]string{LocaleText{EN: "Count on from the group you have to 10.", ID: "Hitung maju dari kelompok yang sudah ada sampai 10."}.For(locale)},
					diag,
					[]SolutionStep{
						{Text: LocaleText{EN: fmt.Sprintf("Start with %d and count on to 10.", have), ID: fmt.Sprintf("Mulai dari %d lalu hitung maju sampai 10.", have)}.For(locale)},
						{Text: fmt.Sprintf("%d + %d = 10", have, need)},
					}), StagedHintSpec{Kind: "number_bond", A: have, Target: 10})
			},
		},
		{
			Code: "g1_missing_part_10", Grade: 1, SkillCode: "num-missing-part-10",
			SkillName:  LocaleText{EN: "Missing Part within 10", ID: "Bagian yang Hilang sampai 10"},
			TopicCode:  "g1-numbers-10",
			Curricula:  []string{"SINGAPORE_MOE", "KURIKULUM_MERDEKA", "CAMBRIDGE_0096"},
			Category:   "CORE",
			Difficulty: 2, InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				whole := rng.Intn(11)
				known := rng.Intn(whole + 1)
				missing := whole - known
				it := items[rng.Intn(len(items))]
				mode := rng.Intn(3)
				var stem LocaleText
				switch mode {
				case 0:
					shownClause := fmt.Sprintf("%d of them are shown", known)
					if known == 1 {
						shownClause = "1 of them is shown"
					}
					stem = LocaleText{
						EN: fmt.Sprintf("A group has %s in all. %s. How many %s are hidden? (%d + ? = %d)", it.enCount(whole), shownClause, it.enPlural, known, whole),
						ID: fmt.Sprintf("Ada %s semuanya. %d di antaranya terlihat. Berapa %s yang tersembunyi? (%d + ? = %d)", it.idCount(whole), known, it.id, known, whole),
					}
				case 1:
					stem = LocaleText{
						EN: fmt.Sprintf("The whole is %d. One part is %d. What is the missing part? (%d + ? = %d)", whole, known, known, whole),
						ID: fmt.Sprintf("Keseluruhannya %d. Satu bagian %d. Berapa bagian yang hilang? (%d + ? = %d)", whole, known, known, whole),
					}
				default:
					stem = LocaleText{
						EN: fmt.Sprintf("Fill in the missing part: %s plus what makes %d? (%d + ? = %d)", it.enCount(known), whole, known, whole),
						ID: fmt.Sprintf("Isi bagian yang hilang: %s ditambah berapa menjadi %d? (%d + ? = %d)", it.idCount(known), whole, known, whole),
					}
				}
				var diag *DiagramSpec
				if missing != known {
					diag = &DiagramSpec{Type: "object_count", Params: map[string]any{"icon": it.icon, "count": known}}
				}
				return AttachStagedHints(buildSingleNumeric("g1_missing_part_10", seed, 1, "num-missing-part-10",
					LocaleText{EN: "Missing Part within 10", ID: "Bagian yang Hilang sampai 10"}, "SINGAPORE_MOE", 2, "", LocaleText{},
					locale, stem.For(locale), fmt.Sprintf("%d", missing), LocaleText{EN: it.enPlural, ID: it.id}.For(locale),
					[]string{LocaleText{EN: "Find the part that is missing from the whole.", ID: "Cari bagian yang hilang dari keseluruhan."}.For(locale)},
					diag,
					[]SolutionStep{
						{Text: LocaleText{EN: fmt.Sprintf("The whole is %d and the known part is %d.", whole, known), ID: fmt.Sprintf("Keseluruhannya %d dan bagian yang diketahui %d.", whole, known)}.For(locale)},
						{Text: fmt.Sprintf("%d − %d = %d", whole, known, missing)},
					}), StagedHintSpec{Kind: "missing_addend", A: known, Target: whole})
			},
		},
		{
			Code: "g1_sub_within_10_take_away", Grade: 1, SkillCode: "num-sub-within-10",
			SkillName:  LocaleText{EN: "Subtraction within 10", ID: "Pengurangan sampai 10"},
			TopicCode:  "g1-add-sub",
			Curricula:  []string{"SINGAPORE_MOE", "KURIKULUM_MERDEKA", "CAMBRIDGE_0096"},
			Category:   "CORE",
			Difficulty: 1, InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				total := rng.Intn(11)
				away := rng.Intn(total + 1)
				ans := total - away
				it := items[rng.Intn(len(items))]
				mode := rng.Intn(3)
				var stem LocaleText
				switch mode {
				case 0:
					verb := "are"
					if away == 1 {
						verb = "is"
					}
					stem = LocaleText{
						EN: fmt.Sprintf("%s. %s %s taken away. How many %s are left? (%d − %d = ?)", it.enThereIs(total), it.enCount(away), verb, it.enPlural, total, away),
						ID: fmt.Sprintf("Ada %s. %s diambil. Berapa %s yang tersisa? (%d − %d = ?)", it.idCount(total), it.idCount(away), it.id, total, away),
					}
				case 1:
					stem = LocaleText{
						EN: fmt.Sprintf("Start with %s and take away %s. How many %s are left? (%d − %d = ?)", it.enCount(total), it.enCount(away), it.enPlural, total, away),
						ID: fmt.Sprintf("Mulai dengan %s lalu ambil %s. Berapa %s yang tersisa? (%d − %d = ?)", it.idCount(total), it.idCount(away), it.id, total, away),
					}
				default:
					stem = LocaleText{
						EN: fmt.Sprintf("Work out %d − %d. How many %s are left? (%d − %d = ?)", total, away, it.enPlural, total, away),
						ID: fmt.Sprintf("Hitung %d − %d. Berapa %s yang tersisa? (%d − %d = ?)", total, away, it.id, total, away),
					}
				}
				var diag *DiagramSpec
				if away > 0 && total > 0 {
					diag = &DiagramSpec{Type: "object_count", Params: map[string]any{"icon": it.icon, "count": total}}
				}
				return buildSingleNumeric("g1_sub_within_10_take_away", seed, 1, "num-sub-within-10",
					LocaleText{EN: "Subtraction within 10", ID: "Pengurangan sampai 10"}, "KURIKULUM_MERDEKA", 1, "", LocaleText{},
					locale, stem.For(locale), fmt.Sprintf("%d", ans), LocaleText{EN: it.enPlural, ID: it.id}.For(locale),
					[]string{LocaleText{EN: "Count back by the number taken away.", ID: "Hitung mundur sebanyak benda yang diambil."}.For(locale)},
					diag,
					[]SolutionStep{
						{Text: LocaleText{EN: fmt.Sprintf("Start with %d and take away %d.", total, away), ID: fmt.Sprintf("Mulai dari %d lalu ambil %d.", total, away)}.For(locale)},
						{Text: fmt.Sprintf("%d − %d = %d", total, away, ans)},
					})
			},
		},
		{
			Code: "g1_fact_family_10", Grade: 1, SkillCode: "num-fact-family-10",
			SkillName:  LocaleText{EN: "Addition & Subtraction Fact Families", ID: "Keluarga Fakta Penjumlahan & Pengurangan"},
			TopicCode:  "g1-add-sub",
			Curricula:  []string{"SINGAPORE_MOE", "KURIKULUM_MERDEKA", "CAMBRIDGE_0096"},
			Category:   "CORE",
			Difficulty: 2, InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				whole := rng.Intn(11)
				known := rng.Intn(whole + 1)
				missing := whole - known
				it := items[rng.Intn(len(items))]
				mode := rng.Intn(3)
				var stem LocaleText
				switch mode {
				case 0:
					stem = LocaleText{
						EN: fmt.Sprintf("Fact family: %d + ? = %d and %d − %d = ?. Both blanks are the same number. What is it?", known, whole, whole, known),
						ID: fmt.Sprintf("Keluarga fakta: %d + ? = %d dan %d − %d = ?. Kedua titik-titik berisi bilangan yang sama. Berapa bilangan itu?", known, whole, whole, known),
					}
				case 1:
					stem = LocaleText{
						EN: fmt.Sprintf("Use the related facts: %d + ? = %d and %d − ? = %d. Both blanks are the same number. What is it?", known, whole, whole, known),
						ID: fmt.Sprintf("Gunakan fakta terkait: %d + ? = %d dan %d − ? = %d. Kedua titik-titik berisi bilangan yang sama. Berapa bilangan itu?", known, whole, whole, known),
					}
				default:
					stem = LocaleText{
						EN: fmt.Sprintf("Complete the fact family: %d − %d = ? and %d + ? = %d. Both blanks are the same number. What is it?", whole, known, known, whole),
						ID: fmt.Sprintf("Lengkapi keluarga fakta: %d − %d = ? dan %d + ? = %d. Kedua titik-titik berisi bilangan yang sama. Berapa bilangan itu?", whole, known, known, whole),
					}
				}
				return AttachStagedHints(buildSingleNumeric("g1_fact_family_10", seed, 1, "num-fact-family-10",
					LocaleText{EN: "Addition & Subtraction Fact Families", ID: "Keluarga Fakta Penjumlahan & Pengurangan"}, "SINGAPORE_MOE", 2, "", LocaleText{},
					locale, stem.For(locale), fmt.Sprintf("%d", missing), LocaleText{EN: it.enPlural, ID: it.id}.For(locale),
					[]string{LocaleText{EN: "Use the addition fact to check the subtraction fact.", ID: "Gunakan fakta penjumlahan untuk memeriksa fakta pengurangan."}.For(locale)},
					nil,
					[]SolutionStep{
						{Text: LocaleText{EN: fmt.Sprintf("The whole is %d and one part is %d.", whole, known), ID: fmt.Sprintf("Keseluruhannya %d dan satu bagiannya %d.", whole, known)}.For(locale)},
						{Text: LocaleText{
							EN: fmt.Sprintf("%d + %d = %d and %d − %d = %d", known, missing, whole, whole, known, missing),
							ID: fmt.Sprintf("%d + %d = %d dan %d − %d = %d", known, missing, whole, whole, known, missing),
						}.For(locale)},
					}), StagedHintSpec{Kind: "missing_addend", A: known, Target: whole})
			},
		},
	}
}
