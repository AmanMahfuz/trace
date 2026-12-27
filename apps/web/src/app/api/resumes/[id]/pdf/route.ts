import { NextResponse } from 'next/server';

export const maxDuration = 60;
import { createClient } from '@/lib/supabase/server';
import { fitResumeToPages } from '@trace/pdf';
import { normalizeResume } from '@/lib/schemas';

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { data: resume, error } = await supabase
    .from('resumes')
    .select('id, title, content_json')
    .eq('id', id)
    .eq('user_id', user.id)
    .maybeSingle();

  if (error || !resume) {
    return NextResponse.json({ error: 'Resume not found' }, { status: 404 });
  }

  const finalData = normalizeResume(resume.content_json ?? {});
  const { pdfBytes } = await fitResumeToPages(finalData, 1);

  const safeName = (finalData.basics.name || 'Candidate').replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '');
  const safeRole = (finalData.basics.title || resume.title || 'Resume').replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '');

  return new NextResponse(new Uint8Array(pdfBytes), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${safeName}_${safeRole}.pdf"`,
    },
  });
}
