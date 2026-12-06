// Two AI readings of a round, each a suggestion that changes nothing: "Read my notes" on the Notes tab (the golfer's
// own private notes, read back as the facts they wrote, each with their own words) and "Write a recap" on a finished
// round (from the scores this golfer may see; the server refuses any number not in the scores). Each shows only when
// the server says its switch is on for this golfer. The last answer is kept on this phone, so opening the tab again
// does not ask again; it is removed on sign-out.
import { useState } from 'react';
import { useLoad } from '../app/backend';
import { useAi, type NoteFact, type NotesReading, type RoundRecap } from '../data/ai';
import type { JournalNote } from '../domain/journal/journal';
import type { Round } from '../domain/round/round';
import { participantSummary } from '../domain/round/round';

export const AI_KEY = 'press2.ai';
function kept<T>(k: string): T | null { try { const s = localStorage.getItem(`${AI_KEY}:${k}`); return s ? (JSON.parse(s) as T) : null; } catch { return null; } }
function keep(k: string, v: unknown) { try { localStorage.setItem(`${AI_KEY}:${k}`, JSON.stringify(v)); } catch { /* not kept */ } }

const KIND: Record<string, string> = { strokes: 'Score', putts: 'Putts', penalty: 'Penalty', club: 'Club', lie: 'Lie', distance: 'Distance', other: 'Note' };
const left = (n: number, one: string, many: string) => (n > 0 ? `${n} ${n === 1 ? one : many} left today.` : 'None left today.');

function useTask(id: 'notes' | 'recap') {
  const ai = useAi();
  const [tick, setTick] = useState(0);
  const st = useLoad(async () => (ai ? (await ai.status())?.[id] ?? null : null), [ai, tick]);
  return { ai, st: st.data, again: () => setTick((n) => n + 1) };
}

/** Notes change: a reading of older notes says so. */
const notesStamp = (notes: JournalNote[]) => `${notes.length}:${notes.map((n) => n.updatedAt).sort().at(-1) ?? ''}`;

export function NotesReadingCard({ r, notes }: { r: Round; notes: JournalNote[] }) {
  const { ai, st, again } = useTask('notes');
  const [saved, setSaved] = useState(() => kept<{ stamp: string; a: NotesReading }>(`notes:${r.id}`));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  if (!ai || !st?.on || !notes.length) return null;
  const stale = !!saved && saved.stamp !== notesStamp(notes);
  const run = async () => {
    setBusy(true); setErr(null);
    try { const a = await ai.notes(r.id); const v = { stamp: notesStamp(notes), a }; keep(`notes:${r.id}`, v); setSaved(v); } catch (e) { setErr((e as Error).message); }
    setBusy(false); again();
  };
  const byHole = new Map<number | null, NoteFact[]>();
  for (const f of saved?.a.facts ?? []) byHole.set(f.hole, [...(byHole.get(f.hole) ?? []), f]);
  const order = [...byHole.keys()].sort((a, b) => (a ?? 99) - (b ?? 99));
  return (
    <section className="card" aria-label="Your notes, read back">
      <div className="label">Your notes, read back</div>
      {saved && <>
        <p style={{ marginTop: 4 }}>{saved.a.summary}</p>
        {order.map((h) => (
          <div key={h ?? 'round'} style={{ marginTop: 8 }}>
            <div className="small"><b>{h === null ? 'The round' : `Hole ${h}`}</b></div>
            <ul className="list">{byHole.get(h)!.map((f, i) => (
              <li key={i} style={{ padding: '4px 0' }}>
                <div>{KIND[f.kind] ?? 'Note'}: {f.value}{f.intended ? ' (what you meant to do)' : ''}{f.certainty === 'inferred' ? ' (worked out from your words)' : ''}</div>
                <div className="small muted">“{f.quote}”</div>
              </li>))}</ul>
          </div>
        ))}
        {!saved.a.facts.length && <p className="small muted">No facts to list: your notes don't say a score, club, lie or distance.</p>}
        {saved.a.questions.length > 0 && <><div className="small" style={{ marginTop: 8 }}><b>Worth checking</b></div><ul className="small" style={{ margin: '4px 0', paddingLeft: 18 }}>{saved.a.questions.map((q, i) => <li key={i}>{q}</li>)}</ul></>}
        {saved.a.dropped > 0 && <p className="small muted">{saved.a.dropped} {saved.a.dropped === 1 ? 'thing' : 'things'} the AI offered that your notes don't say {saved.a.dropped === 1 ? 'was' : 'were'} left out.</p>}
        {stale && <p className="small">Your notes have changed since this reading.</p>}
      </>}
      {err && <p className="problem" role="status">{err}</p>}
      <button className="btn quiet" disabled={busy || st.left <= 0} onClick={run}>{busy ? 'Reading your notes…' : saved ? 'Read them again' : 'Read my notes'}</button>
      <p className="small muted" style={{ marginBottom: 0 }}>{busy ? 'This can take up to a minute. ' : ''}Only your notes on this round are sent, and nothing is changed. {left(st.left, 'reading', 'readings')}</p>
    </section>
  );
}

const roundStamp = (r: Round) => r.participants.map((p) => { const s = participantSummary(r, p.id); return `${s.played}:${s.gross}`; }).join(',');

export function RecapCard({ r }: { r: Round }) {
  const { ai, st, again } = useTask('recap');
  const [saved, setSaved] = useState(() => kept<{ stamp: string; a: RoundRecap }>(`recap:${r.id}`));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  if (!ai || !st?.on || r.status !== 'finished') return null;
  const run = async () => {
    setBusy(true); setMsg(null);
    try { const a = await ai.recap(r.id); const v = { stamp: roundStamp(r), a }; keep(`recap:${r.id}`, v); setSaved(v); } catch (e) { setMsg((e as Error).message); }
    setBusy(false); again();
  };
  const share = async () => {
    const text = `${saved!.a.title}\n\n${saved!.a.text}`;
    try {
      if (navigator.share) await navigator.share({ title: saved!.a.title, text });
      else { await navigator.clipboard.writeText(text); setMsg('Copied.'); }
    } catch (e) { if ((e as Error).name !== 'AbortError') setMsg('Could not share from here. Select the text to copy it.'); }
  };
  return (
    <section className="card" style={{ marginTop: 16 }} aria-label="Recap">
      <div className="label">Recap</div>
      {saved && <>
        <div className="title" style={{ marginTop: 4 }}>{saved.a.title}</div>
        {saved.a.text.split(/\n{2,}/).map((para, i) => <p key={i} style={{ whiteSpace: 'pre-line' }}>{para}</p>)}
        {saved.stamp !== roundStamp(r) && <p className="small">Scores have changed since this recap was written.</p>}
      </>}
      {msg && <p className={msg === 'Copied.' ? 'small' : 'problem'} role="status">{msg}</p>}
      <div className="btns">
        {saved && <button className="btn primary" onClick={share}>Share</button>}
        <button className="btn quiet" disabled={busy || st.left <= 0} onClick={run}>{busy ? 'Writing…' : saved ? 'Write it again' : 'Write a recap'}</button>
      </div>
      <p className="small muted" style={{ marginBottom: 0 }}>Written by AI from the scores only, so it never makes up shots or numbers. Nothing is posted unless you share it. {left(st.left, 'recap', 'recaps')}</p>
    </section>
  );
}
