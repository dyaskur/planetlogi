package social

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"hash/fnv"
	"log/slog"
	"math/big"
	"net/http"
	"slices"
	"strings"
	"sync"
	"time"
	"unicode"

	"github.com/danielgtaylor/huma/v2"
	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/auth"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/customization"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/mistakes"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/economy"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/reqguard"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/state"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/timewindow"
)

const (
	DailyEnergyMax    = 3
	DuelQuestionCount = 5
	DuelWinSP         = 12
	DuelDrawSP        = 6
	DuelLossSP        = 3
)

var (
	ErrClassmateLimit  = errors.New("classmate already challenged today")
	ErrNoEnergy        = errors.New("no Star Duel energy cells remaining today (resets at midnight)")
	ErrDuelNotFound    = errors.New("star duel not found")
	ErrDuelCompleted   = errors.New("star duel already completed")
	ErrDuelNotActive   = errors.New("star duel is not in progress; accept it first")
	ErrCrewNotFound    = errors.New("star crew code not found")
	ErrAlreadyInCrew   = errors.New("already a member of this star crew")
	ErrInvalidCode     = errors.New("star crew code must be 9 digits")
	ErrStudentNotFound = errors.New("student profile not found")
	// ErrRewardPending signals the Star Points ledger could not be reached, so
	// the completion was not recorded; the client can safely retry.
	ErrRewardPending = errors.New("star duel reward could not be recorded; try again")

	errDuelAlreadyCompleted  = errors.New("duel already completed")
	errIncomingExists        = errors.New("active or completed incoming duel already exists")
	errCrewCodeTaken         = errors.New("crew code already assigned")
	errCrewMembershipChanged = errors.New("crew membership changed during update")
)

type duelTx interface {
	SaveMerged(ctx context.Context, studentID, module string, merge func(current []byte) (any, error)) error
	RawTx() pgx.Tx
}

type duelStore interface {
	Load(ctx context.Context, studentID, module string, dest any) (bool, error)
	SaveMerged(ctx context.Context, studentID, module string, merge func(current []byte) (any, error)) error
	RunInTx(ctx context.Context, fn func(tx duelTx) error) error
	SupportsTxLedger() bool
}

type pgDuelTx struct {
	store *state.PGStore
	tx    pgx.Tx
}

func (t *pgDuelTx) SaveMerged(ctx context.Context, studentID, module string, merge func(current []byte) (any, error)) error {
	return t.store.SaveMergedTx(ctx, t.tx, studentID, module, merge)
}

func (t *pgDuelTx) RawTx() pgx.Tx {
	return t.tx
}

type pgDuelStore struct {
	store *state.PGStore
}

func (p *pgDuelStore) Load(ctx context.Context, studentID, module string, dest any) (bool, error) {
	return p.store.Load(ctx, studentID, module, dest)
}

func (p *pgDuelStore) SaveMerged(ctx context.Context, studentID, module string, merge func(current []byte) (any, error)) error {
	return p.store.SaveMerged(ctx, studentID, module, merge)
}

func (p *pgDuelStore) RunInTx(ctx context.Context, fn func(tx duelTx) error) error {
	return p.store.RunInTx(ctx, func(tx pgx.Tx) error {
		return fn(&pgDuelTx{store: p.store, tx: tx})
	})
}

func (p *pgDuelStore) SupportsTxLedger() bool {
	return true
}

// duelEnergyDoc is the durable per-student, per-local-date energy counter. It
// lives in the shared phase2_state store, so the 3-cells/day quota is enforced
// across restarts and API instances instead of per process.
type duelEnergyDoc struct {
	Used int `json:"used"`
}

func duelEnergyModule(localDate string) string { return "duel_energy_" + localDate }

// pendingDuelGrade freezes a graded submission when a non-transactional ledger
// is in use so retries cannot change the reward amount or outcome.
type pendingDuelGrade struct {
	PlayerScore int       `json:"playerScore"`
	Outcome     string    `json:"outcome"`
	RewardSP    int64     `json:"rewardSp"`
	CompletedAt time.Time `json:"completedAt"`
}

// persistedDuel keeps everything needed to keep a duel playable and gradeable
// after a restart: the record, its question templates, and the seeds that
// regenerate the questions for grading.
type persistedDuel struct {
	ID               string            `json:"id"`
	Record           DuelRecord        `json:"record"`
	Templates        []string          `json:"templates"`
	TemplateVersions []int             `json:"templateVersions,omitempty"`
	Seeds            []int64           `json:"seeds"`
	PendingGrade     *pendingDuelGrade `json:"pendingGrade,omitempty"`
	// Answers are the graded answers by question index; null for a duel that was
	// finished before they were kept.
	Answers map[int]map[string]string `json:"answers"`
}

// duelsStateDoc is the durable per-student Star Duel document (newest duel
// first, with at most duelsStateCap completed entries). Stored in the shared phase2_state
// store so duel records and history survive restarts.
type duelsStateDoc struct {
	Duels []persistedDuel `json:"duels"`
}

const (
	duelsStateModule = "star_duels_v1"
	duelsStateCap    = 50
	activeDuelTTL    = 7 * 24 * time.Hour
	// duelsToAvoid is how many earlier duels are read to vary the questions.
	duelsToAvoid = 6
)

// newDuelID returns a random duel ID so the reward ledger idempotency key
// (duel:<id>:reward:<student>) stays unique across process restarts instead of
// colliding with an older duel's key (same bug class as CR-10).
func newDuelID() string {
	var b [8]byte
	if _, err := rand.Read(b[:]); err != nil {
		return fmt.Sprintf("duel-%d", time.Now().UnixNano())
	}
	return "duel-" + hex.EncodeToString(b[:])
}

// crewStateDoc is the durable Star Crew roster, shared by every member. It
// lives in the shared_state store (scope "crew") keyed by the 9-digit code,
// because a crew spans several students.
type crewStateDoc struct {
	Code    string       `json:"code"`
	Name    string       `json:"name"`
	Members []CrewMember `json:"members"`
}

// crewMembershipDoc is a student's durable pointer to their crew.
type crewMembershipDoc struct {
	Code string `json:"code"`
}

const (
	crewScope       = "crew"
	crewKeyPrefix   = "code:"
	memberKeyPrefix = "member:"
)

type OpponentProfile struct {
	ID         string `json:"id"`
	MaskedName string `json:"maskedName"`
	Grade      int    `json:"grade"`
	Relation   string `json:"relation"` // CLASSMATE | CREW | RANDOM
	// Crewmate is also set for a classmate who is in the student's crew, whose
	// Relation stays CLASSMATE because of the daily classmate limit.
	Crewmate   bool   `json:"crewmate,omitempty"`
	BuddyColor string `json:"buddyColor"`
	BuddyName  string `json:"buddyName"`
	WeeklySP   int64  `json:"weeklySp"`
}

type DuelRecord struct {
	ScoreUnavailable bool                          `json:"scoreUnavailable,omitempty"`
	RewardPending    bool                          `json:"rewardPending,omitempty"`
	ID               string                        `json:"id"`
	Mode             string                        `json:"mode"`      // CLASSMATE | CREW | RANDOM
	Direction        string                        `json:"direction"` // OUTGOING | INCOMING
	Opponent         OpponentProfile               `json:"opponent"`
	Status           string                        `json:"status"`            // PENDING | IN_PROGRESS | COMPLETED
	Outcome          string                        `json:"outcome,omitempty"` // WIN | DRAW | LOSS
	PlayerScore      int                           `json:"playerScore"`
	OpponentScore    int                           `json:"opponentScore"`
	RewardSP         int64                         `json:"rewardSp"`
	CreatedAt        time.Time                     `json:"createdAt"`
	CompletedAt      *time.Time                    `json:"completedAt,omitempty"`
	Questions        []mathengine.RenderedQuestion `json:"questions,omitempty"`
	// ReviewState is set on a finished duel whose answers were kept.
	ReviewState string                      `json:"reviewState,omitempty" enum:"READY,WAITING" doc:"WAITING until the opponent has played the same questions"`
	Review      []mathengine.QuestionReview `json:"review,omitempty"`
}

type DuelLobby struct {
	Active     []DuelRecord      `json:"active"`
	LocalDate  string            `json:"localDate"`
	EnergyLeft int               `json:"energyLeft"`
	EnergyMax  int               `json:"energyMax"`
	Opponents  []OpponentProfile `json:"opponents"`
	Incoming   []DuelRecord      `json:"incoming"`
	History    []DuelRecord      `json:"history"`
	Rules      []string          `json:"rules"`
}

type CrewMember struct {
	StudentID  string `json:"studentId"`
	MaskedName string `json:"maskedName"`
	Grade      int    `json:"grade"`
	BuddyColor string `json:"buddyColor"`
	WeeklySP   int64  `json:"weeklySp"`
	IsLeader   bool   `json:"isLeader"`
}

type StarCrewView struct {
	CrewCode      string       `json:"crewCode"`
	FormattedCode string       `json:"formattedCode"`
	Name          string       `json:"name"`
	WeeklyTotalSP int64        `json:"weeklyTotalSp"`
	Members       []CrewMember `json:"members"`
}

type duelInternal struct {
	record           DuelRecord
	studentID        string
	templates        []string
	templateVersions []int
	seeds            []int64
	pendingGrade     *pendingDuelGrade
	answers          map[int]map[string]string
}

type crewInternal struct {
	code    string
	name    string
	members []CrewMember
}

type Service struct {
	mu           sync.Mutex
	ledger       economy.Ledger
	pool         *pgxpool.Pool
	store        *state.PGStore // nil in in-memory (test) mode
	duelStore    duelStore      // nil in in-memory (test) mode
	energyUsed   map[string]int // studentID:YYYY-MM-DD -> used (memory mode only)
	duels        map[string]*duelInternal
	studentDuels map[string][]string
	crewsByCode  map[string]*crewInternal
	studentCrew  map[string]string // studentID -> crewCode
	crewLoaded   map[string]bool   // studentID -> crew state hydrated from PG
	peers        []OpponentProfile
	seq          int
	nowClock     func() time.Time
}

