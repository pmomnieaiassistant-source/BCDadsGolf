// Design lab data for the Phase 2 features (made-up golfers and places only). Each fixture is the exact shape the
// app's port returns, with every state a screen has to handle. The visual redesign builds screens from these; see
// docs/v2/VISUAL_HANDOFF.md. Nothing here talks to a server.
import type { Round } from '../domain/round/round';
import type { ScanResult } from '../domain/scan/scan';
import { FakeSocial, type FeedEvent, type Notice, type RoundSocial } from '../data/social';
import type { HoleGeometry, Provenance } from '../domain/courses/geometry';
import { describeDraw, policyFor, POLICY_LABEL, type GhostPolicy } from '../domain/ghost/ghost';
import type { ShotRecord } from '../domain/shots/shots';

const AT = '2026-06-06T15:00:00Z';
export const LAB_GOLFERS = [
  { id: 'lab-me', name: 'Alex Fairway' }, { id: 'kev', name: 'Kev Links' }, { id: 'sam', name: 'Sam Bunker' }, { id: 'pat', name: 'Pat Green' },
];

// ------------------------------------------------------------------ Feed and following

export const FEED_EVENTS: FeedEvent[] = [
  { id: 14, kind: 'round_started', at: '2026-06-06T15:02:00Z', roundId: 'lab-live', challengeId: null, actor: 'Kev Links', comments: 0, reactions: 0 },
  { id: 13, kind: 'challenge_decided', at: '2026-06-06T13:40:00Z', roundId: null, challengeId: 'lab-ch', actor: null, comments: 0, reactions: 0 },
  { id: 12, kind: 'round_finished', at: '2026-06-06T12:10:00Z', roundId: 'lab-done', challengeId: null, actor: 'Sam Bunker', comments: 0, reactions: 0 },
  { id: 11, kind: 'round_started', at: '2026-06-06T08:05:00Z', roundId: 'lab-done', challengeId: null, actor: 'Sam Bunker', comments: 0, reactions: 0 },
];
export const NOTICES: Notice[] = [
  { id: 31, kind: 'followed_started', roundId: 'lab-live', actor: 'Kev Links', course: 'Harbor Links', at: '2026-06-06T15:02:00Z', read: false },
  { id: 30, kind: 'comment', roundId: 'lab-done', actor: 'Pat Green', course: 'Pine Ridge', at: '2026-06-06T12:30:00Z', read: false },
  { id: 29, kind: 'followed_finished', roundId: 'lab-done', actor: 'Sam Bunker', course: 'Pine Ridge', at: '2026-06-06T12:10:00Z', read: true },
];
/** A fresh in-memory Feed with comments and reactions on the finished round. */
export function labSocial(): FakeSocial {
  const s = new FakeSocial(LAB_GOLFERS, ['lab-live', 'lab-done'], FEED_EVENTS.map((e) => ({ ...e })), NOTICES.map((n) => ({ ...n })));
  void s.comment('lab-done', 'Great birdie on 7!', 'lab-c1');
  s.seedReaction('lab-done', 'kev', 'clap');
  s.seedReaction('lab-done', 'pat', 'nice');
  return s;
}
/** States the round thread has to show: empty, a long comment, a removed one, someone else's. */
export const THREAD_STATES: Record<string, RoundSocial> = {
  empty: { roundId: 'lab-live', comments: [], reactions: {} },
  busy: {
    roundId: 'lab-done',
    comments: [
      { id: 'a', author: 'Pat Green', mine: false, body: 'Great birdie on 7!', removed: false, at: '2026-06-06T12:30:00Z' },
      { id: 'b', author: 'Alex Fairway', mine: true, body: 'Thanks. The putt on 12 was less good. '.repeat(10).trim(), removed: false, at: '2026-06-06T12:35:00Z' },
      { id: 'c', author: 'Kev Links', mine: false, body: '', removed: true, at: '2026-06-06T12:40:00Z' },
    ],
    reactions: { clap: { n: 2, mine: true }, nice: { n: 1, mine: false } },
  },
};
/** What the server says when Feed is switched off, or a round is sealed, private or gone. */
export const SOCIAL_REFUSALS = ['This is switched off.', 'That round is not available.', 'Write something first.', 'That is a lot of comments for one day. Try again tomorrow.', 'Only the writer or a club admin can remove a comment.'];

