package billing

import (
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
)

const (
	PlanFreeExplorer         = "FREE_EXPLORER"
	PlanGalaxyPremiumMonthly = "GALAXY_PREMIUM_MONTHLY"
	PlanGalaxyPremiumAnnual  = "GALAXY_PREMIUM_ANNUAL"
	PlanSchoolB2B            = "SCHOOL_B2B"

	ProviderMidtrans = "MIDTRANS"
	ProviderXendit   = "XENDIT"
	ProviderStripe   = "STRIPE"

	StatusFree        = "FREE"
	StatusActive      = "ACTIVE"
	StatusGracePeriod = "GRACE_PERIOD"
	StatusCancelled   = "CANCELLED"
	StatusExpired     = "EXPIRED"

	CheckoutPending   = "PENDING_PAYMENT"
	CheckoutPaid      = "PAID"
	CheckoutFailed    = "FAILED"
	CheckoutExpired   = "EXPIRED"
	CheckoutCancelled = "CANCELLED"

	EventPaymentSucceeded      = "PAYMENT_SUCCEEDED"
	EventPaymentFailed         = "PAYMENT_FAILED"
	EventRenewalSucceeded      = "RENEWAL_SUCCEEDED"
	EventRenewalFailed         = "RENEWAL_FAILED"
	EventSubscriptionCancelled = "SUBSCRIPTION_CANCELLED"
	EventSubscriptionExpired   = "SUBSCRIPTION_EXPIRED"

	GracePeriodDuration     = 7 * 24 * time.Hour
	CheckoutTTL             = 24 * time.Hour
	PrivacyJobLeaseDuration = 2 * time.Minute
	PrivacyJobMaxAttempts   = 5
	privacyJobRetryBase     = 30 * time.Second
	privacyJobRetryMax      = 10 * time.Minute

	PrivacyJobExport    = "EXPORT"
	PrivacyJobErasure   = "ERASURE"
	PrivacyJobPending   = "PENDING"
	PrivacyJobRunning   = "RUNNING"
	PrivacyJobCompleted = "COMPLETED"
	PrivacyJobFailed    = "FAILED"
)

var (
	ErrParentGateRequired         = errors.New("parent approval required: please ask a parent to manage subscriptions")
	ErrPlanNotFound               = errors.New("subscription plan not found")
	ErrInvalidCheckoutPlan        = errors.New("selected plan does not support paid checkout")
	ErrInvalidCurrency            = errors.New("unsupported currency")
	ErrInvalidPaymentMethod       = errors.New("unsupported payment method for plan and currency")
	ErrInvalidWebhook             = errors.New("webhook eventId, accountId, and eventType are required")
	ErrUnsupportedProvider        = errors.New("unsupported payment provider")
	ErrWebhookSecretNotConfigured = errors.New("webhook secret is not configured for provider")
	ErrInvalidWebhookSignature    = errors.New("invalid webhook signature")
	ErrWebhookTimestampExpired    = errors.New("webhook timestamp outside allowed skew window")
	ErrUnknownWebhookEvent        = errors.New("unknown or unsupported webhook event type")
	ErrUnknownCheckout            = errors.New("checkout transaction not found")
	ErrWebhookMismatch            = errors.New("webhook payload does not match server checkout or subscription")
	ErrCheckoutAlreadySettled     = errors.New("checkout transaction is already settled")
	ErrCheckoutExpired            = errors.New("checkout transaction has expired")
	ErrWebhookReplayConflict      = errors.New("webhook eventId was already processed with a different payload")
	ErrSubscriptionNotFound       = errors.New("subscription not found")
	ErrSubscriptionNotRenewable   = errors.New("subscription cannot be renewed in its current state")
	ErrPaidPeriodActive           = errors.New("account already has an active paid period")
	ErrPlanChangeUnsupported      = errors.New("plan changes during an active paid period are not supported")
	ErrUnauthorizedPrivacyAction  = errors.New("not authorized to access another account's privacy records")
	ErrAccountNotFound            = errors.New("account not found")
	ErrOTPRequired                = errors.New("valid parent OTP code is required for privacy export or erasure")
	ErrPrivacyStoreUnavailable    = errors.New("privacy store unavailable")
	ErrPrivacyVerification        = errors.New("privacy verification failed")
	ErrPrivacyJobNotFound         = errors.New("privacy job not found")
	ErrNoPrivacyJobAvailable      = errors.New("no privacy job available")
	ErrPrivacyLeaseLost           = errors.New("privacy job lease lost")
	ErrCacheInvalidationFailed    = errors.New("session or cache invalidation failed")
)

