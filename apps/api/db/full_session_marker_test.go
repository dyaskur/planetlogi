package dbmigrations

import (
	"context"
	"database/sql"
	"fmt"
	"net/url"
	"os"
	"testing"
	"time"

	"github.com/pressly/goose/v3"
)

func TestFullSessionMarkerBackfillPG(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL not set")
	}
	ctx := context.Background()
	adminDB, err := sql.Open("pgx", dsn)
	if err != nil {
		t.Fatal(err)
	}
	schemaName := fmt.Sprintf("full_session_test_%d", time.Now().UnixNano())
	if _, err := adminDB.ExecContext(ctx, `CREATE SCHEMA `+schemaName); err != nil {
		_ = adminDB.Close()
		t.Fatal(err)
	}
	t.Cleanup(func() {
		_, _ = adminDB.ExecContext(context.Background(), `DROP SCHEMA IF EXISTS `+schemaName+` CASCADE`)
		_ = adminDB.Close()
	})
	parsed, err := url.Parse(dsn)
	if err != nil {
		t.Fatal(err)
	}
	q := parsed.Query()
	q.Set("search_path", schemaName)
	parsed.RawQuery = q.Encode()
	db, err := sql.Open("pgx", parsed.String())
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = db.Close() }()
	db.SetMaxOpenConns(1)

	goose.SetBaseFS(MigrationsFS)
	if err := goose.SetDialect("postgres"); err != nil {
		t.Fatal(err)
	}
	if err := goose.UpToContext(ctx, db, "migrations", 202612280501); err != nil {
		t.Fatalf("apply the migrations before the marker: %v", err)
	}

	var parentID, studentID string
	if err := db.QueryRowContext(ctx, `
		INSERT INTO user_accounts (role, email, password_hash, display_name)
		VALUES ('PARENT', 'full-session@example.com', 'x', 'Parent')
		RETURNING id::text`).Scan(&parentID); err != nil {
		t.Fatal(err)
	}
	if err := db.QueryRowContext(ctx, `
		INSERT INTO student_profiles (parent_account_id, login_id, password_hash, first_name, masked_display_name, grade, crew_code)
		VALUES ($1::uuid, 'full-session', 'x', 'Raka', 'Raka P.', 1, 'FULLSESS1')
		RETURNING id::text`, parentID).Scan(&studentID); err != nil {
		t.Fatal(err)
	}

	const tenSlots = `{"1":true,"2":true,"3":true,"4":true,"5":true,"6":true,"7":true,"8":true,"9":true,"10":true}`
	cases := []struct {
		skill     string
		bestScore int
		answered  string // stored session payload, empty for no session
		want      bool
	}{
		{"scored", 7, "", true},
		{"zero-of-ten", 0, `{"answered":` + tenSlots + `}`, true},
		{"half-a-session", 0, `{"answered":{"1":true,"2":true,"3":true}}`, false},
		{"never-started", 0, `{"answered":null}`, false},
		{"other-modules-only", 0, "", false},
	}
	for i, tc := range cases {
		if _, err := db.ExecContext(ctx, `
			INSERT INTO training_skill_stats (student_id, skill_code, recent_results, recent_window_count, best_session_score)
			VALUES ($1::uuid, $2, '[false,false]'::jsonb, 2, $3)`, studentID, tc.skill, tc.bestScore); err != nil {
			t.Fatal(err)
		}
		if tc.answered == "" {
			continue
		}
		if _, err := db.ExecContext(ctx, `
			INSERT INTO training_practice_sessions (id, student_id, skill_code, grade, mode, seed, answered)
			VALUES ($1, $2::uuid, $3, 1, 'PRACTICE', 1, $4::jsonb)`, fmt.Sprintf("full-session-%d", i), studentID, tc.skill, tc.answered); err != nil {
			t.Fatal(err)
		}
	}

	if err := Up(ctx, db); err != nil {
		t.Fatalf("apply the marker: %v", err)
	}
	for _, tc := range cases {
		var got bool
		if err := db.QueryRowContext(ctx, `SELECT has_full_session FROM training_skill_stats WHERE student_id = $1::uuid AND skill_code = $2`, studentID, tc.skill).Scan(&got); err != nil {
			t.Fatal(err)
		}
		if got != tc.want {
			t.Errorf("%s: has_full_session = %v, want %v", tc.skill, got, tc.want)
		}
	}
}
