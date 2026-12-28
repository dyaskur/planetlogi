package main

import (
	"fmt"
	"math"
	"strconv"
	"strings"

	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
)

var (
	storyNames = []string{
		"Alya", "Budi", "Citra", "Dani", "Eka", "Farah",
		"Gilang", "Hana", "Indra", "Maya", "Leo", "Kai",
		"Nova", "Zara", "Raka", "Sinta", "Tino", "Wulan",
	}
	wordNumsEN = []string{"zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"}
	wordNumsID = []string{"nol", "satu", "dua", "tiga", "empat", "lima", "enam", "tujuh", "delapan", "sembilan", "sepuluh"}
)

func gcdInt(a, b int) int {
	if a < 0 {
		a = -a
	}
	if b < 0 {
		b = -b
	}
	for b != 0 {
		a, b = b, a%b
	}
	if a == 0 {
		return 1
	}
	return a
}

func numQ(grade int, skill string, diff int, stemEN, stemID string, ans int, hintEN, hintID, solEN, solID string) CuratedQuestion {
	return CuratedQuestion{
		Grade:        grade,
		SkillCode:    skill,
		Difficulty:   diff,
		InputType:    string(mathengine.InputSingleNumeric),
		Stem:         mathengine.LocaleText{EN: stemEN, ID: stemID},
		Answer:       strconv.Itoa(ans),
		Hint:         mathengine.LocaleText{EN: hintEN, ID: hintID},
		SolutionText: mathengine.LocaleText{EN: solEN, ID: solID},
	}
}

func decQ(grade int, skill string, diff int, stemEN, stemID, ans, hintEN, hintID, solEN, solID string) CuratedQuestion {
	return CuratedQuestion{
		Grade:        grade,
		SkillCode:    skill,
		Difficulty:   diff,
		InputType:    string(mathengine.InputSingleNumeric),
		Stem:         mathengine.LocaleText{EN: stemEN, ID: stemID},
		Answer:       ans,
		Hint:         mathengine.LocaleText{EN: hintEN, ID: hintID},
		SolutionText: mathengine.LocaleText{EN: solEN, ID: solID},
	}
}

func fracQ(grade int, skill string, diff int, stemEN, stemID string, num, den int, hintEN, hintID, solEN, solID string) CuratedQuestion {
	g := gcdInt(num, den)
	rn, rd := num/g, den/g
	return CuratedQuestion{
		Grade:        grade,
		SkillCode:    skill,
		Difficulty:   diff,
		InputType:    string(mathengine.InputFraction),
		Stem:         mathengine.LocaleText{EN: stemEN, ID: stemID},
		Answer:       fmt.Sprintf("%d/%d", rn, rd),
		Hint:         mathengine.LocaleText{EN: hintEN, ID: hintID},
		SolutionText: mathengine.LocaleText{EN: solEN, ID: solID},
	}
}

func mcqQ(grade int, skill string, diff int, stemEN, stemID string, opts []CuratedOption, ansID string, hintEN, hintID, solEN, solID string) CuratedQuestion {
	var disp *mathengine.LocaleText
	for _, o := range opts {
		if o.ID == ansID {
			lbl := o.Label
			disp = &lbl
			break
		}
	}
	return CuratedQuestion{
		Grade:         grade,
		SkillCode:     skill,
		Difficulty:    diff,
		InputType:     string(mathengine.InputMCQ),
		Stem:          mathengine.LocaleText{EN: stemEN, ID: stemID},
		Options:       opts,
		Answer:        ansID,
		AnswerDisplay: disp,
		Hint:          mathengine.LocaleText{EN: hintEN, ID: hintID},
		SolutionText:  mathengine.LocaleText{EN: solEN, ID: solID},
	}
}

func opt(id, en, idTxt string) CuratedOption {
	return CuratedOption{ID: id, Label: mathengine.LocaleText{EN: en, ID: idTxt}}
}

// rotateOptions deterministically moves the correct option to a different
// letter so a whole set does not share one answer position. Options are
// relabelled A, B, C, ... in their new order; the returned ID is the new
// letter of the originally-correct option.
func rotateOptions(opts []CuratedOption, ansID string, shift int) ([]CuratedOption, string) {
	n := len(opts)
	if n == 0 {
		return opts, ansID
	}
	shift = ((shift % n) + n) % n
	out := make([]CuratedOption, n)
	newAns := ansID
	for i, o := range opts {
		pos := (i + shift) % n
		out[pos] = CuratedOption{ID: string(rune('A' + pos)), Label: o.Label}
		if o.ID == ansID {
			newAns = out[pos].ID
		}
	}
	return out, newAns
}

func pluralEN(n int, singular, plural string) string {
	if n == 1 {
		return singular
	}
	return plural
}

// fracSimplifySuffix renders the final simplification step of a fraction
// solution, or just the full stop when the fraction is already simplest.
func fracSimplifySuffix(num, den int) string {
	g := gcdInt(num, den)
	if g == 1 {
		return "."
	}
	return fmt.Sprintf(" = %d/%d.", num/g, den/g)
}

func idDec(enDec string) string {
	return strings.ReplaceAll(enDec, ".", ",")
}

func round1(v float64) string {
	return fmt.Sprintf("%.1f", math.Round(v*10)/10)
}

func round2(v float64) string {
	return fmt.Sprintf("%.2f", math.Round(v*100)/100)
}

func fmt1Clean(v float64) string {
	r := math.Round(v*10) / 10
	if math.Abs(r-math.Round(r)) < 1e-9 {
		return strconv.Itoa(int(math.Round(r)))
	}
	return fmt.Sprintf("%.1f", r)
}

func generateAllStoryQuestions() []CuratedQuestion {
	out := make([]CuratedQuestion, 0, 1200)
	out = append(out, storiesG1()...)
	out = append(out, storiesG2()...)
	out = append(out, storiesG3()...)
	out = append(out, storiesG4()...)
	out = append(out, storiesG5()...)
	out = append(out, storiesG6()...)
	return out
}

func storiesG1() []CuratedQuestion {
	var qs []CuratedQuestion
	itemsEN := []string{"apples", "pencils", "stickers", "marbles", "stars", "books", "shells", "oranges", "balloons", "blocks"}
	itemsID := []string{"apel", "pensil", "stiker", "kelereng", "bintang", "buku", "kerang", "jeruk", "balon", "balok"}

	// num-concept-zero (8)
	for i := 0; i < 8; i++ {
		n := storyNames[i]
		start := 2 + i
		itEN, itID := itemsEN[i], itemsID[i]
		qs = append(qs, numQ(1, "num-concept-zero", 1,
			fmt.Sprintf("%s has %d %s. %s gives all %d %s to friends. How many %s are left?", n, start, itEN, n, start, itEN, itEN),
			fmt.Sprintf("%s memiliki %d %s. %s memberikan semua %d %s kepada teman-teman. Berapa %s yang tersisa?", n, start, itID, n, start, itID, itID),
			0,
			"When everything is given away, nothing remains.",
			"Jika semuanya diberikan, tidak ada yang tersisa.",
			fmt.Sprintf("%d - %d = 0 %s left.", start, start, itEN),
			fmt.Sprintf("%d - %d = 0 %s tersisa.", start, start, itID),
		))
	}

	// num-count-objects-10 (8)
	groupsEN := []string{"red beads", "blue buttons", "paper planes", "moon rocks", "crayons", "mangoes", "toy cars", "badges"}
	groupsID := []string{"manik-manik merah", "kancing biru", "pesawat kertas", "batu bulan", "krayon", "mangga", "mobil mainan", "lencana"}
	for i := 0; i < 8; i++ {
		a, b := 2+(i%4), 1+((i+2)%5)
		if a+b > 10 {
			b = 10 - a
		}
		n := storyNames[i+2]
		qs = append(qs, numQ(1, "num-count-objects-10", 1,
			fmt.Sprintf("%s arranges %d %s in the top row and %d more in the bottom row. Count all of them.", n, a, groupsEN[i], b),
			fmt.Sprintf("%s menyusun %d %s di baris atas dan %d lagi di baris bawah. Hitung semuanya.", n, a, groupsID[i], b),
			a+b,
			"Count on from the first row.",
			"Hitung lanjut dari baris pertama.",
			fmt.Sprintf("Counting both rows: %d + %d = %d.", a, b, a+b),
			fmt.Sprintf("Menghitung kedua baris: %d + %d = %d.", a, b, a+b),
		))
	}

	// num-one-more-less (8)
	for i := 0; i < 8; i++ {
		base := 3 + i
		n := storyNames[i+4]
		if i%2 == 0 {
			qs = append(qs, numQ(1, "num-one-more-less", 1,
				fmt.Sprintf("%s collects %d %s. Finding 1 more gives how many %s?", n, base, itemsEN[i], itemsEN[i]),
				fmt.Sprintf("%s mengumpulkan %d %s. Jika menemukan 1 lagi, ada berapa %s?", n, base, itemsID[i], itemsID[i]),
				base+1,
				"1 more means add 1.",
				"1 lebih banyak artinya tambah 1.",
				fmt.Sprintf("%d + 1 = %d.", base, base+1),
				fmt.Sprintf("%d + 1 = %d.", base, base+1),
			))
		} else {
			qs = append(qs, numQ(1, "num-one-more-less", 1,
				fmt.Sprintf("A tray holds %d %s. %s takes 1 away. How many remain?", base+2, itemsEN[i], n),
				fmt.Sprintf("Sebuah nampan berisi %d %s. %s mengambil 1. Berapa yang tersisa?", base+2, itemsID[i], n),
				base+1,
				"1 less means subtract 1.",
				"1 lebih sedikit artinya kurang 1.",
				fmt.Sprintf("%d - 1 = %d.", base+2, base+1),
				fmt.Sprintf("%d - 1 = %d.", base+2, base+1),
			))
		}
	}

	// num-ordinal-position (8)
	ordEN := []string{"1st", "2nd", "3rd", "4th", "5th", "6th", "7th", "8th"}
	for i := 0; i < 8; i++ {
		pos := i + 1
		ahead := pos - 1
		total := pos + 3
		n := storyNames[i]
		qs = append(qs, numQ(1, "num-ordinal-position", 2,
			fmt.Sprintf("In a line of %d students waiting for the library, %s is %s from the front. How many students stand in front of %s?", total, n, ordEN[i], n),
			fmt.Sprintf("Dalam antrean %d siswa di depan perpustakaan, %s berada di urutan ke-%d dari depan. Berapa siswa yang berdiri di depan %s?", total, n, pos, n),
			ahead,
			"Subtract 1 from the ordinal position.",
			"Kurangi 1 dari nomor urutan.",
			fmt.Sprintf("Being %s means %d - 1 = %d student(s) ahead.", ordEN[i], pos, ahead),
			fmt.Sprintf("Urutan ke-%d berarti %d - 1 = %d siswa di depan.", pos, pos, ahead),
		))
	}

	// num-words-10 (8)
	for i := 0; i < 8; i++ {
		val := i + 2
		n := storyNames[i+1]
		qs = append(qs, numQ(1, "num-words-10", 1,
			fmt.Sprintf("%s writes the number word \"%s\" on a card. Write that number as a digit.", n, wordNumsEN[val]),
			fmt.Sprintf("%s menulis bilangan \"%s\" di sebuah kartu. Tulis bilangan itu dalam bentuk angka.", n, wordNumsID[val]),
			val,
			"Match the number word to its digit from 0 to 10.",
			"Cocokkan kata bilangan dengan angkanya antara 0 sampai 10.",
			fmt.Sprintf("\"%s\" is written as %d.", wordNumsEN[val], val),
			fmt.Sprintf("\"%s\" ditulis sebagai angka %d.", wordNumsID[val], val),
		))
	}

	// num-before-after-20 (8)
	for i := 0; i < 8; i++ {
		x := 5 + i*2
		if i%2 == 0 {
			qs = append(qs, numQ(1, "num-before-after-20", 1,
				fmt.Sprintf("House number %d is on the left. What whole number comes immediately after %d?", x, x),
				fmt.Sprintf("Nomor rumah %d berada di sebelah kiri. Bilangan bulat berapa yang tepat sesudah %d?", x, x),
				x+1,
				"Count forward by 1.",
				"Hitung maju 1 langkah.",
				fmt.Sprintf("The number right after %d is %d.", x, x+1),
				fmt.Sprintf("Bilangan tepat sesudah %d adalah %d.", x, x+1),
			))
		} else {
			qs = append(qs, numQ(1, "num-before-after-20", 1,
				fmt.Sprintf("Locker %d is next in line. What whole number comes immediately before %d?", x, x),
				fmt.Sprintf("Loker nomor %d ada di urutan berikutnya. Bilangan bulat berapa yang tepat sebelum %d?", x, x),
				x-1,
				"Count backward by 1.",
				"Hitung mundur 1 langkah.",
				fmt.Sprintf("The number right before %d is %d.", x, x-1),
				fmt.Sprintf("Bilangan tepat sebelum %d adalah %d.", x, x-1),
			))
		}
	}

	// num-order-within-20 (6)
	for i := 0; i < 6; i++ {
		a, b, c := 4+i, 9+i, 12+i
		if i%2 == 0 {
			qs = append(qs, numQ(1, "num-order-within-20", 2,
				fmt.Sprintf("Three star cards show %d, %d, and %d. Which number is the greatest?", b, c, a),
				fmt.Sprintf("Tiga kartu bintang menunjukkan %d, %d, dan %d. Bilangan manakah yang paling besar?", b, c, a),
				c,
				"Compare all three numbers to find the largest.",
				"Bandingkan ketiga bilangan untuk mencari yang terbesar.",
				fmt.Sprintf("Ordered smallest to greatest: %d, %d, %d. Greatest is %d.", a, b, c, c),
				fmt.Sprintf("Urutan terkecil ke terbesar: %d, %d, %d. Terbesar adalah %d.", a, b, c, c),
			))
		} else {
			qs = append(qs, numQ(1, "num-order-within-20", 2,
				fmt.Sprintf("Score cards read %d, %d, and %d. Which number is the smallest?", c, a, b),
				fmt.Sprintf("Kartu skor menunjukkan %d, %d, dan %d. Bilangan manakah yang paling kecil?", c, a, b),
				a,
				"Compare all three numbers to find the smallest.",
				"Bandingkan ketiga bilangan untuk mencari yang terkecil.",
				fmt.Sprintf("Ordered smallest to greatest: %d, %d, %d. Smallest is %d.", a, b, c, a),
				fmt.Sprintf("Urutan terkecil ke terbesar: %d, %d, %d. Terkecil adalah %d.", a, b, c, a),
			))
		}
	}

	// num-place-value-100 (6)
	for i := 0; i < 6; i++ {
		tens := 2 + i
		ones := 1 + (i * 3 % 8)
		qs = append(qs, numQ(1, "num-place-value-100", 2,
			fmt.Sprintf("%s packs %d boxes of 10 crayons and %d loose crayons. How many crayons are there altogether?", storyNames[i], tens, ones),
			fmt.Sprintf("%s mengemas %d kotak berisi 10 krayon dan %d krayon satuan. Berapa total krayon seluruhnya?", storyNames[i], tens, ones),
			tens*10+ones,
			"Multiply the tens by 10, then add the ones.",
			"Kalikan puluhan dengan 10, lalu tambahkan satuan.",
			fmt.Sprintf("%d tens + %d ones = %d + %d = %d.", tens, ones, tens*10, ones, tens*10+ones),
			fmt.Sprintf("%d puluhan + %d satuan = %d + %d = %d.", tens, ones, tens*10, ones, tens*10+ones),
		))
	}

	// num-add-within-20 (6)
	for i := 0; i < 6; i++ {
		a, b := 6+i, 4+(i*2%6)
		qs = append(qs, numQ(1, "num-add-within-20", 1,
			fmt.Sprintf("%s picks %d %s in the morning and %d more in the afternoon. How many %s in total?", storyNames[i+3], a, itemsEN[i], b, itemsEN[i]),
			fmt.Sprintf("%s mengumpulkan %d %s di pagi hari dan %d lagi di sore hari. Berapa total %s?", storyNames[i+3], a, itemsID[i], b, itemsID[i]),
			a+b,
			"Add the two numbers together.",
			"Jumlahkan kedua bilangan tersebut.",
			fmt.Sprintf("%d + %d = %d.", a, b, a+b),
			fmt.Sprintf("%d + %d = %d.", a, b, a+b),
		))
	}

	// num-sub-within-20 (6)
	for i := 0; i < 6; i++ {
		a, b := 12+i, 4+(i%5)
		qs = append(qs, numQ(1, "num-sub-within-20", 1,
			fmt.Sprintf("A basket has %d %s. %s eats or gives away %d of them. How many are left in the basket?", a, itemsEN[i+1], storyNames[i+1], b),
			fmt.Sprintf("Sebuah keranjang berisi %d %s. %s memberikan %d di antaranya. Berapa yang tersisa di keranjang?", a, itemsID[i+1], storyNames[i+1], b),
			a-b,
			"Subtract the amount given away from the starting total.",
			"Kurangi jumlah awal dengan jumlah yang diberikan.",
			fmt.Sprintf("%d - %d = %d.", a, b, a-b),
			fmt.Sprintf("%d - %d = %d.", a, b, a-b),
		))
	}

	// num-make-10-strategy (6)
	pairs := [][2]int{{8, 5}, {9, 4}, {7, 6}, {8, 7}, {9, 6}, {7, 5}}
	for _, p := range pairs {
		need := 10 - p[0]
		rem := p[1] - need
		qs = append(qs, numQ(1, "num-make-10-strategy", 2,
			fmt.Sprintf("Use the make-10 strategy to add %d red tokens and %d blue tokens. How many tokens altogether?", p[0], p[1]),
			fmt.Sprintf("Gunakan strategi buat 10 untuk menjumlahkan %d keping merah dan %d keping biru. Berapa total kepingnya?", p[0], p[1]),
			p[0]+p[1],
			fmt.Sprintf("Split %d into %d and %d so you make 10 first.", p[1], need, rem),
			fmt.Sprintf("Pecah %d menjadi %d dan %d agar menjadi 10 terlebih dahulu.", p[1], need, rem),
			fmt.Sprintf("%d + %d = 10, then 10 + %d = %d.", p[0], need, rem, p[0]+p[1]),
			fmt.Sprintf("%d + %d = 10, lalu 10 + %d = %d.", p[0], need, rem, p[0]+p[1]),
		))
	}

	// num-add-three-1digit (6)
	for i := 0; i < 6; i++ {
		a, b, c := 2+i, 3+(i%4), 1+((i+2)%5)
		qs = append(qs, numQ(1, "num-add-three-1digit", 2,
			fmt.Sprintf("%s reads %d pages on Monday, %d pages on Tuesday, and %d pages on Wednesday. How many pages in total?", storyNames[i+5], a, b, c),
			fmt.Sprintf("%s membaca %d halaman hari Senin, %d halaman hari Selasa, dan %d halaman hari Rabu. Berapa total halaman?", storyNames[i+5], a, b, c),
			a+b+c,
			"Add the first two numbers, then add the third.",
			"Jumlahkan dua bilangan pertama, lalu tambahkan yang ketiga.",
			fmt.Sprintf("%d + %d + %d = %d.", a, b, c, a+b+c),
			fmt.Sprintf("%d + %d + %d = %d.", a, b, c, a+b+c),
		))
	}

	// num-add-within-100 (6)
	for i := 0; i < 6; i++ {
		a, b := 21+i*11, 12+i*2
		qs = append(qs, numQ(1, "num-add-within-100", 2,
			fmt.Sprintf("Shelf A has %d comic books and Shelf B has %d comic books. How many comic books are on both shelves?", a, b),
			fmt.Sprintf("Rak A berisi %d buku komik dan Rak B berisi %d buku komik. Berapa total buku komik di kedua rak?", a, b),
			a+b,
			"Add ones with ones, and tens with tens.",
			"Jumlahkan satuan dengan satuan, puluhan dengan puluhan.",
			fmt.Sprintf("%d + %d = %d.", a, b, a+b),
			fmt.Sprintf("%d + %d = %d.", a, b, a+b),
		))
	}

	// num-sub-within-100 (6)
	for i := 0; i < 6; i++ {
		a, b := 58+i*5, 14+i*3
		qs = append(qs, numQ(1, "num-sub-within-100", 2,
			fmt.Sprintf("A scout troop packs %d lanterns and uses %d of them during camp. How many unused lanterns remain?", a, b),
			fmt.Sprintf("Regu pramuka membawa %d lentera dan memakai %d di antaranya saat kemah. Berapa lentera yang belum dipakai?", a, b),
			a-b,
			"Subtract tens first, then subtract ones.",
			"Kurangi puluhan terlebih dahulu, lalu satuan.",
			fmt.Sprintf("%d - %d = %d.", a, b, a-b),
			fmt.Sprintf("%d - %d = %d.", a, b, a-b),
		))
	}

	// wp-missing-addend-20 (6)
	for i := 0; i < 6; i++ {
		have := 5 + i
		total := 13 + i
		qs = append(qs, numQ(1, "wp-missing-addend-20", 3,
			fmt.Sprintf("%s needs %d star stickers to fill a chart. She already has %d. How many more stickers does she need?", storyNames[i+6], total, have),
			fmt.Sprintf("%s membutuhkan %d stiker bintang untuk memenuhi tabel. Ia sudah punya %d. Berapa stiker lagi yang dibutuhkan?", storyNames[i+6], total, have),
			total-have,
			"Subtract what she already has from the total needed.",
			"Kurangi total yang dibutuhkan dengan jumlah yang sudah dimiliki.",
			fmt.Sprintf("%d - %d = %d more stickers.", total, have, total-have),
			fmt.Sprintf("%d - %d = %d stiker lagi.", total, have, total-have),
		))
	}

	// geo-2d-shapes-identify (8)
	shapeSpecs := []struct {
		descEN, descID string
		ans            string
	}{
		{"has 3 straight sides and 3 corners", "memiliki 3 sisi lurus dan 3 sudut", "A"},
		{"has 4 equal straight sides and 4 square corners", "memiliki 4 sisi lurus sama panjang dan 4 sudut siku-siku", "B"},
		{"has 4 straight sides with opposite sides equal and 4 square corners", "memiliki 4 sisi lurus dengan sisi berhadapan sama panjang dan 4 sudut siku-siku", "C"},
		{"is perfectly round with no straight sides and no corners", "berbentuk bulat sempurna tanpa sisi lurus dan tanpa sudut", "D"},
		{"looks like a slice of pizza with 3 edges", "tampak seperti potongan pizza dengan 3 tepi lurus", "A"},
		{"looks like a chessboard face with all 4 sides the same length", "tampak seperti papan catur dengan ke-4 sisi sama panjang", "B"},
		{"looks like a classroom door with 2 long sides and 2 short sides", "tampak seperti pintu kelas dengan 2 sisi panjang dan 2 sisi pendek", "C"},
		{"looks like the rim of a round coin or bicycle wheel", "tampak seperti tepi koin bulat atau roda sepeda", "D"},
	}
	shapeOpts := []CuratedOption{
		opt("A", "Triangle", "Segitiga"),
		opt("B", "Square", "Persegi"),
		opt("C", "Rectangle", "Persegi panjang"),
		opt("D", "Circle", "Lingkaran"),
	}
	for i, sp := range shapeSpecs {
		qs = append(qs, mcqQ(1, "geo-2d-shapes-identify", 1,
			fmt.Sprintf("Clue %d: Which 2D shape %s?", i+1, sp.descEN),
			fmt.Sprintf("Petunjuk %d: Bangun datar manakah yang %s?", i+1, sp.descID),
			shapeOpts, sp.ans,
			"Count straight sides and corners.",
			"Hitung jumlah sisi lurus dan sudutnya.",
			"Match the description to the correct 2D shape.",
			"Cocokkan ciri-ciri tersebut dengan bangun datar yang tepat.",
		))
	}

	// geo-2d-sides-corners (8)
	shapeCounts := []struct {
		en, id string
		sides  int
		ask    string
	}{
		{"triangle", "segitiga", 3, "sides"},
		{"square", "persegi", 4, "sides"},
		{"rectangle", "persegi panjang", 4, "corners"},
		{"pentagon", "segi lima", 5, "sides"},
		{"hexagon", "segi enam", 6, "sides"},
		{"triangle", "segitiga", 3, "corners"},
		{"pentagon", "segi lima", 5, "corners"},
		{"hexagon", "segi enam", 6, "corners"},
	}
	for i, sc := range shapeCounts {
		askID := "sisi"
		if sc.ask == "corners" {
			askID = "sudut"
		}
		qs = append(qs, numQ(1, "geo-2d-sides-corners", 2,
			fmt.Sprintf("%s cuts out a paper %s. How many %s does it have?", storyNames[i], sc.en, sc.ask),
			fmt.Sprintf("%s menggunting kertas berbentuk %s. Berapa banyak %s yang dimilikinya?", storyNames[i], sc.id, askID),
			sc.sides,
			"A polygon has the same number of sides and corners.",
			"Bangun segi banyak memiliki jumlah sisi dan sudut yang sama.",
			fmt.Sprintf("A %s has %d %s.", sc.en, sc.sides, sc.ask),
			fmt.Sprintf("Sebuah %s memiliki %d %s.", sc.id, sc.sides, askID),
		))
	}

	// measure-clock-oclock-half (8)
	for i := 0; i < 8; i++ {
		hr := 1 + i
		if i%2 == 0 {
			qs = append(qs, mcqQ(1, "measure-clock-oclock-half", 2,
				fmt.Sprintf("On %s's clock, the short hour hand points to %d and the long minute hand points to 12. What time is it?", storyNames[i], hr),
				fmt.Sprintf("Pada jam milik %s, jarum pendek menunjuk angka %d dan jarum panjang menunjuk angka 12. Pukul berapakah itu?", storyNames[i], hr),
				[]CuratedOption{
					opt("A", fmt.Sprintf("%d:00", hr), fmt.Sprintf("%02d.00", hr)),
					opt("B", fmt.Sprintf("%d:30", hr), fmt.Sprintf("%02d.30", hr)),
					opt("C", fmt.Sprintf("%d:00", hr+1), fmt.Sprintf("%02d.00", hr+1)),
					opt("D", fmt.Sprintf("%d:30", hr+1), fmt.Sprintf("%02d.30", hr+1)),
				}, "A",
				"Minute hand at 12 means o'clock (:00).",
				"Jarum panjang di angka 12 berarti tepat (.00).",
				fmt.Sprintf("Short hand at %d and long hand at 12 means %d:00.", hr, hr),
				fmt.Sprintf("Jarum pendek di %d dan jarum panjang di 12 berarti pukul %02d.00.", hr, hr),
			))
		} else {
			qs = append(qs, mcqQ(1, "measure-clock-oclock-half", 2,
				fmt.Sprintf("On %s's clock, the short hour hand is halfway between %d and %d, and the long minute hand points to 6. What time is it?", storyNames[i], hr, hr+1),
				fmt.Sprintf("Pada jam milik %s, jarum pendek berada di tengah antara %d dan %d, dan jarum panjang menunjuk angka 6. Pukul berapakah itu?", storyNames[i], hr, hr+1),
				[]CuratedOption{
					opt("A", fmt.Sprintf("%d:00", hr), fmt.Sprintf("%02d.00", hr)),
					opt("B", fmt.Sprintf("%d:30", hr), fmt.Sprintf("%02d.30", hr)),
					opt("C", fmt.Sprintf("%d:00", hr+1), fmt.Sprintf("%02d.00", hr+1)),
					opt("D", fmt.Sprintf("%d:30", hr+1), fmt.Sprintf("%02d.30", hr+1)),
				}, "B",
				"Minute hand at 6 means half past (:30).",
				"Jarum panjang di angka 6 berarti setengah (.30).",
				fmt.Sprintf("Halfway past %d with minute hand at 6 is %d:30.", hr, hr),
				fmt.Sprintf("Di tengah setelah angka %d dengan jarum panjang di 6 berarti pukul %02d.30.", hr, hr),
			))
		}
	}

	// measure-length-compare (6)
	for i := 0; i < 6; i++ {
		lenA := 4 + i
		lenB := 2 + (i % 4)
		qs = append(qs, numQ(1, "measure-length-compare", 2,
			fmt.Sprintf("A ribbon is %d paper clips long. A crayon is %d paper clips long. How many paper clips longer is the ribbon?", lenA+lenB, lenB),
			fmt.Sprintf("Sebuah pita panjangnya %d penjepit kertas. Sebuah krayon panjangnya %d penjepit kertas. Berapa penjepit kertas lebih panjang pita itu?", lenA+lenB, lenB),
			lenA,
			"Subtract the shorter length from the longer length.",
			"Kurangi panjang benda yang lebih panjang dengan yang lebih pendek.",
			fmt.Sprintf("%d - %d = %d paper clips longer.", lenA+lenB, lenB, lenA),
			fmt.Sprintf("%d - %d = %d penjepit kertas lebih panjang.", lenA+lenB, lenB, lenA),
		))
	}

	// measure-money-coins (6)
	for i := 0; i < 6; i++ {
		c1 := 2 + i
		c2 := 1 + (i % 3)
		total := c1*5 + c2*2
		qs = append(qs, numQ(1, "measure-money-coins", 2,
			fmt.Sprintf("%s has %d coins worth 5 units each and %d coins worth 2 units each. What is the total value?", storyNames[i+7], c1, c2),
			fmt.Sprintf("%s memiliki %d koin bernilai 5 dan %d koin bernilai 2. Berapa nilai total semuanya?", storyNames[i+7], c1, c2),
			total,
			"Count by 5s first, then count on by 2s.",
			"Hitung kelipatan 5 dulu, lalu lanjutkan dengan kelipatan 2.",
			fmt.Sprintf("(%d × 5) + (%d × 2) = %d + %d = %d.", c1, c2, c1*5, c2*2, total),
			fmt.Sprintf("(%d × 5) + (%d × 2) = %d + %d = %d.", c1, c2, c1*5, c2*2, total),
		))
	}

	// data-pictograph-read (8)
	for i := 0; i < 8; i++ {
		a, b, c := 2+i%4, 3+(i+1)%5, 1+(i+2)%4
		qs = append(qs, numQ(1, "data-pictograph-read", 2,
			fmt.Sprintf("In a picture graph (each icon = 1 item): Apples = %d, Bananas = %d, Oranges = %d (set %d). How many fruits are shown in total?", a, b, c, i+1),
			fmt.Sprintf("Pada piktogram (1 gambar = 1 buah): Apel = %d, Pisang = %d, Jeruk = %d (set %d). Berapa total buah yang ditunjukkan?", a, b, c, i+1),
			a+b+c,
			"Add all three rows because each icon equals 1.",
			"Jumlahkan ketiga baris karena 1 gambar bernilai 1.",
			fmt.Sprintf("%d + %d + %d = %d fruits.", a, b, c, a+b+c),
			fmt.Sprintf("%d + %d + %d = %d buah.", a, b, c, a+b+c),
		))
	}

	// data-pictograph-compare (6)
	comparePairs := [][2]int{{5, 3}, {6, 4}, {7, 5}, {6, 2}, {7, 3}, {8, 5}}
	for i, pair := range comparePairs {
		a, b := pair[0], pair[1]
		qs = append(qs, numQ(1, "data-pictograph-compare", 2,
			fmt.Sprintf("In a picture graph, the Blue row has %d stars and the Gold row has %d stars. How many more stars are in the Blue row than in the Gold row?", a, b),
			fmt.Sprintf("Pada grafik gambar, baris Biru memiliki %d bintang dan baris Emas memiliki %d bintang. Berapa lebih banyak bintang di baris Biru daripada baris Emas?", a, b),
			a-b,
			"Subtract the smaller row count from the larger row count.",
			"Kurangi banyak bintang baris yang lebih kecil dari baris yang lebih besar.",
			fmt.Sprintf("%d - %d = %d stars.", a, b, a-b),
			fmt.Sprintf("%d - %d = %d bintang.", a, b, a-b),
		))
		_ = i
	}

	// data-pictograph-most-least (6)
	mostLeastRows := [][3]int{{5, 3, 2}, {6, 4, 1}, {4, 2, 0}, {5, 3, 3}, {5, 5, 2}, {7, 4, 1}}
	for i, row := range mostLeastRows {
		askMost := i%2 == 0
		answer := row[0]
		roleEN, roleID := "most", "terbanyak"
		if askMost {
			for _, v := range row[1:] {
				if v > answer {
					answer = v
				}
			}
		} else {
			roleEN, roleID = "least", "paling sedikit"
			for _, v := range row[1:] {
				if v < answer {
					answer = v
				}
			}
		}
		qs = append(qs, numQ(1, "data-pictograph-most-least", 2,
			fmt.Sprintf("In a picture graph, the Blue row has %d stars, the Gold row has %d stars, and the Teal row has %d stars. Which row has the %s stars? How many stars does that row have?", row[0], row[1], row[2], roleEN),
			fmt.Sprintf("Pada grafik gambar, baris Biru memiliki %d bintang, baris Emas %d bintang, dan baris Toska %d bintang. Baris manakah yang memiliki bintang %s? Berapa bintang di baris itu?", row[0], row[1], row[2], roleID),
			answer,
			"Compare the three row counts; the largest is the most and the smallest is the least.",
			"Bandingkan ketiga banyak baris; yang terbesar paling banyak dan yang terkecil paling sedikit.",
			fmt.Sprintf("Blue = %d, Gold = %d, Teal = %d → %s row = %d stars.", row[0], row[1], row[2], roleEN, answer),
			fmt.Sprintf("Biru = %d, Emas = %d, Toska = %d → baris %s = %d bintang.", row[0], row[1], row[2], roleID, answer),
		))
	}

	// data-pictograph-story (6)
	storyRows := [][2]int{{5, 2}, {6, 3}, {4, 1}, {6, 2}, {7, 3}, {5, 1}}
	for i, pair := range storyRows {
		rowCount, extra := pair[0], pair[1]
		add := i%2 == 0
		answer := rowCount + extra
		opEN, opID := "more", "lebih banyak"
		sign := "+"
		if !add {
			answer = rowCount - extra
			opEN, opID = "fewer", "lebih sedikit"
			sign = "-"
		}
		name := storyNames[i]
		starWordEN, starWordID := "stars", "bintang"
		if extra == 1 {
			starWordEN = "star"
		}
		qs = append(qs, numQ(1, "data-pictograph-story", 2,
			fmt.Sprintf("In a picture graph, the Blue row has %d stars. %s has %d %s %s than the Blue row. How many stars does %s have?", rowCount, name, extra, opEN, starWordEN, name),
			fmt.Sprintf("Pada grafik gambar, baris Biru memiliki %d bintang. %s memiliki %d %s %s daripada baris Biru. Berapa bintang yang dimiliki %s?", rowCount, name, extra, starWordID, opID, name),
			answer,
			"Read the Blue row, then add or subtract the extra stars.",
			"Baca baris Biru, lalu tambahkan atau kurangi bintang tambahannya.",
			fmt.Sprintf("%d %s %d = %d stars.", rowCount, sign, extra, answer),
			fmt.Sprintf("%d %s %d = %d bintang.", rowCount, sign, extra, answer),
		))
	}

	// data-pictograph-tally (6)
	for i := 0; i < 6; i++ {
		extra := 1 + i%4
		offset := i / 4
		tally := 5 + extra
		blue, gold, teal := tally+offset, tally-2+offset, tally-4+offset
		markWordEN, markWordID := "marks", "garis"
		if extra == 1 {
			markWordEN = "mark"
		}
		qs = append(qs, numQ(1, "data-pictograph-tally", 2,
			fmt.Sprintf("A tally chart shows one group of five marks and %d single %s. In a picture graph, the Blue row has %d stars, the Gold row has %d stars, and the Teal row has %d stars. Which row matches the tally marks? How many stars are in that row?", extra, markWordEN, blue, gold, teal),
			fmt.Sprintf("Tabel turus menunjukkan satu kelompok lima garis dan %d %s satuan. Pada grafik gambar, baris Biru memiliki %d bintang, baris Emas %d bintang, dan baris Toska %d bintang. Baris manakah yang cocok dengan tanda turus? Berapa bintang di baris itu?", extra, markWordID, blue, gold, teal),
			tally,
			"Count the tally marks by fives and ones, then find the row with the same count.",
			"Hitung tanda turus dalam kelompok lima dan satuan, lalu temukan baris dengan banyak yang sama.",
			fmt.Sprintf("5 + %d = %d stars; the Blue row has %d stars.", extra, tally, blue),
			fmt.Sprintf("5 + %d = %d bintang; baris Biru memiliki %d bintang.", extra, tally, blue),
		))
	}

	// num-equal-groups (6)
	for i := 0; i < 6; i++ {
		gCount := 2 + (i % 4)
		each := 3 + (i % 3)
		qs = append(qs, numQ(1, "num-equal-groups", 2,
			fmt.Sprintf("There are %d trays on a table, and each tray holds %d cupcakes. How many cupcakes are there in total?", gCount, each),
			fmt.Sprintf("Ada %d nampan di meja, dan setiap nampan berisi %d kue mangkuk. Berapa total kue mangkuk seluruhnya?", gCount, each),
			gCount*each,
			"Add the same number repeatedly.",
			"Jumlahkan bilangan yang sama secara berulang.",
			fmt.Sprintf("%d groups of %d = %d.", gCount, each, gCount*each),
			fmt.Sprintf("%d kelompok isi %d = %d.", gCount, each, gCount*each),
		))
	}

	// hots-draw-diagram-g1 (6)
	for i := 0; i < 6; i++ {
		front := 3 + i
		back := 2 + (i % 4)
		qs = append(qs, numQ(1, "hots-draw-diagram-g1", 3,
			fmt.Sprintf("Draw a quick line: %s stands in a queue. There are %d children in front and %d children behind. How many children are in the queue altogether?", storyNames[i+2], front, back),
			fmt.Sprintf("Gambar garis antrean: %s berdiri dalam barisan. Ada %d anak di depan dan %d anak di belakang. Berapa total anak dalam antrean?", storyNames[i+2], front, back),
			front+back+1,
			"Do not forget to count the child in the middle.",
			"Jangan lupa ikut menghitung anak yang berada di tengah.",
			fmt.Sprintf("%d + 1 + %d = %d children.", front, back, front+back+1),
			fmt.Sprintf("%d + 1 + %d = %d anak.", front, back, front+back+1),
		))
	}

	// hots-look-for-patterns-g1 (6)
	for i := 0; i < 6; i++ {
		step := 2 + (i % 3)
		start := 1 + i
		qs = append(qs, numQ(1, "hots-look-for-patterns-g1", 2,
			fmt.Sprintf("Number stepping stones show %d, %d, %d, %d, ___. What number belongs on the next stone?", start, start+step, start+2*step, start+3*step),
			fmt.Sprintf("Batu angka menunjukkan %d, %d, %d, %d, ___. Bilangan berapa di batu berikutnya?", start, start+step, start+2*step, start+3*step),
			start+4*step,
			fmt.Sprintf("Notice how much is added each jump (+%d).", step),
			fmt.Sprintf("Perhatikan tambahan setiap langkah (+%d).", step),
			fmt.Sprintf("%d + %d = %d.", start+3*step, step, start+4*step),
			fmt.Sprintf("%d + %d = %d.", start+3*step, step, start+4*step),
		))
	}

	// hots-act-it-out-g1 (6)
	for i := 0; i < 6; i++ {
		start := 6 + i
		give := 2 + (i % 3)
		gain := 3 + (i % 2)
		qs = append(qs, numQ(1, "hots-act-it-out-g1", 3,
			fmt.Sprintf("%s starts with %d marbles, gives %d to a friend, and then wins %d more. How many marbles does %s have now?", storyNames[i+8], start, give, gain, storyNames[i+8]),
			fmt.Sprintf("%s mulai dengan %d kelereng, memberikan %d kepada teman, lalu mendapat %d lagi. Berapa kelereng %s sekarang?", storyNames[i+8], start, give, gain, storyNames[i+8]),
			start-give+gain,
			"Act out the story one event at a time.",
			"Peragakan cerita satu per satu sesuai urutan.",
			fmt.Sprintf("%d - %d = %d, then %d + %d = %d.", start, give, start-give, start-give, gain, start-give+gain),
			fmt.Sprintf("%d - %d = %d, lalu %d + %d = %d.", start, give, start-give, start-give, gain, start-give+gain),
		))
	}

	return qs
}

