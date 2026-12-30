package reports

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"strings"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/dyaskur/planetlogi/apps/api/internal/modules/academy"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/auth"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/school"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/streak"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/training"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/reqguard"
)

type ProficiencySummary struct {
	StudentID       string               `json:"studentId,omitempty"`
	MasteryCount    int                  `json:"masteryCount"`
	CompetentCount  int                  `json:"competentCount"`
	BeginningCount  int                  `json:"beginningCount"`
	IncompleteCount int                  `json:"incompleteCount"`
	Skills          []training.SkillView `json:"skills"`
}

type HighScoreBuckets struct {
	StudentID string               `json:"studentId,omitempty"`
	Tier9To10 []training.SkillView `json:"tier9To10"`
	Tier6To8  []training.SkillView `json:"tier6To8"`
	Tier4To5  []training.SkillView `json:"tier4To5"`
	Tier1To3  []training.SkillView `json:"tier1To3" doc:"Best full session of 0 to 3 correct; the name predates counting 0"`
	Practiced []training.SkillView `json:"practiced" doc:"Skills with answers but no finished 10-question session"`
	Unplayed  []training.SkillView `json:"unplayed" doc:"Skills without a single answer"`
}

type Handler struct {
	trainingSvc *training.Service
	authSvc     *auth.Service
	pool        *pgxpool.Pool
	schoolSvc   *school.Service
	academySvc  *academy.Service
	streakSvc   *streak.Service
	nowFn       func() time.Time
}

func NewHandler(trainingSvc *training.Service, authSvc *auth.Service) *Handler {
	return &Handler{trainingSvc: trainingSvc, authSvc: authSvc}
}

func (h *Handler) SetPool(pool *pgxpool.Pool) {
	h.pool = pool
}

func (h *Handler) SetSchoolService(svc *school.Service) {
	h.schoolSvc = svc
}

func (h *Handler) SetAcademyService(svc *academy.Service) {
	h.academySvc = svc
}

func (h *Handler) SetStreakService(svc *streak.Service) {
	h.streakSvc = svc
}

func (h *Handler) SetNowFunc(fn func() time.Time) {
	h.nowFn = fn
}

type reportQuery struct {
	CookieAccess  string `cookie:"pl_access"`
	Authorization string `header:"Authorization"`
	Curriculum    string `query:"curriculum" default:"ALL"`
	Grade         int    `query:"grade" default:"0"`
	Locale        string `query:"locale" default:"en"`
	ChildID       string `query:"childId,omitempty" doc:"Optional linked child ID for parent accounts; defaults to the first linked child"`
}

type scopedReportQuery struct {
	CookieAccess  string `cookie:"pl_access"`
	Authorization string `header:"Authorization"`
	Curriculum    string `query:"curriculum" default:"ALL"`
	Grade         int    `query:"grade" default:"0"`
	Locale        string `query:"locale" default:"en"`
	ChildID       string `query:"childId,omitempty" doc:"Optional linked child ID for parent accounts; must match the caller's linked child"`
}

type classReportQuery struct {
	CookieAccess  string `cookie:"pl_access"`
	Authorization string `header:"Authorization"`
	ClassID       string `path:"classId"`
	Locale        string `query:"locale" default:"en"`
}

var authSecurity = []map[string][]string{{"accessCookie": {}}, {"bearerAuth": {}}}

func csvExportResponses() map[string]*huma.Response {
	return map[string]*huma.Response{
		"200": {
			Description: "UTF-8 CSV report attachment",
			Headers: map[string]*huma.Param{
				"Content-Disposition": {Description: "Attachment filename", Schema: &huma.Schema{Type: "string"}},
				"Cache-Control":       {Description: "Private no-store cache policy", Schema: &huma.Schema{Type: "string"}},
				"Vary":                {Description: "Vary header", Schema: &huma.Schema{Type: "string"}},
			},
			Content: map[string]*huma.MediaType{
				"text/csv": {Schema: &huma.Schema{Type: "string"}},
			},
		},
	}
}

func (h *Handler) resolveStudent(ctx context.Context, in reportQuery) (string, string, error) {
	locale := normalizeLocale(in.Locale)
	if h.authSvc != nil {
		tok := reqguard.Token(in.CookieAccess, in.Authorization)
		if tok != "" {
			p, err := h.authSvc.ResolvePrincipal(ctx, tok)
			if err != nil {
				return "", "", auth.ErrInvalidCredentials
			}
			if p.Role == auth.RoleParent && p.SessionLocked {
				return "", "", auth.ErrSessionLocked
			}
			if p.Role != auth.RoleParent && strings.TrimSpace(in.ChildID) == "" {
				return p.ID, locale, nil
			}
			// Parents read a linked child's progress, scoped exactly like the export endpoints.
			targetID, err := h.authorizePersonalReport(ctx, *p, in.ChildID)
			if err != nil {
				if strings.TrimSpace(in.ChildID) == "" && (errors.Is(err, ErrNoLinkedChild) || errors.Is(err, ErrForbidden)) {
					return p.ID, locale, nil // no linked child yet: keep the empty report
				}
				return "", "", err
			}
			return targetID, locale, nil
		}
		return "", "", auth.ErrInvalidCredentials
	}
	if strings.TrimSpace(in.ChildID) != "" {
		return "", "", auth.ErrInvalidCredentials
	}
	return "demo-pilot1", locale, nil
}

