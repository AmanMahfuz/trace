import { notFound, redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import {
  buildInterviewTruthAgenda,
  fetchApplicationDiffsSafe,
} from '@/lib/intelligence/interview-truth';
import { ReportViewClient, type ReportTruthCheckItem } from '@/components/ReportViewClient';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function ReportPage({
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

  const { data: app, error } = await supabase
    .from('applications')
    .select(
      'id, company_name, role_title, locked_resume_snapshot, parsed_jd_json, gap_analysis_json, canonical_profile_id'
    )
    .eq('id', id)
    .eq('user_id', user.id)
    .single();

  if (error || !app) {
    notFound();
  }

  const [{ data: sessions }, diffs] = await Promise.all([
    supabase
      .from('interview_sessions')
      .select('id, persona, transcript_json, evaluation_json, started_at')
      .eq('application_id', app.id)
      .eq('user_id', user.id)
      .order('started_at', { ascending: false })
      .limit(10),
    fetchApplicationDiffsSafe(supabase, app.id, user.id),
  ]);

  const latestSession =
    (sessions ?? []).find((s) => s.evaluation_json !== null) ??
    (sessions ?? []).find(
      (s) => Array.isArray(s.transcript_json) && s.transcript_json.length > 0
    ) ??
    (sessions ?? [])[0] ??
    null;

  const agenda = buildInterviewTruthAgenda({
    lockedResumeSnapshot: app.locked_resume_snapshot ?? {},
    acceptedDiffs: diffs,
    parsedJd: (app.parsed_jd_json as Record<string, unknown> | null) ?? null,
    gapAnalysis: (app.gap_analysis_json as Record<string, unknown> | null) ?? null,
    roleTitle: app.role_title || 'Target Role',
    companyName: app.company_name || 'Company',
  });

  const truthChecks: ReportTruthCheckItem[] = [
    ...agenda.truthContext.verifiedGapClaims.map((v) => ({
      kind: 'Verified gap claim',
      label: `${v.skill} (${v.where})`,
      detail: v.bulletText,
    })),
    ...agenda.truthContext.metricsToDefend.map((m) => ({
      kind: 'Metric to defend',
      label: m.where,
      detail: m.quote,
    })),
    ...(agenda.truthContext.listedOnlySkills.length > 0
      ? [
          {
            kind: 'Listed-only skills',
            label: 'Skills list',
            detail: agenda.truthContext.listedOnlySkills.join(', '),
          },
        ]
      : []),
  ];

  const transcript = Array.isArray(latestSession?.transcript_json)
    ? (latestSession.transcript_json as Array<{ role?: string; text?: string }>).filter(
        (t): t is { role: 'user' | 'interviewer'; text: string } =>
          (t.role === 'user' || t.role === 'interviewer') && typeof t.text === 'string'
      )
    : [];

  const evaluation =
    latestSession?.evaluation_json && typeof latestSession.evaluation_json === 'object'
      ? (latestSession.evaluation_json as {
          overall_score?: number;
          claim_defense_score?: number;
          gap_handling_score?: number;
          verified_strengths?: string[];
          exposed_weaknesses?: string[];
          actionable_drills?: Array<{
            question_asked: string;
            critique: string;
            stronger_framing: string;
          }>;
          recommendation?: string;
          strengths?: string[];
          gaps?: string[];
          summary?: string;
        })
      : null;

  const personaLabel =
    latestSession?.persona === 'founder'
      ? 'STARTUP FOUNDER'
      : latestSession?.persona === 'recruiter'
        ? 'FRIENDLY HR SCREEN'
        : 'STRICT SENIOR ENGINEER';

  return (
    <ReportViewClient
      applicationId={app.id}
      sessionId={latestSession?.id ?? null}
      baseResumeId={app.canonical_profile_id ?? null}
      companyName={app.company_name || 'Company'}
      roleTitle={app.role_title || 'Target Role'}
      personaLabel={personaLabel}
      missingSkills={agenda.unresolvedGaps}
      matchedSkills={agenda.matchedSkills}
      truthChecks={truthChecks}
      transcript={transcript}
      evaluation={evaluation}
    />
  );
}
