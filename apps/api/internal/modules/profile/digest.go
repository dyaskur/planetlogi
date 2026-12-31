package profile

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"html"
	"log/slog"
	"net/url"
	"sort"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/dyaskur/planetlogi/apps/api/internal/modules/auth"
)

var (
	ErrUnsubscribeTokenInvalid = errors.New("invalid or expired unsubscribe token")
)

const (
	DigestChannelEmail    = "email"
	DigestChannelWhatsApp = "whatsapp"

	DigestStatusPending        = "PENDING"
	DigestStatusSent           = "SENT"
	DigestStatusSkippedDevNoop = "SKIPPED_DEV_NOOP"
	DigestStatusSkippedOptOut  = "SKIPPED_OPT_OUT"
	DigestStatusFailed         = "FAILED"
)

// WeeklyDigestPreferences stores a parent's opt-in weekly progress digest settings.
type WeeklyDigestPreferences struct {
	Enabled   bool   `json:"enabled"`
	Channel   string `json:"channel"`
	Locale    string `json:"locale"`
	DayOfWeek int    `json:"dayOfWeek"`
	HourLocal int    `json:"hourLocal"`
	Timezone  string `json:"timezone"`
}

// UpdateWeeklyDigestPreferencesInput supports partial updates of digest preferences.
type UpdateWeeklyDigestPreferencesInput struct {
	Enabled   *bool  `json:"enabled,omitempty"`
	Channel   string `json:"channel,omitempty"`
	Locale    string `json:"locale,omitempty"`
	DayOfWeek *int   `json:"dayOfWeek,omitempty" minimum:"0" maximum:"6"`
	HourLocal *int   `json:"hourLocal,omitempty" minimum:"0" maximum:"23"`
}

// DigestSkillSummary represents a strength (80-100%) or focus area (0-59%).
type DigestSkillSummary struct {
	SkillCode      string `json:"skillCode"`
	SkillName      string `json:"skillName"`
	ProficiencyPct int    `json:"proficiencyPct"`
}

// WeeklyDigestChildSummary contains a single linked child's weekly learning metrics.
type WeeklyDigestChildSummary struct {
	StudentID           string               `json:"studentId"`
	FirstName           string               `json:"firstName"`
	Grade               int                  `json:"grade"`
	DailyOrbitDays      int                  `json:"dailyOrbitDays"`
	DailyOrbitTotalDays int                  `json:"dailyOrbitTotalDays"`
	CurrentStreak       int                  `json:"currentStreak"`
	CryoShields         int                  `json:"cryoShields"`
	QuestionsSolved     int                  `json:"questionsSolved"`
	AccuracyPct         int                  `json:"accuracyPct"`
	Strengths           []DigestSkillSummary `json:"strengths"`
	FocusAreas          []DigestSkillSummary `json:"focusAreas"`
	WeakestSkillCode    string               `json:"weakestSkillCode,omitempty"`
	AssignDeepLink      string               `json:"assignDeepLink"`
}

// WeeklyDigestPayload is the rendered bilingual email/message bundle ready for delivery.
type WeeklyDigestPayload struct {
	ParentID       string                     `json:"parentId"`
	WeekKey        string                     `json:"weekKey"`
	Locale         string                     `json:"locale"`
	Channel        string                     `json:"channel"`
	Subject        string                     `json:"subject"`
	TextBody       string                     `json:"textBody"`
	HTMLBody       string                     `json:"htmlBody"`
	Children       []WeeklyDigestChildSummary `json:"children"`
	UnsubscribeURL string                     `json:"unsubscribeUrl"`
	GeneratedAt    time.Time                  `json:"generatedAt"`
}

// DigestDeliveryRequest is passed to a pluggable DigestSender provider.
type DigestDeliveryRequest struct {
	ParentID  string
	WeekKey   string
	Channel   string
	Locale    string
	Recipient string
	Subject   string
	TextBody  string
	HTMLBody  string
}

// DigestDeliveryResult captures the honest outcome of a delivery attempt.
type DigestDeliveryResult struct {
	Status   string
	Provider string
	Error    error
}

// DigestSender is a pluggable interface for email (and future WhatsApp) delivery.
type DigestSender interface {
	Send(ctx context.Context, req DigestDeliveryRequest) DigestDeliveryResult
}

// LogOnlyDigestSender is an honest stub used when provider API keys are unset.
// In development/test it returns SKIPPED_DEV_NOOP without claiming a real send.
// In production it returns FAILED so missing configuration is never masked.
// Raw unsubscribe tokens, recipient addresses, and child PII are never logged.
type LogOnlyDigestSender struct {
	appEnv string
	logger *slog.Logger
}

func NewLogOnlyDigestSender(appEnv string, logger *slog.Logger) *LogOnlyDigestSender {
	if logger == nil {
		logger = slog.Default()
	}
	return &LogOnlyDigestSender{appEnv: strings.TrimSpace(appEnv), logger: logger}
}

func (l *LogOnlyDigestSender) Send(ctx context.Context, req DigestDeliveryRequest) DigestDeliveryResult {
	if strings.EqualFold(l.appEnv, "production") {
		l.logger.WarnContext(ctx, "weekly digest provider not configured; refusing fake send in production",
			"channel", req.Channel,
			"locale", req.Locale,
			"weekKey", req.WeekKey,
		)
		return DigestDeliveryResult{
			Status:   DigestStatusFailed,
			Provider: "unconfigured",
			Error:    errors.New("digest delivery provider is not configured"),
		}
	}
	l.logger.InfoContext(ctx, "weekly digest delivery skipped (dev log-only stub)",
		"channel", req.Channel,
		"locale", req.Locale,
		"weekKey", req.WeekKey,
		"subject", req.Subject,
	)
	return DigestDeliveryResult{
		Status:   DigestStatusSkippedDevNoop,
		Provider: "dev-log-stub",
	}
}

