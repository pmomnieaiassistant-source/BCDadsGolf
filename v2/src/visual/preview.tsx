// Standalone development preview. No app backend, auth, storage, or network calls.
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Wordmark, MatchStrip, ScoreTiles, ChoiceRow, HoleStrip, HoleHeading, NoteButton, CrossCourseCards, type CardColumn, type MatchCell } from './components';
import { SampleHoleArt } from './course-sketch';
import './preview.css';
import { PlayPreview, SetupPreview, CompetePreview, ChallengePreview, SeasonPreview, TournamentPreview, CoursesPreview, HomePreview, FeedPreview, GamePreview, HistoryPreview, StudioNav, type StudioPage } from './screens';

const holes=[1,2,3,4,5,6,7,8,9];
const names={A:'Alex',B:'Morgan'};
const initialLead=[1,1,0,1,2,1,null,null,null];
const otherLead=[-1,-2,-1,-2,-1,-2,null,null,null];
const finalLead=[1,1,1,2,2,2,3,null,null];
const initialCells:MatchCell[]=holes.map((hole,i)=>({hole,lead:initialLead[i]??null}));
const pars=[4,4,3,4,5,4,4,3,5];
const paired=[5,1,8,4,2,9,3,6,7];
const siA=[7,11,17,5,1,13,3,15,9];
const siB=[9,5,17,11,3,1,13,15,7];
const grossA=[4,4,4,4,4,5,null,null,null];
const grossB=[5,4,3,5,5,4,null,null,null];
const ghostGross=[5,4,3,5,5,4,5,3,5];
function card(side:'A'|'B'):CardColumn[]{
  const gross=side==='A'?grossA:grossB;
  return holes.map((n,i)=>({hole:side==='A'?n:paired[i]!,par:pars[i]!,si:(side==='A'?siA:siB)[i]!,gross:gross[i]??null,strokes:0,net:gross[i]??null,lead:initialLead[i]??null}));
}
function HolePreview(){
  const [hole,setHole]=useState(7);
  const [scores,setScores]=useState<Record<number,number>>({1:4,2:4,3:4,4:4,5:4,6:5});
  const [details,setDetails]=useState<Record<number,Record<string,string|null>>>({});
  const [notesOpen,setNotesOpen]=useState(false);
  const [note,setNote]=useState('');
  const [more,setMore]=useState(false);
  const select=(n:number)=>{setHole(n);setMore(false);};
  const par=pars[hole-1]!;
  const choose=(label:string,s:string|null)=>setDetails(d=>({...d,[hole]:{...d[hole],[label]:s}}));
  return <>
    <Wordmark right={<span className="pv-kicker">Practice</span>}/>
    <h1 style={{marginBottom:3}}>The Links</h1><div className="pv-caption">Illustrative nine · practice round</div>
    <HoleStrip holes={holes} current={hole} scored={Object.keys(scores).map(Number)} onChoose={select}/>
    <HoleHeading hole={hole} par={par} si={siA[hole-1]} art={hole===7?<SampleHoleArt/>:undefined}/>
    <div className="pv-row"><h2>You</h2><span className="pv-caption">Gross score</span></div>
    <ScoreTiles scores={Array.from({length:5},(_,i)=>Math.max(1,par-2)+i)} par={par} value={scores[hole]??null} onPick={n=>setScores(s=>({...s,[hole]:n}))} onMore={()=>setMore(!more)}/>
    {more&&<div className="pv-choice-row"><label htmlFor="pv-more">Other score</label><input id="pv-more" type="number" min="1" max="99" value={scores[hole]??''} onChange={e=>{const n=Number(e.target.value);if(Number.isInteger(n)&&n>=1&&n<=99)setScores(s=>({...s,[hole]:n}));}}/><button onClick={()=>setMore(false)}>Done</button></div>}
    <hr className="pv-rule"/><div className="pv-row"><span className="pv-ghost">Morgan · May 9, 2025</span><strong>{scores[hole]===undefined?'–':ghostGross[hole-1]}</strong></div>
    <p className="pv-caption">Historical opponent · synthetic example</p>
    <ChoiceRow label="Putts" options={['0','1','2','3','4+']} value={details[hole]?.Putts??null} onChange={v=>choose('Putts',v)}/>
    {par>=4&&<ChoiceRow label="Tee" options={['Left','Fairway','Right']} value={details[hole]?.Tee??null} onChange={v=>choose('Tee',v)}/>}
    <ChoiceRow label="GIR" options={['Hit','Missed']} value={details[hole]?.GIR??null} onChange={v=>choose('GIR',v)}/>
    <div className="pv-card"><div className="pv-kicker">Games in play</div><h3>Match play</h3><div className="pv-caption">Use authoritative match status when connected to V2.</div></div>
    <div className="pv-row" style={{marginTop:12}}><button className="pv-button" disabled={hole===1} onClick={()=>select(hole-1)}>‹ Previous</button><button className="pv-button primary" disabled={hole===9} onClick={()=>select(hole+1)}>Next hole ›</button><NoteButton onClick={()=>setNotesOpen(!notesOpen)}/></div>
    {notesOpen&&<div className="pv-card" style={{marginTop:10}}><label htmlFor="pv-note">Note for hole {hole}</label><textarea id="pv-note" rows={3} value={note} onChange={e=>setNote(e.target.value)}/><button className="pv-button" onClick={()=>setNotesOpen(false)}>Close note</button><p className="pv-caption">Preview only; nothing saved.</p></div>}
  </>;
}
function MatchPreview(){
  const [state,setState]=useState<'live'|'square'|'other'|'final'>('live');
  const [pick,setPick]=useState<number|null>(null);
  const [more,setMore]=useState(false);
  const [revealed,setRevealed]=useState(false);
  const live=state==='live';
  const cells=live?initialCells.map((c,i)=>i===6&&revealed?{...c,lead:pick===null?1:pick<4?0:pick===4?1:2}:c):holes.map((hole,i)=>({hole,lead:state==='square'?(i<6?0:null):state==='other'?(otherLead[i]??null):(finalLead[i]??null)}));
  const lead=live?(revealed&&pick!==null?(pick<4?0:pick===4?1:2):1):state==='square'?0:state==='other'?-2:3;
  return <><Wordmark right={<span className="pv-kicker">Challenge</span>}/><h1>Match play</h1><p className="pv-caption">Different days · score-only chase</p>
    <label className="pv-caption">Preview state <select value={state} onChange={e=>{setState(e.target.value as typeof state);setRevealed(false);setPick(null);setMore(false);}}><option value="live">Leading / concealed</option><option value="square">All square</option><option value="other">Opposite leader</option><option value="final">Final · 3 &amp; 2</option></select></label>
    <MatchStrip names={names} cells={cells} currentLead={lead} currentIndex={live&&!revealed?6:undefined} finalLabel={state==='final'?'Alex wins 3 & 2':undefined}/>
    {live&&<><hr className="pv-rule"/><HoleHeading hole={7} par={4} si={3} art={<SampleHoleArt/>}/><div className="pv-row"><h3>Alex</h3><strong>{revealed?'4':'–'}</strong></div><div className="pv-row"><h3>Morgan (you)</h3><span className="pv-caption">Gross score</span></div>
    <ScoreTiles scores={[2,3,4,5,6]} par={4} value={pick} disabled={revealed} onPick={setPick} onMore={()=>setMore(!more)}/>
    {more&&!revealed&&<div className="pv-choice-row"><label htmlFor="match-other">Other score</label><input id="match-other" type="number" min={1} max={99} value={pick??''} onChange={e=>{const n=Number(e.target.value);if(Number.isInteger(n)&&n>=1&&n<=99)setPick(n);}}/><button onClick={()=>setMore(false)}>Done</button></div>}
    <button className="pv-button primary block" style={{marginTop:12}} disabled={!revealed&&pick===null} onClick={()=>{if(revealed){setRevealed(false);setPick(null);setMore(false);}else setRevealed(true);}}>{revealed?'Reset demonstration':'Submit final score to compare'}</button>
    <p className="pv-caption">{revealed?'Illustrative result only.':'Opponent score is revealed after you submit.'} The live app must obtain the authorized reveal from the server.</p></>}
  </>;
}
function CrossPreview(){
  return <><Wordmark right={<span className="pv-kicker">Challenge</span>}/><h1>Cross-course</h1><p className="pv-caption">Fictional courses and matched hole data · through 6</p>
    <div className="pv-match-summary">Alex 1 up through 6</div>
    <CrossCourseCards currentIndex={6} top={{name:'Alex',course:'North Links',side:'A',columns:card('A')}} bottom={{name:'Morgan',course:'River Club',side:'B',columns:card('B')}}/>
    <p className="pv-caption">Top: actual playing order. Bottom: matched physical holes. The two cards never exchange position.</p>
  </>;
}
const pages:readonly [StudioPage,string][]=[['play','Play'],['setup','Round setup'],['hole','Live hole'],['game','Add a game'],['compete','Compete'],['challenge','Challenge setup'],['match','Asynchronous match'],['cross','Cross-course'],['season','Summer Cup'],['tournament','Winter Cup'],['feed','Clubhouse (gated)'],['home','Home'],['courses','Courses'],['history','Round history']];
function App(){
  const [view,setView]=useState<StudioPage>('play');
  const go=(v:StudioPage)=>{setView(v);window.scrollTo(0,0);};
  const routes:Record<StudioPage,()=>React.ReactNode>={
    play:()=> <PlayPreview go={go}/>, setup:()=> <SetupPreview go={go}/>, hole:()=> <HolePreview/>, game:()=> <GamePreview go={go}/>, compete:()=> <CompetePreview go={go}/>, challenge:()=> <ChallengePreview go={go}/>, match:()=> <MatchPreview/>, cross:()=> <CrossPreview/>, season:()=> <SeasonPreview go={go}/>, tournament:()=> <TournamentPreview go={go}/>, feed:()=> <FeedPreview go={go}/>, home:()=> <HomePreview go={go}/>, courses:()=> <CoursesPreview go={go}/>, history:()=> <HistoryPreview go={go}/>,
  };
  return <div className="pv-studio press-visual"><aside className="pv-studio-side"><div className="pv-kicker">The Press · visual system 0.2</div><h1>Design studio</h1><p>Reusable components, aged-white paper, pen-and-wash artwork and fictional test data. No connection to the production app.</p>
    <div className="pv-swatches">{['#F6F5F0','#FDFCF8','#252720','#294D37','#843C32','#8E7950'].map(c=><div key={c}><i style={{background:c}}/>{c}</div>)}</div>
    <label className="pv-preview-select"><span className="pv-kicker">Preview screen</span><select value={view} onChange={e=>go(e.target.value as StudioPage)}>{pages.map(([id,label])=><option value={id} key={id}>{label}</option>)}</select></label>
    <div role="group" aria-label="Choose preview" className="pv-studio-choices">{pages.map(([id,label])=><button key={id} className={'pv-button'+(view===id?' primary':'')} aria-pressed={view===id} onClick={()=>go(id)}>{label}</button>)}</div>
    <h3>Infrastructure handoff</h3><p className="pv-caption">All screens use local demonstration state, not live member data. Future gates are documented in the handoff.</p>
  </aside><main className="pv-phone" key={view}>{routes[view]()}<StudioNav page={view} go={go}/><footer className="pv-preview-footer">Design preview · synthetic data · not production</footer></main></div>;
}
const root=document.getElementById('visual-root');
if(root)createRoot(root).render(<App/>);
