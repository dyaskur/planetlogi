package billing

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/redis/go-redis/v9"

	"github.com/dyaskur/planetlogi/apps/api/internal/modules/auth"
)

const nilUUID = "00000000-0000-0000-0000-000000000000"

// DefaultRetentionPolicy describes proposed targets pending privacy review.
func DefaultRetentionPolicy() map[string]RetentionRule {
	return map[string]RetentionRule{
		"user_accounts": {
			Store:         "user_accounts",
			Action:        "IMMEDIATE_DELETE",
			RetentionDays: 0,
			Basis:         "Parent erasure request",
		},
		"weekly_digest_deliveries": {
			Store:  "weekly_digest_deliveries",
			Action: "IMMEDIATE_DELETE",
			Basis:  "Parent erasure request",
		},
		"student_profiles": {
			Store:         "student_profiles",
			Action:        "IMMEDIATE_DELETE",
			RetentionDays: 0,
			Basis:         "Child profile minimization and right to erasure",
		},
		"learning_records": {
			Store:         "learning_records",
			Action:        "IMMEDIATE_DELETE",
			RetentionDays: 0,
			Basis:         "Derived child activity erased with student profile",
		},
		"state_stores": {
			Store:         "state_stores",
			Action:        "IMMEDIATE_DELETE_AND_SCRUB",
			RetentionDays: 0,
			Basis:         "phase2_state deleted; shared_state crew/showcase/school_portal scrubbed",
		},
		"economy_ledger": {
			Store:         "economy_ledger",
			Action:        "IMMEDIATE_DELETE",
			RetentionDays: 0,
			Basis:         "student_wallets and currency_transactions erased with student profile",
		},
		"billing_subscriptions": {
			Store:         "billing_subscriptions",
			Action:        "IMMEDIATE_DELETE",
			RetentionDays: 0,
			Basis:         "Active/historical subscription link erased from account",
		},
		"billing_fiscal_records": {
			Store:         "billing_fiscal_records",
			Action:        "PSEUDONYMIZED_PROPOSED_7_YEARS",
			RetentionDays: 2555,
			Basis:         "Proposed 7-year retention pending legal review: paid invoices/checkouts pseudonymized; unpaid checkouts deleted",
		},
		"audit_logs": {
			Store:         "audit_logs",
			Action:        "REDACTED_PROPOSED_1_YEAR",
			RetentionDays: 365,
			Basis:         "Proposed 1-year retention pending legal review: actor/entity identifiers tombstoned and diff_json redacted",
		},
		"helpdesk_tickets": {
			Store:         "helpdesk_tickets",
			Action:        "PSEUDONYMIZED_PROPOSED_1_YEAR",
			RetentionDays: 365,
			Basis:         "Proposed 1-year retention pending privacy review: support ticket threads retained for service history; submitter_id and help_ticket_messages.author_id tombstoned and free-text content redacted",
		},
		"redis_sessions_and_cache": {
			Store:         "redis_sessions_and_cache",
			Action:        "IMMEDIATE_INVALIDATE",
			RetentionDays: 0,
			Basis:         "Refresh tokens (auth:rt:*), OTP codes/attempts, and login throttle keys deleted and re-verified; access tokens rejected after account/profile deletion",
		},
	}
}

func hashAccountID(accountID string) string {
	sum := sha256.Sum256([]byte(accountID))
	return hex.EncodeToString(sum[:])
}

func erasureTombstone(jobID string) string {
	clean := strings.ReplaceAll(strings.TrimSpace(jobID), "-", "")
	if clean == "" {
		clean = "unknown"
	}
	return "ERASED:" + clean
}

func isStaffHelpdeskRole(role string) bool {
	switch strings.ToUpper(strings.TrimSpace(role)) {
	case "", "ADMIN", "CONTENT_EDITOR", "SUPPORT":
		return true
	default:
		return false
	}
}

func (s *Service) authorizeParentPrivacyAction(ctx context.Context, actor auth.Principal, targetAccountID string, requireOTP bool, otpCode string) (string, error) {
	if actor.Role != auth.RoleParent {
		return "", ErrParentGateRequired
	}
	if strings.TrimSpace(actor.ID) == "" {
		return "", ErrAccountNotFound
	}
	if target := strings.TrimSpace(targetAccountID); target != "" && target != actor.ID {
		return "", ErrUnauthorizedPrivacyAction
	}
	if s.pool == nil {
		return "", ErrPrivacyStoreUnavailable
	}
	if _, err := uuid.Parse(actor.ID); err != nil {
		return "", ErrAccountNotFound
	}
	var role string
	var otpEnabled bool
	err := s.pool.QueryRow(ctx, `
		SELECT role, otp_enabled FROM user_accounts WHERE id = $1::uuid
	`, actor.ID).Scan(&role, &otpEnabled)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", ErrAccountNotFound
	}
	if err != nil {
		return "", err
	}
	if role != string(auth.RoleParent) {
		return "", ErrParentGateRequired
	}
	if requireOTP && otpEnabled {
		s.mu.Lock()
		authSvc := s.authSvc
		s.mu.Unlock()
		if strings.TrimSpace(otpCode) == "" || authSvc == nil {
			return "", ErrOTPRequired
		}
		if err := authSvc.VerifyParentOTP(ctx, actor, strings.TrimSpace(otpCode)); err != nil {
			return "", ErrOTPRequired
		}
	}
	return actor.ID, nil
}

func (s *Service) EnqueuePrivacyExport(ctx context.Context, actor auth.Principal, req PrivacyExportRequest) (PrivacyJob, error) {
	accountID, err := s.authorizeParentPrivacyAction(ctx, actor, req.TargetAccountID, true, req.OTPCode)
	if err != nil {
		return PrivacyJob{}, err
	}
	return s.createPrivacyJob(ctx, PrivacyJobExport, accountID, string(actor.Role))
}

func (s *Service) EnqueuePrivacyErasure(ctx context.Context, actor auth.Principal, req ErasureRequest) (PrivacyJob, error) {
	accountID, err := s.authorizeParentPrivacyAction(ctx, actor, req.TargetAccountID, true, req.OTPCode)
	if err != nil {
		return PrivacyJob{}, err
	}
	return s.createPrivacyJob(ctx, PrivacyJobErasure, accountID, string(actor.Role))
}

func (s *Service) createPrivacyJob(ctx context.Context, jobType, accountID, role string) (PrivacyJob, error) {
	job, _, err := s.createPrivacyJobWithLease(ctx, jobType, accountID, role, "", 0)
	return job, err
}

// createPrivacyJobClaimed atomically inserts a privacy job and its queue row
// already leased to the inline caller so a background worker cannot claim the
// row while the synchronous request is still executing.
func (s *Service) createPrivacyJobClaimed(ctx context.Context, jobType, accountID, role, leasePrefix string, leaseDuration time.Duration) (PrivacyJob, ClaimedPrivacyJob, error) {
	if leaseDuration <= 0 {
		leaseDuration = PrivacyJobLeaseDuration
	}
	return s.createPrivacyJobWithLease(ctx, jobType, accountID, role, strings.TrimSpace(leasePrefix), leaseDuration)
}

func (s *Service) createPrivacyJobWithLease(ctx context.Context, jobType, accountID, role, leasePrefix string, leaseDuration time.Duration) (PrivacyJob, ClaimedPrivacyJob, error) {
	now := s.now()
	job := PrivacyJob{
		JobType:         jobType,
		AccountIDHash:   hashAccountID(accountID),
		RequestedByRole: role,
		Status:          PrivacyJobPending,
		RetentionPolicy: DefaultRetentionPolicy(),
		StoreProofs:     []StoreProof{},
		Summary:         map[string]any{},
		RequestedAt:     now,
	}
	policyJSON, err := json.Marshal(job.RetentionPolicy)
	if err != nil {
		return PrivacyJob{}, ClaimedPrivacyJob{}, err
	}
	claimable := leasePrefix != ""
	status := job.Status
	var startedAt *time.Time
	if claimable {
		status = PrivacyJobRunning
		job.Status = status
		started := now
		startedAt = &started
		job.StartedAt = startedAt
	}
	var claim ClaimedPrivacyJob
	if err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		if err := tx.QueryRow(ctx, `
			INSERT INTO privacy_jobs (
				job_type, account_id_hash, requested_by_role, status,
				retention_policy, store_proofs, summary, requested_at, started_at, updated_at
			) VALUES ($1,$2,$3,$4,$5::jsonb,'[]'::jsonb,'{}'::jsonb,$6,$7,$6)
			RETURNING id::text
		`, job.JobType, job.AccountIDHash, job.RequestedByRole, status, policyJSON, now, startedAt).Scan(&job.ID); err != nil {
			return err
		}
		if claimable {
			leaseOwner := leasePrefix + "-" + job.ID
			leaseUntil := now.Add(leaseDuration)
			if _, err := tx.Exec(ctx, `
				INSERT INTO privacy_job_queue (
					job_id, job_type, account_id, attempts, available_at,
					lease_owner, lease_until, created_at, updated_at
				) VALUES ($1::uuid,$2,$3,1,$4,$5,$6,$4,$4)
			`, job.ID, job.JobType, accountID, now, leaseOwner, leaseUntil); err != nil {
				return err
			}
			claim = ClaimedPrivacyJob{
				JobID:      job.ID,
				JobType:    job.JobType,
				AccountID:  accountID,
				LeaseOwner: leaseOwner,
				Attempts:   1,
			}
			return nil
		}
		_, err := tx.Exec(ctx, `
			INSERT INTO privacy_job_queue (
				job_id, job_type, account_id, available_at, created_at, updated_at
			) VALUES ($1::uuid,$2,$3,$4,$4,$4)
		`, job.ID, job.JobType, accountID, now)
		return err
	}); err != nil {
		return PrivacyJob{}, ClaimedPrivacyJob{}, err
	}
	return job, claim, nil
}

func (s *Service) GetPrivacyJob(ctx context.Context, actor auth.Principal, jobID string) (PrivacyJob, error) {
	if actor.Role != auth.RoleParent || actor.ID == "" || s.pool == nil {
		return PrivacyJob{}, ErrUnauthorizedPrivacyAction
	}
	if _, err := uuid.Parse(jobID); err != nil {
		return PrivacyJob{}, ErrPrivacyJobNotFound
	}
	var job PrivacyJob
	var policyRaw, proofsRaw, summaryRaw []byte
	var errMsg *string
	err := s.pool.QueryRow(ctx, `
		SELECT id::text, job_type, account_id_hash, requested_by_role, status,
		       retention_policy, store_proofs, summary, error_message,
		       requested_at, started_at, completed_at
		FROM privacy_jobs
		WHERE id = $1::uuid AND account_id_hash=$2
	`, jobID, hashAccountID(actor.ID)).Scan(
		&job.ID, &job.JobType, &job.AccountIDHash, &job.RequestedByRole, &job.Status,
		&policyRaw, &proofsRaw, &summaryRaw, &errMsg,
		&job.RequestedAt, &job.StartedAt, &job.CompletedAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return PrivacyJob{}, ErrPrivacyJobNotFound
	}
	if err != nil {
		return PrivacyJob{}, err
	}
	job.RequestedAt = job.RequestedAt.UTC()
	if errMsg != nil {
		job.ErrorMessage = *errMsg
	}
	_ = json.Unmarshal(policyRaw, &job.RetentionPolicy)
	_ = json.Unmarshal(proofsRaw, &job.StoreProofs)
	_ = json.Unmarshal(summaryRaw, &job.Summary)
	if job.RetentionPolicy == nil {
		job.RetentionPolicy = map[string]RetentionRule{}
	}
	if job.StoreProofs == nil {
		job.StoreProofs = []StoreProof{}
	}
	if job.Summary == nil {
		job.Summary = map[string]any{}
	}
	return job, nil
}

