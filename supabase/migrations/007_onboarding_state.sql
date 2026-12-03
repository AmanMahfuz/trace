-- 007_onboarding_state.sql
-- Tracks whether a new user has completed the 2-step eligibility + resume-fork onboarding.

ALTER TABLE profiles
  ADD COLUMN IF NOT EXISTS onboarding_completed BOOLEAN NOT NULL DEFAULT false;

-- Backfill existing users who already have eligibility details
UPDATE profiles
SET onboarding_completed = true
WHERE grad_year IS NOT NULL;
