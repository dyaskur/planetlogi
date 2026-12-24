package billing

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"os"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	_ "github.com/jackc/pgx/v5/stdlib"
	"github.com/redis/go-redis/v9"

	dbmigrations "github.com/AICSbench/planetlogi/apps/api/db"
	"github.com/AICSbench/planetlogi/apps/api/internal/modules/auth"
)

type privacyTestClock struct {
	mu  sync.Mutex
	now time.Time
}

func (c *privacyTestClock) Now() time.Time {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.now
}

func (c *privacyTestClock) Advance(d time.Duration) {
	c.mu.Lock()
	c.now = c.now.Add(d)
	c.mu.Unlock()
}

func seedWorkerParent(t *testing.T, pool *pgxpool.Pool, label string) string {
	t.Helper()
	email := label + "@example.invalid"
	var id string
	if err := pool.QueryRow(context.Background(), `
		INSERT INTO user_accounts (role, email, display_name, password_hash, otp_enabled)
		VALUES ('PARENT', $1, 'Synthetic Worker Parent', 'synthetic-hash', FALSE)
		RETURNING id::text
	`, email).Scan(&id); err != nil {
		t.Fatalf("seed synthetic parent %s: %v", email, err)
	}
	return id
}

func newPrivacyWorkerRedis(t *testing.T) *redis.Client {
	t.Helper()
	redisAddr := os.Getenv("TEST_REDIS_ADDR")
	if redisAddr == "" {
		t.Skip("TEST_REDIS_ADDR not set; skipping Redis privacy worker integration test")
	}
	rdb := redis.NewClient(&redis.Options{Addr: redisAddr})
	t.Cleanup(func() { _ = rdb.Close() })
	if err := rdb.Ping(context.Background()).Err(); err != nil {
		t.Fatalf("redis ping %s: %v", redisAddr, err)
	}
	return rdb
}

