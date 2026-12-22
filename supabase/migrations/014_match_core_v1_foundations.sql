-- Migration 014: Match Core V1 Foundations (M0)
-- Adds V1 schema columns & tables with strict RLS (user_id = auth.uid()) and schema_version.
-- Keeps existing resumes & applications rows backward-compatible.

-- 1. Keep resumes compatible with V1 fields (kind, application_id, source_snapshot_hash, schema_version)
alter table if exists resumes
  add column if not exists kind text check (kind in ('base', 'uploaded', 'tailored')) default 'uploaded',
  add column if not exists application_id uuid references applications(id) on delete set null,
  add column if not exists source_snapshot_hash text,
  add column if not exists schema_version int not null default 1;

create index if not exists idx_resumes_kind on resumes (user_id, kind);
create index if not exists idx_resumes_application_id on resumes (application_id);

-- 2. Extend applications for locked snapshot & inspectable stage tracking
alter table if exists applications
  add column if not exists base_resume_id uuid references resumes(id) on delete set null,
  add column if not exists snapshot_json jsonb,
  add column if not exists snapshot_hash text,
  add column if not exists jd_text text,
  add column if not exists jd_hash text,
  add column if not exists job_title text,
  add column if not exists company text,
  add column if not exists analysis_status text check (analysis_status in ('queued', 'running', 'completed', 'failed')) default 'queued',
  add column if not exists analysis_stage text,
  add column if not exists schema_version int not null default 1;

create index if not exists idx_applications_snapshot_hash on applications (user_id, snapshot_hash);
create index if not exists idx_applications_jd_hash on applications (user_id, jd_hash);

-- 3. Requirements extracted and normalised from JD
create table if not exists requirements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  application_id uuid not null references applications(id) on delete cascade,
  name text not null,
  aliases jsonb not null default '[]'::jsonb,
  level text not null check (level in ('must', 'nice')) default 'must',
  weight numeric(6,2) not null default 2,
  type text not null default 'skill',
  source_quote text,
  schema_version int not null default 1,
  created_at timestamptz not null default now()
);

create index if not exists idx_requirements_app on requirements (user_id, application_id);

-- 4. Suggestions referencing stable snapshot IDs (never index paths)
create table if not exists suggestions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  application_id uuid not null references applications(id) on delete cascade,
  type text not null check (
    type in ('rewrite_bullet', 'rewrite_summary', 'reorder_bullets', 'reorder_items', 'reorder_skills', 'append_bullet')
  ),
  target_id text not null,
  before_text text,
  after_text text,
  keywords jsonb not null default '[]'::jsonb,
  reason text,
  impact numeric(6,2) not null default 0,
  status text not null check (status in ('pending', 'accepted', 'rejected', 'edited', 'stale')) default 'pending',
  edited_text text,
  guard_result jsonb,
  model text,
  prompt_version text,
  schema_version int not null default 1,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_suggestions_app_status on suggestions (user_id, application_id, status);

-- 5. User-confirmed gap answers for missing requirements
create table if not exists gap_answers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  application_id uuid not null references applications(id) on delete cascade,
  requirement_id uuid not null references requirements(id) on delete cascade,
  answer_text text not null,
  generated_bullet text,
  add_to_base boolean not null default false,
  schema_version int not null default 1,
  confirmed_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_gap_answers_app on gap_answers (user_id, application_id);

-- 6. Inspectable stage logs (NEVER store resume text or contact details)
create table if not exists analysis_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  application_id uuid not null references applications(id) on delete cascade,
  stage text not null,
  status text not null check (status in ('queued', 'running', 'completed', 'failed')),
  duration_ms int,
  provider text,
  model text,
  tokens_in int,
  tokens_out int,
  error_code text,
  schema_version int not null default 1,
  created_at timestamptz not null default now()
);

create index if not exists idx_analysis_runs_app on analysis_runs (user_id, application_id, created_at desc);

-- 7. Enable RLS and enforce owner-only access (user_id = auth.uid())
alter table requirements enable row level security;
alter table suggestions enable row level security;
alter table gap_answers enable row level security;
alter table analysis_runs enable row level security;

drop policy if exists "Users manage own requirements" on requirements;
create policy "Users manage own requirements" on requirements
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users manage own suggestions" on suggestions;
create policy "Users manage own suggestions" on suggestions
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users manage own gap answers" on gap_answers;
create policy "Users manage own gap answers" on gap_answers
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users manage own analysis runs" on analysis_runs;
create policy "Users manage own analysis runs" on analysis_runs
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
