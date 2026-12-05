// Pick a ghost (spec §8). There is always one to play: a round on these tees, on other tees of this course, on another
// course (holes matched by par and difficulty), or a simulated golfer of a chosen handicap. Rounds that cannot be used
// are listed with the reason, never silently hidden. A random pick is drawn once from a seed tied to this round, so
// asking again gives the same round: there is no re-roll after seeing it.
import { useMemo, useState } from 'react';
import { candidates, checkGhostStrokes, chooseGhost, describeDraw, eligiblePool, fitRound, GhostError, GHOST_STROKES_MAX, ghostLabel, POLICY_LABEL, policyFor, tierCounts, tierOf, TIER_LABEL, TIER_LINE, type GhostPolicy, type GhostSource, type GhostTier, type LiveCard, type PastRound } from '../domain/ghost/ghost';
import { simulatedGhost } from '../domain/ghost/simulated';
import { indexLabel, isIndex } from '../domain/golf/handicap';
import { Seg, Sheet } from './ui';
import { FLAGS } from '../app/flags';

const ROUND_TIERS = ['same_tees', 'other_tees', 'other_course'] as const;

export function GhostSheet({ pool, me, myIndex, live, seed, playDate, onAdd, onClose }: {
  pool: PastRound[]; me: string; myIndex: number | null; live: LiveCard; seed: string; playDate: string; onAdd: (g: GhostSource) => void; onClose: () => void;
}) {
  const counts = useMemo(() => tierCounts(pool, me, live), [pool, me, live]);
  // Rounds that fit no closeness of match here, with the reason, so a missing round is never a mystery.
  const unusable = useMemo(() => pool.filter((r) => r.ownerId === me || r.shareable).flatMap((r) => { const f = fitRound(r, live); return 'reason' in f ? [{ r, reason: f.reason }] : []; }), [pool, me, live]);
  const tiers: GhostTier[] = [...ROUND_TIERS.filter((t) => counts[t] > 0), 'simulated'];
  const [tier, setTier] = useState<GhostTier>(tiers[0]!);
  const [msg, setMsg] = useState<string | null>(null);
  const [strokes, setStrokes] = useState('0');
  const extra = (FLAGS.ghostExtraStrokes || FLAGS.designLab) && (
    <label className="field"><span>Extra strokes for the ghost (minus for fewer)</span>
      <input type="number" inputMode="numeric" min={-GHOST_STROKES_MAX} max={GHOST_STROKES_MAX} step={1} value={strokes} onChange={(e) => setStrokes(e.target.value)} />
    </label>
  );
  const tryAdd = (make: () => GhostSource) => {
    try { onAdd(make()); } catch (e) { setMsg(e instanceof GhostError ? e.message : 'That did not work.'); }
  };
  return (
    <Sheet title="Play against a ghost" onClose={onClose}>
      <p className="small muted">A ghost replays a round hole by hole. Its score on a hole shows once everyone here has scored it.</p>
      <div className="label" style={{ margin: '6px 0' }}>Play against</div>
      <Seg label="Play against" value={tier} onChange={(v) => { setTier(v); setMsg(null); }} options={tiers.map((t) => [t, TIER_LABEL[t]] as [GhostTier, string])} />
      <p className="small" style={{ marginTop: 8 }}>{TIER_LINE[tier]}</p>
      {tier === 'simulated'
        ? <SimulatedPick myIndex={myIndex} extra={extra} msg={msg} onAdd={(index) => tryAdd(() => ({ ...simulatedGhost(live, index, `${seed}:sim:${index}`, playDate), ...(checkGhostStrokes(strokes) ? { strokes: checkGhostStrokes(strokes) } : {}) }))} onBad={setMsg} />
        : <RoundPick key={tier} pool={pool} me={me} live={live} tier={tier} seed={seed} extra={extra} msg={msg}
            onAdd={(policy, owner, n) => tryAdd(() => chooseGhost(eligiblePool(pool, { requester: me, owner, live, tier }).eligible, policy, `${seed}:${tier}:${owner}:${policy.kind}:${n}`, live.holes, checkGhostStrokes(strokes), live))} />}
      {tier !== 'simulated' && ROUND_TIERS.some((t) => counts[t] === 0) && (
        <p className="small muted">{ROUND_TIERS.filter((t) => counts[t] === 0).map((t) => TIER_LABEL[t]).join(' and ')}: no rounds to play yet.</p>
      )}
      {tier === 'simulated' && unusable.length > 0 && (
        <details style={{ marginTop: 8 }}><summary className="small muted">{unusable.length} round{unusable.length > 1 ? 's' : ''} cannot be used here</summary>
          <ul className="small muted">{unusable.map(({ r, reason }) => <li key={r.id}>{ghostLabel(r)}{r.course ? ` (${r.course})` : ''}: {reason}</li>)}</ul>
        </details>
      )}
    </Sheet>
  );
}

