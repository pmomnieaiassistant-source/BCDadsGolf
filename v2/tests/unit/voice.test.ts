// Scores said out loud: which scores the words could give (hand-worked). A read outside these is dropped as made up.
import { describe, expect, it } from 'vitest';
import { sayable } from '../../server/ai/tasks';

describe('what a sentence could mean', () => {
  it('numbers as digits, words and the common mishearing "for"', () => {
    expect([...sayable('I made a five, Gus 4, Bob six').numbers].sort()).toEqual([4, 5, 6]);
    expect(sayable('two for par').numbers.has(4)).toBe(true);
    expect(sayable('hole in one!').numbers.has(1)).toBe(true);
  });
  it('golf words against par', () => {
    expect([...sayable('Gus had a birdie, Bob bogey').toPar].sort()).toEqual([-1, 1]);
    expect([...sayable('double bogey').toPar].sort()).toEqual([1, 2]);
    expect(sayable('Sam made par').toPar).toEqual(new Set([0]));
    expect(sayable('Partner made eight').toPar.size).toBe(0); // "partner" is not "par"
  });
});
