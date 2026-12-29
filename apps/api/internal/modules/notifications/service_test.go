package notifications

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/danielgtaylor/huma/v2/humatest"

	"github.com/dyaskur/planetlogi/apps/api/internal/modules/assignments"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/auth"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/leaderboards"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/social"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/training"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/reqguard/reqguardtest"
)

const tz = "Asia/Jakarta"

var (
	pilot  = Student{ID: "pilot", Grade: 1, Timezone: tz}
	monday = time.Date(2026, 12, 28, 3, 0, 0, 0, time.UTC) // 10:00 in Jakarta
	sunday = monday.AddDate(0, 0, -1)
)

type modules struct {
	now    time.Time
	duels  *social.Service
	tasks  *assignments.Service
	events *leaderboards.Service
	goals  *training.Service
}

func newModules(now time.Time) *modules {
	m := &modules{
		now:    now,
		duels:  social.NewService(nil),
		tasks:  assignments.NewService(nil),
		events: leaderboards.NewService(nil),
		goals:  training.NewService(nil),
	}
	clock := func() time.Time { return m.now }
	m.duels.SetClockForTest(clock)
	m.events.SetClockForTest(clock)
	return m
}

func (m *modules) service(store Store) *Service {
	return NewService(store, Sources(m.duels, m.tasks, m.events, m.goals)...)
}

func list(t *testing.T, svc *Service, student Student) []NotificationItem {
	t.Helper()
	items, err := svc.List(t.Context(), student)
	if err != nil {
		t.Fatal(err)
	}
	return items
}

func types(items []NotificationItem) []string {
	out := make([]string, len(items))
	for i, item := range items {
		out[i] = item.Type
	}
	return out
}

func claimGift(t *testing.T, m *modules) {
	t.Helper()
	if _, err := m.events.ClaimBonusGift(t.Context(), pilot.ID, tz); err != nil {
		t.Fatal(err)
	}
}

func TestNothingNewGivesAnEmptyList(t *testing.T) {
	m := newModules(monday)
	claimGift(t, m)
	items := list(t, m.service(nil), pilot)
	if items == nil || len(items) != 0 {
		t.Fatalf("expected an empty list, got %+v", items)
	}
}

func TestDailyGiftDisappearsOnceTaken(t *testing.T) {
	m := newModules(monday)
	svc := m.service(nil)
	items := list(t, svc, pilot)
	if len(items) != 1 || items[0].ID != "gift:2026-12-28" || items[0].RewardAC != leaderboards.DailyBonusGiftAC || items[0].Read {
		t.Fatalf("expected only today's gift, got %+v", items)
	}
	claimGift(t, m)
	if items := list(t, svc, pilot); len(items) != 0 {
		t.Fatalf("gift still announced after it was taken: %+v", items)
	}
	m.now = monday.AddDate(0, 0, 1)
	if items := list(t, svc, pilot); len(items) != 1 || items[0].ID != "gift:2026-12-29" {
		t.Fatalf("expected the gift of the next day, got %+v", items)
	}
}

func TestOneOpenDuelGivesOneMessageUntilAccepted(t *testing.T) {
	m := newModules(monday)
	claimGift(t, m)
	svc := m.service(nil)
	incoming := m.duels.GetLobby(t.Context(), pilot.ID, pilot.Grade, tz, "en").Incoming
	if len(incoming) != 1 {
		t.Fatalf("expected one incoming duel, got %d", len(incoming))
	}
	want := NotificationItem{ID: "duel:" + incoming[0].ID, Type: TypeDuelIncoming, PilotName: incoming[0].Opponent.MaskedName}
	if items := list(t, svc, pilot); !slices.Equal(items, []NotificationItem{want}) {
		t.Fatalf("got %+v, want only %+v", items, want)
	}
	if items := list(t, svc, Student{ID: "other", Grade: 1, Timezone: tz}); slices.Contains(types(items), TypeDuelIncoming) {
		t.Fatalf("another student was told about the duel: %+v", items)
	}
	if _, err := m.duels.AcceptIncoming(t.Context(), pilot.ID, incoming[0].ID, tz, "en"); err != nil {
		t.Fatal(err)
	}
	if items := list(t, svc, pilot); len(items) != 0 {
		t.Fatalf("accepted duel still announced: %+v", items)
	}
}

