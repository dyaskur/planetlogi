package observability

import (
	"crypto/subtle"
	"log/slog"
	"net"
	"net/http"
	"net/netip"
	"strings"
)

var defaultPrivatePrefixes = mustParsePrefixes([]string{
	"127.0.0.0/8",
	"::1/128",
	"10.0.0.0/8",
	"172.16.0.0/12",
	"192.168.0.0/16",
	"fc00::/7",
})

// MetricsAccessConfig configures defense-in-depth access restrictions for GET /metrics.
type MetricsAccessConfig struct {
	AppEnv       string
	BearerToken  string
	AllowedCIDRs []string
	Logger       *slog.Logger
}

// ParseCIDRList splits a comma-separated list of IP addresses or CIDR prefixes.
func ParseCIDRList(raw string) []string {
	if strings.TrimSpace(raw) == "" {
		return nil
	}
	parts := strings.Split(raw, ",")
	out := make([]string, 0, len(parts))
	for _, p := range parts {
		if trimmed := strings.TrimSpace(p); trimmed != "" {
			out = append(out, trimmed)
		}
	}
	return out
}

// ProtectMetrics guards /metrics with optional bearer auth, reverse-proxy header rejection
// in unauthenticated mode, and CIDR allowlisting (defaulting to private/loopback ranges in production).
func ProtectMetrics(cfg MetricsAccessConfig, next http.Handler) http.Handler {
	safeLogger := NewScrubbingLogger(cfg.Logger)
	explicitPrefixes, invalidConfig := parseAllowlist(cfg.AllowedCIDRs, safeLogger)
	isProd := strings.EqualFold(strings.TrimSpace(cfg.AppEnv), "production")
	token := strings.TrimSpace(cfg.BearerToken)

	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")

		if invalidConfig {
			writeMetricsError(w, http.StatusForbidden, "metrics access forbidden")
			return
		}

		if token != "" {
			if !hasValidBearerToken(r.Header.Get("Authorization"), token) {
				w.Header().Set("WWW-Authenticate", `Bearer realm="metrics"`)
				writeMetricsError(w, http.StatusUnauthorized, "metrics authentication required")
				return
			}
		} else if hasProxyHeaders(r) {
			writeMetricsError(w, http.StatusForbidden, "metrics access forbidden")
			return
		}

		if len(explicitPrefixes) > 0 {
			addr, ok := parsePeerAddr(r.RemoteAddr)
			if !ok || !addrInPrefixes(addr, explicitPrefixes) {
				writeMetricsError(w, http.StatusForbidden, "metrics access forbidden")
				return
			}
		} else if isProd && token == "" {
			addr, ok := parsePeerAddr(r.RemoteAddr)
			if !ok || !addrInPrefixes(addr, defaultPrivatePrefixes) {
				writeMetricsError(w, http.StatusForbidden, "metrics access forbidden")
				return
			}
		}

		next.ServeHTTP(w, r)
	})
}

func parseAllowlist(entries []string, logger *slog.Logger) ([]netip.Prefix, bool) {
	prefixes := make([]netip.Prefix, 0, len(entries))
	invalid := false
	for _, entry := range entries {
		trimmed := strings.TrimSpace(entry)
		if trimmed == "" {
			continue
		}
		if p, err := netip.ParsePrefix(trimmed); err == nil {
			prefixes = append(prefixes, netip.PrefixFrom(p.Addr().Unmap(), adjustedBits(p)))
			continue
		}
		if addr, err := netip.ParseAddr(trimmed); err == nil {
			unmapped := addr.Unmap()
			prefixes = append(prefixes, netip.PrefixFrom(unmapped, unmapped.BitLen()))
			continue
		}
		invalid = true
		logger.Error("invalid METRICS_ALLOWED_CIDRS entry; failing closed", "entry", trimmed)
	}
	return prefixes, invalid
}

func adjustedBits(p netip.Prefix) int {
	if p.Addr().Is4In6() {
		bits := p.Bits() - 96
		if bits < 0 {
			return 0
		}
		return bits
	}
	return p.Bits()
}

func mustParsePrefixes(raw []string) []netip.Prefix {
	out := make([]netip.Prefix, 0, len(raw))
	for _, entry := range raw {
		out = append(out, netip.MustParsePrefix(entry))
	}
	return out
}

func parsePeerAddr(remoteAddr string) (netip.Addr, bool) {
	raw := strings.TrimSpace(remoteAddr)
	if raw == "" {
		return netip.Addr{}, false
	}
	host := raw
	if h, _, err := net.SplitHostPort(raw); err == nil {
		host = h
	}
	addr, err := netip.ParseAddr(host)
	if err != nil {
		return netip.Addr{}, false
	}
	return addr.Unmap(), true
}

func addrInPrefixes(addr netip.Addr, prefixes []netip.Prefix) bool {
	for _, p := range prefixes {
		if p.Contains(addr) {
			return true
		}
	}
	return false
}

func hasProxyHeaders(r *http.Request) bool {
	for key := range r.Header {
		name := strings.ToLower(key)
		if strings.HasPrefix(name, "x-forwarded-") {
			return true
		}
		switch name {
		case "forwarded", "cf-connecting-ip", "via", "x-real-ip", "true-client-ip":
			return true
		}
	}
	return false
}

func hasValidBearerToken(authHeader, expected string) bool {
	parts := strings.Fields(authHeader)
	if len(parts) != 2 || !strings.EqualFold(parts[0], "bearer") {
		return false
	}
	got := []byte(parts[1])
	want := []byte(expected)
	return subtle.ConstantTimeCompare(got, want) == 1
}

func writeMetricsError(w http.ResponseWriter, status int, detail string) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_, _ = w.Write([]byte(`{"detail":"` + detail + `"}` + "\n"))
}
