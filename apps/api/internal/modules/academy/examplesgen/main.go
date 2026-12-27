// Command examplesgen generates deterministic, separate EN and ID read-only
// worked example bundles for every Space Academy lesson from mathengine (with
// authored supplemental bilingual fallbacks for tiny template pools or fixed-
// answer MCQs where the 4 live drill questions cannot leave a distinct problem).
//
// Usage (from apps/api):
//
//	go run ./internal/modules/academy/examplesgen
package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"

	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
)

type manifestDoc struct {
	Version string          `json:"version"`
	Topics  []manifestTopic `json:"topics"`
}

type manifestTopic struct {
	Code    string           `json:"code"`
	Grade   int              `json:"grade"`
	AgeBand string           `json:"ageBand"`
	Lessons []manifestLesson `json:"lessons"`
}

type manifestLesson struct {
	Code         string            `json:"code"`
	AgeBand      string            `json:"ageBand"`
	TemplateCode string            `json:"templateCode"`
	SkillCode    string            `json:"skillCode"`
	Translations map[string]string `json:"translations"`
	StoryVideo   map[string]string `json:"storyVideo"`
	ConceptVideo map[string]string `json:"conceptVideo"`
}

type localizedText struct {
	EN string `json:"en"`
	ID string `json:"id"`
}

func (l localizedText) forLocale(locale string) string {
	if locale == "id" {
		return l.ID
	}
	return l.EN
}

type supplementalFile struct {
	Version      string                         `json:"version"`
	ReviewStatus string                         `json:"reviewStatus,omitempty"`
	Examples     map[string]supplementalExample `json:"examples"`
}

type supplementalOption struct {
	Key string `json:"key"`
	EN  string `json:"en"`
	ID  string `json:"id"`
}

type supplementalStep struct {
	Text    localizedText           `json:"text"`
	Diagram *mathengine.DiagramSpec `json:"diagram,omitempty"`
}

type supplementalExample struct {
	ReviewStatus   string        `json:"reviewStatus,omitempty"`
	Note           string        `json:"note"`
	Stem           localizedText `json:"stem"`
	ConceptSummary localizedText `json:"conceptSummary"`
	Hints          struct {
		EN []string `json:"en"`
		ID []string `json:"id"`
	} `json:"hints"`
	Diagram *mathengine.DiagramSpec `json:"diagram,omitempty"`
	Options []supplementalOption    `json:"options,omitempty"`
	Steps   []supplementalStep      `json:"steps"`
	Answer  localizedText           `json:"answer"`
	Recap   localizedText           `json:"recap"`
}

// WorkedExampleOption is a read-only MCQ choice rendered inside a worked example.
type WorkedExampleOption struct {
	Key   string `json:"key"`
	Label string `json:"label"`
}

// WorkedExampleStep is one step in the read-only explanation sequence.
type WorkedExampleStep struct {
	Text    string                  `json:"text"`
	Diagram *mathengine.DiagramSpec `json:"diagram,omitempty"`
}

// WorkedExampleDTO is the per-locale, read-only worked example JSON payload.
// It is strictly separated from live drill questions and contains zero progress state.
type WorkedExampleDTO struct {
	LessonCode     string                  `json:"lessonCode"`
	Grade          int                     `json:"grade"`
	SkillCode      string                  `json:"skillCode"`
	Title          string                  `json:"title"`
	ConceptTitle   string                  `json:"conceptTitle"`
	Source         string                  `json:"source"` // "mathengine" | "supplemental"
	ReviewStatus   string                  `json:"reviewStatus,omitempty"`
	Seed           int64                   `json:"seed,omitempty"`
	Stem           string                  `json:"stem"`
	ConceptSummary string                  `json:"conceptSummary"`
	Hints          []string                `json:"hints,omitempty"`
	Diagram        *mathengine.DiagramSpec `json:"diagram,omitempty"`
	Options        []WorkedExampleOption   `json:"options,omitempty"`
	Steps          []WorkedExampleStep     `json:"steps"`
	Answer         string                  `json:"answer"`
	Recap          string                  `json:"recap,omitempty"`
}

// GradeBundle holds all worked examples for a single (locale, grade) chunk.
type GradeBundle struct {
	Version  string                      `json:"version"`
	Locale   string                      `json:"locale"`
	Grade    int                         `json:"grade"`
	Examples map[string]WorkedExampleDTO `json:"examples"`
}

