package billing

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/redis/go-redis/v9"
	"golang.org/x/crypto/bcrypt"

	"github.com/dyaskur/planetlogi/apps/api/internal/config"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/auth"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/customization"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/social"
)

func TestPrivacyCrossStoreExportErasureAndIsolationPGRedis(t *testing.T) {
	pool, _ := newIsolatedMigratedPGPool(t, "privacy_pg")
	redisAddr := os.Getenv("TEST_REDIS_ADDR")
	if redisAddr == "" {
		t.Skip("TEST_REDIS_ADDR not set; skipping Redis session invalidation integration test")
	}
	ctx := context.Background()
	rdb := redis.NewClient(&redis.Options{Addr: redisAddr})
	t.Cleanup(func() { _ = rdb.Close() })
	if err := rdb.Ping(ctx).Err(); err != nil {
		t.Fatalf("redis ping %s: %v", redisAddr, err)
	}

	now := time.Date(2026, 12, 23, 14, 0, 0, 0, time.UTC)
	cfg := config.Config{
		AppEnv:           "development",
		JWTAccessSecret:  "privacy-test-access-secret",
		JWTRefreshSecret: "privacy-test-refresh-secret",
		JWTAccessTTL:     15 * time.Minute,
		JWTRefreshTTL:    14 * 24 * time.Hour,
		OTPDevEcho:       true,
	}
	authSvc := auth.NewService(cfg, auth.NewPGStore(pool), rdb, nil)
	svc := NewServiceWithPG(pool, rdb, true)
	svc.SetClockForTest(func() time.Time { return now })
	svc.SetAuthService(authSvc)
	svc.SetWebhookSecrets(map[string]string{ProviderMidtrans: "privacy-mid-secret"})

	pwHashBytes, err := bcrypt.GenerateFromPassword([]byte("SyntheticPass!9"), bcrypt.MinCost)
	if err != nil {
		t.Fatal(err)
	}
	pwHash := string(pwHashBytes)

	// Seed minimal catalog rows required by learning foreign keys.
	var mathID, skillID, qID, chapterID string
	if err := pool.QueryRow(ctx, `
		INSERT INTO subjects (code, translations, is_active) VALUES ('math', '{"en":"Math","id":"Matematika"}'::jsonb, TRUE) RETURNING id::text
	`).Scan(&mathID); err != nil {
		t.Fatal(err)
	}
	var curID, topicID, planetID string
	if err := pool.QueryRow(ctx, `INSERT INTO curricula (subject_id, code, translations) VALUES ($1::uuid, 'SYN_CUR', '{}'::jsonb) RETURNING id::text`, mathID).Scan(&curID); err != nil {
		t.Fatal(err)
	}
	if err := pool.QueryRow(ctx, `INSERT INTO topics (curriculum_id, grade, category, translations) VALUES ($1::uuid, 3, 'CORE', '{}'::jsonb) RETURNING id::text`, curID).Scan(&topicID); err != nil {
		t.Fatal(err)
	}
	if err := pool.QueryRow(ctx, `INSERT INTO skills (canonical_code, topic_id, difficulty, translations) VALUES ('SYN_SKILL', $1::uuid, 2, '{}'::jsonb) RETURNING id::text`, topicID).Scan(&skillID); err != nil {
		t.Fatal(err)
	}
	if err := pool.QueryRow(ctx, `INSERT INTO questions (code, subject_id, skill_id, kind, grade, difficulty, input_type, translations, grading_rule, status) VALUES ('SYN_Q1', $1::uuid, $2::uuid, 'STATIC', 3, 2, 'NUMBER', '{}'::jsonb, '{}'::jsonb, 'PUBLISHED') RETURNING id::text`, mathID, skillID).Scan(&qID); err != nil {
		t.Fatal(err)
	}
	if err := pool.QueryRow(ctx, `INSERT INTO story_planets (subject_id, grade, code, translations) VALUES ($1::uuid, 3, 'SYN_PLANET', '{}'::jsonb) RETURNING id::text`, mathID).Scan(&planetID); err != nil {
		t.Fatal(err)
	}
	if err := pool.QueryRow(ctx, `INSERT INTO story_chapters (planet_id, chapter_index, translations) VALUES ($1::uuid, 1, '{}'::jsonb) RETURNING id::text`, planetID).Scan(&chapterID); err != nil {
		t.Fatal(err)
	}
	var academyTopicID, lessonID, paperID string
	if err := pool.QueryRow(ctx, `INSERT INTO academy_topics (subject_id, grade, translations) VALUES ($1::uuid, 3, '{}'::jsonb) RETURNING id::text`, mathID).Scan(&academyTopicID); err != nil {
		t.Fatal(err)
	}
	if err := pool.QueryRow(ctx, `INSERT INTO academy_lessons (topic_id, age_band, translations) VALUES ($1::uuid, '6-9', '{}'::jsonb) RETURNING id::text`, academyTopicID).Scan(&lessonID); err != nil {
		t.Fatal(err)
	}
	if err := pool.QueryRow(ctx, `INSERT INTO astro_quiz_papers (subject_id, category, grade, code, question_ids, translations) VALUES ($1::uuid, 'ESSENTIAL', 3, 'SYN_PAPER', ARRAY[$2::uuid], '{}'::jsonb) RETURNING id::text`, mathID, qID).Scan(&paperID); err != nil {
		t.Fatal(err)
	}

	// Synthetic non-PII Family A (to be exported & erased) and Family B (must remain untouched).
	var parentA, parentB, childA1, childA2, childB1 string
	if err := pool.QueryRow(ctx, `
		INSERT INTO user_accounts (role, email, phone, display_name, password_hash, otp_enabled)
		VALUES ('PARENT', 'syn-parent-a@example.invalid', '+620000000001', 'Synthetic Parent A', $1, TRUE)
		RETURNING id::text
	`, pwHash).Scan(&parentA); err != nil {
		t.Fatal(err)
	}
	if err := pool.QueryRow(ctx, `
		INSERT INTO user_accounts (role, email, phone, display_name, password_hash, otp_enabled)
		VALUES ('PARENT', 'syn-parent-b@example.invalid', '+620000000002', 'Synthetic Parent B', $1, FALSE)
		RETURNING id::text
	`, pwHash).Scan(&parentB); err != nil {
		t.Fatal(err)
	}
	if err := pool.QueryRow(ctx, `
		INSERT INTO student_profiles (parent_account_id, login_id, password_hash, first_name, masked_display_name, grade, crew_code)
		VALUES ($1::uuid, 'syn_child_a1', $2, 'PilotAOne', 'Pilot A1', 3, '111222333')
		RETURNING id::text
	`, parentA, pwHash).Scan(&childA1); err != nil {
		t.Fatal(err)
	}
	if err := pool.QueryRow(ctx, `
		INSERT INTO student_profiles (parent_account_id, login_id, password_hash, first_name, masked_display_name, grade, crew_code)
		VALUES ($1::uuid, 'syn_child_a2', $2, 'PilotATwo', 'Pilot A2', 4, '111222334')
		RETURNING id::text
	`, parentA, pwHash).Scan(&childA2); err != nil {
		t.Fatal(err)
	}
	if err := pool.QueryRow(ctx, `
		INSERT INTO student_profiles (parent_account_id, login_id, password_hash, first_name, masked_display_name, grade, crew_code)
		VALUES ($1::uuid, 'syn_child_b1', $2, 'PilotBOne', 'Pilot B1', 3, '999888777')
		RETURNING id::text
	`, parentB, pwHash).Scan(&childB1); err != nil {
		t.Fatal(err)
	}

	// Populate learning, state, economy, billing, and audit stores for both families.
	seedFamilyData := func(parentID, childID, suffix string) {
		t.Helper()
		stmts := []struct {
			q    string
			args []any
		}{
			{`INSERT INTO question_attempts (student_id, subject_id, question_id, skill_id, mode, is_correct) VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, 'DAILY_ORBIT', TRUE)`, []any{childID, mathID, qID, skillID}},
			{`INSERT INTO student_skill_stats (student_id, skill_id, proficiency_pct, proficiency_tier) VALUES ($1::uuid, $2::uuid, 80, 'COMPETENT')`, []any{childID, skillID}},
			{`INSERT INTO daily_orbit_sessions (student_id, subject_id, local_date, tier, questions_json, correct_count, total_sp_earned) VALUES ($1::uuid, $2::uuid, '2026-12-23', 'ELEMENTARY', '[]'::jsonb, 8, 10)`, []any{childID, mathID}},
			{`INSERT INTO daily_orbit_prefs (student_id, grade, tier, total_sp) VALUES ($1::uuid, 3, 'ELEMENTARY', 40)`, []any{childID}},
			{`INSERT INTO student_streaks (student_id, subject_id, current_streak, longest_streak) VALUES ($1::uuid, $2::uuid, 5, 10)`, []any{childID, mathID}},
			{`INSERT INTO streak_calendar_days (student_id, subject_id, local_date, status) VALUES ($1::uuid, $2::uuid, '2026-12-23', 'COMPLETED')`, []any{childID, mathID}},
			{`INSERT INTO training_skill_stats (student_id, skill_code, proficiency_pct) VALUES ($1::uuid, 'SYN_SKILL', 75)`, []any{childID}},
			{`INSERT INTO training_practice_sessions (id, student_id, skill_code, grade, mode, seed) VALUES ($1, $2::uuid, 'SYN_SKILL', 3, 'PRACTICE', 42)`, []any{"tps-" + suffix, childID}},
			{`INSERT INTO training_attempt_receipts (student_id, attempt_id) VALUES ($1::uuid, $2)`, []any{childID, "att-" + suffix}},
			{`INSERT INTO academy_lesson_progress (student_id, lesson_id, completion_pct) VALUES ($1::uuid, $2::uuid, 60)`, []any{childID, lessonID}},
			{`INSERT INTO astro_quiz_attempts (student_id, paper_id, status, score) VALUES ($1::uuid, $2::uuid, 'SUBMITTED', 80)`, []any{childID, paperID}},
			{`INSERT INTO student_story_unlocks (student_id, chapter_id, last_page_read) VALUES ($1::uuid, $2::uuid, 3)`, []any{childID, chapterID}},
			{`INSERT INTO student_daily_badges (student_id, local_date, tier) VALUES ($1::uuid, '2026-12-23', 2)`, []any{childID}},
			{`INSERT INTO super_nova_attempts (student_id, subject_id, mode, score, week_key) VALUES ($1::uuid, $2::uuid, 'SUPER_SIGHT', 120, '2026-W52')`, []any{childID, mathID}},
			{`INSERT INTO brain_galaxy_sessions (student_id, subject_id, zone, game_code, local_date, seconds_played) VALUES ($1::uuid, $2::uuid, 'memory', 'orbit-pairs', '2026-12-23', 120)`, []any{childID, mathID}},
			{`INSERT INTO question_feedback (student_id, question_id, locale, category, message) VALUES ($1::uuid, $2::uuid, 'en', 'CLARITY', 'synthetic note')`, []any{childID, qID}},
			{`INSERT INTO phase2_state (student_id, module, payload) VALUES ($1::uuid, 'academy', '{"completed":true}'::jsonb)`, []any{childID}},
			{`INSERT INTO student_wallets (student_id, total_sp, astro_coins, pilot_xp, pilot_level) VALUES ($1::uuid, 50, 25, 100, 2)`, []any{childID}},
			{`INSERT INTO currency_transactions (student_id, subject_id, currency, delta, balance_after, source_type, source_id, idempotency_key) VALUES ($1::uuid, $2::uuid, 'SP', 10, 50, 'DAILY_ORBIT', $3, $4)`, []any{childID, mathID, "src-" + suffix, "idem-" + suffix}},
			{`INSERT INTO subscriptions (owner_type, owner_id, plan_code, status, current_period_start, current_period_end) VALUES ('FAMILY', $1::uuid, 'GALAXY_PREMIUM_ANNUAL', 'ACTIVE', NOW(), NOW() + INTERVAL '1 year')`, []any{parentID}},
			{`INSERT INTO audit_logs (actor_id, actor_role, action, entity_type, entity_id, diff_json) VALUES ($1::uuid, 'PARENT', 'SETTINGS_UPDATE', 'STUDENT', $2, '{"note":"synthetic-secret"}'::jsonb)`, []any{parentID, childID}},
		}
		for _, st := range stmts {
			if _, err := pool.Exec(ctx, st.q, st.args...); err != nil {
				t.Fatalf("seed %s failed: %v", st.q, err)
			}
		}
		var assignmentID, crewID string
		if err := pool.QueryRow(ctx, `INSERT INTO assignments (subject_id, assigned_by_role, assigned_by_id, title, academic_year) VALUES ($1::uuid, 'PARENT', $2::uuid, $3, 2026) RETURNING id::text`, mathID, parentID, "HW-"+suffix).Scan(&assignmentID); err != nil {
			t.Fatalf("seed assignment failed: %v", err)
		}
		if _, err := pool.Exec(ctx, `INSERT INTO student_assignments (assignment_id, student_id) VALUES ($1::uuid, $2::uuid)`, assignmentID, childID); err != nil {
			t.Fatalf("seed student_assignment failed: %v", err)
		}
		if err := pool.QueryRow(ctx, `INSERT INTO star_crews (name, created_by_student_id) VALUES ($1, $2::uuid) RETURNING id::text`, "Crew-"+suffix, childID).Scan(&crewID); err != nil {
			t.Fatalf("seed crew failed: %v", err)
		}
		if _, err := pool.Exec(ctx, `INSERT INTO star_crew_members (crew_id, student_id) VALUES ($1::uuid, $2::uuid)`, crewID, childID); err != nil {
			t.Fatalf("seed crew member failed: %v", err)
		}
		if _, err := pool.Exec(ctx, `INSERT INTO star_duels (subject_id, challenger_id, opponent_id, match_type, grade, local_date) VALUES ($1::uuid, $2::uuid, $2::uuid, 'RANDOM', 3, '2026-12-23')`, mathID, childID); err != nil {
			t.Fatalf("seed duel failed: %v", err)
		}
		if _, err := pool.Exec(ctx, `INSERT INTO practice_mistakes (student_id, source, instance, template_code, generator_version, seed, grade, topic, skill_code) VALUES ($1::uuid, 'training', $2, 'g1_add_within_20', 1, 42, 1, 'number-sense', 'num-add-within-20')`, childID, "priv-"+suffix); err != nil {
			t.Fatalf("seed practice_mistakes failed: %v", err)
		}
	}
	seedFamilyData(parentA, childA1, "a1")
	seedFamilyData(parentB, childB1, "b1")

	// Cross-family shared_state docs (crew, showcase, school_portal).
	crewPayload, _ := json.Marshal(map[string]any{
		"code": "123456789",
		"name": "Synthetic Crew",
		"members": []map[string]any{
			{"studentId": childA1, "maskedName": "Pilot A1", "grade": 3},
			{"studentId": childB1, "maskedName": "Pilot B1", "grade": 3},
		},
	})
	if _, err := pool.Exec(ctx, `INSERT INTO shared_state (scope, key, payload) VALUES ('crew', 'code:123456789', $1::jsonb)`, crewPayload); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `INSERT INTO shared_state (scope, key, payload) VALUES ('crew', $1, '{"code":"123456789"}'::jsonb)`, "member:"+childA1); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `INSERT INTO shared_state (scope, key, payload) VALUES ('crew', $1, '{"code":"123456789"}'::jsonb)`, "member:"+childB1); err != nil {
		t.Fatal(err)
	}
	// Real persisted showcase entries created through the production SaveBuddy path.
	customSvc := customization.NewServiceWithPG(pool, nil)
	for _, entry := range []struct {
		studentID string
		name      string
		masked    string
	}{
		{childA1, "PilotAOne", "Pilot A1"},
		{childB1, "PilotBOne", "Pilot B1"},
	} {
		if _, err := customSvc.SaveBuddy(ctx, entry.studentID, entry.name, customization.AstroBuddyConfig{
			Adjective: "Cosmic", BodyShape: "star", ColorHex: "#22D3EE",
			HornsStyle: "halo", EyesStyle: "starry", MouthStyle: "smile",
		}); err != nil {
			t.Fatalf("SaveBuddy for showcase linkage: %v", err)
		}
	}
	var showcaseRaw []byte
	if err := pool.QueryRow(ctx, `SELECT payload FROM shared_state WHERE scope='showcase' AND key='entries'`).Scan(&showcaseRaw); err != nil {
		t.Fatalf("read persisted showcase: %v", err)
	}
	var persistedShowcase []map[string]any
	if err := json.Unmarshal(showcaseRaw, &persistedShowcase); err != nil {
		t.Fatalf("decode persisted showcase: %v", err)
	}
	foundA, foundB := false, false
	for _, entry := range persistedShowcase {
		if sid, _ := entry["studentId"].(string); sid == childA1 {
			foundA = true
		} else if sid == childB1 {
			foundB = true
		}
	}
	if !foundA || !foundB {
		t.Fatalf("persisted showcase lacks durable studentId linkage: A=%t B=%t raw=%s", foundA, foundB, showcaseRaw)
	}

	schoolPayload, _ := json.Marshal(map[string]any{
		"classes": map[string]any{
			"cls-1": map[string]any{
				"id": "cls-1",
				"students": []map[string]any{
					{"studentId": childA1, "username": "syn_child_a1", "tempPassword": "must-never-export", "maskedName": "Pilot A1"},
					{"studentId": childB1, "username": "syn_child_b1", "maskedName": "Pilot B1"},
				},
			},
		},
	})
	if _, err := pool.Exec(ctx, `INSERT INTO shared_state (scope, key, payload) VALUES ('school_portal', 'state_v1', $1::jsonb)`, schoolPayload); err != nil {
		t.Fatal(err)
	}

	// Billing records for Family A: 1 paid checkout (+ invoice + webhook), 1 unpaid checkout.
	paidChk, err := svc.CreateCheckoutCtx(ctx, parentA, "PARENT", PlanGalaxyPremiumAnnual, "IDR", "QRIS")
	if err != nil {
		t.Fatal(err)
	}
	if _, _, err := svc.VerifyAndHandleWebhook(ctx, signedInput("midtrans", "privacy-mid-secret", now.Unix(), WebhookEvent{
		EventID:       "evt-priv-a-paid",
		CheckoutID:    paidChk.CheckoutID,
		AccountID:     parentA,
		PlanCode:      PlanGalaxyPremiumAnnual,
		Currency:      "IDR",
		AmountMinor:   790000,
		PaymentMethod: "QRIS",
		EventType:     EventPaymentSucceeded,
		ExternalRef:   "ext-secret-ref-a",
	})); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.CreateCheckoutCtx(ctx, parentA, "PARENT", PlanGalaxyPremiumAnnual, "IDR", "VIRTUAL_ACCOUNT"); err != nil {
		t.Fatal(err)
	}

	// Real Redis sessions, login attempt keys, and OTP keys for Family A and Family B.
	parentAPrincipal, pairA, err := authSvc.Login(ctx, "syn-parent-a@example.invalid", "SyntheticPass!9")
	if err != nil {
		t.Fatal(err)
	}
	_, pairChildA, err := authSvc.Login(ctx, "syn_child_a1", "SyntheticPass!9")
	if err != nil {
		t.Fatal(err)
	}
	parentBPrincipal, pairB, err := authSvc.Login(ctx, "syn-parent-b@example.invalid", "SyntheticPass!9")
	if err != nil {
		t.Fatal(err)
	}
	// Seed login attempt throttle and OTP keys for Family A.
	_ = rdb.Set(ctx, "auth:login_attempts:syn-parent-a@example.invalid", "2", 15*time.Minute).Err()
	_ = rdb.Set(ctx, "auth:login_attempts:syn_child_a1", "3", 15*time.Minute).Err()
	_ = rdb.Set(ctx, "auth:login_attempts:+620000000001", "1", 15*time.Minute).Err()
	_ = rdb.Set(ctx, "otp:code:"+parentA, "123456", time.Minute).Err()
	_ = rdb.Set(ctx, "otp:attempts:"+parentA, "1", time.Minute).Err()
	t.Cleanup(func() {
		_, _ = authSvc.RevokeSession(context.Background(), pairB.RefreshToken, pairB.AccessToken, ""), error(nil)
		_ = rdb.Del(context.Background(),
			"auth:login_attempts:syn-parent-a@example.invalid",
			"auth:login_attempts:syn_child_a1",
			"auth:login_attempts:+620000000001",
			"otp:code:"+parentA,
			"otp:attempts:"+parentA,
		).Err()
	})

	// 1. Authorization checks.
	if _, err := svc.ExportPrivacyDataCtx(ctx, auth.Principal{ID: childA1, Role: auth.RoleStudent}, PrivacyExportRequest{TargetAccountID: parentA}); !errors.Is(err, ErrParentGateRequired) {
		t.Fatalf("expected student export blocked, got %v", err)
	}
	if _, err := svc.ExportPrivacyDataCtx(ctx, auth.Principal{ID: parentB, Role: auth.RoleTeacher}, PrivacyExportRequest{TargetAccountID: parentB}); !errors.Is(err, ErrParentGateRequired) {
		t.Fatalf("expected teacher export blocked, got %v", err)
	}
	if _, err := svc.ExportPrivacyDataCtx(ctx, *parentBPrincipal, PrivacyExportRequest{TargetAccountID: parentA}); !errors.Is(err, ErrUnauthorizedPrivacyAction) {
		t.Fatalf("expected cross-parent export blocked, got %v", err)
	}
	if _, err := svc.EraseAccountDataCtx(ctx, *parentBPrincipal, ErasureRequest{TargetAccountID: parentA}); !errors.Is(err, ErrUnauthorizedPrivacyAction) {
		t.Fatalf("expected cross-parent erasure blocked, got %v", err)
	}

	// OTP-disabled parent can export without an OTP code.
	if _, err := svc.ExportPrivacyDataCtx(ctx, *parentBPrincipal, PrivacyExportRequest{}); err != nil {
		t.Fatalf("otp-disabled parent export failed: %v", err)
	}

	// OTP-enabled parent must supply a valid OTP for export as well as erasure.
	if _, err := svc.ExportPrivacyDataCtx(ctx, *parentAPrincipal, PrivacyExportRequest{}); !errors.Is(err, ErrOTPRequired) {
		t.Fatalf("expected ErrOTPRequired for export without OTP, got %v", err)
	}
	if _, err := svc.ExportPrivacyDataCtx(ctx, *parentAPrincipal, PrivacyExportRequest{OTPCode: "000000"}); !errors.Is(err, ErrOTPRequired) {
		t.Fatalf("expected ErrOTPRequired for export with wrong OTP, got %v", err)
	}
	exportOTP, err := authSvc.RequestParentOTP(ctx, *parentAPrincipal)
	if err != nil {
		t.Fatalf("RequestParentOTP for export: %v", err)
	}

	if _, err := pool.Exec(ctx, `INSERT INTO weekly_digest_deliveries
		(parent_id, week_key, channel, locale, status, unsubscribe_token_hash, summary_json)
		VALUES ($1, '2026-W51','email','id','SENT','must-never-export','[{"firstName":"synthetic-secret"}]'),
		       ($2, '2026-W51','email','id','SENT','other-family','{}')`, parentA, parentB); err != nil {
		t.Fatal(err)
	}
	// 2. Export completeness, no password_hash, no Family B leakage.
	bundle, err := svc.ExportPrivacyDataCtx(ctx, *parentAPrincipal, PrivacyExportRequest{OTPCode: exportOTP})
	if err != nil {
		t.Fatalf("ExportPrivacyDataCtx: %v", err)
	}
	if bundle.StoreCounts["weekly_digest_deliveries"] != 1 || bundle.Account["weekly_digest_deliveries"] == nil || bundle.AccountID != parentA || len(bundle.Children) != 2 || bundle.InvoiceCount != 1 || bundle.StoreCounts["phase2_state"] != 2 || bundle.StoreCounts["currency_transactions"] != 1 || bundle.StoreCounts["shared_state"] != 4 {
		t.Fatalf("unexpected export bundle counts: %+v", bundle.StoreCounts)
	}
	for learningKey, countKey := range map[string]string{
		"question_attempts":          "question_attempts",
		"student_skill_stats":        "student_skill_stats",
		"daily_orbit_sessions":       "daily_orbit_sessions",
		"daily_orbit_prefs":          "daily_orbit_prefs",
		"student_streaks":            "student_streaks",
		"streak_calendar_days":       "streak_calendar_days",
		"training_skill_stats":       "training_skill_stats",
		"training_practice_sessions": "training_practice_sessions",
		"training_attempt_receipts":  "training_attempt_receipts",
		"practice_mistakes":          "practice_mistakes",
		"academy_lesson_progress":    "academy_lesson_progress",
		"astro_quiz_attempts":        "astro_quiz_attempts",
		"student_assignments":        "student_assignments",
		"student_story_unlocks":      "student_story_unlocks",
		"student_daily_badges":       "student_daily_badges",
		"star_crew_members":          "star_crew_members",
		"star_crews":                 "star_crews",
		"star_duels":                 "star_duels",
		"super_nova_attempts":        "super_nova_attempts",
		"brain_galaxy_sessions":      "brain_galaxy_sessions",
		"question_feedback":          "question_feedback",
		"parent_assignments":         "assignments",
	} {
		if _, ok := bundle.LearningRecords[learningKey]; !ok {
			t.Fatalf("export missing learning table %q", learningKey)
		}
		if bundle.StoreCounts[countKey] != 1 {
			t.Fatalf("export count mismatch for %q (%q): %d", learningKey, countKey, bundle.StoreCounts[countKey])
		}
	}
	for _, key := range []string{"subscriptions", "billing_subscription", "billing_checkout_transactions", "billing_invoices", "billing_webhook_events"} {
		if _, ok := bundle.Billing[key]; !ok {
			t.Fatalf("export missing billing section %q", key)
		}
	}
	if bundle.StoreCounts["billing_checkout_transactions"] != 2 || bundle.StoreCounts["billing_invoices"] != 1 || bundle.StoreCounts["billing_webhook_events"] != 1 || bundle.StoreCounts["subscriptions"] != 1 || bundle.StoreCounts["billing_subscriptions"] != 1 {
		t.Fatalf("unexpected billing export counts: %+v", bundle.StoreCounts)
	}
	bundleJSON, err := json.Marshal(bundle)
	if err != nil {
		t.Fatal(err)
	}
	for _, forbidden := range []string{"password_hash", "tempPassword", "must-never-export", "synthetic-secret", "\"compliance\"", pwHash, parentB, childB1, "syn-parent-b@example.invalid"} {
		if strings.Contains(string(bundleJSON), forbidden) {
			t.Fatalf("export leaked forbidden string %q", forbidden)
		}
	}

	if _, err := svc.GetPrivacyJob(ctx, *parentBPrincipal, bundle.JobID); !errors.Is(err, ErrPrivacyJobNotFound) {
		t.Fatalf("foreign receipt: %v", err)
	}
	pendingOTP, err := authSvc.RequestParentOTP(ctx, *parentAPrincipal)
	if err != nil {
		t.Fatal(err)
	}
	pending, err := svc.EnqueuePrivacyExport(ctx, *parentAPrincipal, PrivacyExportRequest{OTPCode: pendingOTP})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.ProcessPrivacyErasureJob(ctx, pending.ID, parentA); !errors.Is(err, ErrPrivacyJobNotFound) {
		t.Fatalf("wrong job type: %v", err)
	}
	if _, err := svc.ProcessPrivacyExportJob(ctx, pending.ID, parentB); !errors.Is(err, ErrPrivacyJobNotFound) {
		t.Fatalf("foreign account: %v", err)
	}
	if _, err := svc.ProcessPrivacyExportJob(ctx, pending.ID, parentA); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.ProcessPrivacyExportJob(ctx, pending.ID, parentA); !errors.Is(err, ErrPrivacyJobNotFound) {
		t.Fatalf("repeat: %v", err)
	}
	noCache := NewServiceWithPG(pool, nil, false)
	noCache.SetClockForTest(func() time.Time { return now })
	if _, err := noCache.EraseAccountDataCtx(ctx, *parentBPrincipal, ErasureRequest{}); !errors.Is(err, ErrCacheInvalidationFailed) {
		t.Fatalf("missing cache: %v", err)
	}
	// The inline executor uses the same retry transition as the worker: the
	// transient cache failure releases the lease and reschedules the durable job.
	var rescheduledStatus string
	var rescheduledOwner *string
	var rescheduledAttempts int
	if err := pool.QueryRow(ctx, `
		SELECT j.status, q.lease_owner, q.attempts
		FROM privacy_jobs j JOIN privacy_job_queue q ON q.job_id = j.id
		WHERE j.account_id_hash = $1 AND j.job_type = $2
	`, hashAccountID(parentB), PrivacyJobErasure).Scan(&rescheduledStatus, &rescheduledOwner, &rescheduledAttempts); err != nil {
		t.Fatalf("read rescheduled missing-cache job: %v", err)
	}
	if rescheduledStatus != PrivacyJobRunning || rescheduledOwner != nil || rescheduledAttempts != 1 {
		t.Fatalf("expected rescheduled RUNNING job, got status=%q owner=%v attempts=%d", rescheduledStatus, rescheduledOwner, rescheduledAttempts)
	}
	// Exhaust remaining worker attempts while Redis is still unavailable.
	for attempt := 2; attempt <= PrivacyJobMaxAttempts; attempt++ {
		attemptNow := now.Add(time.Duration(attempt) * time.Hour)
		noCache.SetClockForTest(func() time.Time { return attemptNow })
		claim, err := noCache.ClaimNextPrivacyJob(ctx, fmt.Sprintf("no-cache-exhaust-%d", attempt), PrivacyJobLeaseDuration)
		if err != nil {
			t.Fatalf("claim no-cache attempt %d: %v", attempt, err)
		}
		if claim.Attempts != attempt {
			t.Fatalf("no-cache attempt = %d; want %d", claim.Attempts, attempt)
		}
		if err := noCache.ProcessClaimedPrivacyJob(ctx, claim); !errors.Is(err, ErrCacheInvalidationFailed) {
			t.Fatalf("process no-cache attempt %d err=%v; want ErrCacheInvalidationFailed", attempt, err)
		}
	}
	var parentBAfterFailed int
	if err := pool.QueryRow(ctx, `SELECT COUNT(*) FROM user_accounts WHERE id = $1::uuid`, parentB).Scan(&parentBAfterFailed); err != nil || parentBAfterFailed != 1 {
		t.Fatalf("failed cache precheck changed Family B account: count=%d err=%v", parentBAfterFailed, err)
	}
	var failedJobs int
	if err := pool.QueryRow(ctx, `SELECT COUNT(*) FROM privacy_jobs WHERE status = 'FAILED'`).Scan(&failedJobs); err != nil || failedJobs != 1 {
		t.Fatalf("expected one failed privacy job from missing cache check, got %d err=%v", failedJobs, err)
	}
	// 3. OTP required when otp_enabled=true on parent account.
	if _, err := svc.EraseAccountDataCtx(ctx, *parentAPrincipal, ErasureRequest{}); !errors.Is(err, ErrOTPRequired) {
		t.Fatalf("expected ErrOTPRequired without OTP code, got %v", err)
	}
	if _, err := svc.EraseAccountDataCtx(ctx, *parentAPrincipal, ErasureRequest{OTPCode: "000000"}); !errors.Is(err, ErrOTPRequired) {
		t.Fatalf("expected ErrOTPRequired for wrong OTP code, got %v", err)
	}
	var parentAStillPresent int
	if err := pool.QueryRow(ctx, `SELECT COUNT(*) FROM user_accounts WHERE id = $1::uuid`, parentA).Scan(&parentAStillPresent); err != nil || parentAStillPresent != 1 {
		t.Fatalf("failed OTP attempts changed Family A account: count=%d err=%v", parentAStillPresent, err)
	}
	otpCode, err := authSvc.RequestParentOTP(ctx, *parentAPrincipal)
	if err != nil {
		t.Fatalf("RequestParentOTP: %v", err)
	}

	// 4. Async erasure job completes cleanly and persists across restart.
	job, err := svc.StartAsyncPrivacyErasure(ctx, *parentAPrincipal, ErasureRequest{
		OTPCode: otpCode,
	})
	if err != nil {
		t.Fatalf("StartAsyncPrivacyErasure: %v", err)
	}
	if job.JobType != PrivacyJobErasure || job.ID == "" {
		t.Fatalf("unexpected erasure job: %+v", job)
	}
	svc.WaitAsyncJobs()

	restartedSvc := NewServiceWithPG(pool, rdb, true)
	completedJob, err := restartedSvc.GetPrivacyJob(ctx, *parentAPrincipal, job.ID)
	if err != nil || completedJob.Status != PrivacyJobCompleted {
		t.Fatalf("expected completed durable privacy job after restart, err=%v job=%+v", err, completedJob)
	}
	if len(completedJob.StoreProofs) < 9 {
		t.Fatalf("expected proofs for all 9 stores, got %d: %+v", len(completedJob.StoreProofs), completedJob.StoreProofs)
	}
	var erasedDeliveries int64
	for _, p := range completedJob.StoreProofs {
		if p.Store == "weekly_digest_deliveries" {
			erasedDeliveries = p.DeletedCount
		}
		if !p.Verified || p.RemainingPIICount != 0 {
			t.Fatalf("store proof failed verification: %+v", p)
		}
	}
	if erasedDeliveries != 1 {
		t.Fatalf("erased deliveries = %d", erasedDeliveries)
	}
	if childrenErased, ok := completedJob.Summary["childrenErased"].(float64); !ok || int(childrenErased) != 2 {
		t.Fatalf("expected childrenErased=2 in durable summary, got %+v", completedJob.Summary)
	}
	if exportJob, err := restartedSvc.GetPrivacyJob(ctx, *parentAPrincipal, bundle.JobID); err != nil || exportJob.Status != PrivacyJobCompleted {
		t.Fatalf("expected durable completed export job after restart, err=%v job=%+v", err, exportJob)
	}
	var rawJobs []string
	rows, err := pool.Query(ctx, `SELECT account_id_hash || ' ' || requested_by_role || ' ' || status || ' ' || retention_policy::text || ' ' || store_proofs::text || ' ' || summary::text || ' ' || COALESCE(error_message,'') FROM privacy_jobs`)
	if err != nil {
		t.Fatal(err)
	}
	for rows.Next() {
		var row string
		if err := rows.Scan(&row); err != nil {
			rows.Close()
			t.Fatal(err)
		}
		rawJobs = append(rawJobs, row)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		t.Fatal(err)
	}
	allJobs := strings.Join(rawJobs, "\n")
	for _, forbidden := range []string{parentA, childA1, childA2, parentB, "syn-parent-a@example.invalid", "+620000000001", "PilotAOne", pwHash} {
		if strings.Contains(allJobs, forbidden) {
			t.Fatalf("privacy_jobs leaked raw identifier %q", forbidden)
		}
	}

	// 5. Verify DB state: Family A purged, fiscal/audit anonymized, replay protection kept, Family B intact.
	var countA, countB int
	_ = pool.QueryRow(ctx, `SELECT COUNT(*) FROM user_accounts WHERE id = $1::uuid`, parentA).Scan(&countA)
	_ = pool.QueryRow(ctx, `SELECT COUNT(*) FROM user_accounts WHERE id = $1::uuid`, parentB).Scan(&countB)
	if countA != 0 || countB != 1 {
		t.Fatalf("user_accounts mismatch: parentA=%d parentB=%d", countA, countB)
	}
	var chkUnpaid, chkPaidAnon, invAnon, whPreserved, auditRedacted int
	_ = pool.QueryRow(ctx, `SELECT COUNT(*) FROM billing_checkout_transactions WHERE status <> 'PAID'`).Scan(&chkUnpaid)
	_ = pool.QueryRow(ctx, `SELECT COUNT(*) FROM billing_checkout_transactions WHERE status = 'PAID' AND anonymized_at IS NOT NULL AND retention_until IS NOT NULL AND sandbox_url = '' AND external_ref IS NULL AND account_id LIKE 'ERASED:%'`).Scan(&chkPaidAnon)
	_ = pool.QueryRow(ctx, `SELECT COUNT(*) FROM billing_invoices WHERE anonymized_at IS NOT NULL AND retention_until IS NOT NULL AND account_id LIKE 'ERASED:%'`).Scan(&invAnon)
	_ = pool.QueryRow(ctx, `SELECT COUNT(*) FROM billing_webhook_events WHERE provider = 'MIDTRANS' AND event_id = 'evt-priv-a-paid' AND account_id LIKE 'ERASED:%' AND anonymized_at IS NOT NULL AND retention_until IS NOT NULL`).Scan(&whPreserved)
	_ = pool.QueryRow(ctx, `SELECT COUNT(*) FROM audit_logs WHERE actor_id = '00000000-0000-0000-0000-000000000000'::uuid AND entity_id LIKE 'ERASED:%' AND diff_json->>'redacted' = 'true' AND anonymized_at IS NOT NULL AND retention_until = created_at + INTERVAL '1 year'`).Scan(&auditRedacted)
	var auditBPreserved, childBPreserved, attemptsBPreserved int
	_ = pool.QueryRow(ctx, `SELECT COUNT(*) FROM audit_logs WHERE actor_id = $1::uuid AND entity_id = $2 AND diff_json->>'note' = 'synthetic-secret'`, parentB, childB1).Scan(&auditBPreserved)
	_ = pool.QueryRow(ctx, `SELECT COUNT(*) FROM student_profiles WHERE id = $1::uuid AND parent_account_id = $2::uuid`, childB1, parentB).Scan(&childBPreserved)
	_ = pool.QueryRow(ctx, `SELECT COUNT(*) FROM question_attempts WHERE student_id = $1::uuid`, childB1).Scan(&attemptsBPreserved)
	if chkUnpaid != 0 || chkPaidAnon != 1 || invAnon != 1 || whPreserved != 1 || auditRedacted != 1 || auditBPreserved != 1 || childBPreserved != 1 || attemptsBPreserved != 1 {
		t.Fatalf("retention/anonymization mismatch: unpaid=%d paidAnon=%d invAnon=%d whPreserved=%d auditRedacted=%d auditB=%d childB=%d attemptsB=%d",
			chkUnpaid, chkPaidAnon, invAnon, whPreserved, auditRedacted, auditBPreserved, childBPreserved, attemptsBPreserved)
	}

	// Verify shared_state preserved Family B and removed Family A.
	var crewRaw, showcaseRawAfter, schoolRaw []byte
	_ = pool.QueryRow(ctx, `SELECT payload FROM shared_state WHERE scope='crew' AND key='code:123456789'`).Scan(&crewRaw)
	_ = pool.QueryRow(ctx, `SELECT payload FROM shared_state WHERE scope='showcase' AND key='entries'`).Scan(&showcaseRawAfter)
	_ = pool.QueryRow(ctx, `SELECT payload FROM shared_state WHERE scope='school_portal' AND key='state_v1'`).Scan(&schoolRaw)
	for label, raw := range map[string][]byte{"crew": crewRaw, "showcase": showcaseRawAfter, "school_portal": schoolRaw} {
		s := string(raw)
		if strings.Contains(s, childA1) || strings.Contains(s, "syn_child_a1") {
			t.Fatalf("shared_state %s still contains erased child A1: %s", label, s)
		}
		if !strings.Contains(s, childB1) {
			t.Fatalf("shared_state %s lost Family B child B1: %s", label, s)
		}
	}
	var queueRemaining int
	if err := pool.QueryRow(ctx, `SELECT COUNT(*) FROM privacy_job_queue`).Scan(&queueRemaining); err != nil || queueRemaining != 0 {
		t.Fatalf("expected privacy job queue cleaned after terminal jobs, remaining=%d err=%v", queueRemaining, err)
	}

	// 6. Verify Redis invalidation: old Family A tokens rejected; Family B session still valid!
	if _, err := authSvc.ResolvePrincipal(ctx, pairA.AccessToken); err == nil {
		t.Fatalf("expected erased parent A access token to be revoked")
	}
	if _, _, err := authSvc.Refresh(ctx, pairA.RefreshToken); err == nil {
		t.Fatalf("expected erased parent A refresh token to be rejected")
	}
	if _, err := authSvc.ResolvePrincipal(ctx, pairChildA.AccessToken); err == nil {
		t.Fatalf("expected erased child A1 access token to be revoked")
	}
	if _, _, err := authSvc.Refresh(ctx, pairChildA.RefreshToken); err == nil {
		t.Fatalf("expected erased child A1 refresh token to be rejected")
	}
	if n, _ := rdb.Exists(ctx,
		"otp:code:"+parentA,
		"otp:attempts:"+parentA,
		"auth:login_attempts:syn-parent-a@example.invalid",
		"auth:login_attempts:syn_child_a1",
		"auth:login_attempts:+620000000001",
	).Result(); n != 0 {
		t.Fatalf("expected OTP, attempt, and login throttle keys deleted for erased family A, remaining=%d", n)
	}
	if pB, err := authSvc.ResolvePrincipal(ctx, pairB.AccessToken); err != nil || pB.ID != parentB {
		t.Fatalf("expected Family B session to stay valid, err=%v p=%+v", err, pB)
	}
}

