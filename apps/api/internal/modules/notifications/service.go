// Package notifications builds the list behind the bell in the header. Nothing
// is stored but the IDs that a student has read: every item comes from data of
// another module, so it disappears by itself once there is nothing left to do.
package notifications

import (
	"context"
	"encoding/json"
	"log/slog"
	"maps"
	"net/http"
	"slices"
	"sync"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/go-chi/chi/v5"

	"github.com/dyaskur/planetlogi/apps/api/internal/modules/auth"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/reqguard"
)

// Item types. The web app writes the text of each in the active language.
const (
	TypeDuelIncoming    = "DUEL_INCOMING"
	TypeAssignmentNew   = "ASSIGNMENT_NEW"
	TypeSundayMeteor    = "SUNDAY_METEOR"
	TypeBonusGift       = "BONUS_GIFT"
	TypeWeeklyGoalReach = "WEEKLY_GOAL_REACHED"
)

const (
	readModule = "notifications_read_v1"
	// maxReadIDs bounds the stored read marks, the oldest are dropped first, and
	// (as maxItems below) how many can be marked at once.
	maxReadIDs = 500
)

// NotificationItem is one message. ID is stable for the thing it is about (such
// as "duel:<id>" or "gift:<date>"), which is what a read mark refers to.
type NotificationItem struct {
	ID         string `json:"id"`
	Type       string `json:"type" enum:"DUEL_INCOMING,ASSIGNMENT_NEW,SUNDAY_METEOR,BONUS_GIFT,WEEKLY_GOAL_REACHED"`
	Read       bool   `json:"read"`
	PilotName  string `json:"pilotName,omitempty" doc:"Masked name of the challenger (DUEL_INCOMING)"`
	Assignment string `json:"assignment,omitempty" doc:"Title of the assignment (ASSIGNMENT_NEW)"`
	RewardAC   int64  `json:"rewardAc,omitempty" doc:"Astro Coins in the gift (BONUS_GIFT)"`
}

// Student is what a source may know about the signed-in student.
type Student struct {
	ID       string
	Grade    int
	Timezone string
}

// Source returns the current items of one module.
type Source func(ctx context.Context, student Student) ([]NotificationItem, error)

// Store keeps the read marks; *state.PGStore implements it.
type Store interface {
	Load(ctx context.Context, studentID, module string, dest any) (bool, error)
	SaveMerged(ctx context.Context, studentID, module string, merge func(current []byte) (any, error)) error
}

type readDoc struct {
	Read map[string]time.Time `json:"read"` // item ID -> when it was read
}

type Service struct {
	store   Store // nil in in-memory (test) mode
	sources []Source

	mu     sync.Mutex
	memory map[string]readDoc // studentID -> marks, only without a store
}

func NewService(store Store, sources ...Source) *Service {
	return &Service{store: store, sources: sources, memory: make(map[string]readDoc)}
}

// List returns the items of all sources in their fixed order. A source that
// fails leaves the others in place; the error is returned only when it would
// otherwise look as if there were nothing new.
func (s *Service) List(ctx context.Context, student Student) ([]NotificationItem, error) {
	items := make([]NotificationItem, 0)
	var failed error
	for _, source := range s.sources {
		found, err := source(ctx, student)
		if err != nil {
			slog.WarnContext(ctx, "notification source unavailable", "err", err)
			failed = err
			continue
		}
		items = append(items, found...)
	}
	if len(items) == 0 {
		return items, failed
	}
	read, err := s.loadRead(ctx, student.ID)
	if err != nil {
		return nil, err
	}
	for i := range items {
		_, items[i].Read = read[items[i].ID]
	}
	return items, nil
}

func (s *Service) loadRead(ctx context.Context, studentID string) (map[string]time.Time, error) {
	if s.store == nil {
		s.mu.Lock()
		defer s.mu.Unlock()
		return maps.Clone(s.memory[studentID].Read), nil
	}
	var doc readDoc
	if _, err := s.store.Load(ctx, studentID, readModule, &doc); err != nil {
		return nil, err
	}
	return doc.Read, nil
}

