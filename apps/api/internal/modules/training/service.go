package training

import (
	"context"
	"crypto/rand"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/http"
	"sort"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/academy"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/auth"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/mistakes"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/economy"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/reqguard"
	"github.com/dyaskur/planetlogi/apps/api/internal/practicebank"
)

type ProficiencyTier string

const (
	TierIncomplete ProficiencyTier = "INCOMPLETE"
	TierBeginning  ProficiencyTier = "BEGINNING"
	TierCompetent  ProficiencyTier = "COMPETENT"
	TierMastery    ProficiencyTier = "MASTERY"
)

const (
	MinBenchmarkAttemptsPerStudent = 10
	MinBenchmarkQualifyingStudents = 50
	BenchmarkMaxAge                = 48 * time.Hour
)

type CurriculumSummary struct {
	Code        string `json:"code"`
	Name        string `json:"name"`
	Description string `json:"description"`
	SkillCount  int    `json:"skillCount"`
}

type SkillView struct {
	Code             string          `json:"code"`
	Name             string          `json:"name"`
	Grade            int             `json:"grade"`
	TopicCode        string          `json:"topicCode"`
	TopicName        string          `json:"topicName"`
	Curricula        []string        `json:"curricula"`
	Category         string          `json:"category"`
	Difficulty       int             `json:"difficulty"`
	HeuristicCode    string          `json:"heuristicCode,omitempty"`
	AgeBand          string          `json:"ageBand,omitempty"`
	TemplateCode     string          `json:"templateCode"`
	NationalAvgPct   *int            `json:"nationalAvgPct"`
	AttemptsCount    int             `json:"attemptsCount"`
	CorrectCount     int             `json:"correctCount"`
	ProficiencyPct   int             `json:"proficiencyPct"`
	ProficiencyTier  ProficiencyTier `json:"proficiencyTier"`
	BestSessionScore int             `json:"bestSessionScore"`
	BestStars        int             `json:"bestStars"`
	HasFullSession   bool            `json:"hasFullSession" doc:"True once a 10-question Galaxy Training session was finished, so a best score of 0 is a real result"`
}

type HeuristicNode struct {
	Code       string      `json:"code"`
	Name       string      `json:"name"`
	SkillCount int         `json:"skillCount"`
	Skills     []SkillView `json:"skills"`
}

type HOTSQuadrant struct {
	Code       string          `json:"code"`
	Name       string          `json:"name"`
	Heuristics []HeuristicNode `json:"heuristics"`
}

type PracticeRecommendation struct {
	Reason             AdaptiveReason `json:"reason"`
	Difficulty         int            `json:"difficulty"`
	Adjusted           bool           `json:"adjusted"`
	TutorialHint       bool           `json:"tutorialHint"`
	TutorialLessonCode string         `json:"tutorialLessonCode,omitempty"`
}

type PracticeSession struct {
	SessionID         string                        `json:"sessionId"`
	SkillCode         string                        `json:"skillCode"`
	SkillName         string                        `json:"skillName"`
	Questions         []mathengine.RenderedQuestion `json:"questions"`
	Answered          int                           `json:"answered"`
	AnsweredIndexes   []int                         `json:"answeredIndexes,omitempty"`
	Correct           int                           `json:"correct"`
	StarsEarned       int                           `json:"starsEarned"`
	BookmarkedIndexes []int                         `json:"bookmarkedIndexes,omitempty"`
	Recommendation    *PracticeRecommendation       `json:"recommendation,omitempty"`

	// firstAnswer is set when a submission hit a question that was already
	// answered: the answer that counts, not the one that was just sent.
	firstAnswer map[string]string
}

type skillCatalogEntry struct {
	code          string
	grade         int
	topicCode     string
	topicName     mathengine.LocaleText
	curricula     []string
	category      string
	difficulty    int
	heuristicCode string
	ageBand       string
	templateCode  string
	name          mathengine.LocaleText
	order         int
}

type skillStat struct {
	recentWindow     []bool // max 20 recent valid attempts
	bestSessionScore int
	bestStars        int
	hasFullSession   bool // a 10-question session was finished, even with 0 correct
}

// noSessionScore marks an answer that did not finish a 10-question session, so it
// never counts as a session result of 0.
const noSessionScore = -1

type activePractice struct {
	curated          map[int]*practicebank.Item
	sequence         uint64
	resumeEligible   bool
	sessionID        string
	studentID        string
	skillCode        string
	templateCode     string
	generatorVersion int
	seeds            []int64
	answered         map[int]bool
	bookmarked       map[int]bool
	submitted        map[int]map[string]string
	correct          int
}

type Service struct {
	mu               sync.Mutex
	ledger           economy.Ledger
	pool             *pgxpool.Pool
	catalog          []skillCatalogEntry
	stats            map[string]map[string]*skillStat // studentID -> skillCode -> stat
	receipts         map[[2]string]struct{}           // (studentID, attemptID), for in-memory students
	sessions         map[string]*activePractice
	speedDrills      map[string]*speedDrillState
	weeklyGoals      map[string]weeklyGoalConfig
	weeklyProgress   map[string]map[string]*weeklyDayRecord
	studentTimezones map[string]string
	studentTZLookup  func(ctx context.Context, studentID string) string
	reviewSchedules  map[string]map[string]*ReviewSchedule
	reviewReceipts   map[[2]string]struct{}
	mistakeRefs      MistakeReferenceSource
	nextSeq          atomic.Int64
	nowClock         func() time.Time
	beforeMemLock    func() // test hook invoked after pre-lock ctx.Err() check, before s.mu.Lock()
}

func NewService(ledger economy.Ledger) *Service {
	svc := &Service{
		ledger:           ledger,
		catalog:          buildDefaultCatalog(),
		stats:            make(map[string]map[string]*skillStat),
		receipts:         make(map[[2]string]struct{}),
		sessions:         make(map[string]*activePractice),
		speedDrills:      make(map[string]*speedDrillState),
		weeklyGoals:      make(map[string]weeklyGoalConfig),
		weeklyProgress:   make(map[string]map[string]*weeklyDayRecord),
		studentTimezones: make(map[string]string),
		reviewSchedules:  make(map[string]map[string]*ReviewSchedule),
		reviewReceipts:   make(map[[2]string]struct{}),
		nowClock:         time.Now,
	}
	svc.nextSeq.Store(1000)
	return svc
}

func StarsForScore(scoreOutOf10 int) int {
	switch {
	case scoreOutOf10 >= 9:
		return 3
	case scoreOutOf10 >= 6:
		return 2
	case scoreOutOf10 >= 4:
		return 1
	default:
		return 0
	}
}

// roundedPct is the one rule for the share of correct answers: 6 of 7 is 86%.
func roundedPct(correct, total int) int {
	return (correct*200 + total) / (2 * total)
}

func ComputeProficiency(window []bool) (pct int, tier ProficiencyTier) {
	if len(window) == 0 {
		return 0, TierIncomplete
	}
	correct := 0
	for _, ok := range window {
		if ok {
			correct++
		}
	}
	pct = roundedPct(correct, len(window))
	if len(window) < 10 {
		return pct, TierIncomplete
	}
	switch {
	case pct >= 80:
		return pct, TierMastery
	case pct >= 60:
		return pct, TierCompetent
	default:
		return pct, TierBeginning
	}
}

func (s *Service) ListCurricula(locale string) []CurriculumSummary {
	defs := []struct {
		code string
		name mathengine.LocaleText
		desc mathengine.LocaleText
	}{
		{"KURIKULUM_MERDEKA", mathengine.LocaleText{EN: "Kurikulum Merdeka (Indonesia)", ID: "Kurikulum Merdeka (SD)"}, mathengine.LocaleText{EN: "National elementary curriculum Fase A, B, and C.", ID: "Kurikulum SD nasional Fase A, B, dan C."}},
		{"SINGAPORE_MOE", mathengine.LocaleText{EN: "Singapore Math MOE", ID: "Matematika Singapura (MOE)"}, mathengine.LocaleText{EN: "CPA & Bar Model mastery tracks across Grades 1–6.", ID: "Jalur penguasaan CPA & Model Batang SD 1–6."}},
		{"CAMBRIDGE_0096", mathengine.LocaleText{EN: "Cambridge Primary 0096", ID: "Cambridge Primary 0096"}, mathengine.LocaleText{EN: "International Cambridge Primary Mathematics Stages 1–6.", ID: "Kurikulum internasional Cambridge Primary Stage 1–6."}},
		{"CHALLENGING_MATHS", mathengine.LocaleText{EN: "Challenging Maths", ID: "Matematika Tantangan"}, mathengine.LocaleText{EN: "Olympiad-foundation & non-routine enrichment.", ID: "Soal pengayaan non-rutin dan dasar olimpiade."}},
		{"HOTS_WHEEL", mathengine.LocaleText{EN: "HOTS Constellation", ID: "HOTS (Strategi Heuristik)"}, mathengine.LocaleText{EN: "4-Quadrant / 9-Strategy heuristic wheel across 3 age bands.", ID: "Roda 4 Kuadran / 9 Strategi Heuristik untuk 3 rentang usia."}},
		{"EXPLORER_SERIES", mathengine.LocaleText{EN: "Real-World Explorer Series", ID: "Seri Eksplorasi Dunia Nyata"}, mathengine.LocaleText{EN: "Competition-style real-world problems (Junior & Senior).", ID: "Soal dunia nyata bergaya kompetisi (Junior & Senior)."}},
	}

	out := make([]CurriculumSummary, 0, len(defs))
	for _, d := range defs {
		count := 0
		for _, sk := range s.catalog {
			if containsStr(sk.curricula, d.code) {
				count++
			}
		}
		out = append(out, CurriculumSummary{
			Code:        d.code,
			Name:        d.name.For(locale),
			Description: d.desc.For(locale),
			SkillCount:  count,
		})
	}
	return out
}

// IsParentLinked authorizes a parent's read of one linked child's proficiency.
func (s *Service) IsParentLinked(ctx context.Context, parentID, studentID string) (bool, error) {
	if s.pool == nil {
		return parentID == "demo-parent" && studentID == "demo-pilot1", nil
	}
	if len(parentID) != 36 || len(studentID) != 36 {
		return false, nil
	}
	var ok bool
	err := s.pool.QueryRow(ctx, `
		SELECT EXISTS (
			SELECT 1 FROM student_profiles
			WHERE id = $1::uuid AND parent_account_id = $2::uuid
		)
	`, studentID, parentID).Scan(&ok)
	return ok, err
}

func (s *Service) ListSkills(studentID, curriculumCode string, grade int, locale string) ([]SkillView, error) {
	return s.ListSkillsContext(context.Background(), studentID, curriculumCode, grade, locale)
}

type practiceKey struct {
	skill, strategy string
	grade           int
}