func (s *Service) WaitAsyncJobs() {
	s.asyncWG.Wait()
}

// ClaimNextPrivacyJob leases the oldest claimable durable privacy job under
// SKIP LOCKED. Jobs whose lease expired after a crash become claimable again.
func (s *Service) ClaimNextPrivacyJob(ctx context.Context, workerID string, leaseDuration time.Duration) (ClaimedPrivacyJob, error) {
	return s.claimPrivacyJob(ctx, workerID, leaseDuration, "")
}

func (s *Service) claimPrivacyJob(ctx context.Context, workerID string, leaseDuration time.Duration, exactJobID string) (ClaimedPrivacyJob, error) {
	if s.pool == nil {
		return ClaimedPrivacyJob{}, ErrPrivacyStoreUnavailable
	}
	workerID = strings.TrimSpace(workerID)
	if workerID == "" {
		workerID = "privacy-worker"
	}
	if leaseDuration <= 0 {
		leaseDuration = PrivacyJobLeaseDuration
	}
	now := s.now()
	leaseUntil := now.Add(leaseDuration)
	var claim ClaimedPrivacyJob
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		var accountHash, requestedByRole string
		query := `
			SELECT q.job_id::text, q.job_type, q.account_id, q.attempts,
			       j.account_id_hash, j.requested_by_role
			FROM privacy_job_queue q
			JOIN privacy_jobs j ON j.id = q.job_id
			WHERE j.status IN ('PENDING', 'RUNNING')
			  AND q.available_at <= $1
			  AND (q.lease_until IS NULL OR q.lease_until <= $1)`
		args := []any{now}
		if exactJobID != "" {
			query += `
			  AND q.job_id = $2::uuid`
			args = append(args, exactJobID)
		}
		query += `
			ORDER BY q.created_at, q.job_id
			LIMIT 1
			FOR UPDATE OF q SKIP LOCKED`
		err := tx.QueryRow(ctx, query, args...).Scan(&claim.JobID, &claim.JobType, &claim.AccountID, &claim.Attempts, &accountHash, &requestedByRole)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNoPrivacyJobAvailable
		}
		if err != nil {
			return err
		}
		return leasePrivacyJobClaimTx(ctx, tx, now, leaseUntil, workerID, &claim, accountHash, requestedByRole)
	})
	if err != nil {
		return ClaimedPrivacyJob{}, err
	}
	return claim, nil
}

func leasePrivacyJobClaimTx(ctx context.Context, tx pgx.Tx, now, leaseUntil time.Time, leaseOwner string, claim *ClaimedPrivacyJob, accountHash, requestedByRole string) error {
	if requestedByRole != string(auth.RoleParent) || hashAccountID(claim.AccountID) != accountHash {
		return ErrPrivacyVerification
	}
	if _, err := tx.Exec(ctx, `
		UPDATE privacy_job_queue
		SET attempts = attempts + 1, lease_owner = $2, lease_until = $3, updated_at = $4
		WHERE job_id = $1::uuid
	`, claim.JobID, leaseOwner, leaseUntil, now); err != nil {
		return err
	}
	claim.Attempts++
	claim.LeaseOwner = leaseOwner
	tag, err := tx.Exec(ctx, `
		UPDATE privacy_jobs
		SET status = 'RUNNING', started_at = COALESCE(started_at, $2), updated_at = $2
		WHERE id = $1::uuid AND status IN ('PENDING', 'RUNNING')
	`, claim.JobID, now)
	if err != nil {
		return err
	}
	if tag.RowsAffected() != 1 {
		return ErrNoPrivacyJobAvailable
	}
	return nil
}

// claimPendingPrivacyJob atomically leases one specific PENDING job only when its
// type and account hash match, leaving foreign or mismatched jobs untouched.
func (s *Service) claimPendingPrivacyJob(ctx context.Context, leaseOwner string, leaseDuration time.Duration, jobID, jobType, accountID string) (ClaimedPrivacyJob, error) {
	if s.pool == nil {
		return ClaimedPrivacyJob{}, ErrPrivacyStoreUnavailable
	}
	if _, err := uuid.Parse(jobID); err != nil {
		return ClaimedPrivacyJob{}, ErrPrivacyJobNotFound
	}
	if leaseDuration <= 0 {
		leaseDuration = PrivacyJobLeaseDuration
	}
	now := s.now()
	leaseUntil := now.Add(leaseDuration)
	var claim ClaimedPrivacyJob
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		var accountHash, requestedByRole string
		err := tx.QueryRow(ctx, `
			SELECT q.job_id::text, q.job_type, q.account_id, q.attempts,
			       j.account_id_hash, j.requested_by_role
			FROM privacy_job_queue q
			JOIN privacy_jobs j ON j.id = q.job_id
			WHERE q.job_id = $1::uuid
			  AND q.job_type = $2
			  AND q.available_at <= $3
			  AND (q.lease_until IS NULL OR q.lease_until <= $3)
			  AND j.status = 'PENDING'
			  AND j.job_type = $2
			  AND j.account_id_hash = $4
			  AND j.requested_by_role = 'PARENT'
			FOR UPDATE OF q SKIP LOCKED
		`, jobID, jobType, now, hashAccountID(accountID)).Scan(
			&claim.JobID, &claim.JobType, &claim.AccountID, &claim.Attempts, &accountHash, &requestedByRole,
		)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrPrivacyJobNotFound
		}
		if err != nil {
			return err
		}
		if err := leasePrivacyJobClaimTx(ctx, tx, now, leaseUntil, leaseOwner, &claim, accountHash, requestedByRole); err != nil {
			if errors.Is(err, ErrNoPrivacyJobAvailable) {
				return ErrPrivacyJobNotFound
			}
			return err
		}
		return nil
	})
	if err != nil {
		return ClaimedPrivacyJob{}, err
	}
	return claim, nil
}

type privacyJobFence struct {
	JobID      string
	LeaseOwner string
	Attempts   int
}

func fenceFromClaim(claim ClaimedPrivacyJob) *privacyJobFence {
	if strings.TrimSpace(claim.LeaseOwner) == "" {
		return nil
	}
	return &privacyJobFence{JobID: claim.JobID, LeaseOwner: claim.LeaseOwner, Attempts: claim.Attempts}
}

// ProcessClaimedPrivacyJob executes an already-leased job. Completion/failure
// removes its queue row so the temporary raw account linkage is not retained.
func (s *Service) ProcessClaimedPrivacyJob(ctx context.Context, claim ClaimedPrivacyJob) error {
	if s.pool == nil {
		return ErrPrivacyStoreUnavailable
	}
	fence := fenceFromClaim(claim)
	if fence != nil {
		var owner *string
		var attempts int
		err := s.pool.QueryRow(ctx, `
			SELECT lease_owner, attempts FROM privacy_job_queue WHERE job_id = $1::uuid
		`, claim.JobID).Scan(&owner, &attempts)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrPrivacyLeaseLost
		}
		if err != nil {
			return err
		}
		if owner == nil || *owner != fence.LeaseOwner || attempts != fence.Attempts {
			return ErrPrivacyLeaseLost
		}
	}
	var accountHash, status string
	err := s.pool.QueryRow(ctx, `
		SELECT account_id_hash, status FROM privacy_jobs WHERE id = $1::uuid
	`, claim.JobID).Scan(&accountHash, &status)
	if errors.Is(err, pgx.ErrNoRows) {
		return ErrPrivacyJobNotFound
	}
	if err != nil {
		return err
	}
	if status != PrivacyJobRunning || accountHash != hashAccountID(claim.AccountID) {
		return ErrPrivacyJobNotFound
	}
	var execErr error
	switch claim.JobType {
	case PrivacyJobErasure:
		_, execErr = s.executePrivacyErasureJob(ctx, claim.JobID, claim.AccountID, fence)
	case PrivacyJobExport:
		_, execErr = s.executePrivacyExportJob(ctx, claim.JobID, claim.AccountID, fence)
	default:
		return ErrPrivacyJobNotFound
	}
	if execErr != nil {
		if fence == nil || errors.Is(execErr, ErrPrivacyLeaseLost) {
			return execErr
		}
		return s.handleClaimedPrivacyJobFailure(ctx, *fence, execErr)
	}
	return nil
}

// RunPrivacyJobsOnce processes all currently claimable durable privacy jobs.
func (s *Service) RunPrivacyJobsOnce(ctx context.Context, workerID string, leaseDuration time.Duration) (int, error) {
	processed := 0
	for processed < 100 {
		claim, err := s.ClaimNextPrivacyJob(ctx, workerID, leaseDuration)
		if errors.Is(err, ErrNoPrivacyJobAvailable) {
			return processed, nil
		}
		if err != nil {
			return processed, err
		}
		if err := s.ProcessClaimedPrivacyJob(ctx, claim); err != nil {
			return processed, err
		}
		processed++
	}
	return processed, nil
}

func markPrivacyJobCompleted(ctx context.Context, db interface {
	Exec(context.Context, string, ...any) (pgconn.CommandTag, error)
}, jobID string, fence *privacyJobFence, proofs []StoreProof, summary map[string]any, now time.Time) error {
	if proofs == nil {
		proofs = []StoreProof{}
	}
	if summary == nil {
		summary = map[string]any{}
	}
	proofsRaw, err := json.Marshal(proofs)
	if err != nil {
		return err
	}
	summaryRaw, err := json.Marshal(summary)
	if err != nil {
		return err
	}
	if fence != nil {
		if fence.JobID == "" {
			fence.JobID = jobID
		}
		tag, err := db.Exec(ctx, `
			DELETE FROM privacy_job_queue
			WHERE job_id = $1::uuid AND lease_owner = $2 AND attempts = $3
		`, fence.JobID, fence.LeaseOwner, fence.Attempts)
		if err != nil {
			return err
		}
		if tag.RowsAffected() != 1 {
			return ErrPrivacyLeaseLost
		}
		tag, err = db.Exec(ctx, `
			UPDATE privacy_jobs
			SET status = $2, store_proofs = $3::jsonb, summary = $4::jsonb,
			    error_message = NULL, completed_at = $5, updated_at = $5
			WHERE id = $1::uuid AND status='RUNNING'
		`, jobID, PrivacyJobCompleted, proofsRaw, summaryRaw, now)
		if err != nil {
			return err
		}
		if tag.RowsAffected() != 1 {
			return ErrPrivacyJobNotFound
		}
		return nil
	}
	tag, err := db.Exec(ctx, `
		UPDATE privacy_jobs
		SET status = $2, store_proofs = $3::jsonb, summary = $4::jsonb,
		    error_message = NULL, completed_at = $5, updated_at = $5
		WHERE id = $1::uuid AND status='RUNNING'
	`, jobID, PrivacyJobCompleted, proofsRaw, summaryRaw, now)
	if err == nil && tag.RowsAffected() != 1 {
		return ErrPrivacyJobNotFound
	}
	if err != nil {
		return err
	}
	_, err = db.Exec(ctx, `DELETE FROM privacy_job_queue WHERE job_id = $1::uuid`, jobID)
	return err
}

