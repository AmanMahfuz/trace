import { z } from 'zod';
import {
  Router,
  LLMRequest,
  CallMeta,
  ProviderConfig,
  Tier,
  CapacityError,
  ConfigurationError,
  ProviderTimeoutError,
  ProviderCallRequest,
  ProviderCallResponse,
} from '../types';
import { Store } from '../store';
import { CircuitBreaker } from './circuit-breaker';
import { BudgetGuard } from './budget';
import { RouterCache } from './cache';
import { createDefaultRegistry } from './registry';

export interface ModelRouterOptions {
  store: Store;
  providers?: ProviderConfig[];
  circuitBreaker?: CircuitBreaker;
  budgetGuard?: BudgetGuard;
  cache?: RouterCache;
  defaultTimeoutMs?: number;
  maxRetries?: number;
  baseRetryDelayMs?: number;
}

const DEFAULT_JSON_TIMEOUT_MS = 30_000;
const DEFAULT_TEXT_TIMEOUT_MS = 20_000;
const DEFAULT_MAX_RETRIES = 1;
const DEFAULT_BASE_RETRY_DELAY_MS = 250;
const MAX_RETRY_DELAY_MS = 3_000;

function extractHttpStatus(err: unknown): number | null {
  if (!err || typeof err !== 'object') return null;
  const obj = err as Record<string, unknown>;
  if (typeof obj.status === 'number') return obj.status;
  if (typeof obj.statusCode === 'number') return obj.statusCode;
  const msg = err instanceof Error ? err.message : '';
  const match = msg.match(/\b(400|401|403|404|422|429|500|502|503|504)\b/);
  return match ? Number(match[1]) : null;
}

function extractRetryAfterMs(err: unknown): number | null {
  if (err && typeof err === 'object') {
    const obj = err as Record<string, unknown>;
    const headers = obj.headers as Record<string, unknown> | undefined;
    const raw = headers?.['retry-after'] ?? headers?.['Retry-After'];
    if (typeof raw === 'string' && /^\d+$/.test(raw.trim())) {
      return Number(raw.trim()) * 1000;
    }
  }
  const msg = err instanceof Error ? err.message : String(err);
  const match = msg.match(/retry[- ]?after[:\s]+(\d+)/i);
  return match ? Number(match[1]) * 1000 : null;
}

function isPermanentConfigOrClientError(err: unknown): boolean {
  if (err instanceof ConfigurationError) return true;
  const status = extractHttpStatus(err);
  if (status !== null && [400, 401, 403, 404, 422].includes(status)) {
    return true;
  }
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return (
    msg.includes('api key') ||
    msg.includes('invalid_api_key') ||
    msg.includes('authentication') ||
    msg.includes('unauthorized') ||
    msg.includes('forbidden') ||
    msg.includes('model not found')
  );
}

