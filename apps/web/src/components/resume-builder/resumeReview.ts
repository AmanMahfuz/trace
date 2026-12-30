import type { ResumeDocument } from '@/lib/schemas';
import { checkResumeTruth } from '@trace/match-core';
import { toMatchCoreResume, type BuilderSectionKey } from './sectionHelpers';

export type RoleTrackKey = 'fullstack' | 'backend' | 'frontend' | 'ai' | 'mobile';

export const ROLE_TRACKS: Array<{ key: RoleTrackKey; label: string }> = [
  { key: 'fullstack', label: 'Full-Stack' },
  { key: 'backend', label: 'Backend' },
  { key: 'frontend', label: 'Frontend' },
  { key: 'ai', label: 'AI / ML' },
  { key: 'mobile', label: 'Mobile' },
];

export interface ResumeReviewItem {
  id: string;
  severity: 'high' | 'medium' | 'tip';
  section: BuilderSectionKey;
  title: string;
  detail: string;
  ctaLabel: string;
}

const WEAK_OPENER_RE = /^(?:worked on|helped(?: with| to)?|assisted(?: in| with| to)?|responsible for|made|used)\b/i;

const TRACK_KEYWORDS: Record<RoleTrackKey, string[]> = {
  fullstack: [
    'typescript',
    'javascript',
    'react',
    'next.js',
    'nextjs',
    'node.js',
    'nodejs',
    'postgresql',
    'postgres',
    'supabase',
    'rest',
    'api',
    'graphql',
    'prisma',
    'tailwind',
    'docker',
    'python',
  ],
  backend: [
    'python',
    'go',
    'java',
    'node.js',
    'nodejs',
    'fastapi',
    'django',
    'flask',
    'express',
    'postgresql',
    'postgres',
    'mysql',
    'mongodb',
    'redis',
    'sql',
    'supabase',
    'rest',
    'api',
    'grpc',
    'docker',
    'kubernetes',
    'queue',
    'microservice',
    'ci/cd',
    'aws',
  ],
  frontend: [
    'react',
    'next.js',
    'nextjs',
    'typescript',
    'javascript',
    'html',
    'css',
    'tailwind',
    'vite',
    'vue',
    'angular',
    'redux',
    'zustand',
    'playwright',
    'cypress',
    'accessibility',
    'ui',
    'ux',
    'figma',
    'responsive',
    'animation',
  ],
  ai: [
    'python',
    'llm',
    'ai',
    'ml',
    'machine learning',
    'rag',
    'embedding',
    'vector',
    'gemini',
    'openai',
    'claude',
    'ollama',
    'langchain',
    'prompt',
    'evaluation',
    'pytorch',
    'tensorflow',
    'transformers',
    'agent',
    'nlp',
    'fastapi',
    'data',
  ],
  mobile: [
    'react native',
    'expo',
    'flutter',
    'dart',
    'swift',
    'kotlin',
    'android',
    'ios',
    'mobile',
    'firebase',
    'sqlite',
    'typescript',
    'offline',
    'push notification',
  ],
};

function wordCount(text: string): number {
  return text
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
}

function firstWord(text: string): string {
  const match = text.trim().match(/^([a-zA-Z]+)/);
  return match ? match[1].toLowerCase() : '';
}