func storiesG2() []CuratedQuestion {
	var qs []CuratedQuestion

	// num-compare-1000 (6) — greater side varies; two items ask for the smaller count.
	comparePairs := []struct {
		a, b    int
		smaller bool
	}{
		{240, 255, false},
		{345, 323, false},
		{406, 435, true},
		{525, 489, false},
		{572, 615, false},
		{705, 655, true},
	}
	for _, cp := range comparePairs {
		ans, other := cp.a, cp.b
		if (!cp.smaller && cp.b > cp.a) || (cp.smaller && cp.b < cp.a) {
			ans, other = cp.b, cp.a
		}
		askEN, askID, cmpEN, cmpID := "greater", "lebih besar", ">", "lebih besar"
		if cp.smaller {
			askEN, askID, cmpEN, cmpID = "smaller", "lebih kecil", "<", "lebih kecil"
		}
		qs = append(qs, numQ(2, "num-compare-1000", 2,
			fmt.Sprintf("Planet Station A logged %d signals and Station B logged %d signals. Which count is %s?", cp.a, cp.b, askEN),
			fmt.Sprintf("Stasiun A mencatat %d sinyal dan Stasiun B mencatat %d sinyal. Jumlah manakah yang %s?", cp.a, cp.b, askID),
			ans,
			"Compare hundreds first, then tens and ones.",
			"Bandingkan ratusan dulu, lalu puluhan dan satuan.",
			fmt.Sprintf("%d %s %d, so %d is %s.", ans, cmpEN, other, ans, askEN),
			fmt.Sprintf("%d %s %d, sehingga %d %s.", ans, cmpEN, other, ans, cmpID),
		))
	}

	// num-odd-even (8)
	oddEvenVals := []int{27, 18, 36, 45, 61, 74, 89, 52}
	oddEvenNames := []int{0, 3, 1, 5, 2, 7, 4, 6}
	for i, val := range oddEvenVals {
		isEven := val%2 == 0
		ans := "B"
		if isEven {
			ans = "A"
		}
		qs = append(qs, mcqQ(2, "num-odd-even", 1,
			fmt.Sprintf("%s draws ticket number %d. Is %d even or odd?", storyNames[oddEvenNames[i]], val, val),
			fmt.Sprintf("%s mengambil tiket bernomor %d. Apakah %d bilangan genap atau ganjil?", storyNames[oddEvenNames[i]], val, val),
			[]CuratedOption{
				opt("A", "Even", "Genap"),
				opt("B", "Odd", "Ganjil"),
			}, ans,
			"Check the last digit: 0, 2, 4, 6, 8 are even.",
			"Lihat angka terakhir: 0, 2, 4, 6, 8 adalah genap.",
			fmt.Sprintf("%d ends in %d, so it is %s.", val, val%10, map[bool]string{true: "even", false: "odd"}[isEven]),
			fmt.Sprintf("%d berakhir dengan angka %d, jadi merupakan bilangan %s.", val, val%10, map[bool]string{true: "genap", false: "ganjil"}[isEven]),
		))
	}

	// num-place-value-1000 (6)
	placeTriples := [][3]int{{2, 3, 1}, {3, 0, 5}, {4, 5, 0}, {5, 6, 7}, {6, 7, 1}, {7, 3, 3}}
	for _, tr := range placeTriples {
		h, t, o := tr[0], tr[1], tr[2]
		qs = append(qs, numQ(2, "num-place-value-1000", 2,
			fmt.Sprintf("A crate has %d hundreds, %d tens, and %d %s of star chips. What number is that?", h, t, o, pluralEN(o, "one", "ones")),
			fmt.Sprintf("Sebuah peti berisi %d ratusan, %d puluhan, dan %d satuan keping bintang. Bilangan berapakah itu?", h, t, o),
			h*100+t*10+o,
			"Combine hundreds, tens, and ones.",
			"Gabungkan nilai ratusan, puluhan, dan satuan.",
			fmt.Sprintf("%d + %d + %d = %d.", h*100, t*10, o, h*100+t*10+o),
			fmt.Sprintf("%d + %d + %d = %d.", h*100, t*10, o, h*100+t*10+o),
		))
	}

	// num-round-10 (6)
	for i := 0; i < 6; i++ {
		x := 32 + i*13
		r := ((x + 5) / 10) * 10
		qs = append(qs, numQ(2, "num-round-10", 2,
			fmt.Sprintf("%s counts %d shells on the beach. Round %d to the nearest ten.", storyNames[i+2], x, x),
			fmt.Sprintf("%s menghitung %d kerang di pantai. Bulatkan %d ke puluhan terdekat.", storyNames[i+2], x, x),
			r,
			"If the ones digit is 5 or more, round up.",
			"Jika angka satuan 5 atau lebih, bulatkan ke atas.",
			fmt.Sprintf("%d rounded to the nearest 10 is %d.", x, r),
			fmt.Sprintf("%d dibulatkan ke puluhan terdekat menjadi %d.", x, r),
		))
	}

	// num-add-1000 (6)
	for i := 0; i < 6; i++ {
		a, b := 145+i*58, 127+i*34
		qs = append(qs, numQ(2, "num-add-1000", 2,
			fmt.Sprintf("A library lends %d books in Week 1 and %d books in Week 2. How many books were lent in both weeks?", a, b),
			fmt.Sprintf("Perpustakaan meminjamkan %d buku pada Minggu 1 dan %d buku pada Minggu 2. Berapa total buku yang dipinjamkan?", a, b),
			a+b,
			"Regroup ones into tens or tens into hundreds when needed.",
			"Simpan satuan ke puluhan atau puluhan ke ratusan bila perlu.",
			fmt.Sprintf("%d + %d = %d books.", a, b, a+b),
			fmt.Sprintf("%d + %d = %d buku.", a, b, a+b),
		))
	}

	// num-mental-add-tens (6)
	for i := 0; i < 6; i++ {
		a, t := 134+i*25, (2+i)*10
		qs = append(qs, numQ(2, "num-mental-add-tens", 2,
			fmt.Sprintf("Mental math: add %d to %d.", t, a),
			fmt.Sprintf("Hitung cepat: tambahkan %d ke %d.", t, a),
			a+t,
			"Only the tens (and hundreds if regrouping) change.",
			"Ubah bagian puluhan (dan ratusan bila menyimpan).",
			fmt.Sprintf("%d + %d = %d.", a, t, a+t),
			fmt.Sprintf("%d + %d = %d.", a, t, a+t),
		))
	}

	// num-sub-1000 (6)
	for i := 0; i < 6; i++ {
		a, b := 462+i*41, 138+i*27
		qs = append(qs, numQ(2, "num-sub-1000", 2,
			fmt.Sprintf("A bakery baked %d muffins and sold %d of them by noon. How many muffins remain?", a, b),
			fmt.Sprintf("Toko roti membuat %d muffin dan menjual %d hingga siang. Berapa muffin yang tersisa?", a, b),
			a-b,
			"Subtract column by column from ones to hundreds.",
			"Kurangkan mulai dari satuan hingga ratusan.",
			fmt.Sprintf("%d - %d = %d muffins.", a, b, a-b),
			fmt.Sprintf("%d - %d = %d muffin.", a, b, a-b),
		))
	}

	// wp-bar-model-compare (6)
	for i := 0; i < 6; i++ {
		small := 24 + i*9
		diff := 13 + i*4
		qs = append(qs, numQ(2, "wp-bar-model-compare", 3,
			fmt.Sprintf("%s has %d stickers. %s has %d more stickers than %s. How many stickers does %s have?", storyNames[i], small, storyNames[i+1], diff, storyNames[i], storyNames[i+1]),
			fmt.Sprintf("%s memiliki %d stiker. %s memiliki %d stiker lebih banyak dari %s. Berapa stiker yang dimiliki %s?", storyNames[i], small, storyNames[i+1], diff, storyNames[i], storyNames[i+1]),
			small+diff,
			"Draw a comparison bar model: add the difference to the shorter bar.",
			"Gambar model batang perbandingan: tambahkan selisih ke batang pendek.",
			fmt.Sprintf("%d + %d = %d stickers.", small, diff, small+diff),
			fmt.Sprintf("%d + %d = %d stiker.", small, diff, small+diff),
		))
	}

	// wp-bar-model-part-whole (6)
	for i := 0; i < 6; i++ {
		partA := 36 + i*12
		total := 95 + i*18
		qs = append(qs, numQ(2, "wp-bar-model-part-whole", 2,
			fmt.Sprintf("A box holds %d red and blue beads altogether. If %d beads are red, how many are blue?", total, partA),
			fmt.Sprintf("Sebuah kotak berisi %d manik-manik merah dan biru seluruhnya. Jika %d berwarna merah, berapa yang biru?", total, partA),
			total-partA,
			"Use a part-whole bar model: subtract the known part from the whole.",
			"Gunakan model batang bagian-keseluruhan: kurangi total dengan bagian yang diketahui.",
			fmt.Sprintf("%d - %d = %d blue beads.", total, partA, total-partA),
			fmt.Sprintf("%d - %d = %d manik-manik biru.", total, partA, total-partA),
		))
	}

	// num-div-2-5-10 (6)
	divisors := []int{2, 5, 10, 2, 5, 10}
	for i, d := range divisors {
		quo := 4 + i
		qs = append(qs, numQ(2, "num-div-2-5-10", 2,
			fmt.Sprintf("%d apples are packed into bags of %d. How many bags are filled?", quo*d, d),
			fmt.Sprintf("%d apel dimasukkan ke kantong berisi %d buah. Berapa kantong yang terisi?", quo*d, d),
			quo,
			fmt.Sprintf("Divide %d by %d.", quo*d, d),
			fmt.Sprintf("Bagi %d dengan %d.", quo*d, d),
			fmt.Sprintf("%d ÷ %d = %d bags.", quo*d, d, quo),
			fmt.Sprintf("%d ÷ %d = %d kantong.", quo*d, d, quo),
		))
	}

	// num-div-equal-sharing (6)
	for i := 0; i < 6; i++ {
		kids := 3 + (i % 4)
		each := 4 + i
		qs = append(qs, numQ(2, "num-div-equal-sharing", 2,
			fmt.Sprintf("%d cookies are shared equally among %d friends. How many cookies does each friend get?", kids*each, kids),
			fmt.Sprintf("%d kue dibagikan sama rata kepada %d teman. Berapa kue yang diterima setiap teman?", kids*each, kids),
			each,
			"Share the total equally by dividing.",
			"Bagikan total secara sama rata dengan pembagian.",
			fmt.Sprintf("%d ÷ %d = %d cookies each.", kids*each, kids, each),
			fmt.Sprintf("%d ÷ %d = %d kue per orang.", kids*each, kids, each),
		))
	}

	// num-missing-factor-g2 (6)
	for i := 0; i < 6; i++ {
		f1 := []int{2, 3, 4, 5, 10, 4}[i]
		f2 := 4 + i
		qs = append(qs, numQ(2, "num-missing-factor-g2", 3,
			fmt.Sprintf("Find the missing factor: ___ × %d = %d.", f1, f1*f2),
			fmt.Sprintf("Cari faktor yang hilang: ___ × %d = %d.", f1, f1*f2),
			f2,
			"Use the related division fact.",
			"Gunakan fakta pembagian yang berkaitan.",
			fmt.Sprintf("%d ÷ %d = %d.", f1*f2, f1, f2),
			fmt.Sprintf("%d ÷ %d = %d.", f1*f2, f1, f2),
		))
	}

	// num-mul-2-3-4-5-10 (6)
	for i := 0; i < 6; i++ {
		a := []int{2, 5, 10, 3, 4, 5}[i]
		b := 3 + i
		qs = append(qs, numQ(2, "num-mul-2-3-4-5-10", 2,
			fmt.Sprintf("Each rocket kit holds %d bolts. How many bolts are in %d kits?", b, a),
			fmt.Sprintf("Setiap paket roket berisi %d baut. Berapa baut dalam %d paket?", b, a),
			a*b,
			"Multiply the number of kits by bolts per kit.",
			"Kalikan jumlah paket dengan isi setiap paket.",
			fmt.Sprintf("%d × %d = %d bolts.", a, b, a*b),
			fmt.Sprintf("%d × %d = %d baut.", a, b, a*b),
		))
	}

	// num-mul-3-4 (6)
	for i := 0; i < 6; i++ {
		a := 3 + (i % 2)
		b := 4 + i
		qs = append(qs, numQ(2, "num-mul-3-4", 2,
			fmt.Sprintf("There are %d nests with %d eggs in each nest. How many eggs altogether?", b, a),
			fmt.Sprintf("Ada %d sarang dengan %d telur di setiap sarang. Berapa total telur seluruhnya?", b, a),
			a*b,
			fmt.Sprintf("Skip count by %d, %d times.", a, b),
			fmt.Sprintf("Hitung loncat %d sebanyak %d kali.", a, b),
			fmt.Sprintf("%d × %d = %d eggs.", b, a, a*b),
			fmt.Sprintf("%d × %d = %d telur.", b, a, a*b),
		))
	}

	// wp-mul-groups-g2 (6)
	for i := 0; i < 6; i++ {
		tables := 4 + i
		chairs := 2 + (i % 4)
		qs = append(qs, numQ(2, "wp-mul-groups-g2", 2,
			fmt.Sprintf("A cafe sets up %d tables with %d chairs around each table. How many chairs are there?", tables, chairs),
			fmt.Sprintf("Sebuah kafe menyiapkan %d meja dengan %d kursi di setiap meja. Berapa jumlah kursinya?", tables, chairs),
			tables*chairs,
			"Multiply groups by items per group.",
			"Kalikan banyak kelompok dengan isi per kelompok.",
			fmt.Sprintf("%d × %d = %d chairs.", tables, chairs, tables*chairs),
			fmt.Sprintf("%d × %d = %d kursi.", tables, chairs, tables*chairs),
		))
	}

	// frac-add-like-g2 (6)
	for i := 0; i < 6; i++ {
		den := 6 + i
		a, b := 1+(i%2), 2+(i%3)
		if a+b >= den {
			b = 1
		}
		qs = append(qs, fracQ(2, "frac-add-like-g2", 2,
			fmt.Sprintf("%s paints %d/%d of a fence in the morning and %d/%d in the afternoon. What fraction of the fence is painted? (simplest form)", storyNames[i], a, den, b, den),
			fmt.Sprintf("%s mengecat %d/%d pagar di pagi hari dan %d/%d di sore hari. Berapa bagian pagar yang sudah dicat? (bentuk paling sederhana)", storyNames[i], a, den, b, den),
			a+b, den,
			"Add the numerators and keep the denominator, then simplify if needed.",
			"Jumlahkan pembilang dan biarkan penyebut sama, lalu sederhanakan bila perlu.",
			fmt.Sprintf("%d/%d + %d/%d = %d/%d%s", a, den, b, den, a+b, den, fracSimplifySuffix(a+b, den)),
			fmt.Sprintf("%d/%d + %d/%d = %d/%d%s", a, den, b, den, a+b, den, fracSimplifySuffix(a+b, den)),
		))
	}

	// frac-intro-compare (8) — larger slice alternates sides and the correct
	// option letter is deterministically rotated so it is not always A.
	fracComparePairs := [][2]int{{2, 4}, {3, 5}, {6, 4}, {5, 7}, {8, 6}, {7, 9}, {10, 8}, {9, 11}}
	fracCompareShifts := []int{0, 1, 1, 1, 0, 0, 0, 0}
	for i, pr := range fracComparePairs {
		d1, d2 := pr[0], pr[1]
		ansID := "A"
		if d2 < d1 {
			ansID = "B"
		}
		opts, rotatedAns := rotateOptions([]CuratedOption{
			opt("A", fmt.Sprintf("1/%d from Pizza A", d1), fmt.Sprintf("1/%d dari Pizza A", d1)),
			opt("B", fmt.Sprintf("1/%d from Pizza B", d2), fmt.Sprintf("1/%d dari Pizza B", d2)),
		}, ansID, fracCompareShifts[i])
		bigDen, smallDen := d1, d2
		if d2 < d1 {
			bigDen, smallDen = d2, d1
		}
		qs = append(qs, mcqQ(2, "frac-intro-compare", 2,
			fmt.Sprintf("Two identical pizzas are cut equally. Pizza A is cut into %d slices and Pizza B into %d slices. Which slice is larger?", d1, d2),
			fmt.Sprintf("Dua pizza identik dipotong sama besar. Pizza A dipotong %d bagian dan Pizza B %d bagian. Potongan mana yang lebih besar?", d1, d2),
			opts, rotatedAns,
			"With the same numerator (1), a smaller denominator means a bigger piece.",
			"Jika pembilang sama (1), penyebut lebih kecil berarti potongan lebih besar.",
			fmt.Sprintf("1/%d > 1/%d because fewer equal cuts make bigger slices.", bigDen, smallDen),
			fmt.Sprintf("1/%d > 1/%d karena potongan lebih sedikit membuat tiap bagian lebih besar.", bigDen, smallDen),
		))
	}

	// frac-read-shaded (6)
	for i := 0; i < 6; i++ {
		den := 4 + i
		num := 1 + (i % (den - 1))
		qs = append(qs, fracQ(2, "frac-read-shaded", 2,
			fmt.Sprintf("A chocolate bar is divided into %d equal pieces and %d %s eaten. What fraction was eaten? (simplest form)", den, num, pluralEN(num, "piece is", "pieces are")),
			fmt.Sprintf("Sebatang cokelat dibagi menjadi %d potong sama besar dan %d potong dimakan. Berapa pecahan cokelat yang dimakan? (paling sederhana)", den, num),
			num, den,
			"Put shaded/eaten parts over total equal parts.",
			"Tulis bagian yang dimakan per total bagian sama besar.",
			fmt.Sprintf("%d out of %d equal pieces is %d/%d%s", num, den, num, den, fracSimplifySuffix(num, den)),
			fmt.Sprintf("%d dari %d potong sama besar adalah %d/%d%s", num, den, num, den, fracSimplifySuffix(num, den)),
		))
	}

	// frac-sub-like-g2 (6)
	for i := 0; i < 6; i++ {
		den := 7 + i
		a := 4 + (i % 3)
		b := 1 + (i % 2)
		qs = append(qs, fracQ(2, "frac-sub-like-g2", 2,
			fmt.Sprintf("A jug contains %d/%d litre of juice. %s drinks %d/%d litre. What fraction of a litre remains? (simplest form)", a, den, storyNames[i+4], b, den),
			fmt.Sprintf("Sebuah teko berisi %d/%d liter jus. %s meminum %d/%d liter. Berapa liter yang tersisa? (paling sederhana)", a, den, storyNames[i+4], b, den),
			a-b, den,
			"Subtract the numerators while keeping the same denominator.",
			"Kurangi pembilang dengan penyebut tetap sama.",
			fmt.Sprintf("%d/%d - %d/%d = %d/%d%s", a, den, b, den, a-b, den, fracSimplifySuffix(a-b, den)),
			fmt.Sprintf("%d/%d - %d/%d = %d/%d%s", a, den, b, den, a-b, den, fracSimplifySuffix(a-b, den)),
		))
	}

	// frac-write (6)
	for i := 0; i < 6; i++ {
		den := 5 + i
		num := 2 + (i % 3)
		qs = append(qs, fracQ(2, "frac-write", 2,
			fmt.Sprintf("Out of %d equal tiles in a patio, %d are painted gold. Write this as a fraction in simplest form.", den, num),
			fmt.Sprintf("Dari %d ubin sama besar di teras, %d dicat emas. Tulis dalam bentuk pecahan paling sederhana.", den, num),
			num, den,
			"Numerator = gold tiles; denominator = total tiles.",
			"Pembilang = ubin emas; penyebut = total ubin.",
			func() string {
				g := gcdInt(num, den)
				if g == 1 {
					return fmt.Sprintf("%d/%d represents %d gold tiles out of %d.", num, den, num, den)
				}
				return fmt.Sprintf("%d/%d represents %d gold tiles out of %d, which simplifies to %d/%d.", num, den, num, den, num/g, den/g)
			}(),
			func() string {
				g := gcdInt(num, den)
				if g == 1 {
					return fmt.Sprintf("%d/%d menyatakan %d ubin emas dari %d.", num, den, num, den)
				}
				return fmt.Sprintf("%d/%d menyatakan %d ubin emas dari %d, yang disederhanakan menjadi %d/%d.", num, den, num, den, num/g, den/g)
			}(),
		))
	}

	// measure-clock-5min (8) — real clock diagram, varied times (including
	// :00/:30/:45), correct option letter rotated across A-D.
	clockTimes := [][2]int{{3, 0}, {7, 30}, {9, 45}, {12, 15}, {5, 50}, {10, 5}, {6, 35}, {11, 55}}
	clockPlacesEN := []string{"classroom", "station", "kitchen", "library", "gym", "market", "garden", "office"}
	clockPlacesID := []string{"kelas", "stasiun", "dapur", "perpustakaan", "aula olahraga", "pasar", "taman", "kantor"}
	for i, ct := range clockTimes {
		hr, mins := ct[0], ct[1]
		nextHr := hr%12 + 1
		opts, ansID := rotateOptions([]CuratedOption{
			opt("A", fmt.Sprintf("%d:%02d", hr, mins), fmt.Sprintf("%02d.%02d", hr, mins)),
			opt("B", fmt.Sprintf("%d:%02d", hr, (mins+5)%60), fmt.Sprintf("%02d.%02d", hr, (mins+5)%60)),
			opt("C", fmt.Sprintf("%d:%02d", nextHr, mins), fmt.Sprintf("%02d.%02d", nextHr, mins)),
			opt("D", fmt.Sprintf("%d:%02d", hr, (mins+30)%60), fmt.Sprintf("%02d.%02d", hr, (mins+30)%60)),
		}, "A", i%4)
		q := mcqQ(2, "measure-clock-5min", 2,
			fmt.Sprintf("Look at the %s clock. What time does it show?", clockPlacesEN[i]),
			fmt.Sprintf("Perhatikan jam di %s. Pukul berapakah yang ditunjukkan?", clockPlacesID[i]),
			opts, ansID,
			"The short hand shows the hour. Multiply the number the long hand points to by 5 to get the minutes.",
			"Jarum pendek menunjukkan jam. Kalikan angka yang ditunjuk jarum panjang dengan 5 untuk mendapatkan menitnya.",
			fmt.Sprintf("The long hand points to %d, so it is %d minutes past %d: %d:%02d.", (mins/5+11)%12+1, mins, hr, hr, mins),
			fmt.Sprintf("Jarum panjang menunjuk angka %d, jadi %d menit lewat pukul %d: %02d.%02d.", (mins/5+11)%12+1, mins, hr, hr, mins),
		)
		q.Diagram = &mathengine.DiagramSpec{Type: "clock", Params: map[string]any{"hour": hr, "minute": mins}}
		q.DiagramNote = summarizeDiagram(q.Diagram)
		qs = append(qs, q)
	}

	// measure-elapsed-minutes (6) — end time carries into the next hour.
	for i := 0; i < 6; i++ {
		m1 := 5 + i*5
		dur := 15 + i*5
		endTotal := 4*60 + m1 + dur
		endHr, endMin := endTotal/60, endTotal%60
		qs = append(qs, numQ(2, "measure-elapsed-minutes", 3,
			fmt.Sprintf("A cartoon starts at 4:%02d PM and finishes at %d:%02d PM. How many minutes long is it?", m1, endHr, endMin),
			fmt.Sprintf("Film kartun mulai pukul 16.%02d dan selesai pukul %d.%02d. Berapa menit durasinya?", m1, endHr+12, endMin),
			dur,
			"Count forward in minutes from the start time to the finish time.",
			"Hitung maju dalam menit dari waktu mulai sampai waktu selesai.",
			fmt.Sprintf("From 4:%02d PM to %d:%02d PM is %d minutes.", m1, endHr, endMin, dur),
			fmt.Sprintf("Dari pukul 16.%02d sampai %d.%02d adalah %d menit.", m1, endHr+12, endMin, dur),
		))
	}

	// measure-length-m-cm (6)
	for i := 0; i < 6; i++ {
		m, cm := 1+i, 15+i*10
		qs = append(qs, numQ(2, "measure-length-m-cm", 2,
			fmt.Sprintf("A flagpole rope is %d m %d cm long. Express its length in centimetres.", m, cm),
			fmt.Sprintf("Tali tiang bendera panjangnya %d m %d cm. Nyatakan panjangnya dalam sentimeter.", m, cm),
			m*100+cm,
			"Remember: 1 m = 100 cm.",
			"Ingat: 1 m = 100 cm.",
			fmt.Sprintf("(%d × 100) + %d = %d cm.", m, cm, m*100+cm),
			fmt.Sprintf("(%d × 100) + %d = %d cm.", m, cm, m*100+cm),
		))
	}

	// measure-mass-kg-g2 (6)
	for i := 0; i < 6; i++ {
		w1, w2 := 3+i, 2+(i%3)
		qs = append(qs, numQ(2, "measure-mass-kg-g2", 2,
			fmt.Sprintf("A bag of rice weighs %d kg and a melon weighs %d kg. What is their combined mass in kg?", w1, w2),
			fmt.Sprintf("Sekarung beras bermassa %d kg dan sebutir melon bermassa %d kg. Berapa total massa keduanya dalam kg?", w1, w2),
			w1+w2,
			"Add both masses together.",
			"Jumlahkan kedua massa tersebut.",
			fmt.Sprintf("%d + %d = %d kg.", w1, w2, w1+w2),
			fmt.Sprintf("%d + %d = %d kg.", w1, w2, w1+w2),
		))
	}

	// measure-money-change (6)
	for i := 0; i < 6; i++ {
		paid := 50 + i*10
		cost := 23 + i*7
		qs = append(qs, numQ(2, "measure-money-change", 3,
			fmt.Sprintf("%s pays %d Astro Coins for a telescope charm costing %d Astro Coins. How much change should %s receive?", storyNames[i+5], paid, cost, storyNames[i+5]),
			fmt.Sprintf("%s membayar %d Koin Astro untuk aksesori teleskop seharga %d Koin Astro. Berapa kembalian yang diterima %s?", storyNames[i+5], paid, cost, storyNames[i+5]),
			paid-cost,
			"Change = money paid − item price.",
			"Kembalian = uang dibayar − harga barang.",
			fmt.Sprintf("%d - %d = %d Astro Coins.", paid, cost, paid-cost),
			fmt.Sprintf("%d - %d = %d Koin Astro.", paid, cost, paid-cost),
		))
	}

	// measure-volume-litres (6)
	for i := 0; i < 6; i++ {
		capL := 12 + i*3
		used := 4 + i
		qs = append(qs, numQ(2, "measure-volume-litres", 2,
			fmt.Sprintf("A water bucket holds %d litres. After watering plants, %d litres were used. How many litres remain?", capL, used),
			fmt.Sprintf("Ember air berisi %d liter. Setelah menyiram tanaman, %d liter terpakai. Berapa liter air yang tersisa?", capL, used),
			capL-used,
			"Subtract the litres used from the initial volume.",
			"Kurangi volume awal dengan air yang terpakai.",
			fmt.Sprintf("%d - %d = %d litres.", capL, used, capL-used),
			fmt.Sprintf("%d - %d = %d liter.", capL, used, capL-used),
		))
	}

	// wp-add-sub-two-step (6)
	for i := 0; i < 6; i++ {
		start := 45 + i*10
		add := 18 + i*5
		sub := 12 + i*3
		qs = append(qs, numQ(2, "wp-add-sub-two-step", 4,
			fmt.Sprintf("A bus carries %d passengers. At stop A, %d more board and %d get off. How many passengers are on the bus now?", start, add, sub),
			fmt.Sprintf("Sebuah bus membawa %d penumpang. Di halte A, %d penumpang naik dan %d turun. Berapa penumpang di dalam bus sekarang?", start, add, sub),
			start+add-sub,
			"First add those who board, then subtract those who get off.",
			"Tambahkan dulu penumpang yang naik, lalu kurangi yang turun.",
			fmt.Sprintf("%d + %d = %d; %d - %d = %d passengers.", start, add, start+add, start+add, sub, start+add-sub),
			fmt.Sprintf("%d + %d = %d; %d - %d = %d penumpang.", start, add, start+add, start+add, sub, start+add-sub),
		))
	}

	// data-pictograph-scaled (6)
	for i := 0; i < 6; i++ {
		scale := []int{2, 3, 4, 5, 2, 5}[i]
		icons := 3 + i
		qs = append(qs, numQ(2, "data-pictograph-scaled", 3,
			fmt.Sprintf("In a scaled picture graph, 1 star icon represents %d students. Grade 2 has %d star icons for Reading Club. How many students joined?", scale, icons),
			fmt.Sprintf("Pada piktogram berskala, 1 ikon bintang mewakili %d siswa. Kelas 2 memiliki %d ikon bintang untuk Klub Baca. Berapa siswa yang bergabung?", scale, icons),
			scale*icons,
			"Multiply the number of icons by the key value.",
			"Kalikan jumlah ikon dengan nilai skalanya.",
			fmt.Sprintf("%d × %d = %d students.", icons, scale, scale*icons),
			fmt.Sprintf("%d × %d = %d siswa.", icons, scale, scale*icons),
		))
	}

	pictoQ := func(q CuratedQuestion, rows []map[string]any, scale int, unit string) CuratedQuestion {
		q.Diagram = &mathengine.DiagramSpec{Type: "pictograph", Params: map[string]any{"rows": rows, "scale": scale, "unit": unit}}
		q.DiagramNote = summarizeDiagram(q.Diagram)
		return q
	}

	// data-pictograph-scaled-key (6) — decode one row from the symbol key.
	keyCases := []struct {
		scale, icons int
		unit, en, id string
		dayEN, dayID string
		diff         int
	}{
		{2, 4, "🐚", "shells", "kerang", "Monday", "Senin", 2},
		{3, 5, "★", "stars", "bintang", "Tuesday", "Selasa", 2},
		{4, 3, "💎", "gems", "permata", "Wednesday", "Rabu", 3},
		{5, 2, "🐚", "shells", "kerang", "Thursday", "Kamis", 2},
		{10, 6, "★", "stars", "bintang", "Friday", "Jumat", 3},
		{3, 4, "💎", "gems", "permata", "Monday", "Senin", 3},
	}
	for _, kc := range keyCases {
		ans := kc.scale * kc.icons
		q := numQ(2, "data-pictograph-scaled-key", kc.diff,
			fmt.Sprintf("The picture graph key shows that each %s symbol stands for %d %s. The %s row has %d %s symbols. How many %s does the %s row show?", kc.unit, kc.scale, kc.en, kc.dayEN, kc.icons, kc.unit, kc.en, kc.dayEN),
			fmt.Sprintf("Kunci grafik gambar menunjukkan bahwa setiap simbol %s mewakili %d %s. Baris %s memiliki %d simbol %s. Berapa %s yang ditunjukkan baris %s?", kc.unit, kc.scale, kc.id, kc.dayID, kc.icons, kc.unit, kc.id, kc.dayID),
			ans,
			"Multiply the number of symbols by the value of one symbol.",
			"Kalikan banyak simbol dengan nilai satu simbol.",
			fmt.Sprintf("%d × %d = %d %s.", kc.icons, kc.scale, ans, kc.en),
			fmt.Sprintf("%d × %d = %d %s.", kc.icons, kc.scale, ans, kc.id),
		)
		q = pictoQ(q, []map[string]any{{"label": kc.dayEN, "count": kc.icons}}, kc.scale, kc.unit)
		qs = append(qs, q)
	}

	// data-pictograph-scaled-compare (6) — compare two scaled rows.
	compareCases := []struct {
		scale, a, b    int
		unit, en, id   string
		dayAEN, dayAID string
		dayBEN, dayBID string
		diff           int
	}{
		{2, 4, 3, "🐚", "shells", "kerang", "Monday", "Senin", "Tuesday", "Selasa", 2},
		{3, 5, 2, "★", "stars", "bintang", "Monday", "Senin", "Tuesday", "Selasa", 3},
		{4, 6, 2, "💎", "gems", "permata", "Wednesday", "Rabu", "Thursday", "Kamis", 3},
		{5, 4, 1, "🐚", "shells", "kerang", "Friday", "Jumat", "Monday", "Senin", 4},
		{10, 5, 3, "★", "stars", "bintang", "Tuesday", "Selasa", "Wednesday", "Rabu", 4},
		{2, 6, 2, "💎", "gems", "permata", "Thursday", "Kamis", "Friday", "Jumat", 3},
	}
	for _, cc := range compareCases {
		diffIcons := cc.a - cc.b
		if diffIcons < 0 {
			diffIcons = -diffIcons
		}
		ans := diffIcons * cc.scale
		largerEN, largerID, smallerEN, smallerID := cc.dayAEN, cc.dayAID, cc.dayBEN, cc.dayBID
		if cc.b > cc.a {
			largerEN, largerID, smallerEN, smallerID = cc.dayBEN, cc.dayBID, cc.dayAEN, cc.dayAID
		}
		q := numQ(2, "data-pictograph-scaled-compare", cc.diff,
			fmt.Sprintf("Each %s symbol stands for %d %s. The %s row has %d %s symbols and the %s row has %d %s symbols. How many more %s are in the %s row than in the %s row?", cc.unit, cc.scale, cc.en, cc.dayAEN, cc.a, cc.unit, cc.dayBEN, cc.b, cc.unit, cc.en, largerEN, smallerEN),
			fmt.Sprintf("Setiap simbol %s mewakili %d %s. Baris %s memiliki %d simbol %s dan baris %s memiliki %d simbol %s. Berapa lebih banyak %s pada baris %s daripada baris %s?", cc.unit, cc.scale, cc.id, cc.dayAID, cc.a, cc.unit, cc.dayBID, cc.b, cc.unit, cc.id, largerID, smallerID),
			ans,
			"Subtract the smaller number of symbols from the larger number of symbols, then multiply by the value of one symbol.",
			"Kurangi banyak simbol yang lebih kecil dari yang lebih besar, lalu kalikan dengan nilai satu simbol.",
			fmt.Sprintf("(%d − %d) × %d = %d %s.", cc.a, cc.b, cc.scale, ans, cc.en),
			fmt.Sprintf("(%d − %d) × %d = %d %s.", cc.a, cc.b, cc.scale, ans, cc.id),
		)
		q = pictoQ(q, []map[string]any{
			{"label": cc.dayAEN, "count": cc.a},
			{"label": cc.dayBEN, "count": cc.b},
		}, cc.scale, cc.unit)
		qs = append(qs, q)
	}

	// data-pictograph-scaled-missing (6) — recover a missing symbol count.
	missingCases := []struct {
		scale, known, missing int
		unit, en, id          string
		dayAEN, dayAID        string
		dayBEN, dayBID        string
		diff                  int
	}{
		{2, 4, 3, "🐚", "shells", "kerang", "Monday", "Senin", "Tuesday", "Selasa", 2},
		{3, 5, 2, "★", "stars", "bintang", "Tuesday", "Selasa", "Wednesday", "Rabu", 3},
		{4, 3, 5, "💎", "gems", "permata", "Wednesday", "Rabu", "Thursday", "Kamis", 3},
		{5, 2, 4, "🐚", "shells", "kerang", "Thursday", "Kamis", "Friday", "Jumat", 3},
		{10, 6, 2, "★", "stars", "bintang", "Friday", "Jumat", "Monday", "Senin", 4},
		{3, 4, 5, "💎", "gems", "permata", "Monday", "Senin", "Tuesday", "Selasa", 4},
	}
	for _, mc := range missingCases {
		total := (mc.known + mc.missing) * mc.scale
		q := numQ(2, "data-pictograph-scaled-missing", mc.diff,
			fmt.Sprintf("The picture graph shows %d %s altogether. Each %s symbol stands for %d %s. The %s row has %d %s symbols. How many %s icons belong in the %s row?", total, mc.en, mc.unit, mc.scale, mc.en, mc.dayAEN, mc.known, mc.unit, mc.unit, mc.dayBEN),
			fmt.Sprintf("Grafik gambar menunjukkan %d %s seluruhnya. Setiap simbol %s mewakili %d %s. Baris %s memiliki %d simbol %s. Berapa ikon %s yang seharusnya ada di baris %s?", total, mc.id, mc.unit, mc.scale, mc.id, mc.dayAID, mc.known, mc.unit, mc.unit, mc.dayBID),
			mc.missing,
			fmt.Sprintf("Divide %d by %d to find the total symbols, then subtract the %d symbols in the %s row.", total, mc.scale, mc.known, mc.dayAEN),
			fmt.Sprintf("Bagi %d dengan %d untuk mencari total simbol, lalu kurangi %d simbol pada baris %s.", total, mc.scale, mc.known, mc.dayAID),
			fmt.Sprintf("%d ÷ %d = %d symbols; %d − %d = %d icons.", total, mc.scale, mc.known+mc.missing, mc.known+mc.missing, mc.known, mc.missing),
			fmt.Sprintf("%d ÷ %d = %d simbol; %d − %d = %d ikon.", total, mc.scale, mc.known+mc.missing, mc.known+mc.missing, mc.known, mc.missing),
		)
		q = pictoQ(q, []map[string]any{
			{"label": mc.dayAEN, "count": mc.known},
			{"label": mc.dayBEN, "count": 0, "missing": true},
		}, mc.scale, mc.unit)
		qs = append(qs, q)
	}

	// geo-3d-shapes-faces (8)
	solids := []struct {
		promptEN, promptID string
		ans                int
		noteEN, noteID     string
	}{
		{"How many flat faces does a cube have?", "Berapa banyak sisi datar yang dimiliki kubus?", 6, "A cube has 6 square flat faces.", "Kubus memiliki 6 sisi datar persegi."},
		{"How many flat faces does a cuboid (brick) have?", "Berapa banyak sisi datar yang dimiliki balok?", 6, "A cuboid has 6 rectangular flat faces.", "Balok memiliki 6 sisi datar persegi panjang."},
		{"How many flat circular faces does a cylinder have?", "Berapa banyak sisi datar berbentuk lingkaran pada tabung?", 2, "A cylinder has 1 top and 1 bottom circular face.", "Tabung memiliki 1 tutup atas dan 1 alas lingkaran."},
		{"How many flat circular faces does a cone have?", "Berapa banyak sisi datar berbentuk lingkaran pada kerucut?", 1, "A cone has 1 flat circular base.", "Kerucut memiliki 1 alas datar berbentuk lingkaran."},
		{"How many flat faces does a sphere (ball) have?", "Berapa banyak sisi datar pada bola?", 0, "A sphere is completely curved with 0 flat faces.", "Bola seluruhnya melengkung tanpa sisi datar."},
		{"How many corners (vertices) does a cube have?", "Berapa banyak titik sudut pada kubus?", 8, "A cube has 4 corners on top and 4 on the bottom.", "Kubus memiliki 4 titik sudut di atas dan 4 di bawah."},
		{"How many straight edges does a cuboid have?", "Berapa banyak rusuk lurus pada balok?", 12, "A cuboid has 4 top + 4 bottom + 4 vertical edges.", "Balok memiliki 4 rusuk atas + 4 bawah + 4 tegak."},
		{"How many triangular faces does a square pyramid have?", "Berapa banyak sisi segitiga pada limas segi empat?", 4, "Each of the 4 base edges holds 1 triangular face.", "Tiap dari 4 sisi alas memiliki 1 sisi tegak segitiga."},
	}
	for _, s := range solids {
		qs = append(qs, numQ(2, "geo-3d-shapes-faces", 2, s.promptEN, s.promptID, s.ans,
			"Picture holding the 3D solid and count carefully.", "Bayangkan memegang bangun ruang tersebut lalu hitung dengan teliti.",
			s.noteEN, s.noteID))
	}

	// hots-make-list-g2 (6)
	for i := 0; i < 6; i++ {
		shirts := 2 + (i % 3)
		shorts := 3 + (i % 2)
		qs = append(qs, numQ(2, "hots-make-list-g2", 3,
			fmt.Sprintf("%s packs %d different shirts and %d different pairs of shorts. By listing all outfits, how many combinations can %s wear?", storyNames[i+9], shirts, shorts, storyNames[i+9]),
			fmt.Sprintf("%s membawa %d baju berbeda dan %d celana berbeda. Dengan mendaftar semua pasangan, berapa kombinasi pakaian yang bisa dipakai %s?", storyNames[i+9], shirts, shorts, storyNames[i+9]),
			shirts*shorts,
			"Pair each shirt with every pair of shorts.",
			"Pasangkan setiap baju dengan semua pilihan celana.",
			fmt.Sprintf("%d × %d = %d outfits.", shirts, shorts, shirts*shorts),
			fmt.Sprintf("%d × %d = %d kombinasi pakaian.", shirts, shorts, shirts*shorts),
		))
	}

	return qs
}