func (s *Service) markPrivacyJobFailedFenced(ctx context.Context, fence privacyJobFence, proofs []StoreProof, now time.Time) error {
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
	defer cancel()
	if proofs == nil {
		proofs = []StoreProof{}
	}
	proofsRaw, err := json.Marshal(proofs)
	if err != nil {
		return err
	}
	return pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `
			DELETE FROM privacy_job_queue
			WHERE job_id = $1::uuid AND lease_owner = $2 AND attempts = $3
		`, fence.JobID, fence.LeaseOwner, fence.Attempts)
		if err != nil {
			return err
		}
		if tag.RowsAffected() != 1 {
			return ErrPrivacyLeaseLost
		}
		tag, err = tx.Exec(ctx, `
			UPDATE privacy_jobs
			SET status = $2, error_message = $3, store_proofs = $4::jsonb, updated_at = $5
			WHERE id = $1::uuid AND status='RUNNING'
		`, fence.JobID, PrivacyJobFailed, "privacy processing failed", proofsRaw, now)
		if err != nil {
			return err
		}
		if tag.RowsAffected() != 1 {
			return ErrPrivacyJobNotFound
		}
		return nil
	})
}

func privacyJobRetryBackoff(attempts int) time.Duration {
	if attempts < 1 {
		attempts = 1
	}
	delay := privacyJobRetryBase
	for i := 1; i < attempts; i++ {
		delay *= 2
		if delay >= privacyJobRetryMax {
			return privacyJobRetryMax
		}
	}
	if delay > privacyJobRetryMax {
		return privacyJobRetryMax
	}
	return delay
}

func isRetryablePrivacyError(err error) bool {
	if err == nil {
		return false
	}
	switch {
	case errors.Is(err, ErrAccountNotFound),
		errors.Is(err, ErrPrivacyVerification),
		errors.Is(err, ErrPrivacyJobNotFound),
		errors.Is(err, ErrPrivacyLeaseLost):
		return false
	case errors.Is(err, context.Canceled),
		errors.Is(err, context.DeadlineExceeded),
		errors.Is(err, ErrCacheInvalidationFailed),
		errors.Is(err, ErrPrivacyStoreUnavailable):
		return true
	default:
		return true
	}
}

func (s *Service) reschedulePrivacyJob(ctx context.Context, fence privacyJobFence, now time.Time) error {
	backoff := privacyJobRetryBackoff(fence.Attempts)
	availableAt := now.Add(backoff)
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
	defer cancel()
	return pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `
			UPDATE privacy_job_queue
			SET lease_owner = NULL, lease_until = NULL, available_at = $4, updated_at = $3
			WHERE job_id = $1::uuid AND lease_owner = $2 AND attempts = $5
		`, fence.JobID, fence.LeaseOwner, now, availableAt, fence.Attempts)
		if err != nil {
			return err
		}
		if tag.RowsAffected() != 1 {
			return ErrPrivacyLeaseLost
		}
		tag, err = tx.Exec(ctx, `
			UPDATE privacy_jobs
			SET status = $2, error_message = NULL, updated_at = $3
			WHERE id = $1::uuid AND status = $2
		`, fence.JobID, PrivacyJobRunning, now)
		if err != nil {
			return err
		}
		if tag.RowsAffected() != 1 {
			return ErrPrivacyJobNotFound
		}
		return nil
	})
}

func (s *Service) handleClaimedPrivacyJobFailure(ctx context.Context, fence privacyJobFence, jobErr error) error {
	now := s.now()
	if isRetryablePrivacyError(jobErr) && fence.Attempts < PrivacyJobMaxAttempts {
		if err := s.reschedulePrivacyJob(ctx, fence, now); err != nil {
			slog.Error("failed to reschedule privacy job", "jobId", fence.JobID, "attempts", fence.Attempts, "error", err)
			return err
		}
		slog.Warn("privacy job transient failure rescheduled",
			"jobId", fence.JobID,
			"attempts", fence.Attempts,
			"availableAt", now.Add(privacyJobRetryBackoff(fence.Attempts)),
			"error", jobErr,
		)
		return jobErr
	}
	if err := s.markPrivacyJobFailedFenced(ctx, fence, nil, now); err != nil {
		slog.Error("failed to mark privacy job terminally failed", "jobId", fence.JobID, "attempts", fence.Attempts, "error", err)
		return err
	}
	return jobErr
}

// handleInlinePrivacyJobFailure applies the exact same fenced terminal and
// retry transition rules as the worker so an expired inline lease can never
// overwrite a job now leased by a worker.
func (s *Service) handleInlinePrivacyJobFailure(ctx context.Context, fence *privacyJobFence, jobErr error) error {
	if fence == nil {
		return jobErr
	}
	return s.handleClaimedPrivacyJobFailure(ctx, *fence, jobErr)
}

// ExportPrivacyDataCtx authorizes a parent (including Parent OTP when enabled) and
// produces a full cross-store export bundle tracked durably in privacy_jobs.
// Password hashes are strictly excluded.
func (s *Service) ExportPrivacyDataCtx(ctx context.Context, actor auth.Principal, req PrivacyExportRequest) (PrivacyExportBundle, error) {
	accountID, err := s.authorizeParentPrivacyAction(ctx, actor, req.TargetAccountID, true, req.OTPCode)
	if err != nil {
		return PrivacyExportBundle{}, err
	}
	_, claim, err := s.createPrivacyJobClaimed(ctx, PrivacyJobExport, accountID, string(actor.Role), "inline-export", PrivacyJobLeaseDuration)
	if err != nil {
		return PrivacyExportBundle{}, err
	}
	fence := fenceFromClaim(claim)
	bundle, err := s.executePrivacyExportJob(ctx, claim.JobID, accountID, fence)
	if err != nil {
		return PrivacyExportBundle{}, s.handleInlinePrivacyJobFailure(ctx, fence, err)
	}
	return bundle, nil
}

func (s *Service) ProcessPrivacyExportJob(ctx context.Context, jobID, accountID string) (PrivacyExportBundle, error) {
	claim, err := s.claimPendingPrivacyJob(ctx, "inline-export-"+jobID, PrivacyJobLeaseDuration, jobID, PrivacyJobExport, accountID)
	if err != nil {
		return PrivacyExportBundle{}, err
	}
	fence := fenceFromClaim(claim)
	bundle, err := s.executePrivacyExportJob(ctx, claim.JobID, accountID, fence)
	if err != nil {
		return PrivacyExportBundle{}, s.handleInlinePrivacyJobFailure(ctx, fence, err)
	}
	return bundle, nil
}

