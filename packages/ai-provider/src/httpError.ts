import { NextResponse } from 'next/server';
import { z } from 'zod';
import { AIUnavailableError } from '@/lib/ai/provider';

export interface SafeAiErrorPayload {
  error: string;
  code: 'AI_UNAVAILABLE' | 'INVALID_AI_OUTPUT' | 'INTERNAL_ERROR';
  retryable: boolean;
}

/**
 * Maps AI provider, schema, and unexpected server errors to safe, predictable
 * client-facing HTTP responses without exposing stack traces, prompts, or keys.
 */
export function toSafeAiErrorResponse(
  err: unknown,
  fallbackMessage = 'Something went wrong. Your progress is saved — please try again.'
): NextResponse<SafeAiErrorPayload> {
  if (err instanceof AIUnavailableError) {
    return NextResponse.json(
      {
        error: err.message,
        code: 'AI_UNAVAILABLE',
        retryable: true,
      },
      { status: 503 }
    );
  }

  if (err instanceof z.ZodError) {
    return NextResponse.json(
      {
        error: 'The AI returned an unexpected response format. Your progress is saved — please retry.',
        code: 'INVALID_AI_OUTPUT',
        retryable: true,
      },
      { status: 502 }
    );
  }

  return NextResponse.json(
    {
      error: fallbackMessage,
      code: 'INTERNAL_ERROR',
      retryable: false,
    },
    { status: 500 }
  );
}
