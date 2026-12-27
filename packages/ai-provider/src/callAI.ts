import { z } from 'zod';
import {
  ConfigurationError,
  ProviderCallRequest,
  ProviderCallResponse,
  ProviderConfig,
  ProviderTimeoutError,
} from '@trace/engine';
import { AIUnavailableError, createEngineProviders } from './provider';

export type AITaskCategory = 'extraction' | 'diagnostic' | 'matching' | 'rewrite';

export interface CallAIParams<T extends z.ZodTypeAny> {
  task: string;
  prompt: string;
  schema: T;
  system?: string;
  tier?: 'fast' | 'mid' | 'strong';
  temperature?: number;
  userId?: string;
  sensitivity?: 'personal' | 'public';
  providerOrder?: string[];
  timeoutMs?: number;
  retryDelayMs?: number;
  abortSignal?: AbortSignal;
  /** Optional provider override for unit testing */
  providers?: ProviderConfig[];
  /** Optional logger override for unit testing */
  logger?: (entry: AICallLogEntry) => void;
}

export interface AICallLogEntry {
  provider: string;
  task: string;
  durationMs: number;
  tokensIn?: number;
  tokensOut?: number;
  outcome: 'success' | 'timeout' | 'rate_limited' | 'http_5xx' | 'invalid_json' | 'error';
}

const DEFAULT_RETRY_DELAY_MS = 1_000;

const TASK_TIMEOUT_MS: Record<string, number> = {
  // 90s: Extraction & Diagnostic
  extraction: 90_000,
  candidate_intelligence: 90_000,
  diagnostic: 90_000,
  preparation_plan: 90_000,
  interview_evaluate: 90_000,
  autopsy: 90_000,

  // 60s: Matching
  matching: 60_000,
  job_intelligence: 60_000,
  tailoring_diffs: 60_000,

  // 30s: Small rewrites & turns
  rewrite: 30_000,
  small_rewrites: 30_000,
  refine_bullet: 30_000,
  resume_bullet_suggest: 30_000,
  resume_bullet_questions: 30_000,
  resume_bullet_synthesize: 30_000,
  regenerate_bullet_with_detail: 30_000,
  interview_text_turn: 30_000,
  resume_copilot: 12_000,
};

export function getTaskTimeoutMs(task: string): number {
  const normalized = task.trim().toLowerCase();
  return TASK_TIMEOUT_MS[normalized] ?? 60_000;
}

export function resolveProviderOrder(explicitOrder?: string[]): string[] {
  if (explicitOrder && explicitOrder.length > 0) {
    return explicitOrder.map((p) => p.trim().toLowerCase()).filter(Boolean);
  }
  const envOrder = process.env.AI_PROVIDER_ORDER?.trim();
  if (envOrder) {
    const parsed = envOrder
      .split(',')
      .map((p) => p.trim().toLowerCase())
      .filter(Boolean);
    if (parsed.length > 0) return parsed;
  }
  return ['gemini', 'groq'];
}

export function orderProviders(
  providers: ProviderConfig[],
  explicitOrder?: string[]
): ProviderConfig[] {
  const order = resolveProviderOrder(explicitOrder);
  const byId = new Map(providers.map((p) => [p.id.toLowerCase(), p]));
  const ordered: ProviderConfig[] = [];

  for (const id of order) {
    const match = byId.get(id);
    if (match) {
      ordered.push(match);
      byId.delete(id);
    }
  }

  return ordered;
}

function sanitizeLogError(message: string): string {
  return message
    .replace(/sk-ant-[a-zA-Z0-9_-]+/g, '[REDACTED]')
    .replace(/sk-[a-zA-Z0-9_-]{10,}/g, '[REDACTED]')
    .replace(/gsk_[a-zA-Z0-9_-]+/g, '[REDACTED]')
    .replace(/AIza[0-9A-Za-z_-]{10,}/g, '[REDACTED]')
    .replace(/Bearer\s+[a-zA-Z0-9._-]+/gi, 'Bearer [REDACTED]');
}

