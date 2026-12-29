package mathengine

import (
	"fmt"
	"math/big"
	"math/rand"
	"regexp"
	"strconv"
	"strings"
	"testing"
)

var (
	reDigits = regexp.MustCompile(`\d+`)

	reG6PercentIncreaseEN = regexp.MustCompile(`^A station had (\d+) visitors last week\. This week, visitors increased by (\d+)%\. How many visitors came this week\?$`)
	reG6PercentIncreaseID = regexp.MustCompile(`^Sebuah stasiun menerima (\d+) pengunjung minggu lalu\. Minggu ini naik (\d+)%\. Berapa pengunjung minggu ini\?$`)

	reG5PercentageDiscountEN = regexp.MustCompile(`^A space telescope costs \$(\d+)\. During Galaxy Week it has a (\d+)% discount\. What is the sale price\?$`)
	reG5PercentageDiscountID = regexp.MustCompile(`^Sebuah teleskop antariksa berharga (\d+) koin\. Saat Pekan Galaksi ada diskon (\d+)%\. Berapa harga setelah diskon\?$`)

	reG5PercentageIncreaseEN = regexp.MustCompile(`^A moon colony had (\d+) robots and increased its fleet by (\d+)%\. How many robots are there now\?$`)
	reG5PercentageIncreaseID = regexp.MustCompile(`^Koloni bulan memiliki (\d+) robot dan menambah armadanya sebesar (\d+)%\. Berapa jumlah robot sekarang\?$`)

	reG5PercentOfQuantityEN = regexp.MustCompile(`^Find (\d+)% of (\d+)\.$`)
	reG5PercentOfQuantityID = regexp.MustCompile(`^Hitung (\d+)% dari (\d+)\.$`)

	reG5PercentTaxTotalEN = regexp.MustCompile(`^A star drone costs (\d+) Astro Coins before a (\d+)% tax\. What is the total price including tax\?$`)
	reG5PercentTaxTotalID = regexp.MustCompile(`^Drone bintang berharga (\d+) Koin Astro sebelum pajak (\d+)%\. Berapa harga total termasuk pajak\?$`)

	reG6PercentDiscountOrigEN = regexp.MustCompile(`^After a (\d+)% discount, a star telescope costs (\d+) Astro Coins\. What was its original price\?$`)
	reG6PercentDiscountOrigID = regexp.MustCompile(`^Setelah diskon (\d+)%, sebuah teleskop bintang berharga (\d+) Koin Astro\. Berapa harga awalnya\?$`)

	reG6PercentChangeEN = regexp.MustCompile(`^Energy output rose from (\d+) units to (\d+) units\. What was the percentage increase\?$`)
	reG6PercentChangeID = regexp.MustCompile(`^Keluaran energi naik dari (\d+) unit menjadi (\d+) unit\. Berapa persen kenaikannya\?$`)

	reG6PieChartReadEN = regexp.MustCompile(`^A survey of (\d{1,3}(?:,\d{3})*) students is shown in the pie chart\. How many students chose Math \((\d+)%\)\?$`)
	reG6PieChartReadID = regexp.MustCompile(`^Survei (\d{1,3}(?:\.\d{3})*) siswa ditampilkan pada diagram lingkaran\. Berapa siswa yang memilih Matematika \((\d+)%\)\?$`)

	reG5FracToPercentEN = regexp.MustCompile(`^Convert (\d+)/(\d+) into a percentage\.$`)
	reG5FracToPercentID = regexp.MustCompile(`^Ubah pecahan (\d+)/(\d+) menjadi bentuk persen\.$`)
)

type percentageTemplateExactnessCase struct {
	code string
	run  func(t *testing.T)
}

func percentageTemplateExactnessCases() []percentageTemplateExactnessCase {
	return []percentageTemplateExactnessCase{
		{"g6_percent_increase", testG6PercentIncreaseExactness},
		{"g5_percentage_discount", testG5PercentageDiscountExactness},
		{"g5_percentage_increase", testG5PercentageIncreaseExactness},
		{"g5_percent_of_quantity", testG5PercentOfQuantityExactness},
		{"g5_percent_tax_total", testG5PercentTaxTotalExactness},
		{"g6_percent_discount_orig", testG6PercentDiscountOrigExactness},
		{"g6_percent_change", testG6PercentChangeExactness},
		{"g6_pie_chart_read", testG6PieChartReadExactness},
		{"g6_pie_remainder", TestIssue130PieSynthesis},
		{"g6_pie_compare_totals", TestIssue130PieSynthesis},
		{"g6_pie_table_synthesis", TestIssue130PieSynthesis},
		{"g5_frac_to_percent", testG5FracToPercentExactness},
	}
}

