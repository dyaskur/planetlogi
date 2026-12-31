package leaderboards

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/economy"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestLeaderboardsTenThousandPilotsUnder50msAndMaskedPII(t *testing.T) {
	svc := NewService(economy.NewMemoryLedger())
	svc.SeedPilotsForBenchmark(10000)
	svc.mu.Lock()
	for i := range svc.pilots {
		if svc.pilots[i].StudentID == "pilot-00003" {
			svc.pilots[i].IsCurrent = true
		}
	}
	svc.mu.Unlock()

	challenges := svc.ListChallenges("en")
	if len(challenges) != 6 {
		t.Fatalf("expected 6 source-backed challenges, got %d", len(challenges))
	}

	start := time.Now()
	board := svc.GetBoard("pilot-00003", "Raka Pratama", 3, "HERO_OF_DAY", "NATIONAL", 0, "TOP50", "en")
	elapsed := time.Since(start)
	if elapsed > 50*time.Millisecond {
		t.Fatalf("leaderboard query over 10k pilots exceeded 50ms: %v", elapsed)
	}
	if len(board.Entries) != 50 {
		t.Fatalf("expected Top 50 entries, got %d", len(board.Entries))
	}
	for _, e := range board.Entries {
		parts := strings.Fields(e.MaskedName)
		if strings.Contains(e.MaskedName, "@") || len(parts) != 2 || len(parts[1]) != 2 || !strings.HasSuffix(parts[1], ".") {
			t.Fatalf("PII masking violation: %q", e.MaskedName)
		}
	}

	nearby := svc.GetBoard("pilot-00003", "Raka Pratama", 3, "HERO_OF_DAY", "NATIONAL", 0, "NEARBY", "id")
	if len(nearby.Entries) == 0 || len(nearby.Entries) > 11 {
		t.Fatalf("expected nearby +/-5 window (<=11 entries), got %d", len(nearby.Entries))
	}
}

func TestMaskNameProtectsSingleAndMultipleNames(t *testing.T) {
	cases := map[string]string{
		"Raka Pratama":  "Raka P.",
		"Alya élan":     "Alya É.",
		"Solo":          "S. P.",
		"Raka S.":       "Raka S.",
		"Raka":          "R. P.",
		"  ":            "Pilot P.",
		"maya@space.io": "M. P.",
		"0812345678 S.": "0. S.",
	}
	for input, want := range cases {
		if got := maskName(input); got != want {
			t.Errorf("maskName(%q) = %q, want %q", input, got, want)
		}
	}
}

