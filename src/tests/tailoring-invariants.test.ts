import { describe, expect, it } from 'vitest';
import {
  isGenericSkillPhrase,
  normalizeResume,
  reorderResumeForJd,
} from '../../packages/shared/src';
import { evaluateCandidateJobMatch } from '../../packages/intelligence/src/matching';
import { normalizeAndValidateCandidateProfile } from '../../packages/intelligence/src/candidate';
import {
  validateRefinedOption,
  validateTailoringDiff,
} from '../../packages/intelligence/src/tailoring/factGuard';
import { buildRoleAngleFallbackDiffs } from '../../packages/intelligence/src/tailoring/generateDiffs';
import { gapBulletOptions } from '../../packages/match-core/src';
import {
  fitResumeToPages as fitPdfPages,
  resolveVerifiedBulletSectionPath as resolvePath,
} from '../../packages/pdf/src';

const SAMPLE_RESUME_FIXTURE = {
  basics: {
    name: 'Sample Candidate',
    title: 'Full-Stack Developer',
    email: 'sample@example.com',
    phone: '+91 98765 43210',
    location: 'Bengaluru, India',
    linkedin: 'linkedin.com/in/sample-candidate',
    github: 'github.com/sample-candidate',
  },
  summary:
    'Full-stack developer building responsive web applications with React, Next.js, TypeScript, and PostgreSQL.',
  skills: [
    'TypeScript',
    'JavaScript',
    'Python',
    'React',
    'Next.js',
    'Tailwind CSS',
    'PostgreSQL',
    'Supabase (Auth, Row-Level Security)',
    'REST APIs',
    'Git',
    'Vercel',
  ],
  experience: [
    {
      role: 'Full-Stack Developer Intern',
      company: 'Example Web Labs',
      dates: 'May 2025 – Aug 2025',
      bullets: [
        'Built responsive client web applications in React and TypeScript with Supabase authentication.',
        'Developed automated Playwright end-to-end checks for login and export flows.',
      ],
    },
  ],
  projects: [
    {
      name: 'Resume Studio',
      tech: ['Next.js', 'TypeScript', 'Supabase'],
      dates: '2025',
      bullets: [
        'Engineered a fact-locked tailoring pipeline with deterministic keyword matching.',
        'Implemented single-page A4 PDF export matching the live browser preview.',
      ],
    },
    {
      name: 'Inventory Tracker',
      tech: ['React', 'PostgreSQL', 'REST APIs'],
      dates: '2024',
      bullets: [
        'Built real-time stock management workflows with row-level security policies.',
      ],
    },
  ],
  education: [
    {
      degree: 'B.Tech',
      branch: 'Computer Science',
      institution: 'Example Institute of Technology',
      dates: '2022 – 2026',
      score: '8.4',
      scoreType: 'CGPA',
    },
  ],
  achievements: ['Finalist in Regional Web Hackathon (2025).'],
};

