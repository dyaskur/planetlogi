package main

import (
	"encoding/json"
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

// TrackOrder defines the canonical display order for PlanetLogi's 6 curriculum tracks.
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

// AcademyMediaManifest mirrors apps/api/internal/modules/academy/media.json.
type AcademyMediaManifest struct {
	Lessons map[string]AcademyLessonMedia `json:"lessons"`
}

type AcademyLessonMedia struct {
	StoryVideoURL   map[string]string `json:"storyVideoUrl"`
	ConceptVideoURL map[string]string `json:"conceptVideoUrl"`
	StoryYoutubeID  map[string]string `json:"storyYoutubeIds"`
	ConceptYoutube  map[string]string `json:"conceptYoutubeIds"`
	CaptionURL      map[string]string `json:"captionUrl"`
}

// WalkthroughCoverage captures parsed bilingual walkthrough metadata per lesson.
type WalkthroughCoverage struct {
	LessonCode string `json:"lessonCode"`
	ENCount    int    `json:"enCount"`
	IDCount    int    `json:"idCount"`
	HasEN      bool   `json:"hasEn"`
	HasID      bool   `json:"hasId"`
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
	Curricula       CurriculaManifest
	Academy         AcademyManifest
	Media           AcademyMediaManifest
	MovieLessons    map[string]bool
	AudioByLesson   map[string]map[string]bool // lessonCode -> locale -> has mp3 files
	Walkthroughs    map[string]WalkthroughCoverage
	Templates       []TemplateInfo
	TrainingSkills  []TrainingSkillInfo
	TrainingTracks  map[string]int // trackCode -> count from training.Service.ListCurricula
	HOTSWheelSkills []HOTSWheelSkill
	LessonForSkill  func(skillCode string) string // optional live academy.LessonCodeForSkill check
	Baseline        BaselineSpec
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
	FindingNoPrimaryMedia      FindingCode = "NO_PRIMARY_MEDIA"
	FindingBaselineDiff        FindingCode = "BASELINE_DIFF"
)

type Finding struct {
	Severity FindingCodeSeverity `json:"severity"`
	Code     FindingCode         `json:"code"`
	Scope    string              `json:"scope"`
	Grade    int                 `json:"grade,omitempty"`
	Track    string              `json:"track,omitempty"`
	Subject  string              `json:"subject"`
	Message  string              `json:"message"`
}

// FindingCodeSeverity aliases Severity for readability in JSON output.
type FindingCodeSeverity = Severity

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
	Grade             int            `json:"grade"`
	DistinctSkills    int            `json:"distinctSkills"`
	TotalMemberships  int            `json:"totalMemberships"`
	TrackCounts       map[string]int `json:"trackCounts"`
	PrimaryTemplates  int            `json:"primaryTemplates"`
	VariantTemplates  int            `json:"variantTemplates"`
	AcademyLessons    int            `json:"academyLessons"`
	WithMovieEN       int            `json:"withMovieEn"`
	WithMovieID       int            `json:"withMovieId"`
	WithMediaClipEN   int            `json:"withMediaClipEn"`
	WithMediaClipID   int            `json:"withMediaClipId"`
	WithWalkthroughEN int            `json:"withWalkthroughEn"`
	WithWalkthroughID int            `json:"withWalkthroughId"`
	WorkedExOnlyEN    int            `json:"workedExampleOnlyEn"`
	WorkedExOnlyID    int            `json:"workedExampleOnlyId"`
	MissingExplainEN  int            `json:"missingExplanationEn"`
	MissingExplainID  int            `json:"missingExplanationId"`
}

type TrackParityRow struct {
	Track         string `json:"track"`
	ManifestCount int    `json:"manifestCount"`
	TrainingCount int    `json:"trainingCount"`
	Delta         int    `json:"delta"`
}

