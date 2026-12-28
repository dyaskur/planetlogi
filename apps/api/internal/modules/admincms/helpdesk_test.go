package admincms_test

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"

	"github.com/dyaskur/planetlogi/apps/api/internal/config"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/admincms"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/auth"
	"github.com/dyaskur/planetlogi/apps/api/internal/server"
)

func helpdeskToken(t *testing.T, cfg config.Config, subject string, role auth.Role) string {
	t.Helper()
	claims := auth.TokenClaims{
		Role:      role,
		TokenType: "access",
		RegisteredClaims: jwt.RegisteredClaims{
			Subject:   subject,
			ExpiresAt: jwt.NewNumericDate(time.Now().Add(time.Hour)),
		},
	}
	raw, err := jwt.NewWithClaims(jwt.SigningMethodHS256, claims).SignedString([]byte(cfg.JWTAccessSecret))
	if err != nil {
		t.Fatal(err)
	}
	return raw
}

type helpdeskHarness struct {
	t       *testing.T
	app     *server.App
	cfg     config.Config
	handler *admincms.Handler
	do      func(method, path, body, token string) *httptest.ResponseRecorder
}

func newHelpdeskHarness(t *testing.T) *helpdeskHarness {
	t.Helper()
	cfg := config.Config{JWTAccessSecret: "helpdesk-test-secret"}
	authSvc := auth.NewService(cfg, nil, nil, nil)
	handler := admincms.NewHandler(admincms.NewService(), authSvc)
	app := server.New(server.Dependencies{Config: cfg, Registrars: []server.ModuleRegistrar{handler.RegisterRoutes}})
	do := func(method, path, body, token string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(method, path, strings.NewReader(body))
		if body != "" {
			req.Header.Set("Content-Type", "application/json")
		}
		if token != "" {
			req.Header.Set("Authorization", "Bearer "+token)
		}
		rec := httptest.NewRecorder()
		app.Router.ServeHTTP(rec, req)
		return rec
	}
	return &helpdeskHarness{t: t, app: app, cfg: cfg, handler: handler, do: do}
}

func assertPrivateTicketHeaders(t *testing.T, label string, rec *httptest.ResponseRecorder) {
	t.Helper()
	if got := rec.Header().Get("Cache-Control"); got != "private, no-store" {
		t.Fatalf("%s Cache-Control = %q, want private, no-store", label, got)
	}
	if got := rec.Header().Get("Vary"); got != "Cookie, Authorization" {
		t.Fatalf("%s Vary = %q, want Cookie, Authorization", label, got)
	}
}