func TestBonusGiftIdempotencyAndEvents(t *testing.T) {
	ctx := context.Background()
	ledger := economy.NewMemoryLedger(economy.Wallet{StudentID: "stu-gift", AstroCoins: 10})
	svc := NewService(ledger)

	// Fix the clock inside the Sunday Meteor window (Sunday 10:00 Asia/Jakarta)
	// so the window check is deterministic regardless of the real weekday.
	svc.SetClockForTest(func() time.Time {
		return time.Date(2026, 11, 29, 10, 0, 0, 0, time.FixedZone("WIB", 7*3600))
	})

	status, err := svc.ClaimBonusGift(ctx, "stu-gift", "Asia/Jakarta")
	if err != nil || !status.Claimed {
		t.Fatalf("first ClaimBonusGift failed: %v %+v", err, status)
	}
	probe, _ := ledger.Apply(ctx, economy.MutationRequest{
		StudentID:      "stu-gift",
		Currency:       economy.CurrencyAC,
		Delta:          1,
		SourceType:     "PROBE",
		IdempotencyKey: "gift-probe-1",
	})
	if probe.Wallet.AstroCoins != 10+DailyBonusGiftAC+1 {
		t.Fatalf("expected +%d AC from bonus gift, wallet=%d", DailyBonusGiftAC, probe.Wallet.AstroCoins)
	}

	if _, err := svc.ClaimBonusGift(ctx, "stu-gift", "Asia/Jakarta"); err != ErrAlreadyClaimedToday {
		t.Fatalf("expected ErrAlreadyClaimedToday on repeat claim, got %v", err)
	}

	mStart, err := svc.StartSundayMeteor(ctx, "stu-gift", 2, "Asia/Jakarta", "id")
	if err != nil {
		t.Fatalf("StartSundayMeteor: %v", err)
	}
	if len(mStart.Questions) != SundayMeteorCount {
		t.Fatalf("expected %d meteor questions, got %d", SundayMeteorCount, len(mStart.Questions))
	}
	res, err := svc.SubmitSundayMeteor(ctx, "stu-gift", mStart.SessionID, "Asia/Jakarta", "id", map[int]map[string]string{})
	if err != nil || res.Total != SundayMeteorCount {
		t.Fatalf("SubmitSundayMeteor failed: %v %+v", err, res)
	}

	// The one-session-per-day limit must reject a second session the same day.
	if _, err := svc.StartSundayMeteor(ctx, "stu-gift", 2, "Asia/Jakarta", "id"); err != ErrMeteorAlreadyDone {
		t.Fatalf("expected ErrMeteorAlreadyDone on second meteor session, got %v", err)
	}

	cr, err := svc.SubmitCreatorChallenge(ctx, "stu-gift", "Raka Pratama", 2, "Orbit Cookies", "Share 12 space cookies equally among 4 astronauts!")
	if err != nil {
		t.Fatalf("SubmitCreatorChallenge: %v", err)
	}
	if cr.AuthorMask != "Raka P." {
		t.Fatalf("expected masked author 'Raka P.', got %q", cr.AuthorMask)
	}
	if cr.Status != "PENDING" {
		t.Fatalf("expected pending moderation status, got %q", cr.Status)
	}
	// Pending child submissions must never appear in the public events hub.
	hub := svc.GetEventsHub("Asia/Jakarta", "en")
	for _, e := range hub.CreatorEntries {
		if e.ID == cr.ID {
			t.Fatalf("pending creator submission leaked into public creator entries")
		}
	}
}

func TestSundayMeteorGrade1UsesOnlySingleAnswerQuestions(t *testing.T) {
	ctx := context.Background()
	svc := NewService(economy.NewMemoryLedger(economy.Wallet{StudentID: "stu-meteor-g1"}))
	svc.SetClockForTest(func() time.Time {
		return time.Date(2026, 11, 29, 10, 0, 0, 0, time.FixedZone("WIB", 7*3600))
	})

	start, err := svc.StartSundayMeteor(ctx, "stu-meteor-g1", 1, "Asia/Jakarta", "en")
	if err != nil {
		t.Fatalf("StartSundayMeteor: %v", err)
	}
	if len(start.Questions) != SundayMeteorCount {
		t.Fatalf("expected %d meteor questions, got %d", SundayMeteorCount, len(start.Questions))
	}
	sess := svc.meteorSess[start.SessionID]
	if sess == nil || len(sess.templates) != SundayMeteorCount {
		t.Fatalf("expected persisted session with %d templates, got %+v", SundayMeteorCount, sess)
	}
	answers := make(map[int]map[string]string, SundayMeteorCount)
	for i, tpl := range sess.templates {
		if tpl == "g1_place_value_tens_ones" {
			t.Fatalf("multi-part template %s must be excluded from Sunday Meteor", tpl)
		}
		if len(start.Questions[i].Parts) > 1 {
			t.Fatalf("question %d has %d input parts", i, len(start.Questions[i].Parts))
		}
		prob, ok := mathengine.GenerateByCode(tpl, sess.seeds[i], "en")
		if !ok {
			t.Fatalf("template %s failed to generate", tpl)
		}
		if len(prob.Solution.CorrectAnswers) != 1 {
			t.Fatalf("template %s has %d answer keys", tpl, len(prob.Solution.CorrectAnswers))
		}
		answer, ok := prob.Solution.CorrectAnswers["answer"]
		if !ok {
			t.Fatalf("template %s is not gradable from a single answer field: %+v", tpl, prob.Solution.CorrectAnswers)
		}
		answers[i] = map[string]string{"answer": answer}
	}

	res, err := svc.SubmitSundayMeteor(ctx, "stu-meteor-g1", start.SessionID, "Asia/Jakarta", "en", answers)
	if err != nil {
		t.Fatalf("SubmitSundayMeteor: %v", err)
	}
	if res.Correct != SundayMeteorCount || res.Total != SundayMeteorCount ||
		res.RewardSP != int64(SundayMeteorCount*SundayMeteorSPPerQ) {
		t.Fatalf("unexpected meteor result: %+v", res)
	}
}

