// Round history (spec §7.4, §15): rounds imported from outside the app, and the personal stats over them and app
// rounds. Rules that keep the numbers honest:
// - complete 18s and complete 9s are counted and averaged separately; partial rounds are listed, never averaged;
// - an adjusted gross (e.g. from a handicap service) is not actual strokes: it is labelled and kept out of the
//   averages and bests;
// - putts, fairways and greens are shown with how many holes they cover; a round without them is unknown, not zero;
// - a total-only round counts in history but has no hole scores, so it is never used for ghosts or matches.
import type { HoleSpec } from '../golf/types';
import { isIndex } from '../golf/handicap';
import { summarize } from '../golf/scores';
import type { Round } from '../round/round';

export type ImportSource = 'paper' | 'other_app' | 'handicap_service' | 'memory';
export const SOURCE_LABEL: Record<ImportSource, string> = {
  paper: 'Paper scorecard', other_app: 'Another golf app', handicap_service: 'Handicap record', memory: 'From memory',
};

export interface ImportDraft {
  id: string; // made on the phone; saving twice keeps one round
  playDate: string; // YYYY-MM-DD
  courseName: string;
  teeName: string | null;
  layoutId: string | null; // the library card, when hole scores are entered
  holesCount: 9 | 18;
  kind: 'holes' | 'total';
  holes: HoleSpec[] | null; // the card the hole scores belong to (kind 'holes')
  gross: Record<string, number> | null; // hole id -> strokes (kind 'holes')
  total: number | null; // kind 'total'
  totalKind: 'gross' | 'adjusted'; // adjusted gross is labelled as such and kept out of averages
  indexAtPlay: number | null;
  source: ImportSource;
  sourceNote: string; // plain words, e.g. "Club comp card"
  sourceRef: string | null; // the round's id in the other app or record, for spotting duplicates
}

export interface ImportedRound extends ImportDraft { savedAt: string; scoreTotal: number; complete: boolean }

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const clean = (s: string, max: number) => s.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

export function validDate(s: string, today: string): string | null {
  if (!DATE.test(s) || Number.isNaN(Date.parse(`${s}T12:00:00Z`)) || new Date(`${s}T12:00:00Z`).toISOString().slice(0, 10) !== s) return 'Give the date the round was played.';
  if (s > today) return 'The date cannot be in the future.';
  if (s < '1950-01-01') return 'That date looks wrong.';
  return null;
}

/** Problems with an import, in plain words (empty when it can be saved). Missing values are flagged, never filled in. */
export function checkImport(d: ImportDraft, today: string): Array<{ field: string; message: string }> {
  const p: Array<{ field: string; message: string }> = [];
  const dateProblem = validDate(d.playDate, today);
  if (dateProblem) p.push({ field: 'playDate', message: dateProblem });
  if (!clean(d.courseName, 80)) p.push({ field: 'courseName', message: 'Which course was it?' });
  if (d.holesCount !== 9 && d.holesCount !== 18) p.push({ field: 'holesCount', message: 'A round is 9 or 18 holes.' });
  if (d.indexAtPlay !== null && !isIndex(d.indexAtPlay)) p.push({ field: 'indexAtPlay', message: 'A handicap index is from +10 to 54.' });
  if (clean(d.sourceNote, 80).length === 0 && d.source !== 'memory') p.push({ field: 'sourceNote', message: 'Say where the score comes from (for example "club card").' });
  if (d.kind === 'holes') {
    if (!d.holes || d.holes.length !== d.holesCount || !d.layoutId) p.push({ field: 'holes', message: 'Pick the course and tees from the library to enter hole by hole.' });
    else {
      const g = d.gross ?? {};
      const entered = d.holes.filter((h) => g[h.id] != null);
      if (!entered.length) p.push({ field: 'gross', message: 'Enter at least one hole score.' });
      for (const h of d.holes) {
        const v = g[h.id];
        if (v != null && !(Number.isInteger(v) && v >= 1 && v <= 20)) p.push({ field: `gross.${h.id}`, message: `Hole ${h.number}: a score is 1 to 20.` });
      }
      for (const k of Object.keys(g)) if (!d.holes.some((h) => h.id === k)) p.push({ field: 'gross', message: 'A score is for a hole that is not on this card.' });
      if (d.totalKind !== 'gross') p.push({ field: 'totalKind', message: 'Hole scores are the strokes taken.' });
    }
  } else {
    const t = d.total;
    const [lo, hi] = d.holesCount === 9 ? [20, 120] : [40, 220];
    if (t == null || !Number.isInteger(t)) p.push({ field: 'total', message: 'Enter the total score.' });
    else if (t < lo || t > hi) p.push({ field: 'total', message: `A ${d.holesCount}-hole total is from ${lo} to ${hi}.` });
  }
  return p;
}