export function reviewResumeWithoutJd(
  doc: ResumeDocument,
  pdfPageWarning?: string | null
): ResumeReviewItem[] {
  const items: ResumeReviewItem[] = [];

  if (pdfPageWarning) {
    items.push({
      id: 'page-overflow',
      severity: 'high',
      section: 'basics',
      title: 'Fits onto more than 1 page',
      detail: pdfPageWarning,
      ctaLabel: 'Adjust layout',
    });
  }

  const truthFlags = checkResumeTruth(toMatchCoreResume(doc));
  for (const flag of truthFlags) {
    if (flag.severity === 'critical' || flag.severity === 'warning') {
      const lowerWhere = (flag.where || '').toLowerCase();
      const section: BuilderSectionKey = lowerWhere.includes('skill')
        ? 'skills'
        : lowerWhere.includes('edu')
          ? 'education'
          : lowerWhere.includes('exp')
            ? 'experience'
            : lowerWhere.includes('proj')
              ? 'projects'
              : 'basics';
      items.push({
        id: `truth-${flag.code}-${flag.where}`,
        severity: 'high',
        section,
        title: flag.where ? `Truth check: ${flag.where}` : 'Truth check',
        detail: flag.message,
        ctaLabel: 'Review',
      });
    }
  }

  const missingBasics: string[] = [];
  if (!doc.basics.title?.trim()) missingBasics.push('headline');
  if (!doc.basics.links || doc.basics.links.filter(Boolean).length === 0) {
    missingBasics.push('LinkedIn/GitHub link');
  }
  if (missingBasics.length > 0) {
    items.push({
      id: 'missing-basics',
      severity: 'high',
      section: 'basics',
      title: `Add ${missingBasics.join(' and ')}`,
      detail: 'Recruiters scan the top header first for your target identity and proof links.',
      ctaLabel: 'Edit Profile',
    });
  }

  if (doc.projects.length === 0 && doc.experience.length === 0) {
    items.push({
      id: 'no-work-proof',
      severity: 'high',
      section: 'projects',
      title: 'Add at least 1 project or experience',
      detail: 'Skills without a project or job showing how you used them look unproven.',
      ctaLabel: 'Add project',
    });
  }

  const allBullets: Array<{ section: BuilderSectionKey; text: string }> = [
    ...doc.projects.flatMap((p) => p.bullets.map((text) => ({ section: 'projects' as const, text }))),
    ...doc.experience.flatMap((e) =>
      e.bullets.map((text) => ({ section: 'experience' as const, text }))
    ),
  ].filter((b) => b.text.trim().length > 0);

  const thinBullets = allBullets.filter(
    (b) => wordCount(b.text) < 7 || b.text.trim().length < 42
  );
  if (thinBullets.length > 0) {
    items.push({
      id: 'thin-bullets',
      severity: 'medium',
      section: thinBullets[0].section,
      title: `${thinBullets.length} short bullet${thinBullets.length === 1 ? '' : 's'} could be richer`,
      detail: 'Explain what you built, which tool you used, and who used it (no fake numbers).',
      ctaLabel: 'Strengthen',
    });
  }

  const weakBullets = allBullets.filter((b) => WEAK_OPENER_RE.test(b.text.trim()));
  if (weakBullets.length > 0) {
    items.push({
      id: 'weak-openers',
      severity: 'medium',
      section: weakBullets[0].section,
      title: `${weakBullets.length} bullet${weakBullets.length === 1 ? '' : 's'} start with a weak opener`,
      detail: 'Replace "Worked on / Helped / Used" with a direct action verb describing your work.',
      ctaLabel: 'Tighten verbs',
    });
  }

  const verbCounts = new Map<string, { count: number; section: BuilderSectionKey }>();
  for (const b of allBullets) {
    const v = firstWord(b.text);
    if (!v) continue;
    const prev = verbCounts.get(v);
    verbCounts.set(v, {
      count: (prev?.count ?? 0) + 1,
      section: prev?.section ?? b.section,
    });
  }
  const repeatedVerb = Array.from(verbCounts.entries()).find(([, info]) => info.count >= 3);
  if (repeatedVerb) {
    const [verb, info] = repeatedVerb;
    const displayVerb = verb.charAt(0).toUpperCase() + verb.slice(1);
    items.push({
      id: 'repeated-verb',
      severity: 'medium',
      section: info.section,
      title: `"${displayVerb}" opens ${info.count} bullets`,
      detail: 'Vary your action verbs so each bullet highlights a distinct contribution.',
      ctaLabel: 'Edit bullets',
    });
  }

  const eduMissingDates = doc.education.some((e) => (e.degree || e.institution) && !e.dates?.trim());
  const expMissingDates = doc.experience.some((e) => (e.role || e.company) && !e.dates?.trim());
  if (eduMissingDates) {
    items.push({
      id: 'edu-missing-dates',
      severity: 'medium',
      section: 'education',
      title: 'Education dates missing',
      detail: 'Add graduation year or date range (e.g. 2021 – 2025) so screening stays clear.',
      ctaLabel: 'Add dates',
    });
  }
  if (expMissingDates) {
    items.push({
      id: 'exp-missing-dates',
      severity: 'medium',
      section: 'experience',
      title: 'Experience dates missing',
      detail: 'Add start and end dates for each role or internship.',
      ctaLabel: 'Add dates',
    });
  }

  const listedOnlyFlag = truthFlags.find((f) => f.code === 'listed_only_skills');
  if (listedOnlyFlag) {
    items.push({
      id: 'listed-only-skills',
      severity: 'medium',
      section: 'skills',
      title: 'Some skills have no project proof yet',
      detail: listedOnlyFlag.message,
      ctaLabel: 'Review Skills',
    });
  }

  const summaryLen = doc.summary.trim().length;
  if (summaryLen === 0) {
    items.push({
      id: 'summary-missing',
      severity: 'tip',
      section: 'summary',
      title: 'Add a 2-sentence summary',
      detail: 'Use "Write for me (facts only)" to generate a concise intro from your profile.',
      ctaLabel: 'Write summary',
    });
  } else if (summaryLen < 120 || summaryLen > 480) {
    items.push({
      id: 'summary-length',
      severity: 'tip',
      section: 'summary',
      title: summaryLen < 120 ? 'Summary is very brief' : 'Summary is quite long',
      detail: `Currently ${summaryLen} chars — aiming for 150–400 chars keeps the top fold scannable.`,
      ctaLabel: 'Edit summary',
    });
  }

  const projectsMissingTech = doc.projects.filter(
    (p) => p.name.trim().length > 0 && p.tech.filter(Boolean).length === 0
  );
  if (projectsMissingTech.length > 0) {
    items.push({
      id: 'projects-no-tech',
      severity: 'tip',
      section: 'projects',
      title: `${projectsMissingTech.length} project${projectsMissingTech.length === 1 ? '' : 's'} missing tech tags`,
      detail: 'Add the tools you actually used so ATS parsers and recruiters spot your stack.',
      ctaLabel: 'Add tools',
    });
  }

  const hasNumber = allBullets.some((b) => /\d/.test(b.text));
  if (allBullets.length > 0 && !hasNumber) {
    items.push({
      id: 'no-outcomes',
      severity: 'tip',
      section: 'projects',
      title: 'No measurable details yet',
      detail: 'If you know a real count or scope (endpoints, users, tests), add it — never invent numbers.',
      ctaLabel: 'Review bullets',
    });
  }

  const rank: Record<ResumeReviewItem['severity'], number> = { high: 0, medium: 1, tip: 2 };
  return items.sort((a, b) => rank[a.severity] - rank[b.severity]);
}

