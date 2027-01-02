package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"

	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/academy"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/training"
)

// TrackOrder defines the canonical display order for PlanetLogi's 6 core curriculum tracks.
// Any additional tracks discovered in the manifest or training.Service are appended dynamically.
var TrackOrder = []string{
	"KURIKULUM_MERDEKA",
	"SINGAPORE_MOE",
	"CAMBRIDGE_0096",
	"CHALLENGING_MATHS",
	"HOTS_WHEEL",
	"EXPLORER_SERIES",
}

// ReferenceBaseline107 captures the PR #107 snapshot counts for comparison only.
// Newer revisions MUST report differences instead of freezing these numbers.
var ReferenceBaseline107 = BaselineSpec{
	Label:          "PR #107 reference snapshot",
	DistinctSkills: 172,
	IndonesianByGrade: [6]int{
		20, 24, 20, 21, 17, 18,
	},
}

// BaselineSpec defines reference counts to compare against without freezing evolution.
type BaselineSpec struct {
	Label             string `json:"label"`
	DistinctSkills    int    `json:"distinctSkills"`
	IndonesianByGrade [6]int `json:"indonesianByGrade"`
}

// CurriculaManifest mirrors content/curricula/g1-g6-curricula.json.
type CurriculaManifest struct {
	Version       string             `json:"version"`
	Curricula     []ManifestTrack    `json:"curricula"`
	HOTSQuadrants []ManifestQuadrant `json:"hotsQuadrants"`
	Topics        []ManifestTopic    `json:"topics"`
	Skills        []ManifestSkill    `json:"skills"`
}

type ManifestTrack struct {
	Code         string            `json:"code"`
	Description  map[string]string `json:"description"`
	Translations map[string]string `json:"translations"`
}

type ManifestQuadrant struct {
	Code         string              `json:"code"`
	Translations map[string]string   `json:"translations"`
	Heuristics   []ManifestHeuristic `json:"heuristics"`
}

type ManifestHeuristic struct {
	Code         string            `json:"code"`
	Translations map[string]string `json:"translations"`
}

type ManifestTopic struct {
	Code         string            `json:"code"`
	Grade        int               `json:"grade"`
	Order        int               `json:"order"`
	Translations map[string]string `json:"translations"`
}

type ManifestSkill struct {
	Code           string            `json:"code"`
	Grade          int               `json:"grade"`
	TopicCode      string            `json:"topicCode"`
	Curricula      []string          `json:"curricula"`
	Category       string            `json:"category"`
	Difficulty     int               `json:"difficulty"`
	HeuristicCode  string            `json:"heuristicCode,omitempty"`
	AgeBand        string            `json:"ageBand,omitempty"`
	NationalAvgPct int               `json:"nationalAvgPct"`
	TemplateCode   string            `json:"templateCode"`
	Translations   map[string]string `json:"translations"`
}

// AcademyManifest mirrors content/academy/g1-g6-lessons.json.
type AcademyManifest struct {
	Version string         `json:"version"`
	Topics  []AcademyTopic `json:"topics"`
}

type AcademyTopic struct {
	Code         string            `json:"code"`
	Grade        int               `json:"grade"`
	AgeBand      string            `json:"ageBand"`
	TotalScrolls int               `json:"totalScrolls"`
	Translations map[string]string `json:"translations"`
	Lessons      []AcademyLesson   `json:"lessons"`
}

type AcademyLesson struct {
	Code         string             `json:"code"`
	AgeBand      string             `json:"ageBand"`
	TemplateCode string             `json:"templateCode"`
	SkillCode    string             `json:"skillCode"`
	Translations map[string]string  `json:"translations"`
	StoryVideo   map[string]string  `json:"storyVideo"`
	ConceptVideo map[string]string  `json:"conceptVideo"`
	SelfCheck    []AcademySelfCheck `json:"selfCheck"`
}

type AcademySelfCheck struct {
	Key string `json:"key"`
	EN  string `json:"en"`
	ID  string `json:"id"`
}

// AcademyMediaManifest mirrors apps/api/internal/modules/academy/media.json
// using the exact plural JSON keys read by academy/service.go (lessonMedia).
type AcademyMediaManifest struct {
	Lessons map[string]AcademyLessonMedia `json:"lessons"`
}

type AcademyLessonMedia struct {
	StoryVideoURLs     map[string]string `json:"storyVideoUrls"`
	ConceptVideoURLs   map[string]string `json:"conceptVideoUrls"`
	StoryCaptionURLs   map[string]string `json:"storyCaptionUrls"`
	ConceptCaptionURLs map[string]string `json:"conceptCaptionUrls"`
	StoryYouTubeIDs    map[string]string `json:"storyYoutubeIds"`
	ConceptYouTubeIDs  map[string]string `json:"conceptYoutubeIds"`
}

// AcademyServiceTopic captures live academy.Service topic metadata for parity checking.
type AcademyServiceTopic struct {
	Code         string   `json:"code"`
	Grade        int      `json:"grade"`
	AgeBand      string   `json:"ageBand"`
	TitleEN      string   `json:"titleEn"`
	TitleID      string   `json:"titleId"`
	TotalScrolls int      `json:"totalScrolls"`
	LessonCodes  []string `json:"lessonCodes"`
}

// AcademyServiceLesson captures live academy.Service lesson metadata for parity checking.
type AcademyServiceLesson struct {
	Code                string             `json:"code"`
	TopicCode           string             `json:"topicCode"`
	AgeBand             string             `json:"ageBand"`
	SkillCode           string             `json:"skillCode"`
	TitleEN             string             `json:"titleEn"`
	TitleID             string             `json:"titleId"`
	StoryVideoTitleEN   string             `json:"storyVideoTitleEn"`
	StoryVideoTitleID   string             `json:"storyVideoTitleId"`
	ConceptVideoTitleEN string             `json:"conceptVideoTitleEn"`
	ConceptVideoTitleID string             `json:"conceptVideoTitleId"`
	SelfCheck           []AcademySelfCheck `json:"selfCheck"`
}

// WalkthroughCoverage captures parsed bilingual walkthrough metadata per lesson.
type WalkthroughCoverage struct {
	LessonCode      string `json:"lessonCode"`
	ENCount         int    `json:"enCount"`
	IDCount         int    `json:"idCount"`
	HasEN           bool   `json:"hasEn"`
	HasID           bool   `json:"hasId"`
	IncompletePairs int    `json:"incompletePairs,omitempty"`
}

// TemplateInfo is a serializable projection of mathengine.TemplateMeta plus runtime check data.
type TemplateInfo struct {
	Code                 string   `json:"code"`
	Grade                int      `json:"grade"`
	SkillCode            string   `json:"skillCode"`
	TopicCode            string   `json:"topicCode"`
	Curricula            []string `json:"curricula"`
	Category             string   `json:"category"`
	HeuristicCode        string   `json:"heuristicCode,omitempty"`
	AgeBand              string   `json:"ageBand,omitempty"`
	RuntimeHeuristicCode string   `json:"runtimeHeuristicCode,omitempty"`
	SkillNameEN          string   `json:"skillNameEn"`
	SkillNameID          string   `json:"skillNameId"`
}

// TrainingSkillInfo captures live training.Service skill catalog data for parity auditing.
type TrainingSkillInfo struct {
	Code          string   `json:"code"`
	Grade         int      `json:"grade"`
	TopicCode     string   `json:"topicCode"`
	Curricula     []string `json:"curricula"`
	Category      string   `json:"category"`
	HeuristicCode string   `json:"heuristicCode,omitempty"`
	AgeBand       string   `json:"ageBand,omitempty"`
	TemplateCode  string   `json:"templateCode"`
	NameEN        string   `json:"nameEn"`
	NameID        string   `json:"nameId"`
}

// HOTSWheelSkill captures live training.Service.GetHOTSWheel membership.
type HOTSWheelSkill struct {
	QuadrantCode  string `json:"quadrantCode"`
	HeuristicCode string `json:"heuristicCode"`
	SkillCode     string `json:"skillCode"`
	Grade         int    `json:"grade"`
	AgeBand       string `json:"ageBand"`
}

// AuditInputs bundles all read-only catalog inputs for deterministic testing.
type AuditInputs struct {
	Curricula             CurriculaManifest
	Academy               AcademyManifest
	AcademyServiceTopics  []AcademyServiceTopic
	AcademyServiceLessons []AcademyServiceLesson
	Media                 AcademyMediaManifest
	MovieLessons          map[string]bool
	AudioByLesson         map[string]map[string]bool // lessonCode -> locale -> has mp3 files
	Walkthroughs          map[string]WalkthroughCoverage
	Templates             []TemplateInfo
	TrainingSkills        []TrainingSkillInfo
	TrainingTracks        map[string]int // trackCode -> count from training.Service.ListCurricula
	HOTSWheelSkills       []HOTSWheelSkill
	HOTSWheelChecked      bool                          // true when live training.GetHOTSWheel() was loaded, even if it returned zero skills
	LessonForSkill        func(skillCode string) string // optional live academy.LessonCodeForSkill check
	Baseline              BaselineSpec
}

// Severity classifies audit findings.
type Severity string

const (
	SeverityError   Severity = "ERROR"
	SeverityWarning Severity = "WARNING"
	SeverityInfo    Severity = "INFO"
)

// FindingCode identifies a specific audit check category.
type FindingCode string

const (
	FindingWrongGrade          FindingCode = "WRONG_GRADE"
	FindingMissingTranslation  FindingCode = "MISSING_TRANSLATION"
	FindingDuplicateMembership FindingCode = "DUPLICATE_MEMBERSHIP"
	FindingMissingExplanation  FindingCode = "MISSING_EXPLANATION"
	FindingMissingMapping      FindingCode = "MISSING_MAPPING"
	FindingMismatchedKey       FindingCode = "MISMATCHED_KEY"
	FindingHOTSRoutingMismatch FindingCode = "HOTS_ROUTING_MISMATCH"
	FindingPlaceholderOnly     FindingCode = "PLACEHOLDER_ONLY_LESSONS"
	FindingBaselineDiff        FindingCode = "BASELINE_DIFF"
)

type Finding struct {
	Severity Severity    `json:"severity"`
	Code     FindingCode `json:"code"`
	Scope    string      `json:"scope"`
	Grade    int         `json:"grade,omitempty"`
	Track    string      `json:"track,omitempty"`
	Subject  string      `json:"subject"`
	Message  string      `json:"message"`
}

type BaselineComparison struct {
	Label                string `json:"label"`
	ExpectedDistinct     int    `json:"expectedDistinct"`
	ActualDistinct       int    `json:"actualDistinct"`
	DistinctDelta        int    `json:"distinctDelta"`
	ExpectedIndonesian   [6]int `json:"expectedIndonesian"`
	ActualIndonesian     [6]int `json:"actualIndonesian"`
	IndonesianDeltas     [6]int `json:"indonesianDeltas"`
	MatchesReference107  bool   `json:"matchesReference107"`
	NonFrozenPolicyNotes string `json:"nonFrozenPolicyNotes"`
}

type GradeTrackRow struct {
	Grade               int            `json:"grade"`
	DistinctSkills      int            `json:"distinctSkills"`
	TotalMemberships    int            `json:"totalMemberships"`
	TrackCounts         map[string]int `json:"trackCounts"`
	PrimaryTemplates    int            `json:"primaryTemplates"`
	VariantTemplates    int            `json:"variantTemplates"`
	AcademyLessons      int            `json:"academyLessons"`
	WithMovieEN         int            `json:"withMovieEn"`
	WithMovieID         int            `json:"withMovieId"`
	WithMediaClipEN     int            `json:"withMediaClipEn"`
	WithMediaClipID     int            `json:"withMediaClipId"`
	WithWalkthroughEN   int            `json:"withWalkthroughEn"`
	WithWalkthroughID   int            `json:"withWalkthroughId"`
	PlaceholderOnlyEN   int            `json:"placeholderOnlyEn"`
	PlaceholderOnlyID   int            `json:"placeholderOnlyId"`
	MissingMetadataEN   int            `json:"missingMetadataEn"`
	MissingMetadataID   int            `json:"missingMetadataId"`
	MissingLessonSkills int            `json:"missingLessonSkills"`
}

type TrackParityRow struct {
	Track         string `json:"track"`
	ManifestCount int    `json:"manifestCount"`
	TrainingCount int    `json:"trainingCount"`
	Delta         int    `json:"delta"`
}

