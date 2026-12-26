import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildInterviewTruthAgenda,
  fetchApplicationDiffsSafe,
} from '@/lib/intelligence/interview-truth';
import { buildInterviewerPrompt } from '@/lib/prompts/interviewer';
import * as providerModule from '@/lib/ai/provider';

const SESSION_ID = '11111111-1111-4111-8111-111111111111';
const APP_ID = '22222222-2222-4222-8222-222222222222';
const USER_ID = 'user-interview-truth-1';

const mockGetUser = vi.fn();
const mockFrom = vi.fn();
const mockCheckRateLimit = vi.fn();

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    auth: { getUser: mockGetUser },
    from: mockFrom,
  })),
}));

vi.mock('@/lib/rate-limit', () => ({
  checkRateLimit: (...args: unknown[]) => mockCheckRateLimit(...args),
}));

vi.mock('@/lib/ai/provider', async (importOriginal) => {
  const actual = await importOriginal<typeof providerModule>();
  return {
    ...actual,
    callAI: vi.fn(),
  };
});

describe('Interview Truth Engine (buildInterviewTruthAgenda + prompt)', () => {
  it('anchors agenda & opening question on verified gap claim and moves skill out of unresolvedGaps', () => {
    const agenda = buildInterviewTruthAgenda({
      lockedResumeSnapshot: {
        skills: ['TypeScript', 'React', 'Redis'],
        projects: [
          {
            id: 'proj-0',
            name: 'Trace',
            tech: ['Next.js', 'TypeScript'],
            bullets: ['Cut page load time by 40% using route splitting.'],
          },
        ],
      },
      acceptedDiffs: [
        {
          id: 'diff-docker',
          section_path: 'projects[0].bullets[1]',
          original_text: '(New verified bullet)',
          proposed_text: 'Containerized the Trace API using Docker for local development.',
          reasoning: 'Candidate-verified evidence for Docker',
          approval_status: 'accepted',
        },
      ],
      parsedJd: {
        required_skills: ['TypeScript', 'Docker', 'Kubernetes'],
      },
      roleTitle: 'Backend Engineer',
      companyName: 'PulseMind',
    });

    expect(agenda.truthContext.verifiedGapClaims).toHaveLength(1);
    expect(agenda.truthContext.verifiedGapClaims[0].skill).toBe('Docker');
    expect(agenda.truthContext.verifiedGapClaims[0].where).toBe('Project: Trace');
    expect(agenda.matchedSkills).toContain('Docker');
    expect(agenda.unresolvedGaps).not.toContain('Docker');
    expect(agenda.unresolvedGaps).toContain('Kubernetes');
    expect(agenda.openingQuestion).toContain('Docker');
    expect(agenda.openingQuestion).not.toContain('heavier load');
    expect(agenda.agendaItems[0].tag).toBe('Verify Gap Claim');
    expect(agenda.truthContext.listedOnlySkills).toContain('Redis');
    expect(agenda.truthContext.metricsToDefend.length).toBeGreaterThan(0);
  });

  it('surfaces metricsToDefend and listedOnlySkills when no verified gap claim exists', () => {
    const agenda = buildInterviewTruthAgenda({
      lockedResumeSnapshot: {
        skills: ['Python', 'Redis'],
        experience: [
          {
            id: 'exp-0',
            role: 'Intern',
            company: 'DataCo',
            bullets: ['Improved API response time by 40% using Python caching.'],
          },
        ],
      },
      parsedJd: {
        required_skills: ['Python', 'Terraform'],
      },
      roleTitle: 'Software Engineer',
      companyName: 'Acme',
    });

    expect(agenda.truthContext.metricsToDefend[0]?.quote).toContain('40%');
    expect(agenda.truthContext.listedOnlySkills).toContain('Redis');
    expect(agenda.agendaItems.some((a) => a.tag === 'Defend Metric')).toBe(true);
    expect(agenda.agendaItems.some((a) => a.tag === 'Listed-Only Skill')).toBe(true);
    expect(agenda.openingQuestion).toContain('40%');
    expect(agenda.openingQuestion).not.toContain('heavier load');
  });

  it('injects TRUTH & CREDIBILITY PROBES into buildInterviewerPrompt without breaking legacy 6-arg call', () => {
    const legacy = buildInterviewerPrompt(
      { skills: ['Python'] },
      { role_title: 'Eng', company_name: 'Co' },
      ['Docker'],
      'technical_lead'
    );
    expect(legacy).not.toContain('TRUTH & CREDIBILITY PROBES');

    const withTruth = buildInterviewerPrompt(
      { skills: ['Python', 'Redis'] },
      { role_title: 'Eng', company_name: 'Co' },
      ['Terraform'],
      'technical_lead',
      [],
      null,
      {
        verifiedGapClaims: [
          { skill: 'Docker', bulletText: 'Containerized API.', where: 'Project: Trace' },
        ],
        metricsToDefend: [
          { where: 'Project: Trace', quote: 'Cut latency by 40%.', question: 'How measured?' },
        ],
        listedOnlySkills: ['Redis'],
        credibilityWarnings: [],
      }
    );
    expect(withTruth).toContain('TRUTH & CREDIBILITY PROBES');
    expect(withTruth).toContain('Docker');
    expect(withTruth).toContain('40%');
    expect(withTruth).toContain('Redis');
    expect(withTruth).toContain('pressure-test at least one verified gap claim');
  });

  it('fetchApplicationDiffsSafe returns [] cleanly when mock lacks resume_diffs chain', async () => {
    const result = await fetchApplicationDiffsSafe({ from: () => ({}) }, APP_ID, USER_ID);
    expect(result).toEqual([]);
  });
});

