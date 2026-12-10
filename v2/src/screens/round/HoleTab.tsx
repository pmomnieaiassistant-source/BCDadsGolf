// The Hole tab: one hole at a time, a score box per golfer, and a bar at the bottom (in thumb reach) to move between
// holes. A golfer with no score shows a dash, never a number that only looks saved. Moving on from a hole with blank
// scores asks first: save par for them, leave them blank, or stay.
import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { newId, nowIso, useApi } from '../../app/backend';
import { go } from '../../app/router';
import { NoteFab } from '../../components/Journal';
import { LiveScoreSlider } from '../../components/ScoreSlider';
import { Sheet } from '../../components/ui';
import { wolfForHole } from '../../domain/games/formats';
import type { GameEvent, GameResult } from '../../domain/games/types';
import { toParText } from '../../domain/golf/scores';
import type { HoleScore, HoleSpec } from '../../domain/golf/types';
import { holeStrokes, parDefaults, writableHolePlayer } from '../../domain/round/liveHole';
import { nextHole, participantSummary, requiresPutts, type Participant, type Round } from '../../domain/round/round';
import { Base, GameLines, GuestPid, grossAt, isPlayer, nameOf, namesList, type Game, type Results, type Send, type SendRound } from './shared';

type Undo = { holeId: string; number: number; entries: { pid: string; revision: number; gross: number }[] };