export function finishImport(d: ImportDraft, savedAt: string): ImportedRound {
  const base: ImportDraft = { ...d, courseName: clean(d.courseName, 80), teeName: d.teeName ? clean(d.teeName, 30) || null : null, sourceNote: clean(d.sourceNote, 80), sourceRef: d.sourceRef ? clean(d.sourceRef, 80) || null : null };
  if (d.kind === 'holes') {
    const g = d.gross ?? {};
    const vals = (d.holes ?? []).map((h) => g[h.id]).filter((v): v is number => v != null);
    return { ...base, total: null, savedAt, scoreTotal: vals.reduce((a, b) => a + b, 0), complete: vals.length === d.holesCount };
  }
  return { ...base, holes: null, gross: null, layoutId: null, savedAt, scoreTotal: d.total!, complete: true };
}

/** Same round already saved? 'same': it came from the same record (same source and reference). 'maybe': same day, course and score. */
export function duplicateOf(d: ImportDraft, existing: readonly ImportedRound[]): { kind: 'same' | 'maybe'; id: string } | null {
  if (d.sourceRef) {
    const s = existing.find((x) => x.id !== d.id && x.source === d.source && x.sourceRef && x.sourceRef.toLowerCase() === clean(d.sourceRef!, 80).toLowerCase());
    if (s) return { kind: 'same', id: s.id };
  }
  const total = d.kind === 'total' ? d.total : Object.values(d.gross ?? {}).reduce((a, b) => a + b, 0);
  const m = existing.find((x) => x.id !== d.id && x.playDate === d.playDate && x.courseName.toLowerCase() === clean(d.courseName, 80).toLowerCase() && x.scoreTotal === total);
  return m ? { kind: 'maybe', id: m.id } : null;
}

// ------------------------------------------------------------------ one list of everything played

export interface HistoryItem {
  id: string; playDate: string; courseName: string; teeName: string | null;
  holesCount: number; played: number; complete: boolean;
  gross: number | null; // actual strokes over the holes played (null for an adjusted-only total)
  adjusted: number | null; // an adjusted gross, labelled, never averaged
  toPar: number | null;
  putts: { total: number; holes: number }; fairways: { hit: number; chances: number }; gir: { hit: number; known: number };
  source: 'app' | ImportSource; holeScores: boolean; href: string | null;
}

/** The member's own line in an app round, or null when they did not play in it. */
export function fromRound(r: Round, memberId: string): HistoryItem | null {
  const p = r.participants.find((x) => x.kind === 'member' && x.memberId === memberId);
  if (!p || r.status === 'abandoned') return null;
  const s = summarize(r.holes, r.scores[p.id] ?? {}, r.unresolved ?? []);
  if (!s.played) return null;
  return {
    id: r.id, playDate: r.playDate, courseName: r.layout.courseName, teeName: r.layout.tee?.name ?? null, holesCount: r.holes.length, played: s.played,
    complete: s.complete && r.status === 'finished', gross: s.gross, adjusted: null, toPar: s.toPar, putts: s.putts, fairways: s.fairways, gir: s.gir,
    source: 'app', holeScores: true, href: `#/play/round/${r.id}/card`,
  };
}

