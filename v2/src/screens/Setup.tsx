// Round setup as one short progressive page: course, players, games, review. The draft stays on this phone until Tee off.
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { localZone, newId, nowIso, today, useApi, useLoad } from '../app/backend';
import { go } from '../app/router';
import { GameSheet, type NewGame } from '../components/GameSheet';
import { GuestCards } from '../components/GuestCards';
import { Seg, Sheet, Top } from '../components/ui';
import { CourseSelector, useCourseHistory } from '../components/CourseSelector';
import { preferredTee } from '../domain/courses/selector';
import { againDraft } from '../domain/round/again';
import type { PlayPlan } from '../domain/competition/planned';
import type { Schedule } from '../app/schedule';
import type { Course, RoundListItem } from '../data/backend';
import { RoundMenu } from './PlayHome';
import { formatById } from '../domain/games/registry';
import { courseHandicap, indexLabel, isIndex, ratingFor } from '../domain/golf/handicap';
import { applyParChoices, selectScope, setupParChoices, eastwardTeeVariants, type Scope } from '../domain/golf/layout';
import type { LayoutSnapshot } from '../domain/golf/types';
import { checkDraft, type RoundDraft, type Round } from '../domain/round/round';
import { ghostCourseHandicap, ghostLabel, type GhostSource, type LiveCard } from '../domain/ghost/ghost';
import { GhostSheet } from '../components/GhostSheet';
import { FLAGS } from '../app/flags';
import './round-setup.css';
import '../components/game-picker.css';

type SetupEditor = 'course' | 'tees' | 'holes' | 'date' | 'players' | 'games' | 'par';
function SetupRow({ label, value, onClick, disabled = false }: { label: string; value: ReactNode; onClick?: () => void; disabled?: boolean }) {
  const contents = <><span className="setup-row-label">{label}</span><span className="setup-row-value">{value}</span>{onClick && !disabled && <span className="setup-chevron" aria-hidden="true">›</span>}</>;
  return onClick ? <button type="button" className="setup-row" disabled={disabled} onClick={onClick}>{contents}</button> : <div className="setup-row">{contents}</div>;
}
const dateLabel = (value: string) => {
  if (value === today()) return 'Today';
  const date = new Date(value + 'T12:00:00');
  return Number.isNaN(date.getTime()) ? value || 'Choose date' : date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
};

interface DraftPlayer { id: string; kind: 'member' | 'guest' | 'ghost'; name: string; memberId: string | null; index: number | null; ghost?: GhostSource; shareScorecard?: boolean; /** a golfer from a scheduled match */ ref?: string }
interface Draft { id: string; courseId: string | null; teeId: string | null; scope: Scope; playDate: string; players: DraftPlayer[]; games: Array<NewGame & { id: string }>; parChoices: Record<string, number>; /** the scheduled match's own game */ planGameId?: string }

