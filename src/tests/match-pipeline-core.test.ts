import { describe, it, expect } from 'vitest';
import {
  applyAcceptedTailoring,
  applySuggestions,
  buildResumeView,
  diffResumes,
  matchAll,
  normalizeResume,
  scoreEvidence,
  type PipelineSuggestion,
} from '@/lib/schemas';

const SAMPLE_SNAPSHOT = normalizeResume({
  basics: { name: 'Aman Mahfuz', email: 'aman@example.com' },
  summary: 'Full-stack developer building web apps with React and Supabase.',
  skills: ['TypeScript', 'React', 'PostgreSQL', 'Docker'],
  experience: [
    {
      id: 'exp-0',
      role: 'Full-Stack Developer',
      company: 'Aura Web Labs',
      bullets: ['Built web apps for clients with React and Supabase.'],
    },
  ],
  projects: [
    {
      id: 'proj-0',
      name: 'Trace',
      tech: ['Next.js', 'TypeScript'],
      bullets: ['Created resume tailoring pipeline using TypeScript.'],
    },
  ],
});

describe('Match Pipeline Core Pure Functions', () => {
  it('applySuggestions returns snapshot unchanged when nothing is accepted', () => {
    const pending: PipelineSuggestion[] = [
      {
        id: 's-1',
        type: 'sharpen',
        target: 'exp-0-b-0',
        beforeText: 'Built web apps for clients with React and Supabase.',
        afterText: 'Engineered React and PostgreSQL web applications for clients.',
        status: 'pending',
      },
    ];
    const { tailored, appliedIds, staleIds } = applySuggestions(SAMPLE_SNAPSHOT, pending);
    expect(appliedIds).toEqual([]);
    expect(staleIds).toEqual([]);
    expect(tailored.experience[0].bullets[0]).toBe(
      'Built web apps for clients with React and Supabase.'
    );
  });

  it('applying accepted suggestions raises score, skips stale ones, and is idempotent on duplicates', () => {
    const requirements = [
      { name: 'React', level: 'must' as const },
      { name: 'Next.js', level: 'must' as const },
      { name: 'Docker', level: 'nice' as const },
      { name: 'React', level: 'nice' as const }, // duplicate should deduplicate to 1 status
    ];

    const beforeEvidence = matchAll(requirements, SAMPLE_SNAPSHOT);
    expect(beforeEvidence).toHaveLength(3);
    const beforeScore = scoreEvidence(beforeEvidence);

    const suggestions: PipelineSuggestion[] = [
      {
        id: 's-1',
        type: 'surface_keyword',
        target: 'exp-0-b-0',
        beforeText: 'Built web apps for clients with React and Supabase.',
        afterText: 'Engineered React and Next.js web applications for clients.',
        status: 'accepted',
      },
      {
        id: 's-1', // duplicate ID
        type: 'surface_keyword',
        target: 'exp-0-b-0',
        beforeText: 'Built web apps for clients with React and Supabase.',
        afterText: 'Engineered React and Next.js web applications for clients.',
        status: 'accepted',
      },
      {
        id: 's-stale',
        type: 'sharpen',
        target: 'proj-0-b-0',
        beforeText: 'Outdated text that does not match',
        afterText: 'Should be skipped because stale.',
        status: 'accepted',
      },
    ];

    const { tailored, appliedIds, staleIds } = applySuggestions(SAMPLE_SNAPSHOT, suggestions);
    expect(appliedIds).toEqual(['s-1']);
    expect(staleIds).toEqual(['s-stale']);
    expect(tailored.experience[0].bullets[0]).toBe(
      'Engineered React and Next.js web applications for clients.'
    );
    expect(tailored.projects[0].bullets[0]).toBe(
      'Created resume tailoring pipeline using TypeScript.'
    );

    const afterEvidence = matchAll(requirements, tailored);
    const afterScore = scoreEvidence(afterEvidence);
    expect(afterScore.percentage).toBeGreaterThanOrEqual(beforeScore.percentage);

    const diffReport = diffResumes(SAMPLE_SNAPSHOT, tailored, requirements);
    expect(diffReport.changes).toHaveLength(1);
    expect(diffReport.changes[0].targetId).toBe(SAMPLE_SNAPSHOT.experience[0].bulletIds?.[0]);
    expect(diffReport.newlyProven).toContain('Next.js');
  });
});

