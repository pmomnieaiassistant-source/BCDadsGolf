// Keeps the iPhone app's lock-screen card (Live Activity) in step with the round you are playing.
// Only does anything inside the iPhone app; in a browser it renders nothing and sends nothing.
import { useEffect } from 'react';
import { useApi } from '../app/backend';
import { liveStatus, type LiveRoundStatus } from '../domain/round/liveStatus';
import type { Round } from '../domain/round/round';
import { rememberedHole } from '../data/holeMemory';

type Message = { type: 'liveRound'; action: 'sync'; status: LiveRoundStatus } | { type: 'liveRound'; action: 'end' };

function handler() {
  if (typeof window === 'undefined' || !window.pressNative?.liveActivity) return undefined;
  return window.webkit?.messageHandlers?.pressNative;
}
export function hasNativeLiveActivity(): boolean { return !!handler(); }

export function LiveRound({ routeRoundId }: { routeRoundId?: string }) {
  const { api, me } = useApi();
  useEffect(() => {
    if (!hasNativeLiveActivity()) return;
    let live = true, generation = 0, off: (() => void) | undefined, current: string | null = null, last = '';
    const send = (m: Message) => {
      const key = JSON.stringify(m); if (key === last) return; last = key;
      try { handler()?.postMessage(m); } catch { /* the app went away; nothing to do */ }
    };
    const end = () => { off?.(); off = undefined; current = null; send({ type: 'liveRound', action: 'end' }); };
    const show = (r: Round) => {
      if (!live) return;
      const s = liveStatus(r, me.id, rememberedHole(r.id));
      if (s) { current = s.roundId; send({ type: 'liveRound', action: 'sync', status: s }); }
      else if (r.id === current || current === null) end(); // finished, abandoned, or not yours
    };
    const refresh = async () => {
      const gen = ++generation;
      try {
        const items = (await api.rounds()).filter((i) => i.status === 'in_progress');
        if (!live || gen !== generation) return;
        const pick = items.find((i) => i.id === routeRoundId) ?? [...items].sort((a, b) => b.playDate.localeCompare(a.playDate))[0];
        if (!pick) { end(); return; }
        const r = await api.round(pick.id);
        if (!live || gen !== generation || !r) return;
        off?.(); off = api.watch(r.id, show);
        show(r);
      } catch { /* no signal: leave the card as it is */ }
    };
    const visible = () => { if (document.visibilityState === 'visible') void refresh(); };
    void refresh();
    document.addEventListener('visibilitychange', visible);
    return () => { live = false; off?.(); document.removeEventListener('visibilitychange', visible); };
  }, [api, me.id, routeRoundId]);
  return null;
}
