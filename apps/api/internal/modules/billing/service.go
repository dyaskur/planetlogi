package billing

import (
	"bytes"
	"context"
	"crypto/subtle"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"strings"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/redis/go-redis/v9"

	"github.com/AICSbench/planetlogi/apps/api/internal/modules/auth"
)

type subState struct {
	planCode           string
	status             string
	provider           string
	autoRenew          bool
	cancelAtPeriodEnd  bool
	currentPeriodStart time.Time
	currentPeriodEnd   time.Time
	graceUntil         *time.Time
	cancelledAt        *time.Time
	lastEventAt        *time.Time
	invoices           []InvoiceReceipt
}

type checkoutRecord struct {
	checkoutID    string
	accountID     string
	planCode      string
	provider      string
	paymentMethod string
	currency      string
	amountMinor   int64
	amountDisplay string
	status        string
	sandboxURL    string
	externalRef   string
	paidAt        *time.Time
	expiresAt     time.Time
	createdAt     time.Time
}

type processedWebhookRecord struct {
	provider      string
	eventID       string
	eventType     string
	checkoutID    string
	accountID     string
	payloadSHA256 string
	outcome       string
	receivedAt    time.Time
}

type Service struct {
	mu              sync.Mutex
	pool            *pgxpool.Pool
	rdb             *redis.Client
	authSvc         *auth.Service
	billingEnabled  bool
	webhookSecrets  map[string]string
	subs            map[string]*subState
	checkouts       map[string]*checkoutRecord
	processedEvents map[string]processedWebhookRecord // key: provider+":"+eventId
	nowClock        func() time.Time
	asyncWG         sync.WaitGroup
}

func NewService(billingEnabled bool) *Service {
	return NewServiceWithPG(nil, nil, billingEnabled)
}

func NewServiceWithPG(pool *pgxpool.Pool, rdb *redis.Client, billingEnabled bool) *Service {
	secrets := loadWebhookSecretsFromEnv()
	return &Service{
		pool:            pool,
		rdb:             rdb,
		billingEnabled:  billingEnabled,
		webhookSecrets:  secrets,
		subs:            make(map[string]*subState),
		checkouts:       make(map[string]*checkoutRecord),
		processedEvents: make(map[string]processedWebhookRecord),
		nowClock:        time.Now,
	}
}

func loadWebhookSecretsFromEnv() map[string]string {
	out := make(map[string]string)
	for prov, envKey := range map[string]string{
		ProviderMidtrans: "BILLING_WEBHOOK_SECRET_MIDTRANS",
		ProviderXendit:   "BILLING_WEBHOOK_SECRET_XENDIT",
		ProviderStripe:   "BILLING_WEBHOOK_SECRET_STRIPE",
	} {
		if v := strings.TrimSpace(os.Getenv(envKey)); v != "" {
			out[prov] = v
		}
	}
	return out
}

func (s *Service) IsBillingEnabled() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.billingEnabled
}

func (s *Service) SetBillingEnabledForTest(enabled bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.billingEnabled = enabled
}

func (s *Service) SetClockForTest(fn func() time.Time) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if fn == nil {
		s.nowClock = time.Now
		return
	}
	s.nowClock = fn
}

func (s *Service) SetWebhookSecrets(secrets map[string]string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	cp := make(map[string]string, len(secrets))
	for k, v := range secrets {
		if norm, err := normalizeProvider(k); err == nil && strings.TrimSpace(v) != "" {
			cp[norm] = strings.TrimSpace(v)
		}
	}
	s.webhookSecrets = cp
}

func (s *Service) SetAuthService(authSvc *auth.Service) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.authSvc = authSvc
}

func (s *Service) now() time.Time {
	s.mu.Lock()
	fn := s.nowClock
	s.mu.Unlock()
	return fn().UTC()
}

func (s *Service) webhookSecret(provider string) string {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.webhookSecrets[provider]
}

func (s *Service) ListPlans(locale string) []PlanTier {
	return defaultPlans(locale)
}

func (s *Service) normalizeExpiredState(now time.Time, st *subState) bool {
	if st == nil {
		return false
	}
	switch st.status {
	case StatusActive, StatusCancelled:
		if !now.Before(st.currentPeriodEnd) {
			st.status = StatusExpired
			st.planCode = PlanFreeExplorer
			st.autoRenew = false
			st.cancelAtPeriodEnd = false
			st.graceUntil = nil
			return true
		}
	case StatusGracePeriod:
		if st.graceUntil == nil || !now.Before(*st.graceUntil) {
			st.status = StatusExpired
			st.planCode = PlanFreeExplorer
			st.autoRenew = false
			st.cancelAtPeriodEnd = false
			st.graceUntil = nil
			return true
		}
	}
	return false
}

func paidPeriodActive(now time.Time, st *subState) bool {
	if st == nil || st.planCode == "" || st.planCode == PlanFreeExplorer {
		return false
	}
	switch st.status {
	case StatusActive, StatusCancelled:
		return now.Before(st.currentPeriodEnd)
	case StatusGracePeriod:
		return st.graceUntil != nil && now.Before(*st.graceUntil)
	default:
		return false
	}
}

func validateCheckoutPlanChange(now time.Time, planCode, provider string, st *subState) error {
	if paidPeriodActive(now, st) && (planCode != st.planCode || (st.provider != "" && provider != st.provider)) {
		return ErrPlanChangeUnsupported
	}
	return nil
}

func computeEntitlements(billingEnabled bool, now time.Time, st *subState) Entitlements {
	planCode := PlanFreeExplorer
	if st != nil && st.planCode != "" {
		planCode = st.planCode
	}
	// Feature-First Policy: when BILLING_ENABLED=false, all features remain 100% unlocked.
	if !billingEnabled {
		return Entitlements{
			BillingEnabled:      false,
			PlanCode:            planCode,
			AllFeaturesUnlocked: true,
			FullStories:         true,
			FullHotsAndQuiz:     true,
			BrainGalaxyHours:    "08:00-20:00",
		}
	}
	isPaid := false
	if st != nil && st.planCode != PlanFreeExplorer {
		switch st.status {
		case StatusActive, StatusCancelled:
			isPaid = now.Before(st.currentPeriodEnd)
		case StatusGracePeriod:
			isPaid = st.graceUntil != nil && now.Before(*st.graceUntil)
		}
	}
	hours := "08:00-18:00"
	if isPaid && planCode != PlanSchoolB2B {
		hours = "08:00-20:00"
	}
	return Entitlements{
		BillingEnabled:      true,
		PlanCode:            planCode,
		AllFeaturesUnlocked: isPaid,
		FullStories:         isPaid,
		FullHotsAndQuiz:     isPaid,
		BrainGalaxyHours:    hours,
	}
}

