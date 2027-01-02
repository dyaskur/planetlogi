package supernova

import (
	"context"
	"crypto/rand"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"net/http"
	"sync"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/auth"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/mistakes"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/economy"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/reqguard"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/state"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/timewindow"
)

const (
	SuperSightDiffCount  = 5
	SuperSightMaxWrong   = 5
	SuperSightPointsEach = 10
	SuperSightTimeLimitS = 300
	WarpDurationS        = 120
	// WarpFinishGraceS lets slow network submissions land just past the
	// server-side deadline before the session expires.
	WarpFinishGraceS = 3
	// WarpMaxPauses matches the Speed Drill limit, so pausing stays a break and
	// not a way to work out every answer off the clock.
	WarpMaxPauses      = 3
	HubHistoryPageSize = 20
	HistoryCap         = 100

	// CodeSessionNotFound is returned in the HTTP 404 body when a Super Sight
	// or Super Warp session does not exist, has already been deleted, or was
	// purged after expiring.
	CodeSessionNotFound = "SESSION_NOT_FOUND"

	staleSessionRetention = 24 * time.Hour
)

var (
	ErrSuperNovaClosed = errors.New("super nova challenge is open Mon-Sat 06:00-22:00 local time")
	ErrSightNotFound   = errors.New("super sight session not found")
	ErrSessionEnded    = errors.New("super sight session already ended")
	// ErrRewardPending signals the ledger could not be reached, so the score
	// was not recorded; the client can safely retry.
	ErrRewardPending = errors.New("super nova score could not be recorded; try again")
	ErrWarpNotFound  = errors.New("super warp session not found")
	// ErrWarpExpired accompanies a valid score of 0: the answers arrived after
	// the deadline, which is not the same as having solved nothing.
	ErrWarpExpired    = errors.New("super warp time is up")
	ErrWarpFinished   = errors.New("super warp session already finished")
	ErrWarpPauseLimit = errors.New("super warp pause limit reached")
	// ErrWarpPauseOrder refuses a pause or resume that is not about the current
	// moment of the sprint, so a success always means that the clock did it.
	ErrWarpPauseOrder = errors.New("super warp pause number is out of order")
)

type sessionErrorModel struct {
	huma.ErrorModel
	Code string `json:"code"`
}

func (e *sessionErrorModel) Error() string {
	return e.Detail
}

func (e *sessionErrorModel) GetStatus() int {
	return e.Status
}

func errSessionNotFound(msg string) huma.StatusError {
	return &sessionErrorModel{
		ErrorModel: huma.ErrorModel{
			Title:  http.StatusText(http.StatusNotFound),
			Status: http.StatusNotFound,
			Detail: msg,
		},
		Code: CodeSessionNotFound,
	}
}

// stateStore is the subset of state.PGStore needed by Super Nova. Using an
// interface lets unit tests verify restart/multi-instance persistence without
// requiring a live PostgreSQL instance.
type stateStore interface {
	Load(ctx context.Context, studentID, module string, dest any) (bool, error)
	SaveMerged(ctx context.Context, studentID, module string, merge func(current []byte) (any, error)) error
}

// supernovaProgressDoc is the durable weekly score + score history document
// per student, so diamond S totals survive restarts. Recorded keeps the
// session IDs already persisted, so a ledger duplicate (a previous attempt
// applied the reward but the durable write failed) is written exactly once.
type supernovaProgressDoc struct {
	Weekly        map[string]int      `json:"weekly"`
	History       []ScoreHistoryEntry `json:"history"`
	Recorded      map[string]bool     `json:"recorded,omitempty"`
	SightAttempts map[string]int      `json:"sightAttempts,omitempty"`
}

type persistedSightState struct {
	ID         string        `json:"id"`
	StudentID  string        `json:"studentId"`
	PuzzleID   string        `json:"puzzleId"`
	Seed       int64         `json:"seed"`
	TitleEN    string        `json:"titleEn"`
	TitleID    string        `json:"titleId"`
	Targets    []DiffTarget  `json:"targets"`
	SceneA     []SceneObject `json:"sceneA,omitempty"`
	SceneB     []SceneObject `json:"sceneB,omitempty"`
	Found      int           `json:"found"`
	Wrong      int           `json:"wrong"`
	Score      int           `json:"score"`
	Completed  bool          `json:"completed"`
	Ending     bool          `json:"ending"`
	EndReason  string        `json:"endReason,omitempty"`
	IsPractice bool          `json:"isPractice"`
	Deadline   time.Time     `json:"deadline"`
	WeekKey    string        `json:"weekKey,omitempty"`
	Timezone   string        `json:"timezone,omitempty"`
}

type persistedWarpState struct {
	ID               string   `json:"id"`
	StudentID        string   `json:"studentId"`
	IsPractice       bool     `json:"isPractice"`
	Templates        []string `json:"templates"`
	TemplateVersions []int    `json:"templateVersions,omitempty"`
	Seeds            []int64  `json:"seeds"`
	Score            int      `json:"score"`
	Finished         bool     `json:"finished"`
	Graded           bool     `json:"graded"`
	OnTime           bool     `json:"onTime"`
	// FinishedAt is when it was graded; a sprint can end long after its deadline when it was paused.
	FinishedAt time.Time `json:"finishedAt,omitempty"`
	// Answers are the graded ones, kept for the mistake bank and the review.
	Answers    map[int]map[string]string `json:"answers,omitempty"`
	Deadline   time.Time                 `json:"deadline"`
	PausedAt   time.Time                 `json:"pausedAt,omitempty"`
	PauseCount int                       `json:"pauseCount"`
	WeekKey    string                    `json:"weekKey,omitempty"`
	Timezone   string                    `json:"timezone,omitempty"`
}

type supernovaSessionsDoc struct {
	Sight map[string]*persistedSightState `json:"sight,omitempty"`
	Warp  map[string]*persistedWarpState  `json:"warp,omitempty"`
}

const (
	supernovaProgressModule = "supernova_progress_v1"
	supernovaSessionsModule = "supernova_sessions_v1"
)

type DiffTarget struct {
	ID     int     `json:"id"`
	X      float64 `json:"x"`
	Y      float64 `json:"y"`
	Radius float64 `json:"radius"`
	Found  bool    `json:"found"`
}

type SuperSightSession struct {
	SessionID   string        `json:"sessionId"`
	PuzzleID    string        `json:"puzzleId"`
	Title       string        `json:"title"`
	FoundCount  int           `json:"foundCount"`
	WrongCount  int           `json:"wrongCount"`
	MaxWrong    int           `json:"maxWrong"`
	Score       int           `json:"score"`
	Completed   bool          `json:"completed"`
	EndReason   string        `json:"endReason,omitempty" enum:"completed,too_many_wrong,time_up,left" doc:"Why the round ended. Absent while it is running."`
	FoundPoints []DiffTarget  `json:"foundPoints"`
	SceneA      []SceneObject `json:"sceneA"`
	SceneB      []SceneObject `json:"sceneB"`
	TimeLimitS  int           `json:"timeLimitSec"`
}