func g3BarChartLabel(index int) string {
	return string(rune('A' + index))
}

func attachBarChart(q CuratedQuestion, orientation string, tickStep, tickCount int, values []int) CuratedQuestion {
	labels := []string{"A", "B", "C"}
	bars := make([]map[string]any, len(values))
	for i, v := range values {
		bars[i] = map[string]any{"label": labels[i], "value": v}
	}
	q.Diagram = &mathengine.DiagramSpec{
		Type: "bar_chart",
		Params: map[string]any{
			"orientation": orientation,
			"tickStep":    tickStep,
			"tickCount":   tickCount,
			"bars":        bars,
		},
	}
	q.DiagramNote = summarizeDiagram(q.Diagram)
	return q
}

func storiesG3() []CuratedQuestion {
	var qs []CuratedQuestion

	// hots-simplify-sum-g3 (6)
	for i := 0; i < 6; i++ {
		n := 6 + i*2 // even count 6..16
		sum := n * (n + 1) / 2
		qs = append(qs, numQ(3, "hots-simplify-sum-g3", 4,
			fmt.Sprintf("Simplify the problem by pairing first and last numbers: find 1 + 2 + 3 + ... + %d.", n),
			fmt.Sprintf("Sederhanakan dengan memasangkan bilangan awal dan akhir: hitung 1 + 2 + 3 + ... + %d.", n),
			sum,
			fmt.Sprintf("Each pair sums to %d, and there are %d pairs.", n+1, n/2),
			fmt.Sprintf("Setiap pasangan berjumlah %d, ada %d pasangan.", n+1, n/2),
			fmt.Sprintf("%d pairs × %d = %d.", n/2, n+1, sum),
			fmt.Sprintf("%d pasangan × %d = %d.", n/2, n+1, sum),
		))
	}

	// num-add-4digit (6)
	for i := 0; i < 6; i++ {
		a, b := 1245+i*317, 2138+i*189
		qs = append(qs, numQ(3, "num-add-4digit", 2,
			fmt.Sprintf("A city museum welcomed %d visitors on Saturday and %d on Sunday. How many visitors came over the weekend?", a, b),
			fmt.Sprintf("Museum kota menerima %d pengunjung hari Sabtu dan %d hari Minggu. Berapa total pengunjung akhir pekan?", a, b),
			a+b,
			"Line up digits by place value before adding.",
			"Sejajarkan angka sesuai nilai tempat sebelum menjumlahkan.",
			fmt.Sprintf("%d + %d = %d visitors.", a, b, a+b),
			fmt.Sprintf("%d + %d = %d pengunjung.", a, b, a+b),
		))
	}

	// num-place-value-10000 (6)
	for i := 0; i < 6; i++ {
		th, h, t, o := 2+i, 4+(i%5), 1+(i*2%8), 3+(i%6)
		qs = append(qs, numQ(3, "num-place-value-10000", 2,
			fmt.Sprintf("What number is formed by %d thousands, %d hundreds, %d tens, and %d ones?", th, h, t, o),
			fmt.Sprintf("Bilangan berapa yang terbentuk dari %d ribuan, %d ratusan, %d puluhan, dan %d satuan?", th, h, t, o),
			th*1000+h*100+t*10+o,
			"Write each place value digit in order from thousands to ones.",
			"Tulis angka berurutan dari ribuan hingga satuan.",
			fmt.Sprintf("%d + %d + %d + %d = %d.", th*1000, h*100, t*10, o, th*1000+h*100+t*10+o),
			fmt.Sprintf("%d + %d + %d + %d = %d.", th*1000, h*100, t*10, o, th*1000+h*100+t*10+o),
		))
	}

	// num-round-100 (6)
	for i := 0; i < 6; i++ {
		x := 342 + i*123
		r := ((x + 50) / 100) * 100
		qs = append(qs, numQ(3, "num-round-100", 2,
			fmt.Sprintf("A stadium seats %d fans. Round %d to the nearest hundred.", x, x),
			fmt.Sprintf("Stadion memuat %d penonton. Bulatkan %d ke ratusan terdekat.", x, x),
			r,
			"Check the tens digit: 5 or more rounds up.",
			"Lihat angka puluhan: 5 atau lebih dibulatkan ke atas.",
			fmt.Sprintf("%d rounded to the nearest 100 is %d.", x, r),
			fmt.Sprintf("%d dibulatkan ke ratusan terdekat menjadi %d.", x, r),
		))
	}

	// num-sub-4digit (6)
	for i := 0; i < 6; i++ {
		a, b := 5420+i*310, 1685+i*140
		qs = append(qs, numQ(3, "num-sub-4digit", 3,
			fmt.Sprintf("A warehouse stored %d notebooks. It shipped %d notebooks to schools. How many notebooks remain?", a, b),
			fmt.Sprintf("Gudang menyimpan %d buku tulis. Sebanyak %d buku dikirim ke sekolah. Berapa buku yang tersisa?", a, b),
			a-b,
			"Borrow from the next column on the left when needed.",
			"Pinjam dari nilai tempat di sebelah kiri bila diperlukan.",
			fmt.Sprintf("%d - %d = %d notebooks.", a, b, a-b),
			fmt.Sprintf("%d - %d = %d buku tulis.", a, b, a-b),
		))
	}

	// wp-sum-difference (6)
	for i := 0; i < 6; i++ {
		small := 25 + i*8
		diff := 12 + i*4
		big := small + diff
		sum := small + big
		qs = append(qs, numQ(3, "wp-sum-difference", 4,
			fmt.Sprintf("Two baskets hold %d oranges altogether. The larger basket has %d more oranges than the smaller one. How many oranges are in the larger basket?", sum, diff),
			fmt.Sprintf("Dua keranjang berisi %d jeruk seluruhnya. Keranjang besar berisi %d jeruk lebih banyak dari keranjang kecil. Berapa jeruk di keranjang besar?", sum, diff),
			big,
			"Add the sum and the difference, then divide by 2.",
			"Jumlahkan total dan selisihnya, lalu bagi 2.",
			fmt.Sprintf("(%d + %d) ÷ 2 = %d oranges.", sum, diff, big),
			fmt.Sprintf("(%d + %d) ÷ 2 = %d jeruk.", sum, diff, big),
		))
	}

	// num-div-3x1 (6)
	for i := 0; i < 6; i++ {
		d := 3 + (i % 5)
		q := 42 + i*9
		qs = append(qs, numQ(3, "num-div-3x1", 3,
			fmt.Sprintf("%d pencils are shared equally among %d classrooms. How many pencils does each classroom get?", d*q, d),
			fmt.Sprintf("%d pensil dibagikan sama rata ke %d kelas. Berapa pensil yang diterima tiap kelas?", d*q, d),
			q,
			"Divide hundreds, tens, and ones using long division.",
			"Bagi menggunakan pembagian bersusun dari ratusan ke satuan.",
			fmt.Sprintf("%d ÷ %d = %d pencils.", d*q, d, q),
			fmt.Sprintf("%d ÷ %d = %d pensil.", d*q, d, q),
		))
	}

	// num-div-remainder (6)
	for i := 0; i < 6; i++ {
		d := 4 + (i % 5)
		q := 7 + i
		rem := 1 + (i % (d - 1))
		total := d*q + rem
		qs = append(qs, numQ(3, "num-div-remainder", 3,
			fmt.Sprintf("%d star cards are placed equally into %d envelopes. How many cards are left over?", total, d),
			fmt.Sprintf("%d kartu bintang dimasukkan sama rata ke dalam %d amplop. Berapa kartu yang tersisa?", total, d),
			rem,
			"Find the largest multiple of the divisor that does not exceed the total.",
			"Cari kelipatan pembagi terbesar yang tidak melebihi total.",
			fmt.Sprintf("%d = %d × %d + %d, remainder %d.", total, d, q, rem, rem),
			fmt.Sprintf("%d = %d × %d + %d, sisa %d.", total, d, q, rem, rem),
		))
	}

	// num-identify-multiples (6)
	for i := 0; i < 6; i++ {
		base := 4 + i
		good := base * (5 + i)
		qs = append(qs, mcqQ(3, "num-identify-multiples", 3,
			fmt.Sprintf("Which number below is a multiple of %d?", base),
			fmt.Sprintf("Bilangan manakah di bawah ini yang merupakan kelipatan %d?", base),
			[]CuratedOption{
				opt("A", strconv.Itoa(good+1), strconv.Itoa(good+1)),
				opt("B", strconv.Itoa(good), strconv.Itoa(good)),
				opt("C", strconv.Itoa(good-1), strconv.Itoa(good-1)),
				opt("D", strconv.Itoa(good+2), strconv.Itoa(good+2)),
			}, "B",
			fmt.Sprintf("A multiple of %d divides cleanly by %d with remainder 0.", base, base),
			fmt.Sprintf("Kelipatan %d habis dibagi %d tanpa sisa.", base, base),
			fmt.Sprintf("%d = %d × %d.", good, base, 5+i),
			fmt.Sprintf("%d = %d × %d.", good, base, 5+i),
		))
	}

	// num-mul-3x1 (6)
	for i := 0; i < 6; i++ {
		a, b := 124+i*31, 3+(i%5)
		qs = append(qs, numQ(3, "num-mul-3x1", 3,
			fmt.Sprintf("One carton holds %d solar bulbs. How many bulbs are in %d cartons?", a, b),
			fmt.Sprintf("Satu kardus berisi %d lampu surya. Berapa lampu dalam %d kardus?", a, b),
			a*b,
			"Multiply hundreds, tens, and ones separately then add.",
			"Kalikan ratusan, puluhan, dan satuan lalu jumlahkan.",
			fmt.Sprintf("%d × %d = %d bulbs.", a, b, a*b),
			fmt.Sprintf("%d × %d = %d lampu.", a, b, a*b),
		))
	}

	// num-mul-6-7-8-9 (6)
	for i := 0; i < 6; i++ {
		a := 6 + (i % 4)
		b := 4 + i
		qs = append(qs, numQ(3, "num-mul-6-7-8-9", 2,
			fmt.Sprintf("A garden has %d rows with %d sunflower plants in each row. How many plants are there?", a, b),
			fmt.Sprintf("Sebuah taman memiliki %d baris dengan %d bunga matahari di tiap baris. Berapa total bunganya?", a, b),
			a*b,
			"Multiply rows by plants per row.",
			"Kalikan jumlah baris dengan tanaman per baris.",
			fmt.Sprintf("%d × %d = %d plants.", a, b, a*b),
			fmt.Sprintf("%d × %d = %d bunga.", a, b, a*b),
		))
	}

	// wp-two-step-mul-div (6)
	for i := 0; i < 6; i++ {
		boxes := 4 + i
		perBox := 6 + (i % 3)
		kids := 3
		if (boxes*perBox)%kids != 0 {
			perBox = 6
		}
		total := boxes * perBox
		qs = append(qs, numQ(3, "wp-two-step-mul-div", 3,
			fmt.Sprintf("%s buys %d boxes of %d markers and shares all markers equally among %d groups. How many markers does each group get?", storyNames[i+1], boxes, perBox, kids),
			fmt.Sprintf("%s membeli %d kotak berisi %d spidol lalu membaginya sama rata ke %d kelompok. Berapa spidol tiap kelompok?", storyNames[i+1], boxes, perBox, kids),
			total/kids,
			"Multiply to find total markers first, then divide by the number of groups.",
			"Kalikan untuk mencari total spidol dulu, lalu bagi dengan banyak kelompok.",
			fmt.Sprintf("%d × %d = %d; %d ÷ %d = %d markers.", boxes, perBox, total, total, kids, total/kids),
			fmt.Sprintf("%d × %d = %d; %d ÷ %d = %d spidol.", boxes, perBox, total, total, kids, total/kids),
		))
	}

	// frac-add-like (6)
	for i := 0; i < 6; i++ {
		den := []int{4, 6, 8, 10, 12, 14}[i]
		num := 1 + 4
		g := gcdInt(num, den)
		qs = append(qs, fracQ(3, "frac-add-like", 3,
			fmt.Sprintf("Add 1/%d + 2/%d and write the answer in simplest form.", den, den/2),
			fmt.Sprintf("Jumlahkan 1/%d + 2/%d dan tulis hasilnya dalam bentuk paling sederhana.", den, den/2),
			num, den,
			fmt.Sprintf("Convert 2/%d to an equivalent fraction over %d.", den/2, den),
			fmt.Sprintf("Ubah 2/%d menjadi pecahan senilai berpenyebut %d.", den/2, den),
			fmt.Sprintf("1/%d + 4/%d = %d/%d (simplest form: %d/%d).", den, den, num, den, num/g, den/g),
			fmt.Sprintf("1/%d + 4/%d = %d/%d (bentuk paling sederhana: %d/%d).", den, den, num, den, num/g, den/g),
		))
	}

	// frac-compare-unlike (8)
	cmpPairs := [][4]int{{2, 3, 1, 2}, {3, 4, 2, 3}, {3, 5, 1, 2}, {5, 6, 3, 4}, {2, 5, 1, 3}, {4, 7, 1, 2}, {5, 8, 1, 2}, {7, 10, 2, 3}}
	for i, p := range cmpPairs {
		n1, d1, n2, d2 := p[0], p[1], p[2], p[3]
		ans := "A"
		if n2*d1 > n1*d2 {
			ans = "B"
		}
		qs = append(qs, mcqQ(3, "frac-compare-unlike", 3,
			fmt.Sprintf("Compare set %d: Which fraction is greater, %d/%d or %d/%d?", i+1, n1, d1, n2, d2),
			fmt.Sprintf("Bandingkan set %d: Pecahan manakah yang lebih besar, %d/%d atau %d/%d?", i+1, n1, d1, n2, d2),
			[]CuratedOption{
				opt("A", fmt.Sprintf("%d/%d", n1, d1), fmt.Sprintf("%d/%d", n1, d1)),
				opt("B", fmt.Sprintf("%d/%d", n2, d2), fmt.Sprintf("%d/%d", n2, d2)),
			}, ans,
			"Find a common denominator or cross-multiply.",
			"Samakan penyebut atau lakukan perkalian silang.",
			fmt.Sprintf("%d×%d=%d vs %d×%d=%d.", n1, d2, n1*d2, n2, d1, n2*d1),
			fmt.Sprintf("%d×%d=%d dibanding %d×%d=%d.", n1, d2, n1*d2, n2, d1, n2*d1),
		))
	}

	// frac-simplify (6)
	simPairs := [][2]int{{4, 8}, {6, 9}, {8, 12}, {6, 10}, {9, 15}, {10, 12}}
	for _, p := range simPairs {
		g := gcdInt(p[0], p[1])
		qs = append(qs, fracQ(3, "frac-simplify", 3,
			fmt.Sprintf("Simplify the fraction %d/%d to its lowest terms.", p[0], p[1]),
			fmt.Sprintf("Sederhanakan pecahan %d/%d ke bentuk paling sederhana.", p[0], p[1]),
			p[0], p[1],
			fmt.Sprintf("Divide numerator and denominator by %d.", g),
			fmt.Sprintf("Bagi pembilang dan penyebut dengan %d.", g),
			fmt.Sprintf("%d/%d ÷ %d/%d = %d/%d.", p[0], p[1], g, g, p[0]/g, p[1]/g),
			fmt.Sprintf("%d/%d ÷ %d/%d = %d/%d.", p[0], p[1], g, g, p[0]/g, p[1]/g),
		))
	}

	// frac-sub-related (6)
	for i := 0; i < 6; i++ {
		dSmall := 3 + i
		dBig := dSmall * 2
		qs = append(qs, fracQ(3, "frac-sub-related", 3,
			fmt.Sprintf("Find %d/%d - 1/%d in simplest form.", dSmall-1, dSmall, dBig),
			fmt.Sprintf("Hitung %d/%d - 1/%d dalam bentuk paling sederhana.", dSmall-1, dSmall, dBig),
			2*(dSmall-1)-1, dBig,
			fmt.Sprintf("Rename %d/%d over denominator %d first.", dSmall-1, dSmall, dBig),
			fmt.Sprintf("Ubah %d/%d ke penyebut %d terlebih dahulu.", dSmall-1, dSmall, dBig),
			fmt.Sprintf("%d/%d - 1/%d = %d/%d.", 2*(dSmall-1), dBig, dBig, 2*(dSmall-1)-1, dBig),
			fmt.Sprintf("%d/%d - 1/%d = %d/%d.", 2*(dSmall-1), dBig, dBig, 2*(dSmall-1)-1, dBig),
		))
	}

	// measure-elapsed-hours (6)
	for i := 0; i < 6; i++ {
		h1 := 8 + i
		durH := 2 + (i % 3)
		qs = append(qs, numQ(3, "measure-elapsed-hours", 3,
			fmt.Sprintf("A science fair runs from %02d:00 to %02d:00. How many hours long is the fair?", h1, h1+durH),
			fmt.Sprintf("Pameran sains berlangsung pukul %02d.00 sampai %02d.00. Berapa jam durasi pameran?", h1, h1+durH),
			durH,
			"Subtract the starting hour from the ending hour.",
			"Kurangi jam selesai dengan jam mulai.",
			fmt.Sprintf("%02d:00 - %02d:00 = %d hours.", h1+durH, h1, durH),
			fmt.Sprintf("%02d.00 - %02d.00 = %d jam.", h1+durH, h1, durH),
		))
	}

	// measure-km-m (6)
	for i := 0; i < 6; i++ {
		km, m := 1+i, 125+i*100
		qs = append(qs, numQ(3, "measure-km-m", 2,
			fmt.Sprintf("A cycling trail measures %d km %d m. How many meters long is the trail?", km, m),
			fmt.Sprintf("Jalur sepeda sepanjang %d km %d m. Berapa meter panjang jalur tersebut?", km, m),
			km*1000+m,
			"1 km = 1,000 m.",
			"1 km = 1.000 m.",
			fmt.Sprintf("%d × 1000 + %d = %d m.", km, m, km*1000+m),
			fmt.Sprintf("%d × 1000 + %d = %d m.", km, m, km*1000+m),
		))
	}

	// measure-l-ml (6)
	for i := 0; i < 6; i++ {
		l, ml := 2+i, 250+(i%3)*200
		qs = append(qs, numQ(3, "measure-l-ml", 2,
			fmt.Sprintf("A dispenser contains %d L %d mL of water. Convert this volume into mL.", l, ml),
			fmt.Sprintf("Dispenser berisi %d L %d mL air. Ubah volume tersebut menjadi mL.", l, ml),
			l*1000+ml,
			"1 L = 1,000 mL.",
			"1 L = 1.000 mL.",
			fmt.Sprintf("%d × 1000 + %d = %d mL.", l, ml, l*1000+ml),
			fmt.Sprintf("%d × 1000 + %d = %d mL.", l, ml, l*1000+ml),
		))
	}

	// measure-mass-kg-g (6)
	for i := 0; i < 6; i++ {
		kg, g := 1+i, 300+i*100
		qs = append(qs, numQ(3, "measure-mass-kg-g", 3,
			fmt.Sprintf("A parcel weighs %d kg %d g. Write its mass in grams.", kg, g),
			fmt.Sprintf("Sebuah paket bermassa %d kg %d g. Tulis massanya dalam gram.", kg, g),
			kg*1000+g,
			"1 kg = 1,000 g.",
			"1 kg = 1.000 g.",
			fmt.Sprintf("%d × 1000 + %d = %d g.", kg, g, kg*1000+g),
			fmt.Sprintf("%d × 1000 + %d = %d g.", kg, g, kg*1000+g),
		))
	}

	// measure-money-total-g3 (6)
	for i := 0; i < 6; i++ {
		a := 12000 + i*2500
		b := 8500 + i*1500
		qs = append(qs, numQ(3, "measure-money-total-g3", 2,
			fmt.Sprintf("%s buys a ruler for Rp %d and a notebook for Rp %d. What is the total cost in Rupiah?", storyNames[i+4], a, b),
			fmt.Sprintf("%s membeli penggaris seharga Rp %d dan buku catatan Rp %d. Berapa total biayanya dalam Rupiah?", storyNames[i+4], a, b),
			a+b,
			"Add both prices carefully.",
			"Jumlahkan kedua harga dengan teliti.",
			fmt.Sprintf("Rp %d + Rp %d = Rp %d.", a, b, a+b),
			fmt.Sprintf("Rp %d + Rp %d = Rp %d.", a, b, a+b),
		))
	}

	// geo-area-perimeter-rect (6)
	for i := 0; i < 6; i++ {
		l, w := 8+i, 4+(i%4)
		qs = append(qs, numQ(3, "geo-area-perimeter-rect", 3,
			fmt.Sprintf("A rectangular solar panel measures %d m by %d m. What is its area in m²?", l, w),
			fmt.Sprintf("Sebuah panel surya berbentuk persegi panjang berukuran %d m × %d m. Berapa luasnya dalam m²?", l, w),
			l*w,
			"Area of a rectangle = length × width.",
			"Luas persegi panjang = panjang × lebar.",
			fmt.Sprintf("%d × %d = %d m².", l, w, l*w),
			fmt.Sprintf("%d × %d = %d m².", l, w, l*w),
		))
	}

	// geo-area-square (6)
	for i := 0; i < 6; i++ {
		s := 5 + i
		qs = append(qs, numQ(3, "geo-area-square", 2,
			fmt.Sprintf("A square tile has sides of %d cm. Find its area in cm².", s),
			fmt.Sprintf("Sebuah ubin persegi memiliki sisi %d cm. Hitung luasnya dalam cm².", s),
			s*s,
			"Area of a square = side × side.",
			"Luas persegi = sisi × sisi.",
			fmt.Sprintf("%d × %d = %d cm².", s, s, s*s),
			fmt.Sprintf("%d × %d = %d cm².", s, s, s*s),
		))
	}

	// geo-perimeter-from-area (6)
	for i := 0; i < 6; i++ {
		l, w := 9+i, 4+(i%4)
		area := l * w
		perim := 2 * (l + w)
		qs = append(qs, numQ(3, "geo-perimeter-from-area", 4,
			fmt.Sprintf("A rectangle has area %d cm² and length %d cm. What is its perimeter in cm?", area, l),
			fmt.Sprintf("Sebuah persegi panjang memiliki luas %d cm² dan panjang %d cm. Berapa kelilingnya dalam cm?", area, l),
			perim,
			"Find width = area ÷ length first, then calculate 2 × (length + width).",
			"Cari lebar = luas ÷ panjang dulu, lalu hitung 2 × (panjang + lebar).",
			fmt.Sprintf("Width = %d ÷ %d = %d cm. Perimeter = 2 × (%d + %d) = %d cm.", area, l, w, l, w, perim),
			fmt.Sprintf("Lebar = %d ÷ %d = %d cm. Keliling = 2 × (%d + %d) = %d cm.", area, l, w, l, w, perim),
		))
	}

	// hots-fence-posts-g3 (6)
	for i := 0; i < 6; i++ {
		posts := 5 + i
		gap := 3 + (i % 4)
		qs = append(qs, numQ(3, "hots-fence-posts-g3", 4,
			fmt.Sprintf("%d lamp posts are placed in a straight row with %d m between every two neighbors. What is the distance from the 1st post to the last post in meters?", posts, gap),
			fmt.Sprintf("%d tiang lampu dipasang dalam satu baris lurus dengan jarak %d m antar tiang berdekatan. Berapa jarak dari tiang pertama ke tiang terakhir dalam meter?", posts, gap),
			(posts-1)*gap,
			"Number of intervals = number of posts − 1.",
			"Jumlah jarak antar tiang = banyak tiang − 1.",
			fmt.Sprintf("%d posts make %d intervals. %d × %d = %d m.", posts, posts-1, posts-1, gap, (posts-1)*gap),
			fmt.Sprintf("%d tiang membentuk %d selang. %d × %d = %d m.", posts, posts-1, posts-1, gap, (posts-1)*gap),
		))
	}

	// data-bar-chart-horizontal (5) — read a horizontal scale, including a zero bar.
	horizontalCases := []struct {
		diff      int
		step      int
		tickCount int
		values    []int
		target    int
		unitEN    string
		unitID    string
		suffixEN  string
		suffixID  string
		notes     string
		heuristic string
	}{
		{1, 2, 5, []int{4, 8, 6}, 1, "books", "buku", "books", "buku", "", ""},
		{2, 2, 6, []int{12, 4, 10}, 0, "shells", "kerang", "shells", "kerang", "", ""},
		{3, 5, 5, []int{15, 25, 10}, 1, "crystals", "kristal", "crystals", "kristal", "", ""},
		{4, 2, 5, []int{6, 10, 0}, 2, "badges", "lencana", "badges", "lencana", "Subketerampilan — membaca batang bernilai nol pada skala horizontal", ""},
		{5, 5, 7, []int{10, 30, 35}, 2, "paper rockets", "roket kertas", "rockets", "roket", "Tantangan HOTS — membaca batang terjauh pada skala horizontal besar", "DRAW_DIAGRAMS"},
	}
	for _, hc := range horizontalCases {
		targetLabel := g3BarChartLabel(hc.target)
		ans := hc.values[hc.target]
		q := numQ(3, "data-bar-chart-horizontal", hc.diff,
			fmt.Sprintf("The horizontal bar graph counts %s in steps of %d %s per tick. How many %s does bar %s show?", hc.unitEN, hc.step, hc.unitEN, hc.unitEN, targetLabel),
			fmt.Sprintf("Diagram batang horizontal menghitung %s dengan skala %d %s per garis. Berapa %s yang ditunjukkan batang %s?", hc.unitID, hc.step, hc.unitID, hc.unitID, targetLabel),
			ans,
			fmt.Sprintf("Start at 0 on the horizontal axis and count tick marks up to the end of bar %s, then multiply by %d.", targetLabel, hc.step),
			fmt.Sprintf("Mulai dari 0 pada sumbu horizontal dan hitung garis sampai ujung batang %s, lalu kalikan dengan %d.", targetLabel, hc.step),
			fmt.Sprintf("Bar %s ends at tick %d on a scale of %d: %d × %d = %d %s.", targetLabel, ans/hc.step, hc.step, ans/hc.step, hc.step, ans, hc.unitEN),
			fmt.Sprintf("Batang %s berakhir pada garis %d dengan skala %d: %d × %d = %d %s.", targetLabel, ans/hc.step, hc.step, ans/hc.step, hc.step, ans, hc.unitID),
		)
		q = attachBarChart(q, "horizontal", hc.step, hc.tickCount, hc.values)
		q.QaNotes = hc.notes
		q.HeuristicCode = hc.heuristic
		qs = append(qs, q)
	}

	// data-bar-chart-compare (5) — compare two bars, including ties and a zero bar.
	compareCases := []struct {
		diff      int
		step      int
		tickCount int
		values    []int
		orient    string
		unitEN    string
		unitID    string
		suffixEN  string
		suffixID  string
		notes     string
		heuristic string
	}{
		{1, 2, 5, []int{8, 6}, "vertical", "books", "buku", "books", "buku", "", ""},
		{2, 2, 6, []int{12, 8}, "vertical", "shells", "kerang", "shells", "kerang", "", ""},
		{3, 5, 6, []int{25, 10}, "horizontal", "crystals", "kristal", "crystals", "kristal", "", ""},
		{4, 2, 5, []int{6, 6}, "vertical", "badges", "lencana", "badges", "lencana", "Subketerampilan — dua batang sama tinggi memberi selisih nol", ""},
		{5, 5, 4, []int{20, 0}, "horizontal", "paper rockets", "roket kertas", "rockets", "roket", "Tantangan HOTS — bandingkan batang pertama dengan batang nol", "DRAW_DIAGRAMS"},
	}
	for _, cc := range compareCases {
		larger, smaller := cc.values[0], cc.values[1]
		if smaller > larger {
			larger, smaller = smaller, larger
		}
		ans := larger - smaller
		orientEN, orientID := "vertical", "vertikal"
		if cc.orient == "horizontal" {
			orientEN, orientID = "horizontal", "mendatar"
		}
		q := numQ(3, "data-bar-chart-compare", cc.diff,
			fmt.Sprintf("The %s bar graph uses a scale of %d %s per tick. What is the difference between the values of bar A and bar B?", orientEN, cc.step, cc.unitEN),
			fmt.Sprintf("Diagram batang %s menggunakan skala %d %s per garis. Berapa selisih nilai batang A dan batang B?", orientID, cc.step, cc.unitID),
			ans,
			"Read both bars on the numbered scale, then subtract the smaller value from the larger value.",
			"Baca kedua batang pada skala bernomor, lalu kurangi nilai yang lebih kecil dari yang lebih besar.",
			fmt.Sprintf("Bar A = %d and bar B = %d: %d − %d = %d %s.", cc.values[0], cc.values[1], larger, smaller, ans, cc.unitEN),
			fmt.Sprintf("Batang A = %d dan batang B = %d: %d − %d = %d %s.", cc.values[0], cc.values[1], larger, smaller, ans, cc.unitID),
		)
		q = attachBarChart(q, cc.orient, cc.step, cc.tickCount, cc.values)
		q.QaNotes = cc.notes
		q.HeuristicCode = cc.heuristic
		qs = append(qs, q)
	}

	// data-bar-chart-story (5) — combine categories, subtract what leaves, including a zero bar.
	storyCases := []struct {
		diff      int
		step      int
		tickCount int
		values    []int
		leave     int
		orient    string
		unitEN    string
		unitID    string
		suffixEN  string
		suffixID  string
		notes     string
		heuristic string
	}{
		{1, 2, 4, []int{4, 2, 2}, 3, "vertical", "books", "buku", "books", "buku", "", ""},
		{2, 2, 5, []int{6, 4, 2}, 3, "vertical", "shells", "kerang", "shells", "kerang", "", ""},
		{3, 2, 5, []int{8, 6, 4}, 4, "vertical", "crystals", "kristal", "crystals", "kristal", "", ""},
		{4, 2, 5, []int{8, 8, 4}, 5, "vertical", "badges", "lencana", "badges", "lencana", "Subketerampilan — gabungkan dua batang sama tinggi lalu kurangi yang keluar", ""},
		{5, 5, 5, []int{15, 10, 0}, 7, "horizontal", "paper rockets", "roket kertas", "rockets", "roket", "Tantangan HOTS — gabungkan tiga batang termasuk batang nol lalu kurangi", "ACT_IT_OUT"},
	}
	for _, sc := range storyCases {
		total := sc.values[0] + sc.values[1] + sc.values[2]
		remaining := total - sc.leave
		orientEN, orientID := "vertical", "vertikal"
		if sc.orient == "horizontal" {
			orientEN, orientID = "horizontal", "mendatar"
		}
		q := numQ(3, "data-bar-chart-story", sc.diff,
			fmt.Sprintf("The %s bar graph shows %s collected by teams A, B and C. The teams combine all the %s, then give %d %s away. How many %s remain?", orientEN, sc.unitEN, sc.unitEN, sc.leave, sc.unitEN, sc.unitEN),
			fmt.Sprintf("Diagram batang %s menunjukkan %s yang dikumpulkan regu A, B, dan C. Semua %s digabung, lalu %d %s diberikan. Berapa %s yang tersisa?", orientID, sc.unitID, sc.unitID, sc.leave, sc.unitID, sc.unitID),
			remaining,
			fmt.Sprintf("Add the values of all three bars first, then subtract the %d %s that are given away.", sc.leave, sc.unitEN),
			fmt.Sprintf("Jumlahkan nilai ketiga batang terlebih dahulu, lalu kurangi %d %s yang diberikan.", sc.leave, sc.unitID),
			fmt.Sprintf("%d + %d + %d = %d; %d − %d = %d %s.", sc.values[0], sc.values[1], sc.values[2], total, total, sc.leave, remaining, sc.unitEN),
			fmt.Sprintf("%d + %d + %d = %d; %d − %d = %d %s.", sc.values[0], sc.values[1], sc.values[2], total, total, sc.leave, remaining, sc.unitID),
		)
		q = attachBarChart(q, sc.orient, sc.step, sc.tickCount, sc.values)
		q.QaNotes = sc.notes
		q.HeuristicCode = sc.heuristic
		qs = append(qs, q)
	}

	// data-bar-chart-read (8)
	for i := 0; i < 8; i++ {
		c1, c2, c3 := 10+i*4, 15+i*3, 8+i*5
		qs = append(qs, numQ(3, "data-bar-chart-read", 2,
			fmt.Sprintf("Bar graph summary (Set %d) — books read: Room A = %d, Room B = %d, Room C = %d. How many books did all three rooms read altogether?", i+1, c1, c2, c3),
			fmt.Sprintf("Ringkasan diagram batang (Set %d) — buku dibaca: Kelas A = %d, Kelas B = %d, Kelas C = %d. Berapa total buku yang dibaca ketiga kelas?", i+1, c1, c2, c3),
			c1+c2+c3,
			"Add the values of all three bars.",
			"Jumlahkan nilai ketiga batang.",
			fmt.Sprintf("%d + %d + %d = %d books.", c1, c2, c3, c1+c2+c3),
			fmt.Sprintf("%d + %d + %d = %d buku.", c1, c2, c3, c1+c2+c3),
		))
	}

	// geo-angle-types (8)
	degs := []int{35, 90, 125, 62, 148, 89, 91, 175}
	for _, deg := range degs {
		ans := "A"
		nameEN, nameID := "acute", "lancip"
		if deg == 90 {
			ans = "B"
			nameEN, nameID = "right", "siku-siku"
		} else if deg > 90 {
			ans = "C"
			nameEN, nameID = "obtuse", "tumpul"
		}
		qs = append(qs, mcqQ(3, "geo-angle-types", 2,
			fmt.Sprintf("An angle measures %d°. What type of angle is it?", deg),
			fmt.Sprintf("Sebuah sudut berukuran %d°. Jenis sudut apakah itu?", deg),
			[]CuratedOption{
				opt("A", "Acute (< 90°)", "Lancip (< 90°)"),
				opt("B", "Right (= 90°)", "Siku-siku (= 90°)"),
				opt("C", "Obtuse (> 90° and < 180°)", "Tumpul (> 90° dan < 180°)"),
			}, ans,
			"Compare the angle size to 90°.",
			"Bandingkan besar sudut dengan 90°.",
			fmt.Sprintf("%d° is a %s angle.", deg, nameEN),
			fmt.Sprintf("%d° adalah sudut %s.", deg, nameID),
		))
	}

	// geo-parallel-perp (8)
	lineCases := []struct {
		en, id, ans string
	}{
		{"Two straight train tracks stay the exact same distance apart and never meet.", "Dua rel kereta lurus selalu berjarak sama dan tidak pernah bertemu.", "A"},
		{"The corner of a notebook forms a 90° square angle where two edges meet.", "Sudut buku catatan membentuk sudut siku-siku 90° saat dua tepinya bertemu.", "B"},
		{"Opposite sides of a rectangular window stay evenly spaced and never cross.", "Sisi berhadapan jendela persegi panjang sejajar dan tidak pernah berpotongan.", "A"},
		{"A flagpole meets the flat horizontal ground at a right angle (90°).", "Tiang bendera berdiri membentuk sudut siku-siku (90°) dengan tanah datar.", "B"},
		{"Two rungs on a wooden ladder run side by side without touching.", "Dua anak tangga kayu berada berdampingan tanpa saling bersentuhan.", "A"},
		{"A plus sign (+) is drawn with two lines crossing at 90°.", "Tanda tambah (+) digambar dari dua garis yang berpotongan pada sudut 90°.", "B"},
		{"The left and right margins of a ruled page never intersect.", "Garis tepi kiri dan kanan buku tulis tidak pernah berpotongan.", "A"},
		{"The letter T shows a horizontal bar meeting a vertical stem at 90°.", "Huruf T menunjukkan garis mendatar bertemu garis tegak pada sudut 90°.", "B"},
	}
	for _, lc := range lineCases {
		qs = append(qs, mcqQ(3, "geo-parallel-perp", 2,
			lc.en+" What kind of lines are they?",
			lc.id+" Termasuk pasangan garis apakah itu?",
			[]CuratedOption{
				opt("A", "Parallel lines", "Garis sejajar"),
				opt("B", "Perpendicular lines", "Garis tegak lurus"),
			}, lc.ans,
			"Parallel never meet; perpendicular meet at 90°.",
			"Sejajar tidak pernah bertemu; tegak lurus bertemu membentuk 90°.",
			"Classify using the 90° intersection test.",
			"Tentukan berdasarkan ada tidaknya perpotongan sudut 90°.",
		))
	}

	return qs
}

