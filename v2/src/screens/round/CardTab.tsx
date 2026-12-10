// The Card tab: the traditional scorecard. Front 9 and Back 9 fit a phone's width with the nine's total and the
// score to par in view; All 18 scrolls sideways with the names held in place. Games show as rows under the scores.
import { useCallback, useContext, useState } from 'react';
import { newId, nowIso } from '../../app/backend';
import { CardEntrySheet } from '../../components/CardEntrySheet';
import { PrivateJournalRow } from '../../components/Journal';
import { Sheet } from '../../components/ui';
import { gameCardRows, gameRowTotal } from '../../domain/games/cardRow';
import { markOf, toParText } from '../../domain/golf/scores';
import type { HoleSpec } from '../../domain/golf/types';
import { cardCanEdit, firstCardEntry, nextCardEntry, type CardEntry } from '../../domain/round/cardEntry';
import { holeStrokes } from '../../domain/round/liveHole';
import { nextHole, participantSummary, requiresPutts, type Round } from '../../domain/round/round';
import { Base, GameLines, GuestPid, grossAt, isPlayer, nameOf, safeResult, type Send } from './shared';

type Col = { kind: 'hole'; h: HoleSpec } | { kind: 'tot'; label: string; holes: HoleSpec[] };

/** The scorecard. readOnly: for someone following the round (no links into scoring). */
export function ScoreCard({ r, readOnly = false }: { r: Round; readOnly?: boolean }) {
  return <CardTab r={r} readOnly={readOnly} />;
}