func (s *Service) executePrivacyExportJob(ctx context.Context, jobID, accountID string, fence *privacyJobFence) (PrivacyExportBundle, error) {
	now := s.now()
	var bundle PrivacyExportBundle
	bundle.JobID = jobID
	bundle.AccountID = accountID
	bundle.ExportedAt = now

	bundle.PIIStatus = "PRIVATE_PARENT_EXPORT"
	bundle.PlanCode = PlanFreeExplorer
	bundle.RetentionPolicy = DefaultRetentionPolicy()
	bundle.StoreCounts = map[string]int64{}

	err := pgx.BeginTxFunc(ctx, s.pool, pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly}, func(tx pgx.Tx) error {
		account, err := queryRowAsMap(ctx, tx, `
			SELECT id::text, role, email, phone, display_name, otp_enabled,
			       preferred_locale, preferred_theme, timezone, created_at, updated_at,
			       weekly_digest_enabled, weekly_digest_channel, weekly_digest_locale,
			       weekly_digest_day_of_week, weekly_digest_hour_local
			FROM user_accounts
			WHERE id = $1::uuid
		`, accountID)
		if err != nil {
			return err
		}
		if account == nil {
			return ErrAccountNotFound
		}
		// Exclude token hashes, provider errors and legacy per-child summaries.
		deliveries, err := queryRowsAsMaps(ctx, tx, `
			SELECT week_key, channel, locale, status, provider_name, sent_at, created_at, updated_at,
			       CASE WHEN jsonb_typeof(summary_json) = 'object' THEN summary_json END AS summary_json
			FROM weekly_digest_deliveries WHERE parent_id = $1::uuid ORDER BY week_key
		`, accountID)
		if err != nil {
			return err
		}
		account["weekly_digest_deliveries"] = deliveries
		bundle.StoreCounts["weekly_digest_deliveries"] = int64(len(deliveries))
		bundle.Account = account
		bundle.StoreCounts["user_accounts"] = 1

		children, err := queryRowsAsMaps(ctx, tx, `
			SELECT id::text, parent_account_id::text, school_id::text, classroom_id::text,
			       login_id, first_name, masked_display_name, grade, birthday, gender,
			       preferred_locale, preferred_theme, timezone, avatar_pack_id, avatar_item_id,
			       astro_buddy_config, astro_buddy_name, crew_code, daily_orbit_tier,
			       active_daily_curricula_by_subject, active_duel_curricula_by_subject,
			       brain_galaxy_daily_cap_sec, brain_galaxy_window_start::text,
			       brain_galaxy_window_end::text, next_promotion_date, created_at, updated_at
			FROM student_profiles
			WHERE parent_account_id = $1::uuid
			ORDER BY created_at, id
		`, accountID)
		if err != nil {
			return err
		}
		bundle.Children = children
		bundle.StoreCounts["student_profiles"] = int64(len(children))

		childIDs := make([]string, 0, len(children))
		childLogins := make(map[string]bool, len(children))
		childIDSet := make(map[string]bool, len(children))
		for _, c := range children {
			if id, ok := c["id"].(string); ok && id != "" {
				childIDs = append(childIDs, id)
				childIDSet[id] = true
			}
			if login, ok := c["login_id"].(string); ok && login != "" {
				childLogins[strings.ToLower(login)] = true
			}
		}

		// Learning records across every child-owned table
		learning := map[string]any{}
		if err := exportChildTable(ctx, tx, learning, bundle.StoreCounts, "question_attempts", `SELECT id::text, student_id::text, subject_id::text, question_id::text, question_seed, skill_id::text, mode, session_id::text, submitted_answer, is_correct, is_skipped, is_first_check, time_spent_ms, created_at FROM question_attempts WHERE student_id = ANY($1::uuid[])`, childIDs); err != nil {
			return err
		}
		if err := exportChildTable(ctx, tx, learning, bundle.StoreCounts, "student_skill_stats", `SELECT student_id::text, skill_id::text, recent_window_count, recent_correct_count, proficiency_pct, proficiency_tier, best_session_score, best_stars, updated_at FROM student_skill_stats WHERE student_id = ANY($1::uuid[])`, childIDs); err != nil {
			return err
		}
		if err := exportChildTable(ctx, tx, learning, bundle.StoreCounts, "daily_orbit_sessions", `SELECT id::text, student_id::text, subject_id::text, local_date::text, tier, questions_json, change_question_used, correct_count, total_sp_earned, completed_at, created_at FROM daily_orbit_sessions WHERE student_id = ANY($1::uuid[])`, childIDs); err != nil {
			return err
		}
		if err := exportChildTable(ctx, tx, learning, bundle.StoreCounts, "daily_orbit_prefs", `SELECT student_id::text, grade, tier, active_curricula, total_sp, updated_at FROM daily_orbit_prefs WHERE student_id = ANY($1::uuid[])`, childIDs); err != nil {
			return err
		}
		if err := exportChildTable(ctx, tx, learning, bundle.StoreCounts, "student_streaks", `SELECT student_id::text, subject_id::text, current_streak, longest_streak, cryo_shields, nova_pet_stage, last_completed_local_date::text, reminder_enabled, push_subscription, today_correct_count, today_local_date::text, reminder_time_local, updated_at FROM student_streaks WHERE student_id = ANY($1::uuid[])`, childIDs); err != nil {
			return err
		}
		if err := exportChildTable(ctx, tx, learning, bundle.StoreCounts, "streak_calendar_days", `SELECT student_id::text, subject_id::text, local_date::text, status FROM streak_calendar_days WHERE student_id = ANY($1::uuid[])`, childIDs); err != nil {
			return err
		}
		if err := exportChildTable(ctx, tx, learning, bundle.StoreCounts, "training_skill_stats", `SELECT student_id::text, skill_code, recent_results, recent_window_count, recent_correct_count, proficiency_pct, proficiency_tier, best_session_score, best_stars, has_full_session, updated_at FROM training_skill_stats WHERE student_id = ANY($1::uuid[])`, childIDs); err != nil {
			return err
		}
		if err := exportChildTable(ctx, tx, learning, bundle.StoreCounts, "training_practice_sessions", `SELECT id, student_id::text, skill_code, grade, mode, seed, answered, correct_count, created_at FROM training_practice_sessions WHERE student_id = ANY($1::uuid[])`, childIDs); err != nil {
			return err
		}
		if err := exportChildTable(ctx, tx, learning, bundle.StoreCounts, "practice_mistakes", `SELECT id::text, student_id::text, source, instance, template_code, generator_version, seed, grade, topic, skill_code, wrong_count, last_attempt_at, revision, streak, status, available_from FROM practice_mistakes WHERE student_id = ANY($1::uuid[])`, childIDs); err != nil {
			return err
		}
		if err := exportChildTable(ctx, tx, learning, bundle.StoreCounts, "training_attempt_receipts", `SELECT student_id::text, attempt_id FROM training_attempt_receipts WHERE student_id = ANY($1::uuid[])`, childIDs); err != nil {
			return err
		}
		if err := exportChildTable(ctx, tx, learning, bundle.StoreCounts, "training_review_schedules", `SELECT student_id::text, skill_code, next_review_date::text, interval_days, success_streak, last_reviewed_date::text, last_outcome_correct, created_at, updated_at FROM training_review_schedules WHERE student_id = ANY($1::uuid[])`, childIDs); err != nil {
			return err
		}
		if err := exportChildTable(ctx, tx, learning, bundle.StoreCounts, "training_review_receipts", `SELECT student_id::text, application_id, skill_code, applied_at FROM training_review_receipts WHERE student_id = ANY($1::uuid[])`, childIDs); err != nil {
			return err
		}
		if err := exportChildTable(ctx, tx, learning, bundle.StoreCounts, "academy_lesson_progress", `SELECT student_id::text, lesson_id::text, stage_states, saved_draft_answers, star_scrolls_earned, completion_pct, updated_at FROM academy_lesson_progress WHERE student_id = ANY($1::uuid[])`, childIDs); err != nil {
			return err
		}
		if err := exportChildTable(ctx, tx, learning, bundle.StoreCounts, "astro_quiz_attempts", `SELECT id::text, student_id::text, paper_id::text, status, elapsed_sec, draft_answers, score, submitted_at, supply_pod_week_key, created_at FROM astro_quiz_attempts WHERE student_id = ANY($1::uuid[])`, childIDs); err != nil {
			return err
		}
		if err := exportChildTable(ctx, tx, learning, bundle.StoreCounts, "student_assignments", `SELECT assignment_id::text, student_id::text, status, progress_count, score, completed_at FROM student_assignments WHERE student_id = ANY($1::uuid[])`, childIDs); err != nil {
			return err
		}
		if err := exportChildTable(ctx, tx, learning, bundle.StoreCounts, "student_story_unlocks", `SELECT student_id::text, chapter_id::text, last_page_read, unlocked_at FROM student_story_unlocks WHERE student_id = ANY($1::uuid[])`, childIDs); err != nil {
			return err
		}
		if err := exportChildTable(ctx, tx, learning, bundle.StoreCounts, "student_daily_badges", `SELECT student_id::text, local_date::text, tier, unlocked_via_ac, updated_at FROM student_daily_badges WHERE student_id = ANY($1::uuid[])`, childIDs); err != nil {
			return err
		}
		if err := exportChildTable(ctx, tx, learning, bundle.StoreCounts, "star_crew_members", `SELECT crew_id::text, student_id::text, joined_at FROM star_crew_members WHERE student_id = ANY($1::uuid[])`, childIDs); err != nil {
			return err
		}
		if err := exportChildTable(ctx, tx, learning, bundle.StoreCounts, "star_crews", `SELECT id::text, name, created_by_student_id::text, created_at FROM star_crews WHERE created_by_student_id = ANY($1::uuid[])`, childIDs); err != nil {
			return err
		}
		if err := exportChildTable(ctx, tx, learning, bundle.StoreCounts, "star_duels", `SELECT id::text, subject_id::text, CASE WHEN challenger_id=ANY($1::uuid[]) THEN challenger_id::text END AS challenger_id, CASE WHEN opponent_id=ANY($1::uuid[]) THEN opponent_id::text END AS opponent_id, match_type, grade, question_ids, challenger_score, opponent_score, status, local_date::text, created_at FROM star_duels WHERE challenger_id = ANY($1::uuid[]) OR opponent_id = ANY($1::uuid[])`, childIDs); err != nil {
			return err
		}
		if err := exportChildTable(ctx, tx, learning, bundle.StoreCounts, "super_nova_attempts", `SELECT id::text, student_id::text, subject_id::text, mode, is_practice, score, week_key, metadata, created_at FROM super_nova_attempts WHERE student_id = ANY($1::uuid[])`, childIDs); err != nil {
			return err
		}
		if err := exportChildTable(ctx, tx, learning, bundle.StoreCounts, "brain_galaxy_sessions", `SELECT id::text, student_id::text, subject_id::text, zone, game_code, local_date::text, seconds_played, high_score, entry_paid_ac, started_at, ended_at FROM brain_galaxy_sessions WHERE student_id = ANY($1::uuid[])`, childIDs); err != nil {
			return err
		}
		if err := exportChildTable(ctx, tx, learning, bundle.StoreCounts, "question_feedback", `SELECT id::text, student_id::text, question_id::text, seed, locale, category, message, status, created_at FROM question_feedback WHERE student_id = ANY($1::uuid[])`, childIDs); err != nil {
			return err
		}
		parentAssignments, err := queryRowsAsMaps(ctx, tx, `
			SELECT id::text, subject_id::text, assigned_by_role, assigned_by_id::text,
			       title, question_ids::text[], due_date, academic_year, reward_ac, created_at
			FROM assignments
			WHERE assigned_by_role = 'PARENT' AND assigned_by_id = $1::uuid
		`, accountID)
		if err != nil {
			return err
		}
		learning["parent_assignments"] = parentAssignments
		bundle.StoreCounts["assignments"] = int64(len(parentAssignments))
		bundle.LearningRecords = learning

		// State stores (phase2_state + shared_state filtered strictly to family children)
		phase2Rows := make([]map[string]any, 0)
		if len(childIDs) > 0 {
			phase2Rows, err = queryRowsAsMaps(ctx, tx, `
				SELECT student_id::text, module, payload, updated_at
				FROM phase2_state
				WHERE student_id = ANY($1::uuid[])
				ORDER BY student_id, module
			`, childIDs)
			if err != nil {
				return err
			}
		}
		sharedMatches, err := exportSharedStateTx(ctx, tx, childIDSet, childLogins)
		if err != nil {
			return err
		}
		bundle.StateStores = map[string]any{
			"phase2_state": phase2Rows,
			"shared_state": sharedMatches,
		}
		bundle.StoreCounts["phase2_state"] = int64(len(phase2Rows))
		bundle.StoreCounts["shared_state"] = int64(len(sharedMatches))

		// Economy ledger
		wallets := make([]map[string]any, 0)
		ledgerTx := make([]map[string]any, 0)
		if len(childIDs) > 0 {
			wallets, err = queryRowsAsMaps(ctx, tx, `
				SELECT student_id::text, total_sp, astro_coins, pilot_xp, pilot_level, total_star_scrolls, updated_at
				FROM student_wallets
				WHERE student_id = ANY($1::uuid[])
			`, childIDs)
			if err != nil {
				return err
			}
			ledgerTx, err = queryRowsAsMaps(ctx, tx, `
				SELECT id::text, student_id::text, subject_id::text, currency, delta, balance_after, source_type, source_id, idempotency_key, created_at
				FROM currency_transactions
				WHERE student_id = ANY($1::uuid[])
				ORDER BY created_at DESC, id
			`, childIDs)
			if err != nil {
				return err
			}
		}
		bundle.Economy = map[string]any{
			"student_wallets":       wallets,
			"currency_transactions": ledgerTx,
		}
		bundle.StoreCounts["student_wallets"] = int64(len(wallets))
		bundle.StoreCounts["currency_transactions"] = int64(len(ledgerTx))

		// Billing records
		legacySubs, err := queryRowsAsMaps(ctx, tx, `
			SELECT id::text, owner_type, owner_id::text, plan_code, status, provider, external_id,
			       current_period_start, current_period_end, created_at, updated_at
			FROM subscriptions
			WHERE owner_type = 'FAMILY' AND owner_id = $1::uuid
		`, accountID)
		if err != nil {
			return err
		}
		billingSub, err := queryRowAsMap(ctx, tx, `
			SELECT account_id, plan_code, status, provider, auto_renew, cancel_at_period_end,
			       current_period_start, current_period_end, grace_until, cancelled_at, last_event_at,
			       created_at, updated_at
			FROM billing_subscriptions
			WHERE account_id = $1
		`, accountID)
		if err != nil {
			return err
		}
		if billingSub != nil {
			if pc, ok := billingSub["plan_code"].(string); ok && pc != "" {
				bundle.PlanCode = pc
			}
			bundle.StoreCounts["billing_subscriptions"] = 1
		}
		checkouts, err := queryRowsAsMaps(ctx, tx, `
			SELECT checkout_id, account_id, plan_code, provider, payment_method, currency,
			       amount_minor, amount_display, status, paid_at, expires_at, anonymized_at,
			       retention_until, created_at, updated_at
			FROM billing_checkout_transactions
			WHERE account_id = $1
			ORDER BY created_at DESC
		`, accountID)
		if err != nil {
			return err
		}
		invoices, err := queryRowsAsMaps(ctx, tx, `
			SELECT id, account_id, checkout_id, event_id, plan_code, provider, payment_method,
			       currency, amount_minor, amount_display, status, issued_at, anonymized_at,
			       retention_until, created_at
			FROM billing_invoices
			WHERE account_id = $1
			ORDER BY issued_at DESC, id DESC
		`, accountID)
		if err != nil {
			return err
		}
		webhooks, err := queryRowsAsMaps(ctx, tx, `
			SELECT provider, event_id, event_type, checkout_id, account_id,
			       signature_verified, outcome, received_at, anonymized_at, retention_until
			FROM billing_webhook_events
			WHERE account_id = $1
			ORDER BY received_at DESC
		`, accountID)
		if err != nil {
			return err
		}
		bundle.InvoiceCount = len(invoices)
		bundle.StoreCounts["subscriptions"] = int64(len(legacySubs))
		bundle.StoreCounts["billing_checkout_transactions"] = int64(len(checkouts))
		bundle.StoreCounts["billing_invoices"] = int64(len(invoices))
		bundle.StoreCounts["billing_webhook_events"] = int64(len(webhooks))
		bundle.Billing = map[string]any{
			"subscriptions":                 legacySubs,
			"billing_subscription":          billingSub,
			"billing_checkout_transactions": checkouts,
			"billing_invoices":              invoices,
			"billing_webhook_events":        webhooks,
		}

		// Helpdesk tickets and public replies for the parent and children.
		familyIDs := append([]string{accountID}, childIDs...)
		helpdeskTickets, err := queryRowsAsMaps(ctx, tx, `
			SELECT id, question_code, locale, message, status, category, priority, submitter_id, created_at, updated_at
			FROM cms_feedback_tickets
			WHERE submitter_id = ANY($1::text[])
			ORDER BY created_at ASC, id ASC
		`, familyIDs)
		if err != nil {
			return err
		}
		helpdeskMessages, err := queryRowsAsMaps(ctx, tx, `
			SELECT ticket_id, id::text AS id, visibility, author_id, author_role, body, created_at
			FROM help_ticket_messages
			WHERE ticket_id IN (
				SELECT id FROM cms_feedback_tickets WHERE submitter_id = ANY($1::text[])
			) AND visibility = 'PUBLIC_REPLY'
			ORDER BY ticket_id ASC, created_at ASC, id ASC
		`, familyIDs)
		if err != nil {
			return err
		}
		for _, msg := range helpdeskMessages {
			role, _ := msg["author_role"].(string)
			if isStaffHelpdeskRole(role) {
				delete(msg, "author_id")
				msg["author_role"] = "SUPPORT"
			}
		}
		bundle.Helpdesk = map[string]any{
			"cms_feedback_tickets": helpdeskTickets,
			"help_ticket_messages": helpdeskMessages,
		}
		bundle.StoreCounts["cms_feedback_tickets"] = int64(len(helpdeskTickets))
		bundle.StoreCounts["help_ticket_messages"] = int64(len(helpdeskMessages))

		// Audit logs tied to parent or children
		auditRows, err := queryRowsAsMaps(ctx, tx, `
			SELECT id::text, actor_role, action, entity_type, CASE WHEN entity_id=ANY($2::text[]) THEN entity_id END AS entity_id, created_at, anonymized_at, retention_until
			FROM audit_logs
			WHERE actor_id::text = ANY($2::text[]) OR entity_id = ANY($2::text[]) OR actor_id=$1::uuid
			ORDER BY created_at DESC
		`, accountID, familyIDs)
		if err != nil {
			return err
		}
		bundle.AuditLogs = auditRows
		bundle.StoreCounts["audit_logs"] = int64(len(auditRows))
		return nil
	})
	if err != nil {
		return PrivacyExportBundle{}, err
	}
	if err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		return markPrivacyJobCompleted(ctx, tx, jobID, fence, nil, map[string]any{"storeCounts": bundle.StoreCounts}, s.now())
	}); err != nil {
		return PrivacyExportBundle{}, err
	}
	return bundle, nil
}

