// Command gen validates content/academy/g1-g6-lessons.json against the
// curricula manifest and mathengine registry, then emits deterministic,
// gofmt-formatted catalog code into package academy without any runtime
// dependency on the repository checkout.
//
// Usage (from apps/api):
//
//	go generate ./internal/modules/academy
package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"go/format"
	"io"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"

	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
)

type manifestDoc struct {
	Version string          `json:"version"`
	Topics  []manifestTopic `json:"topics"`
}

type manifestTopic struct {
	Code         string            `json:"code"`
	Grade        int               `json:"grade"`
	AgeBand      string            `json:"ageBand"`
	TotalScrolls *int              `json:"totalScrolls"`
	Translations map[string]string `json:"translations"`
	Lessons      []manifestLesson  `json:"lessons"`
}

type manifestLesson struct {
	Code         string              `json:"code"`
	TopicCode    string              `json:"topicCode,omitempty"`
	AgeBand      string              `json:"ageBand"`
	TemplateCode string              `json:"templateCode"`
	TemplatePool []string            `json:"templatePool,omitempty"`
	SkillCode    string              `json:"skillCode"`
	Translations map[string]string   `json:"translations"`
	StoryVideo   map[string]string   `json:"storyVideo"`
	ConceptVideo map[string]string   `json:"conceptVideo"`
	SelfCheck    []manifestSelfCheck `json:"selfCheck"`
	TeachingBody json.RawMessage     `json:"teachingBody,omitempty"`
}

type manifestSelfCheck struct {
	Key string `json:"key"`
	EN  string `json:"en"`
	ID  string `json:"id"`
}

type curriculaDoc struct {
	Topics []curriculumTopic `json:"topics"`
	Skills []curriculumSkill `json:"skills"`
}

type curriculumTopic struct {
	Code         string            `json:"code"`
	Grade        int               `json:"grade"`
	Order        int               `json:"order"`
	Translations map[string]string `json:"translations"`
}

type curriculumSkill struct {
	Code         string   `json:"code"`
	Grade        int      `json:"grade"`
	TopicCode    string   `json:"topicCode"`
	Curricula    []string `json:"curricula"`
	TemplateCode string   `json:"templateCode"`
}

func decodeStrict(raw []byte, dest any) error {
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.DisallowUnknownFields()
	if err := dec.Decode(dest); err != nil {
		return err
	}
	if err := dec.Decode(&struct{}{}); err != io.EOF {
		return fmt.Errorf("unexpected trailing JSON content")
	}
	return nil
}

func isValidCode(s string) bool {
	return s != "" && strings.TrimSpace(s) == s
}

func checkLocaleMap(errs *[]error, owner, field string, m map[string]string) {
	for _, loc := range []string{"en", "id"} {
		if strings.TrimSpace(m[loc]) == "" {
			*errs = append(*errs, fmt.Errorf("%s: missing %s locale %q", owner, field, loc))
		}
	}
	var unexpected []string
	for loc := range m {
		if loc != "en" && loc != "id" {
			unexpected = append(unexpected, loc)
		}
	}
	sort.Strings(unexpected)
	for _, loc := range unexpected {
		*errs = append(*errs, fmt.Errorf("%s: unexpected %s locale %q", owner, field, loc))
	}
}

