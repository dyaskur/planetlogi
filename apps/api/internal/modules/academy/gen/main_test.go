package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"go/ast"
	"go/format"
	"go/parser"
	"go/token"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
)

const (
	repoManifestPath  = "../../../../../../content/academy/g1-g6-lessons.json"
	repoCurriculaPath = "../../../../../../content/curricula/g1-g6-curricula.json"
	repoGeneratedPath = "../catalog_gen.go"
)

func loadRepoInputs(t *testing.T) (manifestRaw, curriculaRaw []byte) {
	t.Helper()
	var err error
	manifestRaw, err = os.ReadFile(repoManifestPath)
	if errors.Is(err, os.ErrNotExist) {
		t.Skip("content manifest not present in this checkout")
	}
	if err != nil {
		t.Fatalf("read manifest: %v", err)
	}
	curriculaRaw, err = os.ReadFile(repoCurriculaPath)
	if errors.Is(err, os.ErrNotExist) {
		t.Skip("curricula manifest not present in this checkout")
	}
	if err != nil {
		t.Fatalf("read curricula: %v", err)
	}
	return manifestRaw, curriculaRaw
}

func intPtr(v int) *int { return &v }

func TestGeneratedCatalogIsFreshAndDeterministic(t *testing.T) {
	manifestRaw, curriculaRaw := loadRepoInputs(t)
	templates := mathengine.Registry()

	first, err := Generate(manifestRaw, curriculaRaw, templates)
	if err != nil {
		t.Fatalf("first generate failed: %v", err)
	}
	second, err := Generate(manifestRaw, curriculaRaw, templates)
	if err != nil {
		t.Fatalf("second generate failed: %v", err)
	}
	if !bytes.Equal(first, second) {
		t.Fatal("generator output is not deterministic across consecutive runs")
	}

	formatted, err := format.Source(first)
	if err != nil {
		t.Fatalf("output failed gofmt: %v", err)
	}
	if !bytes.Equal(first, formatted) {
		t.Fatal("generator output is not gofmt-formatted")
	}

	committed, err := os.ReadFile(repoGeneratedPath)
	if err != nil {
		t.Fatalf("read %s: %v", repoGeneratedPath, err)
	}
	if !bytes.Equal(first, committed) {
		t.Fatalf("%s is stale; run `go generate ./internal/modules/academy` from apps/api (or `make academy-generate` from repo root)", repoGeneratedPath)
	}
}