export function CardTab({ r, readOnly = false, meId, send }: { r: Round; readOnly?: boolean; meId?: string; send?: Send }) {
  const guest = useContext(GuestPid);
  const base = useContext(Base);
  const [entry, setEntry] = useState<CardEntry | null>(null);
  const closeEntry = useCallback(() => setEntry(null), []);
  const [cell, setCell] = useState<{ title: string; detail: string } | null>(null);
  const closeCell = useCallback(() => setCell(null), []);
  const cur = nextHole(r).id;
  const eighteen = r.holes.length === 18;
  const [cardScope, setCardScope] = useState<'front' | 'back' | 'all'>(() => (r.holes.findIndex((h) => h.id === cur) >= 9 ? 'back' : 'front'));
  const fit = !eighteen || cardScope !== 'all';

  const editable = (pid: string) => !readOnly && !!send && meId !== undefined && cardCanEdit(r, meId, guest, pid);
  const hasEditable = r.participants.some((p) => editable(p.id));
  const openEntry = (e: CardEntry) => {
    if (eighteen && cardScope !== 'all') setCardScope(r.holes.findIndex((h) => h.id === e.holeId) >= 9 ? 'back' : 'front');
    setEntry(e);
  };
  const startEntry = meId !== undefined && hasEditable ? firstCardEntry(r, meId, guest) : null;
  const activePlayer = entry ? r.participants.find((p) => p.id === entry.pid) : null;
  const activeHole = entry ? r.holes.find((h) => h.id === entry.holeId) : null;

  const groups = eighteen
    ? [{ label: 'Out', holes: r.holes.slice(0, 9) }, { label: 'In', holes: r.holes.slice(9) }]
    : [{ label: 'Tot', holes: r.holes }];
  const cols: Col[] = [];
  for (const g of groups) {
    if (eighteen && cardScope !== 'all' && g.label !== (cardScope === 'front' ? 'Out' : 'In')) continue;
    g.holes.forEach((h) => cols.push({ kind: 'hole', h }));
    cols.push({ kind: 'tot', label: g.label, holes: g.holes });
  }
  if (eighteen && cardScope === 'all') cols.push({ kind: 'tot', label: 'Tot', holes: r.holes });

  const sumPar = (hs: HoleSpec[]) => hs.reduce((a, h) => a + h.par, 0);
  /** A nine's total; while holes are missing it is shown faint, with how many are in. */
  const partial = (pid: string, hs: HoleSpec[]) => {
    const got = hs.filter((h) => grossAt(r, pid, h.id) != null);
    if (!got.length) return '–';
    const t = got.reduce((a, h) => a + (grossAt(r, pid, h.id) as number), 0);
    if (got.length === hs.length) return String(t);
    return fit
      ? <span className="muted" title={`${got.length} of ${hs.length} holes`}>{t}</span>
      : <span>{t}<small className="muted"> {got.length}/{hs.length}</small></span>;
  };

  const pname = (pid: string) => r.participants.find((p) => p.id === pid)?.name ?? '?';
  const strokeMap = new Map(r.holes.map((h) => [h.id, holeStrokes(r, h.id)]));
  const results = r.games.map((g) => ({ g, res: safeResult(r, g) }));
  const rows = results.flatMap(({ g, res }) => gameCardRows(g.formatId, res, g.playerIds, pname).map((row, k) => ({ g, row, k })));
  const mine = !readOnly && !guest && meId !== undefined && isPlayer(r, meId);

  return (
    <>
      {eighteen && (
        <div className="picker-tabs" role="group" aria-label="Scorecard holes">
          {([['front', 'Front 9'], ['back', 'Back 9'], ['all', 'All 18']] as const).map(([id, label]) => (
            <button key={id} aria-pressed={cardScope === id} onClick={() => setCardScope(id)}>{label}</button>
          ))}
        </div>
      )}
      {hasEditable && (
        <div className="card-entry-tools">
          <span className="small muted">Tap any score to change it</span>
          {startEntry && <button type="button" className="btn quiet" onClick={() => openEntry(startEntry)}>Enter scores ›</button>}
        </div>
      )}
      <div className="cardwrap">
        <table className={`sc scorecard${fit ? ' fit' : ''}`}>
          <caption className="label" style={{ textAlign: 'left', padding: '0 0 6px' }}>Scorecard</caption>
          <thead>
            <tr>
              <th scope="col">Hole</th>
              {cols.map((c, i) => (
                <th key={i} scope="col" className={c.kind === 'tot' ? 'tot' : c.h.id === cur ? 'cur' : ''}>{c.kind === 'hole' ? c.h.number : c.label}</th>
              ))}
              <th scope="col">±</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Par</td>
              {cols.map((c, i) => (
                <td key={i} className={c.kind === 'tot' ? 'tot' : ''}>
                  {c.kind === 'hole' ? (r.unresolved.includes(c.h.id) ? `${c.h.par}/${c.h.altPar}` : c.h.par) : sumPar(c.holes)}
                </td>
              ))}
              <td />
            </tr>
            <tr className="sub">
              <td>SI</td>
              {cols.map((c, i) => <td key={i} className={c.kind === 'tot' ? 'tot' : ''}>{c.kind === 'hole' ? c.h.si : ''}</td>)}
              <td />
            </tr>
            {r.participants.map((p) => {
              const sum = participantSummary(r, p.id);
              return (
                <tr key={p.id}>
                  <th scope="row" style={p.kind === 'ghost' ? { fontStyle: 'italic' } : undefined} title={nameOf(r, p)}>{p.name}</th>
                  {cols.map((c, i) => {
                    if (c.kind === 'tot') return <td key={i} className="tot">{partial(p.id, c.holes)}</td>;
                    const g = grossAt(r, p.id, c.h.id);
                    const mk = g != null && !r.unresolved.includes(c.h.id) ? markOf(g, c.h.par) : null;
                    const missingPutts = requiresPutts(r, p.id, c.h.id) && r.scores[p.id]?.[c.h.id]?.putts == null;
                    const label = `Hole ${c.h.number}: ${g ?? 'no score'}${mk && mk !== 'par' ? `, ${mk}` : ''}${missingPutts ? ', putts required' : ''}`;
                    const marks = (strokeMap.get(c.h.id) ?? []).filter((x) => x.strokes[p.id] !== undefined);
                    const counts = [...new Set(marks.map((x) => x.strokes[p.id]!))];
                    const strokeTitle = marks.map((x) => x.label + ': ' + x.strokes[p.id]).join(' · ');
                    const inner = (
                      <>
                        <span className={`mk ${mk ?? ''}`}>{g ?? '–'}</span>
                        {counts.some((n) => n !== 0) && (
                          <sup className="dots" title={strokeTitle} aria-label={strokeTitle}>
                            {counts.length > 1 ? '±' : counts[0]! < 0 ? '+' : '•'.repeat(Math.min(counts[0]!, 3))}
                          </sup>
                        )}
                      </>
                    );
                    return (
                      <td key={i} className={c.h.id === cur && r.status === 'in_progress' ? 'cur' : ''}>
                        {editable(p.id)
                          ? (
                            <button type="button" className="card-score-entry" aria-label={`Edit ${p.name}, ${label}`} onClick={() => openEntry({ pid: p.id, holeId: c.h.id })}>
                              {inner}{missingPutts && <span className="card-putts-required" aria-hidden="true">*</span>}
                            </button>
                          )
                          : <span aria-label={label}>{inner}</span>}
                      </td>
                    );
                  })}
                  <td className="num">{toParText(sum.toPar)}</td>
                </tr>
              );
            })}
            {mine && <PrivateJournalRow key={r.id} r={r} columns={cols.map((c) => (c.kind === 'hole' ? c.h : null))} journalHref={`#${base}/journal`} />}
            {rows.length > 0 && (
              <tr className="game-divider"><th scope="row">Games</th>{cols.map((_, i) => <td key={i} />)}<td /></tr>
            )}
            {rows.map(({ g, row, k }) => (
              <tr key={g.id + ':' + k} className="sub game">
                <th scope="row" title={row.label + ' · ' + row.key}>{row.label}</th>
                {cols.map((c, i) => {
                  if (c.kind === 'tot') return <td key={i} className="tot">{gameRowTotal(row, c.holes.map((h) => h.id))}</td>;
                  const mark = row.marks[c.h.id];
                  return (
                    <td key={i}>
                      {mark !== undefined && (
                        <button type="button" className="card-game-cell" aria-label={row.label + ' hole ' + c.h.number + ': ' + mark}
                          onClick={() => setCell({ title: row.label + ' · Hole ' + c.h.number, detail: (row.descriptions?.[c.h.id] ?? mark) + ' · ' + row.key })}>
                          {mark}
                        </button>
                      )}
                    </td>
                  );
                })}
                <td />
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {entry && activePlayer && activeHole && meId !== undefined && send && editable(entry.pid) && (
        <CardEntrySheet key={entry.pid + ':' + entry.holeId} player={activePlayer} hole={activeHole} score={r.scores[entry.pid]?.[entry.holeId]}
          requiredPutts={requiresPutts(r, entry.pid, entry.holeId)} onClose={closeEntry} holeLink={`#${base}/hole/${activeHole.number}`}
          onSave={async (patch, advance) => {
            const ok = await send({ type: 'score', requestId: newId(), participantId: entry.pid, holeId: entry.holeId, patch, at: nowIso() });
            if (!ok) return false;
            // The current cell was just saved; find the next missing writable cell, never overwrite another card.
            const nextEntry = advance ? nextCardEntry(r, meId, guest, entry) : null;
            if (nextEntry) openEntry(nextEntry);
            else closeEntry();
            return true;
          }} />
      )}
      {cell && <Sheet title={cell.title} onClose={closeCell}><p>{cell.detail}</p></Sheet>}

      <p className="small muted">
        Circles are under par, squares over par. A dot is a handicap stroke.
        {hasEditable ? ' An asterisk means putts are required.' : ''}
      </p>
      {results.length > 0 && (
        <section className="card" aria-label="Games on this round">
          <div className="label">Games</div>
          <GameLines r={r} results={results} points />
          {rows.length > 0 && (
            <details className="small muted">
              <summary>Scorecard key</summary>
              {rows.map(({ row }, i) => <div key={i}>{row.label}: {row.key}</div>)}
            </details>
          )}
          {!readOnly && <p className="small muted" style={{ marginBottom: 0 }}><a href={`#${base}/games`}>Every hole, in Games</a></p>}
        </section>
      )}
    </>
  );
}
