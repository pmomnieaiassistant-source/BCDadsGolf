// A live round: Hole | Card | Games | Standings, and Finish. Scores are the one canonical gross per player and hole.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { newId, nowIso, useApi } from '../app/backend';
import { go } from '../app/router';
import { GameSheet } from '../components/GameSheet';
import { Empty, Sheet, Top } from '../components/ui';
import type { RoundCommand } from '../data/backend';
import { gameCardRows, gameRowTotal, pointsLine } from '../domain/games/cardRow';
import { cardCanEdit, firstCardEntry, nextCardEntry, type CardEntry } from '../domain/round/cardEntry';
import { CardEntrySheet } from '../components/CardEntrySheet';
import { formatById } from '../domain/games/registry';
import { wolfForHole } from '../domain/games/formats';
import { nextHoleIndex } from '../domain/games/scope';
import type { GameEvent, GameResult } from '../domain/games/types';
import { allocateStrokes } from '../domain/golf/handicap';
import { markOf, quickScores, toParText } from '../domain/golf/scores';
import type { HoleScore, HoleSpec } from '../domain/golf/types';
import { canWrite, finishReview, gameResult, ghostGross, nextHole, participantSummary, requiresPutts, type Participant, type Round } from '../domain/round/round';
import { ghostLabel } from '../domain/ghost/ghost';
import { NoteFab, NotesTab } from '../components/Journal';
import { SyncBar } from '../components/SyncBar';
import { ScanCard } from '../components/ScanCard';
import { RecapCard } from '../components/AiReadings';
import { SayScores } from '../components/SayScores';
import { GuestCards } from '../components/GuestCards';
import { useLedger } from '../data/ledger';
import { RoundMoney } from './Money';

const grossAt = (r: Round, pid: string, holeId: string) => (r.ghosts?.[pid] ? ghostGross(r, pid, holeId) : r.scores[pid]?.[holeId]?.gross ?? null);
const nameOf = (r: Round, p: Participant) => (r.ghosts?.[p.id] ? ghostLabel(r.ghosts[p.id]!) : p.name);

type Send = (c: RoundCommand) => Promise<boolean>;
/** Only golfers in the round keep a journal on it (a guest or ghost has no account). */
const isPlayer = (r: Round, meId: string) => r.participants.some((p) => p.kind === 'member' && p.memberId === meId);
/** Where this round's screens live (no leading #). The design lab mounts rounds under its own path. */
const Base = createContext('');
/** On a guest's scorecard link: the guest's own card id (the only card they can enter). */
const GuestPid = createContext<string | null>(null);

