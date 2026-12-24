package billing

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"net/url"
	"os"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	_ "github.com/jackc/pgx/v5/stdlib"

	dbmigrations "github.com/AICSbench/planetlogi/apps/api/db"
)

// goose/v3 stores baseFS and dialect globally, so serialize migration calls under -race.
var billingMigrateMu sync.Mutex

func dsnWithSearchPath(rawDSN, schema string) (string, error) {
	u, err := url.Parse(rawDSN)
	if err != nil {
		return "", err
	}
	q := u.Query()
	q.Set("search_path", schema)
	u.RawQuery = q.Encode()
	return u.String(), nil
}

func newIsolatedMigratedPGPool(t *testing.T, prefix string) (*pgxpool.Pool, string) {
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
	if err := adminPool.QueryRow(ctx, `SELECT $1 || '_' || replace(gen_random_uuid()::text, '-', '')`, prefix).Scan(&schema); err != nil {
		t.Fatalf("generate isolated schema name: %v", err)
	}
	quotedSchema := pgx.Identifier{schema}.Sanitize()
	if _, err := adminPool.Exec(ctx, `CREATE SCHEMA `+quotedSchema); err != nil {
		t.Fatalf("create isolated schema %s: %v", schema, err)
	}
	t.Cleanup(func() {
		dropCtx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		if _, err := adminPool.Exec(dropCtx, `DROP SCHEMA IF EXISTS `+quotedSchema+` CASCADE`); err != nil {
			t.Errorf("drop isolated schema %s: %v", schema, err)
		}
	})

	scopedDSN, err := dsnWithSearchPath(dsn, schema)
	if err != nil {
		t.Fatalf("dsnWithSearchPath: %v", err)
	}

	billingMigrateMu.Lock()
	sqlDB, err := sql.Open("pgx", scopedDSN)
	if err != nil {
		billingMigrateMu.Unlock()
		t.Fatalf("sql.Open: %v", err)
	}
	migErr := dbmigrations.Up(ctx, sqlDB)
	_ = sqlDB.Close()
	billingMigrateMu.Unlock()
	if migErr != nil {
		t.Fatalf("dbmigrations.Up in schema %s: %v", schema, migErr)
	}

	cfg, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		t.Fatalf("pgxpool.ParseConfig: %v", err)
	}
	if cfg.ConnConfig.RuntimeParams == nil {
		cfg.ConnConfig.RuntimeParams = map[string]string{}
	}
	cfg.ConnConfig.RuntimeParams["search_path"] = schema
	cfg.MaxConns = 12
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		t.Fatalf("pgxpool.NewWithConfig: %v", err)
	}
	t.Cleanup(pool.Close)
	return pool, schema
}

func seedBillingParent(t *testing.T, pool *pgxpool.Pool, label string) string {
	t.Helper()
	var id string
	if err := pool.QueryRow(context.Background(), `
		INSERT INTO user_accounts (role, email, display_name, password_hash, otp_enabled)
		VALUES ('PARENT', $1 || '-' || replace(gen_random_uuid()::text, '-', '') || '@example.invalid',
		        'Synthetic Billing Parent', 'synthetic-hash', FALSE)
		RETURNING id::text
	`, label).Scan(&id); err != nil {
		t.Fatalf("seed synthetic billing parent %s: %v", label, err)
	}
	return id
}

