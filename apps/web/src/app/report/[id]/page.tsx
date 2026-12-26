import { notFound, redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { ReportViewClient } from '@/components/ReportViewClient';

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
    .select('id, company_name, role_title, gap_analysis_json')
    .eq('id', id)
    .eq('user_id', user.id)
    .single();

  if (error || !app) {
    notFound();
  }

  const { data: sessions } = await supabase
    .from('interview_sessions')
    .select('id, persona, transcript_json, evaluation_json, started_at')
    .eq('application_id', app.id)
    .eq('user_id', user.id)
    .order('started_at', { ascending: false })
    .limit(10);

  const latestSession =
    (sessions ?? []).find((s) => s.evaluation_json !== null) ??
    (sessions ?? []).find(
      (s) => Array.isArray(s.transcript_json) && s.transcript_json.length > 0
    ) ??
    (sessions ?? [])[0] ??
    null;

  const gap = (app.gap_analysis_json ?? {}) as {
    true_gaps?: string[];
    missing_skills?: string[];
    matched_required?: string[];
    matched_skills?: string[];
  };
  const missingSkills = Array.isArray(gap.true_gaps)
    ? gap.true_gaps
    : Array.isArray(gap.missing_skills)
      ? gap.missing_skills
      : [];
  const matchedSkills = Array.isArray(gap.matched_required)
    ? gap.matched_required
    : Array.isArray(gap.matched_skills)
      ? gap.matched_skills
      : [];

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
      companyName={app.company_name || 'Company'}
      roleTitle={app.role_title || 'Target Role'}
      personaLabel={personaLabel}
      missingSkills={missingSkills}
      matchedSkills={matchedSkills}
      transcript={transcript}
      evaluation={evaluation}
    />
  );
}