func TestHelpdeskTicketsOwnershipRepliesAndPrivacyHeaders(t *testing.T) {
	h := newHelpdeskHarness(t)
	studentA := helpdeskToken(t, h.cfg, "stu-private-A", auth.RoleStudent)
	studentB := helpdeskToken(t, h.cfg, "stu-private-B", auth.RoleStudent)
	parent := helpdeskToken(t, h.cfg, "parent-private-1", auth.RoleParent)
	admin := helpdeskToken(t, h.cfg, "admin-support-1", auth.RoleAdmin)

	createTicket := func(token, message string) string {
		t.Helper()
		rec := h.do(http.MethodPost, "/api/v1/help/feedback", `{"locale":"en","message":"`+message+`"}`, token)
		if rec.Code != http.StatusCreated {
			t.Fatalf("create ticket = %d, want 201: %s", rec.Code, rec.Body.String())
		}
		var receipt admincms.HelpFeedbackReceipt
		if err := json.Unmarshal(rec.Body.Bytes(), &receipt); err != nil || receipt.ID == "" {
			t.Fatalf("decode receipt: %v (%s)", err, rec.Body.String())
		}
		return receipt.ID
	}
	ticketA := createTicket(studentA, "Ticket A")
	ticketB := createTicket(studentB, "Ticket B")

	// User A lists only their own ticket, and student B cannot see or reply to it.
	listA := h.do(http.MethodGet, "/api/v1/help/tickets", "", studentA)
	if listA.Code != http.StatusOK {
		t.Fatalf("list A = %d: %s", listA.Code, listA.Body.String())
	}
	assertPrivateTicketHeaders(t, "GET /help/tickets", listA)
	var listResp struct {
		Tickets []admincms.HelpTicketSummary `json:"tickets"`
	}
	if err := json.Unmarshal(listA.Body.Bytes(), &listResp); err != nil {
		t.Fatalf("decode list A: %v", err)
	}
	if len(listResp.Tickets) != 1 || listResp.Tickets[0].ID != ticketA {
		t.Fatalf("list A = %+v, want only %s", listResp.Tickets, ticketA)
	}
	if listResp.Tickets[0].Status != "OPEN" || listResp.Tickets[0].Category != admincms.TicketCategoryGeneral {
		t.Fatalf("list A ticket = %+v, want OPEN GENERAL", listResp.Tickets[0])
	}

	if rec := h.do(http.MethodGet, "/api/v1/help/tickets/"+ticketA, "", studentB); rec.Code != http.StatusNotFound {
		t.Fatalf("student B reading A's ticket = %d, want 404: %s", rec.Code, rec.Body.String())
	}
	assertPrivateTicketHeaders(t, "GET foreign ticket 404", h.do(http.MethodGet, "/api/v1/help/tickets/"+ticketA, "", studentB))
	if rec := h.do(http.MethodPost, "/api/v1/help/tickets/"+ticketA+"/replies", `{"message":"Intrusion"}`, studentB); rec.Code != http.StatusNotFound {
		t.Fatalf("student B replying to A's ticket = %d, want 404: %s", rec.Code, rec.Body.String())
	}
	if rec := h.do(http.MethodGet, "/api/v1/help/tickets/"+ticketB, "", studentA); rec.Code != http.StatusNotFound {
		t.Fatalf("student A reading B's ticket = %d, want 404: %s", rec.Code, rec.Body.String())
	}

	// Signed out users are rejected with 401 and private headers still apply.
	unauth := h.do(http.MethodGet, "/api/v1/help/tickets", "", "")
	if unauth.Code != http.StatusUnauthorized {
		t.Fatalf("unauthenticated ticket list = %d, want 401", unauth.Code)
	}
	assertPrivateTicketHeaders(t, "GET unauthenticated tickets 401", unauth)

	// Owner posts a public reply.
	replyARec := h.do(http.MethodPost, "/api/v1/help/tickets/"+ticketA+"/replies", `{"message":"Any update?"}`, studentA)
	if replyARec.Code != http.StatusCreated {
		t.Fatalf("user reply = %d, want 201: %s", replyARec.Code, replyARec.Body.String())
	}
	assertPrivateTicketHeaders(t, "POST user reply", replyARec)
	var replyDetail admincms.HelpTicketDetail
	if err := json.Unmarshal(replyARec.Body.Bytes(), &replyDetail); err != nil {
		t.Fatalf("decode user reply: %v", err)
	}
	if len(replyDetail.Messages) != 1 || replyDetail.Messages[0].Body != "Any update?" ||
		replyDetail.Messages[0].Visibility != admincms.TicketVisibilityPublic ||
		replyDetail.Messages[0].AuthorRole != string(auth.RoleStudent) || replyDetail.ReplyCount != 1 {
		t.Fatalf("user reply detail = %+v", replyDetail)
	}

	// Non-staff users cannot access the staff support queue or post staff messages.
	for _, endpoint := range []struct{ method, path, body string }{
		{http.MethodGet, "/api/v1/admin/help/tickets", ""},
		{http.MethodPost, "/api/v1/admin/help/tickets/" + ticketA + "/messages", `{"visibility":"PUBLIC_REPLY","body":"spoof"}`},
	} {
		if rec := h.do(endpoint.method, endpoint.path, endpoint.body, parent); rec.Code != http.StatusForbidden {
			t.Fatalf("non-staff %s %s = %d, want 403", endpoint.method, endpoint.path, rec.Code)
		}
		if rec := h.do(endpoint.method, endpoint.path, endpoint.body, ""); rec.Code != http.StatusUnauthorized {
			t.Fatalf("unauthenticated %s %s = %d, want 401", endpoint.method, endpoint.path, rec.Code)
		}
	}

	// Staff sees both tickets, posts an internal note and a public reply.
	staffQueue := h.do(http.MethodGet, "/api/v1/admin/help/tickets?locale=en", "", admin)
	if staffQueue.Code != http.StatusOK {
		t.Fatalf("staff queue = %d: %s", staffQueue.Code, staffQueue.Body.String())
	}
	assertPrivateTicketHeaders(t, "GET admin support queue", staffQueue)
	if strings.Contains(staffQueue.Body.String(), "stu-private-A") || strings.Contains(staffQueue.Body.String(), "stu-private-B") {
		t.Fatalf("staff queue leaked raw submitter ID: %s", staffQueue.Body.String())
	}
	var queueResp struct {
		Tickets []admincms.SupportTicket `json:"tickets"`
	}
	if err := json.Unmarshal(staffQueue.Body.Bytes(), &queueResp); err != nil {
		t.Fatalf("decode staff queue: %v", err)
	}
	if len(queueResp.Tickets) != 2 {
		t.Fatalf("staff queue tickets = %d, want 2", len(queueResp.Tickets))
	}

	internalRec := h.do(http.MethodPost, "/api/v1/admin/help/tickets/"+ticketA+"/messages", `{"visibility":"INTERNAL_NOTE","body":"Internal secret only for staff"}`, admin)
	if internalRec.Code != http.StatusCreated {
		t.Fatalf("staff internal note = %d, want 201: %s", internalRec.Code, internalRec.Body.String())
	}
	assertPrivateTicketHeaders(t, "POST admin internal note", internalRec)
	publicRec := h.do(http.MethodPost, "/api/v1/admin/help/tickets/"+ticketA+"/messages", `{"visibility":"PUBLIC_REPLY","body":"We are looking into it."}`, admin)
	if publicRec.Code != http.StatusCreated {
		t.Fatalf("staff public reply = %d, want 201: %s", publicRec.Code, publicRec.Body.String())
	}
	assertPrivateTicketHeaders(t, "POST admin public reply", publicRec)
	var staffDetail admincms.SupportTicket
	if err := json.Unmarshal(publicRec.Body.Bytes(), &staffDetail); err != nil {
		t.Fatalf("decode staff message response: %v", err)
	}
	if len(staffDetail.Messages) != 3 {
		t.Fatalf("staff messages = %d, want 3 (user reply + internal note + public reply)", len(staffDetail.Messages))
	}

	// Owner sees public replies only; internal notes are never leaked and staff IDs are not exposed.
	ownerDetailRec := h.do(http.MethodGet, "/api/v1/help/tickets/"+ticketA, "", studentA)
	if ownerDetailRec.Code != http.StatusOK {
		t.Fatalf("owner detail = %d: %s", ownerDetailRec.Code, ownerDetailRec.Body.String())
	}
	assertPrivateTicketHeaders(t, "GET owner ticket detail", ownerDetailRec)
	if strings.Contains(ownerDetailRec.Body.String(), "Internal secret only for staff") || strings.Contains(ownerDetailRec.Body.String(), admincms.TicketVisibilityInternal) {
		t.Fatalf("owner detail leaked internal note: %s", ownerDetailRec.Body.String())
	}
	if strings.Contains(ownerDetailRec.Body.String(), "admin-support-1") {
		t.Fatalf("owner detail leaked staff author ID: %s", ownerDetailRec.Body.String())
	}
	var ownerDetail admincms.HelpTicketDetail
	if err := json.Unmarshal(ownerDetailRec.Body.Bytes(), &ownerDetail); err != nil {
		t.Fatalf("decode owner detail: %v", err)
	}
	if len(ownerDetail.Messages) != 2 {
		t.Fatalf("owner public messages = %d, want 2", len(ownerDetail.Messages))
	}
	for _, msg := range ownerDetail.Messages {
		if msg.Visibility != admincms.TicketVisibilityPublic {
			t.Fatalf("owner received non-public visibility %q", msg.Visibility)
		}
	}
	if ownerDetail.Messages[1].Body != "We are looking into it." || ownerDetail.Messages[1].AuthorRole != "SUPPORT" || ownerDetail.Messages[1].AuthorID != "" {
		t.Fatalf("sanitized support message = %+v", ownerDetail.Messages[1])
	}
	if ownerDetail.ReplyCount != 2 {
		t.Fatalf("owner replyCount = %d, want 2 public replies", ownerDetail.ReplyCount)
	}

	// Resolved tickets can be reopened by a user reply; without reopen the status stays RESOLVED.
	if rec := h.do(http.MethodPatch, "/api/v1/admin/cms/feedback/"+ticketA, `{"status":"RESOLVED"}`, admin); rec.Code != http.StatusOK {
		t.Fatalf("resolve ticket = %d: %s", rec.Code, rec.Body.String())
	}
	reopenRec := h.do(http.MethodPost, "/api/v1/help/tickets/"+ticketA+"/replies", `{"message":"Still happening","reopen":true}`, studentA)
	if reopenRec.Code != http.StatusCreated {
		t.Fatalf("reopen reply = %d: %s", reopenRec.Code, reopenRec.Body.String())
	}
	var reopened admincms.HelpTicketDetail
	if err := json.Unmarshal(reopenRec.Body.Bytes(), &reopened); err != nil {
		t.Fatal(err)
	}
	if reopened.Status != "OPEN" {
		t.Fatalf("reopened status = %q, want OPEN", reopened.Status)
	}

	if rec := h.do(http.MethodPatch, "/api/v1/admin/cms/feedback/"+ticketA, `{"status":"RESOLVED"}`, admin); rec.Code != http.StatusOK {
		t.Fatalf("re-resolve ticket = %d: %s", rec.Code, rec.Body.String())
	}
	stayRec := h.do(http.MethodPost, "/api/v1/help/tickets/"+ticketA+"/replies", `{"message":"Thanks, noted."}`, studentA)
	if stayRec.Code != http.StatusCreated {
		t.Fatalf("reply while resolved = %d: %s", stayRec.Code, stayRec.Body.String())
	}
	var stayed admincms.HelpTicketDetail
	if err := json.Unmarshal(stayRec.Body.Bytes(), &stayed); err != nil {
		t.Fatal(err)
	}
	if stayed.Status != "RESOLVED" {
		t.Fatalf("status without reopen = %q, want RESOLVED", stayed.Status)
	}

	// Invalid visibility, empty replies, and forbidden filter values are rejected cleanly.
	if rec := h.do(http.MethodPost, "/api/v1/admin/help/tickets/"+ticketA+"/messages", `{"visibility":"WHISPER","body":"hi"}`, admin); rec.Code != http.StatusUnprocessableEntity && rec.Code != http.StatusBadRequest {
		t.Fatalf("invalid visibility = %d, want 400/422: %s", rec.Code, rec.Body.String())
	}
	if rec := h.do(http.MethodPost, "/api/v1/help/tickets/"+ticketA+"/replies", `{"message":"   "}`, studentA); rec.Code != http.StatusBadRequest {
		t.Fatalf("empty reply = %d, want 400: %s", rec.Code, rec.Body.String())
	}
	if rec := h.do(http.MethodGet, "/api/v1/admin/help/tickets?status=BOGUS", "", admin); rec.Code != http.StatusBadRequest {
		t.Fatalf("invalid filter = %d, want 400: %s", rec.Code, rec.Body.String())
	}
}

