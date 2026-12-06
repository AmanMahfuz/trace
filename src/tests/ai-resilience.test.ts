import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as aiModule from 'ai';
import {
  generateJSON,
  generateText,
  AIUnavailableError,
  router,
  createEngineProviders,
  refreshRouterProviders,
} from '../lib/ai/provider';
import { z } from 'zod';

// Mock Vercel AI SDK methods
vi.mock('ai', () => ({
  generateObject: vi.fn(),
  generateText: vi.fn(),
}));

// Mock Supabase admin client for ai_logs
vi.mock('@/lib/supabase/server', () => ({
  createAdminClient: vi.fn(() => ({
    from: vi.fn(() => ({
      insert: vi.fn().mockResolvedValue({ error: null }),
    })),
  })),
}));

describe('AI Provider Resilience & Fallback Engine', () => {
  const mockGenerateObject = vi.mocked(aiModule.generateObject);
  const mockGenerateText = vi.mocked(aiModule.generateText);

  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    process.env = {
      ...originalEnv,
      GOOGLE_GENERATIVE_AI_API_KEY: 'test-google-key',
      ANTHROPIC_API_KEY: 'test-anthropic-key',
    };
    delete process.env.GEMINI_API_KEY;
    delete process.env.AI_MODEL_FAST;
    delete process.env.AI_MODEL_MID;
    delete process.env.AI_MODEL_STRONG;
    delete process.env.AI_FALLBACK_MODEL;
    router.getCircuitBreaker().reset();
    refreshRouterProviders({ maxRetries: 0, baseRetryDelayMs: 1 });
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    vi.restoreAllMocks();
  });

  it('successfully returns on primary model success without triggering fallback', async () => {
    mockGenerateObject.mockResolvedValueOnce({
      object: { band: 'Strong', score: 85 },
    } as unknown as Awaited<ReturnType<typeof aiModule.generateObject>>);

    const schema = z.object({ band: z.string(), score: z.number() });
    const result = await generateJSON({
      tier: 'fast',
      schema,
      prompt: 'Test prompt',
      task: 'qa_test_primary',
    });

    expect(result).toEqual({ band: 'Strong', score: 85 });
    expect(mockGenerateObject).toHaveBeenCalledTimes(1);
  });

  it('automatically triggers fallback model when primary model encounters 429 rate limit or 5xx error', async () => {
    // 1st call fails (Simulated Google 429 quota exhaustion)
    mockGenerateObject.mockRejectedValueOnce(new Error('429 Rate limit exceeded'));
    // 2nd call succeeds (Anthropic Fallback model)
    mockGenerateObject.mockResolvedValueOnce({
      object: { band: 'Fair', score: 55 },
    } as unknown as Awaited<ReturnType<typeof aiModule.generateObject>>);

    const schema = z.object({ band: z.string(), score: z.number() });
    const result = await generateJSON({
      tier: 'mid',
      schema,
      prompt: 'Evaluate candidate odds',
      task: 'qa_test_fallback',
    });

    expect(result).toEqual({ band: 'Fair', score: 55 });
    // Verify it attempted primary, failed, and retried once on fallback
    expect(mockGenerateObject).toHaveBeenCalledTimes(2);
  });

  it('raises typed AIUnavailableError when both primary and fallback fail (Double Failure)', async () => {
    mockGenerateObject.mockRejectedValueOnce(new Error('503 Service Unavailable'));
    mockGenerateObject.mockRejectedValueOnce(new Error('Overloaded'));

    const schema = z.object({ band: z.string() });

    await expect(
      generateJSON({
        tier: 'strong',
        schema,
        prompt: 'Generate autopsy',
        task: 'qa_test_double_fail',
      })
    ).rejects.toThrow(AIUnavailableError);

    expect(mockGenerateObject).toHaveBeenCalledTimes(2);
  });

  it('successfully falls back for text generation in interview rounds', async () => {
    mockGenerateText.mockRejectedValueOnce(new Error('500 Internal Error'));
    mockGenerateText.mockResolvedValueOnce({
      text: 'Tell me about how you handled database deadlocks in your project.',
    } as unknown as Awaited<ReturnType<typeof aiModule.generateText>>);

    const result = await generateText({
      tier: 'fast',
      messages: [{ role: 'user', content: 'Candidate response' }],
      task: 'qa_interview_fallback',
    });

    expect(result).toBe('Tell me about how you handled database deadlocks in your project.');
    expect(mockGenerateText).toHaveBeenCalledTimes(2);
  });

  it('rejects dummy_test_key and missing keys without registering providers', async () => {
    process.env.GOOGLE_GENERATIVE_AI_API_KEY = 'dummy_test_key';
    delete process.env.GEMINI_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;
    refreshRouterProviders();

    expect(createEngineProviders()).toEqual([]);

    const schema = z.object({ ok: z.boolean() });
    await expect(
      generateJSON({ tier: 'fast', schema, prompt: 'Test', task: 'missing_keys' })
    ).rejects.toThrow(/configuration missing/i);
    expect(mockGenerateObject).not.toHaveBeenCalled();
  });

  it('registers only gemini when only Google key is configured', () => {
    process.env.GOOGLE_GENERATIVE_AI_API_KEY = 'test-google-key';
    delete process.env.ANTHROPIC_API_KEY;

    const providers = createEngineProviders();
    expect(providers.map((p) => p.id)).toEqual(['gemini']);
  });

  it('registers only claude when only Anthropic key is configured', () => {
    delete process.env.GOOGLE_GENERATIVE_AI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    process.env.ANTHROPIC_API_KEY = 'test-anthropic-key';

    const providers = createEngineProviders();
    expect(providers.map((p) => p.id)).toEqual(['claude']);
  });

  it('never routes Claude models to Gemini or Gemini models to Claude', async () => {
    delete process.env.ANTHROPIC_API_KEY;
    process.env.GOOGLE_GENERATIVE_AI_API_KEY = 'test-google-key';
    process.env.AI_MODEL_FAST = 'claude-3-5-sonnet-latest';
    refreshRouterProviders({ maxRetries: 0, baseRetryDelayMs: 1 });

    const schema = z.object({ ok: z.boolean() });
    await expect(
      generateJSON({ tier: 'fast', schema, prompt: 'Mismatch test', task: 'model_mismatch_1' })
    ).rejects.toThrow(AIUnavailableError);
    expect(mockGenerateObject).not.toHaveBeenCalled();

    delete process.env.GOOGLE_GENERATIVE_AI_API_KEY;
    delete process.env.AI_MODEL_FAST;
    process.env.ANTHROPIC_API_KEY = 'test-anthropic-key';
    process.env.AI_FALLBACK_MODEL = 'gemini-2.5-flash';
    refreshRouterProviders({ maxRetries: 0, baseRetryDelayMs: 1 });

    await expect(
      generateText({
        tier: 'fast',
        messages: [{ role: 'user', content: 'Hello' }],
        task: 'model_mismatch_2',
      })
    ).rejects.toThrow(AIUnavailableError);
    expect(mockGenerateText).not.toHaveBeenCalled();
  });

  it('passes structured messages and abortSignal in generateText', async () => {
    mockGenerateText.mockResolvedValueOnce({
      text: 'Structured response',
    } as unknown as Awaited<ReturnType<typeof aiModule.generateText>>);

    const messages = [
      { role: 'user' as const, content: 'First turn' },
      { role: 'assistant' as const, content: 'Follow up' },
      { role: 'user' as const, content: 'Second turn' },
    ];

    const result = await generateText({
      tier: 'fast',
      system: 'Be concise',
      messages,
      task: 'structured_messages_test',
    });

    expect(result).toBe('Structured response');
    const callArgs = mockGenerateText.mock.calls[0][0] as Record<string, unknown>;
    expect(callArgs.messages).toEqual(messages);
    expect(callArgs.prompt).toBeUndefined();
    expect(callArgs.abortSignal).toBeInstanceOf(AbortSignal);
  });

  it('passes abortSignal in generateJSON', async () => {
    mockGenerateObject.mockResolvedValueOnce({
      object: { ok: true },
    } as unknown as Awaited<ReturnType<typeof aiModule.generateObject>>);

    await generateJSON({
      tier: 'fast',
      schema: z.object({ ok: z.boolean() }),
      prompt: 'Test abortSignal',
      task: 'abort_signal_json',
    });

    const callArgs = mockGenerateObject.mock.calls[0][0] as Record<string, unknown>;
    expect(callArgs.abortSignal).toBeInstanceOf(AbortSignal);
  });

  it('preserves sanitized error details in generateText without exposing API keys', async () => {
    mockGenerateText
      .mockRejectedValueOnce(new Error('Upstream rejected key sk-ant-secret123456789'))
      .mockRejectedValueOnce(new Error('Upstream rejected key AIzaSySecretKey1234567890'));

    await expect(
      generateText({
        tier: 'fast',
        messages: [{ role: 'user', content: 'Hi' }],
        task: 'sanitize_error_test',
      })
    ).rejects.toThrow(/\[REDACTED\]/);
  });
});
