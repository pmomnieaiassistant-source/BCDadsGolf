// A live round: Hole | Card | Games | Standings, and Finish. Scores are the one canonical gross per player and hole.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { newId, nowIso, useApi } from '../app/backend';
import { go } from '../app/router';
import { GameSheet } from '../components/GameSheet';
import { Empty, Sheet, Top } from '../components/ui';
import type { RoundCommand } from '../data/backend';
import { applyCommand } from '../data/local';
import { gameCardRows, gameRowTotal, pointsLine } from '../domain/games/cardRow';
import { cardCanEdit, firstCardEntry, nextCardEntry, type CardEntry } from '../domain/round/cardEntry';
import { CardEntrySheet } from '../components/CardEntrySheet';
import { scoreLabel } from '../domain/golf/scoreSlider';
import { holeStrokes, parDefaults, writableHolePlayer } from '../domain/round/liveHole';
import { formatById } from '../domain/games/registry';
import { wolfForHole } from '../domain/games/formats';
import { nextHoleIndex } from '../domain/games/scope';
import type { GameEvent, GameResult } from '../domain/games/types';
import { allocateStrokes } from '../domain/golf/handicap';
import { markOf, toParText } from '../domain/golf/scores';
import type { HoleScore, HoleSpec } from '../domain/golf/types';
import { finishReview, gameResult, ghostGross, nextHole, participantSummary, requiresPutts, type Participant, type Round } from '../domain/round/round';
import { ghostLabel } from '../domain/ghost/ghost';
import { NoteFab, NotesTab, PrivateJournalRow, PrivateRoundReview } from '../components/Journal';
import { SyncBar } from '../components/SyncBar';
import { ScanCard } from '../components/ScanCard';
import { RecapCard } from '../components/AiReadings';
import { GuestCards } from '../components/GuestCards';
import { useLedger } from '../data/ledger';
import { RoundMoney } from './Money';

const grossAt = (r: Round, pid: string, holeId: string) => (r.ghosts?.[pid] ? ghostGross(r, pid, holeId) : r.scores[pid]?.[holeId]?.gross ?? null);
const nameOf = (r: Round, p: Participant) => (r.ghosts?.[p.id] ? ghostLabel(r.ghosts[p.id]!) : p.name);

type Send = (c: RoundCommand, quiet?: boolean) => Promise<boolean>;
type ScoreEdit = Extract<RoundCommand,{type:'score'}>;
/** Only golfers in the round keep a journal on it (a guest or ghost has no account). */
const isPlayer = (r: Round, meId: string) => r.participants.some((p) => p.kind === 'member' && p.memberId === meId);
/** Where this round's screens live (no leading #). The design lab mounts rounds under its own path. */
const Base = createContext('');
/** On a guest's scorecard link: the guest's own card id (the only card they can enter). */
const GuestPid = createContext<string | null>(null);

export function RoundScreen({ id, tab, arg, basePath, guestPid }: { id: string; tab: string; arg?: string; basePath?: string; guestPid?: string }) {
  const { api, me } = useApi();
  const [confirmed, setR] = useState<Round | null | undefined>(undefined);
  const [edits,setEdits]=useState<ScoreEdit[]>([]);
  const chain=useRef<Promise<void>>(Promise.resolve());
  const [status, setStatus] = useState<{ text: string; bad?: boolean } | null>(null);
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    let live = true;
    api.round(id).then((x) => live && setR(x));
    const off = api.watch(id, (x) => live && setR(x));
    return () => { live = false; off(); };
  }, [api, id]);

  useEffect(() => {
    if (!status || status.bad || status.text !== 'Saved') return;
    const t = setTimeout(() => setStatus(null), 2500);
    return () => clearTimeout(t);
  }, [status]);

  // Draw score taps immediately, then serialize writes through the existing audited backend.
  // The backend owns durable offline storage and conflict resolution; the overlay is presentation only.
  const send: Send = useCallback((c,quiet=false) => {
    const instant=quiet&&c.type==='score';
    if(instant)setEdits(prev=>[...prev,c]);
    const task=chain.current.then(async()=>{
      if(!quiet)setStatus({text:'Saving…'});
      try{
        setR(await api.command(id,c));
        if(!quiet)setStatus({text:'Saved'});
        return true;
      }catch(e){setStatus({text:(e as Error).message,bad:true});return false;}
      finally{if(instant)setEdits(prev=>prev.filter(e=>e.requestId!==c.requestId));}
    });
    chain.current=task.then(()=>undefined,()=>undefined);
    return task;
  }, [api, id]);
  const drain=useCallback(()=>chain.current,[api,id]);
  const r=useMemo(()=>{
    if(!confirmed)return confirmed;
    let view=confirmed;
    for(const edit of edits){
      // A guest has a synthetic actor id; use the scorekeeper only for the preview, never the write.
      if(guestPid&&edit.participantId!==guestPid)continue;
      try{view=applyCommand(view,guestPid?view.createdBy:me.id,edit);}
      catch{/* an invalid edit remains for the backend to reject visibly */}
    }
    return view;
  },[confirmed,edits,guestPid,me.id]);

  const results = useMemo(() => (r ? r.games.map((g) => ({ g, res: safeResult(r, g) })) : []), [r]);
  const ledger = useLedger();

  if (r === undefined) return <main aria-busy="true"><Top back="#/play" /></main>;
  if (r === null) return <main><Top back="#/play" /><Empty title="This round is not on this phone"><p className="small">Rounds are kept on the phone that started them until the shared server is switched on.</p><a className="btn" href="#/play">Back to Play</a></Empty></main>;

  const base = '#' + (basePath ?? `/play/round/${r.id}`);
  const guest = guestPid ?? null;
  const tabs: Array<[string, string]> = [['hole', 'Hole'], ['card', 'Card'], ['games', 'Games'], ['standings', 'Standings'], ['finish', r.status === 'in_progress' && !guest ? 'Finish' : 'Round']];
  const ctx = `${r.layout.courseName}${r.layout.tee ? ` · ${r.layout.tee.name}` : ''}${r.holes.length === 9 && r.layout.holes.length === 18 ? (r.scope === 'front' ? ' · front 9' : ' · back 9') : ''}`;
  return (
    <Base.Provider value={base.slice(1)}>
    <GuestPid.Provider value={guest}>
    <main className={tab === 'hole' ? 'live-hole-main' : undefined}>
      <Top back={guest ? undefined : '#/play'} onBack={!guest && r.status === 'in_progress' && r.createdBy === me.id && !basePath ? () => setLeaving(true) : undefined} title="The Press" ctx={ctx} />
      {leaving && !guest && <LeaveSheet r={r} send={send} onClose={() => setLeaving(false)} />}
      <SyncBar round={confirmed??r} onChanged={() => void api.round(id).then((x) => x && setR(x))} />
      <nav className="rtabs" aria-label="Round">{tabs.map(([k, t]) => <a key={k} href={`${base}/${k}`} aria-current={tab === k ? 'page' : undefined}>{t}</a>)}</nav>
      {r.status !== 'in_progress' && tab !== 'finish' && <p className="small muted">This round is {r.status === 'finished' ? 'finished' : 'deleted'}. Scores are read-only.</p>}
      {tab === 'hole' && <HoleTab r={r} meId={me.id} n={arg ? Number(arg) : null} send={send} drain={drain} results={results} />}
      {tab === 'card' && <CardTab r={r} meId={me.id} send={send} />}
      {tab === 'card' && !guest && <ScanCard r={r} meId={me.id} send={send} />}
      {tab === 'card' && !guest && <GuestCards r={r} />}
      {tab === 'games' && <GamesTab r={r} meId={me.id} send={send} results={results} />}
      {tab === 'games' && !guest && ledger && isPlayer(r, me.id) && <RoundMoney port={ledger} roundId={r.id} live={r.status === 'in_progress'} keeper={r.createdBy === me.id} games={r.games.map((g) => ({ id: g.id, formatId: g.formatId, name: formatById(g.formatId)?.name ?? 'Game', allMembers: g.playerIds.every((pid) => r.participants.some((p) => p.id === pid && p.kind === 'member' && !!p.memberId)) }))} />}
      {tab === 'standings' && <StandingsTab r={r} results={results} />}
      {tab === 'finish' && <FinishTab r={r} meId={me.id} send={send} />}
      {tab === 'journal' && !guest && isPlayer(r, me.id) && <NotesTab r={r} />}
      {status && <div className="status-line" role="status" style={status.bad ? { color: 'var(--rust)' } : undefined}>{status.text}</div>}
    </main>
    </GuestPid.Provider>
    </Base.Provider>
  );
}

