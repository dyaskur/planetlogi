package main

import (
	"os"
	"strings"
	"testing"
)

// The student sign-in page prints this login for developers, so it has to work.
func TestPrintedDemoLoginMatchesTheSeed(t *testing.T) {
	page, err := os.ReadFile("../../../web/src/config/demoLogin.ts")
	if err != nil {
		t.Fatal(err)
	}
	if want := `"` + demoStudentLogin + " / " + demoPassword + `"`; !strings.Contains(string(page), want) {
		t.Fatalf("apps/web/src/config/demoLogin.ts must print %s", want)
	}
}
