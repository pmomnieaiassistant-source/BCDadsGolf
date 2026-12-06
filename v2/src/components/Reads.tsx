// What the AI read (from a photo of the card, or from scores said out loud), applied by the rules in
// src/domain/scan/scan.ts: your own clear, empty holes are saved at once with Undo; anything else is shown to tick
// first. Everything is saved through the round's own score commands, as this golfer.
import { useRef, useState } from 'react';
import { newId, nowIso } from '../app/backend';
import type { RoundCommand } from '../data/backend';
import type { Round } from '../domain/round/round';
import { planScan, readText, scanSummary, type ScanItem, type ScanPlan, type ScanResult } from '../domain/scan/scan';
import { Sheet } from './ui';

export type ReadsPhase =
  | { k: 'idle' }
  | { k: 'reading' }
  | { k: 'error'; text: string }
  | { k: 'done'; plan: ScanPlan; res: ScanResult; saved: ScanItem[]; undone: boolean; kept: string[] };

const keyOf = (x: { pid: string; holeId: string }) => `${x.pid}|${x.holeId}`;
const cmd = (pid: string, holeId: string, gross: number | null): RoundCommand => ({ type: 'score', requestId: newId(), participantId: pid, holeId, patch: { gross }, at: nowIso() });

export function useReads(r: Round, meId: string, send: (c: RoundCommand) => Promise<boolean>) {
  const latest = useRef(r);
  latest.current = r;
  const [phase, setPhase] = useState<ReadsPhase>({ k: 'idle' });
  const [ticked, setTicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  const run = async (get: () => Promise<ScanResult>) => {
    setPhase({ k: 'reading' });
    try {
      const res = await get();
      const plan = planScan(latest.current, meId, res);
      const saved: ScanItem[] = [];
      for (const x of plan.auto) if (await send(cmd(x.pid, x.holeId, x.gross))) saved.push(x);
      setTicked(plan.review.filter((x) => x.preselect).map(keyOf));
      setPhase({ k: 'done', plan, res, saved, undone: false, kept: [] });
      return true;
    } catch (e) { setPhase({ k: 'error', text: (e as Error).message }); return false; }
  };

  const undo = async () => {
    if (phase.k !== 'done') return;
    setBusy(true);
    // Only holes still holding the number read go back; a score changed by hand since then stays.
    for (const x of phase.saved) if (latest.current.scores[x.pid]?.[x.holeId]?.gross === x.gross) await send(cmd(x.pid, x.holeId, x.was));
    setPhase({ ...phase, undone: true });
    setBusy(false);
  };

  const keep = async () => {
    if (phase.k !== 'done') return;
    setBusy(true);
    const kept = [...phase.kept];
    for (const x of phase.plan.review) if (ticked.includes(keyOf(x)) && !kept.includes(keyOf(x)) && (await send(cmd(x.pid, x.holeId, x.gross)))) kept.push(keyOf(x));
    setPhase({ ...phase, kept });
    setTicked([]);
    setBusy(false);
  };

  const names = (xs: ScanItem[]) => [...new Set(xs.map((x) => x.pid))].map((pid) => ({ pid, name: xs.find((x) => x.pid === pid)!.name, items: xs.filter((x) => x.pid === pid) }));

  /** The result, in a sheet: what was saved (with Undo), what needs a tick, and what could not be matched. */
  const sheet = (o: { title: string; unmatched: string; foot: string; summary?: (plan: ScanPlan, res: ScanResult) => string[] }) => phase.k !== 'done' ? null : (
    <Sheet title={o.title} onClose={() => setPhase({ k: 'idle' })}>
      {(o.summary ?? scanSummary)(phase.plan, phase.res).map((l) => <p key={l} className="small">{l}</p>)}
      {phase.saved.length > 0 && (
        <div className="card">
          <p className="label">Saved on your card (hole: score)</p>
          <p className="small num">{phase.saved.map((x) => `${x.hole}: ${x.gross}`).join(' · ')}</p>
          {phase.undone ? <p className="small muted">Undone.</p> : <button className="btn quiet" disabled={busy} onClick={() => void undo()}>Undo</button>}
        </div>
      )}
      {phase.plan.review.length > 0 && (
        <div className="card">
          <p className="label">Check before saving</p>
          {names(phase.plan.review).map((g) => (
            <div key={g.pid}>
              <p className="small" style={{ fontWeight: 600, margin: '8px 0 2px' }}>{g.name}</p>
              {(g.items as typeof phase.plan.review).map((x) => {
                const k = keyOf(x);
                return phase.kept.includes(k)
                  ? <p key={k} className="small muted">{readText(x)}, saved</p>
                  : <label key={k} className="check"><input type="checkbox" checked={ticked.includes(k)} onChange={(e) => setTicked((s) => (e.target.checked ? [...s, k] : s.filter((y) => y !== k)))} />{readText(x)}</label>;
              })}
            </div>
          ))}
          {phase.kept.length < phase.plan.review.length && (
            <button className="btn" disabled={busy || ticked.length === 0} onClick={() => void keep()}>Save ticked ({ticked.length})</button>
          )}
        </div>
      )}
      {phase.res.unmatched.length > 0 && <p className="small muted">{o.unmatched} {phase.res.unmatched.join(', ')}.</p>}
      <p className="small muted">{o.foot}</p>
    </Sheet>
  );

  return { phase, run, sheet, reset: () => setPhase({ k: 'idle' }) };
}
