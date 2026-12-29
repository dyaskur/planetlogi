package training

import (
	"context"
	"encoding/json"
	"errors"
	"github.com/dyaskur/planetlogi/apps/api/internal/practicebank"
	"log/slog"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/academy"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/auth"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/reqguard"
	"github.com/jackc/pgx/v5"
)

type Mistake struct {
	ID            string                      `json:"id"`
	Source        string                      `json:"source"`
	Topic         string                      `json:"topic"`
	Status        string                      `json:"status"`
	WrongCount    int                         `json:"wrongCount"`
	LastAttemptAt time.Time                   `json:"lastAttemptAt"`
	Revision      int                         `json:"revision"`
	Streak        int                         `json:"streak"`
	Lesson        string                      `json:"lesson,omitempty"`
	Question      mathengine.RenderedQuestion `json:"question"`
}

type MistakePage struct {
	Items []Mistake `json:"items"`
	Total int       `json:"total"`
}

type mistakeQuery struct {
	AuthQuery
	After  string `query:"after" format:"uuid"`
	Grade  int    `query:"grade" minimum:"1" maximum:"6"`
	Topic  string `query:"topic" maxLength:"128"`
	Source string `query:"source" enum:"training,daily-orbit,assignments,academy"`
	Status string `query:"status" enum:"open,mastered" default:"open"`
	Page   int    `query:"page" minimum:"1" maximum:"1000000" default:"1"`
	Limit  int    `query:"limit" minimum:"1" maximum:"50" default:"20"`
}

type MistakeRetry struct {
	Result     mathengine.GradeResult `json:"result"`
	Streak     int                    `json:"streak"`
	Revision   int                    `json:"revision"`
	WrongCount int                    `json:"wrongCount"`
	Status     string                 `json:"status"`
}

func (s *Service) listMistakes(ctx context.Context, student, locale string, q *mistakeQuery) (MistakePage, error) {
	out := MistakePage{Items: []Mistake{}}
	const baseFilter = ` FROM practice_mistakes
 WHERE student_id=$1 AND status=$2 AND ($3::int=0 OR grade=$3)
 AND ($4::text='' OR topic=$4) AND ($5::text='' OR source=$5)`
	baseArgs := []any{student, q.Status, q.Grade, q.Topic, q.Source}
	pageFilter := baseFilter
	pageArgs := append([]any{}, baseArgs...)
	nextArg := 6
	if q.After != "" {
		pageFilter += ` AND id > $6::uuid`
		pageArgs = append(pageArgs, q.After)
		nextArg = 7
	}
	offset := (q.Page - 1) * q.Limit
	if q.After != "" {
		offset = 0
	}
	query := `SELECT id::text,source,topic,status,wrong_count,last_attempt_at,
 revision,streak,template_code,generator_version,seed,curated_snapshot` + pageFilter +
		` ORDER BY id LIMIT $` + string(rune('0'+nextArg)) + ` OFFSET $` + string(rune('0'+nextArg+1))
	pageArgs = append(pageArgs, q.Limit, offset)
	rows, err := s.pool.Query(ctx, query, pageArgs...)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	for rows.Next() {
		var m Mistake
		var code string
		var version int
		var seed int64
		var snapshot []byte
		if err := rows.Scan(&m.ID, &m.Source, &m.Topic, &m.Status, &m.WrongCount, &m.LastAttemptAt, &m.Revision, &m.Streak, &code, &version, &seed, &snapshot); err != nil {
			return out, err
		}
		item, err := decodeCuratedSnapshot(snapshot)
		if err != nil {
			return out, err
		}
		prob, ok := item.Problem(code, version, seed, locale)
		if !ok {
			slog.WarnContext(ctx, "skipping unrenderable mistake template", "id", m.ID, "template_code", code, "version", version)
			continue
		}
		m.Question = prob.Question
		m.Question.Hints = []string{}
		m.Question.StagedHints = nil
		m.Lesson = academy.LessonCodeForSkill(m.Question.SkillCode)
		out.Items = append(out.Items, m)
	}
	if err := rows.Err(); err != nil {
		return out, err
	}
	err = s.pool.QueryRow(ctx, "SELECT count(*)"+baseFilter, baseArgs...).Scan(&out.Total)
	return out, err
}

