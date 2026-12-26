import { notFound, redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { normalizeResume } from '@/lib/schemas';
import { ArenaRoomClient } from '@/components/ArenaRoomClient';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function InterviewRoomPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ persona?: string; mode?: string; length?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;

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
      'id, company_name, role_title, locked_resume_snapshot, gap_analysis_json, parsed_jd_json'
    )
    .eq('id', id)
    .eq('user_id', user.id)
    .single();

  if (error || !app) {
    notFound();
  }

  const { data: latestSession } = await supabase
    .from('interview_sessions')
    .select('id, persona, transcript_json, started_at')
    .eq('application_id', app.id)
    .eq('user_id', user.id)
    .is('evaluation_json', null)
    .order('started_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  const doc = normalizeResume(app.locked_resume_snapshot ?? {});
  const gap = (app.gap_analysis_json ?? {}) as {
    true_gaps?: string[];
    missing_skills?: string[];
  };
  const missingSkills = Array.isArray(gap.true_gaps)
    ? gap.true_gaps
    : Array.isArray(gap.missing_skills)
      ? gap.missing_skills
      : [];

  const topProject = doc.projects[0];
  const topExp = doc.experience[0];
  const anchorTitle = topProject?.name
    ? `your ${topProject.name} project`
    : topExp?.company
      ? `your work at ${topExp.company}`
      : 'your most recent technical project';
  const anchorBullet = topProject?.bullets[0] || topExp?.bullets[0] || '';
  const company = app.company_name || 'this company';
  const role = app.role_title || 'this role';

  const openingQuestion = anchorBullet
    ? `For ${role} at ${company}, let's start with ${anchorTitle}: you noted "${anchorBullet}". Walk me through the key architecture decisions and what breaks first under heavier load.`
    : `For ${role} at ${company}, walk me through ${anchorTitle}—why you chose the stack you did, and one trade-off you would revisit today.`;

  const persona: 'technical_lead' | 'founder' | 'recruiter' =
    sp.persona === 'founder' || sp.persona === 'recruiter' ? sp.persona : 'technical_lead';
  const initialMode: 'text' | 'voice' = sp.mode === 'voice' ? 'voice' : 'text';
  const durationMinutes: 10 | 15 | 30 =
    sp.length === '10' ? 10 : sp.length === '30' ? 30 : 15;

  const totalSeconds = durationMinutes * 60;
  let initialSecondsLeft = totalSeconds;
  if (latestSession?.started_at) {
    const elapsed = Math.floor((Date.now() - new Date(latestSession.started_at).getTime()) / 1000);
    if (Number.isFinite(elapsed) && elapsed >= 0) {
      initialSecondsLeft = Math.max(0, totalSeconds - elapsed);
    }
  }

  const existingTranscriptRaw = Array.isArray(latestSession?.transcript_json)
    ? (latestSession.transcript_json as Array<{ role?: string; text?: string }>)
        .filter((t): t is { role: 'user' | 'interviewer'; text: string } =>
          (t.role === 'user' || t.role === 'interviewer') && typeof t.text === 'string'
        )
    : [];

  const existingUserTurns = existingTranscriptRaw.filter((t) => t.role === 'user').length;
  const shouldDiscardExpired = Boolean(
    latestSession && initialSecondsLeft === 0 && existingUserTurns < 2
  );
  const resumeSession = shouldDiscardExpired ? null : latestSession;
  const effectiveSecondsLeft = shouldDiscardExpired ? totalSeconds : initialSecondsLeft;
  const existingTranscript = shouldDiscardExpired ? [] : existingTranscriptRaw;

  return (
    <ArenaRoomClient
      applicationId={app.id}
      companyName={company}
      roleTitle={role}
      persona={persona}
      initialMode={initialMode}
      durationMinutes={durationMinutes}
      initialSecondsLeft={effectiveSecondsLeft}
      openingQuestion={openingQuestion}
      followUpFocus={missingSkills.slice(0, 5)}
      existingSessionId={resumeSession?.id ?? null}
      existingTranscript={existingTranscript}
    />
  );
}