func TestPercentageTemplatesExactnessAndBilingualParity(t *testing.T) {
	for _, tc := range percentageTemplateExactnessCases() {
		t.Run(tc.code, tc.run)
	}
}

func TestPercentageTemplateExactnessGuardCoversRegistry(t *testing.T) {
	suite := map[string]bool{}
	for _, tc := range percentageTemplateExactnessCases() {
		suite[tc.code] = true
	}

	registry := map[string]bool{}
	for _, meta := range Registry() {
		if registry[meta.Code] {
			t.Fatalf("duplicate template code %q in Registry()", meta.Code)
		}
		registry[meta.Code] = true

		metaName := strings.ToLower(meta.Code + " " + meta.SkillCode)
		namedPercent := strings.Contains(metaName, "percent") || strings.Contains(metaName, "pct")
		emitsPercent := false
		for _, locale := range []string{"en", "id"} {
			for seed := int64(1); seed <= 5; seed++ {
				problem := generatePercentProblem(t, meta, seed, locale)
				if problemEmitsPercentSymbol(problem) {
					emitsPercent = true
					break
				}
			}
			if emitsPercent {
				break
			}
		}
		if (namedPercent || emitsPercent) && !suite[meta.Code] {
			t.Errorf("percentage template %q (skill %q) is not covered by the exactness suite (named=%t emitsPercent=%t)", meta.Code, meta.SkillCode, namedPercent, emitsPercent)
		}
	}

	for code := range suite {
		if !registry[code] {
			t.Errorf("exactness suite covers %q, which is missing from Registry()", code)
		}
	}
}

func problemEmitsPercentSymbol(problem GeneratedProblem) bool {
	if strings.Contains(problem.Question.Stem, "%") {
		return true
	}
	for _, part := range problem.Question.Parts {
		if strings.Contains(part.Label, "%") || strings.Contains(part.Prefix, "%") || strings.Contains(part.Suffix, "%") {
			return true
		}
	}
	for _, hint := range problem.Question.Hints {
		if strings.Contains(hint, "%") {
			return true
		}
	}
	for _, step := range problem.Solution.Steps {
		if strings.Contains(step.Text, "%") {
			return true
		}
	}
	return false
}

func testG6PercentIncreaseExactness(t *testing.T) {
	meta := mustPercentTemplate(t, "g6_percent_increase")
	seenPcts := map[int]bool{}
	allowedPcts := map[int]bool{10: true, 20: true, 25: true, 30: true, 50: true}

	for seed := int64(1); seed <= 2000; seed++ {
		en := generatePercentProblem(t, meta, seed, "en")
		id := generatePercentProblem(t, meta, seed, "id")
		enBase, enPct := parseTwoStemInts(t, reG6PercentIncreaseEN, en.Question.Stem, fmt.Sprintf("g6_percent_increase en seed=%d", seed))
		idBase, idPct := parseTwoStemInts(t, reG6PercentIncreaseID, id.Question.Stem, fmt.Sprintf("g6_percent_increase id seed=%d", seed))
		requireBilingualPairAndAnswerParity(t, fmt.Sprintf("g6_percent_increase seed=%d", seed), [2]int{enBase, enPct}, [2]int{idBase, idPct}, en, id)

		if !allowedPcts[enPct] {
			t.Fatalf("g6_percent_increase seed=%d: unexpected percentage %d", seed, enPct)
		}
		seenPcts[enPct] = true

		cases := []struct {
			locale  string
			problem GeneratedProblem
			base    int
			pct     int
		}{
			{"en", en, enBase, enPct},
			{"id", id, idBase, idPct},
		}
		for _, tc := range cases {
			label := fmt.Sprintf("g6_percent_increase %s seed=%d", tc.locale, seed)
			requireDivisibleBy100(t, label, tc.base, tc.pct)
			increase := exactIntValue(t, label+" increase", ratTimesPercent(tc.base, tc.pct))
			total := requireExactAnswer(t, label, ratTimesRatio(tc.base, 100+tc.pct, 100), tc.problem.Solution.CorrectAnswers["answer"])
			if total != tc.base+increase {
				t.Fatalf("%s: exact total %d != base %d + increase %d", label, total, tc.base, increase)
			}
			requireExactStepTexts(t, label, tc.problem, fmt.Sprintf("%d + %d = %d", tc.base, increase, total))
			requireHintPercentAndBase(t, label, tc.problem.Question.Hints, tc.pct, tc.base)
			requireGradeChecks(t, label, tc.problem, total)
		}
	}

	for _, pct := range []int{10, 20, 25, 30, 50} {
		if !seenPcts[pct] {
			t.Fatalf("g6_percent_increase: expected percentage %d to occur across seeds 1..2000", pct)
		}
	}
}

