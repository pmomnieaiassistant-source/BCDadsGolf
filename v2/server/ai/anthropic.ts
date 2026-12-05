// Anthropic as an AI provider. The edge entry (server/edge/ai.ts) makes the official SDK client with the key from the
// platform's secrets and passes it here; this file never sees or logs the key.
// Structured answers use output_config.format with a JSON schema, so the reply is JSON that follows the schema.
import { AiProviderError, type AiProvider, type AiReply, type AiRequest } from './provider';

/** The part of the SDK client this adapter uses (`client.messages.create`). */
export interface MessagesClient {
  messages: {
    create(body: Record<string, unknown>, options?: { signal?: AbortSignal }): Promise<{
      content: Array<{ type: string; text?: string }>;
      stop_reason: string | null;
      usage: { input_tokens: number; output_tokens: number };
    }>;
  };
}

/** Map an SDK error (every SDK API error carries an HTTP `status`) to our own kinds. */
export function failureOf(e: unknown): AiProviderError {
  const x = e as { name?: string; status?: number };
  if (x?.name === 'AbortError' || x?.name === 'APIConnectionTimeoutError') return new AiProviderError('timeout', true);
  switch (x?.status) {
    case 401: case 403: return new AiProviderError('not_configured', false);
    case 400: case 404: case 413: case 422: return new AiProviderError('bad_request', false);
    case 429: return new AiProviderError('rate_limited', true);
    case 500: case 502: case 503: case 504: case 529: return new AiProviderError('overloaded', true);
    default: return new AiProviderError('other', false);
  }
}

/** The user turn: any pictures first, then the text (plain text when there are none). */
export function contentOf(req: AiRequest): string | Array<Record<string, unknown>> {
  if (!req.images?.length) return req.user;
  return [
    ...req.images.map((i) => ({ type: 'image', source: { type: 'base64', media_type: i.mediaType, data: i.data } })),
    { type: 'text', text: req.user },
  ];
}

export function anthropicProvider(client: MessagesClient): AiProvider {
  return {
    name: 'anthropic',
    async complete(req: AiRequest, signal: AbortSignal): Promise<AiReply> {
      let res;
      try {
        res = await client.messages.create({
          model: req.model,
          max_tokens: req.maxTokens,
          system: req.system,
          messages: [{ role: 'user', content: contentOf(req) }],
          output_config: { format: { type: 'json_schema', schema: req.schema } },
        }, { signal });
      } catch (e) { throw failureOf(e); }
      const stop = res.stop_reason === 'end_turn' ? 'end' : res.stop_reason === 'max_tokens' ? 'max_tokens' : res.stop_reason === 'refusal' ? 'refusal' : 'other';
      if (stop === 'refusal') throw new AiProviderError('refused', false);
      const text = res.content.filter((b) => b.type === 'text').map((b) => b.text ?? '').join('');
      let json: unknown = null;
      try { json = JSON.parse(text); } catch { json = null; }
      return { json, inputTokens: res.usage.input_tokens, outputTokens: res.usage.output_tokens, stop };
    },
  };
}
