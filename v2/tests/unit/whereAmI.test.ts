// Which hole a golfer is on when the screen does not say. Hand-worked from Paul's round of 2026-12-15 (made-up golfers):
// holes 1 and 2 scored, 3 and 4 played but not yet scored, the golfer now on hole 5.
import { describe, expect, it } from 'vitest';
import { harbor } from '../../src/domain/fixtures/courses';
import { startRound, type RoundDraft } from '../../src/domain/round/round';
import { holeToScore, whereAmI } from '../../src/domain/round/whereAmI';
import { liveStatus } from '../../src/domain/round/liveStatus';
import { applyCommand } from '../../src/data/local';

const T = '2026-12-15T14:00:00Z';
const draft: RoundDraft = {
  id: 'r1', createdBy: 'me', createdAt: T, playDate: '2026-12-15', timeZone: 'America/New_York', layout: harbor, scope: 'all',
  players: [{ id: 'p1', kind: 'member', name: 'Ann', memberId: 'me', index: 14.2 }, { id: 'p2', kind: 'guest', name: 'Gus', index: null }],
};
let n = 0;
const sc = (pid: string, hole: number, gross: number) => ({ type: 'score' as const, requestId: `q${n++}`, participantId: pid, holeId: `harbor-h${hole}`, patch: { gross }, at: T });
const play = (...cmds: ReturnType<typeof sc>[]) => cmds.reduce((r, c) => applyCommand(r, 'me', c), startRound(draft));

describe('which hole am I on', () => {
  it('a new round starts on the first hole', () => {
    expect(whereAmI(startRound(draft), 'me').number).toBe(1);
    expect(holeToScore(startRound(draft), 'me').number).toBe(1);
  });

  it('is never pulled back to a hole left blank: the last hole opened wins', () => {
    const r = play(sc('p1', 1, 6), sc('p1', 2, 6)); // 3 and 4 not scored yet
    expect(whereAmI(r, 'me', 5).number).toBe(5);
    expect(holeToScore(r, 'me', 5).number).toBe(5);
    expect(liveStatus(r, 'me', 5)).toMatchObject({ hole: 5, path: '/play/round/r1/hole/5' });
  });

  it('without a remembered hole: the hole after my furthest score, not the first gap', () => {
    const r = play(sc('p1', 1, 6), sc('p1', 2, 6), sc('p1', 4, 5)); // 3 skipped
    expect(whereAmI(r, 'me').number).toBe(5);
    expect(holeToScore(r, 'me').number).toBe(5);
  });

  it('a guest who is behind does not pull me back', () => {
    const r = play(sc('p1', 1, 5), sc('p1', 2, 4), sc('p2', 1, 7));
    expect(whereAmI(r, 'me').number).toBe(3);
  });

  it('the lock-screen card moves on once the hole I am on has my score', () => {
    const r = play(sc('p1', 1, 6), sc('p1', 2, 6), sc('p1', 5, 4)); // on 5, just scored it
    expect(holeToScore(r, 'me', 5).number).toBe(6);
    expect(whereAmI(r, 'me', 5).number).toBe(5); // the screen still shows where I was
  });

  it('after scoring further holes on the card, the remembered hole gives way to the next one to play', () => {
    const r = play(sc('p1', 1, 6), sc('p1', 4, 5), sc('p1', 5, 4), sc('p1', 6, 5)); // last opened hole 3, then 4–6 on the card
    expect(whereAmI(r, 'me', 3).number).toBe(7);
  });

  it('a remembered hole that is not in this round is ignored', () => {
    const r = play(sc('p1', 1, 6));
    expect(whereAmI(r, 'me', 42).number).toBe(2);
  });

  it('the last hole stays the last hole', () => {
    const all = Array.from({ length: 18 }, (_, i) => sc('p1', i + 1, 4));
    expect(whereAmI(play(...all), 'me').number).toBe(18);
    expect(holeToScore(play(...all), 'me', 18).number).toBe(18);
  });
});
