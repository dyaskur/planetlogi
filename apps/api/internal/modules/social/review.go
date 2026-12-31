package social

import (
	"context"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/mistakes"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/reqguard"
)

// The opponent of an outgoing duel gets the same questions under this ID.
const replyPrefix = "reply-"

const (
	ReviewReady   = "READY"
	ReviewWaiting = "WAITING"

	// reviewWaitMax is the longest time that the opponent can still play the same
	// questions: they may accept until activeDuelTTL has passed, and a duel that
	// was accepted stays open as long again.
	reviewWaitMax = 2 * activeDuelTTL
)

// DuelReview is the state of a finished duel's solutions, and once both pilots
// have played, the solutions.
type DuelReview struct {
	State     string                      `json:"state" enum:"READY,WAITING"`
	Questions []mathengine.QuestionReview `json:"questions"`
}

func hasReview(p persistedDuel) bool {
	return p.Record.Status == "COMPLETED" && p.Record.CompletedAt != nil && !p.Record.ScoreUnavailable && p.Answers != nil
}

// captureDuelMistakes puts the wrong answers into the mistake bank. The one who
// plays first gets them when the other one is done as well: the bank shows the
// solution, which could be passed on.
func captureDuelMistakes(ctx context.Context, tx pgx.Tx, studentID string, p persistedDuel) error {
	if tx == nil {
		return nil
	}
	origin, isReply := strings.CutPrefix(p.ID, replyPrefix)
	if isReply && p.Record.Opponent.ID != "" {
		if err := mistakes.Release(ctx, tx, p.Record.Opponent.ID, mistakes.SourceStarDuels, origin); err != nil {
			return err
		}
	}
	if !hasReview(p) {
		return nil
	}
	var from time.Time
	if !isReply {
		from = p.Record.CompletedAt.Add(reviewWaitMax)
	}
	answers := make([]mistakes.Answer, 0, len(p.Templates))
	for i, code := range p.Templates {
		if i < len(p.Seeds) {
			answers = append(answers, mistakes.Answer{Index: i + 1, Code: code, Version: versionAt(p.TemplateVersions, i), Seed: p.Seeds[i], Submitted: p.Answers[i]})
		}
	}
	return mistakes.CaptureWrong(ctx, tx, studentID, mistakes.SourceStarDuels, p.ID, from, answers)
}

// reviewStates returns the state of every duel that has a review, by duel ID.
func (s *Service) reviewStates(ctx context.Context, duels []persistedDuel, now time.Time) (map[string]string, error) {
	states := map[string]string{}
	var opponents, replies []string
	for _, p := range duels {
		if !hasReview(p) {
			continue
		}
		states[p.ID] = ReviewReady
		// Without a database the opponents are made up and never play.
		if s.pool != nil && p.Record.Direction == "OUTGOING" && now.Before(p.Record.CompletedAt.Add(reviewWaitMax)) {
			states[p.ID] = ReviewWaiting
			if !reqguard.IsUUID(p.Record.Opponent.ID) {
				continue
			}
			opponents = append(opponents, p.Record.Opponent.ID)
			replies = append(replies, replyPrefix+p.ID)
		}
	}
	if len(replies) == 0 {
		return states, nil
	}
	rows, err := s.pool.Query(ctx, `
 SELECT d->>'id' FROM phase2_state st
 CROSS JOIN LATERAL jsonb_array_elements(coalesce(st.payload->'duels','[]'::jsonb)) d
 WHERE st.student_id=ANY($1::uuid[]) AND st.module=$2::text
 AND d->>'id'=ANY($3::text[]) AND d->'record'->>'status'='COMPLETED'`, opponents, duelsStateModule, replies)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		states[strings.TrimPrefix(id, replyPrefix)] = ReviewReady
	}
	return states, rows.Err()
}

func (s *Service) addReviewStates(ctx context.Context, lobby *DuelLobby, duels []persistedDuel, now time.Time) error {
	states, err := s.reviewStates(ctx, duels, now)
	if err != nil {
		return err
	}
	for i := range lobby.History {
		lobby.History[i].ReviewState = states[lobby.History[i].ID]
	}
	return nil
}

// DuelReview returns the solutions of a finished duel of this student.
func (s *Service) DuelReview(ctx context.Context, studentID, duelID, locale string) (DuelReview, error) {
	var duels []persistedDuel
	if s.duelStore != nil {
		doc, err := s.refreshDuels(ctx, studentID)
		if err != nil {
			return DuelReview{}, err
		}
		duels = doc.Duels
	} else {
		s.mu.Lock()
		duels = s.memoryRecordsLocked(studentID)
		s.mu.Unlock()
	}
	idx := findDuelIndex(duels, duelID)
	if idx < 0 || !hasReview(duels[idx]) {
		return DuelReview{}, ErrDuelNotFound
	}
	p := duels[idx]
	states, err := s.reviewStates(ctx, []persistedDuel{p}, s.now())
	if err != nil {
		return DuelReview{}, err
	}
	out := DuelReview{State: states[p.ID], Questions: []mathengine.QuestionReview{}}
	if out.State != ReviewReady {
		return out, nil
	}
	for i, code := range p.Templates {
		if i >= len(p.Seeds) {
			break
		}
		if prob, ok := mathengine.GenerateByCodeVersion(code, versionAt(p.TemplateVersions, i), p.Seeds[i], locale); ok {
			out.Questions = append(out.Questions, mathengine.ReviewAnswer(i+1, prob, p.Answers[i]))
		}
	}
	return out, nil
}
