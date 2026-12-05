// Turns data/courses/courses.json (scorecards gathered from published cards; sources and choices in each course's
// "sources" and "notes") into what the database load needs: one card per tee, in the app's own hole format.
// Usage: node v2/scripts/courses-import.mjs data/courses/courses.json > out.json   (prints counts on stderr)
import { readFileSync } from 'node:fs';

/**
 * One card per tee. A course's "twoWay" holes (for example [18]) can play one stroke longer on the day (4 or 5); a tee
 * rated both ways gives the second rating as "long": { rating, slope }. "removeTees" names tees that this file replaces.
 */
export function convert(text) {
  const list = JSON.parse(text);
  if (!Array.isArray(list)) throw new Error('Expected a list of courses.');
  return {
    courses: list.map((c) => {
      const n = c.par.length;
      if ((n !== 9 && n !== 18) || c.si.length !== n) throw new Error(`${c.name}: par and stroke index need ${n} holes.`);
      const twoWay = c.twoWay ?? [];
      if (!twoWay.every((x) => Number.isInteger(x) && x >= 1 && x <= n)) throw new Error(`${c.name}: a two-way hole number is wrong.`);
      const tees = c.tees.map((t) => {
        if (t.yards.length !== n) throw new Error(`${c.name} ${t.tee}: ${t.yards.length} yardages for ${n} holes.`);
        if ((t.rating == null) !== (t.slope == null)) throw new Error(`${c.name} ${t.tee}: rating and slope go together.`);
        if (t.long && (t.rating == null || t.long.rating == null || t.long.slope == null || !twoWay.length)) throw new Error(`${c.name} ${t.tee}: a second rating needs a rating, a slope and a two-way hole.`);
        const holes = c.par.map((p, i) => ({ id: `h${i + 1}`, number: i + 1, par: p, si: c.si[i], yards: t.yards[i], ...(twoWay.includes(i + 1) ? { altPar: p + 1 } : {}) }));
        return { tee: t.tee, holes, rating: t.rating ?? null, slope: t.slope ?? null, longRating: t.long?.rating ?? null, longSlope: t.long?.slope ?? null };
      });
      if (new Set(tees.map((t) => t.tee)).size !== tees.length) throw new Error(`${c.name}: two tees share a name.`);
      const removeTees = c.removeTees ?? [];
      if (removeTees.some((r) => tees.some((t) => t.tee === r))) throw new Error(`${c.name}: a tee to remove is also in the file.`);
      return { name: c.name, place: c.place, tees, removeTees };
    }),
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const out = convert(readFileSync(process.argv[2], 'utf8'));
  process.stderr.write(`Courses: ${out.courses.length}; tees: ${out.courses.reduce((a, c) => a + c.tees.length, 0)}\n`);
  process.stdout.write(JSON.stringify(out));
}
