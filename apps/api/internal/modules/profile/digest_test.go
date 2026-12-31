package profile

import (
	"bytes"
	"context"
	"errors"
	"log/slog"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/danielgtaylor/huma/v2/humatest"

	"github.com/dyaskur/planetlogi/apps/api/internal/config"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/auth"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/reqguard/reqguardtest"
)

type spyDigestSender struct {
	reqs   []DigestDeliveryRequest
	status string
}

func (s *spyDigestSender) Send(_ context.Context, req DigestDeliveryRequest) DigestDeliveryResult {
	s.reqs = append(s.reqs, req)
	st := s.status
	if st == "" {
		st = DigestStatusSent
	}
	return DigestDeliveryResult{Status: st, Provider: "spy"}
}

func TestWeekKeyForTimeTimezoneBoundaries(t *testing.T) {
	for _, tc := range []struct{ now, zone, key, start, end string }{
		{"2026-12-27T09:00:00+07:00", "Asia/Jakarta", "2026-W51", "2026-12-14", "2026-12-21"},
		{"2026-12-27T18:00:00Z", "UTC", "2026-W51", "2026-12-14", "2026-12-21"},
		{"2026-12-27T18:00:00Z", "Asia/Jakarta", "2026-W52", "2026-12-21", "2026-12-28"},
		{"2027-01-04T09:00:00Z", "UTC", "2026-W53", "2026-12-28", "2027-01-04"},
		{"2026-03-09T09:00:00Z", "America/New_York", "2026-W10", "2026-03-02", "2026-03-09"},
	} {
		now, err := time.Parse(time.RFC3339, tc.now)
		if err != nil {
			t.Fatal(err)
		}
		key, start, end := WeekKeyForTime(now, tc.zone)
		if key != tc.key || start.Format(time.DateTime) != tc.start+" 00:00:00" || end.Format(time.DateTime) != tc.end+" 00:00:00" {
			t.Errorf("%s in %s: got %s [%s, %s)", tc.now, tc.zone, key, start, end)
		}
	}
}

func TestClassifyDigestSkills(t *testing.T) {
	skills := []DigestSkillSummary{
		{SkillCode: "s-100", SkillName: "Addition", ProficiencyPct: 100},
		{SkillCode: "s-90", SkillName: "Subtraction", ProficiencyPct: 90},
		{SkillCode: "s-85", SkillName: "Shapes", ProficiencyPct: 85},
		{SkillCode: "s-80", SkillName: "Time", ProficiencyPct: 80},
		{SkillCode: "s-70", SkillName: "Money", ProficiencyPct: 70}, // excluded (60-79%)
		{SkillCode: "s-59", SkillName: "Patterns", ProficiencyPct: 59},
		{SkillCode: "s-40", SkillName: "Fractions", ProficiencyPct: 40},
		{SkillCode: "s-20", SkillName: "Division", ProficiencyPct: 20},
		{SkillCode: "s-0", SkillName: "Angles", ProficiencyPct: 0},
	}

	strengths, focus, weakest := ClassifyDigestSkills(skills)
	if len(strengths) != 3 || strengths[0].SkillCode != "s-100" || strengths[2].SkillCode != "s-85" {
		t.Fatalf("unexpected strengths: %+v", strengths)
	}
	if len(focus) != 3 || focus[0].SkillCode != "s-0" || focus[2].SkillCode != "s-40" {
		t.Fatalf("unexpected focus areas: %+v", focus)
	}
	if weakest != "s-0" {
		t.Fatalf("expected weakest s-0, got %s", weakest)
	}
}

func TestDigestAccuracyIsRounded(t *testing.T) {
	for _, tc := range [][3]int{{0, 0, 0}, {9, 11, 82}, {10, 10, 100}, {1, 3, 33}} {
		if got := digestAccuracyPct(tc[0], tc[1]); got != tc[2] {
			t.Errorf("%d of %d: %d%%, want %d%%", tc[0], tc[1], got, tc[2])
		}
	}
}

