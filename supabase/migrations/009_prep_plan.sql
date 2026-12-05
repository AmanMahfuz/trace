-- Phase 4A: Add nullable prep_plan_json column to applications
ALTER TABLE public.applications
  ADD COLUMN IF NOT EXISTS prep_plan_json jsonb;

NOTIFY pgrst, 'reload schema';