func TestSundayMeteorLateSubmissionDoesNotOverwriteNewerSessionPG(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL not set")
	}
	ctx := context.Background()
	pool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	var student string
	err = pool.QueryRow(ctx, `INSERT INTO student_profiles (parent_account_id, login_id, password_hash, first_name, masked_display_name, grade, crew_code) SELECT parent_account_id, 'meteor-late-' || gen_random_uuid(), password_hash, 'Test', 'Test P.', 1, left(replace(gen_random_uuid()::text, '-', ''), 9) FROM student_profiles WHERE login_id='pilot1' RETURNING id::text`).Scan(&student)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if _, err := pool.Exec(ctx, `DELETE FROM student_profiles WHERE id=$1::uuid`, student); err != nil {
			t.Error(err)
		}
	})
	svc := NewServiceWithPG(pool, economy.NewPGLedger(pool))
	clock := time.Date(2026, 11, 29, 10, 0, 0, 0, time.FixedZone("WIB", 7*3600))
	svc.SetClockForTest(func() time.Time { return clock })

	oldStart, err := svc.StartSundayMeteor(ctx, student, 1, "Asia/Jakarta", "en")
	if err != nil {
		t.Fatal(err)
	}
	clock = clock.AddDate(0, 0, 7)
	newStart, err := svc.StartSundayMeteor(ctx, student, 1, "Asia/Jakarta", "en")
	if err != nil {
		t.Fatal(err)
	}
	if oldStart.SessionID == newStart.SessionID {
		t.Fatalf("expected distinct sessions across Sundays, got %s", oldStart.SessionID)
	}
	newDate := strings.TrimPrefix(newStart.SessionID, "meteor-"+student+"-")

	if _, err := svc.SubmitSundayMeteor(ctx, student, oldStart.SessionID, "Asia/Jakarta", "en", nil); !errors.Is(err, ErrMeteorStaleSession) {
		t.Fatalf("expected ErrMeteorStaleSession for late submission, got %v", err)
	}

	var doc meteorDailyDoc
	found, err := svc.store.Load(ctx, student, meteorDailyModule, &doc)
	if err != nil || !found {
		t.Fatalf("load durable meteor doc: found=%v err=%v", found, err)
	}
	if doc.LocalDate != newDate {
		t.Fatalf("durable LocalDate=%q, want newer session date %q", doc.LocalDate, newDate)
	}
	if doc.Done {
		t.Fatalf("late submission marked newer Sunday session Done=true")
	}

	reloaded := NewServiceWithPG(pool, economy.NewPGLedger(pool))
	reloaded.SetClockForTest(func() time.Time { return clock })
	resumed, err := reloaded.StartSundayMeteor(ctx, student, 1, "Asia/Jakarta", "en")
	if err != nil {
		t.Fatalf("newer session should remain resumable, got %v", err)
	}
	if resumed.SessionID != newStart.SessionID {
		t.Fatalf("resumed session=%q, want %q", resumed.SessionID, newStart.SessionID)
	}
}

func TestSundayMeteorWindowEnforced(t *testing.T) {
	svc := NewService(economy.NewMemoryLedger())
	// Saturday 10:00 Asia/Jakarta — outside the Sunday 06:00-22:00 window.
	svc.SetClockForTest(func() time.Time {
		return time.Date(2026, 11, 28, 10, 0, 0, 0, time.FixedZone("WIB", 7*3600))
	})
	if _, err := svc.StartSundayMeteor(context.Background(), "stu-x", 2, "Asia/Jakarta", "en"); err != ErrEventClosed {
		t.Fatalf("expected ErrEventClosed outside the Sunday window, got %v", err)
	}
}

