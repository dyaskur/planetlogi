package customization

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/dyaskur/planetlogi/apps/api/internal/platform/economy"
)

type isolatedPGEnv struct {
	adminPool     *pgxpool.Pool
	pool          *pgxpool.Pool
	schema        string
	quotedSchema  string
	mathSubjectID string
}

// newIsolatedPGTestEnv creates a disposable PostgreSQL schema with its own
// tables and a connection pool pinned solely to that schema (never touching
// public.* rows or relying on shared seed fixtures).
func newIsolatedPGTestEnv(t *testing.T) *isolatedPGEnv {
	t.Helper()
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL not set; skipping PostgreSQL integration test")
	}

	ctx := context.Background()
	adminPool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatalf("pgxpool.New (admin): %v", err)
	}
	t.Cleanup(adminPool.Close)

	var schema string
	if err := adminPool.QueryRow(ctx, `SELECT 'customization_test_' || replace(gen_random_uuid()::text, '-', '')`).Scan(&schema); err != nil {
		t.Fatalf("generate isolated schema name: %v", err)
	}
	quotedSchema := pgx.Identifier{schema}.Sanitize()
	if _, err := adminPool.Exec(ctx, `CREATE SCHEMA `+quotedSchema); err != nil {
		t.Fatalf("create isolated schema %s: %v", schema, err)
	}
	t.Cleanup(func() {
		dropCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		if _, err := adminPool.Exec(dropCtx, `DROP SCHEMA IF EXISTS `+quotedSchema+` CASCADE`); err != nil {
			t.Errorf("drop isolated schema %s: %v", schema, err)
		}
	})

	ddl := []string{
		fmt.Sprintf(`CREATE TABLE %s.shared_state (
			scope      TEXT NOT NULL,
			key        TEXT NOT NULL,
			payload    JSONB NOT NULL,
			updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
			PRIMARY KEY (scope, key)
		)`, quotedSchema),
		fmt.Sprintf(`CREATE TABLE %s.subjects (
			id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
			code         TEXT NOT NULL UNIQUE,
			translations JSONB NOT NULL DEFAULT '{}'::jsonb,
			is_active    BOOLEAN NOT NULL DEFAULT TRUE,
			sort_order   SMALLINT NOT NULL DEFAULT 0,
			created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
		)`, quotedSchema),
		fmt.Sprintf(`CREATE TABLE %s.student_profiles (
			id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
			first_name          TEXT NOT NULL DEFAULT 'Pilot',
			masked_display_name TEXT NOT NULL DEFAULT 'Synthetic Pilot',
			grade               SMALLINT NOT NULL DEFAULT 3 CHECK (grade BETWEEN 1 AND 6),
			avatar_pack_id      TEXT NOT NULL DEFAULT 'space_pets',
			avatar_item_id      TEXT NOT NULL DEFAULT 'astro_fox',
			astro_buddy_config  JSONB NOT NULL DEFAULT '{}'::jsonb,
			astro_buddy_name    TEXT NOT NULL DEFAULT 'Starry Pilot',
			created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
			updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
		)`, quotedSchema),
		fmt.Sprintf(`CREATE TABLE %s.student_wallets (
			student_id         UUID PRIMARY KEY REFERENCES %s.student_profiles(id) ON DELETE CASCADE,
			total_sp           BIGINT NOT NULL DEFAULT 0 CHECK (total_sp >= 0),
			astro_coins        BIGINT NOT NULL DEFAULT 0 CHECK (astro_coins >= 0),
			pilot_xp           BIGINT NOT NULL DEFAULT 0 CHECK (pilot_xp >= 0),
			pilot_level        SMALLINT NOT NULL DEFAULT 1 CHECK (pilot_level BETWEEN 1 AND 100),
			total_star_scrolls INTEGER NOT NULL DEFAULT 0 CHECK (total_star_scrolls >= 0),
			updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
		)`, quotedSchema, quotedSchema),
		fmt.Sprintf(`CREATE TABLE %s.currency_transactions (
			id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
			student_id      UUID NOT NULL REFERENCES %s.student_profiles(id) ON DELETE CASCADE,
			subject_id      UUID REFERENCES %s.subjects(id) ON DELETE SET NULL,
			currency        TEXT NOT NULL CHECK (currency IN ('SP', 'AC', 'XP', 'SCROLL', 'S_PTS')),
			delta           BIGINT NOT NULL,
			balance_after   BIGINT NOT NULL CHECK (balance_after >= 0),
			source_type     TEXT NOT NULL,
			source_id       TEXT NOT NULL,
			idempotency_key TEXT NOT NULL UNIQUE,
			created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
		)`, quotedSchema, quotedSchema, quotedSchema),
		fmt.Sprintf(`CREATE TABLE %s.phase2_state (
			student_id UUID NOT NULL REFERENCES %s.student_profiles(id) ON DELETE CASCADE,
			module     TEXT NOT NULL,
			payload    JSONB NOT NULL,
			updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
			PRIMARY KEY (student_id, module)
		)`, quotedSchema, quotedSchema),
		fmt.Sprintf(`CREATE TABLE %s.daily_orbit_sessions (
			id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
			student_id           UUID NOT NULL REFERENCES %s.student_profiles(id) ON DELETE CASCADE,
			subject_id           UUID NOT NULL REFERENCES %s.subjects(id) ON DELETE CASCADE,
			local_date           DATE NOT NULL,
			tier                 TEXT NOT NULL CHECK (tier IN ('ELEMENTARY', 'INTERMEDIATE', 'ADVANCED', 'MASTER')),
			questions_json       JSONB NOT NULL,
			change_question_used SMALLINT NOT NULL DEFAULT 0 CHECK (change_question_used BETWEEN 0 AND 3),
			correct_count        SMALLINT NOT NULL DEFAULT 0,
			total_sp_earned      INTEGER NOT NULL DEFAULT 0,
			completed_at         TIMESTAMPTZ,
			created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
			UNIQUE (student_id, subject_id, local_date)
		)`, quotedSchema, quotedSchema, quotedSchema),
		fmt.Sprintf(`CREATE TABLE %s.student_weekly_progress (
			student_id UUID NOT NULL REFERENCES %s.student_profiles(id) ON DELETE CASCADE,
			local_date DATE NOT NULL,
			PRIMARY KEY (student_id, local_date)
		)`, quotedSchema, quotedSchema),
		fmt.Sprintf(`CREATE TABLE %s.brain_galaxy_game_sessions (
			id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
			student_id UUID NOT NULL REFERENCES %s.student_profiles(id) ON DELETE CASCADE,
			local_date DATE NOT NULL
		)`, quotedSchema, quotedSchema),
	}
	for _, stmt := range ddl {
		if _, err := adminPool.Exec(ctx, stmt); err != nil {
			t.Fatalf("exec schema DDL: %v\nSQL: %s", err, stmt)
		}
	}

	var mathSubjectID string
	if err := adminPool.QueryRow(ctx,
		fmt.Sprintf(`INSERT INTO %s.subjects (code) VALUES ('math') RETURNING id::text`, quotedSchema),
	).Scan(&mathSubjectID); err != nil {
		t.Fatalf("seed math subject in isolated schema: %v", err)
	}

	cfg, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		t.Fatalf("pgxpool.ParseConfig: %v", err)
	}
	delete(cfg.ConnConfig.RuntimeParams, "options")
	cfg.ConnConfig.RuntimeParams["search_path"] = quotedSchema
	cfg.ConnConfig.RuntimeParams["timezone"] = "Pacific/Kiritimati"
	cfg.AfterConnect = func(ctx context.Context, conn *pgx.Conn) error {
		_, err := conn.Exec(ctx, `SET search_path TO `+quotedSchema)
		return err
	}
	isolatedPool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		t.Fatalf("pgxpool.NewWithConfig (isolated): %v", err)
	}
	// Registered last so LIFO closes isolatedPool before dropping the schema.
	t.Cleanup(isolatedPool.Close)

	var activeSchema string
	if err := isolatedPool.QueryRow(ctx, `SELECT current_schema()`).Scan(&activeSchema); err != nil {
		t.Fatalf("query current_schema(): %v", err)
	}
	if activeSchema != schema {
		t.Fatalf("isolated pool current_schema() = %q; want %q", activeSchema, schema)
	}

	return &isolatedPGEnv{
		adminPool:     adminPool,
		pool:          isolatedPool,
		schema:        schema,
		quotedSchema:  quotedSchema,
		mathSubjectID: mathSubjectID,
	}
}