type PlanTier struct {
	Code           string   `json:"code"` // FREE_EXPLORER | GALAXY_PREMIUM_MONTHLY | GALAXY_PREMIUM_ANNUAL | SCHOOL_B2B
	Name           string   `json:"name"`
	Tagline        string   `json:"tagline"`
	PriceIDR       int64    `json:"priceIdr"`
	PriceUSD       float64  `json:"priceUsd"`
	BillingCycle   string   `json:"billingCycle"` // FREE | MONTHLY | ANNUAL | SCHOOL_ANNUAL
	PaymentMethods []string `json:"paymentMethods"`
	Features       []string `json:"features"`
	Recommended    bool     `json:"recommended"`
}

type InvoiceReceipt struct {
	ID            string    `json:"id"`
	PlanCode      string    `json:"planCode"`
	Provider      string    `json:"provider"` // MIDTRANS | XENDIT | STRIPE
	PaymentMethod string    `json:"paymentMethod"`
	Currency      string    `json:"currency"` // IDR | USD
	Amount        string    `json:"amount"`
	Status        string    `json:"status"` // PAID | REFUNDED | VOID
	IssuedAt      time.Time `json:"issuedAt"`
}

type Entitlements struct {
	BillingEnabled      bool   `json:"billingEnabled"`
	PlanCode            string `json:"planCode"`
	AllFeaturesUnlocked bool   `json:"allFeaturesUnlocked"`
	FullStories         bool   `json:"fullStories"`
	FullHotsAndQuiz     bool   `json:"fullHotsAndQuiz"`
	BrainGalaxyHours    string `json:"brainGalaxyHours"` // 08:00-20:00 | 08:00-18:00
}

type SubscriptionView struct {
	AccountID         string           `json:"accountId"`
	BillingEnabled    bool             `json:"billingEnabled"`
	PlanCode          string           `json:"planCode"`
	PlanName          string           `json:"planName"`
	Status            string           `json:"status"` // FREE | ACTIVE | GRACE_PERIOD | CANCELLED | EXPIRED
	AutoRenew         bool             `json:"autoRenew"`
	CancelAtPeriodEnd bool             `json:"cancelAtPeriodEnd,omitempty"`
	CurrentPeriodEnd  time.Time        `json:"currentPeriodEnd"`
	GraceUntil        *time.Time       `json:"graceUntil,omitempty"`
	Entitlements      Entitlements     `json:"entitlements"`
	Invoices          []InvoiceReceipt `json:"invoices"`
}

type CheckoutSession struct {
	CheckoutID    string    `json:"checkoutId"`
	Provider      string    `json:"provider"`
	PaymentMethod string    `json:"paymentMethod"`
	Currency      string    `json:"currency"`
	AmountMinor   int64     `json:"amountMinor,omitempty"`
	AmountDisplay string    `json:"amountDisplay"`
	SandboxURL    string    `json:"sandboxUrl"`
	Status        string    `json:"status"`
	ExpiresAt     time.Time `json:"expiresAt,omitempty"`
}

type WebhookEvent struct {
	EventID       string `json:"eventId"`
	CheckoutID    string `json:"checkoutId,omitempty"`
	AccountID     string `json:"accountId"`
	PlanCode      string `json:"planCode,omitempty"`
	Currency      string `json:"currency,omitempty"`
	AmountMinor   int64  `json:"amountMinor,omitempty"`
	PaymentMethod string `json:"paymentMethod,omitempty"`
	EventType     string `json:"eventType"`
	ExternalRef   string `json:"externalRef,omitempty"`
}

type VerifiedWebhookInput struct {
	Provider        string
	TimestampHeader string
	SignatureHeader string
	StripeSignature string
	RawBody         []byte
}

type RetentionRule struct {
	Store         string `json:"store"`
	Action        string `json:"action"`
	RetentionDays int    `json:"retentionDays"`
	Basis         string `json:"basis"`
}

type StoreProof struct {
	Store             string `json:"store"`
	Action            string `json:"action"`
	DeletedCount      int64  `json:"deletedCount"`
	AnonymizedCount   int64  `json:"anonymizedCount"`
	InvalidatedCount  int64  `json:"invalidatedCount"`
	RemainingPIICount int64  `json:"remainingPiiCount"`
	Verified          bool   `json:"verified"`
}

