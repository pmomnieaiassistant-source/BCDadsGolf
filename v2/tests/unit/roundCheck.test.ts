// Check my round, hand-worked. Made-up golfer and made-up notes on the fictional Harbor Links (pars 4 4 3 5 4 4 3 4 5 …),
// shaped like Paul's 2026-12-15 round: holes 3 to 5 noted while the app kept filing notes under the wrong hole.
import { describe, expect, it } from 'vitest';
import { harbor } from '../../src/domain/fixtures/courses';
import { startRound, type RoundDraft } from '../../src/domain/round/round';
import { checkRound, finishClue, namedHole, reviewFindings, statedGross, statedPutts, teeClue, type Finding, type StrokeCount } from '../../src/domain/round/roundCheck';
import type { JournalNote, NoteLocation } from '../../src/domain/journal/journal';
import type { HoleGeometry } from '../../src/domain/courses/geometry';
import { applyCommand } from '../../src/data/local';

const T = '2026-12-15T14:00:00Z';
const draft: RoundDraft = {
  id: 'r1', createdBy: 'me', createdAt: T, playDate: '2026-12-15', timeZone: 'America/New_York', layout: harbor, scope: 'all',
  players: [{ id: 'p1', kind: 'member', name: 'Ann', memberId: 'me', index: 14.2 }, { id: 'p2', kind: 'guest', name: 'Gus Hale', index: null }],
};
let q = 0;
type Patch = { gross?: number; putts?: number; penalties?: number };
const card = (scores: Record<number, Patch>, finished = false) => {
  let r = startRound(draft);
  for (const [h, patch] of Object.entries(scores)) r = applyCommand(r, 'me', { type: 'score', requestId: `s${q++}`, participantId: 'p1', holeId: `harbor-h${h}`, patch, at: T } as never);
  return finished ? applyCommand(r, 'me', { type: 'status', requestId: `s${q++}`, status: 'finished', at: T } as never) : r;
};
let minute = 0;
const note = (hole: number | null, text: string, location?: NoteLocation): JournalNote => {
  const at = new Date(Date.parse(T) + 60_000 * minute++).toISOString();
  return { id: `n${minute}`, roundId: 'r1', holeId: hole === null ? null : `harbor-h${hole}`, text, createdAt: at, updatedAt: at, location: location ?? null };
};
const moves = (f: Finding[]) => f.filter((x) => x.kind === 'note').map((x) => [x.quotes[0], x.title.match(/hole (\d+), not hole (\d+)/)!.slice(1).map(Number)]);

describe('reading a note', () => {
  it('tee shots, finishing, a named hole', () => {
    expect(teeClue('Teed off with hybrid')).toBe(true);
    expect(teeClue('Drive found the bunker')).toBe(true);
    expect(teeClue('Wedge to ten feet')).toBe(false);
    expect(finishClue('Chip and 3 putt')).toBe(true);
    expect(finishClue('Tapped in for bogey')).toBe(true);
    expect(finishClue('Chip came up short')).toBe(false);
    expect(namedHole('I just teed off on six')).toBe(6);
    expect(namedHole('Teed off on 2 with hybrid')).toBe(2);
    expect(namedHole('the 9th hole is long')).toBe(9);
    expect(namedHole('Hit 6 iron fat, same as 8 on the last hole')).toBe(null);
  });
  it('putts and scores the note states, and what it does not', () => {
    expect(statedPutts('two chips and 2 putts')).toBe(2);
    expect(statedPutts('another three-putt')).toBe(3);
    expect(statedPutts('long putt, tapped in')).toBe(null);
    expect(statedGross('Tapped in for bogey', 4)).toBe(5);
    expect(statedGross("That's a par", 3)).toBe(3);
    expect(statedGross('Made a 6', 4)).toBe(6);
    expect(statedGross('Seven.', 4)).toBe(7);
    expect(statedGross('Made a 5 foot putt', 4)).toBe(null);
    expect(statedGross('Hit a 7 iron to the fringe', 4)).toBe(null);
  });
});