func TestBuildWeeklyDigestBilingualAndNoPIIInSubject(t *testing.T) {
	children := []WeeklyDigestChildSummary{
		{
			StudentID:           "stu-1",
			FirstName:           "Alya",
			Grade:               3,
			DailyOrbitDays:      5,
			DailyOrbitTotalDays: 7,
			CurrentStreak:       12,
			CryoShields:         2,
			QuestionsSolved:     48,
			AccuracyPct:         83,
			Strengths:           []DigestSkillSummary{{SkillCode: "mul-facts", SkillName: "Multiplication Facts", ProficiencyPct: 92}},
			FocusAreas:          []DigestSkillSummary{{SkillCode: "frac-compare", SkillName: "Comparing Fractions", ProficiencyPct: 45}},
			WeakestSkillCode:    "frac-compare",
		},
	}
	now := time.Date(2026, 12, 27, 2, 0, 0, 0, time.UTC)

	en := BuildWeeklyDigest("parent-1", "en", "email", "2026-W52", "https://app.planetlogi.com", "raw-secret-token-123", children, now)
	if strings.Contains(strings.ToLower(en.Subject), "alya") {
		t.Fatalf("subject must not leak child name: %q", en.Subject)
	}
	if !strings.Contains(en.TextBody, "5/7 days") || !strings.Contains(en.TextBody, "Multiplication Facts (92%)") {
		t.Fatalf("missing expected EN metrics in body: %s", en.TextBody)
	}
	if !strings.Contains(en.TextBody, "/en/parent/assignments/new?skill=frac-compare") {
		t.Fatalf("missing EN deep link: %s", en.TextBody)
	}
	if !strings.Contains(en.UnsubscribeURL, "raw-secret-token-123") {
		t.Fatalf("missing unsubscribe token in URL: %s", en.UnsubscribeURL)
	}

	id := BuildWeeklyDigest("parent-1", "id", "email", "2026-W52", "https://app.planetlogi.com", "raw-secret-token-123", children, now)
	if strings.Contains(strings.ToLower(id.Subject), "alya") {
		t.Fatalf("ID subject must not leak child name: %q", id.Subject)
	}
	if !strings.Contains(id.TextBody, "Orbit Harian: 5/7 hari") || !strings.Contains(id.TextBody, "Perisai Krio: 2") {
		t.Fatalf("missing expected ID metrics in body: %s", id.TextBody)
	}
	if !strings.Contains(id.TextBody, "/id/parent/assignments/new?skill=frac-compare") {
		t.Fatalf("missing ID deep link: %s", id.TextBody)
	}
}

func TestLogOnlyDigestSenderHonestyAndNoTokenLeak(t *testing.T) {
	var buf bytes.Buffer
	logger := slog.New(slog.NewJSONHandler(&buf, nil))

	devSender := NewLogOnlyDigestSender("development", logger)
	devRes := devSender.Send(context.Background(), DigestDeliveryRequest{
		ParentID: "p1", WeekKey: "2026-W52", Channel: "email", Locale: "en",
		Recipient: "secret@example.com",
		Subject:   "Your PlanetLogi weekly progress summary (2026-W52)",
		TextBody:  "https://app.planetlogi.com/api/v1/parent/digest/unsubscribe?token=TOP_SECRET_TOKEN",
	})
	if devRes.Status != DigestStatusSkippedDevNoop {
		t.Fatalf("expected SKIPPED_DEV_NOOP in dev, got %s", devRes.Status)
	}
	logged := buf.String()
	if strings.Contains(logged, "TOP_SECRET_TOKEN") || strings.Contains(logged, "secret@example.com") {
		t.Fatalf("log stub leaked sensitive token or recipient: %s", logged)
	}

	prodSender := NewLogOnlyDigestSender("production", logger)
	prodRes := prodSender.Send(context.Background(), DigestDeliveryRequest{
		ParentID: "p1", WeekKey: "2026-W52", Channel: "email", Locale: "en",
		Subject: "Your PlanetLogi weekly progress summary (2026-W52)",
	})
	if prodRes.Status != DigestStatusFailed || prodRes.Error == nil {
		t.Fatalf("production stub must fail honestly rather than fake send: %+v", prodRes)
	}
}