func (e *isolatedPGEnv) createStudent(t *testing.T, initialAC int64) string {
	t.Helper()
	ctx := context.Background()
	var studentID string
	if err := e.pool.QueryRow(ctx, `INSERT INTO student_profiles DEFAULT VALUES RETURNING id::text`).Scan(&studentID); err != nil {
		t.Fatalf("create isolated student: %v", err)
	}
	if _, err := e.pool.Exec(ctx, `
		INSERT INTO student_wallets (student_id, astro_coins) VALUES ($1::uuid, $2)
	`, studentID, initialAC); err != nil {
		t.Fatalf("create isolated wallet: %v", err)
	}
	return studentID
}

func (e *isolatedPGEnv) createStudentProfile(t *testing.T, firstName, maskedName string, grade int, totalSP, initialAC int64) string {
	t.Helper()
	ctx := context.Background()
	var studentID string
	if err := e.pool.QueryRow(ctx, `
		INSERT INTO student_profiles (first_name, masked_display_name, grade)
		VALUES ($1, $2, $3)
		RETURNING id::text
	`, firstName, maskedName, grade).Scan(&studentID); err != nil {
		t.Fatalf("create isolated student profile: %v", err)
	}
	if _, err := e.pool.Exec(ctx, `
		INSERT INTO student_wallets (student_id, total_sp, astro_coins) VALUES ($1::uuid, $2, $3)
	`, studentID, totalSP, initialAC); err != nil {
		t.Fatalf("create isolated wallet: %v", err)
	}
	return studentID
}

func (e *isolatedPGEnv) walletAC(t *testing.T, studentID string) int64 {
	t.Helper()
	var ac int64
	if err := e.pool.QueryRow(context.Background(), `SELECT astro_coins FROM student_wallets WHERE student_id = $1::uuid`, studentID).Scan(&ac); err != nil {
		t.Fatalf("read wallet AC: %v", err)
	}
	return ac
}

func (e *isolatedPGEnv) badgeRecoveryTxCount(t *testing.T, studentID string) int {
	t.Helper()
	var count int
	if err := e.pool.QueryRow(context.Background(), `
		SELECT COUNT(*) FROM currency_transactions
		WHERE student_id = $1::uuid AND source_type = 'BADGE_RECOVERY'
	`, studentID).Scan(&count); err != nil {
		t.Fatalf("count badge recovery tx: %v", err)
	}
	return count
}

type publicShowcaseSnapshot struct {
	tableExists bool
	rowExists   bool
	payload     string
}

func snapshotPublicShowcase(t *testing.T, adminPool *pgxpool.Pool) publicShowcaseSnapshot {
	t.Helper()
	ctx := context.Background()
	var snap publicShowcaseSnapshot
	if err := adminPool.QueryRow(ctx, `SELECT to_regclass('public.shared_state') IS NOT NULL`).Scan(&snap.tableExists); err != nil {
		t.Fatalf("check public.shared_state existence: %v", err)
	}
	if !snap.tableExists {
		return snap
	}
	err := adminPool.QueryRow(ctx, `
		SELECT payload::text FROM public.shared_state
		WHERE scope = 'showcase' AND key = 'entries'
	`).Scan(&snap.payload)
	if errors.Is(err, pgx.ErrNoRows) {
		return snap
	}
	if err != nil {
		t.Fatalf("snapshot public.shared_state: %v", err)
	}
	snap.rowExists = true
	return snap
}

func assertPublicShowcaseUnchanged(t *testing.T, adminPool *pgxpool.Pool, before publicShowcaseSnapshot) {
	t.Helper()
	after := snapshotPublicShowcase(t, adminPool)
	if before != after {
		t.Fatalf("public.shared_state showcase row mutated! before=%+v after=%+v", before, after)
	}
}