func TestHelpdeskSupportQueueFilters(t *testing.T) {
	h := newHelpdeskHarness(t)
	student := helpdeskToken(t, h.cfg, "stu-filter", auth.RoleStudent)
	admin := helpdeskToken(t, h.cfg, "admin-filter", auth.RoleAdmin)

	// Help Center ticket: GENERAL / NORMAL / en / OPEN.
	if rec := h.do(http.MethodPost, "/api/v1/help/feedback", `{"locale":"en","message":"General question"}`, student); rec.Code != http.StatusCreated {
		t.Fatalf("general ticket = %d: %s", rec.Code, rec.Body.String())
	}
	// Question report: QUESTION category.
	if rec := h.do(http.MethodPost, "/api/v1/help/question-reports", `{"locale":"id","mode":"GALAXY_TRAINING","templateCode":"g1_add_within_20","seed":"42","reason":"UNCLEAR"}`, student); rec.Code != http.StatusCreated {
		t.Fatalf("question report = %d: %s", rec.Code, rec.Body.String())
	}
	// Staff-created urgent printing ticket in Indonesian.
	if rec := h.do(http.MethodPost, "/api/v1/admin/cms/feedback", `{"questionCode":"help-printing","locale":"id","message":"Cetak gagal","priority":"URGENT"}`, admin); rec.Code != http.StatusOK {
		t.Fatalf("staff urgent ticket = %d: %s", rec.Code, rec.Body.String())
	}

	expectOnly := func(query, wantCategory, wantLocale, wantPriority string) {
		t.Helper()
		rec := h.do(http.MethodGet, "/api/v1/admin/help/tickets?"+query, "", admin)
		if rec.Code != http.StatusOK {
			t.Fatalf("queue %q = %d: %s", query, rec.Code, rec.Body.String())
		}
		var resp struct {
			Tickets []admincms.SupportTicket `json:"tickets"`
		}
		if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
			t.Fatalf("decode queue %q: %v", query, err)
		}
		if len(resp.Tickets) != 1 {
			t.Fatalf("queue %q returned %d tickets, want 1: %+v", query, len(resp.Tickets), resp.Tickets)
		}
		got := resp.Tickets[0]
		if got.Category != wantCategory || got.Locale != wantLocale || got.Priority != wantPriority {
			t.Fatalf("queue %q ticket = (%s,%s,%s), want (%s,%s,%s)", query, got.Category, got.Locale, got.Priority, wantCategory, wantLocale, wantPriority)
		}
	}
	expectOnly("status=OPEN&category=QUESTION&locale=id", admincms.TicketCategoryQuestion, "id", admincms.TicketPriorityNormal)
	expectOnly("status=OPEN&category=PRINTING&locale=id&priority=URGENT", admincms.TicketCategoryPrinting, "id", admincms.TicketPriorityUrgent)
	expectOnly("category=GENERAL&locale=en", admincms.TicketCategoryGeneral, "en", admincms.TicketPriorityNormal)
}