// NewService creates an in-memory service for unit tests.
func NewService(ledger economy.Ledger) *Service {
	s := &Service{
		ledger:       ledger,
		energyUsed:   make(map[string]int),
		duels:        make(map[string]*duelInternal),
		studentDuels: make(map[string][]string),
		crewsByCode:  make(map[string]*crewInternal),
		studentCrew:  make(map[string]string),
		crewLoaded:   make(map[string]bool),
		nowClock:     time.Now,
	}
	s.peers = seedPeers()
	s.crewsByCode["482910375"] = &crewInternal{
		code: "482910375",
		name: "Nebula Navigators",
		members: []CrewMember{
			{StudentID: "peer-g1-1", MaskedName: "Maya K.", Grade: 1, BuddyColor: "#22D3EE", WeeklySP: 68, IsLeader: true},
			{StudentID: "peer-g1-2", MaskedName: "Ethan L.", Grade: 1, BuddyColor: "#FBBF24", WeeklySP: 52, IsLeader: false},
		},
	}
	return s
}

// NewServiceWithPG creates a production service whose Star Duel energy quota,
// duel records, and Star Crew state are enforced/stored from durable
// PostgreSQL state, shared across restarts and instances.
func NewServiceWithPG(pool *pgxpool.Pool, ledger economy.Ledger) *Service {
	s := NewService(ledger)
	s.pool = pool
	clear(s.crewsByCode)
	s.peers = nil
	s.store = state.NewPGStore(pool)
	s.duelStore = &pgDuelStore{store: s.store}
	return s
}

func (s *Service) now() time.Time {
	s.mu.Lock()
	fn := s.nowClock
	s.mu.Unlock()
	return fn()
}

func (s *Service) nextSeq() int {
	s.mu.Lock()
	s.seq++
	seq := s.seq
	s.mu.Unlock()
	return seq
}

func unmarshalDuelsDoc(current []byte) (duelsStateDoc, error) {
	var doc duelsStateDoc
	if len(current) == 0 {
		return doc, nil
	}
	if err := json.Unmarshal(current, &doc); err != nil {
		return duelsStateDoc{}, err
	}
	return doc, nil
}

func unmarshalEnergyDoc(current []byte) (duelEnergyDoc, error) {
	var doc duelEnergyDoc
	if len(current) == 0 {
		return doc, nil
	}
	if err := json.Unmarshal(current, &doc); err != nil {
		return duelEnergyDoc{}, err
	}
	return doc, nil
}

func isDuelExpiredRecord(rec DuelRecord, now time.Time) bool {
	if rec.Status == "COMPLETED" || rec.CreatedAt.IsZero() {
		return false
	}
	return now.Sub(rec.CreatedAt) > activeDuelTTL
}

func pruneDuels(duels []persistedDuel, now time.Time) []persistedDuel {
	retained := make([]persistedDuel, 0, len(duels))
	seen := make(map[string]bool, len(duels))
	completed := 0
	for _, duel := range duels {
		if seen[duel.ID] {
			continue
		}
		seen[duel.ID] = true
		if duel.Record.Status == "COMPLETED" {
			completed++
			if completed > duelsStateCap {
				continue
			}
		} else if duel.PendingGrade == nil && isDuelExpiredRecord(duel.Record, now) {
			continue
		}
		retained = append(retained, duel)
	}
	return retained
}

func findDuelIndex(duels []persistedDuel, duelID string) int {
	for i := range duels {
		if duels[i].ID == duelID {
			return i
		}
	}
	return -1
}

func versionAt(versions []int, i int) int {
	if i < 0 || i >= len(versions) {
		return 0
	}
	return versions[i]
}

func templateVersionsFor(templates []string) []int {
	versions := make([]int, len(templates))
	for i, tpl := range templates {
		versions[i] = mathengine.CurrentTemplateVersion(tpl)
	}
	return versions
}

func gradeDuel(templates []string, templateVersions []int, seeds []int64, opponentScore int, locale string, answers map[int]map[string]string) (int, string, int64) {
	score := 0
	for i, tpl := range templates {
		if i >= len(seeds) {
			break
		}
		ans := answers[i]
		if len(ans) == 0 {
			continue
		}
		if prob, ok := mathengine.GenerateByCodeVersion(tpl, versionAt(templateVersions, i), seeds[i], locale); ok {
			if mathengine.Grade(prob, ans).IsCorrect {
				score++
			}
		}
	}
	outcome := "LOSS"
	var rewardSP int64 = DuelLossSP
	if score > opponentScore {
		outcome = "WIN"
		rewardSP = DuelWinSP
	} else if score == opponentScore {
		outcome = "DRAW"
		rewardSP = DuelDrawSP
	}
	return score, outcome, rewardSP
}

func outcomeFromSourceType(sourceType string) (string, bool) {
	switch sourceType {
	case "STAR_DUEL_WIN":
		return "WIN", true
	case "STAR_DUEL_DRAW":
		return "DRAW", true
	case "STAR_DUEL_LOSS":
		return "LOSS", true
	default:
		return "", false
	}
}

func clonePersistedDuel(p persistedDuel) persistedDuel {
	out := p
	out.Record = sanitizeDuelRecord(out.Record)
	if p.Templates != nil {
		out.Templates = append([]string(nil), p.Templates...)
	}
	if p.TemplateVersions != nil {
		out.TemplateVersions = append([]int(nil), p.TemplateVersions...)
	}
	if p.Seeds != nil {
		out.Seeds = append([]int64(nil), p.Seeds...)
	}
	if p.Record.CompletedAt != nil {
		t := *p.Record.CompletedAt
		out.Record.CompletedAt = &t
	}
	if p.Record.Questions != nil {
		out.Record.Questions = append([]mathengine.RenderedQuestion(nil), p.Record.Questions...)
	}
	if p.Answers != nil {
		out.Answers = mistakes.KeepAnswers(p.Answers, 0, len(p.Templates))
	}
	if p.PendingGrade != nil {
		pg := *p.PendingGrade
		out.PendingGrade = &pg
	}
	return out
}

func hasActiveOrCompletedIncoming(duels []persistedDuel, now time.Time) bool {
	for _, p := range duels {
		if p.Record.Direction == "INCOMING" && !isDuelExpiredRecord(p.Record, now) {
			return true
		}
	}
	return false
}

// energyUsedFor reads the student's durable (or in-memory) energy usage for
// the given local date. Durable read errors are returned so callers propagate
// them (HTTP 503) instead of swallowing failures or faking zero energy.
func (s *Service) energyUsedFor(ctx context.Context, studentID, localDate string) (int, error) {
	if s.duelStore != nil {
		var doc duelEnergyDoc
		found, err := s.duelStore.Load(ctx, studentID, duelEnergyModule(localDate), &doc)
		if err != nil {
			return 0, err
		}
		if found {
			return doc.Used, nil
		}
		return 0, nil
	}
	s.mu.Lock()
	used := s.energyUsed[studentID+":"+localDate]
	s.mu.Unlock()
	return used, nil
}

// refreshDuels reads an authoritative snapshot without retaining student data in memory.
func (s *Service) refreshDuels(ctx context.Context, studentID string) (duelsStateDoc, error) {
	if s.duelStore == nil {
		return duelsStateDoc{}, nil
	}
	var doc duelsStateDoc
	_, err := s.duelStore.Load(ctx, studentID, duelsStateModule, &doc)
	if err != nil {
		return duelsStateDoc{}, err
	}
	return doc, nil
}

// hydrateCrew loads or refreshes the student's durable crew membership and
// crew roster from PostgreSQL. Store errors are returned so callers never
// swallow a read failure and create a duplicate crew (#10). Caller must hold s.mu.
func (s *Service) hydrateCrew(ctx context.Context, studentID string) error {
	if s.store == nil {
		return nil
	}
	var m crewMembershipDoc
	found, err := s.store.LoadShared(ctx, crewScope, memberKeyPrefix+studentID, &m)
	if err != nil {
		return err
	}
	if found && m.Code == "" {
		return errors.New("invalid crew membership")
	}
	if !found {
		delete(s.studentCrew, studentID)
		s.crewLoaded[studentID] = true
		return nil
	}
	rosterFound, err := s.loadCrewDoc(ctx, m.Code)
	if err != nil {
		return err
	}
	if !rosterFound {
		return ErrCrewNotFound
	}
	s.studentCrew[studentID] = m.Code
	s.crewLoaded[studentID] = true
	return nil
}

// loadCrewDoc loads (or refreshes) the durable crew roster into the in-memory
// cache. The durable document is authoritative for the roster after any
// locked merge. Caller must hold s.mu.
func (s *Service) loadCrewDoc(ctx context.Context, code string) (bool, error) {
	var doc crewStateDoc
	found, err := s.store.LoadShared(ctx, crewScope, crewKeyPrefix+code, &doc)
	if err != nil {
		return false, err
	}
	if found && doc.Code != code {
		return false, errors.New("invalid crew roster")
	}
	if !found {
		delete(s.crewsByCode, code)
		return false, nil
	}
	s.crewsByCode[code] = &crewInternal{code: doc.Code, name: doc.Name, members: doc.Members}
	return true, nil
}

func (s *Service) isDuelExpiredLocked(d *duelInternal) bool {
	if d == nil {
		return false
	}
	return isDuelExpiredRecord(d.record, s.nowClock())
}

