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

func TestPrivacyQueueStaleLeaseFencingPG(t *testing.T) {
	pool, _ := newIsolatedMigratedPGPool(t, "privacy_fence")
	rdb := newPrivacyWorkerRedis(t)
	ctx := context.Background()
	clock := &privacyTestClock{now: time.Date(2026, 12, 24, 4, 0, 0, 0, time.UTC)}
	newSvc := func() *Service {
		svc := NewServiceWithPG(pool, rdb, false)
		svc.SetClockForTest(clock.Now)
		return svc
	}
	svcA, svcB := newSvc(), newSvc()

	parent := seedWorkerParent(t, pool, "privacy-stale-lease")
	actor := auth.Principal{ID: parent, Role: auth.RoleParent}
	job, err := svcA.EnqueuePrivacyErasure(ctx, actor, ErasureRequest{})
	if err != nil {
		t.Fatalf("EnqueuePrivacyErasure: %v", err)
	}
	claimA, err := svcA.ClaimNextPrivacyJob(ctx, "worker-a", PrivacyJobLeaseDuration)
	if err != nil {
		t.Fatalf("ClaimNextPrivacyJob worker-a: %v", err)
	}
	clock.Advance(PrivacyJobLeaseDuration + time.Second)
	claimB, err := svcB.ClaimNextPrivacyJob(ctx, "worker-b", PrivacyJobLeaseDuration)
	if err != nil {
		t.Fatalf("ClaimNextPrivacyJob worker-b: %v", err)
	}
	if claimA.LeaseOwner != "worker-a" || claimA.Attempts != 1 || claimB.LeaseOwner != "worker-b" || claimB.Attempts != 2 {
		t.Fatalf("unexpected lease claims: A=%+v B=%+v", claimA, claimB)
	}

	// Stale worker A must not complete or fail a job now leased by worker B.
	if err := svcA.ProcessClaimedPrivacyJob(ctx, claimA); !errors.Is(err, ErrPrivacyLeaseLost) {
		t.Fatalf("stale completion err=%v; want ErrPrivacyLeaseLost", err)
	}
	if err := svcA.handleClaimedPrivacyJobFailure(ctx, *fenceFromClaim(claimA), errors.New("stale transient")); !errors.Is(err, ErrPrivacyLeaseLost) {
		t.Fatalf("stale failure err=%v; want ErrPrivacyLeaseLost", err)
	}
	if err := svcA.handleClaimedPrivacyJobFailure(ctx, *fenceFromClaim(claimA), ErrAccountNotFound); !errors.Is(err, ErrPrivacyLeaseLost) {
		t.Fatalf("stale terminal failure err=%v; want ErrPrivacyLeaseLost", err)
	}
	var owner string
	var attempts int
	if err := pool.QueryRow(ctx, `SELECT lease_owner, attempts FROM privacy_job_queue WHERE job_id = $1::uuid`, job.ID).Scan(&owner, &attempts); err != nil {
		t.Fatalf("read queue ownership after stale attempts: %v", err)
	}
	if owner != "worker-b" || attempts != 2 {
		t.Fatalf("stale worker mutated lease: owner=%q attempts=%d", owner, attempts)
	}
	var status string
	if err := pool.QueryRow(ctx, `SELECT status FROM privacy_jobs WHERE id = $1::uuid`, job.ID).Scan(&status); err != nil {
		t.Fatalf("read job status after stale attempts: %v", err)
	}
	if status != PrivacyJobRunning {
		t.Fatalf("stale worker mutated privacy job status: %q", status)
	}
	var parentStillThere int
	if err := pool.QueryRow(ctx, `SELECT COUNT(*) FROM user_accounts WHERE id = $1::uuid`, parent).Scan(&parentStillThere); err != nil || parentStillThere != 1 {
		t.Fatalf("stale worker changed parent account: count=%d err=%v", parentStillThere, err)
	}

	// Current lease owner completes the job normally.
	if err := svcB.ProcessClaimedPrivacyJob(ctx, claimB); err != nil {
		t.Fatalf("active worker ProcessClaimedPrivacyJob: %v", err)
	}
	var parentAfter, queueAfter int
	_ = pool.QueryRow(ctx, `SELECT COUNT(*) FROM user_accounts WHERE id = $1::uuid`, parent).Scan(&parentAfter)
	_ = pool.QueryRow(ctx, `SELECT COUNT(*) FROM privacy_job_queue WHERE job_id = $1::uuid`, job.ID).Scan(&queueAfter)
	if parentAfter != 0 || queueAfter != 0 {
		t.Fatalf("active worker did not finish job: parent=%d queue=%d", parentAfter, queueAfter)
	}
	completed, err := svcB.GetPrivacyJob(ctx, actor, job.ID)
	if err != nil || completed.Status != PrivacyJobCompleted {
		t.Fatalf("expected COMPLETED job, err=%v job=%+v", err, completed)
	}
}

