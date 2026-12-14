import { afterEach, describe, expect, it, vi } from 'vitest';
import { hasNativeHaptics, haptic } from '../../src/components/Haptics';

afterEach(() => vi.unstubAllGlobals());
describe('native scoring haptics', () => {
  it('does nothing on the web and on older iPhone shells', () => {
    expect(hasNativeHaptics()).toBe(false);
    expect(() => haptic('selection')).not.toThrow();
    const postMessage = vi.fn();
    vi.stubGlobal('window', { pressNative: { dictation: true }, webkit: { messageHandlers: { pressNative: { postMessage } } } });
    haptic('selection');
    expect(postMessage).not.toHaveBeenCalled();
  });
  it('sends one semantic event to a capable native shell', () => {
    const postMessage = vi.fn();
    vi.stubGlobal('window', { pressNative: { haptics: true }, webkit: { messageHandlers: { pressNative: { postMessage } } } });
    expect(hasNativeHaptics()).toBe(true);
    for (const kind of ['selection', 'navigation', 'success', 'warning', 'error'] as const) haptic(kind);
    expect(postMessage.mock.calls).toEqual(['selection','navigation','success','warning','error'].map(kind => [{ type: 'haptic', kind }]));
  });
  it('does not interrupt the UI if the native handler disappears or throws', () => {
    vi.stubGlobal('window', { pressNative: { haptics: true } });
    expect(hasNativeHaptics()).toBe(false);
    expect(() => haptic('error')).not.toThrow();
    vi.stubGlobal('window', { pressNative: { haptics: true }, webkit: { messageHandlers: { pressNative: { postMessage() { throw Error('unavailable'); } } } } });
    expect(() => haptic('success')).not.toThrow();
  });
});
