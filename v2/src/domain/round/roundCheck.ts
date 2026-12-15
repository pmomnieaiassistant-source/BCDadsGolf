// Check my round: read the golfer's own notes against their own card and flag what looks wrong, each with the
// evidence in plain words and the fix it would make. Pure: nothing is changed here; the screen applies a fix only when
// the golfer taps it, through the normal note save and the round's audited score command.
//
// Two kinds of finding:
//  1. A note filed under the wrong hole. Holes are played in order, so the notes, oldest first, should walk forward
//     through the holes. Each note's hole is chosen to fit, at the least cost:
//       moving a note from where it was filed                         1   (to an earlier hole 1.3: the app files
//                                                                          a note behind the golfer, not ahead)
//       going back to an earlier hole (a note about the shot in hand) 3   (a note with no tee, putt, GPS or hole-number
//                                                                          clue: 0.8, so a later afterthought filed on
//                                                                          an earlier hole is left where it is)
//       a tee shot noted after that hole was already finished         2
//       a note naming another hole ("teed off on six")                4
//       a note recorded with GPS far from its hole but on another one  2.5
//     The answer moves a note only when that is cheaper than leaving it, so every move has a reason, which is shown.
//  2. The card against the notes, once those moves are made: putts the notes state ("2 putts"), a score the notes state
//     ("tapped in for bogey", "that's a par"), a penalty the notes describe (water, a drop) with none recorded, zero
//     putts with no chip-in mentioned, and notes on a hole with no score.
// Counting every stroke from a story ("3 wood into the water, dropped, 8 iron, chip, 2 putts") needs the AI's closer
// look; nothing here guesses a score that the notes do not state.
import type { JournalNote } from '../journal/journal';
import type { HoleGeometry, LatLng } from '../courses/geometry';
import { distanceM } from '../courses/geometry';
import type { HoleScore } from '../golf/types';
import type { Round } from './round';

export type CheckFix =
  | { type: 'move'; noteId: string; toHoleId: string }
  | { type: 'score'; holeId: string; patch: Partial<Pick<HoleScore, 'gross' | 'putts' | 'penalties'>> };

export interface Finding {
  /** Stable, so a finding the golfer dismissed stays dismissed while nothing about it changes. */
  id: string;
  kind: 'note' | 'card';
  hole: number;
  title: string;
  reasons: string[];
  /** The golfer's own words that the finding rests on. */
  quotes: string[];
  /** One button per fix, in order; empty when there is nothing to apply (a question). */
  fixes: Array<{ label: string; fix: CheckFix }>;
  /** Found by the AI's closer look rather than on the phone. */
  by?: 'ai';
}

export interface CheckInput {
  round: Round;
  /** The golfer's own participant id in this round. */
  pid: string;
  notes: readonly JournalNote[];
  /** Accepted geometry by hole number (greens, tees), when the course has it. */
  geometry?: ReadonlyMap<number, HoleGeometry>;
}

const WORD: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10 };
const NUM = '(\\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen)';
const num = (s: string) => (/^\d+$/.test(s) ? Number(s) : WORD[s] ?? NaN);
const low = (t: string) => t.toLowerCase().replace(/[’‘]/g, "'");

