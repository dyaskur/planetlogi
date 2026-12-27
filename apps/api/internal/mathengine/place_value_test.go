package mathengine

import (
	"fmt"
	"math/rand"
	"reflect"
	"regexp"
	"strconv"
	"strings"
	"testing"
)

func testFormatLocaleInt(n int, locale string) string {
	raw := strconv.Itoa(n)
	if len(raw) <= 3 {
		return raw
	}
	sep := ","
	if locale == "id" {
		sep = "."
	}
	var parts []string
	for len(raw) > 3 {
		parts = append([]string{raw[len(raw)-3:]}, parts...)
		raw = raw[:len(raw)-3]
	}
	parts = append([]string{raw}, parts...)
	return strings.Join(parts, sep)
}

func TestPlaceValueTemplatesHaveUniqueTargetDigitsAndVariedPlaces(t *testing.T) {
	enStemRe := regexp.MustCompile(`digit (\d) in (?:the number )?([\d,.]+)\?`)
	idStemRe := regexp.MustCompile(`angka (\d) pada bilangan ([\d,.]+)\?`)
	enPlaces := []string{"ones", "tens", "hundreds", "thousands", "ten thousands", "hundred thousands", "millions"}
	idPlaces := []string{"satuan", "puluhan", "ratusan", "ribuan", "puluh ribuan", "ratus ribuan", "jutaan"}

	cases := []struct {
		code       string
		digitCount int
	}{
		{code: "g3_place_value_10000", digitCount: 4},
		{code: "g4_place_value_100k", digitCount: 5},
		{code: "g5_millions_place_value", digitCount: 7},
	}

	parseStem := func(locale, stem string, re *regexp.Regexp) (digit int, number string) {
		m := re.FindStringSubmatch(stem)
		if m == nil {
			t.Fatalf("unexpected %s stem %q", locale, stem)
		}
		digit, err := strconv.Atoi(m[1])
		if err != nil {
			t.Fatalf("invalid %s asked digit %q in stem %q: %v", locale, m[1], stem, err)
		}
		sep := ","
		if locale == "id" {
			sep = "."
		}
		return digit, strings.ReplaceAll(m[2], sep, "")
	}

	for _, tc := range cases {
		if got := CurrentTemplateVersion(tc.code); got != 2 {
			t.Fatalf("%s: CurrentTemplateVersion = %d, want 2", tc.code, got)
		}
		placesSeen := map[int]bool{}
		targetDigitsSeen := map[int]bool{}
		numberDigitsSeen := map[rune]bool{}

		for seed := int64(1); seed <= 2000; seed++ {
			enProb, ok := GenerateByCode(tc.code, seed, "en")
			if !ok {
				t.Fatalf("%s: not registered", tc.code)
			}
			idProb, ok := GenerateByCode(tc.code, seed, "id")
			if !ok {
				t.Fatalf("%s: not registered for id", tc.code)
			}

			enDigit, enNumberStr := parseStem("en", enProb.Question.Stem, enStemRe)
			idDigit, idNumberStr := parseStem("id", idProb.Question.Stem, idStemRe)

			if enNumberStr != idNumberStr {
				t.Fatalf("%s seed %d: EN number %s != ID number %s", tc.code, seed, enNumberStr, idNumberStr)
			}
			if enDigit != idDigit {
				t.Fatalf("%s seed %d: EN digit %d != ID digit %d", tc.code, seed, enDigit, idDigit)
			}
			numberStr := enNumberStr
			digit := enDigit

			if len(numberStr) != tc.digitCount {
				t.Fatalf("%s seed %d: number %s has %d digits, want %d", tc.code, seed, numberStr, len(numberStr), tc.digitCount)
			}
			if strings.HasPrefix(numberStr, "0") {
				t.Fatalf("%s seed %d: number %s has a leading zero", tc.code, seed, numberStr)
			}
			number, _ := strconv.Atoi(numberStr)
			for _, locale := range []struct {
				name string
				prob GeneratedProblem
			}{
				{name: "en", prob: enProb},
				{name: "id", prob: idProb},
			} {
				if !strings.Contains(locale.prob.Question.Stem, testFormatLocaleInt(number, locale.name)) {
					t.Fatalf("%s seed %d: %s stem %q does not use %s thousands separators", tc.code, seed, locale.name, locale.prob.Question.Stem, locale.name)
				}
			}

			for _, r := range numberStr {
				numberDigitsSeen[r] = true
			}

			digitStr := strconv.Itoa(digit)
			if occurrences := strings.Count(numberStr, digitStr); occurrences != 1 {
				t.Fatalf("%s seed %d: asked digit %d appears %d times in %s (want exactly once)", tc.code, seed, digit, occurrences, numberStr)
			}

			index := strings.Index(numberStr, digitStr)
			placeIndex := len(numberStr) - 1 - index
			placeValue := 1
			for i := 0; i < placeIndex; i++ {
				placeValue *= 10
			}
			expected := digit * placeValue
			expectedStr := strconv.Itoa(expected)

			if got := enProb.Solution.CorrectAnswers["answer"]; got != expectedStr {
				t.Fatalf("%s seed %d: EN answer %q, want %q (%d × %d in %s)", tc.code, seed, got, expectedStr, digit, placeValue, numberStr)
			}
			if got := idProb.Solution.CorrectAnswers["answer"]; got != expectedStr {
				t.Fatalf("%s seed %d: ID answer %q, want %q (%d × %d in %s)", tc.code, seed, got, expectedStr, digit, placeValue, numberStr)
			}

			correct := Grade(enProb, map[string]string{"answer": expectedStr})
			if !correct.IsCorrect {
				t.Fatalf("%s seed %d: Grade rejected correct answer %s for %s", tc.code, seed, expectedStr, numberStr)
			}
			wrong := Grade(enProb, map[string]string{"answer": strconv.Itoa(expected + 1)})
			if wrong.IsCorrect {
				t.Fatalf("%s seed %d: Grade accepted wrong answer %d for %s", tc.code, seed, expected+1, numberStr)
			}

			for _, locale := range []struct {
				name  string
				prob  GeneratedProblem
				place string
			}{
				{name: "en", prob: enProb, place: enPlaces[placeIndex]},
				{name: "id", prob: idProb, place: idPlaces[placeIndex]},
			} {
				placeName := locale.place
				formattedPlaceValue := testFormatLocaleInt(placeValue, locale.name)
				formattedAnswer := testFormatLocaleInt(expected, locale.name)
				product := fmt.Sprintf("%d × %s = %s", digit, formattedPlaceValue, formattedAnswer)

				if len(locale.prob.Question.Hints) == 0 {
					t.Fatalf("%s seed %d: %s has no hints", tc.code, seed, locale.name)
				}
				hint := locale.prob.Question.Hints[0]
				if !strings.Contains(hint, placeName) {
					t.Fatalf("%s seed %d: %s hint %q does not mention place %q", tc.code, seed, locale.name, hint, placeName)
				}
				if !strings.Contains(hint, formattedPlaceValue) {
					t.Fatalf("%s seed %d: %s hint %q does not mention place value %s", tc.code, seed, locale.name, hint, formattedPlaceValue)
				}
				if strings.Contains(hint, "=") {
					t.Fatalf("%s seed %d: %s hint %q leaks the equation/answer", tc.code, seed, locale.name, hint)
				}

				if len(locale.prob.Solution.Steps) == 0 {
					t.Fatalf("%s seed %d: %s has no worked solution steps", tc.code, seed, locale.name)
				}
				step := locale.prob.Solution.Steps[0].Text
				if !strings.Contains(step, placeName) {
					t.Fatalf("%s seed %d: %s step %q does not mention place %q", tc.code, seed, locale.name, step, placeName)
				}
				if !strings.Contains(step, product) {
					t.Fatalf("%s seed %d: %s step %q does not contain %q", tc.code, seed, locale.name, step, product)
				}
				if placeValue >= 1000 {
					sep := ","
					if locale.name == "id" {
						sep = "."
					}
					if !strings.Contains(hint, sep) {
						t.Fatalf("%s seed %d: %s hint %q lacks locale thousands separator %q", tc.code, seed, locale.name, hint, sep)
					}
					if !strings.Contains(step, sep) {
						t.Fatalf("%s seed %d: %s step %q lacks locale thousands separator %q", tc.code, seed, locale.name, step, sep)
					}
				}
			}

			placesSeen[placeIndex] = true
			targetDigitsSeen[digit] = true
		}

		for place := 0; place < tc.digitCount; place++ {
			if !placesSeen[place] {
				t.Errorf("%s: place index %d (%s) never asked across 2,000 seeds", tc.code, place, enPlaces[place])
			}
		}
		for d := 1; d <= 9; d++ {
			if !targetDigitsSeen[d] {
				t.Errorf("%s: target digit %d never asked across 2,000 seeds", tc.code, d)
			}
		}
		for _, r := range []rune{'0', '9'} {
			if !numberDigitsSeen[r] {
				t.Errorf("%s: digit %c never appears in generated numbers across 2,000 seeds", tc.code, r)
			}
		}
	}
}

