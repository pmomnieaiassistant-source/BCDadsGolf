// Home (spec §15): name and handicap index (with its history), honest stats over app rounds and imported ones,
// and the full round history with filters. Stats say how many rounds or holes they cover.
import { MoneyCard, MoneyRoutes, type ContextPeople } from './Money';
import { useLedger } from '../data/ledger';
import { useMemo, useState } from 'react';
import { useApi, useLoad } from '../app/backend';
import { go } from '../app/router';
import { FLAGS } from '../app/flags';
import { Empty, Top } from '../components/ui';
import { indexLabel, isIndex } from '../domain/golf/handicap';
import { toParText } from '../domain/golf/scores';
import { filterHistory, fromImport, fromRound, indexTimeline, personalStats, SOURCE_LABEL, type HistoryItem, type PersonalStats } from '../domain/history/history';
import type { PressBackend } from '../data/backend';
import type { Round } from '../domain/round/round';
import type { AdminPort } from '../data/admin';
import { ClubAdmin } from './Club';
import { AccountCard } from '../components/Account';
import { VersionLine } from '../components/VersionLine';

async function loadHistory(api: PressBackend, meId: string) {
  const list = await api.rounds();
  const rounds = (await Promise.all(list.filter((r) => r.status !== 'abandoned').map((r) => api.round(r.id)))).filter((r): r is Round => r !== null);
  const imports = await api.imports();
  const items: HistoryItem[] = [...rounds.map((r) => fromRound(r, meId)).filter((x): x is HistoryItem => x !== null), ...imports.map(fromImport)];
  return { items: filterHistory(items, {}), imports };
}

export function HomeScreen({ route, admin, contextPeople }: { route: string[]; admin?: AdminPort; contextPeople?: ContextPeople }) {
  const { me } = useApi();
  const ledger = useLedger();
  if (route[0] === 'money' && ledger && contextPeople) return <MoneyRoutes port={ledger} route={route.slice(1)} contextPeople={contextPeople} />;
  if (route[0] === 'club' && admin && (me.role === 'owner' || me.role === 'admin')) return <ClubAdmin admin={admin} />;
  if (route[0] === 'history' && route[1]) return <HistoryDetail id={route[1]} />;
  if (route[0] === 'history') return <HistoryList />;
  return <HomeMain admin={admin} />;
}

function HomeMain({ admin }: { admin?: AdminPort }) {
  const { api, me, setMe } = useApi();
  const ledger = useLedger();
  const hist = useLoad(() => loadHistory(api, me.id), [api, me.id]);
  const timeline = useLoad(() => api.indexHistory(), [api, me.index]);
  const [name, setName] = useState(me.name);
  const [idx, setIdx] = useState(me.index === null ? '' : indexLabel(me.index));
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const save = async () => {
    let index: number | null = null;
    const raw = idx.trim();
    if (raw) {
      const n = raw.startsWith('+') ? -Number(raw.slice(1)) : Number(raw);
      if (!isIndex(n)) { setMsg({ text: 'A handicap index is a number like 12.4, or +1.5 for a plus handicap.', bad: true }); return; }
      index = Math.round(n * 10) / 10;
    }
    try { setMe(await api.saveMe({ name: name.trim().slice(0, 40), index })); setMsg({ text: 'Saved. New rounds use this index; past rounds keep theirs.' }); }
    catch (e) { setMsg({ text: (e as Error).message, bad: true }); }
  };
  const stats = hist.data ? personalStats(hist.data.items) : null;
  const tl = indexTimeline(timeline.data ?? []);
  return (
    <main>
      <Top />
      <h1>Home</h1>
      {ledger && <MoneyCard port={ledger} />}
      <div className="card">
        <label className="field"><span>Your name</span><input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} /></label>
        <label className="field"><span>Handicap index</span><input value={idx} inputMode="decimal" placeholder="No handicap" onChange={(e) => setIdx(e.target.value)} /></label>
        <button className="btn primary" onClick={save}>Save</button>
        {msg && <p className={msg.bad ? 'problem' : 'small muted'} role="status">{msg.text}</p>}
        {tl.length > 0 && (
          <details style={{ marginTop: 10 }}><summary className="small">Index history ({tl.length})</summary>
            <ul className="list" style={{ padding: 0 }}>{tl.map((x, i) => <li key={i} className="row small num"><div className="grow">{x.effectiveOn}</div><b>{indexLabel(x.index)}</b></li>)}</ul>
            <p className="small muted">Typed in by you. The app does not work out an official index.</p>
          </details>
        )}
      </div>

      <h2>Your game</h2>
      {stats && hist.data!.items.length ? <StatsCard s={stats} /> : hist.data && <Empty title="No rounds yet"><p className="small">Finish a round, or add one you played without the app.</p></Empty>}
      <div className="btns" style={{ margin: '8px 0' }}><a className="btn" href="#/home/history">All rounds</a><a className="btn quiet" href="#/play/import">Add a past round</a></div>
      {hist.error && <p className="problem">{hist.error}</p>}
      <hr className="rule" />
      {admin && (me.role === 'owner' || me.role === 'admin') && <p><a className="btn quiet block" href="#/home/club">Club: members and invitations</a></p>}
      <AccountCard />
      {FLAGS.designLab && <a className="link" href="#/design-lab">Design lab</a>}
      <VersionLine />
    </main>
  );
}

