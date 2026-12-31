package mathengine

import (
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"strings"
	"testing"
)

func TestBarChartsRarelyShowZero(t *testing.T) {
	for _, tc := range issue127Templates {
		zeroAnswers, zeroBars := 0, 0
		for seed := int64(1); seed <= 2000; seed++ {
			for _, locale := range []string{"en", "id"} {
				p, ok := GenerateByCode(tc.template, seed, locale)
				if !ok {
					t.Fatal(tc.template)
				}
				positive, empty := 0, ""
				for _, bar := range issue127ParseChart(t, p).Bars {
					if bar.Value > 0 {
						positive++
					} else {
						empty = bar.Label
					}
				}
				if positive < 2 {
					t.Fatalf("%s seed %d has %d bars above 0", tc.template, seed, positive)
				}
				zero := p.Solution.CorrectAnswers["answer"] == "0"
				if locale == "en" {
					if zero {
						zeroAnswers++
					}
					if empty != "" {
						zeroBars++
					}
				}
				words := map[string]string{"en": "Bar " + empty + " has no length", "id": "Batang " + empty + " tidak punya panjang"}[locale]
				needsHint := empty != "" && (zero || tc.kind != "horizontal")
				if strings.Contains(p.Question.Hints[0], words) != needsHint {
					t.Fatalf("%s seed %d %s: hint %q", tc.template, seed, locale, p.Question.Hints[0])
				}
			}
		}
		t.Logf("%s: answer 0 in %d, a bar of 0 in %d of 2000", tc.template, zeroAnswers, zeroBars)
		if zeroAnswers >= 200 || zeroBars >= 400 {
			t.Errorf("%s: answer 0 in %d, a bar of 0 in %d of 2000", tc.template, zeroAnswers, zeroBars)
		}
	}
}

// Stored questions stay exactly as they were, with hints and solutions. The
// hashes come from the code before the new versions (26b900f7).
func TestQuestionsKeepOlderVersions(t *testing.T) {
	for _, tc := range []struct {
		code    string
		version int
		want    string
	}{
		{"g3_bar_chart_read", 1, "c9526ad6bd8cbdc4"},
		{"g3_bar_chart_read", 2, "26e4dc90fed272b4"},
		{"g3_bar_chart_horizontal", 1, "412d6b543846ba70"},
		{"g3_bar_chart_compare", 1, "dd4aa5b0deeaf871"},
		{"g3_bar_chart_story", 1, "92fa4848b2949483"},
		{"g6_pie_table_synthesis", 1, "ebb418e5440a89ff"},
	} {
		h := sha256.New()
		for seed := int64(1); seed <= 200; seed++ {
			for _, locale := range []string{"en", "id"} {
				p, _ := GenerateByCodeVersion(tc.code, tc.version, seed, locale)
				raw, err := json.Marshal(p)
				if err != nil {
					t.Fatal(err)
				}
				h.Write(raw)
			}
		}
		if got := fmt.Sprintf("%x", h.Sum(nil))[:16]; got != tc.want {
			t.Errorf("%s version %d: %s, want %s", tc.code, tc.version, got, tc.want)
		}
	}
}
