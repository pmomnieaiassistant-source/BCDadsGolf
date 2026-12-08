// The format registry. Adding a format = adding a module here with its tests; screens read this list.
import { matchPlay, nassau, skins, snake, stableford, strokePlay, vegas, wolf } from './formats';
import { fourball, sixes } from './teamFormats';
import { nines, quota, lowHigh, lowTotal, teamNassau } from './classicFormats';
import { eligibility, type GameContext, type GameFormat } from './types';

export const FORMATS: ReadonlyArray<GameFormat<any>> = [matchPlay, strokePlay, skins, nassau, stableford, vegas, wolf, snake, fourball, sixes, nines, quota, lowHigh, lowTotal, teamNassau];

export const formatById = (id: string) => FORMATS.find((f) => f.id === id) ?? null;

/** Every format with the reasons it cannot be used here (empty = usable), in a stable alphabetical order. */
export function catalog(ctx: GameContext, off: readonly string[] = []) {
  return [...FORMATS].sort((a, b) => a.name.localeCompare(b.name))
    .map((f) => ({ format: f, reasons: off.includes(f.id) ? ['Not switched on yet.', ...eligibility(f, ctx)] : eligibility(f, ctx) }));
}

/** New games start switched off; the owner turns each on (the server keeps its own list and refuses the others). */
export const NEW_GAMES = ['fourball', 'sixes'] as const;

export const CLASSIC_GAMES = ['nines','quota','lowhigh','lowtotal','team_nassau'] as const;
