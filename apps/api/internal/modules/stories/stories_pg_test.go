package stories

import (
	"context"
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

type isolatedStoryPGEnv struct {
	pool         *pgxpool.Pool
	quotedSchema string
}

func newIsolatedStoryPGEnv(t *testing.T) *isolatedStoryPGEnv {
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
	if err := adminPool.QueryRow(ctx, `SELECT 'stories_test_' || replace(gen_random_uuid()::text, '-', '')`).Scan(&schema); err != nil {
		t.Fatalf("generate isolated schema name: %v", err)
	}
	quotedSchema := pgx.Identifier{schema}.Sanitize()
	if _, err := adminPool.Exec(ctx, `CREATE SCHEMA `+quotedSchema); err != nil {
		t.Fatalf("create isolated schema: %v", err)
	}
	t.Cleanup(func() {
		dropCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		if _, err := adminPool.Exec(dropCtx, `DROP SCHEMA IF EXISTS `+quotedSchema+` CASCADE`); err != nil {
			t.Errorf("drop isolated schema: %v", err)
		}
	})

	ddl := []string{
		fmt.Sprintf(`CREATE TABLE %s.subjects (
			id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
			code TEXT NOT NULL UNIQUE
		)`, quotedSchema),
		fmt.Sprintf(`CREATE TABLE %s.student_profiles (
			id UUID PRIMARY KEY DEFAULT gen_random_uuid()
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
	}
	for _, stmt := range ddl {
		if _, err := adminPool.Exec(ctx, stmt); err != nil {
			t.Fatalf("exec DDL: %v\nSQL: %s", err, stmt)
		}
	}

	cfg, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		t.Fatalf("pgxpool.ParseConfig: %v", err)
	}
	delete(cfg.ConnConfig.RuntimeParams, "options")
	cfg.ConnConfig.RuntimeParams["search_path"] = quotedSchema
	cfg.AfterConnect = func(ctx context.Context, conn *pgx.Conn) error {
		_, err := conn.Exec(ctx, `SET search_path TO `+quotedSchema)
		return err
	}
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		t.Fatalf("pgxpool.NewWithConfig: %v", err)
	}
	t.Cleanup(pool.Close)

	return &isolatedStoryPGEnv{pool: pool, quotedSchema: quotedSchema}
}

func (e *isolatedStoryPGEnv) createStudent(t *testing.T, ac int64) string {
	t.Helper()
	var id string
	if err := e.pool.QueryRow(context.Background(), `INSERT INTO student_profiles DEFAULT VALUES RETURNING id::text`).Scan(&id); err != nil {
		t.Fatal(err)
	}
	if _, err := e.pool.Exec(context.Background(), `INSERT INTO student_wallets (student_id, astro_coins) VALUES ($1::uuid, $2)`, id, ac); err != nil {
		t.Fatal(err)
	}
	return id
}

func (e *isolatedStoryPGEnv) walletAC(t *testing.T, studentID string) int64 {
	t.Helper()
	var ac int64
	if err := e.pool.QueryRow(context.Background(), `SELECT astro_coins FROM student_wallets WHERE student_id = $1::uuid`, studentID).Scan(&ac); err != nil {
		t.Fatal(err)
	}
	return ac
}

func (e *isolatedStoryPGEnv) unlockTxCount(t *testing.T, studentID string) int {
	t.Helper()
	var cnt int
	if err := e.pool.QueryRow(context.Background(), `SELECT COUNT(*) FROM currency_transactions WHERE student_id = $1::uuid AND source_type = 'STORY_UNLOCK'`, studentID).Scan(&cnt); err != nil {
		t.Fatal(err)
	}
	return cnt
}

func TestStoriesAuthoredUnlockAndBookmarksPersistAcrossInstancesPG(t *testing.T) {
	env := newIsolatedStoryPGEnv(t)
	ctx := context.Background()
	ledger := economy.NewPGLedger(env.pool)

	svc1 := NewServiceWithPG(env.pool, ledger)
	svc2 := NewServiceWithPG(env.pool, ledger)
	readerID := env.createStudent(t, 25)
	otherID := env.createStudent(t, 20)

	_, chapters, err := parseStoryCatalog(embeddedStoryCatalog)
	if err != nil {
		t.Fatal(err)
	}
	var ch0, ch1 chapterDef
	for _, ch := range chapters {
		if ch.code == "terra_pebble-ch0" {
			ch0 = ch
		}
		if ch.code == "terra_pebble-ch1" {
			ch1 = ch
		}
	}

	// 1. Free opening chapter serves authored EN & ID pages on both instances.
	vEN, err := svc1.OpenChapter(ctx, readerID, "terra_pebble-ch0", "en")
	if err != nil || vEN.Pages[0].Text != ch0.pages[0].text.EN {
		t.Fatalf("svc1 opening EN mismatch: err=%v p1=%q", err, vEN.Pages[0].Text)
	}
	vID, err := svc2.OpenChapter(ctx, readerID, "terra_pebble-ch0", "id")
	if err != nil || vID.Pages[0].Text != ch0.pages[0].text.ID {
		t.Fatalf("svc2 opening ID mismatch: err=%v p1=%q", err, vID.Pages[0].Text)
	}

	// 2. Locked chapter rejects OpenChapter and BookmarkPage.
	if _, err := svc1.OpenChapter(ctx, readerID, "terra_pebble-ch1", "en"); !errors.Is(err, economy.ErrInsufficientFunds) {
		t.Fatalf("locked OpenChapter err = %v; want ErrInsufficientFunds", err)
	}
	if err := svc1.BookmarkPage(ctx, readerID, "terra_pebble-ch1", 4); !errors.Is(err, economy.ErrInsufficientFunds) {
		t.Fatalf("locked BookmarkPage err = %v; want ErrInsufficientFunds", err)
	}

	// 3. Concurrent UnlockChapter across two instances debits 20 AC exactly once.
	var wg sync.WaitGroup
	errs := make(chan error, 6)
	for i := 0; i < 6; i++ {
		wg.Add(1)
		target := svc1
		if i%2 == 1 {
			target = svc2
		}
		go func(s *Service) {
			defer wg.Done()
			v, unlockErr := s.UnlockChapter(ctx, readerID, "terra_pebble-ch1", "en")
			if unlockErr != nil {
				errs <- unlockErr
				return
			}
			if v.Pages[0].Text != ch1.pages[0].text.EN {
				errs <- fmt.Errorf("unexpected chapter 1 content: %q", v.Pages[0].Text)
			}
		}(target)
	}
	wg.Wait()
	close(errs)
	for e := range errs {
		t.Fatalf("concurrent unlock error: %v", e)
	}
	if ac := env.walletAC(t, readerID); ac != 5 {
		t.Fatalf("remaining AC = %d; want 5", ac)
	}
	if cnt := env.unlockTxCount(t, readerID); cnt != 1 {
		t.Fatalf("STORY_UNLOCK tx count = %d; want 1", cnt)
	}

	// 4. Insufficient AC on chapter 2 rolls back cleanly without unlocking or debiting.
	if _, err := svc2.UnlockChapter(ctx, readerID, "terra_pebble-ch2", "en"); !errors.Is(err, economy.ErrInsufficientFunds) {
		t.Fatalf("ch2 unlock with 5 AC err = %v; want ErrInsufficientFunds", err)
	}
	if ac := env.walletAC(t, readerID); ac != 5 {
		t.Fatalf("wallet mutated on failed ch2 unlock: got %d, want 5", ac)
	}
	if _, err := svc1.OpenChapter(ctx, readerID, "terra_pebble-ch2", "en"); !errors.Is(err, economy.ErrInsufficientFunds) {
		t.Fatalf("ch2 should remain locked after rollback: err=%v", err)
	}

	// 5. Bookmarks persist across process restart and remain isolated per student.
	if err := svc1.BookmarkPage(ctx, readerID, "terra_pebble-ch1", 7); err != nil {
		t.Fatalf("BookmarkPage ch1: %v", err)
	}
	svcRestart := NewServiceWithPG(env.pool, economy.NewPGLedger(env.pool))
	reopenedID, err := svcRestart.OpenChapter(ctx, readerID, "terra_pebble-ch1", "id")
	if err != nil {
		t.Fatalf("reopened ch1 ID: %v", err)
	}
	if reopenedID.LastPageRead != 7 || reopenedID.Pages[6].Text != ch1.pages[6].text.ID {
		t.Fatalf("after restart ch1: lastPage=%d p7=%q", reopenedID.LastPageRead, reopenedID.Pages[6].Text)
	}
	planets := svcRestart.ListPlanets(ctx, readerID, "en")
	foundCh1 := false
	for _, p := range planets {
		for _, ch := range p.Chapters {
			if ch.Code == "terra_pebble-ch1" {
				foundCh1 = true
				if !ch.Unlocked || ch.LastPageRead != 7 || ch.PageCount != 20 {
					t.Fatalf("unexpected ch1 summary after restart: %+v", ch)
				}
			}
		}
	}
	if !foundCh1 {
		t.Fatal("terra_pebble-ch1 missing from ListPlanets")
	}

	// Another student still sees ch1 locked and ch0 at page 1.
	if _, err := svcRestart.OpenChapter(ctx, otherID, "terra_pebble-ch1", "en"); !errors.Is(err, economy.ErrInsufficientFunds) {
		t.Fatalf("other student unexpectedly accessed ch1: err=%v", err)
	}
	otherCh0, err := svcRestart.OpenChapter(ctx, otherID, "terra_pebble-ch0", "en")
	if err != nil || otherCh0.LastPageRead != 1 {
		t.Fatalf("other student ch0 bookmark leaked: lastPage=%d err=%v", otherCh0.LastPageRead, err)
	}
}

func TestLegacyCompletionSurvivesReplayAndRestart(t *testing.T) {
	env := newIsolatedStoryPGEnv(t)
	ctx := t.Context()
	student := env.createStudent(t, 0)
	_, err := env.pool.Exec(ctx, `INSERT INTO phase2_state (student_id,module,payload) VALUES ($1,'stories_progress_v1','{"bookmarks":{"terra_pebble-ch0":20}}')`, student)
	if err != nil {
		t.Fatal(err)
	}
	svc := NewServiceWithPG(env.pool, nil)
	if err := svc.BookmarkPage(ctx, student, "terra_pebble-ch0", 1); err != nil {
		t.Fatal(err)
	}
	restarted := NewServiceWithPG(env.pool, nil)
	view, err := restarted.OpenChapter(ctx, student, "terra_pebble-ch0", "id")
	if err != nil || !view.Completed || view.LastPageRead != 1 {
		t.Fatalf("legacy replay: %+v, %v", view, err)
	}
}

func TestLegacyCompletionMigration(t *testing.T) {
	env := newIsolatedStoryPGEnv(t)
	ctx := t.Context()
	student := env.createStudent(t, 0)
	_, err := env.pool.Exec(ctx, `INSERT INTO phase2_state (student_id,module,payload) VALUES ($1,'stories_progress_v1','{"bookmarks":{"terra_pebble-ch0":20,"terra_pebble-ch1":7},"unlocked":{"terra_pebble-ch1":true}}')`, student)
	if err != nil {
		t.Fatal(err)
	}
	migration, err := os.ReadFile("../../../db/migrations/202612280401_stories_completion.sql")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := env.pool.Exec(ctx, strings.Split(string(migration), "-- +goose Down")[0]); err != nil {
		t.Fatal(err)
	}
	var completed bool
	if err := env.pool.QueryRow(ctx, `SELECT (payload->'completed'->>'terra_pebble-ch0')::boolean FROM phase2_state WHERE student_id=$1`, student).Scan(&completed); err != nil || !completed {
		t.Fatalf("backfill: %v, %v", completed, err)
	}
	svc := NewServiceWithPG(env.pool, nil)
	if err := svc.BookmarkPage(ctx, student, "terra_pebble-ch0", 1); err != nil {
		t.Fatal(err)
	}
	view, err := svc.OpenChapter(ctx, student, "terra_pebble-ch0", "en")
	if err != nil || !view.Completed || view.LastPageRead != 1 {
		t.Fatalf("replay: %+v, %v", view, err)
	}
}
