// The first game formats. Each is a pure function of (settings, scope, players, gross, events). Points only; a stake turns points into money in src/domain/ledger.
import { absoluteStrokes, allocateStrokes, playingHandicap, relativeStrokes } from '../golf/handicap';
import { progress, statusLabel, type Comparison } from '../golf/match';
import type { HoleSpec } from '../golf/types';
import type { GameEvent, GameFormat, GameInput, GamePlayer, GameResult, HoleLine } from './types';

// ------------------------------------------------------------------ shared helpers

export const pct = (v: unknown, d = 100) => { const n = v == null ? d : Number(v); if (!Number.isFinite(n) || n < 0 || n > 100) throw new Error('Handicap allowance must be 0 to 100%.'); return Math.round(n); };
export const bool = (v: unknown, d: boolean) => (v == null ? d : v === true || v === false ? v : (() => { throw new Error('Expected yes or no.'); })());
export const intIn = (v: unknown, d: number | null, min: number, max: number, nullable = false): number | null => {
  if (v == null || v === '') { if (d === null && !nullable) throw new Error('Missing value.'); return d; }
  const n = Number(v); if (!Number.isInteger(n) || n < min || n > max) throw new Error(`Must be a whole number from ${min} to ${max}.`); return n;
};
export const obj = (raw: unknown): Record<string, unknown> => (raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {});

export const nameOf = (players: GamePlayer[], id: string) => players.find((p) => p.id === id)?.name ?? '?';
export const grossOf = (inp: GameInput<any>, pid: string, hid: string) => inp.gross[pid]?.[hid] ?? null;
export const pickedUp = (inp: GameInput<any>, pid: string, hid: string) => inp.events.some((e) => e.type === 'pickup' && e.player === pid && e.holeId === hid);
const allScored = (inp: GameInput<any>, hid: string) => inp.ctx.players.every((p) => grossOf(inp, p.id, hid) != null);

/** Per-hole strokes for a game. Relative (from the lowest) for head-to-head formats; absolute for stableford/stroke net. */
export function strokesFor(players: GamePlayer[], holes: HoleSpec[], allowancePct: number, net: boolean, relative: boolean) {
  const subjects = players.map((p) => ({ id: p.id, playingHandicap: net ? playingHandicap(p.courseHandicap, allowancePct) : 0 }));
  return relative ? relativeStrokes(subjects, holes) : absoluteStrokes(subjects, holes);
}

export const zeroPoints = (players: GamePlayer[]) => Object.fromEntries(players.map((p) => [p.id, 0])) as Record<string, number>;

// ------------------------------------------------------------------ match play

export interface MatchSettings { allowancePct: number; net: boolean }
export const matchPlay: GameFormat<MatchSettings> = {
  id: 'match', rulesetVersion: 'match-1', name: 'Match play',
  summary: 'Two players, hole by hole. Lower net score wins the hole.',
  compatibility: { minPlayers: 2, maxPlayers: 2, simultaneous: true, asynchronous: true, crossCourse: false, ghost: true, requiresLiveDecisions: false },
  defaults: { allowancePct: 100, net: true },
  fields: [{ key: 'net', label: 'Use handicaps', kind: 'boolean' }, { key: 'allowancePct', label: 'Handicap allowance', kind: 'percent', min: 0, max: 100 }],
  validateSettings(raw) { const r = obj(raw); return { allowancePct: pct(r.allowancePct), net: bool(r.net, true) }; },
  compute(inp) {
    const { ctx, settings } = inp; const [a, b] = ctx.players as [GamePlayer, GamePlayer];
    const st = strokesFor(ctx.players, ctx.holes, settings.allowancePct, settings.net, true);
    const comps: Comparison[] = ctx.holes.map((h) => {
      const ga = grossOf(inp, a.id, h.id), gb = grossOf(inp, b.id, h.id);
      return { key: h.id, a: ga == null ? null : ga - st.perHole[a.id]![h.id]!, b: gb == null ? null : gb - st.perHole[b.id]![h.id]! };
    });
    const m = progress(comps);
    const lines: HoleLine[] = m.steps.map((s) => {
      const h = ctx.holes.find((x) => x.id === s.key)!;
      return { holeId: h.id, number: h.number, text: s.winner === 'halve' ? 'Halved' : `${nameOf(ctx.players, s.winner === 'A' ? a.id : b.id)} wins` };
    });
    const points = zeroPoints(ctx.players);
    const leader = m.lead > 0 ? a : m.lead < 0 ? b : null;
    if (m.decided) {
      if (leader) points[leader.id] = 1;
      return { status: 'complete', headline: leader ? `${leader.name} wins ${m.decided.label}` : 'Match halved', points, lines, needs: null, detail: { strokes: st.total, state: m } };
    }
    const head = m.played === 0 ? 'Not started' : leader ? `${leader.name} ${statusLabel(m.lead)} through ${m.played}` : `All square through ${m.played}`;
    return { status: m.played ? 'in_progress' : 'not_started', headline: head, points, lines, needs: null, detail: { strokes: st.total, state: m } };
  },
};

