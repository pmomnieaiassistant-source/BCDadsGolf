// Dev-only gallery: each screen state from a synthetic fixture, in its own in-memory backend. Creates no real records.
import { useEffect, useMemo, useState } from 'react';
import { BackendCtx, useApi } from '../app/backend';
import { MemoryKV } from '../data/kv';
import { LocalBackend } from '../data/local';
import { RoundScreen } from '../screens/Round';
import { Top } from '../components/ui';
import { FIXTURES, LAB_ME } from './fixtures';
import { FakeAuth } from '../data/auth';
import { ChaseLab, CrossLab } from './MatchLab';
import { CompeteLab, SeasonLab } from './CompeteLab';
import { FeedScreen } from '../screens/Feed';
import { ClubAdmin } from '../screens/Club';
import { FakeAdmin } from '../data/admin';
import { labSaid, labScan, PHASE2 } from './phase2';
import { AiCtx, FakeAi } from '../data/ai';
import { GuestScorecard, TourGuestPage } from '../app/GuestApp';
import { MoneyLab } from './MoneyLab';
import { ScheduleLab } from './ScheduleLab';
import { CourseEditor } from '../screens/CourseEditor';
import { LabLinksBackend, labGuestPort, labTourGuestPort } from './guestLab';

const labAdmin = new FakeAdmin();
import { AcceptInvite, CheckEmail, Forgot, LinkInvalid, NewPassword, SignIn, Suspended } from '../screens/Auth';

const fakeAuth = new FakeAuth();
const AUTH: Record<string, { label: string; el: () => React.ReactNode }> = {
  'sign-in': { label: 'Sign in (alex@example.test / correct horse battery staple)', el: () => <SignIn auth={fakeAuth} onDone={() => alert('Signed in')} /> },
  forgot: { label: 'Forgot password', el: () => <Forgot auth={fakeAuth} /> },
  invite: { label: 'Accept an invitation', el: () => <AcceptInvite auth={fakeAuth} token="lab-token" /> },
  'invite-bad': { label: 'Invitation link that no longer works', el: () => <LinkInvalid /> },
  verify: { label: 'Check your email', el: () => <CheckEmail email="pat@example.test" /> },
  'new-password': { label: 'New password', el: () => <NewPassword auth={fakeAuth} onDone={() => alert('Saved')} /> },
  suspended: { label: 'Suspended', el: () => <Suspended onSignOut={() => undefined} /> },
};

