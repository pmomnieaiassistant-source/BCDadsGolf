// A live round: Hole | Card | Games | Finish. Scores are the one canonical gross per player and hole.
// Each tab lives in ./round/; this screen loads the round, keeps it current and sends the round commands.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useApi } from '../app/backend';
import { GuestCards } from '../components/GuestCards';
import { NotesTab } from '../components/Journal';
import { ScanCard } from '../components/ScanCard';
import { SyncBar } from '../components/SyncBar';
import { Empty, Top } from '../components/ui';
import type { RoundCommand } from '../data/backend';
import { useLedger } from '../data/ledger';
import { formatById } from '../domain/games/registry';
import type { Round } from '../domain/round/round';
import { RoundMoney } from './Money';
import { CardTab } from './round/CardTab';
import { FinishTab, LeaveSheet } from './round/FinishTab';
import { GamesTab } from './round/GamesTab';
import { HoleTab } from './round/HoleTab';
import { Base, GuestPid, isPlayer, safeResult, type Send, type SendRound } from './round/shared';

export { ScoreCard } from './round/CardTab';
export { DeleteRound } from './round/FinishTab';

export function RoundScreen({ id, tab: asked, arg, basePath, guestPid }: { id: string; tab: string; arg?: string; basePath?: string; guestPid?: string }) {
  const { api, me } = useApi();
  const [r, setR] = useState<Round | null | undefined>(undefined);
  const [status, setStatus] = useState<{ text: string; bad?: boolean } | null>(null);
  const [leaving, setLeaving] = useState(false);
  // The old Standings tab now lives inside Games; links to it still work.
  const tab = asked === 'standings' ? 'games' : asked;

  useEffect(() => {
    let live = true;
    api.round(id).then((x) => live && setR(x));
    const off = api.watch(id, (x) => live && setR(x));
    return () => { live = false; off(); };
  }, [api, id]);

  useEffect(() => {
    if (!status || status.bad || status.text !== 'Saved') return;
    const t = setTimeout(() => setStatus(null), 2500);
    return () => clearTimeout(t);
  }, [status]);

  const sendRound: SendRound = useCallback(async (c: RoundCommand) => {
    setStatus({ text: 'Saving…' });
    try {
      const next = await api.command(id, c);
      setR(next);
      setStatus({ text: 'Saved' });
      return next;
    } catch (e) {
      setStatus({ text: (e as Error).message, bad: true });
      return null;
    }
  }, [api, id]);
  const send: Send = useCallback(async (c) => (await sendRound(c)) !== null, [sendRound]);

  const results = useMemo(() => (r ? r.games.map((g) => ({ g, res: safeResult(r, g) })) : []), [r]);
  const ledger = useLedger();

  if (r === undefined) return <main aria-busy="true"><Top back="#/play" /></main>;
  if (r === null) return (
    <main>
      <Top back="#/play" />
      <Empty title="This round is not on this phone">
        <p className="small">Rounds are kept on the phone that started them until the shared server is switched on.</p>
        <a className="btn" href="#/play">Back to Play</a>
      </Empty>
    </main>
  );

  const base = '#' + (basePath ?? `/play/round/${r.id}`);
  const guest = guestPid ?? null;
  const tabs: Array<[string, string]> = [
    ['hole', 'Hole'], ['card', 'Card'], ['games', 'Games'],
    ['finish', r.status === 'in_progress' && !guest ? 'Finish' : 'Round'],
  ];
  const nine = r.holes.length === 9 && r.layout.holes.length === 18 ? (r.scope === 'front' ? ' · front 9' : ' · back 9') : '';
  const ctx = `${r.layout.courseName}${r.layout.tee ? ` · ${r.layout.tee.name}` : ''}${nine}`;
  const keeper = !guest && r.status === 'in_progress' && r.createdBy === me.id && !basePath;
  const player = !guest && isPlayer(r, me.id);

  return (
    <Base.Provider value={base.slice(1)}>
      <GuestPid.Provider value={guest}>
        <main className={tab === 'hole' ? 'live-hole-main' : undefined}>
          <Top back={guest ? undefined : '#/play'} onBack={keeper ? () => setLeaving(true) : undefined} title="The Press" ctx={ctx} />
          {leaving && !guest && <LeaveSheet r={r} send={send} onClose={() => setLeaving(false)} />}
          <SyncBar round={r} onChanged={() => void api.round(id).then((x) => x && setR(x))} />
          <nav className="rtabs" aria-label="Round">
            {tabs.map(([k, t]) => <a key={k} href={`${base}/${k}`} aria-current={tab === k ? 'page' : undefined}>{t}</a>)}
          </nav>
          {r.status !== 'in_progress' && tab !== 'finish' && (
            <p className="small muted">This round is {r.status === 'finished' ? 'finished' : 'deleted'}. Scores are read-only.</p>
          )}

          {tab === 'hole' && <HoleTab r={r} meId={me.id} n={arg ? Number(arg) : null} send={send} sendRound={sendRound} results={results} status={status} />}

          {tab === 'card' && <CardTab r={r} meId={me.id} send={send} />}
          {tab === 'card' && !guest && <ScanCard r={r} meId={me.id} send={send} />}
          {tab === 'card' && !guest && <GuestCards r={r} />}

          {tab === 'games' && <GamesTab r={r} meId={me.id} send={send} results={results} />}
          {tab === 'games' && !guest && ledger && isPlayer(r, me.id) && (
            <RoundMoney port={ledger} roundId={r.id} live={r.status === 'in_progress'} keeper={r.createdBy === me.id}
              games={r.games.map((g) => ({
                id: g.id, formatId: g.formatId, name: formatById(g.formatId)?.name ?? 'Game',
                allMembers: g.playerIds.every((pid) => r.participants.some((p) => p.id === pid && p.kind === 'member' && !!p.memberId)),
              }))} />
          )}

          {tab === 'finish' && <FinishTab r={r} meId={me.id} send={send} />}
          {tab === 'journal' && player && <NotesTab r={r} />}

          {/* On the Hole tab the saving line sits in the bar at the bottom instead. */}
          {status && tab !== 'hole' && (
            <div className="status-line" role="status" style={status.bad ? { color: 'var(--rust)' } : undefined}>{status.text}</div>
          )}
        </main>
      </GuestPid.Provider>
    </Base.Provider>
  );
}
