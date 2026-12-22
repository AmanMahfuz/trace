import { generateObject, generateText as sdkGenerateText } from 'ai';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { createAnthropic } from '@ai-sdk/anthropic';
import { createOpenAICompatibleCaller } from './adapters/openaiCompatible';
import { z } from 'zod';
import {
  ModelRouter,
  ProviderConfig,
  ProviderCallRequest,
  ProviderCallResponse,
  ConfigurationError,
  ProviderTimeoutError,
  LLMRequest,
} from '@trace/engine';
import { SupabaseStore } from '@/lib/store/supabase-store';

export class AIUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AIUnavailableError';
  }
}

export type ModelTier = 'fast' | 'mid' | 'strong';

interface GenerateJSONParams<T extends z.ZodTypeAny> {
  tier: ModelTier;
  schema: T;
  system?: string;
  prompt: string;
  userId?: string;
  task?: string;
  temperature?: number;
  sensitivity?: 'personal' | 'public';
}

interface GenerateTextParams {
  tier: ModelTier;
  system?: string;
  messages: Array<{ role: 'user' | 'assistant' | 'system'; content: string }>;
  userId?: string;
  task?: string;
  temperature?: number;
  sensitivity?: 'personal' | 'public';
}

const PLACEHOLDER_KEYS = new Set(['dummy_test_key', 'your_api_key', 'placeholder']);

function normalizeApiKey(raw: string | undefined): string | null {
  const trimmed = raw?.trim();
  if (!trimmed || PLACEHOLDER_KEYS.has(trimmed.toLowerCase())) {
    return null;
  }
  return trimmed;
}

function getGoogleApiKey(): string | null {
  return (
    normalizeApiKey(process.env.GOOGLE_GENERATIVE_AI_API_KEY) ||
    normalizeApiKey(process.env.GEMINI_API_KEY)
  );
}

function getAnthropicApiKey(): string | null {
  return normalizeApiKey(process.env.ANTHROPIC_API_KEY);
}

function getGroqApiKey(): string | null {
  return normalizeApiKey(process.env.GROQ_API_KEY);
}

