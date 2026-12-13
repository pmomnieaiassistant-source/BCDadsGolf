import { lazy, Suspense, useEffect, useState } from 'react';
import { LocalBackend } from '../data/local';
import { openKV } from '../data/kv';
import type { Me, PressBackend } from '../data/backend';
import { BackendCtx } from './backend';
import { FLAGS } from './flags';
import { href, useRoute } from './router';
import { Icon } from '../components/ui';
import { PlayDictation } from '../components/PlayDictation';
import { LiveRound } from '../components/LiveRound';
import { PlayHome } from '../screens/PlayHome';
import { Setup } from '../screens/Setup';
import { makeSchedule, type Schedule } from './schedule';
import { RoundScreen } from '../screens/Round';
import { HomeScreen } from '../screens/Home';
import type { ContextPeople } from '../screens/Money';
import { isGuestId } from '../domain/competition/tournament';
import { ComingLater } from '../screens/ComingLater';
import { FeedScreen } from '../screens/Feed';
import { CourseEditor, CourseSaved } from '../screens/CourseEditor';
import { CourseDetail, CoursesList } from '../screens/Courses';
import { GamesGuide } from '../screens/GamesGuide';
import { ImportRound } from '../screens/Import';
import { UpdateBar } from '../pwa/update';
import type { CompetePort } from '../data/compete';
import type { AdminPort } from '../data/admin';
import type { SeasonPort } from '../data/seasons';
import type { TournamentPort } from '../data/tournaments';
import { CompeteRoutes } from '../screens/Compete';

// The design lab exists only in development: a production build leaves it (and its made-up data) out entirely.
const DesignLab = import.meta.env.DEV ? lazy(() => import('../design-lab/DesignLab').then((m) => ({ default: m.DesignLab }))) : null;
import { useApi, useLoad } from './backend';

/** Loads the club directory and course library once, then shows the Compete screens. */
function CompeteArea({ port, seasons, tournaments, route }: { port: CompetePort; seasons?: SeasonPort; tournaments?: TournamentPort; route: string[] }) {
  const { api, me } = useApi();
  const dir = useLoad(async () => ({ members: (await api.members?.()) ?? [me], courses: await api.courses() }), [api]);
  if (!dir.data) return <main aria-busy="true">{dir.error && <p className="problem">{dir.error}</p>}</main>;
  const { members, courses } = dir.data;
  const name = (id: string) => (id === me.id ? 'You' : members.find((m) => m.id === id)?.name ?? 'A member');
  return <CompeteRoutes port={port} seasons={FLAGS.championships ? seasons : undefined} tournaments={FLAGS.tournaments ? tournaments : undefined} route={route} base="#/compete" me={me.id} name={name} members={members} courses={courses} rounds={() => api.rounds()} round={(id) => api.round(id)} />;
}

/** Round setup for one scheduled match: finds it among what is scheduled for you, then sets the round up from it. */
function PlanSetup({ schedule, keyOf }: { schedule: Schedule; keyOf: string }) {
  const plans = useLoad(() => schedule.load(), [schedule]);
  if (plans.error) return <main><p className="problem">{plans.error}</p><a className="btn" href="#/play">Back to Play</a></main>;
  if (!plans.data) return <main aria-busy="true" />;
  const plan = plans.data.find((p) => p.key === keyOf);
  if (!plan) return <main><h1>Nothing to play</h1><p>This match has been played, settled or changed. It is no longer waiting for a round.</p><a className="btn" href="#/play">Back to Play</a></main>;
  return <Setup key={plan.key} plan={plan} schedule={schedule} />;
}

