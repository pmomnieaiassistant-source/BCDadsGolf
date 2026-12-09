import { useCallback,useEffect,useRef,useState } from 'react';
import { createPortal } from 'react-dom';
import { newId,nowIso,useApi } from '../app/backend';
import { useAi } from '../data/ai';
import { cleanNote,NOTE_MAX } from '../domain/journal/journal';
import { currentFields,describeJournalPatch,planJournal,unchanged,type JournalChange,type JournalPlan,type JournalPatch } from '../domain/journal/entry';
import type { HoleSpec } from '../domain/golf/types';
import { canWrite,type Round } from '../domain/round/round';
import { canListen,joinSaid,useSpeech } from './Speech';
import { Sheet } from './ui';

export const JOURNAL_CHANGED='press:journal-changed';
export function journalChanged(roundId:string){window.dispatchEvent(new CustomEvent(JOURNAL_CHANGED,{detail:roundId}));}
type Target={round:Round;hole:HoleSpec|null;id:string;at:string};
type Saved={change:JournalChange;after:JournalPatch;revision:number};

export function useJournalEntry(){
 const {api,me}=useApi(),ai=useAi();
 const [target,setTarget]=useState<Target|null>(null);
 const [text,setText]=useState('');
 const [scope,setScope]=useState<'hole'|'round'>('hole');
 const [phase,setPhase]=useState<'edit'|'review'|'done'>('edit');
 const [busy,setBusy]=useState(false);
 const lock=useRef(false);
 const [error,setError]=useState('');
 const [plan,setPlan]=useState<JournalPlan>({changes:[],warnings:[]});
 const [checked,setChecked]=useState<number[]>([]);
 const [saved,setSaved]=useState<Saved[]>([]);
 const [noteSaved,setNoteSaved]=useState(false);
 const speech=useSpeech(t=>setText(s=>joinSaid(s,t).slice(0,NOTE_MAX)),true);
 const close=useCallback(()=>{if(lock.current)return;speech.cancel();setTarget(null);},[speech.cancel]);
 const open=(round:Round,hole:HoleSpec|null,listen=false)=>{
  if(lock.current||target)return;
  setText('');setScope(hole?'hole':'round');setPhase('edit');setError('');setSaved([]);setChecked([]);setPlan({changes:[],warnings:[]});setNoteSaved(false);
  setTarget({round,hole,id:newId(),at:nowIso()});
  if(listen)speech.start();
 };
 useEffect(()=>{
  const hide=()=>{if(document.visibilityState==='hidden'&&speech.active)speech.stop();};
  document.addEventListener('visibilitychange',hide);
  return()=>document.removeEventListener('visibilitychange',hide);
 },[speech.active,speech.stop]);
 const run=async(fn:()=>Promise<void>)=>{
  if(lock.current)return;lock.current=true;setBusy(true);setError('');
  try{await fn();}catch(e){setError((e as Error).message||'Could not finish. Try again.');}
  finally{lock.current=false;setBusy(false);}
 };
 const apply=async(roundId:string,changes:JournalChange[])=>{
  const written:Saved[]=[],issues:string[]=[];
  for(const c of changes){
   try{
    const r=await api.round(roundId);
    if(!r||r.status!=='in_progress'||!canWrite(r,me.id,c.pid)||!unchanged(r,c)||(r.scores[c.pid]?.[c.holeId]?.revision??0)!==c.revision){
     issues.push(c.name+' on hole '+c.hole+': card changed; check it manually.');continue;
    }
    const after=await api.command(roundId,{type:'score',requestId:newId(),expectedRevision:r.revision,participantId:c.pid,holeId:c.holeId,patch:c.patch,at:nowIso()});
    const row=after.scores[c.pid]?.[c.holeId];
    if(!row||row.revision===c.revision||JSON.stringify(currentFields(after,c.pid,c.holeId,c.patch))!==JSON.stringify(c.patch)){issues.push(c.name+': change not confirmed.');continue;}
    written.push({change:c,after:currentFields(after,c.pid,c.holeId,c.patch),revision:row.revision});
   }catch(e){issues.push(c.name+': '+(e as Error).message);}
  }
  setSaved(s=>[...s,...written]);return issues;
 };
 const save=async(useModel=false,onlyNote=false)=>run(async()=>{
  if(!target||!cleanNote(text)||speech.active)return;
  const body=cleanNote(text);
  const r=await api.round(target.round.id);
  if(!r||!r.participants.some(p=>p.memberId===me.id&&p.kind==='member'))throw Error('This private journal is not available.');
  const hole=scope==='hole'&&target.hole?r.holes.find(h=>h.id===target.hole?.id)??null:null;
  // Persist the original transcript first. A failed interpretation never loses the note.
  await api.saveNote({id:target.id,roundId:r.id,holeId:hole?.id??null,text:body,createdAt:target.at,updatedAt:nowIso()});
  setNoteSaved(true);journalChanged(r.id);
  if(!hole||onlyNote||r.status!=='in_progress'){setPhase('done');return;}
  let reads:Awaited<ReturnType<NonNullable<typeof ai>['voice']>>['reads']=[];
  const warnings:string[]=[];
  if(useModel&&ai){
   try{
    const status=await ai.status();
    if(status?.voice?.on&&status.voice.left>0){
     const res=await ai.voice(r.id,hole.number,body.slice(0,600));reads=res.reads;
     if(res.unmatched.length)warnings.push('Not matched: '+res.unmatched.join(', '));
    }else warnings.push('AI score reading is unavailable. Your note is saved.');
   }catch(e){warnings.push('AI score reading unavailable: '+(e as Error).message);}
  }
  const fresh=await api.round(r.id);
  if(!fresh){setPhase('done');setError('Note saved; scorecard unavailable.');return;}
  const freshHole=fresh.holes.find(h=>h.id===hole.id);
  if(!freshHole){setPhase('done');setError('Note saved; hole no longer available.');return;}
  const p=planJournal(fresh,me.id,freshHole,body,reads);
  const auto=useModel?[]:p.changes.filter(c=>c.auto);
  const review=useModel?p.changes:p.changes.filter(c=>!c.auto);
  warnings.push(...p.warnings,...await apply(r.id,auto));
  setPlan({changes:review,warnings});setChecked([]);
  setPhase(review.length?'review':'done');
 });
 const confirm=()=>run(async()=>{
  if(!target)return;
  const issues=await apply(target.round.id,plan.changes.filter((_,i)=>checked.includes(i)));
  setPlan(p=>({...p,warnings:[...p.warnings,...issues]}));setPhase('done');
 });
 const undo=()=>run(async()=>{
  if(!target)return;
  const issues:string[]=[],remaining:Saved[]=[];
  for(const s of [...saved].reverse()){
   const c=s.change;
   try{
    const r=await api.round(target.round.id);
    if(!r||r.status!=='in_progress'||!canWrite(r,me.id,c.pid)||(r.scores[c.pid]?.[c.holeId]?.revision??0)!==s.revision||JSON.stringify(currentFields(r,c.pid,c.holeId,c.patch))!==JSON.stringify(s.after)){
     issues.push(c.name+': newer score retained.');continue;
    }
    const reverted=await api.command(r.id,{type:'score',requestId:newId(),expectedRevision:r.revision,participantId:c.pid,holeId:c.holeId,patch:c.before,at:nowIso()});
    if(JSON.stringify(currentFields(reverted,c.pid,c.holeId,c.before))!==JSON.stringify(c.before))issues.push(c.name+': undo needs checking on the card.');
   }catch(e){issues.push(c.name+': '+(e as Error).message);remaining.push(s);}
  }
  setSaved(remaining);setPlan(p=>({...p,warnings:[...p.warnings,...issues]}));
 });
 const sheet=target?createPortal(<Sheet title={target.hole?'Round note · Hole '+target.hole.number:'Round note'} onClose={close}>
  <p className="small muted">{target.round.layout.courseName} · Your original words stay in your private journal.</p>
  {phase==='edit'?<>
   {target.hole&&<div className="seg" role="group" aria-label="Note for">{(['hole','round'] as const).map(x=><button key={x} disabled={busy} aria-pressed={scope===x} onClick={()=>setScope(x)}>{x==='hole'?'Hole '+target.hole!.number:'The round'}</button>)}</div>}
   <button type="button" className="btn primary block" disabled={busy||!canListen()||(speech.active&&!speech.listening)} onClick={()=>speech.active?speech.stop():speech.start()}>{speech.starting?'Opening microphone…':speech.listening?'● Listening… tap to stop':speech.active?'Finishing dictation…':'Speak / try again'}</button>
   {speech.starting&&<button className="btn quiet" onClick={speech.cancel}>Cancel microphone request</button>}
   {speech.heard&&<p className="small muted" aria-live="polite">{speech.heard}…</p>}
   {speech.error&&<p className="problem" role="alert">{speech.error}</p>}
   <label className="field"><span>Transcript</span><textarea rows={5} value={text} disabled={busy} maxLength={NOTE_MAX} onChange={e=>setText(e.target.value)} placeholder="I made a five with two putts. Kevin made par. I missed the fairway left." /></label>
   {scope==='hole'&&target.round.status==='in_progress'&&<button className="btn primary block" disabled={busy||speech.active||!cleanNote(text)} onClick={()=>void save()}>{busy?'Saving…':'Save note & update scores'}</button>}
   <button className="btn quiet block" disabled={busy||speech.active||!cleanNote(text)} onClick={()=>void save(false,true)}>Save note only</button>
   {ai&&scope==='hole'&&target.round.status==='in_progress'&&<button className="btn quiet block" disabled={busy||speech.active||!cleanNote(text)} onClick={()=>void save(true)}>Ask AI to read scores (review first)</button>}
  </>:<>
   {noteSaved&&<p role="status"><b>✓ Private note saved</b></p>}
   {saved.length>0&&<div className="card"><div className="label">Updated on the scorecard</div>{saved.map(s=><p className="small" key={s.change.pid+'|'+s.change.holeId}>{s.change.name} · Hole {s.change.hole}: {describeJournalPatch(s.change.patch)}</p>)}<button className="btn quiet" disabled={busy} onClick={()=>void undo()}>Undo score changes</button><p className="small muted">Undo keeps the original note.</p></div>}
   {phase==='review'&&<div className="card"><div className="label">Confirm before saving</div>{plan.changes.map((c,i)=><label className="check" key={i}><input type="checkbox" disabled={busy} checked={checked.includes(i)} onChange={e=>setChecked(xs=>e.target.checked?[...xs,i]:xs.filter(x=>x!==i))}/><span>{c.name} · Hole {c.hole}: {describeJournalPatch(c.patch)}<br/><small>Before: {describeJournalPatch(c.before)}</small></span></label>)}<button className="btn primary" disabled={busy||!checked.length} onClick={()=>void confirm()}>Save selected</button><button className="btn quiet" disabled={busy} onClick={()=>setPhase('done')}>Skip remaining</button></div>}
   {phase==='done'&&!saved.length&&<p className="small muted">No new score changes to show.</p>}
   {plan.warnings.map((w,i)=><p className="small problem" key={i}>{w}</p>)}
   {phase==='done'&&<button className="btn primary block" disabled={busy} onClick={close}>Done</button>}
  </>}
  {error&&<p role="alert" className="problem">{error}</p>}
 </Sheet>,document.body):null;
 return {open,sheet,active:!!target};
}
