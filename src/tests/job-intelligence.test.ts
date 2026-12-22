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
  callAI: (...args: unknown[]) => mockGenerateJSON(...args),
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

  it('applies metadataHints for missing, empty, or placeholder company/role while preserving grounded values', () => {
    const withPlaceholders = normalizeAndValidateJobSpec(
      {
        company_name: 'Unknown Company',
        role_title: 'Unknown Role',
        required_skills: ['TypeScript'],
        responsibilities: ['Build APIs'],
      },
      'Looking for a Backend Engineer to build TypeScript APIs.',
      { company: 'RealCorp', title: 'Backend Engineer' }
    );
    expect(withPlaceholders.company_name).toBe('RealCorp');
    expect(withPlaceholders.role_title).toBe('Backend Engineer');

    const withEmpty = normalizeAndValidateJobSpec(
      {
        company_name: '   ',
        role_title: 'N/A',
        required_skills: ['TypeScript'],
      },
      'TypeScript role',
      { company: 'HintCo', title: 'Systems Engineer' }
    );
    expect(withEmpty.company_name).toBe('HintCo');
    expect(withEmpty.role_title).toBe('Systems Engineer');

    const withGrounded = normalizeAndValidateJobSpec(
      {
        company_name: 'Acme Cloud',
        role_title: 'Staff Engineer',
        required_skills: ['TypeScript'],
      },
      'Acme Cloud is hiring a Staff Engineer with TypeScript.',
      { company: 'OtherCorp', title: 'Other Title' }
    );
    expect(withGrounded.company_name).toBe('Acme Cloud');
    expect(withGrounded.role_title).toBe('Staff Engineer');

    const genuinelyUnknown = normalizeAndValidateJobSpec(
      {
        company_name: 'Unknown Company',
        role_title: 'Unknown Role',
        required_skills: ['TypeScript'],
      },
      'Hiring someone with TypeScript skills.'
    );
    expect(genuinelyUnknown.company_name).toBe('Unknown Company');
    expect(genuinelyUnknown.role_title).toBe('Unknown Role');
    expect(genuinelyUnknown.extraction_quality.missing_information).toEqual(
      expect.arrayContaining(['company_name', 'role_title'])
    );
  });

  it('rejects single-word or unrelated evidence excerpts while preserving genuine multi-word, punctuated, and short technical phrases', () => {
    const source =
      'We are looking for a great team player. We use Kubernetes for staging. Must have: TypeScript, PostgreSQL! Experience with Go, gRPC and C++ is required.';

    const spec = normalizeAndValidateJobSpec(
      {
        company_name: 'Acme',
        role_title: 'Backend Engineer',
        required_skills: ['TypeScript', 'PostgreSQL', 'Go', 'C++'],
        evidence_excerpts: [
          {
            requirement: 'Kubernetes',
            category: 'must_have',
            excerpt: 'Must have 10 years Kubernetes with team',
          },
          {
            requirement: 'Kubernetes',
            category: 'must_have',
            excerpt: 'Must have 10 years Kubernetes and Rust',
          },
          {
            requirement: 'Kubernetes',
            category: 'must_have',
            excerpt: 'Must have TypeScript and PostgreSQL',
          },
          {
            requirement: 'TypeScript',
            category: 'must_have',
            excerpt: 'Must have TypeScript PostgreSQL',
          },
          {
            requirement: 'Go',
            category: 'must_have',
            excerpt: 'Go, gRPC',
          },
          {
            requirement: 'C++',
            category: 'must_have',
            excerpt: 'C++',
          },
        ],
      },
      source
    );

    expect(spec.evidence_excerpts).toHaveLength(3);
    expect(spec.evidence_excerpts.map((e) => e.requirement)).toEqual([
      'TypeScript',
      'Go',
      'C++',
    ]);
  });

  it('does not promote tools_and_technologies or responsibility-only tech into required_skills and reports honest confidence', () => {
    const toolsOnly = normalizeAndValidateJobSpec(
      {
        company_name: 'OpsCo',
        role_title: 'Coordinator',
        required_skills: [],
        tools_and_technologies: ['Excel', 'Slack'],
        responsibilities: [],
      },
      'OpsCo Coordinator using Excel and Slack for daily coordination across internal teams.'
    );
    expect(toolsOnly.required_skills).toEqual([]);
    expect(toolsOnly.tools_and_technologies).toEqual(['Excel', 'Slack']);
    expect(toolsOnly.extraction_quality.confidence).toBe('low');
    expect(toolsOnly.extraction_quality.missing_information).toContain('required_skills');

    const preferredOnly = normalizeAndValidateJobSpec(
      {
        company_name: 'FlexCo',
        role_title: 'Developer',
        required_skills: [],
        preferred_skills: ['Redis'],
        responsibilities: ['Maintain backend microservices and monitor latency'],
      },
      'FlexCo Developer maintaining backend microservices and monitoring latency. Nice to have: Redis.'
    );
    expect(preferredOnly.required_skills).toEqual([]);
    expect(preferredOnly.preferred_skills).toEqual(['Redis']);
    expect(preferredOnly.extraction_quality.confidence).toBe('medium');

    const respOnlyTech = normalizeAndValidateJobSpec(
      {
        company_name: 'WebCo',
        role_title: 'Engineer',
        required_skills: [],
        responsibilities: ['Deploy services on Kubernetes and Docker'],
      },
      'WebCo Engineer who will deploy services on Kubernetes and Docker in production.'
    );
    expect(respOnlyTech.required_skills).toEqual([]);
    expect(respOnlyTech.responsibilities).toEqual(['Deploy services on Kubernetes and Docker']);

    const vague = normalizeAndValidateJobSpec(
      {
        company_name: 'Unknown Company',
        role_title: 'Unknown Role',
      },
      'Short vague JD looking for a motivated person.'
    );
    expect(vague.extraction_quality.confidence).toBe('low');
    expect(vague.extraction_quality.warnings.length).toBeGreaterThan(0);
  });
});
