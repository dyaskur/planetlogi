package main

import (
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"os"
	"strings"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/dyaskur/planetlogi/apps/api/internal/config"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/auth"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/school"
)

type cliConfig struct {
	name          string
	countryCode   string
	timezone      string
	rolloverMonth int
	rolloverDay   int
	licenseSeats  int
	adminEmail    string
	adminName     string
	teacherEmail  string
	teacherName   string
	actorID       string
	asJSON        bool
}

type onboardingReport struct {
	School  school.AdminSchoolSummary   `json:"school"`
	Members []school.SchoolMemberResult `json:"members"`
}

func parseArgs(args []string) (cliConfig, error) {
	var c cliConfig
	fs := flag.NewFlagSet("onboard-school", flag.ContinueOnError)
	fs.SetOutput(os.Stderr)
	fs.StringVar(&c.name, "name", "", "School name (required)")
	fs.StringVar(&c.countryCode, "country", "ID", "2-letter ISO country code")
	fs.StringVar(&c.timezone, "timezone", school.DefaultTimezone, "IANA timezone (e.g. Asia/Jakarta)")
	fs.IntVar(&c.rolloverMonth, "rollover-month", 7, "Academic rollover month (1-12)")
	fs.IntVar(&c.rolloverDay, "rollover-day", 1, "Academic rollover day (1-28)")
	fs.IntVar(&c.licenseSeats, "license-seats", 0, "Licensed student seat count")
	fs.StringVar(&c.adminEmail, "admin-email", "", "Optional SCHOOL_ADMIN email to create or attach")
	fs.StringVar(&c.adminName, "admin-name", "", "Display name for new SCHOOL_ADMIN account")
	fs.StringVar(&c.teacherEmail, "teacher-email", "", "Optional TEACHER email to create or attach")
	fs.StringVar(&c.teacherName, "teacher-name", "", "Display name for new TEACHER account")
	fs.StringVar(&c.actorID, "actor-id", school.SystemActorUUID, "ADMIN actor UUID for audit_logs")
	fs.BoolVar(&c.asJSON, "json", false, "Output JSON report")

	if err := fs.Parse(args); err != nil {
		return c, err
	}
	c.name = strings.TrimSpace(c.name)
	if c.name == "" {
		return c, fmt.Errorf("--name is required")
	}
	return c, nil
}

func runOnboarding(ctx context.Context, svc *school.Service, cfg cliConfig) (onboardingReport, error) {
	created, err := svc.CreateSchoolContext(ctx, cfg.actorID, string(auth.RoleAdmin), school.CreateSchoolInput{
		Name:          cfg.name,
		CountryCode:   cfg.countryCode,
		Timezone:      cfg.timezone,
		RolloverMonth: cfg.rolloverMonth,
		RolloverDay:   cfg.rolloverDay,
		LicenseSeats:  cfg.licenseSeats,
	})
	if err != nil {
		return onboardingReport{}, fmt.Errorf("create school: %w", err)
	}

	report := onboardingReport{
		School:  created,
		Members: make([]school.SchoolMemberResult, 0, 2),
	}

	staff := []struct {
		email string
		name  string
		role  string
	}{
		{email: strings.TrimSpace(cfg.adminEmail), name: strings.TrimSpace(cfg.adminName), role: string(auth.RoleSchoolAdmin)},
		{email: strings.TrimSpace(cfg.teacherEmail), name: strings.TrimSpace(cfg.teacherName), role: string(auth.RoleTeacher)},
	}

	for _, st := range staff {
		if st.email == "" {
			continue
		}
		res, err := svc.AddSchoolMemberContext(ctx, cfg.actorID, string(auth.RoleAdmin), created.ID, school.UpsertSchoolMemberInput{
			Email:       st.email,
			DisplayName: st.name,
			Role:        st.role,
		})
		if err != nil {
			return report, fmt.Errorf("add %s %s: %w", st.role, st.email, err)
		}
		report.Members = append(report.Members, res)
	}

	return report, nil
}

func writeReport(w io.Writer, report onboardingReport, asJSON bool) error {
	if asJSON {
		enc := json.NewEncoder(w)
		enc.SetIndent("", "  ")
		return enc.Encode(report)
	}
	if _, err := fmt.Fprintf(w, "School onboarded: %s (id=%s, tz=%s, rollover=%02d-%02d, seats=%d)\n",
		report.School.Name, report.School.ID, report.School.Timezone,
		report.School.RolloverMonth, report.School.RolloverDay, report.School.LicenseSeats); err != nil {
		return err
	}
	for _, m := range report.Members {
		if m.CreatedNew && m.TempPassword != "" {
			if _, err := fmt.Fprintf(w, "  [%s] %s <%s> — NEW tempPassword=%s (shown once)\n",
				m.Role, m.DisplayName, m.Email, m.TempPassword); err != nil {
				return err
			}
		} else {
			if _, err := fmt.Fprintf(w, "  [%s] %s <%s> — attached existing account\n",
				m.Role, m.DisplayName, m.Email); err != nil {
				return err
			}
		}
	}
	return nil
}

func main() {
	cliCfg, err := parseArgs(os.Args[1:])
	if err != nil {
		if errors.Is(err, flag.ErrHelp) {
			os.Exit(0)
		}
		fmt.Fprintf(os.Stderr, "error: %v\n", err)
		os.Exit(2)
	}

	dbCfg := config.Load()
	ctx := context.Background()
	pool, err := pgxpool.New(ctx, dbCfg.DatabaseURL)
	if err != nil {
		fmt.Fprintf(os.Stderr, "error: connect database: %v\n", err)
		os.Exit(1)
	}
	defer pool.Close()

	svc := school.NewServiceWithPG(pool)
	report, err := runOnboarding(ctx, svc, cliCfg)
	if err != nil {
		if report.School.ID != "" {
			if werr := writeReport(os.Stdout, report, cliCfg.asJSON); werr != nil {
				fmt.Fprintf(os.Stderr, "error: write partial report: %v\n", werr)
			}
		}
		fmt.Fprintf(os.Stderr, "error: %v\n", err)
		os.Exit(1)
	}
	if err := writeReport(os.Stdout, report, cliCfg.asJSON); err != nil {
		fmt.Fprintf(os.Stderr, "error: write output: %v\n", err)
		os.Exit(1)
	}
}