function isTransientError(err: unknown): boolean {
  if (isPermanentConfigOrClientError(err)) return false;
  if (err instanceof ProviderTimeoutError) return true;
  const status = extractHttpStatus(err);
  if (status !== null && [429, 500, 502, 503, 504].includes(status)) {
    return true;
  }
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return (
    msg.includes('econnreset') ||
    msg.includes('etimedout') ||
    msg.includes('econnrefused') ||
    msg.includes('enotfound') ||
    msg.includes('socket hang up') ||
    msg.includes('network') ||
    msg.includes('timed out') ||
    msg.includes('timeout') ||
    msg.includes('overloaded') ||
    msg.includes('rate limit') ||
    (err instanceof Error && err.name === 'AbortError')
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class ModelRouter implements Router {
  private store: Store;
  private providers: ProviderConfig[];
  private circuitBreaker: CircuitBreaker;
  private budgetGuard: BudgetGuard;
  private cache: RouterCache;
  private defaultTimeoutMs?: number;
  private maxRetries: number;
  private baseRetryDelayMs: number;

  constructor(options: ModelRouterOptions) {
    this.store = options.store;
    this.providers = options.providers ?? createDefaultRegistry();
    this.circuitBreaker = options.circuitBreaker || new CircuitBreaker();
    this.budgetGuard = options.budgetGuard || new BudgetGuard(options.store);
    this.cache = options.cache || new RouterCache(options.store);
    this.defaultTimeoutMs = options.defaultTimeoutMs;
    this.maxRetries = Math.max(0, options.maxRetries ?? DEFAULT_MAX_RETRIES);
    this.baseRetryDelayMs = Math.max(0, options.baseRetryDelayMs ?? DEFAULT_BASE_RETRY_DELAY_MS);
  }

  private async callWithTimeoutAndRetry(
    provider: ProviderConfig,
    callReq: Omit<ProviderCallRequest, 'abortSignal'>,
    timeoutMs: number,
    maxRetries: number
  ): Promise<ProviderCallResponse> {
    if (!provider.call) {
      throw new ConfigurationError(`Provider ${provider.id} has no execution handler configured.`);
    }

    const totalAttempts = 1 + Math.max(0, maxRetries);
    let lastError: unknown;

    for (let attempt = 0; attempt < totalAttempts; attempt++) {
      const controller = new AbortController();
      let timer: ReturnType<typeof setTimeout> | undefined;

      try {
        const timeoutPromise = new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            controller.abort();
            reject(new ProviderTimeoutError(provider.id, timeoutMs));
          }, timeoutMs);
        });

        return await Promise.race([
          provider.call({ ...callReq, abortSignal: controller.signal }),
          timeoutPromise,
        ]);
      } catch (err: unknown) {
        lastError = err;
        const hasMoreAttempts = attempt < totalAttempts - 1;
        if (!hasMoreAttempts || !isTransientError(err)) {
          throw err;
        }

        // Respect Retry-After only if bounded within MAX_RETRY_DELAY_MS; otherwise fail over immediately
        const retryAfterMs = extractRetryAfterMs(err);
        if (retryAfterMs !== null && retryAfterMs > MAX_RETRY_DELAY_MS) {
          throw err;
        }

        const expDelay = this.baseRetryDelayMs * Math.pow(2, attempt);
        const jitter = this.baseRetryDelayMs > 0 ? Math.floor(Math.random() * Math.min(50, this.baseRetryDelayMs)) : 0;
        const delayMs = Math.min(
          MAX_RETRY_DELAY_MS,
          retryAfterMs !== null ? retryAfterMs : expDelay + jitter
        );
        if (delayMs > 0) {
          await sleep(delayMs);
        }
      } finally {
        if (timer !== undefined) {
          clearTimeout(timer);
        }
      }
    }

    throw lastError;
  }

  getProviders(): ProviderConfig[] {
    return this.providers;
  }

  private cleanJsonString(str: string): string {
    const trimmed = str.trim();
    const match = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
    return match ? match[1].trim() : trimmed;
  }

  private async selectCandidateProviders(
    tier: Tier,
    sensitivity: 'personal' | 'public'
  ): Promise<ProviderConfig[]> {
    const candidates: ProviderConfig[] = [];

    for (const p of this.providers) {
      // 1. Sensitivity rule: personal data ONLY to noTraining providers
      if (sensitivity === 'personal' && !p.noTraining) {
        continue;
      }

      // 2. Circuit breaker check
      if (!this.circuitBreaker.isAvailable(p.id)) {
        continue;
      }

      // 3. Budget guard check (within 80% quota)
      const withinBudget = await this.budgetGuard.isWithinBudget(p);
      if (!withinBudget) {
        continue;
      }

      candidates.push(p);
    }

    // Sort by: free first (paid === false), then order in registry
    candidates.sort((a, b) => {
      const aPaid = Boolean(a.paid);
      const bPaid = Boolean(b.paid);
      if (aPaid === bPaid) return 0;
      return aPaid ? 1 : -1;
    });

    return candidates;
  }

  async json<T>(req: LLMRequest<T>): Promise<{ data: T; meta: CallMeta }> {
    const start = Date.now();
    const effectiveTemp = req.temperature ?? 0; // Default temperature 0 for scoring/extraction

    // 1. Cache lookup
    const cacheKey = req.cacheKey || (await this.cache.generateKey(req.task, req.promptVersion, req.prompt));
    const cachedData = await this.cache.get<T>(cacheKey, req.promptVersion);
    if (cachedData !== null) {
      const parsed = req.schema.safeParse(cachedData);
      if (parsed.success) {
        return {
          data: parsed.data,
          meta: {
            provider: 'cache',
            model: 'cached',
            latencyMs: Date.now() - start,
            fallbackDepth: 0,
            cached: true,
          },
        };
      }
    }

    // 2. Select eligible providers
    if (this.providers.length === 0) {
      throw new ConfigurationError('No AI providers are configured. Check API keys in environment.');
    }

    const candidates = await this.selectCandidateProviders(req.tier, req.sensitivity);
    if (candidates.length === 0) {
      throw new CapacityError();
    }

    const timeoutMs = req.timeoutMs ?? this.defaultTimeoutMs ?? DEFAULT_JSON_TIMEOUT_MS;
    const maxRetries = req.maxRetries ?? this.maxRetries;

    let fallbackDepth = 0;
    let lastError: unknown = null;

    for (const provider of candidates) {
      const model = provider.tiers[req.tier];
      const attemptStart = Date.now();

      try {
        // Initial model call with bounded timeout & transient retry
        const response: ProviderCallResponse = await this.callWithTimeoutAndRetry(
          provider,
          {
            tier: req.tier,
            model,
            system: req.system,
            prompt: req.prompt,
            jsonMode: provider.json,
            strictSchema: provider.strictSchema ?? false,
            schema: req.schema,
            temperature: effectiveTemp,
          },
          timeoutMs,
          maxRetries
        );

        // Parse JSON
        let parsedResult: { success: true; data: T } | { success: false; error: z.ZodError };
        try {
          const rawParsed = JSON.parse(this.cleanJsonString(response.rawText));
          parsedResult = req.schema.safeParse(rawParsed) as { success: true; data: T } | { success: false; error: z.ZodError };
        } catch (parseErr) {
          parsedResult = {
            success: false,
            error: new z.ZodError([
              {
                code: 'custom',
                path: [],
                message: parseErr instanceof Error ? parseErr.message : 'Invalid JSON string',
              },
            ]),
          };
        }

        // If schema validation failed, execute exactly ONE repair attempt
        if (!parsedResult.success) {
          try {
            const repairResponse = await this.callWithTimeoutAndRetry(
              provider,
              {
                tier: req.tier,
                model,
                system: 'You are a JSON schema repair assistant. Respond with ONLY valid JSON adhering to the specified schema.',
                prompt: `The following output failed validation:\n\nERROR:\n${parsedResult.error.message}\n\nORIGINAL OUTPUT:\n${response.rawText}\n\nProvide the corrected JSON object only:`,
                jsonMode: true,
                temperature: 0,
              },
              timeoutMs,
              0
            );

            const rawRepaired = JSON.parse(this.cleanJsonString(repairResponse.rawText));
            parsedResult = req.schema.safeParse(rawRepaired) as { success: true; data: T } | { success: false; error: z.ZodError };
          } catch {
            // Repair failed, fall through to fallback
          }
        }

        if (!parsedResult.success) {
          throw new Error(`Validation failed for provider ${provider.id}: ${parsedResult.error.message}`);
        }

        // Success! Record metrics & breaker success
        this.circuitBreaker.recordSuccess(provider.id);
        const tokensIn = response.tokensIn || 0;
        const tokensOut = response.tokensOut || 0;
        await this.budgetGuard.recordUsage(provider.id, 1, tokensIn + tokensOut, 0);

        // Save to cache
        await this.cache.set(cacheKey, parsedResult.data, req.promptVersion);

        // Log AI call (no personal text!)
        await this.store.logAiCall({
          userId: req.userId,
          task: req.task,
          tier: req.tier,
          provider: provider.id,
          model,
          latencyMs: Date.now() - attemptStart,
          fallbackDepth,
          ok: true,
          promptVersion: req.promptVersion,
          tokensIn,
          tokensOut,
        });

        return {
          data: parsedResult.data,
          meta: {
            provider: provider.id,
            model,
            latencyMs: Date.now() - start,
            fallbackDepth,
            cached: false,
            tokensIn,
            tokensOut,
          },
        };
      } catch (err: unknown) {
        lastError = err;
        this.circuitBreaker.recordFailure(provider.id, err);
        await this.budgetGuard.recordUsage(provider.id, 1, 0, 1);

        const errorClass = err instanceof Error ? err.name : 'UnknownError';
        await this.store.logAiCall({
          userId: req.userId,
          task: req.task,
          tier: req.tier,
          provider: provider.id,
          model,
          latencyMs: Date.now() - attemptStart,
          fallbackDepth,
          ok: false,
          errorClass,
          promptVersion: req.promptVersion,
        });

        fallbackDepth++;
      }
    }

    // All candidate providers failed
    throw new CapacityError(
      lastError instanceof Error ? lastError.message : 'High demand, all providers exhausted'
    );
  }

  getCircuitBreaker(): CircuitBreaker {
    return this.circuitBreaker;
  }

  async text(req: Omit<LLMRequest<string>, 'schema'>): Promise<{ text: string; meta: CallMeta }> {
    const start = Date.now();
    const effectiveTemp = req.temperature ?? 0;

    // 1. Cache lookup
    const cacheKey = req.cacheKey || (await this.cache.generateKey(req.task, req.promptVersion, req.prompt));
    const cachedText = await this.cache.get<string>(cacheKey, req.promptVersion);
    if (cachedText !== null && typeof cachedText === 'string') {
      return {
        text: cachedText,
        meta: {
          provider: 'cache',
          model: 'cached',
          latencyMs: Date.now() - start,
          fallbackDepth: 0,
          cached: true,
        },
      };
    }

    // 2. Select eligible providers
    if (this.providers.length === 0) {
      throw new ConfigurationError('No AI providers are configured. Check API keys in environment.');
    }

    const candidates = await this.selectCandidateProviders(req.tier, req.sensitivity);
    if (candidates.length === 0) {
      throw new CapacityError();
    }

    const timeoutMs = req.timeoutMs ?? this.defaultTimeoutMs ?? DEFAULT_TEXT_TIMEOUT_MS;
    const maxRetries = req.maxRetries ?? this.maxRetries;

    let fallbackDepth = 0;
    let lastError: unknown = null;

    for (const provider of candidates) {
      const model = provider.tiers[req.tier];
      const attemptStart = Date.now();

      try {
        const response: ProviderCallResponse = await this.callWithTimeoutAndRetry(
          provider,
          {
            tier: req.tier,
            model,
            system: req.system,
            prompt: req.prompt,
            messages: req.messages,
            jsonMode: false,
            temperature: effectiveTemp,
          },
          timeoutMs,
          maxRetries
        );

        this.circuitBreaker.recordSuccess(provider.id);
        const tokensIn = response.tokensIn || 0;
        const tokensOut = response.tokensOut || 0;
        await this.budgetGuard.recordUsage(provider.id, 1, tokensIn + tokensOut, 0);

        await this.cache.set(cacheKey, response.rawText, req.promptVersion);

        await this.store.logAiCall({
          userId: req.userId,
          task: req.task,
          tier: req.tier,
          provider: provider.id,
          model,
          latencyMs: Date.now() - attemptStart,
          fallbackDepth,
          ok: true,
          promptVersion: req.promptVersion,
          tokensIn,
          tokensOut,
        });

        return {
          text: response.rawText,
          meta: {
            provider: provider.id,
            model,
            latencyMs: Date.now() - start,
            fallbackDepth,
            cached: false,
            tokensIn,
            tokensOut,
          },
        };
      } catch (err: unknown) {
        lastError = err;
        this.circuitBreaker.recordFailure(provider.id, err);
        await this.budgetGuard.recordUsage(provider.id, 1, 0, 1);

        const errorClass = err instanceof Error ? err.name : 'UnknownError';
        await this.store.logAiCall({
          userId: req.userId,
          task: req.task,
          tier: req.tier,
          provider: provider.id,
          model,
          latencyMs: Date.now() - attemptStart,
          fallbackDepth,
          ok: false,
          errorClass,
          promptVersion: req.promptVersion,
        });

        fallbackDepth++;
      }
    }

    throw new CapacityError(
      lastError instanceof Error ? lastError.message : 'High demand, all providers exhausted'
    );
  }

  /**
   * Replaces registered providers (useful when environment configuration changes in tests).
   */
  public setProviders(providers: ProviderConfig[]): void {
    this.providers = providers;
  }

  /**
   * Updates timeout/retry configuration (useful for fast deterministic tests).
   */
  public setRetryConfig(config: {
    defaultTimeoutMs?: number;
    maxRetries?: number;
    baseRetryDelayMs?: number;
  }): void {
    if (config.defaultTimeoutMs !== undefined) {
      this.defaultTimeoutMs = config.defaultTimeoutMs;
    }
    if (config.maxRetries !== undefined) {
      this.maxRetries = config.maxRetries;
    }
    if (config.baseRetryDelayMs !== undefined) {
      this.baseRetryDelayMs = config.baseRetryDelayMs;
    }
  }
}
