package leaderboards

import (
	"context"
	"time"
)

// Rank only eligible profiles. Never project names, classroom identifiers or
// crew invite codes. Group entries use a representative UUID for stable ties.
func (s *Service) results(ctx context.Context, student string, grade int, challenge, scope string, now time.Time) ([]LeaderboardEntry, error) {
	rows, err := s.pool.Query(ctx, `
 WITH eligible AS (
 SELECT p.id,p.grade,p.masked_display_name,
 p.id=me.id AS mine,
 CASE $3::text WHEN 'CHAMPION_CLASS' THEN p.classroom_id::text
 WHEN 'STAR_CREW' THEN CASE WHEN m.payload->>'code'<>'' AND r.payload->>'code'=m.payload->>'code'
 AND r.payload->'members' @> jsonb_build_array(jsonb_build_object('studentId',p.id)) THEN m.payload->>'code' END
 ELSE p.id::text END AS team,
 date_trunc(CASE $3::text WHEN 'HERO_OF_DAY' THEN 'day' WHEN 'TOP_BRAIN' THEN 'week'
 WHEN 'STAR_CREW' THEN 'week' WHEN 'CHAMPION_CLASS' THEN 'month' ELSE 'quarter' END,$5::timestamptz,me.timezone) AS since,
 to_char($5::timestamptz AT TIME ZONE coalesce(nullif(me.timezone,''),'Asia/Jakarta'), 'IYYY-"W"IW') AS week_key
 FROM student_profiles me JOIN student_profiles p ON p.grade=me.grade
 LEFT JOIN classrooms c ON c.id=p.classroom_id
 LEFT JOIN shared_state m ON $3::text='STAR_CREW' AND m.scope='crew' AND m.key='member:'||p.id::text
 LEFT JOIN shared_state r ON $3::text='STAR_CREW' AND r.scope='crew' AND r.key='code:'||(m.payload->>'code')
 WHERE me.id=$1::uuid AND me.grade=$2::int AND coalesce(c.leaderboard_enabled,true)
 AND CASE $4::text WHEN 'SCHOOL' THEN p.school_id=me.school_id
 WHEN 'CLASS' THEN p.school_id=me.school_id AND p.classroom_id=me.classroom_id
 ELSE true END
 ), scores AS (
 SELECT e.*,
 CASE $3::text WHEN 'SUPER_NOVA' THEN (SELECT (payload->'weekly'->>e.week_key)::bigint FROM phase2_state WHERE student_id=e.id AND module='supernova_progress_v1')
 WHEN 'ORBIT_STREAK' THEN (SELECT max(longest_streak) FROM student_streaks WHERE student_id=e.id)
 ELSE (SELECT sum(delta) FROM currency_transactions WHERE student_id=e.id AND currency='SP'
 AND created_at BETWEEN e.since AND $5::timestamptz AND ($3::text IN ('HERO_OF_DAY','TOP_BRAIN','CHAMPION_CLASS','STAR_CREW') OR source_type=$3::text)) END AS score
 FROM eligible e WHERE team IS NOT NULL
 ), grouped AS (
 SELECT min(id::text) AS id,bool_or(mine) AS mine,sum(score)::bigint AS score
 FROM scores GROUP BY team HAVING sum(score)>0
 )
 SELECT g.id,g.mine,g.score,p.masked_display_name,p.grade,
 coalesce(nullif(p.astro_buddy_config->>'colorHex',''),'#6366F1')
 FROM grouped g JOIN student_profiles p ON p.id=g.id::uuid`,
		student, grade, challenge, scope, now)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	entries := make([]LeaderboardEntry, 0)
	for rows.Next() {
		e := LeaderboardEntry{}
		var rawName string
		if err := rows.Scan(&e.StudentID, &e.IsCurrent, &e.Score, &rawName, &e.Grade, &e.BuddyColor); err != nil {
			return nil, err
		}
		e.MaskedName = maskName(rawName)
		entries = append(entries, e)
	}
	return entries, rows.Err()
}