func TestPrivacyEraseConcurrentSaveBuddyCannotResurrectShowcasePG(t *testing.T) {
	pool, _ := newIsolatedMigratedPGPool(t, "privacy_showcase_race")
	ctx := context.Background()
	parent := seedWorkerParent(t, pool, "privacy-showcase-race")
	var child string
	if err := pool.QueryRow(ctx, `
		INSERT INTO student_profiles (parent_account_id, login_id, password_hash, first_name, masked_display_name, grade, crew_code)
		VALUES ($1::uuid, 'race_child', 'synthetic-hash', 'NadiaRaw', 'Pilot R.', 3, '555666777')
		RETURNING id::text
	`, parent).Scan(&child); err != nil {
		t.Fatalf("seed child: %v", err)
	}
	custom := customization.NewServiceWithPG(pool, nil)
	cfg := customization.AstroBuddyConfig{Adjective: "Cosmic", BodyShape: "star", ColorHex: "#22D3EE"}
	if _, err := custom.SaveBuddy(ctx, child, "NadiaRaw", cfg); err != nil {
		t.Fatalf("initial SaveBuddy: %v", err)
	}
	var initialRaw []byte
	if err := pool.QueryRow(ctx, `SELECT payload FROM shared_state WHERE scope = 'showcase' AND key = 'entries'`).Scan(&initialRaw); err != nil {
		t.Fatalf("read initial showcase: %v", err)
	}
	if !strings.Contains(string(initialRaw), child) || strings.Contains(string(initialRaw), "NadiaRaw") {
		t.Fatalf("unexpected initial showcase linkage: %s", initialRaw)
	}

	// Hold the child profile row and shared_state exactly like an in-flight
	// erasure transaction before committing, while SaveBuddy starts concurrently.
	tx, err := pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	if _, err := tx.Exec(ctx, `SELECT 1 FROM student_profiles WHERE id = $1::uuid FOR UPDATE`, child); err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(ctx, `DELETE FROM phase2_state WHERE student_id = $1::uuid`, child); err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(ctx, `UPDATE shared_state SET payload = '[]'::jsonb, updated_at = NOW() WHERE scope = 'showcase' AND key = 'entries'`); err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(ctx, `DELETE FROM student_profiles WHERE id = $1::uuid`, child); err != nil {
		t.Fatal(err)
	}

	saveErrCh := make(chan error, 1)
	go func() {
		_, err := custom.SaveBuddy(ctx, child, "NadiaRaw", cfg)
		saveErrCh <- err
	}()

	deadline := time.Now().Add(5 * time.Second)
	blocked := false
	for time.Now().Before(deadline) {
		var waiting int
		if err := pool.QueryRow(ctx, `
			SELECT COUNT(*) FROM pg_stat_activity
			WHERE wait_event_type = 'Lock' AND query ILIKE '%SELECT masked_display_name%student_profiles%FOR UPDATE%'
		`).Scan(&waiting); err == nil && waiting > 0 {
			blocked = true
			break
		}
		time.Sleep(10 * time.Millisecond)
	}
	if !blocked {
		t.Fatal("SaveBuddy did not wait for the erasure row lock")
	}
	if err := tx.Commit(ctx); err != nil {
		t.Fatalf("commit simulated erasure: %v", err)
	}
	if err := <-saveErrCh; err == nil {
		t.Fatal("SaveBuddy succeeded against an erased student profile")
	}

	var showcaseRaw []byte
	if err := pool.QueryRow(ctx, `SELECT payload FROM shared_state WHERE scope = 'showcase' AND key = 'entries'`).Scan(&showcaseRaw); err != nil {
		t.Fatalf("read post-race showcase: %v", err)
	}
	if strings.Contains(string(showcaseRaw), child) || strings.Contains(string(showcaseRaw), "NadiaRaw") {
		t.Fatalf("SaveBuddy resurrected erased child in showcase shared_state: %s", showcaseRaw)
	}
	var phase2Count int
	if err := pool.QueryRow(ctx, `SELECT COUNT(*) FROM phase2_state WHERE student_id = $1::uuid`, child).Scan(&phase2Count); err != nil || phase2Count != 0 {
		t.Fatalf("SaveBuddy resurrected erased phase2_state: count=%d err=%v", phase2Count, err)
	}
}