func TestHelpdeskDurableFlowPG(t *testing.T) {
	pool := openMigratedPool(t)
	resetCMSTables(t, pool)
	t.Cleanup(func() { resetCMSTables(t, pool) })

	cfg := config.Config{JWTAccessSecret: "helpdesk-pg-secret"}
	authSvc := auth.NewService(cfg, nil, nil, nil)
	handler := admincms.NewHandler(admincms.NewServiceWithPG(pool), authSvc)
	app := server.New(server.Dependencies{Config: cfg, Registrars: []server.ModuleRegistrar{handler.RegisterRoutes}})
	do := func(method, path, body, token string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(method, path, strings.NewReader(body))
		if body != "" {
			req.Header.Set("Content-Type", "application/json")
		}
		if token != "" {
			req.Header.Set("Authorization", "Bearer "+token)
		}
		rec := httptest.NewRecorder()
		app.Router.ServeHTTP(rec, req)
		return rec
	}

	studentA := helpdeskToken(t, cfg, "stu-pg-A", auth.RoleStudent)
	studentB := helpdeskToken(t, cfg, "stu-pg-B", auth.RoleStudent)
	admin := helpdeskToken(t, cfg, "admin-pg-1", auth.RoleAdmin)

	create := func(token, message string) string {
		t.Helper()
		rec := do(http.MethodPost, "/api/v1/help/feedback", `{"locale":"en","message":"`+message+`"}`, token)
		if rec.Code != http.StatusCreated {
			t.Fatalf("create ticket = %d: %s", rec.Code, rec.Body.String())
		}
		var receipt admincms.HelpFeedbackReceipt
		if err := json.Unmarshal(rec.Body.Bytes(), &receipt); err != nil {
			t.Fatal(err)
		}
		return receipt.ID
	}
	ticketA := create(studentA, "PG ticket A")
	ticketB := create(studentB, "PG ticket B")

	listA := do(http.MethodGet, "/api/v1/help/tickets", "", studentA)
	if listA.Code != http.StatusOK {
		t.Fatalf("PG list A = %d: %s", listA.Code, listA.Body.String())
	}
	var listResp struct {
		Tickets []admincms.HelpTicketSummary `json:"tickets"`
	}
	if err := json.Unmarshal(listA.Body.Bytes(), &listResp); err != nil {
		t.Fatal(err)
	}
	if len(listResp.Tickets) != 1 || listResp.Tickets[0].ID != ticketA {
		t.Fatalf("PG list A = %+v, want only %s", listResp.Tickets, ticketA)
	}
	if rec := do(http.MethodGet, "/api/v1/help/tickets/"+ticketA, "", studentB); rec.Code != http.StatusNotFound {
		t.Fatalf("PG foreign read = %d, want 404", rec.Code)
	}
	if rec := do(http.MethodPost, "/api/v1/help/tickets/"+ticketA+"/replies", `{"message":"PG owner reply"}`, studentA); rec.Code != http.StatusCreated {
		t.Fatalf("PG owner reply = %d: %s", rec.Code, rec.Body.String())
	}
	if rec := do(http.MethodPost, "/api/v1/admin/help/tickets/"+ticketA+"/messages", `{"visibility":"INTERNAL_NOTE","body":"PG internal secret"}`, admin); rec.Code != http.StatusCreated {
		t.Fatalf("PG internal note = %d: %s", rec.Code, rec.Body.String())
	}
	if rec := do(http.MethodPost, "/api/v1/admin/help/tickets/"+ticketA+"/messages", `{"visibility":"PUBLIC_REPLY","body":"PG public reply"}`, admin); rec.Code != http.StatusCreated {
		t.Fatalf("PG public reply = %d: %s", rec.Code, rec.Body.String())
	}

	ownerRec := do(http.MethodGet, "/api/v1/help/tickets/"+ticketA, "", studentA)
	if ownerRec.Code != http.StatusOK {
		t.Fatalf("PG owner detail = %d: %s", ownerRec.Code, ownerRec.Body.String())
	}
	if strings.Contains(ownerRec.Body.String(), "PG internal secret") {
		t.Fatalf("PG owner detail leaked internal note: %s", ownerRec.Body.String())
	}
	var ownerDetail admincms.HelpTicketDetail
	if err := json.Unmarshal(ownerRec.Body.Bytes(), &ownerDetail); err != nil {
		t.Fatal(err)
	}
	if len(ownerDetail.Messages) != 2 {
		t.Fatalf("PG owner messages = %d, want 2", len(ownerDetail.Messages))
	}

	// Filterable durable queue excludes internal/raw IDs and filters by locale/category.
	queueRec := do(http.MethodGet, "/api/v1/admin/help/tickets?status=OPEN&category=GENERAL&locale=en", "", admin)
	if queueRec.Code != http.StatusOK {
		t.Fatalf("PG queue = %d: %s", queueRec.Code, queueRec.Body.String())
	}
	if strings.Contains(queueRec.Body.String(), "stu-pg-A") || strings.Contains(queueRec.Body.String(), "stu-pg-B") {
		t.Fatalf("PG queue leaked raw submitter ID: %s", queueRec.Body.String())
	}
	var queue struct {
		Tickets []admincms.SupportTicket `json:"tickets"`
	}
	if err := json.Unmarshal(queueRec.Body.Bytes(), &queue); err != nil {
		t.Fatal(err)
	}
	if len(queue.Tickets) != 2 {
		t.Fatalf("PG queue tickets = %d, want 2 (A and B): %+v", len(queue.Tickets), queue.Tickets)
	}
	foundA := false
	for _, ticket := range queue.Tickets {
		if ticket.ID == ticketA {
			foundA = true
			if len(ticket.Messages) != 3 {
				t.Fatalf("PG staff ticket A messages = %d, want 3", len(ticket.Messages))
			}
		}
		if ticket.ID == ticketB && len(ticket.Messages) != 0 {
			t.Fatalf("PG staff ticket B messages = %d, want 0", len(ticket.Messages))
		}
	}
	if !foundA {
		t.Fatal("PG staff queue missing ticket A")
	}

	// Resolve then reopen from a durable user reply.
	if rec := do(http.MethodPatch, "/api/v1/admin/cms/feedback/"+ticketA, `{"status":"RESOLVED"}`, admin); rec.Code != http.StatusOK {
		t.Fatalf("PG resolve = %d: %s", rec.Code, rec.Body.String())
	}
	reopenRec := do(http.MethodPost, "/api/v1/help/tickets/"+ticketA+"/replies", `{"message":"PG reopen","reopen":true}`, studentA)
	if reopenRec.Code != http.StatusCreated {
		t.Fatalf("PG reopen reply = %d: %s", reopenRec.Code, reopenRec.Body.String())
	}
	var reopened admincms.HelpTicketDetail
	if err := json.Unmarshal(reopenRec.Body.Bytes(), &reopened); err != nil {
		t.Fatal(err)
	}
	if reopened.Status != "OPEN" || len(reopened.Messages) != 3 {
		t.Fatalf("PG reopened = %+v", reopened)
	}

	// Staff-created tickets can carry category and priority and are filterable.
	urgentRec := do(http.MethodPost, "/api/v1/admin/cms/feedback", `{"questionCode":"help-printing","locale":"id","message":"PG urgent","priority":"URGENT"}`, admin)
	if urgentRec.Code != http.StatusOK {
		t.Fatalf("PG admin create = %d: %s", urgentRec.Code, urgentRec.Body.String())
	}
	urgentQueue := do(http.MethodGet, "/api/v1/admin/help/tickets?category=PRINTING&locale=id&priority=URGENT", "", admin)
	if urgentQueue.Code != http.StatusOK {
		t.Fatalf("PG urgent filter = %d: %s", urgentQueue.Code, urgentQueue.Body.String())
	}
	var urgentResp struct {
		Tickets []admincms.SupportTicket `json:"tickets"`
	}
	if err := json.Unmarshal(urgentQueue.Body.Bytes(), &urgentResp); err != nil {
		t.Fatal(err)
	}
	if len(urgentResp.Tickets) != 1 || urgentResp.Tickets[0].Category != admincms.TicketCategoryPrinting || urgentResp.Tickets[0].Priority != admincms.TicketPriorityUrgent {
		t.Fatalf("PG urgent filter = %+v", urgentResp.Tickets)
	}
}

