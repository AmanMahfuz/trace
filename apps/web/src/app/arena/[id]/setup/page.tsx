import { notFound, redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { normalizeResume } from '@/lib/schemas';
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

  const { data: app, error } = await supabase
    .from('applications')
    .select('id, company_name, role_title, locked_resume_snapshot')
    .eq('id', id)
    .eq('user_id', user.id)
    .single();

  if (error || !app) {
    notFound();
  }

  const doc = normalizeResume(app.locked_resume_snapshot ?? {});
  const topProjectName = doc.projects[0]?.name || undefined;

  return (
    <ArenaSetupClient
      applicationId={app.id}
      companyName={app.company_name || 'Company'}
      roleTitle={app.role_title || 'Target Role'}
      topProjectName={topProjectName}
    />
  );
}
