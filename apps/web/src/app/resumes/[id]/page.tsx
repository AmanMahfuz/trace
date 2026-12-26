import { notFound, redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { MyResumeClient } from '@/components/MyResumeClient';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function MyResumePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams?: Promise<{ start?: string }>;
}) {
  const { id } = await params;
  const sp = searchParams ? await searchParams : undefined;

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

  const { data: resume } = await supabase
    .from('resumes')
    .select('id, title, content_json')
    .eq('id', id)
    .eq('user_id', user.id)
    .maybeSingle();

  if (!resume) {
    notFound();
  }

  return (
    <MyResumeClient
      resume={{
        id: resume.id,
        title: resume.title,
        content: resume.content_json,
      }}
      isScratchStart={sp?.start === 'scratch'}
    />
  );
}
