package observability

import (
	"regexp"
	"sort"
	"strings"
)

var (
	dsnPasswordRe = regexp.MustCompile(`(?i)\b(postgres(?:ql)?|rediss?|amqp|mysql)://([^:\s/@]+):([^@\s/]+)@`)
	jwtRe         = regexp.MustCompile(`\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b`)
	authSchemeRe  = regexp.MustCompile(`(?i)\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{6,}`)
	cookieHdrRe   = regexp.MustCompile(`(?i)\b(Set-Cookie|Cookie)\s*:\s*[^\r\n]+`)
	namedCookieRe = regexp.MustCompile(`(?i)\b(pl_access|pl_refresh|session_id|sessionid|csrf_token|xsrf-token)=([^;\s,"'&]+)`)
	secretKVRe    = regexp.MustCompile(`(?i)\b(access_token|refresh_token|id_token|api_key|apikey|password|passwd|pwd|client_secret|secret|otp_code|otp|dev_code|devcode|token)=([^&\s;"',}]+)`)
	secretJSONRe  = regexp.MustCompile(`(?i)"(access_?token|refresh_?token|id_?token|api_?key|password|passwd|secret|otp_?code|otp|dev_?code|authorization|cookie|token)"\s*:\s*"([^"\\]*(?:\\.[^"\\]*)*)"`)
	emailRe       = regexp.MustCompile(`(?i)[a-z0-9._%+\-]+(?:@|%40)[a-z0-9.\-]+\.[a-z]{2,}`)

	uuidRe    = regexp.MustCompile(`(?i)\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b`)
	isoDateRe = regexp.MustCompile(`\b\d{4}-\d{2}-\d{2}(?:[T\s]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?\b`)
	ipv4Re    = regexp.MustCompile(`\b(?:25[0-5]|2[0-4]\d|1?\d?\d)(?:\.(?:25[0-5]|2[0-4]\d|1?\d?\d)){3}\b`)

	phoneCandidateRes = []*regexp.Regexp{
		// International / E.164 / URL-encoded '+' (%2B / %2b) with separators.
		regexp.MustCompile(`(?:%2[Bb]\d{1,3}|\(\+\d{1,3}\)[\s.\-()]?|\+\d{1,3}|00[\s.\-]?\d{1,3})(?:[\s.\-()]+\d+){1,5}`),
		// Compact international / URL-encoded '+' numbers.
		regexp.MustCompile(`(?:%2[Bb]|\+)\d{8,15}`),
		// Compact Indonesian mobile and country-code formats without '+'.
		regexp.MustCompile(`\b(?:08\d{8,11}|628\d{8,11}|0062\d{8,12})\b`),
		// Indonesian country code 62 without '+' using separators.
		regexp.MustCompile(`\b62(?:[\s.\-()]+\d+){2,5}`),
		// Indonesian local mobile/landline with separators or parentheses.
		regexp.MustCompile(`(?:\(?0\d{1,4}\)?)(?:[\s.\-()]+\d+){1,5}`),
		// General parenthesized area code formats, e.g. (021)555-1234 or (415) 555-0199.
		regexp.MustCompile(`\(\d{2,4}\)[\s.\-]?\d{2,4}[\s.\-]?\d{3,5}`),
		// Dashed/spaced/dotted 10-digit formats, e.g. 415-555-0199.
		regexp.MustCompile(`\b\d{3}[\s.\-]\d{3}[\s.\-]\d{4}\b`),
	}
)

type span struct {
	start int
	end   int
}