export function fromImport(x: ImportedRound): HistoryItem {
  const none = { putts: { total: 0, holes: 0 }, fairways: { hit: 0, chances: 0 }, gir: { hit: 0, known: 0 } };
  if (x.kind === 'holes' && x.holes) {
    const g = x.gross ?? {};
    const played = x.holes.filter((h) => g[h.id] != null);
    const par = played.reduce((a, h) => a + h.par, 0);
    // Hole scores from a handicap service can be adjusted (capped per hole): labelled so, and kept out of averages.
    const adj = x.totalKind === 'adjusted';
    return { id: x.id, playDate: x.playDate, courseName: x.courseName, teeName: x.teeName, holesCount: x.holesCount, played: played.length, complete: x.complete, gross: adj ? null : x.scoreTotal, adjusted: adj ? x.scoreTotal : null, toPar: played.length ? x.scoreTotal - par : null, ...none, source: x.source, holeScores: true, href: `#/home/history/${x.id}` };
  }
  const adj = x.totalKind === 'adjusted';
  return { id: x.id, playDate: x.playDate, courseName: x.courseName, teeName: x.teeName, holesCount: x.holesCount, played: x.holesCount, complete: true, gross: adj ? null : x.scoreTotal, adjusted: adj ? x.scoreTotal : null, toPar: null, ...none, source: x.source, holeScores: false, href: `#/home/history/${x.id}` };
}

export interface StatLine { rounds: number; average: number | null; best: { gross: number; id: string; playDate: string; courseName: string } | null }
export interface PersonalStats {
  eighteen: StatLine; nine: StatLine;
  partial: number; adjustedOnly: number;
  putts: { perHole: number | null; holes: number };
  fairways: { pct: number | null; chances: number };
  gir: { pct: number | null; known: number };
}

const line = (xs: HistoryItem[]): StatLine => {
  const real = xs.filter((x) => x.gross !== null);
  if (!real.length) return { rounds: xs.length, average: null, best: null };
  const best = real.reduce((a, b) => (b.gross! < a.gross! || (b.gross === a.gross && b.playDate > a.playDate) ? b : a));
  return { rounds: xs.length, average: Math.round((real.reduce((a, x) => a + x.gross!, 0) / real.length) * 10) / 10, best: { gross: best.gross!, id: best.id, playDate: best.playDate, courseName: best.courseName } };
};

export function personalStats(items: readonly HistoryItem[]): PersonalStats {
  const complete = items.filter((x) => x.complete);
  let pt = 0, ph = 0, fh = 0, fc = 0, gh = 0, gk = 0;
  for (const x of items) { pt += x.putts.total; ph += x.putts.holes; fh += x.fairways.hit; fc += x.fairways.chances; gh += x.gir.hit; gk += x.gir.known; }
  const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : null);
  return {
    eighteen: line(complete.filter((x) => x.holesCount === 18)), nine: line(complete.filter((x) => x.holesCount === 9)),
    partial: items.filter((x) => !x.complete).length, adjustedOnly: items.filter((x) => x.gross === null && x.adjusted !== null).length,
    putts: { perHole: ph ? Math.round((pt / ph) * 100) / 100 : null, holes: ph },
    fairways: { pct: pct(fh, fc), chances: fc }, gir: { pct: pct(gh, gk), known: gk },
  };
}

export function filterHistory(items: readonly HistoryItem[], f: { year?: string; course?: string }) {
  return items.filter((x) => (!f.year || x.playDate.startsWith(f.year)) && (!f.course || x.courseName === f.course))
    .sort((a, b) => (a.playDate < b.playDate ? 1 : a.playDate > b.playDate ? -1 : 0));
}

// ------------------------------------------------------------------ handicap index over time

export interface IndexEntry { index: number; effectiveOn: string; source: 'self' | 'admin' | 'import'; recordedAt: string }

/** Newest first; on the same date the later record wins. */
export function indexTimeline(xs: readonly IndexEntry[]): IndexEntry[] {
  return [...xs].sort((a, b) => (a.effectiveOn !== b.effectiveOn ? (a.effectiveOn < b.effectiveOn ? 1 : -1) : a.recordedAt < b.recordedAt ? 1 : -1));
}