func TestSeventhValidTopicFixture(t *testing.T) {
	manifestRaw, curriculaRaw := loadRepoInputs(t)
	var doc manifestDoc
	if err := json.Unmarshal(manifestRaw, &doc); err != nil {
		t.Fatal(err)
	}

	// Add a valid 7th topic to Grade 1 using a registered secondary template for an existing G1 skill.
	doc.Topics = append(doc.Topics, manifestTopic{
		Code:         "g1-fixture-extra-topic",
		Grade:        1,
		AgeBand:      "6-8",
		TotalScrolls: intPtr(1),
		Translations: map[string]string{
			"en": "Bonus Number Review",
			"id": "Ulasan Bilangan Bonus",
		},
		Lessons: []manifestLesson{
			{
				Code:         "g1-fx-l1",
				AgeBand:      "6-8",
				TemplateCode: "g1_number_bonds_10",
				SkillCode:    "num-add-within-20",
				Translations: map[string]string{
					"en": "Extra Number Bonds Practice",
					"id": "Latihan Pasangan Bilangan Tambahan",
				},
				StoryVideo: map[string]string{
					"en": "Bonus Stars Story",
					"id": "Cerita Bintang Bonus",
				},
				ConceptVideo: map[string]string{
					"en": "Number Bonds Recap",
					"id": "Rangkuman Pasangan Bilangan",
				},
				SelfCheck: []manifestSelfCheck{
					{
						Key: "g1_fixture_bonds",
						EN:  "I can review number bonds to 10.",
						ID:  "Saya bisa mengulang pasangan bilangan 10.",
					},
				},
			},
		},
	})

	updated, err := json.Marshal(doc)
	if err != nil {
		t.Fatal(err)
	}
	out, err := Generate(updated, curriculaRaw, mathengine.Registry())
	if err != nil {
		t.Fatalf("expected 7th valid topic to succeed, got error: %v", err)
	}

	src := string(out)
	for _, needle := range []string{`"g1-fixture-extra-topic"`, `"g1-fx-l1"`, `"g1_number_bonds_10"`, `"g1_fixture_bonds"`} {
		if !strings.Contains(src, needle) {
			t.Errorf("generated source missing %s", needle)
		}
	}

	// Verify the emitted Go file parses cleanly and contains 37 topics and 173 lessons.
	fset := token.NewFileSet()
	file, err := parser.ParseFile(fset, "catalog_gen.go", out, parser.AllErrors)
	if err != nil {
		t.Fatalf("generated source failed to parse: %v", err)
	}
	counts := map[string]int{}
	ast.Inspect(file, func(n ast.Node) bool {
		assign, ok := n.(*ast.AssignStmt)
		if !ok || len(assign.Lhs) != 1 || len(assign.Rhs) != 1 {
			return true
		}
		ident, ok := assign.Lhs[0].(*ast.Ident)
		if !ok {
			return true
		}
		comp, ok := assign.Rhs[0].(*ast.CompositeLit)
		if !ok {
			return true
		}
		counts[ident.Name] = len(comp.Elts)
		return true
	})
	if counts["topics"] != len(doc.Topics) {
		t.Fatalf("expected %d topics in AST, got %d", len(doc.Topics), counts["topics"])
	}
	wantLessons := 0
	for _, tp := range doc.Topics {
		wantLessons += len(tp.Lessons)
	}
	if counts["lessons"] != wantLessons {
		t.Fatalf("expected %d lessons in AST, got %d", wantLessons, counts["lessons"])
	}
}

func validMinimalManifest() manifestDoc {
	return manifestDoc{
		Version: "2.0.0",
		Topics: []manifestTopic{
			{
				Code:         "g1-sample-topic",
				Grade:        1,
				AgeBand:      "6-8",
				TotalScrolls: intPtr(1),
				Translations: map[string]string{"en": "Sample", "id": "Contoh"},
				Lessons: []manifestLesson{
					{
						Code:         "g1-sample-l1",
						AgeBand:      "6-8",
						TemplateCode: "g1_add_within_20",
						SkillCode:    "num-add-within-20",
						Translations: map[string]string{"en": "Add", "id": "Tambah"},
						StoryVideo:   map[string]string{"en": "Story", "id": "Cerita"},
						ConceptVideo: map[string]string{"en": "Concept", "id": "Konsep"},
						SelfCheck: []manifestSelfCheck{
							{Key: "sc_1", EN: "I can add.", ID: "Saya bisa menjumlah."},
						},
					},
				},
			},
		},
	}
}

func minimalCurriculaJSON() []byte {
	return []byte(`{
		"skills": [
			{"code": "num-add-within-20", "grade": 1, "templateCode": "g1_add_within_20"},
			{"code": "num-sub-within-20", "grade": 1, "templateCode": "g1_sub_within_20"}
		]
	}`)
}

func TestTemplatePoolIsValidatedAndEmittedInOrder(t *testing.T) {
	doc := validMinimalManifest()
	doc.Topics[0].Lessons[0].TemplatePool = []string{"g1_add_within_20", "g1_number_bonds_10", "g1_doubles_within_20"}
	raw, err := json.Marshal(doc)
	if err != nil {
		t.Fatal(err)
	}
	out, err := Generate(raw, minimalCurriculaJSON(), mathengine.Registry())
	if err != nil {
		t.Fatalf("expected valid same-skill template pool to succeed, got: %v", err)
	}
	want := `templatePool: []string{"g1_add_within_20", "g1_number_bonds_10", "g1_doubles_within_20"}`
	if !strings.Contains(string(out), want) {
		t.Fatalf("generated source missing ordered template pool %q", want)
	}
}

