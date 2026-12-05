// Scan the paper card: a photo goes to the AI service, which only reads it. What comes back is sorted by the rules in
// src/domain/scan/scan.ts, and anything kept is saved through the round's own score commands, as this golfer.
// The entry point shows only when the server says scan is on for this golfer; the server checks again on every request.
import { useRef, useState } from 'react';
import { newId, nowIso, useLoad } from '../app/backend';
import { cardPhoto, useAi } from '../data/ai';
import type { RoundCommand } from '../data/backend';
import { canWrite, type Round } from '../domain/round/round';
import { planScan, readText, scanSummary, type ScanItem, type ScanPlan, type ScanResult } from '../domain/scan/scan';
import { Sheet } from './ui';

type Phase =
  | { k: 'idle' }
  | { k: 'reading' }
  | { k: 'error'; text: string }
  | { k: 'done'; plan: ScanPlan; res: ScanResult; saved: ScanItem[]; undone: boolean; kept: string[] };

const keyOf = (x: { pid: string; holeId: string }) => `${x.pid}|${x.holeId}`;
const cmd = (pid: string, holeId: string, gross: number | null): RoundCommand => ({ type: 'score', requestId: newId(), participantId: pid, holeId, patch: { gross }, at: nowIso() });

export function ScanCard({ r, meId, send }: { r: Round; meId: string; send: (c: RoundCommand) => Promise<boolean> }) {
  const ai = useAi();
  const [tick, setTick] = useState(0);
  const st = useLoad(async () => (ai ? (await ai.status())?.scan ?? null : null), [ai, tick]);
  const file = useRef<HTMLInputElement>(null);
  const latest = useRef(r);
  latest.current = r;
  const [phase, setPhase] = useState<Phase>({ k: 'idle' });
  const [ticked, setTicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  const writable = r.participants.some((p) => p.kind !== 'ghost' && canWrite(r, meId, p.id));
  if (!ai || !st.data?.on || r.status !== 'in_progress' || !writable) return null;
  const left = st.data.left;

  const read = async (f: File) => {
    setPhase({ k: 'reading' });
    try {
      const res = await ai.scan(r.id, await cardPhoto(f));
      const plan = planScan(latest.current, meId, res);
      const saved: ScanItem[] = [];
      for (const x of plan.auto) if (await send(cmd(x.pid, x.holeId, x.gross))) saved.push(x);
      setTicked(plan.review.filter((x) => x.preselect).map(keyOf));
      setPhase({ k: 'done', plan, res, saved, undone: false, kept: [] });
    } catch (e) { setPhase({ k: 'error', text: (e as Error).message }); }
    finally { setTick((n) => n + 1); }
  };

  const undo = async () => {
    if (phase.k !== 'done') return;
    setBusy(true);
    // Only holes still holding the scanned number go back; a score changed by hand since then stays.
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

  return (
    <>
      <div className="card">
        <button className="btn quiet" disabled={phase.k === 'reading' || left <= 0} onClick={() => file.current?.click()}>
          {phase.k === 'reading' ? 'Reading the card…' : 'Scan the paper card'}
        </button>
        <input ref={file} type="file" accept="image/*" hidden aria-label="Photo of the paper card"
          onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void read(f); }} />
        {phase.k === 'reading'
          ? <p className="small muted" role="status" aria-busy="true">This can take up to a minute.</p>
          : <p className="small muted">Take a photo of the whole card. Your own scores are filled in; anything else is shown for you to check first. {left > 0 ? `${left} ${left === 1 ? 'scan' : 'scans'} left today.` : 'No scans left today.'}</p>}
        {phase.k === 'error' && <p className="problem" role="status">{phase.text}</p>}
      </div>
      {phase.k === 'done' && (
        <Sheet title="From the paper card" onClose={() => setPhase({ k: 'idle' })}>
          {scanSummary(phase.plan, phase.res).map((l) => <p key={l} className="small">{l}</p>)}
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
          {phase.res.unmatched.length > 0 && <p className="small muted">On the card but not in this round: {phase.res.unmatched.join(', ')}.</p>}
          <p className="small muted">Check the card before you finish the round. The photo is not saved.</p>
        </Sheet>
      )}
    </>
  );
}
