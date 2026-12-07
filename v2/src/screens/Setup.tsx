// Round setup as one short progressive page: course, players, games, review. The draft stays on this phone until Tee off.
import { useEffect, useMemo, useState } from 'react';
import { localZone, newId, nowIso, today, useApi, useLoad } from '../app/backend';
import { go } from '../app/router';
import { GameSheet, type NewGame } from '../components/GameSheet';
import { Seg, Sheet, Top } from '../components/ui';
import { CourseSelector, useCourseHistory } from '../components/CourseSelector';
import { preferredTee } from '../domain/courses/selector';
import type { PlayPlan } from '../domain/competition/planned';
import type { Schedule } from '../app/schedule';
import type { Course, RoundListItem } from '../data/backend';
import { RoundMenu } from './PlayHome';
import { formatById } from '../domain/games/registry';
import { courseHandicap, indexLabel, isIndex, ratingFor } from '../domain/golf/handicap';
import { applyParChoices, selectScope, type Scope } from '../domain/golf/layout';
import type { LayoutSnapshot } from '../domain/golf/types';
import { checkDraft, type RoundDraft } from '../domain/round/round';
import { ghostCourseHandicap, ghostLabel, type GhostSource, type LiveCard } from '../domain/ghost/ghost';
import { GhostSheet } from '../components/GhostSheet';
import { FLAGS } from '../app/flags';

interface DraftPlayer { id: string; kind: 'member' | 'guest' | 'ghost'; name: string; memberId: string | null; index: number | null; ghost?: GhostSource; /** a golfer from a scheduled match */ ref?: string }
interface Draft { id: string; courseId: string | null; teeId: string | null; scope: Scope; playDate: string; players: DraftPlayer[]; games: Array<NewGame & { id: string }>; parChoices: Record<string, number>; /** the scheduled match's own game */ planGameId?: string }

/** The setup in progress is kept per member, so a second account on this phone never sees it. Cleared on sign-out. */
export const SETUP_KEY = 'press2.setup';
const keyFor = (memberId: string, plan?: string) => `${SETUP_KEY}:${memberId}${plan ? `:${plan}` : ''}`;
const load = (memberId: string, plan?: string): Draft | null => { try { const s = localStorage.getItem(keyFor(memberId, plan)); return s ? (JSON.parse(s) as Draft) : null; } catch { return null; } };
const save = (memberId: string, d: Draft | null, plan?: string) => { try { if (d) localStorage.setItem(keyFor(memberId, plan), JSON.stringify(d)); else localStorage.removeItem(keyFor(memberId, plan)); } catch { /* private mode: draft lives in memory */ } };
/** Remove every saved setup on this phone (sign-out). */
/** On sign-out: saved round setups, and AI readings kept on this phone (src/components/AiReadings.tsx). */
export function clearSetups() {
  try { for (const k of Object.keys(localStorage)) if (k === SETUP_KEY || k.startsWith(`${SETUP_KEY}:`) || k.startsWith('press2.ai:')) localStorage.removeItem(k); } catch { /* nothing kept */ }
}

export const layoutOf = (c: Course, teeId: string): LayoutSnapshot => {
  const t = c.tees.find((x) => x.tee.teeId === teeId) ?? c.tees[0]!;
  return { layoutId: t.layoutId ?? `${c.id}:${t.tee.teeId}`, version: 1, courseName: c.name, holes: t.holes, tee: t.unrated ? null : t.tee };
};

/** A new draft for a scheduled match: its golfers (you first), its holes, its game; the course is yours to pick. */
function draftFromPlan(plan: PlayPlan, me: { id: string; name: string; index: number | null }): Draft {
  return {
    id: newId(), courseId: null, teeId: null, scope: plan.scope, playDate: today(), games: [], parChoices: {}, planGameId: plan.game ? newId() : undefined,
    players: plan.golfers.map((g) => (g.ref === me.id ? { id: newId(), kind: 'member', name: me.name, memberId: me.id, index: me.index, ref: g.ref }
      : { id: newId(), kind: g.kind, name: g.name, memberId: g.kind === 'member' ? g.ref : null, index: null, ref: g.ref })),
  };
}

