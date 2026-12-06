// The Compete screens talk to this port. The real one calls the `compete` server function (server/compete.ts);
// FakeCompete runs the same rule modules in memory for the design lab, with a made-up opponent you can act as.
import * as C from '../domain/competition/challenge';
import { newSession, sealFirstCard, commitChaseHole, viewFor, CommandError, type MatchSession, type MatchView } from '../domain/competition/sealed';
import { planMatch } from '../domain/competition/crossCourse';
import { selectScope } from '../domain/golf/layout';
import type { LayoutSnapshot } from '../domain/golf/types';
import { RpcError } from './rpc';

export type TermsIn = Omit<C.Terms, 'version' | 'author'>;

export interface ChallengeSummary {
  id: string; proposer: string; opponent: string; status: C.Status; versions: C.Terms[]; acceptedVersion: number | null; amendment: number | null;
  declared: string[]; myRound: string | null; result: C.Challenge['result']; reason: string | null; history: C.Challenge['history'];
  waitingOn: string | null; firstToPost: string | null;
  /** Set for a championship match: its terms are the season's. */
  season: C.Challenge['season'] | null;
}
export type SpectatorView = Pick<MatchView, 'id' | 'viewer' | 'status' | 'result'>;

export interface CompetePort {
  list(): Promise<ChallengeSummary[]>;
  view(id: string): Promise<{ challenge: ChallengeSummary; match: MatchView | SpectatorView | null }>;
  offer(opponent: string, terms: TermsIn): Promise<ChallengeSummary>;
  counter(id: string, terms: TermsIn): Promise<ChallengeSummary>;
  amend(id: string, terms: TermsIn): Promise<ChallengeSummary>;
  accept(id: string, version: number): Promise<ChallengeSummary>;
  decline(id: string, reason?: string): Promise<ChallengeSummary>;
  withdraw(id: string, reason?: string): Promise<ChallengeSummary>;
  cancel(id: string, reason: string): Promise<ChallengeSummary>;
  declare(id: string, roundId: string): Promise<ChallengeSummary>;
  /** A challenge played together: name one round (that you keep score for) for both golfers. */
  playTogether?(id: string, roundId: string): Promise<ChallengeSummary>;
  postCard(id: string): Promise<MatchView>;
  chase(id: string, expectedRevision: number, holeId: string, gross: number): Promise<MatchView>;
  settle(id: string): Promise<ChallengeSummary>;
}

const rid = () => crypto.randomUUID();

/** Calls the server function over HTTPS as the signed-in member. Every command carries a fresh request id. */
export function remoteCompete(cfg: { url: string; publishableKey: string; token(): Promise<string | null>; fetch?: typeof fetch }): CompetePort {
  const send = competeSender(cfg);
  return remoteCompeteWith(send);
}

/** One call to the `compete` server function as the signed-in member, with failures in plain words. */
export function competeSender(cfg: { url: string; publishableKey: string; token(): Promise<string | null>; fetch?: typeof fetch }) {
  return async <T>(body: Record<string, unknown>): Promise<T> => {
    let res: Response;
    try {
      res = await (cfg.fetch ?? fetch)(`${cfg.url.replace(/\/$/, '')}/functions/v1/compete`, {
        method: 'POST', headers: { apikey: cfg.publishableKey, authorization: `Bearer ${(await cfg.token()) ?? ''}`, 'content-type': 'application/json' }, body: JSON.stringify(body),
      });
    } catch { throw new RpcError('network', 'No signal. Try again when you are connected.', true); }
    const j = (await res.json().catch(() => ({}))) as { error?: { code: string; message: string } } & T;
    if (res.ok) return j as T;
    const code = j.error?.code === 'conflict' ? 'conflict' : j.error?.code === 'forbidden' ? 'forbidden' : res.status >= 500 ? 'server' : 'invalid';
    throw new RpcError(code, j.error?.message ?? 'That was not accepted.', res.status >= 500);
  };
}

function remoteCompeteWith(send: ReturnType<typeof competeSender>): CompetePort {
  return {
    list: () => send({ action: 'list' }),
    view: (id) => send({ action: 'view', challengeId: id }),
    offer: (opponent, terms) => send({ action: 'offer', requestId: rid(), opponent, terms }),
    counter: (id, terms) => send({ action: 'counter', requestId: rid(), challengeId: id, terms }),
    amend: (id, terms) => send({ action: 'amend', requestId: rid(), challengeId: id, terms }),
    accept: (id, version) => send({ action: 'accept', requestId: rid(), challengeId: id, version }),
    decline: (id, reason) => send({ action: 'decline', requestId: rid(), challengeId: id, reason }),
    withdraw: (id, reason) => send({ action: 'withdraw', requestId: rid(), challengeId: id, reason }),
    cancel: (id, reason) => send({ action: 'cancel', requestId: rid(), challengeId: id, reason }),
    declare: (id, roundId) => send({ action: 'declare', requestId: rid(), challengeId: id, roundId }),
    playTogether: (id, roundId) => send({ action: 'play_together', requestId: rid(), challengeId: id, roundId }),
    postCard: (id) => send({ action: 'post_card', requestId: rid(), challengeId: id }),
    chase: (id, expectedRevision, holeId, gross) => send({ action: 'chase', requestId: rid(), challengeId: id, expectedRevision, holeId, gross }),
    settle: (id) => send({ action: 'settle', requestId: rid(), challengeId: id }),
  };
}

