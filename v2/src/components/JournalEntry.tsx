import { useCallback,useEffect,useRef,useState } from 'react';
import { createPortal } from 'react-dom';
import { newId,nowIso,useApi } from '../app/backend';
import { useAi } from '../data/ai';
import { cleanNote,NOTE_MAX,type NoteLocation } from '../domain/journal/journal';
import { captureNoteLocation } from '../domain/journal/location';
import { currentFields,describeJournalPatch,planJournal,unchanged,type JournalChange,type JournalPlan,type JournalPatch } from '../domain/journal/entry';
import type { HoleSpec } from '../domain/golf/types';
import { canWrite,type Round } from '../domain/round/round';
import { joinSaid } from './Speech';
import { canRecord,MAX_RECORD_SECONDS } from './AudioRecorder';
import { hasNativeDictation,useVoiceRecorder } from './NativeDictation';
import { Sheet } from './ui';
import { haptic } from './Haptics';

export const JOURNAL_CHANGED='press:journal-changed';
export function journalChanged(roundId:string){window.dispatchEvent(new CustomEvent(JOURNAL_CHANGED,{detail:roundId}));}
type Target={round:Round;hole:HoleSpec|null;id:string;at:string};
type Saved={change:JournalChange;after:JournalPatch;revision:number};
type VoiceFix={fix:NoteLocation|null};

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
 const [quick,setQuick]=useState(false),[released,setReleased]=useState(false);
 const submitted=useRef(false);
 const roundRef=useRef<string|null>(null);
 const pendingFix=useRef<VoiceFix|null>(null),firstVoice=useRef<VoiceFix|null>(null);
 const [location,setLocation]=useState<NoteLocation|null>(null);
 const recording=useVoiceRecorder(async clip=>{if(!ai?.transcribe||!roundRef.current)throw Error('Transcription service is unavailable. Your recording is kept for retry.');return ai.transcribe(roundRef.current,clip);},t=>{
  if(t.trim()&&!firstVoice.current&&pendingFix.current){firstVoice.current=pendingFix.current;setLocation(firstVoice.current.fix);}
  setText(s=>joinSaid(s,t));
 });
 const startRecording=()=>{
  const request:VoiceFix={fix:null};pendingFix.current=request;
  const startedAt=Date.now();
  // A note has one position: the first successfully transcribed clip. Later clips cannot move it.
  if(!firstVoice.current)captureNoteLocation(navigator.geolocation,startedAt,fix=>{
   if(pendingFix.current!==request&&firstVoice.current!==request)return;
   request.fix=fix;if(firstVoice.current===request)setLocation(fix);
  });
  recording.start();
 };
 const clearRecording=()=>{pendingFix.current=null;recording.clear();};
 const audioPending=recording.active||!!recording.clip;
 const close=useCallback(()=>{if(lock.current)return;if(audioPending&&!window.confirm('Discard this unsaved recording?'))return;recording.clear();pendingFix.current=null;firstVoice.current=null;setLocation(null);setTarget(null);roundRef.current=null;setQuick(false);setReleased(false);},[recording.clear,audioPending]);
 const quickReview=quick&&noteSaved&&phase!=='edit'&&!busy&&(phase==='review'||plan.warnings.length>0);
 const open=(round:Round,hole:HoleSpec|null,listen=false,hold=false)=>{
  if(lock.current||(target&&!quickReview))return;
  if(quickReview)recording.clear();
  setQuick(hold);setReleased(false);submitted.current=false;
  setText('');setScope(hole?'hole':'round');setPhase('edit');setError('');setSaved([]);setChecked([]);setPlan({changes:[],warnings:[]});setNoteSaved(false);
  pendingFix.current=null;firstVoice.current=null;setLocation(null);
  roundRef.current=round.id;setTarget({round,hole,id:newId(),at:nowIso()});
  if(listen)startRecording();
 };
 const releaseHold=()=>setReleased(true);
 const cancelHold=()=>{
  setQuick(false);setReleased(false);
  if(recording.phase==='recording')recording.stop(false);
  else if(recording.phase==='opening'){pendingFix.current=null;recording.clear();}
 };
 useEffect(()=>{
  const hide=()=>{if(document.visibilityState==='hidden'&&(recording.phase==='recording'||recording.phase==='opening')){
   setQuick(false);setReleased(false);
   if(recording.phase==='recording')recording.stop(false);else{pendingFix.current=null;recording.clear();}
  }};
  document.addEventListener('visibilitychange',hide);
  return()=>document.removeEventListener('visibilitychange',hide);
 },[recording.phase,recording.stop,recording.clear]);
 const run=async(fn:()=>Promise<void>)=>{
  if(lock.current)return;lock.current=true;setBusy(true);setError('');
  try{await fn();}catch(e){haptic('error');setError((e as Error).message||'Could not finish. Try again.');}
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
  if(!target||!cleanNote(text)||audioPending)return;
  if(text.length>NOTE_MAX)throw Error('The transcript exceeds '+NOTE_MAX+' characters. Split it into shorter notes before saving.');
  const body=cleanNote(text);
  const r=await api.round(target.round.id);
  if(!r||!r.participants.some(p=>p.memberId===me.id&&p.kind==='member'))throw Error('This private journal is not available.');
  const hole=scope==='hole'&&target.hole?r.holes.find(h=>h.id===target.hole?.id)??null:null;
  // Persist the original transcript first. A failed interpretation never loses the note.
  await api.saveNote({id:target.id,roundId:r.id,holeId:hole?.id??null,text:body,createdAt:target.at,updatedAt:nowIso(),...(firstVoice.current?.fix?{location:firstVoice.current.fix}:{})});
  setNoteSaved(true);journalChanged(r.id);
  if(!hole||onlyNote||r.status!=='in_progress'){haptic('success');setPhase('done');return;}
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
  // No model round-trip for explicit spoken scores. Each write still checks the
  // latest score revision and permissions in apply() before sending.
  const fresh=useModel?await api.round(r.id):r;
  if(!fresh){haptic('warning');setPhase('done');setError('Note saved; scorecard unavailable.');return;}
  const freshHole=fresh.holes.find(h=>h.id===hole.id);
  if(!freshHole){haptic('warning');setPhase('done');setError('Note saved; hole no longer available.');return;}
  const p=planJournal(fresh,me.id,freshHole,body,reads);
  const auto=useModel?[]:p.changes.filter(c=>c.auto);
  const review=useModel?p.changes:p.changes.filter(c=>!c.auto);
  warnings.push(...p.warnings,...await apply(r.id,auto));
  setPlan({changes:review,warnings});setChecked([]);
  haptic(review.length||warnings.length?'warning':'success');
  setPhase(review.length?'review':'done');
 });
 // The held button releases the mic, not a modal confirmation button. Only final
 // speech is submitted, once, after release. Do not start a late microphone on a short hold.
 useEffect(()=>{
  if(!quick||!released||!target||submitted.current)return;
  if(recording.phase==='opening'){
   recording.clear();haptic('warning');setQuick(false);setError('Microphone was not ready. Hold until Recording appears, then speak.');return;
  }
  if(recording.phase==='recording'){recording.stop(true);return;}
  if(recording.active)return;
  if(recording.phase==='complete'&&cleanNote(text)){
   submitted.current=true;void save();return;
  }
  if(recording.error||recording.clip){setQuick(false);return;}
 });
 useEffect(()=>{
  if(!quick||busy||!submitted.current)return;
  if(error){setQuick(false);return;}
  if(noteSaved&&phase==='done'&&!plan.warnings.length)close();
 },[quick,busy,error,noteSaved,phase,plan.warnings.length,close]);
 useEffect(()=>{
  if(!quickReview)return;
  const timer=setTimeout(close,12000);
  return()=>clearTimeout(timer);
 },[quickReview,close]);
 const confirm=()=>run(async()=>{
  if(!target)return;
  const issues=await apply(target.round.id,plan.changes.filter((_,i)=>checked.includes(i)));
  haptic(issues.length?'warning':'success');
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
 // A lightweight indicator appears only while the finger is held. Success needs
 // no toast or modal; an exceptional conflict can be opened for review if desired.
 const indicator=target&&quick&&!released?createPortal(<div className="hold-voice-status" role="status" aria-label="Voice recording">
  <div><span className="voice-dot"/> {recording.phase==='opening'?'Opening microphone…':recording.phase==='complete'?'Release to save':'Recording · release to save'}</div>
  {recording.live&&<p>{recording.live}</p>}
 </div>,document.body):null;
 const reviewNotice=target&&quickReview?createPortal(<aside className="hold-voice-review">
  <span role="status">Note saved · score needs review</span><button type="button" className="link" onClick={()=>setQuick(false)}>Review</button><button type="button" className="link" onClick={close} aria-label="Dismiss score review">Dismiss</button>
 </aside>,document.body):null;
 const sheet=target&&!quick?createPortal(<Sheet title={target.hole?'Round note · Hole '+target.hole.number:'Round note'} onClose={close}>
  <p className="small muted">{target.round.layout.courseName} · Your original words stay in your private journal.</p>
  {phase==='edit'?<>
   {target.hole&&<div className="seg" role="group" aria-label="Note for">{(['hole','round'] as const).map(x=><button key={x} disabled={busy} aria-pressed={scope===x} onClick={()=>setScope(x)}>{x==='hole'?'Hole '+target.hole!.number:'The round'}</button>)}</div>}
   <div className="voice-capture">
    {recording.phase==='recording'?<>
      <div className="voice-status" role="status"><span className="voice-dot"/> Recording · {Math.floor(recording.elapsed/60)}:{String(recording.elapsed%60).padStart(2,'0')}</div>
      <div className="voice-meter" aria-label={recording.level===null?'Sound meter unavailable':'Microphone sound level'}>{Array.from({length:18},(_,i)=><span key={i} style={{height:(10+((i*13)%25))+'px',opacity:recording.level!==null&&i<Math.ceil(recording.level*18)?1:.15}}/>)}</div>
      {recording.live&&<p className="small" aria-live="polite">{recording.live}</p>}
      <button className="btn primary block" disabled={busy} onClick={()=>recording.stop(true)}>Done recording</button>
      <p className="small muted">Pauses are fine. Up to {MAX_RECORD_SECONDS} seconds per clip.</p>
    </>:recording.phase==='opening'?<><p role="status">Opening microphone…</p><button className="btn quiet block" onClick={clearRecording}>Cancel microphone request</button></>:recording.phase==='stopping'?<p role="status">Finishing recording…</p>:recording.phase==='sending'?<p role="status">Transcribing your recording…</p>:recording.clip?<><p className="small">Recording kept on this screen. Listen before retrying.</p>{recording.url&&<audio controls src={recording.url} preload="metadata" style={{width:'100%'}}/>}<button className="btn primary block" onClick={recording.retry}>Transcribe / retry</button><button className="btn quiet block" onClick={()=>{if(window.confirm('Discard this recording?'))clearRecording();}}>Discard recording</button></>:<button type="button" className="btn primary block" disabled={busy||!(canRecord()||hasNativeDictation())} onClick={startRecording}>{recording.phase==='complete'?'Record more':'Record voice note'}</button>}
    {recording.error&&<p className="problem" role="alert">{recording.error}</p>}
    {location&&<p className="small muted" role="status">GPS attached · accuracy about {Math.round(location.accuracyM)} m</p>}
    <p className="small muted">Voice notes can include your private GPS position when available. Audio is sent for transcription only when you finish or retry. You can edit the text before updating scores.</p>
   </div>
   <label className="field"><span>Transcript</span><textarea rows={5} value={text} disabled={busy} onChange={e=>setText(e.target.value)} placeholder="I made a five with two putts. Sam made par. I missed the fairway left." /></label>
   {text.length>NOTE_MAX&&<p className="problem">Transcript is too long for one note ({text.length}/{NOTE_MAX}). Shorten it before saving; nothing has been truncated.</p>}
   {scope==='hole'&&target.round.status==='in_progress'&&<button className="btn primary block" disabled={busy||audioPending||!cleanNote(text)||text.length>NOTE_MAX} onClick={()=>void save()}>{busy?'Saving…':'Save note & update scores'}</button>}
   <button className="btn quiet block" disabled={busy||audioPending||!cleanNote(text)||text.length>NOTE_MAX} onClick={()=>void save(false,true)}>Save note only</button>
   {ai&&scope==='hole'&&target.round.status==='in_progress'&&<button className="btn quiet block" disabled={busy||audioPending||!cleanNote(text)||text.length>NOTE_MAX} onClick={()=>void save(true)}>Ask AI to read scores (review first)</button>}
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
 return {open,releaseHold,cancelHold,sheet:sheet??indicator??reviewNotice,active:!!target&&!quickReview};
}
