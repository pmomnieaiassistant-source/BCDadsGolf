// Pick a ghost (spec §8): a past round, yours or a friend's shared one, on this same tee card. Rounds that cannot
// be used are listed with the reason, never silently hidden. A random pick is drawn once from a seed tied to this
// round, so asking again gives the same round: there is no re-roll after seeing it.
import { useMemo, useState } from 'react';
import { candidates, chooseGhost, eligiblePool, GhostError, ghostLabel, type GhostPolicy, type GhostSource, type PastRound } from '../domain/ghost/ghost';
import type { HoleSpec } from '../domain/golf/types';
import { Seg, Sheet } from './ui';

const total = (r: PastRound, holes: readonly HoleSpec[]) => holes.reduce((s, h) => s + (r.gross[h.id] ?? 0), 0);

export function GhostSheet({ pool, me, holes, layoutId, seed, onAdd, onClose }: { pool: PastRound[]; me: string; holes: HoleSpec[]; layoutId: string; seed: string; onAdd: (g: GhostSource) => void; onClose: () => void }) {
  const owners = useMemo(() => [...new Map(pool.map((r) => [r.ownerId, r.ownerId === me ? 'You' : r.ownerName])).entries()].sort((a, b) => (a[0] === me ? -1 : b[0] === me ? 1 : a[1].localeCompare(b[1]))), [pool, me]);
  const [owner, setOwner] = useState(owners[0]?.[0] ?? me);
  const [kind, setKind] = useState<GhostPolicy['kind']>('specific');
  const [pick, setPick] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const { eligible, excluded } = eligiblePool(pool, { requester: me, owner, layoutId, holeIds: holes.map((h) => h.id) });
  const policy: GhostPolicy = kind === 'specific' ? { kind, roundId: pick ?? '' } : { kind, n: 5 };
  const drawFrom = kind === 'specific' ? [] : candidates(eligible, policy);
  const add = () => {
    try { onAdd(chooseGhost(eligible, policy, `${seed}:${owner}:${kind}`, holes)); }
    catch (e) { setMsg(e instanceof GhostError ? e.message : 'That did not work.'); }
  };
  return (
    <Sheet title="Play against a ghost" onClose={onClose}>
      <p className="small muted">A ghost replays a past round hole by hole. Its score on a hole shows once everyone here has scored it.</p>
      {owners.length === 0 ? <p>No finished rounds on these tees yet.</p> : (
        <>
          {owners.length > 1 && <><div className="label" style={{ margin: '6px 0' }}>Whose round</div><Seg label="Whose round" value={owner} onChange={(v) => { setOwner(v); setPick(null); }} options={owners} /></>}
          <div className="label" style={{ margin: '10px 0 6px' }}>Which round</div>
          <Seg label="Which round" value={kind} onChange={(v) => { setKind(v); setMsg(null); }} options={[['specific', 'Choose one'], ['random_recent', 'Random recent'], ['random_best_recorded', 'Random, most detail']]} />
          {kind === 'specific' ? (
            <ul className="list" style={{ padding: 0 }}>
              {eligible.map((r) => (
                <li key={r.id}><button className="row" style={{ width: '100%', border: 0, background: 'none', textAlign: 'left' }} aria-pressed={pick === r.id} onClick={() => setPick(r.id)}>
                  <div className="grow"><div className="title">{ghostLabel(r)}</div><div className="small muted num">{total(r, holes)} for these holes{r.indexAtPlay != null ? ` · index ${r.indexAtPlay} then` : ''}</div></div>{pick === r.id && <span aria-hidden="true">✓</span>}
                </button></li>
              ))}
            </ul>
          ) : (
            <p className="small">{drawFrom.length ? `One of ${drawFrom.length} ${kind === 'random_recent' ? 'most recent rounds' : 'rounds with the most detail recorded (not the best scores)'}, drawn once.` : 'No round fits.'}</p>
          )}
          {excluded.length > 0 && (
            <details style={{ marginTop: 8 }}><summary className="small muted">{excluded.length} round{excluded.length > 1 ? 's' : ''} cannot be used</summary>
              <ul className="small muted">{excluded.map((x) => { const r = pool.find((p) => p.id === x.id)!; return <li key={x.id}>{ghostLabel(r)}: {x.reason}</li>; })}</ul>
            </details>
          )}
          {msg && <p className="problem" role="alert">{msg}</p>}
          <button className="btn primary block" style={{ marginTop: 10 }} disabled={kind === 'specific' ? !pick : !drawFrom.length} onClick={add}>Add ghost</button>
        </>
      )}
    </Sheet>
  );
}