// StartAsyncPrivacyErasure authorizes a parent, persists a PENDING privacy job
// and durable queue row, and attempts prompt processing of only that job via the
// same leased queue used by the worker. Errors are logged rather than discarded.
func (s *Service) StartAsyncPrivacyErasure(ctx context.Context, actor auth.Principal, req ErasureRequest) (PrivacyJob, error) {
	job, err := s.EnqueuePrivacyErasure(ctx, actor, req)
	if err != nil {
		return PrivacyJob{}, err
	}
	s.asyncWG.Add(1)
	go func() {
		defer s.asyncWG.Done()
		bgCtx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
		defer cancel()
		claim, claimErr := s.claimPrivacyJob(bgCtx, "async-"+job.ID, PrivacyJobLeaseDuration, job.ID)
		if claimErr != nil {
			if errors.Is(claimErr, ErrNoPrivacyJobAvailable) {
				slog.Warn("async privacy erasure job was not claimable", "jobId", job.ID)
			} else {
				slog.Error("failed to claim async privacy erasure job", "jobId", job.ID, "error", claimErr)
			}
			return
		}
		if processErr := s.ProcessClaimedPrivacyJob(bgCtx, claim); processErr != nil {
			slog.Error("async privacy erasure job failed", "jobId", job.ID, "error", processErr)
		}
	}()
	return job, nil
}

// EraseAccountDataCtx authorizes a parent, creates a durable privacy job, executes
// verified cross-store erasure synchronously, and returns the receipt.
func (s *Service) EraseAccountDataCtx(ctx context.Context, actor auth.Principal, req ErasureRequest) (ErasureReceipt, error) {
	accountID, err := s.authorizeParentPrivacyAction(ctx, actor, req.TargetAccountID, true, req.OTPCode)
	if err != nil {
		return ErasureReceipt{}, err
	}
	_, claim, err := s.createPrivacyJobClaimed(ctx, PrivacyJobErasure, accountID, string(actor.Role), "inline-erasure", PrivacyJobLeaseDuration)
	if err != nil {
		return ErasureReceipt{}, err
	}
	fence := fenceFromClaim(claim)
	receipt, err := s.executePrivacyErasureJob(ctx, claim.JobID, accountID, fence)
	if err != nil {
		return ErasureReceipt{}, s.handleInlinePrivacyJobFailure(ctx, fence, err)
	}
	return receipt, nil
}

func (s *Service) ProcessPrivacyErasureJob(ctx context.Context, jobID, accountID string) (ErasureReceipt, error) {
	claim, err := s.claimPendingPrivacyJob(ctx, "inline-erasure-"+jobID, PrivacyJobLeaseDuration, jobID, PrivacyJobErasure, accountID)
	if err != nil {
		return ErasureReceipt{}, err
	}
	fence := fenceFromClaim(claim)
	receipt, err := s.executePrivacyErasureJob(ctx, claim.JobID, accountID, fence)
	if err != nil {
		return ErasureReceipt{}, s.handleInlinePrivacyJobFailure(ctx, fence, err)
	}
	return receipt, nil
}