// DigestRunReport summarizes a periodic RunWeeklyDigests execution.
type DigestRunReport struct {
	Processed          int `json:"processed"`
	Sent               int `json:"sent"`
	SkippedDevNoop     int `json:"skippedDevNoop"`
	SkippedAlreadySent int `json:"skippedAlreadySent"`
	SkippedNotDue      int `json:"skippedNotDue"`
	Failed             int `json:"failed"`
}

// UnsubscribeResult describes the outcome of a 1-click unsubscribe request.
type UnsubscribeResult struct {
	OK                  bool `json:"ok"`
	AlreadyUnsubscribed bool `json:"alreadyUnsubscribed"`
}

type memDigestDelivery struct {
	parentID  string
	weekKey   string
	channel   string
	locale    string
	status    string
	provider  string
	tokenHash string
}

// GenerateUnsubscribeToken creates a cryptographically random opaque token and its SHA-256 hex hash.
// Only the hash should be persisted; the raw token goes exclusively into the outbound message link.
func GenerateUnsubscribeToken() (raw string, hash string, err error) {
	b := make([]byte, 32)
	if _, err := rand.Read(b); err != nil {
		return "", "", fmt.Errorf("generate unsubscribe token: %w", err)
	}
	raw = base64.RawURLEncoding.EncodeToString(b)
	return raw, HashUnsubscribeToken(raw), nil
}

// HashUnsubscribeToken returns the SHA-256 hex digest of a raw unsubscribe token.
func HashUnsubscribeToken(raw string) string {
	sum := sha256.Sum256([]byte(strings.TrimSpace(raw)))
	return hex.EncodeToString(sum[:])
}

func resolveLocation(tz string) *time.Location {
	tz = strings.TrimSpace(tz)
	if tz == "" {
		tz = "Asia/Jakarta"
	}
	loc, err := time.LoadLocation(tz)
	if err != nil {
		loc, err = time.LoadLocation("Asia/Jakarta")
		if err != nil {
			return time.UTC
		}
	}
	return loc
}

// WeekKeyForTime returns the previous complete ISO week, from Monday midnight
// up to (but excluding) this Monday midnight in the parent's timezone.
func WeekKeyForTime(now time.Time, timezone string) (weekKey string, weekStart time.Time, weekEnd time.Time) {
	loc := resolveLocation(timezone)
	local := now.In(loc)
	offsetFromMonday := (int(local.Weekday()) + 6) % 7
	weekEnd = time.Date(local.Year(), local.Month(), local.Day()-offsetFromMonday, 0, 0, 0, 0, loc)
	weekStart = weekEnd.AddDate(0, 0, -7)
	isoYear, isoWeek := weekStart.ISOWeek()
	return fmt.Sprintf("%04d-W%02d", isoYear, isoWeek), weekStart, weekEnd
}

// ShouldSendDigest returns true when the parent opted in and the local wall-clock time
// matches their configured day of week at or after their preferred send hour.
func ShouldSendDigest(now time.Time, pref WeeklyDigestPreferences) bool {
	if !pref.Enabled {
		return false
	}
	loc := resolveLocation(pref.Timezone)
	local := now.In(loc)
	if int(local.Weekday()) != pref.DayOfWeek {
		return false
	}
	return local.Hour() >= pref.HourLocal
}

// BuildAssignDeepLink returns the localized deep link into the parent assignment creator,
// optionally pre-filled with the weakest skill code.
func BuildAssignDeepLink(locale, weakestSkillCode string) string {
	return BuildAssignDeepLinkForChild(locale, weakestSkillCode, "")
}

// BuildAssignDeepLinkForChild returns the localized deep link into the parent assignment
// creator, preserving both weakest skill code and target child ID when available.
func BuildAssignDeepLinkForChild(locale, weakestSkillCode, studentID string) string {
	loc := normalizeLocale(locale)
	base := fmt.Sprintf("/%s/parent/assignments/new", loc)
	params := make([]string, 0, 2)
	if code := strings.TrimSpace(weakestSkillCode); code != "" {
		params = append(params, "skill="+url.QueryEscape(code))
	}
	if cid := strings.TrimSpace(studentID); cid != "" {
		params = append(params, "childId="+url.QueryEscape(cid))
	}
	if len(params) == 0 {
		return base
	}
	return base + "?" + strings.Join(params, "&")
}

func normalizeLocale(locale string) string {
	if strings.EqualFold(strings.TrimSpace(locale), "id") {
		return "id"
	}
	return "en"
}

func normalizeChannel(channel string) string {
	if strings.EqualFold(strings.TrimSpace(channel), DigestChannelWhatsApp) {
		return DigestChannelWhatsApp
	}
	return DigestChannelEmail
}

