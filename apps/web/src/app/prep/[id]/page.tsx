import { notFound, redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { PrepReviewClient, type DiffRow } from '@/components/PrepReviewClient';
import { normalizeResume } from '@/lib/schemas';

export default async function PrepReviewPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect('/login');
  }

  const [{ data: app }, { data: diffs }] = await Promise.all([
    supabase
      .from('applications')
      .select('*')
      .eq('id', id)
      .eq('user_id', user.id)
      .maybeSingle(),
    supabase
      .from('resume_diffs')
      .select('id, section_path, original_text, proposed_text, reasoning, approval_status')
      .eq('application_id', id)
      .eq('user_id', user.id)
      .order('created_at', { ascending: true }),
  ]);

  if (!app) {
    notFound();
  }

  let baseResume: Record<string, unknown> = normalizeResume({});
  if (app.locked_resume_snapshot && typeof app.locked_resume_snapshot === 'object') {
    baseResume = normalizeResume(app.locked_resume_snapshot);
  } else if (app.canonical_profile_id) {
    const { data: profile } = await supabase
      .from('canonical_profiles')
      .select('parsed_json')
      .eq('id', app.canonical_profile_id)
      .eq('user_id', user.id)
      .single();
    if (profile?.parsed_json && typeof profile.parsed_json === 'object') {
      baseResume = normalizeResume(profile.parsed_json);
    }
  }

  const gap = (app.gap_analysis_json ?? {}) as {
    matched_required?: string[];
    matched_skills?: string[];
    true_gaps?: string[];
    missing_skills?: string[];
    framing_gaps?: string[];
    weak_skills?: string[];
    hidden_skills?: string[];
    seeking_line?: string;
  };
  const initialHiddenSkills = Array.isArray(gap.hidden_skills)
    ? gap.hidden_skills.filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
    : [];
  const initialSeekingLine = typeof gap.seeking_line === 'string' ? gap.seeking_line : '';

  const matchedSkills = Array.isArray(gap.matched_required)
    ? gap.matched_required
    : Array.isArray(gap.matched_skills)
      ? gap.matched_skills
      : [];

  const missingSkills = Array.isArray(gap.true_gaps)
    ? gap.true_gaps
    : Array.isArray(gap.missing_skills)
      ? gap.missing_skills
      : [];

  const weakSkills = Array.isArray(gap.framing_gaps)
    ? gap.framing_gaps
    : Array.isArray(gap.weak_skills)
      ? gap.weak_skills
      : [];

  const mappedDiffs: DiffRow[] = (diffs ?? []).map((d) => {
    const isMissingSkill =
      d.original_text === '(New verified bullet)' ||
      Boolean(d.reasoning?.startsWith('Candidate-verified evidence for '));
    const isRemove = (d.proposed_text ?? '') === '' && Boolean(d.original_text);
    const isReorderSkills =
      d.section_path === 'skills' || Boolean(d.reasoning?.includes('reorder_skills'));
    const isReorderItems =
      d.section_path === 'projects' ||
      d.section_path === 'experience' ||
      Boolean(d.reasoning?.includes('reorder_projects')) ||
      Boolean(d.reasoning?.includes('reorder_experience'));
    const diffType = isRemove
      ? 'remove'
      : isMissingSkill
        ? 'missing_skill'
        : isReorderSkills
          ? 'reorder_skills'
          : isReorderItems
            ? 'reorder_items'
            : d.reasoning?.toLowerCase().includes('reorder')
              ? 'reordering'
              : 'rewording';

    return {
      id: d.id,
      section_path: d.section_path ?? 'experience[0].bullets[0]',
      original_text: d.original_text ?? '',
      suggested_text: d.proposed_text ?? '',
      rationale: d.reasoning ?? null,
      diff_type: diffType,
      status:
        d.approval_status === 'accepted' || d.approval_status === 'rejected'
          ? d.approval_status
          : 'pending',
    };
  });

  return (
    <PrepReviewClient
      applicationId={app.id}
      userId={user.id}
      companyName={app.company_name || 'Target Company'}
      roleTitle={app.role_title || 'Target Role'}
      eligible={app.eligibility_status !== 'ineligible'}
      matchedSkills={matchedSkills}
      missingSkills={missingSkills}
      weakSkills={weakSkills}
      initialDiffs={mappedDiffs}
      baseResume={baseResume}
      baseResumeId={app.canonical_profile_id ?? undefined}
      parsedJd={app.parsed_jd_json as Record<string, unknown> | undefined}
      initialHiddenSkills={initialHiddenSkills}
      initialSeekingLine={initialSeekingLine}
      initialStatus={app.status || 'saved'}
      initialHasAutopsy={Boolean(app.rejection_autopsy_json)}
    />
  );
}
