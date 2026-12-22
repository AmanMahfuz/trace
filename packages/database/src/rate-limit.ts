import { createAdminClient } from '@/lib/supabase/server';

const HOUR_MS = 3600 * 1000;
const MAX_FALLBACK_KEYS = 2000;
// Note: fallbackWindows is process-local and cannot enforce a global limit across serverless instances.
const fallbackWindows = new Map<string, number[]>();

function evictExpiredFallbackKeys(cutoff: number): void {
  for (const [k, timestamps] of fallbackWindows.entries()) {
    const active = timestamps.filter((ts) => ts > cutoff);
    if (active.length === 0) {
      fallbackWindows.delete(k);
    } else if (active.length !== timestamps.length) {
      fallbackWindows.set(k, active);
    }
  }
}

function checkInMemoryFallback(
  userId: string,
  taskPrefix: string,
  maxPerHour: number
): boolean {
  const now = Date.now();
  const cutoff = now - HOUR_MS;
  const key = `${userId}:${taskPrefix}`;

  if (fallbackWindows.size >= MAX_FALLBACK_KEYS && !fallbackWindows.has(key)) {
    evictExpiredFallbackKeys(cutoff);
    if (fallbackWindows.size >= MAX_FALLBACK_KEYS) {
      const oldestKey = fallbackWindows.keys().next().value;
      if (oldestKey !== undefined) {
        fallbackWindows.delete(oldestKey);
      }
    }
  }

  const existing = (fallbackWindows.get(key) ?? []).filter((ts) => ts > cutoff);

  if (existing.length >= maxPerHour) {
    fallbackWindows.set(key, existing);
    return false;
  }

  existing.push(now);
  fallbackWindows.set(key, existing);
  return true;
}

export function resetRateLimitFallbackForTest(): void {
  fallbackWindows.clear();
}

export async function checkRateLimit(
  userId: string,
  taskPrefix: string,
  maxPerHour = 10
): Promise<boolean> {
  if (!userId) return false;

  try {
    const supabase = createAdminClient();
    const oneHourAgo = new Date(Date.now() - HOUR_MS).toISOString();

    const { count, error } = await supabase
      .from('ai_logs')
      .select('*', { count: 'exact', head: true })
      .eq('user_id', userId)
      .ilike('task', `${taskPrefix}%`)
      .gte('created_at', oneHourAgo);

    if (error || count === null) {
      console.warn(
        '[rate-limit] ai_logs unavailable; enforcing in-memory sliding-window fallback:',
        error?.message ?? 'null count'
      );
      return checkInMemoryFallback(userId, taskPrefix, maxPerHour);
    }

    return count < maxPerHour;
  } catch (err) {
    console.warn(
      '[rate-limit] Rate-limit query failed; enforcing in-memory sliding-window fallback:',
      err instanceof Error ? err.message : String(err)
    );
    return checkInMemoryFallback(userId, taskPrefix, maxPerHour);
  }
}
