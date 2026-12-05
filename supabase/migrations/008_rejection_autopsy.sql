-- 008_rejection_autopsy.sql
-- Store per-application autopsy diagnosis and user-level recurring weak areas

ALTER TABLE public.applications
  ADD COLUMN IF NOT EXISTS rejection_autopsy_json jsonb;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS carry_over_weak_areas jsonb NOT NULL DEFAULT '[]'::jsonb;