describe('notes on the wrong hole', () => {
  // Holes 1 to 3 noted correctly; then hole 4, then notes for 4 and 5 filed under 3 and 4, then hole 6.
  const notes = () => { minute = 0; return [
    note(1, 'Tee shot down the left'), note(1, 'Wedge on and two putts'),
    note(2, 'Teed off with hybrid'), note(2, 'Chip and 3 putt'),
    note(3, 'Teed off with 8 iron'), note(3, 'Long putt back for par'),
    note(4, 'Hitting driver'), note(4, 'Drive found the bunker'), note(4, 'Splashed out short'),
    note(3, 'Pitched on and 2 putts'), //   → 4: hole 3 was finished; the notes just before are on 4
    note(3, 'Teed off with 5 wood'), //     → 5: a tee shot after 4 was finished
    note(4, 'The 5 wood tee shot is in the fairway'), // → 5
    note(4, 'Tapped in for bogey'), //      → 5
    note(6, 'Teed off on six with driver'),
  ]; };

  it('moves each one to the hole it belongs to, with its reasons', () => {
    const f = checkRound({ round: card({ 1: { gross: 6, putts: 2 }, 2: { gross: 6, putts: 3 }, 3: { gross: 3, putts: 1 }, 4: { gross: 6, putts: 2 }, 5: { gross: 5, putts: 1 } }), pid: 'p1', notes: notes() });
    expect(moves(f)).toEqual([
      ['Pitched on and 2 putts', [4, 3]],
      ['Teed off with 5 wood', [5, 3]],
      ['The 5 wood tee shot is in the fairway', [5, 4]],
      ['Tapped in for bogey', [5, 4]],
    ]);
    const tee = f.find((x) => x.quotes[0] === 'Teed off with 5 wood')!;
    expect(tee.reasons[0]).toBe('It is about a tee shot, but hole 3 was already finished (“Long putt back for par”).');
    expect(tee.fixes).toEqual([{ label: 'Move to hole 5', fix: { type: 'move', noteId: 'n11', toHoleId: 'harbor-h5' } }]);
    // With the notes where they belong, the card agrees with them: 2 putts on 4, bogey on 5.
    expect(f.filter((x) => x.kind === 'card')).toEqual([]);
  });

  it('reads the card as if the notes were moved: 2 putts on hole 4, not hole 3', () => {
    const f = checkRound({ round: card({ 1: { gross: 6, putts: 2 }, 2: { gross: 6, putts: 3 }, 3: { gross: 3, putts: 1 }, 4: { gross: 6, putts: 3 }, 5: { gross: 5 } }), pid: 'p1', notes: notes() });
    expect(f.filter((x) => x.kind === 'card').map((x) => x.title)).toEqual(['Hole 4: the card says 3 putts, your notes say 2']);
  });

  it('notes in order: nothing to move', () => {
    minute = 0;
    const f = checkRound({ round: card({}), pid: 'p1', notes: [note(1, 'Teed off'), note(1, 'Two putts'), note(2, 'Teed off with 3 wood'), note(2, 'Chip and a putt')] });
    expect(f).toEqual([]);
  });

  it('an afterthought on an earlier hole, with no tee, putt or hole clue, is left where it is', () => {
    minute = 0;
    const f = checkRound({ round: card({}), pid: 'p1', notes: [note(1, 'Teed off'), note(2, 'Teed off'), note(3, 'Teed off'), note(1, 'Should have clubbed up there')] });
    expect(moves(f)).toEqual([]);
  });

  it('two notes out of order: the one filed behind moves forward (the app files notes behind the golfer)', () => {
    minute = 0;
    const f = checkRound({ round: card({}), pid: 'p1', notes: [note(2, 'Two putts'), note(7, 'Teed off with a hybrid'), note(6, 'Hybrid tee shot is in the fairway')] });
    expect(moves(f)).toEqual([['Hybrid tee shot is in the fairway', [7, 6]]]);
    expect(f[0]!.reasons).toEqual(['Your note just before it is on hole 7.']);
  });

  it('a note that names its hole goes there', () => {
    minute = 0;
    const f = checkRound({ round: card({}), pid: 'p1', notes: [note(1, 'Teed off'), note(1, 'Teed off on two, it is in the rough'), note(2, 'Chip and a putt')] });
    expect(moves(f)).toEqual([['Teed off on two, it is in the rough', [2, 1]]]);
    expect(f[0]!.reasons[0]).toBe('It names hole 2.');
  });
});

