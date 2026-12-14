// The private round journal: the green pencil (the one note button, spec §5) and the Notes tab. Notes are plain
// text only the writer can read; they never change the scorecard. Writing one works with no signal.
import { useCallback, useEffect, useRef, useState, type PointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { newId, nowIso, useApi } from '../app/backend';
import { cleanNote, NOTE_MAX, notesByHole, type JournalNote } from '../domain/journal/journal';
import type { HoleSpec } from '../domain/golf/types';
import { participantSummary,type Round } from '../domain/round/round';
import { useAi,type RoundRecap } from '../data/ai';
import { Seg, Sheet } from './ui';
import { joinSaid, SpeakButton } from './Speech';
import { FLAGS } from '../app/flags';
import { NotesReadingCard } from './AiReadings';
import { JOURNAL_CHANGED,journalChanged,useJournalEntry } from './JournalEntry';
// The note button is push-to-talk; the Play tab keeps its separate gesture.

export function useJournal(roundId: string) {
  const { api } = useApi();
  const [notes, setNotes] = useState<JournalNote[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let live=true,seq=0;
    const load=()=>{const n=++seq;api.journal(roundId).then(x=>{if(live&&n===seq){setNotes(x);setErr(null);}},(e:Error)=>{if(live&&n===seq)setErr(e.message);});};
    const changed=(e:Event)=>{if((e as CustomEvent<string>).detail===roundId)load();};
    setNotes(null);load();window.addEventListener(JOURNAL_CHANGED,changed);
    return()=>{live=false;window.removeEventListener(JOURNAL_CHANGED,changed);};
  }, [api, roundId]);
  const save = async (n: JournalNote) => {
    try { setNotes(await api.saveNote(n)); setErr(null); journalChanged(roundId); return true; } catch (e) { setErr((e as Error).message); return false; }
  };
  return { notes, err, save };
}

export function NoteSheet({ r, hole, note, onSave, onClose }: { r: Round; hole: HoleSpec | null; note?: JournalNote; onSave: (n: JournalNote) => Promise<boolean>; onClose: () => void }) {
  const [text, setText] = useState(note?.text ?? '');
  const [scope, setScope] = useState<'hole' | 'round'>(note ? (note.holeId ? 'hole' : 'round') : hole ? 'hole' : 'round');
  const [busy, setBusy] = useState(false);
  const holeId = note ? note.holeId : scope === 'hole' ? hole?.id ?? null : null;
  const label = holeId ? `hole ${r.holes.find((h) => h.id === holeId)?.number}` : 'the round';
  const save = async () => {
    setBusy(true);
    const at = nowIso();
    if (await onSave({ id: note?.id ?? newId(), roundId: r.id, holeId, text: cleanNote(text), createdAt: note?.createdAt ?? at, updatedAt: at, ...(note?.location ? { location: note.location } : {}) })) onClose();
    else setBusy(false);
  };
  return (
    <Sheet title={note ? 'Edit note' : 'Note'} onClose={onClose}>
      {!note && hole && <Seg label="Note for" value={scope} onChange={setScope} options={[['hole', `Hole ${hole.number}`], ['round', 'The round']]} />}
      {note?.location&&<p className="small muted">GPS recorded · accuracy about {Math.round(note.location.accuracyM)} m</p>}
      <label className="field"><span>For {label}. Only you can read it.</span>
        <textarea rows={5} value={text} maxLength={NOTE_MAX} onChange={(e) => setText(e.target.value)} placeholder="What happened, what to remember next time" />
      </label>
      {FLAGS.dictation && <SpeakButton onText={(t) => setText((was) => joinSaid(was, t).slice(0, NOTE_MAX))} />}
      <div className="btns">
        <button className="btn primary" disabled={busy || (!note && !cleanNote(text))} onClick={save}>{note && !cleanNote(text) ? 'Remove note' : 'Save note'}</button>
        {note && <button className="btn danger" disabled={busy} onClick={() => { setText(''); void onSave({ ...note, text: '', updatedAt: nowIso() }).then((ok) => ok && onClose()); }}>Remove</button>}
      </div>
    </Sheet>
  );
}

