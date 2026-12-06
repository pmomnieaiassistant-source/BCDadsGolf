// Scan the paper card: a photo goes to the AI service, which only reads it. What comes back is sorted by the rules in
// src/domain/scan/scan.ts, and anything kept is saved through the round's own score commands, as this golfer.
// The entry point shows only when the server says scan is on for this golfer; the server checks again on every request.
import { useRef, useState } from 'react';
import { useLoad } from '../app/backend';
import { cardPhoto, useAi } from '../data/ai';
import type { RoundCommand } from '../data/backend';
import { canWrite, type Round } from '../domain/round/round';
import { useReads } from './Reads';

export function ScanCard({ r, meId, send }: { r: Round; meId: string; send: (c: RoundCommand) => Promise<boolean> }) {
  const ai = useAi();
  const [tick, setTick] = useState(0);
  const st = useLoad(async () => (ai ? (await ai.status())?.scan ?? null : null), [ai, tick]);
  const file = useRef<HTMLInputElement>(null);
  const reads = useReads(r, meId, send);
  const phase = reads.phase;

  const writable = r.participants.some((p) => p.kind !== 'ghost' && canWrite(r, meId, p.id));
  if (!ai || !st.data?.on || r.status !== 'in_progress' || !writable) return null;
  const left = st.data.left;
  const read = async (f: File) => { await reads.run(async () => ai.scan(r.id, await cardPhoto(f))); setTick((n) => n + 1); };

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
      {reads.sheet({ title: 'From the paper card', unmatched: 'On the card but not in this round:', foot: 'Check the card before you finish the round. The photo is not saved.' })}
    </>
  );
}