function extractHttpStatus(err: unknown): number | null {
  if (!err || typeof err !== 'object') return null;
  const obj = err as Record<string, unknown>;
  if (typeof obj.status === 'number') return obj.status;
  if (typeof obj.statusCode === 'number') return obj.statusCode;
  const msg = err instanceof Error ? err.message : '';
  const match = msg.match(/\b(400|401|403|404|422|429|500|502|503|504)\b/);
  return match ? Number(match[1]) : null;
}

function classifyErrorOutcome(
  err: unknown
): { outcome: AICallLogEntry['outcome']; retryableAfterDelay: boolean } {
  if (err instanceof ProviderTimeoutError) {
    return { outcome: 'timeout', retryableAfterDelay: true };
  }
  const status = extractHttpStatus(err);
  if (status === 429) {
    return { outcome: 'rate_limited', retryableAfterDelay: true };
  }
  if (status !== null && status >= 500 && status <= 599) {
    return { outcome: 'http_5xx', retryableAfterDelay: true };
  }
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  if (msg.includes('timed out') || msg.includes('timeout') || (err instanceof Error && err.name === 'AbortError')) {
    return { outcome: 'timeout', retryableAfterDelay: true };
  }
  if (msg.includes('429') || msg.includes('rate limit') || msg.includes('quota') || msg.includes('overloaded')) {
    return { outcome: 'rate_limited', retryableAfterDelay: true };
  }
  if (msg.includes('500') || msg.includes('502') || msg.includes('503') || msg.includes('504') || msg.includes('econnreset') || msg.includes('network')) {
    return { outcome: 'http_5xx', retryableAfterDelay: true };
  }
  return { outcome: 'error', retryableAfterDelay: false };
}

function cleanJsonString(str: string): string {
  const trimmed = str.trim();
  const match = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return match ? match[1].trim() : trimmed;
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  if (signal?.aborted) return Promise.reject(new Error('Request aborted'));
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      reject(new Error('Request aborted'));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function defaultLogger(entry: AICallLogEntry): void {
  const payload = JSON.stringify({
    event: 'ai_call',
    provider: entry.provider,
    task: entry.task,
    durationMs: entry.durationMs,
    ...(entry.tokensIn !== undefined ? { tokensIn: entry.tokensIn } : {}),
    ...(entry.tokensOut !== undefined ? { tokensOut: entry.tokensOut } : {}),
    outcome: entry.outcome,
  });
  if (entry.outcome === 'success') {
    console.info(payload);
  } else {
    console.warn(payload);
  }
}

async function invokeWithTimeout(
  provider: ProviderConfig,
  req: Omit<ProviderCallRequest, 'abortSignal'>,
  timeoutMs: number,
  externalSignal?: AbortSignal
): Promise<ProviderCallResponse> {
  if (!provider.call) {
    throw new ConfigurationError(`Provider ${provider.id} has no execution handler configured.`);
  }
  if (externalSignal?.aborted) {
    throw new Error('Request aborted');
  }

  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let onExternalAbort: (() => void) | undefined;

  try {
    const promises: Array<Promise<ProviderCallResponse>> = [
      provider.call({ ...req, abortSignal: controller.signal }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(new ProviderTimeoutError(provider.id, timeoutMs));
        }, timeoutMs);
      }),
    ];

    if (externalSignal) {
      promises.push(
        new Promise<never>((_, reject) => {
          onExternalAbort = () => {
            controller.abort();
            reject(new Error('Request aborted'));
          };
          externalSignal.addEventListener('abort', onExternalAbort, { once: true });
        })
      );
    }

    return await Promise.race(promises);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    if (externalSignal && onExternalAbort) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}

function parseAndValidate<T extends z.ZodTypeAny>(
  rawText: string,
  schema: T
): { success: true; data: z.infer<T> } | { success: false; message: string } {
  try {
    const parsed = JSON.parse(cleanJsonString(rawText));
    const validated = schema.safeParse(parsed);
    if (validated.success) {
      return { success: true, data: validated.data };
    }
    return { success: false, message: validated.error.message };
  } catch (err) {
    return {
      success: false,
      message: err instanceof Error ? err.message : 'Invalid JSON output',
    };
  }
}

