import { describe, expect, it, vi } from 'vitest';
import {
  applySuggestions,
  buildResumeView,
  computeApplicationCoverage,
  matchAll,
  matchRequirement,
  normalizeResume,
  parseSkillInputText,
  scoreEvidence,
} from '../../packages/shared/src';
import { validateTailoringDiff } from '../../packages/intelligence/src/tailoring/factGuard';
import { buildRoleAngleFallbackDiffs } from '../../packages/intelligence/src/tailoring/generateDiffs';

const { mockSelect, mockEq, mockMaybeSingle } = vi.hoisted(() => ({
  mockSelect: vi.fn(),
  mockEq: vi.fn(),
  mockMaybeSingle: vi.fn(),
}));

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: {
      getUser: async () => ({ data: { user: { id: 'user-1' } } }),
    },
    from: () => ({
      select: (...args: unknown[]) => {
        mockSelect(...args);
        return {
          eq: (...eqArgs: unknown[]) => {
            mockEq(...eqArgs);
            return {
              eq: (...eqArgs2: unknown[]) => {
                mockEq(...eqArgs2);
                return {
                  maybeSingle: mockMaybeSingle,
                };
              },
            };
          },
        };
      },
    }),
  }),
}));

import { GET as getResumePdf } from '../../apps/web/src/app/api/resumes/[id]/pdf/route';