// ------------------------------------------------------------------ stroke play

export interface StrokeSettings { allowancePct: number; net: boolean }
export const strokePlay: GameFormat<StrokeSettings> = {
  id: 'stroke', rulesetVersion: 'stroke-1', name: 'Stroke play',
  summary: 'Lowest total over the holes wins. Gross or net.',
  compatibility: { minPlayers: 2, maxPlayers: 8, simultaneous: true, asynchronous: true, crossCourse: false, ghost: true, requiresLiveDecisions: false },
  defaults: { allowancePct: 100, net: true },
  fields: [{ key: 'net', label: 'Use handicaps', kind: 'boolean' }, { key: 'allowancePct', label: 'Handicap allowance', kind: 'percent', min: 0, max: 100 }],
  validateSettings(raw) { const r = obj(raw); return { allowancePct: pct(r.allowancePct), net: bool(r.net, true) }; },
  compute(inp) {
    const { ctx, settings } = inp;
    const st = strokesFor(ctx.players, ctx.holes, settings.allowancePct, settings.net, false);
    const cardScores: Record<string, Record<string, number>> = {};
    const totals = ctx.players.map((p) => {
      cardScores[p.id] = {};
      let total = 0, thru = 0;
      for (const h of ctx.holes) { const g = grossOf(inp, p.id, h.id); if (g == null) continue; const net = g - st.perHole[p.id]![h.id]!; cardScores[p.id]![h.id] = net; total += net; thru++; }
      return { p, total, thru };
    });
    const complete = totals.every((t) => t.thru === ctx.holes.length);
    const points = zeroPoints(ctx.players);
    const started = totals.some((t) => t.thru > 0);
    if (!complete) {
      return { status: started ? 'in_progress' : 'not_started', headline: started ? 'Totals count when every card is complete' : 'Not started', points, lines: [], needs: null, detail: { cardScores, totals: totals.map((t) => ({ id: t.p.id, total: t.total, thru: t.thru })) } };
    }
    const best = Math.min(...totals.map((t) => t.total));
    const winners = totals.filter((t) => t.total === best);
    winners.forEach((w) => { points[w.p.id] = 1; });
    const headline = winners.length === 1 ? `${winners[0]!.p.name} wins with ${best}` : `Tied at ${best}: ${winners.map((w) => w.p.name).join(', ')}`;
    return { status: 'complete', headline, points, lines: [], needs: null, detail: { cardScores, totals: totals.map((t) => ({ id: t.p.id, total: t.total, thru: t.thru })) } };
  },
};

// ------------------------------------------------------------------ skins