export function HoleTab({ r, meId, n, send, sendRound, results, status }: {
  r: Round; meId: string; n: number | null; send: Send; sendRound: SendRound; results: Results;
  status: { text: string; bad?: boolean } | null;
}) {
  const hole = (n && r.holes.find((h) => h.number === n)) || nextHole(r);
  const idx = r.holes.indexOf(hole);
  const prev = r.holes[idx - 1];
  const next = r.holes[idx + 1];
  const strip = useRef<HTMLDivElement>(null);
  const base = useContext(Base);
  const guest = useContext(GuestPid);
  const { api } = useApi();
  useEffect(() => {
    strip.current?.querySelector('[aria-current=step]')?.scrollIntoView({ inline: 'center', block: 'nearest' });
  }, [hole.id]);
  // Pin the hole in the address so scoring the last player never moves the screen to the next hole by itself.
  useEffect(() => {
    if (!n) go(`${base}/hole/${hole.number}`, true);
  }, [n, base, hole.number]);

  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const pending = useRef(0);
  const [pendingCount, setPendingCount] = useState(0);
  const [advanceError, setAdvanceError] = useState('');
  const [undo, setUndo] = useState<Undo | null>(null);
  const [blanks, setBlanks] = useState<string[] | null>(null);
  const closeBlanks = useCallback(() => setBlanks(null), []);
  const touch = useRef<number | null>(null);
  const live = r.status === 'in_progress';
  const unresolved = r.unresolved.includes(hole.id);
  const locked = busy || pendingCount > 0;
  const goHole = (h: HoleSpec | undefined) => h && go(`${base}/hole/${h.number}`, true);
  /** Where Next goes: the next hole, or after the last one the check before finishing. */
  const moveOn = () => (next ? goHole(next) : go(`${base}/finish`));

  const score = async (p: Participant, patch: Partial<HoleScore>) => {
    if (busyRef.current) return false;
    pending.current++;
    setPendingCount(pending.current);
    try {
      return await send({ type: 'score', requestId: newId(), participantId: p.id, holeId: hole.id, patch, at: nowIso() });
    } finally {
      pending.current--;
      setPendingCount(pending.current);
    }
  };

  /** Next: blank scores are never filled in without asking. */
  const onNext = () => {
    if (locked) return;
    setAdvanceError('');
    if (!live) return moveOn();
    const plan = parDefaults(r, meId, guest, hole.id);
    if (plan.blocked.length) return setAdvanceError(plan.blocked.join(' · '));
    if (plan.ids.length) return setBlanks(plan.ids);
    moveOn();
  };

  /** Save par for the golfers still blank on this hole, one at a time against the latest card, then move on. */
  const savePars = async () => {
    if (busyRef.current || pending.current) return;
    busyRef.current = true;
    setBusy(true);
    setAdvanceError('');
    const entries: Undo['entries'] = [];
    try {
      const first = await api.round(r.id);
      if (!first || first.status !== 'in_progress') throw new Error('Round changed. Reopen it before moving on.');
      const plan = parDefaults(first, meId, guest, hole.id);
      if (plan.blocked.length) throw new Error(plan.blocked.join(' · '));
      for (const pid of plan.ids) {
        const fresh = await api.round(r.id);
        if (!fresh) throw new Error('Round is unavailable.');
        if (!parDefaults(fresh, meId, guest, hole.id).ids.includes(pid)) continue; // scored meanwhile
        const par = fresh.holes.find((h) => h.id === hole.id)!.par;
        const saved = await sendRound({ type: 'score', requestId: newId(), expectedRevision: fresh.revision, participantId: pid, holeId: hole.id, patch: { gross: par }, at: nowIso() });
        const value = saved?.scores[pid]?.[hole.id];
        if (!value || value.gross !== par) throw new Error('A par was not saved. Check the card and try again.');
        entries.push({ pid, revision: value.revision, gross: par });
      }
      setBlanks(null);
      moveOn();
    } catch (e) {
      setBlanks(null);
      setAdvanceError((e as Error).message);
    } finally {
      if (entries.length) {
        setUndo((u) => ({ holeId: hole.id, number: hole.number, entries: [...(u?.holeId === hole.id ? u.entries : []), ...entries] }));
      }
      busyRef.current = false;
      setBusy(false);
    }
  };

  /** Take back the pars just saved, only where nobody has changed them since. */
  const undoPars = async () => {
    if (!undo || busyRef.current || pending.current) return;
    busyRef.current = true;
    setBusy(true);
    setAdvanceError('');
    try {
      const remaining = [...undo.entries];
      while (remaining.length) {
        const entry = remaining[0]!;
        const fresh = await api.round(r.id);
        if (!fresh) throw new Error('Round unavailable. Try undo again.');
        const value = fresh.scores[entry.pid]?.[undo.holeId];
        if (value?.revision === entry.revision && value.gross === entry.gross && writableHolePlayer(fresh, meId, guest, entry.pid)) {
          const ok = await send({ type: 'score', requestId: newId(), expectedRevision: fresh.revision, participantId: entry.pid, holeId: undo.holeId, patch: { gross: null }, at: nowIso() });
          if (!ok) throw new Error('Could not undo a par. Check the card.');
        }
        remaining.shift();
        setUndo(remaining.length ? { ...undo, entries: [...remaining] } : null);
      }
      goHole(r.holes.find((h) => h.id === undo.holeId));
    } catch (e) {
      setAdvanceError((e as Error).message);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const handicapGroups = holeStrokes(r, hole.id);
  const needs = results.filter(({ res }) => res.needs && res.needs.holeId === hole.id);
  const wolves = new Set(results.filter(({ g }) => g.formatId === 'wolf').map(({ g }) => wolfForHole(g.playerIds, g.holeIds, g.events, hole.id)));
  // The snake result reports the last confirmed holder; missing putts never create a guessed holder.
  const snakes = new Set(results
    .filter(({ g }) => g.formatId === 'snake' && g.holeIds.includes(hole.id))
    .map(({ res }) => (res.detail as { holder?: string | null } | undefined)?.holder));
  const missingPuttsHere = r.participants.filter((p) => requiresPutts(r, p.id, hole.id) && r.scores[p.id]?.[hole.id]?.putts == null);
  const blankNames = (blanks ?? []).map((pid) => r.participants.find((p) => p.id === pid)?.name ?? '?');
  const scored = (h: HoleSpec) => r.participants.filter((p) => p.canScore).every((p) =>
    r.scores[p.id]?.[h.id]?.gross != null && (!requiresPutts(r, p.id, h.id) || r.scores[p.id]?.[h.id]?.putts != null));

  return (
    <div
      className="live-hole"
      onTouchStart={(e) => {
        touch.current = locked || (e.target as Element).closest('[data-score-slider],button,a,[role=dialog],.strip,.hole-bar') ? null : e.touches[0]!.clientX;
      }}
      onTouchCancel={() => { touch.current = null; }}
      onTouchEnd={(e) => {
        const x0 = touch.current;
        touch.current = null;
        if (x0 === null) return;
        const dx = e.changedTouches[0]!.clientX - x0;
        if (!locked && Math.abs(dx) > 70) goHole(r.holes[idx + (dx < 0 ? 1 : -1)]);
      }}
    >
      <div className="strip" ref={strip} role="list" aria-label="Holes">
        {r.holes.map((h) => (
          <button key={h.id} role="listitem" className={scored(h) ? 'done' : ''} aria-current={h.id === hole.id ? 'step' : undefined}
            aria-label={`Hole ${h.number}${scored(h) ? ', scored' : ''}`} disabled={locked} onClick={() => goHole(h)}>
            {h.number}
          </button>
        ))}
      </div>

      <div className="holehead">
        <h2 className="holeno" aria-label={`Hole ${hole.number}`}>Hole {hole.number}</h2>
        <div className="holefacts num">
          <span><b>Par</b> {unresolved ? `${hole.par}/${hole.altPar}` : hole.par}</span>
          <span><b>SI</b> {hole.si}</span>
          {hole.yards ? <span><b>Yds</b> {hole.yards}</span> : null}
        </div>
      </div>

      {unresolved && live && r.createdBy === meId && (
        <div className="card" style={{ padding: 10 }}>
          <div className="small">How is hole {hole.number} playing today?</div>
          <div className="btns" style={{ marginTop: 6 }}>
            {[hole.par, hole.altPar!].map((p) => (
              <button key={p} className="btn quiet" onClick={() => send({ type: 'par', requestId: newId(), holeId: hole.id, par: p, at: nowIso() })}>Par {p}</button>
            ))}
          </div>
        </div>
      )}

      <GameLines r={r} results={results} max={2} moreHref={`#${base}/games`} />
      {needs.map(({ g, res }) => <Decision key={g.id} r={r} g={g} res={res} meId={meId} send={send} />)}

      {r.participants.map((p) => {
        const s = r.scores[p.id]?.[hole.id];
        const sum = participantSummary(r, p.id);
        const marks = handicapGroups.filter((g) => g.strokes[p.id] !== undefined);
        const distinct = new Set(marks.map((g) => g.strokes[p.id]));
        const mayWrite = writableHolePlayer(r, meId, guest, p.id);
        const gross = grossAt(r, p.id, hole.id);
        return (
          <section key={p.id + ':' + hole.id} className="prow" aria-label={p.name}>
            <div className="who">
              <span className={`name${p.kind === 'ghost' ? ' ghost' : ''}`}>{nameOf(r, p)}</span>
              {snakes.has(p.id) && <span className="game-animal" role="img" aria-label="Snake holder" title="Last confirmed Snake holder">🐍</span>}
              {wolves.has(p.id) && <span className="game-animal" role="img" aria-label="Wolf on this hole" title="Wolf on this hole">🐺</span>}
              {(distinct.size === 1 ? marks.slice(0, 1) : marks).map((g, i) => {
                const st = g.strokes[p.id] ?? 0;
                if (st === 0 && distinct.size <= 1) return null;
                const dots = st > 0 ? '•'.repeat(Math.min(st, 3)) + (st > 3 ? String(st) : '') : st < 0 ? '+' + Math.abs(st) : '0';
                return <span key={i} className="dots" title={g.label} aria-label={`${g.label}: ${st} handicap strokes here`}>{distinct.size > 1 ? g.label + ': ' : ''}{dots}</span>;
              })}
              <span className="meta">{sum.played ? `${toParText(sum.toPar)} thru ${sum.played}` : ''}</span>
            </div>
            {mayWrite ? (
              <>
                <div role="group" aria-label={`Score for ${p.name}`}>
                  <LiveScoreSlider par={hole.par} gross={s?.gross ?? null} disabled={busy} onSave={(g) => score(p, { gross: g })} />
                </div>
                <Stats hole={hole} s={s} disabled={busy} extra={guest ? true : p.memberId === meId}
                  puttsRequired={requiresPutts(r, p.id, hole.id)} onPatch={(patch) => score(p, patch)} />
              </>
            ) : (
              <div className="num readonly-score" aria-label={p.kind === 'ghost' && gross === null ? 'Shown after everyone scores this hole' : undefined}>
                {gross ?? '–'}
                {p.kind !== 'ghost' && <span className="small muted"> · Putts {s?.putts ?? '–'}</span>}
              </div>
            )}
          </section>
        );
      })}
      {live && missingPuttsHere.length > 0 && <p className="small muted" role="status">🐍 Putts needed: {missingPuttsHere.map((p) => p.name).join(', ')}</p>}

      <div className="hole-bar">
        {(status || undo || advanceError) && (
          <div className="hole-bar-msg">
            {advanceError ? <span className="problem" role="alert">{advanceError}</span>
              : undo ? <span role="status">Hole {undo.number}: par saved for {undo.entries.length}.</span>
              : <span role="status" className={status?.bad ? 'problem' : undefined}>{status?.text}</span>}
            {undo && !advanceError && <button className="link" disabled={locked} onClick={() => void undoPars()}>Undo pars</button>}
          </div>
        )}
        <div className="hole-bar-row">
          <button className="btn quiet hole-prev" disabled={locked || !prev} aria-label={prev ? `Back to hole ${prev.number}` : 'No earlier hole'} onClick={() => goHole(prev)}>
            ‹ {prev?.number ?? ''}
          </button>
          {live && isPlayer(r, meId) && <div className="live-note"><NoteFab r={r} hole={hole} /></div>}
          <button className="btn primary hole-next" disabled={locked} onClick={onNext}>
            {busy ? 'Saving…' : next ? `Hole ${next.number} ›` : 'Review and finish ›'}
          </button>
        </div>
      </div>

      {blanks && (
        <Sheet title={`No score yet on hole ${hole.number}`} onClose={closeBlanks}>
          <p>{namesList(blankNames)} {blankNames.length === 1 ? 'has' : 'have'} no score on this hole.</p>
          <div className="btns" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
            <button className="btn primary block" disabled={busy} onClick={() => void savePars()}>
              {busy ? 'Saving…' : `Save par (${hole.par}) for ${blankNames.length === 1 ? blankNames[0] : 'them'}`}
            </button>
            <button className="btn quiet block" disabled={busy} onClick={() => { setBlanks(null); moveOn(); }}>Leave blank and go on</button>
            <button className="btn quiet block" disabled={busy} onClick={closeBlanks}>Stay and enter scores</button>
          </div>
          <p className="small muted">A blank stays blank: the round shows it as not scored until someone enters it.</p>
        </Sheet>
      )}
    </div>
  );
}

const TROUBLE = ['bunker', 'ob', 'water'] as const;

/** Putts on the row; tee shot, trouble and green for your own card in a sheet. */
function Stats({ hole, s, disabled, extra, puttsRequired = false, onPatch }: {
  hole: HoleSpec; s: HoleScore | undefined; disabled: boolean; extra: boolean; puttsRequired?: boolean;
  onPatch: (p: Partial<HoleScore>) => void;
}) {
  const [show, setShow] = useState(false);
  const [exact, setExact] = useState(false);
  const chip = (on: boolean, label: string, f: () => void, aria?: string) => (
    <button key={label} className={`chip${on ? ' on' : ''}`} aria-pressed={on} aria-label={aria} disabled={disabled} onClick={f}>{label}</button>
  );
  const putts = s?.putts ?? null;
  const missing = puttsRequired && putts === null;
  return (
    <div className="stats">
      <div className="line">
        <span className={`label${missing ? ' required-putts' : ''}`}>Putts{missing ? ' *' : ''}</span>
        {[0, 1, 2, 3].map((v) => chip(putts === v, String(v), () => onPatch({ putts: putts === v ? null : v })))}
        {chip(putts !== null && putts >= 4, putts !== null && putts >= 4 ? String(putts) : '4+', () => setExact(true), 'Four or more putts')}
        {extra && <button className="link small score-stats-toggle" disabled={disabled} onClick={() => setShow(true)}>Add stats</button>}
      </div>
      {show && (
        <Sheet title="Additional statistics" onClose={() => setShow(false)}>
          {hole.par >= 4 && (
            <div className="line"><span className="label">Tee</span>
              {/* Fairway and a tee-shot trouble cannot both be true: picking one clears the other. */}
              {([['left', 'Left'], ['center', 'Fairway'], ['right', 'Right']] as const).map(([v, t]) => chip(s?.teeDirection === v, t, () => onPatch({
                teeDirection: s?.teeDirection === v ? 'unknown' : v,
                ...(v === 'center' && s?.teeDirection !== v && TROUBLE.includes(s?.teeOutcome as never) ? { teeOutcome: 'fairway' as const } : {}),
              })))}
            </div>
          )}
          <div className="line"><span className="label">{hole.par >= 4 ? 'Trouble' : 'Tee'}</span>
            {([['bunker', 'Bunker'], ['ob', 'OB'], ['water', 'Hazard']] as const).map(([v, t]) => chip(
              s?.teeOutcome === v, t,
              () => onPatch(s?.teeOutcome === v ? { teeOutcome: 'unknown' } : { teeOutcome: v, ...(s?.teeDirection === 'center' ? { teeDirection: 'unknown' as const } : {}) }),
              `Tee shot: ${t === 'Hazard' ? 'penalty area or water' : t === 'OB' ? 'out of bounds' : 'bunker'}`,
            ))}
          </div>
          <div className="line"><span className="label">Green</span>
            {chip(s?.gir.source === 'explicit' && s.gir.value === true, 'Hit',
              () => onPatch({ gir: { value: s?.gir.source === 'explicit' && s.gir.value === true ? null : true, source: 'explicit' } }), 'Green in regulation: yes')}
            {chip(s?.gir.source === 'explicit' && s.gir.value === false, 'Missed',
              () => onPatch({ gir: { value: s?.gir.source === 'explicit' && s.gir.value === false ? null : false, source: 'explicit' } }), 'Green in regulation: no')}
            {s?.gir.source === 'derived' && <span className="small muted">Worked out: {s.gir.value ? 'hit' : 'missed'}</span>}
          </div>
        </Sheet>
      )}
      {exact && <NumberSheet title="Putts" min={4} max={20} value={putts} onClose={() => setExact(false)} onPick={(v) => { onPatch({ putts: v }); setExact(false); }} />}
    </div>
  );
}

function NumberSheet({ title, value, onPick, onClose, min = 1, max = 99 }: {
  title: string; value: number | null; onPick: (v: number | null) => void; onClose: () => void; min?: number; max?: number;
}) {
  const [typed, setTyped] = useState('');
  const quick = Array.from({ length: Math.min(15, max - min + 1) }, (_, i) => min + i);
  const t = Number(typed);
  const ok = typed !== '' && Number.isInteger(t) && t >= min && t <= max;
  return (
    <Sheet title={title} onClose={onClose}>
      <div className="numpad">{quick.map((v) => <button key={v} aria-pressed={value === v} onClick={() => onPick(v)}>{v}</button>)}</div>
      <label className="field"><span>Or type a number ({min} to {max})</span>
        <input inputMode="numeric" value={typed} onChange={(e) => setTyped(e.target.value.replace(/\D/g, ''))} />
      </label>
      {typed !== '' && !ok && <p className="problem">Enter a whole number from {min} to {max}.</p>}
      <div className="btns">
        <button className="btn primary" disabled={!ok} onClick={() => onPick(t)}>Use {ok ? t : ''}</button>
        {value !== null && <button className="btn danger" onClick={() => onPick(null)}>Clear</button>}
      </div>
    </Sheet>
  );
}

/** A choice a game needs before this hole can count: the Wolf's call, or who putted last in Snake. */
function Decision({ r, g, res, meId, send }: { r: Round; g: Game; res: GameResult; meId: string; send: Send }) {
  const need = res.needs!;
  const name = (pid: string) => r.participants.find((p) => p.id === pid)?.name ?? '?';
  const may = r.status === 'in_progress' && (r.createdBy === meId || r.participants.some((p) => p.memberId === meId && g.playerIds.includes(p.id)));
  type Bare<E> = E extends unknown ? Omit<E, 'at' | 'by'> : never;
  const ev = (e: Bare<GameEvent>) => send({ type: 'gameEvent', requestId: newId(), gameId: g.id, event: { ...e, at: nowIso(), by: meId } as GameEvent });
  if (need.kind === 'wolf') return (
    <div className="card" style={{ borderColor: 'var(--gold)' }}>
      <div className="small"><b>{name(need.from)}</b> is the Wolf on this hole.</div>
      {may && (
        <div className="btns" style={{ marginTop: 8 }}>
          {need.options.filter((o) => o.startsWith('partner:')).map((o) => {
            const pid = o.slice(8);
            return <button key={o} className="btn quiet" onClick={() => ev({ type: 'wolf', holeId: need.holeId, wolf: need.from, choice: 'partner', partner: pid })}>With {name(pid)}</button>;
          })}
          <button className="btn quiet" onClick={() => ev({ type: 'wolf', holeId: need.holeId, wolf: need.from, choice: 'lone' })}>Lone Wolf</button>
          <button className="btn quiet" onClick={() => ev({ type: 'wolf', holeId: need.holeId, wolf: need.from, choice: 'blind' })}>Blind Wolf</button>
        </div>
      )}
    </div>
  );
  return (
    <div className="card" style={{ borderColor: 'var(--gold)' }}>
      <div className="small">Snake: more than one three-putt here. Who putted last?</div>
      {may && (
        <div className="btns" style={{ marginTop: 8 }}>
          {need.options.map((pid) => <button key={pid} className="btn quiet" onClick={() => ev({ type: 'snakeOrder', holeId: need.holeId, holder: pid })}>{name(pid)}</button>)}
        </div>
      )}
    </div>
  );
}