func TestDigestOptOutIdempotencyAndUnsubscribe(t *testing.T) {
	svc := NewService(nil, nil, nil, false)
	spy := &spyDigestSender{}
	svc.SetDigestSender(spy)
	svc.SetDigestConfig("development", "https://app.planetlogi.com")
	ctx := context.Background()

	parent := auth.Principal{ID: "parent-1", Role: auth.RoleParent, PreferredLocale: "id", Timezone: "Asia/Jakarta"}
	// Sunday 2026-12-27 10:00 Asia/Jakarta (03:00 UTC)
	sunday10 := time.Date(2026, 12, 27, 3, 0, 0, 0, time.UTC)

	// Opted out by default -> nothing sent.
	rep, err := svc.RunWeeklyDigests(ctx, sunday10)
	if err != nil || rep.Sent != 0 || len(spy.reqs) != 0 {
		t.Fatalf("opted-out parent should not receive digest: rep=%+v err=%v", rep, err)
	}

	// Opt in for Sunday at 09:00 Asia/Jakarta.
	enabled := true
	dow := 0
	hour := 9
	if _, err := svc.UpdateDigestPreferences(ctx, parent, UpdateWeeklyDigestPreferencesInput{
		Enabled:   &enabled,
		Channel:   DigestChannelEmail,
		Locale:    "id",
		DayOfWeek: &dow,
		HourLocal: &hour,
	}); err != nil {
		t.Fatal(err)
	}

	// Before preferred hour (08:00 local = 01:00 UTC) -> skipped not due.
	sunday08 := time.Date(2026, 12, 27, 1, 0, 0, 0, time.UTC)
	rep, err = svc.RunWeeklyDigests(ctx, sunday08)
	if err != nil || rep.Sent != 0 || rep.SkippedNotDue != 1 {
		t.Fatalf("expected skipped not due before 09:00, got %+v err=%v", rep, err)
	}

	// At 10:00 local -> sent once.
	rep, err = svc.RunWeeklyDigests(ctx, sunday10)
	if err != nil || rep.Sent != 1 || len(spy.reqs) != 1 {
		t.Fatalf("expected 1 send at 10:00 local, got rep=%+v sent=%d err=%v", rep, len(spy.reqs), err)
	}

	// Retry in same week -> idempotent skip, no duplicate send.
	rep, err = svc.RunWeeklyDigests(ctx, sunday10.Add(time.Hour))
	if err != nil || rep.Sent != 0 || rep.SkippedAlreadySent != 1 || len(spy.reqs) != 1 {
		t.Fatalf("retry must not send duplicate: rep=%+v sent=%d err=%v", rep, len(spy.reqs), err)
	}

	// Extract token from the outbound message body and unsubscribe via 1-click flow.
	body := spy.reqs[0].TextBody
	idx := strings.Index(body, "token=")
	if idx < 0 {
		t.Fatalf("missing unsubscribe token in sent body: %s", body)
	}
	rawToken := strings.TrimSpace(strings.Split(body[idx+len("token="):], "\n")[0])

	if _, err := svc.UnsubscribeByToken(ctx, "bad-token-0000000000"); !errors.Is(err, ErrUnsubscribeTokenInvalid) {
		t.Fatalf("expected invalid token error, got %v", err)
	}
	res, err := svc.UnsubscribeByToken(ctx, rawToken)
	if err != nil || !res.OK || res.AlreadyUnsubscribed {
		t.Fatalf("expected first unsubscribe ok: res=%+v err=%v", res, err)
	}
	res2, err := svc.UnsubscribeByToken(ctx, rawToken)
	if err != nil || !res2.OK || !res2.AlreadyUnsubscribed {
		t.Fatalf("expected second unsubscribe idempotent: res=%+v err=%v", res2, err)
	}
	prefs, err := svc.GetDigestPreferences(ctx, parent)
	if err != nil || prefs.Enabled {
		t.Fatalf("expected digest disabled after unsubscribe: prefs=%+v err=%v", prefs, err)
	}
}