type ScoreHistoryEntry struct {
	ID         string    `json:"id"`
	Mode       string    `json:"mode"` // SUPER_SIGHT | SUPER_WARP
	IsPractice bool      `json:"isPractice"`
	Score      int       `json:"score"`
	RecordedAt time.Time `json:"recordedAt"`
}

type HubSummary struct {
	IsOpen             bool                `json:"isOpen"`
	WindowNotice       string              `json:"windowNotice,omitempty"`
	NextOpenAt         *time.Time          `json:"nextOpenAt,omitempty"`
	WeeklyDiamondScore int                 `json:"weeklyDiamondScore"`
	History            []ScoreHistoryEntry `json:"history"`
	HistoryPage        int                 `json:"historyPage"`
	HistoryPages       int                 `json:"historyPages"`
	PageSize           int                 `json:"historyPageSize"`
}

type WarpQuestion struct {
	Index    int                         `json:"index"`
	Question mathengine.RenderedQuestion `json:"question"`
}

type SuperWarpStart struct {
	SessionID  string         `json:"sessionId"`
	IsPractice bool           `json:"isPractice"`
	DurationS  int            `json:"durationSec"`
	AutoSkipS  int            `json:"autoSkipSec"`
	PausesLeft int            `json:"pausesLeft"`
	Questions  []WarpQuestion `json:"questions"`
}

// SuperWarpResult is the answer to the end of a sprint. Review is sent only then,
// because it holds the solutions.
type SuperWarpResult struct {
	Score   int                         `json:"score"`
	Expired bool                        `json:"expired"`
	Hub     HubSummary                  `json:"hub"`
	Review  []mathengine.QuestionReview `json:"review,omitempty"`
}

// WarpClock is the server clock of a running or paused sprint. RemainingS
// leaves out the network grace, so the page never shows time that is not there.
type WarpClock struct {
	SessionID  string `json:"sessionId"`
	Paused     bool   `json:"paused"`
	RemainingS int    `json:"remainingSec"`
	PausesLeft int    `json:"pausesLeft"`
}

type sightState struct {
	id        string
	studentID string
	puzzleID  string
	seed      int64
	title     mathengine.LocaleText
	targets   []DiffTarget
	sceneA    []SceneObject
	sceneB    []SceneObject
	found     int
	wrong     int
	score     int
	completed bool
	// ending freezes the session once its end condition is reached but the
	// score record is still pending (ledger failure): no further tap may
	// change the score, retries only attempt to persist the frozen score.
	ending     bool
	endReason  string // one of the SightEnd* reasons once the round has ended
	isPractice bool
	deadline   time.Time
	weekKey    string
	timezone   string
}

func (st *sightState) toPersisted() *persistedSightState {
	targets := make([]DiffTarget, len(st.targets))
	copy(targets, st.targets)
	return &persistedSightState{
		ID:         st.id,
		StudentID:  st.studentID,
		PuzzleID:   st.puzzleID,
		Seed:       st.seed,
		TitleEN:    st.title.EN,
		TitleID:    st.title.ID,
		Targets:    targets,
		Found:      st.found,
		Wrong:      st.wrong,
		Score:      st.score,
		Completed:  st.completed,
		Ending:     st.ending,
		EndReason:  st.endReason,
		IsPractice: st.isPractice,
		Deadline:   st.deadline,
		WeekKey:    st.weekKey,
		Timezone:   st.timezone,
	}
}

func sightFromPersisted(ps *persistedSightState) *sightState {
	// Saved seeds already identify the exact layout, including pre-partition sessions.
	puzzle := sightPuzzleFromSeed(ps.Seed, ps.IsPractice, ps.PuzzleID)
	targets := ps.Targets
	if len(targets) == 0 {
		targets = puzzle.targets
	} else {
		copied := make([]DiffTarget, len(targets))
		copy(copied, targets)
		targets = copied
	}
	sceneA := ps.SceneA
	if len(sceneA) == 0 {
		sceneA = puzzle.sceneA
	}
	sceneB := ps.SceneB
	if len(sceneB) == 0 {
		sceneB = puzzle.sceneB
	}
	return &sightState{
		id:         ps.ID,
		studentID:  ps.StudentID,
		puzzleID:   ps.PuzzleID,
		seed:       ps.Seed,
		title:      mathengine.LocaleText{EN: ps.TitleEN, ID: ps.TitleID},
		targets:    targets,
		sceneA:     sceneA,
		sceneB:     sceneB,
		found:      ps.Found,
		wrong:      ps.Wrong,
		score:      ps.Score,
		completed:  ps.Completed,
		ending:     ps.Ending,
		endReason:  ps.EndReason,
		isPractice: ps.IsPractice,
		deadline:   ps.Deadline,
		weekKey:    ps.WeekKey,
		timezone:   ps.Timezone,
	}
}

type warpState struct {
	id               string
	studentID        string
	isPractice       bool
	templates        []string
	templateVersions []int
	seeds            []int64
	score            int
	finished         bool
	// graded means the answers were graded once and the score is frozen;
	// new input is no longer accepted, retries only (re)record the score.
	graded   bool
	onTime   bool                      // graded before the server deadline (expired grades score 0)
	answers  map[int]map[string]string // the graded answers, by question number
	deadline time.Time
	// pausedAt is set while the sprint is paused: its clock stands still there
	// until ResumeSuperWarp moves the deadline by the length of the pause.
	pausedAt time.Time
	// pauseCount is the number of the latest pause, counted from 1.
	pauseCount int
	weekKey    string
	finishedAt time.Time
	timezone   string
}

func (ws *warpState) toPersisted() *persistedWarpState {
	tpls := make([]string, len(ws.templates))
	copy(tpls, ws.templates)
	vers := make([]int, len(ws.templateVersions))
	copy(vers, ws.templateVersions)
	seeds := make([]int64, len(ws.seeds))
	copy(seeds, ws.seeds)
	return &persistedWarpState{
		ID:               ws.id,
		StudentID:        ws.studentID,
		IsPractice:       ws.isPractice,
		Templates:        tpls,
		TemplateVersions: vers,
		Seeds:            seeds,
		Score:            ws.score,
		Finished:         ws.finished,
		Graded:           ws.graded,
		OnTime:           ws.onTime,
		FinishedAt:       ws.finishedAt,
		Answers:          ws.answers,
		Deadline:         ws.deadline,
		PausedAt:         ws.pausedAt,
		PauseCount:       ws.pauseCount,
		WeekKey:          ws.weekKey,
		Timezone:         ws.timezone,
	}
}

func warpFromPersisted(pw *persistedWarpState) *warpState {
	tpls := make([]string, len(pw.Templates))
	copy(tpls, pw.Templates)
	vers := make([]int, len(pw.TemplateVersions))
	copy(vers, pw.TemplateVersions)
	seeds := make([]int64, len(pw.Seeds))
	copy(seeds, pw.Seeds)
	return &warpState{
		id:               pw.ID,
		studentID:        pw.StudentID,
		isPractice:       pw.IsPractice,
		templates:        tpls,
		templateVersions: vers,
		seeds:            seeds,
		score:            pw.Score,
		finished:         pw.Finished,
		graded:           pw.Graded,
		onTime:           pw.OnTime,
		finishedAt:       pw.FinishedAt,
		answers:          pw.Answers,
		deadline:         pw.Deadline,
		pausedAt:         pw.PausedAt,
		pauseCount:       pw.PauseCount,
		weekKey:          pw.WeekKey,
		timezone:         pw.Timezone,
	}
}

