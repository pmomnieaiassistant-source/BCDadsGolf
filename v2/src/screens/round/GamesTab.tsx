// The Games tab: who leads (gross and net), then every game in the round hole by hole, and adding a game.
import { useState } from 'react';
import { newId, nowIso } from '../../app/backend';
import { GameSheet } from '../../components/GameSheet';
import { Empty } from '../../components/ui';
import { formatById } from '../../domain/games/registry';
import { nextHoleIndex } from '../../domain/games/scope';
import { toParText } from '../../domain/golf/scores';
import { participantSummary, type Round } from '../../domain/round/round';
import { grossAt, strokesOn, type Results, type Send } from './shared';

export function GamesTab({ r, meId, send, results }: { r: Round; meId: string; send: Send; results: Results }) {
  const [adding, setAdding] = useState(false);
  const name = (pid: string) => r.participants.find((p) => p.id === pid)?.name ?? '?';
  const players = r.participants.map((p) => ({ id: p.id, name: p.name, kind: p.kind, courseHandicap: p.courseHandicap }));
  const grossByPlayer = Object.fromEntries(r.participants.map((p) => [
    p.id, Object.fromEntries(Object.entries(r.scores[p.id] ?? {}).map(([h, x]) => [h, x.gross])),
  ]));
  const next = nextHoleIndex(r.holes, grossByPlayer, r.participants.filter((p) => p.canScore).map((p) => p.id));
  return (
    <>
      <Leaderboard r={r} />
      <h3>Games</h3>
      {!results.length && <Empty title="No games in this round"><p className="small">Games read the same scores you enter on the Hole screen.</p></Empty>}
      {results.map(({ g, res }) => (
        <details key={g.id} className="card">
          <summary style={{ cursor: 'pointer', listStyle: 'none' }}>
            <div className="label">{formatById(g.formatId)?.name}{res.status !== 'complete' ? ' · so far' : ' · final'}</div>
            <div className="title" style={{ font: '600 19px var(--display)', margin: '4px 0' }}>{res.headline}</div>
            <div className="small muted">
              {g.playerIds.map(name).join(', ')}
              {g.holeIds.length !== r.holes.length
                ? ` · holes ${r.holes.find((h) => h.id === g.holeIds[0])?.number}–${r.holes.find((h) => h.id === g.holeIds.at(-1))?.number}`
                : ''}
            </div>
          </summary>
          {Object.keys(res.points).length > 0 && (
            <div style={{ marginTop: 10 }}>
              {g.playerIds.map((pid) => <div key={pid} className="lead-line"><span>{name(pid)}</span><span className="num">{res.points[pid] ?? 0} pts</span></div>)}
            </div>
          )}
          {res.lines.length > 0 && (
            <ul className="list small" style={{ marginTop: 8 }}>
              {res.lines.map((l, i) => (
                <li key={i} style={{ padding: '4px 0' }}><span className="num muted" style={{ display: 'inline-block', width: 28 }}>{l.number}</span>{l.text}</li>
              ))}
            </ul>
          )}
          <p className="small muted">{formatById(g.formatId)?.summary}</p>
        </details>
      ))}
      {r.status === 'in_progress' && r.createdBy === meId && <button className="btn quiet" onClick={() => setAdding(true)}>Add a game</button>}
      {adding && (
        <GameSheet players={players} holes={r.holes} next={next} onClose={() => setAdding(false)} onAdd={async (g) => {
          const ok = await send({ type: 'addGame', requestId: newId(), gameId: newId(), formatId: g.formatId, settings: g.settings, playerIds: g.playerIds, holeIds: g.holeIds, at: nowIso() });
          if (ok) setAdding(false);
        }} />
      )}
    </>
  );
}

/** Gross and net to par, best first; net counts handicap strokes on the holes played so far. */
function Leaderboard({ r }: { r: Round }) {
  const [kind, setKind] = useState<'gross' | 'net'>('gross');
  const rows = r.participants.map((p) => {
    const s = participantSummary(r, p.id);
    const st = strokesOn(r, p);
    const net = st ? r.holes.reduce((a, h) => a + (grossAt(r, p.id, h.id) != null && !r.unresolved.includes(h.id) ? st[h.id]! : 0), 0) : null;
    return { p, s, netToPar: s.toPar === null || net === null ? null : s.toPar - net };
  });
  const hasNet = rows.some((x) => x.netToPar !== null);
  const k = hasNet ? kind : 'gross';
  const ordered = [...rows].sort((a, b) => {
    const va = k === 'gross' ? a.s.toPar : a.netToPar;
    const vb = k === 'gross' ? b.s.toPar : b.netToPar;
    if (va === null) return vb === null ? 0 : 1;
    if (vb === null) return -1;
    return va - vb || b.s.played - a.s.played;
  });
  return (
    <section aria-label="Leaderboard">
      <div className="lead-head">
        <h3>Leaderboard</h3>
        {hasNet && (
          <div className="picker-tabs" role="group" aria-label="Gross or net">
            <button aria-pressed={k === 'gross'} onClick={() => setKind('gross')}>Gross</button>
            <button aria-pressed={k === 'net'} onClick={() => setKind('net')}>Net</button>
          </div>
        )}
      </div>
      <div className="card">
        {ordered.map(({ p, s, netToPar }, i) => (
          <div key={p.id} className="lead-line">
            <span><span className="num muted">{i + 1}.</span> {p.name}</span>
            <span className="num">{toParText(k === 'gross' ? s.toPar : netToPar)} <span className="muted">thru {s.played}</span></span>
          </div>
        ))}
      </div>
      {k === 'net' && <p className="small muted">Net counts handicap strokes on the holes played so far. Players with no handicap are listed last.</p>}
    </section>
  );
}
