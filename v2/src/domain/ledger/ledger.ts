// The club's money ledger (owner's decision, 2026-12-06): Splitwise for golf. Shared costs, bets and game stakes
// between members, netted into one balance with each person. The app only records who owes whom: it never holds,
// moves or takes money. People pay each other however they like (cash, Venmo) and mark it paid.
// All amounts are whole cents (integers), so nothing is ever lost to rounding. Pure and deterministic.

export type Cents = number;
/** Each member's share of an entry: positive = is owed this much, negative = owes it. Always sums to zero. */
export type Net = Record<string, Cents>;

export const MAX_CENTS = 1_000_000; // $10,000 for one entry

export class LedgerError extends Error {}
const fail = (msg: string): never => { throw new LedgerError(msg); };
const isCents = (n: unknown): n is Cents => Number.isInteger(n) && (n as number) > 0 && (n as number) <= MAX_CENTS;

// ------------------------------------------------------------------ amounts

/** "$12.50", "12.5", "12" -> 1250, 1250, 1200. Anything else (or over $10,000) is refused in plain words. */
export function parseMoney(s: string): Cents {
  const m = /^\s*\$?\s*(\d{1,5})(?:\.(\d{1,2}))?\s*$/.exec(s);
  if (!m) return fail('Enter an amount like 12 or 12.50.');
  const c = Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0'));
  if (!isCents(c)) return fail(c ? 'The most one entry can be is $10,000.' : 'Enter an amount above zero.');
  return c;
}
/** 1250 -> "$12.50"; 1200 -> "$12". Negative amounts keep their sign: -500 -> "-$5". */
export function money(c: Cents): string {
  const a = Math.abs(c), d = Math.floor(a / 100), r = a % 100;
  return `${c < 0 ? '-' : ''}$${d.toLocaleString('en-US')}${r ? `.${String(r).padStart(2, '0')}` : ''}`;
}

const sorted = (ids: readonly string[]) => [...ids].sort();
const add = (n: Net, id: string, c: Cents) => { n[id] = (n[id] ?? 0) + c; };
const clean = (n: Net): Net => Object.fromEntries(Object.entries(n).filter(([, c]) => c !== 0).sort(([a], [b]) => (a < b ? -1 : 1)));

/** amount split as evenly as cents allow; the spare cents go one each to the first people in id order. */
export function splitEqual(amount: Cents, among: readonly string[]): Record<string, Cents> {
  if (!isCents(amount)) fail('Enter an amount above zero, up to $10,000.');
  const ids = sorted(among);
  if (!ids.length) fail('Pick who is splitting it.');
  if (new Set(ids).size !== ids.length) fail('Someone is listed twice.');
  const base = Math.floor(amount / ids.length), spare = amount - base * ids.length;
  return Object.fromEntries(ids.map((id, i) => [id, base + (i < spare ? 1 : 0)]));
}

// ------------------------------------------------------------------ entries

/** A shared cost: `payer` paid `amount`; each person in `shares` owes their share (the payer may be one of them). */
export function splitNet(payer: string, amount: Cents, shares: Record<string, Cents>): Net {
  if (!isCents(amount)) fail('Enter an amount above zero, up to $10,000.');
  const vals = Object.values(shares);
  if (!vals.length) fail('Pick who is splitting it.');
  if (vals.some((v) => !Number.isInteger(v) || v < 0)) fail('A share cannot be below zero.');
  if (vals.reduce((a, b) => a + b, 0) !== amount) fail('The shares must add up to the amount.');
  const n: Net = {};
  add(n, payer, amount);
  for (const [id, c] of Object.entries(shares)) add(n, id, -c);
  return clean(n);
}

/**
 * A bet: each person on a side stakes `amount`. The losers each pay their stake; the winners share what the losers
 * paid evenly (spare cents to the first winners in id order). winner: 0 or 1 (the side), null = halved (no money).
 */
export function betNet(sides: readonly [readonly string[], readonly string[]], amount: Cents, winner: 0 | 1 | null): Net {
  if (!isCents(amount)) fail('Enter an amount above zero, up to $10,000.');
  if (!sides[0].length || !sides[1].length) fail('A bet needs someone on each side.');
  const all = [...sides[0], ...sides[1]];
  if (new Set(all).size !== all.length) fail('Someone is on both sides, or listed twice.');
  if (winner === null) return {};
  const won = sides[winner], lost = sides[1 - winner]!;
  const n: Net = {};
  for (const id of lost) add(n, id, -amount);
  const pot = amount * lost.length;
  Object.entries(splitEqual(pot, won)).forEach(([id, c]) => add(n, id, c));
  return clean(n);
}

/** A payment: `from` paid `to` this much (so `from` owes less, or `to` owes more). */
export function paymentNet(from: string, to: string, amount: Cents): Net {
  if (!isCents(amount)) fail('Enter an amount above zero, up to $10,000.');
  if (from === to) fail('A payment is between two different people.');
  return clean({ [from]: amount, [to]: -amount });
}

export const sumsToZero = (n: Net) => Object.values(n).reduce((a, b) => a + b, 0) === 0;

// ------------------------------------------------------------------ who pays whom

export interface Debt { from: string; to: string; cents: Cents }