func TestPrivacyEraseConcurrentCrewWriteCannotResurrectCrewPG(t *testing.T) {
	pool, _ := newIsolatedMigratedPGPool(t, "privacy_crew_race")
	ctx := context.Background()
	parent := seedWorkerParent(t, pool, "privacy-crew-race")
	var child string
	if err := pool.QueryRow(ctx, `
		INSERT INTO student_profiles (parent_account_id, login_id, password_hash, first_name, masked_display_name, grade, crew_code)
		VALUES ($1::uuid, 'crew_race_child', 'synthetic-hash', 'CrewRace', 'Pilot C.', 3, '555777888')
		RETURNING id::text
	`, parent).Scan(&child); err != nil {
		t.Fatalf("seed child: %v", err)
	}
	initialSvc := social.NewServiceWithPG(pool, nil)
	initial, err := initialSvc.GetOrCreateCrewE(ctx, child, "CrewRace", 3)
	if err != nil {
		t.Fatalf("initial GetOrCreateCrewE: %v", err)
	}

	// Simulate an in-flight erasure transaction: lock the child profile row,
	// scrub the crew shared_state rows, and delete the profile before committing.
	tx, err := pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	if _, err := tx.Exec(ctx, `SELECT 1 FROM student_profiles WHERE id = $1::uuid FOR UPDATE`, child); err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(ctx, `
		DELETE FROM shared_state
		WHERE scope = 'crew' AND key IN ($1, $2)
	`, "code:"+initial.CrewCode, "member:"+child); err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(ctx, `DELETE FROM student_profiles WHERE id = $1::uuid`, child); err != nil {
		t.Fatal(err)
	}

	leaveErrCh := make(chan error, 1)
	go func() {
		_, err := social.NewServiceWithPG(pool, nil).LeaveCrewE(ctx, child, "CrewRace", 3)
		leaveErrCh <- err
	}()

	deadline := time.Now().Add(5 * time.Second)
	blocked := false
	for time.Now().Before(deadline) {
		var waiting int
		if err := pool.QueryRow(ctx, `
			SELECT COUNT(*) FROM pg_stat_activity
			WHERE wait_event_type = 'Lock' AND query ILIKE '%SELECT 1 FROM student_profiles%FOR UPDATE%'
		`).Scan(&waiting); err == nil && waiting > 0 {
			blocked = true
			break
		}
		time.Sleep(10 * time.Millisecond)
	}
	if !blocked {
		t.Fatal("crew write did not wait for the erasure student_profiles lock")
	}
	if err := tx.Commit(ctx); err != nil {
		t.Fatalf("commit simulated erasure: %v", err)
	}
	if err := <-leaveErrCh; !errors.Is(err, social.ErrStudentNotFound) {
		t.Fatalf("blocked crew write err=%v; want ErrStudentNotFound", err)
	}

	var crewRows int
	if err := pool.QueryRow(ctx, `SELECT COUNT(*) FROM shared_state WHERE scope = 'crew'`).Scan(&crewRows); err != nil || crewRows != 0 {
		t.Fatalf("crew write resurrected shared_state rows after erasure: count=%d err=%v", crewRows, err)
	}
	var childRefs int
	if err := pool.QueryRow(ctx, `
		SELECT COUNT(*) FROM shared_state
		WHERE scope = 'crew' AND (key = $1 OR payload::text LIKE '%' || $2 || '%')
	`, "member:"+child, child).Scan(&childRefs); err != nil || childRefs != 0 {
		t.Fatalf("shared_state still references erased child: count=%d err=%v", childRefs, err)
	}
}

