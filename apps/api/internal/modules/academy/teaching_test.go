package academy

import (
	"encoding/json"
	"os"
	"reflect"
	"strings"
	"testing"
)

func TestTeachingBodyPilotsComplete(t *testing.T) {
	var file teachingBodyFile
	if err := json.Unmarshal(teachingBodiesJSON, &file); err != nil {
		t.Fatal(err)
	}
	if file.SchemaVersion != TeachingBodySchemaVersion {
		t.Fatalf("schemaVersion=%d want %d", file.SchemaVersion, TeachingBodySchemaVersion)
	}
	_, lessons := buildCatalog()
	byCode := make(map[string]lessonDef, len(lessons))
	skillCodes := make(map[string]bool, len(lessons))
	for _, l := range lessons {
		byCode[l.code] = l
		skillCodes[l.skillCode] = true
	}
	grades := make(map[int]string)
	for code, body := range file.Bodies {
		lesson, ok := byCode[code]
		if !ok {
			t.Fatalf("teaching body for unknown lesson %s", code)
		}
		if err := validateTeachingBody(code, body); err != nil {
			t.Error(err)
			continue
		}
		if body.PrerequisiteSkillCode != "" && !skillCodes[body.PrerequisiteSkillCode] {
			t.Errorf("lesson %s prerequisite skill %q not in catalog", code, body.PrerequisiteSkillCode)
		}
		if other, dup := grades[lesson.grade]; dup {
			t.Errorf("grade %d has two pilot bodies: %s and %s", lesson.grade, other, code)
		}
		grades[lesson.grade] = code
		// Worked-example and try-it answers must be present and the final
		// worked-example step must state the answer in both languages.
		for i, ex := range body.WorkedExamples {
			last := ex.Steps[len(ex.Steps)-1]
			if !containsAnswer(last.EN, ex.Answer) || !containsAnswer(last.ID, ex.Answer) {
				t.Errorf("lesson %s worked example %d final step must state answer %q in both en and id", code, i, ex.Answer)
			}
		}
	}
	if len(grades) != 6 {
		t.Fatalf("pilot bodies cover %d grades, want one per grade 1-6: %v", len(grades), grades)
	}
}

func isAnswerTokenChar(b byte) bool {
	return (b >= '0' && b <= '9') || (b >= 'a' && b <= 'z') || (b >= 'A' && b <= 'Z')
}

func isDigit(b byte) bool {
	return b >= '0' && b <= '9'
}

func isNumericJoiner(b byte) bool {
	return b == '.' || b == ',' || b == '/'
}

func containsAnswer(text, answer string) bool {
	// Answers may be localized with a decimal comma or Indonesian remainder word.
	variants := []string{
		answer,
		commaDecimal(answer),
		strings.ReplaceAll(answer, "remainder", "sisa"),
	}
	for _, variant := range variants {
		if variant != "" && len(text) >= len(variant) {
			for i := 0; i+len(variant) <= len(text); i++ {
				if text[i:i+len(variant)] != variant {
					continue
				}
				leftOK := i == 0 || !isAnswerTokenChar(text[i-1])
				if leftOK && i >= 2 && isNumericJoiner(text[i-1]) && isDigit(text[i-2]) {
					leftOK = false
				}
				end := i + len(variant)
				rightOK := end == len(text) || !isAnswerTokenChar(text[end])
				if rightOK && end+1 < len(text) && isNumericJoiner(text[end]) && isDigit(text[end+1]) {
					rightOK = false
				}
				if leftOK && rightOK {
					return true
				}
			}
		}
	}
	return false
}

func commaDecimal(answer string) string {
	out := []byte(answer)
	for i, c := range out {
		if c == '.' {
			out[i] = ','
		}
	}
	return string(out)
}