// MarkRead stores that the student has read the given items.
func (s *Service) MarkRead(ctx context.Context, studentID string, ids []string) error {
	if len(ids) == 0 {
		return nil
	}
	now := time.Now().UTC()
	if s.store == nil {
		s.mu.Lock()
		defer s.mu.Unlock()
		s.memory[studentID] = withRead(s.memory[studentID], ids, now)
		return nil
	}
	return s.store.SaveMerged(ctx, studentID, readModule, func(current []byte) (any, error) {
		var doc readDoc
		if len(current) > 0 {
			if err := json.Unmarshal(current, &doc); err != nil {
				return nil, err
			}
		}
		return withRead(doc, ids, now), nil
	})
}

func withRead(doc readDoc, ids []string, now time.Time) readDoc {
	read := maps.Clone(doc.Read)
	if read == nil {
		read = make(map[string]time.Time, len(ids))
	}
	for _, id := range ids {
		read[id] = now
	}
	if len(read) > maxReadIDs {
		oldestFirst := slices.SortedFunc(maps.Keys(read), func(a, b string) int { return read[a].Compare(read[b]) })
		for _, id := range oldestFirst[:len(read)-maxReadIDs] {
			delete(read, id)
		}
	}
	return readDoc{Read: read}
}

type Handler struct {
	svc     *Service
	authSvc *auth.Service
}

func NewHandler(svc *Service, authSvc *auth.Service) *Handler {
	return &Handler{svc: svc, authSvc: authSvc}
}

// AuthIn holds the credentials; it is exported so that Huma binds its fields
// where another input embeds it.
type AuthIn struct {
	CookieAccess  string `cookie:"pl_access"`
	Authorization string `header:"Authorization"`
}

func (h *Handler) student(ctx context.Context, in AuthIn) (Student, error) {
	ident, err := h.authSvc.ResolveStudent(ctx, reqguard.Token(in.CookieAccess, in.Authorization))
	if err != nil {
		return Student{}, auth.StudentAuthHTTPError(err)
	}
	return Student{ID: ident.ID, Grade: ident.Grade, Timezone: ident.Timezone}, nil
}

func (h *Handler) RegisterRoutes(_ chi.Router, api huma.API) {
	huma.Register(api, huma.Operation{
		OperationID: "notifications-list",
		Method:      http.MethodGet,
		Path:        "/api/v1/notifications",
		Summary:     "List what is new or waiting for the student",
		Tags:        []string{"Notifications"},
	}, func(ctx context.Context, in *AuthIn) (*struct {
		Body struct {
			Items []NotificationItem `json:"items"`
		}
	}, error) {
		student, err := h.student(ctx, *in)
		if err != nil {
			return nil, err
		}
		items, err := h.svc.List(ctx, student)
		if err != nil {
			return nil, huma.Error503ServiceUnavailable("notifications unavailable")
		}
		out := &struct {
			Body struct {
				Items []NotificationItem `json:"items"`
			}
		}{}
		out.Body.Items = items
		return out, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "notifications-mark-read",
		Method:      http.MethodPost,
		Path:        "/api/v1/notifications/read",
		Summary:     "Mark the given notifications as read",
		Tags:        []string{"Notifications"},
	}, func(ctx context.Context, in *struct {
		AuthIn
		Body struct {
			IDs []string `json:"ids" minItems:"1" maxItems:"500" doc:"IDs from the list"`
		}
	}) (*struct {
		Body struct {
			OK bool `json:"ok"`
		}
	}, error) {
		student, err := h.student(ctx, in.AuthIn)
		if err != nil {
			return nil, err
		}
		for _, id := range in.Body.IDs {
			if len(id) == 0 || len(id) > 160 {
				return nil, huma.Error422UnprocessableEntity("invalid notification id")
			}
		}
		if err := h.svc.MarkRead(ctx, student.ID, in.Body.IDs); err != nil {
			return nil, huma.Error503ServiceUnavailable("read marks unavailable")
		}
		out := &struct {
			Body struct {
				OK bool `json:"ok"`
			}
		}{}
		out.Body.OK = true
		return out, nil
	})
}
