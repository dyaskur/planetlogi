package academy

import (
	_ "embed"
	"encoding/json"
	"fmt"
	"strings"

	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
)

// TeachingBodySchemaVersion is the current teaching-body content schema.
// Bodies are optional per lesson: lessons without a body keep the existing
// catalogue behaviour, so the remaining lessons can be filled in gradually
// by adding entries to teaching_bodies.json (and mirroring them into
// content/academy/g1-g6-lessons.json, which the sync test compares).
const TeachingBodySchemaVersion = 1

// teachingBody is the bilingual, locale-neutral stored form of a lesson's
// teaching content: the part that teaches before practice begins.
type teachingBody struct {
	Objective             mathengine.LocaleText `json:"objective"`
	PrerequisiteSkillCode string                `json:"prerequisiteSkillCode,omitempty"`
	Prerequisite          mathengine.LocaleText `json:"prerequisite"`
	Concept               mathengine.LocaleText `json:"concept"`
	Representations       []representation      `json:"representations"`
	WorkedExamples        []workedExample       `json:"workedExamples"`
	Misconception         misconception         `json:"misconception"`
	TryIt                 []tryItItem           `json:"tryIt"`
	TalkPrompt            mathengine.LocaleText `json:"talkPrompt"`
	HandsOn               mathengine.LocaleText `json:"handsOn"`
}

// representation is one way of seeing the concept. Kind is "diagram" when a
// DiagramSpec is attached (rendered by the existing DiagramRenderer) or
// "text" for a described model such as a place-value chart.
type representation struct {
	Kind      string                  `json:"kind"`
	Title     mathengine.LocaleText   `json:"title"`
	Text      mathengine.LocaleText   `json:"text"`
	Diagram   *mathengine.DiagramSpec `json:"diagram,omitempty"`
	DiagramID *mathengine.DiagramSpec `json:"diagramId,omitempty"`
}

type workedExample struct {
	Prompt mathengine.LocaleText   `json:"prompt"`
	Steps  []mathengine.LocaleText `json:"steps"`
	Answer string                  `json:"answer"`
}

type misconception struct {
	Mistake    mathengine.LocaleText `json:"mistake"`
	Correction mathengine.LocaleText `json:"correction"`
}

// tryItItem is a pause-and-try self-check with a real answer. It is
// formative only (hint-first, retry-friendly, never graded or rewarded),
// so the answer ships to the client for instant feedback.
type tryItItem struct {
	Question      mathengine.LocaleText `json:"question"`
	Answer        string                `json:"answer"`
	Accepted      []string              `json:"accepted,omitempty"`
	Hint          mathengine.LocaleText `json:"hint"`
	FeedbackWrong mathengine.LocaleText `json:"feedbackWrong"`
}

type teachingBodyFile struct {
	SchemaVersion int                      `json:"schemaVersion"`
	Bodies        map[string]*teachingBody `json:"bodies"`
}

//go:embed teaching_bodies.json
var teachingBodiesJSON []byte

var teachingBodies = loadTeachingBodies()

func loadTeachingBodies() map[string]*teachingBody {
	var file teachingBodyFile
	if err := json.Unmarshal(teachingBodiesJSON, &file); err != nil {
		// Content is validated by tests; a malformed embed must not take
		// the whole Academy down, so degrade to catalogue-only lessons.
		return map[string]*teachingBody{}
	}
	if file.Bodies == nil {
		return map[string]*teachingBody{}
	}
	return file.Bodies
}

// TeachingBodyDTO is the localized lesson teaching content sent to clients.
type TeachingBodyDTO struct {
	Objective             string              `json:"objective"`
	PrerequisiteSkillCode string              `json:"prerequisiteSkillCode,omitempty"`
	Prerequisite          string              `json:"prerequisite"`
	Concept               string              `json:"concept"`
	Representations       []RepresentationDTO `json:"representations"`
	WorkedExamples        []WorkedExampleDTO  `json:"workedExamples"`
	Misconception         MisconceptionDTO    `json:"misconception"`
	TryIt                 []TryItDTO          `json:"tryIt"`
	TalkPrompt            string              `json:"talkPrompt"`
	HandsOn               string              `json:"handsOn"`
}