func TestPrivacyErasureAnonymizesHelpdeskTicketsPGRedis(t *testing.T) {
	pool, _ := newIsolatedMigratedPGPool(t, "privacy_helpdesk")
	rdb := newPrivacyWorkerRedis(t)
	ctx := context.Background()

	parent := seedWorkerParent(t, pool, "privacy-helpdesk-parent")
	other := seedWorkerParent(t, pool, "privacy-helpdesk-other")
	var child string
	if err := pool.QueryRow(ctx, `
		INSERT INTO student_profiles (parent_account_id, login_id, password_hash, first_name, masked_display_name, grade, crew_code)
		VALUES ($1::uuid, 'helpdesk_erasure_child', 'synthetic-hash', 'HelpdeskChild', 'Pilot H.', 3, '444555666')
		RETURNING id::text
	`, parent).Scan(&child); err != nil {
		t.Fatalf("seed child: %v", err)
	}

	for _, ticket := range []struct {
		id        string
		submitter string
		role      string
	}{
		{"ticket-parent", parent, "PARENT"},
		{"ticket-child", child, "STUDENT"},
		{"ticket-other", other, "PARENT"},
	} {
		if _, err := pool.Exec(ctx, `
			INSERT INTO cms_feedback_tickets (id, question_code, locale, message, status, submitter_id, submitter_role, category, priority)
			VALUES ($1, 'help-center', 'en', 'Synthetic helpdesk history', 'OPEN', $2, $3, 'GENERAL', 'NORMAL')
		`, ticket.id, ticket.submitter, ticket.role); err != nil {
			t.Fatalf("seed ticket %s: %v", ticket.id, err)
		}
	}
	for _, message := range []struct {
		ticketID string
		author   string
		role     string
		body     string
	}{
		{"ticket-parent", parent, "PARENT", "Parent message"},
		{"ticket-parent", child, "STUDENT", "Child message"},
		{"ticket-parent", "staff-1", "ADMIN", "Staff reply"},
		{"ticket-other", other, "PARENT", "Other parent message"},
	} {
		if _, err := pool.Exec(ctx, `
			INSERT INTO help_ticket_messages (ticket_id, visibility, author_id, author_role, body)
			VALUES ($1, 'PUBLIC_REPLY', $2, $3, $4)
		`, message.ticketID, message.author, message.role, message.body); err != nil {
			t.Fatalf("seed message %s: %v", message.ticketID, err)
		}
	}

	svc := NewServiceWithPG(pool, rdb, false)
	receipt, err := svc.EraseAccountDataCtx(ctx, auth.Principal{ID: parent, Role: auth.RoleParent}, ErasureRequest{})
	if err != nil {
		t.Fatalf("EraseAccountDataCtx: %v", err)
	}
	if !receipt.Purged || receipt.RetainedPII != 0 {
		t.Fatalf("unexpected erasure receipt: %+v", receipt)
	}
	var ticketProof, messageProof *StoreProof
	for i := range receipt.StoreProofs {
		switch receipt.StoreProofs[i].Store {
		case "cms_feedback_tickets":
			ticketProof = &receipt.StoreProofs[i]
		case "help_ticket_messages":
			messageProof = &receipt.StoreProofs[i]
		}
	}
	if ticketProof == nil || messageProof == nil {
		t.Fatalf("missing helpdesk store proofs: %+v", receipt.StoreProofs)
	}
	if !ticketProof.Verified || ticketProof.AnonymizedCount != 2 || ticketProof.RemainingPIICount != 0 {
		t.Fatalf("unexpected cms_feedback_tickets proof: %+v", *ticketProof)
	}
	if !messageProof.Verified || messageProof.AnonymizedCount != 3 || messageProof.RemainingPIICount != 0 {
		t.Fatalf("unexpected help_ticket_messages proof: %+v", *messageProof)
	}
	policy, ok := receipt.RetentionPolicy["helpdesk_tickets"]
	if !ok || policy.Basis == "" {
		t.Fatalf("missing helpdesk retention basis: %+v", receipt.RetentionPolicy)
	}

	var anonymizedTickets, redactedTickets, preservedOtherTickets, preservedOtherTicketBody int
	if err := pool.QueryRow(ctx, `
		SELECT
			COUNT(*) FILTER (WHERE id IN ('ticket-parent', 'ticket-child') AND submitter_id LIKE 'ERASED:%'),
			COUNT(*) FILTER (WHERE id IN ('ticket-parent', 'ticket-child') AND message = '[REDACTED]' AND resolution_note = '' AND updated_by = ''),
			COUNT(*) FILTER (WHERE id = 'ticket-other' AND submitter_id = $1),
			COUNT(*) FILTER (WHERE id = 'ticket-other' AND message = 'Synthetic helpdesk history')
		FROM cms_feedback_tickets
	`, other).Scan(&anonymizedTickets, &redactedTickets, &preservedOtherTickets, &preservedOtherTicketBody); err != nil {
		t.Fatalf("verify tickets: %v", err)
	}
	var anonymizedMessages, redactedMessages, preservedOtherMessages, preservedOtherMessageBody, preservedStaffMessages int
	if err := pool.QueryRow(ctx, `
		SELECT
			COUNT(*) FILTER (WHERE ticket_id = 'ticket-parent' AND author_id LIKE 'ERASED:%'),
			COUNT(*) FILTER (WHERE ticket_id = 'ticket-parent' AND body = '[REDACTED]'),
			COUNT(*) FILTER (WHERE ticket_id = 'ticket-other' AND author_id = $1),
			COUNT(*) FILTER (WHERE ticket_id = 'ticket-other' AND body = 'Other parent message'),
			COUNT(*) FILTER (WHERE ticket_id = 'ticket-parent' AND author_id = 'staff-1')
		FROM help_ticket_messages
	`, other).Scan(&anonymizedMessages, &redactedMessages, &preservedOtherMessages, &preservedOtherMessageBody, &preservedStaffMessages); err != nil {
		t.Fatalf("verify messages: %v", err)
	}
	if anonymizedTickets != 2 || redactedTickets != 2 || preservedOtherTickets != 1 || preservedOtherTicketBody != 1 ||
		anonymizedMessages != 2 || redactedMessages != 3 || preservedOtherMessages != 1 || preservedOtherMessageBody != 1 || preservedStaffMessages != 1 {
		t.Fatalf("helpdesk anonymization mismatch: ticketsAnon=%d ticketsRedacted=%d otherTickets=%d otherTicketBody=%d messagesAnon=%d messagesRedacted=%d otherMessages=%d otherMessageBody=%d staffMessages=%d",
			anonymizedTickets, redactedTickets, preservedOtherTickets, preservedOtherTicketBody,
			anonymizedMessages, redactedMessages, preservedOtherMessages, preservedOtherMessageBody, preservedStaffMessages)
	}
	var leakedTickets, leakedMessages int
	erasedIDs := []string{parent, child}
	if err := pool.QueryRow(ctx, `
		SELECT COUNT(*) FROM cms_feedback_tickets WHERE submitter_id = ANY($1::text[])
	`, erasedIDs).Scan(&leakedTickets); err != nil {
		t.Fatalf("verify no leaked ticket ids: %v", err)
	}
	if err := pool.QueryRow(ctx, `
		SELECT COUNT(*) FROM help_ticket_messages WHERE author_id = ANY($1::text[])
	`, erasedIDs).Scan(&leakedMessages); err != nil {
		t.Fatalf("verify no leaked message ids: %v", err)
	}
	if leakedTickets != 0 || leakedMessages != 0 {
		t.Fatalf("helpdesk identifiers survived erasure: tickets=%d messages=%d", leakedTickets, leakedMessages)
	}
}

