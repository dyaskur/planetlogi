// Package practicebank selects published bilingual questions for student sessions.
package practicebank

import (
	"context"
	"fmt"
	"maps"
	"math"
	"strconv"
	"strings"

	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
	"github.com/jackc/pgx/v5"
)

type Reader interface {
	QueryRow(context.Context, string, ...any) pgx.Row
}

// Item is a private session snapshot. Only Problem(...).Question may be
// returned before grading. Persist both languages so locale switches are safe.
type Item struct {
	Code, Skill, Heuristic string
	Grade, Difficulty      int
	Input                  mathengine.InputType
	Text                   struct {
		Stem, Hint, SolutionText mathengine.LocaleText
		Options                  []struct {
			ID    string
			Label mathengine.LocaleText
		}
	}
	Media struct{ Diagram *mathengine.DiagramSpec }
	Rule  struct {
		Answer  string
		Parts   []mathengine.InputPart
		Answers map[string]string
	}
}

func Load(ctx context.Context, db Reader, grade int, skills []string) ([]Item, error) {
	return load(ctx, db, grade, skills, "")
}

// ByCode resolves a report reference through the same publication gate as practice.
func ByCode(ctx context.Context, db Reader, code string) (*Item, error) {
	if code == "" {
		return nil, nil
	}
	items, err := load(ctx, db, 0, nil, code)
	if err != nil || len(items) == 0 {
		return nil, err
	}
	return &items[0], nil
}

func load(ctx context.Context, db Reader, grade int, skills []string, code string) ([]Item, error) {
	var items []Item
	err := db.QueryRow(ctx, `SELECT COALESCE(jsonb_agg(jsonb_build_object(
 'code',q.code,'skill',s.canonical_code,'grade',q.grade,'difficulty',q.difficulty,
 'heuristic',q.heuristic_code,'input',q.input_type,'text',q.translations,
 'media',q.media,'rule',q.grading_rule) ORDER BY q.code),'[]'::jsonb)
 FROM questions q JOIN skills s ON s.id=q.skill_id
 WHERE q.kind='STATIC' AND q.status='PUBLISHED' AND (($3='' AND q.grade=$1 AND s.canonical_code=ANY($2::text[])) OR ($3<>'' AND q.code=$3))`, grade, skills, code).Scan(&items)
	if err != nil {
		return nil, fmt.Errorf("load published practice questions: %w", err)
	}
	valid := items[:0]
	for _, item := range items {
		if item.valid() {
			valid = append(valid, item)
		}
	}
	return valid, nil
}

func (i Item) valid() bool {
	if i.Text.Stem.EN == "" || i.Text.Stem.ID == "" || i.Difficulty < 1 || i.Difficulty > 5 {
		return false
	}
	switch i.Input {
	case mathengine.InputMultiNumeric:
		if len(i.Rule.Parts) < 2 || len(i.Rule.Parts) != len(i.Rule.Answers) {
			return false
		}
		seen := map[string]bool{}
		for _, p := range i.Rule.Parts {
			if p.Key == "" || seen[p.Key] || strings.TrimSpace(i.Rule.Answers[p.Key]) == "" {
				return false
			}
			seen[p.Key] = true
		}
		return true
	case mathengine.InputMCQ:
		found := false
		for _, o := range i.Text.Options {
			if o.Label.EN == "" || o.Label.ID == "" {
				return false
			}
			found = found || o.ID == i.Rule.Answer
		}
		return found && len(i.Text.Options) > 1
	case mathengine.InputFraction:
		return strings.Contains(i.Rule.Answer, "/")
	case mathengine.InputSingleNumeric:
		return strings.TrimSpace(i.Rule.Answer) != ""
	}
	return false
}

// Pick keeps the procedural slot's skill (and therefore topic), grade and level.
func Pick(items []Item, code string, seed int64, used map[string]bool) *Item {
	for _, m := range mathengine.Registry() {
		if m.Code != code {
			continue
		}
		for j := range items {
			i := &items[(j+int(uint64(seed)%uint64(len(items))))%len(items)]
			if i.Skill == m.SkillCode && i.Grade == m.Grade && i.Difficulty == m.Difficulty && !used[i.Code] {
				return i
			}
		}
	}
	return nil
}

