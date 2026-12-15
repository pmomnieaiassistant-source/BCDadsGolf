// The AI's closer look is kept only where it shows its work (made-up notes). Every shot must quote the golfer's own
// words; a hole with a shot that does not is never "complete", so no score is offered from it.
import { describe, expect, it } from 'vitest';
import { reviewFrom } from '../../server/ai/tasks';

const facts = {
  holes: [1, 2, 3, 4, 5],
  notes: [
    { id: 'a', text: '3 wood tee shot went left into the pond. dropped by the hazard' },
    { id: 'b', text: 'hit 8 iron fat, short of the bunker' },
    { id: 'c', text: 'chipped on and 2 putts' },
  ],
};
const shot = (quote: string, strokes: number, what = quote, club: string | null = null) => ({ quote, what, club, strokes });
const hole4 = { hole: 4, putts: 2, penalties: 1, complete: true, shots: [
  shot('3 wood tee shot went left into the pond', 1, '3 wood off the tee, into the pond', '3 wood'),
  shot('dropped by the hazard', 1, 'penalty drop'),
  shot('hit 8 iron fat', 1, '8 iron, fat', '8 iron'),
  shot('chipped on', 1, 'chip onto the green'),
  shot('2 putts', 2, 'two putts'),
] };

describe('the AI closer look, checked', () => {
  it('a hole told from tee to cup: the total is the sum of the shots', () => {
    const a = reviewFrom({ holes: [hole4], moves: [], questions: [] }, facts);
    expect(a.holes).toEqual([expect.objectContaining({ hole: 4, total: 6, putts: 2, penalties: 1, complete: true })]);
    expect(a.holes[0]!.shots.map((s) => s.club)).toEqual(['3 wood', null, '8 iron', null, null]);
    expect(a.dropped).toBe(0);
  });
  it('a shot that quotes words the golfer never wrote is dropped, and the hole is no longer complete', () => {
    const a = reviewFrom({ holes: [{ ...hole4, shots: [...hole4.shots, shot('then a 30 foot birdie putt', 1)] }], moves: [], questions: [] }, facts);
    expect(a.holes[0]).toMatchObject({ total: 6, complete: false });
    expect(a.dropped).toBe(1);
  });
  it('holes not in the round, impossible counts and unknown notes are dropped', () => {
    const a = reviewFrom({
      holes: [{ ...hole4, hole: 12 }, { hole: 3, putts: 9, penalties: null, complete: true, shots: [shot('chipped on', 7)] }],
      moves: [{ note: 9, hole: 5, why: 'x' }, { note: 2, hole: 5, why: 'Tee shot after hole 4 was finished' }, { note: 1, hole: 14, why: 'x' }],
      questions: ['Was the drop one stroke?', ''],
    }, facts);
    expect(a.holes).toEqual([]);
    expect(a.moves).toEqual([{ noteId: 'b', hole: 5, why: 'Tee shot after hole 4 was finished' }]);
    expect(a.questions).toEqual(['Was the drop one stroke?']);
    expect(a.dropped).toBe(4); // hole 12, the 7-stroke shot, note 9, hole 14
  });
  it('putts above the total are not kept', () => {
    const a = reviewFrom({ holes: [{ hole: 2, putts: 3, penalties: null, complete: true, shots: [shot('2 putts', 2)] }], moves: [], questions: [] }, facts);
    expect(a.holes[0]).toMatchObject({ total: 2, putts: null });
  });
  it('a malformed answer is refused, not shown', () => {
    expect(() => reviewFrom({ holes: 'x', moves: [], questions: [] }, facts)).toThrow();
  });
});