func (s *Service) buildView(accountID, locale string, billingEnabled bool, now time.Time, st *subState) SubscriptionView {
	if st == nil {
		st = &subState{
			planCode:         PlanFreeExplorer,
			status:           StatusFree,
			currentPeriodEnd: now.AddDate(0, 1, 0),
			invoices:         []InvoiceReceipt{},
		}
	}
	invoices := st.invoices
	if invoices == nil {
		invoices = []InvoiceReceipt{}
	} else {
		cp := make([]InvoiceReceipt, len(invoices))
		copy(cp, invoices)
		invoices = cp
	}
	var graceCopy *time.Time
	if st.graceUntil != nil {
		g := st.graceUntil.UTC()
		graceCopy = &g
	}
	return SubscriptionView{
		AccountID:         accountID,
		BillingEnabled:    billingEnabled,
		PlanCode:          st.planCode,
		PlanName:          planNameForLocale(st.planCode, locale),
		Status:            st.status,
		AutoRenew:         st.autoRenew,
		CancelAtPeriodEnd: st.cancelAtPeriodEnd,
		CurrentPeriodEnd:  st.currentPeriodEnd.UTC(),
		GraceUntil:        graceCopy,
		Entitlements:      computeEntitlements(billingEnabled, now, st),
		Invoices:          invoices,
	}
}

func (s *Service) getOrInitLocked(accountID string, now time.Time) *subState {
	st, ok := s.subs[accountID]
	if !ok {
		st = &subState{
			planCode:           PlanFreeExplorer,
			status:             StatusFree,
			autoRenew:          false,
			currentPeriodStart: now,
			currentPeriodEnd:   now.AddDate(0, 1, 0),
			invoices:           []InvoiceReceipt{},
		}
		s.subs[accountID] = st
	}
	return st
}

func (s *Service) GetSubscription(accountID, locale string) SubscriptionView {
	view, err := s.GetSubscriptionCtx(context.Background(), accountID, locale)
	if err != nil {
		now := s.now()
		return s.buildView(accountID, locale, s.IsBillingEnabled(), now, nil)
	}
	return view
}

func (s *Service) GetSubscriptionCtx(ctx context.Context, accountID, locale string) (SubscriptionView, error) {
	now := s.now()
	billingEnabled := s.IsBillingEnabled()
	if s.pool == nil {
		s.mu.Lock()
		defer s.mu.Unlock()
		st := s.getOrInitLocked(accountID, now)
		s.normalizeExpiredState(now, st)
		return s.buildView(accountID, locale, billingEnabled, now, st), nil
	}

	var view SubscriptionView
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		var err error
		view, err = s.loadViewTx(ctx, tx, accountID, locale, billingEnabled, now, true)
		return err
	})
	return view, err
}

func (s *Service) loadViewTx(ctx context.Context, tx pgx.Tx, accountID, locale string, billingEnabled bool, now time.Time, persistExpiry bool) (SubscriptionView, error) {
	var st subState
	err := tx.QueryRow(ctx, `
		SELECT plan_code, status, provider, auto_renew, cancel_at_period_end,
		       current_period_start, current_period_end, grace_until, cancelled_at, last_event_at
		FROM billing_subscriptions
		WHERE account_id = $1
		FOR UPDATE
	`, accountID).Scan(
		&st.planCode,
		&st.status,
		&st.provider,
		&st.autoRenew,
		&st.cancelAtPeriodEnd,
		&st.currentPeriodStart,
		&st.currentPeriodEnd,
		&st.graceUntil,
		&st.cancelledAt,
		&st.lastEventAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		invoices, invErr := loadInvoicesTx(ctx, tx, accountID)
		if invErr != nil {
			return SubscriptionView{}, invErr
		}
		free := &subState{
			planCode:         PlanFreeExplorer,
			status:           StatusFree,
			currentPeriodEnd: now.AddDate(0, 1, 0),
			invoices:         invoices,
		}
		return s.buildView(accountID, locale, billingEnabled, now, free), nil
	}
	if err != nil {
		return SubscriptionView{}, err
	}

	if s.normalizeExpiredState(now, &st) && persistExpiry {
		if _, err := tx.Exec(ctx, `
			UPDATE billing_subscriptions
			SET plan_code = $2, status = $3, auto_renew = FALSE,
			    cancel_at_period_end = FALSE, grace_until = NULL, updated_at = $4
			WHERE account_id = $1
		`, accountID, st.planCode, st.status, now); err != nil {
			return SubscriptionView{}, err
		}
	}

	invoices, err := loadInvoicesTx(ctx, tx, accountID)
	if err != nil {
		return SubscriptionView{}, err
	}
	st.invoices = invoices
	return s.buildView(accountID, locale, billingEnabled, now, &st), nil
}