// ClassifyDigestSkills partitions skill proficiency rows into top 3 strengths (80-100%)
// and top 3 focus areas (0-59%), returning the weakest skill code as well.
func ClassifyDigestSkills(skills []DigestSkillSummary) (strengths []DigestSkillSummary, focusAreas []DigestSkillSummary, weakestCode string) {
	strengths = make([]DigestSkillSummary, 0, 3)
	focusAreas = make([]DigestSkillSummary, 0, 3)

	sortedHigh := make([]DigestSkillSummary, 0, len(skills))
	sortedLow := make([]DigestSkillSummary, 0, len(skills))
	for _, sk := range skills {
		if sk.ProficiencyPct >= 80 && sk.ProficiencyPct <= 100 {
			sortedHigh = append(sortedHigh, sk)
		} else if sk.ProficiencyPct >= 0 && sk.ProficiencyPct <= 59 {
			sortedLow = append(sortedLow, sk)
		}
	}

	sort.Slice(sortedHigh, func(i, j int) bool {
		if sortedHigh[i].ProficiencyPct != sortedHigh[j].ProficiencyPct {
			return sortedHigh[i].ProficiencyPct > sortedHigh[j].ProficiencyPct
		}
		return sortedHigh[i].SkillCode < sortedHigh[j].SkillCode
	})
	sort.Slice(sortedLow, func(i, j int) bool {
		if sortedLow[i].ProficiencyPct != sortedLow[j].ProficiencyPct {
			return sortedLow[i].ProficiencyPct < sortedLow[j].ProficiencyPct
		}
		return sortedLow[i].SkillCode < sortedLow[j].SkillCode
	})

	for i := 0; i < len(sortedHigh) && i < 3; i++ {
		strengths = append(strengths, sortedHigh[i])
	}
	for i := 0; i < len(sortedLow) && i < 3; i++ {
		focusAreas = append(focusAreas, sortedLow[i])
	}
	if len(focusAreas) > 0 {
		weakestCode = focusAreas[0].SkillCode
	}
	return strengths, focusAreas, weakestCode
}

// digestAccuracyPct rounds like the skill percentages in the same digest.
func digestAccuracyPct(correct, solved int) int {
	if solved <= 0 {
		return 0
	}
	return (correct*200 + solved) / (2 * solved)
}

// BuildWeeklyDigest is a pure, deterministic builder producing bilingual en/id weekly
// progress digest content. Subjects never contain child names or unnecessary PII.
func BuildWeeklyDigest(parentID, locale, channel, weekKey, webOrigin, unsubToken string, children []WeeklyDigestChildSummary, now time.Time) WeeklyDigestPayload {
	return BuildWeeklyDigestWithOrigins(parentID, locale, channel, weekKey, webOrigin, webOrigin, unsubToken, children, now)
}

