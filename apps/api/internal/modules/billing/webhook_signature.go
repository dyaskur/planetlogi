package billing

import (
	"crypto/hmac"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"fmt"
	"strconv"
	"strings"
	"time"
)

const (
	MaxWebhookPastSkew   = 5 * time.Minute
	MaxWebhookFutureSkew = 1 * time.Minute
)

// SignWebhookPayload computes the lowercase hex HMAC-SHA256 signature over "<unixTs>.<rawBody>".
func SignWebhookPayload(secret string, timestamp int64, rawBody []byte) string {
	mac := hmac.New(sha256.New, []byte(secret))
	_, _ = fmt.Fprintf(mac, "%d.", timestamp)
	_, _ = mac.Write(rawBody)
	return hex.EncodeToString(mac.Sum(nil))
}

// FormatStripeSignatureHeader returns a Stripe-compatible "t=<unix>,v1=<hex>" signature header.
func FormatStripeSignatureHeader(secret string, timestamp int64, rawBody []byte) string {
	return fmt.Sprintf("t=%d,v1=%s", timestamp, SignWebhookPayload(secret, timestamp, rawBody))
}

// PayloadSHA256 returns the lowercase hex SHA-256 digest of a raw webhook body.
func PayloadSHA256(rawBody []byte) string {
	sum := sha256.Sum256(rawBody)
	return hex.EncodeToString(sum[:])
}

// VerifyWebhookSignature validates a provider webhook using constant-time HMAC-SHA256
// and strict timestamp skew enforcement. Fails closed if secret is unset.
func VerifyWebhookSignature(provider, secret string, now time.Time, timestampHeader, signatureHeader string, rawBody []byte) error {
	if strings.TrimSpace(secret) == "" {
		return ErrWebhookSecretNotConfigured
	}
	normProv, err := normalizeProvider(provider)
	if err != nil {
		return err
	}

	tsRaw := strings.TrimSpace(timestampHeader)
	candidates := make([]string, 0, 2)

	if normProv == ProviderStripe && strings.Contains(signatureHeader, "t=") && strings.Contains(signatureHeader, "v1=") {
		var stripeTS string
		for _, part := range strings.Split(signatureHeader, ",") {
			kv := strings.SplitN(strings.TrimSpace(part), "=", 2)
			if len(kv) != 2 {
				continue
			}
			k := strings.TrimSpace(kv[0])
			v := strings.TrimSpace(kv[1])
			switch k {
			case "t":
				stripeTS = v
			case "v1":
				if v != "" {
					candidates = append(candidates, v)
				}
			}
		}
		if stripeTS == "" || len(candidates) == 0 {
			return ErrInvalidWebhookSignature
		}
		tsRaw = stripeTS
	} else {
		sig := strings.TrimSpace(signatureHeader)
		sig = strings.TrimPrefix(sig, "sha256=")
		sig = strings.TrimPrefix(sig, "SHA256=")
		if sig == "" || tsRaw == "" {
			return ErrInvalidWebhookSignature
		}
		candidates = append(candidates, sig)
	}

	tsUnix, err := strconv.ParseInt(tsRaw, 10, 64)
	if err != nil || tsUnix <= 0 {
		return ErrInvalidWebhookSignature
	}
	ts := time.Unix(tsUnix, 0).UTC()
	nowUTC := now.UTC()
	if nowUTC.Sub(ts) > MaxWebhookPastSkew || ts.Sub(nowUTC) > MaxWebhookFutureSkew {
		return ErrWebhookTimestampExpired
	}

	expectedHex := SignWebhookPayload(secret, tsUnix, rawBody)
	expected, err := hex.DecodeString(expectedHex)
	if err != nil {
		return ErrInvalidWebhookSignature
	}

	for _, cand := range candidates {
		cand = strings.TrimPrefix(cand, "sha256=")
		cand = strings.TrimPrefix(cand, "SHA256=")
		provided, err := hex.DecodeString(cand)
		if err != nil || len(provided) != sha256.Size {
			continue
		}
		if subtle.ConstantTimeCompare(expected, provided) == 1 {
			return nil
		}
	}
	return ErrInvalidWebhookSignature
}
