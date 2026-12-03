export type LintSeverity = 'warning' | 'info';

export interface AtsLintIssue {
  id: string;
  section: 'contact' | 'summary' | 'experience' | 'projects' | 'skills' | 'layout';
  severity: LintSeverity;
  message: string;
  suggestion?: string;
}

export interface ResumeLintInput {
  github?: string;
  summary?: string;
  skills?: string[];
  experiences?: Array<{
    company?: string;
    role?: string;
    startDate?: string;
    endDate?: string;
    bullets?: string[];
  }>;
  projects?: Array<{
    title?: string;
    tech?: string;
    description?: string;
    result?: string;
    link?: string;
  }>;
}

const PASSIVE_PHRASES: Array<{ pattern: RegExp; label: string }> = [
  { pattern: /\bworked on\b/i, label: 'Worked on' },
  { pattern: /\bresponsible for\b/i, label: 'Responsible for' },
  { pattern: /\bhelped with\b/i, label: 'Helped with' },
  { pattern: /\bassisted with\b/i, label: 'Assisted with' },
];

const GENERIC_BUZZWORDS = [
  'hardworking',
  'team player',
  'challenging role',
  'self-motivated',
  'fast learner',
];

const DATE_PATTERN = /\b(0?[1-9]|1[0-2])\/\d{4}\b|\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d{4}\b|\bpresent\b/i;

export function runAtsResumeLint(input: ResumeLintInput): AtsLintIssue[] {
  const issues: AtsLintIssue[] = [];

  // 1. Missing GitHub / portfolio link
  if (!input.github || !input.github.trim()) {
    issues.push({
      id: 'missing-github',
      section: 'contact',
      severity: 'warning',
      message: 'Missing GitHub or portfolio link.',
      suggestion: 'Add a clickable https://github.com/username link for technical proof of work.',
    });
  }

  // 2. Generic summary buzzwords
  if (input.summary && input.summary.trim()) {
    const lowerSummary = input.summary.toLowerCase();
    const foundBuzzwords = GENERIC_BUZZWORDS.filter((b) => lowerSummary.includes(b));
    if (foundBuzzwords.length > 0) {
      issues.push({
        id: 'generic-summary',
        section: 'summary',
        severity: 'warning',
        message: `Summary contains generic buzzwords: ${foundBuzzwords.join(', ')}.`,
        suggestion: 'Replace with role target, core stack, and 1 concrete proof point.',
      });
    }
  }

  // 3. Experience: passive phrases & missing dates
  const allBulletTexts: string[] = [];
  (input.experiences ?? []).forEach((exp, idx) => {
    if (exp.company || exp.role) {
      const hasStart = exp.startDate && DATE_PATTERN.test(exp.startDate);
      const hasEnd = exp.endDate && DATE_PATTERN.test(exp.endDate);
      if (!hasStart || !hasEnd) {
        issues.push({
          id: `exp-date-${idx}`,
          section: 'experience',
          severity: 'warning',
          message: `Experience "${exp.role || exp.company || `#${idx + 1}`}" is missing MM/YYYY or Month YYYY dates.`,
          suggestion: 'Use consistent MM/YYYY or Month YYYY dates so ATS parsers calculate tenure.',
        });
      }
    }

    (exp.bullets ?? []).forEach((bullet, bIdx) => {
      if (!bullet.trim()) return;
      allBulletTexts.push(bullet);
      for (const { pattern, label } of PASSIVE_PHRASES) {
        if (pattern.test(bullet)) {
          issues.push({
            id: `exp-passive-${idx}-${bIdx}`,
            section: 'experience',
            severity: 'warning',
            message: `Passive phrase "${label}" in experience bullet.`,
            suggestion: 'Start with an active verb like Built, Implemented, Reduced, or Automated.',
          });
          break;
        }
      }
    });
  });

  // 4. Projects: passive phrases & tech parity with Skills
  const normalizedSkills = new Set(
    (input.skills ?? []).map((s) => s.toLowerCase().trim()).filter(Boolean)
  );
  const missingFromSkills = new Set<string>();

  (input.projects ?? []).forEach((proj, idx) => {
    const text = [proj.description ?? '', proj.result ?? ''].join(' ').trim();
    if (text) {
      allBulletTexts.push(text);
      for (const { pattern, label } of PASSIVE_PHRASES) {
        if (pattern.test(text)) {
          issues.push({
            id: `proj-passive-${idx}`,
            section: 'projects',
            severity: 'warning',
            message: `Passive phrase "${label}" in project "${proj.title || `#${idx + 1}`}".`,
            suggestion: 'Use an active verb like Built, Implemented, Reduced, or Automated.',
          });
          break;
        }
      }
    }

    if (proj.tech) {
      proj.tech
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean)
        .forEach((tool) => {
          if (normalizedSkills.size > 0 && !normalizedSkills.has(tool.toLowerCase())) {
            missingFromSkills.add(tool);
          }
        });
    }
  });

  if (missingFromSkills.size > 0) {
    issues.push({
      id: 'skills-parity',
      section: 'skills',
      severity: 'info',
      message: `Tools used in projects missing from Technical Skills: ${Array.from(missingFromSkills).join(', ')}.`,
      suggestion: 'Add them to Technical Skills for 100% ATS keyword parity.',
    });
  }

  // 5. 1-page A4 word-count cap (> 520 words)
  const totalWords = [
    input.summary ?? '',
    ...(input.skills ?? []),
    ...allBulletTexts,
  ]
    .join(' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;

  if (totalWords > 520) {
    issues.push({
      id: 'page-overflow',
      section: 'layout',
      severity: 'warning',
      message: `Resume body is ${totalWords} words (exceeds 520-word 1-page A4 target).`,
      suggestion: 'Trim older or redundant bullets to keep a crisp 1-page fresher layout.',
    });
  }

  return issues;
}

