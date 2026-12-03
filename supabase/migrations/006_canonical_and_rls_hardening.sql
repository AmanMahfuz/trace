-- 1. Canonical Profiles (Source of Truth)
CREATE TABLE IF NOT EXISTS canonical_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title TEXT NOT NULL DEFAULT 'Master Resume',
  raw_markdown TEXT NOT NULL,
  parsed_json JSONB NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_canonical_profiles_user_id ON canonical_profiles(user_id);

-- 2. Extend applications for diff-checked tailoring & snapshot locking
ALTER TABLE applications
  ADD COLUMN IF NOT EXISTS canonical_profile_id UUID REFERENCES canonical_profiles(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS company_name TEXT,
  ADD COLUMN IF NOT EXISTS role_title TEXT,
  ADD COLUMN IF NOT EXISTS job_url TEXT,
  ADD COLUMN IF NOT EXISTS raw_jd TEXT,
  ADD COLUMN IF NOT EXISTS parsed_jd_json JSONB,
  ADD COLUMN IF NOT EXISTS baseline_ats_score INTEGER CHECK (baseline_ats_score BETWEEN 0 AND 100),
  ADD COLUMN IF NOT EXISTS tailored_ats_score INTEGER CHECK (tailored_ats_score BETWEEN 0 AND 100),
  ADD COLUMN IF NOT EXISTS gap_analysis_json JSONB,
  ADD COLUMN IF NOT EXISTS locked_resume_snapshot JSONB,
  ADD COLUMN IF NOT EXISTS position_order DOUBLE PRECISION NOT NULL DEFAULT 0;

-- 3. Granular Resume Tailoring Diffs
CREATE TABLE IF NOT EXISTS resume_diffs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id UUID NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  section_path TEXT NOT NULL,
  original_text TEXT NOT NULL,
  proposed_text TEXT NOT NULL,
  reasoning TEXT NOT NULL,
  hallucination_flag BOOLEAN NOT NULL DEFAULT false,
  approval_status TEXT NOT NULL DEFAULT 'pending' CHECK (approval_status IN ('pending', 'accepted', 'rejected')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_resume_diffs_user_app ON resume_diffs(user_id, application_id);

-- 4. Extend interview_sessions for grounded voice debriefs
ALTER TABLE interview_sessions
  ADD COLUMN IF NOT EXISTS persona TEXT NOT NULL DEFAULT 'technical_lead',
  ADD COLUMN IF NOT EXISTS transcript_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS evaluation_json JSONB,
  ADD COLUMN IF NOT EXISTS duration_seconds INTEGER DEFAULT 0;

-- 5. Enable RLS on new tables + ai_logs
ALTER TABLE canonical_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE resume_diffs ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_logs ENABLE ROW LEVEL SECURITY;

-- Owner-only policies scoped TO authenticated with explicit WITH CHECK
DROP POLICY IF EXISTS "Users manage own canonical profiles" ON canonical_profiles;
CREATE POLICY "Users manage own canonical profiles" ON canonical_profiles
  FOR ALL TO authenticated
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "Users manage own resume diffs" ON resume_diffs;
CREATE POLICY "Users manage own resume diffs" ON resume_diffs
  FOR ALL TO authenticated
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);

-- Harden existing core tables with explicit WITH CHECK & TO authenticated
DROP POLICY IF EXISTS "Users manage own applications" ON applications;
CREATE POLICY "Users manage own applications" ON applications
  FOR ALL TO authenticated
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "Users manage own interview sessions" ON interview_sessions;
CREATE POLICY "Users manage own interview sessions" ON interview_sessions
  FOR ALL TO authenticated
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);
