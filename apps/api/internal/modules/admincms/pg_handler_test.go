package admincms_test

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	_ "github.com/jackc/pgx/v5/stdlib"

	dbmigrations "github.com/dyaskur/planetlogi/apps/api/db"
	"github.com/dyaskur/planetlogi/apps/api/internal/config"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/admincms"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/auth"
	"github.com/dyaskur/planetlogi/apps/api/internal/server"
)

func testToken(t *testing.T, secret, subject string, role auth.Role) string {
	t.Helper()
	claims := auth.TokenClaims{
		Role:      role,
		TokenType: "access",
		RegisteredClaims: jwt.RegisteredClaims{
			Subject:   subject,
			ExpiresAt: jwt.NewNumericDate(time.Now().Add(time.Hour)),
		},
	}
	raw, err := jwt.NewWithClaims(jwt.SigningMethodHS256, claims).SignedString([]byte(secret))
	if err != nil {
		t.Fatal(err)
	}
	return raw
}

func openMigratedPool(t *testing.T) *pgxpool.Pool {
	t.Helper()
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL not set")
	}
	ctx := context.Background()
	sqlDB, err := sql.Open("pgx", dsn)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = sqlDB.Close() })
	if err := dbmigrations.Up(ctx, sqlDB); err != nil {
		t.Fatalf("dbmigrations.Up: %v", err)
	}
	pool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	return pool
}

func resetCMSTables(t *testing.T, pool *pgxpool.Pool) {
	t.Helper()
	if _, err := pool.Exec(context.Background(), `TRUNCATE TABLE help_ticket_messages, cms_audit_logs, cms_feedback_tickets, cms_questions RESTART IDENTITY`); err != nil {
		t.Fatalf("truncate cms tables: %v", err)
	}
}

func validQuestion(code string) admincms.CMSQuestion {
	return admincms.CMSQuestion{
		Code:           code,
		Grade:          4,
		SkillCode:      "g4_area_rect",
		Difficulty:     2,
		StemEN:         "What is 6 + 7 stars in total?",
		StemID:         "Berapa jumlah 6 + 7 bintang seluruhnya?",
		HintEN:         "Add 6 and 7 carefully.",
		HintID:         "Jumlahkan 6 dan 7 dengan teliti.",
		CorrectAnswer:  "13",
		SolutionStepEN: "6 + 7 = 13 stars.",
		SolutionStepID: "6 + 7 = 13 bintang.",
	}
}