export interface DiagnosticCard {
  id: string;
  title: string;
  status: 'critical' | 'warning' | 'passed';
  offendingSnippets: string[];
  whyItMatters: string;
  fixAction: string;
}

export function buildAtsDiagnosticCards(
  summary: string,
  bullets: string[],
  sections: {
    hasContact: boolean;
    hasSkills: boolean;
    hasExperienceOrProjects: boolean;
    hasEducation: boolean;
  }
): DiagnosticCard[] {
  const cards: DiagnosticCard[] = [];

  // 1. Long / Complex Sentences (> 24 words)
  const allSentences = [
    ...summary.split(/[.!?]+(?:\s+|$)/).map((s) => s.trim()).filter(Boolean),
    ...bullets,
  ];
  const longSentences = allSentences.filter(
    (s) => s.split(/\s+/).filter(Boolean).length > 24
  );

  cards.push({
    id: 'sentence-length',
    title: longSentences.length > 0 ? 'Complex & Lengthy Sentences Detected' : 'Concise Sentence Length',
    status: longSentences.length > 0 ? 'critical' : 'passed',
    offendingSnippets: longSentences,
    whyItMatters: 'Recruiters scan resumes in seconds; sentences over 24 words hide key stack keywords.',
    fixAction: 'Split long bullets into two crisp lines (12–20 words each).',
  });

  // 2. Quantified Metrics Check (Target: >= 3 bullets with numbers/scale)
  const metricRegex = /\b\d+(\.\d+)?(\+|%|x|ms|s|k|M)?\b/i;
  const quantifiedBullets = bullets.filter((b) => metricRegex.test(b));

  cards.push({
    id: 'quantified-metrics',
    title:
      quantifiedBullets.length < 3
        ? `Low Metric Density (${quantifiedBullets.length} quantified bullets)`
        : `Strong Metric Density (${quantifiedBullets.length} quantified bullets)`,
    status: quantifiedBullets.length === 0 ? 'critical' : quantifiedBullets.length < 3 ? 'warning' : 'passed',
    offendingSnippets: quantifiedBullets,
    whyItMatters: 'Concrete numbers (users, clients, latency, test counts) prove real-world delivery.',
    fixAction: 'Add truthful counts, latency gains, or user/branch scale to at least 3 bullets.',
  });

  // 3. Essential Sections Audit
  const missingSections = [
    !sections.hasContact && 'Contact (Email, Phone, GitHub/LinkedIn)',
    !sections.hasSkills && 'Technical Skills',
    !sections.hasExperienceOrProjects && 'Projects or Experience',
    !sections.hasEducation && 'Education & Graduation Year',
  ].filter(Boolean) as string[];

  cards.push({
    id: 'essential-sections',
    title: missingSections.length === 0 ? 'All Essential ATS Sections Detected' : 'Missing Essential Sections',
    status: missingSections.length > 0 ? 'critical' : 'passed',
    offendingSnippets: missingSections,
    whyItMatters: 'Automated parsers and Indian campus eligibility filters require standard section headers.',
    fixAction: 'Complete the flagged sections in the left accordion editor.',
  });

  return cards;
}
