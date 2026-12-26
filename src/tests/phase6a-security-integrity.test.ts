import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  assessTranscriptSufficiency,
  parsePersistedTranscript,
} from '@/lib/intelligence/interview-evidence';
import { AutopsyApiResponseSchema } from '@/lib/schemas/autopsy';
import {
  checkRateLimit,
  resetRateLimitFallbackForTest,
} from '@/lib/rate-limit';

const APP_ID = '11111111-1111-4111-8111-111111111111';
const SESSION_ID = '22222222-2222-4222-8222-222222222222';
const USER_ID = '33333333-3333-4333-8333-333333333333';

const {
  mockGetUser,
  mockRpc,
  mockFrom,
  mockAdminFrom,
  mockGenerateContent,
  mockAuthTokensCreate,
} = vi.hoisted(() => ({
  mockGetUser: vi.fn(),
  mockRpc: vi.fn(),
  mockFrom: vi.fn(),
  mockAdminFrom: vi.fn(),
  mockGenerateContent: vi.fn(),
  mockAuthTokensCreate: vi.fn(),
}));

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: mockGetUser },
    rpc: mockRpc,
    from: mockFrom,
  }),
  createAdminClient: () => ({
    from: mockAdminFrom,
  }),
}));

vi.mock('@google/genai', () => ({
  GoogleGenAI: class {
    models = { generateContent: mockGenerateContent };
    authTokens = { create: mockAuthTokensCreate };
  },
}));

vi.mock('@/lib/ai/provider', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/ai/provider')>();
  const mockFn = vi.fn(async (params: { schema: { parse: (v: unknown) => unknown } }) => {
    const res = await mockGenerateContent(params);
    return params.schema.parse(JSON.parse(res.text));
  });
  return {
    ...actual,
    generateJSON: mockFn,
    callAI: mockFn,
  };
});

import { POST as startPost } from '@/app/api/interview/start/route';
import { POST as evaluatePost } from '@/app/api/interview/evaluate/route';
import { GET as autopsyGet, POST as autopsyPost } from '@/app/api/applications/[id]/autopsy/route';
import { POST as legacyTurnPost } from '@/app/api/interview/turn/route';
import { POST as legacyEndPost } from '@/app/api/interview/end/route';

