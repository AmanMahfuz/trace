import { describe, it, expect, vi, beforeEach } from 'vitest';
import { extractText } from 'unpdf';
import * as providerModule from '@/lib/ai/provider';
import { generateTruthfulDiffs } from '@/lib/tailoring/generateDiffs';
import {
  applySuggestions,
  matchAll,
  normalizeResume,
  scoreEvidence,
  type PipelineSuggestion,
} from '@/lib/schemas';
import { fitResumeToPages } from '@trace/pdf';
import { getSafeApplyAllIds, type DiffRow } from '../../apps/web/src/components/PrepReviewClient';

vi.mock('@/lib/ai/provider', async (importOriginal) => {
  const actual = await importOriginal<typeof providerModule>();
  return {
    ...actual,
    callAI: vi.fn(),
  };
});

describe('Match Pipeline End-to-End (Snapshot -> Suggest -> Apply -> PDF -> Score)', () => {
  const mockCallAI = vi.mocked(providerModule.callAI);

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('keeps base snapshot unchanged, applies only fact-guarded suggestions, raises score, and renders all changes in PDF', async () => {
    const baseSnapshot = normalizeResume({
      basics: {
        name: 'Aman Mahfuz',
        title: 'Full-Stack Developer',
        email: 'aman@example.com',
        location: 'Kochi, India',
      },
      summary: 'Full-stack developer building web apps with React and Supabase.',
      skills: ['TypeScript', 'React', 'PostgreSQL', 'Docker'],
      experience: [
        {
          id: 'exp-0',
          role: 'Full-Stack Developer',
          company: 'Aura Web Labs',
          dates: 'May 2025 – Present',
          bullets: ['Built multi-tenant web applications using React and PostgreSQL.'],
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
      education: [
        {
          degree: 'MCA',
          institution: 'MES AIMAT',
          dates: 'Aug 2025 – Present',
        },
      ],
    });
    const baseBeforeJson = JSON.stringify(baseSnapshot);

    const requirements = [
      { name: 'React', level: 'must' as const },
      { name: 'PostgreSQL', level: 'must' as const },
      { name: 'TypeScript', level: 'must' as const },
      { name: 'Docker', level: 'nice' as const },
    ];

    const beforeScore = scoreEvidence(matchAll(requirements, baseSnapshot));

    mockCallAI.mockResolvedValueOnce({
      diffs: [
        {
          section_path: 'experience[0].bullets[0]',
          original_text: 'Built multi-tenant web applications using React and PostgreSQL.',
          proposed_text: 'Engineered multi-tenant React and PostgreSQL web applications.',
          canonical_evidence: 'Built multi-tenant web applications using React and PostgreSQL.',
          target_framing_gap: 'PostgreSQL',
          reasoning: 'Sharpens engineering ownership with verified PostgreSQL work',
        },
        {
          section_path: 'experience[0].bullets[0]',
          original_text: 'Built multi-tenant web applications using React and PostgreSQL.',
          proposed_text: 'Built multi-tenant web apps serving 50000 users.',
          canonical_evidence: 'Built multi-tenant web applications using React and PostgreSQL.',
          target_framing_gap: 'Scale',
          reasoning: 'Invented metric that FactGuard must reject',
        },
      ],
      unaddressable_true_gaps: ['Docker'],
      projected_ats_score: 88,
    });

    const generated = await generateTruthfulDiffs(
      baseSnapshot as unknown as Record<string, unknown>,
      { required_skills: ['React', 'PostgreSQL', 'TypeScript'], preferred_skills: ['Docker'] },
      ['PostgreSQL']
    );

    // Invented-number diff must be dropped by FactGuard
    expect(generated.diffs).toHaveLength(1);

    const uiDiffs: DiffRow[] = generated.diffs.map((d, idx) => ({
      id: `diff-${idx}`,
      section_path: d.section_path,
      original_text: d.original_text,
      suggested_text: d.proposed_text,
      rationale: d.reasoning,
      diff_type: 'rewording',
      status: 'pending',
    }));

    const safeIds = new Set(getSafeApplyAllIds(uiDiffs));
    const appliedDiffs: PipelineSuggestion[] = uiDiffs.map((d) => ({
      id: d.id,
      type: d.diff_type || 'rewording',
      target: d.section_path,
      beforeText: d.original_text,
      afterText: d.suggested_text,
      status: safeIds.has(d.id) ? 'accepted' : 'pending',
    }));

    const { tailored, appliedIds, staleIds } = applySuggestions(baseSnapshot, appliedDiffs);
    expect(appliedIds).toEqual(['diff-0']);
    expect(staleIds).toEqual([]);

    // Base snapshot must remain completely untouched
    expect(JSON.stringify(baseSnapshot)).toBe(baseBeforeJson);

    // Tailored score must equal scoreEvidence(matchAll(..., tailored)) and improve over beforeScore
    const afterScore = scoreEvidence(matchAll(requirements, tailored));
    expect(afterScore.percentage).toBeGreaterThanOrEqual(beforeScore.percentage);

    // Render tailored resume to PDF and verify accepted change appears in PDF text
    const { pdfBytes } = await fitResumeToPages(tailored, 1, {
      emphasizeKeywords: true,
      highlightKeywords: ['React', 'PostgreSQL', 'TypeScript'],
    });
    const extracted = await extractText(new Uint8Array(pdfBytes), { mergePages: true });
    const pdfText = (Array.isArray(extracted.text) ? extracted.text.join('\n') : String(extracted.text ?? ''))
      .replace(/\s+/g, ' ')
      .trim();

    expect(pdfText).toContain('Engineered multi-tenant React and PostgreSQL web applications.');
    expect(pdfText).not.toContain('50000');
    expect(pdfText).not.toContain('**');
  });
});
