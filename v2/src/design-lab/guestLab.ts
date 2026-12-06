// Design lab stand-ins for guest scorecards: a guest's link over a made-up round, and a member's list of links.
// Nothing leaves the page; made-up golfers only.
import { applyCommand, LocalBackend } from '../data/local';
import type { GuestLinks, GuestPort, GuestView, TourGuestPort } from '../data/guest';
import type { Tournament } from '../domain/competition/tournament';
import type { LinkedRound } from '../domain/competition/tournamentRounds';
import { FIXTURES } from './fixtures';

/** A guest (Sam Bunker, p2) on the "live" fixture round. 'ended' shows the link that no longer works. */
export function labGuestPort(state: 'live' | 'final' | 'ended' = 'live'): GuestPort {
  let r = FIXTURES[state === 'final' ? 'final' : 'live']!.round();
  const until = new Date(Date.now() + 30 * 864e5).toISOString();
  const view = async (): Promise<GuestView> => {
    await new Promise((ok) => setTimeout(ok, 150));
    if (state === 'ended') throw new Error('This scorecard link has expired or been turned off. Ask for a new one.');
    return { pid: 'p2', until, round: { ...r, createdBy: '', participants: r.participants.map((p) => ({ ...p, memberId: null })) } };
  };
  return {
    view,
    async score(holeId, patch, requestId) {
      r = applyCommand(r, r.createdBy, { type: 'score', requestId, participantId: 'p2', holeId, patch, at: new Date().toISOString() });
      return view();
    },
  };
}

/** The phone-only backend with pretend guest links, so the Card tab's "Guests' scorecards" can be tried. */
export class LabLinksBackend extends LocalBackend {
  private live: GuestLinks['links'] = [];
  async guestLinks(): Promise<GuestLinks> { return { until: new Date(Date.now() + 30 * 864e5).toISOString(), links: this.live }; }
  async makeGuestLink(_roundId: string, pid: string) {
    this.live = [...this.live.filter((l) => l.pid !== pid), { pid, createdAt: new Date().toISOString(), by: 'Alex Fairway', mine: true, lastUsedAt: null }];
    return Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, '0')).join('');
  }
  async stopGuestLink(_roundId: string, pid: string) { this.live = this.live.filter((l) => l.pid !== pid); }
}

/**
 * A guest's tournament link over a made-up two-team event: Sam Bunker (a guest on the Links team) plays Alex Fairway
 * in singles, scored from the "live" fixture round, and can open their own card in it. 'ended' shows a dead link.
 */
export function labTourGuestPort(state: 'live' | 'ended' = 'live'): TourGuestPort {
  const card = labGuestPort('live');
  const SAM = 'guest-sam00001';
  const day = new Date().toISOString().slice(0, 10);
  const t: Tournament = {
    id: 'lab-tour', name: 'Harbor Cup', organizer: 'member-0001', startDate: day, endDate: day,
    teams: [{ name: 'Harbor', captain: 'member-0001', players: ['member-0001', 'member-0002'] }, { name: 'Links', captain: 'member-0003', players: ['member-0003', SAM] }],
    guests: [{ id: SAM, name: 'Sam Bunker' }],
    sessions: [{ id: 's1', name: 'Saturday singles', date: day, format: 'singles', holes: 'all', points: 1, matches: [
      { id: 'm1', sides: [['member-0001'], [SAM]], result: null, roundId: 'lab-round', guestPids: { [SAM]: 'p2' } },
      { id: 'm2', sides: [['member-0002'], ['member-0003']], result: { winner: 1, label: '3 & 2', by: 'member-0003', at: `${day}T15:00:00Z` } },
    ] }],
    seen: [], history: [],
  };
  return {
    async view() {
      await new Promise((ok) => setTimeout(ok, 150));
      if (state === 'ended') throw new Error('This scorecard link has expired or been turned off. Ask for a new one.');
      const { round: r } = await card.view();
      const linked: LinkedRound = {
        id: 'lab-round', scope: r.scope, status: r.status, holes: r.holes, sealed: false, pickups: [],
        players: r.participants.map((p) => ({ pid: p.id, memberId: p.id === 'p1' ? 'member-0001' : null, name: p.name, courseHandicap: p.courseHandicap })),
        gross: Object.fromEntries(Object.entries(r.scores).map(([pid, hs]) => [pid, Object.fromEntries(Object.entries(hs).map(([h, s]) => [h, s.gross ?? null]))])),
      };
      return {
        guestId: SAM, until: new Date(Date.now() + 31 * 864e5).toISOString(), tournament: t,
        names: { 'member-0001': 'Alex Fairway', 'member-0002': 'Jo Rake', 'member-0003': 'Pat Wedge' },
        rounds: { 'lab-round': linked }, cards: [{ matchId: 'm1', session: 'Saturday singles', roundId: 'lab-round', pid: 'p2' }],
      };
    },
    round: () => card,
  };
}