function safeResult(r: Round, g: Round['games'][number]): GameResult {
  try { return gameResult(r, g); } catch (e) { return { status: 'in_progress', headline: (e as Error).message, points: {}, lines: [], needs: null }; }
}

const two = (n: number) => String(n).padStart(2, '0');
const strokesOn = (r: Round, p: Participant) => (p.courseHandicap === null ? null : allocateStrokes(p.courseHandicap, r.holes));

// ------------------------------------------------------------------ Hole

function HoleTab({ r, meId, n, send, drain, results }: { r: Round; meId: string; n: number | null; send: Send; drain:()=>Promise<void>; results: Array<{ g: Round['games'][number]; res: GameResult }> }) {
  const hole = (n && r.holes.find((h) => h.number === n)) || nextHole(r);
  const idx = r.holes.indexOf(hole);
  const strip = useRef<HTMLDivElement>(null);
  const base = useContext(Base);
  const guest = useContext(GuestPid);
  useEffect(() => { strip.current?.querySelector('[aria-current=step]')?.scrollIntoView({ inline: 'center', block: 'nearest' }); }, [hole.id]);
  // Pin the hole in the address so scoring the last player never moves the screen to the next hole by itself.
  useEffect(() => { if (!n) go(`${base}/hole/${hole.number}`, true); }, [n, base, hole.number]);
  const { api } = useApi();
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [advanceError,setAdvanceError] = useState('');
  const [undo,setUndo] = useState<{holeId:string; number:number; entries:{pid:string;revision:number;gross:number}[]}|null>(null);
  const [gameDetails,setGameDetails] = useState(false);
  const closeDetails=useCallback(()=>setGameDetails(false),[]);
  const live = r.status === 'in_progress';
  const unresolved = r.unresolved.includes(hole.id);
  const touch = useRef<number | null>(null);
  const goHole = (h: HoleSpec | undefined) => h && go(`${base}/hole/${h.number}`, true);

  const score = async (p: Participant, patch: Partial<HoleScore>) => {
    if(busyRef.current)return false;
    return send({ type: 'score', requestId: newId(), participantId: p.id, holeId: hole.id, patch, at: nowIso() },true);
  };
  const advance = async () => {
    if(busyRef.current)return;
    const destination=r.holes[idx+1];
    if(!destination){go(`${base}/finish`);return;}
    if(!live){goHole(destination);return;}
    busyRef.current=true;setBusy(true);setAdvanceError('');
    const entries:{pid:string;revision:number;gross:number}[]=[];
    try{
      await drain();
      let latest=await api.round(r.id);
      if(!latest||latest.status!=='in_progress')throw new Error('Round changed. Reopen it before advancing.');
      const plan=parDefaults(latest,meId,guest,hole.id);
      if(plan.blocked.length)throw new Error(plan.blocked.join(' · '));
      for(const pid of plan.ids){
        const fresh=await api.round(r.id);
        if(!fresh)throw new Error('Round is unavailable.');
        const next=parDefaults(fresh,meId,guest,hole.id);
        if(next.blocked.length)throw new Error(next.blocked.join(' · '));
        if(!next.ids.includes(pid))continue;
        const h=fresh.holes.find(h=>h.id===hole.id)!;
        if(!await send({type:'score',requestId:newId(),expectedRevision:fresh.revision,participantId:pid,holeId:hole.id,patch:{gross:h.par},at:nowIso()}))throw new Error('A score could not be saved. Check the card and retry.');
        const saved=await api.round(r.id);
        const value=saved?.scores[pid]?.[hole.id];
        if(!value||value.gross!==h.par)throw new Error('A default score was not confirmed. Check the card.');
        entries.push({pid,revision:value.revision,gross:h.par});
      }
      latest=await api.round(r.id);
      if(!latest||parDefaults(latest,meId,guest,hole.id).blocked.length||parDefaults(latest,meId,guest,hole.id).ids.length)throw new Error('Some scores or required putts are still missing. Check this hole.');
      if(destination)goHole(destination);else go(`${base}/finish`);
    }catch(e){setAdvanceError((e as Error).message);}
    finally{if(entries.length)setUndo(previous=>({holeId:hole.id,number:hole.number,entries:[...(previous?.holeId===hole.id?previous.entries:[]),...entries]}));busyRef.current=false;setBusy(false);}
  };
  const undoPars=async()=>{
    if(!undo||busyRef.current)return;
    busyRef.current=true;setBusy(true);setAdvanceError('');
    try{
      await drain();
      const remaining=[...undo.entries];
      while(remaining.length){
        const entry=remaining[0]!;
        const fresh=await api.round(r.id);
        if(!fresh)throw new Error('Round unavailable. Try undo again.');
        const value=fresh.scores[entry.pid]?.[undo.holeId];
        if(value?.revision===entry.revision&&value.gross===entry.gross&&writableHolePlayer(fresh,meId,guest,entry.pid)){
          if(!await send({type:'score',requestId:newId(),expectedRevision:fresh.revision,participantId:entry.pid,holeId:undo.holeId,patch:{gross:null},at:nowIso()}))throw new Error('Could not undo a default score. Check the card.');
        }
        remaining.shift();setUndo(remaining.length?{...undo,entries:[...remaining]}:null);
      }
      goHole(r.holes.find(h=>h.id===undo.holeId));
    }catch(e){setAdvanceError((e as Error).message);}
    finally{busyRef.current=false;setBusy(false);}
  };
  const handicapGroups=holeStrokes(r,hole.id);
  const summaries=[...results].sort((a,b)=>Number(b.g.formatId==='nassau'||b.g.formatId==='team_nassau')-Number(a.g.formatId==='nassau'||a.g.formatId==='team_nassau'));
  const defaults=parDefaults(r,meId,guest,hole.id);
  const locked=busy;
  const needs = results.filter(({ res }) => res.needs && res.needs.holeId === hole.id);
  const wolves = new Set(results.filter(({g}) => g.formatId === 'wolf').map(({g}) => wolfForHole(g.playerIds, g.holeIds, g.events, hole.id)));
  // The snake result reports the last confirmed holder; missing putts never create a guessed holder.
  const snakes = new Set(results.filter(({g}) => g.formatId === 'snake' && g.holeIds.includes(hole.id)).map(({res}) => (res.detail as {holder?: string | null} | undefined)?.holder));
  const missingPuttsHere = r.participants.filter(p => requiresPutts(r, p.id, hole.id) && r.scores[p.id]?.[hole.id]?.putts == null);


  return (
    <div className="live-hole" onTouchStart={(e) => { touch.current = locked || (e.target as Element).closest('[data-score-slider],button,a,[role=dialog],.strip') ? null : e.touches[0]!.clientX; }} onTouchCancel={() => { touch.current=null; }} onTouchEnd={(e) => {
      const x0 = touch.current; touch.current = null;
      if (x0 === null) return;
      const dx = e.changedTouches[0]!.clientX - x0;
      if (!locked && Math.abs(dx) > 70) goHole(r.holes[idx + (dx < 0 ? 1 : -1)]);
    }}>
      <div className="strip" ref={strip} role="list" aria-label="Holes">
        {r.holes.map((h) => {
          const done = r.participants.filter((p) => p.canScore).every((p) => r.scores[p.id]?.[h.id]?.gross != null && (!requiresPutts(r, p.id, h.id) || r.scores[p.id]?.[h.id]?.putts != null));
          return <button key={h.id} role="listitem" className={done ? 'done' : ''} aria-current={h.id === hole.id ? 'step' : undefined} aria-label={`Hole ${h.number}${done ? ', scored' : ''}`} disabled={locked} onClick={() => goHole(h)}>{h.number}</button>;
        })}
      </div>
      <div className="holehead">
        <div className="holeno" aria-label={`Hole ${hole.number}`}>{two(hole.number)}</div>
        <div className="holefacts num">
          <div><b>Par</b>{unresolved ? `${hole.par}/${hole.altPar}` : hole.par}</div>
          <div><b>SI</b>{hole.si}</div>
          {hole.yards ? <div><b>Yds</b>{hole.yards}</div> : null}
        </div>
      </div>
      <div className="holenav live-hole-nav">
        <button className="btn quiet" disabled={locked||idx===0} onClick={()=>goHole(r.holes[idx-1])}>‹ Hole {r.holes[idx-1]?.number??''}</button>
        <button className="btn primary" disabled={locked} onClick={()=>void advance()}>{idx<r.holes.length-1?`Hole ${r.holes[idx+1]!.number} ›`:'Finish'}</button>
      </div>
      {live&&idx<r.holes.length-1&&defaults.ids.length>0&&!defaults.blocked.length&&<div className="par-default-hint small muted">Next records par for {defaults.ids.length} blank score{defaults.ids.length===1?'':'s'}.</div>}
      {undo&&<div className="par-undo small" role="status"><span>Hole {undo.number}: {undo.entries.length} default par{undo.entries.length===1?'':'s'} saved.</span><button className="link" disabled={locked} onClick={()=>void undoPars()}>Undo pars</button></div>}
      {advanceError&&<p className="problem" role="alert">{advanceError}</p>}
      {unresolved && live && r.createdBy === meId && (
        <div className="card" style={{ padding: 10 }}>
          <div className="small">How is hole {hole.number} playing today?</div>
          <div className="btns" style={{ marginTop: 6 }}>{[hole.par, hole.altPar!].map((p) => <button key={p} className="btn quiet" onClick={() => send({ type: 'par', requestId: newId(), holeId: hole.id, par: p, at: nowIso() })}>Par {p}</button>)}</div>
        </div>
      )}
      {results.length>0&&<div className="live-game-summary">
        {summaries.slice(0,2).map(({g,res})=><div className="live-game" key={g.id}><b>{formatById(g.formatId)?.name}</b>{(g.formatId==='nassau'||g.formatId==='team_nassau')?<div className="nassau-summary">{res.lines.slice(0,3).map((l,i)=><div key={i}>{l.text}</div>)}</div>:<span>{res.headline}</span>}</div>)}
        {(results.length>2||results.some(({g,res})=>(g.formatId==='nassau'||g.formatId==='team_nassau')&&res.lines.length>3))&&<button className="link small" onClick={()=>setGameDetails(true)}>All game standings</button>}
        {gameDetails&&<Sheet title="Game standings" onClose={closeDetails}>{results.map(({g,res})=><section className="card" key={g.id}><b>{formatById(g.formatId)?.name}</b><p>{res.headline}</p>{res.lines.map((l,i)=><p className="small" key={i}>{l.text}</p>)}</section>)}</Sheet>}
      </div>}
      {needs.map(({ g, res }) => <Decision key={g.id} r={r} g={g} res={res} meId={meId} send={send} />)}

      {r.participants.map((p) => {
        const s = r.scores[p.id]?.[hole.id];
        const sum = participantSummary(r, p.id);
        const marks=handicapGroups.filter(g=>g.strokes[p.id]!==undefined);
        const distinct=new Set(marks.map(g=>g.strokes[p.id]));
        const mayWrite=writableHolePlayer(r,meId,guest,p.id);
        return (
          <section key={p.id+':'+hole.id} className="prow" aria-label={p.name}>
            <div className="who">
              <span className={`name${p.kind === 'ghost' ? ' ghost' : ''}`}>{nameOf(r, p)}</span>
              {snakes.has(p.id) && <span className="game-animal" role="img" aria-label="Snake holder" title="Last confirmed Snake holder">🐍</span>}
              {wolves.has(p.id) && <span className="game-animal" role="img" aria-label="Wolf on this hole" title="Wolf on this hole">🐺</span>}
              {(distinct.size===1?marks.slice(0,1):marks).map((g,i)=>{const st=g.strokes[p.id]??0;return (st!==0||distinct.size>1)&&<span key={i} className="dots" title={g.label} aria-label={`${g.label}: ${st} handicap strokes here`}>{distinct.size>1?g.label+': ':''}{st>0?'•'.repeat(Math.min(st,3))+(st>3?String(st):''):st<0?'+'+Math.abs(st):'0'}</span>;})}
              <span className="meta">{sum.played ? `${toParText(sum.toPar)} thru ${sum.played}` : ''}</span>
            </div>
            {mayWrite ? (
              <LivePlayerEntry name={p.name} hole={hole} s={s} disabled={locked} puttsRequired={requiresPutts(r,p.id,hole.id)} onPatch={patch=>score(p,patch)}/>
            ) : <div className="num readonly-score" aria-label={p.kind === 'ghost' && grossAt(r,p.id,hole.id)===null?'Shown after everyone scores this hole':undefined}>{grossAt(r,p.id,hole.id)??'–'}{p.kind!=='ghost'&&<span className="small muted"> · Putts {s?.putts??'–'}</span>}</div>}
          </section>
        );
      })}
      {live && missingPuttsHere.length > 0 && <p className="small muted" role="status">🐍 Putts needed: {missingPuttsHere.map(p => p.name).join(', ')}</p>}
      <div className="live-tools">{live && isPlayer(r, meId) && <div className="live-note"><NoteFab r={r} hole={hole} /></div>}</div>
    </div>
  );
}