// TeachingStatus describes per-stage and overall playable teaching asset availability.
// NOTE: video title strings and self-check items are metadata only; SpaceAcademyPage.tsx
// renders static video placeholders when no movie, clip, or walkthrough exists, and
// DoAndLearn[].WorkedSolution is nil until after a student solves each drill.
// Pre-practice worked-example fallback is tracked in open issue #115.
type TeachingStatus struct {
	ModeEN              string `json:"modeEn"` // movie | media_clip | story_clip_only | concept_clip_only | walkthrough_only | placeholder_only | missing_lesson
	ModeID              string `json:"modeId"`
	StoryModeEN         string `json:"storyModeEn"` // clip | movie | placeholder | missing_lesson
	StoryModeID         string `json:"storyModeId"`
	ConceptModeEN       string `json:"conceptModeEn"` // clip | movie | walkthrough | placeholder | missing_lesson
	ConceptModeID       string `json:"conceptModeId"`
	HasStoryClipEN      bool   `json:"hasStoryClipEn"`
	HasStoryClipID      bool   `json:"hasStoryClipId"`
	HasConceptClipEN    bool   `json:"hasConceptClipEn"`
	HasConceptClipID    bool   `json:"hasConceptClipId"`
	HasStoryMovie       bool   `json:"hasStoryMovie"`
	HasWalkthrough      bool   `json:"hasWalkthrough"`
	HasRecordedEN       bool   `json:"hasRecordedAudioEn"`
	HasRecordedID       bool   `json:"hasRecordedAudioId"`
	HasPlayableAssetEN  bool   `json:"hasPlayableAssetEn"`
	HasPlayableAssetID  bool   `json:"hasPlayableAssetId"`
	HasMetadataTitlesEN bool   `json:"hasMetadataTitlesEn"`
	HasMetadataTitlesID bool   `json:"hasMetadataTitlesId"`
}

type SkillAuditRow struct {
	Code             string         `json:"code"`
	Grade            int            `json:"grade"`
	TopicCode        string         `json:"topicCode"`
	Curricula        []string       `json:"curricula"`
	Category         string         `json:"category"`
	HeuristicCode    string         `json:"heuristicCode,omitempty"`
	AgeBand          string         `json:"ageBand,omitempty"`
	PrimaryTemplate  string         `json:"primaryTemplate"`
	VariantTemplates []string       `json:"variantTemplates,omitempty"`
	LessonCode       string         `json:"lessonCode,omitempty"`
	Teaching         TeachingStatus `json:"teaching"`
	NameEN           string         `json:"nameEn"`
	NameID           string         `json:"nameId"`
	Issues           []string       `json:"issues,omitempty"`
}

type HOTSAuditSummary struct {
	QuadrantsCount      int                       `json:"quadrantsCount"`
	HeuristicsCount     int                       `json:"heuristicsCount"`
	TrackMemberSkills   int                       `json:"trackMemberSkills"`
	ManifestWithHeur    int                       `json:"manifestWithHeuristic"`
	WheelRenderedSkills int                       `json:"wheelRenderedSkills"`
	ByHeuristicAndBand  map[string]map[string]int `json:"byHeuristicAndBand"`
	Mismatches          []Finding                 `json:"mismatches"`
}

type TeachingSummary struct {
	TotalLessons          int `json:"totalLessons"`
	StoryClipEN           int `json:"storyClipEn"`
	StoryClipID           int `json:"storyClipId"`
	ConceptClipEN         int `json:"conceptClipEn"`
	ConceptClipID         int `json:"conceptClipId"`
	BothClipsEN           int `json:"bothClipsEn"`
	BothClipsID           int `json:"bothClipsId"`
	StoryMoviesEN         int `json:"storyMoviesEn"`
	StoryMoviesID         int `json:"storyMoviesId"`
	RecordedAudioEN       int `json:"recordedAudioEn"`
	RecordedAudioID       int `json:"recordedAudioId"`
	WalkthroughsEN        int `json:"walkthroughsEn"`
	WalkthroughsID        int `json:"walkthroughsId"`
	Stage1PlaceholderEN   int `json:"stage1PlaceholderEn"`
	Stage1PlaceholderID   int `json:"stage1PlaceholderId"`
	PlaceholderOnlyEN     int `json:"placeholderOnlyEn"`
	PlaceholderOnlyID     int `json:"placeholderOnlyId"`
	MissingMetadataEN     int `json:"missingMetadataEn"`
	MissingMetadataID     int `json:"missingMetadataId"`
	MissingLessonSkills   int `json:"missingLessonSkills"`
	LessonsNoPlayableBoth int `json:"lessonsNoPlayableAsset"`
}

type AcademyServiceParity struct {
	Checked         bool `json:"checked"`
	ManifestTopics  int  `json:"manifestTopics"`
	ServiceTopics   int  `json:"serviceTopics"`
	ManifestLessons int  `json:"manifestLessons"`
	ServiceLessons  int  `json:"serviceLessons"`
	DriftCount      int  `json:"driftCount"`
}

type AuditSummary struct {
	DistinctSkills      int    `json:"distinctSkills"`
	TotalMemberships    int    `json:"totalMemberships"`
	UniqueTemplates     int    `json:"uniqueTemplates"`
	PrimaryTemplates    int    `json:"primaryTemplates"`
	VariantTemplates    int    `json:"variantTemplates"`
	OrphanTemplates     int    `json:"orphanTemplates"`
	AcademyTopics       int    `json:"academyTopics"`
	AcademyLessons      int    `json:"academyLessons"`
	ErrorCount          int    `json:"errorCount"`
	WarningCount        int    `json:"warningCount"`
	InfoCount           int    `json:"infoCount"`
	HumanApprovalStatus string `json:"humanApprovalStatus"`
}

type AuditReport struct {
	Baseline      BaselineComparison   `json:"baseline"`
	Summary       AuditSummary         `json:"summary"`
	Tracks        []string             `json:"tracks"`
	GradeMatrix   []GradeTrackRow      `json:"gradeMatrix"`
	TrackParity   []TrackParityRow     `json:"trackParity"`
	AcademyParity AcademyServiceParity `json:"academyServiceParity"`
	Teaching      TeachingSummary      `json:"teaching"`
	HOTS          HOTSAuditSummary     `json:"hots"`
	Variants      []VariantMapping     `json:"variants"`
	Findings      []Finding            `json:"findings"`
	Skills        []SkillAuditRow      `json:"skills"`
}

type VariantMapping struct {
	SkillCode       string   `json:"skillCode"`
	Grade           int      `json:"grade"`
	PrimaryTemplate string   `json:"primaryTemplate"`
	Variants        []string `json:"variants"`
}

// LoadRepoInputs reads all manifests/TS/audio from repoRoot and live Go catalogs from the compiled module.
// IMPORTANT: if repoRoot points to a different checkout than the compiled Go module, compiled services
// (mathengine, training, academy) will NOT reflect repoRoot's Go source.
func LoadRepoInputs(repoRoot string) (AuditInputs, error) {
	var in AuditInputs
	in.Baseline = ReferenceBaseline107

	if err := readJSONFile(filepath.Join(repoRoot, "content", "curricula", "g1-g6-curricula.json"), &in.Curricula); err != nil {
		return in, fmt.Errorf("load curricula manifest: %w", err)
	}
	if err := readJSONFile(filepath.Join(repoRoot, "content", "academy", "g1-g6-lessons.json"), &in.Academy); err != nil {
		return in, fmt.Errorf("load academy manifest: %w", err)
	}
	if err := readJSONFile(filepath.Join(repoRoot, "apps", "api", "internal", "modules", "academy", "media.json"), &in.Media); err != nil {
		return in, fmt.Errorf("load academy media.json: %w", err)
	}

	movieDir := filepath.Join(repoRoot, "apps", "web", "src", "routes", "$locale", "academy", "movie", "lessons")
	movies, err := ParseMovieLessons(movieDir)
	if err != nil {
		return in, fmt.Errorf("scan movie lessons: %w", err)
	}
	in.MovieLessons = movies

	wtFile := filepath.Join(repoRoot, "apps", "web", "src", "routes", "$locale", "academy", "conceptWalkthroughs.ts")
	wts, err := ParseWalkthroughCoverage(wtFile)
	if err != nil {
		return in, fmt.Errorf("parse conceptWalkthroughs.ts: %w", err)
	}
	in.Walkthroughs = wts

	audioRoot := filepath.Join(repoRoot, "apps", "web", "public", "audio", "movies")
	audioByLesson, err := scanRecordedAudio(audioRoot)
	if err != nil {
		return in, fmt.Errorf("scan recorded audio: %w", err)
	}
	in.AudioByLesson = audioByLesson

	// Load mathengine templates and inspect runtime Generate() heuristic metadata.
	reg := mathengine.Registry()
	in.Templates = make([]TemplateInfo, 0, len(reg))
	for _, tmpl := range reg {
		prob, ok := mathengine.GenerateByCode(tmpl.Code, 1, "en")
		runtimeHeur := ""
		if ok {
			runtimeHeur = prob.Question.HeuristicCode
		}
		in.Templates = append(in.Templates, TemplateInfo{
			Code:                 tmpl.Code,
			Grade:                tmpl.Grade,
			SkillCode:            tmpl.SkillCode,
			TopicCode:            tmpl.TopicCode,
			Curricula:            append([]string(nil), tmpl.Curricula...),
			Category:             tmpl.Category,
			HeuristicCode:        tmpl.HeuristicCode,
			AgeBand:              tmpl.AgeBand,
			RuntimeHeuristicCode: runtimeHeur,
			SkillNameEN:          tmpl.SkillName.EN,
			SkillNameID:          tmpl.SkillName.ID,
		})
	}

	// Load live training.Service catalog (exported public API only).
	trnSvc := training.NewService(nil)
	in.TrainingTracks = make(map[string]int)
	for _, c := range trnSvc.ListCurricula("en") {
		in.TrainingTracks[c.Code] = c.SkillCount
	}
	skillsEN, err := trnSvc.ListSkills("audit", "ALL", 0, "en")
	if err != nil {
		return in, fmt.Errorf("training.ListSkills(en): %w", err)
	}
	skillsID, err := trnSvc.ListSkills("audit", "ALL", 0, "id")
	if err != nil {
		return in, fmt.Errorf("training.ListSkills(id): %w", err)
	}
	idNameByCode := make(map[string]string, len(skillsID))
	for _, sk := range skillsID {
		idNameByCode[sk.Code] = sk.Name
	}
	in.TrainingSkills = make([]TrainingSkillInfo, 0, len(skillsEN))
	for _, sk := range skillsEN {
		in.TrainingSkills = append(in.TrainingSkills, TrainingSkillInfo{
			Code:          sk.Code,
			Grade:         sk.Grade,
			TopicCode:     sk.TopicCode,
			Curricula:     append([]string(nil), sk.Curricula...),
			Category:      sk.Category,
			HeuristicCode: sk.HeuristicCode,
			AgeBand:       sk.AgeBand,
			TemplateCode:  sk.TemplateCode,
			NameEN:        sk.Name,
			NameID:        idNameByCode[sk.Code],
		})
	}

	wheel, err := trnSvc.GetHOTSWheel("audit", "ALL", "en")
	if err != nil {
		return in, fmt.Errorf("training.GetHOTSWheel: %w", err)
	}
	in.HOTSWheelChecked = true
	for _, q := range wheel {
		for _, h := range q.Heuristics {
			for _, sk := range h.Skills {
				in.HOTSWheelSkills = append(in.HOTSWheelSkills, HOTSWheelSkill{
					QuadrantCode:  q.Code,
					HeuristicCode: h.Code,
					SkillCode:     sk.Code,
					Grade:         sk.Grade,
					AgeBand:       sk.AgeBand,
				})
			}
		}
	}

	// Load live academy.Service topics and lesson details in EN and ID for manifest parity auditing.
	ctx := context.Background()
	acSvc := academy.NewService(nil)
	topicsEN, err := acSvc.ListTopics(ctx, "audit", 0, "en")
	if err != nil {
		return in, fmt.Errorf("academy.ListTopics(en): %w", err)
	}
	topicsID, err := acSvc.ListTopics(ctx, "audit", 0, "id")
	if err != nil {
		return in, fmt.Errorf("academy.ListTopics(id): %w", err)
	}
	topicTitleID := make(map[string]string, len(topicsID))
	for _, tp := range topicsID {
		topicTitleID[tp.Code] = tp.Title
	}
	for _, tp := range topicsEN {
		lessonCodes := make([]string, 0, len(tp.Lessons))
		for _, ls := range tp.Lessons {
			lessonCodes = append(lessonCodes, ls.Code)
			detEN, err := acSvc.GetLesson(ctx, "audit", ls.Code, "en")
			if err != nil {
				return in, fmt.Errorf("academy.GetLesson(%s, en): %w", ls.Code, err)
			}
			detID, err := acSvc.GetLesson(ctx, "audit", ls.Code, "id")
			if err != nil {
				return in, fmt.Errorf("academy.GetLesson(%s, id): %w", ls.Code, err)
			}
			scIDByKey := make(map[string]string, len(detID.SelfCheck))
			for _, sc := range detID.SelfCheck {
				scIDByKey[sc.Key] = sc.Label
			}
			selfChecks := make([]AcademySelfCheck, 0, len(detEN.SelfCheck))
			for _, sc := range detEN.SelfCheck {
				selfChecks = append(selfChecks, AcademySelfCheck{
					Key: sc.Key,
					EN:  sc.Label,
					ID:  scIDByKey[sc.Key],
				})
			}
			in.AcademyServiceLessons = append(in.AcademyServiceLessons, AcademyServiceLesson{
				Code:                detEN.Code,
				TopicCode:           detEN.TopicCode,
				AgeBand:             detEN.AgeBand,
				SkillCode:           detEN.SkillCode,
				TitleEN:             detEN.Title,
				TitleID:             detID.Title,
				StoryVideoTitleEN:   detEN.StoryVideoTitle,
				StoryVideoTitleID:   detID.StoryVideoTitle,
				ConceptVideoTitleEN: detEN.ConceptVideoTitle,
				ConceptVideoTitleID: detID.ConceptVideoTitle,
				SelfCheck:           selfChecks,
			})
		}
		in.AcademyServiceTopics = append(in.AcademyServiceTopics, AcademyServiceTopic{
			Code:         tp.Code,
			Grade:        tp.Grade,
			AgeBand:      tp.AgeBand,
			TitleEN:      tp.Title,
			TitleID:      topicTitleID[tp.Code],
			TotalScrolls: tp.TotalScrolls,
			LessonCodes:  lessonCodes,
		})
	}

	in.LessonForSkill = academy.LessonCodeForSkill
	return in, nil
}

