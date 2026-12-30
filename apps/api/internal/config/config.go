package config

import (
	"errors"
	"os"
	"strconv"
	"strings"
	"time"
)

const (
	DefaultDevAccessSecret  = "planetlogi-dev-access-secret-change-me"
	DefaultDevRefreshSecret = "planetlogi-dev-refresh-secret-change-me"
)

// Config holds all runtime settings for the PlanetLogi Go API and worker binaries.
// Every instance stays 100% stateless so multiple VPS nodes can run behind a load balancer.
type Config struct {
	AppEnv                     string
	APIPort                    string
	WebOrigin                  string
	ParentOrigin               string
	DigestUnsubscribeOrigin    string
	AllowedOrigins             []string
	PreviewAllowedOriginSuffix string
	CookieDomain               string
	CookieSecure               bool
	CookieSameSite             string
	DatabaseURL                string
	RedisAddr                  string
	RedisPassword              string
	RedisDB                    int
	JWTAccessSecret            string
	JWTRefreshSecret           string
	JWTAccessTTL               time.Duration
	JWTRefreshTTL              time.Duration
	OTPDevEcho                 bool
	BillingEnabled             bool
	// SuperNovaEnforceOpen enforces the ranked Mon-Sat 06:00-22:00 window
	// server-side. Only demos/tests may disable it.
	SuperNovaEnforceOpen   bool
	ElevenLabsAPIKey       string
	ElevenLabsVoiceID      string
	ElevenLabsVoiceIDEn    string
	ElevenLabsVoiceIDId    string
	ElevenLabsModelID      string
	ElevenLabsOutputFormat string
	ElevenLabsBaseURL      string
	TTSPublicBaseURL       string
}

func Load() Config {
	appEnv := getEnv("APP_ENV", "development")
	isProd := strings.EqualFold(appEnv, "production")
	webOrigin := getEnv("WEB_ORIGIN", "http://localhost:5173")
	defaultOrigins := webOrigin
	if !isProd {
		devOriginList := []string{webOrigin}
		addDevOrigin := func(origin string) {
			trimmed := strings.TrimSpace(origin)
			if trimmed == "" {
				return
			}
			for _, existing := range devOriginList {
				if strings.EqualFold(existing, trimmed) {
					return
				}
			}
			devOriginList = append(devOriginList, trimmed)
		}
		addDevOrigin(getEnv("ADMIN_ORIGIN", "http://127.0.0.1:5174"))
		addDevOrigin(getEnv("PUBLIC_ORIGIN", "http://public.localhost:5175"))
		addDevOrigin(getEnv("STUDENT_ORIGIN", "http://learn.localhost:5176"))
		addDevOrigin(getEnv("PARENT_ORIGIN", "http://parent.localhost:5177"))
		addDevOrigin(getEnv("TEACHER_ORIGIN", "http://teacher.localhost:5178"))
		defaultOrigins = strings.Join(devOriginList, ",")
	}
	originsRaw := getEnv("ALLOWED_ORIGINS", defaultOrigins)
	origins := make([]string, 0)
	for _, o := range strings.Split(originsRaw, ",") {
		trimmed := strings.TrimSpace(o)
		if trimmed != "" {
			origins = append(origins, trimmed)
		}
	}

	return Config{
		AppEnv:                     appEnv,
		APIPort:                    getEnv("API_PORT", "8080"),
		WebOrigin:                  webOrigin,
		ParentOrigin:               strings.TrimSpace(getEnv("PARENT_ORIGIN", "")),
		DigestUnsubscribeOrigin:    strings.TrimSpace(getEnv("DIGEST_UNSUBSCRIBE_ORIGIN", "")),
		AllowedOrigins:             origins,
		PreviewAllowedOriginSuffix: NormalizePreviewOriginSuffix(getEnv("PREVIEW_ALLOWED_ORIGIN_SUFFIX", "")),
		CookieDomain:               getEnv("COOKIE_DOMAIN", ""),
		CookieSecure:               getEnvBool("COOKIE_SECURE", isProd),
		CookieSameSite:             strings.ToLower(getEnv("COOKIE_SAME_SITE", "lax")),
		DatabaseURL:                getEnv("DATABASE_URL", "postgres://planetlogi:planetlogi_dev@localhost:5432/planetlogi?sslmode=disable"),
		RedisAddr:                  getEnv("REDIS_ADDR", "localhost:6379"),
		RedisPassword:              getEnv("REDIS_PASSWORD", ""),
		RedisDB:                    getEnvInt("REDIS_DB", 0),
		JWTAccessSecret:            getEnv("JWT_ACCESS_SECRET", DefaultDevAccessSecret),
		JWTRefreshSecret:           getEnv("JWT_REFRESH_SECRET", DefaultDevRefreshSecret),
		JWTAccessTTL:               time.Duration(getEnvInt("JWT_ACCESS_TTL_MIN", 15)) * time.Minute,
		JWTRefreshTTL:              time.Duration(getEnvInt("JWT_REFRESH_TTL_DAYS", 14)) * 24 * time.Hour,
		OTPDevEcho:                 getEnvBool("OTP_DEV_ECHO", false),
		BillingEnabled:             getEnvBool("BILLING_ENABLED", false),
		SuperNovaEnforceOpen:       getEnvBool("SUPERNOVA_ENFORCE_OPEN", true),
		ElevenLabsAPIKey:           getEnv("ELEVENLABS_API_KEY", ""),
		ElevenLabsVoiceID:          getEnv("ELEVENLABS_VOICE_ID", ""),
		ElevenLabsVoiceIDEn:        getEnv("ELEVENLABS_VOICE_ID_EN", ""),
		ElevenLabsVoiceIDId:        getEnv("ELEVENLABS_VOICE_ID_ID", ""),
		ElevenLabsModelID:          getEnv("ELEVENLABS_MODEL_ID", "eleven_v4_turbo"),
		ElevenLabsOutputFormat:     getEnv("ELEVENLABS_OUTPUT_FORMAT", "mp3_44100_128"),
		ElevenLabsBaseURL:          getEnv("ELEVENLABS_BASE_URL", "https://api.elevenlabs.io"),
		TTSPublicBaseURL:           getEnv("TTS_PUBLIC_BASE_URL", ""),
	}
}

