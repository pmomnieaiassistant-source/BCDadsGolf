// Presentation primitives. No requests, data writes, scoring rules, or unreleased score data.
import type { ReactNode } from 'react';
import './press-visual.css';

export type Side = 'A' | 'B';
export type MatchCell = Readonly<{ hole: number; lead: number | null }>;
export type MatchNames = Readonly<Record<Side,string>>;
export function position(lead: number | null, side: Side) {
  if (lead === null) return { label: '–', className: 'pending', spoken: 'not revealed' };
  const n = side === 'A' ? lead : -lead;
  return n === 0 ? {label:'AS',className:'square',spoken:'all square'} :
    {label: String(Math.abs(n))+(n>0?'↑':'↓'),className:n>0?'up':'down',spoken:String(Math.abs(n))+(n>0?' up':' down')};
}
export function matchRowOrder(lead: number): [Side,Side] {
  return lead > 0 ? ['B','A'] : ['A','B'];
}
export function Wordmark({right}: {right?:ReactNode}) {
  return <header className="pv-header"><div className="pv-wordmark">The Press</div>{right}</header>;
}
export function MatchStrip({cells,names,currentLead,currentIndex,finalLabel}:{
  cells:readonly MatchCell[]; names:MatchNames; currentLead:number; currentIndex?:number; finalLabel?:string;
}) {
  // Always show trailing player first. Each cell is a cumulative position from the authoritative projection.
  const order=matchRowOrder(currentLead);
  const summary=finalLabel ?? (currentLead===0?'All square':names[currentLead>0?'A':'B']+' '+Math.abs(currentLead)+' up');
  return <section aria-label="Cumulative match score">
    <div className="pv-table-scroll">
      <table className={'pv-match'+(cells.length>9?' long':'')}>
        <caption className="pv-kicker">Match by hole</caption>
        <thead><tr><th scope="col">Hole</th>{cells.map((c,i)=><th key={i} scope="col" className={i===currentIndex?'current':undefined}>{c.hole}</th>)}</tr></thead>
        <tbody>{order.map(side=><tr key={side}><th scope="row">{names[side]}</th>{cells.map((c,i)=>{
          const p=position(c.lead,side);
          return <td key={i} className={p.className+(i===currentIndex?' current':'')} aria-label={names[side]+', hole '+c.hole+': '+p.spoken}>{p.label}</td>;
        })}</tr>)}</tbody>
      </table>
    </div>
    <div className="pv-match-summary">{summary}</div>
  </section>;
}
export function ScoreTiles({scores,par,value,onPick,onMore,disabled=false}:{
  scores:readonly number[];par:number;value:number|null;onPick:(n:number)=>void;onMore:()=>void;disabled?:boolean;
}) {
  return <div className="pv-score-grid" role="group" aria-label="Gross score">
    {scores.map(n=><button type="button" key={n} className={n===par?'par':undefined} aria-pressed={value===n} disabled={disabled} onClick={()=>onPick(n)}>{n}</button>)}
    <button type="button" className="more" aria-pressed={value!==null&&!scores.includes(value)} disabled={disabled} onClick={onMore}>{value!==null&&!scores.includes(value)?value:'More'}</button>
  </div>;
}
export function ChoiceRow({label,options,value,onChange}:{
  label:string;options:readonly string[];value:string|null;onChange:(s:string|null)=>void;
}) {
  return <div className="pv-choice-row" role="group" aria-label={label}><span>{label}</span>{options.map(o=><button type="button" key={o} aria-pressed={value===o} onClick={()=>onChange(value===o?null:o)}>{o}</button>)}</div>;
}
export function HoleStrip({holes,current,scored,onChoose}:{
  holes:readonly number[];current:number;scored:readonly number[];onChoose:(n:number)=>void;
}) {
  return <div className="pv-hole-strip" role="group" aria-label="Choose hole">{holes.map(n=><button key={n} type="button" aria-current={n===current?'step':undefined} className={scored.includes(n)?'done':undefined} onClick={()=>onChoose(n)} aria-label={'Hole '+n+(scored.includes(n)?', scored':'')}>{n}</button>)}</div>;
}
export function HoleHeading({hole,par,si,yards,art}: {hole:number;par:number;si?:number;yards?:number;art?:ReactNode}) {
  return <div className="pv-holehead" style={art?undefined:{gridTemplateColumns:'1fr'}}>
    <div><div className="pv-kicker">Hole</div><div className="pv-hole-number">{String(hole).padStart(2,'0')}</div><div className="pv-hole-facts">Par {par}{si!==undefined&&<><br/>SI {si}</>}{yards!==undefined&&<><br/>{yards} yds</>}</div></div>
    {art&&<div className="pv-art-slot">{art}</div>}
  </div>;
}
export function NoteButton({onClick}:{onClick:()=>void}) {
  return <button type="button" className="pv-note" aria-label="Add round note" onClick={onClick}><svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="M4 20l1.5-6L16 3.5a2 2 0 0 1 3 0l1.5 1.5a2 2 0 0 1 0 3L10 18.5 4 20ZM14.5 5l4.5 4.5M5.5 14l4.5 4.5"/></svg></button>;
}
export type CardColumn = Readonly<{hole:number;par:number;si:number;gross:number|null;strokes:number|null;net:number|null;lead:number|null}>;
export function CrossCourseCards({top,bottom,currentIndex}:{
  top:{name:string;course:string;columns:readonly CardColumn[];side:Side};
  bottom:{name:string;course:string;columns:readonly CardColumn[];side:Side}; currentIndex?:number;
}) {
  // Both cards MUST arrive pre-aligned by the domain engine. Never sort based on scores.
  // A null gross must also have null net; never pass unreleased values in these props.
  return <div className="pv-table-scroll">{[top,bottom].map(card=><section key={card.side} style={{marginBottom:16}}>
    <h2 style={{fontStyle:'italic',marginBottom:3}}>{card.name}</h2><div className="pv-kicker">{card.course}</div>
    <table className={'pv-card-grid'+(card.columns.length>9?' long':'')} aria-label={card.course+' scorecard'}>
      <thead><tr><th scope="col">Hole</th>{card.columns.map((c,i)=><th scope="col" key={i} className={i===currentIndex?'current':undefined}>{c.hole}</th>)}</tr></thead>
      <tbody>{(['par','si','gross','strokes','net'] as const).map(k=><tr key={k}><th scope="row">{{par:'Par',si:'SI',gross:'Gross',strokes:'Strokes',net:'Net'}[k]}</th>{card.columns.map((c,i)=><td key={i}>{c[k]??'–'}</td>)}</tr>)}
        <tr><th scope="row">Match</th>{card.columns.map((c,i)=>{const p=position(c.lead,card.side);return <td key={i} className={p.className} aria-label={p.spoken}>{p.label}</td>;})}</tr>
      </tbody>
    </table>
  </section>)}</div>;
}
