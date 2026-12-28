package customization

import (
	"strings"
	"testing"
	"time"

	"github.com/danielgtaylor/huma/v2/humatest"

	"github.com/dyaskur/planetlogi/apps/api/internal/modules/auth"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/economy"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/reqguard/reqguardtest"
)

func badgeStates(t *testing.T, svc *Service, studentID, tz, month string) map[string]string {
	t.Helper()
	cards, err := svc.GetMonthlyBadges(t.Context(), studentID, tz, month, "id")
	if err != nil {
		t.Fatalf("GetMonthlyBadges(%s, %s): %v", tz, month, err)
	}
	states := make(map[string]string, len(cards))
	for _, c := range cards {
		states[c.Date] = c.State
	}
	return states
}

func TestBadgeStateFollowsStudentTimezoneAroundMidnight(t *testing.T) {
	const jakarta, newYork = "Asia/Jakarta", "America/New_York"
	for _, tc := range []struct {
		name string
		now  time.Time
		tz   string
		want map[string]string
	}{
		{"one second before midnight in Jakarta", time.Date(2026, 12, 27, 16, 59, 59, 0, time.UTC), jakarta, map[string]string{
			"2026-12-26": BadgeStateRecoverable, "2026-12-27": BadgeStateToday, "2026-12-28": BadgeStateUpcoming, "2026-12-31": BadgeStateUpcoming,
		}},
		{"midnight in Jakarta", time.Date(2026, 12, 27, 17, 0, 0, 0, time.UTC), jakarta, map[string]string{
			"2026-12-27": BadgeStateRecoverable, "2026-12-28": BadgeStateToday, "2026-12-29": BadgeStateUpcoming,
		}},
		{"same instant in New York", time.Date(2026, 12, 27, 17, 0, 0, 0, time.UTC), newYork, map[string]string{
			"2026-12-26": BadgeStateRecoverable, "2026-12-27": BadgeStateToday, "2026-12-28": BadgeStateUpcoming,
		}},
		{"one second before midnight in New York", time.Date(2026, 12, 28, 4, 59, 59, 0, time.UTC), newYork, map[string]string{
			"2026-12-27": BadgeStateToday, "2026-12-28": BadgeStateUpcoming,
		}},
		{"midnight in New York", time.Date(2026, 12, 28, 5, 0, 0, 0, time.UTC), newYork, map[string]string{
			"2026-12-27": BadgeStateRecoverable, "2026-12-28": BadgeStateToday, "2026-12-29": BadgeStateUpcoming,
		}},
		{"last day before the window moves in Jakarta", time.Date(2026, 12, 31, 16, 59, 59, 0, time.UTC), jakarta, map[string]string{
			"2026-10-31": BadgeStateExpired, "2026-11-01": BadgeStateRecoverable, "2026-12-31": BadgeStateToday, "2027-01-01": BadgeStateUpcoming,
		}},
		{"window has moved in Jakarta", time.Date(2026, 12, 31, 17, 0, 0, 0, time.UTC), jakarta, map[string]string{
			"2026-11-30": BadgeStateExpired, "2026-12-01": BadgeStateRecoverable, "2026-12-31": BadgeStateRecoverable, "2027-01-01": BadgeStateToday,
		}},
		{"window has not moved in New York yet", time.Date(2026, 12, 31, 17, 0, 0, 0, time.UTC), newYork, map[string]string{
			"2026-10-31": BadgeStateExpired, "2026-11-01": BadgeStateRecoverable, "2026-12-31": BadgeStateToday, "2027-01-01": BadgeStateUpcoming,
		}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			svc := NewService(nil)
			svc.SetClockForTest(func() time.Time { return tc.now })
			for date, want := range tc.want {
				if got := badgeStates(t, svc, "pilot", tc.tz, date[:7])[date]; got != want {
					t.Errorf("%s: state = %q; want %q", date, got, want)
				}
			}
		})
	}
}

