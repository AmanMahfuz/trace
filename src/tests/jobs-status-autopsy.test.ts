import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mockGetUser = vi.fn();
const mockUpdateEq2 = vi.fn();
const mockUpdateEq1 = vi.fn();
const mockUpdate = vi.fn();
const mockSingle = vi.fn();
const mockLimit = vi.fn();
const mockCallAI = vi.fn();

const mockFrom = vi.fn((table: string) => {
  if (table === 'applications') {
    return {
      select: () => ({
        eq: () => ({
          eq: () => ({
            single: mockSingle,
          }),
        }),
      }),
      update: mockUpdate,
    };
  }
  if (table === 'interview_sessions') {
    return {
      select: () => ({
        eq: () => ({
          eq: () => ({
            not: () => ({
              order: () => ({
                limit: mockLimit,
              }),
            }),
          }),
        }),
      }),
    };
  }
  if (table === 'profiles') {
    return {
      select: () => ({
        eq: () => ({
          single: vi.fn().mockResolvedValue({
            data: {
              grad_year: 2025,
              branch: 'CS',
              aggregate_pct: 84,
              active_backlogs: 0,
              carry_over_weak_areas: ['Existing topic'],
            },
            error: null,
          }),
        }),
      }),
      update: () => ({
        eq: vi.fn().mockResolvedValue({ error: null }),
      }),
    };
  }
  return {};
});

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: mockGetUser },
    from: mockFrom,
  }),
}));

vi.mock('@/lib/ai/provider', () => ({
  callAI: (...args: unknown[]) => mockCallAI(...args),
}));

const VALID_APP_ID = '596a6fc9-4837-4cbe-a474-4feef94635b4';

describe('/api/applications/[id] PATCH & /autopsy routes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetUser.mockResolvedValue({ data: { user: { id: 'user-1' } } });
    mockUpdateEq2.mockResolvedValue({ error: null });
    mockUpdateEq1.mockReturnValue({ eq: mockUpdateEq2 });
    mockUpdate.mockReturnValue({ eq: mockUpdateEq1 });
    mockLimit.mockResolvedValue({ data: [], error: null });
  });

  it('PATCH /api/applications/[id] rejects unauthenticated requests with 401', async () => {
    mockGetUser.mockResolvedValueOnce({ data: { user: null } });
    const { PATCH } = await import('@/app/api/applications/[id]/route');
    const req = new NextRequest(`http://localhost/api/applications/${VALID_APP_ID}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'applied' }),
    });
    const res = await PATCH(req, { params: Promise.resolve({ id: VALID_APP_ID }) });
    expect(res.status).toBe(401);
  });

  it('PATCH /api/applications/[id] rejects invalid statuses with 400', async () => {
    const { PATCH } = await import('@/app/api/applications/[id]/route');
    const req = new NextRequest(`http://localhost/api/applications/${VALID_APP_ID}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'ghosted_invalid' }),
    });
    const res = await PATCH(req, { params: Promise.resolve({ id: VALID_APP_ID }) });
    expect(res.status).toBe(400);
  });

  it('PATCH /api/applications/[id] saves valid offer and rejected statuses', async () => {
    const { PATCH } = await import('@/app/api/applications/[id]/route');
    for (const status of ['saved', 'applied', 'interview', 'offer', 'rejected'] as const) {
      const req = new NextRequest(`http://localhost/api/applications/${VALID_APP_ID}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      const res = await PATCH(req, { params: Promise.resolve({ id: VALID_APP_ID }) });
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ success: true, status });
      expect(mockUpdate).toHaveBeenCalledWith({ status });
    }
  });

  it('GET /api/applications/[id]/autopsy rejects invalid UUID (400) and unauthed (401)', async () => {
    const { GET } = await import('@/app/api/applications/[id]/autopsy/route');
    const badRes = await GET(new Request('http://localhost'), {
      params: Promise.resolve({ id: 'not-a-uuid' }),
    });
    expect(badRes.status).toBe(400);

    mockGetUser.mockResolvedValueOnce({ data: { user: null } });
    const unauthRes = await GET(new Request('http://localhost'), {
      params: Promise.resolve({ id: VALID_APP_ID }),
    });
    expect(unauthRes.status).toBe(401);
  });

  it('GET /api/applications/[id]/autopsy returns saved autopsy', async () => {
    mockSingle.mockResolvedValueOnce({
      data: {
        id: VALID_APP_ID,
        company_name: 'NovaVector AI',
        role_title: 'Junior Full-Stack Engineer',
        outcome: 'rejected',
        baseline_ats_score: 66,
        tailored_ats_score: 76,
        rejection_autopsy_json: {
          primary_failure_driver: 'interview_depth',
          root_cause_summary: 'Insufficient depth on CI/CD failure cases.',
          evidence_points: ['Failed to explain runner debugging.'],
          carry_over_weak_areas: ['CI/CD failure recovery'],
          next_arena_drill_focus: 'Drill GitHub Actions debugging scenarios.',
          stage_reached: 'technical_round',
        },
      },
      error: null,
    });

    const { GET } = await import('@/app/api/applications/[id]/autopsy/route');
    const res = await GET(new Request('http://localhost'), {
      params: Promise.resolve({ id: VALID_APP_ID }),
    });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.autopsy.primary_failure_driver).toBe('interview_depth');
    expect(json.application.company_name).toBe('NovaVector AI');
  });

  it('POST /api/applications/[id]/autopsy generates & persists diagnosis without mutating outcome', async () => {
    mockSingle.mockResolvedValueOnce({
      data: {
        id: VALID_APP_ID,
        company_name: 'NovaVector AI',
        role_title: 'Junior Full-Stack Engineer',
        outcome: null,
        baseline_ats_score: 66,
        tailored_ats_score: 76,
        parsed_jd_json: { required_skills: ['CI/CD', 'RAG'] },
        gap_analysis_json: { true_gaps: ['RAG'] },
      },
      error: null,
    });
    mockCallAI.mockResolvedValueOnce({
      primary_failure_driver: 'true_skill_gap',
      root_cause_summary: 'Missing hands-on RAG pipeline experience.',
      evidence_points: ['JD requires RAG pipelines, currently listed as a gap.'],
      carry_over_weak_areas: ['RAG architecture'],
      next_arena_drill_focus: 'Design a minimal retrieval pipeline from scratch.',
    });

    const { POST } = await import('@/app/api/applications/[id]/autopsy/route');
    const req = new Request(`http://localhost/api/applications/${VALID_APP_ID}/autopsy`, {
      method: 'POST',
      body: JSON.stringify({
        stageReached: 'technical_round',
        selfReflection: 'Needed stronger RAG examples.',
      }),
    });
    const res = await POST(req, { params: Promise.resolve({ id: VALID_APP_ID }) });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.autopsy.primary_failure_driver).toBe('true_skill_gap');
    const updateArg = mockUpdate.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(updateArg).toHaveProperty('rejection_autopsy_json');
    expect(updateArg).not.toHaveProperty('outcome');
  });
});
