// Compete (spec §10): the challenge inbox, a new challenge (or a counter or change), and one challenge with its
// terms, history, the golfer's next step and, for a sealed match, the chase. Everything here is behind the
// `challenges` flag; the design lab shows it against an in-memory stand-in.
import { useMemo, useState, type ReactNode } from 'react';
import * as C from '../domain/competition/challenge';
import { validateTerms } from '../domain/competition/challenge';
import type { MatchView } from '../domain/competition/sealed';
import type { ChallengeSummary, CompetePort, SpectatorView, TermsIn } from '../data/compete';
import type { Course, RoundListItem } from '../data/backend';
import { layoutOf } from './Setup';
import { Empty, Seg, Top } from '../components/ui';
import { Chase } from './Match';
import { go } from '../app/router';
import { useLoad } from '../app/backend';
import { FLAGS } from '../app/flags';
import type { SeasonPort } from '../data/seasons';
import type { TournamentPort } from '../data/tournaments';
import type { Round } from '../domain/round/round';
import { ChampionshipDetail, ChampionshipsList, NewChampionship } from './Championships';
import { EditTournament, MatchCard, NewTournament, TournamentDetail, TournamentsList } from './Tournaments';

export interface CompeteEnv {
  port: CompetePort;
  me: string;
  name(memberId: string): string;
  members: Array<{ id: string; name: string }>;
  courses: Course[];
  rounds(): Promise<RoundListItem[]>; // the golfer's own rounds, to declare one
  round?(id: string): Promise<Round | null>; // one of them in full (a tournament match with guests needs its golfers)
  base: string; // '#/compete' or the design lab's path
  seasons?: SeasonPort; // championships, when switched on
  tournaments?: TournamentPort; // tournaments, when switched on
}

const when = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
const err = (e: unknown) => (e as Error).message;

export function courseName(env: Pick<CompeteEnv, 'courses'>, t: Pick<C.Terms, 'course'>) {
  if (t.course.kind === 'any') return 'Any course (each golfer’s own)';
  for (const c of env.courses) for (const tee of c.tees) if (layoutOf(c, tee.tee.teeId).layoutId === t.course.layoutId) return `${c.name} · ${tee.tee.name}`;
  return 'A course from the library';
}

/** The agreed terms in plain words, one line each. */
export function termsLines(env: Pick<CompeteEnv, 'courses'>, t: TermsIn, names: { first: string }): Array<[string, string]> {
  return [
    ['Course', courseName(env, t)],
    ['Holes', t.holes === 'all' ? '18 holes' : t.holes === 'front' ? 'Front nine' : 'Back nine'],
    ['Handicaps', t.allowancePct === 0 ? 'Off (gross)' : `${t.allowancePct}% of course handicap`],
    ['When', t.timing === 'same_time' ? 'Same day, together' : `Different days · ${names.first} posts first`],
    ['A tie', t.tie === 'halved' ? 'Stays halved' : 'Playoff'],
    ['Others see', t.spectators === 'scores' ? 'Scores as they happen' : t.spectators === 'result_only' ? 'Only the result' : 'Nothing'],
    ['Same round elsewhere', t.reuseRound ? 'May also count elsewhere' : 'Counts only here'],
    ['Play by', new Date(t.deadline).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })],
  ];
}

function changed(a: TermsIn, b: TermsIn) {
  const keys: Array<keyof TermsIn> = ['course', 'holes', 'allowancePct', 'timing', 'firstPoster', 'tie', 'spectators', 'reuseRound', 'deadline'];
  return keys.filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]));
}

const STATUS: Record<C.Status, string> = { offered: 'Offered', accepted: 'On', declined: 'Declined', withdrawn: 'Withdrawn', cancelled: 'Cancelled', expired: 'Expired', decided: 'Finished' };

// ------------------------------------------------------------------ inbox