// The revision is a single-use retry token. Only the winning update can
// release feedback. Two consecutive correct retries master the question.
func (s *Service) retryMistake(ctx context.Context, student, locale, id string, revision int, answers map[string]string) (MistakeRetry, error) {
	var out MistakeRetry
	var code string
	var version int
	var seed int64
	var currentRev int
	var status string
	var snapshot []byte
	err := s.pool.QueryRow(ctx, `SELECT template_code,generator_version,seed,revision,status,curated_snapshot FROM practice_mistakes WHERE student_id=$1 AND id=$2`, student, id).Scan(&code, &version, &seed, &currentRev, &status, &snapshot)
	if errors.Is(err, pgx.ErrNoRows) {
		return out, huma.Error404NotFound("mistake not found")
	}
	if err != nil {
		return out, huma.Error503ServiceUnavailable("mistake unavailable")
	}
	if status != "open" || currentRev != revision {
		return out, huma.Error409Conflict("mistake already updated")
	}
	item, err := decodeCuratedSnapshot(snapshot)
	if err != nil {
		return out, err
	}
	prob, ok := item.Problem(code, version, seed, locale)
	if !ok {
		return out, huma.Error503ServiceUnavailable("question unavailable")
	}
	if reqguard.ValidateAnswers(answers) != nil || mathengine.ValidateSubmission(prob, answers) != nil {
		return out, huma.Error400BadRequest("invalid answer")
	}
	result := mathengine.Grade(prob, answers)
	err = s.pool.QueryRow(ctx, `UPDATE practice_mistakes SET
streak=CASE WHEN $4 THEN streak+1 ELSE 0 END,
wrong_count=wrong_count+CASE WHEN $4 THEN 0 ELSE 1 END,
revision=revision+1,last_attempt_at=clock_timestamp()
WHERE student_id=$1 AND id=$2 AND revision=$3 AND status='open'
RETURNING revision,streak,wrong_count,status`, student, id, revision, result.IsCorrect).Scan(&out.Revision, &out.Streak, &out.WrongCount, &out.Status)
	if errors.Is(err, pgx.ErrNoRows) {
		return out, huma.Error409Conflict("mistake already updated")
	}
	if err != nil {
		return out, huma.Error503ServiceUnavailable("retry unavailable")
	}
	out.Result = result
	return out, nil
}

func (h *Handler) registerMistakes(api huma.API) {
	op := func(id, method, path string) huma.Operation {
		return huma.Operation{OperationID: id, Method: method, Path: "/api/v1/practice/mistakes" + path, Tags: []string{"Training"}, Security: []map[string][]string{{"accessCookie": {}}, {"bearerAuth": {}}}, Middlewares: huma.Middlewares{privateNoStoreMiddleware}}
	}
	student := func(ctx context.Context, q AuthQuery) (string, string, error) {
		p, locale, err := h.resolvePrincipalInfo(ctx, q)
		if err != nil {
			return "", "", huma.Error401Unauthorized("authentication required")
		}
		if p.Role != auth.RoleStudent {
			return "", "", huma.Error403Forbidden("student required")
		}
		if h.svc.pool == nil {
			return "", "", huma.Error503ServiceUnavailable("mistakes unavailable")
		}
		return p.ID, locale, nil
	}
	huma.Register(api, op("list-mistakes", "GET", ""), func(ctx context.Context, in *mistakeQuery) (*struct{ Body MistakePage }, error) {
		uid, locale, err := student(ctx, in.AuthQuery)
		if err != nil {
			return nil, err
		}
		page, err := h.svc.listMistakes(ctx, uid, locale, in)
		if err != nil {
			return nil, huma.Error503ServiceUnavailable("mistakes unavailable")
		}
		return &struct{ Body MistakePage }{page}, nil
	})
	huma.Register(api, op("retry-mistake", "POST", "/{id}/retry"), func(ctx context.Context, in *struct {
		AuthQuery
		ID   string `path:"id" format:"uuid"`
		Body struct {
			Revision int               `json:"revision" minimum:"0"`
			Answers  map[string]string `json:"answers"`
		}
	}) (*struct{ Body MistakeRetry }, error) {
		uid, locale, err := student(ctx, in.AuthQuery)
		if err != nil {
			return nil, err
		}
		out, err := h.svc.retryMistake(ctx, uid, locale, in.ID, in.Body.Revision, in.Body.Answers)
		if err != nil {
			return nil, err
		}
		return &struct{ Body MistakeRetry }{out}, nil
	})
}

func decodeCuratedSnapshot(raw []byte) (*practicebank.Item, error) {
	if len(raw) == 0 {
		return nil, nil
	}
	var item practicebank.Item
	if err := json.Unmarshal(raw, &item); err != nil {
		return nil, err
	}
	return &item, nil
}
