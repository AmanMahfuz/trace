import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { checkRateLimit } from '@/lib/rate-limit';
import { normalizeAndValidateCandidateProfile } from '@/lib/intelligence/candidate';
import { evaluateCandidateJobMatch } from '@/lib/intelligence/matching';
import {
  applySuggestions,
  computeApplicationCoverage,
  normalizeResume,
  planApplicationTailoring,
  type PipelineSuggestion,
} from '@/lib/schemas';

export const maxDuration = 60;

export async function POST(
  _req: Request,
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

    const allowed = await checkRateLimit(user.id, 'reanalyze', 20);
    if (!allowed) {
      return NextResponse.json(
        { error: 'Hourly rate limit exceeded (20/hour). Please wait before re-analyzing.' },
        { status: 429 }
      );
    }

    const [{ data: app, error: appErr }, { data: existingDiffs }] = await Promise.all([
      supabase
        .from('applications')
        .select('id, locked_resume_snapshot, parsed_jd_json, gap_analysis_json')
        .eq('id', applicationId)
        .eq('user_id', user.id)
        .maybeSingle(),
      supabase
        .from('resume_diffs')
        .select('id, section_path, original_text, proposed_text, reasoning, approval_status')
        .eq('application_id', applicationId)
        .eq('user_id', user.id),
    ]);

    if (appErr || !app) {
      return NextResponse.json({ error: 'Application not found' }, { status: 404 });
    }

    const baseSnapshot = normalizeResume(app.locked_resume_snapshot ?? {});
    const acceptedSuggestions: PipelineSuggestion[] = (existingDiffs ?? [])
      .filter((d) => d.approval_status === 'accepted')
      .map((d) => ({
        id: d.id,
        type:
          d.original_text === '(New verified bullet)' ||
          d.reasoning?.startsWith('Candidate-verified evidence for ')
            ? 'missing_skill'
            : 'rewording',
        target: d.section_path ?? 'experience[0].bullets[0]',
        beforeText: d.original_text ?? '',
        afterText: d.proposed_text ?? '',
        reason: d.reasoning ?? undefined,
        status: 'accepted',
      }));

    const tailoredResume = applySuggestions(baseSnapshot, acceptedSuggestions).tailored;
    const candidateProfile = normalizeAndValidateCandidateProfile(tailoredResume);
    const parsedJd = (app.parsed_jd_json ?? {}) as Record<string, unknown>;

    const updatedMatch = evaluateCandidateJobMatch({
      profile: candidateProfile,
      jobSpec: parsedJd as Parameters<typeof evaluateCandidateJobMatch>[0]['jobSpec'],
      userBaseline: null,
    });

    const planned = planApplicationTailoring(
      tailoredResume,
      parsedJd,
      updatedMatch as unknown as Record<string, unknown>
    );

    const existingSignatures = new Set(
      (existingDiffs ?? []).map((d) => `${d.section_path}::${d.proposed_text}`)
    );

    const newRows = planned.dbDiffs
      .filter(
        (d) =>
          !d.hallucination_flag &&
          !existingSignatures.has(`${d.section_path}::${d.proposed_text}`)
      )
      .map((d) => ({
        application_id: applicationId,
        user_id: user.id,
        section_path: d.section_path,
        original_text: d.original_text,
        proposed_text: d.proposed_text,
        reasoning: d.reasoning,
        approval_status: 'pending' as const,
        hallucination_flag: false,
      }));

    let insertedDiffs: Array<{
      id: string;
      section_path: string;
      original_text: string;
      proposed_text: string;
      reasoning: string | null;
      approval_status: string;
    }> = [];

    if (newRows.length > 0) {
      const { data: inserted } = await supabase
        .from('resume_diffs')
        .insert(newRows)
        .select('id, section_path, original_text, proposed_text, reasoning, approval_status');
      insertedDiffs = inserted ?? [];
    }

    const cov = computeApplicationCoverage({
      snapshot: baseSnapshot,
      gapAnalysis: updatedMatch as unknown as Record<string, unknown>,
      parsedJd,
      suggestions: [...(existingDiffs ?? []), ...insertedDiffs],
    });

    await supabase
      .from('applications')
      .update({
        gap_analysis_json: updatedMatch,
        tailored_ats_score: cov.currentCoverage ?? tailoredResume ? cov.currentCoverage : null,
      })
      .eq('id', applicationId)
      .eq('user_id', user.id);

    return NextResponse.json({
      newDiffs: insertedDiffs.map((d) => ({
        id: d.id,
        section_path: d.section_path,
        original_text: d.original_text,
        suggested_text: d.proposed_text,
        rationale: d.reasoning,
        diff_type: 'rewording',
        status: 'pending' as const,
      })),
      newDiffsCount: insertedDiffs.length,
    });
  } catch (err) {
    console.error('[reanalyze] error:', err);
    return NextResponse.json(
      { error: 'Could not re-analyze requirements right now.' },
      { status: 500 }
    );
  }
}