// All three entry points open one detailed scoring sheet; common scores stay one tap away.
function LivePlayerEntry({name,hole,s,disabled,puttsRequired,onPatch}:{name:string;hole:HoleSpec;s?:HoleScore;disabled:boolean;puttsRequired:boolean;onPatch:(patch:Partial<HoleScore>)=>void}){
  const [open,setOpen]=useState(false);
  const close=useCallback(()=>setOpen(false),[]);
  const more=()=>setOpen(true);
  const gross=s?.gross??null,putts=s?.putts??null;
  const min=Math.max(1,putts??0,(s?.penalties??-1)+1);
  const maxPutts=Math.min(20,gross??20);
  const choices=Array.from({length:5},(_,i)=>hole.par-1+i).filter(n=>n>=1&&n<=99);
  return <>
    <div className="live-score-tap-group" role="group" aria-label={`Score for ${name}`}>
      <div className="tap-score" data-gross={gross??''}>
        <div className="tap-score-row">
          <button type="button" className="tap-score-label" aria-label="Score, open detailed score" aria-haspopup="dialog" aria-expanded={open} disabled={disabled} onClick={more}>{gross!==null&&!choices.includes(gross)?'Score '+gross:'Score'}</button>
          <div className="tap-score-options">
            {choices.map(n=><button key={n} type="button" className="tap-score-option" aria-label={`Score ${n}: ${n-hole.par===3?'Triple bogey':scoreLabel(n,hole.par)}`} aria-pressed={gross===n} disabled={disabled||n<min} onClick={()=>{if(n!==gross)onPatch({gross:n});}}>
              <span className={`tap-score-mark relative-${n-hole.par+1}`}>{n}</span>
            </button>)}
          </div>
        </div>
      </div>
    </div>
    <div className="stats">
      <div className="line">
        <button type="button" className={'tap-score-label'+(puttsRequired&&putts===null?' required-putts':'')} aria-label="Putts, open detailed score" aria-haspopup="dialog" aria-expanded={open} disabled={disabled} onClick={more}>Putts{puttsRequired&&putts===null?' *':''}</button>
        {[0,1,2,3].map(v=><button key={v} type="button" className="tap-putt" aria-pressed={putts===v} disabled={disabled||v>maxPutts} onClick={()=>onPatch({putts:putts===v?null:v})}><span>{v}</span></button>)}
        <button type="button" className="tap-putt" aria-label="Four or more putts" aria-pressed={putts!==null&&putts>=4} disabled={disabled||maxPutts<4} onClick={more}><span>{putts!==null&&putts>=4?putts:'4+'}</span></button>
        <button type="button" className="link small score-stats-toggle" aria-haspopup="dialog" aria-expanded={open} disabled={disabled} onClick={more}>More</button>
      </div>
    </div>
    {open&&<DetailedScore name={name} hole={hole} s={s} disabled={disabled} puttsRequired={puttsRequired} onPatch={onPatch} onClose={close}/>}
  </>;
}

