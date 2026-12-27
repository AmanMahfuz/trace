import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  INTERVIEW_STAGES,
  verifyAndScoreProbeVerdicts,
  type InterviewProbe,
} from '@/lib/intelligence/interview-truth';
import { reconcilePrepWithEvaluation } from '@/lib/intelligence/preparation';
import { PreparationPlanSchema, type InterviewEvaluation } from '@/lib/schemas/ingest';

const USER_ID = 'user-upgrade-1';
const RESUME_ID = '11111111-1111-4111-8111-111111111111';
const APP_ID = '22222222-2222-4222-8222-222222222222';

const mockGetUser = vi.fn();
const mockFrom = vi.fn();
const mockCheckRateLimit = vi.fn();
const mockSaveMasterResume = vi.fn();

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    auth: { getUser: mockGetUser },
    from: mockFrom,
  })),
}));

vi.mock('@/lib/rate-limit', () => ({
  checkRateLimit: (...args: unknown[]) => mockCheckRateLimit(...args),
}));

vi.mock('@/lib/resumes/saveMasterResume', () => ({
  saveMasterResume: (...args: unknown[]) => mockSaveMasterResume(...args),
}));

describe('Per-probe verdicts, deterministic scoring & real stages', () => {
  it('defines 6 real interview stages with distinct focus guidance', () => {
    expect(INTERVIEW_STAGES).toHaveLength(6);
    expect(INTERVIEW_STAGES[0].label).toBe('1. Resume Deep Dive');
    expect(INTERVIEW_STAGES[5].label).toBe('6. Closing');
    expect(new Set(INTERVIEW_STAGES.map((s) => s.focus)).size).toBe(6);
  });

  it('downgrades verdicts with fabricated quotes to not_asked and computes exact deterministic scores', () => {
    const probes: InterviewProbe[] = [
      { probe_id: 'gap_0', kind: 'verified_gap', target: 'REST APIs', where: 'Project: Task Tracker API' },
      { probe_id: 'metric_0', kind: 'metric', target: '25 students', where: 'Project: Task Tracker API' },
      { probe_id: 'jd_gap_0', kind: 'true_gap', target: 'Docker', where: 'Job description gap' },
      { probe_id: 'listed_0', kind: 'listed_skill', target: 'Redis', where: 'Skills list' },
    ];
    const candidateTurns = [
      'I built FastAPI CRUD endpoints with Pydantic validation and returned HTTP 409 on duplicate slugs.',
      'I tested with 25 students during our lab, though I have not used Docker in production yet.',
    ];

    const result = verifyAndScoreProbeVerdicts(
      probes,
      [
        {
          probe_id: 'gap_0',
          verdict: 'defended',
          candidate_quote: 'built FastAPI CRUD endpoints with Pydantic validation',
          reason: 'Clear concrete REST explanation.',
        },
        {
          probe_id: 'metric_0',
          verdict: 'partial',
          candidate_quote: '25 students during our lab',
          reason: 'Named count but missed baseline metric.',
        },
        {
          probe_id: 'jd_gap_0',
          verdict: 'failed',
          candidate_quote: 'have not used Docker in production yet',
          reason: 'No first-principles plan given.',
        },
        {
          probe_id: 'listed_0',
          verdict: 'defended',
          candidate_quote: 'I built a Redis cluster handling 10k RPS', // fabricated!
          reason: 'Should be downgraded.',
        },
      ],
      candidateTurns
    );

    expect(result.probe_verdicts.find((v) => v.probe_id === 'listed_0')?.verdict).toBe('not_asked');
    // Claim probes evaluated: gap_0 (1.0) + metric_0 (0.5) => 1.5 / 2 = 75%
    expect(result.claims_defended_count).toBe(1);
    expect(result.claims_evaluated_count).toBe(2);
    expect(result.claim_defense_score).toBe(75);
    // Gap probes evaluated: jd_gap_0 (0.0) => 0%
    expect(result.gap_handling_score).toBe(0);
    // Overall: (1.0 + 0.5 + 0.0) / 3 = 50%
    expect(result.overall_score).toBe(50);
    // 2 turns < 4 => early read
    expect(result.is_early_read).toBe(true);
  });

  it('reconcilePrepWithEvaluation prefers probe_verdicts over unrelated free-text mentions', () => {
    const plan = PreparationPlanSchema.parse({
      generated_at: '2026-01-01T00:00:00Z',
      application_id: APP_ID,
      drills: [
        {
          id: 'd-rest',
          title: 'REST APIs',
          target_skill: 'REST APIs',
          target_claim: null,
          source_requirement: 'REST APIs',
          source_candidate_evidence: null,
          reason: 'Gap',
          task_description: 'Explain your FastAPI REST endpoints and error handling.',
          expected_demonstration: 'Describe routes, validation, and status codes.',
          evaluation_criteria: ['Status codes'],
          practice_status: 'not_started',
          competency_status: 'untested',
          user_attempt_note: null,
          artifact_url: null,
          verified_by_session_id: null,
          evidence_summary: null,
          last_evaluated_at: null,
        },
        {
          id: 'd-redis',
          title: 'Redis',
          target_skill: 'Redis',
          target_claim: null,
          source_requirement: 'Redis',
          source_candidate_evidence: null,
          reason: 'Listed only',
          task_description: 'Explain caching strategies with Redis.',
          expected_demonstration: 'Describe TTL and eviction.',
          evaluation_criteria: ['Eviction'],
          practice_status: 'not_started',
          competency_status: 'untested',
          user_attempt_note: null,
          artifact_url: null,
          verified_by_session_id: null,
          evidence_summary: null,
          last_evaluated_at: null,
        },
      ],
      overall_progress: {
        total_drills: 2,
        practiced_count: 0,
        submitted_count: 0,
        demonstrated_count: 0,
        needs_work_count: 0,
        untested_count: 2,
        needs_reassessment_count: 0,
      },
    });

    const evaluation: InterviewEvaluation = {
      overall_score: 100,
      claim_defense_score: 100,
      gap_handling_score: 0,
      // Redis is mentioned in unrelated free text, which MUST NOT flip d-redis when probe_verdicts exist
      verified_strengths: ['Compared PostgreSQL constraints against Redis locks briefly.'],
      exposed_weaknesses: [],
      actionable_drills: [],
      probe_verdicts: [
        {
          probe_id: 'gap_0',
          kind: 'verified_gap',
          target: 'REST APIs',
          where: 'Project: Task Tracker API',
          verdict: 'defended',
          candidate_quote: 'built FastAPI CRUD routes',
          reason: 'Solid defense.',
        },
      ],
    };

    const next = reconcilePrepWithEvaluation({
      plan,
      evaluation,
      sessionId: 'sess-1',
    });

    expect(next.drills.find((d) => d.id === 'd-rest')?.competency_status).toBe('demonstrated');
    expect(next.drills.find((d) => d.id === 'd-redis')?.competency_status).toBe('untested');
  });
});

