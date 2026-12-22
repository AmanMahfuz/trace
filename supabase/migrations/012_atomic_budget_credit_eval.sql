-- Phase 6C.4.2: Atomic Budget Counters, Interview Credit+Session Transaction, and Evaluation Claim/Fencing

-- ============================================================================
-- Part A: Atomic AI Budget Counter Increment
-- ============================================================================
CREATE OR REPLACE FUNCTION public.increment_budget_counters(
  p_day text,
  p_provider text,
  p_calls integer,
  p_tokens integer,
  p_failures integer
)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  INSERT INTO public.budget_counters (day, provider, calls, tokens, failures, updated_at)
  VALUES (
    p_day,
    p_provider,
    GREATEST(0, p_calls),
    GREATEST(0, p_tokens),
    GREATEST(0, p_failures),
    now()
  )
  ON CONFLICT (day, provider) DO UPDATE SET
    calls = public.budget_counters.calls + GREATEST(0, EXCLUDED.calls),
    tokens = public.budget_counters.tokens + GREATEST(0, EXCLUDED.tokens),
    failures = public.budget_counters.failures + GREATEST(0, EXCLUDED.failures),
    updated_at = now();
$$;

REVOKE ALL ON FUNCTION public.increment_budget_counters(text, text, integer, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.increment_budget_counters(text, text, integer, integer, integer) TO service_role;

-- ============================================================================
-- Part B: Atomic Interview Credit Deduction + Session Creation
-- ============================================================================
CREATE OR REPLACE FUNCTION public.start_interview_session_with_credit(
  p_user_id uuid,
  p_application_id uuid,
  p_persona text,
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller_role text := coalesce(current_setting('request.jwt.claim.role', true), '');
  v_credits integer;
  v_session_id uuid;
BEGIN
  IF v_caller_role <> 'service_role' AND auth.uid() IS DISTINCT FROM p_user_id THEN
    RETURN jsonb_build_object('success', false, 'error', 'UNAUTHORIZED');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.applications
    WHERE id = p_application_id AND user_id = p_user_id
  ) THEN
    RETURN jsonb_build_object('success', false, 'error', 'APPLICATION_NOT_FOUND');
  END IF;

  SELECT practice_credits INTO v_credits
  FROM public.profiles
  WHERE id = p_user_id
  FOR UPDATE;

  IF v_credits IS NULL OR v_credits < 1 THEN
    RETURN jsonb_build_object('success', false, 'error', 'INSUFFICIENT_CREDITS');
  END IF;

  UPDATE public.profiles
  SET practice_credits = practice_credits - 1
  WHERE id = p_user_id;

  INSERT INTO public.credit_ledger (user_id, application_id, delta, reason)
  VALUES (p_user_id, p_application_id, -1, p_reason);

  INSERT INTO public.interview_sessions (application_id, user_id, persona)
  VALUES (p_application_id, p_user_id, p_persona)
  RETURNING id INTO v_session_id;

  RETURN jsonb_build_object('success', true, 'session_id', v_session_id);
END;
$$;

REVOKE ALL ON FUNCTION public.start_interview_session_with_credit(uuid, uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.start_interview_session_with_credit(uuid, uuid, text, text) TO authenticated, service_role;

-- ============================================================================
-- Part C: Evaluation Claim, Lease, and Fencing Token
-- ============================================================================
ALTER TABLE public.interview_sessions
  ADD COLUMN IF NOT EXISTS evaluation_claim_token uuid,
  ADD COLUMN IF NOT EXISTS evaluation_claimed_at timestamptz;

CREATE OR REPLACE FUNCTION public.claim_interview_evaluation(
  p_session_id uuid,
  p_application_id uuid,
  p_user_id uuid,
  p_lease_seconds integer DEFAULT 120
)
RETURNS TABLE(claimed boolean, claim_token uuid, already_evaluated boolean)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller_role text := coalesce(current_setting('request.jwt.claim.role', true), '');
  v_token uuid := gen_random_uuid();
  v_eval_exists boolean;
BEGIN
  IF v_caller_role <> 'service_role' AND auth.uid() IS DISTINCT FROM p_user_id THEN
    RETURN QUERY SELECT false, NULL::uuid, false;
    RETURN;
  END IF;

  UPDATE public.interview_sessions
  SET evaluation_claim_token = v_token,
      evaluation_claimed_at = now()
  WHERE id = p_session_id
    AND application_id = p_application_id
    AND user_id = p_user_id
    AND evaluation_json IS NULL
    AND (
      evaluation_claim_token IS NULL
      OR evaluation_claimed_at < now() - make_interval(secs => GREATEST(1, p_lease_seconds))
    );

  IF FOUND THEN
    RETURN QUERY SELECT true, v_token, false;
    RETURN;
  END IF;

  SELECT (evaluation_json IS NOT NULL) INTO v_eval_exists
  FROM public.interview_sessions
  WHERE id = p_session_id
    AND application_id = p_application_id
    AND user_id = p_user_id;

  RETURN QUERY SELECT false, NULL::uuid, COALESCE(v_eval_exists, false);
END;
$$;

CREATE OR REPLACE FUNCTION public.complete_interview_evaluation(
  p_session_id uuid,
  p_user_id uuid,
  p_claim_token uuid,
  p_evaluation jsonb
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller_role text := coalesce(current_setting('request.jwt.claim.role', true), '');
BEGIN
  IF v_caller_role <> 'service_role' AND auth.uid() IS DISTINCT FROM p_user_id THEN
    RETURN false;
  END IF;

  UPDATE public.interview_sessions
  SET evaluation_json = p_evaluation,
      ended_at = now(),
      evaluation_claim_token = NULL,
      evaluation_claimed_at = NULL
  WHERE id = p_session_id
    AND user_id = p_user_id
    AND evaluation_claim_token = p_claim_token
    AND evaluation_json IS NULL;

  RETURN FOUND;
END;
$$;

CREATE OR REPLACE FUNCTION public.release_interview_evaluation_claim(
  p_session_id uuid,
  p_user_id uuid,
  p_claim_token uuid
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller_role text := coalesce(current_setting('request.jwt.claim.role', true), '');
BEGIN
  IF v_caller_role <> 'service_role' AND auth.uid() IS DISTINCT FROM p_user_id THEN
    RETURN false;
  END IF;

  UPDATE public.interview_sessions
  SET evaluation_claim_token = NULL,
      evaluation_claimed_at = NULL
  WHERE id = p_session_id
    AND user_id = p_user_id
    AND evaluation_claim_token = p_claim_token
    AND evaluation_json IS NULL;

  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_interview_evaluation(uuid, uuid, uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.claim_interview_evaluation(uuid, uuid, uuid, integer) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.complete_interview_evaluation(uuid, uuid, uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.complete_interview_evaluation(uuid, uuid, uuid, jsonb) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.release_interview_evaluation_claim(uuid, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.release_interview_evaluation_claim(uuid, uuid, uuid) TO authenticated, service_role;