// stale tells whether the sprint can be forgotten. A paused one waits for the
// student; a graded one is kept for a day, for a repeated finish.
func (ws *warpState) stale(now time.Time) bool {
	switch {
	case !ws.finishedAt.IsZero():
		return now.After(ws.finishedAt.Add(staleSessionRetention))
	case ws.graded || ws.pausedAt.IsZero():
		return now.After(ws.deadline.Add(staleSessionRetention))
	}
	return false
}

// clockNow is the moment the sprint's own clock shows.
func (ws *warpState) clockNow(now time.Time) time.Time {
	if !ws.pausedAt.IsZero() {
		return ws.pausedAt
	}
	return now
}

func (ws *warpState) view(now time.Time) WarpClock {
	left := ws.deadline.Sub(ws.clockNow(now)) - WarpFinishGraceS*time.Second
	return WarpClock{
		SessionID:  ws.id,
		Paused:     !ws.pausedAt.IsZero(),
		RemainingS: max(0, int(math.Ceil(left.Seconds()))),
		PausesLeft: WarpMaxPauses - ws.pauseCount,
	}
}

type Service struct {
	mu               sync.Mutex
	ledger           economy.Ledger
	pool             *pgxpool.Pool
	store            stateStore
	weeklyScores     map[string]int // studentID:weekKey -> diamond S score
	sightAttempts    map[string]int // studentID:weekKey -> challenge sight attempts
	history          map[string][]ScoreHistoryEntry
	progressLoaded   map[string]bool
	recordedSessions map[string]bool // studentID:sessionID -> already added to score/history
	sightSess        map[string]*sightState
	warpSess         map[string]*warpState
	seq              int
	nowClock         func() time.Time
	enforceOpen      bool
}

func NewService(ledger economy.Ledger) *Service {
	return &Service{
		ledger:           ledger,
		weeklyScores:     make(map[string]int),
		sightAttempts:    make(map[string]int),
		history:          make(map[string][]ScoreHistoryEntry),
		progressLoaded:   make(map[string]bool),
		recordedSessions: make(map[string]bool),
		sightSess:        make(map[string]*sightState),
		warpSess:         make(map[string]*warpState),
		seq:              100,
		nowClock:         time.Now,
		// Ranked windows are enforced by default in production; tests and
		// demos can relax it via config (SUPERNOVA_ENFORCE_OPEN) or the
		// SetEnforceWindow setter. Per-question auto-skip stays client-side.
		enforceOpen: true,
	}
}

// NewServiceWithStore wires a durable state store (PGStore in production, or
// an in-memory fake in tests) so active sessions, weekly scores, and history
// survive restarts.
func NewServiceWithStore(store stateStore, ledger economy.Ledger) *Service {
	s := NewService(ledger)
	s.store = store
	return s
}

// NewServiceWithPG wires the durable phase2_state store, so active sessions,
// weekly diamond S scores, and history survive restarts.
func NewServiceWithPG(pool *pgxpool.Pool, ledger economy.Ledger) *Service {
	s := NewServiceWithStore(state.NewPGStore(pool), ledger)
	s.pool = pool
	return s
}

// SetEnforceWindow toggles whether the ranked schedule window is enforced
// server-side (true in production; false only for local demos/tests).
func (s *Service) SetEnforceWindow(enforce bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.enforceOpen = enforce
}

func (s *Service) SetClockForTest(fn func() time.Time) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.nowClock = fn
}

// newSessionID returns a random session ID so reward ledger keys are unique
// across process restarts (CR-10).
func newSessionID(prefix string) string {
	var b [8]byte
	if _, err := rand.Read(b[:]); err != nil {
		return fmt.Sprintf("%s-%d", prefix, time.Now().UnixNano())
	}
	return prefix + "-" + hex.EncodeToString(b[:])
}

// randSeed returns a random positive question seed.
func randSeed() int64 {
	var b [8]byte
	if _, err := rand.Read(b[:]); err != nil {
		return time.Now().UnixNano()
	}
	v := int64(binary.BigEndian.Uint64(b[:]))
	if v < 0 {
		v = -v
	}
	if v == 0 {
		return 1
	}
	return v
}

func (s *Service) weekKey(tz string) string {
	return timewindow.ISOWeekKey(s.nowClock(), tz)
}

// pruneStaleSessions drops the sessions that nobody needs any more. A Super
// Sight round stays until its score is recorded, however old it is:
// settleOverdueSightLocked records it and removes it.
func pruneStaleSessions(doc *supernovaSessionsDoc, now time.Time) {
	for id, st := range doc.Sight {
		if st == nil || st.Completed {
			delete(doc.Sight, id)
		}
	}
	for id, ws := range doc.Warp {
		// A finished sprint stays for a day, so that a repeated finish gets the same result.
		if ws == nil || warpFromPersisted(ws).stale(now) {
			delete(doc.Warp, id)
		}
	}
}

func (s *Service) persistSightLocked(ctx context.Context, studentID string, st *sightState, deleteSession bool) error {
	if s.store == nil {
		return nil
	}
	now := s.nowClock()
	return s.store.SaveMerged(ctx, studentID, supernovaSessionsModule, func(current []byte) (any, error) {
		var doc supernovaSessionsDoc
		if len(current) > 0 {
			if err := json.Unmarshal(current, &doc); err != nil {
				return nil, err
			}
		}
		if doc.Sight == nil {
			doc.Sight = map[string]*persistedSightState{}
		}
		if doc.Warp == nil {
			doc.Warp = map[string]*persistedWarpState{}
		}
		pruneStaleSessions(&doc, now)
		if deleteSession {
			delete(doc.Sight, st.id)
		} else {
			doc.Sight[st.id] = st.toPersisted()
		}
		return doc, nil
	})
}

func (s *Service) persistWarpLocked(ctx context.Context, studentID string, ws *warpState, deleteSession bool) error {
	if s.store == nil {
		return nil
	}
	now := s.nowClock()
	return s.store.SaveMerged(ctx, studentID, supernovaSessionsModule, func(current []byte) (any, error) {
		var doc supernovaSessionsDoc
		if len(current) > 0 {
			if err := json.Unmarshal(current, &doc); err != nil {
				return nil, err
			}
		}
		if doc.Sight == nil {
			doc.Sight = map[string]*persistedSightState{}
		}
		if doc.Warp == nil {
			doc.Warp = map[string]*persistedWarpState{}
		}
		pruneStaleSessions(&doc, now)
		if deleteSession {
			delete(doc.Warp, ws.id)
		} else {
			doc.Warp[ws.id] = ws.toPersisted()
		}
		return doc, nil
	})
}

