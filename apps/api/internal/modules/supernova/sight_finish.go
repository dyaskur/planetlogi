package supernova

import (
	"context"
	"errors"
	"slices"
	"time"
)

// Why a Super Sight round ended.
const (
	SightEndCompleted    = "completed"
	SightEndTooManyWrong = "too_many_wrong"
	SightEndTimeUp       = "time_up"
	SightEndLeft         = "left" // the student ended it before the deadline
)

func (st *sightState) reasonToEnd(now time.Time) string {
	switch {
	case st.found >= SuperSightDiffCount:
		return SightEndCompleted
	case st.wrong >= SuperSightMaxWrong:
		return SightEndTooManyWrong
	case now.After(st.deadline):
		return SightEndTimeUp
	default:
		return SightEndLeft
	}
}

// closeSightLocked ends the round with the score it has, records that score and
// removes the round from the store. If the score can't be recorded, the round
// stays frozen on it, and calling this again only repeats the recording.
//
// A round that was left, or ran out unattended, before anything was found has no
// score to keep. It stays out of the history, where it would count as a finished
// challenge for the Daily Star Badge.
func (s *Service) closeSightLocked(ctx context.Context, st *sightState, unattended bool) error {
	if st.completed {
		return nil
	}
	now := s.nowClock()
	st.ending = true
	if st.endReason == "" {
		st.endReason = st.reasonToEnd(now)
	}
	abandoned := st.endReason == SightEndLeft || (unattended && st.endReason == SightEndTimeUp)
	if st.score > 0 || !abandoned {
		// A round found overdue ended at its deadline, not when it was found.
		endedAt := now
		if endedAt.After(st.deadline) {
			endedAt = st.deadline
		}
		if err := s.recordScore(ctx, st.studentID, "SUPER_SIGHT", st.isPractice, st.score, st.id, st.timezone, st.weekKey, endedAt); err != nil {
			if pErr := s.persistSightLocked(ctx, st.studentID, st, false); pErr != nil {
				return pErr
			}
			return err
		}
	}
	st.completed = true
	return s.persistSightLocked(ctx, st.studentID, st, true)
}

// settleOverdueSightLocked records the student's rounds whose time ran out with
// nobody there to finish them: the tab was closed, the battery died or the
// connection was gone. Rounds that can't be recorded now are kept.
func (s *Service) settleOverdueSightLocked(ctx context.Context, studentID string) error {
	now := s.nowClock()
	var overdue []*sightState
	if s.store == nil {
		for _, st := range s.sightSess {
			if st.studentID == studentID && !st.completed && (st.ending || now.After(st.deadline)) {
				overdue = append(overdue, st)
			}
		}
	} else {
		// Every tap is saved, so the store knows the rounds of a previous process
		// and of other instances too.
		var doc supernovaSessionsDoc
		if _, err := s.store.Load(ctx, studentID, supernovaSessionsModule, &doc); err != nil {
			return err
		}
		for id, ps := range doc.Sight {
			if ps == nil || ps.Completed || ps.StudentID != studentID || (!ps.Ending && !now.After(ps.Deadline)) {
				continue
			}
			st := sightFromPersisted(ps)
			s.sightSess[id] = st
			overdue = append(overdue, st)
		}
	}
	// The history lists the newest round first.
	slices.SortFunc(overdue, func(a, b *sightState) int { return a.deadline.Compare(b.deadline) })
	var errs []error
	for _, st := range overdue {
		errs = append(errs, s.closeSightLocked(ctx, st, true))
	}
	return errors.Join(errs...)
}

// FinishSuperSight ends a round on the student's side: the page's clock reached
// zero, or the student goes back to the hub. Repeating it changes nothing.
func (s *Service) FinishSuperSight(ctx context.Context, studentID, sessionID, locale string) (SuperSightSession, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	st, ok, err := s.loadSightLocked(ctx, studentID, sessionID)
	if err != nil {
		return SuperSightSession{}, err
	}
	if !ok {
		return SuperSightSession{}, ErrSightNotFound
	}
	if err := s.closeSightLocked(ctx, st, false); err != nil {
		return SuperSightSession{}, err
	}
	return renderSight(st, locale), nil
}
