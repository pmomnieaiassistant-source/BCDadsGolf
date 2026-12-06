// Tournaments: the screens talk to this port. The real one calls the `compete` server function; FakeTournaments runs the
// same rules in memory for the design lab.
import * as T from '../domain/competition/tournament';
import { competeSender } from './compete';

export type TourPlan = Pick<T.Tournament, 'name' | 'startDate' | 'endDate' | 'teams' | 'sessions' | 'guests'>;
export interface TourSummary { id: string; name: string; organizer: string; startDate: string; endDate: string; teams: [string, string]; units: [number, number]; total: number; left: number; winner: 0 | 1 | null; tied: boolean }
/** live: how each match scored from a round stands, worked out by the server (absent for the rest). */
export interface TourView { tournament: T.Tournament; now: string; live?: Record<string, { state: string; headline: string }> }
export type Outcome = { winner: 0 | 1 | null; label: string };

export interface TournamentPort {
  list(): Promise<TourSummary[]>;
  view(id: string): Promise<TourView>;
  create(plan: TourPlan): Promise<TourView>;
  update(id: string, plan: TourPlan): Promise<TourView>;
  result(id: string, matchId: string, o: Outcome): Promise<TourView>;
  correct(id: string, matchId: string, o: Outcome | null, reason: string): Promise<TourView>;
  /** Score a match from the golfers' own round (null unlinks). guestPids: which golfer in the round each guest is. */
  link(id: string, matchId: string, roundId: string | null, guestPids?: Record<string, string>): Promise<TourView>;
}

const rid = () => crypto.randomUUID();

export function summaryOf(t: T.Tournament): TourSummary {
  const s = T.score(t);
  return { id: t.id, name: t.name, organizer: t.organizer, startDate: t.startDate, endDate: t.endDate, teams: [t.teams[0].name, t.teams[1].name], units: s.units, total: s.total, left: s.left, winner: s.winner, tied: s.tied };
}

export function remoteTournaments(cfg: Parameters<typeof competeSender>[0]): TournamentPort {
  const send = competeSender(cfg);
  return {
    list: () => send({ action: 'tour_list' }),
    view: (id) => send({ action: 'tour_view', tournamentId: id }),
    create: (plan) => send({ action: 'tour_create', requestId: rid(), plan }),
    update: (id, plan) => send({ action: 'tour_update', requestId: rid(), tournamentId: id, plan }),
    result: (id, matchId, o) => send({ action: 'tour_result', requestId: rid(), tournamentId: id, matchId, winner: o.winner, label: o.label }),
    correct: (id, matchId, o, reason) => send({ action: 'tour_correct', requestId: rid(), tournamentId: id, matchId, result: o, reason }),
    link: (id, matchId, roundId, guestPids) => send({ action: 'tour_link', requestId: rid(), tournamentId: id, matchId, roundId, ...(guestPids ? { guestPids } : {}) }),
  };
}

/** In memory, for the design lab: made-up golfers, nothing saved. */
export class FakeTournaments implements TournamentPort {
  constructor(public me: string, private now = () => new Date().toISOString(), private all = new Map<string, T.Tournament>(), private n = { v: 0 }) {}
  /** The same tournaments, seen by another golfer. */
  as(me: string) { return new FakeTournaments(me, this.now, this.all, this.n); }
  private out(t: T.Tournament): TourView { this.all.set(t.id, t); return { tournament: t, now: this.now() }; }
  private get(id: string) { const t = this.all.get(id); if (!t) throw new Error('No such tournament.'); return t; }
  async list() { return [...this.all.values()].reverse().map(summaryOf); }
  async view(id: string) { return { tournament: this.get(id), now: this.now() }; }
  async create(plan: TourPlan) { return this.out(T.create({ id: `fake-${++this.n.v}`, requestId: rid(), organizer: this.me, at: this.now(), ...plan })); }
  async update(id: string, plan: TourPlan) { return this.out(T.update(this.get(id), this.me, { requestId: rid(), at: this.now(), ...plan })); }
  async result(id: string, matchId: string, o: Outcome) { return this.out(T.record(this.get(id), this.me, { requestId: rid(), matchId, ...o, at: this.now() })); }
  async correct(id: string, matchId: string, o: Outcome | null, reason: string) { return this.out(T.correct(this.get(id), this.me, { requestId: rid(), matchId, result: o, reason, at: this.now() })); }
  async link(id: string, matchId: string, roundId: string | null, guestPids?: Record<string, string>) { return this.out(T.link(this.get(id), this.me, { requestId: rid(), matchId, roundId, guestPids, at: this.now() })); }
}
