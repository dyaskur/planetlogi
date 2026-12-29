package mathengine

import (
	"encoding/json"
	"fmt"
	"math/rand"
	"reflect"
	"regexp"
	"strconv"
	"strings"
	"testing"
)

func TestNamedTemplateBounds(t *testing.T) {
	limits := map[string]int{
		"g1_count_objects_10": 10, "g1_missing_part_10": 10, "g1_sub_within_10_take_away": 10,
		"g1_add_within_20": 20, "g1_sub_within_20": 20, "g1_doubles_within_20": 20,
		"g1_order_numbers_20": 20, "g1_missing_addend_20": 20,
		"g1_add_within_100_no_regroup": 100, "g1_sub_within_100_no_regroup": 100,
		"g2_add_within_1000": 1000, "g2_sub_within_1000": 1000, "g2_compare_order_1000": 1000,
		"g3_place_value_10000": 10000, "g4_place_value_100k": 100000, "g5_millions_place_value": 10000000,
	}
	numbers := regexp.MustCompile(`[0-9][0-9,]*`)
	for code, limit := range limits {
		code, limit := code, limit
		t.Run(code, func(t *testing.T) {
			t.Parallel()
			for seed := int64(0); seed < 500; seed++ {
				p, ok := GenerateByCode(code, seed, "en")
				if !ok {
					t.Fatalf("unknown template %s", code)
				}
				fields := []string{p.Question.Stem}
				for _, o := range p.Question.Options {
					fields = append(fields, o.Label)
				}
				for _, s := range p.Solution.Steps {
					fields = append(fields, s.Text)
				}
				for _, v := range p.Solution.CorrectAnswers {
					fields = append(fields, v)
				}
				for _, field := range fields {
					for _, raw := range numbers.FindAllString(field, -1) {
						n, err := strconv.Atoi(strings.ReplaceAll(raw, ",", ""))
						if err != nil || n > limit {
							t.Fatalf("seed %d: %q has number %s above %d", seed, field, raw, limit)
						}
					}
				}
				if d := p.Question.Diagram; d != nil {
					for _, key := range []string{"count", "start", "jump", "end"} {
						if v, ok := d.Params[key].(int); ok && v > limit {
							t.Fatalf("seed %d: diagram %s = %d > %d", seed, key, v, limit)
						}
					}
				}
			}
		})
	}
}

func TestAdditionWithin20LegacyAndCurrent(t *testing.T) {
	if got := CurrentTemplateVersion("g1_add_within_20"); got != 2 {
		t.Fatalf("version = %d", got)
	}
	// Captured from the version 1 generator on main before the correction.
	legacyFixed, ok := GenerateByCodeVersion("g1_add_within_20", 1, 11, "en")
	if !ok {
		t.Fatal("legacy template missing")
	}
	gotJSON, err := json.Marshal(legacyFixed)
	if err != nil {
		t.Fatal(err)
	}
	wantJSON := `{"Question":{"id":"PL-G1-g1_add_within_20-11","templateCode":"g1_add_within_20","seed":11,"grade":1,"skillCode":"num-add-within-20","skillName":"Addition within 20","curriculumCode":"SINGAPORE_MOE","difficulty":1,"inputType":"single_numeric","locale":"en","stem":"Rina collects 11 blue stars and 10 gold stars. How many stars does Rina have altogether?","ttsText":"Rina collects 11 blue stars and 10 gold stars. How many stars does Rina have altogether?","hints":["Count on from the larger number."],"stagedHints":["Join two groups: start with 11 and add 10 more.","Picture a number line that starts at 11 and makes 10 jumps forward.","Count forward from 11 one step at a time for 10 jumps, then say the landing number aloud."],"parts":[{"key":"answer","suffix":"stars"}],"diagram":{"type":"number_line","params":{"end":"?","jump":10,"start":11}}},"Solution":{"correctAnswers":{"answer":"21"},"steps":[{"text":"Start at 11 on the number line and jump forward 10 steps.","diagram":{"type":"number_line","params":{"end":21,"jump":10,"start":11}}},{"text":"11 + 10 = 21"}]},"GradingStrategy":"exact_numeric","Tolerance":0,"OrderIndep":false}`
	if string(gotJSON) != wantJSON {
		t.Fatalf("legacy output changed:\n%s", gotJSON)
	}
	var offending int64 = -1
	for seed := int64(0); seed < 500; seed++ {
		rng := rand.New(rand.NewSource(seed))
		name := pickName(rng)
		a := 4 + rng.Intn(8)
		b := 2 + rng.Intn(9)
		legacy, _ := GenerateByCodeVersion("g1_add_within_20", 1, seed, "en")
		want := fmt.Sprintf("%s collects %d blue stars and %d gold stars. How many stars does %s have altogether?", name, a, b, name)
		if legacy.Question.Stem != want || legacy.Solution.CorrectAnswers["answer"] != strconv.Itoa(a+b) {
			t.Fatalf("seed %d: legacy changed: %s", seed, legacy.Question.Stem)
		}
		v0, _ := GenerateByCodeVersion("g1_add_within_20", 0, seed, "en")
		if !reflect.DeepEqual(v0, legacy) {
			t.Fatalf("seed %d: version 0 differs", seed)
		}
		if a+b == 21 {
			offending = seed
			current, _ := GenerateByCode("g1_add_within_20", seed, "en")
			if current.Solution.CorrectAnswers["answer"] != "20" {
				t.Fatalf("seed %d: got %v", seed, current.Solution.CorrectAnswers)
			}
		}
	}
	if offending < 0 {
		t.Fatal("no legacy out-of-range seed exercised")
	}
}