describe('where a note was recorded', () => {
  // Two parallel holes 100 m apart, running north: hole 1 along lng 0, hole 2 along lng +0.0012 (about 100 m east).
  const hole = (n: number, lng: number, tees = true): HoleGeometry => ({ hole: n, tees: tees ? { Blue: { lat: 0, lng } } : {}, green: { front: null, center: { lat: 0.0033, lng }, back: null, outline: null }, fairway: null, hazards: [] });
  const at = (lng: number): NoteLocation => ({ lat: 0.0015, lng, accuracyM: 8, capturedAt: T });
  it('a note recorded in the middle of hole 2 but filed under hole 1 moves to hole 2', () => {
    minute = 0;
    const geometry = new Map([[1, hole(1, 0)], [2, hole(2, 0.0012)]]);
    const f = checkRound({ round: card({}), pid: 'p1', notes: [note(1, 'Teed off'), note(1, 'Fat 7 iron again', at(0.0012))], geometry });
    expect(moves(f)).toEqual([['Fat 7 iron again', [2, 1]]]);
    expect(f[0]!.reasons).toContain('It was recorded on hole 2, away from hole 1.');
  });
  it('without tees a hole is never ruled out: the golfer may be on its tee beside another green', () => {
    minute = 0;
    const geometry = new Map([[1, hole(1, 0, false)], [2, hole(2, 0.0012, false)]]);
    const f = checkRound({ round: card({}), pid: 'p1', notes: [note(1, 'Teed off'), note(1, 'Fat 7 iron again', { ...at(0.0012), lat: 0.0033 })], geometry });
    expect(moves(f)).toEqual([]);
  });
  it('a poor GPS reading counts for nothing', () => {
    minute = 0;
    const geometry = new Map([[1, hole(1, 0)], [2, hole(2, 0.0012)]]);
    const f = checkRound({ round: card({}), pid: 'p1', notes: [note(1, 'Teed off'), note(1, 'Fat 7 iron again', { ...at(0.0012), accuracyM: 65 })], geometry });
    expect(moves(f)).toEqual([]);
  });
});

describe('the card against the notes', () => {
  const run = (scores: Record<number, Patch>, ns: JournalNote[], finished = false) => checkRound({ round: card(scores, finished), pid: 'p1', notes: ns });
  it('a score the notes state', () => {
    minute = 0;
    const f = run({ 1: { gross: 4 } }, [note(1, 'Teed off'), note(1, 'Tapped in for bogey')]);
    expect(f.map((x) => [x.title, x.fixes.map((y) => y.fix)])).toEqual([['Hole 1: the card says 4, your notes say 5', [{ type: 'score', holeId: 'harbor-h1', patch: { gross: 5 } }]]]);
  });
  it('a sentence about another player is not about my card', () => {
    minute = 0;
    expect(run({ 1: { gross: 5, putts: 2 } }, [note(1, 'Gus tapped in for par. I made a 5 with two putts.'), note(1, 'Gus found the water')])).toEqual([]);
  });
  it('two different scores in the notes: no claim', () => {
    minute = 0;
    expect(run({ 1: { gross: 4 } }, [note(1, 'Tapped in for bogey'), note(1, 'Actually that was a double')])).toEqual([]);
  });
  it('a penalty described with none recorded; and none when it is recorded', () => {
    minute = 0;
    const ns = [note(4, 'Teed off'), note(4, 'Into the water, dropped by the hazard')];
    expect(run({ 4: { gross: 7 } }, ns).map((x) => x.fixes[0]!.fix)).toEqual([{ type: 'score', holeId: 'harbor-h4', patch: { penalties: 1 } }]);
    expect(run({ 4: { gross: 7, penalties: 1 } }, ns)).toEqual([]);
  });
  it('zero putts with no chip-in mentioned asks; a chip-in does not', () => {
    minute = 0;
    const f = run({ 2: { gross: 4, putts: 0 } }, [note(2, 'Teed off'), note(2, 'Pitch to three feet')]);
    expect(f.map((x) => [x.title, x.fixes.map((y) => y.label)])).toEqual([['Hole 2: 0 putts', ['1 putt', '2 putts']]]);
    minute = 0;
    expect(run({ 2: { gross: 4, putts: 0 } }, [note(2, 'Teed off'), note(2, 'Chipped in from the fringe')])).toEqual([]);
  });
  it('notes on a hole left blank, in a finished round, with the score they state', () => {
    minute = 0;
    const f = run({ 1: { gross: 5 }, 3: { gross: 3 } }, [note(1, 'Teed off'), note(2, 'Teed off'), note(2, 'Made a 6')], true);
    expect(f.map((x) => [x.title, x.fixes.map((y) => y.label)])).toEqual([['Hole 2 has 2 notes but no score', ['Score 6']]]);
  });
  it('a hole skipped on the card while later holes are scored is flagged, even mid-round', () => {
    minute = 0;
    expect(run({ 1: { gross: 5 }, 3: { gross: 3 } }, [note(1, 'Teed off'), note(2, 'Teed off')]).map((x) => x.title)).toEqual(['Hole 2 has 1 note but no score']);
  });
  it('the next hole, not yet scored while playing, is not flagged', () => {
    minute = 0;
    expect(run({ 1: { gross: 5 } }, [note(1, 'Teed off'), note(2, 'Teed off')])).toEqual([]);
  });
});