func (s *Service) loadSightLocked(ctx context.Context, studentID, sessionID string) (*sightState, bool, error) {
	now := s.nowClock()
	if st, ok := s.sightSess[sessionID]; ok {
		if st.studentID != studentID {
			return nil, false, nil
		}
		if now.After(st.deadline.Add(staleSessionRetention)) {
			if err := s.closeSightLocked(ctx, st, true); err != nil {
				return nil, false, err
			}
			delete(s.sightSess, sessionID)
			return nil, false, nil
		}
		return st, true, nil
	}
	if s.store == nil {
		return nil, false, nil
	}
	var doc supernovaSessionsDoc
	found, err := s.store.Load(ctx, studentID, supernovaSessionsModule, &doc)
	if err != nil {
		return nil, false, err
	}
	if !found || doc.Sight == nil {
		return nil, false, nil
	}
	ps, ok := doc.Sight[sessionID]
	if !ok || ps == nil || ps.StudentID != studentID {
		return nil, false, nil
	}
	st := sightFromPersisted(ps)
	if now.After(st.deadline.Add(staleSessionRetention)) {
		return nil, false, s.closeSightLocked(ctx, st, true)
	}
	s.sightSess[sessionID] = st
	return st, true, nil
}

func (s *Service) loadWarpLocked(ctx context.Context, studentID, sessionID string) (*warpState, bool, error) {
	now := s.nowClock()
	if ws, ok := s.warpSess[sessionID]; ok {
		if ws.studentID != studentID {
			return nil, false, nil
		}
		if !ws.stale(now) {
			return ws, true, nil
		}
		// The saved sprint may be newer: paused or graded by another instance.
		delete(s.warpSess, sessionID)
	}
	if s.store == nil {
		return nil, false, nil
	}
	var doc supernovaSessionsDoc
	found, err := s.store.Load(ctx, studentID, supernovaSessionsModule, &doc)
	if err != nil {
		return nil, false, err
	}
	if !found || doc.Warp == nil {
		return nil, false, nil
	}
	pw, ok := doc.Warp[sessionID]
	if !ok || pw == nil || pw.StudentID != studentID {
		return nil, false, nil
	}
	ws := warpFromPersisted(pw)
	if ws.stale(now) {
		_ = s.persistWarpLocked(ctx, studentID, ws, true)
		return nil, false, nil
	}
	s.warpSess[sessionID] = ws
	return ws, true, nil
}

func (s *Service) GetHub(ctx context.Context, studentID, tz string, page int) HubSummary {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.ensureProgressLocked(ctx, studentID)
	// Best effort: a round that can't be recorded now stays for the next visit.
	_ = s.settleOverdueSightLocked(ctx, studentID)
	now := s.nowClock()
	eval := timewindow.Evaluate(now, tz, timewindow.SuperNovaWindow)
	isOpen := !s.enforceOpen || eval.IsOpen
	var nextOpenAt *time.Time
	if !isOpen {
		next := timewindow.NextOpenTime(now, tz, timewindow.SuperNovaWindow)
		nextOpenAt = &next
	}
	hist := s.history[studentID]
	total := len(hist)
	pages := (total + HubHistoryPageSize - 1) / HubHistoryPageSize
	if page < 1 {
		page = 1
	}
	if pages > 0 && page > pages {
		page = pages
	}
	start := (page - 1) * HubHistoryPageSize
	if start > total {
		start = total
	}
	end := start + HubHistoryPageSize
	if end > total {
		end = total
	}
	if hist == nil {
		hist = []ScoreHistoryEntry{}
	}
	return HubSummary{
		IsOpen:             isOpen,
		WindowNotice:       eval.Reason,
		NextOpenAt:         nextOpenAt,
		WeeklyDiamondScore: s.weeklyScores[studentID+":"+s.weekKey(tz)],
		History:            hist[start:end],
		HistoryPage:        page,
		HistoryPages:       pages,
		PageSize:           HubHistoryPageSize,
	}
}

// ensureProgressLocked lazily loads the student's durable score document on
// first access after a restart (PG mode).
func (s *Service) ensureProgressLocked(ctx context.Context, studentID string) {
	if s.store == nil || s.progressLoaded[studentID] {
		return
	}
	s.progressLoaded[studentID] = true
	var doc supernovaProgressDoc
	found, err := s.store.Load(ctx, studentID, supernovaProgressModule, &doc)
	if err != nil || !found {
		return
	}
	for wk, val := range doc.Weekly {
		s.weeklyScores[studentID+":"+wk] = val
	}
	for wk, att := range doc.SightAttempts {
		s.sightAttempts[studentID+":"+wk] = att
	}
	s.history[studentID] = doc.History
	for id := range doc.Recorded {
		s.recordedSessions[studentID+":"+id] = true
	}
}

func (s *Service) nextChallengeSightLocked(ctx context.Context, studentID, week string) (sightPuzzle, int, error) {
	var puzzle sightPuzzle
	var attempt int
	generate := func(previous int) error {
		attempt = previous + 1
		puzzle = generateSightPuzzle(challengeSightSeed(week, attempt), false, fmt.Sprintf("ss-%s-a%d", week, attempt))
		if len(puzzle.targets) != SuperSightDiffCount {
			return errors.New("super sight: no eligible layout")
		}
		return nil
	}
	key := studentID + ":" + week
	if s.store != nil {
		// Choose and validate the next layout inside the atomic counter update.
		err := s.store.SaveMerged(ctx, studentID, supernovaProgressModule, func(current []byte) (any, error) {
			var doc supernovaProgressDoc
			if len(current) > 0 {
				if err := json.Unmarshal(current, &doc); err != nil {
					return nil, err
				}
			}
			if doc.SightAttempts == nil {
				doc.SightAttempts = map[string]int{}
			}
			if err := generate(doc.SightAttempts[week]); err != nil {
				return nil, err
			}
			doc.SightAttempts[week] = attempt
			return doc, nil
		})
		if err != nil {
			return sightPuzzle{}, 0, err
		}
	} else if err := generate(s.sightAttempts[key]); err != nil {
		return sightPuzzle{}, 0, err
	}
	s.sightAttempts[key] = attempt
	return puzzle, attempt, nil
}

func (s *Service) StartSuperSight(ctx context.Context, studentID, tz, locale string, isPractice bool) (SuperSightSession, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	now := s.nowClock()
	eval := timewindow.Evaluate(now, tz, timewindow.SuperNovaWindow)
	if !isPractice && s.enforceOpen && !eval.IsOpen {
		return SuperSightSession{}, ErrSuperNovaClosed
	}
	week := s.weekKey(tz)
	s.ensureProgressLocked(ctx, studentID)
	_ = s.settleOverdueSightLocked(ctx, studentID)
	s.seq++
	id := newSessionID("sight")

	var puzzle sightPuzzle
	var title mathengine.LocaleText
	if isPractice {
		seed := practiceSightSeed(randSeed())
		puzzle = generateSightPuzzle(seed, true, fmt.Sprintf("ss-practice-%x", seed&0xFFFFFF))
		if len(puzzle.targets) != SuperSightDiffCount {
			return SuperSightSession{}, errors.New("super sight: no eligible layout")
		}
		title = mathengine.LocaleText{
			EN: "Cosmic Observatory (Practice)",
			ID: "Observatorium Kosmik (Latihan)",
		}
	} else {
		var attempt int
		var err error
		puzzle, attempt, err = s.nextChallengeSightLocked(ctx, studentID, week)
		if err != nil {
			return SuperSightSession{}, err
		}
		title = mathengine.LocaleText{
			EN: fmt.Sprintf("Cosmic Observatory #%d", attempt),
			ID: fmt.Sprintf("Observatorium Kosmik #%d", attempt),
		}
	}

	st := &sightState{
		id:         id,
		studentID:  studentID,
		puzzleID:   puzzle.id,
		seed:       puzzle.seed,
		title:      title,
		isPractice: isPractice,
		deadline:   now.Add(SuperSightTimeLimitS * time.Second),
		targets:    puzzle.targets,
		sceneA:     puzzle.sceneA,
		sceneB:     puzzle.sceneB,
		weekKey:    week,
		timezone:   tz,
	}
	if err := s.persistSightLocked(ctx, studentID, st, false); err != nil {
		return SuperSightSession{}, err
	}
	s.sightSess[id] = st
	return renderSight(st, locale), nil
}