func loadInvoicesTx(ctx context.Context, tx pgx.Tx, accountID string) ([]InvoiceReceipt, error) {
	rows, err := tx.Query(ctx, `
		SELECT id, plan_code, provider, payment_method, currency, amount_display, status, issued_at
		FROM billing_invoices
		WHERE account_id = $1
		ORDER BY issued_at DESC, id DESC
	`, accountID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	invoices := make([]InvoiceReceipt, 0)
	for rows.Next() {
		var inv InvoiceReceipt
		if err := rows.Scan(&inv.ID, &inv.PlanCode, &inv.Provider, &inv.PaymentMethod, &inv.Currency, &inv.Amount, &inv.Status, &inv.IssuedAt); err != nil {
			return nil, err
		}
		inv.IssuedAt = inv.IssuedAt.UTC()
		invoices = append(invoices, inv)
	}
	return invoices, rows.Err()
}

func (s *Service) CreateCheckout(accountID, role, planCode, currency, paymentMethod string) (CheckoutSession, error) {
	return s.CreateCheckoutWithProviderCtx(context.Background(), accountID, role, planCode, currency, "", paymentMethod)
}

func (s *Service) CreateCheckoutCtx(ctx context.Context, accountID, role, planCode, currency, paymentMethod string) (CheckoutSession, error) {
	return s.CreateCheckoutWithProviderCtx(ctx, accountID, role, planCode, currency, "", paymentMethod)
}

func (s *Service) CreateCheckoutWithProviderCtx(ctx context.Context, accountID, role, planCode, currency, providerHint, paymentMethod string) (CheckoutSession, error) {
	roleUpper := strings.ToUpper(strings.TrimSpace(role))
	if roleUpper == "STUDENT" {
		return CheckoutSession{}, ErrParentGateRequired
	}
	if roleUpper != "PARENT" && !(roleUpper == "SCHOOL_ADMIN" && planCode == PlanSchoolB2B) {
		return CheckoutSession{}, ErrParentGateRequired
	}
	if strings.TrimSpace(accountID) == "" {
		return CheckoutSession{}, ErrAccountNotFound
	}

	amountMinor, amountDisplay, err := planPriceMinor(planCode, currency)
	if err != nil {
		return CheckoutSession{}, err
	}
	cur, _ := normalizeCurrency(currency)
	provider, pm, err := resolveProviderAndMethod(planCode, cur, providerHint, paymentMethod)
	if err != nil {
		return CheckoutSession{}, err
	}
	cid, err := randomPrefixedID("chk-", 12)
	if err != nil {
		return CheckoutSession{}, err
	}
	now := s.now()
	expiresAt := now.Add(CheckoutTTL)
	sandboxURL := fmt.Sprintf("https://sandbox.planetlogi.invalid/pay/%s?provider=%s", cid, strings.ToLower(provider))

	rec := &checkoutRecord{
		checkoutID:    cid,
		accountID:     accountID,
		planCode:      planCode,
		provider:      provider,
		paymentMethod: pm,
		currency:      cur,
		amountMinor:   amountMinor,
		amountDisplay: amountDisplay,
		status:        CheckoutPending,
		sandboxURL:    sandboxURL,
		expiresAt:     expiresAt,
		createdAt:     now,
	}

	if s.pool != nil {
		err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
			var lockedAccount int
			if err := tx.QueryRow(ctx, `
				SELECT 1 FROM user_accounts WHERE id = $1::uuid FOR UPDATE
			`, accountID).Scan(&lockedAccount); err != nil {
				if errors.Is(err, pgx.ErrNoRows) {
					return ErrAccountNotFound
				}
				return err
			}
			if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, accountID); err != nil {
				return err
			}
			var st subState
			err := tx.QueryRow(ctx, `
				SELECT plan_code, status, provider, auto_renew, cancel_at_period_end,
				       current_period_start, current_period_end, grace_until, cancelled_at, last_event_at
				FROM billing_subscriptions
				WHERE account_id = $1
				FOR UPDATE
			`, accountID).Scan(
				&st.planCode, &st.status, &st.provider, &st.autoRenew, &st.cancelAtPeriodEnd,
				&st.currentPeriodStart, &st.currentPeriodEnd, &st.graceUntil, &st.cancelledAt, &st.lastEventAt,
			)
			if err != nil && !errors.Is(err, pgx.ErrNoRows) {
				return err
			}
			if err == nil {
				s.normalizeExpiredState(now, &st)
				if err := validateCheckoutPlanChange(now, planCode, provider, &st); err != nil {
					return err
				}
			}
			_, err = tx.Exec(ctx, `
				INSERT INTO billing_checkout_transactions (
					checkout_id, account_id, plan_code, provider, payment_method,
					currency, amount_minor, amount_display, status, sandbox_url,
					expires_at, created_at, updated_at
				) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$12)
			`, rec.checkoutID, rec.accountID, rec.planCode, rec.provider, rec.paymentMethod,
				rec.currency, rec.amountMinor, rec.amountDisplay, rec.status, rec.sandboxURL,
				rec.expiresAt, rec.createdAt)
			return err
		})
		if err != nil {
			return CheckoutSession{}, err
		}
	} else {
		s.mu.Lock()
		defer s.mu.Unlock()
		if st := s.subs[accountID]; st != nil {
			stCopy := *st
			s.normalizeExpiredState(now, &stCopy)
			if err := validateCheckoutPlanChange(now, planCode, provider, &stCopy); err != nil {
				return CheckoutSession{}, err
			}
		}
		s.checkouts[cid] = rec
	}

	return CheckoutSession{
		CheckoutID:    rec.checkoutID,
		Provider:      rec.provider,
		PaymentMethod: rec.paymentMethod,
		Currency:      rec.currency,
		AmountMinor:   rec.amountMinor,
		AmountDisplay: rec.amountDisplay,
		SandboxURL:    rec.sandboxURL,
		Status:        rec.status,
		ExpiresAt:     rec.expiresAt,
	}, nil
}

func isAllowedWebhookEventType(eventType string) bool {
	switch eventType {
	case EventPaymentSucceeded, EventPaymentFailed,
		EventRenewalSucceeded, EventRenewalFailed,
		EventSubscriptionCancelled, EventSubscriptionExpired:
		return true
	default:
		return false
	}
}

// VerifyAndHandleWebhook verifies constant-time HMAC signatures and timestamps,
// enforces replay/tampering protection, matches authenticated events strictly
// against server-created checkout transactions or subscriptions, and applies
// state transitions atomically in PostgreSQL (or memory when pool == nil).
func (s *Service) VerifyAndHandleWebhook(ctx context.Context, in VerifiedWebhookInput) (SubscriptionView, bool, error) {
	provider, err := normalizeProvider(in.Provider)
	if err != nil {
		return SubscriptionView{}, false, err
	}
	now := s.now()
	sigHeader := in.SignatureHeader
	if provider == ProviderStripe && strings.TrimSpace(in.StripeSignature) != "" {
		sigHeader = in.StripeSignature
	}
	if err := VerifyWebhookSignature(provider, s.webhookSecret(provider), now, in.TimestampHeader, sigHeader, in.RawBody); err != nil {
		return SubscriptionView{}, false, err
	}

	var evt WebhookEvent
	dec := json.NewDecoder(bytes.NewReader(in.RawBody))
	dec.DisallowUnknownFields()
	if err := dec.Decode(&evt); err != nil {
		return SubscriptionView{}, false, ErrInvalidWebhook
	}
	evt.EventID = strings.TrimSpace(evt.EventID)
	evt.CheckoutID = strings.TrimSpace(evt.CheckoutID)
	evt.AccountID = strings.TrimSpace(evt.AccountID)
	evt.PlanCode = strings.TrimSpace(evt.PlanCode)
	evt.Currency = strings.ToUpper(strings.TrimSpace(evt.Currency))
	evt.PaymentMethod = strings.ToUpper(strings.TrimSpace(evt.PaymentMethod))
	evt.EventType = strings.ToUpper(strings.TrimSpace(evt.EventType))
	evt.ExternalRef = strings.TrimSpace(evt.ExternalRef)

	if evt.EventID == "" || evt.AccountID == "" || evt.EventType == "" {
		return SubscriptionView{}, false, ErrInvalidWebhook
	}
	if !isAllowedWebhookEventType(evt.EventType) {
		return SubscriptionView{}, false, ErrUnknownWebhookEvent
	}
	if !json.Valid(in.RawBody) {
		return SubscriptionView{}, false, ErrInvalidWebhook
	}
	if (evt.EventType == EventRenewalSucceeded || evt.EventType == EventRenewalFailed) && evt.CheckoutID == "" {
		return SubscriptionView{}, false, ErrUnknownCheckout
	}
	digest := PayloadSHA256(in.RawBody)

	if s.pool == nil {
		return s.handleWebhookMemory(provider, evt, digest, now)
	}
	return s.handleWebhookPG(ctx, provider, evt, digest, now)
}

