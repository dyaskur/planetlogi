package observability

import (
	"bytes"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

type sampleLogValuer struct{ val string }

func (v sampleLogValuer) LogValue() slog.Value { return slog.StringValue(v.val) }

type sampleStruct struct {
	Email string
	Phone string
}

func TestScrubPIIPatterns(t *testing.T) {
	tests := []struct {
		name      string
		input     string
		forbidden []string
		wantToken string
	}{
		// Indonesian phone formats
		{"id local compact", "phone 081234567890", []string{"081234567890"}, "[REDACTED_PHONE]"},
		{"id local dashed", "phone 0812-3456-7890", []string{"0812-3456-7890", "3456-7890"}, "[REDACTED_PHONE]"},
		{"id local spaced", "phone 0812 3456 7890", []string{"0812 3456 7890"}, "[REDACTED_PHONE]"},
		{"id local dotted", "phone 0812.3456.7890", []string{"0812.3456.7890"}, "[REDACTED_PHONE]"},
		{"id e164 compact", "wa +6281234567890", []string{"+6281234567890", "81234567890"}, "[REDACTED_PHONE]"},
		{"id e164 spaced dashed", "wa +62 812-3456-7890", []string{"812-3456-7890", "+62"}, "[REDACTED_PHONE]"},
		{"id e164 dashed", "wa +62-812-3456-7890", []string{"812-3456-7890", "+62"}, "[REDACTED_PHONE]"},
		{"id paren country", "wa (+62) 812-3456-7890", []string{"812-3456-7890", "62"}, "[REDACTED_PHONE]"},
		{"id trunk zero", "wa +62 (0) 812 3456 7890", []string{"812 3456 7890", "62"}, "[REDACTED_PHONE]"},
		{"id 62 compact", "wa 6281234567890", []string{"6281234567890"}, "[REDACTED_PHONE]"},
		{"id 0062 compact", "wa 006281234567890", []string{"006281234567890"}, "[REDACTED_PHONE]"},
		{"id landline paren", "tel (021) 555-1234", []string{"(021)", "555-1234"}, "[REDACTED_PHONE]"},
		{"id landline dashed", "tel 021-5551234", []string{"021-5551234"}, "[REDACTED_PHONE]"},
		{"id landline e164", "tel +62 21 555 1234", []string{"555 1234", "+62"}, "[REDACTED_PHONE]"},
		{"id urlencoded plus", "q=/users?phone=%2B6281234567890", []string{"6281234567890", "%2B62"}, "[REDACTED_PHONE]"},
		{"id urlencoded plus path", "/phone/081234567890/verify", []string{"081234567890"}, "[REDACTED_PHONE]"},
		// International phone formats
		{"us paren", "call +1 (415) 555-0199", []string{"415", "555-0199"}, "[REDACTED_PHONE]"},
		{"us e164", "call +14155550199", []string{"4155550199"}, "[REDACTED_PHONE]"},
		{"uk spaced", "call +44 20 7946 0958", []string{"7946 0958", "+44"}, "[REDACTED_PHONE]"},
		{"sg spaced", "call +65 9123 4567", []string{"9123 4567", "+65"}, "[REDACTED_PHONE]"},
		{"au spaced", "call +61 412 345 678", []string{"412 345 678", "+61"}, "[REDACTED_PHONE]"},
		// Emails
		{"plain email", "login parent@example.com", []string{"parent@example.com"}, "[REDACTED_EMAIL]"},
		{"school email", "ibu.siti+g4@sdn1.sch.id", []string{"ibu.siti+g4@sdn1.sch.id"}, "[REDACTED_EMAIL]"},
		{"urlencoded email", "user=parent%40example.com", []string{"parent%40example.com"}, "[REDACTED_EMAIL]"},
		{"mailto email", "contact mailto:parent@example.com", []string{"parent@example.com"}, "[REDACTED_EMAIL]"},
		// Tokens, credentials, DSNs, and cookies
		{"jwt token", "tok eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcDEF123456789", []string{"eyJhbGciOiJIUzI1NiJ9"}, "[REDACTED_TOKEN]"},
		{"bearer header", "Authorization: Bearer super_secret_token_12345", []string{"super_secret_token_12345"}, "[REDACTED_TOKEN]"},
		{"basic header", "Authorization: Basic dXNlcjpwYXNzMTIz", []string{"dXNlcjpwYXNzMTIz"}, "[REDACTED_TOKEN]"},
		{"kv token password otp", "token=abc123&password=mySecret!&otp=482910", []string{"abc123", "mySecret!", "482910"}, "[REDACTED_SECRET]"},
		{"json sensitive fields", `{"accessToken":"tok-abc","password":"pw-xyz","otpCode":"654321"}`, []string{"tok-abc", "pw-xyz", "654321"}, "[REDACTED_SECRET]"},
		{"postgres dsn", "postgres://planetlogi:supersecret@db.internal:5432/planetlogi?sslmode=disable", []string{"supersecret"}, "[REDACTED_SECRET]"},
		{"redis dsn", "rediss://default:redissecret@cache.internal:6379/0", []string{"redissecret"}, "[REDACTED_SECRET]"},
		{"cookie header", "Cookie: pl_access=tok1; pl_refresh=tok2", []string{"tok1", "tok2"}, "[REDACTED_COOKIE]"},
		{"set-cookie header", "Set-Cookie: pl_access=tok1; HttpOnly; Secure", []string{"tok1"}, "[REDACTED_COOKIE]"},
		{"named cookie kv", "pl_access=ey_short_123; pl_refresh=rt_short_456", []string{"ey_short_123", "rt_short_456"}, "[REDACTED_COOKIE]"},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			got := ScrubPII(tc.input)
			for _, bad := range tc.forbidden {
				if strings.Contains(got, bad) {
					t.Fatalf("leaked %q in scrubbed output %q (input=%q)", bad, got, tc.input)
				}
			}
			if !strings.Contains(got, tc.wantToken) {
				t.Fatalf("expected token %q in %q (input=%q)", tc.wantToken, got, tc.input)
			}
		})
	}
}

