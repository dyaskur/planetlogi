package billing

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"testing"
	"time"
)

func signedInput(provider, secret string, ts int64, evt WebhookEvent) VerifiedWebhookInput {
	raw, err := json.Marshal(evt)
	if err != nil {
		panic(err)
	}
	in := VerifiedWebhookInput{
		Provider: provider,
		RawBody:  raw,
	}
	if provider == ProviderStripe || provider == "stripe" {
		in.StripeSignature = FormatStripeSignatureHeader(secret, ts, raw)
	} else {
		in.TimestampHeader = fmt.Sprintf("%d", ts)
		in.SignatureHeader = "sha256=" + SignWebhookPayload(secret, ts, raw)
	}
	return in
}

func TestFeatureFirstDefaultAllowAndVerifiedWebhookLifecycle(t *testing.T) {
	now := time.Date(2026, 12, 23, 10, 0, 0, 0, time.UTC)
	svc := NewService(false)
	svc.SetClockForTest(func() time.Time { return now })
	svc.SetWebhookSecrets(map[string]string{
		ProviderMidtrans: "mid-secret-test",
		ProviderStripe:   "stripe-secret-test",
	})

	// Default BILLING_ENABLED=false keeps 100% of features unlocked.
	freeSub := svc.GetSubscription("parent-1", "en")
	if !freeSub.Entitlements.AllFeaturesUnlocked {
		t.Fatalf("expected AllFeaturesUnlocked=true when BILLING_ENABLED=false")
	}

	// Enable billing to verify entitlement gating + parent gate + verified webhooks.
	svc.SetBillingEnabledForTest(true)
	gated := svc.GetSubscription("parent-1", "en")
	if gated.Entitlements.AllFeaturesUnlocked {
		t.Fatalf("expected Free Explorer gated when BILLING_ENABLED=true")
	}

	// Child account blocked by Parent Gate.
	if _, err := svc.CreateCheckout("stu-1", "STUDENT", PlanGalaxyPremiumAnnual, "IDR", "QRIS"); !errors.Is(err, ErrParentGateRequired) {
		t.Fatalf("expected ErrParentGateRequired for student checkout, got %v", err)
	}

	// Parent checkout rejects FREE_EXPLORER, bad currency, and bad payment method.
	if _, err := svc.CreateCheckout("parent-1", "PARENT", PlanFreeExplorer, "IDR", "QRIS"); !errors.Is(err, ErrInvalidCheckoutPlan) {
		t.Fatalf("expected ErrInvalidCheckoutPlan, got %v", err)
	}
	if _, err := svc.CreateCheckout("parent-1", "PARENT", PlanGalaxyPremiumAnnual, "EUR", "QRIS"); !errors.Is(err, ErrInvalidCurrency) {
		t.Fatalf("expected ErrInvalidCurrency, got %v", err)
	}
	if _, err := svc.CreateCheckout("parent-1", "PARENT", PlanGalaxyPremiumAnnual, "USD", "QRIS"); !errors.Is(err, ErrInvalidPaymentMethod) {
		t.Fatalf("expected ErrInvalidPaymentMethod, got %v", err)
	}

	// Parent checkout succeeds for IDR (Midtrans) and USD (Stripe).
	chkIDR, err := svc.CreateCheckout("parent-1", "PARENT", PlanGalaxyPremiumAnnual, "IDR", "QRIS")
	if err != nil || chkIDR.Provider != ProviderMidtrans || chkIDR.AmountMinor != 790000 {
		t.Fatalf("expected Midtrans IDR checkout (790000), err=%v chk=%+v", err, chkIDR)
	}
	chkUSD, err := svc.CreateCheckout("parent-2", "PARENT", PlanGalaxyPremiumMonthly, "USD", "STRIPE_CARD")
	if err != nil || chkUSD.Provider != ProviderStripe || chkUSD.AmountMinor != 999 {
		t.Fatalf("expected Stripe USD checkout (999), err=%v chk=%+v", err, chkUSD)
	}

	// First verified webhook activates entitlements and issues 1 invoice.
	evt := WebhookEvent{
		EventID:       "evt-1001",
		CheckoutID:    chkIDR.CheckoutID,
		AccountID:     "parent-1",
		PlanCode:      PlanGalaxyPremiumAnnual,
		Currency:      "IDR",
		AmountMinor:   790000,
		PaymentMethod: "QRIS",
		EventType:     EventPaymentSucceeded,
	}
	sub1, dup1, err := svc.VerifyAndHandleWebhook(context.Background(), signedInput("midtrans", "mid-secret-test", now.Unix(), evt))
	if err != nil || dup1 || !sub1.Entitlements.AllFeaturesUnlocked || len(sub1.Invoices) != 1 {
		t.Fatalf("unexpected first webhook result: err=%v dup=%v sub=%+v", err, dup1, sub1)
	}

	// Exact replay is idempotent (no duplicate invoice).
	sub2, dup2, err := svc.VerifyAndHandleWebhook(context.Background(), signedInput("midtrans", "mid-secret-test", now.Unix(), evt))
	if err != nil || !dup2 || len(sub2.Invoices) != 1 {
		t.Fatalf("expected idempotent webhook replay, err=%v dup=%v invoices=%d", err, dup2, len(sub2.Invoices))
	}

	// Tampered replay with same eventId is rejected.
	tampered := evt
	tampered.AmountMinor = 1
	if _, _, err := svc.VerifyAndHandleWebhook(context.Background(), signedInput("midtrans", "mid-secret-test", now.Unix(), tampered)); !errors.Is(err, ErrWebhookReplayConflict) {
		t.Fatalf("expected ErrWebhookReplayConflict, got %v", err)
	}

	// Cancellation retains paid entitlements through currentPeriodEnd.
	cancelEvt := WebhookEvent{
		EventID:   "evt-1002",
		AccountID: "parent-1",
		PlanCode:  PlanGalaxyPremiumAnnual,
		EventType: EventSubscriptionCancelled,
	}
	sub3, _, err := svc.VerifyAndHandleWebhook(context.Background(), signedInput("midtrans", "mid-secret-test", now.Unix(), cancelEvt))
	if err != nil || sub3.Status != StatusCancelled || !sub3.CancelAtPeriodEnd || !sub3.Entitlements.AllFeaturesUnlocked {
		t.Fatalf("expected entitlements retained until period end on cancellation, err=%v sub=%+v", err, sub3)
	}

	// Advance past period end: entitlements expire automatically.
	now = sub3.CurrentPeriodEnd.Add(time.Minute)
	expired := svc.GetSubscription("parent-1", "en")
	if expired.Status != StatusExpired || expired.PlanCode != PlanFreeExplorer || expired.Entitlements.AllFeaturesUnlocked {
		t.Fatalf("expected expired subscription after period end, got %+v", expired)
	}

	// Expired subscription cannot resume auto-renew.
	if _, err := svc.SetAutoRenew("parent-1", "PARENT", true); !errors.Is(err, ErrSubscriptionNotRenewable) {
		t.Fatalf("expected ErrSubscriptionNotRenewable after expiry, got %v", err)
	}

}

