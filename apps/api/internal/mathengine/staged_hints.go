package mathengine

import (
	"fmt"
	"sync"
)

// StagedHintSpec describes the operands of a pilot problem family so that the
// three staged hints can be built without ever computing or printing the final
// answer. Templates attach their operands explicitly at generation time.
type StagedHintSpec struct {
	Kind string

	A, B, C int
	Target  int

	Left, Right int
	LeftName    LocaleText
	RightName   LocaleText

	N1, D1 int
	N2, D2 int
	Whole1 int
	Whole2 int
	Total  int

	Dens            []int
	Fractions       [][2]int
	CompareGreatest bool
}

func stagedLocaleText(en, id string) LocaleText {
	return LocaleText{EN: en, ID: id}
}

type stagedHintCacheKey struct {
	kind            string
	locale          string
	a, b, c, target int
	left, right     int
	n1, d1, n2, d2  int
	whole1, whole2  int
	total           int
	leftNameEN      string
	leftNameID      string
	rightNameEN     string
	rightNameID     string
	compareGreatest bool
	densCount       int
	dens            [4]int
	fracCount       int
	fracs           [4][2]int
}

var (
	stagedHintCacheMu sync.Mutex
	stagedHintCache   = make(map[stagedHintCacheKey][]string, 512)
)

const maxStagedHintCacheEntries = 4096

func stagedHintKeyFor(locale string, spec StagedHintSpec) (stagedHintCacheKey, bool) {
	if len(spec.Dens) > 4 || len(spec.Fractions) > 4 {
		return stagedHintCacheKey{}, false
	}
	key := stagedHintCacheKey{
		kind: spec.Kind, locale: locale,
		a: spec.A, b: spec.B, c: spec.C, target: spec.Target,
		left: spec.Left, right: spec.Right,
		n1: spec.N1, d1: spec.D1, n2: spec.N2, d2: spec.D2,
		whole1: spec.Whole1, whole2: spec.Whole2, total: spec.Total,
		leftNameEN: spec.LeftName.EN, leftNameID: spec.LeftName.ID,
		rightNameEN: spec.RightName.EN, rightNameID: spec.RightName.ID,
		compareGreatest: spec.CompareGreatest,
		densCount:       len(spec.Dens),
		fracCount:       len(spec.Fractions),
	}
	for i, den := range spec.Dens {
		key.dens[i] = den
	}
	for i, frac := range spec.Fractions {
		key.fracs[i] = frac
	}
	return key, true
}

func stagedOrDefaultName(name LocaleText, locale, enFallback, idFallback string) string {
	if name.EN != "" || name.ID != "" {
		return name.For(locale)
	}
	if locale == "id" {
		return idFallback
	}
	return enFallback
}