func (s *Service) handleWebhookPG(ctx context.Context, provider string, evt WebhookEvent, digest string, now time.Time) (SubscriptionView, bool, error) {
	billingEnabled := s.IsBillingEnabled()
	var view SubscriptionView
	var wasDup bool

	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `
			INSERT INTO billing_webhook_events (
				provider, event_id, event_type, checkout_id, account_id,
				payload_sha256, signature_verified, outcome, received_at
			) VALUES ($1,$2,$3,$4,$5,$6,TRUE,'PENDING',$7)
			ON CONFLICT (provider, event_id) DO NOTHING
		`, provider, evt.EventID, evt.EventType, nullableText(evt.CheckoutID), evt.AccountID, digest, now)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			var existingDigest, existingAccount string
			if err := tx.QueryRow(ctx, `
				SELECT payload_sha256, account_id
				FROM billing_webhook_events
				WHERE provider = $1 AND event_id = $2
			`, provider, evt.EventID).Scan(&existingDigest, &existingAccount); err != nil {
				return err
			}
			accountMatches := existingAccount == evt.AccountID || strings.HasPrefix(existingAccount, "ERASED:")
			if subtle.ConstantTimeCompare([]byte(existingDigest), []byte(digest)) != 1 || !accountMatches {
				return ErrWebhookReplayConflict
			}
			wasDup = true
			view, err = s.loadViewTx(ctx, tx, evt.AccountID, "en", billingEnabled, now, true)
			return err
		}

		outcome, err := s.applyWebhookEventTx(ctx, tx, provider, evt, now)
		if err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `
			UPDATE billing_webhook_events SET outcome = $3
			WHERE provider = $1 AND event_id = $2
		`, provider, evt.EventID, outcome); err != nil {
			return err
		}
		view, err = s.loadViewTx(ctx, tx, evt.AccountID, "en", billingEnabled, now, true)
		return err
	})
	return view, wasDup, err
}

