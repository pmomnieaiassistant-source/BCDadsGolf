// The hole last opened in each round, on this phone, so notes and reopened screens go back to where the golfer was.
// Only a hole number per round id; kept for this app session (and across a reload while the app stays open), never sent.
const opened = new Map<string, number>();
const key = (roundId: string) => `press.hole.${roundId}`;

export function rememberHole(roundId: string, hole: number): void {
  opened.set(roundId, hole);
  try { sessionStorage.setItem(key(roundId), String(hole)); } catch { /* storage blocked: memory is enough */ }
}

export function rememberedHole(roundId: string): number | null {
  const n = opened.get(roundId);
  if (n != null) return n;
  try { const v = Number(sessionStorage.getItem(key(roundId))); return Number.isInteger(v) && v > 0 ? v : null; } catch { return null; }
}
