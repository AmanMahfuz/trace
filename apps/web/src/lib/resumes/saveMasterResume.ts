import type { SupabaseClient } from '@supabase/supabase-js';
import { normalizeResume, type ResumeDocument } from '@/lib/schemas';

export type MasterResumeContent = ResumeDocument | Record<string, unknown>;

export async function saveMasterResume({
  supabase,
  userId,
  resumeId,
  title,
  content,
  setAsMaster,
}: {
  supabase: SupabaseClient;
  userId: string;
  resumeId?: string;
  title: string;
  content: MasterResumeContent;
  setAsMaster?: boolean;
}): Promise<{ resumeId: string }> {
  const doc: ResumeDocument = normalizeResume(content);

  let savedId: string;
  let isMaster = false;

  if (resumeId) {
    savedId = resumeId;
    const { data: existingRow } = await supabase
      .from('resumes')
      .select('id, is_default')
      .eq('id', savedId)
      .eq('user_id', userId)
      .maybeSingle();

    isMaster = setAsMaster === true ? true : Boolean(existingRow?.is_default);

    if (setAsMaster === true) {
      const { error: clearResumesErr } = await supabase
        .from('resumes')
        .update({ is_default: false })
        .eq('user_id', userId)
        .neq('id', savedId);
      if (clearResumesErr) {
        throw new Error(clearResumesErr.message);
      }
    }

    const updatePayload: Record<string, unknown> = {
      title,
      content_json: doc,
    };
    if (setAsMaster === true) {
      updatePayload.is_default = true;
    }

    const { error } = await supabase
      .from('resumes')
      .update(updatePayload)
      .eq('id', savedId)
      .eq('user_id', userId);

    if (error) {
      throw new Error(error.message);
    }
  } else {
    const { data: existingResumes, error: existingErr } = await supabase
      .from('resumes')
      .select('id, title, is_default, created_at')
      .eq('user_id', userId)
      .order('created_at', { ascending: true });

    if (existingErr) {
      throw new Error(existingErr.message);
    }

    const existing = existingResumes ?? [];
    isMaster = setAsMaster ?? existing.length === 0;

    // Legacy safety: if user already has resumes but none is flagged is_default,
    // lock the active canonical profile (or oldest non-tailored resume) as master
    // before inserting a new scratch copy so /resumes never flips MASTER.
    if (existing.length > 0 && !isMaster && !existing.some((r) => r.is_default)) {
      const { data: activeCanonical } = await supabase
        .from('canonical_profiles')
        .select('id')
        .eq('user_id', userId)
        .eq('is_active', true)
        .maybeSingle();

      const legacyMaster =
        (activeCanonical?.id ? existing.find((r) => r.id === activeCanonical.id) : undefined) ??
        existing.find((r) => !(r.title || '').includes('(Tailored)')) ??
        existing[0];

      if (legacyMaster) {
        await supabase
          .from('resumes')
          .update({ is_default: true })
          .eq('id', legacyMaster.id)
          .eq('user_id', userId);
      }
    }

    if (isMaster && existing.length > 0) {
      const { error: clearResumesErr } = await supabase
        .from('resumes')
        .update({ is_default: false })
        .eq('user_id', userId);
      if (clearResumesErr) {
        throw new Error(clearResumesErr.message);
      }
    }

    const { data, error } = await supabase
      .from('resumes')
      .insert({
        user_id: userId,
        title,
        content_json: doc,
        is_default: isMaster,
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

  if (isMaster) {
    const { error: deactivateError } = await supabase
      .from('canonical_profiles')
      .update({ is_active: false })
      .eq('user_id', userId)
      .neq('id', savedId);

    if (deactivateError) {
      throw new Error(deactivateError.message);
    }
  }

  const { error: canonicalError } = await supabase.from('canonical_profiles').upsert(
    {
      id: savedId,
      user_id: userId,
      title,
      raw_markdown: rawMarkdownLines,
      parsed_json: profileJson,
      is_active: isMaster,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'id' }
  );

  if (canonicalError) {
    throw new Error(canonicalError.message);
  }

  return { resumeId: savedId };
}
