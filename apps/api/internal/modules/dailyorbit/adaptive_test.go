package dailyorbit

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"reflect"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/danielgtaylor/huma/v2/humatest"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/auth"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/reqguard/reqguardtest"
)

func TestAdaptiveDraws(t *testing.T) {
	var pool []mathengine.TemplateMeta
	stats := map[string]skillEvidence{}
	for i := 0; i < 24; i++ {
		code := fmt.Sprint(i)
		pool = append(pool, mathengine.TemplateMeta{SkillCode: code, Code: code, TopicCode: code, Difficulty: 2})
		if i%4 != 0 {
			stats[code] = skillEvidence{10, []int{0, 35, 70, 95}[i%4], false}
		}
	}
	rules := mathengine.PickRules{Count: 10, Seed: 42}
	base := mathengine.PickTemplates(pool, rules)
	rules.Priority = skillPriority(nil)
	if !reflect.DeepEqual(base, mathengine.PickTemplates(pool, rules)) {
		t.Fatal("cold start changed")
	}
	for i := 3; i < 24; i += 4 {
		code := fmt.Sprint(i)
		if !slices.ContainsFunc(base, func(m mathengine.TemplateMeta) bool { return m.Code == code }) {
			stats[code] = skillEvidence{10, 95, true}
			break
		}
	}
	rules.Priority = skillPriority(stats)
	picks := mathengine.PickTemplates(pool, rules)
	if !reflect.DeepEqual(picks, mathengine.PickTemplates(pool, rules)) {
		t.Fatal("not deterministic")
	}
	counts := map[int]int{}
	for _, m := range picks {
		e := stats[m.SkillCode]
		counts[e.pct]++
		if e.pct == 95 && !e.due {
			t.Fatal("missed due review")
		}
	}
	if !reflect.DeepEqual(counts, map[int]int{0: 3, 35: 4, 70: 2, 95: 1}) {
		t.Fatal(counts)
	}
}

func TestOrbitHints(t *testing.T) {
	for _, locale := range []string{"en", "id"} {
		legacy := mathengine.LocaleText{EN: "Count forward.", ID: "Hitung maju."}.For(locale)
		q := mathengine.RenderedQuestion{Hints: []string{legacy}}
		hints := orbitHints(q, locale)
		if len(hints) != 2 || hints[1] != legacy || hints[0] == legacy || hints[0] == "" {
			t.Fatal(hints)
		}
		q.StagedHints = []string{"concept", "step", "extra"}
		if !slices.Equal(orbitHints(q, locale), q.StagedHints[:2]) {
			t.Fatal("wrong order")
		}
		for _, m := range mathengine.Registry() {
			prob, _ := mathengine.GenerateByCode(m.Code, 42, locale)
			h := orbitHints(prob.Question, locale)
			if len(h) != 2 || h[0] == "" || h[1] == "" || h[0] == h[1] {
				t.Fatalf("%s %s %v", locale, m.Code, h)
			}
		}
	}
}

func placementBatch(t *testing.T, svc *Service, id, locale string, n int) []PlacementAnswer {
	t.Helper()
	preview, err := svc.placement(context.Background(), id, 1, "UTC", locale, nil)
	if err != nil || len(preview.Questions) != 5 || preview.Session != nil {
		t.Fatalf("preview: %v", err)
	}
	var batch []PlacementAnswer
	for i, q := range preview.Questions {
		if len(q.Hints)+len(q.StagedHints) > 0 {
			t.Fatal("assisted diagnostic")
		}
		prob, _ := mathengine.GenerateByCode(q.TemplateCode, q.Seed, locale)
		answers := prob.Solution.CorrectAnswers
		if i >= n {
			for k := range answers {
				answers[k] = "-999999"
			}
		}
		batch = append(batch, PlacementAnswer{q.ID, answers})
	}
	return batch
}