func TestWebhookSignatureVerificationAndSkew(t *testing.T) {
	now := time.Date(2026, 12, 23, 12, 0, 0, 0, time.UTC)
	body := []byte(`{"eventId":"evt-sig","accountId":"parent-1","eventType":"SUBSCRIPTION_CANCELLED"}`)

	// Unconfigured secret fails closed.
	if err := VerifyWebhookSignature("stripe", "", now, "", "t=1,v1=abc", body); !errors.Is(err, ErrWebhookSecretNotConfigured) {
		t.Fatalf("expected ErrWebhookSecretNotConfigured, got %v", err)
	}
	// Expired timestamp (>5m old).
	oldTS := now.Add(-6 * time.Minute).Unix()
	if err := VerifyWebhookSignature("stripe", "whsec", now, "", FormatStripeSignatureHeader("whsec", oldTS, body), body); !errors.Is(err, ErrWebhookTimestampExpired) {
		t.Fatalf("expected ErrWebhookTimestampExpired for past ts, got %v", err)
	}
	// Future timestamp (>1m ahead).
	futureTS := now.Add(2 * time.Minute).Unix()
	if err := VerifyWebhookSignature("midtrans", "sec", now, fmt.Sprintf("%d", futureTS), SignWebhookPayload("sec", futureTS, body), body); !errors.Is(err, ErrWebhookTimestampExpired) {
		t.Fatalf("expected ErrWebhookTimestampExpired for future ts, got %v", err)
	}
	// Tampered body rejected.
	ts := now.Unix()
	goodSig := SignWebhookPayload("sec", ts, body)
	if err := VerifyWebhookSignature("midtrans", "sec", now, fmt.Sprintf("%d", ts), goodSig, append([]byte(" "), body...)); !errors.Is(err, ErrInvalidWebhookSignature) {
		t.Fatalf("expected ErrInvalidWebhookSignature for tampered body, got %v", err)
	}
	// Multiple v1 candidates in one header are accepted when one matches the configured secret.
	// Multi-secret key rotation is not implemented: a signature made only with another key fails.
	multipleV1 := fmt.Sprintf("t=%d,v1=%s,v1=%s", ts, "deadbeef", SignWebhookPayload("whsec", ts, body))
	if err := VerifyWebhookSignature("stripe", "whsec", now, "", multipleV1, body); err != nil {
		t.Fatalf("expected multiple Stripe v1 candidates to verify against configured secret, got %v", err)
	}
	otherKeyOnly := FormatStripeSignatureHeader("other-secret", ts, body)
	if err := VerifyWebhookSignature("stripe", "whsec", now, "", otherKeyOnly, body); !errors.Is(err, ErrInvalidWebhookSignature) {
		t.Fatalf("expected signature made with an unconfigured key to fail, got %v", err)
	}
}

