// Visual studio screen prototypes. All sample data is fictional, all actions local.
import { useState, type ReactNode } from 'react';
import { Wordmark, MatchStrip } from './components';
import './screens.css';

export type StudioPage = 'play'|'setup'|'hole'|'match'|'cross'|'compete'|'season'|'tournament'|'feed'|'home'|'courses'|'game'|'challenge'|'history';
type Navigate = (page:StudioPage)=>void;
type Game = {format:string;scope:string;allowance:string};
const formats = ['Match play','Stroke play','Nassau','Skins','Stableford','Vegas','Wolf','Snake'] as const;
const clubs = [{name:'North Links',detail:'18 holes · Par 72',tees:['White','Blue']},{name:'River Club',detail:'18 holes · Par 71',tees:['White','Black']},{name:'Pine Heath',detail:'9 holes · Par 35',tees:['White']}];
const samplePlayers = ['Alex','Morgan','Casey','Jordan'];
const fixtures = [{name:'Morgan',week:4,detail:'Any eligible course · 9 holes',status:'Ready to play'},{name:'Casey',week:5,detail:'Any eligible course · 9 holes',status:'Upcoming'}];
const standings = [{name:'Morgan',w:3,d:0,l:0,p:6},{name:'Casey',w:2,d:1,l:0,p:5},{name:'Jordan',w:0,d:1,l:2,p:1},{name:'Alex',w:0,d:0,l:3,p:0}];
function LineIcon({kind}:{kind:'flag'|'clubs'|'card'|'cup'|'course'|'feed'|'home'|'calendar'}){
  const paths:Record<typeof kind,ReactNode>={flag:<><path d="M8 29V3l19 7-19 6"/><path d="M3 29h12"/></>,clubs:<><path d="m6 4 20 22m-20-1L26 4M4 24q-3 4 1 5l5-2m13-1 4 3q4 0 2-4"/></>,card:<><rect x="3" y="6" width="26" height="22" rx="1"/><path d="M3 12h26M3 18h26M3 23h26M11 12v16M17 12v16M23 12v16"/></>,cup:<><path d="M9 4h14v12a7 7 0 0 1-14 0V4ZM9 7H4v5q0 6 6 6m13-11h5v5q0 6-6 6M16 23v6m-8 0h16"/></>,course:<><path d="M2 25q8-8 15-4t13-2M3 29h27M16 19V3l11 5-11 4"/><path d="m3 20 4-10 4 10m-3-7 5-9 4 9"/></>,feed:<><rect x="4" y="4" width="24" height="24" rx="1"/><path d="M9 10h14M9 15h14M9 20h9"/></>,home:<><path d="m3 14 13-11 13 11M7 12v17h18V12M13 29V19h6v10"/></>,calendar:<><rect x="4" y="6" width="24" height="23" rx="1"/><path d="M4 13h24M10 3v7m12-7v7M9 18h4m6 0h4m-14 5h4m6 0h4"/></>};
  return <svg className="pv-line-icon" viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[kind]}</svg>;
}
function PageTitle({title,sub,back,go}:{title:string;sub?:string;back?:StudioPage;go:Navigate}){
  return <><Wordmark right={back?<button className="pv-text-button" onClick={()=>go(back)}>‹ Back</button>:undefined}/><h1 className="pv-page-title">{title}</h1>{sub&&<div className="pv-caption pv-page-sub">{sub}</div>}</>;
}
function RowLink({title,detail,icon,onClick,right}:{title:string;detail?:string;icon?:Parameters<typeof LineIcon>[0]['kind'];onClick:()=>void;right?:ReactNode}){
  return <button type="button" className="pv-list-link" onClick={onClick}>{icon&&<LineIcon kind={icon}/>}<span className="pv-list-copy"><strong>{title}</strong>{detail&&<small>{detail}</small>}</span>{right??<span aria-hidden="true">›</span>}</button>;
}
function Action({children,onClick,disabled=false}:{children:ReactNode;onClick:()=>void;disabled?:boolean}){
  return <button className="pv-button primary block" type="button" disabled={disabled} onClick={onClick}>{children}</button>;
}
function Segment({label,options,value,onChange}:{label:string;options:readonly string[];value:string;onChange:(v:string)=>void}){
  return <div className="pv-field"><div className="pv-kicker">{label}</div><div className="pv-segment" role="group" aria-label={label}>{options.map(o=><button key={o} type="button" aria-pressed={value===o} onClick={()=>onChange(o)}>{o}</button>)}</div></div>;
}
function Field({label,children}:{label:string;children:ReactNode}){return <label className="pv-field"><span className="pv-kicker">{label}</span>{children}</label>;}
export function StudioNav({page,go}:{page:StudioPage;go:Navigate}){
  const active=['feed'].includes(page)?'feed':['home','history'].includes(page)?'home':['compete','match','cross','season','tournament','challenge'].includes(page)?'compete':'play';
  return <nav className="pv-main-nav" aria-label="App navigation">{([{id:'feed',label:'Feed',icon:'feed'},{id:'play',label:'Play',icon:'flag'},{id:'compete',label:'Compete',icon:'cup'},{id:'home',label:'Home',icon:'home'}] as const).map(t=><button key={t.id} aria-current={t.id===active?'page':undefined} onClick={()=>go(t.id)}><LineIcon kind={t.icon}/>{t.label}</button>)}</nav>;
}
export function PlayPreview({go}:{go:Navigate}){
  const [live,setLive]=useState(true);
  const [menu,setMenu]=useState(false);
  const [confirm,setConfirm]=useState(false);
  return <><PageTitle title="Play" go={go}/>
    {live&&<section className="pv-card pv-resume"><div className="pv-row"><div className="pv-kicker">Round in progress</div><button className="pv-text-button" aria-label="Round options" onClick={()=>setMenu(!menu)}>•••</button></div><h2>North Links</h2><div className="pv-caption">Alex &amp; Morgan · 6 of 9 holes</div><div className="pv-progress" aria-label="6 of 9 holes scored">{Array.from({length:9},(_,i)=><i key={i} className={i<6?'done':''}/>)}</div><Action onClick={()=>go('hole')}>Resume round ›</Action>{menu&&<div className="pv-inset"><button className="pv-text-button" onClick={()=>go('hole')}>Open round</button><button className="pv-text-button danger" onClick={()=>setConfirm(true)}>Delete round</button>{confirm&&<><p className="pv-caption">Delete this fictional round from the preview?</p><button className="pv-button" onClick={()=>{setLive(false);setMenu(false);}}>Delete demo round</button><button className="pv-text-button" onClick={()=>setConfirm(false)}>Cancel</button></>}</div>}</section>}
    <div className="pv-spaced"><Action onClick={()=>go('setup')}>Start a round</Action></div>
    <section className="pv-list"><RowLink title="Courses" detail="Find a course or add a scorecard" icon="course" onClick={()=>go('courses')}/><RowLink title="Games" detail="Match play, Nassau, Skins and more" icon="clubs" onClick={()=>go('game')}/><RowLink title="Add a past round" detail="Record a completed scorecard" icon="card" onClick={()=>go('history')}/></section>
    <div className="pv-section-head"><h2>Recent rounds</h2><button className="pv-text-button" onClick={()=>go('history')}>View all ›</button></div>
    <RowLink title="River Club" detail="Nov 28 · 18 holes" onClick={()=>go('history')} right={<span className="pv-num">82</span>}/><RowLink title="Pine Heath" detail="Nov 20 · 9 holes" onClick={()=>go('history')} right={<span className="pv-num">39</span>}/>
  </>;
}
export function SetupPreview({go}:{go:Navigate}){
  const [course,setCourse]=useState(clubs[0]!.name);
  const selected=clubs.find(c=>c.name===course)!;
  const [tee,setTee]=useState('White');
  const [scope,setScope]=useState('Front 9');
  const [date,setDate]=useState('2026-12-05');
  const [players,setPlayers]=useState(['Alex']);
  const [add,setAdd]=useState<'member'|'guest'|'ghost'|null>(null);
  const [guest,setGuest]=useState('');
  const [guestIndex,setGuestIndex]=useState('');
  const [ghostSource,setGhostSource]=useState('These tees');
  const [ghostPick,setGhostPick]=useState('Recent rounds');
  const [pool,setPool]=useState('5');
  const [games,setGames]=useState<Game[]>([]);
  const [gameOpen,setGameOpen]=useState(false);
  const [warning,setWarning]=useState(true);
  return <><PageTitle title="New round" sub="Course · players · games" back="play" go={go}/>
    {warning&&<div className="pv-card pv-inset"><div className="pv-kicker">Round already in progress</div><p className="pv-caption">North Links · 6 of 9 holes. Finish or delete it before starting another.</p><div className="pv-row"><button className="pv-button" onClick={()=>go('hole')}>Open it</button><button className="pv-text-button danger" onClick={()=>setWarning(false)}>Delete demo round</button></div></div>}
    <h2>Course</h2><Field label="Course"><select value={course} onChange={e=>{setCourse(e.target.value);setTee('White');setScope(e.target.value==='Pine Heath'?'All 9':'Front 9');}}>{clubs.map(c=><option key={c.name}>{c.name}</option>)}</select></Field>
    <Segment label="Tees" options={selected.tees} value={tee} onChange={setTee}/>
    <Segment label="Holes" options={course==='Pine Heath'?['All 9']:['Front 9','Back 9','All 18']} value={scope} onChange={setScope}/>
    <Field label="Date"><input type="date" value={date} onChange={e=>setDate(e.target.value)}/></Field>
    <h2>Players</h2>{players.map((p,i)=><div key={p} className="pv-player"><span className="pv-initial">{p.slice(0,1)}</span><div className="pv-grow"><strong>{p}</strong><div className="pv-caption">{i===0?'You · 12.4 index':p.includes('Ghost')?'Historical opponent':'Playing partner'}</div></div>{i>0&&<button className="pv-text-button" onClick={()=>setPlayers(ps=>ps.filter(x=>x!==p))}>Remove</button>}</div>)}
    <div className="pv-action-row">{(['member','guest','ghost'] as const).map(x=><button className="pv-button" key={x} onClick={()=>setAdd(add===x?null:x)}>+ {x}</button>)}</div>
    {add==='member'&&<div className="pv-card">{samplePlayers.filter(p=>!players.includes(p)).map(p=><RowLink key={p} title={p} onClick={()=>{setPlayers(ps=>[...ps,p]);setAdd(null);}}/>)}</div>}
    {add==='guest'&&<div className="pv-card"><Field label="Guest name"><input value={guest} maxLength={40} onChange={e=>setGuest(e.target.value)}/></Field><Field label="Handicap index (optional)"><input value={guestIndex} inputMode="decimal" onChange={e=>setGuestIndex(e.target.value)}/></Field><Action disabled={!guest.trim()||players.includes(guest.trim())} onClick={()=>{setPlayers(ps=>[...ps,guest.trim()]);setGuest('');setGuestIndex('');setAdd(null);}}>Add guest</Action></div>}
    {add==='ghost'&&<div className="pv-card"><Field label="Play against"><select value={ghostSource} onChange={e=>setGhostSource(e.target.value)}>{['These tees','Other tees','Other courses'].map(v=><option key={v}>{v}</option>)}</select></Field><Field label="Choose round"><select value={ghostPick} onChange={e=>setGhostPick(e.target.value)}>{['Specific round','Recent rounds','Most detailed'].map(v=><option key={v}>{v}</option>)}</select></Field>{ghostPick!=='Specific round'&&<Field label="Pool size"><select value={pool} onChange={e=>setPool(e.target.value)}>{['3','5','10'].map(v=><option key={v}>{v}</option>)}</select></Field>}<p className="pv-caption">{ghostPick==='Specific round'?'Morgan · May 9, 2025':'Sample eligible historical rounds'} · {ghostSource}</p><Action disabled={players.includes('Morgan · Ghost')} onClick={()=>{setPlayers(ps=>[...ps,'Morgan · Ghost']);setAdd(null);}}>Add ghost</Action></div>}
    <h2>Games <span className="pv-caption">(optional)</span></h2>{games.map((g,i)=><div className="pv-player" key={i}><div className="pv-grow"><strong>{g.format}</strong><div className="pv-caption">{g.scope} · {g.allowance}</div></div><button className="pv-text-button" onClick={()=>setGames(gs=>gs.filter((_,j)=>i!==j))}>Remove</button></div>)}
    {gameOpen?<GameForm onAdd={g=>{setGames(gs=>[...gs,g]);setGameOpen(false);}} onClose={()=>setGameOpen(false)}/>:<button className="pv-button block" onClick={()=>setGameOpen(true)}>+ Add a game</button>}
    <div className="pv-spaced"><Action disabled={warning||!date} onClick={()=>go('hole')}>Tee off</Action></div><div className="pv-caption">Demo setup only; the live app will use the existing round draft and validation.</div>
  </>;
}
function GameForm({onAdd,onClose}:{onAdd:(g:Game)=>void;onClose?:()=>void}){
  const [format,setFormat]=useState('Match play');const [scope,setScope]=useState('Whole round');const [allowance,setAllowance]=useState('100%');
  return <section className="pv-card"><Field label="Game format"><select size={5} value={format} onChange={e=>setFormat(e.target.value)}>{formats.map(f=><option key={f}>{f}</option>)}</select></Field><Field label="Holes"><select value={scope} onChange={e=>setScope(e.target.value)}>{['Whole round','Front 9','Back 9','Rest of round','Next 3'].map(v=><option key={v}>{v}</option>)}</select></Field><Segment label="Handicap allowance" options={['100%','90%','85%','Gross']} value={allowance} onChange={setAllowance}/><Action onClick={()=>onAdd({format,scope,allowance})}>Add {format}</Action>{onClose&&<button className="pv-text-button" onClick={onClose}>Cancel</button>}<p className="pv-caption">Preview of the shared selector; format-specific rules and eligibility come from V2.</p></section>;
}
export function GamePreview({go}:{go:Navigate}){
  const [added,setAdded]=useState<Game|null>(null);
  return <><PageTitle title="Add a game" sub="Select a format and hole scope" back="play" go={go}/><GameForm onAdd={setAdded}/>{added&&<div className="pv-card pv-spaced"><h2>{added.format}</h2><p>{added.scope} · {added.allowance}</p><Action onClick={()=>go('setup')}>Back to round setup</Action><p className="pv-caption">Selection is illustrative, not saved to a round.</p></div>}</>;
}
export function CompetePreview({go}:{go:Navigate}){
  return <><PageTitle title="Compete" go={go}/><Action onClick={()=>go('challenge')}>Challenge someone</Action>
    <h2>Your matches</h2><div className="pv-card"><div className="pv-kicker">Different days · 9 holes</div><h2>Alex v Morgan</h2><MatchStrip names={{A:'Alex',B:'Morgan'}} cells={[1,1,0,1,2,1,null,null,null].map((lead,i)=>({hole:i+1,lead}))} currentLead={1} currentIndex={6}/><Action onClick={()=>go('match')}>Continue match ›</Action></div>
    <h2>Club competitions</h2><RowLink title="The Summer Cup" detail="Championship · Week 4 of 10" icon="cup" onClick={()=>go('season')}/><RowLink title="Winter Cup" detail="Tournament · 2 teams" icon="flag" onClick={()=>go('tournament')}/>
    <h2>Match results</h2><div className="pv-player"><div className="pv-grow"><strong>Casey v Jordan</strong><div className="pv-caption">Finished · Casey wins 2 &amp; 1</div></div></div>
    <button className="pv-button block pv-spaced" onClick={()=>go('cross')}>Cross-course scorecard</button></>;
}
export function ChallengePreview({go}:{go:Navigate}){
  const [opponent,setOpponent]=useState('Morgan');const [course,setCourse]=useState('Any eligible course');const [holes,setHoles]=useState('Front 9');const [timing,setTiming]=useState('Different days');const [first,setFirst]=useState('Challenger');const [allow,setAllow]=useState('100%');const [visibility,setVisibility]=useState('Scores');const [tie,setTie]=useState('Halved');const [days,setDays]=useState('7');const [reuse,setReuse]=useState(true);const [sent,setSent]=useState(false);
  return <><PageTitle title="New challenge" back="compete" go={go}/><Field label="Opponent"><select value={opponent} onChange={e=>setOpponent(e.target.value)}>{samplePlayers.slice(1).map(p=><option key={p}>{p}</option>)}</select></Field><Field label="Course and tees"><select value={course} onChange={e=>setCourse(e.target.value)}>{['Any eligible course','North Links · White','River Club · White'].map(v=><option key={v}>{v}</option>)}</select></Field><Segment label="Holes" options={['18','Front 9','Back 9']} value={holes} onChange={setHoles}/><Segment label="When" options={['Different days','Together']} value={timing} onChange={setTiming}/>{timing==='Different days'&&<Field label="First to post"><select value={first} onChange={e=>setFirst(e.target.value)}>{['Challenger','Opponent','First to declare'].map(v=><option key={v}>{v}</option>)}</select></Field>}<Segment label="Handicap allowance" options={['100%','90%','85%','Gross']} value={allow} onChange={setAllow}/><Segment label="Tie" options={['Halved','Playoff']} value={tie} onChange={setTie}/><Segment label="Other members see" options={['Scores','Result only','Nothing']} value={visibility} onChange={setVisibility}/><Field label="Play within"><select value={days} onChange={e=>setDays(e.target.value)}>{['3','7','14','21','30','60'].map(n=><option key={n} value={n}>{n} days</option>)}</select></Field><label className="pv-check"><input type="checkbox" checked={reuse} onChange={e=>setReuse(e.target.checked)}/> Same round may count for another challenge</label><Action onClick={()=>setSent(true)}>Send challenge</Action>{sent&&<p role="status" className="pv-card">Demo offer prepared for {opponent}. Nothing was sent.</p>}</>;
}
export function SeasonPreview({go}:{go:Navigate}){
  const [tab,setTab]=useState('This week');return <><PageTitle title="The Summer Cup" sub="Championship · 10 regular-season weeks + playoffs" back="compete" go={go}/>
    <div className="pv-event-head"><LineIcon kind="cup"/><div><div className="pv-kicker">Week 4 of 10</div><div className="pv-display pv-event-title">The regular season</div><div className="pv-caption">9-hole match play · any eligible course</div></div></div>
    <Segment label="Championship" options={['This week','Standings','Playoffs']} value={tab} onChange={setTab}/>
    {tab==='This week'&&<>{fixtures.map(f=><section className="pv-card pv-spaced" key={f.week}><div className="pv-kicker">Week {f.week} · {f.status}</div><h2>Alex v {f.name}</h2><p className="pv-caption">{f.detail}</p>{f.week===4&&<Action onClick={()=>go('challenge')}>View match terms ›</Action>}</section>)}<h2>Latest result</h2><div className="pv-card">Casey defeats Jordan 2 &amp; 1</div></>}
    {tab==='Standings'&&<><h2>Standings</h2><table className="pv-standings"><thead><tr><th>Pos</th><th>Golfer</th><th>W</th><th>H</th><th>L</th><th>Pts</th></tr></thead><tbody>{standings.map((r,i)=><tr key={r.name}><td>{i+1}</td><th scope="row">{r.name}{r.name==='Alex'?' (you)':''}</th><td>{r.w}</td><td>{r.d}</td><td>{r.l}</td><td><b>{r.p}</b></td></tr>)}</tbody></table><p className="pv-caption">2 points for a win, 1 for a halve. Top four qualify in this sample.</p></>}
    {tab==='Playoffs'&&<><h2>Playoff bracket</h2><div className="pv-bracket"><div><div className="pv-kicker">Week 11 · Semifinals</div><div className="pv-card">Seed 1<br/>Seed 4</div><div className="pv-card">Seed 2<br/>Seed 3</div></div><div><div className="pv-kicker">Week 12 · Final</div><div className="pv-card">Winner SF 1<br/>Winner SF 2</div></div></div><p className="pv-caption">Seeds are set when the regular season is complete.</p></>}
  </>;
}
export function TournamentPreview({go}:{go:Navigate}){
  const [session,setSession]=useState('Singles');return <><PageTitle title="Winter Cup" sub="Tournament · fictional host course" back="compete" go={go}/><div className="pv-team-score"><div><div className="pv-kicker">Green team</div><div className="pv-team-num">4½</div></div><div><div className="pv-kicker">Burgundy team</div><div className="pv-team-num">3½</div></div></div><p className="pv-caption" style={{textAlign:'center'}}>Finalized points · 8 matches complete</p><Segment label="Session" options={['Four-ball','Foursomes','Singles']} value={session} onChange={setSession}/><h2>{session} matches</h2>{session==='Singles'?<><section className="pv-card"><div className="pv-kicker">Your assignment · From the round</div><h2>Alex v Morgan</h2><p className="pv-caption">9 holes · 1 point</p><Action onClick={()=>go('match')}>View match ›</Action></section><div className="pv-player"><div className="pv-grow"><strong>Casey v Jordan</strong><div className="pv-caption">Final · Casey wins 2 &amp; 1</div></div></div></>:<section className="pv-card"><h3>Alex &amp; Casey v Morgan &amp; Jordan</h3><p className="pv-caption">{session==='Foursomes'?'Team-ball scoring · no individual gross card':'Best eligible ball · team match'}</p><p className="pv-caption">Result pending</p></section>}</>;
}
export function CoursesPreview({go}:{go:Navigate}){
  const [query,setQuery]=useState('');const [selected,setSelected]=useState<string|null>(null);
  return <><PageTitle title="Courses" back="play" go={go}/><Field label="Find a course"><input placeholder="Course name" value={query} onChange={e=>setQuery(e.target.value)}/></Field>{clubs.filter(c=>c.name.toLowerCase().includes(query.toLowerCase())).map(c=><RowLink key={c.name} title={c.name} detail={c.detail} icon="course" onClick={()=>setSelected(c.name)}/>)}{selected&&<div className="pv-card pv-spaced"><h2>{selected}</h2><p className="pv-caption">Tees · {clubs.find(c=>c.name===selected)?.tees.join(', ')}</p><p className="pv-caption">Course artwork not available. Use the scorecard without it.</p><Action onClick={()=>go('setup')}>Start a round ›</Action></div>}</>;
}
export function HomePreview({go}:{go:Navigate}){
  return <><PageTitle title="Home" go={go}/><div className="pv-player"><span className="pv-initial big">A</span><div><h2>Alex</h2><div className="pv-caption">Club member</div></div></div><div className="pv-stat-grid">{[{n:'12.4',t:'Handicap index'},{n:'82',t:'Last 18-hole score'},{n:'39',t:'Last 9-hole score'}].map(s=><div key={s.t}><span>{s.n}</span><small>{s.t}</small></div>)}</div><h2>Your golf</h2><RowLink title="Round history" detail="Past cards and personal records" icon="card" onClick={()=>go('history')}/><RowLink title="Courses" icon="course" onClick={()=>go('courses')}/><RowLink title="Championship" detail="Current season" icon="cup" onClick={()=>go('season')}/><div className="pv-card pv-spaced"><h3>Account</h3><p className="pv-caption">Profile and sign-in controls will remain connected to the existing account port.</p></div></>;
}
export function FeedPreview({go}:{go:Navigate}){
  const [reaction,setReaction]=useState(false);const [following,setFollowing]=useState(false);return <><PageTitle title="The clubhouse" sub="Feed · future enabled-state preview" go={go}/><p className="pv-caption">Preview of social functionality; not a live feed.</p><div className="pv-card"><div className="pv-kicker">Live round · fictional</div><h2>Morgan at North Links</h2><p className="pv-caption">6 of 9 holes · public round</p><Action onClick={()=>setFollowing(!following)}>{following?'Following live':'Follow live'}</Action>{following&&<div className="pv-inset"><p className="pv-caption">Public round · authorized spectator example</p><div className="pv-row"><span>Morgan</span><strong>+2 thru 6</strong></div><p className="pv-caption">No concealed challenge scores are shown.</p></div>}</div><div className="pv-card pv-spaced"><div className="pv-kicker">Match result</div><h2>Casey defeats Jordan</h2><div className="pv-match-summary">2 &amp; 1</div><p className="pv-caption">Shared result · fictional</p><button className="pv-button" aria-pressed={reaction} onClick={()=>setReaction(!reaction)}>Well played · {reaction?4:3}</button></div></>;
}
export function HistoryPreview({go}:{go:Navigate}){
  const [mode,setMode]=useState('History');const [course,setCourse]=useState('River Club');const [gross,setGross]=useState('');const [saved,setSaved]=useState(false);
  return <><PageTitle title="Round history" back="play" go={go}/><Segment label="Rounds" options={['History','Add past round']} value={mode} onChange={setMode}/>{mode==='History'?<><div className="pv-player"><div className="pv-grow"><strong>River Club</strong><div className="pv-caption">Nov 28 · 18 holes</div></div><span className="pv-num">82</span></div><div className="pv-player"><div className="pv-grow"><strong>Pine Heath</strong><div className="pv-caption">Nov 20 · 9 holes</div></div><span className="pv-num">39</span></div></>:<><Field label="Course"><select value={course} onChange={e=>setCourse(e.target.value)}>{clubs.map(c=><option key={c.name}>{c.name}</option>)}</select></Field><Field label="Gross total"><input type="number" min={1} value={gross} onChange={e=>setGross(e.target.value)}/></Field><Action disabled={!gross||Number(gross)<1} onClick={()=>setSaved(true)}>Review demo entry</Action>{saved&&<p className="pv-caption">Preview: {course}, {gross} strokes. No record created. Actual imports use the existing validated form.</p>}</>}</>;
}
