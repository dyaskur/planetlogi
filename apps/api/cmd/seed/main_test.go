package main

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"os"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/dyaskur/planetlogi/apps/api/internal/config"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/school"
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

func TestSeedStoresCuratedHeuristicCodesPG(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL not set; skipping curated heuristic seed test")
	}
	ctx := context.Background()
	pool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)

	// The seed looks for content relative to apps/api, where the CLI runs.
	t.Chdir("../..")
	path, ok := resolveContentFile("content/questions/g1-g6-curated-pack.json")
	if !ok {
		t.Fatal("curated pack not found")
	}
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	var pack struct {
		Questions []struct {
			Code          string `json:"code"`
			HeuristicCode string `json:"heuristicCode"`
		} `json:"questions"`
	}
	if err := json.Unmarshal(raw, &pack); err != nil {
		t.Fatal(err)
	}

	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	seed := func() {
		t.Helper()
		if err := seedCore(ctx, pool, config.Config{AppEnv: "development"}, logger); err != nil {
			t.Fatalf("seedCore: %v", err)
		}
	}
	seed()
	// A reseed must correct outdated codes and clear removed ones.
	if _, err := pool.Exec(ctx, `UPDATE questions SET heuristic_code = 'STALE' WHERE kind = 'STATIC'`); err != nil {
		t.Fatal(err)
	}
	seed()

	withCode := 0
	for _, q := range pack.Questions {
		var got *string
		if err := pool.QueryRow(ctx, `SELECT heuristic_code FROM questions WHERE code = $1`, q.Code).Scan(&got); err != nil {
			t.Fatalf("%s: %v", q.Code, err)
		}
		if q.HeuristicCode == "" {
			if got != nil {
				t.Errorf("%s: heuristic_code = %q, want NULL", q.Code, *got)
			}
			continue
		}
		withCode++
		if got == nil || *got != q.HeuristicCode {
			t.Errorf("%s: heuristic_code = %v, want %q", q.Code, got, q.HeuristicCode)
		}
	}
	if withCode == 0 {
		t.Fatal("curated pack has no heuristic codes")
	}
}