export interface SkinsSettings { allowancePct: number; net: boolean; carryover: boolean }
export const skins: GameFormat<SkinsSettings> = {
  id: 'skins', rulesetVersion: 'skins-1', name: 'Skins',
  summary: 'A unique low score wins the hole’s skin. Ties can carry over.',
  compatibility: { minPlayers: 2, maxPlayers: 8, simultaneous: true, asynchronous: true, crossCourse: false, ghost: true, requiresLiveDecisions: false },
  defaults: { allowancePct: 100, net: true, carryover: true },
  fields: [{ key: 'net', label: 'Use handicaps', kind: 'boolean' }, { key: 'allowancePct', label: 'Handicap allowance', kind: 'percent', min: 0, max: 100 }, { key: 'carryover', label: 'Ties carry over', kind: 'boolean' }],
  validateSettings(raw) { const r = obj(raw); return { allowancePct: pct(r.allowancePct), net: bool(r.net, true), carryover: bool(r.carryover, true) }; },
  compute(inp) {
    const { ctx, settings } = inp;
    const st = strokesFor(ctx.players, ctx.holes, settings.allowancePct, settings.net, true);
    const points = zeroPoints(ctx.players), lines: HoleLine[] = [];
    let pot = 1, through = 0;
    for (const h of ctx.holes) {
      if (!allScored(inp, h.id)) break; // played in order; a missing score means pending, not lost
      through++;
      const nets = ctx.players.map((p) => ({ id: p.id, net: grossOf(inp, p.id, h.id)! - st.perHole[p.id]![h.id]! }));
      const best = Math.min(...nets.map((x) => x.net)), low = nets.filter((x) => x.net === best);
      if (low.length === 1) { points[low[0]!.id]! += pot; lines.push({ holeId: h.id, number: h.number, points: { [low[0]!.id]: pot }, text: `${nameOf(ctx.players, low[0]!.id)} wins ${pot} skin${pot > 1 ? 's' : ''}` }); pot = 1; }
      else { lines.push({ holeId: h.id, number: h.number, text: settings.carryover ? `Tied: ${pot} carr${pot > 1 ? 'y' : 'ies'} over` : 'Tied: no skin' }); pot = settings.carryover ? pot + 1 : 1; }
    }
    const complete = through === ctx.holes.length;
    const leader = Object.entries(points).sort((x, y) => y[1] - x[1])[0];
    const unclaimed = complete && pot > 1 ? pot - 1 : 0;
    const headline = !through ? 'Not started' : leader && leader[1] > 0 ? `${nameOf(ctx.players, leader[0])} has ${leader[1]} skin${leader[1] > 1 ? 's' : ''}` : 'No skins won yet';
    return { status: complete ? 'complete' : through ? 'in_progress' : 'not_started', headline: complete && unclaimed ? `${headline}; ${unclaimed} unclaimed` : headline, points, lines, needs: null, detail: { through, unclaimed, carrying: complete ? 0 : pot - 1 } };
  },
};

// ------------------------------------------------------------------ Nassau with optional automatic presses

