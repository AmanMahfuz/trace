import { createClient } from '@/lib/supabase/server';
import { generateTruthfulDiffs } from '@/lib/tailoring/generateDiffs';
import { normalizeAndValidateCandidateProfile } from '@/lib/intelligence/candidate';
import { evaluateCandidateJobMatch } from '@/lib/intelligence/matching';
import { generatePreparationPlan } from '@/lib/intelligence/preparation';
import {
  JobSpecSchema,
  PreparationPlanSchema,
  type MatchAnalysis,
} from '@/lib/schemas/ingest';

export type PipelineStepKey =
  | 'parse_jd'
  | 'match_and_eligibility'
  | 'generate_diffs'
  | 'seed_prep_context';

const STEP_ORDER: Record<PipelineStepKey, number> = {
  parse_jd: 1,
  match_and_eligibility: 2,
  generate_diffs: 3,
  seed_prep_context: 4,
};

async function recordStep(
  supabase: Awaited<ReturnType<typeof createClient>>,
  runId: string,
  stepName: PipelineStepKey,
  status: 'running' | 'completed' | 'failed',
  output: Record<string, unknown> = {},
  errorMsg?: string
) {
  await supabase.from('pipeline_steps').insert({
    run_id: runId,
    step_name: stepName,
    step_order: STEP_ORDER[stepName],
    status,
    output,
    error: errorMsg ?? null,
    completed_at:
      status === 'completed' || status === 'failed' ? new Date().toISOString() : null,
  });
}

