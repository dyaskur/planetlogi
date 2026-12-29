package mathengine

import (
	"fmt"
	"math/rand"
)

func grade5ExpandedTemplates() []TemplateMeta {
	return []TemplateMeta{
		{
			Code: "g5_mean_recover_total", Grade: 5, SkillCode: "data-mean-total",
			SkillName: LocaleText{EN: "Recover a Total from a Mean", ID: "Mencari Total dari Rata-rata"},
			TopicCode: "g5-average-hots", CurriculumCode: "SINGAPORE_MOE",
			Curricula: []string{"SINGAPORE_MOE", "CAMBRIDGE_0096"}, Category: "CORE", Difficulty: 3, InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				count, mean := 3+rng.Intn(5), 4+rng.Intn(17)
				stem := LocaleText{EN: fmt.Sprintf("The mean of %d scores is %d points. What is the total score in points?", count, mean), ID: fmt.Sprintf("Rata-rata %d nilai adalah %d poin. Berapa jumlah seluruh nilai dalam poin?", count, mean)}.For(locale)
				return buildSingleNumeric("g5_mean_recover_total", seed, 5, "data-mean-total", LocaleText{EN: "Recover a Total from a Mean", ID: "Mencari Total dari Rata-rata"}, "SINGAPORE_MOE", 3, "", LocaleText{}, locale, stem, fmt.Sprint(count*mean), LocaleText{EN: "points", ID: "poin"}.For(locale), []string{LocaleText{EN: "Multiply the mean by the number of scores.", ID: "Kalikan rata-rata dengan banyak nilai."}.For(locale)}, nil, []SolutionStep{{Text: fmt.Sprintf("%d × %d = %d", mean, count, count*mean)}})
			},
		},
		{
			Code: "g5_mean_add_value", Grade: 5, SkillCode: "data-mean-add-value",
			SkillName: LocaleText{EN: "Update a Mean after Adding a Value", ID: "Mengubah Rata-rata setelah Menambah Data"},
			TopicCode: "g5-average-hots", CurriculumCode: "SINGAPORE_MOE",
			Curricula: []string{"SINGAPORE_MOE", "CAMBRIDGE_0096"}, Category: "CORE", Difficulty: 3, InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				count, mean := 3+rng.Intn(4), 6+rng.Intn(14)
				deltas := []int{-3, -2, -1, 1, 2, 3, 4}
				delta := deltas[rng.Intn(len(deltas))]
				added := mean + delta*(count+1)
				if added < 0 {
					delta = -delta
					added = mean + delta*(count+1)
				}
				stem := LocaleText{EN: fmt.Sprintf("The mean of %d scores is %d points. A new score of %d points is added. What is the new mean in points?", count, mean, added), ID: fmt.Sprintf("Rata-rata %d nilai adalah %d poin. Nilai baru sebesar %d poin ditambahkan. Berapa rata-rata baru dalam poin?", count, mean, added)}.For(locale)
				answer := (count*mean + added) / (count + 1)
				return buildSingleNumeric("g5_mean_add_value", seed, 5, "data-mean-add-value", LocaleText{EN: "Update a Mean after Adding a Value", ID: "Mengubah Rata-rata setelah Menambah Data"}, "SINGAPORE_MOE", 3, "", LocaleText{}, locale, stem, fmt.Sprint(answer), LocaleText{EN: "points", ID: "poin"}.For(locale), []string{LocaleText{EN: "Find the original total, add the new score, then divide by the new count.", ID: "Cari jumlah semula, tambahkan nilai baru, lalu bagi dengan banyak data yang baru."}.For(locale)}, nil, []SolutionStep{{Text: fmt.Sprintf("(%d × %d + %d) ÷ %d = %d", count, mean, added, count+1, answer)}})
			},
		},

		{
			Code: "g5_millions_place_value", Grade: 5, SkillCode: "num-millions-pv",
			SkillName: LocaleText{EN: "Numbers up to 10 Million", ID: "Bilangan sampai 10 Juta"},
			TopicCode: "g5-whole-ops", CurriculumCode: "SINGAPORE_MOE",
			Curricula: []string{"SINGAPORE_MOE", "KURIKULUM_MERDEKA", "CAMBRIDGE_0096"}, Category: "CORE",
			Difficulty: 2, InputType: InputSingleNumeric,
			Version: 2,
			LegacyGenerate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				m := 2 + rng.Intn(7)
				pickOther := func() int {
					d := rng.Intn(9)
					if d >= m {
						return d + 1
					}
					return d
				}
				rest := pickOther()*100000 + pickOther()*10000 + pickOther()*1000 + pickOther()*100 + pickOther()*10 + pickOther()
				num := m*1000000 + rest
				ans := m * 1000000
				stem := LocaleText{
					EN: fmt.Sprintf("What is the value of the digit %d in %d?", m, num),
					ID: fmt.Sprintf("Berapa nilai angka %d pada bilangan %d?", m, num),
				}.For(locale)
				return buildSingleNumeric("g5_millions_place_value", seed, 5, "num-millions-pv",
					LocaleText{EN: "Numbers up to 10 Million", ID: "Bilangan sampai 10 Juta"}, "SINGAPORE_MOE", 2, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", ans), "",
					[]string{LocaleText{EN: "The millions place has 6 zeros after the digit.", ID: "Nilai tempat jutaan diikuti 6 angka di belakangnya."}.For(locale)}, nil,
					[]SolutionStep{{Text: fmt.Sprintf("%d × 1000000 = %d", m, ans)}})
			},
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				spec := generatePlaceValueSpec(rng, 7)
				stem := LocaleText{
					EN: fmt.Sprintf("What is the value of the digit %d in %s?", spec.Digit, formatLocaleInt(spec.Number, "en")),
					ID: fmt.Sprintf("Berapa nilai angka %d pada bilangan %s?", spec.Digit, formatLocaleInt(spec.Number, "id")),
				}.For(locale)
				return buildSingleNumeric("g5_millions_place_value", seed, 5, "num-millions-pv",
					LocaleText{EN: "Numbers up to 10 Million", ID: "Bilangan sampai 10 Juta"}, "SINGAPORE_MOE", 2, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", spec.Answer), "",
					[]string{spec.Hint().For(locale)}, nil,
					[]SolutionStep{{Text: spec.Step().For(locale)}})
			},
		},
		{
			Code: "g5_order_ops_brackets", Grade: 5, SkillCode: "num-order-ops-brackets",
			SkillName: LocaleText{EN: "Order of Operations with Brackets", ID: "Urutan Operasi dengan Tanda Kurung"},
			TopicCode: "g5-whole-ops", CurriculumCode: "SINGAPORE_MOE",
			Curricula: []string{"SINGAPORE_MOE", "KURIKULUM_MERDEKA", "CAMBRIDGE_0096"}, Category: "CORE",
			Difficulty: 3, InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				a := 8 + rng.Intn(12)
				b := 4 + rng.Intn(8)
				c := 2 + rng.Intn(4)
				d := 3 + rng.Intn(6)
				ans := (a+b)*c - d
				stem := LocaleText{
					EN: fmt.Sprintf("Evaluate: (%d + %d) × %d − %d = ?", a, b, c, d),
					ID: fmt.Sprintf("Hitung: (%d + %d) × %d − %d = ?", a, b, c, d),
				}.For(locale)
				return buildSingleNumeric("g5_order_ops_brackets", seed, 5, "num-order-ops-brackets",
					LocaleText{EN: "Order of Operations with Brackets", ID: "Urutan Operasi dengan Tanda Kurung"}, "SINGAPORE_MOE", 3, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", ans), "",
					[]string{LocaleText{EN: "Brackets first, then multiply, then subtract.", ID: "Kerjakan tanda kurung dulu, lalu perkalian, lalu pengurangan."}.For(locale)}, nil,
					[]SolutionStep{{Text: fmt.Sprintf("%d × %d − %d = %d − %d = %d", a+b, c, d, (a+b)*c, d, ans)}})
			},
		},
		{
			Code: "g5_sub_unlike_fractions", Grade: 5, SkillCode: "frac-sub-unlike",
			SkillName: LocaleText{EN: "Subtract Unlike Fractions", ID: "Pengurangan Pecahan Beda Penyebut"},
			TopicCode: "g5-fractions-decimals", CurriculumCode: "SINGAPORE_MOE",
			Curricula: []string{"SINGAPORE_MOE", "KURIKULUM_MERDEKA", "CAMBRIDGE_0096"}, Category: "CORE",
			Difficulty: 3, InputType: InputFraction, Version: 2,
			LegacyGenerate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				pairs := [][4]int{{3, 4, 1, 3}, {5, 6, 1, 4}, {7, 8, 1, 3}, {4, 5, 1, 2}, {2, 3, 1, 4}}
				p := pairs[rng.Intn(len(pairs))]
				num := p[0]*p[3] - p[2]*p[1]
				den := p[1] * p[3]
				g := gcd(num, den)
				stem := LocaleText{
					EN: fmt.Sprintf("Subtract: %d/%d − %d/%d = ?", p[0], p[1], p[2], p[3]),
					ID: fmt.Sprintf("Kurangkan: %d/%d − %d/%d = ?", p[0], p[1], p[2], p[3]),
				}.For(locale)
				return AttachStagedHints(buildFraction("g5_sub_unlike_fractions", seed, 5, "frac-sub-unlike",
					LocaleText{EN: "Subtract Unlike Fractions", ID: "Pengurangan Pecahan Beda Penyebut"}, "SINGAPORE_MOE", 3, locale, stem, num/g, den/g,
					[]string{LocaleText{EN: "Find a common denominator before subtracting.", ID: "Samakan penyebut dengan KPK sebelum mengurangkan."}.For(locale)},
					[]SolutionStep{{Text: fmt.Sprintf("%d/%d − %d/%d = %d/%d", p[0]*p[3], den, p[2]*p[1], den, num/g, den/g)}}),
					StagedHintSpec{Kind: "frac_sub_unlike", N1: p[0], D1: p[1], N2: p[2], D2: p[3]})
			},
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				dens := []int{2, 3, 4, 5, 6, 8, 9, 10, 12}
				var a, b, c, d int
				for {
					b = dens[rng.Intn(len(dens))]
					d = dens[rng.Intn(len(dens))]
					if b == d {
						continue
					}
					common := (b * d) / gcd(b, d)
					if common > 36 {
						continue
					}
					a = 1 + rng.Intn(b-1)
					c = 1 + rng.Intn(d-1)
					if gcd(a, b) != 1 || gcd(c, d) != 1 {
						continue
					}
					if a*d > c*b {
						break
					}
				}
				commonDen := (b * d) / gcd(b, d)
				n1 := a * (commonDen / b)
				n2 := c * (commonDen / d)
				num := n1 - n2
				g := gcd(num, commonDen)
				stem := LocaleText{
					EN: fmt.Sprintf("Subtract: %d/%d − %d/%d = ?", a, b, c, d),
					ID: fmt.Sprintf("Kurangkan: %d/%d − %d/%d = ?", a, b, c, d),
				}.For(locale)
				return AttachStagedHints(buildFraction("g5_sub_unlike_fractions", seed, 5, "frac-sub-unlike",
					LocaleText{EN: "Subtract Unlike Fractions", ID: "Pengurangan Pecahan Beda Penyebut"}, "SINGAPORE_MOE", 3, locale, stem, num/g, commonDen/g,
					[]string{LocaleText{EN: fmt.Sprintf("Find a common denominator (%d) before subtracting.", commonDen), ID: fmt.Sprintf("Samakan penyebut (%d) sebelum mengurangkan.", commonDen)}.For(locale)},
					[]SolutionStep{{Text: fmt.Sprintf("%d/%d − %d/%d = %s", n1, commonDen, n2, commonDen, simplifiedText(num, commonDen))}}),
					StagedHintSpec{Kind: "frac_sub_unlike", N1: a, D1: b, N2: c, D2: d})
			},
		},
		{
			Code: "g5_mul_fraction_whole", Grade: 5, SkillCode: "frac-mul-whole",
			SkillName: LocaleText{EN: "Multiply Fraction by Whole Number", ID: "Perkalian Pecahan dengan Bilangan Bulat"},
			TopicCode: "g5-fractions-decimals", CurriculumCode: "KURIKULUM_MERDEKA",
			Curricula: []string{"KURIKULUM_MERDEKA", "SINGAPORE_MOE"}, Category: "CORE",
			Difficulty: 3, InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				den := 3 + rng.Intn(4)
				num := 1 + rng.Intn(den-1)
				mult := 3 + rng.Intn(5)
				whole := den * mult
				ans := num * mult
				stem := LocaleText{
					EN: fmt.Sprintf("Calculate %d/%d × %d = ?", num, den, whole),
					ID: fmt.Sprintf("Hitung %d/%d × %d = ?", num, den, whole),
				}.For(locale)
				return AttachStagedHints(buildSingleNumeric("g5_mul_fraction_whole", seed, 5, "frac-mul-whole",
					LocaleText{EN: "Multiply Fraction by Whole Number", ID: "Perkalian Pecahan dengan Bilangan Bulat"}, "KURIKULUM_MERDEKA", 3, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", ans), "",
					[]string{LocaleText{EN: fmt.Sprintf("Divide %d by %d first, then multiply by %d.", whole, den, num), ID: fmt.Sprintf("Bagi %d dengan %d dulu, lalu kalikan %d.", whole, den, num)}.For(locale)}, nil,
					[]SolutionStep{{Text: fmt.Sprintf("%d × (%d ÷ %d) = %d × %d = %d", num, whole, den, num, mult, ans)}}),
					StagedHintSpec{Kind: "frac_mul_whole", N1: num, D1: den, Total: whole})
			},
		},
		{
			Code: "g5_mul_two_fractions", Grade: 5, SkillCode: "frac-mul-fractions",
			SkillName: LocaleText{EN: "Multiply Two Fractions", ID: "Perkalian Dua Pecahan"},
			TopicCode: "g5-fractions-decimals", CurriculumCode: "CAMBRIDGE_0096",
			Curricula: []string{"CAMBRIDGE_0096", "SINGAPORE_MOE", "KURIKULUM_MERDEKA"}, Category: "CORE",
			Difficulty: 3, InputType: InputFraction,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				a := 1 + rng.Intn(3)
				b := 4 + rng.Intn(3)
				c := 1 + rng.Intn(3)
				d := 3 + rng.Intn(4)
				num := a * c
				den := b * d
				g := gcd(num, den)
				stem := LocaleText{
					EN: fmt.Sprintf("Multiply: (%d/%d) × (%d/%d) = ?", a, b, c, d),
					ID: fmt.Sprintf("Kalikan: (%d/%d) × (%d/%d) = ?", a, b, c, d),
				}.For(locale)
				return AttachStagedHints(buildFraction("g5_mul_two_fractions", seed, 5, "frac-mul-fractions",
					LocaleText{EN: "Multiply Two Fractions", ID: "Perkalian Dua Pecahan"}, "CAMBRIDGE_0096", 3, locale, stem, num/g, den/g,
					[]string{LocaleText{EN: "Multiply numerator by numerator and denominator by denominator.", ID: "Kalikan pembilang dengan pembilang dan penyebut dengan penyebut."}.For(locale)},
					[]SolutionStep{{Text: fmt.Sprintf("%d/%d = %d/%d", num, den, num/g, den/g)}}),
					StagedHintSpec{Kind: "frac_mul", N1: a, D1: b, N2: c, D2: d})
			},
		},
		{
			Code: "g5_dec_mul_pow10", Grade: 5, SkillCode: "dec-mul-pow10",
			SkillName: LocaleText{EN: "Multiply Decimals by 10/100/1000", ID: "Perkalian Desimal dengan 10/100/1000"},
			TopicCode: "g5-fractions-decimals", CurriculumCode: "SINGAPORE_MOE",
			Curricula: []string{"SINGAPORE_MOE", "CAMBRIDGE_0096", "KURIKULUM_MERDEKA"}, Category: "CORE",
			Difficulty: 2, InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				pows := []int{10, 100, 1000}
				p := pows[rng.Intn(len(pows))]
				hundredths := 125 + rng.Intn(350)
				ans := float64(hundredths) * float64(p) / 100.0
				ansStr := trimTrailingDecimalZeros(fmt.Sprintf("%.2f", ans))
				if p >= 100 {
					ansStr = fmt.Sprintf("%d", int(ans))
				}
				dStr := fmt.Sprintf("%d.%02d", hundredths/100, hundredths%100)
				if locale == "id" {
					dStr = fmt.Sprintf("%d,%02d", hundredths/100, hundredths%100)
				}
				stem := LocaleText{
					EN: fmt.Sprintf("Calculate %s × %d = ?", dStr, p),
					ID: fmt.Sprintf("Hitung %s × %d = ?", dStr, p),
				}.For(locale)
				stepEN := fmt.Sprintf("%s × %d = %s", fmt.Sprintf("%d.%02d", hundredths/100, hundredths%100), p, ansStr)
				stepID := fmt.Sprintf("%s × %d = %s", formatLocaleDecimal(fmt.Sprintf("%d,%02d", hundredths/100, hundredths%100), "id"), p, formatLocaleDecimal(ansStr, "id"))
				return buildSingleNumeric("g5_dec_mul_pow10", seed, 5, "dec-mul-pow10",
					LocaleText{EN: "Multiply Decimals by 10/100/1000", ID: "Perkalian Desimal dengan 10/100/1000"}, "SINGAPORE_MOE", 2, "", LocaleText{},
					locale, stem, ansStr, "",
					[]string{LocaleText{EN: "Shift the decimal point right by the number of zeros.", ID: "Geser tanda desimal ke kanan sesuai banyak nol."}.For(locale)}, nil,
					[]SolutionStep{{Text: LocaleText{EN: stepEN, ID: stepID}.For(locale)}})
			},
		},
		{
			Code: "g5_dec_div_pow10", Grade: 5, SkillCode: "dec-div-pow10",
			SkillName: LocaleText{EN: "Divide Decimals by 10 or 100", ID: "Pembagian Desimal dengan 10 atau 100"},
			TopicCode: "g5-fractions-decimals", CurriculumCode: "CAMBRIDGE_0096",
			Curricula: []string{"CAMBRIDGE_0096", "SINGAPORE_MOE"}, Category: "CORE",
			Difficulty: 3, InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				n := 12 + rng.Intn(85)
				is100 := rng.Intn(2) == 1
				div := 10
				ans := trimTrailingDecimalZeros(fmt.Sprintf("%d.%d", n/10, n%10))
				if is100 {
					div = 100
					ans = trimTrailingDecimalZeros(fmt.Sprintf("0.%02d", n))
				}
				stem := LocaleText{
					EN: fmt.Sprintf("Calculate %d ÷ %d = ?", n, div),
					ID: fmt.Sprintf("Hitung %d ÷ %d = ?", n, div),
				}.For(locale)
				return buildSingleNumeric("g5_dec_div_pow10", seed, 5, "dec-div-pow10",
					LocaleText{EN: "Divide Decimals by 10 or 100", ID: "Pembagian Desimal dengan 10 atau 100"}, "CAMBRIDGE_0096", 3, "", LocaleText{},
					locale, stem, ans, "",
					[]string{LocaleText{EN: "Shift the decimal point left by the number of zeros.", ID: "Geser tanda desimal ke kiri sesuai banyak nol."}.For(locale)}, nil,
					[]SolutionStep{{Text: LocaleText{
						EN: fmt.Sprintf("%d ÷ %d = %s", n, div, ans),
						ID: fmt.Sprintf("%d ÷ %d = %s", n, div, formatLocaleDecimal(ans, "id")),
					}.For(locale)}})
			},
		},
		{
			Code: "g5_frac_to_percent", Grade: 5, SkillCode: "pct-from-fraction",
			SkillName: LocaleText{EN: "Convert Fraction to Percentage", ID: "Ubah Pecahan ke Persentase"},
			TopicCode: "g5-percentage", CurriculumCode: "SINGAPORE_MOE",
			Curricula: []string{"SINGAPORE_MOE", "KURIKULUM_MERDEKA", "CAMBRIDGE_0096"}, Category: "CORE",
			Difficulty: 3, InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				dens := []int{4, 5, 10, 20, 25}
				den := dens[rng.Intn(len(dens))]
				num := 1 + rng.Intn(den-1)
				pct := num * (100 / den)
				stem := LocaleText{
					EN: fmt.Sprintf("Convert %d/%d into a percentage.", num, den),
					ID: fmt.Sprintf("Ubah pecahan %d/%d menjadi bentuk persen.", num, den),
				}.For(locale)
				return AttachStagedHints(buildSingleNumeric("g5_frac_to_percent", seed, 5, "pct-from-fraction",
					LocaleText{EN: "Convert Fraction to Percentage", ID: "Ubah Pecahan ke Persentase"}, "SINGAPORE_MOE", 3, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", pct), "%",
					[]string{LocaleText{EN: "Multiply the fraction by 100%.", ID: "Kalikan pecahan dengan 100%."}.For(locale)}, nil,
					[]SolutionStep{{Text: fmt.Sprintf("(%d/%d) × 100%% = %d%%", num, den, pct)}}),
					StagedHintSpec{Kind: "frac_to_percent", N1: num, D1: den})
			},
		},
		{
			Code: "g5_percent_of_quantity", Grade: 5, SkillCode: "pct-of-quantity",
			SkillName: LocaleText{EN: "Percentage of a Quantity", ID: "Persentase dari Suatu Nilai"},
			TopicCode: "g5-percentage", CurriculumCode: "KURIKULUM_MERDEKA",
			Curricula: []string{"KURIKULUM_MERDEKA", "SINGAPORE_MOE", "CAMBRIDGE_0096"}, Category: "CORE",
			Difficulty: 3, InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				pcts := []int{10, 20, 25, 40, 50, 75}
				pct := pcts[rng.Intn(len(pcts))]
				total := (2 + rng.Intn(6)) * 40
				ans := total * pct / 100
				stem := LocaleText{
					EN: fmt.Sprintf("Find %d%% of %d.", pct, total),
					ID: fmt.Sprintf("Hitung %d%% dari %d.", pct, total),
				}.For(locale)
				return buildSingleNumeric("g5_percent_of_quantity", seed, 5, "pct-of-quantity",
					LocaleText{EN: "Percentage of a Quantity", ID: "Persentase dari Suatu Nilai"}, "KURIKULUM_MERDEKA", 3, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", ans), "",
					[]string{LocaleText{EN: fmt.Sprintf("Compute (%d/100) × %d.", pct, total), ID: fmt.Sprintf("Hitung (%d/100) × %d.", pct, total)}.For(locale)}, nil,
					[]SolutionStep{{Text: fmt.Sprintf("(%d × %d) ÷ 100 = %d", pct, total, ans)}})
			},
		},
		{
			Code: "g5_percent_tax_total", Grade: 5, SkillCode: "pct-tax-total",
			SkillName: LocaleText{EN: "Price Including Tax", ID: "Harga Termasuk Pajak"},
			TopicCode: "g5-percentage", CurriculumCode: "EXPLORER_SERIES",
			Curricula: []string{"EXPLORER_SERIES", "SINGAPORE_MOE"}, Category: "EXPLORER",
			Difficulty: 4, InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				base := (4 + rng.Intn(10)) * 50
				taxPct := 10
				tax := base * taxPct / 100
				total := base + tax
				stem := LocaleText{
					EN: fmt.Sprintf("A star drone costs %d Astro Coins before a %d%% tax. What is the total price including tax?", base, taxPct),
					ID: fmt.Sprintf("Drone bintang berharga %d Koin Astro sebelum pajak %d%%. Berapa harga total termasuk pajak?", base, taxPct),
				}.For(locale)
				return buildSingleNumeric("g5_percent_tax_total", seed, 5, "pct-tax-total",
					LocaleText{EN: "Price Including Tax", ID: "Harga Termasuk Pajak"}, "EXPLORER_SERIES", 4, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", total), LocaleText{EN: "coins", ID: "koin"}.For(locale),
					[]string{LocaleText{EN: "Find 10% tax and add it to the original price.", ID: "Cari pajak 10% lalu tambahkan ke harga awal."}.For(locale)}, nil,
					[]SolutionStep{{Text: LocaleText{
						EN: fmt.Sprintf("Tax = %d → Total = %d + %d = %d", tax, base, tax, total),
						ID: fmt.Sprintf("Pajak = %d → Total = %d + %d = %d", tax, base, tax, total),
					}.For(locale)}})
			},
		},
		{
			Code: "g5_equiv_ratio_missing", Grade: 5, SkillCode: "ratio-equivalent-missing",
			SkillName: LocaleText{EN: "Equivalent Ratios (Find Missing)", ID: "Rasio Senilai"},
			TopicCode: "g5-ratio-rate", CurriculumCode: "SINGAPORE_MOE",
			Curricula: []string{"SINGAPORE_MOE", "CAMBRIDGE_0096", "KURIKULUM_MERDEKA"}, Category: "CORE",
			Difficulty: 3, InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				a := 2 + rng.Intn(4)
				b := a + 1 + rng.Intn(4)
				k := 3 + rng.Intn(5)
				ans := b * k
				stem := LocaleText{
					EN: fmt.Sprintf("If %d : %d = %d : ?, find the missing number.", a, b, a*k),
					ID: fmt.Sprintf("Jika %d : %d = %d : ?, tentukan bilangan yang hilang.", a, b, a*k),
				}.For(locale)
				return buildSingleNumeric("g5_equiv_ratio_missing", seed, 5, "ratio-equivalent-missing",
					LocaleText{EN: "Equivalent Ratios (Find Missing)", ID: "Rasio Senilai"}, "SINGAPORE_MOE", 3, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", ans), "",
					[]string{LocaleText{EN: fmt.Sprintf("Both terms are multiplied by %d.", k), ID: fmt.Sprintf("Kedua suku dikalikan %d.", k)}.For(locale)}, nil,
					[]SolutionStep{{Text: fmt.Sprintf("%d × %d = %d", b, k, ans)}})
			},
		},
		{
			Code: "g5_three_part_ratio", Grade: 5, SkillCode: "ratio-three-quantities",
			SkillName: LocaleText{EN: "Three-Quantity Ratio Sharing", ID: "Rasio Tiga Kuantitas"},
			TopicCode: "g5-ratio-rate", CurriculumCode: "CHALLENGING_MATHS",
			Curricula: []string{"CHALLENGING_MATHS", "SINGAPORE_MOE", "HOTS_WHEEL"}, Category: "WORD_PROBLEM", AgeBand: "8-11",
			HeuristicCode: "DRAW_MODELS", HeuristicName: LocaleText{EN: "Draw Models", ID: "Menggambar Model Batang"},
			Difficulty: 4, InputType: InputSingleNumeric, Version: 2,
			LegacyGenerate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				unit := 4 + rng.Intn(7)
				r1, r2, r3 := 2, 3, 5
				total := (r1 + r2 + r3) * unit
				ans := r3 * unit
				stem := LocaleText{
					EN: fmt.Sprintf("%d stars are shared among three teams in the ratio 2 : 3 : 5. How many stars does the largest share receive?", total),
					ID: fmt.Sprintf("%d bintang dibagi ke tiga tim dengan rasio 2 : 3 : 5. Berapa banyak bintang yang diterima bagian terbesar?", total),
				}.For(locale)
				return buildSingleNumeric("g5_three_part_ratio", seed, 5, "ratio-three-quantities",
					LocaleText{EN: "Three-Quantity Ratio Sharing", ID: "Rasio Tiga Kuantitas"}, "CHALLENGING_MATHS", 4,
					"DRAW_MODELS", LocaleText{EN: "Draw Models", ID: "Menggambar Model Batang"},
					locale, stem, fmt.Sprintf("%d", ans), LocaleText{EN: "stars", ID: "bintang"}.For(locale),
					[]string{LocaleText{EN: "Total units = 2 + 3 + 5 = 10 units.", ID: "Total unit = 2 + 3 + 5 = 10 unit."}.For(locale)}, nil,
					[]SolutionStep{{Text: LocaleText{
						EN: fmt.Sprintf("1 unit = %d ÷ 10 = %d → 5 units = %d", total, unit, ans),
						ID: fmt.Sprintf("1 unit = %d ÷ 10 = %d → 5 unit = %d", total, unit, ans),
					}.For(locale)}})
			},
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				ratios := [][3]int{{2, 3, 5}, {1, 2, 3}, {1, 3, 4}, {2, 3, 4}, {1, 2, 5}, {3, 4, 5}}
				r := ratios[rng.Intn(len(ratios))]
				sumUnits := r[0] + r[1] + r[2]
				unit := 2 + rng.Intn(11) // 2..12
				total := sumUnits * unit
				ans := r[2] * unit
				items := []LocaleText{
					{EN: "stars", ID: "bintang"},
					{EN: "marbles", ID: "kelereng"},
					{EN: "gems", ID: "permata"},
				}
				it := items[rng.Intn(len(items))]
				stem := LocaleText{
					EN: fmt.Sprintf("%d %s are shared among three teams in the ratio %d : %d : %d. How many %s does the largest share receive?", total, it.EN, r[0], r[1], r[2], it.EN),
					ID: fmt.Sprintf("%d %s dibagi ke tiga tim dengan rasio %d : %d : %d. Berapa banyak %s yang diterima bagian terbesar?", total, it.ID, r[0], r[1], r[2], it.ID),
				}.For(locale)
				return buildSingleNumeric("g5_three_part_ratio", seed, 5, "ratio-three-quantities",
					LocaleText{EN: "Three-Quantity Ratio Sharing", ID: "Rasio Tiga Kuantitas"}, "CHALLENGING_MATHS", 4,
					"DRAW_MODELS", LocaleText{EN: "Draw Models", ID: "Menggambar Model Batang"},
					locale, stem, fmt.Sprintf("%d", ans), it.For(locale),
					[]string{LocaleText{
						EN: fmt.Sprintf("Total units = %d + %d + %d = %d units.", r[0], r[1], r[2], sumUnits),
						ID: fmt.Sprintf("Total unit = %d + %d + %d = %d unit.", r[0], r[1], r[2], sumUnits),
					}.For(locale)}, nil,
					[]SolutionStep{{Text: LocaleText{
						EN: fmt.Sprintf("1 unit = %d ÷ %d = %d → %d units = %d", total, sumUnits, unit, r[2], ans),
						ID: fmt.Sprintf("1 unit = %d ÷ %d = %d → %d unit = %d", total, sumUnits, unit, r[2], ans),
					}.For(locale)}})
			},
		},
		{
			Code: "g5_unit_rate_cost", Grade: 5, SkillCode: "rate-unit-cost",
			SkillName: LocaleText{EN: "Finding Unit Rate", ID: "Menghitung Laju Satuan"},
			TopicCode: "g5-ratio-rate", CurriculumCode: "EXPLORER_SERIES",
			Curricula: []string{"EXPLORER_SERIES", "SINGAPORE_MOE"}, Category: "EXPLORER",
			Difficulty: 3, InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				qty := 4 + rng.Intn(5)
				unitCost := 12 + rng.Intn(18)
				total := qty * unitCost
				wantQty := qty + 2
				ans := wantQty * unitCost
				stem := LocaleText{
					EN: fmt.Sprintf("%d solar batteries cost %d Astro Coins. At the same rate, how much do %d solar batteries cost?", qty, total, wantQty),
					ID: fmt.Sprintf("%d baterai surya berharga %d Koin Astro. Dengan harga satuan sama, berapa harga %d baterai surya?", qty, total, wantQty),
				}.For(locale)
				return buildSingleNumeric("g5_unit_rate_cost", seed, 5, "rate-unit-cost",
					LocaleText{EN: "Finding Unit Rate", ID: "Menghitung Laju Satuan"}, "EXPLORER_SERIES", 3, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", ans), LocaleText{EN: "coins", ID: "koin"}.For(locale),
					[]string{LocaleText{EN: fmt.Sprintf("Find the cost of 1 battery first: %d ÷ %d.", total, qty), ID: fmt.Sprintf("Cari harga 1 baterai dulu: %d ÷ %d.", total, qty)}.For(locale)}, nil,
					[]SolutionStep{{Text: LocaleText{
						EN: fmt.Sprintf("1 battery = %d → %d batteries = %d", unitCost, wantQty, ans),
						ID: fmt.Sprintf("1 baterai = %d → %d baterai = %d", unitCost, wantQty, ans),
					}.For(locale)}})
			},
		},
		{
			Code: "g5_cube_volume", Grade: 5, SkillCode: "geo-cube-volume",
			SkillName: LocaleText{EN: "Volume of a Cube", ID: "Volume Kubus"},
			TopicCode: "g5-geometry-volume", CurriculumCode: "KURIKULUM_MERDEKA",
			Curricula: []string{"KURIKULUM_MERDEKA", "SINGAPORE_MOE", "CAMBRIDGE_0096"}, Category: "CORE",
			Difficulty: 3, InputType: InputSingleNumeric, Version: 2,
			LegacyGenerate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				e := 3 + rng.Intn(7)
				vol := e * e * e
				diag := &DiagramSpec{Type: "shape_figure", Params: map[string]any{"shape": "cube", "label": fmt.Sprintf("%d cm", e)}}
				stem := LocaleText{
					EN: fmt.Sprintf("Find the volume of a cube with edge length %d cm.", e),
					ID: fmt.Sprintf("Hitung volume kubus dengan panjang rusuk %d cm.", e),
				}.For(locale)
				return buildSingleNumeric("g5_cube_volume", seed, 5, "geo-cube-volume",
					LocaleText{EN: "Volume of a Cube", ID: "Volume Kubus"}, "KURIKULUM_MERDEKA", 3, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", vol), "cm³",
					[]string{LocaleText{EN: "Volume of a cube = edge × edge × edge.", ID: "Volume kubus = rusuk × rusuk × rusuk."}.For(locale)},
					diag,
					[]SolutionStep{{Text: fmt.Sprintf("%d × %d × %d = %d cm³", e, e, e, vol)}})
			},
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				e := 2 + rng.Intn(14) // 2..15
				vol := e * e * e
				unit := "cm"
				if rng.Intn(2) == 1 {
					unit = "m"
				}
				diag := &DiagramSpec{Type: "shape_figure", Params: map[string]any{"shape": "cube", "label": fmt.Sprintf("%d %s", e, unit)}}
				stem := LocaleText{
					EN: fmt.Sprintf("Find the volume of a cube with edge length %d %s.", e, unit),
					ID: fmt.Sprintf("Hitung volume kubus dengan panjang rusuk %d %s.", e, unit),
				}.For(locale)
				return buildSingleNumeric("g5_cube_volume", seed, 5, "geo-cube-volume",
					LocaleText{EN: "Volume of a Cube", ID: "Volume Kubus"}, "KURIKULUM_MERDEKA", 3, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", vol), unit+"³",
					[]string{LocaleText{EN: "Volume of a cube = edge × edge × edge.", ID: "Volume kubus = rusuk × rusuk × rusuk."}.For(locale)},
					diag,
					[]SolutionStep{{Text: fmt.Sprintf("%d × %d × %d = %s %s³", e, e, e, formatLocaleInt(vol, locale), unit)}})
			},
		},
		{
			Code: "g5_vertically_opp_angle", Grade: 5, SkillCode: "geo-vert-opp-angles",
			SkillName: LocaleText{EN: "Vertically Opposite Angles", ID: "Sudut Bertolak Belakang"},
			TopicCode: "g5-geometry-volume", CurriculumCode: "SINGAPORE_MOE",
			Curricula: []string{"SINGAPORE_MOE", "CAMBRIDGE_0096"}, Category: "CORE",
			Difficulty: 3, InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				a := 35 + rng.Intn(90)
				stem := LocaleText{
					EN: fmt.Sprintf("Two straight lines cross each other. If one angle is %d°, what is the size of its vertically opposite angle?", a),
					ID: fmt.Sprintf("Dua garis lurus saling berpotongan. Jika salah satu sudutnya %d°, berapa besar sudut yang bertolak belakang dengannya?", a),
				}.For(locale)
				return buildSingleNumeric("g5_vertically_opp_angle", seed, 5, "geo-vert-opp-angles",
					LocaleText{EN: "Vertically Opposite Angles", ID: "Sudut Bertolak Belakang"}, "SINGAPORE_MOE", 3, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", a), "°",
					[]string{LocaleText{EN: "Vertically opposite angles are always equal.", ID: "Sudut yang saling bertolak belakang selalu sama besar."}.For(locale)}, nil,
					[]SolutionStep{{Text: fmt.Sprintf("%d°", a)}})
			},
		},
		{
			Code: "g5_angles_at_point", Grade: 5, SkillCode: "geo-angles-at-point",
			SkillName: LocaleText{EN: "Angles at a Point (360°)", ID: "Sudut di Satu Titik (360°)"},
			TopicCode: "g5-geometry-volume", CurriculumCode: "SINGAPORE_MOE",
			Curricula: []string{"SINGAPORE_MOE", "CAMBRIDGE_0096", "KURIKULUM_MERDEKA"}, Category: "CORE",
			Difficulty: 3, InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				a := 90 + rng.Intn(60)
				b := 80 + rng.Intn(70)
				ans := 360 - a - b
				diag := &DiagramSpec{Type: "angle_figure", Params: map[string]any{"kind": "point_360", "angles": []any{fmt.Sprintf("%d°", a), fmt.Sprintf("%d°", b), "?"}}}
				stem := LocaleText{
					EN: fmt.Sprintf("Three angles meet at a point. Two of them are %d° and %d°. Find the third angle.", a, b),
					ID: fmt.Sprintf("Tiga sudut bertemu di satu titik. Dua sudutnya %d° dan %d°. Berapa besar sudut ketiga?", a, b),
				}.For(locale)
				return buildSingleNumeric("g5_angles_at_point", seed, 5, "geo-angles-at-point",
					LocaleText{EN: "Angles at a Point (360°)", ID: "Sudut di Satu Titik (360°)"}, "SINGAPORE_MOE", 3, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", ans), "°",
					[]string{LocaleText{EN: "Angles around a full point add up to 360°.", ID: "Jumlah sudut mengelilingi satu titik adalah 360°."}.For(locale)},
					diag,
					[]SolutionStep{{Text: fmt.Sprintf("360° − %d° − %d° = %d°", a, b, ans)}})
			},
		},
		{
			Code: "g5_quad_properties_mcq", Grade: 5, SkillCode: "geo-quadrilaterals",
			SkillName: LocaleText{EN: "Properties of Quadrilaterals", ID: "Sifat Segi Empat"},
			TopicCode: "g5-geometry-volume", CurriculumCode: "CAMBRIDGE_0096",
			Curricula: []string{"CAMBRIDGE_0096", "SINGAPORE_MOE", "KURIKULUM_MERDEKA"}, Category: "CORE",
			Difficulty: 3, InputType: InputMCQ, Version: 3,
			LegacyGenerate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				isTrap := rng.Intn(2) == 0
				opts := []MCQOption{
					{Key: "A", Label: LocaleText{EN: "Parallelogram", ID: "Jajar genjang"}.For(locale)},
					{Key: "B", Label: LocaleText{EN: "Trapezium", ID: "Trapesium"}.For(locale)},
					{Key: "C", Label: LocaleText{EN: "Triangle", ID: "Segitiga"}.For(locale)},
					{Key: "D", Label: LocaleText{EN: "Pentagon", ID: "Segi lima"}.For(locale)},
				}
				if isTrap {
					diag := &DiagramSpec{Type: "shape_figure", Params: map[string]any{"shape": "trapezium"}}
					stem := LocaleText{
						EN: "Which 4-sided figure has EXACTLY one pair of parallel sides?",
						ID: "Bangun segi empat manakah yang hanya memiliki TEPAT satu pasang sisi sejajar?",
					}.For(locale)
					return buildMCQWithDiagram("g5_quad_properties_mcq", seed, 5, "geo-quadrilaterals",
						LocaleText{EN: "Properties of Quadrilaterals", ID: "Sifat Segi Empat"}, "CAMBRIDGE_0096", 3, "", LocaleText{},
						locale, stem, opts, "B",
						[]string{LocaleText{EN: "A trapezium has only one pair of parallel sides.", ID: "Trapesium hanya memiliki satu pasang sisi sejajar."}.For(locale)},
						diag,
						[]SolutionStep{{Text: opts[1].Label}})
				}
				diag := &DiagramSpec{Type: "shape_figure", Params: map[string]any{"shape": "parallelogram"}}
				stem := LocaleText{
					EN: "Which 4-sided figure has two pairs of parallel opposite sides (slanted)?",
					ID: "Bangun segi empat manakah yang memiliki dua pasang sisi berhadapan sejajar?",
				}.For(locale)
				return buildMCQWithDiagram("g5_quad_properties_mcq", seed, 5, "geo-quadrilaterals",
					LocaleText{EN: "Properties of Quadrilaterals", ID: "Sifat Segi Empat"}, "CAMBRIDGE_0096", 3, "", LocaleText{},
					locale, stem, opts, "A",
					[]string{LocaleText{EN: "Opposite sides of a parallelogram are parallel and equal.", ID: "Sisi berhadapan jajar genjang sejajar dan sama panjang."}.For(locale)},
					diag,
					[]SolutionStep{{Text: opts[0].Label}})
			},
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				type quadQ struct {
					code string
					diag string
					ans  LocaleText
					stem LocaleText
					hint LocaleText
					opts [4]LocaleText
					key  string
				}
				items := []quadQ{
					{"trapezium", "trapezium", LocaleText{EN: "Trapezium", ID: "Trapesium"},
						LocaleText{EN: "Which 4-sided figure has EXACTLY one pair of parallel sides?", ID: "Bangun segi empat manakah yang hanya memiliki TEPAT satu pasang sisi sejajar?"},
						LocaleText{EN: "Look for a quadrilateral with only one pair of opposite sides that never meet.", ID: "Cari segi empat yang hanya memiliki satu pasang sisi berhadapan sejajar."},
						[4]LocaleText{{EN: "Parallelogram", ID: "Jajar genjang"}, {EN: "Trapezium", ID: "Trapesium"}, {EN: "Rectangle", ID: "Persegi panjang"}, {EN: "Square", ID: "Persegi"}}, "B"},
					{"trapezium", "", LocaleText{EN: "Isosceles trapezium", ID: "Trapesium sama kaki"},
						LocaleText{EN: "Which quadrilateral has exactly one pair of parallel sides and equal non-parallel legs?", ID: "Segi empat manakah yang memiliki tepat satu pasang sisi sejajar dan kaki yang sama panjang?"},
						LocaleText{EN: "Look for a 4-sided shape with one parallel pair that is symmetric left to right.", ID: "Cari bangun segi empat dengan satu pasang sisi sejajar yang simetris kiri dan kanan."},
						[4]LocaleText{{EN: "Isosceles trapezium", ID: "Trapesium sama kaki"}, {EN: "Rhombus", ID: "Belah ketupat"}, {EN: "Rectangle", ID: "Persegi panjang"}, {EN: "Kite", ID: "Layang-layang"}}, "A"},
					{"parallelogram", "parallelogram", LocaleText{EN: "Parallelogram", ID: "Jajar genjang"},
						LocaleText{EN: "What is the most specific name for a slanted 4-sided figure with two pairs of parallel opposite sides and unequal adjacent sides?", ID: "Apa nama paling spesifik untuk bangun segi empat miring dengan dua pasang sisi berhadapan sejajar dan sisi berdekatan tidak sama panjang?"},
						LocaleText{EN: "Opposite sides are equal and parallel, and opposite angles are equal.", ID: "Sisi berhadapan sama panjang dan sejajar, serta sudut berhadapan sama besar."},
						[4]LocaleText{{EN: "Parallelogram", ID: "Jajar genjang"}, {EN: "Trapezium", ID: "Trapesium"}, {EN: "Triangle", ID: "Segitiga"}, {EN: "Pentagon", ID: "Segi lima"}}, "A"},
					{"parallelogram", "parallelogram", LocaleText{EN: "Parallelogram", ID: "Jajar genjang"},
						LocaleText{EN: "What is the most specific name for a slanted 4-sided figure with opposite angles equal, opposite sides parallel, and unequal adjacent sides?", ID: "Apa nama paling spesifik untuk sebuah segi empat miring yang memiliki sudut berhadapan sama besar, sisi berhadapan sejajar, dan sisi berdekatan tidak sama panjang?"},
						LocaleText{EN: "Compare its slanted corners with a rectangle's 90° corners.", ID: "Bandingkan sudut miringnya dengan sudut 90° persegi panjang."},
						[4]LocaleText{{EN: "Kite", ID: "Layang-layang"}, {EN: "Parallelogram", ID: "Jajar genjang"}, {EN: "Trapezium", ID: "Trapesium"}, {EN: "Square", ID: "Persegi"}}, "B"},
					{"rectangle", "rectangle", LocaleText{EN: "Rectangle", ID: "Persegi panjang"},
						LocaleText{EN: "Which quadrilateral has four 90° right angles and unequal adjacent sides?", ID: "Segi empat manakah yang memiliki empat sudut siku-siku 90° dengan sisi berdekatan tidak sama panjang?"},
						LocaleText{EN: "All four corners are right angles, while length and width differ.", ID: "Keempat sudutnya siku-siku, sedangkan panjang dan lebarnya berbeda."},
						[4]LocaleText{{EN: "Square", ID: "Persegi"}, {EN: "Rhombus", ID: "Belah ketupat"}, {EN: "Rectangle", ID: "Persegi panjang"}, {EN: "Trapezium", ID: "Trapesium"}}, "C"},
					{"rectangle", "", LocaleText{EN: "Rectangle", ID: "Persegi panjang"},
						LocaleText{EN: "What is the most specific name for a quadrilateral with two pairs of parallel sides, four right angles, and longer length than width?", ID: "Apa nama paling spesifik untuk segi empat yang memiliki dua pasang sisi sejajar, empat sudut siku-siku, dan panjang lebih besar dari lebar?"},
						LocaleText{EN: "Opposite sides are equal and every corner measures 90°.", ID: "Sisi berhadapan sama panjang dan semua sudutnya 90°."},
						[4]LocaleText{{EN: "Parallelogram", ID: "Jajar genjang"}, {EN: "Rectangle", ID: "Persegi panjang"}, {EN: "Kite", ID: "Layang-layang"}, {EN: "Trapezium", ID: "Trapesium"}}, "B"},
					{"square", "square", LocaleText{EN: "Square", ID: "Persegi"},
						LocaleText{EN: "What is the most specific name for a quadrilateral with four equal sides AND four 90° right angles?", ID: "Apa nama paling spesifik untuk segi empat yang memiliki empat sisi sama panjang DAN empat sudut siku-siku 90°?"},
						LocaleText{EN: "Both all sides equal and all angles equal to 90° must be true.", ID: "Keempat sisi harus sama panjang dan keempat sudutnya 90°."},
						[4]LocaleText{{EN: "Rhombus", ID: "Belah ketupat"}, {EN: "Rectangle", ID: "Persegi panjang"}, {EN: "Parallelogram", ID: "Jajar genjang"}, {EN: "Square", ID: "Persegi"}}, "D"},
					{"square", "", LocaleText{EN: "Square", ID: "Persegi"},
						LocaleText{EN: "Which special rectangle has all four sides of the same length?", ID: "Persegi panjang khusus manakah yang keempat sisinya sama panjang?"},
						LocaleText{EN: "It keeps four 90° corners and makes all four edges equal.", ID: "Tetap punya empat sudut 90° dengan semua sisinya sama panjang."},
						[4]LocaleText{{EN: "Square", ID: "Persegi"}, {EN: "Trapezium", ID: "Trapesium"}, {EN: "Kite", ID: "Layang-layang"}, {EN: "Pentagon", ID: "Segi lima"}}, "A"},
					{"rhombus", "", LocaleText{EN: "Rhombus", ID: "Belah ketupat"},
						LocaleText{EN: "What is the most specific name for a quadrilateral with four equal sides, opposite sides parallel, and no 90° right angles?", ID: "Apa nama paling spesifik untuk segi empat yang memiliki empat sisi sama panjang, sisi berhadapan sejajar, dan tidak memiliki sudut siku-siku 90°?"},
						LocaleText{EN: "Think of a diamond-like parallelogram with equal edges.", ID: "Bayangkan jajar genjang yang keempat sisinya sama panjang."},
						[4]LocaleText{{EN: "Rectangle", ID: "Persegi panjang"}, {EN: "Trapezium", ID: "Trapesium"}, {EN: "Rhombus", ID: "Belah ketupat"}, {EN: "Kite", ID: "Layang-layang"}}, "C"},
					{"rhombus", "", LocaleText{EN: "Rhombus", ID: "Belah ketupat"},
						LocaleText{EN: "A quadrilateral has four equal sides and diagonals that cross at 90°. It has no 90° corners. What is it?", ID: "Sebuah segi empat memiliki empat sisi sama panjang dan diagonal berpotongan tegak lurus 90°, tetapi sudut-sudutnya bukan 90°. Bangun apakah itu?"},
						LocaleText{EN: "Check which equal-sided shape has slanted corners.", ID: "Cari bangun bersisi sama panjang yang sudutnya miring."},
						[4]LocaleText{{EN: "Square", ID: "Persegi"}, {EN: "Rhombus", ID: "Belah ketupat"}, {EN: "Rectangle", ID: "Persegi panjang"}, {EN: "Trapezium", ID: "Trapesium"}}, "B"},
					{"kite", "", LocaleText{EN: "Kite", ID: "Layang-layang"},
						LocaleText{EN: "Which quadrilateral has two pairs of equal adjacent sides and no parallel opposite sides?", ID: "Segi empat manakah yang memiliki dua pasang sisi berdekatan sama panjang dan tidak memiliki sisi sejajar?"},
						LocaleText{EN: "Picture the classic flying toy shape with two short sides on top and two long sides below.", ID: "Bayangkan mainan terbang dengan dua sisi pendek di atas dan dua sisi panjang di bawah."},
						[4]LocaleText{{EN: "Parallelogram", ID: "Jajar genjang"}, {EN: "Trapezium", ID: "Trapesium"}, {EN: "Rectangle", ID: "Persegi panjang"}, {EN: "Kite", ID: "Layang-layang"}}, "D"},
					{"kite", "", LocaleText{EN: "Kite", ID: "Layang-layang"},
						LocaleText{EN: "Which 4-sided shape has diagonals crossing at 90°, with exactly one diagonal split in half?", ID: "Bangun segi empat manakah yang diagonalnya berpotongan 90° dan tepat satu diagonal terbagi dua sama panjang?"},
						LocaleText{EN: "It has two pairs of neighboring equal sides and one line of symmetry.", ID: "Memiliki dua pasang sisi berdekatan sama panjang dan satu sumbu simetri."},
						[4]LocaleText{{EN: "Kite", ID: "Layang-layang"}, {EN: "Rectangle", ID: "Persegi panjang"}, {EN: "Parallelogram", ID: "Jajar genjang"}, {EN: "Trapezium", ID: "Trapesium"}}, "A"},
				}
				q := items[rng.Intn(len(items))]
				opts := []MCQOption{
					{Key: "A", Label: q.opts[0].For(locale)},
					{Key: "B", Label: q.opts[1].For(locale)},
					{Key: "C", Label: q.opts[2].For(locale)},
					{Key: "D", Label: q.opts[3].For(locale)},
				}
				var diag *DiagramSpec
				if q.diag != "" {
					diag = &DiagramSpec{Type: "shape_figure", Params: map[string]any{"shape": q.diag}}
				}
				return buildMCQWithDiagram("g5_quad_properties_mcq", seed, 5, "geo-quadrilaterals",
					LocaleText{EN: "Properties of Quadrilaterals", ID: "Sifat Segi Empat"}, "CAMBRIDGE_0096", 3, "", LocaleText{},
					locale, q.stem.For(locale), opts, q.key,
					[]string{q.hint.For(locale)},
					diag,
					[]SolutionStep{{Text: q.ans.For(locale)}})
			},
		},
		{
			Code: "g5_average_find_missing", Grade: 5, SkillCode: "data-average-missing",
			SkillName: LocaleText{EN: "Find Missing Value from Average", ID: "Mencari Nilai dari Rata-rata"},
			TopicCode: "g5-average-hots", CurriculumCode: "CHALLENGING_MATHS",
			Curricula: []string{"CHALLENGING_MATHS", "SINGAPORE_MOE", "CAMBRIDGE_0096"}, Category: "CHALLENGING",
			Difficulty: 4, InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				avg := 15 + rng.Intn(10)
				v1 := avg - 3
				v2 := avg + 2
				v3 := avg - 1
				ans := avg*4 - (v1 + v2 + v3)
				stem := LocaleText{
					EN: fmt.Sprintf("The average of 4 numbers is %d. Three of the numbers are %d, %d, and %d. Find the fourth number.", avg, v1, v2, v3),
					ID: fmt.Sprintf("Rata-rata 4 bilangan adalah %d. Tiga bilangan pertama adalah %d, %d, dan %d. Tentukan bilangan keempat.", avg, v1, v2, v3),
				}.For(locale)
				return buildSingleNumeric("g5_average_find_missing", seed, 5, "data-average-missing",
					LocaleText{EN: "Find Missing Value from Average", ID: "Mencari Nilai dari Rata-rata"}, "CHALLENGING_MATHS", 4, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", ans), "",
					[]string{LocaleText{EN: "Total sum = Average × 4.", ID: "Jumlah total = Rata-rata × 4."}.For(locale)}, nil,
					[]SolutionStep{{Text: fmt.Sprintf("(%d × 4) − (%d + %d + %d) = %d − %d = %d", avg, v1, v2, v3, avg*4, v1+v2+v3, ans)}})
			},
		},
		{
			Code: "g5_hots_act_it_out", Grade: 5, SkillCode: "hots-act-it-out-g5",
			SkillName: LocaleText{EN: "Sequential Transfers (Act It Out)", ID: "Perpindahan Berurutan (Memperagakan)"},
			TopicCode: "g5-average-hots", CurriculumCode: "HOTS_WHEEL",
			Curricula: []string{"HOTS_WHEEL", "CHALLENGING_MATHS"}, Category: "HOTS", AgeBand: "10-13",
			Difficulty: 4, HeuristicCode: "ACT_IT_OUT", HeuristicName: LocaleText{EN: "Act It Out", ID: "Memperagakan Langkah"},
			InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				aStart := 30 + rng.Intn(20)
				bStart := 20 + rng.Intn(15)
				move1 := 5 + rng.Intn(6)
				move2 := 3 + rng.Intn(5)
				aFinal := aStart - move1 + move2
				stem := LocaleText{
					EN: fmt.Sprintf("Pod A has %d gems and Pod B has %d gems. First, %d gems move from A to B. Then, %d gems move from B to A. How many gems are in Pod A now?", aStart, bStart, move1, move2),
					ID: fmt.Sprintf("Kapsul A berisi %d permata dan Kapsul B berisi %d permata. Pertama, %d permata dipindah dari A ke B. Lalu, %d permata dipindah dari B ke A. Berapa permata di Kapsul A sekarang?", aStart, bStart, move1, move2),
				}.For(locale)
				return buildSingleNumeric("g5_hots_act_it_out", seed, 5, "hots-act-it-out-g5",
					LocaleText{EN: "Sequential Transfers (Act It Out)", ID: "Perpindahan Berurutan (Memperagakan)"}, "HOTS_WHEEL", 4,
					"ACT_IT_OUT", LocaleText{EN: "Act It Out", ID: "Memperagakan Langkah"},
					locale, stem, fmt.Sprintf("%d", aFinal), LocaleText{EN: "gems", ID: "permata"}.For(locale),
					[]string{LocaleText{EN: "Track Pod A carefully after each transfer.", ID: "Catat isi Kapsul A pada setiap perpindahan."}.For(locale)}, nil,
					[]SolutionStep{{Text: fmt.Sprintf("%d − %d + %d = %d", aStart, move1, move2, aFinal)}})
			},
		},
		{
			Code: "g5_hots_simplify", Grade: 5, SkillCode: "hots-simplify-handshakes-g5",
			SkillName: LocaleText{EN: "Handshake Count (Simplify)", ID: "Banyak Jabat Tangan (Sederhanakan)"},
			TopicCode: "g5-average-hots", CurriculumCode: "HOTS_WHEEL",
			Curricula: []string{"HOTS_WHEEL", "CHALLENGING_MATHS", "EXPLORER_SERIES"}, Category: "HOTS", AgeBand: "10-13",
			Difficulty: 5, HeuristicCode: "SIMPLIFY_PROBLEM", HeuristicName: LocaleText{EN: "Simplify the Problem", ID: "Menyederhanakan Masalah"},
			InputType: InputSingleNumeric, Version: 2,
			LegacyGenerate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				n := 5 + rng.Intn(6) // 5..10
				ans := n * (n - 1) / 2
				stem := LocaleText{
					EN: fmt.Sprintf("At a space summit, %d astronauts each shake hands once with every other astronaut. How many handshakes take place in total?", n),
					ID: fmt.Sprintf("Dalam pertemuan antariksa, %d astronaut saling berjabat tangan tepat sekali satu sama lain. Berapa total jabat tangan yang terjadi?", n),
				}.For(locale)
				return buildSingleNumeric("g5_hots_simplify", seed, 5, "hots-simplify-handshakes-g5",
					LocaleText{EN: "Handshake Count (Simplify)", ID: "Banyak Jabat Tangan (Sederhanakan)"}, "HOTS_WHEEL", 5,
					"SIMPLIFY_PROBLEM", LocaleText{EN: "Simplify the Problem", ID: "Menyederhanakan Masalah"},
					locale, stem, fmt.Sprintf("%d", ans), LocaleText{EN: "handshakes", ID: "jabat tangan"}.For(locale),
					[]string{LocaleText{EN: "Use formula n × (n − 1) ÷ 2.", ID: "Gunakan pola n × (n − 1) ÷ 2."}.For(locale)}, nil,
					[]SolutionStep{{Text: fmt.Sprintf("%d × %d ÷ 2 = %d", n, n-1, ans)}})
			},
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				n := 4 + rng.Intn(17) // 4..20
				ans := n * (n - 1) / 2
				contexts := []struct {
					en, id string
					suffix LocaleText
				}{
					{
						en:     fmt.Sprintf("At a space summit, %d astronauts each shake hands once with every other astronaut. How many handshakes take place in total?", n),
						id:     fmt.Sprintf("Dalam pertemuan antariksa, %d astronaut saling berjabat tangan tepat sekali satu sama lain. Berapa total jabat tangan yang terjadi?", n),
						suffix: LocaleText{EN: "handshakes", ID: "jabat tangan"},
					},
					{
						en:     fmt.Sprintf("In a chess club, %d players each play one match against every other player. How many matches are played in total?", n),
						id:     fmt.Sprintf("Di klub catur, %d pemain masing-masing bertanding sekali melawan setiap pemain lain. Berapa total pertandingan yang terjadi?", n),
						suffix: LocaleText{EN: "matches", ID: "pertandingan"},
					},
					{
						en:     fmt.Sprintf("At a galaxy tournament, %d teams each play every other team once. How many games are played in total?", n),
						id:     fmt.Sprintf("Pada turnamen galaksi, %d tim masing-masing bertanding sekali melawan setiap tim lain. Berapa total laga yang dimainkan?", n),
						suffix: LocaleText{EN: "games", ID: "laga"},
					},
				}
				ctx := contexts[rng.Intn(len(contexts))]
				return buildSingleNumeric("g5_hots_simplify", seed, 5, "hots-simplify-handshakes-g5",
					LocaleText{EN: "Handshake Count (Simplify)", ID: "Banyak Jabat Tangan (Sederhanakan)"}, "HOTS_WHEEL", 5,
					"SIMPLIFY_PROBLEM", LocaleText{EN: "Simplify the Problem", ID: "Menyederhanakan Masalah"},
					locale, LocaleText{EN: ctx.en, ID: ctx.id}.For(locale), fmt.Sprintf("%d", ans), ctx.suffix.For(locale),
					[]string{LocaleText{EN: "Use formula n × (n − 1) ÷ 2.", ID: "Gunakan pola n × (n − 1) ÷ 2."}.For(locale)}, nil,
					[]SolutionStep{{Text: fmt.Sprintf("%d × %d ÷ 2 = %d", n, n-1, ans)}})
			},
		},
	}
}
