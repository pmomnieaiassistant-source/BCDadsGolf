// Guest scorecards. A guest (someone in a round who is not a member) opens a link with a token in it, with no sign-in.
// The link shows the round (every card, the games, the standings) and lets them enter their own scores only; the
// server takes whose card from the link, never from what the phone sends. Members make and turn off links from the
// round's Card tab. The token is only in the link: the server keeps a hash of it.
import type { Round } from '../domain/round/round';
import type { Course, Me, PressBackend, RoundCommand, RoundListItem } from './backend';
import { RpcError, type Rpc } from './rpc';
import { beforeOf, toCall } from './server';
import type { Tournament } from '../domain/competition/tournament';
import { matchFromRound, type FromRound, type LinkedRound } from '../domain/competition/tournamentRounds';

/** What a guest's link opens: their card's id in the round, until when the link works, and the round. */
export interface GuestView { pid: string; until: string; round: Round }

/** The guest's side: their link's token is the only thing that says who they are. */
export interface GuestPort {
  view(): Promise<GuestView>;
  score(holeId: string, patch: Record<string, unknown>, requestId: string, before?: Record<string, unknown>): Promise<GuestView>;
}

/** A member's side: who in a round has a live link, and making or turning one off. */
export interface GuestLink { pid: string; createdAt: string; by: string; mine: boolean; lastUsedAt: string | null }
export interface GuestLinks { until: string; links: GuestLink[] }

export const isGuestToken = (t: string | undefined): t is string => !!t && /^[0-9a-f]{64}$/.test(t);
/** The link a guest is sent. The token goes after # so it is never sent to the web host or kept in its logs. */
export const guestUrl = (token: string, loc: Pick<Location, 'origin' | 'pathname'> = location) => `${loc.origin}${loc.pathname}#/guest/${token}`;

const fix = (v: GuestView): GuestView => ({ ...v, round: { ...v.round, playDate: String(v.round.playDate).slice(0, 10) } });

/** The guest's calls to the club server, signed out (the publishable key only). */
export function remoteGuest(rpc: Rpc, token: string): GuestPort {
  return {
    view: async () => fix(await rpc.call<GuestView>('guest_view', { p_token: token })),
    score: async (holeId, patch, requestId, before) =>
      fix(await rpc.call<GuestView>('guest_set_score', { p_token: token, p_hole: holeId, p_patch: patch, p_request: requestId, ...(before ? { p_before: before } : {}) })),
  };
}

const no = (): never => { throw new RpcError('forbidden', 'A guest scorecard can only enter your own scores.', false); };

/**
 * The round screen's data, for a guest. Only reading the round and entering the guest's own scores work; anything
 * else is refused here (and the server would refuse it too). No offline queue: a score that does not reach the
 * club says so, and the golfer taps it again.
 */
export class GuestBackend implements PressBackend {
  private last: GuestView | null = null;
  constructor(private port: GuestPort, private opts: { pollMs?: number } = {}) {}

  /** Who the guest is on this screen: never a member id. */
  async me(): Promise<Me> {
    const v = this.last ?? await this.load();
    return { id: `guest:${v.pid}`, name: v.round.participants.find((p) => p.id === v.pid)?.name ?? 'Guest', index: null, role: 'member' };
  }
  async load() { this.last = await this.port.view(); return this.last; }
  get view() { return this.last; }

  async round(id: string): Promise<Round | null> {
    const v = await this.load();
    return v.round.id === id ? v.round : null;
  }

  async command(roundId: string, c: RoundCommand): Promise<Round> {
    const v = this.last ?? await this.load();
    if (c.type !== 'score' || c.participantId !== v.pid || v.round.id !== roundId) return no();
    if(c.expectedRevision!==undefined&&c.expectedRevision!==v.round.revision)throw new Error('This card changed on another device. Refresh and try again.');
    const [, args] = toCall(roundId, { ...c, before: beforeOf(v.round, c) });
    this.last = await this.port.score(c.holeId, args.p_patch as Record<string, unknown>, c.requestId, args.p_before as Record<string, unknown> | undefined);
    this.emit(this.last.round);
    return this.last.round;
  }

  private listeners = new Set<(r: Round) => void>();
  private emit(r: Round) { this.listeners.forEach((f) => f(r)); }
  watch(_roundId: string, cb: (r: Round) => void) {
    this.listeners.add(cb);
    let last = this.last?.round.revision ?? -1;
    const timer = setInterval(async () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      try { const v = await this.load(); if (v.round.revision !== last) { last = v.round.revision; this.emit(v.round); } } catch { /* no signal or link ended: the next tick tries again */ }
    }, this.opts.pollMs ?? 8000);
    return () => { this.listeners.delete(cb); clearInterval(timer); };
  }

  saveMe = no; courses = (): Promise<Course[]> => no(); rounds = (): Promise<RoundListItem[]> => no(); startRound = no; addCourse = no;
  imports = no; saveImport = no; removeImport = no; journal = no; saveNote = no; indexHistory = no; feed = no;
  greens = async (): Promise<null> => null; // guests get no yardages: the greens belong to the club
}

// ------------------------------------------------------------------ tournaments

/** A guest's tournament link: #/guest/t/<token>. */
export const tourGuestUrl = (token: string, loc: Pick<Location, 'origin' | 'pathname'> = location) => `${loc.origin}${loc.pathname}#/guest/t/${token}`;

/**
 * What a guest's tournament link opens. Member ids are swapped for labels ("member-0001"), named in `names`.
 * rounds: for each match still being played from a round, that round's scores for the tournament's golfers only.
 * cards: the guest's own matches that have a round, and their place in it.
 */
export interface TourGuestView {
  guestId: string; until: string; tournament: Tournament; names: Record<string, string>;
  rounds: Record<string, LinkedRound | { id: string; sealed: true }>;
  cards: Array<{ matchId: string; session: string; roundId: string; pid: string }>;
}
export interface TourGuestPort { view(): Promise<TourGuestView>; round(roundId: string): GuestPort }

export function remoteTourGuest(rpc: Rpc, token: string): TourGuestPort {
  return {
    view: () => rpc.call<TourGuestView>('tour_guest_view', { p_token: token }),
    round: (roundId) => ({
      view: async () => fix(await rpc.call<GuestView>('tour_guest_round', { p_token: token, p_round: roundId })),
      score: async (holeId, patch, requestId, before) => fix(await rpc.call<GuestView>('tour_guest_set_score',
        { p_token: token, p_round: roundId, p_hole: holeId, p_patch: patch, p_request: requestId, ...(before ? { p_before: before } : {}) })),
    }),
  };
}

/** How each match scored from a round stands, worked out on the phone with the same rules the club's screens use. */
export function liveFromRounds(v: Pick<TourGuestView, 'tournament' | 'rounds'>): Record<string, FromRound | { state: 'problem'; headline: string }> {
  const out: Record<string, FromRound | { state: 'problem'; headline: string }> = {};
  const names: [string, string] = [v.tournament.teams[0].name, v.tournament.teams[1].name];
  for (const s of v.tournament.sessions) for (const m of s.matches) {
    if (m.result || !m.roundId) continue;
    const r = v.rounds[m.roundId];
    if (!r) continue;
    if (r.sealed) { out[m.id] = { state: 'sealed', headline: 'Scored in a sealed round: shown once it is revealed.' }; continue; }
    try { out[m.id] = matchFromRound(s, m, r as LinkedRound, names); } catch (e) { out[m.id] = { state: 'problem', headline: (e as Error).message }; }
  }
  return out;
}
