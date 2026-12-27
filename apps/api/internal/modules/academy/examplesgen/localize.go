package main

import (
	"fmt"
	"math"
	"regexp"
	"strconv"
	"strings"

	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
)

var (
	// Matches decimal numbers with 1 or 2 fractional digits (never 3-digit thousands separators like 1.386).
	shortDecimalRe = regexp.MustCompile(`(\d+)\.(\d{1,2})\b`)
	enSuppoLine1Re = regexp.MustCompile(`^If all (\d+) were 2-wheel: (.+) wheels$`)
	enSuppoLine2Re = regexp.MustCompile(`^Extra wheels: (.+) rovers$`)
	enAgeDiffRe    = regexp.MustCompile(`^Diff = (.+) years$`)
	enLCMRe        = regexp.MustCompile(`^(?:LCM|KPK)\((\d+),\s*(\d+)\)\s*=\s*(\d+)$`)
	enFactorsRe    = regexp.MustCompile(`^(\d+) (?:has|memiliki) (\d+) (?:factors|faktor)\.$`)
	enPrimeRe      = regexp.MustCompile(`^(\d+) (?:is prime|adalah bilangan prima)\.$`)
	enRoundRe      = regexp.MustCompile(`^(\d+)\s*→\s*(\d+)$`)
	enDecRoundRe   = regexp.MustCompile(`^(\d+[.,]\d+)\s*→\s*(\d+[.,]\d+)$`)
	enNumWordRe    = regexp.MustCompile(`^(\d+)\s*→\s*(.+)$`)
	idNumRe        = regexp.MustCompile(`\d+`)
	wordUnitRe     = regexp.MustCompile(`\bunits?\b`)
	wordLiterRe    = regexp.MustCompile(`\bliters\b`)
	remainderRe    = regexp.MustCompile(`(\d) R (\d)`)
	hourMinuteRe   = regexp.MustCompile(`(\d+)h (\d+)m\b`)
	widthVarRe     = regexp.MustCompile(`\bw = `)
	perimeterVarRe = regexp.MustCompile(`\bP = `)
	// Whole numeric tokens, including any thousands/decimal separators already present.
	numberTokenRe = regexp.MustCompile(`\d+(?:[.,]\d+)*`)
)

func toDecimalLocale(s, locale string) string {
	if locale != "id" {
		return s
	}
	return shortDecimalRe.ReplaceAllString(s, "$1,$2")
}

func formatThousands(n int64, locale string) string {
	neg := n < 0
	if neg {
		n = -n
	}
	raw := strconv.FormatInt(n, 10)
	if len(raw) <= 3 {
		if neg {
			return "-" + raw
		}
		return raw
	}
	sep := ","
	if locale == "id" {
		sep = "."
	}
	var b strings.Builder
	if neg {
		b.WriteByte('-')
	}
	rem := len(raw) % 3
	if rem > 0 {
		b.WriteString(raw[:rem])
		if len(raw) > rem {
			b.WriteString(sep)
		}
	}
	for i := rem; i < len(raw); i += 3 {
		if i > rem {
			b.WriteString(sep)
		}
		b.WriteString(raw[i : i+3])
	}
	return b.String()
}

func listMultiplesUpTo(step, limit int) string {
	var vals []string
	for m := step; m <= limit; m += step {
		vals = append(vals, strconv.Itoa(m))
	}
	return strings.Join(vals, ", ")
}

func listPositiveFactors(n int) []int {
	var small, large []int
	lim := int(math.Sqrt(float64(n)))
	for d := 1; d <= lim; d++ {
		if n%d == 0 {
			small = append(small, d)
			if d != n/d {
				large = append([]int{n / d}, large...)
			}
		}
	}
	return append(small, large...)
}

