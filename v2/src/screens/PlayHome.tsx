import { useRef, useState } from 'react';
import { useApi, useLoad } from '../app/backend';
import { Empty, Sheet, Top } from '../components/ui';
import type { RoundListItem } from '../data/backend';
import { DeleteRound } from './Round';
import { planHref, type Schedule } from '../app/schedule';

/** Press and hold (or right-click) on something: calls onHold, and the tap that ends the hold does nothing else. */
export function useHold(onHold: () => void, ms = 550) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const held = useRef(false);
  const start = useRef<{ x: number; y: number } | null>(null);
  const clear = () => { if (timer.current) clearTimeout(timer.current); timer.current = null; };
  return {
    onPointerDown: (e: React.PointerEvent) => { held.current = false; start.current = { x: e.clientX, y: e.clientY }; clear(); timer.current = setTimeout(() => { held.current = true; onHold(); }, ms); },
    onPointerMove: (e: React.PointerEvent) => { const s = start.current; if (s && Math.hypot(e.clientX - s.x, e.clientY - s.y) > 10) clear(); },
    onPointerUp: clear, onPointerCancel: clear, onPointerLeave: clear,
    onContextMenu: (e: React.MouseEvent) => { e.preventDefault(); clear(); held.current = true; onHold(); },
    onClickCapture: (e: React.MouseEvent) => { if (held.current) { e.preventDefault(); e.stopPropagation(); held.current = false; } },
    style: { WebkitTouchCallout: 'none', userSelect: 'none' } as React.CSSProperties,
  };
}

/** "Today", "Tomorrow", or a short day: "Sat, Dec 12". */
function when(d: string) {
  const day = (n: number) => { const x = new Date(); x.setDate(x.getDate() + n); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
  if (d === day(0)) return 'today';
  if (d === day(1)) return 'tomorrow';
  return new Date(`${d}T12:00:00Z`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
}

export function PlayHome({ schedule }: { schedule?: Schedule } = {}) {
  const { api, me } = useApi();
  const plans = useLoad(async () => (schedule ? schedule.load() : []), [schedule]);
  const [tick, setTick] = useState(0);
  const { data, error } = useLoad(() => api.rounds(), [tick]);
  const [menu, setMenu] = useState<RoundListItem | null>(null);
  // A deleted round (stopped) leaves the lists: it never counts anywhere.
  const live = (data ?? []).filter((r) => r.status === 'in_progress');
  const past = (data ?? []).filter((r) => r.status === 'finished');
  // Play again starts setup from your most recent finished round: same course, tees, golfers and games.
  const last = [...past].sort((a, b) => b.playDate.localeCompare(a.playDate))[0];
  const others = (last?.players ?? []).filter((n) => n !== me.name);
  return (
    <main>
      <Top />
      <h1>Play</h1>
      {live.map((r) => <LiveRound key={r.id} r={r} onHold={() => setMenu(r)} />)}
      {!!plans.data?.length && <>
        <h2>Scheduled</h2>
        <ul className="list">{plans.data.map((p) => (
          <li key={p.key}><a className="row" href={planHref(p)}>
            <div className="grow"><div className="title">{p.title}</div><div className="small muted">{p.detail}{p.date ? ` · ${p.source.kind === 'challenge' ? 'by ' : ''}${when(p.date)}` : ''}</div></div>
            <span className="chip">{p.game ? 'Play' : 'Score'}</span>
          </a></li>))}</ul>
      </>}
      <div className="btns" style={{ margin: '12px 0' }}><a className="btn primary block" href="#/play/new">Start a round</a>
        {last && <a className="btn quiet block play-again" href={`#/play/new/again/${encodeURIComponent(last.id)}`}>Play again: {last.courseName}{others.length ? ` with ${others.slice(0, 3).join(', ')}${others.length > 3 ? ' and others' : ''}` : ''}</a>}
        <a className="btn quiet block" href="#/play/import">Add a past round</a></div>
      <div className="btns" style={{ marginBottom: 12 }}><a className="btn quiet" style={{ flex: 1 }} href="#/play/courses">Courses</a><a className="btn quiet" style={{ flex: 1 }} href="#/play/games">Games</a></div>
      {error && <p className="problem">{error}</p>}
      <h2>Recent rounds</h2>
      {data && !past.length && <Empty title="No finished rounds yet"><p className="small">Rounds you finish on this phone show up here.</p></Empty>}
      <ul className="list">
        {past.map((r) => (
          <li key={r.id}><a className="row" href={`#/play/round/${r.id}/card`}>
            <div className="grow"><div className="title">{r.courseName}</div><div className="small muted">{r.playDate} · {r.players.join(', ')}</div></div>
            <span className="num muted">{r.scored}/{r.holes}</span>
          </a></li>
        ))}
      </ul>
      {menu && <RoundMenu item={menu} onClose={() => setMenu(null)} onDeleted={() => { setMenu(null); setTick((n) => n + 1); }} />}
    </main>
  );
}

function LiveRound({ r, onHold }: { r: RoundListItem; onHold: () => void }) {
  const hold = useHold(onHold);
  return (
    <a className="card row" href={`#/play/round/${r.id}`} {...hold} style={{ borderColor: 'var(--green)', ...hold.style }} aria-description="Press and hold to delete">
      <div className="grow"><div className="label">Resume round</div><div className="title">{r.courseName}</div>
        <div className="small muted">{r.players.join(', ')} · {r.scored} of {r.holes} holes</div>
        <div className="small muted">Press and hold to delete.</div></div>
      <span aria-hidden="true">›</span>
    </a>
  );
}

/** What pressing and holding a round in progress offers: open it, or delete it (only for whoever keeps score). */
export function RoundMenu({ item, onClose, onDeleted }: { item: RoundListItem; onClose: () => void; onDeleted: () => void }) {
  const { api, me } = useApi();
  const round = useLoad(() => api.round(item.id), [item.id]);
  const [err, setErr] = useState<string | null>(null);
  const r = round.data;
  return (
    <Sheet title={item.courseName} onClose={onClose}>
      <p className="small muted">{item.players.join(', ')} · {item.scored} of {item.holes} holes</p>
      <a className="btn primary block" href={`#/play/round/${item.id}`}>Open round</a>
      {r && r.createdBy === me.id && <DeleteRound r={r} after="#/play" send={async (c) => {
        try { await api.command(item.id, c); onDeleted(); return false; } catch (e) { setErr((e as Error).message); return false; }
      }} />}
      {r && r.createdBy !== me.id && <p className="small muted">Only whoever keeps score can delete this round.</p>}
      {err && <p className="problem" role="alert">{err}</p>}
    </Sheet>
  );
}
