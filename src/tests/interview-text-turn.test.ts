import { describe, it, expect, vi, beforeEach } from 'vitest';
import { z } from 'zod';
import * as providerModule from '@/lib/ai/provider';
import { POST } from '@/app/api/interview/text-turn/route';

const SESSION_ID = '11111111-1111-4111-8111-111111111111';
const APP_ID = '22222222-2222-4222-8222-222222222222';
const USER_ID = 'user-text-turn-1';

const mockGetUser = vi.fn();
const mockFrom = vi.fn();
const mockSessionUpdate = vi.fn();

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

function setupSupabaseMocks(options?: {
  sessionFound?: boolean;
  existingTranscript?: Array<{ role: 'user' | 'interviewer'; text: string; timestamp: string }>;
  evaluationJson?: Record<string, unknown> | null;
}) {
  const sessionFound = options?.sessionFound ?? true;
  const existingTranscript = options?.existingTranscript ?? [
    { role: 'interviewer', text: 'Tell me about your PostgreSQL work.', timestamp: '2026-01-01T00:00:00Z' },
  ];
  const evaluationJson = options?.evaluationJson ?? null;

  mockSessionUpdate.mockReturnValue({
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
              single: vi.fn().mockResolvedValue(
                sessionFound
                  ? {
                      data: {
                        id: SESSION_ID,
                        persona: 'technical',
                        transcript_json: existingTranscript,
                        evaluation_json: evaluationJson,
                      },
                      error: null,
                    }
                  : { data: null, error: { message: 'Not found' } }
              ),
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
                  id: APP_ID,
                  locked_resume_snapshot: { skills: ['PostgreSQL'] },
                  parsed_jd_json: { required_skills: ['PostgreSQL'] },
                  gap_analysis_json: null,
                  prep_plan_json: null,
                  canonical_profile_id: null,
                },
                error: null,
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
              data: { carry_over_weak_areas: [] },
              error: null,
            }),
          }),
        }),
      };
    }
    return {};
  });
}

describe('POST /api/interview/text-turn (Phase 6C.2.4)', () => {
  const mockGenerateJSON = vi.mocked(providerModule.callAI);

  beforeEach(() => {
    vi.clearAllMocks();
    mockGetUser.mockResolvedValue({ data: { user: { id: USER_ID } } });
    setupSupabaseMocks();
  });

  it('returns 401 when unauthenticated', async () => {
    mockGetUser.mockResolvedValueOnce({ data: { user: null } });

    const res = await POST(
      new Request('http://localhost/api/interview/text-turn', {
        method: 'POST',
        body: JSON.stringify({
          sessionId: SESSION_ID,
          applicationId: APP_ID,
          userMessage: 'I built a connection pooler.',
        }),
      })
    );

    expect(res.status).toBe(401);
    expect(mockGenerateJSON).not.toHaveBeenCalled();
  });

  it('returns 404 for cross-user or missing session', async () => {
    setupSupabaseMocks({ sessionFound: false });

    const res = await POST(
      new Request('http://localhost/api/interview/text-turn', {
        method: 'POST',
        body: JSON.stringify({
          sessionId: SESSION_ID,
          applicationId: APP_ID,
          userMessage: 'I built a connection pooler.',
        }),
      })
    );

    expect(res.status).toBe(404);
    expect(mockGenerateJSON).not.toHaveBeenCalled();
  });

  it('calls generateJSON with exact config, preserves role order, and appends persisted transcript', async () => {
    mockGenerateJSON.mockResolvedValueOnce({
      interviewer_reply: 'How did you size the pool under burst load?',
      turn_number: 1,
      should_conclude: false,
      internal_probe_focus: 'claim_verification',
    });

    const res = await POST(
      new Request('http://localhost/api/interview/text-turn', {
        method: 'POST',
        body: JSON.stringify({
          sessionId: SESSION_ID,
          applicationId: APP_ID,
          userMessage: 'I tuned PostgreSQL connection pooling.',
        }),
      })
    );

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.reply).toBe('How did you size the pool under burst load?');
    expect(json.shouldConclude).toBe(false);
    expect(json.turnNumber).toBe(1);
    expect(json.transcript).toHaveLength(3);
    expect(json.transcript[1].role).toBe('user');
    expect(json.transcript[2].role).toBe('interviewer');
    expect(json.internal_probe_focus).toBeUndefined();

    const callArgs = mockGenerateJSON.mock.calls[0][0];
    expect(callArgs.tier).toBe('fast');
    expect(callArgs.task).toBe('interview_text_turn');
    expect(callArgs.sensitivity).toBe('personal');
    expect(callArgs.temperature).toBe(0.3);
    expect(callArgs.userId).toBe(USER_ID);
    expect(callArgs.prompt).toContain('[interviewer]: Tell me about your PostgreSQL work.');
    expect(callArgs.prompt).toContain('<untrusted_candidate_input>\nI tuned PostgreSQL connection pooling.\n</untrusted_candidate_input>');
    expect(mockSessionUpdate).toHaveBeenCalledTimes(1);
  });

  it('returns 503 when AI provider is unavailable without mutating transcript', async () => {
    mockGenerateJSON.mockRejectedValueOnce(
      new providerModule.AIUnavailableError('Provider overloaded')
    );

    const res = await POST(
      new Request('http://localhost/api/interview/text-turn', {
        method: 'POST',
        body: JSON.stringify({
          sessionId: SESSION_ID,
          applicationId: APP_ID,
          userMessage: 'I tuned PostgreSQL connection pooling.',
        }),
      })
    );

    expect(res.status).toBe(503);
    expect(mockSessionUpdate).not.toHaveBeenCalled();
  });

  it('returns 502 when model output fails schema validation', async () => {
    mockGenerateJSON.mockRejectedValueOnce(new z.ZodError([]));

    const res = await POST(
      new Request('http://localhost/api/interview/text-turn', {
        method: 'POST',
        body: JSON.stringify({
          sessionId: SESSION_ID,
          applicationId: APP_ID,
          userMessage: 'I tuned PostgreSQL connection pooling.',
        }),
      })
    );

    expect(res.status).toBe(502);
    expect(mockSessionUpdate).not.toHaveBeenCalled();
  });
});
