import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const body = (await req.json().catch(() => ({}))) as {
    hiddenSkills?: unknown;
    seekingLine?: unknown;
  };

  const { data: app, error: fetchErr } = await supabase
    .from('applications')
    .select('gap_analysis_json')
    .eq('id', id)
    .eq('user_id', user.id)
    .single();

  if (fetchErr || !app) {
    return NextResponse.json({ error: 'Application not found' }, { status: 404 });
  }

  const currentGap =
    app.gap_analysis_json && typeof app.gap_analysis_json === 'object'
      ? (app.gap_analysis_json as Record<string, unknown>)
      : {};

  const nextGap: Record<string, unknown> = { ...currentGap };

  if (Array.isArray(body.hiddenSkills)) {
    nextGap.hidden_skills = Array.from(
      new Set(
        body.hiddenSkills
          .map((s) => (typeof s === 'string' ? s.trim() : ''))
          .filter(Boolean)
      )
    );
  }

  if (typeof body.seekingLine === 'string') {
    nextGap.seeking_line = body.seekingLine.trim().slice(0, 120);
  }

  const { error: updateErr } = await supabase
    .from('applications')
    .update({ gap_analysis_json: nextGap })
    .eq('id', id)
    .eq('user_id', user.id);

  if (updateErr) {
    return NextResponse.json({ error: updateErr.message }, { status: 500 });
  }

  return NextResponse.json({
    hiddenSkills: (nextGap.hidden_skills as string[]) ?? [],
    seekingLine: (nextGap.seeking_line as string) ?? '',
  });
}