describe('QA Audit Fixes', () => {
  it('computeApplicationCoverage matches scoreEvidence(matchAll(...)) and reflects accepted suggestions', () => {
    const snapshot = normalizeResume({
      basics: { name: 'Aman Mahfuz', email: 'aman@example.com' },
      summary: 'Full-Stack Developer using TypeScript and React.',
      skills: ['TypeScript', 'React', 'Node.js'],
      experience: [
        {
          role: 'Full-Stack Developer',
          company: 'Aura Web Labs',
          dates: '2025 - Present',
          bullets: ['Built web apps with TypeScript and React.'],
        },
      ],
    });

    const gapAnalysis = {
      matched_required: ['TypeScript', 'React'],
      framing_gaps: ['Node.js'],
      true_gaps: ['Docker'],
    };

    const diffs = [
      {
        id: 'diff-1',
        section_path: 'experience[0].bullets[0]',
        original_text: 'Built web apps with TypeScript and React.',
        proposed_text: 'Built web apps with TypeScript, React, and Node.js APIs.',
        approval_status: 'accepted',
      },
      {
        id: 'diff-2',
        section_path: 'experience[0].bullets[1]',
        original_text: '(New verified bullet)',
        proposed_text: 'Containerized services using Docker.',
        reasoning: 'Candidate-verified evidence for Docker',
        approval_status: 'pending',
      },
    ];

    const cov = computeApplicationCoverage({
      snapshot,
      gapAnalysis,
      suggestions: diffs,
    });

    const expectedBaseline = scoreEvidence(
      matchAll(['TypeScript', 'React', 'Node.js', 'Docker'], snapshot)
    )?.percentage;

    expect(cov.baselineCoverage).toBe(expectedBaseline);
    expect(cov.currentCoverage).toBeGreaterThan(cov.baselineCoverage!);

    const covAfterAccept = computeApplicationCoverage({
      snapshot,
      gapAnalysis,
      suggestions: diffs.map((d) => ({ ...d, approval_status: 'accepted' })),
    });
    expect(covAfterAccept.currentCoverage).toBe(100);
  });

  it('GET /api/resumes/[id]/pdf queries valid columns and returns application/pdf', async () => {
    mockMaybeSingle.mockResolvedValueOnce({
      data: {
        id: 'resume-1',
        title: 'amankz',
        content_json: {
          basics: { name: 'Aman Mahfuz', title: 'Full-Stack Developer', email: 'a@b.com' },
          skills: ['TypeScript', 'Next.js'],
        },
      },
      error: null,
    });

    const res = await getResumePdf(new Request('http://localhost:3000/api/resumes/resume-1/pdf'), {
      params: Promise.resolve({ id: 'resume-1' }),
    });

    expect(mockSelect).toHaveBeenCalledWith('id, title, content_json');
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('application/pdf');
    const buf = Buffer.from(await res.arrayBuffer());
    expect(buf.subarray(0, 5).toString('ascii')).toBe('%PDF-');
  });

  it('preserves "Supabase (Auth, Row-Level Security)", prevents duplicates, and blocks generic JD phrases', () => {
    const parsed = parseSkillInputText(
      'PostgreSQL, Supabase (Auth, Row-Level Security), TypeScript'
    );
    expect(parsed).toEqual([
      'PostgreSQL',
      'Supabase (Auth, Row-Level Security)',
      'TypeScript',
    ]);

    const normalized = normalizeResume({
      skills: ['PostgreSQL', 'Supabase (Auth, Row-Level Security)', 'postgresql'],
      education: [
        {
          degree: 'B.Voc',
          branch: 'Software Development & System Administration',
          institution: 'MES College Marampally',
          dates: 'Mar 2022 – Jan 2025',
        },
      ],
    });
    expect(normalized.skills).toEqual(['PostgreSQL', 'Supabase (Auth, Row-Level Security)']);

    const view = buildResumeView(normalized);
    const eduSection = view.sections.find((s) => s.kind === 'education');
    expect(eduSection?.kind).toBe('education');
    if (eduSection?.kind === 'education') {
      expect(eduSection.items[0].headerLeft).toBe(
        'B.Voc in Software Development & System Administration — MES College Marampally'
      );
    }

    const applied = applySuggestions(normalized, [
      {
        id: 'sk-1',
        type: 'rewording',
        target: 'skills',
        beforeText: '(Added)',
        afterText: 'Databases, Cloud storage, Networking, Shell scripting, Supabase (Auth, Row-Level Security), Docker',
        status: 'accepted',
      },
    ]);
    expect(applied.tailored.skills).toEqual([
      'PostgreSQL',
      'Supabase (Auth, Row-Level Security)',
      'Docker',
    ]);
  });

  it('validates fact-locked basics.title role-angle diffs and blocks unproven tools', () => {
    const profile = {
      basics: { title: 'Full-Stack AI Engineer' },
      skills: ['Python', 'PostgreSQL', 'Supabase'],
      education: [{ degree: 'MCA', branch: 'Artificial Intelligence' }],
    };

    const validTitle = validateTailoringDiff(
      {
        section_path: 'basics.title',
        original_text: 'Full-Stack AI Engineer',
        proposed_text: 'MCA (Artificial Intelligence) | Python & PostgreSQL',
        canonical_evidence: 'Artificial Intelligence',
      },
      profile
    );
    expect(validTitle.valid).toBe(true);

    const invalidTitle = validateTailoringDiff(
      {
        section_path: 'basics.title',
        original_text: 'Full-Stack AI Engineer',
        proposed_text: 'Junior Cloud Engineer (AWS & Kubernetes)',
        canonical_evidence: 'Full-Stack AI Engineer',
      },
      profile
    );
    expect(invalidTitle.valid).toBe(false);
    expect(invalidTitle.reasons).toContain('invented_entity_or_tool');
  });

  it('heals previously split parenthetical skills and matches generic "databases" label', () => {
    const healed = normalizeResume({
      skills: ['PostgreSQL', 'Supabase (Auth', 'Row-Level Security)', 'Auth'],
      projects: [
        {
          name: 'Trace',
          tech: ['PostgreSQL', 'Supabase'],
          bullets: ['Stored applications in PostgreSQL with Row-Level Security.'],
        },
      ],
    });
    expect(healed.skills).toEqual([
      'PostgreSQL',
      'Supabase (Auth, Row-Level Security)',
    ]);

    const dbMatch = matchRequirement(healed, 'databases');
    expect(dbMatch.grade).not.toBe('Missing');
  });

  it('buildRoleAngleFallbackDiffs proposes fact-locked basics.title and summary diffs when role differs', () => {
    const profile = {
      basics: { title: 'Full-Stack AI Engineer' },
      summary: 'Full-Stack Developer building responsive web applications in React and TypeScript.',
      skills: ['Python', 'Git', 'GitHub', 'PostgreSQL'],
      education: [
        { degree: 'MCA', branch: 'Artificial Intelligence' },
        { degree: 'B.Voc', branch: 'Software Development & System Administration' },
      ],
    };

    const diffs = buildRoleAngleFallbackDiffs(
      profile,
      { role_title: 'Junior Cloud Engineer' },
      ['Git', 'GitHub'],
      ['Python'],
      new Set()
    );

    const titleDiff = diffs.find((d) => d.section_path === 'basics.title');
    const summaryDiff = diffs.find((d) => d.section_path === 'summary');
    expect(titleDiff).toBeDefined();
    expect(diffs.filter((d) => d.section_path === 'basics.title').length).toBe(1);

    expect(summaryDiff).toBeDefined();
    expect(summaryDiff?.proposed_text).toContain('Python');
    expect(summaryDiff?.proposed_text).not.toContain('alongside hands-on experience in');
  });

  it('heals corrupted nested Supabase (Auth, ... skill strings without exponential duplication', () => {
    const corrupted = normalizeResume({
      skills: [
        'PostgreSQL',
        'Vercel',
        'Supabase (Auth, Supabase (Auth, Row-Level Security), Supabase (Auth, Supabase (Auth, Row-Level Security), Supabase (Auth',
        'Supabase (Auth, Row-Level Security)',
      ],
      skillGroups: {
        databases: ['PostgreSQL', 'Vercel', 'Supabase (Auth'],
        other: ['Row-Level Security)'],
      },
    });

    const supabaseSkills = corrupted.skills.filter((s) =>
      s.toLowerCase().includes('supabase')
    );
    expect(supabaseSkills).toEqual(['Supabase (Auth, Row-Level Security)']);
    expect(corrupted.skills).not.toContain('Supabase (Auth');
    expect(corrupted.skills).not.toContain('Row-Level Security)');
  });

  it('collapses bare Supabase and standalone Auth/Row-Level Security when Supabase (Auth, Row-Level Security) exists', () => {
    const doc = normalizeResume({
      basics: { github: 'https://github.com/Aman Mahfuz' },
      skills: ['PostgreSQL', 'Supabase', 'Supabase (Auth, Row-Level Security)', 'Auth', 'Row-Level Security'],
      skillGroups: {
        databases: ['PostgreSQL', 'Supabase', 'Supabase (Auth, Row-Level Security)'],
        other: ['Auth', 'Row-Level Security', 'REST APIs'],
      },
    });

    expect(doc.skills).toEqual(['PostgreSQL', 'Supabase (Auth, Row-Level Security)', 'REST APIs']);
    expect(doc.skillGroups.databases).toEqual([
      'PostgreSQL',
      'Supabase (Auth, Row-Level Security)',
      'REST APIs',
    ]);
    expect(doc.skillGroups.other).toEqual([]);
  });

  it('promotes AI & Automation skills out of legacy Other and moves Vercel/Netlify to Cloud & Tools', () => {
    const doc = normalizeResume({
      skills: [
        'TypeScript',
        'JavaScript',
        'Python',
        'React',
        'Next.js',
        'Tailwind CSS',
        'Node.js',
        'PostgreSQL',
        'Vercel',
        'Supabase (Auth, Row-Level Security)',
        'Vite',
        'Git',
        'GitHub',
        'React Native',
        'HTML5/CSS3',
        'REST APIs',
        'Gemini API',
        'Ollama (qwen2.5:3b)',
        'Headless Playwright',
        'Prompt Engineering',
        'LLM Evaluation',
        'Google Antigravity',
        'Cursor',
        'Claude Code',
        'Netlify',
        'WordPress',
        'Chrome Extensions',
        'DDGS',
      ],
      skillGroups: {
        databases: ['PostgreSQL', 'Vercel', 'Supabase (Auth, Row-Level Security)'],
        other: [
          'React Native',
          'HTML5/CSS3',
          'REST APIs',
          'Gemini API',
          'Ollama (qwen2.5:3b)',
          'Headless Playwright',
          'Prompt Engineering',
          'LLM Evaluation',
          'Google Antigravity',
          'Cursor',
          'Claude Code',
          'Netlify',
          'WordPress',
          'Chrome Extensions',
          'DDGS',
        ],
      },
    });

    expect(doc.skillGroups.databases).toEqual([
      'PostgreSQL',
      'Supabase (Auth, Row-Level Security)',
      'REST APIs',
    ]);
    expect(doc.skillGroups.ai).toEqual([
      'Gemini API',
      'Ollama (qwen2.5:3b)',
      'Prompt Engineering',
      'LLM Evaluation',
      'Google Antigravity',
      'Cursor',
      'Claude Code',
      'DDGS',
    ]);
    expect(doc.skillGroups.tools).toEqual([
      'Vercel',
      'Git',
      'GitHub',
      'Headless Playwright',
      'Netlify',
    ]);
    expect(doc.skillGroups.other).toEqual([]);
  });

  it('never leaks orphaned "written" or soft-skill fragments when extracting compound JD requirements', async () => {
    const { extractMatchCoreRequirements } = await import('../../packages/shared/src/match-pipeline');
    const reqs = extractMatchCoreRequirements({
      required_skills: [
        'TypeScript, React, and Next.js',
        'Strong written and verbal communication',
        'Cross-functional collaboration and problem-solving skills',
        'written',
        'Docker',
      ],
    });
    expect(reqs.map((r) => r.name)).toEqual(['TypeScript', 'React', 'Next.js', 'Docker']);
  });

  it('prevents duplicate "project" word and routes Personal Project bullets to projects[], not experience[]', async () => {
    const { gapBulletOptions } = await import('../../packages/match-core/src/gaps');
    const { resolveVerifiedBulletSectionPath } = await import(
      '../../packages/pdf/src/buildFinalResumeData'
    );

    const opts = gapBulletOptions({
      skill: 'LLM integration',
      itemName: 'Personal Project',
      itemKind: 'project',
      use: 'built',
    });
    expect(opts[0]).toBe('Built the Personal Project using LLM integration.');
    expect(opts[0]).not.toMatch(/project\s+project/i);

    const doc = normalizeResume({
      experience: [{ role: 'Developer', company: 'Aura Web Labs', bullets: ['Built web apps'] }],
      projects: [{ name: 'Trace', bullets: ['Built resume engine'] }],
    });
    expect(resolveVerifiedBulletSectionPath(doc, 'Personal Project')).toBe('projects[0].bullets[1]');
  });

  it('formats Summary tail without double "with" and with proper conjunction', () => {
    const profile = {
      basics: { title: 'Full-Stack AI Engineer' },
      summary: 'Works in an AI-first workflow with Antigravity, Cursor and Claude Code.',
      skills: ['Node.js', 'Git', 'GitHub'],
    };
    const diffs = buildRoleAngleFallbackDiffs(
      profile,
      { role_title: 'Backend Engineer' },
      ['Node.js', 'Git', 'GitHub'],
      [],
      new Set()
    );
    const summaryDiff = diffs.find((d) => d.section_path === 'summary');
    expect(summaryDiff?.proposed_text).toBeDefined();
    expect(summaryDiff?.proposed_text).not.toContain(', alongside hands-on experience in');
    expect(summaryDiff?.proposed_text).not.toMatch(/Claude Code,\s+with\s+hands-on/i);
  });
});