func (s *Service) applyWebhookEventTx(ctx context.Context, tx pgx.Tx, provider string, evt WebhookEvent, now time.Time) (string, error) {
	if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, evt.AccountID); err != nil {
		return "", err
	}
	switch evt.EventType {
	case EventPaymentSucceeded, EventPaymentFailed:
		if evt.CheckoutID == "" {
			return "", ErrUnknownCheckout
		}
		chk, err := lockCheckoutTx(ctx, tx, evt.CheckoutID)
		if err != nil {
			return "", err
		}
		if err := validateEventAgainstCheckout(provider, evt, chk, now); err != nil {
			return "", err
		}
		if evt.EventType == EventPaymentFailed {
			if _, err := tx.Exec(ctx, `
				UPDATE billing_checkout_transactions
				SET status = $2, external_ref = COALESCE(NULLIF($3,''), external_ref), updated_at = $4
				WHERE checkout_id = $1
			`, chk.checkoutID, CheckoutFailed, evt.ExternalRef, now); err != nil {
				return "", err
			}
			return "PAYMENT_FAILED", nil
		}
		existingSt, err := lockSubscriptionTx(ctx, tx, chk.accountID)
		if err != nil && !errors.Is(err, ErrSubscriptionNotFound) {
			return "", err
		}
		if existingSt != nil {
			s.normalizeExpiredState(now, existingSt)
			if paidPeriodActive(now, existingSt) {
				return "", ErrPaidPeriodActive
			}
		}
		if _, err := tx.Exec(ctx, `
			UPDATE billing_checkout_transactions
			SET status = $2, paid_at = $3, external_ref = COALESCE(NULLIF($4,''), external_ref), updated_at = $3
			WHERE checkout_id = $1
		`, chk.checkoutID, CheckoutPaid, now, evt.ExternalRef); err != nil {
			return "", err
		}
		periodEnd := nextPeriodEnd(now, chk.planCode)
		if _, err := tx.Exec(ctx, `
			INSERT INTO billing_subscriptions (
				account_id, plan_code, status, provider, auto_renew, cancel_at_period_end,
				current_period_start, current_period_end, grace_until, cancelled_at,
				last_event_at, created_at, updated_at
			) VALUES ($1,$2,$3,$4,TRUE,FALSE,$5,$6,NULL,NULL,$5,$5,$5)
			ON CONFLICT (account_id) DO UPDATE SET
				plan_code = EXCLUDED.plan_code,
				status = EXCLUDED.status,
				provider = EXCLUDED.provider,
				auto_renew = TRUE,
				cancel_at_period_end = FALSE,
				current_period_start = EXCLUDED.current_period_start,
				current_period_end = EXCLUDED.current_period_end,
				grace_until = NULL,
				cancelled_at = NULL,
				last_event_at = EXCLUDED.last_event_at,
				updated_at = EXCLUDED.updated_at
		`, chk.accountID, chk.planCode, StatusActive, chk.provider, now, periodEnd); err != nil {
			return "", err
		}
		if err := insertInvoiceTx(ctx, tx, chk.accountID, chk.checkoutID, evt.EventID, chk.planCode, chk.provider, chk.paymentMethod, chk.currency, chk.amountMinor, chk.amountDisplay, now); err != nil {
			return "", err
		}
		return "PAID", nil

	case EventRenewalSucceeded:
		var chk *checkoutRecord
		if evt.CheckoutID != "" {
			var err error
			chk, err = lockCheckoutTx(ctx, tx, evt.CheckoutID)
			if err != nil {
				return "", err
			}
			if err := validateEventAgainstCheckout(provider, evt, chk, now); err != nil {
				return "", err
			}
		}
		st, err := lockSubscriptionTx(ctx, tx, evt.AccountID)
		if err != nil {
			return "", err
		}
		if st.planCode == PlanFreeExplorer || st.provider != provider || (evt.PlanCode != "" && evt.PlanCode != st.planCode) {
			return "", ErrWebhookMismatch
		}
		if !st.autoRenew || (st.status != StatusActive && st.status != StatusGracePeriod) || (st.status == StatusActive && !now.Before(st.currentPeriodEnd)) {
			return "", ErrSubscriptionNotRenewable
		}
		if st.status == StatusGracePeriod && (st.graceUntil == nil || !now.Before(*st.graceUntil)) {
			return "", ErrSubscriptionNotRenewable
		}
		expectedAmount, amountDisplay, err := planPriceMinor(st.planCode, evt.Currency)
		if err != nil {
			return "", ErrWebhookMismatch
		}
		if evt.AmountMinor != expectedAmount {
			return "", ErrWebhookMismatch
		}
		if err := validateWebhookPaymentMethod(provider, st.planCode, evt.Currency, evt.PaymentMethod); err != nil {
			return "", err
		}
		if chk != nil {
			if _, err := tx.Exec(ctx, `
				UPDATE billing_checkout_transactions
				SET status = $2, paid_at = $3, external_ref = COALESCE(NULLIF($4,''), external_ref), updated_at = $3
				WHERE checkout_id = $1
			`, chk.checkoutID, CheckoutPaid, now, evt.ExternalRef); err != nil {
				return "", err
			}
		}
		base := st.currentPeriodEnd
		if now.After(base) {
			base = now
		}
		newEnd := nextPeriodEnd(base, st.planCode)
		if _, err := tx.Exec(ctx, `
			UPDATE billing_subscriptions
			SET status = $2, auto_renew = TRUE, cancel_at_period_end = FALSE,
			    current_period_start = $3, current_period_end = $4, grace_until = NULL,
			    cancelled_at = NULL, last_event_at = $5, updated_at = $5
			WHERE account_id = $1
		`, evt.AccountID, StatusActive, base, newEnd, now); err != nil {
			return "", err
		}
		if err := insertInvoiceTx(ctx, tx, evt.AccountID, evt.CheckoutID, evt.EventID, st.planCode, provider, evt.PaymentMethod, evt.Currency, expectedAmount, amountDisplay, now); err != nil {
			return "", err
		}
		return "RENEWED", nil

	case EventRenewalFailed:
		chk, err := lockCheckoutTx(ctx, tx, evt.CheckoutID)
		if err != nil {
			return "", err
		}
		if err := validateEventAgainstCheckout(provider, evt, chk, now); err != nil {
			return "", err
		}
		if _, err := tx.Exec(ctx, `UPDATE billing_checkout_transactions SET status=$2,updated_at=$3 WHERE checkout_id=$1`, chk.checkoutID, CheckoutFailed, now); err != nil {
			return "", err
		}
		st, err := lockSubscriptionTx(ctx, tx, evt.AccountID)
		if err != nil {
			return "", err
		}
		if st.planCode == PlanFreeExplorer || st.provider != provider || (evt.PlanCode != "" && evt.PlanCode != st.planCode) {
			return "", ErrWebhookMismatch
		}
		if !st.autoRenew || (st.status != StatusActive && st.status != StatusGracePeriod) {
			return "", ErrSubscriptionNotRenewable
		}
		if st.status == StatusGracePeriod {
			// Repeated renewal failures MUST NEVER extend an existing grace period.
			if st.graceUntil == nil || !now.Before(*st.graceUntil) {
				if _, err := tx.Exec(ctx, `
					UPDATE billing_subscriptions
					SET plan_code = $2, status = $3, auto_renew = FALSE,
					    cancel_at_period_end = FALSE, grace_until = NULL, last_event_at = $4, updated_at = $4
					WHERE account_id = $1
				`, evt.AccountID, PlanFreeExplorer, StatusExpired, now); err != nil {
					return "", err
				}
				return "EXPIRED", nil
			}
			if _, err := tx.Exec(ctx, `
				UPDATE billing_subscriptions SET last_event_at = $2, updated_at = $2 WHERE account_id = $1
			`, evt.AccountID, now); err != nil {
				return "", err
			}
			return "GRACE_PERIOD_UNCHANGED", nil
		}
		if !now.Before(st.currentPeriodEnd) {
			if _, err := tx.Exec(ctx, `
				UPDATE billing_subscriptions
				SET plan_code = $2, status = $3, auto_renew = FALSE,
				    cancel_at_period_end = FALSE, grace_until = NULL, last_event_at = $4, updated_at = $4
				WHERE account_id = $1
			`, evt.AccountID, PlanFreeExplorer, StatusExpired, now); err != nil {
				return "", err
			}
			return "EXPIRED", nil
		}
		graceUntil := st.currentPeriodEnd.Add(GracePeriodDuration)
		if _, err := tx.Exec(ctx, `
			UPDATE billing_subscriptions
			SET status = $2, grace_until = $3, last_event_at = $4, updated_at = $4
			WHERE account_id = $1
		`, evt.AccountID, StatusGracePeriod, graceUntil, now); err != nil {
			return "", err
		}
		return "GRACE_PERIOD", nil

	case EventSubscriptionCancelled:
		st, err := lockSubscriptionTx(ctx, tx, evt.AccountID)
		if err != nil {
			return "", err
		}
		if st.planCode == PlanFreeExplorer || st.provider != provider {
			return "", ErrWebhookMismatch
		}
		if evt.PlanCode != "" && evt.PlanCode != PlanFreeExplorer && evt.PlanCode != st.planCode {
			return "", ErrWebhookMismatch
		}
		if now.Before(st.currentPeriodEnd) {
			if _, err := tx.Exec(ctx, `
				UPDATE billing_subscriptions
				SET status = $2, auto_renew = FALSE, cancel_at_period_end = TRUE,
				    grace_until = NULL, cancelled_at = $3, last_event_at = $3, updated_at = $3
				WHERE account_id = $1
			`, evt.AccountID, StatusCancelled, now); err != nil {
				return "", err
			}
			return "CANCELLED_PERIOD_RETAINED", nil
		}
		if _, err := tx.Exec(ctx, `
			UPDATE billing_subscriptions
			SET plan_code = $2, status = $3, auto_renew = FALSE, cancel_at_period_end = FALSE,
			    grace_until = NULL, cancelled_at = $4, last_event_at = $4, updated_at = $4
			WHERE account_id = $1
		`, evt.AccountID, PlanFreeExplorer, StatusExpired, now); err != nil {
			return "", err
		}
		return "EXPIRED", nil

	case EventSubscriptionExpired:
		st, err := lockSubscriptionTx(ctx, tx, evt.AccountID)
		if err != nil {
			return "", err
		}
		if st.provider != provider || now.Before(st.currentPeriodEnd) || (st.graceUntil != nil && now.Before(*st.graceUntil)) {
			return "", ErrWebhookMismatch
		}
		if st.status != StatusExpired && evt.PlanCode != "" && evt.PlanCode != PlanFreeExplorer && evt.PlanCode != st.planCode {
			return "", ErrWebhookMismatch
		}
		if _, err := tx.Exec(ctx, `
			UPDATE billing_subscriptions
			SET plan_code = $2, status = $3, auto_renew = FALSE, cancel_at_period_end = FALSE,
			    grace_until = NULL, last_event_at = $4, updated_at = $4
			WHERE account_id = $1
		`, evt.AccountID, PlanFreeExplorer, StatusExpired, now); err != nil {
			return "", err
		}
		return "EXPIRED", nil

	default:
		return "", ErrUnknownWebhookEvent
	}
}

