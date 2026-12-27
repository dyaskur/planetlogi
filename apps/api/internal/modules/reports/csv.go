package reports

import (
	"bytes"
	"encoding/csv"
	"fmt"
	"strings"
	"unicode"
	"unicode/utf8"
)

// utf8BOM enables spreadsheet apps (Excel, Numbers, Google Sheets) to decode
// UTF-8 bilingual English/Indonesian text reliably.
const utf8BOM = "\xEF\xBB\xBF"

func isCSVFormulaTrigger(r rune) bool {
	switch r {
	case '=', '+', '-', '@', '\t', '\r', '\n',
		'＝', '＋', '－', '＠', '−':
		return true
	}
	return false
}

// csvSafeCell neutralizes spreadsheet formula injection (OWASP CSV injection)
// while preserving normal text. RFC 4180 quoting/escaping is handled by encoding/csv.
func csvSafeCell(value string) string {
	if value == "" {
		return ""
	}
	first, _ := utf8.DecodeRuneInString(value)
	if isCSVFormulaTrigger(first) {
		return "'" + value
	}
	trimmed := strings.TrimLeftFunc(value, func(r rune) bool {
		return unicode.IsSpace(r) || unicode.IsControl(r) || unicode.Is(unicode.Cf, r)
	})
	if trimmed != "" {
		tf, _ := utf8.DecodeRuneInString(trimmed)
		if isCSVFormulaTrigger(tf) {
			return "'" + value
		}
	}
	return value
}

func writeCSV(headers []string, rows [][]string) ([]byte, error) {
	var buf bytes.Buffer
	buf.WriteString(utf8BOM)

	w := csv.NewWriter(&buf)
	w.UseCRLF = true

	safeHeaders := make([]string, len(headers))
	for i, h := range headers {
		safeHeaders[i] = csvSafeCell(h)
	}
	if err := w.Write(safeHeaders); err != nil {
		return nil, err
	}
	for _, row := range rows {
		safeRow := make([]string, len(row))
		for i, cell := range row {
			safeRow[i] = csvSafeCell(cell)
		}
		if err := w.Write(safeRow); err != nil {
			return nil, err
		}
	}
	w.Flush()
	if err := w.Error(); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

// sanitizeFilenameToken returns strictly lowercase ASCII [a-z0-9-] tokens so
// Content-Disposition headers and downloaded filenames can never inject headers
// or leak raw names, emails, phones, login IDs, or UUIDs.
func sanitizeFilenameToken(raw string) string {
	var b strings.Builder
	prevDash := false
	for _, r := range strings.ToLower(strings.TrimSpace(raw)) {
		if (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') {
			b.WriteRune(r)
			prevDash = false
		} else if !prevDash && b.Len() > 0 {
			b.WriteByte('-')
			prevDash = true
		}
	}
	return strings.Trim(b.String(), "-")
}

func safeCSVFilename(kind string, grade int, locale, localDate string) string {
	loc := "en"
	if locale == "id" {
		loc = "id"
	}
	gradeTok := "all"
	if grade >= 1 && grade <= 6 {
		gradeTok = fmt.Sprintf("g%d", grade)
	}
	dateTok := sanitizeFilenameToken(localDate)
	if len(dateTok) > 10 || dateTok == "" {
		dateTok = "report"
	}
	kindTok := sanitizeFilenameToken(kind)
	if kindTok == "" {
		kindTok = "progress"
	}
	return fmt.Sprintf("planetlogi-%s-%s-%s-%s.csv", kindTok, gradeTok, loc, dateTok)
}

func setCSVHeaders(w interface{ SetHeader(name, value string) }, filename string) {
	w.SetHeader("Content-Type", "text/csv; charset=utf-8")
	w.SetHeader("Content-Disposition", fmt.Sprintf(`attachment; filename="%s"`, filename))
	w.SetHeader("X-Content-Type-Options", "nosniff")
	w.SetHeader("Cache-Control", "private, no-store")
	w.SetHeader("Vary", "Cookie, Authorization")
}
