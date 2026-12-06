-- Phase 6A (C4): Harden SECURITY DEFINER RPCs with explicit search_path,
-- caller identity/ownership checks, and least-privilege execution grants.

CREATE OR REPLACE FUNCTION public.claim_next_pipeline_step(p_run_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_step record;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.pipeline_runs
    WHERE id = p_run_id AND user_id = auth.uid()
  ) THEN
    RAISE EXCEPTION 'Unauthorized: pipeline run not owned by caller' USING ERRCODE = '42501';
  END IF;

  SELECT *
  INTO v_step
  FROM public.pipeline_steps
  WHERE run_id = p_run_id
    AND status = 'pending'
  ORDER BY step_order ASC, created_at ASC
  LIMIT 1
  FOR UPDATE SKIP LOCKED;

  IF v_step.id IS NULL THEN
    RETURN NULL;
  END IF;

  UPDATE public.pipeline_steps
  SET status = 'running',
      started_at = now()
  WHERE id = v_step.id;

  UPDATE public.pipeline_runs
  SET status = 'running',
      current_step = v_step.step_name,
      updated_at = now()
  WHERE id = p_run_id;

  RETURN row_to_json(v_step);
END;
$$;

CREATE OR REPLACE FUNCTION public.complete_pipeline_step(
  p_step_id uuid,
  p_output jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_run_id uuid;
  v_has_more boolean;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT EXISTS (
    SELECT 1
    FROM public.pipeline_steps s
    JOIN public.pipeline_runs r ON r.id = s.run_id
    WHERE s.id = p_step_id AND r.user_id = auth.uid()
  ) THEN
    RAISE EXCEPTION 'Unauthorized: pipeline step not owned by caller' USING ERRCODE = '42501';
  END IF;

  UPDATE public.pipeline_steps
  SET status = 'completed',
      output = p_output,
      completed_at = now()
  WHERE id = p_step_id
  RETURNING run_id INTO v_run_id;

  IF v_run_id IS NULL THEN
    RAISE EXCEPTION 'Pipeline step not found' USING ERRCODE = 'P0002';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.pipeline_steps WHERE run_id = v_run_id AND status = 'pending'
  ) INTO v_has_more;

  IF NOT v_has_more THEN
    UPDATE public.pipeline_runs
    SET status = 'completed',
        updated_at = now()
    WHERE id = v_run_id;
  ELSE
    UPDATE public.pipeline_runs
    SET updated_at = now()
    WHERE id = v_run_id;
  END IF;

  RETURN jsonb_build_object('run_id', v_run_id, 'has_more', v_has_more);
END;
$$;

CREATE OR REPLACE FUNCTION public.fail_pipeline_step(
  p_step_id uuid,
  p_error text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_run_id uuid;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT EXISTS (
    SELECT 1
    FROM public.pipeline_steps s
    JOIN public.pipeline_runs r ON r.id = s.run_id
    WHERE s.id = p_step_id AND r.user_id = auth.uid()
  ) THEN
    RAISE EXCEPTION 'Unauthorized: pipeline step not owned by caller' USING ERRCODE = '42501';
  END IF;

  UPDATE public.pipeline_steps
  SET status = 'failed',
      error = p_error,
      completed_at = now()
  WHERE id = p_step_id
  RETURNING run_id INTO v_run_id;

  IF v_run_id IS NOT NULL THEN
    UPDATE public.pipeline_runs
    SET status = 'failed',
        updated_at = now()
    WHERE id = v_run_id;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.deduct_interview_credit(
  p_user_id uuid,
  p_application_id uuid,
  p_reason text DEFAULT 'Voice practice session'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_credits int;
  v_existing_session_id uuid;
BEGIN
  -- When called via an authenticated JWT, caller must own both user_id and application_id.
  -- When auth.uid() IS NULL (service_role), trusted backend workflows remain permitted.
  IF auth.uid() IS NOT NULL THEN
    IF p_user_id IS DISTINCT FROM auth.uid() THEN
      RAISE EXCEPTION 'Unauthorized: cannot deduct credits for another user' USING ERRCODE = '42501';
    END IF;
    IF p_application_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.applications
      WHERE id = p_application_id AND user_id = auth.uid()
    ) THEN
      RAISE EXCEPTION 'Unauthorized: application not owned by caller' USING ERRCODE = '42501';
    END IF;
  END IF;

  -- Idempotency check: recent session started within 15 seconds for this application
  SELECT id INTO v_existing_session_id
  FROM public.interview_sessions
  WHERE user_id = p_user_id
    AND application_id = p_application_id
    AND started_at > now() - interval '15 seconds'
  ORDER BY started_at DESC
  LIMIT 1;

  IF v_existing_session_id IS NOT NULL THEN
    RETURN jsonb_build_object('success', true, 'charged', false, 'existingSessionId', v_existing_session_id);
  END IF;

  -- Row-level lock on user profile
  SELECT credits INTO v_credits
  FROM public.profiles
  WHERE id = p_user_id
  FOR UPDATE;

  IF v_credits IS NULL OR v_credits < 1 THEN
    RETURN jsonb_build_object('success', false, 'charged', false, 'error', 'INSUFFICIENT_CREDITS');
  END IF;

  UPDATE public.profiles
  SET credits = credits - 1
  WHERE id = p_user_id;

  INSERT INTO public.credit_ledger (user_id, delta, reason)
  VALUES (p_user_id, -1, p_reason || ' for application: ' || p_application_id::text);

  RETURN jsonb_build_object('success', true, 'charged', true, 'creditsRemaining', v_credits - 1);
END;
$$;

CREATE OR REPLACE FUNCTION public.recover_stalled_pipeline_runs()
RETURNS int
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_recovered int := 0;
BEGIN
  UPDATE public.pipeline_steps
  SET status = 'pending',
      started_at = null
  WHERE status = 'running'
    AND started_at < now() - interval '5 minutes';

  WITH stalled AS (
    UPDATE public.pipeline_runs
    SET status = 'pending',
        updated_at = now()
    WHERE status = 'running'
      AND updated_at < now() - interval '5 minutes'
    RETURNING id
  )
  SELECT count(*) INTO v_recovered FROM stalled;

  RETURN v_recovered;
END;
$$;

-- Least-privilege execution grants
REVOKE ALL ON FUNCTION public.claim_next_pipeline_step(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_next_pipeline_step(uuid) TO service_role;

REVOKE ALL ON FUNCTION public.complete_pipeline_step(uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.complete_pipeline_step(uuid, jsonb) TO service_role;

REVOKE ALL ON FUNCTION public.fail_pipeline_step(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fail_pipeline_step(uuid, text) TO service_role;

REVOKE ALL ON FUNCTION public.recover_stalled_pipeline_runs() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.recover_stalled_pipeline_runs() TO service_role;

REVOKE ALL ON FUNCTION public.deduct_interview_credit(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.deduct_interview_credit(uuid, uuid, text) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.rls_auto_enable() FROM PUBLIC, anon, authenticated;