// ManifestEntry summarizes one lesson's worked example for coverage checks without
// exposing any live drill answers or live drill hashes.
type ManifestEntry struct {
	LessonCode   string `json:"lessonCode"`
	TopicCode    string `json:"topicCode"`
	Grade        int    `json:"grade"`
	SkillCode    string `json:"skillCode"`
	TemplateCode string `json:"templateCode"`
	Source       string `json:"source"` // "mathengine" | "supplemental"
	ReviewStatus string `json:"reviewStatus,omitempty"`
	Seed         int64  `json:"seed,omitempty"`
	HasDiagramEN bool   `json:"hasDiagramEn"`
	HasDiagramID bool   `json:"hasDiagramId"`
	StepCountEN  int    `json:"stepCountEn"`
	StepCountID  int    `json:"stepCountId"`
	HasHintsEN   bool   `json:"hasHintsEn"`
	HasHintsID   bool   `json:"hasHintsId"`
}

// ManifestFile lists every lesson's worked-example metadata without bundling all lesson prose.
type ManifestFile struct {
	Version                    string          `json:"version"`
	Total                      int             `json:"total"`
	ByGrade                    map[string]int  `json:"byGrade"`
	BySrc                      map[string]int  `json:"bySource"`
	PendingSupplementalCount   int             `json:"pendingSupplementalCount"`
	PendingSupplementalLessons []string        `json:"pendingSupplementalLessons"`
	Lessons                    []ManifestEntry `json:"lessons"`
}

// seedForLessonQuestion and lessonQuestionSeeds MUST match
// apps/api/internal/modules/academy/service.go.
func seedForLessonQuestion(lessonCode string, idx int) int64 {
	var h int64 = 500
	for _, ch := range lessonCode {
		h = h*31 + int64(ch)
	}
	if h < 0 {
		h = -h
	}
	return h%100000 + int64(idx*17)
}

func normalizeFingerprintText(s string) string {
	return strings.Join(strings.Fields(strings.ToLower(s)), " ")
}

func canonicalQuestionFingerprint(q mathengine.RenderedQuestion) string {
	options := make([]string, 0, len(q.Options))
	for _, opt := range q.Options {
		options = append(options, normalizeFingerprintText(opt.Label))
	}
	sort.Strings(options)
	diagram := ""
	if q.Diagram != nil {
		if raw, err := json.Marshal(q.Diagram); err == nil {
			diagram = string(raw)
		} else {
			diagram = fmt.Sprintf("%+v", q.Diagram)
		}
	}
	stem := normalizeFingerprintText(q.Stem)
	raw, err := json.Marshal(struct {
		Stem    string   `json:"stem"`
		Options []string `json:"options"`
		Diagram string   `json:"diagram"`
	}{Stem: stem, Options: options, Diagram: diagram})
	if err != nil {
		return fmt.Sprintf("%s|%v|%s", stem, options, diagram)
	}
	return string(raw)
}

func lessonQuestionSeeds(lessonCode, templateCode string) [4]int64 {
	var seeds [4]int64
	seenFP := make(map[string]bool, 4)
	usedSeed := make(map[int64]bool, 4)
	ver := mathengine.CurrentTemplateVersion(templateCode)
	for i := 0; i < 4; i++ {
		base := seedForLessonQuestion(lessonCode, i+1)
		chosen := base
		for attempt := 0; attempt < 200; attempt++ {
			cand := base + int64(attempt)
			if usedSeed[cand] {
				continue
			}
			prob, ok := mathengine.GenerateByCodeVersion(templateCode, ver, cand, "en")
			if !ok {
				chosen = cand
				break
			}
			fp := canonicalQuestionFingerprint(prob.Question)
			if !seenFP[fp] {
				chosen = cand
				seenFP[fp] = true
				break
			}
		}
		usedSeed[chosen] = true
		seeds[i] = chosen
	}
	return seeds
}

var (
	nonAlphaNumRe = regexp.MustCompile(`[^\p{L}\p{N}]+`)
	spaceRe       = regexp.MustCompile(`\s+`)
)