// groupThousands adds locale thousands separators to bare integers (10000 -> 10.000 in ID,
// 10,000 in EN) so steps match the answer format. Decimals and already-grouped numbers are kept.
func groupThousands(s, locale string) string {
	return numberTokenRe.ReplaceAllStringFunc(s, func(tok string) string {
		if strings.ContainsAny(tok, ".,") {
			return tok
		}
		n, err := strconv.ParseInt(tok, 10, 64)
		if err != nil || n < 1000 {
			return tok
		}
		return formatThousands(n, locale)
	})
}

func localizeUnitPrefixSuffix(prefix, suffix string) (string, string) {
	p := strings.TrimSpace(prefix)
	s := strings.TrimSpace(suffix)
	return p, s
}

func joinValueWithAffix(prefix, value, suffix string) string {
	p, s := localizeUnitPrefixSuffix(prefix, suffix)
	if s == "°" || s == "%" {
		return strings.TrimSpace(p + value + s)
	}
	return strings.TrimSpace(fmt.Sprintf("%s%s %s", p, value, s))
}

func formatLocalizedNumber(rawVal, locale string) string {
	v := strings.TrimSpace(rawVal)
	if strings.Contains(v, ".") {
		return toDecimalLocale(v, locale)
	}
	if n, err := strconv.ParseInt(v, 10, 64); err == nil && (n >= 1000 || n <= -1000) {
		return formatThousands(n, locale)
	}
	return v
}

func localizeStepText(text, locale string) string {
	if locale != "id" {
		return text
	}
	s := text
	if m := enSuppoLine1Re.FindStringSubmatch(s); m != nil {
		s = fmt.Sprintf("Jika semua %s beroda 2: %s roda", m[1], m[2])
	} else if m := enSuppoLine2Re.FindStringSubmatch(s); m != nil {
		s = fmt.Sprintf("Kelebihan roda: %s rover", m[1])
	} else if m := enAgeDiffRe.FindStringSubmatch(s); m != nil {
		s = fmt.Sprintf("Selisih = %s tahun", m[1])
	}
	s = strings.ReplaceAll(s, "(no remainder)", "(tanpa sisa)")
	s = strings.ReplaceAll(s, "Area =", "Luas =")
	s = strings.ReplaceAll(s, "Perimeter =", "Keliling =")
	s = strings.ReplaceAll(s, "LCM(", "KPK(")
	s = strings.ReplaceAll(s, "km/h", "km/jam")
	s = remainderRe.ReplaceAllString(s, "$1 sisa $2")
	s = hourMinuteRe.ReplaceAllString(s, "$1 jam $2 menit")
	s = widthVarRe.ReplaceAllString(s, "Lebar = ")
	s = perimeterVarRe.ReplaceAllString(s, "Keliling = ")
	s = wordLiterRe.ReplaceAllString(s, "liter")
	s = wordUnitRe.ReplaceAllString(s, "satuan")
	s = toDecimalLocale(s, "id")
	return s
}

// needsRegrouping reports whether a − b borrows in at least one place-value column.
func needsRegrouping(a, b int) bool {
	for ; b > 0; a, b = a/10, b/10 {
		if a%10 < b%10 {
			return true
		}
	}
	return false
}

// teachesLessonConcept rejects generated problems that never use the strategy the lesson
// title promises, so the example actually shows it.
func teachesLessonConcept(lessonCode string, prob mathengine.GeneratedProblem) bool {
	switch lessonCode {
	case "g2-a1k-l7": // "Column Subtraction with Borrowing"
		nums := idNumRe.FindAllString(prob.Solution.Steps[0].Text, 2)
		if len(nums) < 2 {
			return false
		}
		a, errA := strconv.Atoi(nums[0])
		b, errB := strconv.Atoi(nums[1])
		return errA == nil && errB == nil && needsRegrouping(a, b)
	default:
		return true
	}
}