func legacyPlaceValueReference(code string, seed int64, locale string) GeneratedProblem {
	rng := rand.New(rand.NewSource(seed))
	switch code {
	case "g3_place_value_10000":
		th := 1 + rng.Intn(8)
		pickOther := func() int {
			d := rng.Intn(9)
			if d >= th {
				return d + 1
			}
			return d
		}
		h := pickOther()
		if h == 0 {
			h = pickOther()
		}
		t := pickOther()
		o := pickOther()
		num := th*1000 + h*100 + t*10 + o
		ans := th * 1000
		stem := LocaleText{
			EN: fmt.Sprintf("What is the value of the digit %d in the number %d?", th, num),
			ID: fmt.Sprintf("Berapa nilai angka %d pada bilangan %d?", th, num),
		}.For(locale)
		return buildSingleNumeric("g3_place_value_10000", seed, 3, "num-place-value-10000",
			LocaleText{EN: "Place Value up to 10,000", ID: "Nilai Tempat sampai 10.000"}, "SINGAPORE_MOE", 2, "", LocaleText{},
			locale, stem, fmt.Sprintf("%d", ans), "",
			[]string{LocaleText{EN: "The first digit of a 4-digit number stands for thousands.", ID: "Angka paling depan pada bilangan 4 angka menempati ribuan."}.For(locale)}, nil,
			[]SolutionStep{{Text: fmt.Sprintf("%d × 1000 = %d", th, ans)}})
	case "g4_place_value_100k":
		tenTh := 1 + rng.Intn(8)
		pickOther := func() int {
			d := rng.Intn(9)
			if d >= tenTh {
				return d + 1
			}
			return d
		}
		num := tenTh*10000 + pickOther()*1000 + pickOther()*100 + pickOther()*10 + pickOther()
		ans := tenTh * 10000
		stem := LocaleText{
			EN: fmt.Sprintf("What is the value of the digit %d in %d?", tenTh, num),
			ID: fmt.Sprintf("Berapa nilai angka %d pada bilangan %d?", tenTh, num),
		}.For(locale)
		return buildSingleNumeric("g4_place_value_100k", seed, 4, "num-place-value-100k",
			LocaleText{EN: "Place Value up to 100,000", ID: "Nilai Tempat sampai 100.000"}, "SINGAPORE_MOE", 2, "", LocaleText{},
			locale, stem, fmt.Sprintf("%d", ans), "",
			[]string{LocaleText{EN: "Count the digits to the right to see the place value.", ID: "Hitung banyak angka di sebelah kanannya untuk mengetahui nilai tempat."}.For(locale)}, nil,
			[]SolutionStep{{Text: fmt.Sprintf("%d × 10000 = %d", tenTh, ans)}})
	case "g5_millions_place_value":
		m := 2 + rng.Intn(7)
		pickOther := func() int {
			d := rng.Intn(9)
			if d >= m {
				return d + 1
			}
			return d
		}
		rest := pickOther()*100000 + pickOther()*10000 + pickOther()*1000 + pickOther()*100 + pickOther()*10 + pickOther()
		num := m*1000000 + rest
		ans := m * 1000000
		stem := LocaleText{
			EN: fmt.Sprintf("What is the value of the digit %d in %d?", m, num),
			ID: fmt.Sprintf("Berapa nilai angka %d pada bilangan %d?", m, num),
		}.For(locale)
		return buildSingleNumeric("g5_millions_place_value", seed, 5, "num-millions-pv",
			LocaleText{EN: "Numbers up to 10 Million", ID: "Bilangan sampai 10 Juta"}, "SINGAPORE_MOE", 2, "", LocaleText{},
			locale, stem, fmt.Sprintf("%d", ans), "",
			[]string{LocaleText{EN: "The millions place has 6 zeros after the digit.", ID: "Nilai tempat jutaan diikuti 6 angka di belakangnya."}.For(locale)}, nil,
			[]SolutionStep{{Text: fmt.Sprintf("%d × 1000000 = %d", m, ans)}})
	}
	panic("unknown place-value template: " + code)
}