func TestBillingAdversarialWebhookMatchingAndReplayPG(t *testing.T) {
	pool, _ := newIsolatedMigratedPGPool(t, "billing_adv")
	ctx := context.Background()
	now := time.Date(2026, 12, 23, 10, 0, 0, 0, time.UTC)

	svc := NewServiceWithPG(pool, nil, true)
	svc.SetClockForTest(func() time.Time { return now })
	svc.SetWebhookSecrets(map[string]string{
		ProviderMidtrans: "mid-pg-secret",
		ProviderStripe:   "stripe-pg-secret",
	})
	parentAdv1 := seedBillingParent(t, pool, "parent-adv-1")
	parentAdv2 := seedBillingParent(t, pool, "parent-adv-2")
	parentAdv3 := seedBillingParent(t, pool, "parent-adv-3")

	chk, err := svc.CreateCheckoutCtx(ctx, parentAdv1, "PARENT", PlanGalaxyPremiumAnnual, "IDR", "QRIS")
	if err != nil {
		t.Fatalf("CreateCheckoutCtx: %v", err)
	}

	validEvt := WebhookEvent{
		EventID:       "evt-adv-ok",
		CheckoutID:    chk.CheckoutID,
		AccountID:     parentAdv1,
		PlanCode:      PlanGalaxyPremiumAnnual,
		Currency:      "IDR",
		AmountMinor:   790000,
		PaymentMethod: "QRIS",
		EventType:     EventPaymentSucceeded,
	}
	unknownFieldRaw := []byte(`{"eventId":"evt-unknown-field","checkoutId":"` + chk.CheckoutID + `","accountId":"` + parentAdv1 + `","planCode":"` + PlanGalaxyPremiumAnnual + `","currency":"IDR","amountMinor":790000,"paymentMethod":"QRIS","eventType":"PAYMENT_SUCCEEDED","extraField":true}`)

	cases := []struct {
		name    string
		in      VerifiedWebhookInput
		wantErr error
	}{
		{"unsupported-provider", VerifiedWebhookInput{Provider: "unknown", RawBody: []byte(`{}`)}, ErrUnsupportedProvider},
		{"missing-secret-xendit", signedInput("xendit", "any", now.Unix(), validEvt), ErrWebhookSecretNotConfigured},
		{"bad-signature", func() VerifiedWebhookInput {
			in := signedInput("midtrans", "wrong-secret", now.Unix(), validEvt)
			return in
		}(), ErrInvalidWebhookSignature},
		{"stale-timestamp", signedInput("midtrans", "mid-pg-secret", now.Add(-6*time.Minute).Unix(), validEvt), ErrWebhookTimestampExpired},
		{"future-timestamp", signedInput("midtrans", "mid-pg-secret", now.Add(2*time.Minute).Unix(), validEvt), ErrWebhookTimestampExpired},
		{"unknown-event-type", func() VerifiedWebhookInput {
			e := validEvt
			e.EventID = "evt-unknown"
			e.EventType = "MAGIC_FREE_UPGRADE"
			return signedInput("midtrans", "mid-pg-secret", now.Unix(), e)
		}(), ErrUnknownWebhookEvent},
		{"unknown-checkout", func() VerifiedWebhookInput {
			e := validEvt
			e.EventID = "evt-no-chk"
			e.CheckoutID = "chk-does-not-exist"
			return signedInput("midtrans", "mid-pg-secret", now.Unix(), e)
		}(), ErrUnknownCheckout},
		{"wrong-account", func() VerifiedWebhookInput {
			e := validEvt
			e.EventID = "evt-bad-acct"
			e.AccountID = "parent-attacker"
			return signedInput("midtrans", "mid-pg-secret", now.Unix(), e)
		}(), ErrWebhookMismatch},
		{"wrong-provider", func() VerifiedWebhookInput {
			e := validEvt
			e.EventID = "evt-bad-prov"
			return signedInput("stripe", "stripe-pg-secret", now.Unix(), e)
		}(), ErrWebhookMismatch},
		{"wrong-plan", func() VerifiedWebhookInput {
			e := validEvt
			e.EventID = "evt-bad-plan"
			e.PlanCode = PlanGalaxyPremiumMonthly
			return signedInput("midtrans", "mid-pg-secret", now.Unix(), e)
		}(), ErrWebhookMismatch},
		{"wrong-currency", func() VerifiedWebhookInput {
			e := validEvt
			e.EventID = "evt-bad-cur"
			e.Currency = "USD"
			return signedInput("midtrans", "mid-pg-secret", now.Unix(), e)
		}(), ErrWebhookMismatch},
		{"wrong-amount", func() VerifiedWebhookInput {
			e := validEvt
			e.EventID = "evt-bad-amt"
			e.AmountMinor = 99000
			return signedInput("midtrans", "mid-pg-secret", now.Unix(), e)
		}(), ErrWebhookMismatch},
		{"wrong-payment-method", func() VerifiedWebhookInput {
			e := validEvt
			e.EventID = "evt-bad-pm"
			e.PaymentMethod = "VIRTUAL_ACCOUNT"
			return signedInput("midtrans", "mid-pg-secret", now.Unix(), e)
		}(), ErrWebhookMismatch},
		{"unknown-field", VerifiedWebhookInput{
			Provider:        "midtrans",
			TimestampHeader: fmt.Sprintf("%d", now.Unix()),
			SignatureHeader: "sha256=" + SignWebhookPayload("mid-pg-secret", now.Unix(), unknownFieldRaw),
			RawBody:         unknownFieldRaw,
		}, ErrInvalidWebhook},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if _, _, err := svc.VerifyAndHandleWebhook(ctx, tc.in); !errors.Is(err, tc.wantErr) {
				t.Fatalf("%s: got err=%v, want %v", tc.name, err, tc.wantErr)
			}
		})
	}

	// Verify failed validations rolled back completely (0 webhook events, 0 invoices, subscription still FREE).
	var whCount, invCount int
	if err := pool.QueryRow(ctx, `SELECT COUNT(*) FROM billing_webhook_events`).Scan(&whCount); err != nil {
		t.Fatal(err)
	}
	if err := pool.QueryRow(ctx, `SELECT COUNT(*) FROM billing_invoices`).Scan(&invCount); err != nil {
		t.Fatal(err)
	}
	if whCount != 0 || invCount != 0 {
		t.Fatalf("expected rollback of rejected webhooks, got webhook_events=%d invoices=%d", whCount, invCount)
	}

	// Valid webhook succeeds once, exact replay is idempotent, tampered replay fails.
	sub, dup, err := svc.VerifyAndHandleWebhook(ctx, signedInput("midtrans", "mid-pg-secret", now.Unix(), validEvt))
	if err != nil || dup || sub.Status != StatusActive || len(sub.Invoices) != 1 {
		t.Fatalf("valid webhook failed: err=%v dup=%v sub=%+v", err, dup, sub)
	}
	_, dup2, err := svc.VerifyAndHandleWebhook(ctx, signedInput("midtrans", "mid-pg-secret", now.Unix(), validEvt))
	if err != nil || !dup2 {
		t.Fatalf("expected idempotent replay, err=%v dup=%v", err, dup2)
	}
	tampered := validEvt
	tampered.AmountMinor = 100
	if _, _, err := svc.VerifyAndHandleWebhook(ctx, signedInput("midtrans", "mid-pg-secret", now.Unix(), tampered)); !errors.Is(err, ErrWebhookReplayConflict) {
		t.Fatalf("expected ErrWebhookReplayConflict, got %v", err)
	}
	// Restart durability: a fresh service instance still de-duplicates the persisted event.
	restarted := NewServiceWithPG(pool, nil, true)
	restarted.SetClockForTest(func() time.Time { return now })
	restarted.SetWebhookSecrets(map[string]string{ProviderMidtrans: "mid-pg-secret"})
	replayedSub, restartedDup, err := restarted.VerifyAndHandleWebhook(ctx, signedInput("midtrans", "mid-pg-secret", now.Unix(), validEvt))
	if err != nil || !restartedDup || len(replayedSub.Invoices) != 1 {
		t.Fatalf("expected restart-durable idempotent replay, err=%v dup=%v sub=%+v", err, restartedDup, replayedSub)
	}
	// Distinct eventId against an already settled checkout must fail cleanly.
	secondEvt := validEvt
	secondEvt.EventID = "evt-adv-second-on-settled"
	if _, _, err := svc.VerifyAndHandleWebhook(ctx, signedInput("midtrans", "mid-pg-secret", now.Unix(), secondEvt)); !errors.Is(err, ErrCheckoutAlreadySettled) {
		t.Fatalf("expected ErrCheckoutAlreadySettled, got %v", err)
	}

	// Expired checkout rejected cleanly.
	expChk, err := svc.CreateCheckoutCtx(ctx, parentAdv2, "PARENT", PlanGalaxyPremiumMonthly, "USD", "STRIPE_CARD")
	if err != nil {
		t.Fatal(err)
	}
	now = now.Add(CheckoutTTL + time.Minute)
	svc.SetClockForTest(func() time.Time { return now })
	expEvt := WebhookEvent{
		EventID:       "evt-adv-expired-chk",
		CheckoutID:    expChk.CheckoutID,
		AccountID:     parentAdv2,
		PlanCode:      PlanGalaxyPremiumMonthly,
		Currency:      "USD",
		AmountMinor:   999,
		PaymentMethod: "STRIPE_CARD",
		EventType:     EventPaymentSucceeded,
	}
	if _, _, err := svc.VerifyAndHandleWebhook(ctx, signedInput("stripe", "stripe-pg-secret", now.Unix(), expEvt)); !errors.Is(err, ErrCheckoutExpired) {
		t.Fatalf("expected ErrCheckoutExpired, got %v", err)
	}

	// PAYMENT_FAILED marks checkout FAILED and does NOT activate or enter grace period.
	failChk, err := svc.CreateCheckoutCtx(ctx, parentAdv3, "PARENT", PlanGalaxyPremiumMonthly, "USD", "STRIPE_CARD")
	if err != nil {
		t.Fatal(err)
	}
	failEvt := WebhookEvent{
		EventID:       "evt-adv-fail-chk",
		CheckoutID:    failChk.CheckoutID,
		AccountID:     parentAdv3,
		PlanCode:      PlanGalaxyPremiumMonthly,
		Currency:      "USD",
		AmountMinor:   999,
		PaymentMethod: "STRIPE_CARD",
		EventType:     EventPaymentFailed,
	}
	failSub, _, err := svc.VerifyAndHandleWebhook(ctx, signedInput("stripe", "stripe-pg-secret", now.Unix(), failEvt))
	if err != nil || failSub.Status != StatusFree || failSub.Entitlements.AllFeaturesUnlocked {
		t.Fatalf("expected failed payment to remain FREE without entitlements, err=%v sub=%+v", err, failSub)
	}
}