// A database seeded before a question moved to another skill must follow the
// pack on the next seed, without replacing the row that attempts point to.
func TestReseedMovesQuestionsToTheirCurrentSkillPG(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL not set; skipping reseed skill test")
	}
	ctx := context.Background()
	pool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)

	// The seed looks for content relative to apps/api, where the CLI runs.
	t.Chdir("../..")
	path, ok := resolveContentFile("content/questions/g1-g6-curated-pack.json")
	if !ok {
		t.Fatal("curated pack not found")
	}
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	var pack struct {
		Questions []struct {
			Code      string `json:"code"`
			SkillCode string `json:"skillCode"`
			Stem      struct {
				EN string `json:"en"`
			} `json:"stem"`
		} `json:"questions"`
	}
	if err := json.Unmarshal(raw, &pack); err != nil {
		t.Fatal(err)
	}
	if len(pack.Questions) == 0 {
		t.Fatal("curated pack is empty")
	}

	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	seed := func() {
		t.Helper()
		if err := seedCore(ctx, pool, config.Config{AppEnv: "development"}, logger); err != nil {
			t.Fatalf("seedCore: %v", err)
		}
	}
	type row struct{ id, skill, stem string }
	load := func() map[string]row {
		t.Helper()
		rows, err := pool.Query(ctx, `
			SELECT q.code, q.id::text, s.canonical_code, COALESCE(q.translations->'stem'->>'en', '')
			FROM questions q JOIN skills s ON s.id = q.skill_id
			WHERE q.kind = 'STATIC'
		`)
		if err != nil {
			t.Fatal(err)
		}
		defer rows.Close()
		out := make(map[string]row)
		for rows.Next() {
			var code string
			var r row
			if err := rows.Scan(&code, &r.id, &r.skill, &r.stem); err != nil {
				t.Fatal(err)
			}
			out[code] = r
		}
		if err := rows.Err(); err != nil {
			t.Fatal(err)
		}
		return out
	}

	seed()
	// Put every question back on one old skill with an old text.
	oldSkill := pack.Questions[0].SkillCode
	if _, err := pool.Exec(ctx, `
		UPDATE questions
		SET skill_id = (SELECT id FROM skills WHERE canonical_code = $1 LIMIT 1),
		    translations = '{"stem": {"en": "old question"}}'::jsonb
		WHERE kind = 'STATIC'
	`, oldSkill); err != nil {
		t.Fatal(err)
	}
	const oldName = "old skill name"
	if _, err := pool.Exec(ctx, `UPDATE skills SET translations = jsonb_build_object('en', $1::text) WHERE canonical_code = $2`, oldName, oldSkill); err != nil {
		t.Fatal(err)
	}
	before := load()
	seed()
	after := load()

	var name string
	if err := pool.QueryRow(ctx, `SELECT COALESCE(translations->>'en', '') FROM skills WHERE canonical_code = $1`, oldSkill).Scan(&name); err != nil {
		t.Fatal(err)
	}
	if name == "" || name == oldName {
		t.Errorf("skill %s: name = %q after reseed, want the name from the curricula file", oldSkill, name)
	}

	moved := 0
	for _, q := range pack.Questions {
		got, ok := after[q.Code]
		if !ok {
			t.Errorf("%s: missing after reseed", q.Code)
			continue
		}
		if got.skill != q.SkillCode {
			t.Errorf("%s: skill = %q, want %q", q.Code, got.skill, q.SkillCode)
		}
		if got.stem != q.Stem.EN {
			t.Errorf("%s: stem = %q, want %q", q.Code, got.stem, q.Stem.EN)
		}
		if got.id != before[q.Code].id {
			t.Errorf("%s: row id changed on reseed", q.Code)
		}
		if q.SkillCode != oldSkill {
			moved++
		}
	}
	if moved == 0 {
		t.Fatal("no question changed skill, so the test proves nothing")
	}
}