func shapeDisplayName(code, locale string) (name string, sides int, corners int) {
	switch code {
	case "triangle":
		if locale == "id" {
			return "segitiga", 3, 3
		}
		return "triangle", 3, 3
	case "square":
		if locale == "id" {
			return "persegi", 4, 4
		}
		return "square", 4, 4
	case "rectangle":
		if locale == "id" {
			return "persegi panjang", 4, 4
		}
		return "rectangle", 4, 4
	case "pentagon":
		if locale == "id" {
			return "segi lima", 5, 5
		}
		return "pentagon", 5, 5
	case "hexagon":
		if locale == "id" {
			return "segi enam", 6, 6
		}
		return "hexagon", 6, 6
	case "circle":
		if locale == "id" {
			return "lingkaran", 0, 0
		}
		return "circle", 0, 0
	default:
		return code, 0, 0
	}
}

func enrichSteps(lessonCode, locale string, prob mathengine.GeneratedProblem, baseSteps []WorkedExampleStep) []WorkedExampleStep {
	if len(baseSteps) != 1 {
		return baseSteps
	}
	txt := strings.TrimSpace(baseSteps[0].Text)
	switch lessonCode {
	case "g1-mm-l1":
		if prob.Question.Diagram != nil {
			hrV, hrOK := prob.Question.Diagram.Params["hour"]
			mnV, mnOK := prob.Question.Diagram.Params["minute"]
			if hrOK && mnOK && hrV != nil && mnV != nil {
				hr := fmt.Sprint(hrV)
				mn := fmt.Sprint(mnV)
				if mn == "0" || mn == "00" {
					if locale == "id" {
						baseSteps[0].Text = fmt.Sprintf("Jarum pendek menunjuk angka %s dan jarum panjang di angka 12 (00 menit), sehingga jam menunjukkan %s:00.", hr, hr)
					} else {
						baseSteps[0].Text = fmt.Sprintf("The short hand points to %s and the long hand points to 12 (00 minutes), so the time is %s:00.", hr, hr)
					}
				} else {
					if locale == "id" {
						baseSteps[0].Text = fmt.Sprintf("Jarum pendek di antara angka %s dan berikutnya, jarum panjang di angka 6 (%s menit), sehingga jam menunjukkan %s:%s.", hr, mn, hr, mn)
					} else {
						baseSteps[0].Text = fmt.Sprintf("The short hand is past %s and the long hand points to 6 (%s minutes), so the time is %s:%s.", hr, mn, hr, mn)
					}
				}
			}
		}
	case "g2-tm-l2":
		if prob.Question.Diagram != nil {
			hrV, hrOK := prob.Question.Diagram.Params["hour"]
			mnV, mnOK := prob.Question.Diagram.Params["minute"]
			if hrOK && mnOK && hrV != nil && mnV != nil {
				hr := fmt.Sprint(hrV)
				mnStr := fmt.Sprint(mnV)
				mn, err := strconv.Atoi(mnStr)
				if err == nil {
					if mn == 0 {
						if locale == "id" {
							baseSteps[0].Text = fmt.Sprintf("Jarum jam menunjukkan pukul %s. Jarum menit di angka 12: 0 menit, jadi pukul %s:00.", hr, hr)
						} else {
							baseSteps[0].Text = fmt.Sprintf("The hour hand shows %s. The minute hand points to 12: 0 minutes, so the time is %s:00.", hr, hr)
						}
					} else {
						mark := mn / 5
						if mark == 0 {
							mark = 12
						}
						if locale == "id" {
							baseSteps[0].Text = fmt.Sprintf("Jarum jam menunjukkan pukul %s. Jarum menit di angka %d: %d × 5 = %02d menit, jadi pukul %s:%02d.", hr, mark, mark, mn, hr, mn)
						} else {
							baseSteps[0].Text = fmt.Sprintf("The hour hand shows %s. The minute hand points to %d: %d × 5 = %02d minutes, so the time is %s:%02d.", hr, mark, mark, mn, hr, mn)
						}
					}
				}
			}
		}
	case "g1-sh-l2":
		if prob.Question.Diagram != nil {
			shapeV, shapeOK := prob.Question.Diagram.Params["shape"]
			if shapeOK && shapeV != nil {
				code := fmt.Sprint(shapeV)
				name, sides, corners := shapeDisplayName(code, locale)
				if sides > 0 {
					if locale == "id" {
						baseSteps[0].Text = fmt.Sprintf("Hitung pada gambar: bangun memiliki %d sisi lurus dan %d sudut, jadi ini adalah %s.", sides, corners, name)
					} else {
						baseSteps[0].Text = fmt.Sprintf("Count on the diagram: the shape has %d straight sides and %d corners, so it is a %s.", sides, corners, name)
					}
				} else if code == "circle" {
					if locale == "id" {
						baseSteps[0].Text = "Bangun ini memiliki satu sisi lengkung tanpa sudut, jadi ini adalah lingkaran."
					} else {
						baseSteps[0].Text = "This shape has one curved edge and no corners, so it is a circle."
					}
				}
			}
		}
	case "g1-n10-l5":
		if m := enNumWordRe.FindStringSubmatch(txt); m != nil {
			if locale == "id" {
				baseSteps[0].Text = fmt.Sprintf("Angka %s dibaca dalam kata sebagai \"%s\".", m[1], m[2])
			} else {
				baseSteps[0].Text = fmt.Sprintf("The numeral %s is written in words as \"%s\".", m[1], m[2])
			}
		}
	case "g1-wn-l4":
		nums := idNumRe.FindAllString(prob.Question.Stem, -1)
		if len(nums) >= 2 && strings.Contains(txt, "→") {
			if locale == "id" {
				baseSteps[0].Text = fmt.Sprintf("Urutkan dari terkecil ke terbesar: %s. Nilai paling kanan adalah yang terbesar.", strings.ReplaceAll(txt, " → ", " → terbesar "))
			} else {
				baseSteps[0].Text = fmt.Sprintf("Order from smallest to greatest: %s. The rightmost value is the greatest.", strings.ReplaceAll(txt, " → ", " → greatest "))
			}
		}
	case "g2-a1k-l2":
		if strings.Contains(txt, ">") {
			parts := strings.Split(txt, ">")
			greatest := strings.TrimSpace(parts[0])
			if locale == "id" {
				baseSteps[0].Text = fmt.Sprintf("Bandingkan ratusan, puluhan, lalu satuan: %s. Jadi bilangan terbesar adalah %s.", txt, greatest)
			} else {
				baseSteps[0].Text = fmt.Sprintf("Compare hundreds, tens, then ones: %s. Therefore the greatest number is %s.", txt, greatest)
			}
		}
	case "g2-a1k-l5", "g3-n10k-l1", "g4-fm-l5":
		if m := enRoundRe.FindStringSubmatch(txt); m != nil {
			fromN, _ := strconv.Atoi(m[1])
			toN, _ := strconv.Atoi(m[2])
			placeEN, placeID, checkEN, checkID := "tens", "puluhan", "ones", "satuan"
			digit := fromN % 10
			if lessonCode == "g3-n10k-l1" {
				placeEN, placeID, checkEN, checkID = "hundreds", "ratusan", "tens", "puluhan"
				digit = (fromN / 10) % 10
			} else if lessonCode == "g4-fm-l5" {
				placeEN, placeID, checkEN, checkID = "thousands", "ribuan", "hundreds", "ratusan"
				digit = (fromN / 100) % 10
			}
			dirEN, dirID := "round down", "bulatkan ke bawah"
			if digit >= 5 {
				dirEN, dirID = "round up", "bulatkan ke atas"
			}
			if locale == "id" {
				baseSteps[0].Text = fmt.Sprintf("Lihat angka %s pada %s yaitu %d, sehingga kita %s ke %s terdekat: %s.",
					checkID, formatThousands(int64(fromN), "id"), digit, dirID, placeID, formatThousands(int64(toN), "id"))
			} else {
				baseSteps[0].Text = fmt.Sprintf("Check the %s digit of %s, which is %d, so we %s to the nearest %s: %s.",
					checkEN, formatThousands(int64(fromN), "en"), digit, dirEN, placeEN, formatThousands(int64(toN), "en"))
			}
		}
	case "g2-fr-l1":
		if prob.Question.Diagram != nil {
			// fraction_bar diagrams carry the shaded/total parts as numerator/denominator.
			numV, numOK := prob.Question.Diagram.Params["numerator"]
			denV, denOK := prob.Question.Diagram.Params["denominator"]
			if numOK && denOK && numV != nil && denV != nil {
				shaded := fmt.Sprint(numV)
				total := fmt.Sprint(denV)
				simplified := prob.Solution.CorrectAnswers["numerator"] + "/" + prob.Solution.CorrectAnswers["denominator"]
				fraction := shaded + "/" + total
				if simplified != fraction {
					fraction += " = " + simplified
				}
				if locale == "id" {
					baseSteps[0].Text = fmt.Sprintf("Ada %s bagian yang diarsir dari %s bagian sama besar, sehingga pecahannya %s.", shaded, total, fraction)
				} else {
					baseSteps[0].Text = fmt.Sprintf("There are %s shaded parts out of %s equal parts, so the fraction is %s.", shaded, total, fraction)
				}
			}
		}
	case "g2-fr-l5":
		num := prob.Solution.CorrectAnswers["numerator"]
		if num == "" {
			num = prob.Solution.CorrectAnswers["num"]
		}
		den := prob.Solution.CorrectAnswers["denominator"]
		if den == "" {
			den = prob.Solution.CorrectAnswers["den"]
		}
		if num != "" && den != "" {
			if locale == "id" {
				baseSteps[0].Text = fmt.Sprintf("Bagian yang dimakan (%s) menjadi pembilang dan total bagian (%s) menjadi penyebut: %s/%s.", num, den, num, den)
			} else {
				baseSteps[0].Text = fmt.Sprintf("The eaten slices (%s) form the numerator and the total equal slices (%s) form the denominator: %s/%s.", num, den, num, den)
			}
		}
	case "g3-ag-l1":
		nums := idNumRe.FindAllString(txt, -1)
		if len(nums) >= 1 {
			deg, _ := strconv.Atoi(nums[0])
			if deg < 90 {
				if locale == "id" {
					baseSteps[0].Text = fmt.Sprintf("%d° lebih kecil dari 90°, jadi termasuk sudut lancip.", deg)
				} else {
					baseSteps[0].Text = fmt.Sprintf("%d° is less than 90°, so it is an acute angle.", deg)
				}
			} else if deg == 90 {
				if locale == "id" {
					baseSteps[0].Text = "Besar sudut tepat 90°, jadi termasuk sudut siku-siku."
				} else {
					baseSteps[0].Text = "The angle measures exactly 90°, so it is a right angle."
				}
			} else {
				if locale == "id" {
					baseSteps[0].Text = fmt.Sprintf("%d° berada di antara 90° dan 180°, jadi termasuk sudut tumpul.", deg)
				} else {
					baseSteps[0].Text = fmt.Sprintf("%d° is between 90° and 180°, so it is an obtuse angle.", deg)
				}
			}
		}
	case "g4-dec-l4":
		ans := toDecimalLocale(strings.TrimSpace(txt), locale)
		if strings.Contains(prob.Question.Stem, "hundredths") || strings.Contains(prob.Question.Stem, "perseratusan") {
			if locale == "id" {
				baseSteps[0].Text = fmt.Sprintf("Angka di tempat perseratusan bernilai dikali 0,01, sehingga nilainya adalah %s.", ans)
			} else {
				baseSteps[0].Text = fmt.Sprintf("A digit in the hundredths place represents multiples of 0.01, so its value is %s.", ans)
			}
		} else {
			if locale == "id" {
				baseSteps[0].Text = fmt.Sprintf("Angka di tempat persepuluhan bernilai dikali 0,1, sehingga nilainya adalah %s.", ans)
			} else {
				baseSteps[0].Text = fmt.Sprintf("A digit in the tenths place represents multiples of 0.1, so its value is %s.", ans)
			}
		}
	case "g4-dec-l5":
		if m := enDecRoundRe.FindStringSubmatch(txt); m != nil {
			fromS := toDecimalLocale(m[1], locale)
			toS := toDecimalLocale(m[2], locale)
			lastDigit := m[1][len(m[1])-1:]
			d, _ := strconv.Atoi(lastDigit)
			dirEN, dirID := "keep the tenths digit the same", "tetapkan angka persepuluhan"
			if d >= 5 {
				dirEN, dirID = "round the tenths digit up by 1", "bulatkan angka persepuluhan naik 1"
			}
			if locale == "id" {
				baseSteps[0].Text = fmt.Sprintf("Lihat angka perseratusan pada %s yaitu %d, maka %s sehingga menjadi %s.", fromS, d, dirID, toS)
			} else {
				baseSteps[0].Text = fmt.Sprintf("Look at the hundredths digit of %s, which is %d, so %s to get %s.", fromS, d, dirEN, toS)
			}
		}
	case "g4-fm-l1":
		if m := enLCMRe.FindStringSubmatch(txt); m != nil {
			a, _ := strconv.Atoi(m[1])
			b, _ := strconv.Atoi(m[2])
			lcm, _ := strconv.Atoi(m[3])
			if locale == "id" {
				baseSteps[0].Text = fmt.Sprintf("Kelipatan %d: %s. Kelipatan %d: %s. Kelipatan persekutuan terkecil (KPK) = %d.", a, listMultiplesUpTo(a, lcm), b, listMultiplesUpTo(b, lcm), lcm)
			} else {
				baseSteps[0].Text = fmt.Sprintf("Multiples of %d: %s. Multiples of %d: %s. Least common multiple (LCM) = %d.", a, listMultiplesUpTo(a, lcm), b, listMultiplesUpTo(b, lcm), lcm)
			}
		}
	case "g4-fm-l2":
		if m := enFactorsRe.FindStringSubmatch(txt); m != nil {
			n, _ := strconv.Atoi(m[1])
			factors := listPositiveFactors(n)
			parts := make([]string, len(factors))
			for i, f := range factors {
				parts[i] = strconv.Itoa(f)
			}
			if locale == "id" {
				baseSteps[0].Text = fmt.Sprintf("Faktor positif dari %d: %s → seluruhnya ada %d faktor.", n, strings.Join(parts, ", "), len(factors))
			} else {
				baseSteps[0].Text = fmt.Sprintf("Positive factors of %d: %s → %d factors in total.", n, strings.Join(parts, ", "), len(factors))
			}
		}
	case "g4-fm-l4":
		if m := enPrimeRe.FindStringSubmatch(txt); m != nil {
			if locale == "id" {
				baseSteps[0].Text = fmt.Sprintf("%s hanya memiliki tepat 2 faktor (1 dan %s sendiri), sehingga %s adalah bilangan prima.", m[1], m[1], m[1])
			} else {
				baseSteps[0].Text = fmt.Sprintf("%s has exactly 2 factors (1 and %s itself), so %s is a prime number.", m[1], m[1], m[1])
			}
		}
	case "g5-aa-l5":
		nums := idNumRe.FindAllString(txt, -1)
		if len(nums) >= 1 {
			if locale == "id" {
				baseSteps[0].Text = fmt.Sprintf("Sudut yang bertolak belakang selalu sama besar, sehingga sudut pasangannya juga %s°.", nums[0])
			} else {
				baseSteps[0].Text = fmt.Sprintf("Vertically opposite angles are always equal, so the opposite angle also measures %s°.", nums[0])
			}
		}
	}
	return baseSteps
}