func testG5PercentageDiscountExactness(t *testing.T) {
	meta := mustPercentTemplate(t, "g5_percentage_discount")
	for seed := int64(1); seed <= 2000; seed++ {
		en := generatePercentProblem(t, meta, seed, "en")
		id := generatePercentProblem(t, meta, seed, "id")
		enPrice, enPct := parseTwoStemInts(t, reG5PercentageDiscountEN, en.Question.Stem, fmt.Sprintf("g5_percentage_discount en seed=%d", seed))
		idPrice, idPct := parseTwoStemInts(t, reG5PercentageDiscountID, id.Question.Stem, fmt.Sprintf("g5_percentage_discount id seed=%d", seed))
		requireBilingualPairAndAnswerParity(t, fmt.Sprintf("g5_percentage_discount seed=%d", seed), [2]int{enPrice, enPct}, [2]int{idPrice, idPct}, en, id)

		cases := []struct {
			locale  string
			problem GeneratedProblem
			price   int
			pct     int
		}{
			{"en", en, enPrice, enPct},
			{"id", id, idPrice, idPct},
		}
		for _, tc := range cases {
			label := fmt.Sprintf("g5_percentage_discount %s seed=%d", tc.locale, seed)
			requireDivisibleBy100(t, label, tc.price, tc.pct)
			discount := exactIntValue(t, label+" discount", ratTimesPercent(tc.price, tc.pct))
			sale := requireExactAnswer(t, label, ratTimesRatio(tc.price, 100-tc.pct, 100), tc.problem.Solution.CorrectAnswers["answer"])
			if tc.price-discount != sale {
				t.Fatalf("%s: exact sale %d != price %d - discount %d", label, sale, tc.price, discount)
			}
			requireExactStepTexts(t, label, tc.problem,
				fmt.Sprintf("%d%% × %d = %d", tc.pct, tc.price, discount),
				fmt.Sprintf("%d − %d = %d", tc.price, discount, sale),
			)
			requireGradeChecks(t, label, tc.problem, sale)
		}
	}
}

func testG5PercentageIncreaseExactness(t *testing.T) {
	meta := mustPercentTemplate(t, "g5_percentage_increase")
	for seed := int64(1); seed <= 2000; seed++ {
		en := generatePercentProblem(t, meta, seed, "en")
		id := generatePercentProblem(t, meta, seed, "id")
		enBase, enPct := parseTwoStemInts(t, reG5PercentageIncreaseEN, en.Question.Stem, fmt.Sprintf("g5_percentage_increase en seed=%d", seed))
		idBase, idPct := parseTwoStemInts(t, reG5PercentageIncreaseID, id.Question.Stem, fmt.Sprintf("g5_percentage_increase id seed=%d", seed))
		requireBilingualPairAndAnswerParity(t, fmt.Sprintf("g5_percentage_increase seed=%d", seed), [2]int{enBase, enPct}, [2]int{idBase, idPct}, en, id)

		cases := []struct {
			locale  string
			problem GeneratedProblem
			base    int
			pct     int
		}{
			{"en", en, enBase, enPct},
			{"id", id, idBase, idPct},
		}
		for _, tc := range cases {
			label := fmt.Sprintf("g5_percentage_increase %s seed=%d", tc.locale, seed)
			requireDivisibleBy100(t, label, tc.base, tc.pct)
			total := requireExactAnswer(t, label, ratTimesRatio(tc.base, 100+tc.pct, 100), tc.problem.Solution.CorrectAnswers["answer"])
			requireExactStepTexts(t, label, tc.problem, fmt.Sprintf("%d + (%d%% × %d) = %d", tc.base, tc.pct, tc.base, total))
			requireGradeChecks(t, label, tc.problem, total)
		}
	}
}