export function App({ backend, compete, seasons, tournaments, admin }: { backend?: PressBackend; compete?: CompetePort; seasons?: SeasonPort; tournaments?: TournamentPort; admin?: AdminPort }) {
  const [ctx, setCtx] = useState<{ api: PressBackend; me: Me } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    (async () => {
      const api = backend ?? new LocalBackend(await openKV());
      setCtx({ api, me: await api.me() });
    })().catch((e: Error) => setErr(e.message));
  }, [backend]);
  const route = useRoute();
  if (err) return <main><h1>Something went wrong</h1><p>{err}</p></main>;
  if (!ctx) return <main aria-busy="true" />;
  const [top] = route;
  const schedule = scheduleFor(ctx.api, ctx.me.id, compete, tournaments);
  const contextPeople: ContextPeople = async (w) => {
    if (w.roundId) {
      const r = await ctx.api.round(w.roundId);
      if (!r) throw new Error('No such round.');
      return { title: `${r.layout.courseName} · ${r.playDate}`, back: `#/play/round/${r.id}/games`, people: [...new Set([r.createdBy, ...r.participants.map((p) => p.memberId).filter((x): x is string => !!x)])] };
    }
    if (!tournaments || !w.tournamentId) throw new Error('Tournaments are not available.');
    const t = (await tournaments.view(w.tournamentId)).tournament;
    return { title: t.name, back: `#/compete/tournaments/${t.id}`, people: [...new Set([t.organizer, ...t.teams.flatMap((tm) => [tm.captain, ...tm.players])].filter((x): x is string => !!x && !isGuestId(x)))] };
  };
  const section = top === 'feed' || top === 'compete' || top === 'home' ? top : 'play';
  const inRound = route[0] === 'play' && route[1] === 'round';
  let screen;
  if (top === 'design-lab' && FLAGS.designLab && DesignLab) screen = <Suspense fallback={<main aria-busy="true" />}><DesignLab route={route.slice(1)} /></Suspense>;
  else if (top === 'feed' && FLAGS.feed) screen = <FeedScreen route={route.slice(1)} />;
  else if (top === 'feed') screen = <ComingLater title="Feed" text="Following friends’ rounds, results and the clubhouse chat will appear here once the club’s shared server is set up." />;
  else if (top === 'compete' && FLAGS.challenges && compete) screen = <CompeteArea port={compete} seasons={seasons} tournaments={tournaments} route={route.slice(1)} />;
  else if (top === 'compete') screen = <ComingLater title="Compete" text="Challenges, tournaments and the season are built and tested, and are switched off until the owner turns them on." />;
  else if (top === 'home') screen = <HomeScreen route={route.slice(1)} admin={admin} contextPeople={contextPeople} />;
  else if (route[1] === 'new' && route[2] === 'course' && route[3]) screen = <Setup key={'course:'+route[3]} initialCourseId={route[3]} />;
  else if (route[1] === 'new' && route[2] === 'again' && route[3]) screen = <Setup key={'again:' + route[3]} againId={route[3]} />;
  else if (route[1] === 'new' && route[2] && schedule) screen = <PlanSetup schedule={schedule} keyOf={route.slice(2).join('/')} />;
  else if (route[1] === 'new') screen = <Setup />;
  else if (route[1] === 'import') screen = <ImportRound />;
  else if (route[1] === 'courses' && route[2] === 'new') screen = <CourseEditor />;
  else if (route[1] === 'courses' && route[2] && route[3] === 'tees') screen = <CourseEditor courseId={route[2]} back={`#/play/courses/${route[2]}/saved`} />;
  else if (route[1] === 'courses' && route[2] && route[3] === 'saved') screen = <CourseSaved courseId={route[2]} />;
  else if (route[1] === 'courses' && route[2]) screen = <CourseDetail courseId={route[2]} />;
  else if (route[1] === 'courses') screen = <CoursesList />;
  else if (route[1] === 'games') screen = <GamesGuide />;
  else if (inRound) screen = <RoundScreen id={route[2]!} tab={route[3] ?? 'hole'} arg={route[4]} />;
  else screen = <PlayHome schedule={schedule} />;
  return (
    <BackendCtx.Provider value={{ ...ctx, setMe: (me) => setCtx({ ...ctx, me }) }}>
      <div className="app">
        {!inRound && <UpdateBar />}
        <LiveRound routeRoundId={inRound ? route[2] : undefined} />
        {screen}
        <nav className="tabs" aria-label="Main">
          {(['feed', 'play', 'compete', 'home'] as const).map((s) => (
            s === 'play' ? <PlayDictation key={s} route={route} selected={section === s} /> : <a key={s} href={href('/' + s)} aria-current={section === s ? 'page' : undefined}><Icon name={s} />{s[0]!.toUpperCase() + s.slice(1)}</a>
          ))}
        </nav>
      </div>
    </BackendCtx.Provider>
  );
}

// One schedule per backend and ports, so screens that load from it don't reload on every render.
let memo: { key: unknown[]; s: Schedule | undefined } | null = null;
function scheduleFor(api: PressBackend, me: string, compete?: CompetePort, tournaments?: TournamentPort): Schedule | undefined {
  const c = FLAGS.challenges ? compete : undefined, t = FLAGS.tournaments ? tournaments : undefined;
  const key = [api, me, c, t];
  if (memo && memo.key.every((k, i) => k === key[i])) return memo.s;
  const s = c || t ? makeSchedule({ me, members: async () => (await api.members?.()) ?? [await api.me()], compete: c, tournaments: t }) : undefined;
  memo = { key, s };
  return s;
}
