import { NextResponse } from 'next/server';
import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { adaptPreparationPlan } from '@/lib/intelligence/preparation';
import {
  TranscriptTurnSchema,
  assessTranscriptSufficiency,
  parsePersistedTranscript,
} from '@/lib/intelligence/interview-evidence';
import {
  InterviewEvaluationSchema,
  PreparationPlanSchema,
} from '@/lib/schemas/ingest';

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY ?? process.env.GOOGLE_GENERATIVE_AI_API_KEY ?? '',
});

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

    const rawBody = await req.json().catch(() => null);
    if (!rawBody) {
      return NextResponse.json({ error: 'Invalid JSON request body' }, { status: 400 });
    }

    const body = RequestSchema.parse(rawBody);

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
          .select('locked_resume_snapshot, parsed_jd_json, gap_analysis_json, prep_plan_json, canonical_profile_id')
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

    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: [
        {
          role: 'user',
          parts: [
            {
              text: JSON.stringify({
                locked_resume: lockedResume,
                job_spec: app.parsed_jd_json,
                true_gaps: trueGaps,
                interview_transcript: persistedTranscript,
              }),
            },
          ],
        },
      ],
      config: {
        systemInstruction:
          'Evaluate the candidate strictly against their locked resume claims and identified true gaps. Flag any resume bullet the candidate failed to defend convincingly.',
        responseMimeType: 'application/json',
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        responseSchema: z.toJSONSchema(EvaluationSchema, { target: 'openapi-3.0' }) as any,
        temperature: 0.2,
      },
    });

    if (!response.text) {
      return NextResponse.json(
        { error: 'Evaluation model returned an empty response' },
        { status: 502 }
      );
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(response.text);
    } catch {
      return NextResponse.json(
        { error: 'Evaluation model returned malformed JSON' },
        { status: 502 }
      );
    }

    const evaluation = EvaluationSchema.parse(parsedJson);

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
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        { error: 'Invalid evaluation payload', details: err.issues },
        { status: 400 }
      );
    }
    const message = err instanceof Error ? err.message : 'Failed to evaluate interview session';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
