package main

import (
	"os"
	"regexp"
	"strings"
	"testing"
)

// The student sign-in page prints this login for developers, so it has to work.
func TestPrintedDemoLoginMatchesTheSeed(t *testing.T) {
	page, err := os.ReadFile("../../../web/src/config/demoLogin.ts")
	if err != nil {
		t.Fatal(err)
	}
	seed, err := os.ReadFile("main.go")
	if err != nil {
		t.Fatal(err)
	}
	login := regexp.MustCompile(`"(\S+) / (\S+)"`).FindStringSubmatch(string(page))
	if login == nil {
		t.Fatal("no demo login found in demoLogin.ts")
	}
	if !strings.Contains(string(seed), `'`+login[1]+`'`) || !strings.Contains(string(seed), `[]byte("`+login[2]+`")`) {
		t.Fatalf("the seed does not create %s with the printed password", login[1])
	}
}