function StatsCard({ s }: { s: PersonalStats }) {
  const line = (label: string, x: PersonalStats['eighteen']) => x.rounds > 0 && (
    <div className="row" style={{ minHeight: 0, padding: '6px 0' }}>
      <div className="grow"><div className="title">{label}</div><div className="small muted">{x.rounds} round{x.rounds > 1 ? 's' : ''}{x.best ? ` · best ${x.best.gross} at ${x.best.courseName}` : ''}</div></div>
      <div className="num" style={{ fontSize: 22 }} aria-label={`Average ${x.average ?? 'not known'}`}>{x.average ?? '–'}</div>
    </div>
  );
  return (
    <div className="card">
      {line('18 holes', s.eighteen)}
      {line('9 holes', s.nine)}
      {!s.eighteen.rounds && !s.nine.rounds && <p className="small">No complete rounds yet, so no averages.</p>}
      <Terms className="small" style={{ padding: '4px 0' }} items={[
        ['Putts', s.putts.perHole !== null ? `${s.putts.perHole} a hole, over ${s.putts.holes} holes` : 'Not recorded'],
        ['Fairways', s.fairways.pct !== null ? `${s.fairways.pct}% of ${s.fairways.chances} tee shots` : 'Not recorded'],
        ['Greens', s.gir.pct !== null ? `${s.gir.pct}% of ${s.gir.known} holes` : 'Not recorded'],
      ]} />
      <p className="small muted">Averages use complete rounds and the strokes taken.{s.partial ? ` ${s.partial} unfinished round${s.partial > 1 ? 's are' : ' is'} listed but not averaged.` : ''}{s.adjustedOnly ? ` ${s.adjustedOnly} adjusted score${s.adjustedOnly > 1 ? 's are' : ' is'} kept out.` : ''}</p>
    </div>
  );
}

function Terms({ items, className = '', style }: { items: Array<[string, string]>; className?: string; style?: React.CSSProperties }) {
  return <dl className={`terms ${className}`} style={style}>{items.map(([k, v]) => <div key={k} className="row" style={{ minHeight: 0, padding: '5px 0' }}><dt className="grow muted">{k}</dt><dd>{v}</dd></div>)}</dl>;
}

const sourceText = (x: HistoryItem) => (x.source === 'app' ? 'Played with the app' : SOURCE_LABEL[x.source]);
const scoreText = (x: HistoryItem) => (x.gross !== null ? `${x.gross}${x.toPar !== null ? ` (${toParText(x.toPar)})` : ''}` : x.adjusted !== null ? `${x.adjusted} adj.` : '–');