// parseAndValidate returns both the validated academy manifest and optional curricula index data.
func parseAndValidate(manifestRaw, curriculaRaw []byte, templates []mathengine.TemplateMeta) (manifestDoc, curriculaDoc, error) {
	var doc manifestDoc
	if err := decodeStrict(manifestRaw, &doc); err != nil {
		return manifestDoc{}, curriculaDoc{}, fmt.Errorf("decode academy manifest: %w", err)
	}

	var curr curriculaDoc
	if err := json.Unmarshal(curriculaRaw, &curr); err != nil {
		return manifestDoc{}, curriculaDoc{}, fmt.Errorf("decode curricula manifest: %w", err)
	}

	var errs []error
	if strings.TrimSpace(doc.Version) == "" {
		errs = append(errs, errors.New("academy manifest: missing version"))
	}
	if len(doc.Topics) == 0 {
		errs = append(errs, errors.New("academy manifest: topics must not be empty"))
	}

	tmplByCode := make(map[string]mathengine.TemplateMeta, len(templates))
	for _, tm := range templates {
		if !isValidCode(tm.Code) {
			errs = append(errs, fmt.Errorf("mathengine registry: invalid template code %q", tm.Code))
			continue
		}
		if _, dup := tmplByCode[tm.Code]; dup {
			errs = append(errs, fmt.Errorf("mathengine registry: duplicate template code %q", tm.Code))
			continue
		}
		tmplByCode[tm.Code] = tm
	}

	// Validate optional curricula topics table when supplied.
	currTopicByCode := make(map[string]curriculumTopic, len(curr.Topics))
	for ti, ct := range curr.Topics {
		topicLabel := fmt.Sprintf("curricula manifest topic %q", ct.Code)
		if !isValidCode(ct.Code) {
			topicLabel = fmt.Sprintf("curricula manifest topic[%d] (%q)", ti, ct.Code)
			errs = append(errs, fmt.Errorf("%s: invalid or empty topic code", topicLabel))
		} else if _, dup := currTopicByCode[ct.Code]; dup {
			errs = append(errs, fmt.Errorf("%s: duplicate topic code", topicLabel))
		} else {
			currTopicByCode[ct.Code] = ct
		}
		if ct.Grade < 1 || ct.Grade > 6 {
			errs = append(errs, fmt.Errorf("%s: grade %d out of range 1..6", topicLabel, ct.Grade))
		}
		if ct.Order <= 0 {
			errs = append(errs, fmt.Errorf("%s: order %d must be positive", topicLabel, ct.Order))
		}
		checkLocaleMap(&errs, topicLabel, "translations", ct.Translations)
	}

	// Validate curricula skills and their primary mathengine template joins independently
	// so lessons may reference any registered secondary template matching the same grade and skill.
	skillByCode := make(map[string]curriculumSkill, len(curr.Skills))
	for _, sk := range curr.Skills {
		if !isValidCode(sk.Code) {
			errs = append(errs, fmt.Errorf("curricula manifest: invalid skill code %q", sk.Code))
			continue
		}
		if _, dup := skillByCode[sk.Code]; dup {
			errs = append(errs, fmt.Errorf("curricula manifest: duplicate skill code %q", sk.Code))
			continue
		}
		if len(currTopicByCode) > 0 {
			if !isValidCode(sk.TopicCode) {
				errs = append(errs, fmt.Errorf("curricula manifest: skill %q has invalid or empty topicCode %q", sk.Code, sk.TopicCode))
			} else if ct, ok := currTopicByCode[sk.TopicCode]; !ok {
				errs = append(errs, fmt.Errorf("curricula manifest: skill %q topicCode %q not found in topics", sk.Code, sk.TopicCode))
			} else if ct.Grade != sk.Grade {
				errs = append(errs, fmt.Errorf("curricula manifest: grade mismatch between skill %q (grade %d) and topic %q (grade %d)", sk.Code, sk.Grade, sk.TopicCode, ct.Grade))
			}
		}
		if !isValidCode(sk.TemplateCode) {
			errs = append(errs, fmt.Errorf("curricula manifest: skill %q has invalid or empty primary templateCode %q", sk.Code, sk.TemplateCode))
		} else if ptm, ok := tmplByCode[sk.TemplateCode]; !ok {
			errs = append(errs, fmt.Errorf("curricula manifest: skill %q primary templateCode %q not found in mathengine registry", sk.Code, sk.TemplateCode))
		} else {
			if ptm.Grade != sk.Grade {
				errs = append(errs, fmt.Errorf("curricula manifest: grade mismatch between skill %q (grade %d) and primary template %q (grade %d)", sk.Code, sk.Grade, sk.TemplateCode, ptm.Grade))
			}
			if ptm.SkillCode != sk.Code {
				errs = append(errs, fmt.Errorf("curricula manifest: skill mismatch between skill %q and primary template %q skill %q", sk.Code, sk.TemplateCode, ptm.SkillCode))
			}
		}
		skillByCode[sk.Code] = sk
	}

	seenTopics := make(map[string]bool, len(doc.Topics))
	seenLessons := make(map[string]bool)

	for ti, tp := range doc.Topics {
		topicLabel := fmt.Sprintf("topic %q", tp.Code)
		if !isValidCode(tp.Code) {
			topicLabel = fmt.Sprintf("topic[%d] (%q)", ti, tp.Code)
			errs = append(errs, fmt.Errorf("%s: invalid or empty topic code", topicLabel))
		} else if seenTopics[tp.Code] {
			errs = append(errs, fmt.Errorf("topic %q: duplicate topic code", tp.Code))
		} else {
			seenTopics[tp.Code] = true
		}

		if tp.Grade < 1 || tp.Grade > 6 {
			errs = append(errs, fmt.Errorf("%s: grade %d out of range 1..6", topicLabel, tp.Grade))
		}
		if strings.TrimSpace(tp.AgeBand) == "" {
			errs = append(errs, fmt.Errorf("%s: missing ageBand", topicLabel))
		}
		checkLocaleMap(&errs, topicLabel, "translations", tp.Translations)

		if len(tp.Lessons) == 0 {
			errs = append(errs, fmt.Errorf("%s: orphan topic has no lessons", topicLabel))
		}
		if tp.TotalScrolls == nil {
			errs = append(errs, fmt.Errorf("%s: missing totalScrolls (expected %d)", topicLabel, len(tp.Lessons)))
		} else if *tp.TotalScrolls != len(tp.Lessons) {
			errs = append(errs, fmt.Errorf("%s: totalScrolls %d does not match lesson count %d", topicLabel, *tp.TotalScrolls, len(tp.Lessons)))
		}

		for li, ls := range tp.Lessons {
			lessonLabel := fmt.Sprintf("lesson %q", ls.Code)
			if !isValidCode(ls.Code) {
				lessonLabel = fmt.Sprintf("%s lesson[%d] (%q)", topicLabel, li, ls.Code)
				errs = append(errs, fmt.Errorf("%s: invalid or empty lesson code", lessonLabel))
			} else if seenLessons[ls.Code] {
				errs = append(errs, fmt.Errorf("lesson %q: duplicate lesson code", ls.Code))
			} else {
				seenLessons[ls.Code] = true
			}

			if ls.TopicCode != "" && ls.TopicCode != tp.Code {
				errs = append(errs, fmt.Errorf("%s: orphan topic reference %q (expected enclosing topic %q)", lessonLabel, ls.TopicCode, tp.Code))
			}
			if strings.TrimSpace(ls.AgeBand) == "" {
				errs = append(errs, fmt.Errorf("%s: missing ageBand", lessonLabel))
			}
			if !isValidCode(ls.TemplateCode) {
				errs = append(errs, fmt.Errorf("%s: invalid or empty templateCode %q", lessonLabel, ls.TemplateCode))
			}
			if !isValidCode(ls.SkillCode) {
				errs = append(errs, fmt.Errorf("%s: invalid or empty skillCode %q", lessonLabel, ls.SkillCode))
			}

			checkLocaleMap(&errs, lessonLabel, "translations", ls.Translations)
			checkLocaleMap(&errs, lessonLabel, "storyVideo", ls.StoryVideo)
			checkLocaleMap(&errs, lessonLabel, "conceptVideo", ls.ConceptVideo)

			// Validate grade / skill / template joins against both curricula manifest and mathengine registry.
			// Curriculum primary templates are validated independently above, so lessons may use any
			// registered secondary template whose grade and skillCode match.
			if isValidCode(ls.SkillCode) {
				sk, ok := skillByCode[ls.SkillCode]
				if !ok {
					errs = append(errs, fmt.Errorf("%s: skillCode %q not found in curricula manifest", lessonLabel, ls.SkillCode))
				} else if tp.Grade >= 1 && tp.Grade <= 6 && sk.Grade != tp.Grade {
					errs = append(errs, fmt.Errorf("%s: grade mismatch between topic %q (grade %d) and skill %q (grade %d)", lessonLabel, tp.Code, tp.Grade, ls.SkillCode, sk.Grade))
				}
			}

			if isValidCode(ls.TemplateCode) {
				tm, ok := tmplByCode[ls.TemplateCode]
				if !ok {
					errs = append(errs, fmt.Errorf("%s: templateCode %q not found in mathengine registry", lessonLabel, ls.TemplateCode))
				} else {
					if tp.Grade >= 1 && tp.Grade <= 6 && tm.Grade != tp.Grade {
						errs = append(errs, fmt.Errorf("%s: grade mismatch between topic %q (grade %d) and template %q (grade %d)", lessonLabel, tp.Code, tp.Grade, ls.TemplateCode, tm.Grade))
					}
					if isValidCode(ls.SkillCode) && tm.SkillCode != ls.SkillCode {
						errs = append(errs, fmt.Errorf("%s: skill mismatch between lesson skill %q and template %q skill %q", lessonLabel, ls.SkillCode, ls.TemplateCode, tm.SkillCode))
					}
				}
			}

			seenPool := make(map[string]bool, len(ls.TemplatePool))
			for pi, poolCode := range ls.TemplatePool {
				poolLabel := fmt.Sprintf("%s templatePool[%d] %q", lessonLabel, pi, poolCode)
				if !isValidCode(poolCode) {
					errs = append(errs, fmt.Errorf("%s: invalid or empty template code", poolLabel))
					continue
				}
				if seenPool[poolCode] {
					errs = append(errs, fmt.Errorf("%s: duplicate template code", poolLabel))
					continue
				}
				seenPool[poolCode] = true
				tm, ok := tmplByCode[poolCode]
				if !ok {
					errs = append(errs, fmt.Errorf("%s: template %q not found in mathengine registry", poolLabel, poolCode))
					continue
				}
				if tp.Grade >= 1 && tp.Grade <= 6 && tm.Grade != tp.Grade {
					errs = append(errs, fmt.Errorf("%s: grade mismatch between topic %q (grade %d) and template %q (grade %d)", poolLabel, tp.Code, tp.Grade, poolCode, tm.Grade))
				}
				if isValidCode(ls.SkillCode) && tm.SkillCode != ls.SkillCode {
					errs = append(errs, fmt.Errorf("%s: skill mismatch between lesson skill %q and template %q skill %q", poolLabel, ls.SkillCode, poolCode, tm.SkillCode))
				}
			}

			if len(ls.SelfCheck) == 0 {
				errs = append(errs, fmt.Errorf("%s: selfCheck must not be empty", lessonLabel))
			}

			seenChecks := make(map[string]bool, len(ls.SelfCheck))
			for si, sc := range ls.SelfCheck {
				checkLabel := fmt.Sprintf("%s selfCheck %q", lessonLabel, sc.Key)
				if !isValidCode(sc.Key) {
					checkLabel = fmt.Sprintf("%s selfCheck[%d] (%q)", lessonLabel, si, sc.Key)
					errs = append(errs, fmt.Errorf("%s: invalid or empty key", checkLabel))
				} else if seenChecks[sc.Key] {
					errs = append(errs, fmt.Errorf("%s: duplicate self-check key", checkLabel))
				} else {
					seenChecks[sc.Key] = true
				}
				if strings.TrimSpace(sc.EN) == "" {
					errs = append(errs, fmt.Errorf("%s: missing locale \"en\"", checkLabel))
				}
				if strings.TrimSpace(sc.ID) == "" {
					errs = append(errs, fmt.Errorf("%s: missing locale \"id\"", checkLabel))
				}
			}
		}
	}

	if len(errs) > 0 {
		return manifestDoc{}, curriculaDoc{}, errors.Join(errs...)
	}
	return doc, curr, nil
}

