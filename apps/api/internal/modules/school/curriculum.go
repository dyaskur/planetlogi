package school

import (
	"fmt"
	"strings"
	"time"

	"github.com/AICSbench/planetlogi/apps/api/internal/mathengine"
)

const (
	// DefaultTimezone is used when a school has no configured IANA timezone.
	DefaultTimezone = "Asia/Jakarta"
	// MaxBulkQuestionCount mirrors assignments.MaxTemplates (20).
	MaxBulkQuestionCount = 20
	// DefaultBulkQuestionCount is applied when questionCount is omitted (0).
	DefaultBulkQuestionCount = 10
)

// GradeSkillSpec describes a real curriculum skill for a specific grade,
// derived directly from mathengine.TemplatesForGrade.
type GradeSkillSpec struct {
	SkillCode     string
	SkillName     mathengine.LocaleText
	TemplateCodes []string
}

// SkillsForGrade returns deduplicated real curriculum skills belonging to the
// requested grade (1..6) in deterministic registry order.
func SkillsForGrade(grade int) []GradeSkillSpec {
	templates := mathengine.TemplatesForGrade(grade)
	byCode := make(map[string]int, len(templates))
	out := make([]GradeSkillSpec, 0, len(templates))
	for _, tpl := range templates {
		if idx, exists := byCode[tpl.SkillCode]; exists {
			out[idx].TemplateCodes = append(out[idx].TemplateCodes, tpl.Code)
			continue
		}
		byCode[tpl.SkillCode] = len(out)
		out = append(out, GradeSkillSpec{
			SkillCode:     tpl.SkillCode,
			SkillName:     tpl.SkillName,
			TemplateCodes: []string{tpl.Code},
		})
	}
	return out
}

// ValidateSkillsForGrade validates that every requested skill code is non-empty,
// non-synthetic, and maps to a real mathengine skill for the classroom's grade.
// Duplicates are removed while preserving caller order.
func ValidateSkillsForGrade(grade int, skillCodes []string) ([]GradeSkillSpec, error) {
	if len(skillCodes) == 0 {
		return nil, fmt.Errorf("%w: at least one skill code is required for grade %d", ErrInvalidSkillForGrade, grade)
	}
	allowed := make(map[string]GradeSkillSpec)
	for _, spec := range SkillsForGrade(grade) {
		allowed[spec.SkillCode] = spec
	}
	seen := make(map[string]bool, len(skillCodes))
	out := make([]GradeSkillSpec, 0, len(skillCodes))
	for _, raw := range skillCodes {
		code := strings.TrimSpace(raw)
		if code == "" {
			return nil, fmt.Errorf("%w: empty skill code is not allowed", ErrInvalidSkillForGrade)
		}
		spec, ok := allowed[code]
		if !ok {
			return nil, fmt.Errorf("%w: skill %q is not a valid curriculum skill for grade %d", ErrInvalidSkillForGrade, code, grade)
		}
		if seen[code] {
			continue
		}
		seen[code] = true
		out = append(out, spec)
	}
	if len(out) == 0 {
		return nil, fmt.Errorf("%w: at least one skill code is required for grade %d", ErrInvalidSkillForGrade, grade)
	}
	return out, nil
}

// ExpandTemplateCodes cycles deterministically through the validated grade
// skill templates to produce exactly questionCount executable template codes.
func ExpandTemplateCodes(specs []GradeSkillSpec, questionCount int) ([]string, error) {
	if len(specs) == 0 {
		return nil, fmt.Errorf("%w: at least one validated skill is required", ErrInvalidSkillForGrade)
	}
	if questionCount < 1 || questionCount > MaxBulkQuestionCount {
		return nil, fmt.Errorf("%w: questionCount must be between 1 and %d", ErrInvalidInput, MaxBulkQuestionCount)
	}
	out := make([]string, 0, questionCount)
	perSkillIdx := make([]int, len(specs))
	for len(out) < questionCount {
		specIdx := len(out) % len(specs)
		tpls := specs[specIdx].TemplateCodes
		if len(tpls) == 0 {
			return nil, fmt.Errorf("%w: skill %q has no templates", ErrInvalidSkillForGrade, specs[specIdx].SkillCode)
		}
		code := tpls[perSkillIdx[specIdx]%len(tpls)]
		perSkillIdx[specIdx]++
		if _, ok := mathengine.GenerateByCode(code, 1001, "en"); !ok {
			return nil, fmt.Errorf("%w: template %q is unavailable", ErrInvalidSkillForGrade, code)
		}
		out = append(out, code)
	}
	return out, nil
}

func loadSchoolLocation(tz string) *time.Location {
	if strings.TrimSpace(tz) != "" {
		if loc, err := time.LoadLocation(strings.TrimSpace(tz)); err == nil {
			return loc
		}
	}
	if loc, err := time.LoadLocation(DefaultTimezone); err == nil {
		return loc
	}
	return time.UTC
}

// CalendarAcademicYear returns the school's authoritative current academic year,
// the rollover date for that academic year, and the next scheduled rollover date,
// evaluated in the school's configured IANA timezone.
//
// Example (rollover July 1, Asia/Jakarta):
//   - 2027-06-30 local -> currentYear=2026, currentRollover=2026-07-01, nextRollover=2027-07-01
//   - 2027-07-01 local -> currentYear=2027, currentRollover=2027-07-01, nextRollover=2028-07-01
func CalendarAcademicYear(now time.Time, tz string, rolloverMonth, rolloverDay int) (currentYear int, rolloverDateForCurrent time.Time, nextRolloverDate time.Time) {
	if rolloverMonth < 1 || rolloverMonth > 12 {
		rolloverMonth = 7
	}
	if rolloverDay < 1 || rolloverDay > 28 {
		rolloverDay = 1
	}
	loc := loadSchoolLocation(tz)
	local := now.In(loc)
	y, m, d := local.Date()
	if int(m) > rolloverMonth || (int(m) == rolloverMonth && d >= rolloverDay) {
		currentYear = y
		rolloverDateForCurrent = time.Date(y, time.Month(rolloverMonth), rolloverDay, 0, 0, 0, 0, time.UTC)
		nextRolloverDate = time.Date(y+1, time.Month(rolloverMonth), rolloverDay, 0, 0, 0, 0, time.UTC)
		return currentYear, rolloverDateForCurrent, nextRolloverDate
	}
	currentYear = y - 1
	rolloverDateForCurrent = time.Date(y-1, time.Month(rolloverMonth), rolloverDay, 0, 0, 0, 0, time.UTC)
	nextRolloverDate = time.Date(y, time.Month(rolloverMonth), rolloverDay, 0, 0, 0, 0, time.UTC)
	return currentYear, rolloverDateForCurrent, nextRolloverDate
}

func dateForYear(year, month, day int) time.Time {
	if month < 1 || month > 12 {
		month = 7
	}
	if day < 1 || day > 28 {
		day = 1
	}
	return time.Date(year, time.Month(month), day, 0, 0, 0, 0, time.UTC)
}
