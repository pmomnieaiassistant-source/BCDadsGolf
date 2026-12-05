// What the edge entries use from `npm:postgres` (resolved by Deno at deploy time, not by Node).
declare module 'npm:postgres@3.4.5' {
  type Tx = { unsafe(sql: string, args?: unknown[]): Promise<Array<Record<string, unknown>>> };
  type Client = { begin<T>(f: (tx: Tx) => Promise<T>): Promise<T> };
  const postgres: (url: string, options: Record<string, unknown>) => Client;
  export default postgres;
}

// What the `ai` entry uses from the official Anthropic SDK (resolved by Deno at deploy time, not by Node).
declare module 'npm:@anthropic-ai/sdk@1.11.0' {
  export default class Anthropic {
    constructor(options: { apiKey: string; maxRetries?: number; timeout?: number });
    messages: import('../ai/anthropic').MessagesClient['messages'];
  }
}