func testG5PercentOfQuantityExactness(t *testing.T) {
	meta := mustPercentTemplate(t, "g5_percent_of_quantity")
	for seed := int64(1); seed <= 2000; seed++ {
		en := generatePercentProblem(t, meta, seed, "en")
		id := generatePercentProblem(t, meta, seed, "id")
		enPct, enTotal := parseTwoStemInts(t, reG5PercentOfQuantityEN, en.Question.Stem, fmt.Sprintf("g5_percent_of_quantity en seed=%d", seed))
		idPct, idTotal := parseTwoStemInts(t, reG5PercentOfQuantityID, id.Question.Stem, fmt.Sprintf("g5_percent_of_quantity id seed=%d", seed))
		requireBilingualPairAndAnswerParity(t, fmt.Sprintf("g5_percent_of_quantity seed=%d", seed), [2]int{enPct, enTotal}, [2]int{idPct, idTotal}, en, id)

		cases := []struct {
			locale  string
			problem GeneratedProblem
			pct     int
			total   int
		}{
			{"en", en, enPct, enTotal},
			{"id", id, idPct, idTotal},
		}
		for _, tc := range cases {
			label := fmt.Sprintf("g5_percent_of_quantity %s seed=%d", tc.locale, seed)
			requireDivisibleBy100(t, label, tc.total, tc.pct)
			answer := requireExactAnswer(t, label, ratTimesPercent(tc.total, tc.pct), tc.problem.Solution.CorrectAnswers["answer"])
			requireExactStepTexts(t, label, tc.problem, fmt.Sprintf("(%d × %d) ÷ 100 = %d", tc.pct, tc.total, answer))
			requireGradeChecks(t, label, tc.problem, answer)
		}
	}
}

func testG5PercentTaxTotalExactness(t *testing.T) {
	meta := mustPercentTemplate(t, "g5_percent_tax_total")
	for seed := int64(1); seed <= 2000; seed++ {
		en := generatePercentProblem(t, meta, seed, "en")
		id := generatePercentProblem(t, meta, seed, "id")
		enBase, enTaxPct := parseTwoStemInts(t, reG5PercentTaxTotalEN, en.Question.Stem, fmt.Sprintf("g5_percent_tax_total en seed=%d", seed))
		idBase, idTaxPct := parseTwoStemInts(t, reG5PercentTaxTotalID, id.Question.Stem, fmt.Sprintf("g5_percent_tax_total id seed=%d", seed))
		requireBilingualPairAndAnswerParity(t, fmt.Sprintf("g5_percent_tax_total seed=%d", seed), [2]int{enBase, enTaxPct}, [2]int{idBase, idTaxPct}, en, id)

		cases := []struct {
			locale  string
			problem GeneratedProblem
			base    int
			taxPct  int
		}{
			{"en", en, enBase, enTaxPct},
			{"id", id, idBase, idTaxPct},
		}
		for _, tc := range cases {
			label := fmt.Sprintf("g5_percent_tax_total %s seed=%d", tc.locale, seed)
			requireDivisibleBy100(t, label, tc.base, tc.taxPct)
			tax := exactIntValue(t, label+" tax", ratTimesPercent(tc.base, tc.taxPct))
			total := requireExactAnswer(t, label, ratTimesRatio(tc.base, 100+tc.taxPct, 100), tc.problem.Solution.CorrectAnswers["answer"])
			if total != tc.base+tax {
				t.Fatalf("%s: exact total %d != base %d + tax %d", label, total, tc.base, tax)
			}
			expectedStep := fmt.Sprintf("Tax = %d → Total = %d + %d = %d", tax, tc.base, tax, total)
			if tc.locale == "id" {
				expectedStep = fmt.Sprintf("Pajak = %d → Total = %d + %d = %d", tax, tc.base, tax, total)
			}
			requireExactStepTexts(t, label, tc.problem, expectedStep)
			requireGradeChecks(t, label, tc.problem, total)
		}
	}
}