func (s *Service) executePrivacyErasureJob(ctx context.Context, jobID, accountID string, fence *privacyJobFence) (ErasureReceipt, error) {
	now := s.now()
	if s.rdb == nil || s.rdb.Ping(ctx).Err() != nil {
		return ErasureReceipt{}, ErrCacheInvalidationFailed
	}
	var purgedAt time.Time
	var summary map[string]any
	tombstone := erasureTombstone(jobID)
	policy := DefaultRetentionPolicy()
	var (
		proofs      []StoreProof
		parentEmail string
		parentPhone string
		childIDs    []string
		childLogins []string
		subjectIDs  []string
	)

	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		var emailPtr, phonePtr *string
		if err := tx.QueryRow(ctx, `
			SELECT email, phone FROM user_accounts WHERE id = $1::uuid FOR UPDATE
		`, accountID).Scan(&emailPtr, &phonePtr); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return ErrAccountNotFound
			}
			return err
		}
		if emailPtr != nil {
			parentEmail = *emailPtr
		}
		if phonePtr != nil {
			parentPhone = *phonePtr
		}

		childRows, err := tx.Query(ctx, `
			SELECT id::text, login_id FROM student_profiles WHERE parent_account_id = $1::uuid FOR UPDATE
		`, accountID)
		if err != nil {
			return err
		}
		childIDSet := make(map[string]bool)
		childLoginSet := make(map[string]bool)
		for childRows.Next() {
			var cid, loginID string
			if err := childRows.Scan(&cid, &loginID); err != nil {
				childRows.Close()
				return err
			}
			childIDs = append(childIDs, cid)
			childIDSet[cid] = true
			if loginID != "" {
				childLogins = append(childLogins, loginID)
				childLoginSet[strings.ToLower(loginID)] = true
			}
		}
		childRows.Close()
		if err := childRows.Err(); err != nil {
			return err
		}

		subjectIDs = append([]string{accountID}, childIDs...)

		// 1. Learning records (explicit deletion before profile delete so exact counts are proved)
		var learningDeleted int64
		childDeleteStmts := []string{
			`DELETE FROM question_attempts WHERE student_id = ANY($1::uuid[])`,
			`DELETE FROM student_skill_stats WHERE student_id = ANY($1::uuid[])`,
			`DELETE FROM daily_orbit_sessions WHERE student_id = ANY($1::uuid[])`,
			`DELETE FROM daily_orbit_prefs WHERE student_id = ANY($1::uuid[])`,
			`DELETE FROM student_streaks WHERE student_id = ANY($1::uuid[])`,
			`DELETE FROM streak_calendar_days WHERE student_id = ANY($1::uuid[])`,
			`DELETE FROM training_skill_stats WHERE student_id = ANY($1::uuid[])`,
			`DELETE FROM training_practice_sessions WHERE student_id = ANY($1::uuid[])`,
			`DELETE FROM training_attempt_receipts WHERE student_id = ANY($1::uuid[])`,
			`DELETE FROM training_review_receipts WHERE student_id = ANY($1::uuid[])`,
			`DELETE FROM training_review_schedules WHERE student_id = ANY($1::uuid[])`,
			`DELETE FROM practice_mistakes WHERE student_id = ANY($1::uuid[])`,
			`DELETE FROM academy_lesson_progress WHERE student_id = ANY($1::uuid[])`,
			`DELETE FROM astro_quiz_attempts WHERE student_id = ANY($1::uuid[])`,
			`DELETE FROM student_assignments WHERE student_id = ANY($1::uuid[])`,
			`DELETE FROM student_story_unlocks WHERE student_id = ANY($1::uuid[])`,
			`DELETE FROM student_daily_badges WHERE student_id = ANY($1::uuid[])`,
			`DELETE FROM star_crew_members WHERE student_id = ANY($1::uuid[])`,
			`DELETE FROM star_duels WHERE challenger_id = ANY($1::uuid[]) OR opponent_id = ANY($1::uuid[])`,
			`DELETE FROM super_nova_attempts WHERE student_id = ANY($1::uuid[])`,
			`DELETE FROM brain_galaxy_sessions WHERE student_id = ANY($1::uuid[])`,
			`DELETE FROM question_feedback WHERE student_id = ANY($1::uuid[])`,
			`DELETE FROM star_crews WHERE created_by_student_id = ANY($1::uuid[])`,
		}
		if len(childIDs) > 0 {
			for _, q := range childDeleteStmts {
				tag, err := tx.Exec(ctx, q, childIDs)
				if err != nil {
					return fmt.Errorf("delete learning records: %w", err)
				}
				learningDeleted += tag.RowsAffected()
			}
		}
		tag, err := tx.Exec(ctx, `DELETE FROM assignments WHERE assigned_by_role = 'PARENT' AND assigned_by_id = $1::uuid`, accountID)
		if err != nil {
			return err
		}
		learningDeleted += tag.RowsAffected()

		// 2. State stores: phase2_state delete + shared_state scrub
		var phase2Deleted, sharedDeleted, sharedScrubbed int64
		if len(childIDs) > 0 {
			p2Tag, err := tx.Exec(ctx, `DELETE FROM phase2_state WHERE student_id = ANY($1::uuid[])`, childIDs)
			if err != nil {
				return err
			}
			phase2Deleted = p2Tag.RowsAffected()
		}
		sharedDeleted, sharedScrubbed, err = scrubSharedStateTx(ctx, tx, childIDSet, childLoginSet)
		if err != nil {
			return err
		}

		// 3. Economy ledger
		var economyDeleted int64
		if len(childIDs) > 0 {
			txTag, err := tx.Exec(ctx, `DELETE FROM currency_transactions WHERE student_id = ANY($1::uuid[])`, childIDs)
			if err != nil {
				return err
			}
			wTag, err := tx.Exec(ctx, `DELETE FROM student_wallets WHERE student_id = ANY($1::uuid[])`, childIDs)
			if err != nil {
				return err
			}
			economyDeleted = txTag.RowsAffected() + wTag.RowsAffected()
		}

		// 4. Child profiles
		spTag, err := tx.Exec(ctx, `DELETE FROM student_profiles WHERE parent_account_id = $1::uuid`, accountID)
		if err != nil {
			return err
		}

		// 5. Billing subscriptions (immediate delete)
		legacySubTag, err := tx.Exec(ctx, `DELETE FROM subscriptions WHERE owner_type = 'FAMILY' AND owner_id = $1::uuid`, accountID)
		if err != nil {
			return err
		}
		bSubTag, err := tx.Exec(ctx, `DELETE FROM billing_subscriptions WHERE account_id = $1`, accountID)
		if err != nil {
			return err
		}

		// 6. Billing fiscal records (unpaid checkouts deleted; paid checkouts, invoices, webhook dedupe anonymized)
		unpaidChkTag, err := tx.Exec(ctx, `DELETE FROM billing_checkout_transactions WHERE account_id = $1 AND status <> 'PAID'`, accountID)
		if err != nil {
			return err
		}
		paidChkTag, err := tx.Exec(ctx, `
			UPDATE billing_checkout_transactions
			SET account_id = $2, sandbox_url = '', external_ref = NULL,
			    anonymized_at = $3, retention_until = COALESCE(paid_at, created_at) + INTERVAL '7 years',
			    updated_at = $3
			WHERE account_id = $1 AND status = 'PAID'
		`, accountID, tombstone, now)
		if err != nil {
			return err
		}
		invTag, err := tx.Exec(ctx, `
			UPDATE billing_invoices
			SET account_id = $2, anonymized_at = $3, retention_until = issued_at + INTERVAL '7 years'
			WHERE account_id = $1
		`, accountID, tombstone, now)
		if err != nil {
			return err
		}
		whTag, err := tx.Exec(ctx, `
			UPDATE billing_webhook_events
			SET account_id = $2,
			    checkout_id = CASE WHEN checkout_id IS NULL THEN NULL ELSE $2 END,
			    anonymized_at = $3,
			    retention_until = received_at + INTERVAL '7 years'
			WHERE account_id = $1
		`, accountID, tombstone, now)
		if err != nil {
			return err
		}

		// 7. Audit logs (anonymized, redacted, and retention-timestamped for security trail)
		auditTag, err := tx.Exec(ctx, `
			UPDATE audit_logs
			SET actor_id = $2::uuid,
			    entity_id = $3,
			    diff_json = jsonb_build_object('redacted', true, 'erasureJobId', $4::text),
			    anonymized_at = $5,
			    retention_until = created_at + INTERVAL '1 year'
			WHERE actor_id = $1::uuid OR actor_id::text=ANY($6::text[]) OR entity_id = ANY($6::text[])
		`, accountID, nilUUID, tombstone, jobID, now, subjectIDs)
		if err != nil {
			return err
		}

		// 8. Helpdesk conversation identifiers and free text (retained threads are tombstoned and redacted)
		ticketRows, err := tx.Query(ctx, `
			SELECT id FROM cms_feedback_tickets
			WHERE submitter_id = ANY($1::text[])
			FOR UPDATE
		`, subjectIDs)
		if err != nil {
			return err
		}
		ticketIDs := make([]string, 0)
		for ticketRows.Next() {
			var ticketID string
			if err := ticketRows.Scan(&ticketID); err != nil {
				ticketRows.Close()
				return err
			}
			ticketIDs = append(ticketIDs, ticketID)
		}
		ticketRows.Close()
		if err := ticketRows.Err(); err != nil {
			return err
		}
		ticketTag, err := tx.Exec(ctx, `
			UPDATE cms_feedback_tickets
			SET submitter_id = $2,
			    message = '[REDACTED]',
			    resolution_note = '',
			    updated_by = ''
			WHERE id = ANY($1::text[])
		`, ticketIDs, tombstone)
		if err != nil {
			return err
		}
		messageTag, err := tx.Exec(ctx, `
			UPDATE help_ticket_messages
			SET author_id = CASE WHEN author_id = ANY($2::text[]) THEN $3 ELSE author_id END,
			    body = '[REDACTED]'
			WHERE ticket_id = ANY($1::text[]) OR author_id = ANY($2::text[])
		`, ticketIDs, subjectIDs, tombstone)
		if err != nil {
			return err
		}

		// 9. Record the delivery count before deleting the parent cascades to its deliveries.
		digestCount, err := countQuery(ctx, tx, `SELECT COUNT(*) FROM weekly_digest_deliveries WHERE parent_id = $1::uuid`, accountID)
		if err != nil {
			return err
		}
		uaTag, err := tx.Exec(ctx, `DELETE FROM user_accounts WHERE id = $1::uuid`, accountID)
		if err != nil {
			return err
		}

		// 10. Post-deletion verification inside the same transaction
		remDigests, err := countQuery(ctx, tx, `SELECT COUNT(*) FROM weekly_digest_deliveries WHERE parent_id = $1::uuid`, accountID)
		if err != nil {
			return err
		}
		remUA, err := countQuery(ctx, tx, `SELECT COUNT(*) FROM user_accounts WHERE id = $1::uuid`, accountID)
		if err != nil {
			return err
		}
		remSP, err := countQuery(ctx, tx, `SELECT COUNT(*) FROM student_profiles WHERE parent_account_id = $1::uuid`, accountID)
		if err != nil {
			return err
		}
		remLearning, err := countLearningRemainingTx(ctx, tx, accountID, childIDs)
		if err != nil {
			return err
		}
		var remPhase2 int64
		if len(childIDs) > 0 {
			remPhase2, err = countQuery(ctx, tx, `SELECT COUNT(*) FROM phase2_state WHERE student_id = ANY($1::uuid[])`, childIDs)
			if err != nil {
				return err
			}
		}
		remShared, err := countSharedStateRemainingTx(ctx, tx, childIDSet, childLoginSet)
		if err != nil {
			return err
		}
		var remEconomy int64
		if len(childIDs) > 0 {
			rw, err := countQuery(ctx, tx, `SELECT COUNT(*) FROM student_wallets WHERE student_id = ANY($1::uuid[])`, childIDs)
			if err != nil {
				return err
			}
			rt, err := countQuery(ctx, tx, `SELECT COUNT(*) FROM currency_transactions WHERE student_id = ANY($1::uuid[])`, childIDs)
			if err != nil {
				return err
			}
			remEconomy = rw + rt
		}
		remLegacySub, err := countQuery(ctx, tx, `SELECT COUNT(*) FROM subscriptions WHERE owner_type = 'FAMILY' AND owner_id = $1::uuid`, accountID)
		if err != nil {
			return err
		}
		remBSub, err := countQuery(ctx, tx, `SELECT COUNT(*) FROM billing_subscriptions WHERE account_id = $1`, accountID)
		if err != nil {
			return err
		}
		remChk, err := countQuery(ctx, tx, `SELECT COUNT(*) FROM billing_checkout_transactions WHERE account_id = $1`, accountID)
		if err != nil {
			return err
		}
		remInv, err := countQuery(ctx, tx, `SELECT COUNT(*) FROM billing_invoices WHERE account_id = $1`, accountID)
		if err != nil {
			return err
		}
		remWH, err := countQuery(ctx, tx, `SELECT COUNT(*) FROM billing_webhook_events WHERE account_id = $1`, accountID)
		if err != nil {
			return err
		}
		remAudit, err := countQuery(ctx, tx, `SELECT COUNT(*) FROM audit_logs WHERE actor_id::text = ANY($2::text[]) OR entity_id = ANY($2::text[]) OR actor_id=$1::uuid`, accountID, subjectIDs)
		if err != nil {
			return err
		}
		remTicketSubmitter, err := countQuery(ctx, tx, `SELECT COUNT(*) FROM cms_feedback_tickets WHERE submitter_id = ANY($1::text[])`, subjectIDs)
		if err != nil {
			return err
		}
		remTicketContent, err := countQuery(ctx, tx, `SELECT COUNT(*) FROM cms_feedback_tickets WHERE id = ANY($1::text[]) AND (message <> '[REDACTED]' OR resolution_note <> '' OR updated_by <> '')`, ticketIDs)
		if err != nil {
			return err
		}
		remMessageAuthor, err := countQuery(ctx, tx, `SELECT COUNT(*) FROM help_ticket_messages WHERE author_id = ANY($1::text[])`, subjectIDs)
		if err != nil {
			return err
		}
		remMessageContent, err := countQuery(ctx, tx, `SELECT COUNT(*) FROM help_ticket_messages WHERE ticket_id = ANY($1::text[]) AND body <> '[REDACTED]'`, ticketIDs)
		if err != nil {
			return err
		}

		proofs = []StoreProof{
			{Store: "weekly_digest_deliveries", Action: "IMMEDIATE_DELETE", DeletedCount: digestCount, RemainingPIICount: remDigests, Verified: remDigests == 0},
			{Store: "user_accounts", Action: "IMMEDIATE_DELETE", DeletedCount: uaTag.RowsAffected(), RemainingPIICount: remUA, Verified: remUA == 0},
			{Store: "student_profiles", Action: "IMMEDIATE_DELETE", DeletedCount: spTag.RowsAffected(), RemainingPIICount: remSP, Verified: remSP == 0},
			{Store: "learning_records", Action: "IMMEDIATE_DELETE", DeletedCount: learningDeleted, RemainingPIICount: remLearning, Verified: remLearning == 0},
			{Store: "state_stores", Action: "IMMEDIATE_DELETE_AND_SCRUB", DeletedCount: phase2Deleted + sharedDeleted, AnonymizedCount: sharedScrubbed, RemainingPIICount: remPhase2 + remShared, Verified: (remPhase2 + remShared) == 0},
			{Store: "economy_ledger", Action: "IMMEDIATE_DELETE", DeletedCount: economyDeleted, RemainingPIICount: remEconomy, Verified: remEconomy == 0},
			{Store: "billing_subscriptions", Action: "IMMEDIATE_DELETE", DeletedCount: legacySubTag.RowsAffected() + bSubTag.RowsAffected(), RemainingPIICount: remLegacySub + remBSub, Verified: (remLegacySub + remBSub) == 0},
			{Store: "billing_fiscal_records", Action: "PSEUDONYMIZED_PROPOSED_7_YEARS", DeletedCount: unpaidChkTag.RowsAffected(), AnonymizedCount: paidChkTag.RowsAffected() + invTag.RowsAffected() + whTag.RowsAffected(), RemainingPIICount: remChk + remInv + remWH, Verified: (remChk + remInv + remWH) == 0},
			{Store: "audit_logs", Action: "REDACTED_PROPOSED_1_YEAR", AnonymizedCount: auditTag.RowsAffected(), RemainingPIICount: remAudit, Verified: remAudit == 0},
			{Store: "cms_feedback_tickets", Action: "PSEUDONYMIZED_PROPOSED_1_YEAR", AnonymizedCount: ticketTag.RowsAffected(), RemainingPIICount: remTicketSubmitter + remTicketContent, Verified: remTicketSubmitter+remTicketContent == 0},
			{Store: "help_ticket_messages", Action: "PSEUDONYMIZED_PROPOSED_1_YEAR", AnonymizedCount: messageTag.RowsAffected(), RemainingPIICount: remMessageAuthor + remMessageContent, Verified: remMessageAuthor+remMessageContent == 0},
		}
		for _, proof := range proofs {
			if !proof.Verified {
				return ErrPrivacyVerification
			}
		}
		// Redis cannot join the SQL transaction. Invalidate first so a cache failure
		// preserves the account and lookup keys for a retry. A rollback can log users out.
		invalidated, remaining, err := s.invalidateAndVerifyRedis(ctx, accountID, parentEmail, parentPhone, childIDs, childLogins)
		if err != nil || remaining != 0 {
			return ErrCacheInvalidationFailed
		}
		proofs = append(proofs, StoreProof{Store: "redis_sessions_and_cache", Action: "IMMEDIATE_INVALIDATE", InvalidatedCount: invalidated, Verified: true})
		purgedAt = s.now()
		summary = map[string]any{"retainedPii": 0, "allVerified": true, "childrenErased": len(childIDs), "tombstone": tombstone}
		return markPrivacyJobCompleted(ctx, tx, jobID, fence, proofs, summary, purgedAt)
	})
	if err != nil {
		return ErasureReceipt{}, err
	}
	return ErasureReceipt{
		JobID:           jobID,
		AccountID:       accountID,
		Status:          PrivacyJobCompleted,
		Purged:          true,
		PurgedAt:        purgedAt,
		RetainedPII:     0,
		StoreProofs:     proofs,
		RetentionPolicy: policy,
		Summary:         summary,
	}, nil
}