func (h *Handler) requirePrincipal(ctx context.Context, cookieAccess, authHeader string) (auth.Principal, error) {
	tok := reqguard.Token(cookieAccess, authHeader)
	if h.authSvc == nil || tok == "" {
		return auth.Principal{}, huma.Error401Unauthorized("authentication required")
	}
	p, err := h.authSvc.ResolvePrincipal(ctx, tok)
	if err != nil {
		if errors.Is(err, auth.ErrInvalidCredentials) {
			return auth.Principal{}, huma.Error401Unauthorized("authentication required")
		}
		return auth.Principal{}, huma.Error503ServiceUnavailable("unable to verify session")
	}
	if p.Role == auth.RoleParent && p.SessionLocked {
		return auth.Principal{}, huma.Error403Forbidden("parent session locked; reauthentication required")
	}
	return *p, nil
}

func mapResolveError(ctx context.Context, err error) error {
	if errors.Is(err, auth.ErrInvalidCredentials) {
		return huma.Error401Unauthorized("unauthenticated")
	}
	if errors.Is(err, auth.ErrSessionLocked) {
		return huma.Error403Forbidden("parent session locked; reauthentication required")
	}
	return mapReportError(ctx, err, "authorize student report failed")
}

func mapReportError(ctx context.Context, err error, logMsg string) error {
	switch {
	case errors.Is(err, ErrForbidden), errors.Is(err, school.ErrForbiddenClass), errors.Is(err, school.ErrForbiddenSchool):
		return huma.Error403Forbidden("not authorized to access this report")
	case errors.Is(err, ErrNoLinkedChild), errors.Is(err, school.ErrClassNotFound), errors.Is(err, school.ErrSchoolNotFound):
		return huma.Error404NotFound("report target not found")
	default:
		slog.ErrorContext(ctx, logMsg, "err", err)
		return huma.Error503ServiceUnavailable("report unavailable")
	}
}

func (h *Handler) BuildProficiency(studentID, curriculum string, grade int, locale string) (ProficiencySummary, error) {
	return h.BuildProficiencyContext(context.Background(), studentID, curriculum, grade, locale)
}

func (h *Handler) BuildProficiencyContext(ctx context.Context, studentID, curriculum string, grade int, locale string) (ProficiencySummary, error) {
	skills, err := h.trainingSvc.ListSkillsContext(ctx, studentID, curriculum, grade, locale)
	if err != nil {
		return ProficiencySummary{}, err
	}
	out := ProficiencySummary{StudentID: studentID, Skills: skills}
	for _, sk := range skills {
		switch sk.ProficiencyTier {
		case training.TierMastery:
			out.MasteryCount++
		case training.TierCompetent:
			out.CompetentCount++
		case training.TierBeginning:
			out.BeginningCount++
		default:
			out.IncompleteCount++
		}
	}
	return out, nil
}

// hasSessionScore reports whether the best score comes from a finished 10-question
// session, so 0 of 10 stays apart from a skill without a session.
func hasSessionScore(sk training.SkillView) bool {
	return sk.HasFullSession || sk.BestSessionScore > 0
}

func (h *Handler) BuildHighScores(studentID, curriculum string, grade int, locale string) (HighScoreBuckets, error) {
	return h.BuildHighScoresContext(context.Background(), studentID, curriculum, grade, locale)
}

func (h *Handler) BuildHighScoresContext(ctx context.Context, studentID, curriculum string, grade int, locale string) (HighScoreBuckets, error) {
	skills, err := h.trainingSvc.ListSkillsContext(ctx, studentID, curriculum, grade, locale)
	if err != nil {
		return HighScoreBuckets{}, err
	}
	out := HighScoreBuckets{
		StudentID: studentID,
		Tier9To10: []training.SkillView{},
		Tier6To8:  []training.SkillView{},
		Tier4To5:  []training.SkillView{},
		Tier1To3:  []training.SkillView{},
		Practiced: []training.SkillView{},
		Unplayed:  []training.SkillView{},
	}
	for _, sk := range skills {
		switch {
		case sk.BestSessionScore >= 9:
			out.Tier9To10 = append(out.Tier9To10, sk)
		case sk.BestSessionScore >= 6:
			out.Tier6To8 = append(out.Tier6To8, sk)
		case sk.BestSessionScore >= 4:
			out.Tier4To5 = append(out.Tier4To5, sk)
		case hasSessionScore(sk):
			out.Tier1To3 = append(out.Tier1To3, sk)
		case sk.AttemptsCount > 0:
			out.Practiced = append(out.Practiced, sk)
		default:
			out.Unplayed = append(out.Unplayed, sk)
		}
	}
	return out, nil
}

