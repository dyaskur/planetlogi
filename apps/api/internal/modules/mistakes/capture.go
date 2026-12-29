// Package mistakes records one failure per source question instance. Replaying
// a source submission never reopens a mastered question or increments its count.
package mistakes

import (
	"context"
	"encoding/json"
	"fmt"
	"github.com/dyaskur/planetlogi/apps/api/internal/practicebank"
	"log/slog"

	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
	"github.com/jackc/pgx/v5/pgconn"
)

type Writer interface {
	Exec(context.Context, string, ...any) (pgconn.CommandTag, error)
}

func Capture(ctx context.Context, db Writer, student, source, session string, index int, code string, version int, seed int64) error {
	for _, m := range mathengine.Registry() {
		if m.Code != code {
			continue
		}
		_, err := db.Exec(ctx, `INSERT INTO practice_mistakes
(student_id,source,instance,template_code,generator_version,seed,grade,topic,skill_code)
VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
ON CONFLICT (student_id,source,instance) DO NOTHING`, student, source, fmt.Sprintf("%s:q%d", session, index), code, version, seed, m.Grade, m.TopicCode, m.SkillCode)
		return err
	}
	// Never let a retired or unknown template abort the primary answer flow.
	slog.WarnContext(ctx, "skipping unknown mistake template", "source", source, "template_code", code)
	return nil
}

// CaptureCurated stores the private bilingual question and its authoritative
// answers with the mistake, so retries remain stable after content changes.
func CaptureCurated(ctx context.Context, db Writer, student, source, session string, index int, code string, version int, seed int64, item *practicebank.Item) error {
	if item == nil {
		return Capture(ctx, db, student, source, session, index, code, version, seed)
	}
	for _, m := range mathengine.Registry() {
		if m.Code != code {
			continue
		}
		raw, err := json.Marshal(item)
		if err != nil {
			return err
		}
		_, err = db.Exec(ctx, `INSERT INTO practice_mistakes
(student_id,source,instance,template_code,generator_version,seed,grade,topic,skill_code,curated_snapshot)
VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb)
ON CONFLICT (student_id,source,instance) DO NOTHING`, student, source, fmt.Sprintf("%s:q%d", session, index), code, version, seed, item.Grade, m.TopicCode, item.Skill, raw)
		return err
	}
	return Capture(ctx, db, student, source, session, index, code, version, seed)
}