function DetailStepper({label,value,initial,min,max,disabled,onPick,onClear}:{label:string;value:number|null;initial:number;min:number;max:number;disabled:boolean;onPick:(n:number)=>void;onClear?:()=>void}){
  const current=value??Math.min(max,Math.max(min,initial));
  return <div className="detail-stepper" role="group" aria-label={label} data-value={current}>
    <div className="detail-stepper-label">{label}{onClear&&value!==null&&<button type="button" className="link small" disabled={disabled} aria-label={`Clear ${label.toLowerCase()}`} onClick={onClear}>Clear</button>}</div>
    <div className="detail-counter">
      <button type="button" aria-label={`Decrease ${label.toLowerCase()}`} disabled={disabled||current<=min} onClick={()=>onPick(Math.max(min,current-1))}>−</button>
      {value===null?<button type="button" className="detail-value suggested" aria-label={`Record ${label.toLowerCase()} ${current}`} disabled={disabled} onClick={()=>onPick(current)}><strong>{current}</strong><small>Tap to set</small></button>:<span className="detail-value"><strong>{value}</strong></span>}
      <button type="button" aria-label={`Increase ${label.toLowerCase()}`} disabled={disabled||current>=max} onClick={()=>onPick(Math.min(max,current+1))}>+</button>
    </div>
  </div>;
}