export interface NassauSettings { allowancePct: number; net: boolean; autoPressAt: number | null; maxPresses: number }
interface Bet { label: string; holes: HoleSpec[]; startNumber: number; segment: 'front' | 'back' | 'overall' }
export const nassau: GameFormat<NassauSettings> = {
  id: 'nassau', rulesetVersion: 'nassau-1', name: 'Nassau',
  summary: 'Three matches in one: front nine, back nine and the full 18. Optional presses.',
  compatibility: { minPlayers: 2, maxPlayers: 2, simultaneous: true, asynchronous: false, crossCourse: false, ghost: true, requiresLiveDecisions: false, holes: 18 },
  defaults: { allowancePct: 100, net: true, autoPressAt: null, maxPresses: 2 },
  fields: [
    { key: 'net', label: 'Use handicaps', kind: 'boolean' }, { key: 'allowancePct', label: 'Handicap allowance', kind: 'percent', min: 0, max: 100 },
    { key: 'autoPressAt', label: 'Automatic press when down by', kind: 'integer', min: 2, max: 4, nullable: true, help: 'Blank = no automatic presses. A press is a new match from the next hole to the end of that nine.' },
    { key: 'maxPresses', label: 'Most presses per nine', kind: 'integer', min: 0, max: 4 },
  ],
  validateSettings(raw) { const r = obj(raw); return { allowancePct: pct(r.allowancePct), net: bool(r.net, true), autoPressAt: intIn(r.autoPressAt, null, 2, 4, true), maxPresses: intIn(r.maxPresses, 2, 0, 4)! }; },
  compute(inp) {
    const { ctx, settings } = inp; const [a, b] = ctx.players as [GamePlayer, GamePlayer];
    // Strokes come from the whole 18 (not re-spread per nine), as in V1.
    const st = strokesFor(ctx.players, ctx.holes, settings.allowancePct, settings.net, true);
    const front = ctx.holes.slice(0, 9), back = ctx.holes.slice(9);
    const netCmp = (holes: HoleSpec[]): Comparison[] => holes.map((h) => {
      const ga = grossOf(inp, a.id, h.id), gb = grossOf(inp, b.id, h.id);
      return { key: h.id, a: ga == null ? null : ga - st.perHole[a.id]![h.id]!, b: gb == null ? null : gb - st.perHole[b.id]![h.id]! };
    });
    // A Nassau bet runs to the end of its holes (no closing early), so count wins over contiguous known holes.
    const runBet = (holes: HoleSpec[]) => {
      let lead = 0, played = 0; const leadAfter: number[] = [];
      for (const c of netCmp(holes)) { if (c.a == null || c.b == null) break; played++; lead += c.a < c.b ? 1 : c.a > c.b ? -1 : 0; leadAfter.push(lead); }
      return { lead, played, done: played === holes.length, leadAfter };
    };
    const bets: Bet[] = [
      { label: 'Front nine', holes: front, startNumber: front[0]!.number, segment: 'front' },
      { label: 'Back nine', holes: back, startNumber: back[0]!.number, segment: 'back' },
      { label: 'Overall', holes: ctx.holes, startNumber: ctx.holes[0]!.number, segment: 'overall' },
    ];
    // Presses: per nine, the latest bet in that nine (the nine itself, then each press) triggers a new press from the next
    // hole when someone is `autoPressAt` down after a finished hole. Manual press events also start one. Never recursive
    // beyond maxPresses; each trigger hole is used once, so recomputation is idempotent.
    const presses: Bet[] = [];
    for (const seg of ['front', 'back'] as const) {
      const segHoles = seg === 'front' ? front : back;
      let current = segHoles, count = 0;
      const manualStarts = new Set(inp.events.filter((e) => e.type === 'press' && e.segment === seg).map((e) => e.holeId));
      while (count < settings.maxPresses) {
        const r = runBet(current);
        let startIdx = -1;
        for (let i = 0; i < r.leadAfter.length; i++) {
          const nextHole = current[i + 1];
          if (!nextHole) break;
          const auto = settings.autoPressAt != null && Math.abs(r.leadAfter[i]!) >= settings.autoPressAt;
          if (auto || manualStarts.has(nextHole.id)) { startIdx = i + 1; break; }
        }
        if (startIdx < 0) break;
        const holes = current.slice(startIdx);
        count++;
        presses.push({ label: `${seg === 'front' ? 'Front' : 'Back'} press ${count} (from ${holes[0]!.number})`, holes, startNumber: holes[0]!.number, segment: seg });
        current = holes;
      }
    }
    const points = zeroPoints(ctx.players);
    const all = [...bets, ...presses];
    const results = all.map((bet) => {
      const r = runBet(bet.holes);
      if (r.done && r.lead !== 0) points[r.lead > 0 ? a.id : b.id]! += 1;
      const who = r.lead > 0 ? a.name : r.lead < 0 ? b.name : null;
      const text = !r.played ? 'Not started' : r.done ? (who ? `${who} wins ${Math.abs(r.lead)} up` : 'Halved') : who ? `${who} ${Math.abs(r.lead)} up through ${r.played}` : `All square through ${r.played}`;
      return { label: bet.label, text, lead: r.lead, played: r.played, done: r.done, steps: r.leadAfter.map((lead,i)=>({key:bet.holes[i]!.id,lead})) };
    });
    const complete = results.every((r) => r.done);
    const started = results.some((r) => r.played > 0);
    const lines: HoleLine[] = results.map((r, i) => ({ holeId: all[i]!.holes[0]!.id, number: all[i]!.startNumber, text: `${r.label}: ${r.text}` }));
    const ov = results[2]!;
    return { status: complete ? 'complete' : started ? 'in_progress' : 'not_started', headline: `Overall: ${ov.text}`, points, lines, needs: null, detail: { bets: results, strokes: st.total } };
  },
};

// ------------------------------------------------------------------ Stableford

