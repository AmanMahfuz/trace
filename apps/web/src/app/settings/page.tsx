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
      .select('id, title')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(5),
    supabase
      .from('applications')
      .select('id')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(5),
  ]);

  const savedResumes = resumes ?? [];
  const apps = applications ?? [];
  const fullName =
    (user.user_metadata?.full_name as string | undefined) ||
    user.email?.split('@')[0] ||
    'Candidate';

  return (
    <AppShell
      active="settings"
      activeResumeId={savedResumes[0]?.id}
      activeResumeTitle={savedResumes[0]?.title}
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
