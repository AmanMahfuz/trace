import { notFound, redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { MyResumeClient } from '@/components/MyResumeClient';

export default async function MyResumePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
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
    />
  );
}