func TestPrivacyQueueTransientRetryReschedulesPG(t *testing.T) {
	pool, _ := newIsolatedMigratedPGPool(t, "privacy_retry")
	rdb := newPrivacyWorkerRedis(t)
	ctx := context.Background()
	clock := &privacyTestClock{now: time.Date(2026, 12, 24, 5, 0, 0, 0, time.UTC)}

	noRedisSvc := NewServiceWithPG(pool, nil, false)
	noRedisSvc.SetClockForTest(clock.Now)
	parent := seedWorkerParent(t, pool, "privacy-retry")
	actor := auth.Principal{ID: parent, Role: auth.RoleParent}
	job, err := noRedisSvc.EnqueuePrivacyErasure(ctx, actor, ErasureRequest{})
	if err != nil {
		t.Fatalf("EnqueuePrivacyErasure: %v", err)
	}

	// A transient Redis outage reschedules with backoff instead of failing terminally.
	claim1, err := noRedisSvc.ClaimNextPrivacyJob(ctx, "retry-worker-1", PrivacyJobLeaseDuration)
	if err != nil {
		t.Fatalf("ClaimNextPrivacyJob attempt 1: %v", err)
	}
	if err := noRedisSvc.ProcessClaimedPrivacyJob(ctx, claim1); !errors.Is(err, ErrCacheInvalidationFailed) {
		t.Fatalf("expected transient ErrCacheInvalidationFailed, got %v", err)
	}
	var owner *string
	var leaseUntil *time.Time
	var availableAt time.Time
	var attempts int
	if err := pool.QueryRow(ctx, `
		SELECT lease_owner, lease_until, available_at, attempts
		FROM privacy_job_queue WHERE job_id = $1::uuid
	`, job.ID).Scan(&owner, &leaseUntil, &availableAt, &attempts); err != nil {
		t.Fatalf("read rescheduled queue row: %v", err)
	}
	if owner != nil || leaseUntil != nil {
		t.Fatalf("rescheduled job kept lease: owner=%v leaseUntil=%v", owner, leaseUntil)
	}
	wantAvailable := clock.Now().Add(privacyJobRetryBackoff(1))
	if attempts != 1 || !availableAt.Equal(wantAvailable) {
		t.Fatalf("unexpected reschedule: attempts=%d availableAt=%s want=%s", attempts, availableAt, wantAvailable)
	}
	var status string
	if err := pool.QueryRow(ctx, `SELECT status FROM privacy_jobs WHERE id = $1::uuid`, job.ID).Scan(&status); err != nil || status != PrivacyJobRunning {
		t.Fatalf("rescheduled job status=%q err=%v; want RUNNING", status, err)
	}
	var parentExists int
	if err := pool.QueryRow(ctx, `SELECT COUNT(*) FROM user_accounts WHERE id = $1::uuid`, parent).Scan(&parentExists); err != nil || parentExists != 1 {
		t.Fatalf("rescheduled job mutated account: count=%d err=%v", parentExists, err)
	}

	// Backoff blocks immediate reclaim; once elapsed, a healthy worker succeeds on retry.
	if _, err := noRedisSvc.ClaimNextPrivacyJob(ctx, "retry-worker-early", PrivacyJobLeaseDuration); !errors.Is(err, ErrNoPrivacyJobAvailable) {
		t.Fatalf("expected no job before backoff elapsed, got %v", err)
	}
	clock.Advance(privacyJobRetryBackoff(1) + time.Second)
	rdbSvc := NewServiceWithPG(pool, rdb, false)
	rdbSvc.SetClockForTest(clock.Now)
	claim2, err := rdbSvc.ClaimNextPrivacyJob(ctx, "retry-worker-2", PrivacyJobLeaseDuration)
	if err != nil {
		t.Fatalf("ClaimNextPrivacyJob attempt 2: %v", err)
	}
	if claim2.JobID != job.ID || claim2.LeaseOwner != "retry-worker-2" || claim2.Attempts != 2 {
		t.Fatalf("unexpected retry claim: %+v", claim2)
	}
	if err := rdbSvc.ProcessClaimedPrivacyJob(ctx, claim2); err != nil {
		t.Fatalf("retry ProcessClaimedPrivacyJob: %v", err)
	}
	var parentAfter, queueAfter int
	_ = pool.QueryRow(ctx, `SELECT COUNT(*) FROM user_accounts WHERE id = $1::uuid`, parent).Scan(&parentAfter)
	_ = pool.QueryRow(ctx, `SELECT COUNT(*) FROM privacy_job_queue WHERE job_id = $1::uuid`, job.ID).Scan(&queueAfter)
	if parentAfter != 0 || queueAfter != 0 {
		t.Fatalf("retry did not complete erasure: parent=%d queue=%d", parentAfter, queueAfter)
	}
	completed, err := rdbSvc.GetPrivacyJob(ctx, actor, job.ID)
	if err != nil || completed.Status != PrivacyJobCompleted {
		t.Fatalf("expected COMPLETED after retry, err=%v job=%+v", err, completed)
	}
}

