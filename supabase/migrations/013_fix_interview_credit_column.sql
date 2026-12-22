-- Forward-only fix: public.profiles uses `credits` (not `practice_credits`).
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

  SELECT credits INTO v_credits
  FROM public.profiles
  WHERE id = p_user_id
  FOR UPDATE;

  IF v_credits IS NULL OR v_credits < 1 THEN
    RETURN jsonb_build_object('success', false, 'error', 'INSUFFICIENT_CREDITS');
  END IF;

  UPDATE public.profiles
  SET credits = credits - 1
  WHERE id = p_user_id;

  INSERT INTO public.credit_ledger (user_id, delta, reason)
  VALUES (p_user_id, -1, p_reason);

  INSERT INTO public.interview_sessions (application_id, user_id, persona)
  VALUES (p_application_id, p_user_id, p_persona)
  RETURNING id INTO v_session_id;

  RETURN jsonb_build_object('success', true, 'session_id', v_session_id);
END;
$$;

REVOKE ALL ON FUNCTION public.start_interview_session_with_credit(uuid, uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.start_interview_session_with_credit(uuid, uuid, text, text) TO authenticated, service_role;