func readJSONFile(path string, target any) error {
	raw, err := os.ReadFile(path)
	if err != nil {
		return err
	}
	return json.Unmarshal(raw, target)
}

// ParseMovieLessons mirrors the web player's lessons/*/index.ts glob.
func ParseMovieLessons(dir string) (map[string]bool, error) {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return nil, err
	}
	out := make(map[string]bool)
	for _, entry := range entries {
		if !entry.IsDir() || strings.HasPrefix(entry.Name(), ".") {
			continue
		}
		path := filepath.Join(dir, entry.Name(), "index.ts")
		info, err := os.Stat(path)
		if err != nil {
			return nil, err
		}
		if !info.Mode().IsRegular() {
			return nil, fmt.Errorf("invalid movie entry %s", path)
		}
		out[entry.Name()] = true
	}
	return out, nil
}

var wtDeclRE = regexp.MustCompile(`CONCEPT_WALKTHROUGHS\b[^=]*=\s*\{`)
var wtKeyRE = regexp.MustCompile(`(?m)^  "([a-z0-9-]+)": \{`)

// extractObjectLiteral slices from the opening '{' at openIdx through its matching closing '}',
// skipping braces inside strings and line/block comments.
func extractObjectLiteral(src string, openIdx int) (string, error) {
	depth := 0
	inStr := byte(0)
	inLineComment := false
	inBlockComment := false
	for i := openIdx; i < len(src); i++ {
		c := src[i]
		if inLineComment {
			if c == '\n' {
				inLineComment = false
			}
			continue
		}
		if inBlockComment {
			if c == '*' && i+1 < len(src) && src[i+1] == '/' {
				inBlockComment = false
				i++
			}
			continue
		}
		if inStr != 0 {
			if c == '\\' {
				i++
				continue
			}
			if c == inStr {
				inStr = 0
			}
			continue
		}
		if c == '/' && i+1 < len(src) {
			if src[i+1] == '/' {
				inLineComment = true
				i++
				continue
			}
			if src[i+1] == '*' {
				inBlockComment = true
				i++
				continue
			}
		}
		if c == '"' || c == '\'' || c == '`' {
			inStr = c
			continue
		}
		if c == '{' {
			depth++
		} else if c == '}' {
			depth--
			if depth == 0 {
				return src[openIdx : i+1], nil
			}
		}
	}
	return "", fmt.Errorf("unterminated object literal starting at byte %d", openIdx)
}

// ParseWalkthroughCoverage extracts lesson walkthrough codes and non-empty EN/ID counts
// scoped strictly to the CONCEPT_WALKTHROUGHS object literal.
func ParseWalkthroughCoverage(path string) (map[string]WalkthroughCoverage, error) {
	raw, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	text := string(raw)
	loc := wtDeclRE.FindStringIndex(text)
	if loc == nil {
		return nil, fmt.Errorf("CONCEPT_WALKTHROUGHS object literal not found in %s", path)
	}
	openIdx := strings.LastIndex(text[loc[0]:loc[1]], "{")
	if openIdx < 0 {
		return nil, fmt.Errorf("CONCEPT_WALKTHROUGHS opening brace not found in %s", path)
	}
	objText, err := extractObjectLiteral(text, loc[0]+openIdx)
	if err != nil {
		return nil, fmt.Errorf("parse CONCEPT_WALKTHROUGHS in %s: %w", path, err)
	}

	matches := wtKeyRE.FindAllStringSubmatchIndex(objText, -1)
	out := make(map[string]WalkthroughCoverage, len(matches))
	for i, idx := range matches {
		code := objText[idx[2]:idx[3]]
		start := idx[1]
		end := len(objText) - 1 // exclude outer closing '}'
		if i+1 < len(matches) {
			end = matches[i+1][0]
		}
		block := objText[start:end]
		enCount, idCount, incompletePairs := countLocalizedTextFieldPairs(block)
		out[code] = WalkthroughCoverage{
			LessonCode:      code,
			ENCount:         enCount,
			IDCount:         idCount,
			HasEN:           enCount > 0,
			HasID:           idCount > 0,
			IncompletePairs: incompletePairs,
		}
	}
	return out, nil
}

type jsTokenKind int

const (
	jsTokenPunct jsTokenKind = iota
	jsTokenIdent
	jsTokenString
)

type jsToken struct {
	kind jsTokenKind
	text string
}

// tokenizeJSObjectLiteral tokenizes an extracted TS object literal while skipping
// strings and comments, so brace matching and localized field pairing ignore braces inside text.
func tokenizeJSObjectLiteral(src string) []jsToken {
	var toks []jsToken
	for i := 0; i < len(src); {
		c := src[i]
		if c == ' ' || c == '\t' || c == '\n' || c == '\r' {
			i++
			continue
		}
		if c == '/' && i+1 < len(src) {
			if src[i+1] == '/' {
				i += 2
				for i < len(src) && src[i] != '\n' {
					i++
				}
				continue
			}
			if src[i+1] == '*' {
				i += 2
				for i+1 < len(src) && !(src[i] == '*' && src[i+1] == '/') {
					i++
				}
				if i+1 < len(src) {
					i += 2
				} else {
					i = len(src)
				}
				continue
			}
		}
		if c == '"' || c == '\'' || c == '`' {
			quote := c
			var b strings.Builder
			i++
			for i < len(src) {
				if src[i] == '\\' && i+1 < len(src) {
					b.WriteByte(src[i+1])
					i += 2
					continue
				}
				if src[i] == quote {
					i++
					break
				}
				b.WriteByte(src[i])
				i++
			}
			toks = append(toks, jsToken{kind: jsTokenString, text: b.String()})
			continue
		}
		if (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || c == '_' || c == '$' {
			start := i
			i++
			for i < len(src) {
				n := src[i]
				if (n >= 'a' && n <= 'z') || (n >= 'A' && n <= 'Z') || (n >= '0' && n <= '9') || n == '_' || n == '$' {
					i++
					continue
				}
				break
			}
			toks = append(toks, jsToken{kind: jsTokenIdent, text: src[start:i]})
			continue
		}
		toks = append(toks, jsToken{kind: jsTokenPunct, text: string(c)})
		i++
	}
	return toks
}

// countLocalizedTextFieldPairs pairs en/id fields within the same object literal so
// symmetric omissions (one pair missing EN, another missing ID) cannot cancel out.
func countLocalizedTextFieldPairs(block string) (enCount, idCount, incompletePairs int) {
	type objectFrame struct {
		skip, required bool
		sawEN, sawID   bool
		en, id         string
	}
	toks := tokenizeJSObjectLiteral(block)
	var stack []*objectFrame
	for i := 0; i < len(toks); i++ {
		t := toks[i]
		if t.kind == jsTokenPunct && t.text == "{" {
			propKey := ""
			if i >= 2 && toks[i-1].kind == jsTokenPunct && toks[i-1].text == ":" &&
				(toks[i-2].kind == jsTokenIdent || toks[i-2].kind == jsTokenString) {
				propKey = toks[i-2].text
			}
			// audioUrl is optional Partial<LocalizedText> with speech fallback, so a
			// single-locale audioUrl must not count as an incomplete mandatory text pair.
			skip := propKey == "audioUrl"
			required := propKey == "problem" || propKey == "title" || propKey == "caption" ||
				propKey == "firstLabel" || propKey == "secondLabel" ||
				propKey == "leftLabel" || propKey == "rightLabel"
			stack = append(stack, &objectFrame{skip: skip, required: required})
			continue
		}
		if t.kind == jsTokenPunct && t.text == "}" {
			if len(stack) == 0 {
				continue
			}
			f := stack[len(stack)-1]
			stack = stack[:len(stack)-1]
			if !f.skip && (f.required || f.sawEN || f.sawID) {
				enNonEmpty := strings.TrimSpace(f.en) != ""
				idNonEmpty := strings.TrimSpace(f.id) != ""
				if enNonEmpty {
					enCount++
				}
				if idNonEmpty {
					idCount++
				}
				if !enNonEmpty || !idNonEmpty {
					incompletePairs++
				}
			}
			continue
		}
		if (t.kind == jsTokenIdent || t.kind == jsTokenString) && (t.text == "en" || t.text == "id") &&
			i+2 < len(toks) && toks[i+1].kind == jsTokenPunct && toks[i+1].text == ":" {
			if len(stack) > 0 {
				f := stack[len(stack)-1]
				val := ""
				if toks[i+2].kind == jsTokenString || toks[i+2].kind == jsTokenIdent {
					val = toks[i+2].text
				}
				if t.text == "en" {
					f.sawEN = true
					f.en = val
				} else {
					f.sawID = true
					f.id = val
				}
			}
			i += 2
		}
	}
	return enCount, idCount, incompletePairs
}

func scanRecordedAudio(audioRoot string) (map[string]map[string]bool, error) {
	out := make(map[string]map[string]bool)
	entries, err := os.ReadDir(audioRoot)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return out, nil
		}
		return nil, fmt.Errorf("read audio root %q: %w", audioRoot, err)
	}
	for _, entry := range entries {
		if !entry.IsDir() {
			continue
		}
		lessonCode := entry.Name()
		for _, locale := range []string{"en", "id"} {
			locDir := filepath.Join(audioRoot, lessonCode, locale)
			files, err := os.ReadDir(locDir)
			if err != nil {
				if errors.Is(err, os.ErrNotExist) {
					continue
				}
				return nil, fmt.Errorf("read lesson audio directory %q: %w", locDir, err)
			}
			for _, f := range files {
				if !f.IsDir() && strings.HasSuffix(strings.ToLower(f.Name()), ".mp3") {
					if out[lessonCode] == nil {
						out[lessonCode] = make(map[string]bool)
					}
					out[lessonCode][locale] = true
					break
				}
			}
		}
	}
	return out, nil
}

func nonEmpty(m map[string]string, key string) bool {
	if m == nil {
		return false
	}
	return strings.TrimSpace(m[key]) != ""
}

func isValidGrade(g int) bool {
	return g >= 1 && g <= 6
}

func isValidAgeBand(b string) bool {
	return b == "6-9" || b == "8-11" || b == "10-13"
}

func contains(list []string, target string) bool {
	for _, s := range list {
		if s == target {
			return true
		}
	}
	return false
}

func discoverTracks(in AuditInputs) []string {
	seen := make(map[string]bool)
	out := make([]string, 0, len(TrackOrder))
	for _, t := range TrackOrder {
		seen[t] = true
		out = append(out, t)
	}
	var extras []string
	for _, tr := range in.Curricula.Curricula {
		if tr.Code != "" && !seen[tr.Code] {
			seen[tr.Code] = true
			extras = append(extras, tr.Code)
		}
	}
	for t := range in.TrainingTracks {
		if t != "" && !seen[t] {
			seen[t] = true
			extras = append(extras, t)
		}
	}
	for _, sk := range in.Curricula.Skills {
		for _, t := range sk.Curricula {
			if t != "" && !seen[t] {
				seen[t] = true
				extras = append(extras, t)
			}
		}
	}
	sort.Strings(extras)
	return append(out, extras...)
}

func appendUniqueStr(slice []string, val string) []string {
	for _, s := range slice {
		if s == val {
			return slice
		}
	}
	return append(slice, val)
}

