package admincms

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"math/big"
	"regexp"
	"sort"
	"strings"
	"sync"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/AICSbench/planetlogi/apps/api/internal/mathengine"
)

const ValidationScopeDisclaimer = "Automated checks validate structural completeness, answer syntax, and bilingual parity signals only. They do not verify mathematical correctness or translation accuracy; human editorial sign-off is required before publishing."

const (
	SeverityError   = "ERROR"
	SeverityWarning = "WARNING"

	ReviewDecisionPending          = "PENDING"
	ReviewDecisionApproved         = "APPROVED"
	ReviewDecisionChangesRequested = "CHANGES_REQUESTED"

	MinSelfApprovalReasonLen = 12
)

type ValidationCheck struct {
	Code     string `json:"code"`
	Severity string `json:"severity"` // ERROR | WARNING
	Passed   bool   `json:"passed"`
	Message  string `json:"message"`
}

type ValidationReport struct {
	ScopeDisclaimer string            `json:"scopeDisclaimer"`
	StructuralValid bool              `json:"structuralValid"`
	ContentHash     string            `json:"contentHash"`
	Checks          []ValidationCheck `json:"checks"`
	ErrorCount      int               `json:"errorCount"`
	WarningCount    int               `json:"warningCount"`
	EvaluatedAt     time.Time         `json:"evaluatedAt"`
}

type EditorialReviewChecklist struct {
	MathCorrectnessVerified      bool `json:"mathCorrectnessVerified"`
	BilingualAccuracyVerified    bool `json:"bilingualAccuracyVerified"`
	GradeAppropriatenessVerified bool `json:"gradeAppropriatenessVerified"`
	SolutionPedagogyVerified     bool `json:"solutionPedagogyVerified"`
}

func (c EditorialReviewChecklist) AllChecked() bool {
	return c.MathCorrectnessVerified &&
		c.BilingualAccuracyVerified &&
		c.GradeAppropriatenessVerified &&
		c.SolutionPedagogyVerified
}

type EditorialReview struct {
	Decision             string                   `json:"decision"` // PENDING | APPROVED | CHANGES_REQUESTED
	Checklist            EditorialReviewChecklist `json:"checklist"`
	SubmittedBy          string                   `json:"submittedBy,omitempty"`
	SubmittedAt          *time.Time               `json:"submittedAt,omitempty"`
	SubmittedContentHash string                   `json:"submittedContentHash,omitempty"`
	ReviewerID           string                   `json:"reviewerId,omitempty"`
	ReviewerRole         string                   `json:"reviewerRole,omitempty"`
	ReviewedAt           *time.Time               `json:"reviewedAt,omitempty"`
	ReviewedContentHash  string                   `json:"reviewedContentHash,omitempty"`
	Notes                string                   `json:"notes,omitempty"`
	SelfApproved         bool                     `json:"selfApproved,omitempty"`
	SelfApprovalReason   string                   `json:"selfApprovalReason,omitempty"`
	InvalidatedByEdit    bool                     `json:"invalidatedByEdit,omitempty"`
}

type EditorialReviewInput struct {
	ExpectedContentHash string                   `json:"expectedContentHash"`
	Decision            string                   `json:"decision"`
	Checklist           EditorialReviewChecklist `json:"checklist"`
	Notes               string                   `json:"notes,omitempty"`
	SelfApprovalReason  string                   `json:"selfApprovalReason,omitempty"`
}

var (
	skillCodeRe        = regexp.MustCompile(`^[a-zA-Z0-9][a-zA-Z0-9_-]{1,63}$`)
	placeholderTokenRe = regexp.MustCompile(`\{\{[^}]*\}\}|(?i)\b(?:TODO|TBD|FIXME|LOREM|XXX)\b`)
	numericTokenRe     = regexp.MustCompile(`[+-]?(?:\d+_\d+\s*/\s*\d+|\d+\s*/\s*\d+|\d+[.,]\d+|\d+)`)
	intRe              = regexp.MustCompile(`^[+-]?\d+$`)
	decDotRe           = regexp.MustCompile(`^[+-]?\d+\.\d+$`)
	decCommaRe         = regexp.MustCompile(`^[+-]?\d+,\d+$`)
	fracRe             = regexp.MustCompile(`^([+-]?\d+)\s*/\s*([+-]?\d+)$`)
	mixedRe            = regexp.MustCompile(`^([+-]?\d+)_(\d+)\s*/\s*(\d+)$`)

	catalogSkillsOnce sync.Once
	catalogSkills     map[string]bool
)

