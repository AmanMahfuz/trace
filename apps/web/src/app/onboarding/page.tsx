import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { OnboardingFlow } from '@/components/OnboardingFlow';

export default async function OnboardingPage({
  searchParams,
}: {
  searchParams?: Promise<{ new?: string; mode?: string }>;
}) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect('/login');
  }

  const resolvedParams = searchParams ? await searchParams : {};
  const allowNew = resolvedParams?.new === '1';

  if (!allowNew) {
    const { data: resumes } = await supabase
      .from('resumes')
      .select('id, content_json')
      .eq('user_id', user.id)
      .not('content_json', 'is', null)
      .limit(5);

    const hasValidResume = (resumes ?? []).some((row) => {
      const content = row.content_json as Record<string, unknown> | null;
      return Boolean(content && typeof content === 'object' && Object.keys(content).length > 0);
    });

    if (hasValidResume) {
      redirect('/dashboard');
    }
  }

  return <OnboardingFlow userEmail={user.email ?? ''} />;
}