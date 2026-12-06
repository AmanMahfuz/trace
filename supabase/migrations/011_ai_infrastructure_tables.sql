-- Phase 6A (C6): Forward-only migration for AI infrastructure tables & columns
-- (llm_cache, budget_counters, ai_logs extensions)

CREATE TABLE IF NOT EXISTS public.llm_cache (
  key text PRIMARY KEY,
  output jsonb NOT NULL,
  prompt_version text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '7 days')
);

CREATE INDEX IF NOT EXISTS idx_llm_cache_expires_at
  ON public.llm_cache (expires_at);

ALTER TABLE public.llm_cache ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.llm_cache FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.llm_cache TO service_role;

CREATE TABLE IF NOT EXISTS public.budget_counters (
  day text NOT NULL,
  provider text NOT NULL,
  calls integer NOT NULL DEFAULT 0 CHECK (calls >= 0),
  tokens integer NOT NULL DEFAULT 0 CHECK (tokens >= 0),
  failures integer NOT NULL DEFAULT 0 CHECK (failures >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (day, provider)
);

ALTER TABLE public.budget_counters ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.budget_counters FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.budget_counters TO service_role;

ALTER TABLE public.ai_logs
  ADD COLUMN IF NOT EXISTS provider text,
  ADD COLUMN IF NOT EXISTS prompt_version text,
  ADD COLUMN IF NOT EXISTS tokens_in integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS tokens_out integer NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_ai_logs_user_task_created
  ON public.ai_logs (user_id, task, created_at DESC);

ALTER TABLE public.ai_logs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.ai_logs FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.ai_logs TO service_role;

NOTIFY pgrst, 'reload schema';
