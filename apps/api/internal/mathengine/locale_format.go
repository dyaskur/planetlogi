package mathengine

import "strings"

// formatLocaleDecimal formats a decimal number string for the locale.
// English keeps its existing dot form; Indonesian uses a decimal comma and
// drops insignificant trailing fractional zeros.
func formatLocaleDecimal(raw, locale string) string {
	s := strings.TrimSpace(raw)
	if locale != "id" {
		return s
	}
	if strings.Contains(s, ",") {
		return trimDecimalFraction(s, ",")
	}
	if strings.Count(s, ".") == 1 {
		return trimDecimalFraction(s, ".")
	}
	return s
}

func trimDecimalFraction(s, sep string) string {
	idx := strings.LastIndex(s, sep)
	intPart := s[:idx]
	frac := strings.TrimRight(s[idx+1:], "0")
	if frac == "" {
		return intPart
	}
	if sep == "." {
		sep = ","
	}
	return intPart + sep + frac
}

// trimTrailingDecimalZeros drops insignificant trailing fractional zeros from a
// dot-decimal number string (e.g. "7.0" -> "7", "23.90" -> "23.9").
func trimTrailingDecimalZeros(raw string) string {
	s := strings.TrimSpace(raw)
	if strings.Count(s, ".") != 1 {
		return s
	}
	idx := strings.LastIndex(s, ".")
	intPart := s[:idx]
	frac := strings.TrimRight(s[idx+1:], "0")
	if frac == "" {
		return intPart
	}
	return intPart + "." + frac
}
