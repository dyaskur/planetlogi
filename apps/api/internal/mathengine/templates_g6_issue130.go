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
	specs := []spec{
		{"g6_pie_remainder", "data-pie-remainder", LocaleText{EN: "Find a Missing Pie Chart Category", ID: "Mencari Kategori Diagram Lingkaran yang Hilang"}, 0, 3},
		{"g6_pie_compare_totals", "data-pie-compare-totals", LocaleText{EN: "Compare Equal Percentages of Different Totals", ID: "Membandingkan Persen Sama dari Total Berbeda"}, 1, 4},
		{"g6_pie_table_synthesis", "data-pie-table-synthesis", LocaleText{EN: "Combine a Pie Chart and a Table", ID: "Menggabungkan Diagram Lingkaran dan Tabel"}, 2, 4},
	}
	result := make([]TemplateMeta, 0, len(specs))
	for _, s := range specs {
		s := s
		result = append(result, TemplateMeta{Code: s.code, Grade: 6, SkillCode: s.skill, SkillName: s.name, TopicCode: "g6-pie-hots", CurriculumCode: "SINGAPORE_MOE", Curricula: []string{"SINGAPORE_MOE", "CAMBRIDGE_0096", "KURIKULUM_MERDEKA"}, Category: "CORE", Difficulty: s.difficulty, InputType: InputSingleNumeric,
			Generate: func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
				total := (2 + rng.Intn(20)) * 40
				slices := []map[string]any{{"label": "A", "pct": 25, "color": "#6366F1"}, {"label": "B", "pct": 25, "color": "#22D3EE"}, {"label": "C", "pct": 50, "color": "#FBBF24"}}
				var stem, hint, solution LocaleText
				var answer int
				switch s.kind {
				case 0:
					slices[1]["valueLabel"] = "?"
					answer = total / 4
					stem = LocaleText{EN: fmt.Sprintf("A survey of %d students is shown. How many chose category B?", total), ID: fmt.Sprintf("Survei terhadap %d siswa ditampilkan. Berapa siswa memilih kategori B?", total)}
					hint = LocaleText{EN: "Subtract the known percentages from 100%, then find that share of the total.", ID: "Kurangi persentase yang diketahui dari 100%, lalu hitung bagian tersebut dari total."}
					solution = LocaleText{EN: fmt.Sprintf("100%% − 25%% − 50%% = 25%%; 25%% of %d = %d students.", total, answer), ID: fmt.Sprintf("100%% − 25%% − 50%% = 25%%; 25%% dari %d = %d siswa.", total, answer)}
				case 1:
					other := total + 40*(1+rng.Intn(4))
					answer = (other - total) / 4
					stem = LocaleText{EN: fmt.Sprintf("Both schools have the same pie chart of student choices. School X surveyed %d students and school Y surveyed %d. How many more students chose A at school Y than at school X?", total, other), ID: fmt.Sprintf("Kedua sekolah memiliki diagram lingkaran pilihan siswa yang sama. Sekolah X menyurvei %d siswa dan sekolah Y menyurvei %d siswa. Berapa lebih banyak siswa yang memilih A di sekolah Y daripada di sekolah X?", total, other)}
					hint = LocaleText{EN: "Find 25% of each school's total before comparing.", ID: "Hitung 25% dari total tiap sekolah sebelum membandingkan."}
					solution = LocaleText{EN: fmt.Sprintf("25%% of %d = %d and 25%% of %d = %d. The difference is %d students.", total, total/4, other, other/4, answer), ID: fmt.Sprintf("25%% dari %d = %d dan 25%% dari %d = %d. Selisihnya %d siswa.", total, total/4, other, other/4, answer)}
				case 2:
					extra := 5 + rng.Intn(20)
					answer = total/4 + extra
					stem = LocaleText{EN: fmt.Sprintf("The chart shows choices from %d students in school X. The table lists the number choosing A at school Y: | School | A |; | Y | %d |. How many students chose A across both schools?", total, extra), ID: fmt.Sprintf("Diagram menunjukkan pilihan %d siswa di sekolah X. Tabel mencatat jumlah pemilih A di sekolah Y: | Sekolah | A |; | Y | %d |. Berapa jumlah siswa yang memilih A di kedua sekolah?", total, extra)}
					hint = LocaleText{EN: "Find the number choosing A in school X from the chart, then add the table count.", ID: "Cari jumlah pemilih A di sekolah X dari diagram, lalu tambahkan jumlah pada tabel."}
					solution = LocaleText{EN: fmt.Sprintf("25%% of %d = %d. Adding the table count gives %d + %d = %d students.", total, total/4, total/4, extra, answer), ID: fmt.Sprintf("25%% dari %d = %d. Tambahkan jumlah pada tabel: %d + %d = %d siswa.", total, total/4, total/4, extra, answer)}
				}
				return buildSingleNumeric(s.code, seed, 6, s.skill, s.name, "SINGAPORE_MOE", s.difficulty, "", LocaleText{}, locale, stem.For(locale), fmt.Sprint(answer), LocaleText{EN: "students", ID: "siswa"}.For(locale), []string{hint.For(locale)}, &DiagramSpec{Type: "pie_chart", Params: map[string]any{"slices": slices}}, []SolutionStep{{Text: solution.For(locale)}})
			},
		})
	}
	return result
}
