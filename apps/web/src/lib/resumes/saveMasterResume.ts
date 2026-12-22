import type { SupabaseClient } from '@supabase/supabase-js';
import { normalizeResume, type ResumeDocument } from '@/lib/schemas';

export type MasterResumeContent = ResumeDocument | Record<string, unknown>;

export async function saveMasterResume({
  supabase,
  userId,
  resumeId,
  title,
  content,
}: {
  supabase: SupabaseClient;
  userId: string;
  resumeId?: string;
  title: string;
  content: MasterResumeContent;
}): Promise<{ resumeId: string }> {
  const doc: ResumeDocument = normalizeResume(content);

  let savedId: string;

  if (resumeId) {
    savedId = resumeId;
    const { error } = await supabase
      .from('resumes')
      .update({
        title,
        content_json: doc,
      })
      .eq('id', savedId)
      .eq('user_id', userId);

    if (error) {
      throw new Error(error.message);
    }
  } else {
    const { data, error } = await supabase
      .from('resumes')
      .insert({
        user_id: userId,
        title,
        content_json: doc,
      })
      .select('id')
      .single();

    if (error || !data?.id) {
      throw new Error(error?.message || 'Failed to insert resume');
    }
    savedId = data.id;
  }

  // Sync canonical_profiles so /jobs/new and /prep/[id] see the exact same Master Resume without dropping fields
  const profileJson = {
    full_name: doc.basics.name || 'Candidate',
    email: doc.basics.email || '',
    phone: doc.basics.phone || '',
    location: doc.basics.location || '',
    summary: doc.summary || '',
    links: doc.basics.links,
    skills: doc.skills,
    education: doc.education.map((e) => ({
      institution: e.institution,
      degree: e.degree,
      branch: e.branch || null,
      dates: e.dates,
      graduation_year: e.dates,
      score: e.score || null,
    })),
    projects: doc.projects.map((p) => ({
      name: p.name,
      tech: p.tech,
      dates: p.dates || null,
      bullets: p.bullets,
    })),
    experience: doc.experience.map((exp) => {
      const empRaw = exp.employmentType.trim().toLowerCase().replace(/[\s-]+/g, '_');
      const employment_type =
        empRaw === 'full_time' || empRaw === 'fulltime'
          ? 'full_time'
          : empRaw === 'internship' || empRaw === 'intern'
            ? 'internship'
            : empRaw === 'part_time' || empRaw === 'parttime'
              ? 'part_time'
              : empRaw === 'contract' || empRaw === 'freelance'
                ? 'contract'
                : 'unknown';
      return {
        role: exp.role,
        company: exp.company,
        employment_type,
        location: exp.location || null,
        start_date: exp.startDate || null,
        end_date: exp.endDate || null,
        current: exp.current,
        dates: exp.dates,
        duration: exp.dates,
        bullets: exp.bullets,
        technologies: exp.technologies,
      };
    }),
    certifications: doc.certifications,
    achievements: doc.achievements,
  };

  const rawMarkdownLines = [
    `# ${doc.basics.name || 'Candidate'}`,
    [doc.basics.location, doc.basics.phone, doc.basics.email, ...doc.basics.links]
      .filter(Boolean)
      .join(' | '),
    doc.summary ? `\n## Summary\n${doc.summary}` : '',
    doc.skills.length > 0 ? `\n## Skills\n${doc.skills.join(', ')}` : '',
    doc.experience.length > 0
      ? `\n## Experience\n${doc.experience
          .map(
            (e) =>
              `### ${e.role} — ${e.company}${e.dates ? ` (${e.dates})` : ''}\n${e.bullets
                .map((b) => `- ${b}`)
                .join('\n')}`
          )
          .join('\n')}`
      : '',
    doc.projects.length > 0
      ? `\n## Projects\n${doc.projects
          .map(
            (p) =>
              `### ${p.name}${p.tech.length ? ` [${p.tech.join(', ')}]` : ''}${p.dates ? ` (${p.dates})` : ''}\n${p.bullets
                .map((b) => `- ${b}`)
                .join('\n')}`
          )
          .join('\n')}`
      : '',
    doc.education.length > 0
      ? `\n## Education\n${doc.education
          .map(
            (ed) =>
              `- ${[ed.degree, ed.branch].filter(Boolean).join(' ')} — ${ed.institution}${ed.dates ? ` (${ed.dates})` : ''}${ed.score ? ` • ${ed.score}` : ''}`
          )
          .join('\n')}`
      : '',
    doc.certifications.length > 0
      ? `\n## Certifications\n${doc.certifications.map((c) => `- ${c}`).join('\n')}`
      : '',
    doc.achievements.length > 0
      ? `\n## Achievements\n${doc.achievements.map((a) => `- ${a}`).join('\n')}`
      : '',
  ]
    .filter(Boolean)
    .join('\n');

  const { error: deactivateError } = await supabase
    .from('canonical_profiles')
    .update({ is_active: false })
    .eq('user_id', userId)
    .neq('id', savedId);

  if (deactivateError) {
    throw new Error(deactivateError.message);
  }

  const { error: canonicalError } = await supabase.from('canonical_profiles').upsert(
    {
      id: savedId,
      user_id: userId,
      title,
      raw_markdown: rawMarkdownLines,
      parsed_json: profileJson,
      is_active: true,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'id' }
  );

  if (canonicalError) {
    throw new Error(canonicalError.message);
  }

  return { resumeId: savedId };
}
