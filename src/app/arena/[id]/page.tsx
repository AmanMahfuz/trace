import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { ArenaSessionClient } from '@/components/arena/ArenaSessionClient';
import type { ArenaTurn } from '@/components/arena/TextArenaPanel';

export default async function ArenaPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id: applicationId } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect('/login');
  }

  const { data: app, error: appErr } = await supabase
    .from('applications')
    .select('id, company_name, role_title, locked_resume_snapshot, gap_analysis_json')
    .eq('id', applicationId)
    .eq('user_id', user.id)
    .single();

  if (appErr || !app) {
    redirect('/dashboard');
  }

  // Fetch existing open session for this application if available
  const { data: existingSession } = await supabase
    .from('interview_sessions')
    .select('id, persona, transcript_json')
    .eq('application_id', applicationId)
    .eq('user_id', user.id)
    .is('evaluation_json', null)
    .order('started_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  const initialTranscript: ArenaTurn[] = Array.isArray(existingSession?.transcript_json)
    ? (existingSession.transcript_json as ArenaTurn[])
    : [];

  return (
    <ArenaSessionClient
      applicationId={app.id}
      companyName={app.company_name ?? 'Target Company'}
      roleTitle={app.role_title ?? 'Software Engineer'}
      existingSessionId={existingSession?.id ?? null}
      initialPersona={existingSession?.persona ?? 'technical_lead'}
      initialTranscript={initialTranscript}
    />
  );
}