export function DesignLab({ route }: { route: string[] }) {
  const parent = useApi();
  const [fx, tab, arg] = route;
  const [api, setApi] = useState<LocalBackend | null>(null);
  useEffect(() => {
    if (!fx || !FIXTURES[fx]) { setApi(null); return; }
    const kv = new MemoryKV();
    const r = FIXTURES[fx].round();
    void Promise.all([kv.set('me', JSON.stringify(LAB_ME)), kv.set(`round:${r.id}`, JSON.stringify(r))]).then(() => setApi(new LabLinksBackend(kv)));
  }, [fx]);
  const guestPort = useMemo(() => (fx === 'guest' && (tab === 'live' || tab === 'final' || tab === 'ended') ? labGuestPort(tab) : null), [fx, tab]);
  const tourPort = useMemo(() => (fx === 'guest-tour' && (tab === 'live' || tab === 'ended') ? labTourGuestPort(tab) : null), [fx, tab]);
  if (tourPort) return <TourGuestPage key={tab} port={tourPort} base={`/design-lab/guest-tour/${tab}`} rest={route.slice(2)} />;
  if (guestPort) return <GuestScorecard key={tab} port={guestPort} base={`/design-lab/guest/${tab}`} tab={arg} arg={route[3]} />;
  if (fx === 'auth' && tab && AUTH[tab]) return <>{AUTH[tab].el()}</>;
  if (fx === 'chase') return <ChaseLab />;
  if (fx === 'cross') return <CrossLab />;
  if (fx === 'compete') return <CompeteLab route={route.slice(1)} />;
  if (fx === 'season') return <SeasonLab />;
  if (fx === 'money') return <MoneyLab route={route.slice(1)} />;
  if (fx === 'course-scan') return <AiCtx.Provider value={labCourseAi}><CourseEditor back="#/design-lab" /></AiCtx.Provider>;
  if (fx === 'feed') return <FeedLab route={route.slice(1)} />;
  if (fx === 'scheduled') return <ScheduleLab route={route.slice(1)} />;
  if (fx === 'data' && tab && PHASE2[tab]) return (
    <main><Top back="#/design-lab" title={PHASE2[tab].label} />
      <pre className="small" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{JSON.stringify(PHASE2[tab].data(), null, 2)}</pre>
    </main>
  );
  if (fx === 'club') return <BackendCtx.Provider value={{ ...parent, me: { ...LAB_ME, role: 'owner' } }}><ClubAdmin admin={labAdmin} back="#/design-lab" /></BackendCtx.Provider>;
  if (!fx || !FIXTURES[fx]) return (
    <main>
      <Top back="#/home" title="Design lab" ctx="Synthetic fixtures; nothing is saved" />
      <ul className="list card" style={{ padding: '0 14px' }}>
        {Object.entries(FIXTURES).map(([k, f]) => <li key={k}><a className="row" href={`#/design-lab/${k}/${f.tab}`}><div className="grow"><div className="title">{f.label}</div><div className="small muted">{k}</div></div>›</a></li>)}
      </ul>
      <h2>Head to head</h2>
      <ul className="list card" style={{ padding: '0 14px' }}>
        <li><a className="row" href="#/design-lab/chase"><div className="grow"><div className="title">Sealed chase (play on different days)</div></div>›</a></li>
        <li><a className="row" href="#/design-lab/cross"><div className="grow"><div className="title">Cross-course scorecard</div></div>›</a></li>
        <li><a className="row" href="#/design-lab/compete"><div className="grow"><div className="title">Challenges: inbox, terms, counter, sealed match</div></div>›</a></li>
        <li><a className="row" href="#/design-lab/feed"><div className="grow"><div className="title">Feed: live and finished rounds, follow live</div></div>›</a></li>
        <li><a className="row" href="#/design-lab/season"><div className="grow"><div className="title">Club season: standings, fixtures, playoff</div></div>›</a></li>
      </ul>
      <h2>Guest scorecard link (what a guest sees, no sign-in)</h2>
      <ul className="list card" style={{ padding: '0 14px' }}>
        <li><a className="row" href="#/design-lab/guest/live"><div className="grow"><div className="title">Live round: Sam enters their own scores</div></div>›</a></li>
        <li><a className="row" href="#/design-lab/guest/final"><div className="grow"><div className="title">Finished round: read-only</div></div>›</a></li>
        <li><a className="row" href="#/design-lab/guest/ended"><div className="grow"><div className="title">Link expired or turned off</div></div>›</a></li>
        <li><a className="row" href="#/design-lab/guest-tour/live"><div className="grow"><div className="title">Tournament link: the whole event, and Sam's own card</div></div>›</a></li>
        <li><a className="row" href="#/design-lab/guest-tour/ended"><div className="grow"><div className="title">Tournament link expired</div></div>›</a></li>
      </ul>
      <p className="small muted">Sending a guest their link: open any round above, Card tab, Guests' scorecards.</p>
      <h2>Money (made-up golfers)</h2>
      <ul className="list card" style={{ padding: '0 14px' }}>
        <li><a className="row" href="#/design-lab/money/start"><div className="grow"><div className="title">Home card and a round's stakes</div></div>›</a></li>
        <li><a className="row" href="#/design-lab/scheduled"><div className="grow"><div className="title">Scheduled rounds: on Play, in setup, the match card</div></div>›</a></li>
        <li><a className="row" href="#/design-lab/money"><div className="grow"><div className="title">Money: balances, settle up, history</div></div>›</a></li>
        <li><a className="row" href="#/design-lab/money/round/lab-round"><div className="grow"><div className="title">A round's costs and bets</div></div>›</a></li>
        <li><a className="row" href="#/design-lab/money/e/b1"><div className="grow"><div className="title">A settled bet with its thread</div></div>›</a></li>
        <li><a className="row" href="#/design-lab/money/add/cost/round/lab-round"><div className="grow"><div className="title">Add a cost</div></div>›</a></li>
        <li><a className="row" href="#/design-lab/money/add/bet"><div className="grow"><div className="title">Add a bet</div></div>›</a></li>
      </ul>
      <h2>Club</h2>
      <ul className="list card" style={{ padding: '0 14px' }}>
        <li><a className="row" href="#/design-lab/course-scan"><div className="grow"><div className="title">Add a course from a photo of the printed card</div></div>›</a></li>
        <li><a className="row" href="#/design-lab/club"><div className="grow"><div className="title">Admin: invitations, requests and members</div></div>›</a></li>
      </ul>
      <h2>Phase 2 data (for the redesign)</h2>
      <ul className="list card" style={{ padding: '0 14px' }}>
        {Object.entries(PHASE2).map(([k, f]) => <li key={k}><a className="row" href={`#/design-lab/data/${k}`}><div className="grow"><div className="title">{f.label}</div></div>›</a></li>)}
      </ul>
      <h2>Sign-in screens</h2>
      <ul className="list card" style={{ padding: '0 14px' }}>
        {Object.entries(AUTH).map(([k, f]) => <li key={k}><a className="row" href={`#/design-lab/auth/${k}`}><div className="grow"><div className="title">{f.label}</div></div>›</a></li>)}
      </ul>
    </main>
  );
  if (!api) return <main aria-busy="true" />;
  return (
    <BackendCtx.Provider value={{ api, me: LAB_ME, setMe: parent.setMe }}>
      <AiCtx.Provider value={labAi(fx)}><LabRound fx={fx} tab={tab ?? FIXTURES[fx].tab} arg={arg} /></AiCtx.Provider>
    </BackendCtx.Provider>
  );
}