func TestHelpdeskReplyRateLimitRefundsFailuresAndRejectsOverLimit(t *testing.T) {
	h := newHelpdeskHarness(t)
	student := helpdeskToken(t, h.cfg, "stu-rate-limit", auth.RoleStudent)
	createRec := h.do(http.MethodPost, "/api/v1/help/feedback", `{"locale":"en","message":"Rate limit ticket"}`, student)
	if createRec.Code != http.StatusCreated {
		t.Fatalf("create ticket = %d: %s", createRec.Code, createRec.Body.String())
	}
	var receipt admincms.HelpFeedbackReceipt
	if err := json.Unmarshal(createRec.Body.Bytes(), &receipt); err != nil {
		t.Fatal(err)
	}
	h.handler.SetHelpFeedbackLimiter(admincms.NewMemoryHelpFeedbackLimiterForTest(1, time.Minute))

	// A failed reply (unknown ticket) must refund its limiter slot.
	if rec := h.do(http.MethodPost, "/api/v1/help/tickets/fb-missing/replies", `{"message":"Retry me"}`, student); rec.Code != http.StatusNotFound {
		t.Fatalf("missing ticket reply = %d, want 404: %s", rec.Code, rec.Body.String())
	}
	okRec := h.do(http.MethodPost, "/api/v1/help/tickets/"+receipt.ID+"/replies", `{"message":"First allowed reply"}`, student)
	if okRec.Code != http.StatusCreated {
		t.Fatalf("first reply after refund = %d, want 201: %s", okRec.Code, okRec.Body.String())
	}
	limited := h.do(http.MethodPost, "/api/v1/help/tickets/"+receipt.ID+"/replies", `{"message":"Second reply over limit"}`, student)
	if limited.Code != http.StatusTooManyRequests {
		t.Fatalf("second reply = %d, want 429: %s", limited.Code, limited.Body.String())
	}
}