// ------------------------------------------------------------------ AI

/**
 * What a card scan returns for a round (made up from the round itself): every hole read for each golfer who can be
 * scored, one read the AI was unsure of, one blank box, and a name on the card that is not in the round. The round
 * screen sorts it with planScan (src/domain/scan/scan.ts). Open any live round's Card tab in the lab to try it.
 */
export function labScan(r: Round): ScanResult {
  const golfers = r.participants.filter((p) => p.kind !== 'ghost' && p.canScore);
  const reads = golfers.flatMap((p, i) => r.holes.slice(0, -1).map((h, j) => ({ pid: p.id, holeId: h.id, hole: h.number, gross: h.par + ((i + j) % 3 === 0 ? 1 : 0), sure: !(i === 0 && j === 4) })));
  return { reads, unmatched: ['Robin G.'], unreadable: golfers.length, dropped: 0 };
}
/** A pretend reading of scores said out loud, for the lab only: "I" is the lab golfer; a first name followed by a
 *  number (digits or a word) or par/birdie/bogey within three words gives that golfer's score on the hole. */
export function labSaid(r: Round, hole: number | null, text: string, me: string): ScanResult {
  const W: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
  const P: Record<string, number> = { par: 0, birdie: -1, bogey: 1, double: 2, eagle: -2 };
  const h = r.holes.find((x) => x.number === hole);
  if (!h) return { reads: [], unmatched: [], unreadable: 0, dropped: 0 };
  const t: string[] = text.toLowerCase().match(/[a-z]+|\d+/g) ?? [];
  const reads: ScanResult['reads'] = [];
  for (const p of r.participants.filter((x) => x.kind !== 'ghost')) {
    const key = p.memberId === me ? 'i' : p.name.split(' ')[0]!.toLowerCase();
    const at = t.indexOf(key);
    if (at < 0) continue;
    for (const w of t.slice(at + 1, at + 5)) {
      const g = /^\d+$/.test(w) ? Number(w) : W[w] ?? (P[w] !== undefined ? h.par + P[w]! : null);
      if (g) { reads.push({ pid: p.id, holeId: h.id, hole: h.number, gross: g, sure: true }); break; }
    }
  }
  return { reads, unmatched: [], unreadable: 0, dropped: 0 };
}
/** States the scan button handles: switched off (no button), scans left, none left today. */
export const AI_SCAN_STATES = { off: null, ready: { scan: { on: true, left: 20 } }, usedUp: { scan: { on: true, left: 0 } } };
/** The plain errors the AI service can answer with (kept equal to server/ai/service.ts by a test). */
export const AI_ERRORS = [
  'That took too long. Try again in a moment.', 'Too many requests just now. Try again in a minute.', 'The AI service is busy. Try again in a moment.',
  'The AI service is not set up yet.', 'The AI service would not answer that.', 'The AI service could not take that request.', 'The AI service did not answer. Try again later.',
];
/** A notes answer: facts quote the golfer's words; one was dropped because it did not. Nothing is saved until the golfer says so. */
export const AI_NOTES_ANSWER = {
  facts: [
    { hole: 7, kind: 'putts', value: '1', certainty: 'stated', intended: true, quote: 'one putt for birdie on 7' },
    { hole: 12, kind: 'penalty', value: '1', certainty: 'inferred', intended: true, quote: 'found the water on 12' },
  ],
  questions: ['Was the water on 12 a one-stroke penalty, or did you play again from the tee?'],
  summary: 'Two holes mentioned: a one-putt birdie on 7 and water on 12.',
  dropped: 1,
};
export const AI_RECAP = { title: 'Sunday at Harbor Links', text: 'Alex finished on 84, twelve over par, with a birdie on 7.' };

