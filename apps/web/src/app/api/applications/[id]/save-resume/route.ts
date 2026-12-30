import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { applyAcceptedTailoring, normalizeResume } from '@/lib/schemas';

export async function POST(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { data: app, error: appError } = await supabase
    .from('applications')
    .select('id, user_id, company_name, role_title, locked_resume_snapshot, canonical_profile_id, gap_analysis_json')
    .eq('id', id)
    .eq('user_id', user.id)
    .single();

  if (appError || !app) {
    return NextResponse.json({ error: 'Application not found' }, { status: 404 });
  }

  const [{ data: approvedDiffs }, { data: canonical }] = await Promise.all([
    supabase
      .from('resume_diffs')
      .select('id, section_path, original_text, proposed_text, reasoning')
      .eq('application_id', id)
      .eq('user_id', user.id)
      .eq('approval_status', 'accepted')
      .or('hallucination_flag.is.null,hallucination_flag.eq.false')
      .order('created_at', { ascending: true }),
    !app.locked_resume_snapshot && app.canonical_profile_id
      ? supabase
          .from('canonical_profiles')
          .select('parsed_json')
          .eq('id', app.canonical_profile_id)
          .eq('user_id', user.id)
          .single()
      : Promise.resolve({ data: null }),
  ]);

  const baseProfile = normalizeResume(
    (app.locked_resume_snapshot ?? canonical?.parsed_json ?? {}) as Record<string, unknown>
  );
  const gap = (app.gap_analysis_json ?? {}) as { hidden_skills?: unknown };
  const hiddenSkills = Array.isArray(gap.hidden_skills)
    ? gap.hidden_skills.filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
    : [];
  const { tailored: tailoredDoc } = applyAcceptedTailoring(
    baseProfile,
    (approvedDiffs ?? []).map((d) => ({ ...d, approval_status: 'accepted' })),
    null,
    hiddenSkills
  );

  const label = [app.role_title, app.company_name].filter(Boolean).join(' — ') || 'Tailored';
  const title = `${label} (Tailored)`;

  // Idempotent upsert: if this tailored copy was already saved, update the same row
  const { data: existing } = await supabase
    .from('resumes')
    .select('id, title')
    .eq('user_id', user.id)
    .eq('is_default', false)
    .eq('title', title)
    .maybeSingle();

  if (existing) {
    const { data: updated, error: updateError } = await supabase
      .from('resumes')
      .update({
        content_json: tailoredDoc,
        updated_at: new Date().toISOString(),
      })
      .eq('id', existing.id)
      .eq('user_id', user.id)
      .select('id, title')
      .single();

    if (updateError || !updated) {
      return NextResponse.json(
        { error: updateError?.message || 'Failed to update tailored resume copy' },
        { status: 500 }
      );
    }

    return NextResponse.json({
      resumeId: updated.id,
      title: updated.title,
    });
  }

  const { data: inserted, error: insertError } = await supabase
    .from('resumes')
    .insert({
      user_id: user.id,
      title,
      is_default: false,
      content_json: tailoredDoc,
    })
    .select('id, title')
    .single();

  if (insertError || !inserted) {
    return NextResponse.json(
      { error: insertError?.message || 'Failed to save tailored resume copy' },
      { status: 500 }
    );
  }

  return NextResponse.json({
    resumeId: inserted.id,
    title: inserted.title,
  });
}
