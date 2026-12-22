import { describe, it, expect, vi, beforeEach } from 'vitest';
import { POST } from '@/app/api/ingest/route';

const mockGetUser = vi.fn();
const mockCanonicalInsert = vi.fn();
const mockCanonicalSelect = vi.fn();
const mockResumesSelect = vi.fn();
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
      if (table === 'resumes') {
        return {
          insert: () => Promise.resolve({ error: null }),
          select: () => ({
            eq: () => ({
              order: () => mockResumesSelect(),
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
    mockResumesSelect.mockResolvedValue({ data: [], error: null });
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
    expect(json.baselineAtsScore).toBe(40);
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
    expect(json.baselineAtsScore).toBe(20);
  });

  it('locks locked_resume_snapshot from resumes.content_json preserving title, links, dates, and bullets', async () => {
    mockExtractJob.mockResolvedValueOnce({
      company_name: 'NovaStack',
      role_title: 'Junior Cloud Engineer',
      required_skills: ['TypeScript', 'Docker'],
      preferred_skills: [],
      required_experience_years: 0,
      required_degree: [],
      eligible_branches: [],
      min_cgpa: null,
      max_backlogs: null,
      jd_keywords: ['TypeScript', 'Docker'],
      must_haves: ['TypeScript'],
      nice_to_haves: [],
      jd_requirements: [],
    });

    const masterContent = {
      basics: {
        name: 'Aman Mahfuz KZ',
        title: 'Full-Stack Developer',
        email: 'aman@example.com',
        phone: '+91 6282410657',
        location: 'Kochi, Kerala, India',
        github: 'github.com/AmanMahfuz',
        linkedin: 'linkedin.com/in/aman-mahfuz',
        portfolio: 'amanmahfuz.netlify.app',
        links: ['linkedin.com/in/aman-mahfuz', 'github.com/AmanMahfuz', 'amanmahfuz.netlify.app'],
        otherLinks: [],
      },
      summary: 'Full-Stack Developer building LLM-backed products.',
      skills: ['TypeScript', 'Next.js'],
      experience: [
        {
          role: 'Full-Stack Developer',
          company: 'Aura Web Labs',
          dates: 'Feb 2025 – Present',
          bullets: ['Engineered 15+ custom web apps.', 'Cut page load time by 40%.'],
        },
        {
          role: 'AI Evaluation Fellow',
          company: 'Handshake AI (Project Seal)',
          dates: '2026',
          bullets: ['Evaluated LLM reasoning and instruction adherence.'],
        },
      ],
      projects: [],
      education: [],
      certifications: [],
      achievements: [],
    };

    mockResumesSelect.mockResolvedValueOnce({
      data: [
        {
          id: 'master-res-1',
          title: 'amankz',
          is_default: true,
          content_json: masterContent,
        },
      ],
      error: null,
    });

    // Simulate stale canonical_profiles missing links, title, dates, and bullets
    mockCanonicalSelect.mockResolvedValueOnce({
      data: [
        {
          id: 'master-res-1',
          title: 'amankz',
          is_active: true,
          raw_markdown: '# Aman',
          parsed_json: {
            full_name: 'Aman Mahfuz KZ',
            skills: ['TypeScript'],
            experience: [
              { role: 'Full-Stack Developer', company: 'Aura Web Labs', bullets: [] },
            ],
            projects: [],
            education: [],
          },
        },
      ],
      error: null,
    });

    mockApplicationInsert.mockResolvedValueOnce({
      data: { id: 'app-3' },
      error: null,
    });

    const fd = new FormData();
    fd.append('rawJd', 'NovaStack is hiring a Junior Cloud Engineer with TypeScript and Docker.');
    fd.append('canonicalProfileId', 'master-res-1');

    const res = await POST(new Request('http://localhost/api/ingest', { method: 'POST', body: fd }));
    expect(res.status).toBe(200);

    const insertedPayload = mockApplicationInsert.mock.calls[0]?.[0] as {
      locked_resume_snapshot: typeof masterContent;
    };
    const snap = insertedPayload.locked_resume_snapshot;
    expect(snap.basics.title).toBe('Full-Stack Developer');
    expect(snap.basics.github).toBe('github.com/AmanMahfuz');
    expect(snap.basics.linkedin).toBe('linkedin.com/in/aman-mahfuz');
    expect(snap.basics.portfolio).toBe('amanmahfuz.netlify.app');
    expect(snap.basics.links).toEqual([
      'linkedin.com/in/aman-mahfuz',
      'github.com/AmanMahfuz',
      'amanmahfuz.netlify.app',
    ]);
    expect(snap.experience[0].dates).toBe('Feb 2025 – Present');
    expect(snap.experience[0].bullets).toEqual([
      'Engineered 15+ custom web apps.',
      'Cut page load time by 40%.',
    ]);
    expect(snap.experience[1].dates).toBe('2026');
    expect(snap.experience[1].bullets).toEqual([
      'Evaluated LLM reasoning and instruction adherence.',
    ]);
  });
});