// StagedHintsFor returns exactly three EN/ID localized staged hints for a
// supported pilot family, or nil for unsupported problem types so callers can
// fall back to the existing safe hint without generic filler text.
func StagedHintsFor(locale string, spec StagedHintSpec) []string {
	if locale != "id" {
		locale = "en"
	}
	key, cacheable := stagedHintKeyFor(locale, spec)
	if cacheable {
		stagedHintCacheMu.Lock()
		if cached, ok := stagedHintCache[key]; ok {
			out := append([]string(nil), cached...)
			stagedHintCacheMu.Unlock()
			return out
		}
		stagedHintCacheMu.Unlock()
	}
	var stages []LocaleText
	switch spec.Kind {
	case "add":
		stages = additionHints("add", spec.A, spec.B)
	case "add_column":
		stages = additionHints("add_column", spec.A, spec.B)
	case "add_decimal":
		stages = decimalAdditionHints(spec.A, spec.B)
	case "add_three":
		stages = additionHints("add_three", spec.A, spec.B, spec.C)
	case "add_sub_two_step":
		stages = twoStepAddSubHints(spec.A, spec.B, spec.C)
	case "number_bond":
		stages = numberBondHints(spec.A, spec.Target)
	case "missing_addend":
		stages = missingAddendHints(spec.A, spec.Target)
	case "bar_compare":
		stages = barCompareHints(spec, locale)
	case "bar_part_whole":
		stages = barPartWholeHints(spec, locale)
	case "bar_sum_diff":
		stages = barSumDiffHints(spec.Left, spec.Right)
	case "bar_remaining_fraction":
		stages = barRemainingFractionHints(spec.N1, spec.D1, spec.Total)
	case "frac_read_shaded":
		stages = fractionReadHints("read", spec.N1, spec.D1)
	case "frac_write":
		stages = fractionReadHints("write", spec.N1, spec.D1)
	case "frac_add_like":
		stages = fractionLikeOperationHints("add", spec.N1, spec.N2, spec.D1)
	case "frac_sub_like":
		stages = fractionLikeOperationHints("sub", spec.N1, spec.N2, spec.D1)
	case "frac_add_unlike":
		stages = fractionUnlikeOperationHints("add", spec.D1, spec.D2)
	case "frac_sub_unlike":
		stages = fractionUnlikeOperationHints("sub", spec.D1, spec.D2)
	case "frac_simplify":
		stages = fractionSimplifyHints(spec.N1, spec.D1)
	case "frac_improper_to_mixed":
		stages = fractionImproperToMixedHints(spec.N1, spec.D1)
	case "frac_mixed_to_improper":
		stages = fractionMixedToImproperHints(spec.Whole1, spec.N1, spec.D1)
	case "frac_add_mixed":
		stages = fractionAddMixedHints(spec.Whole1, spec.N1, spec.Whole2, spec.N2, spec.D1)
	case "frac_mul":
		stages = fractionMulHints(spec.N1, spec.D1, spec.N2, spec.D2)
	case "frac_div":
		stages = fractionDivHints(spec.N2, spec.D2)
	case "frac_mul_whole":
		stages = fractionMulWholeHints(spec.N1, spec.D1, spec.Total)
	case "frac_div_whole":
		stages = fractionDivWholeHints(spec.N1, spec.D1, spec.Total)
	case "frac_of_set":
		stages = fractionOfSetHints(spec.N1, spec.D1, spec.Total)
	case "frac_to_percent":
		stages = fractionToPercentHints(spec.N1, spec.D1)
	case "frac_probability":
		stages = fractionProbabilityHints(spec.N1, spec.N2)
	case "frac_compare_unit":
		stages = fractionCompareUnitHints(spec.Dens, spec.CompareGreatest)
	case "frac_compare_unlike":
		stages = fractionCompareUnlikeHints(spec.Fractions, spec.CompareGreatest)
	}
	if len(stages) != 3 {
		return nil
	}
	out := make([]string, 3)
	for i, stage := range stages {
		if stage.EN == "" || stage.ID == "" {
			return nil
		}
		out[i] = stage.For(locale)
	}
	if cacheable {
		stagedHintCacheMu.Lock()
		if len(stagedHintCache) >= maxStagedHintCacheEntries {
			stagedHintCache = make(map[stagedHintCacheKey][]string, 512)
		}
		stagedHintCache[key] = append([]string(nil), out...)
		stagedHintCacheMu.Unlock()
	}
	return out
}

// AttachStagedHints populates the client-safe staged hints for a generated
// problem when the spec belongs to a supported pilot family. It never copies
// or derives values from the solution.
func AttachStagedHints(prob GeneratedProblem, spec StagedHintSpec) GeneratedProblem {
	stages := StagedHintsFor(prob.Question.Locale, spec)
	if len(stages) == 3 {
		prob.Question.StagedHints = stages
	}
	return prob
}

func additionHints(kind string, values ...int) []LocaleText {
	a, b := values[0], values[1]
	switch kind {
	case "add_three":
		c := values[2]
		return []LocaleText{
			stagedLocaleText(
				fmt.Sprintf("Look at the three groups: %d, %d, and %d. Find a friendly pair that is easy to add first.", a, b, c),
				fmt.Sprintf("Lihat tiga kelompok: %d, %d, dan %d. Cari pasangan yang mudah dijumlahkan lebih dulu.", a, b, c),
			),
			stagedLocaleText(
				fmt.Sprintf("Picture joining two of the groups %d, %d, and %d, then keep the third group ready to add next.", a, b, c),
				fmt.Sprintf("Bayangkan menggabungkan dua kelompok dari %d, %d, dan %d, lalu siapkan kelompok ketiga untuk ditambahkan berikutnya.", a, b, c),
			),
			stagedLocaleText(
				"Add your friendly pair, then add the remaining group to your partial total and say the final total aloud.",
				"Jumlahkan pasangan yang mudah dulu, lalu tambahkan kelompok yang tersisa ke hasil sementara dan ucapkan total akhirnya.",
			),
		}
	case "add_column":
		return []LocaleText{
			stagedLocaleText(
				fmt.Sprintf("Join two amounts: start with %d and add %d more.", a, b),
				fmt.Sprintf("Gabungkan dua jumlah: mulai dari %d lalu tambah %d lagi.", a, b),
			),
			stagedLocaleText(
				fmt.Sprintf("Line up %d and %d by place value so the ones, tens, and hundreds columns match.", a, b),
				fmt.Sprintf("Susun %d dan %d sesuai nilai tempat agar kolom satuan, puluhan, dan ratusan sejajar.", a, b),
			),
			stagedLocaleText(
				"Add the ones column first, then move left one column at a time and regroup when a column reaches ten.",
				"Jumlahkan kolom satuan lebih dulu, lalu bergeser ke kiri satu kolom demi satu kolom dan simpan bila kolom mencapai sepuluh.",
			),
		}
	default:
		return []LocaleText{
			stagedLocaleText(
				fmt.Sprintf("Join two groups: start with %d and add %d more.", a, b),
				fmt.Sprintf("Gabungkan dua kelompok: mulai dari %d lalu tambah %d lagi.", a, b),
			),
			stagedLocaleText(
				fmt.Sprintf("Picture a number line that starts at %d and makes %d jumps forward.", a, b),
				fmt.Sprintf("Bayangkan garis bilangan yang mulai dari %d lalu melompat maju %d langkah.", a, b),
			),
			stagedLocaleText(
				fmt.Sprintf("Count forward from %d one step at a time for %d jumps, then say the landing number aloud.", a, b),
				fmt.Sprintf("Hitung maju dari %d satu langkah demi satu langkah sebanyak %d lompatan, lalu ucapkan bilangan pendaratannya.", a, b),
			),
		}
	}
}