func TestScrubPIIAvoidsFalsePositives(t *testing.T) {
	safeInputs := []string{
		"2026-12-23",
		"2026-12-23T15:32:07Z",
		"2026-12-23T15:32:07+07:00",
		"550e8400-e29b-41d4-a716-446655440000",
		"127.0.0.1",
		"192.168.1.100",
		"v1.27.5",
		"port 8080",
		"score 42 attempts 3",
		"postgres://planetlogi:[REDACTED_SECRET]@db.internal:5432/planetlogi",
	}
	for _, in := range safeInputs {
		if got := ScrubPII(in); got != in {
			t.Fatalf("false positive scrub: input=%q got=%q", in, got)
		}
	}
}

func TestScrubbingHandlerRedactsStructuredFieldsAndPreservesTypes(t *testing.T) {
	var buf bytes.Buffer
	base := slog.New(slog.NewJSONHandler(&buf, &slog.HandlerOptions{Level: slog.LevelDebug}))
	logger := NewScrubbingLogger(base).
		With("parent_email", "parent@example.com", "static_note", "call +62 812-3456-7890").
		WithGroup("req")

	// Idempotency check
	if NewScrubbingLogger(logger) != logger {
		t.Fatal("NewScrubbingLogger must be idempotent")
	}

	logger.Error("failed for ibu@sekolah.id",
		"phone", "081234567890",
		"password", "hunter2",
		"cookie", "pl_access=secretcookie",
		"otp_code", "123456",
		"full_name", "Budi Santoso",
		"authorization", "Bearer secret-jwt-value",
		"err", errors.New("connect postgres://user:dbpass@db:5432/app failed for +1 (415) 555-0199"),
		"valuer", sampleLogValuer{val: "child@example.com"},
		"payload", sampleStruct{Email: "a@b.co", Phone: "081299998888"},
		slog.Group("nested",
			"whatsapp", "+6281234567890",
			"note", "ok 2026-12-23",
		),
		"status", 500,
		"retry", true,
		"latency", 150*time.Millisecond,
		"ratio", 0.75,
	)

	raw := buf.String()
	for _, secret := range []string{
		"parent@example.com",
		"ibu@sekolah.id",
		"child@example.com",
		"a@b.co",
		"081234567890",
		"812-3456-7890",
		"081299998888",
		"555-0199",
		"hunter2",
		"secretcookie",
		"123456",
		"Budi Santoso",
		"secret-jwt-value",
		"dbpass",
	} {
		if strings.Contains(raw, secret) {
			t.Fatalf("secret/PII %q leaked in JSON log:\n%s", secret, raw)
		}
	}

	var decoded map[string]any
	if err := json.Unmarshal(buf.Bytes(), &decoded); err != nil {
		t.Fatalf("expected valid JSON log, got error %v: %s", err, raw)
	}
	if decoded["parent_email"] != "[REDACTED_EMAIL]" {
		t.Fatalf("expected redacted parent_email, got %v", decoded["parent_email"])
	}
	reqObj, ok := decoded["req"].(map[string]any)
	if !ok {
		t.Fatalf("expected nested req group, got %#v", decoded["req"])
	}
	if reqObj["status"] != float64(500) || reqObj["retry"] != true || reqObj["ratio"] != 0.75 {
		t.Fatalf("expected numeric/bool fields preserved, got %#v", reqObj)
	}
	nested, ok := reqObj["nested"].(map[string]any)
	if !ok || nested["whatsapp"] != "[REDACTED_PHONE]" || nested["note"] != "ok 2026-12-23" {
		t.Fatalf("unexpected nested group: %#v", reqObj["nested"])
	}
}