func TestSundayMeteorOnlyWhileItCanBePlayed(t *testing.T) {
	m := newModules(sunday)
	svc := m.service(nil)
	claimGift(t, m)
	start, err := m.events.StartSundayMeteor(t.Context(), pilot.ID, pilot.Grade, tz, "en")
	if err != nil {
		t.Fatal(err)
	}
	if items := list(t, svc, pilot); len(items) != 1 || items[0].ID != "meteor:2026-12-27" {
		t.Fatalf("a round that is not finished should stay announced, got %+v", items)
	}
	if _, err := m.events.SubmitSundayMeteor(t.Context(), pilot.ID, start.SessionID, tz, "en", nil); err != nil {
		t.Fatal(err)
	}
	if items := list(t, svc, pilot); len(items) != 0 {
		t.Fatalf("finished event still announced: %+v", items)
	}
	m.now = sunday.Add(13 * time.Hour) // 23:00, after closing time
	if items := list(t, svc, Student{ID: "other", Grade: 1, Timezone: tz}); slices.Contains(types(items), TypeSundayMeteor) {
		t.Fatalf("closed event announced: %+v", items)
	}
}

func TestNewAssignmentUntilTheFirstAnswer(t *testing.T) {
	m := newModules(monday)
	claimGift(t, m)
	m.tasks.LinkParentChild("parent", pilot.ID)
	task, err := m.tasks.CreateParentCustomAssignment(t.Context(), "parent", "Parent", pilot.ID, "Shapes", "2026-12-30", []string{"g1_add_within_20", "g1_sub_within_20"}, "")
	if err != nil {
		t.Fatal(err)
	}
	svc := m.service(nil)
	want := NotificationItem{ID: "assignment:" + task.ID, Type: TypeAssignmentNew, Assignment: "Shapes"}
	if items := list(t, svc, pilot); !slices.Equal(items, []NotificationItem{want}) {
		t.Fatalf("got %+v, want only %+v", items, want)
	}
	if _, _, err := m.tasks.SubmitQuestion(t.Context(), pilot.ID, task.ID, 1, map[string]string{"answer": "1"}, "en"); err != nil {
		t.Fatal(err)
	}
	if items := list(t, svc, pilot); len(items) != 0 {
		t.Fatalf("started assignment still announced as new: %+v", items)
	}
}

func TestWeeklyGoalOnceReached(t *testing.T) {
	m := newModules(monday)
	claimGift(t, m)
	if _, err := m.goals.UpdateWeeklyGoal(t.Context(), pilot.ID, tz, "STUDENT", training.WeeklyGoalTypeActiveDays, 1); err != nil {
		t.Fatal(err)
	}
	svc := m.service(nil)
	if items := list(t, svc, pilot); len(items) != 0 {
		t.Fatalf("goal announced before it was reached: %+v", items)
	}
	if err := m.goals.RecordSkillAttemptWithMeta(t.Context(), pilot.ID, "a1", "num-add-within-20", training.WeeklySourceDailyOrbit, tz, true); err != nil {
		t.Fatal(err)
	}
	items := list(t, svc, pilot)
	if len(items) != 1 || items[0].Type != TypeWeeklyGoalReach || !strings.HasPrefix(items[0].ID, "weekly-goal:") {
		t.Fatalf("expected the reached goal, got %+v", items)
	}
}

// memoryStore stands in for the database: it outlives a Service.
type memoryStore struct {
	docs map[string][]byte
	err  error
}

func (m *memoryStore) Load(_ context.Context, studentID, module string, dest any) (bool, error) {
	if m.err != nil {
		return false, m.err
	}
	raw, ok := m.docs[studentID+"/"+module]
	if !ok {
		return false, nil
	}
	return true, json.Unmarshal(raw, dest)
}

func (m *memoryStore) SaveMerged(_ context.Context, studentID, module string, merge func([]byte) (any, error)) error {
	if m.err != nil {
		return m.err
	}
	key := studentID + "/" + module
	current := m.docs[key]
	if current == nil {
		current = []byte("{}")
	}
	doc, err := merge(current)
	if err != nil {
		return err
	}
	raw, err := json.Marshal(doc)
	if err != nil {
		return err
	}
	m.docs[key] = raw
	return nil
}

