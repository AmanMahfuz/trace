'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { planApplicationTailoring } from '@/lib/schemas';

export async function runTruthfulTailoring(applicationId: string) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) throw new Error('Unauthorized');

  const { data: app, error } = await supabase
    .from('applications')
    .select('id, baseline_ats_score, parsed_jd_json, gap_analysis_json, canonical_profiles(parsed_json)')
    .eq('id', applicationId)
    .eq('user_id', user.id)
    .single();

  if (error || !app) throw new Error('Application not found');

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const canonicalProfile = (app.canonical_profiles as any)?.parsed_json;
  const planned = planApplicationTailoring(
    canonicalProfile,
    app.parsed_jd_json as Record<string, unknown>,
    (app.gap_analysis_json as Record<string, unknown>) ?? null
  );

  if (planned.dbDiffs.length > 0) {
    const rows = planned.dbDiffs.map((d) => ({
      application_id: applicationId,
      user_id: user.id,
      section_path: d.section_path,
      original_text: d.original_text,
      proposed_text: d.proposed_text,
      reasoning: d.reasoning,
      hallucination_flag: d.hallucination_flag,
      approval_status: 'pending',
    }));

    const { error: insertErr } = await supabase.from('resume_diffs').insert(rows);
    if (insertErr) throw new Error(insertErr.message);
  }

  // Store projected max score for live delta calculation in UI
  await supabase
    .from('applications')
    .update({
      status: 'tailored',
      tailored_ats_score: app.baseline_ats_score ?? planned.score,
      gap_analysis_json: {
        ...(app.gap_analysis_json as Record<string, unknown>),
        projected_max_score: planned.score,
      },
    })
    .eq('id', applicationId)
    .eq('user_id', user.id);

  revalidatePath(`/prep/${applicationId}`);
}