func TestShowcaseRealStudentsEligibilityPrivacyAndIsolationPG(t *testing.T) {
	if os.Getenv("TEST_DATABASE_URL") == "" {
		t.Skip("TEST_DATABASE_URL not set; skipping PostgreSQL showcase integration test")
	}

	t.Run("eligibility_privacy_and_cross_instance", func(t *testing.T) {
		env := newIsolatedPGTestEnv(t)
		before := snapshotPublicShowcase(t, env.adminPool)
		t.Cleanup(func() {
			assertPublicShowcaseUnchanged(t, env.adminPool, before)
		})
		ctx := context.Background()
		svc1 := NewServiceWithPG(env.pool, nil)
		svc2 := NewServiceWithPG(env.pool, nil)

		// 1. Fresh schema with no saved buddies returns empty list (no fake static entries).
		if got, err := svc1.GetShowcase(ctx, 1); err != nil || len(got) != 0 {
			t.Fatalf("expected empty showcase on fresh schema, err=%v got=%+v", err, got)
		}

		// 2. Student with SP but NO saved buddy (even with Daily Star Badges) must stay hidden.
		noBuddyID := env.createStudentProfile(t, "Bima", "Bima R.", 1, 120, 20)
		svc1.SetClockForTest(func() time.Time { return time.Date(2026, 11, 20, 12, 0, 0, 0, time.UTC) })
		if _, err := svc1.AwardBadge(ctx, noBuddyID, "Asia/Jakarta", "2026-11-18", BadgeTierGold, "en"); err != nil {
			t.Fatalf("AwardBadge: %v", err)
		}
		if got, err := svc2.GetShowcase(ctx, 1); err != nil || len(got) != 0 {
			t.Fatalf("student without saved buddy leaked into showcase: err=%v got=%+v", err, got)
		}

		if saved, err := svc2.HasSavedBuddy(ctx, noBuddyID); err != nil || saved {
			t.Fatalf("unsaved status: saved=%v err=%v", saved, err)
		}
		// 3. Student saving buddy with 0 SP is hidden until earning >= 1 SP.
		zeroID := env.createStudentProfile(t, "Alya", "Alya M.", 1, 0, 20)
		if _, err := svc1.SaveBuddy(ctx, zeroID, "Alya", AstroBuddyConfig{
			BodyShape: "cube", ColorHex: "#10B981", HornsStyle: "cat_ears", EyesStyle: "bright", MouthStyle: "cat", Adjective: "Nova",
		}); err != nil {
			t.Fatalf("SaveBuddy zeroID: %v", err)
		}
		if saved, err := svc2.HasSavedBuddy(ctx, zeroID); err != nil || !saved {
			t.Fatalf("saved status: saved=%v err=%v", saved, err)
		}
		if got, err := svc2.GetShowcase(ctx, 1); err != nil || len(got) != 0 {
			t.Fatalf("0-SP student leaked into showcase: err=%v got=%+v", err, got)
		}
		if _, err := env.pool.Exec(ctx, `UPDATE student_wallets SET total_sp = 42 WHERE student_id = $1::uuid`, zeroID); err != nil {
			t.Fatal(err)
		}

		// 4. Privacy sanitization (surname + email + tampered buddy fields) and grade isolation.
		nadiaID := env.createStudentProfile(t, "Nadia", "Nadia Putri Wijaya", 1, 90, 20)
		if _, err := svc1.AwardBadge(ctx, nadiaID, "Asia/Jakarta", "2026-11-19", BadgeTierSilver, "en"); err != nil {
			t.Fatalf("AwardBadge nadia: %v", err)
		}
		if _, err := svc1.SaveBuddy(ctx, nadiaID, "Nadia", AstroBuddyConfig{
			BodyShape: "star", ColorHex: "#22d3ee", HornsStyle: "halo", EyesStyle: "starry", MouthStyle: "smile",
			Adjective: "Cosmic", FullName: "BAD FREE TEXT", AvatarPackID: "invalid", AvatarItemID: "bad",
		}); err != nil {
			t.Fatalf("SaveBuddy nadia: %v", err)
		}
		// Update Nadia's buddy — must replace cleanly without duplicates and preserve earned badge!
		if _, err := svc1.SaveBuddy(ctx, nadiaID, "Nadia", AstroBuddyConfig{
			BodyShape: "pear", ColorHex: "#FBBF24", HornsStyle: "comet_horns", EyesStyle: "visor", MouthStyle: "grin",
			Adjective: "Turbo", AvatarPackID: "mini_bots", AvatarItemID: "beep_bot",
		}); err != nil {
			t.Fatalf("update SaveBuddy nadia: %v", err)
		}
		var doc customizationProgressDoc
		if found, err := svc2.store.Load(ctx, nadiaID, customizationProgressModule, &doc); err != nil || !found || doc.Badges["2026-11-19"] != BadgeTierSilver {
			t.Fatalf("SaveBuddy overwrote Daily Star Badge: found=%t err=%v doc=%+v", found, err, doc)
		}

		emailMaskID := env.createStudentProfile(t, "Dimas", "dimas@student.example.id", 2, 55, 20)
		if _, err := svc1.SaveBuddy(ctx, emailMaskID, "Dimas", AstroBuddyConfig{
			BodyShape: "round", ColorHex: "#6366F1", HornsStyle: "antennae", EyesStyle: "bright", MouthStyle: "whistle", Adjective: "Solar",
		}); err != nil {
			t.Fatalf("SaveBuddy emailMaskID: %v", err)
		}
		// Simulate corrupted DB buddy JSON for a student to ensure read-side sanitization too.
		tamperedID := env.createStudentProfile(t, "Sari", "Sari Rahma", 2, 60, 20)
		if _, err := env.pool.Exec(ctx, `
			UPDATE student_profiles
			SET astro_buddy_config = '{"bodyShape":"<script>","colorHex":"not-a-color","hornsStyle":"x","eyesStyle":"y","mouthStyle":"z","adjective":"Evil","fullName":"sari@secret.id","avatarPackId":"hack","avatarItemId":"x"}'::jsonb
			WHERE id = $1::uuid
		`, tamperedID); err != nil {
			t.Fatal(err)
		}

		// Grade 1 seen across second instance, ranked DESC by SP.
		g1, err := svc2.GetShowcase(ctx, 1)
		if err != nil {
			t.Fatalf("GetShowcase(1): %v", err)
		}
		if len(g1) != 2 {
			t.Fatalf("expected 2 grade-1 entries, got %d: %+v", len(g1), g1)
		}
		if g1[0].Rank != 1 || g1[0].MaskedName != "Nadia W." || g1[0].StarPoints != 90 || g1[0].Buddy.FullName != "Turbo Nadia" || g1[0].Buddy.BodyShape != "pear" || g1[0].Buddy.AvatarItemID != "beep_bot" {
			t.Fatalf("unexpected grade-1 rank 1: %+v", g1[0])
		}
		if g1[1].Rank != 2 || g1[1].MaskedName != "Alya M." || g1[1].StarPoints != 42 || g1[1].Buddy.FullName != "Nova Alya" {
			t.Fatalf("unexpected grade-1 rank 2: %+v", g1[1])
		}

		// Grade 2 privacy checks
		g2, err := svc2.GetShowcase(ctx, 2)
		if err != nil {
			t.Fatalf("GetShowcase(2): %v", err)
		}
		if len(g2) != 2 {
			t.Fatalf("expected 2 grade-2 entries, got %d: %+v", len(g2), g2)
		}
		if g2[0].MaskedName != "Sari R." || g2[0].Buddy.FullName != "Starry Sari" || g2[0].Buddy.ColorHex != "#6366F1" || g2[0].Buddy.BodyShape != "round" {
			t.Fatalf("tampered DB buddy was not sanitized: %+v", g2[0])
		}
		if g2[1].MaskedName != "Dimas P." || strings.Contains(g2[1].MaskedName, "@") {
			t.Fatalf("email leaked in maskedName: %+v", g2[1])
		}

		// grade=0 returns all grades 1-6; grade=99 returns empty slice
		all, err := svc2.GetShowcase(ctx, 0)
		if err != nil || len(all) != 4 {
			t.Fatalf("expected 4 total entries across grades, err=%v got=%+v", err, all)
		}
		if empty, err := svc2.GetShowcase(ctx, 99); err != nil || len(empty) != 0 {
			t.Fatalf("expected empty list for grade 99, err=%v got=%+v", err, empty)
		}
	})

	t.Run("parallel_isolated_schemas", func(t *testing.T) {
		for i := 0; i < 3; i++ {
			idx := i
			t.Run(fmt.Sprintf("schema_%d", idx), func(t *testing.T) {
				t.Parallel()
				env := newIsolatedPGTestEnv(t)
				before := snapshotPublicShowcase(t, env.adminPool)
				t.Cleanup(func() {
					assertPublicShowcaseUnchanged(t, env.adminPool, before)
				})

				svc1 := NewServiceWithPG(env.pool, nil)
				svc2 := NewServiceWithPG(env.pool, nil)
				sid := env.createStudentProfile(t, fmt.Sprintf("Pilot%d", idx), fmt.Sprintf("Pilot%d S.", idx), 1, int64(50+idx), 0)

				var wg sync.WaitGroup
				for g := 0; g < 6; g++ {
					wg.Add(1)
					target := svc1
					if g%2 == 1 {
						target = svc2
					}
					go func(s *Service) {
						defer wg.Done()
						if _, err := s.SaveBuddy(context.Background(), sid, fmt.Sprintf("Pilot%d", idx), AstroBuddyConfig{
							BodyShape: "star", ColorHex: "#22D3EE", Adjective: "Cosmic",
						}); err != nil {
							t.Errorf("concurrent SaveBuddy failed: %v", err)
						}
					}(target)
				}
				wg.Wait()

				got, err := svc2.GetShowcase(context.Background(), 1)
				if err != nil || len(got) != 1 || got[0].StarPoints != int64(50+idx) {
					t.Fatalf("expected isolated schema showcase entry for idx=%d, err=%v got=%+v", idx, err, got)
				}
			})
		}
	})
}