func seedPeers() []OpponentProfile {
	return []OpponentProfile{
		{ID: "peer-g1-1", MaskedName: "Maya K.", Grade: 1, Relation: "CLASSMATE", BuddyColor: "#22D3EE", BuddyName: "Cosmic Maya", WeeklySP: 68},
		{ID: "peer-g1-2", MaskedName: "Ethan L.", Grade: 1, Relation: "CREW", BuddyColor: "#FBBF24", BuddyName: "Turbo Ethan", WeeklySP: 52},
		{ID: "peer-g1-3", MaskedName: "Aisha N.", Grade: 1, Relation: "RANDOM", BuddyColor: "#A855F7", BuddyName: "Starry Aisha", WeeklySP: 41},
		{ID: "peer-g2-1", MaskedName: "Siti R.", Grade: 2, Relation: "CLASSMATE", BuddyColor: "#EC4899", BuddyName: "Nova Siti", WeeklySP: 74},
		{ID: "peer-g2-2", MaskedName: "Budi P.", Grade: 2, Relation: "RANDOM", BuddyColor: "#10B981", BuddyName: "Rocket Budi", WeeklySP: 60},
		{ID: "peer-g3-1", MaskedName: "Nadia W.", Grade: 3, Relation: "CLASSMATE", BuddyColor: "#6366F1", BuddyName: "Solar Nadia", WeeklySP: 83},
		{ID: "peer-g3-2", MaskedName: "Lucas T.", Grade: 3, Relation: "RANDOM", BuddyColor: "#F97316", BuddyName: "Comet Lucas", WeeklySP: 71},
		{ID: "peer-g4-1", MaskedName: "Putri D.", Grade: 4, Relation: "CLASSMATE", BuddyColor: "#14B8A6", BuddyName: "Aurora Putri", WeeklySP: 95},
		{ID: "peer-g4-2", MaskedName: "Ryan C.", Grade: 4, Relation: "RANDOM", BuddyColor: "#3B82F6", BuddyName: "Quasar Ryan", WeeklySP: 88},
		{ID: "peer-g5-1", MaskedName: "Hana M.", Grade: 5, Relation: "CLASSMATE", BuddyColor: "#F43F5E", BuddyName: "Lunar Hana", WeeklySP: 110},
		{ID: "peer-g5-2", MaskedName: "Fajar B.", Grade: 5, Relation: "RANDOM", BuddyColor: "#8B5CF6", BuddyName: "Meteor Fajar", WeeklySP: 102},
		{ID: "peer-g6-1", MaskedName: "Chloe Z.", Grade: 6, Relation: "CLASSMATE", BuddyColor: "#06B6D4", BuddyName: "Prism Chloe", WeeklySP: 126},
		{ID: "peer-g6-2", MaskedName: "Dimas A.", Grade: 6, Relation: "RANDOM", BuddyColor: "#F59E0B", BuddyName: "Hyper Dimas", WeeklySP: 118},
	}
}

func (s *Service) SetClockForTest(fn func() time.Time) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.nowClock = fn
}

// duelTemplates chooses the questions of a new duel. The duel ID seeds the
// choice and the student's earlier duels (newest first) are avoided. The
// result is stored with the duel, so the opponent who replies gets the same set.
func duelTemplates(grade int, duelID string, earlier []persistedDuel) []string {
	if grade < 1 || grade > 6 {
		grade = 1
	}
	recent := make([][]string, 0, duelsToAvoid)
	for _, d := range earlier[:min(len(earlier), duelsToAvoid)] {
		recent = append(recent, d.Templates)
	}
	h := fnv.New64a()
	_, _ = h.Write([]byte(duelID))
	picked := mathengine.PickTemplates(mathengine.TemplatesForGrade(grade), mathengine.PickRules{
		Count:  DuelQuestionCount,
		Seed:   int64(h.Sum64() >> 1),
		Recent: recent,
	})
	codes := make([]string, len(picked))
	for i, t := range picked {
		codes[i] = t.Code
	}
	return codes
}

func (s *Service) pickOpponent(grade int, mode, opponentID string) OpponentProfile {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.pickOpponentLocked(grade, mode, opponentID)
}

func (s *Service) buildIncomingDuel(grade int, locale string, now time.Time, earlier []persistedDuel) persistedDuel {
	opp := sanitizeOpponentProfile(s.pickOpponent(grade, "CLASSMATE", ""))
	seq := s.nextSeq()
	id := newDuelID()
	templates := duelTemplates(grade, id, earlier)
	templateVersions := templateVersionsFor(templates)
	seeds := make([]int64, DuelQuestionCount)
	qs := make([]mathengine.RenderedQuestion, 0, DuelQuestionCount)
	for i := 0; i < DuelQuestionCount; i++ {
		seeds[i] = int64(9000 + seq*17 + i*31)
		if prob, ok := mathengine.GenerateByCodeVersion(templates[i], templateVersions[i], seeds[i], locale); ok {
			qs = append(qs, prob.Question)
		}
	}
	rec := DuelRecord{
		ID:            id,
		Mode:          "CLASSMATE",
		Direction:     "INCOMING",
		Opponent:      opp,
		Status:        "PENDING",
		OpponentScore: 3,
		CreatedAt:     now.Add(-20 * time.Minute),
		Questions:     qs,
	}
	return persistedDuel{
		ID:               id,
		Record:           rec,
		Templates:        templates,
		TemplateVersions: templateVersions,
		Seeds:            seeds,
	}
}

func (s *Service) buildOutgoingDuel(grade int, mode, locale string, now time.Time, opp OpponentProfile, oppScore int, earlier []persistedDuel) persistedDuel {
	opp = sanitizeOpponentProfile(opp)
	seq := s.nextSeq()
	id := newDuelID()
	templates := duelTemplates(grade, id, earlier)
	templateVersions := templateVersionsFor(templates)
	seeds := make([]int64, DuelQuestionCount)
	qs := make([]mathengine.RenderedQuestion, 0, DuelQuestionCount)
	for i := 0; i < DuelQuestionCount; i++ {
		seeds[i] = int64(5000 + seq*29 + i*13)
		if prob, ok := mathengine.GenerateByCodeVersion(templates[i], templateVersions[i], seeds[i], locale); ok {
			qs = append(qs, prob.Question)
		}
	}
	if s.pool == nil {
		oppScore = 2 + (seq % 3)
	}
	rec := DuelRecord{
		ID:            id,
		Mode:          mode,
		Direction:     "OUTGOING",
		Opponent:      opp,
		Status:        "IN_PROGRESS",
		OpponentScore: oppScore,
		CreatedAt:     now,
		Questions:     qs,
	}
	return persistedDuel{
		ID:               id,
		Record:           rec,
		Templates:        templates,
		TemplateVersions: templateVersions,
		Seeds:            seeds,
	}
}

func (s *Service) ensureIncomingLocked(studentID string, grade int, locale string) {
	for _, id := range s.studentDuels[studentID] {
		if d := s.duels[id]; d != nil && d.record.Direction == "INCOMING" && !s.isDuelExpiredLocked(d) {
			return
		}
	}
	opp := sanitizeOpponentProfile(s.pickOpponentLocked(grade, "CLASSMATE", ""))
	s.seq++
	id := newDuelID()
	templates := duelTemplates(grade, id, s.memoryRecordsLocked(studentID))
	templateVersions := templateVersionsFor(templates)
	seeds := make([]int64, DuelQuestionCount)
	qs := make([]mathengine.RenderedQuestion, 0, DuelQuestionCount)
	for i := 0; i < DuelQuestionCount; i++ {
		seeds[i] = int64(9000 + s.seq*17 + i*31)
		if prob, ok := mathengine.GenerateByCodeVersion(templates[i], templateVersions[i], seeds[i], locale); ok {
			qs = append(qs, prob.Question)
		}
	}
	rec := DuelRecord{
		ID:            id,
		Mode:          "CLASSMATE",
		Direction:     "INCOMING",
		Opponent:      opp,
		Status:        "PENDING",
		OpponentScore: 3,
		CreatedAt:     s.nowClock().Add(-20 * time.Minute),
		Questions:     qs,
	}
	s.duels[id] = &duelInternal{
		record:           rec,
		studentID:        studentID,
		templates:        templates,
		templateVersions: templateVersions,
		seeds:            seeds,
	}
	s.studentDuels[studentID] = append([]string{id}, s.studentDuels[studentID]...)
}

func (s *Service) pickOpponentLocked(grade int, mode, opponentID string) OpponentProfile {
	if grade < 1 || grade > 6 {
		grade = 1
	}
	if opponentID != "" {
		for _, p := range s.peers {
			if p.ID == opponentID && p.Grade == grade {
				return p
			}
		}
	}
	for _, p := range s.peers {
		if p.Grade == grade && (mode == "" || p.Relation == mode) {
			return p
		}
	}
	for _, p := range s.peers {
		if p.Grade == grade {
			return p
		}
	}
	return s.peers[0]
}

// Read both modules in one PostgreSQL statement so a concurrent start or
// acceptance cannot appear without its corresponding energy debit.
func (s *Service) lobbySnapshot(ctx context.Context, studentID, date string) (duelsStateDoc, int, error) {
	if s.pool == nil {
		doc, err := s.refreshDuels(ctx, studentID)
		if err != nil {
			return doc, 0, err
		}
		used, err := s.energyUsedFor(ctx, studentID, date)
		return doc, used, err
	}
	var doc duelsStateDoc
	var energy duelEnergyDoc
	err := s.pool.QueryRow(ctx, `SELECT
 COALESCE((SELECT payload FROM phase2_state WHERE student_id=$1::uuid AND module=$2),'{}'::jsonb),
 COALESCE((SELECT payload FROM phase2_state WHERE student_id=$1::uuid AND module=$3),'{}'::jsonb)`,
		studentID, duelsStateModule, duelEnergyModule(date)).Scan(&doc, &energy)
	return doc, energy.Used, err
}

func alreadyChallenged(records []persistedDuel, opponent OpponentProfile, date, tz string) bool {
	if opponent.Relation != "CLASSMATE" {
		return false
	}
	for _, p := range records {
		r := p.Record
		if r.Status != "PENDING" && r.Opponent.ID == opponent.ID && timewindow.LocalDateString(r.CreatedAt, tz) == date {
			return true
		}
	}
	return false
}

func (s *Service) memoryRecordsLocked(studentID string) []persistedDuel {
	records := make([]persistedDuel, 0, len(s.studentDuels[studentID]))
	for _, id := range s.studentDuels[studentID] {
		if d := s.duels[id]; d != nil {
			records = append(records, persistedDuel{ID: id, Record: d.record, Templates: d.templates, TemplateVersions: d.templateVersions, Seeds: d.seeds, PendingGrade: d.pendingGrade, Answers: d.answers})
		}
	}
	return records
}

func duelQuestions(p persistedDuel, locale string) []mathengine.RenderedQuestion {
	if len(p.Templates) == 0 {
		return p.Record.Questions
	}
	qs := make([]mathengine.RenderedQuestion, 0, len(p.Templates))
	for i, tpl := range p.Templates {
		if i >= len(p.Seeds) {
			break
		}
		if prob, ok := mathengine.GenerateByCodeVersion(tpl, versionAt(p.TemplateVersions, i), p.Seeds[i], locale); ok {
			qs = append(qs, prob.Question)
		}
	}
	return qs
}

