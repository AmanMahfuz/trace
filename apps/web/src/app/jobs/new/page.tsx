import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { NewJobForm, type SavedResumeOption } from '@/components/NewJobForm';
import { normalizeResume } from '@/lib/schemas';

function buildSavedSummary(parsedJson: unknown): string {
  const doc = normalizeResume(parsedJson);
  const parts: string[] = [];
  if (doc.basics.name) parts.push(doc.basics.name);
  if (doc.experience.length > 0) {
    parts.push(`${doc.experience.length} ${doc.experience.length === 1 ? 'role' : 'roles'}`);
  }
  if (doc.projects.length > 0) {
    parts.push(`${doc.projects.length} ${doc.projects.length === 1 ? 'project' : 'projects'}`);
  }
  if (doc.education.length > 0) {
    parts.push(`${doc.education.length} education`);
  }
  if (doc.skills.length > 0) {
    parts.push(`${doc.skills.length} skills`);
  }
  return parts.join(' · ') || 'Base resume ready';
}

export default async function NewJobPage({
  searchParams,
}: {
  searchParams: Promise<{ firstRun?: string; resumeId?: string }>;
}) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect('/login');
  }

  const params = await searchParams;
  const isFirstRun = params.firstRun === '1' || params.firstRun === 'true';

  const { data: profiles } = await supabase
    .from('canonical_profiles')
    .select('id, title, parsed_json, is_active, updated_at')
    .eq('user_id', user.id)
    .order('updated_at', { ascending: false })
    .limit(10);

  const profileList = profiles ?? [];
  const savedResumes: SavedResumeOption[] = profileList.map((p) => ({
    id: p.id,
    label: p.title || 'Saved Resume',
  }));

  const targetProfile =
    (params.resumeId ? profileList.find((p) => p.id === params.resumeId) : undefined) ??
    profileList.find((p) => p.is_active) ??
    profileList[0];

  const savedSummary = targetProfile?.parsed_json
    ? buildSavedSummary(targetProfile.parsed_json)
    : undefined;

  return (
    <NewJobForm
      savedResumes={savedResumes}
      firstRun={isFirstRun && Boolean(targetProfile)}
      initialResumeId={targetProfile?.id}
      savedSummary={savedSummary}
    />
  );
}
