package main

import (
	"encoding/json"
	"errors"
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

func hasStr(list []string, target string) bool {
	for _, s := range list {
		if s == target {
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

func TestParseWalkthroughCoveragePreservesFieldPairing(t *testing.T) {
	dir := t.TempDir()
	wtPath := filepath.Join(dir, "conceptWalkthroughs.ts")
	wtSrc := `export const CONCEPT_WALKTHROUGHS: Record<string, any> = {
  "g1-n10-l1": {
    problem: { en: "Hello {world}", id: "" },
    steps: [{ title: { en: "", id: "Halo {dunia}" } }],
  },
  "g2-bm-l1": {
    problem: { en: "Complete", id: "Lengkap" },
  },
};`
	if err := os.WriteFile(wtPath, []byte(wtSrc), 0o644); err != nil {
		t.Fatal(err)
	}
	wts, err := ParseWalkthroughCoverage(wtPath)
	if err != nil {
		t.Fatal(err)
	}
	g1 := wts["g1-n10-l1"]
	if g1.ENCount != 1 || g1.IDCount != 1 || !g1.HasEN || !g1.HasID || g1.IncompletePairs != 2 {
		t.Fatalf("expected symmetric missing EN/ID pairs to be preserved, got %+v", g1)
	}
	if g2 := wts["g2-bm-l1"]; g2.ENCount != 1 || g2.IDCount != 1 || g2.IncompletePairs != 0 {
		t.Fatalf("expected complete pair to have no incomplete pairs, got %+v", g2)
	}

	in := baseValidInputs()
	in.Walkthroughs = wts
	report := RunAudit(in)
	if !hasFinding(report, FindingMissingTranslation, `walkthrough "g1-n10-l1" has unbalanced EN/ID strings`) {
		t.Fatalf("expected MISSING_TRANSLATION for incomplete EN/ID pairs, got %+v", report.Findings)
	}
}

func TestParseWalkthroughCoverageSkipsOptionalSingleLocaleAudioURL(t *testing.T) {
	dir := t.TempDir()
	wtPath := filepath.Join(dir, "conceptWalkthroughs.ts")
	wtSrc := `export const CONCEPT_WALKTHROUGHS: Record<string, any> = {
  "g1-n10-l1": {
    problem: { en: "Valid problem", id: "Soal valid" },
    steps: [{
      title: { en: "Valid title", id: "Judul valid" },
      audioUrl: { id: "/audio/x.mp3" },
    }],
  },
  "g2-bm-l1": {
    problem: { en: "Only EN", id: "" },
    steps: [{
      title: { en: "", id: "Hanya ID" },
      audioUrl: { en: "/audio/en.mp3" },
    }],
  },
};`
	if err := os.WriteFile(wtPath, []byte(wtSrc), 0o644); err != nil {
		t.Fatal(err)
	}
	wts, err := ParseWalkthroughCoverage(wtPath)
	if err != nil {
		t.Fatal(err)
	}
	valid := wts["g1-n10-l1"]
	if valid.ENCount != 2 || valid.IDCount != 2 || !valid.HasEN || !valid.HasID || valid.IncompletePairs != 0 {
		t.Fatalf("single-locale audioUrl must not count as incomplete text pair, got %+v", valid)
	}
	invalid := wts["g2-bm-l1"]
	if invalid.IncompletePairs != 2 {
		t.Fatalf("symmetric missing mandatory text pairs must still be incomplete, got %+v", invalid)
	}

	in := baseValidInputs()
	in.Walkthroughs = wts
	report := RunAudit(in)
	if hasFinding(report, FindingMissingTranslation, `walkthrough "g1-n10-l1" has unbalanced EN/ID strings`) {
		t.Fatalf("valid single-locale audioUrl should not emit MISSING_TRANSLATION, got %+v", report.Findings)
	}
	if !hasFinding(report, FindingMissingTranslation, `walkthrough "g2-bm-l1" has unbalanced EN/ID strings`) {
		t.Fatalf("symmetric missing mandatory text pairs should emit MISSING_TRANSLATION, got %+v", report.Findings)
	}
}

func TestParseWalkthroughCoverageFlagsEmptyRequiredLocalizedObject(t *testing.T) {
	dir := t.TempDir()
	wtPath := filepath.Join(dir, "conceptWalkthroughs.ts")
	wtSrc := `export const CONCEPT_WALKTHROUGHS: Record<string, any> = {
  "g1-n10-l1": {
    problem: { en: "Valid problem", id: "Soal valid" },
    steps: [{
      title: { en: "Valid title", id: "Judul valid" },
      audioUrl: { id: "/audio/x.mp3" },
    }],
  },
  "g2-bm-l1": {
    problem: { en: "Only problem", id: "Hanya soal" },
    steps: [{
      title: {},
      audioUrl: { id: "/audio/x.mp3" },
    }],
  },
};`
	if err := os.WriteFile(wtPath, []byte(wtSrc), 0o644); err != nil {
		t.Fatal(err)
	}
	wts, err := ParseWalkthroughCoverage(wtPath)
	if err != nil {
		t.Fatal(err)
	}
	valid := wts["g1-n10-l1"]
	if valid.IncompletePairs != 0 {
		t.Fatalf("single-locale audioUrl should remain valid, got %+v", valid)
	}
	invalid := wts["g2-bm-l1"]
	if invalid.IncompletePairs == 0 {
		t.Fatalf("empty required title object must count as an incomplete pair, got %+v", invalid)
	}

	in := baseValidInputs()
	in.Walkthroughs = wts
	report := RunAudit(in)
	if hasFinding(report, FindingMissingTranslation, `walkthrough "g1-n10-l1" has unbalanced EN/ID strings`) {
		t.Fatalf("single-locale audioUrl must not emit MISSING_TRANSLATION, got %+v", report.Findings)
	}
	if !hasFinding(report, FindingMissingTranslation, `walkthrough "g2-bm-l1" has unbalanced EN/ID strings`) {
		t.Fatalf("empty required title object must emit MISSING_TRANSLATION, got %+v", report.Findings)
	}
}

func TestScanRecordedAudioPropagatesIOErrorsButAllowsAbsentDirs(t *testing.T) {
	missingRoot := filepath.Join(t.TempDir(), "missing")
	got, err := scanRecordedAudio(missingRoot)
	if err != nil || len(got) != 0 {
		t.Fatalf("absent audio root should be optional, got map=%v err=%v", got, err)
	}

	root := t.TempDir()
	if err := os.MkdirAll(filepath.Join(root, "g1-wn-l1", "en"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(root, "g1-wn-l1", "en", "story.mp3"), []byte("x"), 0o644); err != nil {
		t.Fatal(err)
	}
	got, err = scanRecordedAudio(root)
	if err != nil {
		t.Fatalf("unexpected scan error: %v", err)
	}
	if !got["g1-wn-l1"]["en"] || got["g1-wn-l1"]["id"] {
		t.Fatalf("unexpected audio markers: %v", got)
	}

	fileRoot := filepath.Join(t.TempDir(), "audio-file")
	if err := os.WriteFile(fileRoot, []byte("not a dir"), 0o644); err != nil {
		t.Fatal(err)
	}
	if _, err := scanRecordedAudio(fileRoot); err == nil || errors.Is(err, os.ErrNotExist) {
		t.Fatalf("expected non-ErrNotExist error for regular file audio root, got %v", err)
	}

	badLocale := t.TempDir()
	if err := os.MkdirAll(filepath.Join(badLocale, "g1-wn-l1"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(badLocale, "g1-wn-l1", "en"), []byte("not a dir"), 0o644); err != nil {
		t.Fatal(err)
	}
	if _, err := scanRecordedAudio(badLocale); err == nil || errors.Is(err, os.ErrNotExist) {
		t.Fatalf("expected non-ErrNotExist error for unreadable lesson audio path, got %v", err)
	}
}

func TestLoadRepoInputsPropagatesAudioScanErrors(t *testing.T) {
	root, err := detectRepoRoot()
	if err != nil {
		t.Skipf("repo root not found: %v", err)
	}
	temp := t.TempDir()
	for _, rel := range []string{
		"content/curricula/g1-g6-curricula.json",
		"content/academy/g1-g6-lessons.json",
		"apps/api/internal/modules/academy/media.json",
		"apps/web/src/routes/$locale/academy/movie/lessons/g1-wn-l1/index.ts",
		"apps/web/src/routes/$locale/academy/conceptWalkthroughs.ts",
	} {
		raw, err := os.ReadFile(filepath.Join(root, filepath.FromSlash(rel)))
		if err != nil {
			t.Fatalf("read fixture %s: %v", rel, err)
		}
		dst := filepath.Join(temp, filepath.FromSlash(rel))
		if err := os.MkdirAll(filepath.Dir(dst), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(dst, raw, 0o644); err != nil {
			t.Fatal(err)
		}
	}
	audioRoot := filepath.Join(temp, "apps", "web", "public", "audio", "movies")
	if err := os.MkdirAll(filepath.Dir(audioRoot), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(audioRoot, []byte("not a directory"), 0o644); err != nil {
		t.Fatal(err)
	}
	if _, err := LoadRepoInputs(temp); err == nil || !strings.Contains(err.Error(), "scan recorded audio") {
		t.Fatalf("expected LoadRepoInputs to propagate audio scan error, got %v", err)
	}
}

type failingWriter struct{}

func (failingWriter) Write([]byte) (int, error) {
	return 0, errors.New("stdout write failed")
}

func TestWriteReportOutputHandlesStdoutErrors(t *testing.T) {
	var out strings.Builder
	if err := writeReportOutput("", "report", &out); err != nil || out.String() != "report" {
		t.Fatalf("expected successful stdout write, got output=%q err=%v", out.String(), err)
	}
	err := writeReportOutput("", "report", failingWriter{})
	if err == nil || !strings.Contains(err.Error(), "write stdout") {
		t.Fatalf("expected stdout write error to be returned, got %v", err)
	}
	outPath := filepath.Join(t.TempDir(), "nested", "report.md")
	if err := writeReportOutput(outPath, "file report", nil); err != nil {
		t.Fatal(err)
	}
	raw, err := os.ReadFile(outPath)
	if err != nil || string(raw) != "file report" {
		t.Fatalf("expected -out file write to succeed, got raw=%q err=%v", raw, err)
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
	if !hasStr(report.Skills[0].Issues, string(FindingMissingTranslation)) {
		t.Errorf("expected lesson translation issue attached to skill row issues, got %+v", report.Skills[0].Issues)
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

func TestAcademyMediaJSONUsesPluralKeysAndSeparatesStages(t *testing.T) {
	raw := []byte(`{
	  "lessons": {
	    "g1-n10-l1": {
	      "storyVideoUrls": {"en": "https://cdn.example/story.mp4"},
	      "conceptVideoUrls": {"id": "https://cdn.example/concept-id.mp4"},
	      "storyCaptionUrls": {"en": "https://cdn.example/story.vtt"},
	      "conceptCaptionUrls": {"id": "https://cdn.example/concept-id.vtt"},
	      "storyYoutubeIds": {},
	      "conceptYoutubeIds": {}
	    }
	  }
	}`)
	var media AcademyMediaManifest
	if err := json.Unmarshal(raw, &media); err != nil {
		t.Fatalf("unmarshal media json: %v", err)
	}
	in := baseValidInputs()
	in.Media = media

	r := RunAudit(in)
	ts := r.Skills[0].Teaching
	if !ts.HasStoryClipEN || ts.HasConceptClipEN || ts.ModeEN != "story_clip_only" || ts.ConceptModeEN != "placeholder" {
		t.Fatalf("expected EN story_clip_only with concept placeholder, got %+v", ts)
	}
	if ts.HasStoryClipID || !ts.HasConceptClipID || ts.ModeID != "media_clip" || ts.StoryModeID != "clip" || ts.ConceptModeID != "clip" {
		t.Fatalf("expected ID stage rendering to use EN story fallback + ID concept clip (authored ID story stays false), got %+v", ts)
	}
	if r.Teaching.StoryClipEN != 1 || r.Teaching.StoryClipID != 0 || r.Teaching.ConceptClipEN != 0 || r.Teaching.ConceptClipID != 1 {
		t.Fatalf("expected separate authored-language media coverage (EN story=1, ID concept=1), got %+v", r.Teaching)
	}
	if r.Teaching.BothClipsEN != 0 || r.Teaching.BothClipsID != 0 {
		t.Fatalf("partial authored clips must not count as both clips: %+v", r.Teaching)
	}
}

func TestPlaceholderVsPlayableTeachingModesAndMissingMetadataParity(t *testing.T) {
	// 1. Metadata titles present, NO movie/clip/walkthrough => placeholder_only (NOT playable!).
	inBase := baseValidInputs()
	rBase := RunAudit(inBase)
	tsBase := rBase.Skills[0].Teaching
	if tsBase.ModeEN != "placeholder_only" || tsBase.HasPlayableAssetEN || !tsBase.HasMetadataTitlesEN {
		t.Fatalf("expected placeholder_only with metadata titles only, got %+v", tsBase)
	}
	if rBase.Teaching.PlaceholderOnlyEN != 1 || rBase.Teaching.Stage1PlaceholderEN != 1 || !hasFinding(rBase, FindingPlaceholderOnly, "static video placeholders") {
		t.Fatalf("expected placeholder-only summary & INFO finding, got teaching=%+v findings=%+v", rBase.Teaching, rBase.Findings)
	}

	// 2. Missing metadata + missing Academy lesson => GradeMatrix & Teaching totals must match.
	in := baseValidInputs()
	in.Academy.Topics[0].Lessons[0].StoryVideo["id"] = ""
	in.Academy.Topics[0].Lessons[0].ConceptVideo["en"] = " "
	in.Academy.Topics[0].Lessons[0].SelfCheck = nil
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
		Code:        "g1_orphan_tmpl",
		Grade:       1,
		SkillCode:   "num-orphan-skill",
		TopicCode:   "g1-numbers-10",
		SkillNameEN: "Orphan Skill",
		SkillNameID: "Keterampilan Tanpa Pelajaran",
	})

	report := RunAudit(in)
	for _, want := range []string{"storyVideo", "conceptVideo", "no selfCheck items", "no mapped Space Academy lesson"} {
		if !hasFinding(report, FindingMissingExplanation, want) {
			t.Errorf("expected MISSING_EXPLANATION mentioning %q, got %+v", want, report.Findings)
		}
	}
	if report.Teaching.MissingMetadataEN != 2 || report.Teaching.MissingMetadataID != 2 {
		t.Fatalf("expected MissingMetadata EN=2 ID=2 (incl. missing lesson), got %+v", report.Teaching)
	}
	if report.GradeMatrix[0].MissingMetadataEN != report.Teaching.MissingMetadataEN ||
		report.GradeMatrix[0].MissingMetadataID != report.Teaching.MissingMetadataID {
		t.Fatalf("GradeMatrix and Teaching MissingMetadata must match: matrix=%+v teaching=%+v", report.GradeMatrix[0], report.Teaching)
	}

	// 3. Walkthrough-only leaves Stage 1 as placeholder.
	inWT := baseValidInputs()
	inWT.Walkthroughs["g1-n10-l1"] = WalkthroughCoverage{LessonCode: "g1-n10-l1", ENCount: 2, IDCount: 2, HasEN: true, HasID: true}
	rWT := RunAudit(inWT)
	if rWT.Skills[0].Teaching.ModeEN != "walkthrough_only" || rWT.Skills[0].Teaching.StoryModeEN != "placeholder" || rWT.Skills[0].Teaching.ConceptModeEN != "walkthrough" {
		t.Fatalf("expected walkthrough_only with Stage 1 placeholder, got %+v", rWT.Skills[0].Teaching)
	}
	if rWT.Teaching.Stage1PlaceholderEN != 1 || rWT.Teaching.StoryClipEN != 0 || rWT.Teaching.ConceptClipEN != 0 {
		t.Fatalf("walkthrough must increment Stage1Placeholder and not clip counts: %+v", rWT.Teaching)
	}

	// 4. Story movie fills both stages when clips absent and does not count as real clip.
	inMovie := baseValidInputs()
	inMovie.MovieLessons["g1-n10-l1"] = true
	rMovie := RunAudit(inMovie)
	if rMovie.Skills[0].Teaching.ModeEN != "movie" || rMovie.Skills[0].Teaching.StoryModeEN != "movie" || rMovie.Teaching.StoryClipEN != 0 {
		t.Fatalf("expected movie mode kept separate from real clips, got %+v %+v", rMovie.Skills[0].Teaching, rMovie.Teaching)
	}
}

func TestValidatesVariantTemplatesAndDeduplicatesAccounting(t *testing.T) {
	in := baseValidInputs()
	in.Templates = append(in.Templates,
		TemplateInfo{
			Code:        "g1_count_objects_10_variant",
			Grade:       2, // WRONG_GRADE on optional variant!
			SkillCode:   "num-count-objects-10",
			TopicCode:   "g1-numbers-10",
			SkillNameEN: "Variant EN",
			SkillNameID: "", // MISSING_TRANSLATION on optional variant!
		},
		TemplateInfo{
			Code:      "g1_unmapped_orphan",
			Grade:     1,
			SkillCode: "missing-skill",
			TopicCode: "g1-numbers-10",
		},
		// Duplicate orphan must not double-count OrphanTemplates.
		TemplateInfo{
			Code:      "g1_unmapped_orphan",
			Grade:     1,
			SkillCode: "missing-skill",
			TopicCode: "g1-numbers-10",
		},
	)
	in.Academy.Topics[0].Lessons[0].TemplateCode = "g1_count_objects_10_variant"
	in.LessonForSkill = func(string) string { return "wrong-lesson" }

	// Second skill sharing the same primary templateCode must be flagged and not double-count PrimaryTemplates.
	in.Curricula.Skills = append(in.Curricula.Skills, ManifestSkill{
		Code:         "num-dup-primary",
		Grade:        1,
		TopicCode:    "g1-numbers-10",
		Curricula:    []string{"KURIKULUM_MERDEKA"},
		Category:     "CORE",
		TemplateCode: "g1_count_objects_10",
		Translations: map[string]string{"en": "Dup Primary", "id": "Duplikat Primer"},
	})

	report := RunAudit(in)
	if report.Summary.UniqueTemplates != 3 || report.Summary.PrimaryTemplates != 1 || report.Summary.VariantTemplates != 1 || report.Summary.OrphanTemplates != 1 {
		t.Fatalf("unexpected deduplicated template counts: %+v", report.Summary)
	}
	if !hasFinding(report, FindingWrongGrade, "variant template \"g1_count_objects_10_variant\"") {
		t.Fatalf("expected WRONG_GRADE on variant template, got %+v", report.Findings)
	}
	if !hasFinding(report, FindingMissingTranslation, "variant template \"g1_count_objects_10_variant\"") {
		t.Fatalf("expected MISSING_TRANSLATION on variant template, got %+v", report.Findings)
	}
	if !hasFinding(report, FindingDuplicateMembership, "primary templateCode \"g1_count_objects_10\" is claimed by both") {
		t.Fatalf("expected DUPLICATE_MEMBERSHIP for shared primary templateCode, got %+v", report.Findings)
	}
	if !hasFinding(report, FindingMismatchedKey, "g1_count_objects_10_variant") {
		t.Fatalf("expected MISMATCHED_KEY for lesson templateCode mismatch, got %+v", report.Findings)
	}
	if !hasFinding(report, FindingMismatchedKey, "wrong-lesson") {
		t.Fatalf("expected MISMATCHED_KEY for LessonCodeForSkill mismatch, got %+v", report.Findings)
	}
}

func TestHOTSRoutingCatchesAllFourAuditHoles(t *testing.T) {
	in := baseValidInputs()
	// Skill 1: in HOTS_WHEEL with manifest heuristic empty, TemplateMeta heuristic set (!), runtime emits DRAW_MODELS.
	in.Curricula.Skills[0].Curricula = append(in.Curricula.Skills[0].Curricula, "HOTS_WHEEL")
	in.Curricula.Skills[0].Category = "HOTS"
	in.Curricula.Skills[0].AgeBand = "" // invalid/missing
	in.Templates[0].HeuristicCode = "DRAW_MODELS"
	in.Templates[0].RuntimeHeuristicCode = "DRAW_MODELS"

	// Skill 2: Category=HOTS + runtime heuristic, NOT in HOTS_WHEEL and NO manifest heuristic.
	in.Curricula.Skills = append(in.Curricula.Skills, ManifestSkill{
		Code:         "hots-silent-escape",
		Grade:        1,
		TopicCode:    "g1-numbers-10",
		Curricula:    []string{"KURIKULUM_MERDEKA"},
		Category:     "HOTS",
		TemplateCode: "g1_hots_escape",
		Translations: map[string]string{"en": "Escape", "id": "Lolos"},
	})
	in.Templates = append(in.Templates, TemplateInfo{
		Code:                 "g1_hots_escape",
		Grade:                1,
		SkillCode:            "hots-silent-escape",
		TopicCode:            "g1-numbers-10",
		RuntimeHeuristicCode: "DRAW_MODELS",
		SkillNameEN:          "Escape",
		SkillNameID:          "Lolos",
	})

	// Skill 3: manifest heuristic set, live wheel returns WRONG heuristic & ageBand!
	in.Curricula.Skills = append(in.Curricula.Skills, ManifestSkill{
		Code:          "hots-wheel-drift",
		Grade:         1,
		TopicCode:     "g1-numbers-10",
		Curricula:     []string{"HOTS_WHEEL"},
		Category:      "HOTS",
		HeuristicCode: "DRAW_MODELS",
		AgeBand:       "6-9",
		TemplateCode:  "g1_hots_drift",
		Translations:  map[string]string{"en": "Drift", "id": "Selisih"},
	})
	in.Templates = append(in.Templates, TemplateInfo{
		Code:          "g1_hots_drift",
		Grade:         1,
		SkillCode:     "hots-wheel-drift",
		TopicCode:     "g1-numbers-10",
		HeuristicCode: "WORK_BACKWARDS", // differs from manifest!
		SkillNameEN:   "Drift",
		SkillNameID:   "Selisih",
	})

	in.HOTSWheelChecked = true
	in.HOTSWheelSkills = []HOTSWheelSkill{
		{QuadrantCode: "REPRESENTATION", HeuristicCode: "WORK_BACKWARDS", SkillCode: "hots-wheel-drift", Grade: 2, AgeBand: "8-11"},
		{QuadrantCode: "REPRESENTATION", HeuristicCode: "DRAW_MODELS", SkillCode: "extra-wheel-skill", Grade: 1, AgeBand: "6-9"},
	}

	report := RunAudit(in)
	for _, want := range []string{
		`TemplateMeta.HeuristicCode is "DRAW_MODELS"`,
		"ageBand",
		"missing from live training.GetHOTSWheel",
		"missing HOTS_WHEEL membership and manifest heuristicCode",
		"differs from TemplateMeta.HeuristicCode",
		`live wheel heuristicCode "WORK_BACKWARDS" differs`,
		`live wheel ageBand "8-11" differs`,
		"live wheel grade 2 differs",
		"extra-wheel-skill",
	} {
		if !hasFinding(report, FindingHOTSRoutingMismatch, want) {
			t.Errorf("expected HOTS_ROUTING_MISMATCH containing %q, got %+v", want, report.HOTS.Mismatches)
		}
	}
}

func TestEmptyLiveHOTSWheelStillReportsMissingWheelSkills(t *testing.T) {
	in := baseValidInputs()
	in.Curricula.Skills[0].Curricula = append(in.Curricula.Skills[0].Curricula, "HOTS_WHEEL")
	in.Curricula.Skills[0].Category = "HOTS"
	in.Curricula.Skills[0].HeuristicCode = "DRAW_MODELS"
	in.Curricula.Skills[0].AgeBand = "6-9"
	in.Templates[0].HeuristicCode = "DRAW_MODELS"
	in.Templates[0].RuntimeHeuristicCode = "DRAW_MODELS"
	in.HOTSWheelChecked = true
	in.HOTSWheelSkills = nil

	report := RunAudit(in)
	if !hasFinding(report, FindingHOTSRoutingMismatch, "missing from live training.GetHOTSWheel") {
		t.Fatalf("expected missing-wheel finding even when live wheel slice is empty, got %+v", report.HOTS.Mismatches)
	}
}

func TestHOTSWheelQuadrantComparedOnlyForKnownHeuristic(t *testing.T) {
	build := func(heuristic string) AuditInputs {
		in := baseValidInputs()
		in.Curricula.Skills[0].Curricula = append(in.Curricula.Skills[0].Curricula, "HOTS_WHEEL")
		in.Curricula.Skills[0].Category = "HOTS"
		in.Curricula.Skills[0].HeuristicCode = heuristic
		in.Curricula.Skills[0].AgeBand = "6-9"
		in.Templates[0].HeuristicCode = heuristic
		in.Templates[0].RuntimeHeuristicCode = heuristic
		in.HOTSWheelChecked = true
		in.HOTSWheelSkills = []HOTSWheelSkill{{
			QuadrantCode:  "PROCESS",
			HeuristicCode: heuristic,
			SkillCode:     "num-count-objects-10",
			Grade:         1,
			AgeBand:       "6-9",
		}}
		return in
	}

	t.Run("known heuristic reports quadrant mismatch", func(t *testing.T) {
		report := RunAudit(build("DRAW_MODELS"))
		if !hasFinding(report, FindingHOTSRoutingMismatch, `live wheel quadrantCode "PROCESS" differs from manifest quadrant "REPRESENTATION"`) {
			t.Fatalf("expected live wheel quadrant mismatch, got %+v", report.HOTS.Mismatches)
		}
	})

	t.Run("unknown heuristic does not emit quadrant mismatch", func(t *testing.T) {
		report := RunAudit(build("UNKNOWN_HEURISTIC"))
		if !hasFinding(report, FindingHOTSRoutingMismatch, `references unknown heuristicCode "UNKNOWN_HEURISTIC"`) {
			t.Fatalf("expected unknown heuristic finding, got %+v", report.HOTS.Mismatches)
		}
		if hasFinding(report, FindingHOTSRoutingMismatch, "live wheel quadrantCode") {
			t.Fatalf("unknown heuristic must not trigger a quadrant comparison, got %+v", report.HOTS.Mismatches)
		}
	})
}

func TestPrimaryTemplateExpectedHeuristicReportsEmptyRuntime(t *testing.T) {
	in := baseValidInputs()
	in.Curricula.Skills[0].Curricula = append(in.Curricula.Skills[0].Curricula, "HOTS_WHEEL")
	in.Curricula.Skills[0].Category = "HOTS"
	in.Curricula.Skills[0].HeuristicCode = "DRAW_MODELS"
	in.Curricula.Skills[0].AgeBand = "6-9"
	in.Templates[0].HeuristicCode = "DRAW_MODELS"
	in.Templates[0].RuntimeHeuristicCode = ""

	report := RunAudit(in)
	if !hasFinding(report, FindingHOTSRoutingMismatch, "runtime Generate() emitted empty heuristicCode") {
		t.Fatalf("expected empty runtime heuristic finding for primary template, got %+v", report.HOTS.Mismatches)
	}
}

func TestTrainingSkillMissingENNameFlagsButNameIDFallbackDoesNot(t *testing.T) {
	inMissingEN := baseValidInputs()
	inMissingEN.TrainingSkills[0].NameEN = "  "
	reportMissingEN := RunAudit(inMissingEN)
	if !hasFinding(reportMissingEN, FindingMissingTranslation, `training skill "num-count-objects-10" has an empty EN name`) {
		t.Fatalf("expected MISSING_TRANSLATION for empty live training NameEN, got %+v", reportMissingEN.Findings)
	}
	if !hasStr(reportMissingEN.Skills[0].Issues, string(FindingMissingTranslation)) {
		t.Fatalf("expected training missing EN issue attached to skill row, got %+v", reportMissingEN.Skills[0].Issues)
	}

	inMissingID := baseValidInputs()
	inMissingID.TrainingSkills[0].NameID = ""
	reportMissingID := RunAudit(inMissingID)
	for _, f := range reportMissingID.Findings {
		if f.Code == FindingMissingTranslation && strings.Contains(f.Subject, "num-count-objects-10") {
			t.Fatalf("empty NameID must not trigger MISSING_TRANSLATION because ListSkills(id) falls back to EN, got %+v", f)
		}
	}
}

func TestDynamicTracksAndAcademyServiceParityAndTrainingIssuesAttached(t *testing.T) {
	in := baseValidInputs()
	// Add a 7th track dynamically.
	in.Curricula.Curricula = append(in.Curricula.Curricula, ManifestTrack{
		Code:         "OLYMPIAD_BETA",
		Translations: map[string]string{"en": "Olympiad Beta", "id": "Olimpiade Beta"},
		Description:  map[string]string{"en": "Beta track", "id": "Jalur beta"},
	})
	in.Curricula.Skills[0].Curricula = append(in.Curricula.Skills[0].Curricula, "OLYMPIAD_BETA")
	in.TrainingTracks["OLYMPIAD_BETA"] = 0                         // drift!
	in.TrainingSkills[0].Curricula = []string{"KURIKULUM_MERDEKA"} // missing SINGAPORE_MOE & OLYMPIAD_BETA

	// Supply live academy.Service with a title mismatch.
	in.AcademyServiceTopics = []AcademyServiceTopic{
		{Code: "g1-n10", Grade: 1, AgeBand: "6-8", TitleEN: "Wrong Title", TitleID: "Bilangan", TotalScrolls: 1, LessonCodes: []string{"g1-n10-l1"}},
	}
	in.AcademyServiceLessons = []AcademyServiceLesson{
		{
			Code: "g1-n10-l1", TopicCode: "g1-n10", AgeBand: "6-8", SkillCode: "num-count-objects-10",
			TitleEN: "Count to 10", TitleID: "Hitung sampai 10",
			StoryVideoTitleEN: "Star Count Story", StoryVideoTitleID: "Cerita Hitung Bintang",
			ConceptVideoTitleEN: "Point and Count", ConceptVideoTitleID: "Tunjuk dan Hitung",
			SelfCheck: []AcademySelfCheck{{Key: "sc1", EN: "I can count to 10.", ID: "Saya bisa menghitung sampai 10."}},
		},
	}

	report := RunAudit(in)
	if !hasStr(report.Tracks, "OLYMPIAD_BETA") {
		t.Fatalf("expected dynamically discovered 7th track OLYMPIAD_BETA, got %v", report.Tracks)
	}
	md := RenderMarkdown(report)
	if !strings.Contains(md, "OLYMPIAD_BETA") {
		t.Fatalf("expected markdown report to render 7th track OLYMPIAD_BETA")
	}
	if !report.AcademyParity.Checked || report.AcademyParity.DriftCount != 1 {
		t.Fatalf("expected academy service parity drift=1, got %+v", report.AcademyParity)
	}
	if !hasStr(report.Skills[0].Issues, string(FindingMismatchedKey)) {
		t.Fatalf("expected training drift attached to SkillAuditRow.Issues, got %+v", report.Skills[0].Issues)
	}
}

func TestNonFrozenBaselineReportsDiffsWithoutErrors(t *testing.T) {
	in := baseValidInputs()
	in.Baseline = ReferenceBaseline107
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

func TestParseMovieLessonsRequiresEntryFiles(t *testing.T) {
	dir := t.TempDir()
	for _, code := range []string{"g1-wn-l1", "g2-bm-l1"} {
		path := filepath.Join(dir, code)
		if err := os.Mkdir(path, 0o755); err != nil {
			t.Fatal(err)
		}
		if _, err := ParseMovieLessons(dir); err == nil {
			t.Fatal("accepted missing index.ts")
		}
		if err := os.WriteFile(filepath.Join(path, "index.ts"), nil, 0o644); err != nil {
			t.Fatal(err)
		}
	}
	movies, err := ParseMovieLessons(dir)
	if err != nil || !movies["g1-wn-l1"] || !movies["g2-bm-l1"] || len(movies) != 2 {
		t.Fatalf("unexpected movies map: %v err=%v", movies, err)
	}
}

func TestParseWalkthroughCoverageStopsAtClosingBrace(t *testing.T) {
	dir := t.TempDir()
	wtPath := filepath.Join(dir, "conceptWalkthroughs.ts")
	wtSrc := `export const CONCEPT_WALKTHROUGHS: Record<string, any> = {
  "g1-wn-l1": {
    problem: { en: "Hello {world}", id: "Halo {dunia}" },
    steps: [{ title: { en: "S1", id: "L1" } }],
  },
  "g6-sm-l1": {
    problem: { en: "", id: "" },
  },
};

const SPOKEN_SYMBOLS = {
  "+": { en: "plus", id: "tambah" },
  "=": { en: "equals", id: "sama dengan" },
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
	if wts["g6-sm-l1"].ENCount != 0 || wts["g6-sm-l1"].IDCount != 0 || wts["g6-sm-l1"].HasEN || wts["g6-sm-l1"].HasID {
		t.Fatalf("trailing SPOKEN_SYMBOLS leaked into last walkthrough: %+v", wts["g6-sm-l1"])
	}
}

func TestRepoCatalogReproducesBaseline107AndSurfacesExactKnownDefects(t *testing.T) {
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
	if report.Summary.DistinctSkills == ReferenceBaseline107.DistinctSkills {
		wantID := ReferenceBaseline107.IndonesianByGrade
		if report.Baseline.ActualIndonesian != wantID && report.Baseline.MatchesReference107 {
			t.Fatalf("MatchesReference107=true with Indonesian counts %v != %v", report.Baseline.ActualIndonesian, wantID)
		}
	}

	// Primary + variant + orphan templates must account for every unique template in mathengine.Registry().
	if report.Summary.PrimaryTemplates+report.Summary.VariantTemplates+report.Summary.OrphanTemplates != report.Summary.UniqueTemplates {
		t.Fatalf("primary(%d)+variant(%d)+orphan(%d) != unique(%d)",
			report.Summary.PrimaryTemplates, report.Summary.VariantTemplates, report.Summary.OrphanTemplates, report.Summary.UniqueTemplates)
	}

	// Live academy.Service must match manifest cleanly (post-#133 generated catalog).
	if !report.AcademyParity.Checked || report.AcademyParity.DriftCount != 0 {
		t.Errorf("expected live academy.Service parity with 0 drift, got %+v", report.AcademyParity)
	}

	// Verify real g6-sm-l1 walkthrough count does NOT include SPOKEN_SYMBOLS
	// (10 pairs: 9 text fields plus the localized equation pair).
	if wt, ok := inputs.Walkthroughs["g6-sm-l1"]; ok {
		if wt.ENCount != 10 || wt.IDCount != 10 {
			t.Errorf("expected g6-sm-l1 EN=10 ID=10 (excluding SPOKEN_SYMBOLS), got %+v", wt)
		}
	}

	// Known HOTS routing defects (asserted only while manifest HeuristicCode remains empty).
	knownHOTSBugs := map[string]bool{}
	for _, sk := range inputs.Curricula.Skills {
		if (sk.Code == "wp-sum-difference" || sk.Code == "pct-original-price") && sk.HeuristicCode == "" {
			knownHOTSBugs[sk.Code] = true
		}
	}
	for code := range knownHOTSBugs {
		if !hasFinding(report, FindingHOTSRoutingMismatch, code) {
			t.Errorf("expected known HOTS routing mismatch to be surfaced for %q", code)
		}
	}

	// Fail on any unexpected structural, HOTS, or non-membership training findings.
	for _, f := range report.Findings {
		switch f.Code {
		case FindingWrongGrade, FindingMissingTranslation, FindingDuplicateMembership, FindingMissingExplanation, FindingMissingMapping:
			t.Errorf("unexpected structural finding: %+v", f)
		case FindingHOTSRoutingMismatch:
			if !knownHOTSBugs[f.Subject] {
				t.Errorf("unexpected HOTS_ROUTING_MISMATCH: %+v", f)
			}
		case FindingMismatchedKey:
			t.Errorf("unexpected MISMATCHED_KEY finding: %+v", f)
		}
	}

	// Confirm deterministic Markdown output and honest non-approval & placeholder wording.
	md1 := RenderMarkdown(report)
	md2 := RenderMarkdown(report)
	if md1 != md2 {
		t.Fatalf("RenderMarkdown is not deterministic")
	}
	for _, want := range []string{"PENDING_HUMAN_REVIEW", "placeholder", "#115"} {
		if !strings.Contains(md1, want) {
			t.Fatalf("expected markdown report to include %q", want)
		}
	}
}