type PrivacyJob struct {
	ID              string                   `json:"id"`
	JobType         string                   `json:"jobType"` // EXPORT | ERASURE
	AccountIDHash   string                   `json:"accountIdHash"`
	RequestedByRole string                   `json:"requestedByRole"`
	Status          string                   `json:"status"` // PENDING | RUNNING | COMPLETED | FAILED
	RetentionPolicy map[string]RetentionRule `json:"retentionPolicy"`
	StoreProofs     []StoreProof             `json:"storeProofs"`
	Summary         map[string]any           `json:"summary"`
	ErrorMessage    string                   `json:"errorMessage,omitempty"`
	RequestedAt     time.Time                `json:"requestedAt"`
	StartedAt       *time.Time               `json:"startedAt,omitempty"`
	CompletedAt     *time.Time               `json:"completedAt,omitempty"`
}

type PrivacyExportRequest struct {
	TargetAccountID string `json:"targetAccountId,omitempty"`
	OTPCode         string `json:"otpCode,omitempty"`
}

type ErasureRequest struct {
	TargetAccountID string `json:"targetAccountId,omitempty"`
	OTPCode         string `json:"otpCode,omitempty"`
}

type ClaimedPrivacyJob struct {
	JobID      string
	JobType    string
	AccountID  string
	LeaseOwner string
	Attempts   int
}

type PrivacyExportBundle struct {
	JobID           string                   `json:"jobId,omitempty"`
	AccountID       string                   `json:"accountId"`
	ExportedAt      time.Time                `json:"exportedAt"`
	PlanCode        string                   `json:"planCode"`
	InvoiceCount    int                      `json:"invoiceCount"`
	PIIStatus       string                   `json:"piiStatus"` // MASKED_ON_PUBLIC_SURFACES
	Account         map[string]any           `json:"account,omitempty"`
	Children        []map[string]any         `json:"children,omitempty"`
	LearningRecords map[string]any           `json:"learningRecords,omitempty"`
	StateStores     map[string]any           `json:"stateStores,omitempty"`
	Economy         map[string]any           `json:"economy,omitempty"`
	Billing         map[string]any           `json:"billing,omitempty"`
	AuditLogs       []map[string]any         `json:"auditLogs,omitempty"`
	Helpdesk        map[string]any           `json:"helpdesk,omitempty"`
	RetentionPolicy map[string]RetentionRule `json:"retentionPolicy,omitempty"`
	StoreCounts     map[string]int64         `json:"storeCounts,omitempty"`
}

type ErasureReceipt struct {
	JobID           string                   `json:"jobId,omitempty"`
	AccountID       string                   `json:"accountId"`
	Status          string                   `json:"status,omitempty"`
	Purged          bool                     `json:"purged"`
	PurgedAt        time.Time                `json:"purgedAt"`
	RetainedPII     int                      `json:"retainedPii"`
	StoreProofs     []StoreProof             `json:"storeProofs,omitempty"`
	RetentionPolicy map[string]RetentionRule `json:"retentionPolicy,omitempty"`
	Summary         map[string]any           `json:"summary,omitempty"`
}