func storiesG4() []CuratedQuestion {
	var qs []CuratedQuestion

	// num-count-factors (6)
	nums := []int{12, 16, 18, 20, 24, 30}
	counts := []int{6, 5, 6, 6, 8, 8}
	for i, n := range nums {
		qs = append(qs, numQ(4, "num-count-factors", 3,
			fmt.Sprintf("How many positive factors does %d have in total?", n),
			fmt.Sprintf("Berapa banyak faktor positif yang dimiliki bilangan %d seluruhnya?", n),
			counts[i],
			"List all factor pairs cleanly without repeating.",
			"Daftar semua pasangan faktor tanpa mengulang.",
			fmt.Sprintf("%d has %d positive factors.", n, counts[i]),
			fmt.Sprintf("%d memiliki %d faktor positif.", n, counts[i]),
		))
	}

	// num-factors-multiples (6)
	fmPairs := [][3]int{{12, 18, 6}, {8, 12, 4}, {15, 20, 5}, {14, 21, 7}, {16, 24, 8}, {18, 27, 9}}
	for _, p := range fmPairs {
		qs = append(qs, numQ(4, "num-factors-multiples", 3,
			fmt.Sprintf("Find the greatest common factor (GCF) of %d and %d.", p[0], p[1]),
			fmt.Sprintf("Tentukan faktor persekutuan terbesar (FPB) dari %d dan %d.", p[0], p[1]),
			p[2],
			"Find the largest number that divides both evenly.",
			"Cari bilangan terbesar yang membagi habis keduanya.",
			fmt.Sprintf("GCF(%d, %d) = %d.", p[0], p[1], p[2]),
			fmt.Sprintf("FPB(%d, %d) = %d.", p[0], p[1], p[2]),
		))
	}

	// num-place-value-100k (6)
	for i := 0; i < 6; i++ {
		d := 3 + i
		val := d * 10000
		num := val + 4251 + i*111
		qs = append(qs, numQ(4, "num-place-value-100k", 2,
			fmt.Sprintf("In the number %d, what is the value of the digit %d in the ten-thousands place?", num, d),
			fmt.Sprintf("Pada bilangan %d, berapa nilai angka %d di tempat puluh ribuan?", num, d),
			val,
			"Multiply the digit by 10,000.",
			"Kalikan angka tersebut dengan 10.000.",
			fmt.Sprintf("%d × 10,000 = %d.", d, val),
			fmt.Sprintf("%d × 10.000 = %d.", d, val),
		))
	}

	// num-prime-numbers (8)
	primeChoices := []struct {
		a, b, c, d int
		ans        string
		pVal       int
	}{
		{15, 17, 21, 27, "B", 17},
		{19, 20, 22, 25, "A", 19},
		{24, 26, 29, 33, "C", 29},
		{28, 30, 32, 31, "D", 31},
		{37, 39, 40, 42, "A", 37},
		{34, 41, 44, 45, "B", 41},
		{46, 48, 43, 49, "C", 43},
		{51, 52, 54, 47, "D", 47},
	}
	for _, pc := range primeChoices {
		qs = append(qs, mcqQ(4, "num-prime-numbers", 3,
			fmt.Sprintf("Which number among these four is a prime number?"),
			fmt.Sprintf("Manakah dari keempat bilangan berikut yang merupakan bilangan prima?"),
			[]CuratedOption{
				opt("A", strconv.Itoa(pc.a), strconv.Itoa(pc.a)),
				opt("B", strconv.Itoa(pc.b), strconv.Itoa(pc.b)),
				opt("C", strconv.Itoa(pc.c), strconv.Itoa(pc.c)),
				opt("D", strconv.Itoa(pc.d), strconv.Itoa(pc.d)),
			}, pc.ans,
			"A prime number has exactly 2 factors: 1 and itself.",
			"Bilangan prima hanya memiliki tepat 2 faktor: 1 dan dirinya sendiri.",
			fmt.Sprintf("%d is prime (only divisible by 1 and %d).", pc.pVal, pc.pVal),
			fmt.Sprintf("%d adalah bilangan prima (hanya habis dibagi 1 dan %d).", pc.pVal, pc.pVal),
		))
	}
	// Make stems unique for num-prime-numbers.
	for i := len(qs) - len(primeChoices); i < len(qs); i++ {
		idx := i - (len(qs) - len(primeChoices)) + 1
		qs[i].Stem.EN = fmt.Sprintf("Set %d: Which of these four numbers is prime?", idx)
		qs[i].Stem.ID = fmt.Sprintf("Set %d: Manakah di antara keempat bilangan ini yang merupakan bilangan prima?", idx)
	}

	// num-round-1000 (6)
	for i := 0; i < 6; i++ {
		x := 2340 + i*1230
		r := ((x + 500) / 1000) * 1000
		qs = append(qs, numQ(4, "num-round-1000", 2,
			fmt.Sprintf("A concert sold %d tickets. Round %d to the nearest thousand.", x, x),
			fmt.Sprintf("Sebuah konser menjual %d tiket. Bulatkan %d ke ribuan terdekat.", x, x),
			r,
			"Look at the hundreds digit (5 or more rounds up).",
			"Perhatikan angka ratusan (5 atau lebih dibulatkan ke atas).",
			fmt.Sprintf("%d rounded to the nearest 1,000 is %d.", x, r),
			fmt.Sprintf("%d dibulatkan ke ribuan terdekat menjadi %d.", x, r),
		))
	}

	// num-div-quotient-remainder (6)
	for i := 0; i < 6; i++ {
		d := 6 + (i % 4)
		q := 18 + i*5
		rem := 2 + (i % (d - 2))
		total := d*q + rem
		qs = append(qs, numQ(4, "num-div-quotient-remainder", 4,
			fmt.Sprintf("%d marbles are packed equally into %d jars. What is the quotient (marbles inside each jar)?", total, d),
			fmt.Sprintf("%d kelereng dimasukkan sama rata ke %d stoples. Berapa hasil baginya (kelereng tiap stoples)?", total, d),
			q,
			"Divide and ignore the leftover remainder for the quotient.",
			"Bagi dan ambil bagian bilangan bulatnya sebagai hasil bagi.",
			fmt.Sprintf("%d ÷ %d = %d remainder %d.", total, d, q, rem),
			fmt.Sprintf("%d ÷ %d = %d sisa %d.", total, d, q, rem),
		))
	}

	// num-mul-2digit (6)
	for i := 0; i < 6; i++ {
		a, b := 23+i*6, 14+i*3
		qs = append(qs, numQ(4, "num-mul-2digit", 3,
			fmt.Sprintf("An auditorium has %d rows with %d seats in each row. How many seats are there in total?", a, b),
			fmt.Sprintf("Aula memiliki %d baris dengan %d kursi tiap baris. Berapa total kursinya?", a, b),
			a*b,
			"Split the second factor into tens and ones to multiply.",
			"Pecah pengali kedua menjadi puluhan dan satuan.",
			fmt.Sprintf("%d × %d = %d seats.", a, b, a*b),
			fmt.Sprintf("%d × %d = %d kursi.", a, b, a*b),
		))
	}

	// num-mul-4x1 (6)
	for i := 0; i < 6; i++ {
		a, b := 1205+i*243, 3+(i%4)
		qs = append(qs, numQ(4, "num-mul-4x1", 3,
			fmt.Sprintf("Each shipping container carries %d kg. What is the total mass of %d identical containers in kg?", a, b),
			fmt.Sprintf("Setiap peti kemas mengangkut %d kg. Berapa total massa %d peti kemas identik dalam kg?", a, b),
			a*b,
			"Multiply each place value carefully from ones to thousands.",
			"Kalikan setiap nilai tempat dari satuan hingga ribuan.",
			fmt.Sprintf("%d × %d = %d kg.", a, b, a*b),
			fmt.Sprintf("%d × %d = %d kg.", a, b, a*b),
		))
	}

	// num-order-ops-g4 (6)
	for i := 0; i < 6; i++ {
		a, b, c := 12+i*4, 3+(i%4), 5+i
		qs = append(qs, numQ(4, "num-order-ops-g4", 3,
			fmt.Sprintf("Evaluate using order of operations: %d + %d × %d.", a, b, c),
			fmt.Sprintf("Hitung sesuai urutan operasi: %d + %d × %d.", a, b, c),
			a+b*c,
			"Multiply before adding.",
			"Kerjakan perkalian sebelum penjumlahan.",
			fmt.Sprintf("%d × %d = %d; then %d + %d = %d.", b, c, b*c, a, b*c, a+b*c),
			fmt.Sprintf("%d × %d = %d; lalu %d + %d = %d.", b, c, b*c, a, b*c, a+b*c),
		))
	}

	// frac-add-mixed (6)
	for i := 0; i < 6; i++ {
		den := 5 + i
		w1, w2 := 1+i, 2
		n1, n2 := 1+(i%2), 2
		totNum := (w1+w2)*den + n1 + n2
		qs = append(qs, fracQ(4, "frac-add-mixed", 3,
			fmt.Sprintf("Add %d %d/%d + %d %d/%d. Write your answer as a single improper fraction in simplest form.", w1, n1, den, w2, n2, den),
			fmt.Sprintf("Jumlahkan %d %d/%d + %d %d/%d. Tulis sebagai pecahan biasa paling sederhana.", w1, n1, den, w2, n2, den),
			totNum, den,
			"Add whole parts and fractions separately, then convert to improper form.",
			"Jumlahkan bilangan bulat dan pecahan, lalu ubah ke pecahan biasa.",
			fmt.Sprintf("Total = %d/%d (simplified if possible).", totNum, den),
			fmt.Sprintf("Total = %d/%d (disederhanakan bila bisa).", totNum, den),
		))
	}

	// frac-improper-to-mixed (6)
	for i := 0; i < 6; i++ {
		den := 3 + i
		w := 2 + (i % 4)
		rem := 1 + (i % (den - 1))
		qs = append(qs, numQ(4, "frac-improper-to-mixed", 3,
			fmt.Sprintf("Convert %d/%d to a mixed number. What is its whole-number part?", w*den+rem, den),
			fmt.Sprintf("Ubah %d/%d menjadi pecahan campuran. Berapa bagian bilangan bulatnya?", w*den+rem, den),
			w,
			"Divide numerator by denominator; the quotient is the whole part.",
			"Bagi pembilang dengan penyebut; hasil bagi adalah bilangan bulatnya.",
			fmt.Sprintf("%d ÷ %d = %d remainder %d, so whole part is %d.", w*den+rem, den, w, rem, w),
			fmt.Sprintf("%d ÷ %d = %d sisa %d, jadi bagian bulatnya %d.", w*den+rem, den, w, rem, w),
		))
	}

	// frac-mixed-to-improper (6)
	for i := 0; i < 6; i++ {
		den := 4 + i
		w := 2 + (i % 3)
		rem := 1 + (i % (den - 1))
		qs = append(qs, numQ(4, "frac-mixed-to-improper", 3,
			fmt.Sprintf("Convert %d %d/%d to an improper fraction. What is the new numerator?", w, rem, den),
			fmt.Sprintf("Ubah %d %d/%d menjadi pecahan biasa. Berapa pembilang barunya?", w, rem, den),
			w*den+rem,
			"Multiply whole × denominator, then add the numerator.",
			"Kalikan bulat × penyebut, lalu tambah pembilang.",
			fmt.Sprintf("(%d × %d) + %d = %d.", w, den, rem, w*den+rem),
			fmt.Sprintf("(%d × %d) + %d = %d.", w, den, rem, w*den+rem),
		))
	}

	// frac-of-set (6)
	for i := 0; i < 6; i++ {
		den := 4 + (i % 4)
		num := 2 + (i % 2)
		if num >= den {
			num = 1
		}
		total := den * (6 + i*2)
		ans := (total / den) * num
		qs = append(qs, numQ(4, "frac-of-set", 3,
			fmt.Sprintf("There are %d students in a camp and %d/%d of them play chess. How many students play chess?", total, num, den),
			fmt.Sprintf("Ada %d siswa di perkemahan dan %d/%d di antaranya bermain catur. Berapa siswa yang bermain catur?", total, num, den),
			ans,
			"Divide by the denominator first, then multiply by the numerator.",
			"Bagi dengan penyebut dulu, lalu kalikan dengan pembilang.",
			fmt.Sprintf("%d ÷ %d = %d; %d × %d = %d students.", total, den, total/den, total/den, num, ans),
			fmt.Sprintf("%d ÷ %d = %d; %d × %d = %d siswa.", total, den, total/den, total/den, num, ans),
		))
	}

	// dec-add-sub (6)
	for i := 0; i < 6; i++ {
		a := 2.4 + float64(i)*1.3
		b := 1.7 + float64(i)*0.6
		s := round1(a + b)
		qs = append(qs, decQ(4, "dec-add-sub", 3,
			fmt.Sprintf("A runner jogs %s km in the morning and %s km in the evening. How many km altogether?", round1(a), round1(b)),
			fmt.Sprintf("Seorang pelari berlari %s km di pagi hari dan %s km di sore hari. Berapa total km larinya?", idDec(round1(a)), idDec(round1(b))),
			s,
			"Align decimal points before adding.",
			"Sejajarkan tanda koma desimal sebelum menjumlahkan.",
			fmt.Sprintf("%s + %s = %s km.", round1(a), round1(b), s),
			fmt.Sprintf("%s + %s = %s km.", idDec(round1(a)), idDec(round1(b)), idDec(s)),
		))
	}

	// dec-sub-g4 (6)
	for i := 0; i < 6; i++ {
		a := 9.5 + float64(i)*1.4
		b := 2.8 + float64(i)*0.5
		d := round1(a - b)
		qs = append(qs, decQ(4, "dec-sub-g4", 3,
			fmt.Sprintf("A ribbon measures %s m. %s cuts off %s m. How many meters remain?", round1(a), storyNames[i+3], round1(b)),
			fmt.Sprintf("Pita sepanjang %s m dipotong %s sepanjang %s m. Berapa meter pita yang tersisa?", idDec(round1(a)), storyNames[i+3], idDec(round1(b))),
			d,
			"Align decimal points and subtract tenths then ones.",
			"Sejajarkan koma desimal lalu kurangkan dari persepuluhan ke satuan.",
			fmt.Sprintf("%s - %s = %s m.", round1(a), round1(b), d),
			fmt.Sprintf("%s - %s = %s m.", idDec(round1(a)), idDec(round1(b)), idDec(d)),
		))
	}

	// dec-mul-whole (6)
	for i := 0; i < 6; i++ {
		a := 1.2 + float64(i)*0.4
		b := 3 + (i % 4)
		p := fmt1Clean(a * float64(b))
		qs = append(qs, decQ(4, "dec-mul-whole", 4,
			fmt.Sprintf("Each science notebook costs %s coins. How much do %d notebooks cost?", round1(a), b),
			fmt.Sprintf("Setiap buku sains berharga %s koin. Berapa harga %d buku?", idDec(round1(a)), b),
			p,
			"Multiply as whole numbers, then place the decimal point back.",
			"Kalikan seperti bilangan bulat lalu kembalikan satu angka di belakang koma.",
			fmt.Sprintf("%s × %d = %s coins.", round1(a), b, p),
			fmt.Sprintf("%s × %d = %s koin.", idDec(round1(a)), b, idDec(p)),
		))
	}

	// dec-div-whole (6)
	for i := 0; i < 6; i++ {
		b := 2 + (i % 4)
		each := 1.4 + float64(i)*0.3
		total := round1(each * float64(b))
		qs = append(qs, decQ(4, "dec-div-whole", 4,
			fmt.Sprintf("%s litres of juice are poured equally into %d bottles. How many litres are in each bottle?", total, b),
			fmt.Sprintf("%s liter jus dituangkan sama rata ke %d botol. Berapa liter isi tiap botol?", idDec(total), b),
			round1(each),
			"Keep the decimal point aligned above the dividend.",
			"Sejajarkan tanda koma desimal tepat pada hasil bagi.",
			fmt.Sprintf("%s ÷ %d = %s L.", total, b, round1(each)),
			fmt.Sprintf("%s ÷ %d = %s L.", idDec(total), b, idDec(round1(each))),
		))
	}

	// dec-place-value (6)
	for i := 0; i < 6; i++ {
		whole := 12 + i*3
		t := 3 + (i % 6)
		h := 2 + (i % 7)
		qs = append(qs, decQ(4, "dec-place-value", 2,
			fmt.Sprintf("In %d.%d%d, write the value of the digit %d in the tenths place as a decimal.", whole, t, h, t),
			fmt.Sprintf("Pada %d,%d%d, tulis nilai angka %d di tempat persepuluhan sebagai desimal.", whole, t, h, t),
			fmt.Sprintf("0.%d", t),
			"The first digit after the decimal point is tenths.",
			"Angka pertama di belakang koma adalah persepuluhan.",
			fmt.Sprintf("%d tenths = 0.%d.", t, t),
			fmt.Sprintf("%d persepuluhan = 0,%d.", t, t),
		))
	}

	// dec-round-tenth (6)
	for i := 0; i < 6; i++ {
		val := 3.14 + float64(i)*0.63
		r := round1(val)
		qs = append(qs, decQ(4, "dec-round-tenth", 3,
			fmt.Sprintf("Round %s to 1 decimal place (nearest tenth).", round2(val)),
			fmt.Sprintf("Bulatkan %s menjadi 1 angka di belakang koma (persepuluhan terdekat).", idDec(round2(val))),
			r,
			"Check the hundredths digit: 5 or more rounds up.",
			"Lihat angka perseratusan: 5 atau lebih dibulatkan ke atas.",
			fmt.Sprintf("%s rounded to 1 d.p. is %s.", round2(val), r),
			fmt.Sprintf("%s dibulatkan ke persepuluhan terdekat menjadi %s.", idDec(round2(val)), idDec(r)),
		))
	}

	// geo-composite-area (6)
	for i := 0; i < 6; i++ {
		l1, w1, l2, w2 := 6+i, 4, 3+i, 5
		qs = append(qs, numQ(4, "geo-composite-area", 3,
			fmt.Sprintf("An L-shaped deck is made of two non-overlapping rectangles: %d m × %d m and %d m × %d m. Find the total area in m².", l1, w1, l2, w2),
			fmt.Sprintf("Dek berbentuk huruf L tersusun dari dua persegi panjang tidak tumpang tindih: %d m × %d m dan %d m × %d m. Hitung total luasnya dalam m².", l1, w1, l2, w2),
			l1*w1+l2*w2,
			"Find the area of each rectangle, then add them.",
			"Hitung luas masing-masing persegi panjang lalu jumlahkan.",
			fmt.Sprintf("(%d × %d) + (%d × %d) = %d + %d = %d m².", l1, w1, l2, w2, l1*w1, l2*w2, l1*w1+l2*w2),
			fmt.Sprintf("(%d × %d) + (%d × %d) = %d + %d = %d m².", l1, w1, l2, w2, l1*w1, l2*w2, l1*w1+l2*w2),
		))
	}

	// geo-line-symmetry (8)
	symShapes := []struct {
		en, id string
		lines  int
	}{
		{"rectangle (not a square)", "persegi panjang (bukan persegi)", 2},
		{"square", "persegi", 4},
		{"equilateral triangle", "segitiga sama sisi", 3},
		{"isosceles triangle (not equilateral)", "segitiga sama kaki (bukan sama sisi)", 1},
		{"regular pentagon", "segi lima beraturan", 5},
		{"regular hexagon", "segi enam beraturan", 6},
		{"parallelogram (not a rhombus or rectangle)", "jajar genjang (bukan belah ketupat/persegi panjang)", 0},
		{"rhombus (not a square)", "belah ketupat (bukan persegi)", 2},
	}
	for _, ss := range symShapes {
		qs = append(qs, numQ(4, "geo-line-symmetry", 3,
			fmt.Sprintf("How many lines of symmetry does a %s have?", ss.en),
			fmt.Sprintf("Berapa banyak sumbu simetri pada %s?", ss.id),
			ss.lines,
			"Imagine folding the shape so both halves match exactly.",
			"Bayangkan melipat bangun hingga kedua belah berimpit tepat.",
			fmt.Sprintf("A %s has %d line(s) of symmetry.", ss.en, ss.lines),
			fmt.Sprintf("%s memiliki %d sumbu simetri.", ss.id, ss.lines),
		))
	}

	// geo-right-angle-split (6)
	for i := 0; i < 6; i++ {
		a := 22 + i*9
		qs = append(qs, numQ(4, "geo-right-angle-split", 3,
			fmt.Sprintf("A right angle (90°) is split into two smaller angles. If one angle measures %d°, what is the other angle in degrees?", a),
			fmt.Sprintf("Sebuah sudut siku-siku (90°) dibagi dua sudut lebih kecil. Jika salah satunya %d°, berapa derajat sudut lainnya?", a),
			90-a,
			"Subtract the known angle from 90°.",
			"Kurangi 90° dengan sudut yang diketahui.",
			fmt.Sprintf("90° - %d° = %d°.", a, 90-a),
			fmt.Sprintf("90° - %d° = %d°.", a, 90-a),
		))
	}

	// geo-straight-line-angle (6)
	for i := 0; i < 6; i++ {
		a := 48 + i*17
		qs = append(qs, numQ(4, "geo-straight-line-angle", 3,
			fmt.Sprintf("Two angles sit together on a straight line (180°). One angle is %d°. Find the missing angle in degrees.", a),
			fmt.Sprintf("Dua sudut membentuk garis lurus (180°). Salah satunya %d°. Cari sudut lainnya dalam derajat.", a),
			180-a,
			"Angles on a straight line add up to 180°.",
			"Sudut pada garis lurus berjumlah 180°.",
			fmt.Sprintf("180° - %d° = %d°.", a, 180-a),
			fmt.Sprintf("180° - %d° = %d°.", a, 180-a),
		))
	}

	// geo-triangle-angles (6)
	for i := 0; i < 6; i++ {
		a, b := 45+i*6, 60-i*3
		qs = append(qs, numQ(4, "geo-triangle-angles", 3,
			fmt.Sprintf("Two interior angles of a triangle are %d° and %d°. Find the third angle in degrees.", a, b),
			fmt.Sprintf("Dua sudut dalam segitiga adalah %d° dan %d°. Hitung sudut ketiga dalam derajat.", a, b),
			180-a-b,
			"Angles inside a triangle add up to 180°.",
			"Jumlah sudut dalam segitiga adalah 180°.",
			fmt.Sprintf("180° - %d° - %d° = %d°.", a, b, 180-a-b),
			fmt.Sprintf("180° - %d° - %d° = %d°.", a, b, 180-a-b),
		))
	}

	// measure-24h-clock (6)
	for i := 0; i < 6; i++ {
		pm := 1 + i*2
		mins := 15 + i*5
		h24 := pm + 12
		qs = append(qs, numQ(4, "measure-24h-clock", 2,
			fmt.Sprintf("A train arrives at %d:%02d PM. In 24-hour clock format, what is the hour number?", pm, mins),
			fmt.Sprintf("Kereta tiba pukul %02d.%02d sore (PM). Dalam format 24 jam, berapakah angka jamnya?", pm, mins),
			h24,
			"Add 12 to PM hours (except 12 PM).",
			"Tambahkan 12 pada jam PM/sore-malam (kecuali 12 siang).",
			fmt.Sprintf("%d + 12 = %d (so %02d:%02d).", pm, h24, h24, mins),
			fmt.Sprintf("%d + 12 = %d (sehingga %02d.%02d).", pm, h24, h24, mins),
		))
	}

	// data-bar-chart-diff (6)
	for i := 0; i < 6; i++ {
		hi, lo := 65+i*12, 28+i*5
		qs = append(qs, numQ(4, "data-bar-chart-diff", 3,
			fmt.Sprintf("Club bar graph (Set %d): Robotics = %d members, Drama = %d members. How many more members are in Robotics than Drama?", i+1, hi, lo),
			fmt.Sprintf("Diagram batang ekskul (Set %d): Robotik = %d anggota, Drama = %d anggota. Berapa lebih banyak anggota Robotik dibanding Drama?", i+1, hi, lo),
			hi-lo,
			"Subtract the shorter bar from the taller bar.",
			"Kurangi batang lebih tinggi dengan batang lebih rendah.",
			fmt.Sprintf("%d - %d = %d more members.", hi, lo, hi-lo),
			fmt.Sprintf("%d - %d = %d anggota lebih banyak.", hi, lo, hi-lo),
		))
	}

	// hots-guess-check-g4 (6)
	for i := 0; i < 6; i++ {
		correct := 6 + i
		wrong := 4 - (i % 3)
		score := correct*4 - wrong*1
		totalQ := correct + wrong
		qs = append(qs, numQ(4, "hots-guess-check-g4", 4,
			fmt.Sprintf("A quiz has %d questions: +4 points for correct and -1 point for wrong. %s answered all and scored %d points. How many were correct?", totalQ, storyNames[i+5], score),
			fmt.Sprintf("Kuis berisi %d soal: +4 poin jika benar dan -1 poin jika salah. %s menjawab semua soal dan mendapat skor %d. Berapa soal yang benar?", totalQ, storyNames[i+5], score),
			correct,
			"Use guess and check, or assume all answers were correct and adjust by 5 per wrong answer.",
			"Gunakan tebak & uji, atau anggap semua benar lalu kurangi 5 tiap jawaban salah.",
			fmt.Sprintf("Max = %d. Drop = %d. Wrong = %d ÷ 5 = %d. Correct = %d.", totalQ*4, totalQ*4-score, totalQ*4-score, wrong, correct),
			fmt.Sprintf("Maks = %d. Selisih = %d. Salah = %d ÷ 5 = %d. Benar = %d.", totalQ*4, totalQ*4-score, totalQ*4-score, wrong, correct),
		))
	}

	// hots-make-list-g4 (6)
	for i := 0; i < 6; i++ {
		digits := 3 + (i % 2)
		if i >= 2 {
			digits = 4
		}
		if i >= 4 {
			digits = 5
		}
		perms := digits * (digits - 1)
		qs = append(qs, numQ(4, "hots-make-list-g4", 4,
			fmt.Sprintf("Using %d distinct non-zero digits without repetition (Case %d), how many 2-digit codes can be formed?", digits, i+1),
			fmt.Sprintf("Dengan %d angka berbeda bukan nol tanpa pengulangan (Kasus %d), berapa banyak kode 2 digit yang dapat dibuat?", digits, i+1),
			perms,
			"Choices for tens × remaining choices for ones.",
			"Pilihan puluhan × sisa pilihan satuan.",
			fmt.Sprintf("%d × %d = %d two-digit codes.", digits, digits-1, perms),
			fmt.Sprintf("%d × %d = %d kode 2 digit.", digits, digits-1, perms),
		))
	}

	// hots-work-backwards (6)
	for i := 0; i < 6; i++ {
		start := 5 + i
		mult := 3
		add := 7 + i
		end := start*mult + add
		qs = append(qs, numQ(4, "hots-work-backwards", 4,
			fmt.Sprintf("%s thinks of a number, multiplies it by %d, then adds %d to get %d. What was the starting number?", storyNames[i+7], mult, add, end),
			fmt.Sprintf("%s memikirkan suatu bilangan, mengalikannya dengan %d, lalu menambah %d sehingga menjadi %d. Berapa bilangan awalnya?", storyNames[i+7], mult, add, end),
			start,
			"Undo the operations in reverse order.",
			"Balik operasi dari belakang ke depan.",
			fmt.Sprintf("(%d - %d) ÷ %d = %d.", end, add, mult, start),
			fmt.Sprintf("(%d - %d) ÷ %d = %d.", end, add, mult, start),
		))
	}

	return qs
}

