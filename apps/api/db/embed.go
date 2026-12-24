package dbmigrations

import (
	"context"
	"database/sql"
	"embed"
	"fmt"

	"github.com/pressly/goose/v3"
)

//go:embed migrations/*.sql
var MigrationsFS embed.FS

// Up applies all embedded goose SQL migrations against the provided sql.DB handle.
func Up(ctx context.Context, db *sql.DB) error {
	goose.SetBaseFS(MigrationsFS)
	if err := goose.SetDialect("postgres"); err != nil {
		return fmt.Errorf("set goose dialect: %w", err)
	}
	// Parallel feature branches can merge migrations with timestamps earlier
	// than an already-applied version (e.g. VPS already at 202612230301 before
	// 202612230101/202612230201 merged). WithAllowMissing applies those pending
	// disjoint migrations cleanly without rewriting history.
	if err := goose.UpContext(ctx, db, "migrations", goose.WithAllowMissing()); err != nil {
		return fmt.Errorf("run goose migrations: %w", err)
	}
	return nil
}
