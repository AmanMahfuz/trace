import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { normalizeResume } from '@/lib/schemas';
import { saveMasterResume } from '@/lib/resumes/saveMasterResume';

const UuidSchema = z.string().uuid();

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    if (!UuidSchema.safeParse(id).success) {
      return NextResponse.json({ error: 'Invalid resume ID' }, { status: 400 });
    }

    const supabase = await createClient(req);
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { data: source, error: fetchErr } = await supabase
      .from('resumes')
      .select('id, title, content, content_json')
      .eq('id', id)
      .eq('user_id', user.id)
      .single();

    if (fetchErr || !source) {
      return NextResponse.json({ error: 'Resume not found' }, { status: 404 });
    }

    const baseTitle = (source.title || 'Base Resume')
      .replace(/\s*\(Copy(?:\s+\d+)?\)$/i, '')
      .trim();
    const copyTitle = `${baseTitle || 'Base Resume'} (Copy)`;
    const content = normalizeResume(
      (source.content_json ?? source.content ?? {}) as Record<string, unknown>
    );

    const { resumeId } = await saveMasterResume({
      supabase,
      userId: user.id,
      title: copyTitle,
      content,
      setAsMaster: false,
    });

    return NextResponse.json({ resumeId, id: resumeId, title: copyTitle });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to duplicate resume.' },
      { status: 500 }
    );
  }
}