func TestPrivacyQueueExhaustionMarksTerminalFailedPG(t *testing.T) {
	pool, _ := newIsolatedMigratedPGPool(t, "privacy_exhaust")
	ctx := context.Background()
	clock := &privacyTestClock{now: time.Date(2026, 12, 24, 6, 0, 0, 0, time.UTC)}
	svc := NewServiceWithPG(pool, nil, false)
	svc.SetClockForTest(clock.Now)
	parent := seedWorkerParent(t, pool, "privacy-exhaust")
	actor := auth.Principal{ID: parent, Role: auth.RoleParent}
	job, err := svc.EnqueuePrivacyErasure(ctx, actor, ErasureRequest{})
	if err != nil {
		t.Fatalf("EnqueuePrivacyErasure: %v", err)
	}

	for attempt := 1; attempt <= PrivacyJobMaxAttempts; attempt++ {
		claim, err := svc.ClaimNextPrivacyJob(ctx, fmt.Sprintf("exhaust-worker-%d", attempt), PrivacyJobLeaseDuration)
		if err != nil {
			t.Fatalf("claim attempt %d: %v", attempt, err)
		}
		if claim.Attempts != attempt {
			t.Fatalf("claim attempt = %d; want %d", claim.Attempts, attempt)
		}
		if err := svc.ProcessClaimedPrivacyJob(ctx, claim); !errors.Is(err, ErrCacheInvalidationFailed) {
			t.Fatalf("process attempt %d err=%v; want ErrCacheInvalidationFailed", attempt, err)
		}
		var status string
		var queueCount int
		_ = pool.QueryRow(ctx, `SELECT status FROM privacy_jobs WHERE id = $1::uuid`, job.ID).Scan(&status)
		_ = pool.QueryRow(ctx, `SELECT COUNT(*) FROM privacy_job_queue WHERE job_id = $1::uuid`, job.ID).Scan(&queueCount)
		if attempt < PrivacyJobMaxAttempts {
			if status != PrivacyJobRunning || queueCount != 1 {
				t.Fatalf("attempt %d should reschedule: status=%q queue=%d", attempt, status, queueCount)
			}
			clock.Advance(privacyJobRetryBackoff(attempt) + time.Second)
			continue
		}
		if status != PrivacyJobFailed || queueCount != 0 {
			t.Fatalf("exhausted job must be terminal FAILED: status=%q queue=%d", status, queueCount)
		}
	}
	failed, err := svc.GetPrivacyJob(ctx, actor, job.ID)
	if err != nil || failed.Status != PrivacyJobFailed || failed.ErrorMessage == "" {
		t.Fatalf("expected terminal FAILED job with error message, err=%v job=%+v", err, failed)
	}
	if _, err := svc.ClaimNextPrivacyJob(ctx, "exhaust-worker-final", PrivacyJobLeaseDuration); !errors.Is(err, ErrNoPrivacyJobAvailable) {
		t.Fatalf("terminal job still claimable: %v", err)
	}
}