export async function callAI<T extends z.ZodTypeAny>(
  params: CallAIParams<T>
): Promise<z.infer<T>> {
  const allProviders = params.providers ?? createEngineProviders();
  const candidates = orderProviders(allProviders, params.providerOrder);

  if (candidates.length === 0) {
    throw new AIUnavailableError(
      'AI service configuration missing. Configure GEMINI_API_KEY or GROQ_API_KEY.'
    );
  }

  const tier = params.tier ?? 'mid';
  const timeoutMs = params.timeoutMs ?? getTaskTimeoutMs(params.task);
  const retryDelayMs = params.retryDelayMs ?? DEFAULT_RETRY_DELAY_MS;
  const log = params.logger ?? defaultLogger;
  const temperature = params.temperature ?? 0;

  let lastErrorMessage = 'All AI providers failed.';

  for (const provider of candidates) {
    if (params.abortSignal?.aborted) {
      throw new AIUnavailableError('AI request was cancelled.');
    }

    const model = provider.tiers[tier];
    let transientRetriesUsed = 0;
    let jsonRetriesUsed = 0;

    while (true) {
      const attemptStart = Date.now();
      const isRepairRetry = jsonRetriesUsed > 0;
      const requestPrompt = isRepairRetry
        ? `${params.prompt}\n\nIMPORTANT: Your previous response was not valid JSON matching the required schema. Respond with ONLY a valid JSON object.`
        : params.prompt;

      try {
        const res = await invokeWithTimeout(
          provider,
          {
            tier,
            model,
            system: params.system,
            prompt: requestPrompt,
            jsonMode: true,
            strictSchema: provider.strictSchema ?? false,
            schema: params.schema,
            temperature,
          },
          timeoutMs,
          params.abortSignal
        );

        const validated = parseAndValidate(res.rawText, params.schema);
        const durationMs = Date.now() - attemptStart;

        if (validated.success) {
          log({
            provider: provider.id,
            task: params.task,
            durationMs,
            tokensIn: res.tokensIn,
            tokensOut: res.tokensOut,
            outcome: 'success',
          });
          return validated.data;
        }

        log({
          provider: provider.id,
          task: params.task,
          durationMs,
          tokensIn: res.tokensIn,
          tokensOut: res.tokensOut,
          outcome: 'invalid_json',
        });
        lastErrorMessage = `Provider ${provider.id} returned invalid JSON.`;

        if (jsonRetriesUsed < 1) {
          jsonRetriesUsed += 1;
          continue;
        }
        break;
      } catch (err) {
        const durationMs = Date.now() - attemptStart;
        if (params.abortSignal?.aborted) {
          throw new AIUnavailableError('AI request was cancelled.');
        }

        // Handle SDK-level JSON/schema parse errors thrown inside provider.call
        if (err instanceof SyntaxError || err instanceof z.ZodError) {
          log({
            provider: provider.id,
            task: params.task,
            durationMs,
            outcome: 'invalid_json',
          });
          lastErrorMessage = `Provider ${provider.id} returned invalid JSON.`;
          if (jsonRetriesUsed < 1) {
            jsonRetriesUsed += 1;
            continue;
          }
          break;
        }

        const classified = classifyErrorOutcome(err);
        log({
          provider: provider.id,
          task: params.task,
          durationMs,
          outcome: classified.outcome,
        });

        const rawMsg = err instanceof Error ? err.message : String(err);
        lastErrorMessage = sanitizeLogError(rawMsg);

        if (classified.retryableAfterDelay && transientRetriesUsed < 1) {
          transientRetriesUsed += 1;
          await sleep(retryDelayMs, params.abortSignal);
          continue;
        }
        break;
      }
    }
  }

  throw new AIUnavailableError(
    `All AI providers failed (${lastErrorMessage}). Your input is saved — please retry.`
  );
}