func decimalAdditionHints(aTenths, bTenths int) []LocaleText {
	aEN := formatLocaleDecimal(fmt.Sprintf("%d.%d", aTenths/10, aTenths%10), "en")
	bEN := formatLocaleDecimal(fmt.Sprintf("%d.%d", bTenths/10, bTenths%10), "en")
	aID := formatLocaleDecimal(fmt.Sprintf("%d.%d", aTenths/10, aTenths%10), "id")
	bID := formatLocaleDecimal(fmt.Sprintf("%d.%d", bTenths/10, bTenths%10), "id")
	return []LocaleText{
		stagedLocaleText(
			fmt.Sprintf("Join two decimal amounts: %s and %s.", aEN, bEN),
			fmt.Sprintf("Gabungkan dua nilai desimal: %s dan %s.", aID, bID),
		),
		stagedLocaleText(
			fmt.Sprintf("Line up the decimal points of %s and %s so the tenths sit above tenths.", aEN, bEN),
			fmt.Sprintf("Sejajarkan tanda desimal %s dan %s agar angka persepuluhan berada di atas persepuluhan.", aID, bID),
		),
		stagedLocaleText(
			"Add the tenths first, then add the whole numbers, and keep the decimal point in its column.",
			"Jumlahkan angka persepuluhan dulu, lalu jumlahkan bilangan bulatnya, dan pertahankan tanda desimal pada kolomnya.",
		),
	}
}

func twoStepAddSubHints(start, gain, spend int) []LocaleText {
	return []LocaleText{
		stagedLocaleText(
			"This problem has two steps: first join the gained amount to the starting amount.",
			"Soal ini punya dua langkah: pertama gabungkan jumlah yang didapat dengan jumlah awal.",
		),
		stagedLocaleText(
			fmt.Sprintf("Start with %d, add %d more, then plan to take away %d.", start, gain, spend),
			fmt.Sprintf("Mulai dengan %d, tambah %d lagi, lalu siapkan untuk mengurangi %d.", start, gain, spend),
		),
		stagedLocaleText(
			"Add first, then subtract the spent amount and check your total.",
			"Jumlahkan dulu, lalu kurangkan jumlah yang dibelanjakan dan periksa totalnya.",
		),
	}
}

func numberBondHints(have, target int) []LocaleText {
	return []LocaleText{
		stagedLocaleText(
			fmt.Sprintf("A number bond needs two parts that join to make %d.", target),
			fmt.Sprintf("Pasangan bilangan membutuhkan dua bagian yang bergabung menjadi %d.", target),
		),
		stagedLocaleText(
			fmt.Sprintf("One part is %d. Picture counting on from %d up to %d on a number line.", have, have, target),
			fmt.Sprintf("Satu bagian adalah %d. Bayangkan menghitung maju dari %d sampai %d pada garis bilangan.", have, have, target),
		),
		stagedLocaleText(
			fmt.Sprintf("Start at %d and count forward one by one until you reach %d. The number of steps is the missing part.", have, target),
			fmt.Sprintf("Mulai dari %d lalu hitung maju satu per satu sampai mencapai %d. Banyak langkahnya adalah bagian yang hilang.", have, target),
		),
	}
}

