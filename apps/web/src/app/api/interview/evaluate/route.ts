import { NextResponse } from 'next/server';

export const maxDuration = 60;
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { checkRateLimit } from '@/lib/rate-limit';
import { callAI } from '@/lib/ai/provider';
import { toSafeAiErrorResponse } from '@/lib/ai/httpError';
import { adaptPreparationPlan } from '@/lib/intelligence/preparation';
import {
  buildInterviewTruthAgenda,
  fetchApplicationDiffsSafe,
  verifyAndScoreProbeVerdicts,
} from '@/lib/intelligence/interview-truth';
import {
  TranscriptTurnSchema,
  assessTranscriptSufficiency,
  parsePersistedTranscript,
} from '@/lib/intelligence/interview-evidence';
import {
  InterviewEvaluationSchema,
  PreparationPlanSchema,
  ProbeVerdictSchema,
} from '@/lib/schemas/ingest';

const RequestSchema = z.object({
  sessionId: z.string().uuid(),
  applicationId: z.string().uuid(),
  // Optional and non-authoritative: server always evaluates persisted transcript_json
  transcript: z.array(TranscriptTurnSchema).optional(),
  durationSeconds: z.number().nonnegative().optional(),
});

const EvaluationSchema = z.object({
  overall_score: z.number().min(0).max(100),
  claim_defense_score: z.number().min(0).max(100),
  gap_handling_score: z.number().min(0).max(100),
  verified_strengths: z.array(z.string()),
  exposed_weaknesses: z.array(z.string()),
  actionable_drills: z.array(
    z.object({
      question_asked: z.string(),
      critique: z.string(),
      stronger_framing: z.string(),
    })
  ),
  probe_verdicts: z.array(ProbeVerdictSchema).optional(),
});

