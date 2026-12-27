package mathengine

import "fmt"

// TopicMeta describes a curriculum topic grouping elementary micro-skills within a grade.
type TopicMeta struct {
	Code  string     `json:"code"`
	Grade int        `json:"grade"`
	Order int        `json:"order"`
	Name  LocaleText `json:"name"`
}

var topicCatalog = []TopicMeta{
	// Grade 1
	{Code: "g1-numbers-10", Grade: 1, Order: 1, Name: LocaleText{EN: "Numbers to 10", ID: "Bilangan sampai 10"}},
	{Code: "g1-numbers-20-100", Grade: 1, Order: 2, Name: LocaleText{EN: "Numbers to 20 & 100", ID: "Bilangan sampai 20 & 100"}},
	{Code: "g1-add-sub", Grade: 1, Order: 3, Name: LocaleText{EN: "Addition & Subtraction", ID: "Penjumlahan & Pengurangan"}},
	{Code: "g1-shapes-patterns", Grade: 1, Order: 4, Name: LocaleText{EN: "Shapes & Patterns", ID: "Bangun Datar & Pola"}},
	{Code: "g1-measurement-time-money", Grade: 1, Order: 5, Name: LocaleText{EN: "Length, Time & Money", ID: "Panjang, Waktu & Uang"}},
	{Code: "g1-mul-div-graphs", Grade: 1, Order: 6, Name: LocaleText{EN: "Equal Groups & Picture Graphs", ID: "Kelompok Sama & Grafik Gambar"}},

	// Grade 2
	{Code: "g2-numbers-1000", Grade: 2, Order: 1, Name: LocaleText{EN: "Numbers to 1,000", ID: "Bilangan sampai 1.000"}},
	{Code: "g2-add-sub-1000", Grade: 2, Order: 2, Name: LocaleText{EN: "Addition & Subtraction within 1,000", ID: "Penjumlahan & Pengurangan sampai 1.000"}},
	{Code: "g2-mul-div", Grade: 2, Order: 3, Name: LocaleText{EN: "Multiplication & Division", ID: "Perkalian & Pembagian"}},
	{Code: "g2-fractions", Grade: 2, Order: 4, Name: LocaleText{EN: "Introduction to Fractions", ID: "Pengenalan Pecahan"}},
	{Code: "g2-measurement-time-money", Grade: 2, Order: 5, Name: LocaleText{EN: "Measurement, Time & Money", ID: "Pengukuran, Waktu & Uang"}},
	{Code: "g2-shapes-graphs", Grade: 2, Order: 6, Name: LocaleText{EN: "2D/3D Shapes & Picture Graphs", ID: "Bangun Ruang & Grafik Gambar"}},

	// Grade 3
	{Code: "g3-numbers-10000", Grade: 3, Order: 1, Name: LocaleText{EN: "Numbers to 10,000", ID: "Bilangan sampai 10.000"}},
	{Code: "g3-mul-div", Grade: 3, Order: 2, Name: LocaleText{EN: "Multiplication & Division", ID: "Perkalian & Pembagian"}},
	{Code: "g3-fractions", Grade: 3, Order: 3, Name: LocaleText{EN: "Fractions", ID: "Pecahan"}},
	{Code: "g3-measurement-time", Grade: 3, Order: 4, Name: LocaleText{EN: "Length, Mass, Volume & Time", ID: "Panjang, Massa, Volume & Waktu"}},
	{Code: "g3-area-perimeter", Grade: 3, Order: 5, Name: LocaleText{EN: "Area & Perimeter", ID: "Luas & Keliling"}},
	{Code: "g3-angles-graphs", Grade: 3, Order: 6, Name: LocaleText{EN: "Angles, Lines & Bar Graphs", ID: "Sudut, Garis & Diagram Batang"}},

	// Grade 4
	{Code: "g4-numbers-factors", Grade: 4, Order: 1, Name: LocaleText{EN: "Numbers, Factors & Multiples", ID: "Bilangan, KPK & FPB"}},
	{Code: "g4-whole-ops", Grade: 4, Order: 2, Name: LocaleText{EN: "Multi-Digit Operations", ID: "Operasi Bilangan Cacah"}},
	{Code: "g4-fractions", Grade: 4, Order: 3, Name: LocaleText{EN: "Mixed Numbers & Fractions", ID: "Pecahan & Bilangan Campuran"}},
	{Code: "g4-decimals", Grade: 4, Order: 4, Name: LocaleText{EN: "Decimals", ID: "Desimal"}},
	{Code: "g4-geometry-time", Grade: 4, Order: 5, Name: LocaleText{EN: "Angles, Area, Symmetry & 24h Time", ID: "Sudut, Luas, Simetri & Waktu 24 Jam"}},
	{Code: "g4-data-hots", Grade: 4, Order: 6, Name: LocaleText{EN: "Tables, Graphs & HOTS", ID: "Tabel, Grafik & HOTS"}},

	// Grade 5
	{Code: "g5-whole-ops", Grade: 5, Order: 1, Name: LocaleText{EN: "Millions & Order of Operations", ID: "Jutaan & Urutan Operasi"}},
	{Code: "g5-fractions-decimals", Grade: 5, Order: 2, Name: LocaleText{EN: "Fractions & Decimals", ID: "Pecahan & Desimal"}},
	{Code: "g5-percentage", Grade: 5, Order: 3, Name: LocaleText{EN: "Percentage", ID: "Persentase"}},
	{Code: "g5-ratio-rate", Grade: 5, Order: 4, Name: LocaleText{EN: "Ratio & Rate", ID: "Rasio & Laju"}},
	{Code: "g5-geometry-volume", Grade: 5, Order: 5, Name: LocaleText{EN: "Triangles, Angles & Volume", ID: "Segitiga, Sudut & Volume"}},
	{Code: "g5-average-hots", Grade: 5, Order: 6, Name: LocaleText{EN: "Average & HOTS", ID: "Rata-rata & HOTS"}},

	// Grade 6
	{Code: "g6-algebra", Grade: 6, Order: 1, Name: LocaleText{EN: "Algebra", ID: "Aljabar"}},
	{Code: "g6-fractions-ratio-pct", Grade: 6, Order: 2, Name: LocaleText{EN: "Fractions, Ratio & Percentage", ID: "Pecahan, Rasio & Persentase"}},
	{Code: "g6-speed-rate", Grade: 6, Order: 3, Name: LocaleText{EN: "Speed, Distance & Time", ID: "Kecepatan, Jarak & Waktu"}},
	{Code: "g6-circles", Grade: 6, Order: 4, Name: LocaleText{EN: "Circles", ID: "Lingkaran"}},
	{Code: "g6-geometry-volume", Grade: 6, Order: 5, Name: LocaleText{EN: "Angles, Nets, Coordinates & Volume", ID: "Sudut, Jaring-Jaring, Koordinat & Volume"}},
	{Code: "g6-pie-hots", Grade: 6, Order: 6, Name: LocaleText{EN: "Pie Charts, Average, Probability & HOTS", ID: "Diagram Lingkaran, Rata-rata, Peluang & HOTS"}},
}

