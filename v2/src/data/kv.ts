// A tiny async key-value store. The browser uses IndexedDB; tests use memory. Not a security boundary.
export interface KV {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  del(key: string): Promise<void>;
  keys(prefix: string): Promise<string[]>;
  /** Let go of the database (needed before it can be deleted). */
  close?(): void;
}

export class MemoryKV implements KV {
  private m = new Map<string, string>();
  async get(k: string) { return this.m.get(k) ?? null; }
  async set(k: string, v: string) { this.m.set(k, v); }
  async del(k: string) { this.m.delete(k); }
  async keys(p: string) { return [...this.m.keys()].filter((k) => k.startsWith(p)).sort(); }
}

/** IndexedDB store (one object store, string values). Falls back to memory when IndexedDB is unavailable (private mode). */
export async function openKV(name = 'the-press-v2'): Promise<KV> {
  if (typeof indexedDB === 'undefined') return new MemoryKV();
  try {
    const db = await new Promise<IDBDatabase>((res, rej) => {
      const r = indexedDB.open(name, 1);
      r.onupgradeneeded = () => r.result.createObjectStore('kv');
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    const tx = <T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>) => new Promise<T>((res, rej) => {
      const q = f(db.transaction('kv', mode).objectStore('kv'));
      q.onsuccess = () => res(q.result);
      q.onerror = () => rej(q.error);
    });
    return {
      get: async (k) => ((await tx('readonly', (s) => s.get(k))) as string | undefined) ?? null,
      set: async (k, v) => { await tx('readwrite', (s) => s.put(v, k)); },
      del: async (k) => { await tx('readwrite', (s) => s.delete(k)); },
      keys: async (p) => ((await tx('readonly', (s) => s.getAllKeys(IDBKeyRange.bound(p, p + '￿')))) as string[]).sort(),
      close: () => db.close(),
    };
  } catch {
    return new MemoryKV();
  }
}

/** Each sign-in account keeps its own database on the phone, so one member never sees another's saved data. */
export const accountDb = (subject: string) => `press2-acct-${subject}`;
/** The single database used before accounts were kept apart (adopted by its owner, then removed). */
export const LEGACY_DB = 'press2-server';

export function deleteKV(name: string): Promise<void> {
  if (typeof indexedDB === 'undefined') return Promise.resolve();
  return new Promise((res) => { const r = indexedDB.deleteDatabase(name); r.onsuccess = r.onerror = r.onblocked = () => res(); });
}

/** Copy the old shared database into this account's own, but only when it was this member's (its saved profile says so). */
export async function adoptLegacy(legacy: KV, mine: KV, memberId: string): Promise<'adopted' | 'not_mine' | 'empty'> {
  const keys = await legacy.keys('');
  if (!keys.length) return 'empty';
  try { if ((JSON.parse((await legacy.get('me')) ?? '{}') as { id?: string }).id !== memberId) return 'not_mine'; } catch { return 'not_mine'; }
  for (const k of keys) if ((await mine.get(k)) === null) await mine.set(k, (await legacy.get(k))!);
  return 'adopted';
}
