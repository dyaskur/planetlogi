-- +goose Up
-- The share of correct answers is now rounded instead of cut off (6 of 7 is 86%, not 85%).
-- Bring stored values in line, because digests and class lists read them directly.
-- A window holds at most 20 answers, so rounding never moves a skill to another tier.
UPDATE training_skill_stats
SET proficiency_pct = ROUND(recent_correct_count * 100.0 / recent_window_count)
WHERE recent_window_count > 0
  AND recent_correct_count BETWEEN 0 AND recent_window_count
  AND proficiency_pct = recent_correct_count * 100 / recent_window_count
  AND proficiency_pct <> ROUND(recent_correct_count * 100.0 / recent_window_count);

-- +goose Down
UPDATE training_skill_stats
SET proficiency_pct = recent_correct_count * 100 / recent_window_count
WHERE recent_window_count > 0
  AND recent_correct_count BETWEEN 0 AND recent_window_count
  AND proficiency_pct = ROUND(recent_correct_count * 100.0 / recent_window_count);
