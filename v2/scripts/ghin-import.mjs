// Turns a GHIN export CSV (format in data/rounds/README.md) into what the database import needs:
//   rounds: one press.save_import() payload per round (an adjusted total, from the handicap service, with its GHIN id)
//   index:  the handicap index going into each round, one entry per change, oldest first
// Ids are made from the GHIN id, so running the import again changes nothing.
// Usage: node v2/scripts/ghin-import.mjs data/rounds/paul-ghin.csv > out.json   (prints counts only on stderr)
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

/** A stable id for a GHIN round (UUID-shaped, version 5 style, from the source and its reference). */
export function roundId(ref) {
  const h = createHash('sha256').update(`press-import:ghin:${ref}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-${((parseInt(h[16], 16) & 3) | 8).toString(16)}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

function parseCsv(text) {
  const [head, ...lines] = text.trim().split(/\r?\n/);
  const cols = head.split(',');
  return lines.filter(Boolean).map((l, n) => {
    const cells = l.split(',');
    if (cells.length !== cols.length) throw new Error(`Line ${n + 2}: expected ${cols.length} columns, found ${cells.length}.`);
    return Object.fromEntries(cols.map((c, i) => [c, cells[i].trim()]));
  });
}

const SIDE = { front: 'front nine', back: 'back nine', all: '' };

export function convert(text) {
  const rows = parseCsv(text);
  const rounds = rows.map((r, n) => {
    const line = `Line ${n + 2}`;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(r.played_on)) throw new Error(`${line}: bad date.`);
    const holes = Number(r.holes), played = Number(r.holes_played), total = Number(r.gross), index = Number(r.index_before);
    if (holes !== 9 && holes !== 18) throw new Error(`${line}: a round is 9 or 18 holes.`);
    if (!Number.isInteger(total) || total < (holes === 9 ? 20 : 40) || total > (holes === 9 ? 120 : 220)) throw new Error(`${line}: total out of range.`);
    if (!(index >= -10 && index <= 54)) throw new Error(`${line}: index out of range.`);
    if (r.source !== 'ghin' || !/^\d{1,20}$/.test(r.source_ref)) throw new Error(`${line}: needs a GHIN id.`);
    const note = ['GHIN', SIDE[r.side] ?? '', played < holes ? `${played} of ${holes} holes played` : ''].filter(Boolean).join(' · ');
    return {
      id: roundId(r.source_ref), playDate: r.played_on, courseName: r.course.slice(0, 80), teeName: r.tees ? r.tees.slice(0, 30) : null,
      holesCount: holes, kind: 'total', total, totalKind: 'adjusted', indexAtPlay: index,
      source: 'handicap_service', sourceNote: note.slice(0, 80), sourceRef: r.source_ref,
    };
  }).sort((a, b) => a.playDate.localeCompare(b.playDate) || a.sourceRef.localeCompare(b.sourceRef));
  if (new Set(rounds.map((r) => r.sourceRef)).size !== rounds.length) throw new Error('The same GHIN round appears twice.');
  const index = [];
  for (const r of rounds) if (!index.length || index[index.length - 1].index !== r.indexAtPlay) index.push({ index: r.indexAtPlay, effectiveOn: r.playDate });
  return { rounds, index };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const out = convert(readFileSync(process.argv[2], 'utf8'));
  process.stderr.write(`Rounds: ${out.rounds.length} (${out.rounds[0]?.playDate} to ${out.rounds.at(-1)?.playDate}); index changes: ${out.index.length}\n`);
  process.stdout.write(JSON.stringify(out));
}
