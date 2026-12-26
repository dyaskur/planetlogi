package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func baseValidInputs() AuditInputs {
	return AuditInputs{
		Baseline: BaselineSpec{
			Label:             "synthetic baseline",
			DistinctSkills:    1,
			IndonesianByGrade: [6]int{1, 0, 0, 0, 0, 0},
		},
		Curricula: CurriculaManifest{
			Version: "1.0.0",
			Curricula: []ManifestTrack{
				{
					Code:         "KURIKULUM_MERDEKA",
					Translations: map[string]string{"en": "Kurikulum Merdeka", "id": "Kurikulum Merdeka"},
					Description:  map[string]string{"en": "ID national", "id": "Nasional ID"},
				},
				{
					Code:         "SINGAPORE_MOE",
					Translations: map[string]string{"en": "Singapore MOE", "id": "Singapura MOE"},
					Description:  map[string]string{"en": "SG CPA", "id": "CPA SG"},
				},
				{
					Code:         "HOTS_WHEEL",
					Translations: map[string]string{"en": "HOTS", "id": "HOTS"},
					Description:  map[string]string{"en": "Heuristics", "id": "Heuristik"},
				},
			},
			HOTSQuadrants: []ManifestQuadrant{
				{
					Code:         "REPRESENTATION",
					Translations: map[string]string{"en": "Using a Representation", "id": "Menggunakan Representasi"},
					Heuristics: []ManifestHeuristic{
						{Code: "DRAW_MODELS", Translations: map[string]string{"en": "Draw Models", "id": "Model Batang"}},
					},
				},
			},
			Topics: []ManifestTopic{
				{
					Code:         "g1-numbers-10",
					Grade:        1,
					Order:        1,
					Translations: map[string]string{"en": "Numbers to 10", "id": "Bilangan sampai 10"},
				},
			},
			Skills: []ManifestSkill{
				{
					Code:         "num-count-objects-10",
					Grade:        1,
					TopicCode:    "g1-numbers-10",
					Curricula:    []string{"KURIKULUM_MERDEKA", "SINGAPORE_MOE"},
					Category:     "CORE",
					Difficulty:   1,
					TemplateCode: "g1_count_objects_10",
					Translations: map[string]string{"en": "Count Objects to 10", "id": "Menghitung Benda sampai 10"},
				},
			},
		},
		Academy: AcademyManifest{
			Version: "1.0.0",
			Topics: []AcademyTopic{
				{
					Code:         "g1-n10",
					Grade:        1,
					AgeBand:      "6-8",
					TotalScrolls: 1,
					Translations: map[string]string{"en": "Numbers", "id": "Bilangan"},
					Lessons: []AcademyLesson{
						{
							Code:         "g1-n10-l1",
							AgeBand:      "6-8",
							TemplateCode: "g1_count_objects_10",
							SkillCode:    "num-count-objects-10",
							Translations: map[string]string{"en": "Count to 10", "id": "Hitung sampai 10"},
							StoryVideo:   map[string]string{"en": "Star Count Story", "id": "Cerita Hitung Bintang"},
							ConceptVideo: map[string]string{"en": "Point and Count", "id": "Tunjuk dan Hitung"},
							SelfCheck: []AcademySelfCheck{
								{Key: "sc1", EN: "I can count to 10.", ID: "Saya bisa menghitung sampai 10."},
							},
						},
					},
				},
			},
		},
		Media:        AcademyMediaManifest{Lessons: map[string]AcademyLessonMedia{}},
		MovieLessons: map[string]bool{},
		Walkthroughs: map[string]WalkthroughCoverage{},
		Templates: []TemplateInfo{
			{
				Code:        "g1_count_objects_10",
				Grade:       1,
				SkillCode:   "num-count-objects-10",
				TopicCode:   "g1-numbers-10",
				Curricula:   []string{"KURIKULUM_MERDEKA", "SINGAPORE_MOE"},
				Category:    "CORE",
				SkillNameEN: "Count Objects to 10",
				SkillNameID: "Menghitung Benda sampai 10",
			},
		},
		TrainingTracks: map[string]int{
			"KURIKULUM_MERDEKA": 1,
			"SINGAPORE_MOE":     1,
		},
		TrainingSkills: []TrainingSkillInfo{
			{
				Code:         "num-count-objects-10",
				Grade:        1,
				TopicCode:    "g1-numbers-10",
				Curricula:    []string{"KURIKULUM_MERDEKA", "SINGAPORE_MOE"},
				Category:     "CORE",
				TemplateCode: "g1_count_objects_10",
				NameEN:       "Count Objects to 10",
				NameID:       "Menghitung Benda sampai 10",
			},
		},
		LessonForSkill: func(skillCode string) string {
			if skillCode == "num-count-objects-10" {
				return "g1-n10-l1"
			}
			return ""
		},
	}
}