function HistoryList() {
  const { api, me } = useApi();
  const hist = useLoad(() => loadHistory(api, me.id), [api, me.id]);
  const [year, setYear] = useState('');
  const [course, setCourse] = useState('');
  const items = hist.data?.items ?? [];
  const years = useMemo(() => [...new Set(items.map((x) => x.playDate.slice(0, 4)))].sort().reverse(), [items]);
  const coursesPlayed = useMemo(() => [...new Set(items.map((x) => x.courseName))].sort(), [items]);
  const shown = filterHistory(items, { year, course });
  return (
    <main>
      <Top back="#/home" title="Your rounds" />
      <div className="btns" style={{ margin: '8px 0' }}>
        <label className="field" style={{ flex: 1, margin: 0 }}><span>Year</span><select value={year} onChange={(e) => setYear(e.target.value)}><option value="">All</option>{years.map((y) => <option key={y}>{y}</option>)}</select></label>
        <label className="field" style={{ flex: 2, margin: 0 }}><span>Course</span><select value={course} onChange={(e) => setCourse(e.target.value)}><option value="">All</option>{coursesPlayed.map((c) => <option key={c}>{c}</option>)}</select></label>
      </div>
      {(year || course) && shown.length > 0 && <StatsCard s={personalStats(shown)} />}
      {hist.data && !shown.length && <Empty title="No rounds here"><a className="btn" href="#/play/import">Add a past round</a></Empty>}
      <ul className="list">
        {shown.map((x) => (
          <li key={x.id}><a className="row" href={x.href ?? '#/home/history'}>
            <div className="grow"><div className="title">{x.courseName}</div><div className="small muted">{x.playDate} · {x.holesCount} holes{x.complete ? '' : ` · ${x.played} played`} · {sourceText(x)}{x.holeScores ? '' : ' · total only'}</div></div>
            <span className="num">{scoreText(x)}</span>
          </a></li>
        ))}
      </ul>
      <a className="btn block" href="#/play/import">Add a past round</a>
    </main>
  );
}

function HistoryDetail({ id }: { id: string }) {
  const { api } = useApi();
  const imps = useLoad(() => api.imports(), [api]);
  const [busy, setBusy] = useState(false);
  const x = imps.data?.find((r) => r.id === id);
  if (!imps.data) return <main aria-busy="true"><Top back="#/home/history" /></main>;
  if (!x) return <main><Top back="#/home/history" /><Empty title="No such round"><a className="btn" href="#/home/history">Your rounds</a></Empty></main>;
  const remove = async () => {
    if (!confirm('Remove this round from your history? This cannot be undone.')) return;
    setBusy(true); await api.removeImport(x.id); go('/home/history', true);
  };
  const item = fromImport(x);
  return (
    <main>
      <Top back="#/home/history" title={x.courseName} ctx={`${x.playDate}${x.teeName ? ` · ${x.teeName}` : ''}`} />
      <Terms className="card" items={[
        ['Score', `${scoreText(item)}${x.totalKind === 'adjusted' ? ' (adjusted, not the strokes taken)' : ''}`],
        ['Holes', x.kind === 'holes' ? `${item.played} of ${x.holesCount} entered` : `${x.holesCount}, total only`],
        ['Index then', x.indexAtPlay === null ? 'Not given' : indexLabel(x.indexAtPlay)],
        ['From', `${SOURCE_LABEL[x.source]}${x.sourceNote ? `: ${x.sourceNote}` : ''}${x.sourceRef ? ` (${x.sourceRef})` : ''}`],
      ]} />
      {x.kind === 'holes' && x.holes && (
        <div className="cardwrap"><table className="sc" aria-label="Hole scores">
          <thead><tr><th scope="col">Hole</th>{x.holes.map((h) => <th key={h.id} scope="col">{h.number}</th>)}</tr></thead>
          <tbody>
            <tr className="sub"><td>Par</td>{x.holes.map((h) => <td key={h.id}>{h.par}</td>)}</tr>
            <tr><td>Score</td>{x.holes.map((h) => <td key={h.id}>{x.gross?.[h.id] ?? '–'}</td>)}</tr>
          </tbody>
        </table></div>
      )}
      <p className="small muted">{x.kind === 'holes' ? 'Entered hole by hole on the library card.' : 'A total-only round counts in your history, but it cannot be compared hole by hole, used as a ghost or used in a match.'}</p>
      <button className="btn danger" disabled={busy} onClick={remove}>Remove from history</button>
    </main>
  );
}
