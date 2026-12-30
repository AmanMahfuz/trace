import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockSelect = vi.fn();
const mockFrom = vi.fn(() => ({ select: mockSelect }));

vi.mock('@/lib/supabase/server', () => ({
  createAdminClient: () => ({ from: mockFrom }),
  createClient: async () => ({ from: mockFrom }),
}));

describe('GET /api/health', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.supabase.co';
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon-key';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-role-key';
    process.env.GOOGLE_GENERATIVE_AI_API_KEY = 'gemini-key';
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it('returns 200 ok when env vars are set and Supabase DB responds', async () => {
    mockSelect.mockResolvedValueOnce({ count: 0, error: null });
    const { GET } = await import('@/app/api/health/route');
    const res = await GET();
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    const json = await res.json();
    expect(json.ok).toBe(true);
    expect(json.status).toBe('ok');
    expect(json.services).toEqual({
      supabaseConfigured: true,
      databaseReachable: true,
      aiConfigured: true,
    });
    expect(mockFrom).toHaveBeenCalledWith('profiles');
    expect(mockSelect).toHaveBeenCalledWith('id', { count: 'exact', head: true });
  });

  it('returns 503 degraded when Supabase DB check returns an error', async () => {
    mockSelect.mockResolvedValueOnce({ count: null, error: { message: 'paused' } });
    const { GET } = await import('@/app/api/health/route');
    const res = await GET();
    expect(res.status).toBe(503);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    const json = await res.json();
    expect(json.ok).toBe(false);
    expect(json.status).toBe('degraded');
    expect(json.services).toEqual({
      supabaseConfigured: true,
      databaseReachable: false,
      aiConfigured: true,
    });
  });
});
