// Head-to-head views built ONLY from server projections: the sealed chase (mockup 5) and the cross-course card (mockup 6).
// The browser never receives a concealed score, so there is nothing here to hide with CSS.
import { useState } from 'react';
import { statusLabel } from '../domain/golf/match';
import { quickScores, toParText } from '../domain/golf/scores';
import type { MatchView } from '../domain/competition/sealed';
import type { PairResult } from '../domain/competition/crossCourse';
import type { MatchState } from '../domain/golf/match';

type Names = { A: string; B: string };
const leadText = (lead: number, n: Names) => (lead === 0 ? 'All square' : `${lead > 0 ? n.A : n.B} ${statusLabel(lead)}`);

export function MatchStrip({ view, names, current }: { view: MatchView; names: Names; current?: number }) {
  return (
    <div className="mstrip" role="list" aria-label="Match by hole">
      {view.cells.map((c, i) => {
        const cls = c.kind === 'released' ? (c.lead > 0 ? 'a' : c.lead < 0 ? 'b' : 'h') : '';
        const label = c.kind === 'released' ? (c.lead === 0 ? 'AS' : `${Math.abs(c.lead)}↑`) : '–';
        const aria = c.kind === 'released' ? `Hole ${view.viewer === 'B' ? c.bHole : c.aHole}: ${c.winner === 'halve' ? 'halved' : `${c.winner === 'A' ? names.A : names.B} won`}, ${leadText(c.lead, names)}` : `Hole ${c.aHole}: not played yet`;
        return <div key={i} role="listitem" className={`box ${cls}${i === current ? ' cur' : ''}`} aria-label={aria}><span className="n">{view.viewer === 'B' ? c.bHole : c.aHole}</span>{label}</div>;
      })}
    </div>
  );
}

/** The chaser's live hole: enter your own gross, then the pair is revealed by the server. */
export function Chase({ view, names, me, onCommit, offlinePending }: { view: MatchView; names: Names; me: 'A' | 'B' | 'spectator'; onCommit: (holeId: string, gross: number) => Promise<string | null>; offlinePending?: boolean }) {
  const [pick, setPick] = useState<number | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const idx = view.cells.findIndex((c) => c.kind === 'concealed');
  const cell = idx >= 0 ? view.cells[idx]! : null;
  const last = [...view.cells].reverse().find((c) => c.kind === 'released');
  const chaser = view.firstSide === 'A' ? 'B' : 'A';
  const isChaser = me === chaser && view.status !== 'match_decided' && !!view.nextHoleId;
  const myPar = cell ? (chaser === 'A' ? cell.parA : cell.parB) : 4;
  const myHole = cell ? (chaser === 'A' ? cell.aHole : cell.bHole) : 0;
  const submit = async () => {
    if (pick === null || !view.nextHoleId) return;
    setBusy(true); setErr(null);
    const e = await onCommit(view.nextHoleId, pick);
    setBusy(false);
    if (e) setErr(e); else setPick(null);
  };
  return (
    <>
      <div className="card green-panel match-result">
        <div className="label">{view.status === 'match_decided' ? 'Final' : 'Match'}</div>
        <h2>{view.result ? (view.result.winner === 'halve' ? 'Match halved' : `${names[view.result.winner]} wins ${view.result.label}`) : leadText(view.lead, names)}{!view.result && view.played ? <span className="small muted"> through {view.played}</span> : null}</h2>
      </div>
      <MatchStrip view={view} names={names} current={isChaser ? idx : undefined} />
      {last && last.kind === 'released' && (
        <div className="card" aria-live="polite">
          <div className="label">Hole {chaser === 'A' ? last.aHole : last.bHole} result</div>
          <div className="vs">
            <div><div className="small">{names.A}</div><div className="big">{last.aGross}</div><div className="small muted">par {last.parA}{last.strokesA ? ` · ${last.strokesA} stroke` : ''}</div></div>
            <div className="small muted">v</div>
            <div><div className="small">{names.B}</div><div className="big">{last.bGross}</div><div className="small muted">par {last.parB}{last.strokesB ? ` · ${last.strokesB} stroke` : ''}</div></div>
          </div>
          <p style={{ textAlign: 'center', margin: '6px 0 0' }}><b>{last.winner === 'halve' ? 'Halved' : `${names[last.winner]} wins the hole`}</b> · {leadText(last.lead, names)}</p>
        </div>
      )}
      {isChaser && cell && (
        <div className="card">
          <div className="holehead chase-heading"><div className="holeno">{String(myHole).padStart(2, '0')}</div><div className="holefacts num"><div><b>Par</b>{myPar}</div>{(chaser === 'A' ? cell.strokesA : cell.strokesB) > 0 && <div><b>Strokes</b>{chaser === 'A' ? cell.strokesA : cell.strokesB}</div>}</div></div>
          <div className="lead-line"><span>{names[view.firstSide]}</span><span className="lock" aria-label="Score posted, hidden until you submit yours">–</span></div>
          <div className="scores" role="group" aria-label="Your score" style={{ marginTop: 8 }}>
            {quickScores(myPar).map((g) => <button key={g} className={g === myPar ? 'par' : ''} aria-pressed={pick === g} onClick={() => setPick(g)}>{g}</button>)}
            <button className="more" onClick={() => { const v = Number(prompt('Score (1 to 99)')); if (Number.isInteger(v) && v >= 1 && v <= 99) setPick(v); }}>{pick !== null && !quickScores(myPar).includes(pick) ? pick : 'More'}</button>
          </div>
          {err && <p className="problem" role="alert">{err}</p>}
          {offlinePending && <p className="small muted">Saved on this phone. The result will show when you are connected.</p>}
          <button className="btn primary block" style={{ marginTop: 10 }} disabled={pick === null || busy || offlinePending} onClick={submit}>{busy ? 'Submitting…' : 'Submit final score to compare'}</button>
          <p className="small muted" style={{ marginTop: 6 }}>Once submitted, your score for this hole is final.</p>
        </div>
      )}
      {me === view.firstSide && !view.result && <p className="small muted">Your card is sealed. Each hole is shown once {names[chaser]} submits theirs.</p>}
      {me === 'spectator' && !view.result && <p className="small muted">{view.firstCardPosted ? `${names[view.firstSide]} has posted a card. Holes appear as ${names[chaser]} plays them.` : 'Waiting for the first card.'}</p>}
    </>
  );
}