func (s *Service) TapSuperSight(ctx context.Context, studentID, sessionID string, x, y float64, locale string) (bool, SuperSightSession, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	st, ok, err := s.loadSightLocked(ctx, studentID, sessionID)
	if err != nil {
		return false, SuperSightSession{}, err
	}
	if !ok {
		return false, SuperSightSession{}, ErrSightNotFound
	}
	if st.completed {
		return false, renderSight(st, locale), ErrSessionEnded
	}

	// The round is over, by the 5-minute deadline or because its frozen score
	// is still pending in the ledger: this tap counts for nothing and only
	// (re)tries to record the score that was reached.
	if st.ending || s.nowClock().After(st.deadline) {
		if err := s.closeSightLocked(ctx, st, false); err != nil {
			return false, renderSight(st, locale), err
		}
		return false, renderSight(st, locale), ErrSessionEnded
	}

	hit := false
	hitIdx := -1
	prevFound, prevScore, prevWrong := st.found, st.score, st.wrong
	prevEnding, prevCompleted := st.ending, st.completed
	for i := range st.targets {
		if st.targets[i].Found {
			continue
		}
		dist := math.Hypot(st.targets[i].X-x, st.targets[i].Y-y)
		if dist <= st.targets[i].Radius {
			st.targets[i].Found = true
			st.found++
			st.score += SuperSightPointsEach
			hit = true
			hitIdx = i
			break
		}
	}
	if !hit {
		st.wrong++
	}
	rollbackTap := func() {
		if hitIdx >= 0 {
			st.targets[hitIdx].Found = false
		}
		st.found, st.score, st.wrong = prevFound, prevScore, prevWrong
		st.ending, st.completed = prevEnding, prevCompleted
		st.endReason = ""
	}

	if st.found >= SuperSightDiffCount || st.wrong >= SuperSightMaxWrong {
		// End condition reached: freeze the session first so a failed record
		// cannot be extended by further taps, then try to record.
		st.ending = true
		st.endReason = st.reasonToEnd(s.nowClock())
		if err := s.recordScore(ctx, studentID, "SUPER_SIGHT", st.isPractice, st.score, st.id, st.timezone, st.weekKey, s.nowClock()); err != nil {
			if pErr := s.persistSightLocked(ctx, studentID, st, false); pErr != nil {
				rollbackTap()
				return false, renderSight(st, locale), pErr
			}
			return false, renderSight(st, locale), err
		}
		st.completed = true
		if err := s.persistSightLocked(ctx, studentID, st, true); err != nil {
			rollbackTap()
			return false, renderSight(st, locale), err
		}
	} else {
		if err := s.persistSightLocked(ctx, studentID, st, false); err != nil {
			rollbackTap()
			return false, renderSight(st, locale), err
		}
	}

	return hit, renderSight(st, locale), nil
}

// warpQuestionCount is the number of questions in one sprint.
const warpQuestionCount = 15

func (s *Service) StartSuperWarp(ctx context.Context, studentID, tz, locale string, grade int, isPractice bool) (SuperWarpStart, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	now := s.nowClock()
	eval := timewindow.Evaluate(now, tz, timewindow.SuperNovaWindow)
	if !isPractice && s.enforceOpen && !eval.IsOpen {
		return SuperWarpStart{}, ErrSuperNovaClosed
	}
	s.seq++
	id := newSessionID("warp")
	picked := mathengine.PickTemplates(mathengine.TemplatesForGrade(grade), mathengine.PickRules{
		Count: warpQuestionCount,
		Seed:  randSeed(),
	})
	qs := make([]WarpQuestion, len(picked))
	codes := make([]string, len(picked))
	versions := make([]int, len(picked))
	seeds := make([]int64, len(picked))
	for i, t := range picked {
		seed := randSeed()
		codes[i] = t.Code
		versions[i] = mathengine.CurrentTemplateVersion(t.Code)
		seeds[i] = seed
		prob, _ := mathengine.GenerateByCodeVersion(t.Code, versions[i], seed, locale)
		qs[i] = WarpQuestion{Index: i + 1, Question: prob.Question}
	}
	ws := &warpState{
		id:               id,
		studentID:        studentID,
		isPractice:       isPractice,
		templates:        codes,
		templateVersions: versions,
		seeds:            seeds,
		deadline:         now.Add((WarpDurationS + WarpFinishGraceS) * time.Second),
		weekKey:          s.weekKey(tz),
		timezone:         tz,
	}
	if err := s.persistWarpLocked(ctx, studentID, ws, false); err != nil {
		return SuperWarpStart{}, err
	}
	s.warpSess[id] = ws
	return SuperWarpStart{
		SessionID:  id,
		IsPractice: isPractice,
		DurationS:  WarpDurationS,
		AutoSkipS:  10,
		PausesLeft: WarpMaxPauses,
		Questions:  qs,
	}, nil
}

// runningWarpLocked finds a sprint of this student that still takes answers.
func (s *Service) runningWarpLocked(ctx context.Context, studentID, sessionID string) (*warpState, error) {
	ws, ok, err := s.loadWarpLocked(ctx, studentID, sessionID)
	if err != nil {
		return nil, err
	}
	if !ok {
		return nil, ErrWarpNotFound
	}
	if ws.graded || ws.finished {
		return nil, ErrWarpFinished
	}
	return ws, nil
}

// changeWarpLocked applies one change to the saved sprint, not to the copy in
// memory: another instance may have paused, resumed or graded it since. When
// change returns an error nothing is saved.
func (s *Service) changeWarpLocked(ctx context.Context, ws *warpState, change func(*warpState) error) (*warpState, error) {
	next := *ws
	if s.store == nil {
		if err := change(&next); err != nil {
			return ws, err
		}
	} else {
		now := s.nowClock()
		err := s.store.SaveMerged(ctx, ws.studentID, supernovaSessionsModule, func(current []byte) (any, error) {
			var doc supernovaSessionsDoc
			if len(current) > 0 {
				if err := json.Unmarshal(current, &doc); err != nil {
					return nil, err
				}
			}
			stored := doc.Warp[ws.id]
			if stored == nil {
				return nil, ErrWarpNotFound
			}
			next = *warpFromPersisted(stored)
			if err := change(&next); err != nil {
				return nil, err
			}
			pruneStaleSessions(&doc, now)
			doc.Warp[ws.id] = next.toPersisted()
			return doc, nil
		})
		if err != nil {
			// The next request reads the saved sprint again.
			delete(s.warpSess, ws.id)
			return ws, err
		}
	}
	s.warpSess[ws.id] = &next
	return &next, nil
}

