import { useApi, useLoad } from '../app/backend';
import { Empty, Top } from '../components/ui';

export function PlayHome() {
  const { api } = useApi();
  const { data, error } = useLoad(() => api.rounds(), []);
  const live = (data ?? []).filter((r) => r.status === 'in_progress');
  const past = (data ?? []).filter((r) => r.status !== 'in_progress');
  return (
    <main>
      <Top />
      <h1>Play</h1>
      {live.map((r) => (
        <a key={r.id} className="card row" href={`#/play/round/${r.id}`} style={{ borderColor: 'var(--green)' }}>
          <div className="grow"><div className="label">Resume round</div><div className="title">{r.courseName}</div><div className="small muted">{r.players.join(', ')} · {r.scored} of {r.holes} holes</div></div>
          <span aria-hidden="true">›</span>
        </a>
      ))}
      <div className="btns" style={{ margin: '12px 0' }}><a className="btn primary block" href="#/play/new">Start a round</a><a className="btn quiet block" href="#/play/import">Add a past round</a></div>
      <div className="btns" style={{ marginBottom: 12 }}><a className="btn quiet" style={{ flex: 1 }} href="#/play/courses">Courses</a><a className="btn quiet" style={{ flex: 1 }} href="#/play/games">Games</a></div>
      {error && <p className="problem">{error}</p>}
      <h2>Recent rounds</h2>
      {data && !past.length && <Empty title="No finished rounds yet"><p className="small">Rounds you finish on this phone show up here.</p></Empty>}
      <ul className="list">
        {past.map((r) => (
          <li key={r.id}><a className="row" href={`#/play/round/${r.id}/card`}>
            <div className="grow"><div className="title">{r.courseName}</div><div className="small muted">{r.playDate} · {r.players.join(', ')}{r.status === 'abandoned' ? ' · stopped' : ''}</div></div>
            <span className="num muted">{r.scored}/{r.holes}</span>
          </a></li>
        ))}
      </ul>
    </main>
  );
}
