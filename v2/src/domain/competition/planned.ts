// Scheduled rounds: what a golfer has lined up to play, from tournaments (a match with no result yet) and challenges
// agreed to be played together (no round named yet). Each becomes a plan for round setup: the golfers, the holes, the
// course when the terms fix it, and the game that scores the match. Pure: the screens load the data and call these.
import type { Challenge, Terms } from './challenge';
import { allowanceOf, FORMATS, FROM_ROUND, golferName, isGuestId, type Session, type TMatch, type Tournament } from './tournament';

export interface PlanGolfer { ref: string; kind: 'member' | 'guest'; name: string }
export type PlanSource = { kind: 'tour'; tournamentId: string; matchId: string } | { kind: 'challenge'; challengeId: string };
export interface PlayPlan {
  key: string; // 'tour/<tournament>/<match>' or 'challenge/<id>': the address of its setup page
  source: PlanSource;
  title: string; // the event: "Sample Cup · Saturday singles", or "Challenge"
  detail: string; // "You v Sam Pine · 18 holes · match play"
  date: string | null; // the session's day; a challenge's deadline day
  scope: 'all' | 'front' | 'back';
  layoutId: string | null; // the course and tees, when fixed
  golfers: PlanGolfer[]; // the planner first
  /** The game that scores the match in the round; sides by ref. null: kept on the tournament's card instead. */
  game: { formatId: 'match' | 'fourball'; allowancePct: number; sides: [string[], string[]] } | null;
}

const HOLES = { all: '18 holes', front: 'front nine', back: 'back nine' } as const;
const vs = (sides: [string[], string[]], me: string, nm: (id: string) => string) => {
  const mine = sides[0].includes(me) ? 0 : 1;
  const show = (ids: string[]) => ids.map((id) => (id === me ? 'You' : nm(id))).join(' & ');
  return `${show(sides[mine])} v ${show(sides[1 - mine]!)}`;
};

/** Matches in this tournament the golfer plays in that are still to play (no result, no round linked). */
export function tourPlans(t: Tournament, me: string, member: (id: string) => string): PlayPlan[] {
  const nm = (id: string) => golferName(t, id, member);
  const out: PlayPlan[] = [];
  for (const s of t.sessions) for (const m of s.matches) {
    if (m.result || m.roundId || !m.sides.flat().includes(me)) continue;
    out.push(tourPlan(t, s, m, me, nm));
  }
  return out;
}
function tourPlan(t: Tournament, s: Session, m: TMatch, me: string, nm: (id: string) => string): PlayPlan {
  const ord = [...m.sides.flat()].sort((a, b) => (a === me ? -1 : b === me ? 1 : 0));
  const fr = FROM_ROUND[s.format];
  const how = fr ? (fr.game === 'match' ? 'match play' : 'four-ball') : `${FORMATS[s.format].name.toLowerCase()}, on the match card`;
  return {
    key: `tour/${t.id}/${m.id}`, source: { kind: 'tour', tournamentId: t.id, matchId: m.id },
    title: `${t.name} · ${s.name}`, detail: `${vs(m.sides, me, nm)} · ${HOLES[s.holes]} · ${how}${m.card?.length ? `, ${m.card.length} played` : ''}`,
    date: s.date, scope: s.holes, layoutId: null,
    golfers: ord.map((id) => ({ ref: id, kind: isGuestId(id) ? 'guest' : 'member', name: nm(id) })),
    game: fr ? { formatId: fr.game, allowancePct: allowanceOf(s), sides: m.sides } : null,
  };
}

/** Challenges agreed to be played together where no round is named yet. */
export function challengePlans(cs: ReadonlyArray<Pick<Challenge, 'id' | 'proposer' | 'opponent' | 'status' | 'versions' | 'acceptedVersion'> & { declared: string[]; season?: Challenge['season'] | null }>, me: string, member: (id: string) => string): PlayPlan[] {
  const out: PlayPlan[] = [];
  for (const c of cs) {
    const t: Terms | undefined = c.versions.find((v) => v.version === c.acceptedVersion);
    if (c.status !== 'accepted' || !t || t.timing !== 'same_time' || c.declared.length || (me !== c.proposer && me !== c.opponent)) continue;
    const them = me === c.proposer ? c.opponent : c.proposer;
    out.push({
      key: `challenge/${c.id}`, source: { kind: 'challenge', challengeId: c.id },
      title: c.season ? `${c.season.name} · ${c.season.label}` : 'Challenge',
      detail: `You v ${member(them)} · ${HOLES[t.holes]} · match play${t.allowancePct !== 100 ? `, ${t.allowancePct}% handicaps` : ''}`,
      date: t.deadline.slice(0, 10), scope: t.holes, layoutId: t.course.kind === 'same' ? t.course.layoutId : null,
      golfers: [{ ref: me, kind: 'member', name: member(me) }, { ref: them, kind: 'member', name: member(them) }],
      game: { formatId: 'match', allowancePct: t.allowancePct, sides: [[c.proposer], [c.opponent]] },
    });
  }
  return out;
}

/** Soonest first; undated last. */
export const bySoonest = (a: PlayPlan, b: PlayPlan) => (a.date ?? '9999').localeCompare(b.date ?? '9999') || a.title.localeCompare(b.title);
