package school_test

import (
	"io/fs"
	"strings"
	"testing"

	dbmigrations "github.com/AICSbench/planetlogi/apps/api/db"
)

func TestSchoolTeacherWorkflowMigrationsDownAreFailClosed(t *testing.T) {
	for _, name := range []string{
		"202612230201_school_teacher_workflows.sql",
		"202612240001_school_teacher_review_fixes.sql",
	} {
		t.Run(name, func(t *testing.T) {
			raw, err := fs.ReadFile(dbmigrations.MigrationsFS, "migrations/"+name)
			if err != nil {
				t.Fatalf("read embedded migration: %v", err)
			}
			parts := strings.Split(string(raw), "-- +goose Down")
			if len(parts) != 2 {
				t.Fatalf("expected exactly one goose Down section, got %d", len(parts)-1)
			}
			down := parts[1]
			upper := strings.ToUpper(down)
			if !strings.Contains(upper, "RAISE EXCEPTION") || !strings.Contains(down, "DO $$") {
				t.Fatalf("down section must fail closed with DO $$ RAISE EXCEPTION")
			}
			for _, forbidden := range []string{"DROP TABLE", "DROP COLUMN", "DROP INDEX", "ALTER TABLE", "DELETE FROM"} {
				if strings.Contains(upper, forbidden) {
					t.Fatalf("down section contains destructive statement %q; must preserve state/evidence", forbidden)
				}
			}
			if !strings.Contains(strings.ToLower(down), "forward-only") {
				t.Fatalf("down section must document forward-only recovery")
			}
		})
	}
}