// Generate validates the academy manifest and returns deterministic,
// gofmt-formatted Go source for package academy.
func Generate(manifestRaw, curriculaRaw []byte, templates []mathengine.TemplateMeta) ([]byte, error) {
	doc, curr, err := parseAndValidate(manifestRaw, curriculaRaw, templates)
	if err != nil {
		return nil, err
	}

	var buf bytes.Buffer
	buf.WriteString("// Code generated by go generate ./internal/modules/academy; DO NOT EDIT.\n")
	buf.WriteString("// Source: content/academy/g1-g6-lessons.json\n\n")
	buf.WriteString("package academy\n\n")
	buf.WriteString("import \"github.com/dyaskur/planetlogi/apps/api/internal/mathengine\"\n\n")
	buf.WriteString("func buildCatalogData() ([]topicDef, []lessonDef) {\n")
	buf.WriteString("\ttopics := []topicDef{\n")
	for _, tp := range doc.Topics {
		fmt.Fprintf(&buf, "\t\t{\n")
		fmt.Fprintf(&buf, "\t\t\tcode:    %s,\n", strconv.Quote(tp.Code))
		fmt.Fprintf(&buf, "\t\t\tgrade:   %d,\n", tp.Grade)
		fmt.Fprintf(&buf, "\t\t\tageBand: %s,\n", strconv.Quote(tp.AgeBand))
		fmt.Fprintf(&buf, "\t\t\ttitle:   mathengine.LocaleText{EN: %s, ID: %s},\n",
			strconv.Quote(tp.Translations["en"]),
			strconv.Quote(tp.Translations["id"]),
		)
		fmt.Fprintf(&buf, "\t\t},\n")
	}
	buf.WriteString("\t}\n\n")

	buf.WriteString("\tlessons := []lessonDef{\n")
	for _, tp := range doc.Topics {
		for _, ls := range tp.Lessons {
			fmt.Fprintf(&buf, "\t\t{\n")
			fmt.Fprintf(&buf, "\t\t\tcode:         %s,\n", strconv.Quote(ls.Code))
			fmt.Fprintf(&buf, "\t\t\ttopicCode:    %s,\n", strconv.Quote(tp.Code))
			fmt.Fprintf(&buf, "\t\t\tgrade:        %d,\n", tp.Grade)
			fmt.Fprintf(&buf, "\t\t\tageBand:      %s,\n", strconv.Quote(ls.AgeBand))
			fmt.Fprintf(&buf, "\t\t\ttemplateCode: %s,\n", strconv.Quote(ls.TemplateCode))
			if len(ls.TemplatePool) > 0 {
				quoted := make([]string, len(ls.TemplatePool))
				for i, code := range ls.TemplatePool {
					quoted[i] = strconv.Quote(code)
				}
				fmt.Fprintf(&buf, "\t\t\ttemplatePool: []string{%s},\n", strings.Join(quoted, ", "))
			}
			fmt.Fprintf(&buf, "\t\t\tskillCode:    %s,\n", strconv.Quote(ls.SkillCode))
			fmt.Fprintf(&buf, "\t\t\ttitle:        mathengine.LocaleText{EN: %s, ID: %s},\n",
				strconv.Quote(ls.Translations["en"]),
				strconv.Quote(ls.Translations["id"]),
			)
			fmt.Fprintf(&buf, "\t\t\tstoryVideo:   mathengine.LocaleText{EN: %s, ID: %s},\n",
				strconv.Quote(ls.StoryVideo["en"]),
				strconv.Quote(ls.StoryVideo["id"]),
			)
			fmt.Fprintf(&buf, "\t\t\tconceptVideo: mathengine.LocaleText{EN: %s, ID: %s},\n",
				strconv.Quote(ls.ConceptVideo["en"]),
				strconv.Quote(ls.ConceptVideo["id"]),
			)
			buf.WriteString("\t\t\tselfCheck: []selfCheckDef{\n")
			for _, sc := range ls.SelfCheck {
				fmt.Fprintf(&buf, "\t\t\t\t{key: %s, text: mathengine.LocaleText{EN: %s, ID: %s}},\n",
					strconv.Quote(sc.Key),
					strconv.Quote(sc.EN),
					strconv.Quote(sc.ID),
				)
			}
			buf.WriteString("\t\t\t},\n")
			fmt.Fprintf(&buf, "\t\t},\n")
		}
	}
	buf.WriteString("\t}\n\n")
	buf.WriteString("\treturn topics, lessons\n")
	buf.WriteString("}\n\n")

	sortedTopics := append([]curriculumTopic(nil), curr.Topics...)
	sort.Slice(sortedTopics, func(i, j int) bool {
		if sortedTopics[i].Grade != sortedTopics[j].Grade {
			return sortedTopics[i].Grade < sortedTopics[j].Grade
		}
		if sortedTopics[i].Order != sortedTopics[j].Order {
			return sortedTopics[i].Order < sortedTopics[j].Order
		}
		return sortedTopics[i].Code < sortedTopics[j].Code
	})

	sortedSkills := append([]curriculumSkill(nil), curr.Skills...)
	sort.Slice(sortedSkills, func(i, j int) bool {
		return sortedSkills[i].Code < sortedSkills[j].Code
	})

	buf.WriteString("func buildCurriculumIndexData() ([]curriculumTopicDef, map[string]skillCurriculumDef) {\n")
	buf.WriteString("\tcurrTopics := []curriculumTopicDef{\n")
	for _, ct := range sortedTopics {
		fmt.Fprintf(&buf, "\t\t{\n")
		fmt.Fprintf(&buf, "\t\t\tcode:  %s,\n", strconv.Quote(ct.Code))
		fmt.Fprintf(&buf, "\t\t\tgrade: %d,\n", ct.Grade)
		fmt.Fprintf(&buf, "\t\t\torder: %d,\n", ct.Order)
		fmt.Fprintf(&buf, "\t\t\ttitle: mathengine.LocaleText{EN: %s, ID: %s},\n",
			strconv.Quote(ct.Translations["en"]),
			strconv.Quote(ct.Translations["id"]),
		)
		fmt.Fprintf(&buf, "\t\t},\n")
	}
	buf.WriteString("\t}\n\n")

	buf.WriteString("\tskillCurricula := map[string]skillCurriculumDef{\n")
	for _, sk := range sortedSkills {
		seen := make(map[string]bool, len(sk.Curricula))
		dedup := make([]string, 0, len(sk.Curricula))
		for _, c := range sk.Curricula {
			c = strings.TrimSpace(c)
			if c == "" || seen[c] {
				continue
			}
			seen[c] = true
			dedup = append(dedup, c)
		}
		sort.Strings(dedup)
		if sk.TopicCode == "" && len(dedup) == 0 {
			continue
		}
		quoted := make([]string, len(dedup))
		for i, c := range dedup {
			quoted[i] = strconv.Quote(c)
		}
		fmt.Fprintf(&buf, "\t\t%s: {topicCode: %s, curricula: []string{%s}},\n",
			strconv.Quote(sk.Code),
			strconv.Quote(sk.TopicCode),
			strings.Join(quoted, ", "),
		)
	}
	buf.WriteString("\t}\n\n")
	buf.WriteString("\treturn currTopics, skillCurricula\n")
	buf.WriteString("}\n")

	formatted, err := format.Source(buf.Bytes())
	if err != nil {
		return nil, fmt.Errorf("gofmt generated catalog: %w", err)
	}
	return formatted, nil
}

