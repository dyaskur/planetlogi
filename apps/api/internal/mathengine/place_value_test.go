package mathengine

import (
	"fmt"
	"regexp"
	"strconv"
	"strings"
	"testing"
)

func TestPlaceValueTemplatesHaveUniqueTargetDigitsAndVariedPlaces(t *testing.T) {
	enStemRe := regexp.MustCompile(`digit (\d) in (?:the number )?(\d+)\?`)
	idStemRe := regexp.MustCompile(`angka (\d) pada bilangan (\d+)\?`)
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
		return digit, m[2]
	}

	for _, tc := range cases {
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

			product := fmt.Sprintf("%d × %d = %d", digit, placeValue, expected)
			for _, locale := range []struct {
				name  string
				prob  GeneratedProblem
				place string
			}{
				{name: "en", prob: enProb, place: enPlaces[placeIndex]},
				{name: "id", prob: idProb, place: idPlaces[placeIndex]},
			} {
				if len(locale.prob.Question.Hints) == 0 {
					t.Fatalf("%s seed %d: %s has no hints", tc.code, seed, locale.name)
				}
				hint := locale.prob.Question.Hints[0]
				if !strings.Contains(hint, locale.place) {
					t.Fatalf("%s seed %d: %s hint %q does not mention place %q", tc.code, seed, locale.name, hint, locale.place)
				}
				if !strings.Contains(hint, product) {
					t.Fatalf("%s seed %d: %s hint %q does not contain %q", tc.code, seed, locale.name, hint, product)
				}
				if len(locale.prob.Solution.Steps) == 0 {
					t.Fatalf("%s seed %d: %s has no worked solution steps", tc.code, seed, locale.name)
				}
				step := locale.prob.Solution.Steps[0].Text
				if !strings.Contains(step, locale.place) {
					t.Fatalf("%s seed %d: %s step %q does not mention place %q", tc.code, seed, locale.name, step, locale.place)
				}
				if !strings.Contains(step, product) {
					t.Fatalf("%s seed %d: %s step %q does not contain %q", tc.code, seed, locale.name, step, product)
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