func knownSkillCodes() map[string]bool {
	catalogSkillsOnce.Do(func() {
		templates := mathengine.Registry()
		catalogSkills = make(map[string]bool, len(templates))
		for _, tpl := range templates {
			if tpl.SkillCode != "" {
				catalogSkills[tpl.SkillCode] = true
			}
		}
	})
	return catalogSkills
}

// ComputeContentHash returns a deterministic SHA-256 hex digest over all
// authored mathematical and bilingual fields of a CMS question.
func ComputeContentHash(q CMSQuestion) string {
	canonical := struct {
		Grade          int    `json:"grade"`
		SkillCode      string `json:"skillCode"`
		Difficulty     int    `json:"difficulty"`
		StemEN         string `json:"stemEn"`
		StemID         string `json:"stemId"`
		HintEN         string `json:"hintEn"`
		HintID         string `json:"hintId"`
		CorrectAnswer  string `json:"correctAnswer"`
		SolutionStepEN string `json:"solutionStepEn"`
		SolutionStepID string `json:"solutionStepId"`
	}{
		Grade:          q.Grade,
		SkillCode:      strings.TrimSpace(q.SkillCode),
		Difficulty:     q.Difficulty,
		StemEN:         strings.TrimSpace(q.StemEN),
		StemID:         strings.TrimSpace(q.StemID),
		HintEN:         strings.TrimSpace(q.HintEN),
		HintID:         strings.TrimSpace(q.HintID),
		CorrectAnswer:  strings.TrimSpace(q.CorrectAnswer),
		SolutionStepEN: strings.TrimSpace(q.SolutionStepEN),
		SolutionStepID: strings.TrimSpace(q.SolutionStepID),
	}
	raw, _ := json.Marshal(canonical)
	sum := sha256.Sum256(raw)
	return hex.EncodeToString(sum[:])
}

// ParseCanonicalAnswer parses authored answer syntax directly without calling
// self-grading logic. Supported forms: integers ("3", "-5"), decimals with "."
// or "," ("1.5", "1,5" — never both), fractions ("a/b", b != 0), and mixed
// numbers ("w_a/b", a >= 0, b > 0).
func ParseCanonicalAnswer(raw string) (*big.Rat, string, bool) {
	s := strings.TrimSpace(raw)
	if s == "" {
		return nil, "", false
	}
	if strings.Contains(s, ".") && strings.Contains(s, ",") {
		return nil, "", false
	}
	if m := mixedRe.FindStringSubmatch(s); m != nil {
		whole, okW := new(big.Int).SetString(m[1], 10)
		num, okN := new(big.Int).SetString(m[2], 10)
		den, okD := new(big.Int).SetString(m[3], 10)
		if !okW || !okN || !okD || den.Sign() <= 0 || num.Sign() < 0 {
			return nil, "", false
		}
		frac := new(big.Rat).SetFrac(num, den)
		res := new(big.Rat).SetInt(whole)
		if strings.HasPrefix(m[1], "-") {
			res.Sub(res, frac)
		} else {
			res.Add(res, frac)
		}
		return res, formatCanonicalRat(res), true
	}
	if m := fracRe.FindStringSubmatch(s); m != nil {
		num, okN := new(big.Int).SetString(m[1], 10)
		den, okD := new(big.Int).SetString(m[2], 10)
		if !okN || !okD || den.Sign() == 0 {
			return nil, "", false
		}
		res := new(big.Rat).SetFrac(num, den)
		return res, formatCanonicalRat(res), true
	}
	if decCommaRe.MatchString(s) {
		norm := strings.Replace(s, ",", ".", 1)
		res, ok := new(big.Rat).SetString(norm)
		if !ok {
			return nil, "", false
		}
		return res, formatCanonicalRat(res), true
	}
	if decDotRe.MatchString(s) || intRe.MatchString(s) {
		res, ok := new(big.Rat).SetString(s)
		if !ok {
			return nil, "", false
		}
		return res, formatCanonicalRat(res), true
	}
	return nil, "", false
}

func formatCanonicalRat(r *big.Rat) string {
	if r == nil {
		return ""
	}
	if r.IsInt() {
		return r.Num().String()
	}
	return r.RatString()
}

func hasLetter(s string) bool {
	for _, r := range s {
		if unicode.IsLetter(r) {
			return true
		}
	}
	return false
}

