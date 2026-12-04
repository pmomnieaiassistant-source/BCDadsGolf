// LocalBackend: everything on this device (IndexedDB). Good for solo and casual play offline. It is not a
// security boundary; sealed competition, invitations and anything shared needs the server backend.
import { addGame, addGameEvent, choosePar, RoundError, setScore, setStatus, startRound, type Round, type RoundDraft } from '../domain/round/round';
import { COURSES } from '../domain/fixtures/library';
import type { Course, Me, PressBackend, RoundCommand, RoundListItem } from './backend';
import type { KV } from './kv';

export function applyCommand(r: Round, actor: string, c: RoundCommand): Round {
  switch (c.type) {
    case 'score': return setScore(r, actor, c);
    case 'par': return choosePar(r, actor, c);
    case 'addGame': return addGame(r, actor, c);
    case 'gameEvent': return addGameEvent(r, actor, c);
    case 'status': return setStatus(r, actor, c);
  }
}

const listItem = (r: Round): RoundListItem => ({
  id: r.id, courseName: r.layout.courseName, teeName: r.layout.tee?.name ?? null, playDate: r.playDate, status: r.status,
  players: r.participants.map((p) => p.name), holes: r.holes.length,
  scored: r.holes.filter((h) => r.participants.some((p) => r.scores[p.id]?.[h.id]?.gross != null)).length,
});

export class LocalBackend implements PressBackend {
  private listeners = new Map<string, Set<(r: Round) => void>>();
  private chain: Promise<unknown> = Promise.resolve(); // one write at a time, so two taps never race

  constructor(private kv: KV, private uuid: () => string = () => crypto.randomUUID(), private library: Course[] = COURSES) {}

  private serial<T>(f: () => Promise<T>): Promise<T> {
    const next = this.chain.then(f, f);
    this.chain = next.catch(() => undefined);
    return next;
  }

  async me(): Promise<Me> {
    const raw = await this.kv.get('me');
    if (raw) return JSON.parse(raw) as Me;
    const m: Me = { id: this.uuid(), name: 'You', index: null };
    await this.kv.set('me', JSON.stringify(m));
    return m;
  }

  async saveMe(p: Partial<Pick<Me, 'name' | 'index'>>) {
    const m = { ...(await this.me()), ...p };
    if (!m.name.trim()) throw new Error('Your name cannot be blank.');
    await this.kv.set('me', JSON.stringify(m));
    return m;
  }

  async courses() { return this.library; }

  async rounds() {
    const ks = await this.kv.keys('round:');
    const rs = await Promise.all(ks.map(async (k) => JSON.parse((await this.kv.get(k))!) as Round));
    return rs.map(listItem).sort((a, b) => (a.playDate < b.playDate ? 1 : a.playDate > b.playDate ? -1 : 0));
  }

  async round(id: string) {
    const raw = await this.kv.get(`round:${id}`);
    return raw ? (JSON.parse(raw) as Round) : null;
  }

  startRound(d: RoundDraft) {
    return this.serial(async () => {
      const existing = await this.round(d.id);
      if (existing) return existing; // Tee off twice -> still one round
      const me = await this.me();
      if (d.createdBy !== me.id) throw new RoundError('forbidden', 'You can only start your own rounds.');
      const r = startRound(d);
      await this.kv.set(`round:${r.id}`, JSON.stringify(r));
      this.emit(r);
      return r;
    });
  }

  command(roundId: string, c: RoundCommand) {
    return this.serial(async () => {
      const r = await this.round(roundId);
      if (!r) throw new RoundError('missing', 'That round is not on this phone.');
      const me = await this.me();
      const next = applyCommand(r, me.id, c);
      if (next !== r) { await this.kv.set(`round:${roundId}`, JSON.stringify(next)); this.emit(next); }
      return next;
    });
  }

  watch(roundId: string, cb: (r: Round) => void) {
    const set = this.listeners.get(roundId) ?? new Set();
    set.add(cb); this.listeners.set(roundId, set);
    return () => { set.delete(cb); };
  }

  private emit(r: Round) { this.listeners.get(r.id)?.forEach((f) => f(r)); }
}