// BuildWeeklyDigestWithOrigins builds a bilingual digest using distinct origins for
// parent deep links (PARENT_ORIGIN) and unauthenticated unsubscribe actions.
func BuildWeeklyDigestWithOrigins(parentID, locale, channel, weekKey, parentOrigin, unsubscribeOrigin, unsubToken string, children []WeeklyDigestChildSummary, now time.Time) WeeklyDigestPayload {
	loc := normalizeLocale(locale)
	ch := normalizeChannel(channel)
	origin := strings.TrimRight(strings.TrimSpace(parentOrigin), "/")
	if origin == "" {
		origin = "http://localhost:5173"
	}
	unsubOrigin := strings.TrimRight(strings.TrimSpace(unsubscribeOrigin), "/")
	if unsubOrigin == "" {
		unsubOrigin = origin
	}

	unsubURL := fmt.Sprintf("%s/api/v1/parent/digest/unsubscribe?token=%s", unsubOrigin, url.QueryEscape(strings.TrimSpace(unsubToken)))

	normalizedChildren := make([]WeeklyDigestChildSummary, len(children))
	for i, c := range children {
		if c.DailyOrbitTotalDays == 0 {
			c.DailyOrbitTotalDays = 7
		}
		if c.Strengths == nil {
			c.Strengths = []DigestSkillSummary{}
		}
		if c.FocusAreas == nil {
			c.FocusAreas = []DigestSkillSummary{}
		}
		if c.WeakestSkillCode == "" && len(c.FocusAreas) > 0 {
			c.WeakestSkillCode = c.FocusAreas[0].SkillCode
		}
		c.AssignDeepLink = BuildAssignDeepLinkForChild(loc, c.WeakestSkillCode, c.StudentID)
		normalizedChildren[i] = c
	}

	var subject string
	var textB, htmlB strings.Builder
	if loc == "id" {
		subject = fmt.Sprintf("Ringkasan belajar mingguan PlanetLogi (%s)", weekKey)
		textB.WriteString(fmt.Sprintf("Ringkasan Belajar Mingguan PlanetLogi (%s)\n\n", weekKey))
		htmlB.WriteString(fmt.Sprintf("<h1>Ringkasan Belajar Mingguan PlanetLogi (%s)</h1>", html.EscapeString(weekKey)))
		for _, c := range normalizedChildren {
			fullLink := origin + c.AssignDeepLink
			textB.WriteString(fmt.Sprintf("Anak: %s (Kelas %d)\n", c.FirstName, c.Grade))
			textB.WriteString(fmt.Sprintf("- Orbit Harian: %d/%d hari\n", c.DailyOrbitDays, c.DailyOrbitTotalDays))
			textB.WriteString(fmt.Sprintf("- Streak Saat Ini: %d hari | Perisai Krio: %d\n", c.CurrentStreak, c.CryoShields))
			textB.WriteString(fmt.Sprintf("- Soal Selesai: %d | Akurasi: %d%%\n", c.QuestionsSolved, c.AccuracyPct))
			htmlB.WriteString(fmt.Sprintf("<section><h2>%s (Kelas %d)</h2><ul>", html.EscapeString(c.FirstName), c.Grade))
			htmlB.WriteString(fmt.Sprintf("<li>Orbit Harian: %d/%d hari</li>", c.DailyOrbitDays, c.DailyOrbitTotalDays))
			htmlB.WriteString(fmt.Sprintf("<li>Streak Saat Ini: %d hari | Perisai Krio: %d</li>", c.CurrentStreak, c.CryoShields))
			htmlB.WriteString(fmt.Sprintf("<li>Soal Selesai: %d | Akurasi: %d%%</li></ul>", c.QuestionsSolved, c.AccuracyPct))

			if len(c.Strengths) > 0 {
				textB.WriteString("- Keunggulan Utama (80-100%):\n")
				htmlB.WriteString("<p><strong>Keunggulan Utama (80-100%):</strong></p><ul>")
				for _, s := range c.Strengths {
					textB.WriteString(fmt.Sprintf("  * %s (%d%%)\n", s.SkillName, s.ProficiencyPct))
					htmlB.WriteString(fmt.Sprintf("<li>%s (%d%%)</li>", html.EscapeString(s.SkillName), s.ProficiencyPct))
				}
				htmlB.WriteString("</ul>")
			}
			if len(c.FocusAreas) > 0 {
				textB.WriteString("- Area Fokus (0-59%):\n")
				htmlB.WriteString("<p><strong>Area Fokus (0-59%):</strong></p><ul>")
				for _, f := range c.FocusAreas {
					textB.WriteString(fmt.Sprintf("  * %s (%d%%)\n", f.SkillName, f.ProficiencyPct))
					htmlB.WriteString(fmt.Sprintf("<li>%s (%d%%)</li>", html.EscapeString(f.SkillName), f.ProficiencyPct))
				}
				htmlB.WriteString("</ul>")
			}
			textB.WriteString(fmt.Sprintf("- Buat tugas latihan cepat: %s\n\n", fullLink))
			htmlB.WriteString(fmt.Sprintf(`<p><a href="%s">Buat tugas latihan cepat</a></p></section>`, html.EscapeString(fullLink)))
		}
		fmt.Fprintf(&textB, "Berhenti berlangganan ringkasan mingguan: %s\n", unsubURL)
		htmlB.WriteString(fmt.Sprintf(`<hr><p><a href="%s">Berhenti berlangganan ringkasan mingguan</a></p>`, html.EscapeString(unsubURL)))
	} else {
		subject = fmt.Sprintf("Your PlanetLogi weekly progress summary (%s)", weekKey)
		textB.WriteString(fmt.Sprintf("PlanetLogi Weekly Progress Summary (%s)\n\n", weekKey))
		htmlB.WriteString(fmt.Sprintf("<h1>PlanetLogi Weekly Progress Summary (%s)</h1>", html.EscapeString(weekKey)))
		for _, c := range normalizedChildren {
			fullLink := origin + c.AssignDeepLink
			textB.WriteString(fmt.Sprintf("Child: %s (Grade %d)\n", c.FirstName, c.Grade))
			textB.WriteString(fmt.Sprintf("- Daily Orbit: %d/%d days\n", c.DailyOrbitDays, c.DailyOrbitTotalDays))
			textB.WriteString(fmt.Sprintf("- Current Streak: %d days | Cryo Shields: %d\n", c.CurrentStreak, c.CryoShields))
			textB.WriteString(fmt.Sprintf("- Questions Solved: %d | Accuracy: %d%%\n", c.QuestionsSolved, c.AccuracyPct))
			htmlB.WriteString(fmt.Sprintf("<section><h2>%s (Grade %d)</h2><ul>", html.EscapeString(c.FirstName), c.Grade))
			htmlB.WriteString(fmt.Sprintf("<li>Daily Orbit: %d/%d days</li>", c.DailyOrbitDays, c.DailyOrbitTotalDays))
			htmlB.WriteString(fmt.Sprintf("<li>Current Streak: %d days | Cryo Shields: %d</li>", c.CurrentStreak, c.CryoShields))
			htmlB.WriteString(fmt.Sprintf("<li>Questions Solved: %d | Accuracy: %d%%</li></ul>", c.QuestionsSolved, c.AccuracyPct))

			if len(c.Strengths) > 0 {
				textB.WriteString("- Top Strengths (80-100%):\n")
				htmlB.WriteString("<p><strong>Top Strengths (80-100%):</strong></p><ul>")
				for _, s := range c.Strengths {
					textB.WriteString(fmt.Sprintf("  * %s (%d%%)\n", s.SkillName, s.ProficiencyPct))
					htmlB.WriteString(fmt.Sprintf("<li>%s (%d%%)</li>", html.EscapeString(s.SkillName), s.ProficiencyPct))
				}
				htmlB.WriteString("</ul>")
			}
			if len(c.FocusAreas) > 0 {
				textB.WriteString("- Focus Areas (0-59%):\n")
				htmlB.WriteString("<p><strong>Focus Areas (0-59%):</strong></p><ul>")
				for _, f := range c.FocusAreas {
					textB.WriteString(fmt.Sprintf("  * %s (%d%%)\n", f.SkillName, f.ProficiencyPct))
					htmlB.WriteString(fmt.Sprintf("<li>%s (%d%%)</li>", html.EscapeString(f.SkillName), f.ProficiencyPct))
				}
				htmlB.WriteString("</ul>")
			}
			textB.WriteString(fmt.Sprintf("- Assign quick targeted practice: %s\n\n", fullLink))
			htmlB.WriteString(fmt.Sprintf(`<p><a href="%s">Assign quick targeted practice</a></p></section>`, html.EscapeString(fullLink)))
		}
		fmt.Fprintf(&textB, "Unsubscribe from weekly digests: %s\n", unsubURL)
		htmlB.WriteString(fmt.Sprintf(`<hr><p><a href="%s">Unsubscribe from weekly digests</a></p>`, html.EscapeString(unsubURL)))
	}

	return WeeklyDigestPayload{
		ParentID:       parentID,
		WeekKey:        weekKey,
		Locale:         loc,
		Channel:        ch,
		Subject:        subject,
		TextBody:       textB.String(),
		HTMLBody:       htmlB.String(),
		Children:       normalizedChildren,
		UnsubscribeURL: unsubURL,
		GeneratedAt:    now.UTC(),
	}
}