func TestDailyBadgesTiersAndRecoveryPersistAcrossRestartPG(t *testing.T) {
	env := newIsolatedPGTestEnv(t)
	ctx := context.Background()
	ledger := economy.NewPGLedger(env.pool)
	fixedNow := time.Date(2026, 11, 20, 10, 0, 0, 0, time.UTC) // 17:00 WIB in Asia/Jakarta

	svc := NewServiceWithPG(env.pool, ledger)
	svc.SetClockForTest(func() time.Time { return fixedNow })

	studentID := env.createStudent(t, 40)
	// The student played for the first time in September.
	if _, err := env.pool.Exec(ctx, `
		INSERT INTO currency_transactions (student_id, subject_id, currency, delta, balance_after, source_type, source_id, idempotency_key, created_at)
		VALUES ($1::uuid, $2::uuid, 'SP', 1, 1, 'TRAINING', 'first', 'first-activity', $3)
	`, studentID, env.mathSubjectID, time.Date(2026, 9, 1, 3, 0, 0, 0, time.UTC)); err != nil {
		t.Fatal(err)
	}

	// 1. Fresh student must see all 30 November days Locked (tier 0) — no simulation.
	initial, err := svc.GetMonthlyBadges(ctx, studentID, "Asia/Jakarta", "2026-11", "en")
	if err != nil {
		t.Fatalf("GetMonthlyBadges initial: %v", err)
	}
	if len(initial) != 30 {
		t.Fatalf("expected 30 days in 2026-11, got %d", len(initial))
	}
	for _, c := range initial {
		if c.Tier != BadgeTierLocked || c.TierName != "Locked" {
			t.Fatalf("expected fresh student day %s locked, got %+v", c.Date, c)
		}
	}

	// Save an Astro Buddy first and ensure badge updates preserve it.
	buddyCfg := AstroBuddyConfig{
		BodyShape: "star", ColorHex: "#22D3EE", HornsStyle: "halo",
		EyesStyle: "starry", MouthStyle: "smile", Adjective: "Cosmic",
	}
	if _, err := svc.SaveBuddy(ctx, studentID, "Nadia", buddyCfg); err != nil {
		t.Fatalf("SaveBuddy: %v", err)
	}

	// 2. Seed durable PostgreSQL activity across all tiers (0, 1, 2, 3, 4).
	insertOrbit := func(date string, correct, completedCount int, completed bool) {
		t.Helper()
		var completedAt any
		if completed {
			completedAt = fixedNow
		}
		payload, _ := json.Marshal(map[string]any{"completedCount": completedCount})
		if _, err := env.pool.Exec(ctx, `
			INSERT INTO daily_orbit_sessions (student_id, subject_id, local_date, tier, questions_json, correct_count, completed_at)
			VALUES ($1::uuid, $2::uuid, $3::date, 'ELEMENTARY', $4::jsonb, $5, $6)
		`, studentID, env.mathSubjectID, date, payload, correct, completedAt); err != nil {
			t.Fatalf("insert daily_orbit_sessions %s: %v", date, err)
		}
	}

	insertOrbit("2026-11-01", 4, 4, false)  // <5 correct, incomplete -> 0 Locked
	insertOrbit("2026-11-02", 5, 6, false)  // 5 correct -> 1 Bronze
	insertOrbit("2026-11-03", 8, 10, true)  // 8/10 -> 2 Silver
	insertOrbit("2026-11-04", 10, 10, true) // 10/10 -> 3 Gold
	insertOrbit("2026-11-05", 5, 10, true)  // base + Super Nova (phase2_state) -> 3 Gold
	insertOrbit("2026-11-06", 5, 10, true)  // base + AstroQuiz (phase2_state) -> 3 Gold
	insertOrbit("2026-11-07", 5, 10, true)  // base + Star Duel + Super Nova -> 4 Holographic
	insertOrbit("2026-11-08", 5, 10, true)  // base + ledger fallback (Super Nova + Star Duel) -> 4 Holographic
	insertOrbit("2026-11-09", 6, 10, true)  // unsynced earned day -> recovery must reject!

	// Super Nova history (2026-11-05 ranked, 2026-11-07 ranked, plus practice run on 2026-11-02 which must NOT upgrade)
	snDoc := map[string]any{
		"history": []map[string]any{
			{"isPractice": true, "recordedAt": time.Date(2026, 11, 2, 12, 0, 0, 0, time.UTC)},
			{"isPractice": false, "recordedAt": time.Date(2026, 11, 5, 12, 0, 0, 0, time.UTC)},
			{"isPractice": false, "recordedAt": time.Date(2026, 11, 7, 12, 0, 0, 0, time.UTC)},
		},
	}
	snRaw, _ := json.Marshal(snDoc)
	if _, err := env.pool.Exec(ctx, `INSERT INTO phase2_state (student_id, module, payload) VALUES ($1::uuid, 'supernova_progress_v1', $2::jsonb)`, studentID, snRaw); err != nil {
		t.Fatalf("insert supernova_progress_v1: %v", err)
	}

	// AstroQuiz submitted paper on 2026-11-06
	aqDoc := map[string]any{
		"attempts": map[string]any{
			"G1-ESS-01": map[string]any{
				"status":   "SUBMITTED",
				"lastTick": time.Date(2026, 11, 6, 11, 0, 0, 0, time.UTC),
			},
			"G1-ESS-02": map[string]any{
				"status":   "IN_PROGRESS",
				"lastTick": time.Date(2026, 11, 2, 11, 0, 0, 0, time.UTC),
			},
		},
	}
	aqRaw, _ := json.Marshal(aqDoc)
	if _, err := env.pool.Exec(ctx, `INSERT INTO phase2_state (student_id, module, payload) VALUES ($1::uuid, 'astroquiz', $2::jsonb)`, studentID, aqRaw); err != nil {
		t.Fatalf("insert astroquiz state: %v", err)
	}

	// Completed Star Duel on 2026-11-07
	duelDoc := map[string]any{
		"duels": []map[string]any{
			{
				"record": map[string]any{
					"status":      "COMPLETED",
					"createdAt":   time.Date(2026, 11, 7, 9, 0, 0, 0, time.UTC),
					"completedAt": time.Date(2026, 11, 7, 9, 5, 0, 0, time.UTC),
				},
			},
		},
	}
	duelRaw, _ := json.Marshal(duelDoc)
	if _, err := env.pool.Exec(ctx, `INSERT INTO phase2_state (student_id, module, payload) VALUES ($1::uuid, 'star_duels_v1', $2::jsonb)`, studentID, duelRaw); err != nil {
		t.Fatalf("insert star_duels_v1 state: %v", err)
	}

	// Ledger fallback for 2026-11-08 (both SUPER_WARP and STAR_DUEL_WIN)
	for i, src := range []string{"SUPER_WARP", "STAR_DUEL_WIN"} {
		if _, err := env.pool.Exec(ctx, `
			INSERT INTO currency_transactions (student_id, subject_id, currency, delta, balance_after, source_type, source_id, idempotency_key, created_at)
			VALUES ($1::uuid, $2::uuid, 'SP', 10, 10, $3, 'src', $4, $5)
		`, studentID, env.mathSubjectID, src, fmt.Sprintf("fallback-%d", i), time.Date(2026, 11, 8, 12, 0, 0, 0, time.UTC)); err != nil {
			t.Fatalf("insert currency_transactions fallback %s: %v", src, err)
		}
	}

	// 3. Recovery validation must reject unsynced earned day 2026-11-09 without debiting.
	if _, err := svc.RecoverMissedBadge(ctx, studentID, "Asia/Jakarta", "2026-11-09", "en"); !errors.Is(err, ErrBadgeAlreadyEarned) {
		t.Fatalf("expected ErrBadgeAlreadyEarned for unsynced earned day 2026-11-09, got %v", err)
	}
	if ac := env.walletAC(t, studentID); ac != 40 {
		t.Fatalf("wallet mutated on rejected recovery: got %d, want 40", ac)
	}

	// 4. Calendar reconciles and persists all tiers 1..4 into phase2_state.
	cards, err := svc.GetMonthlyBadges(ctx, studentID, "Asia/Jakarta", "2026-11", "en")
	if err != nil {
		t.Fatalf("GetMonthlyBadges synced: %v", err)
	}
	wantTiers := map[string]int{
		"2026-11-01": BadgeTierLocked,
		"2026-11-02": BadgeTierBronze,
		"2026-11-03": BadgeTierSilver,
		"2026-11-04": BadgeTierGold,
		"2026-11-05": BadgeTierGold,
		"2026-11-06": BadgeTierGold,
		"2026-11-07": BadgeTierHolographic,
		"2026-11-08": BadgeTierHolographic,
		"2026-11-09": BadgeTierBronze,
	}
	for dt, want := range wantTiers {
		dayIdx := 0
		if _, err := fmt.Sscanf(dt, "2026-11-%02d", &dayIdx); err != nil {
			t.Fatal(err)
		}
		if got := cards[dayIdx-1].Tier; got != want {
			t.Fatalf("day %s tier = %d (%s); want %d (%s)", dt, got, cards[dayIdx-1].TierName, want, tierName(want, "en"))
		}
	}

	// 5. Direct AwardBadge monotonic upgrades: 1 -> 2 -> 4, ignoring downgrade 4 -> 2.
	if c, err := svc.AwardBadge(ctx, studentID, "Asia/Jakarta", "2026-11-10", BadgeTierBronze, "en"); err != nil || c.Tier != BadgeTierBronze {
		t.Fatalf("AwardBadge 1: card=%+v err=%v", c, err)
	}
	if c, err := svc.AwardBadge(ctx, studentID, "Asia/Jakarta", "2026-11-10", BadgeTierSilver, "en"); err != nil || c.Tier != BadgeTierSilver {
		t.Fatalf("AwardBadge 2: card=%+v err=%v", c, err)
	}
	if c, err := svc.AwardBadge(ctx, studentID, "Asia/Jakarta", "2026-11-10", BadgeTierHolographic, "en"); err != nil || c.Tier != BadgeTierHolographic {
		t.Fatalf("AwardBadge 4: card=%+v err=%v", c, err)
	}
	if c, err := svc.AwardBadge(ctx, studentID, "Asia/Jakarta", "2026-11-10", BadgeTierSilver, "en"); err != nil || c.Tier != BadgeTierHolographic {
		t.Fatalf("AwardBadge downgrade must keep 4: card=%+v err=%v", c, err)
	}

	// 6. Recovery rejects invalid, future, today, too-old, and already-earned dates without debiting.
	for _, tc := range []struct {
		date string
		want error
	}{
		{"2026-11-31", ErrInvalidBadgeDate},
		{"2026-11-21", ErrBadgeDateFuture},
		{"2026-11-20", ErrBadgeDateNotMissed},
		{"2026-09-30", ErrBadgeDateTooOld},
		{"2026-11-03", ErrBadgeAlreadyEarned},
	} {
		if _, err := svc.RecoverMissedBadge(ctx, studentID, "Asia/Jakarta", tc.date, "en"); !errors.Is(err, tc.want) {
			t.Fatalf("RecoverMissedBadge(%s) err=%v; want %v", tc.date, err, tc.want)
		}
	}
	if ac := env.walletAC(t, studentID); ac != 40 {
		t.Fatalf("wallet debited on invalid recovery attempts: got %d, want 40", ac)
	}

	// 7. Concurrent recovery retries across two service instances are atomic and debit 20 AC once.
	svcPeer := NewServiceWithPG(env.pool, ledger)
	svcPeer.SetClockForTest(func() time.Time { return fixedNow })
	var wg sync.WaitGroup
	recErrs := make(chan error, 5)
	for i := 0; i < 5; i++ {
		wg.Add(1)
		s := svc
		if i%2 == 1 {
			s = svcPeer
		}
		go func(target *Service) {
			defer wg.Done()
			card, err := target.RecoverMissedBadge(ctx, studentID, "Asia/Jakarta", "2026-11-15", "en")
			if err != nil {
				recErrs <- err
				return
			}
			if card.Tier != BadgeTierBronze || card.Date != "2026-11-15" {
				recErrs <- fmt.Errorf("unexpected recovered card: %+v", card)
			}
		}(s)
	}
	wg.Wait()
	close(recErrs)
	for err := range recErrs {
		t.Fatalf("concurrent recovery error: %v", err)
	}
	if ac := env.walletAC(t, studentID); ac != 20 {
		t.Fatalf("expected 20 AC remaining after idempotent recovery, got %d", ac)
	}
	if cnt := env.badgeRecoveryTxCount(t, studentID); cnt != 1 {
		t.Fatalf("expected exactly 1 BADGE_RECOVERY tx, got %d", cnt)
	}

	// 8. Second valid recovery spends the last 20 AC; third rolls back atomically on insufficient funds.
	if c, err := svc.RecoverMissedBadge(ctx, studentID, "Asia/Jakarta", "2026-10-31", "id"); err != nil || c.Tier != BadgeTierBronze {
		t.Fatalf("previous-month recovery failed: card=%+v err=%v", c, err)
	}
	if ac := env.walletAC(t, studentID); ac != 0 {
		t.Fatalf("expected 0 AC after 2nd recovery, got %d", ac)
	}
	if _, err := svc.RecoverMissedBadge(ctx, studentID, "Asia/Jakarta", "2026-11-16", "en"); !errors.Is(err, economy.ErrInsufficientFunds) {
		t.Fatalf("expected ErrInsufficientFunds on 3rd recovery, got %v", err)
	}
	if ac := env.walletAC(t, studentID); ac != 0 {
		t.Fatalf("expected 0 AC after rolled-back recovery, got %d", ac)
	}

	// 9. Verify persisted JSON doc directly in phase2_state contains buddy + all tiers 1..4 + recovered markers.
	var stored customizationProgressDoc
	if found, err := svc.store.Load(ctx, studentID, customizationProgressModule, &stored); err != nil || !found {
		t.Fatalf("expected customization_progress_v1 row: found=%t err=%v", found, err)
	}
	if stored.Buddy == nil || stored.Buddy.FullName != "Cosmic Nadia" {
		t.Fatalf("buddy config lost after badge updates: %+v", stored.Buddy)
	}
	if !stored.Recovered["2026-11-15"] || !stored.Recovered["2026-10-31"] || stored.Recovered["2026-11-16"] {
		t.Fatalf("unexpected recovered markers: %+v", stored.Recovered)
	}
	if stored.Badges["2026-11-16"] != 0 {
		t.Fatalf("rolled-back recovery persisted badge tier: %+v", stored.Badges)
	}

	// 10. Simulate process restart with a fresh service instance.
	restarted := NewServiceWithPG(env.pool, economy.NewPGLedger(env.pool))
	restarted.SetClockForTest(func() time.Time { return fixedNow })

	novAfter, err := restarted.GetMonthlyBadges(ctx, studentID, "Asia/Jakarta", "2026-11", "id")
	if err != nil {
		t.Fatalf("restarted GetMonthlyBadges 2026-11: %v", err)
	}
	expectAfter := map[string]int{
		"2026-11-01": BadgeTierLocked,
		"2026-11-02": BadgeTierBronze,
		"2026-11-03": BadgeTierSilver,
		"2026-11-04": BadgeTierGold,
		"2026-11-05": BadgeTierGold,
		"2026-11-06": BadgeTierGold,
		"2026-11-07": BadgeTierHolographic,
		"2026-11-08": BadgeTierHolographic,
		"2026-11-09": BadgeTierBronze,
		"2026-11-10": BadgeTierHolographic,
		"2026-11-15": BadgeTierBronze,
		"2026-11-16": BadgeTierLocked,
	}
	for dt, want := range expectAfter {
		dayIdx := 0
		if _, err := fmt.Sscanf(dt, "2026-11-%02d", &dayIdx); err != nil {
			t.Fatal(err)
		}
		if got := novAfter[dayIdx-1].Tier; got != want {
			t.Fatalf("after restart day %s tier = %d; want %d", dt, got, want)
		}
	}
	octAfter, err := restarted.GetMonthlyBadges(ctx, studentID, "Asia/Jakarta", "2026-10", "id")
	if err != nil || len(octAfter) != 31 || octAfter[30].Tier != BadgeTierBronze {
		t.Fatalf("after restart 2026-10-31 lost: len=%d err=%v card=%+v", len(octAfter), err, octAfter[30])
	}
	if gotBuddy := restarted.GetBuddy(ctx, studentID, "Nadia"); gotBuddy.FullName != "Cosmic Nadia" {
		t.Fatalf("after restart buddy lost: %+v", gotBuddy)
	}
}

