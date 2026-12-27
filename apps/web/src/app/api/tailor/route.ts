import { NextResponse } from 'next/server';

export const maxDuration = 60;
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { checkRateLimit } from '@/lib/rate-limit';
import { planApplicationTailoring } from '@/lib/schemas';

const TailorRequestSchema = z.object({
  canonicalProfile: z.record(z.string(), z.unknown()),
  jobSpec: z.record(z.string(), z.unknown()),
  framingGaps: z.array(z.string()).default([]),
});

export async function POST(req: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const allowed = await checkRateLimit(user.id, 'tailor', 20);
  if (!allowed) {
    return NextResponse.json(
      { error: 'Hourly rate limit exceeded (20/hour). Please wait before tailoring again.' },
      { status: 429 }
    );
  }

  const rawBody = await req.json().catch(() => null);
  if (!rawBody) {
    return NextResponse.json({ error: 'Invalid JSON request body' }, { status: 400 });
  }

  const parsed = TailorRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid tailoring payload', details: parsed.error.issues },
      { status: 400 }
    );
  }

  const { canonicalProfile, jobSpec } = parsed.data;
  const planned = planApplicationTailoring(canonicalProfile, jobSpec);
  return NextResponse.json({
    diffs: planned.dbDiffs,
    projected_ats_score: planned.score,
    fit: planned.fit,
    emphasis: planned.emphasis,
    summaryFacts: planned.summaryFacts,
    trimCandidates: planned.trimCandidates,
  });
}
