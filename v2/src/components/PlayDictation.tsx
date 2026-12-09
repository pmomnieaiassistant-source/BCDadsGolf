import { useCallback, useEffect, useRef, useState } from 'react';
import type { PointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { newId, nowIso, useApi } from '../app/backend';
import { cleanNote, NOTE_MAX } from '../domain/journal/journal';
import { nextHole, type Round } from '../domain/round/round';
import { canListen, joinSaid, useSpeech } from './Speech';
import { Icon, Sheet } from './ui';

const HOLD_MS = 550;
const MOVE_PX = 10;
type Point = { id: number; x: number; y: number; at: number };
type Target = { round: Round; holeId: string; number: number };

export function isPlayHold(point: Point, end: Point): boolean {
  return point.id === end.id && end.at - point.at >= HOLD_MS &&
    Math.hypot(end.x - point.x, end.y - point.y) <= MOVE_PX;
}

export function PlayDictation({ route, selected }: { route: string[]; selected: boolean }) {
  const { api, me } = useApi();
  const routeKey = route.join('/');
  const currentId = route[0] === 'play' && route[1] === 'round' ? route[2] : undefined;
  const [selection, setSelection] = useState<{ key: string; round: Round | null } | null>(null);
  const [target, setTarget] = useState<Target | null>(null);
  const [text, setText] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const point = useRef<Point | null>(null);
  const suppressClick = useRef(false);
  const savingRef = useRef(false);
  const noteId = useRef('');
  const speech = useSpeech((phrase) => setText((old) => joinSaid(old, phrase).slice(0, NOTE_MAX)), false);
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
  const hole = round && ((currentId === round.id && route[3] === 'hole' && round.holes.find((h) => h.number === Number(route[4]))) || nextHole(round));
  const resume = round ? `#/play/round/${round.id}/hole` : '#/play';
  const close = useCallback(() => {
    if (savingRef.current) return;
    speech.cancel();
    setTarget(null);
  }, [speech.cancel]);
  const eventPoint = (e: PointerEvent): Point => ({ id: e.pointerId, x: e.clientX, y: e.clientY, at: performance.now() });
  const open = () => {
    if (!round || !hole || target) return;
    setText(''); setError(''); noteId.current = newId();
    setTarget({ round, holeId: hole.id, number: hole.number });
    // This must be synchronous in pointerup, not an effect, timer or awaited permission check.
    speech.start();
  };
  const save = async () => {
    if (!target || !cleanNote(text) || speech.active || savingRef.current) return;
    savingRef.current = true; setSaving(true); setError('');
    try {
      const at = nowIso();
      await api.saveNote({ id: noteId.current, roundId: target.round.id, holeId: target.holeId, text: cleanNote(text), createdAt: at, updatedAt: at });
      setTarget(null);
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not save the note. Try again.'); }
    finally { savingRef.current = false; setSaving(false); }
  };
  useEffect(() => {
    const hide = () => { if (document.visibilityState === 'hidden' && speech.active) speech.stop(); };
    document.addEventListener('visibilitychange', hide);
    return () => document.removeEventListener('visibilitychange', hide);
  }, [speech.active, speech.stop]);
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
    {target && createPortal(<Sheet title={`Dictate · Hole ${target.number}`} onClose={close}>
      <p className="small muted">{target.round.layout.courseName} · Private note. No scores will change.</p>
      <button type="button" className="btn primary block"
        disabled={saving || (speech.active && !speech.listening) || !canListen()}
        onClick={() => speech.active ? speech.stop() : speech.start()}>
        {speech.starting ? 'Opening microphone…' : speech.listening ? '● Listening… tap to stop' : speech.active ? 'Finishing dictation…' : '🎙 Speak / try again'}
      </button>
      {speech.heard && <p className="small muted" aria-live="polite">{speech.heard}…</p>}
      {speech.error && <p className="problem" role="alert">{speech.error}</p>}
      {speech.starting && <button type="button" className="btn quiet" onClick={speech.cancel}>Cancel microphone request</button>}
      <label className="field"><span>Transcript</span><textarea rows={4} value={text} maxLength={NOTE_MAX}
        onChange={(e) => setText(e.target.value)} placeholder="Your words will appear here. You can also use your keyboard microphone." /></label>
      {error && <p className="problem" role="alert">{error}</p>}
      <button type="button" className="btn primary block" disabled={!cleanNote(text) || saving || speech.active} onClick={() => void save()}>{saving ? 'Saving…' : 'Save note'}</button>
    </Sheet>, document.body)}
  </>;
}
