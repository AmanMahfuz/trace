import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { z } from 'zod';
import { createEngineProviders } from '../../packages/ai-provider/src/provider';
import { createOpenAICompatibleCaller } from '../../packages/ai-provider/src/adapters/openaiCompatible';

describe('Groq & Ollama Provider Adapters', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it('registers groq and ollama only when valid configuration is present', () => {
    delete process.env.GOOGLE_GENERATIVE_AI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;
    process.env.GROQ_API_KEY = 'gsk_test_valid_key';
    process.env.GROQ_MODEL = 'llama-3.1-8b-instant';
    process.env.OLLAMA_MODEL = 'llama3.2:3b';
    process.env.OLLAMA_BASE_URL = 'http://127.0.0.1:11434';

    const providers = createEngineProviders();
    const ids = providers.map((p) => p.id);
    expect(ids).toEqual(['groq', 'ollama']);
    expect(providers[0].tiers.fast).toBe('llama-3.1-8b-instant');
    expect(providers[1].tiers.fast).toBe('llama3.2:3b');
  });

  it('rejects placeholder GROQ_API_KEY and omits ollama when OLLAMA_MODEL is unset', () => {
    delete process.env.GOOGLE_GENERATIVE_AI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;
    process.env.GROQ_API_KEY = 'placeholder';
    delete process.env.OLLAMA_MODEL;

    const providers = createEngineProviders();
    expect(providers).toHaveLength(0);
  });

  it('parses structured JSON and token usage from OpenAI-compatible response', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          choices: [{ message: { content: '{"ok":true}' } }],
          usage: { prompt_tokens: 12, completion_tokens: 5 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const caller = createOpenAICompatibleCaller({
      providerId: 'groq',
      baseUrl: 'https://api.groq.com/openai/v1',
      apiKey: 'gsk_test',
    });

    const res = await caller({
      model: 'llama-3.1-8b-instant',
      prompt: 'Return ok',
      schema: z.object({ ok: z.boolean() }),
    });

    expect(JSON.parse(res.rawText)).toEqual({ ok: true });
    expect(res.tokensIn).toBe(12);
    expect(res.tokensOut).toBe(5);
  });

  it('throws on Groq 401 authentication failure and malformed JSON', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response('Invalid API key', { status: 401 })
    );

    const caller = createOpenAICompatibleCaller({
      providerId: 'groq',
      baseUrl: 'https://api.groq.com/openai/v1',
      apiKey: 'gsk_bad',
    });

    await expect(
      caller({ model: 'llama-3.1-8b-instant', prompt: 'hi' })
    ).rejects.toThrow('groq HTTP 401');

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({ choices: [{ message: { content: 'not-json' } }] }),
        { status: 200 }
      )
    );

    await expect(
      caller({
        model: 'llama-3.1-8b-instant',
        prompt: 'hi',
        schema: z.object({ ok: z.boolean() }),
      })
    ).rejects.toThrow();
  });

  it('throws clear error when Ollama is unreachable', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new Error('fetch failed: ECONNREFUSED'));

    const caller = createOpenAICompatibleCaller({
      providerId: 'ollama',
      baseUrl: 'http://127.0.0.1:11434/v1',
    });

    await expect(
      caller({ model: 'llama3.2:3b', prompt: 'hi' })
    ).rejects.toThrow('ECONNREFUSED');
  });
});
