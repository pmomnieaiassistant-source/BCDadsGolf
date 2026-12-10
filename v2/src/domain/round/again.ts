// "Play again": a new round's setup from a past round, with the same course, tees, holes, golfers and games.
// Ghosts are left out (each was a particular past round). A game comes along only when every golfer in it does and
// every hole it covered is still on the card; its settings are copied with the new golfer and hole ids.
import type { Course } from '../../data/backend';
import { selectScope, type Scope } from '../golf/layout';
import type { Round } from './round';

export interface AgainPlayer { id: string; kind: 'member' | 'guest'; name: string; memberId: string | null; index: number | null }
export interface AgainGame { id: string; formatId: string; settings: Record<string, unknown>; playerIds: string[]; holeIds: string[] }
export interface AgainDraft {
  courseId: string | null; teeId: string | null; scope: Scope; parChoices: Record<string, number>;
  players: AgainPlayer[]; games: AgainGame[];
}

/** The course and tees the past round was played on, when they are still in the library. */
export function againTee(src: Round, courses: readonly Course[]): { course: Course; teeId: string } | null {
  for (const c of courses) {
    for (const t of c.tees) if ((t.layoutId ?? `${c.id}:${t.tee.teeId}`) === src.layout.layoutId) return { course: c, teeId: t.tee.teeId };
  }
  // The tee may have a newer version since: the same course and tee name.
  const c = courses.find((x) => x.name === src.layout.courseName);
  const t = c?.tees.find((x) => x.tee.name === src.layout.tee?.name) ?? (c && !src.layout.tee ? c.tees[0] : undefined);
  return c && t ? { course: c, teeId: t.tee.teeId } : null;
}

/** Swap every id in a settings value for its new one (teams, partners and the like). */
function remap(v: unknown, ids: ReadonlyMap<string, string>): unknown {
  if (typeof v === 'string') return ids.get(v) ?? v;
  if (Array.isArray(v)) return v.map((x) => remap(x, ids));
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, remap(x, ids)]));
  return v;
}

export function againDraft(src: Round, courses: readonly Course[], me: { id: string; name: string; index: number | null }, newId: () => string): AgainDraft {
  const found = againTee(src, courses);
  const tee = found?.course.tees.find((t) => t.tee.teeId === found.teeId);
  const scope: Scope = tee && tee.holes.length === 18 ? src.scope : 'all';
  const holes = tee ? selectScope(tee.holes, scope) : [];

  // You first, with your index as it is now; then the others in the order they played.
  const ids = new Map<string, string>();
  const players: AgainPlayer[] = [{ id: newId(), kind: 'member', name: me.name, memberId: me.id, index: me.index }];
  for (const p of src.participants) {
    if (p.kind === 'member' && p.memberId === me.id) { ids.set(p.id, players[0]!.id); continue; }
    if (p.kind === 'ghost' || players.length >= 8) continue;
    const id = newId();
    ids.set(p.id, id);
    // A member's index is filled in from the club list as it is now; a guest keeps the index they gave.
    players.push(p.kind === 'member'
      ? { id, kind: 'member', name: p.name, memberId: p.memberId, index: null }
      : { id, kind: 'guest', name: p.name, memberId: null, index: p.index });
  }

  // Holes match by number on the card being played now.
  const holeIds = new Map<string, string>();
  for (const h of src.holes) {
    const now = holes.find((x) => x.number === h.number);
    if (now) holeIds.set(h.id, now.id);
  }
  const games: AgainGame[] = [];
  if (tee) {
    for (const g of src.games) {
      if (!g.playerIds.every((pid) => ids.has(pid)) || !g.holeIds.every((hid) => holeIds.has(hid))) continue;
      const all = new Map([...ids, ...holeIds]);
      games.push({
        id: newId(), formatId: g.formatId,
        settings: (remap(g.settings ?? {}, all) ?? {}) as Record<string, unknown>,
        playerIds: g.playerIds.map((pid) => ids.get(pid)!),
        holeIds: g.holeIds.map((hid) => holeIds.get(hid)!),
      });
    }
  }

  // Two-way pars carry over only on the very same card.
  const same = !!tee && (tee.layoutId ?? `${found!.course.id}:${found!.teeId}`) === src.layout.layoutId;
  const parChoices = same ? Object.fromEntries(Object.entries(src.parChoices ?? {}).filter(([hid]) => holes.some((h) => h.id === hid))) : {};
  return { courseId: found?.course.id ?? null, teeId: found?.teeId ?? null, scope, parChoices, players, games };
}