type RepresentationDTO struct {
	Kind    string                  `json:"kind"`
	Title   string                  `json:"title"`
	Text    string                  `json:"text"`
	Diagram *mathengine.DiagramSpec `json:"diagram,omitempty"`
}

type WorkedExampleDTO struct {
	Prompt string   `json:"prompt"`
	Steps  []string `json:"steps"`
	Answer string   `json:"answer"`
}

type MisconceptionDTO struct {
	Mistake    string `json:"mistake"`
	Correction string `json:"correction"`
}

type TryItDTO struct {
	Question      string   `json:"question"`
	Answer        string   `json:"answer"`
	Accepted      []string `json:"accepted,omitempty"`
	Hint          string   `json:"hint"`
	FeedbackWrong string   `json:"feedbackWrong"`
}

func formatDisplayAnswer(answer, locale string) string {
	if !strings.EqualFold(locale, "id") {
		return answer
	}
	localized := strings.ReplaceAll(answer, "remainder", "sisa")
	var b strings.Builder
	b.Grow(len(localized))
	for i := 0; i < len(localized); i++ {
		c := localized[i]
		if c == '.' && i > 0 && i+1 < len(localized) &&
			localized[i-1] >= '0' && localized[i-1] <= '9' &&
			localized[i+1] >= '0' && localized[i+1] <= '9' {
			b.WriteByte(',')
			continue
		}
		b.WriteByte(c)
	}
	return b.String()
}

func (b *teachingBody) toDTO(locale string) *TeachingBodyDTO {
	if b == nil {
		return nil
	}
	dto := &TeachingBodyDTO{
		Objective:             b.Objective.For(locale),
		PrerequisiteSkillCode: b.PrerequisiteSkillCode,
		Prerequisite:          b.Prerequisite.For(locale),
		Concept:               b.Concept.For(locale),
		Representations:       make([]RepresentationDTO, 0, len(b.Representations)),
		WorkedExamples:        make([]WorkedExampleDTO, 0, len(b.WorkedExamples)),
		TryIt:                 make([]TryItDTO, 0, len(b.TryIt)),
		Misconception: MisconceptionDTO{
			Mistake:    b.Misconception.Mistake.For(locale),
			Correction: b.Misconception.Correction.For(locale),
		},
		TalkPrompt: b.TalkPrompt.For(locale),
		HandsOn:    b.HandsOn.For(locale),
	}
	isID := strings.EqualFold(locale, "id")
	for _, r := range b.Representations {
		diag := r.Diagram
		if isID && r.DiagramID != nil {
			diag = r.DiagramID
		}
		dto.Representations = append(dto.Representations, RepresentationDTO{
			Kind: r.Kind, Title: r.Title.For(locale), Text: r.Text.For(locale), Diagram: diag,
		})
	}
	for _, ex := range b.WorkedExamples {
		steps := make([]string, len(ex.Steps))
		for i, step := range ex.Steps {
			steps[i] = step.For(locale)
		}
		dto.WorkedExamples = append(dto.WorkedExamples, WorkedExampleDTO{
			Prompt: ex.Prompt.For(locale), Steps: steps, Answer: formatDisplayAnswer(ex.Answer, locale),
		})
	}
	for _, item := range b.TryIt {
		dto.TryIt = append(dto.TryIt, TryItDTO{
			Question:      item.Question.For(locale),
			Answer:        item.Answer,
			Accepted:      item.Accepted,
			Hint:          item.Hint.For(locale),
			FeedbackWrong: item.FeedbackWrong.For(locale),
		})
	}
	return dto
}

