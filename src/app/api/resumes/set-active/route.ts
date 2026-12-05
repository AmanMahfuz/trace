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

    const { id, sourceTable } = SetActiveSchema.parse(await req.json());

    if (sourceTable === 'canonical_profiles') {
      await supabase
        .from('canonical_profiles')
        .update({ is_active: false })
        .eq('user_id', user.id);

      const { error } = await supabase
        .from('canonical_profiles')
        .update({ is_active: true, updated_at: new Date().toISOString() })
        .eq('id', id)
        .eq('user_id', user.id);

      if (error) {
        return NextResponse.json({ error: error.message }, { status: 500 });
      }
    } else {
      await supabase
        .from('resumes')
        .update({ is_default: false })
        .eq('user_id', user.id);

      const { error } = await supabase
        .from('resumes')
        .update({ is_default: true, updated_at: new Date().toISOString() })
        .eq('id', id)
        .eq('user_id', user.id);

      if (error) {
        return NextResponse.json({ error: error.message }, { status: 500 });
      }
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