export interface StablefordSettings { allowancePct: number; net: boolean; table: number[] }
// table index = (par + 2) - netScore, clamped: [double bogey or worse, bogey, par, birdie, eagle, albatross]
const STANDARD_TABLE = [0, 1, 2, 3, 4, 5];
export const stableford: GameFormat<StablefordSettings> = {
  id: 'stableford', rulesetVersion: 'stableford-1', name: 'Stableford',
  summary: 'Points for each hole against par: bogey 1, par 2, birdie 3. Most points wins.',
  compatibility: { minPlayers: 1, maxPlayers: 8, simultaneous: true, asynchronous: true, crossCourse: true, ghost: true, requiresLiveDecisions: false },
  defaults: { allowancePct: 100, net: true, table: STANDARD_TABLE },
  fields: [{ key: 'net', label: 'Use handicaps', kind: 'boolean' }, { key: 'allowancePct', label: 'Handicap allowance', kind: 'percent', min: 0, max: 100 }],
  validateSettings(raw) {
    const r = obj(raw);
    const table = r.table == null ? STANDARD_TABLE : r.table;
    if (!Array.isArray(table) || table.length !== 6 || table.some((x) => !Number.isInteger(x) || x < -5 || x > 10)) throw new Error('The points table needs six whole numbers.');
    return { allowancePct: pct(r.allowancePct), net: bool(r.net, true), table: table as number[] };
  },
  compute(inp) {
    const { ctx, settings } = inp;
    const st = strokesFor(ctx.players, ctx.holes, settings.allowancePct, settings.net, false);
    const points = zeroPoints(ctx.players), thru: Record<string, number> = {};
    const lines: HoleLine[] = [];
    for (const h of ctx.holes) {
      const per: Record<string, number> = {};
      for (const p of ctx.players) {
        if (pickedUp(inp, p.id, h.id)) { per[p.id] = 0; thru[p.id] = (thru[p.id] ?? 0) + 1; continue; }
        const g = grossOf(inp, p.id, h.id); if (g == null) continue;
        const net = g - st.perHole[p.id]![h.id]!;
        const idx = Math.max(0, Math.min(5, h.par + 2 - net));
        per[p.id] = settings.table[idx]!;
        points[p.id]! += per[p.id]!; thru[p.id] = (thru[p.id] ?? 0) + 1;
      }
      if (Object.keys(per).length) lines.push({ holeId: h.id, number: h.number, text: ctx.players.filter((p) => p.id in per).map((p) => `${p.name} ${per[p.id]}`).join(', '), points: per });
    }
    const complete = ctx.players.every((p) => thru[p.id] === ctx.holes.length);
    const order = [...ctx.players].sort((x, y) => points[y.id]! - points[x.id]!);
    const top = order[0]!;
    const started = Object.keys(thru).length > 0;
    const tied = order.filter((p) => points[p.id] === points[top.id]);
    const headline = !started ? 'Not started' : complete ? (tied.length > 1 ? `Tied on ${points[top.id]} points` : `${top.name} wins with ${points[top.id]} points`) : `${top.name} leads with ${points[top.id]} points`;
    return { status: complete ? 'complete' : started ? 'in_progress' : 'not_started', headline, points, lines, needs: null, detail: { thru } };
  },
};

// ------------------------------------------------------------------ Vegas (2 v 2)