export function summarize(c: C.Challenge, viewer: string, at: string): ChallengeSummary {
  return {
    id: c.id, proposer: c.proposer, opponent: c.opponent, status: C.statusAt(c, at), versions: c.versions, acceptedVersion: c.acceptedVersion,
    amendment: c.amendment, declared: Object.keys(c.declared), myRound: c.declared[viewer]?.roundId ?? null, result: c.result, reason: c.reason,
    history: c.history, waitingOn: C.waitingOn(c, at), firstToPost: C.firstToPost(c), season: c.season ?? null,
  };
}

/**
 * In-memory stand-in for the design lab. `as(member)` returns the same port acting as someone else, so one screen
 * can play both sides. Rounds are made-up: each side's card is given by `cards`.
 */
export class FakeCompete implements CompetePort {
  private store: Map<string, { c: C.Challenge; m: MatchSession | null }>;
  constructor(public me: string, private layout: LayoutSnapshot, private cards: Record<string, Record<string, number>>, private indexes: Record<string, number>, store?: Map<string, { c: C.Challenge; m: MatchSession | null }>) {
    this.store = store ?? new Map();
  }
  as(member: string) { return new FakeCompete(member, this.layout, this.cards, this.indexes, this.store); }
  private now() { return new Date().toISOString(); }
  private get(id: string) { const x = this.store.get(id); if (!x) throw new RpcError('invalid', 'No such challenge.', false); return x; }
  private wrap<T>(f: () => T): Promise<T> {
    try { return Promise.resolve(f()); } catch (e) {
      if (e instanceof C.ChallengeError || e instanceof CommandError) return Promise.reject(new RpcError(e.code === 'stale' || e.code === 'conflict' ? 'conflict' : 'invalid', e.message, false));
      return Promise.reject(e);
    }
  }
  private put(id: string, c: C.Challenge) { const x = this.get(id); x.c = c; return summarize(c, this.me, this.now()); }
  private matchView(x: { c: C.Challenge; m: MatchSession | null }) { return x.m ? viewFor(x.m, x.c.proposer === this.me || x.c.opponent === this.me ? this.me : null) : null; }

  list() { return Promise.resolve([...this.store.values()].filter((x) => x.c.proposer === this.me || x.c.opponent === this.me).map((x) => summarize(x.c, this.me, this.now())).reverse()); }
  view(id: string) { return this.wrap(() => { const x = this.get(id); return { challenge: summarize(x.c, this.me, this.now()), match: this.matchView(x) }; }); }
  offer(opponent: string, terms: TermsIn) { return this.wrap(() => { const c = C.offer({ id: rid(), requestId: rid(), proposer: this.me, opponent, terms, at: this.now() }); this.store.set(c.id, { c, m: null }); return summarize(c, this.me, this.now()); }); }
  counter(id: string, terms: TermsIn) { return this.wrap(() => this.put(id, C.counter(this.get(id).c, this.me, { requestId: rid(), terms, at: this.now() }))); }
  amend(id: string, terms: TermsIn) { return this.wrap(() => this.put(id, C.proposeAmendment(this.get(id).c, this.me, { requestId: rid(), terms, at: this.now() }))); }
  accept(id: string, version: number) { return this.wrap(() => this.put(id, C.accept(this.get(id).c, this.me, { requestId: rid(), version, at: this.now() }))); }
  decline(id: string, reason?: string) { return this.wrap(() => this.put(id, C.decline(this.get(id).c, this.me, { requestId: rid(), at: this.now(), reason }))); }
  withdraw(id: string, reason?: string) { return this.wrap(() => this.put(id, C.withdraw(this.get(id).c, this.me, { requestId: rid(), at: this.now(), reason }))); }
  cancel(id: string, reason: string) { return this.wrap(() => this.put(id, C.cancel(this.get(id).c, this.me, { requestId: rid(), at: this.now(), reason }))); }
  declare(id: string, roundId: string) {
    return this.wrap(() => {
      const x = this.get(id);
      const s = this.put(id, C.declare(x.c, this.me, { requestId: rid(), roundId, at: this.now() }));
      const t = C.agreed(x.c)!;
      if (t.timing === 'async' && x.c.declared[x.c.proposer] && x.c.declared[x.c.opponent] && !x.m) {
        const layout = { ...this.layout, holes: selectScope(this.layout.holes, t.holes) };
        const side = (m: string) => ({ layout, index: this.indexes[m] ?? null, allowancePct: t.allowancePct });
        x.m = newSession({ id, members: { A: x.c.proposer, B: x.c.opponent }, firstSide: C.firstToPost(x.c) === x.c.opponent ? 'B' : 'A', plan: planMatch(side(x.c.proposer), side(x.c.opponent)) });
      }
      return s;
    });
  }
  postCard(id: string) { return this.wrap(() => { const x = this.get(id); if (!x.m) throw new C.ChallengeError('state', 'Both golfers must declare a round first.'); x.m = sealFirstCard(x.m, this.me, this.cards[this.me] ?? {}); return viewFor(x.m, this.me); }); }
  chase(id: string, expectedRevision: number, holeId: string, gross: number) {
    return this.wrap(() => {
      const x = this.get(id);
      if (!x.m) throw new C.ChallengeError('state', 'The chase has not started.');
      x.m = commitChaseHole(x.m, this.me, { requestId: rid(), expectedRevision, holeId, gross });
      if (x.m.result) { const w = x.m.result.winner; x.c = C.recordResult(x.c, { requestId: `result:${id}`, winner: w === 'halve' ? null : x.m.members[w], label: x.m.result.label, at: this.now() }); }
      return viewFor(x.m, this.me);
    });
  }
  settle(_id: string): Promise<ChallengeSummary> { return Promise.reject(new RpcError('invalid', 'Same-day challenges are settled by the server.', false)); }
}