func TestPlacementScoring(t *testing.T) {
	// Grade 1 has no question above level 3, so five right answers stop at Advanced.
	for n, want := range []Tier{TierElementary, TierElementary, TierElementary, TierIntermediate, TierAdvanced, TierAdvanced} {
		svc := NewService(nil, nil)
		svc.enforceOpen = false
		id := fmt.Sprint(n)
		batch := placementBatch(t, svc, id, "id", n)
		submit := func() (PlacementView, error) { return svc.placement(context.Background(), id, 1, "UTC", "id", batch) }
		batch[0], batch[1] = batch[1], batch[0]
		if _, err := submit(); !errors.Is(err, errPlacementUnavailable) {
			t.Fatal("accepted stale questions")
		}
		batch[0], batch[1] = batch[1], batch[0]
		v, err := submit()
		if err != nil || v.Correct != n || v.Session.Tier != want || v.Session.PlacementAvailable || v.Session.TotalSPEarned != 0 || svc.prefs[id].totalSP != 12 {
			t.Fatalf("score %d: %+v %v", n, v, err)
		}
		if _, err := submit(); !errors.Is(err, errPlacementUnavailable) {
			t.Fatal("accepted replay")
		}
	}
}

func TestAdaptivePlacementPG(t *testing.T) {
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
	id := newTestStudent(t, pool)
	service := func() *Service {
		svc := NewServiceWithPG(pool, nil, nil)
		svc.nowClock = func() time.Time { return time.Date(2026, 12, 29, 12, 0, 0, 0, time.UTC) }
		return svc
	}
	prefs := &studentPrefs{grade: 1, tier: TierElementary, activeCurricula: []string{"SINGAPORE_MOE", "HOTS_WHEEL"}}
	var due string
	for _, m := range templatesForPrefs(prefs) {
		if m.Difficulty <= 3 {
			due = m.SkillCode
			break
		}
	}
	if _, err := pool.Exec(ctx, `INSERT INTO training_skill_stats(student_id,skill_code,recent_window_count,proficiency_pct) VALUES ($1,$2,10,90)`, id, due); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `INSERT INTO training_review_schedules(student_id,skill_code,next_review_date) VALUES ($1,$2,'2026-12-29')`, id, due); err != nil {
		t.Fatal(err)
	}
	view := getToday(t, service(), id)
	if !slices.ContainsFunc(view.Slots, func(sl SlotView) bool { return sl.Question.SkillCode == due }) {
		t.Fatalf("missing %s", due)
	}
	batch := placementBatch(t, service(), id, "en", 5)
	if _, err := service().placement(ctx, id, 1, "UTC", "en", batch); err != nil {
		t.Fatal(err)
	}
	saved := getToday(t, service(), id)
	if saved.PlacementAvailable || saved.Tier != TierAdvanced || !slices.Contains(saved.UnlockedTiers, TierAdvanced) || slices.Contains(saved.UnlockedTiers, TierMaster) {
		t.Fatal("lost placement")
	}
	if _, err := service().placement(ctx, id, 1, "UTC", "en", batch); !errors.Is(err, errPlacementUnavailable) {
		t.Fatal("accepted replay")
	}
}

func TestPlacementAPI(t *testing.T) {
	svc := NewService(nil, nil)
	svc.enforceOpen = false
	const id = "student-private-id"
	fx := reqguardtest.New(t, auth.Principal{ID: id, Role: auth.RoleStudent, Grade: 1, Timezone: "UTC"})
	_, api := humatest.New(t)
	NewHandler(svc, fx.Service).RegisterRoutes(nil, api)
	const path = "/api/v1/daily-orbit/placement?locale=en"
	if got := api.Get(path); got.Code != 401 {
		t.Fatal(got.Code)
	}
	header := fx.BearerHeader(t, id)
	preview := api.Get(path, header)
	var view PlacementView
	if preview.Code != 200 || json.Unmarshal(preview.Body.Bytes(), &view) != nil || len(view.Questions) != 5 || strings.Contains(preview.Body.String(), id) || strings.Contains(preview.Body.String(), "correctAnswers") {
		t.Fatal("unsafe or invalid preview", preview.Code)
	}
	batch := placementBatch(t, svc, id, "en", 4)
	resp := api.Post(path, header, map[string]any{"answers": batch})
	if resp.Code != 200 || json.Unmarshal(resp.Body.Bytes(), &view) != nil || view.Correct != 4 || view.Session == nil || view.Session.Tier != TierAdvanced {
		t.Fatal("invalid response", resp.Code, resp.Body.String())
	}
	if got := api.Get(path, header); got.Code != 409 {
		t.Fatal(got.Code)
	}
}
