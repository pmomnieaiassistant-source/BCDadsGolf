import { useState } from 'react';
import { useApi, useLoad } from '../app/backend';
import { FLAGS } from '../app/flags';
import { Top } from '../components/ui';
import { indexLabel, isIndex } from '../domain/golf/handicap';

export function HomeScreen({ route }: { route: string[] }) {
  const { api, me, setMe } = useApi();
  const rounds = useLoad(() => api.rounds(), []);
  const [name, setName] = useState(me.name);
  const [idx, setIdx] = useState(me.index === null ? '' : indexLabel(me.index));
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  void route;
  const save = async () => {
    let index: number | null = null;
    const raw = idx.trim();
    if (raw) {
      const n = raw.startsWith('+') ? -Number(raw.slice(1)) : Number(raw);
      if (!isIndex(n)) { setMsg({ text: 'A handicap index is a number like 12.4, or +1.5 for a plus handicap.', bad: true }); return; }
      index = Math.round(n * 10) / 10;
    }
    try { setMe(await api.saveMe({ name: name.trim().slice(0, 40), index })); setMsg({ text: 'Saved. New rounds use this index; past rounds keep theirs.' }); }
    catch (e) { setMsg({ text: (e as Error).message, bad: true }); }
  };
  const done = (rounds.data ?? []).filter((r) => r.status === 'finished');
  return (
    <main>
      <Top />
      <h1>Home</h1>
      <div className="card">
        <label className="field"><span>Your name</span><input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} /></label>
        <label className="field"><span>Handicap index</span><input value={idx} inputMode="decimal" placeholder="No handicap" onChange={(e) => setIdx(e.target.value)} /></label>
        <button className="btn primary" onClick={save}>Save</button>
        {msg && <p className={msg.bad ? 'problem' : 'small muted'} role="status">{msg.text}</p>}
      </div>
      <h2>Your rounds</h2>
      <p className="small">{done.length} finished on this phone. <a href="#/play">See them on Play</a>.</p>
      <hr className="rule" />
      <p className="small muted">This preview keeps everything on this phone. Signing in, the club and sharing come with the invitation-only server.</p>
      {FLAGS.designLab && <a className="link" href="#/design-lab">Design lab</a>}
    </main>
  );
}
