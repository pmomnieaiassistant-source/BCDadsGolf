// Scorecard scan: what to do with the scores the AI read from a photo of the paper card. The AI only reads; these
// rules decide, and the app then saves through the round's own score commands, as the golfer, so a scan can never
// do more than the golfer could do by hand.
//   - Your own empty holes, read clearly: saved straight away, with Undo.
//   - Anyone else's card, an unclear read, or a read that would replace a score already entered: shown to confirm.
//   - A read that matches what is already entered: nothing to do.
//   - A card you cannot change, or a round that is not in progress: never offered.
import { canWrite, type Round } from '../round/round';

export interface ScanRead { pid: string; holeId: string; hole: number; gross: number; sure: boolean }
export interface ScanResult { reads: ScanRead[]; unmatched: string[]; unreadable: number; dropped: number }

export type ReviewWhy = 'other' | 'unsure' | 'replaces';
export interface ScanItem extends ScanRead { name: string; was: number | null }
export interface ReviewItem extends ScanItem { why: ReviewWhy; /** ticked to begin with: only a clear read of an empty hole */ preselect: boolean }
export interface ScanPlan { auto: ScanItem[]; review: ReviewItem[]; same: number; blocked: number }

export function planScan(r: Round, actor: string, res: ScanResult): ScanPlan {
  const plan: ScanPlan = { auto: [], review: [], same: 0, blocked: 0 };
  const order = (x: ScanRead) => r.participants.findIndex((p) => p.id === x.pid) * 1000 + r.holes.findIndex((h) => h.id === x.holeId);
  for (const read of [...res.reads].sort((a, b) => order(a) - order(b))) {
    const p = r.participants.find((x) => x.id === read.pid);
    if (r.status !== 'in_progress' || !p || p.kind === 'ghost' || !r.holes.some((h) => h.id === read.holeId) || !canWrite(r, actor, p.id)) { plan.blocked++; continue; }
    const was = r.scores[p.id]?.[read.holeId]?.gross ?? null;
    if (was === read.gross) { plan.same++; continue; }
    const item: ScanItem = { ...read, name: p.name, was };
    if (p.memberId === actor && read.sure && was === null) { plan.auto.push(item); continue; }
    const why: ReviewWhy = was !== null ? 'replaces' : !read.sure ? 'unsure' : 'other';
    plan.review.push({ ...item, why, preselect: why === 'other' });
  }
  return plan;
}

/** One line for a read, in plain words ("Hole 7: 5, replaces 6"). */
export function readText(x: ScanItem & { why?: ReviewWhy }): string {
  const tail = x.was !== null ? `, replaces ${x.was}` : x.why === 'unsure' ? ', hard to read' : '';
  return `Hole ${x.hole}: ${x.gross}${tail}`;
}

/** A short summary of what happened. */
export function scanSummary(plan: ScanPlan, res: ScanResult): string[] {
  const out: string[] = [];
  const n = (k: number, one: string, many: string) => `${k} ${k === 1 ? one : many}`;
  if (plan.auto.length) out.push(`Saved ${n(plan.auto.length, 'hole', 'holes')} of your card.`);
  if (plan.review.length) out.push(`${n(plan.review.length, 'score needs', 'scores need')} a look before saving.`);
  if (plan.same) out.push(`${n(plan.same, 'score already matches', 'scores already match')} the card.`);
  if (res.unreadable) out.push(`${n(res.unreadable, 'box was', 'boxes were')} blank or could not be read.`);
  if (plan.blocked) out.push(`${n(plan.blocked, 'score is', 'scores are')} on a card you cannot change.`);
  if (!out.length) out.push('No scores could be read from that photo. Try again with the whole card in view and good light.');
  return out;
}