function DetailedScore({name,hole,s,disabled,puttsRequired,onPatch,onClose}:{name:string;hole:HoleSpec;s?:HoleScore;disabled:boolean;puttsRequired:boolean;onPatch:(patch:Partial<HoleScore>)=>void;onClose:()=>void}){
  const gross=s?.gross??null,putts=s?.putts??null;
  const min=Math.max(1,putts??0,(s?.penalties??-1)+1);
  const maxPutts=Math.min(20,gross??20);
  const chip=(label:string,on:boolean,action:()=>void)=><button key={label} type="button" className={`chip${on?' on':''}`} aria-pressed={on} disabled={disabled} onClick={action}>{label}</button>;
  const direction=s?.teeDirection??'unknown',outcome=s?.teeOutcome??'unknown';
  return <Sheet title="Detailed Score" onClose={onClose}>
    <div className="detailed-score">
      <p className="small muted detail-context">{name} · Hole {hole.number} · Par {hole.par}</p>
      <div className="detail-score-grid">
        <DetailStepper label="Score" value={gross} initial={hole.par} min={min} max={99} disabled={disabled} onPick={n=>onPatch({gross:n})}/>
        <DetailStepper label="Putts" value={putts} initial={2} min={0} max={maxPutts} disabled={disabled} onPick={n=>onPatch({putts:n})} onClear={()=>onPatch({putts:null})}/>
      </div>
      {gross!==null&&<div className="small muted detail-score-caption">{gross-hole.par===3?'Triple bogey':scoreLabel(gross,hole.par)}</div>}
      {puttsRequired&&putts===null&&<p className="small required-putts">Putts required for Snake.</p>}
      <section className="detail-section" aria-label="Tee shot">
        <div className="label">Tee shot</div>
        {hole.par>=4&&<div className="detail-chips" role="group" aria-label="Tee direction">
          {(['left','center','right'] as const).map(v=>chip(v==='left'?'Left':v==='center'?'Fairway':'Right',direction===v,()=>{
            const next=direction===v?'unknown':v;
            onPatch({teeDirection:next,...(next==='center'?{teeOutcome:'fairway' as const}:outcome==='fairway'?{teeOutcome:'unknown' as const}:{})});
          }))}
        </div>}
        <div className="detail-chips" role="group" aria-label="Tee outcome">
          {([['rough','Rough'],['bunker','Bunker'],['ob','OB'],['water','Hazard']] as const).filter(([v])=>hole.par>=4||v!=='rough').map(([v,label])=>chip(label,outcome===v,()=>onPatch({teeOutcome:outcome===v?'unknown':v,...(outcome!==v&&direction==='center'?{teeDirection:'unknown' as const}:{})})))}
        </div>
      </section>
      <section className="detail-section" aria-label="Approach">
        <div className="label">Approach · Green in regulation</div>
        <div className="detail-chips" role="group" aria-label="Green in regulation">
          {([true,false] as const).map(v=>chip(v?'Hit':'Missed',s?.gir.source==='explicit'&&s.gir.value===v,()=>onPatch({gir:{value:s?.gir.source==='explicit'&&s.gir.value===v?null:v,source:'explicit'}})))}
        </div>
        {s?.gir.source==='derived'&&<div className="small muted">Calculated: {s.gir.value?'hit':'missed'}</div>}
      </section>
      <section className="detail-section" aria-label="Penalties and bunkers">
        <div className="detail-score-grid">
          <DetailStepper label="Penalties" value={s?.penalties??null} initial={0} min={0} max={Math.min(20,(gross??21)-1)} disabled={disabled} onPick={n=>onPatch({penalties:n})} onClear={()=>onPatch({penalties:null})}/>
          <DetailStepper label="Bunker shots" value={s?.bunkerShots??null} initial={0} min={0} max={20} disabled={disabled} onPick={n=>onPatch({bunkerShots:n})} onClear={()=>onPatch({bunkerShots:null})}/>
        </div>
      </section>
      <button type="button" className="btn primary block" onClick={onClose}>Done</button>
    </div>
  </Sheet>;
}

function Decision({ r, g, res, meId, send }: { r: Round; g: Round['games'][number]; res: GameResult; meId: string; send: Send }) {
  const need = res.needs!;
  const name = (pid: string) => r.participants.find((p) => p.id === pid)?.name ?? '?';
  const may = r.status === 'in_progress' && (r.createdBy === meId || r.participants.some((p) => p.memberId === meId && g.playerIds.includes(p.id)));
  type Bare<E> = E extends unknown ? Omit<E, 'at' | 'by'> : never;
  const ev = (e: Bare<GameEvent>) => send({ type: 'gameEvent', requestId: newId(), gameId: g.id, event: { ...e, at: nowIso(), by: meId } as GameEvent });
  if (need.kind === 'wolf') return (
    <div className="card" style={{ borderColor: 'var(--gold)' }}>
      <div className="small"><b>{name(need.from)}</b> is the Wolf on this hole.</div>
      {may && <div className="btns" style={{ marginTop: 8 }}>
        {need.options.filter((o) => o.startsWith('partner:')).map((o) => { const pid = o.slice(8); return <button key={o} className="btn quiet" onClick={() => ev({ type: 'wolf', holeId: need.holeId, wolf: need.from, choice: 'partner', partner: pid })}>With {name(pid)}</button>; })}
        <button className="btn quiet" onClick={() => ev({ type: 'wolf', holeId: need.holeId, wolf: need.from, choice: 'lone' })}>Lone Wolf</button>
        <button className="btn quiet" onClick={() => ev({ type: 'wolf', holeId: need.holeId, wolf: need.from, choice: 'blind' })}>Blind Wolf</button>
      </div>}
    </div>
  );
  return (
    <div className="card" style={{ borderColor: 'var(--gold)' }}>
      <div className="small">Snake: more than one three-putt here. Who putted last?</div>
      {may && <div className="btns" style={{ marginTop: 8 }}>{need.options.map((pid) => <button key={pid} className="btn quiet" onClick={() => ev({ type: 'snakeOrder', holeId: need.holeId, holder: pid })}>{name(pid)}</button>)}</div>}
    </div>
  );
}

// ------------------------------------------------------------------ Card

/** The scorecard. readOnly: for someone following the round (no links into scoring). */
export function ScoreCard({ r, readOnly = false }: { r: Round; readOnly?: boolean }) { return <CardTab r={r} readOnly={readOnly} />; }

