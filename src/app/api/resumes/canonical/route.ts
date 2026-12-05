import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { type CandidateProfile } from '@/lib/schemas/ingest';
import {
  CandidateExtractionError,
  mergeCanonicalProfile,
  normalizeAndValidateCandidateProfile,
} from '@/lib/intelligence/candidate';

function profileToMarkdown(profile: CandidateProfile): string {
  const lines: string[] = [
    `# ${profile.full_name}`,
    [profile.location, profile.phone, profile.email, ...profile.links].filter(Boolean).join(' | '),
  ];

  if (profile.summary) {
    lines.push('\n## Summary', profile.summary);
  }
  if (profile.skills.length > 0) {
    lines.push('\n## Technical Skills', profile.skills.join(', '));
  }
  if (profile.experience.length > 0) {
    lines.push('\n## Experience');
    for (const exp of profile.experience) {
      const dates =
        exp.duration || [exp.start_date, exp.end_date].filter(Boolean).join(' – ');
      lines.push(`### ${exp.role} — ${exp.company}${dates ? ` (${dates})` : ''}`);
      exp.bullets.forEach((b) => lines.push(`- ${b}`));
    }
  }
  if (profile.projects.length > 0) {
    lines.push('\n## Projects');
    for (const proj of profile.projects) {
      lines.push(`### ${proj.name} [${proj.tech.join(', ')}]`);
      proj.bullets.forEach((b) => lines.push(`- ${b}`));
    }
  }
  if (profile.education.length > 0) {
    lines.push('\n## Education');
    for (const edu of profile.education) {
      lines.push(`- ${edu.degree} — ${edu.institution} (${edu.graduation_year ?? ''})`);
    }
  }

  return lines.join('\n');
}

export async function POST(req: Request) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json();
    const title = String(body.title ?? 'Master Resume').trim().slice(0, 80);

    const validatedProfile = normalizeAndValidateCandidateProfile(body.parsed_json);
    const rawMarkdown = profileToMarkdown(validatedProfile);

    const { data, error } = await supabase
      .from('canonical_profiles')
      .insert({
        user_id: user.id,
        title,
        raw_markdown: rawMarkdown,
        parsed_json: validatedProfile,
        is_active: true,
      })
      .select('id')
      .single();

    if (error || !data) {
      return NextResponse.json({ error: error?.message ?? 'Insert failed' }, { status: 500 });
    }

    return NextResponse.json({ id: data.id, profile: validatedProfile });
  } catch (err: unknown) {
    if (err instanceof CandidateExtractionError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        { error: 'Invalid profile schema', issues: err.flatten() },
        { status: 400 }
      );
    }
    const message = err instanceof Error ? err.message : 'Failed to save canonical profile';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

const PatchBodySchema = z.object({
  id: z.string().uuid(),
  title: z.string().min(1).max(80).optional(),
  parsed_json: z.unknown(),
});

export async function PATCH(req: Request) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = PatchBodySchema.parse(await req.json());

    const { data: existing, error: fetchErr } = await supabase
      .from('canonical_profiles')
      .select('id, title, parsed_json')
      .eq('id', body.id)
      .eq('user_id', user.id)
      .single();

    if (fetchErr || !existing) {
      return NextResponse.json({ error: 'Canonical profile not found' }, { status: 404 });
    }

    const merged = mergeCanonicalProfile(existing.parsed_json, body.parsed_json);
    const rawMarkdown = profileToMarkdown(merged);
    const nextTitle = body.title?.trim() || existing.title;

    const { error: updateErr } = await supabase
      .from('canonical_profiles')
      .update({
        title: nextTitle,
        raw_markdown: rawMarkdown,
        parsed_json: merged,
        updated_at: new Date().toISOString(),
      })
      .eq('id', existing.id)
      .eq('user_id', user.id);

    if (updateErr) {
      return NextResponse.json({ error: updateErr.message }, { status: 500 });
    }

    return NextResponse.json({ id: existing.id, profile: merged });
  } catch (err: unknown) {
    if (err instanceof CandidateExtractionError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        { error: 'Invalid update payload', issues: err.flatten() },
        { status: 400 }
      );
    }
    const message = err instanceof Error ? err.message : 'Failed to update canonical profile';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