describe('Tailoring Pass 1 Invariants', () => {
  it('1. enforces 5-pass normalizeResume idempotency', () => {
    const first = normalizeResume(SAMPLE_RESUME_FIXTURE);
    let current = first;
    for (let i = 0; i < 5; i++) {
      current = normalizeResume(current);
    }
    expect(current).toEqual(first);
  });

  it('2. has zero unbalanced parens and zero repeated/inner-leaked skills', () => {
    const doc = normalizeResume({
      skills: [
        'PostgreSQL',
        'Supabase',
        'Supabase (Auth, Row-Level Security)',
        'Auth',
        'Row-Level Security',
        'Ollama (qwen2.5:3b)',
      ],
    });
    for (const s of doc.skills) {
      const opens = (s.match(/\(/g) ?? []).length;
      const closes = (s.match(/\)/g) ?? []).length;
      expect(opens).toBe(closes);
    }
    expect(doc.skills).toEqual([
      'PostgreSQL',
      'Supabase (Auth, Row-Level Security)',
      'Ollama (qwen2.5:3b)',
    ]);
  });

  it('3. keeps requirement buckets mutually exclusive and applies one-way SQL/Databases implications', () => {
    const profile = normalizeAndValidateCandidateProfile({
      full_name: 'Aman',
      email: 'a@b.com',
      phone: '+91 9999999999',
      location: 'Kochi',
      summary: 'Backend developer working with PostgreSQL and TypeScript.',
      skills: ['PostgreSQL', 'TypeScript', 'GitHub'],
      experience: [
        {
          role: 'Developer',
          company: 'Aura Web Labs',
          duration: '2025 – Present',
          bullets: ['Built relational schemas in PostgreSQL and TypeScript.'],
        },
      ],
      projects: [],
      education: [],
    });
    const analysis = evaluateCandidateJobMatch({
      profile,
      jobSpec: {
        company_name: 'FinLedger',
        role_title: 'Backend Engineer',
        location: 'Kochi',
        experience_range: '0-2 years',
        required_skills: ['SQL', 'Databases', 'PostgreSQL', 'Docker'],
        preferred_skills: ['Git'],
        hard_constraints: {},
        responsibilities: [],
        evidence_excerpts: [],
        extraction_quality: { confidence: 'high', missing_fields: [] },
      },
    });

    const matchedSet = new Set(analysis.matched_required.map((s: string) => s.toLowerCase()));
    const framingSet = new Set(analysis.framing_gaps.map((s: string) => s.toLowerCase()));
    const trueGapSet = new Set(analysis.true_gaps.map((s: string) => s.toLowerCase()));

    for (const s of framingSet) {
      expect(matchedSet.has(s)).toBe(false);
    }
    for (const s of trueGapSet) {
      expect(matchedSet.has(s)).toBe(false);
      expect(framingSet.has(s)).toBe(false);
    }
    expect(trueGapSet.has('sql')).toBe(false);
    expect(trueGapSet.has('databases')).toBe(false);
    expect(trueGapSet.has('docker')).toBe(true);
  });

  it('4. blocks metric erosion (15+ -> multiple) and malformed text in FactGuard V2', () => {
    const profile = {
      experience: [
        {
          role: 'Developer',
          company: 'Aura Web Labs',
          bullets: ['Engineered and deployed 15+ custom web applications for international clients.'],
        },
      ],
    };
    const eroded = validateTailoringDiff(
      {
        section_path: 'experience[0].bullets[0]',
        original_text: 'Engineered and deployed 15+ custom web applications for international clients.',
        proposed_text: 'Engineered and deployed multiple custom web applications for international clients.',
        canonical_evidence: 'Engineered and deployed 15+ custom web applications',
      },
      profile
    );
    expect(eroded.valid).toBe(false);
    expect(eroded.reasons).toContain('metric_erosion');

    const refinedEroded = validateRefinedOption(
      { rewritten_text: 'Delivered multiple web apps.' },
      'Engineered 15+ custom web applications.',
      []
    );
    expect(refinedEroded.valid).toBe(false);
    expect(refinedEroded.reasons).toContain('metric_erosion');
  });

  it('5. blocks generic JD category nouns from entering skills', () => {
    expect(isGenericSkillPhrase('Databases')).toBe(true);
    expect(isGenericSkillPhrase('Cloud storage')).toBe(true);
    expect(isGenericSkillPhrase('Responsive UI engineering')).toBe(true);
    expect(isGenericSkillPhrase('PostgreSQL')).toBe(false);
  });

  it('6. prevents duplicate "project project" and never routes Personal Project into experience[]', () => {
    const opts = gapBulletOptions({
      skill: 'LLM integration',
      itemName: 'Personal Project',
      itemKind: 'project',
      use: 'built',
    });
    expect(opts[0]).toBe('Built the Personal Project using LLM integration.');
    const doc = normalizeResume({
      experience: [{ role: 'Developer', company: 'Aura Web Labs', bullets: ['Built apps'] }],
      projects: [{ name: 'Trace', bullets: ['Built AI tailoring'] }],
    });
    expect(resolvePath(doc, 'Personal Project')).toBe('projects[0].bullets[1]');
  });

  it('7. fits real sample resume onto exactly 1 A4 page', async () => {
    const doc = normalizeResume(SAMPLE_RESUME_FIXTURE);
    const fit = await fitPdfPages(doc, 1);
    expect(fit.pageCount).toBe(1);
    expect(fit.overflow).toBe(false);
  });

  it('8. deterministically reorders projects by JD overlap and uses honest low-coverage headline', () => {
    const doc = normalizeResume({
      projects: [
        { name: 'Smart Floor Inventory', tech: ['Next.js', 'PostgreSQL'], bullets: ['Inventory app'] },
        { name: 'Startup Job Scout', tech: ['Python', 'Ollama', 'Playwright'], bullets: ['Local AI pipeline'] },
      ],
    });
    const reordered = reorderResumeForJd(doc, ['Python', 'Ollama', 'Playwright']);
    expect(reordered.projects[0].name).toBe('Startup Job Scout');

    const lowMatchDiffs = buildRoleAngleFallbackDiffs(
      { basics: { title: 'Full-Stack AI Engineer' }, summary: 'Built Python apps.', skills: ['Python'] },
      { role_title: 'Junior Cloud Engineer' },
      [],
      ['Python'],
      new Set(),
      16
    );
    const titleDiff = lowMatchDiffs.find(
      (d: { section_path: string; proposed_text: string }) => d.section_path === 'basics.title'
    );
    expect(titleDiff).toBeDefined();
    expect(titleDiff?.proposed_text).not.toMatch(/Junior Cloud Engineer/i);
    expect(titleDiff?.proposed_text).toContain('Software Developer');
  });
});