describe('POST /api/interview/practice-from-resume', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetUser.mockResolvedValue({ data: { user: { id: USER_ID } } });
    mockCheckRateLimit.mockResolvedValue(true);
  });

  it('returns 401 when unauthenticated', async () => {
    mockGetUser.mockResolvedValueOnce({ data: { user: null } });
    const { POST } = await import('@/app/api/interview/practice-from-resume/route');
    const res = await POST(
      new Request('http://localhost/api/interview/practice-from-resume', {
        method: 'POST',
        body: JSON.stringify({ resumeId: RESUME_ID, roleTitle: 'Backend Developer' }),
      })
    );
    expect(res.status).toBe(401);
  });

  it('creates a JD-less practice application (201) from an owned resume', async () => {
    const mockInsert = vi.fn().mockReturnValue({
      select: vi.fn().mockReturnValue({
        single: vi.fn().mockResolvedValue({ data: { id: APP_ID }, error: null }),
      }),
    });

    mockFrom.mockImplementation((table: string) => {
      if (table === 'resumes') {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                maybeSingle: vi.fn().mockResolvedValue({
                  data: {
                    id: RESUME_ID,
                    title: 'Base Resume',
                    content_json: {
                      basics: { name: 'Test Dev' },
                      skills: ['Python'],
                      projects: [{ name: 'API', bullets: ['Built API for 10 students.'] }],
                    },
                  },
                  error: null,
                }),
              }),
            }),
          }),
        };
      }
      if (table === 'canonical_profiles') {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                maybeSingle: vi.fn().mockResolvedValue({
                  data: { id: RESUME_ID, parsed_json: {} },
                  error: null,
                }),
              }),
            }),
          }),
        };
      }
      if (table === 'applications') {
        return { insert: mockInsert };
      }
      return {};
    });

    const { POST } = await import('@/app/api/interview/practice-from-resume/route');
    const res = await POST(
      new Request('http://localhost/api/interview/practice-from-resume', {
        method: 'POST',
        body: JSON.stringify({ resumeId: RESUME_ID, roleTitle: 'Junior Python Developer' }),
      })
    );
    expect(res.status).toBe(201);
    const json = await res.json();
    expect(json.applicationId).toBe(APP_ID);
    expect(mockInsert).toHaveBeenCalledWith(
      expect.objectContaining({
        company_name: 'Resume Practice',
        role_title: 'Junior Python Developer',
        raw_jd: '',
      })
    );
  });
});