func TestMemoryRenewalFailureAfterPeriodEndAndCancelExpiry(t *testing.T) {
	now := time.Date(2026, 12, 23, 10, 0, 0, 0, time.UTC)
	svc := NewService(true)
	svc.SetClockForTest(func() time.Time { return now })
	svc.SetWebhookSecrets(map[string]string{ProviderMidtrans: "mid-memory-secret"})

	createAndActivate := func(accountID, suffix string) SubscriptionView {
		t.Helper()
		chk, err := svc.CreateCheckout(accountID, "PARENT", PlanGalaxyPremiumMonthly, "IDR", "QRIS")
		if err != nil {
			t.Fatal(err)
		}
		sub, _, err := svc.VerifyAndHandleWebhook(context.Background(), signedInput("midtrans", "mid-memory-secret", now.Unix(), WebhookEvent{
			EventID:       "evt-" + suffix,
			CheckoutID:    chk.CheckoutID,
			AccountID:     accountID,
			PlanCode:      PlanGalaxyPremiumMonthly,
			Currency:      "IDR",
			AmountMinor:   99000,
			PaymentMethod: "QRIS",
			EventType:     EventPaymentSucceeded,
		}))
		if err != nil || sub.Status != StatusActive {
			t.Fatalf("activate %s: err=%v sub=%+v", accountID, err, sub)
		}
		return sub
	}

	// Cancellation clears grace and retains paid period until expiry.
	cancelSub := createAndActivate("parent-cancel", "cancel-pay")
	cancelled, _, err := svc.VerifyAndHandleWebhook(context.Background(), signedInput("midtrans", "mid-memory-secret", now.Unix(), WebhookEvent{
		EventID: "evt-cancel", AccountID: "parent-cancel", PlanCode: PlanGalaxyPremiumMonthly, EventType: EventSubscriptionCancelled,
	}))
	if err != nil || cancelled.Status != StatusCancelled || !cancelled.CancelAtPeriodEnd || cancelled.GraceUntil != nil || !cancelled.Entitlements.AllFeaturesUnlocked {
		t.Fatalf("unexpected cancellation: err=%v sub=%+v", err, cancelled)
	}
	now = cancelSub.CurrentPeriodEnd.Add(time.Minute)
	expired := svc.GetSubscription("parent-cancel", "en")
	if expired.Status != StatusExpired || expired.PlanCode != PlanFreeExplorer || expired.Entitlements.AllFeaturesUnlocked {
		t.Fatalf("expected expiry after paid period, got %+v", expired)
	}

	// Renewal failure after the paid period already ended expires instead of opening a past grace window.
	now = now.Add(24 * time.Hour)
	lateSub := createAndActivate("parent-late", "late-pay")
	now = lateSub.CurrentPeriodEnd.Add(time.Minute)
	attempt, err := svc.CreateCheckout("parent-late", "PARENT", PlanGalaxyPremiumMonthly, "IDR", "QRIS")
	if err != nil {
		t.Fatal(err)
	}
	late, _, err := svc.VerifyAndHandleWebhook(context.Background(), signedInput("midtrans", "mid-memory-secret", now.Unix(), WebhookEvent{
		EventID: "evt-late-fail", CheckoutID: attempt.CheckoutID, AccountID: "parent-late", PlanCode: PlanGalaxyPremiumMonthly,
		Currency: "IDR", AmountMinor: 99000, PaymentMethod: "QRIS", EventType: EventRenewalFailed,
	}))
	if err != nil || late.Status != StatusExpired || late.PlanCode != PlanFreeExplorer || late.GraceUntil != nil || late.Entitlements.AllFeaturesUnlocked {
		t.Fatalf("expected late renewal failure to expire: err=%v sub=%+v", err, late)
	}
}