func TestAdminCMSHTTPRBACAndWorkflow(t *testing.T) {
	cfg := config.Config{JWTAccessSecret: "test-secret"}
	authSvc := auth.NewService(cfg, nil, nil, nil)
	svc := admincms.NewService()
	app := server.New(server.Dependencies{
		Config:     cfg,
		Registrars: []server.ModuleRegistrar{admincms.NewHandler(svc, authSvc).RegisterRoutes},
	})

	do := func(method, path, body, subject string, role auth.Role) *httptest.ResponseRecorder {
		req := httptest.NewRequest(method, path, strings.NewReader(body))
		if body != "" {
			req.Header.Set("Content-Type", "application/json")
		}
		if role != "" {
			req.Header.Set("Authorization", "Bearer "+testToken(t, cfg.JWTAccessSecret, subject, role))
		}
		rec := httptest.NewRecorder()
		app.Router.ServeHTTP(rec, req)
		return rec
	}

	endpoints := []struct{ method, path, body string }{
		{"GET", "/api/v1/admin/cms/overview", ""},
		{"POST", "/api/v1/admin/cms/questions", `{"code":"rbac","grade":3,"skillCode":"g3_add","difficulty":2,"stemEn":"a","stemId":"b","hintEn":"","hintId":"","correctAnswer":"1","solutionStepEn":"","solutionStepId":""}`},
		{"POST", "/api/v1/admin/cms/questions/cms-q-1/submit-review", ""},
		{"POST", "/api/v1/admin/cms/questions/cms-q-1/review", `{"expectedContentHash":"test","decision":"APPROVED","checklist":{"mathCorrectnessVerified":true,"bilingualAccuracyVerified":true,"gradeAppropriatenessVerified":true,"solutionPedagogyVerified":true}}`},
		{"POST", "/api/v1/admin/cms/questions/cms-q-1/publish", ""},
		{"GET", "/api/v1/admin/cms/generator/preview", ""},
		{"POST", "/api/v1/admin/cms/feedback", `{"questionCode":"q1","locale":"en","message":"typo"}`},
		{"PATCH", "/api/v1/admin/cms/feedback/fb-1", `{"status":"IN_REVIEW"}`},
		{"GET", "/api/v1/admin/cms/audit-logs", ""},
	}

	for _, ep := range endpoints {
		if rec := do(ep.method, ep.path, ep.body, "anon", ""); rec.Code != http.StatusUnauthorized {
			t.Fatalf("%s %s unauth = %d, want 401", ep.method, ep.path, rec.Code)
		}
		for _, deniedRole := range []auth.Role{auth.RoleStudent, auth.RoleParent, auth.RoleTeacher, auth.RoleSchoolAdmin} {
			if rec := do(ep.method, ep.path, ep.body, "user-denied", deniedRole); rec.Code != http.StatusForbidden {
				t.Fatalf("%s %s role %s = %d, want 403", ep.method, ep.path, deniedRole, rec.Code)
			}
		}
	}

	// Forged status/updatedAt must return 422.
	if rec := do("POST", "/api/v1/admin/cms/questions", `{"id":"cms-q-1","status":"PUBLISHED","updatedAt":"2026-01-01T00:00:00Z","code":"x","grade":3,"skillCode":"s","difficulty":2,"stemEn":"a","stemId":"b","hintEn":"","hintId":"","correctAnswer":"1","solutionStepEn":"","solutionStepId":""}`, "editor-1", auth.RoleContentEditor); rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("forged status = %d, want 422: %s", rec.Code, rec.Body.String())
	}

	// Full HTTP workflow: save -> submit -> self-review 403 -> independent review 200 -> publish 200.
	draftBody := `{"code":"http_flow_1","grade":4,"skillCode":"g4_area_rect","difficulty":2,"stemEn":"What is 6 + 7?","stemId":"Berapa 6 + 7?","hintEn":"Add them.","hintId":"Jumlahkan.","correctAnswer":"13","solutionStepEn":"6 + 7 = 13","solutionStepId":"6 + 7 = 13"}`
	saveRec := do("POST", "/api/v1/admin/cms/questions", draftBody, "editor-1", auth.RoleContentEditor)
	if saveRec.Code != http.StatusOK {
		t.Fatalf("save = %d: %s", saveRec.Code, saveRec.Body.String())
	}
	var saved admincms.CMSQuestion
	if err := json.Unmarshal(saveRec.Body.Bytes(), &saved); err != nil {
		t.Fatal(err)
	}
	if rec := do("POST", "/api/v1/admin/cms/questions/"+saved.ID+"/publish", "", "editor-1", auth.RoleContentEditor); rec.Code != http.StatusConflict {
		t.Fatalf("unreviewed publish = %d, want 409: %s", rec.Code, rec.Body.String())
	}
	if rec := do("POST", "/api/v1/admin/cms/questions/"+saved.ID+"/submit-review", "", "editor-1", auth.RoleContentEditor); rec.Code != http.StatusOK {
		t.Fatalf("submit review = %d: %s", rec.Code, rec.Body.String())
	}
	approveBody := `{"expectedContentHash":"` + saved.ContentHash + `","decision":"APPROVED","checklist":{"mathCorrectnessVerified":true,"bilingualAccuracyVerified":true,"gradeAppropriatenessVerified":true,"solutionPedagogyVerified":true},"notes":"Checked"}`
	if rec := do("POST", "/api/v1/admin/cms/questions/"+saved.ID+"/review", strings.Replace(approveBody, saved.ContentHash, "stale", 1), "admin-1", auth.RoleAdmin); rec.Code != http.StatusConflict {
		t.Fatalf("stale review = %d, want 409", rec.Code)
	}
	if rec := do("POST", "/api/v1/admin/cms/questions/"+saved.ID+"/review", approveBody, "editor-1", auth.RoleContentEditor); rec.Code != http.StatusForbidden {
		t.Fatalf("self review = %d, want 403: %s", rec.Code, rec.Body.String())
	}
	if rec := do("POST", "/api/v1/admin/cms/questions/"+saved.ID+"/review", approveBody, "admin-1", auth.RoleAdmin); rec.Code != http.StatusOK {
		t.Fatalf("independent review = %d: %s", rec.Code, rec.Body.String())
	}
	if rec := do("POST", "/api/v1/admin/cms/questions/"+saved.ID+"/publish", "", "admin-1", auth.RoleAdmin); rec.Code != http.StatusOK {
		t.Fatalf("publish = %d: %s", rec.Code, rec.Body.String())
	}
	// Duplicate code returns 409.
	if rec := do("POST", "/api/v1/admin/cms/questions", draftBody, "editor-1", auth.RoleContentEditor); rec.Code != http.StatusConflict {
		t.Fatalf("duplicate code = %d, want 409", rec.Code)
	}
}

