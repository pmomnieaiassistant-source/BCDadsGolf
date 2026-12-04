// Dev-only gallery: each screen state from a synthetic fixture, in its own in-memory backend. Creates no real records.
import { useEffect, useState } from 'react';
import { BackendCtx, useApi } from '../app/backend';
import { MemoryKV } from '../data/kv';
import { LocalBackend } from '../data/local';
import { RoundScreen } from '../screens/Round';
import { Top } from '../components/ui';
import { FIXTURES, LAB_ME } from './fixtures';

export function DesignLab({ route }: { route: string[] }) {
  const parent = useApi();
  const [fx, tab, arg] = route;
  const [api, setApi] = useState<LocalBackend | null>(null);
  useEffect(() => {
    if (!fx || !FIXTURES[fx]) { setApi(null); return; }
    const kv = new MemoryKV();
    const r = FIXTURES[fx].round();
    void Promise.all([kv.set('me', JSON.stringify(LAB_ME)), kv.set(`round:${r.id}`, JSON.stringify(r))]).then(() => setApi(new LocalBackend(kv)));
  }, [fx]);
  if (!fx || !FIXTURES[fx]) return (
    <main>
      <Top back="#/home" title="Design lab" ctx="Synthetic fixtures; nothing is saved" />
      <ul className="list card" style={{ padding: '0 14px' }}>
        {Object.entries(FIXTURES).map(([k, f]) => <li key={k}><a className="row" href={`#/design-lab/${k}/${f.tab}`}><div className="grow"><div className="title">{f.label}</div><div className="small muted">{k}</div></div>›</a></li>)}
      </ul>
    </main>
  );
  if (!api) return <main aria-busy="true" />;
  return (
    <BackendCtx.Provider value={{ api, me: LAB_ME, setMe: parent.setMe }}>
      <LabRound fx={fx} tab={tab ?? FIXTURES[fx].tab} arg={arg} />
    </BackendCtx.Provider>
  );
}

function LabRound({ fx, tab, arg }: { fx: string; tab: string; arg?: string }) {
  return <RoundScreen id="lab-round" tab={tab} arg={arg} basePath={`/design-lab/${fx}`} />;
}
