'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { applySuggestions, normalizeResume, type PipelineSuggestion } from '@/lib/schemas';

export type ApplicationStatus =
  | 'saved'
  | 'tailored'
  | 'applied'
  | 'interviewing'
  | 'offer'
  | 'rejected';

export async function transitionApplicationStatus(
  applicationId: string,
  newStatus: ApplicationStatus,
  newPositionOrder: number
) {
  const supabase = await createClient();

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    throw new Error('Unauthorized');
  }

  // 1. Fetch application + linked canonical profile
  const { data: app, error: appError } = await supabase
    .from('applications')
    .select(`
      id,
      status,
      locked_resume_snapshot,
      canonical_profiles (
        parsed_json
      )
    `)
    .eq('id', applicationId)
    .eq('user_id', user.id)
    .single();

  if (appError || !app) {
    throw new Error('Application not found');
  }

  const requiresSnapshotLock =
    (newStatus === 'applied' || newStatus === 'interviewing') &&
    !app.locked_resume_snapshot;

  let lockedSnapshot = app.locked_resume_snapshot;

  // 2. Build and lock snapshot only on first transition into 'applied' or 'interviewing'
  if (requiresSnapshotLock) {
    const { data: acceptedDiffs, error: diffsError } = await supabase
      .from('resume_diffs')
      .select('id, section_path, original_text, proposed_text, reasoning, hallucination_flag')
      .eq('application_id', applicationId)
      .eq('user_id', user.id)
      .eq('approval_status', 'accepted');

    if (diffsError) {
      throw new Error('Failed to load accepted diffs for snapshot');
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const baseProfile = (app.canonical_profiles as any)?.parsed_json;
    if (!baseProfile) {
      throw new Error('Canonical profile JSON missing');
    }

    const normalizedSnapshot = normalizeResume(structuredClone(baseProfile));
    const suggestionInputs: PipelineSuggestion[] = (acceptedDiffs ?? [])
      .filter((d) => !d.hallucination_flag)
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

    lockedSnapshot = applySuggestions(normalizedSnapshot, suggestionInputs).tailored;
  }

  // 3. Persist updated Kanban state and snapshot
  const { error: updateError } = await supabase
    .from('applications')
    .update({
      status: newStatus,
      position_order: newPositionOrder,
      locked_resume_snapshot: lockedSnapshot,
      updated_at: new Date().toISOString(),
    })
    .eq('id', applicationId)
    .eq('user_id', user.id);

  if (updateError) {
    throw new Error(`Failed to update application status: ${updateError.message}`);
  }

  revalidatePath('/dashboard');
  return { ok: true, locked: Boolean(lockedSnapshot) };
}
