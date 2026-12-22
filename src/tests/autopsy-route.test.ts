import { describe, it, expect, vi, beforeEach } from 'vitest';
import { z } from 'zod';
import * as providerModule from '@/lib/ai/provider';
import { AutopsyApiResponseSchema, AutopsyOutputSchema } from '@/lib/schemas/autopsy';
import { POST } from '@/app/api/applications/[id]/autopsy/route';

const APP_ID = '11111111-1111-4111-8111-111111111111';
const USER_ID = 'user-autopsy-1';

const mockGetUser = vi.fn();
const mockFrom = vi.fn();
const mockAppUpdate = vi.fn();
const mockProfileUpdate = vi.fn();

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

function setupSupabaseMocks(options?: { appFound?: boolean; outcome?: string | null }) {
  const appFound = options?.appFound ?? true;
  const outcome = options?.outcome ?? null;

  mockAppUpdate.mockReturnValue({
    eq: vi.fn().mockReturnValue({
      eq: vi.fn().mockResolvedValue({ error: null }),
    }),
  });
  mockProfileUpdate.mockReturnValue({
    eq: vi.fn().mockResolvedValue({ error: null }),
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
                        company_name: 'Acme Corp',
                        role_title: 'Backend Engineer',
                        outcome,
                        baseline_ats_score: 72,
                        tailored_ats_score: 84,
                        parsed_jd_json: { required_skills: ['PostgreSQL'] },
                        gap_analysis_json: { true_gaps: ['Distributed locking'] },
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
    if (table === 'interview_sessions') {
      return {
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              not: vi.fn().mockReturnValue({
                order: vi.fn().mockReturnValue({
                  limit: vi.fn().mockResolvedValue({ data: [] }),
                }),
              }),
            }),
          }),
        }),
      };
    }
    if (table === 'profiles') {
      return {
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            single: vi.fn().mockResolvedValue({
              data: {
                grad_year: 2025,
                branch: 'CS',
                aggregate_pct: 85,
                active_backlogs: 0,
                carry_over_weak_areas: ['SQL indexing'],
              },
            }),
          }),
        }),
        update: mockProfileUpdate,
      };
    }
    return {};
  });
}

describe('POST /api/applications/[id]/autopsy (Phase 6C.2.3)', () => {
  const mockGenerateJSON = vi.mocked(providerModule.callAI);

  beforeEach(() => {
    vi.clearAllMocks();
    mockGetUser.mockResolvedValue({ data: { user: { id: USER_ID } } });
    setupSupabaseMocks();
  });

  it('returns 401 when unauthenticated', async () => {
    mockGetUser.mockResolvedValueOnce({ data: { user: null } });

    const res = await POST(
      new Request(`http://localhost/api/applications/${APP_ID}/autopsy`, {
        method: 'POST',
        body: JSON.stringify({ stageReached: 'technical_round' }),
      }),
      { params: Promise.resolve({ id: APP_ID }) }
    );

    expect(res.status).toBe(401);
    expect(mockGenerateJSON).not.toHaveBeenCalled();
  });

  it('returns 404 for cross-user or missing application', async () => {
    setupSupabaseMocks({ appFound: false });

    const res = await POST(
      new Request(`http://localhost/api/applications/${APP_ID}/autopsy`, {
        method: 'POST',
        body: JSON.stringify({ stageReached: 'technical_round' }),
      }),
      { params: Promise.resolve({ id: APP_ID }) }
    );

    expect(res.status).toBe(404);
    expect(mockGenerateJSON).not.toHaveBeenCalled();
  });

  it('calls generateJSON with exact config, persists autopsy, and never mutates outcome', async () => {
    mockGenerateJSON.mockResolvedValueOnce({
      primary_failure_driver: 'interview_depth',
      root_cause_summary:
        'The candidate lacked hands-on experience with distributed locks. Follow-up probing exposed gaps in lease expiry handling.',
      evidence_points: ['Gap analysis flagged Distributed locking'],
      carry_over_weak_areas: ['Distributed locking & lease expiry'],
      next_arena_drill_focus: 'Drill Redis/etcd lease-based locking tradeoffs.',
    });

    const res = await POST(
      new Request(`http://localhost/api/applications/${APP_ID}/autopsy`, {
        method: 'POST',
        body: JSON.stringify({
          stageReached: 'technical_round',
          recruiterFeedback: 'Needed stronger systems depth',
        }),
      }),
      { params: Promise.resolve({ id: APP_ID }) }
    );

    expect(res.status).toBe(200);
    const json = await res.json();
    const validated = AutopsyApiResponseSchema.parse(json);
    expect(validated.application.outcome).toBeNull();
    expect(validated.autopsy?.primary_failure_driver).toBe('interview_depth');

    const callArgs = mockGenerateJSON.mock.calls[0][0];
    expect(callArgs.tier).toBe('fast');
    expect(callArgs.task).toBe('autopsy');
    expect(callArgs.sensitivity).toBe('personal');
    expect(callArgs.temperature).toBe(0.2);
    expect(callArgs.userId).toBe(USER_ID);
    expect(callArgs.schema).toBe(AutopsyOutputSchema);

    const updatePayload = mockAppUpdate.mock.calls[0][0] as Record<string, unknown>;
    expect(updatePayload.outcome).toBeUndefined();
    expect(updatePayload.rejection_autopsy_json).toBeDefined();
  });

  it('returns 503 when AI provider is unavailable', async () => {
    mockGenerateJSON.mockRejectedValueOnce(
      new providerModule.AIUnavailableError('Provider overloaded')
    );

    const res = await POST(
      new Request(`http://localhost/api/applications/${APP_ID}/autopsy`, {
        method: 'POST',
        body: JSON.stringify({ stageReached: 'technical_round' }),
      }),
      { params: Promise.resolve({ id: APP_ID }) }
    );

    expect(res.status).toBe(503);
    expect(mockAppUpdate).not.toHaveBeenCalled();
  });

  it('returns 502 when model output fails schema validation', async () => {
    mockGenerateJSON.mockRejectedValueOnce(new z.ZodError([]));

    const res = await POST(
      new Request(`http://localhost/api/applications/${APP_ID}/autopsy`, {
        method: 'POST',
        body: JSON.stringify({ stageReached: 'technical_round' }),
      }),
      { params: Promise.resolve({ id: APP_ID }) }
    );

    expect(res.status).toBe(502);
    expect(mockAppUpdate).not.toHaveBeenCalled();
  });
});