export function CompeteHome({ env }: { env: CompeteEnv }) {
  const list = useLoad(() => env.port.list(), [env.port, env.me]);
  const groups = useMemo(() => {
    const g: Record<'move' | 'them' | 'play' | 'done', ChallengeSummary[]> = { move: [], them: [], play: [], done: [] };
    for (const c of list.data ?? []) {
      if (c.status === 'offered' || (c.status === 'accepted' && c.amendment)) (c.waitingOn === env.me ? g.move : g.them).push(c);
      else if (c.status === 'accepted') g.play.push(c);
      else g.done.push(c);
    }
    return g;
  }, [list.data, env.me]);
  const other = (c: ChallengeSummary) => env.name(c.proposer === env.me ? c.opponent : c.proposer);
  const row = (c: ChallengeSummary, note: string) => (
    <li key={c.id}><a className="row" href={`${env.base}/c/${c.id}`}>
      <div className="grow"><div className="title">{c.proposer === env.me ? `You v ${other(c)}` : `${other(c)} v you`}</div><div className="small muted">{c.season ? `${c.season.name}, ${c.season.label} · ` : ''}{note}</div></div><span aria-hidden="true">›</span>
    </a></li>
  );
  const section = (title: string, items: ChallengeSummary[], note: (c: ChallengeSummary) => string) => items.length > 0 && (
    <><h2>{title}</h2><ul className="list card" style={{ padding: '0 14px' }}>{items.map((c) => row(c, note(c)))}</ul></>
  );
  return (
    <main className="compete-page">
      <Top />
      <div className="panorama"><h1>Compete</h1></div>
      <a className="btn primary block" href={`${env.base}/new`}>Challenge someone</a>
      {env.tournaments && <a className="card row" href={`${env.base}/tournaments`} style={{ marginTop: 12 }}><div className="grow"><div className="title">Tournaments</div><div className="small muted">Two teams, a few sessions of matches, team points</div></div><span aria-hidden="true">›</span></a>}
      {env.seasons && <a className="card row" href={`${env.base}/seasons`} style={{ marginTop: 12 }}><div className="grow"><div className="title">Championships</div><div className="small muted">Seasons of weekly matches, standings and playoffs</div></div><span aria-hidden="true">›</span></a>}
      {list.error && <p className="problem" role="alert">{list.error}</p>}
      {section('Your move', groups.move, (c) => (c.amendment ? 'They proposed a change' : c.versions.length > 1 ? 'They changed the terms' : 'New challenge'))}
      {section('Waiting on them', groups.them, (c) => (c.amendment ? 'Your change is waiting' : 'Waiting for an answer'))}
      {section('On', groups.play, (c) => (c.myRound ? (c.declared.length === 2 ? 'Both rounds named' : 'Waiting for their round') : 'Name the round you will play'))}
      {section('Finished', groups.done, (c) => (c.result ? (c.result.winner === null ? `Halved · ${c.result.label}` : `${c.result.winner === env.me ? 'You won' : `${env.name(c.result.winner)} won`} ${c.result.label}`) : `${STATUS[c.status]}${c.reason ? ` · “${c.reason}”` : ''}`))}
      {list.data && !list.data.length && <Empty title="No challenges yet"><p className="small">Pick a friend, a course and the terms. They can accept, change the terms or say no.</p></Empty>}
    </main>
  );
}

// ------------------------------------------------------------------ terms form

const days = (n: number) => new Date(Date.now() + n * 864e5).toISOString();
const ANY = '__any__';

