import { notFound, redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import {
  buildInterviewTruthAgenda,
  fetchApplicationDiffsSafe,
} from '@/lib/intelligence/interview-truth';
import { ArenaSetupClient } from '@/components/ArenaSetupClient';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function InterviewSetupPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  if (!UUID_RE.test(id)) {
    notFound();
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect('/login');
  }

  const [{ data: app, error }, diffs] = await Promise.all([
    supabase
      .from('applications')
      .select(
        'id, company_name, role_title, locked_resume_snapshot, parsed_jd_json, gap_analysis_json'
      )
      .eq('id', id)
      .eq('user_id', user.id)
      .single(),
    fetchApplicationDiffsSafe(supabase, id, user.id),
  ]);

  if (error || !app) {
    notFound();
  }

  const agenda = buildInterviewTruthAgenda({
    lockedResumeSnapshot: app.locked_resume_snapshot ?? {},
    acceptedDiffs: diffs,
    parsedJd: (app.parsed_jd_json as Record<string, unknown> | null) ?? null,
    gapAnalysis: (app.gap_analysis_json as Record<string, unknown> | null) ?? null,
    roleTitle: app.role_title || 'Target Role',
    companyName: app.company_name || 'Company',
  });

  const truthProbeCount =
    agenda.truthContext.verifiedGapClaims.length +
    agenda.truthContext.metricsToDefend.length +
    (agenda.truthContext.listedOnlySkills.length > 0 ? 1 : 0) +
    agenda.truthContext.credibilityWarnings.length;

  return (
    <ArenaSetupClient
      applicationId={app.id}
      companyName={app.company_name || 'Company'}
      roleTitle={app.role_title || 'Target Role'}
      topProjectName={agenda.topProjectName}
      agendaItems={agenda.agendaItems}
      truthProbeCount={truthProbeCount}
    />
  );
}