func testG6PercentDiscountOrigExactness(t *testing.T) {
	meta := mustPercentTemplate(t, "g6_percent_discount_orig")
	for seed := int64(1); seed <= 2000; seed++ {
		en := generatePercentProblem(t, meta, seed, "en")
		id := generatePercentProblem(t, meta, seed, "id")
		enDiscountPct, enSale := parseTwoStemInts(t, reG6PercentDiscountOrigEN, en.Question.Stem, fmt.Sprintf("g6_percent_discount_orig en seed=%d", seed))
		idDiscountPct, idSale := parseTwoStemInts(t, reG6PercentDiscountOrigID, id.Question.Stem, fmt.Sprintf("g6_percent_discount_orig id seed=%d", seed))
		requireBilingualPairAndAnswerParity(t, fmt.Sprintf("g6_percent_discount_orig seed=%d", seed), [2]int{enDiscountPct, enSale}, [2]int{idDiscountPct, idSale}, en, id)

		cases := []struct {
			locale      string
			problem     GeneratedProblem
			discountPct int
			sale        int
		}{
			{"en", en, enDiscountPct, enSale},
			{"id", id, idDiscountPct, idSale},
		}
		for _, tc := range cases {
			label := fmt.Sprintf("g6_percent_discount_orig %s seed=%d", tc.locale, seed)
			orig := requireExactAnswer(t, label, ratTimesRatio(tc.sale, 100, 100-tc.discountPct), tc.problem.Solution.CorrectAnswers["answer"])
			expectedStep := fmt.Sprintf("%d%% = %d → 100%% = %d ÷ 0.8 = %d", 100-tc.discountPct, tc.sale, tc.sale, orig)
			if tc.locale == "id" {
				expectedStep = fmt.Sprintf("%d%% = %d → 100%% = %d ÷ 0,8 = %d", 100-tc.discountPct, tc.sale, tc.sale, orig)
			}
			requireExactStepTexts(t, label, tc.problem, expectedStep)
			requireGradeChecks(t, label, tc.problem, orig)
		}
	}
}

func testG6PercentChangeExactness(t *testing.T) {
	meta := mustPercentTemplate(t, "g6_percent_change")
	for seed := int64(1); seed <= 2000; seed++ {
		en := generatePercentProblem(t, meta, seed, "en")
		id := generatePercentProblem(t, meta, seed, "id")
		enBase, enEnd := parseTwoStemInts(t, reG6PercentChangeEN, en.Question.Stem, fmt.Sprintf("g6_percent_change en seed=%d", seed))
		idBase, idEnd := parseTwoStemInts(t, reG6PercentChangeID, id.Question.Stem, fmt.Sprintf("g6_percent_change id seed=%d", seed))
		requireBilingualPairAndAnswerParity(t, fmt.Sprintf("g6_percent_change seed=%d", seed), [2]int{enBase, enEnd}, [2]int{idBase, idEnd}, en, id)

		cases := []struct {
			locale  string
			problem GeneratedProblem
			base    int
			end     int
		}{
			{"en", en, enBase, enEnd},
			{"id", id, idBase, idEnd},
		}
		for _, tc := range cases {
			label := fmt.Sprintf("g6_percent_change %s seed=%d", tc.locale, seed)
			pct := requireExactAnswer(t, label, ratTimesRatio(tc.end-tc.base, 100, tc.base), tc.problem.Solution.CorrectAnswers["answer"])
			requireExactStepTexts(t, label, tc.problem, fmt.Sprintf("(%d ÷ %d) × 100%% = %d%%", tc.end-tc.base, tc.base, pct))
			requireGradeChecks(t, label, tc.problem, pct)
		}
	}
}