func TestPlaceValueTemplateVersionsAndLegacyGenerators(t *testing.T) {
	if got := CurrentTemplateVersion("does_not_exist"); got != 0 {
		t.Fatalf("unknown template version = %d, want 0", got)
	}
	if got := CurrentTemplateVersion("g1_add_within_20"); got != 1 {
		t.Fatalf("unversioned template version = %d, want 1", got)
	}

	for _, code := range []string{"g3_place_value_10000", "g4_place_value_100k", "g5_millions_place_value"} {
		if got := CurrentTemplateVersion(code); got != 2 {
			t.Fatalf("%s: CurrentTemplateVersion = %d, want 2", code, got)
		}
		for _, locale := range []string{"en", "id"} {
			for seed := int64(1); seed <= 200; seed++ {
				ref := legacyPlaceValueReference(code, seed, locale)
				for _, version := range []int{0, 1} {
					got, ok := GenerateByCodeVersion(code, version, seed, locale)
					if !ok {
						t.Fatalf("%s seed %d locale %s: version %d failed", code, seed, locale, version)
					}
					if !reflect.DeepEqual(got, ref) {
						t.Fatalf("%s seed %d locale %s: version %d differs from exact legacy v1 output\ngot:  %+v\nwant: %+v", code, seed, locale, version, got, ref)
					}
				}
				v2, ok := GenerateByCodeVersion(code, 2, seed, locale)
				if !ok {
					t.Fatalf("%s seed %d locale %s: version 2 failed", code, seed, locale)
				}
				latest, ok := GenerateByCode(code, seed, locale)
				if !ok {
					t.Fatalf("%s seed %d locale %s: GenerateByCode failed", code, seed, locale)
				}
				if !reflect.DeepEqual(v2, latest) {
					t.Fatalf("%s seed %d locale %s: version 2 output differs from GenerateByCode", code, seed, locale)
				}
				if reflect.DeepEqual(ref, v2) {
					t.Fatalf("%s seed %d locale %s: expected legacy v1 output to differ from v2", code, seed, locale)
				}
			}
		}
	}
}
