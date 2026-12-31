package auth

import (
	"fmt"
	"strings"
	"unicode"
)

// LooksLikeContact reports whether a name field holds an email address or phone number.
func LooksLikeContact(token string) bool {
	digits := 0
	for _, r := range token {
		if r == '@' {
			return true
		}
		if unicode.IsDigit(r) {
			digits++
		}
	}
	return digits >= 4
}

func firstLetter(token string) string {
	for _, r := range token {
		if unicode.IsLetter(r) {
			return strings.ToUpper(string(r))
		}
	}
	return "P"
}

// PublicInitials is the name that visitors without an account may see, such as "R. S.".
// It is safe for any stored name: a single-word name or an email address leaves only a letter.
func PublicInitials(name string) string {
	parts := strings.Fields(name)
	if len(parts) == 0 {
		return "P. P."
	}
	last := "P"
	if len(parts) > 1 {
		last = firstLetter(parts[len(parts)-1])
	}
	return firstLetter(parts[0]) + ". " + last + "."
}

// BuildMaskedDisplayName shortens a child's name to "Raka S.", with the initial of the parent's
// last name. An email address or phone number typed as the name is not kept.
func BuildMaskedDisplayName(firstName, parentDisplayName string) string {
	first := strings.TrimSpace(firstName)
	if fields := strings.Fields(first); len(fields) > 0 {
		first = fields[0]
	}
	if LooksLikeContact(firstName) {
		first = firstLetter(first) + "."
	}
	parentFields := strings.Fields(parentDisplayName)
	if len(parentFields) == 0 {
		return first
	}
	return fmt.Sprintf("%s %s.", first, strings.ToUpper(string([]rune(parentFields[len(parentFields)-1])[0])))
}
