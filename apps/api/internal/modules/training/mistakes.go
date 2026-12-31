package training

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"hash/fnv"
	"log/slog"
	"regexp"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/academy"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/auth"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/reqguard"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/timewindow"
	"github.com/dyaskur/planetlogi/apps/api/internal/practicebank"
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
	Due           bool                        `json:"due" doc:"False after a right answer, until the student's next local day"`
	Lesson        string                      `json:"lesson,omitempty"`
	Question      mathengine.RenderedQuestion `json:"question"`
}

type MistakePage struct {
	Items []Mistake `json:"items"`
	Total int       `json:"total"`
}

type mistakeQuery struct {
	AuthQuery
	After string `query:"after" format:"uuid" doc:"ID of the last mistake of the previous page"`
	// A retry in another tab moves a mistake to the top, so its ID alone does not
	// say where the previous page ended.
	AfterTime time.Time `query:"afterTime" doc:"lastAttemptAt of that mistake, as it was listed"`
	Grade     int       `query:"grade" minimum:"1" maximum:"6"`
	Topic     string    `query:"topic" maxLength:"128"`
	Source    string    `query:"source" enum:"training,daily-orbit,assignments,academy,super-warp,star-duels,astro-quiz"`
	Status    string    `query:"status" enum:"open,mastered" default:"open"`
	Page      int       `query:"page" minimum:"1" maximum:"1000000" default:"1"`
	Limit     int       `query:"limit" minimum:"1" maximum:"50" default:"20"`
}

type MistakeRetry struct {
	Result     mathengine.GradeResult `json:"result"`
	Streak     int                    `json:"streak"`
	Revision   int                    `json:"revision"`
	WrongCount int                    `json:"wrongCount"`
	Status     string                 `json:"status"`
	Due        bool                   `json:"due" doc:"False after a right answer, until the student's next local day"`
	// Question is what the next try will ask, so that a page never shows the old
	// numbers under the new revision.
	Question mathengine.RenderedQuestion `json:"question"`
}

// mistakeRow is what is needed to build the question of the next try.
type mistakeRow struct {
	code          string
	version       int
	seed          int64
	revision      int
	streak        int
	lastAttemptAt time.Time
	curated       *practicebank.Item
}

// due tells whether the next try counts. The second right answer has to come on
// a later local day than the first. While the streak is 1, the last attempt is
// that first right answer.
func (m mistakeRow) due(now time.Time, tz string) bool {
	return m.streak != 1 || timewindow.LocalDateString(m.lastAttemptAt, tz) < timewindow.LocalDateString(now, tz)
}

// problem builds the question of the next try. The first try repeats the
// question that went wrong; every later one has new numbers, because the student
// has seen the solution by then. The numbers follow from the stored seed and the
// revision, so the page and the grader agree without storing more. A curated
// question has fixed numbers and stays as it is.
func (m mistakeRow) problem(locale string) (mathengine.GeneratedProblem, bool) {
	seed := m.seed
	if m.revision > 0 && m.curated == nil {
		seed = m.freshSeed()
	}
	prob, ok := m.curated.Problem(m.code, m.version, seed, locale)
	prob.Question.Hints = []string{}
	prob.Question.StagedHints = nil
	return prob, ok
}

// freshSeed goes through the revisions one by one, because each has to differ
// from the question that was really shown before it.
func (m mistakeRow) freshSeed() int64 {
	original := m.signature(m.seed)
	previous, seed := original, m.seed
	for revision := 1; revision <= m.revision; revision++ {
		var shown string
		// Some templates have few variants; then an old one may come back.
		for n := range 20 {
			seed = retrySeed(m.seed, revision, n)
			if shown = m.signature(seed); shown != original && shown != previous {
				break
			}
		}
		previous = shown
	}
	return seed
}

var stemNumber = regexp.MustCompile(`\d+`)

// signature is the same for two seeds that ask for the same calculation. Names
// and things in the story don't count, only its numbers do.
func (m mistakeRow) signature(seed int64) string {
	prob, _ := mathengine.GenerateByCodeVersion(m.code, m.version, seed, "en")
	raw, _ := json.Marshal([]any{stemNumber.FindAllString(prob.Question.Stem, -1), prob.Question.Diagram, prob.Question.Options, prob.Solution.CorrectAnswers})
	return string(raw)
}

func retrySeed(seed int64, revision, try int) int64 {
	h := fnv.New64a()
	_, _ = fmt.Fprintf(h, "%d:%d:%d", seed, revision, try)
	return int64(h.Sum64() >> 1)
}

