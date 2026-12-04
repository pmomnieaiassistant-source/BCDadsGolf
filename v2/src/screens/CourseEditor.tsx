// Add a course (or more tees to one) by typing in the card (spec §6). Every hole needs its par and handicap
// ranking; nothing is filled in by guessing. A course added here shows "not yet checked" until an admin checks it.
import { useState } from 'react';
import { useApi, useLoad } from '../app/backend';
import { go } from '../app/router';
import { Seg, Top } from '../components/ui';
import { blankForm, formToCard, resize, rowProblems, type CourseForm } from '../domain/courses/editor';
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
      <div className="btns"><a className="btn primary" href="#/play/new">Start a round</a><a className="btn" href={`#/play/courses/${courseId}/tees`}>Add other tees</a></div>
    </main>
  );
}
