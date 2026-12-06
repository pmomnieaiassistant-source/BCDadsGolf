// The glue between round setup and the competitions: what is scheduled for this golfer, and what happens once its
// round has started (the tournament match is scored from it; a together-challenge names it for both golfers).
import type { CompetePort } from '../data/compete';
import type { TournamentPort } from '../data/tournaments';
import type { Me } from '../data/backend';
import { bySoonest, challengePlans, tourPlans, type PlayPlan } from '../domain/competition/planned';

export interface Schedule {
  load(): Promise<PlayPlan[]>;
  /** After the round starts: pidOf maps each plan golfer's ref to their place in the round. */
  started(plan: PlayPlan, roundId: string, pidOf: Record<string, string>): Promise<void>;
}

export function makeSchedule(o: { me: string; members: () => Promise<Me[]>; compete?: CompetePort; tournaments?: TournamentPort }): Schedule {
  return {
    async load() {
      const members = await o.members();
      const name = (id: string) => members.find((m) => m.id === id)?.name ?? 'A member';
      const plans: PlayPlan[] = [];
      if (o.tournaments) {
        const list = (await o.tournaments.list()).filter((t) => t.left > 0);
        for (const v of await Promise.all(list.map((t) => o.tournaments!.view(t.id)))) plans.push(...tourPlans(v.tournament, o.me, name));
      }
      if (o.compete) plans.push(...challengePlans(await o.compete.list(), o.me, name));
      return plans.sort(bySoonest);
    },
    async started(plan, roundId, pidOf) {
      if (plan.source.kind === 'tour') {
        if (!plan.game) return; // kept on the match card, not from a round
        const guests = plan.golfers.filter((g) => g.kind === 'guest');
        await o.tournaments!.link(plan.source.tournamentId, plan.source.matchId, roundId, guests.length ? Object.fromEntries(guests.map((g) => [g.ref, pidOf[g.ref]!])) : undefined);
      } else {
        if (!o.compete?.playTogether) throw new Error('This challenge cannot be linked from here. Name the round on the challenge.');
        await o.compete.playTogether(plan.source.challengeId, roundId);
      }
    },
  };
}

/** Where a plan is played: the round setup page, or the tournament's match card for one ball per pair. */
export const planHref = (p: PlayPlan) => (p.game ? `#/play/new/${p.key}` : p.source.kind === 'tour' ? `#/compete/tournaments/${p.source.tournamentId}/card/${p.source.matchId}` : '#/compete');