func run(manifestPath, curriculaPath, outPath string) error {
	manifestRaw, err := os.ReadFile(manifestPath)
	if err != nil {
		return fmt.Errorf("read academy manifest %s: %w", manifestPath, err)
	}
	curriculaRaw, err := os.ReadFile(curriculaPath)
	if err != nil {
		return fmt.Errorf("read curricula manifest %s: %w", curriculaPath, err)
	}
	out, err := Generate(manifestRaw, curriculaRaw, mathengine.Registry())
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(outPath), 0o755); err != nil {
		return fmt.Errorf("create output directory: %w", err)
	}
	if err := os.WriteFile(outPath, out, 0o644); err != nil {
		return fmt.Errorf("write generated catalog %s: %w", outPath, err)
	}
	return nil
}

func main() {
	manifestPath := flag.String("manifest", "../../../../../content/academy/g1-g6-lessons.json", "path to academy lessons manifest")
	curriculaPath := flag.String("curricula", "../../../../../content/curricula/g1-g6-curricula.json", "path to curricula manifest")
	outPath := flag.String("out", "catalog_gen.go", "output Go file path")
	flag.Parse()

	if err := run(*manifestPath, *curriculaPath, *outPath); err != nil {
		fmt.Fprintf(os.Stderr, "academy catalog gen: %v\n", err)
		os.Exit(1)
	}
}
