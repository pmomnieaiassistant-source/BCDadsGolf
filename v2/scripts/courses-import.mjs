// Turns data/courses/courses.json (scorecards gathered from published cards; sources and choices in each course's
// "sources" and "notes") into what the database load needs: one card per tee, in the app's own hole format.
// Usage: node v2/scripts/courses-import.mjs data/courses/courses.json > out.json   (prints counts on stderr)
import { readFileSync } from 'node:fs';

/** One card per tee (plus any tee that changes a par, like Eastward Ho!'s "par 72"). */
export function convert(text) {
  const list = JSON.parse(text);
  if (!Array.isArray(list)) throw new Error('Expected a list of courses.');
  return {
    courses: list.map((c) => {
      const n = c.par.length;
      if ((n !== 9 && n !== 18) || c.si.length !== n) throw new Error(`${c.name}: par and stroke index need ${n} holes.`);
      const card = (t, par) => {
        if (t.yards.length !== n) throw new Error(`${c.name} ${t.tee}: ${t.yards.length} yardages for ${n} holes.`);
        if ((t.rating == null) !== (t.slope == null)) throw new Error(`${c.name} ${t.tee}: rating and slope go together.`);
        return { tee: t.tee, holes: par.map((p, i) => ({ id: `h${i + 1}`, number: i + 1, par: p, si: c.si[i], yards: t.yards[i] })), rating: t.rating ?? null, slope: t.slope ?? null };
      };
      const tees = c.tees.map((t) => card(t, c.par));
      for (const v of c.variants ?? []) {
        const base = c.tees.find((t) => t.tee === v.base);
        if (!base) throw new Error(`${c.name}: no ${v.base} tee for ${v.tee}.`);
        tees.push(card({ ...base, tee: v.tee, rating: v.rating, slope: v.slope }, v.par));
      }
      if (new Set(tees.map((t) => t.tee)).size !== tees.length) throw new Error(`${c.name}: two tees share a name.`);
      return { name: c.name, place: c.place, tees };
    }),
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const out = convert(readFileSync(process.argv[2], 'utf8'));
  process.stderr.write(`Courses: ${out.courses.length}; tees: ${out.courses.reduce((a, c) => a + c.tees.length, 0)}\n`);
  process.stdout.write(JSON.stringify(out));
}
