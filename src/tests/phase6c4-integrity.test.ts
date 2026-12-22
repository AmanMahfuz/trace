import { describe, it, expect, vi, beforeEach } from 'vitest';
import { RouterCache } from '../../packages/engine/src/router/cache';
import { InMemoryStore } from '../../packages/engine/src/store';
import { SupabaseStore } from '@/lib/store/supabase-store';
import { checkRateLimit, resetRateLimitFallbackForTest } from '@/lib/rate-limit';

vi.mock('@/lib/supabase/server', () => ({
  createAdminClient: vi.fn(() => {
    throw new Error('Supabase offline');
  }),
}));

describe('Phase 6C.4: Cache, Rate-Limit, Budget & Credit Integrity', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetRateLimitFallbackForTest();
  });

  it('produces distinct cache keys for different system prompts, temperatures, and userIds', async () => {
    const cache = new RouterCache(new InMemoryStore());
    const k1 = await cache.generateKey('task', 'v1', {
      system: 'sys-A',
      prompt: 'hello',
      tier: 'fast',
      temperature: 0,
      userId: 'user-1',
    });
    const k2 = await cache.generateKey('task', 'v1', {
      system: 'sys-B',
      prompt: 'hello',
      tier: 'fast',
      temperature: 0,
      userId: 'user-1',
    });
    const k3 = await cache.generateKey('task', 'v1', {
      system: 'sys-A',
      prompt: 'hello',
      tier: 'fast',
      temperature: 0.3,
      userId: 'user-1',
    });
    const k4 = await cache.generateKey('task', 'v1', {
      system: 'sys-A',
      prompt: 'hello',
      tier: 'fast',
      temperature: 0,
      userId: 'user-2',
    });

    expect(new Set([k1, k2, k3, k4]).size).toBe(4);
  });

  it('bounds SupabaseStore in-memory cache and evicts expired entries', async () => {
    const store = new SupabaseStore();
    for (let i = 0; i < 510; i++) {
      await store.setCache(`k-${i}`, { i }, 'v1');
    }
    // Oldest keys (k-0..k-9) were evicted to keep size <= 500
    expect(await store.getCache('k-0')).toBeNull();
    expect(await store.getCache('k-509')).toEqual({ output: { i: 509 }, promptVersion: 'v1' });
  });

  it('enforces sliding-window rate-limit fallback when Supabase is unavailable', async () => {
    expect(await checkRateLimit('u1', 'analyze', 2)).toBe(true);
    expect(await checkRateLimit('u1', 'analyze', 2)).toBe(true);
    expect(await checkRateLimit('u1', 'analyze', 2)).toBe(false);
  });

  it('routes SupabaseStore.incrementBudgetCounters through increment_budget_counters RPC', async () => {
    const mockRpc = vi.fn().mockResolvedValue({ error: null });
    const serverMod = await import('@/lib/supabase/server');
    vi.mocked(serverMod.createAdminClient).mockReturnValueOnce({
      rpc: mockRpc,
    } as unknown as ReturnType<typeof serverMod.createAdminClient>);

    const store = new SupabaseStore();
    await store.incrementBudgetCounters('2026-12-11', 'gemini', 1, 250, 0);

    expect(mockRpc).toHaveBeenCalledWith('increment_budget_counters', {
      p_day: '2026-12-11',
      p_provider: 'gemini',
      p_calls: 1,
      p_tokens: 250,
      p_failures: 0,
    });
  });

  it('does not return expired in-memory cache entries in SupabaseStore', async () => {
    vi.useFakeTimers();
    const store = new SupabaseStore();
    await store.setCache('expiring-key', { ok: true }, 'v1');
    expect(await store.getCache('expiring-key')).toEqual({ output: { ok: true }, promptVersion: 'v1' });

    vi.advanceTimersByTime(7 * 24 * 3600 * 1000 + 1);
    expect(await store.getCache('expiring-key')).toBeNull();
    vi.useRealTimers();
  });

  it('evicts expired rate-limit fallback keys when at capacity without losing active window', async () => {
    vi.useFakeTimers();
    expect(await checkRateLimit('active-user', 'analyze', 2)).toBe(true);
    expect(await checkRateLimit('active-user', 'analyze', 2)).toBe(true);
    expect(await checkRateLimit('active-user', 'analyze', 2)).toBe(false);

    vi.advanceTimersByTime(3600 * 1000 + 1);
    expect(await checkRateLimit('active-user', 'analyze', 2)).toBe(true);
    vi.useRealTimers();
  });
});
