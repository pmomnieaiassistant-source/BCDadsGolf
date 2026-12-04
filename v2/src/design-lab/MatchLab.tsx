// Lab: the sealed chase and the cross-course card on synthetic courses. The "server" here is the pure engine in memory;
// the screen only ever receives viewFor(...) for the chosen viewer.
import { useState } from 'react';
import { Top, Seg } from '../components/ui';
import { CommandError, commitChaseHole, newSession, sealFirstCard, viewFor, type MatchSession } from '../domain/competition/sealed';
import { planMatch, scoreMatch } from '../domain/competition/crossCourse';
import { harbor, meadow } from '../domain/fixtures/courses';
import { selectScope } from '../domain/golf/layout';
import { Chase, CrossCourseCard } from '../screens/Match';

const front = { ...harbor, holes: selectScope(harbor.holes, 'front') };
const plan = planMatch({ layout: front, index: 12.4, allowancePct: 100 }, { layout: meadow, index: 8.0, allowancePct: 100 });
const names = { A: 'Alex Fairway', B: 'Sam Bunker' };
const SAM = [4, 3, 6, 4, 5, 3, 4, 5, 4]; // Sam's sealed card on Meadow, in Meadow order
const start = (): MatchSession => {
  const m = newSession({ id: 'lab-chase', members: { A: 'alex', B: 'sam' }, firstSide: 'B', plan });
  return sealFirstCard(m, 'sam', Object.fromEntries(meadow.holes.map((h, i) => [h.id, SAM[i]!])));
};

export function ChaseLab() {
  const [m, setM] = useState(start);
  const [who, setWho] = useState<'alex' | 'sam' | 'guest'>('alex');
  const view = viewFor(m, who === 'guest' ? null : who);
  let n = 0;
  return (
    <main>
      <Top back="#/design-lab" title="Challenge" ctx="Harbor Links front 9 v Meadow Nine" />
      <div className="label" style={{ marginBottom: 6 }}>View as</div>
      <Seg label="View as" value={who} onChange={setWho} options={[['alex', 'Alex (chasing)'], ['sam', 'Sam (posted)'], ['guest', 'Spectator']]} />
      <div style={{ height: 12 }} />
      <Chase view={view} names={names} me={who === 'alex' ? 'A' : who === 'sam' ? 'B' : 'spectator'} onCommit={async (holeId, gross) => {
        try { setM(commitChaseHole(m, 'alex', { requestId: `lab-${m.revision}-${n++}`, expectedRevision: m.revision, holeId, gross })); return null; }
        catch (e) { return e instanceof CommandError ? e.message : 'Something went wrong.'; }
      }} />
      <button className="link" onClick={() => setM(start())}>Start again</button>
    </main>
  );
}

export function CrossLab() {
  const ga = Object.fromEntries(front.holes.map((h, i) => [h.id, [5, 4, 3, 6, 5, 4, 4, 5, null][i] ?? null]));
  const gb = Object.fromEntries(meadow.holes.map((h, i) => [h.id, SAM[i]!]));
  const { rows, state } = scoreMatch(plan, ga, gb);
  return (
    <main>
      <Top back="#/design-lab" title="Cross-course" ctx="Pairs matched by par, then difficulty" />
      <p className="small muted">{names.A} plays off {plan.handicapA}, {names.B} off {plan.handicapB}, each on their own course. Holes are compared by net score to par.</p>
      <CrossCourseCard rows={rows} state={state} names={names} courses={{ A: 'Harbor', B: 'Meadow' }} />
      {plan.pairing.warnings.map((w) => <p key={w} className="small muted">{w}</p>)}
    </main>
  );
}
