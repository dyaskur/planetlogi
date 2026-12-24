package main

import (
	"context"
	"io"
	"log/slog"
	"os"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/AICSbench/planetlogi/apps/api/internal/config"
	"github.com/AICSbench/planetlogi/apps/api/internal/modules/school"
)

func resetDemoStaffState(t *testing.T, pool *pgxpool.Pool) {
	t.Helper()
	ctx := context.Background()
	if _, err := pool.Exec(ctx, `UPDATE student_profiles SET classroom_id = NULL WHERE login_id = 'pilot1'`); err != nil {
		t.Fatalf("reset pilot classroom: %v", err)
	}
	if _, err := pool.Exec(ctx, `DELETE FROM classrooms WHERE id = $1::uuid`, school.DemoClassroomUUID); err != nil {
		t.Fatalf("reset demo classroom: %v", err)
	}
	if _, err := pool.Exec(ctx, `DELETE FROM school_memberships WHERE school_id = $1::uuid`, school.DemoSchoolUUID); err != nil {
		t.Fatalf("reset demo memberships: %v", err)
	}
	if _, err := pool.Exec(ctx, `
		DELETE FROM user_accounts
		WHERE LOWER(email) = ANY($1::text[])
	`, []string{"teacher@planetlogi.local", "admin@planetlogi.local", "schooladmin@planetlogi.local"}); err != nil {
		t.Fatalf("reset demo staff accounts: %v", err)
	}
}

func TestSeedDemoStaffInitializationGuardedByOptInAndNonProduction(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL not set; skipping seed demo initialization test")
	}
	ctx := context.Background()
	pool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	resetDemoStaffState(t, pool)
	t.Cleanup(func() { resetDemoStaffState(t, pool) })

	cases := []struct {
		name     string
		appEnv   string
		seedFlag string
		want     bool
	}{
		{name: "unset defaults off", appEnv: "development", seedFlag: "", want: false},
		{name: "explicit false", appEnv: "development", seedFlag: "false", want: false},
		{name: "opt-in non-production", appEnv: "development", seedFlag: "true", want: true},
		{name: "production blocks opt-in", appEnv: "production", seedFlag: "true", want: false},
	}
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			resetDemoStaffState(t, pool)
			t.Setenv("SEED_DEMO_STAFF", tc.seedFlag)
			cfg := config.Config{AppEnv: tc.appEnv}
			if err := seedCore(ctx, pool, cfg, logger); err != nil {
				t.Fatalf("seedCore: %v", err)
			}
			var schoolExists, parentExists, pilotExists bool
			if err := pool.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM schools WHERE id = $1::uuid)`, school.DemoSchoolUUID).Scan(&schoolExists); err != nil {
				t.Fatal(err)
			}
			if err := pool.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM user_accounts WHERE LOWER(email) = 'parent@planetlogi.local' AND role = 'PARENT')`).Scan(&parentExists); err != nil {
				t.Fatal(err)
			}
			if err := pool.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM student_profiles WHERE login_id = 'pilot1')`).Scan(&pilotExists); err != nil {
				t.Fatal(err)
			}
			if !schoolExists || !parentExists || !pilotExists {
				t.Fatalf("demo school/parent/pilot1 must always be seeded: school=%v parent=%v pilot=%v", schoolExists, parentExists, pilotExists)
			}

			var teacherExists, adminExists, schoolAdminExists bool
			if err := pool.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM user_accounts WHERE id = $1::uuid AND role = 'TEACHER')`, school.DemoTeacherUUID).Scan(&teacherExists); err != nil {
				t.Fatal(err)
			}
			if err := pool.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM user_accounts WHERE LOWER(email) = 'admin@planetlogi.local' AND role = 'ADMIN')`).Scan(&adminExists); err != nil {
				t.Fatal(err)
			}
			if err := pool.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM user_accounts WHERE LOWER(email) = 'schooladmin@planetlogi.local' AND role = 'SCHOOL_ADMIN')`).Scan(&schoolAdminExists); err != nil {
				t.Fatal(err)
			}
			var classroomExists, pilotEnrolled bool
			if err := pool.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM classrooms WHERE id = $1::uuid)`, school.DemoClassroomUUID).Scan(&classroomExists); err != nil {
				t.Fatal(err)
			}
			if err := pool.QueryRow(ctx, `
				SELECT EXISTS (
					SELECT 1 FROM student_profiles
					WHERE login_id = 'pilot1' AND classroom_id = $1::uuid
				)
			`, school.DemoClassroomUUID).Scan(&pilotEnrolled); err != nil {
				t.Fatal(err)
			}
			var membershipCount int
			if err := pool.QueryRow(ctx, `SELECT COUNT(*) FROM school_memberships WHERE school_id = $1::uuid`, school.DemoSchoolUUID).Scan(&membershipCount); err != nil {
				t.Fatal(err)
			}
			if teacherExists != tc.want || adminExists != tc.want || schoolAdminExists != tc.want ||
				classroomExists != tc.want || pilotEnrolled != tc.want || (membershipCount > 0) != tc.want {
				t.Fatalf("unexpected staff initialization for SEED_DEMO_STAFF=%q APP_ENV=%q: teacher=%v admin=%v schoolAdmin=%v classroom=%v pilotEnrolled=%v memberships=%d want=%v",
					tc.seedFlag, tc.appEnv, teacherExists, adminExists, schoolAdminExists, classroomExists, pilotEnrolled, membershipCount, tc.want)
			}
		})
	}
}
