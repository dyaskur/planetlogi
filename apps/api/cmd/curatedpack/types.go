package main

import (
	"fmt"
	"sort"
	"strings"

	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
)

const (
	QAPendingHuman = "PENDING_HUMAN_QA"
	QAApproved     = "APPROVED"
	QANeedsEdit    = "NEEDS_EDIT"
	QARejected     = "REJECTED"

	SourceStoryCurated    = "STORY_CURATED"
	SourceTemplateCurated = "TEMPLATE_CURATED"

	TargetPerGrade = 260
	TargetTotal    = 1560
)

var validQAStatuses = map[string]bool{
	QAPendingHuman: true,
	QAApproved:     true,
	QANeedsEdit:    true,
	QARejected:     true,
}

var csvHeader = []string{
	"code",
	"grade",
	"topic_code",
	"topic_en",
	"topic_id",
	"skill_code",
	"skill_en",
	"skill_id",
	"difficulty",
	"input_type",
	"source",
	"stem_en",
	"stem_id",
	"options_en",
	"options_id",
	"answer",
	"answer_display_en",
	"answer_display_id",
	"hint_en",
	"hint_id",
	"solution_en",
	"solution_id",
	"diagram_note",
	"qa_status",
	"qa_reviewer",
	"qa_reviewed_at",
	"qa_notes",
}

type CuratedPack struct {
	Version              string            `json:"version"`
	Brand                string            `json:"brand"`
	Scope                string            `json:"scope"`
	BilingualQaSignedOff bool              `json:"bilingualQaSignedOff"`
	Summary              CuratedPackStats  `json:"summary"`
	Questions            []CuratedQuestion `json:"questions"`
}

type CuratedPackStats struct {
	TotalQuestions int            `json:"totalQuestions"`
	ByGrade        map[string]int `json:"byGrade"`
	BySource       map[string]int `json:"bySource"`
	UniqueSkills   int            `json:"uniqueSkills"`
	TotalSkills    int            `json:"totalSkills"`
	EmptySkills    int            `json:"emptySkills"`
	ByQaStatus     map[string]int `json:"byQaStatus"`
}

type CuratedOption struct {
	ID    string                `json:"id"`
	Label mathengine.LocaleText `json:"label"`
}

type CuratedQuestion struct {
	Code          string                  `json:"code"`
	Grade         int                     `json:"grade"`
	TopicCode     string                  `json:"topicCode"`
	TopicName     mathengine.LocaleText   `json:"topicName"`
	SkillCode     string                  `json:"skillCode"`
	SkillName     mathengine.LocaleText   `json:"skillName"`
	Curricula     []string                `json:"curricula,omitempty"`
	Category      string                  `json:"category,omitempty"`
	HeuristicCode string                  `json:"heuristicCode,omitempty"`
	Difficulty    int                     `json:"difficulty"`
	InputType     string                  `json:"inputType"`
	Stem          mathengine.LocaleText   `json:"stem"`
	Options       []CuratedOption         `json:"options,omitempty"`
	Answer        string                  `json:"answer"`
	AnswerDisplay *mathengine.LocaleText  `json:"answerDisplay,omitempty"`
	Hint          mathengine.LocaleText   `json:"hint"`
	SolutionText  mathengine.LocaleText   `json:"solutionText"`
	Diagram       *mathengine.DiagramSpec `json:"diagram,omitempty"`
	DiagramNote   string                  `json:"diagramNote,omitempty"`
	Source        string                  `json:"source"`
	TemplateCode  string                  `json:"templateCode,omitempty"`
	QaStatus      string                  `json:"qaStatus"`
	QaReviewer    string                  `json:"qaReviewer"`
	QaReviewedAt  string                  `json:"qaReviewedAt"`
	QaNotes       string                  `json:"qaNotes"`
}

type curriculumDoc struct {
	Version string `json:"version"`
	Topics  []struct {
		Code         string                `json:"code"`
		Grade        int                   `json:"grade"`
		Order        int                   `json:"order"`
		Translations mathengine.LocaleText `json:"translations"`
	} `json:"topics"`
	Skills []curriculumSkill `json:"skills"`
}

type curriculumSkill struct {
	Code          string                `json:"code"`
	Grade         int                   `json:"grade"`
	TopicCode     string                `json:"topicCode"`
	Curricula     []string              `json:"curricula"`
	Category      string                `json:"category"`
	HeuristicCode string                `json:"heuristicCode"`
	Difficulty    int                   `json:"difficulty"`
	TemplateCode  string                `json:"templateCode"`
	Translations  mathengine.LocaleText `json:"translations"`
}

func normalizeStem(s string) string {
	return strings.ToLower(strings.Join(strings.Fields(strings.TrimSpace(s)), " "))
}

