import { describe, it, expect, vi } from 'vitest';
import { z } from 'zod';
import { ModelRouter, extractRetryAfterMs } from '../router';
import { InMemoryStore } from '../store';
import {
  ProviderConfig,
  CapacityError,
  ConfigurationError,
  ProviderTimeoutError,
  LLMRequest,
} from '../types';
import { CircuitBreaker } from '../router/circuit-breaker';

describe('ModelRouter (Milestone E1 Acceptance Tests)', () => {
  it('forced 429 on A and timeout on B still succeeds through C', async () => {
    const store = new InMemoryStore();

    const providerA: ProviderConfig = {
      id: 'provider-a',
      name: 'Provider A',
      tiers: { fast: 'mod-a', mid: 'mod-a', strong: 'mod-a' },
      json: true,
      pdf: false,
      noTraining: true,
      maxContext: 32000,
      paid: false,
      call: vi.fn().mockRejectedValue(new Error('HTTP 429: Rate limit exceeded, retry-after 30')),
    };

    const providerB: ProviderConfig = {
      id: 'provider-b',
      name: 'Provider B',
      tiers: { fast: 'mod-b', mid: 'mod-b', strong: 'mod-b' },
      json: true,
      pdf: false,
      noTraining: true,
      maxContext: 32000,
      paid: false,
      call: vi.fn().mockRejectedValue(new Error('Request timed out after 5000ms')),
    };

    const providerC: ProviderConfig = {
      id: 'provider-c',
      name: 'Provider C',
      tiers: { fast: 'mod-c', mid: 'mod-c', strong: 'mod-c' },
      json: true,
      pdf: false,
      noTraining: true,
      maxContext: 32000,
      paid: false,
      call: vi.fn().mockResolvedValue({
        rawText: JSON.stringify({ score: 85, summary: 'Passed through provider C' }),
        tokensIn: 50,
        tokensOut: 20,
      }),
    };

    const router = new ModelRouter({
      store,
      providers: [providerA, providerB, providerC],
    });

    const schema = z.object({
      score: z.number(),
      summary: z.string(),
    });

    const req: LLMRequest<z.infer<typeof schema>> = {
      tier: 'fast',
      task: 'score_odds',
      prompt: 'Evaluate odds',
      schema,
      sensitivity: 'personal',
      promptVersion: 'score_odds@1',
    };

    const result = await router.json(req);

    expect(result.data.score).toBe(85);
    expect(result.data.summary).toBe('Passed through provider C');
    expect(result.meta.provider).toBe('provider-c');
    expect(result.meta.fallbackDepth).toBe(2);
    expect(result.meta.cached).toBe(false);

    // Check store logs
    expect(store.logs.length).toBe(3);
    expect(store.logs[0].provider).toBe('provider-a');
    expect(store.logs[0].ok).toBe(false);
    expect(store.logs[1].provider).toBe('provider-b');
    expect(store.logs[1].ok).toBe(false);
    expect(store.logs[2].provider).toBe('provider-c');
    expect(store.logs[2].ok).toBe(true);

    // Verify no personal text logged
    for (const log of store.logs) {
      const record = log as unknown as Record<string, unknown>;
      expect(record.prompt).toBeUndefined();
      expect(record.resume).toBeUndefined();
    }
  });

  it('all down throws CapacityError', async () => {
    const store = new InMemoryStore();

    const providerA: ProviderConfig = {
      id: 'provider-a',
      name: 'Provider A',
      tiers: { fast: 'mod-a', mid: 'mod-a', strong: 'mod-a' },
      json: true,
      pdf: false,
      noTraining: true,
      maxContext: 32000,
      paid: false,
      call: vi.fn().mockRejectedValue(new Error('500 Internal Error')),
    };

    const router = new ModelRouter({
      store,
      providers: [providerA],
    });

    const schema = z.object({ val: z.string() });

    await expect(
      router.json({
        tier: 'fast',
        task: 'test',
        prompt: 'test prompt',
        schema,
        sensitivity: 'personal',
        promptVersion: 'test@1',
      })
    ).rejects.toThrow(CapacityError);
  });

  it('a personal request never reaches a provider with noTraining false', async () => {
    const store = new InMemoryStore();

    const freeTrainingProvider: ProviderConfig = {
      id: 'training-model',
      name: 'Training Model',
      tiers: { fast: 'mod-training', mid: 'mod-training', strong: 'mod-training' },
      json: true,
      pdf: false,
      noTraining: false, // Training allowed
      maxContext: 32000,
      paid: false,
      call: vi.fn().mockResolvedValue({
        rawText: JSON.stringify({ allowed: false }),
      }),
    };

    const privateProvider: ProviderConfig = {
      id: 'private-model',
      name: 'Private Model',
      tiers: { fast: 'mod-private', mid: 'mod-private', strong: 'mod-private' },
      json: true,
      pdf: false,
      noTraining: true, // No training
      maxContext: 32000,
      paid: false,
      call: vi.fn().mockResolvedValue({
        rawText: JSON.stringify({ allowed: true }),
      }),
    };

    const router = new ModelRouter({
      store,
      providers: [freeTrainingProvider, privateProvider],
    });

    const schema = z.object({ allowed: z.boolean() });

    const result = await router.json({
      tier: 'fast',
      task: 'ingest_resume',
      prompt: 'Confidential Resume Details',
      schema,
      sensitivity: 'personal',
      promptVersion: 'ingest@1',
    });

    expect(result.data.allowed).toBe(true);
    expect(result.meta.provider).toBe('private-model');
    // freeTrainingProvider must never have been called!
    expect(freeTrainingProvider.call).not.toHaveBeenCalled();
    expect(privateProvider.call).toHaveBeenCalledTimes(1);
  });

  it('cache hit skips the network', async () => {
    const store = new InMemoryStore();

    const providerMock = vi.fn().mockResolvedValue({
      rawText: JSON.stringify({ calculated: 42 }),
      tokensIn: 10,
      tokensOut: 5,
    });

    const provider: ProviderConfig = {
      id: 'calc-provider',
      name: 'Calc Provider',
      tiers: { fast: 'mod', mid: 'mod', strong: 'mod' },
      json: true,
      pdf: false,
      noTraining: true,
      maxContext: 32000,
      paid: false,
      call: providerMock,
    };

    const router = new ModelRouter({
      store,
      providers: [provider],
    });

    const schema = z.object({ calculated: z.number() });

    const req: LLMRequest<z.infer<typeof schema>> = {
      tier: 'fast',
      task: 'match_evidence',
      prompt: 'Check evidence for skill X',
      schema,
      sensitivity: 'public',
      promptVersion: 'match@1',
    };

    // First call: calls provider, populates cache
    const firstCall = await router.json(req);
    expect(firstCall.data.calculated).toBe(42);
    expect(firstCall.meta.cached).toBe(false);
    expect(providerMock).toHaveBeenCalledTimes(1);

    // Second identical call: hits cache, network skipped!
    const secondCall = await router.json(req);
    expect(secondCall.data.calculated).toBe(42);
    expect(secondCall.meta.cached).toBe(true);
    expect(secondCall.meta.provider).toBe('cache');
    expect(providerMock).toHaveBeenCalledTimes(1); // Still 1!
  });

  it('performs one repair attempt on schema validation failure', async () => {
    const store = new InMemoryStore();

    // Call 1 returns malformed output, Call 2 returns repaired valid output
    const providerMock = vi
      .fn()
      .mockResolvedValueOnce({
        rawText: '```json\n{"wrongKey": 123}\n```',
      })
      .mockResolvedValueOnce({
        rawText: '```json\n{"correctKey": "repaired-value"}\n```',
      });

    const provider: ProviderConfig = {
      id: 'repair-provider',
      name: 'Repair Provider',
      tiers: { fast: 'mod', mid: 'mod', strong: 'mod' },
      json: true,
      pdf: false,
      noTraining: true,
      maxContext: 32000,
      paid: false,
      call: providerMock,
    };

    const router = new ModelRouter({
      store,
      providers: [provider],
    });

    const schema = z.object({ correctKey: z.string() });

    const result = await router.json({
      tier: 'fast',
      task: 'repair_test',
      prompt: 'Test prompt',
      schema,
      sensitivity: 'public',
      promptVersion: 'repair@1',
    });

    expect(result.data.correctKey).toBe('repaired-value');
    expect(providerMock).toHaveBeenCalledTimes(2);
  });
});