var topicByCode = func() map[string]TopicMeta {
	m := make(map[string]TopicMeta, len(topicCatalog))
	for _, t := range topicCatalog {
		m[t.Code] = t
	}
	return m
}()

// TopicsForGrade returns ordered canonical topic descriptors for grade 1..6 (or all when grade == 0).
func TopicsForGrade(grade int) []TopicMeta {
	out := make([]TopicMeta, 0, len(topicCatalog))
	for _, t := range topicCatalog {
		if grade <= 0 || t.Grade == grade {
			out = append(out, t)
		}
	}
	return out
}

// TopicOrder returns the pedagogical sort index for a topic code within its grade.
func TopicOrder(code string) int {
	if t, ok := topicByCode[code]; ok {
		return t.Order
	}
	return 99
}

type metaPatch struct {
	topicCode string
	curricula []string
	category  string
	ageBand   string
}

var baseTemplatePatches = map[string]metaPatch{
	// Grade 1
	"g1_add_within_20":         {topicCode: "g1-add-sub", curricula: []string{"SINGAPORE_MOE", "KURIKULUM_MERDEKA", "CAMBRIDGE_0096"}, category: "CORE"},
	"g1_sub_within_20":         {topicCode: "g1-add-sub", curricula: []string{"KURIKULUM_MERDEKA", "SINGAPORE_MOE", "CAMBRIDGE_0096"}, category: "CORE"},
	"g1_place_value_tens_ones": {topicCode: "g1-numbers-20-100", curricula: []string{"SINGAPORE_MOE", "CAMBRIDGE_0096", "KURIKULUM_MERDEKA"}, category: "CORE"},
	"g1_pattern_hots":          {topicCode: "g1-shapes-patterns", curricula: []string{"HOTS_WHEEL", "CHALLENGING_MATHS", "EXPLORER_SERIES"}, category: "HOTS", ageBand: "6-9"},
	"g1_number_bonds_10":       {topicCode: "g1-numbers-10", curricula: []string{"SINGAPORE_MOE", "KURIKULUM_MERDEKA", "CAMBRIDGE_0096"}, category: "CORE"},
	"g1_compare_numbers_mcq":   {topicCode: "g1-numbers-20-100", curricula: []string{"CAMBRIDGE_0096", "SINGAPORE_MOE", "KURIKULUM_MERDEKA"}, category: "CORE"},
	"g1_doubles_within_20":     {topicCode: "g1-add-sub", curricula: []string{"CAMBRIDGE_0096", "SINGAPORE_MOE"}, category: "CORE"},
	"g1_missing_subtrahend":    {topicCode: "g1-add-sub", curricula: []string{"CHALLENGING_MATHS", "SINGAPORE_MOE"}, category: "CHALLENGING"},
	"g1_skip_count_5":          {topicCode: "g1-shapes-patterns", curricula: []string{"EXPLORER_SERIES", "CAMBRIDGE_0096", "SINGAPORE_MOE"}, category: "EXPLORER"},
	"g1_ordinal_position":      {topicCode: "g1-numbers-10", curricula: []string{"KURIKULUM_MERDEKA", "SINGAPORE_MOE", "CAMBRIDGE_0096"}, category: "CORE"},

	// Grade 2
	"g2_add_within_1000":   {topicCode: "g2-add-sub-1000", curricula: []string{"KURIKULUM_MERDEKA", "SINGAPORE_MOE", "CAMBRIDGE_0096"}, category: "CORE"},
	"g2_mul_tables_2_5_10": {topicCode: "g2-mul-div", curricula: []string{"SINGAPORE_MOE", "KURIKULUM_MERDEKA", "CAMBRIDGE_0096"}, category: "CORE"},
	"g2_bar_model_compare": {topicCode: "g2-add-sub-1000", curricula: []string{"HOTS_WHEEL", "SINGAPORE_MOE", "EXPLORER_SERIES"}, category: "WORD_PROBLEM", ageBand: "6-9"},
	"g2_unit_fraction_mcq": {topicCode: "g2-fractions", curricula: []string{"CAMBRIDGE_0096", "SINGAPORE_MOE", "KURIKULUM_MERDEKA"}, category: "CORE"},
	"g2_sub_within_1000":   {topicCode: "g2-add-sub-1000", curricula: []string{"SINGAPORE_MOE", "KURIKULUM_MERDEKA", "CAMBRIDGE_0096"}, category: "CORE"},
	"g2_equal_sharing_div": {topicCode: "g2-mul-div", curricula: []string{"CAMBRIDGE_0096", "SINGAPORE_MOE", "KURIKULUM_MERDEKA"}, category: "CORE"},
	"g2_length_meters_cm":  {topicCode: "g2-measurement-time-money", curricula: []string{"KURIKULUM_MERDEKA", "SINGAPORE_MOE", "CAMBRIDGE_0096"}, category: "CORE"},
	"g2_fraction_build":    {topicCode: "g2-fractions", curricula: []string{"CAMBRIDGE_0096", "SINGAPORE_MOE"}, category: "CORE"},
	"g2_two_step_coins":    {topicCode: "g2-measurement-time-money", curricula: []string{"CHALLENGING_MATHS", "SINGAPORE_MOE", "EXPLORER_SERIES"}, category: "CHALLENGING"},
	"g2_clock_minutes":     {topicCode: "g2-measurement-time-money", curricula: []string{"EXPLORER_SERIES", "SINGAPORE_MOE", "KURIKULUM_MERDEKA"}, category: "EXPLORER"},

	// Grade 3
	"g3_mul_6_to_9":          {topicCode: "g3-mul-div", curricula: []string{"SINGAPORE_MOE", "KURIKULUM_MERDEKA", "CAMBRIDGE_0096"}, category: "CORE"},
	"g3_div_with_remainder":  {topicCode: "g3-mul-div", curricula: []string{"KURIKULUM_MERDEKA", "SINGAPORE_MOE", "EXPLORER_SERIES"}, category: "CORE"},
	"g3_area_perimeter_rect": {topicCode: "g3-area-perimeter", curricula: []string{"SINGAPORE_MOE", "CAMBRIDGE_0096", "KURIKULUM_MERDEKA"}, category: "CORE"},
	"g3_equiv_fraction":      {topicCode: "g3-fractions", curricula: []string{"CAMBRIDGE_0096", "SINGAPORE_MOE", "KURIKULUM_MERDEKA"}, category: "CORE"},
	"g3_add_sub_4digit":      {topicCode: "g3-numbers-10000", curricula: []string{"KURIKULUM_MERDEKA", "SINGAPORE_MOE", "CAMBRIDGE_0096"}, category: "CORE"},
	"g3_perimeter_square":    {topicCode: "g3-area-perimeter", curricula: []string{"CAMBRIDGE_0096", "SINGAPORE_MOE", "KURIKULUM_MERDEKA"}, category: "CORE"},
	"g3_fraction_add_input":  {topicCode: "g3-fractions", curricula: []string{"SINGAPORE_MOE", "KURIKULUM_MERDEKA"}, category: "CORE"},
	"g3_mass_kg_g":           {topicCode: "g3-measurement-time", curricula: []string{"EXPLORER_SERIES", "SINGAPORE_MOE", "KURIKULUM_MERDEKA"}, category: "EXPLORER"},
	"g3_hots_sum_diff":       {topicCode: "g3-numbers-10000", curricula: []string{"HOTS_WHEEL", "CHALLENGING_MATHS", "SINGAPORE_MOE"}, category: "HOTS", ageBand: "8-11"},
	"g3_multiple_mcq":        {topicCode: "g3-mul-div", curricula: []string{"CHALLENGING_MATHS", "CAMBRIDGE_0096"}, category: "CHALLENGING"},

	// Grade 4
	"g4_lcm_gcf":               {topicCode: "g4-numbers-factors", curricula: []string{"KURIKULUM_MERDEKA", "SINGAPORE_MOE", "CAMBRIDGE_0096"}, category: "CORE"},
	"g4_decimal_add_sub":       {topicCode: "g4-decimals", curricula: []string{"SINGAPORE_MOE", "KURIKULUM_MERDEKA", "CAMBRIDGE_0096"}, category: "CORE"},
	"g4_fraction_of_set":       {topicCode: "g4-fractions", curricula: []string{"SINGAPORE_MOE", "EXPLORER_SERIES", "KURIKULUM_MERDEKA"}, category: "WORD_PROBLEM"},
	"g4_work_backwards_hots":   {topicCode: "g4-data-hots", curricula: []string{"HOTS_WHEEL", "CHALLENGING_MATHS"}, category: "HOTS", ageBand: "8-11"},
	"g4_mul_2digit":            {topicCode: "g4-whole-ops", curricula: []string{"SINGAPORE_MOE", "KURIKULUM_MERDEKA", "CAMBRIDGE_0096"}, category: "CORE"},
	"g4_gcf_two_numbers":       {topicCode: "g4-numbers-factors", curricula: []string{"KURIKULUM_MERDEKA", "SINGAPORE_MOE"}, category: "CORE"},
	"g4_angles_triangle_mcq":   {topicCode: "g4-geometry-time", curricula: []string{"CAMBRIDGE_0096", "SINGAPORE_MOE", "KURIKULUM_MERDEKA"}, category: "CORE"},
	"g4_mixed_to_improper":     {topicCode: "g4-fractions", curricula: []string{"CAMBRIDGE_0096", "SINGAPORE_MOE", "KURIKULUM_MERDEKA"}, category: "CORE"},
	"g4_decimal_mul_10":        {topicCode: "g4-decimals", curricula: []string{"EXPLORER_SERIES", "SINGAPORE_MOE", "CAMBRIDGE_0096"}, category: "EXPLORER"},
	"g4_challenging_remainder": {topicCode: "g4-whole-ops", curricula: []string{"CHALLENGING_MATHS", "SINGAPORE_MOE"}, category: "CHALLENGING"},

	// Grade 5
	"g5_percentage_discount":  {topicCode: "g5-percentage", curricula: []string{"SINGAPORE_MOE", "KURIKULUM_MERDEKA", "EXPLORER_SERIES"}, category: "WORD_PROBLEM"},
	"g5_ratio_word_problem":   {topicCode: "g5-ratio-rate", curricula: []string{"SINGAPORE_MOE", "HOTS_WHEEL", "CHALLENGING_MATHS"}, category: "WORD_PROBLEM", ageBand: "8-11"},
	"g5_volume_cuboid":        {topicCode: "g5-geometry-volume", curricula: []string{"KURIKULUM_MERDEKA", "SINGAPORE_MOE", "CAMBRIDGE_0096"}, category: "CORE"},
	"g5_average_mean":         {topicCode: "g5-average-hots", curricula: []string{"CAMBRIDGE_0096", "SINGAPORE_MOE", "KURIKULUM_MERDEKA"}, category: "CORE"},
	"g5_fraction_add_unlike":  {topicCode: "g5-fractions-decimals", curricula: []string{"CAMBRIDGE_0096", "SINGAPORE_MOE", "KURIKULUM_MERDEKA"}, category: "CORE"},
	"g5_percentage_increase":  {topicCode: "g5-percentage", curricula: []string{"SINGAPORE_MOE", "KURIKULUM_MERDEKA"}, category: "WORD_PROBLEM"},
	"g5_triangle_area":        {topicCode: "g5-geometry-volume", curricula: []string{"KURIKULUM_MERDEKA", "SINGAPORE_MOE", "CAMBRIDGE_0096"}, category: "CORE"},
	"g5_ratio_simplify_mcq":   {topicCode: "g5-ratio-rate", curricula: []string{"HOTS_WHEEL", "SINGAPORE_MOE", "CAMBRIDGE_0096"}, category: "CORE", ageBand: "8-11"},
	"g5_average_total":        {topicCode: "g5-average-hots", curricula: []string{"CHALLENGING_MATHS", "SINGAPORE_MOE"}, category: "CHALLENGING"},
	"g5_unit_conversion_rate": {topicCode: "g5-ratio-rate", curricula: []string{"EXPLORER_SERIES", "SINGAPORE_MOE"}, category: "EXPLORER"},

	// Grade 6
	"g6_algebra_linear":        {topicCode: "g6-algebra", curricula: []string{"SINGAPORE_MOE", "CAMBRIDGE_0096", "KURIKULUM_MERDEKA"}, category: "CORE"},
	"g6_speed_distance_time":   {topicCode: "g6-speed-rate", curricula: []string{"SINGAPORE_MOE", "KURIKULUM_MERDEKA", "EXPLORER_SERIES"}, category: "WORD_PROBLEM"},
	"g6_circle_circumference":  {topicCode: "g6-circles", curricula: []string{"KURIKULUM_MERDEKA", "SINGAPORE_MOE", "CAMBRIDGE_0096"}, category: "CORE"},
	"g6_supposition_hots":      {topicCode: "g6-pie-hots", curricula: []string{"HOTS_WHEEL", "CHALLENGING_MATHS", "EXPLORER_SERIES"}, category: "HOTS", ageBand: "10-13"},
	"g6_algebra_two_step":      {topicCode: "g6-algebra", curricula: []string{"CAMBRIDGE_0096", "SINGAPORE_MOE"}, category: "CORE"},
	"g6_fraction_divide":       {topicCode: "g6-fractions-ratio-pct", curricula: []string{"SINGAPORE_MOE", "KURIKULUM_MERDEKA", "CAMBRIDGE_0096"}, category: "CORE"},
	"g6_circle_area":           {topicCode: "g6-circles", curricula: []string{"KURIKULUM_MERDEKA", "SINGAPORE_MOE", "CAMBRIDGE_0096"}, category: "CORE"},
	"g6_speed_time_mcq":        {topicCode: "g6-speed-rate", curricula: []string{"EXPLORER_SERIES", "SINGAPORE_MOE"}, category: "EXPLORER"},
	"g6_percent_discount_orig": {topicCode: "g6-fractions-ratio-pct", curricula: []string{"HOTS_WHEEL", "SINGAPORE_MOE", "CHALLENGING_MATHS"}, category: "HOTS", ageBand: "10-13"},
	"g6_ratio_age_diff":        {topicCode: "g6-pie-hots", curricula: []string{"CHALLENGING_MATHS", "SINGAPORE_MOE", "EXPLORER_SERIES"}, category: "CHALLENGING"},
}

