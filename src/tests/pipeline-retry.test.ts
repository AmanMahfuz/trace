import { describe, it, expect, vi, beforeEach } from 'vitest';
import { POST } from '@/app/api/pipeline/retry/route';
import * as schemasModule from '@/lib/schemas';

const APP_ID = '11111111-1111-4111-8111-111111111111';
const USER_ID = 'user-retry-1';
const RUN_ID = 'run-retry-1';

const mockGetUser = vi.fn();
const mockFrom = vi.fn();
const mockDiffDelete = vi.fn();
const mockDiffInsert = vi.fn();
const mockAppUpdate = vi.fn();
const mockStepInsert = vi.fn();
const mockRunUpdate = vi.fn();

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    auth: { getUser: mockGetUser },
    from: mockFrom,
  })),
}));

vi.mock('@/lib/schemas', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/schemas')>();
  return {
    ...actual,
    planApplicationTailoring: vi.fn(),
  };
});

function setupSupabase(options?: {
  appFound?: boolean;
  claimResult?: { id: string } | null;
  simulateConcurrentClaim?: boolean;
}) {
  const appFound = options?.appFound ?? true;
  let claimCount = 0;

  mockDiffDelete.mockReturnValue({
    eq: vi.fn().mockReturnValue({
      eq: vi.fn().mockReturnValue({
        eq: vi.fn().mockResolvedValue({ error: null }),
      }),
    }),
  });
  mockDiffInsert.mockResolvedValue({ error: null });
  mockAppUpdate.mockReturnValue({
    eq: vi.fn().mockReturnValue({
      eq: vi.fn().mockResolvedValue({ error: null }),
    }),
  });
  mockStepInsert.mockResolvedValue({ error: null });

  mockRunUpdate.mockImplementation((payload: { status: string }) => {
    if (payload.status === 'running') {
      return {
        eq: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            neq: vi.fn().mockReturnValue({
              select: vi.fn().mockReturnValue({
                maybeSingle: vi.fn().mockImplementation(async () => {
                  claimCount++;
                  if (options?.simulateConcurrentClaim) {
                    return claimCount === 1
                      ? { data: { id: RUN_ID }, error: null }
                      : { data: null, error: null };
                  }
                  const data =
                    options?.claimResult !== undefined ? options.claimResult : { id: RUN_ID };
                  return { data, error: null };
                }),
              }),
            }),
          }),
        }),
      };
    }
    return {
      eq: vi.fn().mockReturnValue({
        eq: vi.fn().mockResolvedValue({ error: null }),
      }),
    };
  });

  mockFrom.mockImplementation((table: string) => {
    if (table === 'applications') {
      return {
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              single: vi.fn().mockResolvedValue(
                appFound
                  ? {
                      data: {
                        id: APP_ID,
                        canonical_profile_id: 'prof-1',
                        parsed_jd_json: { required_skills: ['TypeScript'] },
                        baseline_ats_score: 70,
                        gap_analysis_json: { framing_gaps: ['Highlight TypeScript'] },
                      },
                      error: null,
                    }
                  : { data: null, error: { message: 'Not found' } }
              ),
            }),
          }),
        }),
        update: mockAppUpdate,
      };
    }
    if (table === 'canonical_profiles') {
      return {
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              single: vi.fn().mockResolvedValue({
                data: { id: 'prof-1', parsed_json: { skills: ['TypeScript'] } },
                error: null,
              }),
            }),
          }),
        }),
      };
    }
    if (table === 'pipeline_runs') {
      return {
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              order: vi.fn().mockReturnValue({
                limit: vi.fn().mockReturnValue({
                  maybeSingle: vi.fn().mockResolvedValue({ data: { id: RUN_ID }, error: null }),
                }),
              }),
            }),
          }),
        }),
        update: mockRunUpdate,
      };
    }
    if (table === 'pipeline_steps') {
      return { insert: mockStepInsert };
    }
    if (table === 'resume_diffs') {
      return { delete: mockDiffDelete, insert: mockDiffInsert };
    }
    return {};
  });
}

