import { describe, it, expect, vi, beforeEach } from 'vitest';
import { POST } from '@/app/api/ingest/route';

const mockGetUser = vi.fn();
const mockCanonicalInsert = vi.fn();
const mockCanonicalSelect = vi.fn();
const mockApplicationInsert = vi.fn();
const mockExecutePipeline = vi.fn();
const mockExtractCandidate = vi.fn();
const mockExtractText = vi.fn();
const mockExtractJob = vi.fn();

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: {
      getUser: () => mockGetUser(),
    },
    from: (table: string) => {
      if (table === 'canonical_profiles') {
        return {
          insert: (payload: unknown) => ({
            select: () => ({
              single: () => mockCanonicalInsert(payload),
            }),
          }),
          select: () => ({
            eq: () => mockCanonicalSelect(),
          }),
        };
      }
      if (table === 'profiles') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: null, error: null }),
            }),
          }),
        };
      }
      if (table === 'applications') {
        return {
          insert: (payload: unknown) => ({
            select: () => ({
              single: () => mockApplicationInsert(payload),
            }),
          }),
        };
      }
      return {};
    },
  }),
}));

vi.mock('@/lib/pipeline/runJobIngestionPipeline', () => ({
  executeJobAgentPipeline: (...args: unknown[]) => mockExecutePipeline(...args),
}));

vi.mock('@/lib/intelligence/candidate', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/intelligence/candidate')>();
  return {
    ...actual,
    extractTextFromResumeBuffer: (...args: unknown[]) => mockExtractText(...args),
    extractCandidateIntelligence: (...args: unknown[]) => mockExtractCandidate(...args),
  };
});

vi.mock('@/lib/intelligence/job', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/intelligence/job')>();
  return {
    ...actual,
    extractJobIntelligence: (...args: unknown[]) => mockExtractJob(...args),
  };
});

describe('Phase 2 Ingest Integration', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetUser.mockResolvedValue({ data: { user: { id: 'user-1' } } });
    mockExecutePipeline.mockResolvedValue({
      pipelineRunId: 'run-1',
      autoTailored: false,
      status: 'completed',
    });
  });

  it('ingests a resume upload + JD into canonical_profiles and applications', async () => {
    mockExtractJob.mockResolvedValueOnce({
      company_name: 'Acme AI',
      role_title: 'Backend Engineer',
      location: 'Remote',
      employment_type: 'full_time',
      experience_range: '0-2 years',
      seniority_level: 'entry',
      required_skills: ['TypeScript', 'PostgreSQL'],
      preferred_skills: [],
      required_qualifications: [],
      preferred_qualifications: [],
      responsibilities: ['Build APIs'],
      tools_and_technologies: ['TypeScript', 'PostgreSQL'],
      domain_keywords: [],
      soft_skills: [],
      min_grad_year: null,
      max_grad_year: null,
      min_cgpa: null,
      zero_backlogs_required: false,
      eligibility_restrictions: [],
      ghost_risk_signals: [],
      evidence_excerpts: [],
      extraction_quality: { confidence: 'high', missing_information: [], warnings: [] },
    });

    mockExtractText.mockResolvedValueOnce('Alex Morgan TypeScript PostgreSQL resume text...');
    const parsedProfile = {
      full_name: 'Alex Morgan',
      email: 'alex@example.com',
      phone: null,
      location: null,
      links: [],
      summary: 'Backend developer',
      skills: ['TypeScript', 'PostgreSQL'],
      skill_categories: {
        languages: ['TypeScript'],
        frameworks_libraries: [],
        databases_infrastructure: ['PostgreSQL'],
        tools_platforms: [],
      },
      explicit_skills: [],
      demonstrated_skills: [
        { skill: 'TypeScript', evidence_source: 'Experience: Intern at Acme' },
      ],
      inferred_skills: [],
      experience: [],
      projects: [],
      education: [],
      certifications: [],
      achievements: [],
      evidence_references: [],
      extraction_quality: { confidence: 'medium', missing_information: [], warnings: [] },
    };
    mockExtractCandidate.mockResolvedValueOnce(parsedProfile);

    mockCanonicalInsert.mockResolvedValueOnce({
      data: {
        id: 'prof-1',
        title: 'alex-resume',
        parsed_json: parsedProfile,
        raw_markdown: '# Alex Morgan',
      },
      error: null,
    });

    mockApplicationInsert.mockResolvedValueOnce({
      data: { id: 'app-1' },
      error: null,
    });

    const fd = new FormData();
    fd.append('rawJd', 'Acme AI is hiring a Backend Engineer with TypeScript and PostgreSQL.');
    const pdfFile = new File([Buffer.from('%PDF-1.4 sample')], 'alex-resume.pdf', {
      type: 'application/pdf',
    });
    fd.append('resume', pdfFile);

    const res = await POST(new Request('http://localhost/api/ingest', { method: 'POST', body: fd }));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.applicationId).toBe('app-1');
    expect(json.selectedResumeId).toBe('prof-1');
    expect(json.baselineAtsScore).toBe(44);
    expect(mockCanonicalInsert).toHaveBeenCalledTimes(1);
    expect(mockApplicationInsert).toHaveBeenCalledTimes(1);
  });

  it('ingests a JD against an existing saved canonical profile', async () => {
    mockExtractJob.mockResolvedValueOnce({
      company_name: 'Beta Corp',
      role_title: 'Fullstack Engineer',
      location: null,
      employment_type: 'full_time',
      experience_range: null,
      seniority_level: 'entry',
      required_skills: ['React', 'Docker'],
      preferred_skills: [],
      required_qualifications: [],
      preferred_qualifications: [],
      responsibilities: [],
      tools_and_technologies: ['React', 'Docker'],
      domain_keywords: [],
      soft_skills: [],
      min_grad_year: null,
      max_grad_year: null,
      min_cgpa: null,
      zero_backlogs_required: false,
      eligibility_restrictions: [],
      ghost_risk_signals: [],
      evidence_excerpts: [],
      extraction_quality: { confidence: 'medium', missing_information: [], warnings: [] },
    });

    mockCanonicalSelect.mockResolvedValueOnce({
      data: [
        {
          id: 'prof-saved',
          title: 'Master Resume',
          is_active: true,
          raw_markdown: '# Sam',
          parsed_json: {
            full_name: 'Sam Lee',
            skills: ['React'],
            experience: [],
            projects: [],
            education: [],
          },
        },
      ],
      error: null,
    });

    mockApplicationInsert.mockResolvedValueOnce({
      data: { id: 'app-2' },
      error: null,
    });

    const fd = new FormData();
    fd.append('rawJd', 'Beta Corp is hiring a Fullstack Engineer with React and Docker.');
    fd.append('canonicalProfileId', 'prof-saved');

    const res = await POST(new Request('http://localhost/api/ingest', { method: 'POST', body: fd }));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.applicationId).toBe('app-2');
    expect(json.selectedResumeId).toBe('prof-saved');
    expect(json.baselineAtsScore).toBe(23);
  });
});
