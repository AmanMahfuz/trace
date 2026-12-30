import { NextResponse } from 'next/server';

export const maxDuration = 60;
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { checkRateLimit } from '@/lib/rate-limit';
import { AIUnavailableError } from '@/lib/ai/provider';
import { normalizeAndValidateCandidateProfile } from '@/lib/intelligence/candidate';
import { evaluateCandidateJobMatch } from '@/lib/intelligence/matching';
import {
  generatePreparationPlan,
  recordDrillPractice,
} from '@/lib/intelligence/preparation';
import {
  InterviewEvaluationSchema,
  JobSpecSchema,
  MatchAnalysisSchema,
  PreparationPlanSchema,
} from '@/lib/schemas/ingest';

const UuidSchema = z.string().uuid();

const PatchPrepSchema = z
  .object({
    drillId: z.string().min(1).max(120),
    practice_status: z.enum(['practiced', 'submitted']),
    user_attempt_note: z.string().max(4000).nullable().optional(),
    artifact_url: z.string().url().max(500).nullable().optional(),
  })
  .strict();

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

    const { data: app, error } = await supabase
      .from('applications')
      .select('id, prep_plan_json')
      .eq('id', applicationId)
      .eq('user_id', user.id)
      .single();

    if (error || !app) {
      return NextResponse.json({ error: 'Application not found' }, { status: 404 });
    }

    if (app.prep_plan_json === null || app.prep_plan_json === undefined) {
      return NextResponse.json({ prepPlan: null });
    }

    const parsed = PreparationPlanSchema.safeParse(app.prep_plan_json);
    return NextResponse.json({
      prepPlan: parsed.success ? parsed.data : null,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to fetch preparation plan';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(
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

    const [{ data: app, error: appErr }, { data: latestSession }] = await Promise.all([
      supabase
        .from('applications')
        .select(
          'id, locked_resume_snapshot, parsed_jd_json, gap_analysis_json, prep_plan_json, canonical_profiles(parsed_json)'
        )
        .eq('id', applicationId)
        .eq('user_id', user.id)
        .single(),
      supabase
        .from('interview_sessions')
        .select('evaluation_json')
        .eq('application_id', applicationId)
        .eq('user_id', user.id)
        .not('evaluation_json', 'is', null)
        .order('started_at', { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);

    if (appErr || !app) {
      return NextResponse.json({ error: 'Application not found' }, { status: 404 });
    }

    const joinedProfile = Array.isArray(app.canonical_profiles)
      ? app.canonical_profiles[0]
      : app.canonical_profiles;
    const rawProfile = app.locked_resume_snapshot ?? joinedProfile?.parsed_json;

    if (!rawProfile) {
      return NextResponse.json(
        { error: 'Canonical candidate profile is missing for this application.' },
        { status: 400 }
      );
    }

    const parsedJdResult = JobSpecSchema.safeParse(app.parsed_jd_json);
    if (!parsedJdResult.success) {
      return NextResponse.json(
        { error: 'Parsed job specification is missing or invalid.' },
        { status: 400 }
      );
    }

    const profile = normalizeAndValidateCandidateProfile(rawProfile);
    const jobSpec = parsedJdResult.data;

    const matchResult = MatchAnalysisSchema.safeParse(app.gap_analysis_json);
    const matchAnalysis = matchResult.success
      ? matchResult.data
      : evaluateCandidateJobMatch({ profile, jobSpec });

    const prevPlanResult = PreparationPlanSchema.safeParse(app.prep_plan_json);
    const previousPlan = prevPlanResult.success ? prevPlanResult.data : null;

    const evalResult = InterviewEvaluationSchema.safeParse(latestSession?.evaluation_json);
    const latestEvaluation = evalResult.success ? evalResult.data : null;

    const allowed = await checkRateLimit(user.id, 'prep_plan', 15);
    if (!allowed) {
      return NextResponse.json(
        { error: 'Hourly prep-plan limit exceeded (15/hour). Please try again later.' },
        { status: 429 }
      );
    }

    const prepPlan = await generatePreparationPlan({
      applicationId,
      profile,
      jobSpec,
      matchAnalysis,
      previousPlan,
      latestEvaluation,
      userId: user.id,
    });

    const { error: updateErr } = await supabase
      .from('applications')
      .update({
        prep_plan_json: prepPlan,
        updated_at: new Date().toISOString(),
      })
      .eq('id', applicationId)
      .eq('user_id', user.id);

    if (updateErr) {
      return NextResponse.json(
        { error: updateErr.message ?? 'Failed to persist preparation plan' },
        { status: 500 }
      );
    }

    return NextResponse.json({ prepPlan });
  } catch (err: unknown) {
    if (err instanceof AIUnavailableError) {
      return NextResponse.json({ error: err.message }, { status: 503 });
    }
    const message = err instanceof Error ? err.message : 'Failed to generate preparation plan';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PATCH(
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

    const rawBody = await req.json().catch(() => null);
    if (!rawBody) {
      return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
    }

    const body = PatchPrepSchema.parse(rawBody);

    const { data: app, error: appErr } = await supabase
      .from('applications')
      .select('id, prep_plan_json')
      .eq('id', applicationId)
      .eq('user_id', user.id)
      .single();

    if (appErr || !app) {
      return NextResponse.json({ error: 'Application not found' }, { status: 404 });
    }

    const parsedPlan = PreparationPlanSchema.safeParse(app.prep_plan_json);
    if (!parsedPlan.success) {
      return NextResponse.json(
        { error: 'No preparation plan exists for this application yet.' },
        { status: 400 }
      );
    }

    const targetExists = parsedPlan.data.drills.some((d) => d.id === body.drillId);
    if (!targetExists) {
      return NextResponse.json({ error: 'Preparation drill not found' }, { status: 404 });
    }

    const updatedPlan = recordDrillPractice(parsedPlan.data, body.drillId, {
      practice_status: body.practice_status,
      user_attempt_note: body.user_attempt_note,
      artifact_url: body.artifact_url,
    });

    const { error: updateErr } = await supabase
      .from('applications')
      .update({
        prep_plan_json: updatedPlan,
        updated_at: new Date().toISOString(),
      })
      .eq('id', applicationId)
      .eq('user_id', user.id);

    if (updateErr) {
      return NextResponse.json(
        { error: updateErr.message ?? 'Failed to update preparation drill' },
        { status: 500 }
      );
    }

    return NextResponse.json({ prepPlan: updatedPlan });
  } catch (err: unknown) {
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        { error: 'Invalid practice update payload', details: err.issues },
        { status: 400 }
      );
    }
    const message = err instanceof Error ? err.message : 'Failed to update preparation plan';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
