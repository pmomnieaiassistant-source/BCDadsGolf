// Yards to the middle of the green on the Hole screen, kept up to date while you walk (Paul, 2026-12-13: continuous GPS
// while the Hole screen is open). The phone's position is followed only while this screen is open and in front of you:
// it stops when you leave the Hole screen, switch apps or lock the phone, and starts again when you come back. The
// position is used on this screen only: never stored, never sent to the server, never given to the AI.
// Shown only on holes whose green a club admin has accepted (and only while the server switch course_intel is on).
import { useEffect, useState } from 'react';
import { useApi } from '../app/backend';
import { courseIdForLayout, fixAge, greenFor, rangeReading, RANGE_STALE_MS, type CourseGeometryView, type Fix } from '../domain/courses/rangefinder';
import type { Round } from '../domain/round/round';

type State = { kind: 'locating' } | { kind: 'fix'; fix: Fix } | { kind: 'error'; text: string; code: number };

const why = (code: number) => code === 1
  ? 'Location is off for The Press. Allow it in your phone’s settings to see yardages.'
  : code === 3 ? 'No GPS fix yet. Still trying…' : 'Your position is not available right now.';

export function Rangefinder({ r, holeNumber }: { r: Round; holeNumber: number }) {
  const { api } = useApi();
  const [view, setView] = useState<CourseGeometryView | null>(null);
  useEffect(() => {
    let live = true;
    (async () => {
      const id = courseIdForLayout(await api.courses(), r.layout.layoutId);
      const v = id ? await api.greens(id) : null;
      if (live) setView(v);
    })().catch(() => { /* yardages are optional; the hole screen carries on without them */ });
    return () => { live = false; };
  }, [api, r.layout.layoutId]);

  const g = greenFor(view, holeNumber);
  const hasGreen = !!g;
  const [state, setState] = useState<State>({ kind: 'locating' });
  const [attempt, setAttempt] = useState(0);
  // Follow the position only while a hole with a known green is on screen and the app is in front.
  useEffect(() => {
    if (!hasGreen) return;
    const geo = typeof navigator !== 'undefined' ? navigator.geolocation : undefined;
    if (!geo) { setState({ kind: 'error', text: 'This phone cannot share its position.', code: 2 }); return; }
    let watch: number | null = null;
    const stop = () => { if (watch !== null) geo.clearWatch(watch); watch = null; };
    const start = () => {
      if (watch !== null || document.visibilityState !== 'visible') return;
      try {
        watch = geo.watchPosition(
          (p) => setState({ kind: 'fix', fix: { lat: p.coords.latitude, lng: p.coords.longitude, accuracyM: p.coords.accuracy, at: Date.now() } }),
          (e) => { setState((s) => (s.kind === 'fix' && e.code !== 1 ? s : { kind: 'error', text: why(e.code), code: e.code })); if (e.code === 1) stop(); },
          { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 },
        );
      } catch { setState({ kind: 'error', text: why(2), code: 2 }); }
    };
    const seen = () => (document.visibilityState === 'visible' ? start() : stop());
    start();
    document.addEventListener('visibilitychange', seen);
    return () => { document.removeEventListener('visibilitychange', seen); stop(); };
  }, [hasGreen, attempt]);

  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!hasGreen) return;
    const t = setInterval(() => setNow(Date.now()), 5000);
    return () => clearInterval(t);
  }, [hasGreen]);

  if (!g) return null;
  const reading = state.kind === 'fix' ? rangeReading(state.fix, g) : null;
  const stale = state.kind === 'fix' && now - state.fix.at > RANGE_STALE_MS;
  return (
    <section className={`range${stale ? ' stale' : ''}`} aria-label="Yards to the green">
      {reading?.kind === 'yards' && <>
        <div className="range-yds num">
          <span><small>Front</small>{reading.yards.front ?? '–'}</span>
          <span className="mid" aria-label={`Middle of the green: ${reading.yards.center} yards`}><small>Middle</small>{reading.yards.center}</span>
          <span><small>Back</small>{reading.yards.back ?? '–'}</span>
        </div>
        <p className="small muted range-note">Middle of green, not the pin · GPS ±{reading.accuracyYd} yd{stale && state.kind === 'fix' ? ` · last update ${fixAge(state.fix.at, now)}` : ''}</p>
      </>}
      {state.kind === 'locating' && <p className="small muted" role="status">Finding you for yardages…</p>}
      {reading?.kind === 'rough' && <p className="small muted" role="status">{Number.isFinite(reading.accuracyYd) ? `Waiting for a better GPS fix (±${reading.accuracyYd} yd now)…` : 'Waiting for a GPS fix…'}</p>}
      {reading?.kind === 'far' && <p className="small muted range-away" role="status"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="M3 10l17-7-7 17-2-8z" strokeLinejoin="round"/></svg>Not near this hole</p>}
      {state.kind === 'error' && <div className="range-foot"><p className="small problem" role="alert">{state.text}</p>
        {state.code === 1 && <button type="button" className="btn quiet range-btn" onClick={() => { setState({ kind: 'locating' }); setAttempt((n) => n + 1); }}>Try again</button>}</div>}
    </section>
  );
}