function CardTab({ r, readOnly = false, meId, send }: { r: Round; readOnly?: boolean; meId?: string; send?: Send }) {
  const guest = useContext(GuestPid);
  const [entry,setEntry]=useState<CardEntry|null>(null);
  const closeEntry=useCallback(()=>setEntry(null),[]);
  const editable=(pid:string)=>!readOnly&&!!send&&meId!==undefined&&cardCanEdit(r,meId,guest,pid);
  const hasEditable=r.participants.some(p=>editable(p.id));
  const base = useContext(Base);
  const cur = nextHole(r).id;
  const [cardScope,setCardScope]=useState<'front'|'back'|'all'>(()=>r.holes.findIndex(h=>h.id===cur)>=9?'back':'front');
  const [cell,setCell]=useState<{title:string;detail:string}|null>(null);
  const closeCell=useCallback(()=>setCell(null),[]);
  const openEntry=(e:CardEntry)=>{ if(r.holes.length===18&&cardScope!=='all')setCardScope(r.holes.findIndex(h=>h.id===e.holeId)>=9?'back':'front');setEntry(e); };
  const startEntry=meId!==undefined&&hasEditable?firstCardEntry(r,meId,guest):null;
  const activePlayer=entry?r.participants.find(p=>p.id===entry.pid):null;
  const activeHole=entry?r.holes.find(h=>h.id===entry.holeId):null;
  const groups: Array<{ label: string; holes: HoleSpec[] } | null> = r.holes.length === 18
    ? [{ label: 'Out', holes: r.holes.slice(0, 9) }, { label: 'In', holes: r.holes.slice(9) }]
    : [{ label: 'Tot', holes: r.holes }];
  const cols: Array<{ kind: 'hole'; h: HoleSpec } | { kind: 'tot'; label: string; holes: HoleSpec[] }> = [];
  for (const g of groups) { if (!g || (r.holes.length===18 && cardScope!=='all' && g.label!==(cardScope==='front'?'Out':'In'))) continue; g.holes.forEach((h) => cols.push({ kind: 'hole', h })); cols.push({ kind: 'tot', label: g.label, holes: g.holes }); }
  if (r.holes.length === 18 && cardScope==='all') cols.push({ kind: 'tot', label: 'Tot', holes: r.holes });
  const sumPar = (hs: HoleSpec[]) => hs.reduce((a, h) => a + h.par, 0);
  const partial = (pid: string, hs: HoleSpec[]) => {
    const got = hs.filter((h) => grossAt(r, pid, h.id) != null);
    if (!got.length) return '–';
    const t = got.reduce((a, h) => a + (grossAt(r, pid, h.id) as number), 0);
    return got.length === hs.length ? String(t) : <span>{t}<small className="muted"> {got.length}/{hs.length}</small></span>;
  };
  // The games on this card: a match shows who leads after each hole as a row under the scores; every game shows its
  // standing and points under the card.
  const pname = (pid: string) => r.participants.find((p) => p.id === pid)?.name ?? '?';
  const strokeMap = new Map(r.holes.map(h=>[h.id,holeStrokes(r,h.id)]));
  const games = r.games.map((g) => { const res = safeResult(r, g); return { g, res, rows: gameCardRows(g.formatId, res, g.playerIds, pname), pts: pointsLine(res, g.playerIds, pname) }; });
  return (
    <>
      {r.holes.length===18&&<div className="picker-tabs" role="group" aria-label="Scorecard holes">{([['front','Front 9'],['back','Back 9'],['all','All 18']] as const).map(([id,label])=><button key={id} aria-pressed={cardScope===id} onClick={()=>setCardScope(id)}>{label}</button>)}</div>}
      {hasEditable&&<div className="card-entry-tools"><span className="small muted">Tap any editable score</span>{startEntry&&<button type="button" className="btn quiet" onClick={()=>openEntry(startEntry)}>Enter scores ›</button>}</div>}
      <div className="cardwrap">
        <table className="sc scorecard">
          <caption className="label" style={{ textAlign: 'left', padding: '0 0 6px' }}>Scorecard</caption>
          <thead><tr><th scope="col">Hole</th>{cols.map((c, i) => <th key={i} scope="col" className={c.kind === 'tot' ? 'tot' : c.h.id === cur ? 'cur' : ''}>{c.kind === 'hole' ? c.h.number : c.label}</th>)}<th scope="col">±</th></tr></thead>
          <tbody>
            <tr><td>Par</td>{cols.map((c, i) => <td key={i} className={c.kind === 'tot' ? 'tot' : ''}>{c.kind === 'hole' ? (r.unresolved.includes(c.h.id) ? `${c.h.par}/${c.h.altPar}` : c.h.par) : sumPar(c.holes)}</td>)}<td /></tr>
            <tr className="sub"><td>SI</td>{cols.map((c, i) => <td key={i} className={c.kind === 'tot' ? 'tot' : ''}>{c.kind === 'hole' ? c.h.si : ''}</td>)}<td /></tr>
            {r.participants.map((p) => {
              const sum = participantSummary(r, p.id);
              return (
                <tr key={p.id}>
                  <th scope="row" style={p.kind === 'ghost' ? { fontStyle: 'italic' } : undefined} title={nameOf(r, p)}>{p.name}</th>
                  {cols.map((c, i) => {
                    if (c.kind === 'tot') return <td key={i} className="tot">{partial(p.id, c.holes)}</td>;
                    const g = grossAt(r, p.id, c.h.id);
                    const mk = g != null && !r.unresolved.includes(c.h.id) ? markOf(g, c.h.par) : null;
                    const required=requiresPutts(r,p.id,c.h.id);
                    const missingPutts=required&&r.scores[p.id]?.[c.h.id]?.putts==null;
                    const label = `Hole ${c.h.number}: ${g ?? 'no score'}${mk && mk !== 'par' ? `, ${mk}` : ''}${missingPutts?', putts required':''}`;
                    const marks=(strokeMap.get(c.h.id)??[]).filter(x=>x.strokes[p.id]!==undefined);
                    const counts=[...new Set(marks.map(x=>x.strokes[p.id]!))];
                    const strokeTitle=marks.map(x=>x.label+': '+x.strokes[p.id]).join(' · ');
                    const inner = <><span className={`mk ${mk ?? ''}`}>{g ?? '–'}</span>{counts.some(n=>n!==0)&&<sup className="dots" title={strokeTitle} aria-label={strokeTitle}>{counts.length>1?'±':counts[0]!<0?'+':'•'.repeat(Math.min(counts[0]!,3))}</sup>}</>;
                    return <td key={i} className={c.h.id === cur && r.status === 'in_progress' ? 'cur' : ''}>
                      {editable(p.id)?<button type="button" className="card-score-entry" aria-label={`Edit ${p.name}, ${label}`} onClick={()=>openEntry({pid:p.id,holeId:c.h.id})}>{inner}{missingPutts&&<span className="card-putts-required" aria-hidden="true">*</span>}</button>:<span aria-label={label}>{inner}</span>}
                    </td>;
                  })}
                  <td className="num">{toParText(sum.toPar)}</td>
                </tr>
              );
            })}
            {!readOnly&&!guest&&meId!==undefined&&isPlayer(r,meId)&&<PrivateJournalRow key={r.id} r={r} columns={cols.map(c=>c.kind==='hole'?c.h:null)}/>}
            {games.some(x=>x.rows.length>0)&&<tr className="game-divider"><th scope="row">Games</th>{cols.map((_,i)=><td key={i}/>)}<td/></tr>}
            {games.flatMap(({g,rows})=>rows.map((row,k)=><tr key={g.id+':'+k} className="sub game">
              <th scope="row" title={row.label+' · '+row.key}>{row.label}</th>
              {cols.map((c,i)=>{
                if(c.kind==='tot')return <td key={i} className="tot">{gameRowTotal(row,c.holes.map(h=>h.id))}</td>;
                const mark=row.marks[c.h.id];
                return <td key={i}>{mark!==undefined&&<button type="button" className="card-game-cell" aria-label={row.label+' hole '+c.h.number+': '+mark} onClick={()=>setCell({title:row.label+' · Hole '+c.h.number,detail:(row.descriptions?.[c.h.id]??mark)+' · '+row.key})}>{mark}</button>}</td>;
              })}
              <td/>
            </tr>))}
          </tbody>
        </table>
      </div>
      {entry&&activePlayer&&activeHole&&meId!==undefined&&send&&editable(entry.pid)&&<CardEntrySheet key={entry.pid+':'+entry.holeId} player={activePlayer} hole={activeHole} score={r.scores[entry.pid]?.[entry.holeId]} requiredPutts={requiresPutts(r,entry.pid,entry.holeId)} onClose={closeEntry}
        holeLink={`#${base}/hole/${activeHole.number}`}
        onSave={async(patch,advance)=>{
          const ok=await send({type:'score',requestId:newId(),participantId:entry.pid,holeId:entry.holeId,patch,at:nowIso()});
          if(!ok)return false;
          // The current cell was just saved; find the next missing writable cell, never overwrite another card.
          const next=advance?nextCardEntry(r,meId,guest,entry):null;
          if(next)openEntry(next);else closeEntry();
          return true;
        }}/>}
      {cell&&<Sheet title={cell.title} onClose={closeCell}><p>{cell.detail}</p></Sheet>}
      {!readOnly&&!guest&&meId!==undefined&&isPlayer(r,meId)&&<a className="btn quiet block" href={'#'+base+'/journal'}>Private round journal ›</a>}
      <p className="small muted">Circles are under par, squares over par. A dot is a handicap stroke.{hasEditable ? ' Tap a score to enter or change it. An asterisk means putts are required.' : ''}</p>
      {games.length > 0 && (
        <section className="card" aria-label="Games on this round">
          <div className="label">Games</div>
          {games.map(({ g, res, rows, pts }) => (
            <div key={g.id} style={{ marginTop: 8 }}>
              <div className="lead-line"><span>{formatById(g.formatId)?.name ?? 'Game'}</span><span className="small muted">{res.status === 'complete' ? 'final' : res.status === 'in_progress' ? 'so far' : 'not started'}</span></div>
              <div className="title" style={{ font: '600 17px var(--display)' }}>{res.headline}</div>
              {(g.formatId === 'nassau' || g.formatId === 'team_nassau') && res.lines.map((l, i) => <div key={i} className="small">{l.text}</div>)}
              {pts && <div className="small num">Points: {pts}</div>}
              {rows.length>0&&<details className="small muted"><summary>Scorecard key</summary>{rows.map((row,i)=><div key={i}>{row.label}: {row.key}</div>)}</details>}
            </div>
          ))}
          {!readOnly && <p className="small muted" style={{ marginBottom: 0 }}><a href={`#${base}/games`}>Every hole, in Games</a></p>}
        </section>
      )}
    </>
  );
}

