package profile

import (
	"context"
	"errors"
	"os"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/dyaskur/planetlogi/apps/api/internal/modules/auth"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/braingalaxy"
)

func TestPostponeProfileCheckIsForStudents(t *testing.T) {
	svc := NewService(nil, nil, nil, false)
	if _, err := svc.PostponeProfileCheck(context.Background(), auth.Principal{ID: "p", Role: auth.RoleParent}); !errors.Is(err, ErrStudentOnly) {
		t.Fatalf("parent: err = %v, want ErrStudentOnly", err)
	}
}

func issue307Pool(t *testing.T) *pgxpool.Pool {
	t.Helper()
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL not set")
	}
	pool, err := pgxpool.New(context.Background(), dsn)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	return pool
}

func newStudent307(t *testing.T, pool *pgxpool.Pool) string {
	t.Helper()
	ctx := context.Background()
	suffix := time.Now().UTC().Format("150405.000000000")
	var parentID, studentID string
	if err := pool.QueryRow(ctx, `INSERT INTO user_accounts (role, email, password_hash, display_name)
		VALUES ('PARENT', $1, 'x', 'Parent') RETURNING id::text`, "p307-"+suffix+"@example.com").Scan(&parentID); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		_, _ = pool.Exec(context.Background(), `DELETE FROM student_profiles WHERE parent_account_id = $1::uuid`, parentID)
		_, _ = pool.Exec(context.Background(), `DELETE FROM user_accounts WHERE id = $1::uuid`, parentID)
	})
	if err := pool.QueryRow(ctx, `INSERT INTO student_profiles (parent_account_id, login_id, password_hash, first_name, masked_display_name, grade, crew_code)
		VALUES ($1::uuid, $2, 'x', 'Raka', 'Raka P.', 1, $3) RETURNING id::text`,
		parentID, "s307-"+suffix, suffix[len(suffix)-9:]).Scan(&studentID); err != nil {
		t.Fatal(err)
	}
	return studentID
}

func TestPostponedProfileCheckBelongsToTheAccountPG(t *testing.T) {
	pool := issue307Pool(t)
	ctx := context.Background()
	studentID := newStudent307(t, pool)
	res, err := NewServiceWithPG(pool, nil, nil, nil, false).PostponeProfileCheck(ctx, auth.Principal{ID: studentID, Role: auth.RoleStudent})
	if err != nil {
		t.Fatal(err)
	}
	if days := time.Until(res.ProfileCheckLaterUntil).Hours() / 24; days < 13.9 || days > 14.1 {
		t.Errorf("asks again in %.1f days, want 14", days)
	}

	// Another device reads the account itself.
	store := auth.NewPGStore(pool)
	p, err := store.FindByIDAndRole(ctx, studentID, auth.RoleStudent)
	if err != nil {
		t.Fatal(err)
	}
	if p.ProfileCheckLaterUntil == nil {
		t.Error("the account does not carry the date")
	}
	if p.HasActivity {
		t.Error("a new account has activity")
	}

	// A second device, or a retry, doesn't move the date.
	if _, err := pool.Exec(ctx, `UPDATE student_profiles SET profile_check_later_until = NOW() + interval '3 days' WHERE id = $1::uuid`, studentID); err != nil {
		t.Fatal(err)
	}
	again, err := NewServiceWithPG(pool, nil, nil, nil, false).PostponeProfileCheck(ctx, auth.Principal{ID: studentID, Role: auth.RoleStudent})
	if err != nil {
		t.Fatal(err)
	}
	if days := time.Until(again.ProfileCheckLaterUntil).Hours() / 24; days > 3.1 {
		t.Errorf("a repeated \"later\" asks again in %.1f days, want 3", days)
	}
	if _, err := pool.Exec(ctx, `INSERT INTO training_skill_stats (student_id, skill_code, recent_window_count) VALUES ($1::uuid, 'num-add-within-20', 1)`, studentID); err != nil {
		t.Fatal(err)
	}
	if p, err = store.FindByIDAndRole(ctx, studentID, auth.RoleStudent); err != nil || !p.HasActivity {
		t.Errorf("after one answer: hasActivity=%v err=%v", p.HasActivity, err)
	}
	if _, err := pool.Exec(ctx, `UPDATE student_profiles SET profile_check_later_until = NOW() - interval '1 minute' WHERE id = $1::uuid`, studentID); err != nil {
		t.Fatal(err)
	}
	if p, err = store.FindByIDAndRole(ctx, studentID, auth.RoleStudent); err != nil || p.ProfileCheckLaterUntil != nil {
		t.Errorf("after 14 days: until=%v err=%v, want nothing", p.ProfileCheckLaterUntil, err)
	}
}

func TestProfileShowsTheHoursOfTheGamePG(t *testing.T) {
	pool := issue307Pool(t)
	ctx := context.Background()
	studentID := newStudent307(t, pool)
	var schoolID string
	if err := pool.QueryRow(ctx, `SELECT id::text FROM schools LIMIT 1`).Scan(&schoolID); err != nil {
		t.Skipf("no seeded school: %v", err)
	}
	svc := NewServiceWithPG(pool, nil, nil, nil, false)
	game := braingalaxy.NewServiceWithPG(pool, nil)
	for _, tc := range []struct {
		school     any
		start, end string
		limited    bool
	}{
		{schoolID, "08:00", "20:00", true},
		{schoolID, "09:00", "17:00", false},
		{nil, "06:00", "22:00", false},
	} {
		if _, err := pool.Exec(ctx, `UPDATE student_profiles SET school_id = $2::uuid, brain_galaxy_window_start = $3::text::time, brain_galaxy_window_end = $4::text::time WHERE id = $1::uuid`,
			studentID, tc.school, tc.start, tc.end); err != nil {
			t.Fatal(err)
		}
		bundle, err := svc.loadBundlePG(ctx, studentID)
		if err != nil {
			t.Fatal(err)
		}
		hub, err := game.GetHubContext(ctx, studentID, "Asia/Jakarta", "id")
		if err != nil {
			t.Fatal(err)
		}
		got := bundle.Settings
		if got.BrainGalaxyOpenStart != hub.WindowStart || got.BrainGalaxyOpenEnd != hub.WindowEnd {
			t.Errorf("%+v: profile %s-%s, game %s-%s", tc, got.BrainGalaxyOpenStart, got.BrainGalaxyOpenEnd, hub.WindowStart, hub.WindowEnd)
		}
		if got.BrainGalaxyLimitedBySchool != tc.limited {
			t.Errorf("%+v: limited by school = %v", tc, got.BrainGalaxyLimitedBySchool)
		}
	}
}