func TestHelpdeskUserReplyRejectsEmptyActorID(t *testing.T) {
	svc := admincms.NewService()
	fb, err := svc.CreateFeedbackContext(context.Background(), "student-owner", string(auth.RoleStudent), admincms.FeedbackCreateInput{
		QuestionCode:  admincms.HelpFeedbackQuestionCode,
		Locale:        "en",
		Message:       "Ownership test ticket",
		SubmitterID:   "student-owner",
		SubmitterRole: string(auth.RoleStudent),
	})
	if err != nil {
		t.Fatalf("CreateFeedbackContext: %v", err)
	}
	if _, err := svc.AddUserReplyContext(context.Background(), auth.Principal{ID: "   ", Role: auth.RoleStudent}, fb.ID, "Reply", false); !errors.Is(err, admincms.ErrTicketNotFound) {
		t.Fatalf("empty actor ID reply err = %v, want ErrTicketNotFound", err)
	}
}

func TestHelpdeskInternalNoteDoesNotBumpOwnerUpdatedAt(t *testing.T) {
	svc := admincms.NewService()
	ctx := context.Background()
	fb, err := svc.CreateFeedbackContext(ctx, "student-owner", string(auth.RoleStudent), admincms.FeedbackCreateInput{
		QuestionCode:  admincms.HelpFeedbackQuestionCode,
		Locale:        "en",
		Message:       "UpdatedAt test ticket",
		SubmitterID:   "student-owner",
		SubmitterRole: string(auth.RoleStudent),
	})
	if err != nil {
		t.Fatalf("CreateFeedbackContext: %v", err)
	}
	before := fb.UpdatedAt
	time.Sleep(2 * time.Millisecond)
	noteRec, err := svc.AddSupportMessageContext(ctx, auth.Principal{ID: "admin-note", Role: auth.RoleAdmin}, fb.ID, admincms.TicketVisibilityInternal, "Internal note")
	if err != nil {
		t.Fatalf("AddSupportMessageContext internal: %v", err)
	}
	if !noteRec.UpdatedAt.Equal(before) {
		t.Fatalf("internal note updated_at = %s, want unchanged %s", noteRec.UpdatedAt, before)
	}
	list, err := svc.ListOwnTicketsContext(ctx, "student-owner")
	if err != nil || len(list) != 1 {
		t.Fatalf("ListOwnTicketsContext = %+v, err=%v", list, err)
	}
	if !list[0].UpdatedAt.Equal(before) {
		t.Fatalf("owner summary updated_at = %s, want unchanged %s", list[0].UpdatedAt, before)
	}
	time.Sleep(2 * time.Millisecond)
	publicRec, err := svc.AddSupportMessageContext(ctx, auth.Principal{ID: "admin-note", Role: auth.RoleAdmin}, fb.ID, admincms.TicketVisibilityPublic, "Public reply")
	if err != nil {
		t.Fatalf("AddSupportMessageContext public: %v", err)
	}
	if !publicRec.UpdatedAt.After(before) {
		t.Fatalf("public reply updated_at = %s, want after %s", publicRec.UpdatedAt, before)
	}
}