func normalizeStem(s string) string {
	cleaned := nonAlphaNumRe.ReplaceAllString(strings.ToLower(s), " ")
	return strings.TrimSpace(spaceRe.ReplaceAllString(cleaned, " "))
}

func normalizeOptionLabel(s string) string {
	return strings.TrimSpace(spaceRe.ReplaceAllString(strings.ToLower(s), " "))
}

func sha256Short(raw []byte) string {
	sum := sha256.Sum256(raw)
	return fmt.Sprintf("%x", sum[:8])
}

// problemFingerprint hashes ONLY the visible problem (normalizedStem, diagram, sortedOptions).
// Question.Parts is deliberately excluded so generated and supplemental examples compare symmetrically.
func problemFingerprint(stem string, diagram *mathengine.DiagramSpec, options []string) string {
	sortedOpts := make([]string, len(options))
	for i, o := range options {
		sortedOpts[i] = normalizeOptionLabel(o)
	}
	sort.Strings(sortedOpts)
	b, _ := json.Marshal(struct {
		Stem    string                  `json:"stem"`
		Diagram *mathengine.DiagramSpec `json:"diagram,omitempty"`
		Options []string                `json:"options,omitempty"`
	}{
		Stem:    normalizeStem(stem),
		Diagram: diagram,
		Options: sortedOpts,
	})
	return sha256Short(b)
}

func generatedOptionLabels(opts []mathengine.MCQOption) []string {
	out := make([]string, len(opts))
	for i, o := range opts {
		out[i] = strings.TrimSpace(o.Label)
	}
	return out
}

func generatedMCQCorrectLabel(p mathengine.GeneratedProblem) string {
	if p.Question.InputType != mathengine.InputMCQ {
		return ""
	}
	key := strings.TrimSpace(p.Solution.CorrectAnswers["choice"])
	if key == "" {
		key = strings.TrimSpace(p.Solution.CorrectAnswers["answer"])
	}
	for _, opt := range p.Question.Options {
		if opt.Key == key {
			return normalizeOptionLabel(opt.Label)
		}
	}
	return ""
}

func supplementalMCQCorrectLabel(answer string, opts []WorkedExampleOption) string {
	if len(opts) == 0 {
		return ""
	}
	parts := strings.SplitN(strings.TrimSpace(answer), ".", 2)
	if len(parts) == 2 {
		key := strings.TrimSpace(parts[0])
		for _, opt := range opts {
			if opt.Key == key {
				return normalizeOptionLabel(opt.Label)
			}
		}
	}
	return normalizeOptionLabel(answer)
}

func mcqStemAnswerKey(stem, correctLabel string) string {
	return normalizeStem(stem) + "::" + normalizeOptionLabel(correctLabel)
}