func TestMemoryPaidPeriodProtectionAndRenewalRemainder(t *testing.T) {
	now := time.Date(2026, 12, 24, 6, 0, 0, 0, time.UTC)
	svc := NewService(true)
	svc.SetClockForTest(func() time.Time { return now })
	svc.SetWebhookSecrets(map[string]string{ProviderMidtrans: "memory-period-secret"})

	account := "parent-memory-period"
	chk, err := svc.CreateCheckout(account, "PARENT", PlanGalaxyPremiumAnnual, "IDR", "QRIS")
	if err != nil {
		t.Fatal(err)
	}
	active, _, err := svc.VerifyAndHandleWebhook(context.Background(), signedInput("midtrans", "memory-period-secret", now.Unix(), WebhookEvent{
		EventID: "evt-mem-period-start", CheckoutID: chk.CheckoutID, AccountID: account,
		PlanCode: PlanGalaxyPremiumAnnual, Currency: "IDR", AmountMinor: 790000, PaymentMethod: "QRIS",
		EventType: EventPaymentSucceeded,
	}))
	if err != nil || active.Status != StatusActive {
		t.Fatalf("activate: err=%v sub=%+v", err, active)
	}
	initialEnd := active.CurrentPeriodEnd

	now = now.Add(10 * 24 * time.Hour)
	svc.SetClockForTest(func() time.Time { return now })
	if _, err := svc.CreateCheckout(account, "PARENT", PlanGalaxyPremiumMonthly, "IDR", "QRIS"); !errors.Is(err, ErrPlanChangeUnsupported) {
		t.Fatalf("expected ErrPlanChangeUnsupported in memory checkout, got %v", err)
	}
	renewalChk, err := svc.CreateCheckout(account, "PARENT", PlanGalaxyPremiumAnnual, "IDR", "QRIS")
	if err != nil {
		t.Fatal(err)
	}
	if _, _, err := svc.VerifyAndHandleWebhook(context.Background(), signedInput("midtrans", "memory-period-secret", now.Unix(), WebhookEvent{
		EventID: "evt-mem-period-overwrite", CheckoutID: renewalChk.CheckoutID, AccountID: account,
		PlanCode: PlanGalaxyPremiumAnnual, Currency: "IDR", AmountMinor: 790000, PaymentMethod: "QRIS",
		EventType: EventPaymentSucceeded,
	})); !errors.Is(err, ErrPaidPeriodActive) {
		t.Fatalf("expected ErrPaidPeriodActive in memory, got %v", err)
	}
	renewed, _, err := svc.VerifyAndHandleWebhook(context.Background(), signedInput("midtrans", "memory-period-secret", now.Unix(), WebhookEvent{
		EventID: "evt-mem-period-renew", CheckoutID: renewalChk.CheckoutID, AccountID: account,
		PlanCode: PlanGalaxyPremiumAnnual, Currency: "IDR", AmountMinor: 790000, PaymentMethod: "QRIS",
		EventType: EventRenewalSucceeded,
	}))
	if err != nil || !renewed.CurrentPeriodEnd.Equal(initialEnd.AddDate(1, 0, 0)) || len(renewed.Invoices) != 2 {
		t.Fatalf("memory renewal failed to preserve period: err=%v sub=%+v", err, renewed)
	}
}

