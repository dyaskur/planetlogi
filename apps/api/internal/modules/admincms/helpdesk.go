package admincms

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"sort"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/danielgtaylor/huma/v2"

	"github.com/dyaskur/planetlogi/apps/api/internal/modules/auth"
)

const (
	TicketCategoryGeneral         = "GENERAL"
	TicketCategoryQuestion        = "QUESTION"
	TicketCategoryVideoAudio      = "VIDEO_AUDIO"
	TicketCategoryPrinting        = "PRINTING"
	TicketCategoryAccountSettings = "ACCOUNT_SETTINGS"
	TicketCategoryOther           = "OTHER"

	TicketPriorityLow    = "LOW"
	TicketPriorityNormal = "NORMAL"
	TicketPriorityHigh   = "HIGH"
	TicketPriorityUrgent = "URGENT"

	TicketVisibilityPublic   = "PUBLIC_REPLY"
	TicketVisibilityInternal = "INTERNAL_NOTE"

	MaxHelpTicketMessageRunes = MaxHelpFeedbackMessageRunes
)

var (
	ErrTicketNotFound            = errors.New("help ticket not found")
	ErrTicketMessageInvalid      = errors.New("reply requires a message of 1..1000 characters")
	ErrTicketReplyVisibility     = errors.New("reply visibility must be PUBLIC_REPLY or INTERNAL_NOTE")
	ErrTicketFilterInvalid       = errors.New("invalid ticket filter")
	ErrTicketMessagesUnavailable = errors.New("ticket replies are temporarily unavailable")
	validTicketStatuses          = map[string]bool{"OPEN": true, "IN_REVIEW": true, "RESOLVED": true}
	validTicketCategories        = map[string]bool{
		TicketCategoryGeneral:         true,
		TicketCategoryQuestion:        true,
		TicketCategoryVideoAudio:      true,
		TicketCategoryPrinting:        true,
		TicketCategoryAccountSettings: true,
		TicketCategoryOther:           true,
	}
	validTicketPriorities = map[string]bool{
		TicketPriorityLow:    true,
		TicketPriorityNormal: true,
		TicketPriorityHigh:   true,
		TicketPriorityUrgent: true,
	}
	validTicketVisibilities = map[string]bool{
		TicketVisibilityPublic:   true,
		TicketVisibilityInternal: true,
	}
)

// HelpTicketMessage is one threaded message on a Helpdesk ticket.
type HelpTicketMessage struct {
	ID         string    `json:"id"`
	Visibility string    `json:"visibility"`
	AuthorID   string    `json:"authorId,omitempty"`
	AuthorRole string    `json:"authorRole,omitempty"`
	Body       string    `json:"body"`
	CreatedAt  time.Time `json:"createdAt"`
}

// HelpTicketSummary is the owner-facing summary of a submitted ticket.
type HelpTicketSummary struct {
	ID           string    `json:"id"`
	Status       string    `json:"status"`
	Category     string    `json:"category"`
	Locale       string    `json:"locale"`
	Priority     string    `json:"priority,omitempty"`
	Message      string    `json:"message"`
	ReportReason string    `json:"reportReason,omitempty"`
	CreatedAt    time.Time `json:"createdAt"`
	UpdatedAt    time.Time `json:"updatedAt"`
	ReplyCount   int       `json:"replyCount"`
}

// HelpTicketDetail is the owner-facing ticket with public replies only.
type HelpTicketDetail struct {
	HelpTicketSummary
	Messages []HelpTicketMessage `json:"messages"`
}

// SupportTicket is the staff-facing ticket with every public reply and internal note.
type SupportTicket struct {
	FeedbackTicket
	Messages []HelpTicketMessage `json:"messages"`
}

type SupportTicketFilter struct {
	Status   string
	Category string
	Locale   string
	Priority string
}

type HelpTicketReplyInput struct {
	Message string `json:"message" minLength:"1" maxLength:"1000" doc:"User reply message without personal student details"`
	Reopen  bool   `json:"reopen,omitempty" doc:"Reopen a RESOLVED ticket when the user replies"`
}

type SupportTicketMessageInput struct {
	Visibility string `json:"visibility" enum:"PUBLIC_REPLY,INTERNAL_NOTE" doc:"PUBLIC_REPLY is visible to the ticket owner; INTERNAL_NOTE is staff-only"`
	Body       string `json:"body" minLength:"1" maxLength:"1000" doc:"Reply or internal note body"`
}