func lockCheckoutTx(ctx context.Context, tx pgx.Tx, checkoutID string) (*checkoutRecord, error) {
	var chk checkoutRecord
	var extRef *string
	err := tx.QueryRow(ctx, `
		SELECT checkout_id, account_id, plan_code, provider, payment_method,
		       currency, amount_minor, amount_display, status, sandbox_url,
		       external_ref, paid_at, expires_at, created_at
		FROM billing_checkout_transactions
		WHERE checkout_id = $1
		FOR UPDATE
	`, checkoutID).Scan(
		&chk.checkoutID, &chk.accountID, &chk.planCode, &chk.provider, &chk.paymentMethod,
		&chk.currency, &chk.amountMinor, &chk.amountDisplay, &chk.status, &chk.sandboxURL,
		&extRef, &chk.paidAt, &chk.expiresAt, &chk.createdAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrUnknownCheckout
	}
	if err != nil {
		return nil, err
	}
	if extRef != nil {
		chk.externalRef = *extRef
	}
	return &chk, nil
}

func lockSubscriptionTx(ctx context.Context, tx pgx.Tx, accountID string) (*subState, error) {
	var st subState
	err := tx.QueryRow(ctx, `
		SELECT plan_code, status, provider, auto_renew, cancel_at_period_end,
		       current_period_start, current_period_end, grace_until, cancelled_at, last_event_at
		FROM billing_subscriptions
		WHERE account_id = $1
		FOR UPDATE
	`, accountID).Scan(
		&st.planCode, &st.status, &st.provider, &st.autoRenew, &st.cancelAtPeriodEnd,
		&st.currentPeriodStart, &st.currentPeriodEnd, &st.graceUntil, &st.cancelledAt, &st.lastEventAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrSubscriptionNotFound
	}
	if err != nil {
		return nil, err
	}
	return &st, nil
}

func insertInvoiceTx(ctx context.Context, tx pgx.Tx, accountID, checkoutID, eventID, planCode, provider, paymentMethod, currency string, amountMinor int64, amountDisplay string, issuedAt time.Time) error {
	invID, err := randomPrefixedID("inv-", 10)
	if err != nil {
		return err
	}
	_, err = tx.Exec(ctx, `
		INSERT INTO billing_invoices (
			id, account_id, checkout_id, event_id, plan_code, provider,
			payment_method, currency, amount_minor, amount_display, status, issued_at
		) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'PAID',$11)
	`, invID, accountID, nullableText(checkoutID), eventID, planCode, provider, paymentMethod, currency, amountMinor, amountDisplay, issuedAt)
	return err
}

func validateEventAgainstCheckout(provider string, evt WebhookEvent, chk *checkoutRecord, now time.Time) error {
	if chk == nil {
		return ErrUnknownCheckout
	}
	if chk.status != CheckoutPending {
		return ErrCheckoutAlreadySettled
	}
	if !now.Before(chk.expiresAt) {
		return ErrCheckoutExpired
	}
	canonicalAmt, _, err := planPriceMinor(chk.planCode, chk.currency)
	if err != nil || chk.amountMinor != canonicalAmt {
		return ErrWebhookMismatch
	}
	if evt.AccountID != chk.accountID ||
		provider != chk.provider ||
		evt.PlanCode != chk.planCode ||
		evt.Currency != chk.currency ||
		evt.AmountMinor != chk.amountMinor ||
		evt.PaymentMethod != chk.paymentMethod {
		return ErrWebhookMismatch
	}
	return nil
}