func TestBillingLifecycleGracePeriodAndRestartPG(t *testing.T) {
	pool, _ := newIsolatedMigratedPGPool(t, "billing_life")
	ctx := context.Background()
	now := time.Date(2026, 12, 1, 8, 0, 0, 0, time.UTC)

	svc1 := NewServiceWithPG(pool, nil, true)
	svc1.SetClockForTest(func() time.Time { return now })
	svc1.SetWebhookSecrets(map[string]string{ProviderStripe: "stripe-life-secret"})
	parentLife1 := seedBillingParent(t, pool, "parent-life-1")

	// 1. Checkout & activate monthly plan.
	chk, err := svc1.CreateCheckoutCtx(ctx, parentLife1, "PARENT", PlanGalaxyPremiumMonthly, "USD", "STRIPE_CARD")
	if err != nil {
		t.Fatal(err)
	}
	actSub, _, err := svc1.VerifyAndHandleWebhook(ctx, signedInput("stripe", "stripe-life-secret", now.Unix(), WebhookEvent{
		EventID:       "evt-life-1",
		CheckoutID:    chk.CheckoutID,
		AccountID:     parentLife1,
		PlanCode:      PlanGalaxyPremiumMonthly,
		Currency:      "USD",
		AmountMinor:   999,
		PaymentMethod: "STRIPE_CARD",
		EventType:     EventPaymentSucceeded,
	}))
	if err != nil || actSub.Status != StatusActive || !actSub.Entitlements.AllFeaturesUnlocked {
		t.Fatalf("activate failed: err=%v sub=%+v", err, actSub)
	}

	// 2. Restart simulation: fresh service instance loads durable state.
	svc2 := NewServiceWithPG(pool, nil, true)
	svc2.SetClockForTest(func() time.Time { return now })
	svc2.SetWebhookSecrets(map[string]string{ProviderStripe: "stripe-life-secret"})
	reloaded, err := svc2.GetSubscriptionCtx(ctx, parentLife1, "en")
	if err != nil || reloaded.Status != StatusActive || reloaded.PlanCode != PlanGalaxyPremiumMonthly || len(reloaded.Invoices) != 1 {
		t.Fatalf("restart durability failed: err=%v sub=%+v", err, reloaded)
	}

	// 3. Cancel auto-renew retains paid entitlements through current_period_end.
	cancelled, err := svc2.SetAutoRenewCtx(ctx, parentLife1, "PARENT", false)
	if err != nil || cancelled.Status != StatusCancelled || !cancelled.CancelAtPeriodEnd || !cancelled.Entitlements.AllFeaturesUnlocked {
		t.Fatalf("cancel should retain paid period: err=%v sub=%+v", err, cancelled)
	}

	// 4. Resume auto-renew before period end restores ACTIVE.
	resumed, err := svc2.SetAutoRenewCtx(ctx, parentLife1, "PARENT", true)
	if err != nil || resumed.Status != StatusActive || !resumed.AutoRenew || resumed.CancelAtPeriodEnd {
		t.Fatalf("resume failed: err=%v sub=%+v", err, resumed)
	}

	// 5. Renewal failure enters 7-day grace period; repeated failure MUST NOT extend grace_until.
	now = resumed.CurrentPeriodEnd.Add(-1 * time.Hour)
	svc2.SetClockForTest(func() time.Time { return now })
	attempt1, err := svc2.CreateCheckoutCtx(ctx, parentLife1, "PARENT", PlanGalaxyPremiumMonthly, "USD", "STRIPE_CARD")
	if err != nil {
		t.Fatal(err)
	}
	grace1, _, err := svc2.VerifyAndHandleWebhook(ctx, signedInput("stripe", "stripe-life-secret", now.Unix(), WebhookEvent{
		EventID: "evt-life-rf-1", CheckoutID: attempt1.CheckoutID, Currency: "USD", AmountMinor: 999, PaymentMethod: "STRIPE_CARD",
		AccountID: parentLife1,
		PlanCode:  PlanGalaxyPremiumMonthly,
		EventType: EventRenewalFailed,
	}))
	if err != nil || grace1.Status != StatusGracePeriod || grace1.GraceUntil == nil || !grace1.Entitlements.AllFeaturesUnlocked {
		t.Fatalf("expected GRACE_PERIOD with entitlements: err=%v sub=%+v", err, grace1)
	}
	originalGrace := *grace1.GraceUntil

	now = now.Add(48 * time.Hour)
	svc2.SetClockForTest(func() time.Time { return now })
	attempt2, err := svc2.CreateCheckoutCtx(ctx, parentLife1, "PARENT", PlanGalaxyPremiumMonthly, "USD", "STRIPE_CARD")
	if err != nil {
		t.Fatal(err)
	}
	grace2, _, err := svc2.VerifyAndHandleWebhook(ctx, signedInput("stripe", "stripe-life-secret", now.Unix(), WebhookEvent{
		EventID: "evt-life-rf-2", CheckoutID: attempt2.CheckoutID, Currency: "USD", AmountMinor: 999, PaymentMethod: "STRIPE_CARD",
		AccountID: parentLife1,
		PlanCode:  PlanGalaxyPremiumMonthly,
		EventType: EventRenewalFailed,
	}))
	if err != nil || grace2.Status != StatusGracePeriod || grace2.GraceUntil == nil || !grace2.GraceUntil.Equal(originalGrace) {
		t.Fatalf("repeated renewal failure extended grace period: orig=%v got=%+v err=%v", originalGrace, grace2.GraceUntil, err)
	}

	if _, _, err := svc2.VerifyAndHandleWebhook(ctx, signedInput("stripe", "stripe-life-secret", now.Unix(), WebhookEvent{EventID: "no-checkout", AccountID: parentLife1, EventType: EventRenewalSucceeded})); !errors.Is(err, ErrUnknownCheckout) {
		t.Fatalf("renewal without checkout: %v", err)
	}
	// 6. Renewal success during grace restores ACTIVE, extends period, and issues invoice #2.
	renewCheckout, err := svc2.CreateCheckoutCtx(ctx, parentLife1, "PARENT", PlanGalaxyPremiumMonthly, "USD", "STRIPE_CARD")
	if err != nil {
		t.Fatal(err)
	}
	renewed, _, err := svc2.VerifyAndHandleWebhook(ctx, signedInput("stripe", "stripe-life-secret", now.Unix(), WebhookEvent{
		EventID: "evt-life-ren-ok", CheckoutID: renewCheckout.CheckoutID,
		AccountID:     parentLife1,
		PlanCode:      PlanGalaxyPremiumMonthly,
		Currency:      "USD",
		AmountMinor:   999,
		PaymentMethod: "STRIPE_CARD",
		EventType:     EventRenewalSucceeded,
	}))
	if err != nil || renewed.Status != StatusActive || renewed.GraceUntil != nil || len(renewed.Invoices) != 2 || !renewed.CurrentPeriodEnd.After(resumed.CurrentPeriodEnd) {
		t.Fatalf("renewal recovery failed: err=%v sub=%+v", err, renewed)
	}

	// 7. Advance past period end and reconcile durably.
	now = renewed.CurrentPeriodEnd.Add(time.Minute)
	svc2.SetClockForTest(func() time.Time { return now })
	reconciled, err := svc2.ReconcileExpiredSubscriptions(ctx)
	if err != nil || reconciled != 1 {
		t.Fatalf("expected 1 reconciled expired subscription, got %d err=%v", reconciled, err)
	}
	afterExpiry, err := svc2.GetSubscriptionCtx(ctx, parentLife1, "en")
	if err != nil || afterExpiry.Status != StatusExpired || afterExpiry.PlanCode != PlanFreeExplorer || afterExpiry.Entitlements.AllFeaturesUnlocked {
		t.Fatalf("expected EXPIRED FREE_EXPLORER after reconcile: err=%v sub=%+v", err, afterExpiry)
	}
	if _, err := svc2.SetAutoRenewCtx(ctx, parentLife1, "PARENT", true); !errors.Is(err, ErrSubscriptionNotRenewable) {
		t.Fatalf("expected ErrSubscriptionNotRenewable after expiry, got %v", err)
	}
}