func missingAddendHints(known, whole int) []LocaleText {
	return []LocaleText{
		stagedLocaleText(
			fmt.Sprintf("Two parts join to make the whole %d.", whole),
			fmt.Sprintf("Dua bagian bergabung menjadi keseluruhan %d.", whole),
		),
		stagedLocaleText(
			fmt.Sprintf("One part is %d. Picture the gap between %d and %d on a number line.", known, known, whole),
			fmt.Sprintf("Satu bagian adalah %d. Bayangkan celah antara %d dan %d pada garis bilangan.", known, known, whole),
		),
		stagedLocaleText(
			fmt.Sprintf("Count forward from %d up to %d. The number of steps is the missing addend.", known, whole),
			fmt.Sprintf("Hitung maju dari %d sampai %d. Banyak langkahnya adalah bilangan yang hilang.", known, whole),
		),
	}
}

func barCompareHints(spec StagedHintSpec, locale string) []LocaleText {
	shortName := stagedOrDefaultName(spec.LeftName, locale, "the child with fewer", "anak dengan lebih sedikit")
	longName := stagedOrDefaultName(spec.RightName, locale, "the child with more", "anak dengan lebih banyak")
	return []LocaleText{
		stagedLocaleText(
			fmt.Sprintf("Draw two bars: %s has %d units, and %s has a longer bar with %d extra units.", shortName, spec.Left, longName, spec.Right),
			fmt.Sprintf("Gambar dua batang: %s memiliki %d satuan, dan %s memiliki batang lebih panjang dengan tambahan %d satuan.", shortName, spec.Left, longName, spec.Right),
		),
		stagedLocaleText(
			fmt.Sprintf("Make %s's bar as long as the %d-unit bar, then add a separate piece of %d units for the extra amount.", longName, spec.Left, spec.Right),
			fmt.Sprintf("Buat batang %s sama panjang dengan batang %d satuan, lalu tambahkan potongan terpisah %d satuan untuk kelebihannya.", longName, spec.Left, spec.Right),
		),
		stagedLocaleText(
			fmt.Sprintf("Join the %d-unit bar with the %d-unit extra piece end to end to find %s's bar length.", spec.Left, spec.Right, longName),
			fmt.Sprintf("Gabungkan batang %d satuan dengan potongan tambahan %d satuan ujung ke ujung untuk menemukan panjang batang %s.", spec.Left, spec.Right, longName),
		),
	}
}

func barPartWholeHints(spec StagedHintSpec, locale string) []LocaleText {
	partAName := stagedOrDefaultName(spec.LeftName, locale, "the first part", "bagian pertama")
	partBName := stagedOrDefaultName(spec.RightName, locale, "the second part", "bagian kedua")
	return []LocaleText{
		stagedLocaleText(
			"The two part bars combine to make one whole bar.",
			"Dua batang bagian bergabung menjadi satu batang keseluruhan.",
		),
		stagedLocaleText(
			fmt.Sprintf("Picture %s's %d-unit bar placed end to end with %s's %d-unit bar.", partAName, spec.Left, partBName, spec.Right),
			fmt.Sprintf("Bayangkan batang %s sepanjang %d satuan disambung ujung ke ujung dengan batang %s sepanjang %d satuan.", partAName, spec.Left, partBName, spec.Right),
		),
		stagedLocaleText(
			fmt.Sprintf("Join the %d-unit part and the %d-unit part to measure the whole bar.", spec.Left, spec.Right),
			fmt.Sprintf("Gabungkan bagian %d satuan dan bagian %d satuan untuk mengukur batang keseluruhan.", spec.Left, spec.Right),
		),
	}
}

func barSumDiffHints(sum, diff int) []LocaleText {
	return []LocaleText{
		stagedLocaleText(
			fmt.Sprintf("Draw two bars that share an equal small part and differ by %d units.", diff),
			fmt.Sprintf("Gambar dua batang yang memiliki bagian kecil sama dan berbeda %d satuan.", diff),
		),
		stagedLocaleText(
			fmt.Sprintf("The two bars total %d units. Picture adding the %d-unit difference to the total and sharing it equally between the two bars.", sum, diff),
			fmt.Sprintf("Kedua batang berjumlah %d satuan. Bayangkan menambahkan selisih %d satuan ke total lalu membaginya sama banyak ke kedua batang.", sum, diff),
		),
		stagedLocaleText(
			"Half of that adjusted total is the longer bar, and the shorter bar is the rest of the shared total.",
			"Setengah dari total yang disesuaikan itu adalah batang yang lebih panjang, dan batang yang lebih pendek adalah sisa dari total bersama.",
		),
	}
}

