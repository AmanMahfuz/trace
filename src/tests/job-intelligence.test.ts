import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  extractJobIntelligence,
  JobExtractionError,
  normalizeAndValidateJobSpec,
} from '@/lib/intelligence/job';
import {
  resolveJobDescriptionText,
  UrlBlockedError,
} from '@/lib/pipeline/extractJobFromUrl';

const mockGenerateJSON = vi.fn();

vi.mock('@/lib/ai/provider', () => ({
  generateJSON: (...args: unknown[]) => mockGenerateJSON(...args),
  AIUnavailableError: class AIUnavailableError extends Error {},
}));

describe('Job Intelligence Engine', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('extracts a complete JD with separated requirements and verified excerpts', async () => {
    const jdText =
      'Acme AI is hiring a Backend Engineer (Full-time, Remote). Must have TypeScript and PostgreSQL. Nice to have: Redis. Responsibilities: Design and scale REST APIs. Qualifications: B.Tech in CS.';

    mockGenerateJSON.mockResolvedValueOnce({
      company_name: 'Acme AI',
      role_title: 'Backend Engineer',
      location: 'Remote',
      employment_type: 'full_time',
      experience_range: '1-3 years',
      seniority_level: 'entry',
      required_skills: ['ts', 'postgres'],
      preferred_skills: ['Redis'],
      required_qualifications: ['B.Tech in CS'],
      preferred_qualifications: [],
      responsibilities: ['Design and scale REST APIs'],
      tools_and_technologies: ['TypeScript', 'PostgreSQL', 'Redis'],
      domain_keywords: ['REST APIs'],
      soft_skills: [],
      min_grad_year: null,
      max_grad_year: null,
      min_cgpa: null,
      zero_backlogs_required: false,
      eligibility_restrictions: [],
      ghost_risk_signals: [],
      evidence_excerpts: [
        {
          requirement: 'TypeScript',
          category: 'must_have',
          excerpt: 'Must have TypeScript and PostgreSQL',
        },
      ],
      extraction_quality: { confidence: 'high', missing_information: [], warnings: [] },
    });

    const spec = await extractJobIntelligence({ jdText });

    expect(spec.company_name).toBe('Acme AI');
    expect(spec.role_title).toBe('Backend Engineer');
    expect(spec.location).toBe('Remote');
    expect(spec.required_skills).toEqual(['TypeScript', 'PostgreSQL']);
    expect(spec.preferred_skills).toEqual(['Redis']);
    expect(spec.responsibilities).toEqual(['Design and scale REST APIs']);
    expect(spec.required_qualifications).toEqual(['B.Tech in CS']);
    expect(spec.evidence_excerpts).toHaveLength(1);
    expect(spec.extraction_quality.confidence).toBe('high');
  });

  it('records missing_information when JD has no explicit experience requirement', () => {
    const spec = normalizeAndValidateJobSpec(
      {
        company_name: 'Beta Corp',
        role_title: 'Frontend Developer',
        experience_range: null,
        required_skills: ['React'],
        preferred_skills: [],
        responsibilities: ['Build UI components'],
      },
      'Beta Corp is hiring a Frontend Developer. Must know React. Build UI components.'
    );

    expect(spec.experience_range).toBeNull();
    expect(spec.extraction_quality.missing_information).toContain('experience_range');
  });

  it('removes must-have skills from preferred_skills to avoid double-classification', () => {
    const spec = normalizeAndValidateJobSpec({
      company_name: 'Acme',
      role_title: 'Engineer',
      required_skills: ['TypeScript', 'PostgreSQL'],
      preferred_skills: ['ts', 'postgres', 'Docker'],
      responsibilities: ['Build services'],
    });

    expect(spec.required_skills).toEqual(['TypeScript', 'PostgreSQL']);
    expect(spec.preferred_skills).toEqual(['Docker']);
  });

  it('returns pasted JD text directly without network calls', async () => {
    const pasted = 'Senior Backend Engineer at Trace. Required: Node.js, PostgreSQL.';
    const res = await resolveJobDescriptionText(pasted);
    expect(res).toEqual({ text: pasted, sourceUrl: null });
  });

  it('blocks private/localhost URLs via SSRF protection', async () => {
    await expect(
      resolveJobDescriptionText('http://localhost:3000/secret-jd')
    ).rejects.toThrow(UrlBlockedError);

    await expect(
      resolveJobDescriptionText('http://127.0.0.1/admin')
    ).rejects.toThrow(UrlBlockedError);
  });

  it('throws on invalid model output and rejects empty/incomplete JDs', async () => {
    await expect(
      extractJobIntelligence({ jdText: 'short jd' })
    ).rejects.toThrow(JobExtractionError);

    mockGenerateJSON.mockRejectedValueOnce(new Error('Schema mismatch'));
    await expect(
      extractJobIntelligence({
        jdText: 'Software Engineer at Acme Corp. Required skills: TypeScript, Node.js, SQL.',
      })
    ).rejects.toThrow('Schema mismatch');
  });
});