func TestAdminCMSPersistsAcrossRestartPG(t *testing.T) {
	pool := openMigratedPool(t)
	resetCMSTables(t, pool)
	t.Cleanup(func() { resetCMSTables(t, pool) })
	ctx := context.Background()

	svc1 := admincms.NewServiceWithPG(pool)
	saved, err := svc1.SaveQuestionWithRoleContext(ctx, "editor-1", string(auth.RoleContentEditor), validQuestion("g4_pg_persist_test"))
	if err != nil {
		t.Fatalf("SaveQuestion: %v", err)
	}
	if _, err := svc1.SubmitForReviewContext(ctx, "editor-1", string(auth.RoleContentEditor), saved.ID); err != nil {
		t.Fatalf("SubmitForReview: %v", err)
	}
	if _, err := svc1.ReviewQuestionContext(ctx, "editor-2", string(auth.RoleContentEditor), saved.ID, admincms.EditorialReviewInput{
		ExpectedContentHash: saved.ContentHash,
		Decision:            admincms.ReviewDecisionApproved,
		Checklist: admincms.EditorialReviewChecklist{
			MathCorrectnessVerified:      true,
			BilingualAccuracyVerified:    true,
			GradeAppropriatenessVerified: true,
			SolutionPedagogyVerified:     true,
		},
		Notes: "Verified across EN and ID.",
	}); err != nil {
		t.Fatalf("ReviewQuestion: %v", err)
	}
	if _, err := svc1.PublishQuestionWithRoleContext(ctx, "editor-2", string(auth.RoleContentEditor), saved.ID); err != nil {
		t.Fatalf("PublishQuestion: %v", err)
	}
	fb, err := svc1.CreateFeedbackContext(ctx, "editor-1", string(auth.RoleContentEditor), admincms.FeedbackCreateInput{
		QuestionCode: "g4_pg_persist_test",
		Locale:       "id",
		Message:      "Perjelas satuan bintang.",
	})
	if err != nil {
		t.Fatalf("CreateFeedback: %v", err)
	}
	if _, err := svc1.UpdateFeedbackWithNoteContext(ctx, "admin-1", string(auth.RoleAdmin), fb.ID, "RESOLVED", "Updated wording."); err != nil {
		t.Fatalf("UpdateFeedbackWithNote: %v", err)
	}

	auditCountBefore := len(svc1.ListAuditLogs())

	// Simulate full service restart with a fresh Service instance.
	svc2 := admincms.NewServiceWithPG(pool)
	questions, err := svc2.ListQuestionsContext(ctx)
	if err != nil {
		t.Fatal(err)
	}
	var foundQ *admincms.CMSQuestion
	for i := range questions {
		if questions[i].Code == "g4_pg_persist_test" {
			foundQ = &questions[i]
		}
	}
	if foundQ == nil || foundQ.Status != "PUBLISHED" || foundQ.PublishedBy != "editor-2" || foundQ.AuthorID != "editor-1" {
		t.Fatalf("published question lost or incomplete after restart: %+v", foundQ)
	}
	if foundQ.Review == nil || foundQ.Review.Decision != admincms.ReviewDecisionApproved || foundQ.Review.ReviewerID != "editor-2" || foundQ.ContentHash == "" {
		t.Fatalf("editorial review metadata lost after restart: %+v", foundQ.Review)
	}

	// Duplicate code rejected across restart without creating phantom audit rows.
	if _, err := svc2.SaveQuestionWithRoleContext(ctx, "editor-1", string(auth.RoleContentEditor), admincms.CMSQuestion{Code: "g4_pg_persist_test", Grade: 4}); !errors.Is(err, admincms.ErrDuplicateCode) {
		t.Fatalf("expected ErrDuplicateCode across restart, got %v", err)
	}
	logsAfter, err := svc2.ListAuditLogsContext(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if len(logsAfter) != auditCountBefore {
		t.Fatalf("audit count changed on rejected duplicate write: got %d want %d", len(logsAfter), auditCountBefore)
	}

	// Feedback ticket and resolution note survive restart.
	fbs, err := svc2.ListFeedbackContext(ctx)
	if err != nil {
		t.Fatal(err)
	}
	var foundFB bool
	for _, ticket := range fbs {
		if ticket.ID == fb.ID && ticket.Status == "RESOLVED" && ticket.ResolutionNote == "Updated wording." && ticket.UpdatedBy == "admin-1" {
			foundFB = true
		}
	}
	if !foundFB {
		t.Fatalf("feedback ticket lost after restart: %+v", fbs)
	}

	// Non-staff help feedback uses non-identifying constant actor_id in cms_audit_logs while
	// preserving role and ticket traceability; staff attribution keeps real actor_id.
	rawStudentID := "stu-pg-privacy-uuid-9999"
	authSvc := auth.NewService(config.Config{JWTAccessSecret: "pg-help-secret"}, nil, nil, nil)
	helpHandler := admincms.NewHandler(svc2, authSvc)
	helpApp := server.New(server.Dependencies{
		Config:     config.Config{JWTAccessSecret: "pg-help-secret"},
		Registrars: []server.ModuleRegistrar{helpHandler.RegisterRoutes},
	})
	stuReq := httptest.NewRequest(http.MethodPost, "/api/v1/help/feedback", strings.NewReader(`{"locale":"en","message":"Need help with audio."}`))
	stuReq.Header.Set("Content-Type", "application/json")
	stuReq.Header.Set("Authorization", "Bearer "+testToken(t, "pg-help-secret", rawStudentID, auth.RoleStudent))
	stuRec := httptest.NewRecorder()
	helpApp.Router.ServeHTTP(stuRec, stuReq)
	if stuRec.Code != http.StatusCreated {
		t.Fatalf("student help feedback = %d: %s", stuRec.Code, stuRec.Body.String())
	}
	var stuReceipt admincms.HelpFeedbackReceipt
	if err := json.Unmarshal(stuRec.Body.Bytes(), &stuReceipt); err != nil {
		t.Fatal(err)
	}
	var dbActorID, dbActorRole, dbSummary, dbDetails string
	if err := pool.QueryRow(ctx, `
		SELECT actor_id, actor_role, summary, details_json::text
		FROM cms_audit_logs
		WHERE action = 'CREATE_FEEDBACK' AND target_id = $1
		LIMIT 1
	`, stuReceipt.ID).Scan(&dbActorID, &dbActorRole, &dbSummary, &dbDetails); err != nil {
		t.Fatalf("query student help audit row: %v", err)
	}
	if dbActorID != admincms.HelpFeedbackNonStaffAuditActorID || dbActorRole != string(auth.RoleStudent) {
		t.Fatalf("unexpected student help audit actor=(%q,%q)", dbActorID, dbActorRole)
	}
	if strings.Contains(dbActorID+dbSummary+dbDetails, rawStudentID) {
		t.Fatalf("raw student ID leaked into cms_audit_logs: actor=%q summary=%q details=%q", dbActorID, dbSummary, dbDetails)
	}

	// Editing published question in svc2 invalidates approval and persists DRAFT across svc3 restart.
	editCopy := *foundQ
	editCopy.StemEN = "What is 6 + 8 stars in total?"
	if _, err := svc2.SaveQuestionWithRoleContext(ctx, "editor-1", string(auth.RoleContentEditor), editCopy); err != nil {
		t.Fatal(err)
	}
	svc3 := admincms.NewServiceWithPG(pool)
	reloaded, err := svc3.GetQuestionContext(ctx, foundQ.ID)
	if err != nil {
		t.Fatal(err)
	}
	if reloaded.Status != "DRAFT" || reloaded.Review == nil || !reloaded.Review.InvalidatedByEdit {
		t.Fatalf("expected DRAFT with invalidated review after restart, got %+v", reloaded)
	}
	if _, err := svc3.PublishQuestionWithRoleContext(ctx, "editor-2", string(auth.RoleContentEditor), reloaded.ID); !errors.Is(err, admincms.ErrEditorialReviewRequired) {
		t.Fatalf("expected ErrEditorialReviewRequired after restart, got %v", err)
	}
}

func TestAdminCMSStaleHashReviewConflictPG(t *testing.T) {
	pool := openMigratedPool(t)
	resetCMSTables(t, pool)
	t.Cleanup(func() { resetCMSTables(t, pool) })
	ctx := context.Background()

	cfg := config.Config{JWTAccessSecret: "test-secret"}
	authSvc := auth.NewService(cfg, nil, nil, nil)
	svc := admincms.NewServiceWithPG(pool)
	app := server.New(server.Dependencies{
		Config:     cfg,
		Registrars: []server.ModuleRegistrar{admincms.NewHandler(svc, authSvc).RegisterRoutes},
	})
	role := string(auth.RoleContentEditor)

	saved, err := svc.SaveQuestionWithRoleContext(ctx, "author-1", role, validQuestion("g4_pg_stale_hash"))
	if err != nil {
		t.Fatalf("SaveQuestion: %v", err)
	}
	firstReview, err := svc.SubmitForReviewContext(ctx, "author-1", role, saved.ID)
	if err != nil {
		t.Fatalf("SubmitForReview: %v", err)
	}
	staleHash := firstReview.ContentHash

	edited := firstReview
	edited.HintEN = "Add 6 and 7 carefully, then double-check the sum."
	if _, err := svc.SaveQuestionWithRoleContext(ctx, "author-1", role, edited); err != nil {
		t.Fatalf("SaveQuestion edit: %v", err)
	}
	current, err := svc.SubmitForReviewContext(ctx, "author-1", role, saved.ID)
	if err != nil {
		t.Fatalf("SubmitForReview after edit: %v", err)
	}
	if current.ContentHash == staleHash || staleHash == "" {
		t.Fatalf("expected a new content hash after edit: stale=%q current=%q", staleHash, current.ContentHash)
	}
	if current.Status != "REVIEW" || current.Review == nil || current.Review.Decision != admincms.ReviewDecisionPending {
		t.Fatalf("expected REVIEW/PENDING before stale conflicts: %+v", current)
	}

	logsBefore, err := svc.ListAuditLogsContext(ctx)
	if err != nil {
		t.Fatalf("ListAuditLogs: %v", err)
	}

	checklist := admincms.EditorialReviewChecklist{
		MathCorrectnessVerified:      true,
		BilingualAccuracyVerified:    true,
		GradeAppropriatenessVerified: true,
		SolutionPedagogyVerified:     true,
	}
	for _, decision := range []string{admincms.ReviewDecisionApproved, admincms.ReviewDecisionChangesRequested} {
		for _, stale := range []string{staleHash, ""} {
			payload, err := json.Marshal(admincms.EditorialReviewInput{
				ExpectedContentHash: stale,
				Decision:            decision,
				Checklist:           checklist,
				Notes:               "Reviewed earlier content.",
			})
			if err != nil {
				t.Fatal(err)
			}
			req := httptest.NewRequest(http.MethodPost, "/api/v1/admin/cms/questions/"+saved.ID+"/review", strings.NewReader(string(payload)))
			req.Header.Set("Content-Type", "application/json")
			req.Header.Set("Authorization", "Bearer "+testToken(t, cfg.JWTAccessSecret, "reviewer-1", auth.RoleContentEditor))
			rec := httptest.NewRecorder()
			app.Router.ServeHTTP(rec, req)
			if rec.Code != http.StatusConflict {
				t.Fatalf("%s stale review (hash=%q) = %d, want 409: %s", decision, stale, rec.Code, rec.Body.String())
			}
			var errBody struct {
				Detail string `json:"detail"`
			}
			if err := json.Unmarshal(rec.Body.Bytes(), &errBody); err != nil {
				t.Fatal(err)
			}
			if errBody.Detail != admincms.ErrReviewConflict.Error() {
				t.Fatalf("%s stale review detail = %q, want %q", decision, errBody.Detail, admincms.ErrReviewConflict.Error())
			}
		}
	}

	reloaded, err := svc.GetQuestionContext(ctx, saved.ID)
	if err != nil {
		t.Fatalf("GetQuestion: %v", err)
	}
	if reloaded.Status != "REVIEW" || reloaded.ContentHash != current.ContentHash ||
		reloaded.Review == nil || reloaded.Review.Decision != admincms.ReviewDecisionPending ||
		reloaded.Review.SubmittedContentHash != current.ContentHash {
		t.Fatalf("stale review conflict mutated locked row: %+v", reloaded)
	}
	logsAfter, err := svc.ListAuditLogsContext(ctx)
	if err != nil {
		t.Fatalf("ListAuditLogs after conflicts: %v", err)
	}
	if len(logsAfter) != len(logsBefore) {
		t.Fatalf("stale review conflict wrote audit log: before=%d after=%d", len(logsBefore), len(logsAfter))
	}
	for _, entry := range logsAfter {
		if entry.TargetID == saved.ID && (entry.Action == "REVIEW_APPROVED" || entry.Action == "REVIEW_CHANGES_REQUESTED") {
			t.Fatalf("stale review conflict recorded review audit entry: %+v", entry)
		}
	}
}

func TestAdminCMSConcurrentWritesPG(t *testing.T) {
	pool := openMigratedPool(t)
	resetCMSTables(t, pool)
	t.Cleanup(func() { resetCMSTables(t, pool) })
	ctx := context.Background()

	svcA := admincms.NewServiceWithPG(pool)
	svcB := admincms.NewServiceWithPG(pool)

	const total = 10
	errs := make(chan error, total)
	var wg sync.WaitGroup
	for i := 0; i < total; i++ {
		wg.Add(1)
		go func(idx int) {
			defer wg.Done()
			svc := svcA
			if idx%2 == 1 {
				svc = svcB
			}
			_, err := svc.SaveQuestionWithRoleContext(ctx, fmt.Sprintf("editor-%d", idx), string(auth.RoleContentEditor), validQuestion(fmt.Sprintf("g4_conc_%d", idx)))
			if err != nil {
				errs <- err
			}
		}(i)
	}
	wg.Wait()
	close(errs)
	for err := range errs {
		t.Fatalf("concurrent SaveQuestion failed: %v", err)
	}

	svcCheck := admincms.NewServiceWithPG(pool)
	qs, err := svcCheck.ListQuestionsContext(ctx)
	if err != nil {
		t.Fatal(err)
	}
	// Seed question + 10 concurrent questions.
	if len(qs) != total+1 {
		t.Fatalf("expected %d questions after concurrent writes, got %d", total+1, len(qs))
	}
}

func TestAdminCMSLegacySharedStateMigrationPG(t *testing.T) {
	pool := openMigratedPool(t)
	resetCMSTables(t, pool)
	ctx := context.Background()
	t.Cleanup(func() {
		_, _ = pool.Exec(context.Background(), `DELETE FROM shared_state WHERE scope = 'admin_cms' AND key = 'state_v1'`)
		resetCMSTables(t, pool)
	})

	legacy := map[string]any{
		"questions": map[string]any{
			"legacy-q-1": map[string]any{
				"id":             "legacy-q-1",
				"code":           "g3_legacy_item",
				"grade":          3,
				"skillCode":      "g3_fractions_add",
				"difficulty":     2,
				"status":         "PUBLISHED",
				"stemEn":         "What is 1/3 + 1/3?",
				"stemId":         "Berapa 1/3 + 1/3?",
				"hintEn":         "Keep denominator 3.",
				"hintId":         "Pertahankan penyebut 3.",
				"correctAnswer":  "2/3",
				"solutionStepEn": "1/3 + 1/3 = 2/3",
				"solutionStepId": "1/3 + 1/3 = 2/3",
				"updatedAt":      time.Now().UTC(),
			},
		},
		"qOrder":   []string{"legacy-q-1"},
		"feedback": map[string]any{},
		"fbOrder":  []string{},
		"auditLogs": []map[string]any{
			{
				"id":         "aud-1",
				"actorId":    "legacy-admin",
				"action":     "SAVE_QUESTION",
				"targetType": "QUESTION",
				"targetId":   "legacy-q-1",
				"summary":    "Legacy entry",
				"recordedAt": time.Now().UTC(),
			},
		},
	}
	raw, _ := json.Marshal(legacy)
	if _, err := pool.Exec(ctx, `
		INSERT INTO shared_state (scope, key, payload, updated_at)
		VALUES ('admin_cms', 'state_v1', $1::jsonb, NOW())
		ON CONFLICT (scope, key) DO UPDATE SET payload = EXCLUDED.payload
	`, raw); err != nil {
		t.Fatal(err)
	}

	svc := admincms.NewServiceWithPG(pool)
	q, err := svc.GetQuestionContext(ctx, "legacy-q-1")
	if err != nil {
		t.Fatalf("expected migrated legacy question: %v", err)
	}
	if q.Code != "g3_legacy_item" || q.ContentHash == "" {
		t.Fatalf("unexpected migrated question: %+v", q)
	}
	// Migration must NOT fabricate human review approval.
	if q.Review == nil || q.Review.Decision != admincms.ReviewDecisionPending {
		t.Fatalf("legacy migration fabricated review approval: %+v", q.Review)
	}
	logs, err := svc.ListAuditLogsContext(ctx)
	if err != nil {
		t.Fatal(err)
	}
	var sawLegacy, sawMigrate bool
	for _, l := range logs {
		if l.Action == "SAVE_QUESTION" && l.ActorID == "legacy-admin" {
			sawLegacy = true
		}
		if l.Action == "MIGRATE_LEGACY_STATE" {
			sawMigrate = true
		}
	}
	if !sawLegacy || !sawMigrate {
		t.Fatalf("expected migrated legacy audit log + MIGRATE_LEGACY_STATE entry, got %+v", logs)
	}
}

func TestQuestionReportReferenceSurvivesRestartAndTriagePG(t *testing.T) {
	pool := openMigratedPool(t)
	resetCMSTables(t, pool)
	ctx := context.Background()

	want := admincms.FeedbackQuestionRef{TemplateCode: "g3_equiv_fraction", Seed: "-1798412345678901235", Mode: "ASTRO_QUIZ", Reason: "PICTURE"}
	svc := admincms.NewServiceWithPG(pool)
	report, err := svc.CreateFeedbackContext(ctx, admincms.HelpFeedbackNonStaffAuditActorID, string(auth.RoleStudent), admincms.FeedbackCreateInput{
		QuestionCode: admincms.QuestionReportCode,
		Locale:       "id",
		Question:     &want,
	})
	if err != nil {
		t.Fatalf("create question report: %v", err)
	}
	plain, err := svc.CreateFeedbackContext(ctx, admincms.HelpFeedbackNonStaffAuditActorID, string(auth.RoleParent), admincms.FeedbackCreateInput{
		QuestionCode: admincms.HelpFeedbackQuestionCode,
		Locale:       "en",
		Message:      "Printing question",
	})
	if err != nil {
		t.Fatalf("create help ticket: %v", err)
	}

	restarted := admincms.NewServiceWithPG(pool)
	triaged, err := restarted.UpdateFeedbackWithNoteContext(ctx, "editor-1", string(auth.RoleContentEditor), report.ID, "RESOLVED", "Fixed the picture.")
	if err != nil {
		t.Fatalf("triage: %v", err)
	}
	if triaged.Question == nil || *triaged.Question != want {
		t.Fatalf("triage lost the question reference: %+v", triaged.Question)
	}
	tickets, err := restarted.ListFeedbackContext(ctx)
	if err != nil {
		t.Fatal(err)
	}
	seen := 0
	for _, fb := range tickets {
		switch fb.ID {
		case report.ID:
			seen++
			if fb.Question == nil || *fb.Question != want || fb.Message != "" {
				t.Fatalf("report ticket = %+v, question %+v", fb, fb.Question)
			}
		case plain.ID:
			seen++
			if fb.Question != nil {
				t.Fatalf("help ticket gained a question reference: %+v", fb.Question)
			}
		}
	}
	if seen != 2 {
		t.Fatalf("saw %d of 2 tickets", seen)
	}
}
