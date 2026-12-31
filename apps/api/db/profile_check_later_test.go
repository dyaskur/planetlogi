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

func TestProfileCheckBackfillLeavesInactiveStudentsAlonePG(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL not set")
	}
	ctx := context.Background()
	adminDB, err := sql.Open("pgx", dsn)
	if err != nil {
		t.Fatal(err)
	}
	schemaName := fmt.Sprintf("profile_check_test_%d", time.Now().UnixNano())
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
	if err := goose.UpToContext(ctx, db, "migrations", 202612310100); err != nil {
		t.Fatalf("apply the earlier migrations: %v", err)
	}
	var parentID string
	if err := db.QueryRowContext(ctx, `INSERT INTO user_accounts (role, email, password_hash, display_name)
		VALUES ('PARENT', 'profile-check@example.com', 'x', 'Parent') RETURNING id::text`).Scan(&parentID); err != nil {
		t.Fatal(err)
	}
	if _, err := db.ExecContext(ctx, `INSERT INTO subjects (code, translations, is_active) VALUES ('math', '{"en":"Math","id":"Matematika"}'::jsonb, TRUE)`); err != nil {
		t.Fatal(err)
	}
	students := map[string]bool{"inactive": false, "with-points": true, "with-streak": true, "with-xp": true, "with-scroll": true, "with-answers": true}
	ids := map[string]string{}
	for name := range students {
		var id string
		if err := db.QueryRowContext(ctx, `INSERT INTO student_profiles (parent_account_id, login_id, password_hash, first_name, masked_display_name, grade, crew_code)
			VALUES ($1::uuid, $2, 'x', 'Raka', 'Raka P.', 1, $3) RETURNING id::text`, parentID, name, fmt.Sprintf("CHECK%04d", len(ids))).Scan(&id); err != nil {
			t.Fatal(err)
		}
		ids[name] = id
	}
	for _, stmt := range []struct{ sql, id string }{
		{`INSERT INTO student_wallets (student_id) VALUES ($1::uuid)`, ids["inactive"]},
		{`INSERT INTO student_wallets (student_id, total_sp) VALUES ($1::uuid, 5)`, ids["with-points"]},
		{`INSERT INTO student_wallets (student_id, pilot_xp) VALUES ($1::uuid, 5)`, ids["with-xp"]},
		{`INSERT INTO student_wallets (student_id, total_star_scrolls) VALUES ($1::uuid, 1)`, ids["with-scroll"]},
		{`INSERT INTO training_skill_stats (student_id, skill_code, recent_window_count) VALUES ($1::uuid, 'num-add-within-20', 1)`, ids["with-answers"]},
		{`INSERT INTO student_streaks (student_id, subject_id, longest_streak) SELECT $1::uuid, id, 2 FROM subjects LIMIT 1`, ids["with-streak"]},
	} {
		if _, err := db.ExecContext(ctx, stmt.sql, stmt.id); err != nil {
			t.Fatal(err)
		}
	}
	if err := goose.UpToContext(ctx, db, "migrations", 202612310101); err != nil {
		t.Fatal(err)
	}
	for name, want := range students {
		var checked bool
		if err := db.QueryRowContext(ctx, `SELECT profile_checked_at IS NOT NULL FROM student_profiles WHERE id = $1::uuid`, ids[name]).Scan(&checked); err != nil {
			t.Fatal(err)
		}
		if checked != want {
			t.Errorf("%s: checked = %v, want %v", name, checked, want)
		}
	}
}