// These published diagrams mix given quantities and solved intermediates.
// The same "?" notation also represents explicitly given ratios in other
// lessons, so use authored question proportions for the ambiguous models.
// Values are drawing units in source row order, never used for grading.
var questionBarProportions = map[string][]float64{
	"PL-CUR-G2-065": {2, 3},    // Kai has more stickers.
	"PL-CUR-G2-070": {2, 1, 3}, // More red fish than white fish.
	"PL-CUR-G3-049": {3, 2},
	"PL-CUR-G3-053": {3, 2},
	"PL-CUR-G3-055": {3, 2},
	"PL-CUR-G4-242": {4, 6, 1},     // Plans for four and six stickers per student.
	"PL-CUR-G6-026": {1, 2, 3},     // The pencil case costs more than the folder.
	"PL-CUR-G6-029": {4, 7, 8, 19}, // 6C raised twice as much as 6B.
}

// A whole spans its parts even when its value is unknown. Only send the
// given proportions. For a printed total the renderer splits the remaining
// space equally, while unequal unknowns need authored proportions.
func partitionWhole(bars []map[string]any) bool {
	isMissing := func(b map[string]any) bool {
		// A fraction printed as the label is a given share.
		label, _ := b["label"].(string)
		return b["value"] == "?" && !strings.Contains(label, "/")
	}
	var whole, sum, missing float64
	var hiddenTotal bool
	for _, b := range bars {
		n := b["units"].(float64)
		if b["label"] == "Total" {
			if whole != 0 {
				return false
			}
			whole = n
			hiddenTotal = b["value"] == "?"
			continue
		}
		sum += n
		if isMissing(b) {
			if missing != 0 && missing != n {
				return false
			}
			missing = n
		}
	}
	// Handle either a missing total or missing parts, never both.
	hasMissingParts := missing > 0
	if whole == 0 || math.Abs(whole-sum) > 1e-9*whole || hiddenTotal == hasMissingParts {
		return false
	}
	for _, b := range bars {
		n := b["units"].(float64)
		delete(b, "units")
		switch {
		case b["label"] == "Total":
			b["whole"] = true
		case isMissing(b):
			b["remainingShare"] = true
		default:
			b["relativeWidth"] = n / whole
		}
	}
	return true
}

// Published bar models can store the answer as the width of a "?" bar.
// Replace that length before scaling, or even the given bars can reveal it.
func (i *Item) questionDiagram() *mathengine.DiagramSpec {
	d := i.Media.Diagram
	if d == nil || d.Type != "bar_model" {
		return d
	}
	rows, ok := d.Params["bars"].([]any)
	if !ok || len(rows) == 0 {
		return nil
	}
	bars := make([]map[string]any, len(rows))
	proportions := questionBarProportions[i.Code]
	if proportions != nil && len(proportions) != len(rows) {
		return nil
	}
	target, _ := strconv.ParseFloat(i.Rule.Answer, 64)
	var lower, upper float64
	for j, r := range rows {
		b, ok := r.(map[string]any)
		if !ok {
			return nil
		}
		n, ok := b["units"].(float64)
		if !ok || n <= 0 {
			return nil
		}
		if n < target {
			lower = max(lower, n)
		}
		if n > target && (upper == 0 || n < upper) {
			upper = n
		}
		bars[j] = maps.Clone(b)
	}
	if proportions == nil && partitionWhole(bars) {
		return &mathengine.DiagramSpec{Type: d.Type, Params: map[string]any{"bars": bars}}
	}
	// Keep the ordering and the ratios of given bars. Equal unknowns
	// receive the same illustrative length, independent of their exact value.
	var longest float64
	for j, b := range bars {
		n := b["units"].(float64)
		if proportions != nil {
			n = proportions[j]
			b["units"] = n
		} else if b["value"] == "?" && n == target {
			switch {
			case upper == 0 && lower == 0:
				n = 1
			case upper == 0:
				n = lower * 1.4
			case lower == 0:
				n = upper * 0.75
			default:
				n = (lower + upper) / 2
			}
			// A schematic multiplier can accidentally reconstruct the hidden
			// amount. Move toward the farther boundary while retaining order.
			if math.Abs(n-target) < 0.05*target {
				if upper == 0 {
					n = lower * 1.8
				} else if upper-target > target-lower {
					n = upper*0.9 + lower*0.1
				} else {
					n = lower*0.9 + upper*0.1
				}
			}
			b["units"] = n
		}
		longest = max(longest, n)
	}
	for _, b := range bars {
		b["relativeWidth"] = b["units"].(float64) / longest
		delete(b, "units")
	}
	return &mathengine.DiagramSpec{Type: d.Type, Params: map[string]any{"bars": bars}}
}