export interface VegasSettings { allowancePct: number; net: boolean; teams: [[string, string], [string, string]] | null; birdieFlip: boolean }
/** Team number: the lower score first ("4" and "5" -> 45). A score of 10+ is written in full: 4 and 10 -> 410. */
export const vegasNumber = (x: number, y: number) => Number(`${Math.min(x, y)}${Math.max(x, y)}`);
const flipNumber = (x: number, y: number) => Number(`${Math.max(x, y)}${Math.min(x, y)}`);
export const vegas: GameFormat<VegasSettings> = {
  id: 'vegas', rulesetVersion: 'vegas-1', name: 'Vegas',
  summary: 'Two teams of two. Each team’s scores make a number (4 and 5 = 45); the difference is points.',
  compatibility: { minPlayers: 4, maxPlayers: 4, simultaneous: true, asynchronous: false, crossCourse: false, ghost: true, requiresLiveDecisions: false },
  defaults: { allowancePct: 100, net: false, teams: null, birdieFlip: false },
  fields: [{ key: 'teams', label: 'Teams', kind: 'teams', size: 2 }, { key: 'net', label: 'Use handicaps', kind: 'boolean' }, { key: 'allowancePct', label: 'Handicap allowance', kind: 'percent', min: 0, max: 100 }, { key: 'birdieFlip', label: 'Birdie flips the other team’s number', kind: 'boolean', help: 'If one team makes a birdie and the other does not, the other team’s number is written high digit first.' }],
  validateSettings(raw, ctx) {
    const r = obj(raw);
    const ids = ctx.players.map((p) => p.id);
    const t = (r.teams ?? [[ids[0], ids[1]], [ids[2], ids[3]]]) as unknown;
    if (!Array.isArray(t) || t.length !== 2 || t.some((x) => !Array.isArray(x) || x.length !== 2)) throw new Error('Vegas needs two teams of two.');
    const flat = (t as string[][]).flat();
    if (new Set(flat).size !== 4 || flat.some((id) => !ids.includes(id))) throw new Error('Each player must be on exactly one team.');
    return { allowancePct: pct(r.allowancePct), net: bool(r.net, false), teams: t as [[string, string], [string, string]], birdieFlip: bool(r.birdieFlip, false) };
  },
  compute(inp) {
    const { ctx, settings } = inp;
    const teams = settings.teams!;
    const st = strokesFor(ctx.players, ctx.holes, settings.allowancePct, settings.net, true);
    const points = zeroPoints(ctx.players), lines: HoleLine[] = [];
    let thru = 0, teamPts = 0; // + = team 1 ahead
    const tname = (i: 0 | 1) => teams[i].map((id) => nameOf(ctx.players, id)).join(' & ');
    for (const h of ctx.holes) {
      if (!allScored(inp, h.id)) break;
      thru++;
      const nets = teams.map((t) => t.map((id) => grossOf(inp, id, h.id)! - st.perHole[id]![h.id]!)) as [[number, number], [number, number]];
      const birdie = nets.map((t) => t.some((n) => n < h.par));
      let n1 = vegasNumber(...nets[0]), n2 = vegasNumber(...nets[1]);
      if (settings.birdieFlip && birdie[0] && !birdie[1]) n2 = flipNumber(...nets[1]);
      if (settings.birdieFlip && birdie[1] && !birdie[0]) n1 = flipNumber(...nets[0]);
      const d = n2 - n1; teamPts += d;
      lines.push({ holeId: h.id, number: h.number, points: Object.fromEntries([...teams[0].map(id=>[id,d]),...teams[1].map(id=>[id,-d])]), text: `${n1} v ${n2}: ${d === 0 ? 'even' : `${tname(d > 0 ? 0 : 1)} +${Math.abs(d)}`}` });
    }
    teams[0].forEach((id) => { points[id] = teamPts; }); teams[1].forEach((id) => { points[id] = -teamPts; });
    const complete = thru === ctx.holes.length;
    const headline = !thru ? 'Not started' : teamPts === 0 ? `Even through ${thru}` : `${tname(teamPts > 0 ? 0 : 1)} +${Math.abs(teamPts)}${complete ? '' : ` through ${thru}`}`;
    return { status: complete ? 'complete' : thru ? 'in_progress' : 'not_started', headline, points, lines, needs: null, detail: { teamPoints: teamPts, thru, teams } };
  },
};

// ------------------------------------------------------------------ Wolf

/** Same assignment for the score engine and live name marker, including a recorded call. */
export function wolfForHole(playerIds: readonly string[], holeIds: readonly string[], events: readonly GameEvent[], holeId: string): string | null {
  const i = holeIds.indexOf(holeId);
  if (i < 0 || !playerIds.length) return null;
  const call = [...events].reverse().find(e => e.type === 'wolf' && e.holeId === holeId);
  return call?.type === 'wolf' && playerIds.includes(call.wolf) ? call.wolf : playerIds[i % playerIds.length]!;
}