func (s *Service) buildLobbyFromRecords(localDate string, used, grade int, locale string, now time.Time, records []persistedDuel) DuelLobby {
	left := DailyEnergyMax - used
	if left < 0 {
		left = 0
	}
	s.mu.Lock()
	opps := make([]OpponentProfile, 0)
	for _, p := range s.peers {
		if p.Grade == grade {
			opps = append(opps, sanitizeOpponentProfile(p))
		}
	}
	s.mu.Unlock()

	active := make([]DuelRecord, 0)
	incoming := make([]DuelRecord, 0)
	history := make([]DuelRecord, 0)
	for _, p := range records {
		summary := sanitizeDuelRecord(p.Record)
		if summary.Status == "IN_PROGRESS" && (p.PendingGrade != nil || !isDuelExpiredRecord(summary, now)) {
			summary.RewardPending = p.PendingGrade != nil
			summary.Questions = duelQuestions(p, locale)
			active = append(active, summary)
			continue
		}
		summary.Questions = nil
		if s.isOpenIncoming(summary, now) {
			incoming = append(incoming, summary)
		} else if summary.Status == "COMPLETED" {
			history = append(history, summary)
		}
	}

	rules := []string{
		mathengine.LocaleText{
			EN: "You receive 3 Energy Cells every day to launch Star Duels against pilots in your grade.",
			ID: "Kamu mendapat 3 Sel Energi setiap hari untuk memulai Duel Bintang melawan pilot di kelasmu.",
		}.For(locale),
		mathengine.LocaleText{
			EN: "Each duel has 5 quick math problems. Beat your opponent's score to earn +12 Star Points!",
			ID: "Setiap duel berisi 5 soal matematika cepat. Kalahkan skor lawanmu untuk meraih +12 Star Points!",
		}.For(locale),
		mathengine.LocaleText{
			EN: "All pilot names are safely masked and zero chat messages are allowed for a friendly galaxy.",
			ID: "Semua nama pilot disamarkan demi keamanan dan tanpa fitur chat agar galaksi tetap ramah.",
		}.For(locale),
	}

	return DuelLobby{
		LocalDate:  localDate,
		EnergyLeft: left,
		EnergyMax:  DailyEnergyMax,
		Opponents:  opps,
		Active:     active,
		Incoming:   incoming,
		History:    history,
		Rules:      rules,
	}
}

// isOpenIncoming reports whether the record is a challenge that still waits
// for the student's answer.
func (s *Service) isOpenIncoming(rec DuelRecord, now time.Time) bool {
	return rec.Direction == "INCOMING" && rec.Status == "PENDING" &&
		!isDuelExpiredRecord(rec, now) &&
		!(s.pool != nil && isLegacySyntheticOpponent(rec.Opponent.ID))
}

// OpenIncoming lists the challenges that wait for the student, newest first,
// without opening the lobby. A round that the lobby has not delivered yet is
// included under the ID that it will have there; nothing is written.
func (s *Service) OpenIncoming(ctx context.Context, studentID string, grade int) ([]DuelRecord, error) {
	if grade < 1 || grade > 6 {
		grade = 1
	}
	now := s.now()
	var records []persistedDuel
	if s.duelStore != nil {
		doc, err := s.refreshDuels(ctx, studentID)
		if err != nil {
			return nil, err
		}
		records = doc.Duels
		if s.pool != nil {
			round, err := s.incomingRound(ctx, studentID, grade, now, records)
			if err != nil {
				return nil, err
			}
			if round.ID != "" && findDuelIndex(records, round.ID) < 0 {
				records = append([]persistedDuel{round}, records...)
			}
		}
	} else {
		s.mu.Lock()
		records = s.memoryRecordsLocked(studentID)
		s.mu.Unlock()
	}
	out := make([]DuelRecord, 0)
	for _, p := range records {
		if s.isOpenIncoming(p.Record, now) {
			rec := sanitizeDuelRecord(p.Record)
			rec.Questions = nil
			out = append(out, rec)
		}
	}
	slices.SortStableFunc(out, func(a, b DuelRecord) int { return b.CreatedAt.Compare(a.CreatedAt) })
	return out, nil
}

func (s *Service) GetLobby(ctx context.Context, studentID string, grade int, tz, locale string) DuelLobby {
	lobby, _ := s.GetLobbyE(ctx, studentID, grade, tz, locale)
	return lobby
}

func (s *Service) GetLobbyE(ctx context.Context, studentID string, grade int, tz, locale string) (DuelLobby, error) {
	if grade < 1 || grade > 6 {
		grade = 1
	}
	now := s.now()
	localDate := timewindow.LocalDateString(now, tz)

	if s.duelStore != nil {
		doc, used, err := s.lobbySnapshot(ctx, studentID, localDate)
		if err != nil {
			return DuelLobby{}, err
		}
		var candidate persistedDuel
		if s.pool != nil {
			candidate, err = s.incomingRound(ctx, studentID, grade, now, doc.Duels)
			if err != nil {
				return DuelLobby{}, err
			}
		} else if !hasActiveOrCompletedIncoming(doc.Duels, now) {
			candidate = s.buildIncomingDuel(grade, locale, now, doc.Duels)
		}
		if candidate.ID != "" && findDuelIndex(doc.Duels, candidate.ID) < 0 {

			err := s.duelStore.SaveMerged(ctx, studentID, duelsStateModule, func(current []byte) (any, error) {
				cur, err := unmarshalDuelsDoc(current)
				if err != nil {
					return nil, err
				}
				if findDuelIndex(cur.Duels, candidate.ID) >= 0 || (s.pool == nil && hasActiveOrCompletedIncoming(cur.Duels, now)) {
					return nil, errIncomingExists
				}
				cur.Duels = append([]persistedDuel{candidate}, cur.Duels...)
				cur.Duels = pruneDuels(cur.Duels, now)
				return cur, nil
			})
			if err != nil && !errors.Is(err, errIncomingExists) {
				return DuelLobby{}, err
			}
			doc, used, err = s.lobbySnapshot(ctx, studentID, localDate)
			if err != nil {
				return DuelLobby{}, err
			}
		}
		lobby := s.buildLobbyFromRecords(localDate, used, grade, locale, now, doc.Duels)
		if err := s.addReviewStates(ctx, &lobby, doc.Duels, now); err != nil {
			return DuelLobby{}, err
		}
		if s.pool != nil {
			peers, err := s.matches(ctx, s.pool, studentID, grade, "", "", now)
			if err != nil {
				return DuelLobby{}, err
			}
			for _, m := range peers {
				lobby.Opponents = append(lobby.Opponents, m.profile)
			}
		}
		return lobby, nil
	}

	s.mu.Lock()
	s.ensureIncomingLocked(studentID, grade, locale)
	used := s.energyUsed[studentID+":"+localDate]
	records := s.memoryRecordsLocked(studentID)
	s.mu.Unlock()
	lobby := s.buildLobbyFromRecords(localDate, used, grade, locale, now, records)
	return lobby, s.addReviewStates(ctx, &lobby, records, now)
}

