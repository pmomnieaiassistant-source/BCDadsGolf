// A tiny async key-value store. The browser uses IndexedDB; tests use memory. Not a security boundary.
export interface KV {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  del(key: string): Promise<void>;
  keys(prefix: string): Promise<string[]>;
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
    };
  } catch {
    return new MemoryKV();
  }
}