func testG6PieChartReadExactness(t *testing.T) {
	meta := mustPercentTemplate(t, "g6_pie_chart_read")
	parseLocaleTotal := func(raw, locale, label string) int {
		t.Helper()
		sep := ","
		if locale == "id" {
			sep = "."
		}
		plain := strings.ReplaceAll(raw, sep, "")
		val, err := strconv.Atoi(plain)
		if err != nil {
			t.Fatalf("%s: invalid formatted total %q: %v", label, raw, err)
		}
		if want := formatLocaleInt(val, locale); raw != want {
			t.Fatalf("%s: total %q is not strictly formatted for %s (want %q)", label, raw, locale, want)
		}
		return val
	}
	for seed := int64(1); seed <= 2000; seed++ {
		en := generatePercentProblem(t, meta, seed, "en")
		id := generatePercentProblem(t, meta, seed, "id")
		enM := reG6PieChartReadEN.FindStringSubmatch(en.Question.Stem)
		if len(enM) != 3 {
			t.Fatalf("g6_pie_chart_read en seed=%d: stem %q did not match %s", seed, en.Question.Stem, reG6PieChartReadEN)
		}
		enTotal := parseLocaleTotal(enM[1], "en", fmt.Sprintf("g6_pie_chart_read en seed=%d", seed))
		enPct, err := strconv.Atoi(enM[2])
		if err != nil {
			t.Fatalf("g6_pie_chart_read en seed=%d: invalid pct %q: %v", seed, enM[2], err)
		}
		idM := reG6PieChartReadID.FindStringSubmatch(id.Question.Stem)
		if len(idM) != 3 {
			t.Fatalf("g6_pie_chart_read id seed=%d: stem %q did not match %s", seed, id.Question.Stem, reG6PieChartReadID)
		}
		idTotal := parseLocaleTotal(idM[1], "id", fmt.Sprintf("g6_pie_chart_read id seed=%d", seed))
		idPct, err := strconv.Atoi(idM[2])
		if err != nil {
			t.Fatalf("g6_pie_chart_read id seed=%d: invalid pct %q: %v", seed, idM[2], err)
		}
		requireBilingualPairAndAnswerParity(t, fmt.Sprintf("g6_pie_chart_read seed=%d", seed), [2]int{enTotal, enPct}, [2]int{idTotal, idPct}, en, id)

		cases := []struct {
			locale  string
			problem GeneratedProblem
			total   int
			pct     int
		}{
			{"en", en, enTotal, enPct},
			{"id", id, idTotal, idPct},
		}
		for _, tc := range cases {
			label := fmt.Sprintf("g6_pie_chart_read %s seed=%d", tc.locale, seed)
			requireDivisibleBy100(t, label, tc.total, tc.pct)
			answer := requireExactAnswer(t, label, ratTimesPercent(tc.total, tc.pct), tc.problem.Solution.CorrectAnswers["answer"])
			totalDisp := formatLocaleInt(tc.total, tc.locale)
			answerDisp := formatLocaleInt(answer, tc.locale)
			wantHint := fmt.Sprintf("Compute %d%% of %s.", tc.pct, totalDisp)
			if tc.locale == "id" {
				wantHint = fmt.Sprintf("Hitung %d%% dari %s.", tc.pct, totalDisp)
			}
			if len(tc.problem.Question.Hints) != 1 || tc.problem.Question.Hints[0] != wantHint {
				t.Fatalf("%s: hint = %q, want %q", label, tc.problem.Question.Hints, wantHint)
			}
			requireExactStepTexts(t, label, tc.problem, fmt.Sprintf("(%d/100) × %s = %s", tc.pct, totalDisp, answerDisp))
			requirePieChartSlices(t, label, tc.problem, tc.pct, tc.locale)
			requireGradeChecks(t, label, tc.problem, answer)
		}
	}
}

func testG5FracToPercentExactness(t *testing.T) {
	meta := mustPercentTemplate(t, "g5_frac_to_percent")
	for seed := int64(1); seed <= 2000; seed++ {
		en := generatePercentProblem(t, meta, seed, "en")
		id := generatePercentProblem(t, meta, seed, "id")
		enNum, enDen := parseTwoStemInts(t, reG5FracToPercentEN, en.Question.Stem, fmt.Sprintf("g5_frac_to_percent en seed=%d", seed))
		idNum, idDen := parseTwoStemInts(t, reG5FracToPercentID, id.Question.Stem, fmt.Sprintf("g5_frac_to_percent id seed=%d", seed))
		requireBilingualPairAndAnswerParity(t, fmt.Sprintf("g5_frac_to_percent seed=%d", seed), [2]int{enNum, enDen}, [2]int{idNum, idDen}, en, id)

		cases := []struct {
			locale  string
			problem GeneratedProblem
			num     int
			den     int
		}{
			{"en", en, enNum, enDen},
			{"id", id, idNum, idDen},
		}
		for _, tc := range cases {
			label := fmt.Sprintf("g5_frac_to_percent %s seed=%d", tc.locale, seed)
			pct := requireExactAnswer(t, label, ratTimesRatio(tc.num, 100, tc.den), tc.problem.Solution.CorrectAnswers["answer"])
			requireExactStepTexts(t, label, tc.problem, fmt.Sprintf("(%d/%d) × 100%% = %d%%", tc.num, tc.den, pct))
			requireGradeChecks(t, label, tc.problem, pct)
		}
	}
}