func privateNoStoreMiddleware(ctx huma.Context, next func(huma.Context)) {
	ctx.SetHeader("Cache-Control", "private, no-store")
	ctx.SetHeader("Vary", "Cookie, Authorization")
	next(ctx)
}

func (h *Handler) RegisterRoutes(_ chi.Router, api huma.API) {
	huma.Register(api, huma.Operation{
		OperationID: "reports-proficiency",
		Method:      http.MethodGet,
		Path:        "/api/v1/reports/proficiency",
		Summary:     "Get student Proficiency % report across all 6 curricula and Grades 1-6",
		Tags:        []string{"Reports"},
		Security:    authSecurity,
		Errors:      []int{http.StatusUnauthorized},
	}, func(ctx context.Context, in *reportQuery) (*struct{ Body ProficiencySummary }, error) {
		studentID, locale, err := h.resolveStudent(ctx, *in)
		if err != nil {
			return nil, mapResolveError(ctx, err)
		}
		report, err := h.BuildProficiencyContext(ctx, studentID, in.Curriculum, in.Grade, locale)
		if err != nil {
			return nil, huma.Error503ServiceUnavailable("report unavailable")
		}
		return &struct{ Body ProficiencySummary }{Body: report}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "reports-high-score",
		Method:      http.MethodGet,
		Path:        "/api/v1/reports/high-score",
		Summary:     "Get student High Score star-tier report (9-10, 6-8, 4-5, 0-3)",
		Tags:        []string{"Reports"},
		Security:    authSecurity,
		Errors:      []int{http.StatusUnauthorized},
	}, func(ctx context.Context, in *reportQuery) (*struct{ Body HighScoreBuckets }, error) {
		studentID, locale, err := h.resolveStudent(ctx, *in)
		if err != nil {
			return nil, mapResolveError(ctx, err)
		}
		report, err := h.BuildHighScoresContext(ctx, studentID, in.Curriculum, in.Grade, locale)
		if err != nil {
			return nil, huma.Error503ServiceUnavailable("report unavailable")
		}
		return &struct{ Body HighScoreBuckets }{Body: report}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "reports-student-card",
		Method:      http.MethodGet,
		Path:        "/api/v1/reports/report-card",
		Summary:     "Get bilingual printable report card data for the authenticated student or a parent's linked child",
		Tags:        []string{"Reports"},
		Security:    authSecurity,
	}, func(ctx context.Context, in *scopedReportQuery) (*struct {
		CacheControl string `header:"Cache-Control"`
		Vary         string `header:"Vary"`
		Body         StudentReportCard
	}, error) {
		actor, err := h.requirePrincipal(ctx, in.CookieAccess, in.Authorization)
		if err != nil {
			return nil, err
		}
		targetID, err := h.authorizePersonalReport(ctx, actor, in.ChildID)
		if err != nil {
			return nil, mapReportError(ctx, err, "authorize student report card failed")
		}
		card, err := h.BuildStudentReportCard(ctx, actor, targetID, in.Curriculum, in.Grade, in.Locale)
		if err != nil {
			return nil, mapReportError(ctx, err, "build student report card failed")
		}
		return &struct {
			CacheControl string `header:"Cache-Control"`
			Vary         string `header:"Vary"`
			Body         StudentReportCard
		}{
			CacheControl: "private, no-store",
			Vary:         "Cookie, Authorization",
			Body:         card,
		}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "reports-parent-insights",
		Method:      http.MethodGet,
		Path:        "/api/v1/reports/parent-insights",
		Summary:     "Get read-only bilingual weak-skill explanations, home activities, and matching lesson titles for a parent's linked child",
		Tags:        []string{"Reports"},
		Security:    authSecurity,
		Middlewares: huma.Middlewares{privateNoStoreMiddleware},
	}, func(ctx context.Context, in *scopedReportQuery) (*struct {
		CacheControl string `header:"Cache-Control"`
		Vary         string `header:"Vary"`
		Body         ParentSkillInsights
	}, error) {
		actor, err := h.requirePrincipal(ctx, in.CookieAccess, in.Authorization)
		if err != nil {
			return nil, err
		}
		if actor.Role != auth.RoleParent {
			return nil, huma.Error403Forbidden("parent account required")
		}
		targetID, err := h.authorizePersonalReport(ctx, actor, in.ChildID)
		if err != nil {
			return nil, mapReportError(ctx, err, "authorize parent skill insights failed")
		}
		insights, err := h.BuildParentSkillInsights(ctx, actor, targetID, in.Curriculum, in.Grade, in.Locale)
		if err != nil {
			return nil, mapReportError(ctx, err, "build parent skill insights failed")
		}
		return &struct {
			CacheControl string `header:"Cache-Control"`
			Vary         string `header:"Vary"`
			Body         ParentSkillInsights
		}{
			CacheControl: "private, no-store",
			Vary:         "Cookie, Authorization",
			Body:         insights,
		}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "reports-student-export-csv",
		Method:      http.MethodGet,
		Path:        "/api/v1/reports/export/csv",
		Summary:     "Download UTF-8 BOM formula-safe CSV proficiency report for the authenticated student or a parent's linked child",
		Tags:        []string{"Reports"},
		Security:    authSecurity,
		Responses:   csvExportResponses(),
	}, func(ctx context.Context, in *scopedReportQuery) (*huma.StreamResponse, error) {
		actor, err := h.requirePrincipal(ctx, in.CookieAccess, in.Authorization)
		if err != nil {
			return nil, err
		}
		targetID, err := h.authorizePersonalReport(ctx, actor, in.ChildID)
		if err != nil {
			return nil, mapReportError(ctx, err, "authorize student csv export failed")
		}
		card, err := h.BuildStudentReportCard(ctx, actor, targetID, in.Curriculum, in.Grade, in.Locale)
		if err != nil {
			return nil, mapReportError(ctx, err, "build student csv report failed")
		}
		data, err := RenderStudentProgressCSV(card)
		if err != nil {
			return nil, mapReportError(ctx, err, "render student csv failed")
		}
		filename := safeCSVFilename("student-progress", card.Grade, card.Locale, card.LocalDate)
		return &huma.StreamResponse{
			Body: func(hc huma.Context) {
				setCSVHeaders(hc, filename)
				_, _ = hc.BodyWriter().Write(data)
			},
		}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "reports-class-card",
		Method:      http.MethodGet,
		Path:        "/api/v1/reports/classes/{classId}/report-card",
		Summary:     "Get bilingual printable class progress report card for an authorized teacher, school admin, or admin",
		Tags:        []string{"Reports"},
		Security:    authSecurity,
	}, func(ctx context.Context, in *classReportQuery) (*struct {
		CacheControl string `header:"Cache-Control"`
		Vary         string `header:"Vary"`
		Body         ClassReportCard
	}, error) {
		actor, err := h.requirePrincipal(ctx, in.CookieAccess, in.Authorization)
		if err != nil {
			return nil, err
		}
		if actor.Role != auth.RoleTeacher && actor.Role != auth.RoleSchoolAdmin && actor.Role != auth.RoleAdmin {
			return nil, huma.Error403Forbidden("teacher, school admin, or admin required")
		}
		card, err := h.BuildClassReportCard(ctx, actor, in.ClassID, in.Locale)
		if err != nil {
			return nil, mapReportError(ctx, mapClassError(err), "build class report card failed")
		}
		return &struct {
			CacheControl string `header:"Cache-Control"`
			Vary         string `header:"Vary"`
			Body         ClassReportCard
		}{
			CacheControl: "private, no-store",
			Vary:         "Cookie, Authorization",
			Body:         card,
		}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "reports-class-export-csv",
		Method:      http.MethodGet,
		Path:        "/api/v1/reports/classes/{classId}/export/csv",
		Summary:     "Download UTF-8 BOM formula-safe CSV class progress report for an authorized teacher, school admin, or admin",
		Tags:        []string{"Reports"},
		Security:    authSecurity,
		Responses:   csvExportResponses(),
	}, func(ctx context.Context, in *classReportQuery) (*huma.StreamResponse, error) {
		actor, err := h.requirePrincipal(ctx, in.CookieAccess, in.Authorization)
		if err != nil {
			return nil, err
		}
		if actor.Role != auth.RoleTeacher && actor.Role != auth.RoleSchoolAdmin && actor.Role != auth.RoleAdmin {
			return nil, huma.Error403Forbidden("teacher, school admin, or admin required")
		}
		card, err := h.BuildClassReportCard(ctx, actor, in.ClassID, in.Locale)
		if err != nil {
			return nil, mapReportError(ctx, mapClassError(err), "build class csv report failed")
		}
		data, err := RenderClassProgressCSV(card)
		if err != nil {
			return nil, mapReportError(ctx, err, "render class csv failed")
		}
		filename := safeCSVFilename("class-progress", card.Grade, card.Locale, card.LocalDate)
		return &huma.StreamResponse{
			Body: func(hc huma.Context) {
				setCSVHeaders(hc, filename)
				_, _ = hc.BodyWriter().Write(data)
			},
		}, nil
	})
}
