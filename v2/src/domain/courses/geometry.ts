// Course intelligence (brief Phase 2, item 6): where things are on a hole, kept apart from how a hole is drawn.
// Geometry (tee, green front/centre/back, hazards, fairway outline) is data with right and wrong answers; artwork is a
// picture of it. Each lives in its own versioned revisions, every revision says where it came from (provenance), and
// nothing is ever overwritten: a correction is a new revision, proposed and then reviewed by a club admin.
// The AI may only propose; its proposals are marked as the AI's and wait for a person.
// The same checks run on the server (press.geometry_problem in 20270101140000_course_intel.sql, lighter) and here.

export interface LatLng { lat: number; lng: number }
export type HazardKind = 'bunker' | 'water' | 'trees' | 'out_of_bounds' | 'penalty_area' | 'other';
export const HAZARD_KINDS: readonly HazardKind[] = ['bunker', 'water', 'trees', 'out_of_bounds', 'penalty_area', 'other'];

export interface HoleGeometry {
  hole: number;
  /** Tee markers by tee name (as on the card), where known. */
  tees: Record<string, LatLng>;
  green: { front: LatLng | null; center: LatLng; back: LatLng | null; outline: LatLng[] | null };
  fairway: LatLng[] | null;
  hazards: Array<{ kind: HazardKind; point: LatLng | null; outline: LatLng[] | null; note: string }>;
}

export type Source = 'member' | 'scorecard' | 'survey' | 'import' | 'ai';
export interface Provenance {
  source: Source;
  /** What it was taken from, in words or a public address ("club yardage book 2025", "walked with a phone"). */
  reference: string;
  /** For `ai`: the task that proposed it. Never set by a member. */
  task: string | null;
}

export type ReviewState = 'proposed' | 'accepted' | 'rejected';
export interface Revision<T> { id: string; version: number; body: T; provenance: Provenance; state: ReviewState; proposedBy: string; reviewedBy: string | null }

export const LIMITS = { outline: 200, hazards: 40, tees: 12, note: 120, reference: 200, holeSpanM: 1500, greenSpanM: 120 } as const;

/** Great-circle distance in metres (haversine, mean Earth radius 6,371,008.8 m). */
export function distanceM(a: LatLng, b: LatLng): number {
  const R = 6_371_008.8, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}
export const metresToYards = (m: number) => m / 0.9144;

const okPoint = (p: unknown): p is LatLng => !!p && typeof p === 'object'
  && typeof (p as LatLng).lat === 'number' && typeof (p as LatLng).lng === 'number'
  && Number.isFinite((p as LatLng).lat) && Number.isFinite((p as LatLng).lng)
  && Math.abs((p as LatLng).lat) <= 90 && Math.abs((p as LatLng).lng) <= 180;

/** Coordinates kept to 6 decimal places (about 11 cm): finer is noise, and it keeps revisions comparable. */
export const roundPoint = (p: LatLng): LatLng => ({ lat: Math.round(p.lat * 1e6) / 1e6, lng: Math.round(p.lng * 1e6) / 1e6 });

