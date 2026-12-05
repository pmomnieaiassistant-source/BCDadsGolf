// Simulated opponents (spec §8.4; Phase 2 brief): the CONTRACT only. Nothing here generates a score, and nothing calls
// it. A simulated golfer would be a made-up opponent whose hole scores come from a stated model, never presented as a
// real round, never counted in anyone's handicap or statistics, and never mixed into a ghost pool.
// It is switched off three ways: the `simulatedOpponents` flag is not in FLAGS (so no screen offers it), the server's
// tee off (press.start_round) refuses any player kind but member, guest and ghost, and `simulate()` below refuses.
import type { HoleSpec } from '../golf/types';

export const SIMULATION_ON = false as const;

/** What a simulated opponent is asked to be. */
export interface SimulatedProfile {
  model: string; // versioned score model, e.g. 'press-sim-1' (see competition/fairness.ts)
  label: string; // shown everywhere the opponent appears, e.g. "Simulated 12.0" — never a member's name
  index: number; // the handicap index it plays to
  seed: string; // fixed at tee off, kept with the round, so its card can be reproduced
  reveal: 'per_hole'; // like a ghost: a hole's score shows once the live golfers have scored it
}

/** What a simulated opponent produces: one gross per hole, plus where it came from. */
export interface SimulatedCard {
  profile: SimulatedProfile;
  gross: Record<string, number>; // keyed by the live round's hole ids
  provenance: { kind: 'simulated'; model: string; seed: string; createdAt: string };
}

export class SimulationOff extends Error { constructor() { super('Simulated opponents are not switched on.'); } }

/** The single entry point a future implementation fills in. Refuses while the feature is off. */
export function simulate(_profile: SimulatedProfile, _holes: readonly HoleSpec[], _at: string): SimulatedCard {
  if (!SIMULATION_ON) throw new SimulationOff();
  throw new SimulationOff();
}
