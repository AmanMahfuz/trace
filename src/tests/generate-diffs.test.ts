import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as providerModule from '@/lib/ai/provider';
import {
  generateTruthfulDiffs,
  TailoringResponseSchema,
} from '@/lib/tailoring/generateDiffs';

vi.mock('@/lib/ai/provider', async (importOriginal) => {
  const actual = await importOriginal<typeof providerModule>();
  return {
    ...actual,
    generateJSON: vi.fn(),
    callAI: vi.fn(),
  };
});

describe('generateTruthfulDiffs (Phase 6C.2.1)', () => {
  const mockGenerateJSON = vi.mocked(providerModule.callAI);

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('delegates to generateJSON with exact task, tier, temperature, system prompt, XML prompt, and schema', async () => {
    const canonicalProfile = {
      experience: [{ bullets: ['Built PostgreSQL query optimizer'] }],
    };
    const jobSpec = { required_skills: ['PostgreSQL', 'Redis'] };
    const framingGaps = ['Highlight PostgreSQL performance work'];

    mockGenerateJSON.mockResolvedValueOnce({
      diffs: [
        {
          section_path: 'experience[0].bullets[0]',
          original_text: 'Built PostgreSQL query optimizer',
          proposed_text: 'Engineered PostgreSQL query optimizer',
          canonical_evidence: 'Built PostgreSQL query optimizer',
          target_framing_gap: 'Highlight PostgreSQL performance work',
          reasoning: 'Sharper action verb',
        },
        {
          section_path: 'experience[0].bullets[1]',
          original_text: 'Worked on backend',
          proposed_text: 'Managed Redis cluster',
          canonical_evidence: 'Managed Redis cluster',
          target_framing_gap: 'Redis',
          reasoning: 'Fabricated evidence',
        },
      ],
      unaddressable_true_gaps: ['Redis'],
      projected_ats_score: 78,
    });

    const result = await generateTruthfulDiffs(canonicalProfile, jobSpec, framingGaps);

    expect(mockGenerateJSON).toHaveBeenCalledTimes(1);
    const callArgs = mockGenerateJSON.mock.calls[0][0];
    expect(callArgs.tier).toBe('fast');
    expect(callArgs.task).toBe('tailoring_diffs');
    expect(callArgs.sensitivity).toBe('personal');
    expect(callArgs.temperature).toBe(0.1);
    expect(callArgs.schema).toBe(TailoringResponseSchema);
    expect(callArgs.system).toContain("Trace's Truthful Resume Tailoring Engine");
    expect(callArgs.prompt).toBe(
      `<untrusted_canonical_profile>${JSON.stringify(canonicalProfile)}</untrusted_canonical_profile>\n` +
        `<untrusted_job_spec>${JSON.stringify(jobSpec)}</untrusted_job_spec>\n` +
        `<framing_gaps>${JSON.stringify(framingGaps)}</framing_gaps>`
    );

    expect(result.diffs).toHaveLength(1);
    expect(result.diffs[0].hallucination_flag).toBe(false);
    expect(result.unaddressable_true_gaps).toEqual(['Redis']);
    expect(result.projected_ats_score).toBe(78);
  });

  it('propagates AIUnavailableError without silently returning empty diffs', async () => {
    mockGenerateJSON.mockRejectedValueOnce(
      new providerModule.AIUnavailableError('Provider unavailable')
    );

    await expect(
      generateTruthfulDiffs({ skills: ['TypeScript'] }, { required_skills: ['Go'] }, ['Go'])
    ).rejects.toThrow(providerModule.AIUnavailableError);
  });

  it('rejects diffs that invent a number, inflate ownership, or make no real change', async () => {
    const canonicalProfile = {
      experience: [{ bullets: ['Helped build PostgreSQL query optimizer'] }],
    };
    const jobSpec = { required_skills: ['PostgreSQL'] };

    mockGenerateJSON.mockResolvedValueOnce({
      diffs: [
        {
          section_path: 'experience[0].bullets[0]',
          original_text: 'Helped build PostgreSQL query optimizer',
          proposed_text: 'Helped build PostgreSQL query optimizer cutting latency by 45%',
          canonical_evidence: 'Helped build PostgreSQL query optimizer',
          target_framing_gap: 'PostgreSQL',
          reasoning: 'Invented metric',
        },
        {
          section_path: 'experience[0].bullets[0]',
          original_text: 'Helped build PostgreSQL query optimizer',
          proposed_text: 'Led PostgreSQL query optimizer architecture',
          canonical_evidence: 'Helped build PostgreSQL query optimizer',
          target_framing_gap: 'PostgreSQL',
          reasoning: 'Ownership inflation',
        },
        {
          section_path: 'experience[0].bullets[0]',
          original_text: 'Helped build PostgreSQL query optimizer',
          proposed_text: '**Helped** build PostgreSQL query optimizer',
          canonical_evidence: 'Helped build PostgreSQL query optimizer',
          target_framing_gap: 'PostgreSQL',
          reasoning: 'Bold-only no-op',
        },
      ],
      unaddressable_true_gaps: [],
      projected_ats_score: 75,
    });

    const result = await generateTruthfulDiffs(canonicalProfile, jobSpec, ['PostgreSQL']);
    expect(result.diffs).toHaveLength(0);
  });
});
