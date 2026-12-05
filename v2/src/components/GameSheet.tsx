// Add a game: one scrollable list of formats (no hard-coded favourite), participants, hole scope and the format's own rules.
import { useMemo, useState } from 'react';
import { catalog, NEW_GAMES } from '../domain/games/registry';
import { scopeOptions } from '../domain/games/scope';
import { FLAGS } from '../app/flags';
import type { FieldSpec, GamePlayer } from '../domain/games/types';
import type { HoleSpec } from '../domain/golf/types';
import { Seg, Sheet } from './ui';

export interface NewGame { formatId: string; settings: Record<string, unknown>; playerIds: string[]; holeIds: string[] }

export function GameSheet({ players, holes, next = 0, onAdd, onClose }: { players: GamePlayer[]; holes: HoleSpec[]; next?: number; onAdd: (g: NewGame) => void; onClose: () => void }) {
  const [formatId, setFormatId] = useState('match');
  const [picked, setPicked] = useState<string[]>(players.slice(0, 2).map((p) => p.id));
  const scopes = useMemo(() => scopeOptions(holes, next), [holes, next]);
  const [scope, setScope] = useState<string>(next > 0 ? (scopes.find((o) => o.key === 'rest' || o.key === 'back')?.key ?? 'all') : 'all');
  const [values, setValues] = useState<Record<string, unknown>>({});
  const [team1, setTeam1] = useState<string[]>([]);
  const [problem, setProblem] = useState<string | null>(null);

  const chosen = scopes.find((o) => o.key === scope) ?? scopes[0]!;
  const scoped = holes.filter((h) => chosen.holeIds.includes(h.id));
  const ctx = { holes: scoped, players: players.filter((p) => picked.includes(p.id)), mode: { asynchronous: false, crossCourse: false } };
  const list = useMemo(() => catalog(ctx, FLAGS.newGames || FLAGS.designLab ? [] : NEW_GAMES), [formatId, picked.join(), scope]); // eslint-disable-line react-hooks/exhaustive-deps
  const entry = list.find((x) => x.format.id === formatId)!;
  const f = entry.format;

  const set = (k: string, v: unknown) => setValues((s) => ({ ...s, [k]: v }));
  const value = (k: string) => (k in values ? values[k] : (f.defaults as Record<string, unknown>)[k]);

  const add = () => {
    setProblem(null);
    if (entry.reasons.length) { setProblem(entry.reasons[0]!); return; }
    const raw: Record<string, unknown> = { ...values };
    if (f.fields.some((x) => x.kind === 'teams')) {
      if (team1.length !== 2) { setProblem('Pick the two players on the first team.'); return; }
      raw.teams = [team1, picked.filter((id) => !team1.includes(id))];
    }
    try {
      const settings = f.validateSettings(raw, ctx) as Record<string, unknown>;
      onAdd({ formatId: f.id, settings, playerIds: picked, holeIds: scoped.map((h) => h.id) });
    } catch (e) { setProblem((e as Error).message); }
  };

  return (
    <Sheet title="Add a game" onClose={onClose}>
      <label className="field"><span>Game</span>
        <select value={formatId} onChange={(e) => { setFormatId(e.target.value); setValues({}); setProblem(null); }} size={Math.min(list.length, 6)}>
          {list.map(({ format, reasons }) => <option key={format.id} value={format.id}>{format.name}{reasons.length ? ' (not available)' : ''}</option>)}
        </select>
      </label>
      <p className="small muted" style={{ marginTop: -4 }}>{f.summary}</p>
      {entry.reasons.map((r) => <p key={r} className="problem">{r}</p>)}

      <div className="label" style={{ marginTop: 14 }}>Players</div>
      {players.map((p) => (
        <label key={p.id} className="check"><input type="checkbox" checked={picked.includes(p.id)} onChange={(e) => setPicked((s) => (e.target.checked ? [...s, p.id] : s.filter((x) => x !== p.id)))} />{p.name}{p.courseHandicap === null ? <span className="small muted">no handicap</span> : <span className="small muted num">plays off {p.courseHandicap}</span>}</label>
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