// PauseSuperWarp stops the sprint's server clock for the given pause, counted
// from 1. Repeating the pause that is on changes nothing, so a request whose
// reply was lost can be sent again. A pause that is over, or one that skips a
// number, is refused.
func (s *Service) PauseSuperWarp(ctx context.Context, studentID, sessionID string, pause int) (WarpClock, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	ws, err := s.runningWarpLocked(ctx, studentID, sessionID)
	if err != nil {
		return WarpClock{}, err
	}
	now := s.nowClock()
	ws, err = s.changeWarpLocked(ctx, ws, func(ws *warpState) error {
		if ws.graded || ws.finished {
			return ErrWarpFinished
		}
		if pause == ws.pauseCount && !ws.pausedAt.IsZero() {
			return nil
		}
		if ws.clockNow(now).After(ws.deadline) {
			return ErrWarpExpired
		}
		if pause > WarpMaxPauses {
			return ErrWarpPauseLimit
		}
		if pause != ws.pauseCount+1 {
			return ErrWarpPauseOrder
		}
		ws.pauseCount = pause
		// If the resume before this pause never arrived, the clock still stands
		// where that earlier pause stopped it.
		if ws.pausedAt.IsZero() {
			ws.pausedAt = now
		}
		return nil
	})
	if err != nil {
		return WarpClock{}, err
	}
	return ws.view(now), nil
}

// ResumeSuperWarp ends the given pause and starts the clock again with the time
// that was left. Repeating it changes nothing. A resume of any other pause is
// refused, so one that arrives late can't end a later pause.
func (s *Service) ResumeSuperWarp(ctx context.Context, studentID, sessionID string, pause int) (WarpClock, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	ws, err := s.runningWarpLocked(ctx, studentID, sessionID)
	if err != nil {
		return WarpClock{}, err
	}
	now := s.nowClock()
	ws, err = s.changeWarpLocked(ctx, ws, func(ws *warpState) error {
		if ws.graded || ws.finished {
			return ErrWarpFinished
		}
		if pause != ws.pauseCount {
			return ErrWarpPauseOrder
		}
		if !ws.pausedAt.IsZero() {
			if paused := now.Sub(ws.pausedAt); paused > 0 {
				ws.deadline = ws.deadline.Add(paused)
			}
			ws.pausedAt = time.Time{}
		}
		return nil
	})
	if err != nil {
		return WarpClock{}, err
	}
	return ws.view(now), nil
}

// FinishSuperWarp grades the sprint once. Answers that arrive after the
// deadline score 0 and come back with ErrWarpExpired beside the valid result.
func (s *Service) FinishSuperWarp(ctx context.Context, studentID, sessionID string, locale string, answers map[int]map[string]string) (int, HubSummary, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	ws, ok, err := s.loadWarpLocked(ctx, studentID, sessionID)
	if err != nil {
		return 0, HubSummary{}, err
	}
	if !ok {
		return 0, HubSummary{}, ErrWarpNotFound
	}
	week := ws.weekKey
	if week == "" {
		week = s.weekKey(ws.timezone)
	}
	if ws.graded {
		// Another instance may have recorded this or a later sprint.
		delete(s.progressLoaded, studentID)
	} else {
		if ws, err = s.gradeWarpLocked(ctx, ws, locale, answers); err != nil {
			return 0, HubSummary{}, err
		}
	}
	// From here on the score is frozen, also for a retry after the deadline
	// because the ledger was down.
	if !ws.finished {
		if ws.onTime {
			if err := s.recordWarpLocked(ctx, ws, week); err != nil {
				return 0, HubSummary{}, err
			}
		}
		if ws, err = s.changeWarpLocked(ctx, ws, func(ws *warpState) error {
			ws.finished = true
			return nil
		}); err != nil {
			return 0, HubSummary{}, err
		}
	}
	s.ensureProgressLocked(ctx, studentID)
	hist := s.history[studentID]
	if hist == nil {
		hist = []ScoreHistoryEntry{}
	}
	var expired error
	if !ws.onTime {
		expired = ErrWarpExpired
	}
	return ws.score, HubSummary{
		IsOpen:             true,
		WeeklyDiamondScore: s.weeklyScores[studentID+":"+week],
		History:            hist,
	}, expired
}

// gradeWarpLocked grades the answers and saves the result before anything is
// recorded. The first saved grade wins: when another instance was faster, its
// score and answers are returned and these answers are dropped. A submission
// past the server-side 2-minute deadline (plus a small network grace) gets
// score 0. A paused sprint is judged by its stopped clock.
func (s *Service) gradeWarpLocked(ctx context.Context, ws *warpState, locale string, answers map[int]map[string]string) (*warpState, error) {
	now := s.nowClock()
	first := false
	ws, err := s.changeWarpLocked(ctx, ws, func(ws *warpState) error {
		first = !ws.graded
		if !first {
			return nil
		}
		ws.graded = true
		ws.finishedAt = now
		ws.onTime = !ws.clockNow(now).After(ws.deadline)
		ws.score = 0
		if !ws.onTime {
			return nil
		}
		ws.answers = mistakes.KeepAnswers(answers, 1, len(ws.templates))
		for i, code := range ws.templates {
			prob, _ := mathengine.GenerateByCodeVersion(code, ws.versionAt(i), ws.seeds[i], locale)
			if mathengine.Grade(prob, ws.answers[i+1]).IsCorrect {
				ws.score++
			}
		}
		return nil
	})
	if err == nil && !first {
		// The other instance has changed the weekly score as well.
		delete(s.progressLoaded, ws.studentID)
	}
	return ws, err
}

// recordScore applies the ledger FIRST (a failure propagates and leaves the
// session unrecorded so the student can retry), then persists weekly score +
// history durably (PG mode) and mirrors them in memory. The session ID is a
// random UUID, so the ledger idempotency key stays unique across restarts.
// The durable write is itself idempotent per session (Recorded set): if a
// previous attempt applied the ledger reward but failed to persist, a retry
// writes the score/history exactly once instead of double-counting.
func (s *Service) recordScore(ctx context.Context, studentID, mode string, isPractice bool, score int, sessionID, tz, sessionWeekKey string, endedAt time.Time) error {
	return s.recordScoreWith(ctx, studentID, mode, isPractice, score, sessionID, tz, sessionWeekKey, endedAt, nil)
}

func (s *Service) recordWarpLocked(ctx context.Context, ws *warpState, week string) error {
	return s.recordScoreWith(ctx, ws.studentID, "SUPER_WARP", ws.isPractice, ws.score, ws.id, ws.timezone, week, s.nowClock(),
		func(tx pgx.Tx) error { return ws.captureWrong(ctx, tx) })
}

