// Add a course (or more tees to one) by typing in the card (spec §6). Every hole needs its par and handicap
// ranking; nothing is filled in by guessing. A course added here shows "not yet checked" until an admin checks it.
import { useRef, useState } from 'react';
import { useApi, useLoad } from '../app/backend';
import { go } from '../app/router';
import { Seg, Top } from '../components/ui';
import { blankForm, blanksIn, formToCard, readToForm, resize, rowProblems, type CardRead, type CourseForm } from '../domain/courses/editor';
import { cardPhoto, useAi } from '../data/ai';
import type { Problem } from '../domain/golf/layout';

const PARS = ['', '3', '4', '5', '6'];

export function CourseEditor({ courseId, back = '#/play/new' }: { courseId?: string; back?: string }) {
  const { api } = useApi();
  const courses = useLoad(() => api.courses(), []);
  const existing = courseId ? courses.data?.find((c) => c.id === courseId) : undefined;
  const [f, setF] = useState<CourseForm>(() => blankForm(18));
  const [problems, setProblems] = useState<Problem[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const ai = useAi();
  const [aiTick, setAiTick] = useState(0);
  const aiOn = useLoad(async () => (ai ? (await ai.status())?.course ?? null : null), [ai, aiTick]);
  const photo = useRef<HTMLInputElement>(null);
  const [read, setRead] = useState<CardRead | null>(null);
  const [reading, setReading] = useState<string | null>(null);
  const readCard = async (file: File) => {
    if (!ai) return;
    setReading('Reading the scorecard…');
    try {
      const r = await ai.readCourse(await cardPhoto(file));
      if (!r.holes.length) throw new Error('No holes could be read. Try again with the whole card flat, in good light.');
      const teeNames = existing ? existing.tees.map((t) => t.tee.name.toLowerCase()) : [];
      const tee = r.tees.find((t) => !teeNames.includes(t.name.toLowerCase()))?.name ?? r.tees[0]?.name ?? '';
      setRead(r);
      setF((x) => readToForm(x, r, tee));
      setProblems([]);
      setReading(null);
    } catch (e) { setReading((e as Error).message); }
    finally { setAiTick((n) => n + 1); }
  };
  const up = (p: Partial<CourseForm>) => setF((x) => ({ ...x, ...p }));
  const row = (i: number, p: Partial<CourseForm['rows'][number]>) => setF((x) => ({ ...x, rows: x.rows.map((r, j) => (j === i ? { ...r, ...p } : r)) }));
  const byRow = rowProblems(problems);
  const top = problems.filter((p) => !p.field.startsWith('holes.'));
  const of = (field: string) => problems.filter((p) => p.field === field).map((p) => <p key={p.message} className="problem">{p.message}</p>);

  const save = async () => {
    setErr(null);
    const { card, problems: ps } = formToCard(existing ? { ...f, name: existing.name } : f);
    setProblems(ps);
    if (!card) { document.querySelector('.has-problem')?.scrollIntoView({ block: 'center' }); return; }
    setBusy(true);
    try {
      const c = await api.addCourse({ ...card, courseId: existing?.id, place: existing?.place ?? card.place });
      go(`/play/courses/${c.id}/saved`, true);
    } catch (e) { setErr((e as Error).message); setBusy(false); }
  };

  return (
    <main>
      <Top back={back} title={existing ? `Add tees` : 'Add a course'} ctx={existing?.name} />
      <p className="small muted">Copy it from the printed scorecard. Rounds already played keep the card they were played on.</p>
      {aiOn.data?.on && (
        <div className="card">
          <button className="btn quiet" disabled={reading === 'Reading the scorecard…' || aiOn.data.left <= 0} onClick={() => photo.current?.click()}>{read ? 'Read another photo' : 'Fill in from a photo of the card'}</button>
          <input ref={photo} type="file" accept="image/*" hidden aria-label="Photo of the printed scorecard" onChange={(e) => { const x = e.target.files?.[0]; e.target.value = ''; if (x) void readCard(x); }} />
          {reading
            ? <p className="small" role="status" aria-busy={reading === 'Reading the scorecard…'}>{reading}</p>
            : read
              ? <p className="small">Filled in from the photo{blanksIn(f) ? `; ${blanksIn(f)} ${blanksIn(f) === 1 ? 'box' : 'boxes'} could not be read` : ''}. Check every hole against the card before saving.</p>
              : <p className="small muted">Take a photo of the printed card, flat and in good light: the pars, handicap rankings, yards, rating and slope are filled in for you to check. {aiOn.data.left} left today.</p>}
          {read && read.tees.length > 1 && <label className="field"><span>The card has {read.tees.length} sets of tees. Fill in</span><select value={read.tees.some((t) => t.name === f.teeName) ? f.teeName : ''} onChange={(e) => setF((x) => readToForm(x, read, e.target.value))}>{read.tees.map((t) => <option key={t.name} value={t.name}>{t.name}</option>)}</select></label>}
        </div>
      )}
      {!existing && (
        <div className="card">
          <label className={`field${of('name').length ? ' has-problem' : ''}`}><span>Course name</span><input value={f.name} maxLength={80} onChange={(e) => up({ name: e.target.value })} autoComplete="off" /></label>
          {of('name')}
          <label className="field"><span>Town or area (optional)</span><input value={f.place} maxLength={80} onChange={(e) => up({ place: e.target.value })} /></label>
        </div>
      )}
      <div className="card">
        <label className={`field${of('teeName').length ? ' has-problem' : ''}`}><span>Tees</span><input value={f.teeName} maxLength={30} placeholder="Blue, White…" onChange={(e) => up({ teeName: e.target.value })} /></label>
        {of('teeName')}
        {existing?.tees.some((t) => t.tee.name.trim().toLowerCase() === f.teeName.trim().toLowerCase()) && <p className="small">These tees are already on the card. Saving makes a corrected card; past rounds are not changed.</p>}
        <div className="label" style={{ margin: '6px 0' }}>Holes</div>
        <Seg label="Holes" value={String(f.count) as '9' | '18'} onChange={(v) => setF((x) => resize(x, Number(v) as 9 | 18))} options={[['18', '18 holes'], ['9', '9 holes']]} />
        <div className="btns" style={{ marginTop: 6 }}>
          <label className={`field${of('tee.rating').length ? ' has-problem' : ''}`} style={{ flex: 1 }}><span>Course rating</span><input inputMode="decimal" value={f.rating} placeholder={f.count === 9 ? '35.2' : '71.3'} onChange={(e) => up({ rating: e.target.value })} /></label>
          <label className={`field${of('tee.slope').length ? ' has-problem' : ''}`} style={{ flex: 1 }}><span>Slope</span><input inputMode="numeric" value={f.slope} placeholder="128" onChange={(e) => up({ slope: e.target.value })} /></label>
        </div>
        {of('tee.rating')}{of('tee.slope')}
        <p className="small muted">Leave both blank if the card has none: the course can still be played, without handicap strokes.</p>
      </div>

      <table className="sc edit" aria-label="Holes">
        <thead><tr><th scope="col">Hole</th><th scope="col">Par</th><th scope="col">Hcp</th><th scope="col">Yards</th></tr></thead>
        <tbody>
          {f.rows.map((r, i) => (
            <tr key={i} className={byRow.has(i) ? 'has-problem' : ''}>
              <th scope="row">{i + 1}</th>
              <td><select aria-label={`Hole ${i + 1} par`} value={r.par} onChange={(e) => row(i, { par: e.target.value })}>{PARS.map((p) => <option key={p} value={p}>{p || '–'}</option>)}</select></td>
              <td><select aria-label={`Hole ${i + 1} handicap ranking`} value={r.si} onChange={(e) => row(i, { si: e.target.value })}><option value="">–</option>{Array.from({ length: 18 }, (_, k) => <option key={k} value={String(k + 1)}>{k + 1}</option>)}</select></td>
              <td><input aria-label={`Hole ${i + 1} yards`} inputMode="numeric" value={r.yards} maxLength={3} onChange={(e) => row(i, { yards: e.target.value })} /></td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="small muted num">Par {f.rows.reduce((a, r) => a + (Number(r.par) || 0), 0)}{f.rows.some((r) => !r.par) ? ' so far' : ''}. “Hcp” is the handicap ranking printed on the card (1 is the hardest hole).</p>
      {[...byRow.entries()].map(([i, ms]) => ms.map((m) => <p key={`${i}${m}`} className="problem">{m}</p>))}
      {top.filter((p) => !['name', 'teeName', 'tee.rating', 'tee.slope'].includes(p.field)).map((p) => <p key={p.message} className="problem">{p.message}</p>)}
      {err && <p className="problem" role="alert">{err}</p>}
      <button className="btn primary block" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save course'}</button>
    </main>
  );
}

export function CourseSaved({ courseId }: { courseId: string }) {
  const { api } = useApi();
  const courses = useLoad(() => api.courses(), []);
  const c = courses.data?.find((x) => x.id === courseId);
  return (
    <main>
      <Top back={`#/play/courses/${courseId}`} title="Course saved" />
      {c && <div className="card"><div className="title">{c.name}</div><p className="small muted">{c.tees.map((t) => `${t.tee.name}${t.unrated ? ' (no rating)' : ` ${t.tee.rating}/${t.tee.slope}`}`).join(' · ')}</p><p className="small">Marked “not yet checked” until an admin compares it with the club’s card.</p></div>}
      <div className="btns"><a className="btn primary" href={`#/play/new/course/${encodeURIComponent(courseId)}`}>Start a round</a><a className="btn" href={`#/play/courses/${courseId}/tees`}>Add other tees</a></div>
    </main>
  );
}