func enrichTemplateMeta(t TemplateMeta) TemplateMeta {
	if p, ok := baseTemplatePatches[t.Code]; ok {
		if t.TopicCode == "" {
			t.TopicCode = p.topicCode
		}
		if len(t.Curricula) == 0 {
			t.Curricula = append([]string(nil), p.curricula...)
		}
		if t.Category == "" {
			t.Category = p.category
		}
		if t.AgeBand == "" {
			t.AgeBand = p.ageBand
		}
	}
	if len(t.Curricula) == 0 && t.CurriculumCode != "" {
		t.Curricula = []string{t.CurriculumCode}
	}
	if t.Category == "" {
		switch t.CurriculumCode {
		case "HOTS_WHEEL":
			t.Category = "HOTS"
		case "CHALLENGING_MATHS":
			t.Category = "CHALLENGING"
		case "EXPLORER_SERIES":
			t.Category = "EXPLORER"
		default:
			t.Category = "CORE"
		}
	}
	if t.AgeBand == "" && t.HeuristicCode != "" {
		switch {
		case t.Grade <= 2:
			t.AgeBand = "6-9"
		case t.Grade <= 4:
			t.AgeBand = "8-11"
		default:
			t.AgeBand = "10-13"
		}
	}
	if t.TopicName.EN == "" {
		if meta, ok := topicByCode[t.TopicCode]; ok {
			t.TopicName = meta.Name
		}
	}
	if t.InputType == InputMCQ && t.Version < mcqShuffleVersion {
		t.Version = mcqShuffleVersion
	}
	return t
}

