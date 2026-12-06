// Tournaments (spec §12): a short team event, Ryder Cup style. The list, the plan (teams, captains, sessions and
// pairings; the same form to create one and for the organiser to change it), and one tournament with its team score,
// every session's matches and result entry. Names come from the club directory and are shown as text only.
import { useLedger } from '../data/ledger';
import { useEffect, useMemo, useState } from 'react';
import { useLoad } from '../app/backend';
import { go } from '../app/router';
import { Empty, Seg, Sheet, Top } from '../components/ui';
import type { Outcome, TournamentPort, TourPlan } from '../data/tournaments';
import * as T from '../domain/competition/tournament';
import type { CompeteEnv } from './Compete';
import { GuestLinkList, type GuestLinkPort } from '../components/GuestCards';
import { tourGuestUrl } from '../data/guest';
import type { Round } from '../domain/round/round';

/** round: one of the golfer's rounds in full, to say which golfer in it each guest is when a match is scored from it. */
export type TourEnv = Pick<CompeteEnv, 'me' | 'name' | 'members' | 'base'> & { tournaments: TournamentPort; rounds?: CompeteEnv['rounds']; round?: (id: string) => Promise<Round | null> };

const err = (e: unknown) => (e as Error).message;
const day = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const shortId = () => crypto.randomUUID().slice(0, 8);
const HOLES: Record<T.Session['holes'], string> = { all: '18 holes', front: 'Front nine', back: 'Back nine' };
const pointWord = (n: number) => `${n} point${n === 1 ? '' : 's'}`;
const ptsWord = (units: number) => `${T.pts(units)} point${units === 2 ? '' : 's'}`;

/** Every day from the first to the last (at most a month). */
export function daysBetween(a: string, b: string): string[] {
  const out: string[] = [];
  for (let t = Date.parse(`${a}T12:00:00Z`); out.length <= 31 && t <= Date.parse(`${b}T12:00:00Z`); t += 864e5) out.push(new Date(t).toISOString().slice(0, 10));
  return out;
}

/** The headline under the score: who has won, or what it takes. */
export function scoreLine(t: Pick<T.Tournament, 'sessions' | 'teams'>): string {
  const s = T.score(t);
  if (!s.total) return 'No matches yet.';
  if (s.winner !== null) return s.left ? `${t.teams[s.winner].name} have won it, with ${ptsWord(s.left)} still to play.` : `${t.teams[s.winner].name} win.`;
  if (s.tied) return 'All square: the tournament is tied.';
  return `${ptsWord(s.toWin)} wins it. ${ptsWord(s.left)} still to play.`;
}

const sideNames = (name: (id: string) => string, ids: string[]) => ids.map(name).join(' & ');
/** Names for a tournament's golfers: its guests by their own names, members from the club directory. */
const namer = (t: Pick<T.Tournament, 'guests'>, env: Pick<TourEnv, 'name'>) => (id: string) => T.golferName(t, id, env.name);
const newGuestId = () => `guest-${Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => 'abcdefghijklmnopqrstuvwxyz0123456789'[b % 36]).join('')}`;

// ------------------------------------------------------------------ list

export function TournamentsList({ env }: { env: TourEnv }) {
  const list = useLoad(() => env.tournaments.list(), [env.tournaments]);
  return (
    <main>
      <Top back={env.base} title="Tournaments" />
      <a className="btn primary block" href={`${env.base}/tournaments/new`}>Set up a tournament</a>
      {list.error && <p className="problem" role="alert">{list.error}</p>}
      {list.data && !list.data.length && <Empty title="No tournaments yet"><p className="small">A tournament is two teams playing a few sessions of matches over a day or a weekend: singles, four-ball, foursomes or a scramble. Each match won is a point for the team, Ryder Cup style.</p></Empty>}
      <ul className="list">
        {(list.data ?? []).map((t) => (
          <li key={t.id}><a className="row" href={`${env.base}/tournaments/${t.id}`}>
            <div className="grow"><div className="title">{t.name}</div>
              <div className="small muted">{t.teams[0]} {T.pts(t.units[0])} · {t.teams[1]} {T.pts(t.units[1])}{t.winner !== null ? ` · ${t.teams[t.winner]} win` : t.tied ? ' · Tied' : ''} · {day(t.startDate)}</div></div>
            <span aria-hidden="true">›</span>
          </a></li>
        ))}
      </ul>
    </main>
  );
}

// ------------------------------------------------------------------ plan

function blankPlan(me: string): TourPlan {
  const today = new Date();
  const sat = new Date(today.getFullYear(), today.getMonth(), today.getDate() + ((6 - today.getDay() + 7) % 7));
  const sun = new Date(sat.getFullYear(), sat.getMonth(), sat.getDate() + 1);
  return { name: '', startDate: iso(sat), endDate: iso(sun), teams: [{ name: 'Team 1', captain: me, players: [me] }, { name: 'Team 2', captain: null, players: [] }], sessions: [] };
}

export function NewTournament({ env }: { env: TourEnv }) {
  return <PlanForm env={env} initial={blankPlan(env.me)} title="New tournament" back={`${env.base}/tournaments`} submit="Publish the tournament"
    save={async (p) => (await env.tournaments.create(p)).tournament.id} />;
}