/** The note is about a tee shot. */
export const teeClue = (t: string) => /\btee(d)?[ -]?(off|shot|box)\b|\bteeing\b|\bon the tee\b|\bdrive\b|\bdriver\b|\bat the te[ea]\b/.test(low(t));
/** The note says what the golfer is about to hit ("hitting 3 wood", "gonna hit driver"): it moves nothing on. */
export const planClue = (t: string) => /\b(hitting|going to hit|gonna hit|i'?ll hit|about to hit)\b/.test(low(t));
/** The note is about finishing the hole: a putt, holing out, or the hole's score. */
export const finishClue = (t: string) => /\bputt(s|ed|ing)?\b|\btapped in\b|\bholed\b|\bfor (an? )?(eagle|birdie|par|bogey|double|triple)\b|\bthat'?s an? (par|birdie|bogey|double|triple)\b/.test(low(t));

/** A hole the note names: "teed off on 2", "teed off on six", "on hole 5", "the 9th hole". */
export function namedHole(t: string): number | null {
  const s = low(t);
  const m = s.match(new RegExp(`\\b(?:tee(?:d|ing)? off|on hole|hole number|hole no\\.?)\\s+(?:on\\s+)?(?:number\\s+|the\\s+)?${NUM}(?:st|nd|rd|th)?\\b`))
    ?? s.match(new RegExp(`\\b(?:on|playing) the ${NUM}(?:st|nd|rd|th)\\b`))
    ?? s.match(/\b(\d{1,2})(?:st|nd|rd|th) hole\b/)
    ?? s.match(/\b(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth) hole\b/);
  if (!m) return null;
  const n = num(m[1]!);
  return Number.isInteger(n) && n >= 1 && n <= 18 ? n : null;
}

/** Putts the note states ("2 putts", "three-putt", "one putted"), or null. */
export function statedPutts(t: string): number | null {
  const m = low(t).match(new RegExp(`\\b${NUM}[ -]?putt(?:s|ed)?\\b`));
  if (!m) return null;
  const n = num(m[1]!);
  return n >= 0 && n <= 6 ? n : null;
}

const TO_PAR: Record<string, number> = { eagle: -2, birdie: -1, par: 0, bogey: 1, double: 2, triple: 3 };
/** The hole's score the note states, or null: "for bogey", "that's a par", "made a 5", or a note that is just a number. */
export function statedGross(t: string, par: number): number | null {
  const s = low(t).trim();
  const w = s.match(/\bfor (?:an? )?(eagle|birdie|par|bogey|double|triple)\b/) ?? s.match(/\b(?:that'?s|that was|it'?s|it was|made|got) an? (eagle|birdie|par|bogey|double|triple)\b/);
  if (w) return par + TO_PAR[w[1]!]!;
  const made = s.match(new RegExp(`\\b(?:made|making|got|carded|scored|card)(?: an?)? ${NUM}\\b(?! (?:iron|wood|hybrid|feet|foot|yards?|putts?))`));
  if (made) { const n = num(made[1]!); if (n >= 1 && n <= 15) return n; }
  const alone = s.replace(/[.!,]/g, '').trim();
  if (new RegExp(`^${NUM}$`).test(alone)) { const n = num(alone); if (n >= 1 && n <= 15) return n; }
  return null;
}

const penaltyClue = (t: string) => /\bwater\b|\bin the pond\b|\bob\b|\bout of bounds\b|\blost ball\b|\bpenalty\b|\bdrop(ped)?\b|\bunplayable\b|\bre-?tee\b/.test(low(t));
const chipInClue = (t: string) => /\bchip(ped)? in\b|\bholed (it|out)\b|\bhole[- ]out\b|\bin the hole\b|\bwent in\b|\bholed from\b/.test(low(t));

/** Metres from a point to the line from a to b (to the nearer end beyond it). Flat-earth, fine within a hole. */
function toLineM(p: LatLng, a: LatLng, b: LatLng): number {
  const k = 111_195, c = Math.cos((p.lat * Math.PI) / 180);
  const P = { x: p.lng * k * c, y: p.lat * k }, A = { x: a.lng * k * c, y: a.lat * k }, B = { x: b.lng * k * c, y: b.lat * k };
  const dx = B.x - A.x, dy = B.y - A.y, l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((P.x - A.x) * dx + (P.y - A.y) * dy) / l2)) : 0;
  return Math.hypot(P.x - (A.x + t * dx), P.y - (A.y + t * dy));
}

/** How far a point is from each hole: from the line between its tees' middle and its green, or the green alone. */
function holeDistances(p: LatLng, geo: ReadonlyMap<number, HoleGeometry>): Map<number, { m: number; teed: boolean }> {
  const out = new Map<number, { m: number; teed: boolean }>();
  for (const [n, g] of geo) {
    const tees = Object.values(g.tees ?? {});
    if (tees.length) {
      const t = { lat: tees.reduce((a, x) => a + x.lat, 0) / tees.length, lng: tees.reduce((a, x) => a + x.lng, 0) / tees.length };
      out.set(n, { m: toLineM(p, t, g.green.center), teed: true });
    } else out.set(n, { m: Math.max(0, distanceM(p, g.green.center) - 30), teed: false }); // no tee known: near its green only
  }
  return out;
}
/** Close enough to be playing this hole, and far enough to be sure it is not that one (metres). */
export const NEAR_M = 35, FAR_M = 80, GPS_MAX_ACCURACY_M = 40;

