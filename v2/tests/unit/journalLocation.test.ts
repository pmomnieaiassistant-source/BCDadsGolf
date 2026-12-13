import { describe, expect, it } from 'vitest';
import { noteLocation, captureNoteLocation } from '../../src/domain/journal/location';
import { upsertNote } from '../../src/domain/journal/journal';
const at = Date.parse('2026-06-01T10:00:00Z');
const position = (timestamp = at, accuracy = 7) => ({ timestamp, coords: { latitude: 41.7, longitude: -69.98, accuracy, altitude: null, altitudeAccuracy: null, heading: null, speed: null } });
describe('private voice note GPS', () => {
  it('keeps a fresh fix with its accuracy and time', () => {
    expect(noteLocation(position(), at)).toEqual({ lat: 41.7, lng: -69.98, accuracyM: 7, capturedAt: '2026-06-01T10:00:00.000Z' });
  });
  it('rejects stale, late, inaccurate and invalid fixes', () => {
    expect(noteLocation(position(at - 60000), at)).toBeNull();
    expect(noteLocation(position(at + 6000), at)).toBeNull();
    expect(noteLocation(position(at, 101), at)).toBeNull();
    expect(noteLocation(position(at, NaN), at)).toBeNull();
  });
  it('does not require permission or GPS support to save a note', () => {
    let called = false;
    captureNoteLocation(undefined, at, () => { called = true; });
    const denied = { getCurrentPosition: (_ok: PositionCallback, fail: PositionErrorCallback) => fail({ code: 1, message: 'denied' } as GeolocationPositionError) } as unknown as Geolocation;
    captureNoteLocation(denied, at, () => { called = true; });
    expect(called).toBe(false);
  });
  it('preserves the original fix through edits and deletes it with the note', () => {
    const note = { id: 'n', roundId: 'r', holeId: 'h1', text: '7 iron', createdAt: 'a', updatedAt: 'a', location: noteLocation(position(), at) };
    const edited = upsertNote([note], { ...note, text: '7 iron from fringe', location: null });
    expect(edited[0]?.location).toEqual(note.location);
    expect(upsertNote(edited, { ...note, text: '' })).toEqual([]);
  });
});
