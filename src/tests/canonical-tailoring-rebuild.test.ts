import { describe, expect, it } from 'vitest';
import {
  applyAcceptedTailoring,
  matchRequirement,
  normalizeResume,
  splitCompoundRequirement,
} from '@/lib/schemas';
import {
  auditResumeAgainstJd,
  synthesizeHonestHeadline,
} from '../../packages/intelligence/src/tailoring/auditResumeLines';
import { validateTailoringDiff } from '@/lib/tailoring/factGuard';
import { buildRoleAngleFallbackDiffs } from '@/lib/tailoring/generateDiffs';
import { fitResumeToPages } from '@trace/pdf';

const AMAN_SNAPSHOT = {
  basics: {
    name: 'Aman Mahfuz K Z',
    title: 'Full-Stack AI Engineer',
    email: 'amanmahfuzkz@gmail.com',
    phone: '+91 6282410657',
    location: 'Kochi, Kerala, India',
    linkedin: 'https://linkedin.com/in/aman-mahfuz',
    github: 'https://github.com/Aman Mahfuz',
    portfolio: 'https://amanmahfuz.netlify.app',
  },
  summary:
    'Full-Stack Developer building responsive web applications in React, TypeScript, Next.js, Tailwind CSS and Vite, with Supabase and PostgreSQL behind them. Ships fast, accessible interfaces — including a mobile app animated smoothly on low-end Android devices.',
  skills: [
    'TypeScript',
    'JavaScript',
    'Python',
    'React',
    'Next.js',
    'Node.js',
    'Tailwind CSS',
    'PostgreSQL',
    'Supabase (Auth, Row-Level Security)',
    'Vercel',
    'Git',
    'GitHub',
    'Playwright',
    'WordPress',
    'Chrome Extensions',
    'DDGS',
    'Netlify',
    'HTML5/CSS3',
    'REST APIs',
    'Gemini API',
    'LLM Evaluation',
  ],
  experience: [
    {
      role: 'Full-Stack Developer',
      company: 'Aura Web Labs',
      dates: 'Feb 2025 – Present',
      bullets: [
        'Engineered and deployed 15+ custom web applications for international clients.',
        'Delivered Adam Tours & Travels, cutting page load time by about 40%.',
      ],
    },
    {
      role: 'AI Evaluation Fellow',
      company: 'Handshake AI',
      dates: '2026',
      bullets: ['Evaluated LLM reasoning, code generation, and instruction adherence.'],
    },
  ],
  projects: [
    {
      name: 'Smart Floor Inventory',
      tech: ['Next.js', 'TypeScript', 'Supabase', 'PostgreSQL'],
      bullets: [
        'Built warehouse inventory tracking with real-time stock visibility and audited Supabase RLS permissions.',
      ],
    },
    {
      name: 'Startup Job Scout',
      tech: ['Python', 'Playwright', 'Ollama'],
      bullets: [
        'Built a local automation pipeline that scrapes startup roles and filters matches.',
      ],
    },
    {
      name: 'Trace',
      tech: ['Next.js', 'React', 'Supabase', 'Gemini API'],
      bullets: ['Built a truthful diff-checked resume tailoring engine with strict JSON schemas.'],
    },
  ],
  education: [
    {
      degree: 'MCA',
      branch: 'AI',
      institution: 'Example University',
      dates: 'Aug 2025 – Present',
    },
    {
      degree: 'B.Voc',
      branch: 'Software Development & System Administration',
      institution: 'MES College Marampally',
      dates: 'Mar 2022 – Jan 2025',
    },
  ],
};

