package social

import (
	"context"
	"errors"
	"os"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

// The bell must know a challenge before the lobby is opened, under the same ID.
func TestOpenIncomingBeforeTheLobbyIsOpenedPG(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL not set")
	}
	ctx := context.Background()
	pool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	me := newSocialTestStudentProfile(t, pool, 1, "Me Secret")
	sender := newSocialTestStudentProfile(t, pool, 1, "Secret Sender")
	now := time.Date(2026, 12, 20, 12, 0, 0, 0, time.UTC)
	s := NewServiceWithPG(pool, nil)
	s.SetClockForTest(func() time.Time { return now })

	if open, err := s.OpenIncoming(ctx, me, 1); err != nil || len(open) != 0 {
		t.Fatalf("without a challenge: %+v err=%v", open, err)
	}
	seedOutgoingChallenge(t, pool, sender, me, "bell-one", "RANDOM", 3, now.Add(-time.Minute))
	open, err := s.OpenIncoming(ctx, me, 1)
	if err != nil || len(open) != 1 || open[0].ID != "reply-bell-one" || open[0].Opponent.MaskedName != "S. S." {
		t.Fatalf("open=%+v err=%v", open, err)
	}
	var doc duelsStateDoc
	if found, err := s.store.Load(ctx, me, duelsStateModule, &doc); err != nil || found {
		t.Fatalf("reading the list wrote a duel: found=%v err=%v", found, err)
	}
	lobby, err := s.GetLobbyE(ctx, me, 1, "UTC", "en")
	if err != nil || len(lobby.Incoming) != 1 || lobby.Incoming[0].ID != open[0].ID {
		t.Fatalf("lobby incoming=%+v err=%v", lobby.Incoming, err)
	}
	if again, err := s.OpenIncoming(ctx, me, 1); err != nil || len(again) != 1 {
		t.Fatalf("delivered challenge counted twice or lost: %+v err=%v", again, err)
	}
	older := newSocialTestStudentProfile(t, pool, 1, "Older Sender")
	seedOutgoingChallenge(t, pool, older, me, "bell-older", "RANDOM", 3, now.Add(-time.Hour))
	if both, err := s.OpenIncoming(ctx, me, 1); err != nil || len(both) != 2 || both[0].ID != "reply-bell-one" || both[1].ID != "reply-bell-older" {
		t.Fatalf("want the newest challenge first: %+v err=%v", both, err)
	}
	if _, err := s.AcceptIncoming(ctx, me, open[0].ID, "UTC", "en"); err != nil {
		t.Fatal(err)
	}
	if after, err := s.OpenIncoming(ctx, me, 1); err != nil || len(after) != 1 || after[0].ID != "reply-bell-older" {
		t.Fatalf("accepted challenge still open: %+v err=%v", after, err)
	}
}

// The lobby has room for 30 pilots. A crewmate must be among them however many
// others there are, or the crew tab would wrongly say that there is nobody.
func TestLobbyListsCrewmatesFirstPG(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL not set")
	}
	ctx := context.Background()
	pool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	me := newSocialTestStudentProfile(t, pool, 5, "Me Secret")
	friend := newSocialTestStudentProfile(t, pool, 5, "Crew Friend")
	for range 35 {
		newSocialTestStudentProfile(t, pool, 5, "Other Pilot")
	}
	s := NewServiceWithPG(pool, nil)
	crew, err := s.GetOrCreateCrewE(ctx, friend, "Crew Friend", 5)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.JoinCrew(ctx, me, "Me Secret", 5, crew.CrewCode); err != nil {
		t.Fatal(err)
	}
	for range 5 {
		lobby, err := s.GetLobbyE(ctx, me, 5, "UTC", "en")
		if err != nil {
			t.Fatal(err)
		}
		if len(lobby.Opponents) != 30 || lobby.Opponents[0].ID != friend || !lobby.Opponents[0].Crewmate || lobby.Opponents[1].Crewmate {
			t.Fatalf("got %d opponents, first %+v", len(lobby.Opponents), lobby.Opponents[0])
		}
	}
}

func TestIncomingDuelRequiresOwnerAndAvailableEnergy(t *testing.T) {
	ctx := t.Context()
	svc := NewService(nil)
	now := time.Date(2026, 12, 1, 16, 59, 0, 0, time.UTC) // 23:59 in Jakarta
	svc.SetClockForTest(func() time.Time { return now })
	const tz = "Asia/Jakarta"
	lobby := func() DuelLobby { return svc.GetLobby(ctx, "pilot", 3, tz, "en") }
	incoming := lobby().Incoming
	if len(incoming) == 0 {
		t.Fatal("expected a pending incoming duel")
	}
	id := incoming[0].ID
	if _, err := svc.AcceptIncoming(ctx, "other-pilot", id, tz, "en"); !errors.Is(err, ErrDuelNotFound) {
		t.Fatalf("another pilot accepted duel: %v", err)
	}
	if _, err := svc.SubmitDuel(ctx, "pilot", id, "en", nil); !errors.Is(err, ErrDuelNotActive) {
		t.Fatalf("pending duel could be submitted: %v", err)
	}
	for range 3 {
		if _, _, err := svc.StartDuel(ctx, "pilot", 3, tz, "en", "RANDOM", ""); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := svc.AcceptIncoming(ctx, "pilot", id, tz, "en"); !errors.Is(err, ErrNoEnergy) {
		t.Fatalf("accept with exhausted energy = %v; want ErrNoEnergy", err)
	}
	now = now.Add(time.Minute)
	accepted, err := svc.AcceptIncoming(ctx, "pilot", id, tz, "en")
	if err != nil || accepted.Status != "IN_PROGRESS" || len(accepted.Questions) != 5 {
		t.Fatalf("accept after local midnight: duel=%+v err=%v", accepted, err)
	}
	if _, err := svc.AcceptIncoming(ctx, "pilot", id, tz, "en"); !errors.Is(err, ErrDuelNotActive) {
		t.Fatalf("duplicate acceptance = %v; want ErrDuelNotActive", err)
	}
	if left := lobby().EnergyLeft; left != 2 {
		t.Fatalf("energy after one acceptance and one retry = %d; want 2", left)
	}
}