func TestSaveBuddyPersistsShowcaseStudentLinkageAndHidesItPubliclyPG(t *testing.T) {
	env := newIsolatedPGTestEnv(t)
	before := snapshotPublicShowcase(t, env.adminPool)
	t.Cleanup(func() {
		assertPublicShowcaseUnchanged(t, env.adminPool, before)
	})
	ctx := context.Background()
	svc := NewServiceWithPG(env.pool, nil)
	studentID := env.createStudent(t, 0)
	if _, err := env.pool.Exec(ctx, `
		UPDATE student_wallets SET total_sp = 77 WHERE student_id = $1::uuid
	`, studentID); err != nil {
		t.Fatalf("set synthetic SP: %v", err)
	}
	cfg := AstroBuddyConfig{
		BodyShape: "star", ColorHex: "#22D3EE", HornsStyle: "halo",
		EyesStyle: "starry", MouthStyle: "smile", Adjective: "Cosmic",
	}
	if _, err := svc.SaveBuddy(ctx, studentID, "Nadia", cfg); err != nil {
		t.Fatalf("SaveBuddy: %v", err)
	}
	readRaw := func() []map[string]any {
		t.Helper()
		var raw []byte
		if err := env.pool.QueryRow(ctx, `SELECT payload FROM shared_state WHERE scope = $1 AND key = $2`, showcaseScope, showcaseKey).Scan(&raw); err != nil {
			t.Fatalf("read durable showcase: %v", err)
		}
		var entries []map[string]any
		if err := json.Unmarshal(raw, &entries); err != nil {
			t.Fatalf("decode durable showcase: %v", err)
		}
		return entries
	}
	findLinked := func(entries []map[string]any) map[string]any {
		t.Helper()
		matched := make([]map[string]any, 0)
		for _, e := range entries {
			if sid, _ := e["studentId"].(string); sid == studentID {
				matched = append(matched, e)
			}
		}
		if len(matched) != 1 {
			t.Fatalf("expected exactly one linked showcase entry, got %d: %+v", len(matched), entries)
		}
		return matched[0]
	}
	entry := findLinked(readRaw())
	if entry["maskedName"] != "Synthetic P." || entry["grade"] != float64(3) || entry["starPoints"] != float64(77) {
		t.Fatalf("unexpected persisted showcase entry: %+v", entry)
	}

	// Updating the buddy refreshes the same linked entry instead of duplicating it.
	if _, err := env.pool.Exec(ctx, `UPDATE student_wallets SET total_sp = 88 WHERE student_id = $1::uuid`, studentID); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.SaveBuddy(ctx, studentID, "Nadia", AstroBuddyConfig{
		BodyShape: "cube", ColorHex: "#FBBF24", HornsStyle: "antennae",
		EyesStyle: "bright", MouthStyle: "grin", Adjective: "Orbit",
	}); err != nil {
		t.Fatalf("second SaveBuddy: %v", err)
	}
	entry = findLinked(readRaw())
	if entry["starPoints"] != float64(88) {
		t.Fatalf("refresh did not update linked entry: %+v", entry)
	}

	// Persisted linkage must not contain raw child first name or email PII.
	rawLinked, err := json.Marshal(entry)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(rawLinked), "Nadia") {
		t.Fatalf("persisted showcase linkage leaked raw first name: %s", rawLinked)
	}
	if buddy, ok := entry["buddy"].(map[string]any); !ok || strings.Contains(fmt.Sprint(buddy["fullName"]), "Nadia") {
		t.Fatalf("persisted showcase buddy leaked raw first name: %+v", entry)
	}

	// Public showcase DTO must not expose studentId or raw first name PII.
	public, err := svc.GetShowcase(ctx, 3)
	if err != nil {
		t.Fatalf("GetShowcase: %v", err)
	}
	if len(public) != 1 || public[0].MaskedName != "Synthetic P." || public[0].StarPoints != 88 {
		t.Fatalf("unexpected public showcase: %+v", public)
	}
	publicJSON, err := json.Marshal(public)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(publicJSON), "Nadia") {
		t.Fatalf("public showcase leaked raw first name: %s", publicJSON)
	}
	if json.Valid(publicJSON) && len(publicJSON) > 0 && string(publicJSON) != "" {
		// encoding/json on the public struct cannot emit studentId.
		var decoded []map[string]any
		if err := json.Unmarshal(publicJSON, &decoded); err != nil {
			t.Fatal(err)
		}
		for _, e := range decoded {
			if _, ok := e["studentId"]; ok {
				t.Fatalf("public showcase leaked studentId: %s", publicJSON)
			}
		}
	}
}

