// Team games for four golfers who each play their own ball (spec §9). Pure and versioned like every format.
// Formats where a pair plays ONE ball (foursomes, scramble) are not here: they need a team score in the round itself,
// and an individual golfer's score is never made up from a team ball.
import { progress, statusLabel, type Comparison } from '../golf/match';
import type { HoleSpec } from '../golf/types';
import { bool, grossOf, nameOf, obj, pct, pickedUp, strokesFor, zeroPoints } from './formats';
import type { GameContext, GameFormat, GameInput, GamePlayer, HoleLine } from './types';

export type Pairs = [[string, string], [string, string]];

/** Two teams of two from the game's four golfers (the first two against the last two unless chosen). */
export function checkPairs(raw: unknown, ctx: GameContext, game: string): Pairs {
  const ids = ctx.players.map((p) => p.id);
  const t = (raw ?? [[ids[0], ids[1]], [ids[2], ids[3]]]) as unknown;
  if (!Array.isArray(t) || t.length !== 2 || t.some((x) => !Array.isArray(x) || x.length !== 2)) throw new Error(`${game} needs two teams of two.`);
  const flat = (t as string[][]).flat();
  if (new Set(flat).size !== 4 || flat.some((id) => !ids.includes(id))) throw new Error('Each player must be on exactly one team.');
  return t as Pairs;
}

const LOST = 1000; // a pair that both picked up: any score beats it

/**
 * A pair's better net score on a hole: null while a golfer still has to finish it. A golfer who picked up does not
 * count; if both picked up, the pair loses the hole.
 */
export function pairNet(inp: GameInput<any>, pair: readonly string[], h: HoleSpec, strokes: Record<string, Record<string, number>>): number | null {
  let best: number | null = null;
  for (const id of pair) {
    const g = grossOf(inp, id, h.id);
    if (g == null) { if (pickedUp(inp, id, h.id)) continue; return null; }
    const net = g - (strokes[id]?.[h.id] ?? 0);
    best = best == null ? net : Math.min(best, net);
  }
  return best ?? LOST;
}

const pairName = (players: GamePlayer[], pair: readonly string[]) => pair.map((id) => nameOf(players, id)).join(' & ');

/** One better-ball match over some holes: the shared engine for four-ball and each six-hole match of Sixes. */
function betterBall(inp: GameInput<any>, pairs: Pairs, holes: HoleSpec[], strokes: Record<string, Record<string, number>>) {
  const comps: Comparison[] = holes.map((h) => ({ key: h.id, a: pairNet(inp, pairs[0], h, strokes), b: pairNet(inp, pairs[1], h, strokes) }));
  return progress(comps);
}

// ------------------------------------------------------------------ four-ball

export interface FourballSettings { allowancePct: number; net: boolean; teams: Pairs | null }
export const fourball: GameFormat<FourballSettings> = {
  id: 'fourball', rulesetVersion: 'fourball-1', name: 'Four-ball (better ball)',
  summary: 'Two against two, match play. Everyone plays their own ball; the better net score of each pair wins the hole.',
  compatibility: { minPlayers: 4, maxPlayers: 4, simultaneous: true, asynchronous: false, crossCourse: false, ghost: true, requiresLiveDecisions: false },
  // 90% is the usual allowance for four-ball match play; strokes are given from the lowest of the four.
  defaults: { allowancePct: 90, net: true, teams: null },
  fields: [{ key: 'teams', label: 'Teams', kind: 'teams', size: 2 }, { key: 'net', label: 'Use handicaps', kind: 'boolean' }, { key: 'allowancePct', label: 'Handicap allowance', kind: 'percent', min: 0, max: 100, help: '90% is usual for four-ball.' }],
  validateSettings(raw, ctx) {
    const r = obj(raw);
    return { allowancePct: pct(r.allowancePct, 90), net: bool(r.net, true), teams: checkPairs(r.teams, ctx, 'Four-ball') };
  },
  compute(inp) {
    const { ctx, settings } = inp; const pairs = settings.teams!;
    const st = strokesFor(ctx.players, ctx.holes, settings.allowancePct, settings.net, true);
    const m = betterBall(inp, pairs, ctx.holes, st.perHole);
    const names = [pairName(ctx.players, pairs[0]), pairName(ctx.players, pairs[1])] as const;
    const lines: HoleLine[] = m.steps.map((s) => { const h = ctx.holes.find((x) => x.id === s.key)!; return { holeId: h.id, number: h.number, text: s.winner === 'halve' ? 'Halved' : `${names[s.winner === 'A' ? 0 : 1]} win` }; });
    const points = zeroPoints(ctx.players);
    const lead = m.lead > 0 ? 0 : m.lead < 0 ? 1 : null;
    if (m.decided) {
      if (lead !== null) pairs[lead].forEach((id) => { points[id] = 1; });
      return { status: 'complete', headline: lead === null ? 'Match halved' : `${names[lead]} win ${m.decided.label}`, points, lines, needs: null, detail: { strokes: st.total, state: m, teams: pairs } };
    }
    const head = m.played === 0 ? 'Not started' : lead === null ? `All square through ${m.played}` : `${names[lead]} ${statusLabel(m.lead)} through ${m.played}`;
    return { status: m.played ? 'in_progress' : 'not_started', headline: head, points, lines, needs: null, detail: { strokes: st.total, state: m, teams: pairs } };
  },
};