// RunAudit executes all structural, mapping, HOTS, teaching-availability, parity, and baseline checks.
func RunAudit(in AuditInputs) AuditReport {
	var findings []Finding
	skillIssues := make(map[string][]string)

	recordFinding := func(sev Severity, code FindingCode, scope string, grade int, track, subject, skillKey, msg string) {
		findings = append(findings, Finding{
			Severity: sev,
			Code:     code,
			Scope:    scope,
			Grade:    grade,
			Track:    track,
			Subject:  subject,
			Message:  msg,
		})
		if skillKey != "" {
			skillIssues[skillKey] = appendUniqueStr(skillIssues[skillKey], string(code))
		} else if scope == "skill" || scope == "hots" || scope == "training" {
			skillIssues[subject] = appendUniqueStr(skillIssues[subject], string(code))
		}
	}
	addFinding := func(sev Severity, code FindingCode, scope string, grade int, track, subject, msg string) {
		recordFinding(sev, code, scope, grade, track, subject, "", msg)
	}

	tracks := discoverTracks(in)

	// 1. Validate tracks & duplicate track codes.
	validTracks := make(map[string]bool, len(in.Curricula.Curricula))
	for _, tr := range in.Curricula.Curricula {
		if validTracks[tr.Code] {
			addFinding(SeverityError, FindingDuplicateMembership, "track", 0, tr.Code, tr.Code,
				fmt.Sprintf("duplicate curriculum track code %q", tr.Code))
		}
		validTracks[tr.Code] = true
		if !nonEmpty(tr.Translations, "en") || !nonEmpty(tr.Translations, "id") {
			addFinding(SeverityError, FindingMissingTranslation, "track", 0, tr.Code, tr.Code,
				fmt.Sprintf("track %q is missing EN or ID name translation", tr.Code))
		}
		if !nonEmpty(tr.Description, "en") || !nonEmpty(tr.Description, "id") {
			addFinding(SeverityError, FindingMissingTranslation, "track", 0, tr.Code, tr.Code,
				fmt.Sprintf("track %q is missing EN or ID description translation", tr.Code))
		}
	}

	// 2. Validate HOTS quadrants & heuristics manifest.
	validHeuristics := make(map[string]string) // heuristicCode -> quadrantCode
	seenQuadrants := make(map[string]bool)
	for _, q := range in.Curricula.HOTSQuadrants {
		if seenQuadrants[q.Code] {
			addFinding(SeverityError, FindingDuplicateMembership, "hots", 0, "HOTS_WHEEL", q.Code,
				fmt.Sprintf("duplicate HOTS quadrant code %q", q.Code))
		}
		seenQuadrants[q.Code] = true
		if !nonEmpty(q.Translations, "en") || !nonEmpty(q.Translations, "id") {
			addFinding(SeverityError, FindingMissingTranslation, "hots", 0, "HOTS_WHEEL", q.Code,
				fmt.Sprintf("HOTS quadrant %q is missing EN or ID translation", q.Code))
		}
		for _, h := range q.Heuristics {
			if _, dup := validHeuristics[h.Code]; dup {
				addFinding(SeverityError, FindingDuplicateMembership, "hots", 0, "HOTS_WHEEL", h.Code,
					fmt.Sprintf("duplicate HOTS heuristic code %q", h.Code))
			}
			validHeuristics[h.Code] = q.Code
			if !nonEmpty(h.Translations, "en") || !nonEmpty(h.Translations, "id") {
				addFinding(SeverityError, FindingMissingTranslation, "hots", 0, "HOTS_WHEEL", h.Code,
					fmt.Sprintf("HOTS heuristic %q is missing EN or ID translation", h.Code))
			}
		}
	}

	// 3. Validate curriculum topics.
	validTopics := make(map[string]ManifestTopic, len(in.Curricula.Topics))
	for _, tp := range in.Curricula.Topics {
		if _, dup := validTopics[tp.Code]; dup {
			addFinding(SeverityError, FindingDuplicateMembership, "topic", tp.Grade, "", tp.Code,
				fmt.Sprintf("duplicate curriculum topic code %q", tp.Code))
		}
		validTopics[tp.Code] = tp
		if !isValidGrade(tp.Grade) {
			addFinding(SeverityError, FindingWrongGrade, "topic", tp.Grade, "", tp.Code,
				fmt.Sprintf("curriculum topic %q has invalid grade %d", tp.Code, tp.Grade))
		}
		if !nonEmpty(tp.Translations, "en") || !nonEmpty(tp.Translations, "id") {
			addFinding(SeverityError, FindingMissingTranslation, "topic", tp.Grade, "", tp.Code,
				fmt.Sprintf("curriculum topic %q is missing EN or ID translation", tp.Code))
		}
	}

	// 4. Index mathengine templates (detect duplicate codes).
	tmplByCode := make(map[string]TemplateInfo, len(in.Templates))
	tmplsBySkill := make(map[string][]TemplateInfo)
	var uniqueTemplateCodes []string
	for _, tmpl := range in.Templates {
		if _, dup := tmplByCode[tmpl.Code]; dup {
			addFinding(SeverityError, FindingDuplicateMembership, "template", tmpl.Grade, "", tmpl.Code,
				fmt.Sprintf("duplicate mathengine template code %q", tmpl.Code))
			continue
		}
		tmplByCode[tmpl.Code] = tmpl
		tmplsBySkill[tmpl.SkillCode] = append(tmplsBySkill[tmpl.SkillCode], tmpl)
		uniqueTemplateCodes = append(uniqueTemplateCodes, tmpl.Code)
	}
	sort.Strings(uniqueTemplateCodes)

	// 5. Index curricula skills (detect duplicates, wrong grades, missing translations, track dupes, shared primary templates).
	skillByCode := make(map[string]ManifestSkill, len(in.Curricula.Skills))
	distinctSkills := make([]ManifestSkill, 0, len(in.Curricula.Skills))
	primaryClaimedBy := make(map[string]string) // templateCode -> first skillCode
	for _, sk := range in.Curricula.Skills {
		if _, dup := skillByCode[sk.Code]; dup {
			addFinding(SeverityError, FindingDuplicateMembership, "skill", sk.Grade, "", sk.Code,
				fmt.Sprintf("duplicate skill code %q in curricula manifest", sk.Code))
			continue
		}
		skillByCode[sk.Code] = sk
		distinctSkills = append(distinctSkills, sk)

		if !isValidGrade(sk.Grade) {
			addFinding(SeverityError, FindingWrongGrade, "skill", sk.Grade, "", sk.Code,
				fmt.Sprintf("skill %q has invalid grade %d (expected 1..6)", sk.Code, sk.Grade))
		}
		if tp, ok := validTopics[sk.TopicCode]; !ok {
			addFinding(SeverityError, FindingMissingMapping, "skill", sk.Grade, "", sk.Code,
				fmt.Sprintf("skill %q references unknown topic %q", sk.Code, sk.TopicCode))
		} else if tp.Grade != sk.Grade {
			addFinding(SeverityError, FindingWrongGrade, "skill", sk.Grade, "", sk.Code,
				fmt.Sprintf("skill %q grade %d does not match topic %q grade %d", sk.Code, sk.Grade, tp.Code, tp.Grade))
		}
		if !nonEmpty(sk.Translations, "en") || !nonEmpty(sk.Translations, "id") {
			addFinding(SeverityError, FindingMissingTranslation, "skill", sk.Grade, "", sk.Code,
				fmt.Sprintf("skill %q is missing EN or ID translation", sk.Code))
		}
		seenCur := make(map[string]bool, len(sk.Curricula))
		if len(sk.Curricula) == 0 {
			addFinding(SeverityError, FindingMissingMapping, "skill", sk.Grade, "", sk.Code,
				fmt.Sprintf("skill %q has no curriculum track memberships", sk.Code))
		}
		for _, c := range sk.Curricula {
			if seenCur[c] {
				addFinding(SeverityError, FindingDuplicateMembership, "skill", sk.Grade, c, sk.Code,
					fmt.Sprintf("skill %q lists duplicate curriculum membership %q", sk.Code, c))
			}
			seenCur[c] = true
			if !validTracks[c] {
				addFinding(SeverityError, FindingMissingMapping, "skill", sk.Grade, c, sk.Code,
					fmt.Sprintf("skill %q references unknown curriculum track %q", sk.Code, c))
			}
		}
		if sk.TemplateCode == "" {
			addFinding(SeverityError, FindingMissingMapping, "skill", sk.Grade, "", sk.Code,
				fmt.Sprintf("skill %q has empty primary templateCode", sk.Code))
		} else if owner, taken := primaryClaimedBy[sk.TemplateCode]; taken {
			recordFinding(SeverityError, FindingDuplicateMembership, "skill", sk.Grade, "", sk.Code, sk.Code,
				fmt.Sprintf("primary templateCode %q is claimed by both %q and %q", sk.TemplateCode, owner, sk.Code))
		} else {
			primaryClaimedBy[sk.TemplateCode] = sk.Code
			if tmpl, ok := tmplByCode[sk.TemplateCode]; !ok {
				addFinding(SeverityError, FindingMissingMapping, "skill", sk.Grade, "", sk.Code,
					fmt.Sprintf("skill %q primary templateCode %q not found in mathengine registry", sk.Code, sk.TemplateCode))
			} else if tmpl.SkillCode != sk.Code {
				addFinding(SeverityError, FindingMismatchedKey, "skill", sk.Grade, "", sk.Code,
					fmt.Sprintf("skill %q primary template %q belongs to skill %q", sk.Code, tmpl.Code, tmpl.SkillCode))
			}
		}
	}

	// Validate ALL deduplicated templates (both primary and optional variants) for orphan skill, grade, and EN/ID names.
	orphanTemplates := 0
	for _, code := range uniqueTemplateCodes {
		tmpl := tmplByCode[code]
		sk, ok := skillByCode[tmpl.SkillCode]
		if !ok {
			orphanTemplates++
			addFinding(SeverityError, FindingMissingMapping, "template", tmpl.Grade, "", tmpl.Code,
				fmt.Sprintf("mathengine template %q references unknown skill %q", tmpl.Code, tmpl.SkillCode))
			continue
		}
		kind := "variant"
		if sk.TemplateCode == tmpl.Code {
			kind = "primary"
		}
		if !isValidGrade(tmpl.Grade) || tmpl.Grade != sk.Grade {
			recordFinding(SeverityError, FindingWrongGrade, "template", tmpl.Grade, "", tmpl.Code, sk.Code,
				fmt.Sprintf("%s template %q grade %d does not match skill %q grade %d", kind, tmpl.Code, tmpl.Grade, sk.Code, sk.Grade))
		}
		if strings.TrimSpace(tmpl.SkillNameEN) == "" || strings.TrimSpace(tmpl.SkillNameID) == "" {
			recordFinding(SeverityError, FindingMissingTranslation, "template", tmpl.Grade, "", tmpl.Code, sk.Code,
				fmt.Sprintf("%s template %q is missing EN or ID skillName", kind, tmpl.Code))
		}
	}

	// 6. Index live training.Service catalog and compare parity.
	trainingByCode := make(map[string]TrainingSkillInfo, len(in.TrainingSkills))
	for _, tr := range in.TrainingSkills {
		if _, dup := trainingByCode[tr.Code]; dup {
			addFinding(SeverityError, FindingDuplicateMembership, "training", tr.Grade, "", tr.Code,
				fmt.Sprintf("duplicate skill %q in training catalog", tr.Code))
			continue
		}
		trainingByCode[tr.Code] = tr
		if strings.TrimSpace(tr.NameEN) == "" {
			addFinding(SeverityError, FindingMissingTranslation, "training", tr.Grade, "", tr.Code,
				fmt.Sprintf("training skill %q has an empty EN name", tr.Code))
		}
		if sk, ok := skillByCode[tr.Code]; !ok {
			addFinding(SeverityError, FindingMissingMapping, "training", tr.Grade, "", tr.Code,
				fmt.Sprintf("training catalog contains skill %q absent from curricula manifest", tr.Code))
		} else {
			if tr.Grade != sk.Grade {
				addFinding(SeverityError, FindingWrongGrade, "training", sk.Grade, "", tr.Code,
					fmt.Sprintf("training skill %q grade %d differs from curricula manifest grade %d", sk.Code, tr.Grade, sk.Grade))
			}
			if tr.TemplateCode != sk.TemplateCode {
				addFinding(SeverityError, FindingMismatchedKey, "training", sk.Grade, "", tr.Code,
					fmt.Sprintf("training skill %q templateCode %q differs from curricula manifest %q", sk.Code, tr.TemplateCode, sk.TemplateCode))
			}
			if tr.TopicCode != sk.TopicCode {
				addFinding(SeverityError, FindingMismatchedKey, "training", sk.Grade, "", tr.Code,
					fmt.Sprintf("training skill %q topicCode %q differs from curricula manifest %q", sk.Code, tr.TopicCode, sk.TopicCode))
			}
			for _, c := range sk.Curricula {
				if !contains(tr.Curricula, c) {
					addFinding(SeverityError, FindingMismatchedKey, "training", sk.Grade, c, sk.Code,
						fmt.Sprintf("training skill %q is missing curriculum track %q present in curricula manifest", sk.Code, c))
				}
			}
			for _, c := range tr.Curricula {
				if !contains(sk.Curricula, c) {
					addFinding(SeverityError, FindingMismatchedKey, "training", sk.Grade, c, sk.Code,
						fmt.Sprintf("training skill %q has extra curriculum track %q absent from curricula manifest", sk.Code, c))
				}
			}
		}
	}
	for _, sk := range distinctSkills {
		if len(in.TrainingSkills) > 0 {
			if _, ok := trainingByCode[sk.Code]; !ok {
				addFinding(SeverityError, FindingMissingMapping, "training", sk.Grade, "", sk.Code,
					fmt.Sprintf("curricula skill %q missing from live training catalog", sk.Code))
			}
		}
	}

	// 7. Validate Academy topics & lessons (duplicates, wrong grades, translations, metadata, joins).
	seenAcademyTopics := make(map[string]bool)
	seenLessonCodes := make(map[string]bool)
	lessonSkillByCode := make(map[string]string)
	type lessonRef struct {
		topic  AcademyTopic
		lesson AcademyLesson
	}
	lessonsBySkill := make(map[string][]lessonRef)
	totalAcademyLessons := 0

	for _, tp := range in.Academy.Topics {
		if seenAcademyTopics[tp.Code] {
			addFinding(SeverityError, FindingDuplicateMembership, "academy", tp.Grade, "", tp.Code,
				fmt.Sprintf("duplicate academy topic code %q", tp.Code))
		}
		seenAcademyTopics[tp.Code] = true
		if !isValidGrade(tp.Grade) {
			addFinding(SeverityError, FindingWrongGrade, "academy", tp.Grade, "", tp.Code,
				fmt.Sprintf("academy topic %q has invalid grade %d", tp.Code, tp.Grade))
		}
		if !nonEmpty(tp.Translations, "en") || !nonEmpty(tp.Translations, "id") {
			addFinding(SeverityError, FindingMissingTranslation, "academy", tp.Grade, "", tp.Code,
				fmt.Sprintf("academy topic %q is missing EN or ID translation", tp.Code))
		}
		if tp.TotalScrolls != len(tp.Lessons) {
			addFinding(SeverityError, FindingMismatchedKey, "academy", tp.Grade, "", tp.Code,
				fmt.Sprintf("academy topic %q totalScrolls=%d does not match lesson count=%d", tp.Code, tp.TotalScrolls, len(tp.Lessons)))
		}
		for _, ls := range tp.Lessons {
			totalAcademyLessons++
			if seenLessonCodes[ls.Code] {
				recordFinding(SeverityError, FindingDuplicateMembership, "lesson", tp.Grade, "", ls.Code, ls.SkillCode,
					fmt.Sprintf("duplicate academy lesson code %q", ls.Code))
			}
			seenLessonCodes[ls.Code] = true
			lessonSkillByCode[ls.Code] = ls.SkillCode
			lessonsBySkill[ls.SkillCode] = append(lessonsBySkill[ls.SkillCode], lessonRef{topic: tp, lesson: ls})

			if !nonEmpty(ls.Translations, "en") || !nonEmpty(ls.Translations, "id") {
				recordFinding(SeverityError, FindingMissingTranslation, "lesson", tp.Grade, "", ls.Code, ls.SkillCode,
					fmt.Sprintf("lesson %q is missing EN or ID title translation", ls.Code))
			}
			if !nonEmpty(ls.StoryVideo, "en") || !nonEmpty(ls.StoryVideo, "id") {
				recordFinding(SeverityError, FindingMissingExplanation, "lesson", tp.Grade, "", ls.Code, ls.SkillCode,
					fmt.Sprintf("lesson %q is missing EN or ID storyVideo title metadata", ls.Code))
			}
			if !nonEmpty(ls.ConceptVideo, "en") || !nonEmpty(ls.ConceptVideo, "id") {
				recordFinding(SeverityError, FindingMissingExplanation, "lesson", tp.Grade, "", ls.Code, ls.SkillCode,
					fmt.Sprintf("lesson %q is missing EN or ID conceptVideo title metadata", ls.Code))
			}
			if len(ls.SelfCheck) == 0 {
				recordFinding(SeverityError, FindingMissingExplanation, "lesson", tp.Grade, "", ls.Code, ls.SkillCode,
					fmt.Sprintf("lesson %q has no selfCheck items", ls.Code))
			} else {
				seenSC := make(map[string]bool)
				for _, sc := range ls.SelfCheck {
					if seenSC[sc.Key] {
						recordFinding(SeverityError, FindingDuplicateMembership, "lesson", tp.Grade, "", ls.Code, ls.SkillCode,
							fmt.Sprintf("lesson %q has duplicate selfCheck key %q", ls.Code, sc.Key))
					}
					seenSC[sc.Key] = true
					if strings.TrimSpace(sc.EN) == "" || strings.TrimSpace(sc.ID) == "" {
						recordFinding(SeverityError, FindingMissingTranslation, "lesson", tp.Grade, "", ls.Code, ls.SkillCode,
							fmt.Sprintf("lesson %q selfCheck %q is missing EN or ID text", ls.Code, sc.Key))
					}
				}
			}

			sk, ok := skillByCode[ls.SkillCode]
			if !ok {
				recordFinding(SeverityError, FindingMissingMapping, "lesson", tp.Grade, "", ls.Code, "",
					fmt.Sprintf("lesson %q references unknown skill %q", ls.Code, ls.SkillCode))
			} else {
				if sk.Grade != tp.Grade {
					recordFinding(SeverityError, FindingWrongGrade, "lesson", tp.Grade, "", ls.Code, sk.Code,
						fmt.Sprintf("lesson %q in topic %q (grade %d) maps to skill %q (grade %d)", ls.Code, tp.Code, tp.Grade, sk.Code, sk.Grade))
				}
				if ls.TemplateCode != sk.TemplateCode {
					recordFinding(SeverityError, FindingMismatchedKey, "lesson", tp.Grade, "", ls.Code, sk.Code,
						fmt.Sprintf("lesson %q templateCode %q differs from skill %q primary templateCode %q", ls.Code, ls.TemplateCode, sk.Code, sk.TemplateCode))
				}
			}
			if _, ok := tmplByCode[ls.TemplateCode]; !ok {
				recordFinding(SeverityError, FindingMissingMapping, "lesson", tp.Grade, "", ls.Code, ls.SkillCode,
					fmt.Sprintf("lesson %q references unknown templateCode %q", ls.Code, ls.TemplateCode))
			}
		}
	}

	// Cross-check live academy.Service catalog against manifest (when loaded).
	acParity := AcademyServiceParity{
		Checked:         len(in.AcademyServiceTopics) > 0 || len(in.AcademyServiceLessons) > 0,
		ManifestTopics:  len(in.Academy.Topics),
		ServiceTopics:   len(in.AcademyServiceTopics),
		ManifestLessons: totalAcademyLessons,
		ServiceLessons:  len(in.AcademyServiceLessons),
	}
	if acParity.Checked {
		svcTopics := make(map[string]AcademyServiceTopic, len(in.AcademyServiceTopics))
		for _, st := range in.AcademyServiceTopics {
			svcTopics[st.Code] = st
		}
		manifestTopicCodes := make(map[string]bool, len(in.Academy.Topics))
		for _, tp := range in.Academy.Topics {
			manifestTopicCodes[tp.Code] = true
			st, ok := svcTopics[tp.Code]
			if !ok {
				acParity.DriftCount++
				addFinding(SeverityError, FindingMissingMapping, "academy-service", tp.Grade, "", tp.Code,
					fmt.Sprintf("academy manifest topic %q missing from live academy.Service", tp.Code))
				continue
			}
			if st.Grade != tp.Grade {
				acParity.DriftCount++
				addFinding(SeverityError, FindingWrongGrade, "academy-service", tp.Grade, "", tp.Code,
					fmt.Sprintf("live academy.Service topic %q grade %d differs from manifest %d", tp.Code, st.Grade, tp.Grade))
			}
			if st.AgeBand != tp.AgeBand {
				acParity.DriftCount++
				addFinding(SeverityError, FindingMismatchedKey, "academy-service", tp.Grade, "", tp.Code,
					fmt.Sprintf("live academy.Service topic %q ageBand %q differs from manifest %q", tp.Code, st.AgeBand, tp.AgeBand))
			}
			if st.TitleEN != tp.Translations["en"] || st.TitleID != tp.Translations["id"] {
				acParity.DriftCount++
				addFinding(SeverityError, FindingMismatchedKey, "academy-service", tp.Grade, "", tp.Code,
					fmt.Sprintf("live academy.Service topic %q EN/ID title differs from manifest", tp.Code))
			}
			if st.TotalScrolls != len(tp.Lessons) || len(st.LessonCodes) != len(tp.Lessons) {
				acParity.DriftCount++
				addFinding(SeverityError, FindingMismatchedKey, "academy-service", tp.Grade, "", tp.Code,
					fmt.Sprintf("live academy.Service topic %q lesson count (%d) differs from manifest (%d)", tp.Code, len(st.LessonCodes), len(tp.Lessons)))
			}
		}
		for _, st := range in.AcademyServiceTopics {
			if !manifestTopicCodes[st.Code] {
				acParity.DriftCount++
				addFinding(SeverityError, FindingMissingMapping, "academy-service", st.Grade, "", st.Code,
					fmt.Sprintf("live academy.Service topic %q absent from academy manifest", st.Code))
			}
		}
		svcLessons := make(map[string]AcademyServiceLesson, len(in.AcademyServiceLessons))
		for _, sl := range in.AcademyServiceLessons {
			svcLessons[sl.Code] = sl
		}
		for _, tp := range in.Academy.Topics {
			for _, ls := range tp.Lessons {
				sl, ok := svcLessons[ls.Code]
				if !ok {
					acParity.DriftCount++
					recordFinding(SeverityError, FindingMissingMapping, "academy-service", tp.Grade, "", ls.Code, ls.SkillCode,
						fmt.Sprintf("academy manifest lesson %q missing from live academy.Service", ls.Code))
					continue
				}
				if sl.TopicCode != tp.Code || sl.SkillCode != ls.SkillCode || sl.AgeBand != ls.AgeBand {
					acParity.DriftCount++
					recordFinding(SeverityError, FindingMismatchedKey, "academy-service", tp.Grade, "", ls.Code, ls.SkillCode,
						fmt.Sprintf("live academy.Service lesson %q join fields (%s/%s/%s) differ from manifest (%s/%s/%s)",
							ls.Code, sl.TopicCode, sl.SkillCode, sl.AgeBand, tp.Code, ls.SkillCode, ls.AgeBand))
				}
				if sl.TitleEN != ls.Translations["en"] || sl.TitleID != ls.Translations["id"] ||
					sl.StoryVideoTitleEN != ls.StoryVideo["en"] || sl.StoryVideoTitleID != ls.StoryVideo["id"] ||
					sl.ConceptVideoTitleEN != ls.ConceptVideo["en"] || sl.ConceptVideoTitleID != ls.ConceptVideo["id"] {
					acParity.DriftCount++
					recordFinding(SeverityError, FindingMismatchedKey, "academy-service", tp.Grade, "", ls.Code, ls.SkillCode,
						fmt.Sprintf("live academy.Service lesson %q EN/ID title or video title differs from manifest", ls.Code))
				}
				if len(sl.SelfCheck) != len(ls.SelfCheck) {
					acParity.DriftCount++
					recordFinding(SeverityError, FindingMismatchedKey, "academy-service", tp.Grade, "", ls.Code, ls.SkillCode,
						fmt.Sprintf("live academy.Service lesson %q selfCheck count (%d) differs from manifest (%d)", ls.Code, len(sl.SelfCheck), len(ls.SelfCheck)))
				} else {
					for i := range ls.SelfCheck {
						if sl.SelfCheck[i] != ls.SelfCheck[i] {
							acParity.DriftCount++
							recordFinding(SeverityError, FindingMismatchedKey, "academy-service", tp.Grade, "", ls.Code, ls.SkillCode,
								fmt.Sprintf("live academy.Service lesson %q selfCheck[%d] (%s) differs from manifest", ls.Code, i, ls.SelfCheck[i].Key))
							break
						}
					}
				}
			}
		}
		for _, sl := range in.AcademyServiceLessons {
			if !seenLessonCodes[sl.Code] {
				acParity.DriftCount++
				addFinding(SeverityError, FindingMissingMapping, "academy-service", 0, "", sl.Code,
					fmt.Sprintf("live academy.Service lesson %q absent from academy manifest", sl.Code))
			}
		}
	}

	// Detect walkthrough translation imbalances and orphan movie/walkthrough keys.
	for code, wt := range in.Walkthroughs {
		skKey := lessonSkillByCode[code]
		if !wt.HasEN || !wt.HasID || wt.ENCount != wt.IDCount || wt.IncompletePairs > 0 {
			recordFinding(SeverityError, FindingMissingTranslation, "lesson", 0, "", code, skKey,
				fmt.Sprintf("walkthrough %q has unbalanced EN/ID strings (en=%d, id=%d, incompletePairs=%d)", code, wt.ENCount, wt.IDCount, wt.IncompletePairs))
		}
		if !seenLessonCodes[code] {
			recordFinding(SeverityWarning, FindingMissingMapping, "lesson", 0, "", code, "",
				fmt.Sprintf("walkthrough %q does not match any academy lesson code", code))
		}
	}
	for code := range in.MovieLessons {
		if !seenLessonCodes[code] {
			recordFinding(SeverityWarning, FindingMissingMapping, "lesson", 0, "", code, "",
				fmt.Sprintf("movie entry %q does not match any academy lesson code", code))
		}
	}

	// 8. Separate HOTS routing audit (manifest vs mathengine static/runtime vs live training wheel).
	wheelSet := make(map[string]HOTSWheelSkill, len(in.HOTSWheelSkills))
	for _, ws := range in.HOTSWheelSkills {
		wheelSet[ws.SkillCode] = ws
	}
	var hotsMismatches []Finding
	addHOTSFinding := func(sev Severity, code FindingCode, grade int, subject, msg string) {
		f := Finding{
			Severity: sev,
			Code:     code,
			Scope:    "hots",
			Grade:    grade,
			Track:    "HOTS_WHEEL",
			Subject:  subject,
			Message:  msg,
		}
		hotsMismatches = append(hotsMismatches, f)
		findings = append(findings, f)
		skillIssues[subject] = appendUniqueStr(skillIssues[subject], string(code))
	}

	hotsSummary := HOTSAuditSummary{
		QuadrantsCount:      len(in.Curricula.HOTSQuadrants),
		HeuristicsCount:     len(validHeuristics),
		WheelRenderedSkills: len(in.HOTSWheelSkills),
		ByHeuristicAndBand:  make(map[string]map[string]int),
	}

	for _, sk := range distinctSkills {
		inTrack := contains(sk.Curricula, "HOTS_WHEEL")
		hasHeur := strings.TrimSpace(sk.HeuristicCode) != ""
		isHOTSCat := sk.Category == "HOTS"
		tmpl := tmplByCode[sk.TemplateCode]
		tmplHasHeur := strings.TrimSpace(tmpl.HeuristicCode) != ""
		ws, inWheel := wheelSet[sk.Code]

		if inTrack {
			hotsSummary.TrackMemberSkills++
		}
		if hasHeur {
			hotsSummary.ManifestWithHeur++
		}
		if !inTrack && !hasHeur && !isHOTSCat && tmpl.RuntimeHeuristicCode == "" && !tmplHasHeur && !inWheel {
			continue
		}

		band := sk.AgeBand
		if band == "" {
			band = "UNSPECIFIED"
		}
		heurKey := sk.HeuristicCode
		if heurKey == "" {
			if tmpl.RuntimeHeuristicCode != "" {
				heurKey = tmpl.RuntimeHeuristicCode + " (runtime-only)"
			} else if tmplHasHeur {
				heurKey = tmpl.HeuristicCode + " (template-only)"
			} else {
				heurKey = "MISSING"
			}
		}
		if hotsSummary.ByHeuristicAndBand[heurKey] == nil {
			hotsSummary.ByHeuristicAndBand[heurKey] = make(map[string]int)
		}
		hotsSummary.ByHeuristicAndBand[heurKey][band]++

		if inTrack && !hasHeur {
			var parts []string
			parts = append(parts, "manifest heuristicCode is empty")
			if !tmplHasHeur {
				parts = append(parts, "TemplateMeta.HeuristicCode is empty")
			} else {
				parts = append(parts, fmt.Sprintf("TemplateMeta.HeuristicCode is %q", tmpl.HeuristicCode))
			}
			if tmpl.RuntimeHeuristicCode != "" {
				parts = append(parts, fmt.Sprintf("Generate() emits %q", tmpl.RuntimeHeuristicCode))
			}
			addHOTSFinding(SeverityError, FindingHOTSRoutingMismatch, sk.Grade, sk.Code,
				fmt.Sprintf("skill %q is in HOTS_WHEEL but %s (excluded from HOTS wheel)", sk.Code, strings.Join(parts, ", ")))
		}
		if !inTrack && (isHOTSCat || tmpl.RuntimeHeuristicCode != "" || tmplHasHeur) && !hasHeur {
			addHOTSFinding(SeverityWarning, FindingHOTSRoutingMismatch, sk.Grade, sk.Code,
				fmt.Sprintf("skill %q has HOTS signal (category=%q, templateHeuristic=%q, runtimeHeuristic=%q) but is missing HOTS_WHEEL membership and manifest heuristicCode",
					sk.Code, sk.Category, tmpl.HeuristicCode, tmpl.RuntimeHeuristicCode))
		} else if !inTrack && isHOTSCat && hasHeur {
			addHOTSFinding(SeverityWarning, FindingHOTSRoutingMismatch, sk.Grade, sk.Code,
				fmt.Sprintf("skill %q has category HOTS and heuristicCode %q but is not a member of HOTS_WHEEL", sk.Code, sk.HeuristicCode))
		}
		if hasHeur {
			if _, ok := validHeuristics[sk.HeuristicCode]; !ok {
				addHOTSFinding(SeverityError, FindingHOTSRoutingMismatch, sk.Grade, sk.Code,
					fmt.Sprintf("skill %q references unknown heuristicCode %q", sk.Code, sk.HeuristicCode))
			}
			if !inTrack && !isHOTSCat {
				addHOTSFinding(SeverityWarning, FindingHOTSRoutingMismatch, sk.Grade, sk.Code,
					fmt.Sprintf("skill %q has heuristicCode %q but is not a member of HOTS_WHEEL", sk.Code, sk.HeuristicCode))
			}
			if tmpl.Code != "" && tmpl.HeuristicCode != sk.HeuristicCode {
				addHOTSFinding(SeverityError, FindingHOTSRoutingMismatch, sk.Grade, sk.Code,
					fmt.Sprintf("skill %q manifest heuristicCode %q differs from TemplateMeta.HeuristicCode %q", sk.Code, sk.HeuristicCode, tmpl.HeuristicCode))
			}
		}
		if inTrack && !isValidAgeBand(sk.AgeBand) {
			addHOTSFinding(SeverityError, FindingHOTSRoutingMismatch, sk.Grade, sk.Code,
				fmt.Sprintf("skill %q is in HOTS_WHEEL but has invalid/missing ageBand %q", sk.Code, sk.AgeBand))
		}
		if in.HOTSWheelChecked && inTrack && !inWheel {
			addHOTSFinding(SeverityError, FindingHOTSRoutingMismatch, sk.Grade, sk.Code,
				fmt.Sprintf("skill %q is in HOTS_WHEEL but missing from live training.GetHOTSWheel()", sk.Code))
		}
		if in.HOTSWheelChecked && inWheel {
			if !inTrack {
				addHOTSFinding(SeverityWarning, FindingHOTSRoutingMismatch, sk.Grade, sk.Code,
					fmt.Sprintf("skill %q appears in live training.GetHOTSWheel() but is not in HOTS_WHEEL track", sk.Code))
			}
			if hasHeur {
				if ws.HeuristicCode != sk.HeuristicCode {
					addHOTSFinding(SeverityError, FindingHOTSRoutingMismatch, sk.Grade, sk.Code,
						fmt.Sprintf("skill %q live wheel heuristicCode %q differs from manifest %q", sk.Code, ws.HeuristicCode, sk.HeuristicCode))
				}
				if expectedQuadrant, ok := validHeuristics[sk.HeuristicCode]; ok && ws.QuadrantCode != expectedQuadrant {
					addHOTSFinding(SeverityError, FindingHOTSRoutingMismatch, sk.Grade, sk.Code,
						fmt.Sprintf("skill %q live wheel quadrantCode %q differs from manifest quadrant %q for heuristic %q", sk.Code, ws.QuadrantCode, expectedQuadrant, sk.HeuristicCode))
				}
			}
			if isValidAgeBand(sk.AgeBand) && ws.AgeBand != sk.AgeBand {
				addHOTSFinding(SeverityError, FindingHOTSRoutingMismatch, sk.Grade, sk.Code,
					fmt.Sprintf("skill %q live wheel ageBand %q differs from manifest %q", sk.Code, ws.AgeBand, sk.AgeBand))
			}
			if isValidGrade(sk.Grade) && ws.Grade != sk.Grade {
				addHOTSFinding(SeverityError, FindingHOTSRoutingMismatch, sk.Grade, sk.Code,
					fmt.Sprintf("skill %q live wheel grade %d differs from manifest %d", sk.Code, ws.Grade, sk.Grade))
			}
		}
		if tmpl.Code != "" && sk.HeuristicCode != "" && tmpl.RuntimeHeuristicCode != sk.HeuristicCode {
			if tmpl.RuntimeHeuristicCode == "" {
				addHOTSFinding(SeverityError, FindingHOTSRoutingMismatch, sk.Grade, sk.Code,
					fmt.Sprintf("skill %q manifest heuristicCode %q but runtime Generate() emitted empty heuristicCode", sk.Code, sk.HeuristicCode))
			} else {
				addHOTSFinding(SeverityError, FindingHOTSRoutingMismatch, sk.Grade, sk.Code,
					fmt.Sprintf("skill %q manifest heuristicCode %q differs from runtime Generate() %q", sk.Code, sk.HeuristicCode, tmpl.RuntimeHeuristicCode))
			}
		}
	}
	// Detect orphan skills rendered on the live HOTS wheel that are absent from curricula manifest.
	var wheelCodes []string
	for code := range wheelSet {
		wheelCodes = append(wheelCodes, code)
	}
	sort.Strings(wheelCodes)
	for _, code := range wheelCodes {
		if _, ok := skillByCode[code]; !ok {
			ws := wheelSet[code]
			addHOTSFinding(SeverityError, FindingHOTSRoutingMismatch, ws.Grade, code,
				fmt.Sprintf("live training.GetHOTSWheel() renders skill %q (%s/%s) which is absent from curricula manifest", code, ws.HeuristicCode, ws.AgeBand))
		}
	}
	hotsSummary.Mismatches = hotsMismatches

	// 9. Build per-grade matrix, deduplicated primary vs variant list, and honest teaching asset availability.
	rowsByGrade := make(map[int]*GradeTrackRow, 6)
	for g := 1; g <= 6; g++ {
		tc := make(map[string]int, len(tracks))
		for _, t := range tracks {
			tc[t] = 0
		}
		rowsByGrade[g] = &GradeTrackRow{Grade: g, TrackCounts: tc}
	}

	var teachingSummary TeachingSummary
	var skillRows []SkillAuditRow
	var variantMappings []VariantMapping
	totalMemberships := 0
	seenPrimary := make(map[string]bool)
	totalVariants := 0
	manifestTrackCounts := make(map[string]int, len(tracks))

	sortedSkills := append([]ManifestSkill(nil), distinctSkills...)
	sort.Slice(sortedSkills, func(i, j int) bool {
		if sortedSkills[i].Grade != sortedSkills[j].Grade {
			return sortedSkills[i].Grade < sortedSkills[j].Grade
		}
		if sortedSkills[i].TopicCode != sortedSkills[j].TopicCode {
			return sortedSkills[i].TopicCode < sortedSkills[j].TopicCode
		}
		return sortedSkills[i].Code < sortedSkills[j].Code
	})

	for _, sk := range sortedSkills {
		var variants []string
		seenVar := make(map[string]bool)
		for _, tmpl := range tmplsBySkill[sk.Code] {
			if tmpl.Code != sk.TemplateCode && !seenVar[tmpl.Code] {
				seenVar[tmpl.Code] = true
				variants = append(variants, tmpl.Code)
			}
		}
		sort.Strings(variants)
		isNewPrimary := false
		if sk.TemplateCode != "" {
			if _, ok := tmplByCode[sk.TemplateCode]; ok && !seenPrimary[sk.TemplateCode] {
				seenPrimary[sk.TemplateCode] = true
				isNewPrimary = true
			}
		}
		totalVariants += len(variants)
		if len(variants) > 0 {
			variantMappings = append(variantMappings, VariantMapping{
				SkillCode:       sk.Code,
				Grade:           sk.Grade,
				PrimaryTemplate: sk.TemplateCode,
				Variants:        variants,
			})
		}

		// Academy join & duplicate lesson membership detection.
		refs := lessonsBySkill[sk.Code]
		lessonCode := ""
		var teaching TeachingStatus
		if len(refs) == 0 {
			addFinding(SeverityError, FindingMissingExplanation, "skill", sk.Grade, "", sk.Code,
				fmt.Sprintf("skill %q has no mapped Space Academy lesson", sk.Code))
			teaching = TeachingStatus{
				ModeEN:        "missing_lesson",
				ModeID:        "missing_lesson",
				StoryModeEN:   "missing_lesson",
				StoryModeID:   "missing_lesson",
				ConceptModeEN: "missing_lesson",
				ConceptModeID: "missing_lesson",
			}
			teachingSummary.MissingLessonSkills++
			teachingSummary.MissingMetadataEN++
			teachingSummary.MissingMetadataID++
		} else {
			if len(refs) > 1 {
				codes := make([]string, 0, len(refs))
				for _, r := range refs {
					codes = append(codes, r.lesson.Code)
				}
				addFinding(SeverityError, FindingDuplicateMembership, "skill", sk.Grade, "", sk.Code,
					fmt.Sprintf("skill %q is mapped by multiple Academy lessons: %s", sk.Code, strings.Join(codes, ", ")))
			}
			primaryLesson := refs[0].lesson
			lessonCode = primaryLesson.Code

			if in.LessonForSkill != nil {
				liveCode := in.LessonForSkill(sk.Code)
				if liveCode != lessonCode {
					recordFinding(SeverityError, FindingMismatchedKey, "lesson", sk.Grade, "", lessonCode, sk.Code,
						fmt.Sprintf("academy.LessonCodeForSkill(%q)=%q differs from manifest lesson %q", sk.Code, liveCode, lessonCode))
				}
			}

			mediaEntry := in.Media.Lessons[lessonCode]
			storyClipEN := hasStoryClip(mediaEntry, "en")
			storyClipID := hasStoryClip(mediaEntry, "id")
			conceptClipEN := hasConceptClip(mediaEntry, "en")
			conceptClipID := hasConceptClip(mediaEntry, "id")
			renderedStoryClipEN := hasRenderedStoryClip(mediaEntry, "en")
			renderedStoryClipID := hasRenderedStoryClip(mediaEntry, "id")
			renderedConceptClipEN := hasRenderedConceptClip(mediaEntry, "en")
			renderedConceptClipID := hasRenderedConceptClip(mediaEntry, "id")
			hasMovie := in.MovieLessons[lessonCode]
			wt, hasWT := in.Walkthroughs[lessonCode]
			hasWTEN := hasWT && wt.HasEN
			hasWTID := hasWT && wt.HasID
			hasMetaEN := nonEmpty(primaryLesson.ConceptVideo, "en") && nonEmpty(primaryLesson.StoryVideo, "en") && len(primaryLesson.SelfCheck) > 0
			hasMetaID := nonEmpty(primaryLesson.ConceptVideo, "id") && nonEmpty(primaryLesson.StoryVideo, "id") && len(primaryLesson.SelfCheck) > 0
			audioLoc := in.AudioByLesson[lessonCode]

			storyModeEN, conceptModeEN, modeEN, playableEN := classifyTeaching(hasMovie, renderedStoryClipEN, renderedConceptClipEN, hasWTEN)
			storyModeID, conceptModeID, modeID, playableID := classifyTeaching(hasMovie, renderedStoryClipID, renderedConceptClipID, hasWTID)

			teaching = TeachingStatus{
				ModeEN:              modeEN,
				ModeID:              modeID,
				StoryModeEN:         storyModeEN,
				StoryModeID:         storyModeID,
				ConceptModeEN:       conceptModeEN,
				ConceptModeID:       conceptModeID,
				HasStoryClipEN:      storyClipEN,
				HasStoryClipID:      storyClipID,
				HasConceptClipEN:    conceptClipEN,
				HasConceptClipID:    conceptClipID,
				HasStoryMovie:       hasMovie,
				HasWalkthrough:      hasWTEN && hasWTID,
				HasRecordedEN:       audioLoc["en"],
				HasRecordedID:       audioLoc["id"],
				HasPlayableAssetEN:  playableEN,
				HasPlayableAssetID:  playableID,
				HasMetadataTitlesEN: hasMetaEN,
				HasMetadataTitlesID: hasMetaID,
			}

			teachingSummary.TotalLessons++
			if storyClipEN {
				teachingSummary.StoryClipEN++
			}
			if storyClipID {
				teachingSummary.StoryClipID++
			}
			if conceptClipEN {
				teachingSummary.ConceptClipEN++
			}
			if conceptClipID {
				teachingSummary.ConceptClipID++
			}
			if storyClipEN && conceptClipEN {
				teachingSummary.BothClipsEN++
			}
			if storyClipID && conceptClipID {
				teachingSummary.BothClipsID++
			}
			if hasMovie {
				teachingSummary.StoryMoviesEN++
				teachingSummary.StoryMoviesID++
			}
			if audioLoc["en"] {
				teachingSummary.RecordedAudioEN++
			}
			if audioLoc["id"] {
				teachingSummary.RecordedAudioID++
			}
			if hasWTEN {
				teachingSummary.WalkthroughsEN++
			}
			if hasWTID {
				teachingSummary.WalkthroughsID++
			}
			if storyModeEN == "placeholder" {
				teachingSummary.Stage1PlaceholderEN++
			}
			if storyModeID == "placeholder" {
				teachingSummary.Stage1PlaceholderID++
			}
			if modeEN == "placeholder_only" {
				teachingSummary.PlaceholderOnlyEN++
			}
			if modeID == "placeholder_only" {
				teachingSummary.PlaceholderOnlyID++
			}
			if !hasMetaEN {
				teachingSummary.MissingMetadataEN++
			}
			if !hasMetaID {
				teachingSummary.MissingMetadataID++
			}
			if !playableEN && !playableID {
				teachingSummary.LessonsNoPlayableBoth++
			}
		}

		if isValidGrade(sk.Grade) {
			row := rowsByGrade[sk.Grade]
			row.DistinctSkills++
			if isNewPrimary {
				row.PrimaryTemplates++
			}
			row.VariantTemplates += len(variants)
			if len(refs) > 0 {
				row.AcademyLessons++
			} else {
				row.MissingLessonSkills++
			}
			seenTrack := make(map[string]bool)
			for _, c := range sk.Curricula {
				if seenTrack[c] {
					continue
				}
				seenTrack[c] = true
				row.TrackCounts[c]++
				row.TotalMemberships++
				manifestTrackCounts[c]++
				totalMemberships++
			}
			if len(refs) == 0 || !teaching.HasMetadataTitlesEN {
				row.MissingMetadataEN++
			}
			if len(refs) == 0 || !teaching.HasMetadataTitlesID {
				row.MissingMetadataID++
			}
			switch teaching.ModeEN {
			case "movie":
				row.WithMovieEN++
			case "media_clip", "story_clip_only", "concept_clip_only":
				row.WithMediaClipEN++
			case "walkthrough_only":
				row.WithWalkthroughEN++
			case "placeholder_only":
				row.PlaceholderOnlyEN++
			}
			switch teaching.ModeID {
			case "movie":
				row.WithMovieID++
			case "media_clip", "story_clip_only", "concept_clip_only":
				row.WithMediaClipID++
			case "walkthrough_only":
				row.WithWalkthroughID++
			case "placeholder_only":
				row.PlaceholderOnlyID++
			}
		}

		skillRows = append(skillRows, SkillAuditRow{
			Code:             sk.Code,
			Grade:            sk.Grade,
			TopicCode:        sk.TopicCode,
			Curricula:        sk.Curricula,
			Category:         sk.Category,
			HeuristicCode:    sk.HeuristicCode,
			AgeBand:          sk.AgeBand,
			PrimaryTemplate:  sk.TemplateCode,
			VariantTemplates: variants,
			LessonCode:       lessonCode,
			Teaching:         teaching,
			NameEN:           sk.Translations["en"],
			NameID:           sk.Translations["id"],
			Issues:           skillIssues[sk.Code],
		})
	}

	gradeMatrix := make([]GradeTrackRow, 0, 6)
	var actualID [6]int
	for g := 1; g <= 6; g++ {
		row := *rowsByGrade[g]
		actualID[g-1] = row.TrackCounts["KURIKULUM_MERDEKA"]
		gradeMatrix = append(gradeMatrix, row)
	}

	// Track parity vs live training.Service across all discovered tracks.
	var trackParity []TrackParityRow
	for _, t := range tracks {
		mc := manifestTrackCounts[t]
		tc := mc
		if in.TrainingTracks != nil {
			tc = in.TrainingTracks[t]
		}
		if in.TrainingTracks != nil && tc != mc {
			addFinding(SeverityError, FindingMismatchedKey, "track", 0, t, t,
				fmt.Sprintf("training.Service track %q count=%d differs from manifest count=%d", t, tc, mc))
		}
		trackParity = append(trackParity, TrackParityRow{
			Track:         t,
			ManifestCount: mc,
			TrainingCount: tc,
			Delta:         tc - mc,
		})
	}

	// Baseline comparison (non-frozen: records diffs as INFO without failing).
	base := in.Baseline
	if base.Label == "" {
		base = ReferenceBaseline107
	}
	var idDeltas [6]int
	matches := len(distinctSkills) == base.DistinctSkills
	for i := 0; i < 6; i++ {
		idDeltas[i] = actualID[i] - base.IndonesianByGrade[i]
		if idDeltas[i] != 0 {
			matches = false
		}
	}
	if !matches {
		addFinding(SeverityInfo, FindingBaselineDiff, "baseline", 0, "KURIKULUM_MERDEKA", "baseline",
			fmt.Sprintf("catalog differs from %s: distinct %d (delta %+d), ID counts %v (delta %v)",
				base.Label, len(distinctSkills), len(distinctSkills)-base.DistinctSkills, actualID, idDeltas))
	}

	if teachingSummary.LessonsNoPlayableBoth > 0 {
		addFinding(SeverityInfo, FindingPlaceholderOnly, "teaching", 0, "", "academy",
			fmt.Sprintf("%d/%d Academy lessons have no playable movie, video clip, or walkthrough (SpaceAcademyPage renders static video placeholders; DoAndLearn[].WorkedSolution is post-solve only; playable fallback is open issue #115; real video clips: story EN=%d/ID=%d, concept EN=%d/ID=%d)",
				teachingSummary.LessonsNoPlayableBoth, teachingSummary.TotalLessons,
				teachingSummary.StoryClipEN, teachingSummary.StoryClipID,
				teachingSummary.ConceptClipEN, teachingSummary.ConceptClipID))
	}

	sort.Slice(findings, func(i, j int) bool {
		if findings[i].Severity != findings[j].Severity {
			return severityRank(findings[i].Severity) < severityRank(findings[j].Severity)
		}
		if findings[i].Code != findings[j].Code {
			return findings[i].Code < findings[j].Code
		}
		if findings[i].Grade != findings[j].Grade {
			return findings[i].Grade < findings[j].Grade
		}
		if findings[i].Subject != findings[j].Subject {
			return findings[i].Subject < findings[j].Subject
		}
		return findings[i].Message < findings[j].Message
	})

	errCount, warnCount, infoCount := 0, 0, 0
	for _, f := range findings {
		switch f.Severity {
		case SeverityError:
			errCount++
		case SeverityWarning:
			warnCount++
		case SeverityInfo:
			infoCount++
		}
	}

	return AuditReport{
		Baseline: BaselineComparison{
			Label:                base.Label,
			ExpectedDistinct:     base.DistinctSkills,
			ActualDistinct:       len(distinctSkills),
			DistinctDelta:        len(distinctSkills) - base.DistinctSkills,
			ExpectedIndonesian:   base.IndonesianByGrade,
			ActualIndonesian:     actualID,
			IndonesianDeltas:     idDeltas,
			MatchesReference107:  matches,
			NonFrozenPolicyNotes: "Comparison against PR #107 reports differences only; legitimate curriculum growth must not be frozen or blocked.",
		},
		Summary: AuditSummary{
			DistinctSkills:      len(distinctSkills),
			TotalMemberships:    totalMemberships,
			UniqueTemplates:     len(uniqueTemplateCodes),
			PrimaryTemplates:    len(seenPrimary),
			VariantTemplates:    totalVariants,
			OrphanTemplates:     orphanTemplates,
			AcademyTopics:       len(in.Academy.Topics),
			AcademyLessons:      totalAcademyLessons,
			ErrorCount:          errCount,
			WarningCount:        warnCount,
			InfoCount:           infoCount,
			HumanApprovalStatus: "PENDING_HUMAN_REVIEW — automated structural audit only; zero human QA approvals claimed.",
		},
		Tracks:        tracks,
		GradeMatrix:   gradeMatrix,
		TrackParity:   trackParity,
		AcademyParity: acParity,
		Teaching:      teachingSummary,
		HOTS:          hotsSummary,
		Variants:      variantMappings,
		Findings:      findings,
		Skills:        skillRows,
	}
}