type TeachingStatus struct {
	ModeEN         string `json:"modeEn"` // movie | media_clip | walkthrough | worked_example_only | missing
	ModeID         string `json:"modeId"`
	HasRealVideoEN bool   `json:"hasRealVideoEn"`
	HasRealVideoID bool   `json:"hasRealVideoId"`
	HasRecordedEN  bool   `json:"hasRecordedAudioEn"`
	HasRecordedID  bool   `json:"hasRecordedAudioId"`
	HasStoryMovie  bool   `json:"hasStoryMovie"`
	HasWalkthrough bool   `json:"hasWalkthrough"`
	HasExplanation bool   `json:"hasExplanation"`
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
	TotalLessons       int `json:"totalLessons"`
	RealVideoClipEN    int `json:"realVideoClipEn"`
	RealVideoClipID    int `json:"realVideoClipId"`
	StoryMoviesEN      int `json:"storyMoviesEn"`
	StoryMoviesID      int `json:"storyMoviesId"`
	RecordedAudioEN    int `json:"recordedAudioEn"`
	RecordedAudioID    int `json:"recordedAudioId"`
	WalkthroughsEN     int `json:"walkthroughsEn"`
	WalkthroughsID     int `json:"walkthroughsId"`
	WorkedExOnlyEN     int `json:"workedExampleOnlyEn"`
	WorkedExOnlyID     int `json:"workedExampleOnlyId"`
	MissingExplainEN   int `json:"missingExplanationEn"`
	MissingExplainID   int `json:"missingExplanationId"`
	LessonsNoPrimMedia int `json:"lessonsNoPrimaryMedia"`
}

type AuditSummary struct {
	DistinctSkills      int    `json:"distinctSkills"`
	TotalMemberships    int    `json:"totalMemberships"`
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
	Baseline    BaselineComparison `json:"baseline"`
	Summary     AuditSummary       `json:"summary"`
	GradeMatrix []GradeTrackRow    `json:"gradeMatrix"`
	TrackParity []TrackParityRow   `json:"trackParity"`
	Teaching    TeachingSummary    `json:"teaching"`
	HOTS        HOTSAuditSummary   `json:"hots"`
	Variants    []VariantMapping   `json:"variants"`
	Findings    []Finding          `json:"findings"`
	Skills      []SkillAuditRow    `json:"skills"`
}

type VariantMapping struct {
	SkillCode       string   `json:"skillCode"`
	Grade           int      `json:"grade"`
	PrimaryTemplate string   `json:"primaryTemplate"`
	Variants        []string `json:"variants"`
}

// LoadRepoInputs reads all manifests and live Go service registries from repoRoot without modifying any file.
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

	movieFile := filepath.Join(repoRoot, "apps", "web", "src", "routes", "$locale", "academy", "movie", "lessonMovies.ts")
	movies, err := ParseMovieLessons(movieFile)
	if err != nil {
		return in, fmt.Errorf("parse lessonMovies.ts: %w", err)
	}
	in.MovieLessons = movies

	wtFile := filepath.Join(repoRoot, "apps", "web", "src", "routes", "$locale", "academy", "conceptWalkthroughs.ts")
	wts, err := ParseWalkthroughCoverage(wtFile)
	if err != nil {
		return in, fmt.Errorf("parse conceptWalkthroughs.ts: %w", err)
	}
	in.Walkthroughs = wts

	audioRoot := filepath.Join(repoRoot, "apps", "web", "public", "audio", "movies")
	in.AudioByLesson = scanRecordedAudio(audioRoot)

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

var movieListRE = regexp.MustCompile(`MOVIE_LESSONS\s*=\s*\[([^\]]*)\]`)
var quotedStrRE = regexp.MustCompile(`"([a-z0-9-]+)"`)

// ParseMovieLessons extracts registered story movie lesson codes from lessonMovies.ts.
func ParseMovieLessons(path string) (map[string]bool, error) {
	raw, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	out := make(map[string]bool)
	m := movieListRE.FindSubmatch(raw)
	if len(m) < 2 {
		return out, fmt.Errorf("MOVIE_LESSONS array not found in %s", path)
	}
	for _, sm := range quotedStrRE.FindAllSubmatch(m[1], -1) {
		out[string(sm[1])] = true
	}
	return out, nil
}

var wtKeyRE = regexp.MustCompile(`(?m)^  "([a-z0-9-]+)": \{`)
var enFieldRE = regexp.MustCompile(`\ben:\s*"([^"]*)"`)
var idFieldRE = regexp.MustCompile(`\bid:\s*"([^"]*)"`)