func TestMeteorAndGiftDurabilityPG(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL not set")
	}
	ctx := context.Background()
	pool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	var student string
	err = pool.QueryRow(ctx, `INSERT INTO student_profiles (parent_account_id, login_id, password_hash, first_name, masked_display_name, grade, crew_code) SELECT parent_account_id, 'meteor-test-' || gen_random_uuid(), password_hash, 'Test', 'Test P.', 1, left(replace(gen_random_uuid()::text, '-', ''), 9) FROM student_profiles WHERE login_id='pilot1' RETURNING id::text`).Scan(&student)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if _, err := pool.Exec(ctx, `DELETE FROM student_profiles WHERE id=$1::uuid`, student); err != nil {
			t.Error(err)
		}
	})
	svc := NewServiceWithPG(pool, economy.NewPGLedger(pool))
	clock := time.Date(2026, 11, 29, 10, 0, 0, 0, time.FixedZone("WIB", 7*3600))
	svc.SetClockForTest(func() time.Time { return clock })
	status, err := svc.GetBonusGift(ctx, student, "Asia/Jakarta")
	if err != nil || status.Claimed {
		t.Fatalf("missing gift: %+v %v", status, err)
	}
	start, err := svc.StartSundayMeteor(ctx, student, 1, "Asia/Jakarta", "en")
	if err != nil {
		t.Fatal(err)
	}
	result, err := svc.SubmitSundayMeteor(ctx, student, start.SessionID, "Asia/Jakarta", "en", nil)
	if err != nil || result.RewardSP != 0 {
		t.Fatalf("zero score: %+v %v", result, err)
	}
	reloaded := NewServiceWithPG(pool, economy.NewPGLedger(pool))
	reloaded.SetClockForTest(func() time.Time { return clock })
	if _, err := reloaded.StartSundayMeteor(ctx, student, 1, "Asia/Jakarta", "en"); !errors.Is(err, ErrMeteorAlreadyDone) {
		t.Fatalf("completion not durable: %v", err)
	}
	clock = clock.AddDate(0, 0, 7)
	start, err = reloaded.StartSundayMeteor(ctx, student, 1, "Asia/Jakarta", "en")
	if err != nil {
		t.Fatal(err)
	}
	sess := reloaded.meteorSess[start.SessionID]
	prob, ok := mathengine.GenerateByCode(sess.templates[0], sess.seeds[0], "en")
	if !ok {
		t.Fatal("template missing")
	}
	result, err = reloaded.SubmitSundayMeteor(ctx, student, start.SessionID, "Asia/Jakarta", "en", map[int]map[string]string{0: prob.Solution.CorrectAnswers})
	if err != nil || result.RewardSP <= 0 {
		t.Fatalf("positive score: %+v %v", result, err)
	}
	var balance int64
	if err := pool.QueryRow(ctx, `SELECT total_sp FROM student_wallets WHERE student_id=$1::uuid`, student).Scan(&balance); err != nil || balance != result.RewardSP {
		t.Fatalf("wallet=%d reward=%d err=%v", balance, result.RewardSP, err)
	}
	canceled, cancel := context.WithCancel(ctx)
	cancel()
	if _, err := reloaded.GetBonusGift(canceled, student, "Asia/Jakarta"); !errors.Is(err, ErrLedgerUnavailable) {
		t.Fatalf("expected read error, got %v", err)
	}
}

