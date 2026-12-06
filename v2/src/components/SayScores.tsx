// Say the scores: speak (or type) "I made a five, Gus had a bogey, Bob par", and the AI service turns the words into
// scores. The rules in src/domain/scan/scan.ts decide what is saved at once (your own clear, empty holes, with Undo)
// and what is shown to tick first. Shows only when the server says it is on for this golfer.
import { useState } from 'react';
import { useLoad } from '../app/backend';
import { useAi } from '../data/ai';
import type { RoundCommand } from '../data/backend';
import type { HoleSpec } from '../domain/golf/types';
import { canWrite, type Round } from '../domain/round/round';
import { scanSummary, type ScanPlan, type ScanResult } from '../domain/scan/scan';
import { useReads } from './Reads';
import { joinSaid, SpeakButton } from './Speech';
import { Sheet } from './ui';

const MAX = 600;
const summary = (plan: ScanPlan, res: ScanResult) => {
  const lines = scanSummary(plan, { ...res, unreadable: 0 }).filter((l) => !l.startsWith('No scores could be read'));
  return lines.length ? lines.map((l) => l.replace('the card', 'what you said')) : ['No scores were heard in that. Try “I made a five, Gus a four”.'];
};

export function SayScores({ r, meId, hole, send }: { r: Round; meId: string; hole: HoleSpec; send: (c: RoundCommand) => Promise<boolean> }) {
  const ai = useAi();
  const [tick, setTick] = useState(0);
  const st = useLoad(async () => (ai ? (await ai.status())?.voice ?? null : null), [ai, tick]);
  const reads = useReads(r, meId, send);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const writable = r.participants.some((p) => p.kind !== 'ghost' && canWrite(r, meId, p.id));
  if (!ai || !st.data?.on || r.status !== 'in_progress' || !writable) return null;
  const left = st.data.left;
  const go = async () => {
    if (await reads.run(() => ai.voice(r.id, hole.number, text.trim()))) { setOpen(false); setText(''); }
    setTick((n) => n + 1);
  };
  return (
    <>
      <button className="btn quiet block" disabled={left <= 0} onClick={() => { reads.reset(); setOpen(true); }}>
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" style={{ verticalAlign: '-3px', marginRight: 6 }}><path d="M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
        Say the scores
      </button>
      {open && (
        <Sheet title={`Say the scores · hole ${hole.number}`} onClose={() => setOpen(false)}>
          <p className="small muted">Say it like you would to your group: “I made a five, Gus had a bogey, Bob par.” Name another hole to fill that one instead.</p>
          <SpeakButton onText={(t) => setText((was) => joinSaid(was, t).slice(0, MAX))} />
          <label className="field"><span>What you said (change it if it misheard)</span>
            <textarea rows={3} value={text} maxLength={MAX} onChange={(e) => setText(e.target.value)} placeholder="Type, or use the keyboard’s microphone" />
          </label>
          <div className="btns">
            <button className="btn primary" disabled={!text.trim() || reads.phase.k === 'reading'} onClick={() => void go()}>{reads.phase.k === 'reading' ? 'Working it out…' : 'Fill in the scores'}</button>
          </div>
          {reads.phase.k === 'error' && <p className="problem" role="status">{reads.phase.text}</p>}
          <p className="small muted">{left} left today. What you say is turned into text by your phone, then read by the club’s AI service; it is not kept.</p>
        </Sheet>
      )}
      {reads.sheet({ title: 'From what you said', unmatched: 'Not in this round:', foot: 'Check the card before you finish the round.', summary })}
    </>
  );
}