function getOllamaConfig(): { baseUrl: string; model: string } | null {
  const model = normalizeApiKey(process.env.OLLAMA_MODEL);
  if (!model) return null;
  const baseUrl = (process.env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434').trim();
  return { baseUrl, model };
}

function assertModelCompatibleWithProvider(providerId: 'gemini' | 'claude', modelId: string): void {
  const lower = modelId.toLowerCase();
  if (providerId === 'gemini' && lower.startsWith('claude')) {
    throw new ConfigurationError(
      `Provider "gemini" cannot serve Claude model "${modelId}".`
    );
  }
  if (providerId === 'claude' && lower.startsWith('gemini')) {
    throw new ConfigurationError(
      `Provider "claude" cannot serve Gemini model "${modelId}".`
    );
  }
}

function createSdkCaller(
  providerId: 'gemini' | 'claude',
  getModel: (modelId: string) => Parameters<typeof generateObject>[0]['model']
): (req: ProviderCallRequest) => Promise<ProviderCallResponse> {
  return async (req) => {
    assertModelCompatibleWithProvider(providerId, req.model);
    const model = getModel(req.model);

    if (req.jsonMode && req.schema) {
      const res = await generateObject({
        model,
        schema: req.schema,
        system: req.system,
        prompt: req.prompt,
        temperature: req.temperature ?? 0,
        abortSignal: req.abortSignal,
      });
      const resUsage = (
        res as {
          usage?: {
            inputTokens?: number;
            outputTokens?: number;
            promptTokens?: number;
            completionTokens?: number;
          };
        }
      ).usage;
      return {
        rawText: JSON.stringify(res.object),
        tokensIn: resUsage?.inputTokens ?? resUsage?.promptTokens,
        tokensOut: resUsage?.outputTokens ?? resUsage?.completionTokens,
      };
    }

    const baseArgs = {
      model,
      system: req.system,
      temperature: req.temperature ?? 0,
      abortSignal: req.abortSignal,
    };
    const res =
      req.messages && req.messages.length > 0
        ? await sdkGenerateText({ ...baseArgs, messages: req.messages })
        : await sdkGenerateText({ ...baseArgs, prompt: req.prompt });

    return {
      rawText: res.text,
      tokensIn: res.usage?.inputTokens,
      tokensOut: res.usage?.outputTokens,
    };
  };
}

// Global engine store and router instances
const store = new SupabaseStore();

export function createEngineProviders(): ProviderConfig[] {
  const googleApiKey = getGoogleApiKey();
  const anthropicApiKey = getAnthropicApiKey();

  const googleFast = process.env.AI_MODEL_FAST || process.env.GEMINI_MODEL || 'gemini-2.5-flash';
  const googleMid = process.env.AI_MODEL_MID || process.env.GEMINI_MODEL || 'gemini-2.5-flash';
  const googleStrong = process.env.AI_MODEL_STRONG || process.env.GEMINI_MODEL || 'gemini-2.5-flash';

  const groqApiKey = getGroqApiKey();
  const groqModel = process.env.GROQ_MODEL || 'llama-3.3-70b-versatile';
  const ollamaConfig = getOllamaConfig();

  const claudeFast = process.env.AI_FALLBACK_MODEL || 'claude-3-5-haiku-latest';
  const claudeMid = process.env.AI_FALLBACK_MODEL || 'claude-3-5-haiku-latest';
  const claudeStrong = process.env.AI_FALLBACK_MODEL || 'claude-3-5-haiku-latest';

  const providers: ProviderConfig[] = [];

  if (googleApiKey) {
    const googleClient = createGoogleGenerativeAI({ apiKey: googleApiKey });
    providers.push({
      id: 'gemini',
      name: 'Google Gemini',
      tiers: {
        fast: googleFast,
        mid: googleMid,
        strong: googleStrong,
      },
      json: true,
      strictSchema: true,
      pdf: true,
      noTraining: true,
      maxContext: 1_000_000,
      paid: false,
      dailyQuota: {
        calls: 1500,
        tokens: 1_000_000,
      },
      call: createSdkCaller('gemini', (modelId) => googleClient(modelId)),
    });
  }

  if (anthropicApiKey) {
    const anthropicClient = createAnthropic({ apiKey: anthropicApiKey });
    providers.push({
      id: 'claude',
      name: 'Anthropic Claude',
      tiers: {
        fast: claudeFast,
        mid: claudeMid,
        strong: claudeStrong,
      },
      json: true,
      strictSchema: true,
      pdf: true,
      noTraining: true,
      maxContext: 200_000,
      paid: true,
      call: createSdkCaller('claude', (modelId) => anthropicClient(modelId)),
    });
  }

  if (groqApiKey) {
    providers.push({
      id: 'groq',
      name: 'Groq Cloud',
      tiers: {
        fast: groqModel,
        mid: groqModel,
        strong: groqModel,
      },
      json: true,
      strictSchema: false,
      pdf: false,
      noTraining: true,
      maxContext: 128_000,
      paid: false,
      call: createOpenAICompatibleCaller({
        providerId: 'groq',
        baseUrl: 'https://api.groq.com/openai/v1',
        apiKey: groqApiKey,
      }),
    });
  }

  if (ollamaConfig) {
    providers.push({
      id: 'ollama',
      name: 'Ollama Local',
      tiers: {
        fast: ollamaConfig.model,
        mid: ollamaConfig.model,
        strong: ollamaConfig.model,
      },
      json: true,
      strictSchema: false,
      pdf: false,
      noTraining: true,
      maxContext: 32_000,
      paid: false,
      call: createOpenAICompatibleCaller({
        providerId: 'ollama',
        baseUrl: `${ollamaConfig.baseUrl.replace(/\/+$/, '')}/v1`,
      }),
    });
  }

  return providers;
}

export function createProviderRouter(options?: {
  defaultTimeoutMs?: number;
  maxRetries?: number;
  baseRetryDelayMs?: number;
}): ModelRouter {
  return new ModelRouter({
    store,
    providers: createEngineProviders(),
    ...options,
  });
}

export const router = createProviderRouter();

export function refreshRouterProviders(options?: {
  defaultTimeoutMs?: number;
  maxRetries?: number;
  baseRetryDelayMs?: number;
}): void {
  router.setProviders(createEngineProviders());
  if (options) {
    router.setRetryConfig(options);
  }
}

function sanitizeErrorMessage(message: string): string {
  return message
    .replace(/sk-ant-[a-zA-Z0-9_-]+/g, '[REDACTED]')
    .replace(/sk-[a-zA-Z0-9_-]{10,}/g, '[REDACTED]')
    .replace(/gsk_[a-zA-Z0-9_-]+/g, '[REDACTED]')
    .replace(/AIza[0-9A-Za-z_-]{10,}/g, '[REDACTED]')
    .replace(/Bearer\s+[a-zA-Z0-9._-]+/gi, 'Bearer [REDACTED]');
}

function toAIUnavailableError(err: unknown, mode: 'json' | 'text'): AIUnavailableError {
  if (err instanceof ConfigurationError) {
    return new AIUnavailableError(
      'AI service configuration missing or invalid. Configure GOOGLE_GENERATIVE_AI_API_KEY (or GEMINI_API_KEY) or ANTHROPIC_API_KEY.'
    );
  }
  if (err instanceof ProviderTimeoutError) {
    return new AIUnavailableError(
      mode === 'json'
        ? 'Diagnostic AI request timed out. Please retry in a few moments.'
        : 'Voice sparring AI request timed out. Please retry in a few moments.'
    );
  }

  const rawMsg = err instanceof Error ? err.message : String(err);
  const msg = sanitizeErrorMessage(rawMsg);
  const lower = msg.toLowerCase();

  if (!getGoogleApiKey() && !getAnthropicApiKey()) {
    return new AIUnavailableError(
      'AI service configuration missing. Please add GOOGLE_GENERATIVE_AI_API_KEY or ANTHROPIC_API_KEY.'
    );
  }

  if (
    lower.includes('429') ||
    lower.includes('overloaded') ||
    lower.includes('quota') ||
    lower.includes('high demand') ||
    lower.includes('exhausted')
  ) {
    return new AIUnavailableError(
      mode === 'json'
        ? 'Our diagnostic intelligence engine is momentarily overloaded. Please retry in a few moments.'
        : 'Voice sparring engine is momentarily overloaded. Please retry in a few moments.'
    );
  }

  return new AIUnavailableError(
    mode === 'json' ? `Diagnostic AI Error: ${msg}` : `Voice Sparring AI Error: ${msg}`
  );
}

export async function generateJSON<T extends z.ZodTypeAny>(
  params: GenerateJSONParams<T>
): Promise<z.infer<T>> {
  const taskName = params.task || 'unspecified';
  const promptVersion = `${taskName}@1`;

  try {
    const req: LLMRequest<z.infer<T>> = {
      tier: params.tier,
      task: taskName,
      system: params.system,
      prompt: params.prompt,
      schema: params.schema as unknown as z.ZodType<z.infer<T>>,
      sensitivity: params.sensitivity || 'personal',
      userId: params.userId,
      promptVersion,
      temperature: params.temperature ?? 0,
    };

    const result = await router.json(req);
    return result.data;
  } catch (err: unknown) {
    throw toAIUnavailableError(err, 'json');
  }
}

export async function generateText(params: GenerateTextParams): Promise<string> {
  const taskName = params.task || 'unspecified';
  const promptVersion = `${taskName}@1`;
  const combinedPrompt = (params.messages ?? [])
    .map((m) => `${m.role}: ${m.content}`)
    .join('\n\n');

  try {
    const result = await router.text({
      tier: params.tier,
      task: taskName,
      system: params.system,
      prompt: combinedPrompt,
      messages: params.messages,
      sensitivity: params.sensitivity || 'personal',
      userId: params.userId,
      promptVersion,
      temperature: params.temperature ?? 0,
    });
    return result.text;
  } catch (err: unknown) {
    throw toAIUnavailableError(err, 'text');
  }
}

export {
  callAI,
  getTaskTimeoutMs,
  resolveProviderOrder,
  orderProviders,
} from './callAI';
export type { CallAIParams, AICallLogEntry, AITaskCategory } from './callAI';