// ------------------------------------------------------------------ Sixes (rotating partners)

/** The three pairings of four golfers, in playing order: 1 and 2 v 3 and 4, then 1 and 3 v 2 and 4, then 1 and 4 v 2 and 3. */
export function rotations(ids: readonly string[]): Pairs[] {
  const [a, b, c, d] = ids as [string, string, string, string];
  return [[[a, b], [c, d]], [[a, c], [b, d]], [[a, d], [b, c]]];
}

export interface SixesSettings { allowancePct: number; net: boolean }
export const sixes: GameFormat<SixesSettings> = {
  id: 'sixes', rulesetVersion: 'sixes-1', name: 'Sixes (rotating partners)',
  summary: 'Four players, new partners every six holes. Each six is a better-ball match worth a point to each winner.',
  compatibility: { minPlayers: 4, maxPlayers: 4, simultaneous: true, asynchronous: false, crossCourse: false, ghost: true, requiresLiveDecisions: false, holes: 18 },
  defaults: { allowancePct: 90, net: true },
  fields: [{ key: 'net', label: 'Use handicaps', kind: 'boolean' }, { key: 'allowancePct', label: 'Handicap allowance', kind: 'percent', min: 0, max: 100 }],
  validateSettings(raw) { const r = obj(raw); return { allowancePct: pct(r.allowancePct, 90), net: bool(r.net, true) }; },
  compute(inp) {
    const { ctx, settings } = inp;
    const st = strokesFor(ctx.players, ctx.holes, settings.allowancePct, settings.net, true);
    const points = zeroPoints(ctx.players), lines: HoleLine[] = [];
    const parts: string[] = [];
    const matches: {teams:Pairs;state:ReturnType<typeof progress>}[] = [];
    let done = 0, started = 0;
    rotations(ctx.players.map((p) => p.id)).forEach((pairs, i) => {
      const holes = ctx.holes.slice(i * 6, i * 6 + 6);
      const m = betterBall(inp, pairs, holes, st.perHole);
      matches.push({teams:pairs,state:m});
      const names = [pairName(ctx.players, pairs[0]), pairName(ctx.players, pairs[1])] as const;
      for (const s of m.steps) { const h = holes.find((x) => x.id === s.key)!; lines.push({ holeId: h.id, number: h.number, text: s.winner === 'halve' ? 'Halved' : `${names[s.winner === 'A' ? 0 : 1]} win` }); }
      const lead = m.lead > 0 ? 0 : m.lead < 0 ? 1 : null;
      if (m.played) started++;
      if (m.decided) {
        done++;
        if (lead !== null) pairs[lead].forEach((id) => { points[id]! += 1; });
        parts.push(`Six ${i + 1}: ${lead === null ? 'halved' : `${names[lead]} ${m.decided.label}`}`);
      } else if (m.played) parts.push(`Six ${i + 1}: ${lead === null ? 'all square' : `${names[lead]} ${statusLabel(m.lead)}`} through ${m.played}`);
    });
    const status = done === 3 ? 'complete' : started ? 'in_progress' : 'not_started';
    return { status, headline: parts.length ? parts[parts.length - 1]! : 'Not started', points, lines, needs: null, detail: { parts, matches } };
  },
};