export interface WolfSettings { allowancePct: number; net: boolean; teamWin: number; loneWin: number; loneLoss: number; blindWin: number; blindLoss: number; tie: number }
export const wolf: GameFormat<WolfSettings> = {
  id: 'wolf', rulesetVersion: 'wolf-1', name: 'Wolf',
  summary: 'Three or four players. The Wolf picks a partner or goes alone each hole.',
  compatibility: { minPlayers: 3, maxPlayers: 4, simultaneous: true, asynchronous: false, crossCourse: false, ghost: false, requiresLiveDecisions: true },
  defaults: { allowancePct: 100, net: true, teamWin: 1, loneWin: 2, loneLoss: 1, blindWin: 4, blindLoss: 2, tie: 0 },
  fields: [
    { key: 'net', label: 'Use handicaps', kind: 'boolean' }, { key: 'allowancePct', label: 'Handicap allowance', kind: 'percent', min: 0, max: 100 },
    { key: 'teamWin', label: 'Partners win (each)', kind: 'integer', min: 0, max: 10 }, { key: 'loneWin', label: 'Lone Wolf wins', kind: 'integer', min: 0, max: 20 },
    { key: 'loneLoss', label: 'Lone Wolf loses (to each)', kind: 'integer', min: 0, max: 20 }, { key: 'blindWin', label: 'Blind Wolf wins', kind: 'integer', min: 0, max: 20 },
    { key: 'blindLoss', label: 'Blind Wolf loses (to each)', kind: 'integer', min: 0, max: 20 }, { key: 'tie', label: 'Tied hole (each)', kind: 'integer', min: 0, max: 10 },
  ],
  validateSettings(raw) {
    const r = obj(raw), d = this.defaults;
    return { allowancePct: pct(r.allowancePct), net: bool(r.net, true), teamWin: intIn(r.teamWin, d.teamWin, 0, 10)!, loneWin: intIn(r.loneWin, d.loneWin, 0, 20)!, loneLoss: intIn(r.loneLoss, d.loneLoss, 0, 20)!, blindWin: intIn(r.blindWin, d.blindWin, 0, 20)!, blindLoss: intIn(r.blindLoss, d.blindLoss, 0, 20)!, tie: intIn(r.tie, d.tie, 0, 10)! };
  },
  compute(inp) {
    const { ctx, settings: c } = inp;
    const st = strokesFor(ctx.players, ctx.holes, c.allowancePct, c.net, true);
    const ids = ctx.players.map((p) => p.id);
    const points = zeroPoints(ctx.players), lines: HoleLine[] = [];
    let needs: GameResult['needs'] = null, done = 0;
    ctx.holes.forEach((h) => {
      const call = [...inp.events].reverse().find((e) => e.type === 'wolf' && e.holeId === h.id) as Extract<typeof inp.events[number], { type: 'wolf' }> | undefined;
      const wolfId = wolfForHole(ids, ctx.holes.map(h => h.id), inp.events, h.id)!;
      if (!call) { if (!needs) needs = { holeId: h.id, kind: 'wolf', from: wolfId, options: ['lone', 'blind', ...ids.filter((x) => x !== wolfId).map((x) => `partner:${x}`)] }; return; }
      if (!allScored(inp, h.id)) return;
      done++;
      const side = call.choice === 'partner' && call.partner ? [wolfId, call.partner] : [wolfId];
      const others = ids.filter((x) => !side.includes(x));
      const best = (g: string[]) => Math.min(...g.map((id) => grossOf(inp, id, h.id)! - st.perHole[id]![h.id]!));
      const sa = best(side), sb = best(others);
      const per: Record<string, number> = {};
      const add = (id: string, n: number) => { if (n) { points[id]! += n; per[id] = (per[id] ?? 0) + n; } };
      let text: string;
      if (sa === sb) { ids.forEach((id) => add(id, c.tie)); text = 'Tied hole'; }
      else if (call.choice === 'partner') { (sa < sb ? side : others).forEach((id) => add(id, c.teamWin)); text = sa < sb ? `${nameOf(ctx.players, wolfId)} & ${nameOf(ctx.players, call.partner!)} win` : 'The others win'; }
      else {
        const blind = call.choice === 'blind';
        if (sa < sb) { add(wolfId, blind ? c.blindWin : c.loneWin); text = `${blind ? 'Blind' : 'Lone'} Wolf ${nameOf(ctx.players, wolfId)} wins`; }
        else { others.forEach((id) => add(id, blind ? c.blindLoss : c.loneLoss)); text = `${blind ? 'Blind' : 'Lone'} Wolf ${nameOf(ctx.players, wolfId)} loses`; }
      }
      lines.push({ holeId: h.id, number: h.number, text, points: per });
    });
    const complete = done === ctx.holes.length;
    const order = [...ctx.players].sort((x, y) => points[y.id]! - points[x.id]!);
    const headline = !done ? (needs ? `${nameOf(ctx.players, (needs as { from: string }).from)} is the Wolf` : 'Not started') : `${order[0]!.name} leads with ${points[order[0]!.id]}`;
    return { status: complete ? 'complete' : done ? 'in_progress' : 'not_started', headline, points, lines, needs: complete ? null : needs, detail: {} };
  },
};

