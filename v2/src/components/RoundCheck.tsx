// Check my round: the golfer's own notes read against their own card, on the phone (no AI, works with no signal).
// Each finding shows the golfer's words and the reasons, and a button that makes the fix: a note moves through the
// normal note save (its GPS point stays), a score through the round's audited score command. On a finished round the
// scorekeeper's fix reopens the round, makes the change and finishes it again, all in the round's history. Nothing
// changes until the golfer taps. "Leave it" hides a finding on this phone until something about it changes.
import { useEffect, useMemo, useState } from 'react';
import { newId, nowIso, useApi, useLoad } from '../app/backend';
import { useAi, type RoundReview } from '../data/ai';
import type { RoundCommand } from '../data/backend';
import { courseIdForLayout } from '../domain/courses/rangefinder';
import type { HoleGeometry } from '../domain/courses/geometry';
import { checkRound, reviewFindings, type CheckFix, type Finding } from '../domain/round/roundCheck';
import type { Round } from '../domain/round/round';
import { useJournal } from './Journal';

type Send = (c: RoundCommand, quiet?: boolean) => Promise<boolean>;
// Kept under the AI prefix so signing out clears it with the other per-round readings.
const KEY = (roundId: string) => `press2.ai:check:${roundId}`;
const readLeft = (roundId: string): string[] => { try { return JSON.parse(localStorage.getItem(KEY(roundId)) ?? '[]') as string[]; } catch { return []; } };
const keepLeft = (roundId: string, ids: string[]) => { try { localStorage.setItem(KEY(roundId), JSON.stringify(ids.slice(-200))); } catch { /* not kept */ } };
// The AI's last closer look at this round, kept on this phone (cleared on sign-out with the other AI readings).
const RKEY = (roundId: string) => `press2.ai:review:${roundId}`;
const readReview = (roundId: string): RoundReview | null => { try { const v = localStorage.getItem(RKEY(roundId)); return v ? (JSON.parse(v) as RoundReview) : null; } catch { return null; } };
const keepReview = (roundId: string, a: RoundReview) => { try { localStorage.setItem(RKEY(roundId), JSON.stringify(a)); } catch { /* not kept */ } };

function useGeometry(r: Round): ReadonlyMap<number, HoleGeometry> | undefined {
  const { api } = useApi();
  const [geo, setGeo] = useState<ReadonlyMap<number, HoleGeometry>>();
  useEffect(() => {
    let live = true;
    (async () => {
      const id = courseIdForLayout(await api.courses(), r.layout.layoutId);
      const v = id ? await api.greens(id) : null;
      if (live && v) setGeo(new Map(v.holes.filter((h) => h.body?.green?.center).map((h) => [h.hole, h.body])));
    })().catch(() => { /* optional: the check runs without where things are */ });
    return () => { live = false; };
  }, [api, r.layout.layoutId]);
  return geo;
}