func formatAnswer(p mathengine.GeneratedProblem, locale string) string {
	if p.Question.InputType == mathengine.InputMCQ {
		key := strings.TrimSpace(p.Solution.CorrectAnswers["choice"])
		if key == "" {
			key = strings.TrimSpace(p.Solution.CorrectAnswers["answer"])
		}
		for _, opt := range p.Question.Options {
			if opt.Key == key {
				return fmt.Sprintf("%s. %s", opt.Key, opt.Label)
			}
		}
		return key
	}
	if len(p.Question.Parts) > 1 {
		segments := make([]string, 0, len(p.Question.Parts))
		for _, part := range p.Question.Parts {
			val := strings.TrimSpace(p.Solution.CorrectAnswers[part.Key])
			if val == "" {
				continue
			}
			formatted := joinValueWithAffix(part.Prefix, formatLocalizedNumber(val, locale), part.Suffix)
			if strings.TrimSpace(part.Label) != "" {
				segments = append(segments, fmt.Sprintf("%s: %s", strings.TrimSpace(part.Label), formatted))
			} else {
				segments = append(segments, formatted)
			}
		}
		if len(segments) > 0 {
			return strings.Join(segments, " • ")
		}
	}
	if val, ok := p.Solution.CorrectAnswers["answer"]; ok && strings.TrimSpace(val) != "" {
		prefix := ""
		suffix := ""
		if len(p.Question.Parts) == 1 {
			prefix = p.Question.Parts[0].Prefix
			suffix = p.Question.Parts[0].Suffix
		}
		if locale == "id" && strings.TrimSpace(suffix) == "km/h" {
			suffix = "km/jam"
		}
		return joinValueWithAffix(prefix, formatLocalizedNumber(val, locale), suffix)
	}
	keys := make([]string, 0, len(p.Solution.CorrectAnswers))
	for k := range p.Solution.CorrectAnswers {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	parts := make([]string, 0, len(keys))
	for _, k := range keys {
		parts = append(parts, fmt.Sprintf("%s: %s", k, formatLocalizedNumber(p.Solution.CorrectAnswers[k], locale)))
	}
	return strings.Join(parts, " • ")
}

func buildFromMathengine(ls manifestLesson, grade int, locale string, prob mathengine.GeneratedProblem, seed int64) WorkedExampleDTO {
	hints := make([]string, 0, len(prob.Question.Hints))
	for _, h := range prob.Question.Hints {
		if trimmed := strings.TrimSpace(h); trimmed != "" {
			hints = append(hints, trimmed)
		}
	}
	steps := make([]WorkedExampleStep, 0, len(prob.Solution.Steps))
	for _, st := range prob.Solution.Steps {
		if strings.TrimSpace(st.Text) == "" {
			continue
		}
		steps = append(steps, WorkedExampleStep{
			Text:    localizeStepText(strings.TrimSpace(st.Text), locale),
			Diagram: st.Diagram,
		})
	}
	steps = enrichSteps(ls.Code, locale, prob, steps)
	for i := range steps {
		steps[i].Text = groupThousands(steps[i].Text, locale)
	}

	var opts []WorkedExampleOption
	if len(prob.Question.Options) > 0 {
		opts = make([]WorkedExampleOption, len(prob.Question.Options))
		for i, o := range prob.Question.Options {
			opts[i] = WorkedExampleOption{Key: o.Key, Label: o.Label}
		}
	}
	summary := strings.TrimSpace(ls.ConceptVideo[locale])
	if len(hints) > 0 {
		summary = hints[0]
	}
	recap := ""
	if locale == "id" {
		recap = fmt.Sprintf("Sekarang coba soal serupa untuk %s di Latihan Terbimbing.", strings.TrimSpace(ls.Translations["id"]))
	} else {
		recap = fmt.Sprintf("Now try similar problems for %s in Guided Practice.", strings.TrimSpace(ls.Translations["en"]))
	}
	return WorkedExampleDTO{
		LessonCode:     ls.Code,
		Grade:          grade,
		SkillCode:      ls.SkillCode,
		Title:          strings.TrimSpace(ls.Translations[locale]),
		ConceptTitle:   strings.TrimSpace(ls.ConceptVideo[locale]),
		Source:         "mathengine",
		Seed:           seed,
		Stem:           strings.TrimSpace(prob.Question.Stem),
		ConceptSummary: summary,
		Hints:          hints,
		Diagram:        prob.Question.Diagram,
		Options:        opts,
		Steps:          steps,
		Answer:         formatAnswer(prob, locale),
		Recap:          recap,
	}
}

func buildFromSupplemental(ls manifestLesson, grade int, locale string, sup supplementalExample, defaultStatus string) WorkedExampleDTO {
	hints := sup.Hints.EN
	if locale == "id" {
		hints = sup.Hints.ID
	}
	steps := make([]WorkedExampleStep, 0, len(sup.Steps))
	for _, st := range sup.Steps {
		steps = append(steps, WorkedExampleStep{
			Text:    strings.TrimSpace(st.Text.forLocale(locale)),
			Diagram: st.Diagram,
		})
	}
	var opts []WorkedExampleOption
	if len(sup.Options) > 0 {
		opts = make([]WorkedExampleOption, len(sup.Options))
		for i, o := range sup.Options {
			label := o.EN
			if locale == "id" {
				label = o.ID
			}
			opts[i] = WorkedExampleOption{Key: o.Key, Label: label}
		}
	}
	status := strings.TrimSpace(sup.ReviewStatus)
	if status == "" {
		status = strings.TrimSpace(defaultStatus)
	}
	if status == "" {
		status = "pending"
	}
	return WorkedExampleDTO{
		LessonCode:     ls.Code,
		Grade:          grade,
		SkillCode:      ls.SkillCode,
		Title:          strings.TrimSpace(ls.Translations[locale]),
		ConceptTitle:   strings.TrimSpace(ls.ConceptVideo[locale]),
		Source:         "supplemental",
		ReviewStatus:   status,
		Stem:           strings.TrimSpace(sup.Stem.forLocale(locale)),
		ConceptSummary: strings.TrimSpace(sup.ConceptSummary.forLocale(locale)),
		Hints:          hints,
		Diagram:        sup.Diagram,
		Options:        opts,
		Steps:          steps,
		Answer:         strings.TrimSpace(sup.Answer.forLocale(locale)),
		Recap:          strings.TrimSpace(sup.Recap.forLocale(locale)),
	}
}

// brokenFormatRe matches text left behind by a missing map key or a wrong fmt verb,
// such as "<nil>" or "%!d(string=x)".
var brokenFormatRe = regexp.MustCompile(`<nil>|%!`)

// brokenFormatting returns the first learner-visible text holding a formatting artifact.
func brokenFormatting(dto WorkedExampleDTO) string {
	texts := append([]string{dto.Title, dto.ConceptTitle, dto.Stem, dto.ConceptSummary, dto.Answer, dto.Recap}, dto.Hints...)
	for _, o := range dto.Options {
		texts = append(texts, o.Label)
	}
	for _, st := range dto.Steps {
		texts = append(texts, st.Text)
	}
	for _, txt := range texts {
		if brokenFormatRe.MatchString(txt) {
			return txt
		}
	}
	return ""
}

func decodeStrict(raw []byte, dest any) error {
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.DisallowUnknownFields()
	if err := dec.Decode(dest); err != nil {
		return err
	}
	if err := dec.Decode(&struct{}{}); err != io.EOF {
		return errors.New("unexpected trailing JSON content")
	}
	return nil
}

type generatedOutputs struct {
	Bundles  map[string]map[int]GradeBundle // locale -> grade -> bundle
	Manifest ManifestFile
}

// GeneratorOptions controls optional validation during worked-example generation.
type GeneratorOptions struct {
	RequireApprovedSupplemental bool
}

func generate(manifestRaw, supplementalRaw []byte, options GeneratorOptions) (generatedOutputs, error) {
	var doc manifestDoc
	if err := json.Unmarshal(manifestRaw, &doc); err != nil {
		return generatedOutputs{}, fmt.Errorf("decode academy manifest: %w", err)
	}
	var supDoc supplementalFile
	if err := decodeStrict(supplementalRaw, &supDoc); err != nil {
		return generatedOutputs{}, fmt.Errorf("decode supplemental examples: %w", err)
	}

	knownLessons := map[string]bool{}
	bundles := map[string]map[int]GradeBundle{
		"en": {},
		"id": {},
	}
	for _, loc := range []string{"en", "id"} {
		for g := 1; g <= 6; g++ {
			bundles[loc][g] = GradeBundle{
				Version:  "1.0.0",
				Locale:   loc,
				Grade:    g,
				Examples: map[string]WorkedExampleDTO{},
			}
		}
	}

	byGrade := map[string]int{}
	bySrc := map[string]int{"mathengine": 0, "supplemental": 0}
	entries := make([]ManifestEntry, 0)
	pendingSupplemental := make([]string, 0)
	var errs []error

	for _, tp := range doc.Topics {
		for _, ls := range tp.Lessons {
			knownLessons[ls.Code] = true

			liveSeeds := map[int64]bool{}
			liveENKeys := map[string]bool{}
			liveIDKeys := map[string]bool{}
			liveENStems := map[string]bool{}
			liveIDStems := map[string]bool{}
			liveENMCQAns := map[string]bool{}
			liveIDMCQAns := map[string]bool{}
			recordLiveDrill := func(s int64, pe, pi mathengine.GeneratedProblem) {
				liveSeeds[s] = true
				ke := problemFingerprint(pe.Question.Stem, pe.Question.Diagram, generatedOptionLabels(pe.Question.Options))
				ki := problemFingerprint(pi.Question.Stem, pi.Question.Diagram, generatedOptionLabels(pi.Question.Options))
				liveENKeys[ke] = true
				liveIDKeys[ki] = true
				liveENStems[normalizeStem(pe.Question.Stem)] = true
				liveIDStems[normalizeStem(pi.Question.Stem)] = true
				if pe.Question.InputType == mathengine.InputMCQ {
					if lbl := generatedMCQCorrectLabel(pe); lbl != "" {
						liveENMCQAns[mcqStemAnswerKey(pe.Question.Stem, lbl)] = true
					}
				}
				if pi.Question.InputType == mathengine.InputMCQ {
					if lbl := generatedMCQCorrectLabel(pi); lbl != "" {
						liveIDMCQAns[mcqStemAnswerKey(pi.Question.Stem, lbl)] = true
					}
				}
			}

			for _, s := range lessonQuestionSeeds(ls.Code, ls.TemplateCode) {
				pe, okE := mathengine.GenerateByCode(ls.TemplateCode, s, "en")
				pi, okI := mathengine.GenerateByCode(ls.TemplateCode, s, "id")
				if !okE || !okI {
					errs = append(errs, fmt.Errorf("lesson %s: mathengine.GenerateByCode(%q, %d) failed", ls.Code, ls.TemplateCode, s))
					continue
				}
				recordLiveDrill(s, pe, pi)
			}
			for idx := 1; idx <= 4; idx++ {
				s := seedForLessonQuestion(ls.Code, idx)
				pe, okE := mathengine.GenerateByCodeVersion(ls.TemplateCode, 0, s, "en")
				pi, okI := mathengine.GenerateByCodeVersion(ls.TemplateCode, 0, s, "id")
				if !okE || !okI {
					errs = append(errs, fmt.Errorf("lesson %s: mathengine.GenerateByCodeVersion(%q, 0, %d) failed", ls.Code, ls.TemplateCode, s))
					continue
				}
				recordLiveDrill(s, pe, pi)
			}

			var enDTO, idDTO WorkedExampleDTO
			found := false

			// Prefer explicit supplemental examples when provided so fixed-answer MCQs
			// (such as g3-fr-l4) and tiny pools always ship distinct problems.
			if sup, hasSup := supDoc.Examples[ls.Code]; hasSup {
				enDTO = buildFromSupplemental(ls, tp.Grade, "en", sup, supDoc.ReviewStatus)
				idDTO = buildFromSupplemental(ls, tp.Grade, "id", sup, supDoc.ReviewStatus)
				stemEN := normalizeStem(enDTO.Stem)
				stemID := normalizeStem(idDTO.Stem)
				if stemEN == "" || stemID == "" || stemEN == stemID {
					errs = append(errs, fmt.Errorf("lesson %s: supplemental example must have non-empty distinct EN/ID stems", ls.Code))
					continue
				}
				if len(enDTO.Steps) == 0 || len(idDTO.Steps) == 0 {
					errs = append(errs, fmt.Errorf("lesson %s: supplemental example must have non-empty EN/ID explanation steps", ls.Code))
					continue
				}
				if enDTO.Answer == "" || idDTO.Answer == "" {
					errs = append(errs, fmt.Errorf("lesson %s: supplemental example must have non-empty EN/ID answers", ls.Code))
					continue
				}
				if strings.TrimSpace(enDTO.ConceptSummary) == "" || strings.TrimSpace(idDTO.ConceptSummary) == "" {
					errs = append(errs, fmt.Errorf("lesson %s: supplemental example must have non-empty EN/ID concept summaries", ls.Code))
					continue
				}
				optEN := make([]string, len(enDTO.Options))
				for i, o := range enDTO.Options {
					optEN[i] = o.Label
				}
				optID := make([]string, len(idDTO.Options))
				for i, o := range idDTO.Options {
					optID[i] = o.Label
				}
				ke := problemFingerprint(enDTO.Stem, enDTO.Diagram, optEN)
				ki := problemFingerprint(idDTO.Stem, idDTO.Diagram, optID)
				if liveENKeys[ke] || liveIDKeys[ki] {
					errs = append(errs, fmt.Errorf("lesson %s: supplemental example collides with a live drill problem", ls.Code))
					continue
				}
				if enDTO.Diagram == nil && len(enDTO.Options) == 0 && (liveENStems[stemEN] || liveIDStems[stemID]) {
					errs = append(errs, fmt.Errorf("lesson %s: supplemental example stem collides with a live drill problem", ls.Code))
					continue
				}
				if len(enDTO.Options) > 0 {
					ansEN := supplementalMCQCorrectLabel(enDTO.Answer, enDTO.Options)
					ansID := supplementalMCQCorrectLabel(idDTO.Answer, idDTO.Options)
					if liveENMCQAns[mcqStemAnswerKey(enDTO.Stem, ansEN)] || liveIDMCQAns[mcqStemAnswerKey(idDTO.Stem, ansID)] {
						errs = append(errs, fmt.Errorf("lesson %s: supplemental MCQ example leaks a live drill stem and answer", ls.Code))
						continue
					}
				}
				found = true
			}

			if !found {
				baseSeed := seedForLessonQuestion(ls.Code, 1) + 777777
				for attempt := 0; attempt < 500; attempt++ {
					cand := baseSeed + int64(attempt*97+13)
					if liveSeeds[cand] {
						continue
					}
					pe, okE := mathengine.GenerateByCode(ls.TemplateCode, cand, "en")
					pi, okI := mathengine.GenerateByCode(ls.TemplateCode, cand, "id")
					if !okE || !okI {
						continue
					}
					stemEN := normalizeStem(pe.Question.Stem)
					stemID := normalizeStem(pi.Question.Stem)
					if stemEN == "" || stemID == "" || stemEN == stemID {
						continue
					}
					ke := problemFingerprint(pe.Question.Stem, pe.Question.Diagram, generatedOptionLabels(pe.Question.Options))
					ki := problemFingerprint(pi.Question.Stem, pi.Question.Diagram, generatedOptionLabels(pi.Question.Options))
					if liveENKeys[ke] || liveIDKeys[ki] {
						continue
					}
					if pe.Question.Diagram == nil && len(pe.Question.Options) == 0 && (liveENStems[stemEN] || liveIDStems[stemID]) {
						continue
					}
					if pe.Question.InputType == mathengine.InputMCQ {
						if liveENMCQAns[mcqStemAnswerKey(pe.Question.Stem, generatedMCQCorrectLabel(pe))] ||
							liveIDMCQAns[mcqStemAnswerKey(pi.Question.Stem, generatedMCQCorrectLabel(pi))] {
							continue
						}
					}
					candidateEN := buildFromMathengine(ls, tp.Grade, "en", pe, cand)
					candidateID := buildFromMathengine(ls, tp.Grade, "id", pi, cand)
					if len(candidateEN.Steps) == 0 || len(candidateID.Steps) == 0 {
						continue
					}
					if !teachesLessonConcept(ls.Code, pe) {
						continue
					}
					if candidateEN.Answer == "" || candidateID.Answer == "" {
						continue
					}
					enDTO = candidateEN
					idDTO = candidateID
					found = true
					break
				}
			}

			if !found {
				errs = append(errs, fmt.Errorf("lesson %s (%s): no distinct mathengine example found and no supplemental example provided", ls.Code, ls.TemplateCode))
				continue
			}

			for _, dto := range []WorkedExampleDTO{enDTO, idDTO} {
				if bad := brokenFormatting(dto); bad != "" {
					errs = append(errs, fmt.Errorf("lesson %s: broken text formatting %q", ls.Code, bad))
				}
			}

			bundles["en"][tp.Grade].Examples[ls.Code] = enDTO
			bundles["id"][tp.Grade].Examples[ls.Code] = idDTO
			byGrade[fmt.Sprintf("%d", tp.Grade)]++
			bySrc[enDTO.Source]++
			if enDTO.Source == "supplemental" && strings.TrimSpace(enDTO.ReviewStatus) != "approved" {
				pendingSupplemental = append(pendingSupplemental, ls.Code)
			}

			entries = append(entries, ManifestEntry{
				LessonCode:   ls.Code,
				TopicCode:    tp.Code,
				Grade:        tp.Grade,
				SkillCode:    ls.SkillCode,
				TemplateCode: ls.TemplateCode,
				Source:       enDTO.Source,
				ReviewStatus: enDTO.ReviewStatus,
				Seed:         enDTO.Seed,
				HasDiagramEN: enDTO.Diagram != nil,
				HasDiagramID: idDTO.Diagram != nil,
				StepCountEN:  len(enDTO.Steps),
				StepCountID:  len(idDTO.Steps),
				HasHintsEN:   len(enDTO.Hints) > 0,
				HasHintsID:   len(idDTO.Hints) > 0,
			})
		}
	}

	// Ensure supplemental_examples.json has no stale/orphan keys.
	var orphanKeys []string
	for code := range supDoc.Examples {
		if !knownLessons[code] {
			orphanKeys = append(orphanKeys, code)
		}
	}
	sort.Strings(orphanKeys)
	for _, code := range orphanKeys {
		errs = append(errs, fmt.Errorf("supplemental example %q does not match any lesson in manifest", code))
	}
	sort.Strings(pendingSupplemental)
	if options.RequireApprovedSupplemental && len(pendingSupplemental) > 0 {
		errs = append(errs, fmt.Errorf("supplemental worked examples require reviewStatus \"approved\"; pending: %s", strings.Join(pendingSupplemental, ", ")))
	}

	if len(errs) > 0 {
		return generatedOutputs{}, errors.Join(errs...)
	}

	sort.Slice(entries, func(i, j int) bool {
		if entries[i].Grade != entries[j].Grade {
			return entries[i].Grade < entries[j].Grade
		}
		return entries[i].LessonCode < entries[j].LessonCode
	})

	return generatedOutputs{
		Bundles: bundles,
		Manifest: ManifestFile{
			Version:                    "1.0.0",
			Total:                      len(entries),
			ByGrade:                    byGrade,
			BySrc:                      bySrc,
			PendingSupplementalCount:   len(pendingSupplemental),
			PendingSupplementalLessons: pendingSupplemental,
			Lessons:                    entries,
		},
	}, nil
}

func marshalJSON(v any) ([]byte, error) {
	raw, err := json.MarshalIndent(v, "", "  ")
	if err != nil {
		return nil, err
	}
	return append(raw, '\n'), nil
}

func writeJSON(path string, v any) error {
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return err
	}
	raw, err := marshalJSON(v)
	if err != nil {
		return err
	}
	tmp := path + ".tmp"
	if err := os.WriteFile(tmp, raw, 0o644); err != nil {
		return err
	}
	return os.Rename(tmp, path)
}

