package mathengine

import (
	"fmt"
	"math/rand"
)

func grade6ExpandedTemplates() []TemplateMeta {
	return []TemplateMeta{
		{
			Code: "g6_algebra_simplify_mcq", Grade: 6, SkillCode: "alg-simplify-expr",
			SkillName: LocaleText{EN: "Simplify Algebraic Expressions", ID: "Menyederhanakan Ekspresi Aljabar"},
			TopicCode: "g6-algebra", CurriculumCode: "SINGAPORE_MOE",
			Curricula: []string{"SINGAPORE_MOE", "CAMBRIDGE_0096", "KURIKULUM_MERDEKA"}, Category: "CORE",
			Difficulty: 3, InputType: InputMCQ,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				a := 3 + rng.Intn(4)
				b := 2 + rng.Intn(4)
				c := 1 + rng.Intn(2)
				d := 4 + rng.Intn(5)
				coeff := a + b - c
				opts := []MCQOption{
					{Key: "A", Label: fmt.Sprintf("%dx + %d", coeff, d)},
					{Key: "B", Label: fmt.Sprintf("%dx + %d", coeff+1, d)},
					{Key: "C", Label: fmt.Sprintf("%dx + %d", coeff, d+2)},
					{Key: "D", Label: fmt.Sprintf("%dx − %d", coeff, d)},
				}
				stem := LocaleText{
					EN: fmt.Sprintf("Simplify: %dx + %d + %dx − %dx", a, d, b, c),
					ID: fmt.Sprintf("Sederhanakan: %dx + %d + %dx − %dx", a, d, b, c),
				}.For(locale)
				return buildMCQ("g6_algebra_simplify_mcq", seed, 6, "alg-simplify-expr",
					LocaleText{EN: "Simplify Algebraic Expressions", ID: "Menyederhanakan Ekspresi Aljabar"}, "SINGAPORE_MOE", 3, locale, stem, opts, "A",
					[]string{LocaleText{EN: "Combine all the x terms together first.", ID: "Gabungkan suku-suku yang memiliki variabel x terlebih dahulu."}.For(locale)},
					[]SolutionStep{{Text: fmt.Sprintf("(%d + %d − %d)x + %d = %dx + %d", a, b, c, d, coeff, d)}})
			},
		},
		{
			Code: "g6_algebra_evaluate", Grade: 6, SkillCode: "alg-evaluate-expr",
			SkillName: LocaleText{EN: "Evaluate Algebraic Expressions", ID: "Menghitung Nilai Ekspresi Aljabar"},
			TopicCode: "g6-algebra", CurriculumCode: "CAMBRIDGE_0096",
			Curricula: []string{"CAMBRIDGE_0096", "SINGAPORE_MOE", "KURIKULUM_MERDEKA"}, Category: "CORE",
			Difficulty: 3, InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				m := 2 + rng.Intn(4)
				c := 5 + rng.Intn(8)
				x := 3 + rng.Intn(7)
				ans := m*x + c
				stem := LocaleText{
					EN: fmt.Sprintf("Find the value of %dy + %d when y = %d.", m, c, x),
					ID: fmt.Sprintf("Hitung nilai dari %dy + %d jika y = %d.", m, c, x),
				}.For(locale)
				return buildSingleNumeric("g6_algebra_evaluate", seed, 6, "alg-evaluate-expr",
					LocaleText{EN: "Evaluate Algebraic Expressions", ID: "Menghitung Nilai Ekspresi Aljabar"}, "CAMBRIDGE_0096", 3, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", ans), "",
					[]string{LocaleText{EN: fmt.Sprintf("Replace y with %d and multiply first.", x), ID: fmt.Sprintf("Ganti y dengan %d lalu kalikan terlebih dahulu.", x)}.For(locale)}, nil,
					[]SolutionStep{{Text: fmt.Sprintf("%d × %d + %d = %d", m, x, c, ans)}})
			},
		},
		{
			Code: "g6_algebra_word_problem", Grade: 6, SkillCode: "alg-word-problem",
			SkillName: LocaleText{EN: "Algebra Word Problems", ID: "Soal Cerita Aljabar"},
			TopicCode: "g6-algebra", CurriculumCode: "SINGAPORE_MOE",
			Curricula: []string{"SINGAPORE_MOE", "CHALLENGING_MATHS"}, Category: "WORD_PROBLEM",
			Difficulty: 4, InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				packs := 4 + rng.Intn(4)
				bonus := 6 + rng.Intn(6)
				each := 5 + rng.Intn(8)
				total := packs*each + bonus
				stem := LocaleText{
					EN: fmt.Sprintf("Siti buys %d boxes with n tokens in each box and gets %d bonus tokens. She has %d tokens in total. Find the value of n.", packs, bonus, total),
					ID: fmt.Sprintf("Siti membeli %d kotak berisi masing-masing n token dan mendapat bonus %d token. Total tokennya %d. Tentukan nilai n.", packs, bonus, total),
				}.For(locale)
				return buildSingleNumeric("g6_algebra_word_problem", seed, 6, "alg-word-problem",
					LocaleText{EN: "Algebra Word Problems", ID: "Soal Cerita Aljabar"}, "SINGAPORE_MOE", 4, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", each), LocaleText{EN: "tokens", ID: "token"}.For(locale),
					[]string{LocaleText{EN: fmt.Sprintf("Solve %dn + %d = %d.", packs, bonus, total), ID: fmt.Sprintf("Selesaikan %dn + %d = %d.", packs, bonus, total)}.For(locale)}, nil,
					[]SolutionStep{{Text: fmt.Sprintf("%dn = %d − %d = %d → n = %d", packs, total, bonus, total-bonus, each)}})
			},
		},
		{
			Code: "g6_div_whole_by_frac", Grade: 6, SkillCode: "frac-div-whole",
			SkillName: LocaleText{EN: "Divide Whole Number by Fraction", ID: "Membagi Bilangan Bulat dengan Pecahan"},
			TopicCode: "g6-fractions-ratio-pct", CurriculumCode: "SINGAPORE_MOE",
			Curricula: []string{"SINGAPORE_MOE", "KURIKULUM_MERDEKA"}, Category: "CORE",
			Difficulty: 3, InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				whole := 4 + rng.Intn(8)
				den := 2 + rng.Intn(4)
				ans := whole * den
				stem := LocaleText{
					EN: fmt.Sprintf("Calculate %d ÷ (1/%d) = ?", whole, den),
					ID: fmt.Sprintf("Hitung %d ÷ (1/%d) = ?", whole, den),
				}.For(locale)
				return AttachStagedHints(buildSingleNumeric("g6_div_whole_by_frac", seed, 6, "frac-div-whole",
					LocaleText{EN: "Divide Whole Number by Fraction", ID: "Membagi Bilangan Bulat dengan Pecahan"}, "SINGAPORE_MOE", 3, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", ans), "",
					[]string{LocaleText{EN: fmt.Sprintf("Dividing by 1/%d is the same as multiplying by %d.", den, den), ID: fmt.Sprintf("Membagi dengan 1/%d sama dengan mengalikan %d.", den, den)}.For(locale)}, nil,
					[]SolutionStep{{Text: fmt.Sprintf("%d × %d = %d", whole, den, ans)}}),
					StagedHintSpec{Kind: "frac_div_whole", N1: 1, D1: den, Total: whole})
			},
		},
		{
			Code: "g6_ratio_before_after", Grade: 6, SkillCode: "ratio-before-after",
			SkillName: LocaleText{EN: "Before-After Ratio Problems", ID: "Soal Rasio Sebelum-Sesudah"},
			TopicCode: "g6-fractions-ratio-pct", CurriculumCode: "CHALLENGING_MATHS",
			Curricula: []string{"CHALLENGING_MATHS", "SINGAPORE_MOE", "HOTS_WHEEL"}, Category: "CHALLENGING", AgeBand: "10-13",
			HeuristicCode: "DRAW_MODELS", HeuristicName: LocaleText{EN: "Draw Models", ID: "Menggambar Model Batang"},
			Difficulty: 5, InputType: InputSingleNumeric, Version: 2,
			LegacyGenerate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				u := 5 + rng.Intn(7)
				// Initially A:B = 2:3. After B stays constant and A gains 2u, A:B becomes 4:3.
				added := 2 * u
				bFinal := 3 * u
				stem := LocaleText{
					EN: fmt.Sprintf("The ratio of blue to gold tokens was 2 : 3. After %d more blue tokens were added, the ratio became 4 : 3. How many gold tokens were there?", added),
					ID: fmt.Sprintf("Rasio token biru dan emas mula-mula 2 : 3. Setelah ditambah %d token biru, rasionya menjadi 4 : 3. Berapa banyak token emas?", added),
				}.For(locale)
				return buildSingleNumeric("g6_ratio_before_after", seed, 6, "ratio-before-after",
					LocaleText{EN: "Before-After Ratio Problems", ID: "Soal Rasio Sebelum-Sesudah"}, "CHALLENGING_MATHS", 5,
					"DRAW_MODELS", LocaleText{EN: "Draw Models", ID: "Menggambar Model Batang"},
					locale, stem, fmt.Sprintf("%d", bFinal), LocaleText{EN: "tokens", ID: "token"}.For(locale),
					[]string{LocaleText{EN: "Gold units stayed unchanged (3 units). Blue grew from 2 units to 4 units.", ID: "Unit emas tetap (3 unit). Unit biru naik dari 2 ke 4 unit."}.For(locale)}, nil,
					[]SolutionStep{{Text: fmt.Sprintf("2 units = %d → 1 unit = %d → 3 units = %d", added, u, bFinal)}})
			},
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				specs := [][3]int{
					{2, 3, 4}, {1, 2, 3}, {1, 3, 4}, {2, 5, 4},
					{3, 4, 5}, {1, 4, 3}, {2, 5, 3}, {3, 5, 4},
				}
				sp := specs[rng.Intn(len(specs))]
				a1, b, a2 := sp[0], sp[1], sp[2]
				diffUnits := a2 - a1
				u := 3 + rng.Intn(10) // 3..12
				added := diffUnits * u
				bFinal := b * u
				stem := LocaleText{
					EN: fmt.Sprintf("The ratio of blue to gold tokens was %d : %d. After %d more blue tokens were added, the ratio became %d : %d. How many gold tokens were there?", a1, b, added, a2, b),
					ID: fmt.Sprintf("Rasio token biru dan emas mula-mula %d : %d. Setelah ditambah %d token biru, rasionya menjadi %d : %d. Berapa banyak token emas?", a1, b, added, a2, b),
				}.For(locale)
				unitEN := func(n int) string {
					if n == 1 {
						return "1 unit"
					}
					return fmt.Sprintf("%d units", n)
				}
				return buildSingleNumeric("g6_ratio_before_after", seed, 6, "ratio-before-after",
					LocaleText{EN: "Before-After Ratio Problems", ID: "Soal Rasio Sebelum-Sesudah"}, "CHALLENGING_MATHS", 5,
					"DRAW_MODELS", LocaleText{EN: "Draw Models", ID: "Menggambar Model Batang"},
					locale, stem, fmt.Sprintf("%d", bFinal), LocaleText{EN: "tokens", ID: "token"}.For(locale),
					[]string{LocaleText{
						EN: fmt.Sprintf("Gold units stayed unchanged (%s). Blue grew from %s to %s.", unitEN(b), unitEN(a1), unitEN(a2)),
						ID: fmt.Sprintf("Unit emas tetap (%d unit). Unit biru naik dari %d ke %d unit.", b, a1, a2),
					}.For(locale)}, nil,
					[]SolutionStep{{Text: LocaleText{
						EN: fmt.Sprintf("%s = %d → 1 unit = %d → %s = %d", unitEN(diffUnits), added, u, unitEN(b), bFinal),
						ID: fmt.Sprintf("%d unit = %d → 1 unit = %d → %d unit = %d", diffUnits, added, u, b, bFinal),
					}.For(locale)}})
			},
		},
		{
			Code: "g6_percent_increase", Grade: 6, SkillCode: "pct-increase-g6",
			SkillName: LocaleText{EN: "Percentage Increase", ID: "Persentase Kenaikan"},
			TopicCode: "g6-fractions-ratio-pct", CurriculumCode: "CAMBRIDGE_0096",
			Curricula: []string{"CAMBRIDGE_0096", "SINGAPORE_MOE", "KURIKULUM_MERDEKA"}, Category: "CORE",
			Difficulty: 4, InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				base := (1 + rng.Intn(5)) * 100
				pcts := []int{10, 20, 25, 30, 50}
				pct := pcts[rng.Intn(len(pcts))]
				ans := base + (base*pct)/100
				stem := LocaleText{
					EN: fmt.Sprintf("A station had %d visitors last week. This week, visitors increased by %d%%. How many visitors came this week?", base, pct),
					ID: fmt.Sprintf("Sebuah stasiun menerima %d pengunjung minggu lalu. Minggu ini naik %d%%. Berapa pengunjung minggu ini?", base, pct),
				}.For(locale)
				return buildSingleNumeric("g6_percent_increase", seed, 6, "pct-increase-g6",
					LocaleText{EN: "Percentage Increase", ID: "Persentase Kenaikan"}, "CAMBRIDGE_0096", 4, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", ans), LocaleText{EN: "visitors", ID: "pengunjung"}.For(locale),
					[]string{LocaleText{EN: fmt.Sprintf("Compute %d%% of %d and add it to %d.", pct, base, base), ID: fmt.Sprintf("Hitung %d%% dari %d lalu tambahkan ke %d.", pct, base, base)}.For(locale)}, nil,
					[]SolutionStep{{Text: fmt.Sprintf("%d + %d = %d", base, (base*pct)/100, ans)}})
			},
		},
		{
			Code: "g6_percent_change", Grade: 6, SkillCode: "pct-change-rate",
			SkillName: LocaleText{EN: "Find Percentage Change", ID: "Mencari Persen Perubahan"},
			TopicCode: "g6-fractions-ratio-pct", CurriculumCode: "EXPLORER_SERIES",
			Curricula: []string{"EXPLORER_SERIES", "SINGAPORE_MOE", "CAMBRIDGE_0096"}, Category: "EXPLORER",
			Difficulty: 4, InputType: InputSingleNumeric, Version: 2,
			LegacyGenerate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				base := 200
				pct := (1 + rng.Intn(6)) * 5 // 5..30%
				end := base + base*pct/100
				stem := LocaleText{
					EN: fmt.Sprintf("Energy output rose from %d units to %d units. What was the percentage increase?", base, end),
					ID: fmt.Sprintf("Keluaran energi naik dari %d unit menjadi %d unit. Berapa persen kenaikannya?", base, end),
				}.For(locale)
				return buildSingleNumeric("g6_percent_change", seed, 6, "pct-change-rate",
					LocaleText{EN: "Find Percentage Change", ID: "Mencari Persen Perubahan"}, "EXPLORER_SERIES", 4, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", pct), "%",
					[]string{LocaleText{EN: "(Change ÷ Original) × 100%.", ID: "(Perubahan ÷ Nilai awal) × 100%."}.For(locale)}, nil,
					[]SolutionStep{{Text: fmt.Sprintf("(%d ÷ %d) × 100%% = %d%%", end-base, base, pct)}})
			},
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				bases := []int{100, 200, 300, 400, 500}
				base := bases[rng.Intn(len(bases))]
				pct := (1 + rng.Intn(10)) * 5 // 5, 10, ..., 50%
				end := base + base*pct/100
				stem := LocaleText{
					EN: fmt.Sprintf("Energy output rose from %d units to %d units. What was the percentage increase?", base, end),
					ID: fmt.Sprintf("Keluaran energi naik dari %d unit menjadi %d unit. Berapa persen kenaikannya?", base, end),
				}.For(locale)
				return buildSingleNumeric("g6_percent_change", seed, 6, "pct-change-rate",
					LocaleText{EN: "Find Percentage Change", ID: "Mencari Persen Perubahan"}, "EXPLORER_SERIES", 4, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", pct), "%",
					[]string{LocaleText{EN: "(Change ÷ Original) × 100%.", ID: "(Perubahan ÷ Nilai awal) × 100%."}.For(locale)}, nil,
					[]SolutionStep{{Text: fmt.Sprintf("(%d ÷ %d) × 100%% = %d%%", end-base, base, pct)}})
			},
		},
		{
			Code: "g6_speed_find_distance", Grade: 6, SkillCode: "rate-speed-distance",
			SkillName: LocaleText{EN: "Find Distance from Speed & Time", ID: "Mencari Jarak dari Kecepatan & Waktu"},
			TopicCode: "g6-speed-rate", CurriculumCode: "SINGAPORE_MOE",
			Curricula: []string{"SINGAPORE_MOE", "KURIKULUM_MERDEKA", "CAMBRIDGE_0096"}, Category: "CORE",
			Difficulty: 3, InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				speed := 45 + rng.Intn(6)*10
				hours := 2 + rng.Intn(4)
				dist := speed * hours
				stem := LocaleText{
					EN: fmt.Sprintf("A space shuttle flies at %d km/h for %d hours. What distance does it cover?", speed, hours),
					ID: fmt.Sprintf("Pesawat ulang-alik terbang dengan kecepatan %d km/jam selama %d jam. Berapa jarak yang ditempuh?", speed, hours),
				}.For(locale)
				return buildSingleNumeric("g6_speed_find_distance", seed, 6, "rate-speed-distance",
					LocaleText{EN: "Find Distance from Speed & Time", ID: "Mencari Jarak dari Kecepatan & Waktu"}, "SINGAPORE_MOE", 3, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", dist), "km",
					[]string{LocaleText{EN: "Distance = Speed × Time.", ID: "Jarak = Kecepatan × Waktu."}.For(locale)}, nil,
					[]SolutionStep{{Text: fmt.Sprintf("%d × %d = %d km", speed, hours, dist)}})
			},
		},
		{
			Code: "g6_speed_average_trip", Grade: 6, SkillCode: "rate-avg-speed",
			SkillName: LocaleText{EN: "Average Speed of a Journey", ID: "Kecepatan Rata-rata Perjalanan"},
			TopicCode: "g6-speed-rate", CurriculumCode: "SINGAPORE_MOE",
			Curricula: []string{"SINGAPORE_MOE", "CHALLENGING_MATHS"}, Category: "WORD_PROBLEM",
			Difficulty: 4, InputType: InputSingleNumeric, Version: 2,
			LegacyGenerate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				avg := 50 + rng.Intn(4)*10
				t1 := 2
				t2 := 3
				totalDist := avg * (t1 + t2)
				d1 := (avg - 10) * t1
				d2 := totalDist - d1
				t1LabelEN := fmt.Sprintf("%d hours", t1)
				if t1 == 1 {
					t1LabelEN = "1 hour"
				}
				t2LabelEN := fmt.Sprintf("%d hours", t2)
				if t2 == 1 {
					t2LabelEN = "1 hour"
				}
				stem := LocaleText{
					EN: fmt.Sprintf("A rover travels %d km in %s, then %d km in %s. Find its average speed for the whole trip.", d1, t1LabelEN, d2, t2LabelEN),
					ID: fmt.Sprintf("Rover menempuh %d km dalam %d jam, lalu %d km dalam %d jam. Hitung kecepatan rata-ratanya untuk seluruh perjalanan.", d1, t1, d2, t2),
				}.For(locale)
				return buildSingleNumeric("g6_speed_average_trip", seed, 6, "rate-avg-speed",
					LocaleText{EN: "Average Speed of a Journey", ID: "Kecepatan Rata-rata Perjalanan"}, "SINGAPORE_MOE", 4, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", avg), "km/h",
					[]string{LocaleText{EN: "Average Speed = Total Distance ÷ Total Time.", ID: "Kecepatan rata-rata = Total Jarak ÷ Total Waktu."}.For(locale)}, nil,
					[]SolutionStep{{Text: fmt.Sprintf("(%d + %d) ÷ (%d + %d) = %d ÷ %d = %d km/h", d1, d2, t1, t2, totalDist, t1+t2, avg)}})
			},
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				avg := 40 + rng.Intn(7)*10 // 40..100
				timePairs := [][2]int{{2, 3}, {1, 3}, {2, 2}, {3, 2}, {1, 4}, {3, 4}}
				tp := timePairs[rng.Intn(len(timePairs))]
				t1, t2 := tp[0], tp[1]
				totalDist := avg * (t1 + t2)
				d1 := (avg - 10) * t1
				d2 := totalDist - d1
				t1LabelEN := fmt.Sprintf("%d hours", t1)
				if t1 == 1 {
					t1LabelEN = "1 hour"
				}
				t2LabelEN := fmt.Sprintf("%d hours", t2)
				if t2 == 1 {
					t2LabelEN = "1 hour"
				}
				stem := LocaleText{
					EN: fmt.Sprintf("A rover travels %d km in %s, then %d km in %s. Find its average speed for the whole trip.", d1, t1LabelEN, d2, t2LabelEN),
					ID: fmt.Sprintf("Rover menempuh %d km dalam %d jam, lalu %d km dalam %d jam. Hitung kecepatan rata-ratanya untuk seluruh perjalanan.", d1, t1, d2, t2),
				}.For(locale)
				speedUnit := LocaleText{EN: "km/h", ID: "km/jam"}.For(locale)
				return buildSingleNumeric("g6_speed_average_trip", seed, 6, "rate-avg-speed",
					LocaleText{EN: "Average Speed of a Journey", ID: "Kecepatan Rata-rata Perjalanan"}, "SINGAPORE_MOE", 4, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", avg), speedUnit,
					[]string{LocaleText{EN: "Average Speed = Total Distance ÷ Total Time.", ID: "Kecepatan rata-rata = Total Jarak ÷ Total Waktu."}.For(locale)}, nil,
					[]SolutionStep{{Text: fmt.Sprintf("(%d + %d) ÷ (%d + %d) = %d ÷ %d = %d %s", d1, d2, t1, t2, totalDist, t1+t2, avg, speedUnit)}})
			},
		},
		{
			Code: "g6_speed_meeting_time", Grade: 6, SkillCode: "rate-speed-meeting",
			SkillName: LocaleText{EN: "Two Objects Moving Toward Each Other", ID: "Waktu Berpapasan"},
			TopicCode: "g6-speed-rate", CurriculumCode: "CHALLENGING_MATHS",
			Curricula: []string{"CHALLENGING_MATHS", "EXPLORER_SERIES", "SINGAPORE_MOE"}, Category: "CHALLENGING",
			Difficulty: 5, InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				v1 := 40 + rng.Intn(3)*10
				v2 := 60 + rng.Intn(3)*10
				hrs := 2 + rng.Intn(3)
				dist := (v1 + v2) * hrs
				stem := LocaleText{
					EN: fmt.Sprintf("Two rovers start %d km apart and drive toward each other at %d km/h and %d km/h. After how many hours will they meet?", dist, v1, v2),
					ID: fmt.Sprintf("Dua rover berjarak %d km bergerak saling mendekat dengan kecepatan %d km/jam dan %d km/jam. Setelah berapa jam keduanya berpapasan?", dist, v1, v2),
				}.For(locale)
				return buildSingleNumeric("g6_speed_meeting_time", seed, 6, "rate-speed-meeting",
					LocaleText{EN: "Two Objects Moving Toward Each Other", ID: "Waktu Berpapasan"}, "CHALLENGING_MATHS", 5, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", hrs), LocaleText{EN: "hours", ID: "jam"}.For(locale),
					[]string{LocaleText{EN: "Meeting Time = Distance ÷ (Speed 1 + Speed 2).", ID: "Waktu berpapasan = Jarak ÷ (Kecepatan 1 + Kecepatan 2)."}.For(locale)}, nil,
					[]SolutionStep{{Text: LocaleText{
						EN: fmt.Sprintf("%d ÷ (%d + %d) = %d ÷ %d = %d hours", dist, v1, v2, dist, v1+v2, hrs),
						ID: fmt.Sprintf("%d ÷ (%d + %d) = %d ÷ %d = %d jam", dist, v1, v2, dist, v1+v2, hrs),
					}.For(locale)}})
			},
		},
		{
			Code: "g6_water_tank_height", Grade: 6, SkillCode: "geo-water-level",
			SkillName: LocaleText{EN: "Water Height in Rectangular Tank", ID: "Tinggi Air dalam Tangki Balok"},
			TopicCode: "g6-geometry-volume", CurriculumCode: "SINGAPORE_MOE",
			Curricula: []string{"SINGAPORE_MOE", "KURIKULUM_MERDEKA"}, Category: "WORD_PROBLEM",
			Difficulty: 4, InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				l := 10 + rng.Intn(2)*10 // 10 or 20
				w := 10
				h := 5 + rng.Intn(10)
				volCm3 := l * w * h
				stem := LocaleText{
					EN: fmt.Sprintf("A rectangular tank has base %d cm × %d cm and holds %d cm³ of water. What is the height of the water?", l, w, volCm3),
					ID: fmt.Sprintf("Tangki balok beralas %d cm × %d cm berisi %d cm³ air. Berapa tinggi permukaan air tersebut?", l, w, volCm3),
				}.For(locale)
				return buildSingleNumeric("g6_water_tank_height", seed, 6, "geo-water-level",
					LocaleText{EN: "Water Height in Rectangular Tank", ID: "Tinggi Air dalam Tangki Balok"}, "SINGAPORE_MOE", 4, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", h), "cm",
					[]string{LocaleText{EN: "Height = Volume ÷ Base Area.", ID: "Tinggi = Volume ÷ Luas Alas."}.For(locale)}, nil,
					[]SolutionStep{{Text: fmt.Sprintf("%d ÷ (%d × %d) = %d cm", volCm3, l, w, h)}})
			},
		},
		{
			Code: "g6_circle_diameter_radius", Grade: 6, SkillCode: "geo-circle-radius-diameter",
			SkillName: LocaleText{EN: "Radius & Diameter of a Circle", ID: "Jari-jari & Diameter Lingkaran"},
			TopicCode: "g6-circles", CurriculumCode: "KURIKULUM_MERDEKA",
			Curricula: []string{"KURIKULUM_MERDEKA", "SINGAPORE_MOE", "CAMBRIDGE_0096"}, Category: "CORE",
			Difficulty: 2, InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				r := 7 + rng.Intn(18)
				d := 2 * r
				diag := &DiagramSpec{Type: "circle_figure", Params: map[string]any{"mode": "full", "radiusLabel": fmt.Sprintf("%d cm", r)}}
				stem := LocaleText{
					EN: fmt.Sprintf("A circle has a radius of %d cm. What is its diameter?", r),
					ID: fmt.Sprintf("Sebuah lingkaran memiliki jari-jari %d cm. Berapa panjang diameternya?", r),
				}.For(locale)
				return buildSingleNumeric("g6_circle_diameter_radius", seed, 6, "geo-circle-radius-diameter",
					LocaleText{EN: "Radius & Diameter of a Circle", ID: "Jari-jari & Diameter Lingkaran"}, "KURIKULUM_MERDEKA", 2, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", d), "cm",
					[]string{LocaleText{EN: "Diameter = 2 × radius.", ID: "Diameter = 2 × jari-jari."}.For(locale)},
					diag,
					[]SolutionStep{{Text: fmt.Sprintf("2 × %d = %d cm", r, d)}})
			},
		},
		{
			Code: "g6_semicircle_perimeter", Grade: 6, SkillCode: "geo-semicircle-perimeter",
			SkillName: LocaleText{EN: "Perimeter of a Semicircle", ID: "Keliling Setengah Lingkaran"},
			TopicCode: "g6-circles", CurriculumCode: "SINGAPORE_MOE",
			Curricula: []string{"SINGAPORE_MOE", "KURIKULUM_MERDEKA"}, Category: "CORE",
			Difficulty: 4, InputType: InputSingleNumeric, Version: 2,
			LegacyGenerate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				r := 7 * (1 + rng.Intn(3))
				d := 2 * r
				arc := 22 * r / 7
				perim := arc + d
				diag := &DiagramSpec{Type: "circle_figure", Params: map[string]any{"mode": "semicircle", "diameterLabel": fmt.Sprintf("%d cm", d)}}
				stem := LocaleText{
					EN: fmt.Sprintf("Find the perimeter of a semicircle of diameter %d cm. (Use π = 22/7.)", d),
					ID: fmt.Sprintf("Hitung keliling setengah lingkaran dengan diameter %d cm. (Gunakan π = 22/7.)", d),
				}.For(locale)
				return buildSingleNumeric("g6_semicircle_perimeter", seed, 6, "geo-semicircle-perimeter",
					LocaleText{EN: "Perimeter of a Semicircle", ID: "Keliling Setengah Lingkaran"}, "SINGAPORE_MOE", 4, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", perim), "cm",
					[]string{LocaleText{EN: "Add the curved half-circumference AND the straight diameter.", ID: "Tambahkan busur setengah keliling DAN garis diameternya."}.For(locale)},
					diag,
					[]SolutionStep{{Text: fmt.Sprintf("(%d/2 × 22/7 × 2) + %d = %d + %d = %d cm", r, d, arc, d, perim)}})
			},
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				r := 7 * (1 + rng.Intn(12)) // r = 7..84, d = 14..168
				d := 2 * r
				arc := 22 * r / 7
				perim := arc + d
				diag := &DiagramSpec{Type: "circle_figure", Params: map[string]any{"mode": "semicircle", "diameterLabel": fmt.Sprintf("%d cm", d)}}
				stem := LocaleText{
					EN: fmt.Sprintf("Find the perimeter of a semicircle of diameter %d cm. (Use π = 22/7.)", d),
					ID: fmt.Sprintf("Hitung keliling setengah lingkaran dengan diameter %d cm. (Gunakan π = 22/7.)", d),
				}.For(locale)
				return buildSingleNumeric("g6_semicircle_perimeter", seed, 6, "geo-semicircle-perimeter",
					LocaleText{EN: "Perimeter of a Semicircle", ID: "Keliling Setengah Lingkaran"}, "SINGAPORE_MOE", 4, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", perim), "cm",
					[]string{LocaleText{EN: "Add the curved half-circumference AND the straight diameter.", ID: "Tambahkan busur setengah keliling DAN garis diameternya."}.For(locale)},
					diag,
					[]SolutionStep{{Text: fmt.Sprintf("(%d/2 × 22/7 × 2) + %d = %d + %d = %d cm", r, d, arc, d, perim)}})
			},
		},
		{
			Code: "g6_quarter_circle_area", Grade: 6, SkillCode: "geo-quarter-circle-area",
			SkillName: LocaleText{EN: "Area of a Quarter Circle", ID: "Luas Seperempat Lingkaran"},
			TopicCode: "g6-circles", CurriculumCode: "SINGAPORE_MOE",
			Curricula: []string{"SINGAPORE_MOE", "CHALLENGING_MATHS"}, Category: "CORE",
			Difficulty: 4, InputType: InputSingleNumeric, Version: 2,
			LegacyGenerate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				r := 14 * (1 + rng.Intn(2)) // 14 or 28 -> divisible cleanly by 7 and 4
				area := (22 * r * r) / (7 * 4)
				diag := &DiagramSpec{Type: "circle_figure", Params: map[string]any{"mode": "quarter", "radiusLabel": fmt.Sprintf("%d cm", r)}}
				stem := LocaleText{
					EN: fmt.Sprintf("Find the area of a quarter circle with radius %d cm. (Use π = 22/7.)", r),
					ID: fmt.Sprintf("Hitung luas seperempat lingkaran berjari-jari %d cm. (Gunakan π = 22/7.)", r),
				}.For(locale)
				return buildSingleNumeric("g6_quarter_circle_area", seed, 6, "geo-quarter-circle-area",
					LocaleText{EN: "Area of a Quarter Circle", ID: "Luas Seperempat Lingkaran"}, "SINGAPORE_MOE", 4, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", area), "cm²",
					[]string{LocaleText{EN: "Quarter circle area = (1/4) × π × r × r.", ID: "Luas seperempat lingkaran = (1/4) × π × r × r."}.For(locale)},
					diag,
					[]SolutionStep{{Text: fmt.Sprintf("(1/4) × (22/7) × %d × %d = %d cm²", r, r, area)}})
			},
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				r := 14 * (1 + rng.Intn(12)) // 14..168 -> divisible cleanly by 7 and 4
				area := (22 * r * r) / (7 * 4)
				diag := &DiagramSpec{Type: "circle_figure", Params: map[string]any{"mode": "quarter", "radiusLabel": fmt.Sprintf("%d cm", r)}}
				stem := LocaleText{
					EN: fmt.Sprintf("Find the area of a quarter circle with radius %d cm. (Use π = 22/7.)", r),
					ID: fmt.Sprintf("Hitung luas seperempat lingkaran berjari-jari %d cm. (Gunakan π = 22/7.)", r),
				}.For(locale)
				return buildSingleNumeric("g6_quarter_circle_area", seed, 6, "geo-quarter-circle-area",
					LocaleText{EN: "Area of a Quarter Circle", ID: "Luas Seperempat Lingkaran"}, "SINGAPORE_MOE", 4, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", area), "cm²",
					[]string{LocaleText{EN: "Quarter circle area = (1/4) × π × r × r.", ID: "Luas seperempat lingkaran = (1/4) × π × r × r."}.For(locale)},
					diag,
					[]SolutionStep{{Text: fmt.Sprintf("(1/4) × (22/7) × %d × %d = %s cm²", r, r, formatLocaleInt(area, locale))}})
			},
		},
		{
			Code: "g6_composite_angles", Grade: 6, SkillCode: "geo-isosceles-angle",
			SkillName: LocaleText{EN: "Angles in an Isosceles Triangle", ID: "Sudut Segitiga Sama Kaki"},
			TopicCode: "g6-geometry-volume", CurriculumCode: "CAMBRIDGE_0096",
			Curricula: []string{"CAMBRIDGE_0096", "SINGAPORE_MOE"}, Category: "CORE",
			Difficulty: 4, InputType: InputSingleNumeric, Version: 2,
			LegacyGenerate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				apex := (2 + rng.Intn(6)) * 10 // even: 20..70
				base := (180 - apex) / 2
				diag := &DiagramSpec{Type: "angle_figure", Params: map[string]any{"kind": "triangle", "angles": []any{fmt.Sprintf("%d°", apex), "?", "?"}}}
				stem := LocaleText{
					EN: fmt.Sprintf("An isosceles triangle has a top angle of %d°. What is the size of each equal base angle?", apex),
					ID: fmt.Sprintf("Segitiga sama kaki memiliki sudut puncak %d°. Berapa besar masing-masing sudut alas yang sama?", apex),
				}.For(locale)
				return buildSingleNumeric("g6_composite_angles", seed, 6, "geo-isosceles-angle",
					LocaleText{EN: "Angles in an Isosceles Triangle", ID: "Sudut Segitiga Sama Kaki"}, "CAMBRIDGE_0096", 4, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", base), "°",
					[]string{LocaleText{EN: "Subtract the top angle from 180°, then divide by 2.", ID: "Kurangi 180° dengan sudut puncak, lalu bagi 2."}.For(locale)},
					diag,
					[]SolutionStep{{Text: fmt.Sprintf("(180° − %d°) ÷ 2 = %d°", apex, base)}})
			},
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				apex := 20 + rng.Intn(60)*2 // even: 20°..138°
				base := (180 - apex) / 2
				diag := &DiagramSpec{Type: "angle_figure", Params: map[string]any{"kind": "triangle", "angles": []any{fmt.Sprintf("%d°", apex), "?", "?"}}}
				stem := LocaleText{
					EN: fmt.Sprintf("An isosceles triangle has a top angle of %d°. What is the size of each equal base angle?", apex),
					ID: fmt.Sprintf("Segitiga sama kaki memiliki sudut puncak %d°. Berapa besar masing-masing sudut alas yang sama?", apex),
				}.For(locale)
				return buildSingleNumeric("g6_composite_angles", seed, 6, "geo-isosceles-angle",
					LocaleText{EN: "Angles in an Isosceles Triangle", ID: "Sudut Segitiga Sama Kaki"}, "CAMBRIDGE_0096", 4, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", base), "°",
					[]string{LocaleText{EN: "Subtract the top angle from 180°, then divide by 2.", ID: "Kurangi 180° dengan sudut puncak, lalu bagi 2."}.For(locale)},
					diag,
					[]SolutionStep{{Text: fmt.Sprintf("(180° − %d°) ÷ 2 = %d°", apex, base)}})
			},
		},
		{
			Code: "g6_3d_nets_mcq", Grade: 6, SkillCode: "geo-3d-nets",
			SkillName: LocaleText{EN: "Nets of 3D Solids", ID: "Jaring-jaring Bangun Ruang"},
			TopicCode: "g6-geometry-volume", CurriculumCode: "KURIKULUM_MERDEKA",
			Curricula: []string{"KURIKULUM_MERDEKA", "CAMBRIDGE_0096", "SINGAPORE_MOE"}, Category: "CORE",
			Difficulty: 3, InputType: InputMCQ, Version: 3,
			LegacyGenerate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				items := []struct {
					prompt LocaleText
					ans    string
				}{
					{LocaleText{EN: "How many congruent square faces make up the net of a cube?", ID: "Berapa banyak sisi persegi kongruen pada jaring-jaring kubus?"}, "6"},
					{LocaleText{EN: "How many triangular faces make up the net of a square pyramid?", ID: "Berapa banyak sisi segitiga pada jaring-jaring limas segi empat?"}, "4"},
				}
				pick := rng.Intn(len(items))
				opts := []MCQOption{
					{Key: "A", Label: "3"},
					{Key: "B", Label: "4"},
					{Key: "C", Label: "5"},
					{Key: "D", Label: "6"},
				}
				correctKey := "D"
				if pick == 1 {
					correctKey = "B"
				}
				return buildMCQ("g6_3d_nets_mcq", seed, 6, "geo-3d-nets",
					LocaleText{EN: "Nets of 3D Solids", ID: "Jaring-jaring Bangun Ruang"}, "KURIKULUM_MERDEKA", 3, locale, items[pick].prompt.For(locale), opts, correctKey,
					[]string{LocaleText{EN: "Count the faces on the unfolded 3D solid.", ID: "Hitung banyak bidang datar yang membentuk bangun tersebut."}.For(locale)},
					[]SolutionStep{{Text: items[pick].ans}})
			},
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				type netItem struct {
					layout string
					prompt LocaleText
					opts   [4]string
					key    string
					ans    string
				}
				items := []netItem{
					{"cross_141", LocaleText{EN: "How many congruent square faces make up the net of a cube?", ID: "Berapa banyak sisi persegi kongruen pada jaring-jaring kubus?"}, [4]string{"3", "4", "5", "6"}, "D", "6"},
					{"stair_222", LocaleText{EN: "When this cube net is folded into a cube, how many vertices (corners) does the cube have?", ID: "Saat jaring-jaring kubus ini dilipat menjadi kubus, berapa banyak titik sudutnya?"}, [4]string{"4", "6", "8", "12"}, "C", "8"},
					{"offset_132", LocaleText{EN: "When this cube net is folded into a cube, how many straight edges does the cube have?", ID: "Saat jaring-jaring kubus ini dilipat menjadi kubus, berapa banyak rusuk lurusnya?"}, [4]string{"6", "8", "10", "12"}, "D", "12"},
					{"", LocaleText{EN: "How many rectangular faces make up the net of a cuboid?", ID: "Berapa banyak sisi persegi panjang pada jaring-jaring balok?"}, [4]string{"4", "5", "6", "8"}, "C", "6"},
					{"", LocaleText{EN: "How many triangular faces make up the net of a square pyramid?", ID: "Berapa banyak sisi segitiga pada jaring-jaring limas segi empat?"}, [4]string{"3", "4", "5", "6"}, "B", "4"},
					{"", LocaleText{EN: "How many flat faces in total make up the net of a square pyramid?", ID: "Berapa jumlah seluruh sisi datar pada jaring-jaring limas segi empat?"}, [4]string{"3", "4", "5", "6"}, "C", "5"},
					{"", LocaleText{EN: "How many square base faces are in the net of a square pyramid?", ID: "Berapa banyak sisi alas berbentuk persegi pada jaring-jaring limas segi empat?"}, [4]string{"0", "1", "2", "4"}, "B", "1"},
					{"", LocaleText{EN: "How many triangular faces are in the net of a triangular prism?", ID: "Berapa banyak sisi segitiga pada jaring-jaring prisma segitiga?"}, [4]string{"1", "2", "3", "4"}, "B", "2"},
					{"", LocaleText{EN: "How many rectangular faces are in the net of a triangular prism?", ID: "Berapa banyak sisi persegi panjang pada jaring-jaring prisma segitiga?"}, [4]string{"2", "3", "4", "5"}, "B", "3"},
					{"", LocaleText{EN: "How many flat faces in total make up the net of a triangular prism?", ID: "Berapa jumlah seluruh sisi datar pada jaring-jaring prisma segitiga?"}, [4]string{"3", "4", "5", "6"}, "C", "5"},
					{"", LocaleText{EN: "How many triangular faces make up the net of a triangular pyramid (tetrahedron)?", ID: "Berapa banyak sisi segitiga pada jaring-jaring limas segitiga (tetrahedron)?"}, [4]string{"3", "4", "5", "6"}, "B", "4"},
					{"", LocaleText{EN: "How many flat circular faces are in the net of a closed cylinder?", ID: "Berapa banyak sisi datar berbentuk lingkaran pada jaring-jaring tabung tertutup?"}, [4]string{"0", "1", "2", "3"}, "C", "2"},
					{"", LocaleText{EN: "How many rectangle pieces are in the net of a closed cylinder?", ID: "Berapa banyak bangun persegi panjang (selimut) pada jaring-jaring tabung tertutup?"}, [4]string{"1", "2", "3", "4"}, "A", "1"},
					{"", LocaleText{EN: "How many flat circular faces are in the net of a closed cone?", ID: "Berapa banyak sisi datar berbentuk lingkaran pada jaring-jaring kerucut tertutup?"}, [4]string{"0", "1", "2", "3"}, "B", "1"},
				}
				it := items[rng.Intn(len(items))]
				opts := []MCQOption{
					{Key: "A", Label: it.opts[0]},
					{Key: "B", Label: it.opts[1]},
					{Key: "C", Label: it.opts[2]},
					{Key: "D", Label: it.opts[3]},
				}
				var diag *DiagramSpec
				if it.layout != "" {
					diag = &DiagramSpec{Type: "cube_net", Params: map[string]any{"layout": it.layout}}
				}
				return buildMCQWithDiagram("g6_3d_nets_mcq", seed, 6, "geo-3d-nets",
					LocaleText{EN: "Nets of 3D Solids", ID: "Jaring-jaring Bangun Ruang"}, "KURIKULUM_MERDEKA", 3, "", LocaleText{},
					locale, it.prompt.For(locale), opts, it.key,
					[]string{LocaleText{EN: "Picture the 3D solid and its unfolded net, then count the requested parts carefully.", ID: "Bayangkan bangun ruang dan jaring-jaringnya saat dibuka, lalu hitung bagian yang ditanyakan dengan teliti."}.For(locale)},
					diag,
					[]SolutionStep{{Text: it.ans}})
			},
		},
		{
			Code: "g6_pie_chart_read", Grade: 6, SkillCode: "data-pie-chart",
			SkillName: LocaleText{EN: "Read Pie Charts", ID: "Membaca Diagram Lingkaran"},
			TopicCode: "g6-pie-hots", CurriculumCode: "SINGAPORE_MOE",
			Curricula: []string{"SINGAPORE_MOE", "CAMBRIDGE_0096", "KURIKULUM_MERDEKA"}, Category: "CORE",
			Difficulty: 3, InputType: InputSingleNumeric, Version: 2,
			LegacyGenerate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				total := (2 + rng.Intn(4)) * 100
				pMath := 35
				pSci := 25
				pArt := 15
				pRead := 25
				ans := total * pMath / 100
				diag := &DiagramSpec{
					Type: "pie_chart",
					Params: map[string]any{
						"slices": []map[string]any{
							{"label": LocaleText{EN: "Math", ID: "Mat"}.For(locale), "pct": pMath, "color": "#6366F1"},
							{"label": LocaleText{EN: "Sci", ID: "IPA"}.For(locale), "pct": pSci, "color": "#22D3EE"},
							{"label": LocaleText{EN: "Art", ID: "Seni"}.For(locale), "pct": pArt, "color": "#FBBF24"},
							{"label": LocaleText{EN: "Read", ID: "Baca"}.For(locale), "pct": pRead, "color": "#10B981"},
						},
					},
				}
				stem := LocaleText{
					EN: fmt.Sprintf("A survey of %d students is shown in the pie chart. How many students chose Math (%d%%)?", total, pMath),
					ID: fmt.Sprintf("Survei %d siswa ditampilkan pada diagram lingkaran. Berapa siswa yang memilih Matematika (%d%%)?", total, pMath),
				}.For(locale)
				return buildSingleNumeric("g6_pie_chart_read", seed, 6, "data-pie-chart",
					LocaleText{EN: "Read Pie Charts", ID: "Membaca Diagram Lingkaran"}, "SINGAPORE_MOE", 3, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", ans), LocaleText{EN: "students", ID: "siswa"}.For(locale),
					[]string{LocaleText{EN: fmt.Sprintf("Compute %d%% of %d.", pMath, total), ID: fmt.Sprintf("Hitung %d%% dari %d.", pMath, total)}.For(locale)},
					diag,
					[]SolutionStep{{Text: fmt.Sprintf("(%d/100) × %d = %d", pMath, total, ans)}})
			},
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				totals := []int{100, 200, 300, 400, 500, 600, 800, 1000}
				splits := [][4]int{
					{15, 35, 25, 25},
					{20, 30, 25, 25},
					{25, 25, 20, 30},
					{30, 25, 20, 25},
					{35, 25, 15, 25},
					{40, 20, 20, 20},
					{45, 20, 15, 20},
					{50, 20, 15, 15},
				}
				total := totals[rng.Intn(len(totals))]
				sp := splits[rng.Intn(len(splits))]
				pMath, pSci, pArt, pRead := sp[0], sp[1], sp[2], sp[3]
				ans := total * pMath / 100
				totalDisp := formatLocaleInt(total, locale)
				ansDisp := formatLocaleInt(ans, locale)
				diag := &DiagramSpec{
					Type: "pie_chart",
					Params: map[string]any{
						"slices": []map[string]any{
							{"label": LocaleText{EN: "Math", ID: "Mat"}.For(locale), "pct": pMath, "color": "#6366F1"},
							{"label": LocaleText{EN: "Sci", ID: "IPA"}.For(locale), "pct": pSci, "color": "#22D3EE"},
							{"label": LocaleText{EN: "Art", ID: "Seni"}.For(locale), "pct": pArt, "color": "#FBBF24"},
							{"label": LocaleText{EN: "Read", ID: "Baca"}.For(locale), "pct": pRead, "color": "#10B981"},
						},
					},
				}
				stem := LocaleText{
					EN: fmt.Sprintf("A survey of %s students is shown in the pie chart. How many students chose Math (%d%%)?", totalDisp, pMath),
					ID: fmt.Sprintf("Survei %s siswa ditampilkan pada diagram lingkaran. Berapa siswa yang memilih Matematika (%d%%)?", totalDisp, pMath),
				}.For(locale)
				return buildSingleNumeric("g6_pie_chart_read", seed, 6, "data-pie-chart",
					LocaleText{EN: "Read Pie Charts", ID: "Membaca Diagram Lingkaran"}, "SINGAPORE_MOE", 3, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", ans), LocaleText{EN: "students", ID: "siswa"}.For(locale),
					[]string{LocaleText{EN: fmt.Sprintf("Compute %d%% of %s.", pMath, totalDisp), ID: fmt.Sprintf("Hitung %d%% dari %s.", pMath, totalDisp)}.For(locale)},
					diag,
					[]SolutionStep{{Text: fmt.Sprintf("(%d/100) × %s = %s", pMath, totalDisp, ansDisp)}})
			},
		},
		{
			Code: "g6_hots_draw_models", Grade: 6, SkillCode: "hots-draw-models-g6",
			SkillName: LocaleText{EN: "Remaining Fraction Model (Draw Models)", ID: "Model Sisa Pecahan (Model Batang)"},
			TopicCode: "g6-pie-hots", CurriculumCode: "HOTS_WHEEL",
			Curricula: []string{"HOTS_WHEEL", "SINGAPORE_MOE", "CHALLENGING_MATHS"}, Category: "HOTS", AgeBand: "10-13",
			Difficulty: 5, HeuristicCode: "DRAW_MODELS", HeuristicName: LocaleText{EN: "Draw Models", ID: "Menggambar Model Batang"},
			InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				unit := 15 + rng.Intn(10)
				total := unit * 5 // 2/5 spent, 3/5 left
				left := unit * 3
				stem := LocaleText{
					EN: fmt.Sprintf("Lucas spent 2/5 of his Astro Coins and had %d Astro Coins left. How many Astro Coins did he have at first?", left),
					ID: fmt.Sprintf("Lucas memakai 2/5 Koin Astro miliknya dan tersisa %d Koin Astro. Berapa koin yang ia miliki mula-mula?", left),
				}.For(locale)
				return AttachStagedHints(buildSingleNumeric("g6_hots_draw_models", seed, 6, "hots-draw-models-g6",
					LocaleText{EN: "Remaining Fraction Model (Draw Models)", ID: "Model Sisa Pecahan (Model Batang)"}, "HOTS_WHEEL", 5,
					"DRAW_MODELS", LocaleText{EN: "Draw Models", ID: "Menggambar Model Batang"},
					locale, stem, fmt.Sprintf("%d", total), LocaleText{EN: "coins", ID: "koin"}.For(locale),
					[]string{LocaleText{EN: "If 2/5 is spent, 3/5 (3 units) remain.", ID: "Jika 2/5 terpakai, tersisa 3/5 (3 bagian)."}.For(locale)}, nil,
					[]SolutionStep{{Text: LocaleText{
						EN: fmt.Sprintf("3 units = %d → 1 unit = %d → 5 units = %d", left, unit, total),
						ID: fmt.Sprintf("3 bagian = %d → 1 bagian = %d → 5 bagian = %d", left, unit, total),
					}.For(locale)}}),
					StagedHintSpec{Kind: "bar_remaining_fraction", N1: 2, D1: 5, Total: left})
			},
		},
		{
			Code: "g6_hots_look_patterns", Grade: 6, SkillCode: "hots-look-patterns-g6",
			SkillName: LocaleText{EN: "Growing Patterns (Look for Patterns)", ID: "Pola Barisan (Mencari Pola)"},
			TopicCode: "g6-pie-hots", CurriculumCode: "HOTS_WHEEL",
			Curricula: []string{"HOTS_WHEEL", "CHALLENGING_MATHS", "EXPLORER_SERIES"}, Category: "HOTS", AgeBand: "10-13",
			Difficulty: 4, HeuristicCode: "LOOK_FOR_PATTERNS", HeuristicName: LocaleText{EN: "Look for Patterns", ID: "Mencari Pola"},
			InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				start := 2 + rng.Intn(5)
				step := 3 + rng.Intn(4)
				term := 10 + rng.Intn(6)
				ans := start + (term-1)*step
				stem := LocaleText{
					EN: fmt.Sprintf("Find term #%d of the pattern: %d, %d, %d, %d, ...", term, start, start+step, start+2*step, start+3*step),
					ID: fmt.Sprintf("Tentukan suku ke-%d dari pola: %d, %d, %d, %d, ...", term, start, start+step, start+2*step, start+3*step),
				}.For(locale)
				return buildSingleNumeric("g6_hots_look_patterns", seed, 6, "hots-look-patterns-g6",
					LocaleText{EN: "Growing Patterns (Look for Patterns)", ID: "Pola Barisan (Mencari Pola)"}, "HOTS_WHEEL", 4,
					"LOOK_FOR_PATTERNS", LocaleText{EN: "Look for Patterns", ID: "Mencari Pola"},
					locale, stem, fmt.Sprintf("%d", ans), "",
					[]string{LocaleText{EN: fmt.Sprintf("Each step adds %d. Term n = first + (n − 1) × %d.", step, step), ID: fmt.Sprintf("Tiap langkah bertambah %d. Suku ke-n = awal + (n − 1) × %d.", step, step)}.For(locale)}, nil,
					[]SolutionStep{{Text: fmt.Sprintf("%d + (%d × %d) = %d", start, term-1, step, ans)}})
			},
		},
		{
			Code: "g6_hots_work_backwards", Grade: 6, SkillCode: "hots-work-backwards-g6",
			SkillName: LocaleText{EN: "Reverse Operations (Work Backwards)", ID: "Operasi Terbalik (Bekerja Mundur)"},
			TopicCode: "g6-pie-hots", CurriculumCode: "HOTS_WHEEL",
			Curricula: []string{"HOTS_WHEEL", "CHALLENGING_MATHS"}, Category: "HOTS", AgeBand: "10-13",
			Difficulty: 4, HeuristicCode: "WORK_BACKWARDS", HeuristicName: LocaleText{EN: "Work Backwards", ID: "Bekerja Mundur"},
			InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				start := 8 + rng.Intn(12)
				add := 5 + rng.Intn(7)
				final := start*3 + add
				stem := LocaleText{
					EN: fmt.Sprintf("I think of a number, multiply it by 3, then add %d. The result is %d. What number did I start with?", add, final),
					ID: fmt.Sprintf("Aku memikirkan suatu bilangan, mengalikannya dengan 3, lalu menambah %d. Hasilnya %d. Bilangan berapa yang kupikirkan?", add, final),
				}.For(locale)
				return buildSingleNumeric("g6_hots_work_backwards", seed, 6, "hots-work-backwards-g6",
					LocaleText{EN: "Reverse Operations (Work Backwards)", ID: "Operasi Terbalik (Bekerja Mundur)"}, "HOTS_WHEEL", 4,
					"WORK_BACKWARDS", LocaleText{EN: "Work Backwards", ID: "Bekerja Mundur"},
					locale, stem, fmt.Sprintf("%d", start), "",
					[]string{LocaleText{EN: fmt.Sprintf("Subtract %d first, then divide by 3.", add), ID: fmt.Sprintf("Kurangi %d dulu, lalu bagi 3.", add)}.For(locale)}, nil,
					[]SolutionStep{{Text: fmt.Sprintf("(%d − %d) ÷ 3 = %d ÷ 3 = %d", final, add, final-add, start)}})
			},
		},
		{
			Code: "g6_composite_circle", Grade: 6, SkillCode: "geo-composite-circles",
			SkillName: LocaleText{EN: "Composite Circle Figures", ID: "Bangun Gabungan Lingkaran"},
			TopicCode: "g6-circles", CurriculumCode: "SINGAPORE_MOE",
			Curricula: []string{"SINGAPORE_MOE", "CHALLENGING_MATHS", "HOTS_WHEEL"}, Category: "CHALLENGING", AgeBand: "10-13",
			HeuristicCode: "SIMPLIFY_PROBLEM", HeuristicName: LocaleText{EN: "Simplify the Problem", ID: "Menyederhanakan Masalah"},
			Difficulty: 5, InputType: InputMultiNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				side := 14 * (1 + rng.Intn(4)) // 14, 28, 42, 56
				variant := "square_minus_quadrant"
				if rng.Intn(2) == 1 {
					variant = "rugby_ball"
				}
				contexts := []LocaleText{
					{EN: "square tile", ID: "ubin persegi"},
					{EN: "square garden plot", ID: "petak kebun persegi"},
					{EN: "square cardboard sheet", ID: "lembar karton persegi"},
				}
				ctx := contexts[rng.Intn(len(contexts))]
				diag := &DiagramSpec{
					Type: "composite_circle",
					Params: map[string]any{
						"variant":   variant,
						"sideLabel": fmt.Sprintf("%d cm", side),
					},
				}
				parts := []InputPart{
					{Key: "area", Label: LocaleText{EN: "Area", ID: "Luas"}.For(locale), Suffix: "cm²"},
					{Key: "perimeter", Label: LocaleText{EN: "Perimeter", ID: "Keliling"}.For(locale), Suffix: "cm"},
				}
				heuristicName := LocaleText{EN: "Simplify the Problem", ID: "Menyederhanakan Masalah"}
				if variant == "square_minus_quadrant" {
					sq := side * side
					qArea := 11 * sq / 14
					area := sq - qArea
					arc := 11 * side / 7
					perim := 2*side + arc
					stem := LocaleText{
						EN: fmt.Sprintf("A %s has side %d cm with one quarter circle of radius %d cm removed. Using π = 22/7, find the shaded area and perimeter.", ctx.EN, side, side),
						ID: fmt.Sprintf("Sebuah %s bersisi %d cm memiliki satu seperempat lingkaran berjari-jari %d cm yang dihilangkan. Dengan π = 22/7, hitung luas dan keliling daerah yang diarsir.", ctx.ID, side, side),
					}.For(locale)
					hint := LocaleText{
						EN: "Subtract the quarter circle from the square for area; add two straight sides and the quarter arc for perimeter.",
						ID: "Kurangi luas persegi dengan seperempat lingkaran untuk luas; jumlahkan dua sisi lurus dan busur seperempat untuk keliling.",
					}.For(locale)
					step := LocaleText{
						EN: fmt.Sprintf("Area = %d − %d = %d cm²; Perimeter = 2 × %d + %d = %d cm.", sq, qArea, area, side, arc, perim),
						ID: fmt.Sprintf("Luas = %d − %d = %d cm²; Keliling = 2 × %d + %d = %d cm.", sq, qArea, area, side, arc, perim),
					}.For(locale)
					prob := buildMultiNumericWithDiagram("g6_composite_circle", seed, 6, "geo-composite-circles",
						LocaleText{EN: "Composite Circle Figures", ID: "Bangun Gabungan Lingkaran"}, "SINGAPORE_MOE", 5, locale, stem,
						parts, map[string]string{"area": fmt.Sprintf("%d", area), "perimeter": fmt.Sprintf("%d", perim)},
						[]string{hint}, diag, []SolutionStep{{Text: step}})
					prob.Question.HeuristicCode = "SIMPLIFY_PROBLEM"
					prob.Question.HeuristicName = heuristicName.For(locale)
					return prob
				}
				// rugby_ball: 2 * (quarter - right triangle)
				sq := side * side
				qArea := 11 * sq / 14
				triArea := sq / 2
				area := 2 * (qArea - triArea)
				arc := 11 * side / 7
				perim := 2 * arc
				stem := LocaleText{
					EN: fmt.Sprintf("A shaded leaf sits inside a %s of side %d cm between two opposite quarter-circle arcs. Using π = 22/7, find the shaded area and perimeter.", ctx.EN, side),
					ID: fmt.Sprintf("Daerah daun terarsir berada di dalam %s bersisi %d cm di antara dua busur seperempat lingkaran berhadapan. Dengan π = 22/7, hitung luas dan keliling daerah yang diarsir.", ctx.ID, side),
				}.For(locale)
				hint := LocaleText{
					EN: "Split the leaf diagonally into 2 identical segments: each equals quarter circle minus right triangle.",
					ID: "Bagi daun secara diagonal menjadi 2 tembereng sama: masing-masing sama dengan seperempat lingkaran dikurangi segitiga siku-siku.",
				}.For(locale)
				step := LocaleText{
					EN: fmt.Sprintf("Area = 2 × (%d − %d) = %d cm²; Perimeter = 2 × %d = %d cm.", qArea, triArea, area, arc, perim),
					ID: fmt.Sprintf("Luas = 2 × (%d − %d) = %d cm²; Keliling = 2 × %d = %d cm.", qArea, triArea, area, arc, perim),
				}.For(locale)
				prob := buildMultiNumericWithDiagram("g6_composite_circle", seed, 6, "geo-composite-circles",
					LocaleText{EN: "Composite Circle Figures", ID: "Bangun Gabungan Lingkaran"}, "SINGAPORE_MOE", 5, locale, stem,
					parts, map[string]string{"area": fmt.Sprintf("%d", area), "perimeter": fmt.Sprintf("%d", perim)},
					[]string{hint}, diag, []SolutionStep{{Text: step}})
				prob.Question.HeuristicCode = "SIMPLIFY_PROBLEM"
				prob.Question.HeuristicName = heuristicName.For(locale)
				return prob
			},
		},
		{
			Code: "g6_quad_angles", Grade: 6, SkillCode: "geo-quad-angles",
			SkillName: LocaleText{EN: "Angles in Quadrilaterals", ID: "Sudut pada Segi Empat"},
			TopicCode: "g6-geometry-volume", CurriculumCode: "SINGAPORE_MOE",
			Curricula: []string{"SINGAPORE_MOE", "CAMBRIDGE_0096", "KURIKULUM_MERDEKA"}, Category: "CORE",
			Difficulty: 4, InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				shapes := []struct {
					key string
					en  string
					id  string
				}{
					{"parallelogram", "parallelogram", "jajar genjang"},
					{"rhombus", "rhombus", "belah ketupat"},
					{"trapezium", "trapezium", "trapesium"},
				}
				sh := shapes[rng.Intn(len(shapes))]
				given := 52 + rng.Intn(35) // 52..86 (never 90, so ans != given)
				ans := 180 - given
				var angles []any
				if sh.key == "trapezium" {
					angles = []any{"?", "", fmt.Sprintf("%d°", given), ""}
				} else {
					angles = []any{"", "", fmt.Sprintf("%d°", given), "?"}
				}
				diag := &DiagramSpec{
					Type: "quad_angle_figure",
					Params: map[string]any{
						"shape":  sh.key,
						"angles": angles,
					},
				}
				stem := LocaleText{
					EN: fmt.Sprintf("The diagram shows a %s with one interior angle of %d°. Find the adjacent angle marked ? (in degrees).", sh.en, given),
					ID: fmt.Sprintf("Gambar menunjukkan %s dengan salah satu sudut dalam sebesar %d°. Tentukan sudut bersebelahan yang bertanda ? (dalam derajat).", sh.id, given),
				}.For(locale)
				hint := LocaleText{
					EN: "Angles between a pair of parallel sides always add up to 180°.",
					ID: "Dua sudut di antara sepasang sisi sejajar selalu berjumlah 180°.",
				}.For(locale)
				step := fmt.Sprintf("180° − %d° = %d°", given, ans)
				return buildSingleNumeric("g6_quad_angles", seed, 6, "geo-quad-angles",
					LocaleText{EN: "Angles in Quadrilaterals", ID: "Sudut pada Segi Empat"}, "SINGAPORE_MOE", 4, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", ans), "°", []string{hint}, diag, []SolutionStep{{Text: step}})
			},
		},
		{
			Code: "g6_coord_grid", Grade: 6, SkillCode: "geo-coord-grid",
			SkillName: LocaleText{EN: "Coordinates & Grid Routes", ID: "Koordinat & Rute pada Bidang"},
			TopicCode: "g6-geometry-volume", CurriculumCode: "KURIKULUM_MERDEKA",
			Curricula: []string{"KURIKULUM_MERDEKA", "CAMBRIDGE_0096"}, Category: "CORE",
			Difficulty: 3, InputType: InputMultiNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				labels := []string{"A", "B", "P", "Q"}
				lbl := labels[rng.Intn(len(labels))]
				x := 1 + rng.Intn(6)
				y := 1 + rng.Intn(6)
				diag := &DiagramSpec{
					Type: "coord_grid",
					Params: map[string]any{
						"maxX":   6,
						"maxY":   6,
						"points": []map[string]any{{"label": lbl, "x": x, "y": y}},
					},
				}
				stem := LocaleText{
					EN: fmt.Sprintf("Read the position of point %s on the coordinate grid. Enter its x-coordinate and y-coordinate.", lbl),
					ID: fmt.Sprintf("Baca posisi titik %s pada bidang koordinat. Masukkan nilai koordinat x dan koordinat y.", lbl),
				}.For(locale)
				hint := LocaleText{
					EN: "Move right along the horizontal x-axis first, then go up along the vertical y-axis.",
					ID: "Geser ke kanan sepanjang sumbu x mendatar terlebih dahulu, lalu naik sepanjang sumbu y tegak.",
				}.For(locale)
				step := LocaleText{
					EN: fmt.Sprintf("Point %s is at (%d, %d), so x = %d and y = %d.", lbl, x, y, x, y),
					ID: fmt.Sprintf("Titik %s berada di (%d, %d), jadi x = %d dan y = %d.", lbl, x, y, x, y),
				}.For(locale)
				return buildMultiNumericWithDiagram("g6_coord_grid", seed, 6, "geo-coord-grid",
					LocaleText{EN: "Coordinates & Grid Routes", ID: "Koordinat & Rute pada Bidang"}, "KURIKULUM_MERDEKA", 3, locale, stem,
					[]InputPart{{Key: "x", Label: "x"}, {Key: "y", Label: "y"}},
					map[string]string{"x": fmt.Sprintf("%d", x), "y": fmt.Sprintf("%d", y)},
					[]string{hint}, diag, []SolutionStep{{Text: step}})
			},
		},
		{
			Code: "g6_average_word_problem", Grade: 6, SkillCode: "data-average-g6",
			SkillName: LocaleText{EN: "Average & Missing Data", ID: "Rata-rata & Data Hilang"},
			TopicCode: "g6-pie-hots", CurriculumCode: "SINGAPORE_MOE",
			Curricula: []string{"SINGAPORE_MOE", "CAMBRIDGE_0096", "CHALLENGING_MATHS"}, Category: "WORD_PROBLEM",
			Difficulty: 4, InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				avg := 70 + rng.Intn(16) // 70..85
				total := 4 * avg
				s1 := avg - 6 + rng.Intn(12)
				s2 := avg - 8 + rng.Intn(14)
				s3 := avg - 5 + rng.Intn(10)
				s4 := total - (s1 + s2 + s3)
				if s4 < 40 {
					s1 -= 10
					s4 += 10
				}
				stem := LocaleText{
					EN: fmt.Sprintf("The average of 4 test scores is %d. If three of the scores are %d, %d, and %d, what is the fourth score?", avg, s1, s2, s3),
					ID: fmt.Sprintf("Rata-rata dari 4 nilai ujian adalah %d. Jika tiga nilainya adalah %d, %d, dan %d, berapa nilai keempat?", avg, s1, s2, s3),
				}.For(locale)
				hint := LocaleText{
					EN: "Multiply the average by 4 to find the total sum of all four scores first.",
					ID: "Kalikan rata-rata dengan 4 terlebih dahulu untuk mencari jumlah total keempat nilai.",
				}.For(locale)
				sum3 := s1 + s2 + s3
				step := LocaleText{
					EN: fmt.Sprintf("Total = 4 × %d = %d. Fourth score = %d − (%d + %d + %d) = %d − %d = %d.", avg, total, total, s1, s2, s3, total, sum3, s4),
					ID: fmt.Sprintf("Total = 4 × %d = %d. Nilai keempat = %d − (%d + %d + %d) = %d − %d = %d.", avg, total, total, s1, s2, s3, total, sum3, s4),
				}.For(locale)
				return buildSingleNumeric("g6_average_word_problem", seed, 6, "data-average-g6",
					LocaleText{EN: "Average & Missing Data", ID: "Rata-rata & Data Hilang"}, "SINGAPORE_MOE", 4, "", LocaleText{},
					locale, stem, fmt.Sprintf("%d", s4), "", []string{hint}, nil, []SolutionStep{{Text: step}})
			},
		},
		{
			Code: "g6_probability_g6", Grade: 6, SkillCode: "data-probability-g6",
			SkillName: LocaleText{EN: "Probability of Events", ID: "Peluang Suatu Kejadian"},
			TopicCode: "g6-pie-hots", CurriculumCode: "KURIKULUM_MERDEKA",
			Curricula: []string{"KURIKULUM_MERDEKA", "CAMBRIDGE_0096"}, Category: "CORE",
			Difficulty: 3, InputType: InputFraction,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				red := 2 + rng.Intn(7)  // 2..8
				blue := 2 + rng.Intn(9) // 2..10
				total := red + blue
				g := gcd(red, total)
				num := red / g
				den := total / g
				stem := LocaleText{
					EN: fmt.Sprintf("A pouch holds %d red marbles and %d blue marbles. One marble is picked at random. What is the probability of picking a red marble? Write in simplest form.", red, blue),
					ID: fmt.Sprintf("Sebuah kantong berisi %d kelereng merah dan %d kelereng biru. Satu kelereng diambil secara acak. Berapa peluang terambil kelereng merah? Tuliskan dalam bentuk paling sederhana.", red, blue),
				}.For(locale)
				hint := LocaleText{
					EN: "Find the total number of marbles first, then write red ÷ total as a simplified fraction.",
					ID: "Hitung total seluruh kelereng terlebih dahulu, lalu tulis merah ÷ total dalam pecahan paling sederhana.",
				}.For(locale)
				step := fmt.Sprintf("%d ÷ %d = %d/%d", red, total, num, den)
				return AttachStagedHints(buildFraction("g6_probability_g6", seed, 6, "data-probability-g6",
					LocaleText{EN: "Probability of Events", ID: "Peluang Suatu Kejadian"}, "KURIKULUM_MERDEKA", 3,
					locale, stem, num, den, []string{hint}, []SolutionStep{{Text: step}}),
					StagedHintSpec{Kind: "frac_probability", N1: red, N2: blue})
			},
		},
	}
}