describe('Canonical Tailoring Rebuild Gate', () => {
  it('applies accepted basics.title, summary, and hidden skills immutably and renders 1-page PDF', async () => {
    const base = normalizeResume(AMAN_SNAPSHOT);
    const originalTitle = base.basics.title;
    const originalSummary = base.summary;

    const newTitle = 'MCA (AI) Developer · Python, PostgreSQL, Auth & RLS';
    const newSummary =
      'MCA (AI) student and Full-Stack Developer at Aura Web Labs building reliable software systems with Python, PostgreSQL, and Supabase.';

    const { tailored } = applyAcceptedTailoring(
      base,
      [
        {
          id: 'd-title',
          section_path: 'basics.title',
          original_text: originalTitle,
          proposed_text: newTitle,
          approval_status: 'accepted',
        },
        {
          id: 'd-summary',
          section_path: 'summary',
          original_text: originalSummary,
          proposed_text: newSummary,
          approval_status: 'accepted',
        },
      ],
      null,
      ['WordPress', 'DDGS']
    );

    expect(tailored.basics.title).toBe(newTitle);
    expect(tailored.summary).toBe(newSummary);
    expect(tailored.skills).not.toContain('WordPress');
    expect(tailored.skills).not.toContain('DDGS');
    // Snapshot remains strictly immutable
    expect(base.basics.title).toBe(originalTitle);
    expect(base.summary).toBe(originalSummary);

    const { pageCount } = await fitResumeToPages(tailored, 1);
    expect(pageCount).toBe(1);
  });

  it('splits compound requirements atomically and matches Python scripting & Auth honestly', () => {
    expect(splitCompoundRequirement('networking fundamentals (TCP/IP, DNS, HTTP, HTTPS)')).toEqual([
      'TCP/IP',
      'DNS',
      'HTTP',
      'HTTPS',
    ]);
    expect(splitCompoundRequirement('Linux and Windows')).toEqual(['Linux', 'Windows']);

    const doc = normalizeResume(AMAN_SNAPSHOT);
    const pyScript = matchRequirement(doc, 'Python scripting');
    expect(pyScript.grade).toBe('Proven');

    const authMatch = matchRequirement(doc, 'authentication and authorization');
    expect(['Proven', 'Mentioned']).toContain(authMatch.grade);

    // Must NEVER imply Docker, Redis, or AWS
    expect(matchRequirement(doc, 'Docker').grade).toBe('Missing');
    expect(matchRequirement(doc, 'Redis').grade).toBe('Missing');
    expect(matchRequirement(doc, 'AWS').grade).toBe('Missing');
  });

  it('produces mutually exclusive requirement buckets and strictly one basics.title card', () => {
    const report = auditResumeAgainstJd(
      AMAN_SNAPSHOT,
      [
        { name: 'networking fundamentals (TCP/IP, DNS, HTTP, HTTPS)', level: 'must' },
        { name: 'Linux and Windows', level: 'must' },
        { name: 'cybersecurity concepts', level: 'must' },
        { name: 'Python scripting', level: 'must' },
        { name: 'authentication and authorization', level: 'must' },
        { name: 'Wireshark', level: 'must' },
        { name: 'Git', level: 'must' },
        { name: 'OWASP Top 10', level: 'nice' },
      ],
      { targetRole: 'Junior Cybersecurity Analyst' }
    );

    const total =
      report.buckets.proven +
      report.buckets.listed +
      report.buckets.adjacent +
      report.buckets.missing;
    expect(total).toBe(report.requirements.length);

    const titleCards = report.changeCards.filter((c) => c.target_key === 'basics.title');
    expect(titleCards.length).toBeLessThanOrEqual(1);
    if (titleCards[0]) {
      expect(titleCards[0].proposed_text).not.toMatch(/Junior Cybersecurity Analyst/i);
    }

    const head = synthesizeHonestHeadline(normalizeResume(AMAN_SNAPSHOT), 'Junior Cloud Engineer', 18, ['Python', 'PostgreSQL']);
    expect(head.headline).not.toMatch(/Junior Cloud Engineer/i);
  });

  it('bans tail concatenation in buildRoleAngleFallbackDiffs and emits at most one basics.title card', () => {
    const diffs = buildRoleAngleFallbackDiffs(
      AMAN_SNAPSHOT as unknown as Record<string, unknown>,
      { role_title: 'Junior Cloud Engineer' },
      ['Python'],
      ['PostgreSQL', 'Git'],
      new Set<string>(),
      18
    );

    const titleDiffs = diffs.filter((d) => d.section_path === 'basics.title');
    expect(titleDiffs.length).toBeLessThanOrEqual(1);

    const summaryDiff = diffs.find((d) => d.section_path === 'summary');
    if (summaryDiff) {
      expect(summaryDiff.proposed_text).not.toContain('alongside hands-on experience in');
    }
  });

  it('FactGuard V2 blocks Personal Project placeholders, dropped metrics, and duplicate words', () => {
    const badPlaceholder = validateTailoringDiff(
      {
        section_path: 'experience[0].bullets[0]',
        original_text: 'Engineered and deployed 15+ custom web applications.',
        proposed_text: 'Built the Personal Project project using Python.',
        canonical_evidence: 'Python',
      },
      AMAN_SNAPSHOT as unknown as Record<string, unknown>
    );
    expect(badPlaceholder.valid).toBe(false);
    expect(badPlaceholder.reasons).toContain('malformed_text');
    expect(badPlaceholder.reasons).toContain('metric_erosion');
  });

  it('keeps skills paren-depth-0 deduplicated across 5 normalizeResume passes', () => {
    let doc = normalizeResume(AMAN_SNAPSHOT);
    for (let i = 0; i < 5; i++) {
      doc = normalizeResume(doc);
    }
    const supabaseEntries = doc.skills.filter((s) => /supabase/i.test(s));
    expect(supabaseEntries.length).toBe(1);
    expect(supabaseEntries[0]).toBe('Supabase (Auth, Row-Level Security)');
  });

  it('applies accepted basics.title edits onto an empty headline (both "" and legacy "Add headline")', () => {
    const emptyBase = normalizeResume({
      ...AMAN_SNAPSHOT,
      basics: { ...AMAN_SNAPSHOT.basics, title: '' },
    });

    const fromEmpty = applyAcceptedTailoring(emptyBase, [
      {
        id: 't-empty',
        section_path: 'basics.title',
        original_text: '',
        proposed_text: 'Full-Stack & AI Developer',
        approval_status: 'accepted',
      },
    ]);
    expect(fromEmpty.applied).toContain('t-empty');
    expect(fromEmpty.tailored.basics.title).toBe('Full-Stack & AI Developer');

    const fromLegacy = applyAcceptedTailoring(emptyBase, [
      {
        id: 't-legacy',
        section_path: 'basics.title',
        original_text: 'Add headline',
        proposed_text: 'Full-Stack & AI Developer',
        approval_status: 'accepted',
      },
    ]);
    expect(fromLegacy.applied).toContain('t-legacy');
    expect(fromLegacy.tailored.basics.title).toBe('Full-Stack & AI Developer');
  });
});
