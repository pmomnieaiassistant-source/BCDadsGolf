import type { NoteLocation } from './journal';

export const NOTE_FIX_WINDOW_MS = 5000;
export const NOTE_FIX_MAX_ACCURACY_M = 100;

/** Use a fresh fix near the microphone tap; never silently use the last hole's position. */
export function noteLocation(p: { coords: Pick<GeolocationCoordinates, 'latitude' | 'longitude' | 'accuracy'>; timestamp: number }, startedAt: number): NoteLocation | null {
  const { latitude: lat, longitude: lng, accuracy: accuracyM } = p.coords;
  if (![lat, lng, accuracyM, p.timestamp, startedAt].every(Number.isFinite)
    || Math.abs(lat) > 90 || Math.abs(lng) > 180 || accuracyM < 0 || accuracyM > NOTE_FIX_MAX_ACCURACY_M
    || p.timestamp < startedAt - 1000 || p.timestamp > startedAt + NOTE_FIX_WINDOW_MS) return null;
  return { lat, lng, accuracyM, capturedAt: new Date(p.timestamp).toISOString() };
}

/** One request only, in parallel with audio. Failure, denial or slow GPS never prevents saving a note. */
export function captureNoteLocation(geo: Geolocation | undefined, startedAt: number, onFix: (fix: NoteLocation) => void) {
  if (!geo) return;
  try {
    geo.getCurrentPosition(p => {
      const fix = noteLocation(p, startedAt);
      if (fix && Date.now() <= startedAt + NOTE_FIX_WINDOW_MS) onFix(fix);
    }, () => {}, { enableHighAccuracy: true, maximumAge: 0, timeout: NOTE_FIX_WINDOW_MS });
  } catch { /* GPS is optional */ }
}
