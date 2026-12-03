import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { CandidateProfileSchema } from '@/lib/schemas/ingest';

function profileToMarkdown(profile: ReturnType<typeof CandidateProfileSchema.parse>): string {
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
      lines.push(
        `### ${exp.role} — ${exp.company} (${[exp.start_date, exp.end_date].filter(Boolean).join(' – ')})`
      );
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
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const body = await req.json();
  const title = String(body.title ?? 'Master Resume').trim().slice(0, 80);

  const parsedResult = CandidateProfileSchema.safeParse(body.parsed_json);
  if (!parsedResult.success) {
    return NextResponse.json(
      { error: 'Invalid profile schema', issues: parsedResult.error.flatten() },
      { status: 400 }
    );
  }

  const rawMarkdown = profileToMarkdown(parsedResult.data);

  const { data, error } = await supabase
    .from('canonical_profiles')
    .insert({
      user_id: user.id,
      title,
      raw_markdown: rawMarkdown,
      parsed_json: parsedResult.data,
      is_active: true,
    })
    .select('id')
    .single();

  if (error || !data) {
    return NextResponse.json({ error: error?.message ?? 'Insert failed' }, { status: 500 });
  }

  return NextResponse.json({ id: data.id });
}
