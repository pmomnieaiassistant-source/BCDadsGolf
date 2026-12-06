// The money ledger, worked by hand. Made-up golfers: Ann, Bob, Cal, Dee (ids a, b, c, d).
import { describe, expect, it } from 'vitest';
import { balancesFor, betNet, debtsOf, gameNet, money, parseMoney, paymentNet, splitEqual, splitNet, venmoUrl } from '../../src/domain/ledger/ledger';

describe('amounts', () => {
  it('reads dollars and cents, and shows them back', () => {
    expect(parseMoney('12')).toBe(1200);
    expect(parseMoney('$12.5')).toBe(1250);
    expect(parseMoney(' 0.07 ')).toBe(7);
    for (const bad of ['', 'abc', '12.345', '-5', '0', '10000.01']) expect(() => parseMoney(bad)).toThrow();
    expect(money(1250)).toBe('$12.50');
    expect(money(1200)).toBe('$12');
    expect(money(-507)).toBe('-$5.07');
    expect(money(123456)).toBe('$1,234.56');
  });
});

describe('shared costs', () => {
  it('$10 of beers between three: $3.34, $3.33, $3.33 (the spare cent to the first by id)', () => {
    expect(splitEqual(1000, ['c', 'a', 'b'])).toEqual({ a: 334, b: 333, c: 333 });
  });
  it('Ann pays $48 for four: the other three each owe her $12', () => {
    const n = splitNet('a', 4800, splitEqual(4800, ['a', 'b', 'c', 'd']));
    expect(n).toEqual({ a: 3600, b: -1200, c: -1200, d: -1200 });
    expect(debtsOf(n)).toEqual([{ from: 'b', to: 'a', cents: 1200 }, { from: 'c', to: 'a', cents: 1200 }, { from: 'd', to: 'a', cents: 1200 }]);
  });
  it('the payer need not be one of the people splitting it', () => {
    expect(splitNet('a', 2000, { b: 1000, c: 1000 })).toEqual({ a: 2000, b: -1000, c: -1000 });
  });
  it('shares that do not add up are refused', () => {
    expect(() => splitNet('a', 1000, { a: 500, b: 400 })).toThrow('add up');
  });
});

describe('bets', () => {
  it('$20 head to head: the loser owes the winner $20; halved is nothing', () => {
    expect(betNet([['a'], ['b']], 2000, 1)).toEqual({ a: -2000, b: 2000 });
    expect(betNet([['a'], ['b']], 2000, null)).toEqual({});
  });
  it('two against one, $5 each: if the pair wins they get $2.50 each; if the one wins they get $10', () => {
    expect(betNet([['a', 'b'], ['c']], 500, 0)).toEqual({ a: 250, b: 250, c: -500 });
    expect(betNet([['a', 'b'], ['c']], 500, 1)).toEqual({ a: -500, b: -500, c: 1000 });
  });
  it('nobody can be on both sides', () => {
    expect(() => betNet([['a'], ['a']], 500, 0)).toThrow();
  });
});

describe('netting it all out', () => {
  it('Ann buys $30 of beers for Ann, Bob and Cal; Bob wins $20 off Ann; Cal pays Ann $5', () => {
    const nets = [
      splitNet('a', 3000, splitEqual(3000, ['a', 'b', 'c'])), // b and c each owe a $10
      betNet([['a'], ['b']], 2000, 1), // a owes b $20
      paymentNet('c', 'a', 500), // c paid a $5
    ];
    // Ann: Bob owed $10, Ann owes Bob $20 -> Ann owes Bob $10. Cal owed $10, paid $5 -> Cal owes Ann $5.
    expect(balancesFor('a', nets)).toEqual({ b: -1000, c: 500 });
    expect(balancesFor('b', nets)).toEqual({ a: 1000 });
    expect(balancesFor('c', nets)).toEqual({ a: -500 });
  });
  it('one entry with several on each side pays biggest to biggest, the same way every time', () => {
    expect(debtsOf({ a: 700, b: 300, c: -600, d: -400 })).toEqual([
      { from: 'c', to: 'a', cents: 600 }, { from: 'd', to: 'a', cents: 100 }, { from: 'd', to: 'b', cents: 300 },
    ]);
  });
});

describe('game stakes', () => {
  it('match play, $10: the winner gets $10', () => {
    expect(gameNet('match', { a: 1, b: 0 }, 1000)).toEqual({ a: 1000, b: -1000 });
    expect(gameNet('match', { a: 0, b: 0 }, 1000)).toEqual({});
  });
  it('skins, $2 a skin among four: Ann 3, Bob 1, Cal 0, Dee 0 (4 skins)', () => {
    // Each skin is paid by every other player: Ann gets 3 x 3 x $2 = $18 and pays $2 for Bob's skin -> +$16.
    // Bob gets 3 x $2 = $6 and pays 3 x $2 for Ann's -> $0. Cal and Dee each pay for all 4 skins -> -$8.
    expect(gameNet('skins', { a: 3, b: 1, c: 0, d: 0 }, 200)).toEqual({ a: 1600, c: -800, d: -800 });
  });
  it('Nassau, $5 a bet: Ann wins front and overall, Bob wins back and one press -> square', () => {
    expect(gameNet('nassau', { a: 2, b: 2 }, 500)).toEqual({});
    expect(gameNet('nassau', { a: 3, b: 1 }, 500)).toEqual({ a: 1000, b: -1000 });
  });
  it('stroke play, $5: the winner gets $5 from each player beaten; two tied winners each get $5 from each loser', () => {
    expect(gameNet('stroke', { a: 1, b: 0, c: 0 }, 500)).toEqual({ a: 1000, b: -500, c: -500 });
    expect(gameNet('stroke', { a: 1, b: 1, c: 0, d: 0 }, 500)).toEqual({ a: 1000, b: 1000, c: -1000, d: -1000 });
  });
  it('Vegas, $1 a point: team points are the money', () => {
    expect(gameNet('vegas', { a: 12, b: 12, c: -12, d: -12 }, 100)).toEqual({ a: 1200, b: 1200, c: -1200, d: -1200 });
  });
  it('Snake, $1 a point: the holder pays each other player the penalty', () => {
    expect(gameNet('snake', { a: -2, b: 1, c: 1 }, 100)).toEqual({ a: -200, b: 100, c: 100 });
  });
  it('four-ball, $10: each winner gets $10 from a loser', () => {
    expect(gameNet('fourball', { a: 1, b: 1, c: 0, d: 0 }, 1000)).toEqual({ a: 1000, b: 1000, c: -1000, d: -1000 });
  });
  it('Sixes, $5 a match: Ann & Bob, then Ann & Cal, then Bob & Cal win; Dee loses all three', () => {
    // Ann, Bob and Cal each won 2 ($10) and lost 1 ($5) -> +$5. Dee lost 3 -> -$15.
    expect(gameNet('sixes', { a: 2, b: 2, c: 2, d: 0 }, 500)).toEqual({ a: 500, b: 500, c: 500, d: -1500 });
  });
  it('a game with no stake rule is refused', () => {
    expect(() => gameNet('unknown', { a: 1 }, 100)).toThrow();
  });
});

describe('Venmo', () => {
  it('opens a payment with the amount and note filled in; only a real-looking username', () => {
    expect(venmoUrl('Ann-Fairway', 1250, 'Beers')).toBe('https://venmo.com/?txn=pay&audience=private&recipients=Ann-Fairway&amount=12.50&note=Beers');
    expect(() => venmoUrl('a b', 100, 'x')).toThrow();
  });
});
