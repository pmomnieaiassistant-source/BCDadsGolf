// Fast scorecard entry: use the same audited score command as Hole mode. Gross and required putts save together.
// A correction never silently discards existing statistics, and a failed save leaves the editor open.
import { useCallback,useRef,useState } from 'react';
import { isGross } from '../domain/golf/scores';
import type { HoleScore,HoleSpec } from '../domain/golf/types';
import type { Participant } from '../domain/round/round';
import { Sheet } from './ui';

export function CardEntrySheet({player,hole,score,requiredPutts,holeLink,onClose,onSave}:{
  player:Participant;hole:HoleSpec;score?:HoleScore;requiredPutts:boolean;holeLink:string;onClose:()=>void;
  onSave:(patch:Partial<HoleScore>,advance:boolean)=>Promise<boolean>;
}){
  const [gross,setGross]=useState<number|null>(score?.gross??null);
  const [putts,setPutts]=useState<number|null>(score?.putts??null);
  const [showPutts,setShowPutts]=useState(requiredPutts||score?.putts!=null);
  const [typed,setTyped]=useState('');
  const [puttsTyped,setPuttsTyped]=useState('');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState<string|null>(null);
  const inFlight=useRef(false);
  // A correction is one cell by default; a new or incomplete score continues across the round.
  const [advance,setAdvance]=useState(score?.gross==null||(requiredPutts&&score?.putts==null));
  const close=useCallback(()=>{if(!inFlight.current)onClose();},[onClose]);
  const submit=async(g:number|null,p:number|null,move:boolean,includePutts:boolean)=>{
    if(inFlight.current)return;
    if(g!==null&&!isGross(g)){setError('Enter a score from 1 to 99.');return;}
    if(g!==null&&requiredPutts&&p===null){setShowPutts(true);setError('Enter putts for Snake before saving.');return;}
    if(g!==null&&p!==null&&p>g){setShowPutts(true);setError('Putts cannot exceed the score.');return;}
    if(p!==null&&(!Number.isInteger(p)||p<0||p>20)){setError('Enter putts from 0 to 20.');return;}
    if(g!==null&&score?.penalties!=null&&score.penalties>=g){setError('The existing penalty count is too high for this score. Use Hole mode to correct the statistics.');return;}
    inFlight.current=true;setBusy(true);setError(null);
    try{
      const patch:Partial<HoleScore>={gross:g};
      if(includePutts)patch.putts=p;
      if(!await onSave(patch,move))setError('Score could not be saved. Check the round and try again.');
    }catch(e){setError((e as Error).message);}
    finally{inFlight.current=false;setBusy(false);}
  };
  const chooseGross=(g:number)=>{
    setGross(g);setTyped('');setError(null);
    if(requiredPutts||showPutts||(putts!==null&&putts>g)){setShowPutts(true);return;}
    void submit(g,putts,advance,false);
  };
  const selectPutts=(p:number)=>{
    setPutts(p);setPuttsTyped('');setError(null);
  };
  const grossTyped=typed!==''&&isGross(Number(typed));
  const puttsValid=puttsTyped!==''&&Number.isInteger(Number(puttsTyped))&&Number(puttsTyped)>=0&&Number(puttsTyped)<=20&&(gross===null||Number(puttsTyped)<=gross);
  return <Sheet title={player.name+' · Hole '+hole.number} onClose={close}>
    <div className="card-entry-summary"><span className="small muted">Par {hole.par} · {player.name}</span><strong className="num">{gross??'–'}</strong></div>
    <div className="numpad card-entry-pad" role="group" aria-label="Gross score">
      {Array.from({length:10},(_,i)=>i+1).map(v=><button type="button" disabled={busy} key={v} aria-pressed={gross===v} onClick={()=>chooseGross(v)}>{v}</button>)}
    </div>
    <div className="card-entry-custom"><label className="field"><span>Other score</span><input disabled={busy} inputMode="numeric" value={typed} onChange={e=>setTyped(e.target.value.replace(/\D/g,'').slice(0,2))}/></label><button type="button" className="btn quiet" disabled={busy||!grossTyped} onClick={()=>chooseGross(Number(typed))}>Use {grossTyped?typed:'score'}</button></div>
    {!showPutts&&<button type="button" className="link" disabled={busy} onClick={()=>setShowPutts(true)}>Add putts</button>}
    {showPutts&&<div className="card-entry-putts"><div className="label">{requiredPutts?'Putts · required for Snake':'Putts'}</div>
      <div className="numpad" role="group" aria-label="Putts">{[0,1,2,3,4].map(p=><button type="button" disabled={busy||(gross!==null&&p>gross)} key={p} aria-pressed={putts===p} onClick={()=>selectPutts(p)}>{p}</button>)}</div>
      <div className="card-entry-custom"><label className="field"><span>Other putts (0–20)</span><input disabled={busy} inputMode="numeric" value={puttsTyped} onChange={e=>setPuttsTyped(e.target.value.replace(/\D/g,'').slice(0,2))}/></label><button type="button" className="btn quiet" disabled={busy||!puttsValid} onClick={()=>selectPutts(Number(puttsTyped))}>Use {puttsValid?puttsTyped:'putts'}</button></div>
      {putts!==null&&!requiredPutts&&<button type="button" className="link" disabled={busy} onClick={()=>setPutts(null)}>Clear putts</button>}
      <button type="button" className="btn primary block" disabled={busy||gross===null||(requiredPutts&&putts===null)||(gross!==null&&putts!==null&&putts>gross)} onClick={()=>void submit(gross,putts,advance,true)}>{busy?'Saving…':advance?'Save & next':'Save score'}</button>
    </div>}
    {error&&<p className="problem" role="alert">{error}</p>}
    <label className="check card-entry-auto"><input type="checkbox" checked={advance} disabled={busy} onChange={e=>setAdvance(e.target.checked)}/> Advance to next missing score</label>
    <div className="btns"><a className="btn quiet" href={busy?undefined:holeLink} aria-disabled={busy}>Open Hole mode</a>{score?.gross!=null&&<button type="button" className="btn quiet" disabled={busy} onClick={()=>void submit(null,putts,false,false)}>Clear score</button>}</div>
  </Sheet>;
}