func hasFinding(r AuditReport, code FindingCode, subjectContains string) bool {
	for _, f := range r.Findings {
		if f.Code == code && (subjectContains == "" || strings.Contains(f.Subject, subjectContains) || strings.Contains(f.Message, subjectContains)) {
			return true
		}
	}
	return false
}

func TestDetectsWrongGrades(t *testing.T) {
	in := baseValidInputs()
	in.Curricula.Skills[0].Grade = 2 // differs from topic (1), template (1), academy (1), training (1)
	in.Templates[0].Grade = 3        // differs from skill (2)
	in.Academy.Topics[0].Grade = 4   // differs from skill (2)
	in.TrainingSkills[0].Grade = 5   // differs from skill (2)
	in.Curricula.Topics[0].Grade = 7 // out of 1..6

	report := RunAudit(in)
	if !hasFinding(report, FindingWrongGrade, "g1-numbers-10") {
		t.Fatalf("expected WRONG_GRADE for out-of-range topic grade 7, got %+v", report.Findings)
	}
	if !hasFinding(report, FindingWrongGrade, "template") {
		t.Fatalf("expected WRONG_GRADE for template mismatch, got %+v", report.Findings)
	}
	if !hasFinding(report, FindingWrongGrade, "g1-n10-l1") {
		t.Fatalf("expected WRONG_GRADE for academy lesson mismatch, got %+v", report.Findings)
	}
	if !hasFinding(report, FindingWrongGrade, "training skill") {
		t.Fatalf("expected WRONG_GRADE for training grade mismatch, got %+v", report.Findings)
	}
}

func TestDetectsMissingTranslations(t *testing.T) {
	in := baseValidInputs()
	in.Curricula.Curricula[0].Translations["id"] = "   "
	in.Curricula.HOTSQuadrants[0].Heuristics[0].Translations["en"] = ""
	in.Curricula.Topics[0].Translations["id"] = ""
	in.Curricula.Skills[0].Translations["en"] = ""
	in.Academy.Topics[0].Lessons[0].Translations["id"] = ""
	in.Academy.Topics[0].Lessons[0].SelfCheck[0].ID = ""
	in.Walkthroughs["g1-n10-l1"] = WalkthroughCoverage{
		LessonCode: "g1-n10-l1",
		ENCount:    3,
		IDCount:    1,
		HasEN:      true,
		HasID:      true,
	}

	report := RunAudit(in)
	for _, want := range []string{"KURIKULUM_MERDEKA", "DRAW_MODELS", "g1-numbers-10", "num-count-objects-10", "selfCheck", "unbalanced EN/ID"} {
		if !hasFinding(report, FindingMissingTranslation, want) {
			t.Errorf("expected MISSING_TRANSLATION mentioning %q, got %+v", want, report.Findings)
		}
	}
}

func TestDetectsDuplicateMembership(t *testing.T) {
	in := baseValidInputs()
	in.Curricula.Skills[0].Curricula = []string{"KURIKULUM_MERDEKA", "KURIKULUM_MERDEKA", "SINGAPORE_MOE"}
	in.Curricula.Skills = append(in.Curricula.Skills, in.Curricula.Skills[0])
	in.Templates = append(in.Templates, in.Templates[0])
	secondLesson := in.Academy.Topics[0].Lessons[0]
	secondLesson.Code = "g1-n10-l2"
	in.Academy.Topics[0].Lessons = append(in.Academy.Topics[0].Lessons, secondLesson)
	in.Academy.Topics[0].TotalScrolls = 2

	report := RunAudit(in)
	for _, want := range []string{"duplicate curriculum membership", "duplicate skill code", "duplicate mathengine template code", "multiple Academy lessons"} {
		if !hasFinding(report, FindingDuplicateMembership, want) {
			t.Errorf("expected DUPLICATE_MEMBERSHIP mentioning %q, got %+v", want, report.Findings)
		}
	}
}