func TestReadMarksSurviveANewServiceAndStayWithTheStudent(t *testing.T) {
	m := newModules(monday)
	store := &memoryStore{docs: map[string][]byte{}}
	if err := m.service(store).MarkRead(t.Context(), pilot.ID, []string{"gift:2026-12-28"}); err != nil {
		t.Fatal(err)
	}
	restarted := m.service(store)
	if items := list(t, restarted, pilot); len(items) != 1 || !items[0].Read {
		t.Fatalf("read mark lost after a restart: %+v", items)
	}
	if items := list(t, restarted, Student{ID: "other", Grade: 1, Timezone: tz}); len(items) != 1 || items[0].Read {
		t.Fatalf("read mark leaked to another student: %+v", items)
	}
	m.now = monday.AddDate(0, 0, 1)
	if items := list(t, restarted, pilot); len(items) != 1 || items[0].Read {
		t.Fatalf("the gift of a new day should be unread: %+v", items)
	}
}

func TestReadMarksAreBounded(t *testing.T) {
	svc := NewService(&memoryStore{docs: map[string][]byte{}})
	for batch := range 6 {
		ids := make([]string, 100)
		for i := range ids {
			ids[i] = fmt.Sprintf("duel:%d-%d", batch, i)
		}
		if err := svc.MarkRead(t.Context(), pilot.ID, ids); err != nil {
			t.Fatal(err)
		}
		time.Sleep(time.Millisecond)
	}
	read, err := svc.loadRead(t.Context(), pilot.ID)
	if err != nil {
		t.Fatal(err)
	}
	_, oldest := read["duel:0-0"]
	_, newest := read["duel:5-99"]
	if len(read) != maxReadIDs || oldest || !newest {
		t.Fatalf("kept %d marks, oldest=%v newest=%v", len(read), oldest, newest)
	}
}

func TestOneFailingSourceDoesNotHideTheOthers(t *testing.T) {
	down := errors.New("down")
	failing := func(context.Context, Student) ([]NotificationItem, error) { return nil, down }
	working := func(context.Context, Student) ([]NotificationItem, error) {
		return []NotificationItem{{ID: "gift:x", Type: TypeBonusGift}}, nil
	}
	if items := list(t, NewService(nil, failing, working), pilot); len(items) != 1 {
		t.Fatalf("got %+v, want the item of the working source", items)
	}
	if _, err := NewService(nil, failing).List(t.Context(), pilot); !errors.Is(err, down) {
		t.Fatalf("a failure must not look like an empty list, got %v", err)
	}
}

func TestNotificationEndpoints(t *testing.T) {
	m := newModules(monday)
	store := &memoryStore{docs: map[string][]byte{}}
	fx := reqguardtest.New(t, auth.Principal{ID: pilot.ID, Role: auth.RoleStudent, Grade: 1, Timezone: tz})
	_, api := humatest.New(t)
	NewHandler(m.service(store), fx.Service).RegisterRoutes(nil, api)
	hdr := fx.BearerHeader(t, pilot.ID)

	if resp := api.Get("/api/v1/notifications"); resp.Code != http.StatusUnauthorized {
		t.Fatalf("without a session: got %d, want 401", resp.Code)
	}
	if resp := api.Get("/api/v1/notifications", hdr); resp.Code != http.StatusOK || !strings.Contains(resp.Body.String(), `"id":"gift:2026-12-28"`) || !strings.Contains(resp.Body.String(), `"read":false`) {
		t.Fatalf("list: %d %s", resp.Code, resp.Body)
	}
	if resp := api.Post("/api/v1/notifications/read", hdr, map[string]any{"ids": []string{strings.Repeat("x", 161)}}); resp.Code != http.StatusUnprocessableEntity {
		t.Fatalf("oversized id: got %d, want 422", resp.Code)
	}
	if resp := api.Post("/api/v1/notifications/read", hdr, map[string]any{"ids": []string{"gift:2026-12-28"}}); resp.Code != http.StatusOK {
		t.Fatalf("mark read: %d %s", resp.Code, resp.Body)
	}
	if resp := api.Get("/api/v1/notifications", hdr); !strings.Contains(resp.Body.String(), `"read":true`) {
		t.Fatalf("list after marking: %s", resp.Body)
	}
	store.err = errors.New("down")
	if resp := api.Get("/api/v1/notifications", hdr); resp.Code != http.StatusServiceUnavailable {
		t.Fatalf("store down: got %d, want 503", resp.Code)
	}
}