func TestBillingCancellationGraceAndExpiryWebhooksPG(t *testing.T) {
	pool, _ := newIsolatedMigratedPGPool(t, "billing_life2")
	ctx := context.Background()
	now := time.Date(2026, 12, 1, 8, 0, 0, 0, time.UTC)
	const secret = "life2-mid-secret"

	svc := NewServiceWithPG(pool, nil, true)
	svc.SetClockForTest(func() time.Time { return now })
	svc.SetWebhookSecrets(map[string]string{ProviderMidtrans: secret})
	cancelID := seedBillingParent(t, pool, "parent-cancel")
	lapsedID := seedBillingParent(t, pool, "parent-lapsed")
	lateFailID := seedBillingParent(t, pool, "parent-late-fail")
	graceExpireID := seedBillingParent(t, pool, "parent-grace-expire")

	activate := func(accountID, suffix string) SubscriptionView {
		t.Helper()
		chk, err := svc.CreateCheckoutCtx(ctx, accountID, "PARENT", PlanGalaxyPremiumMonthly, "IDR", "QRIS")
		if err != nil {
			t.Fatalf("checkout %s: %v", accountID, err)
		}
		sub, dup, err := svc.VerifyAndHandleWebhook(ctx, signedInput("midtrans", secret, now.Unix(), WebhookEvent{
			EventID:       "evt-" + suffix + "-pay",
			CheckoutID:    chk.CheckoutID,
			AccountID:     accountID,
			PlanCode:      PlanGalaxyPremiumMonthly,
			Currency:      "IDR",
			AmountMinor:   99000,
			PaymentMethod: "QRIS",
			EventType:     EventPaymentSucceeded,
		}))
		if err != nil || dup || sub.Status != StatusActive {
			t.Fatalf("activate %s: err=%v dup=%v sub=%+v", accountID, err, dup, sub)
		}
		return sub
	}

	// 1. Provider cancellation retains the paid period, then expires at period end.
	cancelSub := activate(cancelID, "cancel")
	cancelled, _, err := svc.VerifyAndHandleWebhook(ctx, signedInput("midtrans", secret, now.Unix(), WebhookEvent{
		EventID:   "evt-cancel",
		AccountID: cancelID,
		PlanCode:  PlanGalaxyPremiumMonthly,
		EventType: EventSubscriptionCancelled,
	}))
	if err != nil || cancelled.Status != StatusCancelled || !cancelled.CancelAtPeriodEnd || cancelled.AutoRenew || cancelled.GraceUntil != nil || !cancelled.Entitlements.AllFeaturesUnlocked {
		t.Fatalf("cancellation did not retain paid period: err=%v sub=%+v", err, cancelled)
	}
	now = cancelSub.CurrentPeriodEnd.Add(time.Minute)
	svc.SetClockForTest(func() time.Time { return now })
	expiredCancel, err := svc.GetSubscriptionCtx(ctx, cancelID, "en")
	if err != nil || expiredCancel.Status != StatusExpired || expiredCancel.PlanCode != PlanFreeExplorer || expiredCancel.Entitlements.AllFeaturesUnlocked {
		t.Fatalf("cancelled subscription did not expire lazily: err=%v sub=%+v", err, expiredCancel)
	}
	var cancelDBStatus string
	if err := pool.QueryRow(ctx, `SELECT status FROM billing_subscriptions WHERE account_id = $1`, cancelID).Scan(&cancelDBStatus); err != nil || cancelDBStatus != StatusExpired {
		t.Fatalf("lazy expiry not persisted: status=%q err=%v", cancelDBStatus, err)
	}

	// 2. Lapsed ACTIVE subscription rejects re-enable and persists EXPIRED despite the error.
	now = now.Add(24 * time.Hour)
	svc.SetClockForTest(func() time.Time { return now })
	lapsedSub := activate(lapsedID, "lapsed")
	now = lapsedSub.CurrentPeriodEnd.Add(time.Minute)
	svc.SetClockForTest(func() time.Time { return now })
	if _, err := svc.SetAutoRenewCtx(ctx, lapsedID, "PARENT", true); !errors.Is(err, ErrSubscriptionNotRenewable) {
		t.Fatalf("expected ErrSubscriptionNotRenewable for lapsed account, got %v", err)
	}
	var lapsedStatus string
	var lapsedGrace *time.Time
	if err := pool.QueryRow(ctx, `SELECT status, grace_until FROM billing_subscriptions WHERE account_id = $1`, lapsedID).Scan(&lapsedStatus, &lapsedGrace); err != nil || lapsedStatus != StatusExpired || lapsedGrace != nil {
		t.Fatalf("lapsed expiry not persisted: status=%q grace=%v err=%v", lapsedStatus, lapsedGrace, err)
	}

	// 3. A late renewal failure after period end must expire instead of creating a past grace window.
	now = now.Add(24 * time.Hour)
	svc.SetClockForTest(func() time.Time { return now })
	lateSub := activate(lateFailID, "late-fail")
	now = lateSub.CurrentPeriodEnd.Add(time.Minute)
	svc.SetClockForTest(func() time.Time { return now })
	lateAttempt, err := svc.CreateCheckoutCtx(ctx, lateFailID, "PARENT", PlanGalaxyPremiumMonthly, "IDR", "QRIS")
	if err != nil {
		t.Fatal(err)
	}
	lateFailed, _, err := svc.VerifyAndHandleWebhook(ctx, signedInput("midtrans", secret, now.Unix(), WebhookEvent{
		EventID:       "evt-late-fail",
		CheckoutID:    lateAttempt.CheckoutID,
		AccountID:     lateFailID,
		PlanCode:      PlanGalaxyPremiumMonthly,
		Currency:      "IDR",
		AmountMinor:   99000,
		PaymentMethod: "QRIS",
		EventType:     EventRenewalFailed,
	}))
	if err != nil || lateFailed.Status != StatusExpired || lateFailed.PlanCode != PlanFreeExplorer || lateFailed.Entitlements.AllFeaturesUnlocked || lateFailed.GraceUntil != nil {
		t.Fatalf("late renewal failure should expire without grace: err=%v sub=%+v", err, lateFailed)
	}

	// 4. Grace period opens once and expires lazily after grace_until.
	now = now.Add(24 * time.Hour)
	svc.SetClockForTest(func() time.Time { return now })
	graceSub := activate(graceExpireID, "grace-expire")
	now = graceSub.CurrentPeriodEnd.Add(-time.Hour)
	svc.SetClockForTest(func() time.Time { return now })
	attempt1, err := svc.CreateCheckoutCtx(ctx, graceExpireID, "PARENT", PlanGalaxyPremiumMonthly, "IDR", "QRIS")
	if err != nil {
		t.Fatal(err)
	}
	graceView, _, err := svc.VerifyAndHandleWebhook(ctx, signedInput("midtrans", secret, now.Unix(), WebhookEvent{
		EventID:       "evt-grace-expire-1",
		CheckoutID:    attempt1.CheckoutID,
		AccountID:     graceExpireID,
		PlanCode:      PlanGalaxyPremiumMonthly,
		Currency:      "IDR",
		AmountMinor:   99000,
		PaymentMethod: "QRIS",
		EventType:     EventRenewalFailed,
	}))
	if err != nil || graceView.Status != StatusGracePeriod || graceView.GraceUntil == nil || !graceView.Entitlements.AllFeaturesUnlocked {
		t.Fatalf("expected grace period with entitlements: err=%v sub=%+v", err, graceView)
	}
	now = graceView.GraceUntil.Add(time.Minute)
	svc.SetClockForTest(func() time.Time { return now })
	graceExpired, err := svc.GetSubscriptionCtx(ctx, graceExpireID, "en")
	if err != nil || graceExpired.Status != StatusExpired || graceExpired.PlanCode != PlanFreeExplorer || graceExpired.Entitlements.AllFeaturesUnlocked {
		t.Fatalf("grace period did not expire lazily: err=%v sub=%+v", err, graceExpired)
	}
}

