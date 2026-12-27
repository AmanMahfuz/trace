import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { normalizeResume } from '@/lib/schemas';
import { saveMasterResume } from '@/lib/resumes/saveMasterResume';

const RequestSchema = z.object({
  resumeId: z.string().uuid(),
  targetKind: z.enum(['project', 'experience']),
  targetIndex: z.number().int().min(0).max(30),
  bullet: z.string().trim().min(5).max(260),
  action: z.enum(['add', 'undo']),
});

export async function POST(req: Request) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const rawBody = await req.json().catch(() => null);
    const parsed = RequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid bullet update payload.' },
        { status: 400 }
      );
    }

    const { resumeId, targetKind, targetIndex, bullet, action } = parsed.data;

    const { data: resumeRow, error: fetchErr } = await supabase
      .from('resumes')
      .select('id, title, is_default, content_json')
      .eq('id', resumeId)
      .eq('user_id', user.id)
      .maybeSingle();

    if (fetchErr || !resumeRow) {
      return NextResponse.json({ error: 'Resume not found.' }, { status: 404 });
    }

    const doc = normalizeResume(resumeRow.content_json ?? {});
    const cleanBullet = bullet.replace(/\*\*|__|`/g, '').replace(/\s+/g, ' ').trim();
    const list = targetKind === 'project' ? doc.projects : doc.experience;
    const entry = list[targetIndex];
    if (!entry) {
      return NextResponse.json(
        { error: `Selected ${targetKind} was not found on this resume.` },
        { status: 404 }
      );
    }

    const normalizedTarget = cleanBullet.toLowerCase();
    const existingBullets = Array.isArray(entry.bullets) ? [...entry.bullets] : [];

    if (action === 'add') {
      if (!existingBullets.some((b) => b.trim().toLowerCase() === normalizedTarget)) {
        existingBullets.push(cleanBullet);
      }
    } else {
      const idx = existingBullets.findIndex(
        (b) => b.trim().toLowerCase() === normalizedTarget
      );
      if (idx !== -1) {
        existingBullets.splice(idx, 1);
      }
    }

    entry.bullets = existingBullets;

    await saveMasterResume({
      supabase,
      userId: user.id,
      resumeId: resumeRow.id,
      title: resumeRow.title || 'Base Resume',
      content: doc,
      setAsMaster: Boolean(resumeRow.is_default),
    });

    const targetLabel =
      targetKind === 'project'
        ? `Project: ${(entry as { name?: string }).name || `#${targetIndex + 1}`}`
        : `Experience: ${[
            (entry as { role?: string }).role,
            (entry as { company?: string }).company,
          ]
            .filter(Boolean)
            .join(', ') || `#${targetIndex + 1}`}`;

    return NextResponse.json({ ok: true, targetLabel, action });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to update resume bullet.' },
      { status: 500 }
    );
  }
}
