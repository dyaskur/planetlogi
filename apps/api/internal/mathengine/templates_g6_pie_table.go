package mathengine

import (
	"fmt"
	"math/rand"
)

// pieAndTable is a question about a pie chart of school X and a table of
// school Y. The table is the only place that shows the numbers of school Y.
type pieAndTable struct {
	schoolY              [3]int
	stem, hint, solution LocaleText
	answer               int
}

var pieTableLabels = [3]string{"A", "B", "C"}

func (q pieAndTable) diagram(split [3]int, locale string) *DiagramSpec {
	colors := [3]string{"#6366F1", "#22D3EE", "#FBBF24"}
	slices := make([]map[string]any, 3)
	rows := make([][]string, 3)
	for i, label := range pieTableLabels {
		slices[i] = map[string]any{"label": label, "pct": split[i], "color": colors[i]}
		rows[i] = []string{label, fmt.Sprint(q.schoolY[i])}
	}
	return &DiagramSpec{Type: "pie_with_table", Params: map[string]any{
		"pieTitle":   LocaleText{EN: "School X", ID: "Sekolah X"}.For(locale),
		"slices":     slices,
		"tableTitle": LocaleText{EN: "School Y", ID: "Sekolah Y"}.For(locale),
		"columns": []string{
			LocaleText{EN: "Category", ID: "Kategori"}.For(locale),
			LocaleText{EN: "Students", ID: "Siswa"}.For(locale),
		},
		"rows": rows,
	}}
}

// g6PieAndTable asks for one category in both schools or, in one of three
// questions, for the category with the most students in both schools.
func g6PieAndTable(rng *rand.Rand, split [3]int, total int) pieAndTable {
	var schoolX [3]int
	for i, pct := range split {
		schoolX[i] = total * pct / 100
	}
	if rng.Intn(3) == 0 {
		return g6MostPopular(rng, split, schoolX, total)
	}
	q := pieAndTable{schoolY: g6TableValues(rng, 35)}
	target := rng.Intn(3)
	label, x, y := pieTableLabels[target], schoolX[target], q.schoolY[target]
	q.answer = x + y
	q.stem = LocaleText{
		EN: fmt.Sprintf("The pie chart shows the choices of %d students in school X. The table shows the choices of students in school Y. How many students chose %s in both schools together?", total, label),
		ID: fmt.Sprintf("Diagram lingkaran menunjukkan pilihan %d siswa di sekolah X. Tabel menunjukkan pilihan siswa di sekolah Y. Berapa jumlah siswa yang memilih %s di kedua sekolah?", total, label),
	}
	q.hint = LocaleText{
		EN: fmt.Sprintf("Find %d%% of %d for school X. Then look at row %s of the table for school Y and add the two numbers.", split[target], total, label),
		ID: fmt.Sprintf("Hitung %d%% dari %d untuk sekolah X. Lalu lihat baris %s pada tabel untuk sekolah Y dan jumlahkan kedua bilangan.", split[target], total, label),
	}
	q.solution = LocaleText{
		EN: fmt.Sprintf("School X: %d%% of %d = %d. Row %s of the table: %d. Together: %d + %d = %d students.", split[target], total, x, label, y, x, y, q.answer),
		ID: fmt.Sprintf("Sekolah X: %d%% dari %d = %d. Baris %s pada tabel: %d. Jumlah: %d + %d = %d siswa.", split[target], total, x, label, y, x, y, q.answer),
	}
	return q
}

// g6MostPopular makes a table that turns the order of the pie chart around:
// the largest slice alone doesn't give the answer.
func g6MostPopular(rng *rand.Rand, split, schoolX [3]int, total int) pieAndTable {
	top := 0
	for i, n := range schoolX {
		if n > schoolX[top] {
			top = i
		}
	}
	winner := (top + 1 + rng.Intn(2)) % 3
	q := pieAndTable{schoolY: g6TableValues(rng, 20)}
	// The winner needs more than the lead of the largest slice.
	lead := schoolX[top] + max(q.schoolY[0], q.schoolY[1], q.schoolY[2]) - schoolX[winner]
	q.schoolY[winner] = lead + 1 + rng.Intn(15)
	if q.schoolY[winner] == total {
		q.schoolY[winner]++
	}
	var both [3]int
	for i := range both {
		both[i] = schoolX[i] + q.schoolY[i]
	}
	q.answer = both[winner]
	q.stem = LocaleText{
		EN: fmt.Sprintf("The pie chart shows the choices of %d students in school X. The table shows the choices of students in school Y. One category is the most popular in both schools together. How many students chose that category?", total),
		ID: fmt.Sprintf("Diagram lingkaran menunjukkan pilihan %d siswa di sekolah X. Tabel menunjukkan pilihan siswa di sekolah Y. Satu kategori paling banyak dipilih jika kedua sekolah digabung. Berapa jumlah siswa yang memilih kategori itu?", total),
	}
	q.hint = LocaleText{
		EN: "For each category, find the number for school X from the pie chart and add the number in the same row of the table. Then compare the three totals.",
		ID: "Untuk setiap kategori, hitung jumlah di sekolah X dari diagram dan tambahkan bilangan pada baris yang sama di tabel. Lalu bandingkan ketiga jumlahnya.",
	}
	q.solution = LocaleText{
		EN: fmt.Sprintf("A: %d + %d = %d. B: %d + %d = %d. C: %d + %d = %d. Category %s has the most: %d students.", schoolX[0], q.schoolY[0], both[0], schoolX[1], q.schoolY[1], both[1], schoolX[2], q.schoolY[2], both[2], pieTableLabels[winner], q.answer),
		ID: fmt.Sprintf("A: %d + %d = %d. B: %d + %d = %d. C: %d + %d = %d. Kategori %s paling banyak: %d siswa.", schoolX[0], q.schoolY[0], both[0], schoolX[1], q.schoolY[1], both[1], schoolX[2], q.schoolY[2], both[2], pieTableLabels[winner], q.answer),
	}
	return q
}

// g6TableValues returns three different numbers from 6 up to 5 + spread, so
// that reading the wrong row gives a wrong answer.
func g6TableValues(rng *rand.Rand, spread int) (values [3]int) {
	for i, n := range rng.Perm(spread)[:3] {
		values[i] = 6 + n
	}
	return values
}
