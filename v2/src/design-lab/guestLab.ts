// Design lab stand-ins for guest scorecards: a guest's link over a made-up round, and a member's list of links.
// Nothing leaves the page; made-up golfers only.
import { applyCommand, LocalBackend } from '../data/local';
import type { GuestLinks, GuestPort, GuestView } from '../data/guest';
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