func (s *Service) StartDuel(ctx context.Context, studentID string, grade int, tz, locale, mode, opponentID string) (DuelRecord, int, error) {
	if grade < 1 || grade > 6 {
		grade = 1
	}
	mode = strings.ToUpper(strings.TrimSpace(mode))
	if mode != "CLASSMATE" && mode != "CREW" && mode != "RANDOM" {
		mode = "RANDOM"
	}
	now := s.now()
	localDate := timewindow.LocalDateString(now, tz)

	if s.duelStore != nil {
		var candidate persistedDuel
		var energyLeft int
		// Lock order invariant: always lock duelsStateModule FIRST, then
		// duelEnergyModule(localDate) SECOND to prevent AB-BA deadlocks.
		if err := s.duelStore.RunInTx(ctx, func(tx duelTx) error {
			if err := tx.SaveMerged(ctx, studentID, duelsStateModule, func(current []byte) (any, error) {
				doc, err := unmarshalDuelsDoc(current)
				if err != nil {
					return nil, err
				}
				var opponent OpponentProfile
				score := 0
				if s.pool != nil {
					peers, err := s.matches(ctx, tx.RawTx(), studentID, grade, mode, opponentID, now)
					if err != nil {
						return nil, err
					}
					if len(peers) == 0 {
						return nil, errNoOpponent
					}
					opponent, score = peers[0].profile, peers[0].score
				} else {
					opponent = s.pickOpponent(grade, mode, opponentID)
				}
				candidate = s.buildOutgoingDuel(grade, mode, locale, now, opponent, score, doc.Duels)
				if alreadyChallenged(doc.Duels, candidate.Record.Opponent, localDate, tz) {
					return nil, ErrClassmateLimit
				}
				doc.Duels = append([]persistedDuel{candidate}, doc.Duels...)
				doc.Duels = pruneDuels(doc.Duels, now)
				return doc, nil
			}); err != nil {
				return err
			}
			return tx.SaveMerged(ctx, studentID, duelEnergyModule(localDate), func(current []byte) (any, error) {
				energyDoc, err := unmarshalEnergyDoc(current)
				if err != nil {
					return nil, err
				}
				if energyDoc.Used >= DailyEnergyMax {
					return nil, ErrNoEnergy
				}
				energyDoc.Used++
				energyLeft = DailyEnergyMax - energyDoc.Used
				return energyDoc, nil
			})
		}); err != nil {
			return DuelRecord{}, 0, err
		}
		return sanitizeDuelRecord(candidate.Record), energyLeft, nil
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	key := studentID + ":" + localDate
	if s.energyUsed[key] >= DailyEnergyMax {
		return DuelRecord{}, 0, ErrNoEnergy
	}
	opp := sanitizeOpponentProfile(s.pickOpponentLocked(grade, mode, opponentID))
	if alreadyChallenged(s.memoryRecordsLocked(studentID), opp, localDate, tz) {
		return DuelRecord{}, 0, ErrClassmateLimit
	}
	s.energyUsed[key]++
	energyLeft := DailyEnergyMax - s.energyUsed[key]

	s.seq++
	id := newDuelID()
	templates := duelTemplates(grade, id, s.memoryRecordsLocked(studentID))
	templateVersions := templateVersionsFor(templates)
	seeds := make([]int64, DuelQuestionCount)
	qs := make([]mathengine.RenderedQuestion, 0, DuelQuestionCount)
	for i := 0; i < DuelQuestionCount; i++ {
		seeds[i] = int64(5000 + s.seq*29 + i*13)
		if prob, ok := mathengine.GenerateByCodeVersion(templates[i], templateVersions[i], seeds[i], locale); ok {
			qs = append(qs, prob.Question)
		}
	}
	oppScore := 2 + (s.seq % 3)
	rec := DuelRecord{
		ID:            id,
		Mode:          mode,
		Direction:     "OUTGOING",
		Opponent:      opp,
		Status:        "IN_PROGRESS",
		OpponentScore: oppScore,
		CreatedAt:     now,
		Questions:     qs,
	}
	s.duels[id] = &duelInternal{
		record:           rec,
		studentID:        studentID,
		templates:        templates,
		templateVersions: templateVersions,
		seeds:            seeds,
	}
	s.studentDuels[studentID] = append([]string{id}, s.studentDuels[studentID]...)
	return rec, energyLeft, nil
}

func (s *Service) AcceptIncoming(ctx context.Context, studentID, duelID, tz, locale string) (DuelRecord, error) {
	now := s.now()
	localDate := timewindow.LocalDateString(now, tz)

	if s.duelStore != nil {
		var accepted persistedDuel
		// Lock order invariant: always lock duelsStateModule FIRST, then
		// duelEnergyModule(localDate) SECOND to prevent AB-BA deadlocks.
		if err := s.duelStore.RunInTx(ctx, func(tx duelTx) error {
			if err := tx.SaveMerged(ctx, studentID, duelsStateModule, func(current []byte) (any, error) {
				doc, err := unmarshalDuelsDoc(current)
				if err != nil {
					return nil, err
				}
				idx := findDuelIndex(doc.Duels, duelID)
				if idx < 0 {
					return nil, ErrDuelNotFound
				}
				d := &doc.Duels[idx]
				if d.Record.Status == "COMPLETED" {
					return nil, ErrDuelCompleted
				}
				if d.Record.Status != "PENDING" {
					return nil, ErrDuelNotActive
				}
				if isDuelExpiredRecord(d.Record, now) {
					return nil, ErrDuelNotFound
				}
				if s.pool != nil {
					if d.Record.Opponent.ID == "" {
						return nil, ErrDuelNotFound
					}
					peers, err := s.matches(ctx, tx.RawTx(), studentID, d.Record.Opponent.Grade, d.Record.Mode, d.Record.Opponent.ID, now)
					if err != nil {
						return nil, err
					}
					if len(peers) == 0 {
						return nil, ErrDuelNotFound
					}
					d.Record.Opponent = peers[0].profile
				}
				if alreadyChallenged(doc.Duels, d.Record.Opponent, localDate, tz) {
					return nil, ErrClassmateLimit
				}
				d.Record.Status = "IN_PROGRESS"
				// Reset timestamp on acceptance so an incoming duel accepted before expiry
				// gets a fresh active window and is never pruned before submission.
				d.Record.CreatedAt = now
				accepted = clonePersistedDuel(*d)
				doc.Duels = pruneDuels(doc.Duels, now)
				return doc, nil
			}); err != nil {
				return err
			}
			return tx.SaveMerged(ctx, studentID, duelEnergyModule(localDate), func(current []byte) (any, error) {
				energyDoc, err := unmarshalEnergyDoc(current)
				if err != nil {
					return nil, err
				}
				if energyDoc.Used >= DailyEnergyMax {
					return nil, ErrNoEnergy
				}
				energyDoc.Used++
				return energyDoc, nil
			})
		}); err != nil {
			return DuelRecord{}, err
		}
		out := sanitizeDuelRecord(accepted.Record)
		out.Questions = duelQuestions(accepted, locale)
		return out, nil
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	d, ok := s.duels[duelID]
	if !ok || d.studentID != studentID {
		return DuelRecord{}, ErrDuelNotFound
	}
	if d.record.Status == "COMPLETED" {
		return DuelRecord{}, ErrDuelCompleted
	}
	if d.record.Status != "PENDING" {
		return DuelRecord{}, ErrDuelNotActive
	}
	if isDuelExpiredRecord(d.record, now) {
		return DuelRecord{}, ErrDuelNotFound
	}
	key := studentID + ":" + localDate
	if s.energyUsed[key] >= DailyEnergyMax {
		return DuelRecord{}, ErrNoEnergy
	}
	if alreadyChallenged(s.memoryRecordsLocked(studentID), d.record.Opponent, localDate, tz) {
		return DuelRecord{}, ErrClassmateLimit
	}
	s.energyUsed[key]++
	d.record.Status = "IN_PROGRESS"
	d.record.CreatedAt = now
	qs := make([]mathengine.RenderedQuestion, 0, len(d.templates))
	for i, tpl := range d.templates {
		if i >= len(d.seeds) {
			break
		}
		if prob, ok := mathengine.GenerateByCodeVersion(tpl, versionAt(d.templateVersions, i), d.seeds[i], locale); ok {
			qs = append(qs, prob.Question)
		}
	}
	out := sanitizeDuelRecord(d.record)
	out.Questions = qs
	return out, nil
}

func (s *Service) SubmitDuel(ctx context.Context, studentID, duelID, locale string, answers map[int]map[string]string) (DuelRecord, error) {
	now := s.now()
	if s.duelStore != nil {
		txLedger, isTxLedger := s.ledger.(economy.TxLedger)
		if s.ledger == nil || (isTxLedger && s.duelStore.SupportsTxLedger()) {
			return s.submitDuelSingleTx(ctx, studentID, duelID, locale, answers, now, txLedger)
		}
		return s.submitDuelNonTxLedger(ctx, studentID, duelID, locale, answers, now)
	}

	s.mu.Lock()
	d, ok := s.duels[duelID]
	if !ok || d.studentID != studentID {
		s.mu.Unlock()
		return DuelRecord{}, ErrDuelNotFound
	}
	if d.record.Status == "COMPLETED" {
		rec := sanitizeDuelRecord(d.record)
		rec.Questions = nil
		s.mu.Unlock()
		return rec, nil
	}
	if d.record.Status != "IN_PROGRESS" {
		s.mu.Unlock()
		return DuelRecord{}, ErrDuelNotActive
	}
	if d.pendingGrade == nil && isDuelExpiredRecord(d.record, now) {
		delete(s.duels, duelID)
		s.mu.Unlock()
		return DuelRecord{}, ErrDuelNotFound
	}
	if d.pendingGrade == nil {
		answers = mistakes.KeepAnswers(answers, 0, len(d.templates))
		score, outcome, rewardSP := gradeDuel(d.templates, d.templateVersions, d.seeds, d.record.OpponentScore, locale, answers)
		d.answers = answers
		d.pendingGrade = &pendingDuelGrade{
			PlayerScore: score,
			Outcome:     outcome,
			RewardSP:    rewardSP,
			CompletedAt: now,
		}
	}
	frozen := *d.pendingGrade
	s.mu.Unlock()

	rewardSP := frozen.RewardSP
	outcome := frozen.Outcome
	if s.ledger != nil && rewardSP > 0 {
		res, err := s.ledger.Apply(ctx, economy.MutationRequest{
			StudentID:      studentID,
			Currency:       economy.CurrencySP,
			Delta:          rewardSP,
			SourceType:     "STAR_DUEL_" + outcome,
			SourceID:       duelID,
			IdempotencyKey: fmt.Sprintf("duel:%s:reward:%s", duelID, studentID),
		})
		if err != nil {
			return DuelRecord{}, fmt.Errorf("%w: %v", ErrRewardPending, err)
		}
		if res.WasDuplicate && res.Delta > 0 {
			rewardSP = res.Delta
			if origOutcome, ok := outcomeFromSourceType(res.SourceType); ok {
				outcome = origOutcome
			}
		}
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	d, ok = s.duels[duelID]
	if !ok || d.studentID != studentID {
		return DuelRecord{}, ErrDuelNotFound
	}
	if d.record.Status == "COMPLETED" {
		rec := sanitizeDuelRecord(d.record)
		rec.Questions = nil
		return rec, nil
	}
	completedAt := frozen.CompletedAt
	d.record.ScoreUnavailable = outcome != frozen.Outcome
	d.record.PlayerScore = frozen.PlayerScore
	if d.record.ScoreUnavailable {
		d.record.PlayerScore = 0
	}
	d.record.Outcome = outcome
	d.record.RewardSP = rewardSP
	d.record.Status = "COMPLETED"
	d.record.CompletedAt = &completedAt
	d.pendingGrade = nil
	out := sanitizeDuelRecord(d.record)
	out.Questions = nil
	return out, nil
}

func promoteAndPruneCompleted(duels []persistedDuel, idx int, now time.Time) []persistedDuel {
	completed := duels[idx]
	duels = append(duels[:idx], duels[idx+1:]...)
	duels = append([]persistedDuel{completed}, duels...)
	return pruneDuels(duels, now)
}

func (s *Service) submitDuelSingleTx(ctx context.Context, studentID, duelID, locale string, answers map[int]map[string]string, now time.Time, txLedger economy.TxLedger) (DuelRecord, error) {
	var out DuelRecord
	// Lock order invariant: duelsStateModule is locked FIRST, and
	// student_wallets (inside ApplyBatchTx) is locked SECOND.
	err := s.duelStore.RunInTx(ctx, func(tx duelTx) error {
		return tx.SaveMerged(ctx, studentID, duelsStateModule, func(current []byte) (any, error) {
			doc, err := unmarshalDuelsDoc(current)
			if err != nil {
				return nil, err
			}
			idx := findDuelIndex(doc.Duels, duelID)
			if idx < 0 {
				return nil, ErrDuelNotFound
			}
			d := &doc.Duels[idx]
			if d.Record.Status == "COMPLETED" {
				out = clonePersistedDuel(*d).Record
				out.Questions = nil
				return nil, errDuelAlreadyCompleted
			}
			if d.Record.Status != "IN_PROGRESS" {
				return nil, ErrDuelNotActive
			}
			if d.PendingGrade == nil && isDuelExpiredRecord(d.Record, now) {
				return nil, ErrDuelNotFound
			}
			var score int
			var outcome string
			var rewardSP int64
			var completedAt time.Time
			if d.PendingGrade != nil {
				score = d.PendingGrade.PlayerScore
				outcome = d.PendingGrade.Outcome
				rewardSP = d.PendingGrade.RewardSP
				completedAt = d.PendingGrade.CompletedAt
			} else {
				answers = mistakes.KeepAnswers(answers, 0, len(d.Templates))
				score, outcome, rewardSP = gradeDuel(d.Templates, d.TemplateVersions, d.Seeds, d.Record.OpponentScore, locale, answers)
				d.Answers = answers
				completedAt = now
			}
			gradedOutcome := outcome
			if s.ledger != nil && rewardSP > 0 {
				results, err := txLedger.ApplyBatchTx(ctx, tx.RawTx(), []economy.MutationRequest{{
					StudentID:      studentID,
					Currency:       economy.CurrencySP,
					Delta:          rewardSP,
					SourceType:     "STAR_DUEL_" + outcome,
					SourceID:       duelID,
					IdempotencyKey: fmt.Sprintf("duel:%s:reward:%s", duelID, studentID),
				}})
				if err != nil {
					return nil, fmt.Errorf("%w: %v", ErrRewardPending, err)
				}
				if len(results) > 0 && results[0].WasDuplicate && results[0].Delta > 0 {
					rewardSP = results[0].Delta
					if origOutcome, ok := outcomeFromSourceType(results[0].SourceType); ok {
						outcome = origOutcome
					}
				}
			}
			d.Record.ScoreUnavailable = outcome != gradedOutcome
			d.Record.PlayerScore = score
			if d.Record.ScoreUnavailable {
				d.Record.PlayerScore = 0
			}
			d.Record.Outcome = outcome
			d.Record.RewardSP = rewardSP
			d.Record.Status = "COMPLETED"
			d.Record.CompletedAt = &completedAt
			d.Record.Questions = nil
			d.PendingGrade = nil
			if err := captureDuelMistakes(ctx, tx.RawTx(), studentID, *d); err != nil {
				return nil, err
			}
			out = clonePersistedDuel(*d).Record
			out.Questions = nil
			doc.Duels = promoteAndPruneCompleted(doc.Duels, idx, now)
			return doc, nil
		})
	})
	if errors.Is(err, errDuelAlreadyCompleted) {
		return out, nil
	}
	if err != nil {
		return DuelRecord{}, err
	}
	return out, nil
}

func (s *Service) submitDuelNonTxLedger(ctx context.Context, studentID, duelID, locale string, answers map[int]map[string]string, now time.Time) (DuelRecord, error) {
	var frozen pendingDuelGrade
	var existing DuelRecord
	err := s.duelStore.SaveMerged(ctx, studentID, duelsStateModule, func(current []byte) (any, error) {
		doc, err := unmarshalDuelsDoc(current)
		if err != nil {
			return nil, err
		}
		idx := findDuelIndex(doc.Duels, duelID)
		if idx < 0 {
			return nil, ErrDuelNotFound
		}
		d := &doc.Duels[idx]
		if d.Record.Status == "COMPLETED" {
			existing = clonePersistedDuel(*d).Record
			existing.Questions = nil
			return nil, errDuelAlreadyCompleted
		}
		if d.Record.Status != "IN_PROGRESS" {
			return nil, ErrDuelNotActive
		}
		if d.PendingGrade == nil && isDuelExpiredRecord(d.Record, now) {
			return nil, ErrDuelNotFound
		}
		if d.PendingGrade == nil {
			answers = mistakes.KeepAnswers(answers, 0, len(d.Templates))
			score, outcome, rewardSP := gradeDuel(d.Templates, d.TemplateVersions, d.Seeds, d.Record.OpponentScore, locale, answers)
			d.Answers = answers
			pg := pendingDuelGrade{
				PlayerScore: score,
				Outcome:     outcome,
				RewardSP:    rewardSP,
				CompletedAt: now,
			}
			d.PendingGrade = &pg
		}
		frozen = *d.PendingGrade
		return doc, nil
	})
	if errors.Is(err, errDuelAlreadyCompleted) {
		return existing, nil
	}
	if err != nil {
		return DuelRecord{}, err
	}

	rewardSP := frozen.RewardSP
	outcome := frozen.Outcome
	if rewardSP > 0 {
		res, err := s.ledger.Apply(ctx, economy.MutationRequest{
			StudentID:      studentID,
			Currency:       economy.CurrencySP,
			Delta:          rewardSP,
			SourceType:     "STAR_DUEL_" + outcome,
			SourceID:       duelID,
			IdempotencyKey: fmt.Sprintf("duel:%s:reward:%s", duelID, studentID),
		})
		if err != nil {
			return DuelRecord{}, fmt.Errorf("%w: %v", ErrRewardPending, err)
		}
		if res.WasDuplicate && res.Delta > 0 {
			rewardSP = res.Delta
			if origOutcome, ok := outcomeFromSourceType(res.SourceType); ok {
				outcome = origOutcome
			}
		}
	}

	var out DuelRecord
	err = s.duelStore.SaveMerged(ctx, studentID, duelsStateModule, func(current []byte) (any, error) {
		doc, err := unmarshalDuelsDoc(current)
		if err != nil {
			return nil, err
		}
		idx := findDuelIndex(doc.Duels, duelID)
		if idx < 0 {
			return nil, ErrDuelNotFound
		}
		d := &doc.Duels[idx]
		if d.Record.Status == "COMPLETED" {
			out = clonePersistedDuel(*d).Record
			out.Questions = nil
			return nil, errDuelAlreadyCompleted
		}
		completedAt := frozen.CompletedAt
		d.Record.ScoreUnavailable = outcome != frozen.Outcome
		d.Record.PlayerScore = frozen.PlayerScore
		if d.Record.ScoreUnavailable {
			d.Record.PlayerScore = 0
		}
		d.Record.Outcome = outcome
		d.Record.RewardSP = rewardSP
		d.Record.Status = "COMPLETED"
		d.Record.CompletedAt = &completedAt
		d.Record.Questions = nil
		d.PendingGrade = nil
		out = clonePersistedDuel(*d).Record
		out.Questions = nil
		doc.Duels = promoteAndPruneCompleted(doc.Duels, idx, now)
		return doc, nil
	})
	if errors.Is(err, errDuelAlreadyCompleted) {
		return out, nil
	}
	if err != nil {
		return DuelRecord{}, err
	}
	return out, nil
}

func (s *Service) nextCrewCodeCandidate(attempt int) string {
	if attempt < 100 {
		if n, err := rand.Int(rand.Reader, big.NewInt(900000000)); err == nil {
			return fmt.Sprintf("%09d", 100000000+n.Int64())
		}
	}
	s.seq++
	return fmt.Sprintf("%09d", 100000000+(s.seq%900000000))
}

// reserveCrewCode atomically claims an unused code for a standalone reservation.
// Creation reserves inside its own roster transaction through moveCrewLocked.
func (s *Service) reserveCrewCode(ctx context.Context, code string) (bool, error) {
	if s.pool == nil {
		if _, exists := s.crewsByCode[code]; exists {
			return false, nil
		}
		return true, nil
	}
	tag, err := s.pool.Exec(ctx, `
 INSERT INTO shared_state (scope,key,payload,updated_at)
 VALUES ($1,$2,'{}'::jsonb,NOW())
 ON CONFLICT (scope,key) DO NOTHING`, crewScope, crewKeyPrefix+code)
	if err != nil {
		return false, err
	}
	return tag.RowsAffected() > 0, nil
}

func (s *Service) generateUniqueCrewCode(ctx context.Context) (string, error) {
	for attempt := 0; attempt < 200; attempt++ {
		code := s.nextCrewCodeCandidate(attempt)
		ok, err := s.reserveCrewCode(ctx, code)
		if err != nil {
			return "", err
		}
		if ok {
			return code, nil
		}
	}
	return "", errors.New("crew codes exhausted")
}

func formatCrewCode(code string) string {
	if len(code) != 9 {
		return code
	}
	return code[0:3] + "-" + code[3:6] + "-" + code[6:9]
}

func nameInitial(token string) string {
	for _, r := range strings.TrimSpace(token) {
		if unicode.IsLetter(r) || unicode.IsNumber(r) {
			return strings.ToUpper(string(r))
		}
	}
	return ""
}

// The legacy suffix "P." may follow a complete mononym. Reduce it to
// initials too. Applying this to an existing initials alias is idempotent.
func maskDisplayName(name string) string {
	parts := strings.Fields(name)
	first := "P"
	if len(parts) > 0 {
		if initial := nameInitial(parts[0]); initial != "" {
			first = initial
		}
	}
	last := "P"
	if len(parts) > 1 {
		if initial := nameInitial(parts[len(parts)-1]); initial != "" {
			last = initial
		}
	}
	return first + ". " + last + "."
}

func maskRoster(members []CrewMember) {
	for i := range members {
		members[i].MaskedName = maskDisplayName(members[i].MaskedName)
	}
}

// astro_buddy_name embeds the student's raw first name after its adjective.
// Keep only an allowlisted adjective and pair it with the already-masked
// initials so peer-facing BuddyName never carries a raw name token.
func safeBuddyName(raw, maskedName string) string {
	if maskedName == "" {
		maskedName = "P. P."
	}
	adjective := "Starry"
	if fields := strings.Fields(raw); len(fields) > 0 {
		for _, allowed := range customization.CosmicAdjectives {
			if strings.EqualFold(fields[0], allowed) {
				adjective = allowed
				break
			}
		}
	}
	return adjective + " " + maskedName
}

func sanitizeOpponentProfile(p OpponentProfile) OpponentProfile {
	if p.MaskedName == "" && p.BuddyName == "" {
		return p
	}
	p.MaskedName = maskDisplayName(p.MaskedName)
	p.BuddyName = safeBuddyName(p.BuddyName, p.MaskedName)
	return p
}

func sanitizeDuelRecord(rec DuelRecord) DuelRecord {
	rec.Opponent = sanitizeOpponentProfile(rec.Opponent)
	return rec
}

func isLegacySyntheticOpponent(id string) bool {
	return id == "" || strings.HasPrefix(id, "peer-") || !reqguard.IsUUID(id)
}

func buildCrewView(c *crewInternal) StarCrewView {
	var total int64
	members := make([]CrewMember, len(c.members))
	copy(members, c.members)
	maskRoster(members)
	for _, m := range members {
		total += m.WeeklySP
	}
	return StarCrewView{
		CrewCode:      c.code,
		FormattedCode: formatCrewCode(c.code),
		Name:          c.name,
		WeeklyTotalSP: total,
		Members:       members,
	}
}

// GetOrCreateCrew returns the student's Star Crew, creating (and durably
// persisting) a personal crew when they have none.
func (s *Service) GetOrCreateCrew(ctx context.Context, studentID, displayName string, grade int) StarCrewView {
	view, _ := s.GetOrCreateCrewE(ctx, studentID, displayName, grade)
	return view
}

// GetOrCreateCrewE refreshes durable crew state and returns any store error
// instead of silently creating a duplicate crew.
func (s *Service) GetOrCreateCrewE(ctx context.Context, studentID, displayName string, grade int) (StarCrewView, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for attempt := 0; attempt < 3; attempt++ {
		if err := s.hydrateCrew(ctx, studentID); err != nil {
			return StarCrewView{}, err
		}
		if code, ok := s.studentCrew[studentID]; ok {
			crew, exists := s.crewsByCode[code]
			if !exists {
				return StarCrewView{}, ErrCrewNotFound
			}
			for _, m := range crew.members {
				if m.StudentID == studentID {
					return buildCrewView(crew), nil
				}
			}
			return StarCrewView{}, ErrCrewNotFound
		}
		view, err := s.createPersonalCrewLocked(ctx, studentID, displayName, grade)
		if errors.Is(err, errCrewMembershipChanged) {
			continue
		}
		return view, err
	}
	return StarCrewView{}, errCrewMembershipChanged
}

func (s *Service) createPersonalCrewLocked(ctx context.Context, studentID, displayName string, grade int) (StarCrewView, error) {
	if grade < 1 || grade > 6 {
		grade = 1
	}
	if s.store == nil {
		code, err := s.generateUniqueCrewCode(ctx)
		if err != nil {
			return StarCrewView{}, err
		}
		crew := &crewInternal{
			code: code,
			name: "Star Crew #" + code[0:3],
			members: []CrewMember{
				{
					StudentID:  studentID,
					MaskedName: maskDisplayName(displayName),
					Grade:      grade,
					BuddyColor: "#6366F1",
					WeeklySP:   35,
					IsLeader:   true,
				},
			},
		}
		s.crewsByCode[code] = crew
		s.studentCrew[studentID] = code
		return buildCrewView(crew), nil
	}
	for attempt := 0; attempt < 200; attempt++ {
		code := s.nextCrewCodeCandidate(attempt)
		crew := &crewInternal{
			code: code,
			name: "Star Crew #" + code[0:3],
			members: []CrewMember{
				{
					StudentID:  studentID,
					MaskedName: maskDisplayName(displayName),
					Grade:      grade,
					BuddyColor: "#6366F1",
					WeeklySP:   35,
					IsLeader:   true,
				},
			},
		}
		view, err := s.moveCrewLocked(ctx, studentID, crew, crew.members[0], true)
		if errors.Is(err, errCrewCodeTaken) {
			continue
		}
		return view, err
	}
	return StarCrewView{}, errors.New("crew codes exhausted")
}

func (s *Service) JoinCrew(ctx context.Context, studentID, displayName string, grade int, rawCode string) (StarCrewView, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := s.hydrateCrew(ctx, studentID); err != nil {
		return StarCrewView{}, err
	}
	clean := strings.ReplaceAll(strings.ReplaceAll(strings.TrimSpace(rawCode), "-", ""), " ", "")
	if len(clean) != 9 {
		return StarCrewView{}, ErrInvalidCode
	}
	for _, r := range clean {
		if r < '0' || r > '9' {
			return StarCrewView{}, ErrInvalidCode
		}
	}
	if s.store != nil {
		if _, err := s.loadCrewDoc(ctx, clean); err != nil {
			return StarCrewView{}, err
		}
	}
	target, ok := s.crewsByCode[clean]
	if !ok {
		return StarCrewView{}, ErrCrewNotFound
	}
	for _, m := range target.members {
		if m.StudentID == studentID && s.studentCrew[studentID] == clean {
			return buildCrewView(target), ErrAlreadyInCrew
		}
	}
	if grade < 1 || grade > 6 {
		grade = 1
	}
	member := CrewMember{
		StudentID:  studentID,
		MaskedName: maskDisplayName(displayName),
		Grade:      grade,
		BuddyColor: "#22D3EE",
		WeeklySP:   35,
		IsLeader:   false,
	}

	if s.store != nil {
		return s.moveCrewLocked(ctx, studentID, target, member, false)
	}

	if oldCode, ok := s.studentCrew[studentID]; ok {
		if oldCrew, exists := s.crewsByCode[oldCode]; exists {
			filtered := make([]CrewMember, 0, len(oldCrew.members))
			for _, m := range oldCrew.members {
				if m.StudentID != studentID {
					filtered = append(filtered, m)
				}
			}
			oldCrew.members = filtered
		}
	}
	target.members = append(target.members, member)
	s.studentCrew[studentID] = clean
	return buildCrewView(target), nil
}

// moveCrewLocked commits both rosters and the observed membership together.
// The caller holds s.mu. A stale transition rolls back all roster changes.
func (s *Service) moveCrewLocked(ctx context.Context, studentID string, target *crewInternal, member CrewMember, creating bool) (StarCrewView, error) {
	clean := target.code
	// Atomically commit target roster addition, old crew removal (if switching),
	// and durable membership pointer update in ONE transaction so partial writes
	// can never leave a student stuck in ErrAlreadyInCrew on retry.
	observed := s.studentCrew[studentID]
	oldCode := ""
	if observed != clean {
		oldCode = observed
	}
	targetBase := crewStateDoc{
		Code:    target.code,
		Name:    target.name,
		Members: append([]CrewMember(nil), target.members...),
	}

	var committedTarget crewStateDoc
	var committedOld *crewStateDoc

	addTarget := func(tx pgx.Tx) error {
		if creating {
			maskRoster(targetBase.Members)
			raw, err := json.Marshal(targetBase)
			if err != nil {
				return err
			}
			tag, err := tx.Exec(ctx, `
 INSERT INTO shared_state (scope,key,payload,updated_at)
 VALUES ($1,$2,$3::jsonb,NOW())
 ON CONFLICT (scope,key) DO NOTHING`, crewScope, crewKeyPrefix+clean, raw)
			if err != nil {
				return err
			}
			if tag.RowsAffected() == 0 {
				return errCrewCodeTaken
			}
			committedTarget = targetBase
			return nil
		}
		return s.store.SaveSharedMergedTx(ctx, tx, crewScope, crewKeyPrefix+clean, func(current []byte) (any, error) {
			var doc crewStateDoc
			if err := json.Unmarshal(current, &doc); err != nil {
				return nil, err
			}
			if doc.Code != clean {
				return nil, ErrCrewNotFound
			}
			present := false
			for _, m := range doc.Members {
				if m.StudentID == studentID {
					present = true
					break
				}
			}
			if !present {
				doc.Members = append(doc.Members, member)
			}
			maskRoster(doc.Members)
			committedTarget = doc
			return doc, nil
		})
	}
	removeOld := func(tx pgx.Tx) error {
		if oldCode == "" {
			return nil
		}
		return s.store.SaveSharedMergedTx(ctx, tx, crewScope, crewKeyPrefix+oldCode, func(current []byte) (any, error) {
			var doc crewStateDoc
			if err := json.Unmarshal(current, &doc); err != nil {
				return nil, err
			}
			if doc.Code != oldCode {
				return nil, ErrCrewNotFound
			}
			filtered := make([]CrewMember, 0, len(doc.Members))
			for _, m := range doc.Members {
				if m.StudentID != studentID {
					filtered = append(filtered, m)
				}
			}
			maskRoster(filtered)
			doc.Members = filtered
			cp := doc
			committedOld = &cp
			return doc, nil
		})
	}

	if err := s.store.RunInTx(ctx, func(tx pgx.Tx) error {
		// Lock the acting student's profile row in the same transaction as the
		// shared-state write, matching account erasure's lock order
		// (student_profiles before shared_state) so a request authenticated
		// before erasure cannot resurrect covered crew records afterward.
		var lockedProfile int
		if err := tx.QueryRow(ctx, `
			SELECT 1 FROM student_profiles WHERE id = $1::uuid FOR UPDATE
		`, studentID).Scan(&lockedProfile); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return ErrStudentNotFound
			}
			return err
		}
		// Lock crew rows in deterministic lexicographical order to avoid deadlocks
		// when two students switch crews in opposite directions concurrently.
		if oldCode != "" && oldCode < clean {
			if err := removeOld(tx); err != nil {
				return err
			}
			if err := addTarget(tx); err != nil {
				return err
			}
		} else {
			if err := addTarget(tx); err != nil {
				return err
			}
			if err := removeOld(tx); err != nil {
				return err
			}
		}
		return s.store.SaveSharedMergedTx(ctx, tx, crewScope, memberKeyPrefix+studentID, func(raw []byte) (any, error) {
			var current crewMembershipDoc
			if err := json.Unmarshal(raw, &current); err != nil {
				return nil, err
			}
			if current.Code != observed {
				return nil, errCrewMembershipChanged
			}
			return crewMembershipDoc{Code: clean}, nil
		})
	}); err != nil {
		return StarCrewView{}, err
	}

	// Install the exact committed documents into memory immediately so the
	// response always reflects the post-join roster even without a separate reload.
	updatedTarget := &crewInternal{
		code:    committedTarget.Code,
		name:    committedTarget.Name,
		members: append([]CrewMember(nil), committedTarget.Members...),
	}
	s.crewsByCode[clean] = updatedTarget
	if committedOld != nil && committedOld.Code != "" {
		s.crewsByCode[oldCode] = &crewInternal{
			code:    committedOld.Code,
			name:    committedOld.Name,
			members: append([]CrewMember(nil), committedOld.Members...),
		}
	}
	s.studentCrew[studentID] = clean
	return buildCrewView(updatedTarget), nil
}

func (s *Service) LeaveCrew(ctx context.Context, studentID, displayName string, grade int) StarCrewView {
	view, _ := s.LeaveCrewE(ctx, studentID, displayName, grade)
	return view
}

func (s *Service) LeaveCrewE(ctx context.Context, studentID, displayName string, grade int) (StarCrewView, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := s.hydrateCrew(ctx, studentID); err != nil {
		return StarCrewView{}, err
	}
	// A leave moves the student directly to a fresh personal crew. There is
	// never a committed interval with a removed roster and a stale pointer.
	if s.store == nil {
		if old := s.crewsByCode[s.studentCrew[studentID]]; old != nil {
			filtered := old.members[:0]
			for _, m := range old.members {
				if m.StudentID != studentID {
					filtered = append(filtered, m)
				}
			}
			old.members = filtered
		}
	}
	return s.createPersonalCrewLocked(ctx, studentID, displayName, grade)
}

type Handler struct {
	svc     *Service
	authSvc *auth.Service
}

func NewHandler(svc *Service, authSvc *auth.Service) *Handler {
	return &Handler{svc: svc, authSvc: authSvc}
}

type authIn struct {
	CookieAccess  string `cookie:"pl_access"`
	Authorization string `header:"Authorization"`
	Locale        string `query:"locale" default:"en"`
}
type AuthIn = authIn

// resolve returns the authenticated student identity. Grade and timezone come
// from the trusted principal — never from client query strings — and missing,
// invalid, or non-student credentials are rejected.
func (h *Handler) resolve(ctx context.Context, in authIn) (auth.StudentIdentity, string, error) {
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
		OperationID: "duels-lobby",
		Method:      http.MethodGet,
		Path:        "/api/v1/duels/lobby",
		Summary:     "Get Star Duels lobby with daily energy cells, masked opponents, incoming & history",
		Tags:        []string{"Social"},
	}, func(ctx context.Context, in *authIn) (*struct{ Body DuelLobby }, error) {
		ident, locale, err := h.resolve(ctx, *in)
		if err != nil {
			return nil, err
		}
		lobby, err := h.svc.GetLobbyE(ctx, ident.ID, ident.Grade, ident.Timezone, locale)
		if err != nil {
			return nil, huma.Error503ServiceUnavailable("unable to load star duels")
		}
		return &struct{ Body DuelLobby }{Body: lobby}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "duels-start",
		Method:      http.MethodPost,
		Path:        "/api/v1/duels/start",
		Summary:     "Launch a 1v1 Star Duel (consumes 1 of 3 daily energy cells)",
		Tags:        []string{"Social"},
	}, func(ctx context.Context, in *struct {
		AuthIn
		Body struct {
			Mode       string `json:"mode" default:"RANDOM"`
			OpponentID string `json:"opponentId,omitempty"`
		}
	}) (*struct {
		Body struct {
			Duel       DuelRecord `json:"duel"`
			EnergyLeft int        `json:"energyLeft"`
		}
	}, error) {
		ident, locale, err := h.resolve(ctx, in.AuthIn)
		if err != nil {
			return nil, err
		}
		duel, left, err := h.svc.StartDuel(ctx, ident.ID, ident.Grade, ident.Timezone, locale, in.Body.Mode, in.Body.OpponentID)
		if err != nil {
			if errors.Is(err, errNoOpponent) {
				return nil, huma.Error422UnprocessableEntity("no eligible opponent")
			}
			if errors.Is(err, ErrClassmateLimit) {
				return nil, huma.Error422UnprocessableEntity(err.Error())
			}
			if errors.Is(err, ErrNoEnergy) {
				return nil, huma.Error429TooManyRequests(err.Error())
			}
			return nil, huma.Error503ServiceUnavailable("unable to start star duel")
		}
		out := &struct {
			Body struct {
				Duel       DuelRecord `json:"duel"`
				EnergyLeft int        `json:"energyLeft"`
			}
		}{}
		out.Body.Duel = duel
		out.Body.EnergyLeft = left
		return out, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "duels-accept",
		Method:      http.MethodPost,
		Path:        "/api/v1/duels/{id}/accept",
		Summary:     "Accept an incoming Star Duel challenge",
		Tags:        []string{"Social"},
	}, func(ctx context.Context, in *struct {
		AuthIn
		ID string `path:"id"`
	}) (*struct{ Body DuelRecord }, error) {
		ident, locale, err := h.resolve(ctx, in.AuthIn)
		if err != nil {
			return nil, err
		}
		duel, err := h.svc.AcceptIncoming(ctx, ident.ID, in.ID, ident.Timezone, locale)
		if err != nil {
			if errors.Is(err, ErrDuelNotActive) || errors.Is(err, ErrDuelCompleted) {
				return nil, huma.Error409Conflict(err.Error())
			}
			if errors.Is(err, ErrClassmateLimit) {
				return nil, huma.Error422UnprocessableEntity(err.Error())
			}
			if errors.Is(err, ErrNoEnergy) {
				return nil, huma.Error429TooManyRequests(err.Error())
			}
			if errors.Is(err, ErrDuelNotFound) {
				return nil, huma.Error404NotFound(err.Error())
			}
			return nil, huma.Error503ServiceUnavailable("unable to accept star duel")
		}
		return &struct{ Body DuelRecord }{Body: duel}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "duels-submit",
		Method:      http.MethodPost,
		Path:        "/api/v1/duels/{id}/submit",
		Summary:     "Grade Star Duel answers and award Star Points",
		Tags:        []string{"Social"},
	}, func(ctx context.Context, in *struct {
		AuthIn
		ID   string `path:"id"`
		Body struct {
			Answers map[int]map[string]string `json:"answers"`
		}
	}) (*struct{ Body DuelRecord }, error) {
		ident, locale, err := h.resolve(ctx, in.AuthIn)
		if err != nil {
			return nil, err
		}
		duel, err := h.svc.SubmitDuel(ctx, ident.ID, in.ID, locale, in.Body.Answers)
		if err == nil {
			// The result counts without the solutions, which the history offers too.
			review, reviewErr := h.svc.DuelReview(ctx, ident.ID, in.ID, locale)
			if reviewErr != nil && !errors.Is(reviewErr, ErrDuelNotFound) {
				slog.WarnContext(ctx, "duel review unavailable", "duelID", in.ID, "err", reviewErr)
			}
			duel.ReviewState, duel.Review = review.State, review.Questions
		}
		if err != nil {
			if errors.Is(err, ErrDuelNotActive) {
				return nil, huma.Error409Conflict(err.Error())
			}
			if errors.Is(err, ErrDuelNotFound) {
				return nil, huma.Error404NotFound(err.Error())
			}
			if errors.Is(err, ErrRewardPending) {
				return nil, huma.Error503ServiceUnavailable(ErrRewardPending.Error())
			}
			return nil, huma.Error503ServiceUnavailable("unable to submit star duel")
		}
		return &struct{ Body DuelRecord }{Body: duel}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "duels-review",
		Method:      http.MethodGet,
		Path:        "/api/v1/duels/{id}/review",
		Summary:     "Solutions of a finished Star Duel, once both pilots have played",
		Tags:        []string{"Social"},
	}, func(ctx context.Context, in *struct {
		AuthIn
		ID string `path:"id"`
	}) (*struct{ Body DuelReview }, error) {
		ident, locale, err := h.resolve(ctx, in.AuthIn)
		if err != nil {
			return nil, err
		}
		review, err := h.svc.DuelReview(ctx, ident.ID, in.ID, locale)
		if errors.Is(err, ErrDuelNotFound) {
			return nil, huma.Error404NotFound(err.Error())
		}
		if err != nil {
			return nil, huma.Error503ServiceUnavailable("unable to load the duel review")
		}
		return &struct{ Body DuelReview }{Body: review}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "crew-get",
		Method:      http.MethodGet,
		Path:        "/api/v1/crew",
		Summary:     "Get or initialize the student's Star Crew (BFF) with 9-digit invite code",
		Tags:        []string{"Social"},
	}, func(ctx context.Context, in *authIn) (*struct{ Body StarCrewView }, error) {
		ident, _, err := h.resolve(ctx, *in)
		if err != nil {
			return nil, err
		}
		view, err := h.svc.GetOrCreateCrewE(ctx, ident.ID, ident.DisplayName, ident.Grade)
		if err != nil {
			if errors.Is(err, ErrStudentNotFound) {
				return nil, huma.Error404NotFound(err.Error())
			}
			return nil, huma.Error503ServiceUnavailable("unable to load star crew")
		}
		return &struct{ Body StarCrewView }{Body: view}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "crew-join",
		Method:      http.MethodPost,
		Path:        "/api/v1/crew/join",
		Summary:     "Join another pilot's Star Crew using a 9-digit invite code",
		Tags:        []string{"Social"},
	}, func(ctx context.Context, in *struct {
		AuthIn
		Body struct {
			CrewCode string `json:"crewCode"`
		}
	}) (*struct{ Body StarCrewView }, error) {
		ident, _, err := h.resolve(ctx, in.AuthIn)
		if err != nil {
			return nil, err
		}
		view, err := h.svc.JoinCrew(ctx, ident.ID, ident.DisplayName, ident.Grade, in.Body.CrewCode)
		if err != nil {
			if errors.Is(err, ErrCrewNotFound) || errors.Is(err, ErrStudentNotFound) {
				return nil, huma.Error404NotFound(err.Error())
			}
			if errors.Is(err, ErrInvalidCode) || errors.Is(err, ErrAlreadyInCrew) {
				return nil, huma.Error400BadRequest(err.Error())
			}
			return nil, huma.Error503ServiceUnavailable("unable to join star crew")
		}
		return &struct{ Body StarCrewView }{Body: view}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "crew-leave",
		Method:      http.MethodPost,
		Path:        "/api/v1/crew/leave",
		Summary:     "Leave current Star Crew and create a fresh personal crew",
		Tags:        []string{"Social"},
	}, func(ctx context.Context, in *authIn) (*struct{ Body StarCrewView }, error) {
		ident, _, err := h.resolve(ctx, *in)
		if err != nil {
			return nil, err
		}
		view, err := h.svc.LeaveCrewE(ctx, ident.ID, ident.DisplayName, ident.Grade)
		if err != nil {
			if errors.Is(err, ErrStudentNotFound) {
				return nil, huma.Error404NotFound(err.Error())
			}
			return nil, huma.Error503ServiceUnavailable("unable to update star crew")
		}
		return &struct{ Body StarCrewView }{Body: view}, nil
	})
}