func severityRank(s Severity) int {
	switch s {
	case SeverityError:
		return 0
	case SeverityWarning:
		return 1
	default:
		return 2
	}
}

// hasStoryClip and hasConceptClip count authored-language media coverage using the
// direct locale key from media.json. Rendered-stage classification below uses
// LocaleText.For(locale) fallback semantics matching academy.Service.
func hasStoryClip(m AcademyLessonMedia, locale string) bool {
	return nonEmpty(m.StoryVideoURLs, locale) || nonEmpty(m.StoryYouTubeIDs, locale)
}

func hasConceptClip(m AcademyLessonMedia, locale string) bool {
	return nonEmpty(m.ConceptVideoURLs, locale) || nonEmpty(m.ConceptYouTubeIDs, locale)
}

func resolvedLocaleValue(values map[string]string, locale string) string {
	return mathengine.LocaleText{EN: values["en"], ID: values["id"]}.For(locale)
}

func hasRenderedStoryClip(m AcademyLessonMedia, locale string) bool {
	return strings.TrimSpace(resolvedLocaleValue(m.StoryVideoURLs, locale)) != "" ||
		strings.TrimSpace(resolvedLocaleValue(m.StoryYouTubeIDs, locale)) != ""
}

func hasRenderedConceptClip(m AcademyLessonMedia, locale string) bool {
	return strings.TrimSpace(resolvedLocaleValue(m.ConceptVideoURLs, locale)) != "" ||
		strings.TrimSpace(resolvedLocaleValue(m.ConceptYouTubeIDs, locale)) != ""
}

