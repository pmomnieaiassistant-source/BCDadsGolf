import { afterEach, describe, expect, it } from 'vitest';
import { hasNativeDictation, isOurs } from '../../src/components/NativeDictation';

const g = globalThis as unknown as { window?: unknown };
afterEach(() => { delete g.window; });

describe('native dictation bridge', () => {
  it('is off in an ordinary browser and on only inside the iPhone app', () => {
    expect(hasNativeDictation()).toBe(false);
    g.window = { pressNative: { dictation: true } };
    expect(hasNativeDictation()).toBe(false); // no message handler: not the app
    g.window = { webkit: { messageHandlers: { pressNative: { postMessage() {} } } } };
    expect(hasNativeDictation()).toBe(false); // handler without the app's flag
    g.window = { pressNative: { dictation: true }, webkit: { messageHandlers: { pressNative: { postMessage() {} } } } };
    expect(hasNativeDictation()).toBe(true);
  });

  it('only accepts well-formed events for the current session', () => {
    expect(isOurs({ type: 'dictation', id: 'a', event: 'final', text: 'birdie on 4' }, 'a')).toBe(true);
    expect(isOurs({ type: 'dictation', id: 'b', event: 'final', text: 'x' }, 'a')).toBe(false);
    expect(isOurs({ type: 'dictation', id: 'a', event: 'final' }, undefined)).toBe(false);
    expect(isOurs({ type: 'other', id: 'a', event: 'final' }, 'a')).toBe(false);
    expect(isOurs({ type: 'dictation', id: 'a', event: 'explode' }, 'a')).toBe(false);
    expect(isOurs(null, 'a')).toBe(false);
    expect(isOurs('final', 'a')).toBe(false);
  });
});
