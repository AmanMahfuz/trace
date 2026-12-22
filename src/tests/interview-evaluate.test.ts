import { describe, it, expect, vi, beforeEach } from 'vitest';
import { z } from 'zod';
import * as providerModule from '@/lib/ai/provider';
import { POST } from '@/app/api/interview/evaluate/route';

const SESSION_ID = '11111111-1111-4111-8111-111111111111';
const APP_ID = '22222222-2222-4222-8222-222222222222';
const USER_ID = 'user-eval-1';

const mockGetUser = vi.fn();
const mockFrom = vi.fn();
const mockSessionUpdate = vi.fn();
const mockAppUpdate = vi.fn();

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    auth: { getUser: mockGetUser },
    from: mockFrom,
  })),
}));

vi.mock('@/lib/ai/provider', async (importOriginal) => {
  const actual = await importOriginal<typeof providerModule>();
  return {
    ...actual,
    generateJSON: vi.fn(),
    callAI: vi.fn(),
  };
});

const VALID_TRANSCRIPT = [
  { role: 'interviewer', text: 'Explain your TypeScript caching layer.' },
  {
    role: 'user',
    text: 'I implemented singleflight request coalescing in TypeScript to prevent cache stampedes under burst traffic.',
  },
  { role: 'interviewer', text: 'How did you handle Redis failover?' },
  {
    role: 'user',
    text: 'We used circuit-breaker fallbacks with bounded timeouts and stale-while-revalidate headers.',
  },
];

function setupSupabaseMocks(options?: {
  sessionFound?: boolean;
  evaluationJson?: Record<string, unknown> | null;
  transcript?: unknown[];
}) {
  const sessionFound = options?.sessionFound ?? true;
  const evaluationJson = options?.evaluationJson ?? null;
  const transcript = options?.transcript ?? VALID_TRANSCRIPT;

  mockSessionUpdate.mockReturnValue({
    eq: vi.fn().mockReturnValue({
      eq: vi.fn().mockReturnValue({
        is: vi.fn().mockResolvedValue({ error: null }),
      }),
    }),
  });
  mockAppUpdate.mockReturnValue({
    eq: vi.fn().mockReturnValue({
      eq: vi.fn().mockResolvedValue({ error: null }),
    }),
  });

  mockFrom.mockImplementation((table: string) => {
    if (table === 'interview_sessions') {
      return {
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                single: vi.fn().mockResolvedValue(
                  sessionFound
                    ? {
                        data: {
                          id: SESSION_ID,
                          application_id: APP_ID,
                          transcript_json: transcript,
                          evaluation_json: evaluationJson,
                        },
                        error: null,
                      }
                    : { data: null, error: { message: 'Not found' } }
                ),
              }),
            }),
          }),
        }),
        update: mockSessionUpdate,
      };
    }
    if (table === 'applications') {
      return {
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              single: vi.fn().mockResolvedValue({
                data: {
                  locked_resume_snapshot: { skills: ['TypeScript', 'Redis'] },
                  parsed_jd_json: { required_skills: ['TypeScript'] },
                  gap_analysis_json: { true_gaps: ['Redis clustering'] },
                  prep_plan_json: null,
                  canonical_profile_id: null,
                },
                error: null,
              }),
            }),
          }),
        }),
        update: mockAppUpdate,
      };
    }
    return {};
  });
}

