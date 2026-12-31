package mathengine

import (
	"fmt"
	"math/rand"
	"strings"
)

// g3BarChartTicks draws the heights of three bars in scale steps. Nearly all
// bars can be seen: the bar the question is about is 0 in one of twenty
// questions and another bar in one of ten. Two bars are always above 0.
func g3BarChartTicks(rng *rand.Rand, maxTicks, target int) []int {
	ticks := []int{1 + rng.Intn(maxTicks), 1 + rng.Intn(maxTicks), 1 + rng.Intn(maxTicks)}
	if rng.Intn(6) == 0 {
		ticks[1] = ticks[0]
	}
	if rng.Intn(4) == 0 {
		ticks[(target+2)%3] = maxTicks
	}
	switch rng.Intn(20) {
	case 0:
		ticks[target] = 0
	case 1, 2:
		ticks[(target+1)%3] = 0
	}
	return ticks
}

// g3BarChartCompareTicks draws two visible bars, equal in one of ten questions.
func g3BarChartCompareTicks(rng *rand.Rand, maxTicks, _ int) []int {
	a := 1 + rng.Intn(maxTicks)
	if rng.Intn(10) == 0 {
		return []int{a, a}
	}
	b := 1 + rng.Intn(maxTicks-1)
	if b >= a {
		b++
	}
	return []int{a, b}
}

// g3ZeroBarHint asks about a bar without a length, or is empty when there is none.
func g3ZeroBarHint(ticks []int, locale string) string {
	for i, n := range ticks {
		if n == 0 {
			return LocaleText{
				EN: fmt.Sprintf("Bar %s has no length. What is its value?", g3BarChartLabels[i]),
				ID: fmt.Sprintf("Batang %s tidak punya panjang. Berapa nilainya?", g3BarChartLabels[i]),
			}.For(locale)
		}
	}
	return ""
}

// The functions below give the heights of the earlier generator versions, so
// that stored questions and old mistakes stay the same. Those versions have no
// hint of their own for a zero either (zeroHints).

func g3BarChartReadTicksV2(rng *rand.Rand, maxTicks, _ int) []int {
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
	return ticks
}

func g3BarChartHorizontalTicksV1(rng *rand.Rand, maxTicks, target int) []int {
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
	return ticks
}

func g3BarChartCompareTicksV1(rng *rand.Rand, maxTicks, _ int) []int {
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
	return ticks
}

func g3BarChartStoryTicksV1(rng *rand.Rand, maxTicks, _ int) []int {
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
	return ticks
}

func g3BarChartRead(zeroHints bool, ticksFor func(rng *rand.Rand, maxTicks, target int) []int) func(*rand.Rand, string, int64) GeneratedProblem {
	return func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
		ctx := g3BarChartContexts[rng.Intn(3)]
		step := []int{2, 5}[rng.Intn(2)]
		maxTicks := 4 + rng.Intn(3)
		ticks := ticksFor(rng, maxTicks, 0)
		zeroHint := ""
		if zeroHints {
			zeroHint = g3ZeroBarHint(ticks, locale)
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
			[]string{strings.TrimSpace(LocaleText{EN: "Read each bar against the vertical scale, then add the three values.", ID: "Baca setiap batang pada skala vertikal, lalu jumlahkan ketiga nilainya."}.For(locale) + " " + zeroHint)},
			diag,
			[]SolutionStep{{Text: fmt.Sprintf("%d + %d + %d = %d", values[0], values[1], values[2], total)}})
	}
}

func g3BarChartHorizontal(zeroHints bool, ticksFor func(rng *rand.Rand, maxTicks, target int) []int) func(*rand.Rand, string, int64) GeneratedProblem {
	return func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
		ctx := g3BarChartContexts[rng.Intn(len(g3BarChartContexts))]
		step := []int{2, 5}[rng.Intn(2)]
		maxTicks := 4 + rng.Intn(3)
		target := rng.Intn(3)
		ticks := ticksFor(rng, maxTicks, target)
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
		if zeroHints && ticks[target] == 0 {
			hint = g3ZeroBarHint(ticks, locale)
		}
		stepText := LocaleText{
			EN: fmt.Sprintf("Bar %s ends at tick %d on a scale of %d: %d × %d = %d %s.", targetLabel, ticks[target], step, ticks[target], step, answer, ctx.en),
			ID: fmt.Sprintf("Batang %s berakhir pada garis %d dengan skala %d: %d × %d = %d %s.", targetLabel, ticks[target], step, ticks[target], step, answer, ctx.id),
		}.For(locale)
		if zeroHints && ticks[target] == 0 {
			stepText = LocaleText{
				EN: fmt.Sprintf("Bar %s has no length, so its value is 0 %s.", targetLabel, ctx.en),
				ID: fmt.Sprintf("Batang %s tidak punya panjang, jadi nilainya 0 %s.", targetLabel, ctx.id),
			}.For(locale)
		}
		return buildSingleNumeric("g3_bar_chart_horizontal", seed, 3, "data-bar-chart-horizontal",
			LocaleText{EN: "Read Horizontal Bar Graphs", ID: "Membaca Diagram Batang Horizontal"}, "KURIKULUM_MERDEKA", 2,
			"", LocaleText{}, locale, stem, fmt.Sprintf("%d", answer), LocaleText{EN: ctx.suffixEN, ID: ctx.suffixID}.For(locale),
			[]string{hint}, diag,
			[]SolutionStep{{Text: stepText}})
	}
}

func g3BarChartCompare(ticksFor func(rng *rand.Rand, maxTicks, target int) []int) func(*rand.Rand, string, int64) GeneratedProblem {
	return func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
		ctx := g3BarChartContexts[rng.Intn(len(g3BarChartContexts))]
		orientation := "vertical"
		if rng.Intn(2) == 0 {
			orientation = "horizontal"
		}
		step := []int{2, 5}[rng.Intn(2)]
		maxTicks := 4 + rng.Intn(3)
		ticks := ticksFor(rng, maxTicks, 0)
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
	}
}

func g3BarChartStory(zeroHints bool, ticksFor func(rng *rand.Rand, maxTicks, target int) []int) func(*rand.Rand, string, int64) GeneratedProblem {
	return func(rng *rand.Rand, locale string, seed int64) GeneratedProblem {
		ctx := g3BarChartContexts[rng.Intn(len(g3BarChartContexts))]
		orientation := "vertical"
		if rng.Intn(2) == 0 {
			orientation = "horizontal"
		}
		step := []int{2, 5}[rng.Intn(2)]
		maxTicks := 3 + rng.Intn(3)
		ticks := ticksFor(rng, maxTicks, 0)
		zeroHint := ""
		if zeroHints {
			zeroHint = g3ZeroBarHint(ticks, locale)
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
			[]string{strings.TrimSpace(hint + " " + zeroHint)}, diag,
			[]SolutionStep{{Text: stepText}})
	}
}
