import { describe, expect, it } from 'vitest';
import { isPlayHold } from '../../src/components/PlayDictation';

describe('Play microphone gesture', () => {
  const start = { id: 1, x: 12, y: 15, at: 100 };
  it('waits until release and distinguishes a tap from a hold', () => {
    expect(isPlayHold(start, { ...start, at: 649 })).toBe(false);
    expect(isPlayHold(start, { ...start, at: 650 })).toBe(true);
  });
  it('rejects movement and other pointers', () => {
    expect(isPlayHold(start, { ...start, at: 800, x: 23 })).toBe(false);
    expect(isPlayHold(start, { ...start, at: 800, id: 2 })).toBe(false);
    expect(isPlayHold(start, { ...start, at: 800, x: 17 })).toBe(true);
  });
});
