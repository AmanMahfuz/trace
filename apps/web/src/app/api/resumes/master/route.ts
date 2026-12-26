import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { saveMasterResume, type MasterResumeContent } from '@/lib/resumes/saveMasterResume';

export async function POST(req: NextRequest) {
  try {
    const supabase = await createClient(req);
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = (await req.json().catch(() => null)) as {
      resumeId?: string;
      title?: string;
      content?: MasterResumeContent;
      setAsMaster?: boolean;
    } | null;

    if (!body?.content) {
      return NextResponse.json({ error: 'Resume content is required.' }, { status: 400 });
    }

    const { resumeId } = await saveMasterResume({
      supabase,
      userId: user.id,
      resumeId: body.resumeId,
      title: body.title || 'Master Resume',
      content: body.content,
      setAsMaster: typeof body.setAsMaster === 'boolean' ? body.setAsMaster : undefined,
    });

    return NextResponse.json({ resumeId, id: resumeId });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to save master resume.' },
      { status: 500 }
    );
  }
}
