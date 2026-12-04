// Offline outbox (spec §18.3). Commands are stored in order with their idempotency key and sent one by one.
// A network failure stops the flush and keeps the queue; a definite rejection is moved aside for the golfer to see,
// never silently dropped and never retried forever. Resending is safe because the server dedupes on requestId.
import type { KV } from './kv';

export interface Queued<C> { seq: number; roundId: string; command: C; queuedAt: string; tries: number }
export interface Rejected<C> extends Queued<C> { reason: string; code: string }

export type SendResult = { ok: true } | { ok: false; retry: boolean; code: string; reason: string };

const pad = (n: number) => String(n).padStart(12, '0');

export class Outbox<C extends { requestId: string }> {
  constructor(private kv: KV, private prefix = 'outbox:') {}

  async enqueue(roundId: string, command: C, now: string) {
    const existing = await this.pending();
    if (existing.some((q) => q.command.requestId === command.requestId)) return; // already queued
    const seq = (existing.at(-1)?.seq ?? (Number(await this.kv.get(`${this.prefix}seq`)) || 0)) + 1;
    await this.kv.set(`${this.prefix}seq`, String(seq));
    await this.kv.set(`${this.prefix}q:${pad(seq)}`, JSON.stringify({ seq, roundId, command, queuedAt: now, tries: 0 } satisfies Queued<C>));
  }

  async pending(): Promise<Queued<C>[]> {
    const ks = await this.kv.keys(`${this.prefix}q:`);
    return Promise.all(ks.map(async (k) => JSON.parse((await this.kv.get(k))!) as Queued<C>));
  }

  async rejected(): Promise<Rejected<C>[]> {
    const ks = await this.kv.keys(`${this.prefix}x:`);
    return Promise.all(ks.map(async (k) => JSON.parse((await this.kv.get(k))!) as Rejected<C>));
  }

  async dismiss(seq: number) { await this.kv.del(`${this.prefix}x:${pad(seq)}`); }

  /** Send in order. Returns how many were sent and whether the queue is now empty. */
  async flush(send: (q: Queued<C>) => Promise<SendResult>) {
    let sent = 0;
    for (const q of await this.pending()) {
      let r: SendResult;
      try { r = await send(q); } catch (e) { r = { ok: false, retry: true, code: 'network', reason: (e as Error).message }; }
      const key = `${this.prefix}q:${pad(q.seq)}`;
      if (r.ok) { await this.kv.del(key); sent++; continue; }
      if (r.retry) { await this.kv.set(key, JSON.stringify({ ...q, tries: q.tries + 1 })); return { sent, empty: false, stoppedOn: r.code }; }
      await this.kv.del(key);
      await this.kv.set(`${this.prefix}x:${pad(q.seq)}`, JSON.stringify({ ...q, reason: r.reason, code: r.code } satisfies Rejected<C>));
    }
    return { sent, empty: true, stoppedOn: null as string | null };
  }
}