func mustPercentTemplate(t *testing.T, code string) TemplateMeta {
	t.Helper()
	for _, meta := range Registry() {
		if meta.Code == code {
			return meta
		}
	}
	t.Fatalf("template %q not found in Registry()", code)
	return TemplateMeta{}
}

func generatePercentProblem(t *testing.T, meta TemplateMeta, seed int64, locale string) GeneratedProblem {
	t.Helper()
	problem := meta.Generate(rand.New(rand.NewSource(seed)), locale, seed)
	if problem.Question.TemplateCode != meta.Code {
		t.Fatalf("template %q generated code %q for seed=%d locale=%s", meta.Code, problem.Question.TemplateCode, seed, locale)
	}
	return problem
}

func parseTwoStemInts(t *testing.T, re *regexp.Regexp, stem, label string) (int, int) {
	t.Helper()
	matches := re.FindStringSubmatch(stem)
	if len(matches) != 3 {
		t.Fatalf("%s: stem %q did not match %s", label, stem, re)
	}
	first, err := strconv.Atoi(matches[1])
	if err != nil {
		t.Fatalf("%s: first number %q in stem %q is invalid: %v", label, matches[1], stem, err)
	}
	second, err := strconv.Atoi(matches[2])
	if err != nil {
		t.Fatalf("%s: second number %q in stem %q is invalid: %v", label, matches[2], stem, err)
	}
	return first, second
}

func requireBilingualPairAndAnswerParity(t *testing.T, label string, enPair, idPair [2]int, en, id GeneratedProblem) {
	t.Helper()
	if enPair != idPair {
		t.Fatalf("%s: EN parsed values %v != ID parsed values %v", label, enPair, idPair)
	}
	enAnswer := en.Solution.CorrectAnswers["answer"]
	idAnswer := id.Solution.CorrectAnswers["answer"]
	if enAnswer != idAnswer {
		t.Fatalf("%s: EN answer %q != ID answer %q", label, enAnswer, idAnswer)
	}
}

func requireDivisibleBy100(t *testing.T, label string, a, b int) {
	t.Helper()
	product := new(big.Int).Mul(big.NewInt(int64(a)), big.NewInt(int64(b)))
	if new(big.Int).Mod(product, big.NewInt(100)).Sign() != 0 {
		t.Fatalf("%s: %d×%d is not divisible by 100", label, a, b)
	}
}

func ratTimesPercent(value, pct int) *big.Rat {
	return ratTimesRatio(value, pct, 100)
}

func ratTimesRatio(value, numerator, denominator int) *big.Rat {
	valueRat := new(big.Rat).SetInt64(int64(value))
	factorRat := new(big.Rat).SetFrac(big.NewInt(int64(numerator)), big.NewInt(int64(denominator)))
	return new(big.Rat).Mul(valueRat, factorRat)
}

func exactIntValue(t *testing.T, label string, r *big.Rat) int {
	t.Helper()
	if !r.IsInt() {
		t.Fatalf("%s: expected an exact integer, got %s", label, r.RatString())
	}
	value, err := strconv.Atoi(r.Num().String())
	if err != nil {
		t.Fatalf("%s: exact integer %q is out of range: %v", label, r.Num().String(), err)
	}
	return value
}

func requireExactAnswer(t *testing.T, label string, r *big.Rat, answer string) int {
	t.Helper()
	if !r.IsInt() {
		t.Fatalf("%s: expected an exact integer answer, got %s", label, r.RatString())
	}
	if got := r.Num().String(); got != answer {
		t.Fatalf("%s: exact value %s != CorrectAnswers[answer] %s", label, got, answer)
	}
	value, err := strconv.Atoi(answer)
	if err != nil {
		t.Fatalf("%s: answer %q is not an integer: %v", label, answer, err)
	}
	return value
}

