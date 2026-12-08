// Shared par-centered score control. Pointer movement is a preview only; one action on release.
// Vertical scrolling still works. The surrounding Hole screen must not treat this gesture as navigation.
import {useRef,useState,type PointerEvent,type KeyboardEvent} from 'react';
import {clampScore,scoreFromDrag,scoreLabel} from '../domain/golf/scoreSlider';

export function ScoreSlider({par,value,onSelect,disabled=false,saved=false,label='Score',unconfirmed=false}:{
  par:number;value:number;onSelect:(n:number)=>void;disabled?:boolean;saved?:boolean;label?:string;unconfirmed?:boolean;
}){
  const [preview,setPreview]=useState<number|null>(null);
  const gesture=useRef<{id:number;x:number;y:number;start:number}|null>(null);
  const visible=preview??value;
  const stop=()=>{gesture.current=null;setPreview(null);};
  const pointerDown=(e:PointerEvent<HTMLDivElement>)=>{
    if(disabled||!e.isPrimary||e.button!==0)return;
    gesture.current={id:e.pointerId,x:e.clientX,y:e.clientY,start:value};
    e.currentTarget.setPointerCapture(e.pointerId);setPreview(value);
  };
  const move=(e:PointerEvent<HTMLDivElement>)=>{
    const g=gesture.current;if(!g||g.id!==e.pointerId)return;
    const dx=e.clientX-g.x,dy=e.clientY-g.y;
    if(Math.abs(dy)>12&&Math.abs(dy)>Math.abs(dx)){stop();return;}
    setPreview(scoreFromDrag(g.start,dx));
  };
  const up=(e:PointerEvent<HTMLDivElement>)=>{
    const g=gesture.current;if(!g||g.id!==e.pointerId)return;
    const dx=e.clientX-g.x,dy=e.clientY-g.y;
    stop();
    if(disabled||(Math.abs(dy)>12&&Math.abs(dy)>Math.abs(dx)))return;
    onSelect(scoreFromDrag(g.start,dx));
  };
  const key=(e:KeyboardEvent<HTMLDivElement>)=>{
    if(disabled)return;
    const next=e.key==='ArrowLeft'||e.key==='ArrowDown'?value-1:e.key==='ArrowRight'||e.key==='ArrowUp'?value+1:e.key==='Home'?1:e.key==='End'?99:e.key==='Enter'||e.key===' '?value:null;
    if(next===null)return;
    e.preventDefault();e.stopPropagation();onSelect(clampScore(next));
  };
  return <div className={'score-slider'+(saved&&preview===null?' score-saved':'')} data-score-slider onTouchStart={e=>e.stopPropagation()} onTouchEnd={e=>e.stopPropagation()}>
    <button type="button" className="score-slider-step" aria-label="Decrease score" disabled={disabled||value<=1} onClick={()=>onSelect(clampScore(value-1))}>‹</button>
    <div className="score-slider-scrub" role="slider" tabIndex={disabled?-1:0} aria-label={label} aria-valuemin={1} aria-valuemax={99} aria-valuenow={visible} aria-valuetext={visible+', '+scoreLabel(visible,par)+(unconfirmed&&preview===null?', not saved':'')} aria-disabled={disabled}
      onPointerDown={pointerDown} onPointerMove={move} onPointerUp={up} onPointerCancel={stop} onLostPointerCapture={stop} onKeyDown={key}>
      <span className="score-slider-neighbor" aria-hidden="true">{visible>1?visible-1:'·'}</span>
      <span className="score-slider-center"><strong>{visible}</strong><span>{scoreLabel(visible,par)}</span></span>
      <span className="score-slider-neighbor" aria-hidden="true">{visible<99?visible+1:'·'}</span>
    </div>
    <button type="button" className="score-slider-step" aria-label="Increase score" disabled={disabled||value>=99} onClick={()=>onSelect(clampScore(value+1))}>›</button>
  </div>;
}

/** Live hole entry confirms on tap or release, never on mount. Prevent overlapping saves. */
export function LiveScoreSlider({par,gross,onSave,onMore}:{par:number;gross:number|null;onSave:(n:number)=>Promise<boolean>;onMore:()=>void}){
  const [busy,setBusy]=useState(false);
  const saving=useRef(false);
  const save=async(n:number)=>{
    if(saving.current||n===gross)return;
    saving.current=true;setBusy(true);
    try{await onSave(n);}finally{saving.current=false;setBusy(false);}
  };
  return <div className="live-score-input">
    <ScoreSlider par={par} value={gross??par} label="Gross score" saved={gross!==null} unconfirmed={gross===null} disabled={busy} onSelect={n=>void save(n)}/>
    <div className="score-slider-foot"><span className="small muted" role="status">{busy?'Saving…':gross===null?'Slide or tap to score':'Saved score · slide to adjust'}</span><button type="button" className="link small" disabled={busy} onClick={onMore}>More</button></div>
  </div>;
}