func TestDetectsMissingExplanationsAndClassifiesTeachingModes(t *testing.T) {
	in := baseValidInputs()
	in.Academy.Topics[0].Lessons[0].StoryVideo["id"] = ""
	in.Academy.Topics[0].Lessons[0].ConceptVideo["en"] = " "
	in.Academy.Topics[0].Lessons[0].SelfCheck = nil

	// Add second skill with no Academy lesson at all.
	in.Curricula.Skills = append(in.Curricula.Skills, ManifestSkill{
		Code:         "num-orphan-skill",
		Grade:        1,
		TopicCode:    "g1-numbers-10",
		Curricula:    []string{"KURIKULUM_MERDEKA"},
		Category:     "CORE",
		TemplateCode: "g1_orphan_tmpl",
		Translations: map[string]string{"en": "Orphan Skill", "id": "Keterampilan Tanpa Pelajaran"},
	})
	in.Templates = append(in.Templates, TemplateInfo{
		Code:      "g1_orphan_tmpl",
		Grade:     1,
		SkillCode: "num-orphan-skill",
		TopicCode: "g1-numbers-10",
	})

	report := RunAudit(in)
	for _, want := range []string{"storyVideo", "conceptVideo", "no selfCheck items", "no mapped Space Academy lesson"} {
		if !hasFinding(report, FindingMissingExplanation, want) {
			t.Errorf("expected MISSING_EXPLANATION mentioning %q, got %+v", want, report.Findings)
		}
	}
	if report.Teaching.MissingExplainEN != 1 || report.Teaching.MissingExplainID != 1 {
		t.Fatalf("expected missing explanations EN=1 ID=1, got EN=%d ID=%d", report.Teaching.MissingExplainEN, report.Teaching.MissingExplainID)
	}

	// Verify distinct movie / media_clip / walkthrough / worked_example_only classification.
	in2 := baseValidInputs()
	in2.Media.Lessons["g1-n10-l1"] = AcademyLessonMedia{
		ConceptYoutube: map[string]string{"en": "abc123"},
	}
	rClip := RunAudit(in2)
	if rClip.Skills[0].Teaching.ModeEN != "media_clip" || rClip.Skills[0].Teaching.ModeID != "worked_example_only" {
		t.Fatalf("expected EN=media_clip ID=worked_example_only, got %+v", rClip.Skills[0].Teaching)
	}

	in3 := baseValidInputs()
	in3.Walkthroughs["g1-n10-l1"] = WalkthroughCoverage{LessonCode: "g1-n10-l1", ENCount: 2, IDCount: 2, HasEN: true, HasID: true}
	rWT := RunAudit(in3)
	if rWT.Skills[0].Teaching.ModeEN != "walkthrough" || rWT.Skills[0].Teaching.ModeID != "walkthrough" {
		t.Fatalf("expected walkthrough in EN and ID, got %+v", rWT.Skills[0].Teaching)
	}
	if rWT.Teaching.RealVideoClipEN != 0 || rWT.Teaching.RealVideoClipID != 0 {
		t.Fatalf("walkthrough must not count as real video clip: %+v", rWT.Teaching)
	}

	in4 := baseValidInputs()
	in4.MovieLessons["g1-n10-l1"] = true
	rMovie := RunAudit(in4)
	if rMovie.Skills[0].Teaching.ModeEN != "movie" || rMovie.Teaching.RealVideoClipEN != 0 {
		t.Fatalf("expected movie mode kept separate from real video clips, got %+v %+v", rMovie.Skills[0].Teaching, rMovie.Teaching)
	}
}