// classifyTeaching mirrors SpaceAcademyPage.tsx stage-by-stage rendering honestly.
func classifyTeaching(hasMovie, storyClip, conceptClip, hasWalkthrough bool) (storyMode, conceptMode, overallMode string, hasPlayable bool) {
	hasBothClips := storyClip && conceptClip
	effectiveMovie := hasMovie && !hasBothClips

	switch {
	case storyClip:
		storyMode = "clip"
	case effectiveMovie:
		storyMode = "movie"
	default:
		storyMode = "placeholder"
	}

	switch {
	case conceptClip:
		conceptMode = "clip"
	case effectiveMovie:
		conceptMode = "movie"
	case hasWalkthrough:
		conceptMode = "walkthrough"
	default:
		conceptMode = "placeholder"
	}

	hasPlayable = storyClip || conceptClip || hasMovie || hasWalkthrough
	switch {
	case hasBothClips:
		overallMode = "media_clip"
	case effectiveMovie:
		overallMode = "movie"
	case storyClip:
		overallMode = "story_clip_only"
	case conceptClip:
		overallMode = "concept_clip_only"
	case hasWalkthrough:
		overallMode = "walkthrough_only"
	default:
		overallMode = "placeholder_only"
	}
	return storyMode, conceptMode, overallMode, hasPlayable
}