// NormalizePreviewOriginSuffix trims whitespace, lowercases, and removes a leading dot.
func NormalizePreviewOriginSuffix(raw string) string {
	s := strings.ToLower(strings.TrimSpace(raw))
	s = strings.TrimPrefix(s, ".")
	return s
}

// ValidatePreviewOriginSuffix ensures an opt-in PR preview suffix cannot match
// broad shared hosting domains such as all of *.pages.dev.
func ValidatePreviewOriginSuffix(raw string) error {
	s := NormalizePreviewOriginSuffix(raw)
	if s == "" {
		return nil
	}
	if strings.Contains(s, "://") || strings.ContainsAny(s, "/*?:@# \t\r\n") {
		return errors.New("PREVIEW_ALLOWED_ORIGIN_SUFFIX must be a bare DNS hostname suffix without scheme, wildcard, or path")
	}
	labels := strings.Split(s, ".")
	if len(labels) < 2 {
		return errors.New("PREVIEW_ALLOWED_ORIGIN_SUFFIX must contain at least two DNS labels")
	}
	if s == "pages.dev" {
		return errors.New("PREVIEW_ALLOWED_ORIGIN_SUFFIX must be a project-specific subdomain under pages.dev, not bare pages.dev")
	}
	if strings.HasSuffix(s, ".pages.dev") && len(labels) < 3 {
		return errors.New("PREVIEW_ALLOWED_ORIGIN_SUFFIX must be a project-specific subdomain under pages.dev")
	}
	for _, label := range labels {
		if label == "" || label[0] == '-' || label[len(label)-1] == '-' {
			return errors.New("PREVIEW_ALLOWED_ORIGIN_SUFFIX contains an invalid DNS label")
		}
		for i := 0; i < len(label); i++ {
			ch := label[i]
			if !((ch >= 'a' && ch <= 'z') || (ch >= '0' && ch <= '9') || ch == '-') {
				return errors.New("PREVIEW_ALLOWED_ORIGIN_SUFFIX contains invalid hostname characters")
			}
		}
	}
	return nil
}

// ValidateForServer rejects insecure default or identical JWT secrets when running in production.
func (c Config) ValidateForServer() error {
	if c.BillingEnabled {
		return errors.New("BILLING_ENABLED must remain false until payment integration is ready")
	}
	if strings.EqualFold(c.CookieSameSite, "none") && !c.CookieSecure {
		return errors.New("COOKIE_SAME_SITE=none requires COOKIE_SECURE=true")
	}
	if err := ValidatePreviewOriginSuffix(c.PreviewAllowedOriginSuffix); err != nil {
		return err
	}
	if !strings.EqualFold(c.AppEnv, "production") {
		return nil
	}
	if c.JWTAccessSecret == "" || c.JWTAccessSecret == DefaultDevAccessSecret {
		return errors.New("production requires a non-default JWT_ACCESS_SECRET")
	}
	if c.JWTRefreshSecret == "" || c.JWTRefreshSecret == DefaultDevRefreshSecret {
		return errors.New("production requires a non-default JWT_REFRESH_SECRET")
	}
	if c.JWTAccessSecret == c.JWTRefreshSecret {
		return errors.New("production requires distinct JWT_ACCESS_SECRET and JWT_REFRESH_SECRET")
	}
	return nil
}

func getEnv(key, fallback string) string {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		return v
	}
	return fallback
}

func getEnvBool(key string, fallback bool) bool {
	v := strings.TrimSpace(os.Getenv(key))
	if v == "" {
		return fallback
	}
	b, err := strconv.ParseBool(v)
	if err != nil {
		return fallback
	}
	return b
}

func getEnvInt(key string, fallback int) int {
	v := strings.TrimSpace(os.Getenv(key))
	if v == "" {
		return fallback
	}
	n, err := strconv.Atoi(v)
	if err != nil {
		return fallback
	}
	return n
}
