import { z } from 'zod';

export type Tier = 'fast' | 'mid' | 'strong';
export type Sensitivity = 'personal' | 'public';

export class CapacityError extends Error {
  constructor(message = 'High demand, try again soon') {
    super(message);
    this.name = 'CapacityError';
  }
}

export class CircuitBreakerError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CircuitBreakerError';
  }
}

export class ConfigurationError extends Error {
  constructor(message = 'No AI providers are validly configured') {
    super(message);
    this.name = 'ConfigurationError';
  }
}

export class ProviderTimeoutError extends Error {
  constructor(providerId: string, timeoutMs: number) {
    super(`Provider ${providerId} timed out after ${timeoutMs}ms`);
    this.name = 'ProviderTimeoutError';
  }
}

export interface ChatMessage {
  role: 'user' | 'assistant' | 'system';
  content: string;
}

export interface CallMeta {
  provider: string;
  model: string;
  latencyMs: number;
  fallbackDepth: number;
  cached: boolean;
  tokensIn?: number;
  tokensOut?: number;
}

export interface LLMRequest<T> {
  tier: Tier;
  task: string;                       // 'ingest_resume', 'match_evidence', ...
  system?: string;
  prompt: string;
  messages?: ChatMessage[];           // Structured conversation turns for text generation
  schema: z.ZodType<T>;
  files?: { mime: string; data: Uint8Array }[];
  sensitivity: 'personal' | 'public'; // routes to providers allowed for that data
  cacheKey?: string;                  // content hash; router checks llm_cache first
  userId?: string;
  promptVersion: string;              // e.g. 'match_evidence@3'
  temperature?: number;               // 0 for scoring tasks
  timeoutMs?: number;                 // optional per-request provider timeout override
  maxRetries?: number;                // optional bounded transient retry override
}

export interface ProviderCallRequest {
  tier: Tier;
  model: string;
  system?: string;
  prompt: string;
  messages?: ChatMessage[];
  jsonMode?: boolean;
  strictSchema?: boolean;             // Native strict structured output constraint
  schema?: z.ZodTypeAny;
  temperature?: number;
  abortSignal?: AbortSignal;
}

export interface ProviderCallResponse {
  rawText: string;
  tokensIn?: number;
  tokensOut?: number;
}

export interface ProviderConfig {
  id: string;
  name: string;
  tiers: Record<Tier, string>;
  json: boolean;
  strictSchema?: boolean;             // Flag indicating native structured JSON schema enforcement
  pdf: boolean;
  noTraining: boolean;
  maxContext: number;
  paid?: boolean;
  dailyQuota?: {
    calls?: number;
    tokens?: number;
  };
  call?: (req: ProviderCallRequest) => Promise<ProviderCallResponse>;
}

export interface Router {
  json<T>(req: LLMRequest<T>): Promise<{ data: T; meta: CallMeta }>;
  text(req: Omit<LLMRequest<string>, 'schema'>): Promise<{ text: string; meta: CallMeta }>;
}