// RenderMarkdown formats an AuditReport as a deterministic, readable Markdown document.
func RenderMarkdown(r AuditReport) string {
	tracks := r.Tracks
	if len(tracks) == 0 {
		tracks = TrackOrder
	}

	var b strings.Builder
	b.WriteString("# PlanetLogi Curriculum & Teaching Coverage Audit\n\n")
	fmt.Fprintf(&b, "> **Review Status:** %s\n\n", r.Summary.HumanApprovalStatus)

	b.WriteString("## 1. Summary\n\n")
	b.WriteString("| Metric | Value |\n|---|---:|\n")
	fmt.Fprintf(&b, "| Distinct canonical skills | %d |\n", r.Summary.DistinctSkills)
	fmt.Fprintf(&b, "| Total track memberships (skills can span multiple tracks) | %d |\n", r.Summary.TotalMemberships)
	fmt.Fprintf(&b, "| Unique registered templates | %d |\n", r.Summary.UniqueTemplates)
	fmt.Fprintf(&b, "| Primary template mappings (unique) | %d |\n", r.Summary.PrimaryTemplates)
	fmt.Fprintf(&b, "| Optional variant templates | %d |\n", r.Summary.VariantTemplates)
	fmt.Fprintf(&b, "| Orphan templates | %d |\n", r.Summary.OrphanTemplates)
	fmt.Fprintf(&b, "| Academy topics / lessons | %d / %d |\n", r.Summary.AcademyTopics, r.Summary.AcademyLessons)
	fmt.Fprintf(&b, "| Findings (ERROR / WARNING / INFO) | %d / %d / %d |\n\n", r.Summary.ErrorCount, r.Summary.WarningCount, r.Summary.InfoCount)

	b.WriteString("## 2. Reference Baseline Comparison (Non-Frozen)\n\n")
	fmt.Fprintf(&b, "- **Reference:** %s\n", r.Baseline.Label)
	fmt.Fprintf(&b, "- **Distinct skills:** expected `%d`, actual `%d` (delta `%+d`)\n",
		r.Baseline.ExpectedDistinct, r.Baseline.ActualDistinct, r.Baseline.DistinctDelta)
	fmt.Fprintf(&b, "- **Indonesian (`KURIKULUM_MERDEKA`) by grade G1–G6:** expected `%d/%d/%d/%d/%d/%d`, actual `%d/%d/%d/%d/%d/%d` (delta `%+d/%+d/%+d/%+d/%+d/%+d`)\n",
		r.Baseline.ExpectedIndonesian[0], r.Baseline.ExpectedIndonesian[1], r.Baseline.ExpectedIndonesian[2],
		r.Baseline.ExpectedIndonesian[3], r.Baseline.ExpectedIndonesian[4], r.Baseline.ExpectedIndonesian[5],
		r.Baseline.ActualIndonesian[0], r.Baseline.ActualIndonesian[1], r.Baseline.ActualIndonesian[2],
		r.Baseline.ActualIndonesian[3], r.Baseline.ActualIndonesian[4], r.Baseline.ActualIndonesian[5],
		r.Baseline.IndonesianDeltas[0], r.Baseline.IndonesianDeltas[1], r.Baseline.IndonesianDeltas[2],
		r.Baseline.IndonesianDeltas[3], r.Baseline.IndonesianDeltas[4], r.Baseline.IndonesianDeltas[5])
	fmt.Fprintf(&b, "- **Matches PR #107 snapshot:** `%v`\n", r.Baseline.MatchesReference107)
	fmt.Fprintf(&b, "- **Policy:** %s\n\n", r.Baseline.NonFrozenPolicyNotes)

	b.WriteString("## 3. Coverage Matrix by Grade × Track\n\n")
	b.WriteString("| Grade | Distinct Skills | Memberships |")
	for _, t := range tracks {
		fmt.Fprintf(&b, " %s |", shortTrackLabel(t))
	}
	b.WriteString(" Primary Tmpl | Variant Tmpl | Lessons |\n|---|---:|---:|")
	for range tracks {
		b.WriteString("---:|")
	}
	b.WriteString("---:|---:|---:|\n")
	for _, row := range r.GradeMatrix {
		fmt.Fprintf(&b, "| G%d | %d | %d |", row.Grade, row.DistinctSkills, row.TotalMemberships)
		for _, t := range tracks {
			fmt.Fprintf(&b, " %d |", row.TrackCounts[t])
		}
		fmt.Fprintf(&b, " %d | %d | %d |\n", row.PrimaryTemplates, row.VariantTemplates, row.AcademyLessons)
	}
	b.WriteString("\n")

	b.WriteString("## 4. Manifest vs Live Service Parity\n\n")
	b.WriteString("### 4.1 `training.Service` Track Parity\n\n")
	b.WriteString("| Track | Manifest Count | `training.Service` Count | Delta |\n|---|---:|---:|---:|\n")
	for _, p := range r.TrackParity {
		fmt.Fprintf(&b, "| `%s` | %d | %d | %+d |\n", p.Track, p.ManifestCount, p.TrainingCount, p.Delta)
	}
	b.WriteString("\n### 4.2 `academy.Service` Catalog Parity\n\n")
	if r.AcademyParity.Checked {
		fmt.Fprintf(&b, "- Manifest vs live `academy.Service`: topics `%d` vs `%d`, lessons `%d` vs `%d`, drift findings `%d`.\n\n",
			r.AcademyParity.ManifestTopics, r.AcademyParity.ServiceTopics,
			r.AcademyParity.ManifestLessons, r.AcademyParity.ServiceLessons,
			r.AcademyParity.DriftCount)
	} else {
		b.WriteString("- Live `academy.Service` cross-check was not supplied for this run.\n\n")
	}

	b.WriteString("## 5. Bilingual Teaching Availability (#115)\n\n")
	b.WriteString("Real video/clip entries (`academy/media.json`, plural keys `storyVideoUrls`/`conceptVideoUrls`/`storyYoutubeIds`/`conceptYoutubeIds`) are reported separately from interactive story movies (`movie/lessons/*/index.ts`), authored walkthroughs (`conceptWalkthroughs.ts`), and **static video placeholders**. Media coverage counts below use authored-language entries, while stage rendering classification resolves each locale with `LocaleText.For(locale)` EN fallback to match `academy.Service`. Video title strings and `selfCheck` items in `g1-g6-lessons.json` are **metadata only** — `SpaceAcademyPage.tsx` renders static placeholder cards when no movie, clip, or walkthrough exists, and `DoAndLearn[].WorkedSolution` is `nil` until after a student solves each drill (pre-practice worked-example fallback is open issue `#115`).\n\n")
	b.WriteString("| Metric | EN | ID |\n|---|---:|---:|\n")
	fmt.Fprintf(&b, "| Real story video/clip (`media.json`) | %d | %d |\n", r.Teaching.StoryClipEN, r.Teaching.StoryClipID)
	fmt.Fprintf(&b, "| Real concept video/clip (`media.json`) | %d | %d |\n", r.Teaching.ConceptClipEN, r.Teaching.ConceptClipID)
	fmt.Fprintf(&b, "| Both story & concept clips present | %d | %d |\n", r.Teaching.BothClipsEN, r.Teaching.BothClipsID)
	fmt.Fprintf(&b, "| Interactive story movies (`movie/lessons/*/index.ts`) | %d | %d |\n", r.Teaching.StoryMoviesEN, r.Teaching.StoryMoviesID)
	fmt.Fprintf(&b, "| Recorded movie narration MP3 sets | %d | %d |\n", r.Teaching.RecordedAudioEN, r.Teaching.RecordedAudioID)
	fmt.Fprintf(&b, "| Authored walkthroughs (`conceptWalkthroughs.ts`) | %d | %d |\n", r.Teaching.WalkthroughsEN, r.Teaching.WalkthroughsID)
	fmt.Fprintf(&b, "| Stage 1 (Story Launch) still renders placeholder | %d | %d |\n", r.Teaching.Stage1PlaceholderEN, r.Teaching.Stage1PlaceholderID)
	fmt.Fprintf(&b, "| Placeholder-only lessons (no movie/clip/walkthrough) | %d | %d |\n", r.Teaching.PlaceholderOnlyEN, r.Teaching.PlaceholderOnlyID)
	fmt.Fprintf(&b, "| Missing video-title / selfCheck metadata (or missing lesson) | %d | %d |\n\n", r.Teaching.MissingMetadataEN, r.Teaching.MissingMetadataID)

	b.WriteString("### Per-Grade Teaching Asset Mode Breakdown (EN / ID)\n\n")
	b.WriteString("Per-grade columns classify each skill into one mutually exclusive highest-priority mode (`movie` > `media_clip` > `walkthrough_only` > `placeholder_only` > `missing_lesson`); some lessons have both a movie and a walkthrough, and `walkthrough_only` lessons still render a static placeholder in Stage 1.\n\n")
	b.WriteString("| Grade | Movie | Media Clip (Full/Partial) | Walkthrough Only | Placeholder Only | Missing Metadata/Lesson |\n|---|---:|---:|---:|---:|---:|\n")
	for _, row := range r.GradeMatrix {
		fmt.Fprintf(&b, "| G%d | %d / %d | %d / %d | %d / %d | %d / %d | %d / %d |\n",
			row.Grade,
			row.WithMovieEN, row.WithMovieID,
			row.WithMediaClipEN, row.WithMediaClipID,
			row.WithWalkthroughEN, row.WithWalkthroughID,
			row.PlaceholderOnlyEN, row.PlaceholderOnlyID,
			row.MissingMetadataEN, row.MissingMetadataID)
	}
	b.WriteString("\n")

	b.WriteString("## 6. Primary vs Optional Variant Templates\n\n")
	if len(r.Variants) == 0 {
		b.WriteString("No optional variant templates detected.\n\n")
	} else {
		b.WriteString("| Grade | Skill Code | Primary Template | Optional Variant Templates |\n|---|---|---|---|\n")
		for _, v := range r.Variants {
			fmt.Fprintf(&b, "| G%d | `%s` | `%s` | %s |\n", v.Grade, v.SkillCode, v.PrimaryTemplate, joinBackticks(v.Variants))
		}
		b.WriteString("\n")
	}

	b.WriteString("## 7. HOTS Constellation Routing Audit (Separate Track)\n\n")
	fmt.Fprintf(&b, "- Quadrants: `%d`, Heuristics: `%d`\n", r.HOTS.QuadrantsCount, r.HOTS.HeuristicsCount)
	fmt.Fprintf(&b, "- Skills in `HOTS_WHEEL` track: `%d`\n", r.HOTS.TrackMemberSkills)
	fmt.Fprintf(&b, "- Skills with manifest `heuristicCode`: `%d`\n", r.HOTS.ManifestWithHeur)
	fmt.Fprintf(&b, "- Skills rendered by live `training.GetHOTSWheel()`: `%d`\n\n", r.HOTS.WheelRenderedSkills)

	b.WriteString("### Heuristic × Age Band Counts\n\n")
	b.WriteString("| Heuristic | `6-9` | `8-11` | `10-13` | `UNSPECIFIED` |\n|---|---:|---:|---:|---:|\n")
	heurKeys := make([]string, 0, len(r.HOTS.ByHeuristicAndBand))
	for k := range r.HOTS.ByHeuristicAndBand {
		heurKeys = append(heurKeys, k)
	}
	sort.Strings(heurKeys)
	for _, k := range heurKeys {
		bm := r.HOTS.ByHeuristicAndBand[k]
		fmt.Fprintf(&b, "| `%s` | %d | %d | %d | %d |\n", k, bm["6-9"], bm["8-11"], bm["10-13"], bm["UNSPECIFIED"])
	}
	b.WriteString("\n")

	if len(r.HOTS.Mismatches) > 0 {
		b.WriteString("### HOTS Routing Mismatches\n\n")
		for _, f := range r.HOTS.Mismatches {
			fmt.Fprintf(&b, "- **[%s] `%s`** (G%d): %s\n", f.Severity, f.Subject, f.Grade, f.Message)
		}
		b.WriteString("\n")
	}

	b.WriteString("## 8. Findings\n\n")
	if len(r.Findings) == 0 {
		b.WriteString("Zero findings.\n")
	} else {
		b.WriteString("| Severity | Code | Scope | Grade | Subject | Message |\n|---|---|---|---:|---|---|\n")
		for _, f := range r.Findings {
			gradeStr := "—"
			if f.Grade > 0 {
				gradeStr = fmt.Sprintf("G%d", f.Grade)
			}
			fmt.Fprintf(&b, "| %s | `%s` | %s | %s | `%s` | %s |\n",
				f.Severity, f.Code, f.Scope, gradeStr, f.Subject, f.Message)
		}
	}
	return b.String()
}

func shortTrackLabel(code string) string {
	switch code {
	case "KURIKULUM_MERDEKA":
		return "ID (`KM`)"
	case "SINGAPORE_MOE":
		return "SG (`MOE`)"
	case "CAMBRIDGE_0096":
		return "Cambridge"
	case "CHALLENGING_MATHS":
		return "Challenging"
	case "HOTS_WHEEL":
		return "HOTS"
	case "EXPLORER_SERIES":
		return "Explorer"
	default:
		return "`" + code + "`"
	}
}

func joinBackticks(items []string) string {
	wrapped := make([]string, len(items))
	for i, s := range items {
		wrapped[i] = "`" + s + "`"
	}
	return strings.Join(wrapped, ", ")
}