export function Setup({ plan, schedule, initialCourseId }: { plan?: PlayPlan; schedule?: Schedule; initialCourseId?: string } = {}) {
  const { api, me } = useApi();
  const pk = plan?.key;
  // A draft kept from another day: today's date, and my handicap index as it is now (not as it was when the draft was saved).
  const fresh = (x: Draft | null): Draft | null => x && {
    ...x, playDate: x.playDate < today() ? today() : x.playDate,
    players: x.players.map((p) => (p.kind === 'member' && p.memberId === me.id ? { ...p, index: me.index } : p)),
  };
  const courses = useLoad(() => api.courses(), []);
  const [d, setD] = useState<Draft>(() => fresh(load(me.id, pk)) ?? (plan ? draftFromPlan(plan, me) : null) ?? { id: newId(), courseId: null, teeId: null, scope: 'all', playDate: today(), players: [{ id: newId(), kind: 'member', name: me.name, memberId: me.id, index: me.index }], games: [], parChoices: {} });
  const courseHistory = useCourseHistory();
  const [prefilled, setPrefilled] = useState(false);
  useEffect(() => {
    if (!initialCourseId || plan || prefilled || !courses.data || courseHistory.loading) return;
    const c = courses.data.find(x => x.id === initialCourseId && x.tees.length > 0);
    if (c) setD(x => ({ ...x, courseId: c.id, teeId: x.courseId === c.id && c.tees.some(t => t.tee.teeId === x.teeId) ? x.teeId : preferredTee(c, courseHistory.data ?? [], today()), parChoices: x.courseId === c.id ? x.parChoices : {} }));
    setPrefilled(true);
  }, [initialCourseId, plan, prefilled, courses.data, courseHistory.loading, courseHistory.data]);
  const [guest, setGuest] = useState<{ name: string; index: string } | null>(null);
  const [ghosting, setGhosting] = useState(false);
  const [guestErr, setGuestErr] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => save(me.id, d, pk), [d, me.id, pk]);
  // Club members, to add to the round, and for the handicap index of a scheduled match's golfers.
  const members = useLoad(async () => (api.members ? await api.members() : null), [api]);
  useEffect(() => {
    const ms = members.data;
    if (!ms) return;
    setD((x) => (x.players.some((p) => p.kind === 'member' && p.memberId !== me.id && p.index === null && ms.some((m) => m.id === p.memberId && m.index !== null))
      ? { ...x, players: x.players.map((p) => (p.kind === 'member' && p.memberId !== me.id && p.index === null ? { ...p, index: ms.find((m) => m.id === p.memberId)?.index ?? null } : p)) } : x));
  }, [members.data, me.id]);
  // The course and tees the terms fix, once the library has loaded.
  useEffect(() => {
    if (!plan?.layoutId || !courses.data) return;
    const c = courses.data.find((x) => x.tees.some((t) => t.layoutId === plan.layoutId));
    const t = c?.tees.find((x) => x.layoutId === plan.layoutId);
    if (c && t) setD((x) => (x.courseId === c.id && x.teeId === t.tee.teeId ? x : { ...x, courseId: c.id, teeId: t.tee.teeId, parChoices: {} }));
  }, [plan?.layoutId, courses.data]);
  const [adding2, setAdding2] = useState(false);
  const [editGuest, setEditGuest] = useState<string | null>(null);
  const [started, setStarted] = useState<{ id: string; problem: string } | null>(null);
  // One round at a time: a round you keep score for that is still going has to be finished or deleted first.
  const [goingTick, setGoingTick] = useState(0);
  const [goingMenu, setGoingMenu] = useState<RoundListItem | null>(null);
  const going = useLoad(async () => {
    const list = (await api.rounds()).filter((r) => r.status === 'in_progress');
    const full = await Promise.all(list.map((x) => api.round(x.id).catch(() => null)));
    return list.map((item, i) => ({ item, mine: full[i]?.createdBy === me.id }));
  }, [goingTick]);
  const blocking = (going.data ?? []).filter((x) => x.mine);
  const up = (p: Partial<Draft>) => setD((s) => ({ ...s, ...p }));

  const course = courses.data?.find((c) => c.id === d.courseId) ?? null;
  const layout = course ? layoutOf(course, d.teeId ?? course.tees[0]!.tee.teeId) : null;
  const holes = layout ? selectScope(layout.holes, layout.holes.length === 9 ? 'all' : d.scope) : [];
  const slash = holes.filter((h) => h.altPar);
  const played = (() => { try { return applyParChoices(holes, d.parChoices).holes; } catch { return holes; } })();
  const rated = ratingFor(layout?.tee ?? null, played); // a tee rated both ways follows the par of its two-way hole
  const twoWayOpen = !!layout?.tee?.long && slash.some((h) => d.parChoices[h.id] == null);
  // Loaded each time the sheet opens, and cleared when it closes, so the sheet never opens on an old or empty list.
  const ghostPool = useLoad(async () => (ghosting && api.ghostPool ? api.ghostPool() : null), [ghosting]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const live: LiveCard | null = useMemo(() => (layout && course ? { layoutId: layout.layoutId, courseId: course.id, holes: played, tee: layout.tee } : null), [layout?.layoutId, course?.id, JSON.stringify(played)]);

  // The scheduled match's game: the same players by their places in this round, over this round's holes.
  const pidOfRef = (ref: string) => d.players.find((p) => p.ref === ref)?.id;
  const planGame = plan?.game && d.planGameId && layout ? {
    id: d.planGameId, formatId: plan.game.formatId, holeIds: holes.map((h) => h.id),
    playerIds: plan.game.sides.flat().map((r) => pidOfRef(r)).filter((x): x is string => !!x),
    settings: plan.game.formatId === 'fourball'
      ? { allowancePct: plan.game.allowancePct, net: true, teams: plan.game.sides.map((side) => side.map((r) => pidOfRef(r) ?? '')) }
      : { allowancePct: plan.game.allowancePct, net: true },
  } : null;

  const roundDraft: RoundDraft | null = layout && {
    id: d.id, createdBy: me.id, createdAt: nowIso(), playDate: d.playDate, timeZone: localZone(), layout,
    scope: layout.holes.length === 9 ? 'all' : d.scope, parChoices: d.parChoices,
    players: d.players.map((p) => ({ id: p.id, kind: p.kind, name: p.name, memberId: p.memberId, index: p.index, ...(p.ghost ? { ghost: p.ghost } : {}) })),
    games: [...(planGame ? [planGame] : []), ...d.games].map((g) => ({ id: g.id, formatId: g.formatId, settings: g.settings, playerIds: g.playerIds, holeIds: g.holeIds })),
  };
  const problems = useMemo(() => (roundDraft ? checkDraft(roundDraft) : [{ field: 'course', message: 'Pick a course.' }]), [JSON.stringify(roundDraft && { ...roundDraft, createdAt: '' })]); // eslint-disable-line react-hooks/exhaustive-deps
  const probs = (f: string) => problems.filter((p) => p.field === f);

  const ch = (index: number | null) => courseHandicap({ index, tee: rated, holesPlayed: holes.length === 9 ? 9 : 18 });
  /** A player's course handicap here; a ghost from other tees or another course gets its own (ghostCourseHandicap). */
  const chOf = (p: DraftPlayer) => {
    if (!p.ghost) return ch(p.index);
    const c = layout ? ghostCourseHandicap(p.ghost, p.index, layout.tee, played) : null;
    return c == null ? null : c + (p.ghost.strokes ?? 0);
  };
  const gamePlayers = d.players.map((p) => ({ id: p.id, name: p.name, kind: p.kind, courseHandicap: chOf(p) }));

  const addGuest = () => {
    if (!guest) return;
    const name = guest.name.trim();
    if (!name) { setGuestErr('A guest needs a name.'); return; }
    let index: number | null = null;
    if (guest.index.trim()) {
      const raw = guest.index.trim();
      const n = raw.startsWith('+') ? -Number(raw.slice(1)) : Number(raw);
      if (!isIndex(n)) { setGuestErr('A handicap index is a number like 12.4, or +1.5 for a plus handicap.'); return; }
      index = Math.round(n * 10) / 10;
    }
    if (editGuest) up({ players: d.players.map((p) => (p.id === editGuest ? { ...p, name: p.ref ? p.name : name.slice(0, 40), index } : p)) });
    else up({ players: [...d.players, { id: newId(), kind: 'guest', name: name.slice(0, 40), memberId: null, index }] });
    setGuest(null); setGuestErr(null); setEditGuest(null);
  };

  const teeOff = async () => {
    if (!roundDraft || problems.length || blocking.length) return;
    setBusy(true); setErr(null);
    try {
      const r = await api.startRound({ ...roundDraft, createdAt: nowIso() });
      save(me.id, null, pk);
      if (plan && schedule) {
        try { await schedule.started(plan, r.id, Object.fromEntries(d.players.filter((p) => p.ref).map((p) => [p.ref!, p.id]))); }
        catch (e) { setStarted({ id: r.id, problem: (e as Error).message }); setBusy(false); return; }
      }
      go(`/play/round/${r.id}/hole`, true);
    } catch (e) { setErr((e as Error).message); setBusy(false); }
  };


  return (
    <main>
      <Top back="#/play" title={plan ? 'Play your match' : 'New round'} ctx={plan?.title} right={<button className="link" onClick={() => { save(me.id, null, pk); go('/play'); }}>Discard</button>} />
      {plan && <div className="card"><div className="label">{plan.source.kind === 'tour' ? 'Tournament match' : 'Challenge, played together'}</div><div className="title">{plan.detail}</div>
        <p className="small muted" style={{ marginBottom: 0 }}>{plan.layoutId ? 'The course and tees are set by the terms. ' : 'Pick the course and tees. '}When you tee off, this round {plan.source.kind === 'tour' ? 'scores the match: the result goes to the tournament when it is decided' : 'counts for the challenge for both of you'}.</p></div>}
      {started && <div className="card" role="alert" style={{ borderColor: 'var(--rust)' }}><div className="label">The round has started</div>
        <p className="small">It could not be linked to the {plan?.source.kind === 'tour' ? 'tournament match' : 'challenge'}: {started.problem}</p>
        <a className="btn primary" href={`#/play/round/${started.id}/hole`}>Open the round</a></div>}

      {(going.data ?? []).map(({ item, mine }) => (
        <div key={item.id} className="card" style={{ borderColor: mine ? 'var(--rust)' : 'var(--rule)' }} role={mine ? 'alert' : undefined}>
          <div className="label">{mine ? 'You have a round going' : 'A round you are in is going'}</div>
          <div className="title">{item.courseName}</div>
          <div className="small muted">{item.players.join(', ')} · {item.scored} of {item.holes} holes</div>
          <div className="btns" style={{ marginTop: 8 }}>
            <a className="btn primary" href={`#/play/round/${item.id}`}>Open it</a>
            {mine && <button className="btn danger" onClick={() => setGoingMenu(item)}>Delete it</button>}
          </div>
          {mine ? <p className="small muted" style={{ marginBottom: 0 }}>Finish it or delete it before starting another.</p>
            : <p className="small muted" style={{ marginBottom: 0 }}>Someone else keeps score on it, so it does not stop you starting a round.</p>}
        </div>
      ))}
      {goingMenu && <RoundMenu item={goingMenu} onClose={() => setGoingMenu(null)} onDeleted={() => { setGoingMenu(null); setGoingTick((n) => n + 1); }} />}

      <h2>Course</h2>
      {!course ? (
        <>
          {plan?.layoutId ? <p className="small muted">{courses.error ?? (courses.loading ? "Loading the course and tees fixed by the match terms…" : "The course and tees fixed by this match are not available. Return to Play and check the match terms.")}</p> :
            <CourseSelector key={me.id} courses={courses.data ?? []} history={courseHistory.data ?? []} loading={courses.loading} error={courses.error} selectableOnly onSelect={(c, teeId) => up({ courseId: c.id, teeId, parChoices: {} })} />}
        </>
      ) : (
        <div className={`card${probs('course').length ? ' has-problem' : ''}`}>
          <div className="row" style={{ minHeight: 0, padding: 0 }}><div className="grow title">{course.name}</div>{!plan?.layoutId && <button className="link" onClick={() => up({ courseId: null, parChoices: {} })}>Change</button>}</div>
          {!plan?.layoutId && course.tees.length > 1 && <><div className="label" style={{ margin: '10px 0 6px' }}>Tees</div><Seg label="Tees" value={d.teeId ?? course.tees[0]!.tee.teeId} onChange={(v) => { if (!plan?.layoutId) up({ teeId: v }); }} options={course.tees.map((t) => [t.tee.teeId, t.tee.name])} /></>}
          {layout && <p className="small muted num" style={{ margin: '8px 0' }}>{!layout.tee || !rated ? 'No rating: handicaps will not apply.'
            : twoWayOpen && layout.tee.long ? `${layout.tee.name}: rating ${layout.tee.rating.toFixed(1)}, slope ${layout.tee.slope} as a par ${layout.tee.par}; ${layout.tee.long.rating.toFixed(1)}, slope ${layout.tee.long.slope} as a par ${layout.tee.long.par}`
            : `${layout.tee.name}: rating ${rated.rating.toFixed(1)}, slope ${rated.slope}, par ${rated.par}`}</p>}
          {layout?.holes.length === 18 && <><div className="label" style={{ margin: '10px 0 6px' }}>Holes</div><Seg label="Holes" value={d.scope} onChange={(v) => up({ scope: v, parChoices: {} })} options={[['all', 'All 18'], ['front', 'Front 9'], ['back', 'Back 9']]} /></>}
          {slash.map((h) => (
            <div key={h.id} style={{ marginTop: 10 }}>
              <div className="label" style={{ marginBottom: 6 }}>Hole {h.number} plays as</div>
              <Seg label={`Hole ${h.number} par`} value={String(d.parChoices[h.id] ?? 'unknown')} onChange={(v) => { const pc = { ...d.parChoices }; if (v === 'unknown') delete pc[h.id]; else pc[h.id] = Number(v); up({ parChoices: pc }); }}
                options={layout?.tee?.long ? [[String(h.par), `Par ${h.par}`], [String(h.altPar), `Par ${h.altPar}`]] : [[String(h.par), `Par ${h.par}`], [String(h.altPar), `Par ${h.altPar}`], ['unknown', 'Don’t know']]} />
              {layout?.tee?.long && <p className="small muted" style={{ margin: '6px 0 0' }}>Check the sign at the course. It changes the rating, so the handicaps follow it.</p>}
            </div>
          ))}
          <label className="field"><span>Date</span><input type="date" value={d.playDate} onChange={(e) => up({ playDate: e.target.value })} /></label>
        </div>
      )}
      {probs('course').map((p) => <p key={p.message} className="problem">{p.message}</p>)}

      <h2>Players</h2>
      <ul className={`list card${probs('players').length ? ' has-problem' : ''}`} style={{ padding: '0 14px' }}>
        {d.players.map((p) => (
          <li key={p.id} className="row">
            <div className="grow"><div className="title">{p.name}</div><div className="small muted num">{p.kind === 'guest' ? 'Guest · ' : p.kind === 'ghost' ? (p.ghost?.sim ? 'Made-up golfer · ' : 'Ghost · ') : ''}{p.ghost?.course ? `${p.ghost.course} · ` : ''}{p.index === null ? 'No handicap' : `Index ${indexLabel(p.index)}`}{layout && chOf(p) !== null ? ` · plays off ${chOf(p)}` : ''}</div></div>
            {p.kind === 'guest' && <button className="link" onClick={() => { setEditGuest(p.id); setGuest({ name: p.name, index: p.index === null ? '' : p.index < 0 ? `+${-p.index}` : String(p.index) }); }}>Change</button>}
            {p.memberId !== me.id && !p.ref && <button className="link" onClick={() => up({ players: d.players.filter((x) => x.id !== p.id), games: d.games.filter((g) => !g.playerIds.includes(p.id)) })}>Remove</button>}
          </li>
        ))}
      </ul>
      {probs('players').map((p) => <p key={p.message} className="problem">{p.message}</p>)}
      {guest ? (
        <div className="card">
          <label className="field"><span>Guest’s name</span><input value={guest.name} disabled={!!d.players.find((p) => p.id === editGuest)?.ref} onChange={(e) => setGuest({ ...guest, name: e.target.value })} maxLength={40} /></label>
          <label className="field"><span>Handicap index (optional)</span><input value={guest.index} inputMode="decimal" placeholder="e.g. 12.4" onChange={(e) => setGuest({ ...guest, index: e.target.value })} /></label>
          {guestErr && <p className="problem">{guestErr}</p>}
          <div className="btns"><button className="btn primary" onClick={addGuest}>{editGuest ? 'Save' : 'Add guest'}</button><button className="btn quiet" onClick={() => { setGuest(null); setGuestErr(null); setEditGuest(null); }}>Cancel</button></div>
          <p className="small muted">A guest is only on this round. No email, no account.</p>
        </div>
      ) : d.players.length < 8 && <div className="btns">
        {members.data && members.data.some((m) => !d.players.some((p) => p.memberId === m.id)) && <button className="btn quiet" onClick={() => setAdding2(true)}>Add a club member</button>}
        <button className="btn quiet" onClick={() => setGuest({ name: '', index: '' })}>Add a guest</button>
        {(FLAGS.ghostPlay || import.meta.env.DEV) && api.ghostPool && <button className="btn quiet" disabled={!layout} onClick={() => setGhosting(true)}>Add a ghost</button>}
      </div>}
      {ghosting && !ghostPool.data && !ghostPool.error && <p className="small muted" role="status">Finding your rounds…</p>}
      {ghosting && live && ghostPool.data && <GhostSheet pool={ghostPool.data} me={me.id} myIndex={me.index} live={live} seed={d.id} playDate={d.playDate} onClose={() => setGhosting(false)}
        onAdd={(g) => { up({ players: [...d.players, { id: newId(), kind: 'ghost', name: !g.sim && g.ownerId === me.id ? `You · ${ghostLabel(g).split(' · ')[1]}` : ghostLabel(g), memberId: null, index: g.indexAtPlay, ghost: g }] }); setGhosting(false); }} />}
      {ghosting && ghostPool.error && <p className="problem">{ghostPool.error}</p>}

      {adding2 && members.data && (
        <Sheet title="Add a club member" onClose={() => setAdding2(false)}>
          <ul className="list">{members.data.filter((m) => !d.players.some((p) => p.memberId === m.id)).map((m) => (
            <li key={m.id}><button className="row" style={{ width: '100%', border: 0, background: 'none', textAlign: 'left' }} onClick={() => { up({ players: [...d.players, { id: newId(), kind: 'member', name: m.name, memberId: m.id, index: m.index }] }); setAdding2(false); }}>
              <div className="grow"><div className="title">{m.name}</div><div className="small muted num">{m.index === null ? 'No handicap' : `Index ${indexLabel(m.index)}`}</div></div><span aria-hidden="true">+</span>
            </button></li>))}</ul>
          <p className="small muted">The round shows on their phone too, and counts in their own rounds.</p>
        </Sheet>
      )}

      <h2>Games <span className="small muted">(optional)</span></h2>
      {planGame && <div className="card row" style={{ padding: '8px 14px' }}><div className="grow"><div className="title">{formatById(planGame.formatId)?.name}</div><div className="small muted">The match · {plan!.game!.allowancePct}% handicaps</div></div></div>}
      {d.games.map((g) => (
        <div key={g.id} className="card row" style={{ padding: '8px 14px' }}>
          <div className="grow"><div className="title">{formatById(g.formatId)?.name}</div><div className="small muted">{g.playerIds.map((id) => d.players.find((p) => p.id === id)?.name).join(', ')}</div></div>
          <button className="link" onClick={() => up({ games: d.games.filter((x) => x.id !== g.id) })}>Remove</button>
        </div>
      ))}
      {probs('games').map((p) => <p key={p.message} className="problem">{p.message}</p>)}
      <button className="btn quiet" disabled={!layout} onClick={() => setAdding(true)}>Add a game</button>
      {!layout && <p className="small muted">Pick a course first.</p>}
      {adding && layout && <GameSheet players={gamePlayers} holes={holes} onClose={() => setAdding(false)} onAdd={(g) => { up({ games: [...d.games, { ...g, id: newId() }] }); setAdding(false); }} />}

      <hr className="rule" />
      {err && <p className="problem" role="alert">{err}</p>}
      <button className="btn primary block" disabled={busy || problems.length > 0 || blocking.length > 0} onClick={teeOff}>{busy ? 'Starting…' : 'Tee off'}</button>
      {blocking.length > 0 ? <p className="small muted" style={{ textAlign: 'center' }}>Finish or delete the round you have going first (top of this page).</p>
        : problems.length > 0 && <p className="small muted" style={{ textAlign: 'center' }}>{problems[0]!.message}</p>}
    </main>
  );
}
