// The money ledger, app side: the calls to the club server, and an in-memory stand-in for the design lab and tests
// that follows the same rules (src/domain/ledger). The server decides everything that counts; the phone only shows it.
import { createContext, useContext } from 'react';
import { betNet, paymentNet, splitNet, type Cents, type Net } from '../domain/ledger/ledger';
import { competeSender } from './compete';
import { restRpc } from './rpc';

export interface ThreadItem { id: string; by: string | null; name: string | null; body: string; at: string }
export interface LedgerEntry {
  id: string; kind: 'cost' | 'bet' | 'game' | 'payment'; title: string; amountCents: Cents;
  data: { payer?: string; shares?: Record<string, Cents>; sides?: [string[], string[]]; winner?: 0 | 1 | null; halved?: boolean; formatId?: string; from?: string; to?: string };
  net: Net; parties: string[]; roundId: string | null; tournamentId: string | null; gameId: string | null;
  status: 'open' | 'final' | 'void'; createdBy: string; createdAt: string; updatedAt: string; voidReason: string | null;
  context: string | null; comments: number; thread?: ThreadItem[];
}
export interface Person { id: string; name: string; venmo: string | null }
export interface Stake { gameId: string; cents: Cents }
export interface LedgerBook { me: string; people: Person[]; entries: LedgerEntry[]; stakes?: Stake[] }
export interface Where { roundId?: string; tournamentId?: string }

export interface LedgerPort {
  home(): Promise<LedgerBook>;
  forContext(w: Where): Promise<LedgerBook>;
  entry(id: string): Promise<LedgerEntry>;
  addCost(x: { id: string; title: string; amount: Cents; payer: string; shares: Record<string, Cents> } & Where): Promise<LedgerEntry>;
  addBet(x: { id: string; title: string; amount: Cents; sides: [string[], string[]] } & Where): Promise<LedgerEntry>;
  settle(id: string, winner: 0 | 1 | null): Promise<LedgerEntry>;
  pay(x: { id: string; from: string; to: string; amount: Cents; title?: string }): Promise<LedgerEntry>;
  void(id: string, reason: string): Promise<LedgerEntry>;
  comment(entryId: string, body: string): Promise<LedgerEntry>;
  setVenmo(handle: string | null): Promise<void>;
  setStake(roundId: string, gameId: string, cents: Cents | null): Promise<Stake[]>;
  postGames(roundId: string): Promise<{ posted: string[]; skipped: Array<{ gameId: string; why: string }> }>;
}

/** The ledger, when this app talks to a club server; null on the phone-only app. Screens hide it if a call is refused. */
export const LedgerCtx = createContext<LedgerPort | null>(null);
export const useLedger = () => useContext(LedgerCtx);

export function remoteLedger(cfg: Parameters<typeof competeSender>[0]): LedgerPort {
  const send = competeSender(cfg);
  const rpc = restRpc({ url: cfg.url, publishableKey: cfg.publishableKey, schema: 'press', token: () => cfg.token(), fetch: cfg.fetch });
  const w = (x: Where) => ({ p_round: x.roundId ?? null, p_tour: x.tournamentId ?? null });
  return {
    home: () => rpc.call('ledger_home'),
    forContext: (x) => rpc.call('ledger_for', w(x)),
    entry: (id) => rpc.call('ledger_entry', { p_id: id }),
    addCost: (x) => rpc.call('ledger_add_cost', { p_id: x.id, p_title: x.title, p_amount: x.amount, p_payer: x.payer, p_shares: x.shares, ...w(x) }),
    addBet: (x) => rpc.call('ledger_add_bet', { p_id: x.id, p_title: x.title, p_amount: x.amount, p_sides: x.sides, ...w(x) }),
    settle: (id, winner) => rpc.call('ledger_settle_bet', { p_id: id, p_winner: winner }),
    pay: (x) => rpc.call('ledger_pay', { p_id: x.id, p_from: x.from, p_to: x.to, p_amount: x.amount, p_title: x.title ?? 'Paid' }),
    void: (id, reason) => rpc.call('ledger_void', { p_id: id, p_reason: reason }),
    comment: (entryId, body) => rpc.call('ledger_comment', { p_id: crypto.randomUUID(), p_entry: entryId, p_body: body }),
    setVenmo: async (handle) => { await rpc.call('ledger_set_venmo', { p_handle: handle }); },
    setStake: (roundId, gameId, cents) => rpc.call('ledger_set_stake', { p_round: roundId, p_game: gameId, p_cents: cents }),
    postGames: (roundId) => send({ action: 'ledger_post', roundId }),
  };
}