func defaultPlans(locale string) []PlanTier {
	return []PlanTier{
		{
			Code:           PlanFreeExplorer,
			Name:           mathengine.LocaleText{EN: "Free Explorer", ID: "Penjelajah Gratis"}.For(locale),
			Tagline:        mathengine.LocaleText{EN: "Start learning Grades 1–6 math with Daily Orbit & Opening Stories", ID: "Mulai belajar matematika Kelas 1–6 dengan Orbit Harian & Cerita Pembuka"}.For(locale),
			PriceIDR:       0,
			PriceUSD:       0,
			BillingCycle:   "FREE",
			PaymentMethods: []string{"NONE"},
			Features: []string{
				mathengine.LocaleText{EN: "Daily Orbit 10-question mission", ID: "Misi Orbit Harian 10 soal"}.For(locale),
				mathengine.LocaleText{EN: "Core Galaxy Training skills", ID: "Latihan inti Galaxy Training"}.For(locale),
				mathengine.LocaleText{EN: "Free Opening Chapter for all 6 Grade Planets", ID: "Bab Pembuka gratis untuk 6 Planet Kelas"}.For(locale),
			},
		},
		{
			Code:           PlanGalaxyPremiumMonthly,
			Name:           mathengine.LocaleText{EN: "Galaxy Premium Monthly", ID: "Galaxy Premium Bulanan"}.For(locale),
			Tagline:        mathengine.LocaleText{EN: "Full Space Academy, HOTS Wheel, AstroQuiz & Brain Galaxy", ID: "Akses penuh Akademi Antariksa, Roda HOTS, AstroQuiz & Galaksi Otak"}.For(locale),
			PriceIDR:       99000,
			PriceUSD:       9.99,
			BillingCycle:   "MONTHLY",
			PaymentMethods: []string{"QRIS", "VIRTUAL_ACCOUNT", "EWALLET_ID", "STRIPE_CARD"},
			Features: []string{
				mathengine.LocaleText{EN: "All 6 Curricula + HOTS Problem Solving Wheel", ID: "Semua 6 Kurikulum + Roda Pemecahan Masalah HOTS"}.For(locale),
				mathengine.LocaleText{EN: "Unlimited Space Academy & Printable AstroQuiz", ID: "Akademi Antariksa & AstroQuiz Cetak tanpa batas"}.For(locale),
				mathengine.LocaleText{EN: "Brain Galaxy 08:00–20:00 (25-min healthy cap)", ID: "Galaksi Otak 08.00–20.00 (batas sehat 25 menit)"}.For(locale),
			},
		},
		{
			Code:           PlanGalaxyPremiumAnnual,
			Name:           mathengine.LocaleText{EN: "Galaxy Premium Annual", ID: "Galaxy Premium Tahunan"}.For(locale),
			Tagline:        mathengine.LocaleText{EN: "Annual plan for families", ID: "Paket tahunan untuk keluarga"}.For(locale),
			PriceIDR:       790000,
			PriceUSD:       79.00,
			BillingCycle:   "ANNUAL",
			PaymentMethods: []string{"QRIS", "VIRTUAL_ACCOUNT", "EWALLET_ID", "STRIPE_CARD"},
			Recommended:    true,
			Features: []string{
				mathengine.LocaleText{EN: "Everything in Galaxy Premium Monthly", ID: "Semua fitur Galaxy Premium Bulanan"}.For(locale),
				mathengine.LocaleText{EN: "Parent Mission Control + Custom Revision Builder", ID: "Kontrol Misi Orang Tua + Pembuat Tugas Khusus"}.For(locale),
				mathengine.LocaleText{EN: "Priority Bilingual Support (EN & ID)", ID: "Dukungan Prioritas Bilingual (EN & ID)"}.For(locale),
			},
		},
		{
			Code:           PlanSchoolB2B,
			Name:           mathengine.LocaleText{EN: "School Galaxy License", ID: "Lisensi Sekolah Galaksi"}.For(locale),
			Tagline:        mathengine.LocaleText{EN: "For elementary schools: Teacher Portal, CSV Roster & Auto-Promotion", ID: "Untuk sekolah SD: Portal Guru, Impor CSV & Kenaikan Kelas Otomatis"}.For(locale),
			PriceIDR:       3500000,
			PriceUSD:       299.00,
			BillingCycle:   "SCHOOL_ANNUAL",
			PaymentMethods: []string{"VIRTUAL_ACCOUNT", "INVOICE_BANK", "STRIPE_CARD"},
			Features: []string{
				mathengine.LocaleText{EN: "Teacher Portal, Class Heatmaps & Bulk Assignments", ID: "Portal Guru, Peta Penguasaan & Tugas Massal"}.For(locale),
				mathengine.LocaleText{EN: "Up to 500 students + July 1 automatic rollover", ID: "Hingga 500 siswa + kenaikan kelas otomatis 1 Juli"}.For(locale),
			},
		},
	}
}

func planNameForLocale(planCode, locale string) string {
	for _, p := range defaultPlans(locale) {
		if p.Code == planCode {
			return p.Name
		}
	}
	return planCode
}

func normalizeProvider(raw string) (string, error) {
	switch strings.ToUpper(strings.TrimSpace(raw)) {
	case ProviderMidtrans:
		return ProviderMidtrans, nil
	case ProviderXendit:
		return ProviderXendit, nil
	case ProviderStripe:
		return ProviderStripe, nil
	default:
		return "", ErrUnsupportedProvider
	}
}

func normalizeCurrency(raw string) (string, error) {
	switch strings.ToUpper(strings.TrimSpace(raw)) {
	case "IDR":
		return "IDR", nil
	case "USD":
		return "USD", nil
	default:
		return "", ErrInvalidCurrency
	}
}

func isValidPaidPlan(planCode string) (bool, error) {
	switch planCode {
	case PlanFreeExplorer:
		return false, ErrInvalidCheckoutPlan
	case PlanGalaxyPremiumMonthly, PlanGalaxyPremiumAnnual, PlanSchoolB2B:
		return true, nil
	default:
		return false, ErrPlanNotFound
	}
}

