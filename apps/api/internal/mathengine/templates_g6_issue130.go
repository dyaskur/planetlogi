package mathengine

import (
	"fmt"
	"math/rand"
)

// grade6PieSynthesisTemplates adds separate outcomes without changing the existing
// pie chart generator or its versioned history.
func grade6PieSynthesisTemplates() []TemplateMeta {
	type spec struct {
		code, skill string
		name        LocaleText
		kind        int
		difficulty  int
	}
	// All percentages are multiples of 5; totals are multiples of 40 so every
	// slice count (total * pct / 100) is an exact integer.
	splits := [][3]int{
		{25, 25, 50},
		{20, 30, 50},
		{15, 35, 50},
		{20, 20, 60},
		{25, 35, 40},
		{30, 30, 40},
		{10, 40, 50},
	}
	labels := [3]string{"A", "B", "C"}
	specs := []spec{
		{"g6_pie_remainder", "data-pie-remainder", LocaleText{EN: "Find a Missing Pie Chart Category", ID: "Mencari Kategori Diagram Lingkaran yang Hilang"}, 0, 3},
		{"g6_pie_compare_totals", "data-pie-compare-totals", LocaleText{EN: "Compare Equal Percentages of Different Totals", ID: "Membandingkan Persen Sama dari Total Berbeda"}, 1, 4},
		{"g6_pie_table_synthesis", "data-pie-table-synthesis", LocaleText{EN: "Combine a Pie Chart and a Table", ID: "Menggabungkan Diagram Lingkaran dan Tabel"}, 2, 4},
	}
	result := make([]TemplateMeta, 0, len(specs))
	for _, s := range specs {
		s := s
		meta := TemplateMeta{Code: s.code, Grade: 6, SkillCode: s.skill, SkillName: s.name, TopicCode: "g6-pie-hots", CurriculumCode: "SINGAPORE_MOE", Curricula: []string{"SINGAPORE_MOE", "CAMBRIDGE_0096", "KURIKULUM_MERDEKA"}, Category: "CORE", Difficulty: s.difficulty, InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				split := splits[rng.Intn(len(splits))]
				total := (2 + rng.Intn(20)) * 40
				slices := []map[string]any{
					{"label": "A", "pct": split[0], "color": "#6366F1"},
					{"label": "B", "pct": split[1], "color": "#22D3EE"},
					{"label": "C", "pct": split[2], "color": "#FBBF24"},
				}
				var stem, hint, solution LocaleText
				var answer int
				switch s.kind {
				case 0:
					targetIdx := rng.Intn(3)
					targetPct := split[targetIdx]
					known1 := split[(targetIdx+1)%3]
					known2 := split[(targetIdx+2)%3]
					targetLabel := labels[targetIdx]
					slices[targetIdx]["valueLabel"] = "?"
					answer = (total * targetPct) / 100
					stem = LocaleText{
						EN: fmt.Sprintf("A survey of %d students is shown. How many chose category %s?", total, targetLabel),
						ID: fmt.Sprintf("Survei terhadap %d siswa ditampilkan. Berapa siswa memilih kategori %s?", total, targetLabel),
					}
					hint = LocaleText{
						EN: "Subtract the known percentages from 100%, then find that share of the total.",
						ID: "Kurangi persentase yang diketahui dari 100%, lalu hitung bagian tersebut dari total.",
					}
					solution = LocaleText{
						EN: fmt.Sprintf("100%% − %d%% − %d%% = %d%%; %d%% of %d = %d students.", known1, known2, targetPct, targetPct, total, answer),
						ID: fmt.Sprintf("100%% − %d%% − %d%% = %d%%; %d%% dari %d = %d siswa.", known1, known2, targetPct, targetPct, total, answer),
					}
				case 1:
					targetIdx := rng.Intn(3)
					targetPct := split[targetIdx]
					targetLabel := labels[targetIdx]
					other := total + 40*(1+rng.Intn(4))
					countX := (total * targetPct) / 100
					countY := (other * targetPct) / 100
					answer = countY - countX
					stem = LocaleText{
						EN: fmt.Sprintf("Both schools have the same pie chart of student choices. School X surveyed %d students and school Y surveyed %d. How many more students chose %s at school Y than at school X?", total, other, targetLabel),
						ID: fmt.Sprintf("Kedua sekolah memiliki diagram lingkaran pilihan siswa yang sama. Sekolah X menyurvei %d siswa dan sekolah Y menyurvei %d siswa. Berapa lebih banyak siswa yang memilih %s di sekolah Y daripada di sekolah X?", total, other, targetLabel),
					}
					hint = LocaleText{
						EN: fmt.Sprintf("Find %d%% of each school's total before comparing.", targetPct),
						ID: fmt.Sprintf("Hitung %d%% dari total tiap sekolah sebelum membandingkan.", targetPct),
					}
					solution = LocaleText{
						EN: fmt.Sprintf("%d%% of %d = %d and %d%% of %d = %d. The difference is %d students.", targetPct, total, countX, targetPct, other, countY, answer),
						ID: fmt.Sprintf("%d%% dari %d = %d dan %d%% dari %d = %d. Selisihnya %d siswa.", targetPct, total, countX, targetPct, other, countY, answer),
					}
				case 2:
					targetIdx := rng.Intn(3)
					targetPct := split[targetIdx]
					targetLabel := labels[targetIdx]
					extra := 5 + rng.Intn(20)
					countX := (total * targetPct) / 100
					answer = countX + extra
					stem = LocaleText{
						EN: fmt.Sprintf("The pie chart shows choices from %d students in school X. In school Y's survey record, %d students chose category %s. How many students chose %s across both schools?", total, extra, targetLabel, targetLabel),
						ID: fmt.Sprintf("Diagram lingkaran menunjukkan pilihan %d siswa di sekolah X. Pada catatan survei sekolah Y, %d siswa memilih kategori %s. Berapa jumlah siswa yang memilih %s di kedua sekolah?", total, extra, targetLabel, targetLabel),
					}
					hint = LocaleText{
						EN: fmt.Sprintf("Find the number choosing %s in school X from the chart, then add school Y's count.", targetLabel),
						ID: fmt.Sprintf("Cari jumlah pemilih %s di sekolah X dari diagram, lalu tambahkan jumlah dari sekolah Y.", targetLabel),
					}
					solution = LocaleText{
						EN: fmt.Sprintf("%d%% of %d = %d. Adding school Y's count gives %d + %d = %d students.", targetPct, total, countX, countX, extra, answer),
						ID: fmt.Sprintf("%d%% dari %d = %d. Tambahkan jumlah dari sekolah Y: %d + %d = %d siswa.", targetPct, total, countX, countX, extra, answer),
					}
				}
				return buildSingleNumeric(s.code, seed, 6, s.skill, s.name, "SINGAPORE_MOE", s.difficulty, "", LocaleText{}, locale, stem.For(locale), fmt.Sprint(answer), LocaleText{EN: "students", ID: "siswa"}.For(locale), []string{hint.For(locale)}, &DiagramSpec{Type: "pie_chart", Params: map[string]any{"slices": slices}}, []SolutionStep{{Text: solution.For(locale)}})
			},
		}
		if s.kind == 2 {
			// The first version wrote school Y's number in the text.
			meta.Version = 2
			meta.LegacyGenerate = meta.Generate
			meta.Generate = func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				split := splits[rng.Intn(len(splits))]
				total := (2 + rng.Intn(20)) * 40
				q := g6PieAndTable(rng, split, total)
				return buildSingleNumeric(s.code, seed, 6, s.skill, s.name, "SINGAPORE_MOE", s.difficulty, "", LocaleText{}, locale, q.stem.For(locale), fmt.Sprint(q.answer), LocaleText{EN: "students", ID: "siswa"}.For(locale), []string{q.hint.For(locale)}, q.diagram(split, locale), []SolutionStep{{Text: q.solution.For(locale)}})
			}
		}
		result = append(result, meta)
	}
	return result
}