// recordScoreWith commits the rows written by after together with the score.
func (s *Service) recordScoreWith(ctx context.Context, studentID, mode string, isPractice bool, score int, sessionID, tz, sessionWeekKey string, endedAt time.Time, after func(pgx.Tx) error) error {
	// Practice mode NEVER alters weekly diamond S score or the ledger!
	duplicated := false
	if !isPractice && score > 0 && s.ledger != nil {
		res, err := s.ledger.Apply(ctx, economy.MutationRequest{
			StudentID:      studentID,
			Currency:       economy.CurrencySuperS,
			Delta:          int64(score),
			SourceType:     mode,
			SourceID:       sessionID,
			IdempotencyKey: fmt.Sprintf("supernova:%s:%s", studentID, sessionID),
		})
		if err != nil {
			return fmt.Errorf("%w: %v", ErrRewardPending, err)
		}
		duplicated = res.WasDuplicate
	}

	// Already recorded this session in memory: nothing more to add. (A ledger
	// duplicate whose durable write is still missing is handled by the
	// idempotent durable branch below, which writes it exactly once.)
	key := studentID + ":" + sessionID
	if s.recordedSessions[key] {
		return nil
	}

	entry := ScoreHistoryEntry{
		ID:         sessionID,
		Mode:       mode,
		IsPractice: isPractice,
		Score:      score,
		RecordedAt: endedAt.UTC(),
	}
	week := sessionWeekKey
	if week == "" {
		week = s.weekKey(tz)
	}

	if s.store != nil {
		var weeklyValue int
		recordedBefore := false
		save := s.store.SaveMerged
		if txStore, ok := s.store.(txStateStore); ok && after != nil {
			save = func(ctx context.Context, studentID, module string, merge func([]byte) (any, error)) error {
				return txStore.SaveMergedWith(ctx, studentID, module, merge, func(tx pgx.Tx, _ any) error {
					if recordedBefore {
						return nil
					}
					return after(tx)
				})
			}
		}
		if err := save(ctx, studentID, supernovaProgressModule, func(current []byte) (any, error) {
			var doc supernovaProgressDoc
			if len(current) > 0 {
				if err := json.Unmarshal(current, &doc); err != nil {
					return nil, err
				}
			}
			if doc.Recorded == nil {
				doc.Recorded = map[string]bool{}
			}
			recordedBefore = doc.Recorded[sessionID]
			if recordedBefore {
				// Another instance/attempt already recorded this session.
				weeklyValue = doc.Weekly[week]
				return doc, nil
			}
			if doc.Weekly == nil {
				doc.Weekly = map[string]int{}
			}
			if !isPractice {
				doc.Weekly[week] += score
			}
			doc.History = append([]ScoreHistoryEntry{entry}, doc.History...)
			if len(doc.History) > HistoryCap {
				doc.History = doc.History[:HistoryCap]
			}
			doc.Recorded[sessionID] = true
			weeklyValue = doc.Weekly[week]
			return doc, nil
		}); err != nil {
			return err
		}
		s.recordedSessions[key] = true
		s.weeklyScores[studentID+":"+week] = weeklyValue
		// Reload the merged history so the in-memory mirror matches the doc.
		var doc supernovaProgressDoc
		if _, err := s.store.Load(ctx, studentID, supernovaProgressModule, &doc); err == nil {
			s.history[studentID] = doc.History
		}
		return nil
	}

	// In-memory (test) mode: a ledger duplicate must not be added again.
	if duplicated {
		return nil
	}
	s.recordedSessions[key] = true
	s.history[studentID] = append([]ScoreHistoryEntry{entry}, s.history[studentID]...)
	if len(s.history[studentID]) > HistoryCap {
		s.history[studentID] = s.history[studentID][:HistoryCap]
	}
	if !isPractice && score > 0 {
		s.weeklyScores[studentID+":"+week] += score
	}
	return nil
}

func renderSight(st *sightState, locale string) SuperSightSession {
	foundOnly := make([]DiffTarget, 0, st.found)
	for _, t := range st.targets {
		if t.Found {
			foundOnly = append(foundOnly, t)
		}
	}
	sceneA := st.sceneA
	if sceneA == nil {
		sceneA = []SceneObject{}
	}
	sceneB := st.sceneB
	if sceneB == nil {
		sceneB = []SceneObject{}
	}
	return SuperSightSession{
		SessionID:   st.id,
		PuzzleID:    st.puzzleID,
		Title:       st.title.For(locale),
		FoundCount:  st.found,
		WrongCount:  st.wrong,
		MaxWrong:    SuperSightMaxWrong,
		Score:       st.score,
		Completed:   st.completed,
		EndReason:   st.endReason,
		FoundPoints: foundOnly,
		SceneA:      sceneA,
		SceneB:      sceneB,
		TimeLimitS:  SuperSightTimeLimitS,
	}
}

type Handler struct {
	svc     *Service
	authSvc *auth.Service
}

func NewHandler(svc *Service, authSvc *auth.Service) *Handler {
	return &Handler{svc: svc, authSvc: authSvc}
}

type AuthIn struct {
	CookieAccess  string `cookie:"pl_access"`
	Authorization string `header:"Authorization"`
	Locale        string `query:"locale" default:"en"`
}

// resolve returns the authenticated student identity. Grade and timezone come
// from the trusted principal — never from client query strings — and missing,
// invalid, or non-student credentials are rejected.
func (h *Handler) resolve(ctx context.Context, in AuthIn) (auth.StudentIdentity, string, error) {
	locale := in.Locale
	if locale != "id" {
		locale = "en"
	}
	tok := reqguard.Token(in.CookieAccess, in.Authorization)
	ident, err := h.authSvc.ResolveStudent(ctx, tok)
	if err != nil {
		return auth.StudentIdentity{}, locale, auth.StudentAuthHTTPError(err)
	}
	return ident, locale, nil
}