// planPriceMinor returns the server-authoritative price in smallest currency unit
// (whole Rupiah for IDR, cents for USD) and a formatted display label.
func planPriceMinor(planCode, currency string) (int64, string, error) {
	if _, err := isValidPaidPlan(planCode); err != nil {
		return 0, "", err
	}
	cur, err := normalizeCurrency(currency)
	if err != nil {
		return 0, "", err
	}
	var amount int64
	switch planCode {
	case PlanGalaxyPremiumMonthly:
		if cur == "IDR" {
			amount = 99000
		} else {
			amount = 999
		}
	case PlanGalaxyPremiumAnnual:
		if cur == "IDR" {
			amount = 790000
		} else {
			amount = 7900
		}
	case PlanSchoolB2B:
		if cur == "IDR" {
			amount = 3500000
		} else {
			amount = 29900
		}
	}
	return amount, formatAmountDisplay(cur, amount), nil
}

func formatAmountDisplay(currency string, amountMinor int64) string {
	if currency == "IDR" {
		s := fmt.Sprintf("%d", amountMinor)
		n := len(s)
		if n <= 3 {
			return "Rp " + s
		}
		var b strings.Builder
		b.WriteString("Rp ")
		rem := n % 3
		if rem > 0 {
			b.WriteString(s[:rem])
			if n > rem {
				b.WriteByte('.')
			}
		}
		for i := rem; i < n; i += 3 {
			if i > rem {
				b.WriteByte('.')
			}
			b.WriteString(s[i : i+3])
		}
		return b.String()
	}
	return fmt.Sprintf("$%d.%02d", amountMinor/100, amountMinor%100)
}

func resolveProviderAndMethod(planCode, currency, providerHint, paymentMethod string) (string, string, error) {
	cur, err := normalizeCurrency(currency)
	if err != nil {
		return "", "", err
	}
	pm := strings.ToUpper(strings.TrimSpace(paymentMethod))
	provHint := strings.ToUpper(strings.TrimSpace(providerHint))
	if pm == "" {
		if cur == "IDR" {
			pm = "QRIS"
		} else {
			pm = "STRIPE_CARD"
		}
	}
	if cur == "IDR" {
		switch pm {
		case "QRIS", "VIRTUAL_ACCOUNT", "EWALLET_ID":
		case "XENDIT_QRIS", "XENDIT_VA", "XENDIT_EWALLET":
			provHint = ProviderXendit
		case "INVOICE_BANK":
			if planCode != PlanSchoolB2B {
				return "", "", ErrInvalidPaymentMethod
			}
		default:
			return "", "", ErrInvalidPaymentMethod
		}
		if provHint == ProviderXendit {
			return ProviderXendit, pm, nil
		}
		if provHint != "" && provHint != ProviderMidtrans {
			return "", "", ErrInvalidPaymentMethod
		}
		return ProviderMidtrans, pm, nil
	}
	// USD supports Stripe only.
	if pm != "STRIPE_CARD" {
		return "", "", ErrInvalidPaymentMethod
	}
	if provHint != "" && provHint != ProviderStripe {
		return "", "", ErrInvalidPaymentMethod
	}
	return ProviderStripe, pm, nil
}

func validateWebhookPaymentMethod(provider, planCode, currency, paymentMethod string) error {
	pm := strings.ToUpper(strings.TrimSpace(paymentMethod))
	if pm == "" {
		return ErrWebhookMismatch
	}
	cur, err := normalizeCurrency(currency)
	if err != nil {
		return ErrWebhookMismatch
	}
	if cur == "IDR" {
		if provider != ProviderMidtrans && provider != ProviderXendit {
			return ErrWebhookMismatch
		}
		switch pm {
		case "QRIS", "VIRTUAL_ACCOUNT", "EWALLET_ID":
			return nil
		case "XENDIT_QRIS", "XENDIT_VA", "XENDIT_EWALLET":
			if provider != ProviderXendit {
				return ErrWebhookMismatch
			}
			return nil
		case "INVOICE_BANK":
			if planCode != PlanSchoolB2B {
				return ErrWebhookMismatch
			}
			return nil
		default:
			return ErrWebhookMismatch
		}
	}
	if provider != ProviderStripe || pm != "STRIPE_CARD" {
		return ErrWebhookMismatch
	}
	return nil
}

func nextPeriodEnd(from time.Time, planCode string) time.Time {
	t := from.UTC()
	if strings.Contains(planCode, "ANNUAL") || planCode == PlanSchoolB2B {
		return t.AddDate(1, 0, 0)
	}
	return t.AddDate(0, 1, 0)
}

func randomPrefixedID(prefix string, numBytes int) (string, error) {
	buf := make([]byte, numBytes)
	if _, err := rand.Read(buf); err != nil {
		return "", err
	}
	return prefix + hex.EncodeToString(buf), nil
}
