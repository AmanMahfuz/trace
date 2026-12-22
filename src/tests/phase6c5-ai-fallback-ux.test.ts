import { describe, it, expect } from 'vitest';
import { z } from 'zod';
import { AIUnavailableError } from '@/lib/ai/provider';
import { toSafeAiErrorResponse } from '@/lib/ai/httpError';
import { RouterCache } from '../../packages/engine/src/router/cache';
import { InMemoryStore } from '../../packages/engine/src/store';

describe('Phase 6C.5: Safe AI Error Mapping', () => {
  it('maps AIUnavailableError to HTTP 503 with retryable=true', async () => {
    const res = toSafeAiErrorResponse(new AIUnavailableError('Provider overloaded'));
    expect(res.status).toBe(503);
    const json = await res.json();
    expect(json).toEqual({
      error: 'Provider overloaded',
      code: 'AI_UNAVAILABLE',
      retryable: true,
    });
  });

  it('maps model-output ZodError to HTTP 502 with retryable=true', async () => {
    const res = toSafeAiErrorResponse(new z.ZodError([]));
    expect(res.status).toBe(502);
    const json = await res.json();
    expect(json.code).toBe('INVALID_AI_OUTPUT');
    expect(json.retryable).toBe(true);
  });

  it('maps unexpected errors to HTTP 500 without exposing raw stack or SQL details', async () => {
    const res = toSafeAiErrorResponse(new Error('SELECT * FROM secret_table WHERE key=sk-ant-123'));
    expect(res.status).toBe(500);
    const json = await res.json();
    expect(json.code).toBe('INTERNAL_ERROR');
    expect(json.retryable).toBe(false);
    expect(json.error).not.toContain('secret_table');
    expect(json.error).not.toContain('sk-ant-123');
  });

  it('distinguishes json vs text mode and structured messages in RouterCache keys', async () => {
    const cache = new RouterCache(new InMemoryStore());
    const kJson = await cache.generateKey('task', 'v1', {
      mode: 'json',
      system: 'sys',
      prompt: 'hi',
      tier: 'fast',
      temperature: 0,
      userId: 'u1',
    });
    const kText = await cache.generateKey('task', 'v1', {
      mode: 'text',
      system: 'sys',
      prompt: 'hi',
      messages: [{ role: 'user', content: 'hi' }],
      tier: 'fast',
      temperature: 0,
      userId: 'u1',
    });
    expect(kJson).not.toBe(kText);
  });
});