// ------------------------------------------------------------------ Games

function GamesTab({ r, meId, send, results }: { r: Round; meId: string; send: Send; results: Array<{ g: Round['games'][number]; res: GameResult }> }) {
  const [adding, setAdding] = useState(false);
  const name = (pid: string) => r.participants.find((p) => p.id === pid)?.name ?? '?';
  const players = r.participants.map((p) => ({ id: p.id, name: p.name, kind: p.kind, courseHandicap: p.courseHandicap }));
  const next = nextHoleIndex(r.holes, Object.fromEntries(r.participants.map((p) => [p.id, Object.fromEntries(Object.entries(r.scores[p.id] ?? {}).map(([h, x]) => [h, x.gross]))])), r.participants.filter((p) => p.canScore).map((p) => p.id));
  return (
    <>
      {!results.length && <Empty title="No games in this round"><p className="small">Games read the same scores you enter on the Hole screen.</p></Empty>}
      {results.map(({ g, res }) => (
        <details key={g.id} className="card">
          <summary style={{ cursor: 'pointer', listStyle: 'none' }}>
            <div className="label">{formatById(g.formatId)?.name}{res.status !== 'complete' ? ' · provisional' : ' · final'}</div>
            <div className="title" style={{ font: '600 19px var(--display)', margin: '4px 0' }}>{res.headline}</div>
            <div className="small muted">{g.playerIds.map(name).join(', ')}{g.holeIds.length !== r.holes.length ? ` · holes ${r.holes.find((h) => h.id === g.holeIds[0])?.number}–${r.holes.find((h) => h.id === g.holeIds.at(-1))?.number}` : ''}</div>
          </summary>
          {Object.keys(res.points).length > 0 && <div style={{ marginTop: 10 }}>{g.playerIds.map((pid) => <div key={pid} className="lead-line"><span>{name(pid)}</span><span className="num">{res.points[pid] ?? 0} pts</span></div>)}</div>}
          {res.lines.length > 0 && <ul className="list small" style={{ marginTop: 8 }}>{res.lines.map((l, i) => <li key={i} style={{ padding: '4px 0' }}><span className="num muted" style={{ display: 'inline-block', width: 28 }}>{l.number}</span>{l.text}</li>)}</ul>}
          <p className="small muted">{formatById(g.formatId)?.summary}</p>
        </details>
      ))}
      {r.status === 'in_progress' && r.createdBy === meId && <button className="btn quiet" onClick={() => setAdding(true)}>Add a game</button>}
      {adding && <GameSheet players={players} holes={r.holes} next={next} onClose={() => setAdding(false)} onAdd={async (g) => { if (await send({ type: 'addGame', requestId: newId(), gameId: newId(), formatId: g.formatId, settings: g.settings, playerIds: g.playerIds, holeIds: g.holeIds, at: nowIso() })) setAdding(false); }} />}
    </>
  );
}

// ------------------------------------------------------------------ Standings

