package profile

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/dyaskur/planetlogi/apps/api/internal/modules/auth"
)

func TestAddingAChildNeedsAndStoresConsentPG(t *testing.T) {
	pool := issue307Pool(t)
	ctx := context.Background()
	suffix := time.Now().UTC().Format("150405.000000000")
	parent := auth.Principal{Role: auth.RoleParent, DisplayName: "Ibu Rina", PreferredLocale: "id", Timezone: "Asia/Jakarta"}
	if err := pool.QueryRow(ctx, `INSERT INTO user_accounts (role, email, password_hash, display_name)
		VALUES ('PARENT', $1, 'x', 'Ibu Rina') RETURNING id::text`, "p305-"+suffix+"@example.com").Scan(&parent.ID); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		_, _ = pool.Exec(context.Background(), `DELETE FROM user_accounts WHERE id = $1::uuid`, parent.ID)
	})
	svc := NewServiceWithPG(pool, nil, nil, nil, false)
	in := CreateChildInput{FirstName: "Bima", LoginID: "s305-" + suffix, Password: "kidpassword", Grade: 2}

	if _, err := svc.CreateChild(ctx, parent, in); !errors.Is(err, ErrInvalidInput) {
		t.Fatalf("without consent: err = %v, want ErrInvalidInput", err)
	}
	in.ParentalConsentAccepted = true
	in.PrivacyNoticeVersion = "2020-01-01"
	if _, err := svc.CreateChild(ctx, parent, in); !errors.Is(err, auth.ErrPrivacyNoticeOutdated) {
		t.Fatalf("old notice: err = %v, want ErrPrivacyNoticeOutdated", err)
	}
	in.PrivacyNoticeVersion = auth.PrivacyNoticeVersion
	in.PrivacyNoticeLocale = "en"
	child, err := svc.CreateChild(ctx, parent, in)
	if err != nil {
		t.Fatal(err)
	}
	var rows int
	var locale string
	if err := pool.QueryRow(ctx, `SELECT COUNT(*), MIN(locale) FROM parental_consents
		WHERE parent_account_id = $1::uuid AND student_id = $2::uuid AND notice_version = $3`,
		parent.ID, child.StudentID, auth.PrivacyNoticeVersion).Scan(&rows, &locale); err != nil {
		t.Fatal(err)
	}
	if rows != 1 || locale != "en" {
		t.Fatalf("consent rows = %d (%s), want one in English", rows, locale)
	}
}
