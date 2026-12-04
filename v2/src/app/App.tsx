import { useEffect, useState } from 'react';
import { LocalBackend } from '../data/local';
import { openKV } from '../data/kv';
import type { Me, PressBackend } from '../data/backend';
import { BackendCtx } from './backend';
import { FLAGS } from './flags';
import { href, useRoute } from './router';
import { Icon } from '../components/ui';
import { PlayHome } from '../screens/PlayHome';
import { Setup } from '../screens/Setup';
import { RoundScreen } from '../screens/Round';
import { HomeScreen } from '../screens/Home';
import { ComingLater } from '../screens/ComingLater';
import { DesignLab } from '../design-lab/DesignLab';
import { UpdateBar } from '../pwa/update';

export function App({ backend }: { backend?: PressBackend }) {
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
  const section = top === 'feed' || top === 'compete' || top === 'home' ? top : 'play';
  const inRound = route[0] === 'play' && route[1] === 'round';
  let screen;
  if (top === 'design-lab' && FLAGS.designLab) screen = <DesignLab route={route.slice(1)} />;
  else if (top === 'feed') screen = <ComingLater title="Feed" text="Following friends’ rounds, results and the clubhouse chat will appear here once the club’s shared server is set up." />;
  else if (top === 'compete') screen = <ComingLater title="Compete" text="Challenges, tournaments and the season are built and tested, and are switched off until the owner turns them on." />;
  else if (top === 'home') screen = <HomeScreen route={route.slice(1)} />;
  else if (route[1] === 'new') screen = <Setup />;
  else if (inRound) screen = <RoundScreen id={route[2]!} tab={route[3] ?? 'hole'} arg={route[4]} />;
  else screen = <PlayHome />;
  return (
    <BackendCtx.Provider value={{ ...ctx, setMe: (me) => setCtx({ ...ctx, me }) }}>
      <div className="app">
        {!inRound && <UpdateBar />}
        {screen}
        <nav className="tabs" aria-label="Main">
          {(['feed', 'play', 'compete', 'home'] as const).map((s) => (
            <a key={s} href={href('/' + s)} aria-current={section === s ? 'page' : undefined}><Icon name={s} />{s[0]!.toUpperCase() + s.slice(1)}</a>
          ))}
        </nav>
      </div>
    </BackendCtx.Provider>
  );
}
