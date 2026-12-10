// The Finish tab: a check before the round closes (blank scores and missing putts, each a tap away), then Finish.
// Also leaving a round (pause or delete) and deleting one.
import { useContext, useState } from 'react';
import { newId, nowIso } from '../../app/backend';
import { go } from '../../app/router';
import { RecapCard } from '../../components/AiReadings';
import { PrivateRoundReview } from '../../components/Journal';
import { Sheet } from '../../components/ui';
import { toParText } from '../../domain/golf/scores';
import { finishReview, participantSummary, type Round } from '../../domain/round/round';
import { Base, GuestPid, isPlayer, type Send } from './shared';

export function FinishTab({ r, meId, send }: { r: Round; meId: string; send: Send }) {
  const rev = finishReview(r);
  const mine = r.createdBy === meId;
  const guest = useContext(GuestPid);
  const base = useContext(Base);
  const holeLink = (n: number) => `#${base}/hole/${n}`;

  if (r.status !== 'in_progress' || guest) return (
    <>
      <h2>{r.status === 'in_progress' ? 'The round so far' : r.status === 'finished' ? 'Round finished' : 'Round deleted'}</h2>
      {r.participants.map((p) => {
        const s = participantSummary(r, p.id);
        return (
          <div key={p.id} className="lead-line">
            <span>{p.name}</span>
            <span className="num">{s.played ? `${s.gross} (${toParText(s.toPar)})` : '–'}{s.complete ? '' : ` · ${s.played}/${s.holes} holes`}</span>
          </div>
        );
      })}
      {r.status === 'in_progress' && <p className="small muted">The scorekeeper finishes the round.</p>}
      {!guest && <RecapCard r={r} />}
      {!guest && isPlayer(r, meId) && r.status === 'finished' && <PrivateRoundReview r={r} />}
      {mine && r.status === 'finished' && (
        <button className="btn quiet" style={{ marginTop: 16 }} onClick={() => send({ type: 'status', requestId: newId(), status: 'in_progress', at: nowIso() })}>Reopen to fix a score</button>
      )}
    </>
  );

  const ready = rev.complete && !rev.missingPutts.length && !rev.unresolvedSnake;
  return (
    <>
      <h2>Check before finishing</h2>
      {ready && <p>Every hole has a score.</p>}
      {!rev.complete && (
        <div className="card" aria-label="Holes without a score">
          <div className="label">Holes without a score</div>
          {rev.missing.map((m) => (
            <div key={m.id} className="finish-missing">
              <span className="finish-name">{m.name}</span>
              {m.holes.length === r.holes.length ? <span className="small muted">none scored</span> : (
                <span className="finish-holes">
                  {m.holes.map((n) => <a key={n} className="chip" href={holeLink(n)} aria-label={`${m.name}: go to hole ${n}`}>{n}</a>)}
                </span>
              )}
            </div>
          ))}
          <p className="small muted">Tap a hole to score it. Anything left blank stays blank: nothing is filled in for you, and a partial round is kept as partial.</p>
        </div>
      )}
      {rev.missingPutts.length > 0 && (
        <div className="card" role="alert" aria-label="Required putts">
          <div className="label required-putts">🐍 Required putts</div>
          {rev.missingPutts.map((p) => (
            <div key={p.id} className="finish-missing">
              <span className="finish-name">{p.name}</span>
              <span className="finish-holes">
                {p.holes.map((n) => <a key={n} className="chip" href={holeLink(n)} aria-label={`${p.name}: putts on hole ${n}`}>{n}</a>)}
              </span>
            </div>
          ))}
          <p className="small muted">Snake needs putts on every hole it covers before the round can finish.</p>
        </div>
      )}
      {rev.unresolvedSnake && <p className="problem">Resolve who putted last on any tied Snake holes.</p>}
      {rev.provisional.length > 0 && (
        <p className="small muted">{rev.provisional.length} game{rev.provisional.length > 1 ? 's are' : ' is'} not complete and will be saved as provisional.</p>
      )}
      {r.unresolved.length > 0 && <p className="small muted">Some holes still have no par chosen; they are left out of to-par.</p>}
      {mine ? (
        <>
          <div className="btns" style={{ marginTop: 12 }}>
            <button className="btn primary" disabled={rev.missingPutts.length > 0 || rev.unresolvedSnake}
              onClick={() => send({ type: 'status', requestId: newId(), status: 'finished', at: nowIso() })}>
              {rev.complete ? 'Finish round' : 'Finish with blanks'}
            </button>
          </div>
          <p className="small muted" style={{ marginTop: 16 }}>Not playing this round after all?</p>
          <DeleteRound r={r} send={send} />
        </>
      ) : <p className="small muted">The scorekeeper finishes the round.</p>}
    </>
  );
}

/** Back from a round you keep score for: pause it (it stays under Play to pick up later), delete it, or keep playing. */
export function LeaveSheet({ r, send, onClose }: { r: Round; send: Send; onClose: () => void }) {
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
        <button className="btn danger" onClick={async () => {
          if (await send({ type: 'status', requestId: newId(), status: 'abandoned', at: nowIso() })) go(after.replace(/^#/, ''));
        }}>Yes, delete it</button>
        <button className="btn quiet" onClick={() => setSure(false)}>Cancel</button>
      </div>
    </div>
  );
}
