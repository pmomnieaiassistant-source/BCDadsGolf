// A guest's scorecard link: the round screen with no sign-in, no menus, and only the guest's own card to enter.
// Address: #/guest/<token>/<tab>/<hole>. Nothing is kept on the phone: the link is the guest's way back in.
import { useEffect, useMemo, useState } from 'react';
import { BackendCtx } from './backend';
import { Empty, Top } from '../components/ui';
import { GuestBackend, type GuestPort, type GuestView } from '../data/guest';
import { RoundScreen } from '../screens/Round';

const until = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'long' });

export function GuestScorecard({ port, base, tab, arg }: { port: GuestPort; base: string; tab?: string; arg?: string }) {
  const api = useMemo(() => new GuestBackend(port), [port]);
  const [st, setSt] = useState<{ v: GuestView } | { err: string } | null>(null);
  useEffect(() => { api.load().then((v) => setSt({ v }), (e: Error) => setSt({ err: e.message })); }, [api]);

  if (!st) return <main aria-busy="true" />;
  if ('err' in st) return (
    <main>
      <Top title="The Press" ctx="Guest scorecard" />
      <Empty title="This scorecard link is not working"><p>{st.err}</p><p className="small muted">If you were sent a newer link, use that one. Otherwise ask the person who sent it.</p></Empty>
    </main>
  );
  const { v } = st;
  const name = v.round.participants.find((p) => p.id === v.pid)?.name ?? 'Guest';
  return (
    <BackendCtx.Provider value={{ api, me: { id: `guest:${v.pid}`, name, index: null }, setMe: () => undefined }}>
      <div className="app">
        <p className="small muted" style={{ margin: '8px 16px 0' }}>
          {name}'s scorecard. {v.round.status === 'in_progress' ? 'Enter your own scores; everyone else’s appear as they are entered.' : 'The round is over; scores are read-only.'} This link works until {until(v.until)}.
        </p>
        <RoundScreen id={v.round.id} tab={tab || 'hole'} arg={arg} basePath={base} guestPid={v.pid} />
      </div>
    </BackendCtx.Provider>
  );
}
