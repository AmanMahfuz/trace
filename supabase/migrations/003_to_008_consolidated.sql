BEGIN;

-- ============================================================================
-- 1. PROFILES: Indian Fresher Eligibility Baseline & Carry-Over Weak Areas
-- ============================================================================
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS grad_year integer,
  ADD COLUMN IF NOT EXISTS branch text,
  ADD COLUMN IF NOT EXISTS aggregate_pct numeric(5,2),
  ADD COLUMN IF NOT EXISTS active_backlogs integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS track text CHECK (track IN ('software','data','other')),
  ADD COLUMN IF NOT EXISTS onboarding_completed boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS credits integer NOT NULL DEFAULT 3,
  ADD COLUMN IF NOT EXISTS carry_over_weak_areas jsonb NOT NULL DEFAULT '[]'::jsonb;

-- ============================================================================
-- 2. RESUMES (Unified Studio Drafts & Saved Documents)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.resumes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title text NOT NULL DEFAULT 'Untitled Resume',
  content_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_default boolean NOT NULL DEFAULT false,
  ats_score integer,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.resumes
  ADD COLUMN IF NOT EXISTS title text NOT NULL DEFAULT 'Untitled Resume',
  ADD COLUMN IF NOT EXISTS content_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS is_default boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS ats_score integer,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE public.resumes
  ALTER COLUMN storage_path DROP NOT NULL,
  ALTER COLUMN parsed DROP NOT NULL;

ALTER TABLE public.resumes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "resumes_owner_all" ON public.resumes;
CREATE POLICY "resumes_owner_all"
  ON public.resumes
  FOR ALL
  TO authenticated
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);

CREATE INDEX IF NOT EXISTS idx_resumes_user_id ON public.resumes(user_id);

-- ============================================================================
-- 3. CANONICAL PROFILES (Immutable Source of Truth for Diffing & Auto-Match)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.canonical_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title text NOT NULL DEFAULT 'Master Resume',
  raw_markdown text NOT NULL DEFAULT '',
  parsed_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.canonical_profiles
  ADD COLUMN IF NOT EXISTS title text NOT NULL DEFAULT 'Master Resume',
  ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE public.canonical_profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "canonical_profiles_owner_all" ON public.canonical_profiles;
CREATE POLICY "canonical_profiles_owner_all"
  ON public.canonical_profiles
  FOR ALL
  TO authenticated
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);

CREATE INDEX IF NOT EXISTS idx_canonical_profiles_user_id ON public.canonical_profiles(user_id);

-- ============================================================================
-- 4. APPLICATIONS: Tailoring Scores, Locked Snapshots & Rejection Autopsy
-- ============================================================================
ALTER TABLE public.applications
  ADD COLUMN IF NOT EXISTS canonical_profile_id uuid REFERENCES public.canonical_profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS company_name text,
  ADD COLUMN IF NOT EXISTS role_title text,
  ADD COLUMN IF NOT EXISTS job_url text,
  ADD COLUMN IF NOT EXISTS raw_jd text,
  ADD COLUMN IF NOT EXISTS parsed_jd_json jsonb,
  ADD COLUMN IF NOT EXISTS baseline_ats_score integer,
  ADD COLUMN IF NOT EXISTS tailored_ats_score integer,
  ADD COLUMN IF NOT EXISTS gap_analysis_json jsonb,
  ADD COLUMN IF NOT EXISTS locked_resume_snapshot jsonb,
  ADD COLUMN IF NOT EXISTS rejection_autopsy_json jsonb,
  ADD COLUMN IF NOT EXISTS eligibility jsonb,
  ADD COLUMN IF NOT EXISTS eligibility_skipped boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS process_stages jsonb,
  ADD COLUMN IF NOT EXISTS needs_followup boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS last_nudged_at timestamptz,
  ADD COLUMN IF NOT EXISTS position_order integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE public.applications
  ALTER COLUMN resume_id DROP NOT NULL,
  ALTER COLUMN job_id DROP NOT NULL;

ALTER TABLE public.applications
  DROP CONSTRAINT IF EXISTS applications_status_check;

ALTER TABLE public.applications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "applications_owner_all" ON public.applications;
CREATE POLICY "applications_owner_all"
  ON public.applications
  FOR ALL
  TO authenticated
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);