func (i *Item) Problem(code string, version int, seed int64, locale string) (mathengine.GeneratedProblem, bool) {
	if i == nil {
		return mathengine.GenerateByCodeVersion(code, version, seed, locale)
	}
	q := mathengine.RenderedQuestion{
		ID: i.Code, TemplateCode: i.Code, Seed: seed,
		Grade: i.Grade, SkillCode: i.Skill, Difficulty: i.Difficulty,
		Locale: locale, InputType: i.Input, HeuristicCode: i.Heuristic,
		Stem: i.Text.Stem.For(locale), Hints: []string{}, Diagram: i.questionDiagram(),
	}
	for _, m := range mathengine.Registry() {
		if m.Code == code || (code == i.Code && m.SkillCode == i.Skill) {
			q.SkillName = m.SkillName.For(locale)
			q.CurriculumCode = m.CurriculumCode
		}
		if i.Heuristic != "" && m.HeuristicCode == i.Heuristic {
			q.HeuristicName = m.HeuristicName.For(locale)
		}
	}
	q.TTSText = mathengine.VerbalizeMath(q.Stem, locale)
	if h := i.Text.Hint.For(locale); h != "" {
		q.Hints = append(q.Hints, h)
	}
	answers := map[string]string{"answer": i.Rule.Answer}
	strategy := "exact_numeric"
	switch i.Input {
	case mathengine.InputMultiNumeric:
		answers = i.Rule.Answers
		for _, p := range i.Rule.Parts {
			if name, ok := partNames[p.Key]; ok {
				p.Label = name.For(locale)
			}
			q.Parts = append(q.Parts, p)
		}
	case mathengine.InputFraction:
		strategy = "equivalent_fraction"
		n, d, _ := strings.Cut(i.Rule.Answer, "/")
		answers = map[string]string{"numerator": n, "denominator": d}
		for _, key := range []string{"numerator", "denominator"} {
			q.Parts = append(q.Parts, mathengine.InputPart{Key: key, Label: partNames[key].For(locale)})
		}
	case mathengine.InputMCQ:
		strategy = "mcq"
		answers = map[string]string{"choice": i.Rule.Answer}
		for _, o := range i.Text.Options {
			q.Options = append(q.Options, mathengine.MCQOption{Key: o.ID, Label: o.Label.For(locale)})
		}
	}
	step := mathengine.SolutionStep{Text: i.Text.SolutionText.For(locale)}
	if i.Media.Diagram != nil && i.Media.Diagram.Type == "bar_model" {
		step.Diagram = i.Media.Diagram
	}
	return mathengine.GeneratedProblem{Question: q, GradingStrategy: strategy, Solution: mathengine.WorkedSolution{CorrectAnswers: answers, Steps: []mathengine.SolutionStep{step}}}, true
}

var partNames = map[string]mathengine.LocaleText{
	"less":          {EN: "One less", ID: "Satu kurangnya"},
	"more":          {EN: "One more", ID: "Satu lebihnya"},
	"numerator":     {EN: "Numerator", ID: "Pembilang"},
	"denominator":   {EN: "Denominator", ID: "Penyebut"},
	"whole":         {EN: "Whole", ID: "Bilangan bulat"},
	"ones":          {EN: "Ones", ID: "Satuan"},
	"tens":          {EN: "Tens", ID: "Puluhan"},
	"hundreds":      {EN: "Hundreds", ID: "Ratusan"},
	"area":          {EN: "Area", ID: "Luas"},
	"perimeter":     {EN: "Perimeter", ID: "Keliling"},
	"circumference": {EN: "Circumference", ID: "Keliling"},
	"hours":         {EN: "Hours", ID: "Jam"},
	"minutes":       {EN: "Minutes", ID: "Menit"},
	"volume":        {EN: "Volume", ID: "Volume"},
	"face":          {EN: "Face area", ID: "Luas sisi"},
	"edge":          {EN: "Edge length", ID: "Panjang rusuk"},
	"quotient":      {EN: "Quotient", ID: "Hasil bagi"},
	"remainder":     {EN: "Remainder", ID: "Sisa"},
}