func TestWebhookDecodeErrorDoesNotLeakInternalDetails(t *testing.T) {
	now := time.Date(2026, 12, 24, 7, 0, 0, 0, time.UTC)
	svc := NewService(false)
	svc.SetClockForTest(func() time.Time { return now })
	svc.SetWebhookSecrets(map[string]string{ProviderMidtrans: "decode-secret"})

	raw := []byte(`{"eventId":"evt-bad","accountId":"parent-1","eventType":"PAYMENT_SUCCEEDED","unknownInternalField":"secret-detail"}`)
	in := VerifiedWebhookInput{
		Provider:        ProviderMidtrans,
		TimestampHeader: fmt.Sprintf("%d", now.Unix()),
		SignatureHeader: "sha256=" + SignWebhookPayload("decode-secret", now.Unix(), raw),
		RawBody:         raw,
	}
	_, _, err := svc.VerifyAndHandleWebhook(context.Background(), in)
	if !errors.Is(err, ErrInvalidWebhook) {
		t.Fatalf("expected ErrInvalidWebhook, got %v", err)
	}
	if err.Error() != ErrInvalidWebhook.Error() {
		t.Fatalf("webhook decode error leaked internal details: %q", err.Error())
	}
}

func TestMemoryExpiredEventPlanMismatchAndCrossProviderSwitchRejected(t *testing.T) {
	now := time.Date(2026, 12, 24, 8, 0, 0, 0, time.UTC)
	svc := NewService(true)
	svc.SetClockForTest(func() time.Time { return now })
	svc.SetWebhookSecrets(map[string]string{ProviderMidtrans: "provider-secret"})

	account := "parent-provider-guard"
	chk, err := svc.CreateCheckout(account, "PARENT", PlanGalaxyPremiumAnnual, "IDR", "QRIS")
	if err != nil {
		t.Fatal(err)
	}
	sub, _, err := svc.VerifyAndHandleWebhook(context.Background(), signedInput("midtrans", "provider-secret", now.Unix(), WebhookEvent{
		EventID:       "evt-provider-start",
		CheckoutID:    chk.CheckoutID,
		AccountID:     account,
		PlanCode:      PlanGalaxyPremiumAnnual,
		Currency:      "IDR",
		AmountMinor:   790000,
		PaymentMethod: "QRIS",
		EventType:     EventPaymentSucceeded,
	}))
	if err != nil || sub.Status != StatusActive {
		t.Fatalf("activate: err=%v sub=%+v", err, sub)
	}

	// Same plan via Stripe (USD) is a cross-provider switch while paid time remains.
	if _, err := svc.CreateCheckout(account, "PARENT", PlanGalaxyPremiumAnnual, "USD", "STRIPE_CARD"); !errors.Is(err, ErrPlanChangeUnsupported) {
		t.Fatalf("expected cross-provider switch to be rejected with ErrPlanChangeUnsupported, got %v", err)
	}

	// SubscriptionExpired with a mismatched paid plan code must be rejected.
	now = sub.CurrentPeriodEnd.Add(time.Minute)
	svc.SetClockForTest(func() time.Time { return now })
	if _, _, err := svc.VerifyAndHandleWebhook(context.Background(), signedInput("midtrans", "provider-secret", now.Unix(), WebhookEvent{
		EventID:   "evt-provider-expire-wrong-plan",
		AccountID: account,
		PlanCode:  PlanGalaxyPremiumMonthly,
		EventType: EventSubscriptionExpired,
	})); !errors.Is(err, ErrWebhookMismatch) {
		t.Fatalf("expected ErrWebhookMismatch for expired event wrong plan, got %v", err)
	}

	// Matching plan (and FREE_EXPLORER or omitted) still expires cleanly.
	expired, _, err := svc.VerifyAndHandleWebhook(context.Background(), signedInput("midtrans", "provider-secret", now.Unix(), WebhookEvent{
		EventID:   "evt-provider-expire-right-plan",
		AccountID: account,
		PlanCode:  PlanGalaxyPremiumAnnual,
		EventType: EventSubscriptionExpired,
	}))
	if err != nil || expired.Status != StatusExpired || expired.PlanCode != PlanFreeExplorer {
		t.Fatalf("expected expiry with matching plan, err=%v sub=%+v", err, expired)
	}

	// Once locally EXPIRED, a duplicate expiry event carrying the original paid
	// plan code is acknowledged idempotently instead of failing plan mismatch.
	idempotent, _, err := svc.VerifyAndHandleWebhook(context.Background(), signedInput("midtrans", "provider-secret", now.Unix(), WebhookEvent{
		EventID:   "evt-provider-expire-after-local-expiry",
		AccountID: account,
		PlanCode:  PlanGalaxyPremiumAnnual,
		EventType: EventSubscriptionExpired,
	}))
	if err != nil || idempotent.Status != StatusExpired || idempotent.PlanCode != PlanFreeExplorer {
		t.Fatalf("expected idempotent expiry after local expiry, err=%v sub=%+v", err, idempotent)
	}
}