function StandingsTab({ r, results }: { r: Round; results: Array<{ g: Round['games'][number]; res: GameResult }> }) {
  const rows = r.participants.map((p) => {
    const s = participantSummary(r, p.id);
    const st = strokesOn(r, p);
    const net = st ? r.holes.reduce((a, h) => a + (grossAt(r, p.id, h.id) != null && !r.unresolved.includes(h.id) ? st[h.id]! : 0), 0) : null;
    return { p, s, netToPar: s.toPar === null || net === null ? null : s.toPar - net };
  });
  const order = (k: 'gross' | 'net') => [...rows].sort((a, b) => {
    const va = k === 'gross' ? a.s.toPar : a.netToPar, vb = k === 'gross' ? b.s.toPar : b.netToPar;
    if (va === null) return vb === null ? 0 : 1;
    if (vb === null) return -1;
    return va - vb || b.s.played - a.s.played;
  });
  const table = (k: 'gross' | 'net') => (
    <div className="card">
      {order(k).map(({ p, s, netToPar }, i) => (
        <div key={p.id} className="lead-line"><span><span className="num muted">{i + 1}.</span> {p.name}</span><span className="num">{toParText(k === 'gross' ? s.toPar : netToPar)} <span className="muted">thru {s.played}</span></span></div>
      ))}
    </div>
  );
  return (
    <>
      <h3>Gross</h3>{table('gross')}
      {rows.some((x) => x.netToPar !== null) && <><h3>Net</h3>{table('net')}<p className="small muted">Net counts handicap strokes on the holes played so far. Players with no handicap are listed last.</p></>}
      {results.length > 0 && <><h3>Games</h3>{results.map(({ g, res }) => <div key={g.id} className="lead-line"><span>{formatById(g.formatId)?.name}</span><span>{res.headline}{res.status !== 'complete' ? ' (provisional)' : ''}</span></div>)}</>}
    </>
  );
}

// ------------------------------------------------------------------ Finish

function FinishTab({ r, meId, send }: { r: Round; meId: string; send: Send }) {
  const rev = finishReview(r);
  const mine = r.createdBy === meId;
  const guest = useContext(GuestPid);
  if (r.status !== 'in_progress' || guest) return (
    <>
      <h2>{r.status === 'in_progress' ? 'The round so far' : r.status === 'finished' ? 'Round finished' : 'Round deleted'}</h2>
      {r.participants.map((p) => { const s = participantSummary(r, p.id); return <div key={p.id} className="lead-line"><span>{p.name}</span><span className="num">{s.played ? `${s.gross} (${toParText(s.toPar)})` : '–'}{s.complete ? '' : ` · ${s.played}/${s.holes} holes`}</span></div>; })}
      {r.status === 'in_progress' && <p className="small muted">The scorekeeper finishes the round.</p>}
      {!guest && <RecapCard r={r} />}
      {!guest&&isPlayer(r,meId)&&r.status==='finished'&&<PrivateRoundReview r={r}/>}
      {mine && r.status === 'finished' && <button className="btn quiet" style={{ marginTop: 16 }} onClick={() => send({ type: 'status', requestId: newId(), status: 'in_progress', at: nowIso() })}>Reopen to fix a score</button>}
    </>
  );
  return (
    <>
      <h2>Finish the round</h2>
      {rev.complete ? <p>Every hole has a score.</p> : (
        <div className="card">
          <div className="label">Holes without a score</div>
          {rev.missing.map((m) => <div key={m.id} className="lead-line"><span>{m.name}</span><span className="num">{m.holes.length === r.holes.length ? 'none scored' : m.holes.join(', ')}</span></div>)}
          <p className="small muted">They stay blank. Nothing is filled in for you, and a partial round is kept as partial.</p>
        </div>
      )}
      {rev.missingPutts.length > 0 && <div className="card" role="alert">
        <div className="label required-putts">🐍 Required putts</div>
        {rev.missingPutts.map(p => <div key={p.id} className="row"><div className="grow">{p.name}</div><span className="small num">{p.holes.join(', ')}</span></div>)}
        <a className="btn quiet block" href={`#/play/round/${r.id}/hole/${rev.missingPutts[0]!.holes[0]}`}>Enter missing putts</a>
      </div>}
      {rev.unresolvedSnake && <p className="problem">Resolve who putted last on any tied Snake holes.</p>}
      {rev.provisional.length > 0 && <p className="small muted">{rev.provisional.length} game{rev.provisional.length > 1 ? 's are' : ' is'} not complete and will be saved as provisional.</p>}
      {r.unresolved.length > 0 && <p className="small muted">Some holes still have no par chosen; they are left out of to-par.</p>}
      {mine ? (
        <div className="btns" style={{ marginTop: 12 }}>
          <button className="btn primary" disabled={rev.missingPutts.length > 0 || rev.unresolvedSnake} onClick={() => send({ type: 'status', requestId: newId(), status: 'finished', at: nowIso() })}>Finish round</button>
        </div>
      ) : null}
      {mine ? (
        <>
          <p className="small muted" style={{ marginTop: 16 }}>Not playing this round after all?</p>
          <DeleteRound r={r} send={send} />
        </>
      ) : <p className="small muted">The scorekeeper finishes the round.</p>}
    </>
  );
}

// ------------------------------------------------------------------ Leaving and deleting

/** Back from a round you keep score for: pause it (it stays under Play to pick up later), delete it, or keep playing. */
function LeaveSheet({ r, send, onClose }: { r: Round; send: Send; onClose: () => void }) {
  const left = r.holes.length - r.holes.filter((h) => r.participants.filter((p) => p.canScore).every((p) => r.scores[p.id]?.[h.id]?.gross != null)).length;
  return (
    <Sheet title="Leave this round?" onClose={onClose}>
      <p className="small">{left ? `${left} of ${r.holes.length} holes still to score.` : 'Every hole is scored.'} Pause it to pick it up later from Play, or delete it.</p>
      <div className="btns" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
        <a className="btn primary block" href="#/play">Pause round</a>
        <button className="btn quiet block" onClick={onClose}>Keep playing</button>
      </div>
      <DeleteRound r={r} send={send} />
    </Sheet>
  );
}

/**
 * Delete a round you keep score for. The round is set aside (stopped): it leaves every list and never counts
 * anywhere, and its scores stay in the round's own history, as every score change does.
 */
export function DeleteRound({ r, send, after = '#/play' }: { r: Round; send: Send; after?: string }) {
  const [sure, setSure] = useState(false);
  if (!sure) return <button className="btn danger block" style={{ marginTop: 10 }} onClick={() => setSure(true)}>Delete round</button>;
  return (
    <div className="card" style={{ marginTop: 10, borderColor: 'var(--rust)' }} role="alert">
      <p className="small" style={{ marginTop: 0 }}>Delete this round at {r.layout.courseName}? It comes off your rounds, its games end, and it never counts anywhere. This cannot be undone in the app.</p>
      <div className="btns">
        <button className="btn danger" onClick={async () => { if (await send({ type: 'status', requestId: newId(), status: 'abandoned', at: nowIso() })) go(after.replace(/^#/, '')); }}>Yes, delete it</button>
        <button className="btn quiet" onClick={() => setSure(false)}>Cancel</button>
      </div>
    </div>
  );
}
