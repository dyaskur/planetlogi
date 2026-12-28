package admincms

import (
	"context"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"github.com/dyaskur/planetlogi/apps/api/internal/modules/auth"
)

func isUndefinedTableErr(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == "42P01"
}

type ticketMessageQuerier interface {
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
}

func listTicketMessagesQuerier(ctx context.Context, q ticketMessageQuerier, ticketID string, publicOnly bool) ([]HelpTicketMessage, error) {
	query := `SELECT id, visibility, author_id, author_role, body, created_at FROM help_ticket_messages WHERE ticket_id = $1`
	if publicOnly {
		query += ` AND visibility = 'PUBLIC_REPLY'`
	}
	query += ` ORDER BY created_at ASC, id ASC`
	rows, err := q.Query(ctx, query, ticketID)
	if err != nil {
		if isUndefinedTableErr(err) {
			return []HelpTicketMessage{}, nil
		}
		return nil, err
	}
	defer rows.Close()
	out := make([]HelpTicketMessage, 0)
	for rows.Next() {
		var (
			id         int64
			visibility string
			authorID   string
			authorRole string
			body       string
			createdAt  time.Time
		)
		if err := rows.Scan(&id, &visibility, &authorID, &authorRole, &body, &createdAt); err != nil {
			return nil, err
		}
		out = append(out, HelpTicketMessage{
			ID:         strconv.FormatInt(id, 10),
			Visibility: visibility,
			AuthorID:   authorID,
			AuthorRole: authorRole,
			Body:       body,
			CreatedAt:  createdAt,
		})
	}
	if err := rows.Err(); err != nil {
		if isUndefinedTableErr(err) {
			return []HelpTicketMessage{}, nil
		}
		return nil, err
	}
	return out, nil
}

func (s *Service) listTicketMessagesPool(ctx context.Context, ticketID string, publicOnly bool) ([]HelpTicketMessage, error) {
	return listTicketMessagesQuerier(ctx, s.pool, ticketID, publicOnly)
}

func listPublicReplyCountsBatchQuerier(ctx context.Context, q ticketMessageQuerier, ticketIDs []string) (map[string]int, error) {
	counts := make(map[string]int, len(ticketIDs))
	if len(ticketIDs) == 0 {
		return counts, nil
	}
	rows, err := q.Query(ctx, `
		SELECT ticket_id, COUNT(*)
		FROM help_ticket_messages
		WHERE ticket_id = ANY($1::text[]) AND visibility = 'PUBLIC_REPLY'
		GROUP BY ticket_id
	`, ticketIDs)
	if err != nil {
		if isUndefinedTableErr(err) {
			return counts, nil
		}
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var ticketID string
		var count int64
		if err := rows.Scan(&ticketID, &count); err != nil {
			return nil, err
		}
		counts[ticketID] = int(count)
	}
	if err := rows.Err(); err != nil {
		if isUndefinedTableErr(err) {
			return counts, nil
		}
		return nil, err
	}
	return counts, nil
}

func listTicketMessagesBatchQuerier(ctx context.Context, q ticketMessageQuerier, ticketIDs []string, publicOnly bool) (map[string][]HelpTicketMessage, error) {
	out := make(map[string][]HelpTicketMessage, len(ticketIDs))
	if len(ticketIDs) == 0 {
		return out, nil
	}
	query := `SELECT ticket_id, id, visibility, author_id, author_role, body, created_at FROM help_ticket_messages WHERE ticket_id = ANY($1::text[])`
	if publicOnly {
		query += ` AND visibility = 'PUBLIC_REPLY'`
	}
	query += ` ORDER BY ticket_id ASC, created_at ASC, id ASC`
	rows, err := q.Query(ctx, query, ticketIDs)
	if err != nil {
		if isUndefinedTableErr(err) {
			return out, nil
		}
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var (
			ticketID   string
			id         int64
			visibility string
			authorID   string
			authorRole string
			body       string
			createdAt  time.Time
		)
		if err := rows.Scan(&ticketID, &id, &visibility, &authorID, &authorRole, &body, &createdAt); err != nil {
			return nil, err
		}
		out[ticketID] = append(out[ticketID], HelpTicketMessage{
			ID:         strconv.FormatInt(id, 10),
			Visibility: visibility,
			AuthorID:   authorID,
			AuthorRole: authorRole,
			Body:       body,
			CreatedAt:  createdAt,
		})
	}
	if err := rows.Err(); err != nil {
		if isUndefinedTableErr(err) {
			return out, nil
		}
		return nil, err
	}
	return out, nil
}

