import {
  categorizeSkills,
  normalizeSkillEntry,
  type ResumeDocument,
  type SkillCategoryKey,
} from '@/lib/schemas';
import type { ResumeLike } from '@trace/match-core';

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

export function toMatchCoreResume(doc: ResumeDocument): ResumeLike {
  return {
    summary: doc.summary,
    skills: doc.skills,
    experience: doc.experience.map((e) => ({
      role: e.role,
      company: e.company,
      dates: e.dates,
      bullets: e.bullets,
    })),
    projects: doc.projects.map((p) => ({
      name: p.name,
      tech: p.tech,
      dates: p.dates,
      bullets: p.bullets,
    })),
  };
}

export function getTailoringReadiness(doc: ResumeDocument): {
  ready: boolean;
  missing: Array<{ label: string; section: BuilderSectionKey }>;
} {
  const missing: Array<{ label: string; section: BuilderSectionKey }> = [];

  if (!doc.basics.name.trim()) {
    missing.push({ label: 'Full name', section: 'basics' });
  }
  if (!doc.basics.email.trim() || !isValidEmailFormat(doc.basics.email)) {
    missing.push({ label: 'Valid email', section: 'basics' });
  }
  if (!doc.basics.phone.trim()) {
    missing.push({ label: 'Phone number', section: 'basics' });
  }
  if (!doc.education.some((e) => e.degree.trim() && e.institution.trim())) {
    missing.push({ label: 'Education (degree & college)', section: 'education' });
  }
  const hasProjectBullet = doc.projects.some(
    (p) => p.name.trim() && p.bullets.some((b) => b.trim().length > 0)
  );
  const hasExpBullet = doc.experience.some(
    (e) => (e.role.trim() || e.company.trim()) && e.bullets.some((b) => b.trim().length > 0)
  );
  if (!hasProjectBullet && !hasExpBullet) {
    missing.push({ label: 'At least 1 project or experience bullet', section: 'projects' });
  }

  return { ready: missing.length === 0, missing };
}

export function getStudioCompleteness(doc: ResumeDocument): {
  doneCount: number;
  totalCount: number;
  items: Array<{ id: string; label: string; done: boolean; section: BuilderSectionKey }>;
} {
  const hasBasics =
    Boolean(doc.basics.name.trim()) &&
    Boolean(doc.basics.email.trim()) &&
    isValidEmailFormat(doc.basics.email) &&
    Boolean(doc.basics.phone.trim());
  const hasHeadlineOrLink =
    Boolean(doc.basics.title.trim()) ||
    Boolean(doc.basics.linkedin.trim()) ||
    Boolean(doc.basics.github.trim()) ||
    Boolean(doc.basics.portfolio.trim());
  const hasEdu = doc.education.some((e) => e.degree.trim() && e.institution.trim());
  const hasProjectOrExp =
    doc.projects.some((p) => p.name.trim() && p.bullets.some((b) => b.trim())) ||
    doc.experience.some((e) => (e.role.trim() || e.company.trim()) && e.bullets.some((b) => b.trim()));
  const hasSkills = doc.skills.length >= 3;
  const hasSummary = doc.summary.trim().length >= 20;

  const items: Array<{ id: string; label: string; done: boolean; section: BuilderSectionKey }> = [
    { id: 'basics', label: 'Profile basics (name, email, phone)', done: hasBasics, section: 'basics' },
    { id: 'links', label: 'Headline or links added', done: hasHeadlineOrLink, section: 'basics' },
    { id: 'education', label: 'Education added', done: hasEdu, section: 'education' },
    { id: 'projects', label: 'At least 1 Project or Experience', done: hasProjectOrExp, section: 'projects' },
    { id: 'skills', label: '3+ Skills listed', done: hasSkills, section: 'skills' },
    { id: 'summary', label: 'Summary ready', done: hasSummary, section: 'summary' },
  ];

  return {
    doneCount: items.filter((i) => i.done).length,
    totalCount: items.length,
    items,
  };
}

export function mergeToolsIntoSkills(
  doc: ResumeDocument,
  rawTools: string[]
): Pick<ResumeDocument, 'skills' | 'skillGroups'> {
  const groups = categorizeSkills(doc.skills, doc.skillGroups);
  const nextSkills = [...doc.skills];
  const nextGroups: Record<SkillCategoryKey, string[]> = {
    languages: [...groups.languages],
    frameworks: [...groups.frameworks],
    databases: [...groups.databases],
    ai: [...groups.ai],
    tools: [...groups.tools],
    other: [...groups.other],
  };

  for (const token of rawTools) {
    const trimmed = token.trim();
    if (!trimmed) continue;
    const { skill, category } = normalizeSkillEntry(trimmed);
    if (!skill) continue;
    if (nextSkills.some((s) => s.toLowerCase() === skill.toLowerCase())) continue;
    nextSkills.push(skill);
    nextGroups[category].push(skill);
  }

  return { skills: nextSkills, skillGroups: nextGroups };
}
