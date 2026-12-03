import { createClient } from '@/lib/supabase/server';
import { LandingClient } from '@/components/landing/LandingClient';
import type { SavedResumeOption } from '@/components/dashboard/AnalyzeJobModal';

export default async function HomePage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  let credits: number | null = null;
  let savedResumes: SavedResumeOption[] = [];

  if (user) {
    const [{ data: profile }, { data: canonicalRows }] = await Promise.all([
      supabase
        .from('profiles')
        .select('credits')
        .eq('id', user.id)
        .single(),
      supabase
        .from('canonical_profiles')
        .select('id, title, is_active, parsed_json, created_at')
        .eq('user_id', user.id)
        .order('is_active', { ascending: false })
        .order('created_at', { ascending: false }),
    ]);

    credits = profile?.credits ?? 3;
    savedResumes = (canonicalRows ?? []).map((row) => {
      const parsed = (row.parsed_json ?? {}) as { skills?: unknown };
      const skills = Array.isArray(parsed.skills) ? parsed.skills : [];
      return {
        id: row.id,
        title: row.title || 'Master Resume',
        is_active: Boolean(row.is_active),
        skill_count: skills.length,
      };
    });
  }

  return (
    <LandingClient
      isAuthenticated={Boolean(user)}
      credits={credits}
      savedResumes={savedResumes}
    />
  );
}