func buildMCQWithDiagram(
	code string,
	seed int64,
	grade int,
	skillCode string,
	skillName LocaleText,
	curriculumCode string,
	difficulty int,
	heuristicCode string,
	heuristicName LocaleText,
	locale string,
	stem string,
	options []MCQOption,
	correctKey string,
	hints []string,
	diagram *DiagramSpec,
	steps []SolutionStep,
) GeneratedProblem {
	return GeneratedProblem{
		Question: RenderedQuestion{
			ID:             fmt.Sprintf("PL-G%d-%s-%d", grade, code, seed),
			TemplateCode:   code,
			Seed:           seed,
			Grade:          grade,
			SkillCode:      skillCode,
			SkillName:      skillName.For(locale),
			CurriculumCode: curriculumCode,
			Difficulty:     difficulty,
			HeuristicCode:  heuristicCode,
			HeuristicName:  heuristicName.For(locale),
			InputType:      InputMCQ,
			Locale:         locale,
			Stem:           stem,
			TTSText:        VerbalizeMath(stem, locale),
			Hints:          hints,
			Options:        options,
			Diagram:        diagram,
		},
		Solution: WorkedSolution{
			CorrectAnswers: map[string]string{"choice": correctKey},
			Steps:          steps,
		},
		GradingStrategy: "exact_choice",
	}
}

