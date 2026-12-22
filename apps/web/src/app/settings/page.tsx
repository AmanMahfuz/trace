import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { AppShell } from '@/components/AppShell';
import { SettingsClient } from '@/components/SettingsClient';

export default async function SettingsPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect('/login');
  }

  const [{ data: resumes }, { data: applications }] = await Promise.all([
    supabase
      .from('resumes')
      .select('id, title, is_default')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(20),
    supabase
      .from('applications')
      .select('id')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(5),
  ]);

  const savedResumes = resumes ?? [];
  const masterResume =
    savedResumes.find((r) => r.is_default) ??
    savedResumes.find((r) => !(r.title || '').includes('(Tailored)')) ??
    savedResumes[0];
  const apps = applications ?? [];
  const fullName =
    (user.user_metadata?.full_name as string | undefined) ||
    user.email?.split('@')[0] ||
    'Candidate';

  return (
    <AppShell
      active="settings"
      activeResumeId={masterResume?.id}
      activeResumeTitle={masterResume?.title}
      latestApplicationId={apps[0]?.id}
      resumeCount={savedResumes.length}
      jobCount={apps.length}
      userName={fullName}
      userEmail={user.email ?? undefined}
    >
      <SettingsClient initialName={fullName} userEmail={user.email ?? ''} />
    </AppShell>
  );
}