func formatAnswer(correctAnswers map[string]string) string {
	if len(correctAnswers) == 0 {
		return ""
	}
	if len(correctAnswers) == 1 {
		if val, ok := correctAnswers["answer"]; ok {
			return strings.TrimSpace(val)
		}
		if val, ok := correctAnswers["choice"]; ok {
			return strings.TrimSpace(val)
		}
	}
	if num, okN := correctAnswers["numerator"]; okN {
		if den, okD := correctAnswers["denominator"]; okD && len(correctAnswers) == 2 {
			return fmt.Sprintf("%s/%s", strings.TrimSpace(num), strings.TrimSpace(den))
		}
	}
	keys := make([]string, 0, len(correctAnswers))
	for k := range correctAnswers {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	parts := make([]string, 0, len(keys))
	for _, k := range keys {
		parts = append(parts, fmt.Sprintf("%s=%s", k, strings.TrimSpace(correctAnswers[k])))
	}
	return strings.Join(parts, "; ")
}

func parseAnswerMap(inputType, answer string) map[string]string {
	ans := strings.TrimSpace(answer)
	if ans == "" {
		return map[string]string{}
	}
	if inputType == string(mathengine.InputFraction) && strings.Contains(ans, "/") && !strings.Contains(ans, "=") {
		parts := strings.SplitN(ans, "/", 2)
		return map[string]string{
			"numerator":   strings.TrimSpace(parts[0]),
			"denominator": strings.TrimSpace(parts[1]),
		}
	}
	if strings.Contains(ans, "=") {
		out := map[string]string{}
		for _, seg := range strings.Split(ans, ";") {
			seg = strings.TrimSpace(seg)
			if seg == "" {
				continue
			}
			kv := strings.SplitN(seg, "=", 2)
			if len(kv) == 2 {
				out[strings.TrimSpace(kv[0])] = strings.TrimSpace(kv[1])
			}
		}
		if len(out) > 0 {
			return out
		}
	}
	return map[string]string{"answer": ans}
}

func formatOptions(opts []CuratedOption, locale string) string {
	if len(opts) == 0 {
		return ""
	}
	parts := make([]string, 0, len(opts))
	for _, o := range opts {
		label := o.Label.EN
		if locale == "id" {
			label = o.Label.ID
		}
		// Prevent delimiter collision during CSV round-trip.
		label = strings.ReplaceAll(strings.TrimSpace(label), " | ", " / ")
		parts = append(parts, fmt.Sprintf("%s: %s", strings.TrimSpace(o.ID), label))
	}
	return strings.Join(parts, " | ")
}

func parseOptions(enStr, idStr string) ([]CuratedOption, error) {
	enStr = strings.TrimSpace(enStr)
	idStr = strings.TrimSpace(idStr)
	if enStr == "" && idStr == "" {
		return nil, nil
	}
	if enStr == "" || idStr == "" {
		return nil, fmt.Errorf("both options_en and options_id must be provided together")
	}
	enItems, err := splitOptionString(enStr)
	if err != nil {
		return nil, fmt.Errorf("options_en: %w", err)
	}
	idItems, err := splitOptionString(idStr)
	if err != nil {
		return nil, fmt.Errorf("options_id: %w", err)
	}
	if len(enItems) != len(idItems) {
		return nil, fmt.Errorf("option count mismatch: en=%d id=%d", len(enItems), len(idItems))
	}
	out := make([]CuratedOption, 0, len(enItems))
	for i := range enItems {
		if enItems[i].key != idItems[i].key {
			return nil, fmt.Errorf("option key mismatch at index %d: en=%q id=%q", i, enItems[i].key, idItems[i].key)
		}
		out = append(out, CuratedOption{
			ID: enItems[i].key,
			Label: mathengine.LocaleText{
				EN: enItems[i].val,
				ID: idItems[i].val,
			},
		})
	}
	return out, nil
}

type kvPair struct {
	key string
	val string
}

func splitOptionString(s string) ([]kvPair, error) {
	rawParts := strings.Split(s, "|")
	out := make([]kvPair, 0, len(rawParts))
	seen := make(map[string]bool, len(rawParts))
	for _, p := range rawParts {
		p = strings.TrimSpace(p)
		if p == "" {
			continue
		}
		kv := strings.SplitN(p, ":", 2)
		if len(kv) != 2 {
			return nil, fmt.Errorf("invalid option format %q (expected KEY: label)", p)
		}
		k := strings.TrimSpace(kv[0])
		v := strings.TrimSpace(kv[1])
		if k == "" || v == "" {
			return nil, fmt.Errorf("empty option key or label in %q", p)
		}
		if seen[k] {
			return nil, fmt.Errorf("duplicate option key %q", k)
		}
		seen[k] = true
		out = append(out, kvPair{key: k, val: v})
	}
	if len(out) < 2 {
		return nil, fmt.Errorf("at least 2 options required, got %d", len(out))
	}
	return out, nil
}

func summarizeDiagram(d *mathengine.DiagramSpec) string {
	if d == nil || d.Type == "" {
		return ""
	}
	if len(d.Params) == 0 {
		return d.Type
	}
	keys := make([]string, 0, len(d.Params))
	for k := range d.Params {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	parts := make([]string, 0, len(keys))
	for _, k := range keys {
		v := d.Params[k]
		parts = append(parts, fmt.Sprintf("%s=%v", k, v))
	}
	summary := fmt.Sprintf("%s (%s)", d.Type, strings.Join(parts, ", "))
	if len(summary) > 180 {
		summary = summary[:177] + "..."
	}
	return summary
}

// Guard against accidental external brand references without embedding literal strings.
func forbiddenTokens() []string {
	raw := [][]byte{
		{107, 111, 111, 98, 105, 116, 115},
		{107, 111, 111, 99, 108, 97, 115, 115},
		{107, 111, 111, 113, 117, 105, 122},
		{107, 111, 111, 99, 104, 97, 108, 108, 101, 110, 103, 101},
		{107, 111, 111, 104, 105, 115, 116, 111, 114, 121},
		{115, 112, 97, 114, 107, 105},
		{107, 111, 107, 111},
	}
	out := make([]string, len(raw))
	for i, b := range raw {
		out[i] = string(b)
	}
	return out
}

func containsForbiddenBrand(text string) bool {
	lower := strings.ToLower(text)
	for _, tok := range forbiddenTokens() {
		if strings.Contains(lower, tok) {
			return true
		}
	}
	return false
}