func TestSaveBuddyRejectsCorruptedShowcaseSharedStatePG(t *testing.T) {
	env := newIsolatedPGTestEnv(t)
	before := snapshotPublicShowcase(t, env.adminPool)
	t.Cleanup(func() {
		assertPublicShowcaseUnchanged(t, env.adminPool, before)
	})
	ctx := context.Background()
	studentID := env.createStudent(t, 0)
	if _, err := env.pool.Exec(ctx, `
		INSERT INTO shared_state (scope, key, payload)
		VALUES ($1, $2, '{"corrupted":true}'::jsonb)
	`, showcaseScope, showcaseKey); err != nil {
		t.Fatalf("seed corrupted showcase payload: %v", err)
	}
	svc := NewServiceWithPG(env.pool, nil)
	_, err := svc.SaveBuddy(ctx, studentID, "Nadia", AstroBuddyConfig{
		BodyShape: "star", ColorHex: "#22D3EE", HornsStyle: "halo",
		EyesStyle: "starry", MouthStyle: "smile", Adjective: "Cosmic",
	})
	if err == nil || !strings.Contains(err.Error(), "decode showcase entries") {
		t.Fatalf("SaveBuddy should fail on corrupted showcase shared_state, got err=%v", err)
	}
	var raw []byte
	if err := env.pool.QueryRow(ctx, `SELECT payload FROM shared_state WHERE scope = $1 AND key = $2`, showcaseScope, showcaseKey).Scan(&raw); err != nil {
		t.Fatalf("read corrupted showcase payload: %v", err)
	}
	if !strings.Contains(string(raw), `"corrupted"`) {
		t.Fatalf("corrupted showcase payload was overwritten: %s", raw)
	}
}