func TestMemoryCancelClearsGraceAndAllowsExpiredWebhook(t *testing.T) {
	now := time.Date(2026, 12, 24, 9, 0, 0, 0, time.UTC)
	svc := NewService(true)
	svc.SetClockForTest(func() time.Time { return now })
	svc.SetWebhookSecrets(map[string]string{ProviderMidtrans: "cancel-grace-secret"})

	account := "parent-cancel-grace"
	chk, err := svc.CreateCheckout(account, "PARENT", PlanGalaxyPremiumMonthly, "IDR", "QRIS")
	if err != nil {
		t.Fatal(err)
	}
	active, _, err := svc.VerifyAndHandleWebhook(context.Background(), signedInput("midtrans", "cancel-grace-secret", now.Unix(), WebhookEvent{
		EventID: "evt-cancel-grace-pay", CheckoutID: chk.CheckoutID, AccountID: account,
		PlanCode: PlanGalaxyPremiumMonthly, Currency: "IDR", AmountMinor: 99000, PaymentMethod: "QRIS",
		EventType: EventPaymentSucceeded,
	}))
	if err != nil || active.Status != StatusActive {
		t.Fatalf("activate: err=%v sub=%+v", err, active)
	}

	now = active.CurrentPeriodEnd.Add(-time.Hour)
	svc.SetClockForTest(func() time.Time { return now })
	renewalChk, err := svc.CreateCheckout(account, "PARENT", PlanGalaxyPremiumMonthly, "IDR", "QRIS")
	if err != nil {
		t.Fatal(err)
	}
	grace, _, err := svc.VerifyAndHandleWebhook(context.Background(), signedInput("midtrans", "cancel-grace-secret", now.Unix(), WebhookEvent{
		EventID: "evt-cancel-grace-rf", CheckoutID: renewalChk.CheckoutID, AccountID: account,
		PlanCode: PlanGalaxyPremiumMonthly, Currency: "IDR", AmountMinor: 99000, PaymentMethod: "QRIS",
		EventType: EventRenewalFailed,
	}))
	if err != nil || grace.Status != StatusGracePeriod || grace.GraceUntil == nil {
		t.Fatalf("expected grace period, err=%v sub=%+v", err, grace)
	}
	formerGrace := *grace.GraceUntil

	cancelled, err := svc.SetAutoRenew(account, "PARENT", false)
	if err != nil || cancelled.Status != StatusCancelled || !cancelled.CancelAtPeriodEnd || cancelled.GraceUntil != nil {
		t.Fatalf("in-memory cancellation must clear graceUntil: err=%v sub=%+v", err, cancelled)
	}

	now = active.CurrentPeriodEnd.Add(time.Minute)
	if !now.Before(formerGrace) {
		t.Fatalf("test clock must remain before former grace deadline %v", formerGrace)
	}
	svc.SetClockForTest(func() time.Time { return now })
	expired, _, err := svc.VerifyAndHandleWebhook(context.Background(), signedInput("midtrans", "cancel-grace-secret", now.Unix(), WebhookEvent{
		EventID:   "evt-cancel-grace-expired",
		AccountID: account,
		PlanCode:  PlanGalaxyPremiumMonthly,
		EventType: EventSubscriptionExpired,
	}))
	if err != nil || expired.Status != StatusExpired || expired.PlanCode != PlanFreeExplorer {
		t.Fatalf("subsequent expiry after cancelled grace must succeed, err=%v sub=%+v", err, expired)
	}
}
