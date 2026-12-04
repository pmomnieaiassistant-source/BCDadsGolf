// Lab: the challenge screens against an in-memory stand-in, with a switch to act as either golfer, and a season
// with standings, fixtures and a playoff bracket. Synthetic people and scores only; nothing is saved.
import { useMemo, useState } from 'react';
import { FakeCompete } from '../data/compete';
import { FakeSeasons } from '../data/seasons';
import { FakeTournaments } from '../data/tournaments';
import { COURSES } from '../domain/fixtures/library';
import * as C from '../domain/competition/challenge';
import { bracket, recordGame, roundRobin, standings, type FinalResult } from '../domain/competition/schedule';
import { layoutOf } from '../screens/Setup';
import { CompeteRoutes } from '../screens/Compete';
import { Bracket, Fixtures, Standings } from '../screens/Season';
import { Seg, Top } from '../components/ui';
import type { RoundListItem } from '../data/backend';

const PEOPLE = [{ id: 'lab-me', name: 'Alex Fairway' }, { id: 'kev', name: 'Kev Links' }, { id: 'sam', name: 'Sam Bunker' }, { id: 'pat', name: 'Pat Green' }, { id: 'lou', name: 'Lou Birdie' }, { id: 'max', name: 'Max Pin' }];
const nameOf = (id: string) => PEOPLE.find((p) => p.id === id)?.name ?? 'Someone';
const harborBlue = layoutOf(COURSES[0]!, COURSES[0]!.tees[0]!.tee.teeId);
const card = (fn: (par: number, i: number) => number) => Object.fromEntries(harborBlue.holes.map((h, i) => [h.id, fn(h.par, i)]));

let shared: FakeCompete | null = null;
const labSeasons = new FakeSeasons('lab-me');
const labTournaments = new FakeTournaments('lab-me');
function lab() {
  if (shared) return shared;
  const f = new FakeCompete('kev', harborBlue, { kev: card((p, i) => p + (i % 4 === 0 ? 1 : 0)), 'lab-me': card((p) => p + 1) }, { kev: 9.8, 'lab-me': 12.4 });
  void f.offer('lab-me', { holes: 'front', course: { kind: 'same', layoutId: harborBlue.layoutId }, teePolicy: 'same', allowancePct: 100, timing: 'async', firstPoster: 'proposer', tie: 'halved', spectators: 'scores', reuseRound: false, deadline: new Date(Date.now() + 10 * 864e5).toISOString() } satisfies Omit<C.Terms, 'version' | 'author'>);
  shared = f;
  return f;
}

export function CompeteLab({ route }: { route: string[] }) {
  const [who, setWho] = useState<'lab-me' | 'kev'>('lab-me');
  const port = useMemo(() => lab().as(who), [who]);
  const tours = useMemo(() => labTournaments.as(who), [who]);
  // Each golfer has one round ready to name; once named it counts as played and finished.
  const rounds = async (): Promise<RoundListItem[]> => {
    const named = new Set((await port.list()).map((c) => c.myRound).filter(Boolean));
    const id = `${who}-round`;
    return [{ id, courseName: 'Harbor Links', teeName: 'Blue', playDate: new Date().toISOString().slice(0, 10), status: named.has(id) ? 'finished' : 'in_progress', players: [nameOf(who)], holes: 9, scored: 0 }];
  };
  return (
    <>
      <div className="card" style={{ margin: '8px 16px 0', padding: '8px 12px' }}>
        <div className="label" style={{ marginBottom: 6 }}>Design lab · acting as</div>
        <Seg label="Acting as" value={who} onChange={setWho} options={[['lab-me', 'Alex'], ['kev', 'Kev']]} />
      </div>
      <CompeteRoutes key={who} port={port} seasons={labSeasons} tournaments={tours} route={route} base="#/design-lab/compete" me={who} name={nameOf} members={PEOPLE} courses={COURSES} rounds={rounds} />
    </>
  );
}

// ------------------------------------------------------------------ season

const players = PEOPLE.map((p) => p.id);
const fixtures = roundRobin(players, 5);
const RESULTS: FinalResult[] = fixtures.filter((f) => f.week <= 3 && f.b !== '__bye__').map((f, i) => ({ week: f.week, a: f.a, b: f.b, outcome: (['A', 'B', 'halve', 'A', 'A', 'B', 'halve', 'B', 'A'] as const)[i % 9]!, holeDiff: [2, -3, 0, 1, 4, -1, 0, -2, 3][i % 9]! }));
const RULE = { win: 2, tie: 1, loss: 0 };

export function SeasonLab() {
  const [week, setWeek] = useState(4);
  const rows = standings(players, RESULTS, RULE);
  const top4 = rows.slice(0, 4).map((r) => r.player);
  const seen = new Set<string>();
  let b = bracket(top4);
  b = recordGame(b, 'R1M1', 'A', 1, 'g1', seen);
  b = recordGame(b, 'R1M2', 'halve', 1, 'g2', seen);
  b = recordGame(b, 'R1M2', 'B', 1, 'g3', seen);
  return (
    <main>
      <Top back="#/design-lab" title="Club season" ctx="Synthetic players · weeks 1 to 3 played" />
      <h2>Standings</h2>
      <Standings rows={rows} name={nameOf} rule={RULE} />
      <h2>Fixtures</h2>
      <Seg label="Week" value={String(week)} onChange={(v) => setWeek(Number(v))} options={[1, 2, 3, 4, 5].map((w) => [String(w), `Wk ${w}`] as [string, string])} />
      <div style={{ height: 8 }} />
      <Fixtures fixtures={fixtures} name={nameOf} week={week} />
      <h2>Playoff</h2>
      <p className="small muted">Top four after the season. A halved playoff game is replayed.</p>
      <Bracket rounds={b} name={nameOf} />
    </main>
  );
}