func extractNumericTokens(text string) []string {
	matches := numericTokenRe.FindAllStringIndex(text, -1)
	tokens := make([]string, 0, len(matches))
	for _, loc := range matches {
		raw := text[loc[0]:loc[1]]
		if raw[0] == '+' || raw[0] == '-' {
			if !isUnaryNumericSign(text, loc[0]) {
				raw = raw[1:]
			}
		}
		if _, canon, ok := ParseCanonicalAnswer(raw); ok {
			tokens = append(tokens, canon)
		}
	}
	sort.Strings(tokens)
	return tokens
}

// isUnaryNumericSign reports whether a leading +/- at signIndex is a unary
// sign rather than a binary operator between two values. A sign immediately
// following a digit, closing bracket, or percent sign is subtraction/addition.
func isUnaryNumericSign(text string, signIndex int) bool {
	prefix := strings.TrimRightFunc(text[:signIndex], unicode.IsSpace)
	if prefix == "" {
		return true
	}
	prev, _ := utf8.DecodeLastRuneInString(prefix)
	if unicode.IsDigit(prev) || prev == ')' || prev == ']' || prev == '}' || prev == '%' {
		return false
	}
	return true
}

func equalStringSlices(a, b []string) bool {
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		if a[i] != b[i] {
			return false
		}
	}
	return true
}

func containsRatToken(text string, target *big.Rat) bool {
	if target == nil {
		return false
	}
	targetCanon := formatCanonicalRat(target)
	for _, tok := range extractNumericTokens(text) {
		if tok == targetCanon {
			return true
		}
	}
	return false
}