describe('POST /api/resumes/apply-bullet', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetUser.mockResolvedValue({ data: { user: { id: USER_ID } } });
    mockSaveMasterResume.mockResolvedValue({ resumeId: RESUME_ID });
  });

  it('appends a bullet on add and removes it cleanly on undo', async () => {
    const resumeContent = {
      basics: { name: 'Test Dev' },
      projects: [{ name: 'Task Tracker API', bullets: ['Initial bullet.'] }],
    };

    mockFrom.mockImplementation(() => ({
      select: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            maybeSingle: vi.fn().mockResolvedValue({
              data: {
                id: RESUME_ID,
                title: 'Base Resume',
                is_default: true,
                content_json: structuredClone(resumeContent),
              },
              error: null,
            }),
          }),
        }),
      }),
    }));

    const { POST } = await import('@/app/api/resumes/apply-bullet/route');
    const newBullet = 'Handled PostgreSQL IntegrityError rollbacks with HTTP 409 responses.';

    const addRes = await POST(
      new Request('http://localhost/api/resumes/apply-bullet', {
        method: 'POST',
        body: JSON.stringify({
          resumeId: RESUME_ID,
          targetKind: 'project',
          targetIndex: 0,
          bullet: newBullet,
          action: 'add',
        }),
      })
    );
    expect(addRes.status).toBe(200);
    const addedArg = mockSaveMasterResume.mock.calls[0][0];
    expect(addedArg.content.projects[0].bullets).toContain(newBullet);

    // Mock updated doc for undo
    mockFrom.mockImplementation(() => ({
      select: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            maybeSingle: vi.fn().mockResolvedValue({
              data: {
                id: RESUME_ID,
                title: 'Base Resume',
                is_default: true,
                content_json: addedArg.content,
              },
              error: null,
            }),
          }),
        }),
      }),
    }));

    const undoRes = await POST(
      new Request('http://localhost/api/resumes/apply-bullet', {
        method: 'POST',
        body: JSON.stringify({
          resumeId: RESUME_ID,
          targetKind: 'project',
          targetIndex: 0,
          bullet: newBullet,
          action: 'undo',
        }),
      })
    );
    expect(undoRes.status).toBe(200);
    const undoneArg = mockSaveMasterResume.mock.calls[1][0];
    expect(undoneArg.content.projects[0].bullets).not.toContain(newBullet);
    expect(undoneArg.content.projects[0].bullets).toEqual(['Initial bullet.']);
  });
});