func (h *Handler) RegisterRoutes(_ chi.Router, api huma.API) {
	huma.Register(api, huma.Operation{
		OperationID: "supernova-hub",
		Method:      http.MethodGet,
		Path:        "/api/v1/super-nova/hub",
		Summary:     "Get Super Nova weekly diamond S score and score history",
		Tags:        []string{"SuperNova"},
	}, func(ctx context.Context, in *struct {
		AuthIn
		Page int `query:"page" default:"1"`
	}) (*struct{ Body HubSummary }, error) {
		ident, _, err := h.resolve(ctx, in.AuthIn)
		if err != nil {
			return nil, err
		}
		return &struct{ Body HubSummary }{Body: h.svc.GetHub(ctx, ident.ID, ident.Timezone, in.Page)}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "supernova-sight-start",
		Method:      http.MethodPost,
		Path:        "/api/v1/super-nova/super-sight/start",
		Summary:     "Start a Super Sight spot-the-difference puzzle (5 diffs, max 5 wrong, 5 min)",
		Tags:        []string{"SuperNova"},
	}, func(ctx context.Context, in *struct {
		AuthIn
		Body struct {
			IsPractice bool `json:"isPractice"`
		}
	}) (*struct{ Body SuperSightSession }, error) {
		ident, locale, err := h.resolve(ctx, in.AuthIn)
		if err != nil {
			return nil, err
		}
		sess, err := h.svc.StartSuperSight(ctx, ident.ID, ident.Timezone, locale, in.Body.IsPractice)
		if err != nil {
			if errors.Is(err, ErrSuperNovaClosed) {
				return nil, huma.Error403Forbidden(err.Error())
			}
			return nil, huma.Error500InternalServerError(err.Error())
		}
		return &struct{ Body SuperSightSession }{Body: sess}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "supernova-sight-tap",
		Method:      http.MethodPost,
		Path:        "/api/v1/super-nova/super-sight/tap",
		Summary:     "Submit a normalized (0..1) tap coordinate on the Super Sight canvas",
		Tags:        []string{"SuperNova"},
	}, func(ctx context.Context, in *struct {
		AuthIn
		Body struct {
			SessionID string  `json:"sessionId"`
			X         float64 `json:"x"`
			Y         float64 `json:"y"`
		}
	}) (*struct {
		Body struct {
			Hit     bool              `json:"hit"`
			Session SuperSightSession `json:"session"`
		}
	}, error) {
		ident, locale, err := h.resolve(ctx, in.AuthIn)
		if err != nil {
			return nil, err
		}
		hit, sess, err := h.svc.TapSuperSight(ctx, ident.ID, in.Body.SessionID, in.Body.X, in.Body.Y, locale)
		if err != nil && !errors.Is(err, ErrSessionEnded) {
			if errors.Is(err, ErrSightNotFound) {
				return nil, errSessionNotFound(err.Error())
			}
			if errors.Is(err, ErrRewardPending) {
				return nil, huma.Error503ServiceUnavailable(err.Error())
			}
			return nil, huma.Error400BadRequest(err.Error())
		}
		out := &struct {
			Body struct {
				Hit     bool              `json:"hit"`
				Session SuperSightSession `json:"session"`
			}
		}{}
		out.Body.Hit = hit
		out.Body.Session = sess
		return out, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "supernova-sight-finish",
		Method:      http.MethodPost,
		Path:        "/api/v1/super-nova/super-sight/finish",
		Summary:     "End a Super Sight round and record the score it has reached, once",
		Tags:        []string{"SuperNova"},
	}, func(ctx context.Context, in *struct {
		AuthIn
		Body struct {
			SessionID string `json:"sessionId"`
		}
	}) (*struct{ Body SuperSightSession }, error) {
		ident, locale, err := h.resolve(ctx, in.AuthIn)
		if err != nil {
			return nil, err
		}
		sess, err := h.svc.FinishSuperSight(ctx, ident.ID, in.Body.SessionID, locale)
		if errors.Is(err, ErrSightNotFound) {
			return nil, errSessionNotFound(err.Error())
		}
		if errors.Is(err, ErrRewardPending) {
			return nil, huma.Error503ServiceUnavailable(err.Error())
		}
		if err != nil {
			return nil, huma.Error500InternalServerError(err.Error())
		}
		return &struct{ Body SuperSightSession }{Body: sess}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "supernova-warp-start",
		Method:      http.MethodPost,
		Path:        "/api/v1/super-nova/super-warp/start",
		Summary:     "Start a 2-minute Super Warp rapid-fire math sprint",
		Tags:        []string{"SuperNova"},
	}, func(ctx context.Context, in *struct {
		AuthIn
		Body struct {
			IsPractice bool `json:"isPractice"`
		}
	}) (*struct{ Body SuperWarpStart }, error) {
		ident, locale, err := h.resolve(ctx, in.AuthIn)
		if err != nil {
			return nil, err
		}
		start, err := h.svc.StartSuperWarp(ctx, ident.ID, ident.Timezone, locale, ident.Grade, in.Body.IsPractice)
		if err != nil {
			if errors.Is(err, ErrSuperNovaClosed) {
				return nil, huma.Error403Forbidden(err.Error())
			}
			return nil, huma.Error500InternalServerError(err.Error())
		}
		return &struct{ Body SuperWarpStart }{Body: start}, nil
	})

	registerClock := func(id, path, summary string, change func(ctx context.Context, studentID, sessionID string, pause int) (WarpClock, error)) {
		huma.Register(api, huma.Operation{
			OperationID: id,
			Method:      http.MethodPost,
			Path:        path,
			Summary:     summary,
			Tags:        []string{"SuperNova"},
		}, func(ctx context.Context, in *struct {
			AuthIn
			Body struct {
				SessionID string `json:"sessionId"`
				Pause     int    `json:"pause" minimum:"1" doc:"Number of this pause in the sprint, counted from 1. Repeat it when a reply was lost."`
			}
		}) (*struct{ Body WarpClock }, error) {
			ident, _, err := h.resolve(ctx, in.AuthIn)
			if err != nil {
				return nil, err
			}
			clock, err := change(ctx, ident.ID, in.Body.SessionID, in.Body.Pause)
			if errors.Is(err, ErrWarpNotFound) {
				return nil, errSessionNotFound(err.Error())
			}
			if errors.Is(err, ErrWarpFinished) || errors.Is(err, ErrWarpExpired) || errors.Is(err, ErrWarpPauseLimit) || errors.Is(err, ErrWarpPauseOrder) {
				return nil, huma.Error409Conflict(err.Error())
			}
			if err != nil {
				return nil, huma.Error500InternalServerError(err.Error())
			}
			return &struct{ Body WarpClock }{Body: clock}, nil
		})
	}
	registerClock("supernova-warp-pause", "/api/v1/super-nova/super-warp/pause",
		"Pause a Super Warp sprint on the server clock (max 3 pauses)", h.svc.PauseSuperWarp)
	registerClock("supernova-warp-resume", "/api/v1/super-nova/super-warp/resume",
		"Resume a paused Super Warp sprint with the time that was left", h.svc.ResumeSuperWarp)

	huma.Register(api, huma.Operation{
		OperationID: "supernova-warp-finish",
		Method:      http.MethodPost,
		Path:        "/api/v1/super-nova/super-warp/finish",
		Summary:     "Grade Super Warp answers and update weekly S score if Challenge mode",
		Tags:        []string{"SuperNova"},
	}, func(ctx context.Context, in *struct {
		AuthIn
		Body struct {
			SessionID string                    `json:"sessionId"`
			Answers   map[int]map[string]string `json:"answers"`
		}
	}) (*struct{ Body SuperWarpResult }, error) {
		ident, locale, err := h.resolve(ctx, in.AuthIn)
		if err != nil {
			return nil, err
		}
		score, hub, err := h.svc.FinishSuperWarp(ctx, ident.ID, in.Body.SessionID, locale, in.Body.Answers)
		expired := errors.Is(err, ErrWarpExpired)
		if err != nil && !expired {
			if errors.Is(err, ErrWarpNotFound) {
				return nil, errSessionNotFound(err.Error())
			}
			if errors.Is(err, ErrRewardPending) {
				return nil, huma.Error503ServiceUnavailable(err.Error())
			}
			return nil, huma.Error400BadRequest(err.Error())
		}
		return &struct{ Body SuperWarpResult }{Body: SuperWarpResult{
			Score:   score,
			Expired: expired,
			Hub:     hub,
			Review:  h.svc.WarpReview(ident.ID, in.Body.SessionID, locale),
		}}, nil
	})
}