export function RoundCheck({ r, meId, send }: { r: Round; meId: string; send: Send }) {
  const me = r.participants.find((p) => p.kind === 'member' && p.memberId === meId);
  const { notes, save, err } = useJournal(r.id);
  const geometry = useGeometry(r);
  const [left, setLeft] = useState(() => readLeft(r.id));
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const ai = useAi();
  const [tick, setTick] = useState(0);
  const aiState = useLoad(async () => (ai ? (await ai.status())?.review ?? null : null), [ai, tick]).data;
  const [review, setReview] = useState(() => readReview(r.id));
  const phone = useMemo(() => (me && notes ? checkRound({ round: r, pid: me.id, notes, geometry }) : []), [r, me, notes, geometry]);
  const findings = useMemo(() => (me && notes && review ? [...phone, ...reviewFindings(r, me.id, review, notes, phone)].sort((a, b) => a.hole - b.hole) : phone), [phone, review, r, me, notes]);
  if (!me || !notes?.length) return null;
  const look = async () => {
    if (!ai?.review) return;
    setBusy('ai'); setMsg(null);
    try {
      const moves = phone.flatMap((f) => (f.fixes[0]?.fix.type === 'move' ? [{ noteId: f.fixes[0].fix.noteId, hole: f.hole }] : []));
      const a = await ai.review(r.id, moves);
      keepReview(r.id, a); setReview(a);
      if (a.dropped) setMsg({ text: `${a.dropped} ${a.dropped === 1 ? 'thing' : 'things'} the AI offered that your notes don’t say ${a.dropped === 1 ? 'was' : 'were'} left out.` });
    } catch (e) { setMsg({ text: (e as Error).message, bad: true }); }
    setBusy(null); setTick((n) => n + 1);
  };
  const shown = findings.filter((f) => !left.includes(f.id));
  const scorekeeper = r.createdBy === meId;
  const locked = r.status !== 'in_progress' && !scorekeeper; // a finished card only the scorekeeper can reopen
  const usable = (f: Finding) => f.fixes.length > 0 && !(locked && f.fixes.some((x) => x.fix.type === 'score'));
  const all = shown.filter((f) => f.fixes.length === 1 && usable(f) && f.by !== 'ai'); // the AI's counts are tapped one by one

  const apply = async (fixes: CheckFix[], key: string) => {
    setBusy(key); setMsg(null);
    const scores = fixes.filter((x) => x.type === 'score'), moves = fixes.filter((x) => x.type === 'move');
    let ok = true;
    for (const m of moves) {
      const n = notes.find((x) => x.id === m.noteId);
      if (n) ok = (await save({ ...n, holeId: m.toHoleId, updatedAt: nowIso() })) && ok;
    }
    if (scores.length) {
      const reopen = r.status === 'finished';
      if (reopen) ok = (await send({ type: 'status', requestId: newId(), status: 'in_progress', at: nowIso() }, true)) && ok;
      for (const s of scores) ok = (await send({ type: 'score', requestId: newId(), participantId: me.id, holeId: s.holeId, patch: s.patch, at: nowIso() }, true)) && ok;
      if (reopen) ok = (await send({ type: 'status', requestId: newId(), status: 'finished', at: nowIso() }, true)) && ok;
    }
    setBusy(null);
    setMsg(ok ? { text: fixes.length === 1 ? 'Fixed.' : `Fixed ${fixes.length} things.` } : { text: 'Some of that could not be saved. What is still wrong is listed below.', bad: true });
  };
  const leave = (f: Finding) => { const next = [...left, f.id]; setLeft(next); keepLeft(r.id, next); };

  return (
    <section className="card round-check" aria-label="Check my round">
      <div className="label">Check my round</div>
      {shown.length === 0
        ? <p className="small" style={{ marginBottom: 0 }}>Your notes and your card agree{left.length ? ' (apart from what you chose to leave)' : ''}.</p>
        : <p className="small">Your notes and your card don’t agree in {shown.length === 1 ? 'one place' : `${shown.length} places`}. Nothing changes until you tap.</p>}
      {all.length > 1 && <button className="btn primary block" disabled={!!busy} onClick={() => void apply(all.map((f) => f.fixes[0]!.fix), 'all')}>{busy === 'all' ? 'Fixing…' : `Fix all ${all.length}`}</button>}
      {shown.map((f) => (
        <div key={f.id} className="check-item">
          <div className="check-title"><span className="chip num">{f.hole}</span> <span>{f.title}{f.by === 'ai' && <span className="check-ai"> · AI</span>}</span></div>
          {f.quotes.slice(0, 3).map((q, i) => <blockquote key={i} className="check-quote">“{q.length > 160 ? `${q.slice(0, 159).trimEnd()}…` : q}”</blockquote>)}
          {f.reasons.map((x, i) => <p key={i} className="small muted check-reason">{x}</p>)}
          <div className="btns">
            {usable(f) && f.fixes.map((x, i) => <button key={i} className={`btn ${i === 0 ? 'primary' : ''}`} disabled={!!busy} onClick={() => void apply([x.fix], f.id + i)}>{busy === f.id + i ? 'Fixing…' : x.label}</button>)}
            <button className="btn quiet" disabled={!!busy} onClick={() => leave(f)}>{f.fixes.length ? 'Leave it' : 'OK'}</button>
          </div>
          {locked && f.fixes.some((x) => x.fix.type === 'score') && <p className="small muted">The round is finished: ask the scorekeeper to reopen it to change the card.</p>}
        </div>
      ))}
      {r.status === 'finished' && scorekeeper && shown.some((f) => f.fixes.some((x) => x.fix.type === 'score')) && <p className="small muted">Fixing a score reopens the round, changes it and finishes it again. Every change is kept in the round’s history.</p>}
      {(msg || err) && <p className={msg?.bad || err ? 'problem' : 'small'} role="status">{err ?? msg!.text}</p>}
      {left.length > 0 && <button className="btn quiet" onClick={() => { setLeft([]); keepLeft(r.id, []); }}>Show what I left</button>}
      {review && review.questions.length > 0 && <><div className="small" style={{ marginTop: 10 }}><b>Worth checking</b></div><ul className="small" style={{ margin: '4px 0', paddingLeft: 18 }}>{review.questions.map((q, i) => <li key={i}>{q}</li>)}</ul></>}
      {review && review.holes.some((h) => h.shots.length) && (
        <details className="check-shots">
          <summary>Your shots, from your notes</summary>
          {review.holes.filter((h) => h.shots.length).map((h) => (
            <div key={h.hole} className="check-shot-hole">
              <div className="small"><b>Hole {h.hole}</b>{h.complete ? ` · ${h.total} strokes` : ' · not every shot noted'}</div>
              <ol className="small">{h.shots.map((x, i) => <li key={i}>{x.what}{x.club && !x.what.toLowerCase().includes(x.club.toLowerCase()) ? ` (${x.club})` : ''}{x.strokes > 1 ? ` · ${x.strokes} strokes` : x.strokes === 0 ? ' · not a stroke' : ''}</li>)}</ol>
            </div>
          ))}
        </details>
      )}
      {ai?.review && aiState?.on && <button className="btn quiet block" disabled={!!busy || aiState.left <= 0} onClick={() => void look()}>{busy === 'ai' ? 'Counting your shots…' : review ? 'Look again with AI' : 'Look closer with AI'}</button>}
      {ai?.review && aiState?.on && <p className="small muted">{busy === 'ai' ? 'This can take up to a minute. ' : ''}The AI counts the strokes your notes describe on each hole, quoting your words. Only your notes and your own card are sent; nothing changes until you tap. {aiState.left > 0 ? `${aiState.left} left today.` : 'None left today.'}</p>}
      <p className="small muted" style={{ marginBottom: 0 }}>Checked on your phone from your own notes, their order and where they were recorded. It never guesses a score your notes don’t say.</p>
    </section>
  );
}