func normalizeOptionalTicketCategory(raw string) (string, bool) {
	value := strings.ToUpper(strings.TrimSpace(raw))
	if value == "" {
		return "", true
	}
	if !validTicketCategories[value] {
		return "", false
	}
	return value, true
}

func normalizeOptionalTicketPriority(raw string) (string, bool) {
	value := strings.ToUpper(strings.TrimSpace(raw))
	if value == "" {
		return "", true
	}
	if !validTicketPriorities[value] {
		return "", false
	}
	return value, true
}

func deriveFeedbackCategory(questionCode string) string {
	switch strings.ToLower(strings.TrimSpace(questionCode)) {
	case "help-question", QuestionReportCode:
		return TicketCategoryQuestion
	case "help-video-audio":
		return TicketCategoryVideoAudio
	case "help-printing":
		return TicketCategoryPrinting
	case "help-account-settings":
		return TicketCategoryAccountSettings
	case "help-other":
		return TicketCategoryOther
	default:
		return TicketCategoryGeneral
	}
}

func normalizeTicketMessage(body string) (string, error) {
	if strings.ContainsRune(body, '\x00') {
		return "", ErrTicketMessageInvalid
	}
	msg := strings.TrimSpace(body)
	n := utf8.RuneCountInString(msg)
	if n < 1 || n > MaxHelpTicketMessageRunes {
		return "", ErrTicketMessageInvalid
	}
	return msg, nil
}

func normalizeTicketVisibility(raw string) (string, error) {
	value := strings.ToUpper(strings.TrimSpace(raw))
	if !validTicketVisibilities[value] {
		return "", ErrTicketReplyVisibility
	}
	return value, nil
}

func normalizeSupportTicketFilter(filter SupportTicketFilter) (SupportTicketFilter, error) {
	status := strings.ToUpper(strings.TrimSpace(filter.Status))
	if status != "" && status != "ALL" && !validTicketStatuses[status] {
		return SupportTicketFilter{}, ErrTicketFilterInvalid
	}
	if status == "ALL" {
		status = ""
	}
	category, ok := normalizeOptionalTicketCategory(filter.Category)
	if !ok || (strings.EqualFold(strings.TrimSpace(filter.Category), "ALL")) {
		if strings.EqualFold(strings.TrimSpace(filter.Category), "ALL") {
			category = ""
		} else {
			return SupportTicketFilter{}, ErrTicketFilterInvalid
		}
	}
	locale := strings.ToLower(strings.TrimSpace(filter.Locale))
	if locale != "" && locale != "en" && locale != "id" {
		return SupportTicketFilter{}, ErrTicketFilterInvalid
	}
	priority, ok := normalizeOptionalTicketPriority(filter.Priority)
	if !ok {
		return SupportTicketFilter{}, ErrTicketFilterInvalid
	}
	return SupportTicketFilter{Status: status, Category: category, Locale: locale, Priority: priority}, nil
}

func isSupportRoleString(role string) bool {
	switch auth.Role(strings.ToUpper(strings.TrimSpace(role))) {
	case auth.RoleAdmin, auth.RoleContentEditor:
		return true
	default:
		return false
	}
}

// sanitizePublicMessage hides staff identifiers from owner-facing responses while
// preserving whether the message came from support or the ticket owner.
func sanitizePublicMessage(m HelpTicketMessage, submitterID string) HelpTicketMessage {
	if m.AuthorID != "" && m.AuthorID == submitterID {
		return m
	}
	if isSupportRoleString(m.AuthorRole) {
		m.AuthorID = ""
		m.AuthorRole = "SUPPORT"
	} else if strings.TrimSpace(m.AuthorRole) == "" {
		m.AuthorID = ""
		m.AuthorRole = "SUPPORT"
	}
	return m
}

func publicTicketMessages(messages []HelpTicketMessage, submitterID string) []HelpTicketMessage {
	out := make([]HelpTicketMessage, 0, len(messages))
	for _, m := range messages {
		if m.Visibility != TicketVisibilityPublic {
			continue
		}
		out = append(out, sanitizePublicMessage(m, submitterID))
	}
	return out
}

func countPublicReplies(messages []HelpTicketMessage) int {
	n := 0
	for _, m := range messages {
		if m.Visibility == TicketVisibilityPublic {
			n++
		}
	}
	return n
}