// ValidateQuestion evaluates structural completeness, answer syntax, and
// non-blocking bilingual parity warnings. It never claims automated semantic
// mathematical correctness or translation accuracy.
func ValidateQuestion(q CMSQuestion) ValidationReport {
	now := time.Now().UTC()
	stemEN := strings.TrimSpace(q.StemEN)
	stemID := strings.TrimSpace(q.StemID)
	hintEN := strings.TrimSpace(q.HintEN)
	hintID := strings.TrimSpace(q.HintID)
	solEN := strings.TrimSpace(q.SolutionStepEN)
	solID := strings.TrimSpace(q.SolutionStepID)
	skillCode := strings.TrimSpace(q.SkillCode)

	checks := make([]ValidationCheck, 0, 13)
	addCheck := func(code, severity string, passed bool, msg string) {
		checks = append(checks, ValidationCheck{
			Code:     code,
			Severity: severity,
			Passed:   passed,
			Message:  msg,
		})
	}

	// Blocking ERROR checks
	addCheck(
		"grade_range",
		SeverityError,
		q.Grade >= 1 && q.Grade <= 6,
		boolMsg(q.Grade >= 1 && q.Grade <= 6, "Grade is within elementary scope (1–6).", "Grade must be an integer between 1 and 6."),
	)
	addCheck(
		"difficulty_range",
		SeverityError,
		q.Difficulty >= 1 && q.Difficulty <= 5,
		boolMsg(q.Difficulty >= 1 && q.Difficulty <= 5, "Difficulty is within allowed scale (1–5).", "Difficulty must be an integer between 1 and 5."),
	)
	skillValid := skillCodeRe.MatchString(skillCode)
	addCheck(
		"skill_code_format",
		SeverityError,
		skillValid,
		boolMsg(skillValid, "Skill code format is valid.", "Skill code is required and must match ^[a-zA-Z0-9][a-zA-Z0-9_-]{1,63}$."),
	)
	stemsPresent := stemEN != "" && stemID != ""
	addCheck(
		"bilingual_stems_present",
		SeverityError,
		stemsPresent,
		boolMsg(stemsPresent, "Both English and Indonesian question stems are present.", "Both English (stemEn) and Indonesian (stemId) question stems are required."),
	)
	stemsDistinct := true
	if stemsPresent && (hasLetter(stemEN) || hasLetter(stemID)) {
		stemsDistinct = !strings.EqualFold(stemEN, stemID)
	}
	addCheck(
		"bilingual_stems_distinct",
		SeverityError,
		stemsDistinct,
		boolMsg(stemsDistinct, "EN and ID stems are not identical copies.", "EN and ID stems are identical; provide a real translation instead of copy-pasting."),
	)
	hintsPresent := hintEN != "" && hintID != ""
	addCheck(
		"bilingual_hints_present",
		SeverityError,
		hintsPresent,
		boolMsg(hintsPresent, "Both English and Indonesian hints are present.", "Both English (hintEn) and Indonesian (hintId) hints are required."),
	)
	solutionsPresent := solEN != "" && solID != ""
	addCheck(
		"bilingual_solutions_present",
		SeverityError,
		solutionsPresent,
		boolMsg(solutionsPresent, "Both English and Indonesian worked solutions are present.", "Both English (solutionStepEn) and Indonesian (solutionStepId) worked solutions are required."),
	)

	ansRat, ansCanon, ansValid := ParseCanonicalAnswer(q.CorrectAnswer)
	addCheck(
		"answer_syntax",
		SeverityError,
		ansValid,
		boolMsg(
			ansValid,
			"Answer syntax parsed cleanly as canonical rational "+ansCanon+" (syntax check only; does not verify mathematical correctness).",
			"Correct answer must use valid integer, decimal (. or ,), fraction (a/b, b != 0), or mixed number (w_a/b) syntax.",
		),
	)

	hasPlaceholder := false
	for _, field := range []string{stemEN, stemID, hintEN, hintID, solEN, solID} {
		if placeholderTokenRe.MatchString(field) {
			hasPlaceholder = true
			break
		}
	}
	addCheck(
		"no_placeholder_tokens",
		SeverityError,
		!hasPlaceholder,
		boolMsg(!hasPlaceholder, "No unresolved placeholder tokens (e.g. TODO/TBD/{{...}}) detected.", "Remove unresolved placeholder tokens ({{...}}, TODO, TBD, FIXME, LOREM, XXX) from authored fields."),
	)

	// Non-blocking WARNING signals for human reviewers
	enTokens := extractNumericTokens(stemEN)
	idTokens := extractNumericTokens(stemID)
	numericParity := true
	if stemsPresent {
		numericParity = equalStringSlices(enTokens, idTokens)
	}
	addCheck(
		"numeric_token_parity",
		SeverityWarning,
		numericParity,
		boolMsg(numericParity, "Numeric tokens extracted from EN and ID stems match.", "Numeric tokens differ between EN and ID stems; verify translation did not alter any numbers or fractions."),
	)

	solRefsAns := true
	if ansValid && solutionsPresent {
		solRefsAns = containsRatToken(solEN, ansRat) && containsRatToken(solID, ansRat)
	}
	addCheck(
		"solution_references_answer",
		SeverityWarning,
		solRefsAns,
		boolMsg(solRefsAns, "Both worked solutions reference a numeric value matching the answer key.", "One or both worked solutions do not visibly include the answer value; double-check math and explanation consistency."),
	)

	lenBalance := true
	if stemsPresent {
		enLen := utf8.RuneCountInString(stemEN)
		idLen := utf8.RuneCountInString(stemID)
		if enLen >= 20 && idLen >= 20 {
			minLen, maxLen := enLen, idLen
			if idLen < enLen {
				minLen, maxLen = idLen, enLen
			}
			if float64(maxLen) > 2.5*float64(minLen) {
				lenBalance = false
			}
		}
	}
	addCheck(
		"stem_length_balance",
		SeverityWarning,
		lenBalance,
		boolMsg(lenBalance, "EN and ID stem lengths are reasonably balanced.", "EN and ID stem lengths differ by more than 2.5x; check for missing clauses or untranslated text."),
	)

	inCatalog := skillValid && knownSkillCodes()[skillCode]
	addCheck(
		"skill_code_catalog",
		SeverityWarning,
		inCatalog,
		boolMsg(inCatalog, "Skill code matches a procedural template skill in mathengine.", "Skill code was not found in the procedural template catalog; confirm taxonomy mapping manually."),
	)

	errorCount := 0
	warningCount := 0
	for _, c := range checks {
		if c.Passed {
			continue
		}
		if c.Severity == SeverityError {
			errorCount++
		} else {
			warningCount++
		}
	}

	return ValidationReport{
		ScopeDisclaimer: ValidationScopeDisclaimer,
		StructuralValid: errorCount == 0,
		ContentHash:     ComputeContentHash(q),
		Checks:          checks,
		ErrorCount:      errorCount,
		WarningCount:    warningCount,
		EvaluatedAt:     now,
	}
}

func boolMsg(ok bool, passMsg, failMsg string) string {
	if ok {
		return passMsg
	}
	return failMsg
}