func validateDigestPrefsInput(in UpdateWeeklyDigestPreferencesInput) error {
	if in.Channel != "" && in.Channel != DigestChannelEmail && in.Channel != DigestChannelWhatsApp {
		return fmt.Errorf("%w: channel must be email or whatsapp", ErrInvalidInput)
	}
	if in.Locale != "" && in.Locale != "en" && in.Locale != "id" {
		return fmt.Errorf("%w: locale must be en or id", ErrInvalidInput)
	}
	if in.DayOfWeek != nil && (*in.DayOfWeek < 0 || *in.DayOfWeek > 6) {
		return fmt.Errorf("%w: dayOfWeek must be between 0 and 6", ErrInvalidInput)
	}
	if in.HourLocal != nil && (*in.HourLocal < 0 || *in.HourLocal > 23) {
		return fmt.Errorf("%w: hourLocal must be between 0 and 23", ErrInvalidInput)
	}
	return nil
}

func defaultDigestPrefs(actor auth.Principal) WeeklyDigestPreferences {
	tz := strings.TrimSpace(actor.Timezone)
	if tz == "" {
		tz = "Asia/Jakarta"
	}
	return WeeklyDigestPreferences{
		Enabled:   false,
		Channel:   DigestChannelEmail,
		Locale:    normalizeLocale(actor.PreferredLocale),
		DayOfWeek: 0,
		HourLocal: 9,
		Timezone:  tz,
	}
}

// SetDigestSender injects a pluggable email/WhatsApp delivery implementation.
func (s *Service) SetDigestSender(sender DigestSender) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.digestSender = sender
}

// SetDigestConfig sets app environment and web origin used for digest deep links and stub honesty.
func (s *Service) SetDigestConfig(appEnv, webOrigin string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.appEnv = strings.TrimSpace(appEnv)
	s.webOrigin = strings.TrimSpace(webOrigin)
}

// SetDigestParentOrigin sets the dedicated parent portal origin for digest deep links.
func (s *Service) SetDigestParentOrigin(parentOrigin string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.parentOrigin = strings.TrimSpace(parentOrigin)
}

// SetDigestUnsubscribeOrigin sets the trusted origin used for digest unsubscribe links.
func (s *Service) SetDigestUnsubscribeOrigin(unsubscribeOrigin string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.unsubscribeOrigin = strings.TrimSpace(unsubscribeOrigin)
}

func (s *Service) getDigestSenderLocked() DigestSender {
	if s.digestSender != nil {
		return s.digestSender
	}
	return NewLogOnlyDigestSender(s.appEnv, nil)
}

