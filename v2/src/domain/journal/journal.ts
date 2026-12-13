// Private round journal (spec §7.5): plain text the golfer writes about a hole or the round. Only its writer ever
// reads it; a visible scorecard never makes the journal visible. Turning notes into scores (AI) is a separate,
// flagged feature; these notes change nothing on the card.
export const NOTE_MAX = 2000;

export interface NoteLocation { lat: number; lng: number; accuracyM: number; capturedAt: string }

export interface JournalNote { id: string; roundId: string; holeId: string | null; text: string; createdAt: string; updatedAt: string; location?: NoteLocation | null }

/** Plain text only: control characters out (line breaks kept), at most two blank lines in a row, capped. */
export function cleanNote(s: string): string {
  return s.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, NOTE_MAX);
}

export function upsertNote(list: readonly JournalNote[], n: JournalNote): JournalNote[] {
  const text = cleanNote(n.text);
  if (!text) return list.filter((x) => x.id !== n.id); // emptying a note removes it
  const old = list.find((x) => x.id === n.id);
  const next = { ...n, text, createdAt: old?.createdAt ?? n.createdAt, ...(old?.location ? { location: old.location } : {}) };
  return old ? list.map((x) => (x.id === n.id ? next : x)) : [...list, next];
}

/** By hole in playing order, round notes (no hole) first; within a hole oldest first. */
export function notesByHole(list: readonly JournalNote[], holeOrder: readonly string[]): Array<{ holeId: string | null; notes: JournalNote[] }> {
  const keys = [null, ...holeOrder];
  return keys.map((h) => ({ holeId: h, notes: list.filter((x) => x.holeId === h).sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1)) })).filter((g) => g.notes.length);
}
