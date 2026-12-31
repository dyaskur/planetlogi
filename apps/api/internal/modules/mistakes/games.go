package mistakes

import (
	"context"
	"time"

	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/reqguard"
)

// Sources of mistakes that are made in a game or a paper, where all answers are
// graded together at the end.
const (
	SourceSuperWarp = "super-warp"
	SourceStarDuels = "star-duels"
	SourceAstroQuiz = "astro-quiz"
)

// Answer is one graded question of a finished game or paper.
type Answer struct {
	Index     int
	Code      string
	Version   int
	Seed      int64
	Submitted map[string]string
}

// CaptureWrong stores the answers that were given and are wrong. A question that
// was left open is no mistake. A non-zero from hides the mistakes until then.
func CaptureWrong(ctx context.Context, db Writer, student, source, session string, from time.Time, answers []Answer) error {
	for _, a := range answers {
		prob, ok := mathengine.GenerateByCodeVersion(a.Code, a.Version, a.Seed, "en")
		if !ok {
			continue
		}
		if r := mathengine.ReviewAnswer(a.Index, prob, a.Submitted); !r.Answered || r.IsCorrect {
			continue
		}
		if err := captureFrom(ctx, db, student, source, session, a.Index, a.Code, a.Version, a.Seed, from); err != nil {
			return err
		}
	}
	return nil
}

// Release shows the hidden mistakes of one session to the student.
func Release(ctx context.Context, db Writer, student, source, session string) error {
	_, err := db.Exec(ctx, `UPDATE practice_mistakes SET available_from=NULL
WHERE student_id=$1 AND source=$2 AND starts_with(instance,$3) AND available_from IS NOT NULL`, student, source, session+":q")
	return err
}

// KeepAnswers returns the answers worth storing: those of the count questions
// numbered from first, within the size limits of a normal answer.
func KeepAnswers(answers map[int]map[string]string, first, count int) map[int]map[string]string {
	kept := make(map[int]map[string]string, count)
	for i := first; i < first+count; i++ {
		if len(answers[i]) == 0 || reqguard.ValidateAnswers(answers[i]) != nil {
			continue
		}
		fields := make(map[string]string, len(answers[i]))
		for key, value := range answers[i] {
			fields[key] = value
		}
		kept[i] = fields
	}
	return kept
}
