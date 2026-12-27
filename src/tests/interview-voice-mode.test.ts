import { beforeEach, describe, expect, it, vi } from 'vitest';
import { POST } from '@/app/api/interview/start/route';

const APP_ID = '22222222-2222-4222-8222-222222222222';
const SESSION_ID = '11111111-1111-4111-8111-111111111111';
const USER_ID = 'user-voice-1';

const mockGetUser = vi.fn();
const mockFrom = vi.fn();
const mockRpc = vi.fn();
const mockInsert = vi.fn();

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    auth: { getUser: mockGetUser },
    from: mockFrom,
    rpc: mockRpc,
  })),
}));

vi.mock('@google/genai', () => ({
  GoogleGenAI: class {
    authTokens = {
      create: vi.fn().mockResolvedValue({ name: 'ephemeral-token' }),
    };
  },
}));

describe('POST /api/interview/start (browser voice sparring vs paid live audio)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetUser.mockResolvedValue({ data: { user: { id: USER_ID } } });
    mockInsert.mockReturnValue({
      select: vi.fn().mockReturnValue({
        single: vi.fn().mockResolvedValue({ data: { id: SESSION_ID }, error: null }),
      }),
    });

    mockFrom.mockImplementation((table: string) => {
      if (table === 'applications') {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                single: vi.fn().mockResolvedValue({ data: { id: APP_ID }, error: null }),
              }),
            }),
          }),
        };
      }
      if (table === 'interview_sessions') {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                is: vi.fn().mockReturnValue({
                  order: vi.fn().mockReturnValue({
                    limit: vi.fn().mockReturnValue({
                      maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
                    }),
                  }),
                }),
              }),
            }),
          }),
          insert: mockInsert,
        };
      }
      return {};
    });
  });

  it('creates a free persisted voice session with mode="voice" without hitting credit RPC', async () => {
    const res = await POST(
      new Request('http://localhost/api/interview/start', {
        method: 'POST',
        body: JSON.stringify({
          applicationId: APP_ID,
          persona: 'technical_lead',
          mode: 'voice',
          openingQuestion: 'Walk me through your Task Tracker API.',
          durationMinutes: 10,
        }),
      })
    );

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.sessionId).toBe(SESSION_ID);
    expect(json.wsUrl).toBeNull();
    expect(mockRpc).not.toHaveBeenCalled();
    expect(mockInsert).toHaveBeenCalledWith(
      expect.objectContaining({
        application_id: APP_ID,
        user_id: USER_ID,
        persona: 'technical_lead',
        mode: 'voice',
      })
    );
  });

  it('charges credits via RPC and returns 402 when liveAudio=true and balance is insufficient', async () => {
    mockRpc.mockResolvedValueOnce({
      data: { success: false, error: 'INSUFFICIENT_CREDITS' },
      error: null,
    });

    const res = await POST(
      new Request('http://localhost/api/interview/start', {
        method: 'POST',
        body: JSON.stringify({
          applicationId: APP_ID,
          persona: 'technical_lead',
          mode: 'voice',
          liveAudio: true,
        }),
      })
    );

    expect(res.status).toBe(402);
    expect(mockRpc).toHaveBeenCalledWith(
      'start_interview_session_with_credit',
      expect.objectContaining({ p_user_id: USER_ID, p_application_id: APP_ID })
    );
  });
});
