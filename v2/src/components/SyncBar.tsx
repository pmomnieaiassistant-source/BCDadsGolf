// What has not reached the club yet, and what the club refused (spec §18.3: visible sync state, manual retry, explicit
// conflict resolution). A conflict means another phone changed the same score first: the golfer chooses which to keep.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useApi } from '../app/backend';
import type { SyncState } from '../data/backend';
import type { Round } from '../domain/round/round';

export function SyncBar({ round, onChanged }: { round: Round; onChanged?: () => void }) {
  const { api } = useApi();
  const [st, setSt] = useState<SyncState | null>(null);
  const [busy, setBusy] = useState(false);
  const pendingSince=useRef<number|null>(null);
  const [showPending,setShowPending]=useState(false);
  const load = useCallback(async () => {
    if(!api.syncState)return;
    const next=await api.syncState();
    setSt(next);
    if(!next.pending){pendingSince.current=null;setShowPending(false);return;}
    pendingSince.current??=Date.now();
    // Normal sync must not flash a banner. Offline or persistent pending changes still get a notice.
    setShowPending(navigator.onLine===false||Date.now()-pendingSince.current>=4000);
  }, [api]);
  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), 4000);
    return () => clearInterval(t);
  }, [load, round.revision]);
  if (!api.syncState || !st) return null;
  const mine = st.rejected.filter((x) => x.roundId === round.id);
  if ((!st.pending || !showPending) && !mine.length) return null;
  const who = (pid?: string) => round.participants.find((p) => p.id === pid)?.name ?? 'A player';
  const hole = (id?: string) => round.holes.find((h) => h.id === id)?.number;
  const act = async (f: () => Promise<unknown>) => { setBusy(true); try { await f(); } finally { setBusy(false); await load(); onChanged?.(); } };
  return (
    <div className="card" role="status" aria-live="polite" style={{ margin: '8px 0' }}>
      {st.pending > 0 && showPending && (
        <div className="row" style={{ minHeight: 0, padding: 0 }}>
          <div className="grow small">{st.pending} change{st.pending === 1 ? '' : 's'} saved on this phone, waiting for signal.</div>
          <button className="link" disabled={busy} onClick={() => act(() => api.sync?.() ?? Promise.resolve())}>Send now</button>
        </div>
      )}
      {mine.map((x) => {
        const theirs = x.holeId ? round.scores[x.participantId ?? '']?.[x.holeId]?.gross ?? null : null;
        return x.code === 'conflict' ? (
          <div key={x.seq} style={{ marginTop: 8 }}>
            <p className="small" style={{ margin: 0 }}><b>Hole {hole(x.holeId) ?? '?'}, {who(x.participantId)}:</b> another phone changed this score first. This phone has {x.mine ?? 'no score'}, the card has {theirs ?? 'no score'}.</p>
            <div className="btns" style={{ marginTop: 6 }}>
              <button className="btn" disabled={busy} onClick={() => act(() => api.resolve!(x.seq, 'mine'))}>Keep {x.mine ?? 'blank'}</button>
              <button className="btn quiet" disabled={busy} onClick={() => act(() => api.resolve!(x.seq, 'theirs'))}>Keep {theirs ?? 'blank'}</button>
            </div>
          </div>
        ) : (
          <div key={x.seq} className="row" style={{ minHeight: 0, padding: '6px 0 0' }}>
            <div className="grow small problem" style={{ margin: 0 }}>Not accepted{x.holeId ? ` (hole ${hole(x.holeId) ?? '?'}, ${who(x.participantId)})` : ''}: {x.reason}</div>
            <button className="link" disabled={busy} onClick={() => act(() => api.resolve!(x.seq, 'theirs'))}>OK</button>
          </div>
        );
      })}
    </div>
  );
}