/** Every problem with a hole's geometry, in plain words. Empty means it can be proposed. */
export function geometryProblems(g: HoleGeometry, holes: 9 | 18 = 18): string[] {
  const out: string[] = [];
  if (!Number.isInteger(g.hole) || g.hole < 1 || g.hole > holes) out.push(`The hole number must be 1 to ${holes}.`);
  if (!okPoint(g.green?.center)) { out.push('The middle of the green is needed.'); return out; }
  const pts: LatLng[] = [g.green.center];
  const line = (xs: LatLng[] | null, what: string) => {
    if (xs === null) return;
    if (!Array.isArray(xs) || xs.length < 3 || xs.length > LIMITS.outline) out.push(`${what} needs 3 to ${LIMITS.outline} points.`);
    else if (!xs.every(okPoint)) out.push(`${what} has a point that is not a place on the map.`);
    else pts.push(...xs);
  };
  for (const k of ['front', 'back'] as const) {
    const p = g.green[k];
    if (p === null) continue;
    if (!okPoint(p)) out.push(`The ${k} of the green is not a place on the map.`);
    else if (distanceM(p, g.green.center) > LIMITS.greenSpanM / 2) out.push(`The ${k} of the green is too far from its middle.`);
    else pts.push(p);
  }
  if (g.green.front && g.green.back && okPoint(g.green.front) && okPoint(g.green.back)
    && distanceM(g.green.front, g.green.center) + distanceM(g.green.center, g.green.back) < 1) out.push('The front and back of the green are the same place.');
  line(g.green.outline, 'The green outline');
  line(g.fairway, 'The fairway outline');
  const tees = Object.entries(g.tees ?? {});
  if (tees.length > LIMITS.tees) out.push(`At most ${LIMITS.tees} tees.`);
  for (const [name, p] of tees) {
    if (!name.trim() || name.length > 30) out.push('A tee needs a name of up to 30 characters.');
    if (!okPoint(p)) out.push(`The ${name} tee is not a place on the map.`); else pts.push(p);
  }
  if (!Array.isArray(g.hazards) || g.hazards.length > LIMITS.hazards) out.push(`At most ${LIMITS.hazards} hazards.`);
  else for (const [i, h] of g.hazards.entries()) {
    if (!HAZARD_KINDS.includes(h.kind)) out.push(`Hazard ${i + 1} has an unknown kind.`);
    if (h.point === null && h.outline === null) out.push(`Hazard ${i + 1} needs a point or an outline.`);
    if (h.point !== null) { if (!okPoint(h.point)) out.push(`Hazard ${i + 1} is not a place on the map.`); else pts.push(h.point); }
    line(h.outline, `Hazard ${i + 1}`);
    if (typeof h.note !== 'string' || h.note.length > LIMITS.note) out.push(`Hazard ${i + 1}'s note is too long.`);
  }
  // Everything on one hole sits within a sensible span of the green.
  if (!out.length && pts.some((p) => distanceM(p, g.green.center) > LIMITS.holeSpanM)) out.push('Some points are too far from the green to be on this hole.');
  return out;
}

export function provenanceProblems(p: Provenance, by: 'member' | 'ai_service'): string[] {
  const out: string[] = [];
  const sources: Source[] = ['member', 'scorecard', 'survey', 'import', 'ai'];
  if (!sources.includes(p.source)) out.push('Say where this came from.');
  if (p.source === 'ai' && by !== 'ai_service') out.push('Only the AI service can mark a proposal as the AI’s.');
  if (p.source !== 'ai' && by === 'ai_service') out.push('The AI service’s proposals are always marked as the AI’s.');
  if (p.source === 'ai' && !p.task) out.push('An AI proposal names the task that made it.');
  if (p.source !== 'ai' && p.task !== null) out.push('Only an AI proposal has a task.');
  if (typeof p.reference !== 'string' || p.reference.length > LIMITS.reference) out.push('The reference is too long.');
  return out;
}

/** The geometry a hole uses: its newest accepted revision. Proposals and rejections never count. */
export function current<T>(revs: ReadonlyArray<Revision<T>>): Revision<T> | null {
  return revs.filter((r) => r.state === 'accepted').reduce<Revision<T> | null>((best, r) => (!best || r.version > best.version ? r : best), null);
}

/**
 * A review decides a proposal once. Accepting never changes the body (it was checked when proposed), and the
 * reviewer is a club admin, so an AI proposal always waits for a person. (An admin may accept their own: a small club
 * may have only one.)
 */
export function review<T>(r: Revision<T>, reviewer: { id: string; admin: boolean }, accept: boolean): Revision<T> {
  if (r.state !== 'proposed') throw new Error('That has already been reviewed.');
  if (!reviewer.admin) throw new Error('Only a club admin can review course details.');
  return { ...r, state: accept ? 'accepted' : 'rejected', reviewedBy: reviewer.id };
}

/** Yards from a point to the front, middle and back of the green, rounded to whole yards. */
export function toGreen(from: LatLng, g: HoleGeometry['green']): { front: number | null; center: number; back: number | null } {
  const y = (p: LatLng | null) => (p ? Math.round(metresToYards(distanceM(from, p))) : null);
  return { front: y(g.front), center: y(g.center)!, back: y(g.back) };
}
