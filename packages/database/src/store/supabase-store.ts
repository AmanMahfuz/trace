import { Store, CacheEntry, BudgetCounters, LogAiCallParams } from '@trace/engine';
import { createAdminClient } from '@/lib/supabase/server';

const MAX_MEMORY_CACHE_ENTRIES = 500;
const CACHE_TTL_MS = 7 * 24 * 3600 * 1000;

interface MemoryCacheEntry extends CacheEntry {
  expiresAt: number;
}

export class SupabaseStore implements Store {
  // In-memory fallback if Supabase DB is offline or in local test environment
  private memoryCache = new Map<string, MemoryCacheEntry>();
  private memoryCounters = new Map<string, BudgetCounters>();

  async getCache(key: string): Promise<CacheEntry | null> {
    try {
      const supabase = createAdminClient();
      const { data, error } = await supabase
        .from('llm_cache')
        .select('output, prompt_version')
        .eq('key', key)
        .gt('expires_at', new Date().toISOString())
        .single();

      if (!error && data) {
        return {
          output: data.output,
          promptVersion: data.prompt_version,
        };
      }
    } catch {
      // Fall through to memoryCache
    }
    const mem = this.memoryCache.get(key);
    if (!mem) return null;
    if (Date.now() >= mem.expiresAt) {
      this.memoryCache.delete(key);
      return null;
    }
    return { output: mem.output, promptVersion: mem.promptVersion };
  }

  async setCache(key: string, output: unknown, promptVersion: string): Promise<void> {
    if (this.memoryCache.size >= MAX_MEMORY_CACHE_ENTRIES && !this.memoryCache.has(key)) {
      const oldestKey = this.memoryCache.keys().next().value;
      if (oldestKey !== undefined) {
        this.memoryCache.delete(oldestKey);
      }
    }
    this.memoryCache.set(key, {
      output,
      promptVersion,
      expiresAt: Date.now() + CACHE_TTL_MS,
    });
    try {
      const supabase = createAdminClient();
      await supabase.from('llm_cache').upsert({
        key,
        output,
        prompt_version: promptVersion,
        expires_at: new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString(),
      });
    } catch {
      // Silent catch for resilience
    }
  }

  async getBudgetCounters(day: string, provider: string): Promise<BudgetCounters | null> {
    try {
      const supabase = createAdminClient();
      const { data, error } = await supabase
        .from('budget_counters')
        .select('day, provider, calls, tokens, failures')
        .eq('day', day)
        .eq('provider', provider)
        .single();

      if (!error && data) {
        return data as BudgetCounters;
      }
    } catch {
      // Fall through
    }
    return this.memoryCounters.get(`${day}:${provider}`) || null;
  }

  async incrementBudgetCounters(
    day: string,
    provider: string,
    calls: number,
    tokens: number,
    failures: number
  ): Promise<void> {
    const key = `${day}:${provider}`;
    const current = this.memoryCounters.get(key) || { day, provider, calls: 0, tokens: 0, failures: 0 };
    current.calls += calls;
    current.tokens += tokens;
    current.failures += failures;
    this.memoryCounters.set(key, current);

    try {
      const supabase = createAdminClient();
      const { error } = await supabase.rpc('increment_budget_counters', {
        p_day: day,
        p_provider: provider,
        p_calls: calls,
        p_tokens: tokens,
        p_failures: failures,
      });
      if (error) {
        console.error('Failed to increment budget_counters via RPC:', error.message);
      }
    } catch (err) {
      console.error('Exception incrementing budget_counters:', err);
    }
  }

  async logAiCall(entry: LogAiCallParams): Promise<void> {
    try {
      const supabase = createAdminClient();
      await supabase.from('ai_logs').insert({
        user_id: entry.userId || null,
        task: entry.task,
        tier: entry.tier,
        model: entry.model,
        latency_ms: entry.latencyMs,
        used_fallback: entry.fallbackDepth > 0,
        ok: entry.ok,
        error: entry.errorClass || null,
        provider: entry.provider,
        prompt_version: entry.promptVersion,
        tokens_in: entry.tokensIn || 0,
        tokens_out: entry.tokensOut || 0,
      });
    } catch (err) {
      console.error('Failed to write to ai_logs table:', err);
    }
  }
}