describe('the AI closer look, as findings', () => {
  const count = (h: Partial<StrokeCount['holes'][number]>): StrokeCount => ({ holes: [{ hole: 4, shots: [{ quote: 'into the water', what: 'driver into the water', club: 'driver', strokes: 1 }, { quote: 'dropped', what: 'penalty drop', club: null, strokes: 1 }, { quote: 'two putts', what: 'two putts', club: null, strokes: 2 }], total: 6, putts: 2, penalties: 1, complete: true, ...h }], moves: [] });
  const ns = () => { minute = 0; return [note(4, 'Teed off, into the water'), note(4, 'Dropped and two putts')]; };
  it('a whole hole counted to 6 against a 5 on the card: offers 6, with the count', () => {
    const r = card({ 4: { gross: 5, putts: 2, penalties: 1 } }), n = ns();
    const f = reviewFindings(r, 'p1', count({}), n, checkRound({ round: r, pid: 'p1', notes: n }));
    expect(f.map((x) => [x.title, x.by, x.fixes.map((y) => y.fix)])).toEqual([['Hole 4: your notes add up to 6, the card says 5', 'ai', [{ type: 'score', holeId: 'harbor-h4', patch: { gross: 6 } }]]]);
    expect(f[0]!.reasons[0]).toBe('Counted by AI from your notes: driver into the water · penalty drop · two putts (2) = 6.');
  });
  it('a hole not told in full: no score offered, but counted putts still are', () => {
    minute = 0;
    const r = card({ 4: { gross: 5, putts: 3, penalties: 1 } }), n = [note(4, 'Teed off, into the water'), note(4, 'Dropped, then putted out')];
    const f = reviewFindings(r, 'p1', count({ complete: false }), n, checkRound({ round: r, pid: 'p1', notes: n }));
    expect(f.map((x) => x.title)).toEqual(['Hole 4: the card says 3 putts, your notes describe 2']);
  });
  it('nothing the phone already found is offered twice, and the card agreeing means nothing to show', () => {
    const r = card({ 4: { gross: 6, putts: 3 } }), n = ns();
    const phone = checkRound({ round: r, pid: 'p1', notes: n });
    expect(phone.map((x) => x.title)).toEqual(['Hole 4: the card says 3 putts, your notes say 2', 'Hole 4: a penalty in your notes, none on the card']);
    expect(reviewFindings(r, 'p1', count({}), n, phone)).toEqual([]);
  });
  it('a note the AI would move, that the phone did not', () => {
    const r = card({}), n = ns();
    const f = reviewFindings(r, 'p1', { holes: [], moves: [{ noteId: n[1]!.id, hole: 5, why: 'It follows the tee shot on 5.' }] }, n, []);
    expect(f.map((x) => [x.title, x.reasons, x.fixes[0]!.fix])).toEqual([['This note looks like hole 5, not hole 4', ['AI: It follows the tee shot on 5.'], { type: 'move', noteId: n[1]!.id, toHoleId: 'harbor-h5' }]]);
  });
});