/** In memory, for the design lab and tests. Follows the server's rules for who may do what, in plain words. */
export class FakeLedger implements LedgerPort {
  entries: LedgerEntry[] = [];
  stakes: Record<string, Stake[]> = {};
  constructor(public people: Person[], public me: string, private ctx: { round?: (id: string) => string[]; tour?: (id: string) => string[] } = {}) {}
  as(me: string) { const f = Object.create(this) as FakeLedger; f.me = me; return f; }
  private now = () => new Date().toISOString();
  private name = (id: string) => this.people.find((p) => p.id === id)?.name ?? 'Someone';
  private inCtx(w: Where, id: string) { return w.roundId ? (this.ctx.round?.(w.roundId) ?? []).includes(id) : w.tournamentId ? (this.ctx.tour?.(w.tournamentId) ?? []).includes(id) : false; }
  private sees(e: LedgerEntry) { return e.parties.includes(this.me) || e.createdBy === this.me || this.inCtx({ roundId: e.roundId ?? undefined, tournamentId: e.tournamentId ?? undefined }, this.me); }
  private get(id: string) { const e = this.entries.find((x) => x.id === id); if (!e || !this.sees(e)) throw new Error('No such entry.'); return e; }
  private note(e: LedgerEntry, body: string, by: string | null = null) { e.thread = [...(e.thread ?? []), { id: crypto.randomUUID(), by, name: by && this.name(by), body, at: this.now() }]; if (by) e.comments++; }
  private put(x: Omit<LedgerEntry, 'createdBy' | 'createdAt' | 'updatedAt' | 'voidReason' | 'context' | 'comments' | 'thread' | 'gameId'> & { gameId?: string | null }) {
    const old = this.entries.find((e) => e.id === x.id);
    if (old) return structuredClone(old);
    if (x.parties.length < 2) throw new Error('An entry needs at least two people.');
    const w = { roundId: x.roundId ?? undefined, tournamentId: x.tournamentId ?? undefined };
    if ((w.roundId || w.tournamentId) && x.parties.some((p) => !this.inCtx(w, p))) throw new Error(`Everyone in it must be in this ${w.roundId ? 'round' : 'tournament'}.`);
    if (!w.roundId && !w.tournamentId && !x.parties.includes(this.me)) throw new Error('You can only add entries you are part of.');
    const e: LedgerEntry = { ...x, gameId: x.gameId ?? null, createdBy: this.me, createdAt: this.now(), updatedAt: this.now(), voidReason: null, context: w.roundId ? 'Harbor Links' : w.tournamentId ? 'Harbor Cup' : null, comments: 0, thread: [] };
    this.entries.unshift(e);
    return structuredClone(e);
  }
  private book(es: LedgerEntry[]): LedgerBook { return { me: this.me, people: this.people, entries: structuredClone(es.map(({ thread: _t, ...e }) => e)) }; }
  async home() { return this.book(this.entries.filter((e) => e.parties.includes(this.me) || e.createdBy === this.me)); }
  async forContext(w: Where) { return { ...this.book(this.entries.filter((e) => (w.roundId && e.roundId === w.roundId) || (w.tournamentId && e.tournamentId === w.tournamentId))), stakes: w.roundId ? this.stakes[w.roundId] ?? [] : [] }; }
  async entry(id: string) { return structuredClone(this.get(id)); }
  async addCost(x: Parameters<LedgerPort['addCost']>[0]) {
    return this.put({ id: x.id, kind: 'cost', title: x.title, amountCents: x.amount, data: { payer: x.payer, shares: x.shares }, net: splitNet(x.payer, x.amount, x.shares),
      parties: [...new Set([x.payer, ...Object.keys(x.shares)])], roundId: x.roundId ?? null, tournamentId: x.tournamentId ?? null, status: 'final' });
  }
  async addBet(x: Parameters<LedgerPort['addBet']>[0]) {
    betNet(x.sides, x.amount, null);
    return this.put({ id: x.id, kind: 'bet', title: x.title, amountCents: x.amount, data: { sides: x.sides, winner: null, halved: false }, net: {},
      parties: [...x.sides[0], ...x.sides[1]], roundId: x.roundId ?? null, tournamentId: x.tournamentId ?? null, status: 'open' });
  }
  async settle(id: string, winner: 0 | 1 | null) {
    const e = this.get(id);
    if (!e.parties.includes(this.me) && e.createdBy !== this.me) throw new Error('Only someone in the bet can mark the result.');
    const was = e.status;
    e.net = betNet(e.data.sides!, e.amountCents, winner); e.data = { ...e.data, winner, halved: winner === null }; e.status = 'final';
    this.note(e, `${this.name(this.me)} marked it ${winner === null ? 'halved' : `${e.data.sides![winner]!.map(this.name).join(' & ')} won`}${was === 'final' ? ' (changed)' : ''}.`);
    return structuredClone(e);
  }
  async pay(x: Parameters<LedgerPort['pay']>[0]) {
    if (x.from !== this.me && x.to !== this.me) throw new Error('Only the two people in a payment can record it.');
    return this.put({ id: x.id, kind: 'payment', title: x.title ?? 'Paid', amountCents: x.amount, data: { from: x.from, to: x.to }, net: paymentNet(x.from, x.to, x.amount), parties: [x.from, x.to], roundId: null, tournamentId: null, status: 'final' });
  }
  async void(id: string, reason: string) {
    const e = this.get(id);
    if (e.createdBy !== this.me) throw new Error('Only whoever added it can void it. Say what is wrong in its comments.');
    if (!reason.trim()) throw new Error('Say why, in up to 200 characters.');
    e.status = 'void'; e.voidReason = reason.trim(); this.note(e, `${this.name(this.me)} voided it: ${reason.trim()}`);
    return structuredClone(e);
  }
  async comment(entryId: string, body: string) {
    const e = this.get(entryId);
    if (!body.trim() || body.length > 500) throw new Error('A comment is 1 to 500 characters.');
    this.note(e, body.trim(), this.me);
    return structuredClone(e);
  }
  async setVenmo(handle: string | null) { this.people = this.people.map((p) => (p.id === this.me ? { ...p, venmo: handle?.replace(/^@/, '') || null } : p)); }
  async setStake(roundId: string, gameId: string, cents: Cents | null) {
    const xs = (this.stakes[roundId] ?? []).filter((s) => s.gameId !== gameId);
    this.stakes[roundId] = cents ? [...xs, { gameId, cents }] : xs;
    return this.stakes[roundId]!;
  }
  async postGames() { return { posted: [], skipped: [] }; }
}
