import { NextResponse } from 'next/server';

export const maxDuration = 60;
import { createClient } from '@/lib/supabase/server';
import { fitResumeToPages } from '@trace/pdf';
import { applyAcceptedTailoring, normalizeResume } from '@/lib/schemas';

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ applicationId: string }> }
) {
  const { applicationId } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { data: app, error } = await supabase
    .from('applications')
    .select('id, role_title, tailored, locked_resume_snapshot, canonical_profile_id, gap_analysis_json')
    .eq('id', applicationId)
    .eq('user_id', user.id)
    .single();

  if (error || !app) {
    return NextResponse.json({ error: 'Application not found' }, { status: 404 });
  }

  const [{ data: acceptedDiffs }, { data: canonical }] = await Promise.all([
    supabase
      .from('resume_diffs')
      .select('id, section_path, original_text, proposed_text, reasoning')
      .eq('application_id', applicationId)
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

  const gap = (app.gap_analysis_json ?? {}) as {
    matched_required?: string[];
    matched_preferred?: string[];
    matched_skills?: string[];
    hidden_skills?: string[];
    seeking_line?: string;
  };
  const seekingLine = typeof gap.seeking_line === 'string' ? gap.seeking_line.trim() : '';
  const hiddenSkills = Array.isArray(gap.hidden_skills)
    ? gap.hidden_skills.filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
    : [];
  const matchedKeywords = Array.from(
    new Set([
      ...(gap.matched_required ?? []),
      ...(gap.matched_preferred ?? []),
      ...(gap.matched_skills ?? []),
    ])
  );

  const baseProfile = normalizeResume(
    (app.locked_resume_snapshot ?? canonical?.parsed_json ?? app.tailored ?? {}) as Record<
      string,
      unknown
    >
  );
  const { tailored: finalData } = applyAcceptedTailoring(
    baseProfile,
    (acceptedDiffs ?? []).map((d) => ({ ...d, approval_status: 'accepted' })),
    null,
    hiddenSkills
  );
  const { pdfBytes } = await fitResumeToPages(finalData, 1, {
    emphasizeKeywords: true,
    highlightKeywords: matchedKeywords,
    seekingLine,
  });

  const safeName = (finalData.basics.name || 'Candidate').replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '');
  const safeRole = (app.role_title || finalData.basics.title || 'Tailored_Resume').replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '');

  return new NextResponse(new Uint8Array(pdfBytes), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${safeName}_${safeRole}.pdf"`,
    },
  });
}