export function TermsForm({ env, initial, submitLabel, onSubmit, pickOpponent }: { env: CompeteEnv; initial?: TermsIn; submitLabel: string; onSubmit: (t: TermsIn, opponent: string | null) => Promise<void>; pickOpponent: boolean }) {
  const firstLayout = env.courses[0] ? layoutOf(env.courses[0], env.courses[0].tees[0]!.tee.teeId).layoutId : '';
  const [t, setT] = useState<TermsIn>(initial ?? { holes: 'all', course: { kind: 'same', layoutId: firstLayout }, teePolicy: 'same', allowancePct: 100, timing: 'async', firstPoster: 'proposer', tie: 'halved', spectators: 'scores', reuseRound: false, deadline: days(14) });
  const [opp, setOpp] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const up = (p: Partial<TermsIn>) => setT((x) => ({ ...x, ...p }));
  const problems = validateTerms(t, new Date().toISOString());
  const layouts = env.courses.flatMap((c) => c.tees.map((tee) => [layoutOf(c, tee.tee.teeId).layoutId, `${c.name} · ${tee.tee.name}`] as [string, string]));
  const deadlineDays = Math.max(1, Math.round((Date.parse(t.deadline) - Date.now()) / 864e5));
  const submit = async () => {
    if (problems.length || (pickOpponent && !opp)) return;
    setBusy(true); setMsg(null);
    try { await onSubmit(t, opp); } catch (e) { setMsg(err(e)); setBusy(false); }
  };
  return (
    <>
      {pickOpponent && (
        <>
          <h2>Who</h2>
          <ul className="list card" style={{ padding: '0 14px' }}>
            {env.members.filter((m) => m.id !== env.me).map((m) => (
              <li key={m.id}><button className="row" style={{ width: '100%', border: 0, background: 'none', textAlign: 'left' }} aria-pressed={opp === m.id} onClick={() => setOpp(m.id)}>
                <div className="grow title">{m.name}</div>{opp === m.id && <span aria-hidden="true">✓</span>}
              </button></li>
            ))}
          </ul>
        </>
      )}
      <h2>Where</h2>
      <label className="field"><span>Course and tees</span>
        <select value={t.course.kind === 'same' ? t.course.layoutId : ANY} onChange={(e) => up(e.target.value === ANY ? { course: { kind: 'any' }, teePolicy: 'own' } : { course: { kind: 'same', layoutId: e.target.value }, teePolicy: 'same' })}>
          {FLAGS.crossCourse && FLAGS.crossCourseOffers && <option value={ANY}>Any course: each golfer plays their own</option>}
          {layouts.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select>
      </label>
      {t.course.kind === 'any' && <p className="small muted">Each golfer plays a course of their choice. Holes are paired by par and difficulty before anyone sees a score, and each golfer gets strokes from their own course.</p>}
      <div className="label" style={{ margin: '10px 0 6px' }}>Holes</div>
      <Seg label="Holes" value={t.holes} onChange={(v) => up({ holes: v })} options={[['all', '18'], ['front', 'Front 9'], ['back', 'Back 9']]} />
      <h2>Terms</h2>
      <div className="label" style={{ margin: '0 0 6px' }}>Handicap allowance</div>
      <Seg label="Handicap allowance" value={String(t.allowancePct)} onChange={(v) => up({ allowancePct: Number(v) })} options={[['100', '100%'], ['90', '90%'], ['85', '85%'], ['0', 'Gross']]} />
      <div className="label" style={{ margin: '10px 0 6px' }}>When</div>
      <Seg label="When" value={t.timing} onChange={(v) => up({ timing: v, firstPoster: v === 'same_time' ? 'first_declared' : t.firstPoster === 'first_declared' ? 'proposer' : t.firstPoster })} options={[['async', 'Different days'], ['same_time', 'Together']]} />
      {t.timing === 'async' && <><div className="label" style={{ margin: '10px 0 6px' }}>Who posts a card first</div>
        <Seg label="Who posts first" value={t.firstPoster} onChange={(v) => up({ firstPoster: v })} options={[['proposer', 'Challenger'], ['opponent', 'Opponent'], ['first_declared', 'Whoever names a round first']]} />
        <p className="small muted">The first card is sealed. The other golfer sees each hole only after entering their own.</p></>}
      <div className="label" style={{ margin: '10px 0 6px' }}>If it ends level</div>
      <Seg label="Tie" value={t.tie} onChange={(v) => up({ tie: v })} options={[['halved', 'Halved'], ['playoff', 'Playoff']]} />
      <div className="label" style={{ margin: '10px 0 6px' }}>Other members see</div>
      <Seg label="Others see" value={t.spectators} onChange={(v) => up({ spectators: v })} options={[['scores', 'Scores'], ['result_only', 'Result only'], ['private', 'Nothing']]} />
      <label className="check" style={{ marginTop: 10 }}><input type="checkbox" checked={t.reuseRound} onChange={(e) => up({ reuseRound: e.target.checked })} /> The same round may also count for another challenge</label>
      <label className="field"><span>Play within</span>
        <select value={String(deadlineDays)} onChange={(e) => up({ deadline: days(Number(e.target.value)) })}>
          {[3, 7, 14, 21, 30, 60].map((n) => <option key={n} value={n}>{n} days</option>)}
          {![3, 7, 14, 21, 30, 60].includes(deadlineDays) && <option value={deadlineDays}>{deadlineDays} days</option>}
        </select>
      </label>
      {problems.map((p) => <p key={p} className="problem">{p}</p>)}
      {msg && <p className="problem" role="alert">{msg}</p>}
      <button className="btn primary block" disabled={busy || problems.length > 0 || (pickOpponent && !opp)} onClick={submit}>{busy ? 'Sending…' : submitLabel}</button>
      <p className="small muted">Bets between members go in Home → Money.</p>
    </>
  );
}

export function NewChallenge({ env }: { env: CompeteEnv }) {
  return (
    <main>
      <Top back={env.base} title="New challenge" />
      <TermsForm env={env} pickOpponent submitLabel="Send challenge" onSubmit={async (t, opp) => { const c = await env.port.offer(opp!, t); go(`${env.base.slice(1)}/c/${c.id}`, true); }} />
    </main>
  );
}

export function ChangeTerms({ env, id, mode }: { env: CompeteEnv; id: string; mode: 'counter' | 'amend' }) {
  const v = useLoad(() => env.port.view(id), [id]);
  if (!v.data) return <main aria-busy="true">{v.error && <p className="problem">{v.error}</p>}</main>;
  const c = v.data.challenge;
  const base = c.versions[c.versions.length - 1]!;
  const { version: _v, author: _a, ...initial } = base;
  return (
    <main>
      <Top back={`${env.base}/c/${id}`} title={mode === 'counter' ? 'Change the terms' : 'Propose a change'} />
      {mode === 'amend' && <p className="small muted">The agreed terms stay in force until {env.name(c.proposer === env.me ? c.opponent : c.proposer)} accepts your change.</p>}
      <TermsForm env={env} initial={initial} pickOpponent={false} submitLabel={mode === 'counter' ? 'Send new terms' : 'Propose change'}
        onSubmit={async (t) => { await (mode === 'counter' ? env.port.counter(id, t) : env.port.amend(id, t)); go(`${env.base.slice(1)}/c/${id}`, true); }} />
    </main>
  );
}

// ------------------------------------------------------------------ one challenge

function Block({ title, children }: { title: string; children: ReactNode }) {
  return <section className="card"><div className="label">{title}</div>{children}</section>;
}

export function ChallengeDetail({ env, id }: { env: CompeteEnv; id: string }) {
  const [tick, setTick] = useState(0);
  const v = useLoad(() => env.port.view(id), [id, tick, env.port]);
  const rounds = useLoad(() => env.rounds(), [tick]);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState<null | 'decline' | 'withdraw' | 'cancel'>(null);
  const [why, setWhy] = useState('');
  if (!v.data) return <main aria-busy="true"><Top back={env.base} title="Challenge" />{v.error && <p className="problem" role="alert">{v.error}</p>}</main>;
  const { challenge: c, match } = v.data;
  const them = c.proposer === env.me ? c.opponent : c.proposer;
  const latest = c.versions[c.versions.length - 1]!;
  const agreed = c.acceptedVersion ? c.versions[c.acceptedVersion - 1]! : null;
  const prev = c.versions.length > 1 ? c.versions[c.versions.length - 2]! : null;
  const shown = c.amendment ? latest : agreed ?? latest;
  const diff = prev && (c.status === 'offered' || c.amendment) ? changed(prev, latest) : [];
  const myMove = c.waitingOn === env.me;
  const firstName = (t: C.Terms) => (t.firstPoster === 'proposer' ? env.name(c.proposer) : t.firstPoster === 'opponent' ? env.name(c.opponent) : 'whoever names a round first');
  const act = async (f: () => Promise<unknown>) => {
    setBusy(true); setMsg(null);
    try { await f(); setReason(null); setWhy(''); setTick((x) => x + 1); } catch (e) { setMsg(err(e)); }
    setBusy(false);
  };
  const names = { A: env.name(c.proposer), B: env.name(c.opponent) };
  const mySide = c.proposer === env.me ? 'A' : 'B';
  const fullView = match && 'cells' in match ? (match as MatchView) : null;
  const openRounds = (rounds.data ?? []).filter((r) => r.status === 'in_progress' && r.scored === 0);
  const t = agreed;
  const isFirst = c.firstToPost === env.me;
  const myRound = c.myRound ? (rounds.data ?? []).find((r) => r.id === c.myRound) : null;

  return (
    <main>
      <Top back={env.base} title={`${names.A} v ${names.B}`} ctx={STATUS[c.status]} />
      {c.season && <p className="small"><a className="link" href={`${env.base}/seasons/${c.season.id}`}>{c.season.name}</a> · {c.season.label}. The championship sets the terms.</p>}
      {c.result && <section className="card green-panel match-result"><div className="label">Result</div><h2>{c.result.winner === null ? `Halved · ${c.result.label}` : `${env.name(c.result.winner)} won ${c.result.label}`}</h2></section>}
      {fullView && fullView.firstCardPosted && <section className="card"><Chase view={fullView} names={names} me={mySide} onCommit={async (holeId, gross) => { try { await env.port.chase(id, fullView.revision, holeId, gross); setTick((x) => x + 1); return null; } catch (e) { setTick((x) => x + 1); return err(e); } }} /></section>}
      {match && !fullView && <Block title="Match">{(match as SpectatorView).result ? <p>{(match as SpectatorView).result!.label}</p> : <p className="small muted">Only the result will be shown.</p>}</Block>}

      {/* What to do next */}
      {myMove && c.status === 'offered' && (
        <Block title={c.versions.length > 1 ? 'New terms for you' : 'You have been challenged'}>
          {diff.length > 0 && <p className="small">Changed: {[...new Set(diff.map(labelFor))].join(', ')}.</p>}
          <div className="btns"><button className="btn primary" disabled={busy} onClick={() => act(() => env.port.accept(id, latest.version))}>Accept</button><a className="btn quiet" href={`${env.base}/c/${id}/counter`}>Change terms</a><button className="btn quiet" onClick={() => setReason('decline')}>Say no</button></div>
        </Block>
      )}
      {myMove && c.status === 'accepted' && c.amendment && (
        <Block title={`${env.name(them)} proposed a change`}>
          <p className="small">Changed: {[...new Set(diff.map(labelFor))].join(', ')}. The agreed terms stay until you accept.</p>
          <div className="btns"><button className="btn primary" disabled={busy} onClick={() => act(() => env.port.accept(id, latest.version))}>Accept change</button><button className="btn quiet" disabled={busy} onClick={() => act(() => env.port.decline(id))}>Keep the agreed terms</button></div>
        </Block>
      )}
      {!myMove && c.status === 'offered' && <Block title="Waiting for an answer"><p className="small">{env.name(them)} can accept, change the terms or say no.</p><button className="btn quiet" onClick={() => setReason('withdraw')}>Withdraw</button></Block>}
      {c.status === 'accepted' && !c.amendment && t && !c.myRound && (
        <Block title="Name your round">
          <p className="small">Start a round on {courseName(env, t)} first, then name it here before you hit a shot. It cannot be swapped later.</p>
          {openRounds.length ? (
            <ul className="list" style={{ padding: 0 }}>{openRounds.map((r) => <li key={r.id} className="row"><div className="grow"><div className="title">{r.courseName}{r.teeName ? ` · ${r.teeName}` : ''}</div><div className="small muted">{r.playDate}</div></div><button className="btn quiet" disabled={busy} onClick={() => act(() => env.port.declare(id, r.id))}>Use this round</button></li>)}</ul>
          ) : <p className="small muted">No round ready. <a className="link" href="#/play/new">Start a round</a></p>}
          {c.declared.length === 0 && !c.season && <div className="btns" style={{ marginTop: 8 }}><a className="btn quiet" href={`${env.base}/c/${id}/amend`}>Propose a change</a><button className="btn quiet" onClick={() => setReason('cancel')}>Call it off</button></div>}
        </Block>
      )}
      {c.status === 'accepted' && c.myRound && t?.timing === 'async' && isFirst && fullView?.status === 'accepted' && (
        <Block title="Post your card">
          <p className="small">When your round is finished, post it. It is sealed: {env.name(them)} sees each hole only after entering theirs.</p>
          <button className="btn primary block" disabled={busy || (myRound ? myRound.status !== 'finished' : false)} onClick={() => act(() => env.port.postCard(id))}>{myRound && myRound.status !== 'finished' ? 'Finish your round first' : 'Post my card'}</button>
        </Block>
      )}
      {c.status === 'accepted' && c.myRound && t?.timing === 'async' && !fullView && <Block title="Waiting"><p className="small">{env.name(them)} has not named a round yet.</p></Block>}
      {c.status === 'accepted' && t?.timing === 'same_time' && c.declared.length === 2 && (
        <Block title="Result"><p className="small">When both rounds are finished, work out the result.</p><button className="btn primary" disabled={busy} onClick={() => act(() => env.port.settle(id))}>Work out the result</button></Block>
      )}
      {reason && (
        <Block title={reason === 'decline' ? 'Say no' : reason === 'withdraw' ? 'Withdraw' : 'Call it off'}>
          <label className="field"><span>{reason === 'cancel' ? 'Why (they will see this)' : 'A note (optional)'}</span><input value={why} maxLength={200} onChange={(e) => setWhy(e.target.value)} /></label>
          <div className="btns">
            <button className="btn primary" disabled={busy || (reason === 'cancel' && !why.trim())} onClick={() => act(() => reason === 'decline' ? env.port.decline(id, why || undefined) : reason === 'withdraw' ? env.port.withdraw(id, why || undefined) : env.port.cancel(id, why))}>Confirm</button>
            <button className="btn quiet" onClick={() => setReason(null)}>Back</button>
          </div>
        </Block>
      )}
      {msg && <p className="problem" role="alert">{msg}</p>}

      <h2>{c.amendment ? 'Proposed terms' : agreed ? 'Agreed terms' : `Terms (version ${latest.version})`}</h2>
      <dl className="card terms">{termsLines(env, shown, { first: firstName(shown) }).map(([k, val]) => <div key={k} className="row" style={{ minHeight: 0 }}><dt className="grow small muted">{k}</dt><dd className="num">{val}</dd></div>)}</dl>

      <h2>History</h2>
      <ol className="list card" style={{ padding: '0 14px' }}>
        {c.history.map((h, i) => <li key={i} className="row small" style={{ minHeight: 0 }}><span className="grow">{h.by === 'system' ? 'The Press' : h.by === env.me ? 'You' : env.name(h.by)} {h.what}{h.version ? ` (version ${h.version})` : ''}</span><span className="muted">{when(h.at)}</span></li>)}
      </ol>
      {c.reason && <p className="small muted">Note: “{c.reason}”</p>}
    </main>
  );
}

function labelFor(k: string) {
  return ({ course: 'Course', holes: 'Holes', allowancePct: 'Handicaps', timing: 'When', firstPoster: 'When', tie: 'A tie', spectators: 'Others see', reuseRound: 'Same round elsewhere', deadline: 'Play by' } as Record<string, string>)[k] ?? k;
}

// ------------------------------------------------------------------ routes

/** #/compete, #/compete/new, #/compete/c/<id>[/counter|/amend] for the signed-in golfer. */
export function CompeteRoutes({ port, seasons, tournaments, route, base, me, name, members, courses, rounds, round }: { port: CompetePort; seasons?: SeasonPort; tournaments?: TournamentPort; route: string[]; base: string } & Omit<CompeteEnv, 'port' | 'base' | 'seasons' | 'tournaments'>) {
  const env: CompeteEnv = { port, base, me, name, members, courses, rounds, round, seasons, tournaments };
  if (route[0] === 'tournaments' && tournaments) {
    const tenv = { tournaments, base, me, name, members, rounds: env.rounds, round: env.round };
    if (route[1] === 'new') return <NewTournament env={tenv} />;
    if (route[1] && route[2] === 'card' && route[3]) return <MatchCard key={route[3]} env={tenv} id={route[1]} matchId={route[3]} />;
    if (route[1] && route[2] === 'edit') return <EditTournament key={route[1]} env={tenv} id={route[1]} />;
    if (route[1]) return <TournamentDetail key={route[1]} env={tenv} id={route[1]} />;
    return <TournamentsList env={tenv} />;
  }
  if (route[0] === 'seasons' && seasons) {
    const senv = { seasons, base, me, name, members, courses };
    if (route[1] === 'new') return <NewChampionship env={senv} />;
    if (route[1]) return <ChampionshipDetail key={route[1]} env={senv} id={route[1]} />;
    return <ChampionshipsList env={senv} />;
  }
  if (route[0] === 'new') return <NewChallenge env={env} />;
  if (route[0] === 'c' && route[1] && (route[2] === 'counter' || route[2] === 'amend')) return <ChangeTerms env={env} id={route[1]} mode={route[2]} />;
  if (route[0] === 'c' && route[1]) return <ChallengeDetail key={`${route[1]}:${me}`} env={env} id={route[1]} />;
  return <CompeteHome env={env} />;
}