describe('POST /api/interview/evaluate (Phase 6C.2.5)', () => {
  const mockGenerateJSON = vi.mocked(providerModule.callAI);

  beforeEach(() => {
    vi.clearAllMocks();
    mockGetUser.mockResolvedValue({ data: { user: { id: USER_ID } } });
    setupSupabaseMocks();
  });

  it('returns 401 when unauthenticated', async () => {
    mockGetUser.mockResolvedValueOnce({ data: { user: null } });

    const res = await POST(
      new Request('http://localhost/api/interview/evaluate', {
        method: 'POST',
        body: JSON.stringify({ sessionId: SESSION_ID, applicationId: APP_ID }),
      })
    );

    expect(res.status).toBe(401);
    expect(mockGenerateJSON).not.toHaveBeenCalled();
  });

  it('returns 404 for cross-user or missing session', async () => {
    setupSupabaseMocks({ sessionFound: false });

    const res = await POST(
      new Request('http://localhost/api/interview/evaluate', {
        method: 'POST',
        body: JSON.stringify({ sessionId: SESSION_ID, applicationId: APP_ID }),
      })
    );

    expect(res.status).toBe(404);
    expect(mockGenerateJSON).not.toHaveBeenCalled();
  });

  it('returns 409 for duplicate evaluation without calling generateJSON', async () => {
    setupSupabaseMocks({ evaluationJson: { overall_score: 80 } });

    const res = await POST(
      new Request('http://localhost/api/interview/evaluate', {
        method: 'POST',
        body: JSON.stringify({ sessionId: SESSION_ID, applicationId: APP_ID }),
      })
    );

    expect(res.status).toBe(409);
    expect(mockGenerateJSON).not.toHaveBeenCalled();
  });

  it('returns 422 when persisted transcript is insufficient', async () => {
    setupSupabaseMocks({ transcript: [{ role: 'interviewer', text: 'Hello' }] });

    const res = await POST(
      new Request('http://localhost/api/interview/evaluate', {
        method: 'POST',
        body: JSON.stringify({ sessionId: SESSION_ID, applicationId: APP_ID }),
      })
    );

    expect(res.status).toBe(422);
    expect(mockGenerateJSON).not.toHaveBeenCalled();
  });

  it('calls generateJSON with exact config, uses persisted transcript, and persists evaluation', async () => {
    const evalOutput = {
      overall_score: 84,
      claim_defense_score: 88,
      gap_handling_score: 76,
      verified_strengths: ['TypeScript singleflight coalescing'],
      exposed_weaknesses: ['Redis clustering'],
      actionable_drills: [
        {
          question_asked: 'How did you handle Redis failover?',
          critique: 'Good circuit-breaker explanation; expand on cluster partitioning.',
          stronger_framing: 'Detail Redis Sentinel/Cluster quorum behavior.',
        },
      ],
    };
    mockGenerateJSON.mockResolvedValueOnce(evalOutput);

    const res = await POST(
      new Request('http://localhost/api/interview/evaluate', {
        method: 'POST',
        body: JSON.stringify({
          sessionId: SESSION_ID,
          applicationId: APP_ID,
          transcript: [{ role: 'user', text: 'FABRICATED_CLIENT_TRANSCRIPT' }],
        }),
      })
    );

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.evaluation).toEqual(evalOutput);

    const callArgs = mockGenerateJSON.mock.calls[0][0];
    expect(callArgs.tier).toBe('fast');
    expect(callArgs.task).toBe('interview_evaluate');
    expect(callArgs.sensitivity).toBe('personal');
    expect(callArgs.temperature).toBe(0.2);
    expect(callArgs.userId).toBe(USER_ID);
    expect(callArgs.prompt).toContain('singleflight request coalescing');
    expect(callArgs.prompt).not.toContain('FABRICATED_CLIENT_TRANSCRIPT');
    expect(mockSessionUpdate).toHaveBeenCalledTimes(1);
  });

  it('returns 503 when AI provider is unavailable without persisting evaluation', async () => {
    mockGenerateJSON.mockRejectedValueOnce(
      new providerModule.AIUnavailableError('Provider overloaded')
    );

    const res = await POST(
      new Request('http://localhost/api/interview/evaluate', {
        method: 'POST',
        body: JSON.stringify({ sessionId: SESSION_ID, applicationId: APP_ID }),
      })
    );

    expect(res.status).toBe(503);
    expect(mockSessionUpdate).not.toHaveBeenCalled();
  });

  it('returns 502 when model output fails schema validation', async () => {
    mockGenerateJSON.mockRejectedValueOnce(new z.ZodError([]));

    const res = await POST(
      new Request('http://localhost/api/interview/evaluate', {
        method: 'POST',
        body: JSON.stringify({ sessionId: SESSION_ID, applicationId: APP_ID }),
      })
    );

    expect(res.status).toBe(502);
    expect(mockSessionUpdate).not.toHaveBeenCalled();
  });
});