// GetDigestPreferences returns the authenticated parent's weekly digest preferences.
func (s *Service) GetDigestPreferences(ctx context.Context, actor auth.Principal) (WeeklyDigestPreferences, error) {
	if actor.Role != auth.RoleParent {
		return WeeklyDigestPreferences{}, ErrParentOnly
	}
	if s.pool != nil && isUUID(actor.ID) {
		var p WeeklyDigestPreferences
		err := s.pool.QueryRow(ctx, `
			SELECT weekly_digest_enabled, weekly_digest_channel, weekly_digest_locale,
			       weekly_digest_day_of_week, weekly_digest_hour_local, timezone
			FROM user_accounts
			WHERE id = $1::uuid
		`, actor.ID).Scan(&p.Enabled, &p.Channel, &p.Locale, &p.DayOfWeek, &p.HourLocal, &p.Timezone)
		if errors.Is(err, pgx.ErrNoRows) {
			return WeeklyDigestPreferences{}, ErrProfileNotFound
		}
		return p, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if p, ok := s.memDigestPrefs[actor.ID]; ok {
		return p, nil
	}
	return defaultDigestPrefs(actor), nil
}

// UpdateDigestPreferences partially updates the authenticated parent's weekly digest preferences.
func (s *Service) UpdateDigestPreferences(ctx context.Context, actor auth.Principal, in UpdateWeeklyDigestPreferencesInput) (WeeklyDigestPreferences, error) {
	if actor.Role != auth.RoleParent {
		return WeeklyDigestPreferences{}, ErrParentOnly
	}
	if err := validateDigestPrefsInput(in); err != nil {
		return WeeklyDigestPreferences{}, err
	}
	if s.pool != nil && isUUID(actor.ID) {
		sets := make([]string, 0, 5)
		args := []any{actor.ID}
		next := 2
		if in.Enabled != nil {
			sets = append(sets, fmt.Sprintf("weekly_digest_enabled = $%d", next))
			args = append(args, *in.Enabled)
			next++
		}
		if in.Channel != "" {
			sets = append(sets, fmt.Sprintf("weekly_digest_channel = $%d", next))
			args = append(args, in.Channel)
			next++
		}
		if in.Locale != "" {
			sets = append(sets, fmt.Sprintf("weekly_digest_locale = $%d", next))
			args = append(args, in.Locale)
			next++
		}
		if in.DayOfWeek != nil {
			sets = append(sets, fmt.Sprintf("weekly_digest_day_of_week = $%d", next))
			args = append(args, *in.DayOfWeek)
			next++
		}
		if in.HourLocal != nil {
			sets = append(sets, fmt.Sprintf("weekly_digest_hour_local = $%d", next))
			args = append(args, *in.HourLocal)
			next++
		}
		if len(sets) > 0 {
			q := "UPDATE user_accounts SET " + strings.Join(sets, ", ") + ", updated_at = NOW() WHERE id = $1::uuid"
			tag, err := s.pool.Exec(ctx, q, args...)
			if err != nil {
				return WeeklyDigestPreferences{}, err
			}
			if tag.RowsAffected() == 0 {
				return WeeklyDigestPreferences{}, ErrProfileNotFound
			}
		}
		return s.GetDigestPreferences(ctx, actor)
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	p, ok := s.memDigestPrefs[actor.ID]
	if !ok {
		p = defaultDigestPrefs(actor)
	}
	if in.Enabled != nil {
		p.Enabled = *in.Enabled
	}
	if in.Channel != "" {
		p.Channel = in.Channel
	}
	if in.Locale != "" {
		p.Locale = in.Locale
	}
	if in.DayOfWeek != nil {
		p.DayOfWeek = *in.DayOfWeek
	}
	if in.HourLocal != nil {
		p.HourLocal = *in.HourLocal
	}
	s.memDigestPrefs[actor.ID] = p
	return p, nil
}

// UnsubscribeByToken performs 1-click unauthenticated opt-out using an opaque token.
// Raw tokens are hashed before lookup and never logged.
func (s *Service) UnsubscribeByToken(ctx context.Context, rawToken string) (UnsubscribeResult, error) {
	trimmed := strings.TrimSpace(rawToken)
	if len(trimmed) < 16 {
		return UnsubscribeResult{}, ErrUnsubscribeTokenInvalid
	}
	hash := HashUnsubscribeToken(trimmed)

	if s.pool != nil {
		tx, err := s.pool.Begin(ctx)
		if err != nil {
			return UnsubscribeResult{}, err
		}
		defer func() { _ = tx.Rollback(ctx) }()

		var parentID string
		var wasEnabled bool
		err = tx.QueryRow(ctx, `
			SELECT d.parent_id::text, u.weekly_digest_enabled
			FROM weekly_digest_deliveries d
			JOIN user_accounts u ON u.id = d.parent_id
			WHERE d.unsubscribe_token_hash = $1
			LIMIT 1
		`, hash).Scan(&parentID, &wasEnabled)
		if errors.Is(err, pgx.ErrNoRows) {
			return UnsubscribeResult{}, ErrUnsubscribeTokenInvalid
		}
		if err != nil {
			return UnsubscribeResult{}, err
		}
		if wasEnabled {
			if _, err := tx.Exec(ctx, `
				UPDATE user_accounts
				SET weekly_digest_enabled = FALSE, updated_at = NOW()
				WHERE id = $1::uuid
			`, parentID); err != nil {
				return UnsubscribeResult{}, err
			}
		}
		if err := tx.Commit(ctx); err != nil {
			return UnsubscribeResult{}, err
		}
		return UnsubscribeResult{OK: true, AlreadyUnsubscribed: !wasEnabled}, nil
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	for _, rec := range s.memDigestDeliveries {
		if rec.tokenHash == hash {
			p := s.memDigestPrefs[rec.parentID]
			wasEnabled := p.Enabled
			p.Enabled = false
			s.memDigestPrefs[rec.parentID] = p
			return UnsubscribeResult{OK: true, AlreadyUnsubscribed: !wasEnabled}, nil
		}
	}
	return UnsubscribeResult{}, ErrUnsubscribeTokenInvalid
}

type optedInParent struct {
	id        string
	email     string
	phone     string
	channel   string
	locale    string
	dayOfWeek int
	hourLocal int
	timezone  string
}

func (s *Service) buildChildSummariesPG(ctx context.Context, parentID, locale string, weekStart, weekEnd time.Time) ([]WeeklyDigestChildSummary, error) {
	rows, err := s.pool.Query(ctx, `
		SELECT sp.id::text, sp.first_name, sp.grade,
		       COALESCE(st.current_streak, 0),
		       COALESCE(st.cryo_shields, 1)
		FROM student_profiles sp
		LEFT JOIN subjects sub ON sub.code = 'math'
		LEFT JOIN student_streaks st ON st.student_id = sp.id AND st.subject_id = sub.id
		WHERE sp.parent_account_id = $1::uuid
		ORDER BY sp.created_at, sp.id
	`, parentID)
	if err != nil {
		return nil, err
	}
	type childRow struct {
		id     string
		name   string
		grade  int
		streak int
		cryo   int
	}
	children := make([]childRow, 0)
	for rows.Next() {
		var c childRow
		if err := rows.Scan(&c.id, &c.name, &c.grade, &c.streak, &c.cryo); err != nil {
			rows.Close()
			return nil, err
		}
		children = append(children, c)
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return nil, err
	}
	rows.Close()

	startDate := weekStart.Format("2006-01-02")
	endDate := weekEnd.Format("2006-01-02")
	out := make([]WeeklyDigestChildSummary, 0, len(children))

	for _, c := range children {
		var orbitDays int
		if err := s.pool.QueryRow(ctx, `
			SELECT COUNT(DISTINCT local_date)
			FROM daily_orbit_sessions
			WHERE student_id = $1::uuid
			  AND completed_at IS NOT NULL
			  AND local_date >= $2::date AND local_date < $3::date
		`, c.id, startDate, endDate).Scan(&orbitDays); err != nil {
			return nil, fmt.Errorf("digest orbit days: %w", err)
		}
		if orbitDays > 7 {
			orbitDays = 7
		}

		var solved, correct int
		if err := s.pool.QueryRow(ctx, `
			SELECT COUNT(*), COUNT(*) FILTER (WHERE is_correct)
			FROM question_attempts
			WHERE student_id = $1::uuid
			  AND created_at >= $2
			  AND created_at < $3
		`, c.id, weekStart.UTC(), weekEnd.UTC()).Scan(&solved, &correct); err != nil {
			return nil, fmt.Errorf("digest attempts: %w", err)
		}

		skillRows, err := s.pool.Query(ctx, `
			SELECT ts.skill_code,
			       COALESCE(NULLIF(sk.translations->$2::text->>'name', ''), NULLIF(sk.translations->'en'->>'name', ''), ts.skill_code),
			       ts.proficiency_pct
			FROM training_skill_stats ts
			LEFT JOIN skills sk ON sk.canonical_code = ts.skill_code
			WHERE ts.student_id = $1::uuid AND ts.recent_window_count > 0
			ORDER BY ts.proficiency_pct DESC, ts.skill_code ASC
		`, c.id, locale)
		if err != nil {
			return nil, fmt.Errorf("digest skills: %w", err)
		}
		allSkills, err := pgx.CollectRows(skillRows, pgx.RowToStructByPos[DigestSkillSummary])
		if err != nil {
			return nil, fmt.Errorf("read digest skills: %w", err)
		}

		strengths, focusAreas, weakest := ClassifyDigestSkills(allSkills)
		out = append(out, WeeklyDigestChildSummary{
			StudentID:           c.id,
			FirstName:           c.name,
			Grade:               c.grade,
			DailyOrbitDays:      orbitDays,
			DailyOrbitTotalDays: 7,
			CurrentStreak:       c.streak,
			CryoShields:         c.cryo,
			QuestionsSolved:     solved,
			AccuracyPct:         digestAccuracyPct(correct, solved),
			Strengths:           strengths,
			FocusAreas:          focusAreas,
			WeakestSkillCode:    weakest,
			AssignDeepLink:      BuildAssignDeepLink(locale, weakest),
		})
	}
	return out, nil
}

// RunWeeklyDigests processes opted-in parents who are due in their local timezone
// and idempotently records one delivery row per (parent_id, week_key).
func (s *Service) RunWeeklyDigests(ctx context.Context, now time.Time) (DigestRunReport, error) {
	var report DigestRunReport

	s.mu.Lock()
	sender := s.getDigestSenderLocked()
	_, logOnly := sender.(*LogOnlyDigestSender)
	webOrigin := s.webOrigin
	parentOrigin := s.parentOrigin
	unsubOrigin := s.unsubscribeOrigin
	s.mu.Unlock()
	if parentOrigin == "" {
		parentOrigin = webOrigin
	}
	if unsubOrigin == "" {
		unsubOrigin = parentOrigin
	}

	if s.pool != nil {
		rows, err := s.pool.Query(ctx, `
			SELECT id::text, COALESCE(email, ''), COALESCE(phone, ''),
			       weekly_digest_channel, weekly_digest_locale,
			       weekly_digest_day_of_week, weekly_digest_hour_local, timezone
			FROM user_accounts
			WHERE role = 'PARENT' AND weekly_digest_enabled = TRUE
		`)
		if err != nil {
			return report, err
		}
		parents := make([]optedInParent, 0)
		for rows.Next() {
			var p optedInParent
			if err := rows.Scan(&p.id, &p.email, &p.phone, &p.channel, &p.locale, &p.dayOfWeek, &p.hourLocal, &p.timezone); err != nil {
				rows.Close()
				return report, err
			}
			parents = append(parents, p)
		}
		if err := rows.Err(); err != nil {
			rows.Close()
			return report, err
		}
		rows.Close()

		var runErr error
		for _, p := range parents {
			pref := WeeklyDigestPreferences{
				Enabled:   true,
				Channel:   p.channel,
				Locale:    p.locale,
				DayOfWeek: p.dayOfWeek,
				HourLocal: p.hourLocal,
				Timezone:  p.timezone,
			}
			if !ShouldSendDigest(now, pref) {
				report.SkippedNotDue++
				continue
			}
			weekKey, weekStart, weekEnd := WeekKeyForTime(now, p.timezone)

			rawToken, tokenHash, err := GenerateUnsubscribeToken()
			if err != nil {
				runErr = errors.Join(runErr, err)
				report.Failed++
				continue
			}

			// Lock the enabled parent during the claim. The new token hash fences stale workers.
			claim, err := s.pool.Exec(ctx, `
				INSERT INTO weekly_digest_deliveries (
					parent_id, week_key, channel, locale, status, unsubscribe_token_hash
				)
				SELECT id, $2, $3, $4, $5, $6
				FROM user_accounts WHERE id = $1::uuid AND weekly_digest_enabled = TRUE
				FOR UPDATE
				ON CONFLICT (parent_id, week_key) DO UPDATE
				SET status = $5, channel = EXCLUDED.channel, locale = EXCLUDED.locale,
				    provider_name = NULL, summary_json = '{}'::jsonb,
				    unsubscribe_token_hash = $6,
				    error_message = NULL,
				    updated_at = NOW()
				WHERE (weekly_digest_deliveries.status = 'FAILED'
				       AND (NOT $7::boolean OR COALESCE(weekly_digest_deliveries.provider_name, '') NOT IN ('unconfigured', 'log_only')))
				   OR (weekly_digest_deliveries.status = 'PENDING'
				       AND weekly_digest_deliveries.updated_at < NOW() - INTERVAL '15 minutes')
			`, p.id, weekKey, p.channel, p.locale, DigestStatusPending, tokenHash, logOnly)
			if err == nil && claim.RowsAffected() == 0 {
				report.SkippedAlreadySent++
				continue
			}
			if err != nil {
				runErr = errors.Join(runErr, err)
				report.Failed++
				continue
			}

			children, err := s.buildChildSummariesPG(ctx, p.id, p.locale, weekStart, weekEnd)
			if err != nil {
				tag, writeErr := s.pool.Exec(ctx, `
					UPDATE weekly_digest_deliveries
					SET status = 'FAILED', error_message = 'Digest summary unavailable', updated_at = NOW()
					WHERE parent_id = $1::uuid AND week_key = $2 AND unsubscribe_token_hash = $3 AND status = 'PENDING'
				`, p.id, weekKey, tokenHash)
				if writeErr == nil && tag.RowsAffected() == 0 {
					writeErr = errors.New("digest claim lost")
				}
				runErr = errors.Join(runErr, err, writeErr)
				report.Failed++
				continue
			}

			payload := BuildWeeklyDigestWithOrigins(p.id, p.locale, p.channel, weekKey, parentOrigin, unsubOrigin, rawToken, children, now)
			totalQuestions, daysCompleted := 0, 0
			for _, child := range children {
				totalQuestions += child.QuestionsSolved
				daysCompleted += child.DailyOrbitDays
			}
			summary := map[string]any{
				"childCount": len(children), "totalQuestions": totalQuestions,
				"daysCompleted": daysCompleted, "locale": p.locale, "weekKey": weekKey,
			}
			recipient := p.email
			if p.channel == DigestChannelWhatsApp {
				recipient = p.phone
			}

			res := sender.Send(ctx, DigestDeliveryRequest{
				ParentID:  p.id,
				WeekKey:   weekKey,
				Channel:   p.channel,
				Locale:    p.locale,
				Recipient: recipient,
				Subject:   payload.Subject,
				TextBody:  payload.TextBody,
				HTMLBody:  payload.HTMLBody,
			})
			finalStatus := res.Status
			if finalStatus == "" {
				finalStatus = DigestStatusFailed
			}
			var errMsg *string
			if res.Error != nil {
				msg := res.Error.Error()
				errMsg = &msg
			}
			var sentAt *time.Time
			if finalStatus == DigestStatusSent {
				t := now.UTC()
				sentAt = &t
			}

			tag, err := s.pool.Exec(ctx, `
				UPDATE weekly_digest_deliveries
				SET status = $3,
				    provider_name = $4,
				    summary_json = $5::jsonb,
				    error_message = $6,
				    sent_at = $7,
				    updated_at = NOW()
				WHERE parent_id = $1::uuid AND week_key = $2 AND unsubscribe_token_hash = $8 AND status = 'PENDING'
			`, p.id, weekKey, finalStatus, res.Provider, summary, errMsg, sentAt, tokenHash)
			if err == nil && tag.RowsAffected() == 0 {
				err = errors.New("digest claim lost")
			}
			if err != nil {
				report.Failed++
				runErr = errors.Join(runErr, fmt.Errorf("record digest outcome: %w", err))
				continue
			}

			report.Processed++
			switch finalStatus {
			case DigestStatusSent:
				report.Sent++
			case DigestStatusSkippedDevNoop:
				report.SkippedDevNoop++
			default:
				report.Failed++
			}
		}
		return report, runErr
	}

	// In-memory path (unit tests & demo mode)
	s.mu.Lock()
	prefsCopy := make(map[string]WeeklyDigestPreferences, len(s.memDigestPrefs))
	for k, v := range s.memDigestPrefs {
		prefsCopy[k] = v
	}
	s.mu.Unlock()

	for parentID, pref := range prefsCopy {
		if !pref.Enabled {
			continue
		}
		if !ShouldSendDigest(now, pref) {
			report.SkippedNotDue++
			continue
		}
		weekKey, _, _ := WeekKeyForTime(now, pref.Timezone)
		key := parentID + "|" + weekKey

		s.mu.Lock()
		existing, exists := s.memDigestDeliveries[key]
		stubFailed := logOnly && (existing.provider == "unconfigured" || existing.provider == "log_only")
		if !s.memDigestPrefs[parentID].Enabled || (exists && (existing.status != DigestStatusFailed || stubFailed)) {
			s.mu.Unlock()
			report.SkippedAlreadySent++
			continue
		}
		s.mu.Unlock()

		rawToken, tokenHash, err := GenerateUnsubscribeToken()
		if err != nil {
			report.Failed++
			continue
		}
		payload := BuildWeeklyDigestWithOrigins(parentID, pref.Locale, pref.Channel, weekKey, parentOrigin, unsubOrigin, rawToken, nil, now)
		res := sender.Send(ctx, DigestDeliveryRequest{
			ParentID:  parentID,
			WeekKey:   weekKey,
			Channel:   pref.Channel,
			Locale:    pref.Locale,
			Recipient: "demo-parent",
			Subject:   payload.Subject,
			TextBody:  payload.TextBody,
			HTMLBody:  payload.HTMLBody,
		})
		finalStatus := res.Status
		if finalStatus == "" {
			finalStatus = DigestStatusFailed
		}

		s.mu.Lock()
		s.memDigestDeliveries[key] = memDigestDelivery{
			parentID:  parentID,
			weekKey:   weekKey,
			channel:   pref.Channel,
			locale:    pref.Locale,
			status:    finalStatus,
			provider:  res.Provider,
			tokenHash: tokenHash,
		}
		s.mu.Unlock()

		report.Processed++
		switch finalStatus {
		case DigestStatusSent:
			report.Sent++
		case DigestStatusSkippedDevNoop:
			report.SkippedDevNoop++
		default:
			report.Failed++
		}
	}
	return report, nil
}
