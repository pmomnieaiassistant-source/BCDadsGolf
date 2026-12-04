// Add a round played outside the app (spec §7.4): hole by hole on a library card, or just the total. Where the
// score came from is always recorded. An adjusted score (from a handicap record) is labelled as such and kept out
// of averages. A possible duplicate is shown before saving; nothing is ever removed automatically.
import { useMemo, useState } from 'react';
import { newId, today, useApi, useLoad } from '../app/backend';
import { go } from '../app/router';
import { Seg, Top } from '../components/ui';
import { checkImport, duplicateOf, SOURCE_LABEL, type ImportDraft, type ImportSource } from '../domain/history/history';
import { indexLabel, isIndex } from '../domain/golf/handicap';

export function ImportRound() {
  const { api, me } = useApi();
  const lib = useLoad(async () => ({ courses: await api.courses(), imports: await api.imports() }), [api]);
  const [kind, setKind] = useState<'holes' | 'total'>('total');
  const [courseId, setCourseId] = useState('');
  const [teeId, setTeeId] = useState('');
  const [courseName, setCourseName] = useState('');
  const [teeName, setTeeName] = useState('');
  const [count, setCount] = useState<'9' | '18'>('18');
  const [date, setDate] = useState(today());
  const [total, setTotal] = useState('');
  const [totalKind, setTotalKind] = useState<'gross' | 'adjusted'>('gross');
  const [gross, setGross] = useState<Record<string, string>>({});
  const [idx, setIdx] = useState(me.index === null ? '' : indexLabel(me.index));
  const [source, setSource] = useState<ImportSource>('paper');
  const [note, setNote] = useState('');
  const [ref, setRef] = useState('');
  const [problems, setProblems] = useState<Array<{ field: string; message: string }>>([]);
  const [confirmDup, setConfirmDup] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [id] = useState(newId);

  const course = lib.data?.courses.find((c) => c.id === courseId);
  const tee = course?.tees.find((t) => t.tee.teeId === teeId) ?? course?.tees[0];
  const holes = kind === 'holes' ? tee?.holes ?? [] : [];
  const parseIdx = () => { const r = idx.trim(); if (!r) return null; const n = r.startsWith('+') ? -Number(r.slice(1)) : Number(r); return isIndex(n) ? Math.round(n * 10) / 10 : NaN; };

  const draft = useMemo((): ImportDraft => ({
    id, playDate: date, courseName: kind === 'holes' ? course?.name ?? '' : courseName || course?.name || '', teeName: (kind === 'holes' ? tee?.tee.name : teeName) || null,
    layoutId: kind === 'holes' ? tee?.layoutId ?? (course && tee ? `${course.id}:${tee.tee.teeId}` : null) : null,
    holesCount: kind === 'holes' ? ((tee?.holes.length ?? 18) === 9 ? 9 : 18) : (Number(count) as 9 | 18), kind,
    holes: kind === 'holes' ? tee?.holes ?? null : null,
    gross: kind === 'holes' ? Object.fromEntries(Object.entries(gross).filter(([, v]) => v.trim()).map(([k, v]) => [k, Number(v)])) : null,
    total: kind === 'total' ? (total.trim() ? Number(total) : null) : null, totalKind: kind === 'holes' ? 'gross' : totalKind,
    indexAtPlay: parseIdx(), source, sourceNote: note, sourceRef: ref.trim() || null,
  }), [id, date, kind, course, tee, courseName, teeName, count, gross, total, totalKind, idx, source, note, ref]); // eslint-disable-line react-hooks/exhaustive-deps

  const dup = lib.data ? duplicateOf(draft, lib.data.imports) : null;
  const of = (f: string) => problems.filter((p) => p.field === f || p.field.startsWith(`${f}.`)).map((p) => <p key={p.message} className="problem">{p.message}</p>);

  const save = async () => {
    setErr(null);
    const ps = checkImport(draft, today());
    if (Number.isNaN(draft.indexAtPlay)) ps.push({ field: 'indexAtPlay', message: 'A handicap index is a number like 12.4, or +1.5 for a plus handicap.' });
    setProblems(ps);
    if (ps.length) return;
    if (dup && !confirmDup) { setConfirmDup(true); return; }
    setBusy(true);
    try { await api.saveImport(draft); go('/home/history', true); }
    catch (e) { setErr((e as Error).message); setBusy(false); }
  };

  return (
    <main>
      <Top back="#/home/history" title="Add a past round" />
      <p className="small muted">For rounds played without the app. It goes in your history; it is not shared with the club.</p>
      <Seg label="How to enter it" value={kind} onChange={(v) => { setKind(v); setProblems([]); }} options={[['total', 'Total only'], ['holes', 'Hole by hole']]} />
      <div className="card">
        <label className="field"><span>Date played</span><input type="date" value={date} max={today()} onChange={(e) => setDate(e.target.value)} /></label>
        {of('playDate')}
        <label className="field"><span>{kind === 'holes' ? 'Course' : 'Course from the library (optional)'}</span>
          <select value={courseId} onChange={(e) => { setCourseId(e.target.value); setTeeId(''); setGross({}); }}>
            <option value="">{kind === 'holes' ? 'Choose a course' : 'Not in the library'}</option>
            {lib.data?.courses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        {course && course.tees.length > 1 && <Seg label="Tees" value={tee?.tee.teeId ?? ''} onChange={(v) => { setTeeId(v); setGross({}); }} options={course.tees.map((t) => [t.tee.teeId, t.tee.name])} />}
        {kind === 'holes' && <p className="small muted">Not listed? <a href="#/play/courses/new">Add the course</a> first, or enter just the total.</p>}
        {kind === 'total' && !course && <>
          <label className="field"><span>Course name</span><input value={courseName} maxLength={80} onChange={(e) => setCourseName(e.target.value)} /></label>
          <label className="field"><span>Tees (optional)</span><input value={teeName} maxLength={30} onChange={(e) => setTeeName(e.target.value)} /></label>
        </>}
        {of('courseName')}{of('holes')}
      </div>

      {kind === 'total' ? (
        <div className="card">
          <div className="label" style={{ marginBottom: 6 }}>Holes</div>
          <Seg label="Holes" value={count} onChange={setCount} options={[['18', '18 holes'], ['9', '9 holes']]} />
          <label className="field"><span>Total</span><input inputMode="numeric" value={total} onChange={(e) => setTotal(e.target.value)} /></label>
          {of('total')}
          <div className="label" style={{ marginBottom: 6 }}>This total is</div>
          <Seg label="This total is" value={totalKind} onChange={setTotalKind} options={[['gross', 'Strokes taken'], ['adjusted', 'Adjusted score']]} />
          <p className="small muted">An adjusted score (with the most allowed on a hole) is not the strokes taken, so it is kept out of your averages.</p>
        </div>
      ) : tee ? (
        <table className="sc edit" aria-label="Hole scores">
          <thead><tr><th scope="col">Hole</th><th scope="col">Par</th><th scope="col">Score</th></tr></thead>
          <tbody>{holes.map((h) => (
            <tr key={h.id} className={problems.some((p) => p.field === `gross.${h.id}`) ? 'has-problem' : ''}>
              <th scope="row">{h.number}</th><td>{h.par}</td>
              <td><input aria-label={`Hole ${h.number} score`} inputMode="numeric" maxLength={2} value={gross[h.id] ?? ''} onChange={(e) => setGross((g) => ({ ...g, [h.id]: e.target.value.replace(/\D/g, '') }))} /></td>
            </tr>
          ))}</tbody>
        </table>
      ) : null}
      {kind === 'holes' && of('gross')}
      {kind === 'holes' && tee && <p className="small muted num">{Object.values(gross).filter(Boolean).length} of {holes.length} holes · {Object.values(gross).reduce((a, v) => a + (Number(v) || 0), 0)} so far. Leave a hole blank if you do not know it.</p>}

      <div className="card">
        <label className="field"><span>Your handicap index then (optional)</span><input inputMode="decimal" value={idx} placeholder="No handicap" onChange={(e) => setIdx(e.target.value)} /></label>
        {of('indexAtPlay')}
        <label className="field"><span>Where the score comes from</span>
          <select value={source} onChange={(e) => setSource(e.target.value as ImportSource)}>{(Object.keys(SOURCE_LABEL) as ImportSource[]).map((s) => <option key={s} value={s}>{SOURCE_LABEL[s]}</option>)}</select>
        </label>
        <label className="field"><span>Details {source === 'memory' ? '(optional)' : ''}</span><input value={note} maxLength={80} placeholder={source === 'paper' ? 'Card in the bag' : source === 'handicap_service' ? 'Handicap record' : 'Which app'} onChange={(e) => setNote(e.target.value)} /></label>
        {of('sourceNote')}
        {(source === 'other_app' || source === 'handicap_service') && <label className="field"><span>Its id there (optional, spots repeats)</span><input value={ref} maxLength={80} onChange={(e) => setRef(e.target.value)} /></label>}
      </div>

      {dup && (
        <p className={dup.kind === 'same' ? 'problem' : 'small'} role="status">
          {dup.kind === 'same' ? 'A round from the same record is already saved.' : 'You already have a round on this day, at this course, with this score.'} <a href={`#/home/history/${dup.id}`}>See it</a>
        </p>
      )}
      {err && <p className="problem" role="alert">{err}</p>}
      <button className="btn primary block" disabled={busy || dup?.kind === 'same'} onClick={save}>{busy ? 'Saving…' : confirmDup ? 'Save it anyway' : 'Save round'}</button>
    </main>
  );
}
