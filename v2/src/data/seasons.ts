// Championships: the screens talk to this port. The real one calls the `compete` server function; FakeSeasons runs the
// same season rules in memory for the design lab.
import * as S from '../domain/competition/season';
import { competeSender } from './compete';

export interface SeasonSummary { id: string; name: string; status: S.Season['status']; organizer: string; players: string[]; champion: string | null; startDate: string; weeks: number; week: number }
export interface SeasonView { season: S.Season; now: string }

export interface SeasonPort {
  list(): Promise<SeasonSummary[]>;
  view(id: string): Promise<SeasonView>;
  create(name: string, players: string[], config: S.SeasonConfig): Promise<SeasonView>;
  playoffs(id: string, seeds: string[]): Promise<SeasonView>;
  settle(id: string, fixtureId: string, outcome: 'A' | 'B' | 'void', reason: string): Promise<SeasonView>;
}

const rid = () => crypto.randomUUID();

export function remoteSeasons(cfg: Parameters<typeof competeSender>[0]): SeasonPort {
  const send = competeSender(cfg);
  return {
    list: () => send({ action: 'season_list' }),
    view: (id) => send({ action: 'season_view', seasonId: id }),
    create: (name, players, config) => send({ action: 'season_create', requestId: rid(), name, players, config }),
    playoffs: (id, seeds) => send({ action: 'season_playoffs', requestId: rid(), seasonId: id, seeds }),
    settle: (id, fixtureId, outcome, reason) => send({ action: 'season_settle', requestId: rid(), seasonId: id, fixtureId, outcome, reason }),
  };
}

/** In memory, for the design lab: made-up golfers, nothing saved. */
export class FakeSeasons implements SeasonPort {
  private seasons = new Map<string, S.Season>();
  private n = 0;
  constructor(private me: string, private now = () => new Date().toISOString()) {}
  private id = () => `fake-${++this.n}`;
  private ids = { fixture: () => this.id(), challenge: () => this.id() };
  private out(s: S.Season): SeasonView { this.seasons.set(s.id, s); return { season: s, now: this.now() }; }
  async list() { return [...this.seasons.values()].map((s) => ({ id: s.id, name: s.name, status: s.status, organizer: s.organizer, players: s.players, champion: s.champion, startDate: s.config.startDate, weeks: s.config.weeks, week: S.currentWeek(s, this.now()) })); }
  async view(id: string) { const s = this.seasons.get(id); if (!s) throw new Error('No such championship.'); return { season: s, now: this.now() }; }
  async create(name: string, players: string[], config: S.SeasonConfig) { return this.out(S.createSeason({ id: this.id(), requestId: rid(), name, organizer: this.me, players, config, at: this.now(), challengeId: () => this.id() })); }
  async playoffs(id: string, seeds: string[]) { return this.out(S.startPlayoffs((await this.view(id)).season, this.me, { requestId: rid(), seeds, at: this.now(), days: 7 }, this.ids).season); }
  async settle(id: string, fixtureId: string, outcome: 'A' | 'B' | 'void', reason: string) { return this.out(S.adjudicate((await this.view(id)).season, this.me, { requestId: rid(), fixtureId, outcome, reason, at: this.now() }, this.ids).season); }
  /** Design lab only: decide a fixture as if its match had been played. */
  play(id: string, fixtureId: string, winner: string | null) { const s = this.seasons.get(id)!; return this.out(S.recordFixture(s, fixtureId, { winner, label: winner ? '2 & 1' : 'Halved', at: this.now() }, this.ids).season); }
}
