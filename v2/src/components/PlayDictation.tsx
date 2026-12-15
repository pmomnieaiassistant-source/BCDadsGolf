import { useEffect, useRef, useState } from 'react';
import type { PointerEvent } from 'react';
import { useApi } from '../app/backend';
import { type Round } from '../domain/round/round';
import { whereAmI } from '../domain/round/whereAmI';
import { rememberedHole } from '../data/holeMemory';
import { useJournalEntry } from './JournalEntry';
import { Icon } from './ui';

const HOLD_MS = 550;
const MOVE_PX = 10;
type Point = { id: number; x: number; y: number; at: number };

export function isPlayHold(point: Point, end: Point): boolean {
  return point.id === end.id && end.at - point.at >= HOLD_MS &&
    Math.hypot(end.x - point.x, end.y - point.y) <= MOVE_PX;
}

export function PlayDictation({ route, selected }: { route: string[]; selected: boolean }) {
  const { api, me } = useApi();
  const routeKey = route.join('/');
  const currentId = route[0] === 'play' && route[1] === 'round' ? route[2] : undefined;
  const [selection, setSelection] = useState<{ key: string; round: Round | null } | null>(null);
  const point = useRef<Point | null>(null);
  const suppressClick = useRef(false);
  const journal=useJournalEntry();
  // Preload context before the gesture. Never await a round request before starting the microphone.
  useEffect(() => {
    let live = true, off: (() => void) | undefined, generation = 0;
    const refresh = async () => {
      const gen = ++generation;
      try {
        const items = (await api.rounds()).filter((item) => item.status === 'in_progress');
        const id = items.find((item) => item.id === currentId)?.id ?? (items.length === 1 ? items[0]?.id : undefined);
        const round = id ? await api.round(id) : null;
        if (!live || gen !== generation) return;
        const accept = (r: Round | null) => {
          if (live && gen === generation) setSelection({ key: routeKey, round: r?.status === 'in_progress' && r.participants.some((p) => p.kind === 'member' && p.memberId === me.id) ? r : null });
        };
        accept(round);
        off?.(); off = id ? api.watch(id, accept) : undefined;
      } catch { if (live && gen === generation) setSelection({ key: routeKey, round: null }); }
    };
    const visible = () => { if (document.visibilityState === 'visible') void refresh(); };
    void refresh();
    document.addEventListener('visibilitychange', visible);
    return () => { live = false; off?.(); document.removeEventListener('visibilitychange', visible); };
  }, [api, me.id, routeKey, currentId]);
  const round = selection?.key === routeKey ? selection.round : null;
  const hole = round && ((currentId === round.id && route[3] === 'hole' && round.holes.find((h) => h.number === Number(route[4]))) || whereAmI(round, me.id, rememberedHole(round.id)));
  const resume = round ? `#/play/round/${round.id}/hole` : '#/play';
  const eventPoint = (e: PointerEvent): Point => ({ id: e.pointerId, x: e.clientX, y: e.clientY, at: performance.now() });
  const open = () => { if(round&&hole&&!journal.active)journal.open(round,hole,true); };
  // The iPhone app's lock-screen card has a microphone: it opens the app on that hole and asks for a note. The round
  // may still be loading, so the request waits until the round and hole are known (and is dropped after 15 seconds).
  const noteAsked = useRef(0);
  const [, poke] = useState(0);
  useEffect(() => {
    const on = (e: Event) => { const d = (e as CustomEvent<unknown>).detail as { type?: string } | null; if (d?.type === 'openNote') { noteAsked.current = Date.now(); poke((n) => n + 1); } };
    window.addEventListener('press-native', on);
    return () => window.removeEventListener('press-native', on);
  }, []);
  useEffect(() => {
    if (!noteAsked.current || Date.now() - noteAsked.current > 15000 || !round || !hole || journal.active) return;
    noteAsked.current = 0;
    journal.open(round, hole, true);
  });
  return <>
    <a href={resume} aria-label="Play" aria-current={selected ? 'page' : undefined}
      aria-description={round ? 'Round active. Press and hold, then release to dictate a private note.' : undefined}
      style={round ? { color: 'var(--green)', fontWeight: 700, WebkitTouchCallout: 'none', userSelect: 'none', touchAction: 'manipulation' } : undefined}
      onPointerDown={(e) => { suppressClick.current = false; point.current = null; if (!round || !e.isPrimary || e.button !== 0) return; point.current = eventPoint(e); }}
      onPointerMove={(e) => { const p = point.current; if (p && p.id === e.pointerId && Math.hypot(e.clientX-p.x, e.clientY-p.y) > MOVE_PX) point.current = null; }}
      onPointerCancel={() => { point.current = null; }}
      onPointerLeave={() => { point.current = null; }}
      onContextMenu={(e) => { if (round) e.preventDefault(); }}
      onPointerUp={(e) => {
        const p = point.current; point.current = null;
        if (!round || !hole || !p || !isPlayHold(p, eventPoint(e))) return;
        suppressClick.current = true; e.preventDefault(); open();
      }}
      onClick={(e) => { if (suppressClick.current) { e.preventDefault(); suppressClick.current = false; } }}>
      <Icon name="play" /><span>Play{round && <span aria-hidden="true"> •</span>}</span>
    </a>
    {journal.sheet}
  </>;
}
