import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';

const UuidSchema = z.string().uuid();

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  if (!UuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: 'Invalid application ID' }, { status: 400 });
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const rawBody = await req.json().catch(() => null);
  const outcome =
    rawBody && typeof rawBody === 'object' && 'outcome' in rawBody
      ? (rawBody as { outcome?: unknown }).outcome
      : null;

  const validOutcomes = ['applied', 'interview', 'rejected', 'ghosted', 'offer', 'interview_no_offer'];
  if (typeof outcome !== 'string' || !validOutcomes.includes(outcome)) {
    return NextResponse.json({ error: 'Invalid outcome type' }, { status: 400 });
  }

  const { error } = await supabase
    .from('applications')
    .update({
      outcome,
      outcome_at: new Date().toISOString(),
      status: outcome === 'applied' ? 'applied' : 'closed',
    })
    .eq('id', id)
    .eq('user_id', user.id);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ success: true });
}
