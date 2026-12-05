// Feed and following (brief Phase 2, item 4): the port the Feed screens will use. The real one calls the checked
// database functions in migration 20270101130000_social.sql, which refuse while the server switch `social` is off;
// FakeSocial keeps the same rules in memory for the design lab (made-up golfers only).
// Concealment is the server's job: a sealed round, a private round and someone else's challenge never come back.
import { RpcError, type Rpc } from './rpc';

export const REACTIONS = ['nice', 'wow', 'ouch', 'clap'] as const;
export type Reaction = (typeof REACTIONS)[number];
export const REACTION_LABEL: Record<Reaction, string> = { nice: 'Nice', wow: 'Wow', ouch: 'Ouch', clap: 'Well played' };
export const COMMENT_MAX = 500;

export interface Follows { following: Array<{ memberId: string; name: string; liveAlerts: boolean }>; followers: number }
export interface FeedEvent {
  id: number; kind: 'round_started' | 'round_finished' | 'challenge_decided'; at: string;
  roundId: string | null; challengeId: string | null; actor: string | null; comments: number; reactions: number;
}
export interface RoundComment { id: string; author: string; mine: boolean; body: string; removed: boolean; at: string }
export interface RoundSocial { roundId: string; comments: RoundComment[]; reactions: Partial<Record<Reaction, { n: number; mine: boolean }>> }
export interface Notice { id: number; kind: 'comment' | 'followed_started' | 'followed_finished'; roundId: string; actor: string | null; course: string; at: string; read: boolean }
export interface Notices { unread: number; items: Notice[] }

export interface SocialPort {
  follows(): Promise<Follows>;
  follow(memberId: string, on: boolean, liveAlerts?: boolean): Promise<Follows>;
  events(before?: number): Promise<FeedEvent[]>;
  round(roundId: string): Promise<RoundSocial>;
  /** `id` is made on the phone, so sending the same comment twice adds it once. */
  comment(roundId: string, body: string, id?: string): Promise<RoundSocial>;
  removeComment(commentId: string): Promise<RoundSocial>;
  react(roundId: string, kind: Reaction, on: boolean): Promise<RoundSocial>;
  notices(): Promise<Notices>;
  markRead(upTo: number): Promise<Notices>;
}

