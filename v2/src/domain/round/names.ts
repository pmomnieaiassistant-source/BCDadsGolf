// The name each player in a round is shown under. A ghost is a past round of a real golfer, often the very golfer
// playing against it, so its stored name ("Paul") would read exactly like the live golfer's. On every round screen a
// ghost is shown as "Ghost Paul"; a simulated golfer as "Simulated golfer". If two ghosts would still share a name,
// the date each one was played is added, then a number. Live golfers keep their own names.
import type { Round } from './round';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function shortDate(iso: string | undefined): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? '');
  if (!m) return null;
  const month = MONTHS[Number(m[2]) - 1];
  return month ? `${month} ${Number(m[3])}` : null;
}

function indexText(i: number) { return i < 0 ? `+${Math.abs(i).toFixed(1)}` : i.toFixed(1); }

type NameRound = Pick<Round, 'participants'> & { ghosts?: Round['ghosts'] };

/** participant id -> the name to show for them in this round. */
export function shownNames(r: NameRound): Record<string, string> {
  const out: Record<string, string> = {};
  const extra: Record<string, string | null> = {}; // what tells two same-named ghosts apart
  for (const p of r.participants) {
    if (p.kind !== 'ghost') { out[p.id] = p.name; continue; }
    const g = r.ghosts?.[p.id];
    if (g?.sim || (!g && p.name === 'Simulated')) {
      out[p.id] = 'Simulated golfer';
      extra[p.id] = g?.sim ? indexText(g.sim.index) : null;
    } else {
      const owner = (g?.ownerName || p.name).trim() || 'golfer';
      out[p.id] = `Ghost ${owner}`;
      extra[p.id] = shortDate(g?.playDate);
    }
  }
  // Two ghosts with the same shown name (or a ghost named like a live golfer): add the date, then a number.
  const ghosts = r.participants.filter((p) => p.kind === 'ghost').map((p) => p.id);
  const clash = (id: string) => r.participants.filter((p) => out[p.id] === out[id]).length > 1;
  const clashing = ghosts.filter(clash);
  for (const id of clashing) if (extra[id]) out[id] = `${out[id]} (${extra[id]})`;
  const seen = new Map<string, number>();
  for (const id of ghosts) {
    if (!clash(id)) continue;
    const n = (seen.get(out[id]!) ?? 0) + 1;
    seen.set(out[id]!, n);
    if (n > 1) out[id] = `${out[id]} ${n}`;
  }
  return out;
}

/** The name to show for one player; '?' when the id is not in the round. */
export function shownName(r: NameRound, pid: string): string {
  return shownNames(r)[pid] ?? '?';
}