func barRemainingFractionHints(spentNum, den, remaining int) []LocaleText {
	return []LocaleText{
		stagedLocaleText(
			fmt.Sprintf("Draw %d equal bars for the whole amount. %d of the bars are used and the remaining bars stay.", den, spentNum),
			fmt.Sprintf("Gambar %d batang sama besar untuk jumlah keseluruhan. %d bagian terpakai dan sisanya tetap.", den, spentNum),
		),
		stagedLocaleText(
			fmt.Sprintf("The remaining bars equal %d coins in total. Share that amount equally among the remaining bars to find one unit.", remaining),
			fmt.Sprintf("Batang yang tersisa setara %d koin. Bagikan jumlah itu sama rata ke sisa batang untuk menemukan satu satuan.", remaining),
		),
		stagedLocaleText(
			fmt.Sprintf("Multiply the value of one unit by %d to find the original amount.", den),
			fmt.Sprintf("Kalikan nilai satu satuan dengan %d untuk menemukan jumlah mula-mula.", den),
		),
	}
}

func fractionReadHints(kind string, num, den int) []LocaleText {
	totalWordEN := "equal parts"
	totalWordID := "bagian sama besar"
	if kind == "write" {
		totalWordEN = "equal slices"
		totalWordID = "bagian sama besar"
	}
	return []LocaleText{
		stagedLocaleText(
			"A fraction compares the selected parts with all equal parts of the whole.",
			"Pecahan membandingkan bagian yang dipilih dengan seluruh bagian sama besar.",
		),
		stagedLocaleText(
			fmt.Sprintf("The whole is split into %d %s, so the bottom number is %d.", den, totalWordEN, den),
			fmt.Sprintf("Keseluruhan dibagi menjadi %d %s, jadi angka bawahnya adalah %d.", den, totalWordID, den),
		),
		stagedLocaleText(
			"Count the selected parts for the top number, then check whether the top and bottom share a common factor.",
			"Hitung bagian yang dipilih untuk angka atas, lalu periksa apakah angka atas dan bawah punya faktor bersama.",
		),
	}
}

func fractionLikeOperationHints(op string, n1, n2, den int) []LocaleText {
	if op == "sub" {
		return []LocaleText{
			stagedLocaleText(
				fmt.Sprintf("Both fractions share denominator %d, so their pieces are the same size.", den),
				fmt.Sprintf("Kedua pecahan berpenyebut %d, jadi ukuran potongannya sama.", den),
			),
			stagedLocaleText(
				fmt.Sprintf("Keep denominator %d and subtract numerator %d from numerator %d.", den, n2, n1),
				fmt.Sprintf("Pertahankan penyebut %d lalu kurangkan pembilang %d dari pembilang %d.", den, n2, n1),
			),
			stagedLocaleText(
				fmt.Sprintf("Write the new numerator over %d, then simplify if the top and bottom share a common factor.", den),
				fmt.Sprintf("Tulis pembilang baru di atas %d, lalu sederhanakan bila angka atas dan bawah punya faktor bersama.", den),
			),
		}
	}
	return []LocaleText{
		stagedLocaleText(
			fmt.Sprintf("Both fractions share denominator %d, so their pieces are the same size.", den),
			fmt.Sprintf("Kedua pecahan berpenyebut %d, jadi ukuran potongannya sama.", den),
		),
		stagedLocaleText(
			fmt.Sprintf("Keep denominator %d and combine numerators %d and %d.", den, n1, n2),
			fmt.Sprintf("Pertahankan penyebut %d lalu gabungkan pembilang %d dan %d.", den, n1, n2),
		),
		stagedLocaleText(
			fmt.Sprintf("Write the combined numerator over %d, then simplify if the top and bottom share a common factor.", den),
			fmt.Sprintf("Tulis pembilang gabungan di atas %d, lalu sederhanakan bila angka atas dan bawah punya faktor bersama.", den),
		),
	}
}

func fractionUnlikeOperationHints(op string, d1, d2 int) []LocaleText {
	if op == "sub" {
		return []LocaleText{
			stagedLocaleText(
				fmt.Sprintf("The denominators %d and %d need to match before subtracting.", d1, d2),
				fmt.Sprintf("Penyebut %d dan %d harus disamakan sebelum mengurangkan.", d1, d2),
			),
			stagedLocaleText(
				fmt.Sprintf("Find a common denominator for %d and %d, then rewrite both fractions with it.", d1, d2),
				fmt.Sprintf("Cari penyebut bersama untuk %d dan %d, lalu tulis ulang kedua pecahan dengan penyebut itu.", d1, d2),
			),
			stagedLocaleText(
				"Rewrite both fractions with the common denominator, subtract the numerators, then simplify.",
				"Tulis ulang kedua pecahan dengan penyebut bersama, kurangkan pembilangnya, lalu sederhanakan.",
			),
		}
	}
	return []LocaleText{
		stagedLocaleText(
			fmt.Sprintf("The denominators %d and %d are different, so the pieces are different sizes.", d1, d2),
			fmt.Sprintf("Penyebut %d dan %d berbeda, jadi ukuran potongannya berbeda.", d1, d2),
		),
		stagedLocaleText(
			fmt.Sprintf("Find a common denominator for %d and %d, then rewrite both fractions with it.", d1, d2),
			fmt.Sprintf("Cari penyebut bersama untuk %d dan %d, lalu tulis ulang kedua pecahan dengan penyebut itu.", d1, d2),
		),
		stagedLocaleText(
			"Rewrite both fractions with the common denominator, add the numerators, then simplify.",
			"Tulis ulang kedua pecahan dengan penyebut bersama, jumlahkan pembilangnya, lalu sederhanakan.",
		),
	}
}