func seedPilots(count int) []LeaderboardEntry {
	firstNames := []string{
		"Maya", "Ethan", "Raka", "Siti", "Budi", "Aisha", "Nadia", "Lucas",
		"Putri", "Ryan", "Hana", "Fajar", "Chloe", "Dimas", "Zara", "Kevin",
	}
	initials := []string{"K.", "L.", "S.", "R.", "P.", "N.", "W.", "T.", "D.", "C.", "M.", "B.", "Z.", "A."}
	colors := []string{"#6366F1", "#22D3EE", "#10B981", "#FBBF24", "#F97316", "#EC4899", "#A855F7"}
	schools := []string{"SCH-01", "SCH-02", "SCH-03"}
	classes := []string{"CLS-1A", "CLS-1B", "CLS-2A"}

	out := make([]LeaderboardEntry, 0, count)
	for i := 0; i < count; i++ {
		grade := (i % 6) + 1
		fn := firstNames[i%len(firstNames)]
		init := initials[(i/len(firstNames)+i)%len(initials)]
		out = append(out, LeaderboardEntry{
			StudentID:  fmt.Sprintf("pilot-%05d", i+1),
			MaskedName: fn + " " + init,
			Grade:      grade,
			SchoolCode: schools[i%len(schools)],
			ClassCode:  classes[i%len(classes)],
			BuddyColor: colors[i%len(colors)],
			Score:      int64(250 - (i*7)%230 + grade*10),
		})
	}
	return out
}

func (s *Service) SeedPilotsForBenchmark(count int) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.pilots = seedPilots(count)
}

func TestPersistedRankingsPG(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("requires PostgreSQL")
	}
	ctx := context.Background()
	pool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	var school, class string
	if err := pool.QueryRow(ctx, `WITH s AS (INSERT INTO schools(name) VALUES('Synthetic') RETURNING id)
 INSERT INTO classrooms(school_id,name,grade,academic_year) SELECT id,'Orbit',3,2026 FROM s RETURNING school_id::text,id::text`).Scan(&school, &class); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if _, err := pool.Exec(ctx, "DELETE FROM schools WHERE id=$1", school); err != nil {
			t.Error(err)
		}
	})
	now := time.Date(2026, 12, 17, 8, 0, 0, 0, time.UTC)
	var ids []string
	for i, score := range []int{8, 20, 55, 90} {
		var id string
		grade := 3
		if i == 3 {
			grade = 4
		}
		if err := pool.QueryRow(ctx, `INSERT INTO student_profiles(parent_account_id,login_id,password_hash,first_name,masked_display_name,grade,crew_code,school_id,classroom_id)
 SELECT parent_account_id,gen_random_uuid()::text,'dummy','Private','Private',$1,left(gen_random_uuid()::text,9),$2,$3 FROM student_profiles WHERE login_id='pilot1' RETURNING id::text`, grade, school, class).Scan(&id); err != nil {
			t.Fatal(err)
		}
		ids = append(ids, id)
		t.Cleanup(func() {
			if _, err := pool.Exec(ctx, "DELETE FROM student_profiles WHERE id=$1", id); err != nil {
				t.Error(err)
			}
		})
		if i == 2 {
			if _, err := pool.Exec(ctx, "UPDATE student_profiles SET classroom_id=NULL WHERE id=$1", id); err != nil {
				t.Fatal(err)
			}
		}
		if _, err := pool.Exec(ctx, `INSERT INTO currency_transactions(student_id,currency,delta,balance_after,source_type,source_id,idempotency_key,created_at)
 VALUES($1,'SP',$2,$2,'DAILY_ORBIT','test',gen_random_uuid()::text,$3),($1,'SP',10,10,'DAILY_ORBIT','test',gen_random_uuid()::text,$3::timestamptz-interval '1 day')`, id, score, now); err != nil {
			t.Fatal(err)
		}
	}
	s := NewServiceWithPG(pool, nil)
	s.SetClockForTest(func() time.Time { return now })
	for _, tc := range []struct {
		scope, code string
		count, rank int
		score       int64
	}{
		{"CLASS", "HERO_OF_DAY", 2, 2, 20}, {"SCHOOL", "TOP_BRAIN", 3, 3, 65}, {"CLASS", "CHAMPION_CLASS", 1, 1, 48},
	} {
		board, err := s.getBoard(ctx, ids[0], 3, tc.code, tc.scope, 0, "NEARBY", "id")
		if err != nil || board.TotalPilots != tc.count || board.CurrentRank != tc.rank || board.Entries[0].Score != tc.score || strings.Contains(board.Entries[0].MaskedName, "Private") {
			t.Fatal(board, err)
		}
	}
	if got := s.GetBoard(ids[0], "Private", 3, "TOP_BRAIN", "SCHOOL", 4, "TOP50", "en"); len(got.Entries) != 0 {
		t.Fatal(got)
	}
}

