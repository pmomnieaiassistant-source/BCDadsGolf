// One way to ask a language model for a structured answer, whoever provides it. The rest of the AI service only sees
// this interface, so a provider can be swapped (or faked in tests) without touching the tasks.

export interface AiRequest {
  model: string;
  system: string;
  user: string;
  maxTokens: number;
  schema: Record<string, unknown>; // JSON Schema the answer must follow
  /** Pictures sent before the text (a photo of a paper card). Base64, already checked for type and size. */
  images?: AiImage[];
}
export type ImageType = 'image/jpeg' | 'image/png' | 'image/webp';
export interface AiImage { mediaType: ImageType; data: string }

export interface AiReply {
  json: unknown; // the parsed answer (still to be checked by the task)
  inputTokens: number;
  outputTokens: number;
  stop: 'end' | 'max_tokens' | 'refusal' | 'other';
}

export type AiFailure = 'timeout' | 'rate_limited' | 'overloaded' | 'not_configured' | 'bad_request' | 'refused' | 'other';
/** A provider problem in our own words. `retry`: worth one more try. The provider's own message is never shown. */
export class AiProviderError extends Error {
  constructor(public kind: AiFailure, public retry: boolean) { super(kind); }
}

export interface AiProvider {
  name: string;
  complete(req: AiRequest, signal: AbortSignal): Promise<AiReply>;
}

/** A stand-in that answers from a script: used by tests and the design lab, and whenever no key is configured. */
export function scriptedProvider(answer: (req: AiRequest) => AiReply | AiProviderError | Promise<AiReply | AiProviderError>): AiProvider & { calls: AiRequest[] } {
  const calls: AiRequest[] = [];
  return {
    name: 'scripted', calls,
    async complete(req, signal) {
      calls.push(req);
      if (signal.aborted) throw new AiProviderError('timeout', true);
      const a = await answer(req);
      if (a instanceof AiProviderError) throw a;
      return a;
    },
  };
}

/** No key saved: every request is refused before anything leaves the server. */
export const notConfigured: AiProvider = { name: 'none', async complete() { throw new AiProviderError('not_configured', false); } };
