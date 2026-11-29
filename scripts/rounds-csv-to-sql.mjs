// Turns a past-rounds CSV (see data/rounds/README.md) into the VALUES rows of a migration that loads them.
//   node scripts/rounds-csv-to-sql.mjs data/rounds/paul-ghin.csv
// Prints SQL rows to paste into a new migration. Lists in the CSV are space separated, '-' for unknown.
import fs from 'node:fs';

export function parseCsv(text) {
  const lines = text.trim().split(/\r?\n/);
  const head = lines.shift().split(',');
  return lines.map((l) => {
    const cells = []; let cur = '', quoted = false;
    for (let i = 0; i < l.length; i++) {
      const ch = l[i];
      if (quoted) { if (ch === '"' && l[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') quoted = false; else cur += ch; }
      else if (ch === '"') quoted = true; else if (ch === ',') { cells.push(cur); cur = ''; } else cur += ch;
    }
    cells.push(cur);
    return Object.fromEntries(head.map((h, i) => [h, cells[i] ?? '']));
  });
}
const lit = (s) => (s === '' || s === null || s === undefined ? 'null' : `'${String(s).replace(/'/g, "''")}'`);
const num = (s) => (s === '' ? 'null' : String(Number(s)));
const ints = (s) => (s ? `'{${s.split(' ').map((x) => (x === '-' ? 'NULL' : Number(x))).join(',')}}'::smallint[]` : 'null');
const bools = (s) => (s ? `'{${s.split(' ').map((x) => (x === 'Y' ? 't' : x === 'N' ? 'f' : 'NULL')).join(',')}}'::boolean[]` : 'null');

export function toValues(rows) {
  return rows.map((r) => `  (${[lit(r.played_on) + '::date', lit(r.course), lit(r.tees), lit(r.side), num(r.holes), num(r.holes_played), num(r.gross),
    num(r.course_rating), num(r.slope), num(r.differential), num(r.index_before), ints(r.pars), ints(r.stroke_index), ints(r.scores),
    ints(r.putts), bools(r.fairways), bools(r.greens), lit(r.source), lit(r.source_ref)].join(', ')})`).join(',\n');
}
if (process.argv[2]) console.log(toValues(parseCsv(fs.readFileSync(process.argv[2], 'utf8'))));