// ------------------------------------------------------------------ Course intelligence

const C = { lat: 41.5, lng: -70.6 };
const PROV: Provenance = { source: 'scorecard', reference: 'club yardage book (made up)', task: null };
export const LAB_GEOMETRY: HoleGeometry[] = [
  {
    hole: 1, tees: { Blue: { lat: 41.4968, lng: -70.6 }, White: { lat: 41.4972, lng: -70.6 } },
    green: { front: { lat: 41.49989, lng: -70.6 }, center: C, back: { lat: 41.50011, lng: -70.6 }, outline: null },
    fairway: [{ lat: 41.4975, lng: -70.6003 }, { lat: 41.4995, lng: -70.6003 }, { lat: 41.4995, lng: -70.5997 }, { lat: 41.4975, lng: -70.5997 }],
    hazards: [{ kind: 'bunker', point: { lat: 41.4998, lng: -70.6002 }, outline: null, note: 'front left' }, { kind: 'water', point: null, outline: [{ lat: 41.4985, lng: -70.5995 }, { lat: 41.4990, lng: -70.5995 }, { lat: 41.4988, lng: -70.5990 }], note: '' }],
  },
];
export const LAB_GEOMETRY_VIEW = {
  courseId: 'lab-course',
  holes: [{ hole: 1, id: 'g1', version: 2, body: LAB_GEOMETRY[0]!, provenance: PROV }],
  waiting: [{ id: 'g2', hole: 1, version: 3, body: LAB_GEOMETRY[0]!, provenance: { source: 'ai', reference: 'satellite view', task: 'geometry' } as Provenance, proposedBy: 'Kev Links', at: AT }],
};

// ------------------------------------------------------------------ Shots (contract only: no screen collects them)

export const LAB_SHOTS: ShotRecord[] = [
  { roundId: 'lab-round', pid: 'me', holeId: 'h1', seq: 1, start: { lat: 41.4968, lng: -70.6 }, end: { lat: 41.4988, lng: -70.6 }, source: 'tapped', accuracyM: null, club: 'Driver', lie: 'tee', at: AT },
  { roundId: 'lab-round', pid: 'me', holeId: 'h1', seq: 2, start: { lat: 41.4988, lng: -70.6 }, end: null, source: 'tapped', accuracyM: null, club: null, lie: 'fairway', at: AT },
  { roundId: 'lab-round', pid: 'me', holeId: 'h1', seq: 3, start: null, end: null, source: null, accuracyM: null, club: null, lie: null, at: AT },
];

// ------------------------------------------------------------------ Ghost choices

export const GHOST_CHOICES = (['random_recent', 'random_best_recorded', 'random_best_scores', 'weighted_recent'] as GhostPolicy['kind'][])
  .map((kind) => ({ kind, label: POLICY_LABEL[kind], line: describeDraw(policyFor(kind, 5), 5), none: describeDraw(policyFor(kind, 5), 0) }));

export const PHASE2: Record<string, { label: string; data: () => unknown }> = {
  feed: { label: 'Feed events, notices and thread states', data: () => ({ FEED_EVENTS, NOTICES, THREAD_STATES, SOCIAL_REFUSALS }) },
  ai: { label: 'AI: scan states, errors, notes and recap answers', data: () => ({ AI_SCAN_STATES, AI_ERRORS, AI_NOTES_ANSWER, AI_RECAP }) },
  course: { label: 'Course geometry in use and a waiting AI proposal', data: () => LAB_GEOMETRY_VIEW },
  shots: { label: 'Shot records (contract only)', data: () => LAB_SHOTS },
  ghosts: { label: 'Ghost choices and their words', data: () => GHOST_CHOICES },
};
