import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { normalizeResume } from '@/lib/schemas';
import { saveMasterResume } from '@/lib/resumes/saveMasterResume';

export const dynamic = 'force-dynamic';

export default async function NewResumeBuilderPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect('/login');
  }

  const blankDoc = normalizeResume({
    basics: {
      name: (user.user_metadata?.full_name as string | undefined) || '',
      email: user.email || '',
    },
  });

  // setAsMaster is intentionally omitted so first-time users get MASTER,
  // while existing users keep their current MASTER resume untouched.
  const { resumeId } = await saveMasterResume({
    supabase,
    userId: user.id,
    title: 'Base Resume',
    content: blankDoc,
  });

  redirect(`/resumes/${resumeId}?start=scratch`);
}
