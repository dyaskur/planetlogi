package mathengine

import (
	"errors"
	"fmt"
	"math"
	"math/big"
	"regexp"
	"sort"
	"strconv"
	"strings"
)

// ErrBlankAnswer reports a submission that omitted a required answer part or
// supplied only whitespace for it.
var ErrBlankAnswer = errors.New("blank answer")

// BlankAnswerKeys returns the expected answer parts whose submitted value is
// missing or whitespace-only, sorted for deterministic error messages.
func BlankAnswerKeys(problem GeneratedProblem, submitted map[string]string) []string {
	var keys []string
	for key := range problem.Solution.CorrectAnswers {
		if strings.TrimSpace(submitted[key]) == "" {
			keys = append(keys, key)
		}
	}
	sort.Strings(keys)
	return keys
}

// ValidateSubmission rejects single-question submissions where any expected
// answer part is missing or whitespace-only. Paper-level and draft flows must
// not call this so incomplete work can still be saved or submitted as a whole.
func ValidateSubmission(problem GeneratedProblem, submitted map[string]string) error {
	blank := BlankAnswerKeys(problem, submitted)
	if len(blank) == 0 {
		return nil
	}
	return fmt.Errorf("%w: required answer part(s) %s", ErrBlankAnswer, strings.Join(blank, ", "))
}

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
			expVals = append(expVals, v)
			subVals = append(subVals, submitted[k])
		}
		return GradeResult{
			IsCorrect:      unorderedValuesEqual(problem.GradingStrategy, expVals, subVals, problem.Tolerance),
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
		// (for example, "1.250" for 1.25 stays decimal 1.250). The grouped
		// format is checked against the trimmed raw input so spaces inside a
		// malformed group cannot be normalized into a valid grouping.
		if err1 == nil && expNum >= 1000 && expNum == math.Trunc(expNum) {
			if groupedNum, ok := parseGroupedWholeNumber(submitted); ok {
				if expectedInt, okExp := parseExactInteger(expClean); okExp {
					return groupedNum.Cmp(expectedInt) == 0
				}
				groupedFloat, _ := new(big.Float).SetInt(groupedNum).Float64()
				return math.Abs(expNum-groupedFloat) <= tol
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

// parseExactInteger parses a normalized expected answer as an exact integer,
// including decimal-whole forms such as "1000.0".
func parseExactInteger(clean string) (*big.Int, bool) {
	if n, ok := new(big.Int).SetString(clean, 10); ok {
		return n, true
	}
	r, ok := parseRat(clean)
	if !ok || !r.IsInt() {
		return nil, false
	}
	return new(big.Int).Set(r.Num()), true
}

func unorderedValuesEqual(strategy string, expected, submitted []string, tolerance float64) bool {
	if len(expected) != len(submitted) {
		return false
	}
	matchForSubmitted := make([]int, len(submitted))
	for i := range matchForSubmitted {
		matchForSubmitted[i] = -1
	}
	var augment func(expIndex int, seen []bool) bool
	augment = func(expIndex int, seen []bool) bool {
		for j := range submitted {
			if seen[j] || !valuesEqual(strategy, expected[expIndex], submitted[j], tolerance) {
				continue
			}
			seen[j] = true
			if matchForSubmitted[j] == -1 || augment(matchForSubmitted[j], seen) {
				matchForSubmitted[j] = expIndex
				return true
			}
		}
		return false
	}
	for i := range expected {
		if !augment(i, make([]bool, len(submitted))) {
			return false
		}
	}
	return true
}

// parseGroupedWholeNumber accepts correctly grouped thousands using one
// consistent separator throughout, and accepts either locale's separator
// ("2.000" and "2,000") so children can switch language without surprises.
// Badly grouped forms such as "20.00", "2.0000", "2.0 00" and mixed "2,00.0"
// are rejected. Digits are parsed exactly so very large integers are not rounded.
func parseGroupedWholeNumber(raw string) (*big.Int, bool) {
	s := strings.TrimSpace(raw)
	if !groupedWholeNumberPattern.MatchString(s) {
		return nil, false
	}
	if strings.Contains(s, ".") && strings.Contains(s, ",") {
		return nil, false
	}
	digits := strings.NewReplacer(".", "", ",", "").Replace(s)
	n, ok := new(big.Int).SetString(digits, 10)
	if !ok {
		return nil, false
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