func TestSelfServeSchoolGradeAndLocks(t *testing.T) {
	cfg := config.Load()
	cfg.AppEnv = "development"
	cfg.OTPDevEcho = true
	authSvc := auth.NewService(cfg, nil, nil, nil)
	svc := NewService(nil, nil, authSvc, false)
	ctx := context.Background()

	parent := auth.Principal{ID: "demo-parent", Role: auth.RoleParent, DisplayName: "Budi"}
	child, err := svc.CreateChild(ctx, parent, CreateChildInput{
		FirstName: "Raka", LoginID: "raka2026", Password: "kidpassword", Grade: 2,
		ParentalConsentAccepted: true, PrivacyNoticeVersion: auth.PrivacyNoticeVersion,
	})
	if err != nil {
		t.Fatal(err)
	}

	school := "SD Harapan Bangsa"
	grade := 3
	updated, err := svc.UpdateChildSchoolGrade(ctx, parent, child.StudentID, UpdateChildSchoolGradeInput{
		SchoolName: &school,
		Grade:      &grade,
	})
	if err != nil {
		t.Fatal(err)
	}
	if updated.SelfReportedSchoolName != school || updated.Grade != 3 {
		t.Fatalf("unexpected updated child: %+v", updated)
	}

	// Enable OTP and verify OTP gate on school/grade update.
	on := true
	enrollOTP, err := authSvc.RequestParentOTP(ctx, parent)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.UpdateSettings(ctx, parent, UpdateSettingsInput{
		ChildID: child.StudentID, OTPEnabled: &on, OTPCode: enrollOTP,
	}); err != nil {
		t.Fatal(err)
	}
	grade4 := 4
	if _, err := svc.UpdateChildSchoolGrade(ctx, parent, child.StudentID, UpdateChildSchoolGradeInput{
		Grade: &grade4,
	}); !errors.Is(err, ErrOTPRequired) {
		t.Fatalf("expected ErrOTPRequired, got %v", err)
	}
	otp, err := authSvc.RequestParentOTP(ctx, parent)
	if err != nil {
		t.Fatal(err)
	}
	updated, err = svc.UpdateChildSchoolGrade(ctx, parent, child.StudentID, UpdateChildSchoolGradeInput{
		Grade: &grade4, OTPCode: otp,
	})
	if err != nil || updated.Grade != 4 {
		t.Fatalf("expected OTP-verified grade update: child=%+v err=%v", updated, err)
	}

	// School-managed lock rejects parent edits.
	svc.mu.Lock()
	svc.profiles[child.StudentID].Child.IsSchoolManaged = true
	svc.mu.Unlock()
	otp2, err := authSvc.RequestParentOTP(ctx, parent)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.UpdateChildSchoolGrade(ctx, parent, child.StudentID, UpdateChildSchoolGradeInput{
		SchoolName: &school, OTPCode: otp2,
	}); !errors.Is(err, ErrSchoolManaged) {
		t.Fatalf("expected ErrSchoolManaged, got %v", err)
	}
}