describe('Match Pipeline Defect Fixes (1-9)', () => {
  it('1. append_bullet appends at the end each time and two appends to the same entry both appear', () => {
    const snap = normalizeResume({
      experience: [
        {
          id: 'exp-1',
          role: 'Engineer',
          company: 'Acme',
          bullets: ['Existing bullet'],
        },
      ],
    });
    const suggestions: PipelineSuggestion[] = [
      {
        id: 'app-1',
        type: 'append_bullet',
        target: 'exp-1',
        entryId: 'exp-1',
        afterBulletId: snap.experience[0].bulletIds?.[0],
        beforeText: '',
        afterText: 'First appended bullet using Docker.',
        status: 'accepted',
      },
      {
        id: 'app-2',
        type: 'append_bullet',
        target: 'exp-1',
        entryId: 'exp-1',
        afterBulletId: snap.experience[0].bulletIds?.[0],
        beforeText: '',
        afterText: 'Second appended bullet using Redis.',
        status: 'accepted',
      },
    ];
    const res = applySuggestions(snap, suggestions);
    expect(res.tailored.experience[0].bullets).toEqual([
      'Existing bullet',
      'First appended bullet using Docker.',
      'Second appended bullet using Redis.',
    ]);
    expect(res.applied).toEqual(['app-1', 'app-2']);
  });

  it('2. never overwrites when beforeText is empty (allowed only for append_bullet); skips and reports as stale', () => {
    const snap = normalizeResume({
      summary: 'Original summary that must not be overwritten.',
      experience: [
        {
          id: 'exp-1',
          role: 'Engineer',
          company: 'Acme',
          bullets: ['Original bullet that must not be overwritten.'],
        },
      ],
    });
    const bulletId = snap.experience[0].bulletIds![0];
    const suggestions: PipelineSuggestion[] = [
      {
        id: 'empty-summary',
        type: 'summary',
        target: 'summary',
        beforeText: '',
        afterText: 'Overwritten summary',
        status: 'accepted',
      },
      {
        id: 'empty-bullet',
        type: 'rewording',
        target: bulletId,
        beforeText: '   ',
        afterText: 'Overwritten bullet',
        status: 'accepted',
      },
    ];
    const res = applySuggestions(snap, suggestions);
    expect(res.tailored.summary).toBe('Original summary that must not be overwritten.');
    expect(res.tailored.experience[0].bullets[0]).toBe(
      'Original bullet that must not be overwritten.'
    );
    expect(res.applied).toEqual([]);
    expect(res.stale).toEqual(['empty-summary', 'empty-bullet']);
  });

  it('3. assigns stable non-positional IDs on snapshot creation, preserves them across reorders, and still resolves legacy exp-0-b-N / index paths', () => {
    const snap = normalizeResume({
      experience: [
        {
          role: 'Engineer',
          company: 'Acme',
          dates: '2025',
          bullets: ['First bullet', 'Second bullet'],
        },
      ],
    });
    const entryId = snap.experience[0].id!;
    const b0 = snap.experience[0].bulletIds![0];
    const b1 = snap.experience[0].bulletIds![1];
    expect(entryId).not.toBe('exp-0');
    expect(b0).not.toBe(`${entryId}-b-0`);
    expect(b1).not.toBe(`${entryId}-b-1`);

    // Legacy path still resolves for old data
    const legacyRes = applySuggestions(snap, [
      {
        id: 'leg-1',
        type: 'rewording',
        target: 'experience[0].bullets[0]',
        beforeText: 'First bullet',
        afterText: 'Updated first bullet',
        status: 'accepted',
      },
    ]);
    expect(legacyRes.tailored.experience[0].bullets[0]).toBe('Updated first bullet');
    expect(legacyRes.tailored.experience[0].bulletIds![0]).toBe(b0);
  });

  it('4. implements reorder_bullets, reorder_items, and reorder_skills, marking non-permutations as stale', () => {
    const snap = normalizeResume({
      skills: ['TypeScript', 'React', 'Docker'],
      experience: [
        {
          role: 'Role A',
          company: 'Comp A',
          bullets: ['Bullet A1', 'Bullet A2'],
        },
        {
          role: 'Role B',
          company: 'Comp B',
          bullets: ['Bullet B1'],
        },
      ],
    });
    const expA = snap.experience[0].id!;
    const expB = snap.experience[1].id!;
    const bA1 = snap.experience[0].bulletIds![0];
    const bA2 = snap.experience[0].bulletIds![1];

    const res = applySuggestions(snap, [
      {
        id: 'rb-ok',
        type: 'reorder_bullets',
        target: expA,
        entryId: expA,
        order: [bA2, bA1],
        beforeText: '',
        afterText: '',
        status: 'accepted',
      },
      {
        id: 'ri-ok',
        type: 'reorder_items',
        target: 'experience',
        section: 'experience',
        order: [expB, expA],
        beforeText: '',
        afterText: '',
        status: 'accepted',
      },
      {
        id: 'rs-ok',
        type: 'reorder_skills',
        target: 'skills',
        order: ['Docker', 'React', 'TypeScript'],
        beforeText: '',
        afterText: '',
        status: 'accepted',
      },
      {
        id: 'rs-bad',
        type: 'reorder_skills',
        target: 'skills',
        order: ['Docker', 'React', 'Kubernetes'], // not a permutation
        beforeText: '',
        afterText: '',
        status: 'accepted',
      },
    ]);

    expect(res.applied).toEqual(['rb-ok', 'ri-ok', 'rs-ok']);
    expect(res.stale).toEqual(['rs-bad']);
    expect(res.tailored.experience.map((e) => e.id)).toEqual([expB, expA]);
    expect(res.tailored.experience[1].bullets).toEqual(['Bullet A2', 'Bullet A1']);
    expect(res.tailored.experience[1].bulletIds).toEqual([bA2, bA1]);
    expect(res.tailored.skills).toEqual(['Docker', 'React', 'TypeScript']);
  });

  it('5. splits skills on commas outside brackets and dedupes across normalized forms (Node.js, NodeJS)', () => {
    const doc = normalizeResume({
      skills: 'Supabase (Auth, Row-Level Security), Vercel, Node.js, NodeJS',
    });
    expect(doc.skills).toEqual([
      'Supabase (Auth, Row-Level Security)',
      'Vercel',
      'Node.js',
    ]);
  });

  it('6. matchAll merges requirements by canonical key/aliases and caps loose phrase alias matches at Mentioned', () => {
    const doc = normalizeResume({
      experience: [
        {
          role: 'AI Intern',
          company: 'Lab',
          bullets: ['Built an LLM chatbot for student support.'],
        },
      ],
    });
    const evidence = matchAll(
      [
        { name: 'LLM', level: 'nice' },
        { name: 'LLMs', level: 'must' },
        { name: 'LLM application development', level: 'nice', aliases: ['LLM'] },
      ],
      doc
    );
    // All three map to the same canonical group via 'LLM'
    expect(evidence).toHaveLength(1);
    expect(evidence[0].level).toBe('must');

    // Standalone phrase requirement matched only via loose alias 'LLM' cannot be Proven
    const phraseEvidence = matchAll(
      [{ name: 'LLM application development', level: 'must', aliases: ['LLM'] }],
      doc
    );
    expect(phraseEvidence[0].grade).toBe('Mentioned');
  });

  it('7. diffResumes aligns bullets by id rather than index and reports reordered bullets, items, and projects', () => {
    const snap = normalizeResume({
      experience: [
        {
          role: 'Role A',
          company: 'Comp A',
          bullets: ['First bullet', 'Second bullet'],
        },
        {
          role: 'Role B',
          company: 'Comp B',
          bullets: ['Third bullet'],
        },
      ],
      projects: [
        { name: 'Proj 1', bullets: ['P1 bullet'] },
        { name: 'Proj 2', bullets: ['P2 bullet'] },
      ],
    });
    const expA = snap.experience[0].id!;
    const expB = snap.experience[1].id!;
    const b0 = snap.experience[0].bulletIds![0];
    const b1 = snap.experience[0].bulletIds![1];
    const p1 = snap.projects[0].id!;
    const p2 = snap.projects[1].id!;

    const { tailored } = applySuggestions(snap, [
      {
        id: 'r-b',
        type: 'reorder_bullets',
        target: expA,
        entryId: expA,
        order: [b1, b0],
        beforeText: '',
        afterText: '',
        status: 'accepted',
      },
      {
        id: 'r-e',
        type: 'reorder_items',
        target: 'experience',
        section: 'experience',
        order: [expB, expA],
        beforeText: '',
        afterText: '',
        status: 'accepted',
      },
      {
        id: 'r-p',
        type: 'reorder_items',
        target: 'projects',
        section: 'projects',
        order: [p2, p1],
        beforeText: '',
        afterText: '',
        status: 'accepted',
      },
    ]);

    const diff = diffResumes(snap, tailored);
    expect(diff.changes).toEqual([]);
    expect(diff.reorderedSections).toEqual(
      expect.arrayContaining(['Bullets', 'Experience', 'Projects'])
    );
  });

  it('8. scoreEvidence with no requirements returns null, not 100', () => {
    expect(scoreEvidence([])).toBeNull();
  });

  it('9. applySuggestions returns applied, alreadyApplied, and stale as separate lists', () => {
    const snap = normalizeResume({
      summary: 'Already updated summary',
      experience: [
        {
          role: 'Eng',
          company: 'Co',
          bullets: ['Old bullet'],
        },
      ],
    });
    const bId = snap.experience[0].bulletIds![0];
    const res = applySuggestions(snap, [
      {
        id: 's-applied',
        type: 'rewording',
        target: bId,
        beforeText: 'Old bullet',
        afterText: 'New bullet',
        status: 'accepted',
      },
      {
        id: 's-already',
        type: 'summary',
        target: 'summary',
        beforeText: 'Previous summary',
        afterText: 'Already updated summary',
        status: 'accepted',
      },
      {
        id: 's-stale',
        type: 'rewording',
        target: bId,
        beforeText: 'Wrong before text',
        afterText: 'Never applied',
        status: 'accepted',
      },
    ]);
    expect(res.applied).toEqual(['s-applied']);
    expect(res.alreadyApplied).toEqual(['s-already']);
    expect(res.stale).toEqual(['s-stale']);
  });

  it('10. applyAcceptedTailoring auto-adds confirmed gap skills to skills and skillGroups without duplicates or soft skills', () => {
    const snap = normalizeResume({
      skills: ['TypeScript', 'React'],
      projects: [
        {
          id: 'proj-0',
          name: 'Trace',
          tech: ['Next.js'],
          bullets: ['Built the tailoring UI.'],
        },
      ],
    });

    const baseDiffs = [
      {
        id: 'gap-docker',
        section_path: 'projects[0]',
        original_text: '(New verified bullet)',
        proposed_text: 'Containerized the Trace service using Docker.',
        reasoning: 'Candidate-verified evidence for Docker',
        approval_status: 'accepted' as const,
      },
      {
        id: 'gap-docker-dup',
        section_path: 'projects[0]',
        original_text: '(New verified bullet)',
        proposed_text: 'Deployed Docker images locally.',
        reasoning: 'Candidate-verified evidence for docker',
        approval_status: 'accepted' as const,
      },
      {
        id: 'gap-soft',
        section_path: 'projects[0]',
        original_text: '(New verified bullet)',
        proposed_text: 'Practiced clear communication with teammates.',
        reasoning: 'Candidate-verified evidence for communication',
        approval_status: 'accepted' as const,
      },
    ];

    const res = applyAcceptedTailoring(snap, baseDiffs);
    expect(res.tailored.skills).toContain('Docker');
    expect(res.tailored.skills.filter((s) => s.toLowerCase() === 'docker')).toHaveLength(1);
    expect(res.tailored.skillGroups.tools).toContain('Docker');
    expect(res.tailored.skills.map((s) => s.toLowerCase())).not.toContain('communication');

    const view = buildResumeView(res.tailored);
    const skillsSection = view.sections.find((sec) => sec.kind === 'skills');
    expect(skillsSection).toBeTruthy();
    if (skillsSection && skillsSection.kind === 'skills') {
      expect(skillsSection.flatSkills.map((s) => s.name)).toContain('Docker');
    }

    // Respects hiddenSkillIds even for confirmed gap skills
    const hiddenRes = applyAcceptedTailoring(snap, baseDiffs, null, ['Docker']);
    expect(hiddenRes.tailored.skills.map((s) => s.toLowerCase())).not.toContain('docker');
  });
});