function scoreTextForTrack(text: string, keywords: string[]): number {
  const lower = text.toLowerCase();
  let score = 0;
  for (const kw of keywords) {
    const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (new RegExp(`(?<![a-z0-9])${escaped}(?![a-z0-9])`, 'i').test(lower)) {
      score += 1;
    }
  }
  return score;
}

export function reorderResumeForTrack(doc: ResumeDocument, track: RoleTrackKey): ResumeDocument {
  const keywords = TRACK_KEYWORDS[track];

  const sortedSkills = doc.skills
    .map((skill, idx) => ({ skill, idx, score: scoreTextForTrack(skill, keywords) }))
    .sort((a, b) => b.score - a.score || a.idx - b.idx)
    .map((x) => x.skill);

  const sortedProjects = doc.projects
    .map((proj, idx) => ({
      proj,
      idx,
      score: scoreTextForTrack(
        [proj.name, proj.description, proj.tech.join(' '), proj.bullets.join(' ')].join(' '),
        keywords
      ),
    }))
    .sort((a, b) => b.score - a.score || a.idx - b.idx)
    .map((x) => x.proj);

  const sortedExperience = doc.experience
    .map((exp, idx) => ({
      exp,
      idx,
      score: scoreTextForTrack(
        [exp.role, exp.company, exp.technologies.join(' '), exp.bullets.join(' ')].join(' '),
        keywords
      ),
    }))
    .sort((a, b) => b.score - a.score || a.idx - b.idx)
    .map((x) => x.exp);

  return {
    ...doc,
    skills: sortedSkills,
    projects: sortedProjects,
    experience: sortedExperience,
  };
}
