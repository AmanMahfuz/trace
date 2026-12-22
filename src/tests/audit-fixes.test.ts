import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { POST as tailorPost } from '@/app/api/tailor/route';
import { POST as suggestionPost } from '@/app/api/applications/[id]/suggestion/route';

const mockGetUser = vi.fn();
const mockCheckRateLimit = vi.fn();
const mockGenerateTruthfulDiffs = vi.fn();
const mockUpdateEqUserId = vi.fn();

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    auth: { getUser: mockGetUser },
    from: vi.fn(() => ({
      select: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            single: vi.fn().mockResolvedValue({
              data: {
                tailored: { experience: [], projects: [] },
                suggestions: [{ bullet_id: 'b-1', original: 'old', suggested: 'new' }],
              },
              error: null,
            }),
          }),
        }),
      }),
      update: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          eq: mockUpdateEqUserId.mockResolvedValue({ error: null }),
        }),
      }),
    })),
  })),
}));

vi.mock('@/lib/rate-limit', () => ({
  checkRateLimit: (...args: unknown[]) => mockCheckRateLimit(...args),
}));

vi.mock('@/lib/tailoring/generateDiffs', () => ({
  generateTruthfulDiffs: (...args: unknown[]) => mockGenerateTruthfulDiffs(...args),
}));

describe('Audit fixes for /api/tailor and /api/applications/[id]/suggestion', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetUser.mockResolvedValue({ data: { user: { id: 'user-1' } } });
    mockCheckRateLimit.mockResolvedValue(true);
    mockGenerateTruthfulDiffs.mockResolvedValue({ diffs: [], projected_ats_score: 80 });
  });

  it('returns 429 when /api/tailor exceeds rate limit', async () => {
    mockCheckRateLimit.mockResolvedValueOnce(false);
    const req = new Request('http://localhost/api/tailor', {
      method: 'POST',
      body: JSON.stringify({ canonicalProfile: {}, jobSpec: {} }),
    });
    const res = await tailorPost(req);
    expect(res.status).toBe(429);
  });

  it('returns 400 when /api/tailor receives invalid JSON or schema', async () => {
    const badJsonReq = new Request('http://localhost/api/tailor', {
      method: 'POST',
      body: '{invalid',
    });
    expect((await tailorPost(badJsonReq)).status).toBe(400);

    const badSchemaReq = new Request('http://localhost/api/tailor', {
      method: 'POST',
      body: JSON.stringify({ canonicalProfile: 'not-an-object' }),
    });
    expect((await tailorPost(badSchemaReq)).status).toBe(400);
  });

  it('enforces UUID and user_id scoping on /api/applications/[id]/suggestion', async () => {
    const badIdReq = new NextRequest('http://localhost/api/applications/bad-id/suggestion', {
      method: 'POST',
      body: JSON.stringify({ bulletId: 'b-1', action: 'decline' }),
    });
    const badRes = await suggestionPost(badIdReq, {
      params: Promise.resolve({ id: 'bad-id' }),
    });
    expect(badRes.status).toBe(400);

    const validId = '11111111-1111-4111-8111-111111111111';
    const okReq = new NextRequest(`http://localhost/api/applications/${validId}/suggestion`, {
      method: 'POST',
      body: JSON.stringify({ bulletId: 'b-1', action: 'decline' }),
    });
    const okRes = await suggestionPost(okReq, {
      params: Promise.resolve({ id: validId }),
    });
    expect(okRes.status).toBe(200);
    expect(mockUpdateEqUserId).toHaveBeenCalledWith('user_id', 'user-1');
  });
});
