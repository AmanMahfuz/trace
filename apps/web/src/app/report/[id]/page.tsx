import { notFound, redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import {
  buildInterviewTruthAgenda,
  fetchApplicationDiffsSafe,
} from '@/lib/intelligence/interview-truth';
import { normalizeResume } from '@/lib/schemas';
import {
  ReportViewClient,
  type ReportResumeTarget,
  type ReportTruthCheckItem,
} from '@/components/ReportViewClient';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function formatShortDateTime(iso?: string | null): string | null {
  if (!iso) return null;
  try {
    return new Intl.DateTimeFormat('en-GB', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return null;
  }
}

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
      'id, company_name, role_title, locked_resume_snapshot, parsed_jd_json, gap_analysis_json, canonical_profile_id, updated_at'
    )
    .eq('id', id)
    .eq('user_id', user.id)
    .single();

  if (error || !app) {
    notFound();
  }

  const [{ data: sessions }, diffs, { data: resumes }] = await Promise.all([
    supabase
      .from('interview_sessions')
      .select('id, persona, transcript_json, evaluation_json, started_at, ended_at')
      .eq('application_id', app.id)
      .eq('user_id', user.id)
      .order('started_at', { ascending: false })
      .limit(10),
    fetchApplicationDiffsSafe(supabase, app.id, user.id),
    supabase
      .from('resumes')
      .select('id, title, is_default, content_json, updated_at')
      .eq('user_id', user.id)
      .order('updated_at', { ascending: false })
      .limit(15),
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

  const savedResumes = resumes ?? [];
  const gapObj = (app.gap_analysis_json ?? {}) as { source_resume_id?: string };
  const targetResume =
    (gapObj.source_resume_id
      ? savedResumes.find((r) => r.id === gapObj.source_resume_id)
      : undefined) ??
    (app.canonical_profile_id
      ? savedResumes.find((r) => r.id === app.canonical_profile_id)
      : undefined) ??
    savedResumes.find((r) => r.is_default) ??
    savedResumes[0] ??
    null;

  const targetResumeDoc = targetResume ? normalizeResume(targetResume.content_json ?? {}) : null;
  const resumeTargets: ReportResumeTarget[] = [];
  if (targetResumeDoc) {
    targetResumeDoc.projects.forEach((p, idx) => {
      resumeTargets.push({
        kind: 'project',
        index: idx,
        label: `Project: ${p.name || `Project ${idx + 1}`}`,
      });
    });
    targetResumeDoc.experience.forEach((e, idx) => {
      resumeTargets.push({
        kind: 'experience',
        index: idx,
        label: `Experience: ${[e.role, e.company].filter(Boolean).join(', ') || `Role ${idx + 1}`}`,
      });
    });
  }

  const endedMs = latestSession?.ended_at ? new Date(latestSession.ended_at).getTime() : 0;
  const appUpdatedMs = app.updated_at ? new Date(app.updated_at).getTime() : 0;
  const resumeUpdatedMs = targetResume?.updated_at
    ? new Date(targetResume.updated_at).getTime()
    : 0;
  const resumeEditedSinceSession = Boolean(
    endedMs > 0 && Math.max(appUpdatedMs, resumeUpdatedMs) - endedMs > 60_000
  );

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
          probe_verdicts?: Array<{
            probe_id: string;
            kind?: string;
            target?: string;
            where?: string;
            verdict: 'defended' | 'partial' | 'failed' | 'not_asked';
            candidate_quote?: string;
            reason?: string;
          }>;
          answered_turns?: number;
          is_early_read?: boolean;
          claims_defended_count?: number;
          claims_evaluated_count?: number;
          evaluated_resume_updated_at?: string;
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
      baseResumeId={targetResume?.id ?? app.canonical_profile_id ?? null}
      resumeTargets={resumeTargets}
      evaluatedAtLabel={formatShortDateTime(
        evaluation?.evaluated_resume_updated_at ?? latestSession?.ended_at ?? latestSession?.started_at
      )}
      resumeEditedSinceSession={resumeEditedSinceSession}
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
