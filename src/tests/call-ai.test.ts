import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { z } from 'zod';
import type { ProviderConfig } from '@trace/engine';
import {
  callAI,
  getTaskTimeoutMs,
  resolveProviderOrder,
  AIUnavailableError,
  type AICallLogEntry,
} from '@/lib/ai/provider';

const TestSchema = z.object({
  ok: z.boolean(),
  summary: z.string(),
});

function makeMockProvider(
  id: string,
  impl: ProviderConfig['call']
): ProviderConfig {
  return {
    id,
    name: id.toUpperCase(),
    tiers: { fast: `${id}-fast`, mid: `${id}-mid`, strong: `${id}-strong` },
    json: true,
    strictSchema: id === 'gemini',
    pdf: id === 'gemini',
    noTraining: true,
    maxContext: 128_000,
    paid: false,
    call: impl,
  };
}

describe('callAI unified AI fallback & retry', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    process.env = { ...originalEnv };
    delete process.env.AI_PROVIDER_ORDER;
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it('assigns exact per-task timeouts (90s extraction/diagnostic, 60s matching, 30s rewrites)', () => {
    expect(getTaskTimeoutMs('candidate_intelligence')).toBe(90_000);
    expect(getTaskTimeoutMs('extraction')).toBe(90_000);
    expect(getTaskTimeoutMs('diagnostic')).toBe(90_000);
    expect(getTaskTimeoutMs('preparation_plan')).toBe(90_000);
    expect(getTaskTimeoutMs('interview_evaluate')).toBe(90_000);
    expect(getTaskTimeoutMs('autopsy')).toBe(90_000);

    expect(getTaskTimeoutMs('matching')).toBe(60_000);
    expect(getTaskTimeoutMs('job_intelligence')).toBe(60_000);
    expect(getTaskTimeoutMs('tailoring_diffs')).toBe(60_000);

    expect(getTaskTimeoutMs('refine_bullet')).toBe(30_000);
    expect(getTaskTimeoutMs('interview_text_turn')).toBe(30_000);
  });

  it('defaults provider order to gemini then groq and respects AI_PROVIDER_ORDER', () => {
    expect(resolveProviderOrder()).toEqual(['gemini', 'groq']);
    process.env.AI_PROVIDER_ORDER = 'groq, gemini';
    expect(resolveProviderOrder()).toEqual(['groq', 'gemini']);
    expect(resolveProviderOrder(['gemini'])).toEqual(['gemini']);
  });

  it('retries once on timeout and falls back to groq', async () => {
    const logs: AICallLogEntry[] = [];
    const geminiCall = vi.fn().mockImplementation(
      () => new Promise(() => {}) // never resolves -> triggers timeoutMs
    );
    const groqCall = vi.fn().mockResolvedValue({
      rawText: JSON.stringify({ ok: true, summary: 'from-groq' }),
      tokensIn: 120,
      tokensOut: 40,
    });

    const result = await callAI({
      task: 'diagnostic',
      prompt: 'SECRET_RESUME_TEXT_DO_NOT_LOG',
      schema: TestSchema,
      timeoutMs: 25,
      retryDelayMs: 5,
      providers: [
        makeMockProvider('gemini', geminiCall),
        makeMockProvider('groq', groqCall),
      ],
      logger: (entry) => logs.push(entry),
    });

    expect(result).toEqual({ ok: true, summary: 'from-groq' });
    expect(geminiCall).toHaveBeenCalledTimes(2);
    expect(groqCall).toHaveBeenCalledTimes(1);
    expect(logs.map((l) => `${l.provider}:${l.outcome}`)).toEqual([
      'gemini:timeout',
      'gemini:timeout',
      'groq:success',
    ]);
    expect(JSON.stringify(logs)).not.toContain('SECRET_RESUME_TEXT_DO_NOT_LOG');
  });

  it('retries once on 429 rate limit and falls back to groq', async () => {
    const logs: AICallLogEntry[] = [];
    const err429 = Object.assign(new Error('HTTP 429 Too Many Requests'), { statusCode: 429 });
    const geminiCall = vi.fn().mockRejectedValue(err429);
    const groqCall = vi.fn().mockResolvedValue({
      rawText: JSON.stringify({ ok: true, summary: 'groq-429-fallback' }),
      tokensIn: 50,
      tokensOut: 20,
    });

    const result = await callAI({
      task: 'matching',
      prompt: 'Match resume to JD',
      schema: TestSchema,
      retryDelayMs: 1,
      providers: [
        makeMockProvider('gemini', geminiCall),
        makeMockProvider('groq', groqCall),
      ],
      logger: (entry) => logs.push(entry),
    });

    expect(result).toEqual({ ok: true, summary: 'groq-429-fallback' });
    expect(geminiCall).toHaveBeenCalledTimes(2);
    expect(groqCall).toHaveBeenCalledTimes(1);
    expect(logs.map((l) => `${l.provider}:${l.outcome}`)).toEqual([
      'gemini:rate_limited',
      'gemini:rate_limited',
      'groq:success',
    ]);
  });

  it('retries once on same provider for invalid JSON, then falls back to groq if still invalid', async () => {
    const logs: AICallLogEntry[] = [];
    const geminiCall = vi
      .fn()
      .mockResolvedValueOnce({ rawText: '{not valid json', tokensIn: 10, tokensOut: 5 })
      .mockResolvedValueOnce({ rawText: JSON.stringify({ ok: 'wrong-type' }), tokensIn: 12, tokensOut: 6 });
    const groqCall = vi.fn().mockResolvedValue({
      rawText: JSON.stringify({ ok: true, summary: 'groq-valid-json' }),
      tokensIn: 80,
      tokensOut: 30,
    });

    const result = await callAI({
      task: 'extraction',
      prompt: 'Extract resume JSON',
      schema: TestSchema,
      retryDelayMs: 1,
      providers: [
        makeMockProvider('gemini', geminiCall),
        makeMockProvider('groq', groqCall),
      ],
      logger: (entry) => logs.push(entry),
    });

    expect(result).toEqual({ ok: true, summary: 'groq-valid-json' });
    expect(geminiCall).toHaveBeenCalledTimes(2);
    expect(groqCall).toHaveBeenCalledTimes(1);
    expect(logs.map((l) => `${l.provider}:${l.outcome}`)).toEqual([
      'gemini:invalid_json',
      'gemini:invalid_json',
      'groq:success',
    ]);
  });

  it('throws AIUnavailableError with sanitized message when all providers fail', async () => {
    const err503 = Object.assign(
      new Error('503 Upstream failed with key gsk_secret1234567890 and AIzaSecretKey12345'),
      { statusCode: 503 }
    );
    const geminiCall = vi.fn().mockRejectedValue(err503);
    const groqCall = vi.fn().mockRejectedValue(err503);

    let caught: unknown;
    try {
      await callAI({
        task: 'diagnostic',
        prompt: 'Analyze',
        schema: TestSchema,
        retryDelayMs: 1,
        providers: [
          makeMockProvider('gemini', geminiCall),
          makeMockProvider('groq', groqCall),
        ],
        logger: () => {},
      });
    } catch (e) {
      caught = e;
    }

    expect(caught).toBeInstanceOf(AIUnavailableError);
    const msg = (caught as Error).message;
    expect(msg).toContain('retry');
    expect(msg).not.toContain('gsk_secret1234567890');
    expect(msg).not.toContain('AIzaSecretKey12345');
  });
});