func (s *Service) listMistakes(ctx context.Context, student, locale, tz string, q *mistakeQuery) (MistakePage, error) {
	out := MistakePage{Items: []Mistake{}}
	now := s.nowTime()
	const baseFilter = ` FROM practice_mistakes
 WHERE student_id=$1 AND status=$2 AND (available_from IS NULL OR available_from<=$6) AND ($3::int=0 OR grade=$3)
 AND ($4::text='' OR topic=$4) AND ($5::text='' OR source=$5)`
	baseArgs := []any{student, q.Status, q.Grade, q.Topic, q.Source, now}
	pageFilter := baseFilter
	pageArgs := append([]any{}, baseArgs...)
	nextArg := 7
	if q.After != "" {
		var afterTime *time.Time
		if !q.AfterTime.IsZero() {
			afterTime = &q.AfterTime
		}
		pageFilter += ` AND (last_attempt_at,id) < (COALESCE($8::timestamptz,(SELECT last_attempt_at FROM practice_mistakes WHERE student_id=$1 AND id=$7::uuid)),$7::uuid)`
		pageArgs = append(pageArgs, q.After, afterTime)
		nextArg = 9
	}
	offset := (q.Page - 1) * q.Limit
	if q.After != "" {
		offset = 0
	}
	query := `SELECT id::text,source,topic,status,wrong_count,last_attempt_at,
 revision,streak,template_code,generator_version,seed,curated_snapshot` + pageFilter +
		fmt.Sprintf(` ORDER BY last_attempt_at DESC,id DESC LIMIT $%d OFFSET $%d`, nextArg, nextArg+1)
	pageArgs = append(pageArgs, q.Limit, offset)
	rows, err := s.pool.Query(ctx, query, pageArgs...)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	for rows.Next() {
		var m Mistake
		var row mistakeRow
		var snapshot []byte
		if err := rows.Scan(&m.ID, &m.Source, &m.Topic, &m.Status, &m.WrongCount, &m.LastAttemptAt, &m.Revision, &m.Streak, &row.code, &row.version, &row.seed, &snapshot); err != nil {
			return out, err
		}
		row.revision, row.streak, row.lastAttemptAt = m.Revision, m.Streak, m.LastAttemptAt
		if row.curated, err = decodeCuratedSnapshot(snapshot); err != nil {
			return out, err
		}
		prob, ok := row.problem(locale)
		if !ok {
			slog.WarnContext(ctx, "skipping unrenderable mistake template", "id", m.ID, "template_code", row.code, "version", row.version)
			continue
		}
		m.Due = row.due(now, tz)
		m.Question = prob.Question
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
// release feedback. Two right answers in a row, on different local days, master
// the question.
func (s *Service) retryMistake(ctx context.Context, student, locale, tz, id string, revision int, answers map[string]string) (MistakeRetry, error) {
	var out MistakeRetry
	var row mistakeRow
	var status string
	var snapshot []byte
	now := s.nowTime()
	err := s.pool.QueryRow(ctx, `SELECT template_code,generator_version,seed,revision,streak,last_attempt_at,status,curated_snapshot FROM practice_mistakes
WHERE student_id=$1 AND id=$2 AND (available_from IS NULL OR available_from<=$3)`, student, id, now).Scan(&row.code, &row.version, &row.seed, &row.revision, &row.streak, &row.lastAttemptAt, &status, &snapshot)
	if errors.Is(err, pgx.ErrNoRows) {
		return out, huma.Error404NotFound("mistake not found")
	}
	if err != nil {
		return out, huma.Error503ServiceUnavailable("mistake unavailable")
	}
	if status != "open" || row.revision != revision {
		return out, huma.Error409Conflict("mistake already updated")
	}
	if !row.due(now, tz) {
		return out, huma.Error409Conflict("mistake is due again tomorrow")
	}
	if row.curated, err = decodeCuratedSnapshot(snapshot); err != nil {
		return out, err
	}
	prob, ok := row.problem(locale)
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
revision=revision+1,last_attempt_at=$5
WHERE student_id=$1 AND id=$2 AND revision=$3 AND status='open'
RETURNING revision,streak,wrong_count,status`, student, id, revision, result.IsCorrect, now).Scan(&out.Revision, &out.Streak, &out.WrongCount, &out.Status)
	if errors.Is(err, pgx.ErrNoRows) {
		return out, huma.Error409Conflict("mistake already updated")
	}
	if err != nil {
		return out, huma.Error503ServiceUnavailable("retry unavailable")
	}
	out.Result = result
	row.revision, row.streak, row.lastAttemptAt = out.Revision, out.Streak, now
	out.Due = row.due(now, tz)
	next, _ := row.problem(locale)
	out.Question = next.Question
	return out, nil
}

func (h *Handler) registerMistakes(api huma.API) {
	op := func(id, method, path string) huma.Operation {
		return huma.Operation{OperationID: id, Method: method, Path: "/api/v1/practice/mistakes" + path, Tags: []string{"Training"}, Security: []map[string][]string{{"accessCookie": {}}, {"bearerAuth": {}}}, Middlewares: huma.Middlewares{privateNoStoreMiddleware}}
	}
	student := func(ctx context.Context, q AuthQuery) (auth.Principal, string, error) {
		p, locale, err := h.resolvePrincipalInfo(ctx, q)
		if err != nil {
			return auth.Principal{}, "", huma.Error401Unauthorized("authentication required")
		}
		if p.Role != auth.RoleStudent {
			return auth.Principal{}, "", huma.Error403Forbidden("student required")
		}
		if h.svc.pool == nil {
			return auth.Principal{}, "", huma.Error503ServiceUnavailable("mistakes unavailable")
		}
		return p, locale, nil
	}
	huma.Register(api, op("list-mistakes", "GET", ""), func(ctx context.Context, in *mistakeQuery) (*struct{ Body MistakePage }, error) {
		p, locale, err := student(ctx, in.AuthQuery)
		if err != nil {
			return nil, err
		}
		page, err := h.svc.listMistakes(ctx, p.ID, locale, p.Timezone, in)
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
		p, locale, err := student(ctx, in.AuthQuery)
		if err != nil {
			return nil, err
		}
		out, err := h.svc.retryMistake(ctx, p.ID, locale, p.Timezone, in.ID, in.Body.Revision, in.Body.Answers)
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
