-- +goose Up
ALTER TABLE student_profiles
    ADD COLUMN IF NOT EXISTS profile_check_later_until TIMESTAMPTZ;

-- Students who were already active before the profile check existed are not new.
UPDATE student_profiles sp
SET profile_checked_at = NOW()
WHERE sp.profile_checked_at IS NULL
  AND (
      EXISTS (SELECT 1 FROM student_wallets w WHERE w.student_id = sp.id AND w.total_sp > 0)
      OR EXISTS (SELECT 1 FROM student_streaks st WHERE st.student_id = sp.id AND st.longest_streak > 0)
      OR EXISTS (SELECT 1 FROM daily_orbit_sessions d WHERE d.student_id = sp.id AND d.completed_at IS NOT NULL)
  );

-- +goose Down
ALTER TABLE student_profiles
    DROP COLUMN IF EXISTS profile_check_later_until;