interface Clues { tee: boolean; plan: boolean; finish: boolean; named: number | null; near: number[]; far: Set<number> }

const COST = { move: 1, moveBack: 1.3, back: 3, backWeak: 0.8, teePastTee: 1.5, teeAfterFinish: 2.5, named: 4, gps: 2.5 };

/** The hole each note most likely belongs to (by index in the round's holes), oldest note first. The walk keeps the
 *  furthest hole reached and whether it is finished; a note placed on an earlier hole is an afterthought that pays
 *  its own cost and does not move the golfer back, so the notes after it still continue from the furthest hole. */
function placeNotes(order: readonly number[], filed: number[], clues: Clues[]): number[] {
  const H = order.length, N = filed.length;
  if (!N) return [];
  // Where the golfer is on the furthest hole: 0 on the tee, 1 past the tee, 2 finished.
  const AT_TEE = 0, PAST = 1, DONE = 2;
  type Step = { p: number; m: number; f: number } | null;
  // best[i][m][f]: least cost after note i, with m the furthest hole reached and f where the golfer is on it.
  const best: number[][][] = [], how: Step[][][] = [];
  const own = (i: number, p: number) => {
    const c = clues[i]!;
    let x = p === filed[i] ? 0 : p > filed[i]! ? COST.move : COST.moveBack;
    if (c.named !== null && order[p] !== c.named) x += COST.named;
    if (c.far.has(order[p]!) && c.near.length) x += COST.gps;
    return x;
  };
  for (let i = 0; i < N; i++) {
    best.push(Array.from({ length: H }, () => [Infinity, Infinity, Infinity]));
    how.push(Array.from({ length: H }, () => [null, null, null]));
    const c = clues[i]!, strong = c.tee || c.finish || c.named !== null || c.near.length > 0;
    const fresh = c.finish ? DONE : c.tee || c.plan ? AT_TEE : PAST; // where a note leaves the golfer on a new hole
    const same = (f: number) => (c.finish ? DONE : c.tee || c.plan ? f : Math.max(f, PAST));
    const teeCost = (f: number) => (c.tee && !c.finish ? (f === DONE ? COST.teeAfterFinish : f === PAST ? COST.teePastTee : 0) : 0);
    const offer = (m: number, f: number, x: number, step: Step) => { if (x < best[i]![m]![f]! - 1e-9) { best[i]![m]![f] = x; how[i]![m]![f] = step; } };
    for (let p = 0; p < H; p++) {
      const base = own(i, p);
      if (i === 0) { offer(p, fresh, base, { p, m: -1, f: 0 }); continue; }
      for (let q = 0; q < H; q++) for (let pf = 0; pf < 3; pf++) {
        const prev = best[i - 1]![q]![pf]!;
        if (prev === Infinity) continue;
        if (p > q) offer(p, fresh, prev + base, { p, m: q, f: pf });
        else if (p === q) offer(q, same(pf), prev + base + teeCost(pf), { p, m: q, f: pf });
        else offer(q, pf, prev + base + (strong ? COST.back : COST.backWeak), { p, m: q, f: pf });
      }
    }
  }
  let m = 0, f = 0, least = Infinity;
  for (let q = 0; q < H; q++) for (let g = 0; g < 3; g++) if (best[N - 1]![q]![g]! < least - 1e-9) { least = best[N - 1]![q]![g]!; m = q; f = g; }
  const out = new Array<number>(N);
  for (let i = N - 1; i >= 0; i--) { const s = how[i]![m]![f]!; out[i] = s.p; m = s.m; f = s.f; }
  return out;
}

