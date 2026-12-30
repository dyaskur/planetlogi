-- +goose Up
ALTER TABLE student_profiles
    ADD COLUMN IF NOT EXISTS profile_check_later_until TIMESTAMPTZ;

-- Students who were already active before the profile check existed are not new.
UPDATE student_profiles sp
SET profile_checked_at = NOW()
WHERE sp.profile_checked_at IS NULL
  AND (
      EXISTS (SELECT 1 FROM student_wallets w WHERE w.student_id = sp.id AND (w.total_sp > 0 OR w.pilot_xp > 0 OR w.total_star_scrolls > 0))
      OR EXISTS (SELECT 1 FROM student_streaks st WHERE st.student_id = sp.id AND st.longest_streak > 0)
      OR EXISTS (SELECT 1 FROM training_skill_stats ts WHERE ts.student_id = sp.id AND ts.recent_window_count > 0)
      OR EXISTS (SELECT 1 FROM daily_orbit_sessions d WHERE d.student_id = sp.id AND d.completed_at IS NOT NULL)
  );

-- +goose Down
-- The profile_checked_at values written above stay: they can't be told apart from
-- real confirmations, and removing those would ask every student again.
ALTER TABLE student_profiles
    DROP COLUMN IF EXISTS profile_check_later_until;
