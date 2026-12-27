package mathengine

import (
	"fmt"
	"math/rand"
)

type placeValueSpec struct {
	Number     int
	Digits     int
	PlaceIndex int
	Digit      int
	PlaceValue int
	Answer     int
}

var placeValueNames = []LocaleText{
	{EN: "ones", ID: "satuan"},
	{EN: "tens", ID: "puluhan"},
	{EN: "hundreds", ID: "ratusan"},
	{EN: "thousands", ID: "ribuan"},
	{EN: "ten thousands", ID: "puluh ribuan"},
	{EN: "hundred thousands", ID: "ratus ribuan"},
	{EN: "millions", ID: "jutaan"},
}

// generatePlaceValueSpec picks a target place and a target digit (1..9), then
// fills every other place with digits excluding the target digit so the asked
// digit appears exactly once in the number. The highest place can never be 0.
func generatePlaceValueSpec(rng *rand.Rand, digits int) placeValueSpec {
	if digits < 1 {
		digits = 1
	}
	placeIndex := rng.Intn(digits)
	targetDigit := 1 + rng.Intn(9)

	numberDigits := make([]int, digits)
	targetPosition := digits - 1 - placeIndex
	for i := digits - 1; i >= 0; i-- {
		if i == targetPosition {
			numberDigits[i] = targetDigit
			continue
		}
		minDigit := 0
		if i == 0 {
			minDigit = 1
		}
		allowed := make([]int, 0, 9)
		for d := minDigit; d <= 9; d++ {
			if d != targetDigit {
				allowed = append(allowed, d)
			}
		}
		numberDigits[i] = allowed[rng.Intn(len(allowed))]
	}

	number := 0
	for _, d := range numberDigits {
		number = number*10 + d
	}

	placeValue := 1
	for i := 0; i < placeIndex; i++ {
		placeValue *= 10
	}

	return placeValueSpec{
		Number:     number,
		Digits:     digits,
		PlaceIndex: placeIndex,
		Digit:      targetDigit,
		PlaceValue: placeValue,
		Answer:     targetDigit * placeValue,
	}
}

func (s placeValueSpec) Hint() LocaleText {
	name := placeValueNames[s.PlaceIndex]
	return LocaleText{
		EN: fmt.Sprintf("The digit %d is in the %s place, so its value is %d × %d = %d.", s.Digit, name.EN, s.Digit, s.PlaceValue, s.Answer),
		ID: fmt.Sprintf("Angka %d berada pada tempat %s, sehingga nilainya %d × %d = %d.", s.Digit, name.ID, s.Digit, s.PlaceValue, s.Answer),
	}
}

func (s placeValueSpec) Step() LocaleText {
	name := placeValueNames[s.PlaceIndex]
	return LocaleText{
		EN: fmt.Sprintf("The digit %d is in the %s place: %d × %d = %d.", s.Digit, name.EN, s.Digit, s.PlaceValue, s.Answer),
		ID: fmt.Sprintf("Angka %d berada pada tempat %s: %d × %d = %d.", s.Digit, name.ID, s.Digit, s.PlaceValue, s.Answer),
	}
}
