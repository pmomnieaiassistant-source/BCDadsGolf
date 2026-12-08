// Add a game: one scrollable list of formats (no hard-coded favourite), participants, hole scope and the format's own rules.
import { useMemo, useState } from 'react';
import { useApi } from '../app/backend';
import { formatById } from '../domain/games/registry';
import './game-picker.css';
import { catalog, NEW_GAMES, CLASSIC_GAMES } from '../domain/games/registry';
import { scopeOptions } from '../domain/games/scope';
import { FLAGS } from '../app/flags';
import type { FieldSpec, GamePlayer } from '../domain/games/types';
import type { HoleSpec } from '../domain/golf/types';
import { Seg, Sheet } from './ui';

export interface NewGame { formatId: string; settings: Record<string, unknown>; playerIds: string[]; holeIds: string[] }

export function GameSheet({ players, holes, next = 0, onAdd, onClose }: { players: GamePlayer[]; holes: HoleSpec[]; next?: number; onAdd: (g: NewGame) => void; onClose: () => void }) {
  const { me } = useApi();
  const storageKey = 'press2.game-favorites:' + me.id;
  const [favorites, setFavorites] = useState<string[]>(() => { try { const v: unknown = JSON.parse(localStorage.getItem(storageKey) ?? '[]'); return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []; } catch { return []; } });
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState<'suggested'|'favorites'|'all'>('suggested');
  const [formatId, setFormatId] = useState('match');
  const [configuring, setConfiguring] = useState(false);
  const [picked, setPicked] = useState<string[]>(players.slice(0, 2).map((p) => p.id));
  const scopes = useMemo(() => scopeOptions(holes, next), [holes, next]);
  const [scope, setScope] = useState<string>(next > 0 ? (scopes.find((o) => o.key === 'rest' || o.key === 'back')?.key ?? 'all') : 'all');
  const [values, setValues] = useState<Record<string, unknown>>({});
  const [team1, setTeam1] = useState<string[]>([]);
  const [problem, setProblem] = useState<string | null>(null);

  const chosen = scopes.find((o) => o.key === scope) ?? scopes[0]!;
  const scoped = holes.filter((h) => chosen.holeIds.includes(h.id));
  const ctx = { holes: scoped, players: players.filter((p) => picked.includes(p.id)), mode: { asynchronous: false, crossCourse: false } };
  const off = [...(FLAGS.newGames || FLAGS.designLab ? [] : NEW_GAMES), ...(FLAGS.classicGames || FLAGS.designLab ? [] : CLASSIC_GAMES)];
  const list = catalog(ctx, off);
  // Suggestions use the actual available group and scopes, not the initial two-player configuration.
  const choices = catalog({holes: scoped, players, mode: ctx.mode}, off).map(({format}) => {
    const eligiblePlayers = players.filter(p => (format.compatibility.ghost || p.kind !== 'ghost') && (!format.compatibility.needsHandicap || p.courseHandicap!==null)).slice(0, format.compatibility.maxPlayers);
    const validScope = scopes.find(o => o.key === scope && (!format.compatibility.holes || o.holeIds.length === format.compatibility.holes)) ?? scopes.find(o => !format.compatibility.holes || o.holeIds.length === format.compatibility.holes);
    const reasons = catalog({holes: holes.filter(h => validScope?.holeIds.includes(h.id)), players: eligiblePlayers, mode: ctx.mode},off).find(x=>x.format.id===format.id)!.reasons;
    if (!validScope && !reasons.length) reasons.push('No matching hole scope.');
    return {format,eligiblePlayers,validScope,reasons};
  });
  const select = (id: string) => {
    const c = choices.find(x=>x.format.id===id);
    if(!c || c.reasons.length || !c.validScope) return;
    setFormatId(id); setPicked(c.eligiblePlayers.map(p=>p.id)); setScope(c.validScope.key);
    setValues({}); setTeam1([]); setProblem(null); setConfiguring(true);
  };
  const favorite = (id:string) => {
    const next = favorites.includes(id) ? favorites.filter(x=>x!==id) : [...favorites,id];
    setFavorites(next); try { localStorage.setItem(storageKey, JSON.stringify(next)); } catch { /* session only */ }
  };
  const priority = players.length===2 ? ['match','nassau','skins','snake','stroke','stableford'] : players.length===3 ? ['nines','skins','wolf','snake','quota','stroke','stableford','match'] : ['fourball','team_nassau','wolf','lowhigh','vegas','sixes','lowtotal','quota','skins','snake','stroke','stableford','nassau','match'];
  const normalized = query.trim().toLowerCase();
  const shown = normalized ? choices.filter(x=>(x.format.name+' '+x.format.summary).toLowerCase().includes(normalized)) : tab==='favorites' ? choices.filter(x=>favorites.includes(x.format.id)) : tab==='all' ? choices : choices.filter(x=>!x.reasons.length).sort((a,b)=>(priority.indexOf(a.format.id)<0?99:priority.indexOf(a.format.id))-(priority.indexOf(b.format.id)<0?99:priority.indexOf(b.format.id))).slice(0,5);
  const entry = list.find((x) => x.format.id === formatId)!;
  const f = entry.format;

  const set = (k: string, v: unknown) => setValues((s) => ({ ...s, [k]: v }));
  const value = (k: string) => (k in values ? values[k] : (f.defaults as Record<string, unknown>)[k]);

  const add = () => {
    setProblem(null);
    if (entry.reasons.length) { setProblem(entry.reasons[0]!); return; }
    const raw: Record<string, unknown> = { ...values };
    if (f.fields.some((x) => x.kind === 'teams')) {
      if (team1.length !== 2 || team1.some(id=>!picked.includes(id))) { setProblem('Pick the two players on the first team.'); return; }
      raw.teams = [team1, picked.filter((id) => !team1.includes(id))];
    }
    try {
      const settings = f.validateSettings(raw, ctx) as Record<string, unknown>;
      onAdd({ formatId: f.id, settings, playerIds: picked, holeIds: scoped.map((h) => h.id) });
    } catch (e) { setProblem((e as Error).message); }
  };

  if (!configuring) return <Sheet title="Add a game" onClose={onClose}>
    <div className="game-picker"><p className="small muted picker-context">{players.length} golfers · {holes.length} holes</p>
    <label className="field"><input type="search" aria-label="Find a game" placeholder="Search games" value={query} onChange={e=>setQuery(e.target.value)} /></label>
    <div className="picker-tabs" role="group" aria-label="Game list">{([['suggested','Suggested'],['favorites','Favorites'],['all','A–Z']] as const).map(([id,label])=><button key={id} aria-pressed={tab===id&&!normalized} onClick={()=>{setTab(id);setQuery('');}}>{label}</button>)}</div>
    <ul className="list">{shown.map(({format,reasons,eligiblePlayers})=><li key={format.id} className="picker-item"><button className="picker-select" type="button" aria-label={'Choose '+format.name} disabled={!!reasons.length} onClick={()=>select(format.id)}><span className="picker-name">{format.name}</span><span className="small muted">{reasons[0] ?? format.summary}</span>{!reasons.length&&eligiblePlayers.length!==players.length&&<span className="small muted">Select {eligiblePlayers.length} golfers</span>}</button><button className="picker-star" aria-label={(favorites.includes(format.id)?'Remove favorite: ':'Favorite: ')+format.name} aria-pressed={favorites.includes(format.id)} onClick={()=>favorite(format.id)}>{favorites.includes(format.id)?'★':'☆'}</button></li>)}</ul>
    {!shown.length&&<p className="small muted">{normalized?'No matching games.':tab==='favorites'?'Star your favorite games to keep them here.':'No suggested games. Browse A–Z.'}</p>}
    </div></Sheet>;
  return (
    <Sheet title={formatById(formatId)?.name ?? 'Game settings'} onClose={onClose}>
      <button className="link" onClick={()=>{setConfiguring(false);setProblem(null);}}>‹ All games</button>
      <p className="small muted" style={{ marginTop: -4 }}>{f.summary}</p>
      {entry.reasons.map((r) => <p key={r} className="problem">{r}</p>)}

      <div className="label" style={{ marginTop: 14 }}>Players</div>
      {players.map((p) => (
        <label key={p.id} className="check"><input type="checkbox" checked={picked.includes(p.id)} onChange={(e) => { setPicked((s) => (e.target.checked ? [...s, p.id] : s.filter((x) => x !== p.id))); setTeam1(s=>s.filter(id=>id!==p.id)); }} />{p.name}{p.courseHandicap === null ? <span className="small muted">no handicap</span> : <span className="small muted num">plays off {p.courseHandicap}</span>}</label>
      ))}

      {scopes.length > 1 && (<><div className="label" style={{ margin: '14px 0 6px' }}>Holes</div>
        {scopes.length <= 3 ? <Seg label="Holes" value={scope} onChange={setScope} options={scopes.map((o) => [o.key, o.label] as [string, string])} />
          : <label className="field" style={{ marginTop: 0 }}><span>Which holes</span><select value={scope} onChange={(e) => setScope(e.target.value)}>{scopes.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}</select></label>}</>)}

      {f.fields.length > 0 && <div className="label" style={{ marginTop: 16 }}>Rules</div>}
      {f.fields.map((fs) => <Field key={fs.key} fs={fs} value={value(fs.key)} onChange={(v) => set(fs.key, v)} players={players.filter((p) => picked.includes(p.id))} team1={team1} setTeam1={setTeam1} />)}

      {problem && <p className="problem" role="alert">{problem}</p>}
      <button className="btn primary block" style={{ marginTop: 12 }} onClick={add}>Add {f.name}</button>
    </Sheet>
  );
}

