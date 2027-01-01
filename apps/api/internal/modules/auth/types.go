package auth

import "time"

type Role string

const (
	RoleStudent       Role = "STUDENT"
	RoleParent        Role = "PARENT"
	RoleTeacher       Role = "TEACHER"
	RoleSchoolAdmin   Role = "SCHOOL_ADMIN"
	RoleAdmin         Role = "ADMIN"
	RoleContentEditor Role = "CONTENT_EDITOR"
)

// Principal is the authenticated identity stored inside JWT claims & request context.
type Principal struct {
	ID              string `json:"id"`
	Role            Role   `json:"role"`
	DisplayName     string `json:"displayName"`
	Grade           int    `json:"grade,omitempty"`
	PreferredLocale string `json:"preferredLocale"`
	PreferredTheme  string `json:"preferredTheme,omitempty"`
	Timezone        string `json:"timezone"`
	OTPEnabled      bool   `json:"otpEnabled,omitempty"`
	AvatarItemID    string `json:"avatarItemId,omitempty"`
	TotalSP         int64  `json:"totalSp"`
	AstroCoins      int64  `json:"astroCoins"`
	PilotLevel      int    `json:"pilotLevel,omitempty"`
	CurrentStreak   int    `json:"currentStreak"`
	// HasActivity is true once the student has practiced anything, with or without Star Points.
	HasActivity      bool       `json:"hasActivity,omitempty"`
	SchoolName       string     `json:"schoolName,omitempty"`
	SchoolManaged    bool       `json:"schoolManaged,omitempty"`
	ActiveCurricula  []string   `json:"activeCurricula,omitempty"`
	ProfileCheckedAt *time.Time `json:"profileCheckedAt,omitempty"`
	// ProfileCheckLaterUntil is set only while the student's "later" still holds.
	ProfileCheckLaterUntil *time.Time `json:"profileCheckLaterUntil,omitempty"`
	OnboardingCompletedAt  *time.Time `json:"onboardingCompletedAt,omitempty"`
	// PrivacyConsentRequired is set for a parent who has not accepted the current privacy notice.
	PrivacyConsentRequired bool       `json:"privacyConsentRequired,omitempty"`
	SessionID              string     `json:"-"`
	SessionLocked          bool       `json:"sessionLocked,omitempty"`
	ReauthExpiresAt        *time.Time `json:"reauthExpiresAt,omitempty"`
}

// CredentialRecord is returned by Store lookups during password verification.
type CredentialRecord struct {
	Principal    Principal
	PasswordHash string
}

// LiveFeedItem is a strictly privacy-safe public event for the login ticker (zero PII).
type LiveFeedItem struct {
	ID          string    `json:"id"`
	MaskedName  string    `json:"maskedName"`
	Grade       int       `json:"grade"`
	AvatarID    string    `json:"avatarId"`
	Points      int64     `json:"points"`
	Source      string    `json:"source" enum:"DAILY_ORBIT,STAR_DUELS,SUNDAY_METEOR,SUPER_NOVA,PRACTICE"`
	SubmittedAt time.Time `json:"submittedAt"`
}

// RegisterChildInput captures optional initial child details during parent self-registration.
type RegisterChildInput struct {
	FirstName string `json:"firstName" minLength:"1" maxLength:"60"`
	LoginID   string `json:"loginId" minLength:"3" maxLength:"32"`
	Password  string `json:"password" doc:"Child account password (6-72 bytes; validated server-side without echoing)"`
	Grade     int    `json:"grade" minimum:"1" maximum:"6"`
}

// RegisterParentInput is the payload for parent-gated B2C self-registration.
type RegisterParentInput struct {
	Email                   string              `json:"email" minLength:"3" maxLength:"254"`
	Password                string              `json:"password" doc:"Parent account password (8-72 bytes; validated server-side without echoing)"`
	DisplayName             string              `json:"displayName" minLength:"1" maxLength:"80"`
	Locale                  string              `json:"locale,omitempty" enum:"en,id"`
	Timezone                string              `json:"timezone,omitempty" maxLength:"64"`
	ParentalConsentAccepted bool                `json:"parentalConsentAccepted"`
	PrivacyNoticeVersion    string              `json:"privacyNoticeVersion,omitempty" maxLength:"32" doc:"Version of the privacy notice the parent agreed to; anything but the current one is refused with 412"`
	FirstChild              *RegisterChildInput `json:"firstChild,omitempty"`
}

// RegisterParentResult contains the newly created parent principal and optional first child.
type RegisterParentResult struct {
	Parent Principal
	Child  *Principal
}