export function NotesTab({ r }: { r: Round }) {
  const { notes, err, save } = useJournal(r.id);
  const [editing, setEditing] = useState<JournalNote | null>(null);
  const entry=useJournalEntry();
  const groups = notesByHole(notes ?? [], r.holes.map((h) => h.id));
  const holeName = (id: string | null) => (id ? `Hole ${r.holes.find((h) => h.id === id)?.number ?? '?'}` : 'The round');
  return (
    <>
      <p className="small muted">Your private notes on this round. Nobody else can read them, even when the card is shared.</p>
      {err && <p className="problem" role="alert">{err}</p>}
      {notes && !groups.length && <p className="small">No notes yet.</p>}
      {groups.map((g) => (
        <section key={g.holeId ?? 'round'} className="card">
          <div className="label">{holeName(g.holeId)}</div>
          {g.notes.map((n) => (
            <button key={n.id} className="note" onClick={() => setEditing(n)} aria-label={`Edit note: ${n.text.slice(0, 40)}`}>{n.text}</button>
          ))}
        </section>
      ))}
      <button className="btn block" onClick={() => entry.open(r,null)}>Add a note</button>
      {FLAGS.journalAI && notes && <NotesReadingCard r={r} notes={notes} />}
      {entry.sheet}
      {editing && <NoteSheet r={r} hole={null} note={editing} onSave={save} onClose={() => setEditing(null)} />}
    </>
  );
}

/** The green pencil, bottom right, on the Hole screen of a round you are playing. */
export function NoteFab({ r, hole, inline = false }: { r: Round; hole: HoleSpec; inline?: boolean }) {
  const entry=useJournalEntry();
  const held=useRef<{id:number;x:number;y:number;holeId:string;started:boolean;timer:ReturnType<typeof setTimeout>}|null>(null);
  const suppressClick=useRef(false);
  const reset=()=>{const p=held.current;held.current=null;if(p)clearTimeout(p.timer);return p;};
  useEffect(()=>()=>{if(held.current)clearTimeout(held.current.timer);},[]);
  const cancel=()=>{const p=reset();if(p){suppressClick.current=true;if(p.started)entry.cancelHold();}};
  return (
    <>
      <button type="button" className={inline?'btn quiet note-inline note-hold':'fab note-hold'} aria-label={`Write a note for hole ${hole.number}`}
        aria-description="Tap to open notes. Hold to record, release to save and update scores."
        onPointerDown={e=>{
          if(!e.isPrimary||e.button!==0||entry.active)return;
          reset();suppressClick.current=false;
          const id=e.pointerId,x=e.clientX,y=e.clientY;
          const p={id,x,y,holeId:hole.id,started:false,timer:setTimeout(()=>{
            if(held.current!==p)return;
            p.started=true;suppressClick.current=true;entry.open(r,hole,true,true);
          },350)};
          held.current=p;
          try{e.currentTarget.setPointerCapture(id);}catch{/* pointer capture is optional */}
        }}
        onPointerMove={e=>{const p=held.current;if(p&&!p.started&&p.id===e.pointerId&&Math.hypot(e.clientX-p.x,e.clientY-p.y)>10)cancel();}}
        onPointerCancel={cancel}
        onLostPointerCapture={cancel}
        onContextMenu={e=>e.preventDefault()}
        onPointerUp={e=>{
          const p=held.current;if(!p||p.id!==e.pointerId)return;
          reset();
          if(p.started){suppressClick.current=true;e.preventDefault();entry.releaseHold();}
          else if(p.holeId!==hole.id){suppressClick.current=true;e.preventDefault();}
        }}
        onClick={e=>{if(suppressClick.current&&e.detail!==0){suppressClick.current=false;e.preventDefault();return;}suppressClick.current=false;entry.open(r,hole);}}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20l1-4L16 5l3 3L8 19z M14 7l3 3" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" /></svg>
        {inline&&<span>Add note</span>}
      </button>
      {entry.sheet}
    </>
  );
}

