package admincms

import (
	"context"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/danielgtaylor/huma/v2"

	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
)

// QuestionReportCode is the fixed server-assigned source code for tickets sent from the question
// player. The reported question itself is stored in FeedbackQuestionRef.
const QuestionReportCode = "question-report"

var (
	ErrQuestionReportEmpty   = errors.New("question report requires a reason or a message of up to 1000 characters")
	ErrQuestionReportUnknown = errors.New("reported question does not exist")
)

// QuestionReportInput is what the question player sends when a learner reports a question.
type QuestionReportInput struct {
	Locale       string `json:"locale" enum:"en,id" doc:"Language the question was shown in"`
	Mode         string `json:"mode" enum:"DAILY_ORBIT,GALAXY_TRAINING,SPACE_ACADEMY,ASTRO_QUIZ" doc:"Question player mode"`
	TemplateCode string `json:"templateCode" minLength:"1" maxLength:"100" doc:"Generator or published curated question code"`
	Seed         string `json:"seed" pattern:"^-?[0-9]{1,19}$" doc:"Generator seed as a decimal string, because some seeds exceed exact JavaScript integers"`
	Reason       string `json:"reason,omitempty" enum:"WRONG_ANSWER,UNCLEAR,PICTURE,SOUND" doc:"Quick reason; required when message is empty"`
	Message      string `json:"message,omitempty" maxLength:"1000" doc:"Optional description without personal student details"`
}

func (s *Service) validateQuestionReport(ctx context.Context, in QuestionReportInput) (FeedbackCreateInput, error) {
	msg := strings.TrimSpace(in.Message)
	if (msg == "" && in.Reason == "") || strings.ContainsRune(msg, '\x00') ||
		utf8.RuneCountInString(msg) > MaxHelpFeedbackMessageRunes {
		return FeedbackCreateInput{}, ErrQuestionReportEmpty
	}
	seed, err := strconv.ParseInt(in.Seed, 10, 64)
	if err != nil {
		return FeedbackCreateInput{}, ErrQuestionReportUnknown
	}
	if mathengine.CurrentTemplateVersion(in.TemplateCode) == 0 {
		if _, _, err = s.previewQuestion(ctx, in.TemplateCode, seed); err != nil {
			if errors.Is(err, errUnknownTemplate) {
				return FeedbackCreateInput{}, ErrQuestionReportUnknown
			}
			return FeedbackCreateInput{}, err
		}
	}
	return FeedbackCreateInput{
		QuestionCode: QuestionReportCode,
		Locale:       in.Locale,
		Message:      msg,
		Question: &FeedbackQuestionRef{
			TemplateCode: in.TemplateCode,
			Seed:         strconv.FormatInt(seed, 10),
			Mode:         in.Mode,
			Reason:       in.Reason,
		},
	}, nil
}

func (h *Handler) registerQuestionReportRoute(api huma.API) {
	huma.Register(api, huma.Operation{
		OperationID:   "help-report-question",
		Method:        http.MethodPost,
		Path:          "/api/v1/help/question-reports",
		Summary:       "Report a problem with a question as any signed-in user (shares the Help Center rate limit)",
		Tags:          []string{"Help"},
		DefaultStatus: http.StatusCreated,
		MaxBodyBytes:  MaxHelpFeedbackBodyBytes,
		Middlewares:   huma.Middlewares{helpdeskPrivateNoStoreMiddleware},
		Errors: []int{
			http.StatusBadRequest,
			http.StatusUnauthorized,
			http.StatusForbidden,
			http.StatusRequestEntityTooLarge,
			http.StatusUnprocessableEntity,
			http.StatusTooManyRequests,
			http.StatusServiceUnavailable,
		},
	}, func(ctx context.Context, in *struct {
		AuthIn
		Body QuestionReportInput
	}) (*struct{ Body HelpFeedbackReceipt }, error) {
		actor, err := h.resolveAuthenticatedActor(ctx, in.AuthIn)
		if err != nil {
			return nil, err
		}
		input, err := h.svc.validateQuestionReport(ctx, in.Body)
		if err != nil {
			if errors.Is(err, ErrQuestionReportEmpty) || errors.Is(err, ErrQuestionReportUnknown) {
				return nil, huma.Error400BadRequest(err.Error())
			}
			return nil, huma.Error503ServiceUnavailable("question lookup unavailable")
		}
		receipt, err := h.createLearnerTicket(ctx, actor, input, ErrQuestionReportEmpty)
		if err != nil {
			return nil, err
		}
		return &struct{ Body HelpFeedbackReceipt }{Body: receipt}, nil
	})
}