func textNumbers(text string) map[int]bool {
	numbers := map[int]bool{}
	for _, token := range reDigits.FindAllString(text, -1) {
		value, err := strconv.Atoi(token)
		if err == nil {
			numbers[value] = true
		}
	}
	return numbers
}

func requireExactStepTexts(t *testing.T, label string, problem GeneratedProblem, want ...string) {
	t.Helper()
	steps := problem.Solution.Steps
	if len(steps) != len(want) {
		t.Fatalf("%s: got %d worked solution steps, want %d", label, len(steps), len(want))
	}
	for i, expected := range want {
		if steps[i].Text != expected {
			t.Fatalf("%s: worked solution step %d = %q, want exact %q", label, i+1, steps[i].Text, expected)
		}
	}
}

func requireHintPercentAndBase(t *testing.T, label string, hints []string, pct, base int) {
	t.Helper()
	if len(hints) == 0 {
		t.Fatalf("%s: missing hint", label)
	}
	joined := strings.Join(hints, " ")
	if !strings.Contains(joined, fmt.Sprintf("%d%%", pct)) {
		t.Fatalf("%s: hint %q does not mention percentage %d%%", label, joined, pct)
	}
	numbers := textNumbers(joined)
	if !numbers[pct] {
		t.Fatalf("%s: hint %q does not mention percentage %d", label, joined, pct)
	}
	if !numbers[base] {
		t.Fatalf("%s: hint %q does not mention base %d", label, joined, base)
	}
}

func requireGradeChecks(t *testing.T, label string, problem GeneratedProblem, answer int) {
	t.Helper()
	if !Grade(problem, map[string]string{"answer": strconv.Itoa(answer)}).IsCorrect {
		t.Fatalf("%s: Grade rejected exact integer answer %d", label, answer)
	}
	wrongAnswers := []struct {
		kind  string
		value string
	}{
		{"off-by-one", strconv.Itoa(answer + 1)},
		{"half-off decimal", fmt.Sprintf("%d.5", answer)},
	}
	for _, wrong := range wrongAnswers {
		if Grade(problem, map[string]string{"answer": wrong.value}).IsCorrect {
			t.Fatalf("%s: Grade accepted %s answer %q", label, wrong.kind, wrong.value)
		}
	}
}

func requirePieChartSlices(t *testing.T, label string, problem GeneratedProblem, stemPct int, locale string) {
	t.Helper()
	diagram := problem.Question.Diagram
	if diagram == nil {
		t.Fatalf("%s: missing pie chart diagram", label)
	}
	if diagram.Type != "pie_chart" {
		t.Fatalf("%s: diagram type %q != pie_chart", label, diagram.Type)
	}
	rawSlices, ok := diagram.Params["slices"]
	if !ok {
		t.Fatalf("%s: pie chart diagram missing slices param", label)
	}
	slices, ok := rawSlices.([]map[string]any)
	if !ok {
		t.Fatalf("%s: pie chart slices have unexpected type %T", label, rawSlices)
	}
	expectedMathLabel := "Math"
	if locale == "id" {
		expectedMathLabel = "Mat"
	}
	sum := 0
	mathPct := -1
	for _, slice := range slices {
		pctValue, ok := slicePercentage(slice["pct"])
		if !ok {
			t.Fatalf("%s: slice pct %v is not an integer", label, slice["pct"])
		}
		sum += pctValue
		sliceLabel, _ := slice["label"].(string)
		if sliceLabel == expectedMathLabel {
			if mathPct >= 0 {
				t.Fatalf("%s: duplicate %s slice label", label, expectedMathLabel)
			}
			mathPct = pctValue
		}
	}
	if sum != 100 {
		t.Fatalf("%s: pie chart slice percentages sum to %d, want 100", label, sum)
	}
	if mathPct < 0 {
		t.Fatalf("%s: pie chart missing %s slice", label, expectedMathLabel)
	}
	if mathPct != stemPct {
		t.Fatalf("%s: %s slice pct %d != stem pct %d", label, expectedMathLabel, mathPct, stemPct)
	}
}

func slicePercentage(value any) (int, bool) {
	switch v := value.(type) {
	case int:
		return v, true
	case int64:
		return int(v), true
	default:
		return 0, false
	}
}