/** Cross-course card: the A course in its natural order on top, the matched B holes below, then the running status. */
export function CrossCourseCard({ rows, state, names, courses }: { rows: PairResult[]; state: MatchState; names: Names; courses: Names }) {
  let lead = 0;
  const status = rows.map((r, i) => { const s = state.steps[i]; if (s) lead = s.lead; return s ? leadText(lead, names).replace(names.A, names.A.split(' ')[0]!).replace(names.B, names.B.split(' ')[0]!) : ''; });
  const line = (label: string, vals: Array<string | number | null>, cls = '') => <tr className={cls}><th scope="row">{label}</th>{vals.map((v, i) => <td key={i}>{v ?? '–'}</td>)}</tr>;
  return (
    <div className="cardwrap">
      <table className="sc">
        <caption className="label" style={{ textAlign: 'left', padding: '0 0 6px' }}>{courses.A} v {courses.B}</caption>
        <tbody>
          {line(courses.A, rows.map((r) => r.a.number))}
          {line('Par', rows.map((r) => r.a.par), 'sub')}
          {line(names.A, rows.map((r) => r.grossA))}
          {line('Net to par', rows.map((r) => (r.netToParA === null ? null : toParText(r.netToParA))), 'sub')}
          {line(courses.B, rows.map((r) => r.b.number))}
          {line('Par', rows.map((r) => r.b.par), 'sub')}
          {line(names.B, rows.map((r) => r.grossB))}
          {line('Net to par', rows.map((r) => (r.netToParB === null ? null : toParText(r.netToParB))), 'sub')}
          <tr><th scope="row">Match</th>{status.map((s, i) => <td key={i} className="small" style={{ whiteSpace: 'normal', minWidth: 52 }}>{s || '–'}</td>)}</tr>
        </tbody>
      </table>
    </div>
  );
}