func ticketSummary(fb FeedbackTicket, publicReplyCount int) HelpTicketSummary {
	category := fb.Category
	if category == "" {
		category = TicketCategoryGeneral
	}
	priority := fb.Priority
	if priority == "" {
		priority = TicketPriorityNormal
	}
	reportReason := ""
	if fb.Question != nil {
		reportReason = strings.TrimSpace(fb.Question.Reason)
	}
	return HelpTicketSummary{
		ID:           fb.ID,
		Status:       fb.Status,
		Category:     category,
		Locale:       fb.Locale,
		Priority:     priority,
		Message:      fb.Message,
		ReportReason: reportReason,
		CreatedAt:    fb.CreatedAt,
		UpdatedAt:    fb.UpdatedAt,
		ReplyCount:   publicReplyCount,
	}
}

func buildHelpTicketDetail(fb FeedbackTicket, messages []HelpTicketMessage) HelpTicketDetail {
	public := publicTicketMessages(messages, fb.SubmitterID)
	return HelpTicketDetail{
		HelpTicketSummary: ticketSummary(fb, len(public)),
		Messages:          public,
	}
}

func sanitizeSupportMessage(m HelpTicketMessage) HelpTicketMessage {
	if !isSupportRoleString(m.AuthorRole) {
		m.AuthorID = ""
	}
	return m
}

func buildSupportTicket(fb FeedbackTicket, messages []HelpTicketMessage) SupportTicket {
	sanitized := make([]HelpTicketMessage, 0, len(messages))
	for _, m := range messages {
		sanitized = append(sanitized, sanitizeSupportMessage(m))
	}
	return SupportTicket{FeedbackTicket: fb, Messages: sanitized}
}