func TestProtectMetricsAccessMatrix(t *testing.T) {
	okHandler := http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte("ok"))
	})

	tests := []struct {
		name       string
		cfg        MetricsAccessConfig
		remoteAddr string
		headers    map[string]string
		wantStatus int
	}{
		{
			name:       "dev direct loopback allowed",
			cfg:        MetricsAccessConfig{AppEnv: "development"},
			remoteAddr: "127.0.0.1:40000",
			wantStatus: http.StatusOK,
		},
		{
			name:       "dev unauthenticated rejects X-Forwarded-For",
			cfg:        MetricsAccessConfig{AppEnv: "development"},
			remoteAddr: "127.0.0.1:40000",
			headers:    map[string]string{"X-Forwarded-For": "203.0.113.5"},
			wantStatus: http.StatusForbidden,
		},
		{
			name:       "prod direct loopback allowed",
			cfg:        MetricsAccessConfig{AppEnv: "production"},
			remoteAddr: "127.0.0.1:40000",
			wantStatus: http.StatusOK,
		},
		{
			name:       "prod direct ipv6 loopback allowed",
			cfg:        MetricsAccessConfig{AppEnv: "production"},
			remoteAddr: "[::1]:40000",
			wantStatus: http.StatusOK,
		},
		{
			name:       "prod direct docker bridge private ip allowed",
			cfg:        MetricsAccessConfig{AppEnv: "production"},
			remoteAddr: "172.18.0.5:40000",
			wantStatus: http.StatusOK,
		},
		{
			name:       "prod direct public ip denied",
			cfg:        MetricsAccessConfig{AppEnv: "production"},
			remoteAddr: "192.0.2.1:1234",
			wantStatus: http.StatusForbidden,
		},
		{
			name:       "prod unauthenticated rejects CF-Connecting-IP",
			cfg:        MetricsAccessConfig{AppEnv: "production"},
			remoteAddr: "127.0.0.1:40000",
			headers:    map[string]string{"CF-Connecting-IP": "198.51.100.2"},
			wantStatus: http.StatusForbidden,
		},
		{
			name:       "prod unauthenticated rejects Forwarded header",
			cfg:        MetricsAccessConfig{AppEnv: "production"},
			remoteAddr: "172.18.0.5:40000",
			headers:    map[string]string{"Forwarded": "for=198.51.100.2"},
			wantStatus: http.StatusForbidden,
		},
		{
			name:       "bearer token missing returns 401",
			cfg:        MetricsAccessConfig{AppEnv: "production", BearerToken: "scrape-secret"},
			remoteAddr: "127.0.0.1:40000",
			wantStatus: http.StatusUnauthorized,
		},
		{
			name:       "bearer token wrong returns 401",
			cfg:        MetricsAccessConfig{AppEnv: "production", BearerToken: "scrape-secret"},
			remoteAddr: "127.0.0.1:40000",
			headers:    map[string]string{"Authorization": "Bearer wrong"},
			wantStatus: http.StatusUnauthorized,
		},
		{
			name:       "bearer token valid allows request even with proxy header",
			cfg:        MetricsAccessConfig{AppEnv: "production", BearerToken: "scrape-secret"},
			remoteAddr: "192.0.2.1:1234",
			headers: map[string]string{
				"Authorization":   "Bearer scrape-secret",
				"X-Forwarded-For": "198.51.100.9",
			},
			wantStatus: http.StatusOK,
		},
		{
			name:       "explicit cidr blocks non-matching peer even with valid bearer token",
			cfg:        MetricsAccessConfig{AppEnv: "production", BearerToken: "scrape-secret", AllowedCIDRs: []string{"172.18.0.0/16"}},
			remoteAddr: "192.0.2.1:1234",
			headers:    map[string]string{"Authorization": "Bearer scrape-secret"},
			wantStatus: http.StatusForbidden,
		},
		{
			name:       "explicit cidr allows matching peer with valid bearer token",
			cfg:        MetricsAccessConfig{AppEnv: "production", BearerToken: "scrape-secret", AllowedCIDRs: []string{"172.18.0.0/16"}},
			remoteAddr: "172.18.0.9:1234",
			headers:    map[string]string{"Authorization": "Bearer scrape-secret"},
			wantStatus: http.StatusOK,
		},
		{
			name:       "invalid cidr fails closed",
			cfg:        MetricsAccessConfig{AppEnv: "development", AllowedCIDRs: []string{"not-a-cidr"}},
			remoteAddr: "127.0.0.1:40000",
			wantStatus: http.StatusForbidden,
		},
		{
			name:       "ipv4-mapped ipv6 matched against ipv4 cidr",
			cfg:        MetricsAccessConfig{AppEnv: "production", AllowedCIDRs: []string{"127.0.0.1"}},
			remoteAddr: "[::ffff:127.0.0.1]:50000",
			wantStatus: http.StatusOK,
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			h := ProtectMetrics(tc.cfg, okHandler)
			req := httptest.NewRequest(http.MethodGet, "/metrics", nil)
			req.RemoteAddr = tc.remoteAddr
			for k, v := range tc.headers {
				req.Header.Set(k, v)
			}
			rec := httptest.NewRecorder()
			h.ServeHTTP(rec, req)
			if rec.Code != tc.wantStatus {
				t.Fatalf("got status %d, want %d (body=%q)", rec.Code, tc.wantStatus, rec.Body.String())
			}
			if got := rec.Header().Get("Cache-Control"); got != "no-store" {
				t.Fatalf("expected Cache-Control: no-store, got %q", got)
			}
			if tc.wantStatus == http.StatusUnauthorized && rec.Header().Get("WWW-Authenticate") == "" {
				t.Fatal("expected WWW-Authenticate header on 401")
			}
		})
	}
}