/** Only mount for the signed-in participant's own scorecard. No note contents on shared/follow/guest cards. */
export function PrivateJournalRow({r,columns}:{r:Round;columns:(HoleSpec|null)[]}){
  const {notes,err,save}=useJournal(r.id);
  const [selected,setSelected]=useState<string|null>(null);
  const [editing,setEditing]=useState<JournalNote|null>(null);
  const close=useCallback(()=>{setSelected(null);setEditing(null);},[]);
  const entry=useJournalEntry();
  const hole=r.holes.find(h=>h.id===selected);
  if(!notes?.length&&!err)return null;
  return <>
    <tr className="sub private-journal-row"><th scope="row">Notes</th>{columns.map((h,i)=><td key={i}>{h&&notes?.some(n=>n.holeId===h.id)&&<button type="button" className="card-note-mark" aria-label={'Read private notes for hole '+h.number} onClick={()=>setSelected(h.id)}>✎</button>}</td>)}<td/></tr>
    {hole&&selected&&createPortal(<Sheet title={'Private notes · Hole '+hole.number} onClose={close}>
      {notes?.filter(n=>n.holeId===selected).map(n=><button className="note" key={n.id} onClick={()=>{setEditing(n);setSelected(null);}}>{n.text}</button>)}
      <button className="btn quiet" onClick={()=>{setSelected(null);entry.open(r,hole);}}>Add note</button>
    </Sheet>,document.body)}
    {editing&&createPortal(<NoteSheet r={r} hole={null} note={editing} onSave={save} onClose={close}/>,document.body)}
    {entry.sheet}
  </>;
}

/** Private on purpose: no share action and no reuse of the public recap cache. */
export function PrivateRoundReview({r}:{r:Round}){
  const {me}=useApi(),ai=useAi();
  const {notes,err}=useJournal(r.id);
  const [answer,setAnswer]=useState<RoundRecap|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const p=r.participants.find(p=>p.kind==='member'&&p.memberId===me.id);
  if(!p)return null;
  const sum=participantSummary(r,p.id);
  const run=async()=>{if(!ai||busy)return;setBusy(true);setError('');try{const a=await ai.recap(r.id,true);if(a.private!==true)throw Error('Private recap is not available.');setAnswer(a);}catch(e){setError((e as Error).message);}finally{setBusy(false);}};
  return <section className="card" aria-label="Private round review">
    <div className="label">Your private round review</div>
    <p className="small">{sum.played} of {sum.holes} holes scored · {sum.gross} strokes</p>
    <p className="small">Putts: {sum.putts.holes?sum.putts.total+' on '+sum.putts.holes+' holes':'Not recorded'} · Fairways: {sum.fairways.chances?sum.fairways.hit+'/'+sum.fairways.chances:'Not recorded'} · GIR: {sum.gir.known?sum.gir.hit+'/'+sum.gir.known:'Not recorded'}</p>
    {notes?.length? <details><summary>{notes.length} private observations</summary>{notesByHole(notes,r.holes.map(h=>h.id)).map(g=><div key={g.holeId??'round'}><b>{g.holeId?'Hole '+r.holes.find(h=>h.id===g.holeId)?.number:'Round'}</b>{g.notes.map(n=><p key={n.id}>{n.text}</p>)}</div>)}</details>:<p className="small muted">No private observations loaded.</p>}
    {answer&&<div><h3>{answer.title}</h3>{answer.text.split(/\n{2,}/).map((x,i)=><p key={i} style={{whiteSpace:'pre-line'}}>{x}</p>)}</div>}
    {(err||error)&&<p className="problem" role="alert">{error||err}</p>}
    {ai&&<button className="btn primary block" disabled={busy} onClick={()=>void run()}>{busy?'Writing your private recap…':answer?'Regenerate personal recap':'Generate personal recap'}</button>}
    <p className="small muted">Uses your own scores, recorded statistics and observations. Private, with no automatic posting.</p>
    {notes?.length? <NotesReadingCard r={r} notes={notes}/>:null}
  </section>;
}