func (s *Service) ListOwnTicketsContext(ctx context.Context, userID string) ([]HelpTicketSummary, error) {
	userID = strings.TrimSpace(userID)
	if userID == "" {
		return []HelpTicketSummary{}, nil
	}
	if s.pool != nil {
		return s.listOwnTicketsPG(ctx, userID)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	tickets := make([]FeedbackTicket, 0)
	for _, id := range s.fbOrder {
		fb := s.feedback[id]
		if fb != nil && fb.SubmitterID == userID {
			tickets = append(tickets, *fb)
		}
	}
	sort.SliceStable(tickets, func(i, j int) bool {
		if !tickets[i].UpdatedAt.Equal(tickets[j].UpdatedAt) {
			return tickets[i].UpdatedAt.After(tickets[j].UpdatedAt)
		}
		if !tickets[i].CreatedAt.Equal(tickets[j].CreatedAt) {
			return tickets[i].CreatedAt.After(tickets[j].CreatedAt)
		}
		return tickets[i].ID < tickets[j].ID
	})
	out := make([]HelpTicketSummary, 0, len(tickets))
	for _, fb := range tickets {
		out = append(out, ticketSummary(fb, countPublicReplies(s.ticketMessages[fb.ID])))
	}
	return out, nil
}

func (s *Service) GetOwnTicketContext(ctx context.Context, userID, ticketID string) (HelpTicketDetail, error) {
	userID = strings.TrimSpace(userID)
	ticketID = strings.TrimSpace(ticketID)
	if userID == "" || ticketID == "" {
		return HelpTicketDetail{}, ErrTicketNotFound
	}
	if s.pool != nil {
		return s.getOwnTicketPG(ctx, userID, ticketID)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	fb, ok := s.feedback[ticketID]
	if !ok || fb.SubmitterID != userID {
		return HelpTicketDetail{}, ErrTicketNotFound
	}
	return buildHelpTicketDetail(*fb, s.ticketMessages[ticketID]), nil
}

func (s *Service) AddUserReplyContext(ctx context.Context, actor auth.Principal, ticketID, message string, reopen bool) (HelpTicketDetail, error) {
	actor.ID = strings.TrimSpace(actor.ID)
	if actor.ID == "" {
		return HelpTicketDetail{}, ErrTicketNotFound
	}
	ticketID = strings.TrimSpace(ticketID)
	if ticketID == "" {
		return HelpTicketDetail{}, ErrTicketNotFound
	}
	msg, err := normalizeTicketMessage(message)
	if err != nil {
		return HelpTicketDetail{}, err
	}
	if s.pool != nil {
		return s.addUserReplyPG(ctx, actor, ticketID, msg, reopen)
	}
	now := time.Now().UTC()
	s.mu.Lock()
	defer s.mu.Unlock()
	fb, ok := s.feedback[ticketID]
	if !ok || fb.SubmitterID != actor.ID {
		return HelpTicketDetail{}, ErrTicketNotFound
	}
	s.messageSeq++
	s.ticketMessages[fb.ID] = append(s.ticketMessages[fb.ID], HelpTicketMessage{
		ID:         fmt.Sprintf("msg-%d", s.messageSeq),
		Visibility: TicketVisibilityPublic,
		AuthorID:   actor.ID,
		AuthorRole: string(actor.Role),
		Body:       msg,
		CreatedAt:  now,
	})
	status := fb.Status
	if reopen && fb.Status == "RESOLVED" {
		status = "OPEN"
	}
	fb.Status = status
	fb.UpdatedAt = now
	s.appendAuditLocked(auditActorIDForHelpFeedback(actor), string(actor.Role), "REPLY_FEEDBACK", "FEEDBACK", fb.ID,
		fmt.Sprintf("Helpdesk reply added to ticket %s", fb.ID), map[string]any{"status": status, "visibility": TicketVisibilityPublic})
	return buildHelpTicketDetail(*fb, s.ticketMessages[fb.ID]), nil
}

func (s *Service) ListSupportTicketsContext(ctx context.Context, filter SupportTicketFilter) ([]SupportTicket, error) {
	normalized, err := normalizeSupportTicketFilter(filter)
	if err != nil {
		return nil, err
	}
	if s.pool != nil {
		return s.listSupportTicketsPG(ctx, normalized)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	tickets := make([]FeedbackTicket, 0)
	for _, id := range s.fbOrder {
		fb := s.feedback[id]
		if fb == nil {
			continue
		}
		if normalized.Status != "" && fb.Status != normalized.Status {
			continue
		}
		if normalized.Category != "" && fb.Category != normalized.Category {
			continue
		}
		if normalized.Locale != "" && fb.Locale != normalized.Locale {
			continue
		}
		if normalized.Priority != "" && fb.Priority != normalized.Priority {
			continue
		}
		tickets = append(tickets, *fb)
	}
	sort.SliceStable(tickets, func(i, j int) bool {
		rank := func(p string) int {
			switch p {
			case TicketPriorityUrgent:
				return 0
			case TicketPriorityHigh:
				return 1
			case TicketPriorityNormal:
				return 2
			case TicketPriorityLow:
				return 3
			default:
				return 2
			}
		}
		if rank(tickets[i].Priority) != rank(tickets[j].Priority) {
			return rank(tickets[i].Priority) < rank(tickets[j].Priority)
		}
		if !tickets[i].CreatedAt.Equal(tickets[j].CreatedAt) {
			return tickets[i].CreatedAt.After(tickets[j].CreatedAt)
		}
		return tickets[i].ID < tickets[j].ID
	})
	out := make([]SupportTicket, 0, len(tickets))
	for _, fb := range tickets {
		msgs := append([]HelpTicketMessage(nil), s.ticketMessages[fb.ID]...)
		out = append(out, buildSupportTicket(fb, msgs))
	}
	return out, nil
}

func (s *Service) AddSupportMessageContext(ctx context.Context, actor auth.Principal, ticketID, visibility, body string) (SupportTicket, error) {
	vis, err := normalizeTicketVisibility(visibility)
	if err != nil {
		return SupportTicket{}, err
	}
	msg, err := normalizeTicketMessage(body)
	if err != nil {
		return SupportTicket{}, err
	}
	if s.pool != nil {
		return s.addSupportMessagePG(ctx, actor, strings.TrimSpace(ticketID), vis, msg)
	}
	now := time.Now().UTC()
	s.mu.Lock()
	defer s.mu.Unlock()
	fb, ok := s.feedback[strings.TrimSpace(ticketID)]
	if !ok {
		return SupportTicket{}, ErrTicketNotFound
	}
	s.messageSeq++
	s.ticketMessages[fb.ID] = append(s.ticketMessages[fb.ID], HelpTicketMessage{
		ID:         fmt.Sprintf("msg-%d", s.messageSeq),
		Visibility: vis,
		AuthorID:   actor.ID,
		AuthorRole: string(actor.Role),
		Body:       msg,
		CreatedAt:  now,
	})
	fb.UpdatedBy = actor.ID
	if vis == TicketVisibilityPublic {
		fb.UpdatedAt = now
	}
	action := "SUPPORT_INTERNAL_NOTE"
	if vis == TicketVisibilityPublic {
		action = "SUPPORT_PUBLIC_REPLY"
	}
	s.appendAuditLocked(actor.ID, string(actor.Role), action, "FEEDBACK", fb.ID,
		fmt.Sprintf("Updated helpdesk ticket %s with %s", fb.ID, vis), map[string]any{"status": fb.Status, "visibility": vis})
	msgs := append([]HelpTicketMessage(nil), s.ticketMessages[fb.ID]...)
	return buildSupportTicket(*fb, msgs), nil
}

var helpdeskAuthSecurity = []map[string][]string{{"accessCookie": {}}, {"bearerAuth": {}}}

func helpdeskPrivateNoStoreMiddleware(ctx huma.Context, next func(huma.Context)) {
	ctx.SetHeader("Cache-Control", "private, no-store")
	ctx.SetHeader("Vary", "Cookie, Authorization")
	next(ctx)
}

func (h *Handler) registerHelpdeskRoutes(api huma.API) {
	huma.Register(api, huma.Operation{
		OperationID: "help-list-tickets",
		Method:      http.MethodGet,
		Path:        "/api/v1/help/tickets",
		Summary:     "List the signed-in user's own helpdesk tickets",
		Security:    helpdeskAuthSecurity,
		Tags:        []string{"Help"},
		Middlewares: huma.Middlewares{helpdeskPrivateNoStoreMiddleware},
		Errors:      []int{http.StatusUnauthorized, http.StatusForbidden, http.StatusServiceUnavailable},
	}, func(ctx context.Context, in *authIn) (*struct {
		Body struct {
			Tickets []HelpTicketSummary `json:"tickets"`
		}
	}, error) {
		actor, err := h.resolveAuthenticatedActor(ctx, *in)
		if err != nil {
			return nil, err
		}
		tickets, err := h.svc.ListOwnTicketsContext(ctx, actor.ID)
		if err != nil {
			return nil, huma.Error503ServiceUnavailable("unable to load help tickets")
		}
		if tickets == nil {
			tickets = []HelpTicketSummary{}
		}
		out := &struct {
			Body struct {
				Tickets []HelpTicketSummary `json:"tickets"`
			}
		}{}
		out.Body.Tickets = tickets
		return out, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "help-get-ticket",
		Method:      http.MethodGet,
		Path:        "/api/v1/help/tickets/{id}",
		Summary:     "Get one of the signed-in user's own helpdesk tickets with public replies only",
		Security:    helpdeskAuthSecurity,
		Tags:        []string{"Help"},
		Middlewares: huma.Middlewares{helpdeskPrivateNoStoreMiddleware},
		Errors:      []int{http.StatusUnauthorized, http.StatusForbidden, http.StatusNotFound, http.StatusServiceUnavailable},
	}, func(ctx context.Context, in *struct {
		AuthIn
		ID string `path:"id"`
	}) (*struct{ Body HelpTicketDetail }, error) {
		actor, err := h.resolveAuthenticatedActor(ctx, in.AuthIn)
		if err != nil {
			return nil, err
		}
		detail, err := h.svc.GetOwnTicketContext(ctx, actor.ID, in.ID)
		if err != nil {
			if errors.Is(err, ErrTicketNotFound) {
				return nil, huma.Error404NotFound(ErrTicketNotFound.Error())
			}
			return nil, huma.Error503ServiceUnavailable("unable to load help ticket")
		}
		return &struct{ Body HelpTicketDetail }{Body: detail}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID:   "help-reply-ticket",
		Method:        http.MethodPost,
		Path:          "/api/v1/help/tickets/{id}/replies",
		Summary:       "Add a public reply to one of the signed-in user's own helpdesk tickets",
		Security:      helpdeskAuthSecurity,
		Tags:          []string{"Help"},
		DefaultStatus: http.StatusCreated,
		MaxBodyBytes:  MaxHelpFeedbackBodyBytes,
		Middlewares:   huma.Middlewares{helpdeskPrivateNoStoreMiddleware},
		Errors: []int{
			http.StatusBadRequest,
			http.StatusUnauthorized,
			http.StatusForbidden,
			http.StatusNotFound,
			http.StatusRequestEntityTooLarge,
			http.StatusUnprocessableEntity,
			http.StatusTooManyRequests,
			http.StatusServiceUnavailable,
		},
	}, func(ctx context.Context, in *struct {
		AuthIn
		ID   string `path:"id"`
		Body HelpTicketReplyInput
	}) (*struct{ Body HelpTicketDetail }, error) {
		actor, err := h.resolveAuthenticatedActor(ctx, in.AuthIn)
		if err != nil {
			return nil, err
		}
		reservation, err := h.ensureHelpLimiter().Allow(ctx, actor.ID)
		if err != nil {
			return nil, huma.Error503ServiceUnavailable("unable to add reply")
		}
		if !reservation.Allowed {
			return nil, huma.Error429TooManyRequests(ErrHelpFeedbackTooMany.Error())
		}
		detail, err := h.svc.AddUserReplyContext(ctx, actor, in.ID, in.Body.Message, in.Body.Reopen)
		if err != nil {
			_ = reservation.Release(ctx)
			switch {
			case errors.Is(err, ErrTicketMessageInvalid):
				return nil, huma.Error400BadRequest(err.Error())
			case errors.Is(err, ErrTicketNotFound):
				return nil, huma.Error404NotFound(err.Error())
			case errors.Is(err, ErrTicketMessagesUnavailable):
				return nil, huma.Error503ServiceUnavailable(err.Error())
			default:
				return nil, huma.Error503ServiceUnavailable("unable to add reply")
			}
		}
		return &struct{ Body HelpTicketDetail }{Body: detail}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "admin-help-tickets",
		Method:      http.MethodGet,
		Path:        "/api/v1/admin/help/tickets",
		Summary:     "List the filterable staff support queue with public replies and internal notes",
		Security:    helpdeskAuthSecurity,
		Tags:        []string{"Help", "AdminCMS"},
		Middlewares: huma.Middlewares{helpdeskPrivateNoStoreMiddleware},
		Errors:      []int{http.StatusBadRequest, http.StatusUnauthorized, http.StatusForbidden, http.StatusServiceUnavailable},
	}, func(ctx context.Context, in *struct {
		AuthIn
		Status   string `query:"status"`
		Category string `query:"category"`
		Locale   string `query:"locale"`
		Priority string `query:"priority"`
	}) (*struct {
		Body struct {
			Tickets []SupportTicket `json:"tickets"`
		}
	}, error) {
		if _, err := h.resolveActor(ctx, in.AuthIn); err != nil {
			return nil, err
		}
		tickets, err := h.svc.ListSupportTicketsContext(ctx, SupportTicketFilter{
			Status:   in.Status,
			Category: in.Category,
			Locale:   in.Locale,
			Priority: in.Priority,
		})
		if err != nil {
			if errors.Is(err, ErrTicketFilterInvalid) {
				return nil, huma.Error400BadRequest(err.Error())
			}
			return nil, huma.Error503ServiceUnavailable("unable to load support queue")
		}
		if tickets == nil {
			tickets = []SupportTicket{}
		}
		out := &struct {
			Body struct {
				Tickets []SupportTicket `json:"tickets"`
			}
		}{}
		out.Body.Tickets = tickets
		return out, nil
	})

	huma.Register(api, huma.Operation{
		OperationID:   "admin-help-ticket-message",
		Method:        http.MethodPost,
		Path:          "/api/v1/admin/help/tickets/{id}/messages",
		Summary:       "Append a PUBLIC_REPLY or INTERNAL_NOTE to a helpdesk ticket as staff",
		Security:      helpdeskAuthSecurity,
		Tags:          []string{"Help", "AdminCMS"},
		DefaultStatus: http.StatusCreated,
		MaxBodyBytes:  MaxHelpFeedbackBodyBytes,
		Middlewares:   huma.Middlewares{helpdeskPrivateNoStoreMiddleware},
		Errors: []int{
			http.StatusBadRequest,
			http.StatusUnauthorized,
			http.StatusForbidden,
			http.StatusNotFound,
			http.StatusRequestEntityTooLarge,
			http.StatusUnprocessableEntity,
			http.StatusServiceUnavailable,
		},
	}, func(ctx context.Context, in *struct {
		AuthIn
		ID   string `path:"id"`
		Body SupportTicketMessageInput
	}) (*struct{ Body SupportTicket }, error) {
		actor, err := h.resolveActor(ctx, in.AuthIn)
		if err != nil {
			return nil, err
		}
		ticket, err := h.svc.AddSupportMessageContext(ctx, actor, in.ID, in.Body.Visibility, in.Body.Body)
		if err != nil {
			switch {
			case errors.Is(err, ErrTicketMessageInvalid), errors.Is(err, ErrTicketReplyVisibility):
				return nil, huma.Error400BadRequest(err.Error())
			case errors.Is(err, ErrTicketNotFound):
				return nil, huma.Error404NotFound(err.Error())
			case errors.Is(err, ErrTicketMessagesUnavailable):
				return nil, huma.Error503ServiceUnavailable(err.Error())
			default:
				return nil, huma.Error503ServiceUnavailable("unable to add support message")
			}
		}
		return &struct{ Body SupportTicket }{Body: ticket}, nil
	})
}