func TestHelpdeskStaffOwnTicketPublicReplyShowsAuthorRole(t *testing.T) {
	h := newHelpdeskHarness(t)
	admin := helpdeskToken(t, h.cfg, "admin-owner-1", auth.RoleAdmin)
	createRec := h.do(http.MethodPost, "/api/v1/admin/cms/feedback", `{"questionCode":"help-general","locale":"en","message":"Staff own ticket"}`, admin)
	if createRec.Code != http.StatusOK {
		t.Fatalf("admin create ticket = %d: %s", createRec.Code, createRec.Body.String())
	}
	var created admincms.FeedbackTicket
	if err := json.Unmarshal(createRec.Body.Bytes(), &created); err != nil {
		t.Fatal(err)
	}
	replyRec := h.do(http.MethodPost, "/api/v1/admin/help/tickets/"+created.ID+"/messages", `{"visibility":"PUBLIC_REPLY","body":"Admin replying to self"}`, admin)
	if replyRec.Code != http.StatusCreated {
		t.Fatalf("admin own reply = %d: %s", replyRec.Code, replyRec.Body.String())
	}
	ownerRec := h.do(http.MethodGet, "/api/v1/help/tickets/"+created.ID, "", admin)
	if ownerRec.Code != http.StatusOK {
		t.Fatalf("admin own ticket detail = %d: %s", ownerRec.Code, ownerRec.Body.String())
	}
	var detail admincms.HelpTicketDetail
	if err := json.Unmarshal(ownerRec.Body.Bytes(), &detail); err != nil {
		t.Fatal(err)
	}
	if len(detail.Messages) != 1 {
		t.Fatalf("own ticket messages = %+v, want 1", detail.Messages)
	}
	msg := detail.Messages[0]
	if msg.AuthorRole != string(auth.RoleAdmin) || msg.AuthorID != "admin-owner-1" {
		t.Fatalf("staff own message = %+v, want self author (role=%s, id=admin-owner-1)", msg, auth.RoleAdmin)
	}
	if msg.AuthorRole == "SUPPORT" {
		t.Fatalf("staff own message was masked as support: %+v", msg)
	}
}