// ParseWalkthroughCoverage extracts lesson walkthrough codes and non-empty EN/ID counts.
func ParseWalkthroughCoverage(path string) (map[string]WalkthroughCoverage, error) {
	raw, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	text := string(raw)
	matches := wtKeyRE.FindAllStringSubmatchIndex(text, -1)
	out := make(map[string]WalkthroughCoverage, len(matches))
	for i, idx := range matches {
		code := text[idx[2]:idx[3]]
		start := idx[1]
		end := len(text)
		if i+1 < len(matches) {
			end = matches[i+1][0]
		}
		block := text[start:end]
		enCount := 0
		for _, sm := range enFieldRE.FindAllStringSubmatch(block, -1) {
			if strings.TrimSpace(sm[1]) != "" {
				enCount++
			}
		}
		idCount := 0
		for _, sm := range idFieldRE.FindAllStringSubmatch(block, -1) {
			if strings.TrimSpace(sm[1]) != "" {
				idCount++
			}
		}
		out[code] = WalkthroughCoverage{
			LessonCode: code,
			ENCount:    enCount,
			IDCount:    idCount,
			HasEN:      enCount > 0,
			HasID:      idCount > 0,
		}
	}
	return out, nil
}

func scanRecordedAudio(audioRoot string) map[string]map[string]bool {
	out := make(map[string]map[string]bool)
	entries, err := os.ReadDir(audioRoot)
	if err != nil {
		return out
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
				continue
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
	return out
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

// RunAudit executes all structural, mapping, HOTS, teaching-availability, and baseline checks.
func RunAudit(in AuditInputs) AuditReport {
	var findings []Finding
	skillIssues := make(map[string][]string)

	addFinding := func(sev Severity, code FindingCode, scope string, grade int, track, subject, msg string) {
		findings = append(findings, Finding{
			Severity: sev,
			Code:     code,
			Scope:    scope,
			Grade:    grade,
			Track:    track,
			Subject:  subject,
			Message:  msg,
		})
		if scope == "skill" || scope == "lesson" || scope == "hots" {
			skillIssues[subject] = append(skillIssues[subject], string(code))
		}
	}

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
	for _, tmpl := range in.Templates {
		if _, dup := tmplByCode[tmpl.Code]; dup {
			addFinding(SeverityError, FindingDuplicateMembership, "template", tmpl.Grade, "", tmpl.Code,
				fmt.Sprintf("duplicate mathengine template code %q", tmpl.Code))
			continue
		}
		tmplByCode[tmpl.Code] = tmpl
		tmplsBySkill[tmpl.SkillCode] = append(tmplsBySkill[tmpl.SkillCode], tmpl)
	}

	// 5. Index curricula skills (detect duplicates, wrong grades, missing translations, track dupes).
	skillByCode := make(map[string]ManifestSkill, len(in.Curricula.Skills))
	distinctSkills := make([]ManifestSkill, 0, len(in.Curricula.Skills))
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
		} else if tmpl, ok := tmplByCode[sk.TemplateCode]; !ok {
			addFinding(SeverityError, FindingMissingMapping, "skill", sk.Grade, "", sk.Code,
				fmt.Sprintf("skill %q primary templateCode %q not found in mathengine registry", sk.Code, sk.TemplateCode))
		} else {
			if tmpl.Grade != sk.Grade {
				addFinding(SeverityError, FindingWrongGrade, "skill", sk.Grade, "", sk.Code,
					fmt.Sprintf("skill %q grade %d does not match template %q grade %d", sk.Code, sk.Grade, tmpl.Code, tmpl.Grade))
			}
			if tmpl.SkillCode != sk.Code {
				addFinding(SeverityError, FindingMismatchedKey, "skill", sk.Grade, "", sk.Code,
					fmt.Sprintf("skill %q primary template %q belongs to skill %q", sk.Code, tmpl.Code, tmpl.SkillCode))
			}
		}
	}

	// Check orphan templates (templates whose skillCode is absent from curricula manifest).
	orphanTemplates := 0
	for _, tmpl := range in.Templates {
		if _, ok := skillByCode[tmpl.SkillCode]; !ok {
			orphanTemplates++
			addFinding(SeverityError, FindingMissingMapping, "template", tmpl.Grade, "", tmpl.Code,
				fmt.Sprintf("mathengine template %q references unknown skill %q", tmpl.Code, tmpl.SkillCode))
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
		if sk, ok := skillByCode[tr.Code]; !ok {
			addFinding(SeverityError, FindingMissingMapping, "training", tr.Grade, "", tr.Code,
				fmt.Sprintf("training catalog contains skill %q absent from curricula manifest", tr.Code))
		} else {
			if tr.Grade != sk.Grade {
				addFinding(SeverityError, FindingWrongGrade, "training", sk.Grade, "", sk.Code,
					fmt.Sprintf("training skill %q grade %d differs from curricula manifest grade %d", sk.Code, tr.Grade, sk.Grade))
			}
			if tr.TemplateCode != sk.TemplateCode {
				addFinding(SeverityError, FindingMismatchedKey, "training", sk.Grade, "", sk.Code,
					fmt.Sprintf("training skill %q templateCode %q differs from curricula manifest %q", sk.Code, tr.TemplateCode, sk.TemplateCode))
			}
			if tr.TopicCode != sk.TopicCode {
				addFinding(SeverityError, FindingMismatchedKey, "training", sk.Grade, "", sk.Code,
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

	// 7. Validate Academy topics & lessons (duplicates, wrong grades, translations, explanations, joins).
	seenAcademyTopics := make(map[string]bool)
	seenLessonCodes := make(map[string]bool)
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
				addFinding(SeverityError, FindingDuplicateMembership, "lesson", tp.Grade, "", ls.Code,
					fmt.Sprintf("duplicate academy lesson code %q", ls.Code))
			}
			seenLessonCodes[ls.Code] = true
			lessonsBySkill[ls.SkillCode] = append(lessonsBySkill[ls.SkillCode], lessonRef{topic: tp, lesson: ls})

			if !nonEmpty(ls.Translations, "en") || !nonEmpty(ls.Translations, "id") {
				addFinding(SeverityError, FindingMissingTranslation, "lesson", tp.Grade, "", ls.Code,
					fmt.Sprintf("lesson %q is missing EN or ID title translation", ls.Code))
			}
			if !nonEmpty(ls.StoryVideo, "en") || !nonEmpty(ls.StoryVideo, "id") {
				addFinding(SeverityError, FindingMissingExplanation, "lesson", tp.Grade, "", ls.Code,
					fmt.Sprintf("lesson %q is missing EN or ID storyVideo description", ls.Code))
			}
			if !nonEmpty(ls.ConceptVideo, "en") || !nonEmpty(ls.ConceptVideo, "id") {
				addFinding(SeverityError, FindingMissingExplanation, "lesson", tp.Grade, "", ls.Code,
					fmt.Sprintf("lesson %q is missing EN or ID conceptVideo explanation", ls.Code))
			}
			if len(ls.SelfCheck) == 0 {
				addFinding(SeverityError, FindingMissingExplanation, "lesson", tp.Grade, "", ls.Code,
					fmt.Sprintf("lesson %q has no selfCheck items", ls.Code))
			} else {
				seenSC := make(map[string]bool)
				for _, sc := range ls.SelfCheck {
					if seenSC[sc.Key] {
						addFinding(SeverityError, FindingDuplicateMembership, "lesson", tp.Grade, "", ls.Code,
							fmt.Sprintf("lesson %q has duplicate selfCheck key %q", ls.Code, sc.Key))
					}
					seenSC[sc.Key] = true
					if strings.TrimSpace(sc.EN) == "" || strings.TrimSpace(sc.ID) == "" {
						addFinding(SeverityError, FindingMissingTranslation, "lesson", tp.Grade, "", ls.Code,
							fmt.Sprintf("lesson %q selfCheck %q is missing EN or ID text", ls.Code, sc.Key))
					}
				}
			}

			sk, ok := skillByCode[ls.SkillCode]
			if !ok {
				addFinding(SeverityError, FindingMissingMapping, "lesson", tp.Grade, "", ls.Code,
					fmt.Sprintf("lesson %q references unknown skill %q", ls.Code, ls.SkillCode))
			} else {
				if sk.Grade != tp.Grade {
					addFinding(SeverityError, FindingWrongGrade, "lesson", tp.Grade, "", ls.Code,
						fmt.Sprintf("lesson %q in topic %q (grade %d) maps to skill %q (grade %d)", ls.Code, tp.Code, tp.Grade, sk.Code, sk.Grade))
				}
				if ls.TemplateCode != sk.TemplateCode {
					addFinding(SeverityError, FindingMismatchedKey, "lesson", tp.Grade, "", ls.Code,
						fmt.Sprintf("lesson %q templateCode %q differs from skill %q primary templateCode %q", ls.Code, ls.TemplateCode, sk.Code, sk.TemplateCode))
				}
			}
			if _, ok := tmplByCode[ls.TemplateCode]; !ok {
				addFinding(SeverityError, FindingMissingMapping, "lesson", tp.Grade, "", ls.Code,
					fmt.Sprintf("lesson %q references unknown templateCode %q", ls.Code, ls.TemplateCode))
			}
		}
	}

	// Detect walkthrough translation imbalances.
	for code, wt := range in.Walkthroughs {
		if !wt.HasEN || !wt.HasID || wt.ENCount != wt.IDCount {
			addFinding(SeverityError, FindingMissingTranslation, "lesson", 0, "", code,
				fmt.Sprintf("walkthrough %q has unbalanced EN/ID strings (en=%d, id=%d)", code, wt.ENCount, wt.IDCount))
		}
		if !seenLessonCodes[code] {
			addFinding(SeverityWarning, FindingMissingMapping, "lesson", 0, "", code,
				fmt.Sprintf("walkthrough %q does not match any academy lesson code", code))
		}
	}
	for code := range in.MovieLessons {
		if !seenLessonCodes[code] {
			addFinding(SeverityWarning, FindingMissingMapping, "lesson", 0, "", code,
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
		skillIssues[subject] = append(skillIssues[subject], string(code))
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
		_, inWheel := wheelSet[sk.Code]

		if inTrack {
			hotsSummary.TrackMemberSkills++
		}
		if hasHeur {
			hotsSummary.ManifestWithHeur++
		}
		if !inTrack && !hasHeur && !isHOTSCat && tmpl.RuntimeHeuristicCode == "" {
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
			} else {
				heurKey = "MISSING"
			}
		}
		if hotsSummary.ByHeuristicAndBand[heurKey] == nil {
			hotsSummary.ByHeuristicAndBand[heurKey] = make(map[string]int)
		}
		hotsSummary.ByHeuristicAndBand[heurKey][band]++

		if inTrack && !hasHeur {
			detail := "manifest heuristicCode is empty"
			if tmpl.RuntimeHeuristicCode != "" {
				detail = fmt.Sprintf("manifest & TemplateMeta heuristicCode empty, though Generate() emits %q", tmpl.RuntimeHeuristicCode)
			}
			addHOTSFinding(SeverityError, FindingHOTSRoutingMismatch, sk.Grade, sk.Code,
				fmt.Sprintf("skill %q is in HOTS_WHEEL but %s (excluded from HOTS wheel)", sk.Code, detail))
		}
		if hasHeur {
			if _, ok := validHeuristics[sk.HeuristicCode]; !ok {
				addHOTSFinding(SeverityError, FindingHOTSRoutingMismatch, sk.Grade, sk.Code,
					fmt.Sprintf("skill %q references unknown heuristicCode %q", sk.Code, sk.HeuristicCode))
			}
			if !inTrack {
				addHOTSFinding(SeverityWarning, FindingHOTSRoutingMismatch, sk.Grade, sk.Code,
					fmt.Sprintf("skill %q has heuristicCode %q but is not a member of HOTS_WHEEL", sk.Code, sk.HeuristicCode))
			}
		}
		if inTrack && !isValidAgeBand(sk.AgeBand) {
			addHOTSFinding(SeverityError, FindingHOTSRoutingMismatch, sk.Grade, sk.Code,
				fmt.Sprintf("skill %q is in HOTS_WHEEL but has invalid/missing ageBand %q", sk.Code, sk.AgeBand))
		}
		if len(in.HOTSWheelSkills) > 0 && inTrack && !inWheel {
			addHOTSFinding(SeverityError, FindingHOTSRoutingMismatch, sk.Grade, sk.Code,
				fmt.Sprintf("skill %q is in HOTS_WHEEL but missing from live training.GetHOTSWheel()", sk.Code))
		}
		if len(in.HOTSWheelSkills) > 0 && !inTrack && inWheel {
			addHOTSFinding(SeverityWarning, FindingHOTSRoutingMismatch, sk.Grade, sk.Code,
				fmt.Sprintf("skill %q appears in live training.GetHOTSWheel() but is not in HOTS_WHEEL track", sk.Code))
		}
		if tmpl.RuntimeHeuristicCode != "" && sk.HeuristicCode != "" && tmpl.RuntimeHeuristicCode != sk.HeuristicCode {
			addHOTSFinding(SeverityError, FindingHOTSRoutingMismatch, sk.Grade, sk.Code,
				fmt.Sprintf("skill %q manifest heuristicCode %q differs from runtime Generate() %q", sk.Code, sk.HeuristicCode, tmpl.RuntimeHeuristicCode))
		}
	}
	hotsSummary.Mismatches = hotsMismatches

	// 9. Build per-grade matrix, primary vs variant list, and bilingual teaching availability (#115).
	rowsByGrade := make(map[int]*GradeTrackRow, 6)
	for g := 1; g <= 6; g++ {
		tc := make(map[string]int, len(TrackOrder))
		for _, t := range TrackOrder {
			tc[t] = 0
		}
		rowsByGrade[g] = &GradeTrackRow{Grade: g, TrackCounts: tc}
	}

	var teachingSummary TeachingSummary
	var skillRows []SkillAuditRow
	var variantMappings []VariantMapping
	totalMemberships := 0
	totalPrimary := 0
	totalVariants := 0
	manifestTrackCounts := make(map[string]int, len(TrackOrder))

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
		for _, tmpl := range tmplsBySkill[sk.Code] {
			if tmpl.Code != sk.TemplateCode {
				variants = append(variants, tmpl.Code)
			}
		}
		sort.Strings(variants)
		if sk.TemplateCode != "" {
			if _, ok := tmplByCode[sk.TemplateCode]; ok {
				totalPrimary++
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
			teaching.ModeEN = "missing"
			teaching.ModeID = "missing"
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
					addFinding(SeverityError, FindingMismatchedKey, "lesson", sk.Grade, "", sk.Code,
						fmt.Sprintf("academy.LessonCodeForSkill(%q)=%q differs from manifest lesson %q", sk.Code, liveCode, lessonCode))
				}
			}

			mediaEntry := in.Media.Lessons[lessonCode]
			hasClipEN := hasMediaClip(mediaEntry, "en")
			hasClipID := hasMediaClip(mediaEntry, "id")
			hasMovie := in.MovieLessons[lessonCode]
			wt, hasWT := in.Walkthroughs[lessonCode]
			hasWTEN := hasWT && wt.HasEN
			hasWTID := hasWT && wt.HasID
			hasExplainEN := nonEmpty(primaryLesson.ConceptVideo, "en") && nonEmpty(primaryLesson.StoryVideo, "en") && len(primaryLesson.SelfCheck) > 0
			hasExplainID := nonEmpty(primaryLesson.ConceptVideo, "id") && nonEmpty(primaryLesson.StoryVideo, "id") && len(primaryLesson.SelfCheck) > 0

			audioLoc := in.AudioByLesson[lessonCode]
			teaching = TeachingStatus{
				HasRealVideoEN: hasClipEN,
				HasRealVideoID: hasClipID,
				HasRecordedEN:  audioLoc["en"],
				HasRecordedID:  audioLoc["id"],
				HasStoryMovie:  hasMovie,
				HasWalkthrough: hasWTEN && hasWTID,
				HasExplanation: hasExplainEN && hasExplainID,
				ModeEN:         classifyTeachingMode(hasMovie, hasClipEN, hasWTEN, hasExplainEN),
				ModeID:         classifyTeachingMode(hasMovie, hasClipID, hasWTID, hasExplainID),
			}

			teachingSummary.TotalLessons++
			if hasClipEN {
				teachingSummary.RealVideoClipEN++
			}
			if hasClipID {
				teachingSummary.RealVideoClipID++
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
			if teaching.ModeEN == "worked_example_only" {
				teachingSummary.WorkedExOnlyEN++
			}
			if teaching.ModeID == "worked_example_only" {
				teachingSummary.WorkedExOnlyID++
			}
			if teaching.ModeEN == "missing" {
				teachingSummary.MissingExplainEN++
			}
			if teaching.ModeID == "missing" {
				teachingSummary.MissingExplainID++
			}
			if !hasMovie && !hasClipEN && !hasClipID && !hasWTEN && !hasWTID {
				teachingSummary.LessonsNoPrimMedia++
			}
		}

		if isValidGrade(sk.Grade) {
			row := rowsByGrade[sk.Grade]
			row.DistinctSkills++
			if sk.TemplateCode != "" {
				if _, ok := tmplByCode[sk.TemplateCode]; ok {
					row.PrimaryTemplates++
				}
			}
			row.VariantTemplates += len(variants)
			if len(refs) > 0 {
				row.AcademyLessons++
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
			switch teaching.ModeEN {
			case "movie":
				row.WithMovieEN++
			case "media_clip":
				row.WithMediaClipEN++
			case "walkthrough":
				row.WithWalkthroughEN++
			case "worked_example_only":
				row.WorkedExOnlyEN++
			default:
				row.MissingExplainEN++
			}
			switch teaching.ModeID {
			case "movie":
				row.WithMovieID++
			case "media_clip":
				row.WithMediaClipID++
			case "walkthrough":
				row.WithWalkthroughID++
			case "worked_example_only":
				row.WorkedExOnlyID++
			default:
				row.MissingExplainID++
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

	// Track parity vs live training.Service.
	var trackParity []TrackParityRow
	for _, t := range TrackOrder {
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

	// Baseline comparison (non-frozen: records diffs as INFO without failing!).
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

	if teachingSummary.LessonsNoPrimMedia > 0 {
		addFinding(SeverityInfo, FindingNoPrimaryMedia, "teaching", 0, "", "academy",
			fmt.Sprintf("%d/%d Academy lessons have no interactive movie, media clip, or walkthrough (worked-example fallback only; real video clips: EN=%d, ID=%d)",
				teachingSummary.LessonsNoPrimMedia, teachingSummary.TotalLessons, teachingSummary.RealVideoClipEN, teachingSummary.RealVideoClipID))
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
			PrimaryTemplates:    totalPrimary,
			VariantTemplates:    totalVariants,
			OrphanTemplates:     orphanTemplates,
			AcademyTopics:       len(in.Academy.Topics),
			AcademyLessons:      totalAcademyLessons,
			ErrorCount:          errCount,
			WarningCount:        warnCount,
			InfoCount:           infoCount,
			HumanApprovalStatus: "PENDING_HUMAN_REVIEW — automated structural audit only; zero human QA approvals claimed.",
		},
		GradeMatrix: gradeMatrix,
		TrackParity: trackParity,
		Teaching:    teachingSummary,
		HOTS:        hotsSummary,
		Variants:    variantMappings,
		Findings:    findings,
		Skills:      skillRows,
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

func hasMediaClip(m AcademyLessonMedia, locale string) bool {
	return nonEmpty(m.StoryVideoURL, locale) ||
		nonEmpty(m.ConceptVideoURL, locale) ||
		nonEmpty(m.StoryYoutubeID, locale) ||
		nonEmpty(m.ConceptYoutube, locale)
}

func classifyTeachingMode(hasMovie, hasClip, hasWalkthrough, hasExplain bool) string {
	if !hasExplain {
		return "missing"
	}
	if hasMovie {
		return "movie"
	}
	if hasClip {
		return "media_clip"
	}
	if hasWalkthrough {
		return "walkthrough"
	}
	return "worked_example_only"
}

// RenderMarkdown formats an AuditReport as a deterministic, readable Markdown document.
func RenderMarkdown(r AuditReport) string {
	var b strings.Builder
	b.WriteString("# PlanetLogi Curriculum & Teaching Coverage Audit\n\n")
	fmt.Fprintf(&b, "> **Review Status:** %s\n\n", r.Summary.HumanApprovalStatus)

	b.WriteString("## 1. Summary\n\n")
	b.WriteString("| Metric | Value |\n|---|---:|\n")
	fmt.Fprintf(&b, "| Distinct canonical skills | %d |\n", r.Summary.DistinctSkills)
	fmt.Fprintf(&b, "| Total track memberships (skills can span multiple tracks) | %d |\n", r.Summary.TotalMemberships)
	fmt.Fprintf(&b, "| Primary template mappings | %d |\n", r.Summary.PrimaryTemplates)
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
	b.WriteString("| Grade | Distinct Skills | Memberships | ID (`KM`) | SG (`MOE`) | Cambridge | Challenging | HOTS | Explorer | Primary Tmpl | Variant Tmpl | Lessons |\n")
	b.WriteString("|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|\n")
	for _, row := range r.GradeMatrix {
		fmt.Fprintf(&b, "| G%d | %d | %d | %d | %d | %d | %d | %d | %d | %d | %d | %d |\n",
			row.Grade, row.DistinctSkills, row.TotalMemberships,
			row.TrackCounts["KURIKULUM_MERDEKA"], row.TrackCounts["SINGAPORE_MOE"], row.TrackCounts["CAMBRIDGE_0096"],
			row.TrackCounts["CHALLENGING_MATHS"], row.TrackCounts["HOTS_WHEEL"], row.TrackCounts["EXPLORER_SERIES"],
			row.PrimaryTemplates, row.VariantTemplates, row.AcademyLessons)
	}
	b.WriteString("\n")

	b.WriteString("## 4. Manifest vs Live `training.Service` Track Parity\n\n")
	b.WriteString("| Track | Manifest Count | `training.Service` Count | Delta |\n|---|---:|---:|---:|\n")
	for _, p := range r.TrackParity {
		fmt.Fprintf(&b, "| `%s` | %d | %d | %+d |\n", p.Track, p.ManifestCount, p.TrainingCount, p.Delta)
	}
	b.WriteString("\n")

	b.WriteString("## 5. Bilingual Teaching Availability (#115)\n\n")
	b.WriteString("Real video/clip coverage (`academy/media.json`) is reported separately from interactive story movies (`lessonMovies.ts`), authored walkthroughs (`conceptWalkthroughs.ts`), and worked-example fallback. Note: per-grade mode counts pick the highest-priority available mode (`movie` > `media_clip` > `walkthrough` > `worked_example_only` > `missing`), while totals above count every lesson having each asset type (some lessons have both a movie and a walkthrough).\n\n")
	b.WriteString("| Metric | EN | ID |\n|---|---:|---:|\n")
	fmt.Fprintf(&b, "| Real video/clip (`media.json`) | %d | %d |\n", r.Teaching.RealVideoClipEN, r.Teaching.RealVideoClipID)
	fmt.Fprintf(&b, "| Interactive story movies (`lessonMovies.ts`) | %d | %d |\n", r.Teaching.StoryMoviesEN, r.Teaching.StoryMoviesID)
	fmt.Fprintf(&b, "| Recorded movie narration MP3 sets | %d | %d |\n", r.Teaching.RecordedAudioEN, r.Teaching.RecordedAudioID)
	fmt.Fprintf(&b, "| Authored walkthroughs (`conceptWalkthroughs.ts`) | %d | %d |\n", r.Teaching.WalkthroughsEN, r.Teaching.WalkthroughsID)
	fmt.Fprintf(&b, "| Worked-example fallback only (no movie/clip/walkthrough) | %d | %d |\n", r.Teaching.WorkedExOnlyEN, r.Teaching.WorkedExOnlyID)
	fmt.Fprintf(&b, "| Missing bilingual explanation metadata | %d | %d |\n\n", r.Teaching.MissingExplainEN, r.Teaching.MissingExplainID)

	b.WriteString("### Per-Grade Teaching Mode Breakdown (EN / ID)\n\n")
	b.WriteString("| Grade | Movie | Media Clip | Walkthrough | Worked-Example Only | Missing Explanation |\n|---|---:|---:|---:|---:|---:|\n")
	for _, row := range r.GradeMatrix {
		fmt.Fprintf(&b, "| G%d | %d / %d | %d / %d | %d / %d | %d / %d | %d / %d |\n",
			row.Grade,
			row.WithMovieEN, row.WithMovieID,
			row.WithMediaClipEN, row.WithMediaClipID,
			row.WithWalkthroughEN, row.WithWalkthroughID,
			row.WorkedExOnlyEN, row.WorkedExOnlyID,
			row.MissingExplainEN, row.MissingExplainID)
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

func joinBackticks(items []string) string {
	wrapped := make([]string, len(items))
	for i, s := range items {
		wrapped[i] = "`" + s + "`"
	}
	return strings.Join(wrapped, ", ")
}
