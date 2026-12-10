import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { generateTruthfulDiffs } from '@/lib/tailoring/generateDiffs';

const RetrySchema = z.object({
  applicationId: z.string().uuid(),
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

    const { applicationId } = RetrySchema.parse(await req.json());

    // 1. Load application + linked canonical profile under RLS
    const { data: app, error: appErr } = await supabase
      .from('applications')
      .select(
        'id, canonical_profile_id, parsed_jd_json, baseline_ats_score, gap_analysis_json'
      )
      .eq('id', applicationId)
      .eq('user_id', user.id)
      .single();

    if (appErr || !app || !app.canonical_profile_id) {
      return NextResponse.json({ error: 'Application not found' }, { status: 404 });
    }

    const { data: profile, error: profErr } = await supabase
      .from('canonical_profiles')
      .select('id, parsed_json')
      .eq('id', app.canonical_profile_id)
      .eq('user_id', user.id)
      .single();

    if (profErr || !profile) {
      return NextResponse.json({ error: 'Canonical profile missing' }, { status: 404 });
    }

    // 2. Find latest pipeline_run for this application
    const { data: latestRun } = await supabase
      .from('pipeline_runs')
      .select('id')
      .eq('user_id', user.id)
      .eq('context->>application_id', applicationId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    const runId = latestRun?.id ?? null;
    if (runId) {
      const { data: claimedRun, error: claimErr } = await supabase
        .from('pipeline_runs')
        .update({
          status: 'running',
          current_step: 'generate_diffs',
          updated_at: new Date().toISOString(),
        })
        .eq('id', runId)
        .eq('user_id', user.id)
        .neq('status', 'running')
        .select('id')
        .maybeSingle();

      if (claimErr || !claimedRun) {
        return NextResponse.json(
          { error: 'A pipeline retry is already in progress for this application.' },
          { status: 409 }
        );
      }

      await supabase.from('pipeline_steps').insert({
        run_id: runId,
        step_name: 'generate_diffs',
        step_order: 3,
        status: 'running',
        output: { retried: true },
      });
    }

    // 3. Re-run truthful bullet diffing cleanly (replace unapproved pending diffs first)
    try {
      const gapAnalysis = (app.gap_analysis_json ?? {}) as { framing_gaps?: string[] };
      const framingGaps = Array.isArray(gapAnalysis.framing_gaps)
        ? gapAnalysis.framing_gaps
        : [];

      const tailoring = await generateTruthfulDiffs(
        profile.parsed_json as Record<string, unknown>,
        (app.parsed_jd_json as Record<string, unknown>) ?? {},
        framingGaps
      );

      await supabase
        .from('resume_diffs')
        .delete()
        .eq('application_id', applicationId)
        .eq('user_id', user.id)
        .eq('approval_status', 'pending');

      if (tailoring.diffs.length > 0) {
        await supabase.from('resume_diffs').insert(
          tailoring.diffs.map((d) => ({
            application_id: applicationId,
            user_id: user.id,
            section_path: d.section_path,
            original_text: d.original_text,
            proposed_text: d.proposed_text,
            reasoning: d.reasoning,
            hallucination_flag: d.hallucination_flag,
            approval_status: 'pending',
          }))
        );
      }

      await supabase
        .from('applications')
        .update({
          tailored_ats_score: tailoring.projected_ats_score,
          updated_at: new Date().toISOString(),
        })
        .eq('id', applicationId)
        .eq('user_id', user.id);

      if (runId) {
        await supabase.from('pipeline_steps').insert({
          run_id: runId,
          step_name: 'generate_diffs',
          step_order: 3,
          status: 'completed',
          output: {
            retried: true,
            diffs_generated: tailoring.diffs.length,
            projected_ats_score: tailoring.projected_ats_score,
          },
          completed_at: new Date().toISOString(),
        });

        await supabase
          .from('pipeline_runs')
          .update({
            status: 'completed',
            current_step: 'seed_prep_context',
            updated_at: new Date().toISOString(),
          })
          .eq('id', runId)
          .eq('user_id', user.id);
      }

      return NextResponse.json({
        status: 'completed',
        diffsCount: tailoring.diffs.length,
        projectedAtsScore: tailoring.projected_ats_score,
      });
    } catch (retryErr: unknown) {
      const retryMsg = retryErr instanceof Error ? retryErr.message : 'Retry failed';
      if (runId) {
        try {
          await supabase.from('pipeline_steps').insert({
            run_id: runId,
            step_name: 'generate_diffs',
            step_order: 3,
            status: 'failed',
            output: { retried: true },
            error: retryMsg,
            completed_at: new Date().toISOString(),
          });
        } catch (stepErr) {
          console.error(`Failed to record retry step failure for run ${runId}:`, stepErr);
        }

        try {
          await supabase
            .from('pipeline_runs')
            .update({
              status: 'failed',
              current_step: 'generate_diffs',
              updated_at: new Date().toISOString(),
            })
            .eq('id', runId)
            .eq('user_id', user.id);
        } catch (runErr) {
          console.error(`Failed to mark retried run ${runId} as failed:`, runErr);
        }
      }
      throw retryErr;
    }
  } catch (err: unknown) {
    if (err instanceof z.ZodError) {
      return NextResponse.json({ error: 'Invalid applicationId' }, { status: 400 });
    }
    const message = err instanceof Error ? err.message : 'Retry failed';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