// ScrubPII applies best-effort, defense-in-depth redaction of common credentials,
// tokens, cookies, emails, and Indonesian/international phone numbers from text.
// It is not a guarantee of zero PII leakage (for example, arbitrary free-text names
// or novel secret formats outside these patterns are not detected).
func ScrubPII(input string) string {
	if input == "" {
		return ""
	}
	redacted := dsnPasswordRe.ReplaceAllString(input, "${1}://${2}:[REDACTED_SECRET]@")
	redacted = jwtRe.ReplaceAllString(redacted, "[REDACTED_TOKEN]")
	redacted = authSchemeRe.ReplaceAllString(redacted, "${1} [REDACTED_TOKEN]")
	redacted = cookieHdrRe.ReplaceAllString(redacted, "${1}: [REDACTED_COOKIE]")
	redacted = namedCookieRe.ReplaceAllString(redacted, "${1}=[REDACTED_COOKIE]")
	redacted = secretKVRe.ReplaceAllString(redacted, "${1}=[REDACTED_SECRET]")
	redacted = secretJSONRe.ReplaceAllString(redacted, `"${1}":"[REDACTED_SECRET]"`)
	redacted = emailRe.ReplaceAllString(redacted, "[REDACTED_EMAIL]")
	redacted = scrubPhones(redacted)
	return redacted
}

// ScrubRequestPath returns a scrubbed version of r.URL.Path.
// Callers must pass only r.URL.Path, never r.URL.RequestURI() or r.URL.RawQuery.
func ScrubRequestPath(rawPath string) string {
	return ScrubPII(rawPath)
}

func scrubPhones(s string) string {
	exclusions := collectExcludedSpans(s)
	var candidates []span

	for _, re := range phoneCandidateRes {
		matches := re.FindAllStringIndex(s, -1)
		for _, m := range matches {
			start, end := m[0], m[1]
			if !hasPhoneBoundaries(s, start, end) {
				continue
			}
			if overlapsAny(start, end, exclusions) {
				continue
			}
			digits := countPhoneDigits(s[start:end])
			if digits < 8 || digits > 15 {
				continue
			}
			candidates = append(candidates, span{start: start, end: end})
		}
	}

	if len(candidates) == 0 {
		return s
	}

	sort.Slice(candidates, func(i, j int) bool {
		if candidates[i].start != candidates[j].start {
			return candidates[i].start < candidates[j].start
		}
		return candidates[i].end > candidates[j].end
	})

	selected := make([]span, 0, len(candidates))
	lastEnd := -1
	for _, c := range candidates {
		if c.start < lastEnd {
			continue
		}
		selected = append(selected, c)
		lastEnd = c.end
	}

	var b strings.Builder
	b.Grow(len(s))
	cursor := 0
	for _, c := range selected {
		b.WriteString(s[cursor:c.start])
		b.WriteString("[REDACTED_PHONE]")
		cursor = c.end
	}
	b.WriteString(s[cursor:])
	return b.String()
}

func collectExcludedSpans(s string) []span {
	var spans []span
	for _, m := range uuidRe.FindAllStringIndex(s, -1) {
		spans = append(spans, span{start: m[0], end: m[1]})
	}
	for _, m := range isoDateRe.FindAllStringIndex(s, -1) {
		spans = append(spans, span{start: m[0], end: m[1]})
	}
	for _, m := range ipv4Re.FindAllStringIndex(s, -1) {
		start := m[0]
		if start > 0 && s[start-1] == '+' {
			continue
		}
		if start >= 3 && strings.EqualFold(s[start-3:start], "%2b") {
			continue
		}
		spans = append(spans, span{start: start, end: m[1]})
	}
	return spans
}

func hasPhoneBoundaries(s string, start, end int) bool {
	if start > 0 && isIdentByte(s[start-1]) {
		return false
	}
	if end < len(s) && isIdentByte(s[end]) {
		return false
	}
	return true
}

func isIdentByte(b byte) bool {
	return (b >= '0' && b <= '9') ||
		(b >= 'a' && b <= 'z') ||
		(b >= 'A' && b <= 'Z') ||
		b == '_'
}

func overlapsAny(start, end int, exclusions []span) bool {
	for _, ex := range exclusions {
		if start < ex.end && end > ex.start {
			return true
		}
	}
	return false
}

func countPhoneDigits(candidate string) int {
	start := 0
	if len(candidate) >= 3 && strings.EqualFold(candidate[:3], "%2b") {
		start = 3
	}
	count := 0
	for i := start; i < len(candidate); i++ {
		if candidate[i] >= '0' && candidate[i] <= '9' {
			count++
		}
	}
	return count
}