/**
 * Who pays whom for one entry, in as few payments as possible: the biggest debtor pays the biggest creditor first
 * (ties by id), so the same entry always gives the same answer. With one payer (a shared cost) or two people (a
 * head-to-head bet) this is exactly who owes whom.
 */
export function debtsOf(n: Net): Debt[] {
  if (!sumsToZero(n)) fail('An entry must balance to zero.');
  const by = (a: [string, number], b: [string, number]) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1);
  const cred = Object.entries(n).filter(([, c]) => c > 0).sort(by).map(([id, c]) => [id, c] as [string, number]);
  const debt = Object.entries(n).filter(([, c]) => c < 0).map(([id, c]) => [id, -c] as [string, number]).sort(by);
  const out: Debt[] = [];
  let i = 0, j = 0;
  while (i < debt.length && j < cred.length) {
    const c = Math.min(debt[i]![1], cred[j]![1]);
    out.push({ from: debt[i]![0], to: cred[j]![0], cents: c });
    debt[i]![1] -= c; cred[j]![1] -= c;
    if (!debt[i]![1]) i++;
    if (!cred[j]![1]) j++;
  }
  return out;
}

/** My balance with each person across entries: positive = they owe me, negative = I owe them. Zero balances left out. */
export function balancesFor(me: string, nets: readonly Net[]): Record<string, Cents> {
  const b: Record<string, Cents> = {};
  for (const n of nets) for (const d of debtsOf(n)) {
    if (d.to === me) b[d.from] = (b[d.from] ?? 0) + d.cents;
    else if (d.from === me) b[d.to] = (b[d.to] ?? 0) - d.cents;
  }
  return clean(b);
}

// ------------------------------------------------------------------ game stakes

/**
 * How a game's points turn into money, at `stake` cents a unit. Every rule is zero-sum.
 * - 'each': each pair of players settles the difference in their points (skins: each skin is paid by every other
 *   player; match play and Nassau: the loser pays the winner per match or bet; stroke play: the winner gets the stake
 *   from every player they beat; Stableford and Wolf: the points difference).
 * - 'points': the game's points are already who pays whom (Vegas team points, Snake penalties).
 * - 'pairs': two-against-two matches (Four-ball, Sixes): each match won is the stake from each loser to a winner.
 */
export const STAKE_RULES: Record<string, { rule: 'each' | 'points' | 'pairs'; per: string }> = {
  match: { rule: 'each', per: 'for the match' },
  stroke: { rule: 'each', per: 'from each player beaten' },
  skins: { rule: 'each', per: 'a skin, from each other player' },
  nassau: { rule: 'each', per: 'a bet (front, back, overall and each press)' },
  stableford: { rule: 'each', per: 'a point of difference, with each player' },
  wolf: { rule: 'each', per: 'a point of difference, with each player' },
  vegas: { rule: 'points', per: 'a point' },
  snake: { rule: 'points', per: 'a snake point' },
  fourball: { rule: 'pairs', per: 'for the match, from each loser' },
  sixes: { rule: 'pairs', per: 'a six-hole match, from each loser' },
  nines: { rule: 'each', per: 'a point of difference, with each player' },
  quota: { rule: 'each', per: 'a point of quota margin difference, with each player' },
  lowhigh: { rule: 'pairs', per: 'a point of team difference' },
  lowtotal: { rule: 'pairs', per: 'a point of team difference' },
  team_nassau: { rule: 'pairs', per: 'a bet (front, back, overall and each press)' },
};

/** The money from a finished game: points per player id (as the game reports them) at `stake` cents a unit. */
export function gameNet(formatId: string, points: Record<string, number>, stake: Cents): Net {
  const r = STAKE_RULES[formatId] ?? fail('This game cannot carry a stake.');
  if (!isCents(stake)) fail('Enter a stake above zero, up to $10,000.');
  const ids = Object.keys(points), pts = ids.map((id) => points[id]!);
  if (pts.some((p) => !Number.isInteger(p))) fail('This game’s points are not whole numbers.');
  const total = pts.reduce((a, b) => a + b, 0);
  const n: Net = {};
  ids.forEach((id, i) => {
    const p = pts[i]!;
    n[id] = r.rule === 'each' ? stake * (ids.length * p - total) : r.rule === 'points' ? stake * p : stake * (2 * p - total / 2);
  });
  if (!sumsToZero(n) || Object.values(n).some((c) => !Number.isInteger(c))) fail('This game’s points do not balance, so no money can be worked out.');
  if (Object.values(n).some((c) => Math.abs(c) > MAX_CENTS * 10)) fail('That is more than this ledger records for one game.');
  return clean(n);
}

// ------------------------------------------------------------------ Venmo

export const isVenmo = (s: string) => /^[A-Za-z0-9_-]{5,30}$/.test(s);
/** A Venmo payment page with the amount and a note filled in. The golfer still confirms it in Venmo. */
export function venmoUrl(handle: string, cents: Cents, note: string): string {
  if (!isVenmo(handle)) fail('That is not a Venmo username.');
  const q = new URLSearchParams({ txn: 'pay', audience: 'private', recipients: handle, amount: (cents / 100).toFixed(2), note: note.slice(0, 80) });
  return `https://venmo.com/?${q.toString()}`;
}
