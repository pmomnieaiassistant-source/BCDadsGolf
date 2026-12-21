// Feed (spec §14): rounds the club can follow, live first, score-only is enough. Opening one shows the scorecard
// read-only (a follower is never taken into a scoring screen). Behind the `feed` flag.
import { useEffect, useState } from 'react';
import { useApi, useLoad } from '../app/backend';
import { Empty, Top } from '../components/ui';
import { lineText, type FeedItem } from '../domain/feed/feed';
import type { Round } from '../domain/round/round';
import { ScoreCard } from './Round';

export function FeedScreen({ route, base = '#/feed' }: { route: string[]; base?: string }) {
  if (route[0] === 'live' && route[1]) return <FollowLive id={route[1]} base={base} />;
  return <FeedHome base={base} />;
}

function FeedHome({ base }: { base: string }) {
  const { api } = useApi();
  const [tick, setTick] = useState(0);
  const feed = useLoad(() => api.feed(), [api, tick]);
  useEffect(() => { const t = setInterval(() => { if (document.visibilityState !== 'hidden') setTick((n) => n + 1); }, 30_000); return () => clearInterval(t); }, []);
  const rounds = feed.data ?? [];
  const finished = rounds.filter((x) => x.status !== 'in_progress');
  return (
    <main className="feed-page">
      <Top />
      <h1>Around the club.</h1>
      <div className="art gallery" aria-hidden="true" />
      {feed.error && <p className="problem">{feed.error}</p>}
      {feed.data && !feed.data.length && <Empty title="Nothing to follow yet"><p className="small">Rounds shared with the club show up here while they are played and after.</p></Empty>}
      {rounds.filter((x) => x.status === 'in_progress').map((x) => <FeedCard key={x.roundId} x={x} base={base} />)}
      {finished.length > 0 && <h2>From the scorecard</h2>}
      {finished.map((x) => <FeedCard key={x.roundId} x={x} base={base} />)}
    </main>
  );
}

function FeedCard({ x, base }: { x: FeedItem; base: string }) {
  const live = x.status === 'in_progress';
  return (
    <a className={live ? 'feed-card card green-panel' : 'feed-card'} href={`${base}/live/${x.roundId}`}>
      <div className="label">{live ? 'Playing now' : x.playDate}</div>
      <div className="title">{x.courseName}{x.teeName ? <span className="muted small"> · {x.teeName}</span> : null}</div>
      <ul className="lines">
        {x.lines.map((l, i) => <li key={i} className="row small" style={{ minHeight: 0, padding: '3px 0' }}><span className="grow" style={l.ghost ? { fontStyle: 'italic' } : undefined}>{l.name}</span><span className="num">{lineText(l, x.holes, !live)}</span></li>)}
      </ul>
      <span className="feed-action">{live ? 'Follow live ›' : 'See the card ›'}</span>
    </a>
  );
}

function FollowLive({ id, base }: { id: string; base: string }) {
  const { api } = useApi();
  const [r, setR] = useState<Round | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    api.round(id).then((x) => live && setR(x), () => live && setR(null));
    const off = api.watch(id, (x) => live && setR(x));
    return () => { live = false; off(); };
  }, [api, id]);
  if (r === undefined) return <main aria-busy="true"><Top back={base} /></main>;
  if (r === null) return <main><Top back={base} /><Empty title="This round is not shared"><a className="btn" href={base}>Back to the feed</a></Empty></main>;
  return (
    <main>
      <Top back={base} title={r.layout.courseName} ctx={r.status === 'in_progress' ? 'Playing now' : r.playDate} />
      <ScoreCard r={r} readOnly />
      {r.status === 'in_progress' && <p className="small muted">Updates by itself while you watch.</p>}
    </main>
  );
}
