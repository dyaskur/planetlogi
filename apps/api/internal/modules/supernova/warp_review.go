package supernova

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/mistakes"
)

// txStateStore saves related rows in the transaction of the document.
type txStateStore interface {
	SaveMergedWith(ctx context.Context, studentID, module string, merge func([]byte) (any, error), after func(pgx.Tx, any) error) error
}

// captureWrong puts the wrong answers of a graded sprint into the mistake bank.
func (ws *warpState) captureWrong(ctx context.Context, tx pgx.Tx) error {
	answers := make([]mistakes.Answer, len(ws.templates))
	for i, code := range ws.templates {
		answers[i] = mistakes.Answer{Index: i + 1, Code: code, Version: ws.versionAt(i), Seed: ws.seeds[i], Submitted: ws.answers[i+1]}
	}
	return mistakes.CaptureWrong(ctx, tx, ws.studentID, mistakes.SourceSuperWarp, ws.id, time.Time{}, answers)
}

func (ws *warpState) versionAt(i int) int {
	if i < len(ws.templateVersions) {
		return ws.templateVersions[i]
	}
	return 0
}

// WarpReview returns every question of a finished sprint with its solution, or
// nothing while the sprint runs, after it expired or when it is no longer known.
func (s *Service) WarpReview(studentID, sessionID, locale string) []mathengine.QuestionReview {
	s.mu.Lock()
	defer s.mu.Unlock()
	ws := s.warpSess[sessionID]
	if ws == nil || ws.studentID != studentID || !ws.finished || !ws.onTime {
		return nil
	}
	out := make([]mathengine.QuestionReview, 0, len(ws.templates))
	for i, code := range ws.templates {
		if prob, ok := mathengine.GenerateByCodeVersion(code, ws.versionAt(i), ws.seeds[i], locale); ok {
			out = append(out, mathengine.ReviewAnswer(i+1, prob, ws.answers[i+1]))
		}
	}
	return out
}