func (s *Service) handleWebhookMemory(provider string, evt WebhookEvent, digest string, now time.Time) (SubscriptionView, bool, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	key := provider + ":" + evt.EventID
	if prev, ok := s.processedEvents[key]; ok {
		if subtle.ConstantTimeCompare([]byte(prev.payloadSHA256), []byte(digest)) != 1 || prev.accountID != evt.AccountID {
			return SubscriptionView{}, false, ErrWebhookReplayConflict
		}
		st := s.getOrInitLocked(evt.AccountID, now)
		s.normalizeExpiredState(now, st)
		return s.buildView(evt.AccountID, "en", s.billingEnabled, now, st), true, nil
	}

	outcome := ""
	switch evt.EventType {
	case EventPaymentSucceeded, EventPaymentFailed:
		if evt.CheckoutID == "" {
			return SubscriptionView{}, false, ErrUnknownCheckout
		}
		chk, ok := s.checkouts[evt.CheckoutID]
		if !ok {
			return SubscriptionView{}, false, ErrUnknownCheckout
		}
		if err := validateEventAgainstCheckout(provider, evt, chk, now); err != nil {
			return SubscriptionView{}, false, err
		}
		if evt.EventType == EventPaymentFailed {
			chk.status = CheckoutFailed
			chk.externalRef = evt.ExternalRef
			outcome = "PAYMENT_FAILED"
		} else {
			if existingSt := s.subs[chk.accountID]; existingSt != nil {
				s.normalizeExpiredState(now, existingSt)
				if paidPeriodActive(now, existingSt) {
					return SubscriptionView{}, false, ErrPaidPeriodActive
				}
			}
			chk.status = CheckoutPaid
			paidAt := now
			chk.paidAt = &paidAt
			chk.externalRef = evt.ExternalRef
			st := s.getOrInitLocked(chk.accountID, now)
			st.planCode = chk.planCode
			st.status = StatusActive
			st.provider = chk.provider
			st.autoRenew = true
			st.cancelAtPeriodEnd = false
			st.currentPeriodStart = now
			st.currentPeriodEnd = nextPeriodEnd(now, chk.planCode)
			st.graceUntil = nil
			st.cancelledAt = nil
			evTime := now
			st.lastEventAt = &evTime
			invID, err := randomPrefixedID("inv-", 10)
			if err != nil {
				return SubscriptionView{}, false, err
			}
			st.invoices = append([]InvoiceReceipt{{
				ID:            invID,
				PlanCode:      chk.planCode,
				Provider:      chk.provider,
				PaymentMethod: chk.paymentMethod,
				Currency:      chk.currency,
				Amount:        chk.amountDisplay,
				Status:        "PAID",
				IssuedAt:      now,
			}}, st.invoices...)
			outcome = "PAID"
		}

	case EventRenewalSucceeded:
		var chk *checkoutRecord
		if evt.CheckoutID != "" {
			var ok bool
			chk, ok = s.checkouts[evt.CheckoutID]
			if !ok {
				return SubscriptionView{}, false, ErrUnknownCheckout
			}
			if err := validateEventAgainstCheckout(provider, evt, chk, now); err != nil {
				return SubscriptionView{}, false, err
			}
		}
		st, ok := s.subs[evt.AccountID]
		if !ok {
			return SubscriptionView{}, false, ErrSubscriptionNotFound
		}
		if st.planCode == PlanFreeExplorer || st.provider != provider || (evt.PlanCode != "" && evt.PlanCode != st.planCode) {
			return SubscriptionView{}, false, ErrWebhookMismatch
		}
		if !st.autoRenew || (st.status != StatusActive && st.status != StatusGracePeriod) || (st.status == StatusActive && !now.Before(st.currentPeriodEnd)) {
			return SubscriptionView{}, false, ErrSubscriptionNotRenewable
		}
		if st.status == StatusGracePeriod && (st.graceUntil == nil || !now.Before(*st.graceUntil)) {
			return SubscriptionView{}, false, ErrSubscriptionNotRenewable
		}
		expectedAmt, amtDisplay, err := planPriceMinor(st.planCode, evt.Currency)
		if err != nil || evt.AmountMinor != expectedAmt {
			return SubscriptionView{}, false, ErrWebhookMismatch
		}
		if err := validateWebhookPaymentMethod(provider, st.planCode, evt.Currency, evt.PaymentMethod); err != nil {
			return SubscriptionView{}, false, err
		}
		if chk != nil {
			chk.status = CheckoutPaid
			paidAt := now
			chk.paidAt = &paidAt
		}
		base := st.currentPeriodEnd
		if now.After(base) {
			base = now
		}
		st.status = StatusActive
		st.autoRenew = true
		st.cancelAtPeriodEnd = false
		st.currentPeriodStart = base
		st.currentPeriodEnd = nextPeriodEnd(base, st.planCode)
		st.graceUntil = nil
		st.cancelledAt = nil
		evTime := now
		st.lastEventAt = &evTime
		invID, err := randomPrefixedID("inv-", 10)
		if err != nil {
			return SubscriptionView{}, false, err
		}
		st.invoices = append([]InvoiceReceipt{{
			ID:            invID,
			PlanCode:      st.planCode,
			Provider:      provider,
			PaymentMethod: evt.PaymentMethod,
			Currency:      evt.Currency,
			Amount:        amtDisplay,
			Status:        "PAID",
			IssuedAt:      now,
		}}, st.invoices...)
		outcome = "RENEWED"

	case EventRenewalFailed:
		chk := s.checkouts[evt.CheckoutID]
		if err := validateEventAgainstCheckout(provider, evt, chk, now); err != nil {
			return SubscriptionView{}, false, err
		}
		st, ok := s.subs[evt.AccountID]
		if !ok {
			return SubscriptionView{}, false, ErrSubscriptionNotFound
		}
		if st.planCode == PlanFreeExplorer || st.provider != provider || (evt.PlanCode != "" && evt.PlanCode != st.planCode) {
			return SubscriptionView{}, false, ErrWebhookMismatch
		}
		if !st.autoRenew || (st.status != StatusActive && st.status != StatusGracePeriod) {
			return SubscriptionView{}, false, ErrSubscriptionNotRenewable
		}
		chk.status = CheckoutFailed
		evTime := now
		st.lastEventAt = &evTime
		if st.status == StatusGracePeriod {
			if st.graceUntil == nil || !now.Before(*st.graceUntil) {
				st.status = StatusExpired
				st.planCode = PlanFreeExplorer
				st.autoRenew = false
				st.cancelAtPeriodEnd = false
				st.graceUntil = nil
				outcome = "EXPIRED"
			} else {
				outcome = "GRACE_PERIOD_UNCHANGED"
			}
		} else if !now.Before(st.currentPeriodEnd) {
			st.status = StatusExpired
			st.planCode = PlanFreeExplorer
			st.autoRenew = false
			st.cancelAtPeriodEnd = false
			st.graceUntil = nil
			outcome = "EXPIRED"
		} else {
			graceUntil := st.currentPeriodEnd.Add(GracePeriodDuration)
			st.status = StatusGracePeriod
			st.graceUntil = &graceUntil
			outcome = "GRACE_PERIOD"
		}

	case EventSubscriptionCancelled:
		st, ok := s.subs[evt.AccountID]
		if !ok {
			return SubscriptionView{}, false, ErrSubscriptionNotFound
		}
		if st.planCode == PlanFreeExplorer || st.provider != provider {
			return SubscriptionView{}, false, ErrWebhookMismatch
		}
		if evt.PlanCode != "" && evt.PlanCode != PlanFreeExplorer && evt.PlanCode != st.planCode {
			return SubscriptionView{}, false, ErrWebhookMismatch
		}
		evTime := now
		st.autoRenew = false
		st.cancelledAt = &evTime
		st.lastEventAt = &evTime
		if now.Before(st.currentPeriodEnd) {
			st.status = StatusCancelled
			st.cancelAtPeriodEnd = true
			st.graceUntil = nil
			outcome = "CANCELLED_PERIOD_RETAINED"
		} else {
			st.planCode = PlanFreeExplorer
			st.status = StatusExpired
			st.cancelAtPeriodEnd = false
			st.graceUntil = nil
			outcome = "EXPIRED"
		}

	case EventSubscriptionExpired:
		st, ok := s.subs[evt.AccountID]
		if !ok {
			return SubscriptionView{}, false, ErrSubscriptionNotFound
		}
		if st.provider != provider || now.Before(st.currentPeriodEnd) || (st.graceUntil != nil && now.Before(*st.graceUntil)) {
			return SubscriptionView{}, false, ErrWebhookMismatch
		}
		if st.status != StatusExpired && evt.PlanCode != "" && evt.PlanCode != PlanFreeExplorer && evt.PlanCode != st.planCode {
			return SubscriptionView{}, false, ErrWebhookMismatch
		}
		evTime := now
		st.planCode = PlanFreeExplorer
		st.status = StatusExpired
		st.autoRenew = false
		st.cancelAtPeriodEnd = false
		st.graceUntil = nil
		st.lastEventAt = &evTime
		outcome = "EXPIRED"

	default:
		return SubscriptionView{}, false, ErrUnknownWebhookEvent
	}

	s.processedEvents[key] = processedWebhookRecord{
		provider:      provider,
		eventID:       evt.EventID,
		eventType:     evt.EventType,
		checkoutID:    evt.CheckoutID,
		accountID:     evt.AccountID,
		payloadSHA256: digest,
		outcome:       outcome,
		receivedAt:    now,
	}
	st := s.getOrInitLocked(evt.AccountID, now)
	return s.buildView(evt.AccountID, "en", s.billingEnabled, now, st), false, nil
}