func (s *Service) listOwnTicketsPG(ctx context.Context, userID string) ([]HelpTicketSummary, error) {
	if err := s.ensureSeeded(ctx); err != nil {
		return nil, err
	}
	rows, err := s.pool.Query(ctx, `
		SELECT `+feedbackTicketColumns+`
		FROM cms_feedback_tickets
		WHERE submitter_id = $1
		ORDER BY updated_at DESC, created_at DESC, id ASC
	`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	tickets := make([]FeedbackTicket, 0)
	for rows.Next() {
		fb, err := scanFeedbackTicket(rows)
		if err != nil {
			return nil, err
		}
		tickets = append(tickets, fb)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	ticketIDs := make([]string, 0, len(tickets))
	for _, fb := range tickets {
		ticketIDs = append(ticketIDs, fb.ID)
	}
	counts, err := listPublicReplyCountsBatchQuerier(ctx, s.pool, ticketIDs)
	if err != nil {
		return nil, err
	}
	out := make([]HelpTicketSummary, 0, len(tickets))
	for _, fb := range tickets {
		out = append(out, ticketSummary(fb, counts[fb.ID]))
	}
	return out, nil
}

func (s *Service) getOwnTicketPG(ctx context.Context, userID, ticketID string) (HelpTicketDetail, error) {
	if err := s.ensureSeeded(ctx); err != nil {
		return HelpTicketDetail{}, err
	}
	fb, err := scanFeedbackTicket(s.pool.QueryRow(ctx, `
		SELECT `+feedbackTicketColumns+`
		FROM cms_feedback_tickets
		WHERE id = $1
	`, ticketID))
	if errors.Is(err, pgx.ErrNoRows) {
		return HelpTicketDetail{}, ErrTicketNotFound
	}
	if err != nil {
		return HelpTicketDetail{}, err
	}
	if fb.SubmitterID != userID {
		return HelpTicketDetail{}, ErrTicketNotFound
	}
	msgs, err := s.listTicketMessagesPool(ctx, ticketID, true)
	if err != nil {
		return HelpTicketDetail{}, err
	}
	return buildHelpTicketDetail(fb, msgs), nil
}

func (s *Service) addUserReplyPG(ctx context.Context, actor auth.Principal, ticketID, msg string, reopen bool) (HelpTicketDetail, error) {
	if err := s.ensureSeeded(ctx); err != nil {
		return HelpTicketDetail{}, err
	}
	now := time.Now().UTC()
	var detail HelpTicketDetail
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		fb, err := scanFeedbackTicket(tx.QueryRow(ctx, `
			SELECT `+feedbackTicketColumns+`
			FROM cms_feedback_tickets
			WHERE id = $1
			FOR UPDATE
		`, ticketID))
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrTicketNotFound
		}
		if err != nil {
			return err
		}
		if fb.SubmitterID != actor.ID {
			return ErrTicketNotFound
		}
		if _, err := tx.Exec(ctx, `
			INSERT INTO help_ticket_messages (ticket_id, visibility, author_id, author_role, body, created_at)
			VALUES ($1, $2, $3, $4, $5, $6)
		`, fb.ID, TicketVisibilityPublic, actor.ID, string(actor.Role), msg, now); err != nil {
			if isUndefinedTableErr(err) {
				return ErrTicketMessagesUnavailable
			}
			return err
		}
		newStatus := fb.Status
		if reopen && fb.Status == "RESOLVED" {
			newStatus = "OPEN"
		}
		if _, err := tx.Exec(ctx, `
			UPDATE cms_feedback_tickets
			SET status = $2, updated_at = $3
			WHERE id = $1
		`, fb.ID, newStatus, now); err != nil {
			return err
		}
		if err := appendAuditTx(ctx, tx, auditActorIDForHelpFeedback(actor), string(actor.Role), "REPLY_FEEDBACK", "FEEDBACK", fb.ID,
			fmt.Sprintf("Helpdesk reply added to ticket %s", fb.ID), map[string]any{"status": newStatus, "visibility": TicketVisibilityPublic}); err != nil {
			return err
		}
		fb.Status = newStatus
		fb.UpdatedAt = now
		msgs, err := listTicketMessagesQuerier(ctx, tx, fb.ID, true)
		if err != nil {
			return err
		}
		detail = buildHelpTicketDetail(fb, msgs)
		return nil
	})
	if err != nil {
		return HelpTicketDetail{}, err
	}
	return detail, nil
}