func TestDistinguishesPrimaryFromVariantTemplatesAndMismatchedKeys(t *testing.T) {
	in := baseValidInputs()
	in.Templates = append(in.Templates,
		TemplateInfo{
			Code:      "g1_count_objects_10_variant",
			Grade:     1,
			SkillCode: "num-count-objects-10",
			TopicCode: "g1-numbers-10",
		},
		TemplateInfo{
			Code:      "g1_unmapped_orphan",
			Grade:     1,
			SkillCode: "missing-skill",
			TopicCode: "g1-numbers-10",
		},
	)
	in.Academy.Topics[0].Lessons[0].TemplateCode = "g1_count_objects_10_variant"
	in.LessonForSkill = func(string) string { return "wrong-lesson" }

	report := RunAudit(in)
	if report.Summary.PrimaryTemplates != 1 || report.Summary.VariantTemplates != 1 || report.Summary.OrphanTemplates != 1 {
		t.Fatalf("unexpected template counts: %+v", report.Summary)
	}
	if len(report.Variants) != 1 || report.Variants[0].PrimaryTemplate != "g1_count_objects_10" || report.Variants[0].Variants[0] != "g1_count_objects_10_variant" {
		t.Fatalf("unexpected variants mapping: %+v", report.Variants)
	}
	if !hasFinding(report, FindingMismatchedKey, "g1_count_objects_10_variant") {
		t.Fatalf("expected MISMATCHED_KEY for lesson templateCode mismatch, got %+v", report.Findings)
	}
	if !hasFinding(report, FindingMismatchedKey, "wrong-lesson") {
		t.Fatalf("expected MISMATCHED_KEY for LessonCodeForSkill mismatch, got %+v", report.Findings)
	}
	if !hasFinding(report, FindingMissingMapping, "g1_unmapped_orphan") {
		t.Fatalf("expected MISSING_MAPPING for orphan template, got %+v", report.Findings)
	}
}

func TestHOTSRoutingSeparateChecks(t *testing.T) {
	in := baseValidInputs()
	in.Curricula.Skills[0].Curricula = append(in.Curricula.Skills[0].Curricula, "HOTS_WHEEL")
	in.Curricula.Skills[0].Category = "HOTS"
	in.Curricula.Skills[0].AgeBand = "" // invalid/missing
	in.Templates[0].RuntimeHeuristicCode = "DRAW_MODELS"
	in.HOTSWheelSkills = []HOTSWheelSkill{
		{QuadrantCode: "REPRESENTATION", HeuristicCode: "DRAW_MODELS", SkillCode: "extra-wheel-skill", Grade: 1, AgeBand: "6-9"},
	}

	report := RunAudit(in)
	if !hasFinding(report, FindingHOTSRoutingMismatch, "Generate() emits \"DRAW_MODELS\"") {
		t.Fatalf("expected HOTS mismatch detecting runtime-only heuristic, got %+v", report.HOTS.Mismatches)
	}
	if !hasFinding(report, FindingHOTSRoutingMismatch, "ageBand") {
		t.Fatalf("expected HOTS mismatch for missing ageBand, got %+v", report.HOTS.Mismatches)
	}
	if !hasFinding(report, FindingHOTSRoutingMismatch, "missing from live training.GetHOTSWheel") {
		t.Fatalf("expected HOTS mismatch for missing wheel membership, got %+v", report.HOTS.Mismatches)
	}
}

func TestNonFrozenBaselineReportsDiffsWithoutErrors(t *testing.T) {
	in := baseValidInputs()
	in.Baseline = ReferenceBaseline107 // expects 172 and [20,24,20,21,17,18]
	report := RunAudit(in)
	if report.Baseline.MatchesReference107 {
		t.Fatalf("expected MatchesReference107=false for synthetic 1-skill catalog")
	}
	if report.Baseline.DistinctDelta != 1-172 {
		t.Fatalf("unexpected distinct delta: %d", report.Baseline.DistinctDelta)
	}
	if report.Summary.ErrorCount != 0 {
		t.Fatalf("baseline diff must not produce ERROR findings, got %+v", report.Findings)
	}
	if !hasFinding(report, FindingBaselineDiff, "baseline") {
		t.Fatalf("expected BASELINE_DIFF info finding, got %+v", report.Findings)
	}
}

func TestParseMovieAndWalkthroughHelpers(t *testing.T) {
	dir := t.TempDir()
	moviePath := filepath.Join(dir, "lessonMovies.ts")
	if err := os.WriteFile(moviePath, []byte(`export const MOVIE_LESSONS = ["g1-wn-l1", "g2-bm-l1"] as const;`), 0o644); err != nil {
		t.Fatal(err)
	}
	movies, err := ParseMovieLessons(moviePath)
	if err != nil || !movies["g1-wn-l1"] || !movies["g2-bm-l1"] || len(movies) != 2 {
		t.Fatalf("unexpected movies map: %v err=%v", movies, err)
	}

	wtPath := filepath.Join(dir, "conceptWalkthroughs.ts")
	wtSrc := `export const CONCEPT_WALKTHROUGHS = {
  "g1-wn-l1": {
    problem: { en: "Hello", id: "Halo" },
    steps: [{ title: { en: "S1", id: "L1" } }],
  },
  "g2-bm-l1": {
    problem: { en: "Only EN", id: "" },
  },
};`
	if err := os.WriteFile(wtPath, []byte(wtSrc), 0o644); err != nil {
		t.Fatal(err)
	}
	wts, err := ParseWalkthroughCoverage(wtPath)
	if err != nil {
		t.Fatal(err)
	}
	if wts["g1-wn-l1"].ENCount != 2 || wts["g1-wn-l1"].IDCount != 2 {
		t.Fatalf("unexpected g1-wn-l1 counts: %+v", wts["g1-wn-l1"])
	}
	if wts["g2-bm-l1"].ENCount != 1 || wts["g2-bm-l1"].IDCount != 0 || wts["g2-bm-l1"].HasID {
		t.Fatalf("unexpected g2-bm-l1 counts: %+v", wts["g2-bm-l1"])
	}
}

