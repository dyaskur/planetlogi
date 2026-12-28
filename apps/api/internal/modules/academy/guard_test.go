package academy

import (
	"context"
	"errors"
	"net/http"
	"strings"
	"testing"

	"github.com/danielgtaylor/huma/v2/humatest"

	"github.com/dyaskur/planetlogi/apps/api/internal/modules/auth"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/reqguard"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/reqguard/reqguardtest"
)

func TestDoLearnAnswersAreBounded(t *testing.T) {
	svc := NewService(nil)
	huge := map[string]string{"answer": strings.Repeat("9", 1000)}
	if _, err := svc.SaveDraft(context.Background(), "stu-1", "g1-wn-l1", "en", 1, huge); !errors.Is(err, reqguard.ErrInvalidAnswers) {
		t.Fatalf("save: expected ErrInvalidAnswers, got %v", err)
	}
	if _, _, err := svc.CheckAnswer(context.Background(), "stu-1", "g1-wn-l1", "en", 1, huge); !errors.Is(err, reqguard.ErrInvalidAnswers) {
		t.Fatalf("check: expected ErrInvalidAnswers, got %v", err)
	}
}

func TestHTTPProgressWritesAreStudentOnly(t *testing.T) {
	fx := reqguardtest.New(t,
		auth.Principal{ID: "stu-1", Role: auth.RoleStudent},
		auth.Principal{ID: "par-1", Role: auth.RoleParent},
	)
	_, api := humatest.New(t)
	NewHandler(NewService(nil), fx.Service).RegisterRoutes(nil, api)
	body := map[string]any{"lessonCode": "g1-wn-l1", "questionIndex": 1, "answers": map[string]string{"answer": "3"}}

	if resp := api.Post("/api/v1/academy/do-learn/save", fx.BearerHeader(t, "par-1"), body); resp.Code != http.StatusForbidden {
		t.Fatalf("parent save: expected 403, got %d", resp.Code)
	}
	if resp := api.Post("/api/v1/academy/do-learn/save", fx.BearerHeader(t, "stu-1"), body); resp.Code != http.StatusOK {
		t.Fatalf("student save: expected 200, got %d", resp.Code)
	}
	if resp := api.Get("/api/v1/academy/topics?grade=1", fx.BearerHeader(t, "par-1")); resp.Code != http.StatusOK {
		t.Fatalf("parent may still browse topics, got %d", resp.Code)
	}
	if resp := api.Get("/api/v1/academy/lessons/nope", fx.BearerHeader(t, "stu-1")); resp.Code != http.StatusNotFound {
		t.Fatalf("unknown lesson: expected 404, got %d", resp.Code)
	}
	bad := map[string]any{"lessonCode": "g1-wn-l1", "itemKey": "nope", "checked": true}
	if resp := api.Patch("/api/v1/academy/self-check", fx.BearerHeader(t, "stu-1"), bad); resp.Code != http.StatusBadRequest {
		t.Fatalf("unknown self-check item: expected 400, got %d", resp.Code)
	}
}

func TestBlankDoLearnCheckIsRejectedWithoutProgress(t *testing.T) {
	ctx := context.Background()
	fx := reqguardtest.New(t, auth.Principal{ID: "stu-blank", Role: auth.RoleStudent})
	svc := NewService(nil)
	_, api := humatest.New(t)
	NewHandler(svc, fx.Service).RegisterRoutes(nil, api)
	header := fx.BearerHeader(t, "stu-blank")

	for _, raw := range []string{"", "   "} {
		resp := api.Post("/api/v1/academy/do-learn/check", header, map[string]any{
			"lessonCode":    "g1-wn-l1",
			"questionIndex": 1,
			"answers":       map[string]string{"answer": raw},
		})
		if resp.Code != http.StatusBadRequest {
			t.Fatalf("blank check %q: expected 400, got %d: %s", raw, resp.Code, resp.Body.String())
		}
	}

	detail, err := svc.GetLesson(ctx, "stu-blank", "g1-wn-l1", "en")
	if err != nil {
		t.Fatal(err)
	}
	q := detail.DoAndLearn[0]
	if q.Solved || q.LastWrong || len(q.DraftAnswer) != 0 || q.WorkedSolution != nil {
		t.Fatalf("blank check must not record progress: %+v", q)
	}

	// Draft saving remains allowed with a blank/incomplete answer.
	save := api.Post("/api/v1/academy/do-learn/save", header, map[string]any{
		"lessonCode":    "g1-wn-l1",
		"questionIndex": 1,
		"answers":       map[string]string{"answer": "   "},
	})
	if save.Code != http.StatusOK {
		t.Fatalf("blank draft save: expected 200, got %d: %s", save.Code, save.Body.String())
	}
}
