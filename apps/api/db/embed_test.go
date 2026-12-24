package dbmigrations

import (
	"context"
	"database/sql"
	"fmt"
	"net/url"
	"os"
	"testing"
	"time"

	_ "github.com/jackc/pgx/v5/stdlib"
	"github.com/pressly/goose/v3"
)

func TestUpAppliesMissingEarlierMigrationsPG(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL not set")
	}

	ctx := context.Background()
	adminDB, err := sql.Open("pgx", dsn)
	if err != nil {
		t.Fatalf("open admin db: %v", err)
	}

	// Run inside an isolated schema so we never wipe the seeded public schema
	// used by subsequent packages during `go test -race -p 1 ./...`.
	schemaName := fmt.Sprintf("goose_missing_test_%d", time.Now().UnixNano())
	if _, err := adminDB.ExecContext(ctx, fmt.Sprintf(`CREATE SCHEMA %s`, schemaName)); err != nil {
		_ = adminDB.Close()
		t.Fatalf("create temp schema: %v", err)
	}
	t.Cleanup(func() {
		_, _ = adminDB.ExecContext(context.Background(), fmt.Sprintf(`DROP SCHEMA IF EXISTS %s CASCADE`, schemaName))
		_ = adminDB.Close()
	})

	parsed, err := url.Parse(dsn)
	if err != nil {
		t.Fatalf("parse TEST_DATABASE_URL: %v", err)
	}
	q := parsed.Query()
	q.Set("search_path", schemaName)
	parsed.RawQuery = q.Encode()

	db, err := sql.Open("pgx", parsed.String())
	if err != nil {
		t.Fatalf("open isolated db: %v", err)
	}
	defer func() { _ = db.Close() }()
	db.SetMaxOpenConns(1)

	goose.SetBaseFS(MigrationsFS)
	if err := goose.SetDialect("postgres"); err != nil {
		t.Fatalf("set dialect: %v", err)
	}

	// Simulate VPS state: migrations applied cleanly through 202611280004,
	// then 202612230301 applied while 202612230101 and 202612230201 were not yet merged.
	if err := goose.UpToContext(ctx, db, "migrations", 202611280004); err != nil {
		t.Fatalf("apply up to 202611280004: %v", err)
	}
	raw, err := MigrationsFS.ReadFile("migrations/202612230301_admin_cms_durable.sql")
	if err != nil {
		t.Fatalf("read 202612230301: %v", err)
	}
	sqlText := string(raw)
	if idx := indexDown(sqlText); idx >= 0 {
		sqlText = sqlText[:idx]
	}
	if _, err := db.ExecContext(ctx, sqlText); err != nil {
		t.Fatalf("exec 202612230301: %v", err)
	}
	if _, err := db.ExecContext(ctx, `INSERT INTO goose_db_version (version_id, is_applied) VALUES (202612230301, TRUE)`); err != nil {
		t.Fatalf("record 202612230301: %v", err)
	}

	// Verify 0101 and 0201 are genuinely absent before calling Up.
	var missingCount int
	if err := db.QueryRowContext(ctx, `SELECT count(*) FROM goose_db_version WHERE version_id IN (202612230101, 202612230201)`).Scan(&missingCount); err != nil {
		t.Fatalf("count missing before: %v", err)
	}
	if missingCount != 0 {
		t.Fatalf("expected 0 rows for 0101/0201 before Up, got %d", missingCount)
	}

	// Now call production Up(): must succeed and apply 0101, 0201, and all subsequent migrations.
	if err := Up(ctx, db); err != nil {
		t.Fatalf("Up failed on out-of-order DB state: %v", err)
	}

	// Verify both previously missing migrations and latest migration are applied.
	for _, want := range []int64{202612230101, 202612230201, 202612230301, 202612230501, 202612240001, 202612240101, 202612240201} {
		var applied bool
		if err := db.QueryRowContext(ctx, `SELECT is_applied FROM goose_db_version WHERE version_id = $1`, want).Scan(&applied); err != nil {
			t.Fatalf("check version %d: %v", want, err)
		}
		if !applied {
			t.Fatalf("expected version %d to be applied", want)
		}
	}

	// Re-running Up() must remain idempotent.
	if err := Up(ctx, db); err != nil {
		t.Fatalf("second Up failed: %v", err)
	}
}

func indexDown(s string) int {
	const marker = "-- +goose Down"
	for i := 0; i+len(marker) <= len(s); i++ {
		if s[i:i+len(marker)] == marker {
			return i
		}
	}
	return -1
}