func TestPrivacyDurableQueueLeaseCrashRestartAndReclaimPGRedis(t *testing.T) {
	pool, _ := newIsolatedMigratedPGPool(t, "privacy_worker")
	rdb := newPrivacyWorkerRedis(t)
	ctx := context.Background()
	clock := &privacyTestClock{now: time.Date(2026, 12, 24, 2, 0, 0, 0, time.UTC)}

	newSvc := func() *Service {
		svc := NewServiceWithPG(pool, rdb, false)
		svc.SetClockForTest(clock.Now)
		return svc
	}
	svcA, svcB, svcRestart := newSvc(), newSvc(), newSvc()

	// 1. Claim a job, then simulate a crash without processing it.
	parentCrash := seedWorkerParent(t, pool, "privacy-crash")
	actorCrash := auth.Principal{ID: parentCrash, Role: auth.RoleParent}
	crashJob, err := svcA.EnqueuePrivacyErasure(ctx, actorCrash, ErasureRequest{})
	if err != nil {
		t.Fatalf("EnqueuePrivacyErasure: %v", err)
	}
	var queuedAccount string
	var queuedAttempts int
	var leaseOwner *string
	if err := pool.QueryRow(ctx, `
		SELECT account_id, attempts, lease_owner FROM privacy_job_queue WHERE job_id = $1::uuid
	`, crashJob.ID).Scan(&queuedAccount, &queuedAttempts, &leaseOwner); err != nil {
		t.Fatalf("read queue row: %v", err)
	}
	if queuedAccount != parentCrash || queuedAttempts != 0 || leaseOwner != nil {
		t.Fatalf("unexpected queued row: account=%q attempts=%d owner=%v", queuedAccount, queuedAttempts, leaseOwner)
	}
	claimA, err := svcA.ClaimNextPrivacyJob(ctx, "worker-a", PrivacyJobLeaseDuration)
	if err != nil {
		t.Fatalf("ClaimNextPrivacyJob worker-a: %v", err)
	}
	if claimA.JobID != crashJob.ID || claimA.AccountID != parentCrash || claimA.Attempts != 1 {
		t.Fatalf("unexpected claim A: %+v", claimA)
	}
	runningJob, err := svcA.GetPrivacyJob(ctx, actorCrash, crashJob.ID)
	if err != nil || runningJob.Status != PrivacyJobRunning {
		t.Fatalf("expected RUNNING job after claim, err=%v job=%+v", err, runningJob)
	}
	// While the lease is live, another instance cannot steal the job.
	if _, err := svcB.ClaimNextPrivacyJob(ctx, "worker-b", PrivacyJobLeaseDuration); !errors.Is(err, ErrNoPrivacyJobAvailable) {
		t.Fatalf("expected ErrNoPrivacyJobAvailable before lease expiry, got %v", err)
	}
	// After lease expiry, a different instance reclaims and completes the same job.
	clock.Advance(PrivacyJobLeaseDuration + time.Second)
	claimB, err := svcB.ClaimNextPrivacyJob(ctx, "worker-b", PrivacyJobLeaseDuration)
	if err != nil {
		t.Fatalf("ClaimNextPrivacyJob worker-b after lease expiry: %v", err)
	}
	if claimB.JobID != crashJob.ID || claimB.AccountID != parentCrash || claimB.Attempts != 2 {
		t.Fatalf("unexpected reclaimed job: %+v", claimB)
	}
	if err := svcB.ProcessClaimedPrivacyJob(ctx, claimB); err != nil {
		t.Fatalf("ProcessClaimedPrivacyJob after reclaim: %v", err)
	}
	var crashAccounts, crashQueue int
	_ = pool.QueryRow(ctx, `SELECT COUNT(*) FROM user_accounts WHERE id = $1::uuid`, parentCrash).Scan(&crashAccounts)
	_ = pool.QueryRow(ctx, `SELECT COUNT(*) FROM privacy_job_queue WHERE job_id = $1::uuid`, crashJob.ID).Scan(&crashQueue)
	if crashAccounts != 0 || crashQueue != 0 {
		t.Fatalf("reclaimed erasure did not complete cleanly: accounts=%d queue=%d", crashAccounts, crashQueue)
	}
	completedCrash, err := svcRestart.GetPrivacyJob(ctx, actorCrash, crashJob.ID)
	if err != nil || completedCrash.Status != PrivacyJobCompleted {
		t.Fatalf("expected completed job visible after restart, err=%v job=%+v", err, completedCrash)
	}
	for _, proof := range completedCrash.StoreProofs {
		if !proof.Verified || proof.RemainingPIICount != 0 {
			t.Fatalf("unverified proof after reclaim: %+v", proof)
		}
	}

	// 2. A pending job enqueued before crash is resumed by a fresh worker instance.
	parentPending := seedWorkerParent(t, pool, "privacy-pending")
	actorPending := auth.Principal{ID: parentPending, Role: auth.RoleParent}
	pendingJob, err := svcA.EnqueuePrivacyErasure(ctx, actorPending, ErasureRequest{})
	if err != nil {
		t.Fatalf("EnqueuePrivacyErasure pending: %v", err)
	}
	svcPendingRestart := newSvc()
	processed, err := svcPendingRestart.RunPrivacyJobsOnce(ctx, "restart-worker", PrivacyJobLeaseDuration)
	if err != nil || processed != 1 {
		t.Fatalf("RunPrivacyJobsOnce after restart: processed=%d err=%v", processed, err)
	}
	var pendingAccounts int
	_ = pool.QueryRow(ctx, `SELECT COUNT(*) FROM user_accounts WHERE id = $1::uuid`, parentPending).Scan(&pendingAccounts)
	completedPending, err := svcPendingRestart.GetPrivacyJob(ctx, actorPending, pendingJob.ID)
	if err != nil || completedPending.Status != PrivacyJobCompleted || pendingAccounts != 0 {
		t.Fatalf("pending job not resumed: accounts=%d err=%v job=%+v", pendingAccounts, err, completedPending)
	}

	// 3. Concurrent workers on multiple instances process every queued job exactly once.
	type workerFixture struct {
		parent string
		jobID  string
	}
	fixtures := make([]workerFixture, 0, 6)
	for i := 0; i < 6; i++ {
		parent := seedWorkerParent(t, pool, fmt.Sprintf("privacy-concurrent-%d", i))
		job, err := svcA.EnqueuePrivacyErasure(ctx, auth.Principal{ID: parent, Role: auth.RoleParent}, ErasureRequest{})
		if err != nil {
			t.Fatalf("enqueue concurrent %d: %v", i, err)
		}
		fixtures = append(fixtures, workerFixture{parent: parent, jobID: job.ID})
	}
	var wg sync.WaitGroup
	var mu sync.Mutex
	totalProcessed := 0
	var errs []string
	for i := 0; i < 4; i++ {
		wg.Add(1)
		go func(idx int) {
			defer wg.Done()
			svc := svcA
			if idx%2 == 1 {
				svc = svcB
			}
			n, err := svc.RunPrivacyJobsOnce(ctx, fmt.Sprintf("concurrent-worker-%d", idx), PrivacyJobLeaseDuration)
			mu.Lock()
			defer mu.Unlock()
			if err != nil {
				errs = append(errs, err.Error())
			}
			totalProcessed += n
		}(i)
	}
	wg.Wait()
	if totalProcessed != len(fixtures) || len(errs) != 0 {
		t.Fatalf("concurrent worker mismatch: processed=%d want=%d errs=%v", totalProcessed, len(fixtures), errs)
	}
	for _, fixture := range fixtures {
		var accounts, queue int
		_ = pool.QueryRow(ctx, `SELECT COUNT(*) FROM user_accounts WHERE id = $1::uuid`, fixture.parent).Scan(&accounts)
		_ = pool.QueryRow(ctx, `SELECT COUNT(*) FROM privacy_job_queue WHERE job_id = $1::uuid`, fixture.jobID).Scan(&queue)
		if accounts != 0 || queue != 0 {
			t.Fatalf("concurrent job %s incomplete: accounts=%d queue=%d", fixture.jobID, accounts, queue)
		}
	}
	var remainingQueue int
	if err := pool.QueryRow(ctx, `SELECT COUNT(*) FROM privacy_job_queue`).Scan(&remainingQueue); err != nil || remainingQueue != 0 {
		t.Fatalf("expected empty privacy queue after workers, remaining=%d err=%v", remainingQueue, err)
	}
}