func TestSeedLegacyCutoverBindsDemoTeacherAfterCoreSeedPG(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL not set; skipping seed legacy cutover ordering test")
	}
	ctx := context.Background()
	pool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)

	tag := uuid.NewString()[:8]
	legacySchoolName := "Legacy Seed School " + tag
	legacyClassID := "legacy-seed-class-" + tag
	cleanupLegacy := func() {
		bg := context.Background()
		_, _ = pool.Exec(bg, `DELETE FROM shared_state WHERE scope = 'school_portal' AND key = 'state_v1'`)
		_, _ = pool.Exec(bg, `DELETE FROM school_legacy_cutover WHERE scope = 'school_portal' AND key = 'state_v1'`)
		_, _ = pool.Exec(bg, `DELETE FROM schools WHERE LOWER(name) = LOWER($1)`, legacySchoolName)
	}
	resetDemoStaffState(t, pool)
	cleanupLegacy()
	t.Cleanup(func() {
		cleanupLegacy()
		resetDemoStaffState(t, pool)
	})

	payload := map[string]any{
		"classes": map[string]any{
			legacyClassID: map[string]any{
				"id":           legacyClassID,
				"schoolName":   legacySchoolName,
				"name":         "5-Legacy",
				"grade":        5,
				"teacherId":    "teacher-1",
				"academicYear": 2026,
				"students":     []map[string]any{},
			},
		},
		"assignments": map[string]any{},
		"rollovers":   map[string]any{},
	}
	raw, err := json.Marshal(payload)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `
		INSERT INTO shared_state (scope, key, payload)
		VALUES ('school_portal', 'state_v1', $1::jsonb)
		ON CONFLICT (scope, key) DO UPDATE SET payload = EXCLUDED.payload, updated_at = NOW()
	`, raw); err != nil {
		t.Fatalf("seed legacy shared_state: %v", err)
	}

	t.Setenv("SEED_DEMO_STAFF", "true")
	cfg := config.Config{AppEnv: "development"}
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	if err := runSeedPipeline(ctx, pool, cfg, logger); err != nil {
		t.Fatalf("runSeedPipeline: %v", err)
	}

	var teacherExists bool
	if err := pool.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM user_accounts WHERE id = $1::uuid AND role = 'TEACHER')`, school.DemoTeacherUUID).Scan(&teacherExists); err != nil {
		t.Fatal(err)
	}
	if !teacherExists {
		t.Fatalf("seed pipeline must create demo teacher before legacy cutover")
	}

	var schoolID string
	if err := pool.QueryRow(ctx, `SELECT id::text FROM schools WHERE LOWER(name) = LOWER($1)`, legacySchoolName).Scan(&schoolID); err != nil {
		t.Fatalf("legacy school not materialized: %v", err)
	}
	assertBoundTeacher := func() {
		t.Helper()
		var teacherID string
		if err := pool.QueryRow(ctx, `
			SELECT COALESCE(teacher_id::text, '')
			FROM classrooms
			WHERE school_id = $1::uuid AND name = '5-Legacy'
		`, schoolID).Scan(&teacherID); err != nil {
			t.Fatalf("legacy classroom not materialized: %v", err)
		}
		if teacherID != school.DemoTeacherUUID {
			t.Fatalf("legacy classroom teacher_id = %q, want DemoTeacherUUID %s", teacherID, school.DemoTeacherUUID)
		}
	}
	assertBoundTeacher()

	// Existing cutover markers from older ordering must still reconcile a missing binding.
	if _, err := pool.Exec(ctx, `UPDATE classrooms SET teacher_id = NULL WHERE school_id = $1::uuid`, schoolID); err != nil {
		t.Fatal(err)
	}
	if err := runSeedPipeline(ctx, pool, cfg, logger); err != nil {
		t.Fatalf("rerun runSeedPipeline: %v", err)
	}
	assertBoundTeacher()

	var summaryRaw []byte
	if err := pool.QueryRow(ctx, `
		SELECT summary FROM school_legacy_cutover WHERE scope = 'school_portal' AND key = 'state_v1'
	`).Scan(&summaryRaw); err != nil {
		t.Fatalf("cutover marker missing: %v", err)
	}
	var summary map[string]any
	if err := json.Unmarshal(summaryRaw, &summary); err != nil {
		t.Fatal(err)
	}
	if summary["schools"] != float64(1) || summary["classrooms"] != float64(1) {
		t.Fatalf("unexpected cutover summary: %s", fmt.Sprintf("%v", summary))
	}
}

func TestParseMultiNumericRule(t *testing.T) {
	cases := []struct {
		raw      string
		wantKeys []string
		wantVals map[string]string
	}{
		{
			raw:      "area=168; perimeter=100",
			wantKeys: []string{"area", "perimeter"},
			wantVals: map[string]string{"area": "168", "perimeter": "100"},
		},
		{
			raw:      " x = 3 ;  y = 4 ; ",
			wantKeys: []string{"x", "y"},
			wantVals: map[string]string{"x": "3", "y": "4"},
		},
		{
			raw:      "edge=5; face=25",
			wantKeys: []string{"edge", "face"},
			wantVals: map[string]string{"edge": "5", "face": "25"},
		},
	}
	for _, tc := range cases {
		parts, answers := parseMultiNumericRule(tc.raw)
		if len(parts) != len(tc.wantKeys) || len(answers) != len(tc.wantVals) {
			t.Fatalf("raw=%q: got parts=%v answers=%v", tc.raw, parts, answers)
		}
		for i, k := range tc.wantKeys {
			if parts[i]["key"] != k || parts[i]["label"] != k {
				t.Errorf("raw=%q part[%d]=%v, want key/label %q", tc.raw, i, parts[i], k)
			}
			if answers[k] != tc.wantVals[k] {
				t.Errorf("raw=%q answers[%q]=%q, want %q", tc.raw, k, answers[k], tc.wantVals[k])
			}
		}
	}
}