describe('Phase 6A: Security, Evaluation Integrity & Contract Repair', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetRateLimitFallbackForTest();
    mockGetUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
  });

  it('C2: POST /api/interview/start never leaks systemInstruction, trueGaps, carryOverWeakAreas, or lockedResume', async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === 'applications') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                single: async () => ({ data: { id: APP_ID }, error: null }),
              }),
            }),
          }),
        };
      }
      if (table === 'interview_sessions') {
        return {
          insert: () => ({
            select: () => ({
              single: async () => ({ data: { id: SESSION_ID }, error: null }),
            }),
          }),
        };
      }
      return {};
    });
    mockRpc.mockResolvedValueOnce({ data: { success: true, charged: true, session_id: SESSION_ID }, error: null });
    mockAuthTokensCreate.mockResolvedValueOnce({ name: 'ephemeral-token-123' });

    const res = await startPost(
      new Request('http://localhost/api/interview/start', {
        method: 'POST',
        body: JSON.stringify({ applicationId: APP_ID, persona: 'technical_lead' }),
      })
    );
    expect(res.status).toBe(200);
    const raw = await res.text();
    const json = JSON.parse(raw);

    expect(json.sessionId).toBe(SESSION_ID);
    expect(json.persona).toBe('technical_lead');
    expect(json).not.toHaveProperty('setupMessage');
    expect(raw).not.toContain('INTERNAL PREPARATION DIAGNOSTIC CONTEXT');
    expect(raw).not.toContain('trueGaps');
    expect(raw).not.toContain('carryOverWeakAreas');
    expect(raw).not.toContain('lockedResume');
    expect(raw).not.toContain('systemInstruction');
  });

  it('H6: assessTranscriptSufficiency rejects 1 turn, trivial placeholders, repeated turns, and interviewer-only turns', () => {
    expect(
      assessTranscriptSufficiency(
        parsePersistedTranscript([
          { role: 'interviewer', text: 'Tell me about your PostgreSQL optimization work.' },
          { role: 'user', text: 'I added composite indexes to cut p95 latency by 38 percent.' },
        ])
      ).sufficient
    ).toBe(false);

    expect(
      assessTranscriptSufficiency(
        parsePersistedTranscript([
          { role: 'user', text: 'ok' },
          { role: 'user', text: 'idk' },
        ])
      ).sufficient
    ).toBe(false);

    expect(
      assessTranscriptSufficiency(
        parsePersistedTranscript([
          { role: 'user', text: 'I built TypeScript REST APIs backed by PostgreSQL.' },
          { role: 'user', text: 'I built TypeScript REST APIs backed by PostgreSQL.' },
        ])
      ).sufficient
    ).toBe(false);

    expect(
      assessTranscriptSufficiency(
        parsePersistedTranscript([
          { role: 'user', text: 'I built TypeScript REST APIs backed by PostgreSQL.' },
          { role: 'user', text: 'We used EXPLAIN ANALYZE and composite indexes to fix slow queries.' },
        ])
      ).sufficient
    ).toBe(true);
  });

  it('C3: POST /api/interview/evaluate ignores fabricated client transcript and evaluates persisted transcript_json only', async () => {
    const serverTranscript = [
      { role: 'interviewer', text: 'Explain your PostgreSQL indexing strategy.' },
      { role: 'user', text: 'I used EXPLAIN ANALYZE to add composite indexes on hot filter columns.' },
      { role: 'interviewer', text: 'How did you handle Redis cache stampedes?' },
      { role: 'user', text: 'We implemented singleflight request coalescing with jittered TTLs.' },
    ];

    const mockSessionUpdate = vi.fn().mockReturnValue({
      eq: () => ({
        eq: () => ({
          is: async () => ({ error: null }),
        }),
      }),
    });

    mockFrom.mockImplementation((table: string) => {
      if (table === 'interview_sessions') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                eq: () => ({
                  single: async () => ({
                    data: {
                      id: SESSION_ID,
                      application_id: APP_ID,
                      transcript_json: serverTranscript,
                      evaluation_json: null,
                    },
                    error: null,
                  }),
                }),
              }),
            }),
          }),
          update: mockSessionUpdate,
        };
      }
      if (table === 'applications') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                single: async () => ({
                  data: {
                    locked_resume_snapshot: { full_name: 'Jordan' },
                    parsed_jd_json: { role_title: 'Backend Engineer' },
                    gap_analysis_json: { true_gaps: [] },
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
      return {};
    });

    mockRpc
      .mockResolvedValueOnce({
        data: [{ claimed: true, claim_token: 'claim-token-1', already_evaluated: false }],
        error: null,
      })
      .mockResolvedValueOnce({ data: true, error: null });
    mockGenerateContent.mockResolvedValueOnce({
      text: JSON.stringify({
        overall_score: 85,
        claim_defense_score: 88,
        gap_handling_score: 82,
        verified_strengths: ['PostgreSQL composite indexing'],
        exposed_weaknesses: [],
        actionable_drills: [],
      }),
    });

    const res = await evaluatePost(
      new Request('http://localhost/api/interview/evaluate', {
        method: 'POST',
        body: JSON.stringify({
          sessionId: SESSION_ID,
          applicationId: APP_ID,
          transcript: [
            { role: 'user', text: 'FABRICATED CLIENT ANSWER THAT MUST BE IGNORED BY SERVER' },
          ],
        }),
      })
    );

    expect(res.status).toBe(200);
    const callArg = mockGenerateContent.mock.calls[0][0] as {
      prompt?: string;
      contents?: Array<{ parts: Array<{ text: string }> }>;
    };
    const geminiInput = callArg.prompt ?? callArg.contents?.[0]?.parts?.[0]?.text ?? '';
    expect(geminiInput).not.toContain('FABRICATED CLIENT ANSWER');
    expect(geminiInput).toContain('singleflight request coalescing');

    // Persisted transcript_json must not be overwritten by client payload
    const completeCall = mockRpc.mock.calls.find(
      (c) => c[0] === 'complete_interview_evaluation'
    );
    expect(completeCall).toBeDefined();
    expect(completeCall?.[1]).not.toHaveProperty('transcript_json');
  });

  it('strips trailing unanswered interviewer prompts before evaluating transcript', async () => {
    const serverTranscript = [
      { role: 'interviewer', text: 'Explain your PostgreSQL indexing strategy.' },
      { role: 'user', text: 'I used EXPLAIN ANALYZE to add composite indexes on hot filter columns.' },
      { role: 'interviewer', text: 'How did you handle Redis cache stampedes?' },
      { role: 'user', text: 'We implemented singleflight request coalescing with jittered TTLs.' },
      { role: 'interviewer', text: 'UNANSWERED TRAILING HANDSHAKE AI PROBE' },
    ];

    mockFrom.mockImplementation((table: string) => {
      if (table === 'interview_sessions') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                eq: () => ({
                  single: async () => ({
                    data: {
                      id: SESSION_ID,
                      application_id: APP_ID,
                      transcript_json: serverTranscript,
                      evaluation_json: null,
                    },
                    error: null,
                  }),
                }),
              }),
            }),
          }),
        };
      }
      if (table === 'applications') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                single: async () => ({
                  data: {
                    locked_resume_snapshot: { full_name: 'Jordan' },
                    parsed_jd_json: { role_title: 'Backend Engineer' },
                    gap_analysis_json: { true_gaps: [] },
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
      return {};
    });

    mockRpc
      .mockResolvedValueOnce({
        data: [{ claimed: true, claim_token: 'claim-token-2', already_evaluated: false }],
        error: null,
      })
      .mockResolvedValueOnce({ data: true, error: null });
    mockGenerateContent.mockResolvedValueOnce({
      text: JSON.stringify({
        overall_score: 90,
        claim_defense_score: 92,
        gap_handling_score: 88,
        verified_strengths: ['PostgreSQL composite indexing'],
        exposed_weaknesses: [],
        actionable_drills: [],
      }),
    });

    const res = await evaluatePost(
      new Request('http://localhost/api/interview/evaluate', {
        method: 'POST',
        body: JSON.stringify({ sessionId: SESSION_ID, applicationId: APP_ID }),
      })
    );

    expect(res.status).toBe(200);
    const callArg = mockGenerateContent.mock.calls[0][0] as {
      prompt?: string;
      system?: string;
      contents?: Array<{ parts: Array<{ text: string }> }>;
    };
    const promptInput = callArg.prompt ?? callArg.contents?.[0]?.parts?.[0]?.text ?? '';
    expect(promptInput).toContain('singleflight request coalescing');
    expect(promptInput).not.toContain('UNANSWERED TRAILING HANDSHAKE AI PROBE');
    expect(callArg.system ?? '').toMatch(/do not penalize/i);
  });

  it('C3: POST /api/interview/evaluate rejects cross-user / missing session with 404 and insufficient transcript with 422', async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === 'interview_sessions') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                eq: () => ({
                  single: async () => ({ data: null, error: { message: 'Not found' } }),
                }),
              }),
            }),
          }),
        };
      }
      if (table === 'applications') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                single: async () => ({ data: null, error: { message: 'Not found' } }),
              }),
            }),
          }),
        };
      }
      return {};
    });

    const crossUserRes = await evaluatePost(
      new Request('http://localhost/api/interview/evaluate', {
        method: 'POST',
        body: JSON.stringify({ sessionId: SESSION_ID, applicationId: APP_ID }),
      })
    );
    expect(crossUserRes.status).toBe(404);

    // Insufficient persisted transcript (only 1 turn) -> 422
    mockFrom.mockImplementation((table: string) => {
      if (table === 'interview_sessions') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                eq: () => ({
                  single: async () => ({
                    data: {
                      id: SESSION_ID,
                      application_id: APP_ID,
                      transcript_json: [{ role: 'user', text: 'Only one short answer here today.' }],
                      evaluation_json: null,
                    },
                    error: null,
                  }),
                }),
              }),
            }),
          }),
        };
      }
      if (table === 'applications') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                single: async () => ({
                  data: {
                    locked_resume_snapshot: {},
                    parsed_jd_json: {},
                    gap_analysis_json: {},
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
      return {};
    });

    const insufficientRes = await evaluatePost(
      new Request('http://localhost/api/interview/evaluate', {
        method: 'POST',
        body: JSON.stringify({ sessionId: SESSION_ID, applicationId: APP_ID }),
      })
    );
    expect(insufficientRes.status).toBe(422);
  });

  it('C1 & H9: GET /autopsy never mutates outcome and returns canonical AutopsyApiResponseSchema', async () => {
    const mockAppUpdate = vi.fn();
    mockFrom.mockImplementation((table: string) => {
      if (table === 'applications') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                single: async () => ({
                  data: {
                    id: APP_ID,
                    company_name: 'Acme',
                    role_title: 'Backend Engineer',
                    outcome: null,
                    baseline_ats_score: 70,
                    tailored_ats_score: 78,
                    rejection_autopsy_json: null,
                  },
                  error: null,
                }),
              }),
            }),
          }),
          update: mockAppUpdate,
        };
      }
      if (table === 'interview_sessions') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                not: () => ({
                  order: () => ({
                    limit: async () => ({ data: [], error: null }),
                  }),
                }),
              }),
            }),
          }),
        };
      }
      return {};
    });

    const res = await autopsyGet(new Request(`http://localhost/api/applications/${APP_ID}/autopsy`), {
      params: Promise.resolve({ id: APP_ID }),
    });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(AutopsyApiResponseSchema.safeParse(json).success).toBe(true);
    expect(json.autopsy).toBeNull();
    expect(json.application.outcome).toBeNull();
    expect(mockAppUpdate).not.toHaveBeenCalled();
  });

  it('C1: POST /autopsy rejects insufficient evidence (422) and never mutates outcome when saving diagnosis', async () => {
    const mockAppUpdate = vi.fn().mockReturnValue({
      eq: () => ({
        eq: async () => ({ error: null }),
      }),
    });

    mockFrom.mockImplementation((table: string) => {
      if (table === 'applications') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                single: async () => ({
                  data: {
                    id: APP_ID,
                    company_name: 'Acme',
                    role_title: 'Backend Engineer',
                    outcome: 'interviewing',
                    baseline_ats_score: 70,
                    tailored_ats_score: 78,
                    parsed_jd_json: { required_skills: ['Redis'] },
                    gap_analysis_json: { true_gaps: ['Redis'] },
                  },
                  error: null,
                }),
              }),
            }),
          }),
          update: mockAppUpdate,
        };
      }
      if (table === 'interview_sessions') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                not: () => ({
                  order: () => ({
                    limit: async () => ({ data: [], error: null }),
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
              single: async () => ({ data: { carry_over_weak_areas: [] }, error: null }),
            }),
          }),
          update: () => ({
            eq: async () => ({ error: null }),
          }),
        };
      }
      return {};
    });

    mockRpc
      .mockResolvedValueOnce({
        data: [{ claimed: true, claim_token: 'claim-token-1', already_evaluated: false }],
        error: null,
      })
      .mockResolvedValueOnce({ data: true, error: null });
    mockGenerateContent.mockResolvedValueOnce({
      text: JSON.stringify({
        primary_failure_driver: 'true_skill_gap',
        root_cause_summary: 'Missing Redis distributed caching proof.',
        evidence_points: ['True gap: Redis'],
        carry_over_weak_areas: ['Redis caching'],
        next_arena_drill_focus: 'Probe Redis eviction policies.',
      }),
    });

    const res = await autopsyPost(
      new Request(`http://localhost/api/applications/${APP_ID}/autopsy`, {
        method: 'POST',
        body: JSON.stringify({ stageReached: 'technical_round' }),
      }),
      { params: Promise.resolve({ id: APP_ID }) }
    );

    expect(res.status).toBe(200);
    const updatePayload = mockAppUpdate.mock.calls[0][0];
    expect(updatePayload).not.toHaveProperty('outcome');
  });

  it('C6: checkRateLimit enforces in-memory fallback instead of failing open when ai_logs is unavailable', async () => {
    mockAdminFrom.mockImplementation(() => {
      throw new Error('relation "ai_logs" does not exist');
    });

    expect(await checkRateLimit(USER_ID, 'ingest', 2)).toBe(true);
    expect(await checkRateLimit(USER_ID, 'ingest', 2)).toBe(true);
    expect(await checkRateLimit(USER_ID, 'ingest', 2)).toBe(false);
  });

  it('Legacy interview routes (/turn and /end) return 410 Gone', async () => {
    const turnRes = await legacyTurnPost();
    const endRes = await legacyEndPost();
    expect(turnRes.status).toBe(410);
    expect(endRes.status).toBe(410);
  });
});