export function RoundScreen({ id, tab, arg, basePath, guestPid }: { id: string; tab: string; arg?: string; basePath?: string; guestPid?: string }) {
  const { api, me } = useApi();
  const [r, setR] = useState<Round | null | undefined>(undefined);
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

  const send: Send = useCallback(async (c) => {
    setStatus({ text: 'Saving…' });
    try { setR(await api.command(id, c)); setStatus({ text: 'Saved' }); return true; }
    catch (e) { setStatus({ text: (e as Error).message, bad: true }); return false; }
  }, [api, id]);

  const results = useMemo(() => (r ? r.games.map((g) => ({ g, res: safeResult(r, g) })) : []), [r]);
  const ledger = useLedger();

  if (r === undefined) return <main aria-busy="true"><Top back="#/play" /></main>;
  if (r === null) return <main><Top back="#/play" /><Empty title="This round is not on this phone"><p className="small">Rounds are kept on the phone that started them until the shared server is switched on.</p><a className="btn" href="#/play">Back to Play</a></Empty></main>;

  const base = '#' + (basePath ?? `/play/round/${r.id}`);
  const guest = guestPid ?? null;
  const tabs: Array<[string, string]> = [['hole', 'Hole'], ['card', 'Card'], ['games', 'Games'], ['standings', 'Standings'], ...(!guest && isPlayer(r, me.id) ? [['journal', 'Notes'] as [string, string]] : []), ['finish', r.status === 'in_progress' && !guest ? 'Finish' : 'Round']];
  const ctx = `${r.layout.courseName}${r.layout.tee ? ` · ${r.layout.tee.name}` : ''}${r.holes.length === 9 && r.layout.holes.length === 18 ? (r.scope === 'front' ? ' · front 9' : ' · back 9') : ''}`;
  return (
    <Base.Provider value={base.slice(1)}>
    <GuestPid.Provider value={guest}>
    <main>
      <Top back={guest ? undefined : '#/play'} onBack={!guest && r.status === 'in_progress' && r.createdBy === me.id && !basePath ? () => setLeaving(true) : undefined} title="The Press" ctx={ctx} />
      {leaving && !guest && <LeaveSheet r={r} send={send} onClose={() => setLeaving(false)} />}
      <SyncBar round={r} onChanged={() => void api.round(id).then((x) => x && setR(x))} />
      <nav className="rtabs" aria-label="Round">{tabs.map(([k, t]) => <a key={k} href={`${base}/${k}`} aria-current={tab === k ? 'page' : undefined}>{t}</a>)}</nav>
      {r.status !== 'in_progress' && tab !== 'finish' && <p className="small muted">This round is {r.status === 'finished' ? 'finished' : 'deleted'}. Scores are read-only.</p>}
      {tab === 'hole' && <HoleTab r={r} meId={me.id} n={arg ? Number(arg) : null} send={send} results={results} />}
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

function HoleTab({ r, meId, n, send, results }: { r: Round; meId: string; n: number | null; send: Send; results: Array<{ g: Round['games'][number]; res: GameResult }> }) {
  const hole = (n && r.holes.find((h) => h.number === n)) || nextHole(r);
  const idx = r.holes.indexOf(hole);
  const strip = useRef<HTMLDivElement>(null);
  const base = useContext(Base);
  const guest = useContext(GuestPid);
  useEffect(() => { strip.current?.querySelector('[aria-current=step]')?.scrollIntoView({ inline: 'center', block: 'nearest' }); }, [hole.id]);
  // Pin the hole in the address so scoring the last player never moves the screen to the next hole by itself.
  useEffect(() => { if (!n) go(`${base}/hole/${hole.number}`, true); }, [n, base, hole.number]);
  const [more, setMore] = useState<Participant | null>(null);
  const live = r.status === 'in_progress';
  const unresolved = r.unresolved.includes(hole.id);
  const touch = useRef<number | null>(null);
  const goHole = (h: HoleSpec | undefined) => h && go(`${base}/hole/${h.number}`, true);

  const score = (p: Participant, patch: Partial<HoleScore>) => send({ type: 'score', requestId: newId(), participantId: p.id, holeId: hole.id, patch, at: nowIso() });
  const needs = results.filter(({ res }) => res.needs && res.needs.holeId === hole.id);
  const wolves = new Set(results.filter(({g}) => g.formatId === 'wolf').map(({g}) => wolfForHole(g.playerIds, g.holeIds, g.events, hole.id)));
  // The snake result reports the last confirmed holder; missing putts never create a guessed holder.
  const snakes = new Set(results.filter(({g}) => g.formatId === 'snake' && g.holeIds.includes(hole.id)).map(({res}) => (res.detail as {holder?: string | null} | undefined)?.holder));
  const missingPuttsHere = r.participants.filter(p => requiresPutts(r, p.id, hole.id) && r.scores[p.id]?.[hole.id]?.putts == null);


  return (
    <div onTouchStart={(e) => { touch.current = e.touches[0]!.clientX; }} onTouchEnd={(e) => {
      const x0 = touch.current; touch.current = null;
      if (x0 === null) return;
      const dx = e.changedTouches[0]!.clientX - x0;
      if (Math.abs(dx) > 70) goHole(r.holes[idx + (dx < 0 ? 1 : -1)]);
    }}>
      <div className="strip" ref={strip} role="list" aria-label="Holes">
        {r.holes.map((h) => {
          const done = r.participants.filter((p) => p.canScore).every((p) => r.scores[p.id]?.[h.id]?.gross != null && (!requiresPutts(r, p.id, h.id) || r.scores[p.id]?.[h.id]?.putts != null));
          return <button key={h.id} role="listitem" className={done ? 'done' : ''} aria-current={h.id === hole.id ? 'step' : undefined} aria-label={`Hole ${h.number}${done ? ', scored' : ''}`} onClick={() => goHole(h)}>{h.number}</button>;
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
      {unresolved && live && r.createdBy === meId && (
        <div className="card" style={{ padding: 10 }}>
          <div className="small">How is hole {hole.number} playing today?</div>
          <div className="btns" style={{ marginTop: 6 }}>{[hole.par, hole.altPar!].map((p) => <button key={p} className="btn quiet" onClick={() => send({ type: 'par', requestId: newId(), holeId: hole.id, par: p, at: nowIso() })}>Par {p}</button>)}</div>
        </div>
      )}
      {results.length > 0 && <div className="gamechips">{results.map(({ g, res }) => <span key={g.id} className="chip">{formatById(g.formatId)?.name}: {res.headline}</span>)}</div>}
      {needs.map(({ g, res }) => <Decision key={g.id} r={r} g={g} res={res} meId={meId} send={send} />)}

      {r.participants.map((p) => {
        const s = r.scores[p.id]?.[hole.id];
        const sum = participantSummary(r, p.id);
        const st = strokesOn(r, p)?.[hole.id] ?? 0;
        const mayWrite = live && (guest ? p.id === guest : canWrite(r, meId, p.id));
        return (
          <section key={p.id} className="prow" aria-label={p.name}>
            <div className="who">
              <span className={`name${p.kind === 'ghost' ? ' ghost' : ''}`}>{nameOf(r, p)}</span>
              {snakes.has(p.id) && <span className="game-animal" role="img" aria-label="Snake holder" title="Last confirmed Snake holder">🐍</span>}
              {wolves.has(p.id) && <span className="game-animal" role="img" aria-label="Wolf on this hole" title="Wolf on this hole">🐺</span>}
              {st > 0 && <span className="dots" aria-label={`${st} handicap stroke${st > 1 ? 's' : ''} here`}>{'•'.repeat(Math.min(st, 3))}</span>}
              {st < 0 && <span className="dots" aria-label="gives a stroke back here">+</span>}
              <span className="meta">{sum.played ? `${toParText(sum.toPar)} thru ${sum.played}` : ''}</span>
            </div>
            {mayWrite ? (
              <>
                <div className="scores" role="group" aria-label={`Score for ${p.name}`}>
                  {quickScores(hole.par).map((g) => <button key={g} className={g === hole.par ? 'par' : ''} aria-pressed={s?.gross === g} onClick={() => score(p, { gross: g })}>{g}</button>)}
                  <button className="more" aria-pressed={s?.gross != null && !quickScores(hole.par).includes(s.gross)} onClick={() => setMore(p)}>{s?.gross != null && !quickScores(hole.par).includes(s.gross) ? s.gross : 'More'}</button>
                </div>
                {(guest ? p.id === guest : p.memberId === meId || r.createdBy === meId) && <Stats hole={hole} s={s} open={false} showPutts={guest ? true : p.memberId === meId} puttsRequired={requiresPutts(r, p.id, hole.id)} onPatch={(patch) => score(p, patch)} />}
              </>
            ) : <div className="num" style={{ fontSize: 22 }} aria-label={p.kind === 'ghost' && grossAt(r, p.id, hole.id) === null ? 'Shown after everyone scores this hole' : undefined}>{grossAt(r, p.id, hole.id) ?? '–'}</div>}
          </section>
        );
      })}
      {live && missingPuttsHere.length > 0 && <p className="small muted" role="status">🐍 Putts needed: {missingPuttsHere.map(p => p.name).join(', ')}</p>}
      {live && !guest && <SayScores r={r} meId={meId} hole={hole} send={send} />}
      <div className="holenav">
        <button className="btn quiet" disabled={idx === 0} onClick={() => goHole(r.holes[idx - 1])}>‹ Hole {r.holes[idx - 1]?.number ?? ''}</button>
        {idx < r.holes.length - 1
          ? <button className="btn" onClick={() => goHole(r.holes[idx + 1])}>Hole {r.holes[idx + 1]!.number} ›</button>
          : <a className="btn primary" href={`#${base}/finish`}>Finish</a>}
      </div>
      {live && isPlayer(r, meId) && <><div style={{ height: 76 }} aria-hidden="true" /><NoteFab r={r} hole={hole} /></>}
      {more && <NumberSheet title={`${more.name}, hole ${hole.number}`} value={r.scores[more.id]?.[hole.id]?.gross ?? null} onClose={() => setMore(null)} onPick={async (v) => { if (await score(more, { gross: v })) setMore(null); }} />}
    </div>
  );
}

const TROUBLE = ['bunker', 'ob', 'water'] as const;

function Stats({ hole, s, open, showPutts = false, puttsRequired = false, onPatch }: { hole: HoleSpec; s: HoleScore | undefined; open: boolean; showPutts?: boolean; puttsRequired?: boolean; onPatch: (p: Partial<HoleScore>) => void }) {
  const [show, setShow] = useState(open);
  const [exact, setExact] = useState(false);
  if (!show && !puttsRequired && !showPutts) return <button className="link small" onClick={() => setShow(true)}>Add stats</button>;
  const chip = (on: boolean, label: string, f: () => void, aria?: string) => <button key={label} className={`chip${on ? ' on' : ''}`} aria-pressed={on} aria-label={aria} onClick={f}>{label}</button>;
  const putts = s?.putts ?? null;
  return (
    <div className="stats">
      <div className="line"><span className={`label${puttsRequired && putts === null ? ' required-putts' : ''}`}>Putts{puttsRequired && putts === null ? ' *' : ''}</span>
        {[0, 1, 2, 3].map((v) => chip(putts === v, String(v), () => onPatch({ putts: putts === v ? null : v })))}
        {chip(putts !== null && putts >= 4, putts !== null && putts >= 4 ? String(putts) : '4+', () => setExact(true), 'Four or more putts')}
      </div>
      <button className="link small score-stats-toggle" onClick={() => setShow(v=>!v)}>{show?'Hide extra stats':'More stats'}</button>
      {show && <>
      {hole.par >= 4 && (
        <div className="line"><span className="label">Tee</span>
          {/* Fairway and a tee-shot trouble cannot both be true: picking one clears the other. */}
          {([['left', 'Left'], ['center', 'Fairway'], ['right', 'Right']] as const).map(([v, t]) => chip(s?.teeDirection === v, t, () => onPatch({ teeDirection: s?.teeDirection === v ? 'unknown' : v, ...(v === 'center' && s?.teeDirection !== v && TROUBLE.includes(s?.teeOutcome as never) ? { teeOutcome: 'fairway' as const } : {}) })))}
        </div>
      )}
      <div className="line"><span className="label">{hole.par >= 4 ? 'Trouble' : 'Tee'}</span>
        {([['bunker', 'Bunker'], ['ob', 'OB'], ['water', 'Hazard']] as const).map(([v, t]) => chip(s?.teeOutcome === v, t, () => onPatch(s?.teeOutcome === v ? { teeOutcome: 'unknown' } : { teeOutcome: v, ...(s?.teeDirection === 'center' ? { teeDirection: 'unknown' as const } : {}) }), `Tee shot: ${t === 'Hazard' ? 'penalty area or water' : t === 'OB' ? 'out of bounds' : 'bunker'}`))}
      </div>
      <div className="line"><span className="label">Green</span>
        {chip(s?.gir.source === 'explicit' && s.gir.value === true, 'Hit', () => onPatch({ gir: { value: s?.gir.source === 'explicit' && s.gir.value === true ? null : true, source: 'explicit' } }), 'Green in regulation: yes')}
        {chip(s?.gir.source === 'explicit' && s.gir.value === false, 'Missed', () => onPatch({ gir: { value: s?.gir.source === 'explicit' && s.gir.value === false ? null : false, source: 'explicit' } }), 'Green in regulation: no')}
        {s?.gir.source === 'derived' && <span className="small muted">Worked out: {s.gir.value ? 'hit' : 'missed'}</span>}
      </div>
      </>}
      {exact && <NumberSheet title="Putts" min={4} max={20} value={putts} onClose={() => setExact(false)} onPick={(v) => { onPatch({ putts: v }); setExact(false); }} />}
    </div>
  );
}

function NumberSheet({ title, value, onPick, onClose, min = 1, max = 99 }: { title: string; value: number | null; onPick: (v: number | null) => void; onClose: () => void; min?: number; max?: number }) {
  const [typed, setTyped] = useState('');
  const quick = Array.from({ length: Math.min(15, max - min + 1) }, (_, i) => min + i);
  const t = Number(typed);
  const ok = typed !== '' && Number.isInteger(t) && t >= min && t <= max;
  return (
    <Sheet title={title} onClose={onClose}>
      <div className="numpad">{quick.map((v) => <button key={v} aria-pressed={value === v} onClick={() => onPick(v)}>{v}</button>)}</div>
      <label className="field"><span>Or type a number ({min} to {max})</span><input inputMode="numeric" value={typed} onChange={(e) => setTyped(e.target.value.replace(/\D/g, ''))} /></label>
      {typed !== '' && !ok && <p className="problem">Enter a whole number from {min} to {max}.</p>}
      <div className="btns"><button className="btn primary" disabled={!ok} onClick={() => onPick(t)}>Use {ok ? t : ''}</button>{value !== null && <button className="btn danger" onClick={() => onPick(null)}>Clear</button>}</div>
    </Sheet>
  );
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
              const st = strokesOn(r, p);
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
                    const inner = <><span className={`mk ${mk ?? ''}`}>{g ?? '–'}</span>{(st?.[c.h.id] ?? 0) > 0 && <sup className="dots" aria-hidden="true">•</sup>}</>;
                    return <td key={i} className={c.h.id === cur && r.status === 'in_progress' ? 'cur' : ''}>
                      {editable(p.id)?<button type="button" className="card-score-entry" aria-label={`Edit ${p.name}, ${label}`} onClick={()=>openEntry({pid:p.id,holeId:c.h.id})}>{inner}{missingPutts&&<span className="card-putts-required" aria-hidden="true">*</span>}</button>:<span aria-label={label}>{inner}</span>}
                    </td>;
                  })}
                  <td className="num">{toParText(sum.toPar)}</td>
                </tr>
              );
            })}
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