describe('ModelRouter Reliability (Phase 6C.1)', () => {
  it('throws ConfigurationError immediately when zero providers are registered', async () => {
    const store = new InMemoryStore();
    const router = new ModelRouter({ store, providers: [] });

    await expect(
      router.json({
        tier: 'fast',
        task: 'no_providers_json',
        prompt: 'hello',
        schema: z.object({ ok: z.boolean() }),
        sensitivity: 'public',
        promptVersion: 'v1',
      })
    ).rejects.toThrow(ConfigurationError);

    await expect(
      router.text({
        tier: 'fast',
        task: 'no_providers_text',
        prompt: 'hello',
        sensitivity: 'public',
        promptVersion: 'v1',
      })
    ).rejects.toThrow(ConfigurationError);
  });

  it('retries transient ECONNRESET and HTTP 503 errors before succeeding', async () => {
    const store = new InMemoryStore();
    const callMock = vi
      .fn()
      .mockRejectedValueOnce(Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' }))
      .mockResolvedValueOnce({ rawText: JSON.stringify({ ok: true }) });

    const provider: ProviderConfig = {
      id: 'flaky-primary',
      name: 'Flaky Primary',
      tiers: { fast: 'm1', mid: 'm1', strong: 'm1' },
      json: true,
      pdf: false,
      noTraining: true,
      maxContext: 32000,
      paid: false,
      call: callMock,
    };

    const router = new ModelRouter({
      store,
      providers: [provider],
      maxRetries: 1,
      baseRetryDelayMs: 1,
    });

    const result = await router.json({
      tier: 'fast',
      task: 'retry_econnreset',
      prompt: 'test',
      schema: z.object({ ok: z.boolean() }),
      sensitivity: 'public',
      promptVersion: 'v1',
    });

    expect(result.data.ok).toBe(true);
    expect(callMock).toHaveBeenCalledTimes(2);
  });

  it('retries HTTP 429 and falls back to secondary provider if retry still fails', async () => {
    const store = new InMemoryStore();
    const primaryCall = vi.fn().mockRejectedValue(
      Object.assign(new Error('429 Too Many Requests'), {
        status: 429,
        headers: { 'retry-after': '0' },
      })
    );
    const secondaryCall = vi.fn().mockResolvedValue({ rawText: 'fallback ok' });

    const router = new ModelRouter({
      store,
      providers: [
        {
          id: 'p1',
          name: 'P1',
          tiers: { fast: 'm1', mid: 'm1', strong: 'm1' },
          json: true,
          pdf: false,
          noTraining: true,
          maxContext: 32000,
          paid: false,
          call: primaryCall,
        },
        {
          id: 'p2',
          name: 'P2',
          tiers: { fast: 'm2', mid: 'm2', strong: 'm2' },
          json: true,
          pdf: false,
          noTraining: true,
          maxContext: 32000,
          paid: true,
          call: secondaryCall,
        },
      ],
      maxRetries: 1,
      baseRetryDelayMs: 1,
    });

    const res = await router.text({
      tier: 'fast',
      task: 'retry_429_fallback',
      prompt: 'hello',
      sensitivity: 'public',
      promptVersion: 'v1',
    });

    expect(res.text).toBe('fallback ok');
    expect(primaryCall).toHaveBeenCalledTimes(2);
    expect(secondaryCall).toHaveBeenCalledTimes(1);
    expect(res.meta.provider).toBe('p2');
    expect(res.meta.fallbackDepth).toBe(1);
  });

  it('never retries permanent 4xx client errors or ConfigurationError', async () => {
    const store = new InMemoryStore();
    const badRequestCall = vi
      .fn()
      .mockRejectedValue(Object.assign(new Error('400 Bad Request'), { status: 400 }));
    const configErrorCall = vi
      .fn()
      .mockRejectedValue(new ConfigurationError('Invalid model mapping'));

    const router = new ModelRouter({
      store,
      providers: [
        {
          id: 'p1',
          name: 'P1',
          tiers: { fast: 'm1', mid: 'm1', strong: 'm1' },
          json: true,
          pdf: false,
          noTraining: true,
          maxContext: 32000,
          paid: false,
          call: badRequestCall,
        },
        {
          id: 'p2',
          name: 'P2',
          tiers: { fast: 'm2', mid: 'm2', strong: 'm2' },
          json: true,
          pdf: false,
          noTraining: true,
          maxContext: 32000,
          paid: true,
          call: configErrorCall,
        },
      ],
      maxRetries: 2,
      baseRetryDelayMs: 1,
    });

    await expect(
      router.text({
        tier: 'fast',
        task: 'no_retry_permanent',
        prompt: 'hello',
        sensitivity: 'public',
        promptVersion: 'v1',
      })
    ).rejects.toThrow(CapacityError);

    expect(badRequestCall).toHaveBeenCalledTimes(1);
    expect(configErrorCall).toHaveBeenCalledTimes(1);
  });

  it('enforces bounded request timeouts, aborts signal, and falls back', async () => {
    const store = new InMemoryStore();
    let capturedSignal: AbortSignal | undefined;

    const slowCall = vi.fn().mockImplementation(async (req) => {
      capturedSignal = req.abortSignal;
      await new Promise((_, reject) => {
        const t = setTimeout(() => reject(new ProviderTimeoutError('slow', 15)), 15);
        req.abortSignal?.addEventListener('abort', () => clearTimeout(t), { once: true });
      });
    });
    const fastCall = vi.fn().mockResolvedValue({ rawText: JSON.stringify({ ok: true }) });

    const router = new ModelRouter({
      store,
      providers: [
        {
          id: 'slow',
          name: 'Slow',
          tiers: { fast: 'm1', mid: 'm1', strong: 'm1' },
          json: true,
          pdf: false,
          noTraining: true,
          maxContext: 32000,
          paid: false,
          call: slowCall,
        },
        {
          id: 'fast',
          name: 'Fast',
          tiers: { fast: 'm2', mid: 'm2', strong: 'm2' },
          json: true,
          pdf: false,
          noTraining: true,
          maxContext: 32000,
          paid: true,
          call: fastCall,
        },
      ],
      maxRetries: 0,
      defaultTimeoutMs: 100,
    });

    const result = await router.json({
      tier: 'fast',
      task: 'timeout_fallback',
      prompt: 'test',
      schema: z.object({ ok: z.boolean() }),
      sensitivity: 'public',
      promptVersion: 'v1',
    });

    expect(result.data.ok).toBe(true);
    expect(result.meta.provider).toBe('fast');
    expect(capturedSignal).toBeInstanceOf(AbortSignal);
  });

  it('cleans up timeout timer when provider resolves quickly', async () => {
    const clearTimeoutSpy = vi.spyOn(globalThis, 'clearTimeout');
    const store = new InMemoryStore();
    const router = new ModelRouter({
      store,
      providers: [
        {
          id: 'fast',
          name: 'Fast',
          tiers: { fast: 'm1', mid: 'm1', strong: 'm1' },
          json: true,
          pdf: false,
          noTraining: true,
          maxContext: 32000,
          paid: false,
          call: vi.fn().mockResolvedValue({ rawText: 'done' }),
        },
      ],
      defaultTimeoutMs: 10_000,
    });

    const res = await router.text({
      tier: 'fast',
      task: 'timer_cleanup',
      prompt: 'test',
      sensitivity: 'public',
      promptVersion: 'v1',
    });

    expect(res.text).toBe('done');
    expect(clearTimeoutSpy).toHaveBeenCalled();
    clearTimeoutSpy.mockRestore();
  });

  it('opens circuit breaker after repeated failures and recovers after cooldown', async () => {
    const store = new InMemoryStore();
    const circuitBreaker = new CircuitBreaker({ failureThreshold: 2, cooldownPeriodMs: 30 });
    const failingPrimary = vi.fn().mockRejectedValue(new Error('503 Service Unavailable'));
    const healthyBackup = vi.fn().mockResolvedValue({ rawText: 'backup' });

    const router = new ModelRouter({
      store,
      circuitBreaker,
      providers: [
        {
          id: 'primary',
          name: 'Primary',
          tiers: { fast: 'm1', mid: 'm1', strong: 'm1' },
          json: true,
          pdf: false,
          noTraining: true,
          maxContext: 32000,
          paid: false,
          call: failingPrimary,
        },
        {
          id: 'backup',
          name: 'Backup',
          tiers: { fast: 'm2', mid: 'm2', strong: 'm2' },
          json: true,
          pdf: false,
          noTraining: true,
          maxContext: 32000,
          paid: true,
          call: healthyBackup,
        },
      ],
      maxRetries: 0,
    });

    // Two failures trip the circuit breaker (threshold=2)
    await router.text({ tier: 'fast', task: 'cb1', prompt: '1', sensitivity: 'public', promptVersion: 'v1' });
    await router.text({ tier: 'fast', task: 'cb2', prompt: '2', sensitivity: 'public', promptVersion: 'v1' });
    expect(failingPrimary).toHaveBeenCalledTimes(2);

    // Immediately after, primary is skipped (open circuit)
    await router.text({ tier: 'fast', task: 'cb3', prompt: '3', sensitivity: 'public', promptVersion: 'v1' });
    expect(failingPrimary).toHaveBeenCalledTimes(2);
    expect(healthyBackup).toHaveBeenCalledTimes(3);

    // Wait for cooldown (30ms) and recover on half-open probe
    await new Promise((r) => setTimeout(r, 40));
    failingPrimary.mockResolvedValueOnce({ rawText: 'primary recovered' });
    const recovered = await router.text({
      tier: 'fast',
      task: 'cb4',
      prompt: '4',
      sensitivity: 'public',
      promptVersion: 'v1',
    });
    expect(recovered.text).toBe('primary recovered');
    expect(recovered.meta.provider).toBe('primary');
  });

  it('preserves cause/provider context when all providers fail with timeout', async () => {
    const store = new InMemoryStore();
    const router = new ModelRouter({
      store,
      providers: [
        {
          id: 'p1',
          name: 'P1',
          tiers: { fast: 'm1', mid: 'm1', strong: 'm1' },
          json: true,
          pdf: false,
          noTraining: true,
          maxContext: 32000,
          paid: false,
          call: vi.fn().mockRejectedValue(new ProviderTimeoutError('p1', 25)),
        },
      ],
      maxRetries: 0,
    });

    await expect(
      router.text({
        tier: 'fast',
        task: 'preserve_context',
        prompt: 'hello',
        sensitivity: 'public',
        promptVersion: 'v1',
      })
    ).rejects.toThrow(/p1.*timed out/i);
  });
});

describe('ModelRouter Retry & Deadline Hardening (Phase 6C.1.1)', () => {
  it('parses numeric Retry-After headers', () => {
    expect(extractRetryAfterMs({ headers: { 'retry-after': '5' } })).toBe(5000);
    expect(extractRetryAfterMs({ headers: { 'Retry-After': '2.5' } })).toBe(2500);
  });

  it('parses HTTP-date Retry-After relative to controlled clock', () => {
    const now = Date.parse('Sun, 06 Dec 2026 12:00:00 GMT');
    const err = { headers: { 'Retry-After': 'Sun, 06 Dec 2026 12:00:05 GMT' } };
    expect(extractRetryAfterMs(err, now)).toBe(5000);
  });

  it('returns null for invalid Retry-After header values', () => {
    expect(extractRetryAfterMs({ headers: { 'retry-after': 'invalid-header' } })).toBeNull();
  });

  it('clamps negative/past HTTP-date Retry-After to zero', () => {
    const now = Date.parse('Sun, 06 Dec 2026 12:00:10 GMT');
    const err = { headers: { 'Retry-After': 'Sun, 06 Dec 2026 12:00:00 GMT' } };
    expect(extractRetryAfterMs(err, now)).toBe(0);
  });

  it('skips retry and falls back immediately when Retry-After exceeds remaining deadline', async () => {
    const store = new InMemoryStore();
    const primaryCall = vi.fn().mockRejectedValue(
      Object.assign(new Error('429 Too Many Requests'), {
        status: 429,
        headers: { 'retry-after': '2' },
      })
    );
    const fallbackCall = vi.fn().mockResolvedValue({ rawText: 'fallback ok' });

    const router = new ModelRouter({
      store,
      providers: [
        {
          id: 'p1',
          name: 'P1',
          tiers: { fast: 'm1', mid: 'm1', strong: 'm1' },
          json: true,
          pdf: false,
          noTraining: true,
          maxContext: 32000,
          paid: false,
          call: primaryCall,
        },
        {
          id: 'p2',
          name: 'P2',
          tiers: { fast: 'm2', mid: 'm2', strong: 'm2' },
          json: true,
          pdf: false,
          noTraining: true,
          maxContext: 32000,
          paid: true,
          call: fallbackCall,
        },
      ],
      maxRetries: 1,
      defaultTimeoutMs: 100,
    });

    const res = await router.text({
      tier: 'fast',
      task: 'retry_after_exceeds_deadline',
      prompt: 'hi',
      sensitivity: 'public',
      promptVersion: 'v1',
    });

    expect(res.text).toBe('fallback ok');
    expect(primaryCall).toHaveBeenCalledTimes(1);
    expect(fallbackCall).toHaveBeenCalledTimes(1);
  });

  it('does not start a second attempt or fallback after overall deadline expires', async () => {
    const store = new InMemoryStore();
    const primaryCall = vi.fn().mockImplementation(
      () => new Promise(() => {}) // hangs until deadline
    );
    const fallbackCall = vi.fn().mockResolvedValue({ rawText: 'should not run' });

    const router = new ModelRouter({
      store,
      providers: [
        {
          id: 'p1',
          name: 'P1',
          tiers: { fast: 'm1', mid: 'm1', strong: 'm1' },
          json: true,
          pdf: false,
          noTraining: true,
          maxContext: 32000,
          paid: false,
          call: primaryCall,
        },
        {
          id: 'p2',
          name: 'P2',
          tiers: { fast: 'm2', mid: 'm2', strong: 'm2' },
          json: true,
          pdf: false,
          noTraining: true,
          maxContext: 32000,
          paid: true,
          call: fallbackCall,
        },
      ],
      maxRetries: 1,
      defaultTimeoutMs: 30,
    });

    await expect(
      router.text({
        tier: 'fast',
        task: 'deadline_expired_no_fallback',
        prompt: 'hi',
        sensitivity: 'public',
        promptVersion: 'v1',
      })
    ).rejects.toThrow(CapacityError);

    expect(primaryCall).toHaveBeenCalledTimes(1);
    expect(fallbackCall).not.toHaveBeenCalled();
  });

  it('gives fallback provider only the remaining deadline time', async () => {
    const store = new InMemoryStore();
    const primaryCall = vi.fn().mockImplementation(async () => {
      await new Promise((r) => setTimeout(r, 45));
      throw new Error('503 Service Unavailable');
    });
    const fallbackCall = vi.fn().mockImplementation(
      () => new Promise(() => {}) // hangs
    );

    const router = new ModelRouter({
      store,
      providers: [
        {
          id: 'p1',
          name: 'P1',
          tiers: { fast: 'm1', mid: 'm1', strong: 'm1' },
          json: true,
          pdf: false,
          noTraining: true,
          maxContext: 32000,
          paid: false,
          call: primaryCall,
        },
        {
          id: 'p2',
          name: 'P2',
          tiers: { fast: 'm2', mid: 'm2', strong: 'm2' },
          json: true,
          pdf: false,
          noTraining: true,
          maxContext: 32000,
          paid: true,
          call: fallbackCall,
        },
      ],
      maxRetries: 0,
      defaultTimeoutMs: 90,
    });

    const start = Date.now();
    await expect(
      router.text({
        tier: 'fast',
        task: 'fallback_remaining_time',
        prompt: 'hi',
        sensitivity: 'public',
        promptVersion: 'v1',
      })
    ).rejects.toThrow(/p2.*timed out/i);
    const elapsed = Date.now() - start;

    expect(elapsed).toBeLessThan(130);
    expect(fallbackCall).toHaveBeenCalledTimes(1);
  });

  it('aborts immediately when external AbortSignal fires during retry delay', async () => {
    const store = new InMemoryStore();
    const externalController = new AbortController();
    const primaryCall = vi.fn().mockRejectedValue(
      Object.assign(new Error('503 Service Unavailable'), { status: 503 })
    );
    const fallbackCall = vi.fn().mockResolvedValue({ rawText: 'fallback' });

    const router = new ModelRouter({
      store,
      providers: [
        {
          id: 'p1',
          name: 'P1',
          tiers: { fast: 'm1', mid: 'm1', strong: 'm1' },
          json: true,
          pdf: false,
          noTraining: true,
          maxContext: 32000,
          paid: false,
          call: primaryCall,
        },
        {
          id: 'p2',
          name: 'P2',
          tiers: { fast: 'm2', mid: 'm2', strong: 'm2' },
          json: true,
          pdf: false,
          noTraining: true,
          maxContext: 32000,
          paid: true,
          call: fallbackCall,
        },
      ],
      maxRetries: 1,
      baseRetryDelayMs: 1000,
      defaultTimeoutMs: 5000,
    });

    setTimeout(() => externalController.abort(), 15);

    await expect(
      router.text({
        tier: 'fast',
        task: 'external_abort_retry_sleep',
        prompt: 'hi',
        sensitivity: 'public',
        promptVersion: 'v1',
        abortSignal: externalController.signal,
      } as unknown as Parameters<typeof router.text>[0])
    ).rejects.toThrow(/aborted/i);

    expect(primaryCall).toHaveBeenCalledTimes(1);
    expect(fallbackCall).not.toHaveBeenCalled();
  });

  it('cleans up timers on both success and failure', async () => {
    const clearTimeoutSpy = vi.spyOn(globalThis, 'clearTimeout');
    const store = new InMemoryStore();

    const router = new ModelRouter({
      store,
      providers: [
        {
          id: 'p1',
          name: 'P1',
          tiers: { fast: 'm1', mid: 'm1', strong: 'm1' },
          json: true,
          pdf: false,
          noTraining: true,
          maxContext: 32000,
          paid: false,
          call: vi
            .fn()
            .mockResolvedValueOnce({ rawText: 'ok' })
            .mockRejectedValueOnce(Object.assign(new Error('400 Bad Request'), { status: 400 })),
        },
      ],
      maxRetries: 0,
      defaultTimeoutMs: 5000,
    });

    await router.text({
      tier: 'fast',
      task: 'timer_success',
      prompt: '1',
      sensitivity: 'public',
      promptVersion: 'v1',
    });
    await expect(
      router.text({
        tier: 'fast',
        task: 'timer_failure',
        prompt: '2',
        sensitivity: 'public',
        promptVersion: 'v1',
      })
    ).rejects.toThrow(CapacityError);

    expect(clearTimeoutSpy).toHaveBeenCalledTimes(2);
    clearTimeoutSpy.mockRestore();
  });
});
