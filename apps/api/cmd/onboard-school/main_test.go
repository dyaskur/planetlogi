package main

import (
	"bytes"
	"context"
	"encoding/json"
	"strings"
	"testing"

	"golang.org/x/crypto/bcrypt"

	"github.com/dyaskur/planetlogi/apps/api/internal/modules/auth"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/school"
)

func TestParseArgsRequiresName(t *testing.T) {
	if _, err := parseArgs([]string{}); err == nil {
		t.Fatal("expected error when --name is missing")
	}
	cfg, err := parseArgs([]string{
		"--name", "SDN Pilot 01",
		"--timezone", "Asia/Makassar",
		"--license-seats", "120",
		"--admin-email", "principal@pilot.edu",
		"--admin-name", "Ibu Principal",
		"--json",
	})
	if err != nil {
		t.Fatalf("parseArgs: %v", err)
	}
	if cfg.name != "SDN Pilot 01" || cfg.timezone != "Asia/Makassar" || cfg.licenseSeats != 120 || !cfg.asJSON {
		t.Fatalf("unexpected cfg: %+v", cfg)
	}
}

func TestRunOnboardingReusesServiceAndFormatsOutput(t *testing.T) {
	svc := school.NewService()
	svc.SetBcryptCostForTest(bcrypt.MinCost)

	cfg, err := parseArgs([]string{
		"--name", "SDN Nusantara CLI",
		"--country", "ID",
		"--timezone", "Asia/Jakarta",
		"--rollover-month", "7",
		"--rollover-day", "1",
		"--license-seats", "200",
		"--admin-email", "admin@nusantara.sch.id",
		"--admin-name", "Principal Nusantara",
		"--teacher-email", "teacher@nusantara.sch.id",
		"--teacher-name", "Guru Nusantara",
	})
	if err != nil {
		t.Fatalf("parseArgs: %v", err)
	}

	report, err := runOnboarding(context.Background(), svc, cfg)
	if err != nil {
		t.Fatalf("runOnboarding: %v", err)
	}
	if report.School.Name != "SDN Nusantara CLI" {
		t.Fatalf("unexpected school name: %q", report.School.Name)
	}
	if len(report.Members) != 2 {
		t.Fatalf("expected 2 members, got %d", len(report.Members))
	}
	for _, m := range report.Members {
		if !m.CreatedNew || m.TempPassword == "" {
			t.Fatalf("expected new member with one-time tempPassword, got %+v", m)
		}
	}

	// Text output includes one-time password
	var textBuf bytes.Buffer
	if err := writeReport(&textBuf, report, false); err != nil {
		t.Fatalf("writeReport text: %v", err)
	}
	if !strings.Contains(textBuf.String(), report.Members[0].TempPassword) {
		t.Fatalf("expected text report to include one-time password")
	}

	// JSON output parses cleanly
	var jsonBuf bytes.Buffer
	if err := writeReport(&jsonBuf, report, true); err != nil {
		t.Fatalf("writeReport json: %v", err)
	}
	var decoded onboardingReport
	if err := json.Unmarshal(jsonBuf.Bytes(), &decoded); err != nil {
		t.Fatalf("decode json report: %v", err)
	}
	if decoded.School.ID != report.School.ID || len(decoded.Members) != 2 {
		t.Fatalf("unexpected decoded json report: %+v", decoded)
	}

	// Audit logs must NEVER contain any plaintext temporary password
	logs := svc.AuditLogsForTest()
	rawLogs, _ := json.Marshal(logs)
	for _, m := range report.Members {
		if strings.Contains(string(rawLogs), m.TempPassword) {
			t.Fatalf("audit logs leaked plaintext tempPassword for %s", m.Email)
		}
	}

	// Subsequent read must NOT contain temp passwords
	schools, err := svc.ListAdminSchoolsContext(context.Background(), string(auth.RoleAdmin))
	if err != nil {
		t.Fatalf("ListAdminSchoolsContext: %v", err)
	}
	rawSchools, _ := json.Marshal(schools)
	for _, m := range report.Members {
		if strings.Contains(string(rawSchools), m.TempPassword) {
			t.Fatalf("school list leaked plaintext tempPassword for %s", m.Email)
		}
	}
}
