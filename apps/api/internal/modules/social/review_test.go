package social

import (
	"encoding/json"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
)

// Whoever plays first gets no solution before the other one is done, neither in
// the review nor through the mistake bank.
func TestDuelReviewWaitsForBothPilotsPG(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL not set")
	}
	ctx := t.Context()
	pool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	first := newSocialTestStudentProfile(t, pool, 1, "First Pilot")
	second := newSocialTestStudentProfile(t, pool, 1, "Second Pilot")
	now := time.Date(2026, 12, 20, 12, 0, 0, 0, time.UTC)
	s := NewServiceWithPG(pool, nil)
	s.SetClockForTest(func() time.Time { return now })
	// bank counts all mistakes of a student and those that can be seen.
	bank := func(student string) (all, visible int) {
		t.Helper()
		if err := pool.QueryRow(ctx, `SELECT count(*),count(*) FILTER (WHERE available_from IS NULL OR available_from<=$2)
FROM practice_mistakes WHERE student_id=$1 AND source='star-duels'`, student, now).Scan(&all, &visible); err != nil {
			t.Fatal(err)
		}
		return all, visible
	}
	wrongFirstOnly := func(questions []mathengine.RenderedQuestion) map[int]map[string]string {
		given := map[string]string{"choice": "Z"}
		if questions[0].InputType != mathengine.InputMCQ {
			given = map[string]string{}
			for _, part := range questions[0].Parts {
				given[part.Key] = "9999"
			}
			if len(given) == 0 {
				given["answer"] = "9999"
			}
		}
		return map[int]map[string]string{0: given}
	}

	duel, _, err := s.StartDuel(ctx, first, 1, "UTC", "en", "RANDOM", second)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.DuelReview(ctx, first, duel.ID, "en"); err != ErrDuelNotFound {
		t.Fatalf("review of a running duel: %v", err)
	}
	if _, err := s.SubmitDuel(ctx, first, duel.ID, "en", wrongFirstOnly(duel.Questions)); err != nil {
		t.Fatal(err)
	}
	review, err := s.DuelReview(ctx, first, duel.ID, "en")
	if err != nil || review.State != ReviewWaiting || len(review.Questions) != 0 {
		t.Fatalf("review=%+v err=%v", review, err)
	}
	if all, visible := bank(first); all != 1 || visible != 0 {
		t.Fatalf("first pilot: %d mistakes, %d visible", all, visible)
	}
	lobby, err := s.GetLobbyE(ctx, first, 1, "UTC", "en")
	if err != nil || len(lobby.History) != 1 || lobby.History[0].ReviewState != ReviewWaiting {
		t.Fatalf("history=%+v err=%v", lobby.History, err)
	}

	lobby, err = s.GetLobbyE(ctx, second, 1, "UTC", "en")
	if err != nil || len(lobby.Incoming) != 1 {
		t.Fatalf("incoming=%+v err=%v", lobby.Incoming, err)
	}
	var doc duelsStateDoc
	if _, err := s.store.Load(ctx, second, duelsStateModule, &doc); err != nil || doc.Duels[0].Answers != nil {
		t.Fatalf("the challenge carries the first pilot's answers: %+v err=%v", doc.Duels, err)
	}
	reply, err := s.AcceptIncoming(ctx, second, lobby.Incoming[0].ID, "UTC", "en")
	if err != nil {
		t.Fatal(err)
	}
	if raw, _ := json.Marshal(reply); strings.Contains(string(raw), "workedSolution") {
		t.Fatal("the running duel shows a solution")
	}
	if _, err := s.SubmitDuel(ctx, second, reply.ID, "en", wrongFirstOnly(reply.Questions)); err != nil {
		t.Fatal(err)
	}
	for student, id := range map[string]string{first: duel.ID, second: reply.ID} {
		review, err := s.DuelReview(ctx, student, id, "id")
		if err != nil || review.State != ReviewReady || len(review.Questions) != DuelQuestionCount {
			t.Fatalf("review=%+v err=%v", review, err)
		}
		if q := review.Questions; q[0].Index != 1 || !q[0].Answered || q[0].IsCorrect || q[1].Answered {
			t.Fatalf("questions=%+v", q)
		}
		if all, visible := bank(student); all != 1 || visible != 1 {
			t.Fatalf("%d mistakes, %d visible", all, visible)
		}
	}
	if _, err := s.DuelReview(ctx, second, duel.ID, "en"); err != ErrDuelNotFound {
		t.Fatalf("review of someone else's duel: %v", err)
	}
}

// An opponent who never plays doesn't keep the solutions away for good.
func TestDuelReviewOpensWhenTheOpponentCanNoLongerPlayPG(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL not set")
	}
	ctx := t.Context()
	pool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	me := newSocialTestStudentProfile(t, pool, 1, "Me Pilot")
	other := newSocialTestStudentProfile(t, pool, 1, "Other Pilot")
	now := time.Date(2026, 12, 1, 12, 0, 0, 0, time.UTC)
	s := NewServiceWithPG(pool, nil)
	s.SetClockForTest(func() time.Time { return now })
	duel, _, err := s.StartDuel(ctx, me, 1, "UTC", "en", "RANDOM", other)
	if err != nil {
		t.Fatal(err)
	}
	// Nothing was filled in, which still can be reviewed.
	if _, err := s.SubmitDuel(ctx, me, duel.ID, "en", nil); err != nil {
		t.Fatal(err)
	}
	for _, step := range []struct {
		later time.Duration
		want  string
	}{{reviewWaitMax - time.Minute, ReviewWaiting}, {time.Minute, ReviewReady}} {
		now = now.Add(step.later)
		if review, err := s.DuelReview(ctx, me, duel.ID, "en"); err != nil || review.State != step.want {
			t.Fatalf("after %s: %+v err=%v", step.later, review, err)
		}
	}
}
