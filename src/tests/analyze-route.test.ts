import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { POST } from '@/app/api/analyze/route';

const mockGetUser = vi.fn();
const mockFrom = vi.fn();
const mockRunUpdate = vi.fn();
const mockStepUpdate = vi.fn();
const mockRunIngestAgent = vi.fn();
const mockRunJobReaderAgent = vi.fn();
const mockRunMatcherAgent = vi.fn();
const mockRunTailorAgent = vi.fn();

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    auth: { getUser: mockGetUser },
    from: mockFrom,
  })),
}));

vi.mock('@/lib/rate-limit', () => ({
  checkRateLimit: vi.fn().mockResolvedValue(true),
}));

vi.mock('@/lib/ghost', () => ({
  evaluateGhostRisk: vi.fn().mockReturnValue({ score: 10, flags: [] }),
}));

vi.mock('@/lib/odds', () => ({
  computeSkillCoverage: vi.fn().mockReturnValue(80),
  computeProofStrength: vi.fn().mockReturnValue(75),
  computeLevelFit: vi.fn().mockReturnValue(85),
  computeApplicationQuality: vi.fn().mockReturnValue(80),
  computeOdds: vi.fn().mockReturnValue({ score: 80, band: 'Strong' }),
}));

vi.mock('@/lib/ai/provider', () => ({
  router: {},
}));

vi.mock('@trace/engine', () => ({
  runIngestAgent: (...args: unknown[]) => mockRunIngestAgent(...args),
  runJobReaderAgent: (...args: unknown[]) => mockRunJobReaderAgent(...args),
  runMatcherAgent: (...args: unknown[]) => mockRunMatcherAgent(...args),
  runTailorAgent: (...args: unknown[]) => mockRunTailorAgent(...args),
}));

function createFormRequest() {
  const form = new FormData();
  form.append('resumeId', 'res-1');
  form.append('jobText', 'Senior Backend Engineer with TypeScript and PostgreSQL experience.');
  return new NextRequest('http://localhost/api/analyze', {
    method: 'POST',
    body: form,
  });
}

function setupSupabase(options?: { failStepPersist?: boolean; failRunPersist?: boolean }) {
  mockStepUpdate.mockImplementation(() => ({
    eq: vi.fn().mockReturnValue({
      eq: vi.fn().mockImplementation(async () => {
        if (options?.failStepPersist) {
          throw new Error('Secondary step update failed');
        }
        return { error: null };
      }),
    }),
  }));

  mockRunUpdate.mockImplementation((payload: { status: string }) => ({
    eq: vi.fn().mockImplementation(async () => {
      if (payload.status === 'failed' && options?.failRunPersist) {
        throw new Error('Secondary run update failed');
      }
      return { error: null };
    }),
  }));

  mockFrom.mockImplementation((table: string) => {
    if (table === 'resumes') {
      return {
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              single: vi.fn().mockResolvedValue({
                data: { id: 'res-1', parsed: { skills: ['TypeScript'], experience: [] }, storage_path: 'p' },
                error: null,
              }),
            }),
          }),
        }),
      };
    }
    if (table === 'jobs') {
      return {
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockResolvedValue({ count: 0 }),
        }),
        insert: vi.fn().mockReturnValue({
          select: vi.fn().mockReturnValue({
            single: vi.fn().mockResolvedValue({ data: { id: 'job-1' }, error: null }),
          }),
        }),
        update: vi.fn().mockReturnValue({
          eq: vi.fn().mockResolvedValue({ error: null }),
        }),
      };
    }
    if (table === 'applications') {
      return {
        insert: vi.fn().mockReturnValue({
          select: vi.fn().mockReturnValue({
            single: vi.fn().mockResolvedValue({ data: { id: 'app-1' }, error: null }),
          }),
        }),
        update: vi.fn().mockReturnValue({
          eq: vi.fn().mockResolvedValue({ error: null }),
        }),
      };
    }
    if (table === 'pipeline_runs') {
      return {
        insert: vi.fn().mockReturnValue({
          select: vi.fn().mockReturnValue({
            single: vi.fn().mockResolvedValue({ data: { id: 'run-1' }, error: null }),
          }),
        }),
        update: mockRunUpdate,
      };
    }
    if (table === 'pipeline_steps') {
      return {
        insert: vi.fn().mockResolvedValue({ error: null }),
        update: mockStepUpdate,
      };
    }
    if (table === 'profiles') {
      return {
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
          }),
        }),
      };
    }
    return {};
  });
}

describe('POST /api/analyze (Phase 6C.3.3)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetUser.mockResolvedValue({ data: { user: { id: 'user-analyze-1' } } });
    setupSupabase();
    mockRunJobReaderAgent.mockResolvedValue({
      data: {
        roleTitle: 'Backend Engineer',
        companyName: 'Acme',
        mustHaveSkills: ['TypeScript'],
        niceToHaveSkills: [],
        requirements: [],
      },
    });
    mockRunMatcherAgent.mockResolvedValue({
      data: {
        matchedMustHave: ['TypeScript'],
        missingMustHave: [],
        matchedNiceToHave: [],
        missingNiceToHave: [],
      },
    });
    mockRunTailorAgent.mockResolvedValue({
      suggestions: [],
    });
  });

  it('awaits pipeline completion before returning HTTP 200 with status completed', async () => {
    let resolveJobReader!: (v: unknown) => void;
    mockRunJobReaderAgent.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveJobReader = resolve;
      })
    );

    let settled = false;
    const responsePromise = POST(createFormRequest()).then((res) => {
      settled = true;
      return res;
    });

    await new Promise((r) => setTimeout(r, 20));
    expect(settled).toBe(false);

    resolveJobReader({
      data: {
        roleTitle: 'Backend Engineer',
        companyName: 'Acme',
        mustHaveSkills: ['TypeScript'],
        niceToHaveSkills: [],
        requirements: [],
      },
    });

    const res = await responsePromise;
    expect(settled).toBe(true);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json).toEqual({
      applicationId: 'app-1',
      runId: 'run-1',
      status: 'completed',
    });
  });

  it('returns HTTP 500 on pipeline failure, attributes failing step, and preserves original error even if failure persistence fails', async () => {
    setupSupabase({ failStepPersist: true, failRunPersist: true });
    mockRunJobReaderAgent.mockRejectedValueOnce(new Error('JobReader AI timeout'));

    const res = await POST(createFormRequest());
    expect(res.status).toBe(500);
    const json = await res.json();
    expect(json.error).toBe('JobReader AI timeout');
    expect(mockStepUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'failed', error: 'JobReader AI timeout' })
    );
    expect(mockRunUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'failed', current_step: 'job_read' })
    );
  });

  it('attributes match stage failure to match', async () => {
    mockRunMatcherAgent.mockRejectedValueOnce(new Error('Matcher AI error'));

    const res = await POST(createFormRequest());
    expect(res.status).toBe(500);
    expect(mockRunUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'failed', current_step: 'match' })
    );
  });

  it('rejects empty or short job descriptions with HTTP 400 before running AI', async () => {
    const form = new FormData();
    form.append('resumeId', 'res-1');
    form.append('jobText', 'Too short');
    const req = new NextRequest('http://localhost/api/analyze', {
      method: 'POST',
      body: form,
    });

    const res = await POST(req);
    expect(res.status).toBe(400);
    expect(mockRunJobReaderAgent).not.toHaveBeenCalled();
  });
});