// The card and the recovery endpoint must never disagree: a day is RECOVERABLE
// exactly when RecoverMissedBadge accepts it.
func TestBadgeStateMatchesRecoveryEndpoint(t *testing.T) {
	for _, tz := range []string{"Asia/Jakarta", "America/New_York"} {
		for _, now := range []time.Time{
			time.Date(2026, 12, 31, 16, 59, 59, 0, time.UTC),
			time.Date(2026, 12, 31, 17, 0, 0, 0, time.UTC),
			time.Date(2027, 1, 1, 5, 0, 0, 0, time.UTC),
		} {
			svc := NewService(economy.NewMemoryLedger(economy.Wallet{StudentID: "pilot", AstroCoins: 10_000}))
			svc.SetClockForTest(func() time.Time { return now })
			if _, err := svc.AwardBadge(t.Context(), "pilot", tz, "2026-12-15", BadgeTierSilver, "id"); err != nil {
				t.Fatalf("AwardBadge: %v", err)
			}
			recovered := 0
			for _, month := range []string{"2026-10", "2026-11", "2026-12", "2027-01"} {
				for date, state := range badgeStates(t, svc, "pilot", tz, month) {
					card, err := svc.RecoverMissedBadge(t.Context(), "pilot", tz, date, "id")
					if accepted := err == nil; accepted != (state == BadgeStateRecoverable) {
						t.Errorf("%s in %s at %s: state %q but recovery err=%v", date, tz, now, state, err)
					}
					if err == nil {
						recovered++
						if card.State != BadgeStateEarned {
							t.Errorf("%s: recovered card state = %q; want %q", date, card.State, BadgeStateEarned)
						}
					}
				}
			}
			if recovered == 0 {
				t.Errorf("%s at %s: no recoverable day was checked", tz, now)
			}
		}
	}
}

func TestBadgeStateEarnedWinsOverTheDate(t *testing.T) {
	svc := NewService(nil)
	svc.SetClockForTest(func() time.Time { return time.Date(2026, 9, 10, 5, 0, 0, 0, time.UTC) })
	if _, err := svc.AwardBadge(t.Context(), "pilot", "Asia/Jakarta", "2026-09-10", BadgeTierGold, "id"); err != nil {
		t.Fatalf("AwardBadge: %v", err)
	}
	if got := badgeStates(t, svc, "pilot", "Asia/Jakarta", "2026-09")["2026-09-10"]; got != BadgeStateEarned {
		t.Fatalf("today after Daily Orbit: state = %q; want %q", got, BadgeStateEarned)
	}
	// The badge stays earned long after its recovery window has passed.
	svc.SetClockForTest(func() time.Time { return time.Date(2026, 12, 28, 5, 0, 0, 0, time.UTC) })
	states := badgeStates(t, svc, "pilot", "Asia/Jakarta", "2026-09")
	if states["2026-09-10"] != BadgeStateEarned || states["2026-09-11"] != BadgeStateExpired {
		t.Fatalf("old month: earned day = %q, missed day = %q", states["2026-09-10"], states["2026-09-11"])
	}
	// Activity below the badge base leaves the day locked with today's state.
	card, err := svc.AwardBadgeFromActivity(t.Context(), "pilot", "Asia/Jakarta", "2026-12-28", DailyActivity{DailyOrbitCorrectCount: 1}, "id")
	if err != nil || card.State != BadgeStateToday {
		t.Fatalf("below-base activity today: card=%+v err=%v", card, err)
	}
}

func TestBadgeCalendarReturnsStateInStudentTimezone(t *testing.T) {
	svc := NewService(nil)
	// December 28 in Jakarta, still December 27 in UTC.
	svc.SetClockForTest(func() time.Time { return time.Date(2026, 12, 27, 17, 30, 0, 0, time.UTC) })
	fx := reqguardtest.New(t, auth.Principal{ID: "stu-local", Role: auth.RoleStudent, Grade: 1, Timezone: "Asia/Jakarta"})
	_, api := humatest.New(t)
	NewHandler(svc, fx.Service).RegisterRoutes(nil, api)
	resp := api.Get("/api/v1/badges/calendar", fx.BearerHeader(t, "stu-local"))
	body := resp.Body.String()
	if resp.Code != 200 || strings.Count(body, `"state":"TODAY"`) != 1 ||
		strings.Count(body, `"state":"RECOVERABLE"`) != 27 || strings.Count(body, `"state":"UPCOMING"`) != 3 {
		t.Fatalf("calendar: %d %.300s", resp.Code, body)
	}
}