func TestHTTPDigestAndSchoolGradeEndpoints(t *testing.T) {
	fx := reqguardtest.New(t,
		auth.Principal{ID: "stu-1", Role: auth.RoleStudent},
		auth.Principal{ID: "demo-parent", Role: auth.RoleParent, DisplayName: "Budi"},
	)
	svc := NewService(nil, nil, fx.Service, false)
	_, api := humatest.New(t)
	NewHandler(svc, fx.Service).RegisterRoutes(nil, api)
	student, parent := fx.BearerHeader(t, "stu-1"), fx.BearerHeader(t, "demo-parent")

	// Digest preferences require parent role.
	if resp := api.Get("/api/v1/profile/digest-preferences", student); resp.Code != http.StatusForbidden {
		t.Fatalf("student digest prefs: expected 403, got %d", resp.Code)
	}
	if resp := api.Get("/api/v1/profile/digest-preferences", parent); resp.Code != http.StatusOK {
		t.Fatalf("parent digest prefs: expected 200, got %d %s", resp.Code, resp.Body.String())
	}
	if resp := api.Patch("/api/v1/profile/digest-preferences", parent, map[string]any{"enabled": true, "locale": "id", "channel": "email"}); resp.Code != http.StatusOK {
		t.Fatalf("update digest prefs: expected 200, got %d %s", resp.Code, resp.Body.String())
	}

	const token = "test-confirmation-token"
	svc.memDigestDeliveries["test"] = memDigestDelivery{parentID: "demo-parent", tokenHash: HashUnsubscribeToken(token)}
	const link = "/api/v1/parent/digest/unsubscribe?token=" + token
	page := api.Get(link)
	if page.Code != http.StatusOK || !strings.HasPrefix(page.Header().Get("Content-Type"), "text/html") || !strings.Contains(page.Body.String(), `<form method="POST">`) || !svc.memDigestPrefs["demo-parent"].Enabled {
		t.Fatalf("GET must only confirm: %d %s", page.Code, page.Body)
	}
	if resp := api.Post(link, "Content-Type: application/x-www-form-urlencoded", strings.NewReader("List-Unsubscribe=One-Click")); resp.Code != http.StatusOK || svc.memDigestPrefs["demo-parent"].Enabled {
		t.Fatalf("one-click POST failed: %d %s", resp.Code, resp.Body)
	}
	if resp := api.Post("/api/v1/parent/digest/unsubscribe", map[string]any{"token": token}); resp.Code != http.StatusOK || !strings.Contains(resp.Body.String(), `"alreadyUnsubscribed":true`) {
		t.Fatalf("JSON retry: %d %s", resp.Code, resp.Body)
	}

	// Unsubscribe endpoint is unauthenticated; bad token -> 400.
	if resp := api.Post("/api/v1/parent/digest/unsubscribe", map[string]any{"token": "invalid-short"}); resp.Code != http.StatusBadRequest {
		t.Fatalf("bad unsubscribe token: expected 400, got %d", resp.Code)
	}

	// School-grade endpoint rejects students with 403 and updates for parent.
	if resp := api.Patch("/api/v1/profile/children/demo-pilot1/school-grade", student, map[string]any{"grade": 3}); resp.Code != http.StatusForbidden {
		t.Fatalf("student school-grade: expected 403, got %d", resp.Code)
	}
	if resp := api.Patch("/api/v1/profile/children/demo-pilot1/school-grade", parent, map[string]any{"schoolName": "SD Bintang", "grade": 3}); resp.Code != http.StatusOK {
		t.Fatalf("parent school-grade: expected 200, got %d %s", resp.Code, resp.Body.String())
	}
}

