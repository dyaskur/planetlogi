-- +goose Up
-- Repair streak rows created by the old missing-record fallback, which started
-- students at 3/3/2/2 even though they had never completed a day. Rows with any
-- completed day, a completion date, or another longest streak are preserved, and
-- the seeded demo student (pilot1) keeps its intentional 3/3/2/2 start.
WITH fallback_rows AS (
    SELECT ss.student_id, ss.subject_id
    FROM student_streaks ss
    JOIN student_profiles sp ON sp.id = ss.student_id
    WHERE LOWER(sp.login_id) <> 'pilot1'
      AND ss.longest_streak = 3
      AND ss.last_completed_local_date IS NULL
      AND (
          (ss.current_streak = 3 AND ss.cryo_shields <= 2 AND ss.nova_pet_stage = 2)
          OR (ss.current_streak = 0 AND ss.cryo_shields = 0 AND ss.nova_pet_stage = 1)
      )
      AND NOT EXISTS (
          SELECT 1
          FROM streak_calendar_days scd
          WHERE scd.student_id = ss.student_id
            AND scd.subject_id = ss.subject_id
            AND scd.status = 'COMPLETED'
      )
),
repaired AS (
    UPDATE student_streaks ss
    SET current_streak = 0,
        longest_streak = 0,
        cryo_shields = 1,
        nova_pet_stage = 1,
        updated_at = NOW()
    FROM fallback_rows f
    WHERE ss.student_id = f.student_id
      AND ss.subject_id = f.subject_id
    RETURNING ss.student_id, ss.subject_id
)
DELETE FROM streak_calendar_days scd
USING repaired r
WHERE scd.student_id = r.student_id
  AND scd.subject_id = r.subject_id
  AND scd.status IN ('FROZEN', 'MISSED');

-- +goose Down
-- Forward-only data repair; restoring synthetic 3/3/2/2 defaults would recreate
-- unearned streaks and shields for students who never completed a day.
DO $$
BEGIN
    RAISE EXCEPTION 'Migration 202612280001_streak_missing_record_defaults is forward-only; rollback is disabled to preserve repaired streak state. Run a forward corrective migration or restore a verified backup.';
END $$;
