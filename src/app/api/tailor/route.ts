import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { generateTruthfulDiffs } from '@/lib/tailoring/generateDiffs';

export async function POST(req: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { canonicalProfile, jobSpec, framingGaps } = await req.json();
  const result = await generateTruthfulDiffs(canonicalProfile, jobSpec, framingGaps ?? []);
  return NextResponse.json(result);
}