var supportedTeachingDiagramTypes = map[string]bool{
	"number_line":       true,
	"bar_model":         true,
	"fraction_bar":      true,
	"rectangle_grid":    true,
	"object_count":      true,
	"clock":             true,
	"shape_figure":      true,
	"pictograph":        true,
	"bar_chart":         true,
	"angle_figure":      true,
	"circle_figure":     true,
	"pie_chart":         true,
	"pie_with_table":    true,
	"composite_rect":    true,
	"composite_circle":  true,
	"cube_net":          true,
	"quad_angle_figure": true,
	"coord_grid":        true,
}

func localeComplete(text mathengine.LocaleText) bool {
	return strings.TrimSpace(text.EN) != "" && strings.TrimSpace(text.ID) != ""
}

// validateTeachingBody enforces the completeness bar every rolled-out body
// must meet in both languages. Used by tests; content errors are caught
// before release rather than at runtime.
func validateTeachingBody(code string, b *teachingBody) error {
	if b == nil {
		return fmt.Errorf("lesson %s: nil teaching body", code)
	}
	for name, text := range map[string]mathengine.LocaleText{
		"objective": b.Objective, "prerequisite": b.Prerequisite, "concept": b.Concept,
		"misconception.mistake": b.Misconception.Mistake, "misconception.correction": b.Misconception.Correction,
		"talkPrompt": b.TalkPrompt, "handsOn": b.HandsOn,
	} {
		if !localeComplete(text) {
			return fmt.Errorf("lesson %s: %s missing en/id text", code, name)
		}
	}
	if len(b.Representations) < 2 {
		return fmt.Errorf("lesson %s: need at least 2 representations, got %d", code, len(b.Representations))
	}
	diagrams := 0
	for i, r := range b.Representations {
		if !localeComplete(r.Title) || !localeComplete(r.Text) {
			return fmt.Errorf("lesson %s: representation %d missing en/id text", code, i)
		}
		switch r.Kind {
		case "diagram":
			if r.Diagram == nil || r.Diagram.Type == "" {
				return fmt.Errorf("lesson %s: representation %d is diagram kind without a diagram", code, i)
			}
			if !supportedTeachingDiagramTypes[r.Diagram.Type] {
				return fmt.Errorf("lesson %s: representation %d unsupported diagram type %q", code, i, r.Diagram.Type)
			}
			if r.DiagramID != nil && !supportedTeachingDiagramTypes[r.DiagramID.Type] {
				return fmt.Errorf("lesson %s: representation %d unsupported Indonesian diagram type %q", code, i, r.DiagramID.Type)
			}
			diagrams++
		case "text":
		default:
			return fmt.Errorf("lesson %s: representation %d unknown kind %q", code, i, r.Kind)
		}
	}
	if diagrams == 0 {
		return fmt.Errorf("lesson %s: need at least 1 diagram representation", code)
	}
	if len(b.WorkedExamples) < 2 || len(b.WorkedExamples) > 3 {
		return fmt.Errorf("lesson %s: need 2-3 worked examples, got %d", code, len(b.WorkedExamples))
	}
	for i, ex := range b.WorkedExamples {
		if !localeComplete(ex.Prompt) || strings.TrimSpace(ex.Answer) == "" {
			return fmt.Errorf("lesson %s: worked example %d missing prompt/answer", code, i)
		}
		if len(ex.Steps) < 2 {
			return fmt.Errorf("lesson %s: worked example %d needs step-by-step reasoning (>=2 steps)", code, i)
		}
		for j, step := range ex.Steps {
			if !localeComplete(step) {
				return fmt.Errorf("lesson %s: worked example %d step %d missing en/id text", code, i, j)
			}
		}
	}
	if len(b.TryIt) < 2 {
		return fmt.Errorf("lesson %s: need at least 2 try-it self-checks, got %d", code, len(b.TryIt))
	}
	for i, item := range b.TryIt {
		if !localeComplete(item.Question) || !localeComplete(item.Hint) || !localeComplete(item.FeedbackWrong) ||
			strings.TrimSpace(item.Answer) == "" {
			return fmt.Errorf("lesson %s: try-it %d incomplete", code, i)
		}
	}
	return nil
}
