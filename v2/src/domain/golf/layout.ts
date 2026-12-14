// Course layouts: validation, scope selection (front/back/all), and round-specific par choices.
import type { HoleSpec, LayoutSnapshot, TeeRating } from './types';

export interface Problem { field: string; message: string }

const int = (v: unknown, min: number, max: number): v is number => Number.isInteger(v) && (v as number) >= min && (v as number) <= max;

/** Validate a card's holes. Returns plain-words problems (empty when valid). Does not guess missing values. */
export function validateHoles(holes: readonly HoleSpec[]): Problem[] {
  const p: Problem[] = [];
  const n = holes.length;
  if (n !== 9 && n !== 18) p.push({ field: 'holes', message: 'A card needs 9 or 18 holes.' });
  const ids = new Set<string>(), nums = new Set<number>(), sis = new Set<number>();
  holes.forEach((h, i) => {
    const where = `hole ${h.number ?? i + 1}`;
    if (!h.id) p.push({ field: `holes.${i}.id`, message: `${where} has no id.` });
    if (ids.has(h.id)) p.push({ field: `holes.${i}.id`, message: `${where} id repeats.` });
    ids.add(h.id);
    if (!int(h.number, 1, 18)) p.push({ field: `holes.${i}.number`, message: `${where}: hole number must be 1 to 18.` });
    else if (nums.has(h.number)) p.push({ field: `holes.${i}.number`, message: `Hole ${h.number} appears twice.` });
    nums.add(h.number);
    if (!int(h.par, 3, 6)) p.push({ field: `holes.${i}.par`, message: `${where}: par must be 3 to 6.` });
    if (!int(h.si, 1, 18)) p.push({ field: `holes.${i}.si`, message: `${where}: handicap ranking must be 1 to 18.` });
    else if (sis.has(h.si)) p.push({ field: `holes.${i}.si`, message: `Handicap ranking ${h.si} appears twice.` });
    sis.add(h.si);
    if (h.altPar != null && h.altPar !== h.par + 1) p.push({ field: `holes.${i}.altPar`, message: `${where}: a two-way hole plays one stroke longer (e.g. 4/5).` });
    if (h.yards != null && !int(h.yards, 40, 800)) p.push({ field: `holes.${i}.yards`, message: `${where}: yards look wrong.` });
  });
  return p;
}

export function validateTee(t: TeeRating | null): Problem[] {
  if (!t) return [];
  const p: Problem[] = [];
  if (!(t.slope >= 55 && t.slope <= 155 && Number.isInteger(t.slope))) p.push({ field: 'tee.slope', message: 'Slope must be a whole number from 55 to 155.' });
  const [lo, hi] = t.holes === 9 ? [27, 40] : [55, 80];
  if (!(t.rating >= lo && t.rating <= hi)) p.push({ field: 'tee.rating', message: `Course rating looks wrong for ${t.holes} holes.` });
  const [plo, phi] = t.holes === 9 ? [27, 40] : [54, 80];
  if (!int(t.par, plo, phi)) p.push({ field: 'tee.par', message: 'Par total looks wrong.' });
  if (t.long) {
    if (!(t.long.slope >= 55 && t.long.slope <= 155 && Number.isInteger(t.long.slope))) p.push({ field: 'tee.long.slope', message: 'The longer slope must be a whole number from 55 to 155.' });
    if (!(t.long.rating >= lo && t.long.rating <= hi)) p.push({ field: 'tee.long.rating', message: `The longer course rating looks wrong for ${t.holes} holes.` });
    if (!int(t.long.par, t.par + 1, t.par + 4)) p.push({ field: 'tee.long.par', message: 'The longer par should be one or more above the par.' });
  }
  return p;
}

export type Scope = 'all' | 'front' | 'back';

/** Holes in play order for a scope. Front and back only exist on an 18-hole card. */
export function selectScope(holes: readonly HoleSpec[], scope: Scope): HoleSpec[] {
  const all = [...holes].sort((a, b) => a.number - b.number);
  if (scope === 'all') return all;
  if (all.length !== 18) throw new Error('Front and back nine need an 18-hole card.');
  return all.filter((h) => (scope === 'front' ? h.number <= 9 : h.number >= 10));
}

export const parTotal = (holes: readonly HoleSpec[]) => holes.reduce((s, h) => s + h.par, 0);

/** "4/5" for an unresolved two-way hole, else the par. */
export const parText = (h: Pick<HoleSpec, 'par' | 'altPar'>, resolved = true) => (!resolved && h.altPar ? `${h.par}/${h.altPar}` : String(h.par));

/**
 * Apply one round's choices for two-way holes: { holeId: chosenPar }. A two-way hole without a choice is "unresolved"
 * (shown as 4/5 and left out of to-par until chosen). Choices outside {par, altPar} are rejected.
 */
export function applyParChoices(holes: readonly HoleSpec[], choices: Readonly<Record<string, number>>) {
  const unresolved: string[] = [];
  const out = holes.map((h) => {
    const c = choices[h.id];
    if (c == null) { if (h.altPar) unresolved.push(h.id); return { ...h }; }
    if (c !== h.par && c !== h.altPar) throw new Error(`Hole ${h.number} can only play as ${parText(h, false)}.`);
    return { ...h, par: c };
  });
  return { holes: out, unresolved };
}

/** Eastward Ho! exposes both configurations in the tee picker, not a separate par question.
 * Scope matters: the front nine does not include the two-way 18th.
 */
export function eastwardTeeVariants(layout: LayoutSnapshot | null, holes: readonly HoleSpec[]): Array<{label:string;holeId:string;par:number}> {
  if (layout?.courseName.trim().toLowerCase().replace(/!$/, '') !== 'eastward ho') return [];
  const h=holes.find(h=>h.number===18&&h.par===4&&h.altPar===5);
  if(!h)return [];
  // The par of the holes being played (a back nine reads Par 36 / Par 35, not the 18-hole totals).
  const shortTotal=parTotal(holes);
  return [{label:'Par '+(shortTotal+1),holeId:h.id,par:5},{label:'Par '+shortTotal,holeId:h.id,par:4}];
}

/** Round-setup defaults only. Explicit choices always win. */
export function setupParChoices(layout: LayoutSnapshot | null, holes: readonly HoleSpec[], choices: Readonly<Record<string, number>>): Record<string, number> {
  const result = { ...choices };
  const first=eastwardTeeVariants(layout,holes)[0];
  if(first&&result[first.holeId]==null)result[first.holeId]=first.par;
  return result;
}

/** Make a snapshot (deep-frozen copy). Competitions keep this, never a live reference to the course. */
export function snapshot(s: LayoutSnapshot): Readonly<LayoutSnapshot> {
  const copy: LayoutSnapshot = JSON.parse(JSON.stringify(s));
  const freeze = (o: unknown) => { if (o && typeof o === 'object') { Object.freeze(o); Object.values(o).forEach(freeze); } };
  freeze(copy);
  return copy;
}
