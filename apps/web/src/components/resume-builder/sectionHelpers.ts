import type { ResumeDocument } from '@/lib/schemas';

export type BuilderSectionKey =
  | 'basics'
  | 'summary'
  | 'experience'
  | 'skills'
  | 'projects'
  | 'education'
  | 'certifications'
  | 'achievements';

export type SectionStatus = 'done' | 'attention' | 'empty';

export const SECTION_DEFAULT_LABELS: Record<BuilderSectionKey, string> = {
  basics: 'Profile',
  summary: 'Summary',
  experience: 'Experience',
  skills: 'Skills',
  projects: 'Projects',
  education: 'Education',
  certifications: 'Certifications',
  achievements: 'Achievements',
};

export function isValidEmailFormat(email: string): boolean {
  if (!email.trim()) return true;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

export function isValidUrlFormat(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return true;
  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    return parsed.hostname.includes('.');
  } catch {
    return false;
  }
}

export function getSectionStatus(
  doc: ResumeDocument,
  key: BuilderSectionKey
): { status: SectionStatus; warnings: string[] } {
  const warnings: string[] = [];

  if (key === 'basics') {
    if (!doc.basics.name.trim()) warnings.push('Full name is required.');
    if (!doc.basics.email.trim()) warnings.push('Email is required.');
    else if (!isValidEmailFormat(doc.basics.email)) warnings.push('Email format looks invalid.');
    if (!doc.basics.phone.trim()) warnings.push('Phone with country code is required.');
    if (doc.basics.linkedin && !isValidUrlFormat(doc.basics.linkedin)) {
      warnings.push('LinkedIn URL looks incomplete.');
    }
    if (doc.basics.github && !isValidUrlFormat(doc.basics.github)) {
      warnings.push('GitHub URL looks incomplete.');
    }
    if (doc.basics.portfolio && !isValidUrlFormat(doc.basics.portfolio)) {
      warnings.push('Portfolio URL looks incomplete.');
    }
    if (!doc.basics.name && !doc.basics.email && !doc.basics.phone) {
      return { status: 'empty', warnings };
    }
    return { status: warnings.length > 0 ? 'attention' : 'done', warnings };
  }

  if (key === 'summary') {
    const len = doc.summary.trim().length;
    if (len === 0) return { status: 'empty', warnings: ['Add a 2–4 line summary (250–450 chars).'] };
    if (len < 150) warnings.push(`Summary is short (${len} chars). Aim for 250–450 characters.`);
    if (len > 500) warnings.push(`Summary is long (${len} chars). Keep it concise (250–450 chars).`);
    return { status: warnings.length > 0 ? 'attention' : 'done', warnings };
  }

  if (key === 'experience') {
    if (doc.experience.length === 0) return { status: 'empty', warnings };
    doc.experience.forEach((exp, i) => {
      if (!exp.role.trim() || !exp.company.trim()) {
        warnings.push(`Experience #${i + 1} needs both Job title and Company.`);
      }
      if (!exp.dates.trim()) warnings.push(`Experience #${i + 1} is missing dates.`);
      if (exp.bullets.filter((b) => b.trim()).length === 0) {
        warnings.push(`Experience #${i + 1} needs at least one bullet.`);
      }
    });
    return { status: warnings.length > 0 ? 'attention' : 'done', warnings };
  }

  if (key === 'projects') {
    if (doc.projects.length === 0) return { status: 'empty', warnings };
    doc.projects.forEach((proj, i) => {
      if (!proj.name.trim()) warnings.push(`Project #${i + 1} needs a name.`);
      if (proj.bullets.filter((b) => b.trim()).length === 0) {
        warnings.push(`Project #${i + 1} needs at least one bullet.`);
      }
      if (proj.liveUrl && !isValidUrlFormat(proj.liveUrl)) {
        warnings.push(`Project #${i + 1} live link looks invalid.`);
      }
      if (proj.codeUrl && !isValidUrlFormat(proj.codeUrl)) {
        warnings.push(`Project #${i + 1} code link looks invalid.`);
      }
    });
    return { status: warnings.length > 0 ? 'attention' : 'done', warnings };
  }

  if (key === 'education') {
    if (doc.education.length === 0) return { status: 'empty', warnings: ['Add at least one education entry.'] };
    doc.education.forEach((edu, i) => {
      if (!edu.degree.trim() || !edu.institution.trim()) {
        warnings.push(`Education #${i + 1} needs Degree and College/School.`);
      }
      if (!edu.dates.trim()) warnings.push(`Education #${i + 1} is missing dates.`);
    });
    return { status: warnings.length > 0 ? 'attention' : 'done', warnings };
  }

  if (key === 'skills') {
    if (doc.skills.length === 0) return { status: 'empty', warnings: ['Add at least 3–5 skills.'] };
    if (doc.skills.length < 3) warnings.push('Add a few more skills for stronger ATS matching.');
    return { status: warnings.length > 0 ? 'attention' : 'done', warnings };
  }

  if (key === 'certifications') {
    const count = doc.certificationItems?.length || doc.certifications.length;
    return { status: count > 0 ? 'done' : 'empty', warnings };
  }

  if (key === 'achievements') {
    const count =
      (doc.achievementItems?.length || doc.achievements.length) +
      (doc.extraSections?.languages?.length || 0) +
      (doc.extraSections?.volunteering?.length || 0) +
      (doc.extraSections?.publications?.length || 0) +
      (doc.extraSections?.positions?.length || 0) +
      (doc.extraSections?.custom?.length || 0);
    return { status: count > 0 ? 'done' : 'empty', warnings };
  }

  return { status: 'empty', warnings };
}

export function extractResumeMentionedSkills(doc: ResumeDocument): string[] {
  const corpus = [
    doc.summary,
    ...doc.experience.flatMap((e) => [e.role, ...e.bullets, ...(e.technologies ?? [])]),
    ...doc.projects.flatMap((p) => [p.name, p.description, ...p.tech, ...p.bullets]),
    ...doc.education.flatMap((ed) => ed.coursework ?? []),
  ]
    .join(' ')
    .toLowerCase();

  const candidates = [
    'TypeScript',
    'JavaScript',
    'Python',
    'Java',
    'C++',
    'Go',
    'React',
    'Next.js',
    'Node.js',
    'Express',
    'FastAPI',
    'PostgreSQL',
    'MongoDB',
    'Redis',
    'Docker',
    'Kubernetes',
    'AWS',
    'GCP',
    'Tailwind CSS',
    'GraphQL',
    'Git',
    'CI/CD',
    'Supabase',
    'Firebase',
  ];

  const existing = new Set(doc.skills.map((s) => s.toLowerCase()));
  return candidates.filter((skill) => {
    if (existing.has(skill.toLowerCase())) return false;
    const escaped = skill.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(?<![a-z0-9])${escaped}(?![a-z0-9])`, 'i').test(corpus);
  });
}

export function moveArrayItem<T>(arr: T[], fromIdx: number, toIdx: number): T[] {
  if (toIdx < 0 || toIdx >= arr.length || fromIdx === toIdx) return arr;
  const copy = [...arr];
  const [item] = copy.splice(fromIdx, 1);
  copy.splice(toIdx, 0, item);
  return copy;
}
