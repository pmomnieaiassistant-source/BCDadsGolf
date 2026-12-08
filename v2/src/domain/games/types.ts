// Game format contract (spec §9.1). Formats are pure, versioned modules in a registry; the UI is driven by `fields`.
import type { HoleSpec } from '../golf/types';

export interface GamePlayer { id: string; name: string; kind: 'member' | 'guest' | 'ghost'; courseHandicap: number | null }

export interface GameContext {
  holes: HoleSpec[]; // the game's scope, in playing order (actual hole ids; may start at 10, may be 3 holes)
  players: GamePlayer[];
  /** Game-level facts only: async/cross-course/ghost policy of the round, so formats can refuse what they cannot do. */
  mode: { asynchronous: boolean; crossCourse: boolean };
}

export interface GameInput<S> {
  ctx: GameContext;
  settings: S;
  gross: Readonly<Record<string, Readonly<Record<string, number | null | undefined>>>>; // player -> holeId -> gross
  putts?: Readonly<Record<string, Readonly<Record<string, number | null | undefined>>>>; // only for formats that need it
  events: readonly GameEvent[];
}

export type GameEvent =
  | { type: 'wolf'; holeId: string; wolf: string; choice: 'partner' | 'lone' | 'blind'; partner?: string; at: string; by: string }
  | { type: 'press'; holeId: string; segment: 'front' | 'back'; by: string; at: string }
  | { type: 'pickup'; holeId: string; player: string; at: string; by: string }
  | { type: 'snakeOrder'; holeId: string; holder: string; at: string; by: string };

export interface HoleLine { holeId: string; number: number; text: string; points?: Record<string, number> }

export interface GameResult {
  status: 'not_started' | 'in_progress' | 'complete';
  headline: string; // e.g. "Ann 2 up through 7", "Bob leads with 3 skins"
  points: Record<string, number>; // per player; formats say whether zero-sum
  lines: HoleLine[];
  /** A decision this game needs before the next hole can count (Wolf call), if any. */
  needs: null | { holeId: string; kind: 'wolf' | 'snakeOrder'; from: string; options: string[] };
  detail?: unknown;
}

export type FieldSpec =
  | { key: string; label: string; kind: 'percent'; min: number; max: number; help?: string }
  | { key: string; label: string; kind: 'boolean'; help?: string }
  | { key: string; label: string; kind: 'integer'; min: number; max: number; nullable?: boolean; help?: string }
  | { key: string; label: string; kind: 'choice'; options: Array<{ value: string; label: string }>; help?: string }
  | { key: string; label: string; kind: 'teams'; size: number; help?: string };

export interface Compatibility {
  minPlayers: number; maxPlayers: number;
  simultaneous: boolean; asynchronous: boolean; crossCourse: boolean; ghost: boolean;
  requiresLiveDecisions: boolean;
  /** Exact number of holes required, if any (standard Nassau needs 18). */
  holes?: number;
  needsPutts?: boolean;
  needsHandicap?: boolean;
}

export interface GameFormat<S = Record<string, unknown>> {
  id: string;
  rulesetVersion: string;
  name: string;
  summary: string; // one line for the picker
  compatibility: Compatibility;
  defaults: S;
  fields: FieldSpec[];
  validateSettings(raw: unknown, ctx: GameContext): S;
  compute(input: GameInput<S>): GameResult;
}

/** Plain reasons a format cannot be used here (empty = usable). Shown in the picker so nothing is silently hidden. */
export function eligibility(f: GameFormat<any>, ctx: GameContext): string[] {
  const r: string[] = [];
  const c = f.compatibility, n = ctx.players.length;
  if (n < c.minPlayers || n > c.maxPlayers) r.push(c.minPlayers === c.maxPlayers ? `Needs exactly ${c.minPlayers} players.` : `Needs ${c.minPlayers} to ${c.maxPlayers} players.`);
  if (c.holes && ctx.holes.length !== c.holes) r.push(`Needs all ${c.holes} holes; choose another game for part of a round.`);
  if (c.needsHandicap && ctx.players.some(p=>p.courseHandicap==null)) r.push('Every player needs a course handicap.');
  if (ctx.mode.asynchronous && !c.asynchronous) r.push('Not available when players play on different days.');
  if (ctx.mode.crossCourse && !c.crossCourse) r.push('Not available across different courses.');
  if (!c.ghost && ctx.players.some((p) => p.kind === 'ghost')) r.push(c.requiresLiveDecisions ? 'A ghost cannot make live decisions in this game.' : 'Not available with a ghost player.');
  return r;
}