func TestBillingWebhookConcurrencyMultiInstancePG(t *testing.T) {
	pool, _ := newIsolatedMigratedPGPool(t, "billing_conc")
	ctx := context.Background()
	now := time.Date(2026, 12, 23, 11, 0, 0, 0, time.UTC)

	svcA := NewServiceWithPG(pool, nil, true)
	svcB := NewServiceWithPG(pool, nil, true)
	for _, s := range []*Service{svcA, svcB} {
		s.SetClockForTest(func() time.Time { return now })
		s.SetWebhookSecrets(map[string]string{ProviderMidtrans: "conc-mid-secret"})
	}
	conc1 := seedBillingParent(t, pool, "parent-conc-1")
	conc2 := seedBillingParent(t, pool, "parent-conc-2")

	chk, err := svcA.CreateCheckoutCtx(ctx, conc1, "PARENT", PlanGalaxyPremiumMonthly, "IDR", "QRIS")
	if err != nil {
		t.Fatal(err)
	}
	in := signedInput("midtrans", "conc-mid-secret", now.Unix(), WebhookEvent{
		EventID:       "evt-conc-same",
		CheckoutID:    chk.CheckoutID,
		AccountID:     conc1,
		PlanCode:      PlanGalaxyPremiumMonthly,
		Currency:      "IDR",
		AmountMinor:   99000,
		PaymentMethod: "QRIS",
		EventType:     EventPaymentSucceeded,
	})

	const workers = 16
	var wg sync.WaitGroup
	var mu sync.Mutex
	fresh, dups := 0, 0
	errs := make([]string, 0)
	for i := 0; i < workers; i++ {
		wg.Add(1)
		go func(idx int) {
			defer wg.Done()
			svc := svcA
			if idx%2 == 1 {
				svc = svcB
			}
			_, dup, err := svc.VerifyAndHandleWebhook(ctx, in)
			mu.Lock()
			defer mu.Unlock()
			if err != nil {
				errs = append(errs, err.Error())
				return
			}
			if dup {
				dups++
			} else {
				fresh++
			}
		}(i)
	}
	wg.Wait()
	if len(errs) != 0 || fresh != 1 || dups != workers-1 {
		t.Fatalf("same-eventId concurrency mismatch: fresh=%d dups=%d errs=%s", fresh, dups, strings.Join(errs, "; "))
	}

	// Distinct eventIds racing on a second checkout: exactly 1 succeeds, 7 fail ErrCheckoutAlreadySettled.
	chk2, err := svcB.CreateCheckoutCtx(ctx, conc2, "PARENT", PlanGalaxyPremiumAnnual, "IDR", "VIRTUAL_ACCOUNT")
	if err != nil {
		t.Fatal(err)
	}
	var wg2 sync.WaitGroup
	okCount, alreadySettled := 0, 0
	otherErrs := make([]string, 0)
	for i := 0; i < 8; i++ {
		wg2.Add(1)
		go func(idx int) {
			defer wg2.Done()
			svc := svcA
			if idx%2 == 1 {
				svc = svcB
			}
			ev := signedInput("midtrans", "conc-mid-secret", now.Unix(), WebhookEvent{
				EventID:       fmt.Sprintf("evt-conc-distinct-%d", idx),
				CheckoutID:    chk2.CheckoutID,
				AccountID:     conc2,
				PlanCode:      PlanGalaxyPremiumAnnual,
				Currency:      "IDR",
				AmountMinor:   790000,
				PaymentMethod: "VIRTUAL_ACCOUNT",
				EventType:     EventPaymentSucceeded,
			})
			_, _, err := svc.VerifyAndHandleWebhook(ctx, ev)
			mu.Lock()
			defer mu.Unlock()
			switch {
			case err == nil:
				okCount++
			case errors.Is(err, ErrCheckoutAlreadySettled):
				alreadySettled++
			default:
				otherErrs = append(otherErrs, err.Error())
			}
		}(i)
	}
	wg2.Wait()
	if okCount != 1 || alreadySettled != 7 || len(otherErrs) != 0 {
		t.Fatalf("distinct-eventId race mismatch: ok=%d alreadySettled=%d other=%v", okCount, alreadySettled, otherErrs)
	}

	var invCount1, invCount2 int
	_ = pool.QueryRow(ctx, `SELECT COUNT(*) FROM billing_invoices WHERE account_id = $1`, conc1).Scan(&invCount1)
	_ = pool.QueryRow(ctx, `SELECT COUNT(*) FROM billing_invoices WHERE account_id = $1`, conc2).Scan(&invCount2)
	if invCount1 != 1 || invCount2 != 1 {
		t.Fatalf("expected exactly 1 invoice per account, got %d and %d", invCount1, invCount2)
	}
}

