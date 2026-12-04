import { describe, expect, it } from 'vitest';
import { accept, cancel, ChallengeError, counter, decline, declare, firstToPost, offer, proposeAmendment, recordResult, statusAt, waitingOn, withdraw, agreed, type Terms } from '../../src/domain/competition/challenge';

const T0 = '2027-05-01T12:00:00Z', T1 = '2027-05-02T12:00:00Z', LATE = '2027-06-01T00:00:00Z';
const terms = (over: Partial<Omit<Terms, 'version' | 'author'>> = {}): Omit<Terms, 'version' | 'author'> => ({
  holes: 'all', course: { kind: 'same', layoutId: 'harbor:blue' }, teePolicy: 'same', allowancePct: 100, timing: 'same_time',
  firstPoster: 'first_declared', tie: 'halved', spectators: 'result_only', reuseRound: true, deadline: '2027-05-20T00:00:00Z', ...over,
});
const base = () => offer({ id: 'c1', requestId: 'o', proposer: 'ann', opponent: 'bob', terms: terms(), at: T0 });

describe('challenge negotiation', () => {
  it('offer -> counter -> accept the latest version only; the author cannot accept their own terms', () => {
    let c = base();
    expect(waitingOn(c, T0)).toBe('bob');
    expect(() => accept(c, 'ann', { requestId: 'a0', version: 1, at: T0 })).toThrow('other golfer accepts');
    c = counter(c, 'bob', { requestId: 'k1', terms: terms({ allowancePct: 90 }), at: T1 });
    expect([c.versions.length, waitingOn(c, T1)]).toEqual([2, 'ann']);
    expect(() => accept(c, 'ann', { requestId: 'a1', version: 1, at: T1 })).toThrow('terms changed');
    expect(() => counter(c, 'bob', { requestId: 'k2', terms: terms(), at: T1 })).toThrow('Waiting for the other golfer');
    c = accept(c, 'ann', { requestId: 'a2', version: 2, at: T1 });
    expect([c.status, agreed(c)!.allowancePct]).toEqual(['accepted', 90]);
    expect(accept(c, 'ann', { requestId: 'a2', version: 2, at: T1 })).toBe(c); // retry is a no-op
  });
  it('strangers cannot act; bad terms are refused in plain words; no stakes field exists', () => {
    expect(() => counter(base(), 'eve', { requestId: 'x', terms: terms(), at: T0 })).toThrow(ChallengeError);
    expect(() => offer({ id: 'c', requestId: 'o', proposer: 'ann', opponent: 'ann', terms: terms(), at: T0 })).toThrow('someone else');
    expect(() => offer({ id: 'c', requestId: 'o', proposer: 'ann', opponent: 'bob', terms: terms({ deadline: '2027-04-01T00:00:00Z' }), at: T0 })).toThrow('future');
    expect(() => offer({ id: 'c', requestId: 'o', proposer: 'ann', opponent: 'bob', terms: terms({ course: { kind: 'any' } }), at: T0 })).toThrow('own tees');
    expect(JSON.stringify(base())).not.toMatch(/stake|wager|money/i);
  });
  it('decline and withdraw keep the record and the reason', () => {
    const d = decline(base(), 'bob', { requestId: 'd', at: T1, reason: 'Away that week' });
    expect([d.status, d.reason, d.versions.length]).toEqual(['declined', 'Away that week', 1]);
    expect(() => withdraw(base(), 'bob', { requestId: 'w', at: T1 })).toThrow('Decline instead');
    expect(withdraw(base(), 'ann', { requestId: 'w', at: T1 }).status).toBe('withdrawn');
  });
  it('expires at the deadline without deleting anything', () => {
    const c = accept(base(), 'bob', { requestId: 'a', version: 1, at: T1 });
    expect(statusAt(c, LATE)).toBe('expired');
    expect(() => declare(c, 'ann', { requestId: 'd', roundId: 'r1', at: LATE })).toThrow('expired');
    expect(c.history.length).toBe(2);
  });
});

describe('after acceptance', () => {
  const accepted = () => accept(base(), 'bob', { requestId: 'a', version: 1, at: T1 });
  it('a change is mutual: the old terms stay in force until the other golfer accepts it', () => {
    let c = proposeAmendment(accepted(), 'bob', { requestId: 'p', terms: terms({ holes: 'front' }), at: T1 });
    expect([agreed(c)!.holes, waitingOn(c, T1)]).toEqual(['all', 'ann']);
    const no = decline(c, 'ann', { requestId: 'n', at: T1 });
    expect([no.status, no.amendment, agreed(no)!.holes]).toEqual(['accepted', null, 'all']);
    c = accept(c, 'ann', { requestId: 'y', version: 2, at: T1 });
    expect([agreed(c)!.holes, c.amendment]).toEqual(['front', null]);
  });
  it('once a round is declared the terms are fixed and cannot be cancelled by one side', () => {
    let c = declare(accepted(), 'ann', { requestId: 'd1', roundId: 'r-ann', at: T1 });
    expect(() => declare(c, 'ann', { requestId: 'd2', roundId: 'r-better', at: T1 })).toThrow('already declared');
    expect(() => proposeAmendment(c, 'bob', { requestId: 'p', terms: terms(), at: T1 })).toThrow('fixed');
    expect(() => cancel(c, 'bob', { requestId: 'x', at: T1, reason: 'busy' })).toThrow('declared');
    expect(() => recordResult(c, { requestId: 'r', winner: 'ann', label: '2 & 1', at: T1 })).toThrow('Both golfers');
    c = declare(c, 'bob', { requestId: 'd3', roundId: 'r-bob', at: T1 });
    c = recordResult(c, { requestId: 'r', winner: 'ann', label: '2 & 1', at: T1 });
    expect([c.status, c.result!.label, statusAt(c, LATE)]).toEqual(['decided', '2 & 1', 'decided']);
  });
  it('async: who posts first follows the agreed terms, or the first declaration', () => {
    const asy = (fp: Terms['firstPoster']) => accept(offer({ id: 'c', requestId: 'o', proposer: 'ann', opponent: 'bob', terms: terms({ timing: 'async', firstPoster: fp }), at: T0 }), 'bob', { requestId: 'a', version: 1, at: T1 });
    expect(firstToPost(asy('opponent'))).toBe('bob');
    const c = asy('first_declared');
    expect(firstToPost(c)).toBeNull();
    expect(firstToPost(declare(c, 'bob', { requestId: 'd', roundId: 'r', at: T1 }))).toBe('bob');
    expect(firstToPost(accepted())).toBeNull(); // same-time play has no first poster
  });
});