func TestDaysBeforeTheStudentStartedAreNotForSalePG(t *testing.T) {
	env := newIsolatedPGTestEnv(t)
	ctx := context.Background()
	svc := NewServiceWithPG(env.pool, economy.NewPGLedger(env.pool))
	svc.SetClockForTest(func() time.Time { return time.Date(2026, 12, 31, 3, 0, 0, 0, time.UTC) })

	// Without activity the first day is the day the account was made: 23 December in Jakarta.
	fresh := env.createStudent(t, 40)
	if _, err := env.pool.Exec(ctx, `UPDATE student_profiles SET created_at = $2 WHERE id = $1::uuid`,
		fresh, time.Date(2026, 12, 22, 18, 0, 0, 0, time.UTC)); err != nil {
		t.Fatal(err)
	}
	// A child imported by a school can have an account long before the first activity.
	active := env.createStudent(t, 40)
	if _, err := env.pool.Exec(ctx, `UPDATE student_profiles SET created_at = $2 WHERE id = $1::uuid`,
		active, time.Date(2026, 11, 1, 3, 0, 0, 0, time.UTC)); err != nil {
		t.Fatal(err)
	}
	if _, err := env.pool.Exec(ctx, `
		INSERT INTO currency_transactions (student_id, subject_id, currency, delta, balance_after, source_type, source_id, idempotency_key, created_at)
		VALUES ($1::uuid, $2::uuid, 'SP', 1, 1, 'TRAINING', 'first', 'first-activity-active', $3)
	`, active, env.mathSubjectID, time.Date(2026, 12, 22, 18, 0, 0, 0, time.UTC)); err != nil {
		t.Fatal(err)
	}

	students := map[string]string{"new account": fresh, "first activity": active}
	// Activity without a reward leaves no transaction; the first transaction here is from the 28th.
	for name, stmt := range map[string]string{
		"practice without points": `INSERT INTO student_weekly_progress (student_id, local_date) VALUES ($1::uuid, '2026-12-23')`,
		"brain galaxy game":       `INSERT INTO brain_galaxy_game_sessions (student_id, local_date) VALUES ($1::uuid, '2026-12-23')`,
		"super nova with zero": `INSERT INTO phase2_state (student_id, module, payload)
			VALUES ($1::uuid, 'supernova_progress_v1', '{"history":[{"recordedAt":""},{"recordedAt":"2026-02-31"},{"recordedAt":"0001-01-01T00:00:00Z"},{},{"score":0,"recordedAt":"2026-12-22T18:00:00Z"}]}')`,
	} {
		id := env.createStudent(t, 40)
		students[name] = id
		if _, err := env.pool.Exec(ctx, `UPDATE student_profiles SET created_at = '2026-11-01T03:00:00Z' WHERE id = $1::uuid`, id); err != nil {
			t.Fatal(err)
		}
		if _, err := env.pool.Exec(ctx, stmt, id); err != nil {
			t.Fatal(err)
		}
		if _, err := env.pool.Exec(ctx, `
			INSERT INTO currency_transactions (student_id, subject_id, currency, delta, balance_after, source_type, source_id, idempotency_key, created_at)
			VALUES ($1::uuid, $2::uuid, 'SP', 1, 1, 'TRAINING', 'later', 'later-' || $1::text, '2026-12-28T03:00:00Z')
		`, id, env.mathSubjectID); err != nil {
			t.Fatal(err)
		}
	}

	for name, studentID := range students {
		t.Run(name, func(t *testing.T) {
			states := badgeStates(t, svc, studentID, "Asia/Jakarta", "2026-12")
			for date, want := range map[string]string{
				"2026-12-01": BadgeStateNotStarted, "2026-12-22": BadgeStateNotStarted,
				"2026-12-23": BadgeStateRecoverable, "2026-12-31": BadgeStateToday,
			} {
				if states[date] != want {
					t.Errorf("%s = %q, want %q", date, states[date], want)
				}
			}
			if _, err := svc.RecoverMissedBadge(ctx, studentID, "Asia/Jakarta", "2026-12-22", "id"); !errors.Is(err, ErrBadgeBeforeStart) {
				t.Errorf("recover the day before the start: err = %v, want ErrBadgeBeforeStart", err)
			}
			if ac := env.walletAC(t, studentID); ac != 40 {
				t.Errorf("wallet = %d AC after the refusal, want 40", ac)
			}
			if _, err := svc.RecoverMissedBadge(ctx, studentID, "Asia/Jakarta", "2026-12-23", "id"); err != nil {
				t.Errorf("recover the first day: %v", err)
			}
		})
	}
}