func TestPrivacySynchronousExportReservationBlocksWorkerClaimPG(t *testing.T) {
	pool, _ := newIsolatedMigratedPGPool(t, "privacy_sync_reserve")
	ctx := context.Background()
	clock := &privacyTestClock{now: time.Date(2026, 12, 24, 7, 0, 0, 0, time.UTC)}
	svc := NewServiceWithPG(pool, nil, false)
	svc.SetClockForTest(clock.Now)

	parent := seedWorkerParent(t, pool, "privacy-sync-reserve")
	job, inlineClaim, err := svc.createPrivacyJobClaimed(ctx, PrivacyJobExport, parent, "PARENT", "inline-export", PrivacyJobLeaseDuration)
	if err != nil {
		t.Fatalf("createPrivacyJobClaimed: %v", err)
	}
	if inlineClaim.LeaseOwner != "inline-export-"+job.ID || inlineClaim.Attempts != 1 || job.Status != PrivacyJobRunning {
		t.Fatalf("unexpected inline reservation: job=%+v claim=%+v", job, inlineClaim)
	}
	var owner string
	var attempts int
	if err := pool.QueryRow(ctx, `SELECT lease_owner, attempts FROM privacy_job_queue WHERE job_id = $1::uuid`, job.ID).Scan(&owner, &attempts); err != nil {
		t.Fatalf("read reserved queue row: %v", err)
	}
	if owner != inlineClaim.LeaseOwner || attempts != 1 {
		t.Fatalf("reserved queue row mismatch: owner=%q attempts=%d", owner, attempts)
	}

	// The worker must not steal the job while the synchronous owner's lease is live.
	if _, err := svc.ClaimNextPrivacyJob(ctx, "stealing-worker", PrivacyJobLeaseDuration); !errors.Is(err, ErrNoPrivacyJobAvailable) {
		t.Fatalf("worker stole actively reserved export job: %v", err)
	}

	// After the inline lease expires, a worker takes over cleanly and completes it.
	clock.Advance(PrivacyJobLeaseDuration + time.Second)
	workerClaim, err := svc.ClaimNextPrivacyJob(ctx, "takeover-worker", PrivacyJobLeaseDuration)
	if err != nil {
		t.Fatalf("ClaimNextPrivacyJob after inline lease expiry: %v", err)
	}
	if workerClaim.JobID != job.ID || workerClaim.LeaseOwner != "takeover-worker" || workerClaim.Attempts != 2 {
		t.Fatalf("unexpected takeover claim: %+v", workerClaim)
	}
	if err := svc.ProcessClaimedPrivacyJob(ctx, workerClaim); err != nil {
		t.Fatalf("worker ProcessClaimedPrivacyJob after takeover: %v", err)
	}
	var status string
	var queueCount int
	if err := pool.QueryRow(ctx, `SELECT status FROM privacy_jobs WHERE id = $1::uuid`, job.ID).Scan(&status); err != nil || status != PrivacyJobCompleted {
		t.Fatalf("export job status=%q err=%v; want COMPLETED", status, err)
	}
	if err := pool.QueryRow(ctx, `SELECT COUNT(*) FROM privacy_job_queue WHERE job_id = $1::uuid`, job.ID).Scan(&queueCount); err != nil || queueCount != 0 {
		t.Fatalf("completed export queue rows=%d err=%v; want 0", queueCount, err)
	}
}

func TestPrivacyInlineFailureCleanupCannotClobberWorkerLeasePG(t *testing.T) {
	pool, _ := newIsolatedMigratedPGPool(t, "privacy_inline_fail")
	ctx := context.Background()
	clock := &privacyTestClock{now: time.Date(2026, 12, 24, 8, 0, 0, 0, time.UTC)}
	svc := NewServiceWithPG(pool, nil, false)
	svc.SetClockForTest(clock.Now)

	parent := seedWorkerParent(t, pool, "privacy-inline-fail")
	job, inlineClaim, err := svc.createPrivacyJobClaimed(ctx, PrivacyJobExport, parent, "PARENT", "inline-export", PrivacyJobLeaseDuration)
	if err != nil {
		t.Fatalf("createPrivacyJobClaimed: %v", err)
	}
	staleInlineFence := fenceFromClaim(inlineClaim)

	clock.Advance(PrivacyJobLeaseDuration + time.Second)
	workerClaim, err := svc.ClaimNextPrivacyJob(ctx, "active-worker", PrivacyJobLeaseDuration)
	if err != nil {
		t.Fatalf("worker takeover claim: %v", err)
	}
	if workerClaim.JobID != job.ID || workerClaim.Attempts != 2 {
		t.Fatalf("unexpected worker claim: %+v", workerClaim)
	}

	// The expired inline owner's cleanup must be fenced out and cannot fail the
	// job or delete the active worker's lease.
	if err := svc.handleInlinePrivacyJobFailure(ctx, staleInlineFence, errors.New("inline failure")); !errors.Is(err, ErrPrivacyLeaseLost) {
		t.Fatalf("stale inline failure cleanup err=%v; want ErrPrivacyLeaseLost", err)
	}
	var owner string
	var attempts int
	if err := pool.QueryRow(ctx, `SELECT lease_owner, attempts FROM privacy_job_queue WHERE job_id = $1::uuid`, job.ID).Scan(&owner, &attempts); err != nil {
		t.Fatalf("read queue row after stale inline cleanup: %v", err)
	}
	if owner != "active-worker" || attempts != 2 {
		t.Fatalf("stale inline cleanup mutated active worker lease: owner=%q attempts=%d", owner, attempts)
	}
	var status string
	if err := pool.QueryRow(ctx, `SELECT status FROM privacy_jobs WHERE id = $1::uuid`, job.ID).Scan(&status); err != nil || status != PrivacyJobRunning {
		t.Fatalf("stale inline cleanup mutated job status=%q err=%v", status, err)
	}
	if err := svc.ProcessClaimedPrivacyJob(ctx, workerClaim); err != nil {
		t.Fatalf("active worker could not finish job after stale cleanup: %v", err)
	}
}
