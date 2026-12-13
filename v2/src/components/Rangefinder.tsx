// Yards to the green on the Hole screen. The phone's position is read once, when the golfer taps, and used only on this
// screen: it is not stored, not sent to the server and not given to the AI. No tracking between taps.
// Shown only on holes whose green points a club admin has accepted (and only while the server switch course_intel is on).
import { useEffect, useRef, useState } from 'react';
import { useApi } from '../app/backend';
import { courseIdForLayout, fixAge, greenFor, rangeReading, RANGE_STALE_MS, type CourseGeometryView, type Fix } from '../domain/courses/rangefinder';
import type { Round } from '../domain/round/round';

type State = { kind: 'idle' } | { kind: 'locating' } | { kind: 'fix'; fix: Fix } | { kind: 'error'; text: string };

const why = (code: number) => code === 1
  ? 'Location is off for The Press. Allow it in your phone’s settings to see yardages.'
  : code === 3 ? 'No GPS fix yet. Try again in a moment, away from trees.' : 'Your position is not available right now.';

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

  const [state, setState] = useState<State>({ kind: 'idle' });
  const ask = useRef(0);
  useEffect(() => { ask.current++; setState({ kind: 'idle' }); }, [holeNumber]);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (state.kind !== 'fix') return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 5000);
    return () => clearInterval(t);
  }, [state]);

  const g = greenFor(view, holeNumber);
  if (!g) return null;

  const locate = () => {
    const geo = typeof navigator !== 'undefined' ? navigator.geolocation : undefined;
    if (!geo) { setState({ kind: 'error', text: 'This phone cannot share its position.' }); return; }
    const mine = ++ask.current;
    setState({ kind: 'locating' });
    try {
      geo.getCurrentPosition(
        (p) => { if (ask.current === mine) setState({ kind: 'fix', fix: { lat: p.coords.latitude, lng: p.coords.longitude, accuracyM: p.coords.accuracy, at: Date.now() } }); },
        (e) => { if (ask.current === mine) setState({ kind: 'error', text: why(e.code) }); },
        { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 },
      );
    } catch { setState({ kind: 'error', text: why(2) }); }
  };

  const reading = state.kind === 'fix' ? rangeReading(state.fix, g) : null;
  const stale = state.kind === 'fix' && now - state.fix.at > RANGE_STALE_MS;
  return (
    <section className={`range${stale ? ' stale' : ''}`} aria-label="Yards to the green">
      {reading?.kind === 'yards' && <>
        <div className="range-yds num" role="status">
          <span><small>Front</small>{reading.yards.front ?? '–'}</span>
          <span className="mid" aria-label={`Center of the green: ${reading.yards.center} yards`}><small>Center</small>{reading.yards.center}</span>
          <span><small>Back</small>{reading.yards.back ?? '–'}</span>
        </div>
      </>}
      {reading?.kind === 'rough' && <p className="small" role="status">{Number.isFinite(reading.accuracyYd) ? `GPS is too rough here (±${reading.accuracyYd} yd) to give a yardage.` : 'GPS did not say how accurate it is, so no yardage.'} Try again in a moment.</p>}
      {reading?.kind === 'far' && <p className="small" role="status">You are {reading.yards.toLocaleString()} yards from this green. Is this the hole you are on?</p>}
      {state.kind === 'error' && <p className="small problem" role="alert">{state.text}</p>}
      <div className="range-foot">
        {reading?.kind === 'yards' && state.kind === 'fix' && <p className="small muted">Middle of green, not the pin · GPS ±{reading.accuracyYd} yd · {fixAge(state.fix.at, now)}</p>}
        <button type="button" className="btn quiet range-btn" disabled={state.kind === 'locating'} onClick={locate}>
          {state.kind === 'locating' ? 'Finding you…' : state.kind === 'fix' ? 'Update yards' : 'Yards to green'}
        </button>
      </div>
    </section>
  );
}