export async function POST(req: Request) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const allowed = await checkRateLimit(user.id, 'interview_evaluate', 10);
    if (!allowed) {
      return NextResponse.json(
        { error: 'Hourly evaluation limit reached (10/hour). Please try again shortly.' },
        { status: 429 }
      );
    }

    const rawBody = await req.json().catch(() => null);
    if (!rawBody) {
      return NextResponse.json({ error: 'Invalid JSON request body' }, { status: 400 });
    }

    let body: z.infer<typeof RequestSchema>;
    try {
      body = RequestSchema.parse(rawBody);
    } catch (err: unknown) {
      if (err instanceof z.ZodError) {
        return NextResponse.json(
          { error: 'Invalid evaluation payload', details: err.issues },
          { status: 400 }
        );
      }
      return NextResponse.json({ error: 'Invalid evaluation payload' }, { status: 400 });
    }

    // Verify session ownership, application linkage, and prevent duplicate evaluation
    const [{ data: session, error: sessionErr }, { data: app, error: appErr }] =
      await Promise.all([
        supabase
          .from('interview_sessions')
          .select('id, application_id, transcript_json, evaluation_json')
          .eq('id', body.sessionId)
          .eq('application_id', body.applicationId)
          .eq('user_id', user.id)
          .single(),
        supabase
          .from('applications')
          .select('locked_resume_snapshot, parsed_jd_json, gap_analysis_json, prep_plan_json, canonical_profile_id, updated_at')
          .eq('id', body.applicationId)
          .eq('user_id', user.id)
          .single(),
      ]);

    if (sessionErr || !session) {
      return NextResponse.json({ error: 'Interview session not found' }, { status: 404 });
    }

    if (appErr || !app) {
      return NextResponse.json({ error: 'Application not found' }, { status: 404 });
    }

    if (session.evaluation_json !== null && session.evaluation_json !== undefined) {
      return NextResponse.json(
        { error: 'This interview session has already been evaluated.' },
        { status: 409 }
      );
    }

    const persistedTranscript = parsePersistedTranscript(session.transcript_json);
    const sufficiency = assessTranscriptSufficiency(persistedTranscript);
    if (!sufficiency.sufficient) {
      return NextResponse.json(
        {
          error: sufficiency.reason,
          substantiveCandidateTurns: sufficiency.substantiveCandidateTurns,
        },
        { status: 422 }
      );
    }

    let lockedResume = app.locked_resume_snapshot as Record<string, unknown> | null;
    if (!lockedResume && app.canonical_profile_id) {
      const { data: canonical } = await supabase
        .from('canonical_profiles')
        .select('parsed_json')
        .eq('id', app.canonical_profile_id)
        .eq('user_id', user.id)
        .single();
      lockedResume = (canonical?.parsed_json as Record<string, unknown> | null) ?? null;
    }

    const gapAnalysis = (app.gap_analysis_json ?? {}) as { true_gaps?: unknown };
    const trueGaps = Array.isArray(gapAnalysis.true_gaps) ? gapAnalysis.true_gaps : [];
    const diffs = await fetchApplicationDiffsSafe(supabase, body.applicationId, user.id);
    const parsedJd = (app.parsed_jd_json as Record<string, unknown> | null) ?? null;
    const truthAgenda = buildInterviewTruthAgenda({
      lockedResumeSnapshot: lockedResume ?? {},
      acceptedDiffs: diffs,
      parsedJd,
      gapAnalysis: (app.gap_analysis_json as Record<string, unknown> | null) ?? null,
      roleTitle: (parsedJd as { role_title?: string } | null)?.role_title,
      companyName: (parsedJd as { company_name?: string } | null)?.company_name,
    });

    // Atomically claim evaluation with lease & fencing token before invoking paid AI generation
    let claimToken: string | null = null;
    if (typeof supabase.rpc === 'function') {
      const { data: claimRows, error: claimErr } = await supabase.rpc(
        'claim_interview_evaluation',
        {
          p_session_id: body.sessionId,
          p_application_id: body.applicationId,
          p_user_id: user.id,
        }
      );
      const claimRow = Array.isArray(claimRows) ? claimRows[0] : claimRows;
      if (claimErr || !claimRow?.claimed) {
        return NextResponse.json(
          {
            error: claimRow?.already_evaluated
              ? 'This interview session has already been evaluated.'
              : 'Interview evaluation is already in progress.',
          },
          { status: 409 }
        );
      }
      claimToken = claimRow.claim_token as string;
    }

    const transcriptForEval = [...persistedTranscript];
    while (
      transcriptForEval.length > 0 &&
      transcriptForEval[transcriptForEval.length - 1]?.role === 'interviewer'
    ) {
      transcriptForEval.pop();
    }

    let rawEvaluation: z.infer<typeof EvaluationSchema>;
    try {
      rawEvaluation = await callAI({
        tier: 'fast',
        task: 'interview_evaluate',
        schema: EvaluationSchema,
        system:
          'Evaluate the candidate strictly against their tailored/locked resume claims, Truth claims to defend (metrics, newly verified gap bullets, listed-only skills), and unresolved true gaps. Return strictly valid JSON matching the schema, including one entry in probe_verdicts for every item in probes_to_grade. For each probe_verdict set verdict to "defended", "partial", "failed", or "not_asked"; whenever verdict is not "not_asked", candidate_quote MUST be an exact verbatim substring copied word-for-word from the candidate\'s role="user" messages in interview_transcript. Flag any resume claim or verified gap bullet the candidate failed to defend convincingly. Only evaluate questions the candidate actually answered; do not penalize the candidate for an unanswered final interviewer prompt or topics cut off when the session ended. In actionable_drills.stronger_framing, never invent or extrapolate new numbers, user counts, or concurrency claims beyond what is explicitly stated in the candidate\'s resume or transcript.',
        prompt: JSON.stringify({
          locked_resume: lockedResume,
          tailored_resume: truthAgenda.tailoredResume,
          truth_claims_to_defend: truthAgenda.truthContext,
          probes_to_grade: truthAgenda.probes,
          job_spec: app.parsed_jd_json,
          true_gaps: truthAgenda.unresolvedGaps.length > 0 ? truthAgenda.unresolvedGaps : trueGaps,
          interview_transcript: transcriptForEval,
        }),
        temperature: 0.2,
        sensitivity: 'personal',
        userId: user.id,
      });
    } catch (aiErr: unknown) {
      if (claimToken && typeof supabase.rpc === 'function') {
        try {
          await supabase.rpc('release_interview_evaluation_claim', {
            p_session_id: body.sessionId,
            p_user_id: user.id,
            p_claim_token: claimToken,
          });
        } catch (releaseErr) {
          console.error('Failed to release evaluation claim:', releaseErr);
        }
      }
      throw aiErr;
    }

    const candidateUserTurns = transcriptForEval
      .filter((t) => t.role === 'user')
      .map((t) => t.text);

    // Compute deterministic scores & verified quotes whenever probe_verdicts are returned.
    // Preserve raw shape if omitted so legacy callers/mocks stay backwards-compatible.
    const evaluation =
      Array.isArray(rawEvaluation.probe_verdicts) && rawEvaluation.probe_verdicts.length > 0
        ? (() => {
            const scored = verifyAndScoreProbeVerdicts(
              truthAgenda.probes,
              rawEvaluation.probe_verdicts,
              candidateUserTurns
            );
            return {
              ...rawEvaluation,
              probe_verdicts: scored.probe_verdicts,
              claim_defense_score:
                scored.claim_defense_score ?? rawEvaluation.claim_defense_score,
              gap_handling_score:
                scored.gap_handling_score ?? rawEvaluation.gap_handling_score,
              overall_score: scored.overall_score ?? rawEvaluation.overall_score,
              claims_defended_count: scored.claims_defended_count,
              claims_evaluated_count: scored.claims_evaluated_count,
              answered_turns: scored.answered_turns,
              is_early_read: scored.is_early_read,
              evaluated_resume_updated_at:
                (app as { updated_at?: string | null }).updated_at ?? new Date().toISOString(),
            };
          })()
        : rawEvaluation;

    if (claimToken && typeof supabase.rpc === 'function') {
      const { data: completed, error: completeErr } = await supabase.rpc(
        'complete_interview_evaluation',
        {
          p_session_id: body.sessionId,
          p_user_id: user.id,
          p_claim_token: claimToken,
          p_evaluation: evaluation,
        }
      );
      if (completeErr || completed === false) {
        return NextResponse.json(
          { error: 'Evaluation claim expired or was superseded.' },
          { status: 409 }
        );
      }
    } else {
      const { error: updateErr } = await supabase
        .from('interview_sessions')
        .update({
          evaluation_json: evaluation,
          ended_at: new Date().toISOString(),
        })
        .eq('id', body.sessionId)
        .eq('user_id', user.id)
        .is('evaluation_json', null);

      if (updateErr) {
        return NextResponse.json(
          { error: updateErr.message ?? 'Failed to persist evaluation' },
          { status: 500 }
        );
      }
    }

    // Best-effort preparation reconciliation: never invalidate a saved evaluation if prep update fails
    try {
      const parsedPrep = PreparationPlanSchema.safeParse(app.prep_plan_json);
      if (parsedPrep.success) {
        const parsedEval = InterviewEvaluationSchema.parse(evaluation);
        const adaptedPlan = adaptPreparationPlan({
          previousPlan: parsedPrep.data,
          evaluation: parsedEval,
          sessionId: body.sessionId,
        });
        const { error: prepUpdateErr } = await supabase
          .from('applications')
          .update({
            prep_plan_json: adaptedPlan,
            updated_at: new Date().toISOString(),
          })
          .eq('id', body.applicationId)
          .eq('user_id', user.id);

        if (prepUpdateErr) {
          console.error('Best-effort prep reconciliation DB error:', prepUpdateErr.message);
        }
      }
    } catch (prepErr) {
      console.error('Best-effort prep reconciliation failed:', prepErr);
    }

    return NextResponse.json({ evaluation });
  } catch (err: unknown) {
    return toSafeAiErrorResponse(
      err,
      'Failed to evaluate interview session. Your transcript is saved — please retry.'
    );
  }
}
