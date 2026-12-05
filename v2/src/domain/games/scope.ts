// Which holes a game covers (spec §9.3): a game can start before or during a round, on any run of holes in playing order.
import type { HoleSpec } from '../golf/types';

export interface ScopeOption { key: string; label: string; holeIds: string[] }

/**
 * The hole choices offered when adding a game. `next` is the position (0-based) of the first hole not yet finished, so
 * mid-round a game can cover the rest of the round or the next three holes. Every option is a contiguous run in
 * playing order; the round's own holes are never reordered.
 */
export function scopeOptions(holes: readonly HoleSpec[], next = 0): ScopeOption[] {
  const ids = holes.map((h) => h.id);
  const out: ScopeOption[] = [{ key: 'all', label: holes.length === 18 ? 'All 18' : `All ${holes.length}`, holeIds: ids }];
  if (holes.length === 18) {
    if (next < 9) out.push({ key: 'front', label: 'Front 9', holeIds: ids.slice(0, 9) });
    out.push({ key: 'back', label: 'Back 9', holeIds: ids.slice(9) });
  }
  const left = holes.length - next;
  if (next > 0 && left > 0 && !(holes.length === 18 && next === 9)) out.push({ key: 'rest', label: `The last ${left}`, holeIds: ids.slice(next) });
  if (left > 3) out.push({ key: 'next3', label: `Next 3 (${holes[next]!.number} to ${holes[next + 2]!.number})`, holeIds: ids.slice(next, next + 3) });
  return out;
}

/** The first hole (position) where any of these golfers has no score yet; the round's length when all are done. */
export function nextHoleIndex(holes: readonly HoleSpec[], gross: Readonly<Record<string, Readonly<Record<string, number | null>>>>, golfers: readonly string[]): number {
  const i = holes.findIndex((h) => golfers.some((p) => gross[p]?.[h.id] == null));
  return i < 0 ? holes.length : i;
}