func fractionSimplifyHints(num, den int) []LocaleText {
	return []LocaleText{
		stagedLocaleText(
			"A fraction is in simplest form when the numerator and denominator share no factor greater than 1.",
			"Pecahan berada dalam bentuk paling sederhana bila pembilang dan penyebut tidak punya faktor bersama lebih dari 1.",
		),
		stagedLocaleText(
			fmt.Sprintf("Look for a number greater than 1 that divides both %d and %d.", num, den),
			fmt.Sprintf("Cari bilangan lebih dari 1 yang dapat membagi habis %d dan %d.", num, den),
		),
		stagedLocaleText(
			fmt.Sprintf("Divide both %d and %d by the greatest common factor you find.", num, den),
			fmt.Sprintf("Bagi %d dan %d dengan faktor bersama terbesar yang kamu temukan.", num, den),
		),
	}
}

func fractionImproperToMixedHints(improper, den int) []LocaleText {
	return []LocaleText{
		stagedLocaleText(
			"An improper fraction can be regrouped into whole groups plus a leftover fractional part.",
			"Pecahan biasa dapat dikelompokkan menjadi beberapa kelompok bulat ditambah sisa bagian pecahan.",
		),
		stagedLocaleText(
			fmt.Sprintf("Divide %d by %d to see how many whole groups fit; the remainder becomes the leftover part.", improper, den),
			fmt.Sprintf("Bagi %d dengan %d untuk melihat berapa kelompok bulat yang muat; sisanya menjadi bagian tersisa.", improper, den),
		),
		stagedLocaleText(
			fmt.Sprintf("Write the whole groups as the whole number and the remainder as the numerator over %d.", den),
			fmt.Sprintf("Tulis kelompok bulat sebagai bilangan bulat dan sisanya sebagai pembilang di atas %d.", den),
		),
	}
}

func fractionMixedToImproperHints(whole, rem, den int) []LocaleText {
	return []LocaleText{
		stagedLocaleText(
			"A mixed number combines whole groups with a fractional part.",
			"Pecahan campuran menggabungkan kelompok bulat dengan bagian pecahan.",
		),
		stagedLocaleText(
			fmt.Sprintf("Multiply the whole number %d by denominator %d, then add numerator %d.", whole, den, rem),
			fmt.Sprintf("Kalikan bilangan bulat %d dengan penyebut %d, lalu tambahkan pembilang %d.", whole, den, rem),
		),
		stagedLocaleText(
			fmt.Sprintf("Write that total numerator over %d, then simplify if the top and bottom share a common factor.", den),
			fmt.Sprintf("Tulis pembilang total itu di atas %d, lalu sederhanakan bila angka atas dan bawah punya faktor bersama.", den),
		),
	}
}

func fractionAddMixedHints(w1, n1, w2, n2, den int) []LocaleText {
	return []LocaleText{
		stagedLocaleText(
			fmt.Sprintf("Add whole parts separately from fraction parts; both fractions share denominator %d.", den),
			fmt.Sprintf("Jumlahkan bagian bulat terpisah dari bagian pecahan; kedua pecahan berpenyebut %d.", den),
		),
		stagedLocaleText(
			fmt.Sprintf("Combine whole numbers %d and %d, and combine numerators %d and %d over denominator %d.", w1, w2, n1, n2, den),
			fmt.Sprintf("Gabungkan bilangan bulat %d dan %d, lalu gabungkan pembilang %d dan %d dengan penyebut %d.", w1, w2, n1, n2, den),
		),
		stagedLocaleText(
			fmt.Sprintf("Join the combined whole and fraction parts into one improper fraction over %d, then simplify if possible.", den),
			fmt.Sprintf("Gabungkan bagian bulat dan pecahan yang sudah terkumpul menjadi satu pecahan biasa berpenyebut %d, lalu sederhanakan bila perlu.", den),
		),
	}
}

