// Pick a ghost (spec §8): a past round, yours or a friend's shared one, on this same tee card. Rounds that cannot
// be used are listed with the reason, never silently hidden. A random pick is drawn once from a seed tied to this
// round, so asking again gives the same round: there is no re-roll after seeing it.
import { useMemo, useState } from 'react';
import { candidates, checkGhostStrokes, chooseGhost, describeDraw, eligiblePool, GhostError, GHOST_STROKES_MAX, ghostLabel, POLICY_LABEL, policyFor, type GhostPolicy, type GhostSource, type PastRound } from '../domain/ghost/ghost';
import type { HoleSpec } from '../domain/golf/types';
import { Seg, Sheet } from './ui';
import { FLAGS } from '../app/flags';

const total = (r: PastRound, holes: readonly HoleSpec[]) => holes.reduce((s, h) => s + (r.gross[h.id] ?? 0), 0);

export function GhostSheet({ pool, me, holes, layoutId, seed, onAdd, onClose }: { pool: PastRound[]; me: string; holes: HoleSpec[]; layoutId: string; seed: string; onAdd: (g: GhostSource) => void; onClose: () => void }) {
  const owners = useMemo(() => [...new Map(pool.map((r) => [r.ownerId, r.ownerId === me ? 'You' : r.ownerName])).entries()].sort((a, b) => (a[0] === me ? -1 : b[0] === me ? 1 : a[1].localeCompare(b[1]))), [pool, me]);
  const [owner, setOwner] = useState(owners[0]?.[0] ?? me);
  const [kind, setKind] = useState<GhostPolicy['kind']>('specific');
  const [n, setN] = useState('5');
  const [strokes, setStrokes] = useState('0');
  const [pick, setPick] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const holeIds = holes.map((h) => h.id);
  const { eligible, excluded } = eligiblePool(pool, { requester: me, owner, layoutId, holeIds });
  const policy: GhostPolicy = policyFor(kind, Number(n), pick ?? '');
  const drawFrom = kind === 'specific' ? [] : candidates(eligible, policy, holeIds);
  const add = () => {
    try { onAdd(chooseGhost(eligible, policy, `${seed}:${owner}:${kind}:${n}`, holes, checkGhostStrokes(strokes))); }
    catch (e) { setMsg(e instanceof GhostError ? e.message : 'That did not work.'); }
  };
  return (
    <Sheet title="Play against a ghost" onClose={onClose}>
      <p className="small muted">A ghost replays a past round hole by hole. Its score on a hole shows once everyone here has scored it.</p>
      {owners.length === 0 ? <p>No finished rounds on these tees yet.</p> : (
        <>
          {owners.length > 1 && <><div className="label" style={{ margin: '6px 0' }}>Whose round</div><Seg label="Whose round" value={owner} onChange={(v) => { setOwner(v); setPick(null); }} options={owners} /></>}
          
          <label className="field"><span>How to choose</span>
            <select value={kind} onChange={(e) => { setKind(e.target.value as GhostPolicy['kind']); setMsg(null); }}>
              {(Object.keys(POLICY_LABEL) as GhostPolicy['kind'][]).map((k) => <option key={k} value={k}>{POLICY_LABEL[k]}</option>)}
            </select>
          </label>
          {kind !== 'specific' && <label className="field"><span>{kind === 'random_best_scores' ? 'How many of the best' : 'From how many rounds'}</span>
            <select value={n} onChange={(e) => setN(e.target.value)}>{['3', '5', '10', '20'].map((x) => <option key={x} value={x}>{x}</option>)}</select>
          </label>}
          {kind === 'specific' ? (
            <ul className="list" style={{ padding: 0 }}>
              {eligible.map((r) => (
                <li key={r.id}><button className="row" style={{ width: '100%', border: 0, background: 'none', textAlign: 'left' }} aria-pressed={pick === r.id} onClick={() => setPick(r.id)}>
                  <div className="grow"><div className="title">{ghostLabel(r)}</div><div className="small muted num">{total(r, holes)} for these holes{r.indexAtPlay != null ? ` · index ${r.indexAtPlay} then` : ''}</div></div>{pick === r.id && <span aria-hidden="true">✓</span>}
                </button></li>
              ))}
            </ul>
          ) : (
            <p className="small">{describeDraw(policy, drawFrom.length)}</p>
          )}
          {excluded.length > 0 && (
            <details style={{ marginTop: 8 }}><summary className="small muted">{excluded.length} round{excluded.length > 1 ? 's' : ''} cannot be used</summary>
              <ul className="small muted">{excluded.map((x) => { const r = pool.find((p) => p.id === x.id)!; return <li key={x.id}>{ghostLabel(r)}: {x.reason}</li>; })}</ul>
            </details>
          )}
          {(FLAGS.ghostExtraStrokes || FLAGS.designLab) && <label className="field"><span>Extra strokes for the ghost (minus for fewer)</span>
            <input type="number" inputMode="numeric" min={-GHOST_STROKES_MAX} max={GHOST_STROKES_MAX} step={1} value={strokes} onChange={(e) => setStrokes(e.target.value)} />
          </label>}
          {msg && <p className="problem" role="alert">{msg}</p>}
          <button className="btn primary block" style={{ marginTop: 10 }} disabled={kind === 'specific' ? !pick : !drawFrom.length} onClick={add}>Add ghost</button>
        </>
      )}
    </Sheet>
  );
}