describe('POST /api/pipeline/retry (Phase 6C.3.2)', () => {
  const mockGenerateDiffs = vi.mocked(schemasModule.planApplicationTailoring);

  beforeEach(() => {
    vi.clearAllMocks();
    mockGetUser.mockResolvedValue({ data: { user: { id: USER_ID } } });
    setupSupabase();
    mockGenerateDiffs.mockReturnValue({
      requirements: [],
      score: 82,
      fit: {
        band: 'strong',
        score: 82,
        mustCoverage: 82,
        headline: 'Strong fit',
        strengths: [],
        missingMustHaves: [],
        advice: [],
      },
      suggestions: [],
      emphasis: {},
      summaryFacts: [],
      trimCandidates: [],
      dbDiffs: [
        {
          section_path: 'experience[0].bullets[0]',
          original_text: 'Used TS',
          proposed_text: 'Built TypeScript services',
          reasoning: '[safe] Clearer impact',
          hallucination_flag: false,
          approval_status: 'pending',
        },
      ],
    });
  });

  it('returns 401 when unauthenticated', async () => {
    mockGetUser.mockResolvedValueOnce({ data: { user: null } });

    const res = await POST(
      new Request('http://localhost/api/pipeline/retry', {
        method: 'POST',
        body: JSON.stringify({ applicationId: APP_ID }),
      })
    );

    expect(res.status).toBe(401);
    expect(mockGenerateDiffs).not.toHaveBeenCalled();
  });

  it('returns 404 for cross-user or missing application', async () => {
    setupSupabase({ appFound: false });

    const res = await POST(
      new Request('http://localhost/api/pipeline/retry', {
        method: 'POST',
        body: JSON.stringify({ applicationId: APP_ID }),
      })
    );

    expect(res.status).toBe(404);
    expect(mockGenerateDiffs).not.toHaveBeenCalled();
  });

  it('claims run atomically, replaces only pending diffs, and leaves prep_plan_json untouched', async () => {
    const res = await POST(
      new Request('http://localhost/api/pipeline/retry', {
        method: 'POST',
        body: JSON.stringify({ applicationId: APP_ID }),
      })
    );

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json).toEqual({
      status: 'completed',
      diffsCount: 1,
      projectedAtsScore: 82,
    });
    expect(mockDiffDelete).toHaveBeenCalledTimes(1);
    expect(mockDiffInsert).toHaveBeenCalledTimes(1);
    const appUpdatePayload = mockAppUpdate.mock.calls[0][0] as Record<string, unknown>;
    expect(appUpdatePayload.prep_plan_json).toBeUndefined();
  });

  it('returns 409 when a run is already running (regardless of age) and skips AI work', async () => {
    setupSupabase({ claimResult: null });

    const res = await POST(
      new Request('http://localhost/api/pipeline/retry', {
        method: 'POST',
        body: JSON.stringify({ applicationId: APP_ID }),
      })
    );

    expect(res.status).toBe(409);
    expect(mockGenerateDiffs).not.toHaveBeenCalled();
  });

  it('allows only one concurrent retry attempt to succeed', async () => {
    setupSupabase({ simulateConcurrentClaim: true });

    const [res1, res2] = await Promise.all([
      POST(
        new Request('http://localhost/api/pipeline/retry', {
          method: 'POST',
          body: JSON.stringify({ applicationId: APP_ID }),
        })
      ),
      POST(
        new Request('http://localhost/api/pipeline/retry', {
          method: 'POST',
          body: JSON.stringify({ applicationId: APP_ID }),
        })
      ),
    ]);

    const statuses = [res1.status, res2.status].sort();
    expect(statuses).toEqual([200, 409]);
    expect(mockGenerateDiffs).toHaveBeenCalledTimes(1);
  });

  it('records failed step and failed run status when retry AI fails', async () => {
    mockGenerateDiffs.mockImplementationOnce(() => {
      throw new Error('AI timeout');
    });

    const res = await POST(
      new Request('http://localhost/api/pipeline/retry', {
        method: 'POST',
        body: JSON.stringify({ applicationId: APP_ID }),
      })
    );

    expect(res.status).toBe(500);
    expect(mockStepInsert).toHaveBeenCalledWith(
      expect.objectContaining({
        step_name: 'generate_diffs',
        status: 'failed',
        error: 'AI timeout',
      })
    );
    expect(mockRunUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        status: 'failed',
        current_step: 'generate_diffs',
      })
    );
  });
});