func TestOneBadSuperNovaDateKeepsTheOthersPG(t *testing.T) {
	env := newIsolatedPGTestEnv(t)
	ctx := context.Background()
	svc := NewServiceWithPG(env.pool, economy.NewPGLedger(env.pool))
	svc.SetClockForTest(func() time.Time { return time.Date(2026, 12, 31, 3, 0, 0, 0, time.UTC) })
	tierWith := func(history string) int {
		t.Helper()
		id := env.createStudent(t, 0)
		if _, err := env.pool.Exec(ctx, `
			INSERT INTO daily_orbit_sessions (student_id, subject_id, local_date, tier, questions_json, correct_count, completed_at)
			VALUES ($1::uuid, $2::uuid, '2026-12-30', 'ELEMENTARY', '{"completedCount":10}', 5, NOW())
		`, id, env.mathSubjectID); err != nil {
			t.Fatal(err)
		}
		if _, err := env.pool.Exec(ctx, `INSERT INTO phase2_state (student_id, module, payload) VALUES ($1::uuid, 'supernova_progress_v1', $2::jsonb)`, id, history); err != nil {
			t.Fatal(err)
		}
		cards, err := svc.GetMonthlyBadges(ctx, id, "Asia/Jakarta", "2026-12", "id")
		if err != nil {
			t.Fatal(err)
		}
		for _, c := range cards {
			if c.Date == "2026-12-30" {
				return c.Tier
			}
		}
		t.Fatal("no card for 30 December")
		return 0
	}
	const played = `{"score":0,"recordedAt":"2026-12-30T05:00:00Z"}`
	without, with := tierWith(`{"history":[]}`), tierWith(`{"history":[`+played+`]}`)
	if with <= without {
		t.Fatalf("a Super Nova game doesn't raise the tier: %d to %d", without, with)
	}
	if got := tierWith(`{"history":[{"recordedAt":"broken"},` + played + `]}`); got != with {
		t.Errorf("tier beside a broken entry = %d, want %d", got, with)
	}
}
