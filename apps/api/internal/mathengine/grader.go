package mathengine

import (
	"fmt"
	"math"
	"math/big"
	"regexp"
	"sort"
	"strconv"
	"strings"
)

// Grade evaluates student answers authoritatively on the server.
// Handles English (3.5) and Indonesian (3,5) decimal separators, whitespace,
// equivalent fractions (e.g., 2/4 == 1/2), and multi-part boxes cleanly.
func Grade(problem GeneratedProblem, submitted map[string]string) GradeResult {
	expected := problem.Solution.CorrectAnswers
	if len(expected) == 0 {
		return GradeResult{
			IsCorrect:      false,
			CorrectAnswers: expected,
			WorkedSolution: problem.Solution,
		}
	}

	if problem.GradingStrategy == "equivalent_fraction" {
		want, okWant := fractionFields(expected)
		got, okGot := fractionFields(submitted)
		return GradeResult{
			IsCorrect:      okWant && okGot && want.Cmp(got) == 0,
			CorrectAnswers: expected,
			WorkedSolution: problem.Solution,
		}
	}

	if problem.GradingStrategy == "reduced_fraction" {
		want, okWant := fractionFields(expected)
		got, okGot := fractionFields(submitted)
		isReduced := false
		if okGot {
			num, okNum := new(big.Int).SetString(strings.TrimSpace(submitted["numerator"]), 10)
			den, okDen := new(big.Int).SetString(strings.TrimSpace(submitted["denominator"]), 10)
			if okNum && okDen && den.Sign() > 0 {
				absNum := new(big.Int).Abs(num)
				g := new(big.Int).GCD(nil, nil, absNum, den)
				isReduced = g.Cmp(big.NewInt(1)) == 0
			}
		}
		return GradeResult{
			IsCorrect:      okWant && okGot && want.Cmp(got) == 0 && isReduced,
			CorrectAnswers: expected,
			WorkedSolution: problem.Solution,
		}
	}

	if problem.OrderIndep && len(expected) > 1 {
		expVals := make([]string, 0, len(expected))
		subVals := make([]string, 0, len(expected))
		for k, v := range expected {
			expVals = append(expVals, normalizeToken(v))
			subVals = append(subVals, normalizeToken(submitted[k]))
		}
		sort.Strings(expVals)
		sort.Strings(subVals)
		ok := true
		for i := range expVals {
			if !valuesEqual(problem.GradingStrategy, expVals[i], subVals[i], problem.Tolerance) {
				ok = false
				break
			}
		}
		return GradeResult{
			IsCorrect:      ok,
			CorrectAnswers: expected,
			WorkedSolution: problem.Solution,
		}
	}

	allCorrect := true
	for key, expVal := range expected {
		subVal := submitted[key]
		if !valuesEqual(problem.GradingStrategy, expVal, subVal, problem.Tolerance) {
			allCorrect = false
			break
		}
	}

	return GradeResult{
		IsCorrect:      allCorrect,
		CorrectAnswers: expected,
		WorkedSolution: problem.Solution,
	}
}

func fractionFields(fields map[string]string) (*big.Rat, bool) {
	num, okNum := new(big.Int).SetString(strings.TrimSpace(fields["numerator"]), 10)
	den, okDen := new(big.Int).SetString(strings.TrimSpace(fields["denominator"]), 10)
	if !okNum || !okDen || den.Sign() == 0 {
		return nil, false
	}
	return new(big.Rat).SetFrac(num, den), true
}

func valuesEqual(strategy, expected, submitted string, tolerance float64) bool {
	expClean := normalizeToken(expected)
	subClean := normalizeToken(submitted)
	if subClean == "" {
		return false
	}

	switch strategy {
	case "fraction_equiv":
		return fractionsEqual(expClean, subClean)
	case "text_exact", "mcq":
		return strings.EqualFold(expClean, subClean)
	default: // exact_numeric
		expNum, err1 := parseLocaleNumber(expClean)
		subNum, err2 := parseLocaleNumber(subClean)
		tol := tolerance
		if tol <= 0 {
			tol = 1e-9
		}
		// Decimal reading keeps priority. That means trailing zeros such as
		// "2.000" are still decimal-equivalent to 2 for small whole-number
		// answers, matching the grader's existing decimal behaviour.
		if err1 == nil && err2 == nil && math.Abs(expNum-subNum) <= tol {
			return true
		}
		// Grouped thousands are only considered when the expected value itself
		// is a whole number >= 1000. This keeps decimal answers unambiguous
		// (for example, "1.250" for 1.25 stays decimal 1.250).
		if err1 == nil && expNum >= 1000 && expNum == math.Trunc(expNum) {
			if groupedNum, ok := parseGroupedWholeNumber(subClean); ok {
				return math.Abs(expNum-groupedNum) <= tol
			}
		}
		if err1 != nil || err2 != nil {
			return strings.EqualFold(expClean, subClean)
		}
		return false
	}
}

func normalizeToken(s string) string {
	return strings.TrimSpace(strings.ReplaceAll(s, " ", ""))
}

// parseLocaleNumber accepts both dot (3.5) and comma (3,5) decimals safely.
func parseLocaleNumber(raw string) (float64, error) {
	s := normalizeToken(raw)
	if s == "" {
		return 0, fmt.Errorf("empty numeric input")
	}
	hasDot := strings.Contains(s, ".")
	hasComma := strings.Contains(s, ",")
	if hasDot && hasComma {
		return 0, fmt.Errorf("ambiguous separators")
	}
	if hasComma {
		s = strings.ReplaceAll(s, ",", ".")
	}
	return strconv.ParseFloat(s, 64)
}

var groupedWholeNumberPattern = regexp.MustCompile(`^\d{1,3}([.,]\d{3})+$`)

// parseGroupedWholeNumber accepts correctly grouped thousands using one
// consistent separator throughout, and accepts either locale's separator
// ("2.000" and "2,000") so children can switch language without surprises.
// Badly grouped forms such as "20.00", "2.0000" and mixed "2,00.0" are rejected.
func parseGroupedWholeNumber(raw string) (float64, bool) {
	s := normalizeToken(raw)
	if !groupedWholeNumberPattern.MatchString(s) {
		return 0, false
	}
	if strings.Contains(s, ".") && strings.Contains(s, ",") {
		return 0, false
	}
	digits := strings.NewReplacer(".", "", ",", "").Replace(s)
	n, err := strconv.ParseFloat(digits, 64)
	if err != nil {
		return 0, false
	}
	return n, true
}

func fractionsEqual(expected, submitted string) bool {
	r1, ok1 := parseRat(expected)
	r2, ok2 := parseRat(submitted)
	if !ok1 || !ok2 {
		return false
	}
	return r1.Cmp(r2) == 0
}

// parseRat parses integers ("3"), simple fractions ("2/4"), decimals ("0.5" / "0,5"),
// or mixed numbers ("1_1/2" or "1+1/2").
func parseRat(s string) (*big.Rat, bool) {
	s = strings.TrimSpace(s)
	if s == "" {
		return nil, false
	}
	if strings.Contains(s, "_") {
		parts := strings.SplitN(s, "_", 2)
		whole, okW := new(big.Rat).SetString(parts[0])
		frac, okF := new(big.Rat).SetString(parts[1])
		if !okW || !okF {
			return nil, false
		}
		return new(big.Rat).Add(whole, frac), true
	}
	if !strings.Contains(s, "/") && strings.Contains(s, ",") {
		s = strings.ReplaceAll(s, ",", ".")
	}
	r, ok := new(big.Rat).SetString(s)
	return r, ok
}