func TestTeachingBodiesMatchManifest(t *testing.T) {
	raw, err := os.ReadFile("../../../../../content/academy/g1-g6-lessons.json")
	if err != nil {
		t.Fatal(err)
	}
	var manifest struct {
		Topics []struct {
			Lessons []struct {
				Code         string          `json:"code"`
				TeachingBody json.RawMessage `json:"teachingBody"`
			} `json:"lessons"`
		} `json:"topics"`
	}
	if err := json.Unmarshal(raw, &manifest); err != nil {
		t.Fatal(err)
	}
	seen := 0
	for _, topic := range manifest.Topics {
		for _, lesson := range topic.Lessons {
			body, hasBody := teachingBodies[lesson.Code]
			if !hasBody {
				if len(lesson.TeachingBody) != 0 {
					t.Errorf("lesson %s has manifest teachingBody but no embedded body", lesson.Code)
				}
				continue
			}
			seen++
			var manifestBody teachingBody
			if err := json.Unmarshal(lesson.TeachingBody, &manifestBody); err != nil {
				t.Fatalf("lesson %s manifest teachingBody: %v", lesson.Code, err)
			}
			if !reflect.DeepEqual(*body, manifestBody) {
				t.Errorf("lesson %s teaching body drift between embed and manifest", lesson.Code)
			}
		}
	}
	if seen != len(teachingBodies) {
		t.Fatalf("manifest carries %d teaching bodies, embed has %d", seen, len(teachingBodies))
	}
}

func TestTeachingBodyDTO_localizesAndAbsentIsNil(t *testing.T) {
	en := teachingBodies["g2-fr-l3"].toDTO("en")
	id := teachingBodies["g2-fr-l3"].toDTO("id")
	if en == nil || id == nil {
		t.Fatal("pilot DTO nil")
	}
	if en.Objective == id.Objective || en.Concept == id.Concept {
		t.Fatal("DTO did not localize en/id")
	}
	if len(en.Representations) < 2 || en.Representations[0].Diagram == nil {
		t.Fatalf("representations missing diagram: %+v", en.Representations)
	}
	var absent *teachingBody
	if absent.toDTO("en") != nil {
		t.Fatal("absent body must produce nil DTO")
	}
}

func TestContainsAnswerBoundaries(t *testing.T) {
	cases := []struct {
		text, answer string
		want         bool
	}{
		{"Answer: 5.", "5", true},
		{"List: 5, 6.", "5", true},
		{"Result is 5 sisa 2.", "5 remainder 2", true},
		{"Value is 0,6.", "0.6", true},
		{"Value is 0.5.", "5", false},
		{"Value is 0,5.", "5", false},
		{"Fraction is 1/5.", "5", false},
		{"Result is 15.", "5", false},
		{"Result is 52.", "5", false},
		{"Ratio 5/2.", "5", false},
	}
	for _, tc := range cases {
		if got := containsAnswer(tc.text, tc.answer); got != tc.want {
			t.Errorf("containsAnswer(%q, %q) = %v, want %v", tc.text, tc.answer, got, tc.want)
		}
	}
}

func TestTeachingBodyLocalizesDiagramAndAnswer(t *testing.T) {
	g3ID := teachingBodies["g3-md-l1"].toDTO("id")
	if g3ID.WorkedExamples[0].Answer != "5 sisa 2" {
		t.Fatalf("g3 id answer = %q, want %q", g3ID.WorkedExamples[0].Answer, "5 sisa 2")
	}
	bars, ok := g3ID.Representations[0].Diagram.Params["bars"].([]any)
	if !ok || len(bars) != 2 {
		t.Fatalf("g3 id diagram bars unexpected: %#v", g3ID.Representations[0].Diagram.Params)
	}
	first := bars[0].(map[string]any)
	if first["label"] != "5 kotak" {
		t.Fatalf("g3 id bar label = %q, want %q", first["label"], "5 kotak")
	}
	g4ID := teachingBodies["g4-dec-l4"].toDTO("id")
	if g4ID.WorkedExamples[0].Answer != "0,6" {
		t.Fatalf("g4 id answer = %q, want %q", g4ID.WorkedExamples[0].Answer, "0,6")
	}
}
