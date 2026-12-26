import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';

const SetActiveSchema = z.object({
  id: z.string().uuid(),
  sourceTable: z.enum(['canonical_profiles', 'resumes']),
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

    const { id } = SetActiveSchema.parse(await req.json());
    const now = new Date().toISOString();

    // Always sync both tables so resumes.is_default and canonical_profiles.is_active never drift.
    const { error: clearCanonErr } = await supabase
      .from('canonical_profiles')
      .update({ is_active: false })
      .eq('user_id', user.id);
    if (clearCanonErr) {
      return NextResponse.json({ error: clearCanonErr.message }, { status: 500 });
    }

    const { error: setCanonErr } = await supabase
      .from('canonical_profiles')
      .update({ is_active: true, updated_at: now })
      .eq('id', id)
      .eq('user_id', user.id);
    if (setCanonErr) {
      return NextResponse.json({ error: setCanonErr.message }, { status: 500 });
    }

    const { error: clearResErr } = await supabase
      .from('resumes')
      .update({ is_default: false })
      .eq('user_id', user.id);
    if (clearResErr) {
      return NextResponse.json({ error: clearResErr.message }, { status: 500 });
    }

    const { error: setResErr } = await supabase
      .from('resumes')
      .update({ is_default: true, updated_at: now })
      .eq('id', id)
      .eq('user_id', user.id);
    if (setResErr) {
      return NextResponse.json({ error: setResErr.message }, { status: 500 });
    }

    return NextResponse.json({ ok: true });
  } catch (err: unknown) {
    if (err instanceof z.ZodError) {
      return NextResponse.json({ error: 'Invalid request payload' }, { status: 400 });
    }
    const message = err instanceof Error ? err.message : 'Failed to update active master';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