func (s *Service) invalidateAndVerifyRedis(ctx context.Context, parentID, parentEmail, parentPhone string, childIDs, childLogins []string) (int64, int64, error) {
	if s.rdb == nil {
		return 0, -1, ErrCacheInvalidationFailed
	}
	targetSubjects := make(map[string]bool, 1+len(childIDs))
	targetSubjects[parentID] = true
	for _, cid := range childIDs {
		targetSubjects[cid] = true
	}

	var invalidated int64

	// Scan and delete all refresh tokens belonging to parent or children.
	var cursor uint64
	for {
		keys, nextCursor, err := s.rdb.Scan(ctx, cursor, "auth:rt:*", 200).Result()
		if err != nil {
			return invalidated, -1, err
		}
		for _, k := range keys {
			val, err := s.rdb.Get(ctx, k).Result()
			if err != nil && !errors.Is(err, redis.Nil) {
				return invalidated, -1, err
			}
			if err != nil {
				continue
			}
			if targetSubjects[val] {
				if err := s.rdb.Del(ctx, k).Err(); err != nil {
					return invalidated, -1, err
				}
				invalidated++
			}
		}
		cursor = nextCursor
		if cursor == 0 {
			break
		}
	}

	// Delete OTP keys and login-attempt throttle keys.
	directKeys := []string{
		"otp:code:" + parentID,
		"otp:attempts:" + parentID,
	}
	if e := strings.ToLower(strings.TrimSpace(parentEmail)); e != "" {
		directKeys = append(directKeys, "auth:login_attempts:"+e)
	}
	if p := strings.ToLower(strings.TrimSpace(parentPhone)); p != "" {
		directKeys = append(directKeys, "auth:login_attempts:"+p)
	}
	for _, login := range childLogins {
		if l := strings.ToLower(strings.TrimSpace(login)); l != "" {
			directKeys = append(directKeys, "auth:login_attempts:"+l)
		}
	}
	for _, k := range directKeys {
		n, err := s.rdb.Del(ctx, k).Result()
		if err != nil {
			return invalidated, -1, err
		}
		invalidated += n
	}

	// Verify zero matching refresh tokens, OTP keys, or login-attempt keys remain.
	var remaining int64
	cursor = 0
	for {
		keys, nextCursor, err := s.rdb.Scan(ctx, cursor, "auth:rt:*", 200).Result()
		if err != nil {
			return invalidated, -1, err
		}
		for _, k := range keys {
			val, err := s.rdb.Get(ctx, k).Result()
			if err != nil && !errors.Is(err, redis.Nil) {
				return invalidated, -1, err
			}
			if err != nil {
				continue
			}
			if targetSubjects[val] {
				remaining++
			}
		}
		cursor = nextCursor
		if cursor == 0 {
			break
		}
	}
	for _, k := range directKeys {
		n, err := s.rdb.Exists(ctx, k).Result()
		if err != nil {
			return invalidated, -1, err
		}
		remaining += n
	}
	return invalidated, remaining, nil
}

func exportChildTable(ctx context.Context, tx pgx.Tx, dest map[string]any, counts map[string]int64, name, query string, childIDs []string) error {
	if len(childIDs) == 0 {
		dest[name] = []map[string]any{}
		counts[name] = 0
		return nil
	}
	rows, err := queryRowsAsMaps(ctx, tx, query, childIDs)
	if err != nil {
		return err
	}
	dest[name] = rows
	counts[name] = int64(len(rows))
	return nil
}

func queryRowAsMap(ctx context.Context, tx pgx.Tx, query string, args ...any) (map[string]any, error) {
	rows, err := queryRowsAsMaps(ctx, tx, query, args...)
	if err != nil {
		return nil, err
	}
	if len(rows) == 0 {
		return nil, nil
	}
	return rows[0], nil
}

