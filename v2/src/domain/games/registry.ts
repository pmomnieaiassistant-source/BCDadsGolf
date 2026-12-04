// The format registry. Adding a format = adding a module here with its tests; screens read this list.
import { matchPlay, nassau, skins, snake, stableford, strokePlay, vegas, wolf } from './formats';
import { eligibility, type GameContext, type GameFormat } from './types';

export const FORMATS: ReadonlyArray<GameFormat<any>> = [matchPlay, strokePlay, skins, nassau, stableford, vegas, wolf, snake];

export const formatById = (id: string) => FORMATS.find((f) => f.id === id) ?? null;

/** Every format with the reasons it cannot be used here (empty = usable), in a stable alphabetical order. */
export function catalog(ctx: GameContext) {
  return [...FORMATS].sort((a, b) => a.name.localeCompare(b.name)).map((f) => ({ format: f, reasons: eligibility(f, ctx) }));
}
