import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  CandidateExtractionError,
  deduplicateSkills,
  extractCandidateIntelligence,
  extractTextFromResumeBuffer,
  mergeCanonicalProfile,
  normalizeAndValidateCandidateProfile,
} from '@/lib/intelligence/candidate';

const mockGenerateJSON = vi.fn();

vi.mock('@/lib/ai/provider', () => ({
  generateJSON: (...args: unknown[]) => mockGenerateJSON(...args),
  AIUnavailableError: class AIUnavailableError extends Error {},
}));

describe('Candidate Intelligence Engine', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('extracts and normalizes a normal resume with evidence-based skill separation', async () => {
    mockGenerateJSON.mockResolvedValueOnce({
      full_name: 'Alex Morgan',
      email: 'alex@example.com',
      phone: null,
      location: 'Bengaluru, India',
      links: ['https://github.com/alexm'],
      summary: 'Backend engineer focused on TypeScript and PostgreSQL.',
      skills: ['postgres', 'PostgreSQL', 'TypeScript', 'ts', 'Docker'],
      skill_categories: {
        languages: ['ts', 'TypeScript'],
        frameworks_libraries: ['Next.js'],
        databases_infrastructure: ['postgres', 'Docker'],
        tools_platforms: ['Git'],
      },
      explicit_skills: ['Docker'],
      demonstrated_skills: [
        { skill: 'TypeScript', evidence_source: 'Experience: Backend Intern at Acme' },
        { skill: 'PostgreSQL', evidence_source: 'Project: Trace Engine' },
      ],
      inferred_skills: [{ skill: 'Linux', rationale: 'Used Docker' }],
      experience: [
        {
          role: 'Backend Intern',
          company: 'Acme',
          employment_type: 'internship',
          start_date: 'May 2024',
          end_date: 'Aug 2024',
          duration: '4 months',
          responsibilities: ['Maintained REST endpoints'],
          accomplishments: ['Reduced p95 query latency by 35%'],
          bullets: ['Built TypeScript REST APIs backed by PostgreSQL.'],
          technologies: ['TypeScript', 'PostgreSQL'],
        },
      ],
      projects: [
        {
          name: 'Trace Engine',
          tech: ['Next.js', 'PostgreSQL'],
          bullets: ['Implemented schema validation and query indexing.'],
          evidence_summary: 'Full-stack PostgreSQL app',
        },
      ],
      education: [
        {
          degree: 'B.Tech CS',
          institution: 'NIT',
          branch: 'CSE',
          graduation_year: '2025',
          score: '8.7 CGPA',
        },
      ],
      certifications: ['AWS Cloud Practitioner'],
      achievements: ['1st place Hackathon'],
      evidence_references: [],
      extraction_quality: { confidence: 'high', missing_information: [], warnings: [] },
    });

    const profile = await extractCandidateIntelligence({
      resumeText:
        'Alex Morgan\nalex@example.com\nBackend Intern at Acme (May 2024 - Aug 2024). Built TypeScript REST APIs backed by PostgreSQL. Project: Trace Engine using Next.js and PostgreSQL. Skills: postgres, TypeScript, Docker.',
    });

    expect(profile.full_name).toBe('Alex Morgan');
    expect(profile.skills).toEqual(['TypeScript', 'PostgreSQL', 'Next.js', 'Docker']);
    expect(profile.skills).not.toContain('Linux');
    expect(profile.explicit_skills).toEqual(['Docker']);
    expect(profile.demonstrated_skills.map((d) => d.skill)).toEqual([
      'TypeScript',
      'PostgreSQL',
      'Next.js',
    ]);
    expect(profile.extraction_quality.confidence).toBe('high');
  });

  it('deduplicates and normalizes common skill aliases', () => {
    expect(deduplicateSkills(['js', 'JavaScript', 'postgres', 'PostgreSQL', 'k8s', 'Kubernetes'])).toEqual([
      'JavaScript',
      'PostgreSQL',
      'Kubernetes',
    ]);
  });

  it('flags missing sections and lowers confidence on incomplete resumes', () => {
    const profile = normalizeAndValidateCandidateProfile({
      full_name: 'Sam Lee',
      skills: ['Python'],
      experience: [],
      projects: [],
      education: [],
    });

    expect(profile.extraction_quality.confidence).toBe('low');
    expect(profile.extraction_quality.missing_information).toEqual(
      expect.arrayContaining(['email', 'summary', 'experience', 'projects', 'education'])
    );
  });

  it('promotes project-based technologies to demonstrated_skills and demotes ungrounded claims', () => {
    const profile = normalizeAndValidateCandidateProfile({
      full_name: 'Priya Nair',
      skills: ['Redis', 'Rust'],
      demonstrated_skills: [
        { skill: 'Rust', evidence_source: 'Claimed without bullet' },
      ],
      projects: [
        {
          name: 'Cache Proxy',
          tech: ['Redis'],
          bullets: ['Built in-memory cache proxy with Redis pub/sub.'],
        },
      ],
      experience: [],
      education: [{ degree: 'B.E.', institution: 'VTU', graduation_year: '2025' }],
    });

    expect(profile.demonstrated_skills).toEqual([
      { skill: 'Redis', evidence_source: 'Project: Cache Proxy' },
    ]);
    expect(profile.explicit_skills).toEqual(['Rust']);
  });

  it('adds a warning when experience entries are missing dates', () => {
    const profile = normalizeAndValidateCandidateProfile({
      full_name: 'Rohan Das',
      email: 'rohan@example.com',
      summary: 'Software engineer',
      skills: ['Go'],
      experience: [
        {
          role: 'Engineer',
          company: 'Beta',
          start_date: null,
          end_date: null,
          duration: null,
          bullets: ['Built Go microservices'],
          technologies: ['Go'],
        },
      ],
      projects: [],
      education: [{ degree: 'B.Tech', institution: 'IIT', graduation_year: '2024' }],
    });

    expect(profile.extraction_quality.warnings).toContain(
      '1 experience entry has missing dates.'
    );
    expect(profile.extraction_quality.confidence).toBe('medium');
  });

  it('throws on invalid model output without fabricating fallback data', async () => {
    mockGenerateJSON.mockRejectedValueOnce(new Error('Invalid JSON from model'));

    await expect(
      extractCandidateIntelligence({
        resumeText: 'A valid length resume text with enough characters to pass length check.',
      })
    ).rejects.toThrow('Invalid JSON from model');
  });

  it('rejects empty resumes and invalid PDF signatures', async () => {
    await expect(
      extractCandidateIntelligence({ resumeText: 'too short' })
    ).rejects.toThrow(CandidateExtractionError);

    await expect(
      extractTextFromResumeBuffer(Buffer.from('not a pdf'), 'application/pdf', 'fake.pdf')
    ).rejects.toThrow('Invalid PDF or DOCX file signature.');
  });

  it('safely merges an existing canonical profile without losing valid sections', () => {
    const existing = {
      full_name: 'Alex Morgan',
      email: 'alex@example.com',
      summary: 'Backend engineer',
      skills: ['TypeScript', 'PostgreSQL'],
      experience: [
        {
          role: 'Intern',
          company: 'Acme',
          start_date: '2024-05',
          end_date: '2024-08',
          bullets: ['Built APIs'],
          technologies: ['TypeScript'],
        },
      ],
      projects: [],
      education: [{ degree: 'B.Tech', institution: 'NIT', graduation_year: '2025' }],
    };

    const incomingPartial = {
      full_name: 'Alex Morgan',
      skills: ['Docker'],
      experience: [],
      projects: [],
      education: [],
    };

    const merged = mergeCanonicalProfile(existing, incomingPartial);
    expect(merged.email).toBe('alex@example.com');
    expect(merged.experience).toHaveLength(1);
    expect(merged.education).toHaveLength(1);
    expect(merged.skills).toEqual(['TypeScript', 'PostgreSQL', 'Docker']);
  });
});
