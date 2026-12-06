// A printed scorecard read by the AI fills the Add a course form; the golfer checks it. Hand-worked.
import { describe, expect, it } from 'vitest';
import { blankForm, blanksIn, formToCard, readToForm, type CardRead } from '../../src/domain/courses/editor';

const pars = [4, 4, 3, 5, 4, 4, 3, 4, 5];
const read: CardRead = {
  name: 'Sample Pines',
  tees: [{ name: 'Blue', rating: 35.6, slope: 127 }, { name: 'White', rating: null, slope: null }],
  holes: pars.map((par, i) => ({ number: i + 1, par, si: [7, 3, 17, 1, 11, 5, 15, 9, 13][i]!, yards: { Blue: 300 + i * 10, White: 280 + i * 10 } })),
};

describe('filling the course form from a read card', () => {
  it('nine holes read: a 9-hole form, the chosen tees, rating and slope', () => {
    const f = readToForm(blankForm(18), read, 'Blue');
    expect(f.count).toBe(9);
    expect(f.name).toBe('Sample Pines');
    expect([f.teeName, f.rating, f.slope]).toEqual(['Blue', '35.6', '127']);
    expect(f.rows[3]).toEqual({ par: '5', si: '1', yards: '330' });
    const { card, problems } = formToCard(f);
    expect(problems).toEqual([]);
    expect(card!.holes.reduce((a, h) => a + h.par, 0)).toBe(36);
  });
  it('other tees: their yards, and no rating when none was printed', () => {
    const f = readToForm(blankForm(18), read, 'White');
    expect([f.rating, f.slope, f.rows[0]!.yards]).toEqual(['', '', '280']);
  });
  it('a name already typed is kept; an unread box stays blank and is asked for', () => {
    const gap: CardRead = { ...read, holes: read.holes.map((h) => (h.number === 5 ? { ...h, si: null } : h)) };
    const f = readToForm({ ...blankForm(18), name: 'My name' }, gap, 'Blue');
    expect(f.name).toBe('My name');
    expect(blanksIn(f)).toBe(1);
    expect(formToCard(f).problems.map((p) => p.message)).toContain('Hole 5: handicap ranking is missing.');
  });
});
