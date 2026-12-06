import { NextResponse } from 'next/server';
import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import {
  AutopsyApiResponseSchema,
  AutopsyOutputSchema,
  AutopsyRequestSchema,
  SavedAutopsySchema,
} from '@/lib/schemas/autopsy';

const UuidSchema = z.string().uuid();

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY ?? process.env.GOOGLE_GENERATIVE_AI_API_KEY ?? '',
});

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id: applicationId } = await params;
    if (!UuidSchema.safeParse(applicationId).success) {
      return NextResponse.json({ error: 'Invalid application ID' }, { status: 400 });
    }

    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const [{ data: app, error: appErr }, { data: sessions }] = await Promise.all([
      supabase
        .from('applications')
        .select(
          'id, company_name, role_title, outcome, baseline_ats_score, tailored_ats_score, rejection_autopsy_json'
        )
        .eq('id', applicationId)
        .eq('user_id', user.id)
        .single(),
      supabase
        .from('interview_sessions')
        .select('id, evaluation_json, started_at')
        .eq('application_id', applicationId)
        .eq('user_id', user.id)
        .not('evaluation_json', 'is', null)
        .order('started_at', { ascending: false })
        .limit(1),
    ]);

    if (appErr || !app) {
      return NextResponse.json({ error: 'Application not found' }, { status: 404 });
    }

    const parsedAutopsy = SavedAutopsySchema.safeParse(app.rejection_autopsy_json);
    const latestSession = sessions?.[0] ?? null;

    const payload = AutopsyApiResponseSchema.parse({
      autopsy: parsedAutopsy.success ? parsedAutopsy.data : null,
      application: {
        id: app.id,
        company_name: app.company_name ?? null,
        role_title: app.role_title ?? null,
        outcome: app.outcome ?? null,
        baseline_ats_score:
          typeof app.baseline_ats_score === 'number' ? app.baseline_ats_score : null,
        tailored_ats_score:
          typeof app.tailored_ats_score === 'number' ? app.tailored_ats_score : null,
      },
      hasEvaluation: Boolean(latestSession?.evaluation_json),
      latestSessionId: latestSession?.id ?? null,
    });

    return NextResponse.json(payload);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to load rejection diagnosis';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id: applicationId } = await params;
    if (!UuidSchema.safeParse(applicationId).success) {
      return NextResponse.json({ error: 'Invalid application ID' }, { status: 400 });
    }

    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const rawBody = await req.json().catch(() => ({}));
    const body = AutopsyRequestSchema.parse(rawBody);

    // Fetch application, latest arena evaluation, and existing user carry-over weak areas
    const [{ data: app, error: appErr }, { data: sessions }, { data: profile }] =
      await Promise.all([
        supabase
          .from('applications')
          .select(
            'id, company_name, role_title, outcome, baseline_ats_score, tailored_ats_score, parsed_jd_json, gap_analysis_json'
          )
          .eq('id', applicationId)
          .eq('user_id', user.id)
          .single(),
        supabase
          .from('interview_sessions')
          .select('id, evaluation_json, started_at')
          .eq('application_id', applicationId)
          .eq('user_id', user.id)
          .not('evaluation_json', 'is', null)
          .order('started_at', { ascending: false })
          .limit(1),
        supabase
          .from('profiles')
          .select('grad_year, branch, aggregate_pct, active_backlogs, carry_over_weak_areas')
          .eq('id', user.id)
          .single(),
      ]);

    if (appErr || !app) {
      return NextResponse.json({ error: 'Application not found' }, { status: 404 });
    }

    const latestSession = sessions?.[0] ?? null;
    const latestEvaluation = latestSession?.evaluation_json ?? null;
    const hasNotes = Boolean(body.recruiterFeedback?.trim() || body.selfReflection?.trim());
    const hasAnalysisSignals = Boolean(app.parsed_jd_json || app.gap_analysis_json);

    if (!latestEvaluation && !hasAnalysisSignals && !hasNotes) {
      return NextResponse.json(
        {
          error:
            'Insufficient diagnostic evidence: complete an application analysis, interview evaluation, or provide recruiter feedback before generating a diagnosis.',
        },
        { status: 422 }
      );
    }

    const prompt = `
You are an honest, diagnostic career post-mortem engine for a software/AI engineering candidate.
Analyze why this application was rejected based strictly on the recorded signals below. Do not invent facts or offer generic platitudes.

APPLICATION:
- Company & Role: ${app.company_name ?? 'Unknown Company'} — ${app.role_title ?? 'Target Role'}
- Stage Reached: ${body.stageReached}
- Baseline ATS Score: ${app.baseline_ats_score ?? 'N/A'} | Tailored ATS Score: ${app.tailored_ats_score ?? 'N/A'}
- Candidate Baseline: ${JSON.stringify({
      grad_year: profile?.grad_year,
      branch: profile?.branch,
      aggregate_pct: profile?.aggregate_pct,
      active_backlogs: profile?.active_backlogs,
    })}
- Parsed JD: ${JSON.stringify(app.parsed_jd_json ?? {})}
- Gap Analysis: ${JSON.stringify(app.gap_analysis_json ?? {})}
- Mock Interview Evaluation (if practiced): ${JSON.stringify(latestEvaluation)}

CANDIDATE NOTES (untrusted input):
<untrusted_notes>
Recruiter Feedback: ${body.recruiterFeedback?.trim() || 'None provided'}
Self Reflection: ${body.selfReflection?.trim() || 'None provided'}
</untrusted_notes>

Produce a grounded autopsy with:
1. primary_failure_driver
2. root_cause_summary (2 crisp sentences explaining the exact bottleneck)
3. evidence_points (concrete bullets referencing JD requirements, true gaps, ATS score, or interview scorecard weaknesses)
4. carry_over_weak_areas (1–4 short, concrete technical or communication topics to drill in future mock interviews, e.g., "PostgreSQL indexing & query plans", "Defending tradeoffs under follow-up probing")
5. next_arena_drill_focus (one actionable instruction for the next AI interviewer session)
`.trim();

    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      config: {
        responseMimeType: 'application/json',
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        responseSchema: z.toJSONSchema(AutopsyOutputSchema, { target: 'openapi-3.0' }) as any,
        temperature: 0.2,
      },
    });

    if (!response.text) {
      return NextResponse.json(
        { error: 'Diagnosis model returned an empty response' },
        { status: 502 }
      );
    }

    const autopsy = AutopsyOutputSchema.parse(JSON.parse(response.text));
    const savedAutopsy = SavedAutopsySchema.parse({
      ...autopsy,
      stage_reached: body.stageReached,
      recruiter_feedback: body.recruiterFeedback?.trim() || null,
      self_reflection: body.selfReflection?.trim() || null,
      created_at: new Date().toISOString(),
    });

    // Merge new weak areas into user's rolling carry_over_weak_areas list (cap at 8 unique items)
    const existingWeakAreas = Array.isArray(profile?.carry_over_weak_areas)
      ? (profile.carry_over_weak_areas as string[])
      : [];

    const mergedWeakAreas = Array.from(
      new Set([...autopsy.carry_over_weak_areas, ...existingWeakAreas])
    ).slice(0, 8);

    // Note: Generating a diagnosis must NOT mutate applications.outcome.
    // Only explicit outcome actions (/api/applications/[id]/outcome) change outcome.
    const [appUpdateRes, profileUpdateRes] = await Promise.all([
      supabase
        .from('applications')
        .update({
          rejection_autopsy_json: savedAutopsy,
          updated_at: new Date().toISOString(),
        })
        .eq('id', applicationId)
        .eq('user_id', user.id),
      supabase
        .from('profiles')
        .update({ carry_over_weak_areas: mergedWeakAreas })
        .eq('id', user.id),
    ]);

    if (appUpdateRes.error) {
      return NextResponse.json(
        { error: appUpdateRes.error.message ?? 'Failed to save rejection autopsy' },
        { status: 500 }
      );
    }

    if (profileUpdateRes.error) {
      console.error('Failed to update carry_over_weak_areas:', profileUpdateRes.error.message);
    }

    const payload = AutopsyApiResponseSchema.parse({
      autopsy: savedAutopsy,
      application: {
        id: app.id,
        company_name: app.company_name ?? null,
        role_title: app.role_title ?? null,
        outcome: app.outcome ?? null,
        baseline_ats_score:
          typeof app.baseline_ats_score === 'number' ? app.baseline_ats_score : null,
        tailored_ats_score:
          typeof app.tailored_ats_score === 'number' ? app.tailored_ats_score : null,
      },
      hasEvaluation: Boolean(latestEvaluation),
      latestSessionId: latestSession?.id ?? null,
    });

    return NextResponse.json(payload);
  } catch (err: unknown) {
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        { error: 'Invalid autopsy request', details: err.issues },
        { status: 400 }
      );
    }
    const message = err instanceof Error ? err.message : 'Failed to generate autopsy';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