func TestSecondaryTemplateAcceptedWhenPrimaryIsValid(t *testing.T) {
	doc := validMinimalManifest()
	doc.Topics[0].Lessons[0].TemplateCode = "g1_number_bonds_10"
	raw, err := json.Marshal(doc)
	if err != nil {
		t.Fatal(err)
	}
	out, err := Generate(raw, minimalCurriculaJSON(), mathengine.Registry())
	if err != nil {
		t.Fatalf("expected valid secondary template g1_number_bonds_10 for num-add-within-20 to succeed, got: %v", err)
	}
	if !strings.Contains(string(out), `"g1_number_bonds_10"`) {
		t.Fatalf("generated source missing secondary template code")
	}

	// Independent primary validation: corrupting the curriculum skill's primary template
	// must fail even when the lesson itself uses a valid secondary template.
	badCurricula := []byte(`{
		"skills": [
			{"code": "num-add-within-20", "grade": 1, "templateCode": "g1_sub_within_20"}
		]
	}`)
	_, err = Generate(raw, badCurricula, mathengine.Registry())
	if err == nil {
		t.Fatal("expected invalid curriculum primary template to fail")
	}
	for _, sub := range []string{"curricula manifest", "num-add-within-20", "g1_sub_within_20"} {
		if !strings.Contains(err.Error(), sub) {
			t.Errorf("error %q missing %q", err.Error(), sub)
		}
	}

	// A secondary template whose grade does not match topic/skill must still fail.
	wrongGradeTemplates := append([]mathengine.TemplateMeta(nil), mathengine.Registry()...)
	for i := range wrongGradeTemplates {
		if wrongGradeTemplates[i].Code == "g1_number_bonds_10" {
			wrongGradeTemplates[i].Grade = 2
		}
	}
	_, err = Generate(raw, minimalCurriculaJSON(), wrongGradeTemplates)
	if err == nil {
		t.Fatal("expected secondary template grade mismatch to fail")
	}
	for _, sub := range []string{"g1-sample-l1", "grade mismatch", "g1_number_bonds_10"} {
		if !strings.Contains(err.Error(), sub) {
			t.Errorf("error %q missing %q", err.Error(), sub)
		}
	}
}

func TestUnexpectedLocaleErrorsAreDeterministic(t *testing.T) {
	doc := validMinimalManifest()
	doc.Topics[0].Lessons[0].ConceptVideo["zz"] = "Z"
	doc.Topics[0].Lessons[0].ConceptVideo["de"] = "D"
	doc.Topics[0].Lessons[0].ConceptVideo["fr"] = "F"
	raw, err := json.Marshal(doc)
	if err != nil {
		t.Fatal(err)
	}
	curriculaRaw := minimalCurriculaJSON()
	templates := mathengine.Registry()

	var baseline string
	for i := 0; i < 20; i++ {
		_, err := Generate(raw, curriculaRaw, templates)
		if err == nil {
			t.Fatal("expected unexpected locale error")
		}
		if i == 0 {
			baseline = err.Error()
			deIdx := strings.Index(baseline, `"de"`)
			frIdx := strings.Index(baseline, `"fr"`)
			zzIdx := strings.Index(baseline, `"zz"`)
			if !(deIdx >= 0 && deIdx < frIdx && frIdx < zzIdx) {
				t.Fatalf("expected unexpected locales sorted de < fr < zz, got: %s", baseline)
			}
		} else if err.Error() != baseline {
			t.Fatalf("non-deterministic error order:\nfirst: %s\nrun %d: %s", baseline, i, err.Error())
		}
	}
}