func main() {
	manifestPath := flag.String("manifest", "../../content/academy/g1-g6-lessons.json", "path to content/academy/g1-g6-lessons.json")
	supplementalPath := flag.String("supplemental", "internal/modules/academy/examplesgen/supplemental_examples.json", "path to supplemental_examples.json")
	outDir := flag.String("out", "../../apps/web/src/routes/$locale/academy/examples/data", "output directory for generated EN/ID worked example JSON chunks")
	requireApprovedSupplemental := flag.Bool("require-approved-supplemental", false, "fail unless every supplemental example has reviewStatus \"approved\"")
	flag.Parse()

	manifestRaw, err := os.ReadFile(*manifestPath)
	if err != nil {
		fmt.Fprintf(os.Stderr, "examplesgen: read manifest: %v\n", err)
		os.Exit(1)
	}
	supplementalRaw, err := os.ReadFile(*supplementalPath)
	if err != nil {
		fmt.Fprintf(os.Stderr, "examplesgen: read supplemental examples: %v\n", err)
		os.Exit(1)
	}
	out, err := generate(manifestRaw, supplementalRaw, GeneratorOptions{RequireApprovedSupplemental: *requireApprovedSupplemental})
	if err != nil {
		fmt.Fprintf(os.Stderr, "examplesgen: generation failed:\n%v\n", err)
		os.Exit(1)
	}
	for _, loc := range []string{"en", "id"} {
		for g := 1; g <= 6; g++ {
			target := filepath.Join(*outDir, loc, fmt.Sprintf("g%d.json", g))
			if err := writeJSON(target, out.Bundles[loc][g]); err != nil {
				fmt.Fprintf(os.Stderr, "examplesgen: write %s: %v\n", target, err)
				os.Exit(1)
			}
		}
	}
	manifestOut := filepath.Join(*outDir, "manifest.json")
	if err := writeJSON(manifestOut, out.Manifest); err != nil {
		fmt.Fprintf(os.Stderr, "examplesgen: write %s: %v\n", manifestOut, err)
		os.Exit(1)
	}
	fmt.Printf("examplesgen: wrote %d worked examples (mathengine=%d, supplemental=%d) to %s\n",
		out.Manifest.Total, out.Manifest.BySrc["mathengine"], out.Manifest.BySrc["supplemental"], *outDir)
}