// Read only catalog metadata here. The private answer key is loaded at session start.
func (s *Service) publishedLevels(ctx context.Context, filter string, wheel bool) (map[practiceKey]int, error) {
	levels := make(map[practiceKey]int)
	if s.pool == nil || (!wheel && filter == DifficultyAll) {
		return levels, nil
	}
	rows, err := s.pool.Query(ctx, `
 SELECT DISTINCT s.canonical_code, COALESCE(q.heuristic_code,''), q.grade, q.difficulty
 FROM questions q JOIN skills s ON s.id=q.skill_id
 WHERE q.kind='STATIC' AND q.status='PUBLISHED'
 ORDER BY q.difficulty DESC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var k practiceKey
		var level int
		if err := rows.Scan(&k.skill, &k.strategy, &k.grade, &level); err != nil {
			return nil, err
		}
		if !wheel {
			k.strategy = ""
		}
		if MatchesDifficulty(level, filter) {
			levels[k] = level
		}
	}
	return levels, rows.Err()
}

func (s *Service) ListSkillsFilteredContext(ctx context.Context, studentID, curriculumCode string, grade int, difficulty, locale string) ([]SkillView, error) {
	diffFilter, err := NormalizeDifficultyFilter(difficulty)
	if err != nil {
		return nil, err
	}
	stMap, avgMap, err := s.loadSkillStatsForRead(ctx, studentID)
	if err != nil {
		return nil, err
	}
	if err := ctx.Err(); err != nil {
		return nil, err
	}

	levels, err := s.publishedLevels(ctx, diffFilter, false)
	if err != nil {
		return nil, err
	}
	out := make([]SkillView, 0)
	for _, entry := range s.catalog {
		if curriculumCode != "" && curriculumCode != "ALL" && !containsStr(entry.curricula, curriculumCode) {
			continue
		}
		if grade > 0 && entry.grade != grade {
			continue
		}
		if !MatchesDifficulty(entry.difficulty, diffFilter) {
			level, ok := levels[practiceKey{entry.code, "", entry.grade}]
			if !ok {
				continue
			}
			entry.difficulty = level
		}
		out = append(out, s.toSkillView(entry, stMap, avgMap, locale))
	}
	return out, nil
}

func (s *Service) loadSkillStatsForRead(ctx context.Context, studentID string) (map[string]*skillStat, map[string]int, error) {
	pgStats, avgMap, err := s.loadStatsAndAveragesOutsideLock(ctx, studentID)
	if err != nil {
		return nil, nil, err
	}
	if s.pool != nil && isUUID(studentID) {
		if err := ctx.Err(); err != nil {
			return nil, nil, err
		}
		return pgStats, avgMap, nil
	}

	if err := ctx.Err(); err != nil {
		return nil, nil, err
	}
	if s.beforeMemLock != nil {
		s.beforeMemLock()
	}
	s.mu.Lock()
	if err := ctx.Err(); err != nil {
		s.mu.Unlock()
		return nil, nil, err
	}
	raw := s.ensureMemoryStatsLocked(studentID)
	cloned := make(map[string]*skillStat, len(raw))
	for code, st := range raw {
		win := make([]bool, len(st.recentWindow))
		copy(win, st.recentWindow)
		cloned[code] = &skillStat{
			recentWindow:     win,
			bestSessionScore: st.bestSessionScore,
			bestStars:        st.bestStars,
			hasFullSession:   st.hasFullSession,
		}
	}
	s.mu.Unlock()
	return cloned, avgMap, nil
}

func (s *Service) ListSkillsContext(ctx context.Context, studentID, curriculumCode string, grade int, locale string) ([]SkillView, error) {
	stMap, avgMap, err := s.loadSkillStatsForRead(ctx, studentID)
	if err != nil {
		return nil, err
	}
	if err := ctx.Err(); err != nil {
		return nil, err
	}

	out := make([]SkillView, 0)
	for _, entry := range s.catalog {
		if curriculumCode != "" && curriculumCode != "ALL" && !containsStr(entry.curricula, curriculumCode) {
			continue
		}
		if grade > 0 && entry.grade != grade {
			continue
		}
		out = append(out, s.toSkillView(entry, stMap, avgMap, locale))
	}
	return out, nil
}

func (s *Service) RefreshSkillAverages(ctx context.Context) (int, error) {
	if s.pool == nil {
		return 0, nil
	}
	type skillAverage struct {
		skillCode string
		avgPct    int
		students  int
	}
	var averages []skillAverage
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `
			WITH validated AS (
				SELECT
					s.student_id,
					s.skill_code,
					COUNT(*) AS window_len,
					COUNT(*) FILTER (WHERE elem.val = 'true'::jsonb) AS correct_cnt
				FROM training_skill_stats s
				CROSS JOIN LATERAL jsonb_array_elements(
					CASE WHEN jsonb_typeof(s.recent_results) = 'array' THEN s.recent_results ELSE '[]'::jsonb END
				) AS elem(val)
				WHERE jsonb_typeof(s.recent_results) = 'array'
				GROUP BY s.student_id, s.skill_code
				HAVING BOOL_AND(jsonb_typeof(elem.val) = 'boolean')
				   AND COUNT(*) >= $1
			),
			per_student AS (
				SELECT
					skill_code,
					ROUND(correct_cnt * 100.0 / NULLIF(window_len, 0))::int AS proficiency_pct
				FROM validated
			)
			SELECT
				skill_code,
				ROUND(AVG(proficiency_pct))::smallint AS avg_pct,
				COUNT(*)::int AS qualifying_students
			FROM per_student
			GROUP BY skill_code
			HAVING COUNT(*) >= $2
		`, MinBenchmarkAttemptsPerStudent, MinBenchmarkQualifyingStudents)
		if err != nil {
			return err
		}
		for rows.Next() {
			var row skillAverage
			if err := rows.Scan(&row.skillCode, &row.avgPct, &row.students); err != nil {
				rows.Close()
				return err
			}
			averages = append(averages, row)
		}
		if err := rows.Err(); err != nil {
			rows.Close()
			return err
		}
		rows.Close()

		qualifyingCodes := make([]string, len(averages))
		for i, row := range averages {
			qualifyingCodes[i] = row.skillCode
		}
		if _, err := tx.Exec(ctx, `
			DELETE FROM training_skill_averages
			WHERE skill_code <> ALL($1::text[])
		`, qualifyingCodes); err != nil {
			return err
		}
		for _, row := range averages {
			if _, err := tx.Exec(ctx, `
				INSERT INTO training_skill_averages (skill_code, avg_proficiency_pct, qualifying_students, computed_at)
				VALUES ($1, $2, $3, NOW())
				ON CONFLICT (skill_code) DO UPDATE SET
					avg_proficiency_pct = EXCLUDED.avg_proficiency_pct,
					qualifying_students = EXCLUDED.qualifying_students,
					computed_at = NOW()
			`, row.skillCode, row.avgPct, row.students); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return 0, err
	}
	return len(averages), nil
}

func (s *Service) GetHOTSWheel(studentID, ageBand, locale string) ([]HOTSQuadrant, error) {
	return s.GetHOTSWheelContext(context.Background(), studentID, ageBand, locale)
}

func (s *Service) GetHOTSWheelContext(ctx context.Context, studentID, ageBand, locale string) ([]HOTSQuadrant, error) {
	return s.GetHOTSWheelFilteredContext(ctx, studentID, ageBand, DifficultyAll, locale)
}

func (s *Service) GetHOTSWheelFilteredContext(ctx context.Context, studentID, ageBand, difficulty, locale string) ([]HOTSQuadrant, error) {
	diffFilter, err := NormalizeDifficultyFilter(difficulty)
	if err != nil {
		return nil, err
	}
	stMap, avgMap, err := s.loadSkillStatsForRead(ctx, studentID)
	if err != nil {
		return nil, err
	}
	if err := ctx.Err(); err != nil {
		return nil, err
	}

	type hDef struct {
		code string
		name mathengine.LocaleText
	}
	type qDef struct {
		code       string
		name       mathengine.LocaleText
		heuristics []hDef
	}
	quadrants := []qDef{
		{
			code: "REPRESENTATION", name: mathengine.LocaleText{EN: "Using a Representation", ID: "Menggunakan Representasi"},
			heuristics: []hDef{
				{"DRAW_DIAGRAMS", mathengine.LocaleText{EN: "Draw Diagrams", ID: "Menggambar Diagram"}},
				{"DRAW_MODELS", mathengine.LocaleText{EN: "Draw Models", ID: "Menggambar Model Batang"}},
				{"MAKE_A_LIST", mathengine.LocaleText{EN: "Make a List", ID: "Membuat Daftar Teratur"}},
			},
		},
		{
			code: "PROCESS", name: mathengine.LocaleText{EN: "Walking Through the Process", ID: "Menelusuri Proses"},
			heuristics: []hDef{
				{"ACT_IT_OUT", mathengine.LocaleText{EN: "Act It Out", ID: "Memperagakan Langkah"}},
				{"WORK_BACKWARDS", mathengine.LocaleText{EN: "Work Backwards", ID: "Bekerja Mundur"}},
			},
		},
		{
			code: "GUESSING", name: mathengine.LocaleText{EN: "Making a Guess", ID: "Membuat Perkiraan"},
			heuristics: []hDef{
				{"GUESS_AND_CHECK", mathengine.LocaleText{EN: "Guess & Check", ID: "Tebak & Periksa"}},
				{"LOOK_FOR_PATTERNS", mathengine.LocaleText{EN: "Look for Patterns", ID: "Mencari Pola"}},
			},
		},
		{
			code: "CHANGING_PROBLEM", name: mathengine.LocaleText{EN: "Changing the Problem", ID: "Mengubah Masalah"},
			heuristics: []hDef{
				{"MAKE_SUPPOSITION", mathengine.LocaleText{EN: "Make Supposition", ID: "Membuat Pengandaian"}},
				{"SIMPLIFY_PROBLEM", mathengine.LocaleText{EN: "Simplify the Problem", ID: "Menyederhanakan Masalah"}},
			},
		},
	}

	extra, err := s.publishedLevels(ctx, diffFilter, true)
	if err != nil {
		return nil, err
	}
	out := make([]HOTSQuadrant, 0, len(quadrants))
	for _, q := range quadrants {
		nodes := make([]HeuristicNode, 0, len(q.heuristics))
		for _, h := range q.heuristics {
			skills := make([]SkillView, 0)
			for _, sk := range s.catalog {
				if sk.heuristicCode != h.code || !MatchesDifficulty(sk.difficulty, diffFilter) {
					level, ok := extra[practiceKey{sk.code, h.code, sk.grade}]
					if !ok {
						continue
					}
					sk.heuristicCode = h.code
					sk.difficulty = level
				}
				if ageBand != "" && ageBand != "ALL" && sk.ageBand != "" && sk.ageBand != ageBand {
					continue
				}

				skills = append(skills, s.toSkillView(sk, stMap, avgMap, locale))
			}
			nodes = append(nodes, HeuristicNode{
				Code:       h.code,
				Name:       h.name.For(locale),
				SkillCount: len(skills),
				Skills:     skills,
			})
		}
		out = append(out, HOTSQuadrant{
			Code:       q.code,
			Name:       q.name.For(locale),
			Heuristics: nodes,
		})
	}
	return out, nil
}

const (
	practiceSessionQuestionCount = 10
	maxQuestionDedupAttempts     = 200
	maxPracticeBaseSeed          = int64(1<<52 - 1)
)

func randomBaseSeed() int64 {
	var b [8]byte
	if _, err := rand.Read(b[:]); err != nil {
		v := time.Now().UnixNano() & maxPracticeBaseSeed
		if v == 0 {
			v = 1
		}
		return v
	}
	v := int64(binary.BigEndian.Uint64(b[:]) & uint64(maxPracticeBaseSeed))
	return v + 1
}

type questionCandidate struct {
	seed        int64
	fingerprint string
}

func selectPracticeSeeds(questionCount int, baseSeed int64, generate func(seed int64) (mathengine.RenderedQuestion, bool), onFallback func(uniqueCount int)) ([]int64, error) {
	seeds := make([]int64, 0, questionCount)
	seen := make(map[string]bool, questionCount)
	unique := make([]questionCandidate, 0, questionCount)
	lastFingerprint := ""
	var seedOffset int64
	fallbackCursor := 0

	for i := 0; i < questionCount; i++ {
		picked := false
		for attempt := 0; attempt < maxQuestionDedupAttempts; attempt++ {
			seedOffset++
			seed := baseSeed + seedOffset
			question, ok := generate(seed)
			if !ok {
				continue
			}
			fp := questionFingerprint(question)
			if seen[fp] {
				continue
			}
			seeds = append(seeds, seed)
			seen[fp] = true
			unique = append(unique, questionCandidate{seed: seed, fingerprint: fp})
			lastFingerprint = fp
			picked = true
			break
		}
		if picked {
			continue
		}
		if len(unique) == 0 {
			return nil, fmt.Errorf("no distinct practice questions generated")
		}
		if onFallback != nil {
			onFallback(len(unique))
		}
		chosen := -1
		for j := 0; j < len(unique); j++ {
			idx := (fallbackCursor + j) % len(unique)
			if len(unique) == 1 || unique[idx].fingerprint != lastFingerprint {
				chosen = idx
				break
			}
		}
		if chosen < 0 {
			chosen = fallbackCursor % len(unique)
		}
		fallbackCursor = (chosen + 1) % len(unique)
		seeds = append(seeds, unique[chosen].seed)
		lastFingerprint = unique[chosen].fingerprint
	}
	return seeds, nil
}

type questionFingerprintPayload struct {
	Stem    string   `json:"stem"`
	Options []string `json:"options"`
	Diagram string   `json:"diagram"`
}

func questionFingerprint(q mathengine.RenderedQuestion) string {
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
	raw, err := json.Marshal(questionFingerprintPayload{Stem: stem, Options: options, Diagram: diagram})
	if err != nil {
		return fmt.Sprintf("%s|%v|%s", stem, options, diagram)
	}
	return string(raw)
}

func normalizeFingerprintText(s string) string {
	return strings.Join(strings.Fields(strings.ToLower(s)), " ")
}

// StartPracticeOptions carries explicit UI choices for the next practice set.
// Difficulty is the manual difficulty filter (empty/"all" means no filter).
type StartPracticeOptions struct {
	HeuristicCode  string
	Difficulty     string
	Curriculum     string
	Grade          int
	ResumeEligible bool
}

func (s *Service) StartPracticeSession(studentID, skillCode, locale string) (PracticeSession, error) {
	return s.StartPracticeSessionWithOptionsContext(context.Background(), studentID, skillCode, locale, StartPracticeOptions{})
}

// StartPracticeSessionContext starts a practice session using ctx for
// PostgreSQL persistence without holding s.mu across database I/O.
func (s *Service) StartPracticeSessionContext(ctx context.Context, studentID, skillCode, locale string) (PracticeSession, error) {
	return s.StartPracticeSessionWithOptionsContext(ctx, studentID, skillCode, locale, StartPracticeOptions{})
}

func (s *Service) StartPracticeSessionWithOptions(studentID, skillCode, locale string, opts StartPracticeOptions) (PracticeSession, error) {
	return s.StartPracticeSessionWithOptionsContext(context.Background(), studentID, skillCode, locale, opts)
}

func (s *Service) StartPracticeSessionWithOptionsContext(ctx context.Context, studentID, skillCode, locale string, opts StartPracticeOptions) (PracticeSession, error) {
	if err := ctx.Err(); err != nil {
		return PracticeSession{}, err
	}

	var target *skillCatalogEntry
	for i := range s.catalog {
		if s.catalog[i].code == skillCode {
			target = &s.catalog[i]
			break
		}
	}
	if target == nil {
		return PracticeSession{}, fmt.Errorf("%w: %q", ErrSkillNotFound, skillCode)
	}
	if opts.Grade > 0 && opts.Grade != target.grade {
		return PracticeSession{}, fmt.Errorf("%w: %q belongs to grade %d", ErrSkillNotFound, skillCode, target.grade)
	}

	stMap, _, err := s.loadSkillStatsForRead(ctx, studentID)
	if err != nil {
		return PracticeSession{}, err
	}
	if err := ctx.Err(); err != nil {
		return PracticeSession{}, err
	}
	var evidence []bool
	if st := stMap[target.code]; st != nil {
		evidence = append(evidence, st.recentWindow...)
	}

	filter, err := NormalizeDifficultyFilter(opts.Difficulty)
	if err != nil {
		return PracticeSession{}, err
	}
	var items []practicebank.Item
	if s.pool != nil {
		items, err = practicebank.Load(ctx, s.pool, target.grade, []string{target.code})
		if err != nil {
			return PracticeSession{}, err
		}
	}
	strategy := strings.TrimSpace(opts.HeuristicCode)
	track := strings.TrimSpace(opts.Curriculum)
	// A wheel node selects a strategy across curriculum tracks.
	if track == "HOTS_WHEEL" && strategy != "" {
		track = ""
	}
	candidates := s.buildAdaptiveCandidates(*target, StartPracticeOptions{Curriculum: track})
	if strategy != "" {
		matches := map[string]bool{}
		for _, m := range mathengine.Registry() {
			if m.HeuristicCode == strategy {
				matches[m.Code] = true
			}
		}
		filtered := candidates[:0]
		for _, c := range candidates {
			if matches[c.TemplateCode] {
				filtered = append(filtered, c)
			}
		}
		candidates = filtered
	}
	eligible := items[:0]
	for _, i := range items {
		if (strategy == "" || i.Heuristic == strategy) && MatchesDifficulty(i.Difficulty, filter) {
			eligible = append(eligible, i)
		}
	}
	// Keep full sessions whenever a matching generator exists. A strategy
	// authored only on static items gets a shorter, non-repeating set.
	procedural := false
	for _, c := range candidates {
		if MatchesDifficulty(c.Difficulty, filter) && (track == "" || track == "ALL" || containsStr(c.Curricula, track)) {
			procedural = true
		}
	}
	if !procedural {
		for _, i := range eligible {
			candidates = append(candidates, AdaptiveCandidate{SkillCode: target.code, Grade: target.grade, Curricula: target.curricula, TemplateCode: i.Code, Difficulty: i.Difficulty, LessonCode: academy.LessonCodeForSkill(target.code)})
		}
	}
	recommendation, err := SelectAdaptiveCandidate(AdaptiveSelectionRequest{
		SkillCode:        target.code,
		Grade:            target.grade,
		Curriculum:       track,
		DifficultyFilter: opts.Difficulty,
		NormalDifficulty: target.difficulty,
		RecentEvidence:   evidence,
	}, candidates)
	if err != nil {
		return PracticeSession{}, err
	}
	selected := recommendation.Candidate

	seq := s.nextSequence()
	var rnd [4]byte
	_, _ = rand.Read(rnd[:])
	sessID := fmt.Sprintf("trn-%d-%s-%d", time.Now().UnixMilli(), hex.EncodeToString(rnd[:]), seq)
	baseSeed := randomBaseSeed()
	var seeds []int64
	if procedural {
		seeds, err = selectPracticeSeeds(practiceSessionQuestionCount, baseSeed, func(seed int64) (mathengine.RenderedQuestion, bool) {
			prob, ok := mathengine.GenerateByCode(selected.TemplateCode, seed, "en")
			return prob.Question, ok
		}, func(uniqueCount int) {
			log.Printf("training practice dedup fallback: skillCode=%s templateCode=%s uniqueCount=%d", target.code, selected.TemplateCode, uniqueCount)
		})
		if err != nil {
			return PracticeSession{}, err
		}
	} else {
		selected.TemplateCode = target.templateCode
		seeds = make([]int64, min(len(eligible), practiceSessionQuestionCount))
		for j := range seeds {
			seeds[j] = baseSeed + int64(j)
		}
	}
	curated := map[int]*practicebank.Item{}
	for j := range eligible {
		i := &eligible[(j+int(uint64(baseSeed)%uint64(len(eligible))))%len(eligible)]
		if procedural && filter == DifficultyAll && i.Difficulty != selected.Difficulty {
			continue
		}
		index := len(curated)
		if procedural {
			index *= 2
		}
		if index >= len(seeds) {
			break
		}
		curated[index] = i
	}
	generatorVersion := mathengine.CurrentTemplateVersion(selected.TemplateCode)
	questions := make([]mathengine.RenderedQuestion, len(seeds))
	for i, seed := range seeds {
		prob, ok := curated[i].Problem(selected.TemplateCode, generatorVersion, seed, locale)
		if !ok {
			return PracticeSession{}, fmt.Errorf("generate training question: template %q not found", selected.TemplateCode)
		}
		q := prob.Question
		if lc := academy.LessonCodeForSkill(q.SkillCode); lc != "" {
			q.VideoTutorialID = lc
		}
		questions[i] = q
	}

	sess := &activePractice{
		sequence:         uint64(seq),
		resumeEligible:   opts.ResumeEligible,
		sessionID:        sessID,
		studentID:        studentID,
		skillCode:        target.code,
		templateCode:     selected.TemplateCode,
		generatorVersion: generatorVersion,
		seeds:            seeds,
		curated:          curated,
		answered:         make(map[int]bool),
		bookmarked:       make(map[int]bool),
		submitted:        make(map[int]map[string]string),
	}

	usePG := s.pool != nil && isUUID(studentID)
	if usePG {
		if err := s.saveSessionPG(ctx, sess, target.grade); err != nil {
			return PracticeSession{}, fmt.Errorf("persist practice session: %w", err)
		}
	} else {
		if err := s.lockMemoryForCtx(ctx); err != nil {
			return PracticeSession{}, err
		}
		s.sessions[sessID] = sess
		s.mu.Unlock()
	}

	return PracticeSession{
		SessionID:         sessID,
		SkillCode:         target.code,
		SkillName:         target.name.For(locale),
		Questions:         questions,
		BookmarkedIndexes: []int{},
		Recommendation: &PracticeRecommendation{
			Reason:             recommendation.Reason,
			Difficulty:         recommendation.Difficulty,
			Adjusted:           recommendation.Adjusted,
			TutorialHint:       recommendation.TutorialHint,
			TutorialLessonCode: recommendation.TutorialLessonCode,
		},
	}, nil
}

// ActivePracticeSession restores the latest unfinished regular practice for one student.
func (s *Service) ActivePracticeSession(ctx context.Context, studentID, locale string) (PracticeSession, error) {
	var sess *activePractice
	if s.pool != nil && isUUID(studentID) {
		tx, err := s.pool.Begin(ctx)
		if err != nil {
			return PracticeSession{}, err
		}
		defer func() { _ = tx.Rollback(ctx) }()
		id, err := s.latestActiveSessionIDPG(ctx, tx, studentID)
		if err != nil {
			return PracticeSession{}, err
		}
		sess, err = s.loadSessionPG(ctx, tx, id)
		if err != nil {
			return PracticeSession{}, err
		}
		if sess.studentID != studentID {
			return PracticeSession{}, ErrSessionNotFound
		}
		if err = tx.Commit(ctx); err != nil {
			return PracticeSession{}, err
		}
	} else {
		if err := s.lockMemoryForCtx(ctx); err != nil {
			return PracticeSession{}, err
		}
		defer s.mu.Unlock()
		for _, candidate := range s.sessions {
			if candidate.studentID == studentID && candidate.resumeEligible && len(candidate.answered) < len(candidate.seeds) && (sess == nil || candidate.sequence > sess.sequence) {
				sess = candidate
			}
		}
		if sess == nil {
			return PracticeSession{}, ErrSessionNotFound
		}
	}
	view := PracticeSession{SessionID: sess.sessionID, SkillCode: sess.skillCode, Answered: len(sess.answered), Correct: sess.correct, StarsEarned: StarsForScore(sess.correct), AnsweredIndexes: sortedTrueIndexes(sess.answered), BookmarkedIndexes: sortedTrueIndexes(sess.bookmarked), Questions: make([]mathengine.RenderedQuestion, len(sess.seeds))}
	for _, skill := range s.catalog {
		if skill.code == sess.skillCode {
			view.SkillName = skill.name.For(locale)
			break
		}
	}
	for i, seed := range sess.seeds {
		prob, ok := sess.curated[i].Problem(sess.templateCode, sess.generatorVersion, seed, locale)
		if !ok {
			return PracticeSession{}, fmt.Errorf("generate training question: template %q not found", sess.templateCode)
		}
		q := prob.Question
		if lc := academy.LessonCodeForSkill(q.SkillCode); lc != "" {
			q.VideoTutorialID = lc
		}
		view.Questions[i] = q
	}
	return view, nil
}

func (s *Service) buildAdaptiveCandidates(target skillCatalogEntry, opts StartPracticeOptions) []AdaptiveCandidate {
	lesson := academy.LessonCodeForSkill(target.code)
	base := AdaptiveCandidate{
		SkillCode:    target.code,
		Grade:        target.grade,
		Curricula:    append([]string(nil), target.curricula...),
		TemplateCode: target.templateCode,
		Difficulty:   target.difficulty,
		LessonCode:   lesson,
	}
	out := []AdaptiveCandidate{base}
	seen := map[string]bool{base.TemplateCode: true}
	requestedTrack := strings.TrimSpace(opts.Curriculum)

	for _, tmpl := range mathengine.Registry() {
		if tmpl.SkillCode != target.code || tmpl.Grade != target.grade || seen[tmpl.Code] {
			continue
		}
		curricula := append([]string(nil), tmpl.Curricula...)
		if len(curricula) == 0 && tmpl.CurriculumCode != "" {
			curricula = []string{tmpl.CurriculumCode}
		}
		if !curriculaOverlap(curricula, target.curricula) {
			continue
		}
		if requestedTrack != "" && requestedTrack != "ALL" && !containsStr(curricula, requestedTrack) {
			continue
		}
		seen[tmpl.Code] = true
		out = append(out, AdaptiveCandidate{
			SkillCode:    target.code,
			Grade:        target.grade,
			Curricula:    curricula,
			TemplateCode: tmpl.Code,
			Difficulty:   tmpl.Difficulty,
			LessonCode:   lesson,
		})
	}
	return out
}

func curriculaOverlap(a, b []string) bool {
	for _, left := range a {
		if containsStr(b, left) {
			return true
		}
	}
	return false
}

func (s *Service) SubmitPracticeAnswer(ctx context.Context, studentID, sessionID string, questionIndex int, locale string, submitted map[string]string) (mathengine.GradeResult, PracticeSession, error) {
	return s.SubmitPracticeAnswerWithTZ(ctx, studentID, sessionID, "", locale, questionIndex, submitted)
}

// SubmitPracticeAnswerWithTZ grades a practice answer without holding s.mu across
// PostgreSQL I/O and buckets weekly goal progress in the student's real timezone.
func (s *Service) SubmitPracticeAnswerWithTZ(ctx context.Context, studentID, sessionID, tz, locale string, questionIndex int, submitted map[string]string) (mathengine.GradeResult, PracticeSession, error) {
	if err := ctx.Err(); err != nil {
		return mathengine.GradeResult{}, PracticeSession{}, err
	}
	usePG := s.pool != nil && isUUID(studentID)

	if usePG {
		tx, err := s.pool.Begin(ctx)
		if err != nil {
			return mathengine.GradeResult{}, PracticeSession{}, err
		}
		defer func() { _ = tx.Rollback(ctx) }()
		sess, err := s.loadSessionPG(ctx, tx, sessionID)
		if errors.Is(err, pgx.ErrNoRows) {
			return mathengine.GradeResult{}, PracticeSession{}, fmt.Errorf("practice session not found")
		}
		if err != nil {
			return mathengine.GradeResult{}, PracticeSession{}, fmt.Errorf("load practice session: %w", err)
		}
		if sess == nil || sess.studentID != studentID {
			return mathengine.GradeResult{}, PracticeSession{}, fmt.Errorf("practice session not found")
		}
		if questionIndex < 1 || questionIndex > len(sess.seeds) {
			return mathengine.GradeResult{}, PracticeSession{}, fmt.Errorf("question index must be 1..%d", len(sess.seeds))
		}
		if res, view, ok, err := s.replayFirstAnswer(sess, questionIndex, locale); err != nil || ok {
			return res, view, err
		}
		now := s.nowTime()
		seed := sess.seeds[questionIndex-1]
		prob, _ := sess.curated[questionIndex-1].Problem(sess.templateCode, sess.generatorVersion, seed, locale)
		if err := mathengine.ValidateSubmission(prob, submitted); err != nil {
			return mathengine.GradeResult{}, PracticeSession{}, err
		}
		gradeRes := mathengine.Grade(prob, submitted)

		if !sess.answered[questionIndex] {
			if !gradeRes.IsCorrect {
				if err := mistakes.CaptureCurated(ctx, tx, studentID, "training", sessionID, questionIndex, sess.templateCode, sess.generatorVersion, seed, sess.curated[questionIndex-1]); err != nil {
					return mathengine.GradeResult{}, PracticeSession{}, err
				}
			}
			if s.ledger != nil {
				xp := int64(1)
				if gradeRes.IsCorrect {
					xp = 2
				}
				req := economy.MutationRequest{
					StudentID:      studentID,
					Currency:       economy.CurrencyXP,
					Delta:          xp,
					SourceType:     "GALAXY_TRAINING",
					SourceID:       fmt.Sprintf("%s:q%d", sessionID, questionIndex),
					IdempotencyKey: fmt.Sprintf("training:%s:%s:q%d", sessionID, studentID, questionIndex),
				}
				if ledger, ok := s.ledger.(*economy.PGLedger); ok {
					_, err = ledger.ApplyBatchTx(ctx, tx, []economy.MutationRequest{req})
				} else {
					_, err = s.ledger.Apply(ctx, req)
				}
				if err != nil {
					return mathengine.GradeResult{}, PracticeSession{}, fmt.Errorf("award training XP: %w", err)
				}
			}
			correct := sess.correct
			if gradeRes.IsCorrect {
				correct++
			}
			sess.answered[questionIndex] = true
			if sess.submitted == nil {
				sess.submitted = make(map[int]map[string]string)
			}
			sess.submitted[questionIndex] = cloneStringMap(submitted)
			sess.correct = correct
			sessionScore := noSessionScore
			if len(sess.answered) == 10 {
				sessionScore = correct
			}
			if err := recordSkillStatPG(ctx, tx, studentID, sess.skillCode, gradeRes.IsCorrect, sessionScore); err != nil {
				return mathengine.GradeResult{}, PracticeSession{}, fmt.Errorf("persist skill stats: %w", err)
			}
			if err := s.recordWeeklyProgressPG(ctx, tx, studentID, WeeklySourceTraining, tz, now); err != nil {
				return mathengine.GradeResult{}, PracticeSession{}, fmt.Errorf("persist skill stats: %w", err)
			}
			if len(sess.answered) == len(sess.seeds) {
				success := practiceSessionReviewSuccess(sess.correct, len(sess.seeds))
				if err := s.applySpacedReviewOutcomeTx(ctx, tx, studentID, sessionID, sess.skillCode, tz, success); err != nil {
					return mathengine.GradeResult{}, PracticeSession{}, fmt.Errorf("persist spaced review schedule: %w", err)
				}
			}
			answeredRaw, err := json.Marshal(sess.answered)
			if err != nil {
				return mathengine.GradeResult{}, PracticeSession{}, err
			}
			submittedRaw, err := json.Marshal(sess.submitted)
			if err != nil {
				return mathengine.GradeResult{}, PracticeSession{}, err
			}
			if _, err := tx.Exec(ctx, `UPDATE training_practice_sessions
				SET answered = jsonb_set(jsonb_set(COALESCE(answered, '{}'::jsonb), '{answered}', $2::jsonb, true), '{submitted}', $4::jsonb, true),
				    correct_count = $3
				WHERE id = $1`, sessionID, answeredRaw, correct, submittedRaw); err != nil {
				return mathengine.GradeResult{}, PracticeSession{}, fmt.Errorf("persist practice session: %w", err)
			}
		}
		if err := tx.Commit(ctx); err != nil {
			return mathengine.GradeResult{}, PracticeSession{}, err
		}
		return gradeRes, practiceProgress(sess), nil
	}

	resolvedTZ := s.resolveStudentTimezoneMemory(ctx, studentID, tz)
	if err := s.lockMemoryForCtx(ctx); err != nil {
		return mathengine.GradeResult{}, PracticeSession{}, err
	}
	defer s.mu.Unlock()

	sess := s.sessions[sessionID]
	if sess == nil || sess.studentID != studentID {
		return mathengine.GradeResult{}, PracticeSession{}, fmt.Errorf("practice session not found")
	}
	if questionIndex < 1 || questionIndex > len(sess.seeds) {
		return mathengine.GradeResult{}, PracticeSession{}, fmt.Errorf("question index must be 1..%d", len(sess.seeds))
	}
	if res, view, ok, err := s.replayFirstAnswer(sess, questionIndex, locale); err != nil || ok {
		return res, view, err
	}

	seed := sess.seeds[questionIndex-1]
	prob, _ := sess.curated[questionIndex-1].Problem(sess.templateCode, sess.generatorVersion, seed, locale)
	if err := mathengine.ValidateSubmission(prob, submitted); err != nil {
		return mathengine.GradeResult{}, PracticeSession{}, err
	}
	gradeRes := mathengine.Grade(prob, submitted)

	if !sess.answered[questionIndex] {
		if s.ledger != nil {
			xp := int64(1)
			if gradeRes.IsCorrect {
				xp = 2
			}
			req := economy.MutationRequest{
				StudentID:      studentID,
				Currency:       economy.CurrencyXP,
				Delta:          xp,
				SourceType:     "GALAXY_TRAINING",
				SourceID:       fmt.Sprintf("%s:q%d", sessionID, questionIndex),
				IdempotencyKey: fmt.Sprintf("training:%s:%s:q%d", sessionID, studentID, questionIndex),
			}
			if _, err := s.ledger.Apply(ctx, req); err != nil {
				return mathengine.GradeResult{}, PracticeSession{}, fmt.Errorf("award training XP: %w", err)
			}
		}
		correct := sess.correct
		if gradeRes.IsCorrect {
			correct++
		}
		sess.answered[questionIndex] = true
		if sess.submitted == nil {
			sess.submitted = make(map[int]map[string]string)
		}
		sess.submitted[questionIndex] = cloneStringMap(submitted)
		sess.correct = correct
		sessionScore := noSessionScore
		if len(sess.answered) == 10 {
			sessionScore = correct
		}
		if err := s.recordSkillAttemptLocked(ctx, studentID, "", sess.skillCode, gradeRes.IsCorrect, sessionScore); err != nil {
			return mathengine.GradeResult{}, PracticeSession{}, fmt.Errorf("persist skill stats: %w", err)
		}
		if isValidIANATZ(strings.TrimSpace(tz)) {
			if s.studentTimezones == nil {
				s.studentTimezones = make(map[string]string)
			}
			s.studentTimezones[studentID] = strings.TrimSpace(tz)
		}
		s.recordWeeklyProgressMemoryLocked(studentID, WeeklySourceTraining, resolvedTZ, s.nowTime())
		if len(sess.answered) == len(sess.seeds) {
			success := practiceSessionReviewSuccess(sess.correct, len(sess.seeds))
			if err := s.applySpacedReviewOutcomeMemoryLocked(studentID, sessionID, sess.skillCode, resolvedTZ, success); err != nil {
				return mathengine.GradeResult{}, PracticeSession{}, fmt.Errorf("persist spaced review schedule: %w", err)
			}
		}
	}

	return gradeRes, practiceProgress(sess), nil
}

// practiceProgress is what a submission reports about the session.
func practiceProgress(sess *activePractice) PracticeSession {
	return PracticeSession{
		SessionID:         sess.sessionID,
		SkillCode:         sess.skillCode,
		Answered:          len(sess.answered),
		AnsweredIndexes:   sortedTrueIndexes(sess.answered),
		Correct:           sess.correct,
		StarsEarned:       StarsForScore(sess.correct),
		BookmarkedIndexes: sortedTrueIndexes(sess.bookmarked),
	}
}

// replayFirstAnswer returns the stored result of a question that was already
// answered, so that a second submission is never graded: only the first answer
// counts, and the page has to show that one. It reads the session review, which
// keeps the two in step. ok is false for a new question, and for the oldest
// sessions, which stored that a question was answered but not the answer.
func (s *Service) replayFirstAnswer(sess *activePractice, questionIndex int, locale string) (res mathengine.GradeResult, view PracticeSession, ok bool, err error) {
	if !sess.answered[questionIndex] || len(sess.submitted[questionIndex]) == 0 {
		return res, view, false, nil
	}
	review, err := s.buildPracticeReviewView(sess, locale)
	if err != nil {
		return res, view, false, err
	}
	item := review.Items[questionIndex-1]
	res = mathengine.GradeResult{
		IsCorrect:      *item.IsCorrect,
		CorrectAnswers: item.WorkedSolution.CorrectAnswers,
		WorkedSolution: *item.WorkedSolution,
	}
	view = practiceProgress(sess)
	view.firstAnswer = item.SubmittedAnswer
	return res, view, true, nil
}

// RecordSkillAttempt adds an external attempt to Proficiency once per student and attempt ID.
func (s *Service) RecordSkillAttempt(ctx context.Context, studentID, attemptID, skillCode string, isCorrect bool) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	if s.pool != nil && isUUID(studentID) {
		return s.recordSkillAttemptPG(ctx, studentID, attemptID, skillCode, isCorrect, noSessionScore)
	}
	if err := s.lockMemoryForCtx(ctx); err != nil {
		return err
	}
	defer s.mu.Unlock()
	resolvedTZ := s.resolveStudentTimezoneMemoryLocked(ctx, studentID, "")
	if err := s.recordSkillAttemptLocked(ctx, studentID, attemptID, skillCode, isCorrect, noSessionScore); err != nil {
		return err
	}
	return s.applySpacedReviewOutcomeMemoryLocked(studentID, attemptID, skillCode, resolvedTZ, isCorrect)
}

// RecordSkillAttemptTx adds the attempt inside the caller's transaction.
func (s *Service) RecordSkillAttemptTx(ctx context.Context, tx pgx.Tx, studentID, attemptID, skillCode string, isCorrect bool) error {
	inserted, err := recordSkillAttemptTxFlag(ctx, tx, studentID, attemptID, skillCode, isCorrect, noSessionScore)
	if err != nil {
		return err
	}
	if inserted {
		if err := s.applySpacedReviewOutcomeTx(ctx, tx, studentID, attemptID, skillCode, "", isCorrect); err != nil {
			return err
		}
	}
	return nil
}

func (s *Service) recordSkillAttemptLocked(ctx context.Context, studentID, attemptID, skillCode string, isCorrect bool, sessionScore int) error {
	if s.pool != nil && isUUID(studentID) {
		return s.recordSkillAttemptPG(ctx, studentID, attemptID, skillCode, isCorrect, sessionScore)
	}
	key := [2]string{studentID, attemptID}
	if _, seen := s.receipts[key]; attemptID != "" && seen {
		return nil
	}
	stMap, err := s.ensureStatsLoadedPG(ctx, studentID)
	if err != nil {
		return err
	}
	st := stMap[skillCode]
	if st == nil {
		st = &skillStat{}
		stMap[skillCode] = st
	}
	st.record(isCorrect, sessionScore)
	if attemptID != "" {
		s.receipts[key] = struct{}{}
	}
	return nil
}

func (st *skillStat) record(isCorrect bool, sessionScore int) {
	st.recentWindow = append(st.recentWindow, isCorrect)
	if len(st.recentWindow) > 20 {
		st.recentWindow = st.recentWindow[len(st.recentWindow)-20:]
	}
	if sessionScore == noSessionScore {
		return
	}
	st.hasFullSession = true
	if sessionScore > st.bestSessionScore {
		st.bestSessionScore = sessionScore
		st.bestStars = StarsForScore(sessionScore)
	}
}

func (s *Service) toSkillView(entry skillCatalogEntry, stMap map[string]*skillStat, avgMap map[string]int, locale string) SkillView {
	var attempts, correct, pct, bestScore, bestStars int
	var hasFullSession bool
	tier := TierIncomplete
	if stMap != nil {
		if st, ok := stMap[entry.code]; ok {
			attempts = len(st.recentWindow)
			for _, v := range st.recentWindow {
				if v {
					correct++
				}
			}
			pct, tier = ComputeProficiency(st.recentWindow)
			bestScore = st.bestSessionScore
			bestStars = st.bestStars
			hasFullSession = st.hasFullSession
		}
	}
	var nationalAvg *int
	if avg, ok := avgMap[entry.code]; ok {
		value := avg
		nationalAvg = &value
	}
	return SkillView{
		Code:             entry.code,
		Name:             entry.name.For(locale),
		Grade:            entry.grade,
		TopicCode:        entry.topicCode,
		TopicName:        entry.topicName.For(locale),
		Curricula:        entry.curricula,
		Category:         entry.category,
		Difficulty:       entry.difficulty,
		HeuristicCode:    entry.heuristicCode,
		AgeBand:          entry.ageBand,
		TemplateCode:     entry.templateCode,
		NationalAvgPct:   nationalAvg,
		AttemptsCount:    attempts,
		CorrectCount:     correct,
		ProficiencyPct:   pct,
		ProficiencyTier:  tier,
		BestSessionScore: bestScore,
		BestStars:        bestStars,
		HasFullSession:   hasFullSession,
	}
}

func containsStr(slice []string, target string) bool {
	for _, s := range slice {
		if s == target {
			return true
		}
	}
	return false
}

func buildDefaultCatalog() []skillCatalogEntry {
	catalog := []skillCatalogEntry{
		{code: "num-add-within-20", grade: 1, curricula: []string{"SINGAPORE_MOE", "KURIKULUM_MERDEKA", "CAMBRIDGE_0096"}, category: "CORE", difficulty: 1, templateCode: "g1_add_within_20", name: mathengine.LocaleText{EN: "Addition within 20", ID: "Penjumlahan sampai 20"}},
		{code: "num-sub-within-20", grade: 1, curricula: []string{"KURIKULUM_MERDEKA", "SINGAPORE_MOE", "CAMBRIDGE_0096"}, category: "CORE", difficulty: 1, templateCode: "g1_sub_within_20", name: mathengine.LocaleText{EN: "Subtraction within 20", ID: "Pengurangan sampai 20"}},
		{code: "num-place-value-100", grade: 1, curricula: []string{"SINGAPORE_MOE", "CAMBRIDGE_0096", "KURIKULUM_MERDEKA"}, category: "CORE", difficulty: 2, templateCode: "g1_place_value_tens_ones", name: mathengine.LocaleText{EN: "Place Value (Tens & Ones)", ID: "Nilai Tempat (Puluhan & Satuan)"}},
		{code: "hots-look-for-patterns-g1", grade: 1, curricula: []string{"HOTS_WHEEL", "CHALLENGING_MATHS", "EXPLORER_SERIES"}, category: "HOTS", difficulty: 2, heuristicCode: "LOOK_FOR_PATTERNS", ageBand: "6-9", templateCode: "g1_pattern_hots", name: mathengine.LocaleText{EN: "Star Number Patterns", ID: "Pola Bilangan Bintang"}},

		{code: "num-add-1000", grade: 2, curricula: []string{"KURIKULUM_MERDEKA", "SINGAPORE_MOE", "CAMBRIDGE_0096"}, category: "CORE", difficulty: 2, templateCode: "g2_add_within_1000", name: mathengine.LocaleText{EN: "Addition within 1,000", ID: "Penjumlahan sampai 1.000"}},
		{code: "num-mul-2-3-4-5-10", grade: 2, curricula: []string{"SINGAPORE_MOE", "KURIKULUM_MERDEKA", "CAMBRIDGE_0096"}, category: "CORE", difficulty: 2, templateCode: "g2_mul_tables_2_5_10", name: mathengine.LocaleText{EN: "Multiplication Tables (2–5, 10)", ID: "Perkalian 2–5 & 10"}},
		{code: "wp-bar-model-compare", grade: 2, curricula: []string{"HOTS_WHEEL", "SINGAPORE_MOE", "EXPLORER_SERIES"}, category: "WORD_PROBLEM", difficulty: 3, heuristicCode: "DRAW_MODELS", ageBand: "6-9", templateCode: "g2_bar_model_compare", name: mathengine.LocaleText{EN: "Comparison Bar Models", ID: "Model Batang Perbandingan"}},
		{code: "frac-intro-compare", grade: 2, curricula: []string{"CAMBRIDGE_0096", "SINGAPORE_MOE", "KURIKULUM_MERDEKA"}, category: "CORE", difficulty: 2, templateCode: "g2_unit_fraction_mcq", name: mathengine.LocaleText{EN: "Comparing Unit Fractions", ID: "Membandingkan Pecahan Satuan"}},

		{code: "num-mul-6-7-8-9", grade: 3, curricula: []string{"SINGAPORE_MOE", "KURIKULUM_MERDEKA", "CAMBRIDGE_0096"}, category: "CORE", difficulty: 2, templateCode: "g3_mul_6_to_9", name: mathengine.LocaleText{EN: "Multiplication Tables (6–9)", ID: "Perkalian 6–9"}},
		{code: "num-div-remainder", grade: 3, curricula: []string{"KURIKULUM_MERDEKA", "SINGAPORE_MOE", "EXPLORER_SERIES"}, category: "CORE", difficulty: 3, templateCode: "g3_div_with_remainder", name: mathengine.LocaleText{EN: "Division with Remainders", ID: "Pembagian dengan Sisa"}},
		{code: "geo-area-perimeter-rect", grade: 3, curricula: []string{"SINGAPORE_MOE", "CAMBRIDGE_0096", "KURIKULUM_MERDEKA"}, category: "CORE", difficulty: 3, templateCode: "g3_area_perimeter_rect", name: mathengine.LocaleText{EN: "Area & Perimeter of Rectangles", ID: "Luas & Keliling Persegi Panjang"}},
		{code: "frac-add-like", grade: 3, curricula: []string{"CAMBRIDGE_0096", "SINGAPORE_MOE", "KURIKULUM_MERDEKA"}, category: "CORE", difficulty: 3, templateCode: "g3_equiv_fraction", name: mathengine.LocaleText{EN: "Adding Related Fractions", ID: "Penjumlahan Pecahan"}},

		{code: "num-factors-multiples", grade: 4, curricula: []string{"KURIKULUM_MERDEKA", "SINGAPORE_MOE", "CAMBRIDGE_0096"}, category: "CORE", difficulty: 3, templateCode: "g4_lcm_gcf", name: mathengine.LocaleText{EN: "Factors & Multiples (LCM/GCF)", ID: "Faktor & Kelipatan (KPK/FPB)"}},
		{code: "dec-add-sub", grade: 4, curricula: []string{"SINGAPORE_MOE", "KURIKULUM_MERDEKA", "CAMBRIDGE_0096"}, category: "CORE", difficulty: 3, templateCode: "g4_decimal_add_sub", name: mathengine.LocaleText{EN: "Adding Decimals", ID: "Penjumlahan Desimal"}},
		{code: "frac-of-set", grade: 4, curricula: []string{"SINGAPORE_MOE", "EXPLORER_SERIES", "KURIKULUM_MERDEKA"}, category: "WORD_PROBLEM", difficulty: 3, templateCode: "g4_fraction_of_set", name: mathengine.LocaleText{EN: "Fraction of a Set", ID: "Pecahan dari Sekumpulan Benda"}},
		{code: "hots-work-backwards", grade: 4, curricula: []string{"HOTS_WHEEL", "CHALLENGING_MATHS"}, category: "HOTS", difficulty: 4, heuristicCode: "WORK_BACKWARDS", ageBand: "8-11", templateCode: "g4_work_backwards_hots", name: mathengine.LocaleText{EN: "Working Backwards Strategy", ID: "Strategi Bekerja Mundur"}},

		{code: "pct-discount", grade: 5, curricula: []string{"SINGAPORE_MOE", "KURIKULUM_MERDEKA", "EXPLORER_SERIES"}, category: "WORD_PROBLEM", difficulty: 3, templateCode: "g5_percentage_discount", name: mathengine.LocaleText{EN: "Percentage & Discounts", ID: "Persentase & Diskon"}},
		{code: "ratio-two-quantities", grade: 5, curricula: []string{"SINGAPORE_MOE", "HOTS_WHEEL", "CHALLENGING_MATHS"}, category: "WORD_PROBLEM", difficulty: 4, heuristicCode: "DRAW_MODELS", ageBand: "8-11", templateCode: "g5_ratio_word_problem", name: mathengine.LocaleText{EN: "Ratio Bar-Model Problems", ID: "Soal Rasio Model Batang"}},
		{code: "geo-volume-cuboid", grade: 5, curricula: []string{"KURIKULUM_MERDEKA", "SINGAPORE_MOE", "CAMBRIDGE_0096"}, category: "CORE", difficulty: 3, templateCode: "g5_volume_cuboid", name: mathengine.LocaleText{EN: "Volume of Cuboids", ID: "Volume Balok"}},
		{code: "data-average", grade: 5, curricula: []string{"CAMBRIDGE_0096", "SINGAPORE_MOE", "KURIKULUM_MERDEKA"}, category: "CORE", difficulty: 3, templateCode: "g5_average_mean", name: mathengine.LocaleText{EN: "Average (Mean)", ID: "Rata-rata (Mean)"}},

		{code: "alg-linear-eq", grade: 6, curricula: []string{"SINGAPORE_MOE", "CAMBRIDGE_0096", "KURIKULUM_MERDEKA"}, category: "CORE", difficulty: 4, templateCode: "g6_algebra_linear", name: mathengine.LocaleText{EN: "Simple Linear Algebra", ID: "Aljabar Linear Dasar"}},
		{code: "rate-speed-dst", grade: 6, curricula: []string{"SINGAPORE_MOE", "KURIKULUM_MERDEKA", "EXPLORER_SERIES"}, category: "WORD_PROBLEM", difficulty: 4, templateCode: "g6_speed_distance_time", name: mathengine.LocaleText{EN: "Speed, Distance & Time", ID: "Kecepatan, Jarak & Waktu"}},
		{code: "geo-circles", grade: 6, curricula: []string{"KURIKULUM_MERDEKA", "SINGAPORE_MOE", "CAMBRIDGE_0096"}, category: "CORE", difficulty: 4, templateCode: "g6_circle_circumference", name: mathengine.LocaleText{EN: "Circumference of Circles", ID: "Keliling Lingkaran"}},
		{code: "hots-make-supposition", grade: 6, curricula: []string{"HOTS_WHEEL", "CHALLENGING_MATHS", "EXPLORER_SERIES"}, category: "HOTS", difficulty: 5, heuristicCode: "MAKE_SUPPOSITION", ageBand: "10-13", templateCode: "g6_supposition_hots", name: mathengine.LocaleText{EN: "Supposition Method", ID: "Metode Pengandaian"}},
	}
	templates := mathengine.Registry()
	tmplByCode := make(map[string]mathengine.TemplateMeta, len(templates))
	for _, tmpl := range templates {
		tmplByCode[tmpl.Code] = tmpl
	}
	for i := range catalog {
		if tmpl, ok := tmplByCode[catalog[i].templateCode]; ok {
			catalog[i].topicCode = tmpl.TopicCode
			catalog[i].topicName = tmpl.TopicName
		}
		catalog[i].order = i
	}
	knownSkills := make(map[string]bool)
	for _, entry := range catalog {
		knownSkills[entry.code] = true
	}
	for idx, tmpl := range templates {
		if knownSkills[tmpl.SkillCode] {
			continue
		}
		curricula := append([]string(nil), tmpl.Curricula...)
		if len(curricula) == 0 && tmpl.CurriculumCode != "" {
			curricula = []string{tmpl.CurriculumCode}
		}
		entry := skillCatalogEntry{
			code: tmpl.SkillCode, grade: tmpl.Grade,
			topicCode: tmpl.TopicCode, topicName: tmpl.TopicName,
			curricula: curricula, category: tmpl.Category,
			difficulty: tmpl.Difficulty, templateCode: tmpl.Code,
			name: tmpl.SkillName, heuristicCode: tmpl.HeuristicCode,
			ageBand: tmpl.AgeBand, order: len(catalog) + idx,
		}
		if entry.category == "" {
			entry.category = "CORE"
			switch tmpl.CurriculumCode {
			case "HOTS_WHEEL":
				entry.category = "HOTS"
			case "CHALLENGING_MATHS":
				entry.category = "CHALLENGING"
			case "EXPLORER_SERIES":
				entry.category = "EXPLORER"
			}
		}
		if entry.ageBand == "" && entry.category == "HOTS" {
			entry.ageBand = "8-11"
			if tmpl.Grade >= 5 {
				entry.ageBand = "10-13"
			} else if tmpl.Grade <= 2 {
				entry.ageBand = "6-9"
			}
		}
		catalog = append(catalog, entry)
		knownSkills[entry.code] = true
	}
	sort.SliceStable(catalog, func(i, j int) bool {
		if catalog[i].grade != catalog[j].grade {
			return catalog[i].grade < catalog[j].grade
		}
		oi := mathengine.TopicOrder(catalog[i].topicCode)
		oj := mathengine.TopicOrder(catalog[j].topicCode)
		if oi != oj {
			return oi < oj
		}
		return catalog[i].order < catalog[j].order
	})
	return catalog
}

type Handler struct {
	svc     *Service
	authSvc *auth.Service
}

func NewHandler(svc *Service, authSvc *auth.Service) *Handler {
	if svc != nil && authSvc != nil {
		svc.mu.Lock()
		alreadySet := svc.studentTZLookup != nil
		svc.mu.Unlock()
		if !alreadySet {
			svc.SetStudentTimezoneLookup(authSvc.LookupStudentTimezone)
		}
	}
	return &Handler{svc: svc, authSvc: authSvc}
}

type AuthQuery struct {
	CookieAccess  string `cookie:"pl_access"`
	Authorization string `header:"Authorization"`
	Locale        string `query:"locale" default:"en"`
}

func (h *Handler) resolvePrincipalInfo(ctx context.Context, in AuthQuery) (auth.Principal, string, error) {
	locale := in.Locale
	if locale != "id" {
		locale = "en"
	}
	tok := reqguard.Token(in.CookieAccess, in.Authorization)
	if h.authSvc != nil {
		if tok != "" {
			p, err := h.authSvc.ResolvePrincipal(ctx, tok)
			if err != nil {
				return auth.Principal{}, "", auth.ErrInvalidCredentials
			}
			if p == nil {
				return auth.Principal{}, "", auth.ErrInvalidCredentials
			}
			out := *p
			if out.Timezone == "" {
				out.Timezone = "Asia/Jakarta"
			}
			return out, locale, nil
		}
		return auth.Principal{}, "", auth.ErrInvalidCredentials
	}
	return auth.Principal{ID: "demo-pilot1", Role: auth.RoleStudent, Grade: 1, Timezone: "Asia/Jakarta"}, locale, nil
}

func (h *Handler) resolveStudent(ctx context.Context, in AuthQuery) (string, string, error) {
	p, locale, err := h.resolvePrincipalInfo(ctx, in)
	if err != nil {
		return "", "", err
	}
	return p.ID, locale, nil
}

func privateNoStoreMiddleware(ctx huma.Context, next func(huma.Context)) {
	ctx.SetHeader("Cache-Control", "private, no-store")
	ctx.SetHeader("Vary", "Cookie, Authorization")
	next(ctx)
}

func (h *Handler) RegisterRoutes(_ chi.Router, api huma.API) {
	h.registerMistakes(api)
	huma.Register(api, huma.Operation{
		OperationID: "training-curricula",
		Method:      http.MethodGet,
		Path:        "/api/v1/training/curricula",
		Summary:     "List all 6 Galaxy Training curriculum tracks",
		Tags:        []string{"Training"},
	}, func(_ context.Context, in *struct {
		Locale string `query:"locale" default:"en"`
	}) (*struct {
		Body struct {
			Curricula []CurriculumSummary `json:"curricula"`
		}
	}, error) {
		out := &struct {
			Body struct {
				Curricula []CurriculumSummary `json:"curricula"`
			}
		}{}
		out.Body.Curricula = h.svc.ListCurricula(in.Locale)
		return out, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "training-skills",
		Method:      http.MethodGet,
		Path:        "/api/v1/training/skills",
		Summary:     "List skills for a curriculum and grade with High Score stars and Proficiency %",
		Tags:        []string{"Training"},
		Security:    []map[string][]string{{"accessCookie": {}}, {"bearerAuth": {}}},
		Errors:      []int{http.StatusUnauthorized},
	}, func(ctx context.Context, in *struct {
		AuthQuery
		Curriculum string `query:"curriculum" default:"SINGAPORE_MOE"`
		Grade      int    `query:"grade" default:"1"`
		Difficulty string `query:"difficulty,omitempty"`
		StudentID  string `query:"studentId,omitempty"`
	}) (*struct {
		Body struct {
			Skills []SkillView `json:"skills"`
		}
	}, error) {
		studentID, locale, err := h.resolveStudent(ctx, in.AuthQuery)
		if err != nil {
			return nil, huma.Error401Unauthorized("unauthenticated")
		}
		if in.StudentID != "" && in.StudentID != studentID {
			if h.authSvc == nil {
				return nil, huma.Error403Forbidden("parent access required")
			}
			tok := reqguard.Token(in.CookieAccess, in.Authorization)
			principal, err := h.authSvc.ResolvePrincipal(ctx, tok)
			if err != nil {
				return nil, huma.Error401Unauthorized("authentication required")
			}
			if principal.Role != auth.RoleParent {
				return nil, huma.Error403Forbidden("parent access required")
			}
			if principal.SessionLocked {
				return nil, huma.Error403Forbidden("parent session locked; reauthentication required")
			}
			linked, err := h.svc.IsParentLinked(ctx, principal.ID, in.StudentID)
			if err != nil {
				return nil, huma.Error503ServiceUnavailable("training statistics unavailable")
			}
			if !linked {
				return nil, huma.Error403Forbidden("child is not linked to this parent")
			}
			studentID = in.StudentID
		}
		out := &struct {
			Body struct {
				Skills []SkillView `json:"skills"`
			}
		}{}
		out.Body.Skills, err = h.svc.ListSkillsFilteredContext(ctx, studentID, in.Curriculum, in.Grade, in.Difficulty, locale)
		if err != nil {
			if errors.Is(err, ErrInvalidDifficulty) {
				return nil, huma.Error400BadRequest(err.Error())
			}
			return nil, huma.Error503ServiceUnavailable("training statistics unavailable")
		}
		return out, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "training-hots-wheel",
		Method:      http.MethodGet,
		Path:        "/api/v1/training/hots",
		Summary:     "Get the 4-Quadrant / 9-Heuristic HOTS Constellation Wheel",
		Tags:        []string{"Training"},
		Security:    []map[string][]string{{"accessCookie": {}}, {"bearerAuth": {}}},
		Errors:      []int{http.StatusUnauthorized},
	}, func(ctx context.Context, in *struct {
		AuthQuery
		AgeBand    string `query:"ageBand" default:"ALL"`
		Difficulty string `query:"difficulty,omitempty"`
	}) (*struct {
		Body struct {
			Quadrants []HOTSQuadrant `json:"quadrants"`
		}
	}, error) {
		studentID, locale, err := h.resolveStudent(ctx, in.AuthQuery)
		if err != nil {
			return nil, huma.Error401Unauthorized("unauthenticated")
		}
		out := &struct {
			Body struct {
				Quadrants []HOTSQuadrant `json:"quadrants"`
			}
		}{}
		out.Body.Quadrants, err = h.svc.GetHOTSWheelFilteredContext(ctx, studentID, in.AgeBand, in.Difficulty, locale)
		if err != nil {
			if errors.Is(err, ErrInvalidDifficulty) {
				return nil, huma.Error400BadRequest(err.Error())
			}
			return nil, huma.Error503ServiceUnavailable("training statistics unavailable")
		}
		return out, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "training-review-queue",
		Method:      http.MethodGet,
		Path:        "/api/v1/training/review-queue",
		Summary:     "Get due-today spaced review skills ordered by oldest due date",
		Tags:        []string{"Training"},
		Security:    []map[string][]string{{"accessCookie": {}}, {"bearerAuth": {}}},
		Errors:      []int{http.StatusUnauthorized, http.StatusServiceUnavailable},
		Middlewares: huma.Middlewares{privateNoStoreMiddleware},
	}, func(ctx context.Context, in *struct {
		AuthQuery
	}) (*struct{ Body ReviewQueueView }, error) {
		p, locale, err := h.resolvePrincipalInfo(ctx, in.AuthQuery)
		if err != nil {
			return nil, huma.Error401Unauthorized("authentication required")
		}
		if p.Role == auth.RoleStudent && p.Timezone != "" {
			h.svc.SetStudentTimezone(p.ID, p.Timezone)
		}
		view, err := h.svc.GetReviewQueue(ctx, p.ID, p.Timezone, locale)
		if err != nil {
			return nil, huma.Error503ServiceUnavailable("unable to load review queue")
		}
		return &struct{ Body ReviewQueueView }{Body: view}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "training-start-session",
		Method:      http.MethodPost,
		Path:        "/api/v1/training/sessions",
		Summary:     "Start a Galaxy Training practice session with up to 10 questions",
		Tags:        []string{"Training"},
		Security:    []map[string][]string{{"accessCookie": {}}, {"bearerAuth": {}}},
	}, func(ctx context.Context, in *struct {
		AuthQuery
		Body struct {
			HeuristicCode  string `json:"heuristicCode,omitempty"`
			SkillCode      string `json:"skillCode" minLength:"1"`
			Difficulty     string `json:"difficulty,omitempty"`
			Curriculum     string `json:"curriculum,omitempty"`
			Grade          int    `json:"grade,omitempty"`
			ResumeEligible bool   `json:"resumeEligible,omitempty"`
		}
	}) (*struct{ Body PracticeSession }, error) {
		p, locale, err := h.resolvePrincipalInfo(ctx, in.AuthQuery)
		if err != nil {
			return nil, huma.Error401Unauthorized("authentication required")
		}
		if p.Role == auth.RoleStudent && p.Timezone != "" {
			h.svc.SetStudentTimezone(p.ID, p.Timezone)
		}
		sess, err := h.svc.StartPracticeSessionWithOptionsContext(ctx, p.ID, in.Body.SkillCode, locale, StartPracticeOptions{
			HeuristicCode:  in.Body.HeuristicCode,
			Difficulty:     in.Body.Difficulty,
			Curriculum:     in.Body.Curriculum,
			Grade:          in.Body.Grade,
			ResumeEligible: in.Body.ResumeEligible,
		})
		if err != nil {
			if errors.Is(err, ErrSkillNotFound) {
				return nil, huma.Error404NotFound(err.Error())
			}
			if errors.Is(err, ErrInvalidDifficulty) || errors.Is(err, ErrNoEligibleCandidate) {
				return nil, huma.Error400BadRequest(err.Error())
			}
			return nil, huma.Error503ServiceUnavailable("unable to start practice session")
		}
		return &struct{ Body PracticeSession }{Body: sess}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "training-active-session", Method: http.MethodGet, Path: "/api/v1/training/sessions/active",
		Summary: "Restore the latest unfinished practice session", Tags: []string{"Training"},
		Security: []map[string][]string{{"accessCookie": {}}, {"bearerAuth": {}}},
		Errors:   []int{http.StatusUnauthorized, http.StatusForbidden, http.StatusNotFound, http.StatusServiceUnavailable}, Middlewares: huma.Middlewares{privateNoStoreMiddleware},
	}, func(ctx context.Context, in *struct{ AuthQuery }) (*struct{ Body PracticeSession }, error) {
		p, locale, err := h.resolvePrincipalInfo(ctx, in.AuthQuery)
		if err != nil {
			return nil, huma.Error401Unauthorized("authentication required")
		}
		if p.Role != auth.RoleStudent {
			return nil, huma.Error403Forbidden("student session required")
		}
		sess, err := h.svc.ActivePracticeSession(ctx, p.ID, locale)
		if errors.Is(err, ErrSessionNotFound) {
			return nil, huma.Error404NotFound("no unfinished practice session")
		}
		if err != nil {
			return nil, huma.Error503ServiceUnavailable("unable to load practice session")
		}
		return &struct{ Body PracticeSession }{Body: sess}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "training-submit-answer",
		Method:      http.MethodPost,
		Path:        "/api/v1/training/sessions/submit",
		Summary:     "Grade a Galaxy Training practice answer and update Proficiency % and stars",
		Tags:        []string{"Training"},
		Security:    []map[string][]string{{"accessCookie": {}}, {"bearerAuth": {}}},
	}, func(ctx context.Context, in *struct {
		AuthQuery
		Body struct {
			SessionID     string            `json:"sessionId" minLength:"1"`
			QuestionIndex int               `json:"questionIndex" minimum:"1" maximum:"10"`
			Answers       map[string]string `json:"answers"`
		}
	}) (*struct {
		Body struct {
			Result          mathengine.GradeResult `json:"result"`
			Session         PracticeSession        `json:"session"`
			AlreadyAnswered bool                   `json:"alreadyAnswered" doc:"The question was answered before; result is that first answer's, and nothing was changed"`
			SubmittedAnswer map[string]string      `json:"submittedAnswer,omitempty" doc:"The first answer, when alreadyAnswered is true"`
		}
	}, error) {
		p, locale, err := h.resolvePrincipalInfo(ctx, in.AuthQuery)
		if err != nil {
			return nil, huma.Error401Unauthorized("authentication required")
		}
		tz := ""
		if p.Role == auth.RoleStudent {
			tz = p.Timezone
		}
		res, sess, err := h.svc.SubmitPracticeAnswerWithTZ(ctx, p.ID, in.Body.SessionID, tz, locale, in.Body.QuestionIndex, in.Body.Answers)
		if err != nil {
			return nil, huma.Error400BadRequest(err.Error())
		}
		out := &struct {
			Body struct {
				Result          mathengine.GradeResult `json:"result"`
				Session         PracticeSession        `json:"session"`
				AlreadyAnswered bool                   `json:"alreadyAnswered" doc:"The question was answered before; result is that first answer's, and nothing was changed"`
				SubmittedAnswer map[string]string      `json:"submittedAnswer,omitempty" doc:"The first answer, when alreadyAnswered is true"`
			}
		}{}
		out.Body.Result = res
		out.Body.Session = sess
		out.Body.AlreadyAnswered = sess.firstAnswer != nil
		out.Body.SubmittedAnswer = sess.firstAnswer
		return out, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "training-bookmark-question",
		Method:      http.MethodPost,
		Path:        "/api/v1/training/sessions/bookmark",
		Summary:     "Bookmark or unflag a question for post-session review",
		Tags:        []string{"Training"},
		Security:    []map[string][]string{{"accessCookie": {}}, {"bearerAuth": {}}},
		Middlewares: huma.Middlewares{privateNoStoreMiddleware},
	}, func(ctx context.Context, in *struct {
		AuthQuery
		Body struct {
			SessionID     string `json:"sessionId" minLength:"1"`
			QuestionIndex int    `json:"questionIndex" minimum:"1" maximum:"10"`
			Bookmarked    bool   `json:"bookmarked"`
		}
	}) (*struct{ Body BookmarkResponse }, error) {
		studentID, _, err := h.resolveStudent(ctx, in.AuthQuery)
		if err != nil {
			return nil, huma.Error401Unauthorized("authentication required")
		}
		res, err := h.svc.TogglePracticeBookmark(ctx, studentID, in.Body.SessionID, in.Body.QuestionIndex, in.Body.Bookmarked)
		if err != nil {
			if errors.Is(err, ErrSessionNotFound) {
				return nil, huma.Error404NotFound(err.Error())
			}
			return nil, huma.Error400BadRequest(err.Error())
		}
		return &struct{ Body BookmarkResponse }{Body: res}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "training-session-review",
		Method:      http.MethodGet,
		Path:        "/api/v1/training/sessions/{sessionId}/review",
		Summary:     "Review a practice session including flagged questions (solutions shown only for answered items)",
		Tags:        []string{"Training"},
		Security:    []map[string][]string{{"accessCookie": {}}, {"bearerAuth": {}}},
		Middlewares: huma.Middlewares{privateNoStoreMiddleware},
	}, func(ctx context.Context, in *struct {
		AuthQuery
		SessionID string `path:"sessionId" minLength:"1"`
	}) (*struct{ Body PracticeReviewView }, error) {
		studentID, locale, err := h.resolveStudent(ctx, in.AuthQuery)
		if err != nil {
			return nil, huma.Error401Unauthorized("authentication required")
		}
		view, err := h.svc.GetPracticeReview(ctx, studentID, in.SessionID, locale)
		if err != nil {
			if errors.Is(err, ErrSessionNotFound) {
				return nil, huma.Error404NotFound(err.Error())
			}
			return nil, huma.Error503ServiceUnavailable("unable to load practice review")
		}
		return &struct{ Body PracticeReviewView }{Body: view}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "training-speed-drill-start",
		Method:      http.MethodPost,
		Path:        "/api/v1/training/speed-drills",
		Summary:     "Start a server-timed 2-minute or 5-minute fluency speed drill",
		Tags:        []string{"Training"},
		Security:    []map[string][]string{{"accessCookie": {}}, {"bearerAuth": {}}},
		Middlewares: huma.Middlewares{privateNoStoreMiddleware},
	}, func(ctx context.Context, in *struct {
		AuthQuery
		Body struct {
			Grade       int    `json:"grade" minimum:"1" maximum:"6"`
			Curriculum  string `json:"curriculum,omitempty"`
			Difficulty  string `json:"difficulty,omitempty"`
			SkillCode   string `json:"skillCode,omitempty"`
			DurationSec int    `json:"durationSec" enum:"120,300"`
		}
	}) (*struct{ Body SpeedDrillView }, error) {
		p, locale, err := h.resolvePrincipalInfo(ctx, in.AuthQuery)
		if err != nil {
			return nil, huma.Error401Unauthorized("authentication required")
		}
		if p.Role == auth.RoleStudent && p.Timezone != "" {
			h.svc.SetStudentTimezone(p.ID, p.Timezone)
		}
		grade := in.Body.Grade
		if grade < 1 || grade > 6 {
			grade = p.Grade
		}
		view, err := h.svc.StartSpeedDrill(ctx, p.ID, StartSpeedDrillInput{
			Grade:            grade,
			Curriculum:       in.Body.Curriculum,
			DifficultyFilter: in.Body.Difficulty,
			SkillCode:        in.Body.SkillCode,
			DurationSec:      in.Body.DurationSec,
			Locale:           locale,
		})
		if err != nil {
			if errors.Is(err, ErrInvalidDrillDuration) || errors.Is(err, ErrInvalidDifficulty) {
				return nil, huma.Error400BadRequest(err.Error())
			}
			return nil, huma.Error404NotFound(err.Error())
		}
		return &struct{ Body SpeedDrillView }{Body: view}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "training-speed-drill-active",
		Method:      http.MethodGet,
		Path:        "/api/v1/training/speed-drills/active",
		Summary:     "Restore the speed drill that is still running or paused",
		Tags:        []string{"Training"},
		Security:    []map[string][]string{{"accessCookie": {}}, {"bearerAuth": {}}},
		Middlewares: huma.Middlewares{privateNoStoreMiddleware},
	}, func(ctx context.Context, in *struct{ AuthQuery }) (*struct{ Body SpeedDrillView }, error) {
		p, locale, err := h.resolvePrincipalInfo(ctx, in.AuthQuery)
		if err != nil {
			return nil, huma.Error401Unauthorized("authentication required")
		}
		view, err := h.svc.ActiveSpeedDrill(ctx, p.ID, locale)
		if errors.Is(err, ErrSpeedDrillNotFound) {
			return nil, huma.Error404NotFound("no speed drill to continue")
		}
		if err != nil {
			return nil, huma.Error503ServiceUnavailable("unable to load speed drill")
		}
		return &struct{ Body SpeedDrillView }{Body: view}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "training-speed-drill-get",
		Method:      http.MethodGet,
		Path:        "/api/v1/training/speed-drills/{drillId}",
		Summary:     "Fetch current server-authoritative state of a speed drill",
		Tags:        []string{"Training"},
		Security:    []map[string][]string{{"accessCookie": {}}, {"bearerAuth": {}}},
		Middlewares: huma.Middlewares{privateNoStoreMiddleware},
	}, func(ctx context.Context, in *struct {
		AuthQuery
		DrillID string `path:"drillId" minLength:"1"`
	}) (*struct{ Body SpeedDrillView }, error) {
		p, locale, err := h.resolvePrincipalInfo(ctx, in.AuthQuery)
		if err != nil {
			return nil, huma.Error401Unauthorized("authentication required")
		}
		view, err := h.svc.GetSpeedDrill(ctx, p.ID, in.DrillID, locale)
		if err != nil {
			if errors.Is(err, ErrSpeedDrillNotFound) {
				return nil, huma.Error404NotFound(err.Error())
			}
			return nil, huma.Error503ServiceUnavailable("unable to load speed drill")
		}
		return &struct{ Body SpeedDrillView }{Body: view}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "training-speed-drill-pause",
		Method:      http.MethodPost,
		Path:        "/api/v1/training/speed-drills/{drillId}/pause",
		Summary:     "Pause an active speed drill using the server clock",
		Tags:        []string{"Training"},
		Security:    []map[string][]string{{"accessCookie": {}}, {"bearerAuth": {}}},
		Middlewares: huma.Middlewares{privateNoStoreMiddleware},
	}, func(ctx context.Context, in *struct {
		AuthQuery
		DrillID string `path:"drillId" minLength:"1"`
	}) (*struct{ Body SpeedDrillView }, error) {
		p, locale, err := h.resolvePrincipalInfo(ctx, in.AuthQuery)
		if err != nil {
			return nil, huma.Error401Unauthorized("authentication required")
		}
		view, err := h.svc.PauseSpeedDrill(ctx, p.ID, in.DrillID, locale)
		if err != nil {
			switch {
			case errors.Is(err, ErrSpeedDrillNotFound):
				return nil, huma.Error404NotFound(err.Error())
			case errors.Is(err, ErrSpeedDrillExpired), errors.Is(err, ErrSpeedDrillFinished),
				errors.Is(err, ErrSpeedDrillNotActive), errors.Is(err, ErrSpeedDrillPauseLimit):
				return nil, huma.Error409Conflict(err.Error())
			default:
				return nil, huma.Error503ServiceUnavailable("unable to pause speed drill")
			}
		}
		return &struct{ Body SpeedDrillView }{Body: view}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "training-speed-drill-resume",
		Method:      http.MethodPost,
		Path:        "/api/v1/training/speed-drills/{drillId}/resume",
		Summary:     "Resume a paused speed drill using the server clock",
		Tags:        []string{"Training"},
		Security:    []map[string][]string{{"accessCookie": {}}, {"bearerAuth": {}}},
		Middlewares: huma.Middlewares{privateNoStoreMiddleware},
	}, func(ctx context.Context, in *struct {
		AuthQuery
		DrillID string `path:"drillId" minLength:"1"`
	}) (*struct{ Body SpeedDrillView }, error) {
		p, locale, err := h.resolvePrincipalInfo(ctx, in.AuthQuery)
		if err != nil {
			return nil, huma.Error401Unauthorized("authentication required")
		}
		view, err := h.svc.ResumeSpeedDrill(ctx, p.ID, in.DrillID, locale)
		if err != nil {
			switch {
			case errors.Is(err, ErrSpeedDrillNotFound):
				return nil, huma.Error404NotFound(err.Error())
			case errors.Is(err, ErrSpeedDrillExpired), errors.Is(err, ErrSpeedDrillFinished),
				errors.Is(err, ErrSpeedDrillNotPaused):
				return nil, huma.Error409Conflict(err.Error())
			default:
				return nil, huma.Error503ServiceUnavailable("unable to resume speed drill")
			}
		}
		return &struct{ Body SpeedDrillView }{Body: view}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "training-speed-drill-answer",
		Method:      http.MethodPost,
		Path:        "/api/v1/training/speed-drills/{drillId}/answer",
		Summary:     "Submit and server-grade a single answer in an active speed drill",
		Tags:        []string{"Training"},
		Security:    []map[string][]string{{"accessCookie": {}}, {"bearerAuth": {}}},
		Middlewares: huma.Middlewares{privateNoStoreMiddleware},
	}, func(ctx context.Context, in *struct {
		AuthQuery
		DrillID string `path:"drillId" minLength:"1"`
		Body    struct {
			QuestionIndex int               `json:"questionIndex" minimum:"1" maximum:"100"`
			Answers       map[string]string `json:"answers"`
		}
	}) (*struct{ Body SpeedDrillAnswerResponse }, error) {
		p, locale, err := h.resolvePrincipalInfo(ctx, in.AuthQuery)
		if err != nil {
			return nil, huma.Error401Unauthorized("authentication required")
		}
		if err := reqguard.ValidateAnswers(in.Body.Answers); err != nil {
			return nil, huma.Error400BadRequest(err.Error())
		}
		res, err := h.svc.SubmitSpeedDrillAnswer(ctx, p.ID, in.DrillID, p.Timezone, locale, in.Body.QuestionIndex, in.Body.Answers)
		if err != nil {
			switch {
			case errors.Is(err, ErrSpeedDrillNotFound):
				return nil, huma.Error404NotFound(err.Error())
			case errors.Is(err, ErrSpeedDrillPaused), errors.Is(err, ErrSpeedDrillExpired),
				errors.Is(err, ErrSpeedDrillFinished), errors.Is(err, ErrQuestionAlreadyLocked):
				return nil, huma.Error409Conflict(err.Error())
			case errors.Is(err, ErrInvalidQuestionIndex), errors.Is(err, mathengine.ErrBlankAnswer):
				return nil, huma.Error400BadRequest(err.Error())
			default:
				return nil, huma.Error503ServiceUnavailable("unable to submit speed drill answer")
			}
		}
		return &struct{ Body SpeedDrillAnswerResponse }{Body: res}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "training-speed-drill-bookmark",
		Method:      http.MethodPost,
		Path:        "/api/v1/training/speed-drills/{drillId}/bookmark",
		Summary:     "Bookmark or unflag a speed drill question for post-sprint review",
		Tags:        []string{"Training"},
		Security:    []map[string][]string{{"accessCookie": {}}, {"bearerAuth": {}}},
		Middlewares: huma.Middlewares{privateNoStoreMiddleware},
	}, func(ctx context.Context, in *struct {
		AuthQuery
		DrillID string `path:"drillId" minLength:"1"`
		Body    struct {
			QuestionIndex int  `json:"questionIndex" minimum:"1" maximum:"100"`
			Bookmarked    bool `json:"bookmarked"`
		}
	}) (*struct{ Body BookmarkResponse }, error) {
		p, _, err := h.resolvePrincipalInfo(ctx, in.AuthQuery)
		if err != nil {
			return nil, huma.Error401Unauthorized("authentication required")
		}
		res, err := h.svc.ToggleSpeedDrillBookmark(ctx, p.ID, in.DrillID, in.Body.QuestionIndex, in.Body.Bookmarked)
		if err != nil {
			if errors.Is(err, ErrSpeedDrillNotFound) {
				return nil, huma.Error404NotFound(err.Error())
			}
			return nil, huma.Error400BadRequest(err.Error())
		}
		return &struct{ Body BookmarkResponse }{Body: res}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "training-speed-drill-finish",
		Method:      http.MethodPost,
		Path:        "/api/v1/training/speed-drills/{drillId}/finish",
		Summary:     "Finish a speed drill idempotently and return the server-computed summary",
		Tags:        []string{"Training"},
		Security:    []map[string][]string{{"accessCookie": {}}, {"bearerAuth": {}}},
		Middlewares: huma.Middlewares{privateNoStoreMiddleware},
	}, func(ctx context.Context, in *struct {
		AuthQuery
		DrillID string `path:"drillId" minLength:"1"`
	}) (*struct{ Body SpeedDrillView }, error) {
		p, locale, err := h.resolvePrincipalInfo(ctx, in.AuthQuery)
		if err != nil {
			return nil, huma.Error401Unauthorized("authentication required")
		}
		view, err := h.svc.FinishSpeedDrill(ctx, p.ID, in.DrillID, locale)
		if err != nil {
			if errors.Is(err, ErrSpeedDrillNotFound) {
				return nil, huma.Error404NotFound(err.Error())
			}
			return nil, huma.Error503ServiceUnavailable("unable to finish speed drill")
		}
		return &struct{ Body SpeedDrillView }{Body: view}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "training-weekly-goal-get",
		Method:      http.MethodGet,
		Path:        "/api/v1/training/weekly-goal",
		Summary:     "Get the student's weekly practice goal and real-time progress across Daily Orbit and Training",
		Tags:        []string{"Training"},
		Security:    []map[string][]string{{"accessCookie": {}}, {"bearerAuth": {}}},
		Middlewares: huma.Middlewares{privateNoStoreMiddleware},
	}, func(ctx context.Context, in *struct {
		AuthQuery
		StudentID string `query:"studentId,omitempty"`
	}) (*struct{ Body WeeklyGoalView }, error) {
		p, _, err := h.resolvePrincipalInfo(ctx, in.AuthQuery)
		if err != nil {
			return nil, huma.Error401Unauthorized("authentication required")
		}
		if p.Role == auth.RoleParent && p.SessionLocked {
			return nil, huma.Error403Forbidden("parent session locked; reauthentication required")
		}
		targetID := p.ID
		tz := p.Timezone
		if in.StudentID != "" && in.StudentID != p.ID {
			if p.Role != auth.RoleParent {
				return nil, huma.Error403Forbidden("parent access required")
			}
			linked, err := h.svc.IsParentLinked(ctx, p.ID, in.StudentID)
			if err != nil {
				return nil, huma.Error503ServiceUnavailable("weekly goal unavailable")
			}
			if !linked {
				return nil, huma.Error403Forbidden("child is not linked to this parent")
			}
			targetID = in.StudentID
			tz = ""
		} else if p.Role == auth.RoleParent {
			return nil, huma.Error400BadRequest("studentId is required for parent accounts")
		} else if p.Role != auth.RoleStudent {
			return nil, huma.Error403Forbidden("student or parent access required")
		}
		view, err := h.svc.GetWeeklyGoal(ctx, targetID, tz)
		if err != nil {
			return nil, huma.Error503ServiceUnavailable("weekly goal unavailable")
		}
		return &struct{ Body WeeklyGoalView }{Body: view}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "training-weekly-goal-update",
		Method:      http.MethodPut,
		Path:        "/api/v1/training/weekly-goal",
		Summary:     "Configure a student's weekly practice goal (questions solved or active days)",
		Tags:        []string{"Training"},
		Security:    []map[string][]string{{"accessCookie": {}}, {"bearerAuth": {}}},
		Middlewares: huma.Middlewares{privateNoStoreMiddleware},
	}, func(ctx context.Context, in *struct {
		AuthQuery
		Body struct {
			StudentID   string `json:"studentId,omitempty"`
			GoalType    string `json:"goalType" enum:"QUESTIONS,ACTIVE_DAYS"`
			TargetValue int    `json:"targetValue" minimum:"1" maximum:"500"`
		}
	}) (*struct{ Body WeeklyGoalView }, error) {
		p, _, err := h.resolvePrincipalInfo(ctx, in.AuthQuery)
		if err != nil {
			return nil, huma.Error401Unauthorized("authentication required")
		}
		if p.Role == auth.RoleParent {
			if p.SessionLocked {
				return nil, huma.Error403Forbidden("parent session locked; reauthentication required")
			}
			if h.authSvc != nil {
				if err := h.authSvc.RequireParentReauth(ctx, p); err != nil {
					if errors.Is(err, auth.ErrSessionLocked) || errors.Is(err, auth.ErrParentReauthRequired) {
						return nil, huma.Error403Forbidden("parent reauthentication required")
					}
					return nil, huma.Error503ServiceUnavailable("unable to verify parent session")
				}
			}
		}
		targetID := p.ID
		tz := p.Timezone
		if in.Body.StudentID != "" && in.Body.StudentID != p.ID {
			if p.Role != auth.RoleParent {
				return nil, huma.Error403Forbidden("parent access required")
			}
			linked, err := h.svc.IsParentLinked(ctx, p.ID, in.Body.StudentID)
			if err != nil {
				return nil, huma.Error503ServiceUnavailable("weekly goal unavailable")
			}
			if !linked {
				return nil, huma.Error403Forbidden("child is not linked to this parent")
			}
			targetID = in.Body.StudentID
			tz = ""
		} else if p.Role == auth.RoleParent {
			return nil, huma.Error400BadRequest("studentId is required for parent accounts")
		} else if p.Role != auth.RoleStudent {
			return nil, huma.Error403Forbidden("student or parent access required")
		}
		view, err := h.svc.UpdateWeeklyGoal(ctx, targetID, tz, string(p.Role), in.Body.GoalType, in.Body.TargetValue)
		if err != nil {
			if errors.Is(err, ErrInvalidWeeklyGoal) {
				return nil, huma.Error400BadRequest(err.Error())
			}
			return nil, huma.Error503ServiceUnavailable("weekly goal unavailable")
		}
		return &struct{ Body WeeklyGoalView }{Body: view}, nil
	})
}