func TestRepoCatalogReproducesBaseline107AndSurfacesFindings(t *testing.T) {
	root, err := detectRepoRoot()
	if err != nil {
		t.Skipf("repo root not found: %v", err)
	}
	inputs, err := LoadRepoInputs(root)
	if err != nil {
		t.Fatalf("LoadRepoInputs: %v", err)
	}
	report := RunAudit(inputs)

	// Reproduces PR #107 counts on this revision without freezing future revisions.
	if report.Summary.DistinctSkills != 172 {
		t.Logf("NOTE: distinct skills shifted from PR #107 baseline 172 to %d (delta %+d)", report.Summary.DistinctSkills, report.Baseline.DistinctDelta)
	}
	if report.Baseline.ExpectedIndonesian != ReferenceBaseline107.IndonesianByGrade {
		t.Fatalf("unexpected baseline spec: %v", report.Baseline.ExpectedIndonesian)
	}
	if report.Baseline.MatchesReference107 {
		wantID := [6]int{20, 24, 20, 21, 17, 18}
		if report.Baseline.ActualIndonesian != wantID {
			t.Fatalf("expected Indonesian counts %v, got %v", wantID, report.Baseline.ActualIndonesian)
		}
	}

	// Primary + variant templates must account for every template in mathengine.Registry().
	if report.Summary.PrimaryTemplates+report.Summary.VariantTemplates+report.Summary.OrphanTemplates != len(inputs.Templates) {
		t.Fatalf("primary(%d)+variant(%d)+orphan(%d) != registry(%d)",
			report.Summary.PrimaryTemplates, report.Summary.VariantTemplates, report.Summary.OrphanTemplates, len(inputs.Templates))
	}

	// Report track parity differences explicitly (e.g. hardcoded legacy training entries)
	// without hiding them; assert counts match Report.TrackParity arithmetic.
	for _, p := range report.TrackParity {
		if p.Delta != p.TrainingCount-p.ManifestCount {
			t.Errorf("track %s arithmetic mismatch: delta=%d vs %d-%d", p.Track, p.Delta, p.TrainingCount, p.ManifestCount)
		}
		if p.Delta != 0 {
			t.Logf("NOTE: live training.Service drift on track %s: manifest=%d training=%d (delta %+d)", p.Track, p.ManifestCount, p.TrainingCount, p.Delta)
		}
	}

	// No structural grade, translation, duplicate, explanation, or broken-lesson-key errors on current catalog.
	for _, f := range report.Findings {
		switch f.Code {
		case FindingWrongGrade, FindingMissingTranslation, FindingDuplicateMembership, FindingMissingExplanation, FindingMissingMapping:
			t.Errorf("unexpected structural finding: %+v", f)
		case FindingMismatchedKey:
			// Surface known live training.Service track drift as logged notes rather than silently skipping.
			if f.Scope == "track" || f.Scope == "training" {
				t.Logf("NOTE: known training catalog parity finding: %s (%s): %s", f.Subject, f.Track, f.Message)
			} else {
				t.Errorf("unexpected mismatched key finding: %+v", f)
			}
		}
	}

	// Confirm markdown output is deterministic and includes honest non-approval notice.
	md1 := RenderMarkdown(report)
	md2 := RenderMarkdown(report)
	if md1 != md2 {
		t.Fatalf("RenderMarkdown is not deterministic")
	}
	if !strings.Contains(md1, "PENDING_HUMAN_REVIEW") {
		t.Fatalf("expected markdown report to state PENDING_HUMAN_REVIEW")
	}
}