func TestBillingActivePaidPeriodProtectionAndPlanChangePG(t *testing.T) {
	pool, _ := newIsolatedMigratedPGPool(t, "billing_period")
	ctx := context.Background()
	now := time.Date(2026, 12, 24, 4, 0, 0, 0, time.UTC)
	const secret = "period-mid-secret"

	svc := NewServiceWithPG(pool, nil, true)
	svc.SetClockForTest(func() time.Time { return now })
	svc.SetWebhookSecrets(map[string]string{ProviderMidtrans: secret})

	account := seedBillingParent(t, pool, "parent-period-1")
	initialChk, err := svc.CreateCheckoutCtx(ctx, account, "PARENT", PlanGalaxyPremiumAnnual, "IDR", "QRIS")
	if err != nil {
		t.Fatal(err)
	}
	activated, _, err := svc.VerifyAndHandleWebhook(ctx, signedInput("midtrans", secret, now.Unix(), WebhookEvent{
		EventID: "evt-period-start", CheckoutID: initialChk.CheckoutID, AccountID: account,
		PlanCode: PlanGalaxyPremiumAnnual, Currency: "IDR", AmountMinor: 790000, PaymentMethod: "QRIS",
		EventType: EventPaymentSucceeded,
	}))
	if err != nil || activated.Status != StatusActive || len(activated.Invoices) != 1 {
		t.Fatalf("initial activation failed: err=%v sub=%+v", err, activated)
	}
	initialEnd := activated.CurrentPeriodEnd
	if !initialEnd.Equal(now.AddDate(1, 0, 0)) {
		t.Fatalf("unexpected initial period end: %v", initialEnd)
	}

	// Spend 15 days of the annual period; remaining paid time must be preserved.
	now = now.Add(15 * 24 * time.Hour)
	svc.SetClockForTest(func() time.Time { return now })

	if _, err := svc.CreateCheckoutCtx(ctx, account, "PARENT", PlanGalaxyPremiumMonthly, "IDR", "QRIS"); !errors.Is(err, ErrPlanChangeUnsupported) {
		t.Fatalf("expected ErrPlanChangeUnsupported for plan change during active paid period, got %v", err)
	}
	var monthlyCheckouts int
	if err := pool.QueryRow(ctx, `SELECT COUNT(*) FROM billing_checkout_transactions WHERE account_id = $1 AND plan_code = $2`, account, PlanGalaxyPremiumMonthly).Scan(&monthlyCheckouts); err != nil || monthlyCheckouts != 0 {
		t.Fatalf("rejected plan change still created checkout: count=%d err=%v", monthlyCheckouts, err)
	}
	if _, err := svc.CreateCheckoutWithProviderCtx(ctx, account, "PARENT", PlanGalaxyPremiumAnnual, "USD", "", "STRIPE_CARD"); !errors.Is(err, ErrPlanChangeUnsupported) {
		t.Fatalf("expected ErrPlanChangeUnsupported for cross-provider switch during active paid period, got %v", err)
	}
	var stripeCheckouts int
	if err := pool.QueryRow(ctx, `SELECT COUNT(*) FROM billing_checkout_transactions WHERE account_id = $1 AND provider = $2`, account, ProviderStripe).Scan(&stripeCheckouts); err != nil || stripeCheckouts != 0 {
		t.Fatalf("rejected cross-provider switch still created checkout: count=%d err=%v", stripeCheckouts, err)
	}

	// Same-plan checkout remains available for renewal, but PAYMENT_SUCCEEDED cannot overwrite the active period.
	renewalChk, err := svc.CreateCheckoutCtx(ctx, account, "PARENT", PlanGalaxyPremiumAnnual, "IDR", "QRIS")
	if err != nil {
		t.Fatalf("same-plan renewal checkout: %v", err)
	}
	if _, _, err := svc.VerifyAndHandleWebhook(ctx, signedInput("midtrans", secret, now.Unix(), WebhookEvent{
		EventID: "evt-period-overwrite", CheckoutID: renewalChk.CheckoutID, AccountID: account,
		PlanCode: PlanGalaxyPremiumAnnual, Currency: "IDR", AmountMinor: 790000, PaymentMethod: "QRIS",
		EventType: EventPaymentSucceeded,
	})); !errors.Is(err, ErrPaidPeriodActive) {
		t.Fatalf("expected ErrPaidPeriodActive for PAYMENT_SUCCEEDED during active paid period, got %v", err)
	}
	afterReject, err := svc.GetSubscriptionCtx(ctx, account, "en")
	if err != nil || !afterReject.CurrentPeriodEnd.Equal(initialEnd) || len(afterReject.Invoices) != 1 {
		t.Fatalf("rejected overwrite changed subscription: err=%v sub=%+v", err, afterReject)
	}
	var rejectedChkStatus string
	if err := pool.QueryRow(ctx, `SELECT status FROM billing_checkout_transactions WHERE checkout_id = $1`, renewalChk.CheckoutID).Scan(&rejectedChkStatus); err != nil || rejectedChkStatus != CheckoutPending {
		t.Fatalf("rejected overwrite changed checkout status: status=%q err=%v", rejectedChkStatus, err)
	}

	// Renewal extends from the existing period end, preserving remaining paid time.
	renewed, _, err := svc.VerifyAndHandleWebhook(ctx, signedInput("midtrans", secret, now.Unix(), WebhookEvent{
		EventID: "evt-period-renew", CheckoutID: renewalChk.CheckoutID, AccountID: account,
		PlanCode: PlanGalaxyPremiumAnnual, Currency: "IDR", AmountMinor: 790000, PaymentMethod: "QRIS",
		EventType: EventRenewalSucceeded,
	}))
	if err != nil || renewed.Status != StatusActive || len(renewed.Invoices) != 2 || !renewed.CurrentPeriodEnd.Equal(initialEnd.AddDate(1, 0, 0)) {
		t.Fatalf("renewal did not preserve paid remainder: err=%v sub=%+v", err, renewed)
	}

	// After expiry, a different plan can be purchased and activated.
	now = renewed.CurrentPeriodEnd.Add(time.Minute)
	svc.SetClockForTest(func() time.Time { return now })
	if _, _, err := svc.VerifyAndHandleWebhook(ctx, signedInput("midtrans", secret, now.Unix(), WebhookEvent{
		EventID: "evt-period-expire-wrong-plan", AccountID: account,
		PlanCode: PlanGalaxyPremiumMonthly, EventType: EventSubscriptionExpired,
	})); !errors.Is(err, ErrWebhookMismatch) {
		t.Fatalf("expected ErrWebhookMismatch for SUBSCRIPTION_EXPIRED plan mismatch, got %v", err)
	}
	var storedPlan, storedStatus string
	if err := pool.QueryRow(ctx, `SELECT plan_code, status FROM billing_subscriptions WHERE account_id = $1`, account).Scan(&storedPlan, &storedStatus); err != nil || storedPlan != PlanGalaxyPremiumAnnual || storedStatus != StatusActive {
		t.Fatalf("mismatched expiry event mutated subscription row: plan=%q status=%q err=%v", storedPlan, storedStatus, err)
	}
	newChk, err := svc.CreateCheckoutCtx(ctx, account, "PARENT", PlanGalaxyPremiumMonthly, "IDR", "QRIS")
	if err != nil {
		t.Fatalf("checkout after expiry: %v", err)
	}
	newPlan, _, err := svc.VerifyAndHandleWebhook(ctx, signedInput("midtrans", secret, now.Unix(), WebhookEvent{
		EventID: "evt-period-new-plan", CheckoutID: newChk.CheckoutID, AccountID: account,
		PlanCode: PlanGalaxyPremiumMonthly, Currency: "IDR", AmountMinor: 99000, PaymentMethod: "QRIS",
		EventType: EventPaymentSucceeded,
	}))
	if err != nil || newPlan.Status != StatusActive || newPlan.PlanCode != PlanGalaxyPremiumMonthly || !newPlan.CurrentPeriodEnd.Equal(now.AddDate(0, 1, 0)) {
		t.Fatalf("new plan activation after expiry failed: err=%v sub=%+v", err, newPlan)
	}
}