func TestPrivacyExportIncludesFamilyHelpdeskTicketsPublicRepliesOnlyPG(t *testing.T) {
	pool, _ := newIsolatedMigratedPGPool(t, "privacy_helpdesk_export")
	ctx := context.Background()

	parent := seedWorkerParent(t, pool, "privacy-export-parent")
	other := seedWorkerParent(t, pool, "privacy-export-other")
	var child string
	if err := pool.QueryRow(ctx, `
		INSERT INTO student_profiles (parent_account_id, login_id, password_hash, first_name, masked_display_name, grade, crew_code)
		VALUES ($1::uuid, 'helpdesk_export_child', 'synthetic-hash', 'ExportChild', 'Pilot E.', 3, '555666777')
		RETURNING id::text
	`, parent).Scan(&child); err != nil {
		t.Fatalf("seed child: %v", err)
	}
	for _, ticket := range []struct {
		id        string
		submitter string
		role      string
	}{
		{"ticket-parent", parent, "PARENT"},
		{"ticket-child", child, "STUDENT"},
		{"ticket-other", other, "PARENT"},
	} {
		if _, err := pool.Exec(ctx, `
			INSERT INTO cms_feedback_tickets (id, question_code, locale, message, status, submitter_id, submitter_role, category, priority)
			VALUES ($1, 'help-center', 'en', 'Family ticket ' || $1, 'OPEN', $2, $3, 'GENERAL', 'NORMAL')
		`, ticket.id, ticket.submitter, ticket.role); err != nil {
			t.Fatalf("seed ticket %s: %v", ticket.id, err)
		}
	}
	for _, message := range []struct {
		ticketID   string
		visibility string
		author     string
		role       string
		body       string
	}{
		{"ticket-parent", "PUBLIC_REPLY", parent, "PARENT", "Parent public reply"},
		{"ticket-parent", "INTERNAL_NOTE", "staff-1", "ADMIN", "Internal staff note secret"},
		{"ticket-parent", "PUBLIC_REPLY", "staff-1", "ADMIN", "Staff public reply"},
		{"ticket-child", "PUBLIC_REPLY", child, "STUDENT", "Child public reply"},
		{"ticket-other", "PUBLIC_REPLY", other, "PARENT", "Other family secret"},
	} {
		if _, err := pool.Exec(ctx, `
			INSERT INTO help_ticket_messages (ticket_id, visibility, author_id, author_role, body)
			VALUES ($1, $2, $3, $4, $5)
		`, message.ticketID, message.visibility, message.author, message.role, message.body); err != nil {
			t.Fatalf("seed message %s: %v", message.ticketID, err)
		}
	}

	svc := NewServiceWithPG(pool, nil, false)
	bundle, err := svc.ExportPrivacyDataCtx(ctx, auth.Principal{ID: parent, Role: auth.RoleParent}, PrivacyExportRequest{})
	if err != nil {
		t.Fatalf("ExportPrivacyDataCtx: %v", err)
	}
	if bundle.StoreCounts["cms_feedback_tickets"] != 2 || bundle.StoreCounts["help_ticket_messages"] != 3 {
		t.Fatalf("unexpected helpdesk export counts: %+v", bundle.StoreCounts)
	}
	tickets, ok := bundle.Helpdesk["cms_feedback_tickets"].([]map[string]any)
	if !ok || len(tickets) != 2 {
		t.Fatalf("exported helpdesk tickets = %#v", bundle.Helpdesk["cms_feedback_tickets"])
	}
	messages, ok := bundle.Helpdesk["help_ticket_messages"].([]map[string]any)
	if !ok || len(messages) != 3 {
		t.Fatalf("exported helpdesk messages = %#v", bundle.Helpdesk["help_ticket_messages"])
	}
	staffNormalized := false
	for _, msg := range messages {
		if msg["visibility"] != "PUBLIC_REPLY" {
			t.Fatalf("exported non-public message: %#v", msg)
		}
		if msg["body"] == "Staff public reply" {
			if _, hasAuthorID := msg["author_id"]; hasAuthorID {
				t.Fatalf("staff author_id was exported: %#v", msg)
			}
			if msg["author_role"] != "SUPPORT" {
				t.Fatalf("staff author_role = %v, want SUPPORT", msg["author_role"])
			}
			staffNormalized = true
		}
	}
	if !staffNormalized {
		t.Fatalf("staff public reply missing from export: %#v", messages)
	}
	raw, err := json.Marshal(bundle)
	if err != nil {
		t.Fatal(err)
	}
	body := string(raw)
	for _, want := range []string{"Family ticket ticket-parent", "Family ticket ticket-child", "Parent public reply", "Staff public reply", "Child public reply"} {
		if !strings.Contains(body, want) {
			t.Fatalf("export missing %q: %s", want, body)
		}
	}
	for _, forbidden := range []string{"Internal staff note secret", "Other family secret", "staff-1", "Family ticket ticket-other"} {
		if strings.Contains(body, forbidden) {
			t.Fatalf("export leaked forbidden string %q", forbidden)
		}
	}
}