func (s *Service) listSupportTicketsPG(ctx context.Context, filter SupportTicketFilter) ([]SupportTicket, error) {
	if err := s.ensureSeeded(ctx); err != nil {
		return nil, err
	}
	conditions := make([]string, 0, 4)
	args := make([]any, 0, 4)
	add := func(column, value string) {
		args = append(args, value)
		conditions = append(conditions, fmt.Sprintf("%s = $%d", column, len(args)))
	}
	if filter.Status != "" {
		add("status", filter.Status)
	}
	if filter.Category != "" {
		add("category", filter.Category)
	}
	if filter.Locale != "" {
		add("locale", filter.Locale)
	}
	if filter.Priority != "" {
		add("priority", filter.Priority)
	}
	query := `SELECT ` + feedbackTicketColumns + ` FROM cms_feedback_tickets`
	if len(conditions) > 0 {
		query += ` WHERE ` + strings.Join(conditions, " AND ")
	}
	query += ` ORDER BY CASE priority WHEN 'URGENT' THEN 0 WHEN 'HIGH' THEN 1 WHEN 'NORMAL' THEN 2 ELSE 3 END, created_at DESC, id ASC`
	rows, err := s.pool.Query(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	tickets := make([]FeedbackTicket, 0)
	for rows.Next() {
		fb, err := scanFeedbackTicket(rows)
		if err != nil {
			return nil, err
		}
		tickets = append(tickets, fb)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	ticketIDs := make([]string, 0, len(tickets))
	for _, fb := range tickets {
		ticketIDs = append(ticketIDs, fb.ID)
	}
	messagesByTicket, err := listTicketMessagesBatchQuerier(ctx, s.pool, ticketIDs, false)
	if err != nil {
		return nil, err
	}
	out := make([]SupportTicket, 0, len(tickets))
	for _, fb := range tickets {
		out = append(out, buildSupportTicket(fb, messagesByTicket[fb.ID]))
	}
	return out, nil
}

func (s *Service) addSupportMessagePG(ctx context.Context, actor auth.Principal, ticketID, visibility, msg string) (SupportTicket, error) {
	if err := s.ensureSeeded(ctx); err != nil {
		return SupportTicket{}, err
	}
	now := time.Now().UTC()
	var ticket SupportTicket
	action := "SUPPORT_INTERNAL_NOTE"
	if visibility == TicketVisibilityPublic {
		action = "SUPPORT_PUBLIC_REPLY"
	}
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		fb, err := scanFeedbackTicket(tx.QueryRow(ctx, `
			SELECT `+feedbackTicketColumns+`
			FROM cms_feedback_tickets
			WHERE id = $1
			FOR UPDATE
		`, ticketID))
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrTicketNotFound
		}
		if err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `
			INSERT INTO help_ticket_messages (ticket_id, visibility, author_id, author_role, body, created_at)
			VALUES ($1, $2, $3, $4, $5, $6)
		`, fb.ID, visibility, actor.ID, string(actor.Role), msg, now); err != nil {
			if isUndefinedTableErr(err) {
				return ErrTicketMessagesUnavailable
			}
			return err
		}
		if visibility == TicketVisibilityPublic {
			if _, err := tx.Exec(ctx, `
				UPDATE cms_feedback_tickets
				SET updated_by = $2, updated_at = $3
				WHERE id = $1
			`, fb.ID, actor.ID, now); err != nil {
				return err
			}
		} else {
			if _, err := tx.Exec(ctx, `
				UPDATE cms_feedback_tickets
				SET updated_by = $2
				WHERE id = $1
			`, fb.ID, actor.ID); err != nil {
				return err
			}
		}
		if err := appendAuditTx(ctx, tx, actor.ID, string(actor.Role), action, "FEEDBACK", fb.ID,
			fmt.Sprintf("Updated helpdesk ticket %s with %s", fb.ID, visibility), map[string]any{"status": fb.Status, "visibility": visibility}); err != nil {
			return err
		}
		fb.UpdatedBy = actor.ID
		if visibility == TicketVisibilityPublic {
			fb.UpdatedAt = now
		}
		msgs, err := listTicketMessagesQuerier(ctx, tx, fb.ID, false)
		if err != nil {
			return err
		}
		ticket = buildSupportTicket(fb, msgs)
		return nil
	})
	if err != nil {
		return SupportTicket{}, err
	}
	return ticket, nil
}
