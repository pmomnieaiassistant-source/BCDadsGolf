// The narrow door to the server: call one database function by name with named arguments (Supabase's REST "rpc"
// route), as the signed-in member. No client library: one fetch, so there is nothing extra to load or pin.
// Only the publishable key ever reaches the browser; who the caller is comes from their own session token.

export interface Rpc { call<T>(fn: string, args?: Record<string, unknown>): Promise<T> }

/** code: what the app can act on. retry: true when the request may not have arrived (try again later). */
export class RpcError extends Error {
  constructor(public code: 'network' | 'server' | 'conflict' | 'forbidden' | 'invalid' | 'signed_out', message: string, public retry: boolean) { super(message); }
}

/** Map a Postgres error code and message to what the golfer sees. Messages raised by our functions are plain words. */
export function fromPg(code: string | undefined, message: string): RpcError {
  if (code === '40001') return new RpcError('conflict', message, false);
  if (code === '42501') return new RpcError('forbidden', /permission denied/i.test(message) ? 'You cannot do that.' : message, false);
  if (code === 'PGRST301' || code === 'PGRST302') return new RpcError('signed_out', 'Please sign in again.', false);
  if (code === 'P0001' || code?.startsWith('22') || code?.startsWith('23')) return new RpcError('invalid', code === 'P0001' ? message : 'That was not accepted.', false);
  return new RpcError('server', 'Something went wrong on the server. Try again in a moment.', true);
}

export interface RestConfig { url: string; publishableKey: string; schema: string; token(): Promise<string | null>; fetch?: typeof fetch }

export function restRpc(cfg: RestConfig): Rpc {
  const f = cfg.fetch ?? fetch;
  return {
    async call<T>(fn: string, args: Record<string, unknown> = {}) {
      if (!/^[a-z_]+$/.test(fn)) throw new RpcError('invalid', 'Unknown action.', false);
      const token = await cfg.token();
      let res: Response;
      try {
        res = await f(`${cfg.url.replace(/\/$/, '')}/rest/v1/rpc/${fn}`, {
          method: 'POST',
          headers: { apikey: cfg.publishableKey, authorization: `Bearer ${token ?? cfg.publishableKey}`, 'content-type': 'application/json', 'content-profile': cfg.schema, 'accept-profile': cfg.schema },
          body: JSON.stringify(args),
        });
      } catch {
        throw new RpcError('network', 'No signal. Your change is saved on this phone and will be sent.', true);
      }
      const text = await res.text();
      const body = text ? JSON.parse(text) as unknown : null;
      if (res.ok) return body as T;
      if (res.status >= 500 && res.status !== 501) throw new RpcError('server', 'Something went wrong on the server. Try again in a moment.', true);
      const e = (body ?? {}) as { code?: string; message?: string };
      if (res.status === 401) throw new RpcError('signed_out', 'Please sign in again.', false);
      throw fromPg(e.code, e.message ?? 'That was not accepted.');
    },
  };
}