func queryRowsAsMaps(ctx context.Context, tx pgx.Tx, query string, args ...any) ([]map[string]any, error) {
	rows, err := tx.Query(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	descs := rows.FieldDescriptions()
	out := make([]map[string]any, 0)
	for rows.Next() {
		vals, err := rows.Values()
		if err != nil {
			return nil, err
		}
		row := make(map[string]any, len(descs))
		for i, fd := range descs {
			v := vals[i]
			if raw, ok := v.([]byte); ok {
				var parsed any
				if json.Unmarshal(raw, &parsed) == nil {
					v = parsed
				} else {
					v = string(raw)
				}
			}
			row[string(fd.Name)] = v
		}
		out = append(out, row)
	}
	return out, rows.Err()
}

func countQuery(ctx context.Context, tx pgx.Tx, query string, args ...any) (int64, error) {
	var n int64
	if err := tx.QueryRow(ctx, query, args...).Scan(&n); err != nil {
		return 0, err
	}
	return n, nil
}

func countLearningRemainingTx(ctx context.Context, tx pgx.Tx, parentID string, childIDs []string) (int64, error) {
	total, err := countQuery(ctx, tx, `SELECT COUNT(*) FROM assignments WHERE assigned_by_role = 'PARENT' AND assigned_by_id = $1::uuid`, parentID)
	if err != nil {
		return 0, err
	}
	if len(childIDs) == 0 {
		return total, nil
	}
	queries := []string{
		`SELECT COUNT(*) FROM question_attempts WHERE student_id = ANY($1::uuid[])`,
		`SELECT COUNT(*) FROM student_skill_stats WHERE student_id = ANY($1::uuid[])`,
		`SELECT COUNT(*) FROM daily_orbit_sessions WHERE student_id = ANY($1::uuid[])`,
		`SELECT COUNT(*) FROM daily_orbit_prefs WHERE student_id = ANY($1::uuid[])`,
		`SELECT COUNT(*) FROM student_streaks WHERE student_id = ANY($1::uuid[])`,
		`SELECT COUNT(*) FROM streak_calendar_days WHERE student_id = ANY($1::uuid[])`,
		`SELECT COUNT(*) FROM training_skill_stats WHERE student_id = ANY($1::uuid[])`,
		`SELECT COUNT(*) FROM training_practice_sessions WHERE student_id = ANY($1::uuid[])`,
		`SELECT COUNT(*) FROM training_attempt_receipts WHERE student_id = ANY($1::uuid[])`,
		`SELECT COUNT(*) FROM training_review_receipts WHERE student_id = ANY($1::uuid[])`,
		`SELECT COUNT(*) FROM training_review_schedules WHERE student_id = ANY($1::uuid[])`,
		`SELECT COUNT(*) FROM practice_mistakes WHERE student_id = ANY($1::uuid[])`,
		`SELECT COUNT(*) FROM academy_lesson_progress WHERE student_id = ANY($1::uuid[])`,
		`SELECT COUNT(*) FROM astro_quiz_attempts WHERE student_id = ANY($1::uuid[])`,
		`SELECT COUNT(*) FROM student_assignments WHERE student_id = ANY($1::uuid[])`,
		`SELECT COUNT(*) FROM student_story_unlocks WHERE student_id = ANY($1::uuid[])`,
		`SELECT COUNT(*) FROM student_daily_badges WHERE student_id = ANY($1::uuid[])`,
		`SELECT COUNT(*) FROM star_crew_members WHERE student_id = ANY($1::uuid[])`,
		`SELECT COUNT(*) FROM star_crews WHERE created_by_student_id = ANY($1::uuid[])`,
		`SELECT COUNT(*) FROM star_duels WHERE challenger_id = ANY($1::uuid[]) OR opponent_id = ANY($1::uuid[])`,
		`SELECT COUNT(*) FROM super_nova_attempts WHERE student_id = ANY($1::uuid[])`,
		`SELECT COUNT(*) FROM brain_galaxy_sessions WHERE student_id = ANY($1::uuid[])`,
		`SELECT COUNT(*) FROM question_feedback WHERE student_id = ANY($1::uuid[])`,
	}
	for _, q := range queries {
		n, err := countQuery(ctx, tx, q, childIDs)
		if err != nil {
			return 0, err
		}
		total += n
	}
	return total, nil
}

func exportSharedStateTx(ctx context.Context, tx pgx.Tx, childIDSet, childLoginSet map[string]bool) ([]map[string]any, error) {
	if len(childIDSet) == 0 && len(childLoginSet) == 0 {
		return []map[string]any{}, nil
	}
	rows, err := tx.Query(ctx, `
		SELECT scope, key, payload
		FROM shared_state
		WHERE scope IN ('crew', 'showcase', 'school_portal')
		ORDER BY scope, key
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	matches := make([]map[string]any, 0)
	for rows.Next() {
		var scope, key string
		var raw []byte
		if err := rows.Scan(&scope, &key, &raw); err != nil {
			return nil, err
		}
		switch scope {
		case "crew":
			if strings.HasPrefix(key, "member:") {
				sid := strings.TrimPrefix(key, "member:")
				if childIDSet[sid] {
					var p any
					_ = json.Unmarshal(raw, &p)
					matches = append(matches, map[string]any{"scope": scope, "key": key, "payload": p})
				}
			} else if strings.HasPrefix(key, "code:") {
				var doc struct {
					Code    string           `json:"code"`
					Name    string           `json:"name"`
					Members []map[string]any `json:"members"`
				}
				if json.Unmarshal(raw, &doc) == nil {
					matched := make([]map[string]any, 0)
					for _, m := range doc.Members {
						if sid, _ := m["studentId"].(string); childIDSet[sid] {
							matched = append(matched, m)
						}
					}
					if len(matched) > 0 {
						matches = append(matches, map[string]any{"scope": scope, "key": key, "crewCode": doc.Code, "crewName": doc.Name, "members": matched})
					}
				}
			}
		case "showcase":
			var entries []map[string]any
			if json.Unmarshal(raw, &entries) == nil {
				matched := make([]map[string]any, 0)
				for _, e := range entries {
					if sid, _ := e["studentId"].(string); childIDSet[sid] {
						matched = append(matched, e)
					}
				}
				if len(matched) > 0 {
					matches = append(matches, map[string]any{"scope": scope, "key": key, "entries": matched})
				}
			}
		case "school_portal":
			var doc map[string]any
			if json.Unmarshal(raw, &doc) == nil {
				if classes, ok := doc["classes"].(map[string]any); ok {
					matched := make([]map[string]any, 0)
					for classID, cVal := range classes {
						cMap, ok := cVal.(map[string]any)
						if !ok {
							continue
						}
						students, ok := cMap["students"].([]any)
						if !ok {
							continue
						}
						for _, sVal := range students {
							sMap, ok := sVal.(map[string]any)
							if !ok {
								continue
							}
							sid, _ := sMap["studentId"].(string)
							uname, _ := sMap["username"].(string)
							if childIDSet[sid] || (sid == "" && childLoginSet[strings.ToLower(uname)]) {
								student := map[string]any{}
								for _, field := range []string{"studentId", "username", "displayName", "maskedName", "grade", "alumni", "starPoints", "masteryPct"} {
									if value, ok := sMap[field]; ok {
										student[field] = value
									}
								}
								matched = append(matched, map[string]any{"classId": classID, "student": student})
							}
						}
					}
					if len(matched) > 0 {
						matches = append(matches, map[string]any{"scope": scope, "key": key, "students": matched})
					}
				}
			}
		}
	}
	return matches, rows.Err()
}

func scrubSharedStateTx(ctx context.Context, tx pgx.Tx, childIDSet, childLoginSet map[string]bool) (deleted int64, scrubbed int64, err error) {
	if len(childIDSet) == 0 && len(childLoginSet) == 0 {
		return 0, 0, nil
	}
	type sharedRow struct {
		scope string
		key   string
		raw   []byte
	}
	rows, err := tx.Query(ctx, `
		SELECT scope, key, payload
		FROM shared_state
		WHERE scope IN ('crew', 'showcase', 'school_portal')
		ORDER BY scope, key
		FOR UPDATE
	`)
	if err != nil {
		return 0, 0, err
	}
	var items []sharedRow
	for rows.Next() {
		var it sharedRow
		if err := rows.Scan(&it.scope, &it.key, &it.raw); err != nil {
			rows.Close()
			return 0, 0, err
		}
		items = append(items, it)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return 0, 0, err
	}

	for _, it := range items {
		switch it.scope {
		case "crew":
			if strings.HasPrefix(it.key, "member:") {
				sid := strings.TrimPrefix(it.key, "member:")
				if childIDSet[sid] {
					tag, err := tx.Exec(ctx, `DELETE FROM shared_state WHERE scope = $1 AND key = $2`, it.scope, it.key)
					if err != nil {
						return deleted, scrubbed, err
					}
					deleted += tag.RowsAffected()
				}
			} else if strings.HasPrefix(it.key, "code:") {
				var doc map[string]any
				if json.Unmarshal(it.raw, &doc) != nil {
					continue
				}
				rawMembers, ok := doc["members"].([]any)
				if !ok {
					continue
				}
				kept := make([]any, 0, len(rawMembers))
				removed := int64(0)
				for _, m := range rawMembers {
					mm, ok := m.(map[string]any)
					if !ok {
						kept = append(kept, m)
						continue
					}
					sid, _ := mm["studentId"].(string)
					if childIDSet[sid] {
						removed++
						continue
					}
					kept = append(kept, m)
				}
				if removed > 0 {
					if len(kept) == 0 {
						tag, err := tx.Exec(ctx, `DELETE FROM shared_state WHERE scope = $1 AND key = $2`, it.scope, it.key)
						if err != nil {
							return deleted, scrubbed, err
						}
						deleted += tag.RowsAffected()
					} else {
						doc["members"] = kept
						updated, err := json.Marshal(doc)
						if err != nil {
							return deleted, scrubbed, err
						}
						if _, err := tx.Exec(ctx, `UPDATE shared_state SET payload = $3::jsonb, updated_at = NOW() WHERE scope = $1 AND key = $2`, it.scope, it.key, updated); err != nil {
							return deleted, scrubbed, err
						}
					}
					scrubbed += removed
				}
			}
		case "showcase":
			var entries []map[string]any
			if json.Unmarshal(it.raw, &entries) != nil {
				continue
			}
			kept := make([]map[string]any, 0, len(entries))
			removed := int64(0)
			for _, e := range entries {
				sid, _ := e["studentId"].(string)
				if childIDSet[sid] {
					removed++
					continue
				}
				kept = append(kept, e)
			}
			if removed > 0 {
				updated, err := json.Marshal(kept)
				if err != nil {
					return deleted, scrubbed, err
				}
				if _, err := tx.Exec(ctx, `UPDATE shared_state SET payload = $3::jsonb, updated_at = NOW() WHERE scope = $1 AND key = $2`, it.scope, it.key, updated); err != nil {
					return deleted, scrubbed, err
				}
				scrubbed += removed
			}
		case "school_portal":
			var doc map[string]any
			if json.Unmarshal(it.raw, &doc) != nil {
				continue
			}
			classes, ok := doc["classes"].(map[string]any)
			if !ok {
				continue
			}
			removed := int64(0)
			for classID, cVal := range classes {
				cMap, ok := cVal.(map[string]any)
				if !ok {
					continue
				}
				students, ok := cMap["students"].([]any)
				if !ok {
					continue
				}
				kept := make([]any, 0, len(students))
				for _, sVal := range students {
					sMap, ok := sVal.(map[string]any)
					if !ok {
						kept = append(kept, sVal)
						continue
					}
					sid, _ := sMap["studentId"].(string)
					uname, _ := sMap["username"].(string)
					if childIDSet[sid] || (sid == "" && childLoginSet[strings.ToLower(uname)]) {
						removed++
						continue
					}
					kept = append(kept, sVal)
				}
				cMap["students"] = kept
				classes[classID] = cMap
			}
			if removed > 0 {
				doc["classes"] = classes
				updated, err := json.Marshal(doc)
				if err != nil {
					return deleted, scrubbed, err
				}
				if _, err := tx.Exec(ctx, `UPDATE shared_state SET payload = $3::jsonb, updated_at = NOW() WHERE scope = $1 AND key = $2`, it.scope, it.key, updated); err != nil {
					return deleted, scrubbed, err
				}
				scrubbed += removed
			}
		}
	}
	return deleted, scrubbed, nil
}

// Verify independently of the document parsers. Unknown shared formats with
// an exact subject ID must also prevent a successful erasure receipt.
func countSharedStateRemainingTx(ctx context.Context, tx pgx.Tx, childIDSet, childLoginSet map[string]bool) (int64, error) {
	if len(childIDSet) == 0 && len(childLoginSet) == 0 {
		return 0, nil
	}
	ids := make([]string, 0, len(childIDSet))
	for id := range childIDSet {
		ids = append(ids, id)
	}
	remaining, err := countQuery(ctx, tx, `SELECT count(*) FROM shared_state WHERE EXISTS (
 SELECT 1 FROM unnest($1::text[]) id WHERE strpos(key,id)>0 OR strpos(payload::text,id)>0)`, ids)
	if err != nil || remaining > 0 {
		return remaining, err
	}
	matches, err := exportSharedStateTx(ctx, tx, childIDSet, childLoginSet)
	return int64(len(matches)), err
}