export async function executeJobAgentPipeline(params: {
  userId: string;
  applicationId: string;
  canonicalProfile: { id: string; parsed_json: Record<string, unknown> };
  parsedJd: Record<string, unknown>;
  baselineAtsScore: number;
  framingGaps: string[];
  trueGaps: string[];
  matchAnalysis?: MatchAnalysis;
}) {
  const supabase = await createClient();

  // 1. Initialize observable pipeline run (best-effort if pipeline_runs table exists)
  const { data: run, error: runErr } = await supabase
    .from('pipeline_runs')
    .insert({
      user_id: params.userId,
      status: 'running',
      current_step: 'parse_jd',
      context: { application_id: params.applicationId },
    })
    .select('id')
    .single();

  const runId = runErr || !run ? null : run.id;

  let activeStep: PipelineStepKey = 'parse_jd';

  try {
    if (runId) {
      activeStep = 'parse_jd';
      await recordStep(supabase, runId, 'parse_jd', 'completed', {
        company: params.parsedJd.company_name,
        role: params.parsedJd.role_title,
      });

      activeStep = 'match_and_eligibility';
      await recordStep(supabase, runId, 'match_and_eligibility', 'completed', {
        canonical_profile_id: params.canonicalProfile.id,
        baseline_ats_score: params.baselineAtsScore,
        true_gaps_count: params.trueGaps.length,
      });
    }

    // 2. Conditional truthful bullet diffing
    activeStep = 'generate_diffs';
    let autoTailored = false;
    if (params.baselineAtsScore < 80 && params.framingGaps.length > 0) {
      const tailoring = await generateTruthfulDiffs(
        params.canonicalProfile.parsed_json,
        params.parsedJd,
        params.framingGaps
      );

      if (tailoring.diffs.length > 0) {
        await supabase.from('resume_diffs').insert(
          tailoring.diffs.map((d) => ({
            application_id: params.applicationId,
            user_id: params.userId,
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
        .update({ tailored_ats_score: tailoring.projected_ats_score })
        .eq('id', params.applicationId)
        .eq('user_id', params.userId);

      autoTailored = true;

      if (runId) {
        await recordStep(supabase, runId, 'generate_diffs', 'completed', {
          diffs_generated: tailoring.diffs.length,
          projected_ats_score: tailoring.projected_ats_score,
        });
      }
    } else if (runId) {
      await recordStep(supabase, runId, 'generate_diffs', 'completed', {
        skipped: true,
        reason:
          params.baselineAtsScore >= 80
            ? 'Baseline ATS >= 80; direct PDF export ready'
            : 'No framing gaps detected',
      });
    }

    // 3. Best-effort preparation plan generation (never blocks ingestion on AI failure)
    activeStep = 'seed_prep_context';
    let prepSeeded = false;
    try {
      const { data: existingApp } = await supabase
        .from('applications')
        .select('prep_plan_json')
        .eq('id', params.applicationId)
        .eq('user_id', params.userId)
        .maybeSingle();

      const existingParsed = PreparationPlanSchema.safeParse(existingApp?.prep_plan_json);
      const previousPlan = existingParsed.success ? existingParsed.data : null;

      // Do not overwrite an existing non-empty plan during ingestion/retry
      if (previousPlan && previousPlan.drills.length > 0) {
        prepSeeded = true;
        if (runId) {
          await recordStep(supabase, runId, 'seed_prep_context', 'completed', {
            application_id: params.applicationId,
            preserved_existing: true,
            drills_count: previousPlan.drills.length,
          });
        }
      } else {
        const profile = normalizeAndValidateCandidateProfile(
          params.canonicalProfile.parsed_json
        );
        const jobSpec = JobSpecSchema.parse(params.parsedJd);
        const matchAnalysis =
          params.matchAnalysis ?? evaluateCandidateJobMatch({ profile, jobSpec });

        const prepPlan = await generatePreparationPlan({
          applicationId: params.applicationId,
          profile,
          jobSpec,
          matchAnalysis,
          previousPlan,
          userId: params.userId,
        });

        await supabase
          .from('applications')
          .update({ prep_plan_json: prepPlan })
          .eq('id', params.applicationId)
          .eq('user_id', params.userId);

        prepSeeded = true;

        if (runId) {
          await recordStep(supabase, runId, 'seed_prep_context', 'completed', {
            application_id: params.applicationId,
            drills_generated: prepPlan.drills.length,
            status_note: prepPlan.status_note,
          });
        }
      }
    } catch (prepErr: unknown) {
      const prepMessage =
        prepErr instanceof Error ? prepErr.message : 'Preparation plan generation failed';
      console.warn('Best-effort prep seeding failed:', prepMessage);
      if (runId) {
        await recordStep(
          supabase,
          runId,
          'seed_prep_context',
          'failed',
          { application_id: params.applicationId },
          prepMessage
        );
      }
    }

    if (runId) {
      const { error: completeErr } = await supabase
        .from('pipeline_runs')
        .update({
          status: 'completed',
          current_step: 'seed_prep_context',
          updated_at: new Date().toISOString(),
        })
        .eq('id', runId)
        .eq('user_id', params.userId);

      if (completeErr) {
        throw new Error(`Failed to mark pipeline run completed: ${completeErr.message}`);
      }
    }

    return {
      pipelineRunId: runId,
      autoTailored,
      prepSeeded,
      status: 'completed' as const,
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Pipeline execution error';
    if (runId) {
      try {
        await recordStep(supabase, runId, activeStep, 'failed', {}, message);
      } catch (stepPersistErr: unknown) {
        console.error(
          `Failed to persist failed pipeline step (${activeStep}) for run ${runId}:`,
          stepPersistErr
        );
      }

      try {
        const { error: failUpdateErr } = await supabase
          .from('pipeline_runs')
          .update({
            status: 'failed',
            current_step: activeStep,
            updated_at: new Date().toISOString(),
          })
          .eq('id', runId)
          .eq('user_id', params.userId);

        if (failUpdateErr) {
          console.error(
            `Failed to mark pipeline run ${runId} as failed:`,
            failUpdateErr.message
          );
        }
      } catch (runPersistErr: unknown) {
        console.error(
          `Exception marking pipeline run ${runId} as failed:`,
          runPersistErr
        );
      }
    }
    throw err;
  }
}