func TestBillingConcurrentPaymentSucceededDoesNotOverwritePaidPeriodPG(t *testing.T) {
	pool, _ := newIsolatedMigratedPGPool(t, "billing_activate_conc")
	ctx := context.Background()
	now := time.Date(2026, 12, 24, 5, 0, 0, 0, time.UTC)
	const secret = "activate-conc-secret"

	svcA := NewServiceWithPG(pool, nil, true)
	svcB := NewServiceWithPG(pool, nil, true)
	for _, s := range []*Service{svcA, svcB} {
		s.SetClockForTest(func() time.Time { return now })
		s.SetWebhookSecrets(map[string]string{ProviderMidtrans: secret})
	}

	account := seedBillingParent(t, pool, "parent-activate-conc")
	chkAnnual, err := svcA.CreateCheckoutCtx(ctx, account, "PARENT", PlanGalaxyPremiumAnnual, "IDR", "QRIS")
	if err != nil {
		t.Fatal(err)
	}
	chkMonthly, err := svcB.CreateCheckoutCtx(ctx, account, "PARENT", PlanGalaxyPremiumMonthly, "IDR", "VIRTUAL_ACCOUNT")
	if err != nil {
		t.Fatal(err)
	}

	type result struct {
		plan string
		dup  bool
		err  error
	}
	results := make(chan result, 2)
	launch := func(svc *Service, chk CheckoutSession, evtID, plan string, amount int64, method string) {
		go func() {
			sub, dup, err := svc.VerifyAndHandleWebhook(ctx, signedInput("midtrans", secret, now.Unix(), WebhookEvent{
				EventID: evtID, CheckoutID: chk.CheckoutID, AccountID: account,
				PlanCode: plan, Currency: "IDR", AmountMinor: amount, PaymentMethod: method,
				EventType: EventPaymentSucceeded,
			}))
			results <- result{plan: sub.PlanCode, dup: dup, err: err}
		}()
	}
	launch(svcA, chkAnnual, "evt-activate-annual", PlanGalaxyPremiumAnnual, 790000, "QRIS")
	launch(svcB, chkMonthly, "evt-activate-monthly", PlanGalaxyPremiumMonthly, 99000, "VIRTUAL_ACCOUNT")

	successes, conflicts := 0, 0
	for i := 0; i < 2; i++ {
		res := <-results
		switch {
		case res.err == nil:
			successes++
		case errors.Is(res.err, ErrPaidPeriodActive):
			conflicts++
		default:
			t.Fatalf("unexpected concurrent activation error: %v", res.err)
		}
	}
	if successes != 1 || conflicts != 1 {
		t.Fatalf("expected exactly one activation and one conflict, got successes=%d conflicts=%d", successes, conflicts)
	}

	var invoiceCount int
	var planCode, status string
	var periodEnd time.Time
	if err := pool.QueryRow(ctx, `
		SELECT
			(SELECT COUNT(*) FROM billing_invoices WHERE account_id = $1),
			plan_code, status, current_period_end
		FROM billing_subscriptions WHERE account_id = $1
	`, account).Scan(&invoiceCount, &planCode, &status, &periodEnd); err != nil {
		t.Fatal(err)
	}
	if invoiceCount != 1 || status != StatusActive {
		t.Fatalf("expected one active subscription invoice, got invoices=%d status=%q plan=%q", invoiceCount, status, planCode)
	}
	switch planCode {
	case PlanGalaxyPremiumAnnual:
		if !periodEnd.Equal(now.AddDate(1, 0, 0)) {
			t.Fatalf("annual winner period end overwritten: %v", periodEnd)
		}
	case PlanGalaxyPremiumMonthly:
		if !periodEnd.Equal(now.AddDate(0, 1, 0)) {
			t.Fatalf("monthly winner period end overwritten: %v", periodEnd)
		}
	default:
		t.Fatalf("unexpected winning plan %q", planCode)
	}
}

