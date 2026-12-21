// The club's courses: browse and search them, open one to see each tee's card, add a course or add tees to one.
// Course names and places are typed by members: React escapes them; nothing here follows what they say.
import { useApi, useLoad } from '../app/backend';
import { Empty, Top } from '../components/ui';
import type { CourseTee } from '../data/backend';
import { CourseSelector, useCourseHistory } from '../components/CourseSelector';
import { go } from '../app/router';
export { findCourses } from '../domain/courses/selector';

export function CoursesList() {
  const { api, me } = useApi();
  const courses = useLoad(() => api.courses(), [api, me.id]);
  const history = useCourseHistory();
  return (
    <main>
      <Top back="#/play" title="Courses" />
      <div className="art fairway" aria-hidden="true" />
      <CourseSelector key={me.id} courses={courses.data ?? []} history={history.data ?? []}
        loading={courses.loading} error={courses.error} onSelect={(c) => go('/play/courses/'+encodeURIComponent(c.id))} />
      <a className="btn primary block" href="#/play/courses/new">Add a course</a>
    </main>
  );
}

function TeeCard({ t }: { t: CourseTee }) {
  const nines = t.holes.length > 9 ? [t.holes.slice(0, 9), t.holes.slice(9)] : [t.holes];
  const total = (hs: typeof t.holes, f: (h: (typeof hs)[number]) => number | null | undefined) => { const v = hs.map(f); return v.every((x) => typeof x === 'number') ? (v as number[]).reduce((a, b) => a + b, 0) : '–'; };
  return (
    <section className="card">
      <div className="title">{t.tee.name} tees</div>
      <p className="small muted">{t.unrated ? 'No rating or slope yet, so handicaps cannot be used on these tees.' : `Rating ${t.tee.rating} · slope ${t.tee.slope} · par ${t.tee.par}`}</p>
      {nines.map((hs, i) => (
        <div className="cardwrap" key={i}>
          <table className="sc">
            <thead><tr><th scope="col">Hole</th>{hs.map((h) => <th key={h.id} scope="col">{h.number}</th>)}<th scope="col" className="tot">{nines.length > 1 ? (i ? 'In' : 'Out') : 'Tot'}</th></tr></thead>
            <tbody>
              <tr><td>Par</td>{hs.map((h) => <td key={h.id}>{h.altPar ? `${h.par}/${h.altPar}` : h.par}</td>)}<td className="tot">{total(hs, (h) => h.par)}</td></tr>
              <tr className="sub"><td>SI</td>{hs.map((h) => <td key={h.id}>{h.si}</td>)}<td className="tot" /></tr>
              <tr className="sub"><td>Yds</td>{hs.map((h) => <td key={h.id}>{h.yards ?? '–'}</td>)}<td className="tot">{total(hs, (h) => h.yards)}</td></tr>
            </tbody>
          </table>
        </div>
      ))}
    </section>
  );
}

export function CourseDetail({ courseId }: { courseId: string }) {
  const { api } = useApi();
  const courses = useLoad(() => api.courses(), []);
  const c = courses.data?.find((x) => x.id === courseId);
  return (
    <main>
      <Top back="#/play/courses" title={c?.name ?? 'Course'} />
      {courses.error && <p className="problem">{courses.error}</p>}
      {courses.data && !c && <Empty title="This course is not in the club’s list" />}
      {c && (
        <>
          <p className="small muted">{c.place}{c.place ? ' · ' : ''}{c.verified ? 'Checked against the club’s card' : 'Not yet checked against the club’s card'}</p>
          <div className="btns" style={{ margin: '10px 0' }}><a className="btn primary" href={`#/play/new/course/${encodeURIComponent(c.id)}`}>Start a round</a><a className="btn" href={`#/play/courses/${c.id}/tees`}>Add or correct tees</a></div>
          {c.tees.map((t) => <TeeCard key={t.layoutId ?? t.tee.teeId} t={t} />)}
        </>
      )}
    </main>
  );
}