func TestPrivacyRetentionMigrationSchemaAndReplayPG(t *testing.T) {
	pool, schema := newIsolatedMigratedPGPool(t, "privacy_migration")
	ctx := context.Background()

	var auditAnonymized, auditRetention, queueTable bool
	if err := pool.QueryRow(ctx, `
		SELECT
			EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'audit_logs' AND column_name = 'anonymized_at'),
			EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'audit_logs' AND column_name = 'retention_until'),
			to_regclass('privacy_job_queue') IS NOT NULL
	`).Scan(&auditAnonymized, &auditRetention, &queueTable); err != nil {
		t.Fatalf("inspect migrated schema: %v", err)
	}
	if !auditAnonymized || !auditRetention || !queueTable {
		t.Fatalf("missing review-fix schema: anonymized=%t retention=%t queue=%t", auditAnonymized, auditRetention, queueTable)
	}

	rawDSN := os.Getenv("TEST_DATABASE_URL")
	scopedDSN, err := dsnWithSearchPath(rawDSN, schema)
	if err != nil {
		t.Fatalf("dsnWithSearchPath: %v", err)
	}
	billingMigrateMu.Lock()
	sqlDB, err := sql.Open("pgx", scopedDSN)
	if err != nil {
		billingMigrateMu.Unlock()
		t.Fatalf("sql.Open: %v", err)
	}
	replayErr := dbmigrations.Up(ctx, sqlDB)
	_ = sqlDB.Close()
	billingMigrateMu.Unlock()
	if replayErr != nil {
		t.Fatalf("replaying goose migrations on an already-migrated schema failed: %v", replayErr)
	}

	var versionCount int
	if err := pool.QueryRow(ctx, `SELECT COUNT(*) FROM goose_db_version`).Scan(&versionCount); err != nil {
		t.Fatalf("count goose versions: %v", err)
	}
	if versionCount < 2 {
		t.Fatalf("expected recorded migration versions, got %d", versionCount)
	}
}