const clip = (s: string, n = 90) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function checkRound({ round: r, pid, notes, geometry }: CheckInput): Finding[] {
  const order = r.holes.map((h) => h.number);
  const idxOfId = new Map(r.holes.map((h, i) => [h.id, i]));
  const onHoles = notes.filter((n) => n.holeId && idxOfId.has(n.holeId)).slice().sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0));
  const filed = onHoles.map((n) => idxOfId.get(n.holeId!)!);
  const clues: Clues[] = onHoles.map((n) => {
    const named = namedHole(n.text);
    let near: number[] = [], far = new Set<number>();
    const loc = n.location;
    if (loc && geometry?.size && loc.accuracyM <= GPS_MAX_ACCURACY_M) {
      const d = holeDistances(loc, geometry);
      near = [...d].filter(([h, x]) => x.m <= NEAR_M && order.includes(h)).map(([h]) => h);
      // Without its tees a hole can never be ruled out: the golfer may be on its tee, beside another hole's green.
      far = new Set([...d].filter(([, x]) => x.teed && x.m > FAR_M).map(([h]) => h));
    }
    return { tee: teeClue(n.text), plan: planClue(n.text), finish: finishClue(n.text), named: named !== null && order.includes(named) ? named : null, near, far };
  });
  const placed = placeNotes(order, filed, clues);
  const out: Finding[] = [];

  // 1. Notes on the wrong hole.
  const finishedBy = (p: number, i: number) => { // the latest note before i, on hole p, that finished it (as placed)
    for (let j = i - 1; j >= 0; j--) if (placed[j] === p && clues[j]!.finish) return onHoles[j]!;
    return null;
  };
  onHoles.forEach((n, i) => {
    const to = placed[i]!, was = filed[i]!;
    if (to === was) return;
    const c = clues[i]!, reasons: string[] = [];
    const wasN = order[was]!, toN = order[to]!;
    if (c.named === toN) reasons.push(`It names hole ${toN}.`);
    if (c.near.includes(toN) && c.far.has(wasN)) reasons.push(`It was recorded on hole ${toN}, away from hole ${wasN}.`);
    const before = i > 0 ? placed[i - 1] : undefined, after = placed[i + 1];
    if (c.tee && !c.finish) { const fin = finishedBy(was, i); if (fin && was < to) reasons.push(`It is about a tee shot, but hole ${wasN} was already finished (“${clip(fin.text, 60)}”).`); }
    if (before === to && after === to) reasons.push(`The notes around it are on hole ${toN}.`);
    else if (before === to) reasons.push(`Your note just before it is on hole ${toN}.`);
    else if (after === to && before !== undefined) reasons.push(`It comes after your notes on hole ${order[before]} and before those on hole ${toN}.`);
    else if (after === to) reasons.push(`Your next note is on hole ${toN}.`);
    if (!reasons.length) reasons.push(`The notes around it fit hole ${toN} better than hole ${wasN}.`);
    out.push({
      id: `move:${n.id}:${toN}`, kind: 'note', hole: toN,
      title: `This note looks like hole ${toN}, not hole ${wasN}`,
      reasons, quotes: [n.text],
      fixes: [{ label: `Move to hole ${toN}`, fix: { type: 'move', noteId: n.id, toHoleId: r.holes[to]!.id } }],
    });
  });

  // 2. The card against the notes, with the notes where they belong.
  const byHole = new Map<number, JournalNote[]>();
  onHoles.forEach((n, i) => { const h = placed[i]!; byHole.set(h, [...(byHole.get(h) ?? []), n]); });
  const card = r.scores[pid] ?? {};
  // Only sentences about the golfer count for their card: one naming another player ("Gus made par") is skipped.
  const others = r.participants.filter((p) => p.id !== pid).map((p) => p.name.trim().split(/\s+/)[0]!.toLowerCase()).filter((x) => x.length > 1);
  const mine = (t: string) => t.split(/(?<=[.!?])\s+|\n+/).filter((x) => !others.some((o) => new RegExp(`\\b${o.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(x)));
  const lastScored = Math.max(-1, ...r.holes.map((h, i) => (card[h.id]?.gross != null ? i : -1)));
  r.holes.forEach((h, i) => {
    const ns = byHole.get(i) ?? [];
    if (!ns.length) return;
    const s = card[h.id];
    const said = (f: (t: string) => number | null) => {
      const hits = ns.flatMap((n) => mine(n.text).map((t) => ({ n, v: f(t) }))).filter((x) => x.v !== null) as Array<{ n: JournalNote; v: number }>;
      const vals = new Set(hits.map((x) => x.v));
      return vals.size === 1 ? { v: hits[0]!.v, quotes: [...new Set(hits.map((x) => x.n.text))] } : null; // two different numbers: no claim
    };
    const gross = said((t) => statedGross(t, h.par));
    if (s?.gross == null) {
      if (i < lastScored || r.status === 'finished') out.push({
        id: `blank:${h.id}:${gross?.v ?? ''}`, kind: 'card', hole: h.number,
        title: `Hole ${h.number} has ${plural(ns.length, 'note')} but no score`,
        reasons: gross ? [`Your notes say ${gross.v}.`] : ['Your notes don’t say the score.'],
        quotes: gross ? gross.quotes : ns.slice(-2).map((n) => n.text),
        fixes: gross ? [{ label: `Score ${gross.v}`, fix: { type: 'score', holeId: h.id, patch: { gross: gross.v as HoleScore['gross'] } } }] : [],
      });
      return;
    }
    if (gross && gross.v !== s.gross) out.push({
      id: `gross:${h.id}:${s.gross}:${gross.v}`, kind: 'card', hole: h.number,
      title: `Hole ${h.number}: the card says ${s.gross}, your notes say ${gross.v}`,
      reasons: [`Par ${h.par}.`], quotes: gross.quotes,
      fixes: [{ label: `Make it ${gross.v}`, fix: { type: 'score', holeId: h.id, patch: { gross: gross.v as HoleScore['gross'] } } }],
    });
    const putts = said(statedPutts);
    if (putts && putts.v !== s.putts && putts.v < (gross?.v ?? s.gross)) out.push({
      id: `putts:${h.id}:${s.putts ?? ''}:${putts.v}`, kind: 'card', hole: h.number,
      title: s.putts == null ? `Hole ${h.number}: your notes say ${plural(putts.v, 'putt')}` : `Hole ${h.number}: the card says ${plural(s.putts, 'putt')}, your notes say ${putts.v}`,
      reasons: [], quotes: putts.quotes,
      fixes: [{ label: `Make it ${plural(putts.v, 'putt')}`, fix: { type: 'score', holeId: h.id, patch: { putts: putts.v } } }],
    });
    else if (s.putts === 0 && !ns.some((n) => chipInClue(n.text))) out.push({
      id: `zero:${h.id}`, kind: 'card', hole: h.number,
      title: `Hole ${h.number}: 0 putts`,
      reasons: ['0 putts means you holed out from off the green. Your notes on this hole don’t say so.'],
      quotes: ns.filter((n) => n.text.length > 3).slice(-1).map((n) => n.text),
      fixes: [1, 2].filter((k) => k < s.gross!).map((k) => ({ label: `${plural(k, 'putt')}`, fix: { type: 'score' as const, holeId: h.id, patch: { putts: k } } })),
    });
    const pen = ns.filter((n) => mine(n.text).some(penaltyClue));
    if (pen.length && !s.penalties && s.gross > 1) out.push({
      id: `pen:${h.id}`, kind: 'card', hole: h.number,
      title: `Hole ${h.number}: a penalty in your notes, none on the card`,
      reasons: ['Penalty strokes are already part of your score; this records that one was taken. If your score left it out, change the score too.'],
      quotes: pen.map((n) => n.text),
      fixes: [{ label: 'Record 1 penalty', fix: { type: 'score', holeId: h.id, patch: { penalties: 1 } } }],
    });
  });
  return out.sort((a, b) => a.hole - b.hole || (a.kind === b.kind ? 0 : a.kind === 'note' ? -1 : 1));
}

/** The AI's count of the strokes the notes describe (see server/ai/tasks.ts reviewFrom), as the app receives it. */
export interface StrokeCount {
  holes: Array<{ hole: number; shots: Array<{ quote: string; what: string; club: string | null; strokes: number }>; total: number; putts: number | null; penalties: number | null; complete: boolean }>;
  moves: Array<{ noteId: string; hole: number; why: string }>;
}

/** What the AI's closer look adds to the phone's own findings: a score only where the notes describe the whole hole,
 *  each shot quoting the golfer; putts and penalties it counted; and notes it would move that the phone did not. */
export function reviewFindings(r: Round, pid: string, a: StrokeCount, notes: readonly JournalNote[], phone: readonly Finding[]): Finding[] {
  const card = r.scores[pid] ?? {}, out: Finding[] = [];
  const has = (prefix: string, hole: number) => phone.some((f) => f.hole === hole && f.id.startsWith(prefix));
  const movedByPhone = new Set(phone.filter((f) => f.fixes[0]?.fix.type === 'move').map((f) => (f.fixes[0]!.fix as { noteId: string }).noteId));
  for (const h of a.holes) {
    const spec = r.holes.find((x) => x.number === h.hole);
    if (!spec) continue;
    const s = card[spec.id], counted = h.shots.filter((x) => x.strokes > 0);
    const words = [...new Set(counted.map((x) => x.quote))].slice(0, 4);
    const sum = `${counted.map((x) => (x.strokes > 1 ? `${x.what} (${x.strokes})` : x.what)).join(' · ')} = ${h.total}`;
    if (h.complete && h.total !== (s?.gross ?? null) && !has('gross:', h.hole) && !has('blank:', h.hole)) out.push({
      id: `ai-gross:${spec.id}:${s?.gross ?? ''}:${h.total}`, kind: 'card', hole: h.hole, by: 'ai',
      title: s?.gross == null ? `Hole ${h.hole}: your notes add up to ${h.total}, and the card has no score` : `Hole ${h.hole}: your notes add up to ${h.total}, the card says ${s.gross}`,
      reasons: [`Counted by AI from your notes: ${sum}.`, 'Check it against what you remember before you change the card.'],
      quotes: words,
      fixes: h.total <= 15 ? [{ label: s?.gross == null ? `Score ${h.total}` : `Make it ${h.total}`, fix: { type: 'score', holeId: spec.id, patch: { gross: h.total as HoleScore['gross'] } } }] : [],
    });
    const gross = h.complete ? h.total : s?.gross ?? null;
    if (h.putts !== null && s?.gross != null && h.putts !== s.putts && gross !== null && h.putts < gross && !has('putts:', h.hole) && !has('zero:', h.hole)) out.push({
      id: `ai-putts:${spec.id}:${s.putts ?? ''}:${h.putts}`, kind: 'card', hole: h.hole, by: 'ai',
      title: s.putts == null ? `Hole ${h.hole}: your notes describe ${plural(h.putts, 'putt')}` : `Hole ${h.hole}: the card says ${plural(s.putts, 'putt')}, your notes describe ${h.putts}`,
      reasons: ['Counted by AI from your notes.'], quotes: [...new Set(h.shots.filter((x) => /putt/i.test(`${x.quote} ${x.what}`)).map((x) => x.quote))].slice(0, 3),
      fixes: [{ label: `Make it ${plural(h.putts, 'putt')}`, fix: { type: 'score', holeId: spec.id, patch: { putts: h.putts } } }],
    });
    if (h.penalties && s?.gross != null && !s.penalties && h.penalties < (gross ?? s.gross) && !has('pen:', h.hole)) out.push({
      id: `ai-pen:${spec.id}:${h.penalties}`, kind: 'card', hole: h.hole, by: 'ai',
      title: `Hole ${h.hole}: ${plural(h.penalties, 'penalty stroke')} in your notes, none on the card`,
      reasons: ['Counted by AI from your notes. Penalty strokes are part of your score; this records that they were taken.'], quotes: words,
      fixes: [{ label: `Record ${h.penalties}`, fix: { type: 'score', holeId: spec.id, patch: { penalties: h.penalties } } }],
    });
  }
  for (const m of a.moves) {
    const n = notes.find((x) => x.id === m.noteId), to = r.holes.find((x) => x.number === m.hole);
    if (!n || !to || n.holeId === to.id || movedByPhone.has(n.id)) continue;
    const from = r.holes.find((x) => x.id === n.holeId)?.number;
    out.push({
      id: `ai-move:${n.id}:${m.hole}`, kind: 'note', hole: m.hole, by: 'ai',
      title: from ? `This note looks like hole ${m.hole}, not hole ${from}` : `This note looks like hole ${m.hole}`,
      reasons: [m.why ? `AI: ${m.why}` : 'The AI reads it as this hole.'], quotes: [n.text],
      fixes: [{ label: `Move to hole ${m.hole}`, fix: { type: 'move', noteId: n.id, toHoleId: to.id } }],
    });
  }
  return out;
}