func TestInvalidFixturesFailWithOffendingID(t *testing.T) {
	curriculaRaw := minimalCurriculaJSON()
	templates := mathengine.Registry()

	cases := []struct {
		name     string
		mutate   func(d *manifestDoc)
		wantSubs []string
	}{
		{
			name: "duplicate topic code",
			mutate: func(d *manifestDoc) {
				dup := d.Topics[0]
				dup.Lessons = []manifestLesson{dup.Lessons[0]}
				dup.Lessons[0].Code = "g1-sample-l2"
				d.Topics = append(d.Topics, dup)
			},
			wantSubs: []string{"g1-sample-topic", "duplicate topic code"},
		},
		{
			name: "duplicate lesson code",
			mutate: func(d *manifestDoc) {
				d.Topics[0].Lessons = append(d.Topics[0].Lessons, d.Topics[0].Lessons[0])
				d.Topics[0].TotalScrolls = intPtr(2)
			},
			wantSubs: []string{"g1-sample-l1", "duplicate lesson code"},
		},
		{
			name: "duplicate self-check key",
			mutate: func(d *manifestDoc) {
				d.Topics[0].Lessons[0].SelfCheck = append(
					d.Topics[0].Lessons[0].SelfCheck,
					manifestSelfCheck{Key: "sc_1", EN: "Again", ID: "Lagi"},
				)
			},
			wantSubs: []string{"g1-sample-l1", "sc_1", "duplicate self-check key"},
		},
		{
			name: "orphan topic with no lessons",
			mutate: func(d *manifestDoc) {
				d.Topics = append(d.Topics, manifestTopic{
					Code:         "g1-empty-orphan",
					Grade:        1,
					AgeBand:      "6-8",
					TotalScrolls: intPtr(0),
					Translations: map[string]string{"en": "Empty", "id": "Kosong"},
					Lessons:      nil,
				})
			},
			wantSubs: []string{"g1-empty-orphan", "orphan topic"},
		},
		{
			name: "orphan lesson topicCode mismatch",
			mutate: func(d *manifestDoc) {
				d.Topics[0].Lessons[0].TopicCode = "g1-missing-topic"
			},
			wantSubs: []string{"g1-sample-l1", "g1-missing-topic", "orphan topic reference"},
		},
		{
			name: "inconsistent scroll total",
			mutate: func(d *manifestDoc) {
				d.Topics[0].TotalScrolls = intPtr(5)
			},
			wantSubs: []string{"g1-sample-topic", "totalScrolls", "5", "1"},
		},
		{
			name: "missing topic totalScrolls",
			mutate: func(d *manifestDoc) {
				d.Topics[0].TotalScrolls = nil
			},
			wantSubs: []string{"g1-sample-topic", "missing totalScrolls"},
		},
		{
			name: "missing Indonesian topic title",
			mutate: func(d *manifestDoc) {
				delete(d.Topics[0].Translations, "id")
			},
			wantSubs: []string{"g1-sample-topic", "translations", `"id"`},
		},
		{
			name: "missing English storyVideo",
			mutate: func(d *manifestDoc) {
				d.Topics[0].Lessons[0].StoryVideo["en"] = "   "
			},
			wantSubs: []string{"g1-sample-l1", "storyVideo", `"en"`},
		},
		{
			name: "missing Indonesian self-check label",
			mutate: func(d *manifestDoc) {
				d.Topics[0].Lessons[0].SelfCheck[0].ID = ""
			},
			wantSubs: []string{"g1-sample-l1", "sc_1", `"id"`},
		},
		{
			name: "empty self-check slice",
			mutate: func(d *manifestDoc) {
				d.Topics[0].Lessons[0].SelfCheck = []manifestSelfCheck{}
			},
			wantSubs: []string{"g1-sample-l1", "selfCheck must not be empty"},
		},
		{
			name: "omitted self-check field",
			mutate: func(d *manifestDoc) {
				d.Topics[0].Lessons[0].SelfCheck = nil
			},
			wantSubs: []string{"g1-sample-l1", "selfCheck must not be empty"},
		},
		{
			name: "unexpected locale key",
			mutate: func(d *manifestDoc) {
				d.Topics[0].Lessons[0].ConceptVideo["es"] = "Concepto"
			},
			wantSubs: []string{"g1-sample-l1", "conceptVideo", `"es"`},
		},
		{
			name: "unknown skillCode",
			mutate: func(d *manifestDoc) {
				d.Topics[0].Lessons[0].SkillCode = "num-does-not-exist"
			},
			wantSubs: []string{"g1-sample-l1", "num-does-not-exist", "curricula manifest"},
		},
		{
			name: "unknown templateCode",
			mutate: func(d *manifestDoc) {
				d.Topics[0].Lessons[0].TemplateCode = "g1_missing_template"
			},
			wantSubs: []string{"g1-sample-l1", "g1_missing_template", "mathengine registry"},
		},
		{
			name: "grade mismatch against skill and template",
			mutate: func(d *manifestDoc) {
				d.Topics[0].Grade = 2
			},
			wantSubs: []string{"g1-sample-l1", "grade mismatch", "g1-sample-topic"},
		},
		{
			name: "skill and template join mismatch",
			mutate: func(d *manifestDoc) {
				d.Topics[0].Lessons[0].TemplateCode = "g1_sub_within_20"
			},
			wantSubs: []string{"g1-sample-l1", "g1_sub_within_20", "num-add-within-20"},
		},
		{
			name: "grade out of range",
			mutate: func(d *manifestDoc) {
				d.Topics[0].Grade = 7
			},
			wantSubs: []string{"g1-sample-topic", "grade 7"},
		},
		{
			name: "unknown templatePool code",
			mutate: func(d *manifestDoc) {
				d.Topics[0].Lessons[0].TemplatePool = []string{"g1_missing_template"}
			},
			wantSubs: []string{"g1-sample-l1", "templatePool", "g1_missing_template", "mathengine registry"},
		},
		{
			name: "templatePool grade mismatch",
			mutate: func(d *manifestDoc) {
				d.Topics[0].Lessons[0].TemplatePool = []string{"g2_add_within_1000"}
			},
			wantSubs: []string{"g1-sample-l1", "templatePool", "grade mismatch", "g2_add_within_1000"},
		},
		{
			name: "templatePool skill mismatch",
			mutate: func(d *manifestDoc) {
				d.Topics[0].Lessons[0].TemplatePool = []string{"g1_sub_within_20"}
			},
			wantSubs: []string{"g1-sample-l1", "templatePool", "skill mismatch", "g1_sub_within_20", "num-add-within-20"},
		},
		{
			name: "duplicate templatePool code",
			mutate: func(d *manifestDoc) {
				d.Topics[0].Lessons[0].TemplatePool = []string{"g1_add_within_20", "g1_add_within_20"}
			},
			wantSubs: []string{"g1-sample-l1", "templatePool", "duplicate template code"},
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			doc := validMinimalManifest()
			tc.mutate(&doc)
			raw, err := json.Marshal(doc)
			if err != nil {
				t.Fatal(err)
			}
			_, err = Generate(raw, curriculaRaw, templates)
			if err == nil {
				t.Fatalf("expected error for %s, got nil", tc.name)
			}
			msg := err.Error()
			for _, sub := range tc.wantSubs {
				if !strings.Contains(msg, sub) {
					t.Errorf("error %q does not contain expected %q", msg, sub)
				}
			}
		})
	}

	// Verify run() does not overwrite an existing output file on validation failure.
	t.Run("failed run leaves existing output intact", func(t *testing.T) {
		dir := t.TempDir()
		badManifest := filepath.Join(dir, "bad.json")
		localCurricula := filepath.Join(dir, "curricula.json")
		outFile := filepath.Join(dir, "catalog_gen.go")
		const sentinel = "// original content\n"
		if err := os.WriteFile(badManifest, []byte(`{"version":"2.0.0","topics":[]}`), 0o644); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(localCurricula, curriculaRaw, 0o644); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(outFile, []byte(sentinel), 0o644); err != nil {
			t.Fatal(err)
		}
		if err := run(badManifest, localCurricula, outFile); err == nil {
			t.Fatal("expected run() to fail on empty topics")
		}
		got, err := os.ReadFile(outFile)
		if err != nil {
			t.Fatal(err)
		}
		if string(got) != sentinel {
			t.Fatalf("existing output modified on failure: got %q", string(got))
		}
	})

	// Verify unknown JSON fields are rejected strictly.
	t.Run("unknown JSON field rejected", func(t *testing.T) {
		raw := []byte(`{"version":"2.0.0","topics":[],"extra":true}`)
		if _, err := Generate(raw, curriculaRaw, templates); err == nil || !strings.Contains(err.Error(), "extra") {
			t.Fatalf("expected unknown field error mentioning \"extra\", got %v", err)
		}
	})
}
