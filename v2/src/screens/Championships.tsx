// Championships (spec §13): the list, a new championship (with the schedule shown before it is published), and one
// championship with its standings, this week's matches, every week, the playoffs and the organiser's tools.
// Each match is an ordinary challenge already accepted on the season's terms, played from the Compete inbox.
// Names come from the club directory and are shown as text only.
import { useMemo, useState } from 'react';
import { useLoad } from '../app/backend';
import { go } from '../app/router';
import { Empty, Seg, Top } from '../components/ui';
import type { SeasonPort } from '../data/seasons';
import { BYE, scheduleBalance } from '../domain/competition/schedule';
import * as S from '../domain/competition/season';
import { layoutOf } from './Setup';
import type { CompeteEnv } from './Compete';
import { Bracket, Standings } from './Season';

export type SeasonEnv = Pick<CompeteEnv, 'me' | 'name' | 'members' | 'courses' | 'base'> & { seasons: SeasonPort };

const err = (e: unknown) => (e as Error).message;
const day = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
const shortDate = (iso: string, tz: string) => new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: tz });

/** The next Monday on this phone's calendar (or today if it is Monday). */
export function nextMonday(now = new Date()): string {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  d.setDate(d.getDate() + ((8 - d.getDay()) % 7));
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// ------------------------------------------------------------------ list

export function ChampionshipsList({ env }: { env: SeasonEnv }) {
  const list = useLoad(() => env.seasons.list(), [env.seasons]);
  return (
    <main>
      <Top back={env.base} title="Championships" />
      <a className="btn primary block" href={`${env.base}/seasons/new`}>Create a championship</a>
      {list.error && <p className="problem" role="alert">{list.error}</p>}
      {list.data && !list.data.length && <Empty title="No championships yet"><p className="small">A championship is a season of weekly matches: everyone plays everyone, the standings build week by week, and the top golfers can go on to playoffs.</p></Empty>}
      <ul className="list">
        {(list.data ?? []).map((s) => (
          <li key={s.id}><a className="row" href={`${env.base}/seasons/${s.id}`}>
            <div className="grow"><div className="title">{s.name}</div>
              <div className="small muted">{s.status === 'finished' ? (s.champion ? `Champion: ${env.name(s.champion)}` : 'Finished') : s.status === 'playoffs' ? 'Playoffs' : s.week === 0 ? `Starts ${day(s.startDate)}` : s.week > s.weeks ? 'Regular season over' : `Week ${s.week} of ${s.weeks}`} · {s.players.length} golfers</div></div>
            <span aria-hidden="true">›</span>
          </a></li>
        ))}
      </ul>
    </main>
  );
}

// ------------------------------------------------------------------ create

export function NewChampionship({ env }: { env: SeasonEnv }) {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const [name, setName] = useState('');
  const [players, setPlayers] = useState<string[]>([env.me]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [c0, setC] = useState<S.SeasonConfig>({ startDate: nextMonday(), weeks: 10, weekDays: 7, holes: 'front', course: { kind: 'any' }, allowancePct: 100, points: { win: 2, tie: 1, loss: 0 }, playoffSize: 4, bestOf: 1, timeZone: zone });
  // The playoff size asked for is kept; with fewer golfers the largest that fits is used.
  const c: S.SeasonConfig = { ...c0, playoffSize: ([8, 4, 2, 0] as const).find((k) => k <= c0.playoffSize && k <= players.length) ?? 0 };
  const up = (p: Partial<S.SeasonConfig>) => setC((x) => ({ ...x, ...p }));
  const toggle = (id: string) => setPlayers((ps) => (ps.includes(id) ? ps.filter((x) => x !== id) : [...ps, id]));
  const problems = S.validateSeason(name, players, c);
  const plan = useMemo(() => (problems.length ? [] : S.planSeason(players, c)), [problems.length, players, c0]); // eslint-disable-line react-hooks/exhaustive-deps
  const layouts = env.courses.flatMap((co) => co.tees.map((t) => [layoutOf(co, t.tee.teeId).layoutId, `${co.name} · ${t.tee.name}`] as [string, string]));
  const publish = async () => {
    setBusy(true); setMsg(null);
    try { const v = await env.seasons.create(name.trim(), players, c); go(`${env.base.slice(1)}/seasons/${v.season.id}`, true); }
    catch (e) { setMsg(err(e)); setBusy(false); }
  };
  const label = (t: string) => <div className="label" style={{ margin: '12px 0 6px' }}>{t}</div>;
  return (
    <main>
      <Top back={`${env.base}/seasons`} title="New championship" />
      <label className="field"><span>Name</span><input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="Summer Cup" /></label>

      <h2>Golfers</h2>
      <ul className="list card" style={{ padding: '0 14px' }}>
        {env.members.map((m) => (
          <li key={m.id}><label className="row check" style={{ width: '100%' }}>
            <input type="checkbox" checked={players.includes(m.id)} onChange={() => toggle(m.id)} />
            <span className="grow title">{m.id === env.me ? `${m.name} (you)` : m.name}</span>
          </label></li>
        ))}
      </ul>
      <p className="small muted">{players.length} picked. You organise it whether or not you play.</p>

      <h2>When</h2>
      <label className="field"><span>First week starts</span><input type="date" value={c.startDate} onChange={(e) => up({ startDate: e.target.value })} /></label>
      <label className="field"><span>Weeks of matches</span>
        <select value={c.weeks} onChange={(e) => up({ weeks: Number(e.target.value) })}>{Array.from({ length: 26 }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}</option>)}</select>
      </label>
      {label('Each match window')}
      <Seg label="Each match window" value={String(c.weekDays)} onChange={(v) => up({ weekDays: Number(v) as 7 | 14 })} options={[['7', 'One week'], ['14', 'Two weeks']]} />
      <p className="small muted">Dates follow {c.timeZone.replace(/_/g, ' ')} time. Play any day in the window.</p>

      <h2>Each match</h2>
      {label('Holes')}
      <Seg label="Holes" value={c.holes} onChange={(v) => up({ holes: v })} options={[['front', 'Nine'], ['all', '18']]} />
      {c.holes === 'front' && <p className="small muted">Play the front nine of a round (or a nine-hole course).</p>}
      <label className="field"><span>Course</span>
        <select value={c.course.kind === 'same' ? c.course.layoutId : ''} onChange={(e) => up({ course: e.target.value ? { kind: 'same', layoutId: e.target.value } : { kind: 'any' } })}>
          <option value="">Any course: each golfer plays their own</option>
          {layouts.map(([id, l]) => <option key={id} value={id}>{l}</option>)}
        </select>
      </label>
      {label('Handicaps')}
      <Seg label="Handicap allowance" value={String(c.allowancePct)} onChange={(v) => up({ allowancePct: Number(v) })} options={[['100', '100%'], ['90', '90%'], ['85', '85%'], ['0', 'Gross']]} />
      <p className="small muted">Match play, hole by hole. The first card is sealed: the other golfer sees each hole only after entering their own. Who posts first alternates.</p>

      <h2>Points and playoffs</h2>
      {label('Points for a win, halve and loss')}
      <Seg label="Points" value={`${c.points.win}${c.points.tie}${c.points.loss}`} onChange={(v) => up({ points: v === '310' ? { win: 3, tie: 1, loss: 0 } : { win: 2, tie: 1, loss: 0 } })} options={[['210', '2 · 1 · 0'], ['310', '3 · 1 · 0']]} />
      {label('Playoffs')}
      <Seg label="Playoffs" value={String(c.playoffSize)} onChange={(v) => up({ playoffSize: Number(v) as 0 | 2 | 4 | 8 })} options={([['0', 'None'], ['2', 'Top 2'], ['4', 'Top 4'], ['8', 'Top 8']] as Array<[string, string]>).filter(([k]) => Number(k) <= players.length)} />
      {c.playoffSize > 0 && <>{label('Each playoff match')}<Seg label="Each playoff match" value={String(c.bestOf)} onChange={(v) => up({ bestOf: Number(v) as 1 | 3 })} options={[['1', 'One game'], ['3', 'Best of three']]} />
        <p className="small muted">Seeded from the standings ({c.playoffSize === 4 ? '1 v 4 and 2 v 3' : c.playoffSize === 2 ? '1 v 2' : '1 v 8, 2 v 7 and so on'}). A halved playoff game is replayed. Level on points: head to head, then holes up; if still level, you put them in order.</p></>}

      {problems.length > 0 && name && problems.map((p) => <p key={p} className="problem">{p}</p>)}
      {plan.length > 0 && <SchedulePreview plan={plan} config={c} name={env.name} />}
      {msg && <p className="problem" role="alert">{msg}</p>}
      <button className="btn primary block" disabled={busy || problems.length > 0} onClick={publish}>{busy ? 'Publishing…' : 'Publish the championship'}</button>
      <p className="small muted">Publishing sets up every match in the golfers’ Compete inbox. For fun and bragging rights only: there is no money in The Press.</p>
    </main>
  );
}

function SchedulePreview({ plan, config, name }: { plan: S.SeasonFixture[]; config: S.SeasonConfig; name: (id: string) => string }) {
  const bal = scheduleBalance(plan);
  const players = [...new Set(plan.flatMap((f) => [f.a, f.b]).filter((x) => x !== BYE))];
  const meets = Object.values(bal.meetings);
  return (
    <>
      <h2>The schedule</h2>
      <p className="small">{plan.filter((f) => f.b !== BYE).length} matches over {config.weeks} weeks. {meets.length ? (Math.min(...meets) === Math.max(...meets) ? `Every pair meets ${meets[0]} time${meets[0] === 1 ? '' : 's'}.` : `Pairs meet ${Math.min(...meets)} or ${Math.max(...meets)} times: not everyone can play everyone equally in ${config.weeks} weeks.`) : ''}</p>
      <ul className="list card" style={{ padding: '0 14px' }}>
        {players.map((p) => <li key={p} className="row"><div className="grow">{name(p)}</div><span className="small muted">{bal.matches[p] ?? 0} matches{bal.byes[p] ? ` · ${bal.byes[p]} week${bal.byes[p] === 1 ? '' : 's'} off` : ''}</span></li>)}
      </ul>
      <details className="card"><summary className="title">Week by week</summary>
        <WeekList fixtures={plan} config={config} name={name} />
      </details>
    </>
  );
}

function WeekList({ fixtures, config, name, link }: { fixtures: S.SeasonFixture[]; config: S.SeasonConfig; name: (id: string) => string; link?: (f: S.SeasonFixture) => string | null }) {
  const weeks = [...new Set(fixtures.map((f) => f.week))];
  return (
    <>
      {weeks.map((w) => {
        const these = fixtures.filter((f) => f.week === w), win = S.weekWindow(config, w);
        return (
          <section key={w} style={{ marginTop: 10 }}>
            <div className="label">Week {w} · {day(win.first)} to {day(win.last)}</div>
            <ul className="list">{these.map((f) => <FixtureRow key={f.id} f={f} name={name} href={link?.(f) ?? null} />)}</ul>
          </section>
        );
      })}
    </>
  );
}

function FixtureRow({ f, name, href, note }: { f: S.SeasonFixture; name: (id: string) => string; href: string | null; note?: string }) {
  const result = f.result ? (f.result.outcome === 'void' ? 'Void' : f.result.outcome === 'halve' ? `Halved${f.result.label && f.result.label !== 'Halved' ? ` · ${f.result.label}` : ''}` : `${name(f.result.outcome === 'A' ? f.a : f.b)} ${f.result.how === 'forfeit' ? 'by forfeit' : `won ${f.result.label}`}`) : null;
  const body = (
    <>
      <div className="grow">{name(f.a)} <span className="muted">v</span> {f.b === BYE ? <span className="muted">a week off</span> : name(f.b)}{note && <div className="small muted">{note}</div>}</div>
      {f.b !== BYE && <span className="small muted">{result ?? 'to play'}</span>}
      {href && <span aria-hidden="true">›</span>}
    </>
  );
  return <li>{href ? <a className="row" href={href}>{body}</a> : <div className="row">{body}</div>}</li>;
}

// ------------------------------------------------------------------ one championship

export function ChampionshipDetail({ env, id }: { env: SeasonEnv; id: string }) {
  const [tick, setTick] = useState(0);
  const v = useLoad(() => env.seasons.view(id), [id, tick]);
  if (!v.data) return <main aria-busy="true"><Top back={`${env.base}/seasons`} title="Championship" />{v.error && <p className="problem" role="alert">{v.error}</p>}</main>;
  const { season: s, now } = v.data;
  const week = S.currentWeek(s, now);
  const rows = S.seasonStandings(s);
  const organiser = s.organizer === env.me;
  const link = (f: S.SeasonFixture) => (f.challengeId && (f.a === env.me || f.b === env.me) ? `${env.base}/c/${f.challengeId}` : null);
  const regular = s.fixtures.filter((f) => f.stage === 'regular');
  const playoffs = s.fixtures.filter((f) => f.stage === 'playoff');
  const thisWeek = regular.filter((f) => f.week === week);
  const mineAll = s.fixtures.filter((f) => !f.result && f.b !== BYE && (f.a === env.me || f.b === env.me) && f.challengeId);
  const openNow = mineAll.filter((f) => Date.parse(f.opens) <= Date.parse(now));
  const mine = openNow.length ? openNow : mineAll.slice(0, 1); // what is open now, or else the next one
  const status = s.status === 'finished' ? (s.champion ? `Champion: ${env.name(s.champion)}` : 'Finished') : s.status === 'playoffs' ? 'Playoffs' : week === 0 ? `Starts ${day(s.config.startDate)}` : week > s.config.weeks ? 'Regular season over' : `Week ${week} of ${s.config.weeks}`;
  return (
    <main>
      <Top back={`${env.base}/seasons`} title={s.name} ctx={status} />
      <p className="small muted">{s.config.holes === 'all' ? '18 holes' : 'Nine holes'} · {s.config.course.kind === 'any' ? 'any course' : 'one course'} · {s.config.allowancePct ? `${s.config.allowancePct}% handicaps` : 'gross'} · organised by {env.name(s.organizer)}</p>
      {s.status === 'finished' && s.champion && <section className="card"><div className="label">Champion</div><div className="title" style={{ fontSize: 24 }}>{env.name(s.champion)}</div></section>}

      {mine.length > 0 && <>
        <h2>{openNow.length ? 'Your matches to play' : 'Your next match'}</h2>
        <ul className="list card" style={{ padding: '0 14px' }}>{mine.map((f) => <FixtureRow key={f.id} f={f} name={env.name} href={link(f)} note={`${f.stage === 'regular' ? `Week ${f.week}` : 'Playoffs'} · by ${shortDate(f.closes, s.config.timeZone)}`} />)}</ul>
      </>}

      <h2>Standings</h2>
      <Standings rows={rows} name={env.name} rule={s.config.points} />

      {s.bracket && <><h2>Playoffs</h2><Bracket rounds={s.bracket} name={env.name} />
        <ul className="list card" style={{ padding: '0 14px' }}>{playoffs.map((f) => <FixtureRow key={f.id} f={f} name={env.name} href={link(f)} note={`Game ${f.game ?? 1} · by ${shortDate(f.closes, s.config.timeZone)}`} />)}</ul></>}

      {s.status === 'regular' && week >= 1 && week <= s.config.weeks && <><h2>This week</h2><ul className="list card" style={{ padding: '0 14px' }}>{thisWeek.map((f) => <FixtureRow key={f.id} f={f} name={env.name} href={link(f)} />)}</ul></>}

      <details className="card"><summary className="title">Every week</summary><WeekList fixtures={regular} config={s.config} name={env.name} link={link} /></details>

      {organiser && s.status !== 'finished' && <OrganiserTools env={env} s={s} week={week} onChange={() => setTick((x) => x + 1)} />}
      <details className="card"><summary className="title">History</summary>
        <ul className="list">{[...s.history].reverse().map((h, i) => <li key={i} className="row small"><span className="grow">{h.what}</span><span className="muted">{shortDate(h.at, s.config.timeZone)}</span></li>)}</ul>
      </details>
    </main>
  );
}

function OrganiserTools({ env, s, week, onChange }: { env: SeasonEnv; s: S.Season; week: number; onChange: () => void }) {
  const seasonDone = week > s.config.weeks || s.fixtures.every((f) => f.stage !== 'regular' || f.b === BYE || f.result);
  const open = s.fixtures.filter((f) => !f.result && f.b !== BYE);
  const [fixture, setFixture] = useState(open[0]?.id ?? '');
  const [outcome, setOutcome] = useState<'A' | 'B' | 'void'>('void');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const rows = S.seasonStandings(s);
  const [seeds, setSeeds] = useState<string[]>(() => rows.slice(0, s.config.playoffSize).map((r) => r.player));
  const ties = S.tiesAtTheLine(s);
  const seedProblems = s.config.playoffSize ? S.checkSeeds(s, seeds) : [];
  const f = open.find((x) => x.id === fixture);
  const act = async (fn: () => Promise<unknown>) => { setBusy(true); setMsg(null); try { await fn(); setReason(''); onChange(); } catch (e) { setMsg(err(e)); } setBusy(false); };
  const move = (i: number, d: -1 | 1) => setSeeds((x) => { const y = [...x]; [y[i], y[i + d]] = [y[i + d]!, y[i]!]; return y; });
  const bench = ties.filter((p) => !seeds.includes(p));
  return (
    <section className="card">
      <div className="title">Organiser</div>
      {s.status === 'regular' && s.config.playoffSize > 0 && !seasonDone && <p className="small muted">The playoffs can start once week {s.config.weeks} is over or every match has a result.</p>}
      {s.status === 'regular' && s.config.playoffSize > 0 && seasonDone && (
        <>
          <h3>Start the playoffs</h3>
          <p className="small muted">The top {s.config.playoffSize} from the standings. Matches with no result will not count, so settle any that were not played first.{ties.length > 0 ? ' Some golfers are level at the line: put them in the order you agreed.' : ''}</p>
          <ol className="list">
            {seeds.map((p, i) => (
              <li key={p} className="row"><span className="num muted" style={{ width: 20 }}>{i + 1}</span><span className="grow">{env.name(p)}</span>
                {ties.includes(p) && <><button className="btn quiet" disabled={i === 0} onClick={() => move(i, -1)} aria-label={`Move ${env.name(p)} up`}>↑</button><button className="btn quiet" disabled={i === seeds.length - 1} onClick={() => move(i, 1)} aria-label={`Move ${env.name(p)} down`}>↓</button>
                  {bench.length > 0 && <button className="btn quiet" onClick={() => setSeeds((x) => x.map((y) => (y === p ? bench[0]! : y)))}>Swap out</button>}</>}
              </li>
            ))}
          </ol>
          {seedProblems.map((p) => <p key={p} className="problem">{p}</p>)}
          <button className="btn primary block" disabled={busy || seedProblems.length > 0} onClick={() => act(() => env.seasons.playoffs(s.id, seeds))}>Start the playoffs</button>
        </>
      )}
      {open.length > 0 && (
        <>
          <h3>Settle a match that was not played</h3>
          <label className="field"><span>Match</span>
            <select value={fixture} onChange={(e) => setFixture(e.target.value)}>
              {open.map((x) => <option key={x.id} value={x.id}>{x.stage === 'regular' ? `Week ${x.week}` : 'Playoffs'}: {env.name(x.a)} v {env.name(x.b)}</option>)}
            </select>
          </label>
          {f && <Seg label="Result" value={outcome} onChange={(v) => setOutcome(v)} options={[['void', 'No result'], ['A', `${env.name(f.a)} wins`], ['B', `${env.name(f.b)} wins`]]} />}
          <label className="field"><span>Why (kept in the history)</span><input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} placeholder="Could not play before the deadline" /></label>
          <button className="btn block" disabled={busy || !reason.trim() || !f} onClick={() => act(() => env.seasons.settle(s.id, fixture, outcome, reason))}>Settle this match</button>
        </>
      )}
      {msg && <p className="problem" role="alert">{msg}</p>}
    </section>
  );
}