// ------------------------------------------------------------------ Snake (last three-putt)

export interface SnakeSettings { penalty: number }
export const snake: GameFormat<SnakeSettings> = {
  id: 'snake', rulesetVersion: 'snake-1', name: 'Snake',
  summary: 'Whoever three-putts last holds the snake and owes a point to each other player.',
  compatibility: { minPlayers: 2, maxPlayers: 6, simultaneous: true, asynchronous: false, crossCourse: false, ghost: false, requiresLiveDecisions: false, needsPutts: true },
  defaults: { penalty: 1 },
  fields: [{ key: 'penalty', label: 'Points owed to each player', kind: 'integer', min: 1, max: 10 }],
  validateSettings(raw) { const r = obj(raw); return { penalty: intIn(r.penalty, 1, 1, 10)! }; },
  compute(inp) {
    const { ctx, settings } = inp;
    const putts = inp.putts ?? {};
    let holder: string | null = null, thru = 0;
    const holders: Record<string,string|null> = {};
    let needs: GameResult['needs'] = null;
    const lines: HoleLine[] = [];
    for (const h of ctx.holes) {
      // Unknown putts for anyone keep the snake unresolved from here (never guessed from the score).
      const known = ctx.players.every((p) => putts[p.id]?.[h.id] != null);
      if (!known) break;
      thru++;
      const three = ctx.players.filter((p) => (putts[p.id]![h.id] as number) >= 3);
      if (three.length === 1) { holder = three[0]!.id; lines.push({ holeId: h.id, number: h.number, text: `${three[0]!.name} takes the snake` }); }
      else if (three.length > 1) {
        const most = Math.max(...three.map((p) => putts[p.id]![h.id] as number));
        const top = three.filter((p) => putts[p.id]![h.id] === most);
        if (top.length === 1) { holder = top[0]!.id; lines.push({ holeId: h.id, number: h.number, text: `${top[0]!.name} takes the snake (most putts)` }); }
        else {
          const order = [...inp.events].reverse().find((e) => e.type === 'snakeOrder' && e.holeId === h.id) as Extract<typeof inp.events[number], { type: 'snakeOrder' }> | undefined;
          if (order && top.some((p) => p.id === order.holder)) { holder = order.holder; lines.push({ holeId: h.id, number: h.number, text: `${nameOf(ctx.players, holder)} takes the snake (putted last)` }); }
          else { needs = { holeId: h.id, kind: 'snakeOrder', from: '', options: top.map((p) => p.id) }; thru--; break; }
        }
      }
      holders[h.id] = holder;
    }
    const complete = thru === ctx.holes.length;
    const points = zeroPoints(ctx.players);
    if (complete && holder) for (const p of ctx.players) if (p.id !== holder) { points[p.id]! += settings.penalty; points[holder]! -= settings.penalty; }
    const headline = holder ? `${nameOf(ctx.players, holder)} ${complete ? 'finished with' : 'holds'} the snake` : thru ? 'Nobody has three-putted' : 'Not started';
    return { status: complete ? 'complete' : thru ? 'in_progress' : 'not_started', headline, points, lines, needs, detail: { holder, thru, holders } };
  },
};

export { allocateStrokes };