/** The setup in progress is kept per member, so a second account on this phone never sees it. Cleared on sign-out. */
export const SETUP_KEY = 'press2.setup';
const keyFor = (memberId: string, plan?: string) => `${SETUP_KEY}:${memberId}${plan ? `:${plan}` : ''}`;
const load = (memberId: string, plan?: string): Draft | null => { try { const s = localStorage.getItem(keyFor(memberId, plan)); return s ? (JSON.parse(s) as Draft) : null; } catch { return null; } };
const save = (memberId: string, d: Draft | null, plan?: string) => { try { if (d) localStorage.setItem(keyFor(memberId, plan), JSON.stringify(d)); else localStorage.removeItem(keyFor(memberId, plan)); } catch { /* private mode: draft lives in memory */ } };
/** Remove every saved setup on this phone (sign-out). */
/** On sign-out: saved round setups, and AI readings kept on this phone (src/components/AiReadings.tsx). */
export function clearSetups() {
  try { for (const k of Object.keys(localStorage)) if (k === SETUP_KEY || k.startsWith(`${SETUP_KEY}:`) || k.startsWith('press2.ai:') || k.startsWith('press2.player-picker:')) localStorage.removeItem(k); } catch { /* nothing kept */ }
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

export function Setup({ plan, schedule, initialCourseId, againId }: { plan?: PlayPlan; schedule?: Schedule; initialCourseId?: string; againId?: string } = {}) {
  const { api, me } = useApi();
  const pk = plan?.key;
  // A draft kept from another day: today's date, and my handicap index as it is now (not as it was when the draft was saved).
  const fresh = (x: Draft | null): Draft | null => x && {
    ...x, playDate: x.playDate < today() ? today() : x.playDate,
    players: x.players.map((p) => (p.kind === 'member' && p.memberId === me.id ? { ...p, index: me.index } : p)),
  };
  const courses = useLoad(() => api.courses(), []);
  const [d, setD] = useState<Draft>(() => (againId ? null : fresh(load(me.id, pk))) ?? (plan ? draftFromPlan(plan, me) : null) ?? { id: newId(), courseId: null, teeId: null, scope: 'all', playDate: today(), players: [{ id: newId(), kind: 'member', name: me.name, memberId: me.id, index: me.index }], games: [], parChoices: {} });
  const courseHistory = useCourseHistory();
  const [prefilled, setPrefilled] = useState(false);
  const [editor, setEditor] = useState<SetupEditor | null>(null);
  const closeEditor = useCallback(() => setEditor(null), []);
  useEffect(() => {
    if (!initialCourseId || plan || prefilled || !courses.data || courseHistory.loading) return;
    const c = courses.data.find(x => x.id === initialCourseId && x.tees.length > 0);
    if (c) setD(x => ({ ...x, courseId: c.id, teeId: x.courseId === c.id && c.tees.some(t => t.tee.teeId === x.teeId) ? x.teeId : preferredTee(c, courseHistory.data ?? [], today()), parChoices: x.courseId === c.id ? x.parChoices : {} }));
    setPrefilled(true);
  }, [initialCourseId, plan, prefilled, courses.data, courseHistory.loading, courseHistory.data]);
  // Play again: the same course, tees, holes, golfers and games as a past round (src/domain/round/again.ts).
  const again = useLoad(async () => (againId ? api.round(againId) : null), [againId]);
  const [againDone, setAgainDone] = useState(false);
  useEffect(() => {
    if (!againId || againDone || again.loading || !courses.data) return;
    if (again.data) {
      const a = againDraft(again.data, courses.data, me, newId);
      setD((x) => ({ ...x, courseId: a.courseId, teeId: a.teeId, scope: a.scope, parChoices: a.parChoices, players: a.players, games: a.games }));
    }
    setAgainDone(true);
  }, [againId, againDone, again.loading, again.data, courses.data, me]);
  const [guest, setGuest] = useState<{ name: string; index: string; shareScorecard?: boolean } | null>(null);
  const canShareGuests=!!(api.guestLinks&&api.makeGuestLink&&api.stopGuestLink);
  const [shareRound,setShareRound]=useState<{round:Round;ids:string[]}|null>(null);
  const closeShare=useCallback(()=>{if(shareRound)go(`/play/round/${shareRound.round.id}/hole`,true);},[shareRound]);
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
  const [memberQuery, setMemberQuery] = useState('');
  const [memberTab, setMemberTab] = useState<'recent'|'favorites'|'all'>('recent');
  const [chosenMembers, setChosenMembers] = useState<string[]>([]);
  const playerKey = 'press2.player-picker:' + me.id;
  const [playerPrefs, setPlayerPrefs] = useState<{favorites:string[];recent:string[];guests:{name:string;index:number|null}[]}>(() => { try {
    const v = JSON.parse(localStorage.getItem(playerKey) ?? '{}');
    return { favorites: Array.isArray(v.favorites)?v.favorites.filter((x:unknown)=>typeof x==='string'):[], recent:Array.isArray(v.recent)?v.recent.filter((x:unknown)=>typeof x==='string'):[], guests:Array.isArray(v.guests)?v.guests.filter((x:any)=>x&&typeof x.name==='string'&&(x.index===null||isIndex(x.index))):[] };
  } catch { return {favorites:[],recent:[],guests:[]}; } });
  const savePlayerPrefs = (v: typeof playerPrefs) => { setPlayerPrefs(v); try { localStorage.setItem(playerKey,JSON.stringify(v)); } catch { /* session only */ } };
  const availableMembers = (members.data ?? []).filter(m=>!d.players.some(p=>p.memberId===m.id)).sort((a,b)=>a.name.localeCompare(b.name));
  const shownMembers = memberQuery.trim()?availableMembers.filter(m=>m.name.toLowerCase().includes(memberQuery.trim().toLowerCase())):memberTab==='favorites'?availableMembers.filter(m=>playerPrefs.favorites.includes(m.id)):memberTab==='recent'?availableMembers.filter(m=>playerPrefs.recent.includes(m.id)).sort((a,b)=>playerPrefs.recent.indexOf(a.id)-playerPrefs.recent.indexOf(b.id)):availableMembers;
  const [editGuest, setEditGuest] = useState<string | null>(null);
  const closeGuest = useCallback(() => { setGuest(null); setGuestErr(null); setEditGuest(null); }, []);
  const closeMember = useCallback(() => setAdding2(false), []);
  const closeGame = useCallback(() => setAdding(false), []);
  const closeGhost = useCallback(() => setGhosting(false), []);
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

  const course = courses.data?.find((c) => c.id === d.courseId && c.tees.length > 0) ?? null;
  const selectedTee = course?.tees.find(t => t.tee.teeId === d.teeId) ?? course?.tees[0];
  const layout = course && selectedTee ? layoutOf(course, selectedTee.tee.teeId) : null;
  const holes = layout ? selectScope(layout.holes, layout.holes.length === 9 ? 'all' : d.scope) : [];
  const variants=eastwardTeeVariants(layout,holes);
  const slash = holes.filter(h=>h.altPar&&!variants.some(v=>v.holeId===h.id));
  const parChoices = setupParChoices(layout, holes, d.parChoices);
  const currentVariant=variants.find(v=>parChoices[v.holeId]===v.par);
  const teeLabel=selectedTee ? selectedTee.tee.name+(currentVariant?' · '+currentVariant.label:'') : '—';
  const played = (() => { try { return applyParChoices(holes, parChoices).holes; } catch { return holes; } })();
  const rated = ratingFor(layout?.tee ?? null, played); // a tee rated both ways follows the par of its two-way hole
  const twoWayOpen = !!layout?.tee?.long && slash.some((h) => parChoices[h.id] == null);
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
    scope: layout.holes.length === 9 ? 'all' : d.scope, parChoices,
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
  const scopeLabel = layout?.holes.length === 9 ? '9 holes' : d.scope === 'front' ? 'Front 9' : d.scope === 'back' ? 'Back 9' : '18 holes';
  const fixedLayout = !!plan?.layoutId;
  const fixedLayoutReady = !fixedLayout || layout?.layoutId === plan?.layoutId;
  const prefillPending = (!!initialCourseId && !plan && !prefilled && !courses.error) || (!!againId && !againDone && !courses.error);
  const canStart = !!roundDraft && fixedLayoutReady && !prefillPending && !started && !busy && !problems.length && !blocking.length;
  const chooseCourse = (c: Course, teeId: string | null) => {
    up({ courseId: c.id, teeId: c.id === d.courseId ? selectedTee?.tee.teeId ?? teeId : teeId, parChoices: c.id === d.courseId ? d.parChoices : {} });
    closeEditor();
  };
  const addPlayer = (kind: 'member' | 'guest' | 'ghost') => {
    closeEditor();
    if (kind === 'member') { setChosenMembers([]); setMemberQuery(''); setMemberTab(playerPrefs.recent.length?'recent':'all'); setAdding2(true); }
    else if (kind === 'guest') { setEditGuest(null); setGuestErr(null); setGuest({ name: '', index: '' }); }
    else setGhosting(true);
  };
  const openGame = () => { closeEditor(); setAdding(true); };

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
    if (editGuest) up({ players: d.players.map((p) => (p.id === editGuest ? { ...p, name: p.ref ? p.name : name.slice(0, 40), index, shareScorecard:canShareGuests&&!!guest.shareScorecard } : p)) });
    else up({ players: [...d.players, { id: newId(), kind: 'guest', name: name.slice(0, 40), memberId: null, index, shareScorecard:canShareGuests&&!!guest.shareScorecard }] });
    setGuest(null); setGuestErr(null); setEditGuest(null);
  };

  const teeOff = async () => {
    if (!roundDraft || !canStart) return;
    setBusy(true); setErr(null);
    try {
      const r = await api.startRound({ ...roundDraft, createdAt: nowIso() });
      save(me.id, null, pk);
      const recent = [...new Set([...d.players.flatMap(p=>p.memberId&&p.memberId!==me.id?[p.memberId]:[]),...playerPrefs.recent])].slice(0,20);
      const guests = [...d.players.filter(p=>p.kind==='guest'&&!p.ref).map(p=>({name:p.name,index:p.index})),...playerPrefs.guests].filter((p,i,all)=>all.findIndex(x=>x.name.toLowerCase()===p.name.toLowerCase())===i).slice(0,12);
      savePlayerPrefs({...playerPrefs,recent,guests});
      if (plan && schedule) {
        try { await schedule.started(plan, r.id, Object.fromEntries(d.players.filter((p) => p.ref).map((p) => [p.ref!, p.id]))); }
        catch (e) { setStarted({ id: r.id, problem: (e as Error).message }); setBusy(false); return; }
      }
      const ids=canShareGuests?d.players.filter(p=>p.kind==='guest'&&p.shareScorecard).map(p=>p.id):[];
      if(ids.length){setShareRound({round:r,ids});return;}
      go(`/play/round/${r.id}/hole`, true);
    } catch (e) { setErr((e as Error).message); setBusy(false); }
  };


  return (
    <main className="round-setup">
      {shareRound&&<Sheet title="Share scorecards" onClose={closeShare}>
        <p className="small muted">Your round is ready. Send each guest their own scorecard link, or do it later from Card.</p>
        <GuestCards r={shareRound.round} only={shareRound.ids} explicit/>
        <button type="button" className="btn primary block" style={{marginTop:12}} onClick={closeShare}>Go to the round</button>
      </Sheet>}
      <Top back="#/play" title={plan ? 'Play your match' : 'New round'} ctx={plan?.title} right={<button className="link" disabled={busy} onClick={() => { save(me.id, null, pk); go('/play'); }}>Discard</button>} />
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

      <section className="setup-section" aria-label="Course and round details">
        <h2 className="setup-heading">Course</h2>
        <SetupRow label="Course" value={course?.name ?? (courses.loading || prefillPending ? 'Loading…' : 'Choose course')} onClick={!fixedLayout ? () => setEditor('course') : undefined} disabled={prefillPending} />
        {fixedLayout && !fixedLayoutReady && <p className="problem">{courses.error ?? (courses.loading ? 'Loading the match course…' : 'The course and tees fixed by this match are unavailable.')}</p>}
        <SetupRow label="Tees" value={teeLabel} onClick={course && (!fixedLayout||variants.length>0) ? () => setEditor('tees') : undefined} />
        <SetupRow label="Holes" value={scopeLabel} onClick={layout?.holes.length === 18 ? () => setEditor('holes') : undefined} />
        <SetupRow label="Date" value={dateLabel(d.playDate)} onClick={() => setEditor('date')} />
        {slash.length > 0 && <SetupRow label="Alternate par" value={twoWayOpen ? 'Choose par' : slash.map(h => `Hole ${h.number}: ${parChoices[h.id] == null ? 'Not set' : 'Par '+parChoices[h.id]}`).join(' · ')} onClick={() => setEditor('par')} />}
        {layout && !rated && <p className="small muted setup-note">No course rating — handicaps will not apply.</p>}
        {probs('course').filter(p => course || p.message !== 'Pick a course.').map(p => <p key={p.message} className="problem">{p.message}</p>)}
      </section>

      <section className="setup-section" aria-label="Players">
        <div className="setup-section-head"><h2 className="setup-heading">Players <span className="setup-count">{d.players.length}</span></h2><button type="button" className="setup-link" onClick={() => setEditor('players')}>{d.players.length < 8 ? '+ Add / edit' : 'Edit'}</button></div>
        <div className="setup-player-strip">
          {d.players.map(p => <button type="button" key={p.id} className="setup-person" onClick={() => setEditor('players')} aria-label={`Manage player ${p.name}`}><span className="setup-avatar" aria-hidden="true">{p.kind === 'ghost' ? 'G' : p.name.trim().charAt(0).toUpperCase() || '?'}</span><span className="setup-person-name">{p.memberId === me.id ? 'You' : p.name}</span>{layout && chOf(p) !== null && <span className="setup-person-index">{chOf(p)} strokes</span>}</button>)}
        </div>
        {probs('players').map(p => <p key={p.message} className="problem">{p.message}</p>)}
      </section>
      <section className="setup-section" aria-label="Games">
        <div className="setup-section-head"><h2 className="setup-heading">Games <span className="setup-count">{d.games.length + (planGame ? 1 : 0)}</span></h2><button type="button" className="setup-link" disabled={!layout} onClick={openGame}>+ Add a game</button></div>
        {planGame && <SetupRow label={formatById(planGame.formatId)?.name ?? 'Match'} value="Scheduled match" />}
        {d.games.map(g => <SetupRow key={g.id} label={formatById(g.formatId)?.name ?? 'Game'} value={`${g.holeIds?.length ?? holes.length} holes`} onClick={() => setEditor('games')} />)}
        {!planGame && !d.games.length && <p className="small muted setup-note">Optional</p>}
        {probs('games').map(p => <p key={p.message} className="problem">{p.message}</p>)}
      </section>

      {editor === 'course' && <Sheet title="Choose course" onClose={closeEditor}><CourseSelector key={me.id} courses={courses.data ?? []} history={courseHistory.data ?? []} loading={courses.loading} error={courses.error} selectableOnly onSelect={chooseCourse} /></Sheet>}
      {editor === 'tees' && course && <Sheet title="Choose tees" onClose={closeEditor}>
        <ul className="list">{course.tees.filter(t=>!fixedLayout||t.tee.teeId===selectedTee?.tee.teeId).flatMap(t=>{
          const card=layoutOf(course,t.tee.teeId);
          const scoped=selectScope(card.holes,card.holes.length===9?'all':d.scope);
          const choices=eastwardTeeVariants(card,scoped);
          const rows=choices.length?choices:[null];
          return rows.map(v=>{
            const picked=selectedTee?.tee.teeId===t.tee.teeId&&(!v||parChoices[v.holeId]===v.par);
            const rowRating=ratingFor(card.tee,applyParChoices(scoped,v?{[v.holeId]:v.par}:{}).holes);
            const ratingText=rowRating?`Rating ${rowRating.rating.toFixed(1)} · slope ${rowRating.slope}${v?(v.par===5&&!t.tee.long?' · par-71 rating':''):' · par '+rowRating.par}`:'Unrated';
            return <li key={t.tee.teeId+':'+(v?.par??'base')}><button type="button" className="setup-choice" aria-pressed={picked} onClick={()=>{
              const pc=Object.fromEntries(t.holes.filter(h=>h.altPar!=null&&(d.parChoices[h.id]===h.par||d.parChoices[h.id]===h.altPar)).map(h=>[h.id,d.parChoices[h.id]!]));
              if(v)pc[v.holeId]=v.par;
              up({teeId:t.tee.teeId,parChoices:pc});closeEditor();
            }}><span className="grow"><b>{t.tee.name}{v?' · '+v.label:''}</b><span className="small muted">{ratingText}</span></span>{picked&&<span aria-hidden="true">✓</span>}</button></li>;
          });
        })}</ul>
        {twoWayOpen && <p className="small muted">Set the alternate par to confirm the rating.</p>}
      </Sheet>}
      {editor === 'holes' && <Sheet title="Choose holes" onClose={closeEditor}><Seg label="Holes" value={d.scope} onChange={v => { up({ scope: v }); closeEditor(); }} options={[['all', 'All 18'], ['front', 'Front 9'], ['back', 'Back 9']]} /></Sheet>}
      {editor === 'date' && <Sheet title="Round date" onClose={closeEditor}><label className="field"><span>Date</span><input type="date" value={d.playDate} onChange={e => { if(e.target.value) up({ playDate: e.target.value }); }} /></label><button type="button" className="btn primary block" onClick={closeEditor}>Done</button></Sheet>}
      {editor === 'par' && <Sheet title="Alternate par" onClose={closeEditor}>
        {slash.map(h => <div key={h.id} className="setup-par-choice"><div className="label">Hole {h.number} plays as</div><Seg label={`Hole ${h.number} par`} value={String(parChoices[h.id] ?? 'unknown')} onChange={v => { const pc = { ...parChoices }; if(v === 'unknown') delete pc[h.id]; else pc[h.id] = Number(v); up({ parChoices: pc }); }} options={layout?.tee?.long ? [[String(h.par), `Par ${h.par}`], [String(h.altPar), `Par ${h.altPar}`]] : [[String(h.par), `Par ${h.par}`], [String(h.altPar), `Par ${h.altPar}`], ['unknown', 'Don’t know']]} /></div>)}
        {layout?.tee?.long && <p className="small muted">Check the course sign. This changes the rating and handicap strokes.</p>}
        {rated && <p className="small muted">Rating {rated.rating.toFixed(1)} · slope {rated.slope} · par {rated.par}</p>}
        <button type="button" className="btn primary block" onClick={closeEditor}>Done</button>
      </Sheet>}
      {editor === 'players' && <Sheet title="Players" onClose={closeEditor}>
        <ul className="list">
          {d.players.map(p => <li key={p.id} className="row">
            <div className="grow"><div className="title">{p.name}</div><div className="small muted num">{p.kind === 'guest' ? 'Guest · ' : p.kind === 'ghost' ? (p.ghost?.sim ? 'Made-up golfer · ' : 'Ghost · ') : ''}{p.ghost?.course ? `${p.ghost.course} · ` : ''}{p.index === null ? 'No handicap' : `Index ${indexLabel(p.index)}`}{layout && chOf(p) !== null ? ` · plays off ${chOf(p)}` : ''}</div>{p.kind==='guest'&&p.shareScorecard&&canShareGuests&&<div className="small setup-share-note">Share scorecard at tee off</div>}</div>
            {p.kind === 'guest' && <button className="link" onClick={() => { closeEditor(); setEditGuest(p.id); setGuestErr(null); setGuest({ name: p.name, index: p.index === null ? '' : p.index < 0 ? `+${-p.index}` : String(p.index), shareScorecard:p.shareScorecard }); }}>Change</button>}
            {p.memberId !== me.id && !p.ref && <button className="link" onClick={() => up({ players: d.players.filter(x => x.id !== p.id), games: d.games.filter(g => !g.playerIds.includes(p.id)) })}>Remove</button>}
          </li>)}
        </ul>
        {d.players.length < 8 && <div className="setup-add-players">
          {members.data && members.data.some(m => !d.players.some(p => p.memberId === m.id)) && <button className="btn quiet block" onClick={() => addPlayer('member')}>Add a club member</button>}
          <button className="btn quiet block" onClick={() => addPlayer('guest')}>Add a guest</button>
          {playerPrefs.guests.filter(g=>!d.players.some(p=>p.kind==='guest'&&p.name.toLowerCase()===g.name.toLowerCase())).length>0&&<details><summary className="small">Previous guests</summary><ul className="list">{playerPrefs.guests.filter(g=>!d.players.some(p=>p.kind==='guest'&&p.name.toLowerCase()===g.name.toLowerCase())).map(g=><li key={g.name}><button type="button" className="setup-choice" onClick={()=>{closeEditor();setEditGuest(null);setGuestErr(null);setGuest({name:g.name,index:g.index===null?'':indexLabel(g.index)});}}><span className="grow">{g.name}</span><span>+</span></button></li>)}</ul></details>}
          {(FLAGS.ghostPlay || import.meta.env.DEV) && api.ghostPool && <button className="btn quiet block" disabled={!layout} onClick={() => addPlayer('ghost')}>Add a ghost</button>}
        </div>}
      </Sheet>}
      {guest && <Sheet title={editGuest ? 'Edit guest' : 'Add a guest'} onClose={closeGuest}>
          <label className="field"><span>Guest’s name</span><input value={guest.name} disabled={!!d.players.find(p => p.id === editGuest)?.ref} onChange={e => setGuest({ ...guest, name: e.target.value })} maxLength={40} /></label>
          <label className="field"><span>Handicap index (optional)</span><input value={guest.index} inputMode="decimal" placeholder="e.g. 12.4" onChange={e => setGuest({ ...guest, index: e.target.value })} /></label>
          {canShareGuests&&<label className="setup-share-check"><input type="checkbox" checked={!!guest.shareScorecard} onChange={e=>setGuest({...guest,shareScorecard:e.target.checked})}/><span><b>Share a scorecard</b><span className="small muted">Send their personal link when you tee off. No app or account needed.</span></span></label>}
          {guestErr && <p className="problem">{guestErr}</p>}
          <button className="btn primary block" onClick={addGuest}>{editGuest ? 'Save' : 'Add guest'}</button>
          <p className="small muted">A guest is only on this round. No email, no account.</p>
      </Sheet>}
      {ghosting && (ghostPool.loading || (!ghostPool.data && !ghostPool.error)) && <Sheet title="Find a ghost" onClose={closeGhost}><p className="small muted" role="status">Finding your rounds…</p></Sheet>}
      {ghosting && live && ghostPool.data && !ghostPool.loading && <GhostSheet pool={ghostPool.data} me={me.id} myIndex={me.index} live={live} seed={d.id} playDate={d.playDate} onClose={closeGhost}
        onAdd={(g) => { up({ players: [...d.players, { id: newId(), kind: 'ghost', name: !g.sim && g.ownerId === me.id ? `You · ${ghostLabel(g).split(' · ')[1]}` : ghostLabel(g), memberId: null, index: g.indexAtPlay, ghost: g }] }); setGhosting(false); }} />}
      {ghosting && ghostPool.error && !ghostPool.loading && <Sheet title="Find a ghost" onClose={closeGhost}><p className="problem">{ghostPool.error}</p></Sheet>}

      {adding2 && members.data && (
        <Sheet title="Add a club member" onClose={closeMember}>
          <label className="field"><input aria-label="Find a golfer" type="search" placeholder="Search golfers" value={memberQuery} onChange={e=>setMemberQuery(e.target.value)}/></label>
          <div className="picker-tabs" role="group" aria-label="Golfer list">{([['recent','Recent'],['favorites','Favorites'],['all','A–Z']] as const).map(([id,label])=><button key={id} aria-pressed={memberTab===id&&!memberQuery.trim()} onClick={()=>{setMemberTab(id);setMemberQuery('');}}>{label}</button>)}</div>
          <ul className="list">{shownMembers.map(m=><li className="picker-item" key={m.id}><button className="picker-select" aria-label={'Select '+m.name} aria-pressed={chosenMembers.includes(m.id)} disabled={!chosenMembers.includes(m.id)&&d.players.length+chosenMembers.length>=8} onClick={()=>setChosenMembers(s=>s.includes(m.id)?s.filter(id=>id!==m.id):[...s,m.id])}><span className="picker-name">{chosenMembers.includes(m.id)?'✓ ':''}{m.name}</span><span className="small muted">{m.index===null?'No handicap':'Index '+indexLabel(m.index)}</span></button><button className="picker-star" aria-label={(playerPrefs.favorites.includes(m.id)?'Remove favorite: ':'Favorite: ')+m.name} aria-pressed={playerPrefs.favorites.includes(m.id)} onClick={()=>savePlayerPrefs({...playerPrefs,favorites:playerPrefs.favorites.includes(m.id)?playerPrefs.favorites.filter(id=>id!==m.id):[...playerPrefs.favorites,m.id]})}>{playerPrefs.favorites.includes(m.id)?'★':'☆'}</button></li>)}</ul>
          {!shownMembers.length&&<p className="small muted">No golfers here. Try A–Z or search.</p>}
          <button className="btn primary block" disabled={!chosenMembers.length} onClick={()=>{const picked=availableMembers.filter(m=>chosenMembers.includes(m.id)).slice(0,8-d.players.length);up({players:[...d.players,...picked.map(m=>({id:newId(),kind:'member' as const,name:m.name,memberId:m.id,index:m.index}))]});closeMember();}}>Add {chosenMembers.length} {chosenMembers.length===1?'golfer':'golfers'}</button>
        </Sheet>
      )}

      {editor === 'games' && <Sheet title="Games in this round" onClose={closeEditor}>
        <ul className="list">{d.games.map(g => <li key={g.id} className="row"><div className="grow"><div className="title">{formatById(g.formatId)?.name}</div><div className="small muted">{g.playerIds.map(id => d.players.find(p => p.id === id)?.name).join(', ')}</div></div><button className="link" onClick={() => up({ games: d.games.filter(x => x.id !== g.id) })}>Remove</button></li>)}</ul>
        <button type="button" className="btn quiet block" disabled={!layout} onClick={openGame}>Add a game</button>
      </Sheet>}
      {adding && layout && <GameSheet players={gamePlayers} holes={holes} onClose={closeGame} onAdd={g => { up({ games: [...d.games, { ...g, id: newId() }] }); setAdding(false); }} />}

      <div className="setup-footer">
        {err && <p className="problem" role="alert">{err}</p>}
        <button className="btn primary block" disabled={!canStart} onClick={teeOff}>{busy ? 'Starting…' : 'Tee off'}</button>
        {blocking.length > 0 ? <p className="small muted">Finish or delete your active round first.</p> : !course && !fixedLayout && <p className="small muted">Choose a course to tee off.</p>}
      </div>
    </main>
  );
}