func TestPersistedRankingSourcesAndPrivacyPG(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("requires PostgreSQL")
	}
	ctx := context.Background()
	pool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)

	var school1, school2, class1, class2, class3 string
	if err := pool.QueryRow(ctx, `WITH s AS (INSERT INTO schools(name) VALUES('Rank One') RETURNING id)
 INSERT INTO classrooms(school_id,name,grade,academic_year) SELECT id,'Five A',5,2026 FROM s RETURNING school_id::text,id::text`).Scan(&school1, &class1); err != nil {
		t.Fatal(err)
	}
	if err := pool.QueryRow(ctx, `INSERT INTO classrooms(school_id,name,grade,academic_year) VALUES($1::uuid,'Five B',5,2026) RETURNING id::text`, school1).Scan(&class2); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `UPDATE classrooms SET leaderboard_enabled=FALSE WHERE id=$1::uuid`, class2); err != nil {
		t.Fatal(err)
	}
	if err := pool.QueryRow(ctx, `WITH s AS (INSERT INTO schools(name) VALUES('Rank Two') RETURNING id)
 INSERT INTO classrooms(school_id,name,grade,academic_year) SELECT id,'Five C',5,2026 FROM s RETURNING school_id::text,id::text`).Scan(&school2, &class3); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if _, err := pool.Exec(ctx, "DELETE FROM schools WHERE id IN ($1::uuid,$2::uuid)", school1, school2); err != nil {
			t.Error(err)
		}
	})

	insertStudent := func(grade int, school, class, masked string) string {
		t.Helper()
		var id string
		var classArg any = class
		if class == "" {
			classArg = nil
		}
		if err := pool.QueryRow(ctx, `INSERT INTO student_profiles(parent_account_id,login_id,password_hash,first_name,masked_display_name,grade,crew_code,school_id,classroom_id)
 SELECT parent_account_id,gen_random_uuid()::text,'dummy','SecretFirst',$1,$2,left(replace(gen_random_uuid()::text,'-',''),9),$3::uuid,$4::uuid FROM student_profiles WHERE login_id='pilot1' RETURNING id::text`, masked, grade, school, classArg).Scan(&id); err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() {
			if _, err := pool.Exec(ctx, "DELETE FROM student_profiles WHERE id=$1::uuid", id); err != nil {
				t.Error(err)
			}
		})
		return id
	}
	now := time.Date(2026, 12, 16, 12, 0, 0, 0, time.UTC)
	a := insertStudent(5, school1, class1, "Alya Rahma")
	b := insertStudent(5, school1, class1, "Budi")
	c := insertStudent(5, school1, class2, "Chandra")
	d := insertStudent(5, school2, class3, "Dewi Lestari")
	e := insertStudent(6, school1, "", "Eka")

	addTx := func(student string, delta int64, source string, at time.Time) {
		t.Helper()
		if _, err := pool.Exec(ctx, `INSERT INTO currency_transactions(student_id,currency,delta,balance_after,source_type,source_id,idempotency_key,created_at)
 VALUES($1::uuid,'SP',$2,$2,$3,'test',gen_random_uuid()::text,$4)`, student, delta, source, at); err != nil {
			t.Fatal(err)
		}
	}
	addTx(a, 100, "DAILY_ORBIT", now.AddDate(0, 0, -3))
	addTx(a, 5, "DAILY_ORBIT", now.AddDate(0, 0, -2))
	addTx(a, 10, "DAILY_ORBIT", now)
	addTx(a, 7, "ZODIAC_WARP", now.AddDate(0, -2, 0))
	addTx(b, 50, "DAILY_ORBIT", now.AddDate(0, 0, -3))
	addTx(b, 20, "DAILY_ORBIT", now)
	addTx(b, 9, "ZODIAC_WARP", now.AddDate(0, -2, 0))
	addTx(c, 90, "DAILY_ORBIT", now)
	addTx(d, 40, "DAILY_ORBIT", now)
	addTx(e, 1000, "DAILY_ORBIT", now)

	var subject string
	if err := pool.QueryRow(ctx, "SELECT id::text FROM subjects WHERE code='math' LIMIT 1").Scan(&subject); err != nil {
		t.Fatal(err)
	}
	for student, longest := range map[string]int{a: 7, b: 3, d: 9} {
		if _, err := pool.Exec(ctx, `INSERT INTO student_streaks(student_id,subject_id,current_streak,longest_streak) VALUES($1::uuid,$2::uuid,$3,$3)`, student, subject, longest); err != nil {
			t.Fatal(err)
		}
	}
	year, week := now.UTC().ISOWeek()
	weekKey := fmt.Sprintf("%04d-W%02d", year, week)
	for student, score := range map[string]int{a: 12, b: 25, d: 7} {
		raw, _ := json.Marshal(map[string]any{"weekly": map[string]int{weekKey: score}})
		if _, err := pool.Exec(ctx, `INSERT INTO phase2_state(student_id,module,payload) VALUES($1::uuid,'supernova_progress_v1',$2::jsonb)`, student, raw); err != nil {
			t.Fatal(err)
		}
	}

	var crewCode string
	if err := pool.QueryRow(ctx, "SELECT lpad((floor(random()*900000000)+100000000)::bigint::text,9,'0')").Scan(&crewCode); err != nil {
		t.Fatal(err)
	}
	for _, student := range []string{a, b} {
		raw, _ := json.Marshal(map[string]string{"code": crewCode})
		if _, err := pool.Exec(ctx, `INSERT INTO shared_state(scope,key,payload) VALUES('crew',$1,$2::jsonb)`, "member:"+student, raw); err != nil {
			t.Fatal(err)
		}
	}
	roster, _ := json.Marshal(map[string]any{
		"code": crewCode, "name": "Rank Crew",
		"members": []map[string]any{
			{"studentId": a, "maskedName": "SecretA", "grade": 5},
			{"studentId": b, "maskedName": "SecretB", "grade": 5},
		},
	})
	if _, err := pool.Exec(ctx, `INSERT INTO shared_state(scope,key,payload) VALUES('crew',$1,$2::jsonb)`, "code:"+crewCode, roster); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		keys := []string{"member:" + a, "member:" + b, "code:" + crewCode}
		if _, err := pool.Exec(ctx, `DELETE FROM shared_state WHERE scope='crew' AND key=ANY($1)`, keys); err != nil {
			t.Error(err)
		}
	})

	s := NewServiceWithPG(pool, nil)
	s.SetClockForTest(func() time.Time { return now })
	board := func(student string, grade int, code, scope string) LeaderboardBoard {
		t.Helper()
		got, err := s.getBoard(ctx, student, grade, code, scope, 0, "TOP50", "en")
		if err != nil {
			t.Fatal(code, scope, err)
		}
		return got
	}
	covered := map[string]bool{}
	for _, tc := range []struct {
		code, scope     string
		count, rank     int
		top, current    int64
		topNameContains string
	}{
		{"HERO_OF_DAY", "CLASS", 2, 2, 20, 10, "B."},
		{"HERO_OF_DAY", "SCHOOL", 2, 2, 20, 10, "B."},
		{"HERO_OF_DAY", "NATIONAL", 3, 3, 40, 10, "Dewi L."},
		{"TOP_BRAIN", "NATIONAL", 3, 3, 40, 15, "Dewi L."},
		// CHAMPION_CLASS uses the local month boundary, so the SP transactions
		// from three days earlier (a previous ISO week in the same month) count.
		{"CHAMPION_CLASS", "CLASS", 1, 1, 185, 185, ""},
		{"CHAMPION_CLASS", "NATIONAL", 2, 1, 185, 185, ""},
		{"STAR_CREW", "NATIONAL", 1, 1, 35, 35, ""},
		{"SUPER_NOVA", "NATIONAL", 3, 2, 25, 12, "B."},
		{"ORBIT_STREAK", "NATIONAL", 3, 2, 9, 7, "Dewi L."},
	} {
		covered[tc.code] = true
		got := board(a, 5, tc.code, tc.scope)
		if got.TotalPilots != tc.count || got.CurrentRank != tc.rank || len(got.Entries) == 0 || got.Entries[0].Score != tc.top {
			t.Fatalf("%s/%s: %+v", tc.code, tc.scope, got)
		}
		var currentScore int64 = -1
		for _, entry := range got.Entries {
			if entry.StudentID == c || entry.StudentID == e {
				t.Fatalf("%s/%s exposed excluded pilot %+v", tc.code, tc.scope, entry)
			}
			if strings.Contains(entry.MaskedName, "Secret") || strings.Contains(entry.MaskedName, "Rahma") || strings.Contains(entry.MaskedName, "Lestari") || entry.MaskedName == "Budi" || entry.MaskedName == "Chandra" {
				t.Fatalf("%s/%s leaked masked name %q", tc.code, tc.scope, entry.MaskedName)
			}
			if entry.IsCurrent {
				currentScore = entry.Score
			}
		}
		if currentScore != tc.current {
			t.Fatalf("%s/%s current score=%d want %d", tc.code, tc.scope, currentScore, tc.current)
		}
		if tc.topNameContains != "" && !strings.Contains(got.Entries[0].MaskedName, tc.topNameContains) {
			t.Fatalf("%s/%s top masked name=%q want contains %q", tc.code, tc.scope, got.Entries[0].MaskedName, tc.topNameContains)
		}
	}
	for _, challenge := range s.ListChallenges("en") {
		if !covered[challenge.Code] {
			t.Errorf("listed challenge %s has no verified score source", challenge.Code)
		}
	}
	if got := board(a, 5, "HERO_OF_DAY", "CLASS"); len(got.Entries) != 2 || got.Entries[0].MaskedName != "B. P." || got.Entries[1].MaskedName != "Alya R." {
		t.Fatalf("unexpected masked class names: %+v", got.Entries)
	}
	if got, err := s.getBoard(ctx, a, 5, "HERO_OF_DAY", "NATIONAL", 4, "TOP50", "en"); err != nil || len(got.Entries) != 0 {
		t.Fatalf("grade isolation failed: %+v %v", got, err)
	}
	// A database read failure must be returned rather than rendered as an empty board.
	canceled, cancel := context.WithCancel(ctx)
	cancel()
	if _, err := s.getBoard(canceled, a, 5, "HERO_OF_DAY", "NATIONAL", 0, "TOP50", "en"); err == nil {
		t.Fatal("expected leaderboard read failure")
	}
}

func TestListedChallengesHaveBilingualEmptyGuidance(t *testing.T) {
	for _, locale := range []string{"en", "id"} {
		raw, err := os.ReadFile("../../../../../packages/i18n/locales/" + locale + "/social.json")
		if err != nil {
			t.Fatal(err)
		}
		var texts struct {
			Leaderboard struct {
				EmptyBoards map[string]string `json:"emptyBoards"`
			} `json:"leaderboard"`
		}
		if err := json.Unmarshal(raw, &texts); err != nil {
			t.Fatal(err)
		}
		for _, c := range NewService(nil).ListChallenges(locale) {
			if strings.TrimSpace(texts.Leaderboard.EmptyBoards[c.Code]) == "" {
				t.Errorf("%s missing empty guidance for %s", locale, c.Code)
			}
		}
	}
}
