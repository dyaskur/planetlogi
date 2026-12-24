package social

import (
	"context"
	"errors"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
)

var errNoOpponent = errors.New("no eligible opponent")

type match struct {
	profile OpponentProfile
	score   int
}

// Check both roster and membership pointers. A stale pointer alone cannot
// grant crew access. Never select a login or profile name; the non-writable
// astro_buddy_name column is a curated Astro Buddy display label.
func (s *Service) matches(ctx context.Context, q interface {
	Query(context.Context, string, ...any) (pgx.Rows, error)
}, student string, grade int, mode, id string, now time.Time) ([]match, error) {
	mode = strings.ToUpper(strings.TrimSpace(mode))
	rows, err := q.Query(ctx, `
 WITH eligible AS (
 SELECT p.id,p.grade,p.masked_display_name,coalesce(nullif(p.astro_buddy_name,''),'Starry Pilot') AS buddy_name,
 coalesce(nullif(p.astro_buddy_config->>'colorHex',''),'#6366F1') AS buddy_color,
 coalesce(p.classroom_id=me.classroom_id AND p.school_id=me.school_id,false) AS classmates,
 coalesce(m.payload->>'code'<>'' AND m.payload->>'code'=other.payload->>'code'
 AND r.payload->>'code'=m.payload->>'code'
 AND r.payload->'members' @> jsonb_build_array(jsonb_build_object('studentId',p.id),jsonb_build_object('studentId',me.id)),false) AS crewmates
 FROM student_profiles me JOIN student_profiles p ON p.grade=me.grade AND p.id<>me.id
 LEFT JOIN shared_state m ON m.scope='crew' AND m.key='member:'||me.id::text
 LEFT JOIN shared_state other ON other.scope='crew' AND other.key='member:'||p.id::text
 LEFT JOIN shared_state r ON r.scope='crew' AND r.key='code:'||(m.payload->>'code')
 WHERE me.id=$1::uuid AND ($2::int=0 OR me.grade=$2::int) AND ($3::text='' OR p.id::text=$3::text)
 ), candidates AS (
 SELECT * FROM eligible WHERE CASE $4::text WHEN 'CLASSMATE' THEN classmates WHEN 'CREW' THEN crewmates ELSE true END
 ), scored AS (
 SELECT c.*,
 coalesce((SELECT sum(delta) FROM currency_transactions WHERE student_id=c.id AND currency='SP'
 AND created_at BETWEEN date_trunc('week',$5::timestamptz,'UTC') AND $5::timestamptz),0)::bigint AS weekly_sp,
 coalesce(latest.score,0) AS score,
 coalesce(latest.has_result,false) AS has_result
 FROM candidates c
 LEFT JOIN LATERAL (
 SELECT (d->'record'->>'playerScore')::int AS score,true AS has_result
 FROM phase2_state st
 CROSS JOIN LATERAL jsonb_array_elements(coalesce(st.payload->'duels','[]'::jsonb)) d
 WHERE st.student_id=c.id AND st.module=$6::text
 AND d->'record'->>'status'='COMPLETED'
 AND d->'record'->>'scoreUnavailable' IS DISTINCT FROM 'true'
 AND d->'record'->>'playerScore' IS NOT NULL
 ORDER BY (d->'record'->>'completedAt')::timestamptz DESC NULLS LAST LIMIT 1
 ) latest ON true
 )
 SELECT id::text,grade,masked_display_name,buddy_color,buddy_name,classmates,crewmates,weekly_sp,score
 FROM scored ORDER BY has_result DESC,random() LIMIT 30`, student, grade, id, mode, now, duelsStateModule)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []match
	for rows.Next() {
		var m match
		p := &m.profile
		var rawName, buddyColor, buddy string
		var classmates, crew bool
		if err := rows.Scan(&p.ID, &p.Grade, &rawName, &buddyColor, &buddy, &classmates, &crew, &p.WeeklySP, &m.score); err != nil {
			return nil, err
		}
		p.MaskedName = maskDisplayName(rawName)
		p.BuddyColor = buddyColor
		p.BuddyName = buddy
		p.Relation = "RANDOM"
		if classmates {
			p.Relation = "CLASSMATE"
		} else if crew {
			p.Relation = "CREW"
		}
		out = append(out, m)
	}
	return out, rows.Err()
}

// A completed outgoing round can be replayed once by its recipient. Reuse the
// same questions and the sender's server-graded score, never their answers.
func (s *Service) incomingRound(ctx context.Context, student string, grade int, now time.Time) (persistedDuel, error) {
	var d persistedDuel
	var sender string
	err := s.pool.QueryRow(ctx, `
 SELECT p.id::text,d FROM student_profiles me JOIN student_profiles p ON p.grade=me.grade AND p.id<>me.id
 JOIN phase2_state st ON st.student_id=p.id AND st.module=$2::text
 CROSS JOIN LATERAL jsonb_array_elements(coalesce(st.payload->'duels','[]'::jsonb)) d
 WHERE me.id=$1::uuid AND me.grade=$3::int AND d->'record'->'opponent'->>'id'=me.id::text
 AND d->'record'->>'direction'='OUTGOING' AND d->'record'->>'status'='COMPLETED'
 AND d->'record'->>'scoreUnavailable' IS DISTINCT FROM 'true'
 AND d->'record'->>'playerScore' IS NOT NULL
 AND (d->'record'->>'completedAt')::timestamptz BETWEEN $4 AND $5
 ORDER BY (d->'record'->>'completedAt')::timestamptz DESC LIMIT 1`, student, duelsStateModule, grade, now.Add(-activeDuelTTL), now).Scan(&sender, &d)
	if errors.Is(err, pgx.ErrNoRows) {
		return persistedDuel{}, nil
	}
	if err != nil {
		return persistedDuel{}, err
	}
	peers, err := s.matches(ctx, s.pool, student, grade, d.Record.Mode, sender, now)
	if err != nil || len(peers) == 0 {
		return persistedDuel{}, err
	}
	d.ID = "reply-" + d.ID
	d.Record = DuelRecord{ID: d.ID, Mode: d.Record.Mode, Direction: "INCOMING", Status: "PENDING", CreatedAt: *d.Record.CompletedAt, Opponent: peers[0].profile, OpponentScore: d.Record.PlayerScore}
	return d, nil
}