export function EditTournament({ env, id }: { env: TourEnv; id: string }) {
  const v = useLoad(() => env.tournaments.view(id), [env.tournaments, id]);
  const back = `${env.base}/tournaments/${id}`;
  if (!v.data) return <main><Top back={back} title="Change the plan" />{v.error ? <p className="problem" role="alert">{v.error}</p> : <p className="muted">Loading…</p>}</main>;
  const t = v.data.tournament;
  if (t.organizer !== env.me) return <main><Top back={back} title="Change the plan" /><p>Only the organiser can change the plan.</p></main>;
  return <PlanForm env={env} initial={t} locked={new Set(t.sessions.flatMap((s) => s.matches.filter((m) => m.result).map((m) => m.id)))} title="Change the plan" back={back} submit="Save the plan"
    save={async (p) => (await env.tournaments.update(id, p)).tournament.id} />;
}

/** Who is on which team, the captains, and the sessions with their pairings. */
function PlanForm({ env, initial, locked = new Set(), title, back, submit, save }: { env: TourEnv; initial: TourPlan; locked?: Set<string>; title: string; back: string; submit: string; save: (p: TourPlan) => Promise<string> }) {
  const [p, setP] = useState<TourPlan>(() => ({ ...initial, guests: (initial.guests ?? []).map((g) => ({ ...g })), teams: [{ ...initial.teams[0] }, { ...initial.teams[1] }], sessions: initial.sessions.map((s) => ({ ...s, matches: s.matches.map((m) => ({ ...m })) })) }));
  const [guestName, setGuestName] = useState('');
  const nm = namer(p, env);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [tried, setTried] = useState(false);
  const up = (x: Partial<TourPlan>) => setP((o) => ({ ...o, ...x }));
  const setTeam = (i: 0 | 1, x: Partial<T.Team>) => setP((o) => { const teams = [...o.teams] as TourPlan['teams']; teams[i] = { ...teams[i], ...x }; return { ...o, teams }; });
  const setSession = (sid: string, f: (s: T.Session) => T.Session) => setP((o) => ({ ...o, sessions: o.sessions.map((s) => (s.id === sid ? f(s) : s)) }));
  const withResult = new Set(p.sessions.flatMap((s) => s.matches.filter((m) => locked.has(m.id)).flatMap((m) => m.sides.flat())));
  const teamOf = (id: string) => (p.teams[0].players.includes(id) ? 0 : p.teams[1].players.includes(id) ? 1 : null);
  const place = (id: string, to: 0 | 1 | null) => setP((o) => {
    const teams = o.teams.map((t, i) => {
      const players = i === to ? (t.players.includes(id) ? t.players : [...t.players, id]) : t.players.filter((x) => x !== id);
      return { ...t, players, captain: t.captain && players.includes(t.captain) ? t.captain : null };
    }) as TourPlan['teams'];
    // A golfer who changes team leaves any match they were paired in (the slot goes back to empty).
    const sessions = o.sessions.map((s) => ({ ...s, matches: s.matches.map((m) => (locked.has(m.id) ? m : { ...m, sides: m.sides.map((side, k) => side.map((g) => (g === id && k !== to ? '' : g))) as [string[], string[]] })) }));
    return { ...o, teams, sessions };
  });
  const addGuest = () => {
    const name = guestName.trim().slice(0, 40);
    if (!name) return;
    const id = newGuestId();
    const to: 0 | 1 = p.teams[0].players.length <= p.teams[1].players.length ? 0 : 1;
    setP((o) => ({ ...o, guests: [...(o.guests ?? []), { id, name }], teams: o.teams.map((t, i) => (i === to ? { ...t, players: [...t.players, id] } : t)) as TourPlan['teams'] }));
    setGuestName('');
  };
  const removeGuest = (id: string) => setP((o) => ({
    ...o, guests: (o.guests ?? []).filter((g) => g.id !== id),
    teams: o.teams.map((t) => ({ ...t, players: t.players.filter((x) => x !== id) })) as TourPlan['teams'],
    sessions: o.sessions.map((s) => ({ ...s, matches: s.matches.map((m) => (locked.has(m.id) ? m : { ...m, sides: m.sides.map((side) => side.map((g) => (g === id ? '' : g))) as [string[], string[]] })) })),
  }));
  const renameGuest = (id: string, name: string) => setP((o) => ({ ...o, guests: (o.guests ?? []).map((g) => (g.id === id ? { ...g, name } : g)) }));
  const days = T.validate({ ...p, guests: [], teams: [{ ...p.teams[0], players: p.teams[0].players.filter((x) => !T.isGuestId(x)) }, { ...p.teams[1], players: p.teams[1].players.filter((x) => !T.isGuestId(x)) }], sessions: [] }).length ? [p.startDate] : daysBetween(p.startDate, p.endDate);
  const addSession = () => setP((o) => ({ ...o, sessions: [...o.sessions, { id: shortId(), name: `Session ${o.sessions.length + 1}`, date: days[Math.min(o.sessions.length >> 1, days.length - 1)] ?? o.startDate, format: 'singles', holes: 'all', points: 1, matches: [] }] }));
  const problems = T.validate(p);
  const blanks = p.sessions.some((s) => s.matches.some((m) => m.sides.flat().some((g) => !g)));
  const publish = async () => {
    setTried(true);
    if (problems.length || blanks) return;
    setBusy(true); setMsg(null);
    try { const id = await save({ ...p, name: p.name.trim() }); go(`${env.base.slice(1)}/tournaments/${id}`, true); }
    catch (e) { setMsg(err(e)); setBusy(false); }
  };
  const label = (t: string) => <div className="label" style={{ margin: '12px 0 6px' }}>{t}</div>;
  return (
    <main>
      <Top back={back} title={title} />
      <label className="field"><span>Name</span><input value={p.name} onChange={(e) => up({ name: e.target.value })} maxLength={60} placeholder="The Club Cup" /></label>
      <label className="field"><span>First day</span><input type="date" value={p.startDate} onChange={(e) => up({ startDate: e.target.value, endDate: p.endDate < e.target.value ? e.target.value : p.endDate })} /></label>
      <label className="field"><span>Last day</span><input type="date" value={p.endDate} min={p.startDate} onChange={(e) => up({ endDate: e.target.value })} /></label>

      <h2>Teams</h2>
      {([0, 1] as const).map((i) => (
        <div className="card" key={i}>
          <label className="field" style={{ marginTop: 0 }}><span>Team {i + 1} name</span><input value={p.teams[i].name} maxLength={30} onChange={(e) => setTeam(i, { name: e.target.value })} /></label>
          <label className="field"><span>Captain</span>
            <select value={p.teams[i].captain ?? ''} onChange={(e) => setTeam(i, { captain: e.target.value || null })}>
              <option value="">No captain</option>
              {p.teams[i].players.filter((g) => !T.isGuestId(g)).map((g) => <option key={g} value={g}>{env.name(g)}</option>)}
            </select>
          </label>
          <p className="small muted" style={{ marginBottom: 0 }}>{p.teams[i].players.length ? p.teams[i].players.map(nm).join(', ') : 'No golfers yet.'}</p>
        </div>
      ))}
      {label('Who plays for which team')}
      <ul className="list card" style={{ padding: '0 14px' }}>
        {env.members.map((m) => {
          const at = teamOf(m.id);
          const fixed = withResult.has(m.id);
          return (
            <li key={m.id} className="row" style={{ flexWrap: 'wrap' }}>
              <span className="grow title" style={{ minWidth: 120 }}>{m.id === env.me ? `${m.name} (you)` : m.name}</span>
              {fixed ? <span className="small muted">{p.teams[at ?? 0].name} · has a result</span>
                : <Seg label={`Team for ${m.name}`} value={at === null ? 'out' : String(at)} onChange={(v) => place(m.id, v === 'out' ? null : (Number(v) as 0 | 1))}
                  options={[['out', 'Not playing'], ['0', p.teams[0].name.trim() || 'Team 1'], ['1', p.teams[1].name.trim() || 'Team 2']]} />}
            </li>
          );
        })}
      </ul>
      {label('Guests (not members of the club)')}
      <ul className="list card" style={{ padding: '0 14px' }}>
        {(p.guests ?? []).map((g) => {
          const at = teamOf(g.id);
          const fixed = withResult.has(g.id);
          return (
            <li key={g.id} className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
              <input className="text" aria-label="Guest's name" value={g.name} maxLength={40} onChange={(e) => renameGuest(g.id, e.target.value)} style={{ flex: '1 1 140px', minWidth: 0 }} />
              {fixed ? <span className="small muted">{p.teams[at ?? 0].name} · has a result</span> : <>
                <Seg label={`Team for ${g.name}`} value={String(at ?? 0)} onChange={(v) => place(g.id, Number(v) as 0 | 1)}
                  options={[['0', p.teams[0].name.trim() || 'Team 1'], ['1', p.teams[1].name.trim() || 'Team 2']]} />
                <button className="link" style={{ color: 'var(--rust)' }} onClick={() => removeGuest(g.id)}>Remove</button>
              </>}
            </li>
          );
        })}
        <li className="row" style={{ gap: 8 }}>
          <input className="text" aria-label="New guest's name" value={guestName} maxLength={40} placeholder="A guest's name" onChange={(e) => setGuestName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') addGuest(); }} style={{ flex: 1, minWidth: 0 }} />
          <button className="btn quiet" disabled={!guestName.trim() || (p.guests ?? []).length >= 12} onClick={addGuest}>Add guest</button>
        </li>
      </ul>
      <p className="small muted">You organise it whether or not you play. Captains can enter any match’s result. Guests get a link to follow the tournament and score their own matches, with no sign-in.</p>

      <h2>Sessions</h2>
      <p className="small muted">A session is a set of matches played the same day in one format, for example Saturday morning four-ball. Pair the golfers now or later.</p>
      {p.sessions.map((s) => <SessionCard key={s.id} env={env} s={s} plan={p} days={days} locked={locked} set={(f) => setSession(s.id, f)} remove={() => up({ sessions: p.sessions.filter((x) => x.id !== s.id) })} />)}
      {p.sessions.length < 12 && <button className="btn block" onClick={addSession}>Add a session</button>}

      {tried && blanks && <p className="problem">Pick a golfer for every place in every match, or remove the match.</p>}
      {(tried || p.name) && problems.map((x) => <p key={x} className="problem">{x}</p>)}
      {msg && <p className="problem" role="alert">{msg}</p>}
      <div style={{ marginTop: 16 }}><button className="btn primary block" disabled={busy} onClick={publish}>{busy ? 'Saving…' : submit}</button></div>
      <p className="small muted">The whole club can see the tournament. Any money (costs, side bets) goes in the tournament’s Costs and bets.</p>
    </main>
  );
}

function SessionCard({ env, s, plan, days, locked, set, remove }: { env: TourEnv; s: T.Session; plan: TourPlan; days: string[]; locked: Set<string>; set: (f: (s: T.Session) => T.Session) => void; remove: () => void }) {
  const per = T.FORMATS[s.format].perSide;
  const hasResult = s.matches.some((m) => locked.has(m.id));
  const busyIn = (side: 0 | 1, except: string) => new Set(s.matches.filter((m) => m.id !== except).flatMap((m) => m.sides[side]));
  const resize = (side: string[]) => (side.length >= per ? side.slice(0, per) : [...side, ...Array(per - side.length).fill('')]);
  const addMatch = () => set((x) => {
    // Fill the new match with the next golfers not yet paired, in team order.
    const free = (k: 0 | 1) => plan.teams[k].players.filter((g) => !busyIn(k, '').has(g));
    const a = free(0), b = free(1);
    return { ...x, matches: [...x.matches, { id: shortId(), sides: [resize(a.slice(0, per)), resize(b.slice(0, per))], result: null }] };
  });
  const setSlot = (mid: string, k: 0 | 1, i: number, g: string) => set((x) => ({ ...x, matches: x.matches.map((m) => (m.id === mid ? { ...m, sides: m.sides.map((side, j) => (j === k ? side.map((v, n) => (n === i ? g : v)) : side)) as [string[], string[]] } : m)) }));
  return (
    <div className="card">
      <label className="field" style={{ marginTop: 0 }}><span>Session name</span><input value={s.name} maxLength={40} onChange={(e) => set((x) => ({ ...x, name: e.target.value }))} /></label>
      <label className="field"><span>Day</span>
        <select value={s.date} onChange={(e) => set((x) => ({ ...x, date: e.target.value }))}>{(days.includes(s.date) ? days : [s.date, ...days]).map((d) => <option key={d} value={d}>{day(d)}</option>)}</select>
      </label>
      {hasResult ? <p className="small">{T.FORMATS[s.format].name} · {HOLES[s.holes]} · {pointWord(s.points)} a match. <span className="muted">Fixed: a match has a result.</span></p> : <>
        <label className="field"><span>Format</span>
          <select value={s.format} onChange={(e) => { const f = e.target.value as T.Format; const n = T.FORMATS[f].perSide; set((x) => ({ ...x, format: f, matches: x.matches.map((m) => ({ ...m, sides: m.sides.map((side) => (side.length >= n ? side.slice(0, n) : [...side, ...Array(n - side.length).fill('')])) as [string[], string[]] })) })); }}>
            {(Object.keys(T.FORMATS) as T.Format[]).map((f) => <option key={f} value={f}>{T.FORMATS[f].name}</option>)}
          </select>
        </label>
        <p className="small muted" style={{ margin: '4px 0 0' }}>{T.FORMATS[s.format].about}</p>
        <div className="label" style={{ margin: '12px 0 6px' }}>Holes</div>
        <Seg label="Holes" value={s.holes} onChange={(v) => set((x) => ({ ...x, holes: v }))} options={[['all', '18'], ['front', 'Front 9'], ['back', 'Back 9']]} />
        <label className="field"><span>Each match is worth</span>
          <select value={s.points} onChange={(e) => set((x) => ({ ...x, points: Number(e.target.value) }))}>{[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{pointWord(n)}</option>)}</select>
        </label>
      </>}

      <div className="label" style={{ margin: '14px 0 4px' }}>Matches</div>
      {!s.matches.length && <p className="small muted">No matches yet.</p>}
      <ul className="list">
        {s.matches.map((m, n) => (
          <li key={m.id} style={{ padding: '8px 0' }}>
            {locked.has(m.id) ? <div className="small"><b>Match {n + 1}</b> · {sideNames(namer(plan, env), m.sides[0])} v {sideNames(namer(plan, env), m.sides[1])} <span className="muted">· has a result</span></div> : <>
              <div className="row" style={{ minHeight: 0, padding: 0 }}><b className="small grow">Match {n + 1}</b><button className="link" onClick={() => set((x) => ({ ...x, matches: x.matches.filter((y) => y.id !== m.id) }))}>Remove</button></div>
              {([0, 1] as const).map((k) => (
                <div key={k} style={{ display: 'grid', gridTemplateColumns: per === 2 ? '1fr 1fr' : '1fr', gap: 6, marginTop: 4 }}>
                  {m.sides[k].map((g, i) => {
                    const taken = busyIn(k, m.id);
                    return (
                      <select key={i} aria-label={`Match ${n + 1}, ${plan.teams[k].name} golfer ${i + 1}`} value={g} onChange={(e) => setSlot(m.id, k, i, e.target.value)} className={g ? 'pick' : 'pick has-problem'}>
                        <option value="">{plan.teams[k].name}: pick</option>
                        {plan.teams[k].players.filter((x) => x === g || (!taken.has(x) && !m.sides[k].includes(x))).map((x) => <option key={x} value={x}>{T.golferName(plan, x, env.name)}</option>)}
                      </select>
                    );
                  })}
                </div>
              ))}
            </>}
          </li>
        ))}
      </ul>
      <div className="row" style={{ gap: 12 }}>
        {s.matches.length < 12 && <button className="btn quiet" onClick={addMatch}>Add a match</button>}
        <div className="grow" />
        {!hasResult && <button className="link" style={{ color: 'var(--rust)' }} onClick={remove}>Remove session</button>}
      </div>
    </div>
  );
}

/**
 * Which golfer in a round each tournament guest is, suggested by name: the same name (ignoring case and spaces), or
 * else the only one with the same first name. Anything unclear is left for the member to pick.
 */
export function suggestPlaces(guests: Array<{ id: string; name: string }>, inRound: Array<{ id: string; name: string }>): Record<string, string> {
  const norm = (x: string) => x.trim().toLowerCase().replace(/\s+/g, ' ');
  const first = (x: string) => norm(x).split(' ')[0] ?? '';
  const out: Record<string, string> = {};
  const used = new Set<string>();
  for (const pass of [(a: string, b: string) => norm(a) === norm(b), (a: string, b: string) => first(a) === first(b)]) {
    for (const g of guests) {
      if (out[g.id]) continue;
      const hits = inRound.filter((x) => !used.has(x.id) && pass(g.name, x.name));
      if (hits.length === 1) { out[g.id] = hits[0]!.id; used.add(hits[0]!.id); }
    }
  }
  return out;
}

// ------------------------------------------------------------------ one tournament

/**
 * One tournament. opts (for a guest's link): no back arrow, refresh every few seconds, and something shown above the
 * score (the guest's own scorecards).
 */
export function TournamentDetail({ env, id, opts }: { env: TourEnv; id: string; opts?: { noBack?: boolean; refreshMs?: number; top?: React.ReactNode } }) {
  const [n, setN] = useState(0);
  const v = useLoad(() => env.tournaments.view(id), [env.tournaments, id, n]);
  const ledger = useLedger();
  const [entering, setEntering] = useState<{ s: T.Session; m: T.TMatch; fix: boolean } | null>(null);
  useEffect(() => {
    if (!opts?.refreshMs) return;
    const timer = setInterval(() => { if (document.visibilityState !== 'hidden') setN((x) => x + 1); }, opts.refreshMs);
    return () => clearInterval(timer);
  }, [opts?.refreshMs]);
  const guestPort = useMemo<GuestLinkPort | null>(() => {
    const tp = env.tournaments;
    return tp.guestLinks && tp.makeGuestLink && tp.stopGuestLink ? { list: () => tp.guestLinks!(id), make: (g) => tp.makeGuestLink!(id, g), stop: (g) => tp.stopGuestLink!(id, g) } : null;
  }, [env.tournaments, id]);
  const back = opts?.noBack ? undefined : `${env.base}/tournaments`;
  if (!v.data) return <main><Top back={back} title="Tournament" />{v.error ? <p className="problem" role="alert">{v.error}</p> : <p className="muted">Loading…</p>}</main>;
  const t = v.data.tournament;
  const nm = namer(t, env);
  const inIt = t.organizer === env.me || t.teams.some((x) => x.captain === env.me || x.players.includes(env.me));
  const sc = T.score(t);
  const organiser = t.organizer === env.me;
  const resultText = (m: T.TMatch) => (m.result!.winner === null ? 'Halved' : `${t.teams[m.result!.winner].name} win ${m.result!.label}`);
  return (
    <main>
      <Top back={back} title={t.name} />
      {opts?.top}
      <div className="card" aria-label="Team score">
        <div className="vs">
          <TeamScore env={env} t={t} k={0} units={sc.units[0]} won={sc.winner === 0} />
          <div className="small muted">v</div>
          <TeamScore env={env} t={t} k={1} units={sc.units[1]} won={sc.winner === 1} />
        </div>
        <p style={{ textAlign: 'center', margin: '8px 0 0' }}><b>{scoreLine(t)}</b></p>
        <p className="small muted" style={{ textAlign: 'center', margin: '4px 0 0' }}>{day(t.startDate)}{t.endDate !== t.startDate ? ` to ${day(t.endDate)}` : ''} · Organised by {organiser ? 'you' : env.name(t.organizer)}</p>
      </div>
      {organiser && <a className="btn quiet block" href={`${env.base}/tournaments/${t.id}/edit`}>Change teams, sessions or pairings</a>}
      {inIt && ledger && !opts?.noBack && <a className="btn quiet block" href={`#/home/money/tour/${t.id}`}>Costs and bets</a>}

      {!t.sessions.length && <Empty title="No sessions yet"><p className="small">{organiser ? 'Add sessions and pair the golfers with “Change teams, sessions or pairings”.' : 'The organiser has not added the sessions yet.'}</p></Empty>}
      {t.sessions.map((s) => {
        const won = [0, 1].map((k) => s.matches.reduce((a, m) => a + (!m.result ? 0 : m.result.winner === null ? s.points : m.result.winner === k ? s.points * 2 : 0), 0));
        return (
          <section key={s.id}>
            <h2 style={{ marginBottom: 2 }}>{s.name}</h2>
            <p className="small muted" style={{ marginTop: 0 }}>{day(s.date)} · {T.FORMATS[s.format].name} · {HOLES[s.holes]} · {pointWord(s.points)} a match{s.matches.some((m) => m.result) ? ` · ${t.teams[0].name} ${T.pts(won[0]!)}, ${t.teams[1].name} ${T.pts(won[1]!)}` : ''}</p>
            {!s.matches.length && <p className="small muted">Pairings to come.</p>}
            <ul className="list card" style={{ padding: '0 14px' }}>
              {s.matches.map((m) => (
                <li key={m.id} className="row" style={{ alignItems: 'flex-start', padding: '10px 0' }}>
                  <div className="grow">
                    <div style={{ fontWeight: m.result?.winner === 0 ? 700 : 400 }}>{sideNames(nm, m.sides[0])}</div>
                    <div className="small muted">v</div>
                    <div style={{ fontWeight: m.result?.winner === 1 ? 700 : 400 }}>{sideNames(nm, m.sides[1])}</div>
                  </div>
                  <div style={{ textAlign: 'right', maxWidth: '45%' }}>
                    {m.result ? <><div className="small"><b>{resultText(m)}</b></div>{m.result.by === 'round' && <div className="small muted">From the round</div>}{organiser && <button className="link" onClick={() => setEntering({ s, m, fix: true })}>Correct</button>}</>
                      : <>{m.roundId && <div className="small" aria-live="polite">{v.data!.live?.[m.id]?.headline ?? 'Scored from a round'}</div>}
                        {!m.roundId && T.canRecord(t, m, env.me) && (!T.FROM_ROUND[s.format] || m.sides.flat().includes(env.me)) && <a className="btn primary" style={{ marginBottom: 6 }} href={T.FROM_ROUND[s.format] ? `#/play/new/tour/${t.id}/${m.id}` : `${env.base}/tournaments/${t.id}/card/${m.id}`}>{T.FROM_ROUND[s.format] ? 'Play it' : m.card?.length ? 'Match card' : 'Score it here'}</a>}
                        {T.canRecord(t, m, env.me) ? <button className="btn quiet" onClick={() => setEntering({ s, m, fix: false })}>{m.roundId ? 'Round or result' : 'Enter result'}</button>
                          : !m.roundId && <span className="small muted">To play</span>}</>}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        );
      })}

      {guestPort && inIt && t.guests?.length ? <GuestLinkList key={t.id} port={guestPort} guests={t.guests} canStopAll={t.organizer === env.me} url={tourGuestUrl} title="Guests' links"
        what={`your link for ${t.name}: follow the whole tournament and enter your own scores`}
        about="A guest sees the whole tournament and enters only their own scores, in the round their match is scored from. No sign-in. Links stop working 30 days after the tournament's last round." /> : null}

      {t.history.length > 1 && <details style={{ marginTop: 16 }}><summary className="small">Changes ({t.history.length - 1})</summary>
        <ul className="list">{[...t.history].reverse().map((h, i) => <li key={i} className="small" style={{ padding: '6px 0' }}>{new Date(h.at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} · {env.name(h.by)}: {h.what}</li>)}</ul>
      </details>}

      {entering && <ResultSheet env={env} t={t} s={entering.s} m={entering.m} fix={entering.fix} onClose={() => setEntering(null)} onSaved={() => { setEntering(null); setN((x) => x + 1); }} />}
    </main>
  );
}

function TeamScore({ env, t, k, units, won }: { env: TourEnv; t: T.Tournament; k: 0 | 1; units: number; won: boolean }) {
  const team = t.teams[k];
  return (
    <div style={{ textAlign: 'center', flex: 1, minWidth: 0 }}>
      <div className="title" style={{ overflowWrap: 'anywhere' }}>{team.name}</div>
      <div className="big" style={{ color: won ? 'var(--green)' : undefined }}>{T.pts(units)}</div>
      {team.captain && <div className="small muted">Captain {env.name(team.captain)}</div>}
    </div>
  );
}

function ResultSheet({ env, t, s, m, fix, onClose, onSaved }: { env: TourEnv; t: T.Tournament; s: T.Session; m: T.TMatch; fix: boolean; onClose: () => void; onSaved: () => void }) {
  const options = T.margins(T.holesOf(s));
  const [winner, setWinner] = useState<'0' | '1' | 'h' | ''>(m.result ? (m.result.winner === null ? 'h' : (String(m.result.winner) as '0' | '1')) : '');
  const [label, setLabel] = useState(m.result && m.result.winner !== null ? m.result.label : '');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const outcome: Outcome | null = winner === 'h' ? { winner: null, label: 'Halved' } : winner && label ? { winner: Number(winner) as 0 | 1, label } : null;
  const run = async (o: Outcome | null) => {
    setBusy(true); setMsg(null);
    try { if (fix) await env.tournaments.correct(t.id, m.id, o, reason); else await env.tournaments.result(t.id, m.id, o!); onSaved(); }
    catch (e) { setMsg(err(e)); setBusy(false); }
  };
  return (
    <Sheet title={fix ? 'Correct the result' : 'Enter the result'} onClose={onClose}>
      <p className="small" style={{ marginTop: 0 }}>{s.name} · {sideNames(namer(t, env), m.sides[0])} v {sideNames(namer(t, env), m.sides[1])}</p>
      <div className="label" style={{ margin: '10px 0 6px' }}>Who won?</div>
      <Seg label="Who won" value={winner} onChange={(v) => { setWinner(v); if (v === 'h') setLabel(''); }} options={[['0', t.teams[0].name], ['h', 'Halved'], ['1', t.teams[1].name]]} />
      {(winner === '0' || winner === '1') && <label className="field"><span>By how much</span>
        <select value={label} onChange={(e) => setLabel(e.target.value)}>
          <option value="">Pick the score</option>
          {options.map((o) => <option key={o} value={o}>{o}</option>)}
        </select>
      </label>}
      <p className="small muted">“3 &amp; 2” means three holes up with two to play. “1 up” means it went to the last hole.</p>
      {fix && <label className="field"><span>Why (kept with the tournament)</span><input value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} placeholder="Card checked after the round" /></label>}
      {msg && <p className="problem" role="alert">{msg}</p>}
      <button className="btn primary block" style={{ marginTop: 12 }} disabled={busy || !outcome || (fix && !reason.trim())} onClick={() => run(outcome)}>{busy ? 'Saving…' : 'Save the result'}</button>
      {fix && <button className="btn danger block" style={{ marginTop: 8 }} disabled={busy || !reason.trim()} onClick={() => run(null)}>Clear the result</button>}
      {!fix && <p className="small muted">Once saved, only the organiser can change it.</p>}
      {!fix && T.FROM_ROUND[s.format] && <FromRound env={env} t={t} s={s} m={m} onSaved={onSaved} />}
    </Sheet>
  );
}

/**
 * Score the match from the golfers' own round: the server works out the result once the match is decided and shows
 * how it stands meanwhile. Offered for singles and four-ball (each golfer plays their own ball).
 */
function FromRound({ env, t, s, m, onSaved }: { env: TourEnv; t: T.Tournament; s: T.Session; m: T.TMatch; onSaved: () => void }) {
  const rounds = useLoad(() => (env.rounds ? env.rounds() : Promise.resolve([])), [env]);
  const [pick, setPick] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const holes = T.holesOf(s);
  const fits = (rounds.data ?? []).filter((r) => r.status !== 'abandoned' && r.holes === holes && r.players.length >= m.sides.flat().length);
  const sameDay = fits.filter((r) => r.playDate === s.date);
  const shown = (sameDay.length ? sameDay : fits).slice(0, 10);
  // Guests in the match: which golfer in the round each one is (a guest in the round). Suggested by name.
  const guestsIn = m.sides.flat().filter(T.isGuestId);
  const full = useLoad(async () => (pick && guestsIn.length && env.round ? env.round(pick) : null), [pick]);
  const inRound = (full.data?.participants ?? []).filter((x) => x.kind === 'guest');
  const [places, setPlaces] = useState<Record<string, string>>({});
  useEffect(() => { setPlaces(suggestPlaces(guestsIn.map((g) => ({ id: g, name: T.golferName(t, g, env.name) })), inRound)); }, [full.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const placed = guestsIn.every((g) => places[g]) && new Set(guestsIn.map((g) => places[g])).size === guestsIn.length;
  const run = async (roundId: string | null) => {
    setBusy(true); setMsg(null);
    try { await env.tournaments.link(t.id, m.id, roundId, roundId && guestsIn.length ? Object.fromEntries(guestsIn.map((g) => [g, places[g]!])) : undefined); onSaved(); } catch (e) { setMsg(err(e)); setBusy(false); }
  };
  return (
    <div style={{ marginTop: 18 }}>
      <div className="label" style={{ marginBottom: 6 }}>Or score it from your round</div>
      <p className="small muted" style={{ marginTop: 0 }}>Everyone in the match plays in one round in the app. The result is worked out from it ({T.allowanceOf(s)}% handicap allowance) as soon as the match is decided.</p>
      {m.roundId ? <button className="btn quiet block" disabled={busy} onClick={() => run(null)}>Stop scoring from the round</button> : <>
        {rounds.data && !shown.length && <p className="small">No round of {holes} holes yet. Start the round in Play with everyone in the match, then come back.</p>}
        {shown.length > 0 && <label className="field" style={{ marginTop: 0 }}><span>Your round</span>
          <select value={pick} onChange={(e) => setPick(e.target.value)}>
            <option value="">Pick the round</option>
            {shown.map((r) => <option key={r.id} value={r.id}>{day(r.playDate)} · {r.courseName} · {r.players.join(', ')}</option>)}
          </select>
        </label>}
        {pick && guestsIn.length > 0 && !env.round && <p className="small">This match has a guest. Enter its result by hand.</p>}
        {pick && guestsIn.length > 0 && full.data && guestsIn.map((g) => (
          <label key={g} className="field"><span>Who is {T.golferName(t, g, env.name)} in this round?</span>
            <select value={places[g] ?? ''} onChange={(e) => setPlaces((o) => ({ ...o, [g]: e.target.value }))}>
              <option value="">Pick the guest</option>
              {inRound.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </select>
          </label>
        ))}
        {pick && guestsIn.length > 0 && full.data && !inRound.length && <p className="small">That round has no guests. Add the guest when you start the round.</p>}
        <button className="btn block" style={{ marginTop: 8 }} disabled={busy || !pick || (guestsIn.length > 0 && !placed)} onClick={() => run(pick)}>{busy ? 'Saving…' : 'Score from this round'}</button>
      </>}
      {msg && <p className="problem" role="alert">{msg}</p>}
    </div>
  );
}

// ------------------------------------------------------------------ match card

/**
 * The match card for one ball per pair (foursomes, scramble): who won each hole, in order, kept in the tournament.
 * The match result goes in by itself once it is decided. Anyone who may enter the match's result may mark it.
 */
export function MatchCard({ env, id, matchId }: { env: TourEnv; id: string; matchId: string }) {
  const [view, setView] = useState<Awaited<ReturnType<TournamentPort['view']>> | null>(null);
  const v = useLoad(() => env.tournaments.view(id), [env.tournaments, id]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const data = view ?? v.data;
  const back = `${env.base}/tournaments/${id}`;
  if (!data) return <main><Top back={back} title="Match card" />{v.error ? <p className="problem" role="alert">{v.error}</p> : <p className="muted">Loading…</p>}</main>;
  const t = data.tournament;
  const s = t.sessions.find((x) => x.matches.some((m) => m.id === matchId));
  const m = s?.matches.find((x) => x.id === matchId);
  if (!s || !m) return <main><Top back={back} title="Match card" /><p>This match is no longer in the tournament.</p></main>;
  const nm = namer(t, env);
  const card = m.card ?? [];
  const st = T.cardState(s, card);
  const can = T.canRecord(t, m, env.me) && !m.result && !m.roundId;
  const team = (k: 0 | 1) => t.teams[k].name;
  const status = st.decided ? (st.decided.winner === 'halve' ? 'Halved' : `${team(st.decided.winner === 'A' ? 0 : 1)} win ${st.decided.label}`)
    : st.played === 0 ? 'Not started' : st.lead === 0 ? `All square after ${st.played}` : `${team(st.lead > 0 ? 0 : 1)} ${Math.abs(st.lead)} up after ${st.played}`;
  const mark = async (hole: number, won: T.CardHole | null) => {
    setBusy(true); setMsg(null);
    try { setView(await env.tournaments.card(t.id, m.id, hole, won)); } catch (e) { setMsg(err(e)); }
    setBusy(false);
  };
  const next = card.length + 1;
  return (
    <main>
      <Top back={back} title="Match card" ctx={`${t.name} · ${s.name}`} />
      <div className="card">
        <div className="small muted">{T.FORMATS[s.format].name} · {HOLES[s.holes]} · one ball a side</div>
        <div style={{ marginTop: 6 }}><b>{team(0)}</b>: {sideNames(nm, m.sides[0])}</div>
        <div><b>{team(1)}</b>: {sideNames(nm, m.sides[1])}</div>
        <p style={{ margin: '10px 0 0', fontSize: 20 }} aria-live="polite"><b>{m.result ? (m.result.winner === null ? 'Halved' : `${team(m.result.winner)} win ${m.result.label}`) : status}</b></p>
      </div>
      {msg && <p className="problem" role="alert">{msg}</p>}
      {can && !st.decided && next <= T.holesOf(s) && (
        <div className="card">
          <div className="label">Hole {T.cardHoleNumber(s, next - 1)}</div>
          <div className="btns">
            <button className="btn primary" style={{ flex: 1 }} disabled={busy} onClick={() => mark(next, 0)}>{team(0)}</button>
            <button className="btn quiet" style={{ flex: 1 }} disabled={busy} onClick={() => mark(next, 'h')}>Halved</button>
            <button className="btn primary" style={{ flex: 1 }} disabled={busy} onClick={() => mark(next, 1)}>{team(1)}</button>
          </div>
        </div>
      )}
      {!can && !m.result && <p className="small muted">{m.roundId ? 'This match is scored from a round.' : 'Only the golfers in this match, their captains and the organiser can mark the card.'}</p>}
      {card.length > 0 && <>
        <h2>Holes</h2>
        <ul className="list card" style={{ padding: '0 14px' }}>
          {st.steps.map((x, i) => (
            <li key={x.key} className="row" style={{ padding: '8px 0' }}>
              <div className="grow"><span className="num">Hole {T.cardHoleNumber(s, i)}</span> · {x.winner === 'halve' ? 'Halved' : team(x.winner === 'A' ? 0 : 1)}</div>
              <span className="small muted num">{x.lead === 0 ? 'AS' : `${x.lead > 0 ? team(0) : team(1)} ${Math.abs(x.lead)} up`}</span>
            </li>
          ))}
        </ul>
        {can && <button className="link" disabled={busy} onClick={() => mark(card.length, null)}>Undo hole {T.cardHoleNumber(s, card.length - 1)}</button>}
      </>}
      {m.result && <a className="btn quiet block" href={back}>Back to the tournament</a>}
    </main>
  );
}