-- ============================================================================
-- 5. RESUME DIFFS (Line-by-Line Fact-Locked Tailoring Proposals)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.resume_diffs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id uuid NOT NULL REFERENCES public.applications(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  section_path text NOT NULL,
  original_text text NOT NULL,
  proposed_text text NOT NULL,
  reasoning text,
  canonical_evidence text,
  hallucination_flag boolean NOT NULL DEFAULT false,
  approval_status text NOT NULL DEFAULT 'pending'
    CHECK (approval_status IN ('pending', 'accepted', 'rejected')),
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.resume_diffs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "resume_diffs_owner_all" ON public.resume_diffs;
CREATE POLICY "resume_diffs_owner_all"
  ON public.resume_diffs
  FOR ALL
  TO authenticated
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);

CREATE INDEX IF NOT EXISTS idx_resume_diffs_application_id ON public.resume_diffs(application_id);

-- ============================================================================
-- 6. PIPELINE RUNS & STEPS (002_pipeline_engine.sql schema)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.pipeline_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  status text CHECK (status IN ('pending', 'running', 'completed', 'failed')) DEFAULT 'pending',
  current_step text,
  context jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.pipeline_steps (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id uuid NOT NULL REFERENCES public.pipeline_runs(id) ON DELETE CASCADE,
  step_name text NOT NULL,
  step_order int NOT NULL DEFAULT 0,
  status text CHECK (status IN ('pending', 'running', 'completed', 'failed')) DEFAULT 'pending',
  input jsonb,
  output jsonb,
  error text,
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_pipeline_steps_run_status ON public.pipeline_steps (run_id, status, step_order);
CREATE INDEX IF NOT EXISTS idx_pipeline_runs_user_status ON public.pipeline_runs (user_id, status);

ALTER TABLE public.pipeline_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pipeline_steps ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "own_pipeline_runs" ON public.pipeline_runs;
CREATE POLICY "own_pipeline_runs"
  ON public.pipeline_runs
  FOR ALL
  TO authenticated
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "own_pipeline_steps" ON public.pipeline_steps;
CREATE POLICY "own_pipeline_steps"
  ON public.pipeline_steps
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.pipeline_runs
      WHERE public.pipeline_runs.id = public.pipeline_steps.run_id
        AND public.pipeline_runs.user_id = (select auth.uid())
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.pipeline_runs
      WHERE public.pipeline_runs.id = public.pipeline_steps.run_id
        AND public.pipeline_runs.user_id = (select auth.uid())
    )
  );

-- ============================================================================
-- 7. INTERVIEW SESSIONS & PRACTICE SESSIONS
-- ============================================================================
ALTER TABLE public.interview_sessions
  ADD COLUMN IF NOT EXISTS mode text DEFAULT 'full-round',
  ADD COLUMN IF NOT EXISTS persona text NOT NULL DEFAULT 'technical_lead',
  ADD COLUMN IF NOT EXISTS transcript_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS evaluation_json jsonb;

ALTER TABLE public.interview_sessions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "interview_sessions_owner_all" ON public.interview_sessions;
CREATE POLICY "interview_sessions_owner_all"
  ON public.interview_sessions
  FOR ALL
  TO authenticated
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);

CREATE TABLE IF NOT EXISTS public.practice_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  application_id uuid REFERENCES public.applications(id) ON DELETE SET NULL,
  mode text NOT NULL CHECK (mode IN ('self-intro','project-deepdive','hr','full-round')),
  credit_charged boolean NOT NULL DEFAULT false,
  transcript jsonb NOT NULL DEFAULT '[]'::jsonb,
  scorecard jsonb,
  started_at timestamptz DEFAULT now(),
  ended_at timestamptz
);

ALTER TABLE public.practice_sessions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can manage own practice sessions" ON public.practice_sessions;
CREATE POLICY "Users can manage own practice sessions"
  ON public.practice_sessions
  FOR ALL
  TO authenticated
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);

CREATE INDEX IF NOT EXISTS idx_practice_sessions_user_id ON public.practice_sessions (user_id);
CREATE INDEX IF NOT EXISTS idx_practice_sessions_application_id ON public.practice_sessions (application_id);

COMMIT;

-- Force PostgREST to reload schema cache immediately
NOTIFY pgrst, 'reload schema';