func fractionMulHints(n1, d1, n2, d2 int) []LocaleText {
	return []LocaleText{
		stagedLocaleText(
			"Multiplying two fractions means multiplying the top numbers together and the bottom numbers together.",
			"Mengalikan dua pecahan berarti mengalikan angka atas bersama dan angka bawah bersama.",
		),
		stagedLocaleText(
			fmt.Sprintf("The top numbers are %d and %d; the bottom numbers are %d and %d.", n1, n2, d1, d2),
			fmt.Sprintf("Angka atasnya %d dan %d; angka bawahnya %d dan %d.", n1, n2, d1, d2),
		),
		stagedLocaleText(
			"Write the top product over the bottom product, then simplify by dividing common factors.",
			"Tulis hasil kali atas di atas hasil kali bawah, lalu sederhanakan dengan membagi faktor bersama.",
		),
	}
}

func fractionDivHints(n2, d2 int) []LocaleText {
	return []LocaleText{
		stagedLocaleText(
			"To divide by a fraction, multiply by its reciprocal.",
			"Untuk membagi dengan pecahan, kalikan dengan kebalikannya.",
		),
		stagedLocaleText(
			fmt.Sprintf("Flip the second fraction so its numerator %d becomes the denominator and its denominator %d becomes the numerator.", n2, d2),
			fmt.Sprintf("Balik pecahan kedua agar pembilang %d menjadi penyebut dan penyebut %d menjadi pembilang.", n2, d2),
		),
		stagedLocaleText(
			"Multiply the first fraction by the flipped fraction, then simplify.",
			"Kalikan pecahan pertama dengan pecahan yang sudah dibalik, lalu sederhanakan.",
		),
	}
}

func fractionMulWholeHints(num, den, whole int) []LocaleText {
	return []LocaleText{
		stagedLocaleText(
			"Multiplying a fraction by a whole number repeats that fraction many times.",
			"Mengalikan pecahan dengan bilangan bulat berarti mengulang pecahan itu berkali-kali.",
		),
		stagedLocaleText(
			fmt.Sprintf("The fraction has numerator %d and denominator %d, and the whole number is %d. Divide %d by denominator %d, then multiply that result by numerator %d.", num, den, whole, whole, den, num),
			fmt.Sprintf("Pecahan itu berpembilang %d dan berpenyebut %d, dengan bilangan bulat %d. Bagi %d dengan penyebut %d, lalu kalikan hasilnya dengan pembilang %d.", num, den, whole, whole, den, num),
		),
		stagedLocaleText(
			"Write the result as a whole number and check by counting the repeated parts.",
			"Tulis hasilnya sebagai bilangan bulat dan periksa dengan menghitung bagian yang diulang.",
		),
	}
}

func fractionDivWholeHints(num, den, whole int) []LocaleText {
	return []LocaleText{
		stagedLocaleText(
			fmt.Sprintf("Dividing %d by the unit fraction with numerator %d and denominator %d asks how many one-part pieces fit into %d wholes.", whole, num, den, whole),
			fmt.Sprintf("Membagi %d dengan pecahan satuan berpembilang %d dan berpenyebut %d menanyakan berapa potongan satu bagian yang muat dalam %d satuan utuh.", whole, num, den, whole),
		),
		stagedLocaleText(
			fmt.Sprintf("Dividing by the fraction with numerator %d and denominator %d is the same as multiplying by its reciprocal, numerator %d and denominator %d.", num, den, den, num),
			fmt.Sprintf("Membagi dengan pecahan berpembilang %d dan berpenyebut %d sama dengan mengalikan dengan kebalikannya, pembilang %d dan penyebut %d.", num, den, den, num),
		),
		stagedLocaleText(
			fmt.Sprintf("Multiply %d by %d and write the answer as a whole number.", whole, den),
			fmt.Sprintf("Kalikan %d dengan %d dan tulis jawabannya sebagai bilangan bulat.", whole, den),
		),
	}
}

func fractionOfSetHints(num, den, total int) []LocaleText {
	return []LocaleText{
		stagedLocaleText(
			"A fraction of a set means sharing the whole set into equal groups.",
			"Pecahan dari sekumpulan benda berarti membagi seluruh kumpulan menjadi kelompok sama banyak.",
		),
		stagedLocaleText(
			fmt.Sprintf("Share the %d objects equally into %d groups to find the size of one group.", total, den),
			fmt.Sprintf("Bagikan %d benda sama banyak ke dalam %d kelompok untuk menemukan ukuran satu kelompok.", total, den),
		),
		stagedLocaleText(
			fmt.Sprintf("Take %d of those equal groups and count how many objects they contain.", num),
			fmt.Sprintf("Ambil %d kelompok sama banyak itu dan hitung berapa benda di dalamnya.", num),
		),
	}
}