function RoundPick({ pool, me, live, tier, seed: _seed, extra, msg, onAdd }: {
  pool: PastRound[]; me: string; live: LiveCard; tier: Exclude<GhostTier, 'simulated'>; seed: string; extra: React.ReactNode; msg: string | null;
  onAdd: (policy: GhostPolicy, owner: string, n: string) => void;
}) {
  const here = pool.filter((r) => tierOf(r, live) === tier);
  const owners = [...new Map(here.map((r) => [r.ownerId, r.ownerId === me ? 'You' : r.ownerName])).entries()].sort((a, b) => (a[0] === me ? -1 : b[0] === me ? 1 : a[1].localeCompare(b[1])));
  const [owner, setOwner] = useState(owners[0]?.[0] ?? me);
  const [kind, setKind] = useState<GhostPolicy['kind']>('specific');
  const [n, setN] = useState('5');
  const [pick, setPick] = useState<string | null>(null);
  const { eligible, excluded } = eligiblePool(pool, { requester: me, owner, live, tier });
  const holeIds = live.holes.map((h) => h.id);
  const policy: GhostPolicy = policyFor(kind, Number(n), pick ?? '');
  const drawFrom = kind === 'specific' ? [] : candidates(eligible, policy, holeIds);
  const total = (r: PastRound) => { const f = fitRound(r, live); return 'reason' in f ? null : Object.values(f.gross).reduce((a, b) => a + b, 0); };
  return (
    <>
      {owners.length > 1 && <><div className="label" style={{ margin: '6px 0' }}>Whose round</div><Seg label="Whose round" value={owner} onChange={(v) => { setOwner(v); setPick(null); }} options={owners} /></>}
      <label className="field"><span>How to choose</span>
        <select value={kind} onChange={(e) => setKind(e.target.value as GhostPolicy['kind'])}>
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
              <div className="grow"><div className="title">{ghostLabel(r)}</div>
                <div className="small muted num">{tier !== 'same_tees' && r.course ? `${r.course} · ` : ''}{total(r)} for these holes{r.indexAtPlay != null ? ` · index ${indexLabel(r.indexAtPlay)} then` : ''}</div></div>
              {pick === r.id && <span aria-hidden="true">✓</span>}
            </button></li>
          ))}
        </ul>
      ) : (
        <p className="small">{describeDraw(policy, drawFrom.length)}</p>
      )}
      {excluded.length > 0 && (
        <details style={{ marginTop: 8 }}><summary className="small muted">{excluded.length} round{excluded.length > 1 ? 's' : ''} cannot be used</summary>
          <ul className="small muted">{excluded.map((x) => { const r = pool.find((p) => p.id === x.id)!; return <li key={x.id}>{ghostLabel(r)}{r.course ? ` (${r.course})` : ''}: {x.reason}</li>; })}</ul>
        </details>
      )}
      {extra}
      {msg && <p className="problem" role="alert">{msg}</p>}
      <button className="btn primary block" style={{ marginTop: 10 }} disabled={kind === 'specific' ? !pick : !drawFrom.length} onClick={() => onAdd(policy, owner, n)}>Add ghost</button>
    </>
  );
}

function SimulatedPick({ myIndex, extra, msg, onAdd, onBad }: { myIndex: number | null; extra: React.ReactNode; msg: string | null; onAdd: (index: number) => void; onBad: (m: string) => void }) {
  const [raw, setRaw] = useState(myIndex != null ? indexLabel(myIndex) : '18.0');
  const add = () => {
    const t = raw.trim();
    const v = t.startsWith('+') ? -Number(t.slice(1)) : Number(t);
    if (!t || !isIndex(v)) { onBad('A handicap index is a number like 12.4, or +1.5 for a plus handicap.'); return; }
    onAdd(Math.round(v * 10) / 10);
  };
  return (
    <>
      <label className="field"><span>Its handicap index</span><input value={raw} inputMode="decimal" onChange={(e) => setRaw(e.target.value)} /></label>
      {myIndex != null && <p className="small muted">Starts at yours ({indexLabel(myIndex)}). Lower is a better golfer.</p>}
      {extra}
      {msg && <p className="problem" role="alert">{msg}</p>}
      <button className="btn primary block" style={{ marginTop: 10 }} onClick={add}>Add simulated golfer</button>
    </>
  );
}
