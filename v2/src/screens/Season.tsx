// Season standings and a knockout bracket (spec §10.4, §10.5). Read-only views over the tested engines in
// src/domain/competition/schedule.ts. Behind the `tournaments` flag; shown in the design lab with synthetic players.
import type { BracketMatch, Fixture, Row } from '../domain/competition/schedule';
import { BYE } from '../domain/competition/schedule';

export function Standings({ rows, name, rule }: { rows: Row[]; name: (id: string) => string; rule: { win: number; tie: number; loss: number } }) {
  return (
    <>
      <table className="sc standings num" aria-label="Season standings">
        <thead><tr><th scope="col">#</th><th scope="col" style={{ textAlign: 'left' }}>Golfer</th><th scope="col" title="Played">P</th><th scope="col" title="Won">W</th><th scope="col" title="Halved">H</th><th scope="col" title="Lost">L</th><th scope="col" title="Holes up or down">±</th><th scope="col">Pts</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.player}>
              <td>{r.rank ?? '–'}{r.tiedWith.length ? '=' : ''}</td>
              <td style={{ textAlign: 'left' }}>{name(r.player)}</td>
              <td>{r.played}</td><td>{r.w}</td><td>{r.t}</td><td>{r.l}</td>
              <td>{r.holeDiff > 0 ? `+${r.holeDiff}` : r.holeDiff}</td>
              <td><b>{r.points}</b></td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="small muted">A win is {rule.win} points, a halve {rule.tie}, a loss {rule.loss}. Level on points: head to head, then holes up.</p>
    </>
  );
}

export function Fixtures({ fixtures, name, week }: { fixtures: Fixture[]; name: (id: string) => string; week: number }) {
  const these = fixtures.filter((f) => f.week === week);
  return (
    <ul className="list card" style={{ padding: '0 14px' }}>
      {these.map((f, i) => <li key={i} className="row"><div className="grow">{name(f.a)} <span className="muted">v</span> {f.b === BYE ? <span className="muted">a week off</span> : name(f.b)}</div></li>)}
    </ul>
  );
}

const ROUND_NAMES = (n: number, i: number) => (i === n - 1 ? 'Final' : i === n - 2 ? 'Semi-finals' : i === n - 3 ? 'Quarter-finals' : `Round ${i + 1}`);

export function Bracket({ rounds, name }: { rounds: BracketMatch[][]; name: (id: string) => string }) {
  const who = (id: string | null, seed: number | null, won: boolean) => (
    <div className={`bk-p${won ? ' won' : ''}`}>{seed ? <span className="muted small">{seed} </span> : null}{id ? name(id) : <span className="muted">to be decided</span>}</div>
  );
  return (
    <div className="bracket" role="list" aria-label="Knockout bracket">
      {rounds.map((r, i) => (
        <section key={i} role="listitem" className="bk-round">
          <div className="label">{ROUND_NAMES(rounds.length, i)}</div>
          {r.map((m) => (
            <div key={m.id} className="bk-m card" aria-label={m.winner ? `${name(m.winner)} won` : m.status === 'bye' ? 'Bye' : 'Not played yet'}>
              {who(m.a, m.seedA, !!m.winner && m.winner === m.a)}
              {m.status === 'bye' ? <div className="bk-p muted small">bye</div> : who(m.b, m.seedB, !!m.winner && m.winner === m.b)}
              {m.games.length > 0 && <div className="small muted">{m.games.map((g) => (g === 'halve' ? 'halved' : `${name((g === 'A' ? m.a : m.b) ?? '')} won`)).join(', then ')}</div>}
            </div>
          ))}
        </section>
      ))}
    </div>
  );
}
