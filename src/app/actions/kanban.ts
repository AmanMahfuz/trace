'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';

export type ApplicationStatus =
  | 'saved'
  | 'tailored'
  | 'applied'
  | 'interviewing'
  | 'offer'
  | 'rejected';

/**
 * Safely mutates a cloned JSON object at a bracket/dot path like "experience[0].bullets[1]"
 */
function applyDiffAtPath(target: Record<string, unknown>, path: string, newValue: string): void {
  const tokens = path
    .replace(/\[(\d+)\]/g, '.$1')
    .split('.')
    .filter(Boolean);

  if (tokens.length === 0) return;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let current: any = target;
  for (let i = 0; i < tokens.length - 1; i++) {
    const key = /^\d+$/.test(tokens[i]) ? Number(tokens[i]) : tokens[i];
    if (current[key] === undefined || current[key] === null) {
      return; // Guard against stale paths if canonical profile structure changed
    }
    current = current[key];
  }

  const finalKey = /^\d+$/.test(tokens[tokens.length - 1])
    ? Number(tokens[tokens.length - 1])
    : tokens[tokens.length - 1];

  if (typeof current[finalKey] === 'string') {
    current[finalKey] = newValue;
  }
}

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
      .select('section_path, proposed_text')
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

    // Deep clone so canonical source-of-truth is never mutated
    const snapshot = structuredClone(baseProfile) as Record<string, unknown>;

    for (const diff of acceptedDiffs ?? []) {
      applyDiffAtPath(snapshot, diff.section_path, diff.proposed_text);
    }

    lockedSnapshot = snapshot;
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