func buildMultiNumericWithDiagram(
	code string,
	seed int64,
	grade int,
	skillCode string,
	skillName LocaleText,
	curriculumCode string,
	difficulty int,
	locale string,
	stem string,
	parts []InputPart,
	answers map[string]string,
	hints []string,
	diagram *DiagramSpec,
	steps []SolutionStep,
) GeneratedProblem {
	return GeneratedProblem{
		Question: RenderedQuestion{
			ID:             fmt.Sprintf("PL-G%d-%s-%d", grade, code, seed),
			TemplateCode:   code,
			Seed:           seed,
			Grade:          grade,
			SkillCode:      skillCode,
			SkillName:      skillName.For(locale),
			CurriculumCode: curriculumCode,
			Difficulty:     difficulty,
			InputType:      InputMultiNumeric,
			Locale:         locale,
			Stem:           stem,
			TTSText:        VerbalizeMath(stem, locale),
			Hints:          hints,
			Parts:          parts,
			Diagram:        diagram,
		},
		Solution: WorkedSolution{
			CorrectAnswers: answers,
			Steps:          steps,
		},
		GradingStrategy: "exact_multi_numeric",
	}
}

func buildFractionWithDiagram(
	code string,
	seed int64,
	grade int,
	skillCode string,
	skillName LocaleText,
	curriculumCode string,
	difficulty int,
	locale string,
	stem string,
	num, den int,
	hints []string,
	diagram *DiagramSpec,
	steps []SolutionStep,
) GeneratedProblem {
	p := buildFraction(code, seed, grade, skillCode, skillName, curriculumCode, difficulty, locale, stem, num, den, hints, steps)
	p.Question.Diagram = diagram
	return p
}
