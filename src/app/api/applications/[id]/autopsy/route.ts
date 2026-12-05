import { NextResponse } from 'next/server';
import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY ?? process.env.GOOGLE_GENERATIVE_AI_API_KEY ?? '',
});

const RequestSchema = z.object({
  stageReached: z
    .enum([
      'resume_screen',
      'oa_test',
      'technical_round',
      'founder_culture',
      'ghosted',
    ])
    .default('resume_screen'),
  recruiterFeedback: z.string().max(2000).optional(),
  selfReflection: z.string().max(2000).optional(),
});

const AutopsyOutputSchema = z.object({
  primary_failure_driver: z.enum([
    'eligibility_cutoff',
    'true_skill_gap',
    'resume_framing',
    'interview_depth',
    'ghost_or_pipeline_freeze',
  ]),
  root_cause_summary: z.string(),
  evidence_points: z.array(z.string()).min(1).max(4),
  carry_over_weak_areas: z.array(z.string()).min(1).max(4),
  next_arena_drill_focus: z.string(),
});

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id: applicationId } = await params;
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const rawBody = await req.json().catch(() => ({}));
    const body = RequestSchema.parse(rawBody);

    // Fetch application, latest arena evaluation, and existing user carry-over weak areas
    const [{ data: app, error: appErr }, { data: sessions }, { data: profile }] =
      await Promise.all([
        supabase
          .from('applications')
          .select(
            'id, company_name, role_title, baseline_ats_score, tailored_ats_score, parsed_jd_json, gap_analysis_json'
          )
          .eq('id', applicationId)
          .eq('user_id', user.id)
          .single(),
        supabase
          .from('interview_sessions')
          .select('evaluation_json, started_at')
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

    const latestEvaluation = sessions?.[0]?.evaluation_json ?? null;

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
        responseSchema: z.toJSONSchema(AutopsyOutputSchema, { target: 'openapi-3.0' }),
        temperature: 0.2,
      },
    });

    const autopsy = AutopsyOutputSchema.parse(JSON.parse(response.text!));
    const savedAutopsy = {
      ...autopsy,
      stage_reached: body.stageReached,
      recruiter_feedback: body.recruiterFeedback?.trim() || null,
      self_reflection: body.selfReflection?.trim() || null,
      created_at: new Date().toISOString(),
    };

    // Merge new weak areas into user's rolling carry_over_weak_areas list (cap at 8 unique items)
    const existingWeakAreas = Array.isArray(profile?.carry_over_weak_areas)
      ? (profile.carry_over_weak_areas as string[])
      : [];

    const mergedWeakAreas = Array.from(
      new Set([...autopsy.carry_over_weak_areas, ...existingWeakAreas])
    ).slice(0, 8);

    const [appUpdateRes, profileUpdateRes] = await Promise.all([
      supabase
        .from('applications')
        .update({
          outcome: 'rejected',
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
      return NextResponse.json(
        { error: profileUpdateRes.error.message ?? 'Failed to update carry-over weak areas' },
        { status: 500 }
      );
    }

    return NextResponse.json({
      autopsy: savedAutopsy,
      carryOverWeakAreas: mergedWeakAreas,
    });
  } catch (err: unknown) {
    if (err instanceof z.ZodError) {
      return NextResponse.json({ error: 'Invalid autopsy input' }, { status: 400 });
    }
    const message = err instanceof Error ? err.message : 'Failed to run rejection autopsy';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