/** The same cleaning as press.clean_line: control characters and runs of space become one space, trimmed, cut. */
export function cleanComment(s: string): string {
  // eslint-disable-next-line no-control-regex
  return s.replace(/[\x00-\x1f\x7f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, COMMENT_MAX);
}

/** One plain line for a feed event. Names are member text: the screen shows them as text, never as markup. */
export function eventText(e: Pick<FeedEvent, 'kind' | 'actor'>): string {
  const who = e.actor ?? 'A golfer';
  return e.kind === 'round_started' ? `${who} teed off` : e.kind === 'round_finished' ? `${who} finished a round` : 'Your match was decided';
}

export function noticeText(n: Pick<Notice, 'kind' | 'actor' | 'course'>): string {
  const who = n.actor ?? 'Someone';
  return n.kind === 'comment' ? `${who} commented on your round at ${n.course}`
    : n.kind === 'followed_started' ? `${who} teed off at ${n.course}` : `${who} finished at ${n.course}`;
}

export function remoteSocial(rpc: Rpc): SocialPort {
  return {
    follows: () => rpc.call('my_follows'),
    follow: (memberId, on, liveAlerts = true) => rpc.call('follow', { p_member: memberId, p_on: on, p_live_alerts: liveAlerts }),
    events: (before) => rpc.call('club_events', { p_before: before ?? null, p_limit: 30 }),
    round: (roundId) => rpc.call('round_social', { p_round: roundId }),
    comment: (roundId, body, id = crypto.randomUUID()) => rpc.call('add_comment', { p_id: id, p_round: roundId, p_body: body }),
    removeComment: (id) => rpc.call('remove_comment', { p_id: id }),
    react: (roundId, kind, on) => rpc.call('react', { p_round: roundId, p_kind: kind, p_on: on }),
    notices: () => rpc.call('my_notifications', { p_limit: 30 }),
    markRead: (upTo) => rpc.call('mark_notifications_read', { p_upto: upTo }),
  };
}

const refuse = (m: string) => new RpcError('invalid', m, false);

/** In-memory stand-in for the design lab. `me` is the viewer; rounds listed in `rounds` are the ones they may see. */
export class FakeSocial implements SocialPort {
  private following = new Map<string, { name: string; liveAlerts: boolean }>();
  private comments: Array<RoundComment & { roundId: string }> = [];
  private reactions = new Map<string, Set<Reaction>>(); // `${roundId}|${who}` -> kinds
  private seq = 100;
  constructor(
    private members: Array<{ id: string; name: string }>,
    private visible: string[],
    private evs: FeedEvent[] = [],
    private ns: Notice[] = [],
    private me = 'lab-me',
  ) {}
  async follows(): Promise<Follows> {
    return { following: [...this.following].map(([memberId, f]) => ({ memberId, ...f })).sort((a, b) => a.name.localeCompare(b.name)), followers: 2 };
  }
  async follow(id: string, on: boolean, liveAlerts = true) {
    if (id === this.me) throw refuse('You cannot follow yourself.');
    const m = this.members.find((x) => x.id === id);
    if (!m) throw refuse('That golfer is not in the club.');
    if (on) this.following.set(id, { name: m.name, liveAlerts }); else this.following.delete(id);
    return this.follows();
  }
  async events(before?: number) { return this.evs.filter((e) => before == null || e.id < before).map((e) => ({ ...e, ...this.counts(e.roundId) })); }
  private counts(roundId: string | null) {
    if (!roundId) return { comments: 0, reactions: 0 };
    let reactions = 0;
    for (const [k, v] of this.reactions) if (k.startsWith(`${roundId}|`)) reactions += v.size;
    return { comments: this.comments.filter((c) => c.roundId === roundId && !c.removed).length, reactions };
  }
  private open(roundId: string) { if (!this.visible.includes(roundId)) throw refuse('That round is not available.'); }
  async round(roundId: string): Promise<RoundSocial> {
    this.open(roundId);
    const reactions: RoundSocial['reactions'] = {};
    for (const [k, v] of this.reactions) {
      const [r, who] = k.split('|');
      if (r !== roundId) continue;
      for (const kind of v) { const x = reactions[kind] ?? { n: 0, mine: false }; reactions[kind] = { n: x.n + 1, mine: x.mine || who === this.me }; }
    }
    return { roundId, comments: this.comments.filter((c) => c.roundId === roundId).map(({ roundId: _, ...c }) => c), reactions };
  }
  async comment(roundId: string, body: string, id: string = crypto.randomUUID()) {
    this.open(roundId);
    if (this.comments.some((c) => c.id === id)) return this.round(roundId);
    const text = cleanComment(body);
    if (!text) throw refuse('Write something first.');
    this.comments.push({ id, roundId, author: 'You', mine: true, body: text, removed: false, at: new Date().toISOString() });
    return this.round(roundId);
  }
  async removeComment(id: string) {
    const c = this.comments.find((x) => x.id === id);
    if (!c) throw refuse('That comment is not available.');
    if (!c.mine) throw new RpcError('forbidden', 'Only the writer or a club admin can remove a comment.', false);
    Object.assign(c, { body: '', removed: true });
    return this.round(c.roundId);
  }
  async react(roundId: string, kind: Reaction, on: boolean) {
    this.open(roundId);
    if (!REACTIONS.includes(kind)) throw refuse('Unknown reaction.');
    const k = `${roundId}|${this.me}`, set = this.reactions.get(k) ?? new Set<Reaction>();
    if (on) set.add(kind); else set.delete(kind);
    this.reactions.set(k, set);
    return this.round(roundId);
  }
  /** Someone else's reaction, for setting up a fixture. */
  seedReaction(roundId: string, who: string, kind: Reaction) { const k = `${roundId}|${who}`; this.reactions.set(k, (this.reactions.get(k) ?? new Set<Reaction>()).add(kind)); }
  async notices(): Promise<Notices> { return { unread: this.ns.filter((n) => !n.read).length, items: this.ns.map((n) => ({ ...n })) }; }
  async markRead(upTo: number) { for (const n of this.ns) if (n.id <= upTo) n.read = true; return this.notices(); }
  nextId() { return ++this.seq; }
}
