package dailyorbit

import (
	"context"
	"errors"
	"net/http"

	"github.com/danielgtaylor/huma/v2"

	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/timewindow"
)

const placementSize = 5

var errPlacementUnavailable = errors.New("placement unavailable or questions changed")

type PlacementAnswer struct {
	QuestionID string            `json:"questionId" minLength:"1"`
	Answers    map[string]string `json:"answers"`
}

type PlacementView struct {
	Questions []mathengine.RenderedQuestion `json:"questions,omitempty"`
	Correct   int                           `json:"correct"`
	Session   *SessionView                  `json:"session,omitempty"`
}

func canPlace(p *studentPrefs, sess *internalSession) bool {
	return p.placement == "" && len(sess.recent) == 0 && sess.completedCount == 0 && sess.changeQuestionUsed == 0
}

// Placement unlocks practice levels without crediting the learner's wallet.
func (p *studentPrefs) unlockedSP() int64 { return max(p.totalSP, TierUnlockSP[p.placement]) }

// masterProofLevel is the level of question a child must have been asked to be
// placed in Master. Grades without such questions stop at Advanced.
const masterProofLevel = 4

// placementTier returns the tier for a result. hardest is the highest level
// among the questions of the check.
func placementTier(correct, hardest int) Tier {
	switch {
	case correct == 5 && hardest >= masterProofLevel:
		return TierMaster
	case correct >= 4:
		return TierAdvanced
	case correct == 3:
		return TierIntermediate
	default:
		return TierElementary
	}
}

// placementProblems returns the questions of the check and their highest level.
func placementProblems(id, locale string, p *studentPrefs) (problems []mathengine.GeneratedProblem, hardest int) {
	const key = "placement-v1"
	picks := mathengine.PickTemplates(templatesForPrefs(p), mathengine.PickRules{
		Count: placementSize,
		Seed:  derivePickSeed(id, key, p),
		Mix:   placementMixes[min(max(p.grade, 1), 6)],
	})
	problems = make([]mathengine.GeneratedProblem, len(picks))
	for i, t := range picks {
		prob, ok := mathengine.GenerateByCode(t.Code, deriveSlotSeed(id, key, i+1, p.tier), locale)
		if !ok {
			return nil, 0
		}
		hardest = max(hardest, t.Difficulty)
		prob.Question.Hints = []string{}
		prob.Question.StagedHints = nil
		problems[i] = prob
	}
	return problems, hardest
}

// Regenerate the same private keys under the student lock. A concurrent Orbit
// answer or placement submission closes the diagnostic before any tier change.
func (s *Service) placement(ctx context.Context, id string, grade int, tz, locale string, answers []PlacementAnswer) (PlacementView, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	var out PlacementView
	eval := timewindow.Evaluate(s.nowClock(), tz, timewindow.DailyOrbitWindow)
	if s.enforceOpen && !eval.IsOpen {
		return out, errPlacementUnavailable
	}
	err := s.withStudentTx(ctx, id, func() error {
		p, err := s.getPrefsLocked(ctx, id, grade)
		if err != nil {
			return err
		}
		sess, err := s.getOrCreateSessionLocked(ctx, id, p, eval.LocalDate)
		if err != nil {
			return err
		}
		if !canPlace(p, sess) {
			return errPlacementUnavailable
		}
		problems, hardest := placementProblems(id, locale, p)
		if len(problems) != placementSize {
			return ErrNoEligibleQuestions
		}
		if answers == nil {
			for _, prob := range problems {
				out.Questions = append(out.Questions, prob.Question)
			}
			return nil
		}
		if len(answers) != placementSize {
			return errPlacementUnavailable
		}
		for i, prob := range problems {
			if answers[i].QuestionID != prob.Question.ID || mathengine.ValidateSubmission(prob, answers[i].Answers) != nil {
				return errPlacementUnavailable
			}
			if mathengine.Grade(prob, answers[i].Answers).IsCorrect {
				out.Correct++
			}
		}
		tier := placementTier(out.Correct, hardest)
		if p.tier != tier {
			if err := s.loadSkills(ctx, id, eval.LocalDate, p); err != nil {
				return err
			}
			updated := *p
			updated.tier = tier
			if err := pickForPendingSlots(id, &updated, sess, sess.recent); err != nil {
				return err
			}
		}
		p.placement, p.tier, sess.tier = tier, tier, tier
		if err := s.savePrefsPG(ctx, id, p); err != nil {
			return err
		}
		if err := s.saveSessionPG(ctx, id, sess); err != nil {
			return err
		}
		view, err := s.renderViewLocked(ctx, id, sess, p, eval, tz, locale)
		out.Session = &view
		return err
	})
	return out, err
}

type placementOutput struct{ Body PlacementView }

func (h *Handler) registerPlacement(api huma.API) {
	handle := func(ctx context.Context, in CommonIn, answers []PlacementAnswer) (*placementOutput, error) {
		id, g, tz, locale, err := h.resolveUser(ctx, in)
		if err != nil {
			return nil, huma.Error401Unauthorized("unauthenticated")
		}
		view, err := h.svc.placement(ctx, id, g, tz, locale, answers)
		if errors.Is(err, errPlacementUnavailable) {
			return nil, huma.Error409Conflict(err.Error())
		}
		if err != nil {
			return nil, huma.Error503ServiceUnavailable("daily orbit unavailable")
		}
		return &placementOutput{Body: view}, nil
	}
	op := huma.Operation{
		Method:      http.MethodGet,
		Path:        "/api/v1/daily-orbit/placement",
		OperationID: "daily-orbit-placement",
		Summary:     "Preview the optional first Daily Orbit placement",
		Tags:        []string{"DailyOrbit"},
		Security:    []map[string][]string{{"accessCookie": {}}, {"bearerAuth": {}}},
		Errors:      []int{401, 409, 503},
	}
	huma.Register(api, op, func(ctx context.Context, in *CommonIn) (*placementOutput, error) { return handle(ctx, *in, nil) })
	op.Method = http.MethodPost
	op.OperationID = "daily-orbit-placement-submit"
	op.Summary = "Grade five placement answers and set the starting tier"
	huma.Register(api, op, func(ctx context.Context, in *struct {
		CommonIn
		Body struct {
			Answers []PlacementAnswer `json:"answers" nullable:"false" minItems:"5" maxItems:"5"`
		}
	}) (*placementOutput, error) {
		if in.Body.Answers == nil {
			return nil, huma.Error400BadRequest("answers required")
		}
		return handle(ctx, in.CommonIn, in.Body.Answers)
	})
}
