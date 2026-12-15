// Semantic native haptics, never a dependency of scoring. Older shells and browsers
// simply do nothing. Do not fall back to the vibration API (inconsistent on iOS).
export type HapticKind = 'selection' | 'navigation' | 'success' | 'warning' | 'error';
export function hasNativeHaptics(): boolean {
  return typeof window !== 'undefined' && window.pressNative?.haptics === true &&
    typeof window.webkit?.messageHandlers?.pressNative?.postMessage === 'function';
}
export function haptic(kind: HapticKind): void {
  try {
    if (hasNativeHaptics()) window.webkit?.messageHandlers?.pressNative?.postMessage({ type: 'haptic', kind });
  } catch { /* hardware feedback must never interrupt a score or note */ }
}