func (s *Service) SetAutoRenew(accountID, role string, renew bool) (SubscriptionView, error) {
	return s.SetAutoRenewCtx(context.Background(), accountID, role, renew)
}

func (s *Service) SetAutoRenewCtx(ctx context.Context, accountID, role string, renew bool) (SubscriptionView, error) {
	if !strings.EqualFold(strings.TrimSpace(role), "PARENT") {
		return SubscriptionView{}, ErrParentGateRequired
	}
	now := s.now()
	billingEnabled := s.IsBillingEnabled()

	if s.pool == nil {
		s.mu.Lock()
		defer s.mu.Unlock()
		st := s.getOrInitLocked(accountID, now)
		s.normalizeExpiredState(now, st)
		if !renew {
			if st.planCode != PlanFreeExplorer && now.Before(st.currentPeriodEnd) {
				st.autoRenew = false
				st.cancelAtPeriodEnd = true
				st.status = StatusCancelled
				st.graceUntil = nil
				ts := now
				st.cancelledAt = &ts
			} else {
				st.autoRenew = false
				st.cancelAtPeriodEnd = false
			}
			return s.buildView(accountID, "en", billingEnabled, now, st), nil
		}
		if st.planCode == PlanFreeExplorer || (st.status != StatusActive && st.status != StatusCancelled) || !now.Before(st.currentPeriodEnd) {
			return SubscriptionView{}, ErrSubscriptionNotRenewable
		}
		st.status = StatusActive
		st.autoRenew = true
		st.cancelAtPeriodEnd = false
		st.cancelledAt = nil
		return s.buildView(accountID, "en", billingEnabled, now, st), nil
	}

	var view SubscriptionView
	var notRenewable bool
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		st, err := lockSubscriptionTx(ctx, tx, accountID)
		if errors.Is(err, ErrSubscriptionNotFound) {
			if renew {
				notRenewable = true
				return nil
			}
			view, err = s.loadViewTx(ctx, tx, accountID, "en", billingEnabled, now, true)
			return err
		}
		if err != nil {
			return err
		}
		expiredNow := s.normalizeExpiredState(now, st)
		if expiredNow {
			if _, err := tx.Exec(ctx, `
				UPDATE billing_subscriptions
				SET plan_code = $2, status = $3, auto_renew = FALSE,
				    cancel_at_period_end = FALSE, grace_until = NULL, updated_at = $4
				WHERE account_id = $1
			`, accountID, st.planCode, st.status, now); err != nil {
				return err
			}
		}
		if !renew {
			if st.planCode != PlanFreeExplorer && now.Before(st.currentPeriodEnd) {
				if _, err := tx.Exec(ctx, `
					UPDATE billing_subscriptions
					SET status = $2, auto_renew = FALSE, cancel_at_period_end = TRUE,
					    grace_until = NULL, cancelled_at = $3, updated_at = $3
					WHERE account_id = $1
				`, accountID, StatusCancelled, now); err != nil {
					return err
				}
			} else {
				if _, err := tx.Exec(ctx, `
					UPDATE billing_subscriptions
					SET auto_renew = FALSE, cancel_at_period_end = FALSE, updated_at = $2
					WHERE account_id = $1
				`, accountID, now); err != nil {
					return err
				}
			}
		} else {
			if expiredNow || st.planCode == PlanFreeExplorer || (st.status != StatusActive && st.status != StatusCancelled) || !now.Before(st.currentPeriodEnd) {
				notRenewable = true
				return nil
			}
			if _, err := tx.Exec(ctx, `
				UPDATE billing_subscriptions
				SET status = $2, auto_renew = TRUE, cancel_at_period_end = FALSE,
				    cancelled_at = NULL, updated_at = $3
				WHERE account_id = $1
			`, accountID, StatusActive, now); err != nil {
				return err
			}
		}
		view, err = s.loadViewTx(ctx, tx, accountID, "en", billingEnabled, now, true)
		return err
	})
	if err != nil {
		return view, err
	}
	if notRenewable {
		return SubscriptionView{}, ErrSubscriptionNotRenewable
	}
	return view, nil
}

// ReconcileExpiredSubscriptions transitions expired ACTIVE/CANCELLED/GRACE_PERIOD
// subscriptions back to EXPIRED / FREE_EXPLORER durably.
func (s *Service) ReconcileExpiredSubscriptions(ctx context.Context) (int, error) {
	now := s.now()
	if s.pool == nil {
		s.mu.Lock()
		defer s.mu.Unlock()
		n := 0
		for _, st := range s.subs {
			if s.normalizeExpiredState(now, st) {
				n++
			}
		}
		return n, nil
	}
	tag, err := s.pool.Exec(ctx, `
		UPDATE billing_subscriptions
		SET plan_code = $2, status = $3, auto_renew = FALSE,
		    cancel_at_period_end = FALSE, grace_until = NULL, updated_at = $1
		WHERE (status IN ('ACTIVE', 'CANCELLED') AND current_period_end <= $1)
		   OR (status = 'GRACE_PERIOD' AND (grace_until IS NULL OR grace_until <= $1))
	`, now, PlanFreeExplorer, StatusExpired)
	if err != nil {
		return 0, err
	}
	return int(tag.RowsAffected()), nil
}

func nullableText(s string) any {
	if s == "" {
		return nil
	}
	return s
}