func TestBuildWeeklyDigestWithDedicatedParentAndUnsubscribeOrigins(t *testing.T) {
	now := time.Date(2026, 12, 27, 10, 0, 0, 0, time.UTC)
	children := []WeeklyDigestChildSummary{
		{
			StudentID:        "stu-1",
			FirstName:        "Alya",
			Grade:            3,
			DailyOrbitDays:   5,
			QuestionsSolved:  40,
			AccuracyPct:      85,
			WeakestSkillCode: "frac-compare",
		},
	}

	payload := BuildWeeklyDigestWithOrigins(
		"par-1",
		"en",
		DigestChannelEmail,
		"2026-W52",
		"https://parent.planetlogi.yaskur.net/",
		"https://planetlogi.yaskur.net/",
		"raw-unsub-tok",
		children,
		now,
	)
	if !strings.Contains(payload.TextBody, "https://parent.planetlogi.yaskur.net/en/parent/assignments/new?skill=frac-compare") {
		t.Fatalf("expected dedicated parent origin deep link, got %s", payload.TextBody)
	}
	if payload.UnsubscribeURL != "https://planetlogi.yaskur.net/api/v1/parent/digest/unsubscribe?token=raw-unsub-tok" {
		t.Fatalf("expected explicit unsubscribe origin, got %s", payload.UnsubscribeURL)
	}

	// Fallback: when parentOrigin and unsubscribeOrigin are empty, default to webOrigin.
	svc := NewService(nil, nil, nil, false)
	svc.SetDigestConfig("development", "https://planetlogi.yaskur.net")
	svc.SetDigestParentOrigin("")
	svc.SetDigestUnsubscribeOrigin("")
	spy := &spyDigestSender{status: DigestStatusSent}
	svc.SetDigestSender(spy)
	enabled := true
	if _, err := svc.UpdateDigestPreferences(context.Background(), auth.Principal{ID: "par-fallback", Role: auth.RoleParent, PreferredLocale: "id", Timezone: "Asia/Jakarta"}, UpdateWeeklyDigestPreferencesInput{
		Enabled: &enabled,
		Locale:  "id",
	}); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.RunWeeklyDigests(context.Background(), time.Date(2026, 12, 27, 4, 0, 0, 0, time.UTC)); err != nil {
		t.Fatal(err)
	}
	if len(spy.reqs) != 1 || !strings.Contains(spy.reqs[0].TextBody, "https://planetlogi.yaskur.net/api/v1/parent/digest/unsubscribe?token=") {
		t.Fatalf("expected fallback unsubscribe URL on webOrigin, got %+v", spy.reqs)
	}

	// Explicit parent & unsubscribe origins override webOrigin in RunWeeklyDigests.
	svc.SetDigestParentOrigin("https://parent.planetlogi.yaskur.net")
	svc.SetDigestUnsubscribeOrigin("https://unsubscribe.planetlogi.yaskur.net")
	spy2 := &spyDigestSender{status: DigestStatusSent}
	svc.SetDigestSender(spy2)
	if _, err := svc.UpdateDigestPreferences(context.Background(), auth.Principal{ID: "par-override", Role: auth.RoleParent, PreferredLocale: "en", Timezone: "Asia/Jakarta"}, UpdateWeeklyDigestPreferencesInput{
		Enabled: &enabled,
		Locale:  "en",
	}); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.RunWeeklyDigests(context.Background(), time.Date(2026, 12, 27, 4, 0, 0, 0, time.UTC)); err != nil {
		t.Fatal(err)
	}
	if len(spy2.reqs) != 1 || !strings.Contains(spy2.reqs[0].TextBody, "https://unsubscribe.planetlogi.yaskur.net/api/v1/parent/digest/unsubscribe?token=") {
		t.Fatalf("expected explicit unsubscribe origin override, got %+v", spy2.reqs)
	}
}

func TestBuildWeeklyDigestPreservesChildIDPerChild(t *testing.T) {
	now := time.Date(2026, 12, 27, 2, 0, 0, 0, time.UTC)
	children := []WeeklyDigestChildSummary{
		{StudentID: "child-alya", FirstName: "Alya", Grade: 3, WeakestSkillCode: "frac-compare"},
		{StudentID: "child-bima", FirstName: "Bima", Grade: 5, WeakestSkillCode: "frac-compare"},
	}
	payload := BuildWeeklyDigestWithOrigins(
		"par-multi",
		"en",
		"email",
		"2026-W52",
		"https://parent.planetlogi.yaskur.net",
		"https://planetlogi.yaskur.net",
		"tok-multi",
		children,
		now,
	)
	if !strings.Contains(payload.TextBody, "https://parent.planetlogi.yaskur.net/en/parent/assignments/new?skill=frac-compare&childId=child-alya") {
		t.Fatalf("missing child-alya deep link: %s", payload.TextBody)
	}
	if !strings.Contains(payload.TextBody, "https://parent.planetlogi.yaskur.net/en/parent/assignments/new?skill=frac-compare&childId=child-bima") {
		t.Fatalf("missing child-bima deep link: %s", payload.TextBody)
	}
}