func storiesG5() []CuratedQuestion {
	var qs []CuratedQuestion

	// num-millions-pv (6)
	for i := 0; i < 6; i++ {
		m := 2 + i
		val := m * 1000000
		num := val + 345600 + i*100
		qs = append(qs, numQ(5, "num-millions-pv", 2,
			fmt.Sprintf("In %d, what is the value of the digit %d in the millions place?", num, m),
			fmt.Sprintf("Pada bilangan %d, berapa nilai angka %d pada tempat jutaan?", num, m),
			val,
			"Multiply the digit by 1,000,000.",
			"Kalikan angka tersebut dengan 1.000.000.",
			fmt.Sprintf("%d × 1,000,000 = %d.", m, val),
			fmt.Sprintf("%d × 1.000.000 = %d.", m, val),
		))
	}

	// num-order-ops-brackets (6)
	for i := 0; i < 6; i++ {
		a, b, c := 6+i, 4+(i%3), 5+i
		qs = append(qs, numQ(5, "num-order-ops-brackets", 3,
			fmt.Sprintf("Evaluate: (%d + %d) × %d.", a, b, c),
			fmt.Sprintf("Hitung: (%d + %d) × %d.", a, b, c),
			(a+b)*c,
			"Always compute inside brackets first.",
			"Selalu kerjakan operasi di dalam tanda kurung terlebih dahulu.",
			fmt.Sprintf("%d × %d = %d.", a+b, c, (a+b)*c),
			fmt.Sprintf("%d × %d = %d.", a+b, c, (a+b)*c),
		))
	}

	// dec-div-pow10 (6)
	for i := 0; i < 6; i++ {
		v := 45.0 + float64(i)*12.5
		res := v / 10.0
		qs = append(qs, decQ(5, "dec-div-pow10", 3,
			fmt.Sprintf("Calculate %s ÷ 10.", fmt1Clean(v)),
			fmt.Sprintf("Hitung %s ÷ 10.", idDec(fmt1Clean(v))),
			round2(res),
			"Shift the decimal point 1 place to the left.",
			"Geser tanda koma 1 tempat ke kiri.",
			fmt.Sprintf("%s ÷ 10 = %s.", fmt1Clean(v), round2(res)),
			fmt.Sprintf("%s ÷ 10 = %s.", idDec(fmt1Clean(v)), idDec(round2(res))),
		))
	}

	// dec-mul-pow10 (6)
	for i := 0; i < 6; i++ {
		v := 1.25 + float64(i)*0.45
		res := v * 100
		qs = append(qs, numQ(5, "dec-mul-pow10", 2,
			fmt.Sprintf("Calculate %s × 100.", round2(v)),
			fmt.Sprintf("Hitung %s × 100.", idDec(round2(v))),
			int(math.Round(res)),
			"Shift the decimal point 2 places to the right.",
			"Geser tanda koma 2 tempat ke kanan.",
			fmt.Sprintf("%s × 100 = %d.", round2(v), int(math.Round(res))),
			fmt.Sprintf("%s × 100 = %d.", idDec(round2(v)), int(math.Round(res))),
		))
	}

	// frac-add-unlike (6)
	pairs := [][4]int{{1, 2, 1, 3}, {1, 3, 1, 4}, {2, 5, 1, 2}, {1, 4, 2, 5}, {3, 4, 1, 6}, {2, 3, 1, 5}}
	for _, p := range pairs {
		num := p[0]*p[3] + p[2]*p[1]
		den := p[1] * p[3]
		qs = append(qs, fracQ(5, "frac-add-unlike", 3,
			fmt.Sprintf("Find %d/%d + %d/%d in simplest form.", p[0], p[1], p[2], p[3]),
			fmt.Sprintf("Hitung %d/%d + %d/%d dalam bentuk paling sederhana.", p[0], p[1], p[2], p[3]),
			num, den,
			"Use a common denominator before adding numerators.",
			"Samakan penyebut sebelum menjumlahkan pembilang.",
			fmt.Sprintf("%d/%d + %d/%d = %d/%d (simplified).", p[0]*p[3], den, p[2]*p[1], den, num/gcdInt(num, den), den/gcdInt(num, den)),
			fmt.Sprintf("%d/%d + %d/%d = %d/%d (sederhana).", p[0]*p[3], den, p[2]*p[1], den, num/gcdInt(num, den), den/gcdInt(num, den)),
		))
	}

	// frac-sub-unlike (6)
	subPairs := [][4]int{{3, 4, 1, 3}, {2, 3, 1, 4}, {4, 5, 1, 2}, {5, 6, 1, 4}, {7, 8, 1, 3}, {3, 5, 1, 4}}
	for _, p := range subPairs {
		num := p[0]*p[3] - p[2]*p[1]
		den := p[1] * p[3]
		qs = append(qs, fracQ(5, "frac-sub-unlike", 3,
			fmt.Sprintf("Find %d/%d - %d/%d in simplest form.", p[0], p[1], p[2], p[3]),
			fmt.Sprintf("Hitung %d/%d - %d/%d dalam bentuk paling sederhana.", p[0], p[1], p[2], p[3]),
			num, den,
			"Rewrite both fractions with a common denominator.",
			"Ubah kedua pecahan ke penyebut yang sama.",
			fmt.Sprintf("%d/%d - %d/%d = %d/%d (simplified).", p[0]*p[3], den, p[2]*p[1], den, num/gcdInt(num, den), den/gcdInt(num, den)),
			fmt.Sprintf("%d/%d - %d/%d = %d/%d (sederhana).", p[0]*p[3], den, p[2]*p[1], den, num/gcdInt(num, den), den/gcdInt(num, den)),
		))
	}

	// frac-mul-fractions (6)
	mulPairs := [][4]int{{2, 3, 3, 4}, {1, 2, 4, 5}, {3, 5, 2, 3}, {2, 7, 7, 8}, {4, 5, 1, 4}, {3, 4, 2, 9}}
	for _, p := range mulPairs {
		num, den := p[0]*p[2], p[1]*p[3]
		g := gcdInt(num, den)
		qs = append(qs, fracQ(5, "frac-mul-fractions", 3,
			fmt.Sprintf("Multiply %d/%d × %d/%d. Give the answer in simplest form.", p[0], p[1], p[2], p[3]),
			fmt.Sprintf("Kalikan %d/%d × %d/%d. Berikan jawaban dalam bentuk paling sederhana.", p[0], p[1], p[2], p[3]),
			num, den,
			"Multiply top × top and bottom × bottom, then simplify.",
			"Kalikan pembilang × pembilang dan penyebut × penyebut, lalu sederhanakan.",
			fmt.Sprintf("%d/%d simplifies to %d/%d.", num, den, num/g, den/g),
			fmt.Sprintf("%d/%d disederhanakan menjadi %d/%d.", num, den, num/g, den/g),
		))
	}

	// frac-mul-whole (6)
	for i := 0; i < 6; i++ {
		den := 3 + (i % 4)
		num := 2
		whole := den * (4 + i)
		qs = append(qs, numQ(5, "frac-mul-whole", 3,
			fmt.Sprintf("Evaluate %d/%d × %d.", num, den, whole),
			fmt.Sprintf("Hitung %d/%d × %d.", num, den, whole),
			(whole/den)*num,
			"Divide the whole number by the denominator, then multiply by the numerator.",
			"Bagi bilangan bulat dengan penyebut lalu kalikan dengan pembilang.",
			fmt.Sprintf("%d ÷ %d = %d; %d × %d = %d.", whole, den, whole/den, whole/den, num, (whole/den)*num),
			fmt.Sprintf("%d ÷ %d = %d; %d × %d = %d.", whole, den, whole/den, whole/den, num, (whole/den)*num),
		))
	}

	// pct-discount (6)
	for i := 0; i < 6; i++ {
		price := 120 + i*40
		disc := []int{10, 20, 25, 15, 20, 25}[i]
		pay := price - price*disc/100
		qs = append(qs, numQ(5, "pct-discount", 3,
			fmt.Sprintf("A backpack costs %d coins. During a sale, it has a %d%% discount. What is the sale price in coins?", price, disc),
			fmt.Sprintf("Sebuah ransel berharga %d koin. Saat diskon %d%%, berapa harga jualnya dalam koin?", price, disc),
			pay,
			"Calculate the discount amount, then subtract from the original price.",
			"Hitung potongan harganya lalu kurangi dari harga awal.",
			fmt.Sprintf("Discount = %d; Sale price = %d - %d = %d coins.", price*disc/100, price, price*disc/100, pay),
			fmt.Sprintf("Diskon = %d; Harga akhir = %d - %d = %d koin.", price*disc/100, price, price*disc/100, pay),
		))
	}

	// pct-from-fraction (6)
	pfCases := [][2]int{{1, 4}, {3, 4}, {2, 5}, {3, 5}, {7, 10}, {9, 20}}
	for _, p := range pfCases {
		pct := (p[0] * 100) / p[1]
		qs = append(qs, numQ(5, "pct-from-fraction", 3,
			fmt.Sprintf("Express %d/%d as a percentage (number only, without %%).", p[0], p[1]),
			fmt.Sprintf("Nyatakan %d/%d sebagai persen (tulis angkanya saja tanpa %%).", p[0], p[1]),
			pct,
			"Multiply the fraction by 100.",
			"Kalikan pecahan dengan 100.",
			fmt.Sprintf("%d/%d × 100%% = %d%%.", p[0], p[1], pct),
			fmt.Sprintf("%d/%d × 100%% = %d%%.", p[0], p[1], pct),
		))
	}

	// pct-of-quantity (6)
	for i := 0; i < 6; i++ {
		qty := 200 + i*50
		pct := []int{15, 20, 30, 40, 25, 10}[i]
		qs = append(qs, numQ(5, "pct-of-quantity", 3,
			fmt.Sprintf("Find %d%% of %d students.", pct, qty),
			fmt.Sprintf("Hitung %d%% dari %d siswa.", pct, qty),
			qty*pct/100,
			"Convert percentage to a fraction over 100, then multiply.",
			"Ubah persen menjadi per 100, lalu kalikan.",
			fmt.Sprintf("%d/100 × %d = %d.", pct, qty, qty*pct/100),
			fmt.Sprintf("%d/100 × %d = %d.", pct, qty, qty*pct/100),
		))
	}

	// pct-tax-total (6)
	for i := 0; i < 6; i++ {
		base := 100 + i*50
		tax := []int{10, 8, 10, 12, 10, 8}[i]
		qs = append(qs, numQ(5, "pct-tax-total", 4,
			fmt.Sprintf("A meal costs %d coins before a %d%% service tax. What is the total bill in coins?", base, tax),
			fmt.Sprintf("Sebuah makanan berharga %d koin sebelum pajak %d%%. Berapa total tagihannya dalam koin?", base, tax),
			base+base*tax/100,
			"Compute the tax and add it to the meal price.",
			"Hitung pajaknya lalu tambahkan ke harga makanan.",
			fmt.Sprintf("Tax = %d; Total = %d + %d = %d coins.", base*tax/100, base, base*tax/100, base+base*tax/100),
			fmt.Sprintf("Pajak = %d; Total = %d + %d = %d koin.", base*tax/100, base, base*tax/100, base+base*tax/100),
		))
	}

	// rate-unit-cost (6)
	for i := 0; i < 6; i++ {
		units := 4 + i
		unitCost := 12 + i*3
		qs = append(qs, numQ(5, "rate-unit-cost", 3,
			fmt.Sprintf("%d identical pens cost %d coins altogether. What is the cost of 1 pen in coins?", units, units*unitCost),
			fmt.Sprintf("%d pulpen identik berharga %d koin seluruhnya. Berapa harga 1 pulpen dalam koin?", units, units*unitCost),
			unitCost,
			"Divide total cost by the number of items.",
			"Bagi total harga dengan jumlah barang.",
			fmt.Sprintf("%d ÷ %d = %d coins per pen.", units*unitCost, units, unitCost),
			fmt.Sprintf("%d ÷ %d = %d koin per pulpen.", units*unitCost, units, unitCost),
		))
	}

	// rate-volume-time (6)
	for i := 0; i < 6; i++ {
		rate := 6 + i*2
		mins := 5 + i
		qs = append(qs, numQ(5, "rate-volume-time", 4,
			fmt.Sprintf("A pump fills a tank at %d litres per minute. How many litres enter the tank in %d minutes?", rate, mins),
			fmt.Sprintf("Pompa mengisi tangki dengan debit %d liter per menit. Berapa liter air masuk dalam %d menit?", rate, mins),
			rate*mins,
			"Volume = rate × time.",
			"Volume = debit × waktu.",
			fmt.Sprintf("%d × %d = %d litres.", rate, mins, rate*mins),
			fmt.Sprintf("%d × %d = %d liter.", rate, mins, rate*mins),
		))
	}

	// ratio-equivalent-missing (6)
	for i := 0; i < 6; i++ {
		a, b, k := 2+i%3, 5+i%2, 3+i
		qs = append(qs, numQ(5, "ratio-equivalent-missing", 3,
			fmt.Sprintf("Find the missing number in the equivalent ratio %d : %d = %d : ___.", a, b, a*k),
			fmt.Sprintf("Cari bilangan yang hilang pada perbandingan senilai %d : %d = %d : ___.", a, b, a*k),
			b*k,
			fmt.Sprintf("Both terms are multiplied by %d.", k),
			fmt.Sprintf("Kedua suku dikalikan dengan %d.", k),
			fmt.Sprintf("%d × %d = %d, so %d × %d = %d.", a, k, a*k, b, k, b*k),
			fmt.Sprintf("%d × %d = %d, maka %d × %d = %d.", a, k, a*k, b, k, b*k),
		))
	}

	// ratio-three-quantities (6)
	for i := 0; i < 6; i++ {
		a, b, c := 1, 2, 3+i%2
		unit := 8 + i*2
		total := (a + b + c) * unit
		qs = append(qs, numQ(5, "ratio-three-quantities", 4,
			fmt.Sprintf("%d stickers are shared in the ratio %d : %d : %d. How many stickers is the largest share?", total, a, b, c),
			fmt.Sprintf("%d stiker dibagi dengan perbandingan %d : %d : %d. Berapa banyak stiker pada bagian terbesar?", total, a, b, c),
			c*unit,
			"Add all ratio parts to find 1 unit first.",
			"Jumlahkan semua angka perbandingan untuk mencari 1 bagian.",
			fmt.Sprintf("%d units = %d → 1 unit = %d → largest = %d × %d = %d.", a+b+c, total, unit, c, unit, c*unit),
			fmt.Sprintf("%d bagian = %d → 1 bagian = %d → terbesar = %d × %d = %d.", a+b+c, total, unit, c, unit, c*unit),
		))
	}

	// ratio-two-quantities (6)
	for i := 0; i < 6; i++ {
		a, b := 2+(i%3), 5-(i%2)
		if a == b {
			b++
		}
		unit := 7 + i*3
		total := (a + b) * unit
		qs = append(qs, numQ(5, "ratio-two-quantities", 4,
			fmt.Sprintf("Blue and red marbles are in the ratio %d : %d. If there are %d marbles in total, how many are red?", a, b, total),
			fmt.Sprintf("Kelereng biru dan merah berbanding %d : %d. Jika totalnya %d kelereng, berapa yang merah?", a, b, total),
			b*unit,
			"Find 1 unit by dividing total by sum of ratio parts.",
			"Cari nilai 1 bagian dengan membagi total oleh jumlah perbandingan.",
			fmt.Sprintf("1 unit = %d ÷ %d = %d; Red = %d × %d = %d.", total, a+b, unit, b, unit, b*unit),
			fmt.Sprintf("1 bagian = %d ÷ %d = %d; Merah = %d × %d = %d.", total, a+b, unit, b, unit, b*unit),
		))
	}

	// geo-angles-at-point (6)
	for i := 0; i < 6; i++ {
		a, b := 95+i*12, 110-i*5
		qs = append(qs, numQ(5, "geo-angles-at-point", 3,
			fmt.Sprintf("Three angles meet at a single point (360° total). If two angles are %d° and %d°, what is the third angle in degrees?", a, b),
			fmt.Sprintf("Tiga sudut bertemu di satu titik (total 360°). Jika dua sudut berukuran %d° dan %d°, berapa sudut ketiganya?", a, b),
			360-a-b,
			"Angles around a point always sum to 360°.",
			"Jumlah sudut mengelilingi satu titik adalah 360°.",
			fmt.Sprintf("360° - %d° - %d° = %d°.", a, b, 360-a-b),
			fmt.Sprintf("360° - %d° - %d° = %d°.", a, b, 360-a-b),
		))
	}

	// geo-cube-volume (6)
	for i := 0; i < 6; i++ {
		s := 3 + i
		qs = append(qs, numQ(5, "geo-cube-volume", 3,
			fmt.Sprintf("A cubical storage box has edge length %d cm. Find its volume in cm³.", s),
			fmt.Sprintf("Kotak penyimpanan berbentuk kubus memiliki rusuk %d cm. Hitung volumenya dalam cm³.", s),
			s*s*s,
			"Volume of a cube = edge × edge × edge.",
			"Volume kubus = rusuk × rusuk × rusuk.",
			fmt.Sprintf("%d × %d × %d = %d cm³.", s, s, s, s*s*s),
			fmt.Sprintf("%d × %d × %d = %d cm³.", s, s, s, s*s*s),
		))
	}

	// geo-quadrilaterals (8)
	quads := []struct {
		en, id, ans string
	}{
		{"has only one pair of parallel sides", "hanya memiliki tepat satu pasang sisi sejajar", "A"},
		{"has 4 equal sides and opposite angles equal (not necessarily 90°)", "memiliki 4 sisi sama panjang dan sudut berhadapan sama besar", "B"},
		{"has opposite sides equal and parallel, with opposite angles equal (not 90°)", "memiliki sisi berhadapan sejajar dan sama panjang tanpa sudut siku-siku", "C"},
		{"has 4 equal sides and all 4 angles equal to 90°", "memiliki 4 sisi sama panjang dan keempat sudutnya 90°", "D"},
		{"looks like a bridge ramp with one horizontal base and one shorter parallel top", "tampak seperti bidang miring dengan alas dan atap sejajar tak sama panjang", "A"},
		{"looks like a slanted diamond badge with all edges identical", "tampak seperti belah ketupat dengan semua tepi sama panjang", "B"},
		{"looks like a tilted rectangle where opposite sides stay parallel", "tampak seperti persegi panjang miring dengan sisi berhadapan sejajar", "C"},
		{"has diagonals that are equal AND cross each other at 90°", "memiliki diagonal sama panjang yang berpotongan tegak lurus 90°", "D"},
	}
	quadOpts := []CuratedOption{
		opt("A", "Trapezium / Trapezoid", "Trapesium"),
		opt("B", "Rhombus", "Belah ketupat"),
		opt("C", "Parallelogram", "Jajar genjang"),
		opt("D", "Square", "Persegi"),
	}
	for i, qd := range quads {
		qs = append(qs, mcqQ(5, "geo-quadrilaterals", 3,
			fmt.Sprintf("Clue %d: What is the most specific name for the quadrilateral that %s?", i+1, qd.en),
			fmt.Sprintf("Petunjuk %d: Apa nama paling spesifik untuk segi empat yang %s?", i+1, qd.id),
			quadOpts, qd.ans,
			"Compare parallel pairs, side lengths, and corner angles.",
			"Bandingkan pasangan sisi sejajar, panjang sisi, dan besar sudut.",
			"Match the defining property to the correct quadrilateral.",
			"Cocokkan sifat khusus tersebut dengan nama segi empat yang tepat.",
		))
	}

	// geo-triangle-area (6)
	for i := 0; i < 6; i++ {
		b := 8 + i*2
		h := 5 + i
		qs = append(qs, numQ(5, "geo-triangle-area", 3,
			fmt.Sprintf("A triangular pennant has base %d cm and height %d cm. What is its area in cm²?", b, h),
			fmt.Sprintf("Bendera segitiga memiliki alas %d cm dan tinggi %d cm. Berapa luasnya dalam cm²?", b, h),
			(b*h)/2,
			"Area of a triangle = ½ × base × height.",
			"Luas segitiga = ½ × alas × tinggi.",
			fmt.Sprintf("½ × %d × %d = %d cm².", b, h, (b*h)/2),
			fmt.Sprintf("½ × %d × %d = %d cm².", b, h, (b*h)/2),
		))
	}

	// geo-vert-opp-angles (6)
	for i := 0; i < 6; i++ {
		ang := 38 + i*14
		qs = append(qs, numQ(5, "geo-vert-opp-angles", 3,
			fmt.Sprintf("Two straight lines cross, forming an angle of %d°. What is the measure of the vertically opposite angle in degrees?", ang),
			fmt.Sprintf("Dua garis lurus berpotongan membentuk sudut %d°. Berapa besar sudut yang bertolak belakang?", ang),
			ang,
			"Vertically opposite angles are equal.",
			"Sudut yang saling bertolak belakang sama besar.",
			fmt.Sprintf("Opposite angle = %d°.", ang),
			fmt.Sprintf("Sudut bertolak belakang = %d°.", ang),
		))
	}

	// geo-volume-cuboid (6)
	for i := 0; i < 6; i++ {
		l, w, h := 6+i, 4+(i%3), 3+(i%4)
		qs = append(qs, numQ(5, "geo-volume-cuboid", 3,
			fmt.Sprintf("A rectangular aquarium measures %d cm × %d cm × %d cm. What is its full volume in cm³?", l, w, h),
			fmt.Sprintf("Akuarium berbentuk balok berukuran %d cm × %d cm × %d cm. Berapa volume penuhnya dalam cm³?", l, w, h),
			l*w*h,
			"Volume = length × width × height.",
			"Volume = panjang × lebar × tinggi.",
			fmt.Sprintf("%d × %d × %d = %d cm³.", l, w, h, l*w*h),
			fmt.Sprintf("%d × %d × %d = %d cm³.", l, w, h, l*w*h),
		))
	}

	// data-average (6)
	for i := 0; i < 6; i++ {
		mid := 14 + i*4
		a, b, c := mid-3, mid, mid+3
		qs = append(qs, numQ(5, "data-average", 3,
			fmt.Sprintf("Find the average (mean) of these three scores: %d, %d, and %d.", a, b, c),
			fmt.Sprintf("Tentukan rata-rata dari tiga nilai berikut: %d, %d, dan %d.", a, b, c),
			mid,
			"Add all scores, then divide by 3.",
			"Jumlahkan semua nilai lalu bagi 3.",
			fmt.Sprintf("(%d + %d + %d) ÷ 3 = %d ÷ 3 = %d.", a, b, c, a+b+c, mid),
			fmt.Sprintf("(%d + %d + %d) ÷ 3 = %d ÷ 3 = %d.", a, b, c, a+b+c, mid),
		))
	}

	// data-average-missing (6)
	for i := 0; i < 6; i++ {
		avg := 15 + i*3
		a, b := avg-4, avg+1
		miss := avg*3 - a - b
		qs = append(qs, numQ(5, "data-average-missing", 4,
			fmt.Sprintf("The average of 3 numbers is %d. Two of the numbers are %d and %d. What is the third number?", avg, a, b),
			fmt.Sprintf("Rata-rata dari 3 bilangan adalah %d. Dua bilangannya adalah %d dan %d. Berapa bilangan ketiganya?", avg, a, b),
			miss,
			"Total = average × 3; then subtract the known numbers.",
			"Total = rata-rata × 3; lalu kurangi dua bilangan yang diketahui.",
			fmt.Sprintf("Total = %d × 3 = %d. Missing = %d - %d - %d = %d.", avg, avg*3, avg*3, a, b, miss),
			fmt.Sprintf("Total = %d × 3 = %d. Bilangan ketiga = %d - %d - %d = %d.", avg, avg*3, avg*3, a, b, miss),
		))
	}

	// hots-act-it-out-g5 (6)
	for i := 0; i < 6; i++ {
		a, b := 30+i*5, 18+i*4
		t1, t2 := 6+i, 4
		finalA := a - t1 + t2
		qs = append(qs, numQ(5, "hots-act-it-out-g5", 4,
			fmt.Sprintf("%s has %d tokens and %s has %d tokens. %s gives %d tokens to %s; then %s gives %d tokens back. How many tokens does %s have at the end?", storyNames[i], a, storyNames[i+1], b, storyNames[i], t1, storyNames[i+1], storyNames[i+1], t2, storyNames[i]),
			fmt.Sprintf("%s memiliki %d keping dan %s memiliki %d keping. %s memberi %d keping kepada %s; lalu %s mengembalikan %d keping. Berapa keping %s di akhir?", storyNames[i], a, storyNames[i+1], b, storyNames[i], t1, storyNames[i+1], storyNames[i+1], t2, storyNames[i]),
			finalA,
			"Trace each transfer step by step.",
			"Ikuti perpindahan keping satu per satu secara berurutan.",
			fmt.Sprintf("%d - %d + %d = %d tokens.", a, t1, t2, finalA),
			fmt.Sprintf("%d - %d + %d = %d keping.", a, t1, t2, finalA),
		))
	}

	// hots-simplify-handshakes-g5 (6)
	for i := 0; i < 6; i++ {
		p := 5 + i
		hs := p * (p - 1) / 2
		qs = append(qs, numQ(5, "hots-simplify-handshakes-g5", 5,
			fmt.Sprintf("%d students at a science club each shake hands once with every other student. How many handshakes happen in total?", p),
			fmt.Sprintf("%d siswa di klub sains masing-masing berjabat tangan satu kali dengan setiap siswa lain. Berapa total jabat tangan yang terjadi?", p),
			hs,
			"Use n × (n - 1) ÷ 2.",
			"Gunakan rumus n × (n - 1) ÷ 2.",
			fmt.Sprintf("%d × %d ÷ 2 = %d handshakes.", p, p-1, hs),
			fmt.Sprintf("%d × %d ÷ 2 = %d jabat tangan.", p, p-1, hs),
		))
	}

	return qs
}