describe('POST /api/interview/extract-bullets', () => {
  const mockCallAI = vi.mocked(providerModule.callAI);

  beforeEach(() => {
    vi.clearAllMocks();
    mockGetUser.mockResolvedValue({ data: { user: { id: USER_ID } } });
    mockCheckRateLimit.mockResolvedValue(true);
  });

  function setupSession(transcript: unknown[]) {
    mockFrom.mockImplementation((table: string) => {
      if (table === 'interview_sessions') {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                eq: vi.fn().mockReturnValue({
                  single: vi.fn().mockResolvedValue({
                    data: {
                      id: SESSION_ID,
                      application_id: APP_ID,
                      transcript_json: transcript,
                    },
                    error: null,
                  }),
                }),
              }),
            }),
          }),
        };
      }
      return {};
    });
  }

  it('returns 401 when unauthenticated', async () => {
    mockGetUser.mockResolvedValueOnce({ data: { user: null } });
    const { POST } = await import('@/app/api/interview/extract-bullets/route');
    const res = await POST(
      new Request('http://localhost/api/interview/extract-bullets', {
        method: 'POST',
        body: JSON.stringify({ sessionId: SESSION_ID, applicationId: APP_ID }),
      })
    );
    expect(res.status).toBe(401);
    expect(mockCallAI).not.toHaveBeenCalled();
  });

  it('returns 404 when session is missing or belongs to another user', async () => {
    mockFrom.mockReturnValue({
      select: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              single: vi.fn().mockResolvedValue({ data: null, error: { message: 'Not found' } }),
            }),
          }),
        }),
      }),
    });
    const { POST } = await import('@/app/api/interview/extract-bullets/route');
    const res = await POST(
      new Request('http://localhost/api/interview/extract-bullets', {
        method: 'POST',
        body: JSON.stringify({ sessionId: SESSION_ID, applicationId: APP_ID }),
      })
    );
    expect(res.status).toBe(404);
    expect(mockCallAI).not.toHaveBeenCalled();
  });

  it('returns 422 when transcript has no substantive candidate answers', async () => {
    setupSession([{ role: 'interviewer', text: 'Tell me about your project.' }]);
    const { POST } = await import('@/app/api/interview/extract-bullets/route');
    const res = await POST(
      new Request('http://localhost/api/interview/extract-bullets', {
        method: 'POST',
        body: JSON.stringify({ sessionId: SESSION_ID, applicationId: APP_ID }),
      })
    );
    expect(res.status).toBe(422);
    expect(mockCallAI).not.toHaveBeenCalled();
  });

  it('accepts grounded bullets and deterministically rejects fabricated quotes, metrics, and unmentioned tools', async () => {
    const candidateAnswer =
      'I built a FastAPI backend with PostgreSQL row locks to prevent duplicate bookings during concurrent requests.';
    setupSession([
      { role: 'interviewer', text: 'How did you handle concurrency?' },
      { role: 'user', text: candidateAnswer },
    ]);

    mockCallAI.mockResolvedValueOnce({
      bullets: [
        // VALID: grounded quote + only stated tools/facts
        {
          bullet: 'Built a FastAPI backend with PostgreSQL row locks to prevent duplicate bookings during concurrent requests.',
          source_quote: 'built a FastAPI backend with PostgreSQL row locks to prevent duplicate bookings',
          suggested_section: 'project',
        },
        // INVALID: fabricated source_quote
        {
          bullet: 'Built a FastAPI backend for bookings.',
          source_quote: 'orchestrated microservices with Kafka',
          suggested_section: 'project',
        },
        // INVALID: invented metric (99.9%)
        {
          bullet: 'Built a FastAPI backend with PostgreSQL row locks achieving 99.9% uptime.',
          source_quote: 'built a FastAPI backend with PostgreSQL row locks',
          suggested_section: 'project',
        },
        // INVALID: unmentioned tool (Kubernetes)
        {
          bullet: 'Built a FastAPI backend with PostgreSQL row locks deployed on Kubernetes.',
          source_quote: 'built a FastAPI backend with PostgreSQL row locks',
          suggested_section: 'project',
        },
      ],
    });

    const { POST } = await import('@/app/api/interview/extract-bullets/route');
    const res = await POST(
      new Request('http://localhost/api/interview/extract-bullets', {
        method: 'POST',
        body: JSON.stringify({ sessionId: SESSION_ID, applicationId: APP_ID }),
      })
    );

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.bullets).toHaveLength(1);
    expect(json.bullets[0].bullet).toContain('FastAPI');
    expect(json.bullets[0].suggested_section).toBe('project');
    expect(json.rejectedCount).toBe(3);
  });
});