func fractionToPercentHints(num, den int) []LocaleText {
	return []LocaleText{
		stagedLocaleText(
			"A percentage compares an amount with 100, so think of a whole of 100 equal parts.",
			"Persentase membandingkan suatu nilai dengan 100, jadi bayangkan keseluruhan berisi 100 bagian sama besar.",
		),
		stagedLocaleText(
			fmt.Sprintf("The fraction has numerator %d and denominator %d. Scale it to an equivalent fraction with denominator 100.", num, den),
			fmt.Sprintf("Pecahan itu berpembilang %d dan berpenyebut %d. Ubah menjadi pecahan senilai dengan penyebut 100.", num, den),
		),
		stagedLocaleText(
			"Read the numerator out of 100 and attach the percent sign.",
			"Baca pembilang dari 100 lalu beri tanda persen.",
		),
	}
}

func fractionProbabilityHints(favorable, other int) []LocaleText {
	return []LocaleText{
		stagedLocaleText(
			"Probability compares the favorable outcomes with all equally likely outcomes.",
			"Peluang membandingkan kejadian yang diharapkan dengan seluruh kemungkinan yang sama besar.",
		),
		stagedLocaleText(
			fmt.Sprintf("Picture the %d favorable marbles and the %d other marbles together in one pouch.", favorable, other),
			fmt.Sprintf("Bayangkan %d kelereng yang diharapkan dan %d kelereng lainnya bersama dalam satu kantong.", favorable, other),
		),
		stagedLocaleText(
			"Write the favorable count over the combined count, then simplify by dividing common factors.",
			"Tulis banyak kejadian yang diharapkan di atas seluruh kemungkinan, lalu sederhanakan dengan membagi faktor bersama.",
		),
	}
}

func fractionCompareUnitHints(dens []int, greatest bool) []LocaleText {
	denTextEN, denTextID := "the listed denominators", "penyebut yang terdaftar"
	if len(dens) >= 3 {
		denTextEN = fmt.Sprintf("%d, %d, and %d", dens[0], dens[1], dens[2])
		denTextID = fmt.Sprintf("%d, %d, dan %d", dens[0], dens[1], dens[2])
	}
	lastEN := "For the GREATEST unit fraction, choose the fraction with the smallest denominator."
	lastID := "Untuk pecahan satuan PALING BESAR, pilih pecahan dengan penyebut paling kecil."
	if !greatest {
		lastEN = "For the SMALLEST unit fraction, choose the fraction with the largest denominator."
		lastID = "Untuk pecahan satuan PALING KECIL, pilih pecahan dengan penyebut paling besar."
	}
	return []LocaleText{
		stagedLocaleText(
			"Unit fractions all have numerator 1, so compare how many equal pieces each whole is cut into.",
			"Pecahan satuan semuanya berpembilang 1, jadi bandingkan berapa bagian sama besar tempat keseluruhan dipotong.",
		),
		stagedLocaleText(
			fmt.Sprintf("The denominators are %s. More equal pieces make each piece smaller.", denTextEN),
			fmt.Sprintf("Penyebutnya adalah %s. Semakin banyak bagian sama besar, semakin kecil tiap bagiannya.", denTextID),
		),
		stagedLocaleText(lastEN, lastID),
	}
}

func fractionCompareUnlikeHints(fractions [][2]int, greatest bool) []LocaleText {
	dens := make([]int, 0, len(fractions))
	for _, f := range fractions {
		dens = append(dens, f[1])
	}
	denTextEN, denTextID := "the four denominators", "keempat penyebut"
	if len(dens) == 4 {
		denTextEN = fmt.Sprintf("%d, %d, %d, and %d", dens[0], dens[1], dens[2], dens[3])
		denTextID = fmt.Sprintf("%d, %d, %d, dan %d", dens[0], dens[1], dens[2], dens[3])
	}
	modeEN := "greatest"
	modeID := "paling besar"
	if !greatest {
		modeEN = "smallest"
		modeID = "paling kecil"
	}
	return []LocaleText{
		stagedLocaleText(
			"Convert fractions to a common denominator, or compare each fraction with one half.",
			"Samakan penyebut pecahan, atau bandingkan masing-masing pecahan dengan setengah.",
		),
		stagedLocaleText(
			fmt.Sprintf("The fractions have denominators %s. Rewrite them with the same denominator.", denTextEN),
			fmt.Sprintf("Pecahan-pecahan itu berpenyebut %s. Tulis ulang dengan penyebut yang sama.", denTextID),
		),
		stagedLocaleText(
			fmt.Sprintf("Compare the rewritten numerators and choose the option that is %s.", modeEN),
			fmt.Sprintf("Bandingkan pembilang hasil penulisan ulang lalu pilih pilihan yang %s.", modeID),
		),
	}
}