func storiesG6() []CuratedQuestion {
	var qs []CuratedQuestion

	// alg-evaluate-expr (6)
	for i := 0; i < 6; i++ {
		n, a, b := 3+i, 2+(i%3), 5+i
		qs = append(qs, numQ(6, "alg-evaluate-expr", 3,
			fmt.Sprintf("If n = %d, find the value of %dn + %d.", n, a, b),
			fmt.Sprintf("Jika n = %d, tentukan nilai dari %dn + %d.", n, a, b),
			a*n+b,
			"Substitute n with the given number before multiplying.",
			"Ganti huruf n dengan nilai yang diberikan lalu kalikan.",
			fmt.Sprintf("%d × %d + %d = %d.", a, n, b, a*n+b),
			fmt.Sprintf("%d × %d + %d = %d.", a, n, b, a*n+b),
		))
	}

	// alg-linear-eq (6)
	for i := 0; i < 6; i++ {
		x, a, b := 4+i, 2+(i%3), 3+i
		rhs := a*x + b
		qs = append(qs, numQ(6, "alg-linear-eq", 4,
			fmt.Sprintf("Solve for x: %dx + %d = %d.", a, b, rhs),
			fmt.Sprintf("Tentukan nilai x: %dx + %d = %d.", a, b, rhs),
			x,
			"Subtract the constant, then divide by the coefficient of x.",
			"Kurangi konstanta lalu bagi dengan koefisien x.",
			fmt.Sprintf("%dx = %d → x = %d.", a, rhs-b, x),
			fmt.Sprintf("%dx = %d → x = %d.", a, rhs-b, x),
		))
	}

	// alg-simplify-expr (6)
	for i := 0; i < 6; i++ {
		a, b, c := 3+i, 2+(i%3), 4+i
		qs = append(qs, mcqQ(6, "alg-simplify-expr", 3,
			fmt.Sprintf("Simplify: %dx + %d + %dx - 1.", a, c, b),
			fmt.Sprintf("Sederhanakan: %dx + %d + %dx - 1.", a, c, b),
			[]CuratedOption{
				opt("A", fmt.Sprintf("%dx + %d", a+b, c-1), fmt.Sprintf("%dx + %d", a+b, c-1)),
				opt("B", fmt.Sprintf("%dx + %d", a+b, c+1), fmt.Sprintf("%dx + %d", a+b, c+1)),
				opt("C", fmt.Sprintf("%dx + %d", a*b, c-1), fmt.Sprintf("%dx + %d", a*b, c-1)),
				opt("D", fmt.Sprintf("%dx + %d", a-b, c-1), fmt.Sprintf("%dx + %d", a-b, c-1)),
			}, "A",
			"Group like terms: combine x-terms together and constants together.",
			"Kelompokkan suku sejenis: gabungkan suku x dan konstanta.",
			fmt.Sprintf("(%d + %d)x + (%d - 1) = %dx + %d.", a, b, c, a+b, c-1),
			fmt.Sprintf("(%d + %d)x + (%d - 1) = %dx + %d.", a, b, c, a+b, c-1),
		))
	}

	// alg-word-problem (6)
	for i := 0; i < 6; i++ {
		p := 5 + i
		diff := 4 + i
		qs = append(qs, numQ(6, "alg-word-problem", 4,
			fmt.Sprintf("A notebook costs p coins and a pen costs %d coins less. If the total for both is %d coins, find p.", diff, 2*p-diff),
			fmt.Sprintf("Buku catatan berharga p koin dan pulpen %d koin lebih murah. Jika total keduanya %d koin, tentukan p.", diff, 2*p-diff),
			p,
			"Write the equation p + (p - d) = total.",
			"Tulis persamaan p + (p - d) = total.",
			fmt.Sprintf("2p - %d = %d → 2p = %d → p = %d.", diff, 2*p-diff, 2*p, p),
			fmt.Sprintf("2p - %d = %d → 2p = %d → p = %d.", diff, 2*p-diff, 2*p, p),
		))
	}

	// frac-div-whole (6)
	for i := 0; i < 6; i++ {
		w, den := 3+i, 2+(i%4)
		qs = append(qs, numQ(6, "frac-div-whole", 3,
			fmt.Sprintf("%d litres of honey are poured into jars holding 1/%d litre each. How many jars are needed?", w, den),
			fmt.Sprintf("%d liter madu dituangkan ke botol berisi 1/%d liter tiap botol. Berapa botol yang dibutuhkan?", w, den),
			w*den,
			"Dividing by 1/d equals multiplying by d.",
			"Membagi dengan 1/d sama dengan mengalikan dengan d.",
			fmt.Sprintf("%d ÷ (1/%d) = %d × %d = %d jars.", w, den, w, den, w*den),
			fmt.Sprintf("%d ÷ (1/%d) = %d × %d = %d botol.", w, den, w, den, w*den),
		))
	}

	// frac-divide (6)
	divCases := [][4]int{{3, 4, 1, 2}, {2, 3, 1, 6}, {4, 5, 2, 5}, {5, 6, 1, 3}, {3, 5, 3, 10}, {7, 8, 1, 4}}
	for _, p := range divCases {
		num, den := p[0]*p[3], p[1]*p[2]
		g := gcdInt(num, den)
		qs = append(qs, fracQ(6, "frac-divide", 4,
			fmt.Sprintf("Divide %d/%d ÷ %d/%d and write the answer in simplest form.", p[0], p[1], p[2], p[3]),
			fmt.Sprintf("Hitung %d/%d ÷ %d/%d dalam bentuk paling sederhana.", p[0], p[1], p[2], p[3]),
			num, den,
			"Keep the first fraction, flip the second, and multiply.",
			"Ubah pembagian menjadi perkalian dengan kebalikan pecahan kedua.",
			fmt.Sprintf("%d/%d × %d/%d = %d/%d.", p[0], p[1], p[3], p[2], num/g, den/g),
			fmt.Sprintf("%d/%d × %d/%d = %d/%d.", p[0], p[1], p[3], p[2], num/g, den/g),
		))
	}

	// pct-change-rate (6)
	for i := 0; i < 6; i++ {
		orig := []int{50, 60, 80, 100, 120, 200}[i]
		pct := []int{20, 10, 25, 15, 30, 15}[i]
		inc := orig * pct / 100
		qs = append(qs, numQ(6, "pct-change-rate", 4,
			fmt.Sprintf("Club membership rose from %d to %d students. What was the percentage increase? (number only)", orig, orig+inc),
			fmt.Sprintf("Anggota klub naik dari %d menjadi %d siswa. Berapa persen peningkatannya? (angka saja)", orig, orig+inc),
			pct,
			"(Increase ÷ original) × 100%.",
			"(Kenaikan ÷ nilai awal) × 100%.",
			fmt.Sprintf("(%d ÷ %d) × 100%% = %d%%.", inc, orig, pct),
			fmt.Sprintf("(%d ÷ %d) × 100%% = %d%%.", inc, orig, pct),
		))
	}

	// pct-increase-g6 (6)
	for i := 0; i < 6; i++ {
		orig := 80 + i*20
		pct := []int{25, 10, 15, 20, 5, 30}[i]
		fin := orig + orig*pct/100
		qs = append(qs, numQ(6, "pct-increase-g6", 4,
			fmt.Sprintf("A plant is %d cm tall and grows by %d%%. What is its new height in cm?", orig, pct),
			fmt.Sprintf("Tinggi tanaman %d cm lalu bertambah %d%%. Berapa tinggi barunya dalam cm?", orig, pct),
			fin,
			"Find the increase amount and add it to the original height.",
			"Hitung besar pertambahan lalu tambahkan ke tinggi awal.",
			fmt.Sprintf("%d + (%d%% of %d) = %d + %d = %d cm.", orig, pct, orig, orig, orig*pct/100, fin),
			fmt.Sprintf("%d + (%d%% dari %d) = %d + %d = %d cm.", orig, pct, orig, orig, orig*pct/100, fin),
		))
	}

	// pct-original-price (6)
	for i := 0; i < 6; i++ {
		orig := []int{100, 200, 150, 250, 300, 400}[i]
		disc := []int{20, 25, 10, 20, 25, 30}[i]
		sale := orig * (100 - disc) / 100
		qs = append(qs, numQ(6, "pct-original-price", 5,
			fmt.Sprintf("After a %d%% discount, a jacket sells for %d coins. What was the original price in coins?", disc, sale),
			fmt.Sprintf("Setelah diskon %d%%, sebuah jaket dijual %d koin. Berapa harga awalnya dalam koin?", disc, sale),
			orig,
			fmt.Sprintf("Sale price represents %d%% of the original price.", 100-disc),
			fmt.Sprintf("Harga diskon mewakili %d%% dari harga awal.", 100-disc),
			fmt.Sprintf("%d%% = %d → 100%% = %d coins.", 100-disc, sale, orig),
			fmt.Sprintf("%d%% = %d → 100%% = %d koin.", 100-disc, sale, orig),
		))
	}

	// ratio-before-after (6)
	for i := 0; i < 6; i++ {
		u := 6 + i*2
		// Boys:Girls = 2:3 initially; after +1u boys, becomes 3:3 = 1:1.
		boys := 2 * u
		girls := 3 * u
		qs = append(qs, numQ(6, "ratio-before-after", 5,
			fmt.Sprintf("Initially, boys to girls in a hall were 2 : 3. After %d more boys arrived, the ratio became 1 : 1. How many girls were in the hall?", u),
			fmt.Sprintf("Awalnya perbandingan siswa laki-laki dan perempuan 2 : 3. Setelah %d laki-laki datang, perbandingannya menjadi 1 : 1. Berapa banyak siswa perempuan?", u),
			girls,
			"Girls did not change, so match the girls units (3 parts = 3 parts).",
			"Jumlah perempuan tetap, samakan bagian perempuan (3 bagian = 3 bagian).",
			fmt.Sprintf("Boys grew from 2 to 3 units (+1 unit = %d). Girls = 3 × %d = %d.", u, u, girls),
			fmt.Sprintf("Laki-laki naik dari 2 ke 3 bagian (+1 bagian = %d). Perempuan = 3 × %d = %d.", u, u, girls),
		))
		_ = boys
	}

	// rate-avg-speed (6)
	for i := 0; i < 6; i++ {
		t1, t2 := 2, 3
		s1, s2 := 50+i*10, 40+i*5
		totD := t1*s1 + t2*s2
		if totD%(t1+t2) != 0 {
			s2 += (t1 + t2 - (totD % (t1 + t2)))
			totD = t1*s1 + t2*s2
		}
		qs = append(qs, numQ(6, "rate-avg-speed", 4,
			fmt.Sprintf("A car travels at %d km/h for %d h, then %d km/h for %d h. Find the average speed for the whole trip in km/h.", s1, t1, s2, t2),
			fmt.Sprintf("Mobil melaju %d km/jam selama %d jam, lalu %d km/jam selama %d jam. Hitung kecepatan rata-rata seluruh perjalanan (km/jam).", s1, t1, s2, t2),
			totD/(t1+t2),
			"Average speed = total distance ÷ total time.",
			"Kecepatan rata-rata = total jarak ÷ total waktu.",
			fmt.Sprintf("(%d + %d) ÷ %d = %d km/h.", t1*s1, t2*s2, t1+t2, totD/(t1+t2)),
			fmt.Sprintf("(%d + %d) ÷ %d = %d km/jam.", t1*s1, t2*s2, t1+t2, totD/(t1+t2)),
		))
	}

	// rate-speed-distance (6)
	for i := 0; i < 6; i++ {
		sp := 45 + i*10
		hr := 2 + (i % 4)
		qs = append(qs, numQ(6, "rate-speed-distance", 3,
			fmt.Sprintf("A rover drives at %d km/h for %d hours. How many km does it travel?", sp, hr),
			fmt.Sprintf("Sebuah rover melaju %d km/jam selama %d jam. Berapa km jarak yang ditempuh?", sp, hr),
			sp*hr,
			"Distance = speed × time.",
			"Jarak = kecepatan × waktu.",
			fmt.Sprintf("%d × %d = %d km.", sp, hr, sp*hr),
			fmt.Sprintf("%d × %d = %d km.", sp, hr, sp*hr),
		))
	}

	// rate-speed-dst (6)
	for i := 0; i < 6; i++ {
		sp := 50 + i*10
		hr := 3 + (i % 3)
		qs = append(qs, numQ(6, "rate-speed-dst", 4,
			fmt.Sprintf("A train covers %d km in %d hours at constant speed. What is its speed in km/h?", sp*hr, hr),
			fmt.Sprintf("Kereta menempuh %d km dalam %d jam dengan kecepatan tetap. Berapa kecepatannya dalam km/jam?", sp*hr, hr),
			sp,
			"Speed = distance ÷ time.",
			"Kecepatan = jarak ÷ waktu.",
			fmt.Sprintf("%d ÷ %d = %d km/h.", sp*hr, hr, sp),
			fmt.Sprintf("%d ÷ %d = %d km/jam.", sp*hr, hr, sp),
		))
	}

	// rate-speed-meeting (6)
	for i := 0; i < 6; i++ {
		v1, v2 := 30+i*5, 40+i*5
		hrs := 2 + (i % 3)
		dist := (v1 + v2) * hrs
		qs = append(qs, numQ(6, "rate-speed-meeting", 5,
			fmt.Sprintf("Two cyclists start %d km apart and ride toward each other at %d km/h and %d km/h. After how many hours do they meet?", dist, v1, v2),
			fmt.Sprintf("Dua pesepeda mulai terpisah %d km dan melaju saling mendekat dengan kecepatan %d km/jam dan %d km/jam. Setelah berapa jam mereka bertemu?", dist, v1, v2),
			hrs,
			"Combine both speeds first: time = distance ÷ (v1 + v2).",
			"Jumlahkan kedua kecepatan dulu: waktu = jarak ÷ (v1 + v2).",
			fmt.Sprintf("%d ÷ (%d + %d) = %d hours.", dist, v1, v2, hrs),
			fmt.Sprintf("%d ÷ (%d + %d) = %d jam.", dist, v1, v2, hrs),
		))
	}

	// geo-circle-radius-diameter (6)
	for i := 0; i < 6; i++ {
		r := 5 + i*3
		qs = append(qs, numQ(6, "geo-circle-radius-diameter", 2,
			fmt.Sprintf("A circular clock has radius %d cm. What is its diameter in cm?", r),
			fmt.Sprintf("Jam dinding berbentuk lingkaran berjari-jari %d cm. Berapa diameternya dalam cm?", r),
			2*r,
			"Diameter = 2 × radius.",
			"Diameter = 2 × jari-jari.",
			fmt.Sprintf("2 × %d = %d cm.", r, 2*r),
			fmt.Sprintf("2 × %d = %d cm.", r, 2*r),
		))
	}

	// geo-circles (circumference, 6, π = 22/7)
	for i := 0; i < 6; i++ {
		r := 7 * (i + 1)
		c := 2 * 22 * (i + 1)
		qs = append(qs, numQ(6, "geo-circles", 4,
			fmt.Sprintf("Using π = 22/7, find the circumference of a circle with radius %d cm.", r),
			fmt.Sprintf("Dengan π = 22/7, hitung keliling lingkaran berjari-jari %d cm.", r),
			c,
			"Circumference = 2 × π × r.",
			"Keliling = 2 × π × r.",
			fmt.Sprintf("2 × 22/7 × %d = %d cm.", r, c),
			fmt.Sprintf("2 × 22/7 × %d = %d cm.", r, c),
		))
	}

	// geo-circle-area (6, π = 22/7)
	for i := 0; i < 6; i++ {
		r := 7 * (i + 1)
		area := 22 * (i + 1) * r
		qs = append(qs, numQ(6, "geo-circle-area", 4,
			fmt.Sprintf("Using π = 22/7, find the area of a circle with radius %d cm.", r),
			fmt.Sprintf("Dengan π = 22/7, hitung luas lingkaran berjari-jari %d cm.", r),
			area,
			"Area = π × r × r.",
			"Luas = π × r × r.",
			fmt.Sprintf("22/7 × %d × %d = %d cm².", r, r, area),
			fmt.Sprintf("22/7 × %d × %d = %d cm².", r, r, area),
		))
	}

	// geo-quarter-circle-area (6, π = 22/7)
	for i := 0; i < 6; i++ {
		r := 14 * (i + 1)
		area := (22 * r * r) / (7 * 4)
		qs = append(qs, numQ(6, "geo-quarter-circle-area", 4,
			fmt.Sprintf("Using π = 22/7, find the area of a quarter circle with radius %d cm.", r),
			fmt.Sprintf("Dengan π = 22/7, hitung luas seperempat lingkaran berjari-jari %d cm.", r),
			area,
			"Quarter-circle area = ¼ × π × r × r.",
			"Luas seperempat lingkaran = ¼ × π × r × r.",
			fmt.Sprintf("¼ × 22/7 × %d × %d = %d cm².", r, r, area),
			fmt.Sprintf("¼ × 22/7 × %d × %d = %d cm².", r, r, area),
		))
	}

	// geo-semicircle-perimeter (6, π = 22/7)
	for i := 0; i < 6; i++ {
		r := 7 * (i + 1)
		perim := 22*(i+1) + 2*r
		qs = append(qs, numQ(6, "geo-semicircle-perimeter", 4,
			fmt.Sprintf("Using π = 22/7, find the perimeter of a semicircle with radius %d cm (curved edge + diameter).", r),
			fmt.Sprintf("Dengan π = 22/7, hitung keliling setengah lingkaran berjari-jari %d cm (lengkung + diameter).", r),
			perim,
			"Perimeter = (π × r) + (2 × r).",
			"Keliling = (π × r) + (2 × r).",
			fmt.Sprintf("(22/7 × %d) + %d = %d + %d = %d cm.", r, 2*r, 22*(i+1), 2*r, perim),
			fmt.Sprintf("(22/7 × %d) + %d = %d + %d = %d cm.", r, 2*r, 22*(i+1), 2*r, perim),
		))
	}

	// geo-3d-nets (8)
	nets := []struct {
		en, id, ans string
	}{
		{"6 identical square faces arranged in a cross shape", "6 persegi identik tersusun berbentuk salib", "A"},
		{"1 circular base and 1 curved sector", "1 alas lingkaran dan 1 juring melengkung", "B"},
		{"2 identical circular faces and 1 rectangle", "2 lingkaran identik dan 1 persegi panjang", "C"},
		{"1 square base and 4 congruent triangular faces", "1 alas persegi dan 4 segitiga kongruen", "D"},
		{"6 identical squares arranged in a 1-4-1 folding pattern", "6 persegi identik dengan pola lipat 1-4-1", "A"},
		{"Unfolding a party hat reveals 1 circle and 1 fan shape", "Jaring-jaring topi pesta berupa 1 lingkaran dan 1 bentuk kipas", "B"},
		{"Unfolding a soup can reveals 2 circles and 1 wide rectangle", "Jaring-jaring kaleng sup berupa 2 lingkaran dan 1 persegi panjang", "C"},
		{"Unfolding an Egyptian monument model reveals a square and 4 triangles", "Jaring-jaring model piramida berupa 1 persegi dan 4 segitiga", "D"},
	}
	netOpts := []CuratedOption{
		opt("A", "Cube", "Kubus"),
		opt("B", "Cone", "Kerucut"),
		opt("C", "Cylinder", "Tabung"),
		opt("D", "Square pyramid", "Limas segi empat"),
	}
	for i, nt := range nets {
		qs = append(qs, mcqQ(6, "geo-3d-nets", 3,
			fmt.Sprintf("Net clue %d: A net has %s. Which 3D solid does it fold into?", i+1, nt.en),
			fmt.Sprintf("Petunjuk jaring %d: Jaring-jaring memiliki %s. Bangun ruang apakah yang terbentuk?", i+1, nt.id),
			netOpts, nt.ans,
			"Match flat face shapes to the 3D solid.",
			"Cocokkan bentuk bidang datar dengan bangun ruangnya.",
			"Fold the flat faces mentally to identify the solid.",
			"Lipat secara mental untuk mengenali bangun ruangnya.",
		))
	}

	// geo-isosceles-angle (6)
	for i := 0; i < 6; i++ {
		top := 40 + i*12
		base := (180 - top) / 2
		qs = append(qs, numQ(6, "geo-isosceles-angle", 4,
			fmt.Sprintf("An isosceles triangle has a top vertex angle of %d°. What is each equal base angle in degrees?", top),
			fmt.Sprintf("Segitiga sama kaki memiliki sudut puncak %d°. Berapa besar masing-masing sudut alasnya?", top),
			base,
			"Subtract vertex angle from 180°, then divide by 2.",
			"Kurangi 180° dengan sudut puncak lalu bagi 2.",
			fmt.Sprintf("(180° - %d°) ÷ 2 = %d°.", top, base),
			fmt.Sprintf("(180° - %d°) ÷ 2 = %d°.", top, base),
		))
	}

	// geo-water-level (6)
	for i := 0; i < 6; i++ {
		l, w := 10+i*2, 5+i
		h := 4 + i
		vol := l * w * h
		qs = append(qs, numQ(6, "geo-water-level", 4,
			fmt.Sprintf("%d cm³ of water is poured into a rectangular tank of base %d cm × %d cm. What is the water height in cm?", vol, l, w),
			fmt.Sprintf("%d cm³ air dituangkan ke tangki balok beralas %d cm × %d cm. Berapa tinggi air dalam cm?", vol, l, w),
			h,
			"Height = volume ÷ base area.",
			"Tinggi = volume ÷ luas alas.",
			fmt.Sprintf("Base area = %d cm². Height = %d ÷ %d = %d cm.", l*w, vol, l*w, h),
			fmt.Sprintf("Luas alas = %d cm². Tinggi = %d ÷ %d = %d cm.", l*w, vol, l*w, h),
		))
	}

	// data-pie-chart (8)
	for i := 0; i < 8; i++ {
		pct := []int{20, 25, 30, 40, 15, 35, 50, 10}[i]
		total := 200 + i*40
		val := total * pct / 100
		qs = append(qs, numQ(6, "data-pie-chart", 3,
			fmt.Sprintf("Pie chart survey (Set %d) of %d students: the Music sector takes %d%% of the circle. How many students chose Music?", i+1, total, pct),
			fmt.Sprintf("Survei diagram lingkaran (Set %d) dari %d siswa: sektor Musik menempati %d%%. Berapa siswa yang memilih Musik?", i+1, total, pct),
			val,
			"Multiply total respondents by the sector percentage.",
			"Kalikan total responden dengan persentase sektornya.",
			fmt.Sprintf("%d%% × %d = %d students.", pct, total, val),
			fmt.Sprintf("%d%% × %d = %d siswa.", pct, total, val),
		))
	}

	// hots-draw-models-g6 (6)
	for i := 0; i < 6; i++ {
		rem := 24 + i*6
		// Spent 1/3 first, then 1/2 of remainder; final left = 1/3 of total.
		orig := rem * 3
		qs = append(qs, numQ(6, "hots-draw-models-g6", 5,
			fmt.Sprintf("%s spent 1/3 of her savings on a book, then spent 1/2 of the remainder on a bag. She had %d coins left. How many coins did she start with?", storyNames[i+1], rem),
			fmt.Sprintf("%s menghabiskan 1/3 tabungannya untuk buku, lalu 1/2 sisanya untuk tas. Uang yang tersisa %d koin. Berapa koin awalnya?", storyNames[i+1], rem),
			orig,
			"Draw a bar model in thirds: half of the remaining 2/3 equals 1/3.",
			"Gambar model batang per tiga: setengah dari sisa 2/3 sama dengan 1/3.",
			fmt.Sprintf("Leftover %d coins = 1/3 of total → Total = 3 × %d = %d coins.", rem, rem, orig),
			fmt.Sprintf("Sisa %d koin = 1/3 total → Total = 3 × %d = %d koin.", rem, rem, orig),
		))
	}

	// hots-look-patterns-g6 (6)
	for i := 0; i < 6; i++ {
		step := 3 + i
		start := 2 + i
		term := 8
		val := start + (term-1)*step
		qs = append(qs, numQ(6, "hots-look-patterns-g6", 4,
			fmt.Sprintf("In a growing tile pattern: Step 1 has %d, Step 2 has %d, Step 3 has %d. How many tiles are in Step %d?", start, start+step, start+2*step, term),
			fmt.Sprintf("Pada pola ubin bertumbuh: Tahap 1 ada %d, Tahap 2 ada %d, Tahap 3 ada %d. Berapa ubin pada Tahap %d?", start, start+step, start+2*step, term),
			val,
			"Spot the constant step increase and apply it 7 times from Step 1.",
			"Temukan kenaikan tetapnya lalu tambahkan 7 kali dari Tahap 1.",
			fmt.Sprintf("%d + (%d × %d) = %d tiles.", start, term-1, step, val),
			fmt.Sprintf("%d + (%d × %d) = %d ubin.", start, term-1, step, val),
		))
	}

	// hots-make-supposition (6)
	for i := 0; i < 6; i++ {
		heads := 12 + i*2
		bots := 4 + i
		birds := heads - bots
		legs := birds*2 + bots*4
		qs = append(qs, numQ(6, "hots-make-supposition", 5,
			fmt.Sprintf("A park has %d creatures made of 2-legged birds and 4-legged bots, with %d legs altogether. How many 4-legged bots are there?", heads, legs),
			fmt.Sprintf("Di taman ada %d makhluk terdiri dari burung berkaki 2 dan robot berkaki 4, total %d kaki. Berapa robot berkaki 4?", heads, legs),
			bots,
			"Suppose all creatures are 2-legged birds; each extra pair of legs belongs to a bot.",
			"Anggap semua adalah burung berkaki 2; setiap selisih 2 kaki adalah 1 robot.",
			fmt.Sprintf("(%d - 2×%d) ÷ 2 = %d bots.", legs, heads, bots),
			fmt.Sprintf("(%d - 2×%d) ÷ 2 = %d robot.", legs, heads, bots),
		))
	}

	// hots-work-backwards-g6 (6)
	for i := 0; i < 6; i++ {
		start := 8 + i*2
		after := (start+4)*2 - 6
		qs = append(qs, numQ(6, "hots-work-backwards-g6", 4,
			fmt.Sprintf("Start with a number, add 4, double the result, then subtract 6 to get %d. What was the starting number?", after),
			fmt.Sprintf("Mulai dengan sebuah bilangan, tambah 4, kalikan 2, lalu kurangi 6 hasilnya %d. Berapa bilangan awalnya?", after),
			start,
			"Reverse every step: add 6, divide by 2, subtract 4.",
			"Balik tiap langkah: tambah 6, bagi 2, kurangi 4.",
			fmt.Sprintf("((%d + 6) ÷ 2) - 4 = %d.", after, start),
			fmt.Sprintf("((%d + 6) ÷ 2) - 4 = %d.", after, start),
		))
	}

	// wp-constant-age-diff (6)
	for i := 0; i < 6; i++ {
		diff := 12 + i*3
		// In future, older = 3 × younger => diff = 2 units => younger = diff/2
		if diff%2 != 0 {
			diff++
		}
		youngNow := 5 + i
		oldNow := youngNow + diff
		qs = append(qs, numQ(6, "wp-constant-age-diff", 5,
			fmt.Sprintf("Today %s is %d years old and their parent is %d years old. How old will %s be when the parent is exactly 3 times as old?", storyNames[i+4], youngNow, oldNow, storyNames[i+4]),
			fmt.Sprintf("Hari ini %s berusia %d tahun dan orang tuanya berusia %d tahun. Berapa usia %s saat usia orang tuanya tepat 3 kali lipatnya?", storyNames[i+4], youngNow, oldNow, storyNames[i+4]),
			diff/2,
			"Age difference stays constant forever; 2 units = age difference.",
			"Selisih usia selalu tetap; 2 bagian = selisih usia.",
			fmt.Sprintf("Diff = %d. 2 units = %d → 1 unit = %d years old.", diff, diff, diff/2),
			fmt.Sprintf("Selisih = %d. 2 bagian = %d → 1 bagian = %d tahun.", diff, diff, diff/2),
		))
	}

	return qs
}
