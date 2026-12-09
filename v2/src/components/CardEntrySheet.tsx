// Fast scorecard entry: gross, putts and optional statistics use one audited score command.
import { useCallback,useRef,useState } from 'react';
import { isGross } from '../domain/golf/scores';
import type { HoleScore,HoleSpec } from '../domain/golf/types';
import type { Participant } from '../domain/round/round';
import { Sheet } from './ui';
import { ScoreSlider } from './ScoreSlider';

type Extra=Pick<Partial<HoleScore>,'teeDirection'|'teeOutcome'|'gir'|'penalties'|'bunkerShots'>;
export function CardEntrySheet({player,hole,score,requiredPutts,holeLink,onClose,onSave}:{
  player:Participant;hole:HoleSpec;score?:HoleScore;requiredPutts:boolean;holeLink:string;onClose:()=>void;
  onSave:(patch:Partial<HoleScore>,advance:boolean)=>Promise<boolean>;
}){
  const [gross,setGross]=useState<number|null>(score?.gross??hole.par);
  const [putts,setPutts]=useState<number|null>(score?.putts??null);
  const [exactPutts,setExactPutts]=useState(false);
  const [extraOpen,setExtraOpen]=useState(false);
  const [extra,setExtra]=useState<Extra>({});
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState<string|null>(null);
  const inFlight=useRef(false);
  const [advance,setAdvance]=useState(score?.gross==null||(requiredPutts&&score?.putts==null));
  const close=useCallback(()=>{if(!inFlight.current)onClose();},[onClose]);
  const effective={...score,...extra};
  const submit=async(g:number|null,p:number|null,move:boolean,includeStats:boolean)=>{
    if(inFlight.current)return;
    if(g!==null&&!isGross(g)){setError('Enter a score from 1 to 99.');return;}
    if(g!==null&&requiredPutts&&p===null){setError('Enter putts for Snake before saving.');return;}
    if(g!==null&&p!==null&&p>g){setError('Putts cannot exceed the score.');return;}
    if(p!==null&&(!Number.isInteger(p)||p<0||p>20)){setError('Enter putts from 0 to 20.');return;}
    if(g!==null&&effective.penalties!=null&&effective.penalties>=g){setExtraOpen(true);setError('Penalty strokes must be fewer than the score.');return;}
    inFlight.current=true;setBusy(true);setError(null);
    try{
      const patch:Partial<HoleScore>={gross:g};
      if(includeStats){
        if(p!==(score?.putts??null))patch.putts=p;
        Object.assign(patch,extra);
      }
      if(!await onSave(patch,move))setError('Score could not be saved. Check the round and try again.');
    }catch(e){setError((e as Error).message);}
    finally{inFlight.current=false;setBusy(false);}
  };
  const chooseGross=(g:number)=>{setGross(g);setError(null);};
  const selectPutts=(p:number|null)=>{setPutts(p);setExactPutts(false);setError(null);};
  const update=(patch:Extra)=>{setExtra(s=>({...s,...patch}));setError(null);};
  const pick=(label:string,on:boolean,action:()=>void)=><button type="button" key={label} className={'chip'+(on?' on':'')} disabled={busy} aria-pressed={on} onClick={action}>{label}</button>;
  const teeDirection=effective.teeDirection??'unknown';
  const teeOutcome=effective.teeOutcome??'unknown';
  const gir=effective.gir;
  return <Sheet title={player.name+' · Hole '+hole.number} onClose={close}>
    <p className="small muted" style={{margin:'4px 0 8px'}}>Par {hole.par} · slide left or right to adjust</p>
    <ScoreSlider par={hole.par} value={gross??hole.par} label="Gross score" disabled={busy} onSelect={chooseGross}/>
    <div className="card-entry-putts">
      <div className="label">{requiredPutts?'Putts · required for Snake':'Putts'}</div>
      <div className="numpad" role="group" aria-label="Putts">{[0,1,2,3].map(p=><button type="button" disabled={busy||(gross!==null&&p>gross)} key={p} aria-pressed={putts===p} onClick={()=>selectPutts(p)}>{p}</button>)}<button type="button" disabled={busy||(gross!==null&&gross<4)} aria-label="Four or more putts" aria-pressed={putts!==null&&putts>=4} aria-expanded={exactPutts} onClick={()=>setExactPutts(s=>!s)}>{putts!==null&&putts>=4?putts:'4+'}</button></div>
      {exactPutts&&<div className="numpad" role="group" aria-label="Exact putts">{Array.from({length:17},(_,i)=>i+4).filter(p=>gross===null||p<=gross).map(p=><button type="button" key={p} disabled={busy} aria-pressed={putts===p} onClick={()=>selectPutts(p)}>{p}</button>)}</div>}
      {putts!==null&&!requiredPutts&&<button type="button" className="link small" disabled={busy} onClick={()=>selectPutts(null)}>Clear putts</button>}
    </div>
    <button type="button" className="link" disabled={busy} aria-expanded={extraOpen} onClick={()=>setExtraOpen(s=>!s)}>Other stats</button>
    {extraOpen&&<section className="stats card" aria-label="Other stats">
      {hole.par>=4&&<div className="line" role="group" aria-label="Tee direction"><span className="label">Tee</span>{(['left','center','right'] as const).map(d=>pick(d==='center'?'Fairway':d==='left'?'Left':'Right',teeDirection===d,()=>update({teeDirection:teeDirection===d?'unknown':d,...(d==='center'&&teeDirection!==d?{teeOutcome:'fairway' as const}:teeOutcome==='fairway'?{teeOutcome:'unknown' as const}:{})})))}</div>}
      <div className="line" role="group" aria-label="Tee trouble"><span className="label">Trouble</span>{([['bunker','Bunker'],['ob','OB'],['water','Hazard']] as const).map(([v,label])=>pick(label,teeOutcome===v,()=>update({teeOutcome:teeOutcome===v?'unknown':v,...(teeOutcome!==v&&teeDirection==='center'?{teeDirection:'unknown' as const}:{})})))}</div>
      <div className="line" role="group" aria-label="Green in regulation"><span className="label">Green</span>{pick('Hit',gir?.source==='explicit'&&gir.value===true,()=>update({gir:{value:gir?.source==='explicit'&&gir.value===true?null:true,source:'explicit'}}))}{pick('Missed',gir?.source==='explicit'&&gir.value===false,()=>update({gir:{value:gir?.source==='explicit'&&gir.value===false?null:false,source:'explicit'}}))}</div>
      {(['penalties','bunkerShots'] as const).map(k=><label className="field" key={k}><span>{k==='penalties'?'Penalty strokes':'Bunker shots'}</span><select aria-label={k==='penalties'?'Penalty strokes':'Bunker shots'} disabled={busy} value={effective[k]??''} onChange={e=>update({[k]:e.target.value===''?null:Number(e.target.value)})}><option value="">Not recorded</option>{Array.from({length:21},(_,i)=><option key={i} value={i}>{i}</option>)}</select></label>)}
    </section>}
    <button type="button" className="btn primary block" style={{marginTop:12}} disabled={busy||gross===null||(requiredPutts&&putts===null)||(gross!==null&&putts!==null&&putts>gross)} onClick={()=>void submit(gross,putts,advance,true)}>{busy?'Saving…':advance?'Save & next':'Save score'}</button>
    {error&&<p className="problem" role="alert">{error}</p>}
    <label className="check card-entry-auto"><input type="checkbox" checked={advance} disabled={busy} onChange={e=>setAdvance(e.target.checked)}/> Advance to next missing score</label>
    <div className="btns"><a className="btn quiet" href={busy?undefined:holeLink} aria-disabled={busy}>Open Hole mode</a>{score?.gross!=null&&<button type="button" className="btn quiet" disabled={busy} onClick={()=>void submit(null,score?.putts??null,false,false)}>Clear score</button>}</div>
  </Sheet>;
}