/** A pretend AI service that reads a made-up printed card (Sample Pines, two sets of tees, one box unreadable). */
const labCourseAi = Object.assign(new FakeAi(() => new Error('No round here.'), 10, 1200), {
  course: {
    name: 'Sample Pines', tees: [{ name: 'Blue', rating: 71.4, slope: 129 }, { name: 'White', rating: 69.8, slope: 124 }],
    holes: [4, 4, 3, 5, 4, 4, 3, 4, 5, 4, 3, 5, 4, 4, 4, 3, 5, 4].map((par, i) => ({ number: i + 1, par, si: i === 12 ? null : [7, 3, 17, 1, 11, 5, 15, 9, 13, 8, 18, 2, 10, 4, 12, 16, 6, 14][i]!, yards: { Blue: par * 95 + (i % 4) * 12, White: par * 88 + (i % 4) * 10 } })),
  },
});

/** A pretend AI service per fixture: the card scan reads a made-up card for that fixture's round. */
const labAis: Record<string, FakeAi> = {};
const labAi = (fx: string) => (labAis[fx] ??= Object.assign(new FakeAi(() => labScan(FIXTURES[fx]!.round()), 20, 1200, (_id, hole, text) => labSaid(FIXTURES[fx]!.round(), hole, text, LAB_ME.id)), {
  // Made-up answers for Read my notes and Write a recap (the lab's notes are whatever you type on the Notes tab).
  reading: {
    summary: 'You drove it well on the front and lost shots around the greens. Two three-putts on the back.',
    facts: [
      { hole: 4, kind: 'club', value: '3 wood off the tee', certainty: 'stated', intended: false, quote: 'hit 3 wood off the tee' },
      { hole: 4, kind: 'lie', value: 'fairway bunker', certainty: 'stated', intended: false, quote: 'ended up in the fairway bunker' },
      { hole: 12, kind: 'putts', value: '3', certainty: 'stated', intended: false, quote: 'three putt from 20 feet' },
      { hole: 12, kind: 'distance', value: '20 feet', certainty: 'stated', intended: false, quote: 'three putt from 20 feet' },
      { hole: null, kind: 'other', value: 'Hit more 3 wood next time', certainty: 'stated', intended: true, quote: 'next time hit more 3 wood' },
    ],
    questions: ['On hole 12, was the first putt from 20 feet or the second?'],
    dropped: 1,
  },
  // Made-up answer for Check my round's closer look (shown once a note is on a hole).
  reviewed: {
    holes: [{ hole: 4, total: 6, putts: 2, penalties: 1, complete: true, shots: [
      { quote: 'hit 3 wood off the tee', what: '3 wood off the tee, into the water', club: '3 wood', strokes: 1 },
      { quote: 'took a drop', what: 'penalty drop', club: null, strokes: 1 },
      { quote: 'hit 8 iron short', what: '8 iron, short', club: '8 iron', strokes: 1 },
      { quote: 'chipped on', what: 'chip onto the green', club: null, strokes: 1 },
      { quote: 'two putts', what: 'two putts', club: null, strokes: 2 },
    ] }],
    moves: [], questions: ['On hole 4, was the drop your third shot or your second?'], dropped: 0,
  },
  recapped: { title: 'Robin edges it at level par', text: 'Robin Green went round in 72, level par, one ahead of Alex Fairway on 73. Sam Bunker finished on 77.\n\nAlex took the skins on the back nine to make it closer than the totals say.' },
}));

function LabRound({ fx, tab, arg }: { fx: string; tab: string; arg?: string }) {
  return <RoundScreen id="lab-round" tab={tab} arg={arg} basePath={`/design-lab/${fx}`} />;
}

/** Feed over three fixture rounds (one live, one finished, one with a ghost). */
function FeedLab({ route }: { route: string[] }) {
  const parent = useApi();
  const [api, setApi] = useState<LocalBackend | null>(null);
  useEffect(() => {
    const kv = new MemoryKV();
    const rs = (['live', 'final', 'ghost'] as const).map((k, i) => ({ ...FIXTURES[k]!.round(), id: `lab-feed-${i}` }));
    void Promise.all([kv.set('me', JSON.stringify(LAB_ME)), ...rs.map((r) => kv.set(`round:${r.id}`, JSON.stringify(r)))]).then(() => setApi(new LocalBackend(kv)));
  }, []);
  if (!api) return <main aria-busy="true" />;
  return <BackendCtx.Provider value={{ api, me: LAB_ME, setMe: parent.setMe }}><FeedScreen route={route} base="#/design-lab/feed" /></BackendCtx.Provider>;
}
