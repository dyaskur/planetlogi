package mathengine

import (
	"fmt"
	"math/rand"
	"strconv"
	"strings"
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

func formatLocaleInt(n int, locale string) string {
	neg := n < 0
	if neg {
		n = -n
	}
	raw := strconv.Itoa(n)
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

func (s placeValueSpec) Hint() LocaleText {
	name := placeValueNames[s.PlaceIndex]
	return LocaleText{
		EN: fmt.Sprintf("Find which place the digit %d holds: it is in the %s place (worth %s each).", s.Digit, name.EN, formatLocaleInt(s.PlaceValue, "en")),
		ID: fmt.Sprintf("Perhatikan nilai tempat angka %d: angka ini berada pada tempat %s (masing-masing bernilai %s).", s.Digit, name.ID, formatLocaleInt(s.PlaceValue, "id")),
	}
}

func (s placeValueSpec) Step() LocaleText {
	name := placeValueNames[s.PlaceIndex]
	return LocaleText{
		EN: fmt.Sprintf("The digit %d is in the %s place: %d × %s = %s.", s.Digit, name.EN, s.Digit, formatLocaleInt(s.PlaceValue, "en"), formatLocaleInt(s.Answer, "en")),
		ID: fmt.Sprintf("Angka %d berada pada tempat %s: %d × %s = %s.", s.Digit, name.ID, s.Digit, formatLocaleInt(s.PlaceValue, "id"), formatLocaleInt(s.Answer, "id")),
	}
}
