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
  callAI: (...args: unknown[]) => mockGenerateJSON(...args),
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
          evidence_summary: 'Full-stack Next.js and PostgreSQL app',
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

  it('prevents substring false positives across C, C++, C#, Java, JavaScript, TypeScript, Go, React, Node.js, PostgreSQL, MongoDB, and Python', () => {
    const profile = normalizeAndValidateCandidateProfile({
      full_name: 'Boundary Tester',
      skills: ['JavaScript', 'MongoDB', 'React', 'Node.js', 'PostgreSQL', 'Python'],
      demonstrated_skills: [
        { skill: 'Java', evidence_source: 'Claimed from JavaScript' },
        { skill: 'Go', evidence_source: 'Claimed from MongoDB' },
        { skill: 'C', evidence_source: 'Claimed from React / C++ / C#' },
        { skill: 'SQL', evidence_source: 'Claimed from PostgreSQL' },
        { skill: 'TypeScript', evidence_source: 'Claimed from JavaScript' },
        { skill: 'Python', evidence_source: 'Claimed from skills list only' },
      ],
      experience: [
        {
          role: 'Frontend Engineer',
          company: 'WebCo',
          start_date: '2023-01',
          end_date: '2025-01',
          bullets: [
            'Built UI components with React, JavaScript, and Node.js backed by PostgreSQL and MongoDB.',
            'Maintained legacy C++ and C# desktop plugins.',
          ],
          technologies: ['Rust', 'Kubernetes'],
        },
      ],
      projects: [
        {
          name: 'ETL Runner',
          tech: ['Python'],
          bullets: ['Implemented Python data ingestion pipeline processing 50k rows/day.'],
        },
      ],
      education: [{ degree: 'B.S. CS', institution: 'State Univ' }],
    });

    const demoNames = profile.demonstrated_skills.map((d) => d.skill);
    expect(demoNames).not.toContain('Java');
    expect(demoNames).not.toContain('Go');
    expect(demoNames).not.toContain('C');
    expect(demoNames).not.toContain('SQL');
    expect(demoNames).not.toContain('TypeScript');
    expect(demoNames).not.toContain('Rust');
    expect(demoNames).not.toContain('Kubernetes');
    expect(demoNames).toContain('Python');
    expect(profile.explicit_skills).toEqual(
      expect.arrayContaining(['JavaScript', 'MongoDB', 'React', 'Node.js', 'PostgreSQL', 'Rust', 'Kubernetes'])
    );
  });

  it('matches genuine standalone C evidence while keeping C++ and C# distinct', () => {
    const profile = normalizeAndValidateCandidateProfile({
      full_name: 'Systems Engineer',
      skills: ['C', 'C++', 'C#'],
      demonstrated_skills: [
        { skill: 'C', evidence_source: 'Firmware role' },
        { skill: 'C++', evidence_source: 'Engine role' },
      ],
      experience: [
        {
          role: 'Embedded Engineer',
          company: 'ChipCo',
          start_date: '2022-01',
          end_date: '2024-01',
          bullets: ['Wrote bare-metal drivers in C and memory-safe bindings in C++.'],
        },
      ],
      projects: [],
      education: [{ degree: 'B.S. EE', institution: 'Tech Univ' }],
    });

    const demoNames = profile.demonstrated_skills.map((d) => d.skill);
    expect(demoNames).toContain('C');
    expect(demoNames).toContain('C++');
    expect(demoNames).not.toContain('C#');
    expect(profile.explicit_skills).toContain('C#');
  });

  it('keeps skills listed without narrative evidence as explicit rather than demonstrated', () => {
    const profile = normalizeAndValidateCandidateProfile({
      full_name: 'Listed Only',
      skills: ['Python'],
      experience: [],
      projects: [],
      education: [],
    });

    expect(profile.demonstrated_skills).toEqual([]);
    expect(profile.explicit_skills).toEqual(['Python']);
  });

  it('normalizes versioned frameworks/runtimes and punctuation-sensitive names without stripping meaningful versions', () => {
    expect(
      deduplicateSkills([
        'React 18',
        'React.js',
        'Node',
        'golang',
        'postgres',
        'C++',
        'C#',
        '.NET',
        'CI/CD',
        'HTML5',
        'CSS3',
        'OAuth 2.0',
      ])
    ).toEqual([
      'React',
      'Node.js',
      'Go',
      'PostgreSQL',
      'C++',
      'C#',
      '.NET',
      'CI/CD',
      'HTML5',
      'CSS3',
      'OAuth 2.0',
    ]);
  });

  it('handles coerceLegacyProfileShape without full_name and extractTextFromResumeBuffer without mimeType', async () => {
    const partial = normalizeAndValidateCandidateProfile({
      skills: ['Python'],
      experience: [],
      projects: [],
      education: [],
    });
    expect(partial.full_name).toBe('');
    expect(partial.extraction_quality.missing_information).toContain('full_name');
    expect(partial.extraction_quality.confidence).toBe('low');

    await expect(
      extractTextFromResumeBuffer(
        Buffer.from('not a pdf or docx'),
        undefined as unknown as string,
        undefined as unknown as string
      )
    ).rejects.toThrow('Invalid PDF or DOCX file signature.');
  });
});