func TestHelpdeskTicketsSummaryExposesQuestionReportReason(t *testing.T) {
	h := newHelpdeskHarness(t)
	student := helpdeskToken(t, h.cfg, "stu-reason-only", auth.RoleStudent)
	reportRec := h.do(http.MethodPost, "/api/v1/help/question-reports", `{"locale":"id","mode":"GALAXY_TRAINING","templateCode":"g1_add_within_20","seed":"42","reason":"UNCLEAR"}`, student)
	if reportRec.Code != http.StatusCreated {
		t.Fatalf("question report = %d: %s", reportRec.Code, reportRec.Body.String())
	}
	listRec := h.do(http.MethodGet, "/api/v1/help/tickets", "", student)
	if listRec.Code != http.StatusOK {
		t.Fatalf("list tickets = %d: %s", listRec.Code, listRec.Body.String())
	}
	var list struct {
		Tickets []admincms.HelpTicketSummary `json:"tickets"`
	}
	if err := json.Unmarshal(listRec.Body.Bytes(), &list); err != nil {
		t.Fatal(err)
	}
	if len(list.Tickets) != 1 {
		t.Fatalf("tickets = %+v, want 1", list.Tickets)
	}
	if list.Tickets[0].Message != "" || list.Tickets[0].ReportReason != "UNCLEAR" {
		t.Fatalf("reason-only summary = %+v, want empty message and reportReason UNCLEAR", list.Tickets[0])
	}
}

func TestHelpdeskInternalNoteKeepsOwnerUpdatedAtPG(t *testing.T) {
	pool := openMigratedPool(t)
	resetCMSTables(t, pool)
	t.Cleanup(func() { resetCMSTables(t, pool) })
	svc := admincms.NewServiceWithPG(pool)
	ctx := context.Background()
	fb, err := svc.CreateFeedbackContext(ctx, "student-pg-updated", string(auth.RoleStudent), admincms.FeedbackCreateInput{
		QuestionCode:  admincms.HelpFeedbackQuestionCode,
		Locale:        "en",
		Message:       "PG UpdatedAt ticket",
		SubmitterID:   "student-pg-updated",
		SubmitterRole: string(auth.RoleStudent),
	})
	if err != nil {
		t.Fatalf("CreateFeedbackContext PG: %v", err)
	}
	before := fb.UpdatedAt.Truncate(time.Microsecond)
	time.Sleep(5 * time.Millisecond)
	if _, err := svc.AddSupportMessageContext(ctx, auth.Principal{ID: "admin-pg-note", Role: auth.RoleAdmin}, fb.ID, admincms.TicketVisibilityInternal, "PG internal note"); err != nil {
		t.Fatalf("AddSupportMessageContext internal PG: %v", err)
	}
	list, err := svc.ListOwnTicketsContext(ctx, "student-pg-updated")
	if err != nil || len(list) != 1 {
		t.Fatalf("ListOwnTicketsContext PG = %+v, err=%v", list, err)
	}
	if !list[0].UpdatedAt.Equal(before) {
		t.Fatalf("PG owner summary updated_at = %s, want unchanged %s", list[0].UpdatedAt, before)
	}
	time.Sleep(5 * time.Millisecond)
	if _, err := svc.AddSupportMessageContext(ctx, auth.Principal{ID: "admin-pg-note", Role: auth.RoleAdmin}, fb.ID, admincms.TicketVisibilityPublic, "PG public reply"); err != nil {
		t.Fatalf("AddSupportMessageContext public PG: %v", err)
	}
	list, err = svc.ListOwnTicketsContext(ctx, "student-pg-updated")
	if err != nil || len(list) != 1 {
		t.Fatalf("ListOwnTicketsContext PG after reply = %+v, err=%v", list, err)
	}
	if !list[0].UpdatedAt.After(before) {
		t.Fatalf("PG owner summary updated_at after public reply = %s, want after %s", list[0].UpdatedAt, before)
	}
}