func TestBillingCheckoutRequiresExistingParentAndLockOrderingPG(t *testing.T) {
	pool, _ := newIsolatedMigratedPGPool(t, "billing_checkout_account")
	ctx := context.Background()
	now := time.Date(2026, 12, 24, 9, 0, 0, 0, time.UTC)
	svc := NewServiceWithPG(pool, nil, true)
	svc.SetClockForTest(func() time.Time { return now })

	// 1. A checkout for an already-erased parent must fail and insert no rows.
	erased := seedBillingParent(t, pool, "parent-erased")
	if _, err := pool.Exec(ctx, `DELETE FROM user_accounts WHERE id = $1::uuid`, erased); err != nil {
		t.Fatalf("delete parent account: %v", err)
	}
	if _, err := svc.CreateCheckoutCtx(ctx, erased, "PARENT", PlanGalaxyPremiumMonthly, "IDR", "QRIS"); !errors.Is(err, ErrAccountNotFound) {
		t.Fatalf("checkout for erased parent err=%v; want ErrAccountNotFound", err)
	}
	var erasedCheckouts, erasedSubs int
	if err := pool.QueryRow(ctx, `SELECT COUNT(*) FROM billing_checkout_transactions WHERE account_id = $1`, erased).Scan(&erasedCheckouts); err != nil || erasedCheckouts != 0 {
		t.Fatalf("erased parent checkout rows=%d err=%v; want 0", erasedCheckouts, err)
	}
	if err := pool.QueryRow(ctx, `SELECT COUNT(*) FROM billing_subscriptions WHERE account_id = $1`, erased).Scan(&erasedSubs); err != nil || erasedSubs != 0 {
		t.Fatalf("erased parent subscription rows=%d err=%v; want 0", erasedSubs, err)
	}

	// 2. Simulate erasure holding the user_accounts row lock in its lock order
	// while doing billing cleanup; CreateCheckout must wait, then abort cleanly
	// once erasure commits, without deadlocking or recreating billing rows.
	racing := seedBillingParent(t, pool, "parent-checkout-race")
	tx, err := pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	if _, err := tx.Exec(ctx, `SELECT 1 FROM user_accounts WHERE id = $1::uuid FOR UPDATE`, racing); err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(ctx, `DELETE FROM billing_subscriptions WHERE account_id = $1`, racing); err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(ctx, `DELETE FROM billing_checkout_transactions WHERE account_id = $1`, racing); err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(ctx, `DELETE FROM user_accounts WHERE id = $1::uuid`, racing); err != nil {
		t.Fatal(err)
	}

	checkoutErrCh := make(chan error, 1)
	go func() {
		_, err := svc.CreateCheckoutCtx(ctx, racing, "PARENT", PlanGalaxyPremiumMonthly, "IDR", "QRIS")
		checkoutErrCh <- err
	}()

	deadline := time.Now().Add(5 * time.Second)
	blocked := false
	for time.Now().Before(deadline) {
		var waiting int
		if err := pool.QueryRow(ctx, `
			SELECT COUNT(*) FROM pg_stat_activity
			WHERE wait_event_type = 'Lock' AND query ILIKE '%SELECT 1 FROM user_accounts WHERE id%FOR UPDATE%'
		`).Scan(&waiting); err == nil && waiting > 0 {
			blocked = true
			break
		}
		time.Sleep(10 * time.Millisecond)
	}
	if !blocked {
		t.Fatal("CreateCheckout did not wait for the erasure user_accounts row lock")
	}
	if err := tx.Commit(ctx); err != nil {
		t.Fatalf("commit simulated erasure: %v", err)
	}
	if err := <-checkoutErrCh; !errors.Is(err, ErrAccountNotFound) {
		t.Fatalf("racing checkout err=%v; want ErrAccountNotFound", err)
	}
	var racingCheckouts int
	if err := pool.QueryRow(ctx, `SELECT COUNT(*) FROM billing_checkout_transactions WHERE account_id = $1`, racing).Scan(&racingCheckouts); err != nil || racingCheckouts != 0 {
		t.Fatalf("racing checkout created rows=%d err=%v; want 0", racingCheckouts, err)
	}
}