function Field({ fs, value, onChange, players, team1, setTeam1 }: { fs: FieldSpec; value: unknown; onChange: (v: unknown) => void; players: GamePlayer[]; team1: string[]; setTeam1: (t: string[]) => void }) {
  if (fs.kind === 'boolean') return <label className="check"><input type="checkbox" checked={value === true} onChange={(e) => onChange(e.target.checked)} />{fs.label}</label>;
  if (fs.kind === 'teams') return (
    <div className="field"><span>First team (the others are the second team)</span>
      {players.map((p) => <label key={p.id} className="check"><input type="checkbox" checked={team1.includes(p.id)} onChange={(e) => setTeam1(e.target.checked ? [...team1, p.id] : team1.filter((x) => x !== p.id))} />{p.name}</label>)}
    </div>
  );
  if (fs.kind === 'choice') return <label className="field"><span>{fs.label}</span><select value={String(value)} onChange={(e) => onChange(e.target.value)}>{fs.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></label>;
  const suffix = fs.kind === 'percent' ? ' (%)' : '';
  return (
    <label className="field"><span>{fs.label}{suffix}</span>
      <input inputMode="numeric" value={value == null ? '' : String(value)} placeholder={fs.kind === 'integer' && fs.nullable ? 'None' : ''}
        onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))} />
      {fs.help && <small className="small muted">{fs.help}</small>}
    </label>
  );
}
