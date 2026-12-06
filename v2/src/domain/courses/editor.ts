// Course editor (spec §6): a member types in a card. Nothing is guessed: every hole needs its par and handicap
// ranking typed in, yards are optional, and the rating and slope are given together or not at all (an unrated
// card can be played but gives no strokes). The same checks as the server's press.holes_problem.
import { validateHoles, validateTee, type Problem } from '../golf/layout';
import type { HoleSpec, TeeRating } from '../golf/types';

export interface HoleRow { par: string; si: string; yards: string }
export interface CourseForm { name: string; place: string; teeName: string; count: 9 | 18; rows: HoleRow[]; rating: string; slope: string }
export interface NewCard { name: string; place: string; teeName: string; holes: HoleSpec[]; rating: number | null; slope: number | null }

export const blankRows = (n: 9 | 18): HoleRow[] => Array.from({ length: n }, () => ({ par: '', si: '', yards: '' }));
export const blankForm = (count: 9 | 18 = 18): CourseForm => ({ name: '', place: '', teeName: '', count, rows: blankRows(count), rating: '', slope: '' });

/** Change between 9 and 18 holes, keeping what was already typed for the holes that stay. */
export function resize(f: CourseForm, count: 9 | 18): CourseForm {
  return { ...f, count, rows: Array.from({ length: count }, (_, i) => f.rows[i] ?? { par: '', si: '', yards: '' }) };
}

const whole = (s: string) => (/^\d+$/.test(s.trim()) ? Number(s.trim()) : null);
const clean = (s: string, max: number) => s.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

/** Turn the form into a card, or the list of what is missing or wrong (field names match the form). */
export function formToCard(f: CourseForm): { card: NewCard | null; problems: Problem[] } {
  const p: Problem[] = [];
  const name = clean(f.name, 80), place = clean(f.place, 80), teeName = clean(f.teeName, 30);
  if (!name) p.push({ field: 'name', message: 'Give the course a name.' });
  if (!teeName) p.push({ field: 'teeName', message: 'Name the tees (for example Blue or White).' });
  const holes: HoleSpec[] = f.rows.map((r, i) => {
    const par = whole(r.par), si = whole(r.si), yards = r.yards.trim() ? whole(r.yards) : null;
    if (par === null) p.push({ field: `holes.${i}.par`, message: `Hole ${i + 1}: par is missing.` });
    if (si === null) p.push({ field: `holes.${i}.si`, message: `Hole ${i + 1}: handicap ranking is missing.` });
    if (r.yards.trim() && yards === null) p.push({ field: `holes.${i}.yards`, message: `Hole ${i + 1}: yards must be a whole number.` });
    return { id: `h${i + 1}`, number: i + 1, par: par ?? 0, si: si ?? 0, yards };
  });
  if (!p.some((x) => x.field.startsWith('holes.'))) p.push(...validateHoles(holes));
  const rating = f.rating.trim() ? Number(f.rating.trim()) : null;
  const slope = f.slope.trim() ? whole(f.slope) : null;
  if (f.rating.trim() && !Number.isFinite(rating)) p.push({ field: 'tee.rating', message: 'Course rating is a number like 71.3.' });
  if (f.slope.trim() && slope === null) p.push({ field: 'tee.slope', message: 'Slope is a whole number like 128.' });
  if ((rating === null) !== (slope === null)) p.push({ field: rating === null ? 'tee.rating' : 'tee.slope', message: 'Give both the course rating and the slope, or leave both blank.' });
  else if (rating !== null && slope !== null && !p.some((x) => x.field.startsWith('holes'))) {
    p.push(...validateTee(teeOf('check', teeName, holes, rating, slope)!).filter((x) => x.field !== 'tee.par'));
  }
  if (p.length) return { card: null, problems: p };
  return { card: { name, place, teeName, holes, rating: rating === null ? null : Math.round(rating * 10) / 10, slope }, problems: [] };
}

export function teeOf(teeId: string, name: string, holes: readonly HoleSpec[], rating: number | null, slope: number | null): TeeRating | null {
  if (rating === null || slope === null) return null;
  return { teeId, name, holes: holes.length === 9 ? 9 : 18, rating, slope, par: holes.reduce((s, h) => s + h.par, 0) };
}

/** Where each hole's mistake is, for highlighting the row. */
export function rowProblems(problems: readonly Problem[]): Map<number, string[]> {
  const m = new Map<number, string[]>();
  for (const x of problems) {
    const g = /^holes\.(\d+)\./.exec(x.field);
    if (g) m.set(Number(g[1]), [...(m.get(Number(g[1])) ?? []), x.message]);
  }
  return m;
}

/** What the AI read from a printed scorecard (server/ai/tasks.ts, courseTask), already checked for range. */
export interface CardRead {
  name: string;
  tees: Array<{ name: string; rating: number | null; slope: number | null }>;
  holes: Array<{ number: number; par: number | null; si: number | null; yards: Record<string, number | null> }>;
}

/** Fill the form from a read card, for one set of tees. Only what was read is filled; anything unread stays blank
 *  (and the form's own checks then ask for it). A name already typed is kept. 9 holes when only holes 1 to 9 were read. */
export function readToForm(f: CourseForm, read: CardRead, teeName: string): CourseForm {
  const tee = read.tees.find((t) => t.name === teeName);
  const count: 9 | 18 = read.holes.some((h) => h.number > 9) ? 18 : 9;
  const rows: HoleRow[] = Array.from({ length: count }, (_, i) => {
    const h = read.holes.find((x) => x.number === i + 1);
    const y = h?.yards[teeName];
    return { par: h?.par != null ? String(h.par) : '', si: h?.si != null ? String(h.si) : '', yards: y != null ? String(y) : '' };
  });
  return {
    ...f, count, rows,
    name: f.name.trim() ? f.name : read.name,
    teeName: tee?.name ?? f.teeName,
    rating: tee?.rating != null ? String(tee.rating) : '',
    slope: tee?.slope != null ? String(tee.slope) : '',
  };
}

/** How many boxes of the form are still blank after a read (for "check these" wording). */
export const blanksIn = (f: CourseForm) => f.rows.reduce((a, r) => a + (r.par ? 0 : 1) + (r.si ? 0 : 1), 0);
