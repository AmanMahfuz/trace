import type { ProviderCallRequest, ProviderCallResponse } from '@trace/engine';

export interface OpenAICompatibleAdapterConfig {
  providerId: string;
  baseUrl: string;
  apiKey?: string;
}

export function createOpenAICompatibleCaller(config: OpenAICompatibleAdapterConfig) {
  return async (params: ProviderCallRequest): Promise<ProviderCallResponse> => {
    const messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [];
    if (params.system) {
      messages.push({ role: 'system', content: params.system });
    }
    if (params.messages && params.messages.length > 0) {
      for (const m of params.messages) {
        messages.push({ role: m.role, content: m.content });
      }
    } else if (params.prompt) {
      messages.push({ role: 'user', content: params.prompt });
    }

    const body: Record<string, unknown> = {
      model: params.model,
      messages,
      temperature: params.temperature ?? 0,
    };
    if (params.schema) {
      body.response_format = { type: 'json_object' };
      const hasJsonWord = messages.some((m) => /\bjson\b/i.test(m.content));
      if (!hasJsonWord) {
        messages.unshift({
          role: 'system',
          content: 'Return only valid JSON matching the requested structure.',
        });
      }
    }

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (config.apiKey) {
      headers.Authorization = `Bearer ${config.apiKey}`;
    }

    const endpoint = `${config.baseUrl.replace(/\/+$/, '')}/chat/completions`;
    const response = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: params.abortSignal,
    });

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      const err = new Error(
        `${config.providerId} HTTP ${response.status}: ${errText.slice(0, 300)}`
      ) as Error & { statusCode?: number };
      err.statusCode = response.status;
      throw err;
    }

    const payload = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };

    const text = payload.choices?.[0]?.message?.content ?? '';
    const tokensIn = payload.usage?.prompt_tokens ?? 0;
    const tokensOut = payload.usage?.completion_tokens ?? 0;

    if (params.schema) {
      const parsed = JSON.parse(text);
      params.schema.parse(parsed);
      return {
        rawText: text,
        tokensIn,
        tokensOut,
      };
    }

    return {
      rawText: text,
      tokensIn,
      tokensOut,
    };
  };
}
