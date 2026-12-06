// A guest's scorecard link: the round screen with no sign-in, no menus, and only the guest's own card to enter.
// Address: #/guest/<token>/<tab>/<hole>. Nothing is kept on the phone: the link is the guest's way back in.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { BackendCtx } from './backend';
import { Empty, Top } from '../components/ui';
import { GuestBackend, liveFromRounds, type GuestPort, type GuestView, type TourGuestPort, type TourGuestView } from '../data/guest';
import type { TournamentPort } from '../data/tournaments';
import { RoundScreen } from '../screens/Round';
import { TournamentDetail, type TourEnv } from '../screens/Tournaments';

const until = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'long' });

export function GuestScorecard({ port, base, tab, arg, top }: { port: GuestPort; base: string; tab?: string; arg?: string; top?: ReactNode }) {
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
        {top}
        <p className="small muted" style={{ margin: '8px 16px 0' }}>
          {name}'s scorecard. {v.round.status === 'in_progress' ? 'Enter your own scores; everyone else’s appear as they are entered.' : 'The round is over; scores are read-only.'} This link works until {until(v.until)}.
        </p>
        <RoundScreen id={v.round.id} tab={tab || 'hole'} arg={arg} basePath={base} guestPid={v.pid} />
      </div>
    </BackendCtx.Provider>
  );
}

const no = (): never => { throw new Error('A guest link only shows the tournament.'); };

/**
 * A guest's tournament link: #/guest/t/<token>, the whole tournament (refreshed every few seconds), with the guest's
 * own scorecards on top; #/guest/t/<token>/card/<round>/<tab>/<hole>, their card in a round of their match.
 */
export function TourGuestPage({ port, base, rest }: { port: TourGuestPort; base: string; rest: string[] }) {
  const [last, setLast] = useState<TourGuestView | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const names = useRef<Record<string, string>>({});
  const tournaments = useMemo<TournamentPort>(() => ({
    view: async () => {
      let v: TourGuestView;
      try { v = await port.view(); } catch (e) { setErr((e as Error).message); throw e; }
      setErr(null);
      names.current = v.names;
      setLast(v);
      return { tournament: v.tournament, now: new Date().toISOString(), live: liveFromRounds(v) };
    },
    list: no, create: no, update: no, result: no, correct: no, link: no, card: no,
  }), [port]);
  const [card, roundId, tab, hole] = rest;
  const roundPort = useMemo(() => (card === 'card' && roundId ? port.round(roundId) : null), [port, card, roundId]);
  if (roundPort) return <GuestScorecard key={roundId} port={roundPort} base={`${base}/card/${roundId}`} tab={tab} arg={hole}
    top={<a className="small" href={`#${base}`} style={{ display: 'block', margin: '8px 16px 0' }}>‹ The whole tournament</a>} />;

  if (err && !last) return (
    <main>
      <Top title="The Press" ctx="Guest link" />
      <Empty title="This link is not working"><p>{err}</p><p className="small muted">If you were sent a newer link, use that one. Otherwise ask the person who sent it.</p></Empty>
    </main>
  );
  const env: TourEnv = { tournaments, me: '', name: (id) => names.current[id] ?? 'A member', members: [], base: `#${base}` };
  const me = last?.tournament.guests?.find((g) => g.id === last.guestId)?.name;
  const top = last && (
    <div className="card">
      <div className="label">{me ? `${me}'s link` : 'Your link'}</div>
      {last.cards.length ? last.cards.map((c) => (
        <a key={c.matchId} className="btn primary block" style={{ marginTop: 8 }} href={`#${base}/card/${c.roundId}`}>Your scorecard: {c.session}</a>
      )) : <p className="small">Your scorecard appears here once a round is set up for your match.</p>}
      <p className="small muted" style={{ marginBottom: 0 }}>Everything below updates as scores come in. This link works until {until(last.until)}.</p>
    </div>
  );
  return <div className="app"><TournamentDetail env={env} id={last?.tournament.id ?? 'guest'} opts={{ noBack: true, refreshMs: 15000, top }} /></div>;
}
